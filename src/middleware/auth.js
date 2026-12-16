'use strict';

const crypto = require('crypto');
function createAuth({ ADMIN_SESSION_SECRET }) {
    function constantTimeEqual(a, b) {
        const left = Buffer.from(String(a));
        const right = Buffer.from(String(b));
        return left.length === right.length && crypto.timingSafeEqual(left, right);
    }
    function createAdminToken() {
        const payload = Buffer.from(JSON.stringify({ sub: 'admin', exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60 })).toString('base64url');
        const signature = crypto.createHmac('sha256', ADMIN_SESSION_SECRET).update(payload).digest('base64url');
        return `${payload}.${signature}`;
    }
    function verifyAdminToken(token) {
        if (typeof token !== 'string') return false;
        const parts = token.split('.');
        if (parts.length !== 2) return false;
        const expected = crypto.createHmac('sha256', ADMIN_SESSION_SECRET).update(parts[0]).digest();
        let supplied;
        try { supplied = Buffer.from(parts[1], 'base64url'); } catch { return false; }
        if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return false;
        try {
            const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
            return payload.sub === 'admin' && Number.isInteger(payload.exp) && payload.exp > Math.floor(Date.now() / 1000);
        } catch { return false; }
    }
    function auth(req, res, next) {
        const header = req.headers.authorization || '';
        const token = header.startsWith('Bearer ') ? header.slice(7) : '';
        if (!verifyAdminToken(token)) return res.status(401).json({ error: 'Sesja wygasła lub brak dostępu.' });
        next();
    }
    return { constantTimeEqual, createAdminToken, verifyAdminToken, auth };
}
module.exports = { createAuth };
