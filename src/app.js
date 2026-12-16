'use strict';

const express = require('express');
const { installSecurity } = require('./middleware/security');
const { createRateLimiter } = require('./middleware/rate-limit');
const { errorHandler } = require('./middleware/error-handler');
const { createAuth } = require('./middleware/auth');
const { createEncryption } = require('./services/encryption');
const { createAdminController } = require('./controllers/admin');
const { createOrderController } = require('./controllers/orders');
const { createWebhookController } = require('./controllers/webhook');
const { registerAdminRoutes } = require('./routes/admin');
const { registerOrderRoutes } = require('./routes/orders');
const { createCatalogService } = require('./services/catalog');
const { registerCatalogRoutes } = require('./routes/catalog');
const { registerDocsRoutes } = require('./routes/docs');

// The app factory does not connect to MongoDB or start a listener.
function createApp({ config, Order, stripe, sendEmail, catalogService = createCatalogService() }) {
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', 1);
    installSecurity(app, config.allowedOrigins);
    const apiLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 180, message: 'Zbyt wiele żądań. Spróbuj ponownie później.' });
    const loginLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 5, message: 'Zbyt wiele prób logowania. Spróbuj ponownie za 15 minut.' });
    const orderLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 20, message: 'Zbyt wiele prób złożenia zamówienia. Spróbuj ponownie później.' });
    const authService = createAuth(config);
    const { encrypt, decrypt } = createEncryption(config);
    const dependencies = { config, Order, stripe, sendEmail, encrypt, decrypt, authService, catalogService };

    // The signed Stripe payload must remain raw, before the JSON parser and API limiter.
    app.post('/webhook', express.raw({ type: 'application/json', limit: '1mb' }), createWebhookController(dependencies));
    app.use(apiLimiter);
    app.use(express.json({ limit: '100kb', strict: true }));
    app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));
    registerDocsRoutes(app);
    registerCatalogRoutes(app, catalogService, authService.auth);
    registerAdminRoutes(app, createAdminController(dependencies), authService.auth, loginLimiter);
    registerOrderRoutes(app, createOrderController(dependencies), orderLimiter);
    app.use(errorHandler);
    return app;
}
module.exports = { createApp };
