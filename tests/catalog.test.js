'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const defaults = require('../catalog.json');
const { createCatalogService, minimumPrice } = require('../src/services/catalog');
const { priceCart } = require('../pricing');
test('empty override collection preserves all original prices', async () => {
    const service = createCatalogService({ find: () => ({ lean: async () => [] }) });
    const rows = await service.list();
    assert.equal(rows.length, 15);
    for (const row of rows) { assert.equal(row.basePrice, defaults[row.id].basePrice); assert.equal(row.active, true); assert.equal(row.minimumPrice, minimumPrice(defaults[row.id])); }
});
test('negative variant adjustments cannot result in non-positive price', async () => {
    const service = createCatalogService({});
    await assert.rejects(service.update({ id: 'iphone 13 pro max', basePrice: 100, active: true }), { status: 400 });
});
test('catalog storage failures fail closed', async () => {
    const service = createCatalogService({ find: () => ({ lean: async () => { throw Error('database offline'); } }) });
    await assert.rejects(service.getCatalog(), /database offline/);
});
test('disabled product cannot be purchased even with valid variants', async () => {
    const catalog = await createCatalogService({ find: () => ({ lean: async () => [{ _id: 'iphone 11', basePrice: 349, active: false }] }) }).getCatalog();
    assert.throws(() => priceCart([{ name: 'iPhone 11', memory: '64 GB', battery: '90% - 100%', condition: 'Dobry' }], catalog), /nie jest dostępny/);
});
