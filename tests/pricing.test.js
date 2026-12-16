'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../catalog.json');
const { priceCart } = require('../pricing');

test('calculates a product price from catalog, ignoring client price and total', () => {
    const result = priceCart([{
        name: 'iPhone 11',
        memory: '128 GB',
        battery: '90% - 100%',
        condition: 'Bardzo dobry',
        price: '1 zł',
        total: 1,
        image: '/fake-image.webp'
    }]);

    assert.equal(result.total, 499);
    assert.equal(result.products[0].price, '499 zł');
    assert.equal(result.products[0].image, 'iphone11.webp');
});

test('accepts all models that have enabled variants in the supplied product pages', () => {
    assert.equal(Object.keys(catalog).length, 15);
    for (const product of Object.values(catalog)) {
        const memory = Object.keys(product.options.memory)[0];
        const battery = Object.keys(product.options.battery)[0];
        const condition = Object.keys(product.options.condition)[0];
        const result = priceCart([{ name: product.name, memory, battery, condition }]);
        assert.equal(result.products[0].name, product.name);
        assert.ok(result.total > 0);
        assert.equal(result.products[0].image, product.image);
    }
});

test('rejects variants that are unavailable in the catalog', () => {
    assert.throws(() => priceCart([{
        name: 'iPhone 11',
        memory: '256 GB',
        battery: '90% - 100%',
        condition: 'Dobry'
    }]), /Nieprawidłowy lub niedostępny wariant/);
});

test('rejects models unavailable in the product pages', () => {
    assert.throws(() => priceCart([{
        name: 'iPhone 14',
        memory: '128 GB',
        battery: '90% - 100%',
        condition: 'Dobry'
    }]), /nie jest dostępny w katalogu/);
});

test('rejects malformed, empty and oversized carts', () => {
    assert.throws(() => priceCart([]), /Koszyk musi zawierać/);
    assert.throws(() => priceCart([null]), /Nieprawidłowa pozycja/);
    assert.throws(() => priceCart(Array(21).fill({
        name: 'iPhone 11',
        memory: '64 GB',
        battery: '90% - 100%',
        condition: 'Dobry'
    })), /Koszyk musi zawierać/);
});

 test('rejects inherited properties as product names', () => {
    for (const name of ['constructor', '__proto__']) {
        assert.throws(() => priceCart([{ name }]), /nie jest dostępny/);
    }
});
