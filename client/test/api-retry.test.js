import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/api.js';

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null };
  t.after(() => { globalThis.fetch = previousFetch; globalThis.localStorage = previousStorage; });
}
const response = (status, data) => ({ ok: status < 400, status, json: async () => ({ data, message: 'Unavailable' }) });

for (const failure of [502, 'network']) {
  test(`GET retries once after ${failure} and returns the recovered response`, async t => {
    setup(t);
    let attempts = 0;
    globalThis.fetch = async () => {
      if (++attempts === 1) {
        if (failure === 'network') throw new TypeError('network failure');
        return response(failure);
      }
      return response(200, { recovered: true });
    };
    const pending = api('/items');
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(400);
    assert.deepEqual(await pending, { recovered: true });
    assert.equal(attempts, 2);
  });
}

for (const failure of [502, 'network']) {
  test(`POST is not retried after ${failure}`, async t => {
    setup(t);
    let attempts = 0;
    globalThis.fetch = async () => {
      attempts++;
      if (failure === 'network') throw new TypeError('network failure');
      return response(failure);
    };
    await assert.rejects(api('/requests', { method: 'POST', body: { itemId: 'test' } }));
    assert.equal(attempts, 1);
  });
}

test('a stalled GET respects the overall request deadline', async t => {
  setup(t);
  let attempts = 0;
  globalThis.fetch = async (_url, { signal }) => {
    attempts++;
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
  };
  const rejection = assert.rejects(api('/items'), /request timed out/i);
  t.mock.timers.tick(15000);
  await rejection;
  assert.equal(attempts, 1);
});
