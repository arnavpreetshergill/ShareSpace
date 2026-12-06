const jwt = require('jsonwebtoken');
const User = require('../models/User');

async function requireAuth(req, res, next) {
  const token = (req.headers.authorization || '').match(/^Bearer (.+)$/)?.[1];
  if (!token) return res.status(401).json({ message: 'Please sign in to continue.' });
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (_) {
    return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
  }
  try {
    req.user = await User.findById(payload.id);
    if (!req.user) return res.status(401).json({ message: 'Your account no longer exists.' });
    return next();
  } catch (error) {
    // Database failures are server errors, not evidence that a valid session expired.
    return next(error);
  }
}
module.exports = { requireAuth };
