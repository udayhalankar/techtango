// Email-as-PDF helper route, mounted at /api/email_pdf (behind verifyToken).
// Safeguards: the HTML is rendered with JavaScript off and no network or file
// access, PDF options are allow-listed, and recipients and sends are capped.

const express = require('express');
const nodemailer = require('nodemailer');
const puppeteer = require('puppeteer');
const rateLimit = require('express-rate-limit');

const MAX_RECIPIENTS = 10;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const PDF_OPTION_KEYS = ['format', 'landscape', 'margin', 'scale', 'printBackground', 'pageRanges'];

function safePdfOptions(opts = {}) {
  const out = {};
  for (const k of PDF_OPTION_KEYS) if (opts[k] !== undefined) out[k] = opts[k];
  return out;
}

const asList = (v) => [].concat(v || []).map((r) => String(r || '').trim()).filter(Boolean);
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

// Basic transporter using env; prefers SMTP_* then EMAIL_* fallbacks
const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
const smtpPort = Number(process.env.SMTP_PORT) || 587;
const smtpSecure = (process.env.SMTP_SECURE || '').toString().toLowerCase() === 'true';
const smtpUser = process.env.SMTP_USER || process.env.EMAIL_USER || '';
const smtpPass = process.env.SMTP_PASS || process.env.EMAIL_PASS || process.env.GMAIL_APP_PASSWORD || '';

const transporter = nodemailer.createTransport({
  host: smtpHost,
  port: smtpPort,
  secure: smtpSecure,
  auth: smtpUser ? { user: smtpUser, pass: smtpPass } : undefined,
});

async function renderPdfFromHtml(html = '', pdfOptions = {}) {
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    // Block every request the HTML makes (http, file, etc.); inline data: URIs still render.
    await page.setRequestInterception(true);
    page.on('request', (r) => (r.url().startsWith('data:') ? r.continue() : r.abort()));
    await page.setContent(html, { waitUntil: 'load', timeout: 20000 });
    const pdf = await page.pdf({
      printBackground: true,
      format: 'A4',
      margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' },
      ...safePdfOptions(pdfOptions),
    });
    await browser.close();
    return pdf;
  } catch (err) {
    await browser.close();
    throw err;
  }
}

module.exports = function emailPdfRouter() {
  const router = express.Router();

  // At most 20 sends per user per hour.
  router.use(rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 20,
    keyGenerator: (req) => String(req.user?.id ?? req.ip),
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
  }));

  // POST /api/email_pdf/send
  // body: { html, subject, text, to, cc, bcc, filename, pdfOptions }
  router.post('/send', async (req, res) => {
    try {
      const {
        html = '',
        subject = 'Document',
        text = '',
        to = [],
        cc = [],
        bcc = [],
        filename = 'document.pdf',
        pdfOptions = {},
      } = req.body || {};

      const recips = [...asList(to), ...asList(cc), ...asList(bcc)];

      if (!html || !recips.length) {
        return res.status(400).json({ error: 'Missing html or recipients' });
      }
      if (recips.length > MAX_RECIPIENTS) {
        return res.status(400).json({ error: `At most ${MAX_RECIPIENTS} recipients per email` });
      }
      const bad = recips.find((r) => !EMAIL_RE.test(r));
      if (bad) return res.status(400).json({ error: `Invalid email address: ${bad}` });
      if (Buffer.byteLength(String(html)) > MAX_HTML_BYTES) {
        return res.status(413).json({ error: 'HTML is too large (max 2 MB)' });
      }

      const pdf = await renderPdfFromHtml(html, pdfOptions);

      const info = await transporter.sendMail({
        from: smtpUser || undefined,
        to: asList(to),
        cc: asList(cc),
        bcc: asList(bcc),
        subject: String(subject).slice(0, 250),
        text: text || undefined,
        html,
        attachments: [
          {
            filename: String(filename).replace(/[^\w.\- ]/g, '_').slice(0, 120) || 'document.pdf',
            content: pdf,
            contentType: 'application/pdf',
          },
        ],
      });

      return res.json({ sent: true, messageId: info.messageId });
    } catch (e) {
      console.error('[email_pdf/send]', e);
      return res.status(500).json({ error: 'Failed to send email' });
    }
  });

  return router;
};
