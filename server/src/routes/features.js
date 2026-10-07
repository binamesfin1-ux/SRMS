const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { Student, Mark, Subject, Attendance, TimetableEntry, Assignment, AssignmentSubmission, SchoolEvent, Admin, TeacherAssignment } = require('../models');
const { requireAdmin, requireStudent, requirePermission, isDirector, isHomeroomTeacher } = require('../middleware/auth');
const { PERMISSIONS } = require('../auth/permissions');
const { logAudit } = require('../services/audit');

// The schedule, the homework and the school calendar are three of the areas that
// used to sit behind a bare `requireAdmin`, which meant any staff account -- the
// registrar included -- could rewrite another department's timetable or delete
// somebody's homework. Each write below now names the capability it needs.
//
// Ownership is enforced separately from the capability, and the two answer
// different questions. `requirePermission` asks "may this ROLE do this at
// all?"; the ownership check asks "may this PERSON touch THIS record?". A
// teacher holds assignments.manage, but that must not let them delete a
// colleague's homework, so create/grade/delete re-check the author.
function isOwnRecord(record, session) {
  if (!record) return false;
  if (isDirector(session)) return true;
  if ((session.liveRole || session.role) === 'academics') return true;
  return String(record.assignedById || '') === String(session.admin_id || '');
}

const ASSIGN_ALLOWED_EXT = ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.txt', '.zip', '.jpg', '.jpeg', '.png', '.webp', '.gif'];
const ASSIGN_MAX_SIZE = 20 * 1024 * 1024;
const ASSIGN_UPLOAD_DIR = path.resolve(__dirname, '..', '..', 'uploads', 'assignments');
fs.mkdirSync(ASSIGN_UPLOAD_DIR, { recursive: true });
const assignStorage = multer.diskStorage({
  destination: ASSIGN_UPLOAD_DIR,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const rand = crypto.randomBytes(16).toString('hex');
    cb(null, `assign_${Date.now()}_${rand}${ext}`);
  }
});
const assignUpload = multer({
  storage: assignStorage,
  limits: { fileSize: ASSIGN_MAX_SIZE },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ASSIGN_ALLOWED_EXT.includes(ext)) return cb(new Error('File type not allowed'));
    cb(null, true);
  }
});
const assignUploadMw = assignUpload.single('file');

const DAYS_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// ---------------- Attendance ----------------

// Attendance can only be MARKED by homeroom teachers for their assigned classes.
// Directors/admins have read-only access (can view all classes but not alter).
// Subject teachers and registrars have no attendance access.
//
// This answers "which classes may this person touch"; the capability itself is
// now declared on the route via ATTENDANCE_VIEW / ATTENDANCE_RECORD, which is
// granted to exactly the director and the homeroom teacher. Keeping the role
// test here as well would be duplication -- the scope calculation below is about
// *which* classes, not *whether at all*.
async function attendanceScope(req) {
  if (isDirector(req.session) || req.session.role === 'admin') {
    return { readOnly: true, unrestricted: true, scopes: [] };
  }
  if (isHomeroomTeacher(req.session)) {
    const assignments = await TeacherAssignment.find({
      schoolId: req.session.school_id, adminId: req.session.admin_id, assignmentType: 'homeroom'
    }).lean();
    const scopes = assignments.map(a => `${a.gradeLevel}|${a.section || ''}`);
    return { readOnly: false, unrestricted: false, scopes };
  }
  // Subject teachers, registrars, etc. — no attendance access
  return { readOnly: true, unrestricted: false, scopes: [] };
}

function inScope(student, scope) {
  return scope.unrestricted || scope.scopes.includes(`${student.grade}|${student.section || ''}`);
}

router.get('/attendance/class', requireAdmin, requirePermission(PERMISSIONS.ATTENDANCE_VIEW), async (req, res) => {
  const { school_id } = req.session;
  const { date, grade, section } = req.query;
  try {
    const scope = await attendanceScope(req);
    // Defence in depth: if the permission matrix and attendanceScope ever drift
    // apart, refuse rather than serve a register to the wrong role. A teacher
    // who holds no homeroom assignment has nothing to mark and no business
    // reading the register.
    if (!scope.unrestricted && scope.scopes.length === 0) {
      return res.status(403).json({ error: 'No homeroom class is assigned to you, so there is no register to show.' });
    }
    const filter = { schoolId: school_id };
    if (grade) filter.grade = Number(grade);
    if (section) filter.section = section;
    const students = await Student.find(filter).sort({ studentId: 1 });
    let records = [];
    if (date) records = await Attendance.find({ schoolId: school_id, date });
    const recordMap = {};
    records.forEach(r => { recordMap[r.studentId] = r.status; });
    const reasonMap = {};
    records.forEach(r => { reasonMap[r.studentId] = r.reason; });
    res.json({
      students: students.map(s => ({
        _id: s._id, studentId: s.studentId, firstName: s.firstName, lastName: s.lastName,
        grade: s.grade, section: s.section, stream: s.stream || '',
        canMark: scope.readOnly ? false : inScope(s, scope)
      })),
      statuses: recordMap,
      reasons: reasonMap,
      readOnly: scope.readOnly,
      restricted: !scope.unrestricted && !scope.readOnly,
      allowedScopes: scope.scopes
    });
  } catch (err) {
    console.error('[features] attendance class:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/attendance/mark', requireAdmin, requirePermission(PERMISSIONS.ATTENDANCE_RECORD), async (req, res) => {
  const { school_id } = req.session;
  const { date, records } = req.body;
  try {
    if (!date || !Array.isArray(records)) return res.status(400).json({ error: 'Date and records required.' });
    // The permission above already limits this to the homeroom teacher, but the
    // director reading a register must not be able to write to it, and that is a
    // deliberate rule rather than an accident of role assignment -- so it is
    // stated here too.
    if (isDirector(req.session) || req.session.role === 'admin') {
      return res.status(403).json({ error: 'Directors have read-only access to attendance. Only homeroom teachers can mark it.' });
    }
    if (!isHomeroomTeacher(req.session)) {
      return res.status(403).json({ error: 'Only homeroom teachers can mark attendance.' });
    }
    const studentIds = records.map(r => r.studentId).filter(Boolean);
    const students = await Student.find({ schoolId: school_id, studentId: { $in: studentIds } }).select('studentId grade section');
    const scope = await attendanceScope(req);
    if (!scope.unrestricted) {
      const blocked = records.filter(r => {
        const s = students.find(x => x.studentId === r.studentId);
        return !s || !scope.scopes.includes(`${s.grade}|${s.section || ''}`);
      });
      if (blocked.length) {
        return res.status(403).json({ error: `You can only mark attendance for your assigned homeroom class(es). Blocked: ${blocked.slice(0, 5).map(b => b.studentId).join(', ')}` });
      }
    }
    // A record is only accepted for a status the system actually knows. Without
    // this, an unexpected string lands in Attendance and is silently excluded
    // from every percentage by the aggregations, which then quietly overstate
    // attendance rather than failing loudly.
    const KNOWN_STATUSES = new Set(['present', 'absent', 'late', 'excused', 'granted_leave', 'approved_absence']);
    const badStatus = records.find(r => r.status && !KNOWN_STATUSES.has(r.status));
    if (badStatus) {
      return res.status(400).json({ error: `"${badStatus.status}" is not a known attendance status.` });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
      return res.status(400).json({ error: 'Date must be in YYYY-MM-DD format.' });
    }
    const ops = [];
    for (const r of records) {
      if (!r.studentId || !r.status) continue;
      ops.push({
        updateOne: {
          filter: { schoolId: school_id, studentId: r.studentId, date },
          update: { $set: { schoolId: school_id, studentId: r.studentId, date, status: r.status, reason: r.reason || '', recordedByType: 'homeroom_teacher', recordedById: String(req.session.admin_id) } },
          upsert: true
        }
      });
    }
    if (ops.length) await Attendance.bulkWrite(ops);
    // Reflect approved-leave/absence requests for this date if now marked present.
    if (ops.length) {
      try {
        const { AbsenceRequest } = require('../models');
        const affected = records.filter(r => r.status === 'present').map(r => r.studentId);
        if (affected.length) {
          await AbsenceRequest.updateMany(
            { schoolId: school_id, status: 'approved', studentId: { $in: affected }, fromDate: { $lte: date }, toDate: { $gte: date } },
            { $addToSet: { attendanceReflected: date } }
          );
        }
      } catch  { /* non-fatal */ }
    }
    await logAudit({ schoolId: school_id, actorType: 'homeroom_teacher', actorId: req.session.admin_id, action: 'attendance_mark', targetType: 'attendance', details: { date, count: ops.length } });
    res.json({ saved: ops.length, date });
  } catch (err) {
    console.error('[features] attendance mark:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/attendance', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const records = await Attendance.find({ schoolId: school_id, studentId: student_id }).sort({ date: -1 }).limit(120);
    const total = records.length;
    const counts = { present: 0, absent: 0, late: 0, excused: 0, granted_leave: 0, approved_absence: 0 };
    records.forEach(r => { if (counts[r.status] !== undefined) counts[r.status]++; });
    const attended = counts.present + counts.late + counts.excused + counts.granted_leave + counts.approved_absence;
    const rate = total > 0 ? Math.round((attended / total) * 100) : null;
    res.json({ records, summary: { total, ...counts, attendanceRate: rate } });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------------- Timetable ----------------
router.get('/timetable', requireStudent, async (req, res) => {
  const { school_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: req.session.student_id });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    const entries = await TimetableEntry.find({
      schoolId: school_id,
      gradeLevel: student.grade,
      section: student.section || ''
    }).sort({ day: 1, period: 1 });
    const grid = {};
    DAYS_EN.forEach((d, i) => { grid[i] = entries.filter(e => e.day === (i + 1)); });
    res.json({ grid, days: DAYS_EN, periods: [...new Set(entries.map(e => e.period))].sort((a, b) => a - b) });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/timetable/admin', requireAdmin, requirePermission(PERMISSIONS.TIMETABLE_VIEW), async (req, res) => {
  const { school_id } = req.session;
  const { grade, section } = req.query;
  try {
    const filter = { schoolId: school_id };
    if (grade) filter.gradeLevel = Number(grade);
    if (section) filter.section = section;
    const entries = await TimetableEntry.find(filter).sort({ day: 1, period: 1 });
    res.json({ entries });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Teachers available for the timetable dropdown: admins assigned to subjects,
// plus any admins whose role is teaching, de-duplicated by admin.
router.get('/timetable/teachers', requireAdmin, requirePermission(PERMISSIONS.TIMETABLE_VIEW), async (req, res) => {
  const { school_id } = req.session;
  try {
    const assignments = await TeacherAssignment.find({ schoolId: school_id, assignmentType: 'subject' }).select('adminId');
    const admins = await Admin.find({ schoolId: school_id }).select('fullName role username');
    const seen = new Set();
    const teachers = [];
    // Prefer assignment order, then any teaching-role admins.
    for (const a of assignments) {
      const adm = admins.find(x => String(x._id) === String(a.adminId));
      if (adm && !seen.has(String(adm._id))) {
        seen.add(String(adm._id));
        teachers.push({ _id: String(adm._id), name: adm.fullName || adm.username });
      }
    }
    // Included roles: any admin who can teach a class (teachers, homeroom
    // teachers, directors). Directors are included so they can assign coverage.
    const TEACHING_ROLES = ['teacher', 'homeroom_teacher', 'staff', 'admin', 'director'];
    for (const a of admins) {
      if (TEACHING_ROLES.includes(a.role) && !seen.has(String(a._id))) {
        seen.add(String(a._id));
        teachers.push({ _id: String(a._id), name: a.fullName || a.username });
      }
    }
    res.json({ teachers });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/timetable', requireAdmin, requirePermission(PERMISSIONS.TIMETABLE_EDIT), async (req, res) => {
  const { school_id } = req.session;
  const { gradeLevel, section, day, period, subjectId, subjectName, teacherName, room } = req.body;
  try {
    if (!gradeLevel || !day || !period) return res.status(400).json({ error: 'Grade, day and period are required.' });
    const doc = {
      schoolId: school_id,
      gradeLevel: Number(gradeLevel),
      section: section || '',
      day: Number(day),
      period: Number(period),
      subjectId: subjectId || null,
      subjectName: subjectName || '',
      teacherName: teacherName || '',
      room: room || ''
    };
    const entry = await TimetableEntry.findOneAndUpdate(
      { schoolId: school_id, gradeLevel: doc.gradeLevel, section: doc.section, day: doc.day, period: doc.period },
      { $set: doc }, { returnDocument: 'after', upsert: true }
    );
    res.json({ entry });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Deleting a slot is a curriculum edit. Scoped by school AND permission: the
// schoolId in the filter is what stops one school clearing another's timetable,
// which a bare findOneAndDelete(_id) would not.
router.delete('/timetable/:id', requireAdmin, requirePermission(PERMISSIONS.TIMETABLE_EDIT), async (req, res) => {
  const removed = await TimetableEntry.findOneAndDelete({ _id: req.params.id, schoolId: req.session.school_id });
  if (!removed) return res.status(404).json({ error: 'Timetable slot not found' });
  res.json({ ok: true });
});

// ---------------- Assignments ----------------
router.get('/assignments/admin', requireAdmin, requirePermission(PERMISSIONS.ASSIGNMENTS_VIEW), async (req, res) => {
  const list = await Assignment.find({ schoolId: req.session.school_id }).sort({ createdAt: -1 });
  res.json({ assignments: list });
});

router.post('/assignments', requireAdmin, requirePermission(PERMISSIONS.ASSIGNMENTS_MANAGE), assignUploadMw, async (req, res) => {
  const { school_id } = req.session;
  const { title, description, subjectId, subjectName, gradeLevel, section, dueDate, maxScore } = req.body;
  try {
    if (!title) return res.status(400).json({ error: 'Title required.' });
    const admin = await Admin.findById(req.session.admin_id);
    const filePath = req.file ? `/uploads/assignments/${req.file.filename}` : (req.body.filePath || '');
    const fileName = req.file ? req.file.originalname : (req.body.fileName || '');
    const assignment = await Assignment.create({
      schoolId: school_id, title, description: description || '',
      subjectId: subjectId || null, subjectName: subjectName || '',
      gradeLevel: gradeLevel || null, section: section || '',
      dueDate: dueDate || null, maxScore: maxScore || 100,
      filePath, fileName,
      assignedByType: 'admin', assignedById: String(req.session.admin_id),
      assignedByName: admin ? admin.fullName : 'Staff'
    });
    res.json({ assignment });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete, and everything below it, check the author as well as the role: a
// teacher may remove their own homework, but not a colleague's. The submission
// rows go with it, and only once the assignment is confirmed to exist -- the
// previous code deleted submissions for an id that might belong to no one.
router.delete('/assignments/:id', requireAdmin, requirePermission(PERMISSIONS.ASSIGNMENTS_MANAGE), async (req, res) => {
  const assignment = await Assignment.findOne({ _id: req.params.id, schoolId: req.session.school_id });
  if (!assignment) return res.status(404).json({ error: 'Assignment not found' });
  if (!isOwnRecord(assignment, req.session)) {
    return res.status(403).json({ error: 'You can only delete assignments you created.' });
  }
  await AssignmentSubmission.deleteMany({ assignmentId: assignment._id, schoolId: req.session.school_id });
  await Assignment.deleteOne({ _id: assignment._id });
  res.json({ ok: true });
});

router.get('/assignments/:id/submissions', requireAdmin, requirePermission(PERMISSIONS.ASSIGNMENTS_GRADE), async (req, res) => {
  const assignment = await Assignment.findOne({ _id: req.params.id, schoolId: req.session.school_id });
  if (!assignment) return res.status(404).json({ error: 'Assignment not found' });
  if (!isOwnRecord(assignment, req.session)) {
    return res.status(403).json({ error: 'You can only review submissions for assignments you created.' });
  }
  const subs = await AssignmentSubmission.find({ schoolId: req.session.school_id, assignmentId: assignment._id }).sort({ submittedAt: 1 });
  res.json({ submissions: subs });
});

router.post('/assignments/submissions/:id/grade', requireAdmin, requirePermission(PERMISSIONS.ASSIGNMENTS_GRADE), async (req, res) => {
  const { score, feedback } = req.body;
  const submission = await AssignmentSubmission.findOne({ _id: req.params.id, schoolId: req.session.school_id });
  if (!submission) return res.status(404).json({ error: 'Submission not found' });
  // Resolve the parent assignment to check authorship. Grading through to the
  // submission row alone would let any teacher with the grade permission mark
  // another teacher's work.
  const assignment = await Assignment.findOne({ _id: submission.assignmentId, schoolId: req.session.school_id }).lean();
  if (!isOwnRecord(assignment, req.session)) {
    return res.status(403).json({ error: 'You can only grade submissions for assignments you created.' });
  }
  // A grade outside 0..maxScore is a data-entry slip that would quietly corrupt
  // every average computed from this column, so it is rejected here rather than
  // only warned about in the UI.
  const maxScore = Number(assignment.maxScore || 100);
  if (score !== null && score !== undefined && score !== '') {
    const n = Number(score);
    if (!Number.isFinite(n)) return res.status(400).json({ error: 'Score must be a number.' });
    if (n < 0) return res.status(400).json({ error: 'Score cannot be negative.' });
    if (n > maxScore) return res.status(400).json({ error: `Score cannot exceed the assignment maximum of ${maxScore}.` });
  }
  const updated = await AssignmentSubmission.findOneAndUpdate(
    { _id: submission._id, schoolId: req.session.school_id },
    { $set: { score: score != null ? Number(score) : null, feedback: feedback || '', status: score != null ? 'graded' : 'submitted' } },
    { returnDocument: 'after' }
  );
  res.json({ submission: updated });
});

router.get('/assignments/student', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    const assignments = await Assignment.find({
      schoolId: school_id,
      $or: [{ gradeLevel: student.grade }, { gradeLevel: null }]
    }).sort({ dueDate: 1 });
    const submissions = await AssignmentSubmission.find({ schoolId: school_id, assignmentId: { $in: assignments.map(a => a._id) }, studentId: student_id });
    const subMap = {};
    submissions.forEach(s => { subMap[String(s.assignmentId)] = s; });
    res.json({ assignments: assignments.map(a => ({ ...a.toObject(), submission: subMap[String(a._id)] || null })) });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/assignments/:id/submit', requireStudent, assignUploadMw, async (req, res) => {
  const { school_id, student_id } = req.session;
  const { content } = req.body;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
    const filePath = req.file ? `/uploads/assignments/${req.file.filename}` : (req.body.filePath || '');
    const fileName = req.file ? req.file.originalname : (req.body.fileName || '');
    const sub = await AssignmentSubmission.findOneAndUpdate(
      { schoolId: school_id, assignmentId: req.params.id, studentId: student_id },
      { $set: { content: content || '', filePath, fileName, studentName: student ? `${student.firstName} ${student.lastName}` : student_id, status: 'submitted', submittedAt: new Date() } },
      { returnDocument: 'after', upsert: true }
    );
    res.json({ submission: sub });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------------- Events ----------------
router.get('/events/admin', requireAdmin, requirePermission(PERMISSIONS.EVENTS_VIEW), async (req, res) => {
  const list = await SchoolEvent.find({ schoolId: req.session.school_id }).sort({ date: 1, time: 1 });
  res.json({ events: list });
});

router.post('/events', requireAdmin, requirePermission(PERMISSIONS.EVENTS_MANAGE), async (req, res) => {
  const { school_id } = req.session;
  const { title, description, date, time, location, category } = req.body;
  try {
    if (!title || !date) return res.status(400).json({ error: 'Title and date required.' });
    const event = await SchoolEvent.create({
      schoolId: school_id, title, description: description || '', date, time: time || '',
      location: location || '', category: category || 'general',
      createdByType: 'admin', createdById: String(req.session.admin_id)
    });
    res.json({ event });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/events/:id', requireAdmin, requirePermission(PERMISSIONS.EVENTS_MANAGE), async (req, res) => {
  const removed = await SchoolEvent.findOneAndDelete({ _id: req.params.id, schoolId: req.session.school_id });
  if (!removed) return res.status(404).json({ error: 'Event not found' });
  res.json({ ok: true });
});

router.get('/events/upcoming', requireStudent, async (req, res) => {
  const events = await SchoolEvent.find({ schoolId: req.session.school_id }).sort({ date: 1, time: 1 });
  res.json({ events });
});

// ---------------- GPA / Analytics + Leaderboard ----------------
function gpaForPercent(p) {
  if (p >= 90) return 4.0;
  if (p >= 80) return 3.0;
  if (p >= 70) return 2.0;
  if (p >= 60) return 1.0;
  return 0.0;
}

router.get('/student/analytics', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const marks = await Mark.find({ schoolId: school_id, studentId: student_id });
    const bySubject = {};
    marks.forEach(m => {
      if (!bySubject[m.subjectId]) bySubject[m.subjectId] = [];
      bySubject[m.subjectId].push(m.score);
    });
    const subjectResult = [];
    for (const [subjectId, scores] of Object.entries(bySubject)) {
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      const subject = await Subject.findById(subjectId);
      subjectResult.push({ subject: subject ? subject.name : 'Subject', avg, gpa: gpaForPercent(avg) });
    }
    const semesterAvgs = [1, 2].map(sem => {
      const sm = marks.filter(m => m.semester === sem);
      if (sm.length === 0) return { semester: sem, avg: null, count: 0 };
      const avg = sm.reduce((a, b) => a + b.score, 0) / sm.length;
      return { semester: sem, avg, count: sm.length };
    });
    const overall = marks.length ? marks.reduce((a, b) => a + b.score, 0) / marks.length : null;
    res.json({ overall, gpa: overall != null ? gpaForPercent(overall) : null, subjectResult, semesterAvgs });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/leaderboard', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    const classmates = await Student.find({ schoolId: school_id, grade: student.grade, section: student.section });
    const entries = [];
    for (const s of classmates) {
      const marks = await Mark.find({ schoolId: school_id, studentId: s.studentId });
      const avg = marks.length ? marks.reduce((a, b) => a + b.score, 0) / marks.length : null;
      entries.push({ studentId: s.studentId, name: `${s.firstName} ${s.lastName}`, grade: s.grade, section: s.section, avg });
    }
    entries.sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
    const ranked = entries.map((e, i) => ({ ...e, rank: i + 1, isMe: e.studentId === student_id }));
    res.json({ leaderboard: ranked });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Multer / upload error handler for assignment routes
router.use((err, req, res, next) => {
  if (err && err.message === 'File type not allowed') {
    return res.status(400).json({ error: 'File type not allowed' });
  }
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File too large. Max 20MB.' });
  }
  next(err);
});

module.exports = router;
