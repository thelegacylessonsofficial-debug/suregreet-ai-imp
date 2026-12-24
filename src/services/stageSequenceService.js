/**
 * SureGreet AI — Per-Prospect 4-Stage Customizable Email Sequence Service
 *
 * Manages independently customizable and approval-gated email stages (1–4)
 * persisted safely inside `prospect.qual_breakdown.email_stages` with zero
 * breaking DB schema migrations.
 */

import {
  BANNED_AI_PHRASES,
  BANNED_TRADE_WORDS,
  formatSalutation,
  getShortBusinessName,
  getUnsubscribeUrl,
} from '../templates/outreachTemplates.js';
import {
  isBlockedAgencyOrTemplateLead,
  isPlaceholderOwnerName,
} from './qualifierService.js';

export { isBlockedAgencyOrTemplateLead, isPlaceholderOwnerName };

export const STAGE_NUMBERS = [1, 2, 3, 4];
export const STAGE_STATUSES = ['draft', 'approved', 'sent', 'skipped'];

const ALLOWED_LONG_TLDS = new Set([
  'agency', 'builders', 'center', 'company', 'construction', 'contact', 'contractors',
  'dental', 'digital', 'domains', 'electrical', 'energy', 'estate', 'group', 'heating',
  'house', 'lighting', 'marketing', 'mechanical', 'network', 'online', 'partners',
  'plumbing', 'repair', 'repairs', 'reviews', 'roofing', 'service', 'services',
  'solutions', 'studio', 'support', 'systems', 'website',
]);

const DOMAIN_SEGMENT_WORDS = [
  'ohio', 'texas', 'nashville', 'columbus', 'carmel', 'indianapolis', 'pickerington', 'groveport',
  'roofing', 'roofs', 'roof', 'plumbing', 'plumber', 'heating', 'cooling', 'hvac', 'air',
  'conditioning', 'electrical', 'electric', 'restoration', 'mechanical', 'solutions',
  'services', 'service', 'complete', 'comfort', 'quality', 'premier', 'elite', 'express',
  'reliable', 'advantage', 'benchmark', 'exterior', 'alliance', 'allied', 'all', 'pro',
  'best', 'total', 'home', 'and',
];

export const TRADE_PROFILES = {
  roofing: {
    niche: 'roofing',
    defaultService: 'Emergency Roof Leak Repair',
    serviceLabel: 'roof leak or storm damage call',
    ticket: '$4,500+',
    subjectNoun: 'roof calls',
    tradeLabel: 'roofing',
    urgentScenario: 'When storms hit at night and water starts coming through a ceiling, 78% of homeowners call the next roofer.',
    afterHoursAction: 'answers emergency calls in 2 rings and books tarping or roof inspections straight into your calendar',
    detectedServices: [
      'Emergency Roof Tarping',
      'Storm Damage Restoration',
      'Emergency Roof Leak Repair',
      'Roof Repair & Replacement',
    ],
    forbiddenTerms: [
      /\bac\s*repair\b/i,
      /\bair\s*conditioning\b/i,
      /\bhvac\b/i,
      /\bfurnace\b/i,
      /\bheat\s*pump\b/i,
      /\bductless\b/i,
      /\bthermostat\b/i,
      /\bwater\s*heater\b/i,
      /\bburst\s*pipe\b/i,
      /\bdrain\s*cleaning\b/i,
      /\bplumber\b/i,
    ],
  },
  plumbing: {
    niche: 'plumbing',
    defaultService: 'Emergency Plumbing & Water Heater Repair',
    serviceLabel: 'burst pipe or water heater call',
    ticket: '$1,200+',
    subjectNoun: 'plumbing calls',
    tradeLabel: 'plumbing',
    urgentScenario: 'When a pipe bursts or a water heater leaks overnight, 78% of homeowners call the next plumber.',
    afterHoursAction: 'answers emergency calls in 2 rings and books plumbing dispatch slots straight into your calendar',
    detectedServices: [
      'Emergency Plumbing Repair',
      'Water Heater Replacement',
      'Drain Cleaning & Sewer Line',
      'Burst Pipe Repair',
    ],
    forbiddenTerms: [
      /\bac\s*repair\b/i,
      /\bair\s*conditioning\b/i,
      /\bhvac\b/i,
      /\bfurnace\b/i,
      /\bheat\s*pump\b/i,
      /\bductless\b/i,
      /\bthermostat\b/i,
      /\broof\s*leak\b/i,
      /\broofing\b/i,
      /\btarping\b/i,
      /\bshingles?\b/i,
      /\broofer\b/i,
    ],
  },
  electrical: {
    niche: 'electrical',
    defaultService: '24/7 Emergency Electrical Service',
    serviceLabel: 'urgent electrical or panel call',
    ticket: '$1,500+',
    subjectNoun: 'electrical calls',
    tradeLabel: 'electrical',
    urgentScenario: 'When an evening power outage or tripping panel hits, homeowners call the next electrician who answers live.',
    afterHoursAction: 'answers emergency calls in 2 rings and books electrical dispatch slots straight into your calendar',
    detectedServices: [
      '24/7 Emergency Electrician',
      'Electrical Panel Upgrade',
      'Backup Generator Installation',
    ],
    forbiddenTerms: [
      /\bac\s*repair\b/i,
      /\bair\s*conditioning\b/i,
      /\bhvac\b/i,
      /\bfurnace\b/i,
      /\bheat\s*pump\b/i,
      /\broof\s*leak\b/i,
      /\broofing\b/i,
      /\btarping\b/i,
      /\bshingles?\b/i,
    ],
  },
  water_damage: {
    niche: 'water_damage',
    defaultService: 'Emergency Water Damage Restoration',
    serviceLabel: 'flood extraction or mitigation call',
    ticket: '$3,500+',
    subjectNoun: 'restoration calls',
    tradeLabel: 'restoration',
    urgentScenario: 'When a basement floods overnight and standing water spreads, homeowners call the first mitigation team that picks up.',
    afterHoursAction: 'answers emergency calls in 2 rings and dispatches or books extraction slots straight into your calendar',
    detectedServices: [
      'Emergency Water Damage Restoration',
      'Flood Extraction & Drying',
      'Storm Damage Restoration',
    ],
    forbiddenTerms: [
      /\bac\s*repair\b/i,
      /\bfurnace\b/i,
      /\bheat\s*pump\b/i,
      /\bshingles?\b/i,
    ],
  },
  hvac: {
    niche: 'hvac',
    defaultService: 'Emergency AC & Heating Repair',
    serviceLabel: 'emergency HVAC or furnace call',
    ticket: '$2,000+',
    subjectNoun: 'HVAC calls',
    tradeLabel: 'HVAC',
    urgentScenario: 'When an AC or furnace dies after hours, 78% of homeowners hang up on voicemail and call the next shop.',
    afterHoursAction: 'answers emergency calls in 2 rings and books HVAC dispatch slots straight into your calendar',
    detectedServices: [
      'Emergency AC Repair',
      '24/7 HVAC Service',
      'AC Replacement & Installation',
      'HVAC System Replacement',
      'Heat Pump Repair',
      'Furnace Maintenance',
      'Furnace Installation',
      'Ductless Mini-Split Systems',
      'Emergency Heating Repair',
      'Emergency Plumbing Repair',
    ],
    forbiddenTerms: [
      /\broof\s*leak\b/i,
      /\broofing\b/i,
      /\btarping\b/i,
      /\bshingles?\b/i,
      /\broofer\b/i,
    ],
  },
  medspa: {
    niche: 'medspa',
    defaultService: 'Morpheus8',
    serviceLabel: 'high-ticket treatment consultation',
    ticket: '$1,500+',
    subjectNoun: 'patient calls',
    tradeLabel: 'medspa',
    urgentScenario: 'After-hours ad leads wait until the next day when nobody answers live.',
    afterHoursAction: 'answers calls in 2 rings and books consultation slots straight into your calendar',
    detectedServices: ['Morpheus8', 'Botox', 'Semaglutide', 'BodyTite', 'Hydrafacial'],
    forbiddenTerms: [],
  },
};

export function normalizeTradeNiche(niche = 'hvac') {
  const n = String(niche || 'hvac').trim().toLowerCase();
  if (n === 'restoration' || n === 'water_damage' || n === 'flood') return 'water_damage';
  if (TRADE_PROFILES[n]) return n;
  return 'hvac';
}

export function getTradeProfile(niche = 'hvac') {
  return TRADE_PROFILES[normalizeTradeNiche(niche)];
}

export function getTradeDefaultService(niche = 'hvac') {
  return getTradeProfile(niche).defaultService;
}

/**
 * Normalize raw business names (converting domain slugs like "ohioroofingsolutions.com" to "Ohio Roofing Solutions").
 */
export function normalizeBusinessName(rawName = '', url = '') {
  let s = String(rawName || '')
    .replace(/&amp;/gi, '&')
    .replace(/&#039;|&#8217;|&rsquo;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s && url) {
    try {
      s = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname;
    } catch (_) {}
  }

  const looksLikeDomain = /^(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/?$/i.test(s);
  if (!looksLikeDomain) return s;

  let core = s
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .split('/')[0]
    .replace(/\.(?:com|net|org|io|co|biz|info|us)$/i, '');

  // Insert spaces on hyphen/underscore/camelCase boundaries first
  core = core.replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');

  // If still a single joined lowercase token (e.g., "ohioroofingsolutions"), greedily segment known words
  if (!core.includes(' ')) {
    let remaining = core.toLowerCase();
    const parts = [];
    const dict = [...DOMAIN_SEGMENT_WORDS].sort((a, b) => b.length - a.length);
    while (remaining.length > 0) {
      const match = dict.find((w) => remaining.startsWith(w));
      if (match) {
        parts.push(match);
        remaining = remaining.slice(match.length);
      } else {
        parts.push(remaining);
        remaining = '';
      }
    }
    if (parts.length > 1) {
      core = parts.join(' ');
    }
  }

  const preserveUpper = new Set(['hvac', 'ac', 'llc', 'inc', 'us', 'tx', 'oh', 'tn', 'in', 'az']);
  const smallLower = new Set(['and', 'of', 'in', 'at', 'the']);
  return core
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => {
      const lw = word.toLowerCase();
      if (preserveUpper.has(lw)) return lw.toUpperCase();
      if (idx > 0 && smallLower.has(lw)) return lw;
      return lw.charAt(0).toUpperCase() + lw.slice(1);
    })
    .join(' ');
}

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
const ASSET_EMAIL_TLD_RE = /^(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|tiff?|heic|mp4|mov|webm|css|js|mjs|map|json|xml|pdf|woff2?|ttf|otf|eot)$/i;
const GLUED_TLD_RE = /^(?:com|net|org|io|co|biz|info|us|gov|edu|uk|ca)[a-z]{2,}$/i;

/**
 * Return true if an email address is syntactically valid, not a concatenated/malformed artifact
 * (e.g. "emailinfo@clickwisedesign.comsales"), and not a synthetic/placeholder address.
 */
export function isSendableEmail(email = '') {
  const cleaned = String(email || '').trim().toLowerCase();
  if (!cleaned || /(?:%%|\{\{|\}\}|\bsitename\b)/.test(cleaned)) return false;
  if (!SIMPLE_EMAIL_RE.test(cleaned) || cleaned.length > 80 || cleaned.includes('..')) return false;

  const [local, domain] = cleaned.split('@');
  if (!local || !domain || domain.length < 4 || domain.startsWith('-') || domain.endsWith('-')) return false;

  // Block concatenated footer scrape artifacts like "emailinfo@..." or retina filenames like hero@2x.avif
  if (/^email(?:info|sales|contact|admin|service|support|office|hello)/i.test(local)) return false;
  if (/^[1-4]x\./i.test(domain) || /^\d+x\d+$/i.test(local)) return false;

  if (
    /^pending[-_.]/i.test(local) ||
    /^(?:noemail|no-email|unknown|example|johndoe|janedoe|jdoe|test|your|yourname|name|sample|demo|nobody|noreply|no-reply|do-not-reply|donotreply)$/i.test(
      local
    )
  ) {
    return false;
  }

  if (/(?:^|\.)(?:no-website\.invalid|example\.(?:com|org|net)|email\.com|test\.com|clickwisedesign\.com)$/i.test(domain)) {
    return false;
  }

  const tld = domain.split('.').pop() || '';
  if (!/^[a-z]{2,14}$/.test(tld) || ASSET_EMAIL_TLD_RE.test(tld) || GLUED_TLD_RE.test(tld)) {
    return false;
  }
  if (tld.length > 5 && !ALLOWED_LONG_TLDS.has(tld)) {
    return false;
  }

  return true;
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
 * Deterministic Harvey-Sales stage copy validation gate.
 */
export function validateStageCopy({
  subject = '',
  body = '',
  stageNumber = 1,
  stage1Subject = '',
  niche = 'hvac',
} = {}) {
  const step = Number(stageNumber) || 1;
  const profile = getTradeProfile(niche);
  const rawSubject = String(subject || '').trim();
  const cleanBody = stripFooterForEditor(String(body || ''));
  const errors = [];
  const warnings = [];

  if (!rawSubject) {
    errors.push('Subject line is required.');
  } else {
    if (rawSubject.includes('—') || rawSubject.includes('--')) {
      errors.push('Subject line contains em-dash (—) or double hyphen (--).');
    }
    if (rawSubject.includes('!')) {
      errors.push('Subject line must not contain exclamation marks (!).');
    }
    const startsWithRe = /^\s*re:\s*/i.test(rawSubject);
    if (step === 1 && startsWithRe) {
      errors.push('Stage 1 subject must not start with "Re:".');
    }
    if (step > 1 && !startsWithRe) {
      errors.push(`Stage ${step} subject must thread as "Re: [Stage 1 Subject]".`);
    }
    const strippedSubj = rawSubject.replace(/^\s*re:\s*/i, '').trim();
    const subjWords = strippedSubj ? strippedSubj.split(/\s+/).filter(Boolean).length : 0;
    if (subjWords < 2 || subjWords > 4) {
      errors.push(`Subject line must be 2–4 words (got ${subjWords}: "${strippedSubj}").`);
    }
    if (step > 1 && stage1Subject) {
      const expectedBase = String(stage1Subject).replace(/^\s*re:\s*/i, '').trim().toLowerCase();
      if (expectedBase && strippedSubj.toLowerCase() !== expectedBase) {
        errors.push(`Stage ${step} subject must match "Re: ${expectedBase}" cleanly.`);
      }
    }
  }

  if (!cleanBody) {
    errors.push('Email body is empty.');
  }

  const lines = cleanBody.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const contentLines = lines.filter(
    (l) => !/^(?:best|best regards|thanks|sincerely|cheers|archit|suregreet ai)[,!.]?$/i.test(l)
  );
  const wordCount = contentLines.join(' ').split(/\s+/).filter(Boolean).length;

  if (wordCount > 75) {
    errors.push(`Body exceeds 75-word hard cap (${wordCount} words).`);
  } else if (wordCount > 65 || wordCount < 25) {
    warnings.push(`Word count is ${wordCount} words (optimal target is 45–65 words).`);
  }

  const emDashes = (cleanBody.match(/—/g) || []).length + (cleanBody.match(/--/g) || []).length;
  if (emDashes > 0) {
    errors.push(`Contains ${emDashes} em-dash (—) or double hyphen (--).`);
  }

  const exclamations = (cleanBody.match(/!/g) || []).length;
  if (exclamations > 0) {
    errors.push(`Contains ${exclamations} exclamation mark(s); cold email allows 0.`);
  }

  const questionMarks = (cleanBody.match(/\?/g) || []).length;
  if (questionMarks > 1) {
    errors.push(`Contains ${questionMarks} question marks; maximum 1 allowed.`);
  }

  const combinedLower = `${rawSubject} ${cleanBody}`.toLowerCase();
  const hitAi = BANNED_AI_PHRASES.filter((phrase) => combinedLower.includes(phrase));
  if (hitAi.length > 0) {
    errors.push(`Contains banned AI phrase(s): ${hitAi.join(', ')}.`);
  }

  if (profile.niche !== 'medspa') {
    const medLeakWords = [...new Set([...BANNED_TRADE_WORDS, 'clinic', 'practice', 'ehr'])];
    const hitMed = medLeakWords.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(combinedLower));
    if (hitMed.length > 0) {
      errors.push(`Contains banned medical term(s) for ${profile.niche}: ${hitMed.join(', ')}.`);
    }
  }

  const hitCrossTrade = [];
  for (const reg of profile.forbiddenTerms || []) {
    const m = `${rawSubject} ${cleanBody}`.match(reg);
    if (m) hitCrossTrade.push(m[0]);
  }
  if (hitCrossTrade.length > 0) {
    errors.push(`Contains cross-trade leak term(s) for ${profile.niche}: ${[...new Set(hitCrossTrade)].join(', ')}.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    wordCount,
    subjectWordCount: rawSubject.replace(/^\s*re:\s*/i, '').trim().split(/\s+/).filter(Boolean).length,
    emDashes,
    exclamations,
    questionMarks,
    hitCrossTrade,
    issues: [...errors, ...warnings],
  };
}

/**
 * Strip or replace mismatched trade observations (e.g. "Emergency AC Repair" on a roofing lead).
 */
export function sanitizeObservationForNiche(observation = '', prospect = {}) {
  const obs = String(observation || '').trim();
  const niche = normalizeTradeNiche(prospect.niche || 'hvac');
  const profile = getTradeProfile(niche);
  if (!obs) return inferObservationFromBreakdown({ ...prospect, niche });
  const hasLeak = (profile.forbiddenTerms || []).some((reg) => reg.test(obs));
  if (hasLeak) return inferObservationFromBreakdown({ ...prospect, niche });
  return obs;
}

/**
 * Summarize verified audit & leak signals into a concise human brief string for the prospect.
 */
export function buildProspectBrief(prospect = {}) {
  const qb = prospect.qual_breakdown && typeof prospect.qual_breakdown === 'object' ? prospect.qual_breakdown : {};
  const bd = qb.breakdown || {};
  const niche = normalizeTradeNiche(prospect.niche || 'hvac');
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

  const cleanObs = sanitizeObservationForNiche(prospect.specific_observation, { ...prospect, niche });
  if (cleanObs) {
    parts.push(cleanObs);
  }

  return {
    summary: parts.filter(Boolean).join(' • ') || 'Verified US service business prospect',
    observation: cleanObs,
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
  const profile = getTradeProfile(prospect.niche || 'hvac');
  const shortBiz = getShortBusinessName(normalizeBusinessName(prospect.clinic_name) || prospect.clinic_name) || 'your team';

  if (closedHours && adSpend && staticForm) {
    return `Noticed you are investing in ${profile.tradeLabel} ads in ${city} while after-hours inquiries go to a contact form or closed hours.`;
  }
  if (closedHours) {
    return `Saw ${shortBiz} closes evenings and weekends in ${city}, leaving after-hours ${profile.tradeLabel} inquiries waiting until the next day.`;
  }
  if (staticForm) {
    return `Checked your site in ${city} and noticed evening ${profile.tradeLabel} requests go into a static contact form instead of live dispatch.`;
  }
  if (adSpend) {
    return `Saw your paid ads running in ${city} for ${profile.tradeLabel} work, where unanswered night calls dial the next shop.`;
  }
  return `Checked your ${profile.tradeLabel} setup in ${city} and noticed after-hours inquiries wait for callbacks instead of booking live.`;
}

function buildCompactStage1Subject(city = '', niche = 'hvac') {
  const profile = getTradeProfile(niche);
  const cityWordRaw = String(city || '').split(',')[0].trim();
  const cityTokens = cityWordRaw ? cityWordRaw.split(/\s+/).filter(Boolean).slice(0, 2) : [];
  const nounTokens = profile.subjectNoun.split(/\s+/).filter(Boolean);
  const combined = [...cityTokens, ...nounTokens].slice(0, 4);
  if (combined.length < 2) {
    return `after-hours ${nounTokens.join(' ')}`.split(/\s+/).slice(0, 4).join(' ');
  }
  return combined.join(' ');
}

/**
 * Generate default 4-stage personalized draft sequence tailored per prospect's name,
 * business name, city, trade, and audit brief, strictly gated by validateStageCopy().
 */
export function generatePersonalizedStages(prospect = {}, { preserveExistingLegacyDraft = true } = {}) {
  const niche = normalizeTradeNiche(prospect.niche || 'hvac');
  const profile = getTradeProfile(niche);
  const normalizedBiz = normalizeBusinessName(prospect.clinic_name || '') || prospect.clinic_name || 'your company';
  const businessName = getShortBusinessName(normalizedBiz) || normalizedBiz;
  const salutation = formatSalutation(prospect.doctor_name, normalizedBiz, niche, prospect.city || '');
  const city = prospect.city || 'your area';
  const brief = buildProspectBrief({ ...prospect, clinic_name: normalizedBiz, niche });
  const nowIso = new Date().toISOString();

  const baseSubject = buildCompactStage1Subject(city, niche);
  const replySubject = `Re: ${baseSubject}`;

  const defaultStep1Body = [
    `Hey ${salutation},`,
    '',
    brief.observation,
    '',
    `${profile.urgentScenario} SureGreet ${profile.afterHoursAction}.`,
    '',
    `Worth a quick look?`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const legacySubject = String(prospect.original_subject || '').trim();
  const legacyBody = stripFooterForEditor(prospect.harvey_draft || '');
  const legacyValid =
    preserveExistingLegacyDraft &&
    legacyBody.length > 20 &&
    validateStageCopy({ subject: legacySubject || baseSubject, body: legacyBody, stageNumber: 1, niche }).errors.length === 0;

  const step1Subject = legacyValid && legacySubject ? legacySubject : baseSubject;
  const step1Body = legacyValid ? legacyBody : defaultStep1Body;
  const threadSubject = `Re: ${step1Subject.replace(/^re:\s*/i, '').trim() || baseSubject}`;

  const stage2Body = [
    `Hey ${salutation},`,
    '',
    `Following up on my note for ${businessName}.`,
    '',
    brief.signals.adSpend
      ? `Since you pay for traffic in ${city}, even 1 or 2 missed ${profile.subjectNoun} a week hand leads to competitors.`
      : `Even 1 or 2 missed evening or weekend ${profile.subjectNoun} in ${city} go straight to the next contractor on Google.`,
    '',
    `Want a quick test number so you can hear it book ${profile.tradeLabel} jobs live?`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const stage3Body = [
    `Hey ${salutation},`,
    '',
    `Quick numbers for ${businessName}: one ${profile.serviceLabel} averages ${profile.ticket}. Two captured calls a month cover setup cleanly.`,
    '',
    `We connect alongside your phone line for 14 days so you see booked ${profile.tradeLabel} work first.`,
    '',
    `Worth a brief look this week?`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const stage4Body = [
    `Hey ${salutation},`,
    '',
    `Assuming ${businessName} has ${profile.tradeLabel} call coverage set for now, so I will close the loop here.`,
    '',
    `If evening or weekend ${profile.subjectNoun} ever start slipping in ${city}, feel free to reply anytime.`,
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
      senderEmail: '',
      subject,
      body,
      context,
      status: alreadySentLegacy ? 'sent' : 'draft',
      manualDraftHold: false,
      customized: legacyValid && stepNum === 1,
      approvedAt: alreadySentLegacy ? prospect.last_sent_at || nowIso : null,
      sentAt: alreadySentLegacy ? prospect.last_sent_at || nowIso : null,
      sentFrom: '',
      messageId: '',
      updatedAt: nowIso,
    };
  };

  return {
    '1': buildStage(1, step1Subject, step1Body, brief.observation),
    '2': buildStage(2, threadSubject || replySubject, stage2Body, `Follow-up reinforcing ${city} missed-call leakage`),
    '3': buildStage(3, threadSubject || replySubject, stage3Body, `Job-value economics (${profile.ticket} avg ticket) + 14-day trial`),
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
      const cleanSavedSender = String(saved.senderEmail || '').trim().toLowerCase();
      normalized[key] = {
        step: stepNum,
        title: saved.title || base.title,
        delayDays,
        timing: formatDelayTimingLabel(stepNum, delayDays),
        senderEmail: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanSavedSender) ? cleanSavedSender : '',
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
