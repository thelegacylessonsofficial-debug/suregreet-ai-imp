import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

import {
  getSenderDisplayName,
  getHostingerMailAccounts,
  getSenderInboxes,
  getMailerStatus,
  formatQuotedFrom,
  toNodemailerAddress,
  resolveReplyToAddress,
  inspectDomainDns,
  verifyMailerConnection,
  sendEmail,
} from '../src/services/mailer.js';
import { createOutreachRouter } from '../src/routes/outreachRoutes.js';

const MANAGED_ENV_KEYS = [
  'MAIL_FROM_NAME',
  'FROM_NAME',
  'EMAIL_SENDER_NAME',
  'HOSTINGER_MAIL_ACCOUNTS',
  'HOSTINGER_MAIL_TOKEN',
  'HOSTINGER_MAILBOX_ID',
  'HOSTINGER_MAIL_FROM',
  'HOSTINGER_DISPLAY_NAME',
  'ROTATION_FROM_EMAILS',
  'RESEND_API_KEY',
  'RESEND_FROM',
  'GMAIL_WEBHOOK_URL',
  'GMAIL_WEBHOOK_SECRET',
  'BREVO_API_KEY',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'EMAIL_FROM',
  'BUSINESS_EMAIL',
  'OWNER_EMAIL',
  'MOCK_EMAIL',
];

function withIsolatedMailerEnv(overrides, fn) {
  const backup = {};
  for (const k of MANAGED_ENV_KEYS) {
    backup[k] = process.env[k];
    delete process.env[k];
  }
  for (const [k, v] of Object.entries(overrides || {})) {
    if (v === undefined || v === null) delete process.env[k];
    else process.env[k] = String(v);
  }
  return Promise.resolve()
    .then(() => fn())
    .finally(() => {
      for (const k of MANAGED_ENV_KEYS) {
        if (backup[k] === undefined) delete process.env[k];
        else process.env[k] = backup[k];
      }
    });
}

test('sender display name defaults strictly to "Archit — SureGreet" and ignores stale personal fallbacks', async () => {
  await withIsolatedMailerEnv(
    {
      EMAIL_SENDER_NAME: 'Archit Deshmukh',
      HOSTINGER_DISPLAY_NAME: 'Archit Deshmukh',
      EMAIL_FROM: '"Archit Deshmukh" <archit@suregreet.com>',
      SMTP_FROM: 'Archit Deshmukh <value@suregreet.com>',
      HOSTINGER_MAIL_ACCOUNTS: JSON.stringify([
        { email: 'archit@suregreet.com', mailboxId: 'MBX1', displayName: 'Archit Deshmukh', token: 'secret-tok-1' },
        { email: 'value@suregreet.com', mailboxId: 'MBX2', displayName: 'Archit | Personal', token: 'secret-tok-2' },
      ]),
    },
    () => {
      assert.equal(getSenderDisplayName(), 'Archit — SureGreet');
      const accounts = getHostingerMailAccounts();
      assert.equal(accounts.length, 2);
      assert.equal(accounts[0].displayName, 'Archit — SureGreet');
      assert.equal(accounts[1].displayName, 'Archit — SureGreet');

      const inboxes = getSenderInboxes();
      assert.deepEqual(inboxes, ['"Archit — SureGreet" <archit@suregreet.com>', '"Archit — SureGreet" <value@suregreet.com>']);

      const status = getMailerStatus();
      assert.equal(status.fromDisplayName, 'Archit — SureGreet');
      assert.equal(status.activeTransport, 'hostinger');
      assert.deepEqual(status.fromObject, { name: 'Archit — SureGreet', address: status.sendingEmail });
      assert.equal(toNodemailerAddress('Archit Deshmukh <archit@suregreet.com>').name, 'Archit — SureGreet');
      assert.equal(toNodemailerAddress('Archit Deshmukh <archit@suregreet.com>').address, 'archit@suregreet.com');
      assert.equal(resolveReplyToAddress('"Archit Deshmukh" <archit@suregreet.com>'), 'archit@suregreet.com');
    }
  );
});

test('sender display name honors explicit MAIL_FROM_NAME env var override', async () => {
  await withIsolatedMailerEnv(
    {
      MAIL_FROM_NAME: 'SureGreet Team',
      EMAIL_FROM: 'hello@suregreet.com',
    },
    () => {
      assert.equal(getSenderDisplayName(), 'SureGreet Team');
      assert.equal(formatQuotedFrom(getSenderDisplayName(), 'hello@suregreet.com'), '"SureGreet Team" <hello@suregreet.com>');
    }
  );
});

test('sendEmail builds "Archit — SureGreet" sender across Hostinger, Resend, Gmail Bridge, Brevo, and SMTP', async () => {
  // 1. Hostinger Mail API (both archit@ and value@ rotate with "Archit — SureGreet", zero personal fallback)
  await withIsolatedMailerEnv(
    {
      HOSTINGER_MAIL_ACCOUNTS: JSON.stringify([
        { email: 'archit@suregreet.com', mailboxId: 'AC1', displayName: 'Archit Deshmukh', token: 'tok-1' },
        { email: 'value@suregreet.com', mailboxId: 'AC2', displayName: 'Archit Deshmukh', token: 'tok-2' },
      ]),
    },
    async () => {
      const captured = [];
      const mockFetch = async (url, init) => {
        captured.push({ url, body: JSON.parse(init.body) });
        return { ok: true, status: 200, text: async () => JSON.stringify({ id: `h-${captured.length}` }) };
      };
      const r1 = await sendEmail({ to: 'a@example.com', subject: 'Note 1', text: 'Hello', _testDeps: { fetchFn: mockFetch } });
      const r2 = await sendEmail({ to: 'b@example.com', subject: 'Note 2', text: 'Hello', _testDeps: { fetchFn: mockFetch } });
      const seenEmails = [r1.from, r2.from].sort();
      assert.deepEqual(seenEmails, ['"Archit — SureGreet" <archit@suregreet.com>', '"Archit — SureGreet" <value@suregreet.com>']);
      assert.equal(captured[0].body.displayName, 'Archit — SureGreet');
      assert.equal(captured[1].body.displayName, 'Archit — SureGreet');

      // Explicit `from` routes to the exact requested mailbox (e.g. thread pinning to value@suregreet.com)
      const rPinned = await sendEmail({
        to: 'c@example.com',
        subject: 'Re: Note 2',
        text: 'Follow-up',
        from: '"Archit — SureGreet" <value@suregreet.com>',
        _testDeps: { fetchFn: mockFetch },
      });
      assert.equal(rPinned.success, true);
      assert.equal(rPinned.provider, 'hostinger_mail_api');
      assert.equal(rPinned.from, '"Archit — SureGreet" <value@suregreet.com>');
      assert.match(captured[2].url, /\/mailboxes\/AC2\/send$/);
      assert.equal(captured[2].body.displayName, 'Archit — SureGreet');
    }
  );

  // 2. Resend HTTP API
  await withIsolatedMailerEnv(
    {
      RESEND_API_KEY: 're_test_123',
      RESEND_FROM: '"Archit Deshmukh" <outreach@suregreet.com>',
    },
    async () => {
      const captured = [];
      const res = await sendEmail({
        to: 'prospect@example.com',
        subject: 'Resend test',
        html: '<p>Hi</p>',
        replyTo: '"Archit Deshmukh" <archit@suregreet.com>',
        _testDeps: {
          fetchFn: async (url, init) => {
            captured.push({ url, body: JSON.parse(init.body) });
            return { ok: true, json: async () => ({ id: 're-999' }) };
          },
        },
      });
      assert.equal(res.success, true);
      assert.equal(res.provider, 'resend');
      assert.equal(captured[0].body.from, '"Archit — SureGreet" <outreach@suregreet.com>');
      assert.equal(captured[0].body.reply_to, 'archit@suregreet.com');
    }
  );

  // 3. Gmail HTTPS Bridge
  await withIsolatedMailerEnv(
    {
      GMAIL_WEBHOOK_URL: 'https://script.google.com/macros/s/test/exec',
      EMAIL_FROM: 'archit@suregreet.com',
    },
    async () => {
      const captured = [];
      const res = await sendEmail({
        to: 'prospect@example.com',
        subject: 'Bridge test',
        text: 'Hi',
        _testDeps: {
          fetchFn: async (url, init) => {
            captured.push({ url, body: JSON.parse(init.body) });
            return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, from: 'archit@suregreet.com', quotaRemaining: 95 }) };
          },
        },
      });
      assert.equal(res.success, true);
      assert.equal(res.provider, 'gmail_bridge');
      assert.equal(captured[0].body.name, 'Archit — SureGreet');
      assert.equal(captured[0].body.replyTo, 'archit@suregreet.com');
      assert.equal(res.from, '"Archit — SureGreet" <archit@suregreet.com>');
    }
  );

  // 4. Brevo HTTP API
  await withIsolatedMailerEnv(
    {
      BREVO_API_KEY: 'xkeysib-test',
      EMAIL_FROM: '"Archit Deshmukh" <value@suregreet.com>',
    },
    async () => {
      const captured = [];
      const res = await sendEmail({
        to: 'prospect@example.com',
        subject: 'Brevo test',
        text: 'Hi',
        _testDeps: {
          fetchFn: async (url, init) => {
            captured.push({ url, body: JSON.parse(init.body) });
            return { ok: true, status: 201, json: async () => ({ messageId: 'brevo-1' }) };
          },
        },
      });
      assert.equal(res.success, true);
      assert.equal(res.provider, 'brevo');
      assert.deepEqual(captured[0].body.sender, { name: 'Archit — SureGreet', email: 'value@suregreet.com' });
      assert.deepEqual(captured[0].body.replyTo, { email: 'value@suregreet.com' });
    }
  );

  // 5. Nodemailer SMTP object { name, address }
  await withIsolatedMailerEnv(
    {
      SMTP_FROM: 'Archit Deshmukh <archit@suregreet.com>',
    },
    async () => {
      const sentMailOptions = [];
      const res = await sendEmail({
        to: 'prospect@example.com',
        subject: 'SMTP test',
        text: 'Hi',
        _testDeps: {
          smtpClient: {
            sendMail: async (opts) => {
              sentMailOptions.push(opts);
              return { messageId: '<smtp-test@suregreet.com>' };
            },
          },
        },
      });
      assert.equal(res.success, true);
      assert.equal(res.provider, 'smtp');
      assert.deepEqual(sentMailOptions[0].from, { name: 'Archit — SureGreet', address: 'archit@suregreet.com' });
      assert.equal(sentMailOptions[0].replyTo, 'archit@suregreet.com');
    }
  );
});

test('inspectDomainDns & /outreach/mailer/verify return resolvedSender + DNS auth without exposing secrets', async () => {
  const mockDns = {
    resolveMx: async () => [
      { exchange: 'mx1.hostinger.com', priority: 5 },
      { exchange: 'mx2.hostinger.com', priority: 10 },
    ],
    resolveTxt: async (host) => {
      if (host === 'suregreet.com') {
        return [['v=spf1 include:_spf.mail.hostinger.com ~all']];
      }
      if (host === '_dmarc.suregreet.com') {
        return [['v=DMARC1; p=quarantine; pct=100; rua=mailto:dmarc@suregreet.com']];
      }
      if (host === 'default._bimi.suregreet.com') {
        return [['v=BIMI1; l=https://suregreet.com/suregreet-bimi-logo.svg;']];
      }
      if (host === 'hostingermail-a._domainkey.suregreet.com') {
        return [['v=DKIM1;k=rsa;p=TESTKEY']];
      }
      const err = new Error('not found');
      err.code = 'ENOTFOUND';
      throw err;
    },
    resolveCname: async (host) => {
      if (host === 'hostingermail-a._domainkey.suregreet.com') {
        return ['hostingermail-a.dkim.mail.hostinger.com'];
      }
      const err = new Error('not found');
      err.code = 'ENOTFOUND';
      throw err;
    },
  };

  const dnsResult = await inspectDomainDns('suregreet.com', mockDns);
  assert.equal(dnsResult.mx.present, true);
  assert.equal(dnsResult.mx.cleanHostinger, true);
  assert.equal(dnsResult.spf.count, 1);
  assert.equal(dnsResult.spf.duplicateConflict, false);
  assert.equal(dnsResult.dkim.present, true);
  assert.deepEqual(dnsResult.dkim.activeSelectors, ['hostingermail-a._domainkey.suregreet.com']);
  assert.equal(dnsResult.dmarc.policy, 'quarantine');
  assert.equal(dnsResult.dmarc.hasRua, true);
  assert.equal(dnsResult.dmarc.bimiEligible, true);
  assert.equal(dnsResult.bimi.present, true);
  assert.equal(dnsResult.allCoreAuthPresent, true);

  // Duplicate SPF conflict detection
  const conflictDns = {
    ...mockDns,
    resolveTxt: async (host) => {
      if (host === 'dup.com') {
        return [['v=spf1 include:_spf.mail.hostinger.com ~all'], ['v=spf1 include:_spf.google.com ~all']];
      }
      const err = new Error('ENOTFOUND');
      err.code = 'ENOTFOUND';
      throw err;
    },
  };
  const dupRes = await inspectDomainDns('dup.com', conflictDns);
  assert.equal(dupRes.spf.count, 2);
  assert.equal(dupRes.spf.duplicateConflict, true);
  assert.equal(dupRes.allCoreAuthPresent, false);

  await withIsolatedMailerEnv(
    {
      HOSTINGER_MAIL_ACCOUNTS: JSON.stringify([
        { email: 'archit@suregreet.com', mailboxId: 'MBX99', displayName: 'Archit Deshmukh', token: 'SUPER_SECRET_TOKEN_XYZ' },
      ]),
    },
    async () => {
      const router = createOutreachRouter({
        verifyMailerConnection: (opts) => verifyMailerConnection({ ...(opts || {}), dnsResolver: mockDns }),
        getMailerStatus,
      });
      const app = express();
      app.use('/outreach', router);
      const server = await new Promise((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      try {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/outreach/mailer/verify`);
        const raw = await res.text();
        assert.equal(raw.includes('SUPER_SECRET_TOKEN_XYZ'), false, 'must never expose mailbox token');
        const json = JSON.parse(raw);
        assert.equal(json.resolvedSender.displayName, 'Archit — SureGreet');
        assert.equal(json.resolvedSender.sendingEmail, 'archit@suregreet.com');
        assert.equal(json.resolvedSender.activeTransport, 'hostinger');
        assert.equal(json.dnsAuth.allCoreAuthPresent, true);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    }
  );
});

test('public/suregreet-bimi-logo.svg satisfies SVG Tiny PS BIMI requirements and is served statically', async () => {
  const svgPath = path.join(process.cwd(), 'public', 'suregreet-bimi-logo.svg');
  const svg = fs.readFileSync(svgPath, 'utf-8');
  const bytes = Buffer.byteLength(svg, 'utf-8');

  assert.ok(bytes > 100 && bytes < 32768, `SVG size (${bytes} bytes) must be < 32 KB`);
  assert.match(svg, /version="1\.2"/);
  assert.match(svg, /baseProfile="tiny-ps"/);
  assert.match(svg, /width="512"/);
  assert.match(svg, /height="512"/);
  assert.match(svg, /viewBox="0 0 512 512"/);
  assert.match(svg, /<title>SureGreet AI<\/title>/);
  assert.match(svg, /<rect x="0" y="0" width="512" height="512" fill="#0B1528"\/>/);
  assert.match(svg, /fill="#FFFFFF"/);
  assert.match(svg, /fill="#10B981"/);
  assert.equal(/<(script|animate|animateTransform|animateMotion|set|style|foreignObject|image|text)\b/i.test(svg), false);
  assert.equal(/\btransform=/i.test(svg), false);
  const svgWithoutXmlns = svg.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '');
  assert.equal(/https?:\/\/|xlink:href|\bhref=/i.test(svgWithoutXmlns), false);

  const app = express();
  app.use(express.static('public'));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/suregreet-bimi-logo.svg`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /image\/svg\+xml/i);
    const body = await res.text();
    assert.equal(body, svg);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
