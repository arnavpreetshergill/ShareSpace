const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const express = require('express');
const User = require('../models/User');
const Item = require('../models/Item');
const BorrowRequest = require('../models/BorrowRequest');
const { Review } = require('../secondary/models');
const { errorHandler } = require('../middleware/errors');

test('listing reviews show only borrowers feedback on the lender for completed loans of that listing', async () => {
  const dbName = `sharespace_listing_review_test_${crypto.randomBytes(6).toString('hex')}`;
  await mongoose.connect(`mongodb://127.0.0.1:27017/${dbName}`, { serverSelectionTimeoutMS: 5000 });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const app = express();
  app.use('/api', require('../secondary/item-reviews'));
  app.use(errorHandler);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async path => { const response = await fetch(base + path); return { status: response.status, ...(await response.json()) }; };
  try {
    const [lender, borrower, other] = await Promise.all(['Lender','Borrower','Other'].map(name => User.create({ name, email: `${name.toLowerCase()}@example.test`, password: 'not-a-real-hash', community: 'Campus', locality: 'Block A' })));
    const itemFields = { description: 'A useful item', category: 'Other', condition: 'Good', community: 'Campus', locality: 'Block A', maxDuration: 7 };
    const [item, otherItem, emptyItem] = await Item.create([{ ...itemFields, owner: lender._id, title: 'Item one' }, { ...itemFields, owner: lender._id, title: 'Item two' }, { ...itemFields, owner: lender._id, title: 'Empty' }]);
    const mkRequest = (itemId, status, person = borrower._id) => BorrowRequest.create({ item: itemId, owner: lender._id, borrower: person, status, active: false, returnDate: new Date(Date.now() + 86400000) });
    const completed1 = await mkRequest(item._id, 'returned');
    const completed2 = await mkRequest(item._id, 'returned', other._id);
    const otherCompleted = await mkRequest(otherItem._id, 'returned');
    const pending = await mkRequest(item._id, 'pending');
    const invalidReviewer = await mkRequest(item._id, 'returned');
    await Review.create([
      { request: completed1._id, reviewer: borrower._id, reviewedUser: lender._id, rating: 5, comment: 'Helpful lender', createdAt: new Date('2026-01-02') },
      { request: completed2._id, reviewer: other._id, reviewedUser: lender._id, rating: 3, comment: '', createdAt: new Date('2026-01-01') },
      { request: completed1._id, reviewer: lender._id, reviewedUser: borrower._id, rating: 1, comment: 'Lender feedback on borrower' },
      { request: otherCompleted._id, reviewer: borrower._id, reviewedUser: lender._id, rating: 1, comment: 'Other item' },
      { request: pending._id, reviewer: borrower._id, reviewedUser: lender._id, rating: 1, comment: 'Unfinished' },
      { request: invalidReviewer._id, reviewer: other._id, reviewedUser: lender._id, rating: 1, comment: 'Not a participant' },
    ]);
    const all = await call(`/items/${item._id}/reviews`);
    assert.equal(all.status, 200); assert.equal(all.data.total, 2); assert.equal(all.data.average, 4); assert.equal(all.data.pages, 1);
    assert.deepEqual(all.data.reviews.map(r => r.comment), ['Helpful lender', '']);
    assert.deepEqual(Object.keys(all.data.reviews[0]).sort(), ['_id','comment','createdAt','rating','reviewer']);
    assert.deepEqual(Object.keys(all.data.reviews[0].reviewer).sort(), ['_id','name']);
    const second = await call(`/items/${item._id}/reviews?page=2&limit=1`);
    assert.equal(second.data.total, 2); assert.equal(second.data.pages, 2); assert.equal(second.data.average, 4); assert.equal(second.data.reviews[0].rating, 3);
    assert.equal((await call(`/items/${item._id}/reviews?page=2&limit=0`)).status, 400);
    const empty = await call(`/items/${emptyItem._id}/reviews`);
    assert.equal(empty.data.total, 0); assert.equal(empty.data.average, null); assert.deepEqual(empty.data.reviews, []);
    assert.equal((await call('/items/not-an-id/reviews')).status, 400);
    assert.equal((await call(`/items/${new mongoose.Types.ObjectId()}/reviews`)).status, 404);
    await Item.updateOne({ _id: item._id }, { $set: { deletedAt: new Date() } });
    assert.equal((await call(`/items/${item._id}/reviews`)).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name === dbName && dbName.startsWith('sharespace_listing_review_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
