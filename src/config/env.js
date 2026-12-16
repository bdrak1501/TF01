'use strict';

function loadConfig(env = process.env) {
    function requiredEnv(name, validator = value => Boolean(value)) {
        const value = env[name];
        if (!validator(value || '')) throw new Error(`Brak lub nieprawidłowa zmienna środowiskowa: ${name}`);
        return value;
    }

    const MONGODB_URI = requiredEnv('MONGODB_URI');
    const STRIPE_SECRET_KEY = requiredEnv('STRIPE_SECRET_KEY', value => /^sk_(test|live)_/.test(value));
    const STRIPE_WEBHOOK_SECRET = requiredEnv('STRIPE_WEBHOOK_SECRET', value => /^whsec_/.test(value));
    const ADMIN_LOGIN = requiredEnv('ADMIN_LOGIN');
    const ADMIN_PASSWORD = requiredEnv('ADMIN_PASSWORD', value => value.length >= 12);
    const ADMIN_SESSION_SECRET = requiredEnv('ADMIN_SESSION_SECRET', value => Buffer.byteLength(value) >= 32);
    const ENCRYPT_KEY_HEX = requiredEnv('ENCRYPT_KEY', value => /^[a-f0-9]{64}$/i.test(value));
    const ENCRYPT_KEY = Buffer.from(ENCRYPT_KEY_HEX, 'hex');
    const legacyKeyValue = env.LEGACY_ENCRYPT_KEY || '';
    if (legacyKeyValue && !/^[a-f0-9]{64}$/i.test(legacyKeyValue)) {
        throw new Error('LEGACY_ENCRYPT_KEY musi mieć dokładnie 64 znaki HEX.');
    }
    const LEGACY_ENCRYPT_KEY = legacyKeyValue ? Buffer.from(legacyKeyValue, 'hex') : ENCRYPT_KEY;
    const allowedOrigins = (env.FRONTEND_ORIGINS || 'https://telefixgliwice.pl,https://www.telefixgliwice.pl')
        .split(',').map(origin => origin.trim()).filter(Boolean);
    return { MONGODB_URI, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, ADMIN_LOGIN, ADMIN_PASSWORD, ADMIN_SESSION_SECRET, ENCRYPT_KEY, LEGACY_ENCRYPT_KEY, allowedOrigins };
}
module.exports = { loadConfig };
