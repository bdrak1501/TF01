'use strict';
const { confirmCheckoutPayment } = require('../../payment');
function createCheckoutPayment({ Order, PendingCheckout, decrypt, sendEmail }) {
    async function confirm(session) {
        const id = session?.metadata?.pending_checkout_id || session?.metadata?.order_id;
        if (typeof id !== 'string' || !/^[a-f0-9]{24}$/i.test(id) || session.client_reference_id !== id ||
            !/^cs_/.test(session.id || '') || session.payment_status !== 'paid' || session.currency !== 'pln' ||
            !Number.isSafeInteger(session.amount_total) || session.amount_total <= 0) return { kind: 'mismatch' };
        let result;
        if (session.metadata.pending_checkout_id) {
            if (!PendingCheckout) throw new Error('Pending checkout storage is unavailable');
            const pending = await PendingCheckout.findById(id).lean();
            if (pending) {
                const snapshot = pending.order;
                if (pending.sessionId !== session.id || snapshot?.method !== 'inpost' ||
                    session.amount_total !== Math.round(snapshot.total * 100)) return { kind: 'mismatch' };
                const now = new Date();
                // The same MongoDB _id is used for both records. The unique _id index
                // guarantees one order even when success and webhook run concurrently.
                let inserted = false;
                try {
                    const write = await Order.updateOne({ _id: id }, { $setOnInsert: {
                        ...snapshot, status: 'Opłacone', stripe_id: session.id,
                        createdAt: now, updatedAt: now, date: now.toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })
                    } }, { upsert: true, runValidators: true, timestamps: false, setDefaultsOnInsert: false });
                    inserted = write.upsertedCount === 1;
                } catch (error) { if (error.code !== 11000) throw error; }
                const order = await Order.findById(id);
                if (!order) return { kind: 'retry' };
                if (order.stripe_id !== session.id || order.method !== 'inpost' || Math.round(order.total * 100) !== session.amount_total) return { kind: 'mismatch' };
                result = { kind: inserted ? 'applied' : 'duplicate', order };
                // Do not fail a successfully written order because cleanup failed.
                try { await PendingCheckout.deleteOne({ _id: id, sessionId: session.id }); }
                catch { console.error('Nie udało się usunąć zakończonej sesji płatności.'); }
            } else {
                // A repeated event after pending cleanup must remain safe.
                const order = await Order.findById(id);
                result = order && order.stripe_id === session.id && order.method === 'inpost' && Math.round(order.total * 100) === session.amount_total
                    ? { kind: 'duplicate' } : { kind: 'missing' };
            }
        } else {
            // Compatibility with Checkout sessions created before the upgrade.
            result = await confirmCheckoutPayment(Order, id, session);
        }
        if (result.kind === 'applied') {
            const email = decrypt(result.order.email);
            const name = decrypt(result.order.name) || 'Kliencie';
            if (email) {
                try { await sendEmail(email, 'Otrzymaliśmy Twoje zamówienie – TeleFix Gliwice',
                    `Cześć ${name}!\n\nDziękujemy za zakupy. Twoje zamówienie zostało opłacone i trafiło do realizacji.\n\nKwota: ${session.amount_total / 100} zł.\nPozdrawiamy, TeleFix.`); }
                catch { console.error('Nie udało się wysłać potwierdzenia zamówienia.'); }
            }
        }
        return result;
    }
    async function expire(session) {
        const id = session?.metadata?.pending_checkout_id;
        if (PendingCheckout && typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id) && session.status === 'expired' && session.payment_status === 'unpaid') {
            await PendingCheckout.deleteOne({ _id: id, sessionId: session.id });
        }
    }
    return { confirm, expire };
}
module.exports = { createCheckoutPayment };
