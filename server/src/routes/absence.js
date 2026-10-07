const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { AbsenceRequest, Student, Attendance, TeacherAssignment, Admin } = require('../models');
const { requireStudent, requireParent, requireAdmin, isDirector, isHomeroomTeacher } = require('../middleware/auth');
const { logAudit } = require('../services/audit');

const { notifyStudents, notifyParents, notifyAdmins, notifyAdminRoles } = require('../ws');
const { PHOTO_MB, MB_TO_BYTES, describeUploadError } = require('../utils/uploadLimits');

// Sick card file upload config
const SICK_CARD_DIR = path.resolve(__dirname, '..', '..', 'uploads', 'absence');
fs.mkdirSync(SICK_CARD_DIR, { recursive: true });
const sickStorage = multer.diskStorage({
  destination: SICK_CARD_DIR,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, `sick_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
  }
});
const sickUpload = multer({
  storage: sickStorage,
  limits: { fileSize: MB_TO_BYTES(PHOTO_MB) },
  fileFilter: (req, file, cb) => {
    if (!String(file.mimetype || '').startsWith('image/')) return cb(new Error('Only image files are allowed'));
    cb(null, true);
  }
});

function toDateStr(d) {
  return new Date(d).toISOString().slice(0, 10);
}

function parseDates(fromDate, toDate) {
  const from = fromDate ? new Date(fromDate) : null;
  const to = toDate ? new Date(toDate) : from;
  if (!from || isNaN(from)) return null;
  if (!to || isNaN(to)) return null;
  if (to < from) return null;
  return { from: toDateStr(from), to: toDateStr(to) };
}

function dayRange(from, to) {
  const out = [];
  const d = new Date(from);
  const end = new Date(to);
  while (d <= end) {
    out.push(toDateStr(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

async function findRequest(req, id) {
  return AbsenceRequest.findOne({ _id: id, schoolId: req.session.school_id });
}

// Who has to answer a request. Fixed on the server so a request can never be
// addressed to nobody, and so the same request always reaches the same desks:
//
//   a student's request -> the homeroom teacher(s) of that student's own class
//                          plus the academic office
//   a staff request     -> the academic office plus the director
//
// The registrar can raise a request but is deliberately never an approver: the
// registrar asks the director and the academic office for permission, it does not
// hand permission out.
//
// The academic office is itself a requester, so a request the academic office
// raises can never be approved by the academic office. It goes straight to the
// director, the only desk left. Routing it through `['academics','admin']` and
// then filtering self-approval on the decision endpoint was restart-proof but
// leaky: the request appeared in the academics queue with an Approve button even
// though the click was always rejected. Addressing it only to the director keeps
// it out of the academics inbox entirely.
function approverRolesFor(requesterRole, isStudentRequest) {
  if (isStudentRequest) return ['homeroom_teacher', 'academics'];
  if (requesterRole === 'director' || requesterRole === 'admin') return ['academics'];
  if (requesterRole === 'academics') return ['admin'];
  return ['academics', 'admin'];
}

function absenceLabel(type) {
  return type === 'sick_card' ? 'Sick card' : 'Absence reason';
}

// Tell someone exactly which desk owns the request, so a refused approver knows
// where to send it rather than just being told "no".
function deniedMessage(request) {
  const who = (request.approverRoles || []).map(r => ({
    academics: 'the academic office',
    admin: 'the director',
    homeroom_teacher: "the student's homeroom teacher"
  }[r] || r)).join(' and ');
  const subject = request.studentId
    ? `This absence request can only be approved by ${who}.`
    : `This staff request can only be approved by ${who}.`;
  return `${subject} Your account can view it but not decide.`;
}

// The workspace each approver role works in, so a notification link lands on a
// screen that account can actually open.
function requesterLinkFor(role) {
  if (role === 'academics') return '/academics/absence';
  return '/admin/absence';
}

// A notification row for one staff member. The WS push alone is not enough: the
// approver may have no tab open, and a request nobody is told about is a request
// that never gets answered.
async function createAdminNotification(schoolId, adminId, title, content, link) {
  if (!adminId) return;
  try {
    const { Notification } = require('../models');
    await Notification.create({
      schoolId, type: 'system', recipientType: 'admin',
      recipientId: String(adminId), title, content, link
    });
  } catch (err) {
    console.error('[absence.js] notification failed:', err.message);
  }
}

// Student creates a sick card or absence reason request.
// By default it goes straight to `pending_approval` (the homeroom teacher is the
// only decider). Pass `requireParentApproval` to insert an optional parent
// countersignature step first.
// Deliver a student request to the two desks that own the decision: the homeroom
// teacher(s) of this student's own class, and the academic office. The previous
// code built a `targetTeachers` array and handed it to notifyAdmins as if it were
// one admin id, so the lookup missed and the request was pushed to nobody.
async function notifyStudentApprovers(request, student, title, subtitle) {
  const schoolId = request.schoolId;
  const payload = { type: 'absence_request', requestId: String(request._id), title, isStaffRequest: false };

  const hroomAssignments = await TeacherAssignment.find({
    schoolId, assignmentType: 'homeroom',
    gradeLevel: student.grade, section: student.section || null
  });
  const hroomIds = [...new Set(hroomAssignments.map(a => String(a.adminId)))];
  for (const id of hroomIds) {
    notifyAdmins(schoolId, payload, id);
    await createAdminNotification(schoolId, id, title, subtitle, '/admin/absence');
  }
  await notifyAdminRoles(schoolId, ['academics'], payload, {
    title,
    content: subtitle,
    link: requesterLinkFor('academics')
  });
  return hroomIds.length;
}

router.post('/', requireStudent, sickUpload.single('sickCard'), async (req, res) => {
  try {
    const { type, fromDate, toDate, reason, requireParentApproval } = req.body;
    if (!['sick_card', 'reason'].includes(type)) return res.status(400).json({ error: 'Type must be sick_card or reason.' });
    const range = parseDates(fromDate, toDate);
    if (!range) return res.status(400).json({ error: 'Valid fromDate/toDate are required (to must not be before from).' });
    if (!reason || !reason.trim()) return res.status(400).json({ error: 'Reason is required.' });
    if (type === 'sick_card' && !req.file) return res.status(400).json({ error: 'Attach the medical/sick card image.' });

    const student = await Student.findOne({ schoolId: req.session.school_id, studentId: req.session.student_id }).select('grade section firstName lastName');
    if (!student) return res.status(404).json({ error: 'Student record not found.' });

    // A sick card must be uploaded, a written reason may stand on its own.
    const dates = dayRange(range.from, range.to);
    const needsParent = requireParentApproval === true || requireParentApproval === 'true';

    const request = await AbsenceRequest.create({
      schoolId: req.session.school_id,
      studentId: req.session.student_id,
      dates,
      fromDate: range.from,
      toDate: range.to,
      type,
      reason: reason.trim(),
      filePath: req.file ? `/uploads/absence/${req.file.filename}` : '',
      fileName: req.file ? req.file.originalname : '',
      requestedBy: 'student',
      requestedById: req.session.student_id,
      requestedByName: `${student.firstName || ''} ${student.lastName || ''}`.trim(),
      approverRoles: approverRolesFor('student', true),
      status: needsParent ? 'pending' : 'pending_approval'
    });

    // Deliver to the two desks that own the decision: the homeroom teacher(s) of
    // this student's own class, and the academic office. The previous code built
    // a `targetTeachers` array and handed it to notifyAdmins as if it were one
    // admin id, so the lookup missed and the request was pushed to nobody.
    if (!needsParent) {
      const label = absenceLabel(type);
      const title = `${label} from ${student.firstName} ${student.lastName} (${range.from} → ${range.to})`;
      await notifyStudentApprovers(
        request,
        student,
        title,
        `${student.firstName} ${student.lastName} needs a ${label.toLowerCase()} decision.`
      );
    }

    res.json({ request });
  } catch (err) {
    console.error('[absence.js] create', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Parent approves/rejects (kept for backward compatibility with existing requests).
router.post('/:id/parent-decision', requireParent, async (req, res) => {
  try {
    const request = await findRequest(req, req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found.' });
    if (!(req.parent.studentIds || []).includes(request.studentId)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    const decision = req.body.decision === 'approve' ? 'approve' : (req.body.decision === 'reject' ? 'reject' : null);
    if (!decision) return res.status(400).json({ error: 'Decision must be approve or reject.' });
    if (request.status !== 'pending') return res.status(400).json({ error: 'This request is no longer awaiting parent approval.' });

    request.parentApproved = decision === 'approve';
    request.parentApprovedBy = req.parent.username;
    request.parentApprovedAt = new Date();
    request.status = decision === 'approve' ? 'pending_approval' : 'rejected';
    request.parentRemarks = req.body.remarks || '';
    await request.save();

    const msg = {
      type: 'absence_request', studentId: request.studentId,
      title: decision === 'approve'
        ? `Your ${request.type === 'sick_card' ? 'sick card' : 'absence'} request (${request.fromDate} → ${request.toDate}) was approved by your parent. Waiting for school approval.`
        : `Your ${request.type === 'sick_card' ? 'sick card' : 'absence'} request (${request.fromDate} → ${request.toDate}) was declined by your parent.`,
      requestId: String(request._id)
    };
    notifyStudents(req.session.school_id, msg, request.studentId);
    if (decision === 'approve') {
      // Once the parent signs off the request genuinely needs a school decision, so
      // it goes to the same two desks as the original submission. This used to call
      // notifyAdmins with no target, which pushed it to every teacher in the school,
      // including the ones with no connection to this student.
      const student = await Student.findById(request.studentId);
      const who = `${request.requestedByName || 'A student'} (${request.fromDate} → ${request.toDate})`;
      if (student) {
        await notifyStudentApprovers(request, student, `Absence approved by parent: ${who}`, `${who} is now waiting on school approval.`);
      } else {
        // Student record gone; the academic office can still look it up by id.
        await notifyAdminRoles(req.session.school_id, ['academics'], { ...msg, subtitle: 'pending final approval' }, {
          title: `Absence approved by parent: ${who}`,
          content: `${who} is now waiting on school approval.`,
          link: requesterLinkFor('academics')
        });
      }
    }

    res.json({ request });
  } catch (err) {
    console.error('[absence.js] parent-decision', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// A staff member (teacher, academic coordinator, registrar) asks for leave or
// absence on their own behalf. There was no endpoint for this at all before, so a
// teacher who was going to be away had no way to tell anyone.
//
// This route only ever *asks*. It records who must answer and notifies them; it
// never approves anything, which is what keeps the registrar's Leave & Absence
// screen a request box rather than a permission button.
router.post('/staff-request', requireAdmin, sickUpload.single('sickCard'), async (req, res) => {
  try {
    const { type, fromDate, toDate, reason } = req.body;
    if (!['sick_card', 'reason', 'leave'].includes(type)) {
      return res.status(400).json({ error: 'Type must be sick_card, reason or leave.' });
    }
    const range = parseDates(fromDate, toDate);
    if (!range) return res.status(400).json({ error: 'Valid fromDate/toDate are required (to must not be before from).' });
    if (!reason || !reason.trim()) return res.status(400).json({ error: 'Reason is required.' });
    if (type === 'sick_card' && !req.file) return res.status(400).json({ error: 'Attach the medical/sick card image.' });

    const requesterRole = req.session.role;
    const account = await Admin.findById(req.session.admin_id).select('fullName role');
    if (!account) return res.status(404).json({ error: 'Staff account not found.' });

    const request = await AbsenceRequest.create({
      schoolId: req.session.school_id,
      studentId: '',
      dates: dayRange(range.from, range.to),
      fromDate: range.from,
      toDate: range.to,
      type,
      reason: reason.trim(),
      filePath: req.file ? `/uploads/absence/${req.file.filename}` : '',
      fileName: req.file ? req.file.originalname : '',
      requestedBy: requesterRole,
      requestedById: String(req.session.admin_id),
      requestedByName: account.fullName || '',
      staffRequesterId: String(req.session.admin_id),
      approverRoles: approverRolesFor(requesterRole, false),
      status: 'pending_approval'
    });

    const label = type === 'leave' ? 'Leave' : absenceLabel(type);
    const title = `${label} request from ${account.fullName} (${range.from} → ${range.to})`;
    const payload = { type: 'absence_request', requestId: String(request._id), title, isStaffRequest: true };

    await notifyAdminRoles(req.session.school_id, request.approverRoles, payload, {
      title,
      content: `${account.fullName} (${requesterRole.replace(/_/g, ' ')}) asked for ${label.toLowerCase()}.`,
      link: requesterLinkFor(request.approverRoles.includes('academics') ? 'academics' : 'admin')
    });

    await logAudit({
      schoolId: req.session.school_id, actorType: requesterRole, actorId: req.session.admin_id,
      action: 'absence_request', targetType: 'absenceRequest', targetId: String(request._id),
      details: { from: range.from, to: range.to, approverRoles: request.approverRoles }
    });

    res.json({ request });
  } catch (err) {
    console.error('[absence.js] staff-request', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// The signed-in staff member's own requests. Separate from /all so a teacher sees
// what they asked for without being handed the whole school's queue.
router.get('/my-requests', requireAdmin, async (req, res) => {
  try {
    const requests = await AbsenceRequest.find({
      schoolId: req.session.school_id,
      staffRequesterId: String(req.session.admin_id)
    }).sort({ createdAt: -1 }).limit(200);
    res.json({ requests });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// Check if staff can decide on a request.
//
// The rule is read off the request itself (`approverRoles`, stamped server-side
// when it was raised) rather than from the decider's role alone:
//   student request -> homeroom teacher of that student's class, academic office
//   staff request   -> academic office, director
// The director is therefore read-only on student requests, exactly as before,
// while still owning staff requests. A homeroom teacher still has to actually
// teach the class: the role alone is not enough.
//
// Nobody can approve their own request, even if their role is an approver for
// that queue. Without this gate the academic office could walk straight past the
// role-based routing and sign its own leave.
async function canStaffDecide(req, request) {
  if (request.staffRequesterId && request.staffRequesterId === String(req.session.admin_id)) return false;
  const role = req.session.role;
  if (!(request.approverRoles || []).includes(role)) return false;
  if (role === 'academics' || isDirector(req.session)) return true;
  if (!isHomeroomTeacher(req.session)) return false;
  if (!request.studentId) return false;
  const student = await Student.findOne({ schoolId: req.session.school_id, studentId: request.studentId }).select('grade section');
  if (!student) return false;
  const assignment = await TeacherAssignment.findOne({
    schoolId: req.session.school_id, adminId: req.session.admin_id,
    assignmentType: 'homeroom', gradeLevel: student.grade, section: student.section || null
  });
  return !!assignment;
}

// Final decision on a request. Whoever the request was addressed to may answer;
// the outcome is recorded once and both requester and co-approvers are told.
router.post('/:id/decision', requireAdmin, async (req, res) => {
  try {
    const request = await findRequest(req, req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found.' });
    const decision = req.body.decision === 'approve' ? 'approve' : 'reject';
    if (request.status !== 'pending_approval') {
      return res.status(400).json({ error: 'Only pending requests can be decided. Status: ' + request.status });
    }
    if (!(await canStaffDecide(req, request))) {
      return res.status(403).json({ error: deniedMessage(request) });
    }

    request.approved = decision === 'approve';
    request.approvedBy = String(req.session.admin_id);
    request.approvedByName = req.session.full_name || '';
    request.approvedAt = new Date();
    request.reviewedBy = String(req.session.admin_id);
    request.reviewedAt = new Date();
    request.rejectionReason = decision === 'reject' ? (req.body.remarks || '') : '';
    request.status = decision === 'approve' ? 'approved' : 'rejected';
    request.staffRemarks = req.body.remarks || '';
    await request.save();

    const label = request.type === 'sick_card' ? 'sick card' : (request.type === 'leave' ? 'leave' : 'absence');
    const outcome = decision === 'approve'
      ? `Your ${label} request (${request.fromDate} → ${request.toDate}) was approved by ${request.approvedByName}.${request.studentId ? ' It is marked as granted leave.' : ''}`
      : `Your ${label} request (${request.fromDate} → ${request.toDate}) was declined by ${request.approvedByName}.${request.staffRemarks ? ' Reason: ' + request.staffRemarks : ''}`;
    const msg = {
      type: 'absence_request',
      title: outcome,
      requestId: String(request._id),
      isStaffRequest: !request.studentId,
      status: request.status
    };

    // Tell the requester, then tell the co-approvers so the other desk that was
    // asked sees the outcome instead of opening a request that is already closed.
    if (request.studentId) {
      notifyStudents(req.session.school_id, msg, request.studentId);
    } else if (request.staffRequesterId) {
      notifyAdmins(req.session.school_id, msg, request.staffRequesterId);
      await createAdminNotification(
        req.session.school_id, request.staffRequesterId,
        decision === 'approve' ? 'Leave approved' : 'Leave declined',
        outcome,
        request.requestedBy === 'registrar' ? '/registrar/absence' : '/admin/absence'
      );
    }
    notifyAdminRoles(
      req.session.school_id,
      (request.approverRoles || []).filter(r => r !== req.session.role),
      { type: 'absence_request', requestId: String(request._id), title: `Decided: ${outcome}`, status: request.status, isStaffRequest: !request.studentId },
      { title: 'Request decided', content: outcome, link: requesterLinkFor('academics') }
    ).catch(() => {});

    // When approved, write granted_leave attendance entries for the range. Only
    // student requests touch attendance: Attendance is keyed by studentId, so a
    // teacher's approved leave has nowhere to be written.
    if (decision === 'approve' && request.studentId) {
      const dates = (request.dates && request.dates.length)
        ? request.dates
        : dayRange(request.fromDate, request.toDate);
      const ops = dates.map(d => ({
        updateOne: {
          filter: { schoolId: req.session.school_id, studentId: request.studentId, date: d },
          update: { $set: { schoolId: req.session.school_id, studentId: request.studentId, date: d, status: 'granted_leave', reason: `Approved ${request.type}: ${request.reason}`, recordedByType: req.session.role, recordedById: request.approvedBy || '' } },
          upsert: true
        }
      }));
      if (ops.length) await Attendance.bulkWrite(ops);
      const { Parent } = require('../models');
      const parents = await Parent.find({ schoolId: req.session.school_id, studentIds: request.studentId });
      parents.forEach(p => notifyParents(req.session.school_id, msg, p.username));
    }

    await logAudit({
      schoolId: req.session.school_id, actorType: req.session.role, actorId: req.session.admin_id,
      action: `absence_${decision}`, targetType: 'absenceRequest', targetId: String(request._id),
      details: { studentId: request.studentId, from: request.fromDate, to: request.toDate, staffRequest: !request.studentId }
    });
    res.json({ request });
  } catch (err) {
    console.error('[absence.js] decision', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Student's own requests.
router.get('/my', requireStudent, async (req, res) => {
  try {
    const requests = await AbsenceRequest.find({ schoolId: req.session.school_id, studentId: req.session.student_id }).sort({ createdAt: -1 });
    res.json({ requests });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// Requests linked to a parent's children.
router.get('/family', requireParent, async (req, res) => {
  try {
    const ids = req.parent.studentIds || [];
    const requests = await AbsenceRequest.find({ schoolId: req.session.school_id, studentId: { $in: ids } }).sort({ createdAt: -1 });
    const students = await Student.find({ schoolId: req.session.school_id, studentId: { $in: ids } }).select('firstName lastName studentId grade');
    const sMap = {};
    students.forEach(s => { sMap[s.studentId] = `${s.firstName} ${s.lastName}`; });
    res.json({ requests: requests.map(r => ({ ...r.toObject(), studentName: sMap[r.studentId] || r.studentId })) });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// All requests for staff (filterable). Scope is enforced at decision time by
// canStaffDecide, and each row carries the roles it is addressed to so a screen
// can label the queue instead of guessing from the status alone.
router.get('/all', requireAdmin, async (req, res) => {
  try {
    const filter = { schoolId: req.session.school_id };
    if (req.query.status) filter.status = req.query.status;
    if (req.query.scope === 'mine') filter.staffRequesterId = String(req.session.admin_id);
    // A registrar only ever sees its own requests plus the student queue it is
    // allowed to read; it is not handed other people's staff requests.
    if (req.query.scope === 'incoming') filter.approverRoles = req.session.role;
    // Enforced on the default (unscoped) read too, otherwise the comment above was a
    // lie: any registrar opening the queue saw every teacher's leave request.
    else if (req.session.role === 'registrar') {
      filter.$or = [
        { staffRequesterId: String(req.session.admin_id) },
        { requestedBy: 'student' }
      ];
    }
    const requests = await AbsenceRequest.find(filter).sort({ createdAt: -1 }).limit(200);
    const ids = [...new Set(requests.map(r => r.studentId).filter(Boolean))];
    const students = ids.length
      ? await Student.find({ schoolId: req.session.school_id, studentId: { $in: ids } }).select('firstName lastName studentId grade section stream')
      : [];
    const sMap = {};
    students.forEach(s => { sMap[s.studentId] = s; });

    // A homeroom teacher is only an approver for their own class. canStaffDecide
    // already enforces that on the decision endpoint, but without it here the queue
    // rendered Approve/Decline buttons for other classes' students that were then
    // rejected on click, so the flag is resolved from the same rule.
    let hroomScope = null;
    if (req.session.role === 'homeroom_teacher') {
      const assign = await TeacherAssignment.findOne({
        schoolId: req.session.school_id,
        adminId: req.session.admin_id,
        assignmentType: 'homeroom'
      });
      hroomScope = assign ? { gradeLevel: assign.gradeLevel, section: assign.section || null } : { none: true };
    }

    res.json({
      requests: requests.map(r => {
        const s = sMap[r.studentId];
        const isApprover = (r.approverRoles || []).includes(req.session.role);
        const isSelf = r.staffRequesterId && r.staffRequesterId === String(req.session.admin_id);
        let canDecide = !isSelf && isApprover && r.status === 'pending_approval';
        if (canDecide && hroomScope) {
          if (hroomScope.none || !s) canDecide = false;
          else if (String(s.grade) !== String(hroomScope.gradeLevel)) canDecide = false;
          else if (hroomScope.section && s.section && String(s.section) !== String(hroomScope.section)) canDecide = false;
        }
        return {
          ...r.toObject(),
          studentName: s ? `${s.firstName} ${s.lastName}` : (r.requestedByName || r.studentId || ''),
          grade: s ? s.grade : null,
          section: s ? s.section : '',
          // A staff row has no student on it, so the table needs the requester's
          // job title to stay readable.
          requesterRole: r.requestedBy,
          isStaffRequest: !r.studentId,
          canDecide
        };
      })
    });
  } catch  {
    res.status(500).json({ error: 'Server error' });
  }
});

// A sick card that is too large or the wrong type fails inside multer, before the
  // route handler and its try/catch, so it needs its own translation.
router.use((err, req, res, next) => {
  const uploadError = describeUploadError(err, PHOTO_MB);
  if (!uploadError) return next(err);
  res.status(413).json({ error: uploadError });
});

module.exports = router;
