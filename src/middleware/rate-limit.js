'use strict';

function createRateLimiter({ windowMs, max, message }) {
    const buckets = new Map();
    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip || req.socket.remoteAddress || 'unknown';
        let bucket = buckets.get(key);
        if (!bucket || now >= bucket.resetAt) bucket = { count: 0, resetAt: now + windowMs };
        bucket.count += 1;
        buckets.set(key, bucket);
        if (buckets.size > 5000) {
            for (const [ip, entry] of buckets) {
                if (now >= entry.resetAt) buckets.delete(ip);
            }
            // Keep the in-process limiter bounded even during a burst of unique source IPs.
            while (buckets.size > 10000) buckets.delete(buckets.keys().next().value);
        }
        res.setHeader('RateLimit-Limit', String(max));
        res.setHeader('RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
        if (bucket.count > max) {
            res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
            return res.status(429).json({ error: message });
        }
        next();
    };
}
module.exports = { createRateLimiter };
