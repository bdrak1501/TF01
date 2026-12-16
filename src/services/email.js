'use strict';

const nodemailer = require('nodemailer');
function createEmailSender(env = process.env) {
    const transporter = env.EMAIL_USER && env.EMAIL_PASS
        ? nodemailer.createTransport({
            host: env.EMAIL_HOST || 'smtp.gmail.com',
            port: Number(env.EMAIL_PORT || 465),
            secure: Number(env.EMAIL_PORT || 465) === 465,
            auth: { user: env.EMAIL_USER, pass: env.EMAIL_PASS },
            tls: { rejectUnauthorized: true }
        })
        : null;

    async function sendEmail(to, subject, text) {
        if (!transporter || !to) return false;
        try {
            await transporter.sendMail({ from: `"TeleFix Gliwice" <${env.EMAIL_USER}>`, to, subject, text });
            return true;
        } catch (error) {
            console.error('Błąd wysyłki e-mail:', error.message);
            return false;
        }
    }
    return sendEmail;
}
module.exports = { createEmailSender };
