const express = require('express');
const { csrfProtection, requireAuth } = require('../session');

module.exports = function friendsRoutes(db) {
  const router = express.Router();

  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const body = (req) => (req.body && typeof req.body === 'object' ? req.body : {});

  // GET /api/friends - List current friends, incoming requests, and outgoing requests
  router.get('/friends', requireAuth, wrap(async (req, res) => {
    const myId = req.userId;

    // Accepted friends
    const acceptedRows = await db('friendships')
      .where({ status: 'accepted' })
      .andWhere(function () {
        this.where({ requester_id: myId }).orWhere({ addressee_id: myId });
      });

    const friendIds = acceptedRows.map((r) => (r.requester_id === myId ? r.addressee_id : r.requester_id));
    const rawFriends = friendIds.length
      ? await db('users')
          .whereIn('id', friendIds)
          .select('id', 'username', 'email', 'display_name as displayName', 'avatar', 'bio', 'dob')
      : [];

    // For each friend, attach latest chat message info & sort by activity
    const friends = await Promise.all(
      rawFriends.map(async (f) => {
        const lastMsg = await db('messages')
          .where(function () {
            this.where({ sender_id: myId, receiver_id: f.id })
                .orWhere({ sender_id: f.id, receiver_id: myId });
          })
          .orderBy('created_at', 'desc')
          .first();

        const unreadRow = await db('messages')
          .where({ sender_id: f.id, receiver_id: myId, read_at: null })
          .count('id as count')
          .first();

        const unreadCount = Number((unreadRow && unreadRow.count) || 0);

        return {
          ...f,
          lastMessage: lastMsg
            ? {
                body: lastMsg.body,
                kind: lastMsg.kind,
                at: Number(lastMsg.created_at),
                fromMe: lastMsg.sender_id === myId,
              }
            : null,
          unreadCount,
          lastActivityAt: lastMsg ? Number(lastMsg.created_at) : 0,
        };
      })
    );

    // Sort: ongoing active chats first, then newly added friends
    friends.sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0));

    // Incoming pending requests (others requested me)
    const incomingRows = await db('friendships')
      .where({ addressee_id: myId, status: 'pending' })
      .select('requester_id');
    const incomingIds = incomingRows.map((r) => r.requester_id);
    const incoming = incomingIds.length
      ? await db('users')
          .whereIn('id', incomingIds)
          .select('id', 'username', 'display_name as displayName', 'avatar', 'bio', 'dob')
      : [];

    // Outgoing pending requests (I requested others)
    const outgoingRows = await db('friendships')
      .where({ requester_id: myId, status: 'pending' })
      .select('addressee_id');
    const outgoingIds = outgoingRows.map((r) => r.addressee_id);
    const outgoing = outgoingIds.length
      ? await db('users')
          .whereIn('id', outgoingIds)
          .select('id', 'username', 'display_name as displayName', 'avatar', 'bio', 'dob')
      : [];

    res.json({
      friends,
      incoming,
      outgoing,
    });
  }));

  // GET /api/users/search?q=query - Search users by username or name
  router.get('/users/search', requireAuth, wrap(async (req, res) => {
    const myId = req.userId;
    const q = String(req.query.q || '').trim().toLowerCase();

    if (!q || q.length < 1) {
      return res.json({ users: [] });
    }

    const matches = await db('users')
      .where('id', '!=', myId)
      .andWhere(function () {
        this.where('username', 'like', `%${q}%`).orWhere('display_name', 'like', `%${q}%`);
      })
      .select('id', 'username', 'display_name as displayName', 'avatar', 'bio')
      .limit(20);

    if (!matches.length) {
      return res.json({ users: [] });
    }

    const targetIds = matches.map((u) => u.id);
    const friendships = await db('friendships')
      .where(function () {
        this.where({ requester_id: myId }).whereIn('addressee_id', targetIds);
      })
      .orWhere(function () {
        this.whereIn('requester_id', targetIds).where({ addressee_id: myId });
      });

    const results = matches.map((u) => {
      let relation = 'none';
      const f = friendships.find(
        (row) => (row.requester_id === myId && row.addressee_id === u.id) ||
                 (row.requester_id === u.id && row.addressee_id === myId)
      );

      if (f) {
        if (f.status === 'accepted') {
          relation = 'friends';
        } else if (f.requester_id === myId) {
          relation = 'request_sent';
        } else {
          relation = 'request_received';
        }
      }

      return {
        id: u.id,
        username: u.username,
        displayName: u.displayName || u.username,
        avatar: u.avatar || '',
        bio: u.bio || '',
        relation,
      };
    });

    res.json({ users: results });
  }));

  // All modification endpoints require CSRF
  router.use(csrfProtection);

  // POST /api/friends/request - Send friend request
  router.post('/friends/request', requireAuth, wrap(async (req, res) => {
    const targetUsername = String(body(req).username || '').trim().toLowerCase();
    if (!targetUsername) {
      return res.status(400).json({ error: 'Username is required.' });
    }

    const target = await db('users').where({ username: targetUsername }).first();
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (target.id === req.userId) {
      return res.status(400).json({ error: 'You cannot add yourself as a friend.' });
    }

    const existing = await db('friendships')
      .where(function () {
        this.where({ requester_id: req.userId, addressee_id: target.id })
            .orWhere({ requester_id: target.id, addressee_id: req.userId });
      })
      .first();

    const now = Date.now();
    if (existing) {
      if (existing.status === 'accepted') {
        return res.json({ ok: true, message: 'You are already friends.' });
      }
      if (existing.requester_id === req.userId) {
        return res.json({ ok: true, message: 'Friend request already sent.' });
      }
      // Target had already sent us a request, so accept it!
      await db('friendships')
        .where({ id: existing.id })
        .update({ status: 'accepted', updated_at: now });
      return res.json({ ok: true, message: 'Friend request accepted!' });
    }

    await db('friendships').insert({
      requester_id: req.userId,
      addressee_id: target.id,
      status: 'pending',
      created_at: now,
      updated_at: now,
    });

    res.json({ ok: true, message: 'Friend request sent.' });
  }));

  // POST /api/friends/accept - Accept incoming friend request
  router.post('/friends/accept', requireAuth, wrap(async (req, res) => {
    const targetUsername = String(body(req).username || '').trim().toLowerCase();
    if (!targetUsername) {
      return res.status(400).json({ error: 'Username is required.' });
    }

    const target = await db('users').where({ username: targetUsername }).first();
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const row = await db('friendships')
      .where({ requester_id: target.id, addressee_id: req.userId, status: 'pending' })
      .first();

    if (!row) {
      return res.status(404).json({ error: 'No pending request found from this user.' });
    }

    await db('friendships')
      .where({ id: row.id })
      .update({ status: 'accepted', updated_at: Date.now() });

    res.json({ ok: true, message: 'Friend request accepted.' });
  }));

  // POST /api/friends/remove - Decline request, cancel sent request, or unfriend
  router.post('/friends/remove', requireAuth, wrap(async (req, res) => {
    const targetUsername = String(body(req).username || '').trim().toLowerCase();
    if (!targetUsername) {
      return res.status(400).json({ error: 'Username is required.' });
    }

    const target = await db('users').where({ username: targetUsername }).first();
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    await db('friendships')
      .where(function () {
        this.where({ requester_id: req.userId, addressee_id: target.id })
            .orWhere({ requester_id: target.id, addressee_id: req.userId });
      })
      .del();

    res.json({ ok: true, message: 'Friend connection removed.' });
  }));

  return router;
};
