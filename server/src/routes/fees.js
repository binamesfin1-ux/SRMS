const express = require('express');
const router = express.Router();
const { StudentFeeAccount, Student, School, AcademicYear } = require('../models');
const { requireAdmin, requireDirector, requireStudent, requireParent } = require('../middleware/auth');
const { logAudit } = require('../services/audit');

function billedFor(item) {
  return Math.round(item.amount * (1 - (item.discountPct || 0) / 100) * 100) / 100;
}

function accountSummary(acc) {
  const billed = (acc.items || []).reduce((s, i) => s + billedFor(i), 0);
  const paid = (acc.items || []).reduce((s, i) => s + (i.paidAmount || 0), 0);
  const outstanding = Math.max(0, Math.round((billed - paid) * 100) / 100);
  const status = billed === 0 ? 'no_charges' : outstanding <= 0.01 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
  return {
    _id: acc._id,
    studentId: acc.studentId,
    studentCode: acc.studentCode,
    studentName: acc.studentName,
    grade: acc.grade,
    section: acc.section,
    academicYear: acc.academicYear,
    periodLabel: acc.periodLabel,
    itemsCount: (acc.items || []).length,
    paymentsCount: (acc.payments || []).length,
    billed,
    paid,
    outstanding,
    status
  };
}

async function resolveTerritory(req, res, next) {
  req.schoolId = req.session.school_id;
  next();
}

// ---- Per-grade fee analytics (only grades that have fee accounts) ----
router.get('/grades', requireAdmin, requireDirector, resolveTerritory, async (req, res) => {
  try {
    const accounts = await StudentFeeAccount.find({ schoolId: req.schoolId }).lean();
    const byKey = new Map();
    for (const acc of accounts) {
      if (!acc.items || acc.items.length === 0) continue;
      const sum = accountSummary(acc);
      const key = `${acc.grade || 0}|${acc.section || 'A'}`;
      if (!byKey.has(key)) {
        byKey.set(key, { grade: acc.grade || 0, section: acc.section || 'A', students: 0, billed: 0, paid: 0, outstanding: 0, paidStudents: 0, partialStudents: 0, unpaidStudents: 0 });
      }
      const g = byKey.get(key);
      g.students += 1;
      g.billed += sum.billed;
      g.paid += sum.paid;
      g.outstanding += sum.outstanding;
      if (sum.status === 'paid') g.paidStudents += 1;
      else if (sum.status === 'partial') g.partialStudents += 1;
      else if (sum.status === 'unpaid') g.unpaidStudents += 1;
    }
    const grades = [...byKey.values()].map(g => ({
      ...g,
      billed: Math.round(g.billed * 100) / 100,
      paid: Math.round(g.paid * 100) / 100,
      outstanding: Math.round(g.outstanding * 100) / 100,
      paidPct: g.billed ? Math.round(g.paid / g.billed * 100) : 0
    })).sort((a, b) => (a.grade - b.grade) || (a.section < b.section ? -1 : 1));
    res.json({ grades });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Fee accounts list (admin) with student detail for the failing students table ----
router.get('/accounts', requireAdmin, requireDirector, resolveTerritory, async (req, res) => {
  try {
    const accounts = await StudentFeeAccount.find({ schoolId: req.schoolId }).lean().sort({ grade: 1, studentName: 1 });
    const rows = accounts.map(accountSummary);
    res.json({ accounts: rows });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Single account (admin) ----
router.get('/account/:studentId', requireAdmin, requireDirector, resolveTerritory, async (req, res) => {
  try {
    const acc = await StudentFeeAccount.findOne({ schoolId: req.schoolId, studentId: req.params.studentId }).lean();
    if (!acc) return res.status(404).json({ error: 'No fee account for this student.' });
    res.json({ account: { ...accountSummary(acc), items: acc.items, payments: acc.payments } });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Generate fee accounts for active students from the school fee structure ----
router.post('/generate', requireAdmin, requireDirector, resolveTerritory, async (req, res) => {
  try {
    const school = await School.findById(req.schoolId);
    if (!school) return res.status(404).json({ error: 'School not found' });
    const structures = school.feeStructures || [];
    if (structures.length === 0) return res.status(400).json({ error: 'No fee structures configured. Add fee structures first.' });

    let academicYear = (req.body && req.body.academicYear) || '';
    if (!academicYear) {
      const current = await AcademicYear.findOne({ schoolId: req.schoolId, isCurrent: true }).lean();
      academicYear = current ? current.name : String(new Date().getFullYear());
    }
    const periodLabel = (req.body && req.body.periodLabel) || academicYear;

    const students = await Student.find({ schoolId: req.schoolId, status: { $ne: 'withdrawn' } }).lean();
    let created = 0, updated = 0, skipped = 0;
    for (const s of students) {
      const items = structures
        .filter(fs => !fs.gradeLevel || Number(fs.gradeLevel) === Number(s.grade))
        .map(fs => ({
          name: fs.name,
          feeType: fs.feeType || 'tuition',
          amount: fs.amount,
          discountPct: fs.discountPct || 0,
          dueDate: null
        }));
      if (items.length === 0) { skipped += 1; continue; }
      let acc = await StudentFeeAccount.findOne({ schoolId: req.schoolId, studentId: s._id, academicYear });
      if (acc) {
        const existing = new Set((acc.items || []).map(i => `${i.feeType}|${i.name}`));
        const fresh = items.filter(i => !existing.has(`${i.feeType}|${i.name}`));
        if (fresh.length > 0) {
          acc.items.push(...fresh);
          acc.studentName = `${s.firstName} ${s.lastName}`;
          acc.studentCode = s.studentId;
          acc.grade = s.grade;
          acc.section = s.section;
          acc.updatedAt = new Date();
          await acc.save();
        }
        updated += 1;
      } else {
        await StudentFeeAccount.create({
          schoolId: req.schoolId,
          studentId: s._id,
          studentCode: s.studentId,
          studentName: `${s.firstName} ${s.lastName}`,
          grade: s.grade,
          section: s.section,
          academicYear,
          periodLabel,
          items
        });
        created += 1;
      }
    }
    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'fees_generate', targetType: 'feeAccount', details: { created, updated, academicYear } });
    res.json({ ok: true, created, updated, skipped, academicYear, periodLabel });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Record a payment against a student's fee account ----
router.post('/pay', requireAdmin, requireDirector, resolveTerritory, async (req, res) => {
  try {
    const { studentId, amount, method, reference, note } = req.body || {};
    const paidAmount = Math.round(Number(amount) * 100) / 100;
    if (!studentId || !paidAmount || paidAmount <= 0) return res.status(400).json({ error: 'studentId and positive amount are required.' });
    const acc = await StudentFeeAccount.findOne({ schoolId: req.schoolId, studentId });
    if (!acc) return res.status(404).json({ error: 'No fee account for this student.' });

    let remaining = paidAmount;
    const feedItems = (acc.items || []).slice().sort((a, b) => {
      const da = a.dueDate ? new Date(a.dueDate) : new Date('9999-12-31');
      const db = b.dueDate ? new Date(b.dueDate) : new Date('9999-12-31');
      return da - db;
    });
    for (const item of feedItems) {
      if (remaining <= 0) break;
      const owed = billedFor(item) - (item.paidAmount || 0);
      if (owed <= 0) continue;
      const apply = Math.min(remaining, owed);
      item.paidAmount = Math.round(((item.paidAmount || 0) + apply) * 100) / 100;
      remaining = Math.round((remaining - apply) * 100) / 100;
    }
    acc.payments.push({
      amount: paidAmount - remaining,
      method: method || 'cash',
      reference: reference || '',
      note: note || '',
      receivedBy: req.session.full_name || req.session.username || ''
    });
    acc.updatedAt = new Date();
    await acc.save();

    logAudit({ schoolId: req.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'fees_payment', targetType: 'feeAccount', targetId: String(acc._id), details: { amount: paidAmount - remaining, studentId, method } });
    res.json({ ok: true, account: { ...accountSummary(acc), items: acc.items, payments: acc.payments } });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Student own fees ----
router.get('/my', requireStudent, async (req, res) => {
  try {
    const acc = await StudentFeeAccount.findOne({ schoolId: req.session.school_id, studentCode: req.session.student_id }).lean();
    if (!acc) return res.json({ account: null });
    res.json({ account: { ...accountSummary(acc), items: acc.items, payments: acc.payments } });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

// ---- Parent children fees ----
router.get('/family', requireParent, async (req, res) => {
  try {
    const codes = req.parent.studentIds || [];
    const accounts = await StudentFeeAccount.find({ schoolId: req.session.school_id, studentCode: { $in: codes } }).lean().sort({ grade: 1, studentName: 1 });
    const children = accounts.map(accountSummary);
    res.json({ children });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;