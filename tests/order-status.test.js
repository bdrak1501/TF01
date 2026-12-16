'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { updateManualStatus } = require('../src/services/order-status');
test('manual status update atomically records old and new values',async()=>{
    const at=new Date('2026-01-01T00:00:00Z');
    const Order={findById:async()=>({status:'Opłacone'}),findOneAndUpdate:async(filter,update,opts)=>{
        assert.deepEqual(filter,{_id:'id',status:'Opłacone'});
        assert.deepEqual(update.$set,{status:'Wysłane'});
        assert.deepEqual(update.$push.statusHistory,{$each:[{from:'Opłacone',to:'Wysłane',at}],$slice:-100});
        assert.equal(opts.runValidators,true); return {status:'Wysłane'};
    }};
    assert.equal((await updateManualStatus(Order,'id','Wysłane',at)).kind,'updated');
});
test('same status performs no update or duplicate notification',async()=>{
    const Order={findById:async()=>({status:'Wysłane'}),findOneAndUpdate:async()=>{throw Error('must not write');}};
    assert.equal((await updateManualStatus(Order,'id','Wysłane')).kind,'unchanged');
});
test('missing order and concurrent change are differentiated',async()=>{
    assert.equal((await updateManualStatus({findById:async()=>null},'id','Wysłane')).kind,'missing');
    assert.equal((await updateManualStatus({findById:async()=>({status:'Opłacone'}),findOneAndUpdate:async()=>null},'id','Wysłane')).kind,'conflict');
});
test('unfinished online order cannot be manually marked as paid', async()=>{
    const Order={findById:async()=>({method:'inpost',status:'Oczekuje na płatność'}),findOneAndUpdate:async()=>{throw Error('must not write');}};
    assert.equal((await updateManualStatus(Order,'id','Opłacone')).kind,'unpaid');
});
test('manual payment confirmation is persisted separately from fulfillment status',async()=>{
    const now=new Date('2026-01-01T00:00:00Z');
    const Order={findById:async()=>({method:'pobranie',status:'Nowe zgłoszenie'}),findOneAndUpdate:async(f,u)=>{assert.deepEqual(u.$set,{status:'Opłacone',manualPaidAt:now});return u.$set;}};
    assert.equal((await updateManualStatus(Order,'id','Opłacone',now)).kind,'updated');
});
