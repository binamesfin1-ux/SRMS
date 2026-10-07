require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const http = require('http');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const { WebSocketServer } = require('./ws');
const { verifyToken } = require('./middleware/auth');
const mongoose_models = require('./models');

// Paths that must keep working while a school is suspended for non-payment,
// otherwise the director can never reach the page that lets them pay.
const SUSPENSION_EXEMPT_PREFIXES = [
  '/api/auth',            // login, logout, /me, password reset
  '/api/health',
  '/api/superadmin',      // the platform owner resolves the suspension
  '/api/admin/billing',   // the school's own subscription + payment pages
  '/api/payments',        // provider callbacks (Telebirr/CBE Birr)
  '/api/registrar/settings' // public registration wizard needs school info
];

// Gate every school-scoped API request, not just /api/admin and /api/student.
// Previously a suspended school could still reach analytics, ratings, polls,
// family, discussion, registrar, absence, learning, chat, fees and academic
// routes — which defeated the entire non-payment enforcement feature.
async function schoolSuspensionGate(req, res, next) {
  const fullPath = req.originalUrl || (req.baseUrl + (req.path || ''));
  if (SUSPENSION_EXEMPT_PREFIXES.some(p => fullPath.startsWith(p))) return next();

  const token = (req.cookies && req.cookies.token) ||
    (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.substring(7) : null);
  const payload = token ? verifyToken(token) : null;
  if (!payload || !payload.school_id) return next();
  if (payload.portal !== 'admin' && payload.portal !== 'student' && payload.portal !== 'parent') return next();

  // A director must always be able to reach billing to restore the school, and
  // nothing else. Letting a suspended director through every route meant
  // suspension was cosmetic for exactly the account that owns the account.
  if (payload.portal === 'admin' && payload.role === 'admin') {
    const directorPaths = [
      '/api/admin/billing', '/api/admin/fees', '/api/admin/export',
      '/api/admin/settings', '/api/admin/dashboard', '/api/admin/me',
      '/api/admin/notifications'
    ];
    const path = (req.baseUrl || '') + (req.path || '');
    if (directorPaths.some(p => path === p || path.startsWith(p + '/'))) return next();
  }

  try {
    const school = await mongoose_models.School.findById(payload.school_id).select('suspended suspensionReason');
    if (school && school.suspended) {
      return res.status(403).json({
        error: 'school_suspended', schoolSuspended: true,
        reason: school.suspensionReason || 'This school is currently suspended due to an unpaid subscription.'
      });
    }
  } catch  { /* allow request on DB hiccup */ }
  next();
}

const app = express();
const server = http.createServer(app);

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());
// Personal documents — sick cards, payment receipts, Fayda ID scans, student and
// parent photos. These used to be served to anyone who could guess a filename,
// so a leaked URL exposed a student's medical records. They now require a valid
// signed-in session.
// Known limit: the check proves the caller is a real user, not that the file
// belongs to their school. Uploaded filenames are random (not the student's own
// name or ID), so they cannot be guessed, but a URL shared across schools is
// still readable by the other school's staff. Closing that fully needs an
// owner recorded per file and a lookup here.
const PRIVATE_UPLOAD_DIRS = new Set(['absence', 'receipts', 'registrations', 'family']);

app.use('/uploads', (req, res, next) => {
  const seg = (req.path || '').split('/').filter(Boolean)[0];
  if (!seg || !PRIVATE_UPLOAD_DIRS.has(seg)) return next();

  const token = (req.cookies && req.cookies.token) ||
    (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.substring(7) : null);
  const payload = token ? verifyToken(token) : null;
  if (payload && payload.school_id) return next();

  // Applicants are not signed in, but the wizard still has to preview the
  // photo / Fayda scan it just uploaded. A plain <img src> cannot send a header,
  // so the same applicantToken that guards the wizard steps is accepted as a
  // query parameter, and only while that registration is still a draft.
  const applicantToken = req.query && req.query.applicantToken;
  if (seg === 'registrations' && applicantToken) {
    return mongoose_models.Registration
      .exists({ applicantToken: String(applicantToken), status: 'incomplete' })
      .then(ok => (ok ? next() : res.status(403).json({ error: 'Invalid registration session.' })))
      // A database failure must not fall through to "allow": that would let a
      // guessed token read another applicant's documents whenever the DB hiccups.
      .catch(() => res.status(503).json({ error: 'Could not verify this document. Please try again.' }));
  }

  return res.status(401).json({ error: 'Sign in to view this document.' });
}, express.static(path.join(__dirname, '..', 'uploads'), {
  dotfiles: 'deny',
  index: false,
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'private, no-store');
  }
}));

const authRoutes = require('./routes/auth');
const chatRoutes = require('./routes/chat');
const examRoutes = require('./routes/exams');
const adminRoutes = require('./routes/admin');
const billingRoutes = require('./routes/billing');
const paymentCallbackRoutes = require('./routes/paymentCallbacks');
const studentRoutes = require('./routes/student');
const learningRoutes = require('./routes/learning');
const bnexusRoutes = require('./routes/bnexus');
const notificationRoutes = require('./routes/notifications');
const superAdminRoutes = require('./routes/superadmin');
const superAdminPaymentsRoutes = require('./routes/superadminPayments');
const miscRoutes = require('./routes/misc');
const featuresRoutes = require('./routes/features');
const ratingsRoutes = require('./routes/ratings');
const discussionRoutes = require('./routes/discussion');
const registrarRoutes = require('./routes/registrar');
const academicsRoutes = require('./routes/academics');
const familyRoutes = require('./routes/family');
const feeStructureRoutes = require('./routes/feeStructure');
const pollRoutes = require('./routes/polls');
const analyticsRoutes = require('./routes/analytics');
const absenceRoutes = require('./routes/absence');
const academicRoutes = require('./routes/academic');
const studentLifecycleRoutes = require('./routes/studentLifecycle');
const feesRoutes = require('./routes/fees');
const mealsRoutes = require('./routes/meals');
const cardsRoutes = require('./routes/cards');
const quizRoutes = require('./routes/quiz');
const practiceQuizRoutes = require('./routes/practiceQuizzes');

app.use('/api', schoolSuspensionGate);

app.use('/api/auth', authRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/exams', examRoutes);
// Student exam-session endpoints (/available, /:examId/session, /sync, /submit,
// /exam-result/:sessionId) live in student.js but the client calls them under
// /api/exams/*, so this mount is load-bearing, not a duplicate of the line above.
app.use('/api/exams', studentRoutes);
app.use('/api/admin', adminRoutes);
  app.use('/api/admin/billing', billingRoutes);
  app.use('/api/admin/practice-quizzes', practiceQuizRoutes);
app.use('/api/payments', paymentCallbackRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/learning', learningRoutes);
app.use('/api/bnexus', bnexusRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/superadmin', superAdminRoutes);
app.use('/api/superadmin', superAdminPaymentsRoutes);
app.use('/api', miscRoutes);
app.use('/api/features', featuresRoutes);
app.use('/api/ratings', ratingsRoutes);
app.use('/api/discussion', discussionRoutes);
app.use('/api/registrar', registrarRoutes);
app.use('/api/academics', academicsRoutes);
app.use('/api/family', familyRoutes);
app.use('/api/polls', pollRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/absence', absenceRoutes);
app.use('/api/academic', academicRoutes);
app.use('/api/fee-structure', feeStructureRoutes);
app.use('/api/admin/lifecycle', studentLifecycleRoutes);
app.use('/api/fees', feesRoutes);
app.use('/api/meals', mealsRoutes);
app.use('/api/cards', cardsRoutes);
app.use('/api/quiz', quizRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err, req, res, _next) => {
  console.error('[Error]', req.method, req.originalUrl, '-', err.message);
  if (err.stack) console.error(err.stack);
  res.status(err.status || 500).json({ error: err.message || 'Server error' });
});

const PORT = process.env.PORT || 8080;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/srms';

// The former `migrateMarkProvenance()` boot hook now lives in
// migrations/001-mark-provenance.js and is run by the migration runner, which
// records that it was applied so it does not re-run on every boot.

// Only bind the database and start listening when this file is executed
// directly (i.e. `npm start`). When imported by the test suite we just want the
// exported `app`, and the tests bring up their own connection + ephemeral port.
if (require.main === module) {
  mongoose.connect(MONGODB_URI)
    .then(async () => {
      console.log('Connected to MongoDB');
      // Pending schema/data migrations run before anything serves traffic, so the
      // app never starts against a half-applied schema. This replaces the old
      // unconditional `migrateMarkProvenance()` call.
      const { runMigrations } = require('./migrations');
      await runMigrations({ mongoose });
      const { startBillingScheduler } = require('./services/billingScheduler');
      startBillingScheduler();
      WebSocketServer(server);
      server.listen(PORT, () => {
        console.log(`EduOS server running on port ${PORT}`);
      });
    })
    .catch(err => {
      console.error('MongoDB connection error:', err.message || err);
      process.exit(1);
    });
}

module.exports = { app, server, mongoose };
