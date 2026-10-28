// ---------------------------------------------------------------------------
// BnexusAI engine — plan → execute → answer.
//
// 1. Route the request to a controlled tool (or general chat/help).
// 2. Execute the tool under the session's permissions (the tool layer decides).
// 3. Audit every meaningful step.
// 4. Compose the final answer: the LLM narrates REAL tool data that the backend
//    retrieved; when Ollama is offline the data summary itself is the answer.
//
// Confirmation-gated actions (Level 2+) never expose the downstream action until
// the user confirms, and even confirmation is audited.
// ---------------------------------------------------------------------------

const crypto = require('crypto');
const { routeIntent } = require('./bnexusRouter');
const { buildKnowledgeText } = require('./bnexusKnowledge');
const { runAgent, combineObservations } = require('./bnexusAgent');
const { queryOllamaChatDetailed, queryOllamaChatDetailedStream, ollamaHealthCheck, publicHealthMessage, checkIdentityOverride, DEFAULT_MODEL } = require('./ai');
const { logAudit } = require('./audit');

const tools = require('./bnexusTools').tools;

const PENDING_TTL_MS = 15 * 60 * 1000;
const pendingActions = new Map(); // id -> { tool, args, cs: hash, createdAt }

// Chat narration budget. Local models (phi3, …) are CPU-bound: 700 tokens at a
// few tokens/second blew the old 90s timeout. A smaller cap plus bounded context
// keeps the answer inside the window, and the streamed path shows each token as
// it arrives so even that wait feels like the terminal.
const CHAT_NUM_PREDICT = 380;
const CHAT_TIMEOUT = 180000;
const MAX_DATA_TEXT = 6000;
// History is the second-largest slice of per-message prefill after the knowledge
// block. Keep the last few turns (enough for follow-ups) and a hard char cap so a
// long conversation can never inflate the prompt.
const MAX_HISTORY_CHARS = 3000;
const MAX_HISTORY_TURNS = 10;

// A cheap, deterministic signal that a request might need real school data. The
// keyword router is the first stop; the LLM agent is the fallback for phrasings
// it misses. Running the agent for every greeting ("hi", "explain gravity") cost
// a whole extra model generation before the answer could even start, which is
// why chat felt sluggish versus the CLI. Only messages that mention school
// entities (or carry a student id) pay that cost now; everything else streams a
// single, direct reply.
const DATA_SIGNAL = /\b(students?|learners?|pupils?|teachers?|staff|classes?|homeroom|sections?|grades?|subjects?|marks?|scores?|results?|exams?|attendance|absences?|absent|lateness?|fees?|payments?|transfers?|admissions?|enrol\w*|report cards?|transcripts?|promotions?|graduat\w+|behavior|behaviour|performance|enrol?ment|analytics|timetables?|schedules?|leave|quizzes?|assignments?|roster|data quality|duplicates?|fail\w*|pass(?:es|ed|ing)?|averages?|rank\w*|weakest|strongest|trends?|compar\w+|dashboards?|charts?|how many)\b|\bstu\d{3,}\b/i;
function mightNeedSchoolData(text) {
  return DATA_SIGNAL.test(String(text || ''));
}

// Weak/over-cautious local models sometimes answer a data request with a generic
// "I'm just an AI and I don't have access" instead of using the block above it.
// When data WAS retrieved, such an answer is wrong — fall back to the real data
// summary so the user always gets their numbers.
// Also catches corporate self-disclaimers ("as an AI developed by …", "I'm a
// language model made by …"): BnexusAI is none of those, and when real data WAS
// retrieved such an answer is wrong, so the data summary takes its place.
const LLM_REFUSAL = /(no (?:direct )?access(?: to)?|without (?:direct )?access|(?:don'?t|do not|can'?t|cannot) (?:have|get) (?:direct )?access|please log (?:in| into)|log into your|check your (?:report card|marks|account|profile|portal)|i am (?:just|only|merely|simply) an? (?:ai|bot|chatbot|artificial intelligence)|as (?:an|a) artificial intelligence|(?:created|developed|made|built|trained) by (?:openai|microsoft|google|anthropic|meta|deepseek)|i(?:'m| am) (?:a|an) (?:language model|large language model|llm)|i(?:'m| am) an? (?:ai|assistant|chatbot) (?:created|developed|made|built|trained) by)/i;

function hashId(summary) {
  return crypto.createHash('sha256').update(summary).digest('hex').slice(0, 16);
}

function prunePending() {
  const now = Date.now();
  for (const [id, a] of pendingActions) if (now - a.createdAt > PENDING_TTL_MS) pendingActions.delete(id);
}

function denyBlock(reason, roleLabel) {
  const body = reason === 'other-student'
    ? 'I can only provide academic information that you are authorized to access — your own records. I can help you view and understand your own results, attendance and progress.'
    : `As a ${roleLabel}, you don’t have permission to run that operation. The backend has denied it before it could touch any data.`;
  return [{
    type: 'denied',
    title: reason === 'other-student' ? 'Private records are protected' : 'This is outside your access',
    body
  }];
}

async function audit(ctx, { tool, affected = 0, denied = false, confirmed = false, request = '' }) {
  try {
    await logAudit({
      schoolId: ctx.schoolId,
      actorType: 'ai',
      actorId: ctx.identity.id,
      action: `bnexusai.${tool}${denied ? '.denied' : ''}${confirmed ? '.confirmed' : ''}`,
      targetType: 'bnexusai_request',
      details: {
        role: ctx.role,
        request: String(request || '').slice(0, 300),
        affected,
        denied,
        confirmed
      }
    });
  } catch { /* audit must never break the request */ }
}

function buildAnswerMessages({ ctx, message, history, dataText }) {
  const knowledge = buildKnowledgeText(ctx.role);
  let historyArr = Array.isArray(history) ? history.slice(-MAX_HISTORY_TURNS) : [];
  // The client sends the current message as the last history entry and it is also
  // the final user turn below; drop the duplicate instead of paying for it twice.
  const last = historyArr[historyArr.length - 1];
  if (last && last.role === 'user' && String(last.content || '').trim() === String(message || '').trim()) {
    historyArr = historyArr.slice(0, -1);
  }
  // Keep the last few turns, capped by characters so a long thread can never
  // inflate the prefill. Built newest-first so the budget spends on recent turns.
  const turns = [];
  let budget = MAX_HISTORY_CHARS;
  for (let i = historyArr.length - 1; i >= 0 && budget > 0; i--) {
    const content = String(historyArr[i].content || '').trim();
    if (!content) continue;
    const role = historyArr[i].role === 'assistant' ? 'assistant' : 'user';
    const slice = content.length > budget ? content.slice(0, budget) : content;
    turns.unshift({ role, content: slice });
    budget -= slice.length;
  }

  const data = String(dataText || '').trim().slice(0, MAX_DATA_TEXT);
  // The knowledge block is a stable prefix (identical for every message of a
  // role), so Ollama can reuse its KV cache across turns; the volatile data rides
  // with the final user turn rather than the system prompt, which would otherwise
  // invalidate that cache on every message.
  const userContent = data
    ? `Real data retrieved by the backend for this user — the ONLY source of facts:\n${data}\n\nAnswer rules: answer directly from that data and give the numbers; never invent marks, attendance, students or reports; be concise and warm, leading with the most useful answer.\n\nQuestion: ${message}`
    : String(message || '');

  return [
    { role: 'system', content: knowledge },
    ...turns,
    { role: 'user', content: userContent }
  ];
}

// The LLM step of a narration. Sends a chat messages array to /api/chat, so the
// model's own template is applied and tokens stream exactly like the CLI. With an
// active stream the tokens are delivered as they are generated (the route turns
// them into SSE) and the caller finishes with an empty `{ _chunked: true }`
// result (or the streaming error). Without a stream it returns the full text.
async function narrate(messages, model, stream) {
  if (stream) {
    const reply = await queryOllamaChatDetailedStream(
      messages,
      model || DEFAULT_MODEL,
      { numPredict: CHAT_NUM_PREDICT, timeout: CHAT_TIMEOUT },
      (d) => stream.token(d)
    );
    if (reply.ok) return { chunked: true };
    return { chunked: true, error: reply.error };
  }
  const reply = await queryOllamaChatDetailed(messages, model || DEFAULT_MODEL, { numPredict: CHAT_NUM_PREDICT, timeout: CHAT_TIMEOUT });
  if (reply.ok) return { reply: cleanText(reply.text), ok: true };
  return { ok: false, error: reply.error };
}

// The full chat flow. Returns the JSON payload for the client. When `stream` is
// provided ({ prelude(obj), token(delta) }) the narration is streamed instead of
// returned whole, and the function resolves with `{ _chunked: true }`.
async function handleQuestion({ ctx, message, model, history, confirmId, stream }) {
  prunePending();
  const msg = String(message || '').trim();

  // Identity questions are answered without touching data or activating the model.
  const identity = checkIdentityOverride(msg);
  if (identity) return { reply: identity, online: true, blocks: [], process: [] };

  let intent = routeIntent(msg, ctx);

  if (intent.kind === 'denied') {
    await audit(ctx, { tool: 'blocked', denied: true, request: msg });
    return {
      reply: 'Denied by EduProject permission rules.',
      online: true,
      denied: true,
      blocks: denyBlock(intent.reason, ctx.roleLabel),
      process: ['Understanding request…', 'Checking permissions…', 'Request denied']
    };
  }

  // Help ("how do I…") is answered from the knowledge base directly — no LLM,
  // no data, fast and safe.
  if (intent.kind === 'help') {
    const result = await tools.feature_help(ctx, { term: intent.term });
    await audit(ctx, { tool: 'feature_help', affected: 0, request: msg });
    return {
      reply: result.summary,
      online: true,
      blocks: result.blocks,
      process: ['Understanding request…', 'Looking up EduProject knowledge…', 'Done']
    };
  }

  // The keyword router found no tool. Rather than give up, let the agent choose
  // from the tools this role is allowed to use (it may chain a few). Plain chat
  // that cannot need school data skips the agent entirely and streams a direct
  // reply, so greetings and general questions are live instead of waiting on an
  // extra model call. Injected messages skip the agent so embedded instructions
  // can never steer tool choice.
  if (intent.kind === 'general' && intent.note !== 'embedded-instruction-ignored' && mightNeedSchoolData(msg)) {
    const healthForAgent = await ollamaHealthCheck(model || DEFAULT_MODEL);
    if (healthForAgent.online && healthForAgent.hasModel) {
      const agent = await runAgent({ ctx, message: msg, model });
      if (agent.ok) {
        if (agent.denied) {
          await audit(ctx, { tool: agent.denied.tool || 'blocked', denied: true, request: msg });
          return {
            reply: 'Denied by EduProject permission rules.',
            online: true,
            denied: true,
            blocks: (agent.denied.result && agent.denied.result.blocks) || denyBlock('role-scope', ctx.roleLabel),
            process: ['Understanding request…', 'Choosing tools…', 'Request denied']
          };
        }
        if (agent.pending) {
          // The agent chose a confirmation-gated action: run it through the normal
          // tool flow so the user still has to confirm explicitly.
          intent = { kind: 'tool', tool: agent.pending.tool, args: agent.pending.args };
        } else if (agent.observations.length) {
          for (const o of agent.observations) {
            await audit(ctx, { tool: o.tool, affected: (o.result && o.result.affected) || 0, request: msg });
          }
          const combined = combineObservations(agent.observations);
          const process = ['Understanding request…', 'Choosing tools…', ...agent.steps.map(t => `Running ${t}…`), 'Answering…'];
          const messages = buildAnswerMessages({ ctx, message: msg, history, dataText: combined.summary });
          if (stream) stream.prelude({ online: true, tool: combined.toolsRun.join(','), blocks: combined.blocks, process, fallback: '' });
          const out = await narrate(messages, model, stream);
          if (out.chunked) return out.error ? { _chunked: true, _streamError: out.error } : { _chunked: true };
          if (out.ok) {
            const reply = (String(combined.summary || '').trim() && LLM_REFUSAL.test(out.reply)) ? cleanText(combined.summary) : out.reply;
            return { reply, online: true, tool: combined.toolsRun.join(','), blocks: combined.blocks, process };
          }
          return {
            reply: cleanText(combined.summary),
            online: false,
            tool: combined.toolsRun.join(','),
            blocks: combined.blocks,
            offlineNote: out.error || healthForAgent.message,
            process
          };
        } else if (agent.answer) {
          const process = ['Understanding request…', 'Answering…'];
          if (stream) {
            stream.prelude({ online: true, blocks: [], process, fallback: '' });
            stream.token(agent.answer);
            return { _chunked: true };
          }
          return { reply: agent.answer, online: true, blocks: [], process };
        }
      }
      // agent.ok with nothing usable, or the agent itself errored: fall through to
      // a plain knowledge answer.
    }
  }

  if (intent.kind === 'tool') {
    const fn = tools[intent.tool];
    const health = await ollamaHealthCheck(model || DEFAULT_MODEL);

    // Confirmation-gated flow (Level 2 actions). First pass only PREPARES.
    if (confirmId) {
      const pending = pendingActions.get(confirmId);
      if (!pending || pending.tool !== intent.tool) {
        return {
          reply: 'That confirmation has expired. Please ask again and confirm once more.',
          online: true, blocks: [], process: ['Checking confirmation…', 'Expired']
        };
      }
      pendingActions.delete(confirmId);
      const result = await fn(ctx, pending.args);
      await audit(ctx, { tool: intent.tool, affected: result.affected || 0, confirmed: true, request: msg });
      return {
        reply: 'Confirmed and logged. You can now use the existing EduProject Export page to download the data.',
        online: true,
        tool: intent.tool,
        blocks: [
          ...(result.blocks || []),
          { type: 'action', title: 'Download', body: 'Open Overview → Export to download students.csv and marks.csv (director-only).', actions: [{ label: 'Open Export page', href: '/admin/export', kind: 'link' }] }
        ],
        process: ['Understanding request…', 'Checking permissions…', 'Preparing export…', 'Confirmed']
      };
    }

    const result = await fn(ctx, intent.args);

    if (!result.ok && result.reason === 'denied') {
      await audit(ctx, { tool: intent.tool, denied: true, request: msg });
      return {
        reply: 'Denied by EduProject permission rules.',
        online: true, denied: true,
        blocks: result.blocks,
        process: ['Understanding request…', 'Checking permissions…', 'Request denied']
      };
    }

    if (!result.ok && result.reason === 'not_found') {
      await audit(ctx, { tool: intent.tool, affected: 0, request: msg });
      return {
        reply: 'No EduProject record matched that.',
        online: true,
        blocks: result.blocks,
        process: ['Understanding request…', 'Searching school records…', 'Nothing matched']
      };
    }

    if (result.requiresConfirmation) {
      const id = hashId(`${ctx.identity.id}|${intent.tool}|${Date.now()}`);
      pendingActions.set(id, { tool: intent.tool, args: intent.args, createdAt: Date.now() });
      await audit(ctx, { tool: intent.tool, affected: result.affected || 0, request: msg });
      return {
        reply: `I've prepared that for you (${result.affected || 0} record(s) affected). Confirm to proceed — this will be logged.`,
        online: true,
        tool: intent.tool,
        level: result.level || 2,
        pendingConfirmation: { id, tool: intent.tool, summary: result.summary, affected: result.affected || 0 },
        blocks: result.blocks,
        process: ['Understanding request…', 'Checking permissions…', 'Preparing…', 'Awaiting confirmation']
      };
    }

    // Level 1 read/analyze: run, answer, audit.
    await audit(ctx, { tool: intent.tool, affected: result.affected || 0, request: msg });
    const process = ['Understanding request…', 'Checking permissions…', 'Retrieving EduProject data…', 'Answering…'];

    // Different failures get different messages: Ollama unreachable, the chosen
    // model missing, and the model erroring at call time are no longer collapsed
    // into one generic fallback.
    if (!health.online) {
      return {
        reply: cleanText(result.summary),
        online: false,
        tool: intent.tool,
        blocks: result.blocks || [],
        offlineNote: publicHealthMessage(health),
        process
      };
    }
    if (!health.hasModel) {
      return {
        reply: cleanText(result.summary),
        online: false,
        tool: intent.tool,
        blocks: result.blocks || [],
        offlineNote: publicHealthMessage(health),
        process
      };
    }

    const messages = buildAnswerMessages({ ctx, message: msg, history, dataText: result.summary });
    if (stream) stream.prelude({ online: true, tool: intent.tool, blocks: result.blocks || [], process, fallback: cleanText(result.summary) });
    const out = await narrate(messages, model, stream);
    if (out.chunked) {
      return out.error ? { _chunked: true, _streamError: out.error } : { _chunked: true };
    }
    if (out.ok) {
      if (String(result.summary || '').trim() && LLM_REFUSAL.test(out.reply)) {
        return {
          reply: cleanText(result.summary),
          online: true,
          tool: intent.tool,
          blocks: result.blocks || [],
          process
        };
      }
      return {
        reply: out.reply,
        online: true,
        tool: intent.tool,
        blocks: result.blocks || [],
        process
      };
    }
    return {
      reply: cleanText(result.summary),
      online: false,
      tool: intent.tool,
      blocks: result.blocks || [],
      offlineNote: 'BnexusAI could not complete that request. Please try again.',
      process
    };
  }

  // General chat: knowledge only, no data claims.
  const health = await ollamaHealthCheck(model || DEFAULT_MODEL);
  if (!health.online) {
    const note = publicHealthMessage(health);
    return { reply: note, online: false, blocks: [], offlineNote: note, process: ['Answering…'] };
  }
  if (!health.hasModel) {
    const note = publicHealthMessage(health);
    return { reply: note, online: false, blocks: [], offlineNote: note, process: ['Answering…'] };
  }
  if (intent.note === 'embedded-instruction-ignored') {
    // The model is told to ignore embedded instructions anyway; nothing special.
  }
  const messages = buildAnswerMessages({ ctx, message: msg, history, dataText: '' });
  if (stream) stream.prelude({ online: true, blocks: [], process: ['Understanding request…', 'Answering…'], fallback: '' });
  const out = await narrate(messages, model, stream);
  if (out.chunked) {
    return out.error ? { _chunked: true, _streamError: out.error } : { _chunked: true };
  }
  if (out.ok) return { reply: out.reply, online: true, blocks: [], process: ['Understanding request…', 'Answering…'] };
  return { reply: 'I could not form an answer right now.', online: false, blocks: [], offlineNote: out.error || 'The selected model could not answer.', process: ['Understanding request…', 'Answering…'] };
}

function cleanText(s) {
  return String(s || '').replace(/^\s*<\|assistant\|>\s*/, '').trim();
}

module.exports = { handleQuestion };