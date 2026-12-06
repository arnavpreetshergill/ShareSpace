const BorrowRequest = require('../models/BorrowRequest');
const GRACE_PERIOD_MS = 3 * 24 * 60 * 60 * 1000;

// An overdue loan is cleared only by an owner-confirmed return.
async function ensureBorrowingAllowed(userId, { session, subject = 'you' } = {}) {
  const query = BorrowRequest.exists({ borrower: userId, status: 'borrowed', returnDate: { $lte: new Date(Date.now() - GRACE_PERIOD_MS) } });
  if (session) query.session(session);
  if (await query) {
    const error = new Error(subject === 'borrower'
      ? 'The borrower has an item at least 3 days overdue. Its owner must confirm the return before another loan can proceed.'
      : 'You have an item at least 3 days overdue. Its owner must confirm the return before you can borrow or create a wanted post.');
    error.status = 403;
    throw error;
  }
}
module.exports = { ensureBorrowingAllowed, GRACE_PERIOD_MS };
