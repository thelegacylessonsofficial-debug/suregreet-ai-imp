import cron from 'node-cron';
import { DateTime } from 'luxon';
import { config } from '../config.js';
import { getDueProspects, getMostRecentSendTimestamp, sendOutreachStep } from '../services/outreachService.js';
import { getNextPendingStep, getProspectStages } from '../services/stageSequenceService.js';
import { sendAutomationAlert } from '../services/alertService.js';

const MIN_AUTOMATED_GAP_MS = 3 * 60 * 1000; // 3-minute DB-backed anti-spam spacing across automated ticks
const STALE_LOCK_MS = 5 * 60 * 1000;

let isQueueProcessing = false;
let queueStartedAt = 0;

/**
 * Checks whether the current time in US Eastern Time is within US B2B sending windows:
 * Monday through Friday, 6:00 AM – 8:30 PM EST (covers 6–8 AM morning + daytime + 4:30–6 PM evening across ET/CT/MT/PT).
 */
export function isWithinSendingWindow(nowOverride = null) {
  const now = (nowOverride ? DateTime.fromJSDate(new Date(nowOverride)) : DateTime.now()).setZone(config.timezone);
  const weekday = now.weekday; // 1 = Monday, 5 = Friday, 6 = Saturday, 7 = Sunday
  const hour = now.hour;
  const minute = now.minute;

  // Weekdays only
  if (weekday < 1 || weekday > 5) {
    return false;
  }

  // 6:00 AM (06:00) to 8:30 PM (20:30) EST
  if (hour < 6) return false;
  if (hour > 20) return false;
  if (hour === 20 && minute > 30) return false;

  return true;
}

/**
 * Process due prospects in the outreach queue.
 * Automated ticks (`force=false`) send 1 due prospect immediately with a stateless DB cooldown (>=3 min)
 * so Render Free Tier never freezes mid-sleep or times out HTTP wake pings.
 * Manual `force=true` triggers send up to 5 verified prospects with short jitter.
 */
export async function runOutreachQueueWorker({ force = false, _deps = {} } = {}) {
  const getDueProspectsFn = _deps.getDueProspectsFn || getDueProspects;
  const sendOutreachStepFn = _deps.sendOutreachStepFn || sendOutreachStep;
  const getLastSentAtFn = _deps.getLastSentAtFn || getMostRecentSendTimestamp;

  if (isQueueProcessing && Date.now() - queueStartedAt < STALE_LOCK_MS) {
    console.log('[Outreach Worker] Another worker instance is currently running. Skipping.');
    return { status: 'already_running' };
  }

  const nowEST = DateTime.now().setZone(config.timezone);

  if (!force && !isWithinSendingWindow(_deps.now || null)) {
    console.log(
      `[Outreach Worker] Outside US sending window (Mon-Fri 6:00 AM - 8:30 PM EST). Current time: ${nowEST.toFormat(
        'ccc, LLL dd, hh:mm a'
      )} EST. Sleeping.`
    );
    return { status: 'outside_window', currentEST: nowEST.toISO() };
  }

  if (!force && !_deps.skipCooldown && typeof getLastSentAtFn === 'function') {
    try {
      const lastSentMs = await getLastSentAtFn();
      const elapsedMs = lastSentMs ? Date.now() - lastSentMs : Infinity;
      if (lastSentMs && elapsedMs >= 0 && elapsedMs < MIN_AUTOMATED_GAP_MS) {
        const waitSecondsRemaining = Math.ceil((MIN_AUTOMATED_GAP_MS - elapsedMs) / 1000);
        console.log(`[Outreach Worker] Anti-spam cooldown active (${waitSecondsRemaining}s remaining). Skipping tick.`);
        return { status: 'cooldown_active', waitSecondsRemaining, processedCount: 0 };
      }
    } catch (coolErr) {
      console.warn('[Outreach Worker] Cooldown lookup failed, proceeding cleanly:', coolErr.message);
    }
  }

  isQueueProcessing = true;
  queueStartedAt = Date.now();
  console.log(`[Outreach Worker] Active sending window verified (${nowEST.toFormat('ccc, hh:mm a')} EST). Querying due prospects...`);

  try {
    const batchLimit = force ? 5 : 1;
    const dueProspects = await getDueProspectsFn(batchLimit);

    if (dueProspects.length === 0) {
      console.log('[Outreach Worker] No prospects currently due for outreach.');
      return { status: 'no_prospects_due', processedCount: 0 };
    }

    console.log(`[Outreach Worker] Found ${dueProspects.length} prospect(s) due.`);

    let processedCount = 0;
    let awaitingApprovalCount = 0;
    const results = [];
    const approvedQueue = [];

    for (const prospect of dueProspects) {
      const stages = getProspectStages(prospect);
      const nextStep = getNextPendingStep(stages, prospect.current_step || 0);
      if (!nextStep || nextStep > 4) continue;

      const stageObj = stages[String(nextStep)];
      if (!stageObj || stageObj.status !== 'approved') {
        awaitingApprovalCount++;
        console.log(`[Outreach Worker] Waiting for verification on Stage ${nextStep} for ${prospect.clinic_name || prospect.email}.`);
        results.push({
          id: prospect.id,
          email: prospect.email,
          step: nextStep,
          status: 'awaiting_approval',
        });
        continue;
      }

      approvedQueue.push({ prospect, nextStep });
    }

    for (let i = 0; i < approvedQueue.length; i++) {
      const { prospect, nextStep } = approvedQueue[i];

      if (i > 0) {
        const minWait = process.env.DISPATCHER_MIN_WAIT_SEC ? Number(process.env.DISPATCHER_MIN_WAIT_SEC) : 2;
        const maxWait = process.env.DISPATCHER_MAX_WAIT_SEC ? Number(process.env.DISPATCHER_MAX_WAIT_SEC) : 4;
        const jitterSeconds = Math.floor(Math.random() * (maxWait - minWait + 1) + minWait);
        if (jitterSeconds > 0) {
          await new Promise((resolve) => setTimeout(resolve, jitterSeconds * 1000));
        }
      }

      console.log(`[Outreach Worker] Dispatching approved Stage ${nextStep} to ${prospect.email} (${prospect.clinic_name || 'Company'})...`);

      const dispatchResult = await sendOutreachStepFn({
        prospectId: prospect.id,
        stepNumber: nextStep,
      });

      if (dispatchResult.success) {
        processedCount++;
        results.push({
          id: prospect.id,
          email: prospect.email,
          step: nextStep,
          status: 'dispatched',
          senderFrom: dispatchResult.emailResult?.from || '',
          nextDueAt: dispatchResult.prospect?.next_due_at,
        });
      } else if (dispatchResult.awaitingApproval) {
        awaitingApprovalCount++;
        results.push({
          id: prospect.id,
          email: prospect.email,
          step: nextStep,
          status: 'awaiting_approval',
        });
      } else {
        console.error(`[Outreach Worker] Failed dispatching to ${prospect.email}:`, dispatchResult.error);
        results.push({
          id: prospect.id,
          email: prospect.email,
          step: nextStep,
          status: 'failed',
          error: dispatchResult.error,
        });
      }
    }

    console.log(`[Outreach Worker] Queue batch finished. Sent ${processedCount} approved email(s), ${awaitingApprovalCount} waiting verification.`);
    return { status: 'completed', processedCount, awaitingApprovalCount, results };
  } catch (err) {
    console.error('[Outreach Worker] Fatal error in queue processor:', err);
    await sendAutomationAlert({
      automationName: 'Outreach Automated Queue Worker',
      action: 'runOutreachQueueWorker',
      error: err,
      severity: 'HIGH',
    });
    return { status: 'error', message: err.message };
  } finally {
    isQueueProcessing = false;
    queueStartedAt = 0;
  }
}

/**
 * Initialize 5-minute Cron Queue Worker (matches 3-5 min safe domain spacing)
 */
export function initOutreachCron() {
  cron.schedule(
    '*/5 * * * *',
    async () => {
      try {
        await runOutreachQueueWorker({ force: false });
      } catch (err) {
        console.error('[Outreach Cron] Error in cron execution:', err);
      }
    },
    {
      timezone: config.timezone,
    }
  );

  console.log('[Cron] Initialized Outreach Queue Worker (Runs every 5 mins, Mon-Fri 6:00 AM - 8:30 PM EST).');
}
