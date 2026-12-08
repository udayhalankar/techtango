// server/services/appbackend/enhanceStore.js
// What is kept of the conversation in aiEnhance.js: the messages, for which AI services the creator
// gave the consent, the change that waits for a decision (proposal) and the versions before the last
// changes (history), so that a change can be undone.
const pool = require('../../db');
const { HttpError, transaction, lockApp, toJson, prune, savePackage, getApp, build } = require('./store');
const { undoDesign, usesAppData } = require('./aiEnhance');

const KEEP = { messages: 200, history: 5 };
const note = (role, text) => ({ role, text: String(text), at: new Date().toISOString() });
const add = (messages, ...more) => [...messages, ...more].slice(-KEEP.messages);

/** Only the person who uploaded the application, and only as an administrator, because a change is published. */
const isCreator = (actor, app) => actor.isAdmin && Number(app.created_by) === actor.userId;

async function read(app, db = pool) {
  const { rows: [r] } = await db.query('SELECT messages, consent, proposal, history FROM app_backend.enhancements WHERE app_id = $1', [app.id]);
  return r || { messages: [], consent: {}, proposal: null, history: [] };
}
const write = (db, app, e) => db.query(`INSERT INTO app_backend.enhancements (app_id, messages, consent, proposal, history) VALUES ($1, $2, $3, $4, $5)
  ON CONFLICT (app_id) DO UPDATE SET messages = $2, consent = $3, proposal = $4, history = $5`, [app.id, toJson(e.messages), toJson(e.consent), e.proposal ? toJson(e.proposal) : null, toJson(e.history)]);

const change = (actor, id, work) => transaction(async (db) => {
  await lockApp(db, id);
  const app = await getApp(actor, 'id', id, db);
  const e = await read(app, db);
  const out = await work(e, app, db);
  await write(db, app, e);
  return out;
});

/** A message of the conversation. consent: AI service that the creator allows to read this application */
const say = (actor, id, role, text, consent) => change(actor, id, (e) => {
  e.messages = add(e.messages, note(role, text));
  if (consent) e.consent = { ...e.consent, [consent]: { by: actor.userId, at: new Date().toISOString() } };
});

/** The version that the next wish is about: the change that waits, or the running version. */
const current = (app, e) => e.proposal || app.live;

/** from, live: the version that the AI worked on, and the running version at that time */
async function saveProposal(actor, id, { from, live, pkg, report, design, reply, title }) {
  return change(actor, id, async (e, app, db) => {
    if (current(app, e)?.package !== from || toJson(app.live) !== toJson(live)) throw new HttpError(409, 'The application was changed in the meantime. Please send your wish again.');
    const side = current(app, e);
    const connected = usesAppData(design);
    const no = await savePackage(db, app, pkg);
    e.proposal = {
      package: no, entry: side.entry, report, summary: side.summary, design, titles: [...(e.proposal?.titles || []), title],
      ...(connected ? { connected: true, original: side.original || app.live.package } : {}),
    };
    e.messages = add(e.messages, note('assistant', reply));
    await write(db, app, e);
    await prune(db, app.id, [app.live.package, app.live.original, app.draft?.package, app.draft?.original]);
  });
}

const discard = (actor, id) => change(actor, id, async (e, app, db) => {
  if (!e.proposal) throw new HttpError(409, 'There is no change to discard.');
  e.proposal = null;
  e.messages = add(e.messages, note('note', 'The change was discarded.'));
  await write(db, app, e);
  await prune(db, app.id, [app.live.package, app.live.original, app.draft?.package, app.draft?.original]);
});

const waiting = (app) => { if (app.draft) throw new HttpError(409, 'There are changes in the App Backend Builder that are not built yet. Build them there first.'); };

/** The change becomes the running version. */
const apply = (actor, id) => build(actor, id, async (db, app) => {
  waiting(app);
  const e = await read(app, db);
  if (!e.proposal) throw new HttpError(409, 'There is no change to apply.');
  const { titles, ...next } = e.proposal;
  const label = titles.filter(Boolean).join('; ').slice(0, 200);
  e.history = [...e.history, { ...app.live, undoes: label }].slice(-KEEP.history);
  e.proposal = null;
  e.messages = add(e.messages, note('note', `Applied: ${label}`));
  await write(db, app, e);
  return next;
});

/** Back to the version before the last change. Records stay. */
const undo = (actor, id) => build(actor, id, async (db, app) => {
  waiting(app);
  const e = await read(app, db);
  if (e.proposal) throw new HttpError(409, 'Apply or discard the open change first.');
  if (!e.history.length) throw new HttpError(409, 'There is no change to undo.');
  const { undoes, ...old } = e.history.pop();
  e.messages = add(e.messages, note('note', `Undone: ${undoes}`));
  await write(db, app, e);
  return { ...old, design: undoDesign(old.design, app.live.design) };
});

module.exports = { isCreator, read, say, current, saveProposal, discard, apply, undo };
