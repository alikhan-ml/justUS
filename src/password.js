const argon2 = require('argon2');
const zxcvbn = require('zxcvbn');

// argon2id with OWASP-recommended parameters (19 MiB, 2 passes)
const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

const hashPassword = (pw) => argon2.hash(pw, ARGON_OPTS);

async function verifyPassword(hash, pw) {
  try {
    return await argon2.verify(hash, pw);
  } catch {
    return false;
  }
}

// A real hash of a throwaway string. Used so "user not found" takes as long as "wrong password".
let dummyHash;
async function dummyVerify(pw) {
  if (!dummyHash) dummyHash = await hashPassword('dummy-password-for-timing-only');
  await verifyPassword(dummyHash, pw);
}

// Returns a list of problems (English messages). Empty list = password is fine.
// This runs on the SERVER; the browser meter is only a hint.
function checkPasswordStrength(pw, { username = '', email = '' } = {}) {
  const problems = [];
  if (typeof pw !== 'string') return ['Password is in the wrong format.'];
  if (pw.length < 10) problems.push('At least 10 characters are required.');
  if (pw.length > 128) problems.push('Password cannot be longer than 128 characters.');
  if (!/[a-z]/.test(pw)) problems.push('One lowercase letter (a-z) is required.');
  if (!/[A-Z]/.test(pw)) problems.push('One uppercase letter (A-Z) is required.');
  if (!/[0-9]/.test(pw)) problems.push('One number (0-9) is required.');
  if (!/[^A-Za-z0-9]/.test(pw)) problems.push('One symbol (like @ # ! $) is required.');

  const lower = pw.toLowerCase();
  const emailLocal = String(email).split('@')[0].toLowerCase();
  if (username && lower.includes(String(username).toLowerCase())) problems.push('Password must not contain the username.');
  if (emailLocal.length >= 3 && lower.includes(emailLocal)) problems.push('Password must not contain the email name.');

  // zxcvbn catches common passwords (Password@123), keyboard patterns, repeats, dates, etc.
  if (pw.length >= 1 && pw.length <= 128 && problems.length === 0) {
    const r = zxcvbn(pw, [username, emailLocal].filter(Boolean));
    if (r.score < 3) problems.push('Password is too common or easy to guess. Mix in something else (different words, random characters).');
  }
  return problems;
}

module.exports = { hashPassword, verifyPassword, dummyVerify, checkPasswordStrength };