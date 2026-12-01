import cron from 'node-cron';
import { DateTime } from 'luxon';
import { sendTelegram } from '../services/telegram.js';
import { sendAutomationAlert } from '../services/alertService.js';
import { getLivePipelineSnapshot } from '../services/outreachService.js';
import {
  IST_ZONE,
  findDueReminderSlot,
  formatSlotReminder,
} from '../services/facebookPlaybookService.js';

// Prevents duplicate Telegram pushes within the same IST date + slot window
const sentSlotsToday = new Set();

function getSlotKey(nowIST, slotId) {
  return `${nowIST.setZone(IST_ZONE).toFormat('yyyy-MM-dd')}:${slotId}`;
}

/**
 * Executes a reminder slot safely with per-day deduplication (unless forced).
 */
export async function dispatchAccountabilitySlot(slotId, { nowIST = DateTime.now().setZone(IST_ZONE), force = false, dryRun = false } = {}) {
  const slotKey = getSlotKey(nowIST, slotId);

  if (!force && sentSlotsToday.has(slotKey)) {
    return { skipped: true, reason: 'already_sent_today', slotId, slotKey };
  }

  const liveStats = await getLivePipelineSnapshot();
  const message = formatSlotReminder(slotId, nowIST, liveStats);

  if (dryRun) {
    return { dryRun: true, sent: false, slotId, slotKey, message, liveStats };
  }

  const tgRes = await sendTelegram(message);
  if (tgRes) {
    sentSlotsToday.add(slotKey);
  }

  return {
    sent: Boolean(tgRes),
    slotId,
    slotKey,
    liveStats,
    message,
  };
}

/**
 * Checks whether a timed HVAC Playbook reminder is currently due (used by HTTP keep-alive ticks
 * so Render Free Tier wake-ups also catch timely reminders within a 25-minute window).
 */
export async function runAccountabilityTick({ forceSlot = null, nowOverride = null, dryRun = false } = {}) {
  const nowIST = nowOverride
    ? DateTime.fromISO(nowOverride, { zone: IST_ZONE })
    : DateTime.now().setZone(IST_ZONE);

  if (forceSlot) {
    return await dispatchAccountabilitySlot(forceSlot, { nowIST, force: true, dryRun });
  }

  const dueSlot = findDueReminderSlot(nowIST, 25);
  if (!dueSlot) {
    return {
      skipped: true,
      reason: 'outside_reminder_windows',
      currentIST: nowIST.toISO(),
    };
  }

  return await dispatchAccountabilitySlot(dueSlot.id, { nowIST, force: false, dryRun });
}

export function initAccountabilityCron() {
  const runScheduled = async (slotId, actionName) => {
    try {
      console.log(`[Accountability Cron] Firing ${slotId} (${actionName})...`);
      await dispatchAccountabilitySlot(slotId);
    } catch (err) {
      console.error(`[Accountability Cron] ${slotId} failed:`, err.message);
      await sendAutomationAlert({
        automationName: 'HVAC Playbook & Accountability Cron',
        action: actionName,
        error: err,
        severity: 'MEDIUM',
      });
    }
  };

  // 1. 07:30 AM IST (Daily) — Morning Cold Call + Playbook Briefing
  cron.schedule('30 7 * * *', () => runScheduled('morning_briefing', 'morning_0730_IST'), { timezone: IST_ZONE });

  // 2. 08:30 AM IST (Sat & Sun) — US Fri/Sat Night After-Hours Study Call Window
  cron.schedule('30 8 * * 6,0', () => runScheduled('weekend_study_calls', 'weekend_study_0830_IST'), { timezone: IST_ZONE });

  // 3. 05:30 PM IST (07:00 AM EST) — FB Block 1 (30m) + 6:15 PM Pre-Flight Prep
  cron.schedule('30 17 * * *', () => runScheduled('block1_scan_post_call', 'fb_block1_1730_IST'), { timezone: IST_ZONE });

  // 4. 06:30 PM IST (08:00 AM EST) — Golden Hour Dial Block #1 (10-12 Dials)
  cron.schedule('30 18 * * *', () => runScheduled('golden_dial_block1', 'golden_dial1_1830_IST'), { timezone: IST_ZONE });

  // 5. 08:15 PM IST (09:45 AM EST / 08:45 AM CST) — Texas/West Golden Dial Block #2 + Email Gate
  cron.schedule('15 20 * * *', () => runScheduled('golden_dial_block2', 'golden_dial2_2015_IST'), { timezone: IST_ZONE });

  // 6. 09:30 PM IST (11:00 AM EST) — Inbound FB DMs + Demo Line Check + 60m Cap Stop
  cron.schedule('30 21 * * *', () => runScheduled('block3_dms_and_demo', 'fb_block3_2130_IST'), { timezone: IST_ZONE });

  // 7. 11:00 PM IST (12:30 PM EST) — EOD Scoreboard + Recording Audit (+ Sunday Review)
  cron.schedule('0 23 * * *', () => runScheduled('eod_lockin', 'eod_2300_IST'), { timezone: IST_ZONE });

  console.log('[Cron] Initialized Cold Calling Golden-Hour + 30-Day HVAC FB Playbook alarms (07:30, Wknd 08:30, 17:30, 18:30, 20:15, 21:30, 23:00 IST).');
}
