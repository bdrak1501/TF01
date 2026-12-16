'use strict';
const mongoose = require('mongoose');
// Only encrypted contact fields and server-calculated products are stored here.
// This collection is NOT the orders collection. No card details are stored.
const schema = new mongoose.Schema({
    order: { type: mongoose.Schema.Types.Mixed, required: true },
    sessionId: { type: String }
}, { timestamps: true });
module.exports = mongoose.model('PendingCheckout', schema);
