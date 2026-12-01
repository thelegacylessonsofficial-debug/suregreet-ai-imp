import { DateTime } from 'luxon';

export const IST_ZONE = 'Asia/Kolkata';
export const EST_ZONE = 'America/New_York';
export const DEFAULT_PLAYBOOK_START = process.env.FB_PLAYBOOK_START_DATE || '2026-12-02';

/**
 * Exact scheduled posts & hooks from the 30-Day HVAC Facebook Community Playbook.
 */
export const SCHEDULED_POSTS = {
  11: {
    pillar: 'Money Math (30%)',
    hook: 'One missed call in December is a no-heat customer calling your competitor.',
    placement: 'Tier 1 Group (Rewritten per group, zero links)',
    body: [
      'One missed call in December is a no-heat customer who just called your competitor.',
      'Quick math for your shop: Missed calls per week x % real jobs x avg ticket x 52.',
      'Example: 10 x 50% x $450 x 52 = $117,000 a year. A truck and a tech, gone.',
      'How many calls do you think you miss in a week? Guess first, then check your log.',
    ].join('\n\n'),
  },
  12: {
    pillar: 'Operations Tips (30%)',
    hook: '5 questions to ask on every no-heat call.',
    placement: 'Tier 1 Group (Steal-this checklist)',
    body: [
      '5 questions I would ask on every no-heat call (steal this):',
      '1. Is anyone in the home elderly, an infant, or medically dependent?',
      '2. Do you smell gas? If yes, leave the house and call the gas company or 911 first.',
      '3. Is the thermostat blank, or calling for heat with nothing happening?',
      '4. Any recent filter change or tripped breaker?',
      '5. Best number, address, and when will someone be home?',
      'What question do you wish your CSRs always asked?',
    ].join('\n\n'),
  },
  13: {
    pillar: 'Data & Polls (25%)',
    hook: 'After 6 PM, a customer calls with no heat. Who picks up?',
    placement: 'Group Poll feature or comment letter A-E',
    body: [
      'After 6 PM, a homeowner calls with no heat. What happens at your shop?',
      'A) Owner answers  B) On-call tech  C) Answering service  D) Voicemail  E) Something else',
      'No judgment, collecting real numbers for a write-up. Drop your letter below.',
    ].join('\n\n'),
  },
  14: {
    pillar: 'Stories & Honest Opinions (15%)',
    hook: 'Voicemail is where jobs go to die.',
    placement: 'Tier 1 Group',
    body: [
      'Voicemail is where jobs go to die.',
      'Most homeowners with a broken furnace will not leave a message. They call the next name on Google.',
      '[Insert 1 specific observation you heard during your 40 after-hours study calls.]',
      'What is one thing you changed that fixed your missed calls?',
    ].join('\n\n'),
  },
  18: {
    pillar: 'Data & Experiments (25%)',
    hook: 'I called 40 HVAC companies after hours. Here is what happened.',
    placement: 'Tier 1 Group (Part 1 - Zero shop names)',
    body: [
      'I called 40 HVAC companies after hours. [X] answered live.',
      '[Y] went to voicemail. [Z] had a full or missing voicemail. [N] called back within an hour.',
      'No names, no shaming. Tomorrow: what the ones who answered had in common.',
      'Where do you think your shop would land?',
    ].join('\n\n'),
  },
  19: {
    pillar: 'Data & Experiments (25%)',
    hook: 'What the [X] shops that answered had in common.',
    placement: 'Tier 1 Group (Part 2)',
    body: [
      'What the [X] HVAC shops that answered after hours had in common:',
      '1. [Real finding from your study]',
      '2. [Real finding from your study]',
      '3. [Real finding from your study]',
      'None of them needed fancy tech. Which of these do you already do?',
    ].join('\n\n'),
  },
  21: {
    pillar: 'Stories & Honest Opinions (15%)',
    hook: '7 questions to ask ANY AI receptionist vendor, including me.',
    placement: 'Tier 1 Group (Buyer Checklist)',
    body: [
      '7 questions to ask ANY AI receptionist vendor, including me:',
      '1. Can I hear real, unscripted call recordings? 2. What happens when it fails?',
      '3. Does it separate gas-smell safety from routine calls? 4. Which software (ServiceTitan/HCP/Jobber) does it write into?',
      '5. Who owns recordings? 6. Overages at my volume? 7. Contract/cancel terms?',
      'What question would you add?',
    ].join('\n\n'),
  },
  23: {
    pillar: 'Proof & Demo Line (Promo/Page ONLY)',
    hook: 'Try to break an HVAC phone agent. Comment TEST for the number.',
    placement: 'OWN PAGE OR PROMO THREAD ONLY (Never strict groups!)',
    body: [
      'Try to break an HVAC phone agent.',
      'Curious how a trained dispatcher AI handles a no-heat call? Comment TEST and I will DM the Demo Line.',
      'Try to stump it, get angry at it, ask for something weird. Tell me where it fails.',
    ].join('\n\n'),
  },
  25: {
    pillar: 'Honest Limits (15%)',
    hook: 'When you should NOT buy an AI receptionist.',
    placement: 'Tier 1 Group',
    body: [
      'When you should NOT buy an AI receptionist:',
      '- You get under [X] calls a week. - Most calls need complex quotes or judgment. - You already answer within 2 rings.',
      'It is a coverage tool, not magic. Where is your biggest gap: nights, weekends, or lunch rush?',
    ].join('\n\n'),
  },
  26: {
    pillar: 'Real Pilot Learnings (If Real)',
    hook: 'What I learned running an HVAC phone pilot.',
    placement: 'Tier 1 Group (ONLY post if based on a real test/pilot)',
    body: [
      'What I learned testing phone handling with an HVAC shop (no names):',
      '[1 surprising finding, 1 thing that broke, 1 thing that worked].',
      'What would you need to see before trusting a phone system with your customers?',
    ].join('\n\n'),
  },
  27: {
    pillar: 'Data Recap (25%)',
    hook: 'Results from the after-hours HVAC poll.',
    placement: 'Tier 1 Group (Poll Follow-Up)',
    body: [
      'Results from our after-hours no-heat poll: [Insert % breakdown from Day 13].',
      'The biggest surprise: [Real insight from owner replies].',
      'What stood out to you?',
    ].join('\n\n'),
  },
  29: {
    pillar: 'Seasonal Prep (30%)',
    hook: 'Spring tune-up season is close. Three ways owners lose calls.',
    placement: 'Tier 1 Group',
    body: [
      'Spring tune-up and maintenance agreement season comes fast.',
      'Three ways shops lose booked tune-ups: busy signals, voicemail, and "call me back later."',
      'Which one hurts your dispatch board the most?',
    ].join('\n\n'),
  },
};

export const REMINDER_SLOTS = [
  { id: 'morning_briefing', hour: 7, minute: 30, days: 'daily', label: '07:30 AM IST' },
  { id: 'weekend_study_calls', hour: 8, minute: 30, days: 'weekend', label: '08:30 AM IST (US Fri/Sat Night)' },
  { id: 'block1_scan_post_call', hour: 17, minute: 0, days: 'daily', label: '05:00 PM IST (06:30 AM EST)' },
  { id: 'block2_comments_and_email', hour: 19, minute: 0, days: 'daily', label: '07:00 PM IST (08:30 AM EST)' },
  { id: 'block3_dms_and_demo', hour: 21, minute: 30, days: 'daily', label: '09:30 PM IST (11:00 AM EST)' },
  { id: 'eod_lockin', hour: 23, minute: 0, days: 'daily', label: '11:00 PM IST (12:30 PM EST)' },
];

/**
 * Computes current Playbook Day Number (1-30) in IST.
 */
export function getPlaybookDayNumber(nowIST = DateTime.now().setZone(IST_ZONE), startDateStr = DEFAULT_PLAYBOOK_START) {
  const start = DateTime.fromISO(startDateStr, { zone: IST_ZONE }).startOf('day');
  const today = nowIST.setZone(IST_ZONE).startOf('day');
  if (!start.isValid) return 1;
  const diffDays = Math.floor(today.diff(start, 'days').days);
  if (diffDays < 0) return 1;
  if (diffDays >= 30) return 30;
  return diffDays + 1;
}

/**
 * Returns the asset-building objective for a given playbook day (1-30).
 */
export function getAssetMilestoneForDay(day) {
  if (day <= 2) {
    return 'Profile/Page bio + Featured link + 2nd Admin setup. Tier 5-8 FB groups & make Study Calls 1-10 (human caller only, no AI!).';
  }
  if (day <= 5) {
    return 'Complete Study Calls 11-25 across weekday eve/early AM. Draft Asset #2 (Missed-Call Math formula graphic).';
  }
  if (day <= 10) {
    return 'Finish Study Calls 26-40 + build Asset #3 LIVE HVAC Retell Demo Line (gas smell, no-heat, ServiceTitan flow + recording notice).';
  }
  if (day <= 17) {
    return 'Stress-test your HVAC Demo Line on all 5 angry/emergency scenarios & prep Part 1/2/3 Call Study numbers.';
  }
  if (day <= 24) {
    return 'Publish anonymized 40-Shop Study, Honest Checklist & Demo Challenge (Page/Promo only). Track every TEST caller.';
  }
  return 'Define exact Risk-Free Pilot (7-14 days) & launch $5-$10/day Click-to-Messenger Ads on best-performing organic post.';
}

/**
 * Returns the full Day Specification for Day 1..30.
 */
export function getPlaybookDaySpec(dayNumber = 1) {
  const day = Math.max(1, Math.min(30, Number(dayNumber) || 1));
  const week = day <= 10 ? (day <= 7 ? 1 : 2) : day <= 17 ? 2 : day <= 24 ? 3 : 4;
  const postAllowed = day >= 11;
  const scheduledPost = SCHEDULED_POSTS[day] || null;

  let phase = 'Days 1-10: Warm-Up (Comments Only)';
  if (day >= 11 && day <= 17) phase = 'Week 2 (Days 11-17): Teach';
  else if (day >= 18 && day <= 24) phase = 'Week 3 (Days 18-24): Prove';
  else if (day >= 25) phase = 'Week 4 (Days 25-30): Deepen & Warm Ads';

  let postDirective = 'NO GROUP POSTS TODAY (Warm-up rule: Days 1-10 comments only!).';
  if (postAllowed && scheduledPost) {
    postDirective = `Post "${scheduledPost.hook}" (${scheduledPost.placement}). Zero links, zero pitching.`;
  } else if (postAllowed) {
    postDirective = day >= 28
      ? 'Check $5-$10/day Click-to-Messenger Ad audience + reply to every comment within 1 hr.'
      : 'No duplicate posts: reply deeply to yesterday\'s thread or share 1 custom HVAC dispatch tip/poll in 1 Tier 1 group.';
  }

  return {
    day,
    week,
    phase,
    postAllowed,
    scheduledPost,
    postDirective,
    commentTarget: '10-15 A.A.A. comments (25-60 words, <2hr posts with 0-10 comments, NEVER copy-paste)',
    assetMilestone: getAssetMilestoneForDay(day),
    directRga: 'Activate/follow up 5-10 qualified HVAC shops from Supabase CRM & log Study Calls so December revenue is not delayed 30 days.',
  };
}

/**
 * Determines if any reminder slot is currently due within a catch-up window (minutes).
 */
export function findDueReminderSlot(nowIST = DateTime.now().setZone(IST_ZONE), catchupWindowMinutes = 25) {
  const dt = nowIST.setZone(IST_ZONE);
  const isWeekend = dt.weekday === 6 || dt.weekday === 7;
  const nowMinutes = dt.hour * 60 + dt.minute;

  for (const slot of REMINDER_SLOTS) {
    if (slot.days === 'weekend' && !isWeekend) continue;
    const slotMinutes = slot.hour * 60 + slot.minute;
    const elapsed = nowMinutes - slotMinutes;
    if (elapsed >= 0 && elapsed < catchupWindowMinutes) {
      return slot;
    }
  }
  return null;
}

/**
 * Builds crisp, no-fluff Markdown reminder copy for a specific IST time window.
 */
export function formatSlotReminder(slotId, nowIST = DateTime.now().setZone(IST_ZONE), stats = {}) {
  const dt = nowIST.setZone(IST_ZONE);
  const est = dt.setZone(EST_ZONE);
  const dayNum = getPlaybookDayNumber(dt);
  const spec = getPlaybookDaySpec(dayNum);
  const isSunday = dt.weekday === 7;
  const isWeekend = dt.weekday === 6 || isSunday;

  const totalLeads = stats.totalLeads ?? 0;
  const hvacWithPhone = stats.hvacWithPhone ?? 0;
  const emailsSent = stats.emailsSent ?? 0;
  const studyPreviewNote = hvacWithPhone > 0
    ? `(${hvacWithPhone} HVAC numbers already waiting in Supabase — tap /study for 5 numbers!)`
    : '(Pull numbers from Google Maps across 4-5 US time zones)';

  switch (slotId) {
    case 'morning_briefing':
      return (
        `🧭 *HVAC PLAYBOOK DAY ${dayNum}/30 — MORNING BRIEFING*\n` +
        `🕒 ${dt.toFormat('ccc, LLL dd • hh:mm a')} IST (${est.toFormat('hh:mm a')} EST)\n` +
        `📌 *Phase*: ${spec.phase}\n\n` +
        `🎯 *TODAY'S 3 EXECUTION TARGETS:*\n` +
        `1. 💬 *FB Comments (60m max later)*: ${spec.commentTarget}\n` +
        `2. 🛠️ *Asset Build*: ${spec.assetMilestone}\n` +
        `3. 💰 *Direct RGA (No Waiting 30 Days)*: ${emailsSent === 0 && totalLeads > 0 ? `WARNING: ${totalLeads} leads in Supabase have 0 emails sent! Fix dispatch at 7 PM IST.` : spec.directRga}\n\n` +
        (isWeekend
          ? `🔥 *WEEKEND STUDY BONUS*: It is Friday/Saturday night in the US right now! Place 5-10 After-Hours Call Study calls BEFORE 10 AM IST.`
          : `📚 School/deep focus block now. Do NOT touch Facebook groups until *5:00 PM IST*. Tap /fb anytime.`)
      );

    case 'weekend_study_calls':
      return (
        `📞 *WEEKEND AFTER-HOURS CALL STUDY WINDOW*\n` +
        `🇺🇸 US Time: ${est.toFormat('ccc hh:mm a')} EST (Shops closed!)\n\n` +
        `Knock out *10 Study Calls* right now as a polite human asking for repair availability ${studyPreviewNote}.\n\n` +
        `📝 *Log for each call*:\n` +
        `• Answered Live / Voicemail / Full VM\n` +
        `• Tone & Callback time (<1h / Same day / Never)\n` +
        `• NEVER use AI voices to call & NEVER publish shop names.\n\n` +
        `Tap \`/study\` to pull 5 live HVAC phone numbers from your CRM right now!`
      );

    case 'block1_scan_post_call':
      return (
        `⚡ *5:00 PM IST SPRINT — FB BLOCK 1 + EARLY AM STUDY CALLS*\n` +
        `🇺🇸 US Time: ${est.toFormat('hh:mm a')} EST (Owners up before dispatch!)\n\n` +
        `*25-MIN ACTION CHECKLIST (Day ${dayNum}/30):*\n` +
        `1. 🔍 *10m Scan*: Open Tier 1 HVAC groups. Pick posts *<2 hrs old* with *0-10 comments* (no-heat chaos, CSR pain, ServiceTitan/HCP).\n` +
        `2. ✍️ *10m Comment (A.A.A.)*: Write *5-7 comments* (25-60 words, numbers > adjectives, end with 1 question). ZERO links.\n` +
        `3. 📣 *Post Status*: ${spec.postDirective}\n` +
        `4. 📞 *5-Min Bonus*: Call 3-5 HVAC lines pre-7:30 AM EST for your 40-Call Study ${studyPreviewNote}.\n\n` +
        `Need comment help? Tap \`/aaa\` on Telegram.`
      );

    case 'block2_comments_and_email':
      return (
        `🚀 *7:00 PM IST — FB BLOCK 2 + COLD OUTREACH GATE*\n` +
        `🇺🇸 US Time: ${est.toFormat('hh:mm a')} EST (US outreach window opens at 9:00 AM EST!)\n\n` +
        `*1. FB Community Block (20 Mins):*\n` +
        `• Reply to every comment on your posts within 1 hr.\n` +
        `• Finish remaining *5-8 A.A.A. comments* (hit 10-15 total today).\n` +
        `• Watch DM triggers: anyone sharing numbers or asking "how?" -> tap \`/dm\`.\n\n` +
        `*2. REALITY ALARM (Zero-Excuse Revenue Check):*\n` +
        `• Supabase Queue: *${totalLeads} leads* | Emails Sent: *${emailsSent}*\n` +
        (emailsSent === 0
          ? `🚨 *0 emails sent!* Activate 10-15 HVAC prospects in \`/outreach/prospects?key=suregreet2026!\` before 7:30 PM IST so tomorrow isn't another $0 day!`
          : `✅ Keep active outreach running alongside FB warm-up!`)
      );

    case 'block3_dms_and_demo':
      return (
        `💬 *9:30 PM IST — INBOUND DMs + ASSET #3 DEMO LINE CHECK*\n` +
        `🇺🇸 US Time: ${est.toFormat('hh:mm a')} EST\n\n` +
        `1. 📩 *10m DM Check*: Answer any inbound FB DMs *within minutes* (ask daily call volume & scheduling software BEFORE quoting price — tap \`/dm\`).\n` +
        `2. 📊 *Tracking Sheet*: Log stage updates in \`leads/fb_groups_and_study_tracker.md\`.\n` +
        `3. 🎙️ *Asset Check (Day ${dayNum})*: ${spec.assetMilestone}\n\n` +
        `🛑 *60-MIN CAP ENFORCED*: Close Facebook Groups after this block!`
      );

    case 'eod_lockin':
    default:
      return (
        `🌙 *11:00 PM IST — EOD ACCOUNTABILITY AUDIT (Day ${dayNum}/30)*\n\n` +
        `Reply right now with your 4 exact numbers (No estimates, raw facts):\n` +
        `1. 💬 FB A.A.A. Comments Written: \`_/15\`\n` +
        `2. 📞 40-Call Study Total Done: \`_/40\`\n` +
        `3. 📩 Inbound DMs / Replies Started: \`_\`\n` +
        `4. 📧 Direct HVAC Calls/Emails Sent: \`_\` (CRM Dispatches: ${emailsSent})\n\n` +
        (isSunday
          ? `📋 *SUNDAY WEEKLY REVIEW (Mandatory 5 Questions):*\n` +
            `• Which posts got 15+ comments?\n` +
            `• Which groups produced DMs (Promote -> Tier 1)?\n` +
            `• Which groups got zero action in 3 weeks (Drop -> Tier 3)?\n` +
            `• Top 3 owner objections (turn each into a post!)?\n` +
            `• Any removed post or admin warning? Review rule now.`
          : `Zero fake work tomorrow. Lock in your numbers and sleep.`)
      );
  }
}

export function formatPlaybookDayReply(nowIST = DateTime.now().setZone(IST_ZONE)) {
  const day = getPlaybookDayNumber(nowIST);
  const spec = getPlaybookDaySpec(day);
  let msg =
    `📅 *HVAC FB PLAYBOOK — DAY ${day} OF 30*\n` +
    `📌 *Phase*: ${spec.phase}\n\n` +
    `💬 *Daily Comments*: ${spec.commentTarget}\n` +
    `📣 *Today's Post Rule*: ${spec.postDirective}\n` +
    `🛠️ *Asset Focus*: ${spec.assetMilestone}\n` +
    `💰 *Direct Revenue Guardrail*: ${spec.directRga}\n`;

  if (spec.scheduledPost) {
    msg +=
      `\n📝 *EXACT SCHEDULED POST (${spec.scheduledPost.pillar}):*\n` +
      `Placement: _${spec.scheduledPost.placement}_\n\n` +
      `${spec.scheduledPost.body}\n`;
  }
  return msg;
}

export function formatCommentPlaybookReply() {
  return (
    `💬 *A.A.A. COMMENT FORMULA (25-60 Words)*\n` +
    `1. *Agree* with a specific detail\n` +
    `2. *Add* one concrete number or HVAC detail\n` +
    `3. *Ask* one real question (gets replies!)\n\n` +
    `🔥 *Speak HVAC*: no-heat, no-cool, short cycling, tonnage, heat pump defrost, maintenance agreements, dispatch, CSR, ServiceTitan/HCP/Jobber.\n` +
    `🚫 *Ban*: game-changer, revolutionize, cutting-edge, seamless, unlock, "AI-powered solution", links, "DM me".\n\n` +
    `*Fast Templates:*\n` +
    `• *After-hours*: "The biggest leak I see is 7-9 PM when homeowners are home and calling. What does your call volume look like at night?"\n` +
    `• *Missed calls*: "Usually a coverage problem, not a people problem. Check your phone log by hour — missed calls cluster in 2-3 hours. Which hours hurt you?"\n` +
    `• *Competitor AI*: "Congrats on the launch. Ask to hear real unscripted recordings and ask what happens when it fails. Those 2 separate demos from real systems."\n` +
    `• *Skeptic*: "Better question: would customers rather reach an AI at 9 PM or voicemail? Ever checked how many night callers actually leave a VM?"\n\n` +
    `Paste {Group, Rule, Post Text, Who, Goal} to your AI Co-Founder chat for custom comments anytime!`
  );
}

export function formatDmPlaybookReply() {
  return (
    `📩 *HVAC FB DM & OBJECTION SCRIPTS*\n\n` +
    `1️⃣ *First Reply (Within Minutes)*:\n` +
    `"Hey [Name], thanks for reaching out. Quick question so I don't waste your time: roughly how many calls does your shop get a day, and what happens to the ones you can't answer?"\n\n` +
    `2️⃣ *Qualify*:\n` +
    `"Got it. Do you have anyone covering nights and weekends, or does it go to voicemail? And which software do you use for scheduling?"\n\n` +
    `3️⃣ *Offer Audit / Demo Line (Before Price)*:\n` +
    `"Based on what you said, you might be losing around [X] a month in missed calls. Want me to run a free missed-call audit, or call our demo line yourself and try to stump it?"\n\n` +
    `4️⃣ *Follow-Ups*: Day 2 (study stat) • Day 4 (15-min walkthrough) • Day 7 (respectful stop).\n\n` +
    `🛡️ *Objections*: "Robotic" -> Call demo line & judge honestly. "Expensive" -> How many missed calls/wk needed to pay for itself? "Want human" -> Humans during day; AI beats 9 PM voicemail.`
  );
}

export function formatMathReply() {
  return (
    `🧮 *THE MISSED-CALL MATH (Asset #2)*\n\n` +
    `*Formula*:\n` +
    `Missed calls/week x % real jobs x Avg ticket x 52 = Yearly loss\n\n` +
    `*December No-Heat Example*:\n` +
    `\`10 calls/wk x 50% x $450 ticket x 52 = $117,000 / year\`\n` +
    `("That is a truck and a tech, gone, from a phone you already pay for.")\n\n` +
    `Only offer *"Send me your numbers in DM and I will run it for you"* after owners engage or in DMs!`
  );
}
