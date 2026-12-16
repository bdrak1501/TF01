'use strict';

function registerOrderRoutes(app, controller, orderLimiter) {
    app.post('/quote-cart', controller.quoteCart);
    app.post('/create-checkout-session', orderLimiter, controller.createCheckout);
    app.post('/create-manual-order', orderLimiter, controller.createManualOrder);
    app.post('/create-skup-order', orderLimiter, controller.createTradeIn);
}
module.exports = { registerOrderRoutes };
