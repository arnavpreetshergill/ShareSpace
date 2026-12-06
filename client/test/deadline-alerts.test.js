import test from 'node:test';
import assert from 'node:assert/strict';
import { deadlineAlerts } from '../src/loanDeadlineUtils.js';

const hour = 3600000, day = 24 * hour, now = Date.UTC(2027, 0, 20);
const loan = (id, offset, status = 'borrowed') => ({ _id: id, status, returnDate: new Date(now + offset).toISOString(), item: { title: 'Drill' }, borrower: { name: 'Bea' }, owner: { name: 'Lee' } });

test('shows upcoming deadlines to the borrower and lender, including approved reservations', () => {
  const alerts = deadlineAlerts({ outgoing: [loan('a', 2 * day, 'approved')], incoming: [loan('b', hour)] }, now);
  assert.equal(alerts.length, 2);
  assert.equal(alerts.find(a => a.side === 'borrower').stage, 'upcoming');
  assert.match(alerts.find(a => a.side === 'borrower').message, /Pickup is not yet confirmed/);
  assert.match(alerts.find(a => a.side === 'lender').message, /Bea/);
  assert.equal(deadlineAlerts({ outgoing: [loan('c', 4 * day)] }, now).length, 0);
});

test('only borrowed loans are overdue and three-day restriction warning matches the backend boundary', () => {
  const alerts = deadlineAlerts({ outgoing: [loan('a', -3 * day), loan('b', -3 * day - 1), loan('c', -day, 'approved')], incoming: [loan('d', -2 * day)] }, now);
  assert.equal(alerts.length, 3);
  assert.equal(alerts.find(a => a.requestId === 'a').stage, 'restricted');
  const restricted = alerts.find(a => a.requestId === 'b');
  assert.equal(restricted.stage, 'restricted');
  assert.match(restricted.message, /New borrowing requests, accepting wanted offers, and new wanted posts are unavailable/);
  assert.equal(alerts.find(a => a.requestId === 'd').side, 'lender');
  assert.doesNotMatch(alerts.find(a => a.requestId === 'd').message, /unavailable/);
});

test('ignores returned, rejected, malformed and missing records', () => {
  assert.deepEqual(deadlineAlerts({ outgoing: [loan('a', -day, 'returned'), { _id: 'b', status: 'borrowed', returnDate: 'invalid' }], incoming: null }, now), []);
});
