/**
 * SureGreet AI — Idempotent Audited Prospects Cleanup & Repair Script
 *
 * - Default mode (`--dry-run`): Inspects live Supabase prospects, validates all 17 × 4 = 68 stages
 *   through `validateStageCopy()`, and prints the exact delete + update diff without mutating DB.
 * - Apply mode (`--apply`): Saves a timestamped JSON backup in `backups/`, deletes the
 *   `%%sitename%%` / `clickwisedesign.com` agency row, updates all 17 audited prospects with
 *   trade-accurate Copy & Briefs while locking EVERY stage to `status = 'draft'`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../src/config.js';
import { formatSalutation, getShortBusinessName } from '../src/templates/outreachTemplates.js';
import {
  STAGE_METADATA,
  formatDelayTimingLabel,
  getTradeProfile,
  validateStageCopy,
  withUpdatedStagesInQualBreakdown,
} from '../src/services/stageSequenceService.js';

export const AUDITED_DELETE_TARGETS = [
  {
    label: 'Click Wise Design (%%sitename%%)',
    phoneDigits: '4698540025',
    email: 'emailinfo@clickwisedesign.comsales',
    clinicNameSubstr: 'sitename',
  },
];

export const AUDITED_PROSPECTS = [
  {
    key: 1,
    clinicName: "Robin's Roofing",
    matchPhones: ['2818407041'],
    matchEmails: ['adam@robinsroofingservices.com'],
    email: 'adam@robinsroofingservices.com',
    owner: 'Adam',
    niche: 'roofing',
    cityShort: 'Katy',
    brief: 'Website lists Mon-Fri 8am-5pm and closed Sat/Sun, routing evening roof leak inquiries to a static contact form.',
    s1Subject: 'Katy roof leak calls',
    s1Body: [
      'Hey Adam,',
      '',
      "Saw your site shows Robin's Roofing closes at 5 PM weekdays and all weekend, routing evening roof leak inquiries to a contact form.",
      '',
      'When storms hit Katy after hours, 78% of homeowners skip voicemail and call the next roofer on Google. SureGreet answers emergency calls in 2 rings and books inspections straight into your calendar.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'closing at 5 PM weekdays and all weekend',
    s3PainRef: 'evening contact forms',
  },
  {
    key: 2,
    clinicName: 'Advantage Roofing',
    matchPhones: ['7136099319'],
    matchEmails: ['info@advantageroofingtx.com'],
    email: 'info@advantageroofingtx.com',
    owner: 'Donald Goehring',
    niche: 'roofing',
    cityShort: 'Katy',
    brief: 'Emergency Roof Repair page advertises 24/7 storm response, while the FAQ below asks Katy callers to leave a voicemail after 7 PM and the form promises a 24-hour reply.',
    s1Subject: 'after-hours storm calls',
    s1Body: [
      'Hey Donald,',
      '',
      'Your emergency roof repair page advertises 24/7 storm response, while the FAQ below asks Katy homeowners to leave a voicemail after 7 PM.',
      '',
      'When water is dripping through a ceiling at night, 78% of callers hang up and dial the next roofer. SureGreet answers in 2 rings and dispatches or books inspections straight into your calendar.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'the 7 PM voicemail FAQ on your emergency roof repair page',
    s3PainRef: 'after-hours voicemail',
  },
  {
    key: 3,
    clinicName: 'Quality Exteriors Roofing',
    matchPhones: ['6152166455'],
    matchEmails: ['info@qualityexteriors.com'],
    email: 'info@qualityexteriors.com',
    owner: 'Jordan Howell',
    niche: 'roofing',
    cityShort: 'Nashville',
    brief: 'Top-ranked Nashville roofer closing at 5 PM weekdays and all weekend, relying on web forms for overnight Middle Tennessee storm leaks.',
    s1Subject: 'Nashville storm calls',
    s1Body: [
      'Hey Jordan,',
      '',
      'Saw Quality Exteriors ranks at the top in Nashville while your office hours close at 5 PM weekdays and all weekend.',
      '',
      'When Middle Tennessee storms hit at night, homeowners with active leaks rarely wait until Monday morning. SureGreet answers your line in 2 rings and books inspection slots directly into your calendar 24/7.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'overnight storm leaks hitting web forms after your 5 PM cutoff',
    s3PainRef: 'closed weekend hours',
  },
  {
    key: 4,
    clinicName: 'Benchmark Roofing',
    matchPhones: ['6142362000'],
    matchEmails: ['info@benchmarkroofing.com'],
    email: 'info@benchmarkroofing.com',
    owner: null,
    niche: 'roofing',
    cityShort: 'Columbus',
    brief: 'Contact form lets Columbus homeowners select Emergency urgency right beneath text promising a 24-hour callback.',
    s1Subject: 'emergency roof form',
    s1Body: [
      'Hey team at Benchmark Roofing,',
      '',
      'Noticed your contact page lets Columbus homeowners select Emergency urgency while promising a callback within 24 hours.',
      '',
      'When a roof starts leaking at night, 78% of callers will not wait a day and hire the next contractor. SureGreet answers after-hours calls in 2 rings and books inspection slots directly into your calendar.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'your Emergency roof form promising a 24-hour callback',
    s3PainRef: 'slow form callbacks',
  },
  {
    key: 5,
    clinicName: 'J. Riley Roofing',
    matchPhones: ['6147080889'],
    matchEmails: ['office@jrileyroof.com'],
    email: 'office@jrileyroof.com',
    owner: 'Randy Armes',
    niche: 'roofing',
    cityShort: 'Pickerington',
    brief: 'Estimate box prompts active-leak callers to call while office closes at 5 PM; About page review widget mistakenly shows 4.0 instead of real 4.8 rating.',
    s1Subject: 'Pickerington leak calls',
    s1Body: [
      'Hey Randy,',
      '',
      'Saw J. Riley Roofing tells Pickerington homeowners with active leaks to call directly, while your office closes at 5 PM. Also noticed your About page review widget shows 4.0 instead of your real 4.8 rating.',
      '',
      'SureGreet answers evening leak calls in 2 rings and books inspections straight into your calendar so you never miss overnight jobs.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'evening leak calls after 5 PM and your About page rating widget',
    s3PainRef: 'after-hours callbacks',
  },
  {
    key: 6,
    clinicName: 'Ohio Roofing Solutions',
    matchPhones: ['6146562333'],
    matchEmails: ['ohioroofingsolutions@gmail.com'],
    email: 'ohioroofingsolutions@gmail.com',
    owner: null,
    niche: 'roofing',
    cityShort: 'Groveport',
    brief: 'Closed at 5:30 PM weekdays and all weekend across Groveport/Lancaster, routing storm leaks to a static quote form.',
    s1Subject: 'Groveport roof calls',
    s1Body: [
      'Hey team at Ohio Roofing Solutions,',
      '',
      'Saw your hours across Groveport and Lancaster close at 5:30 PM weekdays and all weekend, sending storm inquiries to a static quote form.',
      '',
      'Homeowners with active leaks rarely wait until Monday. SureGreet answers your line in 2 rings after hours and books roof inspections straight into your calendar.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'evening storm leaks across Groveport and Lancaster going to a quote form',
    s3PainRef: 'weekend quote forms',
  },
  {
    key: 7,
    clinicName: 'Exterior Alliance',
    matchPhones: ['6149547663'],
    matchEmails: ['admin@exterioralliance.com'],
    email: 'admin@exterioralliance.com',
    owner: 'Dan Blanton',
    niche: 'roofing',
    cityShort: 'Dublin',
    brief: 'Dublin site sends Leaking Roof inquiries through a multi-step quiz form while office closes at 5 PM weekdays.',
    s1Subject: 'Dublin roof leaks',
    s1Body: [
      'Hey Dan,',
      '',
      "Saw Exterior Alliance's Dublin site sends homeowners selecting Leaking Roof through a multi-step form while office hours close at 5 PM weekdays.",
      '',
      'When Central Ohio storms hit at night, 78% of callers book the first roofer who answers live. SureGreet picks up in 2 rings after hours and schedules inspections straight into your calendar.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'the Leaking Roof form after your 5 PM weekday office cutoff',
    s3PainRef: 'evening quiz forms',
  },
  {
    key: 8,
    clinicName: 'Allred Brothers Plumbing Specialties',
    matchPhones: ['2144915422'],
    matchEmails: ['jdoe@email.com'],
    email: null,
    owner: 'John Allred',
    niche: 'plumbing',
    cityShort: 'McKinney',
    brief: 'Site explicitly marks office phone as business hours only (Mon-Fri 8am-5pm, closed Sat/Sun) and routes after-hours plumbing requests to a static callback form.',
    s1Subject: 'after-hours plumbing calls',
    s1Body: [
      'Hey John,',
      '',
      'Saw your McKinney site marks the office phone as business hours only and closes at 5 PM weekdays plus all weekend.',
      '',
      'When a water heater bursts at night, 78% of homeowners will not fill out a form and call the next plumber. SureGreet answers after hours in 2 rings and books dispatch slots directly into your calendar.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'marking the McKinney office line business hours only after 5 PM',
    s3PainRef: 'after-hours callback forms',
  },
  {
    key: 9,
    clinicName: 'HCC Services',
    matchPhones: ['2813988199'],
    matchEmails: ['mail@hccmechanical.com'],
    email: 'mail@hccmechanical.com',
    owner: null,
    niche: 'hvac',
    cityShort: 'Katy',
    brief: 'Site advertises 24 Hour Emergency Service while office hours end at 5 PM and weekends are appointment only with a static quote form.',
    s1Subject: 'Katy emergency AC calls',
    s1Body: [
      'Hey team at HCC Services,',
      '',
      'Saw your site lists 24 hour emergency HVAC service across Katy while office hours end at 5 PM and weekends are appointment only.',
      '',
      'When an AC unit fails at 8 PM in Texas heat, homeowners will not wait on a quote form. SureGreet answers in 2 rings and schedules dispatch slots directly into your calendar 24/7.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'office hours ending at 5 PM and appointment-only weekends on emergency calls',
    s3PainRef: 'weekend quote forms',
  },
  {
    key: 10,
    clinicName: 'Mallard Heating & Air',
    matchPhones: ['6152546283'],
    matchEmails: ['office@mallardhvac.com'],
    email: 'office@mallardhvac.com',
    owner: null,
    niche: 'hvac',
    cityShort: 'Brentwood',
    brief: 'TOP PRIORITY: Actively hiring a full-time Remote Scheduling Specialist on /careers/ while office closes at 5 PM weekdays and all weekend despite 30-min callback promise.',
    s1Subject: 'Brentwood scheduling role',
    s1Body: [
      'Hey team at Mallard Heating & Air,',
      '',
      'Saw you are hiring a Remote Scheduling Specialist in Brentwood while office hours close at 5 PM weekdays and all weekend.',
      '',
      'Instead of adding full-time payroll to keep up with 30-minute callbacks and after-hours emergency calls, SureGreet answers every call in 2 rings and books Williamson County dispatch slots straight into your calendar 24/7.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'hiring a Remote Scheduling Specialist alongside your 5 PM weekday cutoff',
    s3PainRef: 'after-hours callback delays',
  },
  {
    key: 11,
    clinicName: 'Lewis Comfort Control HVAC',
    matchPhones: ['6154409564'],
    matchEmails: ['info@lewishvactn.com'],
    email: 'info@lewishvactn.com',
    owner: 'Demetric Lewis',
    niche: 'hvac',
    cityShort: 'Nashville',
    brief: 'Contact page lists 6 PM weekday cutoff and Sunday closed while the footer claims Open 24 Hours, and the contact form has no phone number field.',
    s1Subject: 'Nashville HVAC calls',
    s1Body: [
      'Hey Demetric,',
      '',
      'Noticed your Nashville contact page lists Sunday closed and 6 PM weekday cutoffs while the footer says Open 24 Hours, and your web form does not ask for a phone number.',
      '',
      'When a furnace or AC dies at night, callers rarely wait for email replies. SureGreet answers in 2 rings and books dispatch straight into your calendar.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'the 6 PM weekday cutoff and missing phone field on your contact form',
    s3PainRef: 'unanswered form emails',
  },
  {
    key: 12,
    clinicName: 'Jewell Mechanical, LLC HVAC & Plumbing',
    matchPhones: ['6154695965'],
    matchEmails: ['servicerequests@jewellmechanical.com'],
    email: 'servicerequests@jewellmechanical.com',
    owner: 'Jeff Jewell',
    niche: 'hvac',
    cityShort: 'Nashville',
    brief: 'Main Nashville office closes at 4 PM weekdays while actively hiring residential HVAC installers and plumbers.',
    s1Subject: 'Nashville after-hours dispatch',
    s1Body: [
      'Hey Jeff,',
      '',
      'Saw Jewell Mechanical is hiring residential HVAC and plumbing techs in Nashville while your main office closes at 4 PM weekdays.',
      '',
      'Covering emergency calls between 4 PM and 7 AM without burning out on-call staff is tough. SureGreet answers after-hours calls in 2 rings, qualifies the issue, and books dispatch straight into your calendar.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'covering emergency calls after your 4 PM cutoff while hiring techs',
    s3PainRef: 'after-hours dispatch gaps',
  },
  {
    key: 13,
    clinicName: 'Adon Complete Air Conditioning and Heating',
    matchPhones: ['9034824900'],
    matchEmails: ['info@adoncps.com'],
    email: 'info@adoncps.com',
    owner: 'Jesse Villarreal',
    niche: 'hvac',
    cityShort: 'Collin County',
    brief: 'Contact page misspells their own URL as www.adonpcs.com, caps booking windows at 5 PM, and closes Sundays.',
    s1Subject: 'Collin County AC calls',
    s1Body: [
      'Hey Jesse,',
      '',
      'Quick heads up that your contact page prints www.adonpcs.com instead of adoncps.com, and online booking slots stop at 5 PM with Sundays closed.',
      '',
      'When Collin County homeowners lose AC at night, 78% call the next contractor if they hit a callback form. SureGreet answers in 2 rings and books emergency dispatch 24/7.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'the URL typo on your contact page and booking slots closing at 5 PM',
    s3PainRef: 'after-hours callback forms',
  },
  {
    key: 14,
    clinicName: 'Prosper Air',
    matchPhones: ['9728320053'],
    matchEmails: ['service@prosperair.com'],
    email: 'service@prosperair.com',
    owner: 'Justin Alsdurf',
    niche: 'hvac',
    cityShort: 'Prosper',
    brief: 'TOP PRIORITY: Site footer displays placeholder license TACLB00000000 and contact page tells 24/7 emergency callers to call during normal business hours or wait on a form.',
    s1Subject: 'Prosper after-hours calls',
    s1Body: [
      'Hey Justin,',
      '',
      'Quick heads up that your site footer shows placeholder license TACLB00000000, and your contact page tells emergency callers to call during normal business hours or wait on a form.',
      '',
      'SureGreet answers your emergency line in 2 rings after hours and books Prosper dispatch slots straight into your calendar so you and Tabitha stay off the phone at night.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'your footer license placeholder and after-hours business hours message',
    s3PainRef: 'evening voicemail delays',
  },
  {
    key: 15,
    clinicName: 'TemperaturePro Columbus',
    matchPhones: ['6143893283'],
    matchEmails: ['columbus@temperaturepro.com'],
    email: 'columbus@temperaturepro.com',
    owner: 'Craig',
    niche: 'hvac',
    cityShort: 'Columbus',
    brief: 'Handles active weekend emergency HVAC dispatches in Columbus while main office hours close at 5 PM weekdays.',
    s1Subject: 'Columbus weekend HVAC',
    s1Body: [
      'Hey Craig,',
      '',
      'Saw TemperaturePro Columbus handles weekend emergency dispatches while your main office hours close at 5 PM weekdays.',
      '',
      'When a furnace or AC dies on a Saturday night, 78% of callers hang up on voicemail and dial the next Columbus shop. SureGreet answers in 2 rings and books dispatch directly into your calendar 24/7.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'covering Saturday night calls after your 5 PM office hours',
    s3PainRef: 'weekend voicemail',
  },
  {
    key: 16,
    clinicName: 'Best Service Heating & Cooling',
    matchPhones: ['6145752378'],
    matchEmails: ['angel@bestservicehvac.com'],
    email: 'angel@bestservicehvac.com',
    owner: 'Russ Christian',
    niche: 'hvac',
    cityShort: 'Columbus',
    brief: 'Already runs true 24/7 emergency HVAC dispatch in Columbus; pitch replacing message-taking answering services with instant 2-ring calendar booking.',
    s1Subject: 'Columbus 24/7 dispatch',
    s1Body: [
      'Hey Russ,',
      '',
      'Saw Best Service Heating & Cooling runs true 24/7 emergency dispatch in Columbus, including late-night furnace and gas calls.',
      '',
      'Most established shops rely on answering services that only take messages instead of booking the job. SureGreet answers after-hours calls in 2 rings, quotes diagnostic fees, and books dispatch directly into your calendar.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: 'replacing overnight message-taking answering services with direct calendar booking',
    s3PainRef: 'unbooked overnight messages',
  },
  {
    key: 17,
    clinicName: 'Godby Heating Plumbing Electrical',
    matchPhones: ['3174718700'],
    matchEmails: ['mgodby@godbyhpe.com'],
    email: 'mgodby@godbyhpe.com',
    owner: null,
    niche: 'hvac',
    cityShort: 'Carmel',
    brief: "Team page still displays live Lorem ipsum text above CEO Jason Godby's profile; actively hiring HVAC and plumbing techs across Indianapolis/Carmel; pitch overflow emergency dispatch.",
    s1Subject: 'Carmel overflow calls',
    s1Body: [
      'Hey team at Godby,',
      '',
      "Quick heads up that your Meet Our Team page still has live Lorem ipsum text above Jason's profile. Also saw you are actively hiring HVAC and plumbing techs across Indianapolis and Carmel.",
      '',
      'During evening storm spikes, SureGreet handles overflow emergency calls in 2 rings and books dispatch straight into your schedule with zero hold time.',
      '',
      'Worth a quick look?',
      '',
      'Best,\nArchit',
    ].join('\n'),
    s2Hook: "the Lorem ipsum text above Jason's bio and hiring techs in Carmel",
    s3PainRef: 'evening overflow hold times',
  },
];

function digitsOnly(v = '') {
  const d = String(v || '').replace(/\D/g, '');
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
}

export function buildAuditedProspectStages(entry, existingStages = {}) {
  const nowIso = new Date().toISOString();
  const profile = getTradeProfile(entry.niche);
  const shortBiz = entry.key === 17 ? 'Godby' : getShortBusinessName(entry.clinicName) || entry.clinicName;
  const salutation = entry.key === 17 ? 'team at Godby' : formatSalutation(entry.owner || '', entry.clinicName, entry.niche, entry.cityShort);

  const threadSubject = `Re: ${entry.s1Subject}`;
  const tradeNoun = profile.tradeLabel;
  const tradeCallTerm =
    profile.niche === 'roofing' ? 'roof leak calls' : profile.niche === 'plumbing' ? 'plumbing calls' : 'emergency calls';

  const s2Body = [
    `Hey ${salutation},`,
    '',
    `Following up on my note about ${entry.s2Hook}.`,
    '',
    `In ${entry.cityShort}, even one missed ${tradeNoun} caller a week pushes homeowners to competitors on Google.`,
    '',
    `Happy to text a quick test number so you can hear how it answers ${tradeCallTerm}. Want to test it?`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const s3Body = [
    `Hey ${salutation},`,
    '',
    `Quick math for ${shortBiz}: one ${profile.serviceLabel} brings in ${profile.ticket}. Capturing just two callers lost to ${entry.s3PainRef} covers the setup.`,
    '',
    `We run alongside your phone for 14 days so you see booked ${tradeNoun} jobs first. Worth a look?`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const s4Body = [
    `Hey ${salutation},`,
    '',
    `Assuming ${shortBiz} has after-hours ${tradeNoun} dispatch covered right now, so I will close the loop here.`,
    '',
    `If evening ${tradeNoun} overflow ever starts slipping in ${entry.cityShort}, reply anytime.`,
    '',
    `Best,\nArchit`,
  ].join('\n');

  const stageSpecs = [
    { step: 1, subject: entry.s1Subject, body: entry.s1Body, context: entry.brief },
    { step: 2, subject: threadSubject, body: s2Body, context: `Follow-up reinforcing ${entry.s2Hook}` },
    { step: 3, subject: threadSubject, body: s3Body, context: `Job-value economics (${profile.ticket}) + 14-day test` },
    { step: 4, subject: threadSubject, body: s4Body, context: 'Polite closing note keeping the door open' },
  ];

  const out = {};
  for (const spec of stageSpecs) {
    const check = validateStageCopy({
      subject: spec.subject,
      body: spec.body,
      stageNumber: spec.step,
      stage1Subject: entry.s1Subject,
      niche: entry.niche,
    });
    if (!check.valid) {
      throw new Error(`Validation failed for #${entry.key} ${entry.clinicName} Stage ${spec.step}: ${check.errors.join(' | ')}`);
    }
    const prior = existingStages?.[String(spec.step)] || {};
    const delayDays = STAGE_METADATA[spec.step].defaultDelayDays;
    out[String(spec.step)] = {
      step: spec.step,
      title: STAGE_METADATA[spec.step].title,
      delayDays,
      timing: formatDelayTimingLabel(spec.step, delayDays),
      senderEmail: prior.senderEmail || '',
      subject: spec.subject,
      body: spec.body,
      context: spec.context,
      status: 'draft',
      customized: true,
      approvedAt: null,
      sentAt: null,
      sentFrom: '',
      messageId: '',
      updatedAt: nowIso,
      wordCount: check.wordCount,
    };
  }
  return out;
}

export function findMatchingRow(rows = [], entry) {
  const targetPhones = new Set((entry.matchPhones || []).map(digitsOnly).filter(Boolean));
  const targetEmails = new Set((entry.matchEmails || []).map((e) => String(e).trim().toLowerCase()).filter(Boolean));
  const targetBizLower = String(entry.clinicName || '').trim().toLowerCase();

  return (
    rows.find((r) => targetPhones.has(digitsOnly(r.phone))) ||
    rows.find((r) => targetEmails.has(String(r.email || '').trim().toLowerCase())) ||
    rows.find((r) => String(r.clinic_name || '').trim().toLowerCase() === targetBizLower) ||
    null
  );
}

async function supabaseReq(endpoint, options = {}) {
  const url = `${config.supabase.url}/rest/v1${endpoint}`;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || config.supabase.anonKey;
  const res = await fetch(url, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return { ok: res.ok, status: res.status, data };
}

async function main() {
  const applyMode = process.argv.includes('--apply');
  const safeActiveMode = process.argv.includes('--safe-active');

  // Pre-validate all 68 stages deterministically before touching network/DB
  const validatedPlans = AUDITED_PROSPECTS.map((entry) => {
    const stages = buildAuditedProspectStages(entry);
    return { entry, stages, s1Words: stages['1'].wordCount };
  });
  console.log(`Validated all ${validatedPlans.length} audited prospects (${validatedPlans.length * 4} stages) via validateStageCopy() -> ALL PASS.`);

  const listRes = await supabaseReq('/prospects?select=*&order=created_at.desc&limit=1000');
  if (!listRes.ok || !Array.isArray(listRes.data)) {
    throw new Error(`Failed reading Supabase prospects: HTTP ${listRes.status}`);
  }
  const rows = listRes.data;
  console.log(`Loaded ${rows.length} rows from Supabase prospects.`);

  const toDelete = [];
  if (!safeActiveMode) {
    for (const target of AUDITED_DELETE_TARGETS) {
      for (const r of rows) {
        const phoneHit = digitsOnly(r.phone) === target.phoneDigits;
        const emailHit = String(r.email || '').toLowerCase() === target.email;
        const nameHit = String(r.clinic_name || '').toLowerCase().includes(target.clinicNameSubstr);
        if (phoneHit || emailHit || nameHit) {
          toDelete.push(r);
        }
      }
    }
  }

  const matchedUpdates = [];
  const skippedNonActive = [];
  const missingEntries = [];
  for (const plan of validatedPlans) {
    const row = findMatchingRow(rows, plan.entry);
    if (!row) {
      missingEntries.push(plan.entry);
    } else if (safeActiveMode && row.status !== 'active') {
      skippedNonActive.push({ entry: plan.entry, row });
    } else {
      matchedUpdates.push({ ...plan, row });
    }
  }

  const modeLabel = `${safeActiveMode ? 'SAFE-ACTIVE ' : ''}${applyMode ? 'APPLY' : 'DRY-RUN'}`;
  console.log(`\n=== PLAN SUMMARY (${modeLabel}) ===`);
  console.log(`Rows matched for DELETE: ${toDelete.length} (${toDelete.map((r) => `${r.id}:${r.clinic_name}`).join(', ') || 'none'})`);
  console.log(`Rows matched for UPDATE: ${matchedUpdates.length}/17 (skipped non-active: ${skippedNonActive.length}, missing: ${missingEntries.length})`);
  for (const s of skippedNonActive) {
    console.log(`  SKIPPED (${s.row.status}): #${String(s.entry.key).padStart(2, '0')} ${s.row.clinic_name} (${s.row.email || 'no email'})`);
  }
  for (const m of missingEntries) {
    console.warn(`  MISSING MATCH: #${m.key} ${m.clinicName}`);
  }

  for (const item of matchedUpdates) {
    const { entry, row, s1Words } = item;
    console.log(
      `  #${String(entry.key).padStart(2, '0')} ${entry.clinicName.padEnd(44)} | id=${row.id} | email=${safeActiveMode ? row.email : entry.email === null ? 'NULL (Missing Email)' : entry.email} | status=${row.status} | step=${row.current_step} | s1Words=${s1Words}`
    );
  }

  if (!applyMode) {
    console.log('\nDry-run complete. No database rows modified. Pass --apply after checkpoint confirmation to commit.');
    return;
  }

  // Backup snapshot of touched rows before mutating
  const backupDir = path.join(process.cwd(), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `audited_prospects_backup_${Date.now()}.json`);
  fs.writeFileSync(
    backupFile,
    JSON.stringify({ mode: modeLabel, deletedCandidates: toDelete, updatedBefore: matchedUpdates.map((m) => m.row) }, null, 2),
    'utf8'
  );
  console.log(`\nSaved pre-mutation backup: ${backupFile}`);

  for (const delRow of toDelete) {
    const delRes = await supabaseReq(`/prospects?id=eq.${encodeURIComponent(delRow.id)}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=representation' },
    });
    if (!delRes.ok) {
      throw new Error(`Failed deleting ${delRow.id} (${delRow.clinic_name}): HTTP ${delRes.status} ${JSON.stringify(delRes.data)}`);
    }
    console.log(`Deleted row ${delRow.id} (${delRow.clinic_name} / ${delRow.email})`);
  }

  for (const item of matchedUpdates) {
    const { entry, row } = item;
    const profile = getTradeProfile(entry.niche);
    let patch;
    if (safeActiveMode) {
      // Only repair clinic_name typos, niche/treatment accuracy, and verified Brief (leaving email_stages, status, email, owner, current_step intact)
      patch = {
        clinic_name: entry.clinicName,
        niche: entry.niche,
        treatment: profile.defaultService,
        specific_observation: entry.brief,
      };
    } else {
      const stages = buildAuditedProspectStages(entry, row.qual_breakdown?.email_stages || {});
      const qb = withUpdatedStagesInQualBreakdown(row.qual_breakdown, stages);
      patch = {
        clinic_name: entry.clinicName,
        doctor_name: entry.owner,
        email: entry.email,
        niche: entry.niche,
        treatment: profile.defaultService,
        specific_observation: entry.brief,
        status: 'pending',
        current_step: 0,
        next_due_at: null,
        qual_breakdown: qb,
        original_subject: entry.s1Subject,
        harvey_draft: null,
      };
    }
    const updRes = await supabaseReq(`/prospects?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
    });
    if (!updRes.ok) {
      throw new Error(`Failed updating #${entry.key} ${entry.clinicName} (${row.id}): HTTP ${updRes.status} ${JSON.stringify(updRes.data)}`);
    }
    console.log(`Updated #${entry.key} ${entry.clinicName} (${row.id}) cleanly.`);
  }

  console.log('\nApplied audited cleanups successfully.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[fix_audited_prospects] ERROR:', err.message);
    process.exit(1);
  });
}
