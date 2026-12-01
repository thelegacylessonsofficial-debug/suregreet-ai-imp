import axios from 'axios';
import { DateTime } from 'luxon';
import {
  IST_ZONE,
  getPlaybookDayNumber,
  getPlaybookDaySpec,
  formatPlaybookDayReply,
  formatCommentPlaybookReply,
  formatDmPlaybookReply,
  formatMathReply,
} from './facebookPlaybookService.js';
import {
  formatGoldenWindowReply,
  formatScreenplayReply,
  formatColdCallGapsReply,
  formatPreFlightPrepReply,
} from './coldCallingService.js';

export const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '9139255800:AAEEZYySb6jGEwObsvYroCgc1qjLDR0ufiI';
export const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '7076170210';

/** Escapes Markdown v1 metacharacters in dynamic DB strings so Telegram parsing stays intact. */
function cleanMd(str) {
  return String(str || '').replace(/([*_`\[])/g, '');
}

export async function sendTelegram(text, chatId = TELEGRAM_CHAT_ID) {
  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  try {
    const res = await axios.post(url, {
      chat_id: chatId,
      text: text,
      parse_mode: 'Markdown',
    });
    return res.data;
  } catch (err) {
    console.error('[Telegram Markdown] Send error, retrying plain text fallback:', err.response?.data || err.message);
    try {
      const fb = await axios.post(url, {
        chat_id: chatId,
        text: text.replace(/[*_`]/g, ''),
      });
      return fb.data;
    } catch (fbErr) {
      console.error('[Telegram Fallback] Send error:', fbErr.response?.data || fbErr.message);
      return null;
    }
  }
}

export async function sendTelegramHtml(html, chatId = TELEGRAM_CHAT_ID) {
  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  try {
    const res = await axios.post(url, {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
    });
    return res.data;
  } catch (err) {
    console.error('[Telegram HTML] Send error:', err.response?.data || err.message);
    // Fallback: strip tags and send as plain text
    try {
      const stripped = html.replace(/<[^>]*>?/gm, '');
      const fb = await axios.post(url, {
        chat_id: chatId,
        text: stripped,
      });
      return fb.data;
    } catch (fbErr) {
      console.error('[Telegram Fallback] Send error:', fbErr.response?.data || fbErr.message);
      return null;
    }
  }
}

export function generateCoFounderReply(userText, liveStats = {}, nowIST = DateTime.now().setZone(IST_ZONE)) {
  const textLower = (userText || '').trim().toLowerCase();
  const dayNum = getPlaybookDayNumber(nowIST);
  const spec = getPlaybookDaySpec(dayNum);

  const totalLeads = liveStats.totalLeads ?? 0;
  const hvacLeads = liveStats.hvacLeads ?? 0;
  const hvacWithPhone = liveStats.hvacWithPhone ?? 0;
  const emailsSent = liveStats.emailsSent ?? 0;
  const repliedLeads = liveStats.repliedLeads ?? 0;
  const bookedLeads = liveStats.bookedLeads ?? 0;
  const studyTargets = Array.isArray(liveStats.hvacCallTargets) ? liveStats.hvacCallTargets : [];

  if (textLower.includes('/start') || textLower === 'hello' || textLower === 'hi' || textLower === 'hey') {
    return (
      `🔥 *SureGreet AI Co-Founder Online (Day ${dayNum}/30)*\n\n` +
      `Hey Archit. Zero fluff — here are your live commands:\n\n` +
      `👉 \`/tasks\` — Today's Top 3 RGAs (Dials + Emails + FB)\n` +
      `👉 \`/call\` — US Golden Hours (IST) & live HVAC numbers\n` +
      `👉 \`/script\` — Word-for-word PBO cold call screenplay\n` +
      `👉 \`/obj\` — Gap scripts (objections, gatekeeper, VM, audit)\n` +
      `👉 \`/prep\` — 10-min pre-flight discipline exercises\n` +
      `👉 \`/fb\` — Today's HVAC FB Playbook (Day ${dayNum})\n` +
      `👉 \`/aaa\` | \`/study\` | \`/dm\` | \`/math\` | \`/status\`\n\n` +
      `What are you shipping right now?`
    );
  }

  if (textLower.includes('/call') || textLower.includes('/golden') || textLower.includes('/dial') || textLower.includes('golden')) {
    return formatGoldenWindowReply(liveStats, nowIST);
  }

  if (textLower.includes('/script') || textLower.includes('/pbo') || textLower.includes('screenplay')) {
    return formatScreenplayReply();
  }

  if (textLower.includes('/obj') || textLower.includes('/gap')) {
    return formatColdCallGapsReply();
  }

  if (textLower.includes('/prep') || textLower.includes('/drill') || textLower.includes('exercise')) {
    return formatPreFlightPrepReply(nowIST);
  }

  if (textLower.includes('/fb') || textLower.includes('/day') || textLower.includes('/today') || textLower.includes('facebook') || textLower.includes('playbook')) {
    return formatPlaybookDayReply(nowIST);
  }

  if (textLower.includes('/aaa') || textLower.includes('/comment')) {
    return formatCommentPlaybookReply();
  }

  if (textLower.includes('/dm') || textLower.includes('objection')) {
    return formatDmPlaybookReply();
  }

  if (textLower.includes('/math') || textLower.includes('formula')) {
    return formatMathReply();
  }

  if (textLower.includes('/study') || textLower.includes('call study') || textLower.includes('40')) {
    const numLines = studyTargets.length > 0
      ? studyTargets.map((t, i) => `${i + 1}. *${cleanMd(t.clinicName)}* (${cleanMd(t.city)}) -> \`${cleanMd(t.phone)}\``).join('\n')
      : 'Pull 40 HVAC companies from Google Maps across 4-5 US time zones.';

    return (
      `📞 *ASSET #1: 40-SHOP AFTER-HOURS CALL STUDY*\n` +
      `*Best IST Windows*: 5:00-7:00 PM IST (early US AM) or Sat/Sun 7:00-9:30 AM IST (US Fri/Sat night).\n` +
      `*Rules*: Call as a polite human asking repair availability. NEVER use AI voices. NEVER publish names.\n\n` +
      `🔥 *${hvacWithPhone} HVAC Numbers Ready in Supabase:*\n` +
      `${numLines}\n\n` +
      `Log: Live Answer / VM / Full VM / Tone / Callback time (<1h, Same day, Never).`
    );
  }

  if (
    textLower.includes('/tasks') ||
    textLower.includes('/task') ||
    textLower.includes('task') ||
    textLower.includes('todo') ||
    textLower.includes('to-do') ||
    textLower.includes('to do') ||
    textLower.includes('#imp') ||
    textLower.includes('imp')
  ) {
    return (
      `🎯 *SUREGREET AI DAY ${dayNum}/30 EXECUTION BOARD*\n` +
      `💰 *Goal*: $5,000 by Mar 30, 2027 (Dec 31 Milestone: $500)\n\n` +
      `1. 📞 *Cold Calls (Golden Hours 6:30-10:15 PM IST)*:\n` +
      `• Place *19-20 dials* using \`/script\` (same screenplay, slow peer pitch, soft ask). Tap \`/call\` for ${hvacWithPhone} HVAC numbers!\n\n` +
      `2. 📧 *Direct Email Queue (CRM: ${totalLeads} leads | ${emailsSent} sent)*:\n` +
      `${emailsSent === 0 ? '🚨 Activate HVAC prospects in /outreach/prospects?key=suregreet2026! & send Touch 1 after each dial.' : 'Keep Touch 2-6 follow-ups running (deals die after the call!).'}\n\n` +
      `3. 💬 *FB Groups (60m MAX Cap — Day ${dayNum})*:\n` +
      `• ${spec.commentTarget}\n` +
      `• ${spec.postDirective}\n\n` +
      `Tap \`/prep\` before dialing or \`/fb\` for Day ${dayNum} details.`
    );
  }

  if (textLower.includes('/status') || textLower.includes('status')) {
    return (
      `📊 *SUREGREET AI LIVE TELEMETRY*\n\n` +
      `• *Playbook Progress*: Day ${dayNum} of 30 (${spec.phase})\n` +
      `• *Supabase Total Leads*: ${totalLeads} (${hvacLeads} HVAC / ${hvacWithPhone} w/ phone)\n` +
      `• *Cold Emails Sent*: ${emailsSent}\n` +
      `• *Prospect Replies*: ${repliedLeads}\n` +
      `• *Meetings Booked*: ${bookedLeads}\n\n` +
      (emailsSent === 0
        ? `⚠️ *Reality Check*: 0 dispatches = $0 MRR. Do NOT spend 30 days hiding inside Facebook comments while ${hvacLeads} qualified HVAC leads sit uncontacted.`
        : `Keep executing both direct outreach and 60m/day FB authority.`)
    );
  }

  if (textLower.includes('/roadmap') || textLower.includes('roadmap')) {
    return (
      `🗺️ *30-DAY HVAC EXECUTION ROADMAP*\n\n` +
      `• *Days 1-10*: 10-15 A.A.A. comments/day (0 posts), finish 40-Call Study, switch Retell to live HVAC Demo Line, activate Supabase HVAC leads.\n` +
      `• *Days 11-17 (Week 2)*: Teach posts (Money math $117k/yr, 5 No-heat triage Qs, Poll, Voicemail story).\n` +
      `• *Days 18-24 (Week 3)*: Prove posts (40-Call Study results, Buyer Checklist, Stump-the-Agent TEST line).\n` +
      `• *Days 25-30 (Week 4)*: Honest limits, Pilot story, $5-10/day Click-to-Messenger Ads.`
    );
  }

  if (textLower.includes('/audit') || textLower.includes('script')) {
    return formatDmPlaybookReply();
  }

  return (
    `⚡ *Co-Founder Logged*: "${cleanMd(userText).slice(0, 120)}"\n\n` +
    `Playbook Day *${dayNum}/30* is active. Commands: \`/tasks\`, \`/fb\`, \`/aaa\`, \`/study\`, \`/dm\`, \`/math\`, \`/status\`.`
  );
}

export async function setTelegramWebhook(renderUrl) {
  const webhookUrl = `${renderUrl.replace(/\/+$/, '')}/webhook/telegram`;
  const apiUrl = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook?url=${encodeURIComponent(webhookUrl)}`;
  try {
    const res = await axios.get(apiUrl);
    console.log('[Telegram] Webhook set response:', res.data);
    return res.data;
  } catch (err) {
    console.error('[Telegram] Error setting webhook:', err.response?.data || err.message);
    return null;
  }
}
