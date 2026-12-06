import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import reactPlugin from '@vitejs/plugin-react';

test('listing reviews show completed-loan feedback with pagination, empty and recovery states', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost:5173/', pretendToBeVisual: true });
  const previous = {};
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })) {
    previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const oldFetch = globalThis.fetch;
  let fail = false;
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (fail) return { ok: false, status: 400, json: async () => ({ message: 'Test error' }) };
    const current = new URL(String(url), 'http://localhost').searchParams.get('page');
    const empty = String(url).includes('/empty/');
    const data = empty ? { reviews: [], total: 0, average: null, page: 1, pages: 0 } : {
      reviews: [{ _id: `r${current}`, reviewer: { _id: 'user123', name: 'Riley' }, rating: Number(current) === 1 ? 5 : 4, comment: Number(current) === 1 ? 'Helpful lender' : '', createdAt: '2026-01-01T00:00:00Z' }],
      total: 11, average: 4.5, page: Number(current), pages: 2
    };
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { MemoryRouter } = await import('react-router-dom');
  const vite = await createServer({ root: path.resolve(import.meta.dirname, '..'), configFile: false, plugins: [reactPlugin()], appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  let root;
  try {
    const { default: ListingReviews } = await vite.ssrLoadModule('/src/ListingReviews.jsx');
    root = createRoot(document.getElementById('root'));
    const render = (itemId, key = itemId) => React.createElement(MemoryRouter, null, React.createElement(ListingReviews, { itemId, key }));
    await React.act(async () => root.render(render('resource')));
    assert.match(document.body.textContent, /Feedback about the lender from completed loans/);
    assert.match(document.body.textContent, /Helpful lender/);
    assert.match(document.body.textContent, /4\.5 \/ 5/);
    assert.equal(document.querySelector('a[href="/users/user123"]').textContent, 'Riley');
    assert.ok(document.querySelector('[aria-label="5 out of 5 stars"]'));
    await React.act(async () => [...document.querySelectorAll('button')].find(b => b.textContent === 'Next').click());
    assert.ok(calls.some(url => url.includes('page=2')));
    assert.match(document.body.textContent, /Page 2 of 2/);
    assert.ok(document.querySelector('[aria-label="4 out of 5 stars"]'));
    await React.act(async () => root.render(render('empty')));
    assert.match(document.body.textContent, /No borrower reviews for this listing yet/);
    fail = true;
    await React.act(async () => root.render(render('error')));
    assert.match(document.body.textContent, /Could not load reviews: Test error/);
    fail = false;
    await React.act(async () => [...document.querySelectorAll('button')].find(b => b.textContent === 'Try again').click());
    assert.match(document.body.textContent, /Helpful lender/);
  } finally {
    if (root) await React.act(async () => root.unmount());
    await vite.close(); dom.window.close(); globalThis.fetch = oldFetch;
    for (const [key, descriptor] of Object.entries(previous)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  }
});
