import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import reactPlugin from '@vitejs/plugin-react';

test('deadline alerts display separately for borrower and lender and can be dismissed', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost:5173/', pretendToBeVisual: true });
  const previous = {};
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })) {
    previous[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const oldFetch = globalThis.fetch;
  const due = new Date(Date.now() + 3600000).toISOString();
  const item = { title: 'Drill' };
  const data = { outgoing: [{ _id: 'loan1', status: 'borrowed', returnDate: due, item, owner: { name: 'Lee' } }], incoming: [{ _id: 'loan2', status: 'approved', returnDate: due, item, borrower: { name: 'Bea' } }] };
  let calls = 0;
  globalThis.fetch = async () => { calls++; return { ok: true, status: 200, json: async () => ({ data }) }; };
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { MemoryRouter } = await import('react-router-dom');
  const vite = await createServer({ root: path.resolve(import.meta.dirname, '..'), configFile: false, plugins: [reactPlugin()], appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  let root;
  try {
    const { default: DeadlineAlerts } = await vite.ssrLoadModule('/src/DeadlineAlerts.jsx');
    root = createRoot(document.getElementById('root'));
    await React.act(async () => { root.render(React.createElement(MemoryRouter, null, React.createElement(DeadlineAlerts, { user: { _id: 'member' } }))); });
    assert.ok(calls >= 1);
    assert.match(document.body.textContent, /borrowing/);
    assert.match(document.body.textContent, /lending/);
    assert.match(document.body.textContent, /Pickup is not yet confirmed/);
    let buttons = [...document.querySelectorAll('button[aria-label^="Dismiss"]')];
    assert.equal(buttons.length, 2);
    await React.act(async () => buttons[0].click());
    buttons = [...document.querySelectorAll('button[aria-label^="Dismiss"]')];
    assert.equal(buttons.length, 1);
    await React.act(async () => root.render(React.createElement(MemoryRouter, null, React.createElement(DeadlineAlerts, { user: null }))));
    assert.equal(document.querySelector('aside[aria-label="Loan deadline alerts"]'), null);
  } finally {
    if (root) await React.act(async () => root.unmount());
    await vite.close(); dom.window.close(); globalThis.fetch = oldFetch;
    for (const [key, descriptor] of Object.entries(previous)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  }
});
