import test from 'node:test';
import assert from 'node:assert/strict';
import { ownedItems } from '../src/api.js';

test('ownedItems retrieves each page for the requested owner', async () => {
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  const calls = [];
  globalThis.localStorage = { getItem: () => null };
  globalThis.fetch = async (url) => {
    const params = new URL(url, 'http://localhost').searchParams;
    calls.push({ owner: params.get('owner'), limit: params.get('limit'), page: params.get('page') });
    return { ok: true, json: async () => ({ data: { items: [{ id: params.get('page') }], pages: 2 } }) };
  };
  try {
    assert.deepEqual(await ownedItems('owner 1'), [{ id: '1' }, { id: '2' }]);
    assert.deepEqual(calls, [
      { owner: 'owner 1', limit: '50', page: '1' },
      { owner: 'owner 1', limit: '50', page: '2' },
    ]);
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.localStorage = previousStorage;
  }
});

test('ownedItems propagates an API failure', async () => {
  const previousFetch = globalThis.fetch;
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null };
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ message: 'Server error' }) });
  try {
    await assert.rejects(ownedItems('owner 1'), /Server error/);
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.localStorage = previousStorage;
  }
});
