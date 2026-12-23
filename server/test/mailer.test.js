const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sendResetEmail, sendWelcomeWithCredentials } = require('../src/utils/mailer');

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

test('welcome email signs in through the login route even when the base URL has a trailing slash', async () => {
  const saved = { SMTP_HOST: process.env.SMTP_HOST, SMTP_USER: process.env.SMTP_USER };
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  const logged = [];
  const originalLog = console.log;
  console.log = (...args) => { logged.push(args.join(' ')); };

  try {
    const result = await sendWelcomeWithCredentials({
      to: 'student@example.com',
      fullName: 'Test Student',
      username: 'STU1001',
      password: 'temporary-password',
      portal: 'Student Portal',
      appUrlBase: 'https://school.example.com/'
    });
    assert.equal(result.sent, false);
    const output = logged.join('\n');
    assert.match(output, /https:\/\/school\.example\.com\/login/);
    assert.doesNotMatch(output, /school\.example\.com\/\/login/);
  } finally {
    console.log = originalLog;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
