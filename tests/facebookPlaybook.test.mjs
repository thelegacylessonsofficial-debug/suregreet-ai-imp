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
import { generateCoFounderReply } from '../src/services/telegram.js';

test('getPlaybookDayNumber computes days 1..30 accurately in IST', () => {
  const preLaunch = DateTime.fromISO('2026-12-01T23:45:00', { zone: IST_ZONE });
  assert.equal(getPlaybookDayNumber(preLaunch, '2026-12-02'), 1);

  const day1 = DateTime.fromISO('2026-12-02T07:30:00', { zone: IST_ZONE });
  assert.equal(getPlaybookDayNumber(day1, '2026-12-02'), 1);

  const day11 = DateTime.fromISO('2026-12-12T17:00:00', { zone: IST_ZONE });
  assert.equal(getPlaybookDayNumber(day11, '2026-12-02'), 11);

  const day30 = DateTime.fromISO('2026-12-31T23:00:00', { zone: IST_ZONE });
  assert.equal(getPlaybookDayNumber(day30, '2026-12-02'), 30);

  const beyond = DateTime.fromISO('2027-01-15T10:00:00', { zone: IST_ZONE });
  assert.equal(getPlaybookDayNumber(beyond, '2026-12-02'), 30);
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

test('findDueReminderSlot catches exact IST slots within 25-minute wake-up window and respects weekend-only slot', () => {
  // Weekday 08:35 AM IST (Wednesday Dec 2, 2026) -> should NOT fire weekend_study_calls
  const wedMorning = DateTime.fromISO('2026-12-02T08:35:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(wedMorning, 25), null);

  // Saturday 08:35 AM IST (Saturday Dec 5, 2026) -> SHOULD fire weekend_study_calls
  const satMorning = DateTime.fromISO('2026-12-05T08:35:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(satMorning, 25)?.id, 'weekend_study_calls');

  // Weekday 05:10 PM IST -> SHOULD catch block1_scan_post_call
  const block1 = DateTime.fromISO('2026-12-02T17:10:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(block1, 25)?.id, 'block1_scan_post_call');

  // Weekday 07:05 PM IST -> SHOULD catch block2_comments_and_email
  const block2 = DateTime.fromISO('2026-12-02T19:05:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(block2, 25)?.id, 'block2_comments_and_email');

  // Outside any window
  const randomTime = DateTime.fromISO('2026-12-02T13:15:00', { zone: IST_ZONE });
  assert.equal(findDueReminderSlot(randomTime, 25), null);
});

test('formatSlotReminder includes Day 18 study copy & Sunday 5-question weekly review automatically', () => {
  // Sunday Dec 6, 2026 at 11:00 PM IST -> Sunday review questions must appear
  const sundayEod = DateTime.fromISO('2026-12-06T23:00:00', { zone: IST_ZONE });
  const msgEod = formatSlotReminder('eod_lockin', sundayEod, { totalLeads: 28, hvacWithPhone: 26, emailsSent: 0 });
  assert.match(msgEod, /SUNDAY WEEKLY REVIEW/);
  assert.match(msgEod, /CRM Dispatches: 0/);

  // 7:00 PM IST checks zero-dispatch alarm when emailsSent is 0
  const wedBlock2 = DateTime.fromISO('2026-12-02T19:00:00', { zone: IST_ZONE });
  const msgBlock2 = formatSlotReminder('block2_comments_and_email', wedBlock2, { totalLeads: 28, emailsSent: 0 });
  assert.match(msgBlock2, /0 emails sent/);
});

test('Telegram Co-Founder commands return live Supabase stats, Day specs, and Study numbers', () => {
  const sampleStats = {
    totalLeads: 28,
    hvacLeads: 26,
    hvacWithPhone: 26,
    emailsSent: 0,
    repliedLeads: 0,
    bookedLeads: 0,
    hvacCallTargets: [{ clinicName: 'Vance AC & Heating', city: 'Fulshear, TX', phone: '(713) 702-4721' }],
  };
  const nowDay11 = DateTime.fromISO('2026-12-12T17:00:00', { zone: IST_ZONE });

  const fbReply = generateCoFounderReply('/fb', sampleStats, nowDay11);
  assert.match(fbReply, /DAY 11 OF 30/);
  assert.match(fbReply, /\$117,000/);

  const studyReply = generateCoFounderReply('/study', sampleStats, nowDay11);
  assert.match(studyReply, /Vance AC & Heating/);
  assert.match(studyReply, /\(713\) 702-4721/);

  const statusReply = generateCoFounderReply('/status', sampleStats, nowDay11);
  assert.match(statusReply, /0 dispatches = \$0 MRR/);
});
