const RESERVED = new Set([
  'admin', 'administrator', 'root', 'support', 'help', 'justus', 'system', 'moderator', 'mod',
  'staff', 'official', 'api', 'login', 'register', 'logout', 'null', 'undefined', 'me',
]);

function cleanUsername(v) {
  if (typeof v !== 'string') return { error: 'Username is required.' };
  const u = v.trim().toLowerCase();
  if (u.length < 3 || u.length > 20) return { error: 'Username must be between 3 and 20 characters.' };
  if (!/^[a-z0-9._]+$/.test(u)) return { error: 'Username can only contain a-z, 0-9, . and _.' };
  if (/^[._]|[._]$/.test(u)) return { error: 'Username cannot start or end with . or _.' };
  if (/[._]{2,}/.test(u)) return { error: 'Username cannot have two consecutive . or _ characters.' };
  if (RESERVED.has(u)) return { error: 'This username is not available.' };
  return { value: u };
}

function cleanEmail(v) {
  if (typeof v !== 'string') return { error: 'Email is required.' };
  const e = v.trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return { error: 'Please enter a valid email.' };
  return { value: e };
}

// Only used for login: we don't reveal format rules, just refuse obviously bad input.
function looseString(v, max) {
  return typeof v === 'string' && v.length > 0 && v.length <= max ? v : null;
}

module.exports = { cleanUsername, cleanEmail, looseString };