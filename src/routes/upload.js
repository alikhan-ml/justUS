const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { csrfProtection, requireAuth } = require('../session');

module.exports = function uploadRoutes() {
  const router = express.Router();
  const uploadsDir = path.join(__dirname, '..', '..', 'uploads');

  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  router.post('/upload', requireAuth, csrfProtection, (req, res) => {
    try {
      const { data } = req.body || {};
      if (typeof data !== 'string' || !data.startsWith('data:image/')) {
        return res.status(400).json({ error: 'Please upload a valid image file.' });
      }

      const match = data.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ error: 'Unsupported image format.' });
      }

      const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
      const buffer = Buffer.from(match[2], 'base64');

      // Max size: 5MB
      if (buffer.length > 5 * 1024 * 1024) {
        return res.status(400).json({ error: 'Image size must be less than 5MB.' });
      }

      const filename = crypto.randomUUID() + '.' + ext;
      const filepath = path.join(uploadsDir, filename);

      fs.writeFileSync(filepath, buffer);
      return res.json({ ok: true, url: '/uploads/' + filename });
    } catch (err) {
      console.error('[upload error]', err);
      return res.status(500).json({ error: 'Failed to upload photo.' });
    }
  });

  return router;
};
