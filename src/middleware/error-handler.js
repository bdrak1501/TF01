'use strict';

function errorHandler(error, req, res, next) {
    if (res.headersSent) return next(error);
    if (error instanceof SyntaxError && 'body' in error) return res.status(400).json({ error: 'Nieprawidłowy format JSON.' });
    if (error.message === 'Origin niedozwolony przez CORS') return res.status(403).json({ error: 'Niedozwolone źródło żądania.' });
    console.error('Nieobsłużony błąd API:', error.message);
    return res.status(500).json({ error: 'Wystąpił nieoczekiwany błąd serwera.' });
}
module.exports = { errorHandler };
