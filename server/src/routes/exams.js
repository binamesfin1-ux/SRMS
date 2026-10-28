const express = require('express');
const router = express.Router();
const { Exam, ExamQuestion, Subject } = require('../models');
const { requireAdmin } = require('../middleware/auth');
const { generateMCQQuestions, ollamaHealthCheck, publicHealthMessage, getUserPreferredModel } = require('../services/ai');
const { logAudit } = require('../services/audit');

// Kicks off background question generation. Returns immediately; the client polls
// GET /:examId/generation-status. Generation continues even if the admin leaves
// the page, so AI-driven work is never interrupted by navigation/refresh.
router.post('/:examId/generate-questions', requireAdmin, async (req, res) => {
  const { examId } = req.params;
  const { subject, grade, difficulty, count } = req.body;
  try {
    const exam = await Exam.findOne({ _id: examId, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });
    if (exam.aiGenerating && exam.aiGenerating.generating) {
      return res.status(409).json({ error: 'Question generation is already in progress.' });
    }

    const preferredModel = (await getUserPreferredModel(req.session)) || undefined;
    const model = typeof req.body?.model === 'string' && req.body.model.trim()
      ? req.body.model.trim()
      : preferredModel;
    const health = await ollamaHealthCheck(model);
    if (!health.online || !health.hasModel) {
      return res.status(503).json({ error: publicHealthMessage(health) });
    }

    // Update every exam in the school (in case another tab navigates) and start.
    await Exam.updateOne({ _id: examId, schoolId: req.session.school_id }, {
      aiGenerating: { generating: true, type: 'questions', startedAt: new Date(), count: count || 5 }
    });
    res.json({ started: true, examId });

    (async () => {
      try {
        const questions = await generateMCQQuestions({
          subject: subject || (exam.subjectId ? ((await Subject.findOne({ _id: exam.subjectId, schoolId: req.session.school_id })) || {}).name : 'General') || 'General',
          grade: grade || exam.gradeLevel,
          difficulty: difficulty || 'medium',
          count: count || 5,
          model
        });
        if (questions.length === 0) {
          await Exam.updateOne({ _id: examId, schoolId: req.session.school_id }, { aiGenerating: { generating: false, type: 'questions', error: 'Failed to generate questions.' } });
          return;
        }
        await ExamQuestion.insertMany(questions.map(q => ({ ...q, examId })));
        await Exam.updateOne({ _id: examId, schoolId: req.session.school_id }, { aiGenerating: { generating: false, type: 'questions', generated: questions.length, finishedAt: new Date() } });
        await logAudit({ schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'ai_generate_questions', targetType: 'exam', targetId: examId, details: { count: questions.length } });
      } catch (e) {
        await Exam.updateOne({ _id: examId, schoolId: req.session.school_id }, { aiGenerating: { generating: false, type: 'questions', error: e.message || 'Generation failed' } });
      }
    })();
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Polled by the client to re-attach to a running/finished generation.
router.get('/:examId/generation-status', requireAdmin, async (req, res) => {
  const { examId } = req.params;
  try {
    const exam = await Exam.findOne({ _id: examId, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });
    const total = await ExamQuestion.countDocuments({ examId });
    res.json({ aiGenerating: exam.aiGenerating || { generating: false }, totalQuestions: total });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
