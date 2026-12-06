import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

async function scenario(isOwner) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/wanted', pretendToBeVisual: true });
  const originals = {};
  for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const oldFetch = globalThis.fetch;
  const member = { _id: '111111111111111111111111', name: 'Member', community: 'Campus', locality: 'A' };
  const owner = isOwner ? member : { _id: '222222222222222222222222', name: 'Requester', community: 'Campus', locality: 'A' };
  const offerer = { _id: '333333333333333333333333', name: 'Lender', community: 'Campus', locality: 'A' };
  const post = { _id: '444444444444444444444444', user: owner, title: 'Need a drill', description: 'For repairs', category: 'Tools and equipment', status: 'open', locality: 'A', community: 'Campus', duration: 2, requiredDate: new Date(Date.now() + 86400000).toISOString(), offers: [{ _id: '555555555555555555555555', item: { title: 'Drill', maxDuration: 7 }, offeredBy: offerer }] };
  const conversationId = '666666666666666666666666';
  const calls = [];
  dom.window.localStorage.setItem('sharespace_token', 'test-token');
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    let data;
    if (String(url).includes('/auth/me')) data = member;
    else if (String(url) === `/api/wanted/${post._id}/conversations`) data = { _id: conversationId };
    else if (String(url).includes('/requests')) data = { incoming: [], outgoing: [] };
    else if (String(url).includes('/wanted')) data = [post];
    else if (String(url) === '/api/conversations') data = [{ _id: conversationId, participants: [member, isOwner ? offerer : owner], wanted: { _id: post._id, title: post.title } }];
    else if (String(url).includes('/messages')) data = [];
    else if (String(url).includes('/items')) data = { items: [], total: 0, pages: 0 };
    else if (String(url).includes('/impact')) data = { members: 1, completedLoans: 0 };
    else throw new Error(`Unexpected endpoint: ${url}`);
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  const errors = [];
  dom.window.addEventListener('error', event => { errors.push(String(event.error || event.message)); event.preventDefault(); });
  const { act } = await import('react');
  const vite = await createServer({ root: path.resolve(import.meta.dirname, '..'), configFile: false, plugins: [react()], appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    await act(async () => { await vite.ssrLoadModule('/src/main.jsx'); await new Promise(resolve => setTimeout(resolve, 30)); });
    const button = [...document.querySelectorAll('button')].find(el => el.textContent.includes(isOwner ? 'Message offerer' : 'Message requester'));
    assert.ok(button, 'wanted post should offer a way to message the other participant');
    await act(async () => { button.click(); await new Promise(resolve => setTimeout(resolve, 30)); });
    const creation = calls.find(c => c.url === `/api/wanted/${post._id}/conversations`);
    assert.ok(creation);
    assert.equal(creation.options.method, 'POST');
    assert.deepEqual(JSON.parse(creation.options.body), isOwner ? { recipientId: offerer._id } : {});
    assert.equal(dom.window.location.pathname, '/messages');
    assert.equal(new URLSearchParams(dom.window.location.search).get('conversation'), conversationId);
    assert.ok(document.body.textContent.includes('Need a drill'), 'conversation list should show the wanted post title');
    const home = [...document.querySelectorAll('a')].find(el => el.getAttribute('href') === '/');
    await act(async () => { home.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, button: 0 })); await new Promise(resolve => setTimeout(resolve, 10)); });
    assert.deepEqual(errors, []);
  } finally {
    await vite.close(); dom.window.close(); globalThis.fetch = oldFetch;
    for (const [name, descriptor] of Object.entries(originals)) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; }
  }
}

test('a member can message the wanted post requester', async () => scenario(false));
test('the requester can message a member who made an offer', async () => scenario(true));
