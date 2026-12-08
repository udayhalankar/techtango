// server/services/appbackend/analyse.js
// Finds out what an application saves, without running it: localStorage keys,
// lists of records with their fields, forms and file inputs. The result is a
// proposal that the administrator checks before anything is created.
const parse5 = require('parse5');
const { walk, chain, attrs, elements, textOf } = require('./code');
const { slug, title, isPlain, badName } = require('./design');

// Settings of one user, not data of the organisation.
const PERSONAL_KEY = /theme|dark.?mode|lang(uage)?$|locale|sidebar|collapsed|layout|current.?user|session|token|filter|last.?(view|page|tab)|prefs?$|preferences?$|draft/i;
const PERSONAL_PART = /^(user|currentUser|current_user|me|session|theme|ui|prefs?|preferences?|filters?|view|activeTab|language|lang|locale|selected\w*)$/i;

const isFn = (n) => /^(Function(Declaration|Expression)|ArrowFunctionExpression)$/.test(n?.type);
const paramName = (p) => (p.type === 'AssignmentPattern' ? p.left.name : p.name);
const propName = (p) => String(p.key.name ?? p.key.value);

// Values, properties and calls of all scripts, by name.
function buildIndex(scripts) {
  const idx = { values: new Map(), calls: new Map(), props: new Map() };
  const put = (map, name, item) => { if (!map.has(name)) map.set(name, []); map.get(name).push(item); };
  scripts.forEach((s, script) => walk(s.ast, (n, at) => {
    const info = (value) => ({ value, script, start: n.start });
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) put(idx.values, n.id.name, info(n.init));
    if (n.type === 'FunctionDeclaration' && n.id) put(idx.values, n.id.name, info(n));
    if (n.type === 'AssignmentExpression' && n.operator === '=') {
      if (n.left.type === 'Identifier') put(idx.values, n.left.name, info(n.right));
      else if (n.left.type === 'MemberExpression' && !n.left.computed) put(idx.props, n.left.property.name, info(n.right));
    }
    if ((n.type === 'Property' && n.kind === 'init' && !n.computed) || (n.type === 'MethodDefinition' && !n.computed)) put(idx.props, propName(n), info(n.value));
    if (n.type === 'CallExpression') {
      const name = chain(n.callee) || (n.callee.type === 'MemberExpression' && !n.callee.computed ? n.callee.property.name : '');
      if (name) put(idx.calls, name.split('.').pop(), { node: n, script, at });
    }
  }));
  return idx;
}

function createResolver(idx) {
  // The definition that most likely belongs to this use: same script, closest before it.
  const pick = (list, script, pos) => {
    if (!list?.length) return null;
    const same = list.filter((x) => x.script === script);
    const before = same.filter((x) => x.start <= pos);
    return before[before.length - 1] || same[0] || list[0];
  };

  const returned = (f) => {
    if (f.body.type !== 'BlockStatement') return [f.body];
    const out = [];
    const stack = [...f.body.body];
    while (stack.length) {
      const n = stack.shift();
      if (!n || isFn(n)) continue;
      if (n.type === 'ReturnStatement' && n.argument) out.push(n.argument);
      ['body', 'consequent', 'alternate', 'block', 'handler', 'finalizer'].forEach((k) => { if (n[k]) stack.push(...[].concat(n[k])); });
    }
    return out;
  };

  // Text of a storage key: { value, prefix }, or null when it is not known.
  function text(node, script, depth = 0) {
    if (!node || depth > 6) return null;
    const join = (a, b) => {
      if (!a) return null;
      if (a.prefix) return a;
      if (b) return { value: a.value + b.value, prefix: b.prefix };
      return a.value ? { value: a.value, prefix: true } : null;
    };
    switch (node.type) {
      case 'Literal': return ['string', 'number'].includes(typeof node.value) ? { value: String(node.value), prefix: false } : null;
      case 'BinaryExpression': return node.operator === '+' ? join(text(node.left, script, depth + 1), text(node.right, script, depth + 1)) : null;
      case 'TemplateLiteral': {
        let out = { value: node.quasis[0].value.cooked || '', prefix: false };
        node.expressions.forEach((e, i) => {
          out = join(join(out, text(e, script, depth + 1)), { value: node.quasis[i + 1].value.cooked || '', prefix: false });
        });
        return out;
      }
      case 'Identifier':
      case 'MemberExpression': {
        if (node.computed) return null;
        const list = node.type === 'Identifier' ? idx.values.get(node.name) : idx.props.get(node.property.name);
        const d = pick((list || []).filter((x) => x.value !== node && !isFn(x.value)), script, node.start);
        return d ? text(d.value, d.script, depth + 1) : null;
      }
      default: return null;
    }
  }

  // The array and object literals that an expression can stand for.
  function literals(node, script, depth = 0) {
    if (!node || depth > 7) return [];
    const next = (n, s = script) => literals(n, s, depth + 1);
    switch (node.type) {
      case 'ArrayExpression':
      case 'ObjectExpression': return [{ node, script }];
      case 'Literal':
        if (typeof node.value !== 'string' || !/^\s*[[{]/.test(node.value)) return [];
        try { return [{ data: JSON.parse(node.value) }]; } catch { return []; }
      case 'LogicalExpression': return [...next(node.right), ...next(node.left)];
      case 'ConditionalExpression': return [...next(node.consequent), ...next(node.alternate)];
      case 'Identifier': {
        const list = (idx.values.get(node.name) || []).filter((d) => d.value !== node && !isFn(d.value));
        const first = pick(list, script, node.start);
        if (!first) return [];
        return [first, ...list.filter((d) => d !== first && d.script === first.script)].slice(0, 6).flatMap((d) => next(d.value, d.script));
      }
      case 'MemberExpression': {
        if (node.computed) return [];
        const d = pick((idx.props.get(node.property.name) || []).filter((x) => x.value !== node && !isFn(x.value)), script, node.start);
        return d ? next(d.value, d.script) : [];
      }
      case 'CallExpression': {
        const name = chain(node.callee);
        if (/^JSON\.(parse|stringify)$/.test(name) || name === 'structuredClone') return next(node.arguments[0]);
        if (name === 'Object.assign') return node.arguments.flatMap((a) => next(a));
        if (isFn(node.callee)) return returned(node.callee).flatMap((r) => next(r));
        const short = name.split('.').pop();
        const fns = (map) => (map.get(short) || []).filter((x) => isFn(x.value));
        const d = pick(fns(idx.values), script, node.start) || pick(fns(idx.props), script, node.start);
        return d ? returned(d.value).flatMap((r) => next(r, d.script)) : [];
      }
      default: return [];
    }
  }

  // A literal as data; undefined for anything that depends on running the code.
  function data(node, script, depth = 0) {
    if (!node || depth > 8) return undefined;
    const next = (n) => data(n, script, depth + 1);
    switch (node.type) {
      case 'Literal': return node.regex || node.bigint ? undefined : node.value;
      case 'TemplateLiteral': return node.expressions.length ? undefined : node.quasis[0].value.cooked;
      case 'UnaryExpression': {
        const v = next(node.argument);
        if (v === undefined) return undefined;
        if (node.operator === '-') return -v;
        return node.operator === '!' ? !v : undefined;
      }
      case 'ArrayExpression': {
        const a = node.elements.map(next);
        return a.includes(undefined) ? undefined : a;
      }
      case 'ObjectExpression': {
        const o = {};
        for (const p of node.properties) {
          if (p.type !== 'Property' || p.computed || badName(propName(p))) return undefined;
          const v = next(p.value);
          if (v === undefined) return undefined;
          o[propName(p)] = v;
        }
        return o;
      }
      case 'Identifier': {
        const d = pick(idx.values.get(node.name), script, node.start);
        return d && d.value !== node && !isFn(d.value) ? data(d.value, d.script, depth + 1) : undefined;
      }
      default: return undefined;
    }
  }
  return { text, literals, data };
}

function guessType(name, node, value) {
  if (Array.isArray(value) || isPlain(value) || /^(Array|Object)Expression$/.test(node?.type)) return 'json';
  if (typeof value === 'boolean' || /^(is|has|can)[A-Z_]/.test(name) || /^(done|completed|active|enabled)$/i.test(name)) return 'boolean';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:/.test(value)) return 'datetime';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return 'date';
  if (node?.type === 'CallExpression' && node.callee.property?.name === 'toISOString') return 'datetime';
  if (node?.type === 'CallExpression' && /^(Number|parseInt|parseFloat|Number\.parse\w+)$/.test(chain(node.callee))) return 'number';
  if (/(^|[a-z_])(date|Date)$|^(due|dob)$/.test(name)) return 'date';
  if (/description|comment|remark|notes?$|details?$|address|message/i.test(name)) return 'longtext';
  return 'text';
}

const makeField = (name, type, extra) => ({ name, label: title(name), type, ...extra });

function mergeFields(list, more) {
  more.forEach((f) => {
    const o = list.find((x) => x.name === f.name);
    if (!o) list.push(f);
    else if (o.type === 'text' && f.type !== 'text') Object.assign(o, f, { label: o.label });
  });
  return list;
}

function fieldsFromData(rows) {
  const list = [];
  rows.filter(isPlain).slice(0, 200).forEach((row) => {
    mergeFields(list, Object.keys(row).filter((k) => k && !badName(k)).slice(0, 150).map((k) => makeField(k, guessType(k, null, row[k]))));
  });
  return list;
}

// Field list of a <form> or of any other group of inputs.
// named: only inputs that can be found again in the running page.
function inputFields(inputs, scope, named = false) {
  const labels = new Map(scope.filter((e) => e.tagName === 'label' && attrs(e).for).map((e) => [attrs(e).for, textOf(e)]));
  const tidy = (s) => String(s || '').replace(/\s+/g, ' ').replace(/[\s*:]+$/, '').trim().slice(0, 120);
  const fields = [];
  let files = 0;
  let password = false;
  inputs.forEach((el) => {
    if (!/^(input|select|textarea)$/.test(el.tagName)) return;
    const a = attrs(el);
    const type = el.tagName === 'input' ? (a.type || 'text').toLowerCase() : el.tagName;
    if (type === 'file') { files += 1; return; }
    if (type === 'password') { password = true; return; }
    if (/^(submit|button|reset|image|hidden|search)$/.test(type)) return;
    let wrap = el.parentNode;
    while (wrap?.tagName && wrap.tagName !== 'label') wrap = wrap.parentNode;
    const inLabel = wrap?.tagName === 'label' ? tidy(wrap.childNodes.filter((c) => !/^(input|select|textarea)$/.test(c.tagName || '')).map(textOf).join(' ')) : '';
    const label = tidy(labels.get(a.id)) || inLabel || tidy(a['aria-label']) || tidy(a.placeholder);
    const name = a.name || a.id || (named ? '' : slug(label, ''));
    if (!name || badName(name)) return;
    const old = fields.find((f) => f.name === name);
    if (type === 'radio') {
      if (old?.options) old.options.push(a.value || 'on');
      else if (!old) fields.push(makeField(name, 'choice', { options: [a.value || 'on'] }));
      return;
    }
    if (old) return;
    const extra = { label: label || title(name), ...(a.required !== undefined ? { required: true } : {}) };
    if (type === 'select') {
      const options = [...new Set(elements(el).filter((o) => o.tagName === 'option').map((o) => (attrs(o).value ?? textOf(o)).trim()).filter(Boolean))].slice(0, 200);
      const choice = options.length && a.multiple === undefined;
      fields.push(makeField(name, choice ? 'choice' : 'text', choice ? { ...extra, options } : extra));
    } else {
      const types = { textarea: 'longtext', number: 'number', range: 'number', date: 'date', 'datetime-local': 'datetime', checkbox: 'boolean' };
      fields.push(makeField(name, types[type] || 'text', extra));
    }
  });
  return { fields, files, password };
}

/** @returns {{ design: {storage, tables}, summary: object }} */
function analyse(pkg, code) {
  const idx = buildIndex(code.scripts);
  const R = createResolver(idx);
  const storage = [];
  const tables = [];
  const notes = [];

  const addTable = (t) => {
    const base = slug(t.label);
    let name = base;
    for (let i = 2; tables.some((x) => x.name === name); i += 1) name = `${base}_${i}`;
    tables.push({ name, include: true, inputForm: false, keyField: null, ...t });
  };

  // 1) Every use of localStorage -------------------------------------------------
  const uses = []; // { key, prefix, value: node|null, script }
  let writes = 0;
  let unknownKeys = 0;

  const addUse = (keyNode, valueNode, script, at, depth = 0) => {
    // save(key, data) { localStorage.setItem(key, ...) }: the names are in the calls of save().
    if (keyNode?.type === 'Identifier' && depth < 3) {
      for (let p = at; p; p = p.parent) {
        if (!isFn(p.node)) continue;
        const params = p.node.params.map(paramName);
        const ki = params.indexOf(keyNode.name);
        if (ki < 0) continue;
        const owner = p.parent?.node;
        const name = p.node.id?.name || owner?.id?.name || owner?.key?.name || (owner?.type === 'AssignmentExpression' ? chain(owner.left).split('.').pop() : '');
        const inner = valueNode?.type === 'CallExpression' && chain(valueNode.callee) === 'JSON.stringify' ? valueNode.arguments[0] : valueNode;
        const vi = inner?.type === 'Identifier' ? params.indexOf(inner.name) : -1;
        (idx.calls.get(name) || []).forEach((c) => {
          // load(key, fallback): the fallback shows what is stored.
          const v = vi >= 0 ? c.node.arguments[vi] : !valueNode && params.length > 1 ? c.node.arguments[ki + 1] : null;
          addUse(c.node.arguments[ki], v, c.script, c.at, depth + 1);
        });
        return;
      }
    }
    const t = R.text(keyNode, script);
    if (t?.value) uses.push({ key: t.value, prefix: t.prefix, value: valueNode || null, script });
    else unknownKeys += 1;
  };

  const isStore = (node) => {
    const name = chain(node);
    if (/^((window|self|globalThis)\.)?localStorage$/.test(name)) return true;
    return Boolean(name) && !name.includes('.') && (idx.values.get(name) || []).some((d) => /^(window\.)?localStorage$/.test(chain(d.value)));
  };
  code.scripts.forEach((s, si) => walk(s.ast, (n, at) => {
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed) {
      const method = n.callee.property.name;
      if ((method !== 'getItem' && method !== 'setItem') || !isStore(n.callee.object)) return;
      let value = null;
      if (method === 'setItem') {
        writes += 1;
        [, value] = n.arguments;
      } else {
        // JSON.parse(localStorage.getItem(k) || '[]')  and  JSON.parse(localStorage.getItem(k)) || []
        for (let p = at.parent, child = n; p && !value; child = p.node, p = p.parent) {
          if (p.node.type === 'LogicalExpression' && p.node.left === child) value = p.node.right;
          else if (!(p.node.type === 'CallExpression' && chain(p.node.callee) === 'JSON.parse')) break;
        }
      }
      addUse(n.arguments[0], value, si, at);
    }
    if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && isStore(n.left.object)) {
      writes += 1;
      if (n.left.computed) addUse(n.left.property, n.right, si, at);
      else uses.push({ key: n.left.property.name, prefix: false, value: n.right, script: si });
    }
  }));

  // Fields of the records that the code puts into a list:
  // list.push({...}), list = [{...}], list = [...list, {...}]
  const recordFields = (listName) => {
    const out = [];
    const read = (node, script) => {
      if (!node || node.type === 'SpreadElement') return;
      R.literals(node, script).forEach((l) => {
        if (l.data !== undefined) mergeFields(out, fieldsFromData([].concat(l.data)));
        else if (l.node.type === 'ArrayExpression') l.node.elements.slice(0, 6).forEach((e) => read(e, l.script));
        else {
          mergeFields(out, l.node.properties.filter((p) => p.type === 'Property' && !p.computed && propName(p) && !badName(propName(p)))
            .map((p) => makeField(propName(p), guessType(propName(p), p.value, R.data(p.value, l.script)))));
        }
      });
    };
    ['push', 'unshift'].forEach((m) => (idx.calls.get(m) || []).forEach((c) => {
      if (chain(c.node.callee).split('.').slice(-2)[0] === listName) c.node.arguments.forEach((a) => read(a, c.script));
    }));
    // Lists written out in the code can belong to something else with the same name
    // (menu "actions"), so they count only when no record is added anywhere.
    if (!out.length) [...(idx.values.get(listName) || []), ...(idx.props.get(listName) || [])].forEach((d) => {
      if (d.value.type === 'ArrayExpression') d.value.elements.slice(0, 6).forEach((e) => read(e, d.script));
    });
    return out.slice(0, 150);
  };

  const byKey = new Map();
  uses.forEach((u) => byKey.set(u.key, [...(byKey.get(u.key) || []), u]));
  for (const [key, list] of byKey) {
    const prefix = list.every((u) => u.prefix);
    const found = prefix ? [] : list.filter((u) => u.value).flatMap((u) => R.literals(u.value, u.script));
    const isList = (l) => (l.data !== undefined ? Array.isArray(l.data) : l.node.type === 'ArrayExpression');
    const size = (l) => (l.data !== undefined ? Object.keys(l.data).length : l.node.properties.length);
    const objects = found.filter((l) => !isList(l)).sort((a, b) => size(b) - size(a));
    const lists = found.filter(isList);
    let shape = 'value';
    if (objects.length && (size(objects[0]) || !lists.length)) shape = 'object';
    else if (lists.length) shape = 'array';
    const entry = { key, prefix, shape, scope: PERSONAL_KEY.test(key) && shape !== 'array' ? 'personal' : 'shared', personalParts: [], parts: [], defaults: {} };
    storage.push(entry);

    if (shape === 'object') {
      const best = objects[0];
      const props = best.data !== undefined
        ? Object.keys(best.data).map((name) => ({ name, value: best.data[name] }))
        : best.node.properties.filter((p) => p.type === 'Property' && !p.computed).map((p) => ({
          name: propName(p),
          value: R.data(p.value, best.script),
          list: R.literals(p.value, best.script).some((l) => l.node?.type === 'ArrayExpression' || Array.isArray(l.data)),
        }));
      props.filter((p) => !badName(p.name)).slice(0, 200).forEach((p) => {
        entry.parts.push(p.name);
        if (p.value !== undefined) entry.defaults[p.name] = p.value;
        if (PERSONAL_PART.test(p.name)) { entry.personalParts.push(p.name); return; }
        const simple = Array.isArray(p.value) && p.value.length && !p.value.some(isPlain); // ["Red", "Blue"]
        if ((Array.isArray(p.value) || (p.value === undefined && p.list)) && !simple && entry.scope === 'shared') {
          const fields = mergeFields(recordFields(p.name), Array.isArray(p.value) ? fieldsFromData(p.value) : []);
          addTable({ label: title(p.name), source: { type: 'storage', key, path: p.name }, keyField: 'id', fields });
        }
      });
    } else if (shape === 'array') {
      const names = new Set();
      list.forEach((u) => {
        let v = u.value;
        while (v?.type === 'CallExpression' && /^JSON\.(stringify|parse)$/.test(chain(v.callee))) [v] = v.arguments;
        if (chain(v)) names.add(chain(v).split('.').pop());
      });
      const fields = [];
      names.forEach((n) => mergeFields(fields, recordFields(n)));
      lists.forEach((l) => { if (l.data) mergeFields(fields, fieldsFromData(l.data)); });
      const label = [...names].find((n) => n.length > 2 && !/^(data|list|items|arr|result|value)$/i.test(n)) || key.split(/[.:/]/).pop();
      addTable({ label: title(label) || 'Records', source: { type: 'storage', key, path: null }, keyField: 'id', fields });
    }
  }

  // 2) Forms and inputs in the pages ----------------------------------------------
  const allCode = code.scripts.map((s) => s.code).join('\n');
  const submits = /addEventListener\(\s*['"`]submit['"`]|\.onsubmit\s*=/.test(allCode);
  const saves = writes > 0;
  const forms = [];
  let fileInputs = 0;

  for (const page of code.pages) {
    const base = title(page.path.replace(/\.html?$/i, '').split('/').pop());
    const titleEl = page.els.find((e) => e.tagName === 'title');
    const pageName = (base === 'Index' ? textOf(titleEl || {}).trim().slice(0, 40) : base) || 'Records';
    const formEls = page.els.filter((e) => e.tagName === 'form');
    const inForm = new Set(formEls.flatMap((f) => elements(f)));

    formEls.forEach((el, index) => {
      const a = attrs(el);
      const inner = elements(el);
      const info = inputFields(inner, page.els, true);
      fileInputs += info.files;
      const other = /search|filter|log.?in|sign.?in/i.test(`${a.id || ''} ${a.name || ''} ${a.class || ''} ${a.role || ''}`);
      const usable = info.fields.length > 0 && !other && !info.password;
      const own = saves && (a.onsubmit !== undefined || submits || Boolean(a.id && allCode.includes(a.id)));
      const heading = inner.find((e) => /^(h[1-6]|legend)$/.test(e.tagName));
      const idName = title(a.id || a.name || '').replace(/\b(form|frm)\b/i, '').trim();
      const label = title(idName) || (heading ? textOf(heading).trim().slice(0, 60) : '') || `${pageName} form${formEls.length > 1 ? ` ${index + 1}` : ''}`;
      forms.push({ page: page.path, index, label, fields: info.fields.length, savedBy: own ? 'application' : usable ? 'platform' : 'none' });
      if (usable && !own) addTable({ label, source: { type: 'form', page: page.path, index }, inputForm: true, fields: info.fields });
    });

    const loose = page.els.filter((e) => /^(input|select|textarea)$/.test(e.tagName) && !inForm.has(e));
    const info = inputFields(loose, page.els);
    fileInputs += info.files;
    if (saves) continue;
    // Screens that save nothing: inputs outside a form, and registers shown as a
    // table. There is nothing to connect to, so the platform offers an input form.
    if (info.fields.length > 1 && !info.password) addTable({ label: pageName, source: { type: 'manual' }, inputForm: true, fields: info.fields });
    page.els.filter((e) => e.tagName === 'table').slice(0, 10).forEach((tbl, i) => {
      const inner = elements(tbl);
      const fields = [];
      inner.filter((e) => e.tagName === 'th').slice(0, 40).forEach((e) => {
        const label = textOf(e).replace(/\s+/g, ' ').trim().slice(0, 120);
        const name = slug(label, '');
        if (name && !/^(actions?|edit|delete|view)$/.test(name) && !fields.some((f) => f.name === name)) fields.push({ name, label, type: guessType(name, null) });
      });
      const cap = inner.find((e) => e.tagName === 'caption');
      if (fields.length > 1) addTable({ label: (cap && textOf(cap).trim().slice(0, 60)) || `${pageName} list${i ? ` ${i + 1}` : ''}`, source: { type: 'manual' }, inputForm: true, fields });
    });
  }

  // Screens that the code writes as text
  let codeForms = 0;
  code.scripts.forEach((s) => walk(s.ast, (n) => {
    let html = '';
    if (n.type === 'TemplateLiteral') html = n.quasis.map((q) => q.value.cooked || '').join('x');
    else if (n.type === 'Literal' && typeof n.value === 'string') html = n.value;
    if (!/<(form|input)\b/i.test(html)) return;
    const els = elements(parse5.parseFragment(html));
    codeForms += els.filter((e) => e.tagName === 'form').length;
    fileInputs += els.filter((e) => e.tagName === 'input' && /^file$/i.test(attrs(e).type || '')).length;
  }));

  // Data that comes from a server of its own: fetch('/api/rooms')
  const serverPaths = new Set();
  code.scripts.forEach((s) => walk(s.ast, (n) => {
    if (n.type !== 'CallExpression') return;
    const name = chain(n.callee).replace(/^(window|self|globalThis)\./, '');
    if (!/^(fetch|axios(\.\w+)?|\$\.(ajax|get|post|getJSON))$/.test(name) && !/\.open$/.test(name)) return;
    let u = n.arguments[/\.open$/.test(name) ? 1 : 0];
    while (u?.type === 'BinaryExpression') u = u.left;
    const v = u?.type === 'Literal' ? u.value : u?.type === 'TemplateLiteral' ? u.quasis[0].value.cooked : null;
    if (typeof v === 'string' && /^\.{0,2}\/(?!\/)/.test(v) && !/\.(json|csv|txt|html?|svg)$/i.test(v)) serverPaths.add(v);
  }));
  let kind = saves ? 'browser' : 'design';
  if (pkg.sourceOnly) kind = 'source';
  else if (serverPaths.size) kind = 'server';
  if (kind === 'source') notes.push('This is the source code of a project, and a browser cannot run it. Build the project first (usually "npm run build") and upload a ZIP of the folder dist or build.');
  if (kind === 'server') notes.push(`The application gets data from a server of its own (${[...serverPaths].slice(0, 4).join(', ')}). That server does not run here, so these parts do not work, and neither does a sign-in that depends on it.`);
  if (kind === 'design') notes.push('This is a design: its own screens save nothing. Records of its tables are entered under Data, in an input form that we create.');

  if (fileInputs) notes.push(`The application has ${fileInputs} file input(s). Attachments are kept only when the application saves them inside its records. Separate file storage comes in a later version.`);
  if (unknownKeys) notes.push('Some storage names are only known while the application runs. Use "Try the application" to find them. Anything not listed is kept for each user separately.');

  return {
    design: { storage: storage.slice(0, 60), tables: tables.slice(0, 60) },
    summary: {
      pages: code.pages.map((p) => p.path),
      files: pkg.files.length,
      bytes: pkg.files.reduce((n, f) => n + f.content.length, 0),
      savesInBrowser: saves,
      kind,
      dbSchema: pkg.dbSchema || '',
      forms,
      codeForms,
      fileInputs,
      notes,
    },
  };
}

/**
 * Adds what the application really saved during a trial run in the browser.
 * samples: { storageKey: text }. Values are used only to find names and types.
 */
function learn(design, samples) {
  const storage = design.storage.map((s) => ({ ...s, parts: [...s.parts], personalParts: [...s.personalParts] }));
  const tables = design.tables.map((t) => ({ ...t, fields: t.fields.map((f) => ({ ...f })) }));
  const addTable = (label, source, rows) => {
    const base = slug(label);
    let name = base;
    for (let i = 2; tables.some((x) => x.name === name); i += 1) name = `${base}_${i}`;
    tables.push({ name, label: title(label) || 'Records', include: true, inputForm: false, keyField: 'id', source, fields: fieldsFromData(rows) });
  };
  const visit = (key, path, rows) => {
    const t = tables.find((x) => x.source.type === 'storage' && x.source.key === key && x.source.path === path);
    if (t) mergeFields(t.fields, fieldsFromData(rows));
    else if (rows.length && rows.every(isPlain)) addTable(path ?? key.split(/[.:/]/).pop(), { type: 'storage', key, path }, rows);
  };
  Object.entries(samples || {}).slice(0, 60).forEach(([key, text]) => {
    if (!key || key.length > 300 || typeof text !== 'string') return;
    let value = text;
    try { value = JSON.parse(text); } catch { /* plain text */ }
    let s = storage.find((x) => !x.prefix && x.key === key);
    if (!s && storage.some((x) => x.prefix && key.startsWith(x.key))) return;
    const shape = Array.isArray(value) ? 'array' : isPlain(value) ? 'object' : 'value';
    if (!s) {
      s = { key, prefix: false, shape, scope: shape === 'value' || PERSONAL_KEY.test(key) ? 'personal' : 'shared', personalParts: [], parts: [], defaults: {} };
      storage.push(s);
    }
    if (s.shape === 'value' && shape !== 'value') s.shape = shape;
    if (s.shape !== shape || s.scope !== 'shared') return;
    if (shape === 'array') visit(key, null, value);
    if (shape !== 'object') return;
    Object.keys(value).filter((p) => !badName(p)).slice(0, 200).forEach((p) => {
      if (!s.parts.includes(p)) {
        s.parts.push(p);
        if (PERSONAL_PART.test(p)) s.personalParts.push(p);
      }
      if (Array.isArray(value[p]) && !s.personalParts.includes(p)) visit(key, p, value[p]);
    });
  });
  return { storage, tables };
}

module.exports = { analyse, learn };
