const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { School, Admin, Student, SchoolRequest, Subscription, AuditLog, Mark } = require('../models');
const { requireSuperAdmin } = require('../middleware/auth');
const { logAudit } = require('../services/audit');

// Everything the Platform Owner dashboard renders, in one request. The page used
// to make several calls and had no platform-wide counts at all, so the owner had
// no numbers to act on. Kept to a single round trip so the view never renders
// half-populated.
router.get('/stats', requireSuperAdmin, async (req, res) => {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [schools, pendingRequests, studentCounts, staffCount, subs] = await Promise.all([
      School.find().sort({ createdAt: -1 }),
      SchoolRequest.countDocuments({ status: 'pending' }),
      Student.aggregate([{ $group: { _id: '$schoolId', count: { $sum: 1 } } }]),
      Admin.countDocuments({}),
      Subscription.find()
    ]);

    const studentsBy = Object.fromEntries(studentCounts.map((s) => [String(s._id), s.count]));
    const subBySchool = Object.fromEntries(subs.map((s) => [String(s.schoolId), s]));

    const decorated = schools.map((s) => {
      const sub = subBySchool[String(s._id)];
      return {
        _id: s._id,
        name: s.name,
        isPremium: !!s.isPremium,
        suspended: !!s.suspended,
        createdAt: s.createdAt,
        students: studentsBy[String(s._id)] || 0,
        subscriptionStatus: sub ? sub.status : 'inactive'
      };
    });

    // Six-month signup trend for the dashboard sparkline.
    const trend = [];
    for (let i = 5; i >= 0; i -= 1) {
      const start = new Date();
      start.setMonth(start.getMonth() - i, 1);
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setMonth(end.getMonth() + 1);
      trend.push({
        label: start.toLocaleString('en', { month: 'short' }),
        total: schools.filter((s) => s.createdAt >= start && s.createdAt < end).length
      });
    }

    // `.lean()` is essential here: rest-spreading a Mongoose document copies its
    // internals (`_doc`), which would keep adminPasswordHash in the response.
    const requests = await SchoolRequest.find().sort({ createdAt: -1 }).lean().then((rows) =>
      rows.map(({ adminPasswordHash: _hash, ...safe }) => safe)
    );

    res.json({
      stats: {
        schools: schools.length,
        premium: decorated.filter((s) => s.isPremium).length,
        free: decorated.filter((s) => !s.isPremium).length,
        suspended: decorated.filter((s) => s.suspended).length,
        subscribing: decorated.filter((s) => s.subscriptionStatus === 'active' || s.subscriptionStatus === 'approaching_due').length,
        students: studentCounts.reduce((sum, s) => sum + s.count, 0),
        staff: staffCount,
        pendingRequests,
        newSchools30d: schools.filter((s) => s.createdAt >= thirtyDaysAgo).length
      },
      schools: decorated,
      requests,
      trend
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/schools', requireSuperAdmin, async (req, res) => {
  const schools = await School.find().sort({ createdAt: -1 });
  res.json({ schools });
});

router.post('/school', requireSuperAdmin, async (req, res) => {
  const { name } = req.body;
  try {
    if (!name) return res.status(400).json({ error: 'School name required.' });
    const school = await School.create({ name });
    await logAudit({
      schoolId: school._id, actorType: 'superadmin', actorId: req.session.super_admin_id,
      action: 'school_create', targetType: 'school', targetId: String(school._id),
      details: { name: school.name }
    });
    res.json({ school });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Deleting a school only removes the School row. Every other collection holds
// schoolId references, so a blind delete would orphan a decade of academic
// records with no way to recover them. Refuse while dependents exist and point
// the owner at suspension; allow an explicit `confirm=true` for the rare case of
// tearing down a school that was set up by mistake.
router.delete('/school/:id', requireSuperAdmin, async (req, res) => {
  try {
    const school = await School.findById(req.params.id);
    if (!school) return res.status(404).json({ error: 'Not found' });

    const [students, staff, subscriptions, marks] = await Promise.all([
      Student.countDocuments({ schoolId: school._id }),
      Admin.countDocuments({ schoolId: school._id }),
      Subscription.countDocuments({ schoolId: school._id }),
      Mark.countDocuments({ schoolId: school._id })
    ]);
    const dependents = { students, staff, subscriptions, marks };

    if ((students || staff || subscriptions || marks) && req.body?.confirm !== true) {
      return res.status(409).json({
        error: 'This school still holds records and cannot be deleted.',
        dependents,
        hint: 'Suspend the school to disable it safely, or resend with confirm=true to delete its students, staff and billing history permanently.'
      });
    }

    if (req.body?.confirm === true) {
      await Promise.all([
        Student.deleteMany({ schoolId: school._id }),
        Admin.deleteMany({ schoolId: school._id }),
        Subscription.deleteMany({ schoolId: school._id }),
        Mark.deleteMany({ schoolId: school._id })
      ]);
    }

    // Capture the name before it is gone so the trail stays readable.
    const deletedName = school.name;
    await School.deleteOne({ _id: school._id });
    await logAudit({
      schoolId: school._id, actorType: 'superadmin', actorId: req.session.super_admin_id,
      action: 'school_delete', targetType: 'school', targetId: String(school._id),
      details: { name: deletedName }
    });
    res.json({ ok: true, cascaded: req.body?.confirm === true, dependents });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/director', requireSuperAdmin, async (req, res) => {
  const { schoolId, username, fullName, password } = req.body;
  try {
    const school = await School.findById(schoolId);
    if (!school) return res.status(404).json({ error: 'School not found' });
    const dup = await Admin.findOne({ schoolId, username });
    if (dup) return res.status(400).json({ error: 'Username already exists in this school.' });
    const admin = await Admin.create({
      schoolId, username, fullName, passwordHash: await bcrypt.hash(password, 10), role: 'admin'
    });
    await logAudit({
      schoolId: school._id, actorType: 'superadmin', actorId: req.session.super_admin_id,
      action: 'director_create', targetType: 'admin', targetId: String(admin._id),
      details: { username: admin.username, fullName: admin.fullName, schoolName: school.name }
    });
    res.json({ admin });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- School access requests ----------
router.get('/school-requests', requireSuperAdmin, async (req, res) => {
  const requests = await SchoolRequest.find().sort({ createdAt: -1 });
  res.json({ requests: requests.map(r => {
    const { adminPasswordHash: _adminPasswordHash, ...safe } = r.toObject();
    return safe;
  }) });
});

// Approve a pending request -> create the School + its director admin.
router.post('/school-requests/:id/approve', requireSuperAdmin, async (req, res) => {
  try {
    const request = await SchoolRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found' });
    if (request.status !== 'pending') return res.status(400).json({ error: 'Request is no longer pending.' });
    if (request.schoolId) {
      return res.status(400).json({ error: 'This request was already approved.' });
    }

    const requestedPassword = request.adminPasswordHash || (await bcrypt.hash('ChangeMe@123', 10));

    const school = await School.create({ name: request.schoolName });
    const admin = await Admin.create({
      schoolId: school._id,
      username: request.adminUsername,
      fullName: request.adminFullName,
      passwordHash: requestedPassword,
      role: 'admin'
    });

    request.status = 'approved';
    request.reviewedBy = req.session.username;
    request.reviewedAt = new Date();
    request.schoolId = school._id;
    await request.save();

    await logAudit({ schoolId: school._id, actorType: 'superadmin', actorId: req.session.super_admin_id, action: 'school_request_approved', targetType: 'school', targetId: String(school._id) });

    res.json({ school, admin, request });
  } catch (err) {
    console.error('[superadmin.js] approve error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Dismiss (reject) a pending request.
router.post('/school-requests/:id/reject', requireSuperAdmin, async (req, res) => {
  try {
    const request = await SchoolRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found' });
    request.status = 'rejected';
    request.reviewedBy = req.session.username;
    request.reviewedAt = new Date();
    await request.save();
    // No school exists yet for a rejected request, so the trail is anchored on
    // the request itself.
    if (request.schoolId) {
      await logAudit({
        schoolId: request.schoolId, actorType: 'superadmin', actorId: req.session.super_admin_id,
        action: 'school_request_rejected', targetType: 'schoolRequest', targetId: String(request._id),
        details: { schoolName: request.schoolName }
      });
    }
    res.json({ request });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Audit trail ----------
//
// AuditLog entries were only ever written, never read: nothing in the app could
// show them. This exposes them cross-school to the platform owner, with the
// school name resolved so the list is readable rather than a wall of ObjectIds.
router.get('/audit', requireSuperAdmin, async (req, res) => {
  try {
    const { schoolId, action, actorType, days } = req.query;
    const filter = {};
    if (schoolId) filter.schoolId = schoolId;
    if (actorType) filter.actorType = actorType;
    if (action) filter.action = action;
    if (days) {
      const span = Math.min(365, Math.max(1, Number(days) || 0));
      if (span) filter.createdAt = { $gte: new Date(Date.now() - span * 86400000) };
    }

    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 150));

    const [entries, total, actions] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      AuditLog.countDocuments(filter),
      AuditLog.distinct('action')
    ]);

    const schoolIds = [...new Set(entries.map((e) => String(e.schoolId)))];
    const schools = await School.find({ _id: { $in: schoolIds } }).select('name').lean();
    const nameBy = Object.fromEntries(schools.map((s) => [String(s._id), s.name]));

    res.json({
      entries: entries.map((e) => ({ ...e, schoolName: nameBy[String(e.schoolId)] || null })),
      total,
      limit,
      actions: actions.sort()
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
