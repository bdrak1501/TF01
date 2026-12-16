'use strict';

const mongoose = require('mongoose');
const { safeString } = require('../validators/customer');
function createAdminController({ Order, config, authService, decrypt, sendEmail }) {
    const { ADMIN_LOGIN, ADMIN_PASSWORD } = config;
    const { constantTimeEqual, createAdminToken } = authService;
    function login(req, res) {
        const login = safeString(req.body?.login, 120);
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        if (!constantTimeEqual(login, ADMIN_LOGIN) || !constantTimeEqual(password, ADMIN_PASSWORD)) {
            return res.status(401).json({ success: false, error: 'Nieprawidłowy login lub hasło.' });
        }
        return res.json({ success: true, token: createAdminToken(), expiresIn: 8 * 60 * 60 });
    }
    async function listOrders(req, res) {
        try {
            const orders = await Order.find().sort({ _id: -1 }).limit(500).lean();
            return res.json(orders.map(order => ({
                ...order,
                id: order._id,
                email: decrypt(order.email), name: decrypt(order.name),
                phone: decrypt(order.phone), address: decrypt(order.address)
            })));
        } catch (error) {
            console.error('Błąd pobierania zamówień:', error.message);
            return res.status(500).json({ error: 'Nie udało się pobrać zamówień.' });
        }
    }
    const allowedStatuses = new Set(['Nowe zgłoszenie', 'W kontakcie', 'Urządzenie odebrane', 'Opłacone', 'W realizacji', 'Wysłane', 'Zakończone']);
    async function updateStatus(req, res) {
        try {
            const id = safeString(req.body?.id, 40);
            const status = safeString(req.body?.status, 40);
            if (!mongoose.isValidObjectId(id) || !allowedStatuses.has(status)) return res.status(400).json({ error: 'Nieprawidłowe ID lub status zamówienia.' });
            const order = await Order.findById(id);
            if (!order) return res.status(404).json({ error: 'Nie znaleziono zamówienia.' });
            order.status = status;
            await order.save();
            const clientEmail = decrypt(order.email);
            if (clientEmail && ['Wysłane', 'Zakończone'].includes(status)) {
                const subject = status === 'Wysłane' ? 'Twoja paczka z TeleFix jest już w drodze!' : 'Zamówienie zrealizowane – dziękujemy!';
                const message = status === 'Wysłane'
                    ? `Dobra wiadomość! Twoje zamówienie #${id} zostało wysłane.`
                    : `Twoje zamówienie #${id} zostało zakończone. Zapraszamy ponownie!`;
                await sendEmail(clientEmail, subject, message);
            }
            return res.json({ success: true });
        } catch (error) {
            console.error('Błąd aktualizacji statusu:', error.message);
            return res.status(500).json({ error: 'Nie udało się zaktualizować statusu.' });
        }
    }
    return { login, listOrders, updateStatus };
}
module.exports = { createAdminController };
