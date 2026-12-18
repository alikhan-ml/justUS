const express = require('express');
const { requireAuth } = require('../session');

module.exports = function chatRoutes(db) {
  const router = express.Router();

  // GET /api/chat/:username/messages - Fetch chat history with a friend
  router.get('/chat/:username/messages', requireAuth, async (req, res, next) => {
    try {
      const myId = req.userId;
      const targetUsername = String(req.params.username || '').trim().toLowerCase();

      const target = await db('users').where({ username: targetUsername }).first();
      if (!target) {
        return res.status(404).json({ error: 'User not found.' });
      }

      // Check if they are friends
      const friendship = await db('friendships')
        .where({ status: 'accepted' })
        .andWhere(function () {
          this.where({ requester_id: myId, addressee_id: target.id })
              .orWhere({ requester_id: target.id, addressee_id: myId });
        })
        .first();

      if (!friendship) {
        return res.status(403).json({ error: 'You can only message confirmed friends.' });
      }

      const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 60, 1), 100);

      const rows = await db('messages')
        .where(function () {
          this.where({ sender_id: myId, receiver_id: target.id })
              .orWhere({ sender_id: target.id, receiver_id: myId });
        })
        .orderBy('created_at', 'desc')
        .limit(limit);

      // Mark incoming messages as read
      await db('messages')
        .where({ sender_id: target.id, receiver_id: myId, read_at: null })
        .update({ read_at: Date.now() });

      // Return chronological messages
      const messages = rows.reverse().map((m) => ({
        id: m.id,
        from: m.sender_id === myId ? req.session && req.session.username : target.username,
        fromId: m.sender_id,
        to: m.receiver_id === myId ? req.session && req.session.username : target.username,
        toId: m.receiver_id,
        body: m.body,
        kind: m.kind,
        mediaUrl: m.media_url,
        at: Number(m.created_at),
        read: m.read_at !== null,
      }));

      // Map sender username accurately
      const myUser = await db('users').where({ id: myId }).first();
      messages.forEach((m) => {
        m.from = m.fromId === myId ? myUser.username : target.username;
        m.to = m.toId === myId ? myUser.username : target.username;
      });

      res.json({ messages });
    } catch (err) {
      next(err);
    }
  });

  return router;
};
