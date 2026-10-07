const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, closeServer, request, login } = require('./helpers');

let ctx;

before(async () => {
  ctx = await startServer();
});

after(async () => {
  await closeServer();
});

test('student logs in and reaches dashboard', async () => {
  const s = await login('student', { schoolId: ctx.seeded.schoolId });
  assert.equal(s.status, 200);
  assert.equal(s.data.portal, 'student');
  assert.ok(s.cookie, 'expected a session cookie');

  const dash = await request('GET', '/api/student/dashboard', { cookie: s.cookie });
  assert.equal(dash.status, 200);
});

test('suspended student is blocked on subsequent requests and /auth/me reflects it', async () => {
  // Grant student session first.
  const s = await login('student', { schoolId: ctx.seeded.schoolId });

  // Director suspends the student.
  const d = await login('admin', { schoolId: ctx.seeded.schoolId });
  const suspend = await request(
    'PUT',
    `/api/admin/students/${ctx.seeded.studentDocId}/suspend`,
    { cookie: d.cookie, body: { suspended: true, reason: 'Fee not paid' } }
  );
  assert.equal(suspend.status, 200);

  // Busy endpoint now returns 403 suspended.
  const blocked = await request('GET', '/api/student/dashboard', { cookie: s.cookie });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.suspended, true);
  assert.equal(blocked.data.reason, 'Fee not paid');

  // /auth/me reflects the current suspension state.
  const me = await request('GET', '/api/auth/me', { cookie: s.cookie });
  assert.equal(me.data.session.is_suspended, true);

  // Restore -> dashboard works again.
  const restore = await request(
    'PUT',
    `/api/admin/students/${ctx.seeded.studentDocId}/restore`,
    { cookie: d.cookie }
  );
  assert.equal(restore.status, 200);
  const ok = await request('GET', '/api/student/dashboard', { cookie: s.cookie });
  assert.equal(ok.status, 200);
});

test('login with wrong password is rejected', async () => {
  const bad = await request('POST', '/api/auth/login', {
    body: { schoolId: ctx.seeded.schoolId, username: 'STU1001', password: 'wrongpass' }
  });
  assert.equal(bad.status, 400);
});
