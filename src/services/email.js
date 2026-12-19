
'use strict';

const nodemailer = require('nodemailer');

function createEmailSender(env = process.env, request = globalThis.fetch) {
    const provider = env.EMAIL_PROVIDER || 'smtp';

    const transporter = provider === 'smtp' &&
        env.EMAIL_USER && env.EMAIL_PASS
        ? nodemailer.createTransport({
            host: env.EMAIL_HOST || 'smtp.gmail.com',
            port: Number(env.EMAIL_PORT || 465),
            secure: Number(env.EMAIL_PORT || 465) === 465,
            auth: {
                user: env.EMAIL_USER,
                pass: env.EMAIL_PASS
            },
            tls: { rejectUnauthorized: true },
            connectionTimeout: 8000,
            greetingTimeout: 8000,
            socketTimeout: 10000
        })
        : null;

    async function sendEmail(to, subject, text) {
        if (typeof to !== 'string' ||
            !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(to)) {
            return false;
        }

        try {
            if (provider === 'resend') {
                if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
                    console.error('Brak konfiguracji Resend.');
                    return false;
                }

                const response = await request(
                    'https://api.resend.com/emails',
                    {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${env.RESEND_API_KEY}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            from: env.EMAIL_FROM,
                            to: [to],
                            subject,
                            text
                        }),
                        signal: AbortSignal.timeout(8000),
                        redirect: 'error'
                    }
                );

                if (!response.ok) {
                    console.error('Resend HTTP:', response.status);
                    return false;
                }

                return true;
            }

            if (!transporter) return false;

            await transporter.sendMail({
                from: `"TeleFix Gliwice" <${env.EMAIL_USER}>`,
                to,
                subject,
                text
            });

            return true;
        } catch {
            console.error('Nie udalo sie wyslac wiadomosci e-mail.');
            return false;
        }
    }

    return sendEmail;
}

module.exports = { createEmailSender };
