'use strict';
const { priceCart } = require('../../pricing');
const { safeString, validEmail, validCustomer } = require('../validators/customer');
function createOrderController({ Order, PendingCheckout, stripe, encrypt, sendEmail, catalogService }) {
    async function loadCatalog() {
        try { return await catalogService.getCatalog(); }
        catch (cause) { const error = new Error('Katalog chwilowo niedostępny.'); error.status = 503; throw error; }
    }
    async function quoteCart(req, res) {
        try { return res.json(priceCart(req.body?.products, await loadCatalog())); }
        catch (error) { return res.status(error.status === 503 ? 503 : 400).json({ error: error.message }); }
    }
    async function createCheckout(req, res) {
        try {
            const body = req.body || {};
            if (!validCustomer(body)) return res.status(400).json({ error: 'Uzupełnij poprawnie dane kontaktowe.' });
            const { products, total } = priceCart(body.products, await loadCatalog());
            if (body.expectedTotal !== undefined && body.expectedTotal !== total) {
                return res.status(409).json({ error: 'Cena uległa zmianie. Odśwież koszyk i potwierdź aktualną kwotę.' });
            }
            // A payment attempt is not an order. Keep an encrypted, immutable price snapshot separately.
            const pending = await PendingCheckout.create({ order: {
                name: encrypt(safeString(body.name, 120)), email: encrypt(body.email.trim()),
                phone: encrypt(safeString(body.phone, 30)), address: encrypt(safeString(body.address, 300)),
                total, products, method: 'inpost'
            } });
            const id = String(pending._id);
            const session = await stripe.checkout.sessions.create({
                mode: 'payment', payment_method_types: ['card'], customer_email: body.email.trim(),
                client_reference_id: id,
                line_items: products.map(product => ({
                    price_data: { currency: 'pln', product_data: { name: `${product.name} – ${product.memory}, ${product.condition}, bateria ${product.battery}` }, unit_amount: product.unitPrice * 100 }, quantity: 1
                })),
                metadata: { pending_checkout_id: id },
                success_url: 'https://telefixgliwice.pl/success.html?session_id={CHECKOUT_SESSION_ID}',
                cancel_url: 'https://telefixgliwice.pl/cancel.html'
            }, { idempotencyKey: `telefix-checkout-${id}` });
            if (!session.id || !session.url) throw new Error('Missing Stripe session');
            const saved = await PendingCheckout.updateOne({ _id: pending._id }, { $set: { sessionId: session.id } });
            if (saved.matchedCount !== 1) throw new Error('Missing pending session');
            return res.json({ url: session.url, sessionId: session.id });
        } catch (error) {
            console.error('Błąd tworzenia sesji płatności.');
            return res.status(error.status === 503 ? 503 : 400).json({ error: 'Nie udało się rozpocząć płatności. Sprawdź dane i spróbuj ponownie.' });
        }
    }
    async function createManualOrder(req, res) {
        try {
            const body = req.body || {};
            if (!validCustomer(body)) return res.status(400).json({ error: 'Uzupełnij poprawnie dane kontaktowe.' });
            if (!['odbior', 'pobranie'].includes(body.method)) return res.status(400).json({ error: 'Nieprawidłowa metoda realizacji zamówienia.' });
            const { products, total } = priceCart(body.products, await loadCatalog());
            if (body.expectedTotal !== undefined && body.expectedTotal !== total) {
                return res.status(409).json({ error: 'Cena uległa zmianie. Odśwież koszyk i potwierdź aktualną kwotę.' });
            }
            const order = await Order.create({
                name: encrypt(safeString(body.name, 120)), email: encrypt(body.email.trim()),
                phone: encrypt(safeString(body.phone, 30)), address: encrypt(safeString(body.address, 300)),
                total, products, method: body.method, status: 'Nowe zgłoszenie'
            });
            await sendEmail(body.email.trim(), 'Zamówienie przyjęte - TeleFix Gliwice',
                `Cześć ${safeString(body.name, 120)}!\n\nTwoje zamówienie zostało zarejestrowane.\nWartość zamówienia: ${total} zł.`);
            return res.json({ success: true, orderId: String(order._id), total });
        } catch (error) {
            console.error('Błąd manualnego zamówienia:', error.message);
            return res.status(error.status === 503 ? 503 : 400).json({ error: error.message || 'Nie udało się zapisać zamówienia.' });
        }
    }
    async function createTradeIn(req, res) {
        try {
            const body = req.body || {};
            const contactEmail = safeString(body.email, 254);
            const isLocalPickup = safeString(body.method, 80).includes('Dojazd');
            const validSkupContact = safeString(body.name, 120).length >= 2 &&
                safeString(body.phone, 30).replace(/\D/g, '').length >= 7 &&
                safeString(body.address, 300).length >= 2 &&
                (validEmail(contactEmail) || (isLocalPickup && (/^instagram:/i.test(contactEmail) || contactEmail === 'brak-maila@telefix.pl')));
            if (!validSkupContact) return res.status(400).json({ error: 'Uzupełnij poprawnie dane kontaktowe i adres odbioru.' });
            const deviceModel = safeString(body.deviceModel, 100);
            const estimatedPrice = Number(body.estimatedPrice);
            if (!deviceModel || !Number.isFinite(estimatedPrice) || estimatedPrice < 0 || estimatedPrice > 100000) {
                return res.status(400).json({ error: 'Nieprawidłowe dane wycenianego urządzenia.' });
            }
            const method = safeString(body.method, 80) || 'Standard';
            const order = await Order.create({
                name: encrypt(safeString(body.name, 120)), email: encrypt(contactEmail),
                phone: encrypt(safeString(body.phone, 30)), address: encrypt(safeString(body.address, 300)),
                total: Math.round(estimatedPrice),
                products: [{ name: deviceModel, memory: safeString(body.storage, 30), condition: safeString(body.condition, 50),
                    price: `${Math.round(estimatedPrice)} zł`, battery: safeString(body.battery, 30), description: safeString(body.description, 4000) }],
                method: `SKUP - ${method}`, status: 'Nowe zgłoszenie'
            });
            if (validEmail(contactEmail) && contactEmail !== 'brak-maila@telefix.pl') {
                await sendEmail(contactEmail, 'Zgłoszenie skupu zostało przyjęte – TeleFix Gliwice',
                    `Cześć ${safeString(body.name, 120)}!\n\nOtrzymaliśmy zgłoszenie dotyczące urządzenia ${deviceModel}.\nSzacowana kwota: ${Math.round(estimatedPrice)} zł.\nWybrana forma odbioru: ${method}.\n\nSkontaktujemy się z Tobą w celu sfinalizowania transakcji.\n\nZespół TeleFix Gliwice`);
            }
            return res.json({ success: true, orderId: String(order._id) });
        } catch (error) {
            console.error('Błąd zapisu zgłoszenia skupu:', error.message);
            return res.status(error.status === 503 ? 503 : 400).json({ error: error.message || 'Nie udało się zapisać zgłoszenia skupu.' });
        }
    }
    return { quoteCart, createCheckout, createManualOrder, createTradeIn };
}
module.exports = { createOrderController };
