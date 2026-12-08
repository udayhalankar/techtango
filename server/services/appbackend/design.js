// server/services/appbackend/design.js
// The "design" of a backend: where each saved value of the application goes.
//
// storage: one entry per localStorage key
//   { key, prefix, shape: object|array|value, scope: shared|personal, personalParts: [], parts: [], defaults: {} }
// tables: one entry per list of records
//   { name, label, about?, include, inputForm, keyField, fields: [...],
//     source: { type: 'storage', key, path } | { type: 'form', page, index } | { type: 'manual' } }
const FIELD_TYPES = ['text', 'longtext', 'number', 'date', 'datetime', 'boolean', 'choice', 'json'];
const LIMITS = { tables: 60, fields: 150, storage: 60, options: 200 };

class DesignError extends Error {}

const slug = (v, fallback = 'item') => {
  const s = String(v || '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+/, '').slice(0, 40).replace(/_+$/, '');
  if (!s) return fallback;
  return /^[a-z]/.test(s) ? s : `t_${s}`;
};

const title = (v) => {
  const s = String(v || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ').trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : '';
};

const isPlain = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
// eslint-disable-next-line no-control-regex
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
// Property names that would change an object's prototype are never accepted.
const badName = (n) => n === '__proto__' || n === 'constructor' || n === 'prototype';

function cleanField(f) {
  const name = str(f?.name, 100);
  if (!name || badName(name)) throw new DesignError('Every field needs a valid name.');
  const out = { name, label: str(f.label, 120) || title(name), type: FIELD_TYPES.includes(f.type) ? f.type : 'text' };
  if (f.required) out.required = true;
  if (out.type === 'choice') {
    const options = [...new Set((Array.isArray(f.options) ? f.options : []).map((o) => str(o, 200)).filter(Boolean))];
    if (options.length) out.options = options.slice(0, LIMITS.options);
    else out.type = 'text';
  }
  return out;
}

const nameList = (v) => (Array.isArray(v) ? v : []).map((p) => String(p).slice(0, 200)).filter((p) => !badName(p)).slice(0, 200);

/** Checks a design sent by the browser and returns a clean copy. Throws DesignError. */
function cleanDesign(input) {
  if (!isPlain(input)) throw new DesignError('The design is missing.');
  const storageIn = Array.isArray(input.storage) ? input.storage : [];
  const tablesIn = Array.isArray(input.tables) ? input.tables : [];
  if (tablesIn.length > LIMITS.tables) throw new DesignError(`An application can have up to ${LIMITS.tables} tables.`);
  if (storageIn.length > LIMITS.storage) throw new DesignError(`An application can have up to ${LIMITS.storage} storage areas.`);

  const keys = new Set();
  const storage = storageIn.map((s) => {
    const key = String(s?.key ?? '').slice(0, 300);
    const prefix = Boolean(s?.prefix);
    if (!key || keys.has(key)) throw new DesignError('Every storage area needs its own name.');
    keys.add(key);
    return {
      key,
      prefix,
      shape: ['object', 'array', 'value'].includes(s.shape) && !prefix ? s.shape : 'value',
      scope: s.scope === 'shared' ? 'shared' : 'personal',
      personalParts: nameList(s.personalParts),
      parts: nameList(s.parts),
      defaults: isPlain(s.defaults) && JSON.stringify(s.defaults).length < 200000 ? s.defaults : {},
    };
  });

  const names = new Set();
  const sources = new Set();
  const tables = tablesIn.map((t) => {
    const label = str(t?.label, 80);
    if (!label) throw new DesignError('Every table needs a name.');
    const name = slug(t.fresh ? label : t.name || label); // fresh: added by hand, not saved yet
    if (names.has(name)) throw new DesignError(`Two tables have the name "${label}".`);
    names.add(name);
    let source = { type: 'manual' };
    if (t.source?.type === 'storage') {
      const st = storage.find((s) => s.key === t.source.key);
      const path = t.source.path === null || t.source.path === undefined ? null : String(t.source.path).slice(0, 200);
      const fits = st && (path === null ? st.shape === 'array' : st.shape === 'object' && !badName(path));
      if (!fits) throw new DesignError(`The table "${label}" does not match what the application saves.`);
      source = { type: 'storage', key: st.key, path };
    } else if (t.source?.type === 'form') {
      source = { type: 'form', page: str(t.source.page, 300), index: Math.max(0, Math.trunc(Number(t.source.index) || 0)) };
    }
    const id = JSON.stringify(source);
    if (source.type !== 'manual' && sources.has(id)) throw new DesignError(`Two tables use the same data: "${label}".`);
    sources.add(id);
    if (!Array.isArray(t.fields) || t.fields.length > LIMITS.fields) throw new DesignError(`A table can have up to ${LIMITS.fields} fields.`);
    const fields = t.fields.map(cleanField);
    if (new Set(fields.map((f) => f.name)).size !== fields.length) throw new DesignError(`The table "${label}" has two fields with the same name.`);
    const include = t.include !== false;
    if (include && source.type !== 'storage' && !fields.length) throw new DesignError(`Add at least one field to the table "${label}".`);
    return {
      name,
      label,
      ...(t.about ? { about: str(t.about, 200) } : {}),
      include,
      inputForm: source.type === 'manual' ? true : Boolean(t.inputForm),
      keyField: source.type === 'storage' ? str(t.keyField, 100) || 'id' : null,
      source,
      fields,
    };
  });
  return { storage, tables };
}

// By value: the database returns JSON with its properties in another order.
const sameSource = (a, b) => ['type', 'key', 'path', 'page', 'index'].every((k) => (a[k] ?? null) === (b[k] ?? null));

/** Keeps the tables, fields and choices of the running application when a new version is uploaded. */
function mergeDesign(old, fresh) {
  if (!old) return fresh;
  const storage = fresh.storage.map((s) => {
    const o = old.storage.find((x) => x.key === s.key);
    if (!o || o.shape !== s.shape) return s;
    const added = s.personalParts.filter((p) => !o.parts.includes(p));
    return { ...s, scope: o.scope, parts: [...new Set([...o.parts, ...s.parts])], personalParts: [...new Set([...o.personalParts, ...added])] };
  });
  old.storage.forEach((o) => { if (!storage.some((s) => s.key === o.key)) storage.push(o); });

  const tables = old.tables.map((o) => {
    const f = o.source.type !== 'manual' && fresh.tables.find((x) => sameSource(x.source, o.source));
    const added = f ? f.fields.filter((x) => !o.fields.some((y) => y.name === x.name)) : [];
    return { ...o, fields: [...o.fields, ...added] };
  });
  fresh.tables.forEach((f) => {
    const known = f.source.type === 'manual' ? tables.some((t) => t.name === f.name) : tables.some((t) => sameSource(t.source, f.source));
    if (known) return;
    let { name } = f;
    for (let i = 2; tables.some((t) => t.name === name); i += 1) name = `${f.name}_${i}`;
    tables.push({ ...f, name });
  });
  const fits = (t) => t.source.type !== 'storage'
    || storage.some((s) => s.key === t.source.key && (t.source.path === null ? s.shape === 'array' : s.shape === 'object'));
  return { storage, tables: tables.filter(fits) };
}

/** One value from a form or an Excel cell -> the value to save. Throws DesignError with a short reason. */
function toValue(field, raw) {
  if (raw === undefined || raw === null || raw === '') {
    if (field.required) throw new DesignError(`${field.label} is required.`);
    if (field.type === 'boolean') return false;
    return field.type === 'number' || field.type === 'json' ? null : '';
  }
  switch (field.type) {
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, '').trim() || NaN);
      if (!Number.isFinite(n)) throw new DesignError(`${field.label} must be a number.`);
      return n;
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return raw;
      const v = String(raw).trim().toLowerCase();
      if (['true', 'yes', 'y', '1', 'on'].includes(v)) return true;
      if (['false', 'no', 'n', '0', 'off'].includes(v)) return false;
      throw new DesignError(`${field.label} must be yes or no.`);
    }
    case 'date':
    case 'datetime': {
      const iso = raw instanceof Date ? raw.toISOString() : String(raw).trim();
      const day = iso.slice(0, 10);
      const ok = /^\d{4}-\d{2}-\d{2}$/.test(day) && /^$|^[T ]\d{2}:\d{2}/.test(iso.slice(10))
        && new Date(`${day}T00:00:00Z`).toString() !== 'Invalid Date' && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);
      if (!ok) throw new DesignError(`${field.label} must be a date like 2026-12-31.`);
      return field.type === 'date' ? day : iso.slice(0, 40);
    }
    case 'choice': {
      const v = String(raw).trim();
      if (!field.options.includes(v)) throw new DesignError(`${field.label} must be one of: ${field.options.slice(0, 12).join(', ')}.`);
      return v;
    }
    case 'json':
      if (typeof raw !== 'string') return raw;
      try { return JSON.parse(raw); } catch { throw new DesignError(`${field.label} has a value that is not valid JSON.`); }
    default:
      return String(raw).slice(0, 100000);
  }
}

module.exports = { FIELD_TYPES, DesignError, cleanDesign, mergeDesign, sameSource, toValue, slug, title, isPlain, badName };
