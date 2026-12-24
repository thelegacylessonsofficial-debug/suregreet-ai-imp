import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import {
  getProspects,
  getProspectById,
  addProspect,
  sendOutreachStep,
  activateProspect,
  markProspectReplied,
  unsubscribeProspect,
  getDueProspects,
  renderStepContent,
  updateProspect,
  deleteProspect,
  updateProspectContact,
  updateProspectStage,
  approveAllUnsentStages,
  regenerateStagesForProspect,
  balanceProspects5050,
  preserveEmailStages,
} from '../services/outreachService.js';
import { buildProspectBrief, getProspectStages } from '../services/stageSequenceService.js';
import { renderPipelineDashboardHtml } from '../views/outreachDashboardView.js';
import { renderEmailAutomationHtml } from '../views/emailAutomationView.js';
import { runOutreachQueueWorker } from '../cron/outreachCron.js';
import { generateHarveyScript, auditHarveyCopy } from '../templates/outreachTemplates.js';
import {
  sendEmail,
  getMailerStatus,
  verifyMailerConnection,
  formatQuotedFrom,
  getSenderDisplayName,
} from '../services/mailer.js';
import {
  getSheetsStatus,
  syncAllProspectsToSheet,
  appendProspectToSheet,
  formatProspectsTsv,
  formatProspectsCsv,
} from '../services/googleSheets.js';
import { runHarveyAutonomousPipeline, diagnoseAndGenerateFullSequence } from '../services/harveyService.js';
import { huntAndEnrichLead } from '../services/leadHunterService.js';
import { getRatePointTier } from '../services/qualifierService.js';
import { config } from '../config.js';

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Factory creating the outreach router with optional dependency injection for deterministic testing.
 */
export function createOutreachRouter(overrides = {}) {
  const router = Router();
  const deps = {
    getProspects,
    getProspectById,
    addProspect,
    sendOutreachStep,
    activateProspect,
    markProspectReplied,
    unsubscribeProspect,
    getDueProspects,
    renderStepContent,
    updateProspect,
    deleteProspect,
    updateProspectContact,
    updateProspectStage,
    approveAllUnsentStages,
    regenerateStagesForProspect,
    balanceProspects5050,
    runOutreachQueueWorker,
    sendEmail,
    getMailerStatus,
    verifyMailerConnection,
    getSheetsStatus,
    syncAllProspectsToSheet,
    appendProspectToSheet,
    formatProspectsTsv,
    formatProspectsCsv,
    runHarveyAutonomousPipeline,
    diagnoseAndGenerateFullSequence,
    huntAndEnrichLead,
    ...overrides,
  };

  async function handleListView(req, res, renderHtmlFn) {
    const format = req.query.format;
    const statusFilter = req.query.status;
    const authKey = req.query.key || '';
    const prospects = await deps.getProspects({ status: statusFilter });

    if (format === 'json') {
      return res.json({
        status: 'success',
        count: prospects.length,
        active: prospects.filter((p) => p.status === 'active').length,
        pending: prospects.filter((p) => p.status === 'pending').length,
        replied: prospects.filter((p) => p.status === 'replied').length,
        meeting_booked: prospects.filter((p) => p.status === 'meeting_booked').length,
        unsubscribed: prospects.filter((p) => p.status === 'unsubscribed').length,
        completed: prospects.filter((p) => p.status === 'completed').length,
        prospects: prospects.map((p) => ({
          ...p,
          brief: buildProspectBrief(p),
          stages: getProspectStages(p),
        })),
      });
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.send(
      renderHtmlFn({
        list: prospects,
        mailerState: deps.getMailerStatus(),
        ownerEmail: config.ownerEmail,
        authKey,
      })
    );
  }

  // 1. Pipeline CRM View
  router.get('/prospects', (req, res) => handleListView(req, res, renderPipelineDashboardHtml));

  // 1a-panel. Dedicated Email Automation 4-Step Verification Matrix Panel
  router.get('/automation', (req, res) => handleListView(req, res, renderEmailAutomationHtml));

  router.get('/dashboard', (req, res) => {
    const key = req.query.key ? `?key=${encodeURIComponent(req.query.key)}` : '';
    res.redirect(`/outreach/prospects${key}`);
  });

  router.get('/pipeline', (req, res) => {
    const key = req.query.key ? `?key=${encodeURIComponent(req.query.key)}` : '';
    res.redirect(`/outreach/prospects${key}`);
  });

  // Redirect legacy /preview studio URL directly into unified 4-Stage Workspace
  router.get('/preview', (req, res) => {
    const params = new URLSearchParams();
    if (req.query.key) params.set('key', String(req.query.key));
    if (req.query.highlight) params.set('highlight', String(req.query.highlight));
    const q = params.toString();
    res.redirect(`/outreach/prospects${q ? `?${q}` : ''}`);
  });

  // 1a. Create Custom Prospect + Seed 4 Personalized Draft Stages
  router.post('/prospects/create', async (req, res) => {
    const {
      clinicName,
      doctorName,
      email,
      phone,
      city,
      niche = 'plumbing',
      treatment = 'Emergency Service',
      websiteUrl,
      specificObservation,
      notes,
    } = req.body || {};

    if (!clinicName || !email) {
      return res.status(400).json({ success: false, error: 'Fields "clinicName" and "email" are required.' });
    }

    try {
      const result = await deps.addProspect({
        clinicName,
        doctorName,
        email,
        phone,
        city,
        niche,
        treatment,
        website_url: websiteUrl,
        specific_observation: specificObservation,
        notes,
      });
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error || result.message || 'Could not create prospect.' });
      }
      const created = result.prospect;
      res.json({
        success: true,
        prospect: created,
        brief: buildProspectBrief(created),
        stages: getProspectStages(created),
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1b. Fetch Normalized 4 Stages + Brief for a Single Prospect
  router.get('/prospect/:id/stages', async (req, res) => {
    try {
      const prospect = await deps.getProspectById(req.params.id);
      if (!prospect) {
        return res.status(404).json({ success: false, error: 'Prospect not found' });
      }
      res.json({
        success: true,
        prospect,
        brief: buildProspectBrief(prospect),
        stages: getProspectStages(prospect),
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1c. Editable Corner Box: Update Business Name, Owner Name, Email
  router.post('/prospect/:id/contact', async (req, res) => {
    const { clinicName, doctorName, email } = req.body || {};
    try {
      const result = await deps.updateProspectContact(req.params.id, {
        clinicName,
        doctorName,
        email,
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1d. Customize, Save Draft, Approve, Unapprove, or Skip Any Individual Stage (1-4)
  router.post('/prospect/:id/stage', async (req, res) => {
    const { stepNumber, subject, body, context, delayDays, senderEmail, action = 'save' } = req.body || {};
    if (!stepNumber) {
      return res.status(400).json({ success: false, error: 'Field "stepNumber" (1-4) is required.' });
    }
    try {
      const result = await deps.updateProspectStage(req.params.id, Number(stepNumber), {
        subject,
        body,
        context,
        delayDays,
        senderEmail,
        action,
      });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1e. Approve All Reviewed Unsent Stages (1-4) for a Prospect
  router.post('/prospect/:id/approve-all', async (req, res) => {
    const steps = Array.isArray(req.body?.steps) ? req.body.steps : [1, 2, 3, 4];
    try {
      const result = await deps.approveAllUnsentStages(req.params.id, steps);
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1f. Regenerate Unsent Stage Draft(s) Cleanly From Latest Owner/Brief Data
  router.post('/prospect/:id/regenerate-stages', async (req, res) => {
    const stepNumber = req.body?.stepNumber ?? null;
    try {
      const result = await deps.regenerateStagesForProspect(req.params.id, { stepNumber });
      if (!result.success) {
        return res.status(result.statusCode || 400).json({ success: false, error: result.error });
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2. Test Email Dispatch
  router.post('/test-send', async (req, res) => {
    const { to, subject, text, html } = req.body || {};
    if (!to || !text) {
      return res.status(400).json({ status: 'error', message: 'Fields "to" and "text" are required' });
    }
    try {
      const result = await deps.sendEmail({
        to,
        subject: `[TEST] ${subject || 'quick question'}`,
        text,
        html:
          html ||
          `<div style="font-family: -apple-system, sans-serif; font-size: 14px; line-height: 1.6; color: #111; max-width: 520px; white-space: pre-line;">${escapeHtml(text)}</div>`,
      });
      res.json({ status: result.success ? 'success' : 'error', ...result });
    } catch (err) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  });

  // 2.2 Send Approved Sequence Step to a Prospect (Strict Approval Lock)
  router.post('/send-step', async (req, res) => {
    const { prospectId, stepNumber, senderEmail } = req.body || {};
    if (!prospectId || !stepNumber) {
      return res.status(400).json({ status: 'error', message: 'Fields "prospectId" and "stepNumber" (1-4) are required' });
    }
    try {
      const cleanSenderEmail = senderEmail ? String(senderEmail).trim().toLowerCase() : '';
      if (cleanSenderEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanSenderEmail)) {
        return res.status(400).json({ status: 'error', message: `Invalid senderEmail: ${senderEmail}` });
      }
      const result = await deps.sendOutreachStep({
        prospectId,
        stepNumber: Number(stepNumber),
        ...(cleanSenderEmail ? { fromOverride: formatQuotedFrom(getSenderDisplayName(), cleanSenderEmail) } : {}),
      });
      if (result.success) {
        res.json({ status: 'success', message: `Stage ${stepNumber} dispatched successfully`, ...result });
      } else {
        const code = result.awaitingApproval || result.alreadySent ? 409 : 400;
        res.status(code).json({
          status: 'error',
          awaitingApproval: Boolean(result.awaitingApproval),
          error: result.error || 'Failed to dispatch stage',
          message: result.error || 'Failed to dispatch stage',
        });
      }
    } catch (err) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  });

  // Legacy script & batch routes retained cleanly for backwards API safety
  router.post('/generate-script', (req, res) => {
    const { framework, signalHook, doctorName, clinicName, city, treatment, niche, specificObservation, prospectEmail } = req.body || {};
    const generated = generateHarveyScript({
      framework,
      signalHook,
      doctorName,
      clinicName,
      city,
      treatment,
      niche,
      specificObservation,
      prospectEmail,
    });
    const audit = auditHarveyCopy(generated.text, generated.subject);
    res.json({ status: 'success', generated, audit });
  });

  router.post('/harvey/generate', async (req, res) => {
    const { prospectId, url } = req.body || {};
    if (!prospectId && !url) {
      return res.status(400).json({ status: 'error', message: 'Field "prospectId" or "url" is required' });
    }
    try {
      const result = await deps.runHarveyAutonomousPipeline({ prospectId, url });
      res.json({ status: 'success', ...result });
    } catch (err) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  });

  router.post('/harvey/diagnose-studio', async (req, res) => {
    const { url, doctorName, clinicName, city, treatment, email, niche, framework, customObservation } = req.body || {};
    try {
      const result = await deps.diagnoseAndGenerateFullSequence({
        url,
        doctorName,
        clinicName,
        city,
        treatment,
        email,
        niche,
        framework,
        customObservation,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  });

  // Clean + Legacy Google Sheet Export Routes
  router.get(['/export-tsv', '/harvey/export-tsv'], async (req, res) => {
    try {
      const allProspects = await deps.getProspects({});
      const tradeProspects = allProspects.filter((p) => p.niche !== 'medspa');
      const tsv = deps.formatProspectsTsv(tradeProspects);
      res.setHeader('Content-Type', 'text/tab-separated-values; charset=utf-8');
      res.setHeader('Content-Disposition', 'inline; filename="suregreet_leads.tsv"');
      res.send(tsv);
    } catch (err) {
      res.status(500).send(`Error generating TSV: ${err.message}`);
    }
  });

  router.get(['/export-csv', '/harvey/export-csv'], async (req, res) => {
    try {
      const allProspects = await deps.getProspects({});
      const tradeProspects = allProspects.filter((p) => p.niche !== 'medspa');
      const csv = deps.formatProspectsCsv(tradeProspects);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="suregreet_leads.csv"');
      res.send(csv);
    } catch (err) {
      res.status(500).send(`Error generating CSV: ${err.message}`);
    }
  });

  router.post('/sync-sheets', async (req, res) => {
    try {
      const allProspects = await deps.getProspects({});
      const result = await deps.syncAllProspectsToSheet(allProspects);
      res.json(result);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/sheets-status', (req, res) => {
    res.json({ success: true, ...deps.getSheetsStatus() });
  });

  // Mailer Diagnostics & Gmail Bridge Endpoints
  router.get('/mailer-status', (req, res) => {
    res.json({ success: true, ...deps.getMailerStatus() });
  });

  router.all('/mailer/verify', async (req, res) => {
    try {
      const requestedDomain = req.query?.domain ? String(req.query.domain).trim() : '';
      const diagnostics = requestedDomain
        ? await deps.verifyMailerConnection({ domain: requestedDomain })
        : await deps.verifyMailerConnection();
      const statusObj = diagnostics?.status || deps.getMailerStatus();
      const resolvedSender = diagnostics?.resolvedSender || {
        displayName: statusObj?.fromDisplayName || 'Archit — SureGreet',
        sendingEmail: statusObj?.sendingEmail || null,
        sendingEmails: statusObj?.sendingEmails || [],
        formattedFrom: statusObj?.formattedFrom || statusObj?.currentSender || null,
        activeTransport: statusObj?.activeTransport || 'none',
        provider: statusObj?.provider || null,
      };
      res.json({
        success: diagnostics.ready,
        resolvedSender,
        ...diagnostics,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.post('/mailer/test-email', async (req, res) => {
    const { to, subject, text, senderEmail } = req.body || {};
    const cleanSenderEmail = senderEmail ? String(senderEmail).trim().toLowerCase() : '';
    const recipient = (to || config.ownerEmail || 'architd062@gmail.com').trim();
    const msgText =
      text ||
      `SureGreet AI live email transport check from ${cleanSenderEmail || config.ownerEmail}.\n\nActive provider: ${deps.getMailerStatus().provider}\nTimestamp: ${new Date().toISOString()}`;
    try {
      const result = await deps.sendEmail({
        to: recipient,
        ...(cleanSenderEmail ? { from: formatQuotedFrom(getSenderDisplayName(), cleanSenderEmail) } : {}),
        subject: subject || '[SureGreet AI] Live Email Connection Verified',
        text: msgText,
        html: `<div style="font-family: -apple-system, sans-serif; font-size: 14px; line-height: 1.6; color: #111827; max-width: 540px; padding: 16px; border: 1px solid #e5e7eb; border-radius: 12px; background: #ffffff;">
          <div style="font-size: 11px; font-weight: bold; color: #059669; text-transform: uppercase; margin-bottom: 8px; border-bottom: 1px solid #f1f5f9; padding-bottom: 4px;">
            SureGreet AI - Mailer Verification Test
          </div>
          <div style="white-space: pre-line;">${escapeHtml(msgText)}</div>
        </div>`,
      });
      res.json({
        status: result.success ? 'success' : 'error',
        recipient,
        ...result,
        mailerStatus: deps.getMailerStatus(),
      });
    } catch (err) {
      res.status(500).json({ status: 'error', success: false, error: err.message, mailerStatus: deps.getMailerStatus() });
    }
  });

  router.get('/mailer/bridge-script', (req, res) => {
    try {
      const gsPath = path.join(process.cwd(), 'scripts', 'google_apps_script_gmail_bridge.gs');
      const code = fs.readFileSync(gsPath, 'utf-8');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(code);
    } catch (err) {
      res.status(500).send(`// Failed to load bridge script: ${err.message}`);
    }
  });

  // Save / Update Prospect Status
  router.post('/save-prospect', async (req, res) => {
    const { doctorName, clinicName, email, city, treatment, niche, websiteUrl, customObservation, harveyDraft, harveyScore } = req.body || {};
    if (!email) {
      return res.status(400).json({ status: 'error', message: 'Email is required to save prospect' });
    }
    try {
      const existing = await deps.getProspectById(email);
      if (existing) {
        const updated = await deps.updateProspect(existing.id, {
          doctor_name: doctorName || existing.doctor_name,
          clinic_name: clinicName || existing.clinic_name,
          city: city || existing.city,
          treatment: treatment || existing.treatment,
          niche: niche || existing.niche,
          website_url: websiteUrl || existing.website_url,
          specific_observation: customObservation || existing.specific_observation,
          harvey_draft: harveyDraft || existing.harvey_draft,
          harvey_score: harveyScore || existing.harvey_score,
        });
        return res.json({ status: 'success', message: 'Prospect updated in CRM', prospect: updated });
      }
      const result = await deps.addProspect({
        doctorName,
        clinicName,
        email,
        city,
        treatment,
        niche,
        website_url: websiteUrl,
        specific_observation: customObservation,
        harvey_draft: harveyDraft,
        harvey_score: harveyScore || null,
      });
      if (result.success) {
        res.json({ status: 'success', message: 'Prospect staged in CRM', prospect: result.prospect });
      } else {
        res.status(400).json({ status: 'error', message: result.message || result.error || 'Failed to save prospect' });
      }
    } catch (err) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  });

  router.post('/update-status', async (req, res) => {
    const { prospectId, status, notes, harvey_status, harvey_draft, harvey_score, harvey_subject, specific_observation } = req.body || {};
    if (!prospectId) {
      return res.status(400).json({ status: 'error', message: 'Field "prospectId" is required' });
    }
    if (status) {
      const valid = ['pending', 'active', 'replied', 'meeting_booked', 'completed', 'unsubscribed'];
      if (!valid.includes(status)) {
        return res.status(400).json({ status: 'error', message: `Invalid status: ${status}` });
      }
    }
    if (!status && !harvey_status && !harvey_draft && notes === undefined) {
      return res.status(400).json({ status: 'error', message: 'At least one field to update is required' });
    }
    try {
      const updates = {};
      if (status) {
        updates.status = status;
        if (status === 'meeting_booked' || status === 'replied' || status === 'unsubscribed') {
          updates.next_due_at = null;
        }
      }
      if (notes !== undefined) updates.notes = notes;
      if (harvey_status) updates.harvey_status = harvey_status;
      if (harvey_draft) updates.harvey_draft = harvey_draft;
      if (harvey_score !== undefined) updates.harvey_score = harvey_score;
      if (harvey_subject) updates.original_subject = harvey_subject;
      if (specific_observation) updates.specific_observation = specific_observation;

      const updated = await deps.updateProspect(prospectId, updates);
      if (!updated) {
        return res.status(404).json({ status: 'error', message: 'Prospect not found or update failed' });
      }
      res.json({ status: 'success', prospect: updated });
    } catch (err) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  });

  router.post('/activate', async (req, res) => {
    const { prospectId } = req.body || {};
    if (!prospectId) {
      return res.status(400).json({ status: 'error', message: 'Field "prospectId" is required' });
    }
    const result = await deps.activateProspect(prospectId);
    if (result.success) {
      res.json({ status: 'success', message: 'Stage 1 dispatched', prospect: result.prospect });
    } else {
      const code = result.awaitingApproval ? 409 : 400;
      res.status(code).json({ status: 'error', awaitingApproval: Boolean(result.awaitingApproval), message: result.error });
    }
  });

  router.post(['/delete', '/remove'], async (req, res) => {
    const { prospectId, email } = req.body || {};
    const target = prospectId || email;
    if (!target) {
      return res.status(400).json({ status: 'error', message: 'Field "prospectId" or "email" is required' });
    }
    try {
      const result = await deps.deleteProspect(target);
      if (result.success) {
        res.json({ status: 'success', message: 'Prospect permanently removed from database', deleted: result.deleted });
      } else {
        res.status(400).json({ status: 'error', message: result.error || 'Failed to remove prospect' });
      }
    } catch (err) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  });

  router.post('/requalify', async (req, res) => {
    const { prospectId } = req.body || {};
    if (!prospectId) {
      return res.status(400).json({ success: false, message: 'Field "prospectId" is required' });
    }
    try {
      const prospect = await deps.getProspectById(prospectId);
      if (!prospect) {
        return res.status(404).json({ success: false, message: 'Prospect not found' });
      }
      const domainUrl = prospect.website_url || (prospect.email ? `https://${prospect.email.split('@')[1]}` : '');
      if (!domainUrl) {
        return res.status(400).json({ success: false, message: 'No website URL or domain available for prospect' });
      }
      const enriched = await deps.huntAndEnrichLead({
        url: domainUrl,
        city: prospect.city || '',
        niche: prospect.niche || 'hvac',
        doctorOverride: prospect.doctor_name,
        fast: false,
      });
      const qual = enriched.qualification;
      const updated = await deps.updateProspect(prospect.id, {
        qual_score: qual.score,
        qual_grade: qual.grade,
        qual_status: qual.qualified ? 'qualified' : 'rejected',
        qual_breakdown: preserveEmailStages(prospect.qual_breakdown, qual),
        review_count: qual.reviewCount,
        google_rating: qual.googleRating,
        fleet_size: qual.fleetSize,
        phone: prospect.phone || enriched.phone || null,
        specific_observation: prospect.specific_observation || enriched.specificObservation || null,
      });
      res.json({ success: true, qualification: qual, prospect: updated });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  router.post('/mystery-call', async (req, res) => {
    const { prospectId, failed = true } = req.body || {};
    if (!prospectId) {
      return res.status(400).json({ success: false, message: 'Field "prospectId" is required' });
    }
    try {
      const p = await deps.getProspectById(prospectId);
      if (!p) {
        return res.status(404).json({ success: false, message: 'Prospect not found' });
      }
      const qb = p.qual_breakdown && typeof p.qual_breakdown === 'object' ? { ...p.qual_breakdown } : {};
      const bd = qb.breakdown ? { ...qb.breakdown } : {};
      const pain = bd.painSignals ? { ...bd.painSignals } : { label: 'A. Pain Signals', max: 35, earned: 0, subScores: {} };
      const sub = pain.subScores ? { ...pain.subScores } : {};
      const prevMystery = Number(sub.mysteryCall || 0);
      const nextMystery = failed ? 15 : 0;
      const prevPain = Number(pain.earned || 0);
      const nextPain = Math.min(35, Math.max(0, prevPain - prevMystery + nextMystery));

      sub.mysteryCall = nextMystery;
      pain.subScores = sub;
      pain.earned = nextPain;
      pain.pass = nextPain >= 10;
      if (failed && !(pain.detail || '').includes('Failed mystery test call')) {
        pain.detail = `Failed mystery test call (+15)${pain.detail ? ' | ' + pain.detail : ''}`;
      }
      bd.painSignals = pain;
      if (bd.intakeFriction) bd.intakeFriction = { ...bd.intakeFriction, earned: nextPain, pass: nextPain >= 10 };
      qb.breakdown = bd;

      const baseScore = Number.isFinite(Number(qb.score)) ? Number(qb.score) : Number(p.qual_score || 0);
      const newScore = Math.min(100, Math.max(0, baseScore - prevPain + nextPain));
      const hardPass = qb.hardPass !== false;
      const tier = getRatePointTier(newScore, hardPass && newScore >= 60);
      qb.score = newScore;
      qb.grade = tier.grade;
      qb.tier = tier.tier;
      qb.tierLabel = tier.label;
      qb.qualified = hardPass && newScore >= 60;

      const updated = await deps.updateProspect(p.id, {
        qual_score: newScore,
        qual_grade: tier.grade,
        qual_status: qb.qualified ? 'qualified' : 'rejected',
        qual_breakdown: qb,
        specific_observation: failed
          ? 'Called emergency line during mystery test and hit voicemail instead of live dispatch.'
          : p.specific_observation,
      });
      res.json({ success: true, score: newScore, grade: tier.grade, tier: tier.tier, prospect: updated });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  router.post('/cron/trigger', async (req, res) => {
    try {
      const force = req.body?.force === true || req.query?.force === 'true';
      const summary = await deps.runOutreachQueueWorker({ force });
      res.json({ status: 'success', summary });
    } catch (err) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  });

  router.post('/balance-50-50', async (req, res) => {
    try {
      const result = await deps.balanceProspects5050();
      if (!result.success) {
        return res.status(400).json({ success: false, error: result.error });
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/unsubscribe', async (req, res) => {
    const email = req.query.email;
    if (!email) {
      return res.status(400).send('Invalid unsubscribe link.');
    }
    await deps.unsubscribeProspect(email);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html>
<head>
  <title>Unsubscribed — SureGreet AI</title>
  <style>
    body { font-family: -apple-system, sans-serif; background: #080b11; color: #fff; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
    .card { background: #0e131f; border: 1px solid #1e2738; padding: 32px; border-radius: 16px; max-width: 440px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h2 style="margin-top:0; color:#10b981;">✓ Unsubscribed</h2>
    <p style="color:#94a3b8; font-size:14px; line-height:1.5;">${escapeHtml(email)} has been permanently removed from all SureGreet AI outreach sequences.</p>
  </div>
</body>
</html>`);
  });

  return router;
}

export const outreachRouter = createOutreachRouter();
