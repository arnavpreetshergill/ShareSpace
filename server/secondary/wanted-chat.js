const express = require('express');
const mongoose = require('mongoose');
const { requireAuth } = require('../middleware/auth');
const { WantedPost, Conversation } = require('./models');

const router = express.Router();
const publicUser = 'name community locality profileImage createdAt';
const isId = value => typeof value === 'string' && mongoose.isValidObjectId(value);
const same = (a, b) => String(a) === String(b);
const fail = (status, message) => { const error = new Error(message); error.status = status; throw error; };

// A conversation is scoped to one wanted post and the two actual participants.
router.post('/wanted/:id/conversations', requireAuth, async (req, res, next) => {
  try {
    if (!isId(req.params.id)) fail(400, 'Invalid wanted post ID');
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).some(key => key !== 'recipientId')) fail(400, 'Unexpected or invalid fields');
    const post = await WantedPost.findById(req.params.id);
    if (!post) fail(404, 'Wanted post not found');

    let recipient;
    if (same(post.user, req.user._id)) {
      if (!isId(req.body.recipientId)) fail(400, 'Choose a member who offered an item');
      if (!post.offers.some(offer => same(offer.offeredBy, req.body.recipientId))) fail(403, 'You can only contact members who offered on this post');
      recipient = req.body.recipientId;
    } else {
      if (req.body.recipientId !== undefined && !same(req.body.recipientId, post.user)) fail(403, 'You can only contact the creator of this post');
      recipient = post.user;
    }
    if (same(recipient, req.user._id)) fail(400, 'You cannot message yourself');

    const participants = [String(post.user), String(same(post.user, req.user._id) ? recipient : req.user._id)].sort();
    const pairKey = ['wanted', String(post._id), ...participants].join(':');
    let conversation;
    try {
      conversation = await Conversation.findOneAndUpdate(
        { pairKey },
        { $setOnInsert: { wanted: post._id, participants, pairKey } },
        { upsert: true, new: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      conversation = await Conversation.findOne({ pairKey });
    }
    res.status(201).json({ data: await conversation.populate([
      { path: 'participants', select: publicUser },
      { path: 'wanted', select: 'title' }
    ]) });
  } catch (error) { next(error); }
});

module.exports = router;
