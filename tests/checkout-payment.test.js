'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCheckoutPayment } = require('../src/services/checkout-payment');
const { createCheckoutConfirmation } = require('../src/controllers/checkout-confirmation');
const { visibleOrders, isUnpaidOnline } = require('../src/services/order-visibility');
const id='507f1f77bcf86cd799439022';
const session={id:'cs_test_fixture',client_reference_id:id,metadata:{pending_checkout_id:id},currency:'pln',amount_total:49900,payment_status:'paid'};
function fixture(){
    let pending={_id:id,sessionId:session.id,order:{method:'inpost',total:499,name:'encrypted-name',email:'encrypted-email',phone:'encrypted-phone',address:'encrypted-address',products:[]}};
    let order=null,emails=0;
    const PendingCheckout={findById:()=>({lean:async()=>pending}),deleteOne:async(q)=>{if(pending?.sessionId===q.sessionId)pending=null;}};
    const Order={updateOne:async(q,u)=>{assert.equal(q._id,id);if(order)return {upsertedCount:0};order={_id:id,...u.$setOnInsert};return {upsertedCount:1};},findById:async()=>order};
    const deps={Order,PendingCheckout,decrypt:x=>x,sendEmail:async()=>{emails++;}};
    return {deps,payment:createCheckoutPayment(deps),state:()=>({order,pending,emails})};
}
test('unpaid, altered amount, foreign session and invalid currency cannot insert an order',async()=>{
    const f=fixture();
    for(const bad of [{payment_status:'unpaid'},{amount_total:1},{id:'cs_other'},{currency:'usd'},{client_reference_id:'another'}])assert.equal((await f.payment.confirm({...session,...bad})).kind,'mismatch');
    assert.equal(f.state().order,null); assert.equal(f.state().emails,0);
});
test('one paid checkout creates exactly one order even across concurrent confirmation',async()=>{
    const f=fixture(); const r=await Promise.all([f.payment.confirm(session),f.payment.confirm(session)]);
    assert.deepEqual(r.map(x=>x.kind).sort(),['applied','duplicate']);
    assert.equal(f.state().order.status,'Opłacone');assert.equal(f.state().order.stripe_id,session.id);assert.equal(f.state().pending,null);assert.equal(f.state().emails,1);
    assert.equal((await f.payment.confirm(session)).kind,'duplicate');assert.equal(f.state().emails,1);
});
test('expired unpaid session can be cleaned without writing an order',async()=>{
    const f=fixture();await f.payment.expire({...session,status:'expired',payment_status:'unpaid'});assert.equal(f.state().pending,null);assert.equal(f.state().order,null);
});
test('return page verifies Stripe instead of trusting browser data',async()=>{
    const f=fixture();let current={...session,payment_status:'unpaid'};
    const handler=createCheckoutConfirmation({...f.deps,stripe:{checkout:{sessions:{retrieve:async value=>{assert.equal(value,session.id);return current;}}}}});
    const res={code:200,body:null,setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
    await handler({body:{sessionId:session.id,paid:true}},res);assert.equal(res.code,202);assert.equal(f.state().order,null);
    current=session;res.code=200;await handler({body:{sessionId:session.id}},res);assert.equal(res.code,200);assert.deepEqual(res.body,{status:'confirmed'});
});
test('legacy unfinished online orders excluded, manual orders remain visible',()=>{
    assert.equal(isUnpaidOnline({method:'inpost',status:'Wysłane'}),true);
    assert.equal(isUnpaidOnline({method:'Stripe',stripe_id:'cs_old'}),false);
    assert.equal(isUnpaidOnline({method:'pobranie'}),false);
    assert.equal(visibleOrders.$or[0].method.$not.test('inpost'),true);
});
