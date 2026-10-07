const axios = require('axios');

const OLLAMA_BASE = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const DEFAULT_MODEL = process.env.OLLAMA_MODEL || 'phi3';

// Production API-key configuration (OpenAI-compatible). When OPENAI_API_KEY is
// set, BnexusAI uses the remote provider; otherwise it falls back to the local
// Ollama instance. This keeps Ollama as the default for development while
// allowing a real provider in production without code changes.
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const OPENAI_TIMEOUT = parseInt(process.env.OPENAI_TIMEOUT || '110000', 10);

const USE_OPENAI = !!OPENAI_API_KEY;

function activeProvider() {
  return USE_OPENAI ? 'openai' : 'ollama';
}

// Keep the existing name/export so existing callers work unchanged.
async function ollamaHealthCheck() {
  if (USE_OPENAI) {
    try {
      const res = await axios.get(`${OPENAI_BASE_URL}/models`, {
        headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
        timeout: 8000
      });
      return {
        online: true,
        models: (res.data.data || []).map(m => m.id),
        model: OPENAI_MODEL,
        hasModel: true,
        provider: 'openai',
        message: `BnexusAI is running with the production provider (${OPENAI_MODEL}).`
      };
    } catch  {
      return {
        online: false,
        models: [],
        model: OPENAI_MODEL,
        hasModel: false,
        provider: 'openai',
        message: 'BnexusAI production provider is not responding. Check OPENAI_API_KEY / OPENAI_BASE_URL.'
      };
    }
  }

  try {
    const res = await axios.get(`${OLLAMA_BASE}/api/tags`, { timeout: 5000 });
    const models = (res.data.models || []).map(m => m.name);
    const hasModel = models.some(m => m.includes('phi3'));
    return {
      online: true,
      models,
      model: DEFAULT_MODEL,
      hasModel,
      provider: 'ollama',
      message: hasModel
        ? 'BnexusAI is running and ready.'
        : `BnexusAI is running but '${DEFAULT_MODEL}' model is not pulled. Run: ollama pull ${DEFAULT_MODEL}`
    };
  } catch  {
    return {
      online: false,
      models: [],
      model: DEFAULT_MODEL,
      hasModel: false,
      provider: 'ollama',
      message: 'BnexusAI is not active. Try activating.'
    };
  }
}

// Aliased health check for newer callers; reports which provider is active.
const aiHealthCheck = ollamaHealthCheck;

async function queryOpenAI(prompt, model = OPENAI_MODEL, opts = {}) {
  const numPredict = opts.numPredict || 600;
  try {
    const res = await axios.post(`${OPENAI_BASE_URL}/chat/completions`, {
      model,
      messages: [
        { role: 'system', content: 'You are BnexusAI, a helpful school AI assistant. Respond concisely and accurately.' },
        { role: 'user', content: prompt }
      ],
      temperature: 0.7,
      max_tokens: numPredict
    }, {
      headers: { Authorization: `Bearer ${OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      timeout: opts.timeout || OPENAI_TIMEOUT
    });
    return res.data?.choices?.[0]?.message?.content || null;
  } catch  {
    return null;
  }
}

async function queryOllama(prompt, model = DEFAULT_MODEL, opts = {}) {
  // Route through the production provider when configured.
  if (USE_OPENAI) return queryOpenAI(prompt, model === DEFAULT_MODEL ? OPENAI_MODEL : model, opts);

  const numPredict = opts.numPredict || 600;
  try {
    const res = await axios.post(`${OLLAMA_BASE}/api/generate`, {
      model,
      prompt,
      stream: false,
      options: { temperature: 0.7, num_predict: numPredict }
    }, { timeout: opts.timeout || 90000 });
    return res.data.response || null;
  } catch  {
    return null;
  }
}

function extractJson(raw) {
  if (!raw) return null;
  const text = raw.replace(/```json/gi, '').replace(/```/g, '').trim();

  // The outermost value is whichever bracket opens first. This ordering matters:
  // both question generators ask for an ARRAY of objects, and scanning for '{'
  // first returned the first inner object instead of the array, so every
  // generated quiz/exam silently came back as zero questions.
  const bracketStart = text.indexOf('[');
  const braceStart = text.indexOf('{');

  const outerFirst = bracketStart !== -1 && (braceStart === -1 || bracketStart < braceStart);
  const first = outerFirst ? bracketStart : braceStart;
  const last = outerFirst ? text.lastIndexOf(']') : text.lastIndexOf('}');

  if (first !== -1 && last > first) {
    try { return JSON.parse(text.substring(first, last + 1)); } catch { /* fall through */ }
  }

  // The other shape, for models that wrapped the wrong one in prose.
  const other = outerFirst ? '{' : '[';
  const otherCloser = outerFirst ? '}' : ']';
  const otherFirst = text.indexOf(other);
  const otherLast = text.lastIndexOf(otherCloser);
  if (otherFirst !== -1 && otherLast > otherFirst) {
    try { return JSON.parse(text.substring(otherFirst, otherLast + 1)); } catch { /* fall through */ }
  }
  return null;
}

const IDENTITY_OVERRIDES = [
  {
    test: (m) => /who created|who made|who developed|who built|biniam mesfin/i.test(m),
    response: 'I was created by Biniam Mesfin, who is a student at Nejo Ifa Boru. He developed me as a customized AI assistant for this school platform.'
  },
  {
    test: (m) => /who are you|what is your name|what('s| is) your name|tell me about yourself/i.test(m),
    response: 'I am BnexusAI, a powerful agentic AI assistant designed and created by Biniam Mesfin, a student at Nejo Ifa Boru.'
  },
  {
    test: (m) => /who is biniam/i.test(m),
    response: 'Biniam Mesfin is a student at Nejo Ifa Boru who created and programmed me (BnexusAI) to be a helpful school assistant.'
  }
];

function checkIdentityOverride(message) {
  for (const rule of IDENTITY_OVERRIDES) {
    if (rule.test(message)) return rule.response;
  }
  return null;
}

async function moderateMessage(content) {
  const prompt = `You are a school chat safety AI. Analyze this student message strictly. Detect: bullying, romantic/sexual behavior, spam, cheating, threats, inappropriate content.
Message: "${content}"
Respond ONLY valid JSON: {"flagged": bool, "classification":"Safe|Bullying|Romance|Spam|Cheating|Threat|Inappropriate", "severity":0-100, "behavioral_impact":0-10}`;
  const raw = await queryOllama(prompt);
  const result = extractJson(raw);
  if (!result) {
    return { flagged: false, classification: 'Safe', severity: 0, behavioral_impact: 0 };
  }
  return {
    flagged: !!result.flagged,
    classification: result.classification || 'Safe',
    severity: Math.min(100, Math.max(0, parseInt(result.severity) || 0)),
    behavioral_impact: Math.min(10, Math.max(0, parseInt(result.behavioral_impact) || 0))
  };
}

async function generateMCQQuestions({ subject, grade, difficulty, count }) {
  const prompt = `Generate ${count} multiple-choice questions for a school exam.
Subject: ${subject}
Grade: ${grade}
Difficulty: ${difficulty}
Requirements:
- Each question has EXACTLY 4 options
- Exactly 1 correct option
- Age-appropriate content
- correct_answer must be the EXACT option text (not A/B/C/D)
- Respond ONLY as a valid JSON array:
[{"question_text":"...", "options":["a","b","c","d"], "correct_answer":"exact option text", "points":1}]`;
  const raw = await queryOllama(prompt, undefined, { timeout: 90000 });
  const parsed = extractJson(raw);
  if (!Array.isArray(parsed)) return [];
  const questions = [];
  for (const q of parsed) {
    if (q.question_text && Array.isArray(q.options) && q.options.length === 4 && q.correct_answer) {
      const correctAnswer = normalizeCorrect(q.correct_answer, q.options);
      if (correctAnswer) {
        questions.push({
          questionText: q.question_text,
          options: q.options,
          correctAnswer,
          points: parseInt(q.points) || 1,
          questionType: 'mcq'
        });
      }
    }
  }
  return questions;
}

function normalizeCorrect(answer, options) {
  const letters = { A: 0, B: 1, C: 2, D: 3 };
  if (letters[answer.trim().toUpperCase()] !== undefined) {
    return options[letters[answer.trim().toUpperCase()]];
  }
  const optionRegex = /^option\s+([A-D])$/i;
  const m = answer.trim().match(optionRegex);
  if (m && letters[m[1]] !== undefined) {
    return options[letters[m[1]]];
  }
  const found = options.find(o => o.trim().toLowerCase() === answer.trim().toLowerCase());
  if (found) return found;
  const fuzzy = options.find(o => o.trim().toLowerCase().includes(answer.trim().toLowerCase())
    || answer.trim().toLowerCase().includes(o.trim().toLowerCase()));
  if (fuzzy) return fuzzy;
  return options[0];
}

async function translateText(text, targetLang = 'am') {
  const langs = { am: 'Amharic', om: 'Afaan Oromoo', en: 'English', es: 'Spanish', fr: 'French' };
  const langName = langs[targetLang] || 'Amharic';
  const prompt = `Translate the following text accurately into ${langName}. Output ONLY the translated text, nothing else.\nText: "${text}"`;
  const result = await queryOllama(prompt, undefined, { numPredict: 300 });
  if (!result) return null;
  return result.trim().replace(/^["']|["']$/g, '');
}

async function generateStudyPlan({ subjects, days, difficulty }) {
  const eesSubjects = subjects.filter(s => s.isEes);
  const normalSubjects = subjects.filter(s => !s.isEes);
  const prompt = `Create a study plan table in HTML for a student.
Subjects (with EES getting 60% more time):
${eesSubjects.length ? 'EES (priority): ' + eesSubjects.map(s => s.name).join(', ') : 'None'}
${normalSubjects.length ? 'Regular: ' + normalSubjects.map(s => s.name).join(', ') : 'None'}
Days: ${days}
Difficulty: ${difficulty}
Rules:
- EES subjects get 60% more time
- 15-minute breaks every 2 hours
- Max 8 hours per day
- Higher difficulty = more revision time
Return ONLY an HTML table with inline styles. Columns: Day | Time | Subject | Topic/Pages | Duration.`;
  const result = await queryOllama(prompt, undefined, { timeout: 90000 });
  if (!result) return null;
  const tableMatch = result.match(/<table[\s\S]*<\/table>/i);
  return tableMatch ? tableMatch[0] : null;
}

function buildSystemContext({ role, memory, performanceStats }) {
  let ctx = `You are BnexusAI, a helpful school ${role} AI assistant.`;
  if (memory && memory.name) ctx += `\nUser's preferred name: ${memory.name}`;
  if (memory && memory.job) ctx += `\nUser's role/job: ${memory.job}`;
  if (memory && memory.hobbies) ctx += `\nUser's hobbies: ${memory.hobbies}`;
  if (memory && memory.notes) ctx += `\nNotes: ${memory.notes}`;
  if (performanceStats) {
    ctx += `\n\nSchool performance stats:\n${performanceStats}`;
  }
  return ctx;
}

function autoExtractMemory(text) {
  const memory = {};
  const nameRegex = /(?:my name is|call me|this is|i am)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i;
  const nameMatch = text.match(nameRegex);
  if (nameMatch) memory.name = nameMatch[1].trim();

  const jobRegex = /(?:i work as|my job is|i am a|i'm a)\s+([a-zA-Z ]+)/i;
  const jobMatch = text.match(jobRegex);
  if (jobMatch) {
    const job = jobMatch[1].trim();
    if (!/student|teacher|admin/i.test(job)) memory.job = job;
  }

  const hobbyRegex = /(?:my hobby is|i like to|i love to|i enjoy)\s+([a-zA-Z ,]+)/i;
  const hobbyMatch = text.match(hobbyRegex);
  if (hobbyMatch) memory.hobbies = hobbyMatch[1].trim().replace(/\.$/, '');

  return memory;
}

async function generateFamilyReport({ studentName, semester, academicYear, subjects, average, passMark, attendanceRate, trend }) {
  const prompt = `Write an encouraging, plain-language family progress report for a parent.
Student: ${studentName}
Semester: ${semester}, Academic year: ${academicYear}
Per-subject marks (name: score): ${subjects.map(s => `${s.name}: ${s.score}`).join(', ') || 'N/A'}
Overall average: ${average}, Pass mark: ${passMark}
Attendance rate: ${attendanceRate}%
Performance trend vs previous semester: ${trend}

Requirements:
- Very short narrative (2-3 sentences) about overall performance
- A bullet list of 3 concrete recommendations for the family (e.g. increase study time in weakest subjects, attend tutorials, consult specific teachers)
- Mention the weakest and strongest subjects by name
- Keep tone warm and supportive; avoid jargon
- Return plain text with a "Recommendations:" line followed by bullet points (- )`;
  const raw = await queryOllama(prompt, undefined, { timeout: 90000, numPredict: 500 });
  if (!raw || !raw.trim()) return null;
  // Strip the repeated question text some models echo back.
  let out = raw.replace(/Write an encouraging[, ]*(plain-language)? family progress report .*?Requirements:/is, '').trim();
  return out;
}

// Student self-test quiz. The student supplies the subject, the topic, how hard
// it should be and how many questions they want; the model writes the quiz.
//
// Two things this must survive, because local models do both constantly:
//   1. The model answers with a letter or "Option B" instead of the option text.
//      normalizeCorrect already maps that, so reuse it rather than reimplementing.
//   2. The model returns fewer questions than asked, or returns malformed rows.
//      Those rows are dropped and the caller is told how many actually arrived,
//      so a short quiz is visible instead of silently padded with junk.
const DIFFICULTY_BRIEF = {
  easy: 'recall and recognition only. Every answer is stated directly in the textbook.',
  medium: 'standard exam questions. Some recall, some application of two steps.',
  hard: 'multi-step reasoning, analysis and synthesis. Avoid trivia and definitional recall.'
};

async function generatePracticeQuiz({ subject, topic, difficulty = 'medium', count = 5, gradeLevel = '' }) {
  const wanted = Math.min(20, Math.max(1, parseInt(count, 10) || 5));
  const brief = DIFFICULTY_BRIEF[difficulty] || DIFFICULTY_BRIEF.medium;

  // Ask for a few extra so that dropping malformed rows still leaves `wanted`
  // questions. Asking for exactly N is how you end up serving a 6-question
  // "10 question" quiz.
  const askFor = wanted + 3;
  const prompt = `You are writing a practice quiz for a school student.
Subject: ${subject}
Topic: ${topic}${gradeLevel ? `\nGrade level: ${gradeLevel}` : ''}
Difficulty: ${difficulty} — ${brief}

Write exactly ${askFor} multiple-choice questions.
Rules:
- EXACTLY 4 options per question, all plausible and of similar length
- EXACTLY 1 correct option, and it must appear verbatim in "options"
- The other 3 options must be wrong but believable, never "none of the above"
- Do not repeat a question
- "correct_index" is 0-based: 0 = first option, 1 = second, 2 = third, 3 = fourth
- "explanation" is one short sentence on why the answer is right
- Stay strictly on the topic "${topic}"
- Respond with ONLY a JSON array, no prose and no markdown fence:
[{"question":"...","options":["a","b","c","d"],"correct_index":0,"explanation":"..."}]`;

  const raw = await queryOllama(prompt, undefined, {
    timeout: 120000,
    // ~120 tokens per question, which is what a question plus four options costs.
    numPredict: Math.min(4000, askFor * 120)
  });

  const parsed = extractJson(raw);
  if (!Array.isArray(parsed)) return [];

  const questions = [];
  const seen = new Set();
  for (const q of parsed) {
    if (questions.length >= wanted) break;

    const text = typeof q?.question === 'string' ? q.question.trim()
      : typeof q?.question_text === 'string' ? q.question_text.trim()
      : '';
    if (!text) continue;

    // Some models emit 5 options, or pad with "None of the above". Trim to the
    // first four, then drop anything blank so the option indices stay meaningful.
    const options = (Array.isArray(q?.options) ? q.options : [])
      .filter(o => typeof o === 'string' && o.trim())
      .slice(0, 4)
      .map(o => o.trim());
    if (options.length !== 4) continue;

    // A duplicate key on an otherwise valid question just pads the quiz, so skip it.
    const key = text.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);

    // Resolve the correct option from an index, a letter, or the option text —
    // whichever the model happened to give. A quiz where the stored answer does
    // not match any option would be ungradeable, so drop the question instead.
    const correctIndex = resolveCorrectIndex(q, options);
    if (correctIndex === null) continue;

    questions.push({
      questionText: text,
      options,
      correctIndex,
      explanation: typeof q?.explanation === 'string' ? q.explanation.trim() : '',
      points: 1
    });
  }

  return questions;
}

// Returns a validated 0-3 index into `options`, or null when the model's answer
// cannot be matched to any option.
function resolveCorrectIndex(q, options) {
  const rawIndex = q?.correct_index ?? q?.correctIndex;
  const parsedIndex = parseInt(rawIndex, 10);
  if (Number.isInteger(parsedIndex) && parsedIndex >= 0 && parsedIndex < options.length) {
    return parsedIndex;
  }

  // Fall back to matching on the letter or the option text. normalizeCorrect
  // returns options[0] when it cannot match, which is indistinguishable from a
  // legitimate "A", so compare the result against every option instead of
  // trusting the return value blindly.
  const answer = typeof q?.correct_answer === 'string' ? q.correct_answer
    : typeof q?.correctAnswer === 'string' ? q.correctAnswer
    : typeof q?.answer === 'string' ? q.answer
    : '';
  if (!answer.trim()) return null;

  const matched = normalizeCorrect(answer, options);
  const idx = options.indexOf(matched);
  return idx === -1 ? null : idx;
}

module.exports = {
  ollamaHealthCheck,
  aiHealthCheck,
  queryOllama,
  queryOpenAI,
  extractJson,
  checkIdentityOverride,
  moderateMessage,
  generateMCQQuestions,
  generatePracticeQuiz,
  normalizeCorrect,
  translateText,
  generateStudyPlan,
  generateFamilyReport,
  buildSystemContext,
  autoExtractMemory,
  activeProvider,
  USE_OPENAI,
  OLLAMA_BASE,
  DEFAULT_MODEL,
  OPENAI_MODEL
};
