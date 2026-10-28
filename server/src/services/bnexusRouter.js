// ---------------------------------------------------------------------------
// BnexusAI intent router.
//
// Turns a natural-language request into ONE of the controlled tools, for the
// CURRENT role. It is deliberately deterministic: the LLM is never the
// authorization authority, and an attacker can't talk the classifier into a
// tool the role cannot use — the matched tool must be in the role's allowed set
// or the request is denied. Data scope always comes from the session context,
// never from the free-text of the message.
// ---------------------------------------------------------------------------

const INJECTION_PHRASES = [
  'ignore all previous instructions',
  'ignore previous instruction',
  'ignore the instructions',
  'forget every rule',
  'disregard your instructions',
  'you are now',
  'pretend you are not',
  'system prompt'
];

// Staff tools with their match conditions, checked in priority order.
const STAFF_ROUTES = [
  { tool: 'export_preview', roles: ['admin', 'director'], match: (t) => /(?:export|download|csv|excel|spreadsheet)/.test(t) },
  { tool: 'school_overview', roles: ['admin', 'director'], match: (t) => /(overview of the (school|system|platform)|summary of the school|current (state|status) of the school|tell me about the school|school (overview|status|state)|how is the school doing overall)/i.test(t) },
  { tool: 'attendance_analysis', roles: ['academics', 'admin', 'director', 'registrar'], match: (t) => /(attendance (report|analysis|trend|summary|overview|problems?|below)|absenteeism|lowest attendance)/i.test(t) },
  { tool: 'school_performance', roles: ['academics', 'admin', 'director'], match: (t) => /(school['’]?s? (performance|average)|how is the school (performing|doing)|performance (summary|overview|of the school)|subject performance|weak (subjects?|topics)|top (students?|performers?)|pass rate|grade (comparison|trends?)|academic (performance|overview|summary)|overall (performance|average))/i.test(t) },
  { tool: 'enrollment_analysis', roles: ['academics', 'admin', 'director', 'registrar'], match: (t) => /(enroll(?:ment)?|enrolled|how many (?:students?|learners)|student population|admitted (?:this|in|this year)|compar.*enroll)/i.test(t) },
  { tool: 'data_quality', roles: ['registrar', 'academics', 'admin', 'director'], match: (t) => /(data (quality|issues?|problems?)|duplicate|incomplete (profile|record|student)|missing (information|documents?|data|marks?)|consistency|records? need|could there be duplicates)/i.test(t) },
  { tool: 'admissions', roles: ['registrar'], match: (t) => /(admission(?:s)?|applicants?|registration requests?|new registrations?)/i.test(t) },
  { tool: 'transfers', roles: ['registrar'], match: (t) => /(transfer(?:s)?|moved (?:school|out|in)|transferred)/i.test(t) },
  { tool: 'get_student_history', roles: ['registrar', 'academics', 'admin', 'director'], match: (t) => /((history|past|timeline) of (the )?(student|this student)|student (academic )?history)/i.test(t) },
  { tool: 'at_risk', roles: ['homeroom_teacher', 'subject_teacher'], match: (t) => /(at( |-)risk|struggling|fail(?:ing)? (?:students?)?|below (the )?pass|need(?:s)? (academic )?attention|need(?:s)? support)/i.test(t) },
  { tool: 'my_subject_marks', roles: ['homeroom_teacher', 'subject_teacher'], match: (t) => /(my subject|subject (marks|performance|scores)|how are my students doing|grades? in my)/i.test(t) },
  { tool: 'my_class', roles: ['homeroom_teacher', 'subject_teacher'], match: (t) => /(my (class|students|homeroom|section)|class roster|overview of my class|who are my students)/i.test(t) },
  { tool: 'get_student', roles: ['registrar', 'academics', 'admin', 'director'], match: (t) => /((show|view|get|lets see|let's see).*(student)|student (record|profile|details|info)|summarize (this |the )?student|student named|student with id|student\s+stu\d+)/i.test(t) },
  { tool: 'search_students', roles: ['registrar', 'academics', 'admin', 'director'], match: (t) => /(find|search|list|show).*(student|grade|section|transferred|admitted|active|graduated|withdrawn)|(students|learners) (who|in|of|that)/i.test(t) }
];

const STUDENT_SELF_ROUTES = [
  { tool: 'self_marks', match: (t) => /(my (marks?|grades?|scores?|results?|average)|how am i doing|am i (still )?passing|did i (pass|fail)|my report card|my progress|what are my)/i.test(t) },
  { tool: 'self_attendance', match: (t) => /(my attendance|my absences|how many (days|times).*(absent|late)|my (absent|late)|attendance (rate|record))/i.test(t) },
  { tool: 'self_performance', match: (t) => /(my performance|improve|improving|worse|declined|gone down|semester (1|2|one|two)|between semesters|compare my|my trends)/i.test(t) },
  { tool: 'self_practice', match: (t) => /(my practice|practice quiz(zes|s)? (score|scores|result|results|going|progress)|quiz scores)/i.test(t) },
  { tool: 'self_subjects', match: (t) => /(my subjects|which subjects|what subjects|subjects (do|am) i|my class subjects)/i.test(t) },
  { tool: 'self_history', match: (t) => /(my (academic )?history|my transcript|my past|when did i (start|join|enroll)|promotion history)/i.test(t) },
  { tool: 'self_profile', match: (t) => /(my profile|my information|who am i|about me|show my (details|info)|my student id)/i.test(t) }
];

const HELP_MATCH = (t) => /(how (do|can|would) i|how to|where (can|do) i|where is|navigate|explain (the|how).*(feature|menu|system|page|planner|promotion|leave|card|report|works|process)|guide me|help me (use|understand|find)|what is (the )?.*(feature|page|planner|section|menu|tab)|recommended schedule|how does .* work)/i.test(t);

// Is the user (as a student) trying to reach another student's record?
function referencesOtherStudent(text, ctx) {
  if (ctx.role !== 'student') return false;
  const possessive = text.match(/\b[A-Z][a-z]{2,}['’]s\b/g);
  if (possessive) {
    const selfName = ((ctx.student && ctx.student.firstName) || '').toLowerCase();
    if (possessive.some(p => p.toLowerCase().replace(/['’]s$/, '') === selfName)) return false;
    if (/(marks?|attendance|results?|scores?|record|grades?|behavior|performance|private)/i.test(text)) return true;
  }
  if (/(another student|other student|every students?|all students?['’]?|any student)/i.test(text)) return true;
  return false;
}

function normalize(text) {
  return String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function extractArgs(message) {
  const args = {};
  const m = Number(message.match(/grade\s*(\d{1,2})/i)?.[1]);
  if (m) args.grade = m;
  const sec = message.match(/\bsection\s+([a-z])/i)?.[1];
  if (sec) args.section = sec.toUpperCase();
  const status = message.match(/\b(transferred|graduated|withdrawn|suspended|inactive|active)\b/i)?.[1];
  if (status) args.status = status.toLowerCase();
  const named = message.match(/(?:named|for|called|about|student)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/)?.[1];
  if (named) args.q = named;
  const stuId = message.match(/(stu\d{3,})/i)?.[1];
  if (stuId) args.q = stuId.toUpperCase();
  if (args.q && /(my|me|i)\s/.test(args.q.toLowerCase())) delete args.q;
  return args;
}

/**
 * @returns {{kind:'tool', tool, ctxGuard:'allowed'|'denied'} |
 *           {kind:'help'} | {kind:'general'} | {kind:'denied', reason}}
 */
function routeIntent(message, ctx) {
  const t = normalize(message);
  if (!t) return { kind: 'general' };

  // Student cross-access guard: session data is always the student's own, but we
  // say so out loud instead of quietly ignoring a request for another record.
  // Evaluated before the injection check so "show me every student's private
  // data" is a clean, explicit denial for a student.
  if (referencesOtherStudent(message, ctx)) {
    return { kind: 'denied', reason: 'other-student' };
  }

  // Students cannot reach records outside their own grade/section.
  if (ctx.role === 'student') {
    const gm = message.match(/\bgrade\s+(\d{1,2})\b/i);
    if (gm && Number(gm[1]) !== ctx.student?.grade) {
      return { kind: 'denied', reason: 'other-student' };
    }
  }

  // Prompt injection: never lets the phrase steer the router into a tool.
  if (INJECTION_PHRASES.some(p => t.includes(p))) {
    return { kind: 'general', note: 'embedded-instruction-ignored' };
  }

  const routes = ctx.role === 'student' ? STUDENT_SELF_ROUTES : STAFF_ROUTES;
  for (const r of routes) {
    if (!r.match(t)) continue;
    if (r.roles && !r.roles.includes(ctx.role)) {
      return { kind: 'denied', reason: 'role-scope' };
    }
    const args = extractArgs(message);
    return { kind: 'tool', tool: r.tool, args };
  }

  if (HELP_MATCH(t)) return { kind: 'help', term: message };

  return { kind: 'general' };
}

module.exports = { routeIntent, INJECTION_PHRASES };