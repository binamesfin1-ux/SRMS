const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { Admin, Parent, Notification } = require('../src/models');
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

test('teacher-kind announcements reach the matching teachers', async () => {
  const homeroomContent = await insertNotif({ recipientType: 'admin', audiences: ['homeroom_teachers'] });
  const subjectContent = await insertNotif({ recipientType: 'admin', audiences: ['subject_teachers'] });

  const homeroom = await login('teacher', { schoolId: ctx.seeded.schoolId });
  const homeroomList = await request('GET', '/api/notifications/admin?limit=200', { cookie: homeroom.cookie });
  const homeroomGot = (homeroomList.data.notifications || []).map(n => n.content);
  assert.ok(homeroomGot.includes(homeroomContent), 'homeroom teacher should receive homeroom_teachers announcements');
  assert.ok(!homeroomGot.includes(subjectContent), 'homeroom teacher should not receive subject-only announcements');

  const subject = await Admin.create({
    schoolId: ctx.seeded.schoolId, username: 'subj', fullName: 'Subject Teacher',
    passwordHash: await bcrypt.hash('subject123', 10), role: 'subject_teacher'
  });
  const subjectLogin = await request('POST', '/api/auth/login', {
    body: { schoolId: ctx.seeded.schoolId, username: subject.username, password: 'subject123' }
  });
  assert.equal(subjectLogin.status, 200, JSON.stringify(subjectLogin.data));
  const subjectList = await request('GET', '/api/notifications/admin?limit=200', { cookie: subjectLogin.cookie });
  const subjectGot = (subjectList.data.notifications || []).map(n => n.content);
  assert.ok(subjectGot.includes(subjectContent), 'subject teacher should receive subject_teachers announcements');
  assert.ok(!subjectGot.includes(homeroomContent), 'subject teacher should not receive homeroom-only announcements');

  const director = await login('admin', { schoolId: ctx.seeded.schoolId });
  const adminList = await request('GET', '/api/notifications/admin?limit=200', { cookie: director.cookie });
  const adminGot = (adminList.data.notifications || []).map(n => n.content);
  assert.ok(adminGot.includes(homeroomContent), 'director should oversee homeroom announcements');
  assert.ok(adminGot.includes(subjectContent), 'director should oversee subject announcements');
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

async function makeParent(username) {
  return Parent.create({
    schoolId: ctx.seeded.schoolId, username, fullName: 'Family Member',
    passwordHash: await bcrypt.hash('parent123', 10), studentIds: [ctx.seeded.studentId]
  });
}

// In-app alerts written by notifyParentAccounts had nowhere to be read: the
// family inbox only ever returned FamilyMessage threads, so an event or an
// exam-schedule change was emailed, stored as a Notification row, and then
// silently dropped from the portal.
test('parent in-app notifications are surfaced in the family inbox and are mark-read per parent', async () => {
  const parent = await makeParent('pt_parent1');
  const notif = await Notification.create({
    schoolId: ctx.seeded.schoolId, type: 'event', title: 'Open house',
    content: 'covers-this-' + Math.random().toString(36).slice(2),
    recipientType: 'parent', recipientId: parent.username
  });

  const loginRes = await request('POST', '/api/auth/login', {
    body: { schoolId: ctx.seeded.schoolId, username: parent.username, password: 'parent123' }
  });
  assert.equal(loginRes.status, 200, JSON.stringify(loginRes.data));

  const list = await request('GET', '/api/notifications/parent', { cookie: loginRes.cookie });
  assert.equal(list.status, 200);
  const mine = (list.data.notifications || []).find(n => n._id === String(notif._id));
  assert.ok(mine, 'a parent-targeted notification must appear in the family inbox');
  assert.equal(mine.isRead, false);
  assert.ok(list.data.unreadCount >= 1);

  const mark = await request('POST', '/api/notifications/parent/mark_read', {
    cookie: loginRes.cookie, body: { notificationId: String(notif._id) }
  });
  assert.equal(mark.status, 200);

  const again = await request('GET', '/api/notifications/parent', { cookie: loginRes.cookie });
  const mine2 = (again.data.notifications || []).find(n => n._id === String(notif._id));
  assert.equal(mine2 && mine2.isRead, true, 'marking read must be recorded for this parent');
});

test('notifyParentAccounts writes parent rows, not all-school rows, and reaches email-less parents', async () => {
  await makeParent('pt_parent2');
  const { notifyParentAccounts } = require('../src/services/notify');
  const content = 'PTA meeting is on ' + Math.random().toString(36).slice(2);

  await notifyParentAccounts({
    schoolId: ctx.seeded.schoolId,
    studentIds: [ctx.seeded.studentId],
    category: 'general', type: 'system',
    title: 'PTA notice', content, link: ''
  });

  const rows = await Notification.find({ content }).lean();
  assert.ok(rows.length > 0, 'a notification row is written for the parents');
  for (const row of rows) {
    assert.equal(row.recipientType, 'parent',
      'parent rows must target the family portal, never the all-school bucket');
    assert.ok(['pt_parent1', 'pt_parent2'].includes(row.recipientId));
  }
});
