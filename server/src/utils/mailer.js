// Production-ready emailer. Configure SMTP via env vars to send real email:
//   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL
// When no SMTP is configured the message (and reset link) is printed to the
// server console so the flow is fully testable in local development.
//
// APP_URL is normally resolved from PUBLIC_URL.txt before this module loads, so
// reset links point at the current tunnel/host instead of localhost.

const FROM = process.env.MAIL_FROM || 'EduOS <no-reply@eduos.app>';

function appUrl() {
  return process.env.APP_URL || 'http://localhost:8080';
}
// Kept for existing importers (services/notify.js); APP_URL is resolved at boot.
const APP_URL = appUrl();

function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
}

// One connection pool for the whole process instead of a new transporter per
// message, which leaked sockets when a school fanned out many notifications.
let transporter = null;
function getTransport() {
  if (!transporter) {
    const nodemailer = require('nodemailer');
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 45000
    });
  }
  return transporter;
}

// Round-trips the SMTP credentials so a misconfiguration is caught up front
// (npm run test-email) instead of silently dropping a password reset.
async function verifyMailer() {
  if (!isSmtpConfigured()) {
    return { ok: false, reason: 'SMTP not configured (set SMTP_HOST + SMTP_USER)' };
  }
  try {
    await getTransport().verify();
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

async function sendResetEmail({ to, resetToken, fullName }) {
  if (!to) return { sent: false, error: 'No recipient' };
  const resetUrl = `${appUrl()}/reset-password?token=${resetToken}`;
  const subject = 'Reset your EduOS password';
  const text = `Hello ${fullName || ''},

We received a request to reset the password for your EduOS account.

Open this link to choose a new password (valid for 15 minutes):

${resetUrl}

If you did not request this, you can safely ignore this email.

- EduOS Team`;
  const html = `<p>Hello ${fullName || ''},</p>
<p>We received a request to reset the password for your EduOS account.</p>
<p>Open this link to choose a new password (valid for 15 minutes):</p>
<p><a href="${resetUrl}">${resetUrl}</a></p>
<p>If you did not request this, you can safely ignore this email.</p>
<p>- EduOS Team</p>`;

  if (isSmtpConfigured()) {
    await getTransport().sendMail({ from: FROM, to, subject, text, html });
    return { sent: true, resetUrl: null };
  }

  // Dev fallback: no SMTP configured, log the link to the server console.
  console.log('\n[mailer] Password reset requested for', to);
  console.log('[mailer] RESET LINK:', resetUrl, '\n');
  return { sent: false, resetUrl };
}

// Generic plain send used for registration approval/rejection, welcome emails
// and notification fan-out. Falls back to console logging without SMTP.
async function sendEmail({ to, subject, text, html }) {
  if (!to) return { sent: false, error: 'No recipient' };
  if (isSmtpConfigured()) {
    try {
      await getTransport().sendMail({ from: FROM, to, subject, text, html: html || text });
      return { sent: true };
    } catch (e) {
      console.error('[mailer] send failed:', e.message);
      return { sent: false, error: e.message };
    }
  }
  console.log(`[mailer] To: ${to} | Subject: ${subject}`);
  console.log(`[mailer] BODY:\n${text}\n`);
  return { sent: false, error: null };
}

async function sendWelcomeWithCredentials({ to, fullName, username, password, portal, appUrlBase }) {
  if (!to) return { sent: false, error: 'No recipient' };
  const baseUrl = String(appUrlBase || appUrl()).replace(/\/+$/, '');
  // Send people straight to the sign-in form. The app root redirects a
  // signed-out visitor to the marketing/welcome page, which is one extra
  // confusing step between "open the link we emailed you" and actually signing in.
  const url = `${baseUrl}/login`;
  const subject = 'Your EduOS account credentials';
  const text = `Hello ${fullName || ''},

Your account has been created on EduOS.

Login details:
- Username: ${username}
- Temporary password: ${password}
- Portal: ${portal || 'School Portal'}

You must change your password on first login.

Sign in here: ${url}

- EduOS Team`;
  const html = `<p>Hello ${fullName || ''},</p>
<p>Your account has been created on EduOS.</p>
<p><strong>Login details:</strong></p>
<ul>
  <li><strong>Username:</strong> ${username}</li>
  <li><strong>Temporary password:</strong> ${password}</li>
  ${portal ? `<li><strong>Portal:</strong> ${portal}</li>` : ''}
</ul>
<p>You must change your password on first login.</p>
<p><a href="${url}">Sign in here</a></p>
<p>- EduOS Team</p>`;

  if (isSmtpConfigured()) {
    try {
      await getTransport().sendMail({ from: FROM, to, subject, text, html: html || text });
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
module.exports = { sendWelcomeWithCredentials, sendResetEmail, sendEmail, verifyMailer, isSmtpConfigured, APP_URL, appUrl };
