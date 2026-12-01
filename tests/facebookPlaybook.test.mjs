import test from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
  IST_ZONE,
  getPlaybookDayNumber,
  getPlaybookDaySpec,
  findDueReminderSlot,
  formatSlotReminder,
  SCHEDULED_POSTS,
} from '../src/services/facebookPlaybookService.js';
import { getColdCallProgress } from '../src/services/coldCallingService.js';
import { generateCoFounderReply } from '../src/services/telegram.js';

test('getPlaybookDayNumber and getColdCallProgress compute days accurately in IST', () => {
  const preLaunch = DateTime.fromISO('2026-12-01T23:45:00', { zone: IST_ZONE });
  assert.equal(getPlaybookDayNumber(preLaunch, '2026-12-02'), 1);

  const day1 = DateTime.fromISO('2026-12-02T07:30:00', { zone: IST_ZONE });
  assert.equal(getPlaybookDayNumber(day1, '2026-12-02'), 1);

  const ccProg = getColdCallProgress(day1);
  assert.equal(ccProg.dayOf120, 3); // Nov 30 = Day 1, Dec 1 = Day 2, Dec 2 = Day 3
  assert.equal(ccProg.nextMilestone.targetUsd, 500);
  assert.equal(ccProg.dailyDialTarget, 19);

  const day11 = DateTime.fromISO('2026-12-12T17:30:00', { zone: IST_ZONE });
  assert.equal(getPlaybookDayNumber(day11, '2026-12-02'), 11);

  const day30 = DateTime.fromISO('2026-12-31T23:00:00', { zone: IST_ZONE });
  assert.equal(getPlaybookDayNumber(day30, '2026-12-02'), 30);
});

test('Days 1-10 enforce comments-only rule while Day 11+ unlocks exact scheduled hooks', () => {
  for (let d = 1; d <= 10; d++) {
    const spec = getPlaybookDaySpec(d);
    assert.equal(spec.postAllowed, false);
    assert.match(spec.postDirective, /NO GROUP POSTS TODAY/);
  }

  for (const d of [11, 12, 13, 14, 18, 19, 21, 23, 25, 26, 27, 29]) {
    const spec = getPlaybookDaySpec(d);
    assert.equal(spec.postAllowed, true);
    assert.ok(spec.scheduledPost);
    assert.equal(spec.scheduledPost.hook, SCHEDULED_POSTS[d].hook);
  }
});

test('findDueReminderSlot catches exact IST Golden Hour and FB slots within 25-minute wake-up window', () => {
  // Weekday 08:35 AM IST -> should NOT fire weekend_study_calls
  const wedMorning = DateTime.fromISO('2026-12-02T08:35:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(wedMorning, 25), null);

  // Saturday 08:35 AM IST -> SHOULD fire weekend_study_calls
  const satMorning = DateTime.fromISO('2026-12-05T08:35:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(satMorning, 25)?.id, 'weekend_study_calls');

  // Weekday 05:35 PM IST -> SHOULD catch block1_scan_post_call
  const block1 = DateTime.fromISO('2026-12-02T17:35:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(block1, 25)?.id, 'block1_scan_post_call');

  // Weekday 06:35 PM IST -> SHOULD catch golden_dial_block1
  const dial1 = DateTime.fromISO('2026-12-02T18:35:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(dial1, 25)?.id, 'golden_dial_block1');

  // Weekday 08:20 PM IST -> SHOULD catch golden_dial_block2
  const dial2 = DateTime.fromISO('2026-12-02T20:20:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(dial2, 25)?.id, 'golden_dial_block2');

  // Outside any window
  const randomTime = DateTime.fromISO('2026-12-02T13:15:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(randomTime, 25), null);
});

test('formatSlotReminder includes Golden Hour dials, zero-dispatch alarm, & Sunday review', () => {
  const sundayEod = DateTime.fromISO('2026-12-06T23:00:00', { zone: IST_ZONE });
  const msgEod = formatSlotReminder('eod_lockin', sundayEod, { totalLeads: 28, hvacWithPhone: 26, emailsSent: 0 });
  assert.match(msgEod, /SUNDAY FUNNEL & FB REVIEW/);
  assert.match(msgEod, /CRM Dispatches: 0/);
  assert.match(msgEod, /Cold Dials Placed/);

  const wedDial2 = DateTime.fromISO('2026-12-02T20:15:00', { zone: IST_ZONE });
  const msgDial2 = formatSlotReminder('golden_dial_block2', wedDial2, { totalLeads: 28, emailsSent: 0 });
  assert.match(msgDial2, /0 emails sent/);
});

test('Telegram Co-Founder commands return live stats, Golden Hour numbers, Screenplay, Gaps, and Prep drills', () => {
  const sampleStats = {
    totalLeads: 28,
    hvacLeads: 26,
    hvacWithPhone: 26,
    emailsSent: 0,
    repliedLeads: 0,
    bookedLeads: 0,
    hvacCallTargets: [{ clinicName: 'Vance AC & Heating', city: 'Fulshear, TX', phone: '(713) 702-4721' }],
  };
  const nowDay11 = DateTime.fromISO('2026-12-12T17:30:00', { zone: IST_ZONE });

  const fbReply = generateCoFounderReply('/fb', sampleStats, nowDay11);
  assert.match(fbReply, /DAY 11 OF 30/);
  assert.match(fbReply, /\$117,000/);

  const callReply = generateCoFounderReply('/call', sampleStats, nowDay11);
  assert.match(callReply, /GOLDEN TIME COLD CALL BRIEFING/);
  assert.match(callReply, /\(713\) 702-4721/);

  const scriptReply = generateCoFounderReply('/script', sampleStats, nowDay11);
  assert.match(scriptReply, /Permission-Based Opener|PBO/);
  assert.match(scriptReply, /morning|8:30/);

  const objReply = generateCoFounderReply('/obj', sampleStats, nowDay11);
  assert.match(objReply, /Not interested/);
  assert.match(objReply, /6-Touch Cadence/);

  const prepReply = generateCoFounderReply('/prep', sampleStats, nowDay11);
  assert.match(prepReply, /135 WPM/);

  const statusReply = generateCoFounderReply('/status', sampleStats, nowDay11);
  assert.match(statusReply, /0 dispatches = \$0 MRR/);
});
