// server/routes/dbdiag.js
// GET /api/db/diag — admin-only connection check for the running pool.
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { effectiveConfig } = require('../config/dbManager');
const { requireAdmin } = require('../middleware/requireAdmin');

router.get('/diag', requireAdmin, async (_req, res) => {
  try {
    const cfg = effectiveConfig();
    const { rows } = await pool.query('select current_user, current_database()');
    res.json({
      ok: true,
      cfg: {
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        database: cfg.database,
        ssl: !!cfg.ssl,
        hasPassword: typeof cfg.password === 'string' && cfg.password.length > 0,
      },
      whoami: rows[0],
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;
