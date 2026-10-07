const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startServer, closeServer, request, login } = require('./helpers');

let ctx;

before(async () => {
  ctx = await startServer();
});

after(async () => {
  await closeServer();
});

async function insertNotif(patch) {
  const { Notification } = require('../src/models');
  const n = await Notification.create({
    schoolId: new mongoose.Types.ObjectId(ctx.seeded.schoolId),
    type: 'system', content: 'marker-' + Math.random().toString(36).slice(2),
    ...patch
  });
  return n.content;
}

test('payment (admin-only) notification is hidden from students and teachers, seen by admin', async () => {
  const content = await insertNotif({
    recipientType: 'admin', audiences: ['school_admin'], title: 'Payment test'
  });

  const student = await login('student', { schoolId: ctx.seeded.schoolId });
  const stuList = await request('GET', '/api/notifications', { cookie: student.cookie });
  const stuGot = (stuList.data.notifications || []).some(n => n.content === content);
  assert.equal(stuGot, false, 'student must not receive an admin-only payment notification');

  const teacher = await login('teacher', { schoolId: ctx.seeded.schoolId });
  const tchList = await request('GET', '/api/notifications/admin', { cookie: teacher.cookie });
  const tchGot = (tchList.data.notifications || []).some(n => n.content === content);
  assert.equal(tchGot, false, 'teacher must not receive an admin-only payment notification');

  const director = await login('admin', { schoolId: ctx.seeded.schoolId });
  const admList = await request('GET', '/api/notifications/admin', { cookie: director.cookie });
  const admGot = (admList.data.notifications || []).some(n => n.content === content);
  assert.equal(admGot, true, 'director should receive the admin-only payment notification');
});

test('grade-targeted student notification is delivered to that grade only', async () => {
  // Student STU1001 is grade 11.
  const content = await insertNotif({ recipientType: 'student', audiences: ['grade_11'] });

  const student = await login('student', { schoolId: ctx.seeded.schoolId });
  const list = await request('GET', '/api/notifications', { cookie: student.cookie });
  const got = (list.data.notifications || []).some(n => n.content === content);
  assert.equal(got, true, 'grade-11 student should see a grade_11 notification');

  // An admin should NOT see a student-targeted notification in their inbox.
  const director = await login('admin', { schoolId: ctx.seeded.schoolId });
  const admList = await request('GET', '/api/notifications/admin', { cookie: director.cookie });
  const admGot = (admList.data.notifications || []).some(n => n.content === content);
  assert.equal(admGot, false, 'admin should not see a student-only notification');
});

test('marking a group notification read is per-user', async () => {
  const content = await insertNotif({ recipientType: 'student', audiences: ['all_students'] });

  const student = await login('student', { schoolId: ctx.seeded.schoolId });
  const list = await request('GET', '/api/notifications', { cookie: student.cookie });
  const n = (list.data.notifications || []).find(x => x.content === content);
  assert.ok(n, 'notification present before reading');
  assert.equal(n.isRead, false);

  const mark = await request('POST', '/api/notifications/mark_read', {
    cookie: student.cookie, body: { notificationId: n._id }
  });
  assert.equal(mark.status, 200);

  const again = await request('GET', '/api/notifications', { cookie: student.cookie });
  const n2 = (again.data.notifications || []).find(x => x.content === content);
  assert.equal(n2.isRead, true, 'notification becomes read for this student only');
});
