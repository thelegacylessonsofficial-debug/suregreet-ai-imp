/**
 * SureGreet AI — Shared View Helpers, Modals & Client Workspace Controller
 *
 * Single source of truth shared between Pipeline CRM (`/outreach/prospects`) and
 * Email Automation (`/outreach/automation`) so there is zero duplicated HTML/JS logic.
 */

import { getSvgIcon } from './saasLayout.js';
import {
  buildProspectBrief,
  getNextPendingStep,
  getProspectStages,
  isPlaceholderOwnerName,
  isSendableEmail,
} from '../services/stageSequenceService.js';

export function formatEstShort(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }) + ' EST';
}

export function extractShortMailboxEmail(sentFrom) {
  if (!sentFrom) return '';
  const m = String(sentFrom).match(/<([^>]+)>/);
  const email = (m ? m[1] : String(sentFrom)).trim();
  return email.includes('@') ? email.toLowerCase() : '';
}

export function formatShortSenderHandle(sentFrom) {
  const email = extractShortMailboxEmail(sentFrom);
  if (!email) return '';
  return `${email.split('@')[0]}@`;
}

export function getAvailableSenderEmails(mailerState = {}) {
  const candidates = [
    ...(Array.isArray(mailerState.sendingEmails) ? mailerState.sendingEmails : []),
    ...(Array.isArray(mailerState.activeInboxes) ? mailerState.activeInboxes : []),
  ];
  const seen = new Set();
  for (const item of candidates) {
    const email = extractShortMailboxEmail(item);
    if (email) seen.add(email);
  }
  return [...seen];
}

export function getPredictedStepSender(p = {}, stepNum = 1, defaultNextEmail = '') {
  const num = Number(stepNum) || 1;
  if (num > 1 && p?.stages) {
    for (let s = num - 1; s >= 1; s--) {
      const prior = p.stages[String(s)];
      const priorEmail = extractShortMailboxEmail(prior?.sentFrom || prior?.senderEmail);
      if (priorEmail) return priorEmail;
    }
  }
  return extractShortMailboxEmail(defaultNextEmail);
}

export function renderStepSenderSelectHtml(
  prospectId,
  stepNum,
  selectedEmail = '',
  availableEmails = [],
  predictedEmail = ''
) {
  const normalizedSelected = extractShortMailboxEmail(selectedEmail);
  const normalizedPredicted = extractShortMailboxEmail(predictedEmail);
  const emails = [...availableEmails];
  if (normalizedSelected && !emails.includes(normalizedSelected)) {
    emails.push(normalizedSelected);
  }
  const autoLabel = normalizedPredicted
    ? `Auto (50/50 -> ${normalizedPredicted.split('@')[0]}@)`
    : 'From: Auto (50/50)';
  const opts = [
    `<option value="" ${!normalizedSelected ? 'selected' : ''}>${escapeHtml(autoLabel)}</option>`,
    ...emails.map(
      (email) =>
        `<option value="${escapeHtml(email)}" ${normalizedSelected === email ? 'selected' : ''}>From: ${escapeHtml(email.split('@')[0])}@</option>`
    ),
  ].join('');

  const previewLine = normalizedSelected
    ? `<div class="text-[9px] font-mono text-emerald-400 font-semibold truncate max-w-[185px]" title="Pinned: ${escapeHtml(normalizedSelected)}">Pinned: ${escapeHtml(normalizedSelected)}</div>`
    : normalizedPredicted
    ? `<div class="text-[9px] font-mono text-[var(--text-muted)] truncate max-w-[185px]" title="Will send via: ${escapeHtml(normalizedPredicted)}">Will send via: ${escapeHtml(normalizedPredicted)}</div>`
    : '';

  return `<select onchange="quickSetStepSender('${escapeHtml(prospectId)}', ${Number(stepNum)}, this.value)" aria-label="Select sending email for Step ${Number(stepNum)}" class="w-full max-w-[185px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-1.5 py-1 text-[10px] font-mono text-[var(--text-primary)] focus:outline-none focus:border-cyan-500 cursor-pointer">${opts}</select>${previewLine}`;
}

export function formatSenderMailboxBadgeHtml(sentFrom) {
  const email = extractShortMailboxEmail(sentFrom);
  if (!email) return '';
  const isValue = email.startsWith('value@');
  const palette = isValue
    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
    : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300';
  return `<div class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold ${palette}">From: ${escapeHtml(email)}</div>`;
}

export function getStepTimelineText(p, stepNum) {
  const st = p.stages?.[String(stepNum)];
  if (!st) return '';
  if (st.status === 'sent') {
    const t = formatEstShort(st.sentAt || p.last_sent_at);
    return t ? `Sent ${t}` : 'Dispatched';
  }
  if (st.status === 'skipped') return 'Skipped';
  const nextDueStep = getNextPendingStep(p.stages, p.current_step || 0);
  if (Number(stepNum) === nextDueStep && p.next_due_at) {
    const dueDate = new Date(p.next_due_at);
    const label = formatEstShort(p.next_due_at);
    if (!Number.isNaN(dueDate.getTime()) && dueDate <= new Date()) {
      return st.status === 'approved' ? `Due Now (${label})` : `Waiting Verify (${label})`;
    }
    return `Next: ${label}`;
  }
  return st.timing || (Number(stepNum) === 1 ? 'Manual / Queue' : '+2 Biz Days');
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatUsPhone(raw) {
  if (!raw) return '';
  const digits = String(raw).replace(/\D/g, '');
  let tenDigits = digits;
  if (digits.length === 11 && digits.startsWith('1')) {
    tenDigits = digits.slice(1);
  } else if (digits.length > 10) {
    tenDigits = digits.slice(-10);
  }
  if (tenDigits.length === 10) {
    return `(${tenDigits.slice(0, 3)}) ${tenDigits.slice(3, 6)}-${tenDigits.slice(6)}`;
  }
  return raw;
}

export function getStageBadgeClass(status) {
  if (status === 'sent') return 'bg-blue-500/15 text-blue-300 border-blue-500/35';
  if (status === 'approved') return 'bg-emerald-500/15 text-[var(--accent-emerald)] border-emerald-500/35';
  if (status === 'skipped') return 'bg-slate-500/10 text-[var(--text-muted)] border-[var(--border-subtle)] line-through opacity-60';
  return 'bg-amber-500/10 text-amber-400 border-amber-500/30';
}

export function getStageStatusLabel(status, { verbose = false } = {}) {
  if (status === 'sent') return 'Sent';
  if (status === 'approved') return verbose ? 'Verified' : 'Verified';
  if (status === 'skipped') return 'Skipped';
  return verbose ? 'Pending' : 'Pending';
}

export function enrichProspectsForView(list = []) {
  return list.map((p) => {
    const stages = getProspectStages(p);
    const brief = buildProspectBrief(p);
    const stageValues = [1, 2, 3, 4].map((num) => stages[String(num)]);
    const hasPendingStep = stageValues.some((st) => st.status === 'draft');
    const hasVerifiedStep = stageValues.some((st) => st.status === 'approved');
    const sentCount = stageValues.filter((st) => st.status === 'sent').length;
    const verifiedCount = stageValues.filter((st) => st.status === 'approved').length;
    const allUnsentVerified = stageValues.every((st) => st.status === 'approved' || st.status === 'sent' || st.status === 'skipped');
    const emailReady = isSendableEmail(p.email);
    const ownerPlaceholder = isPlaceholderOwnerName(p.doctor_name, p.clinic_name);

    return {
      ...p,
      stages,
      brief,
      hasDraftWaiting: hasPendingStep,
      hasApprovedReady: hasVerifiedStep,
      sentCount,
      verifiedCount,
      allUnsentVerified,
      emailReady,
      ownerPlaceholder,
    };
  });
}

export function serializeProspectsForClient(enrichedList = []) {
  return JSON.stringify(
    enrichedList.map((p) => ({
      id: p.id,
      clinic_name: p.clinic_name || '',
      doctor_name: p.doctor_name || '',
      email: p.email || '',
      phone: p.phone || '',
      city: p.city || '',
      niche: p.niche || 'hvac',
      treatment: p.treatment || '',
      website_url: p.website_url || '',
      status: p.status || 'pending',
      current_step: p.current_step || 0,
      qual_score: p.qual_score ?? null,
      qual_grade: p.qual_grade || '',
      review_count: p.review_count ?? null,
      google_rating: p.google_rating ?? null,
      specific_observation: p.specific_observation || '',
      notes: p.notes || '',
      last_sent_at: p.last_sent_at || null,
      next_due_at: p.next_due_at || null,
      brief: p.brief,
      stages: p.stages,
      emailReady: p.emailReady,
      ownerPlaceholder: p.ownerPlaceholder,
    }))
  )
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderEmailWorkspaceModalsAndScripts({
  clientProspectsJson,
  mailerState = {},
  ownerEmail = 'architd062@gmail.com',
  defaultFilter = 'trades',
  nextAutoEmail = '',
}) {
  const availableSenderEmails = getAvailableSenderEmails(mailerState);
  const availableSendersJson = JSON.stringify(availableSenderEmails).replace(/</g, '\\u003c');
  const nextAutoJson = JSON.stringify(extractShortMailboxEmail(nextAutoEmail)).replace(/</g, '\\u003c');
  return `
    <!-- Per-Prospect 4-Stage Email Workspace Modal -->
    <div id="emailWorkspaceModal" class="hidden fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm">
      <div class="bg-[var(--bg-card)] border border-[var(--border-strong)] rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-xs">
        
        <!-- Top Header: Business Name + Lead Brief (Left) & Editable Owner/Email Corner Box (Right) -->
        <div class="p-4 sm:p-5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          
          <!-- Left: Business Name & Brief -->
          <div class="lg:col-span-7 space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <h2 id="wsHeadingBusiness" class="text-base sm:text-lg font-extrabold text-[var(--text-primary)] tracking-tight">Business Name</h2>
                  <span id="wsScoreBadge" class="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-emerald-500/15 text-[var(--accent-emerald)] border border-emerald-500/30">Score</span>
                </div>
                <p id="wsMetaLine" class="text-[11px] text-[var(--text-muted)] mt-0.5 font-mono">City • Phone • Website</p>
              </div>
              <button type="button" onclick="closeEmailWorkspace()" aria-label="Close workspace" class="lg:hidden p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer">${getSvgIcon('close', 'w-4 h-4')}</button>
            </div>

            <div class="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-1">
              <div class="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-cyan)]">Prospect Brief (Why We Are Writing)</div>
              <p id="wsBriefSummary" class="text-[11px] text-[var(--text-primary)] leading-relaxed"></p>
            </div>
          </div>

          <!-- Top-Right Corner: Editable Business Name, Owner Name & Email Box -->
          <div class="lg:col-span-5 bg-[var(--bg-card)] border border-[var(--border-strong)] rounded-xl p-3.5 space-y-2.5 relative">
            <div class="flex items-center justify-between">
              <span class="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-emerald)]">Recipient Corner (Editable Anytime)</span>
              <button type="button" onclick="closeEmailWorkspace()" aria-label="Close workspace" class="hidden lg:inline-flex p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer">${getSvgIcon('close', 'w-4 h-4')}</button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Business Name</label>
                <input id="wsBusinessInput" type="text" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-emerald-500" />
              </div>
              <div>
                <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Owner / Prospect Name</label>
                <input id="wsOwnerInput" type="text" placeholder="e.g. Brian Hunter" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-emerald-500" />
              </div>
            </div>

            <div>
              <div class="flex items-center justify-between mb-1">
                <label class="text-[10px] font-semibold text-[var(--text-muted)]">Recipient Email (Swappable)</label>
                <span id="wsEmailReadyBadge" class="text-[10px] font-mono"></span>
              </div>
              <input id="wsEmailInput" type="email" placeholder="owner@company.com" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-emerald-500" />
            </div>

            <div class="flex items-center justify-end pt-0.5">
              <button type="button" id="btnSaveContact" onclick="saveCornerContact()" class="px-3 py-1.5 rounded-lg bg-[var(--accent-emerald)] hover:opacity-90 text-black font-bold text-[11px] transition cursor-pointer shrink-0">
                Save Contact
              </button>
            </div>
          </div>
        </div>

        <!-- Middle Body: 4 Stage Selector Tabs + Customizable Stage Editor -->
        <div class="p-4 sm:p-5 overflow-y-auto custom-scrollbar flex-1 space-y-4">
          <div id="wsStageTabs" class="grid grid-cols-2 sm:grid-cols-4 gap-2.5"></div>

          <div id="wsSentBanner" class="hidden p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-300 text-[11px] font-semibold flex items-center justify-between">
            <span id="wsSentText">This stage has already been sent and is locked for audit accuracy.</span>
          </div>

          <div class="space-y-3 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4">
            <div class="flex items-center justify-between flex-wrap gap-2">
              <div class="flex items-center gap-2">
                <span id="wsActiveStageTitle" class="text-sm font-bold text-[var(--text-primary)]">Stage 1 · Initial Outreach</span>
                <span id="wsActiveStageBadge" class="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono border">Pending</span>
              </div>
              <div class="flex items-center gap-3 flex-wrap">
                <label id="wsStageSenderWrap" class="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span>Send From:</span>
                  <select id="wsStageSenderSelect" onchange="updateWorkspaceSenderHint()" class="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-lg px-2 py-1 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-cyan-500 cursor-pointer">
                    <option value="">Auto (50/50 Balanced)</option>
                  </select>
                </label>
                <label id="wsStageDelayWrap" class="hidden inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span>Wait (Biz Days):</span>
                  <input id="wsStageDelayInput" type="number" min="0" max="30" value="2" class="w-14 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-lg px-2 py-1 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-cyan-500" />
                </label>
                <span id="wsStageWordCount" class="text-[11px] font-mono text-[var(--text-muted)]">0 words</span>
              </div>
            </div>
            <div id="wsStageSenderHint" class="text-[10px] font-mono text-[var(--text-muted)]"></div>

            <div>
              <label class="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">Stage Context / Brief Note (Editable)</label>
              <input id="wsStageContextInput" type="text" placeholder="What specific leak or angle this stage covers..." class="w-full bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs text-[var(--text-secondary)] focus:outline-none focus:border-cyan-500" />
            </div>

            <div>
              <label class="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">Email Subject Line (Customizable Per Stage)</label>
              <input id="wsStageSubjectInput" type="text" class="w-full bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs font-mono font-semibold text-[var(--accent-cyan)] focus:outline-none focus:border-cyan-500" />
            </div>

            <div>
              <label class="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mb-1">Personalized Email Message (Fully Editable)</label>
              <textarea id="wsStageBodyInput" rows="9" oninput="updateStageWordCount()" class="w-full bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl p-3 text-xs font-mono text-[var(--text-primary)] leading-relaxed focus:outline-none focus:border-emerald-500 resize-y"></textarea>
            </div>
          </div>
        </div>

        <!-- Bottom Action Bar -->
        <div class="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div class="flex items-center gap-2 flex-wrap">
            <button type="button" id="btnRegenStage" onclick="regenerateActiveStage()" class="px-3 py-2 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold transition cursor-pointer">
              Regenerate Stage
            </button>
            <button type="button" id="btnSkipStage" onclick="saveActiveStage('skip')" class="px-3 py-2 rounded-xl bg-[var(--bg-card)] hover:bg-rose-500/10 border border-[var(--border-subtle)] hover:border-rose-500/30 text-[var(--text-secondary)] hover:text-rose-400 text-xs font-semibold transition cursor-pointer">
              Skip Stage
            </button>
            <button type="button" id="btnApproveAllStages" onclick="approveAllUnsentStagesForProspect()" class="px-3 py-2 rounded-xl bg-[var(--bg-card)] hover:bg-emerald-500/10 border border-emerald-500/30 text-[var(--accent-emerald)] text-xs font-semibold transition cursor-pointer">
              Verify All Unsent (1–4)
            </button>
          </div>

          <div class="flex items-center gap-2 flex-wrap justify-end">
            <button type="button" id="btnSaveStageDraft" onclick="saveActiveStage('save')" class="px-4 py-2 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-xs font-bold transition cursor-pointer">
              Save Draft
            </button>
            <button type="button" id="btnApproveStage" onclick="saveActiveStage('approve')" class="px-4 py-2 rounded-xl bg-[var(--accent-emerald)] hover:opacity-90 text-black text-xs font-extrabold transition cursor-pointer shadow-md">
              Verify &amp; Approve Stage
            </button>
            <button type="button" id="btnSendStageNow" onclick="approveAndSendActiveStage()" class="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold transition cursor-pointer shadow-md flex items-center gap-1.5">
              ${getSvgIcon('send', 'w-3.5 h-3.5')}
              <span>Verify &amp; Send Now</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Add Custom Prospect Modal -->
    <div id="addProspectModal" class="hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div class="bg-[var(--bg-card)] border border-[var(--border-strong)] rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl text-xs">
        <div class="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <h3 class="text-sm font-bold text-[var(--text-primary)]">Add Prospect &amp; Generate 4 Personalized Stages</h3>
          <button type="button" onclick="closeAddProspectModal()" class="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer">${getSvgIcon('close', 'w-4 h-4')}</button>
        </div>
        <div class="space-y-3">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Business Name *</label>
              <input id="newClinicName" type="text" placeholder="e.g. Cornwell Plumbing" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Owner / Prospect Name</label>
              <input id="newDoctorName" type="text" placeholder="e.g. Brian Hunter" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]" />
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Email *</label>
              <input id="newEmail" type="email" placeholder="owner@company.com" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text-primary)]" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Phone</label>
              <input id="newPhone" type="text" placeholder="+1 317-747-2166" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text-primary)]" />
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">City, State</label>
              <input id="newCity" type="text" placeholder="Carmel, IN" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]" />
            </div>
            <div>
              <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Trade Niche</label>
              <select id="newNiche" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]">
                <option value="plumbing">Plumbing</option>
                <option value="hvac">HVAC</option>
                <option value="roofing">Roofing</option>
                <option value="electrical">Electrical</option>
                <option value="water_damage">Restoration</option>
              </select>
            </div>
          </div>
          <div>
            <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Website URL</label>
            <input id="newWebsite" type="url" placeholder="https://cornwellplumbing.com" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text-primary)]" />
          </div>
          <div>
            <label class="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Audit Observation / Personalization Hook</label>
            <textarea id="newObservation" rows="2" placeholder="e.g. Closed weekends, running Google Ads, emergency form goes to callback request" class="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"></textarea>
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button type="button" onclick="closeAddProspectModal()" class="px-4 py-2 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] font-semibold cursor-pointer">Cancel</button>
          <button type="button" id="btnCreateProspect" onclick="submitAddProspect()" class="px-4 py-2 rounded-xl bg-[var(--accent-emerald)] text-black font-extrabold cursor-pointer">Create &amp; Open 4-Stage Editor</button>
        </div>
      </div>
    </div>

    <!-- Outbound Email Transport & Diagnostics Modal -->
    <div id="emailSetupModal" class="hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div class="bg-[var(--bg-card)] border border-[var(--border-strong)] rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto text-xs">
        <div class="flex items-start justify-between border-b border-[var(--border-subtle)] pb-3">
          <div class="space-y-0.5">
            <div class="flex items-center gap-2">
              <h3 class="text-sm font-bold text-[var(--text-primary)]">Outbound Email Connection &amp; Diagnostics</h3>
              <span id="emailCheckStatusBadge" class="px-2.5 py-0.5 rounded-full text-[10px] font-bold font-mono border border-[var(--border-subtle)] text-[var(--text-muted)]">CHECKING</span>
            </div>
            <p class="text-[var(--text-secondary)]">Active Sender: <span class="font-mono text-[var(--text-primary)]">${escapeHtml(mailerState.currentSender || ownerEmail)}</span></p>
          </div>
          <button type="button" onclick="closeEmailSetupModal()" aria-label="Close email modal" class="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer">${getSvgIcon('close', 'w-4 h-4')}</button>
        </div>

        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-semibold text-[var(--text-primary)]">Live Mailer Transport Check</span>
            <button type="button" onclick="runEmailConnectionCheck()" class="text-[11px] font-semibold text-[var(--accent-cyan)] hover:underline cursor-pointer inline-flex items-center gap-1">${getSvgIcon('refresh', 'w-3 h-3')}<span>Re-Check</span></button>
          </div>
          <pre id="emailCheckOutput" class="p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">Click Re-Check to test active outbound email transports.</pre>
        </div>

        <div class="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-3">
          <input id="diagRecipientInput" type="email" value="${escapeHtml(ownerEmail || 'architd062@gmail.com')}" placeholder="architd062@gmail.com" class="flex-1 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-cyan-500">
          <button type="button" id="btnSendDiagEmail" onclick="sendDiagnosticTestEmail()" class="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs transition cursor-pointer shrink-0">Send Test Email</button>
        </div>

        <div class="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h4 class="font-bold text-[var(--text-primary)]">Port 443 Email Transport Setup</h4>
            <button type="button" onclick="copyAppsScriptBridge()" class="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-[var(--accent-emerald)] border border-emerald-500/30 font-semibold text-[11px] inline-flex items-center gap-1.5 cursor-pointer">${getSvgIcon('copy', 'w-3 h-3')}<span>Copy Gmail Bridge Script</span></button>
          </div>
          <p class="text-[var(--text-secondary)]">Active Inboxes: <span class="font-mono text-[var(--text-primary)]">${escapeHtml((mailerState.activeInboxes || []).join(' | ') || ownerEmail)}</span></p>
        </div>
      </div>
    </div>

    <script>
      const prospects = ${clientProspectsJson};
      const AVAILABLE_SENDER_EMAILS = ${availableSendersJson};
      const NEXT_AUTO_SENDER_EMAIL = ${nextAutoJson};
      let activeProspectId = null;
      let activeStageNum = 1;
      let currentStatusFilter = 'all';
      let currentNicheFilter = '${escapeHtml(defaultFilter)}';

      function findProspect(id) {
        return prospects.find((x) => String(x.id) === String(id));
      }

      function escClient(str) {
        return String(str == null ? '' : str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;');
      }

      function isClientSendableEmail(email) {
        const cleaned = String(email || '').trim().toLowerCase();
        if (!cleaned || /(?:%%|\\{\\{|\\}\\}|\\bsitename\\b)/.test(cleaned)) return false;
        if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(cleaned)) return false;
        const [local = '', domain = ''] = cleaned.split('@');
        if (/^email(?:info|sales|contact|admin|service|support|office|hello)/i.test(local)) return false;
        if (/^(noemail|no-email|unknown|example|johndoe|janedoe|jdoe|test|your|yourname|name|sample|demo|nobody|noreply|no-reply)$/i.test(local) || /^pending[-_.]/i.test(local)) return false;
        if (/(no-website\\.invalid|example\\.(?:com|org|net)|email\\.com|clickwisedesign\\.com)$/i.test(domain)) return false;
        const tld = domain.split('.').pop() || '';
        if (/^(?:com|net|org|io|co|biz|info|us|gov|edu)[a-z]{2,}$/i.test(tld)) return false;
        return true;
      }

      function isClientPlaceholderOwner(name) {
        const s = String(name || '').trim();
        return !s || /^(owner|founder|director|johndoe|janedoe|jdoe|unknown)/i.test(s) || s.includes('Operations Lead') || /^(?:columbus\\s+heating|katy\\s+residents)/i.test(s);
      }

      function getStagePillCls(status, isActiveTab) {
        const ring = isActiveTab ? ' ring-2 ring-cyan-400' : '';
        if (status === 'sent') return 'bg-blue-500/15 text-blue-300 border-blue-500/40' + ring;
        if (status === 'approved') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' + ring;
        if (status === 'skipped') return 'bg-slate-500/10 text-slate-400 border-slate-600/30' + ring;
        return 'bg-amber-500/10 text-amber-300 border-amber-500/35' + ring;
      }

      function statusDisplayLabel(status) {
        if (status === 'sent') return 'Sent';
        if (status === 'approved') return 'Verified';
        if (status === 'skipped') return 'Skipped';
        return 'Pending';
      }

      function formatClientEstShort(isoStr) {
        if (!isoStr) return '';
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return '';
        return d.toLocaleString('en-US', {
          timeZone: 'America/New_York',
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }) + ' EST';
      }

      function getClientNextPendingStep(stages, afterStep) {
        for (const n of [1, 2, 3, 4]) {
          if (n <= Number(afterStep || 0)) continue;
          const s = stages[String(n)];
          if (s && s.status !== 'skipped' && s.status !== 'sent') return n;
        }
        return null;
      }

      function extractClientMailboxEmail(sentFrom) {
        if (!sentFrom) return '';
        const m = String(sentFrom).match(/<([^>]+)>/);
        const email = (m ? m[1] : String(sentFrom)).trim();
        return email.indexOf('@') !== -1 ? email.toLowerCase() : '';
      }

      function formatClientSenderHandle(sentFrom) {
        const email = extractClientMailboxEmail(sentFrom);
        if (!email) return '';
        return email.split('@')[0] + '@';
      }

      function getClientPredictedStepSender(p, stepNum) {
        const num = Number(stepNum) || 1;
        if (num > 1 && p && p.stages) {
          for (let s = num - 1; s >= 1; s--) {
            const pr = p.stages[String(s)];
            const prEmail = extractClientMailboxEmail((pr && (pr.sentFrom || pr.senderEmail)) || '');
            if (prEmail) return prEmail;
          }
        }
        return extractClientMailboxEmail(NEXT_AUTO_SENDER_EMAIL || AVAILABLE_SENDER_EMAILS[0] || '');
      }

      function renderClientSenderSelectHtml(prospectId, stepNum, selectedEmail = '', predictedEmail = '') {
        const cleanSel = extractClientMailboxEmail(selectedEmail);
        const cleanPred = extractClientMailboxEmail(predictedEmail);
        const list = [...AVAILABLE_SENDER_EMAILS];
        if (cleanSel && !list.includes(cleanSel)) list.push(cleanSel);
        const autoLabel = cleanPred ? ('Auto (50/50 -> ' + cleanPred.split('@')[0] + '@)') : 'From: Auto (50/50)';
        let opts = '<option value=""' + (!cleanSel ? ' selected' : '') + '>' + escClient(autoLabel) + '</option>';
        list.forEach((em) => {
          opts += '<option value="' + escClient(em) + '"' + (cleanSel === em ? ' selected' : '') + '>From: ' + escClient(em.split('@')[0]) + '@</option>';
        });
        const previewLine = cleanSel
          ? '<div class="text-[9px] font-mono text-emerald-400 font-semibold truncate max-w-[185px]">Pinned: ' + escClient(cleanSel) + '</div>'
          : cleanPred
          ? '<div class="text-[9px] font-mono text-[var(--text-muted)] truncate max-w-[185px]">Will send via: ' + escClient(cleanPred) + '</div>'
          : '';
        return '<select onchange="quickSetStepSender(\\'' + escClient(prospectId) + '\\', ' + Number(stepNum) + ', this.value)" aria-label="Select sending email for Step ' + Number(stepNum) + '" class="w-full max-w-[185px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-1.5 py-1 text-[10px] font-mono text-[var(--text-primary)] focus:outline-none focus:border-cyan-500 cursor-pointer">' + opts + '</select>' + previewLine;
      }

      function formatClientMailboxBadgeHtml(sentFrom) {
        const email = extractClientMailboxEmail(sentFrom);
        if (!email) return '';
        const palette = email.startsWith('value@')
          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
          : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300';
        return '<div class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold ' + palette + '">From: ' + escClient(email) + '</div>';
      }

      function getClientStepTimelineText(p, num) {
        const st = p.stages && p.stages[String(num)];
        if (!st) return '';
        if (st.status === 'sent') {
          const t = formatClientEstShort(st.sentAt || p.last_sent_at);
          return t ? ('Sent ' + t) : 'Dispatched';
        }
        if (st.status === 'skipped') return 'Skipped';
        const nextStep = getClientNextPendingStep(p.stages, p.current_step || 0);
        if (Number(num) === nextStep && p.next_due_at) {
          const label = formatClientEstShort(p.next_due_at);
          const dueDate = new Date(p.next_due_at);
          if (!isNaN(dueDate.getTime()) && dueDate <= new Date()) {
            return st.status === 'approved' ? ('Due Now (' + label + ')') : ('Waiting Verify (' + label + ')');
          }
          return 'Next: ' + label;
        }
        return st.timing || (Number(num) === 1 ? 'Day 0' : '+2 Biz Days');
      }

      function openEmailWorkspace(prospectId, stepNum = 1, focusFieldId = null) {
        const p = findProspect(prospectId);
        if (!p) return;
        activeProspectId = p.id;
        activeStageNum = Number(stepNum) || 1;
        renderWorkspaceModal();
        document.getElementById('emailWorkspaceModal')?.classList.remove('hidden');
        if (focusFieldId) {
          setTimeout(() => document.getElementById(focusFieldId)?.focus(), 60);
        }
      }

      function closeEmailWorkspace() {
        document.getElementById('emailWorkspaceModal')?.classList.add('hidden');
      }

      function renderWorkspaceModal() {
        const p = findProspect(activeProspectId);
        if (!p) return;

        document.getElementById('wsHeadingBusiness').innerText = p.clinic_name || 'Unnamed Business';
        const sb = document.getElementById('wsScoreBadge');
        if (sb) {
          sb.innerText = p.qual_score != null ? (p.qual_score + '/100 ' + (p.qual_grade || '')) : 'Unscored';
        }
        document.getElementById('wsMetaLine').innerText = [
          p.city || 'US',
          p.phone || 'No phone',
          p.review_count ? ((p.google_rating || '4.8') + '★ (' + p.review_count + ' rev)') : '',
          p.website_url || '',
        ].filter(Boolean).join(' • ');

        document.getElementById('wsBriefSummary').innerText = (p.brief && (p.brief.summary || p.brief.observation)) || 'Verified business lead ready for customized outreach.';

        document.getElementById('wsBusinessInput').value = p.clinic_name || '';
        document.getElementById('wsOwnerInput').value = p.doctor_name || '';
        document.getElementById('wsEmailInput').value = p.email || '';

        const emailBadge = document.getElementById('wsEmailReadyBadge');
        if (emailBadge) {
          const valid = isClientSendableEmail(p.email);
          emailBadge.className = valid ? 'text-[10px] font-mono text-emerald-400 font-bold' : 'text-[10px] font-mono text-amber-400 font-bold';
          emailBadge.innerText = valid ? 'Valid Email' : (p.email ? 'Needs Real Email' : 'Missing Email');
        }

        const tabsEl = document.getElementById('wsStageTabs');
        if (tabsEl) {
          tabsEl.innerHTML = [1, 2, 3, 4].map((num) => {
            const st = p.stages[String(num)] || { title: 'Stage ' + num, timing: '', status: 'draft' };
            const isTab = num === activeStageNum;
            const cls = isTab
              ? 'border-cyan-400 bg-cyan-500/15 shadow-lg'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]';
            const pillCls = getStagePillCls(st.status, false);
            return '<button type="button" onclick="selectWorkspaceStage(' + num + ')" class="p-2.5 rounded-xl border text-left transition cursor-pointer ' + cls + '">' +
              '<div class="flex items-center justify-between gap-1">' +
                '<span class="font-bold text-xs text-[var(--text-primary)]">Step ' + num + '</span>' +
                '<span class="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border uppercase ' + pillCls + '">' + statusDisplayLabel(st.status) + '</span>' +
              '</div>' +
              '<div class="text-[10px] text-[var(--text-muted)] mt-1 truncate">' + escClient(st.timing || '') + '</div>' +
            '</button>';
          }).join('');
        }

        const st = p.stages[String(activeStageNum)];
        if (!st) return;

        document.getElementById('wsActiveStageTitle').innerText = st.title || ('Stage ' + activeStageNum);
        const badge = document.getElementById('wsActiveStageBadge');
        if (badge) {
          badge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold font-mono uppercase border ' + getStagePillCls(st.status, false);
          badge.innerText = statusDisplayLabel(st.status);
        }

        const ctxInput = document.getElementById('wsStageContextInput');
        const subInput = document.getElementById('wsStageSubjectInput');
        const bodyInput = document.getElementById('wsStageBodyInput');
        const delayWrap = document.getElementById('wsStageDelayWrap');
        const delayInput = document.getElementById('wsStageDelayInput');
        ctxInput.value = st.context || '';
        subInput.value = st.subject || '';
        bodyInput.value = st.body || '';
        if (delayWrap && delayInput) {
          if (activeStageNum > 1) {
            delayWrap.classList.remove('hidden');
            delayInput.value = st.delayDays != null ? String(st.delayDays) : (activeStageNum === 2 ? '2' : '3');
          } else {
            delayWrap.classList.add('hidden');
          }
        }

        const isSent = st.status === 'sent';
        const senderSelect = document.getElementById('wsStageSenderSelect');
        if (senderSelect) {
          const currentPref = extractClientMailboxEmail(st.senderEmail || '');
          const optionsList = [...AVAILABLE_SENDER_EMAILS];
          if (currentPref && !optionsList.includes(currentPref)) optionsList.push(currentPref);
          senderSelect.innerHTML =
            '<option value="">Auto (50/50 Balanced · Pin Thread)</option>' +
            optionsList
              .map(
                (em) =>
                  '<option value="' + escClient(em) + '">' + escClient(em) + '</option>'
              )
              .join('');
          senderSelect.value = currentPref;
          senderSelect.disabled = isSent || st.status === 'skipped';
        }
        updateWorkspaceSenderHint();

        ctxInput.disabled = isSent;
        subInput.disabled = isSent;
        bodyInput.disabled = isSent;
        if (delayInput) delayInput.disabled = isSent;
        const sentBanner = document.getElementById('wsSentBanner');
        const sentText = document.getElementById('wsSentText');
        sentBanner?.classList.toggle('hidden', !isSent);
        if (isSent && sentText) {
          const sentTime = formatClientEstShort(st.sentAt || p.last_sent_at);
          const fromTxt = st.sentFrom ? (' via ' + st.sentFrom) : '';
          const nextTxt = p.next_due_at ? (' • Next Step Scheduled: ' + formatClientEstShort(p.next_due_at)) : '';
          sentText.innerText = 'Sent' + (sentTime ? ' on ' + sentTime : '') + fromTxt + nextTxt + ' (locked for audit accuracy).';
        }

        ['btnSaveStageDraft', 'btnApproveStage', 'btnSendStageNow', 'btnSkipStage', 'btnRegenStage'].forEach((btnId) => {
          const b = document.getElementById(btnId);
          if (b) b.disabled = isSent;
        });

        updateStageWordCount();
      }

      function updateWorkspaceSenderHint() {
        const hintEl = document.getElementById('wsStageSenderHint');
        const senderSelect = document.getElementById('wsStageSenderSelect');
        const p = findProspect(activeProspectId);
        if (!hintEl || !senderSelect || !p) return;
        const st = p.stages && p.stages[String(activeStageNum)];
        if (!st) return;

        if (st.status === 'sent') {
          const sentEmail = extractClientMailboxEmail(st.sentFrom);
          hintEl.className = 'text-[10px] font-mono text-blue-300';
          hintEl.innerText = sentEmail ? ('Dispatched from: ' + sentEmail) : '';
          return;
        }

        let priorEmail = '';
        if (activeStageNum > 1 && p.stages) {
          for (let s = activeStageNum - 1; s >= 1; s--) {
            if (p.stages[String(s)]?.status === 'sent' && p.stages[String(s)]?.sentFrom) {
              priorEmail = extractClientMailboxEmail(p.stages[String(s)].sentFrom);
              break;
            }
          }
        }

        const selected = (senderSelect.value || '').trim().toLowerCase();
        if (!selected) {
          hintEl.className = 'text-[10px] font-mono text-[var(--text-muted)]';
          hintEl.innerText = priorEmail
            ? ('Auto will match Step 1 mailbox (' + priorEmail + ') to keep the email thread intact.')
            : 'Auto picks whichever mailbox has fewer sends today (50/50 balanced).';
        } else if (priorEmail && selected !== priorEmail) {
          hintEl.className = 'text-[10px] font-mono text-amber-400 font-semibold';
          hintEl.innerText = 'Note: Step 1 was sent via ' + priorEmail + '. Sending this step from ' + selected + ' starts a separate thread.';
        } else {
          hintEl.className = 'text-[10px] font-mono text-emerald-400';
          hintEl.innerText = 'Manually set to send from: ' + selected;
        }
      }

      function selectWorkspaceStage(num) {
        activeStageNum = Number(num);
        renderWorkspaceModal();
      }

      function updateStageWordCount() {
        const val = (document.getElementById('wsStageBodyInput')?.value || '').trim();
        const words = val ? val.split(/\\s+/).filter(Boolean).length : 0;
        const el = document.getElementById('wsStageWordCount');
        if (el) el.innerText = words + ' words';
      }

      function refreshRowSummary(p) {
        const valid = isClientSendableEmail(p.email);
        const placeholderOwner = isClientPlaceholderOwner(p.doctor_name);
        p.emailReady = valid;

        // 1. Pipeline CRM row cells
        const contactCell = document.getElementById('contact-cell-' + p.id);
        if (contactCell) {
          contactCell.innerHTML = '<div class="space-y-1">' +
            '<div class="font-semibold text-xs ' + (!placeholderOwner ? 'text-[var(--text-primary)]' : 'text-amber-400') + '">' + escClient(p.doctor_name || 'Add Owner Name') + '</div>' +
            '<div class="font-mono text-[11px] ' + (valid ? 'text-[var(--accent-cyan)]' : 'text-amber-400') + ' truncate max-w-[190px]">' + escClient(valid ? p.email : (p.email ? (p.email + ' (Replace)') : 'Missing Email')) + '</div>' +
          '</div>';
        }
        const stagesCell = document.getElementById('stages-cell-' + p.id);
        if (stagesCell && p.stages) {
          stagesCell.innerHTML = '<div class="flex flex-wrap gap-1.5">' + [1, 2, 3, 4].map((num) => {
            const st = p.stages[String(num)];
            const cls = getStagePillCls(st.status, false);
            const sentVia = st.status === 'sent' ? formatClientSenderHandle(st.sentFrom) : '';
            const pillWord = sentVia ? (statusDisplayLabel(st.status) + ' (' + sentVia + ')') : statusDisplayLabel(st.status);
            return '<button type="button" onclick="openEmailWorkspace(\\'' + escClient(p.id) + '\\', ' + num + ')" class="px-2 py-1 rounded-lg border font-mono text-[10px] font-bold transition cursor-pointer ' + cls + '">S' + num + ': ' + escClient(pillWord) + '</button>';
          }).join('') + '</div>';
        }

        // 2. Email Automation 4-Column Verification Matrix cells
        const autoBiz = document.getElementById('auto-biz-' + p.id);
        if (autoBiz) autoBiz.innerText = p.clinic_name || 'Unnamed Business';

        const autoOwner = document.getElementById('auto-owner-' + p.id);
        if (autoOwner) {
          autoOwner.innerHTML = '<button type="button" onclick="openEmailWorkspace(\\'' + escClient(p.id) + '\\', 1, \\'wsOwnerInput\\')" class="text-left group cursor-pointer">' +
            '<div class="font-semibold text-xs ' + (!placeholderOwner ? 'text-[var(--text-primary)]' : 'text-amber-400') + ' group-hover:underline">' + escClient(p.doctor_name || 'Add Owner Name') + '</div>' +
            '<div class="text-[10px] text-[var(--text-muted)]">Click to edit name</div>' +
          '</button>';
        }

        const autoEmail = document.getElementById('auto-email-' + p.id);
        if (autoEmail) {
          autoEmail.innerHTML = '<button type="button" onclick="openEmailWorkspace(\\'' + escClient(p.id) + '\\', 1, \\'wsEmailInput\\')" class="text-left group cursor-pointer">' +
            '<div class="font-mono text-[11px] ' + (valid ? 'text-[var(--accent-cyan)]' : 'text-amber-400') + ' truncate max-w-[190px] group-hover:underline">' + escClient(p.email || 'Missing Email') + '</div>' +
            '<div class="text-[10px] ' + (valid ? 'text-emerald-400' : 'text-amber-400') + ' font-mono">' + (valid ? 'Ready' : (p.email ? 'Needs Real Email' : 'Missing Email')) + '</div>' +
          '</button>';
        }

        if (p.stages) {
          [1, 2, 3, 4].forEach((num) => {
            const cell = document.getElementById('step-cell-' + p.id + '-' + num);
            if (!cell) return;
            const st = p.stages[String(num)];
            const cls = getStagePillCls(st.status, false);
            const isSent = st.status === 'sent';
            const isApproved = st.status === 'approved';
            const actionBtn = isSent
              ? '<span class="text-[10px] font-mono text-blue-300">Locked</span>'
              : isApproved
              ? '<button type="button" onclick="quickVerifyStep(\\'' + escClient(p.id) + '\\', ' + num + ', \\'unapprove\\')" class="text-[10px] font-semibold text-[var(--text-muted)] hover:text-amber-300 cursor-pointer">Unverify</button>'
              : '<button type="button" onclick="quickVerifyStep(\\'' + escClient(p.id) + '\\', ' + num + ', \\'approve\\')" class="text-[10px] font-bold text-[var(--accent-emerald)] hover:underline cursor-pointer">Verify ✓</button>';

            const timelineText = getClientStepTimelineText(p, num);
            const predictedEmail = getClientPredictedStepSender(p, num);
            const senderControlHtml = isSent
              ? formatClientMailboxBadgeHtml(st.sentFrom)
              : st.status !== 'skipped'
              ? renderClientSenderSelectHtml(p.id, num, st.senderEmail || '', predictedEmail)
              : '';
            cell.innerHTML = '<div class="space-y-1.5 min-w-[165px]">' +
              '<div class="flex items-center justify-between gap-1.5">' +
                '<span class="px-2 py-0.5 rounded text-[10px] font-bold font-mono border ' + cls + '">' + (isApproved ? '✓ Verified' : statusDisplayLabel(st.status)) + '</span>' +
                '<div class="flex items-center gap-1.5">' +
                  actionBtn +
                  '<button type="button" onclick="openEmailWorkspace(\\'' + escClient(p.id) + '\\', ' + num + ')" class="text-[10px] text-[var(--accent-cyan)] hover:underline font-semibold cursor-pointer">Edit</button>' +
                '</div>' +
              '</div>' +
              '<p class="text-[10px] font-mono text-[var(--text-muted)] truncate max-w-[185px]" title="' + escClient(st.subject) + '">' + escClient(st.subject || '') + '</p>' +
              '<p class="text-[10px] font-mono ' + (isSent ? 'text-blue-300' : 'text-[var(--text-secondary)]') + ' truncate max-w-[185px]" title="' + escClient(timelineText) + '">' + escClient(timelineText) + '</p>' +
              senderControlHtml +
            '</div>';
          });
        }

        const rowEl = document.querySelector('.prospect-row[data-id="' + p.id + '"]');
        if (rowEl && p.stages) {
          const vals = [1, 2, 3, 4].map((n) => p.stages[String(n)]);
          rowEl.setAttribute('data-needsapproval', vals.some((s) => s.status === 'draft') ? 'true' : 'false');
          rowEl.setAttribute('data-allverified', vals.every((s) => s.status === 'approved' || s.status === 'sent' || s.status === 'skipped') ? 'true' : 'false');
          rowEl.setAttribute('data-emailready', valid ? 'true' : 'false');
        }
      }

      async function quickSetStepSender(prospectId, stepNum, senderEmail = '') {
        const p = findProspect(prospectId);
        if (!p || !p.stages) return;
        const st = p.stages[String(stepNum)];
        if (!st || st.status === 'sent') return;
        try {
          const res = await fetch(getAuthUrl('/outreach/prospect/' + p.id + '/stage'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({
              stepNumber: Number(stepNum),
              subject: st.subject,
              body: st.body,
              context: st.context,
              senderEmail: String(senderEmail || '').trim().toLowerCase(),
              action: 'save',
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.success) {
            showToast('Mailbox Update Failed', data.error || 'Could not update mailbox', 'error');
            refreshRowSummary(p);
            return;
          }
          p.stages = data.stages;
          refreshRowSummary(p);
          if (activeProspectId === p.id && !document.getElementById('emailWorkspaceModal')?.classList.contains('hidden')) {
            renderWorkspaceModal();
          }
          const chosen = senderEmail ? senderEmail : 'Auto (50/50 Balanced)';
          showToast('Sender Updated', 'Step ' + stepNum + ' -> ' + chosen, 'success');
        } catch (e) {
          showToast('Error', e.message, 'error');
        }
      }

      async function quickVerifyStep(prospectId, stepNum, action = 'approve') {
        const p = findProspect(prospectId);
        if (!p || !p.stages) return;
        const st = p.stages[String(stepNum)];
        if (!st) return;
        try {
          const res = await fetch(getAuthUrl('/outreach/prospect/' + p.id + '/stage'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({
              stepNumber: Number(stepNum),
              subject: st.subject,
              body: st.body,
              context: st.context,
              senderEmail: st.senderEmail || '',
              action,
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.success) {
            showToast('Update Failed', data.error || 'Could not update step', 'error');
            return;
          }
          p.stages = data.stages;
          refreshRowSummary(p);
          if (activeProspectId === p.id && !document.getElementById('emailWorkspaceModal')?.classList.contains('hidden')) {
            renderWorkspaceModal();
          }
          showToast(
            action === 'approve'
              ? data.autoArmedCount > 0
                ? 'Steps 1-4 Automated!'
                : 'Step Verified'
              : 'Moved to Pending',
            (p.clinic_name || 'Prospect') + (data.autoArmedCount > 0 ? ' • Full 4-Step Sequence Armed' : ' • Step ' + stepNum),
            'success'
          );
        } catch (e) {
          showToast('Error', e.message, 'error');
        }
      }

      async function quickVerifyAllForRow(prospectId) {
        const p = findProspect(prospectId);
        if (!p) return;
        const res = await fetch(getAuthUrl('/outreach/prospect/' + p.id + '/approve-all'), {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({}),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          p.stages = data.stages;
          refreshRowSummary(p);
          showToast('All 4 Steps Verified', (p.clinic_name || 'Prospect') + ' ready.', 'success');
        } else {
          showToast('Error', data.error || 'Could not verify steps', 'error');
        }
      }

      async function saveCornerContact() {
        const p = findProspect(activeProspectId);
        if (!p) return;
        const btn = document.getElementById('btnSaveContact');
        if (btn) btn.disabled = true;
        try {
          const clinicName = document.getElementById('wsBusinessInput').value.trim();
          const doctorName = document.getElementById('wsOwnerInput').value.trim();
          const email = document.getElementById('wsEmailInput').value.trim();

          const res = await fetch(getAuthUrl('/outreach/prospect/' + p.id + '/contact'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({ clinicName, doctorName, email }),
          });
          const data = await res.json();
          if (!res.ok || !data.success) {
            showToast('Save Failed', data.error || data.message || 'Could not update contact', 'error');
            return;
          }
          p.clinic_name = data.prospect.clinic_name;
          p.doctor_name = data.prospect.doctor_name;
          p.email = data.prospect.email;
          p.stages = data.stages;
          renderWorkspaceModal();
          refreshRowSummary(p);
          showToast('Contact Saved', 'Updated business, owner & email cleanly.', 'success');
        } catch (e) {
          showToast('Error', e.message, 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      }

      async function saveActiveStage(action = 'save') {
        const p = findProspect(activeProspectId);
        if (!p) return null;
        const subject = document.getElementById('wsStageSubjectInput').value.trim();
        const body = document.getElementById('wsStageBodyInput').value.trim();
        const context = document.getElementById('wsStageContextInput').value.trim();
        const delayEl = document.getElementById('wsStageDelayInput');
        const delayDays = activeStageNum > 1 && delayEl ? Number(delayEl.value) : 0;
        const senderEl = document.getElementById('wsStageSenderSelect');
        const senderEmail = senderEl ? String(senderEl.value || '').trim().toLowerCase() : '';

        const res = await fetch(getAuthUrl('/outreach/prospect/' + p.id + '/stage'), {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({ stepNumber: activeStageNum, subject, body, context, delayDays, senderEmail, action }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast('Stage Update Failed', data.error || data.message || 'Failed saving stage', 'error');
          return null;
        }
        p.stages = data.stages;
        if (data.prospect && data.prospect.next_due_at !== undefined) {
          p.next_due_at = data.prospect.next_due_at;
        }
        renderWorkspaceModal();
        refreshRowSummary(p);
        const toastMsg = action === 'approve' ? 'Step ' + activeStageNum + ' verified & approved.' : action === 'skip' ? 'Step ' + activeStageNum + ' skipped.' : 'Step ' + activeStageNum + ' draft saved.';
        showToast('Saved', toastMsg, 'success');
        return data;
      }

      async function approveAllUnsentStagesForProspect() {
        const p = findProspect(activeProspectId);
        if (!p) return;
        const res = await fetch(getAuthUrl('/outreach/prospect/' + p.id + '/approve-all'), {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({}),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          p.stages = data.stages;
          renderWorkspaceModal();
          refreshRowSummary(p);
          showToast('All Unsent Verified', (data.approvedCount || 0) + ' steps verified for ' + p.clinic_name, 'success');
        } else {
          showToast('Error', data.error || 'Could not verify steps', 'error');
        }
      }

      async function regenerateActiveStage() {
        const p = findProspect(activeProspectId);
        if (!p) return;
        if (!confirm('Regenerate Step ' + activeStageNum + ' draft from the latest Business Name, Owner Name, and Brief?')) return;
        const res = await fetch(getAuthUrl('/outreach/prospect/' + p.id + '/regenerate-stages'), {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({ stepNumber: activeStageNum }),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          p.stages = data.stages;
          renderWorkspaceModal();
          refreshRowSummary(p);
          showToast('Stage Regenerated', 'Fresh personalized draft created for Step ' + activeStageNum, 'success');
        } else {
          showToast('Error', data.error || 'Failed to regenerate', 'error');
        }
      }

      async function approveAndSendActiveStage() {
        const p = findProspect(activeProspectId);
        if (!p) return;
        const recipientEmail = document.getElementById('wsEmailInput').value.trim();
        if (!confirm('Verify & send Step ' + activeStageNum + ' NOW to ' + (p.doctor_name || 'Owner') + ' at ' + recipientEmail + '?')) return;

        const btn = document.getElementById('btnSendStageNow');
        if (btn) btn.disabled = true;
        try {
          if (recipientEmail !== p.email || document.getElementById('wsOwnerInput').value.trim() !== (p.doctor_name || '') || document.getElementById('wsBusinessInput').value.trim() !== (p.clinic_name || '')) {
            await saveCornerContact();
          }

          const approved = await saveActiveStage('approve');
          if (!approved) return;

          const selectedSender = (document.getElementById('wsStageSenderSelect')?.value || '').trim().toLowerCase();
          const sendRes = await fetch(getAuthUrl('/outreach/send-step'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({
              prospectId: p.id,
              stepNumber: activeStageNum,
              ...(selectedSender ? { senderEmail: selectedSender } : {}),
            }),
          });
          const sendData = await sendRes.json();
          if (sendRes.ok && (sendData.success || sendData.status === 'success')) {
            p.stages = sendData.stages || p.stages;
            if (sendData.prospect) {
              p.status = sendData.prospect.status;
              p.current_step = sendData.prospect.current_step;
              p.last_sent_at = sendData.prospect.last_sent_at || new Date().toISOString();
              p.next_due_at = sendData.prospect.next_due_at || sendData.nextDueAt || null;
            } else {
              p.next_due_at = sendData.nextDueAt || null;
            }
            renderWorkspaceModal();
            refreshRowSummary(p);
            showToast('Email Dispatched!', 'Step ' + activeStageNum + ' sent to ' + p.email, 'success');
          } else {
            showToast('Send Failed', sendData.error || sendData.message || 'Check Email Setup connection', 'error');
          }
        } catch (e) {
          showToast('Error', e.message, 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      }

      function openAddProspectModal() {
        document.getElementById('addProspectModal')?.classList.remove('hidden');
      }

      function closeAddProspectModal() {
        document.getElementById('addProspectModal')?.classList.add('hidden');
      }

      async function submitAddProspect() {
        const clinicName = document.getElementById('newClinicName').value.trim();
        const doctorName = document.getElementById('newDoctorName').value.trim();
        const email = document.getElementById('newEmail').value.trim();
        const phone = document.getElementById('newPhone').value.trim();
        const city = document.getElementById('newCity').value.trim();
        const niche = document.getElementById('newNiche').value;
        const websiteUrl = document.getElementById('newWebsite').value.trim();
        const specificObservation = document.getElementById('newObservation').value.trim();

        if (!clinicName || !email) {
          showToast('Missing Fields', 'Business Name and Email are required.', 'error');
          return;
        }

        const btn = document.getElementById('btnCreateProspect');
        if (btn) btn.disabled = true;
        try {
          const res = await fetch(getAuthUrl('/outreach/prospects/create'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({ clinicName, doctorName, email, phone, city, niche, websiteUrl, specificObservation }),
          });
          const data = await res.json();
          if (res.ok && data.success) {
            showToast('Prospect Created', '4 personalized draft stages generated.', 'success');
            setTimeout(() => {
              const targetBase = window.location.pathname || '/outreach/prospects';
              window.location.href = getAuthUrl(targetBase + '?highlight=' + encodeURIComponent(data.prospect.id));
            }, 600);
          } else {
            showToast('Create Failed', data.error || data.message || 'Could not create prospect', 'error');
          }
        } catch (e) {
          showToast('Error', e.message, 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      }

      async function updateProspectStatus(id, newStatus) {
        const res = await fetch(getAuthUrl('/outreach/update-status'), {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({ prospectId: id, status: newStatus }),
        });
        if (res.ok) {
          const p = findProspect(id);
          if (p) p.status = newStatus;
          const row = document.querySelector('.prospect-row[data-id="' + id + '"]');
          if (row) row.setAttribute('data-status', newStatus);
          showToast('Status Updated', 'Marked as ' + newStatus, 'success');
        } else {
          showToast('Update Failed', 'Could not update status', 'error');
        }
      }

      async function confirmDeleteProspect(id) {
        const p = findProspect(id);
        if (!confirm('Remove ' + (p?.clinic_name || 'this prospect') + ' permanently?')) return;
        try {
          const res = await fetch(getAuthUrl('/outreach/delete'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({ prospectId: id }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.status === 'success') {
            document.querySelector('.prospect-row[data-id="' + id + '"]')?.remove();
            showToast('Removed', 'Prospect deleted permanently.', 'success');
          } else {
            showToast('Delete Failed', data.message || data.error || ('HTTP ' + res.status), 'error');
          }
        } catch (e) {
          showToast('Delete Failed', e.message, 'error');
        }
      }

      async function balanceAll5050() {
        const btn = document.getElementById('btnBalance5050');
        if (btn) btn.disabled = true;
        try {
          const res = await fetch(getAuthUrl('/outreach/balance-50-50'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({}),
          });
          const data = await res.json();
          if (res.ok && data.success) {
            (data.allocations || []).forEach((alloc) => {
              const p = findProspect(alloc.id);
              if (!p || !p.stages) return;
              [1, 2, 3, 4].forEach((n) => {
                const st = p.stages[String(n)];
                if (st && st.status !== 'sent' && st.status !== 'skipped') {
                  st.senderEmail = alloc.senderEmail;
                }
              });
              refreshRowSummary(p);
            });
            if ((data.totalEligible || 0) === 0) {
              showToast('No Verified Leads Ready', 'Verify Step 1 on ready leads first, then click Balance 50/50 (Auto 50/50 already balances live sends).', 'info');
            } else {
              showToast('50/50 Balanced!', 'Assigned ' + data.totalEligible + ' ready leads evenly across your mailboxes.', 'success');
            }
          } else {
            showToast('Balance Failed', data.error || 'Could not assign 50/50 split', 'error');
          }
        } catch (e) {
          showToast('Error', e.message, 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      }

      async function triggerOutreachWorker(force = false) {
        const btn = document.getElementById('btnTriggerWorker');
        if (btn) btn.disabled = true;
        try {
          const res = await fetch(getAuthUrl('/outreach/cron/trigger' + (force ? '?force=true' : '')), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({ force: Boolean(force) }),
          });
          const data = await res.json();
          if (res.ok) {
            const s = data.summary || {};
            showToast('Queue Processed', 'Sent ' + (s.processedCount || 0) + ' verified • ' + (s.awaitingApprovalCount || 0) + ' waiting verification', 'success');
            if ((s.processedCount || 0) > 0) setTimeout(() => window.location.reload(), 1200);
          } else {
            showToast('Queue Error', data.message || 'Failed running queue', 'error');
          }
        } catch (e) {
          showToast('Error', e.message, 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      }

      async function copySheetsTsv() {
        try {
          const res = await fetch(getAuthUrl('/outreach/export-tsv'), {
            credentials: 'include',
            headers: getAuthHeaders(),
          });
          const text = await res.text();
          if (!res.ok) {
            throw new Error(text.slice(0, 120) || ('HTTP ' + res.status));
          }
          await copyToClipboard(text, 'Copied table for Google Sheets!');
        } catch (e) {
          showToast('Copy Error', e.message, 'error');
        }
      }

      function filterNiche(niche) {
        currentNicheFilter = niche;
        document.querySelectorAll('.niche-filter-tab').forEach((tab) => {
          tab.classList.remove('bg-cyan-500/15', 'text-[var(--accent-cyan)]', 'border-cyan-500/35', 'font-bold');
          tab.classList.add('bg-[var(--bg-surface)]', 'text-[var(--text-secondary)]', 'border-[var(--border-subtle)]', 'font-medium');
        });
        const activeTab = document.getElementById('tab-niche-' + niche);
        if (activeTab) {
          activeTab.classList.remove('bg-[var(--bg-surface)]', 'text-[var(--text-secondary)]', 'border-[var(--border-subtle)]', 'font-medium');
          activeTab.classList.add('bg-cyan-500/15', 'text-[var(--accent-cyan)]', 'border-cyan-500/35', 'font-bold');
        }
        applyCombinedFilter();
      }

      function filterStatus(status) {
        currentStatusFilter = status;
        document.querySelectorAll('.filter-tab').forEach((tab) => {
          tab.classList.remove('bg-[var(--accent-emerald)]', 'text-black', 'font-bold');
          tab.classList.add('bg-[var(--bg-surface)]', 'text-[var(--text-secondary)]', 'font-medium');
        });
        const activeTab = document.getElementById('tab-' + status);
        if (activeTab) {
          activeTab.classList.remove('bg-[var(--bg-surface)]', 'text-[var(--text-secondary)]', 'font-medium');
          activeTab.classList.add('bg-[var(--accent-emerald)]', 'text-black', 'font-bold');
        }
        applyCombinedFilter();
      }

      function applyCombinedFilter() {
        const query = (document.getElementById('searchInput')?.value || '').toLowerCase().trim();
        document.querySelectorAll('.prospect-row').forEach((row) => {
          const rowStatus = row.getAttribute('data-status') || '';
          const isTrade = row.getAttribute('data-istrade') === 'true';
          const qualVal = Number(row.getAttribute('data-qual') || -1);
          const needsApproval = row.getAttribute('data-needsapproval') === 'true';
          const allVerified = row.getAttribute('data-allverified') === 'true';
          const emailReady = row.getAttribute('data-emailready') === 'true';
          const searchText = row.getAttribute('data-search') || '';

          const matchesStatus = currentStatusFilter === 'all' || rowStatus === currentStatusFilter;
          const matchesNiche =
            currentNicheFilter === 'all' ||
            (currentNicheFilter === 'trades' && isTrade) ||
            (currentNicheFilter === 'qualified' && qualVal >= 60) ||
            (currentNicheFilter === 'needs_approval' && needsApproval) ||
            (currentNicheFilter === 'all_verified' && allVerified) ||
            (currentNicheFilter === 'needs_email' && !emailReady) ||
            (currentNicheFilter === 'email_ready' && emailReady);
          const matchesSearch = !query || searchText.includes(query);

          row.style.display = matchesStatus && matchesNiche && matchesSearch ? '' : 'none';
        });
      }

      function focusHighlightedProspect() {
        const highlightId = new URLSearchParams(window.location.search).get('highlight');
        if (!highlightId) return;
        const p = findProspect(highlightId);
        if (p) openEmailWorkspace(p.id, 1);
      }

      function openEmailSetupModal() {
        const modal = document.getElementById('emailSetupModal');
        if (modal) {
          modal.classList.remove('hidden');
          runEmailConnectionCheck();
        }
      }

      function closeEmailSetupModal() {
        document.getElementById('emailSetupModal')?.classList.add('hidden');
      }

      async function runEmailConnectionCheck() {
        const box = document.getElementById('emailCheckOutput');
        const badge = document.getElementById('emailCheckStatusBadge');
        if (box) box.textContent = 'Running live transport check...';
        try {
          const res = await fetch(getAuthUrl('/outreach/mailer/verify'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
          });
          const data = await res.json();
          if (badge) {
            badge.className = data.ready
              ? 'px-2.5 py-0.5 rounded-full text-[10px] font-bold font-mono bg-emerald-500/15 text-[var(--accent-emerald)] border border-emerald-500/30'
              : 'px-2.5 py-0.5 rounded-full text-[10px] font-bold font-mono bg-rose-500/15 text-rose-500 border border-rose-500/30';
            badge.textContent = data.ready ? 'READY' : 'BLOCKED';
          }
          const lines = [];
          if (data.resolvedSender) {
            lines.push('From Name: ' + (data.resolvedSender.displayName || 'Archit — SureGreet'));
            lines.push('Active Mailboxes: ' + ((data.resolvedSender.sendingEmails || []).join(', ') || 'None'));
          }
          if (data.dnsAuth && data.dnsAuth.domain) {
            const d = data.dnsAuth;
            lines.push('DNS (' + d.domain + '): SPF=' + (d.spf?.present ? (d.spf.duplicateConflict ? 'DUPLICATE' : 'OK') : 'MISSING') + ' | DKIM=' + (d.dkim?.present ? 'OK' : 'MISSING') + ' | DMARC=' + (d.dmarc?.policy || 'MISSING') + ' | BIMI=' + (d.bimi?.present ? 'RECORD READY' : 'MISSING'));
          }
          (data.checks || []).forEach((c) => lines.push('[' + c.provider + '] ' + (c.reachable ? 'PASS' : 'FAIL') + ' - ' + c.note));
          if (!lines.length) lines.push('No email transports configured in environment variables.');
          if (box) box.textContent = lines.join('\\n');
        } catch (e) {
          if (box) box.textContent = 'Check failed: ' + e.message;
        }
      }

      async function sendDiagnosticTestEmail() {
        const btn = document.getElementById('btnSendDiagEmail');
        const box = document.getElementById('emailCheckOutput');
        const recipient = (document.getElementById('diagRecipientInput')?.value || '').trim();
        if (btn) btn.disabled = true;
        try {
          const res = await fetch(getAuthUrl('/outreach/mailer/test-email'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({ to: recipient || undefined }),
          });
          const data = await res.json();
          if (data.success) {
            showToast('Email Sent!', 'Delivered to ' + data.recipient, 'success');
            if (box) box.textContent = 'DELIVERED -> To: ' + data.recipient + ' | Provider: ' + data.provider + ' | From: ' + data.from;
          } else {
            showToast('Delivery Blocked', data.error || 'Email send failed', 'error');
            if (box) box.textContent = 'FAILED -> ' + (data.error || 'Unknown error');
          }
        } catch (e) {
          showToast('Error', e.message, 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      }

      async function copyAppsScriptBridge() {
        try {
          const res = await fetch(getAuthUrl('/outreach/mailer/bridge-script'), { headers: getAuthHeaders() });
          const code = await res.text();
          await copyToClipboard(code, 'Gmail Apps Script copied.');
        } catch (e) {
          showToast('Copy Failed', e.message, 'error');
        }
      }

      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const ws = document.getElementById('emailWorkspaceModal');
        if (ws && !ws.classList.contains('hidden')) {
          closeEmailWorkspace();
          return;
        }
        const setup = document.getElementById('emailSetupModal');
        if (setup && !setup.classList.contains('hidden')) {
          closeEmailSetupModal();
          return;
        }
        const add = document.getElementById('addProspectModal');
        if (add && !add.classList.contains('hidden')) {
          closeAddProspectModal();
        }
      });

      applyCombinedFilter();
      setTimeout(focusHighlightedProspect, 80);
    </script>
  `;
}
