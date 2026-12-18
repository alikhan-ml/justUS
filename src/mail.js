const nodemailer = require('nodemailer');
const { config } = require('./config');

let transporter = null;
if (config.mail.host) {
  transporter = nodemailer.createTransport({
    host: config.mail.host,
    port: config.mail.port,
    secure: config.mail.secure,
    auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
  });
}

// Used by tests to read the OTP without a real inbox.
const outbox = [];

async function sendMail({ to, subject, text }) {
  if (config.isTest) {
    outbox.push({ to, subject, text });
    return;
  }
  if (!transporter) {
    // Local development without SMTP: print the email in the terminal instead.
    console.log('\n──────── EMAIL (SMTP is not configured, so showing it in the terminal) ────────');
    console.log(`To: ${to}\nSubject: ${subject}\n\n${text}`);
    console.log('──────────────────────────────────────────────────────────────────────────────\n');
    return;
  }
  await transporter.sendMail({ from: config.mail.from, to, subject, text });
}

function sendOtpEmail(to, username, code, purpose) {
  const minutes = config.otp.ttlMinutes;
  const isReset = purpose === 'reset';
  return sendMail({
    to,
    subject: isReset ? `${config.appName}: password reset code` : `${config.appName}: email verify code`,
    text:
      `Hi ${username},\n\n` +
      `Your ${isReset ? 'password reset' : 'email verification'} code: ${code}\n\n` +
      `This code will expire in ${minutes} minutes. Do not share this code with anyone.\n` +
      `If you did not request this, please ignore this email.\n`,
  });
}

module.exports = { sendMail, sendOtpEmail, outbox };