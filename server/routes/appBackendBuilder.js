// server/routes/appBackendBuilder.js   ->  /api/appbackendbuilder
// App Backend Builder: upload a finished HTML application, check it, create its
// tables and publish it under Custom Applications.
//
//   /apps/...   administrators: upload, review, build, publish
//   /run/...    users of the same tenant: the running application and its data
//   /bulk/...   Bulk Uploader: Excel import into the tables of an application
const express = require('express');
const multer = require('multer');
const ExcelJS = require('exceljs');
const XLSX = require('xlsx');
const pool = require('../db');
const { ADMIN_ROLES } = require('../middleware/requireAdmin');
const { TableAccessError } = require('../security/tenantTables');
const { readPackage, PackageError, LIMITS } = require('../services/appbackend/package');
const { loadCode } = require('../services/appbackend/code');
const { scanPackage } = require('../services/appbackend/scan');
const { analyse, learn } = require('../services/appbackend/analyse');
const { cleanDesign, mergeDesign, DesignError } = require('../services/appbackend/design');
const { assemble } = require('../services/appbackend/assemble');
const store = require('../services/appbackend/store');

const { HttpError } = store;
const router = express.Router();

const handle = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message, ...e.extra });
    if (e instanceof TableAccessError) return res.status(e.status).json({ error: e.message });
    if (e instanceof PackageError || e instanceof DesignError) return res.status(400).json({ error: e.message });
    console.error('[appbackendbuilder]', req.method, req.path, e);
    return res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  }
  return undefined;
};

const upload = (limit) => (req, res, next) => multer({ storage: multer.memoryStorage(), limits: { fileSize: limit, files: 1 } }).single('file')(req, res, (e) => {
  if (!e) return next();
  return res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? `The file is larger than ${limit / 1024 / 1024} MB.` : 'The file could not be read.' });
});

// Tenant and role are read from the database on every request, not from the browser.
router.use(async (req, res, next) => {
  try {
    await store.ensureSchema();
    const userId = Number(req.user?.id ?? req.user?.userId);
    const { rows } = Number.isInteger(userId) ? await pool.query('SELECT tenant_id, role FROM users WHERE id = $1', [userId]) : { rows: [] };
    const tenantId = Number(rows[0]?.tenant_id);
    if (!Number.isInteger(tenantId) || tenantId <= 0) return res.status(403).json({ error: 'Your account does not belong to an organisation.' });
    req.actor = { userId, tenantId, isAdmin: ADMIN_ROLES.has(String(rows[0].role || '').toLowerCase()) };
    return next();
  } catch (e) {
    console.error('[appbackendbuilder] access check', e);
    return res.status(500).json({ error: 'Could not verify permissions.' });
  }
});

// ---------- administrators ----------
router.use('/apps', (req, res, next) => (req.actor.isAdmin ? next() : res.status(403).json({ error: 'Only administrators can use the App Backend Builder.' })));

const details = async (actor, id) => {
  const app = await store.getApp(actor, 'id', id);
  const side = app.draft || app.live;
  return {
    id: app.id, name: app.name, description: app.description, databaseName: app.db_name, slug: app.slug, status: app.status,
    hasDraft: Boolean(app.draft), built: Boolean(app.live), report: side.report, summary: side.summary, design: side.design,
    builtTables: store.builtTables(app.live).map((t) => t.name),
    builtStorage: (app.live?.design?.storage || []).map((s) => s.key),
    records: await store.countRecords(app),
  };
};

router.get('/apps', handle((req) => store.listApps(req.actor)));
router.get('/apps/:id', handle((req) => details(req.actor, req.params.id)));

router.post('/apps', upload(LIMITS.upload), handle(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose an HTML file or a ZIP file.');
  const appId = req.body.appId || null;
  const old = appId ? await store.getApp(req.actor, 'id', appId) : null;
  const name = String(req.body.name || old?.name || '').trim().slice(0, 80);
  if (!name) throw new HttpError(400, 'Enter a name for the application.');

  const pkg = await readPackage(req.file.buffer, req.file.originalname);
  const code = loadCode(pkg);
  const report = scanPackage(pkg, code);
  // A package with blocking findings is never stored.
  if (!report.passed) return res.status(422).json({ error: 'The security scan stopped this upload. Nothing was stored.', report });
  const { design, summary } = analyse(pkg, code);
  const merged = mergeDesign(old?.live?.design || old?.draft?.design, design);
  const id = await store.saveUpload(req.actor, {
    appId, name, description: String(req.body.description || '').trim().slice(0, 300), databaseName: req.body.databaseName, pkg, report, summary, design: cleanDesign(merged),
  });
  return details(req.actor, id);
}));

router.put('/apps/:id/design', handle(async (req) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  if (!name) throw new HttpError(400, 'Enter a name for the application.');
  const design = cleanDesign(req.body.design);
  await store.updateDraft(req.actor, req.params.id, () => ({ name, description: String(req.body.description || '').trim().slice(0, 300), design }));
  return details(req.actor, req.params.id);
}));

// Shown to the application as window.AUGMIS (frameRuntime.js): no email address, no token.
async function viewer(actor) {
  const { rows: [u] } = await pool.query(
    `SELECT COALESCE(NULLIF(trim(concat_ws(' ', u.firstname, u.lastname)), ''), u.username, 'User') AS name, u.role, t.tenantname AS tenant
       FROM users u LEFT JOIN tenants t ON t.id = u.tenant_id WHERE u.id = $1`, [actor.userId]);
  return { name: u?.name || 'User', role: u?.role || 'user', tenant: u?.tenant || `Tenant ${actor.tenantId}` };
}

// What the application saved while the administrator tried it. Nothing is stored.
router.post('/apps/:id/learn', handle(async (req) => {
  await store.getApp(req.actor, 'id', req.params.id);
  const samples = req.body.samples && typeof req.body.samples === 'object' ? req.body.samples : {};
  return { design: cleanDesign(learn(cleanDesign(req.body.design), samples)) };
}));

router.get('/apps/:id/preview', handle(async (req) => {
  const app = await store.getApp(req.actor, 'id', req.params.id);
  return { viewer: await viewer(req.actor), ...assemble(await store.loadPackage(app.id, app.draft || app.live)) };
}));

router.post('/apps/:id/build', handle(async (req) => {
  await store.build(req.actor, req.params.id);
  return details(req.actor, req.params.id);
}));
router.post('/apps/:id/publish', handle(async (req) => { await store.setPublished(req.actor, req.params.id, true); return details(req.actor, req.params.id); }));
router.post('/apps/:id/unpublish', handle(async (req) => { await store.setPublished(req.actor, req.params.id, false); return details(req.actor, req.params.id); }));
router.post('/apps/:id/clear-data', handle(async (req) => { await store.clearData(req.actor, req.params.id); return details(req.actor, req.params.id); }));
router.post('/apps/:id/hide', handle((req) => store.setHidden(req.actor, req.params.id, true)));
router.post('/apps/:id/show', handle((req) => store.setHidden(req.actor, req.params.id, false)));
router.delete('/apps/:id', handle((req) => store.removeApp(req.actor, req.params.id, req.query.confirm)));

// ---------- running application ----------
const publicTable = (t) => ({ name: t.name, label: t.label, inputForm: t.inputForm, fields: t.fields, keyField: t.keyField, source: t.source });

router.get('/run/:slug', handle(async (req) => {
  const app = await store.getRunning(req.actor, req.params.slug);
  return {
    app: { id: app.id, name: app.name, slug: app.slug, status: app.status, isAdmin: req.actor.isAdmin },
    viewer: await viewer(req.actor),
    design: { storage: app.live.design.storage, tables: store.builtTables(app.live).map(publicTable) },
    ...assemble(await store.loadPackage(app.id, app.live)),
  };
}));
router.get('/run/:slug/state', handle(async (req) => store.readState(req.actor, await store.getRunning(req.actor, req.params.slug))));
router.get('/run/:slug/revision', handle(async (req) => ({ revision: Number((await store.getRunning(req.actor, req.params.slug)).revision) })));
router.post('/run/:slug/sync', handle(async (req) => store.sync(req.actor, await store.getRunning(req.actor, req.params.slug), req.body.ops)));

router.post('/run/:slug/form', handle(async (req) => {
  const app = await store.getRunning(req.actor, req.params.slug);
  const t = store.builtTables(app.live).find((x) => x.source.type === 'form' && x.source.page === req.body.page && x.source.index === req.body.index);
  if (!t) throw new HttpError(404, 'This form is not connected.');
  await store.addRecords(req.actor, app, t, [{ row: 1, values: req.body.values }]);
  return { ok: true, table: t.label };
}));

const withTable = (fn, { write = false } = {}) => handle(async (req, res) => {
  const app = await store.getRunning(req.actor, req.params.slug);
  const t = store.runTable(app, req.params.table);
  if (write && !t.inputForm) throw new HttpError(403, 'Records of this table are changed inside the application.');
  return fn(req, app, t, res);
});
const RECORDS = '/run/:slug/tables/:table/records';
router.get(RECORDS, withTable((req, app, t) => store.listRecords(req.actor, app, t, req.query)));
router.post(RECORDS, withTable(async (req, app, t) => { await store.addRecords(req.actor, app, t, [{ row: 1, values: req.body.values }]); }, { write: true }));
router.put(`${RECORDS}/:id`, withTable((req, app, t) => store.changeRecord(req.actor, app, t, req.params.id, { values: req.body.values, version: req.body.version }), { write: true }));
router.delete(`${RECORDS}/:id`, withTable((req, app, t) => store.changeRecord(req.actor, app, t, req.params.id, { version: req.query.version, remove: true }), { write: true }));

// ---------- Bulk Uploader ----------
// Same Excel layout as the other tables: row 1 names, row 2 types, data from row 3.
const bulkFields = (t) => t.fields.filter((f) => f.type !== 'json');

router.get('/bulk/tables', handle(async (req) => (await store.publishedApps(req.actor)).flatMap((app) => store.builtTables(app.live)
  .filter((t) => bulkFields(t).length)
  .map((t) => ({ slug: app.slug, app: app.name, table: t.name, label: t.label })))));

router.get('/bulk/:slug/:table/template', withTable(async (_req, _app, t, res) => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Template');
  const fields = bulkFields(t);
  sheet.addRow(fields.map((f) => f.name));
  sheet.addRow(fields.map((f) => `${f.type === 'longtext' ? 'text' : f.type}${f.required ? ' (required)' : ''}`));
  sheet.getRow(1).font = { bold: true };
  fields.forEach((f, i) => {
    sheet.getColumn(i + 1).width = Math.max(14, f.name.length + 4);
    const list = f.type === 'boolean' ? 'yes,no' : f.type === 'choice' ? f.options.join(',') : '';
    const valid = list && list.length < 250 && !(f.options || []).some((o) => /[",]/.test(o));
    if (valid) for (let r = 3; r <= 500; r += 1) sheet.getCell(r, i + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${list}"`] };
  });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename=${t.name}_template.xlsx`);
  await book.xlsx.write(res);
  res.end();
}));

router.post('/bulk/:slug/:table', upload(10 * 1024 * 1024), withTable(async (req, app, t) => {
  if (!req.file) throw new HttpError(400, 'Choose an Excel file.');
  let rows;
  let shown; // the same cells as text, the way Excel shows them
  try {
    const book = XLSX.read(req.file.buffer, { type: 'buffer', sheetRows: 10010 });
    const sheet = book.Sheets[book.SheetNames[0]];
    rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, blankrows: true });
    shown = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, blankrows: true });
  } catch { throw new HttpError(400, 'This Excel file could not be read.'); }
  const headers = (rows[0] || []).map((h) => String(h ?? '').trim());
  const known = new Map(bulkFields(t).map((f) => [f.name, f]));
  const cell = (f, raw, text) => {
    if (/^date/.test(f.type) && typeof raw === 'number') {
      const d = XLSX.SSF.parse_date_code(raw);
      const two = (n) => String(n).padStart(2, '0');
      return d ? `${d.y}-${two(d.m)}-${two(d.d)}T${two(d.H)}:${two(d.M)}` : text;
    }
    return /text|choice/.test(f.type) ? text : raw;
  };
  const wrong = headers.filter((h) => h && !known.has(h));
  if (!headers.some(Boolean) || wrong.length) throw new HttpError(400, wrong.length ? `These columns are not in the table: ${wrong.slice(0, 10).join(', ')}. Use the template.` : 'Row 1 must contain the column names. Use the template.');
  const list = [];
  rows.slice(2).forEach((r, i) => {
    if (!r || r.every((c) => c === undefined || c === null || c === '')) return;
    list.push({ row: i + 3, values: Object.fromEntries(headers.map((h, c) => [h, h && cell(known.get(h), r[c], shown[i + 2]?.[c])]).filter(([h]) => h)) });
  });
  if (!list.length) throw new HttpError(400, 'The file has no data. Data starts in row 3.');
  if (list.length > 10000) throw new HttpError(400, 'Upload at most 10,000 rows at once.');
  return { success: true, inserted: await store.addRecords(req.actor, app, t, list) };
}));

module.exports = router;
