const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
process.env.JWT_SECRET = 'overdue-policy-test-only';
const { app } = require('../index');
const Item = require('../models/Item');
const BorrowRequest = require('../models/BorrowRequest');
const { WantedPost } = require('../secondary/models');
const DAY = 86400000;

test('overdue borrowing and wanted-offer restrictions follow the loan lifecycle', async () => {
  const dbName = `sharespace_overdue_test_${crypto.randomBytes(6).toString('hex')}`;
  await mongoose.connect(`mongodb://127.0.0.1:27017/${dbName}`, { serverSelectionTimeoutMS: 5000 });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (path, token, method = 'GET', body) => {
    const response = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, ...(await response.json()) };
  };
  try {
    const users = [];
    for (const name of ['Owner', 'Borrower', 'Other']) {
      const response = await call('/auth/register', '', 'POST', { name, email: `${name.toLowerCase()}@example.test`, password: 'test-password', community: 'Campus', locality: 'Block A' });
      assert.equal(response.status, 201); users.push(response.data);
    }
    const [owner, borrower, other] = users;
    const itemFields = { description: 'For testing', category: 'Other', condition: 'Good', community: 'Campus', locality: 'Block A', maxDuration: 7 };
    const [loanItem, spareItem, offeredItem] = await Item.create([
      { ...itemFields, owner: owner.user._id, title: 'Borrowed item' },
      { ...itemFields, owner: owner.user._id, title: 'Spare item' },
      { ...itemFields, owner: borrower.user._id, title: 'Item lent out' },
    ]);
    const validWanted = { title: 'Need an item', description: 'For a project', category: 'Other', community: 'Campus', locality: 'Block A', requiredDate: new Date(Date.now()+DAY).toISOString(), duration: 1 };
    const pending = await BorrowRequest.create({ item: spareItem._id, owner: owner.user._id, borrower: borrower.user._id, status: 'pending', returnDate: new Date(Date.now()+DAY) });
    const approved = await BorrowRequest.create({ item: offeredItem._id, owner: borrower.user._id, borrower: other.user._id, status: 'borrowed', active: true, returnDate: new Date(Date.now()+DAY) });
    const wanted = await WantedPost.create({ ...validWanted, user: borrower.user._id, offers: [{ item: spareItem._id, offeredBy: owner.user._id }] });
    const otherWanted = await WantedPost.create({ ...validWanted, user: other.user._id });
    const itemToOffer = await call(`/wanted/${otherWanted._id}/offers`, borrower.token, 'POST', { itemId: String(offeredItem._id) });
    assert.equal(itemToOffer.status, 409, 'borrowed item cannot be promised');
    await BorrowRequest.updateOne({ _id: approved._id }, { $set: { status: 'approved' } });
    assert.equal((await call(`/wanted/${otherWanted._id}/offers`, borrower.token, 'POST', { itemId: String(offeredItem._id) })).status, 409, 'reserved item cannot be promised');
    await Item.updateOne({ _id: offeredItem._id }, { $set: { manualAvailability: 'unavailable' } });
    await BorrowRequest.updateOne({ _id: approved._id }, { $set: { status: 'returned', active: false } });
    assert.equal((await call(`/wanted/${otherWanted._id}/offers`, borrower.token, 'POST', { itemId: String(offeredItem._id) })).status, 409, 'manually unavailable item cannot be promised');
    const overdue = await BorrowRequest.create({ item: loanItem._id, owner: owner.user._id, borrower: borrower.user._id, status: 'borrowed', active: true, returnDate: new Date(Date.now() - (3*DAY - 60000)) });
    assert.equal((await call('/wanted', borrower.token, 'POST', validWanted)).status, 201, 'less than 72 hours overdue is permitted');
    await BorrowRequest.updateOne({ _id: overdue._id }, { $set: { returnDate: new Date(Date.now() - 3*DAY - 1000) } });
    const blockedPost = await call('/wanted', borrower.token, 'POST', validWanted);
    assert.equal(blockedPost.status, 403); assert.match(blockedPost.message, /3 days overdue/i);
    assert.equal((await call('/requests', borrower.token, 'POST', { itemId: String(spareItem._id), pickupDate: new Date(Date.now()+DAY).toISOString() })).status, 403);
    assert.equal((await call(`/wanted/${wanted._id}/offers/${wanted.offers[0]._id}/accept`, borrower.token, 'POST', { pickupDate: new Date(Date.now()+DAY).toISOString() })).status, 403);
    const approve = await call(`/requests/${pending._id}/accept`, owner.token, 'PATCH', {});
    assert.equal(approve.status, 403); assert.match(approve.message, /borrower/i);
    await BorrowRequest.updateOne({ _id: pending._id }, { $set: { status: 'approved', active: true } });
    const pickup = await call(`/requests/${pending._id}/pickup`, owner.token, 'PATCH', {});
    assert.equal(pickup.status, 403); assert.match(pickup.message, /borrower/i);
    assert.equal((await call(`/requests/${overdue._id}/ready`, borrower.token, 'PATCH', {})).status, 200, 'borrower can indicate readiness to return');
    assert.equal((await call('/wanted', borrower.token, 'POST', validWanted)).status, 403, 'readiness alone does not lift restriction');
    assert.equal((await call(`/requests/${overdue._id}/return`, owner.token, 'PATCH', {})).status, 200, 'owner can confirm return');
    assert.equal((await call('/wanted', borrower.token, 'POST', validWanted)).status, 201, 'confirmed return removes restriction');
    assert.equal((await call(`/requests/${pending._id}/pickup`, owner.token, 'PATCH', {})).status, 200, 'pickup allowed after return');
    await Item.updateOne({ _id: offeredItem._id }, { $set: { manualAvailability: 'available' } });
    assert.equal((await call(`/wanted/${otherWanted._id}/offers`, borrower.token, 'POST', { itemId: String(offeredItem._id) })).status, 201, 'returned available item can be offered');
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name === dbName && dbName.startsWith('sharespace_overdue_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
