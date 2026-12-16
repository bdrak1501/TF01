'use strict';

const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Stripe = require('stripe');
const nodemailer = require('nodemailer');
const { priceCart } = require('./pricing');
const { confirmCheckoutPayment } = require('./payment');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

function requiredEnv(name, validator = value => Boolean(value)) {
    const value = process.env[name];
    if (!validator(value || '')) throw new Error(`Brak lub nieprawidłowa zmienna środowiskowa: ${name}`);
    return value;
}

const MONGODB_URI = requiredEnv('MONGODB_URI');
const STRIPE_SECRET_KEY = requiredEnv('STRIPE_SECRET_KEY', value => /^sk_(test|live)_/.test(value));
const STRIPE_WEBHOOK_SECRET = requiredEnv('STRIPE_WEBHOOK_SECRET', value => /^whsec_/.test(value));
const ADMIN_LOGIN = requiredEnv('ADMIN_LOGIN');
const ADMIN_PASSWORD = requiredEnv('ADMIN_PASSWORD', value => value.length >= 12);
const ADMIN_SESSION_SECRET = requiredEnv('ADMIN_SESSION_SECRET', value => Buffer.byteLength(value) >= 32);
const ENCRYPT_KEY_HEX = requiredEnv('ENCRYPT_KEY', value => /^[a-f0-9]{64}$/i.test(value));
const ENCRYPT_KEY = Buffer.from(ENCRYPT_KEY_HEX, 'hex');
const legacyKeyValue = process.env.LEGACY_ENCRYPT_KEY || '';
if (legacyKeyValue && !/^[a-f0-9]{64}$/i.test(legacyKeyValue)) {
    throw new Error('LEGACY_ENCRYPT_KEY musi mieć dokładnie 64 znaki HEX.');
}
const LEGACY_ENCRYPT_KEY = legacyKeyValue ? Buffer.from(legacyKeyValue, 'hex') : ENCRYPT_KEY;

const stripe = new Stripe(STRIPE_SECRET_KEY);
const allowedOrigins = (process.env.FRONTEND_ORIGINS || 'https://telefixgliwice.pl,https://www.telefixgliwice.pl')
    .split(',').map(origin => origin.trim()).filter(Boolean);

const corsOptions = {
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('Origin niedozwolony przez CORS'));
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    optionsSuccessStatus: 204
};
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
});

function createRateLimiter({ windowMs, max, message }) {
    const buckets = new Map();
    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip || req.socket.remoteAddress || 'unknown';
        let bucket = buckets.get(key);
        if (!bucket || now >= bucket.resetAt) bucket = { count: 0, resetAt: now + windowMs };
        bucket.count += 1;
        buckets.set(key, bucket);
        if (buckets.size > 5000) {
            for (const [ip, entry] of buckets) {
                if (now >= entry.resetAt) buckets.delete(ip);
            }
            // Keep the in-process limiter bounded even during a burst of unique source IPs.
            while (buckets.size > 10000) buckets.delete(buckets.keys().next().value);
        }
        res.setHeader('RateLimit-Limit', String(max));
        res.setHeader('RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
        if (bucket.count > max) {
            res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
            return res.status(429).json({ error: message });
        }
        next();
    };
}

const apiLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 180, message: 'Zbyt wiele żądań. Spróbuj ponownie później.' });
const loginLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 5, message: 'Zbyt wiele prób logowania. Spróbuj ponownie za 15 minut.' });
const orderLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 20, message: 'Zbyt wiele prób złożenia zamówienia. Spróbuj ponownie później.' });
// Stripe wymaga surowego body do weryfikacji podpisu. Ta trasa musi być przed express.json().
app.post('/webhook', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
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
});

app.use(apiLimiter);
app.use(express.json({ limit: '100kb', strict: true }));

app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));

const orderSchema = new mongoose.Schema({
    email: { type: String, required: true },
    name: { type: String, required: true },
    phone: { type: String, required: true },
    address: { type: String, default: '' },
    total: { type: Number, required: true, min: 0 },
    products: { type: [mongoose.Schema.Types.Mixed], default: [] },
    method: { type: String, required: true },
    status: { type: String, default: 'Nowe zgłoszenie' },
    stripe_id: { type: String },
    date: { type: String, default: () => new Date().toLocaleString('pl-PL') }
}, { timestamps: true });
const Order = mongoose.model('Order', orderSchema);

function encrypt(value) {
    if (value === undefined || value === null || value === '') return '';
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPT_KEY, iv);
    const encrypted = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
    return `v2:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}

function decrypt(value) {
    if (!value) return '';
    try {
        if (value.startsWith('v2:')) {
            const [, ivHex, tagHex, contentHex] = value.split(':');
            const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPT_KEY, Buffer.from(ivHex, 'hex'));
            decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
            return Buffer.concat([decipher.update(Buffer.from(contentHex, 'hex')), decipher.final()]).toString('utf8');
        }
        // Odczyt starszych rekordów AES-256-CTR. Nowe dane są już zapisywane wyłącznie jako AES-GCM.
        const [ivHex, contentHex] = value.split(':');
        if (!ivHex || !contentHex) return value;
        const decipher = crypto.createDecipheriv('aes-256-ctr', LEGACY_ENCRYPT_KEY, Buffer.from(ivHex, 'hex'));
        return Buffer.concat([decipher.update(Buffer.from(contentHex, 'hex')), decipher.final()]).toString('utf8');
    } catch {
        return '[nie można odszyfrować danych]';
    }
}

const transporter = process.env.EMAIL_USER && process.env.EMAIL_PASS
    ? nodemailer.createTransport({
        host: process.env.EMAIL_HOST || 'smtp.gmail.com',
        port: Number(process.env.EMAIL_PORT || 465),
        secure: Number(process.env.EMAIL_PORT || 465) === 465,
        auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
        tls: { rejectUnauthorized: true }
    })
    : null;

async function sendEmail(to, subject, text) {
    if (!transporter || !to) return false;
    try {
        await transporter.sendMail({ from: `"TeleFix Gliwice" <${process.env.EMAIL_USER}>`, to, subject, text });
        return true;
    } catch (error) {
        console.error('Błąd wysyłki e-mail:', error.message);
        return false;
    }
}

function safeString(value, maxLength = 200) {
    return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}
function validEmail(value) {
    return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function validCustomer(data) {
    return data && safeString(data.name, 120).length >= 2 && validEmail(data.email) &&
        safeString(data.phone, 30).replace(/\D/g, '').length >= 7 && safeString(data.address, 300).length >= 2;
}
function constantTimeEqual(a, b) {
    const left = Buffer.from(String(a));
    const right = Buffer.from(String(b));
    return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function createAdminToken() {
    const payload = Buffer.from(JSON.stringify({ sub: 'admin', exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60 })).toString('base64url');
    const signature = crypto.createHmac('sha256', ADMIN_SESSION_SECRET).update(payload).digest('base64url');
    return `${payload}.${signature}`;
}
function verifyAdminToken(token) {
    if (typeof token !== 'string') return false;
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const expected = crypto.createHmac('sha256', ADMIN_SESSION_SECRET).update(parts[0]).digest();
    let supplied;
    try { supplied = Buffer.from(parts[1], 'base64url'); } catch { return false; }
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return false;
    try {
        const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
        return payload.sub === 'admin' && Number.isInteger(payload.exp) && payload.exp > Math.floor(Date.now() / 1000);
    } catch { return false; }
}
function auth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!verifyAdminToken(token)) return res.status(401).json({ error: 'Sesja wygasła lub brak dostępu.' });
    next();
}

app.post('/login', loginLimiter, (req, res) => {
    const login = safeString(req.body?.login, 120);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!constantTimeEqual(login, ADMIN_LOGIN) || !constantTimeEqual(password, ADMIN_PASSWORD)) {
        return res.status(401).json({ success: false, error: 'Nieprawidłowy login lub hasło.' });
    }
    return res.json({ success: true, token: createAdminToken(), expiresIn: 8 * 60 * 60 });
});

app.get('/orders', auth, async (req, res) => {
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
});

const allowedStatuses = new Set(['Nowe zgłoszenie', 'W kontakcie', 'Urządzenie odebrane', 'Opłacone', 'W realizacji', 'Wysłane', 'Zakończone']);
app.post('/status', auth, async (req, res) => {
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
});

// Browser may request an authoritative price before the customer approves payment.
app.post('/quote-cart', (req, res) => {
    try {
        return res.json(priceCart(req.body?.products));
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
});

app.post('/create-checkout-session', orderLimiter, async (req, res) => {
    try {
        const body = req.body || {};
        if (!validCustomer(body)) return res.status(400).json({ error: 'Uzupełnij poprawnie dane kontaktowe.' });
        const { products, total } = priceCart(body.products);
        if (body.expectedTotal !== undefined && body.expectedTotal !== total) {
            return res.status(409).json({ error: 'Cena uległa zmianie. Odśwież koszyk i potwierdź aktualną kwotę.' });
        }
        const order = await Order.create({
            name: encrypt(safeString(body.name, 120)), email: encrypt(body.email.trim()),
            phone: encrypt(safeString(body.phone, 30)), address: encrypt(safeString(body.address, 300)),
            total, products, method: 'inpost', status: 'Oczekuje na płatność'
        });
        try {
            const session = await stripe.checkout.sessions.create({
                mode: 'payment',
                payment_method_types: ['card'],
                customer_email: body.email.trim(),
                client_reference_id: String(order._id),
                line_items: products.map(product => ({
                    price_data: { currency: 'pln', product_data: { name: `${product.name} – ${product.memory}, ${product.condition}, bateria ${product.battery}` }, unit_amount: product.unitPrice * 100 },
                    quantity: 1
                })),
                metadata: { order_id: String(order._id) },
                success_url: 'https://telefixgliwice.pl/success.html',
                cancel_url: 'https://telefixgliwice.pl/cancel.html'
            }, { idempotencyKey: `telefix-checkout-${order._id}` });
            return res.json({ url: session.url });
        } catch (stripeError) {
            await Order.findByIdAndDelete(order._id);
            throw stripeError;
        }
    } catch (error) {
        console.error('Błąd tworzenia sesji płatności:', error.message);
        return res.status(400).json({ error: error.message || 'Nie udało się rozpocząć płatności.' });
    }
});

app.post('/create-manual-order', orderLimiter, async (req, res) => {
    try {
        const body = req.body || {};
        if (!validCustomer(body)) return res.status(400).json({ error: 'Uzupełnij poprawnie dane kontaktowe.' });
        if (!['odbior', 'pobranie'].includes(body.method)) return res.status(400).json({ error: 'Nieprawidłowa metoda realizacji zamówienia.' });
        const { products, total } = priceCart(body.products);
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
        return res.status(400).json({ error: error.message || 'Nie udało się zapisać zamówienia.' });
    }
});

app.post('/create-skup-order', orderLimiter, async (req, res) => {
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
        return res.status(400).json({ error: error.message || 'Nie udało się zapisać zgłoszenia skupu.' });
    }
});

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof SyntaxError && 'body' in error) return res.status(400).json({ error: 'Nieprawidłowy format JSON.' });
    if (error.message === 'Origin niedozwolony przez CORS') return res.status(403).json({ error: 'Niedozwolone źródło żądania.' });
    console.error('Nieobsłużony błąd API:', error.message);
    return res.status(500).json({ error: 'Wystąpił nieoczekiwany błąd serwera.' });
});

async function start() {
    await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await Order.init();
    const port = Number(process.env.PORT || 3000);
    app.listen(port, () => console.log(`TeleFix API działa na porcie ${port}.`));
}

start().catch(error => {
    console.error('Nie udało się uruchomić API:', error.message);
    process.exit(1);
});
