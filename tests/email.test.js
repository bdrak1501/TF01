
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEmailSender } = require('../src/services/email');

const env = {
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_test_only',
    EMAIL_FROM: 'TeleFix <zamowienia@telefixgliwice.pl>'
};

test('Resend sends the correct email payload', async () => {
    const send = createEmailSender(env, async (url, options) => {
        assert.equal(url, 'https://api.resend.com/emails');
        assert.equal(options.method, 'POST');
        assert.equal(options.headers.Authorization, 'Bearer re_test_only');

        const body = JSON.parse(options.body);
        assert.equal(body.from, env.EMAIL_FROM);
        assert.deepEqual(body.to, ['test@example.com']);
        assert.equal(body.subject, 'Test');
        assert.equal(body.text, 'Test message');

        return { ok: true };
    });

    assert.equal(await send('test@example.com', 'Test', 'Test message'), true);
});

test('Resend handles API rejection', async (t) => {
    t.mock.method(console, 'error', () => {});
    const send = createEmailSender(env, async () => ({
        ok: false,
        status: 429
    }));

    assert.equal(await send('test@example.com', 'Test', 'Message'), false);
});

test('Resend handles network failure', async (t) => {
    t.mock.method(console, 'error', () => {});
    const send = createEmailSender(env, async () => {
        throw new Error('Network unavailable');
    });

    assert.equal(await send('test@example.com', 'Test', 'Message'), false);
});

test('Resend rejects invalid recipient', async () => {
    let calls = 0;
    const send = createEmailSender(env, async () => {
        calls++;
        return { ok: true };
    });

    assert.equal(await send('invalid-email', 'Test', 'Message'), false);
    assert.equal(calls, 0);
});

test('Resend rejects missing configuration', async (t) => {
    t.mock.method(console, 'error', () => {});
    let calls = 0;
    const send = createEmailSender({
        EMAIL_PROVIDER: 'resend'
    }, async () => {
        calls++;
        return { ok: true };
    });

    assert.equal(await send('test@example.com', 'Test', 'Message'), false);
    assert.equal(calls, 0);
});