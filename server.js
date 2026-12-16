'use strict';
const mongoose = require('mongoose');
const Stripe = require('stripe');
const { loadConfig } = require('./src/config/env');
const Order = require('./src/models/order');
const PendingCheckout = require('./src/models/pending-checkout');
const CatalogOverride = require('./src/models/catalog-override');
const { createCatalogService } = require('./src/services/catalog');
const { createEmailSender } = require('./src/services/email');
const { createApp } = require('./src/app');
async function start() {
    const config = loadConfig();
    const stripe = new Stripe(config.STRIPE_SECRET_KEY);
    const app = createApp({ config, Order, PendingCheckout, stripe, sendEmail: createEmailSender(), catalogService: createCatalogService(CatalogOverride) });
    await mongoose.connect(config.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await Order.init();
    await PendingCheckout.init();
    const port = Number(process.env.PORT || 3000);
    app.listen(port, () => console.log(`TeleFix API działa na porcie ${port}.`));
}
if (require.main === module) {
    start().catch(error => { console.error('Nie udało się uruchomić API:', error.message); process.exit(1); });
}
module.exports = { start };
