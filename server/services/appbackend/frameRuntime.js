/* eslint-env browser */
// Runs in the browser, inside the isolated frame, before the code of the uploaded
// application. The frame has no access to the platform, the sign-in or the network.
// It gives the application the browser features it expects (localStorage, links
// between pages, its own files) and passes changes to the platform page, which
// saves them with the signed-in user's rights.
(function () {
  'use strict';
  var boot = window.__AUGMIS_BOOT__ || {};
  try { delete window.__AUGMIS_BOOT__; } catch (e) { window.__AUGMIS_BOOT__ = undefined; }
  var host = window.parent;
  var assets = boot.assets || {};
  var pages = boot.pages || [];
  var forms = boot.forms || [];
  var post = function (type, data) { host.postMessage(Object.assign({ augmis: 1, type: type }, data), '*'); };

  // ---------- localStorage, sessionStorage, cookies ----------
  function makeStorage(initial, onChange) {
    var map = new Map(Object.keys(initial || {}).map(function (k) { return [k, String(initial[k])]; }));
    var api = {
      getItem: function (k) { k = String(k); return map.has(k) ? map.get(k) : null; },
      setItem: function (k, v) {
        k = String(k); v = String(v);
        if (map.get(k) === v) return;
        map.set(k, v); onChange(k, v);
      },
      removeItem: function (k) { k = String(k); if (map.delete(k)) onChange(k, null); },
      clear: function () { Array.from(map.keys()).forEach(api.removeItem); },
      key: function (i) { return Array.from(map.keys())[i] === undefined ? null : Array.from(map.keys())[i]; }
    };
    return new Proxy(api, {
      get: function (t, p) {
        if (p === 'length') return map.size;
        if (typeof p !== 'string' || p in t) return t[p];
        return map.has(p) ? map.get(p) : undefined;
      },
      set: function (t, p, v) { api.setItem(p, v); return true; },
      has: function (t, p) { return p in t || map.has(p); },
      deleteProperty: function (t, p) { api.removeItem(p); return true; },
      ownKeys: function () { return Array.from(map.keys()); },
      getOwnPropertyDescriptor: function (t, p) {
        return map.has(p) ? { value: map.get(p), writable: true, enumerable: true, configurable: true } : undefined;
      }
    });
  }
  function define(obj, name, desc) { try { Object.defineProperty(obj, name, desc); } catch (e) { /* keep the browser's own */ } }
  var local = makeStorage(boot.storage, function (key, value) { post('set', { key: key, value: value }); });
  var session = makeStorage(boot.session, function (key, value) { post('session', { key: key, value: value }); });
  define(window, 'localStorage', { value: local, configurable: false });
  define(window, 'sessionStorage', { value: session, configurable: false });
  var jar = new Map();
  define(document, 'cookie', {
    get: function () { return Array.from(jar).map(function (c) { return c[0] + '=' + c[1]; }).join('; '); },
    set: function (v) { var m = /^\s*([^=;]+)=([^;]*)/.exec(String(v)); if (m) jar.set(m[1].trim(), m[2]); }
  });
  ['pushState', 'replaceState'].forEach(function (m) {
    var original = history[m].bind(history);
    history[m] = function (state, title, url) {
      try { original(state, title, url); } catch (e) { try { original(state, title); } catch (e2) { /* not available here */ } }
    };
  });

  // ---------- signed-in user and tenant ----------
  // For the application: window.AUGMIS.user.name, .initials, .role and window.AUGMIS.tenant.name.
  // Without code: <span data-augmis="user.name"></span> is filled in by the platform.
  var viewer = boot.viewer || {};
  var userName = String(viewer.name || 'User');
  var info = Object.freeze({
    user: Object.freeze({
      name: userName,
      initials: userName.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join(''),
      role: String(viewer.role || '')
    }),
    tenant: Object.freeze({ name: String(viewer.tenant || '') })
  });
  define(window, 'AUGMIS', { value: info, enumerable: true });
  var labels = { 'user.name': info.user.name, 'user.initials': info.user.initials, 'user.role': info.user.role, 'tenant.name': info.tenant.name };
  function fillLabel(el) {
    var key = el.getAttribute('data-augmis');
    if (Object.prototype.hasOwnProperty.call(labels, key) && el.textContent !== labels[key]) el.textContent = labels[key];
  }
  new MutationObserver(function (list) {
    list.forEach(function (m) {
      m.addedNodes.forEach(function (n) {
        if (n.nodeType !== 1) return;
        if (n.hasAttribute('data-augmis')) fillLabel(n);
        n.querySelectorAll('[data-augmis]').forEach(fillLabel);
      });
    });
  }).observe(document, { subtree: true, childList: true });
  document.addEventListener('DOMContentLoaded', function () { document.querySelectorAll('[data-augmis]').forEach(fillLabel); });

  // ---------- files and pages of the package ----------
  function packagePath(ref) {
    var r = String(ref == null ? '' : ref).trim();
    if (!r || /^(#|data:|blob:|javascript:|mailto:|tel:)/i.test(r)) return null;
    // The frame inherits the address of the platform page: take that part off again.
    var base = new URL('.', document.baseURI).href;
    if (r.indexOf(base) === 0) r = r.slice(base.length);
    if (/^(\/\/|[a-z][a-z0-9+.-]*:)/i.test(r)) return null;
    r = r.replace(/[?#].*$/, '');
    try { r = decodeURIComponent(r); } catch (e) { /* as written */ }
    var parts = r.charAt(0) === '/' ? [] : String(boot.page || '').split('/').slice(0, -1);
    r.split('/').forEach(function (s) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); });
    return parts.join('/');
  }
  function lookup(names, ref) {
    var p = packagePath(ref);
    if (!p) return null;
    return names.find(function (n) { return n.toLowerCase() === p.toLowerCase(); }) || null;
  }
  var assetNames = Object.keys(assets);
  function assetUrl(ref) { var n = lookup(assetNames, ref); return n ? assets[n] : null; }

  var src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    get: src.get, set: function (v) { src.set.call(this, assetUrl(v) || v); }, configurable: true, enumerable: true
  });
  function fixImage(el) {
    if (el.tagName !== 'IMG' && el.tagName !== 'SOURCE') return;
    var ref = el.getAttribute('src');
    var url = ref && assetUrl(ref);
    if (url) el.setAttribute('src', url);
  }
  if (assetNames.length) {
    new MutationObserver(function (list) {
      list.forEach(function (m) {
        if (m.type === 'attributes') return fixImage(m.target);
        m.addedNodes.forEach(function (n) {
          if (n.nodeType !== 1) return;
          fixImage(n);
          n.querySelectorAll('img[src],source[src]').forEach(fixImage);
        });
        return undefined;
      });
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
  }
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' || input instanceof URL ? String(input) : input && input.url;
    var local2 = assetUrl(url);
    return local2 ? realFetch(local2) : realFetch(input, init);
  };
  var realOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments);
    var found = assetUrl(url);
    if (found) args[1] = found;
    return realOpen.apply(this, args);
  };

  function follow(href) {
    var page = lookup(pages, href);
    if (page) post('page', { page: page, hash: (/#.*$/.exec(href) || [''])[0] });
    else if (/^(https?:|mailto:|tel:)/i.test(href) && href.indexOf(location.origin) !== 0) post('open', { url: href });
    return Boolean(page);
  }
  window.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button) return;
    var href = a.getAttribute('href');
    if (/^javascript:/i.test(href) || a.hasAttribute('download')) return;
    e.preventDefault();
    if (href.charAt(0) === '#') {
      if (location.hash === href) document.getElementById(href.slice(1)) && document.getElementById(href.slice(1)).scrollIntoView();
      else location.hash = href;
    } else if (/^(blob:|data:)/i.test(href)) save(href, '');
    else follow(href);
  });
  // assemble.js sends location.href = "page2.html", location.reload() and similar here.
  function go(url) {
    var u = String(url);
    if (u.charAt(0) === '#') location.hash = u;
    else if (!follow(u) && !/^(https?:|mailto:|tel:)/i.test(u)) post('notice', { text: 'The page ' + u.slice(0, 100) + ' is not part of the application.' });
  }
  define(window, '__augmisLocation', {
    value: Object.freeze({ get href() { return location.href; }, set href(u) { go(u); }, assign: go, replace: go, reload: function () { post('reload', {}); } })
  });
  function save(url, name) {
    var a = document.createElement('a');
    a.href = url; a.download = name || 'file';
    a.style.display = 'none';
    document.documentElement.appendChild(a); a.click(); a.remove();
  }
  window.open = function (url) {
    var u = String(url == null ? '' : url);
    if (/^(blob:|data:)/i.test(u)) save(u, '');
    else if (u && !follow(u)) { if (!/^(https?:|mailto:|tel:)/i.test(u)) post('notice', { text: 'This link is not part of the application.' }); }
    else if (!u) post('notice', { text: 'The application tried to open a new window. New windows are not available here.' });
    return null;
  };

  // ---------- forms that the platform saves ----------
  function capture(form) {
    var index = Number(form.getAttribute('data-augmis-form'));
    if (!form.hasAttribute('data-augmis-form') || forms.indexOf(index) < 0) return false;
    var values = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      var name = el.name || el.id;
      var type = (el.type || '').toLowerCase();
      if (!name || el.disabled || /^(file|password|submit|button|reset|image|fieldset)$/.test(type)) return;
      if (type === 'radio') { if (el.checked) values[name] = el.value; } else if (type === 'checkbox') values[name] = el.checked;
      else if (type === 'select-multiple') values[name] = Array.prototype.map.call(el.selectedOptions, function (o) { return o.value; }).join(', ');
      else if (type !== 'search') values[name] = el.value;
    });
    post('form', { index: index, values: values });
    return true;
  }
  window.addEventListener('submit', function (e) {
    var form = e.target;
    var dialog = (e.submitter && e.submitter.formMethod === 'dialog') || form.method === 'dialog';
    capture(form);
    if (!dialog) e.preventDefault(); // pages are never sent to a server directly
  });
  HTMLFormElement.prototype.submit = function () { capture(this); };
  window.addEventListener('message', function (e) {
    if (e.source !== host || !e.data || e.data.augmis !== 1) return;
    if (e.data.type === 'form-saved') {
      var form = document.querySelector('form[data-augmis-form="' + Number(e.data.index) + '"]');
      if (form) form.reset();
    }
  });

  // ---------- messages for the platform page ----------
  window.addEventListener('hashchange', function () { post('hash', { hash: location.hash }); });
  var last = 0;
  ['pointerdown', 'keydown', 'wheel'].forEach(function (t) {
    window.addEventListener(t, function () {
      var now = Date.now();
      if (now - last > 15000) { last = now; post('activity', {}); }
    }, { capture: true, passive: true });
  });
  var problems = 0;
  function problem(text) { problems += 1; if (problems <= 20) post('problem', { text: String(text).slice(0, 500) }); }
  window.addEventListener('error', function (e) { if (e.message) problem(e.message); });
  window.addEventListener('unhandledrejection', function (e) { problem((e.reason && e.reason.message) || e.reason); });
  document.addEventListener('securitypolicyviolation', function (e) { problem('Blocked: ' + e.effectiveDirective + ' ' + String(e.blockedURI).slice(0, 200)); });
  if (boot.hash) { try { location.hash = boot.hash; } catch (e) { /* start page */ } }
  post('ready', { page: boot.page });
}());
