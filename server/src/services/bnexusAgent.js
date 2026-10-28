// ---------------------------------------------------------------------------
// BnexusAI agent — the model chooses which tools to run.
//
// The deterministic router (bnexusRouter.js) is a fast, zero-cost keyword pass
// and stays the first stop. When it finds no match, this agent takes over: the
// LLM is shown the catalog of tools the *current role* may use and asked to pick
// one, or to answer directly. It never expands that set: a requested tool must be
// one `availableTools(ctx)` already allows for the role, or the request is denied.
//
// Safety is unchanged from the rest of BnexusAI:
// - The LLM never touches the database and never runs queries.
// - Tool names are validated against the role's allowed set before execution.
// - Arguments are whitelisted and coerced (sanitizeArgs) before a tool sees them.
// - The tool layer keeps its own authorization and data-scope checks, and the
//   engine still gates Level-2 actions behind explicit user confirmation.
// - Every tool the agent runs is audited by the engine.
// ---------------------------------------------------------------------------

const { availableTools, tools } = require('./bnexusTools');
const { queryOllamaChatDetailed, extractJson, DEFAULT_MODEL } = require('./ai');
const { BNEXUS_SELF } = require('./bnexusIdentity');

const MAX_AGENT_STEPS = 3;
const AGENT_TIMEOUT = 60000;
const AGENT_NUM_PREDICT = 300;
const MAX_OBSERVATION_SUMMARY = 1200;
const MAX_COMBINED_SUMMARY = 12000;

// One-line hints so the model can match loose phrasing to the right tool. Keyed by
// the tool names returned by availableTools().
const TOOL_HINTS = {
  self_profile: "the student's own profile, student id and personal details",
  self_marks: "the student's own marks, grades, averages and report card",
  self_attendance: "the student's own attendance and absences",
  self_performance: "the student's own performance trend between semesters",
  self_subjects: 'the subjects the student is taking',
  self_history: "the student's academic and promotion history",
  self_practice: "the student's own practice-quiz scores",
  my_class: "a teacher's own class roster and overview",
  my_subject_marks: "a teacher's own subject marks and performance",
  at_risk: "a teacher's own students who are struggling or below the pass mark",
  search_students: 'find or list students by grade, section, name or status (school-wide)',
  get_student: "one specific student's record summary",
  get_student_history: "one student's academic history/timeline",
  admissions: 'admission and registration requests',
  transfers: 'school transfer records',
  data_quality: 'incomplete student records, duplicates and data problems',
  school_performance: 'school-wide performance, averages, pass rate and weakest subjects',
  attendance_analysis: 'school-wide attendance trends and problems',
  enrollment_analysis: 'enrollment numbers, active counts and comparisons',
  school_overview: 'an overall status summary of the school',
  export_preview: 'prepare a data export (requires confirmation)',
  feature_help: 'how to use an EduOS feature or where a menu lives'
};

const ALLOWED_ARG_KEYS = new Set(['grade', 'section', 'status', 'q', 'studentId', 'term']);
const STATUSES = new Set(['active', 'transferred', 'graduated', 'withdrawn', 'suspended', 'inactive']);

// Keep only the arguments a tool actually understands, coerced to safe shapes, so
// model output can never smuggle unexpected fields into a query.
function sanitizeArgs(input) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input)) {
    if (!ALLOWED_ARG_KEYS.has(key) || value == null) continue;
    if (key === 'grade') {
      const n = parseInt(value, 10);
      if (Number.isInteger(n) && n >= 0 && n <= 12) out.grade = n;
    } else if (key === 'section') {
      const s = String(value).trim().toUpperCase();
      if (/^[A-Z]$/.test(s)) out.section = s;
    } else if (key === 'status') {
      const s = String(value).trim().toLowerCase();
      if (STATUSES.has(s)) out.status = s;
    } else {
      const s = String(value).trim().slice(0, 80);
      if (s) out[key] = s;
    }
  }
  return out;
}

function buildCatalog(ctx) {
  return availableTools(ctx)
    .map(t => `- ${t.tool}: ${TOOL_HINTS[t.tool] || t.label}`)
    .join('\n');
}

function buildPlanMessages({ ctx, message, catalog, observations }) {
  const seen = observations.length
    ? observations.map(o => `- ${o.tool}: ${String(o.result.summary || '').slice(0, MAX_OBSERVATION_SUMMARY)}`).join('\n')
    : '(nothing yet)';
  const system = `${BNEXUS_SELF}

As an agent you can call tools, and you are serving a ${ctx.roleLabel}. These are the ONLY tools your role may use:
${catalog}

Decide the next action for the user's request.
Respond with ONLY one JSON object, no prose, no markdown:
- To run a tool: {"tool":"tool_name","args":{}}
- To answer directly when no tool is needed (greetings, study advice, explanations): {"answer":"your reply"}

Rules:
- Call a tool ONLY when the request needs real school data. For greetings, definitions, encouragement or general study advice, use {"answer":...}.
- Allowed arg keys: grade (number), section (single letter), status, q (a name or student id), studentId, term.
- Never invent a tool name or an argument that is not listed.
- If a tool already succeeded below, do not call it again.
- Never say you lack access; if data is needed, request the tool that provides it.`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: `Already retrieved this turn:\n${seen}\n\nUser request: ${message}` }
  ];
}

/**
 * Run the bounded tool-selection loop.
 * @returns {Promise<{ok:boolean, error?:string, steps:string[], observations:Array,
 *            pending:object|null, denied:object|null, answer:string|null}>}
 */
async function runAgent({ ctx, message, model }) {
  const catalog = buildCatalog(ctx);
  const allowed = new Set(availableTools(ctx).map(t => t.tool));
  const observations = [];
  const steps = [];

  for (let i = 0; i < MAX_AGENT_STEPS; i++) {
    const messages = buildPlanMessages({ ctx, message, catalog, observations });
    const reply = await queryOllamaChatDetailed(messages, model || DEFAULT_MODEL, {
      numPredict: AGENT_NUM_PREDICT,
      timeout: AGENT_TIMEOUT
    });
    if (!reply.ok) {
      return { ok: false, error: reply.error, steps, observations, pending: null, denied: null, answer: null };
    }

    const parsed = extractJson(reply.text);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: true, steps, observations, pending: null, denied: null, answer: null };
    }

    const requested = typeof parsed.tool === 'string' ? parsed.tool.trim() : '';
    if (!requested) {
      const answer = typeof parsed.answer === 'string' ? parsed.answer.trim() : '';
      return { ok: true, steps, observations, pending: null, denied: null, answer: answer || null };
    }

    // The authorization gate: only a tool this role is allowed may run.
    if (!allowed.has(requested) || typeof tools[requested] !== 'function') {
      return { ok: true, steps, observations, pending: null, denied: { tool: requested, result: null }, answer: null };
    }

    const args = sanitizeArgs(parsed.args);
    const result = await tools[requested](ctx, args);
    steps.push(requested);

    if (result.requiresConfirmation) {
      return { ok: true, steps, observations, pending: { tool: requested, args, result }, denied: null, answer: null };
    }
    if (!result.ok && result.reason === 'denied') {
      return { ok: true, steps, observations, pending: null, denied: { tool: requested, result }, answer: null };
    }

    observations.push({ tool: requested, args, result });
    // Help is a definitive answer; do not keep looping.
    if (requested === 'feature_help') break;
  }

  return { ok: true, steps, observations, pending: null, denied: null, answer: null };
}

// Fold several tool results into one dataset for the engine to narrate.
function combineObservations(observations) {
  const toolsRun = observations.map(o => o.tool);
  const summary = observations
    .map(o => `[${o.tool}]\n${o.result.summary || ''}`.trim())
    .join('\n\n')
    .slice(0, MAX_COMBINED_SUMMARY);
  const blocks = observations.flatMap(o => o.result.blocks || []);
  const affected = observations.reduce((a, o) => a + (o.result.affected || 0), 0);
  return { toolsRun, summary, blocks, affected };
}

module.exports = { runAgent, combineObservations, sanitizeArgs, buildCatalog, TOOL_HINTS };
