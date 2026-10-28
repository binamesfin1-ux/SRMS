const express = require('express');
const router = express.Router();
const { Student } = require('../models');
const { requireAdmin } = require('../middleware/auth');

function isDirector(session) {
  // Prefer the live DB role set by requireAdmin over the stale JWT claim.
  const role = session.liveRole || session.role;
  return role === 'admin' || role === 'director';
}

function actorName(req) {
  return String(req.session.full_name || req.session.username || req.session.admin_id || '');
}

router.post('/:studentId/promote', requireAdmin, async (req, res) => {
  try {
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.params.studentId });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    if (!isDirector(req.session)) return res.status(403).json({ error: 'Director required' });
    const fromGrade = student.grade;
    if (student.grade >= 12) {
      student.status = 'graduated';
      student.graduatedDate = new Date();
    } else {
      student.grade += 1;
    }
    student.academicHistory.push({
      type: 'promotion',
      fromGrade,
      toGrade: student.grade,
      reason: req.body.reason || 'Promoted by administrator',
      notes: req.body.notes || ''
    });
    student.statusHistory.push({
      status: student.status,
      reason: req.body.reason || 'Promoted by administrator',
      changedBy: actorName(req)
    });
    await student.save();
    res.json({ student: { studentId: student.studentId, grade: student.grade, status: student.status } });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

router.post('/:studentId/transfer', requireAdmin, async (req, res) => {
  try {
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.params.studentId });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    if (!isDirector(req.session)) return res.status(403).json({ error: 'Director required' });
    student.status = 'transferred';
    student.transferredTo = req.body.transferredTo || '';
    student.withdrawnDate = new Date();
    student.transferReason = req.body.transferReason || '';
    student.academicHistory.push({
      type: 'transfer',
      fromGrade: student.grade,
      fromSection: student.section,
      reason: req.body.reason || 'Transferred by administrator',
      notes: req.body.notes || ''
    });
    student.statusHistory.push({
      status: 'transferred',
      reason: req.body.reason || req.body.transferReason || 'Transferred by administrator',
      changedBy: actorName(req)
    });
    await student.save();
    res.json({ student: { studentId: student.studentId, status: student.status } });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

router.post('/:studentId/withdraw', requireAdmin, async (req, res) => {
  try {
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.params.studentId });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    if (!isDirector(req.session)) return res.status(403).json({ error: 'Director required' });
    student.status = 'withdrawn';
    student.withdrawnDate = new Date();
    student.transferReason = req.body.transferReason || 'Withdrawn by administrator';
    student.academicHistory.push({
      type: 'withdrawal',
      reason: req.body.reason || 'Withdrawn by administrator',
      notes: req.body.notes || ''
    });
    student.statusHistory.push({
      status: 'withdrawn',
      reason: req.body.reason || req.body.transferReason || 'Withdrawn by administrator',
      changedBy: actorName(req)
    });
    await student.save();
    res.json({ student: { studentId: student.studentId, status: student.status } });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

router.post('/:studentId/reactivate', requireAdmin, async (req, res) => {
  try {
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.params.studentId });
    if (!student) return res.status(404).json({ error: 'Student not found' });
    if (!isDirector(req.session)) return res.status(403).json({ error: 'Director required' });
    student.status = 'active';
    student.transferredTo = '';
    student.withdrawnDate = null;
    student.transferReason = '';
    student.academicHistory.push({
      type: 'reactivation',
      reason: req.body.reason || 'Reactivated by administrator',
      notes: req.body.notes || ''
    });
    student.statusHistory.push({
      status: 'active',
      reason: req.body.reason || 'Reactivated by administrator',
      changedBy: actorName(req)
    });
    await student.save();
    res.json({ student: { studentId: student.studentId, status: student.status } });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

router.get('/:studentId/academic-history', requireAdmin, async (req, res) => {
  try {
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.params.studentId }).lean();
    if (!student) return res.status(404).json({ error: 'Student not found' });
    res.json({ academicHistory: student.academicHistory || [] });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
