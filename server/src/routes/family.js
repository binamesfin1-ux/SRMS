const express = require('express');
const router = express.Router();
const {
  Parent, Student, Subject, Mark, Attendance, Registration,
  FamilyMessage, FamilyReport, FamilyAttentionReport
} = require('../models');
const { requireParent, requireStudent, requireAdmin, isTeacher, isRegistrar } = require('../middleware/auth');
const { makeUploader } = require('../utils/upload');
const { VOICE_MB, describeUploadError } = require('../utils/uploadLimits');
const { logAudit } = require('../services/audit');
const { deleteRejectedRegistrationAccounts } = require('../services/registrationAccounts');
const { generateForSchool } = require('../services/familyAttention');
const { passMarkFor } = require('../services/passMark');
const { getCurrentAcademicYear } = require('../services/academicYear');

const { upload: voiceUpload } = makeUploader('family', ['.mp3', '.aac', '.wav', '.ogg', '.webm', '.m4a'], VOICE_MB);

// ---------- Access rules (communication matrix) ----------
// Parent -> own linked child(ren). Student -> own family thread only.
// Teachers/directors/registrars -> any family thread (parent<->teacher,
// student<->teacher, teacher<->teacher). Student<->student is impossible
// because each thread only contains one student's family.
function tryResolveAccess(req) {
  if (req.session.portal === 'parent') {
    return { ok: true, studentIds: (req.parent.studentIds || []), isStaff: false };
  }
  if (req.session.portal === 'student') {
    return { ok: true, studentIds: [req.session.student_id], isStaff: false };
  }
  if (req.session.portal === 'admin') {
    return { ok: true, studentIds: null, isStaff: true };
  }
  return { ok: false, studentIds: [], isStaff: false };
}

function guardThread(req, res, next) {
  const access = tryResolveAccess(req);
  if (!access.ok) return res.status(403).json({ error: 'Forbidden' });
  const { studentId } = req.params;
  if (!studentId) return res.status(400).json({ error: 'Student required.' });
  if (!access.isStaff && !access.studentIds.some(s => s === studentId)) {
    return res.status(403).json({ error: 'Forbidden.' });
  }
  next();
}

async function studentDashboardQuiet(schoolId, student) {
  try {
    const passMark = await passMarkFor(schoolId, student.grade);
    const subjectFilter = { schoolId, gradeLevel: student.grade };
    if (student.grade > 10 && student.stream) subjectFilter.stream = student.stream;
    const subjects = await Subject.find(subjectFilter);
    const marks = await Mark.find({ schoolId, studentId: student.studentId });

    const rows = subjects.map(subj => {
      const s1 = marks.find(m => String(m.subjectId) === String(subj._id) && m.semester === 1);
      const s2 = marks.find(m => String(m.subjectId) === String(subj._id) && m.semester === 2);
      const v1 = s1 ? s1.score : null;
      const v2 = s2 ? s2.score : null;
      let evaluated = null;
      if (v1 !== null && v2 !== null) evaluated = (v1 + v2) / 2;
      else if (v1 !== null) evaluated = v1;
      else if (v2 !== null) evaluated = v2;
      return { name: subj.name, sem1: v1, sem2: v2, evaluated, isEes: subj.isEes };
    });
    const recorded = rows.filter(r => r.evaluated !== null);
    const overallAvg = recorded.length ? Math.round(recorded.reduce((a, r) => a + r.evaluated, 0) / recorded.length * 100) / 100 : null;
    const ees = rows.filter(r => r.isEes);
    const eesAvg = ees.length && ees.every(r => r.evaluated !== null)
      ? Math.round(ees.reduce((a, r) => a + r.evaluated, 0) / ees.length * 100) / 100 : null;
    const evaluationAvg = (student.grade >= 11 && ees.length > 0) ? eesAvg : overallAvg;
    const attDocs = await Attendance.find({ schoolId, studentId: student.studentId }).sort({ date: -1 }).limit(120);
    const attended = attDocs.filter(a => a.status !== 'absent').length;
    const attendanceRate = attDocs.length ? Math.round(attended / attDocs.length * 100) : null;
    return {
      student,
      rows,
      passMark,
      overallAvg,
      eesAvg,
      evaluationAvg,
      status: evaluationAvg != null ? (evaluationAvg >= passMark ? 'Passed' : 'Failed') : 'N/A',
      attendanceRate
    };
  } catch  {
    return { student, rows: [], evaluationAvg: null, status: 'N/A', attendanceRate: null };
  }
}

// ---------- Parent dashboard ----------
router.get('/children', requireParent, async (req, res) => {
  try {
    const studentIds = req.parent.studentIds || [];
    const students = await Student.find({ schoolId: req.session.school_id, studentId: { $in: studentIds } })
      .select('-passwordHash -resetToken -resetTokenExpiry');
    const out = [];
    for (const s of students) {
      out.push(await studentDashboardQuiet(req.session.school_id, s));
    }
    const reports = await FamilyReport.find({ schoolId: req.session.school_id, studentId: { $in: studentIds }, status: 'ready' }).sort({ createdAt: -1 });

    // A guardian whose application was rejected has no linked child yet, but
    // still needs to read the decision before choosing to remove both accounts.
    let rejection = null;
    if (req.parent.registrationId) {
      const reg = await Registration.findOne({
        _id: req.parent.registrationId,
        schoolId: req.session.school_id,
        status: 'rejected',
        accountsDeletedAt: null
      }).select('rejectionReason reviewedAt applicationNumber studentInfo.fullName');
      if (reg) {
        rejection = {
          reason: reg.rejectionReason || 'Registration rejected by the school.',
          reviewedAt: reg.reviewedAt || null,
          applicationNumber: reg.applicationNumber || '',
          studentName: (reg.studentInfo && reg.studentInfo.fullName) || ''
        };
      }
    }

    res.json({ children: out, reports, rejection });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// The guardian acknowledges the rejection notice from the Family Portal. This
// removes both the guardian account and the applicant credentials for this
// registration; the registration record keeps the reason for the school.
router.post('/acknowledge-rejection', requireParent, async (req, res) => {
  try {
    if (!req.parent.registrationId) {
      return res.status(404).json({ error: 'No rejected registration is linked to this account.' });
    }
    const reg = await Registration.findOne({
      _id: req.parent.registrationId,
      schoolId: req.session.school_id,
      status: 'rejected'
    });
    if (!reg) return res.status(404).json({ error: 'No rejected registration is linked to this account.' });

    const parentId = String(req.parent._id);
    const result = await deleteRejectedRegistrationAccounts(reg, 'parent');
    await logAudit({
      schoolId: reg.schoolId, actorType: 'parent', actorId: parentId,
      action: 'registration_accounts_deleted', targetType: 'registration', targetId: String(reg._id),
      details: { deletedBy: 'parent', parentsDeleted: result.parentsDeleted }
    }).catch(() => {});
    res.json({ ok: true, alreadyDeleted: result.alreadyDeleted });
  } catch (err) {
    console.error('[family.js] acknowledge rejection', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error' });
  }
});

// ---------- Family reports ----------
router.get('/reports', requireParent, async (req, res) => {
  try {
    const studentIds = req.parent.studentIds || [];
    const reports = await FamilyReport.find({ schoolId: req.session.school_id, studentId: { $in: studentIds } }).sort({ createdAt: -1 });
    res.json({ reports });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/reports/:studentId', requireParent, async (req, res) => {
  try {
    const access = tryResolveAccess(req);
    if (!access.studentIds.includes(req.params.studentId)) return res.status(403).json({ error: 'Forbidden.' });
    const reports = await FamilyReport.find({ schoolId: req.session.school_id, studentId: req.params.studentId }).sort({ createdAt: -1 });
    res.json({ reports });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Automatic family attention reports ----------
// System-generated flags (frequent absence, low marks, grade decline,
// unacknowledged absence) that the family should see. Each report is created
// once per (student, semester, type) so repeat runs don't spam the family.

router.get('/attention-reports', requireParent, async (req, res) => {
  try {
    const studentIds = req.parent.studentIds || [];
    const reports = await FamilyAttentionReport.find({
      schoolId: req.session.school_id,
      studentId: { $in: studentIds }
    }).sort({ createdAt: -1 }).lean();
    const students = await Student.find({
      schoolId: req.session.school_id,
      studentId: { $in: studentIds }
    }).select('studentId firstName lastName grade section stream').lean();
    const sMap = {};
    students.forEach(s => { sMap[s.studentId] = s; });
    res.json({
      reports: reports.map(r => {
        const s = sMap[r.studentId];
        return {
          ...r,
          studentName: s ? `${s.firstName} ${s.lastName}` : r.studentId,
          grade: s ? s.grade : null,
          section: s ? s.section : ''
        };
      })
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/attention-reports/:id', requireParent, async (req, res) => {
  try {
    const studentIds = req.parent.studentIds || [];
    const report = await FamilyAttentionReport.findOne({
      _id: req.params.id,
      schoolId: req.session.school_id,
      studentId: { $in: studentIds }
    }).lean();
    if (!report) return res.status(404).json({ error: 'Report not found.' });
    const student = await Student.findOne({
      schoolId: req.session.school_id,
      studentId: report.studentId
    }).select('studentId firstName lastName grade section stream').lean();
    res.json({ report: { ...report, studentName: student ? `${student.firstName} ${student.lastName}` : report.studentId } });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/attention-reports/:id/acknowledge', requireParent, async (req, res) => {
  try {
    const studentIds = req.parent.studentIds || [];
    const report = await FamilyAttentionReport.findOne({
      _id: req.params.id,
      schoolId: req.session.school_id,
      studentId: { $in: studentIds }
    });
    if (!report) return res.status(404).json({ error: 'Report not found.' });
    report.status = 'acknowledged';
    report.acknowledgedBy = req.session.username;
    report.acknowledgedAt = new Date();
    await report.save();
    await logAudit({
      schoolId: req.session.school_id, actorType: 'parent', actorId: req.session.username,
      action: 'family_attention_acknowledge', targetType: 'familyAttentionReport', targetId: String(report._id),
      details: { studentId: report.studentId, type: report.type }
    });
    res.json({ ok: true, report });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Staff side: view and (re)generate attention reports ----------

router.get('/staff/attention-reports', requireAdmin, staffOnly, async (req, res) => {
  try {
    const reports = await FamilyAttentionReport.find({ schoolId: req.session.school_id })
      .sort({ createdAt: -1 }).limit(200).lean();
    const studentIds = [...new Set(reports.map(r => r.studentId))];
    const students = await Student.find({ schoolId: req.session.school_id, studentId: { $in: studentIds } })
      .select('studentId firstName lastName grade section stream').lean();
    const sMap = {};
    students.forEach(s => { sMap[s.studentId] = s; });
    res.json({
      reports: reports.map(r => {
        const s = sMap[r.studentId];
        return {
          ...r,
          studentName: s ? `${s.firstName} ${s.lastName}` : r.studentId,
          grade: s ? s.grade : null,
          section: s ? s.section : ''
        };
      })
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/staff/attention-reports/generate', requireAdmin, staffOnly, async (req, res) => {
  try {
    const currentYear = await getCurrentAcademicYear(req.session.school_id);
    const academicYear = req.body.academicYear || (currentYear ? currentYear.name : '');
    const semester = parseInt(req.body.semester || '1', 10);
    if (![1, 2].includes(semester)) return res.status(400).json({ error: 'Semester must be 1 or 2.' });
    const created = await generateForSchool(req.session.school_id, academicYear, semester);
    await logAudit({
      schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id,
      action: 'family_attention_generate', targetType: 'familyAttentionReport', targetId: 'bulk',
      details: { academicYear, semester, count: created.length }
    });
    res.json({ ok: true, generated: created.length, reports: created });
  } catch (err) {
    console.error('[family.js] attention generate', err);
    res.status(500).json({ error: err.message || 'Failed to generate attention reports.' });
  }
});


// ---------- Messaging ----------
// GET /api/family/search — search message text in this parent's own family
// threads only. The same endpoint serves staff, who may search every thread.
router.get('/search', requireParent, async (req, res) => {
  const term = String(req.query.q || '').trim();
  if (term.length < 2) return res.json({ results: [], term });
  try {
    const studentIds = req.parent.studentIds || [];
    if (studentIds.length === 0) return res.json({ results: [], term });

    const rx = new RegExp(escapeRegExp(term), 'i');
    const matches = await FamilyMessage.find({
      schoolId: req.session.school_id,
      studentId: { $in: studentIds },
      isVoice: { $ne: true },
      content: rx
    }).sort({ createdAt: -1 }).limit(40);

    const students = await Student.find({
      schoolId: req.session.school_id, studentId: { $in: studentIds }
    }).select('studentId firstName lastName');
    const names = new Map(students.map(s => [s.studentId, `${s.firstName} ${s.lastName}`]));

    res.json({
      results: matches.map(m => ({
        _id: m._id,
        studentId: m.studentId,
        studentName: names.get(m.studentId) || m.studentId,
        senderName: m.senderName || m.senderType,
        senderType: m.senderType,
        content: m.content,
        snippet: familySnippet(m.content, term),
        createdAt: m.createdAt
      })),
      term
    });
  } catch (err) {
    console.error('[family.js] search', err);
    res.status(500).json({ error: 'Search failed' });
  }
});

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function familySnippet(content, term) {
  const text = String(content || '').replace(/\s+/g, ' ').trim();
  if (text.length <= 140) return text;
  const at = text.toLowerCase().indexOf(term.toLowerCase());
  if (at < 0) return `${text.slice(0, 140)}…`;
  const start = Math.max(0, at - 50);
  const end = Math.min(text.length, at + term.length + 80);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

router.get('/threads', requireParent, async (req, res) => {
  try {
    const studentIds = req.parent.studentIds || [];
    const students = await Student.find({ schoolId: req.session.school_id, studentId: { $in: studentIds } });
    const out = [];
    for (const s of students) {
      const last = await FamilyMessage.findOne({ schoolId: req.session.school_id, studentId: s.studentId }).sort({ createdAt: -1 });
      const unread = await FamilyMessage.countDocuments({
        schoolId: req.session.school_id, studentId: s.studentId,
        senderType: { $ne: 'parent' }, readBy: { $nin: [`parent:${req.session.username}`] }
      });
      out.push({ studentId: s.studentId, fullName: `${s.firstName} ${s.lastName}`, grade: s.grade, section: s.section, last, unread });
    }
    res.json({ threads: out });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/messages/:studentId', requireParent, guardThread, async (req, res) => {
  try {
    const messages = await FamilyMessage.find({ schoolId: req.session.school_id, studentId: req.params.studentId }).sort({ createdAt: 1 }).limit(200);
    await FamilyMessage.updateMany(
      { schoolId: req.session.school_id, studentId: req.params.studentId, senderType: { $ne: 'parent' } },
      { $addToSet: { readBy: `parent:${req.session.username}` } }
    );
    res.json({ messages });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/messages/:studentId', requireParent, guardThread, async (req, res) => {
  try {
    const { content } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: 'Message is required.' });
    const senderName = req.parent.fullName || req.session.username;
    const message = await FamilyMessage.create({
      schoolId: req.session.school_id,
      studentId: req.params.studentId,
      senderType: 'parent',
      senderId: req.session.username,
      senderName,
      content: content.trim()
    });
    const { notifyAdmins } = require('../ws');
    notifyAdmins(req.session.school_id, {
      type: 'family_message', studentId: req.params.studentId, message,
      from: 'parent', senderName
    });
    res.json({ message });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/voice/:studentId', requireParent, guardThread, voiceUpload.single('audio'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Audio file required.' });
    const durationSeconds = parseInt(req.body.durationSeconds || 0, 10) || 0;
    const message = await FamilyMessage.create({
      schoolId: req.session.school_id,
      studentId: req.params.studentId,
      senderType: 'parent',
      senderId: req.session.username,
      senderName: req.parent.fullName || req.session.username,
      content: '',
      isVoice: true,
      filePath: '/uploads/family/' + req.file.filename,
      fileName: req.file.originalname,
      durationSeconds
    });
    const { notifyAdmins } = require('../ws');
    notifyAdmins(req.session.school_id, { type: 'family_message', studentId: req.params.studentId, message, from: 'parent' });
    res.json({ message });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Admin / teacher side of the family portal ----------
// Teaching staff and the admissions office both have a Family Portal entry in
// their own workspace, so both may read threads and attention reports. The
// cafeteria manager has no family-facing duties and stays out.
function staffOnly(req, res, next) {
  if (!isTeacher(req.session) && !isRegistrar(req.session)) {
    return res.status(403).json({ error: 'Forbidden. Staff access required.' });
  }
  next();
}

// Students that have family threads, with unread counts for staff.
router.get('/staff/threads', requireAdmin, staffOnly, async (req, res) => {
  try {
    const messages = await FamilyMessage.find({ schoolId: req.session.school_id }).sort({ createdAt: -1 }).limit(500);
    const studentIds = [...new Set(messages.map(m => m.studentId))];
    const students = await Student.find({ schoolId: req.session.school_id, studentId: { $in: studentIds } })
      .select('firstName lastName studentId grade section profileImage');
    const sMap = {};
    students.forEach(s => sMap[s.studentId] = s);
    const unreadQuery = { schoolId: req.session.school_id, senderType: 'parent', readBy: { $nin: [`admin:${req.session.admin_id}`] } };
    const unreadDocs = await FamilyMessage.find(unreadQuery).select('studentId').lean();
    const unreadByStudent = {};
    unreadDocs.forEach(u => { unreadByStudent[u.studentId] = (unreadByStudent[u.studentId] || 0) + 1; });
    const threads = studentIds.map(sid => ({
      studentId: sid,
      fullName: sMap[sid] ? `${sMap[sid].firstName} ${sMap[sid].lastName}` : sid,
      grade: sMap[sid] ? sMap[sid].grade : null,
      section: sMap[sid] ? sMap[sid].section : '',
      profileImage: sMap[sid] ? sMap[sid].profileImage : '',
      last: messages.find(m => m.studentId === sid) || null,
      unread: unreadByStudent[sid] || 0
    }));
    res.json({ threads });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/staff/messages/:studentId', requireAdmin, staffOnly, async (req, res) => {
  try {
    const students = await Student.findOne({ schoolId: req.session.school_id, studentId: req.params.studentId });
    if (!students) return res.status(404).json({ error: 'Student not found' });
    const messages = await FamilyMessage.find({ schoolId: req.session.school_id, studentId: req.params.studentId }).sort({ createdAt: 1 }).limit(200);
    await FamilyMessage.updateMany(
      { schoolId: req.session.school_id, studentId: req.params.studentId, senderType: 'parent' },
      { $addToSet: { readBy: `admin:${req.session.admin_id}` } }
    );
    res.json({ student: students, messages });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/staff/messages/:studentId', requireAdmin, staffOnly, async (req, res) => {
  try {
    const { content } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: 'Message is required.' });
    const senderName = req.session.full_name || 'School';
    const message = await FamilyMessage.create({
      schoolId: req.session.school_id,
      studentId: req.params.studentId,
      senderType: 'admin',
      senderId: String(req.session.admin_id),
      senderName,
      content: content.trim()
    });
    // Notify the student (their own thread) and all linked parents.
    const { notifyStudents, notifyParents } = require('../ws');
    notifyStudents(req.session.school_id, { type: 'family_message', studentId: req.params.studentId, message, from: 'staff' }, req.params.studentId);
    const parents = await Parent.find({ schoolId: req.session.school_id, studentIds: req.params.studentId });
    parents.forEach(p => notifyParents(req.session.school_id, { type: 'family_message', studentId: req.params.studentId, message, from: 'staff' }, p.username));
    res.json({ message });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/staff/voice/:studentId', requireAdmin, staffOnly, voiceUpload.single('audio'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Audio file required.' });
    const durationSeconds = parseInt(req.body.durationSeconds || 0, 10) || 0;
    const message = await FamilyMessage.create({
      schoolId: req.session.school_id,
      studentId: req.params.studentId,
      senderType: 'admin',
      senderId: String(req.session.admin_id),
      senderName: req.session.full_name || 'School',
      content: '',
      isVoice: true,
      filePath: '/uploads/family/' + req.file.filename,
      fileName: req.file.originalname,
      durationSeconds
    });
    res.json({ message });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Student: view own family thread and leave messages for teachers/parents.
router.get('/student/messages', requireStudent, async (req, res) => {
  try {
    const messages = await FamilyMessage.find({ schoolId: req.session.school_id, studentId: req.session.student_id }).sort({ createdAt: 1 }).limit(200);
    await FamilyMessage.updateMany(
      { schoolId: req.session.school_id, studentId: req.session.student_id, senderType: { $ne: 'student' } },
      { $addToSet: { readBy: `student:${req.session.student_id}` } }
    );
    res.json({ messages });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/student/messages', requireStudent, async (req, res) => {
  try {
    const { content } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: 'Message is required.' });
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.session.student_id });
    const message = await FamilyMessage.create({
      schoolId: req.session.school_id,
      studentId: req.session.student_id,
      senderType: 'student',
      senderId: req.session.student_id,
      senderName: student ? `${student.firstName} ${student.lastName}` : req.session.student_id,
      content: content.trim()
    });
    const { notifyAdmins, notifyParents } = require('../ws');
    notifyAdmins(req.session.school_id, { type: 'family_message', studentId: req.session.student_id, message, from: 'student' });
    const parents = await Parent.find({ schoolId: req.session.school_id, studentIds: req.session.student_id });
    parents.forEach(p => notifyParents(req.session.school_id, { type: 'family_message', studentId: req.session.student_id, message, from: 'student' }, p.username));
    res.json({ message });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- AI family reports (admin generates) ----------
router.post('/staff/report/:studentId/:semester', requireAdmin, staffOnly, async (req, res) => {
  try {
    const { studentId, semester } = req.params;
    const sem = parseInt(semester, 10);
    if (![1, 2].includes(sem)) return res.status(400).json({ error: 'Invalid semester.' });
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    const currentYear = await getCurrentAcademicYear(req.session.school_id);
    const academicYear = req.query.year || student.academicYear || (currentYear ? currentYear.name : '');

    let report = await FamilyReport.findOne({ schoolId: req.session.school_id, studentId, semester: sem, academicYear });
    if (report && report.status === 'generating') {
      return res.json({ report, started: true });
    }
    if (!report) {
      report = await FamilyReport.create({ schoolId: req.session.school_id, studentId, semester: sem, academicYear, status: 'generating' });
    } else {
      report.status = 'generating';
      report.html = '';
      report.error = '';
      await report.save();
    }

    res.json({ report, started: true });
    (async () => {
      try {
        const data = await studentDashboardQuiet(req.session.school_id, student);
        const semRows = data.rows
          .map(r => ({ name: r.name, score: sem === 1 ? r.sem1 : r.sem2 }))
          .filter(r => r.score != null);
        const otherSem = sem === 1 ? 2 : 1;
        const otherAvg = (() => {
          const vals = data.rows.map(r => otherSem === 1 ? r.sem1 : r.sem2).filter(v => v != null);
          return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        })();
        let trend = 'New student / no previous semester data';
        if (otherAvg != null && data.overallAvg != null) {
          const d = Math.round((data.overallAvg - otherAvg) * 100) / 100;
          trend = d > 0 ? `improved by ${d} points vs previous semester` : d < 0 ? `declined by ${Math.abs(d)} points vs previous semester` : 'stable vs previous semester';
          if (d < 0 && sem === 2) trend += '. The system detected a decline in performance.';
        }
        const { generateFamilyReport, getUserPreferredModel } = require('../services/ai');
        const model = (await getUserPreferredModel(req.session)) || undefined;
        const html = await generateFamilyReport({
          studentName: `${student.firstName} ${student.lastName}`,
          semester: sem,
          academicYear,
          subjects: semRows,
          average: data.overallAvg,
          passMark: data.passMark,
          attendanceRate: data.attendanceRate,
          trend,
          model
        });
        if (!html) throw new Error('AI could not generate the report (BnexusAI offline).');
        report.status = 'ready';
        report.html = html;
        await report.save();
      } catch (e) {
        report.status = 'failed';
        report.error = e.message || 'Generation failed';
        await report.save();
      }
    })();

    await logAudit({ schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'family_report_generate', targetType: 'report', targetId: String(report._id), details: { studentId, semester: sem } });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/staff/reports', requireAdmin, staffOnly, async (req, res) => {
  try {
    const reports = await FamilyReport.find({ schoolId: req.session.school_id }).sort({ createdAt: -1 }).limit(100);
    const studentIds = [...new Set(reports.map(r => r.studentId))];
    const students = await Student.find({ schoolId: req.session.school_id, studentId: { $in: studentIds } }).select('firstName lastName studentId grade section');
    const sMap = {};
    students.forEach(s => sMap[s.studentId] = s);
    res.json({ reports: reports.map(r => ({ ...r.toObject(), studentName: sMap[r.studentId] ? `${sMap[r.studentId].firstName} ${sMap[r.studentId].lastName}` : r.studentId })) });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Voice notes are rejected by multer before the route body runs, so without this
  // an oversized recording produced a bare 500 rather than a size complaint.
router.use((err, req, res, next) => {
  const uploadError = describeUploadError(err, VOICE_MB);
  if (!uploadError) return next(err);
  res.status(413).json({ error: uploadError });
});

module.exports = router;