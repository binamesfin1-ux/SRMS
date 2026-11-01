const bcrypt = require('bcryptjs');
const { Admin, Student, Parent, SuperAdmin, Registration } = require('../models');


// Predefined recovery questions. Kept server-side so the client cannot submit
// arbitrary questions and so every stored question has a stable meaning.
const RECOVERY_QUESTIONS = [
  'What was the name of your first school?',
  'What was the name of a teacher you remember well?',
  'What was the name of the first town or city you lived in?',
  'What was the first book that made an impression on you?',
  'What is the name of a childhood friend you still remember?',
  'What was the name of your favourite childhood pet?',
  'What was your favourite subject at school?',
  'What was the name of the street you grew up on?'
];

const MIN_ANSWER = 2;
const MAX_ANSWER = 120;
const HASH_ROUNDS = 12;

// Answers are compared after a documented, conservative normalization: trim
// accidental leading/trailing spaces, collapse runs of whitespace, and treat
// letter case consistently. Nothing else is changed, so a user is not surprised
// by punctuation being silently discarded.
function normalizeAnswer(value) {
  return String(value == null ? '' : value)
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function validateQuestions(input) {
  if (!Array.isArray(input) || input.length !== 3) {
    return { error: 'Choose exactly three recovery questions.' };
  }
  const questions = [];
  for (const item of input) {
    const question = String((item && item.question) || '').trim();
    const answer = normalizeAnswer(item && item.answer);
    if (!RECOVERY_QUESTIONS.includes(question)) {
      return { error: 'Choose each recovery question from the provided list.' };
    }
    if (answer.length < MIN_ANSWER) {
      return { error: 'Each recovery answer needs at least 2 characters.' };
    }
    if (answer.length > MAX_ANSWER) {
      return { error: `Recovery answers must be ${MAX_ANSWER} characters or fewer.` };
    }
    questions.push({ question, answer });
  }
  if (new Set(questions.map((q) => q.question)).size !== 3) {
    return { error: 'Choose three different recovery questions.' };
  }
  return { questions };
}

async function hashAnswer(answer) {
  return bcrypt.hash(normalizeAnswer(answer), HASH_ROUNDS);
}

async function verifyAnswer(answer, hash) {
  if (!hash) return false;
  return bcrypt.compare(normalizeAnswer(answer), hash);
}

function accountKeyFor(type, doc) {
  if (!doc || !doc._id) return '';
  return String(doc._id);
}

// Resolve a username exactly the way the unified login does, so a credential a
// user signs in with is also the one recovery accepts. Every lookup is scoped to
// the selected school; the platform owner is only found when no school is given.
async function findAccountByUsername({ schoolId, username }) {
  const name = String(username || '').trim();
  if (!name) return null;

  if (!schoolId) {
    const superadmin = await SuperAdmin.findOne({ username: name });
    if (superadmin) return { userType: 'superadmin', doc: superadmin, schoolId: null };
    return null;
  }

  const admin = await Admin.findOne({ schoolId, username: name });
  if (admin) return { userType: 'admin', doc: admin, schoolId };

  const student = await Student.findOne({
    schoolId,
    $or: [{ studentId: name }, { loginUsername: name }]
  });
  if (student) return { userType: 'student', doc: student, schoolId };

  const parent = await Parent.findOne({ schoolId, username: name });
  if (parent) return { userType: 'parent', doc: parent, schoolId };

  const applicant = await Registration.findOne({
    schoolId,
    applicantUsername: name,
    submittedAt: { $ne: null }
  });
  if (applicant) return { userType: 'applicant', doc: applicant, schoolId };

  return null;
}

function passwordHashOf(account) {
  return account && account.doc ? account.doc.passwordHash : '';
}

function actorTypeFor(userType) {
  if (userType === 'applicant') return 'applicant';
  return userType;
}

function actorIdFor(account) {
  if (!account || !account.doc) return '';
  if (account.userType === 'student') return account.doc.studentId;
  if (account.userType === 'parent') return account.doc.username;
  return String(account.doc._id);
}

async function applyNewPassword(account, passwordHash) {
  const doc = account.doc;
  doc.passwordHash = passwordHash;
  if (doc.mustChangePassword !== undefined) doc.mustChangePassword = false;
  if (doc.resetToken !== undefined) doc.resetToken = null;
  if (doc.resetTokenExpiry !== undefined) doc.resetTokenExpiry = null;
  await doc.save();

  // The applicant account and the student account created on approval are the
  // same person. Resetting either credentials pair keeps both usable, so the
  // username issued at submission never stops working after promotion.
  if (account.userType === 'applicant') {
    await Student.updateOne(
      { schoolId: doc.schoolId, registrationId: doc._id },
      { $set: { passwordHash } }
    );
  } else if (account.userType === 'student' && doc.registrationId) {
    await Registration.updateOne(
      { _id: doc.registrationId, schoolId: doc.schoolId },
      { $set: { passwordHash } }
    );
  }
}

module.exports = {
  RECOVERY_QUESTIONS,
  MIN_ANSWER,
  MAX_ANSWER,
  normalizeAnswer,
  validateQuestions,
  hashAnswer,
  verifyAnswer,
  findAccountByUsername,
  passwordHashOf,
  accountKeyFor,
  actorTypeFor,
  actorIdFor,
  applyNewPassword
};
