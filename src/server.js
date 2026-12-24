import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { config } from './config.js';
import { calcomRouter } from './routes/calcomWebhook.js';
import { calendarFirstRouter } from './routes/calendarFirstBooking.js';
import { retellRouter } from './routes/retellWebhook.js';
import { retellToolRouter } from './routes/retellToolWebhook.js';
import { leadCallbackRouter } from './routes/leadCallbackWebhook.js';
import { telegramRouter } from './routes/telegramWebhook.js';
import { outreachRouter } from './routes/outreachRoutes.js';
import { scraperRouter } from './routes/scraperRoutes.js';
import { inboxRouter } from './routes/inboxWebhook.js';
import adAnalyzerRouter from './routes/adAnalyzer.js';
import { initReminderCron, runDailyReminders, runHourlyOneHourReminders } from './cron/reminderCron.js';
import { initAccountabilityCron, runAccountabilityTick } from './cron/accountabilityCron.js';
import { initOutreachCron, runOutreachQueueWorker } from './cron/outreachCron.js';
import { setTelegramWebhook, sendTelegram } from './services/telegram.js';
import { sendAutomationAlert, getRecentAlerts } from './services/alertService.js';
import { requireAdminAuth } from './middleware/auth.js';
import { getPlaybookDayNumber, getPlaybookDaySpec, REMINDER_SLOTS, IST_ZONE } from './services/facebookPlaybookService.js';
import { DateTime } from 'luxon';

const app = express();

// Middleware
app.use(
  cors({
    origin: '*',
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Protect standalone Ad Intelligence HTML before static serving
const adIntelHtmlPath = path.join(process.cwd(), 'public', 'ad-intel.html');
const sendAdIntelPage = (_req, res) => {
  if (fs.existsSync(adIntelHtmlPath)) {
    return res.sendFile(adIntelHtmlPath);
  }
  return res.status(404).send('ad-intel.html not found');
};
app.get(['/ad-intel', '/ad-intel.html'], requireAdminAuth, sendAdIntelPage);

app.use(express.static('public'));

// Live Agency & Demo Endpoints
app.get('/agency', (req, res) => {
  const filePath = path.join(process.cwd(), 'public', 'index.html');
  if (fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  return res.status(200).send('<!DOCTYPE html><html><head><title>SureGreet AI</title></head><body><h1>SureGreet AI Agency Portal</h1></body></html>');
});

app.get('/demo-medspa', (req, res) => {
  const filePath = path.join(process.cwd(), 'public', 'demo-medspa.html');
  if (fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  return res.status(200).send('<!DOCTYPE html><html><head><title>MedSpa Voice Demo</title></head><body><h1>SureGreet AI MedSpa Demo Simulator</h1></body></html>');
});

// Healthcheck
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    agency: 'SureGreet AI',
    bot: '@SureGreetaiArchit_bot',
    time: new Date().toISOString(),
    endpoints: [
      'GET /calls',
      'POST /calls/log-outbound',
      'POST /webhook/calendar-first-booking',
      'POST /api/booking/calendar-first',
      'POST /webhook/calcom-booking-webhook',
      'POST /webhook/retell-post-call-webhook',
      'POST /webhook/retell-tool-call',
      'POST /webhook/suregreet-lead-callback',
      'POST /webhook/telegram',
      'POST /webhook/inbox-reply',
      'POST /webhook/inbox-reply/test-triage',
      'GET /inbox/dashboard',
      'GET /outreach/prospects',
      'GET /outreach/automation',
      'POST /outreach/prospects/create',
      'GET /outreach/prospect/:id/stages',
      'POST /outreach/prospect/:id/contact',
      'POST /outreach/prospect/:id/stage',
      'POST /outreach/prospect/:id/approve-all',
      'POST /outreach/prospect/:id/regenerate-stages',
      'POST /outreach/save-prospect',
      'POST /outreach/activate',
      'POST /outreach/send-step',
      'POST /outreach/mark-replied',
      'GET /outreach/due',
      'GET /outreach/mailer-status',
      'POST /outreach/mailer/verify',
      'POST /outreach/test-send',
      'ALL /outreach/run-queue',
      'POST /scraper/inspect',
      'POST /scraper/qualify',
      'POST /scraper/ingest',
      'POST /scraper/bulk',
      'POST /scraper/hunt',
      'POST /scraper/hunt/start',
      'GET /scraper/hunt/status/:jobId',
      'GET /scraper/dashboard',
      'POST /outreach/requalify',
      'GET /ad-intel',
      'GET /api/ad-analyzer-config',
      'POST /api/ad-analyzer-run',
      'GET /api/ad-analyzer-runs',
      'GET /api/ad-analyzer-runs/:id',
      'GET /set-webhook',
      'GET /alerts/recent',
      'ALL /test/trigger-alert',
      'POST /test/run-reminders',
      'ALL /test/run-hourly-reminders',
      'ALL /test/run-outreach-queue',
    ],
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

// Telegram Setup Endpoint
app.get('/set-webhook', async (req, res) => {
  const renderUrl = req.query.render_url || 'https://suregreet-automation.onrender.com';
  const result = await setTelegramWebhook(renderUrl);
  res.json({ success: Boolean(result?.ok), telegram_response: result });
});

// Protected Sentinel & Testing Endpoints
app.use(['/alerts', '/test'], requireAdminAuth);

// Alerts Sentinel Endpoints
app.get('/alerts/recent', (req, res) => {
  res.json({
    status: 'success',
    count: getRecentAlerts().length,
    alerts: getRecentAlerts(),
  });
});

// Clean notification dispatcher endpoint
app.all('/test/trigger-alert', async (req, res) => {
  const message = req.body?.message || req.body?.msg || req.query?.msg || 'SureGreet AI Sentinel Online';
  
  // Send clean message directly to Telegram without triggering fake HubSpot error alerts
  const tgResult = await sendTelegram(message);

  res.json({
    status: 'message_dispatched',
    telegramSent: Boolean(tgResult),
    message,
    timestamp: new Date().toISOString(),
  });
});

// Public Webhooks & External API Integrations (Unauthenticated for Retell, Cal.com, etc.)
app.use(['/webhook/calendar-first-booking', '/api/booking/calendar-first'], calendarFirstRouter);
app.use(['/webhook/calcom-booking-webhook', '/calcom-booking-webhook'], calcomRouter);
app.use(['/webhook/retell-post-call-webhook', '/retell-post-call-webhook'], retellRouter);
app.use(['/webhook/retell-tool-call', '/retell-tool-call'], retellToolRouter);
app.use(['/webhook/suregreet-lead-callback', '/suregreet-lead-callback'], leadCallbackRouter);
app.use(['/webhook/telegram', '/telegram'], telegramRouter);
app.use('/webhook/inbox-reply', inboxRouter);

// Secured Agency Dashboards & Management Endpoints (HTTP Basic Auth / Admin Key Required)
app.use('/outreach', requireAdminAuth, outreachRouter);
app.use('/scraper', requireAdminAuth, scraperRouter);
app.use('/api', requireAdminAuth, adAnalyzerRouter);
app.get(['/inbox', '/inbox/dashboard', '/calls', '/dashboard/calls', '/bots', '/dashboard/bots'], requireAdminAuth, (req, res) => {
  const key = req.query.key ? `?key=${encodeURIComponent(req.query.key)}` : '';
  res.redirect(`/outreach/prospects${key}`);
});

// Manual trigger for testing 24h reminders immediately
app.all('/test/run-reminders', async (req, res) => {
  try {
    const result = await runDailyReminders();
    res.json({ status: 'success', result });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// Manual trigger for testing 1h urgent reminders immediately
app.all('/test/run-hourly-reminders', async (req, res) => {
  try {
    const result = await runHourlyOneHourReminders();
    res.json({ status: 'success', result });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// Manual trigger for testing automated outreach queue worker
app.all('/test/run-outreach-queue', async (req, res) => {
  try {
    const force = req.query.force === 'true' || req.body?.force === true;
    const result = await runOutreachQueueWorker({ force });
    res.json({ status: 'success', result });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// Timely HVAC Facebook Playbook & RGA Telegram Tick (ideal for 10-15m cron-job.org keep-alive ping)
app.all('/test/run-accountability-tick', async (req, res) => {
  try {
    const forceSlot = req.query.slot || req.body?.slot || null;
    const dryRun = req.query.dry === 'true' || req.body?.dry === true;
    const nowOverride = req.query.now || req.body?.now || null;
    const withOutreach = req.query.with_outreach !== 'false';

    const accountability = await runAccountabilityTick({ forceSlot, nowOverride, dryRun });
    const outreach = withOutreach && !dryRun
      ? await runOutreachQueueWorker({ force: false })
      : { skipped: true };

    res.json({ status: 'success', accountability, outreach });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// Inspect current 30-day HVAC Facebook Playbook day & reminder windows
app.get('/test/fb-playbook', (req, res) => {
  const nowIST = DateTime.now().setZone(IST_ZONE);
  const day = getPlaybookDayNumber(nowIST);
  res.json({
    status: 'success',
    currentIST: nowIST.toISO(),
    day,
    spec: getPlaybookDaySpec(day),
    reminderSlots: REMINDER_SLOTS,
  });
});

// Global Express Error Middleware
app.use(async (err, req, res, next) => {
  console.error('[Global Error Middleware]', err);
  await sendAutomationAlert({
    automationName: `Express Server Route [${req.method} ${req.path}]`,
    action: 'http_request_pipeline',
    error: err,
    payload: { body: req.body, query: req.query, ip: req.ip },
    severity: 'HIGH',
  });
  res.status(500).json({ status: 'error', message: err.message });
});

// Process-level unhandled exception handlers
process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]', reason);
  sendAutomationAlert({
    automationName: 'Node.js Process (Unhandled Rejection)',
    action: 'unhandled_promise_rejection',
    error: reason instanceof Error ? reason : new Error(String(reason)),
    severity: 'CRITICAL',
  }).catch((e) => console.error('Failed to dispatch alert on unhandledRejection:', e));
});

process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]', err);
  sendAutomationAlert({
    automationName: 'Node.js Process (Uncaught Exception)',
    action: 'uncaught_exception',
    error: err,
    severity: 'CRITICAL',
  }).catch((e) => console.error('Failed to dispatch alert on uncaughtException:', e));
});

// Start Cron Jobs & Server
const PORT = config.port;
app.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🚀 SureGreet AI Automation Hub running on port ${PORT}`);
  console.log(`📡 Ready for Cal.com, Retell AI, HubSpot, & Telegram Bot`);
  console.log(`🛡️ Sentinel Real-Time Error Alert Engine ACTIVE`);
  console.log(`======================================================\n`);

  initReminderCron();
  initAccountabilityCron();
  initOutreachCron();
});
