import { useAuth } from '../context/AuthContext';
import { useWorkspaceScope } from '../context/WorkspaceScope';
import { P, sessionPermissions } from '../auth/permissions';

// The three staff workspaces share most of their pages (Students, Class List,
// Marks, Exams...). Those pages must link back into the workspace the user is
// actually standing in, otherwise a registrar who opens "Edit" gets bounced
// into the director's tree.
//
// This mirrors staffLanding() in server/src/routes/auth.js — keep them in sync.
export function portalBase(session) {
  if (session?.role === 'registrar') return '/registrar';
  if (session?.role === 'academics') return '/academics';
  if (session?.role === 'cafeteria_manager') return '/cafeteria';
  return '/admin';
}

export function usePortalBase() {
  const { session } = useAuth();
  return portalBase(session);
}

export function useRoleFlags() {
  const { session } = useAuth();
  const scope = useWorkspaceScope();
  const role = session?.role;
  const isDirector = role === 'admin' || role === 'director';
  const isAcademic = role === 'academics';
  const isRegistrar = role === 'registrar';

  // A director who opens the academics or registrar workspace is there to
  // oversee, and must see only what that role is allowed to see: no
  // director-only actions (promote/suspend, releasing any exam's results,
  // absence decisions the registrar cannot make) and links that stay inside
  // the workspace. Everywhere else this is null and nothing changes.
  const workspaceScoped = isDirector && (scope === 'academics' || scope === 'registrar');
  const viewAs = workspaceScoped ? scope : null;
  const scopedBase = viewAs === 'academics' ? '/academics' : viewAs === 'registrar' ? '/registrar' : null;

  // The server sends the caller's resolved permission list on login and on
  // GET /api/auth/me. When it is there we defer to it, so the two write-domain
  // flags below can't drift away from what the API actually enforces. When it is
  // absent -- an older token minted before the field existed, or a student or
  // parent session, which never has one -- we fall back to the role rule, which
  // is the behaviour that shipped before the list did.
  //
  // Falling back to the role rule rather than to "false" matters: these flags
  // hide controls, and defaulting to false would strip working buttons from a
  // legitimate director the first time a cached session restored.
  const perms = sessionPermissions(session);
  const resolve = (permission, legacy) => (perms ? perms.includes(permission) : legacy);

  return {
    role,
    isDirector,
    isAcademic,
    isRegistrar,
    // Set only when a director is standing inside a specialist workspace.
    workspaceScoped,
    // The role whose view the director is mirroring there, or null.
    viewAs,
    // Teachers: read the pages they are shown, edit only their own marks.
    isTeacher: role === 'homeroom_teacher' || role === 'subject_teacher',
    // The director may look into both specialist workspaces but cannot change
    // them, so the two write flags are false for them even though they can read.
    canEditCurriculum: resolve(P.CURRICULUM_EDIT, isAcademic),
    canEditAdmissions: resolve(P.STUDENTS_EDIT, isRegistrar),

    /**
     * Fine-grained check for pages that need more than the flags above.
     *
     * Fails open when the list is unknown, because every one of these is only
     * hiding a control the API would reject anyway -- a wrong "no" here reads
     * as a broken feature, whereas a wrong "yes" reads as today's 403.
     */
    can: (permission) => (perms ? perms.includes(permission) : true),
    /** True if the session holds at least one of the given permissions. */
    canAny: (list) => (perms ? list.some((p) => perms.includes(p)) : true),
    /** True only if the session holds every one of the given permissions. */
    canAll: (list) => (perms ? list.every((p) => perms.includes(p)) : true),

    // A scoped director's links point into the workspace they are visiting,
    // not back into /admin, so page-to-page navigation never drops them into
    // the director's own tree mid-review.
    base: scopedBase || portalBase(session)
  };
}