// server/routes/appBackendBuilder.js   ->  /api/appbackendbuilder
// App Backend Builder: upload a finished HTML application, check it, create its
// tables and publish it under Custom Applications.
//
//   /apps/...   administrators: upload, review, build, publish
//   /run/...    users of the same tenant: the running application and its data
//   /enhance/... the creator of an application: conversation with AI to improve it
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
const { assemble, recordsOf } = require('../services/appbackend/assemble');
const store = require('../services/appbackend/store');
const ai = require('../services/appbackend/aiTables');
const screens = require('../services/appbackend/aiConnect');
const { enhance, obstacle, addFound } = require('../services/appbackend/aiEnhance');
const talk = require('../services/appbackend/enhanceStore');

const { HttpError } = store;
const router = express.Router();

const handle = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message, ...e.extra });
    if (e instanceof TableAccessError) return res.status(e.status).json({ error: e.message });
    if (e instanceof ai.AiError) return res.status(502).json({ error: e.message });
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

const working = new Map(); // AI connecting the screens: application -> { state: running | done | failed, text }

const details = async (actor, id) => {
  const app = await store.getApp(actor, 'id', id);
  const side = app.draft || app.live;
  return {
    id: app.id, name: app.name, description: app.description, databaseName: app.db_name, slug: app.slug, status: app.status,
    hasDraft: Boolean(app.draft), built: Boolean(app.live), report: side.report, summary: side.summary, design: side.design,
    builtTables: store.builtTables(app.live).map((t) => t.name),
    builtStorage: (app.live?.design?.storage || []).map((s) => s.key),
    records: await store.countRecords(app),
    aiServices: ai.services().map(({ provider, name }) => ({ provider, name })),
    connected: Boolean(side.connected),
    work: working.get(app.id) || null,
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

// Tables proposed by AI. The administrator has confirmed that the text of this application is sent
// to the AI service. Nothing is stored here: the answer goes into the review.
const asking = new Set();
const description = (req) => String(req.body.description || '').trim().slice(0, 3000);
router.post('/apps/:id/propose', handle(async (req) => {
  if (req.body.confirmed !== true) throw new HttpError(400, 'Confirm that the application is sent to the AI service.');
  const app = await store.getApp(req.actor, 'id', req.params.id);
  if (asking.has(app.id)) throw new HttpError(409, 'The AI is already working on this application.');
  asking.add(app.id);
  try {
    const side = app.draft || app.live;
    const pkg = await store.loadPackage(app.id, side);
    const result = await ai.propose({
      pkg, code: loadCode(pkg), design: cleanDesign(req.body.design), name: app.name,
      description: description(req), provider: req.body.provider, dbSchema: side.summary?.dbSchema || '',
    });
    console.log(`[appbackend] AI proposal for application ${app.id} by user ${req.actor.userId}: ${result.added.length} table(s)`);
    return { ...result, design: cleanDesign(result.design) };
  } finally { asking.delete(app.id); }
}));

// AI connects the screens of a design to its tables. It takes minutes, so it goes on after the answer;
// the browser asks for the result with GET /apps/:id. The result is a draft to try and build.
router.post('/apps/:id/connect', handle(async (req) => {
  if (req.body.confirmed !== true) throw new HttpError(400, 'Confirm that the application is sent to the AI service.');
  const app = await store.getApp(req.actor, 'id', req.params.id);
  if (working.get(app.id)?.state === 'running') throw new HttpError(409, 'The AI is already working on this application.');
  const side = app.draft || app.live;
  const original = side.connected ? side.original : side.package; // always from the design as it was uploaded
  const pkg = await store.loadPackage(app.id, { ...side, package: original });
  const design = cleanDesign(req.body.design);
  const why = screens.obstacle(pkg, design);
  if (why) throw new HttpError(400, why);
  const { actor } = req;
  const withSamples = req.body.samples === true;
  working.set(app.id, { state: 'running' });
  (async () => {
    const result = await screens.connect({ pkg, design, provider: req.body.provider, description: description(req) });
    const now = await store.getApp(actor, 'id', app.id);
    if ((now.draft || now.live).package !== side.package) throw new HttpError(409, 'A new version was uploaded in the meantime. Please start again.');
    const code = loadCode(result.pkg);
    const report = scanPackage(result.pkg, code);
    if (!report.passed) throw new HttpError(422, 'The security scan stopped the result. Nothing was changed.');
    const notes = (side.summary.notes || []).filter((n) => !n.startsWith('This is a design'));
    await store.saveUpload(actor, {
      appId: app.id, pkg: result.pkg, report, summary: { ...side.summary, notes }, design: cleanDesign(result.design), connected: { original, samples: withSamples ? result.samples : {} },
    });
    const count = Object.values(result.samples).reduce((n, l) => n + l.length, 0);
    console.log(`[appbackend] AI connected the screens of application ${app.id} for user ${actor.userId}`);
    working.set(app.id, { state: 'done', text: `The screens are connected. ${withSamples ? `${count} examples of the design become the first records.` : 'They show only records that are entered.'}${result.left ? ` Please check: up to ${result.left} examples may still be written in the screens.` : ''} Try the application, then build.${result.remarks ? ` Note of the AI: ${result.remarks}` : ''}` });
  })().catch((e) => {
    const known = e instanceof ai.AiError || e instanceof HttpError || e instanceof DesignError;
    if (!known) console.error('[appbackend] connect', e);
    working.set(app.id, { state: 'failed', text: known ? e.message : 'The screens could not be connected. Nothing was changed.' });
  });
  return details(req.actor, app.id);
}));
// Back to the screens as they were uploaded. Tables and records stay.
router.post('/apps/:id/disconnect', handle(async (req) => {
  await store.updateDraft(req.actor, req.params.id, (_app, draft) => {
    if (!draft.connected) throw new HttpError(400, 'The screens are not connected.');
    return { design: draft.design, draft: { connected: false, package: draft.original } };
  });
  working.delete(Number(req.params.id));
  return details(req.actor, req.params.id);
}));

router.get('/apps/:id/preview', handle(async (req) => {
  const app = await store.getApp(req.actor, 'id', req.params.id);
  return { viewer: await viewer(req.actor), ...assemble(await store.loadPackage(app.id, app.draft || app.live), recordsOf(app.draft || app.live, true)) };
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
    app: { id: app.id, name: app.name, slug: app.slug, status: app.status, isAdmin: req.actor.isAdmin, canEnhance: talk.isCreator(req.actor, app) && ai.services().length > 0 },
    viewer: await viewer(req.actor),
    design: { storage: app.live.design.storage, tables: store.builtTables(app.live).map(publicTable) },
    ...assemble(await store.loadPackage(app.id, app.live), recordsOf({ ...app.live, design: { tables: store.builtTables(app.live) } }, false)),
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

// ---------- enhancements by the creator ----------
const improving = new Set(); // applications that the AI is working on
const mine = (fn) => handle(async (req) => {
  const app = await store.getRunning(req.actor, req.params.slug);
  if (!talk.isCreator(req.actor, app)) throw new HttpError(403, 'Only the creator of this application can change it.');
  const out = await fn(req, app);
  return out || conversation(await store.getApp(req.actor, 'id', app.id));
});
async function conversation(app) {
  const e = await talk.read(app);
  return {
    working: improving.has(app.id),
    messages: e.messages,
    services: ai.services().map(({ provider, name }) => ({ provider, name, allowed: Boolean(e.consent[provider]) })),
    obstacle: obstacle(await store.loadPackage(app.id, talk.current(app, e))),
    proposal: e.proposal ? { version: e.proposal.package, titles: e.proposal.titles } : null,
    undo: e.history.length ? e.history[e.history.length - 1].undoes : null,
  };
}

router.get('/enhance/:slug', mine(() => null));

// The answer takes up to some minutes, so it is written into the conversation when it is there.
router.post('/enhance/:slug/messages', mine(async (req, app) => {
  const text = String(req.body.text || '').trim().slice(0, 4000);
  if (!text) throw new HttpError(400, 'Write what you want to change.');
  const service = ai.services().find((s) => s.provider === req.body.provider);
  if (!service) throw new HttpError(400, 'Choose an AI service.');
  const e = await talk.read(app);
  if (!e.consent[service.provider] && req.body.confirmed !== true) throw new HttpError(400, `Confirm that the application is sent to ${service.name}.`);
  if (improving.has(app.id)) throw new HttpError(409, 'The AI is still working on your last message.');
  improving.add(app.id);
  const { actor } = req;
  try { await talk.say(actor, app.id, 'user', text, service.provider); } catch (err) { improving.delete(app.id); throw err; }
  (async () => {
    const side = talk.current(app, e);
    const { messages } = await talk.read(app);
    const result = await enhance({ pkg: await store.loadPackage(app.id, side), design: side.design, name: app.name, messages, provider: service.provider });
    if (!result.changed) { await talk.say(actor, app.id, 'assistant', result.reply); return; }
    const code = loadCode(result.pkg);
    const report = scanPackage(result.pkg, code);
    if (!report.passed) throw new HttpError(422, 'The security scan does not allow this change. Nothing was changed.');
    const next = cleanDesign(addFound(result.design, analyse(result.pkg, code).design, side.design));
    await talk.saveProposal(actor, app.id, { from: side.package, live: app.live, pkg: result.pkg, report, design: next, reply: result.reply, title: result.title });
    console.log(`[appbackend] AI changed application ${app.id} for its creator ${actor.userId}: proposal`);
  })().catch(async (err) => {
    const known = err instanceof ai.AiError || err instanceof HttpError || err instanceof DesignError;
    if (!known) console.error('[appbackend] enhance', err);
    await talk.say(actor, app.id, 'error', known ? err.message : 'Something went wrong. Nothing was changed. Please try again.').catch(() => {});
  }).finally(() => improving.delete(app.id));
}));

router.get('/enhance/:slug/preview', mine(async (req, app) => {
  const { proposal } = await talk.read(app);
  if (!proposal) throw new HttpError(404, 'There is no change to look at.');
  return { viewer: await viewer(req.actor), ...assemble(await store.loadPackage(app.id, proposal), recordsOf(proposal, false)) };
}));
const decide = (what) => mine(async (req, app) => {
  if (improving.has(app.id)) throw new HttpError(409, 'The AI is still working on your last message.');
  await what(req.actor, app.id);
});
router.post('/enhance/:slug/apply', decide(talk.apply));
router.post('/enhance/:slug/discard', decide(talk.discard));
router.post('/enhance/:slug/undo', decide(talk.undo));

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
