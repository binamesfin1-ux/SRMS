const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sendResetEmail } = require('../src/utils/mailer');

test('password reset email points at the client reset route', async () => {
  const saved = {
    APP_URL: process.env.APP_URL,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_USER: process.env.SMTP_USER
  };
  process.env.APP_URL = 'https://school.example.com';
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;

  try {
    const result = await sendResetEmail({
      to: 'student@example.com',
      resetToken: 'reset-token',
      fullName: 'Test Student'
    });
    assert.equal(result.sent, false);
    assert.equal(
      result.resetUrl,
      'https://school.example.com/reset-password?token=reset-token'
    );
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
