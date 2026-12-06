// server/routes/displaySettings.js
// Tenant-wide display settings, mounted at /api/display-settings (behind login).
//   GET /   any signed-in user: { hiddenMenuItems: [...] } for their tenant
//   PUT /   administrators: { hiddenMenuItems: [...] } replaces the list
//
// hiddenMenuItems holds keys of top-menu items (shell/navigation.js MODULES)
// that the tenant does not want shown. Hiding an item only removes it from the
// menu: the pages and their subscription checks are unchanged.
// "admin" (Administration) can never be hidden, so an administrator can always
// get back here to undo a change.
const express = require('express');
const pool = require('../db');
const { requireAdmin } = require('../middleware/requireAdmin');

const router = express.Router();

const HIDEABLE = new Set(['home', 'assignments', 'forms', 'ba', 'rms']);
const NO_TENANT = 0; // users without a tenant share one row

let tableReady = null;
function ensureTable() {
  if (!tableReady) {
    tableReady = pool
      .query(`
        CREATE TABLE IF NOT EXISTS public.tenant_display_settings (
          tenant_id         integer PRIMARY KEY,
          hidden_menu_items text[]  NOT NULL DEFAULT '{}',
          updated_by        integer,
          updated_at        timestamptz NOT NULL DEFAULT now()
        )`)
      .catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

async function tenantOf(req) {
  const userId = Number(req.user?.id ?? req.user?.userId);
  if (!Number.isFinite(userId)) return NO_TENANT;
  const { rows } = await pool.query('SELECT tenant_id FROM users WHERE id = $1 LIMIT 1', [userId]);
  const t = Number(rows[0]?.tenant_id);
  return Number.isFinite(t) ? t : NO_TENANT;
}

router.get('/', async (req, res) => {
  try {
    await ensureTable();
    const tenantId = await tenantOf(req);
    const { rows } = await pool.query(
      'SELECT hidden_menu_items, updated_at FROM public.tenant_display_settings WHERE tenant_id = $1',
      [tenantId]
    );
    res.json({
      hiddenMenuItems: (rows[0]?.hidden_menu_items || []).filter((k) => HIDEABLE.has(k)),
      updatedAt: rows[0]?.updated_at || null,
    });
  } catch (e) {
    console.error('[display-settings] read failed:', e.message);
    res.status(500).json({ message: 'Could not load display settings' });
  }
});

router.put('/', requireAdmin, async (req, res) => {
  const list = req.body?.hiddenMenuItems;
  if (!Array.isArray(list) || list.some((k) => typeof k !== 'string')) {
    return res.status(400).json({ message: 'hiddenMenuItems must be a list of menu keys' });
  }
  const unknown = list.filter((k) => !HIDEABLE.has(k));
  if (unknown.length) {
    return res.status(400).json({ message: `These menu items cannot be hidden: ${unknown.join(', ')}` });
  }
  try {
    await ensureTable();
    const tenantId = await tenantOf(req);
    const hidden = [...new Set(list)];
    const { rows } = await pool.query(
      `INSERT INTO public.tenant_display_settings (tenant_id, hidden_menu_items, updated_by, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (tenant_id) DO UPDATE
         SET hidden_menu_items = EXCLUDED.hidden_menu_items,
             updated_by = EXCLUDED.updated_by,
             updated_at = now()
       RETURNING hidden_menu_items, updated_at`,
      [tenantId, hidden, Number(req.user?.id ?? req.user?.userId) || null]
    );
    res.json({ hiddenMenuItems: rows[0].hidden_menu_items, updatedAt: rows[0].updated_at });
  } catch (e) {
    console.error('[display-settings] save failed:', e.message);
    res.status(500).json({ message: 'Could not save display settings' });
  }
});

module.exports = router;
module.exports.HIDEABLE = HIDEABLE;
