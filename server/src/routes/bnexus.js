const express = require('express');
const router = express.Router();
const { Admin, Student } = require('../models');
const {
  ollamaHealthCheck, queryOllama, checkIdentityOverride, buildSystemContext,
  autoExtractMemory, DEFAULT_MODEL
} = require('../services/ai');
const { schoolIsPremium } = require('../services/premium');

router.get('/status', async (req, res) => {
  const health = await ollamaHealthCheck();
  res.json({ online: health.online, model: health.model || DEFAULT_MODEL, message: health.message });
});

router.post('/', async (req, res) => {
  // accept both student and admin sessions
  const token = req.cookies && req.cookies.token;
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  const { verifyToken } = require('../middleware/auth');
  const payload = verifyToken(token);
  if (!payload || !['student', 'admin'].includes(payload.portal)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { action, message, model, history, memory } = req.body;

  if (action === 'models') {
    const health = await ollamaHealthCheck();
    return res.json({ models: health.online ? health.models : [], online: health.online, message: health.message });
  }

  const userModel = payload.portal === 'student' ? Student : Admin;
  const user = await userModel[payload.portal === 'student' ? 'findOne' : 'findById'](
    payload.portal === 'student' ? { schoolId: payload.school_id, studentId: payload.student_id } : payload.admin_id
  );

  if (!user) return res.status(404).json({ error: 'User not found' });

  if (action === 'save_memory') {
    if (!user.aiMemory) user.aiMemory = {};
    Object.assign(user.aiMemory, memory || {});
    await user.save();
    return res.json({ ok: true, memory: user.aiMemory });
  }

  if (action === 'load_memory') {
    return res.json({ memory: user.aiMemory || {} });
  }

  if (action === 'chat') {
    // BnexusAI chat is a Pro plan feature. Memory actions stay open so an
    // existing conversation's notes are not lost on downgrade.
    if (!(await schoolIsPremium(payload.school_id))) {
      return res.status(402).json({
        reply: 'BnexusAI is a Pro plan feature. Ask your director to upgrade the school to Pro.',
        premiumRequired: true,
        online: true
      });
    }
    const health = await ollamaHealthCheck();
    if (!health.online || !health.hasModel) {
      return res.json({ reply: health.message || 'BnexusAI is not active.try activating.', online: false });
    }

    const identity = checkIdentityOverride(message);
    if (identity) {
      return res.json({ reply: identity, online: true });
    }

    const autoMem = autoExtractMemory(message || '');
    if (Object.keys(autoMem).length > 0) {
      if (!user.aiMemory) user.aiMemory = {};
      Object.assign(user.aiMemory, autoMem);
      await user.save();
    }

    let performanceStats = null;
    if (payload.portal === 'admin') {
      performanceStats = await computeAdminStats(payload.school_id);
    }

    const ctx = buildSystemContext({ role: payload.portal === 'admin' ? 'admin' : 'student', memory: user.aiMemory, performanceStats });

    const historyArr = Array.isArray(history) ? history.slice(-20) : [];
    const formatted = historyArr.map(h => `<|${h.role}|>${h.content}<|end|>`).join('\n');
    const prompt = `${ctx}\n\n${formatted}\n<|user|>${message}<|end|>\n<|assistant|>`;

    const reply = await queryOllama(prompt, model || DEFAULT_MODEL, { numPredict: 600 });
    if (!reply) {
      return res.json({ reply: 'BnexusAI could not process your request right now. Please try again.', online: true });
    }
    return res.json({ reply: reply.trim(), online: true });
  }

  res.status(400).json({ error: 'Unknown action' });
});

async function computeAdminStats(schoolId) {
  const { Mark, Student } = require('../models');
  const marks = await Mark.find({ schoolId }).populate('subjectId');
  const students = await Student.find({ schoolId });
  const sMap = {};
  students.forEach(s => sMap[s.studentId] = { name: `${s.firstName} ${s.lastName}`, grade: s.grade, section: s.section });

  const totals = {};
  const counts = {};
  marks.forEach(m => {
    const student = sMap[m.studentId];
    if (!student) return;
    const key = `${m.studentId}`;
    if (!totals[key]) { totals[key] = 0; counts[key] = 0; }
    totals[key] += m.score;
    counts[key]++;
  });

  const avgs = Object.keys(totals).map(id => ({ id, name: sMap[id].name, grade: sMap[id].grade, section: sMap[id].section, avg: totals[id] / counts[id] }));
  const sorted = avgs.sort((a, b) => b.avg - a.avg);

  let stats = 'Top 5 Scorers in School:\n';
  sorted.slice(0, 5).forEach((s, i) => stats += `${i + 1}. ${s.name} (${s.avg.toFixed(1)}%) ${s.grade}-${s.section}\n`);

  const grades = {};
  avgs.forEach(a => {
    if (!grades[a.grade]) grades[a.grade] = [];
    grades[a.grade].push(a);
  });
  stats += '\nTop Scorer per Grade:\n';
  Object.keys(grades).sort().forEach(g => {
    const top = grades[g].sort((a, b) => b.avg - a.avg)[0];
    if (top) stats += `Grade ${g}: ${top.name} (${top.avg.toFixed(1)}%)\n`;
  });

  return stats;
}

module.exports = router;
