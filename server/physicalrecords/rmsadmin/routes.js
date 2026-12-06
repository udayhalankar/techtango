// server/physicalrecords/rmsadmin/routes.js
// Backend for the RMS sidebar pages, mounted at /api/rmsadmin
// (behind verifyToken + checkSubscription('RMS')).
//
//   GET    /dashboard              counts and recent requests
//   GET    /requests               RMS requests (q, status, type filters)
//   GET    /reports                aggregates for the Reports page
//   GET    /data-summary           row counts per RMS data set
//   GET    /billing                subscriptions with module prices
//   CRUD   /tenants, /subtenants   admin only
//   GET    /users                  admin only (Roles page)
//   PATCH  /users/:id/role         admin only
//
// Scoping: admins see every tenant. Other users see their own tenant's rows
// plus legacy rows that have no tenant yet (most RMS rows predate tenant_id).
const express = require('express');
const pool = require('../../db');
const { requireAdmin, isAdminUser } = require('../../middleware/requireAdmin');

const router = express.Router();

const ROLE_VALUES = ['admin', 'tenant_admin', 'manager', 'user'];

async function scope(req) {
  const admin = await isAdminUser(req.user?.id);
  const tenantId = Number.isFinite(Number(req.user?.tenant_id)) ? Number(req.user.tenant_id) : null;
  return { admin, tenantId };
}

// SQL fragment limiting rows to the caller's tenant (or nothing for admins).
function tenantFilter(s, column, params) {
  if (s.admin) return 'TRUE';
  if (s.tenantId === null) return `${column} IS NULL`;
  params.push(s.tenantId);
  return `(${column} = $${params.length} OR ${column} IS NULL)`;
}

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((e) => {
    console.error(`[rmsadmin] ${req.method} ${req.originalUrl}:`, e.message);
    res.status(500).json({ error: 'Request failed' });
  });

// ── Who am I (lets the UI hide admin-only pages) ─────────────────────────────
router.get('/me', wrap(async (req, res) => {
  const s = await scope(req);
  res.json({ isAdmin: s.admin, tenantId: s.tenantId });
}));

// ── Dashboard ────────────────────────────────────────────────────────────────
router.get('/dashboard', wrap(async (req, res) => {
  const s = await scope(req);
  const p1 = []; const fReq = tenantFilter(s, 'tenant_id', p1);
  const p2 = []; const fAsg = tenantFilter(s, 'tenant_id', p2);
  const p3 = []; const fFile = tenantFilter(s, 'COALESCE(tenant_id, tenantid)', p3);
  const p4 = []; const fBin = tenantFilter(s, 'tenant_id', p4);

  const [reqTotals, byStatus, byType, asg, files, bins, recent] = await Promise.all([
    pool.query(`SELECT count(*)::int AS total,
                       count(*) FILTER (WHERE request_status <> 'Request_Closed')::int AS open,
                       count(*) FILTER (WHERE date_created >= now() - interval '30 days')::int AS last30
                  FROM rm_request WHERE ${fReq}`, p1),
    pool.query(`SELECT COALESCE(request_status,'Unknown') AS label, count(*)::int AS n
                  FROM rm_request WHERE ${fReq} GROUP BY 1 ORDER BY 2 DESC`, p1),
    pool.query(`SELECT COALESCE(request_type,'Unknown') AS label, count(*)::int AS n
                  FROM rm_request WHERE ${fReq} GROUP BY 1 ORDER BY 2 DESC`, p1),
    pool.query(`SELECT COALESCE(assignment_status,'Unknown') AS label, count(*)::int AS n
                  FROM rm_assignments WHERE ${fAsg} GROUP BY 1 ORDER BY 2 DESC`, p2),
    pool.query(`SELECT COALESCE(filestatus,'Unknown') AS label, count(*)::int AS n
                  FROM rmfilemaster WHERE ${fFile} GROUP BY 1 ORDER BY 2 DESC`, p3),
    pool.query(`SELECT count(*)::int AS n FROM rmbinmaster WHERE ${fBin}`, p4),
    pool.query(`SELECT request_id, request_type, request_status, date_created
                  FROM rm_request WHERE ${fReq}
                 ORDER BY date_created DESC NULLS LAST, request_id DESC LIMIT 10`, p1),
  ]);

  const totalFiles = files.rows.reduce((a, r) => a + r.n, 0);
  res.json({
    requests: reqTotals.rows[0],
    requestsByStatus: byStatus.rows,
    requestsByType: byType.rows,
    assignmentsByStatus: asg.rows,
    filesByStatus: files.rows,
    totals: { files: totalFiles, bins: bins.rows[0].n },
    recentRequests: recent.rows,
  });
}));

// ── Requests ─────────────────────────────────────────────────────────────────
router.get('/requests', wrap(async (req, res) => {
  const s = await scope(req);
  const params = [];
  const where = [tenantFilter(s, 'r.tenant_id', params)];
  const q = String(req.query.q || '').trim();
  if (q) {
    params.push(`%${q}%`);
    where.push(`(r.request_id::text ILIKE $${params.length} OR r.request_type ILIKE $${params.length}
                 OR r.request_status ILIKE $${params.length} OR r.instructions ILIKE $${params.length})`);
  }
  if (req.query.status) { params.push(String(req.query.status)); where.push(`r.request_status = $${params.length}`); }
  if (req.query.type)   { params.push(String(req.query.type));   where.push(`r.request_type = $${params.length}`); }

  const { rows } = await pool.query(
    `SELECT r.request_id AS id, r.request_id, r.request_type, r.request_category, r.request_status,
            r.material_qty, r.date_created, r.request_close_date, r.created_by,
            st.subtenantname AS subtenant
       FROM rm_request r
       LEFT JOIN subtenants st ON st.id = r.sub_tenant_id
      WHERE ${where.join(' AND ')}
      ORDER BY r.date_created DESC NULLS LAST, r.request_id DESC
      LIMIT 500`,
    params
  );
  res.json({ items: rows });
}));

// ── Reports ──────────────────────────────────────────────────────────────────
router.get('/reports', wrap(async (req, res) => {
  const s = await scope(req);
  const p1 = []; const fReq = tenantFilter(s, 'tenant_id', p1);
  const p2 = []; const fAsg = tenantFilter(s, 'a.tenant_id', p2);
  const p3 = []; const fOtp = tenantFilter(s, 'tenant_id', p3);

  const [monthly, turnaround, byAssignee, otp] = await Promise.all([
    pool.query(`SELECT to_char(date_trunc('month', date_created), 'YYYY-MM') AS month,
                       count(*)::int AS created,
                       count(*) FILTER (WHERE request_status = 'Request_Closed')::int AS closed
                  FROM rm_request
                 WHERE ${fReq} AND date_created >= date_trunc('month', now()) - interval '11 months'
                 GROUP BY 1 ORDER BY 1`, p1),
    // request_close_date is stored as text; only ISO-looking values are used.
    pool.query(`SELECT COALESCE(request_type,'Unknown') AS request_type,
                       count(*)::int AS closed,
                       round(avg(extract(epoch FROM (close_ts - date_created)) / 86400)::numeric, 1) AS avg_days
                  FROM (SELECT request_type, date_created,
                               CASE WHEN request_close_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
                                    THEN request_close_date::timestamp END AS close_ts
                          FROM rm_request WHERE ${fReq}) x
                 WHERE close_ts IS NOT NULL AND date_created IS NOT NULL
                 GROUP BY 1 ORDER BY 2 DESC`, p1),
    pool.query(`SELECT COALESCE(NULLIF(a.user_assigned_to_name,''), a.user_assigned_to::text, 'Unassigned') AS assignee,
                       count(*)::int AS total,
                       count(*) FILTER (WHERE a.assignment_status = 'Completed')::int AS completed,
                       count(*) FILTER (WHERE a.assignment_status <> 'Completed')::int AS open
                  FROM rm_assignments a
                 WHERE ${fAsg}
                 GROUP BY 1 ORDER BY 2 DESC LIMIT 20`, p2),
    pool.query(`SELECT count(*)::int AS attempts,
                       count(*) FILTER (WHERE success IS TRUE)::int AS succeeded,
                       count(*) FILTER (WHERE success IS NOT TRUE)::int AS failed
                  FROM rm_assignment_otp_audit WHERE ${fOtp}`, p3),
  ]);

  res.json({
    monthly: monthly.rows,
    turnaround: turnaround.rows,
    byAssignee: byAssignee.rows,
    otp: otp.rows[0],
  });
}));

// ── Data management summary ──────────────────────────────────────────────────
const DATA_SETS = [
  { key: 'requests', label: 'Requests', table: 'rm_request', tenantCol: 'tenant_id', link: '/rmsadmin/requests' },
  { key: 'assignments', label: 'Assignments', table: 'rm_assignments', tenantCol: 'tenant_id', link: '/rcassignments' },
  { key: 'files', label: 'Files', table: 'rmfilemaster', tenantCol: 'COALESCE(tenant_id, tenantid)', link: '/registernew' },
  { key: 'bins', label: 'Bins / boxes', table: 'rmbinmaster', tenantCol: 'tenant_id', link: '/registernew' },
  { key: 'locations', label: 'Locations', table: 'rm_location', tenantCol: 'tenant_id', link: '/rmconfig/locations' },
  { key: 'classifications', label: 'Classifications', table: 'rm_classification', tenantCol: 'tenant_id', link: '/rmconfig/classifications' },
  { key: 'retention', label: 'Retention policies', table: 'rm_retention_policy', tenantCol: 'tenant_id', link: '/rmconfig/retention-policies' },
  { key: 'fileplan', label: 'File plan nodes', table: 'rm_fileplan_node', tenantCol: 'tenant_id', link: '/rmconfig/fileplan-nodes' },
  { key: 'holds', label: 'Legal holds', table: 'rm_hold', tenantCol: 'tenant_id', link: '/rmconfig/holds' },
  { key: 'disposition', label: 'Disposition batches', table: 'rm_disposition_batch', tenantCol: 'tenant_id', link: '/rmconfig/disposition-batches' },
  { key: 'events', label: 'Record events', table: 'rm_record_event', tenantCol: 'tenant_id', link: '/rmconfig/record-events' },
  { key: 'metadata', label: 'Metadata categories', table: 'rm_metadata_category', tenantCol: 'tenant_id', link: '/rmconfig/metadata-categories' },
  { key: 'acl', label: 'Access rules', table: 'rm_acl', tenantCol: 'tenant_id', link: '/rmconfig/acl' },
  { key: 'audit', label: 'Audit log', table: 'rm_audit_log', tenantCol: 'tenant_id', link: '/rmconfig/audit-log' },
  { key: 'team', label: 'RMS team', table: 'rmteam', tenantCol: 'tenant_id', link: null },
];

router.get('/data-summary', wrap(async (req, res) => {
  const s = await scope(req);
  const cols = await pool.query(
    `SELECT table_name, array_agg(column_name::text) AS cols
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ANY($1)
      GROUP BY 1`,
    [DATA_SETS.map((d) => d.table)]
  );
  const colMap = new Map(cols.rows.map((r) => [r.table_name, new Set(r.cols)]));

  const items = [];
  for (const d of DATA_SETS) {
    const tableCols = colMap.get(d.table);
    if (!tableCols) { items.push({ ...d, count: null, missing: true }); continue; }
    const params = [];
    // Tables without a tenant column are counted in full.
    const hasTenant = /tenantid|tenant_id/.test(d.tenantCol) && (tableCols.has('tenant_id') || tableCols.has('tenantid'));
    const col = d.tenantCol.includes('COALESCE') && !tableCols.has('tenantid') ? 'tenant_id' : d.tenantCol;
    const where = hasTenant ? tenantFilter(s, col, params) : 'TRUE';
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM "${d.table}" WHERE ${where}`, params);
    const unassigned = hasTenant
      ? (await pool.query(`SELECT count(*)::int AS n FROM "${d.table}" WHERE ${col} IS NULL`)).rows[0].n
      : null;
    items.push({ key: d.key, label: d.label, table: d.table, link: d.link, count: rows[0].n, withoutTenant: unassigned });
  }
  res.json({ items });
}));

// ── Billing ──────────────────────────────────────────────────────────────────
router.get('/billing', wrap(async (req, res) => {
  const s = await scope(req);
  const params = [];
  const where = tenantFilter(s, 's.tenant_id', params);
  const { rows } = await pool.query(
    `SELECT s.id, s.tenant_id, t.tenantname, s.user_id, u.email AS user_email,
            m.id AS module_id, m.name AS module, COALESCE(m.price, 0)::float AS price,
            s.status, s.start_date, s.end_date,
            (s.status = 'active' AND (s.end_date IS NULL OR s.end_date >= current_date)) AS billable
       FROM subscriptions s
       LEFT JOIN modules m ON m.id = s.module_id
       LEFT JOIN tenants t ON t.id = s.tenant_id
       LEFT JOIN users u   ON u.id = s.user_id
      WHERE ${where}
      ORDER BY t.tenantname NULLS LAST, m.name, s.start_date DESC NULLS LAST`,
    params
  );
  const billable = rows.filter((r) => r.billable);
  const monthlyTotal = billable.reduce((a, r) => a + Number(r.price || 0), 0);
  const expiringSoon = rows.filter((r) => {
    if (!r.billable || !r.end_date) return false;
    const days = (new Date(r.end_date) - Date.now()) / 86400000;
    return days >= 0 && days <= 30;
  }).length;
  res.json({
    items: rows,
    summary: { active: billable.length, inactive: rows.length - billable.length, monthlyTotal, expiringSoon },
  });
}));

// ── Tenants / subtenants (admin) ─────────────────────────────────────────────
function crud({ path, table, fields, searchCols, order }) {
  const pick = (body) => {
    const out = {};
    for (const f of fields) if (body[f] !== undefined) out[f] = body[f] === '' ? null : body[f];
    return out;
  };

  router.get(path, requireAdmin, wrap(async (req, res) => {
    const q = String(req.query.q || '').trim();
    const params = [];
    let where = 'TRUE';
    if (q) {
      params.push(`%${q}%`);
      where = searchCols.map((c) => `${c}::text ILIKE $1`).join(' OR ');
    }
    const { rows } = await pool.query(`SELECT * FROM ${table} WHERE ${where} ORDER BY ${order} LIMIT 500`, params);
    res.json({ items: rows });
  }));

  router.post(path, requireAdmin, wrap(async (req, res) => {
    const data = pick(req.body || {});
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Nothing to save' });
    const cols = Object.keys(data);
    const who = req.user?.email || String(req.user?.id || '');
    const { rows } = await pool.query(
      `INSERT INTO ${table} (${cols.join(', ')}, created_at, created_by)
       VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, now(), $${cols.length + 1})
       RETURNING *`,
      [...cols.map((c) => data[c]), who]
    );
    res.status(201).json(rows[0]);
  }));

  router.patch(`${path}/:id`, requireAdmin, wrap(async (req, res) => {
    const data = pick(req.body || {});
    const cols = Object.keys(data);
    if (!cols.length) return res.status(400).json({ error: 'Nothing to save' });
    const who = req.user?.email || String(req.user?.id || '');
    const { rows } = await pool.query(
      `UPDATE ${table} SET ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')},
              updated_at = now(), updated_by = $${cols.length + 1}
        WHERE id = $${cols.length + 2} RETURNING *`,
      [...cols.map((c) => data[c]), who, Number(req.params.id)]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  }));

  router.delete(`${path}/:id`, requireAdmin, wrap(async (req, res) => {
    try {
      const { rowCount } = await pool.query(`DELETE FROM ${table} WHERE id = $1`, [Number(req.params.id)]);
      if (!rowCount) return res.status(404).json({ error: 'Not found' });
      res.json({ ok: true });
    } catch (e) {
      if (e.code === '23503') {
        return res.status(409).json({ error: 'This record is still in use and cannot be deleted' });
      }
      throw e;
    }
  }));
}

crud({
  path: '/tenants',
  table: 'tenants',
  fields: ['tenantname', 'contactperson', 'contactemail', 'contactmobile',
    'tenant_address1', 'tenant_address2', 'tenant_city', 'tenant_zip'],
  searchCols: ['tenantname', 'contactperson', 'contactemail', 'tenant_city'],
  order: 'tenantname',
});

crud({
  path: '/subtenants',
  table: 'subtenants',
  fields: ['tenantid', 'subtenantname', 'contactperson', 'contactemail', 'contactmobile',
    'subtenant_address1', 'subtenant_address2', 'subtenant_city', 'subtenant_zip'],
  searchCols: ['subtenantname', 'contactperson', 'contactemail', 'subtenant_city'],
  order: 'subtenantname',
});

// Remote-select options for the subtenant form.
router.get('/tenant-options', requireAdmin, wrap(async (_req, res) => {
  const { rows } = await pool.query('SELECT id, tenantname AS name FROM tenants ORDER BY tenantname');
  res.json({ items: rows });
}));

// ── Users and roles (admin) ──────────────────────────────────────────────────
router.get('/users', requireAdmin, wrap(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const params = [];
  let where = 'TRUE';
  if (q) {
    params.push(`%${q}%`);
    where = `(u.email ILIKE $1 OR u.firstname ILIKE $1 OR u.lastname ILIKE $1 OR u.role ILIKE $1)`;
  }
  const { rows } = await pool.query(
    `SELECT u.id, u.firstname, u.lastname, u.email, COALESCE(u.role, 'user') AS role,
            u.is_active, u.tenant_id, t.tenantname
       FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id
      WHERE ${where}
      ORDER BY u.email LIMIT 500`,
    params
  );
  res.json({ items: rows, roles: ROLE_VALUES });
}));

router.patch('/users/:id/role', requireAdmin, wrap(async (req, res) => {
  const role = String(req.body?.role || '').toLowerCase();
  if (!ROLE_VALUES.includes(role)) {
    return res.status(400).json({ error: `Role must be one of: ${ROLE_VALUES.join(', ')}` });
  }
  const id = Number(req.params.id);
  if (id === Number(req.user?.id) && role !== 'admin') {
    return res.status(400).json({ error: 'You cannot remove your own admin role' });
  }
  const { rows } = await pool.query(
    `UPDATE users SET role = $1 WHERE id = $2 RETURNING id, email, role`,
    [role === 'user' ? null : role, id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'User not found' });
  res.json({ ...rows[0], role: rows[0].role || 'user' });
}));

module.exports = router;
