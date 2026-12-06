import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

// Render the real router and components; requests stay in-memory and never touch a database.
test('wanted page survives filter changes and navigation, and accepts an offer with a date picker', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost:5173/wanted', pretendToBeVisual: true });
  const old = {};
  for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })) {
    old[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const oldFetch = globalThis.fetch;
  dom.window.localStorage.setItem('sharespace_token', 'test-token');
  const user = { _id: '111111111111111111111111', name: 'A User', email: 'a@example.test', community: 'Campus', locality: 'Block A' };
  const post = { _id: '222222222222222222222222', user, title: 'Need a drill', description: 'For a project', category: 'Tools and equipment', status: 'open', locality: 'Block A', community: 'Campus', duration: 2, requiredDate: new Date(Date.now()+86400000).toISOString(), offers: [{ _id: '333333333333333333333333', item: { title: 'Drill', maxDuration: 7 }, offeredBy: { name: 'Neighbour' } }] };
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    let data;
    if (String(url).includes('/auth/me')) data = user;
    else if (String(url).includes('/offers/') && options.method === 'POST') data = { _id: 'request' };
    else if (String(url).includes('/requests')) data = { incoming: [], outgoing: [] };
    else if (String(url).includes('/wanted')) data = [post];
    else if (String(url).includes('/items')) data = { items: [], total: 0, pages: 0 };
    else if (String(url).includes('/impact')) data = { members: 1, completedLoans: 0 };
    else throw new Error('Unexpected endpoint: ' + url);
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  const errors = [];
  dom.window.addEventListener('error', event => { errors.push(String(event.error || event.message)); event.preventDefault(); });
  const { act } = await import('react');
  const vite = await createServer({ root: path.resolve(import.meta.dirname, '..'), configFile: false, plugins: [react()], appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    await act(async () => { await vite.ssrLoadModule('/src/main.jsx'); await new Promise(resolve => setTimeout(resolve, 30)); });
    const community = document.querySelector('input[placeholder="Filter by community"]');
    assert.ok(community, 'Wanted page should render after authentication');
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(community, 'Campus North');
      community.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 10));
    });
    assert.ok(calls.some(call => call.url.includes('/wanted?community=Campus%20North')), 'changing the filter should load the new community');
    assert.ok(document.body.textContent.includes('Need a drill'));
    const acceptButton = [...document.querySelectorAll('button')].find(el => el.textContent.includes('Accept offer'));
    assert.ok(acceptButton);
    await act(async () => acceptButton.click());
    let input = document.querySelector('input[type="datetime-local"]');
    assert.ok(input, 'accepting an offer should show a date and time picker');
    const past = new Date(Date.now()-86400000);
    const pastValue = new Date(past.getTime()-past.getTimezoneOffset()*60000).toISOString().slice(0,16);
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, pastValue);
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      input.form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    });
    assert.ok(document.body.textContent.includes('Choose a pickup date and time in the future.'));
    assert.ok(!calls.some(call => call.url.includes('/offers/') && call.options.method === 'POST'));
    const cancel = [...document.querySelectorAll('button')].find(el => el.textContent === 'Cancel');
    await act(async () => cancel.click());
    assert.equal(document.querySelector('input[type="datetime-local"]'), null);
    await act(async () => acceptButton.click());
    input = document.querySelector('input[type="datetime-local"]');
    const date = new Date(Date.now()+86400000);
    const localValue = new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, localValue);
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    assert.ok(document.body.textContent.includes('Return deadline:'), 'the fixed return deadline should be shown');
    assert.ok(document.body.textContent.includes(new Date(new Date(localValue).getTime()+7*86400000).toLocaleString()), 'deadline should be pickup plus the listing limit');
    await act(async () => { input.form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await new Promise(resolve => setTimeout(resolve, 10)); });
    const submission = calls.find(call => call.url.includes('/offers/') && call.options.method === 'POST');
    assert.ok(submission, 'confirming should submit a request');
    assert.equal(JSON.parse(submission.options.body).pickupDate, new Date(localValue).toISOString());
    const home = [...document.querySelectorAll('a')].find(el => el.getAttribute('href') === '/');
    await act(async () => { home.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, button: 0 })); await new Promise(resolve => setTimeout(resolve, 10)); });
    assert.ok(document.body.textContent.includes('Borrow more.'), 'navigation away should render the home page');
    assert.deepEqual(errors, []);
  } finally {
    await vite.close();
    dom.window.close();
    globalThis.fetch = oldFetch;
    for (const [name, descriptor] of Object.entries(old)) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; }
  }
});
