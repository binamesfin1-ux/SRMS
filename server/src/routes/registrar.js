const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const mongoose = require('mongoose');
const {
  School, Student, Parent, Registration, Payment, SchoolPaymentSettings
} = require('../models');
const { requireAdmin, isRegistrar, isDirector, requireRegistrarEdit } = require('../middleware/auth');
const { makeUploader } = require('../utils/upload');
const { DOC_MB, describeUploadError } = require('../utils/uploadLimits');
const { extractFromText } = require('../services/receiptExtractor');
const { logAudit } = require('../services/audit');
const { sendEmail } = require('../utils/mailer');

// One cap covers photos and scans together, so it is set to the document ceiling;
// the public form checks the smaller photo limit in the browser first.
const { upload: regUpload } = makeUploader('registrations', ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.pdf', '.doc', '.docx'], DOC_MB);
const { upload: receiptUpload } = makeUploader('receipts', ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.pdf'], DOC_MB);

const SENSITIVE_EXCLUDE = '-passwordHash -resetToken -resetTokenExpiry';

// Multi-part fields for the registration wizard (photos + report card + Fayda ID files).
const WIZARD_UPLOAD = regUpload.fields([
  { name: 'studentPhoto', maxCount: 1 },
  { name: 'reportCard', maxCount: 1 },
  { name: 'parentPhoto', maxCount: 1 },
  { name: 'studentFayda', maxCount: 1 },
  { name: 'parentFayda', maxCount: 1 }
]);

// Derive a short school ID prefix from its name against a configured override.
// The generators themselves live in utils/accountIds.js because the registrar's
// own enrollment form (routes/admin.js) mints the same identifiers.
const { generateStudentId, generateUniqueUsername, splitName } = require('../utils/accountIds');

function bodyStr(v) { return typeof v === 'string' ? v : ''; }

async function upsertSettings(schoolId, data, actorId) {
  const doc = {
    mode: data.mode || 'optional',
    amount: Number(data.amount) || 0,
    currency: data.currency || 'ETB',
    receiptRequired: data.receiptRequired !== undefined ? !!data.receiptRequired : true,
    accountNumber: bodyStr(data.accountNumber),
    mobileBanking: bodyStr(data.mobileBanking),
    telebirr: bodyStr(data.telebirr),
    cbeBirr: bodyStr(data.cbeBirr),
    bankAccount: bodyStr(data.bankAccount),
    merchantAppId: bodyStr(data.merchantAppId),
    merchantShortcode: bodyStr(data.merchantShortcode),
    accountPrefix: bodyStr(data.accountPrefix),
    updatedBy: actorId || '',
    updatedAt: new Date()
  };
  return SchoolPaymentSettings.findOneAndUpdate(
    { schoolId },
    { $set: doc },
    { upsert: true, returnDocument: 'after' }
  );
}

// ---------- Public: payment settings for the registration wizard ----------
router.get('/settings/:schoolId', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.schoolId)) return res.status(400).json({ error: 'Invalid school.' });
    const school = await School.findById(req.params.schoolId).select('name premium isPremium trial');
    if (!school) return res.status(404).json({ error: 'School not found' });
    const settings = await SchoolPaymentSettings.findOne({ schoolId: req.params.schoolId });
    res.json({
      school,
      settings: settings ? {
        mode: settings.mode, amount: settings.amount, currency: settings.currency,
        receiptRequired: settings.receiptRequired, accountNumber: settings.accountNumber,
        mobileBanking: settings.mobileBanking, telebirr: settings.telebirr,
        cbeBirr: settings.cbeBirr, bankAccount: settings.bankAccount
      } : { mode: 'optional', amount: 0, currency: 'ETB', receiptRequired: true }
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Public: registration wizard ----------
// Start (or resume) a registration and save progress from any step.
router.post('/registration', WIZARD_UPLOAD, async (req, res) => {
  try {
    const { schoolId, existingId, step, grade, section, stream, academicYear, studentInfo, parentInfo, password } = req.body || {};
    if (!mongoose.isValidObjectId(schoolId)) return res.status(400).json({ error: 'Invalid school.' });
    const school = await School.findById(schoolId);
    if (!school) return res.status(404).json({ error: 'School not found' });

    const files = req.files || {};
    const photo = files.studentPhoto && files.studentPhoto[0];
    const reportCard = files.reportCard && files.reportCard[0];
    const parentPhoto = files.parentPhoto && files.parentPhoto[0];
    const studentFayda = files.studentFayda && files.studentFayda[0];
    const parentFayda = files.parentFayda && files.parentFayda[0];

    let reg = null;
    if (existingId) {
      reg = await Registration.findById(existingId);
      // The wizard resumes with the token issued when it started; without it
      // anyone could hijack another applicant's in-progress registration.
      if (reg) {
        const token = bodyStr(req.body && req.body.applicantToken);
        if (!reg.applicantToken || token !== reg.applicantToken) {
          return res.status(403).json({ error: 'Invalid or expired registration session. Please restart the registration form.' });
        }
        if (reg.schoolId !== schoolId) {
          return res.status(403).json({ error: 'This registration belongs to a different school.' });
        }
      }
    }
    if (!reg) {
      reg = await Registration.create({
        schoolId,
        status: 'incomplete',
        step: 1,
        applicantToken: crypto.randomBytes(24).toString('hex')
      });
    }
    if (reg.status !== 'incomplete') {
      return res.status(400).json({ error: 'This registration has already been submitted.' });
    }

    // Step 1 - student
    const sInfo = reg.studentInfo || {};
    if (studentInfo) {
      for (const k of ['fullName', 'age', 'email', 'phone', 'faydaId']) {
        if (studentInfo[k] !== undefined) sInfo[k] = studentInfo[k];
      }
      if (photo) sInfo.photoPath = '/uploads/registrations/' + photo.filename;
      if (reportCard) sInfo.previousReportCardPath = '/uploads/registrations/' + reportCard.filename;
      if (studentFayda) sInfo.faydaIdPath = '/uploads/registrations/' + studentFayda.filename;
    }
    if (password) reg.passwordHash = await bcrypt.hash(password, 10);
    if (grade) reg.grade = parseInt(grade);
    if (section) reg.section = section;
    if (stream) reg.stream = stream;
    if (academicYear !== undefined) reg.academicYear = bodyStr(academicYear);

    // Step 2 - parent
    const pInfo = reg.parentInfo || {};
    if (parentInfo) {
      for (const k of ['fullName', 'age', 'phone', 'faydaId', 'email', 'occupation']) {
        if (parentInfo[k] !== undefined) pInfo[k] = parentInfo[k];
      }
      if (parentPhoto) pInfo.photoPath = '/uploads/registrations/' + parentPhoto.filename;
      if (parentFayda) pInfo.faydaIdPath = '/uploads/registrations/' + parentFayda.filename;
    }

    reg.studentInfo = sInfo;
    reg.parentInfo = pInfo;
    // Only advance progress when the client says so — file-only uploads (photo /
    // report card / Fayda) must never reset a wizard that is already past step 1.
    if (step !== undefined) reg.step = parseInt(step) || reg.step;
    await reg.save();
    // The applicant token is returned only to the browser that started the
    // wizard, and is required by every later step.
    res.json({ registration: reg, applicantToken: reg.applicantToken });
  } catch (err) {
    console.error('[registrar.js] registration save', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Public: upload receipt + duplicate detection ----------
// Applicants are not logged in, so this endpoint cannot require auth. It is
// gated on the per-registration applicantToken instead, and it can never mark
// the payment as paid — that is the registrar's call. The client previously
// sent `paid: true` and had its own value written straight to the database,
// which let anyone self-approve a registration and bypass the school's fee.
router.post('/registration/:id/payment', receiptUpload.single('receipt'), async (req, res) => {
  try {
    const reg = await Registration.findById(req.params.id);
    if (!reg) return res.status(404).json({ error: 'Registration not found' });

    const token = bodyStr(req.body && req.body.applicantToken);
    if (!reg.applicantToken || token !== reg.applicantToken) {
      return res.status(403).json({ error: 'Invalid or expired registration session. Please restart the registration form.' });
    }
    if (reg.status === 'approved' || reg.status === 'rejected') {
      return res.status(400).json({ error: 'This registration has already been reviewed.' });
    }
    return await recordPayment(req, res, reg);
  } catch (err) {
    console.error('[registrar.js] receipt upload', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// The registrar never holds the applicant's token, so receipt upload for a
// pending registration is also exposed behind a normal staff session. It shares
// the exact same handler so duplicate detection cannot be bypassed.
router.post('/registrations/:id/receipt', requireAdmin, requireRegistrarEdit, receiptUpload.single('receipt'), async (req, res) => {
  try {
    const reg = await Registration.findById(req.params.id);
    if (!reg) return res.status(404).json({ error: 'Registration not found' });
    if (reg.schoolId !== req.session.school_id) return res.status(403).json({ error: 'Not your school.' });
    return await recordPayment(req, res, reg);
  } catch (err) {
    console.error('[registrar.js] staff receipt upload', err);
    res.status(500).json({ error: 'Server error' });
  }
});

async function recordPayment(req, res, reg) {
  const { method, rawText, reference } = req.body || {};
  const file = req.file;
  if (!reg.payment) reg.payment = {};

  if (method) reg.payment.method = bodyStr(method);
  if (file) {
    reg.payment.receiptPath = '/uploads/receipts/' + file.filename;
    reg.payment.receiptFileName = file.originalname || '';
  }
  if (rawText) {
    reg.payment.receiptRawText = rawText;
    const extracted = extractFromText(rawText);
    reg.payment.receiptExtracted = extracted || {};
    reg.payment.reference = (extracted && extracted.reference) || bodyStr(reference) || '';
  } else if (reference) {
    reg.payment.reference = bodyStr(reference);
  }

  // One receipt = one student only. The same reference must not already be
  // attached to a different registration or a recorded payment.
  const ref = reg.payment.reference;
  if (ref) {
    const dupReg = await Registration.findOne({
      _id: { $ne: reg._id },
      schoolId: reg.schoolId,
      $or: [{ 'payment.reference': ref }, { 'payment.receiptExtracted.reference': ref }]
    });
    // Scoped to the school: an unrelated tenant's payment with a colliding
    // reference must not block a legitimate applicant.
    const dupPay = await Payment.findOne({
      schoolId: reg.schoolId,
      $or: [{ reference: ref }, { providerRef: ref }]
    });
    if (dupReg || dupPay) {
      reg.payment.duplicate = true;
      reg.payment.duplicateOf = dupReg ? String(dupReg._id) : `payment:${String(dupPay._id)}`;
      await reg.save();
      return res.status(409).json({
        error: 'This receipt has already been used for another student or payment. One receipt can only be used once.',
        duplicate: true,
        duplicateOf: reg.payment.duplicateOf
      });
    }
    reg.payment.duplicate = false;
    reg.payment.duplicateOf = '';
  }

  // The amount the school actually asked for comes from its own settings —
  // never from a number parsed out of applicant-supplied receipt text.
  const settings = await SchoolPaymentSettings.findOne({ schoolId: reg.schoolId });
  reg.payment.required = settings ? settings.mode !== 'free' : true;
  if (settings && settings.mode === 'free') {
    reg.payment.amount = 0;
    reg.payment.verified = true;
    reg.payment.paid = true;
    reg.payment.verifiedBy = 'school (free admission)';
    reg.payment.verifiedAt = new Date();
  } else if (settings) {
    reg.payment.amount = settings.amount || 0;
  }

  // A receipt on file means the payment is *submitted*, not paid.
  if (reg.payment.receiptPath && !reg.payment.verified) {
    reg.payment.paid = false;
  }

  await reg.save();
  res.json({
    registration: reg,
    needsText: !!(file && !rawText),
    pendingVerification: !reg.payment.verified
  });
}

// ---------- Public: submit for review ----------
router.post('/registration/:id/submit', async (req, res) => {
  try {
    const reg = await Registration.findById(req.params.id);
    if (!reg) return res.status(404).json({ error: 'Registration not found' });
    const token = bodyStr(req.body && req.body.applicantToken);
    if (!reg.applicantToken || token !== reg.applicantToken) {
      return res.status(403).json({ error: 'Invalid or expired registration session. Please restart the registration form.' });
    }
    if (!reg.studentInfo.fullName || !reg.parentInfo.fullName) {
      return res.status(400).json({ error: 'Complete Step 1 (Student) and Step 2 (Parent) first.' });
    }
    if (!reg.passwordHash) return res.status(400).json({ error: 'Student password is required.' });
    const settings = await SchoolPaymentSettings.findOne({ schoolId: reg.schoolId });
    const mode = settings ? settings.mode : 'optional';
    if (mode === 'required' && !reg.payment.receiptPath) {
      return res.status(400).json({ error: 'This school requires payment. Upload a receipt to continue.' });
    }
    if (mode === 'required' && !reg.payment.reference && (!reg.payment.receiptExtracted || !reg.payment.receiptExtracted.reference)) {
      reg.status = 'incomplete';
      await reg.save();
      return res.status(400).json({ error: 'Receipt could not be verified. Please enter the reference manually.' });
    }
    if (reg.payment.duplicate) {
      return res.status(409).json({ error: 'The uploaded receipt was already used for another student. Please upload a different receipt.' });
    }
    reg.status = 'pending';
    reg.submittedAt = new Date();
    reg.updatedAt = new Date();
    await reg.save();
    const { notifyAdmins } = require('../ws');
    notifyAdmins?.(reg.schoolId, { type: 'registration', message: `New registration request from ${reg.studentInfo.fullName}`, from: 'registrar' });
    res.json({ registration: reg });
  } catch (err) {
    console.error('[registrar.js] submit', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Applicants may read back their own registration (to resume the wizard), but
// only with the token. Registration details include Fayda IDs, photos and a
// receipt, so this must not be a public lookup.
router.get('/registration/:id', async (req, res) => {
  try {
    const reg = await Registration.findById(req.params.id);
    if (!reg) return res.status(404).json({ error: 'Registration not found' });
    const token = bodyStr(req.query.applicantToken);
    if (!reg.applicantToken || token !== reg.applicantToken) {
      return res.status(403).json({ error: 'Not found' });
    }
    res.json({ registration: reg, applicantToken: reg.applicantToken });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Registrar: review queue ----------
// Reads are open to the director for oversight; every decision below is a write
// and is gated by requireRegistrarEdit, so the director is read-only here.
function registrarOnly(req, res, next) {
  if (!isRegistrar(req.session) && !isDirector(req.session)) {
    return res.status(403).json({ error: 'Forbidden. Registrar access required.' });
  }
  next();
}

router.get('/registrations', requireAdmin, registrarOnly, async (req, res) => {
  try {
    const { status } = req.query;
    const filter = { schoolId: req.session.school_id };
    if (status && status !== 'all') filter.status = status;
    const registrations = await Registration.find(filter).sort({ createdAt: -1 }).select(SENSITIVE_EXCLUDE).limit(200);
    res.json({ registrations });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/registrations/:id', requireAdmin, registrarOnly, async (req, res) => {
  try {
    const reg = await Registration.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!reg) return res.status(404).json({ error: 'Not found' });
    res.json({ registration: reg });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Registrar: verify a submitted receipt ----------
// Replaces the old behaviour where the applicant could assert `paid: true`.
router.post('/registrations/:id/verify-payment', requireAdmin, registrarOnly, requireRegistrarEdit, async (req, res) => {
  try {
    const reg = await Registration.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!reg) return res.status(404).json({ error: 'Not found' });
    if (!reg.payment || !reg.payment.receiptPath) {
      return res.status(400).json({ error: 'There is no receipt on file for this registration.' });
    }
    if (reg.payment.duplicate) {
      return res.status(409).json({ error: 'This receipt is already registered to another applicant and cannot be verified.' });
    }
    reg.payment.paid = true;
    reg.payment.verified = true;
    reg.payment.verifiedBy = req.session.full_name || req.session.username || String(req.session.admin_id);
    reg.payment.verifiedAt = new Date();
    if (req.body && req.body.amount !== undefined) {
      reg.payment.amount = Number(req.body.amount) || 0;
    }
    await reg.save();
    await logAudit({
      schoolId: reg.schoolId, actorType: 'admin', actorId: req.session.admin_id,
      action: 'registration_payment_verify', targetType: 'registration', targetId: String(reg._id),
      details: { amount: reg.payment.amount, reference: reg.payment.reference }
    });
    res.json({ registration: reg });
  } catch (err) {
    console.error('[registrar.js] verify-payment', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Registrar: reject ----------
router.post('/registrations/:id/reject', requireAdmin, registrarOnly, requireRegistrarEdit, async (req, res) => {
  try {
    const reg = await Registration.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!reg) return res.status(404).json({ error: 'Not found' });
    reg.status = 'rejected';
    reg.rejectionReason = bodyStr(req.body.reason) || 'Registration rejected by the school.';
    reg.reviewedBy = req.session.full_name || req.session.username || String(req.session.admin_id);
    reg.reviewedAt = new Date();
    await reg.save();
    // Email the students / parents with reason.
    const recipients = [reg.studentInfo.email, reg.parentInfo.email].filter(Boolean);
    for (const to of recipients) {
      await sendEmail({
        to,
        subject: 'Your registration was not approved',
        text: `Dear ${reg.studentInfo.fullName},\n\nWe are sorry to inform you that your registration request was not approved.\n\nReason: ${reg.rejectionReason}\n\nPlease contact the school for further information.\n\n- Your School Family`
      });
    }
    await logAudit({ schoolId: reg.schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'registration_reject', targetType: 'registration', targetId: String(reg._id), details: { reason: reg.rejectionReason } });
    res.json({ registration: reg });
  } catch (err) {
    console.error('[registrar.js] reject', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/registrations/:id/approve', requireAdmin, registrarOnly, requireRegistrarEdit, async (req, res) => {
  try {
    const reg = await Registration.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!reg || reg.status === 'approved') {
      return reg ? res.json({ registration: reg, ok: true }) : res.status(404).json({ error: 'Not found' });
    }
    const schoolId = reg.schoolId;
    const school = await School.findById(schoolId);

    // Auto-create the Student account.
    const studentId = await generateStudentId(schoolId);
    // Shared splitter, so a wizard applicant's name is broken up exactly the way a
    // registrar-entered one is.
    const { firstName, lastName } = splitName(reg.studentInfo.fullName, 'Student');
    const passHash = reg.passwordHash || await bcrypt.hash(process.env.STUDENT_DEFAULT_PASSWORD || 'student123', 10);

    const grade = reg.grade || 9;
    const student = await Student.create({
      schoolId,
      studentId,
      firstName,
      lastName,
      passwordHash: passHash,
      sex: 'M',
      age: reg.studentInfo.age || null,
      grade,
      section: reg.section || 'A',
      stream: grade > 10 ? (reg.stream || 'Natural Science') : null,
      email: reg.studentInfo.email || '',
      phone: reg.studentInfo.phone || '',
      faydaId: reg.studentInfo.faydaId || '',
      profileImage: reg.studentInfo.photoPath || '',
      faydaIdPath: reg.studentInfo.faydaIdPath || '',
      academicYear: reg.academicYear || String(new Date().getFullYear()),
      isVerified: true,
      mustChangePassword: true
    });

    // Auto-create the Parent account + link.
    // Same splitter as above; falls back to the student's name when the guardian's
    // was left blank, matching the wizard's behaviour.
    const { firstName: pFn, lastName: pLn } = splitName(
      reg.parentInfo.fullName || reg.studentInfo.fullName || 'Parent',
      'Parent'
    );
    const parentUsername = await generateUniqueUsername(schoolId, pFn, pLn);
    // Parents set their own password when the school asks for one; otherwise
    // they get a forced reset. Never ship a shared hardcoded default.
    const parentPass = reg.parentPasswordHash ? null : crypto.randomBytes(9).toString('base64url');
    const parent = await Parent.create({
      schoolId,
      username: parentUsername,
      fullName: reg.parentInfo.fullName || `${pFn} ${pLn}`.trim(),
      passwordHash: reg.parentPasswordHash || await bcrypt.hash(parentPass, 10),
      email: reg.parentInfo.email || '',
      phone: reg.parentInfo.phone || '',
      age: reg.parentInfo.age || null,
      faydaId: reg.parentInfo.faydaId || '',
      faydaIdPath: reg.parentInfo.faydaIdPath || '',
      profileImage: reg.parentInfo.photoPath || '',
      occupation: reg.parentInfo.occupation || '',
      studentIds: [student.studentId],
      mustChangePassword: !reg.parentPasswordHash
    });

    // Record the payment only once the registrar has verified the receipt.
    const settings = await SchoolPaymentSettings.findOne({ schoolId });
    if (settings && settings.mode === 'free') {
      reg.payment.paid = true;
      reg.payment.verified = true;
      reg.payment.verifiedBy = 'school (free admission)';
      reg.payment.verifiedAt = new Date();
      await reg.save();
    } else if (settings && settings.mode !== 'free' && reg.payment.receiptPath) {
      if (!reg.payment.verified) {
        return res.status(400).json({
          error: 'Verify the uploaded receipt before approving this registration.',
          needsPaymentVerification: true
        });
      }
      await Payment.create({
        schoolId,
        amount: (reg.payment.amount || settings.amount || 0),
        currency: settings.currency || 'ETB',
        method: reg.payment.method || 'Receipt',
        reference: reg.payment.reference || ((reg.payment.receiptExtracted || {}).reference || ''),
        senderName: reg.parentInfo.fullName || '',
        receivedAt: new Date(),
        status: 'verified',
        receipt: {
          filePath: reg.payment.receiptPath || '',
          fileName: reg.payment.receiptFileName || '',
          rawText: reg.payment.receiptRawText || '',
          extracted: reg.payment.receiptExtracted || {}
        },
        verifiedBy: reg.payment.verifiedBy || (req.session.full_name || 'registrar'),
        notes: 'Automatically created from approved student registration.'
      });
    }

    reg.status = 'approved';
    reg.reviewedBy = req.session.full_name || req.session.username || String(req.session.admin_id);
    reg.reviewedAt = new Date();
    reg.generated = {
      studentId: student.studentId,
      studentUsername: student.studentId,
      parentUsername: parent.username
    };
    await reg.save();

    // Welcome email with credentials + portal link.
    const portalLink = process.env.APP_URL || 'http://localhost:8080';
    const welcomeText = `Dear ${reg.parentInfo.fullName || reg.studentInfo.fullName},\n\nCongratulations! Your registration has been approved.\n\nStudent Account:\n  Username (Student ID): ${student.studentId}\n  Password: the password you set during registration\n\nFamily / Parent Account:\n  Username: ${parent.username}\n  Password: ${parentPass ? parentPass : 'the password you set during registration'}\n\nOpen the school portal to sign in:\n${portalLink}\n\nWelcome to ${school ? school.name : 'our school'}!\n- The Admissions Team`;
    const recipients = [reg.studentInfo.email, reg.parentInfo.email, reg.email].filter(Boolean);
    for (const to of recipients) {
      await sendEmail({
        to,
        subject: 'Your registration has been approved — welcome!',
        text: welcomeText
      });
    }

    await logAudit({ schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'registration_approve', targetType: 'registration', targetId: String(reg._id), details: { studentId: student.studentId, parentUsername: parent.username } });

    const { notifyParents } = require('../ws');
    try { notifyParents?.(schoolId, { type: 'family', message: `Registration approved for ${firstName} ${lastName}` }); } catch  {}

    res.json({ registration: reg, student: { studentId: student.studentId }, parent: { username: parent.username } });
  } catch (err) {
    console.error('[registrar.js] approve', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Registrar workspace overview ----------
// Powers the registrar's own dashboard. Scoped to the registrar (plus the
// director for oversight) and never readable by teachers or academics.
router.get('/overview', requireAdmin, registrarOnly, async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const [pending, incomplete, approved, rejected, students, settings] = await Promise.all([
      Registration.countDocuments({ schoolId, status: 'pending' }),
      Registration.countDocuments({ schoolId, status: 'incomplete' }),
      Registration.countDocuments({ schoolId, status: 'approved' }),
      Registration.countDocuments({ schoolId, status: 'rejected' }),
      Student.countDocuments({ schoolId }),
      SchoolPaymentSettings.findOne({ schoolId }).lean()
    ]);

    // Waiting on the registrar: submitted but the receipt is not verified yet.
    const awaitingPayment = await Registration.countDocuments({
      schoolId,
      status: 'pending',
      'payment.required': true,
      'payment.verified': { $ne: true }
    });

    const recent = await Registration.find({ schoolId })
      .sort({ createdAt: -1 }).limit(8)
      .select('studentInfo.fullName grade section status createdAt payment.verified').lean();

    res.json({
      counts: { pending, incomplete, approved, rejected, awaitingPayment, students },
      paymentMode: settings ? settings.mode : 'optional',
      paymentRequired: settings ? settings.mode !== 'free' : true,
      recent
    });
  } catch (err) {
    console.error('[registrar.js] overview', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- School payment settings ----------
// Reading the settings exposes bank and mobile-billing details, so it is not
// left open to every teacher account. The director may read them for oversight;
// only the registrar edits them.
router.get('/payment-settings', requireAdmin, (req, res, next) => {
  if (!isDirector(req.session) && !isRegistrar(req.session)) {
    return res.status(403).json({ error: 'Only directors and registrars can view payment settings.' });
  }
  next();
}, async (req, res) => {
  try {
    const doc = await SchoolPaymentSettings.findOne({ schoolId: req.session.school_id });
    res.json({ settings: doc || null });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/payment-settings', requireAdmin, requireRegistrarEdit, async (req, res) => {
  try {
    const doc = await upsertSettings(req.session.school_id, req.body, req.session.admin_id);
    await logAudit({ schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'payment_settings_update', targetType: 'school', targetId: String(req.session.school_id) });
    res.json({ settings: doc });
  } catch (err) {
    console.error('[registrar.js] payment-settings', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Multer errors arrive before the route handler runs, so they bypass every
// try/catch above and used to reach the client as an opaque 500. Turning them
// into a 413 with the actual ceiling is what tells someone their scan is too big.
router.use((err, req, res, next) => {
  const uploadError = describeUploadError(err, DOC_MB);
  if (!uploadError) return next(err);
  res.status(413).json({ error: uploadError });
});

module.exports = router;