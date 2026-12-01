import { Router } from 'express';
import { sendTelegram, generateCoFounderReply } from '../services/telegram.js';
import { sendAutomationAlert } from '../services/alertService.js';
import { getLivePipelineSnapshot } from '../services/outreachService.js';

export const telegramRouter = Router();

telegramRouter.post('/', async (req, res) => {
  const data = req.body || {};

  try {
    if (data.message && data.message.text) {
      const incomingText = data.message.text;
      const chatId = String(data.message.chat?.id);

      console.log(`[Telegram Webhook] Message from ${chatId}: "${incomingText}"`);

      // Fetch real-time CRM stats so /tasks, /status, and /study never show stale numbers
      const liveStats = await getLivePipelineSnapshot();
      const reply = generateCoFounderReply(incomingText, liveStats);

      // Send asynchronously without blocking Telegram 200 OK
      sendTelegram(reply, chatId).catch((err) => {
        console.error('[Telegram Webhook] Error replying to chat:', err.message);
      });
    }
  } catch (err) {
    console.error('[Telegram Webhook] Error processing incoming update:', err.message);
    await sendAutomationAlert({
      automationName: 'Telegram 2-Way Bot Webhook',
      action: 'processIncomingMessage',
      error: err,
      payload: data,
      severity: 'HIGH',
    });
  }

  return res.status(200).json({ ok: true });
});
