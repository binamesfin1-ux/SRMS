const express = require('express');
const router = express.Router();
const { ExamSession } = require('../models');
const { requireStudent } = require('../middleware/auth');
const rateLimit = require('../middleware/rateLimit');
const { normalizeProctorEvent } = require('../services/proctor');
const { notifyAdmins } = require('../ws');

// Proctoring ingest.
//
// REPORT-ONLY: these endpoints record observations for staff review. They never
// grade, submit, or fail an exam -- that decision lives nowhere, on purpose.
//
// Two producers write here: the exam page (batched in-page signals) and the
// browser extension (tab/URL activity), which may fire while the exam tab is
// backgrounded and so cannot rely on the page's WebSocket. Both authenticate as
// the student and are checked against the session's owner.

const proctorLimiter = rateLimit({
  max: 300,
  windowMs: 60 * 1000,
  scope: 'exam.proctor',
  message: 'Too many proctoring reports. Slow down.'
});

// A hard ceiling per sitting, so a runaway or hostile client cannot grow one
// document without bound. Well above any plausible legitimate session.
const MAX_EVENTS_PER_SESSION = 2000;

function clientSource(body) {
  return body && body.source === 'extension' ? 'extension' : 'page';
}

async function ownedSession(req, sessionId) {
  if (!sessionId) return null;
  // Ownership is part of the filter, not a check afterwards: a student must not
  // be able to write proctor data into a classmate's session.
  return ExamSession.findOne({ _id: sessionId, studentId: req.session.student_id });
}

// POST /api/exams/proctor/events
// Body: { sessionId, source?: 'page'|'extension', events: [{ type, at, durationMs, url, title, keyCombo, detail }] }
// `events` is capped per request; unknown event types are dropped.
router.post('/proctor/events', requireStudent, proctorLimiter, async (req, res) => {
  try {
    const sessionId = req.body && req.body.sessionId;
    let incoming = Array.isArray(req.body && req.body.events) ? req.body.events : [];
    // Allow a single event posted directly as the body.
    if (incoming.length === 0 && req.body && req.body.type) incoming = [req.body];
    if (!sessionId) return res.status(400).json({ error: 'sessionId required' });
    if (incoming.length === 0) return res.json({ ok: true, recorded: 0 });

    const session = await ownedSession(req, sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    if (session.status !== 'in_progress') {
      return res.status(409).json({ error: 'Session is not in progress' });
    }

    const source = clientSource(req.body);
    let recorded = 0;
    let last = null;
    for (const raw of incoming.slice(0, 100)) {
      if ((session.cheatFlags || 0) >= MAX_EVENTS_PER_SESSION) break;
      session.cheatFlags = (session.cheatFlags || 0) + 1;
      const ev = normalizeProctorEvent(raw, { source, total: session.cheatFlags });
      if (!ev) {
        // Unrecognised type: undo the provisional increment rather than let the
        // counter drift away from the stored events.
        session.cheatFlags -= 1;
        continue;
      }
      session.cheatEvents.push(ev);
      last = ev;
      recorded += 1;
    }

    if (recorded > 0) {
      await session.save();
      // Live alert to invigilators, matching the in-page WebSocket path.
      notifyAdmins(String(session.schoolId || req.session.school_id), {
        type: 'cheat_alert',
        examId: String(session.examId),
        sessionId: String(session._id),
        studentId: req.session.student_id,
        event: last.type,
        durationMs: last.durationMs,
        url: last.url,
        title: last.title,
        keyCombo: last.keyCombo,
        flags: session.cheatFlags,
        at: last.at
      });
    }
    return res.json({ ok: true, recorded, cheatFlags: session.cheatFlags });
  } catch (err) {
    console.error('[proctor.js]', req.method, req.originalUrl, err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/exams/proctor/extension-ping
// The extension announces itself once per sitting so the paper records that
// coverage was present (and its version), instead of it being unknowable whether
// the absence of tab events meant "no switching" or "no extension".
router.post('/proctor/extension-ping', requireStudent, proctorLimiter, async (req, res) => {
  try {
    const sessionId = req.body && req.body.sessionId;
    const session = await ownedSession(req, sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    session.proctorExtensionSeen = true;
    const version = req.body && req.body.version;
    if (typeof version === 'string' && version) session.proctorExtensionVersion = version.slice(0, 40);
    await session.save();
    return res.json({ ok: true });
  } catch (err) {
    console.error('[proctor.js]', req.method, req.originalUrl, err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/exams/proctor/consent
// Records that the student acknowledged the monitoring notice before the paper
// opened. Stored on the sitting so a report can show the student was informed.
router.post('/proctor/consent', requireStudent, async (req, res) => {
  try {
    const sessionId = req.body && req.body.sessionId;
    const session = await ownedSession(req, sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    if (!session.monitoringConsentAt) session.monitoringConsentAt = new Date();
    await session.save();
    return res.json({ ok: true, monitoringConsentAt: session.monitoringConsentAt });
  } catch (err) {
    console.error('[proctor.js]', req.method, req.originalUrl, err);
    return res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
