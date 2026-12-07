// server/services/appbackend/scan.js
// Security scan of an uploaded application. "block" findings stop the build;
// "warn" findings are shown to the administrator. The scan is the first line
// of defence: the published application also runs in an isolated frame that
// has no network access and cannot see the user's sign-in.
const { walk, chain, attrs } = require('./code');

const EXTERNAL = /^\s*(?:https?:|wss?:|ftp:)?\/\//i;
const MINERS = /coinhive|coin-hive|cryptonight|stratum\+tcp|cryptoloot|minero\.cc|webmr\.js|deepminer/i;
const BIDI = /[\u202a-\u202e\u2066-\u2069]/;
const SECRETS = [
  [/AKIA[0-9A-Z]{16}/, 'an AWS access key'],
  [/AIza[0-9A-Za-z_-]{35}/, 'a Google API key'],
  [/\bsk-[A-Za-z0-9_-]{32,}/, 'an AI service key'],
  [/\bgh[pousr]_[A-Za-z0-9]{36}/, 'a GitHub token'],
  [/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/, 'a private key'],
  [/\bxox[abprs]-[A-Za-z0-9-]{20,}/, 'a Slack token'],
];
const EICAR = 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE';
const host = (u) => (/^\s*(?:[a-z]+:)?\/\/([^/?#"'\s]+)/i.exec(u) || [, u])[1];

function scanPackage(pkg, code) {
  const found = new Map();
  const add = (level, id, title, detail, file, line) => {
    const key = `${id}|${file || ''}|${detail}`;
    if (!found.has(key)) found.set(key, { level, code: id, title, detail, file: file || null, line: line || null });
  };
  pkg.findings.forEach((f) => add(f.level, f.code, f.title, f.detail, f.file));

  if (pkg.skipped.length) {
    const names = pkg.skipped.slice(0, 6).map((s) => s.path).join(', ');
    add('info', 'skipped', 'Files left out', `${pkg.skipped.length} file(s) are not part of a web application and are not stored: ${names}${pkg.skipped.length > 6 ? ', …' : ''}`);
  }

  for (const f of pkg.files) {
    const text = f.text ?? f.content.toString('latin1');
    if (text.includes(EICAR)) add('block', 'virus', 'Virus test signature', 'The file contains a known antivirus signature.', f.path);
    if (f.text === undefined) continue;
    if (MINERS.test(text)) add('block', 'miner', 'Cryptocurrency miner', 'The file contains code of a known cryptocurrency miner.', f.path);
    if (['js', 'mjs', 'html', 'htm'].includes(f.ext) && BIDI.test(text)) {
      add('block', 'bidi', 'Hidden text direction characters', 'The code contains invisible characters that can make it read differently from what it does.', f.path);
    }
    for (const [re, what] of SECRETS) {
      if (re.test(text)) add('warn', 'secret', 'Key or password in the code', `The file seems to contain ${what}. Every user of the application could read it.`, f.path);
    }
    if (f.ext === 'svg' && /<script|\son\w+\s*=|javascript:/i.test(text)) {
      add('warn', 'svg', 'Image with code', 'The SVG image contains code. The image is shown, the code does not run.', f.path);
    }
  }

  for (const b of code.broken) {
    add('block', 'syntax', 'Code cannot be checked', `The JavaScript could not be read: ${b.message}.`, b.file, b.line);
  }

  for (const page of code.pages) {
    for (const el of page.els) {
      const a = attrs(el);
      const line = el.sourceCodeLocation?.startLine;
      const ext = (v) => EXTERNAL.test(v || '');
      if (el.tagName === 'script' && ext(a.src)) {
        add('block', 'remote-script', 'Script from another website', `${a.src} is loaded from another website. Download the file, put it in the ZIP and link to the local copy.`, page.path, line);
      }
      if (el.tagName === 'link' && ext(a.href) && /stylesheet/i.test(a.rel || '')) {
        add('warn', 'remote-style', 'Style sheet from another website', `${host(a.href)}: it is not loaded. Put the file in the ZIP if the design needs it.`, page.path, line);
      }
      if (/^(img|video|audio|source)$/.test(el.tagName) && ext(a.src)) {
        add('warn', 'remote-media', 'Image or media from another website', `${host(a.src)}: it is not shown. Put the file in the ZIP.`, page.path, line);
      }
      if (/^(iframe|frame|object|embed|applet)$/.test(el.tagName)) {
        add('warn', 'frame', 'Embedded page', `An embedded ${el.tagName} is not shown in the published application.`, page.path, line);
      }
      if (el.tagName === 'meta' && /refresh/i.test(a['http-equiv'] || '') && /url\s*=/i.test(a.content || '')) {
        add(/url\s*=\s*['"]?\s*(?:[a-z]+:)?\/\//i.test(a.content) ? 'block' : 'warn', 'redirect', 'Automatic redirect', 'The page sends the user to another address.', page.path, line);
      }
      if (el.tagName === 'form' && ext(a.action)) {
        const pw = /type\s*=\s*["']?password/i.test(page.text.slice(el.sourceCodeLocation?.startOffset, el.sourceCodeLocation?.endOffset));
        add(pw ? 'block' : 'warn', pw ? 'phishing' : 'remote-form',
          pw ? 'Password sent to another website' : 'Form sent to another website',
          pw ? `The form sends a password to ${host(a.action)}.` : `The form is addressed to ${host(a.action)}. It is not sent there.`, page.path, line);
      }
      if (el.tagName === 'input' && /^password$/i.test(a.type || '')) {
        add('warn', 'password', 'Sign-in screen', 'The application asks for a password. Users are already signed in here, and passwords typed into the application are not saved by connected forms.', page.path, line);
      }
      if (Object.values(a).some((v) => /^\s*javascript:/i.test(v)) && el.tagName !== 'a') {
        add('block', 'js-url', 'Hidden code in a link', 'An element uses a javascript: address.', page.path, line);
      }
    }
  }

  let remote = false;
  let cookies = null;
  for (const s of code.scripts) {
    const at = (n) => s.line + n.loc.start.line;
    walk(s.ast, (n) => {
      if (n.type === 'CallExpression' || n.type === 'NewExpression') {
        const name = chain(n.callee).replace(/^(window|self|globalThis)\./, '');
        const arg = n.arguments[0];
        const isCode = arg && ((arg.type === 'Literal' && typeof arg.value === 'string') || arg.type === 'TemplateLiteral');
        if (name === 'eval' || name === 'Function') {
          const src = s.code.slice(n.start, Math.min(n.end, n.start + 400));
          if (/atob|unescape|fromCharCode|decodeURIComponent|\\x[0-9a-f]{2}/i.test(src)) {
            add('block', 'hidden-code', 'Hidden code', 'The application unpacks hidden text and runs it as code.', s.file, at(n));
          } else {
            add('warn', 'eval', 'Text run as code', 'The application runs text as code (eval). This is not allowed in the published application, so this part may not work.', s.file, at(n));
          }
        }
        if ((name === 'setTimeout' || name === 'setInterval') && isCode) {
          add('warn', 'eval', 'Text run as code', 'A timer runs text as code. This is not allowed in the published application.', s.file, at(n));
        }
        if (/^(webkit)?RTCPeerConnection$/.test(name)) {
          add('block', 'webrtc', 'Direct connection to other computers', 'The application opens direct connections (WebRTC), which can be used to take data out.', s.file, at(n));
        }
        if (/^(fetch|WebSocket|EventSource|navigator\.sendBeacon|axios(\.\w+)?|\$\.(ajax|get|post|getJSON))$/.test(name) || /\.open$/.test(name)) {
          let urlArg = /\.open$/.test(name) && name !== 'open' ? n.arguments[1] : arg;
          while (urlArg?.type === 'BinaryExpression') urlArg = urlArg.left; // "https://..." + data
          const v = urlArg?.type === 'Literal' ? urlArg.value : urlArg?.type === 'TemplateLiteral' ? urlArg.quasis[0].value.cooked : null;
          if (typeof v === 'string' && EXTERNAL.test(v)) {
            remote = true;
            add('warn', 'network', 'Connection to another website', `The application connects to ${host(v)}. Published applications have no internet access, so this part will not work.`, s.file, at(n));
          }
        }
        if (/^(indexedDB\.open|openDatabase)$/.test(name)) {
          add('warn', 'indexeddb', 'Browser database', 'The application saves in a browser database (IndexedDB). This version connects applications that save with localStorage; data in the browser database is not kept.', s.file, at(n));
        }
        if (/serviceWorker\.register$/.test(name) || /^(Shared)?Worker$/.test(name)) {
          add('warn', 'worker', 'Background script', 'Background scripts do not run in the published application.', s.file, at(n));
        }
      }
      if (n.type === 'MemberExpression') {
        const name = chain(n).replace(/^(window|self|globalThis)\./, '');
        if (/^(parent|top|opener)\.(localStorage|sessionStorage|document|eval|fetch)$/.test(name)) {
          add('block', 'escape', 'Access to the page around the application', `The code tries to use ${name}, which belongs to the platform and not to the application.`, s.file, at(n));
        }
        if (name === 'document.cookie') cookies = cookies || { file: s.file, line: at(n) };
      }
      if (n.type === 'ImportExpression' || n.type === 'ImportDeclaration' || ((n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration') && n.source)) {
        const v = n.source?.value;
        if (typeof v === 'string' && EXTERNAL.test(v)) {
          add('block', 'remote-script', 'Script from another website', `${v} is loaded from another website. Put the file in the ZIP.`, s.file, at(n));
        }
      }
    });
  }
  if (remote && cookies) {
    add('block', 'steal', 'Browser cookies and an outside connection', 'The application reads browser cookies and also connects to another website.', cookies.file, cookies.line);
  }
  const order = { block: 0, warn: 1, info: 2 };
  const findings = [...found.values()].sort((a, b) => order[a.level] - order[b.level]);
  return { passed: !findings.some((f) => f.level === 'block'), findings: findings.slice(0, 200) };
}

module.exports = { scanPackage };
