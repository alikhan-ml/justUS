const crypto = require('crypto');
const { config } = require('./config');

const hmac = (code, otpId) =>
  crypto.createHmac('sha256', config.appSecret).update(`${otpId}:${code}`).digest('hex');

const safeEqualHex = (a, b) => {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
};

// Creates a new OTP, invalidating any earlier one for the same user+purpose.
// Returns { code } or { cooldown: seconds } if asked again too quickly.
async function issueOtp(db, userId, purpose) {
  const now = Date.now();
  const last = await db('otps').where({ user_id: userId, purpose }).orderBy('created_at', 'desc').first();
  if (last) {
    const wait = Math.ceil((last.created_at + config.otp.resendCooldownSeconds * 1000 - now) / 1000);
    if (wait > 0) return { cooldown: wait };
  }
  await db('otps').where({ user_id: userId, purpose }).del();

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const [row] = await db('otps')
    .insert({ user_id: userId, purpose, code_hash: 'x', expires_at: now + config.otp.ttlMinutes * 60 * 1000, attempts: 0, created_at: now })
    .returning('id');
  const id = typeof row === 'object' ? row.id : row;
  await db('otps').where({ id }).update({ code_hash: hmac(code, id) });
  return { code };
}

// Returns true only when the code is right, unexpired, and attempts remain. Consumes it on success.
async function checkOtp(db, userId, purpose, code) {
  const row = await db('otps').where({ user_id: userId, purpose }).orderBy('created_at', 'desc').first();
  if (!row) return false;
  if (row.expires_at < Date.now() || row.attempts >= config.otp.maxAttempts) {
    await db('otps').where({ id: row.id }).del();
    return false;
  }
  // count the attempt BEFORE comparing, so parallel guesses can't sneak past the limit
  await db('otps').where({ id: row.id }).increment('attempts', 1);
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return false;
  if (!safeEqualHex(hmac(code, row.id), row.code_hash)) return false;
  await db('otps').where({ id: row.id }).del();
  return true;
}

module.exports = { issueOtp, checkOtp };