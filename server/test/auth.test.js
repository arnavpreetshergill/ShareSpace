const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { requireAuth } = require('../middleware/auth');
process.env.JWT_SECRET = 'test-secret';
const response = () => ({ statusCode: null, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test('expired or invalid tokens receive a 401', async () => {
  const res = response();
  await requireAuth({ headers: { authorization: 'Bearer invalid' } }, res, () => assert.fail('must not call next'));
  assert.equal(res.statusCode, 401);
});

test('database failures are passed to the error handler instead of invalidating a session', async () => {
  const original = User.findById;
  const failure = new Error('database unavailable');
  User.findById = async () => { throw failure; };
  try {
    const token = jwt.sign({ id: '507f1f77bcf86cd799439011' }, process.env.JWT_SECRET);
    const res = response(); let passed;
    await requireAuth({ headers: { authorization: `Bearer ${token}` } }, res, error => { passed = error; });
    assert.equal(passed, failure);
    assert.equal(res.statusCode, null);
  } finally { User.findById = original; }
});
