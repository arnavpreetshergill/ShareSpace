const { fail } = require('../middleware/errors');
const DAY_MS = 24 * 60 * 60 * 1000;

// The browser sends the chosen local time as an ISO UTC instant.
function parsePickupDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    fail(400, 'Select a valid pickup date and time.');
  }
  const pickup = new Date(value);
  if (!Number.isFinite(pickup.getTime()) || pickup.toISOString() !== value || pickup.getTime() <= Date.now()) {
    fail(400, 'Pickup date and time must be valid and in the future.');
  }
  return pickup;
}
function calculateReturnDate(pickupDate, days) {
  if (!Number.isInteger(days) || days < 1 || days > 365) fail(400, 'The listing has an invalid borrowing duration.');
  const time = pickupDate.getTime() + days * DAY_MS;
  if (!Number.isFinite(time) || time > 8640000000000000) fail(400, 'The pickup date is too far in the future.');
  return new Date(time);
}
module.exports = { parsePickupDate, calculateReturnDate, DAY_MS };
