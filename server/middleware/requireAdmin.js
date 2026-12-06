// server/middleware/requireAdmin.js
// Allows the request through only when the logged-in user has an admin role.
// The login JWT does not carry a role, so the role is read from users.role on
// every call; a role change therefore takes effect immediately.
const pool = require('../db');

const ADMIN_ROLES = new Set(['admin', 'superadmin', 'super_admin', 'tenant_admin']);

async function isAdminUser(userId) {
  if (!Number.isFinite(Number(userId))) return false;
  const { rows } = await pool.query('SELECT role FROM users WHERE id = $1 LIMIT 1', [Number(userId)]);
  const role = String(rows[0]?.role || '').toLowerCase();
  return ADMIN_ROLES.has(role);
}

function requireAdmin(req, res, next) {
  const userId = req.user?.id ?? req.user?.userId;
  if (!userId) return res.status(401).json({ message: 'Not authenticated' });
  isAdminUser(userId)
    .then((ok) => {
      if (!ok) return res.status(403).json({ message: 'Administrator access required' });
      req.isAdmin = true;
      return next();
    })
    .catch((e) => {
      console.error('[requireAdmin] role lookup failed:', e.message);
      res.status(500).json({ message: 'Could not verify permissions' });
    });
}

module.exports = { requireAdmin, isAdminUser, ADMIN_ROLES };
