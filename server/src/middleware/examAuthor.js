// Who may author exams and exam questions: exactly two bodies. Teachers who
// have at least one subject assigned to them, and accounts flagged as a higher
// exam creator -- the district/regional account that prepares the shared paper
// the school's staff then fill with questions. Directors and the academic
// coordinator review exams but never write them; the director's multi-school
// paper is a separate flow (the exam gateway) with its own director-only guard.
//
// This lives in middleware (not admin.js) because the AI question-generation
// route in exams.js needs the same rule: generating a paper writes questions,
// so it must not be open to every member of staff.
function examAuthorOnly(req, res, next) {
  if (req.session.higherExamCreator === true) return next();
  const role = req.session.liveRole || req.session.role;
  if (role === 'homeroom_teacher' || role === 'subject_teacher') {
    // Required lazily: the models barrel pulls in schemas that reach back for
    // auth helpers, so a top-level require would be circular.
    const { TeacherAssignment } = require('../models');
    return TeacherAssignment.countDocuments({
      schoolId: req.session.school_id,
      adminId: req.session.admin_id,
      assignmentType: 'subject'
    }).then((n) => {
      if (n > 0) return next();
      return res.status(403).json({
        error: 'You need at least one subject assigned to you before creating exams. Ask the academic coordinator to assign your subjects.'
      });
    }).catch(() => res.status(500).json({ error: 'Server error' }));
  }
  return res.status(403).json({ error: 'Only teachers with assigned subjects (or a higher exam creator) can create exams.' });
}

module.exports = { examAuthorOnly };
