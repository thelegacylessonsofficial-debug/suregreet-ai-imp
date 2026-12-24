/**
 * SureGreet AI — Dedicated Email Automation Panel (`/outreach/automation`)
 *
 * Pipeline-CRM-style row-by-row table displaying every prospect:
 * Business Name | Owner Name | Email Address | Step 1 | Step 2 | Step 3 | Step 4 | Quick Verify/Actions
 * showing exactly which steps are Verified, Pending, Sent, or Skipped.
 */

import { renderSaasShell, getSvgIcon } from './saasLayout.js';
import { computeInboxSendStats } from '../services/outreachService.js';
import {
  enrichProspectsForView,
  escapeHtml,
  formatSenderMailboxBadgeHtml,
  getAvailableSenderEmails,
  getPredictedStepSender,
  getStageBadgeClass,
  getStageStatusLabel,
  getStepTimelineText,
  renderEmailWorkspaceModalsAndScripts,
  renderStepSenderSelectHtml,
  serializeProspectsForClient,
} from './emailWorkspaceShared.js';

function renderStepCellHtml(p, stepNum, availableSenderEmails = [], defaultNextEmail = '') {
  const st = p.stages[String(stepNum)];
  const cls = getStageBadgeClass(st.status);
  const isSent = st.status === 'sent';
  const isApproved = st.status === 'approved';
  const statusText = isApproved ? '✓ Verified' : getStageStatusLabel(st.status);
  const timelineText = getStepTimelineText(p, stepNum);
  const predictedEmail = getPredictedStepSender(p, stepNum, defaultNextEmail);
  const senderControlHtml = isSent
    ? formatSenderMailboxBadgeHtml(st.sentFrom)
    : st.status !== 'skipped'
    ? renderStepSenderSelectHtml(p.id, stepNum, st.senderEmail || '', availableSenderEmails, predictedEmail)
    : '';

  const actionBtn = isSent
    ? `<span class="text-[10px] font-mono text-blue-300">Locked</span>`
    : isApproved
    ? `<button type="button" onclick="quickVerifyStep('${escapeHtml(p.id)}', ${stepNum}, 'unapprove')" class="text-[10px] font-semibold text-[var(--text-muted)] hover:text-amber-300 cursor-pointer">Unverify</button>`
    : `<button type="button" onclick="quickVerifyStep('${escapeHtml(p.id)}', ${stepNum}, 'approve')" class="text-[10px] font-bold text-[var(--accent-emerald)] hover:underline cursor-pointer">Verify ✓</button>`;

  return `
    <td class="py-3.5 px-3 align-top border-l border-[var(--border-subtle)]/40" id="step-cell-${escapeHtml(p.id)}-${stepNum}">
      <div class="space-y-1.5 min-w-[165px]">
        <div class="flex items-center justify-between gap-1.5">
          <span class="px-2 py-0.5 rounded text-[10px] font-bold font-mono border ${cls}">${statusText}</span>
          <div class="flex items-center gap-1.5">
            ${actionBtn}
            <button type="button" onclick="openEmailWorkspace('${escapeHtml(p.id)}', ${stepNum})" class="text-[10px] text-[var(--accent-cyan)] hover:underline font-semibold cursor-pointer">Edit</button>
          </div>
        </div>
        <p class="text-[10px] font-mono text-[var(--text-muted)] truncate max-w-[185px]" title="${escapeHtml(st.subject)}">
          ${escapeHtml(st.subject || '')}
        </p>
        <p class="text-[10px] font-mono ${isSent ? 'text-blue-300' : 'text-[var(--text-secondary)]'} truncate max-w-[185px]" title="${escapeHtml(timelineText)}">
          ${escapeHtml(timelineText)}
        </p>
        ${senderControlHtml}
      </div>
    </td>
  `;
}

export function renderEmailAutomationHtml({
  list = [],
  mailerState = {},
  ownerEmail = 'architd062@gmail.com',
  authKey = '',
}) {
  const enrichedList = enrichProspectsForView(list);
  const availableSenderEmails = getAvailableSenderEmails(mailerState);
  const total = enrichedList.length;
  const emailReadyCount = enrichedList.filter((p) => p.emailReady).length;
  const needsEmailCount = total - emailReadyCount;
  const allVerifiedCount = enrichedList.filter((p) => p.allUnsentVerified).length;
  const needsApprovalCount = enrichedList.filter((p) => p.hasDraftWaiting).length;
  const verifiedStepsTotal = enrichedList.reduce((acc, p) => acc + p.verifiedCount, 0);
  const sentStepsTotal = enrichedList.reduce((acc, p) => acc + p.sentCount, 0);

  const clientProspectsJson = serializeProspectsForClient(enrichedList);

  const statusCounts = {
    pending: enrichedList.filter((p) => p.status === 'pending').length,
    active: enrichedList.filter((p) => p.status === 'active').length,
    replied: enrichedList.filter((p) => p.status === 'replied').length,
    meeting_booked: enrichedList.filter((p) => p.status === 'meeting_booked').length,
    completed: enrichedList.filter((p) => p.status === 'completed').length,
    unsubscribed: enrichedList.filter((p) => p.status === 'unsubscribed').length,
  };

  const inboxStats = computeInboxSendStats(enrichedList, mailerState.activeInboxes || []);
  const nextAutoEmail =
    [...inboxStats].sort((a, b) => a.todaySent - b.todaySent || a.totalSent - b.totalSent || a.orderIndex - b.orderIndex)[0]?.email ||
    availableSenderEmails[0] ||
    '';
  const inboxBalanceHtml = inboxStats.length
    ? inboxStats
        .map(
          (b) =>
            `<span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-primary)]"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>${escapeHtml(b.email)}: <strong class="text-cyan-300">${b.totalSent}</strong> total (${b.todaySent} today)</span>`
        )
        .join('')
    : `<span class="text-[10px] font-mono text-[var(--text-muted)]">No sending inbox configured</span>`;

  const bodyContent = `
    <div class="space-y-5">
      <!-- KPI Row: Email Verification & Step Readiness -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div class="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-4 space-y-1 shadow-md">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">All Prospects</div>
          <div class="text-2xl font-bold text-[var(--text-primary)] tracking-tight">${total}</div>
          <div class="text-[11px] text-[var(--text-muted)] font-mono">4-Step Sequence Per Lead</div>
        </div>

        <div class="bg-cyan-950/20 border border-cyan-500/25 rounded-2xl p-4 space-y-1 shadow-md">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-cyan-400">Sendable Emails</div>
          <div class="text-2xl font-bold text-cyan-300 tracking-tight">${emailReadyCount}</div>
          <div class="text-[11px] ${needsEmailCount > 0 ? 'text-amber-400' : 'text-emerald-400'} font-mono">${needsEmailCount} need owner email</div>
        </div>

        <div class="bg-emerald-950/20 border border-emerald-500/30 rounded-2xl p-4 space-y-1 shadow-md">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center justify-between">
            <span>Steps Verified</span>
            ${getSvgIcon('checkCircle', 'w-3.5 h-3.5 text-emerald-400')}
          </div>
          <div class="text-2xl font-bold text-emerald-300 tracking-tight">${verifiedStepsTotal}</div>
          <div class="text-[11px] text-emerald-400/80 font-mono">${allVerifiedCount}/${total} fully verified rows</div>
        </div>

        <div class="bg-blue-950/20 border border-blue-500/25 rounded-2xl p-4 space-y-1 shadow-md">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-blue-400 flex items-center justify-between">
            <span>Steps Dispatched</span>
            ${getSvgIcon('send', 'w-3.5 h-3.5 text-blue-400')}
          </div>
          <div class="text-2xl font-bold text-blue-300 tracking-tight">${sentStepsTotal}</div>
          <div class="text-[11px] text-blue-400/80 font-mono">${needsApprovalCount} rows have pending steps</div>
        </div>
      </div>

      <!-- 2-Tier Control Bar (Zero Horizontal Clipping) -->
      <div class="bg-[var(--bg-card)] border border-[var(--border-subtle)] border-l-4 border-l-cyan-500 rounded-2xl p-4 flex flex-col gap-3.5 shadow-xl">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center text-[var(--accent-cyan)] shrink-0">
              ${getSvgIcon('mail', 'w-5 h-5')}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <h3 class="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">Email Automation — 4-Step Verification Matrix</h3>
                <button type="button" onclick="openEmailSetupModal()" class="text-[10px] px-2 py-0.5 rounded font-mono font-bold inline-flex items-center gap-1 cursor-pointer transition border whitespace-nowrap ${
                  mailerState.port443Ready
                    ? 'bg-emerald-500/10 text-[var(--accent-emerald)] border-emerald-500/25'
                    : 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                }">
                  ${getSvgIcon(mailerState.port443Ready ? 'checkCircle' : 'alertTriangle', 'w-3 h-3 shrink-0')}
                  <span>${mailerState.port443Ready ? escapeHtml(mailerState.provider || 'Connected') : 'Email Setup Required'}</span>
                </button>
              </div>
              <p class="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Every prospect with their personalized Name, Email, and Steps 1–4. Click any step to edit copy or 1-click Verify.
              </p>
              <div class="flex items-center gap-1.5 flex-wrap mt-2">
                <span class="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mr-0.5">Inbox Split:</span>
                ${inboxBalanceHtml}
              </div>
            </div>
          </div>

          <button type="button" onclick="openEmailSetupModal()" class="self-start sm:self-center px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
            ${getSvgIcon('sliders', 'w-3.5 h-3.5 text-[var(--accent-cyan)]')}
            <span>Email Setup</span>
          </button>
        </div>

        <div class="flex items-center gap-2 flex-wrap pt-2.5 border-t border-[var(--border-subtle)]/60">
          <button type="button" onclick="openAddProspectModal()" class="px-3.5 py-2 rounded-xl bg-[var(--accent-emerald)] hover:opacity-90 text-black font-extrabold text-xs transition shadow-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
            ${getSvgIcon('plus', 'w-3.5 h-3.5')}
            <span>Add Prospect</span>
          </button>
          <button type="button" onclick="balanceAll5050()" id="btnBalance5050" class="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-xs font-bold text-[var(--accent-cyan)] transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap" title="Split verified ready leads evenly 50/50 between archit@ and value@">
            ${getSvgIcon('sliders', 'w-3.5 h-3.5')}
            <span>Balance 50/50</span>
          </button>
          <button type="button" onclick="triggerOutreachWorker(true)" id="btnTriggerWorker" class="px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
            ${getSvgIcon('play', 'w-3.5 h-3.5 text-cyan-400')}
            <span>Send Verified Queue</span>
          </button>
        </div>
      </div>

      <!-- Filter Tabs & Search -->
      <div class="flex flex-col gap-3 bg-[var(--bg-card)] p-3.5 rounded-2xl border border-[var(--border-subtle)]">
        <div class="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div class="flex items-center gap-1.5 overflow-x-auto text-xs">
            <span class="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider mr-1">Filter:</span>
            <button type="button" onclick="filterNiche('all')" id="tab-niche-all" class="niche-filter-tab px-3 py-1.5 rounded-xl bg-cyan-500/15 text-[var(--accent-cyan)] border border-cyan-500/35 font-bold transition cursor-pointer">
              All Leads (${total})
            </button>
            <button type="button" onclick="filterNiche('needs_approval')" id="tab-niche-needs_approval" class="niche-filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">
              Has Pending Steps (${needsApprovalCount})
            </button>
            <button type="button" onclick="filterNiche('all_verified')" id="tab-niche-all_verified" class="niche-filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">
              All 4 Verified (${allVerifiedCount})
            </button>
            <button type="button" onclick="filterNiche('email_ready')" id="tab-niche-email_ready" class="niche-filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">
              Valid Email (${emailReadyCount})
            </button>
            <button type="button" onclick="filterNiche('needs_email')" id="tab-niche-needs_email" class="niche-filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">
              Needs Real Email (${needsEmailCount})
            </button>
          </div>

          <div class="relative">
            <input
              id="searchInput"
              type="text"
              placeholder="Search business, owner name, email, subject..."
              oninput="applyCombinedFilter()"
              class="w-full md:w-80 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-cyan-500 transition"
            />
          </div>
        </div>

        <div class="flex items-center gap-1.5 overflow-x-auto text-xs border-t border-[var(--border-subtle)]/60 pt-2.5">
          <span class="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider mr-1">Status:</span>
          <button type="button" onclick="filterStatus('all')" id="tab-all" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--accent-emerald)] text-black font-bold transition cursor-pointer">All (${total})</button>
          <button type="button" onclick="filterStatus('pending')" id="tab-pending" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">Pending (${statusCounts.pending})</button>
          <button type="button" onclick="filterStatus('active')" id="tab-active" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">Active (${statusCounts.active})</button>
          <button type="button" onclick="filterStatus('replied')" id="tab-replied" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">Replied (${statusCounts.replied})</button>
          <button type="button" onclick="filterStatus('meeting_booked')" id="tab-meeting_booked" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer whitespace-nowrap">Booked (${statusCounts.meeting_booked})</button>
          <button type="button" onclick="filterStatus('unsubscribed')" id="tab-unsubscribed" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer whitespace-nowrap">Unsubscribed (${statusCounts.unsubscribed})</button>
          ${statusCounts.completed > 0 ? `<button type="button" onclick="filterStatus('completed')" id="tab-completed" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer whitespace-nowrap">Completed (${statusCounts.completed})</button>` : ''}
        </div>
      </div>

      <!-- Row-by-Row 4-Step Email Verification Table -->
      <div class="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden shadow-2xl">
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="text-[11px] uppercase tracking-wider text-[var(--text-muted)] bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]">
              <tr>
                <th class="py-3.5 px-3.5 font-semibold sticky left-0 z-20 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)]/60">Prospect / Business</th>
                <th class="py-3.5 px-4 font-semibold">Owner / Contact Name</th>
                <th class="py-3.5 px-4 font-semibold">Email Address</th>
                <th class="py-3.5 px-3 font-semibold border-l border-[var(--border-subtle)]/40">Step 1 · Hook</th>
                <th class="py-3.5 px-3 font-semibold border-l border-[var(--border-subtle)]/40">Step 2 · Follow-Up</th>
                <th class="py-3.5 px-3 font-semibold border-l border-[var(--border-subtle)]/40">Step 3 · Value</th>
                <th class="py-3.5 px-3 font-semibold border-l border-[var(--border-subtle)]/40">Step 4 · Final</th>
                <th class="py-3.5 px-3.5 font-semibold text-right border-l border-[var(--border-subtle)]/60 sticky right-0 z-20 bg-[var(--bg-surface)]">Quick Actions</th>
              </tr>
            </thead>
            <tbody id="emailAutomationTableBody" class="divide-y divide-[var(--border-subtle)]/60 text-[var(--text-secondary)]">
              ${enrichedList
                .map((p) => {
                  const isTrade = p.niche !== 'medspa';
                  const stageSubjectsSearch = [1, 2, 3, 4].map((n) => p.stages[String(n)]?.subject || '').join(' ');
                  return `
                  <tr class="hover:bg-[var(--bg-hover)]/60 transition prospect-row"
                      data-id="${escapeHtml(p.id)}"
                      data-status="${escapeHtml(p.status)}"
                      data-istrade="${isTrade ? 'true' : 'false'}"
                      data-qual="${p.qual_score ?? -1}"
                      data-needsapproval="${p.hasDraftWaiting ? 'true' : 'false'}"
                      data-allverified="${p.allUnsentVerified ? 'true' : 'false'}"
                      data-emailready="${p.emailReady ? 'true' : 'false'}"
                      data-search="${escapeHtml(`${p.clinic_name || ''} ${p.doctor_name || ''} ${p.email || ''} ${p.city || ''} ${p.niche || ''} ${stageSubjectsSearch}`.toLowerCase())}">
                    
                    <!-- Business / Prospect Name -->
                    <td class="py-3 px-3.5 align-top sticky left-0 z-10 bg-[var(--bg-card)] border-r border-[var(--border-subtle)]/50 min-w-[180px] max-w-[215px]">
                      <button type="button" id="auto-biz-${escapeHtml(p.id)}" onclick="openEmailWorkspace('${escapeHtml(p.id)}', 1)" class="font-bold text-xs sm:text-sm text-[var(--text-primary)] hover:text-[var(--accent-emerald)] text-left transition cursor-pointer">
                        ${escapeHtml(p.clinic_name || 'Unnamed Business')}
                      </button>
                      <div class="text-[10px] text-[var(--text-muted)] mt-1 flex items-center gap-1.5 flex-wrap">
                        <span>${escapeHtml(p.city || 'US')}</span>
                        <span>•</span>
                        <span class="uppercase font-mono">${escapeHtml(p.niche || 'trade')}</span>
                        ${
                          p.qual_score !== null && p.qual_score !== undefined
                            ? `<span>•</span><span class="font-mono text-emerald-400 font-semibold">${p.qual_score} ${escapeHtml(p.qual_grade || '')}</span>`
                            : ''
                        }
                      </div>
                    </td>

                    <!-- Editable Owner Name -->
                    <td class="py-3.5 px-4 align-top" id="auto-owner-${escapeHtml(p.id)}">
                      <button type="button" onclick="openEmailWorkspace('${escapeHtml(p.id)}', 1, 'wsOwnerInput')" class="text-left group cursor-pointer">
                        <div class="font-semibold text-xs ${!p.ownerPlaceholder ? 'text-[var(--text-primary)]' : 'text-amber-400'} group-hover:underline">
                          ${escapeHtml(p.doctor_name || 'Add Owner Name')}
                        </div>
                        <div class="text-[10px] text-[var(--text-muted)]">Click to edit name</div>
                      </button>
                    </td>

                    <!-- Editable Email -->
                    <td class="py-3.5 px-4 align-top" id="auto-email-${escapeHtml(p.id)}">
                      <button type="button" onclick="openEmailWorkspace('${escapeHtml(p.id)}', 1, 'wsEmailInput')" class="text-left group cursor-pointer">
                        <div class="font-mono text-[11px] ${p.emailReady ? 'text-[var(--accent-cyan)]' : 'text-amber-400'} truncate max-w-[190px] group-hover:underline" title="${escapeHtml(p.email || 'Missing Email')}">
                          ${escapeHtml(p.email || 'Missing Email')}
                        </div>
                        <div class="text-[10px] ${p.emailReady ? 'text-emerald-400' : 'text-amber-400'} font-mono">
                          ${p.emailReady ? 'Ready' : p.email ? 'Needs Real Email' : 'Missing Email'}
                        </div>
                      </button>
                    </td>

                    ${renderStepCellHtml(p, 1, availableSenderEmails, nextAutoEmail)}
                    ${renderStepCellHtml(p, 2, availableSenderEmails, nextAutoEmail)}
                    ${renderStepCellHtml(p, 3, availableSenderEmails, nextAutoEmail)}
                    ${renderStepCellHtml(p, 4, availableSenderEmails, nextAutoEmail)}

                    <!-- Row Quick Actions -->
                    <td class="py-3 px-3 align-top text-right whitespace-nowrap border-l border-[var(--border-subtle)]/60 sticky right-0 z-10 bg-[var(--bg-card)] space-y-1.5">
                      <div>
                        <button type="button" onclick="openEmailWorkspace('${escapeHtml(p.id)}', 1)" class="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-[11px] font-bold transition cursor-pointer inline-flex items-center justify-center gap-1">
                          ${getSvgIcon('edit', 'w-3 h-3 text-cyan-400')}
                          <span>Open 4 Steps</span>
                        </button>
                      </div>
                      <div>
                        <button type="button" onclick="quickVerifyAllForRow('${escapeHtml(p.id)}')" class="w-full px-3 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[var(--accent-emerald)] text-[10px] font-bold transition cursor-pointer">
                          Verify All 4 ✓
                        </button>
                      </div>
                    </td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>

        ${
          total === 0
            ? `<div class="p-12 text-center text-[var(--text-muted)] text-xs">No prospects loaded yet. Click "Add Prospect" to add your first lead.</div>`
            : ''
        }
      </div>
    </div>
  `;

  const extraScripts = renderEmailWorkspaceModalsAndScripts({
    clientProspectsJson,
    mailerState,
    ownerEmail,
    defaultFilter: 'all',
    nextAutoEmail,
  });

  return renderSaasShell({
    title: 'SureGreet AI — Email Automation',
    activeNav: 'automation',
    pageHeading: 'Email Automation',
    badgeText: `${emailReadyCount} Send-Ready • ${verifiedStepsTotal} Verified Steps`,
    bodyContent,
    extraScripts,
    authKeyParam: authKey,
    dynamicCounts: { pipeline: total, automation: `${verifiedStepsTotal}✓` },
  });
}
