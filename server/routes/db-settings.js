// server/routes/db-settings.js
// Admin-only database settings, mounted at /api/admin/db-settings.
//   GET  /       current settings (never the password)
//   POST /test   test settings without saving
//   POST /       test, then save to config/dbconfig.json (applies after restart)
const express = require('express');
const router = express.Router();

const { effectiveConfig, testConnection, applyRaw, loadRaw } = require('../config/dbManager');
const { requireAdmin } = require('../middleware/requireAdmin');

router.use(requireAdmin);

// The saved password is reused only when the request targets the same server,
// database and user, so it can never be sent to a different host.
function resolvePassword(body) {
  const given = body.DB_PASSWORD;
  if (given !== undefined && given !== null && given !== '') return String(given);
  const cur = effectiveConfig();
  const sameTarget =
    String(body.DB_HOST || '') === String(cur.host || '') &&
    Number(body.DB_PORT) === Number(cur.port) &&
    String(body.DB_NAME || '') === String(cur.database || '') &&
    String(body.DB_USER || '') === String(cur.user || '');
  if (!sameTarget) return null;
  return String(loadRaw().DB_PASSWORD ?? cur.password ?? '');
}

function requireFields(body) {
  for (const k of ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER']) {
    if (!body[k]) return `Missing ${k}`;
  }
  return null;
}

router.get('/', (_req, res) => {
  const cfg = effectiveConfig();
  res.json({
    DB_HOST: cfg.host,
    DB_PORT: cfg.port,
    DB_NAME: cfg.database,
    DB_USER: cfg.user,
    DB_SSL: !!cfg.ssl,
  });
});

router.post('/test', async (req, res) => {
  const body = req.body || {};
  const missing = requireFields(body);
  if (missing) return res.status(400).json({ ok: false, message: missing });

  const password = resolvePassword(body);
  if (password === null) {
    return res.status(400).json({ ok: false, message: 'Enter the password for this server, database and user.' });
  }
  try {
    await testConnection({
      host: body.DB_HOST,
      port: Number(body.DB_PORT),
      database: body.DB_NAME,
      user: body.DB_USER,
      password,
      ssl: body.DB_SSL ? { rejectUnauthorized: false } : false,
      max: 1,
      connectionTimeoutMillis: 5000,
    });
    res.json({ ok: true, message: 'Connection OK' });
  } catch (e) {
    res.status(400).json({ ok: false, message: e.message });
  }
});

router.post('/', async (req, res) => {
  const body = req.body || {};
  const missing = requireFields(body);
  if (missing) return res.status(400).json({ ok: false, message: missing });

  const password = resolvePassword(body);
  if (password === null) {
    return res.status(400).json({ ok: false, message: 'Enter the password for this server, database and user.' });
  }
  try {
    const { envOverrides } = await applyRaw({ ...body, DB_PASSWORD: password });
    const note = envOverrides.length
      ? ` Note: ${envOverrides.join(', ')} ${envOverrides.length === 1 ? 'is' : 'are'} also set in server/.env, which takes precedence.`
      : '';
    res.json({ ok: true, message: `Saved. Restart the server to apply.${note}` });
  } catch (e) {
    res.status(400).json({ ok: false, message: e.message });
  }
});

module.exports = router;
