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
} from '../src/services/stageSequenceService.js';
import { formatSalutation } from '../src/templates/outreachTemplates.js';

import {
  calculateNextDueAt,
  getDueProspects,
  getLivePipelineSnapshot,
  getProspectDedupeIndex,
  getProspects,
  computeInboxSendStats,
  renderStepContent,
  selectBalancedFromForStep,
  sendOutreachStep,
  updateProspectContact,
  updateProspectStage,
  approveAllUnsentStages,
  regenerateStagesForProspect,
} from '../src/services/outreachService.js';

import { createOutreachRouter } from '../src/routes/outreachRoutes.js';
import { isWithinSendingWindow, runOutreachQueueWorker } from '../src/cron/outreachCron.js';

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

  // Approve Stage 1 -> auto-arms Stages 2-4, unless manually unverified (manualDraftHold still blocks)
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

  // Unapproved Stage 2 blocked even when prospect is active!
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

  // Valid corner edit updates email, owner name, and unsent Stage 2-4 greetings while keeping Stage 1 locked
  const updated = await updateProspectContact(
    'c-1',
    { clinicName: 'KPE Plumbing & Drain', doctorName: 'Kevin Perry', email: 'kevin@kpeplumbing.com', applyGreeting: true },
    deps
  );
  assert.equal(updated.success, true);
  assert.equal(updated.prospect.email, 'kevin@kpeplumbing.com');
  assert.equal(updated.prospect.doctor_name, 'Kevin Perry');
  assert.equal(updated.stages['1'].status, 'sent');
  assert.match(updated.stages['2'].body, /^Hey Kevin,/);
  assert.match(updated.stages['4'].body, /^Hey Kevin,/);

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

    // 4. Separate Email Automation Panel renders 4-Step verification matrix + timing labels + valid client JS
    const autoRes = await fetch(`${base}/outreach/automation`);
    assert.equal(autoRes.status, 200);
    const autoHtml = await autoRes.text();
    assert.match(autoHtml, /Email Automation — 4-Step Verification Matrix/);
    assert.match(autoHtml, /step-cell-11111111-1111-1111-1111-111111111111-1/);
    assert.match(autoHtml, /step-cell-11111111-1111-1111-1111-111111111111-4/);
    assert.match(autoHtml, /Verify All 4 ✓/);
    assert.match(autoHtml, /wsStageDelayInput/);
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

  const allRows = await getProspects({ supabaseFetchFn: mockSupabaseFetch });
  assert.equal(allRows.length, totalMockRows);
  assert.equal(seenQueries.length, 3);
  assert.ok(seenQueries[0].includes('order=created_at.desc,id.desc'));
  assert.ok(seenQueries[1].includes('offset=1000'));
  assert.ok(seenQueries[2].includes('offset=2000'));

  const pendingRows = await getProspects({ status: 'pending', supabaseFetchFn: mockSupabaseFetch });
  assert.equal(pendingRows.length, 300);

  const limitedRows = await getProspects({ limit: 50, supabaseFetchFn: mockSupabaseFetch });
  assert.equal(limitedRows.length, 50);

  const dedupeMap = await getProspectDedupeIndex(null, { supabaseFetchFn: mockSupabaseFetch });
  assert.equal(dedupeMap.size, totalMockRows);

  const snapshot = await getLivePipelineSnapshot({ supabaseFetchFn: mockSupabaseFetch });
  assert.equal(snapshot.totalLeads, totalMockRows);
  assert.equal(snapshot.pendingLeads, 300);
  assert.equal(snapshot.activeLeads, totalMockRows - 300);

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
  assert.equal(isWithinSendingWindow('2026-12-22T11:15:00Z'), true);
  assert.equal(isWithinSendingWindow('2026-12-22T22:45:00Z'), true);
  assert.equal(isWithinSendingWindow('2026-12-22T10:45:00Z'), false);
  assert.equal(isWithinSendingWindow('2026-12-23T01:45:00Z'), false);
  assert.equal(isWithinSendingWindow('2026-12-26T17:00:00Z'), false);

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

  await updateProspectStage('seq-1', 3, { action: 'unapprove' }, deps);
  await updateProspectStage('seq-1', 1, { action: 'approve' }, deps);
  assert.equal((await store.getProspectById('seq-1')).qual_breakdown.email_stages['3'].status, 'draft');
  await updateProspectStage('seq-1', 3, { action: 'approve' }, deps);

  const cooldownRes = await runOutreachQueueWorker({
    force: false,
    _deps: {
      now: '2026-12-22T15:00:00Z',
      getLastSentAtFn: async () => Date.now() - 60_000,
    },
  });
  assert.equal(cooldownRes.status, 'cooldown_active');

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
