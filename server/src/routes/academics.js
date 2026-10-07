const express = require('express');
const router = express.Router();
const {
  Admin, Student, Subject, TeacherAssignment, Mark, Exam,
  AcademicYear, Term, Semester, GradeScale, ExamSchedule
} = require('../models');
const { requireAcademic, requireAcademicEdit } = require('../middleware/auth');

// The academic coordinator's own API surface. Everything here is scoped to the
// coordinator's workspace; the director is allowed for oversight, but the
// registrar is not — admissions lives in /api/registrar instead.

function schoolOnly(req, res, next) {
  if (req.session && req.session.school_id) {
    req.schoolId = req.session.school_id;
    next();
  } else {
    res.status(400).json({ error: 'Missing school.' });
  }
}

router.get('/overview', requireAcademic, schoolOnly, async (req, res) => {
  try {
    const schoolId = req.schoolId;

    const [
      currentYear, studentCount, subjectCount, examCount, markCount,
      teachers, assignments, gradeScales
    ] = await Promise.all([
      AcademicYear.findOne({ schoolId, isCurrent: true }).lean(),
      Student.countDocuments({ schoolId }),
      Subject.countDocuments({ schoolId }),
      Exam.countDocuments({ schoolId }),
      Mark.countDocuments({ schoolId }),
      Admin.find({ schoolId, role: { $in: ['academics', 'homeroom_teacher', 'subject_teacher'] } })
        .select('fullName username role isOnline lastSeen').lean(),
      TeacherAssignment.find({ schoolId }).populate('subjectId', 'name').lean(),
      GradeScale.find({ schoolId }).lean()
    ]);

    const years = currentYear ? await AcademicYear.find({ schoolId }).sort({ startDate: -1 }).lean() : [];
    const terms = currentYear ? await Term.find({ schoolId, academicYearId: currentYear._id }).sort({ order: 1 }).lean() : [];
    const semesters = terms.length
      ? await Semester.find({ schoolId, termId: { $in: terms.map(t => t._id) } }).sort({ order: 1 }).lean()
      : [];

    // Grades that actually have a configured grade scale. A school missing these
    // silently loses GPA in analytics, so the coordinator is told to fix it.
    const configuredGrades = [...new Set(gradeScales.map(g => g.gradeLevel))].sort((a, b) => a - b);
    const enrolledGrades = [...new Set((await Student.distinct('grade', { schoolId })).filter(g => g != null))].sort((a, b) => a - b);
    const missingGradeScales = enrolledGrades.filter(g => !configuredGrades.includes(g));

    // Which teachers have no subject assigned at all.
    const assignedAdminIds = new Set(assignments.map(a => String(a.adminId)));
    const unassignedTeachers = teachers
      .filter(t => !assignedAdminIds.has(String(t._id)))
      .map(t => ({ _id: t._id, fullName: t.fullName, username: t.username, role: t.role }));

    // Exams still open, so the coordinator knows what is coming up.
    const openExams = await Exam.find({ schoolId, status: { $in: ['pending', 'active'] } })
      .sort({ createdAt: -1 }).select('title subjectId gradeLevel status createdAt').lean();

    // Mark coverage: how many recorded marks are manual vs exam-derived.
    const [manualMarks, examMarks] = await Promise.all([
      Mark.countDocuments({ schoolId, scoreSource: 'manual' }),
      Mark.countDocuments({ schoolId, scoreSource: 'exam' })
    ]);

    res.json({
      academicYear: currentYear || null,
      years,
      terms,
      semesters,
      counts: {
        students: studentCount,
        subjects: subjectCount,
        exams: examCount,
        marks: markCount,
        teachers: teachers.length,
        manualMarks,
        examMarks
      },
      teachers,
      gradeScales: { configuredGrades, enrolledGrades, missingGradeScales },
      unassignedTeachers,
      openExams
    });
  } catch (err) {
    console.error('[academics.js] overview', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Subjects plus how many teachers teach each one. Drives the coordinator's
// curriculum-coverage view.
router.get('/subject-coverage', requireAcademic, schoolOnly, async (req, res) => {
  try {
    const schoolId = req.schoolId;
    const subjects = await Subject.find({ schoolId }).sort({ gradeLevel: 1, name: 1 }).lean();
    const assignments = await TeacherAssignment.find({ schoolId, assignmentType: 'subject' })
      .populate('subjectId', 'name gradeLevel')
      .populate('adminId', 'fullName username role')
      .lean();

    const bySubject = {};
    assignments.forEach(a => {
      const key = String(a.subjectId && a.subjectId._id);
      (bySubject[key] = bySubject[key] || []).push(a.adminId);
    });

    res.json({
      subjects: subjects.map(s => ({
        _id: s._id,
        name: s.name,
        gradeLevel: s.gradeLevel,
        stream: s.stream || '',
        teachers: bySubject[String(s._id)] || []
      })),
      unstaffed: subjects.filter(s => !(bySubject[String(s._id)] || []).length).map(s => s.name)
    });
  } catch (err) {
    console.error('[academics.js] subject-coverage', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---- Exam-day schedule -----------------------------------------------------
// When each paper is sat. The coordinator maintains it; the director reads it in
// this same workspace, and students read their own grade's rows.

function parseScheduleBody(body) {
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const subject = typeof body?.subject === 'string' ? body.subject.trim() : '';
  const grade = Number(body?.gradeLevel);
  const date = body?.date ? new Date(body.date) : null;
  if (!title) return { error: 'A title is required.' };
  if (!date || Number.isNaN(date.getTime())) return { error: 'A valid date is required.' };
  if (!Number.isInteger(grade) || grade < 1 || grade > 12) return { error: 'Please choose a grade between 1 and 12.' };
  const time = (v) => (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v.trim()) ? v.trim() : '');
  return {
    value: {
      title, subject, gradeLevel: grade, date,
      startTime: time(body?.startTime),
      endTime: time(body?.endTime),
      room: typeof body?.room === 'string' ? body.room.trim() : '',
      portionStart: typeof body?.portionStart === 'string' ? body.portionStart.trim() : '',
      portionEnd: typeof body?.portionEnd === 'string' ? body.portionEnd.trim() : '',
      notes: typeof body?.notes === 'string' ? body.notes.trim() : ''
    }
  };
}

router.get('/exam-schedule', requireAcademic, schoolOnly, async (req, res) => {
  try {
    const rows = await ExamSchedule.find({ schoolId: req.schoolId }).sort({ date: 1, startTime: 1 }).lean();
    res.json({ schedule: rows });
  } catch (err) {
    console.error('[academics.js] exam-schedule list', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/exam-schedule', requireAcademicEdit, schoolOnly, async (req, res) => {
  const parsed = parseScheduleBody(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  try {
    const row = await ExamSchedule.create({ ...parsed.value, schoolId: req.schoolId, createdBy: req.session.admin_id });
    res.status(201).json({ entry: row.toObject() });
  } catch (err) {
    console.error('[academics.js] exam-schedule create', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/exam-schedule/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  const parsed = parseScheduleBody(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  try {
    const row = await ExamSchedule.findOneAndUpdate(
      { _id: req.params.id, schoolId: req.schoolId }, parsed.value, { returnDocument: 'after' }
    );
    if (!row) return res.status(404).json({ error: 'Schedule entry not found.' });
    res.json({ entry: row.toObject() });
  } catch (err) {
    console.error('[academics.js] exam-schedule update', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/exam-schedule/:id', requireAcademicEdit, schoolOnly, async (req, res) => {
  try {
    const r = await ExamSchedule.deleteOne({ _id: req.params.id, schoolId: req.schoolId });
    if (!r.deletedCount) return res.status(404).json({ error: 'Schedule entry not found.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[academics.js] exam-schedule delete', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;