const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { config } = require('./config');
const { sessionMiddleware } = require('./session');
const authRoutes = require('./routes/auth');
const friendsRoutes = require('./routes/friends');
const chatRoutes = require('./routes/chat');
const uploadRoutes = require('./routes/upload');

function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  // Security headers. No inline scripts allowed anywhere (strong XSS protection).
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'"],
          'img-src': ["'self'", 'data:'],
           // WebSocket for chat. Some browsers don't treat 'self' as covering ws://, so allow our own host explicitly.
          'connect-src': [
            "'self'",
            'stun:',
            (req) => (/^[a-z0-9.:\[\]-]+$/i.test(req.headers.host || '') ? `${config.isProd ? 'wss' : 'ws'}://${req.headers.host}` : "'self'"),
          ],
          'object-src': ["'none'"],
          'frame-ancestors': ["'none'"],
          'form-action': ["'self'"],
          'base-uri': ["'self'"],
          'upgrade-insecure-requests': config.isProd ? [] : null, // only when deployed on HTTPS
        },
      },
      strictTransportSecurity: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
    })
  );

  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: config.limits.globalMax,
      standardHeaders: true,
      legacyHeaders: false,
      keyGenerator: (req) => ipKeyGenerator(req.ip),
      handler: (req, res) => res.status(429).json({ error: 'Too many requests. Please try again later.' }),
    })
  );

  app.use(express.json({ limit: '10kb', strict: true }));
  app.use(cookieParser());

  const sessions = sessionMiddleware(db);
  app.sessions = sessions;

  // Specific body limit for image uploads
  app.use('/api/upload', express.json({ limit: '10mb' }));

  // API
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', sessions);
  app.use('/api', authRoutes(db, sessions));
  app.use('/api', friendsRoutes(db));
  app.use('/api', chatRoutes(db));
  app.use('/api', uploadRoutes());
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // Serve user uploads
  const uploadsDir = path.join(__dirname, '..', 'uploads');
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  app.use('/uploads', express.static(uploadsDir, { maxAge: '30d' }));

  // "/" shows home when logged in, otherwise login page
  const pub = path.join(__dirname, '..', 'public');
  app.get('/', sessions, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(pub, req.userId ? 'home.html' : 'login.html'));
  });

  // Protected pages: home, profile, friends, chat
  app.get(['/home', '/home.html'], sessions, (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.userId) return res.redirect('/login');
    res.sendFile(path.join(pub, 'home.html'));
  });

  app.get(['/profile', '/profile.html'], sessions, (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.userId) return res.redirect('/login');
    res.sendFile(path.join(pub, 'profile.html'));
  });

  app.get(['/friends', '/friends.html'], sessions, (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.userId) return res.redirect('/login');
    res.sendFile(path.join(pub, 'friends.html'));
  });

  app.get(['/chat', '/chat.html'], sessions, (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.userId) return res.redirect('/login');
    res.sendFile(path.join(pub, 'chat.html'));
  });
  app.use(express.static(pub, { extensions: ['html'], index: false, dotfiles: 'ignore' }));

  // Errors: never leak details to the browser
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
      return res.status(400).json({ error: 'The request is not valid.' });
    }
    console.error('[error]', err);
    res.status(500).json({ error: 'Something went wrong. Please try again later.' });
  });

  return app;
}

module.exports = { createApp };