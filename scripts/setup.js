// Creates .env from .env.example with a random APP_SECRET. Safe to re-run.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const envPath = path.join(root, '.env');
const examplePath = path.join(root, '.env.example');

if (fs.existsSync(envPath)) {
  console.log('.env already exists, nothing was changed.');
  process.exit(0);
}
let text = fs.readFileSync(examplePath, 'utf8');
text = text.replace(/^APP_SECRET=.*$/m, 'APP_SECRET=' + crypto.randomBytes(48).toString('hex'));
fs.writeFileSync(envPath, text, { mode: 0o600 });
console.log('.env created (with a random APP_SECRET).');