'use strict';
const mongoose = require('mongoose');
const variantSchema = new mongoose.Schema({
    label: { type: String, required: true },
    adjustment: { type: Number, required: true, min: -100000, max: 100000 },
    enabled: { type: Boolean, required: true }
}, { _id: false });
const schema = new mongoose.Schema({
    _id: { type: String, required: true },
    basePrice: { type: Number, required: true, min: 1, max: 100000 },
    active: { type: Boolean, required: true },
    variants: {
        color: { type: [variantSchema], default: undefined },
        memory: { type: [variantSchema], default: undefined },
        battery: { type: [variantSchema], default: undefined },
        condition: { type: [variantSchema], default: undefined }
    }
}, { timestamps: true, versionKey: false });
module.exports = mongoose.model('CatalogOverride', schema);
