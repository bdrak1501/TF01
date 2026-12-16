'use strict';

const mongoose = require('mongoose');
const { confirmCheckoutPayment } = require('../../payment');
function createWebhookController({ Order, stripe, config, decrypt, sendEmail }) {
    const { STRIPE_WEBHOOK_SECRET } = config;
    async function webhook(req, res) {
        let event;
        try {
            event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET);
        } catch (error) {
            return res.status(400).json({ error: 'Nieprawidłowy podpis webhooka Stripe.' });
        }

        try {
            if (event.type === 'checkout.session.completed') {
                const session = event.data.object;
                if (session.payment_status !== 'paid') return res.json({ received: true, ignored: 'payment_not_paid' });
                const orderId = session.metadata && session.metadata.order_id;
                if (!orderId || !mongoose.isValidObjectId(orderId)) return res.status(400).json({ error: 'Brak prawidłowego identyfikatora zamówienia.' });

                const result = await confirmCheckoutPayment(Order, orderId, session);
                if (result.kind === 'missing') return res.status(404).json({ error: 'Nie znaleziono zamówienia.' });
                if (result.kind === 'mismatch') return res.status(409).json({ error: 'Dane płatności nie odpowiadają zamówieniu.' });
                if (result.kind === 'retry') return res.status(503).json({ error: 'Zamówienie zostało zmienione. Ponów zdarzenie.' });
                if (result.kind === 'duplicate') return res.json({ received: true });
                const order = result.order;

                {
                    const clientEmail = session.customer_details?.email || decrypt(order.email);
                    const clientName = decrypt(order.name) || 'Kliencie';
                    if (clientEmail) {
                        await sendEmail(clientEmail, 'Otrzymaliśmy Twoje zamówienie – TeleFix Gliwice',
                            `Cześć ${clientName}!\n\nDziękujemy za zakupy. Twoje zamówienie zostało opłacone i trafiło do realizacji.\n\nKwota: ${(session.amount_total || 0) / 100} zł.\nPozdrawiamy, TeleFix.`);
                    }
                }
            }
            return res.json({ received: true });
        } catch (error) {
            console.error('Błąd obsługi webhooka Stripe:', error.message);
            return res.status(500).json({ error: 'Nie udało się przetworzyć zdarzenia płatności.' });
        }
    }
    return webhook;
}
module.exports = { createWebhookController };
