'use strict';

const path = require('path');
const spec = require('../../docs/openapi.json');
function registerDocsRoutes(app) {
    app.get('/openapi.json', (req, res) => res.json(spec));
    // Public, read-only Swagger UI. No production API requests or persisted credentials.
    app.get('/docs', (req, res) => {
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' https://cdn.jsdelivr.net 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src https://cdn.jsdelivr.net; frame-ancestors 'none'; base-uri 'none'");
        res.sendFile(path.join(__dirname, '../../docs/index.html'));
    });
    app.get('/docs/init.js', (req, res) => res.sendFile(path.join(__dirname, '../../docs/init.js')));
}
module.exports = { registerDocsRoutes };
