/**
 * SureGreet AI — Clean Outbound Pipeline & 4-Stage Email Approval Workspace View
 *
 * Replaces legacy Harvey Studio clutter with a clean business-first table and
 * per-prospect 4-stage customizable workspace (editable Business Name, Owner Name,
 * Email in top-right corner + independent Stage 1–4 Subject, Body, Context, and Approval).
 */

import { renderSaasShell, getSvgIcon } from './saasLayout.js';
import { buildProspectBrief, getProspectStages, isSendableEmail } from '../services/stageSequenceService.js';

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatUsPhone(raw) {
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

function getStageBadgeClass(status) {
  if (status === 'sent') return 'bg-blue-500/15 text-blue-300 border-blue-500/35';
  if (status === 'approved') return 'bg-emerald-500/15 text-[var(--accent-emerald)] border-emerald-500/35';
  if (status === 'skipped') return 'bg-slate-500/10 text-[var(--text-muted)] border-[var(--border-subtle)] line-through opacity-60';
  return 'bg-amber-500/10 text-amber-400 border-amber-500/30';
}

export function renderPipelineDashboardHtml({ list = [], mailerState = {}, ownerEmail = 'architd062@gmail.com', authKey = '' }) {
  const total = list.length;
  const hvacTradeCount = list.filter((p) => p.niche !== 'medspa').length;
  const qualifiedCount = list.filter((p) => (p.qual_score || 0) >= 60).length;

  const enrichedList = list.map((p) => {
    const stages = getProspectStages(p);
    const brief = buildProspectBrief(p);
    const stageValues = [1, 2, 3, 4].map((num) => stages[String(num)]);
    const hasDraftWaiting = stageValues.some((st) => st.status === 'draft');
    const hasApprovedReady = stageValues.some((st) => st.status === 'approved');
    const emailReady = isSendableEmail(p.email);
    return {
      ...p,
      stages,
      brief,
      hasDraftWaiting,
      hasApprovedReady,
      emailReady,
    };
  });

  const awaitingApprovalCount = enrichedList.filter((p) => p.hasDraftWaiting && p.status !== 'replied' && p.status !== 'meeting_booked' && p.status !== 'completed' && p.status !== 'unsubscribed').length;
  const approvedReadyCount = enrichedList.filter((p) => p.hasApprovedReady && p.status !== 'replied' && p.status !== 'meeting_booked' && p.status !== 'unsubscribed').length;
  const activeCount = enrichedList.filter((p) => p.status === 'active').length;
  const repliedBookedCount = enrichedList.filter((p) => p.status === 'replied' || p.status === 'meeting_booked').length;

  const clientProspectsJson = JSON.stringify(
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
      next_due_at: p.next_due_at || null,
      brief: p.brief,
      stages: p.stages,
      emailReady: p.emailReady,
    }))
  )
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  const statusCounts = {
    pending: enrichedList.filter((p) => p.status === 'pending').length,
    active: activeCount,
    replied: enrichedList.filter((p) => p.status === 'replied').length,
    meeting_booked: enrichedList.filter((p) => p.status === 'meeting_booked').length,
  };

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
            <span>Needs Your Approval</span>
            ${getSvgIcon('edit', 'w-3.5 h-3.5 text-amber-400')}
          </div>
          <div class="text-2xl font-bold text-amber-300 tracking-tight">${awaitingApprovalCount}</div>
          <div class="text-[11px] text-amber-400/80 font-mono">Zero Auto-Send Until Approved</div>
        </div>

        <div class="bg-emerald-950/20 border border-emerald-500/30 rounded-2xl p-4 space-y-1 shadow-md">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center justify-between">
            <span>Approved &amp; Queued</span>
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

      <!-- Clean Action & Email Connection Bar -->
      <div class="bg-[var(--bg-card)] border border-[var(--border-subtle)] border-l-4 border-l-emerald-500 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-[var(--accent-emerald)] shrink-0">
            ${getSvgIcon('mail', 'w-5 h-5')}
          </div>
          <div>
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider">Personalized Email Approval Engine</h3>
              <button type="button" onclick="openEmailSetupModal()" class="text-[10px] px-2 py-0.5 rounded font-mono font-bold inline-flex items-center gap-1 cursor-pointer transition border ${
                mailerState.port443Ready
                  ? 'bg-emerald-500/10 text-[var(--accent-emerald)] border-emerald-500/25 hover:bg-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-500 border-amber-500/30 hover:bg-amber-500/20'
              }" title="Inspect email delivery status &amp; send test">
                ${getSvgIcon(mailerState.port443Ready ? 'checkCircle' : 'alertTriangle', 'w-3 h-3')}
                <span>${mailerState.port443Ready ? escapeHtml(mailerState.provider || 'Connected') : 'Email Setup Required'}</span>
              </button>
            </div>
            <p class="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Sender: <span class="font-mono text-[var(--text-primary)]">${escapeHtml(mailerState.currentSender || ownerEmail)}</span> • 4 Customizable Stages • Strict Per-Stage Approval Lock.
            </p>
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0 flex-wrap">
          <button type="button" onclick="openAddProspectModal()" class="px-3.5 py-2 rounded-xl bg-[var(--accent-emerald)] hover:opacity-90 text-black font-extrabold text-xs transition shadow-md flex items-center gap-1.5 cursor-pointer">
            ${getSvgIcon('plus', 'w-3.5 h-3.5')}
            <span>Add Prospect</span>
          </button>
          <button type="button" onclick="triggerOutreachWorker(true)" id="btnTriggerWorker" class="px-3 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] transition flex items-center gap-1.5 cursor-pointer">
            ${getSvgIcon('play', 'w-3.5 h-3.5 text-cyan-400')}
            <span>Send Approved Queue</span>
          </button>
          <button type="button" onclick="copySheetsTsv()" id="btnCopySheets" class="px-3 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center gap-1.5 cursor-pointer">
            ${getSvgIcon('copy', 'w-3.5 h-3.5 text-emerald-400')}
            <span>Copy Sheet TSV</span>
          </button>
          <a href="/outreach/export-csv" class="px-3 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center gap-1.5">
            ${getSvgIcon('download', 'w-3.5 h-3.5 text-emerald-500')}
            <span>Export CSV</span>
          </a>
          <button type="button" onclick="openEmailSetupModal()" class="px-3 py-2 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition flex items-center gap-1.5 cursor-pointer">
            ${getSvgIcon('sliders', 'w-3.5 h-3.5 text-[var(--accent-cyan)]')}
            <span>Email Setup</span>
          </button>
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
              <span>Needs Approval (${awaitingApprovalCount})</span>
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
          <button type="button" onclick="filterStatus('meeting_booked')" id="tab-meeting_booked" class="filter-tab px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-medium transition cursor-pointer">Booked (${statusCounts.meeting_booked})</button>
        </div>
      </div>

      <!-- Clean Business-First Prospects Table -->
      <div class="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden shadow-2xl">
        <div class="overflow-x-auto">
          <table class="w-full text-xs text-left">
            <thead class="text-[11px] uppercase tracking-wider text-[var(--text-muted)] bg-[var(--bg-surface)]/80 border-b border-[var(--border-subtle)]">
              <tr>
                <th class="py-3.5 px-4 font-semibold">Business Name &amp; Score</th>
                <th class="py-3.5 px-4 font-semibold">Owner &amp; Email</th>
                <th class="py-3.5 px-4 font-semibold">Phone</th>
                <th class="py-3.5 px-4 font-semibold">4 Customizable Stages</th>
                <th class="py-3.5 px-4 font-semibold">Lead Brief</th>
                <th class="py-3.5 px-4 font-semibold text-center">Status</th>
                <th class="py-3.5 px-4 font-semibold text-right">Email Actions</th>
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
                      const statusWord = st.status === 'sent' ? 'Sent' : st.status === 'approved' ? 'Approved' : st.status === 'skipped' ? 'Skip' : 'Draft';
                      return `<button type="button" onclick="openEmailWorkspace('${p.id}', ${num})" class="px-2 py-1 rounded-lg border font-mono text-[10px] font-bold transition hover:scale-105 cursor-pointer ${stCls}" title="Stage ${num}: ${escapeHtml(st.subject)} (${statusWord})">S${num}: ${statusWord}</button>`;
                    })
                    .join('');

                  return `
                  <tr class="hover:bg-[var(--bg-hover)] transition prospect-row"
                      data-id="${p.id}"
                      data-status="${escapeHtml(p.status)}"
                      data-istrade="${isTrade ? 'true' : 'false'}"
                      data-qual="${qScore ?? -1}"
                      data-needsapproval="${p.hasDraftWaiting ? 'true' : 'false'}"
                      data-search="${escapeHtml(`${p.clinic_name || ''} ${p.doctor_name || ''} ${p.email || ''} ${p.city || ''} ${p.phone || ''} ${p.niche || ''}`.toLowerCase())}">
                    <!-- Business Name & Qual Score -->
                    <td class="py-3.5 px-4">
                      <div class="flex items-center gap-2 flex-wrap">
                        <button type="button" onclick="openEmailWorkspace('${p.id}', 1)" class="font-bold text-sm text-[var(--text-primary)] hover:text-[var(--accent-emerald)] text-left transition cursor-pointer">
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

                    <!-- Editable Owner Name & Email Preview -->
                    <td class="py-3.5 px-4" id="contact-cell-${p.id}">
                      <div class="space-y-1">
                        <div class="font-semibold text-xs ${p.doctor_name ? 'text-[var(--text-primary)]' : 'text-amber-400'}">
                          ${escapeHtml(p.doctor_name || 'Add Owner Name')}
                        </div>
                        <div class="font-mono text-[11px] ${p.emailReady ? 'text-[var(--accent-cyan)]' : 'text-amber-400'} truncate max-w-[190px]" title="${escapeHtml(p.email || 'No email')}">
                          ${escapeHtml(p.emailReady ? p.email : p.email ? `${p.email} (Needs Real Email)` : 'Needs Owner Email')}
                        </div>
                      </div>
                    </td>

                    <!-- Phone -->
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

                    <!-- 4-Stage Progress Pills -->
                    <td class="py-3.5 px-4" id="stages-cell-${p.id}">
                      <div class="flex flex-wrap gap-1.5">
                        ${stagePillsHtml}
                      </div>
                    </td>

                    <!-- Concise Lead Brief -->
                    <td class="py-3.5 px-4 max-w-xs">
                      <p class="text-[11px] text-[var(--text-secondary)] leading-snug line-clamp-2" title="${escapeHtml(p.brief.observation)}">
                        ${escapeHtml(p.brief.observation)}
                      </p>
                    </td>

                    <!-- Status Select -->
                    <td class="py-3.5 px-4 text-center whitespace-nowrap">
                      <select onchange="updateProspectStatus('${p.id}', this.value)" class="bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold rounded-xl px-2.5 py-1 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-emerald)]">
                        <option value="pending" ${p.status === 'pending' ? 'selected' : ''}>Pending</option>
                        <option value="active" ${p.status === 'active' ? 'selected' : ''}>Active</option>
                        <option value="replied" ${p.status === 'replied' ? 'selected' : ''}>Replied</option>
                        <option value="meeting_booked" ${p.status === 'meeting_booked' ? 'selected' : ''}>Meeting Booked</option>
                        <option value="completed" ${p.status === 'completed' ? 'selected' : ''}>Completed</option>
                        <option value="unsubscribed" ${p.status === 'unsubscribed' ? 'selected' : ''}>Unsubscribed</option>
                      </select>
                    </td>

                    <!-- Primary Action -->
                    <td class="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                      <button type="button" onclick="openEmailWorkspace('${p.id}', 1)" class="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-[var(--accent-emerald)] border border-emerald-500/35 text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5">
                        ${getSvgIcon('edit', 'w-3 h-3')}
                        <span>Customize &amp; Approve</span>
                      </button>
                      <button type="button" onclick="confirmDeleteProspect('${p.id}')" class="p-1.5 text-[var(--text-muted)] hover:text-rose-400 transition inline-flex items-center justify-center align-middle cursor-pointer" title="Remove prospect">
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

  const extraScripts = `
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

            <div class="flex items-center justify-between gap-2 pt-0.5">
              <label class="inline-flex items-center gap-1.5 text-[10px] text-[var(--text-secondary)] cursor-pointer">
                <input id="wsApplyGreetingChk" type="checkbox" checked class="rounded border-[var(--border-subtle)]" />
                <span>Update "Hey [Name]," in unsent stages</span>
              </label>
              <button type="button" id="btnSaveContact" onclick="saveCornerContact()" class="px-3 py-1.5 rounded-lg bg-[var(--accent-emerald)] hover:opacity-90 text-black font-bold text-[11px] transition cursor-pointer shrink-0">
                Save Contact
              </button>
            </div>
          </div>
        </div>

        <!-- Middle Body: 4 Stage Selector Tabs + Customizable Stage Editor -->
        <div class="p-4 sm:p-5 overflow-y-auto custom-scrollbar flex-1 space-y-4">
          <!-- 4 Independent Stage Tabs -->
          <div id="wsStageTabs" class="grid grid-cols-2 sm:grid-cols-4 gap-2.5"></div>

          <!-- Sent Lock Notice -->
          <div id="wsSentBanner" class="hidden p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-300 text-[11px] font-semibold flex items-center justify-between">
            <span id="wsSentText">This stage has already been sent and is locked for audit accuracy.</span>
          </div>

          <!-- Stage Fields: Context + Subject + Message Body -->
          <div class="space-y-3 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4">
            <div class="flex items-center justify-between flex-wrap gap-2">
              <div class="flex items-center gap-2">
                <span id="wsActiveStageTitle" class="text-sm font-bold text-[var(--text-primary)]">Stage 1 · Initial Outreach</span>
                <span id="wsActiveStageBadge" class="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono border">Draft</span>
              </div>
              <span id="wsStageWordCount" class="text-[11px] font-mono text-[var(--text-muted)]">0 words</span>
            </div>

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
              Approve All Unsent (1–4)
            </button>
          </div>

          <div class="flex items-center gap-2 flex-wrap justify-end">
            <button type="button" id="btnSaveStageDraft" onclick="saveActiveStage('save')" class="px-4 py-2 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-strong)] text-[var(--text-primary)] text-xs font-bold transition cursor-pointer">
              Save Draft
            </button>
            <button type="button" id="btnApproveStage" onclick="saveActiveStage('approve')" class="px-4 py-2 rounded-xl bg-[var(--accent-emerald)] hover:opacity-90 text-black text-xs font-extrabold transition cursor-pointer shadow-md">
              Approve Stage
            </button>
            <button type="button" id="btnSendStageNow" onclick="approveAndSendActiveStage()" class="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold transition cursor-pointer shadow-md flex items-center gap-1.5">
              ${getSvgIcon('send', 'w-3.5 h-3.5')}
              <span>Approve &amp; Send Now</span>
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
      let activeProspectId = null;
      let activeStageNum = 1;
      let currentStatusFilter = 'all';
      let currentNicheFilter = 'trades';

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

      function getStagePillCls(status, isActiveTab) {
        const ring = isActiveTab ? ' ring-2 ring-cyan-400' : '';
        if (status === 'sent') return 'bg-blue-500/15 text-blue-300 border-blue-500/40' + ring;
        if (status === 'approved') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' + ring;
        if (status === 'skipped') return 'bg-slate-500/10 text-slate-400 border-slate-600/30' + ring;
        return 'bg-amber-500/10 text-amber-300 border-amber-500/35' + ring;
      }

      function openEmailWorkspace(prospectId, stepNum = 1) {
        const p = findProspect(prospectId);
        if (!p) return;
        activeProspectId = p.id;
        activeStageNum = Number(stepNum) || 1;
        renderWorkspaceModal();
        document.getElementById('emailWorkspaceModal')?.classList.remove('hidden');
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
          const valid = Boolean(p.email && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(p.email) && !/^(noemail|no-email|pending[-_.]|unknown)@/i.test(p.email));
          emailBadge.className = valid ? 'text-[10px] font-mono text-emerald-400 font-bold' : 'text-[10px] font-mono text-amber-400 font-bold';
          emailBadge.innerText = valid ? 'Valid Email' : 'Needs Real Email';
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
                '<span class="font-bold text-xs text-[var(--text-primary)]">Stage ' + num + '</span>' +
                '<span class="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border uppercase ' + pillCls + '">' + st.status + '</span>' +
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
          badge.innerText = st.status;
        }

        const ctxInput = document.getElementById('wsStageContextInput');
        const subInput = document.getElementById('wsStageSubjectInput');
        const bodyInput = document.getElementById('wsStageBodyInput');
        ctxInput.value = st.context || '';
        subInput.value = st.subject || '';
        bodyInput.value = st.body || '';

        const isSent = st.status === 'sent';
        ctxInput.disabled = isSent;
        subInput.disabled = isSent;
        bodyInput.disabled = isSent;
        document.getElementById('wsSentBanner')?.classList.toggle('hidden', !isSent);

        ['btnSaveStageDraft', 'btnApproveStage', 'btnSendStageNow', 'btnSkipStage', 'btnRegenStage'].forEach((btnId) => {
          const b = document.getElementById(btnId);
          if (b) b.disabled = isSent;
        });

        updateStageWordCount();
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
        const contactCell = document.getElementById('contact-cell-' + p.id);
        if (contactCell) {
          const valid = Boolean(p.email && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(p.email) && !/^(noemail|no-email|pending[-_.]|unknown)@/i.test(p.email));
          contactCell.innerHTML = '<div class="space-y-1">' +
            '<div class="font-semibold text-xs ' + (p.doctor_name ? 'text-[var(--text-primary)]' : 'text-amber-400') + '">' + escClient(p.doctor_name || 'Add Owner Name') + '</div>' +
            '<div class="font-mono text-[11px] ' + (valid ? 'text-[var(--accent-cyan)]' : 'text-amber-400') + ' truncate max-w-[190px]">' + escClient(p.email || 'Needs Owner Email') + '</div>' +
          '</div>';
        }
        const stagesCell = document.getElementById('stages-cell-' + p.id);
        if (stagesCell && p.stages) {
          stagesCell.innerHTML = '<div class="flex flex-wrap gap-1.5">' + [1, 2, 3, 4].map((num) => {
            const st = p.stages[String(num)];
            const word = st.status === 'sent' ? 'Sent' : st.status === 'approved' ? 'Approved' : st.status === 'skipped' ? 'Skip' : 'Draft';
            const cls = getStagePillCls(st.status, false);
            return '<button type="button" onclick="openEmailWorkspace(\\'' + escClient(p.id) + '\\', ' + num + ')" class="px-2 py-1 rounded-lg border font-mono text-[10px] font-bold transition cursor-pointer ' + cls + '">S' + num + ': ' + word + '</button>';
          }).join('') + '</div>';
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
          const applyGreeting = Boolean(document.getElementById('wsApplyGreetingChk')?.checked);

          const res = await fetch(getAuthUrl('/outreach/prospect/' + p.id + '/contact'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({ clinicName, doctorName, email, applyGreeting }),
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

        const res = await fetch(getAuthUrl('/outreach/prospect/' + p.id + '/stage'), {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({ stepNumber: activeStageNum, subject, body, context, action }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast('Stage Update Failed', data.error || data.message || 'Failed saving stage', 'error');
          return null;
        }
        p.stages = data.stages;
        renderWorkspaceModal();
        refreshRowSummary(p);
        const toastMsg = action === 'approve' ? 'Stage ' + activeStageNum + ' approved and ready to send.' : action === 'skip' ? 'Stage ' + activeStageNum + ' skipped.' : 'Stage ' + activeStageNum + ' draft saved.';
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
          showToast('All Unsent Approved', (data.approvedCount || 0) + ' stages approved for ' + p.clinic_name, 'success');
        } else {
          showToast('Error', data.error || 'Could not approve stages', 'error');
        }
      }

      async function regenerateActiveStage() {
        const p = findProspect(activeProspectId);
        if (!p) return;
        if (!confirm('Regenerate Stage ' + activeStageNum + ' draft from the latest Business Name, Owner Name, and Brief?')) return;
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
          showToast('Stage Regenerated', 'Fresh personalized draft created for Stage ' + activeStageNum, 'success');
        } else {
          showToast('Error', data.error || 'Failed to regenerate', 'error');
        }
      }

      async function approveAndSendActiveStage() {
        const p = findProspect(activeProspectId);
        if (!p) return;
        const recipientEmail = document.getElementById('wsEmailInput').value.trim();
        if (!confirm('Approve & send Stage ' + activeStageNum + ' NOW to ' + (p.doctor_name || 'Owner') + ' at ' + recipientEmail + '?')) return;

        const btn = document.getElementById('btnSendStageNow');
        if (btn) btn.disabled = true;
        try {
          // Ensure contact changes in corner box are saved first if changed
          if (recipientEmail !== p.email || document.getElementById('wsOwnerInput').value.trim() !== (p.doctor_name || '') || document.getElementById('wsBusinessInput').value.trim() !== (p.clinic_name || '')) {
            await saveCornerContact();
          }

          const approved = await saveActiveStage('approve');
          if (!approved) return;

          const sendRes = await fetch(getAuthUrl('/outreach/send-step'), {
            method: 'POST',
            credentials: 'include',
            headers: getAuthHeaders(),
            body: JSON.stringify({ prospectId: p.id, stepNumber: activeStageNum }),
          });
          const sendData = await sendRes.json();
          if (sendRes.ok && (sendData.success || sendData.status === 'success')) {
            p.stages = sendData.stages || p.stages;
            if (sendData.prospect) {
              p.status = sendData.prospect.status;
              p.current_step = sendData.prospect.current_step;
            }
            renderWorkspaceModal();
            refreshRowSummary(p);
            showToast('Email Dispatched!', 'Stage ' + activeStageNum + ' sent to ' + p.email, 'success');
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
              window.location.href = getAuthUrl('/outreach/prospects?highlight=' + encodeURIComponent(data.prospect.id));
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
        const res = await fetch(getAuthUrl('/outreach/delete'), {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({ prospectId: id }),
        });
        if (res.ok) {
          document.querySelector('.prospect-row[data-id="' + id + '"]')?.remove();
          showToast('Removed', 'Prospect deleted.', 'success');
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
            showToast('Queue Processed', 'Sent ' + (s.processedCount || 0) + ' approved • ' + (s.awaitingApprovalCount || 0) + ' awaiting approval', 'success');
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
          const res = await fetch(getAuthUrl('/outreach/export-tsv'), { headers: getAuthHeaders() });
          const text = await res.text();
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
          const searchText = row.getAttribute('data-search') || '';

          const matchesStatus = currentStatusFilter === 'all' || rowStatus === currentStatusFilter;
          const matchesNiche =
            currentNicheFilter === 'all' ||
            (currentNicheFilter === 'trades' && isTrade) ||
            (currentNicheFilter === 'qualified' && qualVal >= 60) ||
            (currentNicheFilter === 'needs_approval' && needsApproval);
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
          const lines = (data.checks || []).map((c) => '[' + c.provider + '] ' + (c.reachable ? 'PASS' : 'FAIL') + ' - ' + c.note);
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

      applyCombinedFilter();
      setTimeout(focusHighlightedProspect, 80);
    </script>
  `;

  return renderSaasShell({
    title: 'SureGreet AI — Outbound Email Approval Workspace',
    activeNav: 'pipeline',
    pageHeading: 'Pipeline & 4-Stage Email Workspace',
    badgeText: `${total} Prospects • Per-Stage Approval`,
    bodyContent,
    extraScripts,
    authKeyParam: authKey,
    dynamicCounts: { pipeline: total },
  });
}
