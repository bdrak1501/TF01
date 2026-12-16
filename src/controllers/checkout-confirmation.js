'use strict';
const { createCheckoutPayment } = require('../services/checkout-payment');
function createCheckoutConfirmation(dependencies) {
    const payment = createCheckoutPayment(dependencies);
    return async function confirmCheckout(req, res) {
        res.setHeader('Cache-Control', 'no-store');
        const sessionId = req.body?.sessionId;
        if (typeof sessionId !== 'string' || !/^cs_[A-Za-z0-9_]{5,250}$/.test(sessionId)) return res.status(400).json({ error: 'Nieprawidłowa sesja płatności.' });
        try {
            // A URL parameter is not proof of payment. Retrieve the actual Stripe session.
            const session = await dependencies.stripe.checkout.sessions.retrieve(sessionId);
            if (session.id !== sessionId || !session.metadata?.pending_checkout_id && !session.metadata?.order_id) return res.status(404).json({ error: 'Nie znaleziono płatności.' });
            if (session.payment_status !== 'paid') return res.status(202).json({ status: 'pending' });
            const result = await payment.confirm(session);
            if (['applied', 'duplicate'].includes(result.kind)) return res.json({ status: 'confirmed' });
            if (result.kind === 'mismatch') return res.status(409).json({ error: 'Nie udało się dopasować płatności do zamówienia.' });
            return res.status(202).json({ status: 'pending' });
        } catch (error) {
            if (error?.code === 'resource_missing') return res.status(404).json({ error: 'Nie znaleziono płatności.' });
            return res.status(503).json({ error: 'Potwierdzenie płatności chwilowo niedostępne.' });
        }
    };
}
module.exports = { createCheckoutConfirmation };
