// Phone-in-frame detection state for the camera monitor.
//
// The detector itself is COCO-SSD (a local model; see camera-preload.js). This
// module owns the part that must be predictable and testable: one detection is
// not enough, a phone-shaped object has to stay in frame for a second
// confirmation, and the same phone must not create a burst of snapshots.
//
// It never decides a grade. A confirmed detection becomes one proctoring
// observation with a still image for the invigilator.

const PHONE_CLASS = 'cell phone';
const DEFAULT_MIN_SCORE = 0.5;
const DEFAULT_CONFIRMATIONS = 2;
const DEFAULT_COOLDOWN_MS = 12000;

// Best `cell phone` detection at or above the score floor, or null.
function findPhone(detections, minScore = DEFAULT_MIN_SCORE) {
  if (!Array.isArray(detections)) return null;
  let best = null;
  for (const detection of detections) {
    if (!detection || detection.class !== PHONE_CLASS) continue;
    const score = Number(detection.score);
    if (!Number.isFinite(score) || score < minScore) continue;
    if (!best || score > best.score) {
      best = {
        score,
        // Bounding box is useful for a future crop/preview; keep it primitive so
        // this module stays Electron-free and easy to test.
        bbox: Array.isArray(detection.bbox) ? detection.bbox.slice(0, 4) : []
      };
    }
  }
  return best;
}

// A tiny state machine: `observe()` is called once per detector frame.
// - one frame below the score floor clears the streak
// - `confirmations` consecutive frames above it trigger
// - `cooldownMs` suppresses another trigger for the same phone
function createPhoneWatch({
  minScore = DEFAULT_MIN_SCORE,
  confirmations = DEFAULT_CONFIRMATIONS,
  cooldownMs = DEFAULT_COOLDOWN_MS
} = {}) {
  const need = Math.max(1, Math.floor(Number(confirmations) || DEFAULT_CONFIRMATIONS));
  const cooldown = Math.max(0, Number(cooldownMs) || 0);
  let streak = 0;
  let lastTriggerAt = null;

  return {
    observe(detections, now = Date.now()) {
      const hit = findPhone(detections, minScore);
      if (!hit) {
        streak = 0;
        return { trigger: false, score: 0, bbox: [], streak };
      }
      streak += 1;
      if (streak < need) {
        return { trigger: false, score: hit.score, bbox: hit.bbox, streak };
      }
      if (lastTriggerAt !== null && now - lastTriggerAt < cooldown) {
        return { trigger: false, score: hit.score, bbox: hit.bbox, streak, cooldown: true };
      }
      lastTriggerAt = now;
      // Start a fresh streak after a report, so the next snapshot needs the same
      // confirmation rather than firing on every following frame.
      streak = 0;
      return { trigger: true, score: hit.score, bbox: hit.bbox, streak };
    },
    reset() {
      streak = 0;
      lastTriggerAt = null;
    }
  };
}

module.exports = {
  PHONE_CLASS,
  DEFAULT_MIN_SCORE,
  DEFAULT_CONFIRMATIONS,
  DEFAULT_COOLDOWN_MS,
  findPhone,
  createPhoneWatch
};
