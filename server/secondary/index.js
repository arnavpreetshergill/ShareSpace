const express = require('express');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth');
const { ensureBorrowingAllowed } = require('../middleware/borrowing-policy');
const { parsePickupDate, calculateReturnDate } = require('../utils/loan-dates');
const User = require('../models/User');
const Item = require('../models/Item');
const BorrowRequest = require('../models/BorrowRequest');
const { WantedPost, Review, Conversation, Message, Notification, notify } = require('./models');

const router = express.Router();
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const id = value => mongoose.isValidObjectId(value) && typeof value === 'string';
const checkId = value => { if (!id(value)) fail(400, 'Invalid identifier'); };
const only = (body, fields) => { if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !fields.includes(k))) fail(400, 'Unexpected or invalid fields'); };
const str = (value, max, required = true) => {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) fail(400, 'Please check the submitted text fields');
  return value.trim();
};
const same = (a, b) => String(a) === String(b);
const publicUser = 'name community locality profileImage createdAt';
const getWanted = id => WantedPost.findById(id).populate('user', publicUser).populate({ path: 'offers.item', select: 'title category images manualAvailability maxDuration' }).populate('offers.offeredBy', publicUser);

router.patch('/users/me', requireAuth, wrap(async (req, res) => {
  only(req.body, ['name', 'community', 'locality', 'profileImage']);
  for (const field of ['name', 'community', 'locality']) if (field in req.body) req.user[field] = str(req.body[field], 100);
  if ('profileImage' in req.body) {
    const image = str(req.body.profileImage, 500, false);
    if (image && !/^\/uploads\/[a-zA-Z0-9._-]+$/.test(image)) fail(400, 'Profile image must be a local uploaded image');
    req.user.profileImage = image;
  }
  await req.user.save(); res.json({ data: req.user });
}));
router.get('/users/:id', wrap(async (req, res) => {
  checkId(req.params.id); const user = await User.findById(req.params.id).select(publicUser);
  if (!user) fail(404, 'Member not found'); res.json({ data: user });
}));

router.get('/wanted', wrap(async (req, res) => {
  const filter = {};
  for (const key of ['community', 'status', 'category']) if (typeof req.query[key] === 'string' && req.query[key].trim()) filter[key] = req.query[key].trim();
  const posts = await WantedPost.find(filter).sort({ createdAt: -1 }).limit(100).populate('user', publicUser).populate('offers.item', 'title category images manualAvailability maxDuration').populate('offers.offeredBy', publicUser);
  res.json({ data: posts });
}));
router.post('/wanted', requireAuth, wrap(async (req, res) => {
  only(req.body, ['title', 'description', 'category', 'community', 'locality', 'requiredDate', 'duration']);
  await ensureBorrowingAllowed(req.user._id);
  const requiredDate = new Date(req.body.requiredDate);
  const duration = Number(req.body.duration);
  if (!Number.isFinite(requiredDate.getTime()) || requiredDate <= new Date()) fail(400, 'Required date must be in the future');
  if (!Number.isInteger(duration) || duration < 1 || duration > 365) fail(400, 'Duration must be between 1 and 365 days');
  const post = await WantedPost.create({ user: req.user._id, title: str(req.body.title, 120), description: str(req.body.description, 2000), category: str(req.body.category, 100), community: str(req.body.community, 100), locality: str(req.body.locality, 100), requiredDate, duration });
  res.status(201).json({ data: await getWanted(post._id) });
}));
router.patch('/wanted/:id', requireAuth, wrap(async (req, res) => {
  checkId(req.params.id); only(req.body, ['status']);
  if (!['fulfilled', 'closed'].includes(req.body.status)) fail(400, 'Choose fulfilled or closed');
  const post = await WantedPost.findById(req.params.id);
  if (!post) fail(404, 'Wanted post not found');
  if (!same(post.user, req.user._id)) fail(403, 'Only the creator can update this post');
  if (post.status !== 'open') fail(409, 'This post is no longer open');
  post.status = req.body.status; await post.save(); res.json({ data: await getWanted(post._id) });
}));
router.post('/wanted/:id/offers', requireAuth, wrap(async (req, res) => {
  checkId(req.params.id); only(req.body, ['itemId']); checkId(req.body.itemId);
  const [post, item] = await Promise.all([WantedPost.findById(req.params.id), Item.findById(req.body.itemId)]);
  if (!post || !item || item.deletedAt) fail(404, 'Post or resource not found');
  if (post.status !== 'open') fail(409, 'This post is no longer open');
  if (same(post.user, req.user._id) || !same(item.owner, req.user._id)) fail(403, 'Offer a resource you own to another member');
  if (item.manualAvailability !== 'available' || await BorrowRequest.exists({ item: item._id, active: true })) fail(409, 'This resource is reserved, borrowed, or unavailable and cannot be offered until it is available.');
  if (post.offers.some(o => same(o.item, item._id))) fail(409, 'This resource has already been offered');
  post.offers.push({ item: item._id, offeredBy: req.user._id }); await post.save();
  await notify(post.user, 'wanted_offer', `${req.user.name} offered a resource for ${post.title}`, post._id);
  res.status(201).json({ data: await getWanted(post._id) });
}));
// A posted offer is the owner's consent. Accepting it immediately reserves the
// item; pickup and return still follow the regular owner-confirmed lifecycle.
router.post('/wanted/:id/offers/:offerId/accept', requireAuth, wrap(async (req, res) => {
  checkId(req.params.id); checkId(req.params.offerId); only(req.body, ['pickupDate', 'message']);
  const post = await WantedPost.findById(req.params.id);
  if (!post) fail(404, 'Wanted post not found');
  if (!same(post.user, req.user._id)) fail(403, 'Only the creator can accept an offer');
  if (post.status !== 'open') fail(409, 'This post is no longer open');
  await ensureBorrowingAllowed(req.user._id);
  const offer = post.offers.id(req.params.offerId); if (!offer) fail(404, 'Offer not found');
  const pickupDate = parsePickupDate(req.body.pickupDate);
  const message = req.body.message ? str(req.body.message, 1000, false) : `In response to wanted post: ${post.title}`;

  async function reserve(session) {
    const options = session ? { session } : {};
    await ensureBorrowingAllowed(req.user._id, { session });
    parsePickupDate(req.body.pickupDate); // Recheck after any transaction retry.
    // On Atlas this item write makes concurrent deletion or availability edits
    // conflict with the reservation transaction, preventing write skew.
    const item = session
      ? await Item.findOneAndUpdate({ _id: offer.item, deletedAt: null, manualAvailability: 'available' }, { $set: { updatedAt: new Date() } }, { ...options, new: true })
      : await Item.findOne({ _id: offer.item, deletedAt: null, manualAvailability: 'available' });
    if (!item) fail(409, 'This resource is unavailable');
    if (same(item.owner, req.user._id) || !same(item.owner, offer.offeredBy)) fail(409, 'This offer is no longer valid');
    const returnDate = calculateReturnDate(pickupDate, item.maxDuration);
    if (await BorrowRequest.exists({ item: item._id, borrower: req.user._id, status: 'pending' }).session(session || null)) fail(409, 'You already have a pending request for this resource');
    let request;
    try {
      [request] = await BorrowRequest.create([{ item: item._id, borrower: req.user._id, owner: item.owner, message, pickupDate, returnDate, borrowingDurationDays: item.maxDuration, status: 'approved', active: true, approvedAt: new Date() }], options);
      if (!session) {
        // Standalone MongoDB has no transactions. Cooperate with soft deletion:
        // if deletion/availability changed after reserving, release the reservation.
        const available = await Item.exists({ _id: item._id, deletedAt: null, manualAvailability: 'available' });
        if (!available) fail(409, 'This resource is unavailable');
      }
      const claim = await WantedPost.findOneAndUpdate({ _id: post._id, user: req.user._id, status: 'open' }, { $set: { status: 'fulfilled', fulfilledRequest: request._id } }, { ...options, new: true });
      if (!claim) fail(409, 'This post is no longer open');
      return { request, item };
    } catch (error) {
      // Transaction abort handles rollback; standalone needs a compensating state
      // transition if reservation was created but the post could not be claimed.
      if (request && !session) await BorrowRequest.updateOne({ _id: request._id, status: 'approved', active: true }, { $set: { status: 'cancelled', active: false } });
      throw error;
    }
  }

  let result;
  try {
    // Atlas supports transactions. Keep standalone local development usable.
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (hello.setName || hello.msg === 'isdbgrid' || hello.serviceId) {
      const session = await mongoose.startSession();
      try { await session.withTransaction(async () => { result = await reserve(session); }); }
      finally { await session.endSession(); }
    } else result = await reserve(null);
  } catch (error) {
    if (error.code === 11000) fail(409, 'This resource is already reserved');
    throw error;
  }
  // Notification delivery must not turn a completed reservation into a reported failure.
  try {
    await Promise.all([
      notify(result.item.owner, 'request', `${req.user.name} accepted your offer for ${result.item.title}. Coordinate pickup in your dashboard.`, result.request._id),
      notify(req.user._id, 'request', `Your request for ${result.item.title} is approved and reserved.`, result.request._id)
    ]);
  } catch (error) { console.error('Notification could not be saved:', error.message); }
  res.status(201).json({ data: result.request });
}));

router.get('/reviews', wrap(async (req, res) => {
  if (!id(req.query.userId)) fail(400, 'A valid userId is required');
  res.json({ data: await Review.find({ reviewedUser: req.query.userId }).sort({ createdAt: -1 }).limit(100).populate('reviewer', publicUser) });
}));
router.post('/reviews', requireAuth, wrap(async (req, res) => {
  only(req.body, ['requestId', 'rating', 'comment']); checkId(req.body.requestId);
  const rating = Number(req.body.rating); if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, 'Rating must be between 1 and 5');
  const loan = await BorrowRequest.findById(req.body.requestId);
  if (!loan) fail(404, 'Transaction not found');
  if (loan.status !== 'returned') fail(409, 'Reviews are available after a confirmed return');
  if (!same(loan.owner, req.user._id) && !same(loan.borrower, req.user._id)) fail(403, 'Only participants can review this transaction');
  const reviewedUser = same(loan.owner, req.user._id) ? loan.borrower : loan.owner;
  try {
    const review = await Review.create({ request: loan._id, reviewer: req.user._id, reviewedUser, rating, comment: req.body.comment ? str(req.body.comment, 1000, false) : '' });
    try { await notify(reviewedUser, 'review', `${req.user.name} left you a review`, review._id); }
    catch (error) { console.error('Review notification could not be saved:', error.message); }
    res.status(201).json({ data: review });
  } catch (e) { if (e.code === 11000) fail(409, 'You have already reviewed this transaction'); throw e; }
}));
router.get('/users/:id/stats', wrap(async (req, res) => {
  checkId(req.params.id); const userId = new mongoose.Types.ObjectId(req.params.id);
  const user = await User.findById(userId).select(publicUser); if (!user) fail(404, 'Member not found');
  const [borrowings, lendings, ratings] = await Promise.all([
    BorrowRequest.find({ borrower: userId, status: 'returned' }).select('returnDate returnedAt'),
    BorrowRequest.countDocuments({ owner: userId, status: 'returned' }),
    Review.aggregate([{ $match: { reviewedUser: userId } }, { $group: { _id: null, average: { $avg: '$rating' }, count: { $sum: 1 } } }])
  ]);
  const onTime = borrowings.filter(b => b.returnedAt && b.returnedAt <= b.returnDate).length;
  res.json({ data: { user, completedBorrowings: borrowings.length, completedLendings: lendings, onTimeReturns: onTime, lateReturns: borrowings.length - onTime, onTimePercentage: borrowings.length ? Math.round(onTime / borrowings.length * 100) : null, averageRating: ratings[0]?.average || null, reviewCount: ratings[0]?.count || 0, newMember: borrowings.length + lendings === 0 } });
}));

router.get('/conversations', requireAuth, wrap(async (req, res) => {
  const conversations = await Conversation.find({ participants: req.user._id }).sort({ lastMessageAt: -1 }).populate('participants', publicUser).populate('item', 'title images').populate('wanted', 'title');
  const data = await Promise.all(conversations.map(async conversation => ({ ...conversation.toObject(), unreadCount: await Message.countDocuments({ conversation: conversation._id, sender: { $ne: req.user._id }, read: false }) })));
  res.json({ data });
}));
router.post('/conversations', requireAuth, wrap(async (req, res) => {
  only(req.body, ['itemId']); checkId(req.body.itemId);
  const item = await Item.findById(req.body.itemId); if (!item || item.deletedAt) fail(404, 'Resource not found');
  if (same(item.owner, req.user._id)) fail(400, 'You cannot message yourself');
  const pairKey = [String(item._id), ...[String(item.owner), String(req.user._id)].sort()].join(':');
  let conversation;
  try { conversation = await Conversation.findOneAndUpdate({ pairKey }, { $setOnInsert: { item: item._id, participants: [item.owner, req.user._id], pairKey } }, { upsert: true, new: true }); }
  catch (e) { if (e.code !== 11000) throw e; conversation = await Conversation.findOne({ pairKey }); }
  res.status(201).json({ data: await conversation.populate([{ path: 'participants', select: publicUser }, { path: 'item', select: 'title images' }]) });
}));
async function memberConversation(req) {
  checkId(req.params.id); const conversation = await Conversation.findOne({ _id: req.params.id, participants: req.user._id });
  if (!conversation) fail(404, 'Conversation not found'); return conversation;
}
router.get('/conversations/:id/messages', requireAuth, wrap(async (req, res) => {
  const conversation = await memberConversation(req);
  await Message.updateMany({ conversation: conversation._id, sender: { $ne: req.user._id }, read: false }, { $set: { read: true } });
  const messages = await Message.find({ conversation: conversation._id }).sort({ createdAt: -1 }).limit(500).populate('sender', publicUser);
  res.json({ data: messages.reverse() });
}));
router.post('/conversations/:id/messages', requireAuth, wrap(async (req, res) => {
  only(req.body, ['content']); const content = str(req.body.content, 2000); const conversation = await memberConversation(req);
  const message = await Message.create({ conversation: conversation._id, sender: req.user._id, content });
  conversation.lastMessageAt = new Date(); await conversation.save();
  const recipient = conversation.participants.find(p => !same(p, req.user._id));
  await notify(recipient, 'message', `New message from ${req.user.name}`, conversation._id);
  const populated = await message.populate('sender', publicUser);
  req.app.get('io')?.to(`conversation:${conversation._id}`).emit('message', populated.toJSON());
  res.status(201).json({ data: populated });
}));
router.get('/notifications', requireAuth, wrap(async (req, res) => res.json({ data: await Notification.find({ recipient: req.user._id }).sort({ createdAt: -1 }).limit(100) })));
router.patch('/notifications/:id', requireAuth, wrap(async (req, res) => {
  checkId(req.params.id); only(req.body, ['read']); if (req.body.read !== true) fail(400, 'Set read to true');
  const notification = await Notification.findOneAndUpdate({ _id: req.params.id, recipient: req.user._id }, { read: true }, { new: true });
  if (!notification) fail(404, 'Notification not found'); res.json({ data: notification });
}));

router.get('/impact', wrap(async (req, res) => {
  const filter = typeof req.query.community === 'string' && req.query.community.trim() ? { community: req.query.community.trim() } : {};
  const items = await Item.find(filter).select('_id category replacementCost manualAvailability deletedAt');
  const itemIds = items.map(i => i._id);
  const [members, loans, active, categories, popular] = await Promise.all([
    User.countDocuments(filter), BorrowRequest.find({ item: { $in: itemIds }, status: 'returned' }).select('item'),
    BorrowRequest.find({ item: { $in: itemIds }, active: true }).select('item'),
    Item.aggregate([{ $match: { ...filter, deletedAt: null } }, { $group: { _id: '$category', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    BorrowRequest.aggregate([{ $match: { item: { $in: itemIds }, status: 'returned' } }, { $lookup: { from: 'items', localField: 'item', foreignField: '_id', as: 'resource' } }, { $unwind: '$resource' }, { $group: { _id: '$resource.category', count: { $sum: 1 } } }, { $sort: { count: -1 } }])
  ]);
  const activeItems = new Set(active.map(a => String(a.item))); const costs = new Map(items.map(i => [String(i._id), i.replacementCost || 0]));
  const liveItems = items.filter(i => !i.deletedAt);
  res.json({ data: { members, totalResources: liveItems.length, availableResources: liveItems.filter(i => i.manualAvailability !== 'unavailable' && !activeItems.has(String(i._id))).length, completedLoans: loans.length, activeLoans: active.length, categories, popularCategories: popular, estimatedCostsAvoided: loans.reduce((sum, l) => sum + costs.get(String(l.item)), 0) } });
}));

const synonyms = { 'Books and stationery': ['book', 'textbook', 'stationery', 'notes', 'study'], Electronics: ['electronics', 'arduino', 'raspberry', 'charger', 'cable', 'embedded', 'networking', 'breadboard'], 'Tools and equipment': ['tools', 'tool', 'fix', 'repair', 'bicycle', 'drill', 'screwdriver'], 'Sports equipment': ['sports', 'badminton', 'cricket', 'racket', 'match'], Calculators: ['calculator', 'calculate', 'math'], 'Laboratory equipment': ['laboratory', 'lab', 'multimeter', 'experiment'], 'Household items': ['household', 'kitchen', 'home'], 'Musical instruments': ['music', 'guitar', 'instrument'] };
const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const aiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many search requests. Please try again shortly.' } });
// Only compute distances from an explicitly shared location and rounded item coordinates.
function distanceKm(latitude, longitude, location) {
  const coordinates = location?.type === 'Point' ? location.coordinates : undefined;
  if (!Array.isArray(coordinates) || coordinates.length !== 2 || !coordinates.every(Number.isFinite)) return null;
  const [lng, lat] = coordinates;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const radians = Math.PI / 180;
  const a = Math.sin((lat - latitude) * radians / 2) ** 2 + Math.cos(latitude * radians) * Math.cos(lat * radians) * Math.sin((lng - longitude) * radians / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(a))) * 10) / 10;
}
function summarizeResults(results, hasLocation) {
  if (!results.length) return "I couldn't find any available listings matching your search. Try different keywords or broaden your community filter.";
  const count = results.length;
  const conditions = new Map();
  for (const { item } of results) conditions.set(item.condition, (conditions.get(item.condition) || 0) + 1);
  const breakdown = [...conditions].map(([condition, n]) => `${n} in ${condition} condition`).join(', ');
  let summary = `Here ${count === 1 ? 'is' : 'are'} ${count} available listing${count === 1 ? '' : 's'} that may match your request: ${breakdown}.`;
  if (hasLocation) {
    const known = results.map(result => result.distanceKm).filter(value => value != null);
    if (known.length) summary += ` The closest listing with a location is approximately ${Math.min(...known)} km away.`;
    const unknown = count - known.length;
    if (unknown) summary += ` Distance is unavailable for ${unknown} listing${unknown === 1 ? '' : 's'}.`;
  } else summary += ' Use your location to see approximate distances when available.';
  return summary;
}
router.post('/ai/search', requireAuth, aiLimiter, wrap(async (req, res) => {
  only(req.body, ['query', 'community', 'latitude', 'longitude']); const query = str(req.body.query, 500);
  const hasLatitude = Object.hasOwn(req.body, 'latitude');
  const hasLongitude = Object.hasOwn(req.body, 'longitude');
  const hasLocation = hasLatitude || hasLongitude;
  if (hasLocation && (!hasLatitude || !hasLongitude || typeof req.body.latitude !== 'number' || typeof req.body.longitude !== 'number' || !Number.isFinite(req.body.latitude) || !Number.isFinite(req.body.longitude) || Math.abs(req.body.latitude) > 90 || Math.abs(req.body.longitude) > 180)) fail(400, 'Provide valid latitude and longitude together');
  if ('community' in req.body && typeof req.body.community !== 'string') fail(400, 'Invalid community');
  let words = query.toLowerCase().match(/[a-z0-9-]{3,}/g) || [];
  const stop = new Set(['the', 'and', 'for', 'near', 'find', 'what', 'need', 'can', 'borrow', 'something', 'have', 'from', 'with', 'resource', 'resources']);
  words = words.filter(w => !stop.has(w)).slice(0, 12);
  let categories = Object.entries(synonyms).filter(([, terms]) => terms.some(term => query.toLowerCase().includes(term))).map(([category]) => category);
  let source = 'smart_search';
  if (process.env.GEMINI_API_KEY) {
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
      if (!/^[a-zA-Z0-9._-]{1,80}$/.test(model)) throw new Error('Invalid AI model');
      const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 8000);
      let payload;
      try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', signal: controller.signal, headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ systemInstruction: { parts: [{ text: 'Extract up to 8 concise search terms and up to 5 relevant categories from the user request. Never invent listings.' }] }, contents: [{ role: 'user', parts: [{ text: query }] }], generationConfig: { responseMimeType: 'application/json', responseJsonSchema: { type: 'object', properties: { keywords: { type: 'array', maxItems: 8, items: { type: 'string' } }, categories: { type: 'array', maxItems: 5, items: { type: 'string', enum: Object.keys(synonyms) } } }, required: ['keywords', 'categories'] } } }) });
        if (!response.ok) throw new Error('AI unavailable');
        payload = await response.json();
      } finally { clearTimeout(timeout); }
      const generated = payload.candidates?.[0]?.content?.parts?.filter(part => typeof part.text === 'string').map(part => part.text).join('');
      const output = JSON.parse(generated);
      if (!output || !Array.isArray(output.keywords) || output.keywords.length > 8 || !output.keywords.every(w => typeof w === 'string' && /^[a-z0-9 -]{2,40}$/i.test(w)) || !Array.isArray(output.categories) || output.categories.length > 5 || !output.categories.every(c => typeof c === 'string' && Object.hasOwn(synonyms, c)) || (!output.keywords.length && !output.categories.length)) throw new Error('Invalid AI output');
      words = output.keywords; categories = output.categories; source = 'ai';
    } catch (_) { /* Traditional search remains available when the provider fails. */ }
  }
  const clauses = words.map(word => ({ $or: [{ title: { $regex: escapeRegex(word), $options: 'i' } }, { description: { $regex: escapeRegex(word), $options: 'i' } }] }));
  if (categories.length) clauses.push({ category: { $in: categories } });
  const filter = { manualAvailability: { $ne: 'unavailable' }, deletedAt: null };
  if (typeof req.body.community === 'string' && req.body.community.trim()) filter.community = str(req.body.community, 100);
  if (clauses.length) filter.$or = clauses; else return res.json({ data: { source, results: [], summary: summarizeResults([], hasLocation) } });
  // Exclude reserved items before the limit so they cannot crowd out available matches.
  const reservedIds = await BorrowRequest.distinct('item', { active: true });
  if (reservedIds.length) filter._id = { $nin: reservedIds };
  const items = await Item.find(filter).select('-pickupInstructions').sort({ createdAt: -1 }).limit(30).populate('owner', publicUser);
  const results = items.map(document => {
    const item = document.toObject();
    const distance = hasLocation ? distanceKm(req.body.latitude, req.body.longitude, item.location) : null;
    delete item.location;
    return { item, reason: categories.includes(item.category) ? `Matches your ${item.category.toLowerCase()} needs` : 'Matches terms in your search', ...(distance != null ? { distanceKm: distance } : {}) };
  });
  res.json({ data: { source, results, summary: summarizeResults(results, hasLocation) } });
}));

router.use(require('./wanted-chat'));
module.exports = router;
