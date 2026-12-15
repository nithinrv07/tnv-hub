// Minimal SMTP sender using only Node's built-in net/tls, so the server keeps
// working without npm packages. Enough for Gmail (smtp.gmail.com with an app
// password), Zoho Mail, Outlook and most providers:
//   - port 465: TLS from the start
//   - port 587 (or any other): plain connection upgraded with STARTTLS
//   - AUTH PLAIN, one recipient, text + HTML (multipart/alternative)
// The password is never sent over an unencrypted connection, unless
// SMTP_ALLOW_PLAIN=true (only for a local test server).

const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');

let cachedLogoBuf = null;
function loadTnvLogoBuffer() {
  if (cachedLogoBuf) return cachedLogoBuf;
  const candidates = [
    path.join(__dirname, '..', 'assets', 'tnv-logo.png'),
    path.join(__dirname, '..', '..', 'client', 'public', 'tnv-logo.png')
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        cachedLogoBuf = fs.readFileSync(p);
        return cachedLogoBuf;
      }
    } catch (_e) {}
  }
  return null;
}

const TIMEOUT_MS = 20000;

function smtpSettings(env = process.env) {
  const port = Number(env.SMTP_PORT) || 465;
  const secure = env.SMTP_SECURE ? String(env.SMTP_SECURE).toLowerCase() === 'true' : port === 465;
  return {
    host: env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure,
    user: env.SMTP_USER || '',
    // Gmail shows app passwords in groups of 4 ("abcd efgh ..."); spaces are not part of it
    pass: String(env.SMTP_PASS || '').replace(/\s+/g, ''),
    allowPlain: String(env.SMTP_ALLOW_PLAIN || '').toLowerCase() === 'true',
    rejectUnauthorized: String(env.SMTP_TLS_REJECT_UNAUTHORIZED || '').toLowerCase() !== 'false'
  };
}

// Reads SMTP replies ("250-..." continuation lines, then "250 ...") one at a time
function replyReader(getSocket) {
  let buffer = '';
  let lines = [];
  const waiting = [];
  let failure = null;

  const settle = () => {
    while (waiting.length) {
      if (failure) {
        waiting.shift().reject(failure);
        continue;
      }
      const end = lines.findIndex(l => /^\d{3}(?: |$)/.test(l));
      if (end === -1) return;
      const reply = lines.slice(0, end + 1);
      lines = lines.slice(end + 1);
      waiting.shift().resolve({ code: Number(reply[end].slice(0, 3)), text: reply.map(l => l.slice(4)).join('\n') });
    }
  };

  const onData = chunk => {
    buffer += chunk.toString('utf8');
    const parts = buffer.split('\r\n');
    buffer = parts.pop();
    lines.push(...parts);
    settle();
  };
  const onError = err => {
    failure = err;
    settle();
  };

  return {
    attach() {
      const s = getSocket();
      s.on('data', onData);
      s.on('error', onError);
      s.on('close', () => onError(failure || new Error('The mail server closed the connection.')));
    },
    detach() {
      const s = getSocket();
      s.removeListener('data', onData);
      s.removeListener('error', onError);
      s.removeAllListeners('close');
    },
    next() {
      return new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
        settle();
      });
    }
  };
}

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const wrap76 = s => s.replace(/.{1,76}/g, '$&\r\n').trimEnd();
// RFC 2047 encoded header word for non-ASCII names and subjects
const encodeWord = s => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const address = (name, email) => (name ? `"${encodeWord(String(name).replace(/["\\\r\n]/g, ''))}" <${email}>` : `<${email}>`);

function buildMessage({ fromName, fromAddress, to, toName, replyTo, subject, text, html, inlineImages = [], attachments: fileAttachments = [] }) {
  const domain = fromAddress.split('@')[1] || 'localhost';
  const altBoundary = `tnv_alt_${crypto.randomUUID()}`;
  const textBody = text || String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  let finalHtml = String(html || textBody);

  // Collect inline images (QR passes + automatic TNV header logo embedding)
  const inlineList = Array.isArray(inlineImages)
    ? inlineImages.filter(img => img && img.cid && img.buffer && Buffer.isBuffer(img.buffer))
    : [];

  // Collect regular file attachments (base64 strings or Buffers)
  const fileList = Array.isArray(fileAttachments)
    ? fileAttachments.filter(a => a && a.filename && (a.content || Buffer.isBuffer(a.buffer)))
    : [];

  // Auto-inline TNV logo for Gmail/SMTP reliability whenever the HTML references /tnv-logo.png
  const logoMatch = finalHtml.match(/https?:\/\/[^"'\s]+\/tnv-logo\.png/gi);
  if (logoMatch && logoMatch.length > 0) {
    const logoBuf = loadTnvLogoBuffer();
    if (logoBuf) {
      const logoCid = 'tnv-brand-logo@tnv';
      logoMatch.forEach(urlStr => {
        finalHtml = finalHtml.split(urlStr).join(`cid:${logoCid}`);
      });
      if (!inlineList.some(a => a.cid === logoCid)) {
        inlineList.push({
          cid: logoCid,
          filename: 'tnv-logo.png',
          contentType: 'image/png',
          buffer: logoBuf
        });
      }
    }
  }

  // Replace QR HTTPS URLs inside HTML with cid:<id> when inline PNG buffers are attached
  inlineList.forEach(att => {
    if (att.placeholder) {
      const escapedPlaceholder = att.placeholder.replace(/&/g, '&amp;');
      finalHtml = finalHtml.split(escapedPlaceholder).join(`cid:${att.cid}`);
      finalHtml = finalHtml.split(att.placeholder).join(`cid:${att.cid}`);
    }
  });

  const part = (boundary, type, body) => [
    `--${boundary}`,
    `Content-Type: ${type}; charset=UTF-8`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(b64(body || ''))
  ].join('\r\n');

  const commonHeaders = [
    `From: ${address(fromName, fromAddress)}`,
    `To: ${address(toName, to)}`,
    ...(replyTo ? [`Reply-To: <${replyTo}>`] : []),
    `Subject: ${encodeWord(String(subject || '').replace(/[\r\n]+/g, ' '))}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0'
  ];

  let bodyContentType;
  let bodyLines;

  if (inlineList.length === 0) {
    bodyContentType = `Content-Type: multipart/alternative; boundary="${altBoundary}"`;
    bodyLines = [
      part(altBoundary, 'text/plain', textBody),
      part(altBoundary, 'text/html', finalHtml),
      `--${altBoundary}--`
    ];
  } else {
    const relBoundary = `tnv_rel_${crypto.randomUUID()}`;
    const inlineParts = inlineList.map(att => [
      `--${relBoundary}`,
      `Content-Type: ${att.contentType || 'image/png'}; name="${att.filename || 'image.png'}"`,
      'Content-Transfer-Encoding: base64',
      `Content-ID: <${att.cid}>`,
      `Content-Disposition: inline; filename="${att.filename || 'image.png'}"`,
      '',
      wrap76(att.buffer.toString('base64'))
    ].join('\r\n'));

    bodyContentType = `Content-Type: multipart/related; boundary="${relBoundary}"; type="multipart/alternative"`;
    bodyLines = [
      `--${relBoundary}`,
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      '',
      part(altBoundary, 'text/plain', textBody),
      part(altBoundary, 'text/html', finalHtml),
      `--${altBoundary}--`,
      ...inlineParts,
      `--${relBoundary}--`
    ];
  }

  if (fileList.length === 0) {
    return [
      ...commonHeaders,
      bodyContentType,
      '',
      ...bodyLines,
      ''
    ].join('\r\n');
  }

  const mixBoundary = `tnv_mix_${crypto.randomUUID()}`;
  const attachmentParts = fileList.map(att => {
    const safeName = String(att.filename || 'attachment').replace(/["\\\r\n]/g, '_');
    const safeMime = String(att.contentType || 'application/octet-stream').replace(/[\r\n;]/g, '');
    const rawB64 = Buffer.isBuffer(att.buffer)
      ? att.buffer.toString('base64')
      : String(att.content || '').replace(/\s+/g, '');
    return [
      `--${mixBoundary}`,
      `Content-Type: ${safeMime}; name="${safeName}"`,
      `Content-Disposition: attachment; filename="${safeName}"`,
      'Content-Transfer-Encoding: base64',
      '',
      wrap76(rawB64)
    ].join('\r\n');
  });

  return [
    ...commonHeaders,
    `Content-Type: multipart/mixed; boundary="${mixBoundary}"`,
    '',
    `--${mixBoundary}`,
    bodyContentType,
    '',
    ...bodyLines,
    ...attachmentParts,
    `--${mixBoundary}--`,
    ''
  ].join('\r\n');
}

/**
 * Send one email. Resolves { ok: true, id } or { ok: false, error }; never throws.
 * msg: { to, toName?, subject, html?, text? }  from: { fromName, fromAddress, replyTo? }
 */
async function sendSmtp(msg, from, env = process.env) {
  const cfg = smtpSettings(env);
  if (!cfg.user || !cfg.pass) return { ok: false, error: 'SMTP_USER and SMTP_PASS are not set.' };

  let socket;
  const reader = replyReader(() => socket);
  const timer = setTimeout(() => socket && socket.destroy(new Error('The mail server did not answer in time.')), TIMEOUT_MS);

  const expect = async (codes, step) => {
    const reply = await reader.next();
    if (!codes.includes(reply.code)) throw new Error(`${step} failed: ${reply.code} ${reply.text}`.slice(0, 300));
    return reply;
  };
  const command = async (line, codes, step) => {
    socket.write(`${line}\r\n`);
    return expect(codes, step);
  };

  try {
    // SNI needs a host name, not an IP address
    const servername = net.isIP(cfg.host) ? undefined : cfg.host;
    socket = cfg.secure
      ? tls.connect({ host: cfg.host, port: cfg.port, servername, rejectUnauthorized: cfg.rejectUnauthorized })
      : net.connect({ host: cfg.host, port: cfg.port });
    reader.attach();
    await expect([220], 'Connecting');

    const hello = os.hostname().replace(/[^A-Za-z0-9.-]/g, '') || 'localhost';
    let ehlo = await command(`EHLO ${hello}`, [250], 'EHLO');

    if (!cfg.secure) {
      if (/STARTTLS/i.test(ehlo.text)) {
        await command('STARTTLS', [220], 'STARTTLS');
        reader.detach();
        const plain = socket;
        socket = tls.connect({ socket: plain, servername, rejectUnauthorized: cfg.rejectUnauthorized });
        await new Promise((resolve, reject) => {
          socket.once('secureConnect', resolve);
          socket.once('error', reject);
        });
        reader.attach();
        ehlo = await command(`EHLO ${hello}`, [250], 'EHLO');
      } else if (!cfg.allowPlain) {
        throw new Error('The mail server does not offer an encrypted connection (STARTTLS). Use port 465 or 587.');
      }
    }

    await command(`AUTH PLAIN ${b64(`\0${cfg.user}\0${cfg.pass}`)}`, [235], 'Sign-in (check SMTP_USER and the app password)');
    // Gmail only sends as the signed-in account (or its verified aliases)
    await command(`MAIL FROM:<${cfg.user.includes('@') ? cfg.user : from.fromAddress}>`, [250], 'Sender');
    await command(`RCPT TO:<${msg.to}>`, [250, 251], 'Recipient');
    await command('DATA', [354], 'DATA');

    // Dot-stuffing: a line starting with "." gets an extra "."
    const body = buildMessage({ ...from, ...msg }).replace(/^\./gm, '..');
    socket.write(`${body}\r\n.\r\n`);
    const done = await expect([250], 'Sending');
    socket.write('QUIT\r\n');
    socket.end();
    // Servers usually end the reply with their queue id ("250 2.0.0 OK ... <id>")
    const lastWord = done.text.trim().split(/\s+/).pop() || '';
    return { ok: true, id: /^[A-Za-z0-9._@<>-]{6,}$/.test(lastWord) ? lastWord : `smtp-${Date.now()}` };
  } catch (err) {
    if (socket) socket.destroy();
    return { ok: false, error: String(err.message || err).replace(cfg.pass, '***') };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { sendSmtp, smtpSettings, buildMessage };
