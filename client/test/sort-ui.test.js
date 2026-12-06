import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

test('closest sorting requests location only when selected, handles denial, and ignores stale results', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/explore', pretendToBeVisual: true });
  const originals = {};
  for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const oldFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(String(url)); return { ok: true, status: 200, json: async () => ({ data: { items: [], total: 0, page: 1, pages: 0 } }) }; };
  let onSuccess, onError, geoCalls = 0;
  Object.defineProperty(dom.window.navigator, 'geolocation', { configurable: true, value: { getCurrentPosition(success, error) { geoCalls++; onSuccess=success; onError=error; } } });
  const { act } = await import('react');
  const vite = await createServer({ root: path.resolve(import.meta.dirname, '..'), configFile: false, plugins: [react()], appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } });
  try {
    await act(async () => { await vite.ssrLoadModule('/src/main.jsx'); await new Promise(resolve => setTimeout(resolve, 350)); });
    const select = document.querySelector('select[aria-label="Sort results"]');
    assert.ok(select);
    assert.equal(select.value, 'newest');
    assert.equal(geoCalls, 0, 'location should not be requested on load');
    assert.match(select.textContent, /Closest first/);
    await act(async () => { select.value='nearest'; select.dispatchEvent(new dom.window.Event('change',{bubbles:true})); await new Promise(resolve => setTimeout(resolve, 350)); });
    assert.equal(geoCalls, 1);
    assert.equal(select.value, 'nearest');
    assert.ok(document.body.textContent.includes('Finding your location'));
    assert.ok(!calls.some(url => url.includes('sort=nearest') && !url.includes('lat=')), 'nearest must not be sent without coordinates');
    await act(async () => { onError({code:1}); });
    assert.equal(select.value, 'newest');
    assert.ok(document.body.textContent.includes('Showing newest first'));
    await act(async () => { select.value='nearest'; select.dispatchEvent(new dom.window.Event('change',{bubbles:true})); });
    await act(async () => { onSuccess({coords:{latitude:12.9, longitude:77.5}}); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
    assert.equal(select.value, 'nearest');
    assert.ok(calls.some(url => url.includes('sort=nearest') && url.includes('lat=12.9') && url.includes('lng=77.5')));
    const clear=[...document.querySelectorAll('button')].find(x=>x.textContent==='Clear all');
    await act(async () => { clear.click(); });
    assert.equal(select.value,'newest');
    await act(async () => { select.value='nearest'; select.dispatchEvent(new dom.window.Event('change',{bubbles:true})); });
    const oldSuccess=onSuccess;
    await act(async () => { select.value='newest'; select.dispatchEvent(new dom.window.Event('change',{bubbles:true})); oldSuccess({coords:{latitude:1,longitude:2}}); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve,350)); });
    assert.equal(select.value,'newest');
    assert.ok(!calls.some(url=>url.includes('lat=1&lng=2')), 'cancelled location response must be ignored');
    await act(async () => { select.value='nearest'; select.dispatchEvent(new dom.window.Event('change',{bubbles:true})); });
    const clearSuccess=onSuccess;
    await act(async () => { clear.click(); clearSuccess({coords:{latitude:3,longitude:4}}); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve,350)); });
    assert.equal(select.value,'newest');
    assert.ok(!calls.some(url=>url.includes('lat=3&lng=4')), 'clearing filters must discard pending location');
  } finally {
    const home = document.querySelector('a[href="/"]');
    if (home) await act(async () => { home.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, button: 0 })); });
    await vite.close(); dom.window.close(); globalThis.fetch = oldFetch;
    for (const [name, descriptor] of Object.entries(originals)) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; }
  }
});
