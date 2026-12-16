'use strict';

const mongoose = require('mongoose');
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
module.exports = Order;
