const fs = require('fs');
const path = require('path');
const knex = require('knex');
const { config } = require('./config');

// All queries go through knex, so moving from SQLite to Postgres only needs
// DB_CLIENT=pg and DATABASE_URL in .env. Times are stored as integer milliseconds
// so the same code works on both.
function createDb() {
  let db;
  if (config.db.client === 'pg') {
    if (!config.db.url) throw new Error('DATABASE_URL is required when DB_CLIENT=pg.');
    db = knex({
      client: 'pg',
      connection: { connectionString: config.db.url, ssl: config.isProd ? { rejectUnauthorized: false } : false },
      pool: { min: 0, max: 5 },
    });
  } else {
    const filename = config.db.filename;
    if (filename !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
    db = knex({
      client: 'better-sqlite3',
      connection: { filename },
      useNullAsDefault: true,
      pool: {
        min: 1,
        max: 1,
        afterCreate: (conn, done) => {
          conn.pragma('journal_mode = WAL');
          conn.pragma('foreign_keys = ON');
          done(null, conn);
        },
      },
    });
  }
  return db;
}

async function migrate(db) {
  if (!(await db.schema.hasTable('users'))) {
    await db.schema.createTable('users', (t) => {
      t.increments('id');
      t.string('username', 30).notNullable().unique(); // always lowercase
      t.string('email', 254).notNullable().unique(); // always lowercase
      t.string('password_hash', 255).notNullable();
      t.boolean('email_verified').notNullable().defaultTo(false);
      t.bigInteger('created_at').notNullable();
      t.bigInteger('updated_at').notNullable();
    });
  }

  if (!(await db.schema.hasTable('sessions'))) {
    await db.schema.createTable('sessions', (t) => {
      t.string('id_hash', 64).primary(); // sha256 of the cookie value, never the raw value
      t.integer('user_id').nullable().references('id').inTable('users').onDelete('CASCADE');
      t.string('csrf_token', 64).notNullable();
      t.bigInteger('created_at').notNullable();
      t.bigInteger('expires_at').notNullable();
      t.index('user_id');
      t.index('expires_at');
    });
  }

  if (!(await db.schema.hasTable('otps'))) {
    await db.schema.createTable('otps', (t) => {
      t.increments('id');
      t.integer('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
      t.string('purpose', 16).notNullable(); // 'verify' | 'reset'
      t.string('code_hash', 64).notNullable();
      t.bigInteger('expires_at').notNullable();
      t.integer('attempts').notNullable().defaultTo(0);
      t.bigInteger('created_at').notNullable();
      t.index(['user_id', 'purpose']);
    });
  }

  if (!(await db.schema.hasTable('friendships'))) {
    await db.schema.createTable('friendships', (t) => {
      t.increments('id');
      t.integer('requester_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
      t.integer('addressee_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
      t.string('status', 10).notNullable(); // 'pending' | 'accepted'
      t.bigInteger('created_at').notNullable();
      t.bigInteger('updated_at').notNullable();
      t.unique(['requester_id', 'addressee_id']);
      t.index('addressee_id');
    });
  }

  if (!(await db.schema.hasTable('blocks'))) {
    await db.schema.createTable('blocks', (t) => {
      t.integer('blocker_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
      t.integer('blocked_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
      t.bigInteger('created_at').notNullable();
      t.primary(['blocker_id', 'blocked_id']);
      t.index('blocked_id');
    });
  }

  if (!(await db.schema.hasTable('messages'))) {
    await db.schema.createTable('messages', (t) => {
      t.increments('id');
      t.integer('sender_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
      t.integer('receiver_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
      t.text('body').notNullable();
      t.string('kind', 10).notNullable().defaultTo('text');
      t.text('media_url').nullable();
      t.bigInteger('created_at').notNullable();
      t.bigInteger('read_at').nullable();
      t.index(['sender_id', 'receiver_id', 'id']);
      t.index(['receiver_id', 'sender_id', 'read_at']);
    });
  }

  // Incremental migrations for existing databases
  if (await db.schema.hasTable('users')) {
    if (!(await db.schema.hasColumn('users', 'display_name'))) {
      await db.schema.alterTable('users', (t) => {
        t.string('display_name', 50).nullable();
        t.string('bio', 160).nullable();
        t.text('avatar').nullable();
        t.string('anniversary_date', 20).nullable();
      });
    }
    if (!(await db.schema.hasColumn('users', 'dob'))) {
      await db.schema.alterTable('users', (t) => {
        t.string('dob', 30).nullable();
      });
    }
    if (!(await db.schema.hasColumn('users', 'phone'))) {
      await db.schema.alterTable('users', (t) => {
        t.string('phone', 30).nullable();
        t.string('gender', 30).nullable();
        t.string('location', 100).nullable();
        t.string('relationship_status', 50).nullable();
        t.text('interests').nullable();
        t.text('cover_photo').nullable();
        t.text('settings').nullable();
      });
    }
  }

  if (await db.schema.hasTable('messages')) {
    if (!(await db.schema.hasColumn('messages', 'kind'))) {
      await db.schema.alterTable('messages', (t) => {
        t.string('kind', 10).notNullable().defaultTo('text');
        t.text('media_url').nullable();
      });
    }
  }
}

module.exports = { createDb, migrate };