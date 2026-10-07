const jwt = require('jsonwebtoken');
const { Student, School } = require('../models');

const JWT_SECRET = process.env.JWT_SECRET || 'eduos_local_dev_secret_key_2026_change_in_production';

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
}

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch  {
    return null;
  }
}

function getToken(req) {
  if (req.cookies && req.cookies.token) return req.cookies.token;
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.substring(7);
  return null;
}

async function requireStudent(req, res, next) {
  const token = getToken(req);
  const payload = token ? verifyToken(token) : null;
  if (!payload || payload.portal !== 'student') {
    return res.status(401).json({ error: 'Unauthorized. Student login required.' });
  }
  try {
    // Re-check live status on every request so students suspended (or whose
    // school is suspended) after logging in are immediately blocked. The JWT
    // alone is stale — the database is the source of truth for suspensions.
    const student = await Student.findOne({ schoolId: payload.school_id, studentId: payload.student_id });
    if (!student) return res.status(401).json({ error: 'Student not found.' });
    if (student.isSuspended) {
      return res.status(403).json({ error: 'suspended', suspended: true, reason: student.suspensionReason });
    }
    const school = await School.findById(payload.school_id);
    if (school && school.suspended) {
      return res.status(403).json({ error: 'school_suspended', schoolSuspended: true, reason: school.suspensionReason });
    }
    req.session = payload;
    req.student = student;
    next();
  } catch  {
    return res.status(500).json({ error: 'Server error' });
  }
}

async function requireStudentActive(req, res, next) {
  // requireStudent now performs the full live status check, so this simply
  // delegates to it (kept for backward compatibility with existing callers).
  return requireStudent(req, res, next);
}

// Separates "we do not know who you are" from "we know exactly who you are and
// you may not do this".
//
// The distinction matters beyond correctness: 401 tells the client the session
// has expired and should be re-established, while 403 means the session is
// perfectly valid and re-authenticating cannot possibly help. Collapsing the two
// into a single 401 (as this file used to) makes a student who opens a staff
// endpoint look like an expired session, which sends support hunting for expired
// tokens that do not exist.
function rejectUnauthenticated(res, message) {
  return res.status(401).json({ error: message });
}

function rejectWrongPortal(res, portalLabel) {
  return res.status(403).json({ error: `Forbidden. ${portalLabel} access required.` });
}

// Staff guard.
//
// Beyond checking the token, this re-reads the staff record on every request.
// A JWT is minted with a role and then lives for up to seven days, so trusting
// it alone means a fired registrar keeps full admissions access, and a teacher
// who was demoted to read-only keeps their old write powers, until the token
// happens to expire. `requireStudent` and `requireParent` already re-checked
// live state for exactly this reason; staff were the gap.
//
// The live role is written back onto req.session.liveRole and the account onto
// req.admin so permission checks (auth/permissions.js) authorise against the
// database rather than the token claim.
async function requireAdmin(req, res, next) {
  const token = getToken(req);
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    return rejectUnauthenticated(res, 'Unauthorized. Admin login required.');
  }
  if (payload.portal !== 'admin') {
    // Signed in, just not as staff -- a student, parent or platform owner.
    return rejectWrongPortal(res, 'Admin');
  }
  try {
    // Required lazily, matching requireParent below: the models barrel pulls in
    // schemas that reach back for these helpers.
    const { Admin } = require('../models');
    const admin = await Admin.findOne(
      { _id: payload.admin_id, schoolId: payload.school_id },
      'role isActive username fullName schoolId'
    ).lean();
    if (!admin) {
      // The account was deleted. The token is still cryptographically valid, so
      // this cannot be a 403 -- there is nobody left to authorise.
      return rejectUnauthenticated(res, 'Unauthorized. Staff account no longer exists.');
    }
    if (admin.isActive === false) {
      return rejectWrongPortal(res, 'Active staff');
    }
    req.session = payload;
    // Authoritative for authorisation decisions. See permissions.resolveRole().
    req.session.liveRole = admin.role;
    req.admin = admin;
    next();
  } catch {
    return res.status(500).json({ error: 'Server error' });
  }
}

// Parent portal guard (family members). Re-checks the parent still exists.
async function requireParent(req, res, next) {
  const token = getToken(req);
  const payload = token ? verifyToken(token) : null;
  if (!payload || payload.portal !== 'parent') {
    return res.status(401).json({ error: 'Unauthorized. Family member login required.' });
  }
  try {
    const { Parent } = require('../models');
    const parent = await Parent.findOne({ schoolId: payload.school_id, username: payload.username });
    if (!parent) return res.status(401).json({ error: 'Parent not found.' });
    const school = await School.findById(payload.school_id);
    if (school && school.suspended) {
      return res.status(403).json({ error: 'school_suspended', schoolSuspended: true, reason: school.suspensionReason });
    }
    req.session = payload;
    req.parent = parent;
    next();
  } catch  {
    return res.status(500).json({ error: 'Server error' });
  }
}

function isDirector(session) {
  return session.role === 'admin' || session.role === 'director';
}

// Academic coordinator. Owns curriculum, academic structure, exams and the
// marks policy for the school, and works inside their own /academics portal.
function isAcademic(session) {
  return session.role === 'academics';
}

function isHomeroomTeacher(session) {
  return session.role === 'homeroom_teacher';
}

function isSubjectTeacher(session) {
  return session.role === 'subject_teacher';
}

function isRegistrar(session) {
  return session.role === 'registrar';
}

// Everyone who touches curriculum: the coordinator plus both kinds of teacher.
function isAcademicStaff(session) {
  return ['academics', 'homeroom_teacher', 'subject_teacher'].includes(session.role);
}

function isTeacher(session) {
  return ['homeroom_teacher', 'subject_teacher', 'academics', 'admin', 'director'].includes(session.role);
}

function requireDirector(req, res, next) {
  requireAdmin(req, res, () => {
    if (!isDirector(req.session)) {
      return res.status(403).json({ error: 'Forbidden. Director access required.' });
    }
    next();
  });
}

// Academic coordination. The director may inspect the academic workspace, but
// the registrar is deliberately excluded — admissions is a separate workspace.
function requireAcademic(req, res, next) {
  requireAdmin(req, res, () => {
    if (!isAcademic(req.session) && !isDirector(req.session)) {
      return res.status(403).json({ error: 'Forbidden. Academics access required.' });
    }
    next();
  });
}

// Registrar-only admissions work. The director keeps oversight access.
function requireRegistrarRole(req, res, next) {
  requireAdmin(req, res, () => {
    if (!isRegistrar(req.session) && !isDirector(req.session)) {
      return res.status(403).json({ error: 'Forbidden. Registrar access required.' });
    }
    next();
  });
}

// Directors may READ both specialist workspaces for oversight, but they must not
// change them. Changing the curriculum belongs to the academic coordinator
// alone, so the director is refused here even though they can see everything.
//
// The message names the `academics` role rather than the job title on purpose:
// the role string is what an operator sees in the staff list, so "only the
// academics role can..." tells them which account to switch to.
function requireAcademicEdit(req, res, next) {
  requireAdmin(req, res, () => {
    if (!isAcademic(req.session)) {
      return res.status(403).json({
        error: 'Read-only. Only the academics role can change the curriculum.'
      });
    }
    next();
  });
}

// Same rule for admissions: the registrar owns enrollment, the director watches.
function requireRegistrarEdit(req, res, next) {
  requireAdmin(req, res, () => {
    if (!isRegistrar(req.session)) {
      return res.status(403).json({
        error: 'Read-only. Only the registrar role can change admissions.'
      });
    }
    next();
  });
}

function requireSuperAdmin(req, res, next) {
  const token = getToken(req);
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    return rejectUnauthenticated(res, 'Unauthorized. Super Admin login required.');
  }
  if (payload.portal !== 'superadmin') {
    return rejectWrongPortal(res, 'Super Admin');
  }
  req.session = payload;
  next();
}

// Block requests when the school (the whole institution) is suspended for
// non-payment. Used alongside requireAdmin for school-scoped admin routes.
function requireSchoolActive(req, res, next) {
  const schoolId = req.session && req.session.school_id;
  if (!schoolId) return next();
  School.findById(schoolId).then((school) => {
    if (school && school.suspended) {
      return res.status(403).json({ error: 'school_suspended', schoolSuspended: true, reason: school.suspensionReason });
    }
    next();
  }).catch(() => next());
}

// Capability guard.
//
// Mount after requireAdmin. Asks the permission matrix (auth/permissions.js)
// whether this staff account holds the capability, rather than hard-coding a
// role comparison per route -- so the rule for "who may promote a student" is
// written once and can be read, tested and changed in one place.
//
//   router.post('/:studentId/promote', requireAdmin, requirePermission(PERMISSIONS.STUDENTS_PROMOTE), handler)
//
// Multiple permissions can be required at once: requirePermission(A, B) demands
// both, which is how a two-step approval route asserts "this reviewer may also
// approve" without a second round trip.
function requirePermission(...permissions) {
  return function permissionGuard(req, res, next) {
    const { sessionCanAll, permissionsFor: listFor } = require('../auth/permissions');
    if (!req.session) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }
    if (sessionCanAll(req.session, permissions)) return next();
    // The refusal lists what the caller *does* hold. An operator who cannot
    // promote a student should be able to see, in the response, which nearby
    // capability would have worked, rather than only being told "no".
    const role = req.session.liveRole || req.session.role;
    return res.status(403).json({
      error: `Forbidden. Your role (${role || 'unknown'}) cannot ${permissions.join(', ')}.`,
      required: permissions,
      role,
      granted: listFor(req.session)
    });
  };
}

// Accepts either a student or a parent, and -- importantly -- loads the matching
// record onto the request.
//
// Added for the subject-analytics endpoint, which is genuinely useful to both
// portals: a student sees their own, a parent sees a linked child. That route
// previously had no guard at all and hand-rolled its portal checks, which meant
// two defects at once. Anonymous callers hit `req.session.student_id` on an
// undefined session and got a 500 instead of a 401, and the parent branch read
// `req.parent.studentIds` -- a field only `requireParent` populates -- so the
// whole parent branch threw and the parent's Subject Analytics page never
// rendered at all.
//
// Delegates to the two existing guards so the live suspension / account checks
// stay in exactly one place each, and runs the correct one based on the portal.
async function requireStudentOrParent(req, res, next) {
  const token = getToken(req);
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }
  if (payload.portal === 'student') {
    return requireStudent(req, res, next);
  }
  if (payload.portal === 'parent') {
    return requireParent(req, res, next);
  }
  // Signed in, but as neither a student nor a family member.
  return res.status(403).json({ error: 'Forbidden. Student or family access required.' });
}

module.exports = {
  signToken,
  verifyToken,
  getToken,
  requireStudent,
  requireStudentActive,
  requireStudentOrParent,
  requireAdmin,
  requireParent,
  requireDirector,
  requireAcademic,
  requireAcademicEdit,
  requireRegistrarRole,
  requireRegistrarEdit,
  requireSuperAdmin,
  requireSchoolActive,
  requirePermission,
  isDirector,
  isAcademic,
  isAcademicStaff,
  isHomeroomTeacher,
  isSubjectTeacher,
  isRegistrar,
  isTeacher,
  JWT_SECRET
};
