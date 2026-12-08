/* eslint-env browser */
// Runs inside the isolated frame of a design whose screens were connected to its tables (aiConnect.js).
// Records are kept in localStorage, one list per table, which the platform saves in the database.
// window.AppData gives the screens the records and an input form to add, change and delete them.
(function () {
  'use strict';
  var boot = window.__AUGMIS_TABLES__ || [];
  try { delete window.__AUGMIS_TABLES__; } catch (e) { window.__AUGMIS_TABLES__ = undefined; }
  var tables = {};
  boot.forEach(function (t) { tables[t.name] = t; });
  var listeners = [];
  var copy = function (v) { return JSON.parse(JSON.stringify(v)); };

  function tableOf(name) {
    if (!Object.prototype.hasOwnProperty.call(tables, name)) throw new Error('AppData: there is no table "' + name + '"');
    return tables[name];
  }
  function read(t) {
    var text = localStorage.getItem(t.key);
    // Samples are shown only while the application is tried. Once built, they are in the database.
    if (text === null) return copy(t.samples || []);
    try { var list = JSON.parse(text); return Array.isArray(list) ? list : []; } catch (e) { return []; }
  }
  function newId() {
    return Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(16)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  var waiting = false;
  function changed() {
    if (waiting) return;
    waiting = true;
    setTimeout(function () {
      waiting = false;
      if (!listeners.length) window.__augmisLocation.reload();
      listeners.forEach(function (f) { f(); });
    }, 0);
  }
  function write(t, list) { localStorage.setItem(t.key, JSON.stringify(list)); changed(); }

  // Values in the type of their field, so that the tables stay clean.
  function typed(t, values) {
    var out = {};
    t.fields.forEach(function (f) {
      if (!Object.prototype.hasOwnProperty.call(values, f.name)) return;
      var v = values[f.name];
      if (f.type === 'number') v = v === '' || v === null || v === undefined || !isFinite(Number(v)) ? null : Number(v);
      else if (f.type === 'boolean') v = v === true || v === 'true';
      else if (f.type !== 'json') v = v === null || v === undefined ? '' : String(v);
      out[f.name] = v;
    });
    return out;
  }

  var api = {
    list: function (name) { return read(tableOf(name)); },
    get: function (name, id) { return api.list(name).find(function (r) { return String(r._id) === String(id); }) || null; },
    add: function (name, values) {
      var t = tableOf(name);
      var record = { _id: newId() };
      t.fields.forEach(function (f) { record[f.name] = f.type === 'number' || f.type === 'json' ? null : f.type === 'boolean' ? false : ''; });
      Object.assign(record, typed(t, values || {}));
      write(t, [record].concat(read(t)));
      return record._id;
    },
    update: function (name, id, values) {
      var t = tableOf(name);
      write(t, read(t).map(function (r) { return String(r._id) === String(id) ? Object.assign({}, r, typed(t, values || {})) : r; }));
    },
    remove: function (name, id) {
      var t = tableOf(name);
      write(t, read(t).filter(function (r) { return String(r._id) !== String(id); }));
    },
    options: function (name, field) {
      var f = tableOf(name).fields.find(function (x) { return x.name === field; });
      return f && f.options ? f.options.slice() : [];
    },
    onChange: function (f) { if (typeof f === 'function') listeners.push(f); },
    openForm: openForm,
    esc: function (v) {
      return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; });
    },
    date: function (v) {
      var d = /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? new Date(String(v).slice(0, 10) + 'T12:00:00') : null;
      return d && !isNaN(d) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
    },
    number: function (v) { return v === null || v === undefined || v === '' || !isFinite(Number(v)) ? '' : Number(v).toLocaleString('en-US'); }
  };
  Object.defineProperty(window, 'AppData', { value: Object.freeze(api), enumerable: true });

  // ---------- input form ----------
  function el(tag, props, parent) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) { if (k in e) e[k] = props[k]; else e.setAttribute(k, props[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }
  var STYLE = ':host{all:initial}*{box-sizing:border-box;font-family:"Segoe UI",system-ui,sans-serif}'
    + 'dialog{border:0;border-radius:10px;padding:0;width:min(620px,94vw);max-height:90vh;color:#17212f;background:#fff;box-shadow:0 20px 60px rgba(0,0,0,.3)}dialog::backdrop{background:rgba(15,25,40,.45)}'
    + 'form{display:flex;flex-direction:column;max-height:90vh}h2{margin:0;padding:20px 24px 12px;font-size:19px;font-weight:600}'
    + '.f{padding:4px 24px 12px;display:grid;grid-template-columns:1fr 1fr;gap:14px;overflow:auto}.w{grid-column:1/-1}label{display:block;font-size:13px;font-weight:600}label.c{display:flex;gap:8px;align-items:center}'
    + 'input:not([type=checkbox]),select,textarea{display:block;width:100%;margin-top:5px;padding:9px 10px;border:1px solid #b9c3cf;border-radius:6px;font-size:14px;font-weight:400;background:#fff;color:inherit}'
    + ':focus-visible{outline:2px solid #0879df;outline-offset:1px}.b{display:flex;gap:8px;padding:14px 24px 18px;border-top:1px solid #e3e8ee}.s{flex:1}'
    + 'button{padding:9px 16px;border-radius:6px;border:1px solid #b9c3cf;background:#fff;font-size:14px;font-weight:600;cursor:pointer;color:inherit}.p{background:#1d4ed8;border-color:#1d4ed8;color:#fff}.d{color:#a32020;border-color:#e2b6b6}'
    + '@media(max-width:560px){.f{grid-template-columns:1fr}}';

  function openForm(name, id, preset) {
    var t = tableOf(name);
    var old = id ? api.get(name, id) : null;
    if (id && !old) return;
    var values = Object.assign({}, preset || {}, old || {});
    var before = document.activeElement;
    var host = el('div', {}, document.body);
    var root = host.attachShadow({ mode: 'open' });
    el('style', { textContent: STYLE }, root);
    var dialog = el('dialog', { 'aria-labelledby': 't' }, root);
    var form = el('form', { method: 'dialog' }, dialog);
    el('h2', { id: 't', textContent: (old ? 'Change: ' : 'New: ') + t.label }, form);
    var box = el('div', { className: 'f' }, form);
    var inputs = {};
    t.fields.filter(function (f) { return f.type !== 'json'; }).forEach(function (f) {
      var label = el('label', { className: f.type === 'longtext' ? 'w' : f.type === 'boolean' ? 'c' : '' }, box);
      var v = values[f.name];
      if (v === null || v === undefined) v = '';
      var input;
      if (f.type === 'boolean') { input = el('input', { type: 'checkbox', checked: v === true || v === 'true' }, label); el('span', { textContent: f.label }, label); } else {
        label.appendChild(document.createTextNode(f.label + (f.required ? ' *' : '')));
        if (f.type === 'choice') {
          input = el('select', {}, label);
          var options = f.options.indexOf(v) < 0 && v !== '' ? [String(v)].concat(f.options) : f.options;
          [''].concat(options).forEach(function (o) { el('option', { value: o, textContent: o || 'Choose…' }, input); });
        } else if (f.type === 'longtext') input = el('textarea', { rows: 3 }, label);
        else input = el('input', { type: { number: 'number', date: 'date', datetime: 'datetime-local' }[f.type] || 'text' }, label);
        if (f.type === 'number') input.step = 'any';
        input.value = f.type === 'datetime' ? String(v).slice(0, 16).replace(' ', 'T') : v;
        input.required = Boolean(f.required);
      }
      input.name = f.name;
      inputs[f.name] = input;
    });
    var bar = el('div', { className: 'b' }, form);
    if (old) {
      var del = el('button', { type: 'button', className: 'd', textContent: 'Delete' }, bar);
      var sure = false;
      del.onclick = function () {
        if (!sure) { sure = true; del.textContent = 'Delete this record?'; return; }
        dialog.close();
        api.remove(name, id);
      };
    }
    el('span', { className: 's' }, bar);
    el('button', { type: 'button', textContent: 'Cancel' }, bar).onclick = function () { dialog.close(); };
    el('button', { type: 'submit', className: 'p', textContent: 'Save' }, bar);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var next = {};
      Object.keys(inputs).forEach(function (k) {
        var v = inputs[k].type === 'checkbox' ? inputs[k].checked : inputs[k].value;
        if (!old || v !== (inputs[k].type === 'checkbox' ? values[k] === true : String(values[k] === null || values[k] === undefined ? '' : values[k]))) next[k] = v;
      });
      dialog.close();
      if (old) api.update(name, id, next);
      else api.add(name, Object.assign({}, preset || {}, next));
    });
    dialog.addEventListener('close', function () { host.remove(); if (before && before.focus) before.focus(); });
    // Keys typed here are not shortcuts of the application.
    ['keydown', 'keyup', 'keypress'].forEach(function (k) { host.addEventListener(k, function (e) { e.stopPropagation(); }); });
    dialog.showModal();
  }

  // ---------- buttons and rows without code ----------
  // data-add="table" [data-values='{"stage":"Open"}'], data-edit="table" data-id="…",
  // data-update="table" data-id="…" data-values='{"stage":"Done"}'
  function act(e) {
    var target = e.target && e.target.closest && e.target.closest('[data-add],[data-edit],[data-update]');
    if (!target) return;
    // A button inside a row that does something else keeps its own function.
    var inner = e.target.closest('button,a,input,select,textarea,[onclick]');
    if (inner && inner !== target && target.contains(inner)) return;
    var d = target.dataset;
    var values = {};
    try { values = JSON.parse(d.values || '{}'); } catch (x) { /* none */ }
    e.preventDefault();
    e.stopPropagation();
    if (d.update) api.update(d.update, d.id, values);
    else if (d.edit) openForm(d.edit, d.id);
    else openForm(d.add, null, values);
  }
  window.addEventListener('click', act, true);
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.matches && e.target.matches('[data-edit],[data-add],[data-update]') && !/^(BUTTON|A)$/.test(e.target.tagName)) act(e);
  }, true);
  function reachable() {
    document.querySelectorAll('[data-edit]:not([tabindex]),[data-add]:not([tabindex]),[data-update]:not([tabindex])').forEach(function (n) {
      n.style.cursor = 'pointer';
      n.tabIndex = 0;
      if (n.dataset.edit && !n.title) n.title = 'Open';
    });
  }
  new MutationObserver(reachable).observe(document, { subtree: true, childList: true });
  document.addEventListener('DOMContentLoaded', reachable);
}());
