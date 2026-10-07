// Production-ready emailer. Configure SMTP via env vars to send real email:
//   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL
// When no SMTP is configured the reset link is printed to the server console
// so the flow is fully testable in local development.
const FROM = process.env.MAIL_FROM || 'EduOS <no-reply@eduos.app>';
const APP_URL = process.env.APP_URL || 'http://localhost:8080';

async function sendResetEmail({ to, resetToken, fullName }) {
  const resetUrl = `${APP_URL}/auth/reset-password?token=${resetToken}`;

  if (process.env.SMTP_HOST && process.env.SMTP_USER) {
    const nodemailer = require('nodemailer');
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
    await transport.sendMail({
      from: FROM,
      to,
      subject: 'Reset your EduOS password',
      text: `Hello ${fullName || ''},

We received a request to reset the password for your EduOS account.

Open this link to choose a new password (valid for 15 minutes):

${resetUrl}

If you did not request this, you can safely ignore this email.

- EduOS Team`,
      html: `<p>Hello ${fullName || ''},</p>
<p>We received a request to reset the password for your EduOS account.</p>
<p>Open this link to choose a new password (valid for 15 minutes):</p>
<p><a href="${resetUrl}">${resetUrl}</a></p>
<p>If you did not request this, you can safely ignore this email.</p>
<p>- EduOS Team</p>`
    });
    return { sent: true, resetUrl: null };
  }

  // Dev fallback: no SMTP configured, log the link to the server console.
  console.log('\n[mailer] Password reset requested for', to);
  console.log('[mailer] RESET LINK:', resetUrl, '\n');
  return { sent: false, resetUrl };
}

// Generic plain send used for registration approval/rejection and welcome
// emails. Falls back to console logging when SMTP is not configured.
async function sendEmail({ to, subject, text, html, _fullName }) {
  if (!to) return { sent: false, error: 'No recipient' };
  if (process.env.SMTP_HOST && process.env.SMTP_USER) {
    try {
      const nodemailer = require('nodemailer');
      const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: process.env.SMTP_SECURE === 'true',
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      });
      await transport.sendMail({ from: FROM, to, subject, text, html: html || text });
      return { sent: true };
    } catch (e) {
      console.error('[mailer] send failed:', e.message);
      return { sent: false, error: e.message };
    }
  }
  console.log(`\n[mailer] To: ${to} | Subject: ${subject}`);
  console.log(`[mailer] BODY:\n${text}\n`);
  return { sent: false, error: null };
}

module.exports = { sendResetEmail, sendEmail, APP_URL };
