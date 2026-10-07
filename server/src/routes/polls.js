const express = require('express');
const router = express.Router();
const { Poll, PollVote } = require('../models');
const { requireAdmin, verifyToken, getToken } = require('../middleware/auth');

// Accept any member (student, parent, admin/teacher) with a valid school token.
function requireAnyMember(req, res, next) {
  const payload = getToken(req) ? verifyToken(getToken(req)) : null;
  if (!payload || !['student', 'parent', 'admin'].includes(payload.portal)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!payload.school_id) return res.status(401).json({ error: 'Unauthorized' });
  req.session = payload;
  // For admins ensure admin_id exists; parents/students carry username/student_id.
  if (payload.portal === 'admin' && !payload.admin_id) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

function identity(req) {
  if (req.session.portal === 'admin') return { voterType: 'admin', voterId: String(req.session.admin_id) };
  if (req.session.portal === 'parent') return { voterType: 'parent', voterId: req.session.username };
  return { voterType: 'student', voterId: req.session.student_id };
}

async function enrichPolls(schoolId, id) {
  const polls = id ? [await Poll.findById(id)] : await Poll.find({ schoolId }).sort({ createdAt: -1 });
  const live = [];
  for (const p of polls) {
    if (!p) continue;
    const votes = await PollVote.find({ pollId: p._id }).select('choices');
    const counts = (p.options || []).map(() => 0);
    votes.forEach(v => (v.choices || []).forEach(c => { if (c >= 0 && c < counts.length) counts[c] += 1; }));
    live.push({
      ...p.toObject(),
      voteCounts: counts,
      totalVotes: votes.length,
      closed: p.status === 'closed' || (p.closingDate && new Date(p.closingDate).getTime() <= Date.now())
    });
  }
  return live;
}

router.get('/my-vote/:pollId', requireAnyMember, async (req, res) => {
  try {
    const { voterType, voterId } = identity(req);
    const vote = await PollVote.findOne({ pollId: req.params.pollId, schoolId: req.session.school_id, voterType, voterId });
    res.json({ vote: vote ? vote.choices : null });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Public (any member) ----------
router.get('/', requireAnyMember, async (req, res) => {
  try {
    const live = await enrichPolls(req.session.school_id, null);
    const { voterType, voterId } = identity(req);
    const mine = await PollVote.find({ schoolId: req.session.school_id, voterType, voterId }).select('pollId choices');
    const mineMap = {};
    mine.forEach(v => { mineMap[String(v.pollId)] = v.choices; });
    res.json({ polls: live.map(p => ({ ...p, myVote: mineMap[String(p._id)] || null })) });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/vote', requireAnyMember, async (req, res) => {
  try {
    const poll = await Poll.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!poll) return res.status(404).json({ error: 'Poll not found' });
    const closed = poll.status === 'closed' || (poll.closingDate && new Date(poll.closingDate).getTime() <= Date.now());
    if (closed) return res.status(400).json({ error: 'This poll has closed.' });

    // Single choice polls receive a number, multiple receive an array.
    const raw = req.body.choices;
    const choices = Array.isArray(raw) ? raw : (raw !== undefined && raw !== null ? [raw] : []);
    const clean = choices.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < poll.options.length);
    if (clean.length === 0) return res.status(400).json({ error: 'Pick at least one option.' });
    if (!poll.multiple && clean.length > 1) return res.status(400).json({ error: 'This is a single choice poll.' });
    const finalChoices = poll.multiple ? [...new Set(clean)] : [clean[0]];

    const { voterType, voterId } = identity(req);
    await PollVote.findOneAndUpdate(
      { pollId: poll._id, schoolId: req.session.school_id, voterType, voterId },
      { $set: { choices: finalChoices } },
      { upsert: true, returnDocument: 'after' }
    );
    const live = await enrichPolls(req.session.school_id, poll._id);
    res.json({ poll: { ...live[0], myVote: finalChoices } });
  } catch (err) {
    console.error('[polls.js] vote', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Admin ----------
router.post('/', requireAdmin, async (req, res) => {
  try {
    const { title, options, multiple, closingDate } = req.body;
    if (!title || !Array.isArray(options) || options.length < 2) {
      return res.status(400).json({ error: 'Title and at least two options are required.' });
    }
    const opts = options.map(String).map(s => s.trim()).filter(Boolean);
    if (opts.length < 2) return res.status(400).json({ error: 'At least two non-empty options are required.' });
    const poll = await Poll.create({
      schoolId: req.session.school_id,
      title: String(title).trim(),
      options: opts,
      multiple: !!multiple,
      closingDate: closingDate ? new Date(closingDate) : null,
      createdById: String(req.session.admin_id),
      createdByName: req.session.full_name || req.session.username || 'Admin'
    });
    res.json({ poll });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/:id/close', requireAdmin, async (req, res) => {
  try {
    const poll = await Poll.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!poll) return res.status(404).json({ error: 'Poll not found' });
    poll.status = 'closed';
    await poll.save();
    res.json({ poll });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    await Poll.deleteOne({ _id: req.params.id, schoolId: req.session.school_id });
    await PollVote.deleteMany({ pollId: req.params.id });
    res.json({ ok: true });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;