const express = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { config } = require('../config');
const { hashPassword, verifyPassword, dummyVerify, checkPasswordStrength } = require('../password');
const { issueOtp, checkOtp } = require('../otp');
const { sendOtpEmail } = require('../mail');
const { cleanUsername, cleanEmail, looseString } = require('../validate');
const { csrfProtection, requireAuth } = require('../session');

const BAD_CODE = 'The code is incorrect or has expired. Please request a new code.';
const GENERIC_SENT = 'If this email is valid, a code has been sent.';

function limiter({ windowMs, max, key, message, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    keyGenerator: key || ((req) => ipKeyGenerator(req.ip)),
    handler: (req, res) => res.status(429).json({ error: message }),
  });
}

module.exports = function authRoutes(db, sessions) {
  const router = express.Router();
  const MIN15 = 15 * 60 * 1000;
  const HOUR = 60 * 60 * 1000;
  const L = config.limits;

  const loginByUser = limiter({
    windowMs: MIN15,
    max: L.loginMax,
    skipSuccessfulRequests: true,
    key: (req) => `${ipKeyGenerator(req.ip)}|${String((req.body && req.body.username) || '').toLowerCase().slice(0, 40)}`,
    message: 'Too many failed attempts. Please try again after 15 minutes.',
  });
  const loginByIp = limiter({
    windowMs: MIN15,
    max: L.loginMax * 4,
    skipSuccessfulRequests: true,
    message: 'Too many failed attempts. Please try again after 15 minutes.',
  });
  const registerLimit = limiter({ windowMs: HOUR, max: L.registerMax, message: 'Too many registration attempts. Please come back later.' });
  const otpLimit = limiter({ windowMs: HOUR, max: L.otpMax, message: 'Too many code requests. Please try again later.' });

  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const body = (req) => (req.body && typeof req.body === 'object' ? req.body : {});

  // ---- CSRF token (also creates the anonymous session) ----
  router.get('/csrf', wrap(async (req, res) => {
    const s = await sessions.ensure(req, res);
    res.json({ csrfToken: s.csrf_token });
  }));

  function parseSettings(s) {
    if (!s) return {};
    if (typeof s === 'object') return s;
    try { return JSON.parse(s); } catch { return {}; }
  }

  function userToDto(u) {
    return {
      id: u.id,
      username: u.username,
      email: u.email,
      emailVerified: Boolean(u.email_verified),
      displayName: u.display_name || u.username,
      bio: u.bio || '',
      avatar: u.avatar || '',
      dob: u.dob || '',
      phone: u.phone || '',
      gender: u.gender || '',
      location: u.location || '',
      relationshipStatus: u.relationship_status || '',
      interests: u.interests || '',
      coverPhoto: u.cover_photo || '',
      settings: parseSettings(u.settings),
      anniversaryDate: u.anniversary_date || '',
    };
  }

  router.get('/me', requireAuth, wrap(async (req, res) => {
    const u = await db('users').where({ id: req.userId }).first();
    if (!u) return res.status(401).json({ error: 'Please log in first.' });
    res.json({ user: userToDto(u) });
  }));

  // ---- Get single user profile ----
  router.get('/users/profile/:username', requireAuth, wrap(async (req, res) => {
    const u = await db('users').where({ username: req.params.username.toLowerCase() }).first();
    if (!u) return res.status(404).json({ error: 'User not found.' });
    res.json({ user: userToDto(u) });
  }));

  // Everything below changes state => CSRF check
  router.use(csrfProtection);

  // ---- Profile update ----
  router.post('/profile', requireAuth, wrap(async (req, res) => {
    const b = body(req);
    const updates = { updated_at: Date.now() };

    if (typeof b.displayName === 'string') {
      const dn = b.displayName.trim().slice(0, 50);
      updates.display_name = dn || null;
    }
    if (typeof b.bio === 'string') {
      updates.bio = b.bio.trim().slice(0, 160);
    }
    if (typeof b.avatar === 'string') {
      updates.avatar = b.avatar.trim().slice(0, 5000);
    }
    if (typeof b.dob === 'string') {
      updates.dob = b.dob.trim().slice(0, 30);
    }
    if (typeof b.anniversaryDate === 'string') {
      const d = b.anniversaryDate.trim().slice(0, 20);
      updates.anniversary_date = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
    }
    if (typeof b.phone === 'string') {
      updates.phone = b.phone.trim().slice(0, 30);
    }
    if (typeof b.gender === 'string') {
      updates.gender = b.gender.trim().slice(0, 30);
    }
    if (typeof b.location === 'string') {
      updates.location = b.location.trim().slice(0, 100);
    }
    if (typeof b.relationshipStatus === 'string') {
      updates.relationship_status = b.relationshipStatus.trim().slice(0, 50);
    }
    if (typeof b.interests === 'string') {
      updates.interests = b.interests.trim().slice(0, 500);
    }
    if (typeof b.coverPhoto === 'string') {
      updates.cover_photo = b.coverPhoto.trim().slice(0, 5000);
    }
    if (b.settings && typeof b.settings === 'object') {
      updates.settings = JSON.stringify(b.settings);
    }

    await db('users').where({ id: req.userId }).update(updates);
    const u = await db('users').where({ id: req.userId }).first();
    res.json({
      ok: true,
      user: userToDto(u),
    });
  }));

  // ---- Register ----
  router.post('/register', registerLimit, wrap(async (req, res) => {
    const b = body(req);
    const un = cleanUsername(b.username);
    if (un.error) return res.status(400).json({ error: un.error, field: 'username' });
    const em = cleanEmail(b.email);
    if (em.error) return res.status(400).json({ error: em.error, field: 'email' });
    if (typeof b.password !== 'string' || b.password !== b.confirmPassword) {
      return res.status(400).json({ error: 'Both passwords do not match.', field: 'confirmPassword' });
    }
    const problems = checkPasswordStrength(b.password, { username: un.value, email: em.value });
    if (problems.length) return res.status(400).json({ error: problems[0], problems, field: 'password' });

    const password_hash = await hashPassword(b.password); // done first so all branches take similar time
    const byUser = await db('users').where({ username: un.value }).first();
    const byEmail = await db('users').where({ email: em.value }).first();

    if (byUser && (!byEmail || byUser.id !== byEmail.id)) {
      return res.status(409).json({ error: 'This username is already taken.', field: 'username' });
    }

    const reply = { ok: true, email: em.value, message: 'A code has been sent to your email.' };
    const now = Date.now();
    let user = byEmail;

    if (user && user.email_verified) {
      // Email already has an account. Don't reveal that: same reply, no email sent.
      return res.json(reply);
    }
    try {
      if (user) {
        await db('users').where({ id: user.id }).update({ username: un.value, password_hash, created_at: now, updated_at: now });
      } else {
        const [row] = await db('users')
          .insert({ username: un.value, email: em.value, password_hash, email_verified: false, created_at: now, updated_at: now })
          .returning('id');
        user = { id: typeof row === 'object' ? row.id : row };
      }
    } catch (e) {
      if (/unique|constraint|duplicate/i.test(String(e && e.message))) {
        return res.status(409).json({ error: 'This username is already taken.', field: 'username' });
      }
      throw e;
    }

    const otp = await issueOtp(db, user.id, 'verify');
    if (otp.code) await sendOtpEmail(em.value, un.value, otp.code, 'verify');
    res.json(reply);
  }));

  // ---- Verify email ----
  router.post('/verify-email', otpLimit, wrap(async (req, res) => {
    const b = body(req);
    const em = cleanEmail(b.email);
    if (em.error) return res.status(400).json({ error: BAD_CODE });
    const user = await db('users').where({ email: em.value, email_verified: false }).first();
    if (!user || !(await checkOtp(db, user.id, 'verify', b.code))) {
      return res.status(400).json({ error: BAD_CODE });
    }
    await db('users').where({ id: user.id }).update({ email_verified: true, updated_at: Date.now() });
    res.json({ ok: true, message: 'Email verified. You can now log in.' });
  }));

  // ---- Resend code (verify or reset) ----
  router.post('/resend-otp', otpLimit, wrap(async (req, res) => {
    const b = body(req);
    const em = cleanEmail(b.email);
    const purpose = b.purpose === 'reset' ? 'reset' : 'verify';
    if (!em.error) {
      const user = await db('users').where({ email: em.value, email_verified: purpose === 'reset' }).first();
      if (user) {
        const otp = await issueOtp(db, user.id, purpose);
        if (otp.code) await sendOtpEmail(user.email, user.username, otp.code, purpose);
      }
    }
    res.json({ ok: true, message: GENERIC_SENT }); // identical reply whether or not the account exists
  }));

  // ---- Login ----
  router.post('/login', loginByIp, loginByUser, wrap(async (req, res) => {
    const b = body(req);
    const username = looseString(b.username, 40);
    const password = looseString(b.password, 128);
    const fail = () => res.status(401).json({ error: 'Username or password is incorrect.' });
    if (!username || !password) return fail();

    const user = await db('users').where({ username: username.trim().toLowerCase() }).first();
    if (!user) {
      await dummyVerify(password);
      return fail();
    }
    if (!(await verifyPassword(user.password_hash, password))) return fail();

    if (!user.email_verified) {
      const otp = await issueOtp(db, user.id, 'verify');
      if (otp.code) await sendOtpEmail(user.email, user.username, otp.code, 'verify');
      return res.status(403).json({ error: 'Please verify your email first. A new code has been sent.', needsVerification: true, email: user.email });
    }

    await sessions.rotate(req, res, user.id);
    res.json({ ok: true, user: { username: user.username } });
  }));

  // ---- Logout ----
  router.post('/logout', wrap(async (req, res) => {
    await sessions.rotate(req, res, null); // deletes the logged-in session on the server
    res.json({ ok: true });
  }));

  // ---- Forgot password ----
  router.post('/forgot', otpLimit, wrap(async (req, res) => {
    const em = cleanEmail(body(req).email);
    if (!em.error) {
      const user = await db('users').where({ email: em.value, email_verified: true }).first();
      if (user) {
        const otp = await issueOtp(db, user.id, 'reset');
        if (otp.code) await sendOtpEmail(user.email, user.username, otp.code, 'reset');
      }
    }
    res.json({ ok: true, message: GENERIC_SENT });
  }));

  // ---- Reset password ----
  router.post('/reset', otpLimit, wrap(async (req, res) => {
    const b = body(req);
    const em = cleanEmail(b.email);
    if (em.error) return res.status(400).json({ error: BAD_CODE });
    if (typeof b.password !== 'string' || b.password !== b.confirmPassword) {
      return res.status(400).json({ error: 'Both passwords do not match.', field: 'confirmPassword' });
    }
    const user = await db('users').where({ email: em.value, email_verified: true }).first();
    const problems = checkPasswordStrength(b.password, { username: user ? user.username : '', email: em.value });
    if (problems.length) return res.status(400).json({ error: problems[0], problems, field: 'password' });

    if (!user || !(await checkOtp(db, user.id, 'reset', b.code))) {
      return res.status(400).json({ error: BAD_CODE });
    }
    const password_hash = await hashPassword(b.password);
    await db('users').where({ id: user.id }).update({ password_hash, updated_at: Date.now() });
    await sessions.destroyAllForUser(user.id); // every device gets logged out
    res.json({ ok: true, message: 'Password changed. Please log in with your new password.' });
  }));

  return router;
};