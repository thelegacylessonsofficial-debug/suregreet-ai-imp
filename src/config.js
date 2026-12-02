import dotenv from 'dotenv';
dotenv.config();

const resolvedSenderName = (process.env.MAIL_FROM_NAME || process.env.FROM_NAME || 'Archit — SureGreet').trim() || 'Archit — SureGreet';
const defaultBusinessEmail = process.env.BUSINESS_EMAIL || process.env.HOSTINGER_MAIL_FROM || 'archit@suregreet.com';

export const config = {
  port: process.env.PORT || 3000,
  ownerEmail: process.env.OWNER_EMAIL || 'architd062@gmail.com',
  businessEmail: defaultBusinessEmail,
  senderName: resolvedSenderName,
  timezone: process.env.TIMEZONE || 'America/New_York',

  // Email / SMTP or HTTP API (Easily switchable to custom business domain)
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '465', 10),
    secure: process.env.SMTP_SECURE !== 'false',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from:
      process.env.SMTP_FROM ||
      process.env.EMAIL_FROM ||
      `"${resolvedSenderName}" <${defaultBusinessEmail || process.env.OWNER_EMAIL || 'architd062@gmail.com'}>`,
  },
  // Resend API
  resendApiKey: process.env.RESEND_API_KEY || '',
  resendFrom:
    process.env.RESEND_FROM ||
    `"${resolvedSenderName}" <${process.env.BUSINESS_EMAIL ? process.env.BUSINESS_EMAIL : 'onboarding@resend.dev'}>`,

  // Supabase (Database & State Persistence)
  supabase: {
    url: process.env.SUPABASE_URL || 'https://ultmqahqlvhemlxcirzr.supabase.co',
    anonKey: process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVsdG1xYWhxbHZoZW1seGNpcnpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI3Mjc1MzIsImV4cCI6MjEwODMwMzUzMn0.RdKXj-SphFoo-wRR0VEkV_LcZ4xNZMWRLktDcKSxAWk',
  },

  // Cal.com
  calcom: {
    apiKey: process.env.CAL_API_KEY || '',
    apiVersion: '2024-08-13',
  },

  // HubSpot
  hubspot: {
    accessToken: process.env.HUBSPOT_ACCESS_TOKEN || '',
  },

  // Retell AI
  retell: {
    apiKey: process.env.RETELL_API_KEY || '',
    fromNumber: process.env.RETELL_FROM_NUMBER || '',
    agentId: process.env.RETELL_AGENT_ID || '',
  },

  // Slack
  slackWebhookUrl: process.env.SLACK_WEBHOOK_URL || '',

  // Google Sheets
  googleSheets: {
    sheetId: process.env.GOOGLE_SHEET_ID || '1Ev8UJfc8kvBE2C6o6eJRr2aJfNKflAKWGiRgVg7svXM',
    tabName: process.env.GOOGLE_SHEET_TAB_NAME || '📞 Call Logs',
    leadsTabName: process.env.GOOGLE_SHEET_LEADS_TAB || '🎯 Verified Leads',
    serviceAccountPath: process.env.GOOGLE_SERVICE_ACCOUNT_PATH || './service-account.json',
    serviceAccountJson: process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '',
    webhookUrl: process.env.GOOGLE_SHEETS_WEBHOOK_URL || '',
  },

  // Agency Dashboard Security / Admin Credentials
  admin: {
    username: process.env.ADMIN_USER || 'admin',
    password: process.env.ADMIN_PASSWORD || 'suregreet2026!',
  },
};
