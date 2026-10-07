const express = require('express');
const router = express.Router();
const { PracticeQuiz, PracticeQuizAssignment, PracticeQuizAttempt, Subject, Student } = require('../models');
const { requireStudent } = require('../middleware/auth');
const { requirePremium } = require('../services/premium');
const { generatePracticeQuiz, aiHealthCheck, activeProvider } = require('../services/ai');
const rateLimit = require('../middleware/rateLimit');

// Self-test quiz: the student asks BnexusAI for a quiz on a topic they choose,
// takes it, and gets graded feedback. Nothing here is official — no Mark is
// written and no ExamSession is created, so a practice quiz can never change a
// real result.

// Generation costs a model call, so cap it per IP. Separate scope from the login
// budget so practice sessions and sign-ins never eat each other's quota.
const quizGenerationLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  scope: 'quiz.generate',
  message: 'You are generating quizzes too quickly. Please wait a few minutes and try again.'
});

const DIFFICULTIES = ['easy', 'medium', 'hard'];
const MIN_QUESTIONS = 3;
const MAX_QUESTIONS = 20;
const MAX_TOPIC_LENGTH = 120;

// The list the student picks a subject from. Curriculum only — if the school has
// not set up subjects the student still gets a free-text box, because the topic
// they care about is what matters and must not be blocked by missing setup.
router.get('/subjects', requireStudent, async (req, res) => {
  try {
    const subjects = await Subject.find({ schoolId: req.session.school_id })
      .select('name gradeLevel')
      .sort({ name: 1 });
    res.json({ subjects, aiProvider: activeProvider() });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// Tells the client whether an AI provider is reachable, so the UI can warn
// before the student spends time filling in the form for nothing.
router.get('/status', requireStudent, async (req, res) => {
  const health = await aiHealthCheck();
  res.json({
    online: health.online,
    hasModel: health.hasModel,
    provider: health.provider,
    model: health.model,
    message: health.message
  });
});

// Starts generation and returns immediately. The quiz is persisted first so the
// work survives a refresh, a navigation, or the student closing the tab —
// generation continues in the background and the client polls GET /quiz/:id.
router.post('/generate', requireStudent, requirePremium, quizGenerationLimiter, async (req, res) => {
  const { school_id, student_id } = req.session;
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  const difficulty = DIFFICULTIES.includes(req.body?.difficulty) ? req.body.difficulty : 'medium';
  const requested = parseInt(req.body?.count, 10);

  if (!subject) return res.status(400).json({ error: 'Please choose a subject.' });
  if (!topic) return res.status(400).json({ error: 'Please enter the topic you want to be quizzed on.' });
  if (topic.length > MAX_TOPIC_LENGTH) {
    return res.status(400).json({ error: `Topic must be ${MAX_TOPIC_LENGTH} characters or fewer.` });
  }
  if (!Number.isInteger(requested) || requested < MIN_QUESTIONS || requested > MAX_QUESTIONS) {
    return res.status(400).json({ error: `Number of questions must be between ${MIN_QUESTIONS} and ${MAX_QUESTIONS}.` });
  }

  // Refuse early rather than creating a row that can only fail. Saves the
  // student a wait and avoids leaving 'failed' quizzes in their history.
  const health = await aiHealthCheck();
  if (!health.online || !health.hasModel) {
    return res.status(503).json({
      error: health.message || 'BnexusAI is not available right now. Please try again later.',
      aiOffline: true
    });
  }

  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id })
      .select('grade');
    const quiz = await PracticeQuiz.create({
      schoolId: school_id,
      studentId: student_id,
      subject,
      topic,
      difficulty,
      questionCount: requested,
      provider: health.provider || activeProvider(),
      status: 'generating'
    });

    // fire-and-forget: the response returns now, generation continues regardless
    (async () => {
      try {
        const questions = await generatePracticeQuiz({
          subject,
          topic,
          difficulty,
          count: requested,
          gradeLevel: student?.grade ? `Grade ${student.grade}` : ''
        });
        if (!questions.length) {
          throw new Error('BnexusAI could not produce a usable quiz for that topic. Try a broader topic.');
        }
        // The model may return fewer than asked. Record what actually arrived so
        // the UI can tell the student instead of implying a full-length quiz.
        await PracticeQuiz.updateOne(
          { _id: quiz._id },
          { questions, totalPoints: questions.reduce((sum, q) => sum + (q.points || 1), 0), status: 'ready' }
        );
      } catch (e) {
        await PracticeQuiz.updateOne(
          { _id: quiz._id },
          { status: 'failed', error: e.message || 'Generation failed' }
        );
      }
    })();

    res.json({ quizId: String(quiz._id), status: 'generating' });
  } catch (err) {
    console.error('[quiz.js] generate start error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const quizzes = await PracticeQuiz.find({ schoolId: school_id, studentId: student_id })
      .sort({ createdAt: -1 })
      .limit(50);
    // Summaries only — a list of 50 quizzes must not carry 50 sets of answers.
    res.json({
      quizzes: quizzes.map(q => ({
        _id: q._id,
        subject: q.subject,
        topic: q.topic,
        difficulty: q.difficulty,
        questionCount: q.questions.length || q.questionCount,
        status: q.status,
        percentage: q.percentage,
        score: q.score,
        totalPoints: q.totalPoints,
        createdAt: q.createdAt,
        completedAt: q.completedAt
      }))
    });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---- Teacher-assigned practice quizzes (student side) ----------------------

// The quizzes a teacher has published to this student's grade (and section).
// Each row carries the student's attempt summary, if any, so the list can show
// "Completed — 80%" without a second request.
router.get('/assigned', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id }).select('grade section');
    if (!student) return res.status(404).json({ error: 'Student not found.' });

    const quizzes = await PracticeQuizAssignment.find({
      schoolId: school_id,
      status: 'published',
      gradeLevel: student.grade,
      $or: [{ section: '' }, { section: student.section }]
    }).select('title subject topic difficulty dueAt publishedAt questions').sort({ publishedAt: -1 });

    const attempts = await PracticeQuizAttempt.find({
      schoolId: school_id, studentId: student_id, assignmentId: { $in: quizzes.map(q => q._id) }
    });
    const byAssignment = {};
    attempts.forEach(a => { byAssignment[String(a.assignmentId)] = a; });

    res.json({
      quizzes: quizzes.map(q => {
        const a = byAssignment[String(q._id)];
        return {
          _id: q._id, title: q.title, subject: q.subject, topic: q.topic, difficulty: q.difficulty,
          dueAt: q.dueAt, publishedAt: q.publishedAt, questionCount: q.questions.length,
          attempt: a ? { score: a.score, totalPoints: a.totalPoints, percentage: a.percentage, completedAt: a.completedAt } : null
        };
      })
    });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// One assignment. If the student has already completed it, the correct answers
// and explanations come back for review; otherwise they are stripped, exactly as
// the self-test route does.
router.get('/assigned/:id', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id }).select('grade section');
    if (!student) return res.status(404).json({ error: 'Student not found.' });
    const quiz = await PracticeQuizAssignment.findOne({
      _id: req.params.id, schoolId: school_id, status: 'published',
      gradeLevel: student.grade, $or: [{ section: '' }, { section: student.section }]
    });
    if (!quiz) return res.status(404).json({ error: 'Practice quiz not found.' });

    const attempt = await PracticeQuizAttempt.findOne({
      schoolId: school_id, studentId: student_id, assignmentId: quiz._id
    });
    const plain = quiz.toObject();
    if (!attempt) {
      for (const q of plain.questions) { delete q.correctIndex; delete q.explanation; }
    }
    res.json({ quiz: plain, attempt: attempt ? attempt.toObject() : null });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/assigned/:id/submit', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const student = await Student.findOne({ schoolId: school_id, studentId: student_id }).select('grade section');
    if (!student) return res.status(404).json({ error: 'Student not found.' });
    const quiz = await PracticeQuizAssignment.findOne({
      _id: req.params.id, schoolId: school_id, status: 'published',
      gradeLevel: student.grade, $or: [{ section: '' }, { section: student.section }]
    });
    if (!quiz) return res.status(404).json({ error: 'Practice quiz not found.' });
    if (!quiz.questions.length) return res.status(409).json({ error: 'This quiz has no questions.' });

    const existing = await PracticeQuizAttempt.findOne({
      schoolId: school_id, studentId: student_id, assignmentId: quiz._id
    });
    if (existing) return res.status(409).json({ error: 'You have already submitted this quiz.', attempt: existing.toObject() });

    const submitted = Array.isArray(req.body?.answers) ? req.body.answers : [];
    const answers = [];
    let score = 0;
    let totalPoints = 0;
    for (const q of quiz.questions) {
      const points = q.points || 1;
      totalPoints += points;
      const entry = submitted.find(a => a?.questionId === String(q._id));
      const selectedIndex = Number.isInteger(entry?.selectedIndex)
        && entry.selectedIndex >= 0 && entry.selectedIndex < q.options.length
        ? entry.selectedIndex
        : null;
      const isCorrect = selectedIndex !== null && selectedIndex === q.correctIndex;
      if (isCorrect) score += points;
      answers.push({ questionId: String(q._id), selectedIndex, isCorrect });
    }

    let attempt;
    try {
      attempt = await PracticeQuizAttempt.create({
        schoolId: school_id, assignmentId: quiz._id, studentId: student_id, answers,
        score, totalPoints,
        percentage: totalPoints ? Math.round((score / totalPoints) * 100) : 0,
        completedAt: new Date()
      });
    } catch (e) {
      // The unique index is the real guard against a double submit racing the
      // check above; report it the same way.
      if (e && e.code === 11000) {
        return res.status(409).json({ error: 'You have already submitted this quiz.' });
      }
      throw e;
    }

    res.json({ attempt: attempt.toObject(), quiz: quiz.toObject(), correct: answers.filter(a => a.isCorrect).length });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// Strips the answers before the quiz has been submitted. Without this the client
// could read correctIndex out of the response and answer perfectly every time,
// which makes the self-test worthless.
function redact(quiz) {
  const plain = quiz.toObject();
  if (plain.status === 'completed') return plain;
  for (const q of plain.questions || []) {
    delete q.correctIndex;
    delete q.explanation;
  }
  return plain;
}

router.get('/:id', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const quiz = await PracticeQuiz.findOne({
      _id: req.params.id, schoolId: school_id, studentId: student_id
    });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    res.json({ quiz: redact(quiz) });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// Grades the attempt. Grading happens here rather than in the browser so the
// stored result always matches the stored questions, and so a client cannot post
// its own score.
router.post('/:id/submit', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const quiz = await PracticeQuiz.findOne({
      _id: req.params.id, schoolId: school_id, studentId: student_id
    });
    if (!quiz) return res.status(404).json({ error: 'Quiz not found.' });
    if (quiz.status === 'generating') return res.status(409).json({ error: 'This quiz is still being generated.' });
    if (quiz.status === 'failed') return res.status(409).json({ error: 'This quiz failed to generate.' });
    if (!quiz.questions.length) return res.status(409).json({ error: 'This quiz has no questions.' });
    if (quiz.status === 'completed') {
      return res.status(409).json({ error: 'This quiz has already been submitted.', quiz });
    }

    const submitted = Array.isArray(req.body?.answers) ? req.body.answers : [];
    const answers = [];
    let score = 0;
    let totalPoints = 0;

    for (const q of quiz.questions) {
      const points = q.points || 1;
      totalPoints += points;
      const entry = submitted.find(a => a?.questionId === String(q._id));
      // An out-of-range or missing index counts as wrong rather than erroring:
      // the student gets a result for what they actually answered.
      const selectedIndex = Number.isInteger(entry?.selectedIndex)
        && entry.selectedIndex >= 0 && entry.selectedIndex < q.options.length
        ? entry.selectedIndex
        : null;
      const isCorrect = selectedIndex !== null && selectedIndex === q.correctIndex;
      if (isCorrect) score += points;
      answers.push({ questionId: String(q._id), selectedIndex, isCorrect });
    }

    quiz.answers = answers;
    quiz.score = score;
    quiz.totalPoints = totalPoints;
    quiz.percentage = totalPoints ? Math.round((score / totalPoints) * 100) : 0;
    quiz.status = 'completed';
    quiz.completedAt = new Date();
    await quiz.save();

    // Only now is it safe to hand back the correct answers, for the review screen.
    res.json({ quiz: quiz.toObject(), correct: answers.filter(a => a.isCorrect).length });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/:id', requireStudent, async (req, res) => {
  const { school_id, student_id } = req.session;
  try {
    const r = await PracticeQuiz.deleteOne({
      _id: req.params.id, schoolId: school_id, studentId: student_id
    });
    if (!r.deletedCount) return res.status(404).json({ error: 'Quiz not found.' });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
