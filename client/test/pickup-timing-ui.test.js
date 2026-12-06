import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

test('pickup confirmation becomes available at the scheduled time without a reload; legacy requests remain actionable', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/dashboard', pretendToBeVisual: true });
  const originals = {};
  for (const [name,value] of Object.entries({ window:dom.window, document:dom.window.document, navigator:dom.window.navigator, HTMLElement:dom.window.HTMLElement, localStorage:dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT:true })) {
    originals[name]=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{ configurable:true,writable:true,value });
  }
  const oldFetch=globalThis.fetch;
  const user={_id:'111111111111111111111111',name:'Owner',community:'Campus',locality:'A'};
  const makeRequest=(id,title,pickupDate)=>({_id:id,status:'approved',owner:user,borrower:{_id:'222222222222222222222222',name:'Borrower'},item:{_id:id,title},returnDate:new Date(Date.now()+86400000).toISOString(),...(pickupDate?{pickupDate}:{})});
  const later=new Date(Date.now()+2500).toISOString();
  const incoming=[makeRequest('333333333333333333333333','Scheduled item',later),makeRequest('444444444444444444444444','Legacy item')];
  globalThis.localStorage.setItem('sharespace_token','test-token');
  globalThis.fetch=async url=>{let data;const u=String(url);if(u.includes('/auth/me'))data=user;else if(u==='/api/requests')data={incoming,outgoing:[]};else if(u.includes('/items?'))data={items:[],pages:0};else if(u.includes('/notifications'))data=[];else if(u.includes('/stats'))data={};else throw Error('Unexpected endpoint: '+u);return {ok:true,status:200,json:async()=>({data})}};
  const {act}=await import('react');
  const vite=await createServer({root:path.resolve(import.meta.dirname,'..'),configFile:false,plugins:[react()],appType:'custom',logLevel:'silent',server:{middlewareMode:true}});
  try {
    await act(async()=>{await vite.ssrLoadModule('/src/main.jsx');await new Promise(resolve=>setTimeout(resolve,30))});
    const scheduled=[...document.querySelectorAll('.request-row')].find(row=>row.textContent.includes('Scheduled item'));
    const legacy=[...document.querySelectorAll('.request-row')].find(row=>row.textContent.includes('Legacy item'));
    assert.ok(scheduled && legacy);
    assert.equal(scheduled.querySelector('button').disabled,true);
    assert.ok(scheduled.textContent.includes('Pickup can be confirmed from'));
    assert.equal(legacy.querySelector('button').disabled,false);
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,Math.max(0,new Date(later).getTime()-Date.now())+100))});
    assert.equal(scheduled.querySelector('button').disabled,false);
    assert.ok(!scheduled.textContent.includes('Pickup can be confirmed from'));
  } finally {
    await vite.close();dom.window.close();globalThis.fetch=oldFetch;
    for(const [name,descriptor] of Object.entries(originals)){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name]}
  }
});
