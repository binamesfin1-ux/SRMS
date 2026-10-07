const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const mongoose = require('mongoose');
const {
  School, Admin, Student, Parent, Subject, TeacherAssignment, Mark, PassRule,
  Exam, ExamQuestion, ExamSession, ExamAnswer, QuestionBank, StudentWarning, BehaviorEvent,
  Report, Message, Notification, LearningResource, AuditLog,
  StudentVerification, SchoolPaymentSettings, Registration, Payment
} = require('../models');
const { requireAdmin, requirePermission, isDirector, isRegistrar, isAcademic, isHomeroomTeacher, isSubjectTeacher } = require('../middleware/auth');
const { PERMISSIONS } = require('../auth/permissions');
const { generateVerificationToken } = require('../utils/tokens');
const { generateStudentId, generateUniqueUsername, splitName } = require('../utils/accountIds');
const { makeUploader } = require('../utils/upload');
const { extractFromText } = require('../services/receiptExtractor');
const { DOC_MB, describeUploadError } = require('../utils/uploadLimits');
const { logAudit } = require('../services/audit');
const { uploadFields } = require('../utils/learningUpload');
const { syncExamMark, resyncForExam, autoMarkStatus, setManualMark } = require('../services/markScore');
const { loadPreviousMarks, publishMarkChanges } = require('../services/markNotifications');
const { applySchedule, applyScheduleBulk, computeItemAnalytics, MIN_SUBMISSIONS_FOR_ANALYTICS } = require('../services/examSchedule');

function ensureDirectorsOnly(req, res, next) {
  if (!isDirector(req.session)) return res.status(403).json({ error: 'Forbidden' });
  next();
}

// The academic coordinator owns the curriculum: they are the only account that
// maintains the subject catalogue and pass rules. The director can read the
// results but not change the curriculum; teachers and the registrar are excluded.
function academicLeadershipOnly(req, res, next) {
  if (!isAcademic(req.session)) {
    return res.status(403).json({ error: 'Read-only. Only the academic coordinator can change the curriculum.' });
  }
  next();
}

// The registrar owns admissions, so they are the only staff account allowed to
// enroll a student or correct a name/ID/photo after enrollment. The director is
// read-only here.
function admissionsOnly(req, res, next) {
  if (!isRegistrar(req.session)) {
    return res.status(403).json({ error: 'Read-only. Only the registrar can change student enrollment.' });
  }
  next();
}

// Roles a director may hand out from the staff screen. Academics and registrar
// are separate workspaces, so they must be creatable here alongside teachers.
const CREATABLE_STAFF_ROLES = ['admin', 'academics', 'homeroom_teacher', 'subject_teacher', 'registrar', 'cafeteria_manager'];

// Directors oversee but do not enter academic data themselves. They can view
// class lists and marks, but editing/entering marks is done by teachers and the
// academic coordinator.
function marksEditorOnly(req, res, next) {
  if (isDirector(req.session)) {
    return res.status(403).json({ error: 'Directors can view marks but cannot enter or edit them.' });
  }
  if (req.session.role === 'registrar') {
    return res.status(403).json({ error: 'The registrar does not enter or edit marks.' });
  }
  next();
}

// Exam questions are authored by teachers and the academic coordinator;
// directors review/approve but do not author them, and the registrar has no
// business writing exam questions at all.
function questionAuthorOnly(req, res, next) {
  if (isDirector(req.session)) {
    return res.status(403).json({ error: 'Directors cannot create or edit exam questions.' });
  }
  if (req.session.role === 'registrar') {
    return res.status(403).json({ error: 'The registrar does not create or edit exam questions.' });
  }
  next();
}

// Reading academic results (marks, class lists, exam papers, analytics) belongs
// to the academic coordinator and the teachers who teach them. Directors may
// read for oversight; the registrar has no academic duty and is excluded.
function academicDataOnly(req, res, next) {
  if (req.session.role === 'registrar') {
    return res.status(403).json({ error: 'The registrar does not have access to academic records.' });
  }
  next();
}

// Never expose credentials or reset tokens to the client.
const SENSITIVE_EXCLUDE = '-passwordHash -resetToken -resetTokenExpiry';

// Initial login for every newly registered student. It is a uniform default the
// school can pass on by Student ID; students are forced to change it after first
// login and the value is never displayed to admins in the dashboard.
const STUDENT_DEFAULT_PASSWORD = process.env.STUDENT_DEFAULT_PASSWORD || 'student123';

const VALID_STREAMS = ['Social Science', 'Natural Science'];

// An exam's contribution to the final mark changed. Fire-and-forget: the exam
// update must not fail or block because a recompute is slow.
function examContributionsChanged(exam) {
  try {
    Promise.resolve(resyncForExam(exam)).catch(err =>
      console.error('[admin.js] exam mark resync failed', err)
    );
  } catch (err) {
    console.error('[admin.js] exam mark resync could not start', err);
  }
}

function validateStream(grade, stream) {
  if (Number(grade) > 10) {
    if (!stream) return 'A stream (Social Science or Natural Science) is required for grades above 10.';
    if (!VALID_STREAMS.includes(stream)) return 'Stream must be either Social Science or Natural Science.';
  }
  return null;
}

// Nested objects arrive as JSON *text* in a multipart body, so `typeof
// medicalInfo === 'object'` was never true and the health and previous-school
// details the registrar typed were silently dropped on every submission.
// Unparseable text degrades to null rather than failing the form.
function parseJsonField(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// The registrar's form and the wizard send the address and emergency contacts as
// JSON *text* inside a multipart body (the same shape that needed parseJsonField
// for medicalInfo/previousSchool). Normalise them into schema shape, dropping
// empty fields so a blank sub-form does not write a row of empty strings.
function parseAddressField(value) {
  let a = value;
  if (typeof value === 'string') {
    try { a = JSON.parse(value); } catch { return null; }
  }
  if (!a || typeof a !== 'object') return null;
  const out = {};
  for (const k of ['country', 'region', 'city', 'subCity', 'woreda', 'kebele', 'houseNumber', 'street', 'postal']) {
    const v = typeof a[k] === 'string' ? a[k].trim() : '';
    if (v) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

function parseEmergencyContactsField(value) {
  let list = value;
  if (typeof value === 'string') {
    try { list = JSON.parse(value); } catch { return null; }
  }
  if (!Array.isArray(list)) return null;
  const cleaned = list
    .filter((c) => c && typeof c === 'object')
    .map((c) => {
      const name = String(c.name || '').trim();
      if (!name) return null;
      return {
        name,
        relation: String(c.relation || '').trim(),
        phone: String(c.phone || '').trim(),
        altPhone: String(c.altPhone || '').trim(),
        email: String(c.email || '').trim(),
        address: String(c.address || '').trim(),
        isPrimary: !!c.isPrimary
      };
    })
    .filter(Boolean);
  return cleaned.length ? cleaned : null;
}

// ---------- Director workspace visibility ----------
// The director's sidebar can hide either standalone workspace. Purely a
// personal preference; the workspaces themselves keep working, and the
// academics/registrar accounts are unaffected.
router.get('/workspace-visibility', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  try {
    const admin = await Admin.findById(req.session.admin_id).select('workspaceVisibility').lean();
    res.json({
      visibility: {
        academics: admin?.workspaceVisibility?.academics !== false,
        registrar: admin?.workspaceVisibility?.registrar !== false
      }
    });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/workspace-visibility', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  const { academics, registrar } = req.body || {};
  if (typeof academics !== 'boolean' && typeof registrar !== 'boolean') {
    return res.status(400).json({ error: 'Send at least one boolean toggle.' });
  }
  try {
    const admin = await Admin.findById(req.session.admin_id);
    if (!admin) return res.status(404).json({ error: 'Not found' });
    if (typeof academics === 'boolean') admin.set('workspaceVisibility.academics', academics);
    if (typeof registrar === 'boolean') admin.set('workspaceVisibility.registrar', registrar);
    await admin.save();
    res.json({
      visibility: {
        academics: admin.workspaceVisibility?.academics !== false,
        registrar: admin.workspaceVisibility?.registrar !== false
      }
    });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Dashboard ----------
router.get('/dashboard', requireAdmin, async (req, res) => {
  const { school_id } = req.session;
  try {
    const students = await Student.countDocuments({ schoolId: school_id });
    const subjects = await Subject.countDocuments({ schoolId: school_id });
    const marks = await Mark.countDocuments({ schoolId: school_id });
    const exams = await Exam.countDocuments({ schoolId: school_id });

    const yearRows = await Student.distinct('academicYear', { schoolId: school_id, academicYear: { $ne: '' } });
    const academicYear = yearRows.sort().pop() || '';

    // ---------- School analysis (from recorded Marks) ----------
    let analysis = null;
    try {
      const markFilter = { schoolId: school_id };
      if (academicYear) markFilter.academicYear = academicYear;
      const markDocs = await Mark.find(markFilter).populate('subjectId').lean();
      const studentDocs = await Student.find({ schoolId: school_id }).lean();
      const sInfo = {};
      studentDocs.forEach(s => { sInfo[s.studentId] = s; });

      const highestMark = markDocs.length ? Math.max(...markDocs.map(m => m.score)) : null;

      // Per-student overall average (across their recorded marks)
      const agg = {};
      markDocs.forEach(m => {
        if (!agg[m.studentId]) agg[m.studentId] = { studentId: m.studentId, sum: 0, count: 0 };
        agg[m.studentId].sum += m.score;
        agg[m.studentId].count++;
      });
      const scored = Object.values(agg).map(a => {
        const s = sInfo[a.studentId] || {};
        return {
          studentId: a.studentId,
          name: `${s.firstName || ''} ${s.lastName || ''}`.trim() || a.studentId,
          grade: s.grade ?? null,
          section: s.section || '',
          avg: +(a.sum / a.count).toFixed(1)
        };
      });
      const rankByAvg = (arr) => arr.slice().sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name));

      const topSchool = rankByAvg(scored).slice(0, 10);

      // Top 10 per grade
      const gradesMap = {};
      scored.forEach(s => {
        if (s.grade == null) return;
        (gradesMap[s.grade] = gradesMap[s.grade] || []).push(s);
      });
      const topPerGrade = Object.keys(gradesMap)
        .map(Number).sort((a, b) => a - b)
        .map(g => ({ grade: g, students: rankByAvg(gradesMap[g]).slice(0, 10) }));

      // Top 3 per section (grade + section)
      const sectionMap = {};
      scored.forEach(s => {
        const key = `${s.grade}|${s.section || 'A'}`;
        (sectionMap[key] = sectionMap[key] || []).push(s);
      });
      const topPerSection = Object.keys(sectionMap)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map(k => {
          const [grade, section] = k.split('|');
          return { grade: Number(grade), section, students: rankByAvg(sectionMap[k]).slice(0, 3) };
        });

      // Per-subject averages (not split by section)
      const subMap = {};
      markDocs.forEach(m => {
        const sid = String(m.subjectId && m.subjectId._id);
        if (!subMap[sid]) subMap[sid] = { name: m.subjectId ? m.subjectId.name : 'No subject', sum: 0, count: 0 };
        subMap[sid].sum += m.score;
        subMap[sid].count++;
      });
      const subjectAverages = Object.values(subMap)
        .map(s => ({ name: s.name, average: +(s.sum / s.count).toFixed(1) }))
        .sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));

      analysis = { highestMark, topSchool, topPerGrade, topPerSection, subjectAverages, academicYear };
    } catch (e) {
      console.error('[admin.js] analysis', e);
      analysis = null;
    }

    res.json({ students, subjects, marks, exams, academicYear, role: req.session.role, analysis });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Students ----------
router.get('/students', requireAdmin, async (req, res) => {
  const { school_id } = req.session;
  const { search, grade, risk, suspended } = req.query;
  const filter = { schoolId: school_id };
  if (search) {
    filter.$or = [
      { firstName: new RegExp(search, 'i') },
      { lastName: new RegExp(search, 'i') },
      { studentId: new RegExp(search, 'i') }
    ];
  }
  if (grade) filter.grade = parseInt(grade);
  if (risk && risk !== 'all') filter.riskLevel = risk;
  if (suspended === '1') filter.isSuspended = true;
  if (suspended === '0') filter.isSuspended = false;

  try {
    const students = await Student.find(filter).sort({ createdAt: -1 }).select(SENSITIVE_EXCLUDE);
    res.json({ students });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// The registrar's own enrollment form. It asks for everything the public
// registration wizard asks for — guardian details, Fayda scans, photos, the
// previous report card, a password — so a walk-in family can be enrolled without
// sending the applicant home to fill in a web form first. The wizard and this
// route share utils/accountIds.js so both mint student ids and parent usernames
// the same way.
// A single uploader has one size cap for every field it accepts, so this is set to
  // the document ceiling: a Fayda scan or report card has to fit, and the browser
  // enforces the tighter photo cap on the portrait fields before the upload starts.
  const ENROLLMENT_UPLOAD = makeUploader('registrations', ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.pdf'], DOC_MB).upload.fields([
  { name: 'studentPhoto', maxCount: 1 },
  { name: 'reportCard', maxCount: 1 },
  { name: 'parentPhoto', maxCount: 1 },
  { name: 'studentFayda', maxCount: 1 },
  { name: 'parentFayda', maxCount: 1 },
  // Payment receipt, kept on disk here and referenced from the Payment row below.
  { name: 'receipt', maxCount: 1 }
]);

// Ad-hoc record scans attached to a student's profile (birth certificates,
// transfer letters, fee clearance, health notes). Off by default for a student
// sub-form, so describing them requires the caller to pick a type.
const STUDENT_DOC_UPLOAD = makeUploader(
  'students',
  ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx'],
  DOC_MB
).upload.single('file');

// Bulk enrollment CSV. Parsed server-side, row by row, so a bad row does not
// stop the rest of the file from importing.
const STUDENT_IMPORT_UPLOAD = makeUploader('imports', ['.csv', '.txt'], DOC_MB).upload.single('file');

// Tiny CSV reader. Handles quoted values and commas inside quotes, which is all a
// generated sheet exported from Excel/XLSX will throw at us.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else { inQuotes = false; }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

// Collapse a CSV header into one of the aliases the import form documents.
const CSV_HEADER_ALIASES = {
  firstname: 'firstName', first_name: 'firstName', 'given name': 'firstName',
  lastname: 'lastName', last_name: 'lastName', surname: 'lastName', familyname: 'lastName',
  sex: 'sex', gender: 'sex', age: 'age',
  email: 'email', phone: 'phone', mobilenumber: 'phone', mobile: 'phone', phonenumber: 'phone',
  faydaid: 'faydaId', fayda: 'faydaId', faydanumber: 'faydaId',
  guardianname: 'guardianName', guardname: 'guardianName', parentname: 'guardianName', guardian: 'guardianName',
  guardianphone: 'guardianPhone', parentphone: 'guardianPhone', guardianphonenumber: 'guardianPhone',
  guardianemail: 'guardianEmail', parentemail: 'guardianEmail', guardianemailaddress: 'guardianEmail',
  grade: 'grade', class: 'grade', level: 'grade',
  section: 'section',
  stream: 'stream',
  academicyear: 'academicYear', year: 'academicYear', 'academic year': 'academicYear'
};

function mapCsvRowToFields(header, cells) {
  const out = {};
  header.forEach((h, i) => {
    const key = CSV_HEADER_ALIASES[String(h || '').trim().toLowerCase().replace(/\s+/g, ' ')];
    if (key) out[key] = String(cells[i] == null ? '' : cells[i]).trim();
  });
  return out;
}

router.post('/students', requireAdmin, admissionsOnly, ENROLLMENT_UPLOAD, async (req, res) => {
  const { school_id } = req.session;
  const b = req.body || {};
  const files = req.files || {};
  const one = (name) => (files[name] && files[name][0]) || null;
  const {
    firstName, lastName, grade, section, stream, academicYear, email, sex, age,
    phone, faydaId, password, allergies, diet, dietNote, medicalInfo,
    previousSchool, address, emergencyContacts, admissionDate, admittedGrade, admissionNotes,
    guardianName, guardianPhone, guardianAge, guardianEmail,
    guardianOccupation, guardianFaydaId, parentPassword,
    paymentMethod, paymentReference, paymentRawText, paymentAmount
  } = b;

  const medical = parseJsonField(medicalInfo);
  const prevSchool = parseJsonField(previousSchool);
  const homeAddress = parseAddressField(address);
  const contacts = parseEmergencyContactsField(emergencyContacts);
  const admissionDateValue = admissionDate ? new Date(admissionDate) : null;
  try {
    if (!firstName || !lastName || !grade) {
      return res.status(400).json({ error: 'First Name, Last Name, and Grade are required.' });
    }
    const streamErr = validateStream(grade, stream);
    if (streamErr) return res.status(400).json({ error: streamErr });

    // A malformed admission date would persist as an invalid Date and then read
    // back as "never". Reject it before anything is written.
    if (admissionDate && Number.isNaN(admissionDateValue.getTime())) {
      return res.status(400).json({ error: 'Admission date is not a valid date.' });
    }

    // Payment follows the school's own settings, the same rules the public wizard
    // enforces, so a student cannot enter by the front desk more cheaply than by
    // the website. Checked before anything is written: a rejected enrolment must
    // not leave a half-created student and parent behind.
    //
    // Defaults mirror the wizard's own fallback when a school has never saved
    // payment settings (registrar.js): optional, zero, receipt expected.
    const settings = await SchoolPaymentSettings.findOne({ schoolId: school_id });
    const payMode = settings ? settings.mode : 'optional';
    const payCurrency = (settings && settings.currency) || 'ETB';
    const receiptFile = one('receipt');
    const receiptPath = receiptFile ? `/uploads/registrations/${receiptFile.filename}` : '';
    const extracted = paymentRawText ? (extractFromText(paymentRawText) || {}) : {};
    const payReference = String(paymentReference || extracted.reference || '').trim();

    if (payMode === 'required') {
      if (!receiptPath) {
        return res.status(400).json({ error: 'This school requires payment. Upload a receipt to continue.', paymentRequired: true });
      }
      if (!payReference) {
        return res.status(400).json({ error: 'Receipt could not be verified. Please enter the reference manually.', paymentRequired: true });
      }
    }

    // One receipt pays for one student. A reference already on file -- whether on a
    // wizard registration or a recorded payment -- means this receipt is being
    // re-used. Scoped to the school so another tenant's reference cannot block a
    // legitimate enrolment.
    if (payReference) {
      const dupReg = await Registration.findOne({
        schoolId: school_id,
        $or: [{ 'payment.reference': payReference }, { 'payment.receiptExtracted.reference': payReference }]
      });
      const dupPay = await Payment.findOne({
        schoolId: school_id,
        $or: [{ reference: payReference }, { providerRef: payReference }]
      });
      if (dupReg || dupPay) {
        return res.status(409).json({
          error: 'This receipt has already been used for another student or payment. One receipt can only be used once.',
          duplicate: true,
          duplicateOf: dupReg ? String(dupReg._id) : `payment:${String(dupPay._id)}`
        });
      }
    }

    // A blank Student ID means "issue one", which is how the wizard behaves.
    // A typed one is still honoured, so a school that hands out its own ids keeps
    // doing so.
    let studentId = String(b.studentId || '').trim();
    if (!studentId) {
      studentId = await generateStudentId(school_id);
    } else if (await Student.exists({ schoolId: school_id, studentId })) {
      return res.status(400).json({ error: 'Student with this ID already exists.' });
    }

    const studentPhoto = one('studentPhoto');
    const reportCard = one('reportCard');
    const studentFaydaFile = one('studentFayda');

const student = await Student.create({
      schoolId: school_id,
      studentId,
      firstName,
      lastName,
      grade: parseInt(grade),
      section: section || 'A',
      stream: parseInt(grade) > 10 ? (stream || null) : null,
      academicYear: academicYear || String(new Date().getFullYear()),
      email: email || '',
      phone: String(phone || '').trim(),
      sex: sex || 'M',
      age: age ? parseInt(age) : null,
      // A password typed here is the family's own; blank falls back to the
      // school default and still forces a change on first sign-in.
      passwordHash: await bcrypt.hash(String(password || '').trim() || STUDENT_DEFAULT_PASSWORD, 10),
      mustChangePassword: !String(password || '').trim(),
      profileImage: studentPhoto ? `/uploads/registrations/${studentPhoto.filename}` : '',
      // The number as well as the scan; the scan alone is not searchable.
      faydaId: String(faydaId || '').trim(),
      faydaIdPath: studentFaydaFile ? `/uploads/registrations/${studentFaydaFile.filename}` : '',
      allergies: Array.isArray(allergies) ? allergies : String(allergies || '').split(',').map(s => s.trim()).filter(Boolean),
      diet: diet || 'regular',
      dietNote: dietNote || '',
      // Stage 2 record fields: home address, emergency contacts and admission
      // details were being sent by the registrar's form and the wizard but were
      // silently stripped by Mongoose strict mode, so they never reached the DB.
      address: homeAddress || {},
      emergencyContacts: contacts || [],
      admissionDate: admissionDateValue,
      admittedGrade: admittedGrade ? parseInt(admittedGrade) : null,
      admissionNotes: String(admissionNotes || '').trim(),
      // First day in this school. The student is active from the moment the
      // registrar records the enrolment, so the status trail starts here too.
      academicHistory: [{ type: 'enrollment', toGrade: parseInt(grade), reason: 'Enrolled', date: new Date() }],
      statusHistory: [{ status: 'active', reason: 'Enrolled', date: new Date(), changedBy: String(req.session.full_name || req.session.username || req.session.admin_id) }],
      isVerified: true
    });

    // The previous report card is a document on the student record, exactly as
    // the wizard stores it, so the registrar's screen can show it later.
    if (reportCard) {
      student.documents = [{
        filePath: `/uploads/registrations/${reportCard.filename}`,
        fileName: reportCard.originalname,
        type: 'report-card',
        mimeType: reportCard.mimetype || '',
        sizeBytes: reportCard.size || 0,
        uploadedAt: new Date(),
        uploadedBy: String(req.session.admin_id)
      }];
      student.markModified('documents');
      await student.save();
    }
    if (medical) {
      student.medicalInfo = {
        allergies: String(medical.allergies || ''),
        medications: String(medical.medications || ''),
        conditions: String(medical.conditions || ''),
        bloodType: String(medical.bloodType || '')
      };
      student.markModified('medicalInfo');
      await student.save();
    }
    if (prevSchool) {
      const ps = String(prevSchool.name || '').trim();
      if (ps) {
        student.previousSchool = {
          name: ps,
          address: String(prevSchool.address || ''),
          attendedFrom: prevSchool.attendedFrom ? new Date(prevSchool.attendedFrom) : null,
          attendedTo: prevSchool.attendedTo ? new Date(prevSchool.attendedTo) : null,
          leavingReason: String(prevSchool.leavingReason || '')
        };
        student.markModified('previousSchool');
        await student.save();
      }
    }

    // The guardian account. Without one the family portal has nothing to sign
    // into, which is why the wizard always collects these fields.
    let parent = null;
    const guardianFullName = String(guardianName || '').trim();
    if (guardianFullName) {
      const g = splitName(guardianFullName, 'Parent');
      const parentPhoto = one('parentPhoto');
      const parentFaydaFile = one('parentFayda');
      const parentUsername = await generateUniqueUsername(school_id, g.firstName, g.lastName);
      const chosen = String(parentPassword || '').trim();
      parent = await Parent.create({
        schoolId: school_id,
        username: parentUsername,
        fullName: guardianFullName,
        passwordHash: await bcrypt.hash(chosen || crypto.randomBytes(9).toString('base64url'), 10),
        email: guardianEmail || '',
        phone: guardianPhone || '',
        age: guardianAge ? parseInt(guardianAge) : null,
        faydaId: guardianFaydaId || '',
        faydaIdPath: parentFaydaFile ? `/uploads/registrations/${parentFaydaFile.filename}` : '',
        profileImage: parentPhoto ? `/uploads/registrations/${parentPhoto.filename}` : '',
        occupation: guardianOccupation || '',
        studentIds: [student.studentId],
        mustChangePassword: !chosen
      });
    }

    const token = generateVerificationToken();
    await StudentVerification.create({ studentId, token, verified: false, createdAt: new Date() });

    await logAudit({ schoolId: school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'student_create', targetType: 'student', targetId: studentId, details: { guardianCreated: !!parent } });

    // Free admission: nothing to collect. Optional: only when a receipt came in.
    // Required: already guaranteed by the check above.
    //
    // Unlike the wizard there is no separate "verify" step, because there is no
    // remote applicant to wait for -- the registrar physically took the money, so
    // they are the verifier and the row is written as already verified.
    let payment = null;
    if (payMode !== 'free' && receiptPath) {
      payment = await Payment.create({
        schoolId: school_id,
        amount: Number(paymentAmount) || (settings && settings.amount) || 0,
        currency: payCurrency,
        method: paymentMethod || 'Receipt',
        reference: payReference,
        senderName: guardianFullName || `${firstName} ${lastName}`,
        senderPhone: guardianPhone || phone || '',
        receivedAt: new Date(),
        status: 'verified',
        receipt: {
          filePath: receiptPath,
          fileName: receiptFile.originalname || '',
          rawText: paymentRawText || '',
          extracted
        },
        verifiedBy: req.session.full_name || req.session.username || String(req.session.admin_id),
        verifiedAt: new Date(),
        notes: `Recorded by registrar for student ${studentId}.`
      });
      await logAudit({
        schoolId: school_id, actorType: 'admin', actorId: req.session.admin_id,
        action: 'enrolment_payment_record', targetType: 'student', targetId: studentId,
        details: { amount: payment.amount, reference: payReference, mode: payMode }
      });
    }

    res.json({
      student,
      verificationToken: token,
      // Surfaced so the registrar can write it down instead of having to dig the
      // family account out of the staff screen afterwards.
      parent: parent ? { username: parent.username, temporaryPasswordGiven: !!String(parentPassword || '').trim() } : null,
      payment: payment ? { id: String(payment._id), amount: payment.amount, reference: payment.reference } : null,
      paymentMode: payMode
    });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/students/:id', requireAdmin, admissionsOnly, async (req, res) => {
  const { school_id } = req.session;
  try {
    const student = await Student.findOne({ _id: req.params.id, schoolId: school_id });
    if (!student) return res.status(404).json({ error: 'Not found' });

    const oldStudentId = student.studentId;
    const {
      studentId, firstName, lastName, grade, section, stream, academicYear, email, sex, age,
      phone, faydaId, allergies, diet, dietNote, medicalInfo, previousSchool,
      address, emergencyContacts, admissionDate, admittedGrade, admissionNotes
    } = req.body;

    if (grade && validateStream(grade, stream)) {
      return res.status(400).json({ error: validateStream(grade, stream) });
    }

    if (studentId && studentId !== oldStudentId) {
      const conflict = await Student.findOne({ schoolId: school_id, studentId });
      if (conflict) return res.status(400).json({ error: 'Student with this ID already exists.' });
      student.studentId = studentId;
      await cascadeStudentId(school_id, oldStudentId, studentId);
    }
    if (firstName) student.firstName = firstName;
    if (lastName) student.lastName = lastName;
    if (grade) student.grade = parseInt(grade);
    if (section) student.section = section;
    student.stream = grade > 10 ? (stream || null) : null;
    if (academicYear !== undefined) student.academicYear = academicYear;
    if (email !== undefined) student.email = email;
    if (sex) student.sex = sex;
    if (age) student.age = parseInt(age);

    // Stage 2 profile fields. Before these assignments the registrar's edit
    // screen could only ever touch the basics; phone, health, address and
    // contact details were collected on entry and then never editable again.
    if (phone !== undefined) student.phone = String(phone || '');
    if (faydaId !== undefined) student.faydaId = String(faydaId || '').trim();
    if (allergies !== undefined) {
      student.allergies = Array.isArray(allergies)
        ? allergies
        : String(allergies || '').split(',').map(s => s.trim()).filter(Boolean);
    }
    if (diet !== undefined) student.diet = diet || 'regular';
    if (dietNote !== undefined) student.dietNote = String(dietNote || '');
    const medical = parseJsonField(medicalInfo);
    if (medical && typeof medical === 'object') {
      student.medicalInfo = {
        allergies: String(medical.allergies || ''),
        medications: String(medical.medications || ''),
        conditions: String(medical.conditions || ''),
        bloodType: String(medical.bloodType || '')
      };
      student.markModified('medicalInfo');
    }
    const prevSchoolEdit = parseJsonField(previousSchool);
    if (prevSchoolEdit && typeof prevSchoolEdit === 'object') {
      const ps = String(prevSchoolEdit.name || '').trim();
      student.previousSchool = {
        name: ps,
        address: String(prevSchoolEdit.address || ''),
        attendedFrom: prevSchoolEdit.attendedFrom ? new Date(prevSchoolEdit.attendedFrom) : null,
        attendedTo: prevSchoolEdit.attendedTo ? new Date(prevSchoolEdit.attendedTo) : null,
        leavingReason: String(prevSchoolEdit.leavingReason || '')
      };
      student.markModified('previousSchool');
    }
    const homeAddressEdit = parseAddressField(address);
    if (address !== undefined) {
      student.address = homeAddressEdit || {};
      student.markModified('address');
    }
    const contactsEdit = parseEmergencyContactsField(emergencyContacts);
    if (emergencyContacts !== undefined) {
      student.emergencyContacts = contactsEdit || [];
      student.markModified('emergencyContacts');
    }
    if (admissionDate !== undefined) {
      const d = admissionDate ? new Date(admissionDate) : null;
      if (admissionDate && Number.isNaN(d.getTime())) {
        return res.status(400).json({ error: 'Admission date is not a valid date.' });
      }
      student.admissionDate = d;
    }
    if (admittedGrade !== undefined) student.admittedGrade = admittedGrade ? parseInt(admittedGrade) : null;
    if (admissionNotes !== undefined) student.admissionNotes = String(admissionNotes || '');
    await student.save();

    await logAudit({ schoolId: school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'student_update', targetType: 'student', targetId: student.studentId });

    res.json({ student });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

async function cascadeStudentId(schoolId, oldId, newId) {
  const updates = [
    Mark.updateMany({ schoolId, studentId: oldId }, { studentId: newId }),
    ExamSession.updateMany({ schoolId, studentId: oldId }, { studentId: newId }),
    StudentWarning.updateMany({ schoolId, studentId: oldId }, { studentId: newId }),
    BehaviorEvent.updateMany({ schoolId, studentId: oldId }, { studentId: newId }),
    Report.updateMany({ schoolId, targetId: oldId }, { targetId: newId }),
    Notification.updateMany({ schoolId, targetStudent: oldId }, { targetStudent: newId }),
    StudentVerification.updateMany({ studentId: oldId }, { studentId: newId })
  ];
  await Promise.all(updates);
}

router.put('/students/:id/suspend', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  const { school_id } = req.session;
  const { reason } = req.body;
  try {
    const student = await Student.findOne({ _id: req.params.id, schoolId: school_id });
    if (!student) return res.status(404).json({ error: 'Not found' });
    student.isSuspended = true;
    student.suspensionReason = reason || 'Suspended by admin';
    student.status = 'suspended';
    student.isOnline = false;
    student.statusHistory.push({
      status: 'suspended',
      reason: reason || 'Suspended by admin',
      changedBy: String(req.session.full_name || req.session.username || req.session.admin_id)
    });
    await student.save();
    await logAudit({ schoolId: school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'student_suspend', targetType: 'student', targetId: student.studentId });
    res.json({ student });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/students/:id/restore', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  const { school_id } = req.session;
  try {
    const student = await Student.findOne({ _id: req.params.id, schoolId: school_id });
    if (!student) return res.status(404).json({ error: 'Not found' });
    student.isSuspended = false;
    student.suspensionReason = '';
    student.status = 'active';
    student.statusHistory.push({
      status: 'active',
      reason: 'Restored by admin',
      changedBy: String(req.session.full_name || req.session.username || req.session.admin_id)
    });
    await student.save();
    await logAudit({ schoolId: school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'student_restore', targetType: 'student', targetId: student.studentId });
    res.json({ student });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---- Student documents (Stage 2) ----
const STUDENT_DOC_TYPES = ['identity', 'birth-certificate', 'report-card', 'transfer-letter', 'medical', 'fee-clearance', 'other'];

router.post('/students/:id/documents', requireAdmin, requirePermission(PERMISSIONS.STUDENTS_DOCUMENTS), STUDENT_DOC_UPLOAD, async (req, res) => {
  const { school_id } = req.session;
  try {
    const student = await Student.findOne({ _id: req.params.id, schoolId: school_id });
    if (!student) return res.status(404).json({ error: 'Not found' });
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file uploaded.' });
    const type = String(req.body.type || 'other').trim();
    if (!STUDENT_DOC_TYPES.includes(type)) return res.status(400).json({ error: 'Document type is not recognised.' });
    const document = {
      filePath: `/uploads/students/${file.filename}`,
      fileName: file.originalname || '',
      type,
      description: String(req.body.description || '').trim(),
      mimeType: file.mimetype || '',
      sizeBytes: file.size || 0,
      uploadedAt: new Date(),
      uploadedBy: String(req.session.full_name || req.session.username || req.session.admin_id)
    };
    student.documents.push(document);
    await student.save();
    // The pushed entry above is the cast subdocument with its own _id; returning
    // the caller's plain `document` object would hand back a record without one,
    // so the client could never point a delete at it.
    const saved = student.documents[student.documents.length - 1];
    await logAudit({ schoolId: school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'student_document_upload', targetType: 'student', targetId: student.studentId, details: { name: document.fileName, type: document.type } });
    res.status(201).json({ document: saved });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/students/:id/documents/:docId', requireAdmin, requirePermission(PERMISSIONS.STUDENTS_DOCUMENTS), async (req, res) => {
  const { school_id } = req.session;
  try {
    const student = await Student.findOne({ _id: req.params.id, schoolId: school_id });
    if (!student) return res.status(404).json({ error: 'Not found' });
    const doc = student.documents.find((d) => String(d._id) === String(req.params.docId));
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    student.documents = student.documents.filter((d) => String(d._id) !== String(req.params.docId));
    await student.save();
    if (doc.filePath && !doc.filePath.includes('registrations/')) {
      try {
        const fs = require('fs');
        const filePath = require('path').resolve(__dirname, '..', '..', doc.filePath);
        fs.unlinkSync(filePath);
      } catch { /* the scan may already be gone or live under registrations/ */ }
    }
    await logAudit({ schoolId: school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'student_document_delete', targetType: 'student', targetId: student.studentId, details: { name: doc.fileName } });
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---- Student audit timeline (Stage 2) ----
// One read over the student's own record, in the order consent/care staff mean
// when they ask "what happened to this student?". The big work of finding the
// school is a single indexed lookup; the sub-arrays are part of the same doc.
router.get('/students/:id/timeline', requireAdmin, requirePermission(PERMISSIONS.STUDENTS_VIEW), async (req, res) => {
  const { school_id } = req.session;
  try {
    const student = await Student.findOne({ _id: req.params.id, schoolId: school_id }).lean();
    if (!student) return res.status(404).json({ error: 'Not found' });
    const entries = [];
    const push = (date, kind, title, details, by) => {
      if (!date) return;
      entries.push({ date: new Date(date).toISOString(), kind, title, details: details || '', by: by || '' });
    };
    push(student.createdAt || student.lastUpdated, 'created', 'Student record created');
    student.academicHistory.forEach((h) => push(h.date, 'academic', h.type, h.reason || h.notes || '', h.changedBy));
    student.statusHistory.forEach((h) => push(h.date, 'status', h.status, h.reason || '', h.changedBy));
    student.documents.forEach((d) => push(d.uploadedAt, 'document', `Document uploaded: ${d.fileName}`, d.description || '', d.uploadedBy));
push(student.admissionDate, 'academic', 'Admission recorded', student.admissionNotes || '', '');
        if (student.address && Object.keys(student.address).length) {
          push(student.createdAt || student.lastUpdated, 'profile', 'Profile updated', 'Home address on record', '');
        }
    entries.sort((a, b) => new Date(a.date) - new Date(b.date));
    res.json({ timeline: entries });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---- Bulk CSV import (Stage 2) ----
// The registrar drops a spreadsheet; each row becomes one student. A row failing
// validation is reported back and does not abort the file. Duplicate rows (same
// first+last+phone or Fayda) are skipped, not overwritten.
router.post('/students/import', requireAdmin, requirePermission(PERMISSIONS.STUDENTS_IMPORT), STUDENT_IMPORT_UPLOAD, async (req, res) => {
  const { school_id } = req.session;
  const school = await School.findById(school_id).lean();
  if (!school) return res.status(400).json({ error: 'School not found' });
  try {
    if (!req.file) return res.status(400).json({ error: 'No CSV file uploaded.' });
    const text = require('fs').readFileSync(req.file.path, 'utf8');
    const rows = parseCsv(text);
    if (rows.length < 2) return res.status(400).json({ error: 'The file has a header but no data rows.' });
    const header = rows[0].map((h) => String(h || '').trim());
    const defaultGrade = parseInt(req.body.grade);
    const defaultSection = String(req.body.section || 'A').trim();
    const defaultStream = String(req.body.stream || '');
    const defaultYear = String(req.body.academicYear || '');
    const results = { imported: 0, failed: 0, errors: [] };
    for (let r = 1; r < rows.length; r += 1) {
      const row = rows[r];
      if (!row.some((c) => String(c).trim() !== '')) continue;
      const f = mapCsvRowToFields(header, row);
      const rowNo = r + 1;
      try {
        const firstName = String(f.firstName || '').trim();
        const lastName = String(f.lastName || '').trim();
        if (!firstName || !lastName) throw new Error('Missing first or last name.');
        const grade = f.grade ? parseInt(f.grade, 10) : defaultGrade;
        if (!Number.isInteger(grade) || grade < 1 || grade > 12) throw new Error(`Grade must be 1-12 (got "${f.grade || defaultGrade}").`);
        const stream = grade > 10 ? (f.stream || defaultStream || null) : null;
        if (grade > 10 && !stream) throw new Error('A stream is required for grades above 10.');
        const phone = String(f.phone || '').trim();
        const guardianPhone = String(f.guardianPhone || '').trim();
        const faydaId = String(f.faydaId || '').trim();
        const dupQuery = { schoolId: school_id, firstName, lastName };
        if (phone) dupQuery.phone = phone;
        if (guardianPhone) dupQuery.guardianPhone = guardianPhone;
        if (faydaId) dupQuery.faydaId = faydaId;
        const hasIdentifier = Boolean(phone || guardianPhone || faydaId);
        const dup = hasIdentifier ? await Student.findOne(dupQuery) : null;
        if (dup) {
          results.failed += 1;
          results.errors.push({ row: rowNo, message: 'Duplicate: a student with this name and contact already exists.' });
          continue;
        }
        const academicYear = String(f.academicYear || defaultYear || '');
        const studentId = await generateStudentId(school_id);
        await Student.create({
          schoolId: school_id,
          studentId,
          firstName,
          lastName,
          grade,
          section: String(f.section || defaultSection || 'A').trim(),
          stream,
          academicYear: academicYear || String(new Date().getFullYear()),
          email: String(f.email || '').trim(),
          sex: String(f.sex || 'M').trim(),
          age: f.age ? parseInt(f.age, 10) : null,
          passwordHash: await bcrypt.hash(STUDENT_DEFAULT_PASSWORD, 10),
          mustChangePassword: true,
          faydaId: String(f.faydaId || '').trim(),
          guardianName: String(f.guardianName || '').trim(),
          guardianPhone,
          guardianEmail: String(f.guardianEmail || '').trim(),
          academicHistory: [{ type: 'enrollment', toGrade: grade, reason: 'Bulk import', date: new Date() }],
          statusHistory: [{ status: 'active', reason: 'Imported from CSV', date: new Date(), changedBy: String(req.session.full_name || req.session.username || req.session.admin_id) }],
          isVerified: true
        });
        results.imported += 1;
      } catch (err) {
        results.failed += 1;
        results.errors.push({ row: rowNo, message: err.message || 'Could not import this row.' });
      }
    }
    await logAudit({ schoolId: school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'student_bulk_import', targetType: 'student', details: { imported: results.imported, failed: results.failed } });
    res.json(results);
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/students/:id/marks', requireAdmin, academicDataOnly, async (req, res) => {
  const { school_id } = req.session;
  try {
const student = await Student.findOne({ _id: req.params.id, schoolId: school_id });
    if (!student) return res.status(404).json({ error: 'Not found' });
    const academicYearParam = req.query.academicYear || student.academicYear || new Date().getFullYear().toString();
    const subjects = await Subject.find({ schoolId: school_id, gradeLevel: student.grade, $or: [{ stream: null }, { stream: student.stream || '' }] });
    const marks = await Mark.find({ schoolId: school_id, studentId: student.studentId });
    // This view spans both semesters, so report auto status per semester.
    const autoBySemester = {};
    await Promise.all([1, 2].map(async (sem) => {
      autoBySemester[sem] = await autoMarkStatus({
        schoolId: school_id,
        grade: student.grade,
        semester: sem,
        academicYear: academicYearParam,
        subjectIds: subjects.map(s => s._id)
      }).catch(() => []);
    }));
    res.json({ student, subjects, marks, autoBySemester });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/students/:id/marks', requireAdmin, marksEditorOnly, async (req, res) => {
  const { school_id } = req.session;
  const { subjectId, semester, academicYear, score } = req.body;
  try {
    const student = await Student.findOne({ _id: req.params.id, schoolId: school_id });
    if (!student) return res.status(404).json({ error: 'Not found' });
    // Homeroom / subject teachers may only edit students within their scope.
    if (isHomeroomTeacher(req.session)) {
      const assigned = await TeacherAssignment.findOne({ adminId: req.session.admin_id, assignmentType: 'homeroom', gradeLevel: student.grade, section: student.section });
      const ownClass = req.session.homeroom_grade === student.grade && req.session.homeroom_section === student.section;
      if (!assigned && !ownClass) return res.status(403).json({ error: 'You can only enter marks for your assigned class.' });
    }
    const entries = [{
      studentId: student.studentId,
      subjectId,
      semester: semester || 1,
      academicYear: academicYear || ''
    }];
    const previous = await loadPreviousMarks({ schoolId: school_id, entries });

    await setManualMark({
      schoolId: school_id,
      studentId: student.studentId,
      subjectId,
      semester,
      academicYear: academicYear || '',
      score
    });

    // The subject teacher and this class's homeroom teacher are told what moved.
    await publishMarkChanges({ schoolId: school_id, actor: req.session, entries, previous });
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Class List ----------
// Compute a student's overall evaluation average across their subjects, in the
// same way the student-facing report card does (EES-only for grade >= 11 when
// EES subjects exist, otherwise all evaluated subjects).
async function classListAvg(schoolId, student) {
  const subjectFilter = { schoolId, gradeLevel: student.grade };
  if (student.grade > 10 && student.stream) subjectFilter.stream = student.stream;
  const subjects = await Subject.find(subjectFilter);
  const marks = await Mark.find({ schoolId, studentId: student.studentId });

  const evaluatedList = subjects.map(subj => {
    const s1 = marks.find(m => String(m.subjectId) === String(subj._id) && m.semester === 1);
    const s2 = marks.find(m => String(m.subjectId) === String(subj._id) && m.semester === 2);
    const v1 = s1 ? s1.score : null;
    const v2 = s2 ? s2.score : null;
    let evaluated = null;
    if (v1 !== null && v2 !== null) evaluated = (v1 + v2) / 2;
    else if (v1 !== null) evaluated = v1;
    else if (v2 !== null) evaluated = v2;
    return { subject: subj, evaluated };
  });

  const recorded = evaluatedList.filter(r => r.evaluated !== null);
  const allRecorded = evaluatedList.length === recorded.length && evaluatedList.length > 0;

  let overallAvg = null;
  if (allRecorded) overallAvg = recorded.reduce((a, r) => a + r.evaluated, 0) / recorded.length;

  const ees = evaluatedList.filter(r => r.subject.isEes);
  let eesAvg = null;
  const allEES = ees.length > 0 && ees.every(r => r.evaluated !== null);
  if (allEES) eesAvg = ees.reduce((a, r) => a + r.evaluated, 0) / ees.length;

  const avg = (student.grade >= 11 && ees.length > 0) ? eesAvg : overallAvg;
  return avg === null ? null : Math.round(avg * 100) / 100;
}

router.get('/class-list', requireAdmin, academicDataOnly, async (req, res) => {
  const { school_id } = req.session;
  const { search, grade, section, sex, stream, year, suspended } = req.query;
  const filter = { schoolId: school_id };
  if (isHomeroomTeacher(req.session)) {
    filter.grade = req.session.homeroom_grade;
    filter.section = req.session.homeroom_section;
  }
  if (grade) filter.grade = parseInt(grade);
  if (section) filter.section = section;
  if (sex) filter.sex = sex;
  if (stream) filter.stream = stream;
  if (year) filter.academicYear = year;
  if (suspended === '1') filter.isSuspended = true;
  if (search) filter.$or = [{ firstName: new RegExp(search, 'i') }, { lastName: new RegExp(search, 'i') }, { studentId: new RegExp(search, 'i') }];
  try {
    const students = await Student.find(filter).sort({ grade: 1, section: 1 }).select(SENSITIVE_EXCLUDE);

    // Existing distinct sections for the section dropdown.
    const sections = await Student.distinct('section', { schoolId: school_id, grade: grade ? parseInt(grade) : { $ne: null } });

    // Compute per-student average then rank within each grade+section group.
    const withAvg = [];
    for (const s of students) {
      const avg = await classListAvg(school_id, s);
      withAvg.push({ student: s, avg });
    }

    const groupKey = (s) => `${s.grade}|${s.section}`;
    const groups = {};
    withAvg.forEach(w => {
      const k = groupKey(w.student);
      (groups[k] = groups[k] || []).push(w);
    });
    Object.values(groups).forEach(g => {
      const ranked = g.filter(x => x.avg !== null).sort((a, b) => b.avg - a.avg);
      ranked.forEach((x, i) => { x.rank = i + 1; });
      g.forEach(x => { if (x.rank === undefined) x.rank = null; });
    });

    res.json({ students: withAvg.map(w => w.student), metrics: Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, g.map(x => ({ studentId: x.student.studentId, avg: x.avg, rank: x.rank }))])), sections });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Marks Entry ----------
// Sheet endpoint: returns the class roster + subjects for a spreadsheet grid.
// Homeroom teachers can only view their own class(es); directors see all.
async function loadSubjectAssignments(session) {
  const assigns = await TeacherAssignment.find({ schoolId: session.school_id, adminId: session.admin_id, assignmentType: 'subject' }).select('subjectId');
  return assigns.map(a => String(a.subjectId)).filter(Boolean);
}

async function loadHomeroomClasses(session) {
  const assigns = await TeacherAssignment.find({ schoolId: session.school_id, adminId: session.admin_id, assignmentType: 'homeroom' }).select('gradeLevel section');
  const classes = new Set();
  if (session.homeroom_grade && session.homeroom_section) {
    classes.add(`${session.homeroom_grade}|${session.homeroom_section}`);
  }
  assigns.forEach(a => classes.add(`${a.gradeLevel}|${a.section}`));
  return [...classes].map(c => { const [g, s] = c.split('|'); return { grade: parseInt(g), section: s }; });
}

router.get('/marks-entry/sheet', requireAdmin, academicDataOnly, async (req, res) => {
  const { school_id } = req.session;
  const { grade, section, stream, semester, academicYear } = req.query;
  try {
    let gradeFilter = grade ? parseInt(grade) : null;
    let sectionFilter = section || null;
    const streamFilter = stream || null;

    const isHroom = isHomeroomTeacher(req.session);
    const isSubj = isSubjectTeacher(req.session);
    const subjectIds = isSubj ? await loadSubjectAssignments(req.session) : [];

    // Homeroom teachers (homeroom primary role): constrain to assigned class(es).
    if (isHroom) {
      const allowedPairs = await loadHomeroomClasses(req.session);
      if (allowedPairs.length === 0) return res.json({ students: [], subjects: [], allowedClasses: [] });
      if (allowedPairs.length > 1) {
        if (!gradeFilter || !sectionFilter) {
          return res.json({ students: [], subjects: [], allowedClasses: allowedPairs, requireSelection: true });
        }
        const match = allowedPairs.some(a => a.grade === gradeFilter && a.section === sectionFilter);
        if (!match) return res.status(403).json({ error: 'You can only enter marks for your assigned class.' });
      } else {
        gradeFilter = allowedPairs[0].grade;
        sectionFilter = allowedPairs[0].section;
      }
    }

    const studentFilter = { schoolId: school_id };
    if (gradeFilter) studentFilter.grade = gradeFilter;
    if (sectionFilter) studentFilter.section = sectionFilter;
    if (streamFilter) studentFilter.stream = streamFilter;

    const students = await Student.find(studentFilter).sort({ studentId: 1 }).select(SENSITIVE_EXCLUDE);
    const subjectFilter = { schoolId: school_id };
    if (gradeFilter) subjectFilter.gradeLevel = gradeFilter;
    // Subject teachers only see/enter their assigned subjects, but a homeroom
    // teacher with subject assignments sees all subjects within their class.
    if (isSubj && !isHroom) subjectFilter._id = { $in: subjectIds.length ? subjectIds : ['000000000000000000000000'] };
    const subjects = await Subject.find(subjectFilter).sort({ name: 1 });

    // Existing marks for prefill, plus their provenance so the grid can show
    // which cells were calculated from exams rather than typed by a teacher.
    const marks = await Mark.find({
      schoolId: school_id,
      studentId: { $in: students.map(s => s.studentId) },
      subjectId: { $in: subjects.map(s => s._id) },
      semester: semester ? parseInt(semester) : 1,
      academicYear: academicYear || ''
    });
    const marksMap = {};
    marks.forEach(m => {
      marksMap[`${m.studentId}|${m.subjectId}`] = {
        score: m.score,
        manualScore: m.manualScore,
        examScore: m.examScore,
        scoreSource: m.scoreSource || 'none',
        examContributors: m.examContributors || []
      };
    });

    // Which subjects for this class auto-calculate their marks from exams.
    let autoStatus = [];
    if (gradeFilter) {
      try {
autoStatus = await autoMarkStatus({
          schoolId: school_id,
          grade: gradeFilter,
          semester: semester ? parseInt(semester) : 1,
          academicYear: academicYear || '',
          subjectIds: subjects.map(s => s._id)
        });
      } catch (e) {
        console.error('[admin.js] auto mark status', e);
      }
    }

    res.json({
      students,
      subjects,
      marks: marksMap,
      autoStatus,
      allowedClasses: gradeFilter && sectionFilter ? [{ grade: gradeFilter, section: sectionFilter }] : []
    });
  } catch (err) {
    console.error('[admin.js] sheet error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Batch save for the spreadsheet grid: rows = [{studentId, marks:{subjectId:score}}]
router.post('/marks-entry/batch', requireAdmin, marksEditorOnly, async (req, res) => {
  const { school_id } = req.session;
  const { grade, section, semester, academicYear, rows } = req.body;
  try {
    if (!rows || rows.length === 0) return res.status(400).json({ error: 'No rows to save.' });
    const academicYearFinal = academicYear || '';

    const isHroom = isHomeroomTeacher(req.session);
    const isSubj = isSubjectTeacher(req.session);

    // Homeroom teacher constraint: must be entering in their assigned class.
    let homeroomAllowed = false;
    if (isHroom) {
      const allowed = await loadHomeroomClasses(req.session);
      if (allowed.some(a => a.grade === grade && a.section === section)) homeroomAllowed = true;
      else return res.status(403).json({ error: 'You can only enter marks for your assigned class.' });
    }

    // Subject teacher / dual-role: may only enter marks for their assigned subjects.
    // Homeroom teachers entering their own class may enter ALL subjects.
    let subjectIds = null;
    if (isSubj) subjectIds = await loadSubjectAssignments(req.session);

    let saved = 0;
    const ops = [];
    const entries = [];
    for (const row of rows || []) {
      if (!row.studentId || !row.marks) continue;
      const student = await Student.findOne({ schoolId: school_id, studentId: row.studentId, grade, section });
      if (!student) continue;
      for (const [subjectId, rawScore] of Object.entries(row.marks)) {
        if (rawScore === '' || rawScore === null || rawScore === undefined) continue;
        // Subject teachers may only save their own subjects unless this is their
        // homeroom class (all subjects allowed).
        if (isSubj && !homeroomAllowed && subjectIds && !subjectIds.includes(String(subjectId))) continue;
        const score = Math.min(100, Math.max(0, parseFloat(rawScore)));
        if (isNaN(score)) continue;
        ops.push({
          updateOne: {
            filter: { schoolId: school_id, studentId: row.studentId, subjectId, semester: parseInt(semester), academicYear: academicYearFinal },
            // manualScore is what the teacher typed; score is derived from it by
            // resolveScore so the exam fallback is preserved underneath.
            update: {
              $set: {
                manualScore: score, score, scoreSource: 'manual',
                schoolId: school_id, studentId: row.studentId, subjectId,
                semester: parseInt(semester), academicYear: academicYearFinal
              }
            },
            upsert: true
          }
        });
        saved++;
        entries.push({
          studentId: row.studentId,
          subjectId,
          semester: parseInt(semester),
          academicYear: academicYearFinal
        });
      }
    }
    if (ops.length > 0) {
      const previous = await loadPreviousMarks({ schoolId: school_id, entries });
      await Mark.bulkWrite(ops);
      // One notification per responsible teacher summarising the whole grid save.
      await publishMarkChanges({ schoolId: school_id, actor: req.session, entries, previous });
    }
    res.json({ saved });
  } catch (err) {
    console.error('[admin.js] batch marks error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/marks-entry', requireAdmin, marksEditorOnly, async (req, res) => {
  const { school_id } = req.session;
  const { grade, section, subjectId, semester, academicYear, rows } = req.body;
  try {
    if (!subjectId) return res.status(400).json({ error: 'Subject required.' });
    const isHroom = isHomeroomTeacher(req.session);
    const isSubj = isSubjectTeacher(req.session);

    // Subject teachers (non-homeroom role) may only enter marks for their own subjects.
    if (isSubj && !isHroom) {
      const subjectIds = await loadSubjectAssignments(req.session);
      if (!subjectIds.includes(String(subjectId))) {
        return res.status(403).json({ error: 'You can only enter marks for subjects assigned to you.' });
      }
    }
    // Homeroom teachers can only enter their own class.
    const homeroomClasses = isHroom ? await loadHomeroomClasses(req.session) : null;
    if (isHroom && !homeroomClasses.some(a => a.grade === grade && a.section === section)) {
      return res.status(403).json({ error: 'You can only enter marks for your assigned class.' });
    }

    // Validate every row before touching the database, so the before/after snapshot
    // used for notifications reflects the state before this save.
    const writes = [];
    for (const row of rows || []) {
      if (!row.studentId || row.score === undefined || row.score === null || row.score === '') continue;
      if (isHroom) {
        const student = await Student.findOne({ schoolId: school_id, studentId: row.studentId });
        if (!student || !homeroomClasses.some(a => a.grade === student.grade && a.section === student.section)) continue;
      }
      writes.push({ studentId: row.studentId, score: Math.min(100, Math.max(0, parseFloat(row.score))) });
    }

    const entries = writes.map(w => ({
      studentId: w.studentId,
      subjectId,
      semester: parseInt(semester),
      academicYear: academicYear || ''
    }));
    const previous = await loadPreviousMarks({ schoolId: school_id, entries });

    for (const w of writes) {
      await Mark.findOneAndUpdate(
        { schoolId: school_id, studentId: w.studentId, subjectId, semester: parseInt(semester), academicYear: academicYear || '' },
        { $set: { manualScore: w.score, score: w.score, scoreSource: 'manual' } },
        { upsert: true, returnDocument: 'after' }
      );
    }

    await publishMarkChanges({ schoolId: school_id, actor: req.session, entries, previous });
    res.json({ saved: writes.length });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Subjects ----------
router.get('/subjects', requireAdmin, async (req, res) => {
  const subjects = await Subject.find({ schoolId: req.session.school_id });
  res.json({ subjects });
});

// Manual recalculation for one student's subject. Useful after exams are
// released or corrected without a fresh submission.
router.post('/marks/recalculate', requireAdmin, academicDataOnly, async (req, res) => {
  const { school_id } = req.session;
  const { studentId, subjectId, semester, academicYear } = req.body;
  try {
    if (!studentId || !subjectId) return res.status(400).json({ error: 'studentId and subjectId are required.' });
    const mark = await syncExamMark({
      schoolId: school_id,
      studentId,
      subjectId,
      semester: semester || 1,
      academicYear: academicYear || ''
    });
    res.json({
      score: mark ? mark.score : null,
      scoreSource: mark ? mark.scoreSource : 'none',
      examScore: mark ? mark.examScore : null,
      manualScore: mark ? mark.manualScore : null,
      contributors: mark ? (mark.examContributors || []) : []
    });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/subjects', requireAdmin, academicLeadershipOnly, async (req, res) => {
  const { name, gradeLevel, stream, isEes } = req.body;
  try {
    const dup = await Subject.findOne({ schoolId: req.session.school_id, name, gradeLevel, stream: stream || null });
    if (dup) return res.status(400).json({ error: 'Subject already exists for this grade/stream.' });
    const subject = await Subject.create({ schoolId: req.session.school_id, name, gradeLevel, stream: stream || null, isEes: !!isEes });
    res.json({ subject });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/subjects/:id', requireAdmin, academicLeadershipOnly, async (req, res) => {
  const { name, isEes } = req.body;
  const subject = await Subject.findOneAndUpdate({ _id: req.params.id, schoolId: req.session.school_id }, { name, isEes }, { returnDocument: 'after' });
  res.json({ subject });
});

router.delete('/subjects/:id', requireAdmin, academicLeadershipOnly, async (req, res) => {
  await Subject.deleteOne({ _id: req.params.id, schoolId: req.session.school_id });
  res.json({ ok: true });
});

// ---------- Teachers ----------
router.get('/teachers', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  try {
    const admins = await Admin.find({ schoolId: req.session.school_id }).select(SENSITIVE_EXCLUDE);
    const assignments = await TeacherAssignment.find({ schoolId: req.session.school_id });
    res.json({ teachers: admins, assignments });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/teachers', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  const { username, fullName, password, role, homeroomGrade, homeroomSection, assignments } = req.body;
  try {
    const dup = await Admin.findOne({ schoolId: req.session.school_id, username });
    if (dup) return res.status(400).json({ error: 'Username already exists in this school.' });
    if (!CREATABLE_STAFF_ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role.' });
    const admin = await Admin.create({
      schoolId: req.session.school_id,
      username,
      fullName,
      passwordHash: await bcrypt.hash(password, 10),
      role,
      homeroomGrade: role === 'homeroom_teacher' ? (homeroomGrade || null) : null,
      homeroomSection: role === 'homeroom_teacher' ? (homeroomSection || null) : null
    });

    for (const a of assignments || []) {
      if (a.assignmentType === 'subject' && a.subjectId) {
        await TeacherAssignment.create({ adminId: admin._id, schoolId: req.session.school_id, assignmentType: 'subject', subjectId: a.subjectId });
      } else if (a.assignmentType === 'homeroom') {
        await TeacherAssignment.create({ adminId: admin._id, schoolId: req.session.school_id, assignmentType: 'homeroom', gradeLevel: a.gradeLevel, section: a.section });
      }
    }

    await logAudit({ schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'teacher_create', targetType: 'admin', targetId: String(admin._id) });
    res.json({ teacher: admin });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/teachers/:id', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  const { fullName, password, role, homeroomGrade, homeroomSection, assignments } = req.body;
  try {
    const admin = await Admin.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!admin) return res.status(404).json({ error: 'Not found' });
    if (fullName) admin.fullName = fullName;
    if (password && password.length >= 6) admin.passwordHash = await bcrypt.hash(password, 10);
    if (role) {
      if (!CREATABLE_STAFF_ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role.' });
      admin.role = role;
      // Academics and the registrar are not class teachers. Leaving a stale
      // homeroom behind would let them show up in another teacher's class list.
      if (role !== 'homeroom_teacher' && !assignments?.some(a => a.assignmentType === 'homeroom')) {
        admin.homeroomGrade = null;
        admin.homeroomSection = null;
      }
    }
    await admin.save();

    if (assignments) {
      const homeroomAssign = assignments.find(a => a.assignmentType === 'homeroom');
      if (homeroomAssign) {
        admin.homeroomGrade = homeroomAssign.gradeLevel || null;
        admin.homeroomSection = homeroomAssign.section || null;
        await admin.save();
      } else if (role === 'homeroom_teacher' && !homeroomGrade && !homeroomSection) {
        admin.homeroomGrade = null;
        admin.homeroomSection = null;
        await admin.save();
      }
      await TeacherAssignment.deleteMany({ adminId: admin._id });
      for (const a of assignments) {
        if (a.assignmentType === 'subject' && a.subjectId) {
          await TeacherAssignment.create({ adminId: admin._id, schoolId: req.session.school_id, assignmentType: 'subject', subjectId: a.subjectId });
        } else if (a.assignmentType === 'homeroom') {
          await TeacherAssignment.create({ adminId: admin._id, schoolId: req.session.school_id, assignmentType: 'homeroom', gradeLevel: a.gradeLevel, section: a.section });
        }
      }
    }
    res.json({ teacher: admin });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/teachers/:id', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  try {
    const admin = await Admin.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!admin) return res.status(404).json({ error: 'Not found' });
    if (admin.role === 'admin' && admin._id.toString() === req.session.admin_id) {
      return res.status(400).json({ error: 'Cannot delete your own account.' });
    }
    await TeacherAssignment.deleteMany({ adminId: admin._id });
    await Admin.deleteOne({ _id: admin._id });
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Exams ----------
router.get('/exams', requireAdmin, academicDataOnly, async (req, res) => {
  const filter = { schoolId: req.session.school_id };
  if (isSubjectTeacher(req.session) || isHomeroomTeacher(req.session)) {
    // teachers see only exams they created plus subject-assigned
    const assign = await TeacherAssignment.find({ adminId: req.session.admin_id, assignmentType: 'subject' }).select('subjectId');
    const subjectIds = assign.map(a => a.subjectId);
    filter.$or = [{ createdBy: new mongoose.Types.ObjectId(req.session.admin_id) }, { subjectId: { $in: subjectIds } }];
  }
  const exams = await Exam.find(filter).sort({ createdAt: -1 });
  // Apply due schedule transitions before listing, so the admin list cannot show
  // an exam as pending after its scheduled start, or active after its end.
  await applyScheduleBulk(exams);
  res.json({ exams });
});

// ---------- Exam calculator ----------
// Shared rules for both create and update: the creator turns the calculator on or
// off, and supplies the password students must type to open it.
//
// The password is never returned by any endpoint and is never stored in the
// clear. Changing it requires sending a new value; omitting it keeps whatever is
// already set, so editing an exam's title cannot silently lock every student
// out of the calculator.
const CALCULATOR_MIN_PASSWORD = 4;

async function applyCalculatorSettings(exam, req, { creating }) {
  const wantsCalculator = req.body.calculatorEnabled === true;
  const password = typeof req.body.calculatorPassword === 'string' ? req.body.calculatorPassword : '';

  if (!wantsCalculator) {
    exam.calculatorEnabled = false;
    // Drop the hash with the feature. A disabled calculator holding a live
    // shared secret is only a secret waiting to be switched back on by accident.
    exam.calculatorPasswordHash = '';
    return;
  }

  if (password) {
    if (password.length < CALCULATOR_MIN_PASSWORD) {
      const err = new Error(`Calculator password must be at least ${CALCULATOR_MIN_PASSWORD} characters.`);
      err.status = 400;
      throw err;
    }
    exam.calculatorPasswordHash = await bcrypt.hash(password, 10);
  } else if (creating || !exam.calculatorPasswordHash) {
    const err = new Error('Set a calculator password, or no student will be able to open the calculator.');
    err.status = 400;
    throw err;
  }

  exam.calculatorEnabled = true;
}

// ---------- Exam entry password ----------
// Every exam the admin UI creates carries its own start password, announced to
// the class at the exam center. It is stored as a bcrypt hash and never exposed
// by any exam or session endpoint. On create the password is mandatory when the
// paper is being opened (set live or scheduled) so a paper cannot go out to
// students with no gate at all; updating an exam only ever *replaces* a
// password that was explicitly sent, so a title edit cannot lock everybody out.
const EXAM_MIN_PASSWORD = 4;

async function applyExamPassword(exam, req, body) {
  const password = typeof body.examPassword === 'string' ? body.examPassword : '';
  if (!password) return;
  if (password.length < EXAM_MIN_PASSWORD) {
    const err = new Error(`Exam password must be at least ${EXAM_MIN_PASSWORD} characters.`);
    err.status = 400;
    throw err;
  }
  exam.examPasswordHash = await bcrypt.hash(password, 10);
}

router.post('/exams', requireAdmin, questionAuthorOnly, async (req, res) => {
  const { title, gradeLevel, durationMinutes, subjectId, maxMarks, semester } = req.body;
  try {
    if (!title || !gradeLevel) return res.status(400).json({ error: 'Title and grade required.' });
    // Subject teachers (including homeroom teachers who are also assigned
    // subjects) may only create/generate exams for subjects they are assigned.
    if (!isDirector(req.session) && subjectId) {
      const assign = await TeacherAssignment.findOne({
        schoolId: req.session.school_id,
        adminId: req.session.admin_id,
        assignmentType: 'subject',
        subjectId
      });
      if (!assign) {
        return res.status(403).json({ error: 'You can only create exams for subjects assigned to you.' });
      }
    }
    const exam = new Exam({
      schoolId: req.session.school_id,
      title,
      gradeLevel,
      durationMinutes: durationMinutes || 30,
      createdBy: req.session.admin_id,
      subjectId: subjectId || null,
      maxMarks: maxMarks || 10,
      semester: semester || 1,
      includeInFinalMark: req.body.includeInFinalMark === false ? false : true,
      academicYear: req.body.academicYear || ''
    });
    // A new exam can be scheduled straight away. Validate before saving so a
    // malformed date is a 400 rather than a paper that never opens.
    for (const field of ['scheduledStart', 'scheduledEnd']) {
      const value = req.body[field];
      if (value === undefined || value === null || value === '') continue;
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) {
        return res.status(400).json({ error: 'The scheduled date/time is not valid.' });
      }
      exam[field] = d;
    }
    if (exam.scheduledStart && exam.scheduledEnd && exam.scheduledEnd <= exam.scheduledStart) {
      return res.status(400).json({ error: 'The exam must end after it starts.' });
    }
    // A paper may be created straight into a live state. The status is applied
    // here on create so a `status: 'active'` request actually opens the paper,
    // mirroring the PUT route's behaviour.
    if (req.body.status) {
      exam.status = req.body.status;
      if (req.body.status === 'active') exam.startedAt = exam.startedAt || new Date();
    }
    // A paper that is opening now (or is scheduled to later) must have a start
    // password, so the exam center always has one to pronounce. A draft kept in
    // `pending` may be saved before a password is chosen.
    const goingLive = exam.status === 'active'
      || (req.body.scheduledStart && String(req.body.scheduledStart) !== '' && String(req.body.scheduledStart) !== 'null');
    if (goingLive && !String(req.body.examPassword || '').trim()) {
      return res.status(400).json({ error: 'An exam password is required while the exam goes live. Students get it at the exam center.' });
    }
    await applyExamPassword(exam, req, req.body);
    await applyCalculatorSettings(exam, req, { creating: true });
    await exam.save();
    res.json({ exam });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error' });
  }
});

router.put('/exams/:id', requireAdmin, async (req, res) => {
  try {
    const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Not found' });
    if (!isDirector(req.session) && String(exam.createdBy) !== String(req.session.admin_id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { title, durationMinutes, status, maxMarks, subjectId, semester } = req.body;
    // Parse the schedule up front so a typo is reported as a 400 rather than
    // silently stored as an Invalid Date that never fires.
    const scheduleInput = {};
    for (const field of ['scheduledStart', 'scheduledEnd']) {
      if (req.body[field] === undefined) continue;
      if (req.body[field] === null || req.body[field] === '') { scheduleInput[field] = null; continue; }
      const d = new Date(req.body[field]);
      if (Number.isNaN(d.getTime())) {
        return res.status(400).json({ error: 'The scheduled date/time is not valid.' });
      }
      scheduleInput[field] = d;
    }
    if (scheduleInput.scheduledStart && scheduleInput.scheduledEnd
        && scheduleInput.scheduledEnd.getTime() <= scheduleInput.scheduledStart.getTime()) {
      return res.status(400).json({ error: 'The exam must end after it starts.' });
    }
    const before = {
      includeInFinalMark: exam.includeInFinalMark,
      maxMarks: exam.maxMarks,
      subjectId: String(exam.subjectId || ''),
      semester: exam.semester,
      academicYear: exam.academicYear
    };
    if (title) exam.title = title;
    if (durationMinutes) exam.durationMinutes = durationMinutes;
    if (maxMarks) exam.maxMarks = maxMarks;
    if (subjectId !== undefined) exam.subjectId = subjectId || null;
    if (semester) exam.semester = semester;
    if (typeof req.body.includeInFinalMark === 'boolean') exam.includeInFinalMark = req.body.includeInFinalMark;
    // Only touch the calculator when the caller actually said something about it.
    // This PUT is a partial update, so a body without calculatorEnabled (a form
    // that knows nothing about calculators) must not switch the feature off and
    // strand every student mid-exam.
    if (typeof req.body.calculatorEnabled === 'boolean') {
      await applyCalculatorSettings(exam, req, { creating: false });
    }
    // Same partial-update rule for the entry password: it changes only when the
    // caller sent a fresh one. Sending examPassword:'' keeps whatever is stored
    // rather than erasing the gate, so a stale form cannot unlock a paper.
    if (String(req.body.examPassword || '') !== '') {
      await applyExamPassword(exam, req, req.body);
    }
    // An explicit `status` beats the schedule for the current state: if a
    // creator clicks "Set Active" now, the paper opens now. The stored schedule
    // is still saved, because it is a separate setting the teacher may want to
    // keep for later.
    for (const [field, value] of Object.entries(scheduleInput)) {
      exam[field] = value;
    }
    if (status) {
      exam.status = status;
      if (status === 'active' && !exam.startedAt) exam.startedAt = new Date();
      if (status === 'closed') exam.endedAt = exam.endedAt || new Date();
    } else {
      // Re-evaluate immediately so setting a start time in the past opens the
      // exam now, instead of waiting for the next read.
      await applySchedule(exam);
    }
    await exam.save();

    // Changing whether the exam counts, or how it is weighted, changes every
    // auto-calculated mark it feeds. Recompute so the toggle applies to marks
    // already recorded, not just future submissions.
    const moved = before.includeInFinalMark !== exam.includeInFinalMark
      || String(before.maxMarks) !== String(exam.maxMarks)
      || before.subjectId !== String(exam.subjectId || '')
      || String(before.semester) !== String(exam.semester);
    if (moved) {
      examContributionsChanged(exam);
      // A moved exam leaves marks behind under its old subject/semester too.
      if (before.subjectId && before.subjectId !== String(exam.subjectId || '')) {
        examContributionsChanged({
          schoolId: exam.schoolId,
          subjectId: before.subjectId,
          gradeLevel: exam.gradeLevel,
          semester: before.semester,
          academicYear: before.academicYear
        });
      }
    }
    res.json({ exam });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error' });
  }
});

router.delete('/exams/:id', requireAdmin, async (req, res) => {
  try {
    const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Not found' });
    if (!isDirector(req.session) && String(exam.createdBy) !== String(req.session.admin_id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    await ExamQuestion.deleteMany({ examId: exam._id });
    await Exam.deleteOne({ _id: exam._id });
    // The exam was a contributor to auto-calculated marks. Recompute so those
    // scores fall back correctly instead of keeping the deleted contribution.
    if (exam.subjectId) examContributionsChanged(exam);
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Exam Questions ----------
router.get('/exams/:id/questions', requireAdmin, academicDataOnly, async (req, res) => {
  const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id });
  if (!exam) return res.status(404).json({ error: 'Not found' });
  if (!isDirector(req.session) && String(exam.createdBy) !== String(req.session.admin_id)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const questions = await ExamQuestion.find({ examId: exam._id });
  res.json({ exam, questions });
});

router.post('/exams/:id/questions', requireAdmin, questionAuthorOnly, async (req, res) => {
  try {
    const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Not found' });
    if (!isDirector(req.session) && String(exam.createdBy) !== String(req.session.admin_id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { questionText, questionType, options, correctAnswer, points } = req.body;
    const q = await ExamQuestion.create({
      examId: exam._id,
      questionText,
      questionType: questionType || 'mcq',
      options: options || [],
      correctAnswer: correctAnswer || '',
      points: points || 1
    });
    res.json({ question: q });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/questions/:qid', requireAdmin, questionAuthorOnly, async (req, res) => {
  // Scoped to the caller's school through the owning exam. An unscoped
  // findByIdAndUpdate here would let any teacher edit another school's paper.
  const q = await ExamQuestion.findById(req.params.qid);
  if (!q) return res.status(404).json({ error: 'Not found' });
  const exam = await Exam.findOne({ _id: q.examId, schoolId: req.session.school_id });
  if (!exam) return res.status(404).json({ error: 'Not found' });
  // Copy rather than spread req.body: an id or examId in the payload must not be
  // able to move the question to a different exam or overwrite its own id.
  const { questionText, questionType, options, correctAnswer, points } = req.body;
  if (questionText !== undefined) q.questionText = questionText;
  if (questionType !== undefined) q.questionType = questionType;
  if (options !== undefined) q.options = options;
  if (correctAnswer !== undefined) q.correctAnswer = correctAnswer;
  if (points !== undefined) q.points = points;
  await q.save();
  res.json({ question: q });
});

router.delete('/questions/:qid', requireAdmin, questionAuthorOnly, async (req, res) => {
  const q = await ExamQuestion.findById(req.params.qid);
  if (!q) return res.status(404).json({ error: 'Not found' });
  const exam = await Exam.findOne({ _id: q.examId, schoolId: req.session.school_id });
  if (!exam) return res.status(404).json({ error: 'Not found' });
  await ExamQuestion.deleteOne({ _id: q._id });
  res.json({ ok: true });
});

// ---------- Question Bank ----------
// Reusable questions, owned by the school. A bank entry is copied into an
// ExamQuestion when picked, so later edits to the bank never alter a paper that
// students have already sat.

function validBankQuestion(body) {
  const errors = [];
  const text = String(body.questionText || '').trim();
  if (!text) errors.push('Question text is required.');
  const type = body.questionType || 'mcq';
  if (!['mcq', 'text'].includes(type)) errors.push('Unknown question type.');
  const options = Array.isArray(body.options) ? body.options.map(o => String(o)) : [];
  if (type === 'mcq') {
    if (options.length < 2) errors.push('A multiple-choice question needs at least two options.');
    const answer = String(body.correctAnswer ?? '').trim();
    const matchesText = options.some(o => o.trim().toLowerCase() === answer.toLowerCase());
    const matchesIndex = /^\d+$/.test(answer) && Number(answer) >= 0 && Number(answer) < options.length;
    if (!answer) errors.push('Select which option is correct.');
    else if (!matchesText && !matchesIndex) errors.push('The correct answer must match one of the options.');
    if (options.some(o => !o.trim())) errors.push('Every option needs text.');
  } else {
    // A text question is auto-graded, so without a model answer it can only ever
    // score zero. Say so at save time instead of after the exam.
    if (!String(body.correctAnswer ?? '').trim()) errors.push('A text question needs a model answer to grade against.');
  }
  const points = Number(body.points);
  if (!Number.isFinite(points) || points <= 0) errors.push('Points must be greater than zero.');
  if (body.declaredDifficulty && !['easy', 'medium', 'hard'].includes(body.declaredDifficulty)) {
    errors.push('Unknown difficulty.');
  }
  return { errors, text, type, options, points };
}

router.get('/question-bank', requireAdmin, academicDataOnly, async (req, res) => {
  try {
    const { subjectId, gradeLevel, search, tag, used } = req.query;
    const filter = { schoolId: req.session.school_id };
    if (subjectId) filter.subjectId = subjectId;
    if (gradeLevel) filter.gradeLevel = Number(gradeLevel);
    if (tag) filter.tags = tag;
    // `used=never` powers a "questions I have not used in a while" view, which
    // is the main reason to keep a bank at all.
    if (used === 'never') filter.timesUsed = 0;
    if (used === 'used') filter.timesUsed = { $gt: 0 };
    if (search) {
      // Escape the user's text before it becomes a regex, otherwise a stray
      // bracket turns a search into a pattern that fails or matches everything.
      const safe = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.questionText = new RegExp(safe, 'i');
    }
    const questions = await QuestionBank.find(filter)
      .sort({ lastUsedAt: -1, createdAt: -1 })
      .limit(200);
    res.json({ questions });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/question-bank', requireAdmin, questionAuthorOnly, async (req, res) => {
  try {
    const { errors, text, type, options, points } = validBankQuestion(req.body);
    if (errors.length) return res.status(400).json({ error: errors[0], errors });
    const question = await QuestionBank.create({
      schoolId: req.session.school_id,
      subjectId: req.body.subjectId || null,
      gradeLevel: req.body.gradeLevel ? Number(req.body.gradeLevel) : null,
      academicYear: req.body.academicYear || '',
      semester: Number(req.body.semester) === 2 ? 2 : 1,
      questionText: text,
      questionType: type,
      options: type === 'mcq' ? options : [],
      correctAnswer: type === 'mcq' ? String(req.body.correctAnswer).trim() : String(req.body.correctAnswer || ''),
      points,
      declaredDifficulty: req.body.declaredDifficulty || 'medium',
      tags: Array.isArray(req.body.tags) ? req.body.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 12) : [],
      createdBy: req.session.admin_id
    });
    await logAudit({
      schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id,
      action: 'question_bank_add', targetType: 'question_bank', targetId: String(question._id),
      details: { questionType: type }
    });
    res.status(201).json({ question });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.put('/question-bank/:qid', requireAdmin, questionAuthorOnly, async (req, res) => {
  try {
    const question = await QuestionBank.findOne({ _id: req.params.qid, schoolId: req.session.school_id });
    if (!question) return res.status(404).json({ error: 'Not found' });
    const merged = {
      questionText: req.body.questionText !== undefined ? req.body.questionText : question.questionText,
      questionType: req.body.questionType !== undefined ? req.body.questionType : question.questionType,
      options: req.body.options !== undefined ? req.body.options : question.options,
      correctAnswer: req.body.correctAnswer !== undefined ? req.body.correctAnswer : question.correctAnswer,
      points: req.body.points !== undefined ? req.body.points : question.points,
      declaredDifficulty: req.body.declaredDifficulty !== undefined ? req.body.declaredDifficulty : question.declaredDifficulty
    };
    const { errors, text, type, options, points } = validBankQuestion(merged);
    if (errors.length) return res.status(400).json({ error: errors[0], errors });
    question.questionText = text;
    question.questionType = type;
    question.options = type === 'mcq' ? options : [];
    question.correctAnswer = String(merged.correctAnswer).trim();
    question.points = points;
    question.declaredDifficulty = merged.declaredDifficulty;
    if (req.body.subjectId !== undefined) question.subjectId = req.body.subjectId || null;
    if (req.body.gradeLevel !== undefined) question.gradeLevel = req.body.gradeLevel ? Number(req.body.gradeLevel) : null;
    if (Array.isArray(req.body.tags)) {
      question.tags = req.body.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 12);
    }
    question.updatedAt = new Date();
    await question.save();
    res.json({ question });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/question-bank/:qid', requireAdmin, questionAuthorOnly, async (req, res) => {
  try {
    // Deleting from the bank never touches papers that already copied it.
    const res1 = await QuestionBank.deleteOne({ _id: req.params.qid, schoolId: req.session.school_id });
    if (res1.deletedCount === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Copy bank questions into an exam. Copies, not references, so the paper is
// frozen at this moment.
router.post('/exams/:id/questions/from-bank', requireAdmin, questionAuthorOnly, async (req, res) => {
  try {
    const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Not found' });
    if (!isDirector(req.session) && String(exam.createdBy) !== String(req.session.admin_id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const ids = Array.isArray(req.body.questionIds) ? req.body.questionIds : [];
    if (ids.length === 0) return res.status(400).json({ error: 'Select at least one question.' });
    if (ids.length > 100) return res.status(400).json({ error: 'Too many questions at once.' });

    const bankQuestions = await QuestionBank.find({ _id: { $in: ids }, schoolId: req.session.school_id });
    if (bankQuestions.length === 0) return res.status(404).json({ error: 'None of those questions were found.' });

    const created = await ExamQuestion.insertMany(bankQuestions.map(b => ({
      examId: exam._id,
      questionText: b.questionText,
      questionType: b.questionType,
      options: b.options,
      correctAnswer: b.correctAnswer,
      // Honour a points override so one bank question can serve papers with
      // different weightings.
      points: Number(req.body.points) > 0 ? Number(req.body.points) : b.points,
      bankQuestionId: b._id
    })));

    // Track usage for the "never used" / "stale" views.
    await QuestionBank.updateMany(
      { _id: { $in: bankQuestions.map(b => b._id) } },
      { $inc: { timesUsed: 1 }, $set: { lastUsedAt: new Date() } }
    );

    await logAudit({
      schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id,
      action: 'question_bank_import', targetType: 'exam', targetId: String(exam._id),
      details: { count: created.length }
    });
    res.status(201).json({ added: created.length, questions: created });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Push an authored question into the bank, so writing a good question once is
// enough. This is the main way the bank fills up in practice.
router.post('/exams/:id/questions/:qid/to-bank', requireAdmin, questionAuthorOnly, async (req, res) => {
  try {
    const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Not found' });
    if (!isDirector(req.session) && String(exam.createdBy) !== String(req.session.admin_id)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const question = await ExamQuestion.findOne({ _id: req.params.qid, examId: exam._id });
    if (!question) return res.status(404).json({ error: 'Not found' });

    const tags = Array.isArray(req.body.tags) ? req.body.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 12) : [];
    const bankQuestion = await QuestionBank.create({
      schoolId: req.session.school_id,
      subjectId: exam.subjectId || null,
      gradeLevel: exam.gradeLevel,
      academicYear: exam.academicYear || '',
      semester: exam.semester || 1,
      questionText: question.questionText,
      questionType: question.questionType,
      options: question.options,
      correctAnswer: question.correctAnswer,
      points: question.points,
      declaredDifficulty: req.body.declaredDifficulty || 'medium',
      tags,
      createdBy: req.session.admin_id
    });

    // Link back so the UI can show this question came from the bank.
    question.bankQuestionId = bankQuestion._id;
    await question.save();

    await logAudit({
      schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id,
      action: 'question_bank_save', targetType: 'question_bank', targetId: String(bankQuestion._id),
      details: { fromExam: String(exam._id) }
    });
    res.status(201).json({ question: bankQuestion });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Exam item analytics ----------
router.get('/exams/:id/analytics', requireAdmin, academicDataOnly, async (req, res) => {
  try {
    // Item analytics exposes every student's per-question answers, so the exam
    // has to be proven to belong to this school first. Without this check any
    // admin could read another school's exam by guessing an id.
    const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id }).select('_id title');
    if (!exam) return res.status(404).json({ error: 'Not found' });
    // Keep the reliability gate honest: a caller must not be able to lower the
    // bar to 1 submission and read unstable percentages as findings.
    const requested = Number(req.query.minSubmissions);
    const minSubmissions = Number.isFinite(requested) && requested > 0
      ? Math.max(MIN_SUBMISSIONS_FOR_ANALYTICS, Math.floor(requested))
      : MIN_SUBMISSIONS_FOR_ANALYTICS;
    const analytics = await computeItemAnalytics(req.params.id, { minSubmissions });
    if (!analytics) return res.status(404).json({ error: 'Not found' });
    res.json(analytics);
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Exam Results ----------
router.get('/exams/:id/results', requireAdmin, academicDataOnly, async (req, res) => {
  try {
    const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Not found' });
    const sessions = await ExamSession.find({ examId: exam._id, status: 'submitted' });
    const students = await Student.find({ schoolId: req.session.school_id, studentId: { $in: sessions.map(s => s.studentId) } }).select(SENSITIVE_EXCLUDE);
    const studentMap = {};
    students.forEach(s => studentMap[s.studentId] = s);
    const results = sessions.map(s => ({
      session: s,
      student: studentMap[s.studentId] || null,
      name: studentMap[s.studentId] ? `${studentMap[s.studentId].firstName} ${studentMap[s.studentId].lastName}` : s.studentId
    }));
    res.json({ exam, results });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Exam Results Release ----------
router.put('/exams/:id/results-release', requireAdmin, async (req, res) => {
  try {
    const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Not found' });

    const canRelease = isDirector(req.session)
      || String(exam.createdBy) === String(req.session.admin_id)
      || (isSubjectTeacher(req.session) && exam.subjectId
          && await TeacherAssignment.findOne({ adminId: req.session.admin_id, assignmentType: 'subject', subjectId: exam.subjectId }))
      || (isHomeroomTeacher(req.session) && Number(req.session.homeroom_grade) === Number(exam.gradeLevel));
    if (!canRelease) return res.status(403).json({ error: 'Forbidden' });

    const { releaseDate } = req.body;
    if (releaseDate === null || releaseDate === '') {
      exam.resultsReleasedAt = null;
    } else {
      const d = new Date(releaseDate);
      if (isNaN(d.getTime())) return res.status(400).json({ error: 'Invalid date.' });
      exam.resultsReleasedAt = d;
    }
    await exam.save();
    res.json({ exam });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Exam Live Monitoring ----------
// Realtime board for an exam: every participant + live score, answered count,
// cheat events, elapsed. Works for both in-progress and submitted sessions.
router.get('/exams/:id/live', requireAdmin, academicDataOnly, async (req, res) => {
  try {
    const exam = await Exam.findOne({ _id: req.params.id, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Not found' });
    const { computeLiveBoard } = require('../services/examLive');
    const board = await computeLiveBoard(exam._id);
    const active = board.filter(r => r.status === 'in_progress');
    res.json({
      exam: { _id: exam._id, title: exam.title, gradeLevel: exam.gradeLevel, durationMinutes: exam.durationMinutes, status: exam.status, subjectId: exam.subjectId },
      board,
      counts: {
        total: board.length,
        inProgress: active.length,
        submitted: board.filter(r => r.status === 'submitted').length,
        withViolations: active.filter(r => r.cheatFlags > 0).length
      }
    });
  } catch (err) {
    console.error('[admin.js] live error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Admin flags a specific student/session for a live-displayed violation or note
// (e.g. the invigilator saw them using another app).
router.post('/exams/:id/live/flag', requireAdmin, academicDataOnly, async (req, res) => {
  try {
    const { sessionId, event, note } = req.body;
    const session = await ExamSession.findById(sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    const exam = await Exam.findOne({ _id: session.examId, schoolId: req.session.school_id });
    if (!exam) return res.status(403).json({ error: 'Forbidden' });
    session.cheatFlags = (session.cheatFlags || 0) + 1;
    session.cheatEvents.push({ type: event || 'admin_flag', at: new Date(), total: session.cheatFlags, note: note || '', by: req.session.username });
    await session.save();
    res.json({ ok: true, cheatFlags: session.cheatFlags });
  } catch (err) {
    console.error('[admin.js] live flag error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Exam Session Detail (admin/teacher sees chosen + correct per question) ----------
router.get('/exams/results/:sessionId', requireAdmin, academicDataOnly, async (req, res) => {
  try {
    const session = await ExamSession.findById(req.params.sessionId);
    if (!session) return res.status(404).json({ error: 'Not found' });
    const exam = await Exam.findOne({ _id: session.examId, schoolId: req.session.school_id });
    if (!exam) return res.status(404).json({ error: 'Exam not found' });
    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: session.studentId }).select(SENSITIVE_EXCLUDE);
    const questions = await ExamQuestion.find({ examId: exam._id });
    const answers = await ExamAnswer.find({ sessionId: session._id });
    const answerMap = {};
    answers.forEach(a => answerMap[String(a.questionId)] = a);

    const review = questions.map(q => {
      const opts = q.options || [];
      const correctRaw = String(q.correctAnswer || '').trim();
      let correctIdx = opts.findIndex(o => String(o).trim() === correctRaw);
      if (correctIdx < 0 && /^\d+$/.test(correctRaw) && Number(correctRaw) < opts.length) {
        correctIdx = Number(correctRaw);
      }
      const ans = answerMap[String(q._id)];
      const myRaw = ans ? String(ans.studentAnswer).trim() : '';
      let myIdx = /^\d+$/.test(myRaw) ? Number(myRaw) : opts.findIndex(o => String(o).trim() === myRaw);
      return {
        question: q,
        myAnswer: ans ? ans.studentAnswer : '',
        myAnswerIndex: myIdx,
        correctAnswerIndex: correctIdx,
        isCorrect: ans ? ans.isCorrect : false,
        pointsEarned: ans ? ans.pointsEarned : 0
      };
    });

    res.json({ exam, student, session, review });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/send-warning', requireAdmin, async (req, res) => {
  const students = await Student.find({ schoolId: req.session.school_id }).select('firstName lastName studentId grade section');
  res.json({ students });
});

router.post('/send-warning', requireAdmin, async (req, res) => {
  const { studentId, level, message, reason } = req.body;
  try {
    const warning = await StudentWarning.create({
      schoolId: req.session.school_id,
      studentId,
      level: level || 'Soft',
      message: message || 'Warning issued.',
      reason: reason || '',
      issuedBy: req.session.admin_id
    });

    await Student.findOne({ schoolId: req.session.school_id, studentId });
    const marks = await Mark.find({ schoolId: req.session.school_id, studentId });
    const avg = marks.length ? marks.reduce((a, m) => a + m.score, 0) / marks.length : null;

    await logAudit({ schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'send_warning', targetType: 'student', targetId: studentId, details: { level, avg } });
    res.json({ warning, studentAverage: avg });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Behavior ----------
router.get('/behavior', requireAdmin, async (req, res) => {
  const { studentId } = req.query;
  try {
    const student = studentId ? await Student.findOne({ schoolId: req.session.school_id, studentId }) : null;
    const events = studentId ? await BehaviorEvent.find({ schoolId: req.session.school_id, studentId }).sort({ createdAt: -1 }) : [];
    const warnings = studentId ? await StudentWarning.find({ schoolId: req.session.school_id, studentId }).sort({ sentAt: -1 }) : [];
    const sessions = studentId ? await ExamSession.find({ schoolId: req.session.school_id, studentId }).sort({ createdAt: -1 }) : [];
    const flaggedChats = studentId ? await Message.find({ schoolId: req.session.school_id, senderIdentifier: studentId, isFlagged: true }).sort({ createdAt: -1 }) : [];
    res.json({ student, events, warnings, sessions, flaggedChats });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Chat Monitor ----------
router.get('/chat-monitor', requireAdmin, async (req, res) => {
  const { token } = req.query;
  try {
    const report = await Report.findOne({ schoolId: req.session.school_id, secureLinkToken: token });
    if (!report) return res.status(404).json({ error: 'Report not found or invalid link.' });

    report.adminViewed = true;
    report.viewedBy = req.session.full_name || req.session.username;
    report.viewedAt = new Date();
    await report.save();

    await logAudit({ schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'chat_monitor_view', targetType: 'report', targetId: String(report._id) });

    let message = null;
    let student = null;
    if (report.msgId) message = await Message.findById(report.msgId);
    if (report.targetId) student = await Student.findOne({ schoolId: req.session.school_id, studentId: report.targetId });

    res.json({ report, message, student });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/chat-monitor/alerts', requireAdmin, async (req, res) => {
  try {
    const reports = await Report.find({ schoolId: req.session.school_id, type: 'chat_flag' }).sort({ createdAt: -1 }).limit(30);
    const studentIds = reports.map(r => r.targetId);
    const students = await Student.find({ schoolId: req.session.school_id, studentId: { $in: studentIds } });
    const studentMap = {};
    students.forEach(s => studentMap[s.studentId] = s);
    const result = reports.map(r => ({
      ...r.toObject(),
      studentName: studentMap[r.targetId] ? `${studentMap[r.targetId].firstName} ${studentMap[r.targetId].lastName}` : r.targetId
    }));
    res.json({ reports: result });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Settings ----------
// Audit trail for the signed-in school. Scoped to the caller's own school_id so
// a director can review who changed what without ever seeing another school's
// records. Platform owners read the cross-school trail at /api/superadmin/audit.
router.get('/audit', requireAdmin, async (req, res) => {
  try {
    const schoolId = req.session.school_id;
    const filter = { schoolId };
    const { action, actorType, days } = req.query;
    if (action) filter.action = action;
    if (actorType) filter.actorType = actorType;
    if (days) {
      const span = Math.min(365, Math.max(1, Number(days) || 0));
      if (span) filter.createdAt = { $gte: new Date(Date.now() - span * 86400000) };
    }
    const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 100));

    const [entries, total] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      AuditLog.countDocuments(filter)
    ]);

    // Resolve actor names so the trail identifies people, not just ids.
    // actorId is a free-form string (system/ai entries have no ObjectId), so it
    // must be filtered to castable values or the query throws a CastError.
    // Note: bare `Set` resolves to the app's Set model, not the JS Set.
    const uniqueActorIds = Array.from(new global.Set(entries.map((e) => String(e.actorId))));
    const adminIds = uniqueActorIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    const admins = adminIds.length
      ? await Admin.find({ _id: { $in: adminIds } }).select('username fullName').lean()
      : [];
    const nameBy = Object.fromEntries(admins.map((a) => [String(a._id), a.fullName || a.username]));

    res.json({
      entries: entries.map((e) => ({
        ...e,
        actorName: nameBy[String(e.actorId)] || e.actorId || e.actorType
      })),
      total,
      limit
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/settings/pass-rules', requireAdmin, async (req, res) => {
  const rules = await PassRule.find({ schoolId: req.session.school_id });
  res.json({ rules });
});

router.post('/settings/pass-rules', requireAdmin, academicLeadershipOnly, async (req, res) => {
  const { rules } = req.body;
  try {
    const ops = rules.map(r => ({
      updateOne: {
        filter: { schoolId: req.session.school_id, grade: r.grade },
        update: { $set: { passMark: r.passMark } },
        upsert: true
      }
    }));
    await PassRule.bulkWrite(ops);
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Export ----------
router.get('/export/students', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  const students = await Student.find({ schoolId: req.session.school_id });
  let csv = 'Student ID,First,Last,Grade,Section,Stream,Acad Year,Registered At\n';
  students.forEach(s => {
    csv += `${s.studentId},${s.firstName},${s.lastName},${s.grade},${s.section},${s.stream || ''},${s.academicYear || ''},${s.createdAt.toISOString()}\n`;
  });
  res.header('Content-Type', 'text/csv');
  res.attachment('students.csv');
  res.send(csv);
});

router.get('/export/marks', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  const marks = await Mark.find({ schoolId: req.session.school_id }).populate('subjectId');
  const students = await Student.find({ schoolId: req.session.school_id, studentId: { $in: marks.map(m => m.studentId) } });
  const sMap = {};
  students.forEach(s => sMap[s.studentId] = s);
  let csv = 'Student ID,Name,Grade,Section,Subject,Score,Semester,Acad Year\n';
  marks.forEach(m => {
    const s = sMap[m.studentId];
    const name = s ? `${s.firstName} ${s.lastName}` : '';
    csv += `${m.studentId},${name},${s ? s.grade : ''},${s ? s.section : ''},${m.subjectId ? m.subjectId.name : ''},${m.score},${m.semester},${m.academicYear}\n`;
  });
  res.header('Content-Type', 'text/csv');
  res.attachment('marks.csv');
  res.send(csv);
});

// ---------- Ads ----------
router.post('/ads', requireAdmin, ensureDirectorsOnly, uploadFields, async (req, res) => {
  const { school_id } = req.session;
  const { title, content, targets, target } = req.body || {};
  try {
    const file = req.files && req.files.file && req.files.file[0];
    let audiences = [];
    if (Array.isArray(targets)) audiences = targets.filter(Boolean);
    else if (typeof targets === 'string' && targets.trim()) {
      try { const arr = JSON.parse(targets); if (Array.isArray(arr)) audiences = arr.filter(Boolean); } catch  { audiences = [targets]; }
    }
    // Legacy single-student target (id).
    let recipientId = '';
    if (!audiences.length && target) recipientId = target;
    if (!audiences.length && !target) audiences.push('all_students');
    const needsTeachers = audiences.some(a => /teacher|admin/.test(a));
    const notif = await Notification.create({
      schoolId: school_id,
      type: 'ad',
      title: title || '',
      content: content || '',
      audiences,
      recipientId,
      recipientType: (needsTeachers || recipientId) ? 'all' : 'student',
      filePath: file ? '/uploads/learning/' + file.filename : '',
      fileName: file ? file.originalname : ''
    });
    const { notifyStudents, notifyAdmins } = require('../ws');
    if (needsTeachers) {
      notifyAdmins(school_id, { type: 'notification', notification: notif });
    } else {
      notifyStudents(school_id, { type: 'notification', notification: notif }, null);
    }
    res.json({ notification: notif });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Premium ----------
router.post('/premium/activate', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  const { plan, theme } = req.body;
  try {
    const school = await School.findById(req.session.school_id);
    school.isPremium = true;
    school.premium = { active: true, plan: plan || 'pro_enterprise', theme: theme || 'cyber_gold' };
    await school.save();
    await logAudit({ schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'premium_activate', targetType: 'school', targetId: String(school._id) });
    res.json({ school });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/premium/cancel', requireAdmin, ensureDirectorsOnly, async (req, res) => {
  try {
    const school = await School.findById(req.session.school_id);
    school.isPremium = false;
    school.premium = { active: false, plan: null, theme: null };
    await school.save();
    await logAudit({ schoolId: req.session.school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'premium_cancel', targetType: 'school', targetId: String(school._id) });
    res.json({ school });
  } catch (err) {
    console.error('[admin.js]', req.method, req.originalUrl, err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Learning (admin) ----------
// Directors & teachers can share resources which are published immediately
// (no approval needed). They also moderate student-pending resources.
const LEARNING_CATS = ['#books', '#videos', '#audios', '#documents', '#others'];

function learningTypeFromExt(fileName) {
  const ext = require('path').extname(fileName || '').toLowerCase().replace('.', '');
  if (['pdf'].includes(ext)) return 'book';
  if (['mp4', 'avi', 'mov', 'mkv', 'webm'].includes(ext)) return 'video';
  if (['mp3', 'aac', 'wav', 'ogg', 'flac'].includes(ext)) return 'audio';
  if (['doc', 'docx', 'txt', 'ppt', 'pptx', 'xls', 'xlsx'].includes(ext)) return 'document';
  return 'other';
}

// List all resources for the school (all statuses) for the admin library.
router.get('/learning/all', requireAdmin, async (req, res) => {
  const resources = await LearningResource.find({ schoolId: req.session.school_id }).sort({ createdAt: -1 });
  res.json({ resources });
});

// Directors & teachers upload -> published immediately (approved).
router.post('/learning', requireAdmin, uploadFields, async (req, res) => {
  const { school_id } = req.session;
  const { title, description, source } = req.body;
  try {
    if (!title) return res.status(400).json({ error: 'Title required.' });
    const file = req.files && (req.files.file && req.files.file[0]);
    const thumb = req.files && (req.files.thumbnail && req.files.thumbnail[0]);
    if (!file) return res.status(400).json({ error: 'Please choose a file to share.' });

    const filePath = '/uploads/learning/' + file.filename;
    const thumbnailPath = thumb ? '/uploads/learning/thumbs/' + thumb.filename : '';
    const ft = learningTypeFromExt(file.originalname) || 'other';
    const cat = LEARNING_CATS.find(c => c.replace('#', '') === ft) || '#documents';
    const admin = await Admin.findById(req.session.admin_id);
    const resource = await LearningResource.create({
      schoolId: school_id,
      title,
      description: description || '',
      source: source || '',
      fileName: file.originalname,
      filePath,
      fileType: ft,
      thumbnailPath,
      category: cat,
      uploadedByType: 'admin',
      uploadedById: String(req.session.admin_id),
      uploaderName: admin ? admin.fullName : req.session.full_name || 'Staff',
      status: 'approved'
    });
    await logAudit({ schoolId: school_id, actorType: 'admin', actorId: req.session.admin_id, action: 'resource_share', targetType: 'resource', targetId: String(resource._id) });
    res.json({ resource });
  } catch (err) {
    console.error('[admin.js] learning upload error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/learning/pending', requireAdmin, async (req, res) => {
  const resources = await LearningResource.find({ schoolId: req.session.school_id, status: 'pending' }).sort({ createdAt: -1 });
  res.json({ resources });
});

router.post('/learning/:id/approve', requireAdmin, async (req, res) => {
  const r = await LearningResource.findOneAndUpdate({ _id: req.params.id, schoolId: req.session.school_id }, { status: 'approved' }, { returnDocument: 'after' });
  res.json({ resource: r });
});

router.post('/learning/:id/reject', requireAdmin, async (req, res) => {
  const r = await LearningResource.findOneAndUpdate({ _id: req.params.id, schoolId: req.session.school_id }, { status: 'rejected' }, { returnDocument: 'after' });
  res.json({ resource: r });
});

router.delete('/learning/:id', requireAdmin, async (req, res) => {
  const r = await LearningResource.findOne({ _id: req.params.id, schoolId: req.session.school_id });
  if (!r) return res.status(404).json({ error: 'Not found' });
  await LearningResource.deleteOne({ _id: r._id });
  try {
    const { ResourceReaction, ResourceComment } = require('../models');
    await ResourceReaction.deleteMany({ resourceId: r._id });
    await ResourceComment.deleteMany({ resourceId: r._id });
  } catch  {}
  try {
    const fs = require('fs');
    const path = require('path');
    if (r.filePath) {
      const f = r.filePath.replace('/uploads/learning/', '');
      fs.unlinkSync(path.resolve(__dirname, '..', '..', 'uploads', 'learning', f));
    }
    if (r.thumbnailPath) {
      const t = r.thumbnailPath.replace('/uploads/learning/thumbs/', '');
      fs.unlinkSync(path.resolve(__dirname, '..', '..', 'uploads', 'learning', 'thumbs', t));
    }
  } catch  {}
  res.json({ ok: true });
});

// Surfaces multer rejections (oversized enrollment scans and the like) as a 413
  // with the real cap. These happen before the route handler, so the per-route
  // try/catch never sees them and they would otherwise become a 500.
router.use((err, req, res, next) => {
  const uploadError = describeUploadError(err, DOC_MB);
  if (!uploadError) return next(err);
  res.status(413).json({ error: uploadError });
});

module.exports = router;
module.exports.cascadeStudentId = cascadeStudentId;
