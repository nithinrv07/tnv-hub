// Email templates. Table layout and inline styles only, so they render the same in
// Gmail, Outlook and phone mail apps. Every template returns { subject, html, text }.
// Rule kept from the original spec: emails never contain a password.

const { fillCard } = require('./birthdayCards');
const { qrDataUri, qrPngBuffer } = require('../lib/qr');
const ORG = require('../data/org');

const BRAND = { green: '#14532D', greenMid: '#166534', yellow: '#FACC15', tint: '#ECFDF5', ink: '#1F2937', muted: '#6B7280' };

const esc = v => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function portalUrl(path = '', baseUrl = null) {
  const base = String(baseUrl || process.env.PORTAL_URL || 'https://tnv-hub-official.vercel.app').replace(/\/$/, '');
  return `${base}${path}`;
}

// The TNV logo, served from the portal (client/public/tnv-logo.png)
const logoUrl = (baseUrl = null) => portalUrl('/tnv-logo.png', baseUrl);

function button(href, label, color = BRAND.green) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0"><tr><td style="border-radius:8px;background:${color}">
<a href="${esc(href)}" style="display:inline-block;padding:12px 24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px">${esc(label)}</a>
</td></tr></table>`;
}

// The TNV frame around every email
function layout({ preheader = '', body, footerNote = '', header = true, baseUrl = null }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tamil Nadu Volunteers</title></head>
<body style="margin:0;padding:0;background:#F3F4F6">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F3F4F6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
${header ? `<tr><td style="background:${BRAND.green};padding:16px 24px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="padding-right:12px;vertical-align:middle"><img src="${esc(logoUrl(baseUrl))}" width="48" height="48" alt="TNV" style="display:block;width:48px;height:48px;border-radius:24px;background:#ffffff;border:0"></td>
<td style="vertical-align:middle"><span style="font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;color:#ffffff">Tamil Nadu Volunteers</span><br>
<span style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:${BRAND.yellow}">தமிழ்நாடு தன்னார்வலர்கள்</span></td>
</tr></table>
</td></tr>` : ''}
<tr><td style="padding:28px 24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.ink}">
${body}
</td></tr>
<tr><td style="padding:16px 24px;background:#F9FAFB;border-top:1px solid #E5E7EB;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:${BRAND.muted}">
${footerNote ? `${footerNote}<br>` : ''}Tamil Nadu Volunteers · 14/15, 3rd Floor, Easwar Apartments, Karaneeswarar Koil Street, Saidapet, Chennai 600015<br>
You receive this email because you are registered with Tamil Nadu Volunteers.
</td></tr>
</table></td></tr></table></body></html>`;
}

const firstName = name => String(name || 'Volunteer').trim().split(/\s+/)[0];

// ---- Registration received ----
function welcome({ full_name }) {
  const subject = 'Welcome to Tamil Nadu Volunteers – registration received';
  const html = layout({
    preheader: 'Your registration has been received and is under review.',
    body: `<h1 style="margin:0 0 12px;font-size:22px;color:${BRAND.green}">Welcome, ${esc(firstName(full_name))}!</h1>
<p style="margin:0 0 12px">Thank you for registering with Tamil Nadu Volunteers. Our team will call you for a short telephone interview, then review your application.</p>
<p style="margin:0 0 12px">You can sign in at any time with your <strong>email address and password</strong> to follow your application, pay the ₹365 membership and see upcoming events.</p>
${button(portalUrl('/login'), 'Open your dashboard')}
<p style="margin:0;font-size:13px;color:${BRAND.muted}">For your security we never send your password by email. If you did not register, please reply to this email.</p>`
  });
  const text = `Welcome, ${firstName(full_name)}!\n\nThank you for registering with Tamil Nadu Volunteers. Our team will call you for a short interview, then review your application.\n\nSign in with your email and password: ${portalUrl('/login')}\n\nWe never send your password by email.`;
  return { subject, html, text };
}

// ---- Application approved ----
function approved({ full_name, tnv_id, role, portfolio_path }) {
  const subject = `You're approved! Your TNV ID is ${tnv_id || 'ready'}`;
  const html = layout({
    preheader: 'Your Tamil Nadu Volunteers membership is approved.',
    body: `<h1 style="margin:0 0 12px;font-size:22px;color:${BRAND.green}">Congratulations, ${esc(firstName(full_name))}!</h1>
<p style="margin:0 0 16px">Your application has been approved. Welcome to the Tamil Nadu Volunteers family.</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:${BRAND.tint};border-left:4px solid ${BRAND.green};border-radius:6px"><tr><td style="padding:14px 16px">
<span style="font-size:12px;color:${BRAND.muted}">Your TNV ID</span><br><strong style="font-size:20px;font-family:'Courier New',monospace;color:${BRAND.green}">${esc(tnv_id || '—')}</strong>
${role ? `<br><span style="font-size:13px;color:${BRAND.ink}">Role: ${esc(role)}</span>` : ''}
</td></tr></table>
<p style="margin:16px 0 0">Your ID card and appointment letter are now ready on your dashboard${portfolio_path ? ', and you have your own public volunteer portfolio' : ''}.</p>
${button(portalUrl('/dashboard'), 'Download ID card')}
${portfolio_path ? `<p style="margin:0;font-size:14px">Your portfolio: <a href="${esc(portalUrl(portfolio_path))}" style="color:${BRAND.green}">${esc(portalUrl(portfolio_path))}</a></p>` : ''}`
  });
  const text = `Congratulations, ${firstName(full_name)}!\n\nYour application is approved. Your TNV ID: ${tnv_id || '-'}${role ? `\nRole: ${role}` : ''}\n\nDownload your ID card and appointment letter: ${portalUrl('/dashboard')}${portfolio_path ? `\nYour portfolio: ${portalUrl(portfolio_path)}` : ''}`;
  return { subject, html, text };
}

// ---- Donation verified: receipt ----
function donationReceipt({ donor_name, amount, receipt_no, campaign_title, receipt_url, verify_url }) {
  const amt = Number(amount || 0).toLocaleString('en-IN');
  const has80G = Boolean(ORG.ENABLE_80G_TAX_BENEFIT);
  const subject = has80G
    ? `Your 80G receipt ${receipt_no} – thank you for your gift`
    : `Your payment acknowledgment receipt ${receipt_no} – thank you for your gift`;
  const html = layout({
    preheader: `We have received your contribution of ₹${amt}. Your ${has80G ? '80G receipt' : 'payment acknowledgment receipt'} is ready.`,
    body: `<h1 style="margin:0 0 12px;font-size:22px;color:${BRAND.green}">Thank you, ${esc(firstName(donor_name))}</h1>
<p style="margin:0 0 12px">We have received your contribution of <strong>₹${esc(amt)}</strong>${campaign_title ? ` for <strong>${esc(campaign_title)}</strong>` : ''}. Your receipt number is <strong>${esc(receipt_no)}</strong>.</p>
${has80G ? '<p style="margin:0 0 12px">The receipt can be used to claim a deduction under Section 80G of the Income Tax Act. Keep it with your tax records.</p>' : '<p style="margin:0 0 12px">Please keep this Payment Acknowledgment Receipt for your records.</p>'}
${button(receipt_url, has80G ? 'Download 80G receipt' : 'Download Payment Acknowledgment Receipt')}
<p style="margin:0;font-size:13px;color:${BRAND.muted}">Anyone can check this receipt is genuine at <a href="${esc(verify_url)}" style="color:${BRAND.green}">${esc(verify_url)}</a>.</p>`,
    footerNote: 'Please keep this email: the download link above is personal to you.'
  });
  const text = `Thank you, ${firstName(donor_name)}.

We have received your contribution of ₹${amt}${campaign_title ? ` for ${campaign_title}` : ''}. Receipt number: ${receipt_no}.

Download your ${has80G ? '80G receipt' : 'Payment Acknowledgment Receipt'}: ${receipt_url}
Check the receipt: ${verify_url}`;
  return { subject, html, text };
}

// ---- Membership payment verified ----
function paymentVerified({ full_name, receipt_no, amount = 365, tree_dedication = null }) {
  const subject = `Payment received – receipt ${receipt_no || ''}`.trim();
  const receiptUrl = receipt_no ? portalUrl(`/api/receipts/${encodeURIComponent(receipt_no)}.pdf`) : portalUrl('/dashboard');
  const honoree = tree_dedication && tree_dedication.honoree_name
    ? tree_dedication.honoree_name
    : full_name;
  const treeLine = tree_dedication
    ? `A tree will be planted in their name (${honoree}).`
    : 'A tree will be planted in your name.';
  const html = layout({
    preheader: `We have verified your ₹${amount} Annual Supporting Membership Contribution.`,
    body: `<h1 style="margin:0 0 12px;font-size:22px;color:${BRAND.green}">Thank you, ${esc(firstName(full_name))}</h1>
<p style="margin:0 0 12px">We have verified your <strong>₹${esc(amount)}</strong> Annual Supporting Membership Contribution.${receipt_no ? ` Your Payment Acknowledgment Receipt number is <strong>${esc(receipt_no)}</strong>.` : ''}</p>
<p style="margin:0 0 12px">${esc(treeLine)} Membership terms and payment acknowledgment details are included with your portal record.</p>
${button(receiptUrl, 'Download Payment Acknowledgment Receipt')}`
  });
  const text = `Thank you, ${firstName(full_name)}.\n\nWe have verified your ₹${amount} Annual Supporting Membership Contribution.${receipt_no ? ` Payment Acknowledgment Receipt: ${receipt_no}` : ''}\n${treeLine}\n\nDownload: ${receiptUrl}`;
  return { subject, html, text };
}

// ---- Organisation application received / decided ----
function ngoReceived({ organisation_name, poc_name, org_code }) {
  const subject = `Application received – ${organisation_name}${org_code ? ` (${org_code})` : ''}`;
  const html = layout({
    preheader: 'We have received your collaboration application.',
    body: `<h1 style="margin:0 0 12px;font-size:22px;color:${BRAND.green}">Thank you, ${esc(organisation_name)}</h1>
${org_code ? `<p style="margin:0 0 12px;font-size:13px;color:#374151">Organisation ID: <strong>${esc(org_code)}</strong></p>` : ''}
<p style="margin:0 0 12px">We have received your application to partner with Tamil Nadu Volunteers. Our team reviews every application within 72 hours and will contact ${esc(poc_name || 'your point of contact')}.</p>
${button(portalUrl('/ngo'), 'Open your organisation portal')}`
  });
  const text = `Thank you, ${organisation_name}.${org_code ? `\nOrganisation ID: ${org_code}` : ''}\n\nWe have received your application. Our team reviews every application within 72 hours and will contact ${poc_name || 'your point of contact'}.\n\nPortal: ${portalUrl('/ngo')}`;
  return { subject, html, text };
}

function ngoDecision({ organisation_name, org_code, decision, remarks }) {
  const ok = decision === 'approved';
  const subject = ok ? `Welcome aboard, ${organisation_name}!` : `Update on your application – ${organisation_name}`;
  const html = layout({
    preheader: ok ? 'Your organisation is now a TNV collaboration partner.' : 'An update on your collaboration application.',
    body: `<h1 style="margin:0 0 12px;font-size:22px;color:${BRAND.green}">${ok ? 'Your application is approved' : 'Your application was not approved'}</h1>
${org_code ? `<p style="margin:0 0 10px;font-size:13px;color:#374151">Organisation ID: <strong>${esc(org_code)}</strong></p>` : ''}
<p style="margin:0 0 12px">${ok
  ? `${esc(organisation_name)} is now a Tamil Nadu Volunteers collaboration partner. Your official Collaboration Letter is ready in the Partner Portal.`
  : `Thank you for your interest in partnering with Tamil Nadu Volunteers. We are unable to approve the application for ${esc(organisation_name)} at this time.`}</p>
${remarks ? `<p style="margin:0 0 12px;padding:12px;background:#F9FAFB;border-radius:6px"><strong>Note from TNV:</strong> ${esc(remarks)}</p>` : ''}
${button(portalUrl('/ngo'), 'Open your organisation portal')}`
  });
  const text = `${ok ? 'Your application is approved' : 'Your application was not approved'}\n\n${organisation_name}${org_code ? ` (${org_code})` : ''}${remarks ? `\n\nNote from TNV: ${remarks}` : ''}\n\nPortal: ${portalUrl('/ngo')}`;
  return { subject, html, text };
}

function collaborationLetter({ organisation_name, org_code, reference_id, status_label, location, is_verified, issued_at }) {
  const subject = is_verified
    ? `Partner of Tamil Nadu Volunteers — Collaboration Letter (${org_code})`
    : `Provisional Collaboration Acknowledgment — ${organisation_name} (${org_code})`;
  const html = layout({
    preheader: `Collaboration Letter for ${organisation_name} (${org_code}).`,
    body: `<h1 style="margin:0 0 12px;font-size:22px;color:${BRAND.green}">Partner of Tamil Nadu Volunteers</h1>
<p style="margin:0 0 14px">${is_verified
  ? `Your official Collaboration Letter recognising <strong>${esc(organisation_name)}</strong> as a Verified Partner is enclosed below.`
  : `This is a provisional acknowledgment for <strong>${esc(organisation_name)}</strong> while TNV completes partner verification.`}</p>
<table role="presentation" width="100%" style="background:#F8FAF9;border:1px solid #D1FAE5;border-radius:8px;padding:12px;margin:0 0 16px;font-size:13px">
<tr><td style="padding:4px 8px;color:#6B7280">Organisation ID</td><td style="padding:4px 8px;font-weight:700">${esc(org_code)}</td></tr>
<tr><td style="padding:4px 8px;color:#6B7280">Verification Status</td><td style="padding:4px 8px;font-weight:700">${esc(status_label)}</td></tr>
<tr><td style="padding:4px 8px;color:#6B7280">Reference ID</td><td style="padding:4px 8px">${esc(reference_id)}</td></tr>
${location ? `<tr><td style="padding:4px 8px;color:#6B7280">Location</td><td style="padding:4px 8px">${esc(location)}</td></tr>` : ''}
${issued_at ? `<tr><td style="padding:4px 8px;color:#6B7280">Issued On</td><td style="padding:4px 8px">${esc(new Date(issued_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }))}</td></tr>` : ''}
</table>
${button(portalUrl('/ngo'), 'Open Collaboration Letter in Portal')}`
  });
  const text = `Partner of Tamil Nadu Volunteers\n\nOrganisation: ${organisation_name}\nOrganisation ID: ${org_code}\nStatus: ${status_label}\nReference: ${reference_id}\n${location ? `Location: ${location}\n` : ''}\nPortal: ${portalUrl('/ngo')}`;
  return { subject, html, text };
}

// ---- Admin message to members ----
function broadcast({ full_name, subject, body }) {
  const personal = String(body || '').replaceAll('{name}', firstName(full_name));
  const html = layout({
    preheader: personal.slice(0, 90),
    body: `${personal.split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}`,
    footerNote: 'Sent by the Tamil Nadu Volunteers team.'
  });
  return { subject: subject || 'Message from Tamil Nadu Volunteers', html, text: personal };
}

// ---- Birthday card ----
function birthday({ member, card, turning }) {
  const c = fillCard(card, member);
  const k = c.colors;
  const dark = c.id === 'palm';
  // Text colour for headings: the confetti yellow is too light on cream, so use amber
  const strong = dark ? '#FFFFFF' : c.id === 'confetti' ? '#B45309' : k.accent;
  const subject = `${c.emoji} Happy Birthday, ${firstName(member.full_name)}!`;
  const confetti = c.id === 'confetti'
    ? `<div style="font-size:22px;letter-spacing:6px;line-height:1">🎊 🎈 🎁 🎈 🎊</div>`
    : c.id === 'kolam'
      ? `<div style="font-size:18px;letter-spacing:10px;color:${k.accent};line-height:1">✦ · ✦ · ✦ · ✦</div>`
      : c.id === 'palm'
        ? `<div style="font-size:22px;letter-spacing:8px;line-height:1">🌱 🌴 🌱</div>`
        : `<div style="font-size:22px;letter-spacing:8px;line-height:1">☀️ 🌼 ☀️</div>`;
  const html = layout({
    header: false, // the card carries the logo and name itself
    preheader: `${c.title} – a wish from Tamil Nadu Volunteers`,
    body: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${k.bg}" style="background:${c.id === 'sunrise' ? `linear-gradient(135deg,#FFE8DC,#FDE68A)` : k.bg};border:3px solid ${k.border};border-radius:16px">
<tr><td style="padding:18px 18px 6px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="64" style="width:64px;vertical-align:middle"><img src="${esc(logoUrl())}" width="58" height="58" alt="TNV logo" style="display:block;width:58px;height:58px;border-radius:29px;background:#ffffff;border:3px solid ${k.border}"></td>
<td align="center" style="vertical-align:middle;font-family:Arial,Helvetica,sans-serif"><span style="font-size:17px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:${dark ? k.accent : k.text}">Tamil Nadu Volunteers</span><br><span style="font-size:12px;font-weight:bold;color:${dark ? '#D1FAE5' : k.muted}">தமிழ்நாடு தன்னார்வலர்கள்</span></td>
<td width="64" style="width:64px">&nbsp;</td>
</tr></table>
</td></tr>
<tr><td align="center" style="padding:8px 20px 6px">${confetti}</td></tr>
<tr><td align="center" style="padding:6px 20px 0;font-size:52px;line-height:1">${c.emoji}</td></tr>
<tr><td align="center" style="padding:14px 24px 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;font-weight:bold;color:${strong}">${esc(c.title)}</td></tr>
<tr><td align="center" style="padding:6px 24px 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;color:${dark ? k.accent : k.muted}">${esc(c.subtitle)}${turning ? ` · Turning ${esc(turning)} today` : ''}</td></tr>
<tr><td style="padding:20px 24px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${k.panel}" style="background:${k.panel};border-radius:12px"><tr><td style="padding:18px 20px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:${dark ? '#FFFFFF' : k.text};text-align:center">
${esc(c.message)}<br><br><strong style="color:${dark ? k.accent : strong}">– Tamil Nadu Volunteers, ${esc(member.district_name || 'Tamil Nadu')}</strong>
</td></tr></table>
</td></tr>
</table>
${button(portalUrl('/dashboard'), 'See your birthday card', dark ? BRAND.green : k.accent)}`
  });
  const text = `${c.title}\n${c.subtitle}\n\n${c.message}\n\n– Tamil Nadu Volunteers, ${member.district_name || 'Tamil Nadu'}\n\nSee your card: ${portalUrl('/dashboard')}`;
  return { subject, html, text };
}

// ---- Visitor query received confirmation ----
function visitorQueryConfirmation({ name, ticketNumber, subject: querySubject, message }) {
  const subject = `[TNV Query Received] Reference: ${ticketNumber}`;
  const html = layout({
    preheader: `Thank you for contacting Tamil Nadu Volunteers. Your reference is ${ticketNumber}.`,
    body: `<h1 style="margin:0 0 12px;font-size:20px;color:${BRAND.green}">Vanakkam, ${esc(firstName(name))}!</h1>
<p style="margin:0 0 12px">We have received your enquiry. Our team is reviewing it and will get back to you shortly.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:8px;padding:16px;margin:16px 0">
<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:${BRAND.ink}">
<strong style="color:${BRAND.greenMid}">Reference Code:</strong> ${esc(ticketNumber)}<br>
<strong style="color:${BRAND.greenMid}">Subject:</strong> ${esc(querySubject || 'General Enquiry')}<br>
<strong style="color:${BRAND.greenMid}">Your Message:</strong><br>
<p style="margin:6px 0 0;font-style:italic;color:${BRAND.muted}">${esc(message)}</p>
</td></tr>
</table>
<p style="margin:0 0 12px">You can visit our feedback page anytime and enter your <strong>Mobile Number and Name</strong> to check the status of your query and view our response.</p>
${button(portalUrl('/feedback'), 'Check Query Status')}
<p style="margin:0;font-size:13px;color:${BRAND.muted}">Tamil Nadu Volunteers – Serving across all 38 districts of Tamil Nadu.</p>`
  });
  const text = `Vanakkam, ${firstName(name)}!\n\nWe have received your enquiry (Ref: ${ticketNumber}).\n\nSubject: ${querySubject}\nMessage: ${message}\n\nYou can track the status by visiting our feedback page with your Name and Mobile Number:\n${portalUrl('/feedback')}\n\n– Tamil Nadu Volunteers`;
  return { subject, html, text };
}

// ---- Visitor query official reply ----
function visitorQueryReply({ name, ticketNumber, subject: querySubject, originalMessage, replyMessage }) {
  const subject = `[TNV Response] Regarding your query: ${ticketNumber}`;
  const html = layout({
    preheader: `Response from Tamil Nadu Volunteers regarding your enquiry ${ticketNumber}.`,
    body: `<h1 style="margin:0 0 12px;font-size:20px;color:${BRAND.green}">Vanakkam, ${esc(firstName(name))}!</h1>
<p style="margin:0 0 12px">Our team has reviewed your query (Reference: <strong>${esc(ticketNumber)}</strong>).</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.tint};border:1px solid #A7F3D0;border-radius:8px;padding:16px;margin:16px 0">
<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:${BRAND.ink}">
<strong style="color:${BRAND.greenMid};display:block;margin-bottom:6px">TNV Official Response:</strong>
${esc(replyMessage).replace(/\n/g, '<br>')}
</td></tr>
</table>
${originalMessage ? `<p style="margin:16px 0 6px;font-size:13px;font-weight:bold;color:${BRAND.muted}">Original Query:</p>
<p style="margin:0;font-size:13px;color:${BRAND.muted};font-style:italic">${esc(originalMessage)}</p>` : ''}
${button(portalUrl('/feedback'), 'View on Feedback Page')}
<p style="margin:16px 0 0;font-size:13px;color:${BRAND.muted}">Have more questions? You can always reach us at info@tamilnaduvolunteers.org or submit a new query.</p>`
  });
  const text = `Vanakkam, ${firstName(name)}!\n\nRegarding your query ${ticketNumber}:\n\nTNV Official Response:\n${replyMessage}\n\nOriginal Query: ${originalMessage || ''}\n\nView details: ${portalUrl('/feedback')}\n\n– Tamil Nadu Volunteers`;
  return { subject, html, text };
}

// ---- Event Approved Notification (to Creator) ----
function eventApproved({ full_name, event_title, event_date, event_district, event_id, portal_base_url }) {
  const subject = `Event Approved: "${event_title}" is now Published!`;
  const eventLink = portalUrl(event_id ? `/events?event=${encodeURIComponent(event_id)}` : '/events', portal_base_url);
  const html = layout({
    baseUrl: portal_base_url,
    preheader: `Your event proposal "${event_title}" has been approved and published on TNV Hub.`,
    body: `<h1 style="margin:0 0 12px;font-size:20px;color:${BRAND.green}">Vanakkam, ${esc(firstName(full_name))}!</h1>
<p style="margin:0 0 12px">Great news! Your event proposal <strong>"${esc(event_title)}"</strong> has been reviewed and approved by the Master Admin.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.tint};border:1px solid #A7F3D0;border-radius:8px;padding:16px;margin:16px 0">
<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:${BRAND.ink}">
<strong style="color:${BRAND.greenMid}">Event:</strong> ${esc(event_title)}<br>
<strong style="color:${BRAND.greenMid}">Scheduled Date:</strong> ${esc(event_date)}<br>
<strong style="color:${BRAND.greenMid}">District:</strong> ${esc(event_district || 'Tamil Nadu')}<br>
<strong style="color:${BRAND.greenMid}">Status:</strong> Published & Active for Volunteers
</td></tr>
</table>
<p style="margin:0 0 12px">The event is now live on the public Events page and landing page. Volunteers across the district can now register.</p>
${button(eventLink, 'View Published Event')}`
  });
  const text = `Vanakkam, ${firstName(full_name)}!\n\nYour event proposal "${event_title}" has been approved by the Master Admin and is now live on the TNV Hub Events page.\n\nDate: ${event_date}\nDistrict: ${event_district}\n\nView event: ${eventLink}\n\n– Tamil Nadu Volunteers`;
  return { subject, html, text };
}

// ---- Event Rejected Notification (to Creator) ----
function eventRejected({ full_name, event_title, reason, portal_base_url }) {
  const subject = `Update on Event Proposal: "${event_title}"`;
  const dashLink = portalUrl('/dashboard', portal_base_url);
  const html = layout({
    baseUrl: portal_base_url,
    preheader: `Update regarding your event proposal "${event_title}".`,
    body: `<h1 style="margin:0 0 12px;font-size:20px;color:#991B1B">Event Proposal Review Update</h1>
<p style="margin:0 0 12px">Vanakkam ${esc(firstName(full_name))}, thank you for your initiative in proposing <strong>"${esc(event_title)}"</strong>.</p>
<p style="margin:0 0 12px">After review, the Master Admin was unable to approve this event proposal at this time.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;padding:16px;margin:16px 0">
<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#991B1B">
<strong>Reason for Decision:</strong><br>
<span style="color:#7F1D1D">${esc(reason || 'Requirements not met or schedule conflicting with existing field drives.')}</span>
</td></tr>
</table>
<p style="margin:0 0 12px">You may refine your plan and submit a revised proposal from your Member Dashboard.</p>
${button(dashLink, 'Go to Dashboard')}`
  });
  const text = `Vanakkam, ${firstName(full_name)}!\n\nRegarding your event proposal "${event_title}":\n\nThe Master Admin was unable to approve this event at this time.\nReason: ${reason || 'Not specified'}\n\nDashboard: ${dashLink}\n\n– Tamil Nadu Volunteers`;
  return { subject, html, text };
}

// ---- Event Organiser Appointed Notification ----
function eventOrganiserAppointed({ full_name, event_title, event_date, venue, scanner_username, scanner_password, event_id, portal_base_url }) {
  const subject = `Appointed as Event Organiser: "${event_title}"`;
  const eventLink = portalUrl(event_id ? `/events?event=${encodeURIComponent(event_id)}` : '/events', portal_base_url);
  const html = layout({
    baseUrl: portal_base_url,
    preheader: `You have been appointed as an official organiser for "${event_title}".`,
    body: `<h1 style="margin:0 0 12px;font-size:20px;color:${BRAND.green}">Vanakkam, ${esc(firstName(full_name))}!</h1>
<p style="margin:0 0 12px">You have been appointed as an official <strong>Event Organiser</strong> for <strong>"${esc(event_title)}"</strong>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.tint};border:1px solid #A7F3D0;border-radius:8px;padding:16px;margin:16px 0">
<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:${BRAND.ink}">
<strong style="color:${BRAND.greenMid}">Event:</strong> ${esc(event_title)}<br>
<strong style="color:${BRAND.greenMid}">Date:</strong> ${esc(event_date)}<br>
<strong style="color:${BRAND.greenMid}">Venue:</strong> ${esc(venue)}<br>
<hr style="border:0;border-top:1px dashed #A7F3D0;margin:10px 0">
<strong style="color:${BRAND.greenMid}">QR Check-in Scanner Credentials:</strong><br>
Username: <code style="background:#ffffff;padding:2px 6px;border-radius:4px;color:#14532D;font-weight:bold">${esc(scanner_username)}</code><br>
Password: <code style="background:#ffffff;padding:2px 6px;border-radius:4px;color:#14532D;font-weight:bold">${esc(scanner_password)}</code>
</td></tr>
</table>
<p style="margin:0 0 12px">As an organiser, you have full access over this event: scanning participant QR check-ins, opening the checkout desk, and compiling the post-event completion report with photos.</p>
${button(eventLink, 'Open Event Page')}`
  });
  const text = `Vanakkam, ${firstName(full_name)}!\n\nYou have been appointed as an official Organiser for "${event_title}".\n\nDate: ${event_date}\nVenue: ${venue}\n\nScanner Credentials:\nUsername: ${scanner_username}\nPassword: ${scanner_password}\n\nEvents: ${eventLink}\n\n– Tamil Nadu Volunteers`;
  return { subject, html, text };
}

// ---- Event Tickets with Multi-Participant QR Codes ----
function eventTicketsConfirmation({ primary_name, event_title, event_date, event_time, venue, district, attendees = [], is_temporary = false, event_id = '', portal_base_url = null }) {
  const isIndividualCompanion = attendees.length === 1 && attendees[0] && attendees[0].is_primary === false;
  const subject = isIndividualCompanion
    ? `Your Event Registration Pass: "${event_title}"`
    : `Your Event Check-in Tickets: "${event_title}"`;
  const inlineImages = [];
  const registerLink = portalUrl('/register', portal_base_url);

  // Render ticket cards with both HTTPS QR URL (for HTTP providers) and inline CID PNG buffer (for Gmail/SMTP)
  const ticketCardsHtml = attendees.map((att, idx) => {
    const qrData = att.ticket_id || `tkt-${idx}`;
    const qrHttpsUrl = portalUrl(`/api/events/pass-qr.png?code=${encodeURIComponent(qrData)}`, portal_base_url);
    const passQuery = event_id
      ? `/events?event=${encodeURIComponent(event_id)}&pass=${encodeURIComponent(qrData)}`
      : `/events?pass=${encodeURIComponent(qrData)}`;
    const passUrl = portalUrl(passQuery, portal_base_url);

    try {
      const buf = qrPngBuffer(qrData, 5, 2);
      if (buf && Buffer.isBuffer(buf)) {
        inlineImages.push({
          placeholder: qrHttpsUrl,
          cid: `tnv-qr-${idx}-${qrData.replace(/[^a-zA-Z0-9_-]/g, '')}@tnv`,
          filename: `pass-${idx + 1}.png`,
          contentType: 'image/png',
          buffer: buf
        });
      }
    } catch (_e) {}

    const badgeLabel = att.is_primary
      ? 'Primary Registrant'
      : (isIndividualCompanion ? 'Participant Pass' : `Accompanying Member #${idx}`);

    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border:1px solid #D1D5DB;border-radius:10px;margin-bottom:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.06)">
<tr>
<td style="padding:16px;vertical-align:middle;width:140px;text-align:center;background:#F9FAFB;border-right:1px dashed #E5E7EB">
<img src="${esc(qrHttpsUrl)}" width="120" height="120" alt="Ticket Pass QR" style="display:block;margin:0 auto;border-radius:6px;background:#ffffff">
<span style="font-family:monospace;font-size:10px;color:#6B7280;display:block;margin-top:6px">${esc(att.ticket_id)}</span>
<a href="${esc(passUrl)}" style="display:inline-block;margin-top:6px;font-size:11px;color:#166534;font-weight:bold;text-decoration:underline">View Pass &rarr;</a>
</td>
<td style="padding:16px;vertical-align:middle">
<span style="display:inline-block;padding:2px 8px;border-radius:12px;font-size:11px;font-weight:bold;background:${att.is_primary ? '#DCFCE7' : '#F3E8FF'};color:${att.is_primary ? '#166534' : '#6B21A8'};margin-bottom:6px">
${badgeLabel}
</span>
<h3 style="margin:0 0 4px;font-size:16px;color:${BRAND.ink}">${esc(att.name)}</h3>
<p style="margin:0;font-size:12px;color:${BRAND.muted}">Phone: ${esc(att.phone || 'N/A')}${att.email ? ` · Email: ${esc(att.email)}` : ''}${att.participant_category ? ` · Category: ${esc(att.participant_category)}` : ''}</p>
<p style="margin:6px 0 0;font-size:11px;color:${BRAND.greenMid};font-weight:bold">Present this QR code at the check-in desk.</p>
</td>
</tr>
</table>`;
  }).join('');

  const volunteerBanner = is_temporary ? `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EFF6FF;border:1px solid #BFDBFE;border-radius:8px;padding:14px;margin:20px 0">
<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#1E40AF">
<strong>Enjoyed taking part in civic action?</strong><br>
Thinking long term? Convert to a permanent TNV Volunteer in 2 minutes to get volunteer portfolios, state ID cards, and access to all drives across Tamil Nadu.<br>
<a href="${esc(registerLink)}" style="display:inline-block;margin-top:8px;color:#1D4ED8;font-weight:bold;text-decoration:underline">Register as TNV Volunteer &rarr;</a>
</td></tr>
</table>` : '';

  const introText = isIndividualCompanion
    ? `Vanakkam ${esc(firstName(primary_name))}, you have been registered for <strong>"${esc(event_title)}"</strong>. Below are your registration details and check-in QR pass.`
    : `Vanakkam ${esc(firstName(primary_name))}, your registration for <strong>"${esc(event_title)}"</strong> is confirmed. Below are your check-in passes for all <strong>${attendees.length} attendee(s)</strong>.`;

  const html = layout({
    baseUrl: portal_base_url,
    preheader: isIndividualCompanion
      ? `Your registration QR pass for "${event_title}" is ready.`
      : `Your tickets for "${event_title}" are ready. Total attendees: ${attendees.length}.`,
    body: `<h1 style="margin:0 0 12px;font-size:20px;color:${BRAND.green}">Registration Confirmed!</h1>
<p style="margin:0 0 12px">${introText}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F9FAFB;border:1px solid #E5E7EB;border-radius:8px;padding:14px;margin-bottom:20px">
<tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:${BRAND.ink}">
<strong>Event:</strong> ${esc(event_title)}<br>
<strong>Date & Time:</strong> ${esc(event_date)} (${esc(event_time)})<br>
<strong>Venue:</strong> ${esc(venue)}${district ? `, ${esc(district)}` : ''}${isIndividualCompanion ? '' : `<br>\n<strong>Total Passes:</strong> ${attendees.length}`}
</td></tr>
</table>

<h2 style="margin:16px 0 10px;font-size:15px;color:${BRAND.ink};border-bottom:1px solid #E5E7EB;padding-bottom:6px">${isIndividualCompanion ? 'Your Registration Pass' : 'Attendee Passes'}</h2>
${ticketCardsHtml}

${volunteerBanner}
<p style="margin:14px 0 0;font-size:12px;color:${BRAND.muted}">Please arrive 15 minutes before event commencement. Show the QR code to our reception volunteer team for fast check-in.</p>`
  });

  const text = isIndividualCompanion
    ? `Registration Confirmed: "${event_title}"\n\nVanakkam ${firstName(primary_name)},\nYour registration pass for "${event_title}" is ready.\n\nDate: ${event_date} (${event_time})\nVenue: ${venue}, ${district}\n\nParticipant:\n${attendees[0].name}${attendees[0].phone ? ` (${attendees[0].phone})` : ''}${attendees[0].participant_category ? ` · ${attendees[0].participant_category}` : ''}\nTicket ID: ${attendees[0].ticket_id}\nView QR Pass: ${portalUrl(event_id ? `/events?event=${encodeURIComponent(event_id)}&pass=${encodeURIComponent(attendees[0].ticket_id)}` : `/events?pass=${encodeURIComponent(attendees[0].ticket_id)}`, portal_base_url)}\n\nPlease present this QR code at the check-in desk.\n\n– Tamil Nadu Volunteers`
    : `Registration Confirmed: "${event_title}"\n\nVanakkam ${firstName(primary_name)},\nYour passes for ${attendees.length} attendee(s) are ready.\n\nDate: ${event_date} (${event_time})\nVenue: ${venue}, ${district}\n\nAttendees:\n${attendees.map((a, i) => `${i + 1}. ${a.name} (Ticket: ${a.ticket_id}) — ${portalUrl(event_id ? `/events?event=${encodeURIComponent(event_id)}&pass=${encodeURIComponent(a.ticket_id)}` : `/events?pass=${encodeURIComponent(a.ticket_id)}`, portal_base_url)}`).join('\n')}\n\nPlease present your ticket codes at the check-in desk.\n\n– Tamil Nadu Volunteers`;
  return { subject, html, text, inlineImages };
}

function passwordResetEmail({ full_name, reset_url, portal_base_url }) {
  const subject = 'Reset your Tamil Nadu Volunteers password';
  const html = layout({
    baseUrl: portal_base_url,
    preheader: 'Use this link to set a new password for your TNV account.',
    body: `<h1 style="margin:0 0 12px;font-size:20px;color:${BRAND.green}">Reset Your Password</h1>
<p style="margin:0 0 12px">Vanakkam ${esc(firstName(full_name))},</p>
<p style="margin:0 0 16px">We received a request to reset your Tamil Nadu Volunteers account password. This link expires in 30 minutes.</p>
<p style="margin:0 0 20px">${button('Reset Password', reset_url)}</p>
<p style="margin:0;font-size:12px;color:${BRAND.muted}">If you did not request this, you can safely ignore this email.</p>`
  });
  const text = `Vanakkam ${firstName(full_name)},\n\nReset your Tamil Nadu Volunteers password using this link (expires in 30 minutes):\n${reset_url}\n\nIf you did not request this, ignore this email.\n\n– Tamil Nadu Volunteers`;
  return { subject, html, text };
}

const COMMUNICATIONS_PRESETS = {
  announcement: {
    label: 'Official Announcement',
    badge: 'Official Announcement',
    badgeBg: '#ECFDF5',
    badgeColor: '#14532D'
  },
  urgent_notice: {
    label: 'Urgent Notice',
    badge: 'Urgent Notice',
    badgeBg: '#FEF2F2',
    badgeColor: '#B91C1C'
  },
  event_invitation: {
    label: 'Event Invitation',
    badge: 'Event Invitation',
    badgeBg: '#EFF6FF',
    badgeColor: '#1D4ED8'
  },
  member_update: {
    label: 'Member Update',
    badge: 'Member Notice',
    badgeBg: '#EEF2FF',
    badgeColor: '#4338CA'
  },
  general: {
    label: 'General Message',
    badge: 'Community Message',
    badgeBg: '#F8FAFC',
    badgeColor: '#334155'
  }
};

function interpolateMergeTags(templateText, recipient = {}) {
  if (!templateText) return '';
  const formattedDate = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
  return String(templateText)
    .replace(/\{\{\s*name\s*\}\}/gi, recipient.name || 'Valued Member')
    .replace(/\{\{\s*email\s*\}\}/gi, recipient.email || '')
    .replace(/\{\{\s*district\s*\}\}/gi, recipient.district || 'your district')
    .replace(/\{\{\s*constituency\s*\}\}/gi, recipient.constituency || 'your constituency')
    .replace(/\{\{\s*(?:ngo_name|trust_name|organization_name)\s*\}\}/gi, 'Tamil Nadu Volunteers')
    .replace(/\{\{\s*date\s*\}\}/gi, formattedDate);
}

function communicationsEmail({ recipient = {}, subject, body, templatePreset = 'announcement', ctaText, ctaUrl, portal_base_url }) {
  const preset = COMMUNICATIONS_PRESETS[templatePreset] || COMMUNICATIONS_PRESETS.announcement;
  const finalSubject = interpolateMergeTags(subject, recipient).trim();
  const finalBody = interpolateMergeTags(body, recipient).trim();
  const finalCtaText = ctaText ? interpolateMergeTags(ctaText, recipient).trim() : '';
  const finalCtaUrl = ctaUrl ? interpolateMergeTags(ctaUrl, recipient).trim() : '';

  const paragraphs = finalBody
    .split(/\n{2,}/)
    .map(p => `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:${BRAND.ink}">${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

  const ctaHtml = finalCtaText && /^https?:\/\//i.test(finalCtaUrl)
    ? button(finalCtaUrl, finalCtaText)
    : '';

  const html = layout({
    baseUrl: portal_base_url,
    preheader: finalSubject,
    body: `<div style="margin:0 0 14px">
<span style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:bold;background:${preset.badgeBg};color:${preset.badgeColor}">${esc(preset.badge)}</span>
</div>
${paragraphs}
${ctaHtml}`
  });

  const text = [
    finalBody,
    finalCtaText && finalCtaUrl ? `${finalCtaText}: ${finalCtaUrl}` : '',
    '– Tamil Nadu Volunteers'
  ].filter(Boolean).join('\n\n');

  return { subject: finalSubject, html, text };
}

module.exports = {
  welcome,
  approved,
  paymentVerified,
  donationReceipt,
  ngoReceived,
  ngoDecision,
  collaborationLetter,
  broadcast,
  birthday,
  visitorQueryConfirmation,
  visitorQueryReply,
  eventApproved,
  eventRejected,
  eventOrganiserAppointed,
  eventTicketsConfirmation,
  passwordResetEmail,
  communicationsEmail,
  interpolateMergeTags,
  COMMUNICATIONS_PRESETS,
  portalUrl
};
