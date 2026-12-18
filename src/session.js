const crypto = require('crypto');
const { config } = require('./config');
const events = require('./events');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function cookieOptions(maxAgeMs) {
  return {
    httpOnly: true, // JavaScript can't read it (XSS can't steal it)
    sameSite: 'strict', // other sites can't send it
    secure: config.isProd, // HTTPS only when deployed
    path: '/',
    maxAge: maxAgeMs,
  };
}

// Every visitor gets a session row (anonymous until login). It carries the CSRF token.
// The cookie holds a random value; the database stores only its sha256.
function sessionMiddleware(db) {
  async function create(res, userId) {
    const raw = newToken();
    const now = Date.now();
    const ttl = userId ? config.session.loggedInDays * 86400000 : config.session.anonHours * 3600000;
    const row = {
      id_hash: sha256(raw),
      user_id: userId || null,
      csrf_token: newToken(),
      created_at: now,
      expires_at: now + ttl,
    };
    await db('sessions').insert(row);
    res.cookie(config.session.cookieName, raw, cookieOptions(ttl));
    return row;
  }

  const middleware = async (req, res, next) => {
    try {
      const raw = req.cookies && req.cookies[config.session.cookieName];
      let row = null;
      if (typeof raw === 'string' && raw.length > 20 && raw.length < 100) {
        row = await db('sessions').where({ id_hash: sha256(raw) }).first();
        if (row && row.expires_at < Date.now()) {
          await db('sessions').where({ id_hash: row.id_hash }).del();
          row = null;
        }
      }
      // No row = no session yet. We only create an anonymous one on demand (see ensure),
      // so bots hitting random URLs don't fill the database.
      req.session = row || null;
      req.userId = row ? row.user_id : null;
      next();
    } catch (e) {
      next(e);
    }
  };

  middleware.ensure = async (req, res) => {
    if (!req.session) req.session = await create(res, null);
    return req.session;
  };

  // Login/logout always switch to a brand-new session id (prevents session fixation).
  middleware.rotate = async (req, res, userId) => {
        if (req.session) {
      await db('sessions').where({ id_hash: req.session.id_hash }).del();
      events.emit('session-ended', req.session.id_hash); // closes WebSocket connections of this session
    }
    req.session = await create(res, userId);
    req.userId = userId || null;
  };

    middleware.destroyAllForUser = async (userId) => {
    await db('sessions').where({ user_id: userId }).del();
    events.emit('user-sessions-ended', userId);
  };

  middleware.cleanup = async () => {
    await db('sessions').where('expires_at', '<', Date.now()).del();
    await db('otps').where('expires_at', '<', Date.now()).del();
    // accounts that never verified their email within 24h are removed
    await db('users').where({ email_verified: false }).andWhere('created_at', '<', Date.now() - 86400000).del();
  };

  return middleware;
}

// CSRF: every state-changing request must carry the session's token in a header,
// and the Origin must be our own site.
function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const origin = req.get('origin');
  if (origin) {
    let ok = false;
    try {
      ok = new URL(origin).host === req.get('host');
    } catch {}
    if (!ok) return res.status(403).json({ error: 'Request blocked (origin).' });
  }
  const token = req.get('x-csrf-token');
  if (!req.session || !token || !safeEqual(token, req.session.csrf_token)) {
    return res.status(403).json({ error: 'The page is out of date. Please refresh and try again.' });
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.userId) return res.status(401).json({ error: 'Please log in first.' });
  next();
}

// Used by the WebSocket upgrade, where Express middleware does not run.
// Returns { userId, idHash } for a valid logged-in session, otherwise null.
async function authenticateRaw(db, cookieHeader) {
  if (!cookieHeader) return null;
  let raw = null;
  for (const part of String(cookieHeader).split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === config.session.cookieName) raw = part.slice(i + 1).trim();
  }
  if (!raw || raw.length < 20 || raw.length > 100) return null;
  const idHash = sha256(raw);
  const row = await db('sessions').where({ id_hash: idHash }).first();
  if (!row || !row.user_id || row.expires_at < Date.now()) return null;
  return { userId: row.user_id, idHash };
}

module.exports = { sessionMiddleware, csrfProtection, requireAuth, authenticateRaw };