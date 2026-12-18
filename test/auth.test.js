process.env.NODE_ENV = 'test';
process.env.APP_SECRET = 'test-secret-test-secret-test-secret-123456';
process.env.DB_FILENAME = ':memory:';
process.env.RATE_REGISTER_MAX = '1000';
process.env.RATE_OTP_MAX = '1000';
process.env.RATE_GLOBAL_MAX = '100000';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDb, migrate } = require('../src/db');
const { createApp } = require('../src/app');
const { outbox } = require('../src/mail');

let server, base, db;

test.before(async () => {
  db = createDb();
  await migrate(db);
  const app = createApp(db);
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await db.destroy(); });

// minimal browser: keeps cookies, fetches csrf token
class Client {
  constructor() { this.cookies = {}; this.csrf = null; }
  absorb(res) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      this.cookies[pair.slice(0, i)] = pair.slice(i + 1);
    }
  }
  header() { return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; '); }
  async get(path) {
    const res = await fetch(base + path, { headers: { cookie: this.header() }, redirect: 'manual' });
    this.absorb(res);
    return res;
  }
  async token() {
    const res = await this.get('/api/csrf');
    this.csrf = (await res.json()).csrfToken;
  }
  async post(path, data, { csrf = true, headers = {} } = {}) {
    if (csrf && !this.csrf) await this.token();
    const res = await fetch(base + '/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: this.header(), ...(csrf ? { 'x-csrf-token': this.csrf } : {}), ...headers },
      body: JSON.stringify(data),
    });
    this.absorb(res);
    let json = {};
    try { json = await res.json(); } catch {}
    return { status: res.status, json, res };
  }
}

const lastCode = (to) => {
  const m = [...outbox].reverse().find((e) => e.to === to);
  return m && m.text.match(/: (\d{6})/)[1];
};
const GOOD = 'Mango!Sunset#4821xq';

async function registerAndVerify(c, username, email, password = GOOD) {
  const r = await c.post('register', { username, email, password, confirmPassword: password });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const v = await c.post('verify-email', { email, code: lastCode(email) });
  assert.equal(v.status, 200, JSON.stringify(v.json));
}

test('POST without CSRF token is blocked', async () => {
  const c = new Client();
  const r = await c.post('register', { username: 'abc' }, { csrf: false });
  assert.equal(r.status, 403);
});

test('POST from another origin is blocked even with a valid token', async () => {
  const c = new Client();
  await c.token();
  const r = await c.post('login', { username: 'x', password: 'y' }, { headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
});

test('weak passwords are rejected at registration', async () => {
  const c = new Client();
  const bad = ['short1!A', 'alllowercase123!', 'ALLUPPERCASE123!', 'NoNumbersHere!!', 'NoSymbols12345Ab', 'Password@123', 'Qwerty@12345'];
  for (const [i, pw] of bad.entries()) {
    const r = await c.post('register', { username: `weak${i}`, email: `weak${i}@t.com`, password: pw, confirmPassword: pw });
    assert.equal(r.status, 400, `${pw} should be rejected`);
    assert.equal(r.json.field, 'password');
  }
  const r = await c.post('register', { username: 'sameuser', email: 's@t.com', password: 'Sameuser!2024ab', confirmPassword: 'Sameuser!2024ab' });
  assert.equal(r.status, 400, 'password containing username');
  const m = await c.post('register', { username: 'mismatch', email: 'm@t.com', password: GOOD, confirmPassword: GOOD + 'x' });
  assert.equal(m.status, 400);
  assert.equal(m.json.field, 'confirmPassword');
});

test('invalid usernames and emails are rejected', async () => {
  const c = new Client();
  for (const username of ['ab', '.abc', 'a..b', 'has space', 'admin', "x'; DROP TABLE users;--", 'a'.repeat(21)]) {
    const r = await c.post('register', { username, email: 'ok@t.com', password: GOOD, confirmPassword: GOOD });
    assert.equal(r.status, 400, username);
  }
  const r = await c.post('register', { username: 'fine.name', email: 'not-an-email', password: GOOD, confirmPassword: GOOD });
  assert.equal(r.status, 400);
});

test('full flow: register, wrong OTP, verify, login, me, logout', async () => {
  const c = new Client();
  const email = 'ria@t.com';
  const r = await c.post('register', { username: 'Ria', email, password: GOOD, confirmPassword: GOOD });
  assert.equal(r.status, 200);

  // cannot log in before verifying
  const early = await c.post('login', { username: 'ria', password: GOOD });
  assert.equal(early.status, 403);
  assert.equal(early.json.needsVerification, true);

  // OTP was re-sent by the login attempt? (cooldown applies, so use the first code)
  const code = lastCode(email);
  const wrong = code === '000000' ? '111111' : '000000';
  assert.equal((await c.post('verify-email', { email, code: wrong })).status, 400);
  assert.equal((await c.post('verify-email', { email, code })).status, 200);
  assert.equal((await c.post('verify-email', { email, code })).status, 400, 'OTP is single-use');

  const before = c.cookies['justus_sid'];
  const login = await c.post('login', { username: 'RIA', password: GOOD }); // case-insensitive username
  assert.equal(login.status, 200);
  assert.notEqual(c.cookies['justus_sid'], before, 'session id must change on login');

  const setCookie = login.res.headers.getSetCookie().join(' ');
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);

  const me = await c.get('/api/me');
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.username, 'ria');

  const oldSid = c.cookies['justus_sid'];
  await c.token();
  assert.equal((await c.post('logout', {})).status, 200);
  const stolen = new Client();
  stolen.cookies['justus_sid'] = oldSid;
  assert.equal((await stolen.get('/api/me')).status, 401, 'old session is dead on the server');
  assert.equal((await c.get('/api/me')).status, 401);
});

test('OTP is stored hashed, never in plain text', async () => {
  const c = new Client();
  await c.post('register', { username: 'hashy', email: 'hashy@t.com', password: GOOD, confirmPassword: GOOD });
  const code = lastCode('hashy@t.com');
  const rows = await db('otps');
  assert.ok(rows.every((r) => r.code_hash !== code && r.code_hash.length === 64));
  const users = await db('users');
  assert.ok(users.every((u) => u.password_hash.startsWith('$argon2id$')));
  const sess = await db('sessions');
  assert.ok(sess.every((s) => s.id_hash.length === 64));
});

test('username taken: 409; email already verified: same reply, no email sent', async () => {
  const a = new Client();
  await registerAndVerify(a, 'taken1', 'taken1@t.com');
  const b = new Client();
  const dupUser = await b.post('register', { username: 'taken1', email: 'other@t.com', password: GOOD, confirmPassword: GOOD });
  assert.equal(dupUser.status, 409);

  const mails = outbox.length;
  const dupEmail = await b.post('register', { username: 'newname1', email: 'taken1@t.com', password: GOOD, confirmPassword: GOOD });
  assert.equal(dupEmail.status, 200, 'does not reveal that the email exists');
  assert.equal(outbox.length, mails, 'no email sent to the existing account');
  assert.equal(await db('users').where({ username: 'newname1' }).first(), undefined);
});

test('login errors are identical for unknown user and wrong password', async () => {
  const c = new Client();
  await registerAndVerify(c, 'same1', 'same1@t.com');
  const wrongPw = await c.post('login', { username: 'same1', password: 'Wrong!Pass123zz' });
  const noUser = await c.post('login', { username: 'nobody99', password: 'Wrong!Pass123zz' });
  assert.equal(wrongPw.status, 401);
  assert.equal(noUser.status, 401);
  assert.deepEqual(wrongPw.json, noUser.json);
});

test('SQL injection in login does nothing', async () => {
  const c = new Client();
  const r = await c.post('login', { username: "' OR '1'='1", password: "' OR '1'='1" });
  assert.equal(r.status, 401);
  const r2 = await c.post('login', { username: { $ne: null }, password: ['x'] });
  assert.equal(r2.status, 401);
  assert.ok((await db('users').count({ n: '*' }).first()).n >= 0);
});

test('login is locked after 5 wrong attempts', async () => {
  const c = new Client();
  await registerAndVerify(c, 'locky', 'locky@t.com');
  for (let i = 0; i < 5; i++) assert.equal((await c.post('login', { username: 'locky', password: 'Nope!Nope!123x' })).status, 401);
  const blocked = await c.post('login', { username: 'locky', password: GOOD }); // even the RIGHT password is refused now
  assert.equal(blocked.status, 429);
});

test('OTP allows only 5 wrong guesses', async () => {
  const c = new Client();
  await c.post('register', { username: 'guesser', email: 'guesser@t.com', password: GOOD, confirmPassword: GOOD });
  const code = lastCode('guesser@t.com');
  const wrong = code === '123456' ? '654321' : '123456';
  for (let i = 0; i < 5; i++) assert.equal((await c.post('verify-email', { email: 'guesser@t.com', code: wrong })).status, 400);
  assert.equal((await c.post('verify-email', { email: 'guesser@t.com', code })).status, 400, 'right code too late');
});

test('OTP resend has a cooldown', async () => {
  const c = new Client();
  await c.post('register', { username: 'cool1', email: 'cool1@t.com', password: GOOD, confirmPassword: GOOD });
  const n = outbox.length;
  const r = await c.post('resend-otp', { email: 'cool1@t.com', purpose: 'verify' });
  assert.equal(r.status, 200);
  assert.equal(outbox.length, n, 'no second email within 60 seconds');
});

test('forgot + reset password; old sessions die; old password stops working', async () => {
  const phone = new Client();
  await registerAndVerify(phone, 'reset1', 'reset1@t.com');
  assert.equal((await phone.post('login', { username: 'reset1', password: GOOD })).status, 200);
  assert.equal((await phone.get('/api/me')).status, 200);

  const c = new Client();
  const unknown = await c.post('forgot', { email: 'ghost@t.com' });
  const known = await c.post('forgot', { email: 'reset1@t.com' });
  assert.deepEqual(unknown.json, known.json, 'same reply whether or not the email exists');
  assert.equal(outbox.filter((m) => m.to === 'ghost@t.com').length, 0);

  const code = lastCode('reset1@t.com');
  assert.match(outbox[outbox.length - 1].subject, /reset/i);

  const weak = await c.post('reset', { email: 'reset1@t.com', code, password: 'weakpass', confirmPassword: 'weakpass' });
  assert.equal(weak.status, 400);
  const bad = await c.post('reset', { email: 'reset1@t.com', code: code === '000000' ? '111111' : '000000', password: 'New#Tiger!7291zz', confirmPassword: 'New#Tiger!7291zz' });
  assert.equal(bad.status, 400);

  const ok = await c.post('reset', { email: 'reset1@t.com', code, password: 'New#Tiger!7291zz', confirmPassword: 'New#Tiger!7291zz' });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));

  assert.equal((await phone.get('/api/me')).status, 401, 'logged out everywhere');
  assert.equal((await c.post('login', { username: 'reset1', password: GOOD })).status, 401);
  assert.equal((await c.post('login', { username: 'reset1', password: 'New#Tiger!7291zz' })).status, 200);
});

test('security headers and page protection', async () => {
  const c = new Client();
  const page = await c.get('/login');
  assert.equal(page.status, 200);
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('x-powered-by'), null);

  const home = await c.get('/home');
  assert.equal(home.status, 302, 'home redirects when logged out');
  assert.equal(home.headers.get('location'), '/login');
  const homeHtml = await c.get('/home.html');
  assert.equal(homeHtml.status, 302);

  const root = await c.get('/');
  assert.match(await root.text(), /Login/);

  for (const p of ['/.env', '/package.json', '/server.js', '/src/config.js', '/data/justus.sqlite']) {
    assert.notEqual((await c.get(p)).status, 200, p);
  }
});

test('oversized and malformed bodies are refused cleanly', async () => {
  const c = new Client();
  await c.token();
  const big = await fetch(base + '/api/login', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: c.header(), 'x-csrf-token': c.csrf },
    body: JSON.stringify({ username: 'a', password: 'x'.repeat(50000) }),
  });
  assert.equal(big.status, 400);
  const bad = await fetch(base + '/api/login', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie: c.header(), 'x-csrf-token': c.csrf }, body: '{not json',
  });
  assert.equal(bad.status, 400);
});
