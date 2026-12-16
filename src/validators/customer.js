'use strict';

function safeString(value, maxLength = 200) {
    return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}
function validEmail(value) {
    return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function validCustomer(data) {
    return data && safeString(data.name, 120).length >= 2 && validEmail(data.email) &&
        safeString(data.phone, 30).replace(/\D/g, '').length >= 7 && safeString(data.address, 300).length >= 2;
}
module.exports = { safeString, validEmail, validCustomer };
