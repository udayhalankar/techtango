// server/routes/tasks.js
// Workflow task endpoints, mounted at /api/workflows/tasks (behind verifyToken).
const router = require('express').Router();
const pool = require('../db');
const ctrl = require('../controllers/tasks');
const { isAdminUser } = require('../middleware/requireAdmin');

const DONE = new Set(['completed', 'rejected', 'cancelled']);

// Every :taskId route: the task must exist and belong to the current user
// (or be unassigned), unless the user is an admin. Finished tasks cannot change.
router.param('taskId', async (req, res, next, taskId) => {
  try {
    if (!/^\d+$/.test(String(taskId))) return res.status(400).json({ error: 'Invalid task id' });
    const { rows: [t] } = await pool.query(
      `SELECT id, status, assigned_to, assignee_id, assignee_email FROM workflow_tasks WHERE id = $1`,
      [Number(taskId)]
    );
    if (!t) return res.status(404).json({ error: 'Task not found' });

    const me = String(req.user?.id ?? req.user?.userId ?? '');
    const myEmail = String(req.user?.email || '').toLowerCase();
    const owners = [t.assigned_to, t.assignee_id].filter((v) => v !== null && v !== undefined && v !== '');
    const isMine =
      (!owners.length && !t.assignee_email) ||
      owners.some((v) => String(v) === me) ||
      (myEmail && String(t.assignee_email || '').toLowerCase() === myEmail);

    if (!isMine && !(await isAdminUser(me))) {
      return res.status(403).json({ error: 'This task is assigned to someone else' });
    }
    if (req.method !== 'GET' && DONE.has(String(t.status || '').toLowerCase())) {
      return res.status(409).json({ error: `Task is already ${t.status}` });
    }
    return next();
  } catch (e) {
    console.error('[tasks] access check failed:', e.message);
    return res.status(500).json({ error: 'Failed to load task' });
  }
});

router.get('/inbox', ctrl.getInbox);              // tasks assigned to me
router.get('/outbox', ctrl.getOutbox);            // instances I started (+ current status)
router.get('/:taskId', ctrl.getTaskById);         // one task (to render its form)
router.post('/:taskId/complete', ctrl.completeTaskAndAdvance);
router.post('/:taskId/save-draft', ctrl.saveDraft);
router.post('/:taskId/submit', ctrl.submitTask);  // completes + routes

module.exports = router;
