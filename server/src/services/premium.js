const { School } = require('../models');

// A school is on the paid plan when either flag says so. The two are written
// together today (admin premium activate / payment verification), but reading
// both keeps a half-written record from silently downgrading a paying school.
async function schoolIsPremium(schoolId) {
  if (!schoolId) return false;
  const school = await School.findById(schoolId).select('isPremium premium').lean();
  if (!school) return false;
  return !!(school.isPremium || (school.premium && school.premium.active));
}

// Gate for AI-backed features. Answers 402 Payment Required so the client can
// tell "you need the Pro plan" apart from "you are not allowed at all".
function requirePremium(req, res, next) {
  schoolIsPremium(req.session.school_id)
    .then((premium) => {
      if (!premium) {
        return res.status(402).json({
          error: 'This is a Pro plan feature. Ask your director to upgrade the school to Pro.',
          premiumRequired: true
        });
      }
      next();
    })
    .catch((err) => {
      console.error('[premium]', err);
      res.status(500).json({ error: 'Server error' });
    });
}

module.exports = { schoolIsPremium, requirePremium };