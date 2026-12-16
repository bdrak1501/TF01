'use strict';

const crypto = require('crypto');
function createEncryption({ ENCRYPT_KEY, LEGACY_ENCRYPT_KEY }) {
    function encrypt(value) {
        if (value === undefined || value === null || value === '') return '';
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPT_KEY, iv);
        const encrypted = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
        return `v2:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
    }

    function decrypt(value) {
        if (!value) return '';
        try {
            if (value.startsWith('v2:')) {
                const [, ivHex, tagHex, contentHex] = value.split(':');
                const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPT_KEY, Buffer.from(ivHex, 'hex'));
                decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
                return Buffer.concat([decipher.update(Buffer.from(contentHex, 'hex')), decipher.final()]).toString('utf8');
            }
            // Odczyt starszych rekordów AES-256-CTR. Nowe dane są już zapisywane wyłącznie jako AES-GCM.
            const [ivHex, contentHex] = value.split(':');
            if (!ivHex || !contentHex) return value;
            const decipher = crypto.createDecipheriv('aes-256-ctr', LEGACY_ENCRYPT_KEY, Buffer.from(ivHex, 'hex'));
            return Buffer.concat([decipher.update(Buffer.from(contentHex, 'hex')), decipher.final()]).toString('utf8');
        } catch {
            return '[nie można odszyfrować danych]';
        }
    }
    return { encrypt, decrypt };
}
module.exports = { createEncryption };
