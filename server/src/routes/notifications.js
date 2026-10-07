const express = require('express');
const router = express.Router();
const { Notification, StudentWarning, TeacherAssignment, FamilyMessage, Student } = require('../models');
const { requireStudent, requireAdmin, requireParent } = require('../middleware/auth');

// audience codes a user can be matched against
function studentAudiences(student) {
  const codes = ['all_students'];
  if (student && student.grade != null) codes.push(`grade_${student.grade}`);
  return codes;
}

async function adminAudiences(session) {
  const codes = ['all_teachers', 'admin'];
  const role = session.role;
  if (role === 'admin' || role === 'director') codes.push('school_admin');
  if (role === 'homeroom_teacher' || role === 'subject_teacher' || role === 'admin') codes.push(`${role}_teachers`);
  if (session.homeroom_grade != null) codes.push(`grade_${session.homeroom_grade}`);
  // Include assignment-based roles in case session lacks them.
  try {
    const assignments = await TeacherAssignment.find({ adminId: session.admin_id, schoolId: session.school_id });
    for (const a of assignments) {
      codes.push(a.assignmentType === 'homeroom' ? 'homeroom_teachers' : 'subject_teachers');
      if (a.gradeLevel != null) codes.push(`grade_${a.gradeLevel}`);
    }
  } catch  { /* non-fatal */ }
  return codes;
}

// Does this notification apply to the given user (audiences map + recipientId)?
function matches(notif, myId, myAudiences) {
  if (notif.recipientId && notif.recipientId !== myId) return false;
  if (!notif.recipientId) {
    // group / broadcast notification
    if (notif.audiences && notif.audiences.length) {
      return myAudiences.some(a => notif.audiences.includes(a));
    }
    // legacy: a non-targeted student notification = broadcast to all students
    return true;
  }
  return true;
}

function visibleQuery(recipientType) {
  return { $or: [{ recipientType }, { recipientType: 'all' }] };
}

function applyTargetFilter(notifications, myId, myAudiences) {
  return notifications.filter(n => matches(n, myId, myAudiences));
}

// ---------------- Students ----------------
router.get('/', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  const limit = Math.min(parseInt(req.query.limit) || 50, 200);
  const offset = parseInt(req.query.offset) || 0;
  try {
    const student = await require('mongoose').model('Student').findOne({ schoolId: school_id, studentId: student_id }).lean();
    const myAudiences = studentAudiences(student);
    const q = { schoolId: school_id, ...visibleQuery('student') };
    let all = await Notification.find(q)
      .sort({ createdAt: -1 })
      // offset/limit applied after filtering for target-specific reads
      .lean();
    all = applyTargetFilter(all, student_id, myAudiences);
    const total = all.length;
    const notifications = all.slice(offset, offset + limit);
    notifications.forEach(n => {
      n.isRead = n.readBy && n.readBy.includes(student_id);
      delete n.readBy;
      delete n.audiences;
      delete n.recipientType;
    });
    const unreadWarnings = await StudentWarning.find({ schoolId: school_id, studentId: student_id, isRead: false });
    const unreadCount = notifications.filter(n => !n.isRead).length + unreadWarnings.length;
    res.json({ notifications, unreadWarnings, unreadCount, total });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------------- Admins & Teachers ----------------
router.get('/admin', requireAdmin, async (req, res) => {
  const { school_id, admin_id } = req.session;
  const limit = Math.min(parseInt(req.query.limit) || 50, 200);
  const offset = parseInt(req.query.offset) || 0;
  try {
    const myAudiences = await adminAudiences(req.session);
    const q = { schoolId: school_id, ...visibleQuery('admin') };
    let all = await Notification.find(q).sort({ createdAt: -1 }).lean();
    all = applyTargetFilter(all, String(admin_id), myAudiences);
    const total = all.length;
    const notifications = all.slice(offset, offset + limit);
    notifications.forEach(n => {
      n.isRead = n.readBy && n.readBy.includes(String(admin_id));
      delete n.readBy;
      delete n.audiences;
      delete n.recipientType;
    });
    const unreadCount = notifications.filter(n => !n.isRead).length;
    res.json({ notifications, unreadWarnings: [], unreadCount, total });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------------- Mark read (students) ----------------
router.post('/mark_read', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  const { notificationId, warningId } = req.body || {};
  try {
    if (notificationId) {
      await Notification.updateOne({ _id: notificationId, schoolId: school_id }, { $addToSet: { readBy: student_id } });
    }
    if (warningId) {
      await StudentWarning.updateOne({ _id: warningId, studentId: student_id }, { isRead: true });
    }
    if (!notificationId && !warningId) {
      const student = await require('mongoose').model('Student').findOne({ schoolId: school_id, studentId: student_id }).lean();
      const myAudiences = studentAudiences(student);
      const q = { schoolId: school_id, ...visibleQuery('student') };
      let all = await Notification.find(q).lean();
      all = applyTargetFilter(all, student_id, myAudiences);
      await Notification.updateMany({ _id: { $in: all.map(n => n._id) } }, { $addToSet: { readBy: student_id } });
      await StudentWarning.updateMany({ schoolId: school_id, studentId: student_id }, { isRead: true });
    }
    res.json({ ok: true });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------------- Parents: family message threads with unread counts ----------------
router.get('/parent', requireParent, async (req, res) => {
  const school_id = req.session.school_id;
  const parentKey = `parent:${req.session.username}`;
  try {
    const studentIds = req.parent.studentIds || [];
    const students = await Student.find({ schoolId: school_id, studentId: { $in: studentIds } }).select('studentId firstName lastName grade section');
    const notifications = [];
    let unreadCount = 0;
    for (const s of students) {
      const unread = await FamilyMessage.countDocuments({
        schoolId: school_id, studentId: s.studentId,
        senderType: { $ne: 'parent' }, readBy: { $nin: [parentKey] }
      });
      const last = await FamilyMessage.findOne({ schoolId: school_id, studentId: s.studentId }).sort({ createdAt: -1 });
      unreadCount += unread;
      notifications.push({
        _id: `family_${s.studentId}`, title: `Messages · ${s.firstName} ${s.lastName}`,
        content: last ? (last.isVoice ? 'New voice message' : last.content || 'New message') : 'View your family messages',
        isRead: unread === 0, type: 'family', schoolId: school_id,
        studentId: s.studentId, createdAt: last ? last.createdAt : s.createdAt
      });
    }
    res.json({ notifications, unreadWarnings: [], unreadCount, total: notifications.length });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------------- Mark read (admins & teachers) ----------------
router.post('/admin/mark_read', requireAdmin, async (req, res) => {
  const { school_id, admin_id } = req.session;
  const { notificationId } = req.body || {};
  try {
    if (notificationId) {
      await Notification.updateOne({ _id: notificationId, schoolId: school_id }, { $addToSet: { readBy: String(admin_id) } });
    } else {
      const myAudiences = await adminAudiences(req.session);
      const q = { schoolId: school_id, ...visibleQuery('admin') };
      let all = await Notification.find(q).lean();
      all = applyTargetFilter(all, String(admin_id), myAudiences);
      await Notification.updateMany({ _id: { $in: all.map(n => n._id) } }, { $addToSet: { readBy: String(admin_id) } });
    }
    res.json({ ok: true });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
