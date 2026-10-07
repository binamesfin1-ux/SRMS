const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { School, Admin, Student, SuperAdmin, Parent, BehaviorEvent } = require('../models');
const { signToken, requireSuperAdmin } = require('../middleware/auth');
const { requireStudentActive, requireParent, getToken, verifyToken } = require('../middleware/auth');
const { generateWsToken } = require('../utils/tokens');
const { sendResetEmail } = require('../utils/mailer');
// These must be the configured limiters, not the factory. Importing the factory
// by default meant every route silently fell back to a fresh per-path limiter.
const { loginLimiter, resetLimiter, passwordChangeLimiter, resetLoginLimiter } = require('../middleware/rateLimit');
const { schoolIsPremium } = require('../services/premium');

// If the student has an exam currently in progress, return its exam id so the
// client can take them straight back to the exam after login (e.g. after a
// power failure mid-exam). Returns null when there is none.
async function getResumeExamId(schoolId, studentId) {
  try {
    const { ExamSession } = require('../models');
    const session = await ExamSession.findOne({ schoolId, studentId, status: 'in_progress' }).sort({ startTime: -1 });
    if (!session) return null;
    return String(session.examId);
  } catch  {
    return null;
  }
}

// The director's per-workspace visibility preference. A missing value means
// "visible", so accounts created before this field existed read as on.
function workspaceVisibilityOf(admin) {
  return {
    academics: admin?.workspaceVisibility?.academics !== false,
    registrar: admin?.workspaceVisibility?.registrar !== false
  };
}

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/'
};

function setTokenCookie(res, token) {
  res.cookie('token', token, { ...COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 });
}

// Must mirror setTokenCookie exactly or the browser will not remove the cookie.
function clearTokenCookie(res) {
  res.clearCookie('token', COOKIE_OPTIONS);
}

// Where a staff account lands after signing in. The role is stored on the Admin
// document, so promoting someone to registrar (or moving them between teacher
// and home-room teacher) changes their landing page with no other change: the
// same credentials simply open a different workspace.
function staffLandingFor(role) {
  switch (role) {
    case 'registrar': return '/registrar';        // admissions office
    case 'academics': return '/academics';        // academic coordinator
    case 'cafeteria_manager': return '/cafeteria'; // meal station
    default: return '/admin/dashboard';           // director / home-room / subject teacher
  }
}

// NOTE: there is deliberately no passwordless student login. The legacy
// `POST /student/login` endpoint authenticated on school + studentId + first and
// last name alone, so anyone who knew a student's ID and name could take over
// the account and bypass every password policy. Students now authenticate
// through the unified `POST /login` with a real bcrypt password.

router.post('/admin/login', loginLimiter, async (req, res) => {
  try {
    const { schoolId, username, password } = req.body;
    if (!schoolId || !username || !password) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    const admin = await Admin.findOne({ schoolId, username });
    if (!admin) return res.status(400).json({ error: 'Invalid Credentials.' });

    const valid = await bcrypt.compare(password, admin.passwordHash);
    if (!valid) return res.status(400).json({ error: 'Invalid Credentials.' });

    const schoolForGate = await School.findById(schoolId);
    if (schoolForGate && schoolForGate.suspended) {
      return res.status(403).json({
        schoolSuspended: true,
        reason: schoolForGate.suspensionReason || 'This school is currently suspended due to an unpaid subscription.'
      });
    }

    admin.isOnline = true;
    admin.lastSeen = new Date();
    await admin.save();

    const token = signToken({
      portal: 'admin',
      school_id: schoolId,
      admin_id: admin._id,
      username: admin.username,
      full_name: admin.fullName,
      role: admin.role,
      homeroom_grade: admin.homeroomGrade,
      homeroom_section: admin.homeroomSection
    });

    setTokenCookie(res, token);

    res.json({
      login: true,
      token,
      admin: {
        school_id: schoolId,
        admin_id: admin._id,
        full_name: admin.fullName,
        role: admin.role,
        homeroom_grade: admin.homeroomGrade,
        homeroom_section: admin.homeroomSection,
        is_premium: !!(schoolForGate && (schoolForGate.isPremium || (schoolForGate.premium && schoolForGate.premium.active))),
        permissions: require('../auth/permissions').permissionsFor({ role: admin.role })
      },
        redirect: schoolForGate.suspended ? '/admin/billing' : staffLandingFor(admin.role)
      });
    } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/superadmin/login', loginLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'All fields are required.' });

    const superAdmin = await SuperAdmin.findOne({ username });
    if (!superAdmin) return res.status(400).json({ error: 'Invalid Credentials.' });

    const valid = await bcrypt.compare(password, superAdmin.passwordHash);
    if (!valid) return res.status(400).json({ error: 'Invalid Credentials.' });

    const token = signToken({
      portal: 'superadmin',
      super_admin_id: superAdmin._id,
      username: superAdmin.username,
      must_change_password: superAdmin.mustChangePassword
    });

    setTokenCookie(res, token);

    res.json({
      login: true,
      token,
      must_change_password: superAdmin.mustChangePassword,
      redirect: superAdmin.mustChangePassword ? '/superadmin/change-password' : '/superadmin/dashboard'
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Requires an authenticated super-admin session. Previously this accepted a
// bare { username, newPassword } with no auth at all, which let any anonymous
// caller overwrite the platform owner password and clear the
// mustChangePassword flag.
router.post('/superadmin/change-password', requireSuperAdmin, passwordChangeLimiter, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword) return res.status(400).json({ error: 'New password is required.' });
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }

    // Only look up the account the session actually belongs to.
    const superAdmin = await SuperAdmin.findById(req.session.super_admin_id);
    // The session points at an account that no longer exists (rebuilt/restored
    // database, or a token carried over from another deployment). A bare
    // "Not found" here is unactionable, so report it as an expired session and
    // let the client send the owner back through login.
    if (!superAdmin) {
      return res.status(401).json({
        error: 'Your platform owner session is no longer valid. Please sign in again.'
      });
    }

    // The first-login forced change is allowed without the old password (the
    // user cannot know a password they were given). Any later change must
    // prove the current one.
    if (!superAdmin.mustChangePassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required.' });
      }
      if (!(await bcrypt.compare(currentPassword, superAdmin.passwordHash))) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
    }

    superAdmin.passwordHash = await bcrypt.hash(newPassword, 10);
    superAdmin.mustChangePassword = false;
    await superAdmin.save();

    // Re-issue the token so the client is not left holding the stale
    // must_change_password claim.
    const token = signToken({
      portal: 'superadmin',
      super_admin_id: superAdmin._id,
      username: superAdmin.username,
      must_change_password: false
    });
    setTokenCookie(res, token);

    res.json({ ok: true, token, redirect: '/superadmin/dashboard' });
  } catch (err) {
    console.error('[auth.js] superadmin change-password error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Unified role-based login ----------
// One login page: school + username + password. The server auto-detects
// whether the credentials belong to a (super)admin or a student and returns
// the correct session/redirect. Super admins use a school value of
// '__superadmin__' (or no school) — they are not school-scoped.
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { schoolId, username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    // ---- Platform Owner (Super Admin) ----
    if (!schoolId || schoolId === '__superadmin__') {
      const sa = await SuperAdmin.findOne({ username });
      if (!sa || !(await bcrypt.compare(password, sa.passwordHash))) {
        return res.status(400).json({ error: 'Invalid credentials.' });
      }
      const token = signToken({
        portal: 'superadmin',
        super_admin_id: sa._id,
        username: sa.username,
        must_change_password: sa.mustChangePassword
      });
      setTokenCookie(res, token);
      resetLoginLimiter(req);
      return res.json({
        login: true, portal: 'superadmin', token,
        must_change_password: sa.mustChangePassword,
        redirect: sa.mustChangePassword ? '/superadmin/change-password' : '/superadmin/dashboard'
      });
    }

    const school = await School.findById(schoolId);
    if (!school) return res.status(400).json({ error: 'Invalid credentials.' });
    const isPremium = !!(school.isPremium || (school.premium && school.premium.active));

    // ---- Admin / Director / Teacher ----
    const admin = await Admin.findOne({ schoolId, username });
    if (admin && (await bcrypt.compare(password, admin.passwordHash))) {
      if (school.suspended && admin.role !== 'admin') {
        // Teachers cannot use the platform while the school is suspended, but the
        // director must still log in to reach billing and restore the school.
        return res.status(403).json({
          schoolSuspended: true,
          reason: school.suspensionReason || 'This school is currently suspended due to an unpaid subscription.'
        });
      }
      admin.isOnline = true;
      admin.lastSeen = new Date();
      await admin.save();
      const token = signToken({
        portal: 'admin', school_id: schoolId, admin_id: admin._id,
        username: admin.username, full_name: admin.fullName, role: admin.role,
        homeroom_grade: admin.homeroomGrade, homeroom_section: admin.homeroomSection
      });
      setTokenCookie(res, token);
      resetLoginLimiter(req);
      return res.json({
        login: true, portal: 'admin', token,
        schoolSuspended: !!school.suspended,
        admin: {
          school_id: schoolId, admin_id: admin._id, full_name: admin.fullName,
          role: admin.role, homeroom_grade: admin.homeroomGrade, homeroom_section: admin.homeroomSection,
          workspace_visibility: workspaceVisibilityOf(admin),
          is_premium: isPremium,
          // Sent at login so the shell can render the right navigation on the
          // first paint, instead of fetching capabilities after the fact and
          // flashing links the account cannot use.
          permissions: require('../auth/permissions').permissionsFor({ role: admin.role })
        },
        redirect: school.suspended ? '/admin/billing' : staffLandingFor(admin.role)
      });
    }

    // ---- Student (username = Student ID) ----
    const student = await Student.findOne({ schoolId, studentId: username });
    if (student && student.passwordHash && (await bcrypt.compare(password, student.passwordHash))) {
      if (school.suspended) {
        return res.status(403).json({
          schoolSuspended: true,
          reason: school.suspensionReason || 'This school is currently suspended due to an unpaid subscription.'
        });
      }
      if (student.isSuspended) {
        return res.status(403).json({ suspended: true, reason: student.suspensionReason });
      }
      const wsToken = generateWsToken();
      student.isOnline = true;
      student.lastSeen = new Date();
      await student.save();
      await BehaviorEvent.create({
        schoolId, studentId: student.studentId, eventType: 'login',
        impactScore: 0, description: 'Student logged in'
      });
      const token = signToken({
        portal: 'student', school_id: schoolId, student_id: student.studentId,
        first_name: student.firstName, last_name: student.lastName,
        ws_token: wsToken, is_suspended: student.isSuspended,
        must_change_password: student.mustChangePassword !== false
      });
      setTokenCookie(res, token);
      resetLoginLimiter(req);
      const resumeExamId = await getResumeExamId(schoolId, student.studentId);
      return res.json({
        login: true, portal: 'student', token, ws_token: wsToken,
        must_change_password: student.mustChangePassword !== false,
        student: {
          school_id: schoolId, student_id: student.studentId,
          first_name: student.firstName, last_name: student.lastName,
          is_premium: isPremium
        },
        resumeExamId,
        redirect: resumeExamId
          ? `/student/exam-session/${resumeExamId}`
          : (student.mustChangePassword !== false ? '/student/change-password' : '/student/dashboard')
      });
    }

    // ---- Parent (family member) ----
    const parent = await Parent.findOne({ schoolId, username });
    if (parent && (await bcrypt.compare(password, parent.passwordHash))) {
      if (school.suspended) {
        return res.status(403).json({
          schoolSuspended: true,
          reason: school.suspensionReason || 'This school is currently suspended due to an unpaid subscription.'
        });
      }
      parent.isOnline = true;
      parent.lastSeen = new Date();
      await parent.save();
      const token = signToken({
        portal: 'parent', school_id: schoolId, username: parent.username,
        full_name: parent.fullName, must_change_password: parent.mustChangePassword
      });
      setTokenCookie(res, token);
      resetLoginLimiter(req);
      return res.json({
        login: true, portal: 'parent', token,
        must_change_password: parent.mustChangePassword,
        parent: {
          school_id: schoolId, username: parent.username, full_name: parent.fullName,
          student_ids: parent.studentIds || []
        },
        redirect: parent.mustChangePassword ? '/parent/change-password' : '/parent/dashboard'
      });
    }

    return res.status(400).json({ error: 'Invalid credentials. Check the school, username, and password, then try again.' });
  } catch (err) {
    console.error('[auth.js] unified login error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/logout', async (req, res) => {
  // Read from the cookie *or* the Authorization header — /me does the same, so
  // Bearer clients are not left appearing logged in after signing out.
  const token = getToken(req);
  if (token) {
    try {
      const payload = verifyToken(token);
      if (payload) {
        if (payload.portal === 'student') {
          await Student.updateOne({ schoolId: payload.school_id, studentId: payload.student_id }, { isOnline: false, lastSeen: new Date() });
        } else if (payload.portal === 'admin') {
          await Admin.updateOne({ _id: payload.admin_id }, { isOnline: false, lastSeen: new Date() });
        } else if (payload.portal === 'parent') {
          await Parent.updateOne({ schoolId: payload.school_id, username: payload.username }, { isOnline: false, lastSeen: new Date() });
        }
      }
    } catch  {}
  }
  clearTokenCookie(res);
  res.json({ ok: true });
});

router.get('/me', async (req, res) => {
  const token = getToken(req);
  if (!token) return res.json({ loggedIn: false });
  const payload = verifyToken(token);
  if (!payload) return res.json({ loggedIn: false });
  const resumeExamId = payload.portal === 'student'
    ? await getResumeExamId(payload.school_id, payload.student_id)
    : null;

  // For students, reflect the CURRENT suspension state (not the stale JWT) so
  // a student suspended after logging in is immediately routed to the
  // suspended screen on session restore instead of the dashboard.
  const session = { ...payload, resumeExamId };
  // Pro plan state, read live, so the client can show/hide AI features without a
  // separate request. The server still gates every AI endpoint on its own.
  try {
    session.is_premium = await schoolIsPremium(payload.school_id);
  } catch  { /* non-fatal */ }
  if (payload.portal === 'student') {
    try {
      const student = await Student.findOne({ schoolId: payload.school_id, studentId: payload.student_id });
      if (student) {
        session.is_suspended = !!student.isSuspended;
        session.suspension_reason = student.suspensionReason || '';
      }
    } catch  { /* non-fatal */ }
  }
  if (payload.portal === 'admin') {
    // Hand the client this account's capabilities so the UI can hide what the API
    // would refuse. Purely a usability measure -- every check is re-applied
    // server-side -- but without it a registrar is shown a Timetable tab that
    // 403s on save, which reads as a broken app rather than a deliberate rule.
    // Read live rather than from the token, so a role change takes effect on the
    // next session restore instead of at the next token expiry.
    try {
      const { permissionsFor } = require('../auth/permissions');
      const admin = await Admin.findOne({ _id: payload.admin_id, schoolId: payload.school_id })
        .select('role isActive workspaceVisibility').lean();
      session.role = admin ? admin.role : payload.role;
      session.is_active = admin ? admin.isActive !== false : true;
      session.workspace_visibility = admin ? workspaceVisibilityOf(admin) : undefined;
      session.permissions = permissionsFor({ role: session.role });
    } catch  { /* non-fatal */ }
  }
  if (payload.portal === 'parent') {
    try {
      const parent = await Parent.findOne({ schoolId: payload.school_id, username: payload.username });
      if (parent) {
        session.student_ids = parent.studentIds || [];
        session.must_change_password = parent.mustChangePassword;
      }
    } catch  { /* non-fatal */ }
  }
  res.json({ loggedIn: true, session });
});

router.get('/schools', async (req, res) => {
  const schools = await School.find().sort({ createdAt: -1 });
  res.json({ schools: schools.map(s => ({ _id: s._id, name: s.name, isPremium: s.isPremium || (s.premium && s.premium.active) })) });
});

// Public: a new school can request to join the platform.
router.post('/school-request', async (req, res) => {
  try {
    const { schoolName, contactName, contactEmail, region, adminUsername, adminFullName, adminPassword, message } = req.body;
    if (!schoolName || !adminUsername || !adminFullName || !adminPassword) {
      return res.status(400).json({ error: 'School name, admin username, admin full name, and a password are required.' });
    }
    if (adminPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    const { SchoolRequest } = require('../models');
    const existing = await SchoolRequest.findOne({ schoolName: new RegExp(`^${schoolName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), status: 'pending' });
    if (existing) return res.status(400).json({ error: 'A request for this school is already pending review.' });
    const request = await SchoolRequest.create({
      schoolName, contactName: contactName || '', contactEmail: contactEmail || '',
      region: region || '', adminUsername, adminFullName, message: message || '',
      adminPasswordHash: await bcrypt.hash(adminPassword, 10)
    });
    res.json({ request });
  } catch (err) {
    console.error('[auth.js] school-request error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Forgot / Reset password by email ----------
async function findByEmail(email) {
  const re = new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  const admin = await Admin.findOne({ email: re });
  if (admin) return { kind: 'admin', doc: admin };
  const student = await Student.findOne({ email: re });
  if (student) return { kind: 'student', doc: student };
  const superadmin = await SuperAdmin.findOne({ email: re });
  if (superadmin) return { kind: 'superadmin', doc: superadmin };
  const parent = await Parent.findOne({ email: re });
  if (parent) return { kind: 'parent', doc: parent };
  return null;
}

const RESET_MODELS = [
  ['admin', Admin],
  ['student', Student],
  ['superadmin', SuperAdmin],
  ['parent', Parent]
];

async function findByResetToken(token) {
  for (const [kind, model] of RESET_MODELS) {
    const doc = await model.findOne({ resetToken: token, resetTokenExpiry: { $gt: new Date() } });
    if (doc) return { kind, doc };
  }
  return null;
}

router.post('/forgot-password', resetLimiter, async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'Email is required.' });

    const found = await findByEmail(email);
    if (found) {
      const token = crypto.randomBytes(32).toString('hex');
      found.doc.resetToken = token;
      found.doc.resetTokenExpiry = new Date(Date.now() + 15 * 60 * 1000);
      await found.doc.save();
      await sendResetEmail({ to: email, resetToken: token, fullName: found.doc.fullName || found.doc.username });
    }
    // Always respond positively to avoid leaking which emails are registered.
    res.json({ ok: true, message: 'If that email is registered, a reset link has been sent.' });
  } catch (err) {
    console.error('[auth.js] forgot-password error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/reset-password', resetLimiter, async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) return res.status(400).json({ error: 'Token and new password are required.' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

    const found = await findByResetToken(token);
    if (!found) return res.status(400).json({ error: 'This reset link is invalid or has expired. Please request a new one.' });

    found.doc.passwordHash = await bcrypt.hash(newPassword, 10);
    found.doc.resetToken = null;
    found.doc.resetTokenExpiry = null;
    if (found.kind === 'superadmin') found.doc.mustChangePassword = false;
    await found.doc.save();

    res.json({ ok: true, message: 'Your password has been reset. You can now sign in.' });
  } catch (err) {
    console.error('[auth.js] reset-password error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Logged-in students set a new password of their own (self-service). Verifies the
// current password for security, EXCEPT on first login when the student must
// change the school-assigned default — there the current password is skipped.
// Admins never see a student's password.
router.post('/student/change-password', requireStudentActive, passwordChangeLimiter, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword) {
      return res.status(400).json({ error: 'New password is required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    const student = req.student;
    if (!student.mustChangePassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required.' });
      }
      if (!(await bcrypt.compare(currentPassword, student.passwordHash))) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
    }
    student.passwordHash = await bcrypt.hash(newPassword, 10);
    student.mustChangePassword = false;
    await student.save();
    res.json({ ok: true, message: 'Your password has been updated.' });
  } catch (err) {
    console.error('[auth.js] student change-password error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Parent (family member) changes their own password.
router.post('/parent/change-password', requireParent, passwordChangeLimiter, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    const parent = req.parent;
    if (!parent.mustChangePassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required.' });
      }
      if (!(await bcrypt.compare(currentPassword, parent.passwordHash))) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
    }
    parent.passwordHash = await bcrypt.hash(newPassword, 10);
    parent.mustChangePassword = false;
    await parent.save();
    res.json({ ok: true, message: 'Your password has been updated.' });
  } catch (err) {
    console.error('[auth.js] parent change-password error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
