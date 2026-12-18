const { config, assertConfig } = require('./src/config');
const { createDb, migrate } = require('./src/db');
const { createApp } = require('./src/app');
const { attachRealtime } = require('./src/realtime');

async function main() {
  assertConfig();
  const db = createDb();
  await migrate(db);
  const app = createApp(db);

  await app.sessions.cleanup();
  setInterval(() => app.sessions.cleanup().catch((e) => console.error('[cleanup]', e)), 60 * 60 * 1000).unref();

  const server = app.listen(config.port, () => {
    console.log(`JustUs server running on http://localhost:${config.port}`);
  });

  attachRealtime(server, db);
  
  const shutdown = () => server.close(() => db.destroy().then(() => process.exit(0)));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error('\nFailed to start server:', e.message);
  process.exit(1);
});
