/**
 * SureGreet AI — Outbound Pipeline CRM View (`/outreach/prospects`)
 *
 * Uses shared Email Workspace modals/scripts from `emailWorkspaceShared.js` so
 * Pipeline CRM and Email Automation stay 100% DRY and synchronized.
 */

import { renderSaasShell, getSvgIcon } from './saasLayout.js';
import {
  enrichProspectsForView,
  escapeHtml,
  formatShortSenderHandle,
  formatUsPhone,
  getStageBadgeClass,
  getStageStatusLabel,
  renderEmailWorkspaceModalsAndScripts,
  serializeProspectsForClient,
} from './emailWorkspaceShared.js';

export function renderPipelineDashboardHtml({
  list = [],
  mailerState = {},
  ownerEmail = 'architd062@gmail.com',
  authKey = '',
}) {
  const enrichedList = enrichProspectsForView(list);
  const total = enrichedList.length;
  const hvacTradeCount = enrichedList.filter((p) => p.niche !== 'medspa').length;
  const qualifiedCount = enrichedList.filter((p) => (p.qual_score || 0) >= 60).length;

  const awaitingApprovalCount = enrichedList.filter(
    (p) => p.hasDraftWaiting && !['replied', 'meeting_booked', 'completed', 'unsubscribed'].includes(p.status)
  ).length;
  const approvedReadyCount = enrichedList.filter(
    (p) => p.hasApprovedReady && !['replied', 'meeting_booked', 'unsubscribed'].includes(p.status)
  ).length;
  const activeCount = enrichedList.filter((p) => p.status === 'active').length;
  const repliedBookedCount = enrichedList.filter((p) => p.status === 'replied' || p.status === 'meeting_booked').length;
  const verifiedStepsTotal = enrichedList.reduce((acc, p) => acc + p.verifiedCount, 0);

  const clientProspectsJson = serializeProspectsForClient(enrichedList);

  const statusCounts = {
    pending: enrichedList.filter((p) => p.status === 'pending').length,
    active: activeCount,
    replied: enrichedList.filter((p) => p.status === 'replied').length,
    meeting_booked: enrichedList.filter((p) => p.status === 'meeting_booked').length,
    completed: enrichedList.filter((p) => p.status === 'completed').length,
    unsubscribed: enrichedList.filter((p) => p.status === 'unsubscribed').length,
  };

  const keyQuery = authKey ? `?key=${encodeURIComponent(authKey)}` : '';

  const bodyContent = `
    <div class="space-y-6">
      <!-- Clean KPI Row -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div class="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-4 space-y-1 shadow-md">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Total Prospects</div>
          <div class="text-2xl font-bold text-[var(--text-primary)] tracking-tight">${total}</div>
          <div class="text-[11px] text-[var(--text-muted)] font-mono">${qualifiedCount} Qualified (60+)</div>
        </div>

        <div class="bg-amber-950/20 border border-amber-500/30 rounded-2xl p-4 space-y-1 shadow-md">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-amber-400 flex items-center justify-between">
            <span>Needs Verification</span>
            ${getSvgIcon('edit', 'w-3.5 h-3.5 text-amber-400')}
          </div>
          <div class="text-2xl font-bold text-amber-300 tracking-tight">${awaitingApprovalCount}</div>
          <div class="text-[11px] text-amber-400/80 font-mono">Zero Auto-Send Until Verified</div>
        </div>

        <div class="bg-emerald-950/20 border border-emerald-500/30 rounded-2xl p-4 space-y-1 shadow-md">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center justify-between">
            <span>Verified &amp; Queued</span>
            ${getSvgIcon('checkCircle', 'w-3.5 h-3.5 text-emerald-400')}
          </div>
          <div class="text-2xl font-bold text-emerald-300 tracking-tight">${approvedReadyCount}</div>
          <div class="text-[11px] text-emerald-400/80 font-mono">${activeCount} Active Sequences</div>
        </div>

        <div class="bg-cyan-950/20 border border-cyan-500/25 rounded-2xl p-4 space-y-1 shadow-md">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-cyan-400 flex items-center justify-between">
            <span>Replied / Booked</span>
            ${getSvgIcon('check', 'w-3.5 h-3.5 text-cyan-400')}
          </div>
          <div class="text-2xl font-bold text-cyan-300 tracking-tight">${repliedBookedCount}</div>
          <div class="text-[11px] text-cyan-400/80 font-mono">Auto-Frozen on Reply</div>
        </div>
      </div>

      <!-- Clean 2-Tier Action & Email Connection Bar (Zero Horizontal Clipping) -->
      <div class="bg-[var(--bg-card)] border border-[var(--border-subtle)] border-l-4 border-l-emerald-500 rounded-2xl p-4 flex flex-col gap-3.5 shadow-xl">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-[var(--accent-emerald)] shrink-0">
              ${getSvgIcon('mail', 'w-5 h-5')}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <h3 class="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider whitespace-nowrap">Outbound Pipeline CRM</h3>
                <button type="button" onclick="openEmailSetupModal()" class="text-[10px] px-2 py-0.5 rounded font-mono font-bold inline-flex items-center gap-1 cursor-pointer transition border whitespace-nowrap ${
                  mailerState.port443Ready
                    ? 'bg-emerald-500/10 text-[var(--accent-emerald)] border-emerald-500/25 hover:bg-emerald-500/20'
                    : 'bg-amber-500/10 text-amber-500 border-amber-500/30 hover:bg-amber-500/20'
                }" title="Inspect email delivery status &amp; send test">
                  ${getSvgIcon(mailerState.port443Ready ? 'checkCircle' : 'alertTriangle', 'w-3 h-3 shrink-0')}
                  <span>${mailerState.port443Ready ? escapeHtml(mailerState.provider || 'Connected') : 'Email Setup Required'}</span>
                </button>
              </div>
              <p class="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Sender: <span class="font-mono text-[var(--text-primary)]">${escapeHtml(mailerState.currentSender || ownerEmail)}</span> • Manage calls, scoring &amp; open the <a href="/outreach/automation${keyQuery}" class="text-[var(--accent-cyan)] hover:underline font-semibold">Email Automation</a> matrix.
              </p>
            </div>
          </div>
          <button type="button" onclick="openEmailSetupModal()" class="self-start sm:self-center px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
            ${getSvgIcon('sliders', 'w-3.5 h-3.5 text-[var(--accent-cyan)]')}
            <span>Email Setup</span>
          </button>
        </div>

        <div class="flex items-center gap-2 flex-wrap pt-2.5 border-t border-[var(--border-subtle)]/60">
          <a href="/outreach/automation${keyQuery}" class="px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-[var(--accent-cyan)] border border-cyan-500/35 font-bold text-xs transition inline-flex items-center gap-1.5 whitespace-nowrap">
            ${getSvgIcon('mail', 'w-3.5 h-3.5')}
            <span>Email Automation Matrix</span>
          </a>
          <button type="button" onclick="openAddProspectModal()" class="px-3.5 py-2 rounded-xl bg-[var(--accent-emerald)] hover:opacity-90 text-black font-extrabold text-xs transition shadow-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
            ${getSvgIcon('plus', 'w-3.5 h-3.5')}
            <span>Add Prospect</span>
          </button>
          <button type="button" onclick="triggerOutreachWorker(true)" id="btnTriggerWorker" class="px-3 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
            ${getSvgIcon('play', 'w-3.5 h-3.5 text-cyan-400')}
            <span>Send Verified Queue</span>
          </button>
          <button type="button" onclick="copySheetsTsv()" id="btnCopySheets" class="px-3 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
            ${getSvgIcon('copy', 'w-3.5 h-3.5 text-emerald-400')}
            <span>Copy Sheet TSV</span>
          </button>
          <a href="/outreach/export-csv${keyQuery}" class="px-3 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition inline-flex items-center gap-1.5 whitespace-nowrap">
            ${getSvgIcon('download', 'w-3.5 h-3.5 text-emerald-500')}
            <span>Export CSV</span>
          </a>
        </div>
      </div>

      <!-- Search & Filter Bar -->
      <div class="flex flex-col gap-3 bg-[var(--bg-card)] p-3.5 rounded-2xl border border-[var(--border-subtle)]">
        <div class="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div class="flex items-center gap-1.5 overflow-x-auto text-xs">
            <span class="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider mr-1">View:</span>
            <button type="button" onclick="filterNiche('trades')" id="tab-niche-trades" class="niche-filter-tab px-3 py-1.5 rounded-xl bg-cyan-500/15 text-[var(--accent-cyan)] border border-cyan-500/35 font-bold transition flex items-center gap-1.5 cursor-pointer">
              <span>Trade Contractors (${hvacTradeCount})</span>
            </button>
            <button type="button" onclick="filterNiche('qualified')" id="tab-niche-qualified" class="niche-filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition flex items-center gap-1.5 cursor-pointer">
              <span>Qualified 60+ (${qualifiedCount})</span>
            </button>
            <button type="button" onclick="filterNiche('needs_approval')" id="tab-niche-needs_approval" class="niche-filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition flex items-center gap-1.5 cursor-pointer">
              <span>Needs Verification (${awaitingApprovalCount})</span>
            </button>
            <button type="button" onclick="filterNiche('all')" id="tab-niche-all" class="niche-filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition flex items-center gap-1.5 cursor-pointer">
              <span>All (${total})</span>
            </button>
          </div>

          <div class="relative">
            <input
              id="searchInput"
              type="text"
              placeholder="Search business name, owner, email, city, phone..."
              oninput="applyCombinedFilter()"
              class="w-full md:w-80 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-emerald-500 transition"
            />
          </div>
        </div>

        <div class="flex items-center gap-1.5 overflow-x-auto text-xs border-t border-[var(--border-subtle)]/60 pt-2.5">
          <span class="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider mr-1">Status:</span>
          <button type="button" onclick="filterStatus('all')" id="tab-all" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--accent-emerald)] text-black font-bold transition cursor-pointer">All Statuses</button>
          <button type="button" onclick="filterStatus('pending')" id="tab-pending" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">Pending (${statusCounts.pending})</button>
          <button type="button" onclick="filterStatus('active')" id="tab-active" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">Active (${statusCounts.active})</button>
          <button type="button" onclick="filterStatus('replied')" id="tab-replied" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">Replied (${statusCounts.replied})</button>
          <button type="button" onclick="filterStatus('meeting_booked')" id="tab-meeting_booked" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer whitespace-nowrap">Booked (${statusCounts.meeting_booked})</button>
          <button type="button" onclick="filterStatus('unsubscribed')" id="tab-unsubscribed" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer whitespace-nowrap">Unsubscribed (${statusCounts.unsubscribed})</button>
          ${statusCounts.completed > 0 ? `<button type="button" onclick="filterStatus('completed')" id="tab-completed" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer whitespace-nowrap">Completed (${statusCounts.completed})</button>` : ''}
        </div>
      </div>

      <!-- Clean Business-First Prospects Table -->
      <div class="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden shadow-2xl">
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="text-[11px] uppercase tracking-wider text-[var(--text-muted)] bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]">
              <tr>
                <th class="py-3.5 px-3.5 font-semibold sticky left-0 z-20 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)]/60">Business &amp; Score</th>
                <th class="py-3.5 px-3.5 font-semibold">Owner &amp; Email</th>
                <th class="py-3.5 px-3.5 font-semibold">Phone</th>
                <th class="py-3.5 px-3.5 font-semibold">4 Stages</th>
                <th class="py-3.5 px-3.5 font-semibold">Lead Brief</th>
                <th class="py-3.5 px-3.5 font-semibold text-center">Status</th>
                <th class="py-3.5 px-3.5 font-semibold text-right sticky right-0 z-20 bg-[var(--bg-surface)] border-l border-[var(--border-subtle)]/60">Actions</th>
              </tr>
            </thead>
            <tbody id="prospectsTableBody" class="divide-y divide-[var(--border-subtle)]/60 text-[var(--text-secondary)]">
              ${enrichedList
                .map((p) => {
                  const isTrade = p.niche !== 'medspa';
                  const qScore = p.qual_score !== undefined && p.qual_score !== null ? Number(p.qual_score) : null;
                  const qGrade = p.qual_grade || '';
                  const qColor =
                    qScore === null
                      ? 'bg-gray-500/10 text-gray-400 border-gray-500/20'
                      : qScore >= 80
                      ? 'bg-emerald-500/15 text-[var(--accent-emerald)] border-emerald-500/30'
                      : qScore >= 60
                      ? 'bg-cyan-500/15 text-[var(--accent-cyan)] border-cyan-500/30'
                      : 'bg-rose-500/15 text-rose-500 border-rose-500/30';

                  const stagePillsHtml = [1, 2, 3, 4]
                    .map((num) => {
                      const st = p.stages[String(num)];
                      const stCls = getStageBadgeClass(st.status);
                      const statusWord = getStageStatusLabel(st.status);
                      const sentVia = st.status === 'sent' ? formatShortSenderHandle(st.sentFrom) : '';
                      const labelText = sentVia ? `${statusWord} (${sentVia})` : statusWord;
                      return `<button type="button" onclick="openEmailWorkspace('${escapeHtml(p.id)}', ${num})" class="px-2 py-1 rounded-lg border font-mono text-[10px] font-bold transition hover:scale-105 cursor-pointer ${stCls}" title="Stage ${num}: ${escapeHtml(st.subject)} (${escapeHtml(labelText)}${st.sentFrom ? ` — ${escapeHtml(st.sentFrom)}` : ''})">S${num}: ${escapeHtml(labelText)}</button>`;
                    })
                    .join('');

                  return `
                  <tr class="hover:bg-[var(--bg-hover)] transition prospect-row"
                      data-id="${escapeHtml(p.id)}"
                      data-status="${escapeHtml(p.status)}"
                      data-istrade="${isTrade ? 'true' : 'false'}"
                      data-qual="${qScore ?? -1}"
                      data-needsapproval="${p.hasDraftWaiting ? 'true' : 'false'}"
                      data-allverified="${p.allUnsentVerified ? 'true' : 'false'}"
                      data-emailready="${p.emailReady ? 'true' : 'false'}"
                      data-search="${escapeHtml(`${p.clinic_name || ''} ${p.doctor_name || ''} ${p.email || ''} ${p.city || ''} ${p.phone || ''} ${p.niche || ''}`.toLowerCase())}">
                    <td class="py-3 px-3.5 sticky left-0 z-10 bg-[var(--bg-card)] border-r border-[var(--border-subtle)]/50 min-w-[190px] max-w-[230px]">
                      <div class="flex items-center gap-2 flex-wrap">
                        <button type="button" onclick="openEmailWorkspace('${escapeHtml(p.id)}', 1)" class="font-bold text-sm text-[var(--text-primary)] hover:text-[var(--accent-emerald)] text-left transition cursor-pointer">
                          ${escapeHtml(p.clinic_name || 'Unnamed Business')}
                        </button>
                        ${
                          qScore !== null
                            ? `<span class="px-2 py-0.5 rounded text-[10px] font-bold font-mono border ${qColor}">${qScore}/100 ${escapeHtml(qGrade)}</span>`
                            : ''
                        }
                      </div>
                      <div class="text-[11px] text-[var(--text-muted)] flex items-center gap-2 mt-1">
                        <span>${escapeHtml(p.city || 'US')}</span>
                        <span>•</span>
                        <span class="uppercase font-mono text-[10px]">${escapeHtml(p.niche || 'trade')}</span>
                        ${
                          p.review_count
                            ? `<span>•</span><span class="text-amber-400 font-mono">${escapeHtml(p.google_rating || '4.8')}★ (${p.review_count})</span>`
                            : ''
                        }
                        ${
                          p.website_url
                            ? `<a href="${escapeHtml(p.website_url)}" target="_blank" class="text-[var(--accent-cyan)] hover:underline inline-flex items-center gap-0.5"><span>Site</span>${getSvgIcon('external', 'w-2.5 h-2.5')}</a>`
                            : ''
                        }
                      </div>
                    </td>

                    <td class="py-3.5 px-4" id="contact-cell-${escapeHtml(p.id)}">
                      <div class="space-y-1">
                        <div class="font-semibold text-xs ${!p.ownerPlaceholder ? 'text-[var(--text-primary)]' : 'text-amber-400'}">
                          ${escapeHtml(p.doctor_name || 'Add Owner Name')}
                        </div>
                        <div class="font-mono text-[11px] ${p.emailReady ? 'text-[var(--accent-cyan)]' : 'text-amber-400'} truncate max-w-[190px]" title="${escapeHtml(p.email || 'Missing Email')}">
                          ${escapeHtml(p.emailReady ? p.email : p.email ? `${p.email} (Replace)` : 'Missing Email')}
                        </div>
                      </div>
                    </td>

                    <td class="py-3.5 px-4 whitespace-nowrap">
                      ${
                        p.phone
                          ? `<a href="tel:${String(p.phone).replace(/[^0-9+]/g, '')}" class="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[var(--accent-emerald-subtle)] hover:bg-[var(--accent-emerald)]/20 text-[var(--accent-emerald)] border border-[var(--accent-emerald)]/30 rounded-xl font-mono font-bold text-xs transition">
                              ${getSvgIcon('phone', 'w-3 h-3')}
                              <span>${escapeHtml(formatUsPhone(p.phone))}</span>
                            </a>`
                          : `<span class="text-[var(--text-muted)] italic">No phone</span>`
                      }
                    </td>

                    <td class="py-3.5 px-4" id="stages-cell-${escapeHtml(p.id)}">
                      <div class="flex flex-wrap gap-1.5">
                        ${stagePillsHtml}
                      </div>
                    </td>

                    <td class="py-3.5 px-4 max-w-xs">
                      <p class="text-[11px] text-[var(--text-secondary)] leading-snug line-clamp-2" title="${escapeHtml(p.brief.observation)}">
                        ${escapeHtml(p.brief.observation)}
                      </p>
                    </td>

                    <td class="py-3.5 px-4 text-center whitespace-nowrap">
                      <select onchange="updateProspectStatus('${escapeHtml(p.id)}', this.value)" class="bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold rounded-xl px-2.5 py-1 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-emerald)]">
                        <option value="pending" ${p.status === 'pending' ? 'selected' : ''}>Pending</option>
                        <option value="active" ${p.status === 'active' ? 'selected' : ''}>Active</option>
                        <option value="replied" ${p.status === 'replied' ? 'selected' : ''}>Replied</option>
                        <option value="meeting_booked" ${p.status === 'meeting_booked' ? 'selected' : ''}>Meeting Booked</option>
                        <option value="completed" ${p.status === 'completed' ? 'selected' : ''}>Completed</option>
                        <option value="unsubscribed" ${p.status === 'unsubscribed' ? 'selected' : ''}>Unsubscribed</option>
                      </select>
                    </td>

                    <td class="py-3 px-3.5 text-right whitespace-nowrap space-x-1 sticky right-0 z-10 bg-[var(--bg-card)] border-l border-[var(--border-subtle)]/50">
                      <button type="button" onclick="openEmailWorkspace('${escapeHtml(p.id)}', 1)" class="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-[var(--accent-emerald)] border border-emerald-500/35 text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap">
                        ${getSvgIcon('edit', 'w-3 h-3')}
                        <span>Customize &amp; Approve</span>
                      </button>
                      <button type="button" onclick="confirmDeleteProspect('${escapeHtml(p.id)}')" class="p-1.5 text-[var(--text-muted)] hover:text-rose-400 transition inline-flex items-center justify-center align-middle cursor-pointer" title="Remove prospect">
                        ${getSvgIcon('trash', 'w-3.5 h-3.5')}
                      </button>
                    </td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
        ${
          list.length === 0
            ? `<div class="p-12 text-center text-[var(--text-muted)] text-xs space-y-2">
                <p class="font-medium text-[var(--text-secondary)]">No prospects in database yet. Click "Add Prospect" or run Lead Hunter.</p>
              </div>`
            : ''
        }
      </div>
    </div>
  `;

  const extraScripts = renderEmailWorkspaceModalsAndScripts({
    clientProspectsJson,
    mailerState,
    ownerEmail,
    defaultFilter: 'trades',
  });

  return renderSaasShell({
    title: 'SureGreet AI — Pipeline CRM',
    activeNav: 'pipeline',
    pageHeading: 'Pipeline CRM',
    badgeText: `${total} Prospects • ${verifiedStepsTotal} Verified Steps`,
    bodyContent,
    extraScripts,
    authKeyParam: authKey,
    dynamicCounts: { pipeline: total, automation: `${verifiedStepsTotal}✓` },
  });
}
