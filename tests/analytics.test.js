'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calendarDays, buildPipeline, summarize, getAnalytics } = require('../src/services/analytics');
const now = new Date('2026-03-29T22:30:00Z'); // March 30 in Warsaw, after DST change.
const keys = calendarDays(7, now);
test('range uses Warsaw calendar dates across DST', () => {
    assert.deepEqual(keys, ['2026-03-24','2026-03-25','2026-03-26','2026-03-27','2026-03-28','2026-03-29','2026-03-30']);
    assert.throws(() => calendarDays(365, now), { status: 400 });
});
test('empty range has zero totals and a complete timeline', () => {
    const r = summarize(keys, []);
    assert.equal(r.daily.length, 7); assert.equal(r.totals.orders, 0); assert.equal(r.totals.stripeValue, 0);
});
test('order values, Stripe confirmations and trade-ins remain separate', () => {
    const row = (kind,status,stripeConfirmed,count,amount,day=keys[0])=>({_id:{kind,status,stripeConfirmed,day},count,amount});
    const r = summarize(keys, [row('sale','Opłacone',true,1,999),row('sale','Oczekuje na płatność',false,2,500),row('tradeIn','Nowe',false,1,300),row('sale','Zakończone',false,1,200),row('sale','Nowe',true,1,100,'2020-01-01')]);
    assert.deepEqual(r.totals,{orders:4,tradeIns:1,open:4,orderValue:1699,stripeValue:999,stripeOrders:1,tradeInEstimate:300});
    assert.equal(r.daily[0].orderValue,1699); assert.equal(r.daily[1].orderValue,0);
    assert.equal(r.statuses.find(x=>x.status==='Nowe zgłoszenie').count,1);
});
test('analytics uses aggregation rather than the capped order list', async()=>{
    const r = await getAnalytics({aggregate: async pipeline=>{assert.deepEqual(pipeline,buildPipeline(keys));assert.equal(pipeline[0].$project.email,undefined);return [];}},7,now);
    assert.equal(r.from,keys[0]); assert.equal(r.to,keys.at(-1));
});
test('database failures propagate instead of returning misleading zeros',async()=>{
    await assert.rejects(getAnalytics({aggregate:async()=>{throw Error('offline');}},7,now),/offline/);
});
