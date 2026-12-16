'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createApp } = require('../src/app');
const catalog = require('../catalog.json');
const { priceCart } = require('../pricing');
const { createCatalogService } = require('../src/services/catalog');
const { createEncryption } = require('../src/services/encryption');
const { createAuth } = require('../src/middleware/auth');
const { calendarDays } = require('../src/services/analytics');

const config = {
    ADMIN_LOGIN: 'test-admin', ADMIN_PASSWORD: 'test-password-only',
    ADMIN_SESSION_SECRET: 'test-secret-not-for-production-123456',
    ENCRYPT_KEY: Buffer.alloc(32, 1), LEGACY_ENCRYPT_KEY: Buffer.alloc(32, 1),
    STRIPE_WEBHOOK_SECRET: 'whsec_fake', allowedOrigins: ['https://example.test']
};
const { encrypt } = createEncryption(config);
const fakeOrder = { _id: '507f1f77bcf86cd799439011', name: encrypt('Example'), email: encrypt('test@example.test'), phone: encrypt('123456789'), address: encrypt('Test street'), total: 100, status: 'Nowe zgłoszenie' };
const paidRows = new Map();
let manualWrites = 0;
const pendingRows = new Map();
const pendingId = "507f1f77bcf86cd799439022";
const PendingCheckout = {
    async create(data) { const row = {_id:pendingId,...data}; pendingRows.set(pendingId,row); return row; },
    async updateOne(q,u) { const row=pendingRows.get(String(q._id)); if(!row)return {matchedCount:0}; Object.assign(row,u.$set);return {matchedCount:1}; },
    findById(id) { return {lean:async()=>pendingRows.get(id)||null}; },
    async deleteOne(q) { if(pendingRows.get(q._id)?.sessionId===q.sessionId)pendingRows.delete(q._id); }
};
const Order = {
    find() { return { sort() { return this; }, limit() { return this; }, async lean() { return [fakeOrder,...paidRows.values()]; } }; },
    async create(data) { manualWrites++; return { ...data, _id: fakeOrder._id }; },
    async updateOne(q,u) { if(paidRows.has(q._id))return {upsertedCount:0};paidRows.set(q._id,{_id:q._id,...u.$setOnInsert});return {upsertedCount:1}; },
    async aggregate() { return [{ _id: { day: calendarDays(7).at(-1), kind: 'sale', status: 'Opłacone', confirmed: true }, count: 2, amount: 200 }]; },
    async findById(id) { return id === fakeOrder._id ? { ...fakeOrder } : paidRows.get(id)||null; },
    async findOneAndUpdate(filter, update) {
        if (filter._id !== fakeOrder._id || filter.status !== fakeOrder.status) return null;
        Object.assign(fakeOrder, update.$set);
        fakeOrder.statusHistory = [...(fakeOrder.statusHistory || []), ...update.$push.statusHistory.$each];
        return fakeOrder;
    }
};
let checkoutSession;
const stripe = { checkout:{sessions:{async create(params){checkoutSession={id:"cs_test_checkoutfixture",url:"https://checkout.stripe.test/session",client_reference_id:params.client_reference_id,metadata:params.metadata,currency:"pln",amount_total:params.line_items.reduce((a,l)=>a+l.price_data.unit_amount*l.quantity,0),payment_status:"unpaid"};assert.ok(params.success_url.includes("{CHECKOUT_SESSION_ID}"));return checkoutSession;},async retrieve(id){assert.equal(id,checkoutSession.id);return checkoutSession;}}}, webhooks: { constructEvent(raw, signature, secret) {
    assert.ok(Buffer.isBuffer(raw)); assert.equal(secret, config.STRIPE_WEBHOOK_SECRET);
    if (signature !== 'test-signature') throw Error('bad signature');
    return JSON.parse(raw.toString());
} } };
const sendEmail = async () => true;
const overrides = new Map();
const catalogService = createCatalogService({ find() { return { lean: async () => [...overrides.values()] }; }, async findOneAndUpdate(query, update) { const row = { _id: query._id, ...update.$set }; overrides.set(row._id, row); return row; } });
let server, origin;
before(async () => {
    server = createApp({ config, Order, PendingCheckout, stripe, sendEmail, catalogService }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
});
after(async () => { if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } });
const post = (url, body, headers = {}) => fetch(origin + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const product = Object.values(catalog)[0];
const item = { name: product.name, ...Object.fromEntries(['memory','battery','condition'].map(key => [key, Object.keys(product.options[key])[0]])), price: '1 zł', color: 'Desert Titanium' };
test('health endpoint responds without a database connection', async () => {
    const r = await fetch(origin + '/health'); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { status: 'ok' });
});
test('CORS allows configured origin and rejects foreign origin', async () => {
    const good = await fetch(origin + '/health', { headers: { Origin: 'https://example.test' } });
    assert.equal(good.headers.get('access-control-allow-origin'), 'https://example.test');
    const bad = await fetch(origin + '/health', { headers: { Origin: 'https://other.test' } }); assert.equal(bad.status, 403);
});
test('quote-cart returns the server-calculated total, not the client price', async () => {
    const r = await post('/quote-cart', { products: [item] }); assert.equal(r.status, 200); assert.deepEqual(await r.json(), priceCart([item]));
});
test('quote rejects an empty cart', async () => { assert.equal((await post('/quote-cart', { products: [] })).status, 400); });
test('orders requires an administrator token', async () => { assert.equal((await fetch(origin + '/orders')).status, 401); });
test('wrong login is rejected', async () => { assert.equal((await post('/login', { login: config.ADMIN_LOGIN, password: 'bad' })).status, 401); });
test('valid login allows reading decrypted orders', async () => {
    const login = await post('/login', { login: config.ADMIN_LOGIN, password: config.ADMIN_PASSWORD });
    assert.equal(login.status, 200); const { token } = await login.json(); assert.ok(token);
    const r = await fetch(origin + '/orders', { headers: { Authorization: 'Bearer ' + token } });
    assert.equal(r.status, 200); assert.equal((await r.json())[0].name, 'Example');
});
test('manual order rejects changed price before writing', async () => {
    const r = await post('/create-manual-order', { name: 'Example', email: 'test@example.test', phone: '123456789', address: 'Test street', method: 'odbior', products: [item], expectedTotal: 0 });
    assert.equal(r.status, 409);
});
test('manual order accepts server price and returns order ID', async () => {
    const total = priceCart([item]).total;
    const r = await post('/create-manual-order', { name: 'Example', email: 'test@example.test', phone: '123456789', address: 'Test street', method: 'odbior', products: [item], expectedTotal: total });
    assert.equal(r.status, 200); assert.equal((await r.json()).total, total);
});
test('webhook rejects invalid signatures and receives raw request body', async () => {
    assert.equal((await post('/webhook', { type: 'other' })).status, 400);
    const r = await post('/webhook', { type: 'other' }, { 'Stripe-Signature': 'test-signature' }); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { received: true });
});
test('malformed JSON returns 400', async () => {
    const r = await fetch(origin + '/quote-cart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' }); assert.equal(r.status, 400);
});
test('OpenAPI lists existing endpoints and docs page is served', async () => {
    const r = await fetch(origin + '/openapi.json'); assert.equal(r.status, 200);
    const spec = await r.json(); assert.equal(Object.keys(spec.paths).length, 13); assert.ok(spec.paths['/orders'].get.security); assert.ok(spec.paths['/admin/analytics'].get.security);
    assert.equal((await fetch(origin + '/docs')).status, 200);
});

test('catalog lists all original models and rejects anonymous edits', async () => {
    const r = await fetch(origin + '/catalog'); assert.equal(r.status, 200);
    assert.equal((await r.json()).products.length, 21);
    assert.equal((await post('/admin/catalog', { id: 'iphone 11', basePrice: 999, active: true })).status, 401);
});
test('admin price and availability changes affect authoritative quotes', async () => {
    const login = await post('/login', { login: config.ADMIN_LOGIN, password: config.ADMIN_PASSWORD });
    const { token } = await login.json(); const headers = { Authorization: 'Bearer ' + token };
    const id = item.name.toLowerCase(); const original = priceCart([item]).total;
    try {
        assert.equal((await post('/admin/catalog', { id, basePrice: product.basePrice + 100, active: true }, headers)).status, 200);
        const r = await post('/quote-cart', { products: [item] }); assert.equal((await r.json()).total, original + 100);
        assert.equal((await post('/admin/catalog', { id, basePrice: product.basePrice, active: false }, headers)).status, 200);
        assert.equal((await post('/quote-cart', { products: [item] })).status, 400);
        assert.equal((await post('/admin/catalog', { id, basePrice: 0, active: true }, headers)).status, 400);
        assert.equal((await post('/admin/catalog', { id: '__proto__', basePrice: 500, active: true }, headers)).status, 400);
    } finally { overrides.clear(); }
});

test('administrator can enable a blocked variant and set its price', async () => {
    const { token } = await (await post('/login', { login: config.ADMIN_LOGIN, password: config.ADMIN_PASSWORD })).json();
    const headers = { Authorization: 'Bearer ' + token };
    const catalogRows = (await (await fetch(origin + '/catalog')).json()).products;
    const p = catalogRows.find(p => p.id === 'iphone 11');
    const changed = structuredClone(p.variants);
    changed.memory.find(v => v.label === '256 GB').enabled = true;
    changed.memory.find(v => v.label === '256 GB').adjustment = 123;
    try {
        assert.equal((await post('/admin/catalog', { id:p.id, basePrice:p.basePrice, active:true, variants:changed },headers)).status,200);
        const quote=await post('/quote-cart',{products:[{...item,memory:'256 GB'}]});
        assert.equal(quote.status,200); assert.equal((await quote.json()).total,p.basePrice+123+p.options.battery[item.battery]+p.options.condition[item.condition]);
        changed.color.forEach(v=>v.enabled=false);
        const saved=await post('/admin/catalog',{id:p.id,basePrice:p.basePrice,active:true,variants:changed},headers);
        assert.equal(saved.status,200); assert.equal((await saved.json()).product.active,false);
        assert.equal((await post('/quote-cart',{products:[item]})).status,400);
    } finally { overrides.clear(); }
});

test('analytics requires auth, validates period and returns only aggregate data', async()=>{
    const headers={Authorization:'Bearer '+createAuth(config).createAdminToken()};
    assert.equal((await fetch(origin+'/admin/analytics')).status,401);
    assert.equal((await fetch(origin+'/admin/analytics?days=365',{headers})).status,400);
    const r=await fetch(origin+'/admin/analytics?days=7',{headers});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
    const data=await r.json();assert.equal(data.daily.length,7);assert.equal(data.totals.orders,2);assert.equal(data.totals.orderValue,200);assert.ok(!JSON.stringify(data).includes('test@example.test'));
});
test('status endpoint records a manual change exactly once', async()=>{
    const headers={Authorization:'Bearer '+createAuth(config).createAdminToken()};
    assert.equal((await post('/status',{id:fakeOrder._id,status:'W realizacji'})).status,401);
    assert.equal((await post('/status',{id:fakeOrder._id,status:'invalid'},headers)).status,400);
    try{
        assert.equal((await post('/status',{id:fakeOrder._id,status:'W realizacji'},headers)).status,200);
        assert.equal((await post('/status',{id:fakeOrder._id,status:'W realizacji'},headers)).status,200);
        const data=await (await fetch(origin+'/orders',{headers})).json();assert.equal(data[0].statusHistory.length,1);assert.equal(data[0].statusHistory[0].from,'Nowe zgłoszenie');assert.equal(data[0].statusHistory[0].to,'W realizacji');
    }finally{fakeOrder.status='Nowe zgłoszenie';delete fakeOrder.statusHistory;}
});


test('checkout does not write an order until a verified paid session is received',async()=>{
    const initialWrites=manualWrites;
    const total=priceCart([item]).total;
    const body={name:'Example',email:'test@example.test',phone:'123456789',address:'Test street',products:[item],expectedTotal:total};
    assert.equal((await post('/create-checkout-session',{...body,email:''})).status,400);
    assert.equal(pendingRows.size,0);
    const start=await post('/create-checkout-session',body);assert.equal(start.status,200);assert.equal((await start.json()).url,checkoutSession.url);
    assert.equal(manualWrites,initialWrites);assert.equal(paidRows.size,0);assert.equal(pendingRows.size,1);
    assert.equal((await post('/confirm-checkout-session',{sessionId:checkoutSession.id,paid:true})).status,202);
    const event=()=>({type:'checkout.session.completed',data:{object:checkoutSession}});
    const signed={'Stripe-Signature':'test-signature'};
    assert.equal((await post('/webhook',event(),signed)).status,200);assert.equal(paidRows.size,0);
    checkoutSession={...checkoutSession,payment_status:'paid'};
    const results=await Promise.all([post('/webhook',event(),signed),post('/confirm-checkout-session',{sessionId:checkoutSession.id})]);
    assert.deepEqual(results.map(r=>r.status),[200,200]);assert.equal(paidRows.size,1);assert.equal(pendingRows.size,0);assert.equal(manualWrites,initialWrites);
    assert.equal(paidRows.get(pendingId).status,'Opłacone');
});
