'use strict';
function registerCatalogRoutes(app, service, auth) {
    app.get('/catalog', async (req, res) => {
        try {
            res.setHeader('Cache-Control', 'no-store');
            return res.json({ products: await service.list() });
        } catch (error) {
            console.error('Catalog read failed:', error.message);
            return res.status(503).json({ error: 'Katalog chwilowo niedostępny.' });
        }
    });
    app.post('/admin/catalog', auth, async (req, res) => {
        try {
            return res.json({ product: await service.update(req.body) });
        } catch (error) {
            if (error.status === 400) return res.status(400).json({ error: error.message });
            console.error('Catalog update failed:', error.message);
            return res.status(503).json({ error: 'Nie udało się zapisać katalogu.' });
        }
    });
}
module.exports = { registerCatalogRoutes };
