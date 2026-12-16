'use strict';
const { createCheckoutPayment } = require('../services/checkout-payment');
function createWebhookController(dependencies) {
    const { stripe, config } = dependencies;
    const payment = createCheckoutPayment(dependencies);
    return async function webhook(req, res) {
        let event;
        try { event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], config.STRIPE_WEBHOOK_SECRET); }
        catch { return res.status(400).json({ error: 'Nieprawidłowy podpis webhooka Stripe.' }); }
        try {
            const session = event.data?.object;
            if (event.type === 'checkout.session.expired') await payment.expire(session);
            if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
                if (session?.payment_status !== 'paid') return res.json({ received: true, ignored: 'payment_not_paid' });
                const result = await payment.confirm(session);
                if (result.kind === 'missing' || result.kind === 'retry') return res.status(503).json({ error: 'Nie udało się jeszcze zapisać zamówienia. Ponów zdarzenie.' });
                if (result.kind === 'mismatch') return res.status(409).json({ error: 'Dane płatności nie odpowiadają zamówieniu.' });
            }
            return res.json({ received: true });
        } catch { console.error('Błąd obsługi webhooka Stripe.'); return res.status(500).json({ error: 'Nie udało się przetworzyć płatności.' }); }
    };
}
module.exports = { createWebhookController };
