import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import vm from 'node:vm';

import {
  generatePersonalizedStages,
  getProspectStages,
  getNextPendingStep,
  preserveEmailStages,
  isSendableEmail,
  isPlaceholderOwnerName,
  normalizeBusinessName,
  validateStageCopy,
} from '../src/services/stageSequenceService.js';
import { AUDITED_PROSPECTS, buildAuditedProspectStages } from '../scripts/fix_audited_prospects.mjs';
import { formatSalutation } from '../src/templates/outreachTemplates.js';

import {
  balanceProspects5050,
  calculateNextDueAt,
  computeInboxSendStats,
  getDueProspects,
  getLivePipelineSnapshot,
  getProspectDedupeIndex,
  getProspects,
  renderStepContent,
  selectBalancedFromForStep,
  sendOutreachStep,
  updateProspectContact,
  updateProspectStage,
  approveAllUnsentStages,
  regenerateStagesForProspect,
} from '../src/services/outreachService.js';
import { isWithinSendingWindow, runOutreachQueueWorker } from '../src/cron/outreachCron.js';

import { createOutreachRouter } from '../src/routes/outreachRoutes.js';

function createInMemoryStore(initialRows = []) {
  const rows = new Map(initialRows.map((r) => [String(r.id), structuredClone(r)]));
  return {
    rows,
    async getProspects({ status } = {}) {
      const all = [...rows.values()];
      return status ? all.filter((r) => r.status === status) : all;
    },
    async getProspectById(idOrEmail) {
      const key = String(idOrEmail || '').trim().toLowerCase();
      if (rows.has(String(idOrEmail))) return structuredClone(rows.get(String(idOrEmail)));
      for (const r of rows.values()) {
        if (String(r.email || '').toLowerCase() === key) return structuredClone(r);
      }
      return null;
    },
    async addProspect(input) {
      const id = `00000000-0000-0000-0000-0000000000${rows.size + 1}`;
      const record = {
        id,
        doctor_name: input.doctorName || null,
        clinic_name: input.clinicName || null,
        email: String(input.email).toLowerCase(),
        city: input.city || null,
        treatment: input.treatment || 'Emergency Service',
        niche: input.niche || 'plumbing',
        phone: input.phone || null,
        website_url: input.website_url || null,
        specific_observation: input.specific_observation || null,
        status: 'pending',
        current_step: 0,
        qual_score: input.qual_score ?? null,
        qual_grade: input.qual_grade || null,
        qual_breakdown: input.qual_breakdown || {},
      };
      rows.set(id, record);
      return { success: true, prospect: structuredClone(record) };
    },
    async updateProspect(id, updates) {
      const cur = rows.get(String(id));
      if (!cur) return null;
      const merged = { ...cur, ...updates };
      rows.set(String(id), merged);
      return structuredClone(merged);
    },
  };
}

test('generatePersonalizedStages creates unique tailored copy per prospect across Stages 1-4', () => {
  const cornwell = {
    id: 'p1',
    clinic_name: 'Cornwell Plumbing',
    doctor_name: 'Dan Cornwell',
    email: 'csr@cornwellplumbing.com',
    city: 'Zionsville, IN',
    niche: 'plumbing',
    qual_score: 90,
    qual_grade: 'A',
    qual_breakdown: {
      breakdown: {
        painSignals: { subScores: { closedHours: 15, staticForm: 10 } },
        paidAndSeasonal: { subScores: { adSpend: 15 } },
      },
    },
  };
  const hunter = {
    id: 'p2',
    clinic_name: 'Hunter Plumbing, LLC',
    doctor_name: 'Brian Hunter',
    email: 'service@hunterplumbingllc.com',
    city: 'Noblesville, IN',
    niche: 'plumbing',
    qual_score: 90,
    qual_grade: 'A',
    qual_breakdown: {
      breakdown: {
        painSignals: { subScores: { closedHours: 0, staticForm: 10 } },
        paidAndSeasonal: { subScores: { adSpend: 15 } },
      },
    },
  };

  const s1 = generatePersonalizedStages(cornwell);
  const s2 = generatePersonalizedStages(hunter);

  assert.equal(s1['1'].status, 'draft');
  assert.equal(s1['4'].status, 'draft');
  assert.notEqual(s1['1'].subject, s2['1'].subject);
  assert.notEqual(s1['1'].body, s2['1'].body);
  assert.match(s1['1'].body, /Hey Dan,/);
  assert.match(s2['1'].body, /Hey Brian,/);
  assert.match(s1['2'].body, /Zionsville, IN/);
  assert.match(s2['2'].body, /Noblesville, IN/);
});

test('all 4 stages are independently customizable and render exact edited Subject & Body', async () => {
  const store = createInMemoryStore([
    {
      id: 'p-1',
      clinic_name: 'KPE plumbing',
      doctor_name: '',
      email: 'dispatch@kpeplumbing.com',
      city: 'Carmel, IN',
      niche: 'plumbing',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
  ]);
  const deps = { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect };

  for (const step of [1, 2, 3, 4]) {
    const res = await updateProspectStage(
      'p-1',
      step,
      {
        subject: `Custom Subj Stage ${step} - KPE`,
        body: `Hey Alex,\n\nCustom message for KPE on Stage ${step}.\n\nBest,\nArchit`,
        context: `Angle ${step}: weekend leak`,
        action: 'save',
      },
      deps
    );
    assert.equal(res.success, true);
    assert.equal(res.stage.status, 'draft');
  }

  const latest = await store.getProspectById('p-1');
  for (const step of [1, 2, 3, 4]) {
    const rendered = renderStepContent(step, latest);
    assert.equal(rendered.subject, `Custom Subj Stage ${step} - KPE`);
    assert.match(rendered.text, new RegExp(`Custom message for KPE on Stage ${step}`));
  }

  // Editing an already-approved stage drops it back to draft so unreviewed copy never leaks
  await updateProspectStage('p-1', 2, { action: 'approve' }, deps);
  const editedAfterApprove = await updateProspectStage(
    'p-1',
    2,
    { subject: 'Changed Subj 2', body: 'Hey Alex,\n\nUpdated text 2.\n\nBest,\nArchit', action: 'save' },
    deps
  );
  assert.equal(editedAfterApprove.stage.status, 'draft');
});

test('strict approval gate blocks unapproved sends, allows approved Stage 1, and leaves Stage 2 paused until approved', async () => {
  const sentEmails = [];
  const telegramMsgs = [];
  const store = createInMemoryStore([
    {
      id: 'p-lock',
      clinic_name: "JW's Plumbing Services",
      doctor_name: 'Josh W',
      email: 'admin@jwsplumbing.net',
      city: 'Indianapolis, IN',
      niche: 'plumbing',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
  ]);
  const deps = { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect };
  const fakeSendEmail = async (payload) => {
    sentEmails.push(payload);
    return { success: true, messageId: payload.messageId, from: 'Archit <archit@suregreet.com>', provider: 'mock' };
  };
  const fakeSendTelegram = async (msg) => {
    telegramMsgs.push(msg);
    return { ok: true };
  };

  // Unapproved Stage 1 must fail safely
  const blocked1 = await sendOutreachStep({
    prospectId: 'p-lock',
    stepNumber: 1,
    prospectOverride: await store.getProspectById('p-lock'),
    sendEmailFn: fakeSendEmail,
    updateProspectFn: store.updateProspect,
    sendTelegramFn: fakeSendTelegram,
  });
  assert.equal(blocked1.success, false);
  assert.equal(blocked1.awaitingApproval, true);
  assert.equal(sentEmails.length, 0);
  assert.equal(telegramMsgs.length, 0);

  // Approve Stage 1 -> automatically arms Stages 2-4, unless manually unverified (manualDraftHold still blocks)
  await updateProspectStage('p-lock', 1, { subject: 'Custom S1 Subj', body: 'Hey Josh,\n\nStage 1 custom body.\n\nBest,\nArchit', action: 'approve' }, deps);
  const beforeSendMs = Date.now();
  const ok1 = await sendOutreachStep({
    prospectId: 'p-lock',
    stepNumber: 1,
    prospectOverride: await store.getProspectById('p-lock'),
    sendEmailFn: fakeSendEmail,
    updateProspectFn: store.updateProspect,
    sendTelegramFn: fakeSendTelegram,
  });
  assert.equal(ok1.success, true);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].subject, 'Custom S1 Subj');
  assert.equal(ok1.stages['1'].status, 'sent');
  assert.equal(ok1.stages['2'].status, 'approved');
  assert.equal(ok1.stages['3'].status, 'approved');
  assert.equal(ok1.stages['4'].status, 'approved');
  assert.ok(ok1.stages['1'].sentAt);
  assert.ok(ok1.stages['1'].messageId);
  assert.ok('sentFrom' in ok1.stages['1']);
  assert.ok(ok1.nextDueAt);
  const dueMs = new Date(ok1.nextDueAt).getTime();
  assert.ok(dueMs > beforeSendMs + 24 * 60 * 60 * 1000, 'default Stage 2 delay should schedule >= 2 business days ahead');
  const dueDay = new Date(ok1.nextDueAt).getUTCDay();
  assert.ok(dueDay !== 0 && dueDay !== 6, 'next_due_at must not land on Saturday or Sunday');
  assert.equal(telegramMsgs.length, 1);
  assert.match(telegramMsgs[0], /admin@jwsplumbing\.net/);
  assert.match(telegramMsgs[0], /Custom S1 Subj/);

  // Explicit user Unverify hold on Stage 2 puts Stage 2 back in draft with manualDraftHold and blocks Step 2 send
  const holdRes = await updateProspectStage('p-lock', 2, { action: 'unapprove' }, deps);
  assert.equal(holdRes.stages['2'].status, 'draft');
  assert.equal(holdRes.stages['2'].manualDraftHold, true);

  const blocked2 = await sendOutreachStep({
    prospectId: 'p-lock',
    stepNumber: 2,
    prospectOverride: await store.getProspectById('p-lock'),
    sendEmailFn: fakeSendEmail,
    updateProspectFn: store.updateProspect,
    sendTelegramFn: fakeSendTelegram,
  });
  assert.equal(blocked2.success, false);
  assert.equal(blocked2.awaitingApproval, true);
  assert.equal(sentEmails.length, 1);
  assert.equal(telegramMsgs.length, 1);
});

test('custom delayDays (0 for same-day tests & N business days) drives and recalculates next_due_at', async () => {
  const base = new Date('2026-12-04T15:00:00.000Z'); // Friday
  const quickDue = new Date(calculateNextDueAt(1, base, 0));
  const diffSec = (quickDue.getTime() - base.getTime()) / 1000;
  assert.ok(diffSec >= 55 && diffSec <= 65, `delayDays=0 should schedule ~60s ahead, got ${diffSec}s`);

  const bizDue = new Date(calculateNextDueAt(1, base, 2));
  assert.ok(bizDue.getTime() > base.getTime() + 3 * 24 * 60 * 60 * 1000, 'Friday + 2 business days skips Sat/Sun');
  assert.ok(bizDue.getUTCDay() !== 0 && bizDue.getUTCDay() !== 6);

  const store = createInMemoryStore([
    {
      id: 'p-delay',
      clinic_name: 'Delay Test Co',
      doctor_name: 'Archit',
      email: 'test-delay@suregreet.com',
      city: 'Austin, TX',
      niche: 'hvac',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
  ]);
  const deps = { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect };
  const fakeSendEmail = async (payload) => ({ success: true, messageId: payload.messageId, provider: 'mock' });
  const fakeSendTelegram = async () => ({ ok: true });

  await updateProspectStage('p-delay', 1, { subject: 'S1', body: 'Hey Archit,\n\nTest 1', action: 'approve' }, deps);
  await updateProspectStage('p-delay', 2, { subject: 'S2', body: 'Hey Archit,\n\nTest 2', delayDays: 0, action: 'approve' }, deps);

  const sentBefore = Date.now();
  const s1Res = await sendOutreachStep({
    prospectId: 'p-delay',
    stepNumber: 1,
    prospectOverride: await store.getProspectById('p-delay'),
    sendEmailFn: fakeSendEmail,
    updateProspectFn: store.updateProspect,
    sendTelegramFn: fakeSendTelegram,
  });
  assert.equal(s1Res.success, true);
  assert.ok(s1Res.nextDueAt);
  const delta0Sec = (new Date(s1Res.nextDueAt).getTime() - sentBefore) / 1000;
  assert.ok(delta0Sec >= 45 && delta0Sec <= 75, `Stage 2 delayDays=0 should put nextDueAt ~1 min out, got ${delta0Sec}s`);

  // Updating Stage 2 delayDays to 3 while active & waiting on step 2 must recalculate next_due_at
  const updRes = await updateProspectStage('p-delay', 2, { subject: 'S2', body: 'Hey Archit,\n\nTest 2 updated', delayDays: 3, action: 'approve' }, deps);
  assert.equal(updRes.stages['2'].delayDays, 3);
  const updatedRow = await store.getProspectById('p-delay');
  assert.ok(new Date(updatedRow.next_due_at).getTime() > sentBefore + 2 * 24 * 60 * 60 * 1000);
});

test('corner contact editor updates Owner Name & Email, preserves sent stages, and catches duplicate email conflicts', async () => {
  const store = createInMemoryStore([
    {
      id: 'c-1',
      clinic_name: 'KPE plumbing',
      doctor_name: '',
      email: 'noemail-kpe@no-website.invalid',
      city: 'Carmel, IN',
      niche: 'plumbing',
      status: 'pending',
      current_step: 1,
      qual_breakdown: {},
    },
    {
      id: 'c-2',
      clinic_name: 'Other Co',
      doctor_name: 'Sam',
      email: 'taken@otherco.com',
      city: 'Carmel, IN',
      niche: 'plumbing',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
  ]);

  // Seed stages first (Stage 1 sent in legacy row, Stages 2-4 draft)
  const initialStages = getProspectStages(await store.getProspectById('c-1'));
  await store.updateProspect('c-1', { qual_breakdown: { email_stages: initialStages } });

  const deps = { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect };

  // Placeholder email & owner checks catch synthetic scraper artifacts while keeping real human names
  assert.equal(isSendableEmail('noemail-kpe@no-website.invalid'), false);
  assert.equal(isSendableEmail('johndoe@email.com'), false);
  assert.equal(isSendableEmail('owner@kpeplumbing.com'), true);
  assert.equal(isPlaceholderOwnerName('Johndoe (Owner Contact)', 'Douglas Mechanical, Inc.'), true);
  assert.equal(isPlaceholderOwnerName('Ezblastac (Owner Contact)', 'EZ Blast A/C & Heat, LLC'), true);
  assert.equal(isPlaceholderOwnerName('Chrysti (Owner Contact)', "Wright's Air Conditioning"), false);
  assert.equal(formatSalutation('Chrysti (Owner Contact)', "Wright's Air Conditioning", 'hvac'), 'Chrysti');
  assert.equal(formatSalutation('Johndoe (Owner Contact)', 'Douglas Mechanical, Inc.', 'hvac'), 'team at Douglas Mechanical');

  // Duplicate email conflict returns 409
  const conflict = await updateProspectContact('c-1', { email: 'taken@otherco.com' }, deps);
  assert.equal(conflict.success, false);
  assert.equal(conflict.statusCode, 409);

  // Valid corner edit updates email and owner name while keeping Stage 1 locked and leaving unsent stage bodies untouched
  const prevStage2Body = initialStages['2'].body;
  const updated = await updateProspectContact(
    'c-1',
    { clinicName: 'KPE Plumbing & Drain', doctorName: 'Kevin Perry', email: 'kevin@kpeplumbing.com' },
    deps
  );
  assert.equal(updated.success, true);
  assert.equal(updated.prospect.email, 'kevin@kpeplumbing.com');
  assert.equal(updated.prospect.doctor_name, 'Kevin Perry');
  assert.equal(updated.stages['1'].status, 'sent');
  assert.equal(updated.stages['2'].body, prevStage2Body);

  // Sent stage cannot be mutated directly
  const lockedEdit = await updateProspectStage('c-1', 1, { subject: 'Hack', body: 'Hack' }, deps);
  assert.equal(lockedEdit.success, false);
  assert.equal(lockedEdit.statusCode, 409);
});

test('preserveEmailStages keeps customized 4 stages intact when qualification breakdown refreshes', () => {
  const stages = generatePersonalizedStages({
    clinic_name: 'Cornwell Plumbing',
    doctor_name: 'Dan',
    email: 'dan@cornwellplumbing.com',
  });
  stages['1'].subject = 'Kept Custom Subject';
  stages['2'].status = 'approved';

  const merged = preserveEmailStages({ email_stages: stages, score: 80 }, { score: 90, grade: 'A', breakdown: {} });
  assert.equal(merged.score, 90);
  assert.equal(merged.email_stages['1'].subject, 'Kept Custom Subject');
  assert.equal(merged.email_stages['2'].status, 'approved');
  assert.equal(getNextPendingStep({ '1': { status: 'sent' }, '2': { status: 'skipped' }, '3': { status: 'approved' }, '4': { status: 'draft' } }, 1), 3);
});

test('HTTP router serves clean Harvey-free dashboard HTML with valid client JS and gates /send-step', async () => {
  const sent = [];
  const store = createInMemoryStore([
    {
      id: '11111111-1111-1111-1111-111111111111',
      clinic_name: 'Cornwell Plumbing',
      doctor_name: 'Dan Cornwell',
      email: 'csr@cornwellplumbing.com',
      city: 'Zionsville, IN',
      phone: '+1 317-747-2166',
      niche: 'plumbing',
      status: 'pending',
      current_step: 0,
      qual_score: 90,
      qual_grade: 'A',
      review_count: 186,
      google_rating: 5.0,
      qual_breakdown: {},
    },
  ]);

  const router = createOutreachRouter({
    getProspects: store.getProspects,
    getProspectById: store.getProspectById,
    updateProspect: store.updateProspect,
    updateProspectContact: (id, payload) =>
      updateProspectContact(id, payload, { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect }),
    updateProspectStage: (id, step, payload) =>
      updateProspectStage(id, step, payload, { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect }),
    approveAllUnsentStages: (id, steps) =>
      approveAllUnsentStages(id, steps, { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect }),
    regenerateStagesForProspect: (id, opts) =>
      regenerateStagesForProspect(id, opts, { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect }),
    balanceProspects5050: () =>
      balanceProspects5050({
        getProspectsFn: store.getProspects,
        updateProspectFn: store.updateProspect,
        configuredInboxes: ['"Archit — SureGreet" <archit@suregreet.com>', '"Archit — SureGreet" <value@suregreet.com>'],
      }),
      sendOutreachStep: (opts) =>
        sendOutreachStep({
          ...opts,
          prospectOverride: store.rows.get(String(opts.prospectId)),
          sendEmailFn: async (p) => {
            sent.push(p);
            return { success: true, messageId: p.messageId, from: '"Archit — SureGreet" <archit@suregreet.com>', provider: 'test' };
          },
          updateProspectFn: store.updateProspect,
          sendTelegramFn: async () => ({ ok: true }),
        }),
      getMailerStatus: () => ({
        provider: 'Hostinger Mail API (Port 443)',
        port443Ready: true,
        currentSender: '"Archit — SureGreet" <archit@suregreet.com>',
        activeInboxes: ['"Archit — SureGreet" <archit@suregreet.com>', '"Archit — SureGreet" <value@suregreet.com>'],
      }),
    });

  const app = express();
  app.use(express.json());
  app.use('/outreach', router);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    // 1. Clean Dashboard HTML verification + inline script syntax check
    const htmlRes = await fetch(`${base}/outreach/prospects`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Cornwell Plumbing/);
    assert.match(html, /Recipient Corner \(Editable Anytime\)/);
    assert.match(html, /Customize &amp; Approve/);
    assert.equal(/Run Harvey|Harvey Bespoke|Harvey Compliant|Email Script Studio/i.test(html), false);

    // Compile every <script> block without external src to guarantee zero client JS SyntaxError
    const scriptMatches = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)].filter((m) => !/\bsrc=/i.test(m[0]));
    assert.ok(scriptMatches.length >= 2);
    for (const m of scriptMatches) {
      new vm.Script(m[1]);
    }

    // 2. Unapproved Stage 1 blocked via HTTP 409
    const blockedSend = await fetch(`${base}/outreach/send-step`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prospectId: '11111111-1111-1111-1111-111111111111', stepNumber: 1 }),
    });
    assert.equal(blockedSend.status, 409);

    // 3. Edit Stage 1 + Approve -> Send succeeds 200
    const saveApprove = await fetch(`${base}/outreach/prospect/11111111-1111-1111-1111-111111111111/stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stepNumber: 1,
        subject: 'Cornwell approved subject',
        body: 'Hey Dan,\n\nApproved Stage 1 custom message.\n\nBest,\nArchit',
        context: 'Closed weekends test',
        action: 'approve',
      }),
    });
    assert.equal(saveApprove.status, 200);

    const okSend = await fetch(`${base}/outreach/send-step`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prospectId: '11111111-1111-1111-1111-111111111111', stepNumber: 1 }),
    });
    assert.equal(okSend.status, 200);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, 'Cornwell approved subject');

    // 4. Separate Email Automation Panel renders 4-Step verification matrix + timing labels + sender selector + valid client JS
    const autoRes = await fetch(`${base}/outreach/automation`);
    assert.equal(autoRes.status, 200);
    const autoHtml = await autoRes.text();
    assert.match(autoHtml, /Email Automation — 4-Step Verification Matrix/);
    assert.match(autoHtml, /step-cell-11111111-1111-1111-1111-111111111111-1/);
    assert.match(autoHtml, /step-cell-11111111-1111-1111-1111-111111111111-4/);
    assert.match(autoHtml, /Verify All 4 ✓/);
    assert.match(autoHtml, /wsStageDelayInput/);
    assert.match(autoHtml, /wsStageSenderSelect/);
    assert.match(autoHtml, /quickSetStepSender/);
    assert.match(autoHtml, /Auto \(50\/50/);
    assert.match(autoHtml, /Will send via:/);
    assert.match(autoHtml, /Balance 50\/50/);
    assert.match(autoHtml, /From: value@/);
    assert.match(autoHtml, /Sent /);
    assert.match(autoHtml, /From: archit@suregreet\.com/);
    assert.match(autoHtml, /Inbox Split:/);
    assert.match(autoHtml, /\/suregreet-bimi-logo\.svg/);
    assert.match(autoHtml, /Next:/);
    assert.match(autoHtml, /href="\/outreach\/automation"/);
    const autoScripts = [...autoHtml.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)].filter((m) => !/\bsrc=/i.test(m[0]));
    assert.ok(autoScripts.length >= 2);
    for (const m of autoScripts) {
      new vm.Script(m[1]);
    }

    // 4b. Selecting value@suregreet.com on Stage 2 + approving + sending routes Stage 2 via value@suregreet.com
    const setSender2 = await fetch(`${base}/outreach/prospect/11111111-1111-1111-1111-111111111111/stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stepNumber: 2,
        senderEmail: 'value@suregreet.com',
        action: 'approve',
      }),
    });
    assert.equal(setSender2.status, 200);
    const setSender2Json = await setSender2.json();
    assert.equal(setSender2Json.stages['2'].senderEmail, 'value@suregreet.com');

    const badSender = await fetch(`${base}/outreach/prospect/11111111-1111-1111-1111-111111111111/stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stepNumber: 2,
        senderEmail: 'not-an-email',
        action: 'save',
      }),
    });
    assert.equal(badSender.status, 400);

    const okSend2 = await fetch(`${base}/outreach/send-step`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prospectId: '11111111-1111-1111-1111-111111111111',
        stepNumber: 2,
        senderEmail: 'value@suregreet.com',
      }),
    });
    assert.equal(okSend2.status, 200);
    assert.equal(sent.length, 2);
    assert.match(sent[1].from || '', /value@suregreet\.com/);

    // 4c. /outreach/balance-50-50 endpoint returns valid allocation summary
    const balRes = await fetch(`${base}/outreach/balance-50-50`, { method: 'POST' });
    assert.equal(balRes.status, 200);
    const balJson = await balRes.json();
    assert.equal(balJson.success, true);

    // 5. Legacy /outreach/preview redirects cleanly to /outreach/prospects
    const prevRes = await fetch(`${base}/outreach/preview?key=abc`, { redirect: 'manual' });
    assert.equal(prevRes.status, 302);
    assert.equal(prevRes.headers.get('location'), '/outreach/prospects?key=abc');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('inbox load balancing picks least-used mailbox for Step 1 and pins Steps 2-4 to Step 1 sender', () => {
  const inboxes = ['"Archit — SureGreet" <archit@suregreet.com>', '"Archit — SureGreet" <value@suregreet.com>'];
  const nowIso = new Date().toISOString();
  const prospects = [
    {
      id: 'p-1',
      qual_breakdown: {
        email_stages: {
          1: { status: 'sent', sentFrom: '"Archit — SureGreet" <archit@suregreet.com>', sentAt: nowIso },
        },
      },
    },
    {
      id: 'p-2',
      qual_breakdown: {
        email_stages: {
          1: { status: 'sent', sentFrom: '"Archit — SureGreet" <value@suregreet.com>', sentAt: nowIso },
        },
      },
    },
  ];

  // Add one extra archit@ send -> value@ must be selected next for Step 1!
  prospects.push({
    id: 'p-3',
    qual_breakdown: {
      email_stages: {
        1: { status: 'sent', sentFrom: '"Archit — SureGreet" <archit@suregreet.com>', sentAt: nowIso },
      },
    },
  });

  const stats = computeInboxSendStats(prospects, inboxes);
  assert.equal(stats[0].email, 'archit@suregreet.com');
  assert.equal(stats[0].totalSent, 2);
  assert.equal(stats[1].email, 'value@suregreet.com');
  assert.equal(stats[1].totalSent, 1);

  const nextStep1From = selectBalancedFromForStep({
    step: 1,
    stages: {},
    prospects,
    configuredInboxes: inboxes,
  });
  assert.equal(nextStep1From, '"Archit — SureGreet" <value@suregreet.com>');

  // Follow-up Step 2 for p-1 must pin to archit@suregreet.com (even though value@ has fewer sends!)
  const pinnedStep2From = selectBalancedFromForStep({
    step: 2,
    stages: prospects[0].qual_breakdown.email_stages,
    prospects,
    configuredInboxes: inboxes,
  });
  assert.equal(pinnedStep2From, '"Archit — SureGreet" <archit@suregreet.com>');

  // Explicit per-stage senderEmail override always wins when selected
  const manualOverrideFrom = selectBalancedFromForStep({
    step: 2,
    stages: {
      ...prospects[0].qual_breakdown.email_stages,
      2: { status: 'approved', senderEmail: 'value@suregreet.com' },
    },
    prospects,
    configuredInboxes: inboxes,
  });
  assert.equal(manualOverrideFrom, '"Archit — SureGreet" <value@suregreet.com>');
});

test('balanceProspects5050, getDueProspects, and automated queue dispatch split 50/50 across both inboxes', async () => {
  const inboxes = ['"Archit — SureGreet" <archit@suregreet.com>', '"Archit — SureGreet" <value@suregreet.com>'];
  const store = createInMemoryStore([
    {
      id: 'q-1',
      clinic_name: 'Alpha HVAC',
      doctor_name: 'Alex',
      email: 'alex@alphahvac.com',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
    {
      id: 'q-2',
      clinic_name: 'Bravo HVAC',
      doctor_name: 'Bob',
      email: 'bob@bravohvac.com',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
    {
      id: 'q-3',
      clinic_name: 'Charlie HVAC',
      doctor_name: 'Carl',
      email: 'carl@charliehvac.com',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
    {
      id: 'q-4',
      clinic_name: 'Delta HVAC',
      doctor_name: 'Dan',
      email: 'dan@deltahvac.com',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
    {
      id: 'q-unapproved',
      clinic_name: 'Unapproved Lead',
      doctor_name: 'Eve',
      email: 'eve@unapproved.com',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
    {
      id: 'q-placeholder',
      clinic_name: 'Bad Email Lead',
      doctor_name: 'Johndoe',
      email: 'johndoe@email.com',
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    },
  ]);

  // Verify Step 1 only for q-1..q-4 and q-placeholder (leaving q-unapproved as draft)
  const deps = { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect };
  for (const id of ['q-1', 'q-2', 'q-3', 'q-4', 'q-placeholder']) {
    await updateProspectStage(id, 1, { action: 'approve' }, deps);
  }

  // getDueProspects must return ONLY verified real-email pending rows (q-1..q-4), never draft or johndoe@
  const dueList = await getDueProspects(10, {
    supabaseFetchFn: async (query) => {
      if (query.includes('status=eq.active')) return { ok: true, data: [] };
      return { ok: true, data: [...store.rows.values()].filter((r) => r.status === 'pending') };
    },
  });
  assert.deepEqual(
    dueList.map((r) => r.id).sort(),
    ['q-1', 'q-2', 'q-3', 'q-4']
  );

  // balanceProspects5050 assigns exact 50/50 split across ready leads
  const bal = await balanceProspects5050({
    getProspectsFn: store.getProspects,
    updateProspectFn: store.updateProspect,
    configuredInboxes: inboxes,
  });
  assert.equal(bal.success, true);
  assert.equal(bal.totalEligible, 4);
  const architAssigned = bal.allocations.filter((a) => a.senderEmail === 'archit@suregreet.com').length;
  const valueAssigned = bal.allocations.filter((a) => a.senderEmail === 'value@suregreet.com').length;
  assert.equal(architAssigned, 2);
  assert.equal(valueAssigned, 2);

  // Run automated queue worker sequentially -> must dispatch 2 from archit@ and 2 from value@!
  const prevMinWait = process.env.DISPATCHER_MIN_WAIT_SEC;
  const prevMaxWait = process.env.DISPATCHER_MAX_WAIT_SEC;
  process.env.DISPATCHER_MIN_WAIT_SEC = '0';
  process.env.DISPATCHER_MAX_WAIT_SEC = '0';
  const dispatchedPayloads = [];
  try {
    const cronSummary = await runOutreachQueueWorker({
      force: true,
      _deps: {
        getDueProspectsFn: async () => dueList.map((d) => store.rows.get(d.id)),
        sendOutreachStepFn: ({ prospectId, stepNumber }) =>
          sendOutreachStep({
            prospectId,
            stepNumber,
            prospectOverride: store.rows.get(String(prospectId)),
            getProspectsFn: store.getProspects,
            configuredInboxes: inboxes,
            sendEmailFn: async (p) => {
              dispatchedPayloads.push(p);
              return { success: true, messageId: p.messageId, from: p.from, provider: 'test' };
            },
            updateProspectFn: store.updateProspect,
            sendTelegramFn: async () => ({ ok: true }),
          }),
      },
    });
    assert.equal(cronSummary.processedCount, 4);
    assert.equal(dispatchedPayloads.length, 4);
    const architSent = dispatchedPayloads.filter((p) => String(p.from).includes('archit@suregreet.com')).length;
    const valueSent = dispatchedPayloads.filter((p) => String(p.from).includes('value@suregreet.com')).length;
    assert.equal(architSent, 2);
    assert.equal(valueSent, 2);
  } finally {
    if (prevMinWait === undefined) delete process.env.DISPATCHER_MIN_WAIT_SEC;
    else process.env.DISPATCHER_MIN_WAIT_SEC = prevMinWait;
    if (prevMaxWait === undefined) delete process.env.DISPATCHER_MAX_WAIT_SEC;
    else process.env.DISPATCHER_MAX_WAIT_SEC = prevMaxWait;
  }
});

test('trade-to-hook isolation blocks AC/HVAC copy in roofing/plumbing and validates all 17 audited prospects', async () => {
  // 1. Roofing prospect with legacy corrupted "Emergency AC Repair" observation must NEVER emit AC/HVAC terms
  const roofingProspect = {
    id: 'roof-1',
    clinic_name: 'ohioroofingsolutions.com',
    doctor_name: 'Columbus Heating (Owner)',
    email: 'ohioroofingsolutions@gmail.com',
    city: 'Groveport, OH',
    niche: 'roofing',
    specific_observation: 'Noticed your team handles high-ticket Emergency AC Repair, while after-hours calls risk hitting voicemail.',
  };
  assert.equal(normalizeBusinessName(roofingProspect.clinic_name), 'Ohio Roofing Solutions');
  assert.equal(isPlaceholderOwnerName('Columbus Heating (Owner)', 'TemperaturePro Columbus', 'Columbus, OH'), true);
  assert.equal(isPlaceholderOwnerName('Katy Residents (Owner)', 'AMS A/C & Heating', 'Katy, TX'), true);

  const roofStages = generatePersonalizedStages(roofingProspect);
  for (const step of [1, 2, 3, 4]) {
    const st = roofStages[String(step)];
    const combined = `${st.subject} ${st.body}`;
    assert.equal(/\b(ac repair|air conditioning|hvac|furnace|water heater|patient)\b/i.test(combined), false);
    const v = validateStageCopy({
      subject: st.subject,
      body: st.body,
      stageNumber: step,
      stage1Subject: roofStages['1'].subject,
      niche: 'roofing',
    });
    assert.equal(v.valid, true, `Roofing Stage ${step} failed validation: ${v.errors.join('; ')}`);
  }
  assert.match(roofStages['1'].body, /^Hey team at Ohio Roofing Solutions,/);

  // 2. Plumbing prospect stays 100% plumbing-specific and passes validateStageCopy
  const plumbingStages = generatePersonalizedStages({
    id: 'plumb-1',
    clinic_name: 'Allred Brothers Plumbing Specialties',
    doctor_name: 'John Allred',
    email: 'john@allred.com',
    city: 'McKinney, TX',
    niche: 'plumbing',
  });
  for (const step of [1, 2, 3, 4]) {
    const st = plumbingStages[String(step)];
    assert.equal(/\b(ac repair|hvac|furnace|roofing|shingles)\b/i.test(`${st.subject} ${st.body}`), false);
    const v = validateStageCopy({
      subject: st.subject,
      body: st.body,
      stageNumber: step,
      stage1Subject: plumbingStages['1'].subject,
      niche: 'plumbing',
    });
    assert.equal(v.valid, true, `Plumbing Stage ${step} failed validation: ${v.errors.join('; ')}`);
  }

  // 3. validateStageCopy blocks banned AI clichés, punctuation violations, and cross-trade leaks
  const badCopy = validateStageCopy({
    subject: 'after-hours calls',
    body: 'Hey Adam,\n\nI hope this email finds you well! Reaching out—do you want seamless Emergency AC Repair? Worth a look?\n\nBest,\nArchit',
    stageNumber: 1,
    niche: 'roofing',
  });
  assert.equal(badCopy.valid, false);
  assert.ok(badCopy.errors.length >= 4);

  const store = createInMemoryStore([roofingProspect]);
  const saveBlocked = await updateProspectStage(
    'roof-1',
    1,
    { subject: 'Groveport roof calls', body: 'Hey team,\n\nQuick question about Emergency AC Repair in Columbus!\n\nBest,\nArchit', action: 'save' },
    { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect }
  );
  assert.equal(saveBlocked.success, false);
  assert.equal(saveBlocked.statusCode, 400);

  // 4. All 17 audited prospects × 4 stages (68 stages) strictly pass validateStageCopy() and stay in draft status
  assert.equal(AUDITED_PROSPECTS.length, 17);
  for (const entry of AUDITED_PROSPECTS) {
    const built = buildAuditedProspectStages(entry);
    for (const step of [1, 2, 3, 4]) {
      const st = built[String(step)];
      assert.equal(st.status, 'draft');
      const v = validateStageCopy({
        subject: st.subject,
        body: st.body,
        stageNumber: step,
        stage1Subject: built['1'].subject,
        niche: entry.niche,
      });
      assert.equal(v.valid, true, `#${entry.key} ${entry.clinicName} S${step} failed: ${v.errors.join('; ')}`);
      assert.ok(v.wordCount <= 75, `#${entry.key} S${step} exceeded 75 words: ${v.wordCount}`);
      if (step >= 2) {
        assert.ok(v.wordCount <= 65, `#${entry.key} S${step} follow-up exceeded 65 words: ${v.wordCount}`);
      }
      assert.equal(v.emDashes, 0);
      assert.equal(v.exclamations, 0);
      assert.ok(v.questionMarks <= 1);
    }
  }
});

test('runOutreachQueueWorker dynamically alternates Auto Step-1 leads 50/50 across both inboxes without pre-pinning', async () => {
  const inboxes = ['"Archit — SureGreet" <archit@suregreet.com>', '"Archit — SureGreet" <value@suregreet.com>'];
  const store = createInMemoryStore(
    [1, 2, 3, 4].map((i) => ({
      id: `auto-${i}`,
      clinic_name: `Auto HVAC ${i}`,
      doctor_name: `Owner ${i}`,
      email: `owner${i}@autohvac${i}.com`,
      status: 'pending',
      current_step: 0,
      qual_breakdown: {},
    }))
  );
  for (let i = 1; i <= 4; i++) {
    await updateProspectStage(`auto-${i}`, 1, { action: 'approve' }, { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect });
  }
  const prevMinWait = process.env.DISPATCHER_MIN_WAIT_SEC;
  const prevMaxWait = process.env.DISPATCHER_MAX_WAIT_SEC;
  process.env.DISPATCHER_MIN_WAIT_SEC = '0';
  process.env.DISPATCHER_MAX_WAIT_SEC = '0';
  const dispatchedFroms = [];
  try {
    const summary = await runOutreachQueueWorker({
      force: true,
      _deps: {
        getDueProspectsFn: async () => [...store.rows.values()],
        sendOutreachStepFn: ({ prospectId, stepNumber }) =>
          sendOutreachStep({
            prospectId,
            stepNumber,
            prospectOverride: store.rows.get(String(prospectId)),
            getProspectsFn: store.getProspects,
            configuredInboxes: inboxes,
            sendEmailFn: async (p) => {
              dispatchedFroms.push(p.from);
              return { success: true, messageId: p.messageId, from: p.from, provider: 'test' };
            },
            updateProspectFn: store.updateProspect,
            sendTelegramFn: async () => ({ ok: true }),
          }),
      },
    });
    assert.equal(summary.processedCount, 4);
    assert.deepEqual(dispatchedFroms, [
      '"Archit — SureGreet" <archit@suregreet.com>',
      '"Archit — SureGreet" <value@suregreet.com>',
      '"Archit — SureGreet" <archit@suregreet.com>',
      '"Archit — SureGreet" <value@suregreet.com>',
    ]);
  } finally {
    if (prevMinWait === undefined) delete process.env.DISPATCHER_MIN_WAIT_SEC;
    else process.env.DISPATCHER_MIN_WAIT_SEC = prevMinWait;
    if (prevMaxWait === undefined) delete process.env.DISPATCHER_MAX_WAIT_SEC;
    else process.env.DISPATCHER_MAX_WAIT_SEC = prevMaxWait;
  }
});

test('trade-to-hook isolation blocks AC/HVAC copy in roofing/plumbing and validates all 17 audited prospects', async () => {
  // 1. Roofing prospect with legacy corrupted "Emergency AC Repair" observation must NEVER emit AC/HVAC terms
  const roofingProspect = {
    id: 'roof-1',
    clinic_name: 'ohioroofingsolutions.com',
    doctor_name: 'Columbus Heating (Owner)',
    email: 'ohioroofingsolutions@gmail.com',
    city: 'Groveport, OH',
    niche: 'roofing',
    specific_observation: 'Noticed your team handles high-ticket Emergency AC Repair, while after-hours calls risk hitting voicemail.',
  };
  assert.equal(normalizeBusinessName(roofingProspect.clinic_name), 'Ohio Roofing Solutions');
  assert.equal(isPlaceholderOwnerName('Columbus Heating (Owner)', 'TemperaturePro Columbus', 'Columbus, OH'), true);
  assert.equal(isPlaceholderOwnerName('Katy Residents (Owner)', 'AMS A/C & Heating', 'Katy, TX'), true);

  const roofStages = generatePersonalizedStages(roofingProspect);
  for (const step of [1, 2, 3, 4]) {
    const st = roofStages[String(step)];
    const combined = `${st.subject} ${st.body}`;
    assert.equal(/\b(ac repair|air conditioning|hvac|furnace|water heater|patient)\b/i.test(combined), false);
    const v = validateStageCopy({
      subject: st.subject,
      body: st.body,
      stageNumber: step,
      stage1Subject: roofStages['1'].subject,
      niche: 'roofing',
    });
    assert.equal(v.valid, true, `Roofing Stage ${step} failed validation: ${v.errors.join('; ')}`);
  }
  assert.match(roofStages['1'].body, /^Hey team at Ohio Roofing Solutions,/);

  // 2. Plumbing prospect stays 100% plumbing-specific and passes validateStageCopy
  const plumbingStages = generatePersonalizedStages({
    id: 'plumb-1',
    clinic_name: 'Allred Brothers Plumbing Specialties',
    doctor_name: 'John Allred',
    email: 'john@allred.com',
    city: 'McKinney, TX',
    niche: 'plumbing',
  });
  for (const step of [1, 2, 3, 4]) {
    const st = plumbingStages[String(step)];
    assert.equal(/\b(ac repair|hvac|furnace|roofing|shingles)\b/i.test(`${st.subject} ${st.body}`), false);
    const v = validateStageCopy({
      subject: st.subject,
      body: st.body,
      stageNumber: step,
      stage1Subject: plumbingStages['1'].subject,
      niche: 'plumbing',
    });
    assert.equal(v.valid, true, `Plumbing Stage ${step} failed validation: ${v.errors.join('; ')}`);
  }

  // 3. validateStageCopy blocks banned AI clichés, punctuation violations, and cross-trade leaks
  const badCopy = validateStageCopy({
    subject: 'after-hours calls',
    body: 'Hey Adam,\n\nI hope this email finds you well! Reaching out—do you want seamless Emergency AC Repair? Worth a look?\n\nBest,\nArchit',
    stageNumber: 1,
    niche: 'roofing',
  });
  assert.equal(badCopy.valid, false);
  assert.ok(badCopy.errors.length >= 4);

  const store = createInMemoryStore([roofingProspect]);
  const saveBlocked = await updateProspectStage(
    'roof-1',
    1,
    { subject: 'Groveport roof calls', body: 'Hey team,\n\nQuick question about Emergency AC Repair in Columbus!\n\nBest,\nArchit', action: 'save' },
    { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect }
  );
  assert.equal(saveBlocked.success, false);
  assert.equal(saveBlocked.statusCode, 400);

  // 4. All 17 audited prospects × 4 stages (68 stages) strictly pass validateStageCopy() and stay in draft status
  assert.equal(AUDITED_PROSPECTS.length, 17);
  for (const entry of AUDITED_PROSPECTS) {
    const built = buildAuditedProspectStages(entry);
    for (const step of [1, 2, 3, 4]) {
      const st = built[String(step)];
      assert.equal(st.status, 'draft');
      const v = validateStageCopy({
        subject: st.subject,
        body: st.body,
        stageNumber: step,
        stage1Subject: built['1'].subject,
        niche: entry.niche,
      });
      assert.equal(v.valid, true, `#${entry.key} ${entry.clinicName} S${step} failed: ${v.errors.join('; ')}`);
      assert.ok(v.wordCount <= 75, `#${entry.key} S${step} exceeded 75 words: ${v.wordCount}`);
      if (step >= 2) {
        assert.ok(v.wordCount <= 65, `#${entry.key} S${step} follow-up exceeded 65 words: ${v.wordCount}`);
      }
      assert.equal(v.emDashes, 0);
      assert.equal(v.exclamations, 0);
      assert.ok(v.questionMarks <= 1);
    }
  }
});

test('getProspects, dedupe index, snapshot, and list routes remove 100/500/1000 caps via pagination', async () => {
  const totalMockRows = 2350;
  const dataset = Array.from({ length: totalMockRows }, (_, idx) => ({
    id: `00000000-0000-0000-0000-${String(idx + 1).padStart(12, '0')}`,
    clinic_name: `Shop ${idx + 1}`,
    doctor_name: `Owner ${idx + 1}`,
    email: `owner${idx + 1}@example-shop.com`,
    city: 'Franklin, TN',
    niche: idx % 2 === 0 ? 'hvac' : 'plumbing',
    status: idx < 300 ? 'pending' : 'active',
    current_step: idx < 300 ? 0 : 1,
    qual_breakdown: {},
  }));

  const seenQueries = [];
  const mockSupabaseFetch = async (endpoint) => {
    seenQueries.push(endpoint);
    const qs = new URLSearchParams(endpoint.split('?')[1] || '');
    const statusEq = qs.get('status');
    const limitVal = Number(qs.get('limit') || 1000);
    const offsetVal = Number(qs.get('offset') || 0);
    let filtered = dataset;
    if (statusEq && statusEq.startsWith('eq.')) {
      const target = statusEq.slice(3);
      filtered = dataset.filter((r) => r.status === target);
    }
    return { ok: true, status: 200, data: filtered.slice(offsetVal, offsetVal + limitVal) };
  };

  // 1. Default getProspects() returns ALL 2,350 rows across 3 PostgREST pages without stopping at 100 or 1000
  const allRows = await getProspects({ supabaseFetchFn: mockSupabaseFetch });
  assert.equal(allRows.length, totalMockRows);
  assert.equal(seenQueries.length, 3);
  assert.ok(seenQueries[0].includes('order=created_at.desc,id.desc'));
  assert.ok(seenQueries[1].includes('offset=1000'));
  assert.ok(seenQueries[2].includes('offset=2000'));

  // 2. Status filter + explicit finite limit still work accurately
  const pendingRows = await getProspects({ status: 'pending', supabaseFetchFn: mockSupabaseFetch });
  assert.equal(pendingRows.length, 300);

  const limitedRows = await getProspects({ limit: 50, supabaseFetchFn: mockSupabaseFetch });
  assert.equal(limitedRows.length, 50);

  // 3. Dedupe index and live pipeline snapshot also load >1,000 / >500 rows without truncation
  const dedupeMap = await getProspectDedupeIndex(null, { supabaseFetchFn: mockSupabaseFetch });
  assert.equal(dedupeMap.size, totalMockRows);

  const snapshot = await getLivePipelineSnapshot({ supabaseFetchFn: mockSupabaseFetch });
  assert.equal(snapshot.totalLeads, totalMockRows);
  assert.equal(snapshot.pendingLeads, 300);
  assert.equal(snapshot.activeLeads, totalMockRows - 300);

  // 4. Router /automation and /prospects endpoints forward unlimited lists when backed by un-capped getProspects
  const app = express();
  app.use(express.json());
  app.use(
    '/outreach',
    createOutreachRouter({
      getProspects: ({ status, limit } = {}) => getProspects({ status, limit, supabaseFetchFn: mockSupabaseFetch }),
      getMailerStatus: () => ({ configured: true, sendingEmails: ['archit@suregreet.com'], activeInboxes: [] }),
    })
  );
  const server = app.listen(0);
  const port = server.address().port;
  try {
    const autoJson = await fetch(`http://127.0.0.1:${port}/outreach/automation?format=json`).then((r) => r.json());
    assert.equal(autoJson.count, totalMockRows);
    assert.equal(autoJson.prospects.length, totalMockRows);

    const crmJson = await fetch(`http://127.0.0.1:${port}/outreach/prospects?format=json`).then((r) => r.json());
    assert.equal(crmJson.count, totalMockRows);
    assert.equal(crmJson.prospects.length, totalMockRows);
  } finally {
    server.close();
  }
});


test('starting Step 1 automates Steps 1-4 end-to-end, respects sending windows, skips held leads, and enforces DB cooldown', async () => {
  // 1. Sending window covers Mon-Fri 6:00 AM - 8:30 PM EST (including early morning + late afternoon follow-up windows)
  assert.equal(isWithinSendingWindow('2026-12-22T11:15:00Z'), true); // Tue 6:15 AM EST
  assert.equal(isWithinSendingWindow('2026-12-22T22:45:00Z'), true); // Tue 5:45 PM EST
  assert.equal(isWithinSendingWindow('2026-12-22T10:45:00Z'), false); // Tue 5:45 AM EST
  assert.equal(isWithinSendingWindow('2026-12-23T01:45:00Z'), false); // Tue 8:45 PM EST
  assert.equal(isWithinSendingWindow('2026-12-26T17:00:00Z'), false); // Sat noon EST

  // 2. Approving Step 1 on a pending lead arms Steps 2-4 cleanly and worker completes Steps 1 -> 2 -> 3 -> 4
  const store = createInMemoryStore([
    {
      id: 'held-active',
      clinic_name: 'Held Lead',
      doctor_name: 'Pat',
      email: 'pat@heldlead.com',
      status: 'active',
      current_step: 1,
      next_due_at: '2026-12-20T12:00:00Z',
      qual_breakdown: {
        email_stages: {
          1: { status: 'sent' },
          2: { status: 'draft', manualDraftHold: true, subject: 'S2', body: 'Hey Pat,\n\nTest follow up.' },
          3: { status: 'approved', subject: 'S3', body: 'Hey Pat,\n\nTest value.' },
          4: { status: 'approved', subject: 'S4', body: 'Hey Pat,\n\nTest close.' },
        },
      },
    },
    {
      id: 'seq-1',
      clinic_name: 'Keller Heating and Air',
      doctor_name: 'Glenn Keller',
      email: 'glenn@kellerheatingandair.com',
      status: 'pending',
      current_step: 0,
      next_due_at: null,
      qual_breakdown: {},
    },
  ]);

  const deps = { getProspectFn: store.getProspectById, updateProspectFn: store.updateProspect };
  const s1Res = await updateProspectStage('seq-1', 1, { action: 'approve' }, deps);
  assert.equal(s1Res.autoArmedCount, 3);
  assert.equal(s1Res.stages['2'].status, 'approved');
  assert.equal(s1Res.stages['3'].status, 'approved');
  assert.equal(s1Res.stages['4'].status, 'approved');

  // Re-verifying Step 1 does NOT overwrite explicit manual Unverify hold on Step 3
  await updateProspectStage('seq-1', 3, { action: 'unapprove' }, deps);
  await updateProspectStage('seq-1', 1, { action: 'approve' }, deps);
  assert.equal((await store.getProspectById('seq-1')).qual_breakdown.email_stages['3'].status, 'draft');
  // Re-approve Step 3 so full 4-step sequence completes
  await updateProspectStage('seq-1', 3, { action: 'approve' }, deps);

  // Cooldown check: recent send 60s ago triggers cooldown_active when force=false
  const cooldownRes = await runOutreachQueueWorker({
    force: false,
    _deps: {
      now: '2026-12-22T15:00:00Z',
      getLastSentAtFn: async () => Date.now() - 60_000,
    },
  });
  assert.equal(cooldownRes.status, 'cooldown_active');

  // getDueProspects must skip 'held-active' (manual draft hold) and return ready 'seq-1' instead!
  const fetchSim = async (endpoint) => {
    if (endpoint.includes('status=eq.active')) {
      return {
        ok: true,
        data: [...store.rows.values()].filter((r) => r.status === 'active' && (!r.next_due_at || new Date(r.next_due_at) <= new Date())),
      };
    }
    return { ok: true, data: [...store.rows.values()].filter((r) => r.status === 'pending') };
  };

  for (const expectedStep of [1, 2, 3, 4]) {
    const due = await getDueProspects(1, { supabaseFetchFn: fetchSim });
    assert.equal(due.length, 1);
    assert.equal(due[0].id, 'seq-1');

    const tick = await runOutreachQueueWorker({
      force: false,
      _deps: {
        now: '2026-12-22T15:00:00Z',
        skipCooldown: true,
        getDueProspectsFn: async () => due,
        sendOutreachStepFn: ({ prospectId, stepNumber }) =>
          sendOutreachStep({
            prospectId,
            stepNumber,
            prospectOverride: store.rows.get(String(prospectId)),
            getProspectsFn: store.getProspects,
            sendEmailFn: async (p) => ({ success: true, messageId: p.messageId, from: '"Archit — SureGreet" <archit@suregreet.com>', provider: 'mock' }),
            updateProspectFn: store.updateProspect,
            sendTelegramFn: async () => ({ ok: true }),
          }),
      },
    });
    assert.equal(tick.processedCount, 1);
    assert.equal(tick.results[0].step, expectedStep);

    const row = store.rows.get('seq-1');
    if (expectedStep < 4) {
      assert.equal(row.status, 'active');
      assert.ok(row.next_due_at);
      row.next_due_at = new Date(Date.now() - 1000).toISOString();
    } else {
      assert.equal(row.status, 'completed');
      assert.equal(row.next_due_at, null);
    }
  }
});
