'use strict';

function registerAdminRoutes(app, controller, auth, loginLimiter) {
    app.post('/login', loginLimiter, controller.login);
    app.get('/orders', auth, controller.listOrders);
    app.get('/admin/analytics', auth, controller.analytics);
    app.post('/status', auth, controller.updateStatus);
}
module.exports = { registerAdminRoutes };
