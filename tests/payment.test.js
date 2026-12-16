'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { confirmCheckoutPayment } = require('../payment');
const session = { id: 'cs_test_fixture', currency: 'pln', payment_status: 'paid', amount_total: 49900, client_reference_id: 'order1' };
function fixture(overrides = {}) {
    let row = { _id: 'order1', method: 'inpost', total: 499, status: 'Oczekuje na płatność', ...overrides };
    return {
        async findById() { return row && { ...row }; },
        async findOneAndUpdate(filter, update) {
            if (row.stripe_id || row.status !== filter.status || row.total !== filter.total) return null;
            row = { ...row, ...update.$set }; return { ...row };
        },
        state() { return { ...row }; }
    };
}
test('marks a paid order once even on concurrent webhook deliveries', async () => {
    const model = fixture();
    const results = await Promise.all([confirmCheckoutPayment(model, 'order1', session), confirmCheckoutPayment(model, 'order1', session)]);
    assert.deepEqual(results.map(r => r.kind).sort(), ['applied', 'duplicate']);
    assert.equal(model.state().status, 'Opłacone');
});
test('retry after shipping does not roll back fulfilment', async () => {
    const model = fixture({ stripe_id: session.id, status: 'Wysłane' });
    assert.equal((await confirmCheckoutPayment(model, 'order1', session)).kind, 'duplicate');
    assert.equal(model.state().status, 'Wysłane');
});
test('rejects wrong amount, currency, reference and non-shop order', async () => {
    for (const bad of [{amount_total: 1},{currency:'usd'},{client_reference_id:'other'},{payment_status:'unpaid'}]) {
        const model = fixture();
        assert.equal((await confirmCheckoutPayment(model, 'order1', {...session,...bad})).kind, 'mismatch');
        assert.equal(model.state().stripe_id, undefined);
    }
    assert.equal((await confirmCheckoutPayment(fixture({method:'odbior'}), 'order1', session)).kind, 'mismatch');
});
test('a different checkout session cannot replace a recorded payment', async () => {
    const model = fixture({ stripe_id: 'cs_test_other' });
    assert.equal((await confirmCheckoutPayment(model,'order1',session)).kind,'mismatch');
});
test('late payment preserves already advanced fulfilment status', async () => {
    const model = fixture({ status: 'W realizacji' });
    assert.equal((await confirmCheckoutPayment(model,'order1',session)).kind,'applied');
    assert.equal(model.state().status,'W realizacji');
});
