const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'wanted-chat-test-secret';
const User = require('../models/User');
const Item = require('../models/Item');
require('../models/BorrowRequest');
const { WantedPost } = require('../secondary/models');
const { errorHandler } = require('../middleware/errors');

test('wanted post conversations are persistent, scoped, and private', async () => {
  const dbName = `sharespace_wanted_chat_test_${crypto.randomBytes(6).toString('hex')}`;
  await mongoose.connect(`mongodb://127.0.0.1:27017/${dbName}`, { serverSelectionTimeoutMS: 5000 });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const app = express();
  app.use(express.json());
  app.use('/api', require('../secondary/wanted-chat'));
  app.use('/api', require('../secondary'));
  app.use(errorHandler);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (path, { token, method = 'GET', body } = {}) => {
    const response = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, ...(await response.json()) };
  };
  try {
    const users = await Promise.all(['Creator', 'Offerer', 'Outsider'].map((name, i) => User.create({ name, email: `${name.toLowerCase()}@example.test`, password: 'test-only-hash', community: 'Campus', locality: `Block ${i}` })));
    const [creator, offerer, outsider] = users;
    const tokens = users.map(user => jwt.sign({ id: user._id }, process.env.JWT_SECRET));
    const item = await Item.create({ owner: offerer._id, title: 'Drill', description: 'Useful drill', category: 'Tools and equipment', condition: 'Good', community: 'Campus', locality: 'Block 1', maxDuration: 5 });
    const post = await WantedPost.create({ user: creator._id, title: 'Need a drill', description: 'For a project', category: 'Tools and equipment', community: 'Campus', locality: 'Block 0', requiredDate: new Date(Date.now() + 86400000), duration: 2, offers: [{ item: item._id, offeredBy: offerer._id }] });
    const endpoint = `/wanted/${post._id}/conversations`;
    const [fromOfferer, concurrent] = await Promise.all([call(endpoint, { token: tokens[1], method: 'POST', body: {} }), call(endpoint, { token: tokens[1], method: 'POST', body: {} })]);
    assert.equal(fromOfferer.status, 201); assert.equal(concurrent.status, 201); assert.equal(fromOfferer.data._id, concurrent.data._id);
    assert.equal(fromOfferer.data.wanted.title, post.title);
    const fromCreator = await call(endpoint, { token: tokens[0], method: 'POST', body: { recipientId: String(offerer._id) } });
    assert.equal(fromCreator.status, 201); assert.equal(fromCreator.data._id, fromOfferer.data._id);
    assert.equal((await call(endpoint, { token: tokens[0], method: 'POST', body: { recipientId: String(outsider._id) } })).status, 403);
    assert.equal((await call(endpoint, { token: tokens[0], method: 'POST', body: {} })).status, 400);
    assert.equal((await call(endpoint, { token: tokens[1], method: 'POST', body: { recipientId: String(outsider._id) } })).status, 403);
    const conversationId = fromOfferer.data._id;
    const sent = await call(`/conversations/${conversationId}/messages`, { token: tokens[1], method: 'POST', body: { content: 'I can help with the drill.' } });
    assert.equal(sent.status, 201);
    const received = await call(`/conversations/${conversationId}/messages`, { token: tokens[0] });
    assert.equal(received.data[0].content, 'I can help with the drill.');
    assert.equal((await call(`/conversations/${conversationId}/messages`, { token: tokens[2] })).status, 404);
    const list = await call('/conversations', { token: tokens[0] });
    assert.equal(list.status, 200); assert.equal(list.data[0].wanted.title, post.title);
    const outsiderConversation = await call(endpoint, { token: tokens[2], method: 'POST', body: {} });
    assert.equal(outsiderConversation.status, 201); assert.notEqual(outsiderConversation.data._id, conversationId);
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name === dbName && dbName.startsWith('sharespace_wanted_chat_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
