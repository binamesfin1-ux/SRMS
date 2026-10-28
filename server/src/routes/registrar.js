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
const { fingerprintFile, hamming, PHASH_DISTANCE } = require('../services/receiptDedupe');
const { logAudit } = require('../services/audit');
const { sendEmail, sendWelcomeWithCredentials } = require('../utils/mailer');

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
    const school = await School.findById(req.params.schoolId).select('name trial');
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
    const { schoolId, existingId, step, grade, section, stream, academicYear, studentInfo, parentInfo } = req.body || {};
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
        // reg.schoolId is an ObjectId while schoolId arrives as a JSON string,
        // so this must compare string forms — a strict !== would always fail.
        if (String(reg.schoolId) !== String(schoolId)) {
          return res.status(403).json({ error: 'This application belongs to a different school. Choose the school you started with, or start a new application.', code: 'school_mismatch' });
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
    // ObjectId vs session string — compare as strings (see the wizard PUT).
    if (String(reg.schoolId) !== String(req.session.school_id)) return res.status(403).json({ error: 'Not your school.' });
    return await recordPayment(req, res, reg);
  } catch (err) {
    console.error('[registrar.js] staff receipt upload', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Cross-checks a receipt against every other registration and recorded payment
// in the same school. Returns { duplicateOf, byImage } when either the reference
// text or the image fingerprints (byte hash / perceptual hash) already appear
// somewhere else. School-scoped so another tenant's colliding data cannot block
// a legitimate applicant.
async function findDuplicateReceipt(reg) {
  const ref = reg.payment.reference;
  const { receiptSha256: sha, receiptPhash: phash } = reg.payment;

  if (ref) {
    const dupReg = await Registration.findOne({
      _id: { $ne: reg._id }, schoolId: reg.schoolId,
      $or: [{ 'payment.reference': ref }, { 'payment.receiptExtracted.reference': ref }]
    }).select('_id');
    if (dupReg) return { duplicateOf: String(dupReg._id), byImage: false };

    const dupPay = await Payment.findOne({
      schoolId: reg.schoolId, reference: ref
    }).select('_id');
    if (dupPay) return { duplicateOf: `payment:${String(dupPay._id)}`, byImage: false };
  }

  if (sha) {
    const dupReg = await Registration.findOne({
      _id: { $ne: reg._id }, schoolId: reg.schoolId, 'payment.receiptSha256': sha
    }).select('_id');
    if (dupReg) return { duplicateOf: String(dupReg._id), byImage: true };

    const dupPay = await Payment.findOne({
      schoolId: reg.schoolId, 'receipt.sha256': sha
    }).select('_id');
    if (dupPay) return { duplicateOf: `payment:${String(dupPay._id)}`, byImage: true };
  }

  if (phash) {
    // A perceptual hash cannot be indexed, so compare against this school's
    // receipts by Hamming distance. Schools hold at most a few hundred.
    const candRegs = await Registration.find({
      _id: { $ne: reg._id }, schoolId: reg.schoolId, 'payment.receiptPhash': { $ne: '' }
    }).select('_id payment.receiptPhash').limit(500);
    const nearReg = candRegs.find((r) => hamming(r.payment.receiptPhash, phash) <= PHASH_DISTANCE);
    if (nearReg) return { duplicateOf: String(nearReg._id), byImage: true };

    const candPays = await Payment.find({
      schoolId: reg.schoolId, 'receipt.phash': { $ne: '' }
    }).select('_id receipt.phash').limit(500);
    const nearPay = candPays.find((p) => hamming(p.receipt.phash, phash) <= PHASH_DISTANCE);
    if (nearPay) return { duplicateOf: `payment:${String(nearPay._id)}`, byImage: true };
  }

  return null;
}

async function recordPayment(req, res, reg) {
  const { method, rawText, reference } = req.body || {};
  const file = req.file;
  if (!reg.payment) reg.payment = {};

  if (method) reg.payment.method = bodyStr(method);
  if (file) {
    reg.payment.receiptPath = '/uploads/receipts/' + file.filename;
    reg.payment.receiptFileName = file.originalname || '';
    // Fingerprint the picture itself: the byte hash catches the identical file,
    // the perceptual hash catches a re-encoded screenshot of the same card.
    try {
      const fp = await fingerprintFile(file.path, file.originalname || file.filename);
      reg.payment.receiptSha256 = fp.sha256;
      reg.payment.receiptPhash = fp.phash;
    } catch (err) {
      console.error('[registrar.js] receipt fingerprint', err);
    }
  }
  if (rawText) {
    reg.payment.receiptRawText = rawText;
    const extracted = extractFromText(rawText);
    reg.payment.receiptExtracted = extracted || {};
    reg.payment.reference = (extracted && extracted.reference) || bodyStr(reference) || '';
  } else if (reference) {
    reg.payment.reference = bodyStr(reference);
  }

  // One receipt = one student only. Match on the reference text *and* on the
  // image fingerprints, so a reused card is caught even when its text was not
  // readable or the reference was altered.
  const dup = await findDuplicateReceipt(reg);
  if (dup) {
    reg.payment.duplicate = true;
    reg.payment.duplicateOf = dup.duplicateOf;
    await reg.save();
    return res.status(409).json({
      error: dup.byImage
        ? 'This receipt image has already been used for another student or payment. One receipt can only be used once.'
        : 'This receipt has already been used for another student or payment. One receipt can only be used once.',
      duplicate: true,
      receiptImageDuplicate: dup.byImage,
      duplicateOf: reg.payment.duplicateOf
    });
  }
  reg.payment.duplicate = false;
  reg.payment.duplicateOf = '';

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
    if (!reg.studentInfo.email) return res.status(400).json({ error: 'A student email is required so the school can send the login details after approval.' });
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
    const settings = await SchoolPaymentSettings.findOne({ schoolId });

    // A paid school must have the receipt verified before any account is created
    // or any credentials are emailed — otherwise an approval that is later
    // refused would still have minted accounts and sent mail.
    if (settings && settings.mode !== 'free' && reg.payment && reg.payment.receiptPath && !reg.payment.verified) {
      return res.status(400).json({
        error: 'Verify the uploaded receipt before approving this registration.',
        needsPaymentVerification: true
      });
    }

    // Auto-create the Student account.
    const studentId = await generateStudentId(schoolId);
    const { firstName, lastName } = splitName(reg.studentInfo.fullName, 'Student');
    const hasStudentPassword = Boolean(reg.passwordHash);
    // The wizard no longer creates a password: the system generates a random
    // one and emails it with the username once the registrar approves. A legacy
    // draft that still carries its own hash keeps the password the applicant set.
    const studentPassword = hasStudentPassword ? null : crypto.randomBytes(9).toString('base64url');
    const passHash = reg.passwordHash || await bcrypt.hash(studentPassword, 10);
    const studentMustChange = !hasStudentPassword;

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
      mustChangePassword: studentMustChange
    });

    // Auto-create the Parent account + link.
    // Same splitter as above; falls back to the student's name when the guardian's
    // was left blank, matching the wizard's behaviour.
    const { firstName: pFn, lastName: pLn } = splitName(
      reg.parentInfo.fullName || reg.studentInfo.fullName || 'Parent',
      'Parent'
    );
    const parentUsername = await generateUniqueUsername(schoolId, pFn, pLn);
    const hasParentPassword = Boolean(reg.parentPasswordHash);
    // Parents set their own password when the school asks for one; otherwise they
    // get a generated one and a forced reset. Never ship a shared hardcoded default.
    const parentGenerated = hasParentPassword ? '' : crypto.randomBytes(9).toString('base64url');
    const parent = await Parent.create({
      schoolId,
      username: parentUsername,
      fullName: reg.parentInfo.fullName || `${pFn} ${pLn}`.trim(),
      passwordHash: reg.parentPasswordHash || await bcrypt.hash(parentGenerated, 10),
      email: reg.parentInfo.email || '',
      phone: reg.parentInfo.phone || '',
      age: reg.parentInfo.age || null,
      faydaId: reg.parentInfo.faydaId || '',
      faydaIdPath: reg.parentInfo.faydaIdPath || '',
      profileImage: reg.parentInfo.photoPath || '',
      occupation: reg.parentInfo.occupation || '',
      studentIds: [student.studentId],
      mustChangePassword: !hasParentPassword
    });

    // Welcome emails. Each new account gets its own sign-in details; a guardian
    // who chose their own password is told to use it rather than quoted a hash.
    // Best-effort: a mail failure must never roll back an approved registration.
    const portalAppUrl = process.env.APP_URL || 'http://localhost:8080';
    const schoolLabel = school ? school.name : 'our school';
    // Capture the outcome of each send so the registrar is told plainly whether
    // the login details reached the applicant, and why not when they did not.
    const emailResults = {
      student: { to: reg.studentInfo.email || '', sent: false, error: '' },
      parent: { to: reg.parentInfo.email || '', sent: false, error: '' }
    };
    const noteSend = (slot, result) => {
      slot.sent = !!result.sent;
      slot.error = result.sent ? '' : (result.error || 'Not sent — this server has no email delivery configured');
    };
    if (reg.studentInfo.email) {
      noteSend(emailResults.student, await sendWelcomeWithCredentials({
        to: reg.studentInfo.email,
        fullName: `${firstName} ${lastName}`.trim(),
        username: student.studentId,
        password: hasStudentPassword ? 'the password you set during registration' : studentPassword,
        portal: `Student Portal — ${schoolLabel}`,
        appUrlBase: portalAppUrl
      }));
    } else {
      emailResults.student.error = 'No student email on file';
    }
    if (reg.parentInfo.email) {
      noteSend(emailResults.parent, await sendWelcomeWithCredentials({
        to: reg.parentInfo.email,
        fullName: reg.parentInfo.fullName || `${pFn} ${pLn}`.trim(),
        username: parent.username,
        password: hasParentPassword ? 'the password you set during registration' : parentGenerated,
        portal: `Family (Parent) Portal — ${schoolLabel}`,
        appUrlBase: portalAppUrl
      }));
    } else {
      emailResults.parent.error = 'No parent email on file';
    }

    // Record the payment only once the registrar has verified the receipt.
    if (settings && settings.mode === 'free') {
      reg.payment.paid = true;
      reg.payment.verified = true;
      reg.payment.verifiedBy = 'school (free admission)';
      reg.payment.verifiedAt = new Date();
      await reg.save();
    } else if (settings && settings.mode !== 'free' && reg.payment.receiptPath) {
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
          extracted: reg.payment.receiptExtracted || {},
          sha256: reg.payment.receiptSha256 || '',
          phash: reg.payment.receiptPhash || ''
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
    reg.credentialEmails = {
      student: emailResults.student,
      parent: emailResults.parent,
      sentAt: new Date()
    };
    await reg.save();

    // The audit trail needs to record that an approval happened, not the new
    // account's credentials. Student ids and family usernames are deliberately
    // not persisted in details; the registration target is enough to investigate
    // the event through the authorised admissions record.
    await logAudit({ schoolId, actorType: 'admin', actorId: req.session.admin_id, action: 'registration_approve', targetType: 'registration', targetId: String(reg._id), details: { approved: true } });

    const { notifyParents } = require('../ws');
    try { notifyParents?.(schoolId, { type: 'family', message: `Registration approved for ${firstName} ${lastName}` }); } catch  {}

    res.json({ registration: reg, student: { studentId: student.studentId }, parent: { username: parent.username }, emails: emailResults });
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
// Reading the settings exposes bank and mobile payment details, so it is not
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

// ---------- Director oversight access ----------
// Which pages of this workspace the director may open. The registrar owns the
// choice (they edit it from their Overview page); the director may read it so
// their navigation can be trimmed, but never grant it to themselves. Keys must
// match the nav entries in client/src/components/registrar/RegistrarLayout.jsx.
// 'id-cards' is absent on purpose: the director holds no card permissions on
// the server, so that page can never be opened for them. The dashboard key is
// absent too — the director always keeps the overview page.
const OVERSIGHT_PAGES = [
  'admissions', 'students', 'transfers', 'payment-settings', 'chat', 'family-portal',
  'learning-resources', 'polls', 'absence', 'my-ratings', 'bnexus'
];
// Pages that start off until the registrar turns them on.
const OVERSIGHT_DEFAULTS = { chat: false };

function oversightPages(input) {
  const pages = {};
  for (const key of OVERSIGHT_PAGES) {
    pages[key] = typeof input[key] === 'boolean' ? input[key] : OVERSIGHT_DEFAULTS[key] !== false;
  }
  return pages;
}

router.get('/oversight', requireAdmin, registrarOnly, async (req, res) => {
  try {
    const school = await School.findOne({ _id: req.session.school_id }).lean();
    const stored = (school && school.directorOversight && school.directorOversight.registrar) || {};
    res.json({ pages: oversightPages(stored) });
  } catch (err) {
    console.error('[registrar.js] oversight', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/oversight', requireAdmin, requireRegistrarEdit, async (req, res) => {
  try {
    const pages = oversightPages((req.body && req.body.pages) || {});
    await School.updateOne(
      { _id: req.session.school_id },
      { $set: { 'directorOversight.registrar': pages } }
    );
    await logAudit({ schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'oversight_access_update', targetType: 'school', targetId: String(req.session.school_id), details: { workspace: 'registrar' } });
    res.json({ pages });
  } catch (err) {
    console.error('[registrar.js] oversight', err);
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