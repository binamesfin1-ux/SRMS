const mongoose = require('mongoose');

// The academic-structure entities (Class, Department, Classroom,
// HomeroomAssignment) live in their own file because they are the newest part of
// the schema and the one file here is already very long. They are re-exported at
// the bottom of this file with every other model so `require('../models')` keeps
// working exactly as before.
const {
  ClassSchema,
  DepartmentSchema,
  ClassroomSchema,
  HomeroomAssignmentSchema
} = require('./academic');

const FeeStructureSubdoc = new mongoose.Schema({
  name: { type: String, required: true },
  description: { type: String, default: '' },
  feeType: { type: String, enum: ['tuition', 'registration', 'examination', 'transport', 'library', 'other'], default: 'tuition' },
  gradeLevel: { type: Number },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'ETB' },
  isRequired: { type: Boolean, default: false },
  discountPct: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
}, { _id: true });

const AcademicHistoryEntrySubdoc = new mongoose.Schema({
  type: { type: String, enum: ['promotion', 'transfer', 'withdrawal', 'reactivation', 'enrollment'], required: true },
  fromGrade: { type: Number },
  toGrade: { type: Number },
  fromSection: { type: String },
  reason: { type: String, default: '' },
  notes: { type: String, default: '' },
  date: { type: Date, default: Date.now }
}, { _id: true });

// A permanent, append-only trail of every status a student has held, mirroring
// academicHistory for the `status` enum. Written by suspend/restore and the
// student-lifecycle routes (promote/transfer/withdraw/reactivate) with the
// actor who changed it, so a school can always answer "who moved this student
// to transferred and when" even after the AuditLog row is purged.
const StatusHistoryEntrySubdoc = new mongoose.Schema({
  status: { type: String, enum: ['active', 'graduated', 'transferred', 'withdrawn', 'suspended', 'inactive'], required: true },
  reason: { type: String, default: '' },
  date: { type: Date, default: Date.now },
  changedBy: { type: String, default: '' }
}, { _id: true });

const EmergencyContactSubdoc = new mongoose.Schema({
  name: { type: String, default: '' },
  relation: { type: String, default: '' },
  phone: { type: String, default: '' },
  altPhone: { type: String, default: '' },
  email: { type: String, default: '' },
  address: { type: String, default: '' },
  // When more than one contact is listed the primary one is who the school
  // calls first. Nothing else on this schema depends on it, but the profile
  // screen sorts on it and it stops two contacts both claiming to be primary.
  isPrimary: { type: Boolean, default: false }
}, { _id: true });

// Ethiopian address collar, matching how the wizard asks a family for its
// address on paper. Every field optional so existing students need no backfill.
const AddressSubdoc = new mongoose.Schema({
  country: { type: String, default: '' },
  region: { type: String, default: '' },
  city: { type: String, default: '' },
  subCity: { type: String, default: '' },
  woreda: { type: String, default: '' },
  kebele: { type: String, default: '' },
  houseNumber: { type: String, default: '' },
  street: { type: String, default: '' },
  postal: { type: String, default: '' }
}, { _id: false });

const StudentDocumentSubdoc = new mongoose.Schema({
  filePath: { type: String, required: true },
  fileName: { type: String, default: '' },
  type: { type: String, default: 'other' },
  description: { type: String, default: '' },
  mimeType: { type: String, default: '' },
  sizeBytes: { type: Number, default: 0 },
  uploadedAt: { type: Date, default: Date.now },
  uploadedBy: { type: String, default: '' }
}, { _id: true });

const SchoolSchema = new mongoose.Schema({
  name: { type: String, required: true },
  premium: {
    active: { type: Boolean, default: false },
    plan: { type: String, default: null },
    theme: { type: String, default: null }
  },
  isPremium: { type: Boolean, default: false },
  suspended: { type: Boolean, default: false },
  suspensionReason: { type: String, default: '' },
  suspensionStartsAt: { type: Date, default: null },
  trial: {
    active: { type: Boolean, default: false },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    limits: { type: String, default: '' }
  },
  feeStructures: { type: [FeeStructureSubdoc], default: [] },
  // Per-school atomic counters for generated student IDs, keyed
  // "<PREFIX>-<year>". Incremented with $inc so two concurrent approvals
  // cannot be handed the same ID.
  idSeq: { type: Object, default: {} },
  createdAt: { type: Date, default: Date.now }
});

const PaymentPlanSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', default: null },
  name: { type: String, required: true },
  monthlyFee: { type: Number, required: true },
  currency: { type: String, default: 'ETB' },
  features: { type: [String], default: [] },
  graceDays: { type: Number, default: 3 },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now }
});

const SubscriptionSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  planId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentPlan', default: null },
  planName: { type: String, default: '' },
  monthlyFee: { type: Number, default: 0 },
  billingCycle: { type: String, enum: ['monthly'], default: 'monthly' },
  status: {
    type: String,
    enum: ['inactive', 'active', 'approaching_due', 'overdue', 'suspended'],
    default: 'inactive'
  },
  dueDate: { type: Date, default: null },
  lastPaymentDate: { type: Date, default: null },
  reminderLastSent: { type: Date, default: null },
  reminderLastLevel: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const PaymentSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subscription', default: null },
  planId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentPlan', default: null },
  planName: { type: String, default: '' },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'ETB' },
  method: { type: String, default: '' },
  reference: { type: String, default: '' },
  senderName: { type: String, default: '' },
  senderPhone: { type: String, default: '' },
  receivedAt: { type: Date, default: null },
  coverPeriodStart: { type: Date, default: null },
  coverPeriodEnd: { type: Date, default: null },
  status: { type: String, enum: ['pending', 'verified', 'rejected'], default: 'pending' },
  // Provider checkout intent (TeleBirr / CBE Birr API).
  provider: { type: String, default: '' },
  providerIntentId: { type: String, default: '' },
  providerRef: { type: String, default: '' },
  paymentUrl: { type: String, default: '' },
  initiatedBy: { type: String, default: '' },
  initiatedAt: { type: Date, default: null },
  callbackData: { type: Object, default: {} },
  receipt: {
    filePath: { type: String, default: '' },
    fileName: { type: String, default: '' },
    rawText: { type: String, default: '' },
    extracted: { type: Object, default: {} }
  },
  verifiedBy: { type: String, default: '' },
  verifiedAt: { type: Date, default: null },
  notes: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

PaymentSchema.index({ schoolId: 1, status: 1, createdAt: 1 });

const AdminSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  username: { type: String, required: true },
  fullName: { type: String, required: true },
  email: { type: String, default: '' },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'academics', 'homeroom_teacher', 'subject_teacher', 'registrar', 'cafeteria_manager'], default: 'admin' },
  // Lets the school switch a staff account off without deleting it, so the
  // records that name the person (marks entered, attendance recorded, audit
  // trail) keep resolving to a real account. Defaults to true, which is also
  // what every document already in the collection reads back as, so existing
  // staff are unaffected and no backfill is required.
  isActive: { type: Boolean, default: true },
  // Why an account was switched off, shown on the staff list.
  inactiveReason: { type: String, default: '' },
  // The director can slim down their own sidebar by hiding either standalone
  // workspace. A missing value reads as visible, so existing directors are
  // unaffected and no backfill is required.
  workspaceVisibility: {
    academics: { type: Boolean, default: true },
    registrar: { type: Boolean, default: true }
  },
  homeroomGrade: { type: Number, default: null },
  homeroomSection: { type: String, default: null },
  isOnline: { type: Boolean, default: false },
  lastSeen: { type: Date, default: null },
  aiMemory: {
    name: { type: String, default: '' },
    job: { type: String, default: '' },
    hobbies: { type: String, default: '' },
    notes: { type: String, default: '' }
  },
  resetToken: { type: String, default: null },
  resetTokenExpiry: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
});
AdminSchema.index({ schoolId: 1, username: 1 }, { unique: true });

const SuperAdminSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  fullName: { type: String, default: '' },
  email: { type: String, default: '' },
  resetToken: { type: String, default: null },
  resetTokenExpiry: { type: Date, default: null },
  mustChangePassword: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now }
});
const StudentSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, required: true },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  passwordHash: { type: String, default: '' },
  sex: { type: String, enum: ['M', 'F'], default: 'M' },
  age: { type: Number, default: null },
  grade: { type: Number, required: true },
  section: { type: String, default: 'A' },
  stream: { type: String, default: null },
  profileImage: { type: String, default: '' },
  // The only thing the ID card's QR encodes. A random token rather than the
  // Mongo id, so a lost card can be reissued without touching anything else
  // and a printed code cannot be used to guess other records.
  // Sparse: existing students have no card until one is issued.
  cardCode: { type: String, default: null },
  // Kitchen flags. Surfaced at the meal station so a tray is never handed to a
  // student with a known allergy, and shown on the serving roster.
  // Defaulted rather than required, so existing students need no backfill.
  allergies: { type: [String], default: [] },
  diet: {
    type: String,
    enum: ['regular', 'vegetarian', 'vegan', 'halal', 'no-beef', 'no-pork', 'gluten-free', 'diabetic', 'other'],
    default: 'regular'
  },
  dietNote: { type: String, default: '' },
  faydaIdPath: { type: String, default: '' },
  // The Fayda number itself, not just the scan. faydaIdPath only holds the uploaded
  // image, so the number the applicant typed was collected by the wizard and then
  // discarded -- there was nowhere to put it. Kept beside the scan so both halves of
  // the ID stay together.
  faydaId: { type: String, default: '' },
  academicYear: { type: String, default: '' },
  email: { type: String, default: '' },
  // Contact number collected at registration. Absent here, so it was silently
  // stripped from both the wizard approval and registrar-entered students.
  phone: { type: String, default: '' },
  isVerified: { type: Boolean, default: false },
  isOnline: { type: Boolean, default: false },
  lastSeen: { type: Date, default: null },
  isSuspended: { type: Boolean, default: false },
  suspensionReason: { type: String, default: '' },
  discussionStatus: { type: String, enum: ['normal', 'suspended', 'banned'], default: 'normal' },
  discussionReason: { type: String, default: '' },
  // Behaviour/risk tracking. services/behavior.js writes these on save, but they
  // were missing here, so strict mode stripped them and every student read back
  // as "Safe". Analytics risk reporting depends on them being persisted.
  behaviorScore: { type: Number, default: 100, min: 0, max: 100 },
  riskLevel: { type: String, enum: ['Safe', 'Watch', 'High Risk', 'Critical'], default: 'Safe' },
  isPrivate: { type: Boolean, default: false },
  mustChangePassword: { type: Boolean, default: true },
  status: { type: String, enum: ['active', 'graduated', 'transferred', 'withdrawn', 'suspended', 'inactive'], default: 'active' },
  lastUpdated: { type: Date, default: Date.now },
  // Academic history
  previousSchool: {
    name: { type: String, default: '' },
    address: { type: String, default: '' },
    attendedFrom: { type: Date, default: null },
    attendedTo: { type: Date, default: null },
    leavingReason: { type: String, default: '' }
  },
  // Where the family lives. Collected by the wizard and the registrar's form;
  // before this subdoc existed those inputs were silently stripped by Mongoose
  // strict mode, so admissions had no way to record a home address.
  address: { type: AddressSubdoc, default: () => ({}) },
  emergencyContacts: { type: [EmergencyContactSubdoc], default: [] },
  // When this student joined the school and in which grade. Full admission
  // history beyond the first enrolment is maintained through academicHistory;
  // admissionDate is the single "started on" date every screen wants.
  admissionDate: { type: Date, default: null },
  admittedGrade: { type: Number, default: null },
  admissionNotes: { type: String, default: '' },
  // Append-only status trail, one entry per status change (see the subdoc
  // comment above). Defaulted so pre-existing students read back as-is.
  statusHistory: { type: [StatusHistoryEntrySubdoc], default: [] },
  // Password reset by email. Without these fields the reset flow silently wrote
  // nothing (Mongoose strict mode strips unknown paths), so student password
  // recovery could never work.
  resetToken: { type: String, default: null },
  resetTokenExpiry: { type: Date, default: null },
  medicalInfo: {
    allergies: { type: String, default: '' },
    medications: { type: String, default: '' },
    conditions: { type: String, default: '' },
    bloodType: { type: String, default: '' }
  },
  documents: {
    type: [StudentDocumentSubdoc],
    default: []
  },
  graduatedDate: { type: Date, default: null },
  transferredTo: { type: String, default: '' },
  withdrawnDate: { type: Date, default: null },
  transferReason: { type: String, default: '' },
  academicHistory: { type: [AcademicHistoryEntrySubdoc], default: [] }
});
StudentSchema.index({ schoolId: 1, studentId: 1 }, { unique: true });

// ---------------------------------------------------------------------------
// Student ID cards
// ---------------------------------------------------------------------------
// One row per physical card ever issued for a student. The card QR encodes only
// the card's signed `cardCode` (see utils/cardCode.js) -- a random, HMAC-signed
// token that resolves back to this row on scan and carries no personal data, so
// a printed or lost card names the student but reveals nothing about them and
// cannot be edited into someone else's code.
//
// Lifecycle: a student holds at most one live card. `kind` records how the row
// came to be -- original (first issue), renewal (validity extended on the same
// card), replacement (a fresh card printed because the old one was lost or
// damaged). `status` reflects whether the card can still be scanned: `active`,
// or terminal `revoked` / `expired`. `history` appends one entry per transition
// with the acting staff member's name, mirroring Student.statusHistory.
const CardHistoryEntrySubdoc = new mongoose.Schema({
  event: {
    type: String,
    enum: ['issued', 'renewed', 'replaced', 'revoked', 'expired'],
    required: true
  },
  at: { type: Date, default: Date.now, required: true },
  by: { type: String, default: '' },
  reason: { type: String, default: '' }
}, { _id: false });

const StudentCardSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  // Matches Student.studentId (the human-facing number), not the Mongo ObjectId.
  studentId: { type: String, ref: 'Student', required: true },
  // The signed token printed on the card. Unique within a school so a scan is a
  // single indexed lookup; the signature is verified again on every check.
  cardCode: { type: String, required: true },
  status: {
    type: String,
    enum: ['active', 'revoked', 'expired'],
    default: 'active'
  },
  kind: {
    type: String,
    enum: ['original', 'renewal', 'replacement'],
    default: 'original'
  },
  issuedAt: { type: Date, default: Date.now },
  // Cards are printed for a validity window (~10 months); renewal re-arms it.
  // null means "no expiry" (has to be set explicitly at issue time).
  expiresAt: { type: Date, default: null },
  issuedBy: { type: String, default: '' },
  reason: { type: String, default: '' },
  // The code this one replaced, so the printed set can show the line a
  // replacement came from. Null for original issues.
  previousCode: { type: String, default: null },
  history: { type: [CardHistoryEntrySubdoc], default: [] },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// A school scans by code, so the code lookup must be a single index hit.
StudentCardSchema.index({ schoolId: 1, cardCode: 1 }, { unique: true });
// At most one *live* card per student at a time: the partial filter leaves the
// constraint off the terminal rows so a student's card history stays readable.
StudentCardSchema.index(
  { schoolId: 1, studentId: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } }
);
// History lists are newest-first reads.
StudentCardSchema.index({ schoolId: 1, studentId: 1, createdAt: -1 });

const SubjectSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  name: { type: String, required: true },
  gradeLevel: { type: Number, required: true },
  stream: { type: String, default: null },
  isEes: { type: Boolean, default: false }
});

const TeacherAssignmentSchema = new mongoose.Schema({
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  assignmentType: { type: String, enum: ['subject', 'homeroom'], required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  gradeLevel: { type: Number, default: null },
  section: { type: String, default: null }
});

const MarkSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, ref: 'Student', required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
  // Effective score every reader consumes. Derived, never authored directly:
  //   manualScore != null  -> a teacher entered this, so it wins
  //   else examScore       -> computed from exams flagged includeInFinalMark
  //   else null            -> nothing recorded yet
  score: { type: Number, min: 0, max: 100, default: null },
  manualScore: { type: Number, min: 0, max: 100, default: null },
  examScore: { type: Number, min: 0, max: 100, default: null },
  // Which exams fed examScore, so the marks screen can show a breakdown.
  examContributors: {
    type: [{ examId: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam' }, title: String, score: Number, maxMarks: Number }],
    default: []
  },
  scoreSource: { type: String, enum: ['manual', 'exam', 'none'], default: 'none' },
  semester: { type: Number, enum: [1, 2], required: true },
  academicYear: { type: String, default: '' }
});
MarkSchema.index({ schoolId: 1, studentId: 1, subjectId: 1, semester: 1, academicYear: 1 }, { unique: true });

const PassRuleSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  grade: { type: Number, required: true },
  passMark: { type: Number, required: true, min: 0, max: 100 }
});

const ExamSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  title: { type: String, required: true },
  gradeLevel: { type: Number, required: true },
  durationMinutes: { type: Number, default: 30 },
  status: { type: String, enum: ['pending', 'active', 'closed'], default: 'pending' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  maxMarks: { type: Number, default: 10 },
  semester: { type: Number, enum: [1, 2], default: 1 },
  academicYear: { type: String, default: '' },
  // Whether this exam's result contributes to the student's final mark.
  // Set by the exam creator. Informational exams (false) never write to Mark.
  includeInFinalMark: { type: Boolean, default: true },
  // On-screen calculator for exams that need one (maths, physics, chemistry).
  // The creator decides whether it is offered at all; when it is, each student
  // must enter this exam's password to open it, so one student cannot simply
  // leave it unlocked for the next. Only the bcrypt hash is stored — nobody,
  // including the creator, can read the password back out of the database.
  calculatorEnabled: { type: Boolean, default: false },
  calculatorPasswordHash: { type: String, default: '' },
  // The password students must enter here to sit the paper at all. It is set by
  // the exam creator and told to the class at the exam center; nothing is ever
  // sent back to the client, so the only ways in are to have been given it or
  // to brute-force the bcrypt hash. Exams created before this feature land with
  // an empty value and start immediately (legacy behaviour); every exam created
  // from the current admin form carries one.
  examPasswordHash: { type: String, default: '' },
  // When the creator schedules the exam to open. Kept separate from
  // `startedAt` (set the moment it actually went live) so a late activation is
  // visible afterwards instead of overwriting the intended time.
  scheduledStart: { type: Date, default: null },
  startedAt: { type: Date, default: null },
  // When the exam stops accepting new sessions. Optional: without it the paper
  // stays open until a creator closes it by hand.
  scheduledEnd: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  resultsReleasedAt: { type: Date, default: null },
  // Background AI generation status (so generation survives navigation/refresh)
  aiGenerating: { type: Object, default: null },
  createdAt: { type: Date, default: Date.now }
});

// The exam document is serialized straight to the student in the exam-session
// response. Strip both hashes unconditionally rather than relying on every
// caller to remember, so neither the calculator secret nor the exam-entry
// password can leak through a new endpoint.
ExamSchema.set('toJSON', {
  transform(doc, ret) {
    delete ret.calculatorPasswordHash;
    delete ret.examPasswordHash;
    return ret;
  }
});

const ExamQuestionSchema = new mongoose.Schema({
  examId: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true },
  questionText: { type: String, required: true },
  questionType: { type: String, enum: ['mcq', 'text'], default: 'mcq' },
  options: { type: [String], default: [] },
  correctAnswer: { type: String, default: '' },
  points: { type: Number, default: 1 },
  // Set when this question was pulled out of the shared QuestionBank. Copied
  // rather than referenced, so editing a bank entry later cannot silently
  // change a paper students have already sat.
  bankQuestionId: { type: mongoose.Schema.Types.ObjectId, ref: 'QuestionBank', default: null },
  // Difficulty is recorded once results exist (see computeItemAnalytics), from
  // the observed correct rate, so it reflects how the class actually did.
  difficultyBand: { type: String, enum: ['', 'easy', 'medium', 'hard'], default: '' }
});
ExamQuestionSchema.index({ examId: 1 });

// A reusable pool of questions owned by a school. Exam authoring currently
// starts from a blank page every time, so a teacher writing a unit test each
// term retypes the same questions. These live here instead and are copied into
// an ExamQuestion when picked.
const QuestionBankSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  gradeLevel: { type: Number, default: null },
  academicYear: { type: String, default: '' },
  semester: { type: Number, enum: [1, 2], default: 1 },
  questionText: { type: String, required: true },
  questionType: { type: String, enum: ['mcq', 'text'], default: 'mcq' },
  options: { type: [String], default: [] },
  correctAnswer: { type: String, default: '' },
  points: { type: Number, default: 1 },
  // Author-declared, so a teacher can file questions before anyone has sat them.
  // Observed difficulty comes from exam analytics instead.
  declaredDifficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
  tags: { type: [String], default: [] },
  // Usage tracking: how many papers use this, and when it was last used. Drives
  // "rotate these stale questions" and keeps popular items visible in the UI.
  timesUsed: { type: Number, default: 0 },
  lastUsedAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});
// The bank browser filters by school + subject + grade and sorts by recency, so
// index that exact access pattern.
QuestionBankSchema.index({ schoolId: 1, subjectId: 1, gradeLevel: 1, createdAt: -1 });
QuestionBankSchema.index({ schoolId: 1, tags: 1 });

const ExamSessionSchema = new mongoose.Schema({
  examId: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', required: true },
  studentId: { type: String, required: true },
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  startTime: { type: Date, default: Date.now },
  endTime: { type: Date, required: true },
  status: { type: String, enum: ['in_progress', 'submitted', 'invalidated'], default: 'in_progress' },
  cheatFlags: { type: Number, default: 0 },
  cheatEvents: { type: [Object], default: [] },
  // Calculator state, kept separate from the proctoring counters above.
  // Using an allowed calculator is not cheating, so an unlock must never touch
  // cheatFlags — otherwise legitimate use would push a student towards the
  // 10-strike auto-submit. This is an audit trail for the invigilator only.
  calculatorUnlocked: { type: Boolean, default: false },
  calculatorUnlocks: { type: Number, default: 0 },
  // Wrong password guesses. Capped per session so the shared password cannot be
  // brute-forced, but it never counts as a violation either — a confused student
  // mistyping should not be punished, just locked out of the calculator.
  calculatorAttempts: { type: Number, default: 0 },
  calculatorLockedOut: { type: Boolean, default: false },
  calculatorEvents: { type: [Object], default: [] },
  activeElapsedSeconds: { type: Number, default: 0 },
  tempAnswers: { type: Object, default: null },
  score: { type: Number, default: null },
  createdAt: { type: Date, default: Date.now }
});

const ExamAnswerSchema = new mongoose.Schema({
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamSession', required: true },
  questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamQuestion', required: true },
  studentAnswer: { type: String, default: '' },
  isCorrect: { type: Boolean, default: false },
  pointsEarned: { type: Number, default: 0 }
});

const RoomSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  type: { type: String, enum: ['direct', 'group', 'channel'], required: true },
  name: { type: String, default: '' },
  description: { type: String, default: '' },
  avatar: { type: String, default: '' },
  creatorType: { type: String, enum: ['student', 'admin', 'parent'], default: 'student' },
  creatorId: { type: String, default: '' },
  isPublic: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const RoomParticipantSchema = new mongoose.Schema({
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', required: true },
  // 'parent' was missing here, so family accounts were structurally unable to
  // take part in any chat even though the communication matrix allows
  // Parent <-> Teacher and Parent <-> School Admin.
  userType: { type: String, enum: ['student', 'admin', 'parent'], required: true },
  userIdentifier: { type: String, required: true },
  role: { type: String, enum: ['owner', 'admin', 'member'], default: 'member' },
  joinedAt: { type: Date, default: Date.now }
});
RoomParticipantSchema.index({ roomId: 1, userType: 1, userIdentifier: 1 }, { unique: true });

const MessageSchema = new mongoose.Schema({
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', required: true },
  senderType: { type: String, enum: ['student', 'admin', 'parent', 'system'], default: 'student' },
  senderIdentifier: { type: String, required: true },
  content: { type: String, default: '' },
  mediaUrl: { type: String, default: '' },
  fileName: { type: String, default: '' },
  // 'voice' carries a recorded voice note, which needs a duration for the
  // player and is treated as media (not as text) by moderation.
  messageType: { type: String, enum: ['text', 'file', 'image', 'voice'], default: 'text' },
  durationSeconds: { type: Number, default: 0 },
  isFlagged: { type: Boolean, default: false },
  aiClassification: { type: String, default: '' },
  aiSeverity: { type: Number, default: 0 },
  isEdited: { type: Boolean, default: false },
  isDeleted: { type: Boolean, default: false },
  isRead: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const NotificationSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  type: { type: String, enum: ['ad', 'announcement', 'warning', 'system', 'exam', 'chat', 'assignment', 'grade', 'friend_request', 'media', 'behavior'], default: 'system' },
  title: { type: String, default: '' },
  targetStudent: { type: String, default: null },
  content: { type: String, required: true },
  // Who may receive this notification.
  recipientType: { type: String, enum: ['student', 'admin', 'all'], default: 'student' },
  // Empty string => group/broadcast (delivered via audiences). Non-empty => single recipient.
  recipientId: { type: String, default: '' },
  // Announcement target codes, e.g. all_students, grade_11, all_teachers,
  // homeroom_teachers, subject_teachers, admin. Used for group delivery.
  audiences: { type: [String], default: [] },
  // Per-recipient read tracking (user identifiers: studentId / admin _id).
  readBy: { type: [String], default: [] },
  // Optional attachment.
  filePath: { type: String, default: '' },
  fileName: { type: String, default: '' },
  // Optional in-app destination, so a notification can take the reader straight
  // to the screen the message is about.
  link: { type: String, default: '' },
  isRead: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const StudentWarningSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, required: true },
  level: { type: String, enum: ['Soft', 'Strict', 'Final', 'Admin Action'], default: 'Soft' },
  message: { type: String, required: true },
  reason: { type: String, default: '' },
  issuedBy: { type: String, default: 'AI' },
  isRead: { type: Boolean, default: false },
  sentAt: { type: Date, default: Date.now }
});

const BehaviorEventSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, required: true },
  eventType: { type: String, enum: ['chat_flag', 'exam_cheat', 'login', 'system', 'warning'], default: 'system' },
  impactScore: { type: Number, default: 0 },
  description: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

const ReportSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  type: { type: String, enum: ['chat_flag', 'cheat_flag'], required: true },
  targetId: { type: String, default: '' },
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', default: null },
  msgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
  details: { type: Object, default: {} },
  secureLinkToken: { type: String, required: true },
  adminViewed: { type: Boolean, default: false },
  viewedBy: { type: String, default: '' },
  viewedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
});

const AuditLogSchema = new mongoose.Schema({
  // Nullable: platform-level events (payment plan changes, billing runs) belong
  // to no single school. School-scoped queries filter on a real value, so a
  // null here never leaks into a school's trail.
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', default: null },
  actorType: { type: String, enum: ['admin', 'superadmin', 'system', 'ai'], default: 'system' },
  actorId: { type: String, default: '' },
  action: { type: String, required: true },
  targetType: { type: String, default: '' },
  targetId: { type: String, default: '' },
  details: { type: Object, default: {} },
  createdAt: { type: Date, default: Date.now }
});

const LearningResourceSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  source: { type: String, default: '' },
  fileName: { type: String, default: '' },
  filePath: { type: String, default: '' },
  fileType: { type: String, enum: ['book', 'document', 'video', 'audio', 'other'], default: 'document' },
  thumbnailPath: { type: String, default: '' },
  category: { type: String, enum: ['#books', '#videos', '#audios', '#documents', '#others'], default: '#documents' },
  uploadedByType: { type: String, enum: ['admin', 'student'], default: 'student' },
  uploadedById: { type: String, default: '' },
  uploaderName: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  viewCount: { type: Number, default: 0 },
  downloadCount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});

const ResourceReactionSchema = new mongoose.Schema({
  resourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'LearningResource', required: true },
  userType: { type: String, enum: ['student', 'admin'], default: 'student' },
  userId: { type: String, required: true },
  emoji: { type: String, default: '' }
});
ResourceReactionSchema.index({ resourceId: 1, userType: 1, userId: 1 }, { unique: true });

const ResourceCommentSchema = new mongoose.Schema({
  resourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'LearningResource', required: true },
  userType: { type: String, enum: ['student', 'admin'], default: 'student' },
  userId: { type: String, default: '' },
  commenterName: { type: String, default: '' },
  commenterImage: { type: String, default: '' },
  commentText: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

// Study plans generated by BnexusAI for a student. Persisted so a plan is never
// lost on refresh/navigation, and generation continues in the background even if
// the student leaves the page.
const StudyPlanSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, required: true },
  title: { type: String, default: '' },
  subjects: { type: Array, default: [] },
  days: { type: Number, default: 14 },
  difficulty: { type: String, default: 'medium' },
  html: { type: String, default: '' },
  status: { type: String, enum: ['generating', 'ready', 'failed'], default: 'generating' },
  error: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

// A self-test quiz the student asked BnexusAI to write for themselves: they pick
// a subject, a topic, a difficulty and how many questions they want, then answer
// it and get instant feedback. These are NEVER graded into Mark and never touch
// ExamSession — this is practice, so it cannot affect an official record.
const PracticeQuizQuestionSchema = new mongoose.Schema({
  questionText: { type: String, required: true },
  options: { type: [String], default: [] },
  // Index into `options`. Kept as an index rather than the text so grading cannot
  // be thrown off by a model that rewords the option in its explanation.
  correctIndex: { type: Number, default: 0 },
  explanation: { type: String, default: '' },
  points: { type: Number, default: 1 }
}, { _id: true });

const PracticeQuizSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, required: true },
  subject: { type: String, required: true },
  topic: { type: String, required: true },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
  questionCount: { type: Number, default: 5 },
  questions: { type: [PracticeQuizQuestionSchema], default: [] },
  // questionId -> the option index the student picked. Null/absent = skipped.
  answers: { type: [{ questionId: String, selectedIndex: Number, isCorrect: Boolean }], default: [] },
  score: { type: Number, default: null },
  totalPoints: { type: Number, default: 0 },
  percentage: { type: Number, default: null },
  status: { type: String, enum: ['generating', 'ready', 'completed', 'failed'], default: 'generating' },
  error: { type: String, default: '' },
  // Which AI provider actually answered, so the UI can be honest about it.
  provider: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  completedAt: { type: Date, default: null }
});
PracticeQuizSchema.index({ schoolId: 1, studentId: 1, createdAt: -1 });

// A practice quiz a teacher writes (by hand or with BnexusAI) and assigns to a
// grade, optionally narrowed to one section. Practice only: like the self-test
// it never writes a Mark and never creates an ExamSession, so it cannot change an
// official result. Each student's attempt is stored separately below.
const PracticeQuizAssignmentSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  title: { type: String, required: true },
  subject: { type: String, required: true },
  topic: { type: String, default: '' },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
  gradeLevel: { type: Number, required: true },
  // Empty string assigns to every section of the grade; a set value narrows it.
  section: { type: String, default: '' },
  questions: { type: [PracticeQuizQuestionSchema], default: [] },
  status: { type: String, enum: ['draft', 'generating', 'published', 'closed'], default: 'draft' },
  dueAt: { type: Date, default: null },
  // Background AI generation status, so generation survives navigation/refresh
  // the same way the self-test and exam generation do.
  aiGenerating: { type: Object, default: null },
  createdAt: { type: Date, default: Date.now },
  publishedAt: { type: Date, default: null }
});
PracticeQuizAssignmentSchema.index({ schoolId: 1, gradeLevel: 1, section: 1, status: 1 });

const PracticeQuizAttemptSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  assignmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'PracticeQuizAssignment', required: true },
  studentId: { type: String, required: true },
  answers: { type: [{ questionId: String, selectedIndex: Number, isCorrect: Boolean }], default: [] },
  score: { type: Number, default: 0 },
  totalPoints: { type: Number, default: 0 },
  percentage: { type: Number, default: 0 },
  startedAt: { type: Date, default: Date.now },
  completedAt: { type: Date, default: null }
});
// One attempt per student per assignment; a resubmit is rejected, not merged.
PracticeQuizAttemptSchema.index({ assignmentId: 1, studentId: 1 }, { unique: true });

// Exam-day timetable: when each paper is sat, where, and which portion of the
// syllabus it covers. Kept separate from the Exam because this is about the
// school day (date, time, room) rather than the paper's content. Maintained by
// the academic coordinator; students and the director read it.
const ExamScheduleSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', required: true },
  title: { type: String, required: true },
  subject: { type: String, default: '' },
  gradeLevel: { type: Number, required: true },
  date: { type: Date, required: true },
  // 24-hour 'HH:MM' strings. Kept as text, not dates, so "09:00" means the same
  // thing regardless of the server's timezone.
  startTime: { type: String, default: '' },
  endTime: { type: String, default: '' },
  room: { type: String, default: '' },
  // The portion of the syllabus the paper covers, by topic name or page range.
  portionStart: { type: String, default: '' },
  portionEnd: { type: String, default: '' },
  notes: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});
ExamScheduleSchema.index({ schoolId: 1, date: 1, gradeLevel: 1 });

// Rating: anonymous per-voter, per-target review. Holds one score per criterion
// (from the admin-defined criteria for that target type) plus an optional review
// note. Voter identity is NOT exposed to other students (anonymous voting).
// Admins and (for teachers) the rated teacher may inspect voterId / reviews.
const RatingSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  targetType: { type: String, enum: ['learningResource', 'teacher', 'subject', 'exam', 'service'], required: true },
  targetId: { type: String, required: true },
  voterType: { type: String, enum: ['student', 'admin'], default: 'student' },
  voterId: { type: String, required: true },
  criteria: { type: [{ name: String, score: Number }], default: [] },
  review: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});
RatingSchema.index({ schoolId: 1, targetType: 1, targetId: 1, voterId: 1 }, { unique: true });

// Admin-defined rating criteria per target type (e.g. teacher: "Teaching skill",
// "Finishing portion"; exam: "Compatibility", "Quality"). Students rate each
// active criterion; the system aggregates per-criterion and generalizes overall.
const RatingCriteriaSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  targetType: { type: String, enum: ['learningResource', 'teacher', 'subject', 'exam', 'service'], required: true },
  name: { type: String, required: true },
  active: { type: Boolean, default: true },
  order: { type: Number, default: 0 }
});
RatingCriteriaSchema.index({ schoolId: 1, targetType: 1, order: 1 });

// Classes (grades) the admin blocks from rating a given target type.
// One restriction doc per (school, targetType). Admin chooses WHAT to restrict
// (teachers, subjects, exams, services, learning resources) and WHICH grades.
const RatingRestrictionSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  targetType: { type: String, enum: ['learningResource', 'teacher', 'subject', 'exam', 'service'], required: true },
  excludedGrades: { type: [Number], default: [] }
});
RatingRestrictionSchema.index({ schoolId: 1, targetType: 1 }, { unique: true });

const DiscussionPostSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  authorType: { type: String, enum: ['student', 'admin'], default: 'student' },
  authorId: { type: String, required: true },
  authorName: { type: String, default: '' },
  authorImage: { type: String, default: '' },
  title: { type: String, required: true },
  body: { type: String, default: '' },
  mediaUrl: { type: String, default: '' },
  status: { type: String, enum: ['active', 'hidden', 'reported'], default: 'active' },
  reportCount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});

const DiscussionCommentSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  postId: { type: mongoose.Schema.Types.ObjectId, ref: 'DiscussionPost', required: true },
  authorType: { type: String, enum: ['student', 'admin'], default: 'student' },
  authorId: { type: String, required: true },
  authorName: { type: String, default: '' },
  authorImage: { type: String, default: '' },
  body: { type: String, required: true },
  status: { type: String, enum: ['active', 'hidden', 'reported'], default: 'active' },
  reportCount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});

const StudentVerificationSchema = new mongoose.Schema({
  studentId: { type: String, required: true },
  token: { type: String, required: true },
  verified: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const SchoolRequestSchema = new mongoose.Schema({
  schoolName: { type: String, required: true },
  contactName: { type: String, default: '' },
  contactEmail: { type: String, default: '' },
  region: { type: String, default: '' },
  adminUsername: { type: String, default: '' },
  adminFullName: { type: String, default: '' },
  message: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  adminPasswordHash: { type: String, default: '' },
  reviewedBy: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', default: null },
  createdAt: { type: Date, default: Date.now }
});

const AttendanceSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, required: true },
  date: { type: String, required: true },
  status: { type: String, enum: ['present', 'absent', 'late', 'excused', 'granted_leave', 'approved_absence'], default: 'present' },
  reason: { type: String, default: '' },
  recordedByType: { type: String, default: 'admin' },
  recordedById: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});
AttendanceSchema.index({ schoolId: 1, studentId: 1, date: 1 }, { unique: true });

// One row per student per meal per day. The unique index is what actually stops
// a double-serving: the check-and-insert in the route can race with itself when
// two serving points scan the same card at once, but the insert cannot succeed
// twice.
const MealRecordSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, required: true },
  // YYYY-MM-DD in the school's local time. Deliberately not toISOString(),
  // which is UTC and would file a 00:30 breakfast under the previous day.
  date: { type: String, required: true },
  mealType: { type: String, enum: ['breakfast', 'lunch', 'dinner'], required: true },
  servedAt: { type: Date, default: Date.now },
  recordedByType: { type: String, default: 'admin' },
  recordedById: { type: String, default: '' },
  // Set when a staff member served someone who had already been served.
  overrideCount: { type: Number, default: 0 },
  overriddenBy: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});
MealRecordSchema.index({ schoolId: 1, studentId: 1, date: 1, mealType: 1 }, { unique: true });
MealRecordSchema.index({ schoolId: 1, date: 1, mealType: 1 });

// What the kitchen plans to cook for one meal of one weekday. One document per
// (school, day, meal) so a week is exactly 21 slots and re-saving a slot
// overwrites it instead of stacking duplicate menus.
const MealMenuSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  // 1 = Monday ... 7 = Sunday, matching JS getDay() with Sunday folded to 7.
  dayOfWeek: { type: Number, min: 1, max: 7, required: true },
  mealType: { type: String, enum: ['breakfast', 'lunch', 'dinner'], required: true },
  items: { type: [String], default: [] },
  // Portions the kitchen intends to cook. Left at 0 the station falls back to
  // the number of students on roll.
  servingsTarget: { type: Number, default: 0 },
  servedFrom: { type: String, default: '' },
  servedUntil: { type: String, default: '' },
  note: { type: String, default: '' },
  updatedBy: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});
MealMenuSchema.index({ schoolId: 1, dayOfWeek: 1, mealType: 1 }, { unique: true });

const TimetableEntrySchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  gradeLevel: { type: Number, required: true },
  section: { type: String, default: '' },
  stream: { type: String, default: '' },
  day: { type: Number, required: true },
  period: { type: Number, required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  subjectName: { type: String, default: '' },
  teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
  teacherName: { type: String, default: '' },
  room: { type: String, default: '' }
});

const AssignmentSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', default: null },
  subjectName: { type: String, default: '' },
  gradeLevel: { type: Number, default: null },
  section: { type: String, default: '' },
  stream: { type: String, default: '' },
  dueDate: { type: Date, default: null },
  maxScore: { type: Number, default: 100 },
  filePath: { type: String, default: '' },
  fileName: { type: String, default: '' },
  assignedByType: { type: String, default: 'admin' },
  assignedById: { type: String, default: '' },
  assignedByName: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

const AssignmentSubmissionSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  assignmentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Assignment', required: true },
  studentId: { type: String, required: true },
  studentName: { type: String, default: '' },
  content: { type: String, default: '' },
  filePath: { type: String, default: '' },
  fileName: { type: String, default: '' },
  status: { type: String, enum: ['submitted', 'graded'], default: 'submitted' },
  score: { type: Number, default: null },
  feedback: { type: String, default: '' },
  submittedAt: { type: Date, default: Date.now }
});
AssignmentSubmissionSchema.index({ schoolId: 1, assignmentId: 1, studentId: 1 }, { unique: true });

const SchoolEventSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  date: { type: String, required: true },
  time: { type: String, default: '' },
  location: { type: String, default: '' },
  category: { type: String, default: 'general' },
  createdByType: { type: String, default: 'admin' },
  createdById: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

// ---------------- Family Portal: Parent accounts ----------------
// A parent belongs to one school and is linked to one or more students
// (`studentIds` = Student.studentId strings). Login portal 'parent'.
const ParentSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  username: { type: String, required: true },
  fullName: { type: String, required: true },
  passwordHash: { type: String, required: true },
  email: { type: String, default: '' },
  phone: { type: String, default: '' },
  age: { type: Number, default: null },
  faydaId: { type: String, default: '' },
  faydaIdPath: { type: String, default: '' },
  profileImage: { type: String, default: '' },
  occupation: { type: String, default: '' },
  studentIds: { type: [String], default: [] },
  mustChangePassword: { type: Boolean, default: true },
  isOnline: { type: Boolean, default: false },
  lastSeen: { type: Date, default: null },
  resetToken: { type: String, default: null },
  resetTokenExpiry: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now }
});
ParentSchema.index({ schoolId: 1, username: 1 }, { unique: true });

// ---------------- Student Registration wizard ----------------
// Multi-step public registration (step 1 student, step 2 parent, step 3 payment).
// Approved registrations generate Student + Parent accounts by the Registrar.
const RegistrationSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  step: { type: Number, default: 1 },
  status: { type: String, enum: ['incomplete', 'pending', 'approved', 'rejected'], default: 'incomplete' },
  studentInfo: {
    fullName: { type: String, default: '' },
    age: { type: Number, default: null },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    faydaId: { type: String, default: '' },
    faydaIdPath: { type: String, default: '' },
    photoPath: { type: String, default: '' },
    previousReportCardPath: { type: String, default: '' }
  },
  passwordHash: { type: String, default: '' },
  parentInfo: {
    fullName: { type: String, default: '' },
    age: { type: Number, default: null },
    phone: { type: String, default: '' },
    faydaId: { type: String, default: '' },
    faydaIdPath: { type: String, default: '' },
    photoPath: { type: String, default: '' },
    email: { type: String, default: '' },
    occupation: { type: String, default: '' }
  },
  payment: {
    // Never set from the client. The applicant can only submit a receipt, which
    // puts the payment into `pending_verification`; a registrar confirms it.
    paid: { type: Boolean, default: false },
    verified: { type: Boolean, default: false },
    verifiedBy: { type: String, default: '' },
    verifiedAt: { type: Date, default: null },
    required: { type: Boolean, default: true },
    amount: { type: Number, default: 0 },
    method: { type: String, default: '' },
    reference: { type: String, default: '' },
    receiptPath: { type: String, default: '' },
    receiptFileName: { type: String, default: '' },
    receiptRawText: { type: String, default: '' },
    receiptExtracted: { type: Object, default: {} },
    duplicate: { type: Boolean, default: false },
    duplicateOf: { type: String, default: '' }
  },
  grade: { type: Number, default: 9 },
  section: { type: String, default: 'A' },
  stream: { type: String, default: null },
  academicYear: { type: String, default: '' },
  reviewedBy: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: '' },
  generated: {
    studentId: { type: String, default: '' },
    studentUsername: { type: String, default: '' },
    parentUsername: { type: String, default: '' }
  },
  // Secret handed to the applicant when the wizard starts. The public wizard
  // endpoints (save progress, upload receipt, submit) are unauthenticated by
  // necessity â€” this token is what stops anyone else from editing a
  // registration they do not own.
  applicantToken: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});
RegistrationSchema.index({ schoolId: 1, createdAt: -1 });
RegistrationSchema.index({ 'payment.reference': 1 });
RegistrationSchema.index({ 'payment.receiptExtracted.reference': 1 });

// ---------------- Absence request workflow ----------------// A student submits an excused-absence request with optional medical card upload.
// The homeroom teacher approves/rejects; approval writes Attendance records.
const AbsenceRequestSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  // Empty for a staff request: a teacher or the registrar asking for leave has
  // no student on the form. Student requests always carry their id.
  studentId: { type: String, default: '' },
  // Every day the student was away, as YYYY-MM-DD.
  dates: { type: [String], required: true },
  // Inclusive bounds of `dates`, kept alongside for cheap range queries.
  fromDate: { type: String, default: '' },
  toDate: { type: String, default: '' },
  // 'leave' is what staff submit through /staff-request; a sick card is the
  // photo-backed student case. Omitting it made Mongoose reject every staff leave.
  type: { type: String, enum: ['sick_card', 'reason', 'leave'], default: 'reason' },
  reason: { type: String, default: '' },
  filePath: { type: String, default: '' },
  fileName: { type: String, default: '' },
  // 'pending'         -> waiting on a parent to countersign (optional step)
  // 'pending_approval'-> waiting on the homeroom teacher (the only decider)
  // 'approved'        -> attendance written as granted_leave
  // 'rejected'        -> closed, see staffRemarks/rejectionReason
  status: { type: String, enum: ['pending', 'pending_approval', 'approved', 'rejected'], default: 'pending_approval' },
  // 'admin' has to be listed alongside 'director': the director's session role is
// literally 'admin', and requestedBy is written straight from req.session.role,
// so without it a director's own request failed enum validation.
requestedBy: {
    type: String,
    enum: ['student', 'parent', 'registrar', 'academics', 'homeroom_teacher', 'subject_teacher', 'director', 'admin'],
    default: 'student'
  },
  requestedById: { type: String, default: '' },
  requestedByName: { type: String, default: '' },
  // The Admin account id of a staff requester, so the decision is attributed to
  // the person who actually asked rather than to their student id.
  staffRequesterId: { type: String, default: '' },
  // Which roles this request was addressed to, decided server-side from who asked:
  //   student/parent -> the homeroom teacher of the student + the academic office
  //   staff          -> the academic office + the director
  // The registrar can only ask; approving is never in this list for them.
  approverRoles: { type: [String], default: [] },
  // Set once one of the approver roles has answered, so a second approver in the
  // same list can see the outcome instead of deciding again.
  approverNotifiedAt: { type: Date, default: null },
  // Optional parent countersignature step.
  parentApproved: { type: Boolean, default: null },
  parentApprovedBy: { type: String, default: '' },
  parentApprovedAt: { type: Date, default: null },
  parentRemarks: { type: String, default: '' },
  // Homeroom teacher decision.
  approved: { type: Boolean, default: null },
  approvedBy: { type: String, default: '' },
  approvedByName: { type: String, default: '' },
  approvedAt: { type: Date, default: null },
  staffRemarks: { type: String, default: '' },
  reviewedBy: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});
AbsenceRequestSchema.index({ schoolId: 1, studentId: 1, createdAt: -1 });
AbsenceRequestSchema.index({ schoolId: 1, status: 1, createdAt: -1 });
AbsenceRequestSchema.index({ schoolId: 1, staffRequesterId: 1, createdAt: -1 });
// Who still has to answer this request. Every "my requests" list and every
// approval queue filters on it.
AbsenceRequestSchema.index({ schoolId: 1, approverRoles: 1, status: 1, createdAt: -1 });

// ---------------- Polls ----------------
// Admin-created polls (like Telegram polls): single or multiple choice, optional
// closing date, live vote counts visible to everyone in the school.
const PollSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  title: { type: String, required: true },
  options: { type: [String], required: true },
  multiple: { type: Boolean, default: false },
  closingDate: { type: Date, default: null },
  status: { type: String, enum: ['open', 'closed'], default: 'open' },
  createdByType: { type: String, default: 'admin' },
  createdById: { type: String, default: '' },
  createdByName: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

const PollVoteSchema = new mongoose.Schema({
  pollId: { type: mongoose.Schema.Types.ObjectId, ref: 'Poll', required: true },
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  voterType: { type: String, enum: ['student', 'parent', 'admin', 'registrar'], default: 'student' },
  voterId: { type: String, required: true },
  choices: { type: [Number], default: [] },
  createdAt: { type: Date, default: Date.now }
});
PollVoteSchema.index({ pollId: 1, voterType: 1, voterId: 1 }, { unique: true });

// ---------------- School payment settings ----------------
// How a school collects registration/admission payments from students.
// Configured by the Director; used by the public registration wizard.
const SchoolPaymentSettingsSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true, unique: true },
  mode: { type: String, enum: ['required', 'optional', 'free'], default: 'optional' },
  amount: { type: Number, default: 0 },
  currency: { type: String, default: 'ETB' },
  receiptRequired: { type: Boolean, default: true },
  accountNumber: { type: String, default: '' },
  mobileBanking: { type: String, default: '' },
  telebirr: { type: String, default: '' },
  cbeBirr: { type: String, default: '' },
  bankAccount: { type: String, default: '' },
// Live payment provider (Telebirr) merchant details for this school.
  merchantAppId: { type: String, default: '' },
  merchantShortcode: { type: String, default: '' },
  // Fee structures live embedded on School.feeStructures and are managed through
// /api/fee-structure; there is no standalone FeeStructure collection. This field
// used to declare `ref: 'FeeStructure'`, naming a model that has never existed,
// so any attempt to populate it could not resolve and any value written to it
// was a dangling reference.
//
// Held as plain strings rather than removed: the ids still point at the embedded
// School.feeStructures entries, so nothing is lost, and this type at least
// round-trips instead of being silently dropped. Callers wanting the structures
// themselves should read School.feeStructures.
  feeStructure: {
    type: [String],
    default: []
  },
  accountPrefix: { type: String, default: '' },
  updatedBy: { type: String, default: '' },
  updatedAt: { type: Date, default: Date.now }
});

// ---------------- Platform-wide settings ----------------
// SuperAdmin-owned: revenue share, trial, subscription pricing.
const PlatformSettingsSchema = new mongoose.Schema({
  key: { type: String, default: 'main', unique: true },
  revenueSharePct: { type: Number, default: 10 },
  deductionPct: { type: Number, default: 0 },
  trial: {
    durationDays: { type: Number, default: 14 },
    limits: { type: String, default: '' }
  },
  pricing: { type: [{ name: String, monthlyFee: Number, features: [String] }], default: [] },
  updatedAt: { type: Date, default: Date.now }
});

// ---------------- Family messaging ----------------
// One thread per student family: parents linked to the student, the student,
// the homeroom teacher(s), directors and registrars participate. Students of
// other families cannot access it, so student<->student is naturally excluded.
const FamilyMessageSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, required: true },
  senderType: { type: String, enum: ['parent', 'student', 'admin', 'registrar'], required: true },
  senderId: { type: String, required: true },
  senderName: { type: String, default: '' },
  content: { type: String, default: '' },
  isVoice: { type: Boolean, default: false },
  filePath: { type: String, default: '' },
  fileName: { type: String, default: '' },
  durationSeconds: { type: Number, default: 0 },
  readBy: { type: [String], default: [] },
  createdAt: { type: Date, default: Date.now }
});
FamilyMessageSchema.index({ schoolId: 1, studentId: 1, createdAt: -1 });

// ---------------- AI family reports ----------------
// Generated twice per academic year (semester 1 / 2) for the parent portal.
const FamilyReportSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: String, required: true },
  semester: { type: Number, enum: [1, 2], required: true },
  academicYear: { type: String, default: '' },
  status: { type: String, enum: ['generating', 'ready', 'failed'], default: 'generating' },
  html: { type: String, default: '' },
  error: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});
FamilyReportSchema.index({ schoolId: 1, studentId: 1, semester: 1, academicYear: 1 }, { unique: true });

// ---------------- Academic structure ----------------
// Academic year -> term -> semester hierarchy
const AcademicYearSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  name: { type: String, required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  isCurrent: { type: Boolean, default: false }
});
AcademicYearSchema.index({ schoolId: 1, isCurrent: 1 });
AcademicYearSchema.index({ schoolId: 1, startDate: -1 });

const TermSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
  name: { type: String, required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  order: { type: Number, default: 1 }
});
TermSchema.index({ schoolId: 1, academicYearId: 1, order: 1 });

const SemesterSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  termId: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  name: { type: String, required: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  order: { type: Number, default: 1 }
});
SemesterSchema.index({ schoolId: 1, termId: 1, order: 1 });

const GradeScaleSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  gradeLevel: { type: Number, required: true },
  gradeLetter: { type: String, required: true },
  minScore: { type: Number, required: true },
  maxScore: { type: Number, required: true },
  points: { type: Number, default: 0 },
  isPass: { type: Boolean, default: true },
  order: { type: Number, default: 0 }
});
GradeScaleSchema.index({ schoolId: 1, gradeLevel: 1 });
GradeScaleSchema.index({ schoolId: 1, gradeLevel: 1, order: 1 });

// ---------------- Student fee accounting ----------------
// A ledger document per student per academic period. Items are generated from
// the school's fee structure; payments are recorded against the account and
// applied to outstanding items first.
const StudentFeeItemSubdoc = new mongoose.Schema({
  name: { type: String, required: true },
  feeType: { type: String, enum: ['tuition', 'registration', 'examination', 'transport', 'library', 'other'], default: 'tuition' },
  amount: { type: Number, required: true },
  discountPct: { type: Number, default: 0 },
  dueDate: { type: Date, default: null },
  paidAmount: { type: Number, default: 0 }
}, { _id: true });

const StudentFeePaymentSubdoc = new mongoose.Schema({
  amount: { type: Number, required: true },
  method: { type: String, default: 'cash' },
  reference: { type: String, default: '' },
  note: { type: String, default: '' },
  receivedBy: { type: String, default: '' },
  receivedAt: { type: Date, default: Date.now }
}, { _id: true });

const StudentFeeAccountSchema = new mongoose.Schema({
  schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
  studentCode: { type: String, default: '' },
  studentName: { type: String, default: '' },
  grade: { type: Number, default: 0 },
  section: { type: String, default: '' },
  academicYear: { type: String, default: '' },
  periodLabel: { type: String, default: '' },
  items: { type: [StudentFeeItemSubdoc], default: [] },
  payments: { type: [StudentFeePaymentSubdoc], default: [] },
  updatedAt: { type: Date, default: Date.now }
});
StudentFeeAccountSchema.index({ schoolId: 1, studentId: 1 });
StudentFeeAccountSchema.index({ schoolId: 1, grade: 1, academicYear: 1 });

module.exports = {
  School: mongoose.model('School', SchoolSchema),
  AcademicYear: mongoose.model('AcademicYear', AcademicYearSchema),
  Term: mongoose.model('Term', TermSchema),
  Semester: mongoose.model('Semester', SemesterSchema),
  Class: mongoose.model('Class', ClassSchema),
  Department: mongoose.model('Department', DepartmentSchema),
  Classroom: mongoose.model('Classroom', ClassroomSchema),
  HomeroomAssignment: mongoose.model('HomeroomAssignment', HomeroomAssignmentSchema),
  GradeScale: mongoose.model('GradeScale', GradeScaleSchema),
  PaymentPlan: mongoose.model('PaymentPlan', PaymentPlanSchema),
  Subscription: mongoose.model('Subscription', SubscriptionSchema),
  Payment: mongoose.model('Payment', PaymentSchema),
  Admin: mongoose.model('Admin', AdminSchema),
  SuperAdmin: mongoose.model('SuperAdmin', SuperAdminSchema),
  Student: mongoose.model('Student', StudentSchema),
  Subject: mongoose.model('Subject', SubjectSchema),
  TeacherAssignment: mongoose.model('TeacherAssignment', TeacherAssignmentSchema),
  Mark: mongoose.model('Mark', MarkSchema),
  PassRule: mongoose.model('PassRule', PassRuleSchema),
  Exam: mongoose.model('Exam', ExamSchema),
  ExamQuestion: mongoose.model('ExamQuestion', ExamQuestionSchema),
  QuestionBank: mongoose.model('QuestionBank', QuestionBankSchema),
  ExamSession: mongoose.model('ExamSession', ExamSessionSchema),
  ExamAnswer: mongoose.model('ExamAnswer', ExamAnswerSchema),
  Room: mongoose.model('Room', RoomSchema),
  RoomParticipant: mongoose.model('RoomParticipant', RoomParticipantSchema),
  Message: mongoose.model('Message', MessageSchema),
  Notification: mongoose.model('Notification', NotificationSchema),
  StudentWarning: mongoose.model('StudentWarning', StudentWarningSchema),
  BehaviorEvent: mongoose.model('BehaviorEvent', BehaviorEventSchema),
  Report: mongoose.model('Report', ReportSchema),
  AuditLog: mongoose.model('AuditLog', AuditLogSchema),
  LearningResource: mongoose.model('LearningResource', LearningResourceSchema),
  ResourceReaction: mongoose.model('ResourceReaction', ResourceReactionSchema),
  ResourceComment: mongoose.model('ResourceComment', ResourceCommentSchema),
  StudyPlan: mongoose.model('StudyPlan', StudyPlanSchema),
  PracticeQuiz: mongoose.model('PracticeQuiz', PracticeQuizSchema),
  PracticeQuizAssignment: mongoose.model('PracticeQuizAssignment', PracticeQuizAssignmentSchema),
  PracticeQuizAttempt: mongoose.model('PracticeQuizAttempt', PracticeQuizAttemptSchema),
  ExamSchedule: mongoose.model('ExamSchedule', ExamScheduleSchema),
  Rating: mongoose.model('Rating', RatingSchema),
  RatingCriteria: mongoose.model('RatingCriteria', RatingCriteriaSchema),
  RatingRestriction: mongoose.model('RatingRestriction', RatingRestrictionSchema),
  DiscussionPost: mongoose.model('DiscussionPost', DiscussionPostSchema),
  DiscussionComment: mongoose.model('DiscussionComment', DiscussionCommentSchema),
  StudentVerification: mongoose.model('StudentVerification', StudentVerificationSchema),
  SchoolRequest: mongoose.model('SchoolRequest', SchoolRequestSchema),
  Attendance: mongoose.model('Attendance', AttendanceSchema),
  MealRecord: mongoose.model('MealRecord', MealRecordSchema),
  MealMenu: mongoose.model('MealMenu', MealMenuSchema),
  TimetableEntry: mongoose.model('TimetableEntry', TimetableEntrySchema),
  Assignment: mongoose.model('Assignment', AssignmentSchema),
  AssignmentSubmission: mongoose.model('AssignmentSubmission', AssignmentSubmissionSchema),
  SchoolEvent: mongoose.model('SchoolEvent', SchoolEventSchema),
  Parent: mongoose.model('Parent', ParentSchema),
  Registration: mongoose.model('Registration', RegistrationSchema),
  AbsenceRequest: mongoose.model('AbsenceRequest', AbsenceRequestSchema),
  Poll: mongoose.model('Poll', PollSchema),
  PollVote: mongoose.model('PollVote', PollVoteSchema),
  SchoolPaymentSettings: mongoose.model('SchoolPaymentSettings', SchoolPaymentSettingsSchema),
  PlatformSettings: mongoose.model('PlatformSettings', PlatformSettingsSchema),
  FamilyMessage: mongoose.model('FamilyMessage', FamilyMessageSchema),
  FamilyReport: mongoose.model('FamilyReport', FamilyReportSchema),
  StudentFeeAccount: mongoose.model('StudentFeeAccount', StudentFeeAccountSchema),
  StudentCard: mongoose.model('StudentCard', StudentCardSchema)
};
