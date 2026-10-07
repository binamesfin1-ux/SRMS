const express = require('express');
const router = express.Router();
const {
  Rating, RatingCriteria, RatingRestriction, Subject, Admin, Exam, LearningResource,
  TeacherAssignment, Student
} = require('../models');
const { requireStudent, requireAdmin } = require('../middleware/auth');

const TEACHING_ROLES = ['teacher', 'homeroom_teacher', 'staff', 'admin', 'director'];
const SERVICES = [
  { id: 'library', name: 'Library' },
  { id: 'cafeteria', name: 'Cafeteria' },
  { id: 'transport', name: 'Transport Service' },
  { id: 'internet', name: 'Computer & Internet Lab' },
  { id: 'guidance', name: 'Guidance & Counseling' },
  { id: 'clinic', name: 'School Clinic' }
];

// ---------- helpers ----------

function toCrit(s) { return (s.criteria || []).map(c => ({ name: c.name, score: c.score })); }

async function getCriteria(schoolId) {
  return await RatingCriteria.find({ schoolId }).sort({ order: 1, createdAt: 1 });
}

// Aggregate per-criterion averages + overall + reviews for a target.
async function aggregate(schoolId, targetType, targetId) {
  const ratings = await Rating.find({ schoolId, targetType, targetId });
  const count = ratings.length;
  const critMap = {};
  const sums = {};
  const counts = {};
  ratings.forEach(r => (r.criteria || []).forEach(c => {
    sums[c.name] = (sums[c.name] || 0) + c.score;
    counts[c.name] = (counts[c.name] || 0) + 1;
  }));
  const criteria = [];
  if (count) {
    const names = Object.keys(sums);
    names.forEach(n => criteria.push({ name: n, avg: +(sums[n] / counts[n]).toFixed(2), count: counts[n] }));
    const overall = +(names.reduce((a, n) => a + sums[n], 0) / names.reduce((a, n) => a + counts[n], 0)).toFixed(2);
    critMap.overall = overall;
  } else {
    critMap.overall = 0;
  }
  critMap.criteria = criteria;
  const ratingCount = ratings.length;
  return { avg: critMap.overall, count, criteria, overall: critMap.overall, ratingCount };
}

// Aggregates reviews for a target (used by admins and the rated teacher).
async function reviews(targetType, targetId) {
  const rs = await Rating.find({ targetType, targetId }).sort({ createdAt: -1 }).limit(100);
  return rs.map(r => ({
    voterId: r.voterId,
    criteria: toCrit(r),
    review: r.review,
    createdAt: r.createdAt
  }));
}

// Can the current session see the aggregate of the target?
// - admin always can
// - for a teacher target, the rated teacher can see their own aggregate only
async function canSeeAggregate(req, targetType, targetId) {
  if (req.session.admin_id) return true;
  if (targetType === 'teacher') {
    return String(req.session.admin_id) === String(targetId);
  }
  return true;
}

async function teacherList(schoolId) {
  const assignments = await TeacherAssignment.find({ schoolId, assignmentType: 'subject' }).select('adminId subjectId');
  const admins = await Admin.find({ schoolId }).select('fullName username role');
  const seen = new Set();
  const out = [];
  for (const a of assignments) {
    const adm = admins.find(x => String(x._id) === String(a.adminId));
    if (adm && !seen.has(String(adm._id))) {
      seen.add(String(adm._id));
      out.push({ targetId: String(adm._id), name: adm.fullName || adm.username, role: adm.role });
    }
  }
  for (const a of admins) {
    if (TEACHING_ROLES.includes(a.role) && !seen.has(String(a._id))) {
      seen.add(String(a._id));
      out.push({ targetId: String(a._id), name: a.fullName || a.username, role: a.role });
    }
  }
  return out;
}

async function assertTarget(req, targetType, targetId) {
  const { school_id, student_id } = req.session;
  switch (targetType) {
    case 'teacher': {
      const a = await Admin.findOne({ _id: targetId, schoolId: school_id });
      if (!a) return { error: 'Teacher not found.' };
      return {};
    }
    case 'subject': {
      const s = await Subject.findOne({ _id: targetId, schoolId: school_id });
      if (!s) return { error: 'Subject not found.' };
      return {};
    }
    case 'exam': {
      const e = await Exam.findOne({ _id: targetId, schoolId: school_id });
      if (!e) return { error: 'Exam not found.' };
      const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
      if (student && String(e.gradeLevel) !== String(student.grade)) {
        return { error: 'You may only rate exams for your own grade.' };
      }
      return {};
    }
    case 'learningResource': {
      const r = await LearningResource.findOne({ _id: targetId, schoolId: school_id });
      if (!r) return { error: 'Resource not found.' };
      return {};
    }
    case 'service': {
      if (!SERVICES.some(s => s.id === targetId)) return { error: 'Service not found.' };
      return {};
    }
    default:
      return { error: 'Invalid target type.' };
  }
}

// Check if the student's grade is excluded from rating the given target type.
async function targetBlocked(req, targetType) {
  const { school_id, student_id } = req.session;
  if (req.session.admin_id) return false;
  const restriction = await RatingRestriction.findOne({ schoolId: school_id, targetType });
  if (!restriction || !restriction.excludedGrades || !restriction.excludedGrades.length) return false;
  const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
  if (!student) return false;
  return restriction.excludedGrades.map(String).includes(String(student.grade));
}

// Convenience: get a human-readable block reason for the target type.
function blockMessage(targetType) {
  const label = { teacher: 'teachers', subject: 'subjects', exam: 'exams', service: 'services', learningResource: 'learning resources' }[targetType] || targetType;
  return `Your class is not allowed to rate ${label}.`;
}

// ---------- criteria (admin CRUD + public read) ----------

router.get('/criteria', (req, res, next) => {
  // works for both student and admin tokens
  const token = (req.cookies && req.cookies.token) || (req.headers.authorization || '').replace('Bearer ', '');
  const { verifyToken } = require('../middleware/auth');
  const payload = token ? verifyToken(token) : null;
  if (!payload) return res.status(401).json({ error: 'Unauthorized' });
  req.session = payload;
  next();
}, async (req, res) => {
  const { school_id } = req.session;
  const { targetType } = req.query;
  try {
    let list = await getCriteria(school_id);
    if (targetType) list = list.filter(c => c.targetType === targetType);
    res.json({ criteria: list });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/criteria', requireAdmin, async (req, res) => {
  const { targetType, name, active, order } = req.body;
  const { school_id } = req.session;
  try {
    if (!['teacher', 'subject', 'exam', 'learningResource', 'service'].includes(targetType)) {
      return res.status(400).json({ error: 'Invalid target type.' });
    }
    if (!name || !name.trim()) return res.status(400).json({ error: 'Criterion name required.' });
    const c = await RatingCriteria.create({
      schoolId: school_id, targetType, name: name.trim(),
      active: active !== false, order: Number(order) || 0
    });
    res.json({ criterion: c });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/criteria/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { name, active, order } = req.body;
  const { school_id } = req.session;
  try {
    const c = await RatingCriteria.findOne({ _id: id, schoolId: school_id });
    if (!c) return res.status(404).json({ error: 'Not found' });
    if (typeof name === 'string' && name.trim()) c.name = name.trim();
    if (typeof active === 'boolean') c.active = active;
    if (typeof order === 'number') c.order = order;
    await c.save();
    res.json({ criterion: c });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/criteria/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { school_id } = req.session;
  try {
    await RatingCriteria.deleteOne({ _id: id, schoolId: school_id });
    res.json({ ok: true });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- class restrictions (admin) ----------

// GET /api/ratings/restrictions — returns { restrictions: { [targetType]: [grades] } }
router.get('/restrictions', requireAdmin, async (req, res) => {
  const { school_id } = req.session;
  try {
    const all = await RatingRestriction.find({ schoolId: school_id });
    const out = {};
    all.forEach(r => { out[r.targetType] = r.excludedGrades || []; });
    res.json({ restrictions: out });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/ratings/restrictions — set excluded grades for a target type.
// body: { targetType, excludedGrades }
router.post('/restrictions', requireAdmin, async (req, res) => {
  const { targetType, excludedGrades } = req.body;
  const { school_id } = req.session;
  try {
    const allowed = ['teacher', 'subject', 'exam', 'learningResource', 'service'];
    if (!targetType || !allowed.includes(targetType)) {
      return res.status(400).json({ error: 'Invalid target type.' });
    }
    const grades = Array.isArray(excludedGrades) ? excludedGrades.map(Number).filter(n => !isNaN(n)) : [];
    await RatingRestriction.updateOne(
      { schoolId: school_id, targetType },
      { $set: { excludedGrades: [...new Set(grades)] } },
      { upsert: true }
    );
    res.json({ ok: true, targetType, excludedGrades: [...new Set(grades)] });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- voting ----------

// POST /api/ratings — anonymous per-criterion vote + optional review. Upsert per voter+target.
router.post('/', requireStudent, async (req, res) => {
  const { targetType, targetId, criteria, review } = req.body;
  const { school_id, student_id } = req.session;
  try {
    if (!['learningResource', 'teacher', 'subject', 'exam', 'service'].includes(targetType)) {
      return res.status(400).json({ error: 'Invalid target type.' });
    }
    if (!targetId) return res.status(400).json({ error: 'Target required.' });
    const t = await assertTarget(req, targetType, targetId);
    if (t.error) return res.status(400).json({ error: t.error });

    if (await targetBlocked(req, targetType)) {
      return res.status(403).json({ error: blockMessage(targetType) });
    }

    // validate criteria: must be a subset of the active criteria for that type
    const active = (await getCriteria(school_id)).filter(c => c.targetType === targetType && c.active);
    const clean = (Array.isArray(criteria) ? criteria : []) || [];
    const cleaned = [];
    for (const c of clean) {
      const name = (c.name || '').toString().trim();
      const s = Math.round(Number(c.score));
      if (!name || !active.some(a => a.name === name)) continue;
      if (s >= 1 && s <= 5) cleaned.push({ name, score: s });
    }
    if (!cleaned.length) return res.status(400).json({ error: 'At least one criterion must be rated.' });
    if (review && String(review).length > 1000) return res.status(400).json({ error: 'Review too long.' });

    await Rating.updateOne(
      { schoolId: school_id, targetType, targetId, voterId: student_id },
      { $set: { voterType: 'student', criteria: cleaned, review: (review || '').trim() } },
      { upsert: true }
    );

    const myRating = await Rating.findOne({ schoolId: school_id, targetType, targetId, voterId: student_id });
    const summary = await aggregate(school_id, targetType, targetId);
    const visible = (await canSeeAggregate(req, targetType, targetId)) ? summary : { restricted: true };
    try {
      const { notifyAdmins } = require('../ws');
      notifyAdmins(school_id, { type: 'rating_update', targetType, targetId, schoolId: school_id, summary });
    } catch  { /* non-fatal */ }
    res.json({ ok: true, myScore: myRating ? toCrit(myRating) : [], review: myRating ? myRating.review : '', summary: visible });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/ratings/summary?targetType=&targetId= — role-aware aggregate.
router.get('/summary', requireStudent, async (req, res) => {
  const { targetType, targetId } = req.query;
  const { school_id } = req.session;
  try {
    const myRating = await Rating.findOne({ schoolId: school_id, targetType, targetId, voterId: req.session.student_id || req.session.admin_id || '' });
    const summary = await aggregate(school_id, targetType, targetId);
    const visible = (await canSeeAggregate(req, targetType, targetId)) ? summary : { restricted: true, myCriteria: toCrit(myRating || {}) };
    res.json({ ...visible, myCriteria: toCrit(myRating || {}), review: myRating ? myRating.review : '' });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- targets for students ----------

// Teachers to rate: no aggregate for students (privacy). Blocked classes flagged.
router.get('/teacher-targets', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const blocked = await targetBlocked(req, 'teacher');
    const criteria = (await getCriteria(school_id)).filter(c => c.targetType === 'teacher' && c.active);
    const teachers = await teacherList(school_id);
    const out = await Promise.all(teachers.map(async (t) => {
      const my = await Rating.findOne({ schoolId: school_id, targetType: 'teacher', targetId: t.targetId, voterId: student_id });
      return { ...t, criteria: criteria.map(c => c.name), myCriteria: toCrit(my || {}), review: my ? my.review : '', blocked };
    }));
    res.json({ teachers: out });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/subject-targets', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const blocked = await targetBlocked(req, 'subject');
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
    const grade = student ? student.grade : null;
    const criteria = (await getCriteria(school_id)).filter(c => c.targetType === 'subject' && c.active);
    let subjects = await Subject.find({ schoolId: school_id });
    if (grade) {
      const inGrade = subjects.filter(s => String(s.gradeLevel) === String(grade));
      if (inGrade.length) subjects = inGrade;
    }
    const out = await Promise.all(subjects.map(async (sub) => {
      const s = await aggregate(school_id, 'subject', String(sub._id));
      const my = await Rating.findOne({ schoolId: school_id, targetType: 'subject', targetId: String(sub._id), voterId: student_id });
      // `...s` carries its own `criteria` key holding the per-criterion averages
      // (empty until the target has been rated), so the names must be applied
      // after the spread or the client receives [] and has nothing to rate.
      return { ...s, targetId: String(sub._id), name: sub.name, gradeLevel: sub.gradeLevel, isEes: sub.isEes, criteria: criteria.map(c => c.name), criteriaStats: s.criteria, myCriteria: toCrit(my || {}), review: my ? my.review : '', blocked };
    }));
    res.json({ subjects: out });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/exam-targets', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const blocked = await targetBlocked(req, 'exam');
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id });
    const grade = student ? student.grade : null;
    const criteria = (await getCriteria(school_id)).filter(c => c.targetType === 'exam' && c.active);
    let exams = await Exam.find({ schoolId: school_id }).sort({ createdAt: -1 });
    if (grade) {
      const inGrade = exams.filter(e => String(e.gradeLevel) === String(grade));
      if (inGrade.length) exams = inGrade;
    }
    const out = await Promise.all(exams.map(async (ex) => {
      const t = String(ex._id);
      const s = await aggregate(school_id, 'exam', t);
      const my = await Rating.findOne({ schoolId: school_id, targetType: 'exam', targetId: t, voterId: student_id });
      const subject = ex.subjectId ? (await Subject.findById(ex.subjectId)) : null;
      return { ...s, targetId: t, name: ex.title, gradeLevel: ex.gradeLevel, subject: subject ? subject.name : '', criteria: criteria.map(c => c.name), criteriaStats: s.criteria, myCriteria: toCrit(my || {}), review: my ? my.review : '', blocked };
    }));
    res.json({ exams: out });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/service-targets', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const blocked = await targetBlocked(req, 'service');
    const criteria = (await getCriteria(school_id)).filter(c => c.targetType === 'service' && c.active);
    const out = await Promise.all(SERVICES.map(async (sv) => {
      const s = await aggregate(school_id, 'service', sv.id);
      const my = await Rating.findOne({ schoolId: school_id, targetType: 'service', targetId: sv.id, voterId: student_id });
      return { ...s, targetId: sv.id, name: sv.name, criteria: criteria.map(c => c.name), criteriaStats: s.criteria, myCriteria: toCrit(my || {}), review: my ? my.review : '', blocked };
    }));
    res.json({ services: out });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- admin / teacher summaries ----------

// Per-teacher aggregate + reviews, for admin only.
router.get('/admin-teacher-summary', requireAdmin, async (req, res) => {
  const { school_id } = req.session;
  try {
    const teachers = await teacherList(school_id);
    const out = await Promise.all(teachers.map(async (t) => {
      const s = await aggregate(school_id, 'teacher', t.targetId);
      const revs = await reviews('teacher', t.targetId);
      return { ...t, ...s, reviews: revs };
    }));
    res.json({ teachers: out });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Full summary of ALL rated things for the school (admin). Includes teachers,
// subjects, exams, services and learning resources with per-criterion averages,
// overall score and recent reviews.
router.get('/admin-summary', requireAdmin, async (req, res) => {
  const { school_id } = req.session;
  try {
    const [teachers, subjects, exams, services, resources] = await Promise.all([
      (async () => {
        const list = await teacherList(school_id);
        return Promise.all(list.map(async (t) => {
          const s = await aggregate(school_id, 'teacher', t.targetId);
          const revs = await reviews('teacher', t.targetId);
          return { targetType: 'teacher', targetId: t.targetId, name: t.name, role: t.role, ...s, reviews: revs };
        }));
      })(),
      (async () => {
        const subs = await Subject.find({ schoolId: school_id });
        return Promise.all(subs.map(async (sub) => {
          const t = String(sub._id);
          const s = await aggregate(school_id, 'subject', t);
          const revs = await reviews('subject', t);
          return { targetType: 'subject', targetId: t, name: sub.name, gradeLevel: sub.gradeLevel, ...s, reviews: revs };
        }));
      })(),
      (async () => {
        const exs = await Exam.find({ schoolId: school_id });
        return Promise.all(exs.map(async (ex) => {
          const t = String(ex._id);
          const s = await aggregate(school_id, 'exam', t);
          const revs = await reviews('exam', t);
          const subject = ex.subjectId ? (await Subject.findById(ex.subjectId)) : null;
          return { targetType: 'exam', targetId: t, name: ex.title, gradeLevel: ex.gradeLevel, subject: subject ? subject.name : '', ...s, reviews: revs };
        }));
      })(),
      (async () => Promise.all(SERVICES.map(async (sv) => {
        const s = await aggregate(school_id, 'service', sv.id);
        const revs = await reviews('service', sv.id);
        return { targetType: 'service', targetId: sv.id, name: sv.name, ...s, reviews: revs };
      })))(),
      (async () => {
        const res2 = await LearningResource.find({ schoolId: school_id });
        return Promise.all(res2.map(async (r) => {
          const t = String(r._id);
          const s = await aggregate(school_id, 'learningResource', t);
          const revs = await reviews('learningResource', t);
          return { targetType: 'learningResource', targetId: t, name: r.title || 'Resource', ...s, reviews: revs };
        }));
      })()
    ]);
    res.json({ teachers, subjects, exams, services, resources });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Own aggregate + reviews, for the rated teacher (or admin). Teachers can see
// their OWN teacher rating and their OWN exams' ratings here.
router.get('/my-summary', requireAdmin, async (req, res) => {
  const { school_id, admin_id, role } = req.session;
  try {
    const t = await Admin.findById(admin_id);

    // own teacher rating
    const teacher = (() => {
      const s = aggregate(school_id, 'teacher', String(admin_id)).then(async (agg) => ({
        ...agg, reviews: await reviews('teacher', String(admin_id))
      }));
      return s;
    })();

    // exams this teacher created
    const exams = await Exam.find({ schoolId: school_id, createdBy: admin_id });
    const examSummaries = await Promise.all(exams.map(async (ex) => {
      const t2 = String(ex._id);
      const s = await aggregate(school_id, 'exam', t2);
      const revs = await reviews('exam', t2);
      const subject = ex.subjectId ? (await Subject.findById(ex.subjectId)) : null;
      return { targetId: t2, name: ex.title, gradeLevel: ex.gradeLevel, subject: subject ? subject.name : '', ...s, reviews: revs };
    }));

    const teacherRes = await teacher;
    res.json({
      teacher: { targetId: String(admin_id), name: t ? (t.fullName || t.username) : '', role: t ? t.role : '' },
      teacherRating: teacherRes,
      exams: examSummaries,
      role
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
