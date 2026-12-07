// server/services/appbackend/code.js
// Reads HTML and JavaScript as text (parse5, acorn). Uploaded code is never run on the server.
const acorn = require('acorn');
const parse5 = require('parse5');
const { resolvePath } = require('./package');

const JS_TYPES = /^(|text\/javascript|application\/javascript|text\/ecmascript|application\/x-javascript|module)$/i;

const attrs = (el) => Object.fromEntries((el.attrs || []).map((a) => [a.name, a.value]));

// Every element of a parsed document, templates included.
function elements(root) {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    if (n.tagName) out.push(n);
    const kids = [...(n.childNodes || [])];
    if (n.content) kids.push(n.content);
    for (let i = kids.length - 1; i >= 0; i -= 1) stack.push(kids[i]);
  }
  return out;
}

const textOf = (n) => (n.nodeName === '#text' ? n.value : (n.childNodes || []).map(textOf).join(''));

function parseScript(code, module) {
  const opts = { ecmaVersion: 'latest', locations: true, allowHashBang: true };
  if (!module) {
    try { return { ast: acorn.parse(code, { ...opts, sourceType: 'script' }), module: false }; } catch (e) {
      if (!/import|export/.test(code)) throw e;
    }
  }
  return { ast: acorn.parse(code, { ...opts, sourceType: 'module' }), module: true };
}

// Visits every node without recursion (minified files are deeply nested). visit(node, parents)
function walk(ast, visit) {
  const stack = [{ node: ast, parent: null }];
  while (stack.length) {
    const item = stack.pop();
    visit(item.node, item);
    const kids = [];
    for (const key of Object.keys(item.node)) {
      if (key === 'loc' || key === 'type') continue;
      const v = item.node[key];
      if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === 'string' && kids.push(c));
      else if (v && typeof v.type === 'string') kids.push(v);
    }
    for (let i = kids.length - 1; i >= 0; i -= 1) stack.push({ node: kids[i], parent: item });
  }
}

// name of "localStorage.setItem" -> "localStorage.setItem"; "" when it is not a plain chain
function chain(node) {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'ThisExpression') return 'this';
  if (node.type === 'ChainExpression') return chain(node.expression);
  if (node.type === 'MemberExpression') {
    const prop = !node.computed ? node.property.name : node.property.type === 'Literal' ? String(node.property.value) : '';
    const obj = chain(node.object);
    return obj && prop ? `${obj}.${prop}` : '';
  }
  return '';
}

/** Parses all pages and scripts of a package. Scripts that cannot be read are listed in `broken`. */
function loadCode(pkg) {
  const pages = [];
  const scripts = [];
  const broken = [];
  const modules = new Set();
  const add = (file, code, module, line = 0) => {
    if (!code.trim()) return;
    try {
      const parsed = parseScript(code, module);
      scripts.push({ file, code, line, ...parsed });
    } catch (e) {
      broken.push({ file, line: line + (e.loc ? e.loc.line : 0), message: String(e.message).replace(/ \(\d+:\d+\)$/, '') });
    }
  };
  for (const f of pkg.files) {
    if (f.mime !== 'text/html') continue;
    const doc = parse5.parse(f.text, { sourceCodeLocationInfo: true });
    const els = elements(doc);
    pages.push({ path: f.path, text: f.text, doc, els });
    for (const el of els) {
      const a = attrs(el);
      if (el.tagName === 'script' && JS_TYPES.test(a.type || '')) {
        if (a.src) {
          if (/^module$/i.test(a.type || '')) modules.add(resolvePath(f.path, a.src));
        } else {
          add(f.path, textOf(el), /^module$/i.test(a.type || ''), (el.sourceCodeLocation?.startTag?.endLine || 1) - 1);
        }
      }
      for (const { name, value } of el.attrs) {
        if (/^on[a-z]+$/.test(name)) add(f.path, `(function(event){${value}\n})`, false, (el.sourceCodeLocation?.startLine || 1) - 1);
      }
    }
  }
  for (const f of pkg.files) {
    if (f.mime === 'text/javascript') add(f.path, f.text, f.ext === 'mjs' || modules.has(f.path));
  }
  return { pages, scripts, broken };
}

module.exports = { loadCode, walk, chain, attrs, elements, textOf, parseScript, JS_TYPES };
