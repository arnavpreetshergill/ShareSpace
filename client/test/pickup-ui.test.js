import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

test('borrow form submits pickup time and shows the calculated local return time', async () => {
  const itemId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: `http://localhost:5173/items/${itemId}`, pretendToBeVisual: true });
  const originals = {};
  for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const oldFetch = globalThis.fetch;
  const user = { _id: '111111111111111111111111', name: 'Borrower', community: 'Campus', locality: 'A' };
  const item = { _id: itemId, title: 'Calculator', description: 'For coursework', owner: { _id: '222222222222222222222222', name: 'Owner' }, availability: 'available', category: 'Calculators', condition: 'Good', maxDuration: 3, locality: 'A', community: 'Campus' };
  const calls = [];
  dom.window.localStorage.setItem('sharespace_token', 'test-token');
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    let data;
    if (String(url).includes('/auth/me')) data = user;
    else if (String(url).includes('/reviews')) data = [];
    else if (String(url) === `/api/items/${itemId}`) data = item;
    else if (String(url) === '/api/requests' && options.method === 'POST') data = { _id: 'request' };
    else throw new Error(`Unexpected endpoint: ${url}`);
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  const errors = [];
  dom.window.addEventListener('error', event => { errors.push(String(event.error || event.message)); event.preventDefault(); });
  const { act } = await import('react');
  const vite = await createServer({ root: path.resolve(import.meta.dirname, '..'), configFile: false, plugins: [react()], appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    await act(async () => { await vite.ssrLoadModule('/src/main.jsx'); await new Promise(resolve => setTimeout(resolve, 50)); });
    const input = document.querySelector('input[type="datetime-local"]');
    assert.ok(input, 'pickup date input should be shown');
    const future = new Date(Date.now()+86400000);
    const value = new Date(future.getTime()-future.getTimezoneOffset()*60000).toISOString().slice(0,16);
    await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); });
    const expectedReturn = new Date(new Date(value).getTime()+3*86400000).toLocaleString();
    assert.ok(document.body.textContent.includes(expectedReturn), 'return date should be calculated and shown locally');
    await act(async () => { input.form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await new Promise(resolve => setTimeout(resolve, 10)); });
    const request = calls.find(c => c.url === '/api/requests' && c.options.method === 'POST');
    assert.ok(request);
    const body = JSON.parse(request.options.body);
    assert.equal(body.pickupDate, new Date(value).toISOString());
    assert.equal(body.returnDate, undefined);
    assert.ok(document.body.textContent.includes('Request sent!'));
    assert.deepEqual(errors, []);
  } finally {
    await vite.close(); dom.window.close(); globalThis.fetch = oldFetch;
    for (const [name, descriptor] of Object.entries(originals)) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; }
  }
});
