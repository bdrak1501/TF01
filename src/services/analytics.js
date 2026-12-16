'use strict';
const { visibleOrders } = require('./order-visibility');
const TIME_ZONE = 'Europe/Warsaw';
const DAYS = [7, 30, 90];
const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
function dayKey(date) {
    const parts = Object.fromEntries(formatter.formatToParts(date).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
}
function calendarDays(days, now = new Date()) {
    if (!DAYS.includes(days)) throw Object.assign(new Error('Wybierz 7, 30 lub 90 dni.'), { status: 400 });
    const end = Date.parse(dayKey(now) + 'T00:00:00Z');
    return Array.from({ length: days }, (_, i) => new Date(end - (days - 1 - i) * 86400000).toISOString().slice(0, 10));
}
function buildPipeline(keys) {
    const asString = (input, fallback = '') => ({ $convert: { input, to: 'string', onError: fallback, onNull: fallback } });
    const asDate = input => ({ $convert: { input, to: 'date', onError: null, onNull: null } });
    return [
        { $match: visibleOrders },
        { $project: {
            day: { $dateToString: { date: { $ifNull: [asDate('$createdAt'), asDate('$_id')] }, format: '%Y-%m-%d', timezone: TIME_ZONE, onNull: null } },
            method: asString('$method'), status: asString('$status', 'Nowe zgłoszenie'), stripeId: asString('$stripe_id'),
            manualPaidAt: asDate('$manualPaidAt'), historyFrom: { $ifNull: ['$statusHistory.from', []] }, historyTo: { $ifNull: ['$statusHistory.to', []] },
            amount: { $convert: { input: '$total', to: 'double', onError: 0, onNull: 0 } }
        } },
        { $match: { day: { $gte: keys[0], $lte: keys.at(-1) } } },
        { $project: {
            day: 1, status: 1,
            kind: { $cond: [{ $regexMatch: { input: '$method', regex: '^SKUP', options: 'i' } }, 'tradeIn', 'sale'] },
            amount: { $cond: [{ $gte: ['$amount', 0] }, '$amount', 0] },
            confirmed: { $or: [
                { $and: [{ $regexMatch: { input: '$method', regex: '^(inpost|stripe)$', options: 'i' } }, { $regexMatch: { input: '$stripeId', regex: '^cs_' } }] },
                { $and: [{ $in: ['$method', ['odbior', 'pobranie']] }, { $or: [ { $ne: ['$manualPaidAt', null] }, { $eq: ['$status', 'Opłacone'] }, { $in: ['Opłacone', '$historyFrom'] }, { $in: ['Opłacone', '$historyTo'] } ] }] }
            ] }
        } },
        { $group: { _id: { day: '$day', kind: '$kind', status: '$status', confirmed: '$confirmed' }, count: { $sum: 1 }, amount: { $sum: '$amount' } } }
    ];
}
const STATUS_LABELS = ['Nowe zgłoszenie', 'W kontakcie', 'Urządzenie odebrane', 'Opłacone', 'W realizacji', 'Wysłane', 'Zakończone', 'Inny'];
const round = value => Math.round(value * 100) / 100;
function summarize(keys, rows) {
    const daily = keys.map(day => ({ day, orders: 0, tradeIns: 0, orderValue: 0 }));
    const byDay = new Map(daily.map(d => [d.day, d]));
    const totals = { orders: 0, tradeIns: 0, open: 0, newRequests: 0, orderValue: 0, tradeInEstimate: 0 };
    const statusCounts = new Map(STATUS_LABELS.map(s => [s, 0]));
    for (const row of rows) {
        const id = row._id || {}, day = byDay.get(id.day);
        if (!day || !['sale', 'tradeIn'].includes(id.kind)) continue;
        if (id.kind === 'sale' && id.status === 'Oczekuje na płatność' && !id.confirmed) continue;
        const count = Number(row.count), amount = Number(row.amount);
        if (!Number.isSafeInteger(count) || count < 0 || !Number.isFinite(amount) || amount < 0) throw new Error('Invalid aggregate result');
        const status = ['Nowe', 'Nowe (Manualne)', ''].includes(id.status) ? 'Nowe zgłoszenie' : (statusCounts.has(id.status) ? id.status : 'Inny');
        statusCounts.set(status, statusCounts.get(status) + count);
        if (!['Wysłane', 'Zakończone'].includes(status)) totals.open += count;
        if (status === 'Nowe zgłoszenie' || (id.kind === 'sale' && status === 'Opłacone')) totals.newRequests += count;
        if (id.kind === 'tradeIn') { totals.tradeIns += count; totals.tradeInEstimate += amount; day.tradeIns += count; }
        else { totals.orders += count; day.orders += count; if (id.confirmed === true) { totals.orderValue += amount; day.orderValue += amount; } }
    }
    for (const k of ['orderValue', 'tradeInEstimate']) totals[k] = round(totals[k]);
    for (const d of daily) d.orderValue = round(d.orderValue);
    return { from: keys[0], to: keys.at(-1), timeZone: TIME_ZONE, totals, daily, statuses: [...statusCounts].map(([status,count]) => ({ status,count })) };
}
async function getAnalytics(Order, days, now = new Date()) {
    const keys = calendarDays(days, now);
    return summarize(keys, await Order.aggregate(buildPipeline(keys)));
}
module.exports = { calendarDays, buildPipeline, summarize, getAnalytics };
