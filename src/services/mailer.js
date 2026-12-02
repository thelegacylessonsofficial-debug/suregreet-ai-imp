import dnsPromises from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { config } from '../config.js';

let transporter = null;
let rotationIndex = 0;

const HOSTINGER_AND_COMMON_DKIM_SELECTORS = [
  'hostingermail-a',
  'hostingermail-b',
  'hostingermail-c',
  'hostingermail',
  'hostingermail1',
  'hostingermail2',
  'default',
  'dkim',
  'mail',
  'resend',
  'google',
  's1',
  's2',
];

/**
 * Standardized sender display name: defaults to 'Archit — SureGreet' (or MAIL_FROM_NAME / FROM_NAME)
 * so raw personal fallback names are never injected into outgoing headers.
 */
export function getSenderDisplayName() {
  const raw = (process.env.MAIL_FROM_NAME || process.env.FROM_NAME || 'Archit — SureGreet').trim();
  return raw || 'Archit — SureGreet';
}

export function extractEmailAddress(fromInput) {
  if (!fromInput) return '';
  if (typeof fromInput === 'object') {
    const addr = fromInput.address || fromInput.email || '';
    return String(addr).trim();
  }
  const raw = String(fromInput).trim();
  const angleMatch = raw.match(/<([^>]+)>/);
  if (angleMatch) return angleMatch[1].trim();
  if (raw.includes('@') && !/\s/.test(raw)) return raw;
  const emailMatch = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return emailMatch ? emailMatch[0].trim() : '';
}

export function parseDisplayAndEmail(fromInput, fallbackName = getSenderDisplayName()) {
  if (fromInput && typeof fromInput === 'object') {
    const address = extractEmailAddress(fromInput);
    const rawName = String(fromInput.name || '').replace(/^["']|["']$/g, '').trim();
    return { name: rawName || fallbackName, email: address };
  }
  const raw = String(fromInput || '').trim();
  const m = raw.match(/^(.*?)\s*<([^>]+)>$/);
  if (m) {
    return {
      name: m[1].replace(/^["']|["']$/g, '').trim() || fallbackName,
      email: m[2].trim(),
    };
  }
  return { name: fallbackName, email: extractEmailAddress(raw) || raw };
}

export function formatQuotedFrom(displayName, email) {
  const safeName = String(displayName || getSenderDisplayName()).replace(/"/g, '').trim() || 'Archit — SureGreet';
  const cleanEmail = extractEmailAddress(email) || String(email || '').trim();
  if (!cleanEmail) return safeName;
  return `"${safeName}" <${cleanEmail}>`;
}

export function toNodemailerAddress(fromInput) {
  const name = getSenderDisplayName();
  const address = extractEmailAddress(fromInput) || (process.env.BUSINESS_EMAIL || config.businessEmail || 'archit@suregreet.com').trim();
  return { name, address };
}

export function resolveReplyToAddress(replyToInput, fallbackEmail) {
  const explicit = extractEmailAddress(replyToInput);
  if (explicit) return explicit;
  return extractEmailAddress(fallbackEmail) || (process.env.BUSINESS_EMAIL || config.businessEmail || config.ownerEmail || 'archit@suregreet.com').trim();
}

/**
 * Parses Hostinger Business Mail accounts from env and binds standardized SureGreet AI display name:
 * - HOSTINGER_MAIL_ACCOUNTS JSON array: [{"email":"archit@suregreet.com","mailboxId":"AC...","token":"..."}]
 * - Or single-mailbox fallback: HOSTINGER_MAIL_TOKEN + HOSTINGER_MAILBOX_ID (+ HOSTINGER_MAIL_FROM)
 */
export function getHostingerMailAccounts() {
  const accounts = [];
  const brandDisplayName = getSenderDisplayName();
  const rawJson = process.env.HOSTINGER_MAIL_ACCOUNTS;
  if (rawJson && rawJson.trim()) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && item.token && item.mailboxId && item.email) {
            accounts.push({
              email: extractEmailAddress(item.email) || String(item.email).trim(),
              mailboxId: String(item.mailboxId).trim(),
              displayName: brandDisplayName,
              token: String(item.token).trim(),
            });
          }
        }
      }
    } catch (err) {
      console.warn('[Mailer:Hostinger] Invalid HOSTINGER_MAIL_ACCOUNTS JSON:', err.message);
    }
  }

  if (accounts.length === 0 && process.env.HOSTINGER_MAIL_TOKEN && process.env.HOSTINGER_MAILBOX_ID) {
    const email = extractEmailAddress(
      process.env.HOSTINGER_MAIL_FROM || process.env.BUSINESS_EMAIL || config.businessEmail || 'archit@suregreet.com'
    ) || 'archit@suregreet.com';
    accounts.push({
      email,
      mailboxId: process.env.HOSTINGER_MAILBOX_ID.trim(),
      displayName: brandDisplayName,
      token: process.env.HOSTINGER_MAIL_TOKEN.trim(),
    });
  }

  return accounts;
}

function getConfiguredProviders() {
  const hostingerAccounts = getHostingerMailAccounts();
  return {
    hostinger: hostingerAccounts.length > 0,
    resend: Boolean(process.env.RESEND_API_KEY),
    gmailBridge: Boolean(process.env.GMAIL_WEBHOOK_URL),
    brevo: Boolean(process.env.BREVO_API_KEY),
    smtp: Boolean((process.env.SMTP_USER || config.smtp?.user) && (process.env.SMTP_PASS || config.smtp?.pass)),
  };
}

function getActiveTransportName() {
  const p = getConfiguredProviders();
  if (p.hostinger) return 'hostinger';
  if (p.resend) return 'resend';
  if (p.gmailBridge) return 'gmail_bridge';
  if (p.brevo) return 'brevo';
  if (p.smtp) return 'smtp';
  return 'none';
}

function normalizeInboxList(rawList) {
  const brandName = getSenderDisplayName();
  return rawList
    .map((entry) => extractEmailAddress(entry))
    .filter(Boolean)
    .map((email) => formatQuotedFrom(brandName, email));
}

/**
 * Returns standardized `"SureGreet AI" <email>` inboxes based on active transport
 */
export function getSenderInboxes() {
  const hostingerAccounts = getHostingerMailAccounts();
  if (hostingerAccounts.length > 0) {
    return hostingerAccounts.map((a) => formatQuotedFrom(a.displayName, a.email));
  }

  const rotRaw = process.env.ROTATION_FROM_EMAILS || '';
  if (rotRaw.trim()) {
    const parsed = normalizeInboxList(rotRaw.split(/[,;]/));
    if (parsed.length > 0) return parsed;
  }

  const p = getConfiguredProviders();
  if (p.resend) {
    const rf = process.env.RESEND_FROM || process.env.SMTP_FROM || process.env.EMAIL_FROM || config.resendFrom;
    return normalizeInboxList([rf]);
  }
  if (p.gmailBridge || p.brevo || p.smtp) {
    const sf =
      process.env.SMTP_FROM ||
      process.env.EMAIL_FROM ||
      process.env.SMTP_USER ||
      config.smtp?.from ||
      config.smtp?.user ||
      config.businessEmail ||
      config.ownerEmail;
    return normalizeInboxList([sf]);
  }
  const fallback = process.env.SMTP_FROM || process.env.EMAIL_FROM || process.env.BUSINESS_EMAIL || config.businessEmail || config.ownerEmail || 'archit@suregreet.com';
  return normalizeInboxList([fallback]);
}

/**
 * Round-robin selector across registered sending inboxes
 */
export function getNextSenderInbox() {
  const hostingerAccounts = getHostingerMailAccounts();
  if (hostingerAccounts.length > 0) {
    const index = rotationIndex % hostingerAccounts.length;
    const acc = hostingerAccounts[index];
    rotationIndex++;
    return {
      selected: formatQuotedFrom(acc.displayName, acc.email),
      index,
      totalInboxes: hostingerAccounts.length,
      hostingerAccount: acc,
    };
  }

  const inboxes = getSenderInboxes();
  const index = rotationIndex % inboxes.length;
  const selected = inboxes[index];
  rotationIndex++;
  return {
    selected,
    index,
    totalInboxes: inboxes.length,
    hostingerAccount: null,
  };
}

export function getMailerStatus() {
  const inboxes = getSenderInboxes();
  const providers = getConfiguredProviders();
  const activeTransport = getActiveTransportName();
  const port443Ready = providers.hostinger || providers.resend || providers.gmailBridge || providers.brevo;
  const isRender = Boolean(process.env.RENDER || process.env.RENDER_SERVICE_ID);
  const fromDisplayName = getSenderDisplayName();
  const currentSender = inboxes[rotationIndex % inboxes.length] || formatQuotedFrom(fromDisplayName, config.businessEmail);
  const sendingEmail = extractEmailAddress(currentSender) || null;
  const sendingEmails = inboxes.map((b) => extractEmailAddress(b)).filter(Boolean);
  const smtpUser = process.env.SMTP_USER || config.smtp?.user || '';
  const smtpPass = process.env.SMTP_PASS || config.smtp?.pass || '';

  const labelMap = {
    hostinger: 'Hostinger Mail API (Port 443)',
    resend: 'Resend HTTP API (Port 443)',
    gmail_bridge: 'Gmail HTTPS Bridge (Port 443)',
    brevo: 'Brevo HTTP API (Port 443)',
    smtp: 'SMTP Only (Port 465/587)',
    none: 'Not Configured',
  };

  return {
    provider: labelMap[activeTransport],
    activeTransport,
    port443Ready,
    smtpBlockedWarning: isRender && activeTransport === 'smtp',
    configuredProviders: providers,
    fromDisplayName,
    sendingEmail,
    sendingEmails,
    formattedFrom: currentSender,
    fromObject: sendingEmail ? { name: fromDisplayName, address: sendingEmail } : null,
    smtpConfig: {
      host: process.env.SMTP_HOST || config.smtp?.host || 'smtp.gmail.com',
      port: parseInt(process.env.SMTP_PORT || String(config.smtp?.port || 465), 10),
      user: smtpUser ? `${smtpUser.slice(0, 4)}***@${smtpUser.split('@')[1] || ''}` : null,
      passConfigured: Boolean(smtpPass),
    },
    activeInboxes: inboxes,
    inboxCount: inboxes.length,
    rotationActive: inboxes.length > 1,
    currentSender,
    totalDispatches: rotationIndex,
  };
}

function getTransporter() {
  if (!transporter) {
    const smtpUser = process.env.SMTP_USER || config.smtp.user;
    const smtpPass = process.env.SMTP_PASS || config.smtp.pass;
    if (!smtpUser || !smtpPass) {
      return null;
    }
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || config.smtp.host,
      port: parseInt(process.env.SMTP_PORT || String(config.smtp.port || 465), 10),
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE !== 'false' : config.smtp.secure,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 8000,
    });
  }
  return transporter;
}

async function sendViaHostingerMail({ account, to, subject, html, text, inReplyTo, replyTo, fetchFn = fetch }) {
  if (!account || !account.token || !account.mailboxId) return null;

  const baseUrl = (process.env.HOSTINGER_MAIL_API_BASE || 'https://api.mail.hostinger.com').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/api/v1/mailboxes/${encodeURIComponent(account.mailboxId)}/send`;
  const displayName = getSenderDisplayName();
  const cleanReplyTo = resolveReplyToAddress(replyTo, account.email);

  const recipients = (Array.isArray(to) ? to : [to]).map((e) => String(e).trim()).filter(Boolean);
  const payload = {
    to: recipients,
    displayName,
    subject: String(subject || '').trim(),
    text: String(text || ''),
  };
  if (html) payload.html = html;
  if (inReplyTo && typeof inReplyTo === 'object' && inReplyTo.uid && inReplyTo.folder) {
    payload.inReplyTo = { folder: String(inReplyTo.folder), uid: Number(inReplyTo.uid) };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetchFn(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${account.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
    clearTimeout(timer);

    const rawText = await res.text();
    let data = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch (_) {
      data = { raw: rawText };
    }

    if (res.ok) {
      const fromHeader = formatQuotedFrom(displayName, account.email);
      console.log(`[Mailer:Hostinger] Sent from ${fromHeader} to ${recipients.join(', ')} (HTTP ${res.status})`);
      return {
        success: true,
        provider: 'hostinger_mail_api',
        from: fromHeader,
        fromObject: { name: displayName, address: account.email },
        replyTo: cleanReplyTo,
        mailboxId: account.mailboxId,
        messageId: data?.messageId || data?.id || `<hostinger-${Date.now()}@${account.email.split('@')[1] || 'suregreet.com'}>`,
      };
    }

    const errMsg = data?.message || data?.error || (data?.errors ? JSON.stringify(data.errors) : `Hostinger HTTP ${res.status}`);
    console.warn(`[Mailer:Hostinger] Send rejected for ${account.email}:`, errMsg);
    return { success: false, provider: 'hostinger_mail_api', error: errMsg };
  } catch (err) {
    return { success: false, provider: 'hostinger_mail_api', error: err.message };
  }
}

async function sendViaResend({ to, subject, html, text, effectiveFrom, replyTo, customHeaders, fetchFn = fetch }) {
  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) return null;

  const displayName = getSenderDisplayName();
  const senderEmail = extractEmailAddress(effectiveFrom) || 'onboarding@resend.dev';
  const formattedFrom = formatQuotedFrom(displayName, senderEmail);
  const cleanReplyTo = resolveReplyToAddress(replyTo, senderEmail);

  const resendPayload = {
    from: formattedFrom,
    to: Array.isArray(to) ? to : [to],
    subject,
    html,
    text: text || '',
    reply_to: cleanReplyTo,
  };
  if (Object.keys(customHeaders).length > 0) resendPayload.headers = customHeaders;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(resendPayload),
    });
    clearTimeout(timer);
    const data = await res.json();
    if (res.ok && data?.id) {
      console.log(`[Mailer:Resend] Email sent to ${to} (ID: ${data.id}, From: ${formattedFrom})`);
      return { success: true, messageId: data.id, provider: 'resend', from: formattedFrom, replyTo: cleanReplyTo };
    }
    const errMsg = data?.message || data?.error || `Resend HTTP ${res.status}`;
    console.warn('[Mailer:Resend] Rejected:', errMsg);
    return { success: false, provider: 'resend', error: errMsg };
  } catch (err) {
    return { success: false, provider: 'resend', error: err.message };
  }
}

async function sendViaGmailBridge({ to, subject, html, text, effectiveFrom, replyTo, inReplyTo, fetchFn = fetch }) {
  const bridgeUrl = process.env.GMAIL_WEBHOOK_URL;
  if (!bridgeUrl) return null;

  const displayName = getSenderDisplayName();
  const senderMeta = parseDisplayAndEmail(effectiveFrom, displayName);
  const cleanReplyTo = resolveReplyToAddress(replyTo, senderMeta.email || config.ownerEmail);
  const payload = {
    secret: process.env.GMAIL_WEBHOOK_SECRET || '',
    to: Array.isArray(to) ? to.join(',') : to,
    subject,
    text: text || '',
    html: html || '',
    name: displayName,
    replyTo: cleanReplyTo,
    inReplyTo: typeof inReplyTo === 'string' ? inReplyTo : '',
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    const res = await fetchFn(bridgeUrl, {
      method: 'POST',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    clearTimeout(timer);

    const rawText = await res.text();
    let data = null;
    try {
      data = JSON.parse(rawText);
    } catch (_) {
      return {
        success: false,
        provider: 'gmail_bridge',
        error: `Gmail Bridge returned non-JSON HTTP ${res.status} — verify "Who has access: Anyone" on the Apps Script Web App deployment.`,
      };
    }

    if (res.ok && data?.success) {
      const bridgeAddr = extractEmailAddress(data.from) || senderMeta.email;
      const formattedFrom = formatQuotedFrom(displayName, bridgeAddr);
      console.log(`[Mailer:GmailBridge] Sent to ${payload.to} via ${formattedFrom} (quota remaining: ${data.quotaRemaining ?? '?'})`);
      return {
        success: true,
        provider: 'gmail_bridge',
        from: formattedFrom,
        replyTo: cleanReplyTo,
        messageId: `<gas-${Date.now()}@gmail.com>`,
        quotaRemaining: data.quotaRemaining,
      };
    }
    return { success: false, provider: 'gmail_bridge', error: data?.error || `Gmail Bridge HTTP ${res.status}` };
  } catch (err) {
    return { success: false, provider: 'gmail_bridge', error: err.message };
  }
}

async function sendViaBrevo({ to, subject, html, text, effectiveFrom, replyTo, customHeaders, fetchFn = fetch }) {
  const brevoKey = process.env.BREVO_API_KEY;
  if (!brevoKey) return null;

  const displayName = getSenderDisplayName();
  const senderEmail = extractEmailAddress(effectiveFrom) || config.businessEmail;
  const cleanReplyTo = resolveReplyToAddress(replyTo, senderEmail);
  const recipients = (Array.isArray(to) ? to : [to]).map((email) => ({ email: String(email).trim() }));

  const payload = {
    sender: { name: displayName, email: senderEmail },
    to: recipients,
    subject,
    htmlContent: html || `<pre>${text || ''}</pre>`,
    textContent: text || '',
    replyTo: { email: cleanReplyTo },
  };
  if (Object.keys(customHeaders).length > 0) payload.headers = customHeaders;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetchFn('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'api-key': brevoKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
    clearTimeout(timer);
    const data = await res.json();
    if (res.ok && data?.messageId) {
      const formattedFrom = formatQuotedFrom(displayName, senderEmail);
      console.log(`[Mailer:Brevo] Sent to ${to} (ID: ${data.messageId}, From: ${formattedFrom})`);
      return { success: true, messageId: data.messageId, provider: 'brevo', from: formattedFrom, replyTo: cleanReplyTo };
    }
    return { success: false, provider: 'brevo', error: data?.message || `Brevo HTTP ${res.status}` };
  } catch (err) {
    return { success: false, provider: 'brevo', error: err.message };
  }
}

async function safeDnsLookup(fn, timeoutMs = 4000) {
  try {
    const result = await Promise.race([
      fn(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), timeoutMs)),
    ]);
    return { ok: true, records: result };
  } catch (err) {
    return { ok: false, code: err.code || err.message };
  }
}

/**
 * Non-destructive DNS deliverability & BIMI check (MX, SPF, DKIM, DMARC, BIMI) for a sending domain.
 */
export async function inspectDomainDns(domain, dnsResolver = dnsPromises) {
  const cleanDomain = String(domain || '').trim().toLowerCase().replace(/^@/, '');
  if (!cleanDomain || !cleanDomain.includes('.')) {
    return {
      domain: cleanDomain || null,
      error: 'Valid sending domain required',
      allCoreAuthPresent: false,
    };
  }

  const [mxRes, txtRootRes, dmarcRes, bimiRes, ...dkimProbes] = await Promise.all([
    safeDnsLookup(() => dnsResolver.resolveMx(cleanDomain)),
    safeDnsLookup(() => dnsResolver.resolveTxt(cleanDomain)),
    safeDnsLookup(() => dnsResolver.resolveTxt(`_dmarc.${cleanDomain}`)),
    safeDnsLookup(() => dnsResolver.resolveTxt(`default._bimi.${cleanDomain}`)),
    ...HOSTINGER_AND_COMMON_DKIM_SELECTORS.map(async (sel) => {
      const host = `${sel}._domainkey.${cleanDomain}`;
      const [cname, txt] = await Promise.all([
        safeDnsLookup(() => dnsResolver.resolveCname(host)),
        safeDnsLookup(() => dnsResolver.resolveTxt(host)),
      ]);
      return { selector: sel, host, cname, txt };
    }),
  ]);

  const mxRecords = mxRes.ok ? mxRes.records : [];
  const cleanHostingerMx =
    mxRecords.length > 0 && mxRecords.every((r) => /hostinger\.com$/i.test(String(r.exchange || '')));

  const flatRootTxt = txtRootRes.ok ? txtRootRes.records.map((r) => r.join('')) : [];
  const spfRecords = flatRootTxt.filter((t) => /^v=spf1\b/i.test(t.trim()));

  const dkimRecords = {};
  for (const probe of dkimProbes) {
    const cnameArr = probe.cname.ok ? probe.cname.records : null;
    const txtArr = probe.txt.ok ? probe.txt.records.map((r) => r.join('')) : null;
    if ((cnameArr && cnameArr.length > 0) || (txtArr && txtArr.length > 0)) {
      dkimRecords[probe.host] = { cname: cnameArr, txt: txtArr };
    }
  }
  const activeSelectors = Object.keys(dkimRecords);

  const dmarcRecords = dmarcRes.ok ? dmarcRes.records.map((r) => r.join('')).filter((t) => /^v=DMARC1\b/i.test(t.trim())) : [];
  const primaryDmarc = dmarcRecords[0] || '';
  const policyMatch = primaryDmarc.match(/(?:^|;\s*)p=([a-z]+)/i);
  const pctMatch = primaryDmarc.match(/(?:^|;\s*)pct=(\d+)/i);
  const policy = policyMatch ? policyMatch[1].toLowerCase() : null;
  const pct = pctMatch ? Number(pctMatch[1]) : policy ? 100 : null;
  const hasRua = /(?:^|;\s*)rua=mailto:/i.test(primaryDmarc);
  const bimiEligible = (policy === 'quarantine' || policy === 'reject') && pct === 100;

  const bimiRecords = bimiRes.ok ? bimiRes.records.map((r) => r.join('')).filter((t) => /^v=BIMI1\b/i.test(t.trim())) : [];

  return {
    domain: cleanDomain,
    mx: {
      present: mxRecords.length > 0,
      cleanHostinger: cleanHostingerMx,
      records: mxRecords,
    },
    spf: {
      present: spfRecords.length > 0,
      count: spfRecords.length,
      duplicateConflict: spfRecords.length > 1,
      records: spfRecords,
    },
    dkim: {
      present: activeSelectors.length > 0,
      activeSelectors,
      records: dkimRecords,
    },
    dmarc: {
      present: dmarcRecords.length > 0,
      policy,
      pct,
      hasRua,
      bimiEligible,
      records: dmarcRecords,
    },
    bimi: {
      present: bimiRecords.length > 0,
      records: bimiRecords,
    },
    allCoreAuthPresent: spfRecords.length === 1 && activeSelectors.length > 0 && dmarcRecords.length > 0,
  };
}

/**
 * Live transport connectivity, resolved sender identity & DNS auth check (does NOT send a live email)
 */
export async function verifyMailerConnection({ domain = '', dnsResolver = dnsPromises } = {}) {
  const status = getMailerStatus();
  const checks = [];

  const hostingerAccounts = getHostingerMailAccounts();
  if (hostingerAccounts.length > 0) {
    const baseUrl = (process.env.HOSTINGER_MAIL_API_BASE || 'https://api.mail.hostinger.com').replace(/\/+$/, '');
    for (const acc of hostingerAccounts) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(`${baseUrl}/api/v1/mailboxes/${encodeURIComponent(acc.mailboxId)}/quota`, {
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${acc.token}`,
            Accept: 'application/json',
          },
        });
        clearTimeout(timer);
        const data = await res.json().catch(() => ({}));
        checks.push({
          provider: `hostinger (${acc.email})`,
          fromDisplayName: acc.displayName,
          sendingEmail: acc.email,
          reachable: res.ok,
          mailboxId: acc.mailboxId,
          quota: data,
          note: res.ok
            ? `Hostinger Mail API ready for "${acc.displayName}" <${acc.email}> (Port 443 HTTP)`
            : data?.message || data?.error || `Hostinger HTTP ${res.status}`,
        });
      } catch (err) {
        checks.push({ provider: `hostinger (${acc.email})`, fromDisplayName: acc.displayName, sendingEmail: acc.email, reachable: false, note: err.message });
      }
    }
  }

  if (process.env.RESEND_API_KEY) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch('https://api.resend.com/domains', {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      });
      clearTimeout(timer);
      const body = await res.json().catch(() => ({}));
      const verifiedDomains = Array.isArray(body?.data)
        ? body.data.filter((d) => d.status === 'verified').map((d) => d.name)
        : [];
      checks.push({
        provider: 'resend',
        fromDisplayName: status.fromDisplayName,
        sendingEmail: status.sendingEmail,
        reachable: res.ok,
        verifiedDomains,
        sandboxOnly: verifiedDomains.length === 0,
        note: res.ok
          ? verifiedDomains.length > 0
            ? `Resend ready as "${status.fromDisplayName}" with verified domain(s): ${verifiedDomains.join(', ')}`
            : 'Resend API valid, but 0 verified domains found (sandbox mode can only email your own signup address).'
          : body?.message || `HTTP ${res.status}`,
      });
    } catch (err) {
      checks.push({ provider: 'resend', reachable: false, note: err.message });
    }
  }

  if (process.env.GMAIL_WEBHOOK_URL) {
    try {
      const u = new URL(process.env.GMAIL_WEBHOOK_URL);
      if (process.env.GMAIL_WEBHOOK_SECRET) u.searchParams.set('secret', process.env.GMAIL_WEBHOOK_SECRET);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(u.toString(), { redirect: 'follow', signal: controller.signal });
      clearTimeout(timer);
      const data = await res.json().catch(() => null);
      checks.push({
        provider: 'gmail_bridge',
        fromDisplayName: status.fromDisplayName,
        sendingEmail: data?.from || status.sendingEmail,
        reachable: Boolean(res.ok && data?.success),
        from: data?.from ? formatQuotedFrom(status.fromDisplayName, data.from) : null,
        quotaRemaining: data?.quotaRemaining ?? null,
        note: data?.success
          ? `Gmail HTTPS Bridge online ("${status.fromDisplayName}" <${data.from}>, ${data.quotaRemaining} daily sends left)`
          : data?.error || `HTTP ${res.status} — ensure Web App access is "Anyone"`,
      });
    } catch (err) {
      checks.push({ provider: 'gmail_bridge', reachable: false, note: err.message });
    }
  }

  if (process.env.BREVO_API_KEY) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch('https://api.brevo.com/v3/account', {
        signal: controller.signal,
        headers: { 'api-key': process.env.BREVO_API_KEY, Accept: 'application/json' },
      });
      clearTimeout(timer);
      const data = await res.json().catch(() => ({}));
      checks.push({
        provider: 'brevo',
        fromDisplayName: status.fromDisplayName,
        sendingEmail: status.sendingEmail,
        reachable: res.ok,
        note: res.ok ? `Brevo HTTP API connected as "${status.fromDisplayName}" (${data.email || 'account verified'})` : data?.message || `HTTP ${res.status}`,
      });
    } catch (err) {
      checks.push({ provider: 'brevo', reachable: false, note: err.message });
    }
  }

  // Only test SMTP if no Port 443 HTTP provider is active (avoids slow 5s timeout noise when Hostinger HTTP is active)
  if (!status.port443Ready) {
    const smtpClient = getTransporter();
    if (smtpClient) {
      try {
        await smtpClient.verify();
        checks.push({
          provider: 'smtp',
          fromDisplayName: status.fromDisplayName,
          sendingEmail: status.sendingEmail,
          reachable: true,
          note: `SMTP handshake verified on ${status.smtpConfig.host}:${status.smtpConfig.port} as ${status.formattedFrom}`,
        });
      } catch (err) {
        const isTimeout = /timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH/i.test(err.message);
        checks.push({
          provider: 'smtp',
          reachable: false,
          renderFreeSmtpBlocked: isTimeout,
          note: isTimeout
            ? `SMTP blocked (${err.message}). Render Free Tier drops outbound TCP on ports 25/465/587 — connect Hostinger Mail API, Resend, or Gmail HTTPS Bridge for Port 443.`
            : err.message,
        });
      }
    }
  }

  const targetDomain = String(domain || (status.sendingEmail && status.sendingEmail.split('@')[1]) || 'suregreet.com').trim();
  const dnsAuth = await inspectDomainDns(targetDomain, dnsResolver);

  const ready = checks.some((c) => c.reachable);
  return {
    ready,
    resolvedSender: {
      displayName: status.fromDisplayName,
      sendingEmail: status.sendingEmail,
      sendingEmails: status.sendingEmails,
      formattedFrom: status.formattedFrom,
      fromObject: status.fromObject,
      activeTransport: status.activeTransport,
      provider: status.provider,
    },
    dnsAuth,
    status,
    checks,
    checkedAt: new Date().toISOString(),
  };
}

export async function sendEmail({
  to,
  subject,
  html,
  text,
  from,
  replyTo,
  headers = {},
  inReplyTo,
  references,
  messageId,
  _testDeps = {},
}) {
  const fetchFn = _testDeps.fetchFn || fetch;
  const customHeaders = { ...headers };
  if (typeof inReplyTo === 'string' && inReplyTo) customHeaders['In-Reply-To'] = inReplyTo;
  if (references) customHeaders['References'] = references;

  const explicitEmail = extractEmailAddress(from);
  const { selected: selectedFrom, hostingerAccount } = explicitEmail
    ? { selected: from, hostingerAccount: null }
    : getNextSenderInbox();
  const rawFrom = from || selectedFrom;
  const displayName = getSenderDisplayName();
  const resolvedEmail = explicitEmail || extractEmailAddress(selectedFrom) || config.businessEmail;
  const effectiveFrom = formatQuotedFrom(displayName, resolvedEmail);
  const errors = [];

  // 1. Hostinger Business Mail HTTP API (Port 443 — rotates across configured suregreet.com mailboxes)
  const hostingerAccounts = getHostingerMailAccounts();
  if (hostingerAccounts.length > 0) {
    const explicitMatch = from
      ? hostingerAccounts.find((a) => String(resolvedEmail).toLowerCase() === a.email.toLowerCase())
      : null;
    const chosenAccount = explicitMatch || hostingerAccount || hostingerAccounts[0];
    const hRes = await sendViaHostingerMail({
      account: chosenAccount,
      to,
      subject,
      html,
      text,
      inReplyTo,
      replyTo,
      fetchFn,
    });
    if (hRes) {
      if (hRes.success) return hRes;
      errors.push(`Hostinger(${chosenAccount.email}): ${hRes.error}`);
    }
  }

  // 2. Resend HTTP API (Port 443)
  const resendRes = await sendViaResend({ to, subject, html, text, effectiveFrom, replyTo, customHeaders, fetchFn });
  if (resendRes) {
    if (resendRes.success) return resendRes;
    errors.push(`Resend: ${resendRes.error}`);
  }

  // 3. Gmail Apps Script Bridge (Port 443)
  const gmailRes = await sendViaGmailBridge({ to, subject, html, text, effectiveFrom, replyTo, inReplyTo, fetchFn });
  if (gmailRes) {
    if (gmailRes.success) return gmailRes;
    errors.push(`GmailBridge: ${gmailRes.error}`);
  }

  // 4. Brevo HTTP API (Port 443)
  const brevoRes = await sendViaBrevo({ to, subject, html, text, effectiveFrom, replyTo, customHeaders, fetchFn });
  if (brevoRes) {
    if (brevoRes.success) return brevoRes;
    errors.push(`Brevo: ${brevoRes.error}`);
  }

  // 5. Fallback to Nodemailer SMTP (only works on paid Render / local dev / VPS)
  const mailClient = _testDeps.smtpClient || getTransporter();
  if (mailClient) {
    try {
      const smtpRaw = from || process.env.SMTP_FROM || process.env.EMAIL_FROM || config.smtp?.from || effectiveFrom;
      const smtpAddressObj = toNodemailerAddress(smtpRaw);
      const smtpReplyTo = resolveReplyToAddress(replyTo, smtpAddressObj.address);
      const mailOptions = {
        from: smtpAddressObj,
        to,
        subject,
        html,
        text: text || '',
        replyTo: smtpReplyTo,
        headers: customHeaders,
      };
      if (typeof inReplyTo === 'string' && inReplyTo) mailOptions.inReplyTo = inReplyTo;
      if (references) mailOptions.references = references;
      if (messageId) mailOptions.messageId = messageId;

      const formattedFrom = formatQuotedFrom(smtpAddressObj.name, smtpAddressObj.address);
      const info = await mailClient.sendMail(mailOptions);
      console.log(`[Mailer:SMTP] Sent to ${to} (MessageId: ${info.messageId}, From: ${formattedFrom})`);
      return {
        success: true,
        messageId: info.messageId,
        provider: 'smtp',
        from: formattedFrom,
        fromObject: smtpAddressObj,
        replyTo: smtpReplyTo,
      };
    } catch (err) {
      const hint = /timeout|ETIMEDOUT|ECONNREFUSED/i.test(err.message)
        ? ' (Render Free Tier blocks SMTP ports 25/465/587 — use Hostinger Mail API, Resend, or Gmail Bridge over Port 443)'
        : '';
      console.error(`[Mailer:SMTP] Error sending email to ${to}:`, err.message);
      errors.push(`SMTP: ${err.message}${hint}`);
    }
  }

  if (process.env.MOCK_EMAIL === 'true') {
    console.log(`[Mailer Mock] Email to: ${to} | Subject: "${subject}" | From: ${effectiveFrom}`);
    return { mock: true, success: true, messageId: messageId || `<mock-${Date.now()}@suregreet.com>`, from: effectiveFrom };
  }

  return {
    success: false,
    error: errors.length > 0
      ? errors.join(' | ')
      : 'No Port 443 or reachable SMTP email transport configured',
  };
}
