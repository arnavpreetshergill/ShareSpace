const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
process.env.JWT_SECRET = 'sorting-test-secret';
const { app } = require('../index');
const User = require('../models/User');
const Item = require('../models/Item');
const BorrowRequest = require('../models/BorrowRequest');

test('newest and closest sorting combine with location and other filters', async () => {
  const dbName = `sharespace_sort_test_${crypto.randomBytes(6).toString('hex')}`;
  await mongoose.connect(`mongodb://127.0.0.1:27017/${dbName}`, { serverSelectionTimeoutMS: 5000 });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}/api/items`;
  async function get(query) {
    const response = await fetch(`${base}?${query}`);
    return { status: response.status, ...(await response.json()) };
  }
  try {
    const owner = await User.create({ name: 'Owner', email: 'owner@example.test', password: 'test-only-hash', community: 'Campus', locality: 'Block A' });
    const fields = { owner: owner._id, description: 'Useful item', category: 'Other', condition: 'Good', community: 'Campus', locality: 'Block A', maxDuration: 7 };
    const day = 86400000;
    const now = Date.now();
    const [near, far, noCoordinates, outsideCommunity, borrowed] = await Item.insertMany([
      { ...fields, title: 'Near', location: { type: 'Point', coordinates: [77,12.001] }, createdAt: new Date(now-3*day) },
      { ...fields, title: 'Far', location: { type: 'Point', coordinates: [77,12.02] }, createdAt: new Date(now-2*day) },
      { ...fields, title: 'No coordinates', createdAt: new Date(now-day) },
      { ...fields, title: 'Another community', community: 'Elsewhere', location: { type: 'Point', coordinates: [77,12.0001] }, createdAt: new Date(now) },
      { ...fields, title: 'Borrowed', location: { type: 'Point', coordinates: [77,12.0005] }, createdAt: new Date(now-day/2) },
    ]);
    await BorrowRequest.create({ item: borrowed._id, owner: owner._id, borrower: new mongoose.Types.ObjectId(), status: 'borrowed', active: true, returnDate: new Date(now+day) });
    const filters = 'community=Campus&locality=Block&availability=available';
    let result = await get(`${filters}&sort=newest`);
    assert.equal(result.status, 200); assert.deepEqual(result.data.items.map(item => item.title), ['No coordinates', 'Far', 'Near']);
    result = await get(`${filters}&sort=nearest&lat=12&lng=77&radius=10`);
    assert.equal(result.status, 200); assert.deepEqual(result.data.items.map(item => item.title), ['Near', 'Far']);
    assert.ok(result.data.items.every(item => Number.isFinite(item.distanceKm) && item.location === undefined));
    result = await get(`${filters}&sort=closest&lat=12&lng=77&radius=10`);
    assert.equal(result.status, 200); assert.deepEqual(result.data.items.map(item => item.title), ['Near', 'Far']);
    result = await get(`${filters}&sort=newest&lat=12&lng=77&radius=10`);
    assert.equal(result.status, 200); assert.deepEqual(result.data.items.map(item => item.title), ['Far', 'Near']);
    result = await get(`${filters}&sort=nearest&lat=12&lng=77&radius=1`);
    assert.equal(result.status, 200); assert.deepEqual(result.data.items.map(item => item.title), ['Near']);
    assert.equal((await get('sort=nearest')).status, 400);
    assert.equal((await get('sort=closest&lat=12')).status, 400);
    assert.equal((await get('sort=nearest&lat=&lng=77')).status, 400);
    assert.equal((await get('sort=nearest&lat=12&lng=77&radius=0')).status, 400);
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name === dbName && dbName.startsWith('sharespace_sort_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
