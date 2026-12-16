'use strict';
const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    _id: { type: String, required: true },
    basePrice: { type: Number, required: true, min: 1, max: 100000 },
    active: { type: Boolean, required: true }
}, { timestamps: true, versionKey: false });
module.exports = mongoose.model('CatalogOverride', schema);
