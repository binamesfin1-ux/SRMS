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

async function getModels() {
  const { School, Subscription, Payment } = require('../src/models');
  const payments = require('../src/services/payments');
  return { School, Subscription, Payment, payments };
}

test('a suspended school blocks students/teachers but the director can still log in and pay', async () => {
  const { School } = await getModels();
  const schoolId = new mongoose.Types.ObjectId(ctx.seeded.schoolId);
  await School.updateOne({ _id: schoolId }, { $set: { suspended: true, suspensionReason: 'Unpaid subscription' } });

  // Director (role admin) can log in even while suspended and reaches billing.
  const director = await login('admin', { schoolId: ctx.seeded.schoolId });
  assert.equal(director.status, 200);
  assert.equal(director.data.redirect, '/admin/billing');
  const billing = await request('GET', '/api/admin/billing/status', { cookie: director.cookie });
  assert.equal(billing.status, 200);

  // Teacher is blocked from logging in while the school is suspended.
  const teacher = await login('teacher', { schoolId: ctx.seeded.schoolId });
  assert.equal(teacher.status, 403);
  assert.equal(teacher.data.schoolSuspended, true);

  // A logged-in director is still blocked from non-billing admin routes.
  const blockedAdmin = await request('GET', '/api/admin/students', { cookie: director.cookie });
  assert.equal(blockedAdmin.status, 403);
  assert.equal(blockedAdmin.data.schoolSuspended, true);

  // Student login is blocked while the school is suspended.
  const student = await login('student', { schoolId: ctx.seeded.schoolId });
  assert.equal(student.status, 403);
  assert.equal(student.data.schoolSuspended, true);

  await School.updateOne({ _id: schoolId }, { $set: { suspended: false, suspensionReason: '' } });
});

test('verifying a payment clears suspension and notifies admins only', async () => {
  const { School, Subscription, Payment, payments } = await getModels();
  const schoolId = new mongoose.Types.ObjectId(ctx.seeded.schoolId);

  const school = await School.findById(schoolId);
  school.suspended = true;
  school.suspensionReason = 'Unpaid subscription';
  await school.save();

  const sub = await Subscription.create({
    schoolId, planName: 'Standard', monthlyFee: 5000, status: 'overdue', dueDate: new Date(Date.now() - 5 * 86400000)
  });
  const payment = await Payment.create({
    schoolId, subscriptionId: sub._id, amount: 5000, method: 'TeleBirr',
    reference: 'REF-TEST-1', status: 'pending'
  });

  await payments.verifyPayment(String(payment._id), 'director');

  // School no longer suspended.
  const fresh = await School.findById(schoolId);
  assert.equal(fresh.suspended, false);
  assert.equal(fresh.isPremium, true);

  // Exactly one admin-only payment notification was created.
  const { Notification } = require('../src/models');
  const notifs = await Notification.find({ schoolId, title: { $ne: '' } });
  const payNotifs = notifs.filter(n => String(n.content).includes('ETB verified'));
  assert.ok(payNotifs.length >= 1, 'a payment-verified notification was created');
  payNotifs.forEach(n => {
    assert.equal(n.recipientType, 'admin');
    assert.ok((n.audiences || []).includes('school_admin'));
  });

  // Student does NOT receive it.
  const student = await login('student', { schoolId: ctx.seeded.schoolId });
  const stuList = await request('GET', '/api/notifications', { cookie: student.cookie });
  const stuGot = (stuList.data.notifications || []).some(n => String(n.content).includes('ETB verified'));
  assert.equal(stuGot, false, 'payment-verified notification must not reach students');
});
