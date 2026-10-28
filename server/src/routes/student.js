const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();
const {
  Student, Subject, Mark, PassRule, Exam, ExamSession, ExamQuestion,
  StudentWarning, ExamAnswer, AcademicYear, Term, Semester, ExamSchedule, SchoolEvent, Attendance, School
} = require('../models');
const { requireStudent } = require('../middleware/auth');
const { applySchedule, applyScheduleBulk } = require('../services/examSchedule');
const eventService = require('../services/events');
const { cardFromDashboard, buildPresentation } = require('../services/reportPresentation');

// A student editing their own record is reported to the academic office and
// the director — the body the record belongs to — and lands in the audit trail.
async function reportStudentProfileChange(schoolId, studentId, summary) {
  try {
    const { logAudit } = require('../services/audit');
    const { notifyAdminRoles } = require('../ws');
    await logAudit({
      schoolId, actorType: 'student', actorId: studentId,
      action: 'profile_update', targetType: 'profile', targetId: studentId,
      details: { summary }
    });
    await notifyAdminRoles(schoolId, ['academics', 'admin'],
      { type: 'system', message: summary },
      { title: 'Profile updated', content: summary, link: '' });
  } catch (err) {
    console.error('[student.js] profile report failed:', err.message);
  }
}

// Wrong password guesses a single student may make before the calculator is
// closed off for that session. The exam's password is shared by the whole
// class, so without a cap it becomes the weakest link in the exam: anyone
// willing to keep typing could brute-force their way into it.
const CALCULATOR_MAX_ATTEMPTS = 8;

async function getPassMark(schoolId, grade) {
  const rule = await PassRule.findOne({ schoolId, grade });
  if (rule) return rule.passMark;
  if (grade >= 1 && grade <= 8) return 50;
  if (grade >= 9 && grade <= 10) return 80;
  return 75;
}

// Pass marks in one batch. A student's archive spans several grade levels, and
// the threshold is a property of the grade, not of the student — so Grade 5's
// 50% must not be applied to a paper they sat in Grade 9 against an 80% rule.
async function getPassMarks(schoolId, grades) {
  const wanted = [...new Set(grades.map(Number).filter(g => Number.isInteger(g)))];
  if (wanted.length === 0) return new Map();
  const rules = await PassRule.find({ schoolId, grade: { $in: wanted } }).select('grade passMark');
  const byGrade = new Map(rules.map(r => [r.grade, r.passMark]));
  return new Map(wanted.map(g => [g, byGrade.has(g) ? byGrade.get(g) : defaultPassMark(g)]));
}

function defaultPassMark(grade) {
  if (grade >= 1 && grade <= 8) return 50;
  if (grade >= 9 && grade <= 10) return 80;
  return 75;
}

// The exam-day timetable for the student's own grade. Read-only: the academic
// coordinator maintains it in the Academics workspace and this is the one place
// a student reads it. The grade is taken from the signed-in record, never from
// the query string, so a student cannot widen the scope to another class.
router.get('/exam-schedule', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id })
      .select('firstName lastName studentId grade section stream');
    if (!student) return res.status(404).json({ error: 'Student not found.' });
    const schedule = await ExamSchedule.find({ schoolId: school_id, gradeLevel: student.grade })
      .sort({ date: 1, startTime: 1 })
      .lean();

    // Academic context, resolved the same way the attendance page does: the
    // year explicitly flagged current wins, otherwise the one covering today.
    // Without this the timetable would have to guess which semester it is in.
    const now = new Date();
    let academicYear = await AcademicYear.findOne({ schoolId: school_id, isCurrent: true }).lean();
    if (!academicYear) {
      academicYear = await AcademicYear.findOne({
        schoolId: school_id, startDate: { $lte: now }, endDate: { $gte: now }
      }).lean() || await AcademicYear.findOne({ schoolId: school_id }).sort({ startDate: -1 }).lean();
    }
    let semester = null;
    if (academicYear) {
      const term = await Term.findOne({
        schoolId: school_id, academicYearId: academicYear._id,
        startDate: { $lte: now }, endDate: { $gte: now }
      }).sort({ order: 1 }).lean();
      if (term) {
        semester = await Semester.findOne({
          schoolId: school_id, termId: term._id,
          startDate: { $lte: now }, endDate: { $gte: now }
        }).sort({ order: 1 }).lean();
      }
    }

    // The freshest change to the timetable, so the page can state how current it
    // is instead of pretending the list just arrived.
    const lastUpdated = schedule.reduce((latest, row) => {
      const t = row.createdAt ? new Date(row.createdAt).getTime() : 0;
      return t > latest ? t : latest;
    }, 0);

    res.json({
      schedule,
      meta: {
        student: {
          name: `${student.firstName} ${student.lastName}`.trim(),
          studentId: student.studentId,
          grade: student.grade,
          section: student.section || '',
          stream: student.stream || ''
        },
        academicYear: academicYear
          ? { name: academicYear.name, startDate: academicYear.startDate, endDate: academicYear.endDate }
          : null,
        semester: semester
          ? { name: semester.name, startDate: semester.startDate, endDate: semester.endDate }
          : null,
        lastUpdated: lastUpdated ? new Date(lastUpdated).toISOString() : null
      }
    });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// The one student-facing shape for an exam. The dashboard and the exam list
// must agree on whether a paper is open, whether it has been attempted and
// whether results are out — otherwise the dashboard can offer "Take Exam" for
// a paper the exam list correctly calls "Not open yet", and the button never
// turns into "View Result" after release.
async function studentExamList(schoolId, studentId, grade, { limit } = {}) {
  let query = Exam.find({ schoolId, gradeLevel: grade }).sort({ createdAt: -1 });
  if (limit) query = query.limit(limit);
  const exams = await query;
  // A scheduled exam opens/closes on read, so this reflects real time rather
  // than whatever status was stored overnight.
  await applyScheduleBulk(exams);

  const sessions = await ExamSession.find({ schoolId, studentId });
  const sessionMap = {};
  sessions.forEach(s => { sessionMap[String(s.examId)] = s; });

  // A card can name the subject and say how many questions a paper holds. Both
  // are resolved in bulk rather than per exam, so the 30-second refresh on the
  // exam page stays one extra query each instead of one per card.
  const subjectIds = [...new Set(exams.map(e => e.subjectId).filter(Boolean).map(String))];
  const subjectNameById = new Map();
  if (subjectIds.length) {
    const subjects = await Subject.find({ _id: { $in: subjectIds } }).select('name');
    subjects.forEach(s => subjectNameById.set(String(s._id), s.name));
  }
  const questionCounts = exams.length
    ? await ExamQuestion.aggregate([
      { $match: { examId: { $in: exams.map(e => e._id) } } },
      { $group: { _id: '$examId', count: { $sum: 1 } } }
    ])
    : [];
  const questionCountById = new Map(questionCounts.map(r => [String(r._id), r.count]));

  const now = Date.now();
  return exams.map(e => {
    const released = !!(e.resultsReleasedAt && new Date(e.resultsReleasedAt).getTime() <= now);
    return {
      exam: e,
      session: sessionMap[String(e._id)] || null,
      resultsReleased: released,
      resultsReleasedAt: e.resultsReleasedAt || null,
      canStart: e.status === 'active',
      subjectName: e.subjectId ? subjectNameById.get(String(e.subjectId)) || null : null,
      questionCount: questionCountById.get(String(e._id)) || 0
    };
  });
}

router.get('/dashboard', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
    if (!student) return res.status(404).json({ error: 'Not found' });

    const passMark = await getPassMark(school_id, student.grade);

    const subjectFilter = { schoolId: school_id, gradeLevel: student.grade };
    if (student.grade > 10 && student.stream) subjectFilter.stream = student.stream;
    const subjects = await Subject.find(subjectFilter);

    const marks = await Mark.find({ schoolId: school_id, studentId: student_id });

    const subjectRows = subjects.map(subj => {
      const subjMarks = marks.filter(m => String(m.subjectId) === String(subj._id));
      const sem1 = subjMarks.find(m => m.semester === 1);
      const sem2 = subjMarks.find(m => m.semester === 2);
      const s1 = sem1 ? sem1.score : null;
      const s2 = sem2 ? sem2.score : null;
      let evaluated = null;
      if (s1 !== null && s2 !== null) evaluated = ((s1 + s2) / 2);
      else if (s1 !== null) evaluated = s1;
      else if (s2 !== null) evaluated = s2;
      return { subject: subj, sem1: s1, sem2: s2, evaluated };
    });

    const recorded = subjectRows.filter(r => r.evaluated !== null);
    const allRecorded = subjectRows.length === recorded.length && subjectRows.length > 0;

    let overallAvg = null;
    if (allRecorded) overallAvg = recorded.reduce((a, r) => a + r.evaluated, 0) / recorded.length;

    const eesSubjects = subjectRows.filter(r => r.subject.isEes);
    let eesAvg = null;
    const allEES = eesSubjects.length > 0 && eesSubjects.every(r => r.evaluated !== null);
    if (allEES) eesAvg = eesSubjects.reduce((a, r) => a + r.evaluated, 0) / eesSubjects.length;

    const evaluationAvg = (student.grade >= 11 && eesSubjects.length > 0) ? eesAvg : overallAvg;
    const status = evaluationAvg === null ? 'N/A' : (evaluationAvg >= passMark ? 'Passed' : 'Failed');

    // class rank
    const cohortFilter = { schoolId: school_id, grade: student.grade, academicYear: student.academicYear || '' };
    if (student.grade > 10 && student.stream) cohortFilter.stream = student.stream;
    const cohort = await Student.find(cohortFilter);

    const studentRank = await computeRank({ schoolId: school_id, student, cohort, studentId: student_id, grade: student.grade });

    // available exams — same shape the exam list uses so the dashboard's button
    // matches what the exam page shows.
    const exams = await studentExamList(school_id, student_id, student.grade, { limit: 5 });

    // unread warnings
    const unreadWarnings = await StudentWarning.find({ schoolId: school_id, studentId: student_id, isRead: false });

    // ---- Dashboard overview extras ------------------------------------
    // Next papers the grade is scheduled to sit, straight from the coordinator's
    // exam timetable.
    const scheduleCutoff = new Date();
    scheduleCutoff.setHours(0, 0, 0, 0);
    const upcomingExams = await ExamSchedule.find({
      schoolId: school_id, gradeLevel: student.grade, date: { $gte: scheduleCutoff }
    }).sort({ date: 1, startTime: 1 }).limit(8).lean();

    // Attendance roll-up for the attendance-rate stat.
    const attendanceRows = await Attendance.find({ schoolId: school_id, studentId: student_id })
      .select('status').lean();
    const PRESENT_LIKE = ['present', 'late', 'excused', 'granted_leave', 'approved_absence'];
    const attendance = {
      presentDays: attendanceRows.filter(r => PRESENT_LIKE.includes(r.status)).length,
      absentDays: attendanceRows.filter(r => r.status === 'absent').length,
      total: attendanceRows.length
    };
    attendance.rate = attendance.total ? Math.round((attendance.presentDays / attendance.total) * 100) : null;

    // Released exam results in chronological order — the line chart's series.
    // An unreleased paper is excluded entirely, mirroring the exam-history gate.
    const progressSessions = await ExamSession.find({
      schoolId: school_id, studentId: student_id, status: 'submitted'
    }).sort({ startTime: 1 }).lean();
    const progressExamIds = [...new Set(progressSessions.map(s => String(s.examId)).filter(Boolean))];
    const progressExams = progressExamIds.length
      ? await Exam.find({ _id: { $in: progressExamIds }, schoolId: school_id }).lean()
      : [];
    const progressSubjectIds = [...new Set(progressExams.map(e => e.subjectId ? String(e.subjectId) : null).filter(Boolean))];
    const progressSubjects = progressSubjectIds.length
      ? await Subject.find({ _id: { $in: progressSubjectIds } }).select('name').lean()
      : [];
    const subjectNameById = new Map(progressSubjects.map(s => [String(s._id), s.name]));
    const nowTs = Date.now();
    const examProgress = [];
    for (const s of progressSessions) {
      const exam = progressExams.find(e => String(e._id) === String(s.examId));
      if (!exam) continue;
      const released = exam.resultsReleasedAt && new Date(exam.resultsReleasedAt).getTime() <= nowTs;
      // ExamSession.score is already a percentage (0-100), graded in examGrading.
      // An unreleased paper contributes nothing; a released 0 is a real result.
      if (!released || typeof s.score !== 'number') continue;
      examProgress.push({
        sessionId: s._id,
        examId: exam._id,
        title: exam.title,
        subjectName: exam.subjectId ? subjectNameById.get(String(exam.subjectId)) || '' : '',
        date: s.startTime || s.createdAt,
        score: s.score,
        maxMarks: exam.maxMarks || null,
        pct: Math.round(s.score * 100) / 100,
        passed: s.score >= passMark ? 'Passed' : 'Failed'
      });
    }

    // Upcoming school events. Only published events targeted at this student
    // (or at their whole year/stream) are returned; drafts never leak here.
    const todayStr = eventService.localDateString(scheduleCutoff);
    const events = await SchoolEvent.find({
      schoolId: school_id,
      status: 'published',
      endDate: { $gte: todayStr },
      $and: [eventService.studentAudienceQuery(student)]
    }).sort({ date: 1, time: 1 }).limit(6).lean();

    const studentView = student.toObject ? student.toObject() : { ...student };
    if (studentView) {
      studentView.first_name = student.firstName;
      studentView.last_name = student.lastName;
      studentView.student_id = student.studentId;
      studentView.profile_image = student.profileImage || '';
      if (studentView.grade == null) studentView.grade = student.grade;
    }

    res.json({
      student: studentView,
      passMark,
      subjectRows: subjectRows.map(r => ({
        subject: r.subject,
        sem1: r.sem1, sem2: r.sem2,
        evaluated: r.evaluated === null ? null : Math.round(r.evaluated * 100) / 100,
        isEes: r.subject.isEes,
        status: r.evaluated === null ? 'N/A' : (r.evaluated >= passMark ? 'Pass' : 'Fail')
      })),
      overallAvg: overallAvg === null ? null : Math.round(overallAvg * 100) / 100,
      eesAvg: eesAvg === null ? null : Math.round(eesAvg * 100) / 100,
      evaluationAvg: evaluationAvg === null ? null : Math.round(evaluationAvg * 100) / 100,
      status,
      classRank: studentRank,
      allRecorded,
      exams,
      unreadWarnings,
      hasEES: eesSubjects.length > 0,
      upcomingExams,
      examProgress,
      events,
      attendance
    });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/report-card', requireStudent, async (req, res) => {
  try {
    const dash = await getDashboardData(req.session.school_id, req.session.student_id);
    // A presentation layer so the live preview renders through the same shared
    // document as a frozen report. It decorates the values above; it never
    // recomputes a grade, average, pass/fail or rank.
    const school = await School.findById(req.session.school_id)
      .select('name address region contactEmail contactPhone logo reportCardTemplate')
      .lean();
    const presentation = await buildPresentation({
      card: cardFromDashboard(dash),
      school: school || {},
      template: (school && school.reportCardTemplate) || {},
      includeQr: false
    });
    res.json({ ...dash, presentation });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

async function getDashboardData(schoolId, studentId) {
  const student = await Student.findOne({ schoolId, studentId });
  const passMark = await getPassMark(schoolId, student.grade);
  const subjectFilter = { schoolId, gradeLevel: student.grade };
  if (student.grade > 10 && student.stream) subjectFilter.stream = student.stream;
  const subjects = await Subject.find(subjectFilter);
  const marks = await Mark.find({ schoolId, studentId });

  const subjectRows = subjects.map(subj => {
    const subjMarks = marks.filter(m => String(m.subjectId) === String(subj._id));
    const sem1 = subjMarks.find(m => m.semester === 1);
    const sem2 = subjMarks.find(m => m.semester === 2);
    const s1 = sem1 ? sem1.score : null;
    const s2 = sem2 ? sem2.score : null;
    let evaluated = null;
    if (s1 !== null && s2 !== null) evaluated = (s1 + s2) / 2;
    else if (s1 !== null) evaluated = s1;
    else if (s2 !== null) evaluated = s2;
    return { subject: subj, sem1: s1, sem2: s2, evaluated };
  });

  const recorded = subjectRows.filter(r => r.evaluated !== null);
  const allRecorded = subjectRows.length === recorded.length && subjectRows.length > 0;
  let overallAvg = null;
  if (allRecorded) overallAvg = recorded.reduce((a, r) => a + r.evaluated, 0) / recorded.length;

  const eesSubjects = subjectRows.filter(r => r.subject.isEes);
  let eesAvg = null;
  const allEES = eesSubjects.length > 0 && eesSubjects.every(r => r.evaluated !== null);
  if (allEES) eesAvg = eesSubjects.reduce((a, r) => a + r.evaluated, 0) / eesSubjects.length;

  const evaluationAvg = (student.grade >= 11 && eesSubjects.length > 0) ? eesAvg : overallAvg;
  const status = evaluationAvg === null ? 'N/A' : (evaluationAvg >= passMark ? 'Passed' : 'Failed');

  const rank = await computeRank({ schoolId, student, studentId, grade: student.grade, section: student.section, cohort: null });

  const studentView = student.toObject ? student.toObject() : { ...student };
  if (studentView) {
    studentView.first_name = student.firstName;
    studentView.last_name = student.lastName;
    studentView.student_id = student.studentId;
    studentView.profile_image = student.profileImage || '';
  }

  return {
    student: studentView, passMark,
    subjectRows: subjectRows.map(r => ({
      subject: r.subject, sem1: r.sem1, sem2: r.sem2,
      evaluated: r.evaluated === null ? null : Math.round(r.evaluated * 100) / 100,
      isEes: r.subject.isEes,
      status: r.evaluated === null ? 'N/A' : (r.evaluated >= passMark ? 'Pass' : 'Fail')
    })),
    overallAvg: overallAvg === null ? null : Math.round(overallAvg * 100) / 100,
    eesAvg: eesAvg === null ? null : Math.round(eesAvg * 100) / 100,
    evaluationAvg: evaluationAvg === null ? null : Math.round(evaluationAvg * 100) / 100,
    status, classRank: rank, allRecorded, hasEES: eesSubjects.length > 0
  };
}

async function computeRank({ schoolId, student, studentId, grade, cohort }) {
  let cohortStudents = cohort;
  if (!cohortStudents) {
    const filter = { schoolId, grade, academicYear: student.academicYear || '' };
    if (student.grade > 10 && student.stream) filter.stream = student.stream;
    cohortStudents = await Student.find(filter);
  }

  const scores = [];
  for (const s of cohortStudents) {
    const data = await computeEvaluationAverage(schoolId, s);
    scores.push({ studentId: s.studentId, score: data });
  }

  const valid = scores.filter(x => x.score !== null).sort((a, b) => b.score - a.score);
  let rank = null;
  for (let i = 0; i < valid.length; i++) {
    if (valid[i].studentId === studentId) {
      rank = 1;
      for (let j = 0; j < i; j++) {
        if (valid[j].score !== valid[i].score) rank++;
      }
      break;
    }
  }
  return rank;
}

async function computeEvaluationAverage(schoolId, student) {
  await getPassMark(schoolId, student.grade);
  const subjectFilter = { schoolId, gradeLevel: student.grade };
  if (student.grade > 10 && student.stream) subjectFilter.stream = student.stream;
  const subjects = await Subject.find(subjectFilter);
  const marks = await Mark.find({ schoolId, studentId: student.studentId });

  const evaluatedList = subjects.map(subj => {
    const subjMarks = marks.filter(m => String(m.subjectId) === String(subj._id));
    const sem1 = subjMarks.find(m => m.semester === 1);
    const sem2 = subjMarks.find(m => m.semester === 2);
    const s1 = sem1 ? sem1.score : null;
    const s2 = sem2 ? sem2.score : null;
    let evaluated = null;
    if (s1 !== null && s2 !== null) evaluated = (s1 + s2) / 2;
    else if (s1 !== null) evaluated = s1;
    else if (s2 !== null) evaluated = s2;
    return { subject: subj, evaluated };
  });

  const recorded = evaluatedList.filter(r => r.evaluated !== null);
  const allRecorded = evaluatedList.length === recorded.length && evaluatedList.length > 0;
  let overallAvg = null;
  if (allRecorded) overallAvg = recorded.reduce((a, r) => a + r.evaluated, 0) / recorded.length;

  const eesSubjects = evaluatedList.filter(r => r.subject.isEes);
  let eesAvg = null;
  const allEES = eesSubjects.length > 0 && eesSubjects.every(r => r.evaluated !== null);
  if (allEES) eesAvg = eesSubjects.reduce((a, r) => a + r.evaluated, 0) / eesSubjects.length;

  const evaluationAvg = (student.grade >= 11 && eesSubjects.length > 0) ? eesAvg : overallAvg;
  return evaluationAvg === null ? null : Math.round(evaluationAvg * 100) / 100;
}

// ---------- Exams (student) ----------
router.get('/available', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
    if (!student) return res.status(404).json({ error: 'Not found' });
    const exams = await studentExamList(school_id, student_id, student.grade);
    res.json({ exams });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/:examId/session', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  const examId = req.params.examId;
  try {
    await Student.findOne({ schoolId: school_id, studentId: student_id });
    const exam = await Exam.findOne({ _id: examId, schoolId: school_id });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });
    // Apply the schedule before the status check. Without this, a scheduled exam
    // would stay "not active" until something happened to read it first.
    await applySchedule(exam);
    if (exam.status !== 'active') {
      if (exam.status === 'pending' && exam.scheduledStart) {
        return res.status(400).json({ error: `This exam opens at ${new Date(exam.scheduledStart).toLocaleString()}.` });
      }
      if (exam.status === 'closed') return res.status(400).json({ error: 'This exam is closed.' });
      return res.status(400).json({ error: 'Exam is not active.' });
    }

    const session = await ExamSession.findOne({ examId, studentId: student_id, schoolId: school_id });
    if (session && session.status === 'submitted') {
      return res.status(400).json({ error: 'Session Ended' });
    }
    // Resuming an existing session never asks for the password again — that has
    // already been answered. The gate only applies when the first session is
    // about to be created, and it is the session creation (through POST /start)
    // that now carries the password, not this read.
    if (!session && exam.examPasswordHash) {
      return res.json({
        exam,
        needsPassword: true,
        started: false
      });
    }
    if (!session) {
      const endTime = new Date(Date.now() + exam.durationMinutes * 60000);
      const created = await ExamSession.create({
        examId, studentId: student_id, schoolId: school_id,
        startTime: new Date(), endTime, status: 'in_progress',
        activeElapsedSeconds: 0, tempAnswers: null
      });
      return res.json(await buildSessionPayload(exam, created, req));
    }

    res.json(await buildSessionPayload(exam, session, req));
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Start (or resume) an exam after proving knowledge of its entry password. The
// password is told to the class at the exam center — a student who reaches this
// page with the wrong one gets a 403, not the paper. Idempotent: starting
// twice returns the existing in-progress session instead of a second one.
router.post('/:examId/start', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  const examId = req.params.examId;
  try {
    await Student.findOne({ schoolId: school_id, studentId: student_id });
    const exam = await Exam.findOne({ _id: examId, schoolId: school_id });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });
    await applySchedule(exam);
    if (exam.status !== 'active') {
      if (exam.status === 'pending' && exam.scheduledStart) {
        return res.status(400).json({ error: `This exam opens at ${new Date(exam.scheduledStart).toLocaleString()}.` });
      }
      if (exam.status === 'closed') return res.status(400).json({ error: 'This exam is closed.' });
      return res.status(400).json({ error: 'Exam is not active.' });
    }

    let session = await ExamSession.findOne({ examId, studentId: student_id });
    if (session && session.status === 'submitted') {
      return res.status(400).json({ error: 'Session Ended' });
    }
    if (exam.examPasswordHash) {
      const password = typeof req.body.password === 'string' ? req.body.password : '';
      if (!password) return res.status(400).json({ error: 'Enter the exam password to begin.' });
      const ok = await bcrypt.compare(password, exam.examPasswordHash);
      if (!ok) {
        console.warn(`[student.js] wrong exam password for exam ${String(examId)} by student ${student_id}`);
        return res.status(403).json({ error: 'Incorrect exam password. Check with your exam center.' });
      }
    }
    if (!session) {
      const endTime = new Date(Date.now() + exam.durationMinutes * 60000);
      session = await ExamSession.create({
        examId, studentId: student_id, schoolId: school_id,
        startTime: new Date(), endTime, status: 'in_progress',
        activeElapsedSeconds: 0, tempAnswers: null
      });
    }
    res.json(await buildSessionPayload(exam, session, req));
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Shared shape for both the GET resume and the POST start responses, so a
// session looks identical whichever endpoint created it. `exam` is serialized
// with the calculator password hash already stripped; the client only ever
// needs to know "is it offered" and "is it already open for me", never the
// password itself.
async function buildSessionPayload(exam, session, _req) {
  const questions = await ExamQuestion.find({ examId: String(exam._id) }).lean();
  // randomize order
  for (let i = questions.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [questions[i], questions[j]] = [questions[j], questions[i]];
  }

  const endTime = new Date(session.endTime).getTime();
  const remainingByElapsed = exam.durationMinutes * 60 - session.activeElapsedSeconds;
  const remainingByEnd = Math.floor((endTime - Date.now()) / 1000);
  // Whichever clock runs out first wins. Taking the max would hand the client a
  // countdown longer than the hard endTime, so a student could keep answering
  // past the cutoff until the next server-side sync corrected them.
  const remaining = Math.min(remainingByElapsed, remainingByEnd);

  return {
    exam,
    session,
    calculator: {
      enabled: !!exam.calculatorEnabled,
      unlocked: !!session.calculatorUnlocked,
      lockedOut: !!session.calculatorLockedOut,
      attemptsLeft: Math.max(0, CALCULATOR_MAX_ATTEMPTS - (session.calculatorAttempts || 0))
    },
    questions: questions.map(q => ({ id: q._id, questionText: q.questionText, questionType: q.questionType, options: q.options, points: q.points })),
    savedAnswers: session.tempAnswers || {},
    remainingSeconds: Math.max(0, remaining),
    restored: session.activeElapsedSeconds > 30,
    started: true
  };
}

// ---------- Exam calculator ----------
// Opening the calculator requires this exam's password, so a student who knows
// it cannot simply leave it open for the next candidate. Both routes are scoped
// to the caller's OWN in-progress session — never a sessionId taken on trust,
// otherwise any student could unlock the calculator on somebody else's exam by
// passing that student's id.
async function loadOwnCalculatorSession(req, res) {
  const { school_id, student_id } = req.session;
  const session = await ExamSession.findOne({
    _id: req.body && req.body.sessionId,
    schoolId: school_id,
    studentId: student_id
  });
  if (!session) {
    res.status(404).json({ error: 'Exam session not found.' });
    return null;
  }
  if (session.status !== 'in_progress') {
    res.status(400).json({ error: 'This exam session has ended.' });
    return null;
  }
  const exam = await Exam.findOne({ _id: session.examId, schoolId: school_id });
  if (!exam) {
    res.status(404).json({ error: 'Exam not found' });
    return null;
  }
  if (!exam.calculatorEnabled || !exam.calculatorPasswordHash) {
    res.status(400).json({ error: 'The calculator is not enabled for this exam.' });
    return null;
  }
  return { session, exam };
}

router.post('/calculator/unlock', requireStudent, async (req, res) => {
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  try {
    const loaded = await loadOwnCalculatorSession(req, res);
    if (!loaded) return;
    const { session, exam } = loaded;

    if (session.calculatorLockedOut) {
      return res.status(429).json({ error: 'Too many incorrect attempts. Ask your invigilator for the password.' });
    }

    const ok = password && await bcrypt.compare(password, exam.calculatorPasswordHash);

    if (!ok) {
      session.calculatorAttempts = (session.calculatorAttempts || 0) + 1;
      const left = Math.max(0, CALCULATOR_MAX_ATTEMPTS - session.calculatorAttempts);
      if (left === 0) session.calculatorLockedOut = true;
      // A mistyped password is not cheating, so this is deliberately NOT a
      // violation: counting it could auto-submit a student who is merely
      // fumbling the keyboard they were handed.
      session.calculatorEvents.push({
        type: left === 0 ? 'calculator_locked_out' : 'calculator_wrong_password',
        at: new Date(),
        attempts: session.calculatorAttempts
      });
      await session.save();
      return res.status(401).json({
        error: left === 0
          ? 'Too many incorrect attempts. Ask your invigilator for the password.'
          : `Incorrect password. ${left} attempt${left === 1 ? '' : 's'} left.`
      });
    }

    // Correct. Clear the attempt counter so a student who fumbled the password
    // earlier is not left one typo away from losing the calculator.
    session.calculatorAttempts = 0;
    session.calculatorUnlocked = true;
    session.calculatorUnlocks = (session.calculatorUnlocks || 0) + 1;
    session.calculatorEvents.push({ type: 'calculator_unlocked', at: new Date() });
    await session.save();

    // Tell the invigilator's live board. Informational only — no violation flag.
    try {
      const { notifyAdmins } = require('../ws');
      notifyAdmins(session.schoolId, {
        type: 'exam_live_update',
        examId: String(session.examId),
        sessionId: session._id,
        studentId: session.studentId,
        reason: 'calculator_unlocked'
      });
    } catch {}

    res.json({ ok: true, unlocked: true });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Locking needs no password: locking is always the safe direction, so letting
// a student close the calculator without proving anything costs nothing and
// means walking away from the desk never leaves it open.
router.post('/calculator/lock', requireStudent, async (req, res) => {
  try {
    const loaded = await loadOwnCalculatorSession(req, res);
    if (!loaded) return;
    const { session } = loaded;
    session.calculatorUnlocked = false;
    session.calculatorEvents.push({ type: 'calculator_locked', at: new Date() });
    await session.save();
    res.json({ ok: true, unlocked: false });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/sync', requireStudent, async (req, res) => {
  const { sessionId, elapsedSeconds, answers } = req.body;
  const { school_id, student_id } = req.session;
  try {
    // Scoped to the caller's own session: a bare findById let any student
    // overwrite any other student's session in any school.
    const session = await ExamSession.findOne({ _id: sessionId, schoolId: school_id, studentId: student_id });
    if (!session) return res.status(404).json({ error: 'Not found' });

    // Elapsed time is server-authoritative and monotonic. The client timer
    // counts up, so a value below what we already hold is a tamper (or a
    // forgotten reset) and must never hand back time. Clamp to the exam's own
    // duration so a bogus huge value cannot zero out the countdown either.
    const rawElapsed = Number(elapsedSeconds);
    if (Number.isFinite(rawElapsed)) {
      const exam = await Exam.findById(session.examId).select('durationMinutes').lean();
      const capSeconds = (exam && exam.durationMinutes ? exam.durationMinutes : 24 * 60) * 60;
      const next = Math.min(Math.max(0, Math.floor(rawElapsed)), capSeconds);
      session.activeElapsedSeconds = Math.max(session.activeElapsedSeconds || 0, next);
    }

    // Only a plain answer map is accepted; anything else is ignored rather than
    // stored, so a malformed payload cannot corrupt the grading input.
    if (answers && typeof answers === 'object' && !Array.isArray(answers)) {
      session.tempAnswers = answers;
    }
    await session.save();
    // Realtime hint to examiners monitoring this exam (they re-fetch the board).
    try {
      const { notifyAdmins } = require('../ws');
      notifyAdmins(session.schoolId, {
        type: 'exam_live_update', examId: String(session.examId), sessionId, studentId: session.studentId, reason: 'sync'
      });
    } catch  {}
    res.json({ ok: true });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/submit', requireStudent, async (req, res) => {
  const { sessionId } = req.body;
  try {
    const session = await ExamSession.findOne({ _id: sessionId, schoolId: req.session.school_id });
    if (!session) return res.status(404).json({ error: 'Not found' });
    if (session.studentId !== req.session.student_id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const exam = await Exam.findOne({ _id: session.examId, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });
    const { gradeExam } = require('../services/examGrading');
    const result = await gradeExam(session, exam, false);
    try {
      const { notifyAdmins } = require('../ws');
      notifyAdmins(session.schoolId, {
        type: 'exam_live_update', examId: String(exam._id), sessionId, studentId: session.studentId, reason: 'submitted', score: result && result.score
      });
    } catch  {}
    res.json({ ...result, sessionId: session._id });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/exam-result/:sessionId', requireStudent, async (req, res) => {
  const sessionId = req.params.sessionId;
  try {
    const session = await ExamSession.findOne({ _id: sessionId, schoolId: req.session.school_id });
    if (!session) return res.status(404).json({ error: 'Not found' });
    if (session.studentId !== req.session.student_id) return res.status(403).json({ error: 'Forbidden' });
    const exam = await Exam.findOne({ _id: session.examId, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });

    const releasedAt = exam.resultsReleasedAt ? new Date(exam.resultsReleasedAt).getTime() : null;
    const released = releasedAt !== null && releasedAt <= Date.now();

    // Results are hidden from students until the teacher/admin releases them.
    if (!released) {
      return res.json({
        released: false,
        resultsReleasedAt: exam.resultsReleasedAt || null,
        session: { _id: session._id, status: session.status },
        exam: { _id: exam._id, title: exam.title }
      });
    }

    const questions = await ExamQuestion.find({ examId: exam._id });
    const answers = await ExamAnswer.find({ sessionId });
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.session.student_id });
    const answerMap = {};
    answers.forEach(a => answerMap[String(a.questionId)] = a);

    const review = questions.map(q => {
      const opts = q.options || [];
      const correctRaw = String(q.correctAnswer || '').trim();
      let correctIdx = opts.findIndex(o => String(o).trim() === correctRaw);
      if (correctIdx < 0 && /^\d+$/.test(correctRaw) && Number(correctRaw) < opts.length) {
        correctIdx = Number(correctRaw);
      }
      const ans = answerMap[String(q._id)];
      const myRaw = ans ? String(ans.studentAnswer).trim() : '';
      let myIdx = /^\d+$/.test(myRaw) ? Number(myRaw) : opts.findIndex(o => String(o).trim() === myRaw);
      return {
        question: q,
        myAnswer: ans ? ans.studentAnswer : '',
        myAnswerIndex: myIdx,
        correctAnswerIndex: correctIdx,
        isCorrect: ans ? ans.isCorrect : false,
        pointsEarned: ans ? ans.pointsEarned : 0
      };
    });

    res.json({ released: true, resultsReleasedAt: exam.resultsReleasedAt, session, exam, student, review });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Exam history across academic years ----------
// A student's whole record, grouped by academic year, so a Grade 12 looking back
// can see everything they sat rather than only what is in the current term.
//
// Two rules matter here:
//  1. It only ever reports the signed-in student's own sessions. The studentId
//     comes from the verified token, never from the query string.
//  2. An unreleased exam contributes its score as `null`. The paper's existence
//     and release schedule are shown, but not the mark — otherwise this endpoint
//     would quietly become a way to read a result the teacher has chosen to
//     hide, bypassing the release gate that /exam-result/:sessionId enforces.
router.get('/exam-history', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
    if (!student) return res.status(404).json({ error: 'Not found' });

    const sessions = await ExamSession.find({ schoolId: school_id, studentId: student_id })
      .sort({ startTime: -1 });
    if (sessions.length === 0) {
      return res.json({ years: [], totalExams: 0, releasedCount: 0, currentAcademicYear: student.academicYear || '' });
    }

    const examIds = [...new Set(sessions.map(s => String(s.examId)))];
    const exams = await Exam.find({ _id: { $in: examIds }, schoolId: school_id });
    const examMap = new Map();
    exams.forEach(e => examMap.set(String(e._id), e));

    // Exams written before the year field existed, or imported without it, are
    // still real attempts. Fall back to whichever academic year the session date
    // falls inside so nothing lands in a bucket called "Unassigned".
    const academicYears = await AcademicYear.find({ schoolId: school_id }).select('name startDate endDate');
    const yearByDate = (d) => {
      if (!d) return null;
      const t = new Date(d).getTime();
      const hit = academicYears.find(y => t >= new Date(y.startDate).getTime() && t <= new Date(y.endDate).getTime());
      return hit ? hit.name : null;
    };

    const passMarks = await getPassMarks(school_id, exams.map(e => e.gradeLevel));
    const currentPassMark = await getPassMark(school_id, student.grade);

    // Build one entry per exam the student sat.
    const entries = [];
    for (const session of sessions) {
      const exam = examMap.get(String(session.examId));
      if (!exam) continue;

      const releasedAt = exam.resultsReleasedAt ? new Date(exam.resultsReleasedAt).getTime() : null;
      const released = releasedAt !== null && releasedAt <= Date.now();

      // An in-progress session has no score yet, whatever the release state.
      const hasScore = session.status === 'submitted' && typeof session.score === 'number';

      const passMark = passMarks.has(exam.gradeLevel) ? passMarks.get(exam.gradeLevel) : currentPassMark;
      const visibleScore = hasScore && released ? session.score : null;

      entries.push({
        sessionId: session._id,
        examId: exam._id,
        title: exam.title,
        subjectId: exam.subjectId || null,
        subjectName: null, // filled below
        gradeLevel: exam.gradeLevel,
        semester: exam.semester || 1,
        // Recorded year wins; the date range is the fallback, and only the
        // fallback — a teacher who typed "2024/2025" meant it even if the paper
        // was sat in a week that overlaps two records.
        academicYear: exam.academicYear || yearByDate(session.startTime) || '',
        academicYearInferred: !exam.academicYear && !!yearByDate(session.startTime),
        status: session.status,
        startedAt: session.startTime,
        submittedAt: session.endTime,
        durationMinutes: exam.durationMinutes,
        // Null means "not visible yet", which the client renders as a wait state
        // rather than a zero.
        score: visibleScore,
        scoreWithheld: hasScore && !released,
        maxMarks: exam.maxMarks,
        // The threshold for the grade the exam was written for, so an archived
        // result is judged by the rules in force at the time.
        passMark,
        passed: visibleScore === null ? null : (visibleScore >= passMark ? 'Passed' : 'Failed'),
        resultsReleased: released,
        resultsReleasedAt: exam.resultsReleasedAt || null,
        // Kept separate from `score` so a future release does not need the
        // client to fetch again to learn that a mark now exists.
        pendingRelease: hasScore && !released
      });
    }

    // Resolve subject names in one query rather than per entry.
    const subjectIds = [...new Set(entries.map(e => e.subjectId).filter(Boolean).map(String))];
    if (subjectIds.length) {
      const subjects = await Subject.find({ _id: { $in: subjectIds } }).select('name');
      const subjectMap = new Map(subjects.map(s => [String(s._id), s.name]));
      entries.forEach((e) => { e.subjectName = e.subjectId ? subjectMap.get(String(e.subjectId)) || null : null; });
    }

    // Group by academic year, newest first. Papers with no year recorded fall
    // into an explicit "Unassigned" bucket rather than being dropped.
    const yearMap = new Map();
    for (const entry of entries) {
      const year = entry.academicYear || 'Unassigned';
      if (!yearMap.has(year)) {
        yearMap.set(year, { academicYear: year, exams: [], average: null, passed: null, examCount: 0 });
      }
      const bucket = yearMap.get(year);
      bucket.exams.push(entry);
      bucket.examCount += 1;
      if (entry.score !== null) bucket.releasedCount = (bucket.releasedCount || 0) + 1;
    }

    const years = [...yearMap.values()].map((bucket) => {
      // Average over released scores only. Including withheld ones as zero would
      // make a year look like a failure just because results are not out yet.
      const scored = bucket.exams.filter(e => e.score !== null).map(e => e.score);
      const average = scored.length > 0
        ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 100) / 100
        : null;
      // A year spans several grades, so there is no single threshold to compare
      // the average against. Count how many papers were passed against their own
      // grade's mark instead of inventing one average pass mark.
      const decided = bucket.exams.filter(e => e.passed !== null);
      return {
        academicYear: bucket.academicYear,
        examCount: bucket.examCount,
        releasedCount: bucket.releasedCount || 0,
        average,
        passedCount: decided.filter(e => e.passed === 'Passed').length,
        failedCount: decided.filter(e => e.passed === 'Failed').length,
        // Only claim Passed/Failed when at least one mark is actually visible.
        passed: decided.length === 0 ? null : (decided.every(e => e.passed === 'Passed') ? 'Passed' : 'Failed'),
        exams: bucket.exams
      };
    }).sort((a, b) => {
      // "Unassigned" sorts last; real years sort newest first.
      if (a.academicYear === 'Unassigned') return 1;
      if (b.academicYear === 'Unassigned') return -1;
      return b.academicYear.localeCompare(a.academicYear, undefined, { numeric: true });
    });

    res.json({
      years,
      totalExams: entries.length,
      releasedCount: entries.filter(e => e.score !== null).length,
      passMark: currentPassMark
    });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Student Profile ----------
router.put('/profile', requireStudent, async (req, res) => {
  const { first_name, last_name, bio, emergencyContacts, medicalInfo, previousSchool } = req.body;
  try {
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.session.student_id });
    if (!student) return res.status(404).json({ error: 'Not found' });

    // The studentId is the account's login identifier, assigned by the school.
    // A student may edit their profile, but never this: changing it would also
    // orphan the live session token that still carries the old id.
    const changed = [];
    if (first_name && first_name !== student.firstName) { student.firstName = first_name; changed.push('first name'); }
    if (last_name && last_name !== student.lastName) { student.lastName = last_name; changed.push('last name'); }
    if (typeof bio === 'string' && bio !== student.bio) { student.bio = bio.slice(0, 300); changed.push('bio'); }
    if (emergencyContacts) student.emergencyContacts = emergencyContacts;
    if (medicalInfo) student.medicalInfo = { ...student.medicalInfo, ...medicalInfo };
    if (previousSchool) student.previousSchool = { ...student.previousSchool, ...previousSchool };
    await student.save();
    if (changed.length) {
      await reportStudentProfileChange(
        req.session.school_id, student.studentId,
        `${student.firstName} ${student.lastName} changed their ${changed.join(' and ')}.`
      );
    }
    res.json({ student });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/profile/privacy', requireStudent, async (req, res) => {
  const { isPrivate } = req.body;
  try {
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.session.student_id });
    student.isPrivate = !!isPrivate;
    await student.save();
    res.json({ student });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/profile', requireStudent, async (req, res) => {
  const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.session.student_id });
  const warnings = await StudentWarning.find({ schoolId: req.session.school_id, studentId: req.session.student_id }).sort({ sentAt: -1 }).limit(5);
  res.json({
    student: {
      first_name: student.firstName,
      last_name: student.lastName,
      student_id: student.studentId,
      email: student.email || '',
      grade: student.grade,
      section: student.section,
      stream: student.stream || '',
      sex: student.sex || '',
      age: student.age != null ? student.age : null,
      academic_year: student.academicYear || '',
      profile_image: student.profileImage || '',
      bio: student.bio || '',
      isPrivate: student.isPrivate,
      suspended: student.isSuspended,
      behaviorScore: student.behaviorScore,
      riskLevel: student.riskLevel || 'Safe',
      status: student.status || 'active',
      emergencyContacts: student.emergencyContacts || [],
      medicalInfo: student.medicalInfo || {},
      previousSchool: student.previousSchool || {},
      academicHistory: student.academicHistory || []
    },
    warnings
  });
});

// Get academic history for logged-in student
router.get('/academic-history', requireStudent, async (req, res) => {
  try {
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.session.student_id }).lean();
    if (!student) return res.status(404).json({ error: 'Not found' });
    res.json({ academicHistory: student.academicHistory || [] });
  } catch (err) {
    console.error('[student.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Upload / replace the student's profile picture (small image as a data URL).
router.put('/profile/photo', requireStudent, async (req, res) => {
  const { image } = req.body;
  try {
    if (!image || typeof image !== 'string') {
      return res.status(400).json({ error: 'No image provided.' });
    }
    if (!/^data:image\/(jpeg|png|webp|jpg);base64,/i.test(image)) {
      return res.status(400).json({ error: 'Invalid image format.' });
    }
    if (image.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'Image is too large (max 5 MB).' });
    }
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.session.student_id });
    if (!student) return res.status(404).json({ error: 'Not found' });
    student.profileImage = image;
    await student.save();
    await reportStudentProfileChange(
      req.session.school_id, student.studentId,
      `${student.firstName} ${student.lastName} changed their profile photo.`
    );
    res.json({ ok: true, profile_image: image });
  } catch (err) {
    console.error('[student.js] profile photo error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
