// Integration test uses its own randomly named local MongoDB database and drops only that database.
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
process.env.JWT_SECRET = 'integration-test-secret-only';
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/sharespace_test_${Date.now()}_${process.pid}`;
const { app } = require('../index');
async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function call(path, { token, method = 'GET', body } = {}) {
    const headers = {}; if (token) headers.Authorization = `Bearer ${token}`;
    if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    const response = await fetch(base + path, { method, headers, body });
    const json = await response.json(); return { status: response.status, ...json };
  }
  try {
    async function register(name) { const r = await call('/auth/register', { method:'POST', body:{ name, email:`${name.toLowerCase()}@test.example`, password:'Testing123!', community:'Campus', locality:'Block A' } }); assert.equal(r.status,201,JSON.stringify(r)); return r.data; }
    const owner = await register('Owner'), borrower = await register('Borrower'), other = await register('Other');
    assert.equal((await call('/auth/me',{token:owner.token})).status,200);
    const form = new FormData(); for (const [k,v] of Object.entries({title:'Test calculator',description:'For coursework',category:'Calculators',condition:'Good',community:'Campus',locality:'Block A',maxDuration:'7'})) form.append(k,v);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64'); form.append('images', new Blob([png], { type:'image/png' }), 'test.png');
    const itemResult = await call('/items',{method:'POST',token:owner.token,body:form}); assert.equal(itemResult.status,201,JSON.stringify(itemResult)); const id=itemResult.data._id; const uploaded=itemResult.data.images[0]; assert.ok(uploaded); assert.equal((await fetch(base.replace(/\/api$/, '')+uploaded)).status,200);
    const bad = new FormData(); for (const [k,v] of Object.entries({title:'Bad',description:'Bad',category:'Other',condition:'Good',community:'Campus',locality:'Block A',maxDuration:'1'})) bad.append(k,v); bad.append('images',new Blob(['not an image'],{type:'text/plain'}),'bad.txt'); assert.equal((await call('/items',{method:'POST',token:owner.token,body:bad})).status,400);
    const unauthorized = new FormData(); unauthorized.append('title','Changed'); assert.equal((await call(`/items/${id}`,{method:'PUT',token:borrower.token,body:unauthorized})).status,403);
    const pickup = new Date(Date.now()+2*86400000).toISOString();
    const req = (token, date=pickup) => call('/requests',{method:'POST',token,body:{itemId:id,pickupDate:date}});
    assert.equal((await req(owner.token)).status,400); assert.equal((await req(borrower.token,new Date(Date.now()-10000).toISOString())).status,400);
    assert.equal((await req(borrower.token, '2026-02-30T00:00:00.000Z')).status,400);
    assert.equal((await req(borrower.token, null)).status,400);
    assert.equal((await call('/requests',{method:'POST',token:borrower.token,body:{itemId:id,pickupDate:pickup,returnDate:pickup}})).status,400);
    const one=await req(borrower.token); assert.equal(one.status,201,JSON.stringify(one));
    assert.equal(one.data.pickupDate,pickup); assert.equal(new Date(one.data.returnDate).getTime()-new Date(pickup).getTime(),7*86400000); assert.equal(one.data.borrowingDurationDays,7);
    assert.equal((await req(borrower.token)).status,409);
    const two=await req(other.token); assert.equal(two.status,201,JSON.stringify(two));
    const approve = request => call(`/requests/${request.data._id}/accept`,{method:'PATCH',token:owner.token,body:{}});
    await require('../models/BorrowRequest').updateOne({_id:one.data._id},{$set:{pickupDate:new Date(Date.now()-1000)}});
    const late=await approve(one); assert.equal(late.status,409); assert.match(late.message,/pickup time has passed/i);
    await require('../models/BorrowRequest').updateOne({_id:one.data._id},{$set:{pickupDate:new Date(pickup)}});
    await require('../models/Item').updateOne({_id:id},{$set:{maxDuration:3}});
    const changed=await approve(one); assert.equal(changed.status,409); assert.match(changed.message,/duration has changed/i);
    await require('../models/Item').updateOne({_id:id},{$set:{maxDuration:7}});
    const outcomes=await Promise.all([approve(one),approve(two)]); assert.deepEqual(outcomes.map(x=>x.status).sort(),[200,409]);
    const approved=outcomes.find(x=>x.status===200).data;
    assert.equal((await call(`/items/${id}`)).data.availability,'reserved');
    const early=await call(`/requests/${approved._id}/pickup`,{method:'PATCH',token:owner.token,body:{}}); assert.equal(early.status,409); assert.match(early.message,/before the scheduled pickup/i);
    const pastPickup = new Date(Date.now()-1000);
    await require('../models/BorrowRequest').updateOne({_id:approved._id},{$set:{pickupDate:pastPickup,returnDate:new Date(pastPickup.getTime()+7*86400000)}});
    assert.equal((await call(`/requests/${approved._id}/pickup`,{method:'PATCH',token:owner.token,body:{}})).status,200);
    assert.equal((await call(`/items/${id}`)).data.availability,'borrowed');
    const returned=await call(`/requests/${approved._id}/return`,{method:'PATCH',token:owner.token,body:{}}); assert.equal(returned.status,200); assert.ok(returned.data.returnedAt);
    assert.equal((await call(`/items/${id}`)).data.availability,'available');
    const results=await call('/items?search=calculator&community=Campus&category=Calculators'); assert.equal(results.data.total,1);
    require('fs').unlinkSync(require('path').join(__dirname,'..','uploads',require('path').basename(uploaded)));
    console.log('PASS: registration, authentication, upload validation, owner authorization, pickup date, fixed duration, self/duplicate validation, concurrent reservation, pickup, return and combined search.');
  } finally { await new Promise(resolve=>server.close(resolve)); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); }
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
