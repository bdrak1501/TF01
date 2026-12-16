'use strict';
const defaults = require('../../catalog-variants.json');
const GROUPS = ['color', 'memory', 'battery', 'condition'];
const invalid = () => Object.assign(new Error('Nieprawidłowy model, cena lub wariant.'), { status: 400 });

function validateVariants(original, input) {
    if (!input || typeof input !== 'object' || Object.keys(input).length !== GROUPS.length) throw invalid();
    return Object.fromEntries(GROUPS.map(group => {
        const supplied = input[group], known = original[group];
        if (!Array.isArray(supplied) || supplied.length !== known.length) throw invalid();
        return [group, known.map((v, i) => {
            const row = supplied[i];
            if (!row || row.label !== v.label || typeof row.enabled !== 'boolean' ||
                !Number.isSafeInteger(row.adjustment) || Math.abs(row.adjustment) > 100000) throw invalid();
            return { label: v.label, adjustment: row.adjustment, enabled: row.enabled };
        })];
    }));
}
function effectiveProduct(original, basePrice, enabled, variants) {
    if (!Number.isSafeInteger(basePrice) || basePrice < 1 || basePrice > 100000 || typeof enabled !== 'boolean') throw invalid();
    variants = validateVariants(original.variants, variants);
    const options = Object.fromEntries(GROUPS.map(group => [group, Object.fromEntries(variants[group].filter(v => v.enabled).map(v => [v.label, v.adjustment]))]));
    const complete = GROUPS.every(group => Object.keys(options[group]).length > 0);
    const minimumPrice = complete ? basePrice + GROUPS.reduce((sum, group) => sum + Math.min(...Object.values(options[group])), 0) : null;
    const maximumPrice = complete ? basePrice + GROUPS.reduce((sum, group) => sum + Math.max(...Object.values(options[group])), 0) : null;
    if (complete && (minimumPrice < 1 || maximumPrice > 100000)) throw invalid();
    return { name: original.name, image: original.image, basePrice, enabled, active: enabled && complete, variants, options, minimumPrice };
}
function createCatalogService(Override) {
    async function getCatalog() {
        const overrides = Override ? await Override.find().lean() : [];
        const byId = new Map(overrides.map(row => [row._id, row]));
        return Object.fromEntries(Object.entries(defaults).map(([id, original]) => {
            const row = byId.get(id);
            const variants = row?.variants && GROUPS.every(g => Array.isArray(row.variants[g])) ? row.variants : original.variants;
            return [id, effectiveProduct(original, row?.basePrice ?? original.basePrice, row?.active ?? original.enabled, variants)];
        }));
    }
    async function list() {
        return Object.entries(await getCatalog()).map(([id,p]) => ({ id, ...p }));
    }
    async function update(input) {
        const { id, basePrice, active, variants } = input || {};
        if (typeof id !== 'string' || !Object.hasOwn(defaults,id)) throw invalid();
        if (!Override) throw new Error('Catalog persistence not configured');
        const original = defaults[id];
        const current = (await getCatalog())[id];
        const product = effectiveProduct(original, basePrice, active, variants ?? current.variants);
        await Override.findOneAndUpdate({ _id: id }, { $set: { basePrice, active, variants: product.variants } },
            { upsert: true, new: true, runValidators: true });
        return { id, ...product };
    }
    return { getCatalog, list, update };
}
module.exports = { createCatalogService, effectiveProduct };
