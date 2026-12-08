// server/services/appbackend/package.js
// Reads an uploaded application: one HTML file, or a ZIP with HTML, CSS, JS,
// images, fonts and data files. Nothing is written to disk or executed.
//
// Package standard: index.html at the top (or inside one folder), with every
// other file next to it or in subfolders, and only relative links between them.
const yauzl = require('yauzl');

const MB = 1024 * 1024;
const LIMITS = {
  upload: 25 * MB,   // the uploaded file itself
  total: 30 * MB,    // all files that are kept, unpacked
  file: 12 * MB,     // one unpacked file
  entries: 1500,     // entries in the ZIP
  ratio: 200,        // unpacked / packed size of one file larger than 1 MB
};

const MIME = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  json: 'application/json', csv: 'text/csv', txt: 'text/plain', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};
const TEXT_TYPES = new Set(['html', 'htm', 'css', 'js', 'mjs', 'json', 'csv', 'txt', 'svg']);

// Programs and launchers: an application made of web pages never needs them.
const DANGEROUS = new Set(['exe', 'dll', 'scr', 'com', 'msi', 'msix', 'jar', 'hta', 'vbs', 'vbe', 'wsf', 'wsh', 'jse',
  'lnk', 'pif', 'cpl', 'reg', 'iso', 'img', 'apk', 'app', 'dmg', 'docm', 'xlsm', 'pptm', 'xll', 'chm', 'url', 'inf', 'so', 'sys']);

const SIGNATURES = {
  png: (b) => b.slice(0, 4).toString('hex') === '89504e47',
  jpg: (b) => b.slice(0, 3).toString('hex') === 'ffd8ff',
  jpeg: (b) => b.slice(0, 3).toString('hex') === 'ffd8ff',
  gif: (b) => b.slice(0, 4).toString('latin1') === 'GIF8',
  webp: (b) => b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP',
  ico: (b) => b.slice(0, 4).toString('hex') === '00000100',
  woff: (b) => b.slice(0, 4).toString('latin1') === 'wOFF',
  woff2: (b) => b.slice(0, 4).toString('latin1') === 'wOF2',
  ttf: (b) => ['00010000', '74727565'].includes(b.slice(0, 4).toString('hex')),
  otf: (b) => b.slice(0, 4).toString('latin1') === 'OTTO',
};

class PackageError extends Error {}

// A project folder: index.html loads source files that a browser cannot run.
const SOURCE_SCRIPT = /<script\b[^>]*\bsrc\s*=\s*["']?[^"'>\s]+\.(jsx|tsx|ts|vue|svelte)\b/i;

// The table definitions in database scripts and server code of a project. Only these statements are kept.
function findDbSchema(files) {
  const found = new Set();
  files.forEach((f) => {
    const ext = extOf(f.path);
    if (!/^(sql|js|mjs|txt)$/.test(ext) || f.content.length > 2 * MB) return;
    (decode(f.content).match(/CREATE\s+TABLE\s[^;]{5,8000}/gi) || []).forEach((m) => { if (m.includes('(')) found.add(m.replace(/\s+/g, ' ').trim()); });
  });
  return [...found].join(';\n').slice(0, 40000);
}

const extOf = (p) => (/\.([a-z0-9]+)$/i.exec(p) || [, ''])[1].toLowerCase();

function isProgram(buf) {
  if (buf.length > 64 && buf.slice(0, 2).toString('latin1') === 'MZ') {
    const pe = buf.readUInt32LE(60);
    if (pe + 4 <= buf.length && buf.slice(pe, pe + 2).toString('latin1') === 'PE') return true;
  }
  const head = buf.slice(0, 4).toString('hex');
  return head === '7f454c46' || head === 'cafebabe' || head === 'cffaedfe' || head === 'feedfacf';
}

// Returns a clean relative path, or throws for anything that tries to leave the package.
function cleanPath(raw) {
  const p = String(raw).replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (!p || p.length > 300 || /[\u0000-\u001f]/.test(p) || /^\//.test(p) || /^[a-z]:/i.test(p) || p.split('/').includes('..')) {
    throw new PackageError(`The ZIP contains an unsafe file path: ${JSON.stringify(String(raw).slice(0, 120))}`);
  }
  return p;
}

const isJunk = (p) => /(^|\/)(__MACOSX|\.git|\.svn|node_modules|\.vscode|\.idea)(\/|$)/.test(p)
  || /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*)$/i.test(p);

function unzip(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true, decodeStrings: true }, (err, zip) => {
      if (err) return reject(new PackageError('This file is not a valid ZIP file.'));
      const out = [];
      const skipped = [];
      let total = 0;
      let count = 0;
      let done = false;
      const fail = (e) => {
        if (done) return;
        done = true;
        zip.close();
        reject(e instanceof PackageError ? e : new PackageError(`The ZIP could not be read: ${e.message}`));
      };
      zip.on('error', fail);
      zip.on('end', () => { if (!done) { done = true; resolve({ files: out, skipped }); } });
      zip.on('entry', (entry) => {
        try {
          count += 1;
          if (count > LIMITS.entries) throw new PackageError(`The ZIP has more than ${LIMITS.entries} files.`);
          if (/\/$/.test(entry.fileName)) return zip.readEntry();
          const path = cleanPath(entry.fileName);
          if (isJunk(path)) return zip.readEntry();
          if (entry.generalPurposeBitFlag & 1) throw new PackageError('The ZIP is protected with a password. Upload it without one, so that it can be checked.');
          if (((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000) throw new PackageError(`The ZIP contains a link instead of a file: ${path}`);
          const ext = extOf(path);
          // Files that are not part of a web application are not unpacked,
          // except for the first bytes needed to recognise a hidden program.
          const keep = Boolean(MIME[ext]) || (ext === 'sql' && entry.uncompressedSize < 2 * MB); // sql: see findDbSchema()
          if (!keep && !DANGEROUS.has(ext)) skipped.push({ path, size: entry.uncompressedSize });
          if (keep) {
            if (entry.uncompressedSize > LIMITS.file) throw new PackageError(`${path} is larger than ${LIMITS.file / MB} MB.`);
            if (entry.uncompressedSize > MB && entry.uncompressedSize / Math.max(1, entry.compressedSize) > LIMITS.ratio) {
              throw new PackageError(`${path} is packed in a way that is typical for a ZIP bomb.`);
            }
            total += entry.uncompressedSize;
            if (total > LIMITS.total) throw new PackageError(`The unpacked application is larger than ${LIMITS.total / MB} MB.`);
          }
          zip.openReadStream(entry, (e2, stream) => {
            if (e2) return fail(e2);
            const chunks = [];
            let size = 0;
            let next = false;
            const finish = () => {
              if (next || done) return;
              next = true;
              out.push({ path, content: Buffer.concat(chunks), kept: keep });
              zip.readEntry();
            };
            stream.on('error', (e3) => { if (!next) fail(e3); });
            stream.on('data', (c) => {
              if (next) return;
              size += c.length;
              if (keep && size > LIMITS.file) return fail(new PackageError(`${path} is larger than ${LIMITS.file / MB} MB.`));
              chunks.push(c);
              if (!keep && size >= 4096) { finish(); stream.destroy(); }
            });
            stream.on('end', finish);
          });
        } catch (e) { fail(e); }
        return undefined;
      });
      zip.readEntry();
      return undefined;
    });
  });
}

/**
 * @returns {{ entry: string, files: {path, ext, mime, content: Buffer, text?: string}[],
 *             skipped: {path, size}[], findings: object[], dbSchema: string, sourceOnly: boolean }}
 */
async function readPackage(buffer, originalName = '') {
  if (!buffer || !buffer.length) throw new PackageError('The file is empty.');
  if (buffer.length > LIMITS.upload) throw new PackageError(`The file is larger than ${LIMITS.upload / MB} MB.`);
  const findings = [];
  const block = (file, title, detail) => findings.push({ level: 'block', code: 'file', title, detail, file });

  let raw;
  let skipped = [];
  const ext0 = extOf(originalName);
  if (buffer.slice(0, 4).toString('hex') === '504b0304') {
    if (ext0 && ext0 !== 'zip') throw new PackageError('Upload an HTML file (.html) or a ZIP file (.zip).');
    ({ files: raw, skipped } = await unzip(buffer));
  } else if (ext0 === 'html' || ext0 === 'htm') {
    raw = [{ path: 'index.html', content: buffer, kept: true }];
  } else {
    throw new PackageError('Upload an HTML file (.html) or a ZIP file (.zip).');
  }

  for (const f of raw) {
    const ext = extOf(f.path);
    if (DANGEROUS.has(ext) || isProgram(f.content)) {
      block(f.path, 'Program file', 'The package contains a program. Remove it and upload the application again.');
      f.kept = false;
    } else if (f.kept && SIGNATURES[ext] && f.content.length && !SIGNATURES[ext](f.content)) {
      block(f.path, 'File is not what its name says', `The content does not match the file type ".${ext}".`);
    } else if (f.kept && TEXT_TYPES.has(ext) && f.content.includes(0) && !/^(fffe|feff)/.test(f.content.slice(0, 2).toString('hex'))) {
      block(f.path, 'File is not what its name says', 'A text file contains binary data.');
    }
  }

  const dbSchema = findDbSchema(raw.filter((f) => f.kept));
  raw.filter((f) => f.kept && extOf(f.path) === 'sql').forEach((f) => { f.kept = false; skipped.push({ path: f.path, size: f.content.length }); });
  let files = raw.filter((f) => f.kept);
  const pages = files.filter((f) => /\.html?$/i.test(f.path)).map((f) => f.path);
  if (!pages.length && !findings.length) throw new PackageError('No HTML page was found. The package needs an index.html file.');
  const depth = (p) => p.split('/').length;
  const byDepth = (a, b) => depth(a) - depth(b) || a.length - b.length;
  let entry = pages.filter((p) => /(^|\/)index\.html?$/i.test(p)).sort(byDepth)[0];
  if (!entry && pages.length) {
    const top = [...pages].sort(byDepth).filter((p, _i, all) => depth(p) === depth(all[0]));
    if (top.length > 1) throw new PackageError('The package has several pages and no index.html. Name the first page index.html.');
    [entry] = top;
  }
  // The finished version of a project is in its folder dist or build.
  const isSource = (p) => SOURCE_SCRIPT.test(decode(files.find((f) => f.path === p).content));
  let sourceOnly = false;
  if (entry && isSource(entry)) {
    const at = entry.slice(0, entry.lastIndexOf('/') + 1);
    const done = ['dist', 'build', 'out'].map((d) => `${at}${d}/index.html`).find((p) => pages.includes(p) && !isSource(p));
    if (done) entry = done;
    else sourceOnly = true;
  }
  const root = entry && entry.includes('/') ? entry.slice(0, entry.lastIndexOf('/') + 1) : '';
  files = files.filter((f) => {
    if (f.path.startsWith(root)) return true;
    skipped.push({ path: f.path, size: f.content.length });
    return false;
  });

  const seen = new Set();
  files = files.map((f) => {
    const path = f.path.slice(root.length);
    if (seen.has(path.toLowerCase())) throw new PackageError(`The ZIP contains ${path} more than once.`);
    seen.add(path.toLowerCase());
    const ext = extOf(path);
    const file = { path, ext, mime: MIME[ext], content: f.content };
    if (TEXT_TYPES.has(ext)) file.text = decode(f.content);
    return file;
  });
  return { entry: entry ? entry.slice(root.length) : '', files, skipped, findings, dbSchema, sourceOnly };
}

function decode(buf) {
  const head = buf.slice(0, 2).toString('hex');
  if (head === 'fffe') return buf.slice(2).toString('utf16le');
  if (head === 'feff') return Buffer.from(buf.slice(2, buf.length - (buf.length % 2))).swap16().toString('utf16le');
  return buf.toString('utf8').replace(/^\ufeff/, '');
}

// "../img/a.png?v=2" seen in "css/app.css" -> "img/a.png"; null for outside links.
function resolvePath(from, ref) {
  const r = String(ref || '').trim();
  if (!r || /^(#|\/\/|[a-z][a-z0-9+.-]*:)/i.test(r)) return null;
  let clean = r.replace(/[?#].*$/, '').replace(/\\/g, '/');
  try { clean = decodeURIComponent(clean); } catch { /* keep as written */ }
  if (!clean) return null;
  const parts = clean.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const seg of clean.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

module.exports = { readPackage, resolvePath, decode, PackageError, LIMITS, MIME, TEXT_TYPES, extOf };
