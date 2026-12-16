'use strict';

// A legacy stripe_id is written only after a paid webhook. Do not rewind fulfilment
// state or send another confirmation when Stripe retries an already applied event.
async function confirmCheckoutPayment(Order, id, session) {
    const order = await Order.findById(id);
    if (!order) return { kind: 'missing' };
    if (order.method !== 'inpost' || session.payment_status !== 'paid' ||
        session.currency !== 'pln' || session.client_reference_id !== String(id) ||
        typeof session.id !== 'string' || !session.id ||
        !Number.isSafeInteger(session.amount_total) ||
        session.amount_total !== Math.round(order.total * 100)) {
        return { kind: 'mismatch' };
    }
    if (order.stripe_id) {
        return { kind: order.stripe_id === session.id ? 'duplicate' : 'mismatch' };
    }
    const update = { stripe_id: session.id };
    if (order.status === 'Oczekuje na płatność') update.status = 'Opłacone';
    // Compare-and-set: concurrent deliveries cannot both claim the same order.
    const updated = await Order.findOneAndUpdate({
        _id: id,
        method: 'inpost',
        status: order.status,
        total: order.total,
        $or: [{ stripe_id: { $exists: false } }, { stripe_id: null }, { stripe_id: '' }]
    }, { $set: update }, { new: true, runValidators: true });
    if (updated) return { kind: 'applied', order: updated };
    const current = await Order.findById(id);
    if (current?.stripe_id === session.id) return { kind: 'duplicate' };
    if (current?.stripe_id) return { kind: 'mismatch' };
    return { kind: 'retry' };
}
module.exports = { confirmCheckoutPayment };
