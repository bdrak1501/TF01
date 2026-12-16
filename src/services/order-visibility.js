'use strict';
const onlineMethod = /^(inpost|stripe)$/i;
const stripeSession = /^cs_/;
// Also hides old unfinished Stripe orders without deleting them.
const visibleOrders = { $or: [ { method: { $not: onlineMethod } }, { stripe_id: stripeSession } ] };
const isUnpaidOnline = order => onlineMethod.test(order?.method || '') && !stripeSession.test(order?.stripe_id || '');
module.exports = { visibleOrders, isUnpaidOnline };
