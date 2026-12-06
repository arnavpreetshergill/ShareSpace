import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/api.js';

async function advanceRetries(t) {
  for (const delay of [400, 800, 1600, 3200]) {
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(delay);
  }
}

for (const status of [401, 503]) {
  test(`API errors preserve HTTP ${status} and its message`, async t => {
    if (status === 503) t.mock.timers.enable({ apis: ['setTimeout'] });
    const previousFetch = globalThis.fetch;
    const previousStorage = globalThis.localStorage;
    globalThis.localStorage = { getItem: () => 'test-token' };
    let attempts = 0;
    globalThis.fetch = async (url, options) => {
      attempts++;
      assert.equal(url, '/api/auth/me');
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      return { ok: false, status, json: async () => ({ message: 'Example error' }) };
    };
    try {
      const rejection = assert.rejects(api('/auth/me'), error => {
        assert.equal(error.status, status);
        assert.equal(error.message, 'Example error');
        return true;
      });
      if (status === 503) await advanceRetries(t);
      await rejection;
      assert.equal(attempts, status === 503 ? 5 : 1);
    } finally {
      globalThis.fetch = previousFetch;
      globalThis.localStorage = previousStorage;
    }
  });
}

test('network errors remain distinct from unauthorized responses', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => 'test-token' };
  let attempts = 0;
  globalThis.fetch = async () => { attempts++; throw new TypeError('Network error'); };
  try {
    const rejection = assert.rejects(api('/auth/me'), error => {
      assert.equal(error.status, undefined);
      assert.match(error.message, /Could not connect/);
      return true;
    });
    await advanceRetries(t);
    await rejection;
    assert.equal(attempts, 5);
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.localStorage = previousStorage;
  }
});

test('an aborted response body is reported as a timeout', async () => {
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => 'test-token' };
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => { throw new DOMException('The operation was aborted', 'AbortError'); } });
  try {
    await assert.rejects(api('/auth/me'), error => {
      assert.equal(error.status, undefined);
      assert.match(error.message, /request timed out/i);
      return true;
    });
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.localStorage = previousStorage;
  }
});
