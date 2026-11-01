const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const mongoose = require('mongoose');
const {
  AccountRecovery, RecoveryChallenge, Admin, Student, Parent, SuperAdmin, Registration
} = require('../models');
const { recoveryLimiter, resetLimiter } = require('../middleware/rateLimit');
const { logAudit } = require('../services/audit');
const {
  findAccountByUsername, verifyAnswer, applyNewPassword, actorTypeFor, actorIdFor
} = require('../services/recovery');

const CHALLENGE_TTL_MS = 15 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const PASSWORD_MIN = 8;

function randomToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function challengeExpired(challenge) {
  return !challenge || challenge.consumedAt || new Date(challenge.expiresAt).getTime() <= Date.now();
}

// The response for every username is structurally identical. An unknown name
// and an account without configured questions both get a plain "not available"
// message, so this endpoint cannot be used to enumerate accounts.
function unavailable(res) {
  return res.json({
    available: false,
    questions: [],
    message: 'Question-based recovery is not available for that account. Contact your school office for help.'
  });
}

// ---------- Start ----------
// POST /api/auth/recovery/start { schoolId?, username }
router.post('/start', recoveryLimiter, async (req, res) => {
  try {
    const username = String((req.body && req.body.username) || '').trim();
    const rawSchool = req.body && req.body.schoolId;
    if (!username) return res.status(400).json({ error: 'Enter your username.' });
    if (rawSchool != null && rawSchool !== '' && rawSchool !== '__superadmin__' && !mongoose.isValidObjectId(rawSchool)) {
      return res.status(400).json({ error: 'Choose your school and try again.' });
    }
    const schoolId = rawSchool && rawSchool !== '__superadmin__' ? rawSchool : null;

    const account = await findAccountByUsername({ schoolId, username });
    if (!account) return unavailable(res);

    const recovery = await AccountRecovery.findOne({
      userType: account.userType,
      userId: account.doc._id
    });
    if (!recovery || !recovery.questions || recovery.questions.length !== 3) {
      return unavailable(res);
    }

    const challenge = await RecoveryChallenge.create({
      challengeToken: randomToken(),
      userType: account.userType,
      userId: account.doc._id,
      schoolId,
      username,
      eligible: true,
      recoveryVersion: recovery.updatedAt || recovery.createdAt || new Date(),
      step: 1,
      failedAttempts: 0,
      maxAttempts: MAX_ATTEMPTS,
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS)
    });

    res.json({
      available: true,
      challengeToken: challenge.challengeToken,
      questions: recovery.questions.map((q) => q.question),
      step: 1,
      total: 3,
      expiresAt: challenge.expiresAt
    });
  } catch (err) {
    console.error('[recovery.js] start', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Answer one question ----------
// Answers are submitted one at a time. A correct answer rotates the challenge
// token, so a token copied from a previous request cannot be replayed to skip a
// step, and a wrong answer consumes one of a small, challenge-scoped budget.
router.post('/answer', recoveryLimiter, async (req, res) => {
  try {
    const token = String((req.body && req.body.challengeToken) || '');
    const answer = String((req.body && req.body.answer) || '');
    if (!token) return res.status(400).json({ error: 'Start the recovery process again.' });
    const challenge = await RecoveryChallenge.findOne({ challengeToken: token });
    if (challengeExpired(challenge)) {
      return res.status(400).json({ error: 'This recovery session has expired. Start again.', code: 'challenge_expired' });
    }
    if (!challenge.eligible || !challenge.userId) {
      return res.status(400).json({ error: 'This recovery session is no longer valid. Start again.', code: 'challenge_expired' });
    }

    const recovery = await AccountRecovery.findOne({
      userType: challenge.userType,
      userId: challenge.userId
    });
    if (!recovery || recovery.questions.length !== 3) {
      challenge.consumedAt = new Date();
      await challenge.save();
      return res.status(400).json({ error: 'This recovery session is no longer valid. Start again.', code: 'challenge_expired' });
    }
    if (challenge.recoveryVersion
      && recovery.updatedAt
      && new Date(recovery.updatedAt).getTime() !== new Date(challenge.recoveryVersion).getTime()) {
      challenge.consumedAt = new Date();
      await challenge.save();
      return res.status(400).json({ error: 'Your recovery questions were changed. Start again.', code: 'challenge_expired' });
    }
    if (!answer.trim()) {
      return res.status(400).json({ error: 'Enter your answer.' });
    }

    const index = Math.max(0, Math.min(2, Number(challenge.step) - 1));
    const stored = recovery.questions[index];
    const ok = await verifyAnswer(answer, stored && stored.answerHash);
    if (!ok) {
      challenge.failedAttempts += 1;
      const remaining = Math.max(0, (challenge.maxAttempts || MAX_ATTEMPTS) - challenge.failedAttempts);
      if (remaining === 0) {
        challenge.consumedAt = new Date();
        await challenge.save();
        return res.status(401).json({
          error: 'Too many incorrect answers. Start the recovery process again.',
          code: 'too_many_attempts'
        });
      }
      await challenge.save();
      return res.status(401).json({
        error: `That answer is not correct. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        attemptsRemaining: remaining
      });
    }

    challenge.failedAttempts = 0;
    if (challenge.step >= 3) {
      const resetToken = randomToken();
      challenge.step = 4;
      challenge.resetGranted = true;
      challenge.resetToken = hashResetToken(resetToken);
      challenge.expiresAt = new Date(Date.now() + RESET_TTL_MS);
      await challenge.save();
      await logAudit({
        schoolId: challenge.schoolId || null,
        actorType: actorTypeFor(challenge.userType),
        actorId: String(challenge.userId),
        action: 'account_recovery_verified',
        targetType: 'account',
        targetId: String(challenge.userId),
        details: { userType: challenge.userType }
      });
      return res.json({
        complete: true,
        resetToken,
        expiresAt: challenge.expiresAt
      });
    }

    challenge.step += 1;
    challenge.challengeToken = randomToken();
    challenge.expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
    await challenge.save();
    res.json({
      complete: false,
      challengeToken: challenge.challengeToken,
      step: challenge.step,
      total: 3,
      question: recovery.questions[challenge.step - 1].question,
      expiresAt: challenge.expiresAt
    });
  } catch (err) {
    console.error('[recovery.js] answer', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Complete the reset ----------
router.post('/reset', resetLimiter, async (req, res) => {
  try {
    const token = String((req.body && req.body.resetToken) || '');
    const password = String((req.body && req.body.password) || '');
    const confirm = req.body && req.body.confirmPassword !== undefined
      ? String(req.body.confirmPassword) : password;
    if (!token) return res.status(400).json({ error: 'This reset link is no longer valid. Start again.' });
    if (password.length < PASSWORD_MIN) {
      return res.status(400).json({ error: `Choose a password of at least ${PASSWORD_MIN} characters.` });
    }
    if (password !== confirm) {
      return res.status(400).json({ error: 'The two passwords do not match.' });
    }

    const challenge = await RecoveryChallenge.findOne({
      resetToken: hashResetToken(token),
      resetGranted: true,
      consumedAt: null,
      expiresAt: { $gt: new Date() }
    });
    if (!challenge || !challenge.userId) {
      return res.status(400).json({ error: 'This reset link has expired or was already used. Start again.', code: 'reset_expired' });
    }

    const model = {
      applicant: Registration, student: Student, parent: Parent,
      admin: Admin, superadmin: SuperAdmin
    }[challenge.userType];
    const doc = model ? await model.findById(challenge.userId) : null;
    if (!doc) {
      challenge.consumedAt = new Date();
      await challenge.save();
      return res.status(400).json({ error: 'This account is no longer available. Contact your school office.' });
    }

    const account = { userType: challenge.userType, doc, schoolId: challenge.schoolId };
    const passwordHash = await bcrypt.hash(password, 12);
    await applyNewPassword(account, passwordHash);

    // Single use: this challenge (and any sibling grants) can never reset again.
    challenge.consumedAt = new Date();
    await challenge.save();
    await RecoveryChallenge.updateMany(
      { userType: challenge.userType, userId: challenge.userId, _id: { $ne: challenge._id } },
      { $set: { consumedAt: new Date(), resetGranted: false, eligible: false } }
    );

    await logAudit({
      schoolId: challenge.schoolId || null,
      actorType: actorTypeFor(challenge.userType),
      actorId: actorIdFor(account),
      action: 'account_password_reset',
      targetType: 'account',
      targetId: String(challenge.userId),
      details: { userType: challenge.userType }
    }).catch(() => {});

    res.json({ ok: true, username: challenge.username });
  } catch (err) {
    console.error('[recovery.js] reset', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
