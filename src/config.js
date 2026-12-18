require('dotenv').config();

const env = process.env;
const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);

const isProd = env.NODE_ENV === 'production';
const isTest = env.NODE_ENV === 'test';

const config = {
  isProd,
  isTest,
  port: num(env.PORT, 3000),
  appName: 'JustUs',

  // Secret used to hash OTPs and sign things. MUST be long and random in .env
  appSecret: env.APP_SECRET || '',

  // Database. Local: sqlite file. Deploy: set DB_CLIENT=pg and DATABASE_URL=postgres://...
  db: {
    client: env.DB_CLIENT || 'sqlite',
    filename: env.DB_FILENAME || './data/justus.sqlite',
    url: env.DATABASE_URL || '',
  },

  // Behind a proxy (Render, Fly, Vercel...) set TRUST_PROXY=1 so rate limits see the real IP
  trustProxy: env.TRUST_PROXY ? (Number.isNaN(Number(env.TRUST_PROXY)) ? env.TRUST_PROXY : Number(env.TRUST_PROXY)) : false,

  session: {
    cookieName: isProd ? '__Host-justus_sid' : 'justus_sid',
    loggedInDays: num(env.SESSION_DAYS, 7),
    anonHours: 24,
  },

  otp: {
    ttlMinutes: 10,
    maxAttempts: 5,
    resendCooldownSeconds: 60,
  },

  limits: {
    loginMax: num(env.RATE_LOGIN_MAX, 5), // wrong tries per 15 min per IP+username
    registerMax: num(env.RATE_REGISTER_MAX, 10), // per hour per IP
    otpMax: num(env.RATE_OTP_MAX, 10), // otp send/verify calls per hour per IP
    globalMax: num(env.RATE_GLOBAL_MAX, 300), // per 15 min per IP
  },

  mail: {
    host: env.SMTP_HOST || '',
    port: num(env.SMTP_PORT, 587),
    secure: env.SMTP_SECURE === 'true',
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'JustUs <no-reply@justus.local>',
  },
};

function assertConfig() {
  if (!config.appSecret || config.appSecret.length < 32) {
    throw new Error(
      'APP_SECRET is missing or too short (at least 32 characters). Add it to the .env file. To generate one:\n' +
        "  node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
    );
  }
  if (isProd && !config.mail.host) {
    throw new Error('SMTP_HOST is required in production (for email OTPs).');
  }
}

module.exports = { config, assertConfig };