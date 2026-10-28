const express = require('express');
const router = express.Router();
const {
  AcademicYear, Term, Semester, GradeScale,
  Class: ClassModel, Department, Classroom, HomeroomAssignment, Admin
} = require('../models');
const { requireAdmin, requireAcademicEdit } = require('../middleware/auth');
const { logAudit } = require('../services/audit');

function schoolOnly(req, res, next) {
  if (req.session.school_id) { req.schoolId = req.session.school_id; next(); }
  else { res.status(400).json({ error: 'Missing school.' }); }
}

// ---- shared validation for the class structure ----
// Hand-rolled on purpose to match the rest of this router; the project has
// express-validator installed but does not yet use it, so switching styles here
// would be inconsistent until that migration happens.

// The application has always stored a grade as a plain number on ~14 models.
// These bounds are wide enough for any real school (including pre-1 and
// post-12 grade schemes) while still rejecting the "eleven"/"-3"/"999" mistakes
// that would otherwise create junk classes.
const MIN_GRADE = 0;
const MAX_GRADE = 13;

function parseGrade(raw) {
  if (raw === '' || raw === null || raw === undefined) return { error: 'gradeLevel is required.' };
  // Reject before coercion so a numeric string is still checked for a sane value.
  const n = Number(raw);
  if (!Number.isFinite(n)) return { error: 'gradeLevel must be a number.' };
  if (raw !== null && typeof raw === 'string' && raw.trim() !== '' && !/^-?\d+(\.\d+)?$/.test(raw.trim())) {
    return { error: 'gradeLevel must be a number.' };
  }
  if (!Number.isInteger(n)) return { error: 'gradeLevel must be a whole number.' };
  if (n < MIN_GRADE || n > MAX_GRADE) return { error: `gradeLevel must be between ${MIN_GRADE} and ${MAX_GRADE}.` };
  return { value: n };
}

function parseSection(raw, { required = true } = {}) {
  if (raw === null || raw === undefined) {
    return required ? { error: 'section is required.' } : { value: '' };
  }
  const s = String(raw).trim();
  if (!s) return required ? { error: 'section is required.' } : { value: '' };
  if (s.length > 20) return { error: 'section must be 20 characters or fewer.' };
  return { value: s };
}

const CLASSROOM_KINDS = ['classroom', 'laboratory', 'library', 'hall', 'gym', 'field', 'other'];

// 1100003 is the Mongo duplicate-key error. Callers translate it into a 409 with a
// message the UI can show, rather than letting it surface as a 500.
function isDuplicateKey(err) {
  return !!(err && (err.code === 11000 || err.code === 11001));
}

// Copy only the fields an update endpoint owns. A blind `Object.assign(doc,
// req.body)` let a caller set `schoolId` (or any other schema field) and
// silently move the record into another school's tenant.
function applyAllowed(doc, body, fields) {
  if (!body || typeof body !== 'object') return;
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(body, field)) doc[field] = body[field];
  }
}

// ---- Academic years ----
router.get('/years', requireAdmin, schoolOnly, async (req, res) => {
  try {
    const years = await AcademicYear.find({ schoolId: req.schoolId }).sort({ isCurrent: -1, startDate: -1 });
    res.json({ academicYears: years });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.post('/years', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const { name, startDate, endDate, isCurrent } = req.body;
    if (!name || !startDate || !endDate) return res.status(400).json({ error: 'Name, startDate, endDate required.' });
    if (isCurrent) await AcademicYear.updateMany({ schoolId: req.schoolId, isCurrent: true }, { isCurrent: false });
    const y = await AcademicYear.create({ schoolId: req.schoolId, name, startDate, endDate, isCurrent: !!isCurrent });
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'academic_year_create', targetType: 'academicYear', targetId: String(y._id) });
    res.json({ academicYear: y });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.put('/years/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const y = await AcademicYear.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!y) return res.status(404).json({ error: 'Not found' });
    if (req.body.isCurrent) await AcademicYear.updateMany({ schoolId: req.schoolId, _id: { $ne: y._id }, isCurrent: true }, { isCurrent: false });
    applyAllowed(y, req.body, ['name', 'startDate', 'endDate', 'isCurrent']);
    await y.save();
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'academic_year_update', targetType: 'academicYear', targetId: String(y._id) });
    res.json({ academicYear: y });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.delete('/years/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const y = await AcademicYear.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!y) return res.status(404).json({ error: 'Not found' });
    const terms = await Term.countDocuments({ schoolId: req.schoolId, academicYearId: y._id });
    if (terms > 0) return res.status(400).json({ error: 'Cannot delete an academic year with terms.' });
    await y.deleteOne();
    res.json({ ok: true });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Terms ----
router.get('/terms', requireAdmin, schoolOnly, async (req, res) => {
  try {
    const terms = await Term.find({ schoolId: req.schoolId, academicYearId: req.query.academicYearId }).sort({ order: 1, startDate: 1 });
    res.json({ terms });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.post('/terms', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const { academicYearId, name, startDate, endDate, order } = req.body;
    if (!academicYearId || !name || !startDate || !endDate) return res.status(400).json({ error: 'Missing fields.' });
    const t = await Term.create({ schoolId: req.schoolId, academicYearId, name, startDate, endDate, order: order || 1 });
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'term_create', targetType: 'term', targetId: String(t._id) });
    res.json({ term: t });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.put('/terms/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const t = await Term.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!t) return res.status(404).json({ error: 'Not found' });
    applyAllowed(t, req.body, ['academicYearId', 'name', 'startDate', 'endDate', 'order']);
    await t.save();
    res.json({ term: t });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.delete('/terms/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const t = await Term.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!t) return res.status(404).json({ error: 'Not found' });
    const ses = await Semester.countDocuments({ schoolId: req.schoolId, termId: t._id });
    if (ses > 0) return res.status(400).json({ error: 'Cannot delete a term with semesters.' });
    await t.deleteOne(); res.json({ ok: true });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Semesters ----
router.get('/semesters', requireAdmin, schoolOnly, async (req, res) => {
  try {
    const ses = await Semester.find({ schoolId: req.schoolId, termId: req.query.termId }).sort({ order: 1 });
    res.json({ semesters: ses });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.post('/semesters', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const { termId, name, startDate, endDate, order } = req.body;
    if (!termId || !name || !startDate || !endDate) return res.status(400).json({ error: 'Missing fields.' });
    const s = await Semester.create({ schoolId: req.schoolId, termId, name, startDate, endDate, order: order || 1 });
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'semester_create', targetType: 'semester', targetId: String(s._id) });
    res.json({ semester: s });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.put('/semesters/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const s = await Semester.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!s) return res.status(404).json({ error: 'Not found' });
    applyAllowed(s, req.body, ['termId', 'name', 'startDate', 'endDate', 'order']);
    await s.save(); res.json({ semester: s });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.delete('/semesters/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const s = await Semester.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!s) return res.status(404).json({ error: 'Not found' });
    await s.deleteOne(); res.json({ ok: true });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Grade scales ----
router.get('/grade-scales', requireAdmin, schoolOnly, async (req, res) => {
  try {
    const gradeLevel = req.query.gradeLevel;
    const filter = { schoolId: req.schoolId };
    if (gradeLevel) filter.gradeLevel = Number(gradeLevel);
    const scales = await GradeScale.find(filter).sort({ gradeLevel: 1, order: 1 });
    res.json({ gradeScales: scales });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.post('/grade-scales', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const { gradeLevel, gradeLetter, minScore, maxScore, points, isPass, order } = req.body;
    if (gradeLevel == null || !gradeLetter || minScore == null || maxScore == null) return res.status(400).json({ error: 'Missing fields.' });
    const existing = await GradeScale.findOne({ schoolId: req.schoolId, gradeLevel });
    if (existing) {
      Object.assign(existing, { gradeLetter, minScore, maxScore, points: points || 0, isPass: isPass !== false, order: order || 0 });
      await existing.save();
      return res.json({ gradeScale: existing });
    }
    const gs = await GradeScale.create({ schoolId: req.schoolId, gradeLevel, gradeLetter, minScore, maxScore, points: points || 0, isPass: isPass !== false, order: order || 0 });
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'grade_scale_create', targetType: 'gradeScale', targetId: String(gs._id) });
    res.json({ gradeScale: gs });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.put('/grade-scales/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const gs = await GradeScale.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!gs) return res.status(404).json({ error: 'Not found' });
    applyAllowed(gs, req.body, ['gradeLevel', 'gradeLetter', 'minScore', 'maxScore', 'points', 'isPass', 'order']);
    await gs.save(); res.json({ gradeScale: gs });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});
router.delete('/grade-scales/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const gs = await GradeScale.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!gs) return res.status(404).json({ error: 'Not found' });
    await gs.deleteOne(); res.json({ ok: true });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Classes ----
// A class is "grade + section" in a single entity. Read endpoints allow any
// authenticated staff member of the school (registrar needs to resolve a class
// when enrolling); write endpoints require academic-edit rights, which already
// excludes directors. See middleware/auth.js requireAcademicEdit.

router.get('/classes', requireAdmin, schoolOnly, async (req, res) => {
  try {
    const filter = { schoolId: req.schoolId };
    // Retired classes are hidden by default so listings match what staff expect,
    // but the caller can ask for them when reconciling a class list.
    if (!req.query.includeInactive) filter.isActive = true;
    if (req.query.gradeLevel !== undefined && req.query.gradeLevel !== '') {
      const grade = parseGrade(req.query.gradeLevel);
      if (grade.error) return res.status(400).json({ error: grade.error });
      filter.gradeLevel = grade.value;
    }
    if (req.query.search) {
      // Escape the user input: an unescaped regex is a denial-of-service vector.
      const safe = String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.name = new RegExp(safe, 'i');
    }
    const classes = await ClassModel.find(filter)
      .populate('homeroomTeacherId', 'fullName username')
      .sort({ order: 1, gradeLevel: 1, section: 1 });
    res.json({ classes });
  } catch (err) { console.error('[academic.js] class-structure', err); res.status(500).json({ error: 'Server error' }); }
});

router.get('/classes/:id', requireAdmin, schoolOnly, async (req, res) => {
  try {
    const klass = await ClassModel.findOne({ _id: req.params.id, schoolId: req.schoolId })
      .populate('homeroomTeacherId', 'fullName username');
    if (!klass) return res.status(404).json({ error: 'Not found' });
    res.json({ class: klass });
  } catch (err) { console.error('[academic.js] class-structure', err); res.status(500).json({ error: 'Server error' }); }
});

router.post('/classes', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const grade = parseGrade(req.body.gradeLevel);
    if (grade.error) return res.status(400).json({ error: grade.error });
    const section = parseSection(req.body.section);
    if (section.error) return res.status(400).json({ error: section.error });

    const doc = {
      schoolId: req.schoolId,
      gradeLevel: grade.value,
      section: section.value
    };
    // Only honour optional fields when actually supplied, so a client cannot
    // blank out an existing value by sending an absent field.
    if (req.body.name != null) doc.name = String(req.body.name).trim();
    if (req.body.stream != null) doc.stream = String(req.body.stream).trim() || null;
    if (req.body.order != null) {
      const order = Number(req.body.order);
      if (!Number.isFinite(order)) return res.status(400).json({ error: 'order must be a number.' });
      doc.order = order;
    } else {
      doc.order = grade.value;
    }
    if (req.body.academicYearId) doc.academicYearId = req.body.academicYearId;
    if (req.body.homeroomTeacherId) {
      const teacher = await Admin.findOne({ _id: req.body.homeroomTeacherId, schoolId: req.schoolId });
      if (!teacher) return res.status(400).json({ error: 'That teacher is not in this school.' });
      doc.homeroomTeacherId = teacher._id;
    }

    const klass = await ClassModel.create(doc);
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'class_create', targetType: 'class', targetId: String(klass._id), details: { gradeLevel: klass.gradeLevel, section: klass.section } });

    // Creating a class with a home-room teacher must also open an assignment
    // record, otherwise the class and the history disagree from day one.
    if (doc.homeroomTeacherId) {
      await HomeroomAssignment.create({
        schoolId: req.schoolId, adminId: doc.homeroomTeacherId, classId: klass._id,
        assignedBy: req.session.username || ''
      });
    }
    res.json({ class: klass });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ error: 'A class with that grade and section already exists.' });
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/classes/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const klass = await ClassModel.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!klass) return res.status(404).json({ error: 'Not found' });

    // grade/section identify the class. Moving one is an identity change, not an
    // edit, so it is rejected here and must go through an explicit rename below.
    if (req.body.gradeLevel !== undefined || req.body.section !== undefined) {
      const grade = parseGrade(req.body.gradeLevel === undefined ? klass.gradeLevel : req.body.gradeLevel);
      if (grade.error) return res.status(400).json({ error: grade.error });
      const section = parseSection(req.body.section === undefined ? klass.section : req.body.section);
      if (section.error) return res.status(400).json({ error: section.error });
      return res.status(409).json({ error: 'Grade and section identify a class and cannot be edited. Create the new class and move students instead.' });
    }
    if (req.body.name != null) klass.name = String(req.body.name).trim();
    if (req.body.stream !== undefined) klass.stream = String(req.body.stream || '').trim() || null;
    if (req.body.order != null) {
      const order = Number(req.body.order);
      if (!Number.isFinite(order)) return res.status(400).json({ error: 'order must be a number.' });
      klass.order = order;
    }
    if (req.body.isActive !== undefined) klass.isActive = !!req.body.isActive;
    if (req.body.academicYearId !== undefined) klass.academicYearId = req.body.academicYearId || null;

    await klass.save();
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'class_update', targetType: 'class', targetId: String(klass._id) });
    res.json({ class: klass });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ error: 'A class with that grade and section already exists.' });
    res.status(500).json({ error: 'Server error' });
  }
});

// Retire rather than destroy: students, timetables and marks all reference a
// class, and a hard delete would silently orphan those references. Real deletion
// belongs to a later data-cleanup tool.
router.delete('/classes/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const klass = await ClassModel.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!klass) return res.status(404).json({ error: 'Not found' });

    // Refuse while the class is still in use, so a typo cannot retire a class that
    // students are sitting in.
    const { Student } = require('../models');
    const inUse = await Student.countDocuments({ schoolId: req.schoolId, classId: klass._id });
    if (inUse > 0) {
      return res.status(409).json({ error: `Cannot retire this class: ${inUse} student(s) are still assigned to it.` });
    }
    const openAssignment = await HomeroomAssignment.findOne({ schoolId: req.schoolId, classId: klass._id, endsOn: null });
    if (openAssignment) await HomeroomAssignment.deleteOne({ _id: openAssignment._id });

    klass.isActive = false;
    klass.homeroomTeacherId = null;
    await klass.save();
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'class_retire', targetType: 'class', targetId: String(klass._id) });
    res.json({ ok: true });
  } catch (err) { console.error('[academic.js] class-structure', err); res.status(500).json({ error: 'Server error' }); }
});

// ---- Home-room assignments ----
// The assignment is a record, not a field. Reassigning closes the previous
// record with an end date so the history survives.

router.post('/classes/:id/homeroom', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const klass = await ClassModel.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!klass) return res.status(404).json({ error: 'Not found' });

    const { adminId, reason, force } = req.body || {};
    if (!adminId) return res.status(400).json({ error: 'adminId is required.' });

    const teacher = await Admin.findOne({ _id: adminId, schoolId: req.schoolId });
    if (!teacher) return res.status(400).json({ error: 'That teacher is not in this school.' });

    // A teacher may hold only one open home-room assignment. Displacing them from
    // another class is a real consequence the caller should ask for, not one it
    // triggers by accident, so it is refused unless force is set. Either way the
    // displaced assignment is ended, never overwritten, so history survives.
    const otherOpen = await HomeroomAssignment.findOne({
      schoolId: req.schoolId, adminId: teacher._id, endsOn: null, classId: { $ne: klass._id }
    });
    if (otherOpen && !force) {
      const held = await ClassModel.findById(otherOpen.classId).select('gradeLevel section');
      return res.status(409).json({
        error: held
          ? `That teacher is already the home-room teacher of ${held.gradeLevel}${held.section}.`
          : 'That teacher already holds an open home-room assignment.',
        conflict: { classId: String(otherOpen.classId), assignmentId: String(otherOpen._id) }
      });
    }

    // Close whatever is currently open for this class.
    const open = await HomeroomAssignment.findOne({ schoolId: req.schoolId, classId: klass._id, endsOn: null });
    if (open) {
      if (String(open.adminId) === String(teacher._id)) {
        // Already assigned: report the current state instead of writing a
        // duplicate history entry.
        return res.json({ assignment: open, class: klass, unchanged: true });
      }
      open.endsOn = new Date();
      open.endedAt = new Date();
      open.endedBy = req.session.username || '';
      open.notes = reason ? String(reason) : open.notes;
      await open.save();
    }

    let displaced = null;
    if (otherOpen) {
      otherOpen.endsOn = new Date();
      otherOpen.endedAt = new Date();
      otherOpen.endedBy = req.session.username || '';
      otherOpen.notes = reason ? `Displaced to another class: ${reason}` : 'Reassigned to another class.';
      await otherOpen.save();
      displaced = otherOpen.classId;
      // The class that just lost its teacher must not keep claiming him.
      await ClassModel.updateOne({ _id: otherOpen.classId, schoolId: req.schoolId }, { $set: { homeroomTeacherId: null, updatedAt: new Date() } });
    }

    const assignment = await HomeroomAssignment.create({
      schoolId: req.schoolId,
      adminId: teacher._id,
      classId: klass._id,
      academicYearId: klass.academicYearId || null,
      assignedBy: req.session.username || '',
      notes: reason ? String(reason) : ''
    });

    klass.homeroomTeacherId = teacher._id;
    klass.updatedAt = new Date();
    await klass.save();

    // Mirror onto the staff account for the existing read paths.
    await Admin.updateOne(
      { _id: teacher._id },
      { $set: { homeroomGrade: klass.gradeLevel, homeroomSection: klass.section } }
    );

    logAudit({
      schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id,
      action: 'homeroom_assign', targetType: 'class', targetId: String(klass._id),
      details: { teacherId: String(teacher._id), previousClassId: displaced ? String(displaced) : null }
    });

    res.json({ assignment, class: klass });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ error: 'That teacher already holds an open home-room assignment.' });
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/classes/:id/homeroom', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const klass = await ClassModel.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!klass) return res.status(404).json({ error: 'Not found' });

    const open = await HomeroomAssignment.findOne({ schoolId: req.schoolId, classId: klass._id, endsOn: null });
    if (!open) return res.json({ ok: true, unchanged: true });

    open.endsOn = new Date();
    open.endedAt = new Date();
    open.endedBy = req.session.username || '';
    await open.save();

    await Admin.updateOne({ _id: open.adminId, schoolId: req.schoolId }, { $set: { homeroomGrade: null, homeroomSection: null } });
    klass.homeroomTeacherId = null;
    klass.updatedAt = new Date();
    await klass.save();

    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'homeroom_clear', targetType: 'class', targetId: String(klass._id) });
    res.json({ ok: true });
  } catch (err) { console.error('[academic.js] class-structure', err); res.status(500).json({ error: 'Server error' }); }
});

router.get('/classes/:id/homeroom-history', requireAdmin, schoolOnly, async (req, res) => {
  try {
    const klass = await ClassModel.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!klass) return res.status(404).json({ error: 'Not found' });
    const assignments = await HomeroomAssignment.find({ schoolId: req.schoolId, classId: klass._id })
      .populate('adminId', 'fullName username')
      .sort({ createdAt: -1 });
    res.json({ assignments });
  } catch (err) { console.error('[academic.js] class-structure', err); res.status(500).json({ error: 'Server error' }); }
});

// ---- Classrooms ----

router.get('/classrooms', requireAdmin, schoolOnly, async (req, res) => {
  try {
    const filter = { schoolId: req.schoolId };
    if (!req.query.includeInactive) filter.isActive = true;
    if (req.query.kind) {
      if (!CLASSROOM_KINDS.includes(req.query.kind)) return res.status(400).json({ error: 'Unknown classroom kind.' });
      filter.kind = req.query.kind;
    }
    const classrooms = await Classroom.find(filter).sort({ name: 1 });
    res.json({ classrooms });
  } catch (err) { console.error('[academic.js] class-structure', err); res.status(500).json({ error: 'Server error' }); }
});

router.post('/classrooms', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'name is required.' });
    if (name.length > 80) return res.status(400).json({ error: 'name must be 80 characters or fewer.' });

    const doc = { schoolId: req.schoolId, name };
    if (req.body.code != null) doc.code = String(req.body.code).trim();
    if (req.body.capacity != null && req.body.capacity !== '') {
      const capacity = Number(req.body.capacity);
      if (!Number.isInteger(capacity) || capacity < 0) return res.status(400).json({ error: 'capacity must be a whole number of seats.' });
      doc.capacity = capacity;
    }
    if (req.body.kind != null && req.body.kind !== '') {
      if (!CLASSROOM_KINDS.includes(req.body.kind)) return res.status(400).json({ error: 'Unknown classroom kind.' });
      doc.kind = req.body.kind;
    }
    if (req.body.building != null) doc.building = String(req.body.building).trim();

    const room = await Classroom.create(doc);
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'classroom_create', targetType: 'classroom', targetId: String(room._id) });
    res.json({ classroom: room });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ error: 'A classroom with that name already exists.' });
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/classrooms/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const room = await Classroom.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!room) return res.status(404).json({ error: 'Not found' });
    room.isActive = false;
    await room.save();
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'classroom_retire', targetType: 'classroom', targetId: String(room._id) });
    res.json({ ok: true });
  } catch (err) { console.error('[academic.js] class-structure', err); res.status(500).json({ error: 'Server error' }); }
});

// ---- Departments ----

router.get('/departments', requireAdmin, schoolOnly, async (req, res) => {
  try {
    const filter = { schoolId: req.schoolId };
    if (!req.query.includeInactive) filter.isActive = true;
    const departments = await Department.find(filter).populate('headId', 'fullName username').sort({ order: 1, name: 1 });
    res.json({ departments });
  } catch (err) { console.error('[academic.js] class-structure', err); res.status(500).json({ error: 'Server error' }); }
});

router.post('/departments', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'name is required.' });
    if (name.length > 80) return res.status(400).json({ error: 'name must be 80 characters or fewer.' });

    const doc = { schoolId: req.schoolId, name };
    if (req.body.code != null) doc.code = String(req.body.code).trim();
    if (req.body.description != null) doc.description = String(req.body.description).trim();
    if (req.body.order != null) {
      const order = Number(req.body.order);
      if (!Number.isFinite(order)) return res.status(400).json({ error: 'order must be a number.' });
      doc.order = order;
    }
    if (req.body.headId) {
      const head = await Admin.findOne({ _id: req.body.headId, schoolId: req.schoolId });
      if (!head) return res.status(400).json({ error: 'That staff member is not in this school.' });
      doc.headId = head._id;
    }

    const department = await Department.create(doc);
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'department_create', targetType: 'department', targetId: String(department._id) });
    res.json({ department });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ error: 'A department with that name already exists.' });
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/departments/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const department = await Department.findOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!department) return res.status(404).json({ error: 'Not found' });
    department.isActive = false;
    await department.save();
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'department_retire', targetType: 'department', targetId: String(department._id) });
    res.json({ ok: true });
  } catch (err) { console.error('[academic.js] class-structure', err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;