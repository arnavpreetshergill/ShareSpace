const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const { Conversation } = require('./models');

// Sockets are an optional delivery channel; REST remains the source of truth.
module.exports = function attachSockets(server) {
  const io = new Server(server, { cors: { origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' } });
  io.use(async (socket, next) => {
    try {
      const payload = jwt.verify(socket.handshake.auth?.token || '', process.env.JWT_SECRET);
      const user = await User.findById(payload.id).select('_id');
      if (!user) return next(new Error('Unauthorized'));
      socket.userId = String(user._id); next();
    } catch (_) { next(new Error('Unauthorized')); }
  });
  io.on('connection', socket => {
    socket.on('join-conversation', async (conversationId, acknowledge) => {
      try {
        if (typeof conversationId !== 'string' || !mongoose.isValidObjectId(conversationId)) throw new Error('Invalid conversation');
        const allowed = await Conversation.exists({ _id: conversationId, participants: socket.userId });
        if (!allowed) throw new Error('Conversation not found');
        await socket.join(`conversation:${conversationId}`);
        if (typeof acknowledge === 'function') acknowledge({ ok: true });
      } catch (_) { if (typeof acknowledge === 'function') acknowledge({ ok: false }); }
    });
    socket.on('leave-conversation', conversationId => {
      if (typeof conversationId === 'string' && mongoose.isValidObjectId(conversationId)) socket.leave(`conversation:${conversationId}`);
    });
  });
  return io;
};
