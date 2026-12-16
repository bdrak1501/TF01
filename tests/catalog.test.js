'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const defaults = require('../catalog-variants.json');
const legacy = require('../catalog.json');
const { createCatalogService, effectiveProduct } = require('../src/services/catalog');
const { priceCart } = require('../pricing');
const empty = { find: () => ({ lean: async () => [] }) };
test('21 models preserve 15 original purchasable models and enabled prices', async () => {
    const rows = await createCatalogService(empty).list();
    assert.equal(rows.length,21); assert.equal(rows.filter(p=>p.active).length,15);
    for(const p of rows.filter(p=>p.active)) { assert.equal(p.basePrice,legacy[p.id].basePrice);
        for(const group of ['memory','battery','condition']) assert.deepEqual(p.options[group],legacy[p.id].options[group]);
    }
});
test('negative variant adjustments cannot result in non-positive price', async () => {
    const p=defaults['iphone 13 pro max'];
    assert.throws(()=>effectiveProduct(p,100,true,p.variants),{status:400});
});
test('catalog storage failures fail closed', async () => {
    const service = createCatalogService({ find: () => ({ lean: async () => { throw Error('database offline'); } }) });
    await assert.rejects(service.getCatalog(), /database offline/);
});
test('disabled product or color cannot be purchased', async () => {
    const catalog = await createCatalogService(empty).getCatalog();
    const item={name:'iPhone 11',memory:'64 GB',battery:'90% - 100%',condition:'Dobry',color:'Kolor 3 (WhiteTitanium.webp)'};
    assert.throws(()=>priceCart([item],catalog),/kolor/);
    catalog['iphone 11'].active=false;
    assert.throws(()=>priceCart([item],catalog),/nie jest dostępny/);
});
test('unknown or changed variant labels are rejected',()=>{
    const p=defaults['iphone 11']; const v=structuredClone(p.variants);v.memory[0].label='invalid';
    assert.throws(()=>effectiveProduct(p,p.basePrice,true,v),{status:400});
});
test('color adjustment contributes to checkout total',async()=>{
    const catalog=await createCatalogService(empty).getCatalog();const p=defaults['iphone 11'];const v=structuredClone(p.variants);v.color[0].adjustment=20;
    catalog['iphone 11']=effectiveProduct(p,p.basePrice,true,v);
    assert.equal(priceCart([{name:'iPhone 11',memory:'64 GB',battery:'90% - 100%',condition:'Dobry',color:'Desert Titanium'}],catalog).total,469);
});
