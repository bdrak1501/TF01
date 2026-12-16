'use strict';

const { isUnpaidOnline } = require('./order-visibility');

// Compare-and-set prevents two administrator requests from overwriting each other silently.
async function updateManualStatus(Order, id, status, now = new Date()) {
    const order = await Order.findById(id);
    if (!order) return { kind: 'missing' };
    if (isUnpaidOnline(order)) return { kind: 'unpaid' };
    if (order.status === status) return { kind: 'unchanged' };
    const previous = order.status;
    const set = { status };
    if (['odbior', 'pobranie'].includes(order.method) && status === 'Opłacone' && !order.manualPaidAt) set.manualPaidAt = now;
    const updated = await Order.findOneAndUpdate(
        { _id: id, status: previous === undefined ? { $exists: false } : previous },
        { $set: set, $push: { statusHistory: { $each: [{ from: previous ?? null, to: status, at: now }], $slice: -100 } } },
        { new: true, runValidators: true }
    );
    return updated ? { kind: 'updated', order: updated } : { kind: 'conflict' };
}
module.exports = { updateManualStatus };
