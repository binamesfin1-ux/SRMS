const express = require('express');
const router = express.Router();
const { School } = require('../models');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, async (req, res) => {
  try {
    const school = await School.findById(req.session.school_id).lean();
    res.json({ feeStructures: (school && school.feeStructures) || [] });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

router.post('/', requireAdmin, async (req, res) => {
  try {
    const school = await School.findById(req.session.school_id);
    if (!school) return res.status(404).json({ error: 'School not found' });
    school.feeStructures.push(req.body);
    await school.save();
    const added = school.feeStructures[school.feeStructures.length - 1];
    res.json({ feeStructure: added });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const school = await School.findById(req.session.school_id);
    if (!school) return res.status(404).json({ error: 'School not found' });
    const item = school.feeStructures.id(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    Object.assign(item, req.body);
    await school.save();
    res.json({ feeStructure: item });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const school = await School.findById(req.session.school_id);
    if (!school) return res.status(404).json({ error: 'School not found' });
    const item = school.feeStructures.id(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    school.feeStructures.pull(req.params.id);
    await school.save();
    res.json({ ok: true });
  } catch  { res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
