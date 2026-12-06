const express = require('express');
const mongoose = require('mongoose');
const Item = require('../models/Item');
const BorrowRequest = require('../models/BorrowRequest');
const { Review } = require('./models');

const router = express.Router();

// These are borrower reviews of the lender for completed loans of this item;
// they are not ratings of the item itself.
router.get('/items/:id/reviews', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid resource ID.' });
    const parsePositive = (value, fallback, max) => {
      if (value === undefined) return fallback;
      if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
      const number = Number(value);
      return Number.isSafeInteger(number) && number <= max ? number : null;
    };
    const page = parsePositive(req.query.page, 1, 100000);
    const limit = parsePositive(req.query.limit, 10, 50);
    if (!page || !limit) return res.status(400).json({ message: 'Invalid page or limit.' });
    const item = await Item.findOne({ _id: req.params.id, deletedAt: null }).select('_id owner').lean();
    if (!item) return res.status(404).json({ message: 'Resource not found.' });

    const results = await BorrowRequest.aggregate([
      { $match: { item: item._id, owner: item.owner, status: 'returned' } },
      { $lookup: {
        from: Review.collection.name,
        let: { requestId: '$_id', borrowerId: '$borrower', lenderId: '$owner' },
        pipeline: [
          { $match: { $expr: { $and: [
            { $eq: ['$request', '$$requestId'] },
            { $eq: ['$reviewer', '$$borrowerId'] },
            { $eq: ['$reviewedUser', '$$lenderId'] },
            { $ne: ['$reviewer', '$reviewedUser'] },
            { $gte: ['$rating', 1] }, { $lte: ['$rating', 5] },
          ] } } },
          { $project: { rating: 1, comment: 1, createdAt: 1, reviewer: 1 } },
        ],
        as: 'reviews',
      } },
      { $unwind: '$reviews' },
      { $replaceRoot: { newRoot: '$reviews' } },
      { $facet: {
        stats: [{ $group: { _id: null, total: { $sum: 1 }, average: { $avg: '$rating' } } }],
        reviews: [
          { $sort: { createdAt: -1, _id: -1 } },
          { $skip: (page - 1) * limit }, { $limit: limit },
          { $lookup: { from: 'users', localField: 'reviewer', foreignField: '_id', pipeline: [{ $project: { name: 1 } }], as: 'reviewer' } },
          { $unwind: { path: '$reviewer', preserveNullAndEmptyArrays: true } },
          { $project: { rating: 1, comment: 1, createdAt: 1, reviewer: { $ifNull: ['$reviewer', null] } } },
        ],
      } },
    ]);
    const aggregate = results[0] || { stats: [], reviews: [] };
    const total = aggregate.stats[0]?.total || 0;
    res.json({ data: { reviews: aggregate.reviews, total, average: aggregate.stats[0]?.average ?? null, page, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});

module.exports = router;
