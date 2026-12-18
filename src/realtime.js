const { WebSocketServer } = require('ws');
const { authenticateRaw } = require('./session');
const events = require('./events');

function attachRealtime(server, db) {
  const wss = new WebSocketServer({ noServer: true });
  // Map: userId -> Set of WS connections
  const userSockets = new Map();

  function sendToUser(userId, payload) {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    const msg = JSON.stringify(payload);
    for (const ws of sockets) {
      if (ws.readyState === ws.OPEN) {
        ws.send(msg);
      }
    }
  }

  function broadcastPresence(userId, isOnline) {
    // Notify accepted friends
    db('friendships')
      .where({ status: 'accepted' })
      .andWhere(function () {
        this.where({ requester_id: userId }).orWhere({ addressee_id: userId });
      })
      .then((rows) => {
        const friendIds = rows.map((r) => (r.requester_id === userId ? r.addressee_id : r.requester_id));
        for (const fid of friendIds) {
          sendToUser(fid, { type: 'presence', userId, online: isOnline });
        }
      })
      .catch(() => {});
  }

  server.on('upgrade', async (req, socket, head) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }

      const auth = await authenticateRaw(db, req.headers.cookie);
      if (!auth) {
        socket.write('HTTP/1.1 4001 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const user = await db('users').where({ id: auth.userId }).first();
      if (!user) {
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.userId = user.id;
        ws.username = user.username;
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    const uid = ws.userId;
    if (!userSockets.has(uid)) {
      userSockets.set(uid, new Set());
    }
    const set = userSockets.get(uid);
    set.add(ws);

    if (set.size === 1) {
      broadcastPresence(uid, true);
    }

    ws.on('message', async (raw) => {
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return;
      }

      // 1. Text or Image message
      if (m.type === 'message') {
        const targetUsername = String(m.to || '').trim().toLowerCase();
        const bodyText = String(m.body || '').trim().slice(0, 2000);
        const kind = m.kind === 'image' ? 'image' : 'text';
        const mediaUrl = typeof m.mediaUrl === 'string' ? m.mediaUrl.trim().slice(0, 500) : null;

        if (!bodyText && !mediaUrl) return;

        const target = await db('users').where({ username: targetUsername }).first();
        if (!target) return;

        // Verify friendship
        const friendship = await db('friendships')
          .where({ status: 'accepted' })
          .andWhere(function () {
            this.where({ requester_id: uid, addressee_id: target.id })
                .orWhere({ requester_id: target.id, addressee_id: uid });
          })
          .first();

        if (!friendship) return;

        const now = Date.now();
        const [insertedId] = await db('messages').insert({
          sender_id: uid,
          receiver_id: target.id,
          body: bodyText,
          kind: kind,
          media_url: mediaUrl,
          created_at: now,
        });

        const payload = {
          type: 'message',
          id: insertedId,
          from: ws.username,
          to: target.username,
          body: bodyText,
          kind: kind,
          mediaUrl: mediaUrl,
          at: now,
        };

        sendToUser(uid, payload);
        sendToUser(target.id, payload);
        return;
      }

      // 2. Typing indicator
      if (m.type === 'typing') {
        const target = await db('users').where({ username: String(m.to || '').toLowerCase() }).first();
        if (target) {
          sendToUser(target.id, { type: 'typing', from: ws.username });
        }
        return;
      }

      // 3. Read receipt
      if (m.type === 'read_receipt') {
        const target = await db('users').where({ username: String(m.to || '').toLowerCase() }).first();
        if (target) {
          await db('messages')
            .where({ sender_id: target.id, receiver_id: uid, read_at: null })
            .update({ read_at: Date.now() });
        }
        return;
      }

      // 4. WebRTC Calling Signaling (voice / video)
      if (['call_invite', 'call_accepted', 'call_ended', 'call_signal'].includes(m.type)) {
        const targetUsername = String(m.to || '').toLowerCase();
        const target = await db('users').where({ username: targetUsername }).first();
        if (target) {
          sendToUser(target.id, {
            type: m.type,
            from: ws.username,
            media: m.media,
            data: m.data,
            reason: m.reason,
          });
        }
        return;
      }
    });

    ws.on('close', () => {
      const curSet = userSockets.get(uid);
      if (curSet) {
        curSet.delete(ws);
        if (curSet.size === 0) {
          userSockets.delete(uid);
          broadcastPresence(uid, false);
        }
      }
    });
  });

  // Cleanup on session destruction
  events.on('user-sessions-ended', (userId) => {
    const sockets = userSockets.get(userId);
    if (sockets) {
      for (const s of sockets) s.close();
      userSockets.delete(userId);
    }
  });

  return { wss, sendToUser };
}

module.exports = { attachRealtime };
