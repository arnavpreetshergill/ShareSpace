const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const express = require('express');
const User = require('../models/User');
const Item = require('../models/Item');
const BorrowRequest = require('../models/BorrowRequest');
const secondaryModels = require('../secondary/models');
const { errorHandler } = require('../middleware/errors');

// This process uses a disposable database. Simulate a notification failure so
// a persisted review cannot be reported as failed to the submitting user.
test('review writes succeed during notification outages and expired pickups are rejected', async () => {
  process.env.JWT_SECRET = 'edge-test-secret-only';
  const dbName = `sharespace_edge_test_${crypto.randomBytes(6).toString('hex')}`;
  const originalNotify = secondaryModels.notify;
  secondaryModels.notify = async () => { throw new Error('test notification unavailable'); };
  await mongoose.connect(`mongodb://127.0.0.1:27017/${dbName}`, { serverSelectionTimeoutMS: 5000 });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const app = express(); app.use(express.json());
  app.use('/api/requests', require('../routes/requests'));
  app.use('/api', require('../secondary'));
  app.use(errorHandler);
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (url, token, method = 'GET', body) => {
    const response = await fetch(base + url, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, ...(await response.json()) };
  };
  try {
    const [owner, borrower] = await User.create([
      { name: 'Owner', email: 'owner@edge.test', password: 'hash', community: 'Campus', locality: 'A' },
      { name: 'Borrower', email: 'borrower@edge.test', password: 'hash', community: 'Campus', locality: 'B' }
    ]);
    const token = user => jwt.sign({ id: user._id }, process.env.JWT_SECRET);
    const item = await Item.create({ owner: owner._id, title: 'Drill', description: 'Shared drill', category: 'Tools and equipment', condition: 'Good', community: 'Campus', locality: 'A', maxDuration: 7 });
    const returned = await BorrowRequest.create({ item: item._id, owner: owner._id, borrower: borrower._id, status: 'returned', active: false, returnDate: new Date(Date.now() - 86400000), returnedAt: new Date() });
    const result = await call('/reviews', token(borrower), 'POST', { requestId: String(returned._id), rating: 5, comment: 'Thank you' });
    assert.equal(result.status, 201, 'successful review must not appear to fail when notification fails');
    assert.equal(await secondaryModels.Review.countDocuments({ request: returned._id }), 1);
    assert.equal((await call('/reviews', token(borrower), 'POST', { requestId: String(returned._id), rating: 5 })).status, 409, 'duplicate review remains prevented');
    const expired = await BorrowRequest.create({ item: item._id, owner: owner._id, borrower: borrower._id, status: 'approved', active: true, returnDate: new Date(Date.now() - 1000) });
    const pickup = await call(`/requests/${expired._id}/pickup`, token(owner), 'PATCH', {});
    assert.equal(pickup.status, 409); assert.match(pickup.message, /return date has passed/i);
    assert.equal((await BorrowRequest.findById(expired._id)).status, 'approved');
    assert.equal((await call(`/requests/${expired._id}/cancel`, token(borrower), 'PATCH', {})).status, 200, 'borrower can free expired reservation');
    const third = await User.create({ name: 'Another Borrower', email: 'another@edge.test', password: 'hash', community: 'Campus', locality: 'C' });
    const pendingOne = await BorrowRequest.create({ item: item._id, owner: owner._id, borrower: borrower._id, status: 'pending', returnDate: new Date(Date.now() + 86400000) });
    const pendingTwo = await BorrowRequest.create({ item: item._id, owner: owner._id, borrower: third._id, status: 'pending', returnDate: new Date(Date.now() + 86400000) });
    await Item.updateOne({ _id: item._id }, { $set: { deletedAt: new Date() } });
    assert.equal((await call(`/requests/${pendingOne._id}/accept`, token(owner), 'PATCH', {})).status, 404, 'removed listings cannot be approved');
    assert.equal((await call(`/requests/${pendingOne._id}/cancel`, token(borrower), 'PATCH', {})).status, 200, 'borrower can cancel a pending request after item deletion');
    assert.equal((await call(`/requests/${pendingTwo._id}/reject`, token(owner), 'PATCH', {})).status, 200, 'owner can reject a pending request after item deletion');

  } finally {
    await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name === dbName && dbName.startsWith('sharespace_edge_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect(); secondaryModels.notify = originalNotify;
  }
});
