import { DateTime } from 'luxon';
import { config } from '../config.js';
import {
  extractEmailAddress,
  formatQuotedFrom,
  getSenderDisplayName,
  getSenderInboxes,
  sendEmail,
} from './mailer.js';
import { sendTelegram } from './telegram.js';
import {
  STAGE_NUMBERS,
  formatDelayTimingLabel,
  generatePersonalizedStages,
  getNextPendingStep,
  getProspectStages,
  isSendableEmail,
  normalizeBusinessName,
  preserveEmailStages,
  renderStageEmailPayload,
  stripFooterForEditor,
  validateStageCopy,
  withUpdatedStagesInQualBreakdown,
} from './stageSequenceService.js';

const SUPABASE_URL = config.supabase.url;
const SUPABASE_KEY = config.supabase.anonKey;

/**
 * Helper to call Supabase PostgREST API with authorization headers
 */
export async function supabaseFetch(endpoint, options = {}) {
  const url = `${SUPABASE_URL}/rest/v1${endpoint}`;
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  const response = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    data = await response.text();
  }

  return { ok: response.ok, status: response.status, data };
}

/**
 * Record a booking in Supabase public.bookings
 */
export async function recordSupabaseBooking({
  calBookingId,
  eventType = '15-Min Strategy Session',
  startTime,
  endTime,
  attendeeName,
  attendeeEmail,
  attendeePhone,
  status = 'confirmed',
  notes = '',
  metadata = {},
}) {
  try {
    const res = await supabaseFetch('/bookings', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        cal_booking_id: String(calBookingId || `book-${Date.now()}`),
        event_type: eventType,
        start_time: startTime,
        end_time: endTime || null,
        attendee_name: attendeeName,
        attendee_email: attendeeEmail,
        attendee_phone: attendeePhone || null,
        status: status,
        notes: notes || '',
        metadata: metadata || {},
      }),
    });
    return res.data?.[0] || null;
  } catch (err) {
    console.error('[Supabase] Failed to record booking:', err);
    return null;
  }
}

/**
 * Auto-freezes any matching prospect in Supabase public.prospects so cold outreach immediately ceases
 */
export async function autoFreezeBookedProspect(email, bookingDetails = '') {
  if (!email) return null;
  try {
    const prospect = await getProspectById(email);
    if (!prospect) return null;

    const updated = await updateProspect(prospect.id, {
      status: 'replied',
      next_due_at: null,
      notes: `${prospect.notes || ''}\n[${new Date().toISOString()}] Booked Discovery Call via Calendar: ${bookingDetails}`.trim(),
    });
    console.log(`[Outreach] Auto-froze prospect ${prospect.id} (${email}) - Cold outreach stopped.`);
    return updated;
  } catch (err) {
    console.error(`[Outreach] Auto-freeze error for ${email}:`, err.message);
    return null;
  }
}

/**
 * Calculates the next due timestamp for subsequent outreach steps.
 * Skips weekends (Saturday & Sunday) and sets the time in US Eastern Time.
 * Supports optional customDelayDays (`0` schedules 1 minute later for fast test cycles).
 */
export function calculateNextDueAt(currentStep, baseDate = new Date(), customDelayDays = null) {
  const hasCustom = customDelayDays !== null && customDelayDays !== undefined && Number.isFinite(Number(customDelayDays));
  if (!hasCustom && currentStep >= 4) {
    return null; // Sequence complete
  }

  const daysToAdd = hasCustom ? Math.max(0, Math.min(30, Math.round(Number(customDelayDays)))) : currentStep === 1 ? 2 : 3;

  if (daysToAdd === 0) {
    return DateTime.fromJSDate(baseDate).plus({ minutes: 1 }).toUTC().toISO();
  }

  let dt = DateTime.fromJSDate(baseDate).setZone(config.timezone);
  let added = 0;

  while (added < daysToAdd) {
    dt = dt.plus({ days: 1 });
    // Luxon weekday: 1 is Monday, 5 is Friday, 6 is Saturday, 7 is Sunday
    if (dt.weekday <= 5) {
      added++;
    }
  }

  // Randomize sending hour between 10:00 AM and 11:30 AM EST
  const randomMinutes = Math.floor(Math.random() * 90);
  dt = dt.set({ hour: 10, minute: 0, second: 0, millisecond: 0 }).plus({ minutes: randomMinutes });

  return dt.toUTC().toISO();
}

const SUPABASE_PAGE_SIZE = 1000;

/**
 * Fetch all matching rows from Supabase PostgREST using deterministic pagination.
 * Bypasses Supabase's default 1,000-row API response cap when maxRows is omitted/null.
 */
async function fetchAllProspectPages(
  baseQuery,
  { maxRows = null, supabaseFetchFn = supabaseFetch, label = 'prospects' } = {}
) {
  const parsedMax =
    maxRows === null || maxRows === undefined || maxRows === '' ? NaN : Number(maxRows);
  const finiteMax =
    Number.isFinite(parsedMax) && parsedMax > 0 ? Math.floor(parsedMax) : null;
  const collected = [];
  let offset = 0;

  while (true) {
    const remaining = finiteMax !== null ? finiteMax - collected.length : SUPABASE_PAGE_SIZE;
    if (remaining <= 0) break;

    const batchLimit = Math.min(SUPABASE_PAGE_SIZE, remaining);
    const res = await supabaseFetchFn(`${baseQuery}&limit=${batchLimit}&offset=${offset}`);
    if (!res.ok) {
      console.error(`[OutreachService] Failed to fetch ${label}:`, res.data);
      return collected;
    }

    const batch = Array.isArray(res.data) ? res.data : [];
    collected.push(...batch);

    if (batch.length < batchLimit) {
      break;
    }
    offset += batch.length;
  }

  return finiteMax !== null ? collected.slice(0, finiteMax) : collected;
}

/**
 * Fetch prospects from Supabase (unlimited by default, paginated in 1,000-row chunks)
 */
export async function getProspects({ status, limit = null, supabaseFetchFn = supabaseFetch } = {}) {
  let baseQuery = '/prospects?select=*&order=created_at.desc,id.desc';
  if (status) {
    baseQuery += `&status=eq.${encodeURIComponent(status)}`;
  }
  return fetchAllProspectPages(baseQuery, {
    maxRows: limit,
    supabaseFetchFn,
    label: 'prospects',
  });
}

/**
 * Lightweight deduplication index for Lead Hunter (avoids loading heavy prompt/HTML blobs into heap)
 */
export async function getProspectDedupeIndex(limit = null, { supabaseFetchFn = supabaseFetch } = {}) {
  const rows = await fetchAllProspectPages(
    '/prospects?select=id,email,specific_observation,phone,website_url,qual_score&order=created_at.desc,id.desc',
    { maxRows: limit, supabaseFetchFn, label: 'dedupe index' }
  );
  const map = new Map();
  for (const p of rows) {
    if (p.email) map.set(p.email.toLowerCase().trim(), p);
  }
  return map;
}

/**
 * Fetch a single prospect by ID or Email
 */
export async function getProspectById(idOrEmail) {
  if (!idOrEmail) return null;
  const target = String(idOrEmail).trim();
  const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target);
  
  const query = isUUID
    ? `/prospects?select=*&id=eq.${encodeURIComponent(target)}&limit=1`
    : `/prospects?select=*&email=eq.${encodeURIComponent(target.toLowerCase())}&limit=1`;
  
  const res = await supabaseFetch(query);
  if (!res.ok || !res.data || res.data.length === 0) {
    return null;
  }
  return res.data[0];
}

/**
 * Add a new clinic prospect to Supabase
 */
export async function addProspect({
  doctorName,
  clinicName,
  email,
  city,
  treatment,
  notes,
  phone,
  specific_observation,
  recommended_angle,
  website_url,
  niche,
  harvey_prompt,
  harvey_draft,
  harvey_score,
  harvey_status,
  qual_score,
  qual_grade,
  qual_status,
  qual_breakdown,
  review_count,
  google_rating,
  fleet_size,
}) {
  const normalizedEmail = (email || '').trim().toLowerCase();
  if (!normalizedEmail) {
    return { success: false, message: 'Valid email is required' };
  }

  // Check if exists
  const existing = await getProspectById(normalizedEmail);
  if (existing) {
    return { success: false, message: 'Prospect with this email already exists', prospect: existing };
  }

  const baseQualBreakdown = qual_breakdown && typeof qual_breakdown === 'object' ? { ...qual_breakdown } : {};
  const seededStages = baseQualBreakdown.email_stages
    ? baseQualBreakdown.email_stages
    : generatePersonalizedStages({
        doctor_name: (doctorName || '').trim() || null,
        clinic_name: (clinicName || '').trim() || null,
        email: normalizedEmail,
        city: (city || '').trim() || null,
        treatment: (treatment || 'Emergency Service').trim(),
        phone: phone ? String(phone).trim() : null,
        specific_observation: specific_observation || null,
        niche: niche || 'hvac',
        harvey_draft: harvey_draft || null,
        qual_score: qual_score !== undefined && qual_score !== null ? Number(qual_score) : null,
        qual_grade: qual_grade || null,
        qual_breakdown: baseQualBreakdown,
        review_count: review_count !== undefined && review_count !== null ? Number(review_count) : null,
        google_rating: google_rating !== undefined && google_rating !== null ? Number(google_rating) : null,
      });

  const payload = {
    doctor_name: (doctorName || '').trim() || null,
    clinic_name: (clinicName || '').trim() || null,
    email: normalizedEmail,
    city: (city || '').trim() || null,
    treatment: (treatment || 'Emergency Service').trim(),
    status: 'pending',
    current_step: 0,
    notes: (notes || '').trim() || null,
    phone: phone ? String(phone).trim() : null,
    specific_observation: specific_observation || null,
    recommended_angle: recommended_angle || null,
    website_url: website_url || null,
    niche: niche || 'hvac',
    harvey_prompt: harvey_prompt || null,
    harvey_draft: harvey_draft || null,
    harvey_score: harvey_score || null,
    harvey_status: harvey_status || null,
    qual_score: qual_score !== undefined && qual_score !== null ? Number(qual_score) : null,
    qual_grade: qual_grade || null,
    qual_status: qual_status || null,
    qual_breakdown: withUpdatedStagesInQualBreakdown(baseQualBreakdown, seededStages),
    review_count: review_count !== undefined && review_count !== null ? Number(review_count) : null,
    google_rating: google_rating !== undefined && google_rating !== null ? Number(google_rating) : null,
    fleet_size: fleet_size !== undefined && fleet_size !== null ? Number(fleet_size) : null,
  };

  const res = await supabaseFetch('/prospects', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(payload),
  });

  if (!res.ok || !res.data || res.data.length === 0) {
    console.error('[OutreachService] Failed to insert prospect:', res.data);
    return { success: false, error: res.data?.message || 'Database insert failed' };
  }

  console.log(`[OutreachService] Successfully created prospect ${normalizedEmail} (ID: ${res.data[0].id})`);
  return { success: true, prospect: res.data[0] };
}

/**
 * Update prospect record
 */
export async function updateProspect(id, updates) {
  const res = await supabaseFetch(`/prospects?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ ...updates, updated_at: new Date().toISOString() }),
  });

  if (!res.ok || !res.data || res.data.length === 0) {
    console.error(`[OutreachService] Failed to update prospect ${id}:`, res.data);
    return null;
  }
  return res.data[0];
}

/**
 * Permanently delete prospect by ID or Email
 */
export async function deleteProspect(idOrEmail) {
  if (!idOrEmail) return { success: false, message: 'ID or email is required' };
  const target = String(idOrEmail).trim();
  const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target);
  const endpoint = isUUID
    ? `/prospects?id=eq.${encodeURIComponent(target)}`
    : `/prospects?email=eq.${encodeURIComponent(target.toLowerCase())}`;

  const res = await supabaseFetch(endpoint, {
    method: 'DELETE',
    headers: { Prefer: 'return=representation' },
  });

  if (!res.ok) {
    console.error(`[OutreachService] Failed to delete prospect ${target}:`, res.data);
    return { success: false, error: res.data?.message || 'Delete operation failed' };
  }

  console.log(`[OutreachService] Successfully deleted prospect ${target}`);
  return { success: true, deleted: res.data };
}

function isReadyDueProspect(p, expectedStep = null) {
  if (!p || !isSendableEmail(p.email)) return false;
  const stages = getProspectStages(p);
  const nextStep = expectedStep || getNextPendingStep(stages, p.current_step || 0);
  return Boolean(nextStep && stages[String(nextStep)]?.status === 'approved');
}

function autoArmFollowUpStages(stages, nowIso = new Date().toISOString()) {
  const nextStages = { ...stages };
  let autoArmedCount = 0;
  for (const followStep of STAGE_NUMBERS) {
    if (followStep <= 1) continue;
    const k = String(followStep);
    const st = nextStages[k];
    // Automatically arm draft follow-up stages so starting Step 1 runs Steps 1-4 cleanly,
    // while honoring explicit user Skips or manual Unverify holds (`manualDraftHold`).
    if (st && st.status === 'draft' && !st.manualDraftHold) {
      nextStages[k] = {
        ...st,
        status: 'approved',
        approvedAt: st.approvedAt || nowIso,
        updatedAt: nowIso,
      };
      autoArmedCount++;
    }
  }
  return { stages: nextStages, autoArmedCount };
}

/**
 * Return epoch ms of the most recent sent email in Supabase (used for cross-restart anti-spam cooldown).
 */
export async function getMostRecentSendTimestamp({ supabaseFetchFn = supabaseFetch } = {}) {
  const res = await supabaseFetchFn(
    '/prospects?select=last_sent_at&last_sent_at=not.is.null&order=last_sent_at.desc&limit=1'
  );
  const iso = res?.ok && Array.isArray(res.data) ? res.data[0]?.last_sent_at : null;
  if (!iso) return null;
  const ts = new Date(iso).getTime();
  return Number.isFinite(ts) ? ts : null;
}

/**
 * Fetch active follow-ups currently due + verified Step-1 pending prospects ready for queue dispatch.
 * Filters for verified sendable prospects so manually held drafts never starve ready rows.
 */
export async function getDueProspects(limit = 10, { supabaseFetchFn = supabaseFetch } = {}) {
  const maxRows = Math.max(1, Number(limit) || 10);
  const fetchWindow = Math.max(maxRows * 8, 50);
  const nowISO = new Date().toISOString();
  const activeQuery = `/prospects?select=*&status=eq.active&next_due_at=lte.${encodeURIComponent(nowISO)}&current_step=lt.4&order=next_due_at.asc,id.asc&limit=${fetchWindow}`;
  const activeRes = await supabaseFetchFn(activeQuery);
  if (!activeRes.ok) {
    console.error('[OutreachService] Failed to fetch due active prospects:', activeRes.data);
  }
  const activeRows = (activeRes.ok && Array.isArray(activeRes.data) ? activeRes.data : []).filter((p) =>
    isReadyDueProspect(p)
  );

  if (activeRows.length >= maxRows) {
    return activeRows.slice(0, maxRows);
  }

  const pendingQuery = `/prospects?select=*&status=eq.pending&current_step=eq.0&order=qual_score.desc.nullslast,created_at.asc,id.asc&limit=${fetchWindow}`;
  const pendingRes = await supabaseFetchFn(pendingQuery);
  if (!pendingRes.ok) {
    console.error('[OutreachService] Failed to fetch pending prospects:', pendingRes.data);
    return activeRows;
  }

  const seenIds = new Set(activeRows.map((r) => String(r.id)));
  const approvedPending = (Array.isArray(pendingRes.data) ? pendingRes.data : []).filter((p) => {
    if (seenIds.has(String(p.id))) return false;
    return isReadyDueProspect(p, 1);
  });

  return [...activeRows, ...approvedPending].slice(0, maxRows);
}

/**
 * Render email content and subject based on step number from the prospect's
 * customizable 4-stage sequence (`qual_breakdown.email_stages`), falling back
 * deterministically to personalized defaults when a prospect has not saved edits yet.
 */
export function renderStepContent(stepNumber, prospect) {
  return renderStageEmailPayload(prospect, Number(stepNumber));
}

/**
 * Compute per-mailbox dispatch counts (today in EST + all-time) from persisted stage history
 * so inbox balancing survives server restarts cleanly and is visible in the CRM matrix.
 */
export function computeInboxSendStats(prospects = [], configuredInboxes = getSenderInboxes()) {
  const brandName = getSenderDisplayName();
  const todayEst = DateTime.now().setZone(config.timezone).toISODate();
  const mailboxMap = new Map();

  configuredInboxes.forEach((entry, idx) => {
    const email = extractEmailAddress(entry).toLowerCase();
    if (!email || mailboxMap.has(email)) return;
    mailboxMap.set(email, {
      email,
      formattedFrom: formatQuotedFrom(brandName, email),
      totalSent: 0,
      todaySent: 0,
      lastSentAt: null,
      orderIndex: idx,
    });
  });

  for (const p of Array.isArray(prospects) ? prospects : []) {
    const stages = p?.qual_breakdown?.email_stages || p?.stages || {};
    for (const stepNum of STAGE_NUMBERS) {
      const st = stages[String(stepNum)];
      if (!st || st.status !== 'sent' || !st.sentFrom) continue;
      const email = extractEmailAddress(st.sentFrom).toLowerCase();
      if (!email) continue;

      if (!mailboxMap.has(email)) {
        mailboxMap.set(email, {
          email,
          formattedFrom: formatQuotedFrom(brandName, email),
          totalSent: 0,
          todaySent: 0,
          lastSentAt: null,
          orderIndex: mailboxMap.size,
        });
      }
      const bucket = mailboxMap.get(email);
      bucket.totalSent += 1;
      const sentIso = st.sentAt || p.last_sent_at;
      if (sentIso) {
        if (!bucket.lastSentAt || new Date(sentIso) > new Date(bucket.lastSentAt)) {
          bucket.lastSentAt = sentIso;
        }
        const sentEstDay = DateTime.fromISO(sentIso).setZone(config.timezone).toISODate();
        if (sentEstDay === todayEst) {
          bucket.todaySent += 1;
        }
      }
    }
  }

  return [...mailboxMap.values()].sort((a, b) => a.orderIndex - b.orderIndex);
}

/**
 * Selects the optimal sending inbox:
 * - Explicit stage override (`stages[step].senderEmail`): honors user's chosen mailbox directly.
 * - Follow-ups (Steps 2-4): pinned to the same mailbox that sent Step 1 for clean MIME threading.
 * - Initial outreach (Step 1): selects the configured inbox with the lowest todaySent (then totalSent)
 *   to guarantee balanced 50/50 rotation across Render restarts.
 */
export function selectBalancedFromForStep({
  step,
  stages = {},
  prospects = null,
  configuredInboxes = getSenderInboxes(),
} = {}) {
  const brandName = getSenderDisplayName();
  const configuredEmails = configuredInboxes
    .map((entry) => extractEmailAddress(entry).toLowerCase())
    .filter(Boolean);

  const stagePrefEmail = extractEmailAddress(stages?.[String(step)]?.senderEmail).toLowerCase();
  if (stagePrefEmail && (configuredEmails.length === 0 || configuredEmails.includes(stagePrefEmail))) {
    return formatQuotedFrom(brandName, stagePrefEmail);
  }

  if (Number(step) > 1) {
    for (let s = Number(step) - 1; s >= 1; s--) {
      const prior = stages[String(s)];
      if (prior?.status === 'sent' && prior?.sentFrom) {
        const priorEmail = extractEmailAddress(prior.sentFrom).toLowerCase();
        if (priorEmail && (configuredEmails.length === 0 || configuredEmails.includes(priorEmail))) {
          return formatQuotedFrom(brandName, priorEmail);
        }
      }
    }
  }

  if (configuredEmails.length > 1 && Array.isArray(prospects)) {
    const stats = computeInboxSendStats(prospects, configuredInboxes);
    const activeOnly = stats.filter((s) => configuredEmails.includes(s.email));
    if (activeOnly.length > 0) {
      activeOnly.sort(
        (a, b) => a.todaySent - b.todaySent || a.totalSent - b.totalSent || a.orderIndex - b.orderIndex
      );
      return activeOnly[0].formattedFrom;
    }
  }

  return null;
}

/**
 * Evenly distributes all unsent pending leads 50/50 across configured sending mailboxes
 * (pinning all unsent stages 1-4 of each lead to the same mailbox so threads stay intact).
 */
export async function balanceProspects5050({
  getProspectsFn = getProspects,
  updateProspectFn = updateProspect,
  configuredInboxes = getSenderInboxes(),
  onlyApproved = true,
} = {}) {
  const emails = configuredInboxes.map((entry) => extractEmailAddress(entry).toLowerCase()).filter(Boolean);
  if (emails.length === 0) {
    return { success: false, error: 'No sending mailboxes configured.' };
  }

  const allProspects = await getProspectsFn({});
  const stats = computeInboxSendStats(allProspects, configuredInboxes).map((s, idx) => ({
    email: s.email,
    todaySent: s.todaySent,
    totalSent: s.totalSent,
    orderIndex: idx,
    assigned: 0,
  }));

  const updatedProspects = [];
  const allocations = [];
  const nowIso = new Date().toISOString();

  for (const p of allProspects) {
    if (['replied', 'meeting_booked', 'unsubscribed', 'completed'].includes(p.status)) continue;
    if (Number(p.current_step || 0) > 0) continue;
    if (!isSendableEmail(p.email)) continue;

    const currentStages = getProspectStages(p);
    if (onlyApproved && currentStages['1']?.status !== 'approved') continue;

    stats.sort(
      (a, b) =>
        (a.todaySent + a.assigned) - (b.todaySent + b.assigned) ||
        (a.totalSent + a.assigned) - (b.totalSent + b.assigned) ||
        a.orderIndex - b.orderIndex
    );
    const chosen = stats[0];
    chosen.assigned += 1;

    const nextStages = { ...currentStages };
    let changed = false;
    for (const num of STAGE_NUMBERS) {
      const k = String(num);
      const st = nextStages[k];
      if (!st || st.status === 'sent' || st.status === 'skipped') continue;
      if ((st.senderEmail || '').toLowerCase() !== chosen.email) {
        nextStages[k] = {
          ...st,
          senderEmail: chosen.email,
          updatedAt: nowIso,
        };
        changed = true;
      }
    }

    if (changed) {
      const updated = await updateProspectFn(p.id, {
        qual_breakdown: withUpdatedStagesInQualBreakdown(p.qual_breakdown, nextStages),
      });
      if (updated) {
        updatedProspects.push(updated);
      }
    }
    allocations.push({ id: p.id, email: p.email, senderEmail: chosen.email });
  }

  return {
    success: true,
    updatedCount: updatedProspects.length,
    totalEligible: allocations.length,
    allocations,
    inboxSummary: stats.map((s) => ({
      email: s.email,
      todaySent: s.todaySent,
      totalSent: s.totalSent,
      newlyAssigned: s.assigned,
    })),
  };
}

/**
 * Dispatch an outreach email step with RFC 2822 / 5322 MIME threading.
 * Enforces strict human-in-the-loop approval per stage (`stage.status === 'approved'`).
 */
export async function sendOutreachStep({
  prospectId,
  stepNumber,
  prospectOverride = null,
  getProspectsFn = prospectOverride ? null : getProspects,
  sendEmailFn = sendEmail,
  updateProspectFn = updateProspect,
  sendTelegramFn = sendTelegram,
  notifyTelegram = true,
  fromOverride = null,
  configuredInboxes = getSenderInboxes(),
} = {}) {
  const prospect = prospectOverride || (await getProspectById(prospectId));
  if (!prospect) {
    return { success: false, error: 'Prospect not found in Supabase' };
  }

  // Safety protection against emailing unsubscribed, replied, or booked prospects
  if (prospect.status === 'unsubscribed') {
    return { success: false, error: 'Prospect is unsubscribed. Aborting.' };
  }
  if (prospect.status === 'replied') {
    return { success: false, error: 'Prospect has already replied. Sequence paused.' };
  }
  if (prospect.status === 'meeting_booked') {
    return { success: false, error: 'Prospect already booked a meeting. Sequence paused.' };
  }

  if (!isSendableEmail(prospect.email)) {
    return {
      success: false,
      invalidEmail: true,
      error: `Valid recipient email required before sending (current: "${prospect.email || 'none'}"). Edit the email in the prospect corner panel first.`,
    };
  }

  const step = Number(stepNumber);
  if (!STAGE_NUMBERS.includes(step)) {
    return { success: false, error: `Invalid stage step ${stepNumber}. Must be 1–4.` };
  }

  const stages = getProspectStages(prospect);
  const stageObj = stages[String(step)];

  if (!stageObj || stageObj.status === 'skipped') {
    return { success: false, skipped: true, error: `Stage ${step} is marked as skipped.` };
  }
  if (stageObj.status === 'sent') {
    return { success: false, alreadySent: true, error: `Stage ${step} has already been sent.` };
  }
  if (stageObj.status !== 'approved') {
    return {
      success: false,
      awaitingApproval: true,
      error: `Stage ${step} is still a draft (${stageObj.status}). Approve Stage ${step} before sending.`,
    };
  }

  const rendered = renderStageEmailPayload(prospect, step);

  // RFC 5322 Message-ID construction
  const messageId = `<sg-${prospect.id}-step${step}-${Date.now()}@suregreet.ai>`;

  let inReplyTo = null;
  let references = null;

  if (step > 1) {
    inReplyTo = prospect.last_message_id || prospect.initial_message_id;
    const initialId = prospect.initial_message_id || inReplyTo;
    references = initialId === inReplyTo ? initialId : `${initialId} ${inReplyTo}`;
  }

  let allProspectsForBalance = null;
  if (!fromOverride && step === 1 && configuredInboxes.length > 1 && typeof getProspectsFn === 'function') {
    try {
      allProspectsForBalance = await getProspectsFn({});
    } catch (balErr) {
      console.warn('[Outreach] Inbox balance lookup skipped:', balErr.message);
    }
  }

  const chosenFrom =
    fromOverride ||
    selectBalancedFromForStep({
      step,
      stages,
      prospects: allProspectsForBalance,
      configuredInboxes,
    });

  console.log(`[Outreach MIME] Dispatching Stage ${step} to ${prospect.email}${chosenFrom ? ` via ${chosenFrom}` : ''}`);
  if (inReplyTo) {
    console.log(`[Outreach MIME Threading] In-Reply-To: ${inReplyTo} | References: ${references}`);
  }

  const emailRes = await sendEmailFn({
    to: prospect.email.trim(),
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    ...(chosenFrom ? { from: chosenFrom } : {}),
    messageId,
    inReplyTo,
    references,
  });

  if (!emailRes?.success) {
    return { success: false, error: emailRes?.error || 'Email dispatch failed' };
  }

  const nowIso = new Date().toISOString();
  let nextStages = {
    ...stages,
    [String(step)]: {
      ...stageObj,
      status: 'sent',
      manualDraftHold: false,
      sentAt: nowIso,
      sentFrom: emailRes.from || '',
      messageId: emailRes.messageId || messageId,
      updatedAt: nowIso,
    },
  };

  if (step === 1) {
    nextStages = autoArmFollowUpStages(nextStages, nowIso).stages;
  }

  const nextPendingStep = getNextPendingStep(nextStages, step);
  const nextDelayDays = nextPendingStep ? nextStages[String(nextPendingStep)]?.delayDays : null;
  const nextDueAt = nextPendingStep ? calculateNextDueAt(step, new Date(), nextDelayDays) : null;
  const finalStatus = nextPendingStep ? 'active' : 'completed';

  const updates = {
    status: finalStatus,
    current_step: step,
    last_sent_at: nowIso,
    next_due_at: nextDueAt,
    last_message_id: messageId,
    initial_message_id: prospect.initial_message_id || messageId,
    original_subject: step === 1 ? rendered.subject : prospect.original_subject || rendered.subject,
    qual_breakdown: withUpdatedStagesInQualBreakdown(prospect.qual_breakdown, nextStages),
  };

  const updatedProspect = await updateProspectFn(prospect.id, updates);

  if (notifyTelegram && typeof sendTelegramFn === 'function') {
    const sentEst = DateTime.fromISO(nowIso).setZone(config.timezone).toFormat('LLL dd, hh:mm a') + ' EST';
    const nextEst = nextDueAt
      ? DateTime.fromISO(nextDueAt).setZone(config.timezone).toFormat('ccc LLL dd, hh:mm a') + ' EST'
      : 'Sequence Completed';
    const nextIst = nextDueAt
      ? DateTime.fromISO(nextDueAt).setZone('Asia/Kolkata').toFormat('ccc LLL dd, hh:mm a') + ' IST'
      : '—';
    try {
      await sendTelegramFn(
        `📤 <b>Email Dispatched (Step ${step}/4)</b>\n\n` +
          `Business: <b>${prospect.clinic_name || 'N/A'}</b>\n` +
          `Owner: ${prospect.doctor_name || 'N/A'}\n` +
          `To: <code>${prospect.email}</code>\n` +
          `From: <code>${emailRes.from || 'Configured Sender'}</code>\n` +
          `Subject: <i>${rendered.subject}</i>\n` +
          `Sent At: ${sentEst}\n` +
          `Next Step (Step ${nextPendingStep || '-'}): ${nextDueAt ? `${nextEst} (${nextIst})` : nextEst}`
      );
    } catch (tgErr) {
      console.warn('[Outreach] Telegram dispatch notification failed:', tgErr.message);
    }
  }

  return {
    success: true,
    step,
    prospect: updatedProspect,
    stages: nextStages,
    messageId,
    nextDueAt,
    emailResult: emailRes,
  };
}

/**
 * Update editable Business Name, Owner/Prospect Name, and Email in one clean call.
 */
export async function updateProspectContact(
  prospectId,
  { doctorName, clinicName, email } = {},
  { getProspectFn = getProspectById, updateProspectFn = updateProspect } = {}
) {
  const prospect = await getProspectFn(prospectId);
  if (!prospect) {
    return { success: false, statusCode: 404, error: 'Prospect not found' };
  }

  const updates = {};
  if (clinicName !== undefined) {
    updates.clinic_name = normalizeBusinessName(String(clinicName || '').trim()) || prospect.clinic_name;
  }
  if (doctorName !== undefined) {
    updates.doctor_name = String(doctorName || '').trim() || null;
  }

  if (email !== undefined) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      return { success: false, statusCode: 400, error: 'Please enter a valid email address.' };
    }
    if (cleanEmail !== String(prospect.email || '').trim().toLowerCase()) {
      const conflict = await getProspectFn(cleanEmail);
      if (conflict && String(conflict.id) !== String(prospect.id)) {
        return {
          success: false,
          statusCode: 409,
          error: `Email ${cleanEmail} already belongs to another prospect (${conflict.clinic_name || conflict.id}).`,
        };
      }
      updates.email = cleanEmail;
    }
  }

  const updated = await updateProspectFn(prospect.id, updates);
  if (!updated) {
    return { success: false, statusCode: 500, error: 'Failed to save prospect contact details.' };
  }

  return {
    success: true,
    prospect: updated,
    stages: getProspectStages(updated),
  };
}

/**
 * Save, approve, unapprove, or skip an individual stage (1–4) for a prospect.
 */
export async function updateProspectStage(
  prospectId,
  stepNumber,
  { subject, body, context, delayDays, senderEmail, action = 'save', cascadeFollowUps = true, strictValidation = false, skipValidation = false } = {},
  { getProspectFn = getProspectById, updateProspectFn = updateProspect } = {}
) {
  const step = Number(stepNumber);
  if (!STAGE_NUMBERS.includes(step)) {
    return { success: false, statusCode: 400, error: `Invalid stage number: ${stepNumber}` };
  }

  const prospect = await getProspectFn(prospectId);
  if (!prospect) {
    return { success: false, statusCode: 404, error: 'Prospect not found' };
  }

  const stages = getProspectStages(prospect);
  const current = stages[String(step)];
  if (current.status === 'sent') {
    return { success: false, statusCode: 409, error: `Stage ${step} has already been sent and is locked.` };
  }

  let nextSenderEmail = current.senderEmail || '';
  if (senderEmail !== undefined) {
    const cleanedSender = String(senderEmail || '').trim().toLowerCase();
    if (cleanedSender && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanedSender)) {
      return { success: false, statusCode: 400, error: `Invalid sending mailbox email: ${senderEmail}` };
    }
    nextSenderEmail = cleanedSender;
  }
  const senderChanged = nextSenderEmail !== (current.senderEmail || '');

  const nextSubject = subject !== undefined ? String(subject).trim() : current.subject;
  const nextBody = body !== undefined ? stripFooterForEditor(String(body)) : current.body;
  const nextContext = context !== undefined ? String(context).trim() : current.context;

  if (action !== 'skip' && (!nextSubject || !nextBody)) {
    return { success: false, statusCode: 400, error: 'Both subject and email message body are required.' };
  }

  let validation = null;
  if (action !== 'skip') {
    validation = validateStageCopy({
      subject: nextSubject,
      body: nextBody,
      stageNumber: step,
      stage1Subject: stages['1']?.subject || '',
      niche: prospect.niche || 'hvac',
    });
    if (!skipValidation) {
      const blockingErrors = strictValidation
        ? validation.errors
        : validation.errors.filter(
            (msg) => !/^Subject line must be|^Stage \d+ subject must/i.test(msg)
          );
      if (blockingErrors.length > 0) {
        return {
          success: false,
          statusCode: 400,
          validation,
          error: `Stage ${step} failed Harvey validation: ${blockingErrors.join(' ')}`,
        };
      }
    }
  }

  const contentChanged = nextSubject !== current.subject || nextBody !== current.body;
  let nextStatus = current.status;
  let approvedAt = current.approvedAt;
  let manualDraftHold = Boolean(current.manualDraftHold);

  if (action === 'approve') {
    nextStatus = 'approved';
    approvedAt = new Date().toISOString();
    manualDraftHold = false;
  } else if (action === 'unapprove' || (action === 'save' && contentChanged && current.status === 'approved')) {
    nextStatus = 'draft';
    approvedAt = null;
    if (action === 'unapprove') {
      manualDraftHold = true;
    }
  } else if (action === 'skip') {
    nextStatus = 'skipped';
    approvedAt = null;
    manualDraftHold = false;
  }

  const nextDelayDays =
    step === 1
      ? 0
      : delayDays !== undefined && delayDays !== null && Number.isFinite(Number(delayDays))
      ? Math.max(0, Math.min(30, Math.round(Number(delayDays))))
      : current.delayDays;
  const delayChanged = nextDelayDays !== current.delayDays;

  const nowIso = new Date().toISOString();
  let nextStages = {
    ...stages,
    [String(step)]: {
      ...current,
      subject: nextSubject || current.subject,
      body: nextBody || current.body,
      context: nextContext,
      delayDays: nextDelayDays,
      timing: formatDelayTimingLabel(step, nextDelayDays),
      senderEmail: nextSenderEmail,
      status: nextStatus,
      manualDraftHold,
      customized: Boolean(current.customized || contentChanged || delayChanged || senderChanged || nextContext !== current.context),
      approvedAt,
      updatedAt: nowIso,
    },
  };

  let autoArmedCount = 0;
  if (step === 1 && action === 'approve' && cascadeFollowUps) {
    const armed = autoArmFollowUpStages(nextStages, nowIso);
    nextStages = armed.stages;
    autoArmedCount = armed.autoArmedCount;
  }

  const qb = withUpdatedStagesInQualBreakdown(prospect.qual_breakdown, nextStages);
  const nextPendingStep = getNextPendingStep(nextStages, prospect.current_step || 0);
  const hasRemainingPending = Boolean(nextPendingStep);
  const shouldRecalcDue =
    delayChanged && prospect.status === 'active' && nextPendingStep === step && Boolean(prospect.last_sent_at);

  const updates = {
    qual_breakdown: qb,
    ...(step === 1 && nextSubject ? { original_subject: nextSubject } : {}),
    ...(shouldRecalcDue ? { next_due_at: calculateNextDueAt(step - 1, new Date(prospect.last_sent_at), nextDelayDays) } : {}),
    ...(action === 'skip' && prospect.status === 'active' && !hasRemainingPending
      ? { status: 'completed', next_due_at: null }
      : {}),
  };

  const updated = await updateProspectFn(prospect.id, updates);
  if (!updated) {
    return { success: false, statusCode: 500, error: 'Failed to save stage changes.' };
  }

  return {
    success: true,
    step,
    autoArmedCount,
    stage: nextStages[String(step)],
    stages: nextStages,
    prospect: updated,
    validation,
  };
}

/**
 * Approve all unsent, unskipped stages (1–4) for a prospect in one step after user review.
 */
export async function approveAllUnsentStages(
  prospectId,
  steps = STAGE_NUMBERS,
  { getProspectFn = getProspectById, updateProspectFn = updateProspect } = {}
) {
  const prospect = await getProspectFn(prospectId);
  if (!prospect) {
    return { success: false, statusCode: 404, error: 'Prospect not found' };
  }

  const stages = getProspectStages(prospect);
  const nowIso = new Date().toISOString();
  const targetSet = new Set(steps.map((s) => Number(s)));
  const nextStages = { ...stages };
  let approvedCount = 0;

  for (const stepNum of STAGE_NUMBERS) {
    const key = String(stepNum);
    const st = nextStages[key];
    if (!targetSet.has(stepNum) || !st || st.status === 'sent' || st.status === 'skipped') continue;
    nextStages[key] = {
      ...st,
      status: 'approved',
      manualDraftHold: false,
      approvedAt: nowIso,
      updatedAt: nowIso,
    };
    approvedCount++;
  }

  const updated = await updateProspectFn(prospect.id, {
    qual_breakdown: withUpdatedStagesInQualBreakdown(prospect.qual_breakdown, nextStages),
  });
  if (!updated) {
    return { success: false, statusCode: 500, error: 'Failed to approve sequence stages.' };
  }

  return { success: true, approvedCount, stages: nextStages, prospect: updated };
}

/**
 * Regenerate personalized copy for unsent stage(s) from the latest prospect contact & brief info.
 */
export async function regenerateStagesForProspect(
  prospectId,
  { stepNumber = null } = {},
  { getProspectFn = getProspectById, updateProspectFn = updateProspect } = {}
) {
  const prospect = await getProspectFn(prospectId);
  if (!prospect) {
    return { success: false, statusCode: 404, error: 'Prospect not found' };
  }

  const currentStages = getProspectStages(prospect);
  const freshStages = generatePersonalizedStages(prospect, { preserveExistingLegacyDraft: false });
  const nextStages = { ...currentStages };

  for (const num of STAGE_NUMBERS) {
    if (stepNumber !== null && Number(stepNumber) !== num) continue;
    const key = String(num);
    if (currentStages[key]?.status === 'sent') continue;
    nextStages[key] = {
      ...freshStages[key],
      status: 'draft',
      approvedAt: null,
    };
  }

  const updated = await updateProspectFn(prospect.id, {
    qual_breakdown: withUpdatedStagesInQualBreakdown(prospect.qual_breakdown, nextStages),
  });
  if (!updated) {
    return { success: false, statusCode: 500, error: 'Failed to regenerate stage drafts.' };
  }

  return { success: true, stages: nextStages, prospect: updated };
}

export { preserveEmailStages };

/**
 * Mark prospect as replied (stops any future follow-up)
 */
export async function markProspectReplied(idOrEmail) {
  const prospect = await getProspectById(idOrEmail);
  if (!prospect) {
    return { success: false, error: 'Prospect not found' };
  }

  const updated = await updateProspect(prospect.id, {
    status: 'replied',
    next_due_at: null,
  });

  const msg = `🎯 <b>PROSPECT REPLIED!</b>\n\nClinic: <b>${prospect.clinic_name || 'N/A'}</b>\nDoctor: ${prospect.doctor_name || 'N/A'}\nEmail: <code>${prospect.email}</code>\nStatus: Sequence stopped. Ready for discovery call booking!`;
  await sendTelegram(msg);

  return { success: true, prospect: updated };
}

/**
 * CAN-SPAM Unsubscribe Handler
 */
export async function unsubscribeProspect(email) {
  const prospect = await getProspectById(email);
  if (!prospect) {
    return { success: false, error: 'Prospect not found' };
  }

  const updated = await updateProspect(prospect.id, {
    status: 'unsubscribed',
    next_due_at: null,
  });

  console.log(`[Outreach] Unsubscribed prospect ${prospect.email}`);
  return { success: true, prospect: updated };
}

/**
 * Activate a prospect: sends Step 1 immediately and schedules Step 2
 */
export async function activateProspect(idOrEmail) {
  const prospect = await getProspectById(idOrEmail);
  if (!prospect) {
    return { success: false, error: 'Prospect not found' };
  }

  return await sendOutreachStep({ prospectId: prospect.id, stepNumber: 1 });
}

/**
 * Computes real-time pipeline counts & HVAC study call targets from Supabase.
 */
export async function getLivePipelineSnapshot({ supabaseFetchFn = supabaseFetch } = {}) {
  try {
    const rows = await fetchAllProspectPages(
      '/prospects?select=id,clinic_name,doctor_name,city,phone,niche,status,current_step,last_sent_at&order=created_at.desc,id.desc',
      { supabaseFetchFn, label: 'pipeline snapshot' }
    );
    const hvacRows = rows.filter((r) => r.niche === 'hvac');
    const hvacWithPhoneList = hvacRows.filter((r) => r.phone && String(r.phone).trim());
    return {
      totalLeads: rows.length,
      hvacLeads: hvacRows.length,
      hvacWithPhone: hvacWithPhoneList.length,
      pendingLeads: rows.filter((r) => r.status === 'pending').length,
      activeLeads: rows.filter((r) => r.status === 'active').length,
      repliedLeads: rows.filter((r) => r.status === 'replied').length,
      bookedLeads: rows.filter((r) => r.status === 'meeting_booked').length,
      emailsSent: rows.filter((r) => Boolean(r.last_sent_at) || Number(r.current_step || 0) > 0).length,
      hvacCallTargets: hvacWithPhoneList.slice(0, 5).map((r) => ({
        clinicName: r.clinic_name || 'HVAC Shop',
        city: r.city || 'US',
        phone: r.phone,
        status: r.status || 'pending',
      })),
    };
  } catch (err) {
    console.error('[OutreachService] Snapshot error:', err.message);
    return {
      totalLeads: 0,
      hvacLeads: 0,
      hvacWithPhone: 0,
      pendingLeads: 0,
      activeLeads: 0,
      repliedLeads: 0,
      bookedLeads: 0,
      emailsSent: 0,
      hvacCallTargets: [],
    };
  }
}
