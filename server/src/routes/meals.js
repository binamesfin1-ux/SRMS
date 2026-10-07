const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const router = express.Router();

const { Student, MealRecord, MealMenu, School } = require('../models');
const { requireAdmin, requirePermission } = require('../middleware/auth');
const { PERMISSIONS } = require('../auth/permissions');
const { logAudit } = require('../services/audit');

const MEALS = ['breakfast', 'lunch', 'dinner'];

const DAYS = [
  { n: 1, label: 'Monday' }, { n: 2, label: 'Tuesday' },
  { n: 3, label: 'Wednesday' }, { n: 4, label: 'Thursday' },
  { n: 5, label: 'Friday' }, { n: 6, label: 'Saturday' },
  { n: 7, label: 'Sunday' }
];

// 1 = Monday ... 7 = Sunday. JS getDay() is 0 = Sunday, so shift it and fold 0
// to 7 rather than keeping two different day-numbering schemes in the database.
function dayOfWeek(d = new Date()) {
  return d.getDay() === 0 ? 7 : d.getDay();
}

// Serving window per meal, used to mark which meal the station is in right now.
const MEAL_WINDOWS = [
  { mealType: 'breakfast', from: 4, to: 11 },
  { mealType: 'lunch', from: 11, to: 16 },
  { mealType: 'dinner', from: 16, to: 24 }
];

function currentMealType(d = new Date()) {
  const h = d.getHours();
  const hit = MEAL_WINDOWS.find((w) => h >= w.from && h < w.to);
  return hit ? hit.mealType : null;
}

function isValidTimeStr(s) {
  return s === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

// Ambiguous glyphs (0/O, 1/I) are left out: these codes get read aloud when a
// scanner is down and typed by hand from a printed card.
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 10;

function newCardCode() {
  const bytes = crypto.randomBytes(CODE_LENGTH);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

// Local calendar date. Meals happen at fixed local times, so a UTC date would
// put a late-night scan on the wrong day and quietly skew the kitchen totals.
function localDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isValidDateStr(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function publicStudent(s) {
  return {
    studentId: s.studentId,
    name: `${s.firstName} ${s.lastName}`.trim(),
    firstName: s.firstName,
    lastName: s.lastName,
    grade: s.grade,
    section: s.section,
    stream: s.stream,
    photo: s.profileImage || '',
    isSuspended: !!s.isSuspended,
    suspensionReason: s.suspensionReason || '',
    cardCode: s.cardCode || null,
    // Kitchen flags. The station shows these before a tray is handed over.
    allergies: s.allergies || [],
    diet: s.diet || 'regular',
    dietNote: s.dietNote || ''
  };
}

// True when this student needs the kitchen to pay attention. Used to sort
// dietary students to the top of the scan result and to flag the roster.
function hasDietFlag(s) {
  return (s.allergies && s.allergies.length > 0)
    || (s.diet && s.diet !== 'regular')
    || !!s.dietNote;
}

// Resolves a scanned code to a student inside the caller's school. The school
// filter is what stops a card from one school working at another.
async function resolveStudent(schoolId, rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return { error: 'No code supplied.', status: 400 };

  const byCard = await Student.findOne({ schoolId, cardCode: code }).lean();
  if (byCard) return { student: byCard };

  // Fallback so the serving line keeps moving when a card is unreadable: staff
  // can type the student's ID instead.
  const byId = await Student.findOne({ schoolId, studentId: code }).lean();
  if (byId) return { student: byId, viaStudentId: true };

  return { error: 'No student in this school matches that code.', status: 404 };
}

async function mealsToday(schoolId, studentId, date) {
  const rows = await MealRecord.find({ schoolId, studentId, date }).lean();
  const out = {};
  for (const m of MEALS) out[m] = null;
  for (const r of rows) out[r.mealType] = r.servedAt;
  return out;
}

// ---------- Card lookup / pre-scan check ----------

// Used by the station before serving, and by manual code entry.
router.get('/lookup', requireAdmin, requirePermission(PERMISSIONS.MEALS_SERVE), async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const found = await resolveStudent(schoolId, req.query.code);
    if (found.error) return res.status(found.status).json({ error: found.error });

    const date = localDateStr();
    res.json({
      student: publicStudent(found.student),
      viaStudentId: !!found.viaStudentId,
      date,
      meals: await mealsToday(schoolId, found.student.studentId, date)
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Serve a meal ----------

router.post('/scan', requireAdmin, requirePermission(PERMISSIONS.MEALS_SERVE), async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const { code, mealType, override } = req.body;

    if (!MEALS.includes(mealType)) {
      return res.status(400).json({ error: `mealType must be one of ${MEALS.join(', ')}` });
    }

    const found = await resolveStudent(schoolId, code);
    if (found.error) return res.status(found.status).json({ error: found.error });

    const student = found.student;
    const date = localDateStr();
    const servedBy = req.session.full_name || req.session.username || 'staff';

    let record;
    let created = false;
    let duplicated = false;

    try {
      record = await MealRecord.create({
        schoolId, studentId: student.studentId, date, mealType,
        recordedByType: req.session.role || 'admin',
        recordedById: req.session.admin_id || ''
      });
      created = true;
    } catch (err) {
      // The unique index rejected a second serving of the same meal.
      if (err.code !== 11000) throw err;
      duplicated = true;

      if (override !== true) {
        const existing = await MealRecord.findOne({ schoolId, studentId: student.studentId, date, mealType }).lean();
        return res.status(409).json({
          error: 'Already served',
          alreadyServed: true,
          mealType,
          date,
          servedAt: existing ? existing.servedAt : null,
          firstServedBy: existing ? existing.recordedById : '',
          student: publicStudent(student),
          meals: await mealsToday(schoolId, student.studentId, date)
        });
      }

      // Staff override: keep the original serving time and count the override.
      record = await MealRecord.findOneAndUpdate(
        { schoolId, studentId: student.studentId, date, mealType },
        { $inc: { overrideCount: 1 }, $set: { overriddenBy: servedBy } },
        { new: true }
      ).lean();
    }

    const servedCount = await MealRecord.countDocuments({ schoolId, date, mealType });
    const studentCount = await Student.countDocuments({ schoolId });

    if (created) {
      await logAudit({
        schoolId, actorType: 'admin', actorId: req.session.admin_id,
        action: 'meal_served', targetType: 'student', targetId: student.studentId,
        details: { mealType, date, name: `${student.firstName} ${student.lastName}` }
      });
    }

    res.json({
      ok: true,
      overridden: duplicated,
      mealType,
      date,
      servedAt: record.servedAt,
      student: publicStudent(student),
      viaStudentId: !!found.viaStudentId,
      meals: await mealsToday(schoolId, student.studentId, date),
      counts: { served: servedCount, students: studentCount }
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Today's serving counts ----------

router.get('/today', requireAdmin, requirePermission(PERMISSIONS.MEALS_VIEW), async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const date = isValidDateStr(req.query.date) ? req.query.date : localDateStr();
    const mealType = MEALS.includes(req.query.mealType) ? req.query.mealType : null;
    const grade = req.query.grade ? Number(req.query.grade) : null;

    const studentFilter = { schoolId };
    if (grade) studentFilter.grade = grade;
    const students = await Student.find(studentFilter).select('studentId firstName lastName grade section').lean();

    const recordFilter = { schoolId, date };
    if (mealType) recordFilter.mealType = mealType;
    const records = await MealRecord.find(recordFilter).sort({ servedAt: -1 }).limit(500).lean();

    const perMeal = Object.fromEntries(MEALS.map((m) => [m, 0]));
    for (const r of records) perMeal[r.mealType] = (perMeal[r.mealType] || 0) + 1;

    // What is planned for the meal the station is in right now.
    const dow = dayOfWeek(new Date(`${date}T12:00:00`));
    const nowMeal = currentMealType();
    const menu = await MealMenu.findOne({ schoolId, dayOfWeek: dow, mealType: nowMeal }).lean();

    res.json({
      date,
      mealType,
      dayOfWeek: dow,
      currentMeal: nowMeal,
      menu: menu ? { items: menu.items, servingsTarget: menu.servingsTarget, servedFrom: menu.servedFrom, servedUntil: menu.servedUntil, note: menu.note } : null,
      totals: perMeal,
      grandTotal: records.length,
      students: students.length,
      recent: records.slice(0, 25).map((r) => ({
        studentId: r.studentId,
        mealType: r.mealType,
        servedAt: r.servedAt,
        overridden: r.overrideCount > 0
      }))
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Kitchen planning report ----------

// Per-student breakdown across all three meals, plus who has not been served.
router.get('/report', requireAdmin, requirePermission(PERMISSIONS.MEALS_VIEW), async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const date = isValidDateStr(req.query.date) ? req.query.date : localDateStr();
    const grade = req.query.grade ? Number(req.query.grade) : null;

    const studentFilter = { schoolId };
    if (grade) studentFilter.grade = grade;
    const students = await Student.find(studentFilter)
      .select('studentId firstName lastName grade section isSuspended')
      .sort({ grade: 1, section: 1, firstName: 1 })
      .lean();

    const records = await MealRecord.find({
      schoolId, date,
      // Scoped to the filtered roster, otherwise byMeal/servings keep counting
      // the whole school even when the report is narrowed to one grade.
      studentId: { $in: students.map((s) => s.studentId) }
    }).lean();

    const byStudent = new Map();
    for (const r of records) {
      if (!byStudent.has(r.studentId)) byStudent.set(r.studentId, {});
      byStudent.get(r.studentId)[r.mealType] = {
        servedAt: r.servedAt,
        overridden: r.overrideCount > 0
      };
    }

    const rows = students.map((s) => {
      const got = byStudent.get(s.studentId) || {};
      return {
        studentId: s.studentId,
        name: `${s.firstName} ${s.lastName}`.trim(),
        grade: s.grade,
        section: s.section,
        isSuspended: !!s.isSuspended,
        breakfast: !!got.breakfast,
        lunch: !!got.lunch,
        dinner: !!got.dinner,
        meals: MEALS.filter((m) => got[m]).length,
        overridden: MEALS.some((m) => got[m] && got[m].overridden)
      };
    });

    const byMeal = Object.fromEntries(MEALS.map((m) => [m, rows.filter((r) => r[m]).length]));
    const byGrade = {};
    for (const r of rows) {
      const g = `Grade ${r.grade}${r.section ? ` ${r.section}` : ''}`;
      if (!byGrade[g]) byGrade[g] = { served: 0, students: 0 };
      byGrade[g].students += 1;
      byGrade[g].served += r.meals;
    }

    res.json({
      date,
      byMeal,
      totals: { students: rows.length, servings: records.length },
      byGrade,
      rows
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Weekly menu schedule ----------

// The whole week at a glance: all 21 slots, whether or not the kitchen has
// filled them in, so the planner grid always renders the same shape.
router.get('/menu', requireAdmin, requirePermission(PERMISSIONS.MEALS_MENU), async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const menus = await MealMenu.find({ schoolId }).lean();
    const byKey = new Map(menus.map((m) => [`${m.dayOfWeek}:${m.mealType}`, m]));

    const onRoll = await Student.countDocuments({ schoolId });

    res.json({
      days: DAYS,
      meals: MEALS,
      defaultTarget: onRoll,
      currentDay: dayOfWeek(),
      currentMeal: currentMealType(),
      slots: DAYS.flatMap((d) => MEALS.map((m) => {
        const found = byKey.get(`${d.n}:${m}`);
        return {
          dayOfWeek: d.n,
          mealType: m,
          items: found ? found.items : [],
          servingsTarget: found ? found.servingsTarget : 0,
          servedFrom: found ? found.servedFrom : '',
          servedUntil: found ? found.servedUntil : '',
          note: found ? found.note : '',
          set: !!found
        };
      }))
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Save one slot. An empty menu with no timings is treated as clearing the slot
// so a planner can blank a day without needing a separate delete action.
router.put('/menu', requireAdmin, requirePermission(PERMISSIONS.MEALS_MENU), async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const day = Number(req.body.dayOfWeek);
    const mealType = req.body.mealType;
    const items = Array.isArray(req.body.items)
      ? req.body.items.map((i) => String(i).trim()).filter(Boolean).slice(0, 20)
      : [];

    if (!Number.isInteger(day) || day < 1 || day > 7) {
      return res.status(400).json({ error: 'dayOfWeek must be 1 (Monday) to 7 (Sunday).' });
    }
    if (!MEALS.includes(mealType)) {
      return res.status(400).json({ error: `mealType must be one of ${MEALS.join(', ')}` });
    }

    // Absent/blank means "not planned yet", which is 0. Number(undefined) is NaN,
    // so a plain Number() here would reject every save that omits the field.
    const rawTarget = req.body.servingsTarget;
    const target = (rawTarget === undefined || rawTarget === null || rawTarget === '')
      ? 0 : Number(rawTarget);
    if (!Number.isFinite(target) || target < 0 || target > 100000) {
      return res.status(400).json({ error: 'servingsTarget must be between 0 and 100000.' });
    }

    const servedFrom = String(req.body.servedFrom || '').trim();
    const servedUntil = String(req.body.servedUntil || '').trim();
    if (!isValidTimeStr(servedFrom) || !isValidTimeStr(servedUntil)) {
      return res.status(400).json({ error: 'Times must be in HH:MM 24-hour form.' });
    }

    const note = String(req.body.note || '').trim().slice(0, 300);
    const updatedBy = req.session.full_name || req.session.username || '';

    if (!items.length && !servedFrom && !servedUntil && !note && !target) {
      await MealMenu.deleteOne({ schoolId, dayOfWeek: day, mealType });
      return res.json({ ok: true, cleared: true, dayOfWeek: day, mealType });
    }

    const doc = await MealMenu.findOneAndUpdate(
      { schoolId, dayOfWeek: day, mealType },
      {
        $set: { items, servingsTarget: Math.round(target), servedFrom, servedUntil, note, updatedBy },
        $setOnInsert: { schoolId, dayOfWeek: day, mealType },
        $currentDate: { updatedAt: true }
      },
      { new: true, upsert: true }
    ).lean();

    res.json({ ok: true, cleared: false, slot: doc });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Serving roster (who ate, who did not) ----------

// Every student on roll for the date, with their serving state for that one
// meal. Students with no record are "missed" rather than absent from the list,
// which is the whole point of this endpoint.
router.get('/roster', requireAdmin, requirePermission(PERMISSIONS.MEALS_VIEW), async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const date = isValidDateStr(req.query.date) ? req.query.date : localDateStr();
    const mealType = MEALS.includes(req.query.mealType) ? req.query.mealType : 'breakfast';
    const grade = req.query.grade ? Number(req.query.grade) : null;

    const studentFilter = { schoolId };
    if (grade) studentFilter.grade = grade;
    const students = await Student.find(studentFilter)
      .select('studentId firstName lastName grade section isSuspended allergies diet dietNote profileImage')
      .sort({ grade: 1, section: 1, firstName: 1 })
      .lean();

    const records = await MealRecord.find({ schoolId, date, mealType })
      .select('studentId servedAt recordedById recordedByType overrideCount overriddenBy')
      .lean();
    const byStudent = new Map(records.map((r) => [r.studentId, r]));

    // The menu for this meal on this weekday, so the roster header can show
    // what was actually planned next to what was served.
    const menu = await MealMenu.findOne({ schoolId, dayOfWeek: dayOfWeek(new Date(`${date}T12:00:00`)), mealType }).lean();

    const rows = students.map((s) => {
      const rec = byStudent.get(s.studentId);
      return {
        studentId: s.studentId,
        name: `${s.firstName} ${s.lastName}`.trim(),
        firstName: s.firstName,
        lastName: s.lastName,
        grade: s.grade,
        section: s.section,
        photo: s.profileImage || '',
        isSuspended: !!s.isSuspended,
        allergies: s.allergies || [],
        diet: s.diet || 'regular',
        dietNote: s.dietNote || '',
        dietFlag: hasDietFlag(s),
        served: !!rec,
        servedAt: rec ? rec.servedAt : null,
        recordedBy: rec ? rec.recordedById : '',
        overrideCount: rec ? rec.overrideCount : 0
      };
    });

    const served = rows.filter((r) => r.served);

    res.json({
      date,
      mealType,
      dayOfWeek: dayOfWeek(new Date(`${date}T12:00:00`)),
      menu: menu ? { items: menu.items, servingsTarget: menu.servingsTarget, note: menu.note } : null,
      totals: {
        students: rows.length,
        served: served.length,
        missed: rows.length - served.length,
        overrides: served.filter((r) => r.overrideCount > 0).length,
        dietFlags: rows.filter((r) => r.dietFlag).length,
        // What the kitchen planned, falling back to the roll when unset.
        expected: menu && menu.servingsTarget ? menu.servingsTarget : rows.length
      },
      rows
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- ID cards ----------

// Issues a card code to anyone who does not have one yet, so printing a class
// set does not need a separate "issue cards" step first.
async function ensureCardCodes(students) {
  const missing = students.filter((s) => !s.cardCode);
  if (missing.length) {
    await Promise.all(missing.map((s) => {
      s.cardCode = newCardCode();
      return s.save();
    }));
  }
  return students;
}

// Batch card data for printing, with the QR already rendered as SVG.
router.get('/cards', requireAdmin, requirePermission(PERMISSIONS.CARDS_VIEW), async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const filter = { schoolId };
    if (req.query.grade) filter.grade = Number(req.query.grade);
    if (req.query.section) filter.section = req.query.section;
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));

    const students = await Student.find(filter)
      .sort({ grade: 1, section: 1, firstName: 1 })
      .limit(limit);

    await ensureCardCodes(students);

    const school = await School.findById(schoolId).select('name').lean();
    const schoolName = school ? school.name : '';

    const cards = await Promise.all(students.map(async (s) => ({
      ...publicStudent(s),
      // The QR encodes the code and nothing else.
      qr: await QRCode.toString(s.cardCode, { type: 'svg', margin: 1, width: 240 })
    })));

    res.json({ date: localDateStr(), count: cards.length, schoolName, cards });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Lost or damaged card: mint a fresh code. The old one stops matching
// immediately, because the lookup is by cardCode and nothing else.
router.post('/cards/:studentId/reissue', requireAdmin, requirePermission(PERMISSIONS.CARDS_RENEW), async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const student = await Student.findOne({ schoolId, studentId: req.params.studentId });
    if (!student) return res.status(404).json({ error: 'Student not found in this school' });

    const previous = student.cardCode;
    student.cardCode = newCardCode();
    await student.save();

    await logAudit({
      schoolId, actorType: 'admin', actorId: req.session.admin_id,
      action: 'card_reissued', targetType: 'student', targetId: student.studentId,
      details: { name: `${student.firstName} ${student.lastName}` }
    });

    res.json({
      student: publicStudent(student),
      previousCodeIssued: !!previous,
      qr: await QRCode.toString(student.cardCode, { type: 'svg', margin: 1, width: 240 })
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;