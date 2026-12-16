'use strict';

const defaultCatalog = require('./catalog.json');

function safeString(value, maxLength = 200) {
    return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

/**
 * Prices are calculated from the authoritative server catalog.
 * Client-provided price, total and image values are never trusted.
 */
function priceCart(input, catalog = defaultCatalog) {
    if (!Array.isArray(input) || input.length < 1 || input.length > 20) {
        throw new Error('Koszyk musi zawierać od 1 do 20 produktów.');
    }

    const products = input.map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new Error('Nieprawidłowa pozycja w koszyku.');
        }

        const name = safeString(item.name, 80);
        const key = name.toLowerCase();
        const product = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
        if (!product || product.active === false) {
            throw new Error(`Produkt „${name || 'nieznany'}” nie jest dostępny w katalogu.`);
        }

        const memory = safeString(item.memory, 30);
        const battery = safeString(item.battery, 30);
        const condition = safeString(item.condition, 40);
        let color = safeString(item.color, 50);
        const variants = [
            ['memory', memory, 'pamięć'],
            ['battery', battery, 'kondycja baterii'],
            ['condition', condition, 'stan']
        ];

        if (product.options.color) {
            // Old carts did not store color. Only infer it when exactly one option exists.
            const available = Object.keys(product.options.color);
            if (!color && available.length === 1) color = available[0];
            variants.push(['color', color, 'kolor']);
        }
        let price = product.basePrice;
        for (const [key, selected, label] of variants) {
            const options = product.options && product.options[key];
            if (!selected || !options || !Object.prototype.hasOwnProperty.call(options, selected)) {
                throw new Error(`Nieprawidłowy lub niedostępny wariant: ${label} produktu ${product.name}.`);
            }
            price += options[selected];
        }

        if (!Number.isSafeInteger(price) || price < 1) {
            throw new Error(`Nieprawidłowa cena produktu ${product.name}.`);
        }

        return {
            name: product.name,
            memory,
            battery,
            condition,
            color,
            image: product.image,
            unitPrice: price,
            price: `${price} zł`
        };
    });

    return {
        products,
        total: products.reduce((sum, product) => sum + product.unitPrice, 0)
    };
}

module.exports = { priceCart };
