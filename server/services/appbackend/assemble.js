// server/services/appbackend/assemble.js
// Turns a package into self-contained pages: styles, scripts, images and fonts
// are placed inside each page, so the isolated frame needs no network at all.
const fs = require('fs');
const path = require('path');
const { resolvePath } = require('./package');
const { loadCode, parseScript, walk, chain, attrs, textOf, JS_TYPES } = require('./code');

const FRAME_RUNTIME = fs.readFileSync(path.join(__dirname, 'frameRuntime.js'), 'utf8');
const RECORDS_RUNTIME = fs.readFileSync(path.join(__dirname, 'recordsRuntime.js'), 'utf8');
const BOOT_MARK = '<!--AUGMIS-BOOT-->';
const MODULE = 'augmis-app/';

// No network, no plugins, no nested pages, no eval. "unsafe-inline" is needed because
// the page is self-contained; the frame has its own opaque origin.
const CSP = "default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline' data:; img-src data: blob:; "
  + "font-src data:; media-src data: blob:; connect-src data: blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

const dataUrl = (mime, buf) => `data:${mime};base64,${Buffer.from(buf).toString('base64')}`;
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

/**
 * records: for a design with connected screens, the tables and, only to try it, their sample records
 * (see recordsRuntime.js and recordsOf)
 */
function assemble(pkg, records = null) {
  const code = loadCode(pkg);
  const files = new Map(pkg.files.map((f) => [f.path, f]));
  const lower = new Map(pkg.files.map((f) => [f.path.toLowerCase(), f]));
  // Windows does not distinguish "Logo.png" and "logo.png", so neither do we.
  const find = (from, ref) => {
    const p = resolvePath(from, ref);
    return p ? files.get(p) || lower.get(p.toLowerCase()) : undefined;
  };
  const asUrl = (f) => dataUrl(f.mime, f.content);

  const css = (file, text, depth = 0) => {
    let out = text;
    if (depth < 6) {
      out = out.replace(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/gi, (all, ref, media) => {
        const f = find(file, ref);
        if (!f || f.mime !== 'text/css') return '';
        const inner = css(f.path, f.text, depth + 1);
        return media.trim() ? `@media ${media.trim()} {${inner}}` : inner;
      });
    }
    return out.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*))\s*\)/gi, (all, a, b, c) => {
      const f = find(file, a ?? b ?? c);
      return f ? `url("${asUrl(f)}")` : all;
    });
  };

  // Small changes to the code:
  // - import './x.js' -> import 'augmis-app/js/x.js', which the import map points to the code
  // - location.href = 'two.html', location.assign(), .replace(), .reload() -> frameRuntime.js
  //   (an isolated frame cannot open another page of the package by itself)
  const adapt = (file, text, module) => {
    let ast;
    try { ({ ast } = parseScript(text, module)); } catch { return text; }
    const edits = [];
    let shadowed = false;
    walk(ast, (n) => {
      const src = /^(Import(Declaration|Expression)|Export(Named|All)Declaration)$/.test(n.type) ? n.source : null;
      if (src?.type === 'Literal' && typeof src.value === 'string' && /^\.{0,2}\//.test(src.value)) {
        const f = find(file, src.value);
        if (f) edits.push([src.start, src.end, JSON.stringify(MODULE + f.path)]);
      }
      if (n.type === 'VariableDeclarator' && n.id.name === 'location') shadowed = true;
      const target = n.type === 'AssignmentExpression' && n.operator === '=' ? n.left : n.type === 'CallExpression' ? n.callee : null;
      const m = target && /^(?:(?:window|self|globalThis|document)\.)?location(?:\.(href|assign|replace|reload))?$/.exec(chain(target));
      if (m && (n.type === 'CallExpression' ? m[1] && m[1] !== 'href' : !m[1] || m[1] === 'href')) edits.push([target.start, target.end, `__augmisLocation.${m[1] || 'href'}`, true]);
    });
    return edits.filter((e) => !(shadowed && e[3])).sort((a, b) => b[0] - a[0]).reduce((t, [s, e, v]) => t.slice(0, s) + v + t.slice(e), text);
  };
  const imports = {};
  code.scripts.filter((s) => s.module && files.get(s.file)?.mime === 'text/javascript').forEach((s) => {
    imports[MODULE + s.file] = dataUrl('text/javascript', adapt(s.file, files.get(s.file).text, true));
  });

  // Files that the code asks for by name while it runs (images, JSON, CSV).
  const allCode = code.scripts.map((s) => s.code).join('\n');
  const assets = {};
  pkg.files.forEach((f) => {
    if (['text/html', 'text/css', 'text/javascript'].includes(f.mime)) return;
    if (['json', 'csv', 'txt'].includes(f.ext) || allCode.includes(f.path.split('/').pop())) assets[f.path] = asUrl(f);
  });

  const pages = {};
  for (const page of code.pages) {
    const edits = [];
    const replace = (el, html) => edits.push([el.sourceCodeLocation.startOffset, el.sourceCodeLocation.endOffset, html]);
    const setAttr = (el, name, value) => {
      const loc = el.sourceCodeLocation?.attrs?.[name];
      if (loc) edits.push([loc.startOffset, loc.endOffset, `${name}="${esc(value)}"`]);
    };
    let headAt = null;
    let formNo = 0;
    for (const el of page.els) {
      const a = attrs(el);
      const loc = el.sourceCodeLocation;
      if (el.tagName === 'head' && loc?.startTag) headAt = loc.startTag.endOffset;
      if (el.tagName === 'form') {
        // The same numbering as in analyse.js
        if (loc?.startTag) edits.push([loc.startTag.startOffset + 5, loc.startTag.startOffset + 5, ` data-augmis-form="${formNo}"`]);
        formNo += 1;
      }
      if (!loc) continue;
      if (el.tagName === 'script' && JS_TYPES.test(a.type || '')) {
        const module = /^module$/i.test(a.type || '');
        const keep = el.attrs.filter((x) => !/^(src|integrity|crossorigin|nonce|charset)$/.test(x.name)).map((x) => ` ${x.name}="${esc(x.value)}"`).join('');
        if (a.src) {
          const f = find(page.path, a.src);
          const src = f && (module ? imports[MODULE + f.path] : dataUrl('text/javascript;charset=utf-8', adapt(f.path, f.text ?? '', false)));
          replace(el, src ? `<script${keep} src="${src}"></script>` : '');
        } else if (loc.endTag) {
          const text = textOf(el);
          const next = adapt(page.path, text, module);
          if (next !== text) edits.push([loc.startTag.endOffset, loc.endTag.startOffset, next]);
        }
      } else if (el.tagName === 'link') {
        const f = find(page.path, a.href);
        if (/stylesheet/i.test(a.rel || '') && f) replace(el, `<style${a.media ? ` media="${esc(a.media)}"` : ''}>${css(f.path, f.text || '').replace(/<\/style/gi, '<\\/style')}</style>`);
        else if (/icon/i.test(a.rel || '') && f) setAttr(el, 'href', asUrl(f));
        else replace(el, '');
      } else if (el.tagName === 'style' && loc.endTag) {
        edits.push([loc.startTag.endOffset, loc.endTag.startOffset, css(page.path, page.text.slice(loc.startTag.endOffset, loc.endTag.startOffset))]);
      } else if (el.tagName === 'base' || (el.tagName === 'meta' && /refresh|content-security-policy/i.test(a['http-equiv'] || ''))) {
        replace(el, '');
      } else if (/^(img|source|video|audio|input|image|use)$/.test(el.tagName)) {
        ['src', 'poster', 'href', 'xlink:href'].forEach((n) => {
          const f = a[n] && find(page.path, a[n]);
          if (f) setAttr(el, n, asUrl(f));
        });
        if (a.srcset) setAttr(el, 'srcset', a.srcset.split(/,\s+/).map((p) => { const [u, ...d] = p.trim().split(/\s+/); const f = find(page.path, u); return [f ? asUrl(f) : u, ...d].join(' '); }).join(', '));
      }
      el.attrs.filter((x) => /^on[a-z]+$/.test(x.name) && /location/.test(x.value)).forEach((x) => {
        const open = '(function(event){';
        const next = adapt(page.path, `${open}${x.value}\n})`, false);
        setAttr(el, x.name, next.slice(open.length, -3));
      });
      if (a.style && /url\(/i.test(a.style) && el.tagName !== 'script') setAttr(el, 'style', css(page.path, a.style));
    }
    // Our part comes first in the page, before any code of the application.
    const head = `<meta http-equiv="Content-Security-Policy" content="${CSP}">${BOOT_MARK}<script>${FRAME_RUNTIME}</script>`
      + (records ? `<script>window.__AUGMIS_TABLES__=${json(records)}</script><script>${RECORDS_RUNTIME}</script>` : '')
      + (Object.keys(imports).length ? `<script type="importmap">${json({ imports })}</script>` : '');
    const doctype = /^\s*(<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(page.text);
    const at = headAt ?? (doctype ? doctype[0].length : 0);
    edits.push([at, at, head]); // stays last of the edits at this place, so it ends up first in the page
    pages[page.path] = edits.sort((x, y) => y[0] - x[0]).reduce((t, [s, e, v]) => t.slice(0, s) + v + t.slice(e), page.text);
  }
  return { entry: pkg.entry, pages, assets, csp: CSP };
}

/** side: the draft or the running version of an application */
const recordsOf = (side, withSamples) => (side.connected ? side.design.tables
  .filter((t) => t.include && t.source.type === 'storage' && t.source.key === `records.${t.name}`)
  .map((t) => ({ name: t.name, label: t.label, key: t.source.key, fields: t.fields, samples: withSamples ? side.samples?.[t.name] || [] : [] })) : null);

module.exports = { assemble, recordsOf, BOOT_MARK, CSP };
