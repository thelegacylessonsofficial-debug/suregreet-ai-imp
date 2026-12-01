import { DateTime } from 'luxon';

export const COLD_CALL_START_DATE = process.env.COLD_CALL_START_DATE || '2026-11-30';
export const COLD_CALL_GOAL_USD = 5000;
export const COLD_CALL_DEADLINE = '2027-03-30';
export const DAILY_DIAL_TARGET = 19;

export const COLD_CALL_MILESTONES = [
  { date: '2026-12-31', targetUsd: 500, label: 'Dec 31: $500 + 1st meetings + routine locked' },
  { date: '2027-01-31', targetUsd: 1500, label: 'Jan 31: $1,500 cumulative' },
  { date: '2027-02-28', targetUsd: 3000, label: 'Feb 28: $3,000 cumulative' },
  { date: '2027-03-15', targetUsd: 5000, label: 'Mar 15: $5,000 goal hit (2-wk buffer)' },
  { date: '2027-03-30', targetUsd: 5000, label: 'Mar 30: Hard deadline' },
];

export const GOLDEN_WINDOWS_IST = [
  { ist: '06:30 PM - 07:30 PM IST', us: '08:00 AM - 09:00 AM EST', focus: 'US East Coast owners pre-dispatch (zero gatekeepers)' },
  { ist: '07:30 PM - 09:00 PM IST', us: '08:00 AM - 09:30 AM CST', focus: 'Texas/Central Golden Hour (Fulshear, McKinney, Spring, Dallas)' },
  { ist: '09:00 PM - 10:15 PM IST', us: '07:30 AM - 08:45 AM PST', focus: 'US West Coast early-AM + Texas morning callbacks' },
  { ist: 'AVOID 10:30 PM - 11:30 PM IST', us: '12:00 PM - 01:00 PM EST', focus: 'US lunch rush chaos (do not dial)' },
];

/**
 * Computes day progress toward the 120-day ($5,000 by March 30, 2027) cold calling roadmap.
 */
export function getColdCallProgress(nowIST = DateTime.now().setZone('Asia/Kolkata')) {
  const start = DateTime.fromISO(COLD_CALL_START_DATE, { zone: 'Asia/Kolkata' }).startOf('day');
  const deadline = DateTime.fromISO(COLD_CALL_DEADLINE, { zone: 'Asia/Kolkata' }).startOf('day');
  const today = nowIST.setZone('Asia/Kolkata').startOf('day');

  const daysElapsed = Math.max(1, Math.floor(today.diff(start, 'days').days) + 1);
  const daysRemaining = Math.max(0, Math.ceil(deadline.diff(today, 'days').days));

  const nextMilestone = COLD_CALL_MILESTONES.find((m) => DateTime.fromISO(m.date, { zone: 'Asia/Kolkata' }) >= today)
    || COLD_CALL_MILESTONES[COLD_CALL_MILESTONES.length - 1];

  return {
    dayOf120: Math.min(120, daysElapsed),
    daysRemaining,
    dailyDialTarget: DAILY_DIAL_TARGET,
    weeklyRevenuePace: 295,
    nextMilestone,
  };
}

export function formatGoldenWindowReply(liveStats = {}, nowIST = DateTime.now().setZone('Asia/Kolkata')) {
  const prog = getColdCallProgress(nowIST);
  const targets = Array.isArray(liveStats.hvacCallTargets) ? liveStats.hvacCallTargets : [];
  const phoneRows = targets.length > 0
    ? targets.map((t, i) => `${i + 1}. ${t.clinicName} (${t.city}) -> \`${t.phone}\``).join('\n')
    : 'Load 20 HVAC numbers from /outreach/prospects?key=suregreet2026!';

  const windows = GOLDEN_WINDOWS_IST.map((w) => `• *${w.ist}* (${w.us}): ${w.focus}`).join('\n');

  return (
    `📞 *GOLDEN TIME COLD CALL BRIEFING (Day ${prog.dayOf120}/120)*\n` +
    `🎯 *Goal*: $5,000 by Mar 30, 2027 (${prog.daysRemaining}d left | Target: *19-20 dials/day*)\n` +
    `📌 *Next Milestone*: ${prog.nextMilestone.label}\n\n` +
    `⏰ *US GOLDEN HOURS IN IST:*\n${windows}\n\n` +
    `📋 *PRE-CALL 6-CHECK:*\n` +
    `[ ] 10-min pre-flight done   [ ] 20-lead list open\n` +
    `[ ] Screenplay + PBO open    [ ] Micro-goal set (20 dials)\n` +
    `[ ] Peer tone (135 WPM)      [ ] Tracker open (log every dial)\n\n` +
    `🔥 *NEXT HVAC NUMBERS TO DIAL:*\n${phoneRows}\n\n` +
    `Tap \`/script\` for word-for-word screenplay or \`/obj\` for Gap scripts.`
  );
}

export function formatScreenplayReply() {
  return (
    `🎬 *HVAC COLD CALL SCREENPLAY (No Improvising!)*\n\n` +
    `1️⃣ *Status Alignment + PBO* _(Slow, downward pitch, zero hype)_:\n` +
    `"Hey [Name], Archit calling here. I know you are juggling December no-heat calls right now — got 30 seconds if I promise not to hit you with a standard sales pitch?"\n\n` +
    `2️⃣ *Problem Story* _(Wait for yes, then speak)_:\n` +
    `"Appreciate it. I called your night line around 7:45 yesterday to see how emergency lines are holding up and hit voicemail. When a no-heat caller hangs up on voicemail this week, is an on-call tech catching that, or are jobs calling the next truck on Google?"\n\n` +
    `3️⃣ *Sell the Meeting (Soft Logistical Ask — NO "are you interested?")*:\n` +
    `"Gotcha. We built an after-hours HVAC dispatch line trained on no-heat triage and gas safety. Worth a 10-minute look to hear a real call recording — mornings around 8:30 your time or late afternoon cleaner?"\n\n` +
    `🚫 *Avoid 5 Mistakes*: Neediness | Predictability | Pitch-Slapping | Over-Asking | Improvising.`
  );
}

export function formatColdCallGapsReply() {
  return (
    `🧩 *5 COLD CALL GAPS & OBJECTION SCRIPTS*\n\n` +
    `• *"Not interested"*: "Totally fair, didn't expect you to buy on a cold call. Before I go — when a no-heat lead calls at 8 PM tonight, does a live tech pick up or voicemail?"\n` +
    `• *"Send an email"*: "Happy to. So I don't send fluff, is night voicemail or daytime overflow the bigger headache? And is this the best direct email?"\n` +
    `• *Gatekeeper*: Never pitch CSR! "Trying to catch [Owner] briefly on your after-hours line note from last night — is he at his desk or out on calls?"\n` +
    `• *Voicemail*: 0 VMs on Dial #1. On Dial #3 leave 12s curiosity drop: "Archit — called your night line at 7:45 and noticed something. Sent subject '[Company] calls'."\n` +
    `• *Call Audit (Daily)*: Check (1) Slow 135 WPM peer pitch, (2) PBO before pitch, (3) Word-for-word script, (4) Soft time ask.\n` +
    `• *6-Touch Cadence*: Day 0 Call+Email -> Day 2 Call+Audio -> Day 4 Call+Math -> Day 7 Study -> Day 11 Quick SMS/Call -> Day 15 Breakup.`
  );
}

export function formatPreFlightPrepReply(nowIST = DateTime.now().setZone('Asia/Kolkata')) {
  const prog = getColdCallProgress(nowIST);
  return (
    `🧘 *10-MINUTE PRE-FLIGHT DISCIPLINE EXERCISES*\n` +
    `🗓️ *Day ${prog.dayOf120}/120* | Next: *${prog.nextMilestone.label}*\n\n` +
    `*Do these 4 exercises BEFORE dialing (Stop reading after 10 mins!):*\n` +
    `1. *(2m) Mindset Reset*: 10 slow breaths. Say aloud: "Every 'no' pays me toward $5,000. 19 dials/day = 1,600 dials -> 5 clients."\n` +
    `2. *(3m) Vocal Speed Drill*: Read the \`/script\` opener aloud 3 times at *135 WPM* (25% slower). Drop pitch DOWN on final word. Zero caffeine energy.\n` +
    `3. *(2m) List Lock*: Pull 20 Grade-A HVAC numbers (\`/call\` or Supabase). Set phone DND. Micro-goal: 20 dials -> reward break.\n` +
    `4. *(3m) Post-Block Audit*: Replay 1 recorded call and score 4 checkboxes (\`/obj\`).\n\n` +
    `⚠️ Rule #1: *Start before you feel ready. Dialing > Reading.*`
  );
}
