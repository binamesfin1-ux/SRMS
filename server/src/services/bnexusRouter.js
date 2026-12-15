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
  { tool: 'school_health_check', roles: ['academics', 'registrar', 'admin', 'director'], match: (t) => /(school|system)?\s*health\s*(check|scan)|run (?:a )?diagnostic|diagnostics? (?:scan|report)|readiness scan|diagnose (?:the )?school/.test(t) },
  { tool: 'export_preview', roles: ['admin', 'director'], match: (t) => /(?:export|download|csv|excel|spreadsheet)/.test(t) },
  { tool: 'school_report', roles: ['admin', 'director'], match: (t) => /(complete (school )?(performance |operational )?report|school[- ]wide report|full school report|report about (the )?school|school (performance|operational) report)/i.test(t) },
  { tool: 'pending_applications', roles: ['registrar', 'admin', 'director'], match: (t) => /(applications? (waiting|awaiting|for review|to review|pending)|pending applications?|applications? (with )?missing (documents?|items)|missing (documents?|requirements).*applicant|incomplete applications?)/i.test(t) },
  { tool: 'promotion_readiness', roles: ['academics', 'admin', 'director'], match: (t) => /(promotion (readiness|preview|status|plan)|ready to promote|can we promote|who (will|should) (pass|advance|be promoted|graduate)|stream (selection|choice).*grade ?10|grade ?10 .*stream|end[- ]of[- ]year promotion|year[- ]end readiness)/i.test(t) },
  { tool: 'academic_year_status', roles: ['academics', 'admin', 'director'], match: (t) => /(academic year (status|state|configuration|readiness)|current academic year status|which academic year|is (the )?(academic )?year ready|status of the (current )?(academic )?year)/i.test(t) },
  { tool: 'exams_awaiting_marks', roles: ['homeroom_teacher', 'subject_teacher', 'academics', 'admin', 'director'], match: (t) => /(exams? .*(awaiting|missing|without|need|pending) marks?|marks? (entry|still )?(pending|missing|to enter)|which exams? need marks|mark entry gaps?|results? (still )?pending)/i.test(t) },
  { tool: 'leave_requests', roles: ['homeroom_teacher', 'academics', 'admin', 'director'], match: (t) => /(leave (requests?|approvals?|queue|pending)|pending (leave|absence)|absence requests? (waiting|to approve|pending)|who (is|needs).*leave|requests? waiting for (my )?(approval|decision))/.test(t) },
  { tool: 'upcoming_events', roles: ['student', 'homeroom_teacher', 'subject_teacher', 'academics', 'registrar', 'cafeteria_manager', 'admin', 'director'], match: (t) => /(upcoming events?|school events?|events? (this|next) (week|month)|school calendar|what.s (happening|coming up) at school)/i.test(t) },
  { tool: 'staff_directory', roles: ['academics', 'registrar', 'admin', 'director'], match: (t) => /(staff (directory|list)|teachers? (directory|list|assigned)|who teaches|which teachers?|list (the )?(teachers|staff)|staff members?)/i.test(t) },
  { tool: 'my_timetable', roles: ['homeroom_teacher', 'subject_teacher', 'academics', 'admin', 'director'], match: (t) => /(my (teaching )?(timetable|schedule)|my classes today|where am i teaching|what do i teach (today|this week))/.test(t) },
  { tool: 'my_assignments', roles: ['homeroom_teacher', 'subject_teacher', 'academics', 'admin', 'director'], match: (t) => /(my assignments?|assignments? (to grade|pending grading)|ungraded (assignments?|submissions?)|submissions? (to grade|need grading)|what.*need(s)? grading)/.test(t) },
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
  { tool: 'self_report_card', match: (t) => /(my (published )?(report card|transcript)|report card|transcript|published results?)/i.test(t) },
  { tool: 'self_timetable', match: (t) => /(my (class )?(timetable|schedule)|what time.*(class|lesson)|when (is|are) my (classes|lessons)|my classes today)/i.test(t) },
  { tool: 'self_assignments', match: (t) => /(my (assignments?|tasks)|my homework (due|pending|status)|assignments? (due|pending)|homework due|what assignments)/i.test(t) },
  { tool: 'leave_requests', match: (t) => /(my (leave|absence) (request|requests|status)|leave requests?|absence requests?|status of my leave)/i.test(t) },
  { tool: 'upcoming_events', match: (t) => /(upcoming events?|school events?|school calendar|what.s (happening|coming up) at school)/i.test(t) },
  { tool: 'self_marks', match: (t) => /(my (marks?|grades?|scores?|results?|average)|how am i doing|am i (still )?passing|did i (pass|fail)|my progress|what are my)/i.test(t) },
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

function todayStr() {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

function isoDate(value) {
  const text = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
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
  // Exports default to the students dataset; only an explicit marks/grades
  // request switches datasets.
  if (/(?:export|download|csv|spreadsheet)/i.test(message) && /\b(marks?|grades?|scores?|results?)\b/i.test(message)) {
    args.dataset = 'marks';
  }
  return args;
}

// A page request is deliberately narrow: only an explicit "open/go to …" turn
// becomes navigation. Questions like "where is my report card?" still go to
// feature help, and data questions still go to the read tools.
function navigationIntent(message) {
  if (!/^(?:please\s+)?(?:open|go to|navigate to|take me to|show me the)\b/i.test(String(message || '').trim())) return null;
  const match = String(message).match(/\b(?:open|go to|navigate to|take me to|show me the)\s+(?:the\s+|my\s+|your\s+)?([a-z][a-z _-]*?)(?:\s+(?:page|screen|section|tab|area|workspace))?\s*[.!?]*$/i);
  if (!match) return null;
  const page = normalize(match[1]).replace(/\s+/g, '_');
  if (!page) return null;
  return { kind: 'tool', tool: 'navigate', args: { page } };
}

// Deterministic action intents. They only produce a tool request; the action
// layer still re-validates role, ownership, dates and values before anything is
// prepared, and the engine still requires explicit confirmation to commit.
function actionIntent(message, ctx) {
  const raw = String(message || '');
  const t = normalize(raw);

  // Daily register: require an explicit student id so a sentence about an
  // attendance report can never be mistaken for a register write.
  const attendance = raw.match(/\bmark\s+(?:student\s+)?(stu\d{3,})\s+(present|absent|late|excused)\b/i);
  if (attendance) {
    const args = {
      q: attendance[1].toUpperCase(),
      status: attendance[2].toLowerCase(),
      date: isoDate(raw.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]) || todayStr()
    };
    const reason = raw.match(/\bbecause(?:\s+of)?\s+(.+)$/i)?.[1];
    if (reason) args.reason = reason.trim();
    return { kind: 'tool', tool: 'record_attendance', args };
  }

  // Mark entry: "enter a mark of 85 for STU1001 in Mathematics semester 1".
  if (/\b(?:enter|record|add|give)\b[^.]*\bmark\b/i.test(raw) && /\bstu\d{3,}\b/i.test(raw)) {
    const score = Number(raw.match(/\bmark\s+(?:of\s+)?(\d{1,3})\b/i)?.[1]);
    if (Number.isFinite(score)) {
      const args = {
        studentId: raw.match(/\b(stu\d{3,})\b/i)[1].toUpperCase(),
        score
      };
      const semester = Number(raw.match(/\bsemester\s*([12])\b/i)?.[1]);
      if (semester) args.semester = semester;
      const subjectName = raw.match(/\bin\s+([A-Za-z][A-Za-z &-]+?)(?:\s+semester\b|\s+for\b|[.,;]|$)/i)?.[1];
      if (subjectName) args.subjectName = subjectName.trim();
      return { kind: 'tool', tool: 'enter_mark', args };
    }
  }

  // Leave request. A bare "request leave from X to Y" without a reason is not
  // turned into a write; the user is asked for the reason instead.
  if (/\brequest\s+(?:a\s+)?(?:leave|absence)\b/i.test(raw)) {
    const dates = raw.match(/\b\d{4}-\d{2}-\d{2}\b/g) || [];
    const reason = raw.match(/\bbecause(?:\s+of)?\s+(.+)$/i)?.[1]?.trim();
    if (dates.length && reason) {
      const reasonCategory = /medical|sick|doctor|hospital|clinic|appointment/i.test(reason) ? 'sick_medical' : 'other';
      return {
        kind: 'tool',
        tool: 'request_leave',
        args: {
          requestType: 'leave_permission',
          fromDate: dates[0],
          toDate: dates[1] || dates[0],
          reason,
          reasonCategory
        }
      };
    }
  }

  // School event creation.
  if (/\bcreate\s+(?:a\s+)?(?:school\s+)?event\b/i.test(raw)) {
    const date = isoDate(raw.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]);
    const title = raw.match(/"([^"]+)"/)?.[1]
      || raw.match(/\btitled\s+(.+?)(?:\s+on\s+\d{4}-\d{2}-\d{2}|[.,;]|$)/i)?.[1]?.trim();
    if (date && title) {
      return { kind: 'tool', tool: 'create_event', args: { title, date } };
    }
  }

  // Leave decisions ("approve the leave request for …") stay confirmation-gated
  // in the action layer; the router only recognises the intent.
  if (ctx.role !== 'student' && /\b(approve|reject)\b[^.]*\b(leave|absence)\b/i.test(raw)) {
    return {
      kind: 'tool',
      tool: 'decide_leave',
      args: {
        decision: /reject/i.test(raw) ? 'reject' : 'approve',
        q: raw.match(/\b(stu\d{3,})\b/i)?.[1]?.toUpperCase() || ''
      }
    };
  }

  void t;
  return null;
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

  // Explicit page navigation, confirmed writes and report previews are handled
  // before the read-route table so "Open my marks page" never becomes a data
  // query and "Mark STU1001 absent" never becomes an attendance report.
  const nav = navigationIntent(message);
  if (nav) return nav;

  const action = actionIntent(message, ctx);
  if (action) return action;

  if (/\b(?:report preview|preview (?:a |the )?report|generate (?:a )?report(?: preview)?|report from (?:the )?live (?:school )?data|draft (?:a )?report)\b/i.test(t)) {
    return { kind: 'tool', tool: 'report_preview', args: {} };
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