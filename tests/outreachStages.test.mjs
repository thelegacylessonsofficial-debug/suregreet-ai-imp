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
} from '../src/services/stageSequenceService.js';

import {
  renderStepContent,
  sendOutreachStep,
  updateProspectContact,
  updateProspectStage,
  approveAllUnsentStages,
  regenerateStagesForProspect,
} from '../src/services/outreachService.js';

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
    return { success: true, messageId: payload.messageId, provider: 'mock' };
  };

  // Unapproved Stage 1 must fail safely
  const blocked1 = await sendOutreachStep({
    prospectId: 'p-lock',
    stepNumber: 1,
    prospectOverride: await store.getProspectById('p-lock'),
    sendEmailFn: fakeSendEmail,
    updateProspectFn: store.updateProspect,
  });
  assert.equal(blocked1.success, false);
  assert.equal(blocked1.awaitingApproval, true);
  assert.equal(sentEmails.length, 0);

  // Approve Stage 1 -> Send succeeds, Stage 1 turns 'sent', Stage 2 stays 'draft' and still blocks!
  await updateProspectStage('p-lock', 1, { subject: 'Custom S1 Subj', body: 'Hey Josh,\n\nStage 1 custom body.\n\nBest,\nArchit', action: 'approve' }, deps);
  const ok1 = await sendOutreachStep({
    prospectId: 'p-lock',
    stepNumber: 1,
    prospectOverride: await store.getProspectById('p-lock'),
    sendEmailFn: fakeSendEmail,
    updateProspectFn: store.updateProspect,
  });
  assert.equal(ok1.success, true);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].subject, 'Custom S1 Subj');
  assert.equal(ok1.stages['1'].status, 'sent');
  assert.equal(ok1.stages['2'].status, 'draft');

  // Unapproved Stage 2 blocked even when prospect is active!
  const blocked2 = await sendOutreachStep({
    prospectId: 'p-lock',
    stepNumber: 2,
    prospectOverride: await store.getProspectById('p-lock'),
    sendEmailFn: fakeSendEmail,
    updateProspectFn: store.updateProspect,
  });
  assert.equal(blocked2.success, false);
  assert.equal(blocked2.awaitingApproval, true);
  assert.equal(sentEmails.length, 1);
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

  // Placeholder email cannot send
  assert.equal(isSendableEmail('noemail-kpe@no-website.invalid'), false);
  assert.equal(isSendableEmail('owner@kpeplumbing.com'), true);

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
          return { success: true, messageId: p.messageId, provider: 'test' };
        },
        updateProspectFn: store.updateProspect,
      }),
    getMailerStatus: () => ({ provider: 'hostinger', port443Ready: true, currentSender: 'Archit <archit@suregreet.com>', activeInboxes: ['archit@suregreet.com'] }),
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

    // 4. Legacy /outreach/preview redirects cleanly to /outreach/prospects
    const prevRes = await fetch(`${base}/outreach/preview?key=abc`, { redirect: 'manual' });
    assert.equal(prevRes.status, 302);
    assert.equal(prevRes.headers.get('location'), '/outreach/prospects?key=abc');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
