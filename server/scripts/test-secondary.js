// Integration checks against a disposable, uniquely named local MongoDB database.
const assert = require('assert/strict');
const mongoose = require('mongoose');
const crypto = require('crypto');
const http = require('http');
const { io: connectSocket } = require('socket.io-client');
process.env.JWT_SECRET = 'temporary-test-secret-not-used-by-the-application';
process.env.GEMINI_API_KEY = '';
const { app } = require('../index');
const Item = require('../models/Item');
const BorrowRequest = require('../models/BorrowRequest');
const run = async () => {
  const dbName = `sharespace_secondary_test_${crypto.randomBytes(6).toString('hex')}`;
  await mongoose.connect(`mongodb://127.0.0.1:27017/${dbName}`, { serverSelectionTimeoutMS: 3000 });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const server = http.createServer(app);
  const io = require('../secondary/socket')(server);
  app.set('io', io);
  server.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function call(path, method = 'GET', body, token) {
    const response = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, ...(await response.json()) };
  }
  try {
    const accounts = [];
    for (const name of ['Borrower', 'Lender', 'Outsider']) {
      const result = await call('/auth/register', 'POST', { name, email: `${name.toLowerCase()}@example.test`, password: 'secure-password', community: 'North Campus', locality: 'Block A' });
      assert.equal(result.status, 201); accounts.push(result.data);
    }
    const [borrower, lender, outsider] = accounts;
    const item = await Item.create({ owner: lender.user._id, title: 'Arduino starter kit', description: 'A kit for embedded systems', category: 'Electronics', condition: 'Good', community: 'North Campus', locality: 'Block A', maxDuration: 7, replacementCost: 1000, pickupInstructions: 'private directions' });
    const wanted = await call('/wanted', 'POST', { title: 'Need an Arduino', description: 'For a project', category: 'Electronics', community: 'North Campus', locality: 'Block A', requiredDate: new Date(Date.now() + 86400000).toISOString(), duration: 2 }, borrower.token);
    assert.equal(wanted.status, 201);
    const offered = await call(`/wanted/${wanted.data._id}/offers`, 'POST', { itemId: String(item._id) }, lender.token);
    assert.equal(offered.status, 201); assert.equal(offered.data.offers.length, 1);
    const acceptPath = `/wanted/${wanted.data._id}/offers/${offered.data.offers[0]._id}/accept`;
    assert.equal((await call(acceptPath, 'POST', { pickupDate: new Date(Date.now() - 86400000).toISOString() }, borrower.token)).status, 400);
    assert.equal((await call(acceptPath, 'POST', { pickupDate: 'invalid' }, borrower.token)).status, 400);
    assert.equal((await call(acceptPath, 'POST', { returnDate: new Date(Date.now() + 86400000).toISOString() }, borrower.token)).status, 400);
    const pickupDate = new Date(Date.now() + 2 * 86400000).toISOString();
    const accepted = await call(acceptPath, 'POST', { pickupDate }, borrower.token);
    assert.equal(accepted.status, 201); assert.equal(accepted.data.status, 'approved'); assert.equal(accepted.data.active, true);
    assert.equal(accepted.data.pickupDate, pickupDate); assert.equal(accepted.data.borrowingDurationDays, 7);
    assert.equal(new Date(accepted.data.returnDate).getTime() - new Date(pickupDate).getTime(), 7 * 86400000);
    assert.equal((await call('/items/' + item._id)).data.availability, 'reserved');
    assert.equal((await call('/requests', 'POST', { itemId: String(item._id), pickupDate: new Date(Date.now()+86400000).toISOString() }, outsider.token)).status, 409);
    assert.equal((await call('/items/' + item._id, 'DELETE', undefined, lender.token)).status, 409);
    assert.equal((await call('/reviews', 'POST', { requestId: accepted.data._id, rating: 5 }, borrower.token)).status, 409);
    assert.equal((await call(`/requests/${accepted.data._id}/pickup`, 'PATCH', {}, lender.token)).status, 409, 'pickup before schedule is rejected');
    const firstDuePickup = Date.now() - 1000;
    await BorrowRequest.updateOne({ _id: accepted.data._id }, { $set: { pickupDate: new Date(firstDuePickup), returnDate: new Date(firstDuePickup + accepted.data.borrowingDurationDays * 86400000) } });
    for (const action of ['pickup', 'return']) assert.equal((await call(`/requests/${accepted.data._id}/${action}`, 'PATCH', {}, lender.token)).status, 200);
    assert.equal((await call('/items/' + item._id)).data.availability, 'available');
    assert.equal((await call('/reviews', 'POST', { requestId: accepted.data._id, rating: 5, comment: 'Very helpful' }, borrower.token)).status, 201);
    assert.equal((await call('/reviews', 'POST', { requestId: accepted.data._id, rating: 5 }, borrower.token)).status, 409);
    assert.equal((await call('/reviews', 'POST', { requestId: accepted.data._id, rating: 5 }, outsider.token)).status, 403);
    const conversation = await call('/conversations', 'POST', { itemId: String(item._id) }, borrower.token);
    assert.equal(conversation.status, 201);
    const socket = connectSocket(`http://127.0.0.1:${server.address().port}`, { auth: { token: lender.token }, reconnection: false });
    const outsiderSocket = connectSocket(`http://127.0.0.1:${server.address().port}`, { auth: { token: outsider.token }, reconnection: false });
    const badSocket = connectSocket(`http://127.0.0.1:${server.address().port}`, { auth: { token: 'invalid' }, reconnection: false });
    await Promise.all([new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); }), new Promise((resolve, reject) => { outsiderSocket.once('connect', resolve); outsiderSocket.once('connect_error', reject); }), new Promise((resolve, reject) => { badSocket.once('connect_error', resolve); badSocket.once('connect', () => reject(new Error('Invalid token connected'))); })]);
    assert.equal((await socket.timeout(3000).emitWithAck('join-conversation', conversation.data._id)).ok, true);
    assert.equal((await outsiderSocket.timeout(3000).emitWithAck('join-conversation', conversation.data._id)).ok, false);
    const delivered = new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Socket message timed out')), 3000); socket.once('message', msg => { clearTimeout(timer); resolve(msg); }); });
    const sent = await call(`/conversations/${conversation.data._id}/messages`, 'POST', { content: 'Hello!' }, borrower.token);
    assert.equal(sent.status, 201);
    assert.equal((await delivered).content, 'Hello!');
    socket.disconnect(); outsiderSocket.disconnect(); badSocket.disconnect();
    assert.equal((await call(`/conversations/${conversation.data._id}/messages`, 'GET', undefined, outsider.token)).status, 404);
    assert.equal((await call(`/conversations/${conversation.data._id}/messages`, 'GET', undefined, lender.token)).data[0].content, 'Hello!');
    const ai = await call('/ai/search', 'POST', { query: 'embedded systems project', community: 'North Campus' }, borrower.token);
    assert.equal(ai.status, 200); assert.equal(ai.data.source, 'smart_search'); assert.ok(ai.data.results.some(r => r.item.title === item.title)); assert.equal(ai.data.results[0].item.pickupInstructions, undefined);
    const realFetch = global.fetch;
    process.env.GEMINI_API_KEY = 'mock-gemini-key';
    process.env.GEMINI_MODEL = 'gemini-test';
    let geminiMode = 'success';
    global.fetch = async (url, options) => {
      if (!String(url).startsWith('https://generativelanguage.googleapis.com/')) return realFetch(url, options);
      assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
      assert.equal(options.headers['x-goog-api-key'], 'mock-gemini-key');
      const config = JSON.parse(options.body).generationConfig;
      assert.equal(config.responseMimeType, 'application/json'); assert.equal(config.responseJsonSchema.properties.keywords.maxItems, 8); assert.equal(config.responseJsonSchema.properties.categories.maxItems, 5);
      if (geminiMode === 'rate_limit') return { ok: false, status: 429 };
      if (geminiMode === 'network') throw new Error('Simulated network failure');
      if (geminiMode === 'stalled_body') return { ok: true, json: () => new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('Aborted')))) };
      const output = geminiMode === 'invalid' ? { keywords: [{ '$ne': null }], categories: ['Electronics'] } : { keywords: ['arduino'], categories: ['Electronics'] };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }] }) };
    };
    try {
      const generated = await call('/ai/search', 'POST', { query: 'project equipment', community: 'North Campus' }, borrower.token);
      assert.equal(generated.status, 200); assert.equal(generated.data.source, 'ai'); assert.ok(generated.data.results.some(r => r.item.title === item.title));
      for (const mode of ['invalid', 'rate_limit', 'network', 'stalled_body']) {
        geminiMode = mode;
        const fallback = await call('/ai/search', 'POST', { query: 'embedded systems project', community: 'North Campus' }, borrower.token);
        assert.equal(fallback.status, 200); assert.equal(fallback.data.source, 'smart_search'); assert.ok(fallback.data.results.some(r => r.item.title === item.title));
      }
    } finally { global.fetch = realFetch; process.env.GEMINI_API_KEY = ''; }
    const impact = await call('/impact?community=North%20Campus'); assert.equal(impact.data.totalResources, 1); assert.equal(impact.data.members, 3); assert.equal(impact.data.completedLoans, 1); assert.equal(impact.data.estimatedCostsAvoided, 1000);
    const profile = await call('/users/me', 'PATCH', { locality: 'Block B' }, borrower.token); assert.equal(profile.data.locality, 'Block B');
    const publicProfile = await call(`/users/${borrower.user._id}`); assert.equal(publicProfile.data.email, undefined);
    const stats = await call(`/users/${borrower.user._id}/stats`); assert.equal(stats.data.newMember, false); assert.equal(stats.data.completedBorrowings, 1); assert.equal(stats.data.onTimePercentage, 100);
    const itemFields = { owner: lender.user._id, description: 'A tool for repairs', category: 'Tools and equipment', community: 'North Campus', locality: 'Block A', maxDuration: 7 };
    const [located, unknown, reserved] = await Item.create([
      { ...itemFields, title: 'Repair drill', condition: 'Fair', location: { type: 'Point', coordinates: [77.1, 12.1] } },
      { ...itemFields, title: 'Repair screwdriver', condition: 'Good' },
      { ...itemFields, title: 'Repair wrench', condition: 'New' }
    ]);
    await BorrowRequest.create({ item: reserved._id, owner: lender.user._id, borrower: borrower.user._id, returnDate: new Date(Date.now() + 86400000), status: 'approved', active: true });
    const summary = await call('/ai/search', 'POST', { query: 'repair', community: 'North Campus', latitude: 12, longitude: 77 }, borrower.token);
    assert.equal(summary.status, 200); assert.equal(summary.data.results.length, 2);
    assert.ok(summary.data.summary.includes('1 in Fair condition')); assert.ok(summary.data.summary.includes('1 in Good condition'));
    assert.ok(summary.data.summary.includes('Distance is unavailable for 1 listing'));
    assert.ok(summary.data.summary.includes('approximately 15.6 km away'));
    assert.equal(summary.data.results.find(r => r.item._id === String(located._id)).distanceKm, 15.6);
    assert.equal(summary.data.results.find(r => r.item._id === String(unknown._id)).distanceKm, undefined);
    assert.ok(summary.data.results.every(r => !r.item.location && !r.item.pickupInstructions));
    assert.ok(!summary.data.results.some(r => r.item._id === String(reserved._id)));
    const noLocation = await call('/ai/search', 'POST', { query: 'repair', community: 'North Campus' }, borrower.token);
    assert.equal(noLocation.status, 200); assert.ok(!noLocation.data.summary.includes('km away'));
    assert.ok(noLocation.data.summary.includes('Use your location'));
    assert.ok(noLocation.data.results.every(r => r.distanceKm === undefined && !r.item.location));
    const empty = await call('/ai/search', 'POST', { query: 'quasarxyz', community: 'North Campus' }, borrower.token);
    assert.equal(empty.status, 200); assert.equal(empty.data.results.length, 0); assert.ok(empty.data.summary.includes("couldn't find"));
    const invalidLocation = await call('/ai/search', 'POST', { query: 'repair', latitude: 91, longitude: 77 }, borrower.token);
    assert.equal(invalidLocation.status, 400);
    const missingLongitude = await call('/ai/search', 'POST', { query: 'repair', latitude: 12 }, borrower.token);
    assert.equal(missingLongitude.status, 400);
    const newerReserved = await Item.insertMany(Array.from({ length: 30 }, (_, i) => ({
      ...itemFields, title: `Repair tool ${i}`, condition: 'Good', createdAt: new Date(Date.now() + 1000)
    })));
    await BorrowRequest.insertMany(newerReserved.map(entry => ({
      item: entry._id, owner: lender.user._id, borrower: borrower.user._id,
      returnDate: new Date(Date.now() + 86400000), status: 'approved', active: true
    })));
    const crowded = await call('/ai/search', 'POST', { query: 'repair', community: 'North Campus' }, borrower.token);
    assert.equal(crowded.status, 200); assert.equal(crowded.data.results.length, 2);
    assert.ok(crowded.data.results.some(r => r.item._id === String(located._id)));
    // Two different wanted posts compete for the same item. The unique active
    // reservation index must allow one winner and leave the losing post open.
    const raceItem = await Item.create({ ...itemFields, title: 'Race drill', condition: 'Good' });
    const racePosts = [];
    for (const account of [borrower, outsider]) {
      const created = await call('/wanted', 'POST', { title: 'Need a drill', description: 'For a repair', category: 'Tools and equipment', community: 'North Campus', locality: 'Block A', requiredDate: new Date(Date.now()+86400000).toISOString(), duration: 2 }, account.token);
      assert.equal(created.status, 201);
      const offer = await call(`/wanted/${created.data._id}/offers`, 'POST', { itemId: String(raceItem._id) }, lender.token);
      assert.equal(offer.status, 201);
      racePosts.push({ account, post: created.data, offer: offer.data.offers[0] });
    }
    const competing = await Promise.all(racePosts.map(({ account, post, offer }) => call(`/wanted/${post._id}/offers/${offer._id}/accept`, 'POST', { pickupDate: new Date(Date.now()+2*86400000).toISOString() }, account.token)));
    assert.deepEqual(competing.map(r => r.status).sort(), [201, 409]);
    const winner = competing.find(r => r.status === 201);
    assert.equal(await BorrowRequest.countDocuments({ item: raceItem._id, active: true }), 1);
    const raceState = await call('/wanted?community=North%20Campus');
    const winnerPost = raceState.data.find(p => p._id === racePosts[competing.findIndex(r => r.status === 201)].post._id);
    const loserPost = raceState.data.find(p => p._id === racePosts[competing.findIndex(r => r.status === 409)].post._id);
    assert.equal(winnerPost.status, 'fulfilled'); assert.equal(String(winnerPost.fulfilledRequest), winner.data._id); assert.equal(loserPost.status, 'open');
    assert.equal((await call('/items/' + raceItem._id)).data.availability, 'reserved');
    assert.equal((await call('/items/' + raceItem._id, 'DELETE', undefined, lender.token)).status, 409);
    const winnerDuePickup = Date.now() - 1000;
    await BorrowRequest.updateOne({ _id: winner.data._id }, { $set: { pickupDate: new Date(winnerDuePickup), returnDate: new Date(winnerDuePickup + winner.data.borrowingDurationDays * 86400000) } });
    assert.equal((await call(`/requests/${winner.data._id}/pickup`, 'PATCH', {}, lender.token)).status, 200);
    assert.equal((await call('/items/' + raceItem._id)).data.availability, 'borrowed');
    assert.equal((await call(`/requests/${winner.data._id}/return`, 'PATCH', {}, lender.token)).status, 200);
    assert.equal((await call('/items/' + raceItem._id)).data.availability, 'available');

    // Accepting two offers for a single wanted post may only claim one;
    // the losing reservation must be released even on standalone MongoDB.
    const otherItem = await Item.create({ ...itemFields, owner: outsider.user._id, title: 'Another race drill', condition: 'Good' });
    const onePost = await call('/wanted', 'POST', { title: 'Need one drill', description: 'For a repair', category: 'Tools and equipment', community: 'North Campus', locality: 'Block A', requiredDate: new Date(Date.now()+86400000).toISOString(), duration: 2 }, borrower.token);
    const firstOffer = await call(`/wanted/${onePost.data._id}/offers`, 'POST', { itemId: String(raceItem._id) }, lender.token);
    const secondOffer = await call(`/wanted/${onePost.data._id}/offers`, 'POST', { itemId: String(otherItem._id) }, outsider.token);
    const offers = [firstOffer.data.offers[0], secondOffer.data.offers[1]];
    const claimRace = await Promise.all(offers.map(offer => call(`/wanted/${onePost.data._id}/offers/${offer._id}/accept`, 'POST', { pickupDate: new Date(Date.now()+2*86400000).toISOString() }, borrower.token)));
    assert.deepEqual(claimRace.map(r => r.status).sort(), [201, 409]);
    assert.equal(await BorrowRequest.countDocuments({ item: { $in: [raceItem._id, otherItem._id] }, active: true }), 1);

    console.log('Secondary integration checks passed: wanted offers, review guards, REST chat and authenticated socket delivery, mocked Gemini success and fallback, search summaries and location privacy, impact, and profiles.');
  } finally {
    io.close();
    await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.name === dbName && dbName.startsWith('sharespace_secondary_test_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};
run().catch(error => { console.error(error); process.exitCode = 1; });
