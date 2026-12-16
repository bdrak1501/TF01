'use strict';
const defaults = require('../../catalog.json');

function minimumPrice(product, basePrice = product.basePrice) {
    return basePrice + ['memory', 'battery', 'condition'].reduce((sum, group) =>
        sum + Math.min(...Object.values(product.options[group])), 0);
}

function createCatalogService(Override) {
    async function getCatalog() {
        const overrides = Override ? await Override.find().lean() : [];
        const catalog = Object.fromEntries(Object.entries(defaults).map(([key, p]) =>
            [key, { ...p, active: true }]));
        for (const row of overrides) {
            if (!Object.hasOwn(catalog, row._id)) continue;
            const p = catalog[row._id];
            if (!Number.isSafeInteger(row.basePrice) || minimumPrice(p, row.basePrice) < 1 ||
                row.basePrice > 100000 || typeof row.active !== 'boolean') {
                throw new Error('Invalid stored catalog override');
            }
            catalog[row._id] = { ...p, basePrice: row.basePrice, active: row.active };
        }
        return catalog;
    }

    async function list() {
        const catalog = await getCatalog();
        return Object.entries(catalog).map(([id, p]) =>
            ({ id, ...p, minimumPrice: minimumPrice(p) }));
    }

    async function update(input) {
        const { id, basePrice, active } = input || {};
        if (typeof id !== 'string' || !Object.hasOwn(defaults, id) ||
            !Number.isSafeInteger(basePrice) || basePrice < 1 || basePrice > 100000 ||
            minimumPrice(defaults[id], basePrice) < 1 || typeof active !== 'boolean') {
            const error = new Error('Nieprawidłowy model, cena lub dostępność.');
            error.status = 400;
            throw error;
        }
        if (!Override) throw new Error('Catalog persistence not configured');
        await Override.findOneAndUpdate({ _id: id }, { $set: { basePrice, active } },
            { upsert: true, new: true, runValidators: true });
        return { id, ...defaults[id], basePrice, active, minimumPrice: minimumPrice(defaults[id], basePrice) };
    }
    return { getCatalog, list, update };
}
module.exports = { createCatalogService, minimumPrice };
