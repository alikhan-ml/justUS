const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../src/app');
const { createDb, migrate } = require('../src/db');

// Client helper
class Client {
  constructor(origin) {
    this.origin = origin;
    this.cookies = '';
    this.csrf = null;
  }
  async get(path) {
    const res = await fetch(this.origin + path, {
      headers: { cookie: this.cookies },
      redirect: 'manual',
    });
    this.extractCookies(res);
    return res;
  }
  async token() {
    if (this.csrf) return this.csrf;
    const res = await this.get('/api/csrf');
    const json = await res.json();
    this.csrf = json.csrfToken;
    return this.csrf;
  }
  async post(path, body = {}) {
    const t = await this.token();
    const res = await fetch(this.origin + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': t,
        origin: this.origin,
        cookie: this.cookies,
      },
      body: JSON.stringify(body),
      redirect: 'manual',
    });
    this.extractCookies(res);
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data: json };
  }
  extractCookies(res) {
    const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
    for (const c of raw) {
      if (!c) continue;
      const part = c.split(';')[0];
      if (part) this.cookies = part;
    }
  }
}

async function registerAndLogin(client, username, email, password, db) {
  await client.post('/api/register', { username, email, password, confirmPassword: password });
  const user = await db('users').where({ username }).first();
  await db('users').where({ id: user.id }).update({ email_verified: true });
  await client.post('/api/login', { username, password });
  client.csrf = null; // refresh CSRF token for the new logged in session
  await client.token();
}

test('profile and friend system test', async () => {
  const dbFile = path.join(__dirname, 'test_pf_' + Date.now() + '.sqlite');
  process.env.DB_CLIENT = 'sqlite';
  process.env.DB_FILENAME = dbFile;

  const db = createDb();
  await migrate(db);
  const app = createApp(db);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;

  try {
    const c1 = new Client(origin);
    const c2 = new Client(origin);

    const u1 = 'alice_' + Date.now();
    const u2 = 'bob_' + Date.now();

    // Register User 1 (Alice) and User 2 (Bob)
    await registerAndLogin(c1, u1, `${u1}@example.com`, 'SuperSecret123!', db);
    await registerAndLogin(c2, u2, `${u2}@example.com`, 'SuperSecret123!', db);

    // 1. Profile: Alice updates her name, DOB, bio, and all new profile fields
    const profRes = await c1.post('/api/profile', {
      displayName: 'Alice Wonderland',
      dob: '2000-01-15',
      bio: 'Love adventures and books',
      gender: 'Female',
      phone: '+91 9876543210',
      location: 'Paris, France',
      relationshipStatus: 'In a relationship',
      interests: 'Reading, Coding',
      coverPhoto: '/uploads/cover.jpg',
      settings: {
        privacy: { visibility: 'Friends' },
        notifications: { messages: true },
        appearance: { theme: 'dark' },
      },
    });
    assert.equal(profRes.ok, true);
    assert.equal(profRes.data.user.displayName, 'Alice Wonderland');
    assert.equal(profRes.data.user.dob, '2000-01-15');
    assert.equal(profRes.data.user.gender, 'Female');
    assert.equal(profRes.data.user.phone, '+91 9876543210');
    assert.equal(profRes.data.user.location, 'Paris, France');
    assert.equal(profRes.data.user.relationshipStatus, 'In a relationship');
    assert.equal(profRes.data.user.interests, 'Reading, Coding');
    assert.equal(profRes.data.user.coverPhoto, '/uploads/cover.jpg');
    assert.equal(profRes.data.user.settings.appearance.theme, 'dark');

    // Check GET /api/me
    const meRes = await c1.get('/api/me');
    const meJson = await meRes.json();
    assert.equal(meJson.user.displayName, 'Alice Wonderland');
    assert.equal(meJson.user.dob, '2000-01-15');
    assert.equal(meJson.user.bio, 'Love adventures and books');
    assert.equal(meJson.user.gender, 'Female');
    assert.equal(meJson.user.phone, '+91 9876543210');
    assert.equal(meJson.user.location, 'Paris, France');
    assert.equal(meJson.user.relationshipStatus, 'In a relationship');
    assert.equal(meJson.user.interests, 'Reading, Coding');
    assert.equal(meJson.user.coverPhoto, '/uploads/cover.jpg');
    assert.equal(meJson.user.settings.privacy.visibility, 'Friends');

    // 2. Friends: Bob searches for Alice
    const searchRes = await c2.get('/api/users/search?q=' + u1);
    const searchJson = await searchRes.json();
    assert.equal(searchJson.users.length, 1);
    assert.equal(searchJson.users[0].username, u1);
    assert.equal(searchJson.users[0].relation, 'none');

    // Bob sends friend request to Alice
    const reqRes = await c2.post('/api/friends/request', { username: u1 });
    assert.equal(reqRes.ok, true);

    // Check Alice's incoming requests
    const aliceFrndRes = await c1.get('/api/friends');
    const aliceFrndJson = await aliceFrndRes.json();
    assert.equal(aliceFrndJson.incoming.length, 1);
    assert.equal(aliceFrndJson.incoming[0].username, u2);

    // Check Bob's outgoing requests
    const bobFrndRes = await c2.get('/api/friends');
    const bobFrndJson = await bobFrndRes.json();
    assert.equal(bobFrndJson.outgoing.length, 1);
    assert.equal(bobFrndJson.outgoing[0].username, u1);

    // Alice accepts Bob's friend request
    const acceptRes = await c1.post('/api/friends/accept', { username: u2 });
    assert.equal(acceptRes.ok, true);

    // Now they are friends!
    const aliceUpdated = await (await c1.get('/api/friends')).json();
    assert.equal(aliceUpdated.friends.length, 1);
    assert.equal(aliceUpdated.friends[0].username, u2);
    assert.equal(aliceUpdated.incoming.length, 0);

    const bobUpdated = await (await c2.get('/api/friends')).json();
    assert.equal(bobUpdated.friends.length, 1);
    assert.equal(bobUpdated.friends[0].username, u1);
    assert.equal(bobUpdated.outgoing.length, 0);
  } finally {
    server.close();
    await db.destroy();
    if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
  }
});
