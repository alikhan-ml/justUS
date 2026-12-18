const { EventEmitter } = require('events');

// Tiny in-process event bus. Routes and sessions emit events,
// the WebSocket server listens, so they stay decoupled.
//   'notify'               (userId, payload) -> push a message to all sockets of a user
//   'session-ended'        (idHash)          -> close sockets that use this session
//   'user-sessions-ended'  (userId)          -> close every socket of this user
const events = new EventEmitter();
events.setMaxListeners(50);

module.exports = events;