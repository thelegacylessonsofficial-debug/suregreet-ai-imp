/**
 * SureGreet AI — Per-Prospect 4-Stage Customizable Email Sequence Service
 *
 * Manages independently customizable and approval-gated email stages (1–4)
 * persisted safely inside `prospect.qual_breakdown.email_stages` with zero
 * breaking DB schema migrations.
 */

import { formatSalutation, getShortBusinessName, getUnsubscribeUrl } from '../templates/outreachTemplates.js';

export const STAGE_NUMBERS = [1, 2, 3, 4];
export const STAGE_STATUSES = ['draft', 'approved', 'sent', 'skipped'];

export const STAGE_METADATA = {
  1: {
    step: 1,
    title: 'Stage 1 · Initial Outreach',
    timing: 'Day 0',
    defaultDelayDays: 0,
    defaultRole: 'First personalized touch based on website/GMB leak',
  },
  2: {
    step: 2,
    title: 'Stage 2 · Follow-Up',
    timing: '+2 Biz Days',
    defaultDelayDays: 2,
    defaultRole: 'Short personalized follow-up on missed calls & scheduling',
  },
  3: {
    step: 3,
    title: 'Stage 3 · Value & Math',
    timing: '+3 Biz Days',
    defaultDelayDays: 3,
    defaultRole: 'Job-value leak breakdown + zero-risk test offer',
  },
  4: {
    step: 4,
    title: 'Stage 4 · Final Follow-Up',
    timing: '+3 Biz Days',
    defaultDelayDays: 3,
    defaultRole: 'Polite closing note leaving the door open',
  },
};

export function formatDelayTimingLabel(stepNum, delayDays) {
  if (Number(stepNum) === 1) return 'Day 0 (Manual / Queue)';
  const d = Number.isFinite(Number(delayDays)) ? Number(delayDays) : STAGE_METADATA[stepNum]?.defaultDelayDays ?? 2;
  if (d === 0) return '+0 Days (Same-Day Test)';
  return `+${d} Biz Day${d === 1 ? '' : 's'}`;
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Return true if an email address is syntactically valid and not a synthetic/placeholder address.
 */
export function isSendableEmail(email = '') {
  const cleaned = String(email || '').trim().toLowerCase();
  if (!cleaned || !SIMPLE_EMAIL_RE.test(cleaned)) return false;
  if (/^(?:noemail|no-email|pending[-_.]|unknown|example|johndoe|janedoe|test|your|name|sample|demo|nobody)@/i.test(cleaned)) {
    return false;
  }
  if (/(?:no-website\.invalid|example\.com|email\.com)$/i.test(cleaned)) return false;
  return true;
}

/**
 * Detect whether an owner/prospect name is missing or a scraped placeholder like "Owner / Operations Lead" or "Johndoe".
 */
export function isPlaceholderOwnerName(ownerName = '', businessName = '') {
  const raw = String(ownerName || '').trim();
  if (!raw) return true;
  if (
    /^(doctor|owner|founder|director|medical director|operations lead|operations manager|manager|admin|team|info|johndoe|janedoe|unknown|test)\b/i.test(
      raw
    ) ||
    raw.includes('Medical Director') ||
    raw.includes('Operations Lead') ||
    raw.includes('Operations Manager') ||
    raw.toLowerCase().startsWith('owner')
  ) {
    return true;
  }
  const stripped = raw.replace(/\s*\(owner(?:\s+contact)?\)\s*$/i, '').trim().toLowerCase();
  if (!stripped || /^(?:johndoe|janedoe|unknown|owner|admin|office|info|contact|service|sales|dispatch)$/.test(stripped)) {
    return true;
  }
  const bizSlug = String(businessName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ownerSlug = stripped.replace(/[^a-z0-9]/g, '');
  if (bizSlug && ownerSlug && ownerSlug.length >= 5 && (bizSlug.startsWith(ownerSlug) || ownerSlug.startsWith(bizSlug.slice(0, 8)))) {
    return true;
  }
  return false;
}

/**
 * Strip footer opt-out / signature divider when loading a clean editable body string.
 */
export function stripFooterForEditor(rawText = '') {
  return String(rawText || '')
    .split(/\n--\n/)[0]
    .split('\n\n--\n')[0]
    .trim();
}

/**
 * Summarize verified audit & leak signals into a concise human brief string for the prospect.
 */
export function buildProspectBrief(prospect = {}) {
  const qb = prospect.qual_breakdown && typeof prospect.qual_breakdown === 'object' ? prospect.qual_breakdown : {};
  const bd = qb.breakdown || {};
  const parts = [];

  if (prospect.qual_score !== null && prospect.qual_score !== undefined) {
    parts.push(`Score ${prospect.qual_score}/100 (${prospect.qual_grade || 'N/A'})`);
  }
  if (prospect.review_count) {
    parts.push(`${prospect.google_rating || '4.8'}★ (${prospect.review_count} reviews)`);
  }
  if (bd.painSignals?.subScores?.closedHours > 0) parts.push('Closed evenings/weekends');
  if (bd.painSignals?.subScores?.staticForm > 0) parts.push('Static contact form leak');
  if (bd.painSignals?.subScores?.reviewComplaints > 0) parts.push('Callback/voicemail complaints in reviews');
  if (bd.paidAndSeasonal?.subScores?.adSpend > 0) parts.push('Active ads/pixel detected');
  if (qb.schedulingStack?.stackName) parts.push(`Stack: ${qb.schedulingStack.stackName}`);

  const observation = String(prospect.specific_observation || '').trim();
  if (observation) {
    parts.push(observation);
  }

  return {
    summary: parts.filter(Boolean).join(' • ') || 'Verified US service business prospect',
    observation: observation || inferObservationFromBreakdown(prospect),
    signals: {
      closedHours: Boolean(bd.painSignals?.subScores?.closedHours > 0),
      staticForm: Boolean(bd.painSignals?.subScores?.staticForm > 0),
      adSpend: Boolean(bd.paidAndSeasonal?.subScores?.adSpend > 0),
      reviewComplaints: Boolean(bd.painSignals?.subScores?.reviewComplaints > 0),
      stackName: qb.schedulingStack?.stackName || '',
    },
  };
}

function inferObservationFromBreakdown(prospect = {}) {
  const qb = prospect.qual_breakdown && typeof prospect.qual_breakdown === 'object' ? prospect.qual_breakdown : {};
  const bd = qb.breakdown || {};
  const closedHours = Boolean(bd.painSignals?.subScores?.closedHours > 0);
  const staticForm = Boolean(bd.painSignals?.subScores?.staticForm > 0);
  const adSpend = Boolean(bd.paidAndSeasonal?.subScores?.adSpend > 0);
  const city = String(prospect.city || 'your area').trim();
  const niche = String(prospect.niche || 'service').toLowerCase();
  const tradeLabel = niche === 'plumbing' ? 'plumbing' : niche === 'roofing' ? 'roofing' : niche === 'electrical' ? 'electrical' : 'HVAC';

  if (closedHours && adSpend && staticForm) {
    return `Noticed you are investing in ${tradeLabel} ads around ${city} while after-hours inquiries currently hit a contact form or closed office hours.`;
  }
  if (closedHours) {
    return `Saw ${getShortBusinessName(prospect.clinic_name) || 'your team'} closes evenings/weekends around ${city}, which leaves after-hours ${tradeLabel} requests waiting until Monday/next morning.`;
  }
  if (staticForm) {
    return `Checked your site in ${city} and noticed incoming ${tradeLabel} requests go into a static contact form instead of immediate booking or call pickup.`;
  }
  if (adSpend) {
    return `Saw your paid ads running in ${city} for emergency ${tradeLabel} work, where unanswered evening/weekend calls typically go straight to the next listing.`;
  }
  return `Checked your ${tradeLabel} setup in ${city} and noticed inbound after-hours inquiries could be captured and booked automatically instead of waiting on callbacks.`;
}

function getTicketEstimateByNiche(niche = 'hvac') {
  const n = String(niche || '').toLowerCase();
  if (n === 'plumbing') return { serviceLabel: 'emergency plumbing/water heater call', ticket: '$1,200+' };
  if (n === 'roofing') return { serviceLabel: 'roof repair or replacement inquiry', ticket: '$4,500+' };
  if (n === 'electrical') return { serviceLabel: 'panel or urgent electrical call', ticket: '$1,500+' };
  if (n === 'medspa') return { serviceLabel: 'high-ticket treatment consultation', ticket: '$1,500+' };
  return { serviceLabel: 'emergency HVAC repair/replacement call', ticket: '$2,000+' };
}

/**
 * Replace the opening salutation line cleanly on a message body without erasing custom copy.
 */
export function updateGreetingInBody(body = '', salutation = 'there') {
  const cleaned = String(body || '');
  const nextGreeting = `Hey ${salutation},`;
  if (/^(?:Hey|Hi|Hello)\s+[^,\n]+,/i.test(cleaned)) {
    return cleaned.replace(/^(?:Hey|Hi|Hello)\s+[^,\n]+,/i, nextGreeting);
  }
  return cleaned ? `${nextGreeting}\n\n${cleaned}` : nextGreeting;
}

/**
 * Generate default 4-stage personalized draft sequence tailored per prospect's name,
 * business name, city, trade, and audit brief.
 */
export function generatePersonalizedStages(prospect = {}, { preserveExistingLegacyDraft = true } = {}) {
  const niche = prospect.niche || 'hvac';
  const businessName = getShortBusinessName(prospect.clinic_name) || prospect.clinic_name || 'your company';
  const salutation = formatSalutation(prospect.doctor_name, prospect.clinic_name, niche);
  const city = prospect.city || 'your area';
  const brief = buildProspectBrief(prospect);
  const { serviceLabel, ticket } = getTicketEstimateByNiche(niche);
  const nowIso = new Date().toISOString();

  const baseSubject = `quick question - ${businessName.toLowerCase()}`;
  const replySubject = `Re: ${baseSubject}`;

  const defaultStep1Body = [
    `Hey ${salutation},`,
    '',
    brief.observation,
    '',
    `When an urgent ${serviceLabel} comes in after hours or while techs are tied up, does someone answer live or does it wait for a callback?`,
    '',
    `I put together a quick voice flow tailored to ${businessName} so callers get answered and booked immediately.`,
    '',
    `Open to a 2-minute look?`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const legacySubject = String(prospect.original_subject || '').trim();
  const legacyBody = stripFooterForEditor(prospect.harvey_draft || '');
  const useLegacyForStep1 = Boolean(preserveExistingLegacyDraft && legacyBody && legacyBody.length > 20);

  const step1Subject = useLegacyForStep1 && legacySubject ? legacySubject : baseSubject;
  const step1Body = useLegacyForStep1 ? legacyBody : defaultStep1Body;
  const threadSubject = `Re: ${step1Subject.replace(/^re:\s*/i, '').trim() || baseSubject}`;

  const stage2Body = [
    `Hey ${salutation},`,
    '',
    `Following up on my note for ${businessName}.`,
    '',
    brief.signals.adSpend
      ? `Since you are already paying for traffic in ${city}, even 1 or 2 missed calls a week quietly leaks paid budget to competitors.`
      : `Even 1 or 2 missed evening or weekend callers in ${city} usually call the very next contractor on Google.`,
    '',
    `Happy to send a quick test number so you can call it yourself and hear how it books for ${businessName}.`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const stage3Body = [
    `Hey ${salutation},`,
    '',
    `Quick numbers for ${businessName}: an average ${serviceLabel} runs ${ticket}. Missing just 2 after-hours jobs a month adds up quickly.`,
    '',
    `We can connect our voice dispatcher alongside your current setup for 14 days so you see real booked jobs before deciding anything.`,
    '',
    `Worth a brief 5-minute chat this week?`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const stage4Body = [
    `Hey ${salutation},`,
    '',
    `Assuming ${businessName} is all set on call handling right now, so I will stop following up here.`,
    '',
    `If missed calls or after-hours overflow ever become a bottleneck in ${city}, feel free to reply anytime.`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const legacySentStep = Number(prospect.current_step || 0);

  const buildStage = (stepNum, subject, body, context) => {
    const alreadySentLegacy = stepNum <= legacySentStep;
    const delayDays = STAGE_METADATA[stepNum].defaultDelayDays;
    return {
      step: stepNum,
      title: STAGE_METADATA[stepNum].title,
      delayDays,
      timing: formatDelayTimingLabel(stepNum, delayDays),
      subject,
      body,
      context,
      status: alreadySentLegacy ? 'sent' : 'draft',
      manualDraftHold: false,
      customized: useLegacyForStep1 && stepNum === 1,
      approvedAt: alreadySentLegacy ? prospect.last_sent_at || nowIso : null,
      sentAt: alreadySentLegacy ? prospect.last_sent_at || nowIso : null,
      sentFrom: '',
      messageId: '',
      updatedAt: nowIso,
    };
  };

  return {
    '1': buildStage(1, step1Subject, step1Body, brief.observation),
    '2': buildStage(2, threadSubject || replySubject, stage2Body, `Follow-up reinforcing ${city} missed-call / ad leakage`),
    '3': buildStage(3, threadSubject || replySubject, stage3Body, `Job-value economics (${ticket} avg ticket) + 14-day trial`),
    '4': buildStage(4, threadSubject || replySubject, stage4Body, 'Polite closing note keeping the door open'),
  };
}

/**
 * Normalize and return all 4 stages for a prospect, seeding defaults for any missing stage.
 */
export function getProspectStages(prospect = {}) {
  const existingMap =
    prospect?.qual_breakdown &&
    typeof prospect.qual_breakdown === 'object' &&
    prospect.qual_breakdown.email_stages &&
    typeof prospect.qual_breakdown.email_stages === 'object'
      ? prospect.qual_breakdown.email_stages
      : null;

  const defaults = generatePersonalizedStages(prospect, { preserveExistingLegacyDraft: true });
  const normalized = {};

  for (const stepNum of STAGE_NUMBERS) {
    const key = String(stepNum);
    const saved = existingMap?.[key];
    const base = defaults[key];
    if (saved && typeof saved === 'object') {
      const validStatus = STAGE_STATUSES.includes(saved.status) ? saved.status : base.status;
      const delayDays =
        stepNum === 1
          ? 0
          : Number.isFinite(Number(saved.delayDays))
          ? Math.max(0, Math.min(30, Math.round(Number(saved.delayDays))))
          : base.delayDays;
      normalized[key] = {
        step: stepNum,
        title: saved.title || base.title,
        delayDays,
        timing: formatDelayTimingLabel(stepNum, delayDays),
        subject: typeof saved.subject === 'string' && saved.subject.trim() ? saved.subject : base.subject,
        body: typeof saved.body === 'string' && saved.body.trim() ? stripFooterForEditor(saved.body) : base.body,
        context: typeof saved.context === 'string' ? saved.context : base.context,
        status: validStatus,
        manualDraftHold: Boolean(saved.manualDraftHold),
        customized: Boolean(saved.customized),
        approvedAt: saved.approvedAt || null,
        sentAt: saved.sentAt || null,
        sentFrom: saved.sentFrom || '',
        messageId: saved.messageId || '',
        updatedAt: saved.updatedAt || base.updatedAt,
      };
    } else {
      normalized[key] = base;
    }
  }

  return normalized;
}

/**
 * Update owner greeting cleanly across all unsent stages without overwriting sent messages.
 */
export function applyOwnerGreetingToStages(stages = {}, ownerName = '', businessName = '', niche = 'hvac') {
  const salutation = formatSalutation(ownerName, businessName, niche);
  const nowIso = new Date().toISOString();
  const next = {};

  for (const stepNum of STAGE_NUMBERS) {
    const key = String(stepNum);
    const st = stages[key];
    if (!st) continue;
    if (st.status === 'sent' || st.status === 'skipped') {
      next[key] = { ...st };
    } else {
      next[key] = {
        ...st,
        body: updateGreetingInBody(st.body, salutation),
        updatedAt: nowIso,
      };
    }
  }
  return next;
}

/**
 * Preserve existing email_stages when another pipeline (e.g., Re-Qualify) updates qual_breakdown.
 */
export function preserveEmailStages(existingQualBreakdown, nextQualBreakdown) {
  const nextObj = nextQualBreakdown && typeof nextQualBreakdown === 'object' ? { ...nextQualBreakdown } : {};
  const existingStages =
    existingQualBreakdown &&
    typeof existingQualBreakdown === 'object' &&
    existingQualBreakdown.email_stages
      ? existingQualBreakdown.email_stages
      : null;

  if (existingStages) {
    nextObj.email_stages = existingStages;
  }
  return nextObj;
}

/**
 * Embed updated stages object safely inside prospect.qual_breakdown JSONB.
 */
export function withUpdatedStagesInQualBreakdown(existingQualBreakdown, nextStages) {
  const qb = existingQualBreakdown && typeof existingQualBreakdown === 'object' ? { ...existingQualBreakdown } : {};
  qb.email_stages = nextStages;
  return qb;
}

/**
 * Return the next unskipped, unsent step number (> currentStep), or null if sequence finished.
 */
export function getNextPendingStep(stages = {}, afterStep = 0) {
  for (const stepNum of STAGE_NUMBERS) {
    if (stepNum <= Number(afterStep || 0)) continue;
    const st = stages[String(stepNum)];
    if (st && st.status !== 'skipped' && st.status !== 'sent') {
      return stepNum;
    }
  }
  return null;
}

/**
 * Build final plain-text and clean HTML payload for a prospect's customizable stage.
 */
export function renderStageEmailPayload(prospect = {}, stepNumber = 1) {
  const step = Number(stepNumber);
  if (!STAGE_NUMBERS.includes(step)) {
    throw new Error(`Invalid stage step number: ${stepNumber}. Must be 1, 2, 3, or 4.`);
  }

  const stages = getProspectStages(prospect);
  const stage = stages[String(step)];
  const unsubUrl = getUnsubscribeUrl(prospect.email);
  const cleanBody = stripFooterForEditor(stage.body);
  const subject = stage.subject.trim();
  const text = `${cleanBody}\n\n--\nOpt out: ${unsubUrl}`;

  const escapeHtml = (str) =>
    String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');

  const paragraphsHtml = cleanBody
    .split(/\n{2,}/)
    .map((p) => `<p style="margin: 0 0 12px 0;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('\n  ');

  const html = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.6; color: #111827; max-width: 540px;">
  ${paragraphsHtml}
  <p style="margin: 16px 0 0 0; font-size: 11px; color: #9ca3af; border-top: 1px solid #e5e7eb; padding-top: 8px;">Opt out: <a href="${escapeHtml(unsubUrl)}" style="color: #9ca3af;">unsubscribe</a></p>
</div>`;

  return {
    step,
    stage,
    subject,
    text,
    html,
    engine: 'custom_stages',
  };
}
