const { AuditLog } = require('../models');

async function logAudit({ schoolId, actorType = 'system', actorId = '', action, targetType = '', targetId = '', details = {} }) {
  try {
    await AuditLog.create({ schoolId, actorType, actorId, action, targetType, targetId, details });
  } catch (err) {
    console.error('AuditLog error:', err.message);
  }
}

module.exports = { logAudit };
