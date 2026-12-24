import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildMetaAdLibraryUrl,
  buildScraperRequest,
  callGeminiJson,
  callLlmJson,
  callOpenAiJson,
  fetchInlineImagePart,
  fetchLandingPageSnippet,
  isSafePublicExternalUrl,
  normalizeAndRankAds,
  processAnalysisRun,
} from '../src/services/adAnalyzerService.js';
import { createAdAnalyzerRouter } from '../src/routes/adAnalyzer.js';
import { requireAdminAuth } from '../src/middleware/auth.js';
import { renderSaasShell } from '../src/views/saasLayout.js';

function createMockSupabase() {
  const runs = new Map();
  const ads = new Map();
  const partners = new Map([
    ['partner-1', { id: 'partner-1', scans_used_this_month: 2 }],
  ]);

  let seq = 1;
  const applyFilters = (rows, filters) =>
    rows.filter((row) => filters.every(([k, v]) => row[k] === v));

  return {
    runs,
    ads,
    partners,
    from(table) {
      const store = table === 'analysis_runs' ? runs : table === 'ads' ? ads : partners;
      const filters = [];
      let orderCol = null;
      let orderAsc = true;
      let limitCount = null;
      let mode = 'select';
      let payload = null;
      let singleMode = false;

      const exec = async () => {
        if (mode === 'insert') {
          const row = {
            id: `${table}-${seq++}`,
            analyzed_count: 0,
            total_cost_usd: 0,
            raw_ads_scraped: 0,
            total_ads_selected: 0,
            started_at: new Date().toISOString(),
            ...payload,
          };
          store.set(row.id, structuredClone(row));
          return { data: singleMode ? structuredClone(row) : [structuredClone(row)], error: null };
        }
        if (mode === 'upsert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const saved = [];
          for (const item of items) {
            const existing = [...store.values()].find(
              (r) => r.run_id === item.run_id && r.ad_archive_id === item.ad_archive_id
            );
            const id = existing?.id || `${table}-${seq++}`;
            const merged = { id, ...(existing || {}), ...item };
            store.set(id, structuredClone(merged));
            saved.push(structuredClone(merged));
          }
          return { data: saved, error: null };
        }
        if (mode === 'update') {
          const targets = applyFilters([...store.values()], filters);
          for (const row of targets) {
            store.set(row.id, structuredClone({ ...row, ...payload }));
          }
          return { data: targets, error: null };
        }

        let rows = applyFilters([...store.values()], filters);
        if (orderCol) {
          rows.sort((a, b) => {
            const av = a[orderCol] ?? 0;
            const bv = b[orderCol] ?? 0;
            return orderAsc ? (av > bv ? 1 : -1) : av < bv ? 1 : -1;
          });
        }
        if (limitCount !== null) rows = rows.slice(0, limitCount);
        if (singleMode) {
          if (!rows[0]) return { data: null, error: { message: 'Not found' } };
          return { data: structuredClone(rows[0]), error: null };
        }
        return { data: structuredClone(rows), error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        insert(val) {
          mode = 'insert';
          payload = val;
          return builder;
        },
        upsert(val) {
          mode = 'upsert';
          payload = val;
          return builder;
        },
        update(val) {
          mode = 'update';
          payload = val;
          return builder;
        },
        eq(col, val) {
          filters.push([col, val]);
          return builder;
        },
        order(col, opts = {}) {
          orderCol = col;
          orderAsc = opts.ascending !== false;
          return builder;
        },
        limit(n) {
          limitCount = n;
          return builder;
        },
        single() {
          singleMode = true;
          return exec();
        },
        then(resolve, reject) {
          return exec().then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

test('buildScraperRequest formats Apify curious_coder urls payload and caps bounds', () => {
  const req = buildScraperRequest(
    {
      query_brand: 'Baker Brothers HVAC',
      source_url: '',
      target_geo: 'Dallas, TX',
      max_raw_ads: 999,
    },
    {
      scraperApiUrl:
        'https://api.apify.com/v2/acts/curious_coder~facebook-ads-library-scraper/run-sync-get-dataset-items',
      apifyToken: 'apify_test_token',
    }
  );

  assert.equal(req.isApify, true);
  assert.equal(req.cappedCount, 100);
  assert.equal(req.headers.Authorization, 'Bearer apify_test_token');
  assert.equal(Array.isArray(req.body.urls), true);
  assert.equal(req.body.urls.length, 1);
  assert.match(req.body.urls[0].url, /^https:\/\/www\.facebook\.com\/ads\/library\/\?/);
  assert.match(req.body.urls[0].url, /q=Baker%20Brothers%20HVAC/);
  assert.equal(req.body.count, 100);

  const minReq = buildScraperRequest(
    { query_brand: 'Baker Brothers', source_url: '', target_geo: 'Dallas, TX', max_raw_ads: 3 },
    {
      scraperApiUrl:
        'https://api.apify.com/v2/acts/curious_coder~facebook-ads-library-scraper/run-sync-get-dataset-items',
      apifyToken: 'apify_test_token',
    }
  );
  assert.equal(minReq.body.count, 10);
  assert.equal(minReq.body.limitPerSource, 10);

  assert.equal(
    normalizeAndRankAds([{ error: '"Maximum charged results" option must be atleast 10' }], 'r1', 'Brand', 5).length,
    0
  );

  // Market-wide mode builds multi-keyword discovery URLs sorted by impressions_desc
  const marketReq = buildScraperRequest(
    { query_brand: '', source_url: '', target_geo: 'US', niche: 'roofing', search_mode: 'market', max_raw_ads: 36 },
    {
      scraperApiUrl:
        'https://api.apify.com/v2/acts/curious_coder~facebook-ads-library-scraper/run-sync-get-dataset-items',
      apifyToken: 'apify_test_token',
    }
  );
  assert.equal(marketReq.isMarketMode, true);
  assert.equal(marketReq.body.urls.length, 3);
  assert.equal(marketReq.body['scrapePageAds.sortBy'], 'impressions_desc');
  assert.ok(marketReq.body.limitPerSource >= 10);

  // Market-wide diversity cap keeps <= 2 ads per advertiser and honors collation_count
  const diversified = normalizeAndRankAds(
    [
      { ad_archive_id: 'b1', page_name: 'Dominant Roof Co', headline: 'H1', primary_text: 'Real roofing copy over twenty five chars.', days_active: 120, collation_count: 5 },
      { ad_archive_id: 'b2', page_name: 'Dominant Roof Co', headline: 'H2', primary_text: 'Real roofing copy over twenty five chars.', days_active: 110, collation_count: 4 },
      { ad_archive_id: 'b3', page_name: 'Dominant Roof Co', headline: 'H3', primary_text: 'Real roofing copy over twenty five chars.', days_active: 100, collation_count: 3 },
      { ad_archive_id: 'c1', page_name: 'Challenger Roof Co', headline: 'H4', primary_text: 'Real roofing copy over twenty five chars.', days_active: 60, collation_count: 2 },
    ],
    'r1',
    'Top Roofing',
    3,
    { diversifyPerAdvertiser: true, maxPerAdvertiser: 2 }
  );
  assert.equal(diversified.length, 3);
  assert.equal(diversified[0].variation_count, 5);
  assert.equal(diversified.filter((a) => a.advertiser_name === 'Dominant Roof Co').length, 2);
  assert.equal(diversified.some((a) => a.advertiser_name === 'Challenger Roof Co'), true);

  const customUrl = 'https://www.facebook.com/ads/library/?active_status=active&view_all_page_id=12345';
  assert.equal(
    buildMetaAdLibraryUrl({ query_brand: 'Ignored', source_url: customUrl, target_geo: 'US' }),
    customUrl
  );
});

test('SSRF guards reject loopback, metadata IP, private LAN, file scheme, and unsafe redirects', async () => {
  for (const unsafeUrl of [
    'http://127.0.0.1:8080/secret',
    'http://localhost:3000/health',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/admin',
    'http://192.168.1.1/router',
    'http://172.16.0.1/internal',
    'file:///etc/passwd',
    'ftp://example.com/file.png',
    'not-a-url.com',
  ]) {
    assert.equal(isSafePublicExternalUrl(unsafeUrl), false, `Expected blocked: ${unsafeUrl}`);
    assert.equal(await fetchLandingPageSnippet(unsafeUrl), 'Not scraped');
    assert.equal(await fetchInlineImagePart(unsafeUrl), null);
  }

  assert.equal(isSafePublicExternalUrl('https://example.com/offer'), true);

  // Redirect to loopback must also be rejected
  const redirectFetch = async () => ({
    status: 302,
    ok: false,
    headers: { get: (k) => (k === 'location' ? 'http://127.0.0.1:3000/internal.png' : '') },
  });
  assert.equal(await fetchInlineImagePart('https://cdn.example.com/ad.png', redirectFetch), null);

  assert.throws(
    () =>
      buildMetaAdLibraryUrl({
        query_brand: 'Acme',
        source_url: 'http://169.254.169.254/latest/meta-data',
        target_geo: 'US',
      }),
    /SSRF/
  );
});

test('normalizeAndRankAds deduplicates, strips unsafe URLs, counts clones, and enforces top_k', () => {
  const ranked = normalizeAndRankAds(
    [
      {
        ad_archive_id: 'a1',
        page_name: 'Cool Air LLC',
        headline: '$49 AC Check',
        primary_text: 'Book today in Austin',
        landing_page_url: 'http://127.0.0.1/evil',
        media_url: 'https://cdn.example.com/good.jpg',
        days_active: 10,
      },
      {
        ad_archive_id: 'a1',
        page_name: 'Cool Air LLC',
        headline: '$49 AC Check',
        primary_text: 'Book today in Austin',
        days_active: 10,
      },
      {
        ad_archive_id: 'a2',
        page_name: 'Cool Air LLC',
        headline: '$99 Tune Up',
        primary_text: 'Fast service',
        landing_page_url: 'https://coolair.example.com/lp',
        days_active: 40,
      },
    ],
    'run-1',
    'Cool Air LLC',
    1
  );

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].ad_archive_id, 'a2');
  assert.equal(ranked[0].landing_page_url, 'https://coolair.example.com/lp');

  const all = normalizeAndRankAds(
    [
      {
        ad_archive_id: 'a1',
        headline: 'H1',
        primary_text: 'P1',
        landing_page_url: 'http://10.0.0.1/x',
        media_url: 'file:///etc/passwd',
        days_active: 5,
      },
    ],
    'run-1',
    'Brand',
    5
  );
  assert.equal(all[0].landing_page_url, null);
  assert.equal(all[0].media_url, null);

  // Meta DPA {{product.name}} token falls back to card title & extracts card video_preview_image_url
  const dpa = normalizeAndRankAds(
    [
      {
        ad_archive_id: 'dpa-1',
        page_name: 'Baker Brothers Plumbing',
        snapshot: {
          title: '{{product.name}}',
          cards: [
            {
              title: 'Free Panel Inspection + $250 Off',
              video_preview_image_url: 'https://scontent.example.com/thumb.jpg',
              link_url: 'https://bakerbrothersplumbing.com/special',
            },
          ],
        },
        days_active: 145,
      },
    ],
    'run-1',
    'Baker Brothers',
    5
  );
  assert.equal(dpa[0].headline, 'Free Panel Inspection + $250 Off');
  assert.equal(dpa[0].media_url, 'https://scontent.example.com/thumb.jpg');
  assert.equal(dpa[0].media_type, 'video');
});

test('callGeminiJson falls back on 429/404 to verified fallback model', async () => {
  const seenModels = [];
  const mockFetch = async (url) => {
    seenModels.push(url);
    if (url.includes('gemini-helium')) {
      return {
        ok: false,
        status: 429,
        text: async () => 'quota exceeded',
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"executive_summary":"Ready"}' }] } }],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 },
      }),
    };
  };

  const result = await callGeminiJson(
    {
      model: 'gemini-helium',
      fallbackModel: 'gemini-3-flash-preview',
      systemPrompt: 'sys',
      parts: [{ text: 'hi' }],
    },
    { fetchImpl: mockFetch, geminiApiKey: 'test-key' }
  );

  assert.equal(result.modelUsed, 'gemini-3-flash-preview');
  assert.equal(result.parsed.executive_summary, 'Ready');
  assert.equal(seenModels.length, 2);
});

test('callOpenAiJson converts inlineData images, falls back on 429, and callLlmJson prefers OpenAI', async () => {
  const seenBodies = [];
  const mockFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    seenBodies.push({ url, body });
    if (body.model === 'gpt-4o') {
      return { ok: false, status: 429, text: async () => 'rate limited' };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: '{"verdict":"PROVEN_CONTROL"}' } }],
        usage: { prompt_tokens: 120, completion_tokens: 45 },
      }),
    };
  };

  const openAiRes = await callOpenAiJson(
    {
      model: 'gpt-5.6-sol',
      fallbackModel: 'gpt-5.4',
      systemPrompt: 'sys',
      parts: [
        { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } },
        { text: 'Audit this ad' },
      ],
    },
    { fetchImpl: mockFetch, openaiApiKey: 'sk-test-key' }
  );
  assert.equal(openAiRes.modelUsed, 'gpt-5.6-sol');
  assert.equal('temperature' in seenBodies[0].body, false);
  assert.equal(openAiRes.parsed.verdict, 'PROVEN_CONTROL');
  assert.equal(openAiRes.usage.promptTokenCount, 120);
  assert.equal(seenBodies[0].body.messages[1].content[0].type, 'image_url');
  assert.equal(seenBodies[0].body.messages[1].content[0].image_url.url, 'data:image/jpeg;base64,QUJD');

  const routed = await callLlmJson(
    { role: 'auditor', systemPrompt: 'sys', parts: [{ text: 'hello' }] },
    {
      fetchImpl: mockFetch,
      cfg: {
        llmProvider: 'auto',
        openaiApiKey: 'sk-test-key',
        openaiAuditorModel: 'gpt-4o',
        openaiStrategistModel: 'gpt-5.5',
        openaiFallbackModel: 'gpt-4o-mini',
        geminiApiKey: 'gem-fallback-key',
      },
    }
  );
  assert.equal(routed.provider, 'openai');
  assert.equal(routed.modelUsed, 'gpt-4o-mini');
});

test('POST /api/ad-analyzer-run is auth-protected and runs raw_ads[] end-to-end without calling Apify', async () => {
  const mockSupabase = createMockSupabase();
  let apifyCalled = false;

  const mockFetch = async (url) => {
    if (String(url).includes('apify.com')) apifyCalled = true;
    return { ok: false, status: 404, text: async () => '' };
  };

  const mockGemini = async ({ systemPrompt }) => {
    if (systemPrompt.includes('Senior Paid-Media Creative Strategist')) {
      return {
        parsed: {
          niche: 'hvac',
          verdict: 'STEAL_AND_BEAT',
          category_bucket: 'Tripwire Offer',
          confidence_pct: 91,
          visual_authenticity: 'Clean Offer Graphic',
          funnel_type: 'Native Lead Form',
          hook_breakdown: { exact_hook: '$49 AC Check', hook_mechanism: 'Price anchor', visual_note: 'Text overlay' },
          offer_deconstruction: { core_offer: '$49 Inspection', target_job_value: 'Low-Ticket Entry', hidden_weakness: 'Next-day callback' },
          scores: { scroll_stop_score: 8.2, offer_power_score: 8.5, local_trust_score: 7.0, conversion_friction_score: 6.4, policy_risk_score: 1.0 },
          funnel_audit: { page_matches_ad: false, speed_to_lead_vulnerable: true, leak_diagnosis: 'Voicemail after 5 PM' },
          media_buyer_takeaway: 'Strong front-end offer undermined by slow follow-up.',
        },
        usage: { promptTokenCount: 500, candidatesTokenCount: 250 },
      };
    }
    return {
      parsed: {
        executive_summary: 'Competitor relies on $49 tune-up tripwires while leaking after-hours calls.',
        market_positioning_map: {
          dominant_offer_strategy: 'Discount tune-up',
          creative_fatigue_alert: 'Same graphic cloned 2x',
          untapped_whitespace: '2-ring evening emergency dispatch guarantee',
        },
        steal_and_beat_playbook: [
          {
            concept_name: 'Live Answer Guarantee',
            format: 'Static',
            visual_direction: 'Local tech truck at dusk',
            hook_first_3_seconds: 'AC out after 5 PM?',
            primary_ad_copy: 'No voicemail. Real dispatcher answers in 2 rings.',
            headline: '2-Ring Dallas AC Dispatch',
            offer_hook: '$0 dispatch fee with repair',
            why_it_wins: 'Eliminates wait anxiety',
          },
        ],
        compliance_red_flags: [{ risk_found: 'Overtime guarantee vagueness', safe_alternative: 'State exact hours' }],
        conversion_leak_brief: {
          leak_severity: 'High',
          primary_bottleneck: 'Static lead form wait time',
          agency_cpa_impact: '35% higher effective CPA',
          recommended_operational_fix: 'Instant AI voice + SMS callback',
        },
      },
      usage: { promptTokenCount: 700, candidatesTokenCount: 400 },
    };
  };

  const cfg = {
    geminiApiKey: 'test-gemini-key',
    auditorModel: 'gemini-3.5-flash-lite',
    strategistModel: 'gemini-helium',
    strategistFallbackModel: 'gemini-3-flash-preview',
    apifyToken: '',
    scraperApiUrl: 'https://api.apify.com/v2/acts/curious_coder~facebook-ads-library-scraper/run-sync-get-dataset-items',
  };

  const router = createAdAnalyzerRouter({
    getSupabaseClient: () => mockSupabase,
    getConfig: () => cfg,
    processRun: (params) =>
      processAnalysisRun(params, {
        supabase: mockSupabase,
        cfg,
        fetchImpl: mockFetch,
        callGeminiJson: mockGemini,
      }),
  });

  const app = express();
  app.use(express.json());
  const adIntelPath = path.join(process.cwd(), 'public', 'ad-intel.html');
  app.get(['/ad-intel', '/ad-intel.html'], requireAdminAuth, (_req, res) => {
    res.sendFile(adIntelPath);
  });
  app.use('/api', requireAdminAuth, router);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Unauthenticated requests must be rejected
    const unauthRun = await fetch(`${baseUrl}/api/ad-analyzer-run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query_brand: 'Acme HVAC' }),
    });
    assert.equal(unauthRun.status, 401);

    const unauthUi = await fetch(`${baseUrl}/ad-intel`, { headers: { Accept: 'application/json' } });
    assert.equal(unauthUi.status, 401);

    // 2. Authenticated dry-run with raw_ads[]
    const adminKey = process.env.ADMIN_PASSWORD || 'suregreet2026!';
    const runRes = await fetch(`${baseUrl}/api/ad-analyzer-run`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-key': adminKey,
      },
      body: JSON.stringify({
        query_brand: 'Comfort Pro HVAC',
        niche: 'hvac',
        target_geo: 'Dallas, TX',
        agency_id: 'partner-1',
        wait_for_completion: true,
        raw_ads: [
          {
            ad_archive_id: 'raw_1',
            advertiser_name: 'Comfort Pro HVAC',
            headline: '$49 AC Check',
            primary_text: 'Call before 5 PM or fill out our form.',
            landing_page_url: 'https://facebook.com/ads/example',
            days_active: 25,
          },
        ],
      }),
    });
    assert.equal(runRes.status, 200);
    const runBody = await runRes.json();
    assert.equal(apifyCalled, false);
    assert.equal(runBody.status, 'completed');
    assert.equal(runBody.run.analyzed_count, 1);
    assert.ok(runBody.run.battlecard?.executive_summary);
    assert.equal(mockSupabase.partners.get('partner-1').scans_used_this_month, 3);

    // 3. Detail endpoint returns run + analyzed ads
    const detailRes = await fetch(`${baseUrl}/api/ad-analyzer-runs/${runBody.run_id}`, {
      headers: { 'x-admin-key': adminKey },
    });
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.equal(detail.ads.length, 1);
    assert.equal(detail.ads[0].verdict, 'STEAL_AND_BEAT');

    // 4. Standalone public/ad-intel.html hides CRM nav, wires API + Realtime, preserves globe/vortex
    const unauthHtmlFile = await fetch(`${baseUrl}/ad-intel.html`, { headers: { Accept: 'application/json' } });
    assert.equal(unauthHtmlFile.status, 401);

    const uiRes = await fetch(`${baseUrl}/ad-intel?key=${encodeURIComponent(adminKey)}`);
    assert.equal(uiRes.status, 200);
    const uiHtml = await uiRes.text();
    assert.match(uiHtml, /SureGreet \| AdIntel/);
    assert.match(uiHtml, /GeodesicGlobeCanvas/);
    assert.match(uiHtml, /VolumetricEmeraldVortex/);
    assert.match(uiHtml, /\/api\/ad-analyzer-run/);
    assert.match(uiHtml, /\/api\/ad-analyzer-runs/);
    assert.match(uiHtml, /\/api\/ad-analyzer-config/);
    assert.match(uiHtml, /postgres_changes/);
    assert.match(uiHtml, /No searches yet/);
    assert.equal(uiHtml.includes('HVAC_ADS'), false);
    assert.equal(uiHtml.includes('PLUMBING_ADS'), false);
    assert.equal(uiHtml.includes('ROOFING_ADS'), false);
    assert.equal(uiHtml.includes('Replay Live Sort'), false);
    assert.equal(uiHtml.includes('Replay this search'), false);
    assert.equal(uiHtml.includes('Lone Star Comfort HVAC'), false);
    assert.equal(uiHtml.includes('/outreach/prospects'), false);
    assert.equal(uiHtml.includes('Pipeline CRM'), false);
    assert.equal(uiHtml.includes('service_role'), false);
    assert.equal(uiHtml.includes('sb_secret_'), false);

    // 5. Public Realtime config endpoint never leaks service_role
    const cfgRes = await fetch(`${baseUrl}/api/ad-analyzer-config`, {
      headers: { 'x-admin-key': adminKey },
    });
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal('supabaseServiceRoleKey' in cfgJson, false);
    assert.equal(String(cfgJson.supabaseAnonKey || '').startsWith('sb_secret_'), false);

    const shellHtml = renderSaasShell({ authKeyParam: adminKey });
    assert.match(shellHtml, /href="\/ad-intel\?key=/);
    assert.match(shellHtml, /Ad Intelligence/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
