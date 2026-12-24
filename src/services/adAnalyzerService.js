import { createClient } from '@supabase/supabase-js';
import { config } from '../config.js';
import { isSafePublicHttpUrl } from './scraperService.js';

export const ALLOWED_NICHES = new Set(['hvac', 'plumbing', 'roofing', 'multi_trade']);

export const MARKET_DISCOVERY_KEYWORDS = {
  hvac: ['AC repair', 'AC tune up', 'HVAC replacement'],
  plumbing: ['emergency plumber', 'drain cleaning', 'water heater'],
  roofing: ['roof replacement', 'roof inspection', 'storm damage roof'],
  multi_trade: ['AC repair', 'emergency plumber', 'roof replacement'],
};

export const ALLOWED_VERDICTS = new Set([
  'STEAL_AND_BEAT',
  'PROVEN_CONTROL',
  'WATCH',
  'COMPLIANCE_RISK',
  'WEAK_CREATIVE',
]);

export const DEFAULT_APIFY_ACTOR_URL =
  'https://api.apify.com/v2/acts/curious_coder~facebook-ads-library-scraper/run-sync-get-dataset-items';

export const AUDITOR_SYSTEM_PROMPT = [
  'You are a Senior Paid-Media Creative Strategist auditing Meta and Google ads for a US home-service marketing agency specializing in HVAC, Plumbing, and Roofing.',
  'Evaluate the single high-signal competitor ad (creative visual if attached, copy, longevity, variations, and landing page snippet) with the rigor of a strategist managing $50k+/month in local trade ad spend.',
  'RULES: Never use vague filler like compelling hook or strong CTA. State the exact psychological trigger, offer mechanic, or visual flaw. Judge visual authenticity directly. Return strictly valid JSON matching the schema.',
  'ALLOWED ENUMS:',
  '- niche: hvac | plumbing | roofing | multi_trade',
  '- verdict: STEAL_AND_BEAT | PROVEN_CONTROL | WATCH | COMPLIANCE_RISK | WEAK_CREATIVE',
  '- category_bucket: Tripwire Offer | Emergency Dispatch | High-Ticket Financing | Trust & Social Proof | Inspection & Diagnostic',
  '- visual_authenticity: Real Local Proof | Talking Head / UGC | Clean Offer Graphic | Generic Stock / Template',
  '- funnel_type: Native Lead Form | Direct Click-to-Call | Dedicated Landing Page | Generic Homepage Dump | Messenger / DM',
  'OUTPUT JSON SCHEMA: { "niche": "hvac", "verdict": "STEAL_AND_BEAT", "category_bucket": "Tripwire Offer", "confidence_pct": 92, "visual_authenticity": "Real Local Proof", "funnel_type": "Native Lead Form", "hook_breakdown": { "exact_hook": "...", "hook_mechanism": "...", "visual_note": "..." }, "offer_deconstruction": { "core_offer": "...", "target_job_value": "Low-Ticket Entry | Mid-Ticket Repair | High-Ticket Replacement", "hidden_weakness": "..." }, "scores": { "scroll_stop_score": 8.1, "offer_power_score": 8.4, "local_trust_score": 7.2, "conversion_friction_score": 6.5, "policy_risk_score": 1.0 }, "funnel_audit": { "page_matches_ad": false, "speed_to_lead_vulnerable": true, "leak_diagnosis": "..." }, "media_buyer_takeaway": "..." }',
].join('\n');

export const STRATEGIST_SYSTEM_PROMPT = [
  'You are the Head of Creative Strategy at a top US home-service paid-media agency (HVAC, Plumbing, Roofing).',
  'Synthesize the audited competitor ads into an executive Competitive Battlecard an agency founder can review in 90 seconds or drop into a client pitch.',
  'Zero generic marketing fluff. Write like a battle-tested media buyer running ServiceTitan, Housecall Pro, and GoHighLevel funnels.',
  'Include: (1) market positioning and whitespace, (2) three ready-to-launch counter-ads (1 static or before-after, 1 technician/owner vertical video, 1 high-converting local offer card, each primary copy under 100 words), (3) Meta compliance red flags, and (4) downstream conversion leak brief (missed calls, voicemail after 5 PM, slow Meta lead-form follow-up).',
  'Return strictly valid JSON matching: { "executive_summary": "...", "market_positioning_map": { "dominant_offer_strategy": "...", "creative_fatigue_alert": "...", "untapped_whitespace": "..." }, "steal_and_beat_playbook": [{ "concept_name": "...", "format": "...", "visual_direction": "...", "hook_first_3_seconds": "...", "primary_ad_copy": "...", "headline": "...", "offer_hook": "...", "why_it_wins": "..." }], "compliance_red_flags": [{ "risk_found": "...", "safe_alternative": "..." }], "conversion_leak_brief": { "leak_severity": "High | Medium | Low", "primary_bottleneck": "...", "agency_cpa_impact": "...", "recommended_operational_fix": "..." } }',
].join('\n');

export class AdAnalyzerConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AdAnalyzerConfigError';
    this.statusCode = 503;
  }
}

export function getAdAnalyzerRuntimeConfig() {
  return {
    supabaseUrl:
      process.env.AD_ANALYZER_SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      config.supabase?.url ||
      '',
    supabaseServiceRoleKey:
      process.env.AD_ANALYZER_SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      '',
    llmProvider: String(process.env.LLM_PROVIDER || 'auto').trim().toLowerCase(),
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiAuditorModel: process.env.OPENAI_AUDITOR_MODEL || 'gpt-5.6-sol',
    openaiStrategistModel: process.env.OPENAI_STRATEGIST_MODEL || 'gpt-5.5',
    openaiFallbackModel: process.env.OPENAI_FALLBACK_MODEL || 'gpt-5.4',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    auditorModel: process.env.GEMINI_AUDITOR_MODEL || 'gemini-3.5-flash-lite',
    strategistModel: process.env.GEMINI_STRATEGIST_MODEL || 'gemini-helium',
    strategistFallbackModel:
      process.env.GEMINI_STRATEGIST_FALLBACK_MODEL || 'gemini-3-flash-preview',
    apifyToken: process.env.APIFY_API_TOKEN || process.env.SCRAPER_API_KEY || '',
    scraperApiUrl: process.env.SCRAPER_API_URL || DEFAULT_APIFY_ACTOR_URL,
  };
}

export function hasValidSecret(value) {
  if (!value || typeof value !== 'string') return false;
  const v = value.trim();
  return Boolean(v && !v.startsWith('paste_') && !v.startsWith('your_'));
}

let cachedClientKey = '';
let cachedClient = null;

export function getSupabaseAdminClient() {
  const cfg = getAdAnalyzerRuntimeConfig();
  if (!cfg.supabaseUrl) {
    throw new AdAnalyzerConfigError('SUPABASE_URL is missing in .env.');
  }
  if (!cfg.supabaseServiceRoleKey || cfg.supabaseServiceRoleKey.startsWith('paste_') || cfg.supabaseServiceRoleKey.startsWith('your_')) {
    throw new AdAnalyzerConfigError(
      'SUPABASE_SERVICE_ROLE_KEY is missing in .env. Add the service_role secret key to enable Ad Analyzer database writes.'
    );
  }
  const cacheKey = `${cfg.supabaseUrl}|${cfg.supabaseServiceRoleKey}`;
  if (!cachedClient || cachedClientKey !== cacheKey) {
    cachedClient = createClient(cfg.supabaseUrl, cfg.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedClientKey = cacheKey;
  }
  return cachedClient;
}

/**
 * Strict SSRF guard: requires explicit http/https scheme (no implicit https coercion)
 * and rejects loopback, metadata IPs, private RFC1918 ranges, and non-public hosts.
 */
export function isSafePublicExternalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  return isSafePublicHttpUrl(trimmed);
}

export function clamp(val, min, max, fallback) {
  const n = Number(val);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, Number(n.toFixed(1))));
}

export function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeNiche(niche) {
  const clean = String(niche || 'hvac').trim().toLowerCase();
  return ALLOWED_NICHES.has(clean) ? clean : 'hvac';
}

export function parseDaysActive(ad) {
  if (typeof ad?.days_active === 'number') return Math.max(0, Math.round(ad.days_active));
  const rawDate = ad?.start_date || ad?.startDate || ad?.ad_delivery_start_time || ad?.created_at;
  if (!rawDate) return 1;
  const ts =
    typeof rawDate === 'number'
      ? rawDate < 1e12
        ? rawDate * 1000
        : rawDate
      : Date.parse(rawDate);
  if (Number.isNaN(ts)) return 1;
  return Math.max(1, Math.floor((Date.now() - ts) / 86400000));
}

export function inferCountryCode(targetGeo) {
  const geo = String(targetGeo || '').toUpperCase();
  if (/\b(UK|UNITED KINGDOM|LONDON)\b/.test(geo)) return 'GB';
  if (/\b(CA|CANADA|TORONTO|VANCOUVER)\b/.test(geo)) return 'CA';
  if (/\b(AU|AUSTRALIA|SYDNEY|MELBOURNE)\b/.test(geo)) return 'AU';
  return 'US';
}

export function buildMetaAdLibraryUrl({ query_brand, source_url, target_geo }) {
  const candidate = String(source_url || '').trim();
  if (candidate) {
    if (!isSafePublicExternalUrl(candidate)) {
      throw new Error('Invalid or unsafe source_url rejected by SSRF guard.');
    }
    if (/facebook\.com\/ads\/library/i.test(candidate)) {
      return candidate;
    }
  }
  const country = inferCountryCode(target_geo);
  const q = encodeURIComponent(String(query_brand || '').trim());
  return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${country}&q=${q}&search_type=keyword_unordered&media_type=all`;
}

export function buildMarketDiscoveryUrls({ niche, target_geo }) {
  const cleanNiche = normalizeNiche(niche);
  const keywords = MARKET_DISCOVERY_KEYWORDS[cleanNiche] || MARKET_DISCOVERY_KEYWORDS.hvac;
  const country = inferCountryCode(target_geo);
  return keywords.map((kw) => ({
    url: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${country}&q=${encodeURIComponent(kw)}&search_type=keyword_unordered&media_type=all`,
  }));
}

/**
 * Formats input for curious_coder~facebook-ads-library-scraper (`urls` array + result cap),
 * supporting both targeted advertiser lookups and market-wide winning-ad discovery.
 */
export function buildScraperRequest(
  { query_brand, source_url, target_geo, max_raw_ads, niche = 'hvac', search_mode = 'brand' },
  cfg = getAdAnalyzerRuntimeConfig()
) {
  const cappedCount = clampInt(max_raw_ads, 1, 100, 45);
  const scraperUrl = String(cfg.scraperApiUrl || DEFAULT_APIFY_ACTOR_URL).trim();

  if (!isSafePublicExternalUrl(scraperUrl)) {
    throw new AdAnalyzerConfigError('SCRAPER_API_URL failed SSRF validation.');
  }

  const isMarketMode =
    search_mode === 'market' || (!String(source_url || '').trim() && !String(query_brand || '').trim());

  const isApify = /api\.apify\.com/i.test(scraperUrl);
  if (isApify) {
    if (!cfg.apifyToken) {
      throw new AdAnalyzerConfigError('APIFY_API_TOKEN is missing in .env.');
    }
    const apifyCount = clampInt(max_raw_ads, isMarketMode ? 30 : 10, 100, isMarketMode ? 36 : 45);
    const urls = isMarketMode
      ? buildMarketDiscoveryUrls({ niche, target_geo })
      : [{ url: buildMetaAdLibraryUrl({ query_brand, source_url, target_geo }) }];
    const limitPerSource = Math.max(10, Math.floor(apifyCount / urls.length));
    const country = inferCountryCode(target_geo);
    return {
      url: scraperUrl,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apifyToken}`,
      },
      body: {
        urls,
        count: apifyCount,
        limitPerSource,
        scrapeAdDetails: false,
        'scrapePageAds.activeStatus': 'active',
        'scrapePageAds.sortBy': 'impressions_desc',
        'scrapePageAds.countryCode': country,
      },
      cappedCount: apifyCount,
      isApify: true,
      isMarketMode,
    };
  }

  if (source_url && !isSafePublicExternalUrl(source_url)) {
    throw new Error('Invalid or unsafe source_url rejected by SSRF guard.');
  }

  return {
    url: scraperUrl,
    headers: {
      'Content-Type': 'application/json',
      ...(cfg.apifyToken ? { Authorization: `Bearer ${cfg.apifyToken}` } : {}),
    },
    body: {
      query_brand,
      source_url: source_url || '',
      niche: normalizeNiche(niche),
      search_mode: isMarketMode ? 'market' : 'brand',
      limit: cappedCount,
    },
    cappedCount,
    isApify: false,
    isMarketMode,
  };
}

export function normalizeAndRankAds(
  rawList,
  runId,
  fallbackBrand,
  topK = 12,
  { diversifyPerAdvertiser = false, maxPerAdvertiser = 2 } = {}
) {
  const cappedTopK = clampInt(topK, 1, 25, 12);
  const byId = new Map();
  const copyCounts = new Map();

  for (let i = 0; i < rawList.length; i += 1) {
    const a = rawList[i] || {};
    if (a.error && !a.snapshot && !a.primary_text && !a.body && !a.headline && !a.title) {
      continue;
    }
    const archiveId = String(a.ad_archive_id || a.adArchiveID || a.ad_id || a.id || `ad_${i}`);
    const primaryText = String(
      a.primary_text ||
        a.body ||
        a.ad_creative_body ||
        a.snapshot?.body?.text ||
        a.snapshot?.cards?.[0]?.body ||
        ''
    ).trim();
    const rawHeadlineCandidates = [
      a.headline,
      a.title,
      a.snapshot?.title,
      a.snapshot?.cards?.[0]?.title,
    ];
    const cleanHeadline =
      rawHeadlineCandidates
        .map((val) => String(val || '').trim())
        .find((val) => val && !/\{\{.*?\}\}|%%.*?%%/.test(val)) ||
      primaryText.slice(0, 64).trim();
    const headline = cleanHeadline;

    const rawMediaUrl = String(
      a.media_url ||
        a.image_url ||
        a.thumbnail_url ||
        a.snapshot?.images?.[0]?.resized_image_url ||
        a.snapshot?.images?.[0]?.original_image_url ||
        a.snapshot?.cards?.[0]?.resized_image_url ||
        a.snapshot?.cards?.[0]?.original_image_url ||
        a.snapshot?.cards?.[0]?.video_preview_image_url ||
        a.snapshot?.videos?.[0]?.video_preview_image_url ||
        a.snapshot?.extra_images?.[0]?.resized_image_url ||
        a.snapshot?.extra_images?.[0]?.original_image_url ||
        ''
    ).trim();
    const safeMediaUrl = isSafePublicExternalUrl(rawMediaUrl) ? rawMediaUrl : null;

    const rawLandingUrl = String(
      a.landing_page_url || a.link_url || a.snapshot?.link_url || a.snapshot?.cards?.[0]?.link_url || ''
    ).trim();
    const safeLandingUrl = isSafePublicExternalUrl(rawLandingUrl) ? rawLandingUrl : null;

    const isVideo =
      String(a.media_type || '').toLowerCase().includes('video') ||
      Boolean(
        a.video_url ||
          a.snapshot?.videos?.length ||
          a.snapshot?.cards?.[0]?.video_hd_url ||
          a.snapshot?.cards?.[0]?.video_sd_url ||
          a.snapshot?.cards?.[0]?.video_preview_image_url
      );

    const copyKey = `${headline}|${primaryText.slice(0, 80)}`.toLowerCase();
    copyCounts.set(copyKey, (copyCounts.get(copyKey) || 0) + 1);

    if (!byId.has(archiveId)) {
      byId.set(archiveId, {
        run_id: runId,
        ad_archive_id: archiveId,
        advertiser_name: String(
          a.advertiser_name || a.page_name || a.pageName || a.snapshot?.page_name || fallbackBrand
        ).slice(0, 200),
        primary_text: primaryText.slice(0, 2500),
        headline: headline.slice(0, 300),
        media_url: safeMediaUrl,
        media_type: isVideo ? 'video' : 'image',
        cta_text:
          String(a.cta_text || a.cta || a.snapshot?.cta_text || '').slice(0, 120) || null,
        landing_page_url: safeLandingUrl,
        days_active: parseDaysActive(a),
        status: 'unsorted',
        _collationCount: Math.max(1, Number(a.collation_count || 1) || 1),
        _copyKey: copyKey,
      });
    }
  }

  const scored = Array.from(byId.values())
    .map((ad) => {
      const variation_count = Math.max(copyCounts.get(ad._copyKey) || 1, ad._collationCount || 1);
      const effectiveDays = Math.min(365, ad.days_active);
      const contentBonus = ad.primary_text.length >= 25 ? 4 : 0;
      const signalScore =
        effectiveDays * 2 + variation_count * 12 + (ad.media_url ? 6 : 0) + contentBonus;
      const { _copyKey, _collationCount, ...cleanAd } = ad;
      return { ...cleanAd, variation_count, _signalScore: signalScore };
    })
    .sort((a, b) => b._signalScore - a._signalScore);

  if (!diversifyPerAdvertiser) {
    return scored.slice(0, cappedTopK).map(({ _signalScore, ...ad }) => ad);
  }

  const perBrand = new Map();
  const picked = [];
  for (const ad of scored) {
    const brandKey = String(ad.advertiser_name || '').trim().toLowerCase();
    const count = perBrand.get(brandKey) || 0;
    if (count >= maxPerAdvertiser) continue;
    perBrand.set(brandKey, count + 1);
    const { _signalScore, ...cleanAd } = ad;
    picked.push(cleanAd);
    if (picked.length >= cappedTopK) break;
  }
  return picked;
}

export async function fetchLandingPageSnippet(url, fetchImpl = fetch) {
  if (!isSafePublicExternalUrl(url)) return 'Not scraped';
  if (/(facebook\.com|fb\.me|instagram\.com)/i.test(url)) return 'Not scraped';
  try {
    const res = await fetchImpl(`https://r.jina.ai/${url}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return 'Could not fetch landing page';
    const text = await res.text();
    return text.replace(/\s+/g, ' ').trim().slice(0, 1500) || 'Empty landing page';
  } catch {
    return 'Could not fetch landing page';
  }
}

export async function fetchInlineImagePart(mediaUrl, fetchImpl = fetch) {
  if (!isSafePublicExternalUrl(mediaUrl)) return null;
  try {
    const res = await fetchImpl(mediaUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers?.get?.('location') || '';
      if (!isSafePublicExternalUrl(location)) return null;
      const redirectedRes = await fetchImpl(location, {
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!redirectedRes.ok) return null;
      return await readValidatedImageBuffer(redirectedRes);
    }
    if (!res.ok) return null;
    return await readValidatedImageBuffer(res);
  } catch {
    return null;
  }
}

async function readValidatedImageBuffer(res) {
  const mime = (res.headers?.get?.('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!mime.startsWith('image/')) return null;
  const contentLength = Number(res.headers?.get?.('content-length') || 0);
  if (contentLength > 1500000) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0 || buf.length > 1500000) return null;
  return { inlineData: { mimeType: mime, data: buf.toString('base64') } };
}

export async function callGeminiJson(
  { model, fallbackModel, systemPrompt, parts, temperature = 0.2, timeoutMs = 40000 },
  { fetchImpl = fetch, geminiApiKey = getAdAnalyzerRuntimeConfig().geminiApiKey } = {}
) {
  if (!geminiApiKey || geminiApiKey.startsWith('paste_') || geminiApiKey.startsWith('your_')) {
    throw new AdAnalyzerConfigError('GEMINI_API_KEY is missing in .env.');
  }

  const modelsToTry = [model, fallbackModel].filter(
    (m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx
  );

  let lastErr = null;
  for (const activeModel of modelsToTry) {
    let res;
    try {
      res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${activeModel}:generateContent`,
        {
          method: 'POST',
          headers: {
            'x-goog-api-key': geminiApiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature,
            },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        }
      );
    } catch (fetchErr) {
      lastErr = fetchErr instanceof Error ? fetchErr : new Error(String(fetchErr));
      if (activeModel !== modelsToTry[modelsToTry.length - 1]) {
        continue;
      }
      throw lastErr;
    }

    if (res.ok) {
      const data = await res.json();
      const candParts = data.candidates?.[0]?.content?.parts || [];
      const textPart = candParts.find((p) => !p.thought && p.text) || candParts[0];
      const cleanText = String(textPart?.text || '{}')
        .replace(/^```json\s*|```$/g, '')
        .trim();

      return {
        parsed: JSON.parse(cleanText),
        usage: data.usageMetadata || {},
        modelUsed: activeModel,
      };
    }

    const errBody = await res.text();
    lastErr = new Error(`Gemini (${activeModel}) HTTP ${res.status}: ${errBody.slice(0, 220)}`);
    if (![404, 429, 503].includes(res.status)) {
      throw lastErr;
    }
  }

  throw lastErr || new Error('Gemini call failed.');
}

function toOpenAiContentParts(parts = []) {
  return parts
    .map((p) => {
      if (p?.inlineData?.data && p?.inlineData?.mimeType) {
        return {
          type: 'image_url',
          image_url: {
            url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}`,
          },
        };
      }
      if (p?.text) {
        return { type: 'text', text: String(p.text) };
      }
      return null;
    })
    .filter(Boolean);
}

export async function callOpenAiJson(
  { model, fallbackModel, systemPrompt, parts, temperature = 0.2, timeoutMs = 45000 },
  { fetchImpl = fetch, openaiApiKey = getAdAnalyzerRuntimeConfig().openaiApiKey } = {}
) {
  if (!hasValidSecret(openaiApiKey)) {
    throw new AdAnalyzerConfigError('OPENAI_API_KEY is missing in .env.');
  }

  const modelsToTry = [model, fallbackModel].filter(
    (m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx
  );
  const contentParts = toOpenAiContentParts(parts);

  let lastErr = null;
  for (const activeModel of modelsToTry) {
    const supportsCustomTemperature = !/^(gpt-5|o[1-9])/i.test(activeModel);
    const requestBody = {
      model: activeModel,
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: contentParts.length === 1 && contentParts[0].type === 'text'
            ? contentParts[0].text
            : contentParts,
        },
      ],
      response_format: { type: 'json_object' },
      ...(supportsCustomTemperature ? { temperature } : {}),
    };

    let res;
    try {
      res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (fetchErr) {
      lastErr = fetchErr instanceof Error ? fetchErr : new Error(String(fetchErr));
      if (activeModel !== modelsToTry[modelsToTry.length - 1]) {
        continue;
      }
      throw lastErr;
    }

    if (res.ok) {
      const data = await res.json();
      const rawText = String(data.choices?.[0]?.message?.content || '{}')
        .replace(/^```json\s*|```$/g, '')
        .trim();
      const usage = data.usage || {};
      return {
        parsed: JSON.parse(rawText),
        usage: {
          promptTokenCount: Number(usage.prompt_tokens || 0),
          candidatesTokenCount: Number(usage.completion_tokens || 0),
          thoughtsTokenCount: 0,
        },
        modelUsed: activeModel,
        provider: 'openai',
      };
    }

    const errBody = await res.text();
    lastErr = new Error(`OpenAI (${activeModel}) HTTP ${res.status}: ${errBody.slice(0, 220)}`);
    if (![404, 429, 503].includes(res.status)) {
      throw lastErr;
    }
  }

  throw lastErr || new Error('OpenAI call failed.');
}

export async function callLlmJson(
  { role = 'auditor', systemPrompt, parts, temperature = 0.2, timeoutMs = 45000 },
  { fetchImpl = fetch, cfg = getAdAnalyzerRuntimeConfig() } = {}
) {
  const provider = String(cfg.llmProvider || 'auto').toLowerCase();
  const canOpenAi = hasValidSecret(cfg.openaiApiKey);
  const canGemini = hasValidSecret(cfg.geminiApiKey);

  const tryOpenAiFirst = provider === 'openai' || (provider !== 'gemini' && canOpenAi);
  if (tryOpenAiFirst && canOpenAi) {
    try {
      return await callOpenAiJson(
        {
          model: role === 'strategist' ? cfg.openaiStrategistModel : cfg.openaiAuditorModel,
          fallbackModel: cfg.openaiFallbackModel || 'gpt-5.4',
          systemPrompt,
          parts,
          temperature,
          timeoutMs,
        },
        { fetchImpl, openaiApiKey: cfg.openaiApiKey }
      );
    } catch (openAiErr) {
      if (canGemini && provider !== 'openai') {
        return await callGeminiJson(
          {
            model: role === 'strategist' ? cfg.strategistModel : cfg.auditorModel,
            fallbackModel: cfg.strategistFallbackModel,
            systemPrompt,
            parts,
            temperature,
            timeoutMs,
          },
          { fetchImpl, geminiApiKey: cfg.geminiApiKey }
        );
      }
      throw openAiErr;
    }
  }

  if (canGemini) {
    return await callGeminiJson(
      {
        model: role === 'strategist' ? cfg.strategistModel : cfg.auditorModel,
        fallbackModel: cfg.strategistFallbackModel,
        systemPrompt,
        parts,
        temperature,
        timeoutMs,
      },
      { fetchImpl, geminiApiKey: cfg.geminiApiKey }
    );
  }

  throw new AdAnalyzerConfigError('Neither OPENAI_API_KEY nor GEMINI_API_KEY is configured in .env.');
}

export async function auditSingleAd(ad, defaultNiche, deps = {}) {
  const supabase = deps.supabase || getSupabaseAdminClient();
  const cfg = deps.cfg || getAdAnalyzerRuntimeConfig();
  const fetchImpl = deps.fetchImpl || fetch;
  const llmCaller = deps.callGeminiJson || deps.callLlmJson || callLlmJson;
  const startedAt = Date.now();

  try {
    const [lpSnippet, imagePart] = await Promise.all([
      fetchLandingPageSnippet(ad.landing_page_url, fetchImpl),
      fetchInlineImagePart(ad.media_url, fetchImpl),
    ]);

    const parts = [];
    if (imagePart) parts.push(imagePart);
    parts.push({
      text: [
        `Advertiser: ${ad.advertiser_name}`,
        `Default Niche Hint: ${defaultNiche}`,
        `Days Active: ${ad.days_active} | Active Variations: ${ad.variation_count || 1}`,
        `Media Type: ${ad.media_type}`,
        `Primary Text: ${ad.primary_text || 'None'}`,
        `Headline: ${ad.headline || 'None'}`,
        `CTA Button: ${ad.cta_text || 'None'}`,
        `Landing Page URL: ${ad.landing_page_url || 'None'}`,
        `Landing Page Snippet: ${lpSnippet}`,
      ].join('\n'),
    });

    const { parsed, usage } = await llmCaller(
      {
        role: 'auditor',
        model: cfg.auditorModel,
        fallbackModel: cfg.strategistFallbackModel,
        systemPrompt: AUDITOR_SYSTEM_PROMPT,
        parts,
        temperature: 0.2,
        timeoutMs: 35000,
      },
      { fetchImpl, cfg, geminiApiKey: cfg.geminiApiKey, openaiApiKey: cfg.openaiApiKey }
    );

    const scores = parsed.scores || {};
    const audit = parsed.funnel_audit || {};
    const verdict = ALLOWED_VERDICTS.has(parsed.verdict) ? parsed.verdict : 'WATCH';
    const inTok = Number(usage.promptTokenCount || 0);
    const outTok = Number(usage.candidatesTokenCount || 0) + Number(usage.thoughtsTokenCount || 0);
    const estCost = Number(((inTok * 0.3 + outTok * 2.5) / 1000000).toFixed(5));

    const { error } = await supabase
      .from('ads')
      .update({
        status: 'analyzed',
        landing_page_snippet: lpSnippet !== 'Not scraped' ? lpSnippet : null,
        niche: normalizeNiche(parsed.niche || defaultNiche),
        verdict,
        category_bucket: parsed.category_bucket || 'Tripwire Offer',
        confidence_pct: Math.round(clamp(parsed.confidence_pct, 0, 100, 85)),
        visual_authenticity: parsed.visual_authenticity || 'Clean Offer Graphic',
        funnel_type: parsed.funnel_type || 'Dedicated Landing Page',
        scroll_stop_score: clamp(scores.scroll_stop_score, 0, 10, 5.0),
        offer_power_score: clamp(scores.offer_power_score, 0, 10, 5.0),
        local_trust_score: clamp(scores.local_trust_score, 0, 10, 5.0),
        conversion_friction_score: clamp(scores.conversion_friction_score, 0, 10, 5.0),
        policy_risk_score: clamp(scores.policy_risk_score, 0, 10, 1.0),
        page_matches_ad: typeof audit.page_matches_ad === 'boolean' ? audit.page_matches_ad : null,
        speed_to_lead_vulnerable: Boolean(audit.speed_to_lead_vulnerable),
        hook_breakdown: parsed.hook_breakdown || null,
        offer_deconstruction: parsed.offer_deconstruction || null,
        funnel_audit: audit,
        media_buyer_takeaway: String(parsed.media_buyer_takeaway || '').slice(0, 600),
        latency_ms: Date.now() - startedAt,
        cost_usd: estCost,
        analyzed_at: new Date().toISOString(),
      })
      .eq('id', ad.id);

    if (error) throw error;
    return { id: ad.id, status: 'analyzed', cost_usd: estCost };
  } catch (err) {
    await supabase
      .from('ads')
      .update({
        status: 'failed',
        media_buyer_takeaway: `Audit failed: ${String(err.message || err).slice(0, 180)}`,
      })
      .eq('id', ad.id);
    return { id: ad.id, status: 'failed', error: String(err.message || err) };
  }
}

export async function processAnalysisRun(
  { runId, query_brand, source_url, niche, target_geo, max_raw_ads, top_k, agency_id, raw_ads, search_mode = 'brand' },
  deps = {}
) {
  const supabase = deps.supabase || getSupabaseAdminClient();
  const cfg = deps.cfg || getAdAnalyzerRuntimeConfig();
  const fetchImpl = deps.fetchImpl || fetch;
  const geminiCaller = deps.callGeminiJson || callGeminiJson;
  const isMarketMode = search_mode === 'market';

  try {
    let rawList = Array.isArray(raw_ads) ? raw_ads : null;

    if (!rawList) {
      const scraperReq = buildScraperRequest(
        { query_brand, source_url, target_geo, max_raw_ads, niche, search_mode },
        cfg
      );
      const scrapeRes = await fetchImpl(scraperReq.url, {
        method: 'POST',
        headers: scraperReq.headers,
        body: JSON.stringify(scraperReq.body),
        signal: AbortSignal.timeout(120000),
      });
      if (!scrapeRes.ok) {
        const errSnippet = await scrapeRes.text().catch(() => '');
        throw new Error(`Scraper API failed with HTTP ${scrapeRes.status}: ${errSnippet.slice(0, 180)}`);
      }
      const payload = await scrapeRes.json();
      rawList = Array.isArray(payload)
        ? payload
        : payload.data || payload.items || payload.ads || payload.results || [];
      if (
        rawList.length > 0 &&
        rawList.every((item) => item && item.error && !item.ad_archive_id && !item.adArchiveID && !item.snapshot)
      ) {
        throw new Error(`Scraper error: ${String(rawList[0].error).slice(0, 220)}`);
      }
      rawList = rawList.slice(0, scraperReq.cappedCount);
    }

    const ranked = normalizeAndRankAds(rawList, runId, query_brand, top_k, {
      diversifyPerAdvertiser: isMarketMode,
      maxPerAdvertiser: 2,
    });
    if (ranked.length === 0) {
      throw new Error('Scraper returned 0 usable ads.');
    }

    await supabase
      .from('analysis_runs')
      .update({
        status: 'analyzing',
        raw_ads_scraped: rawList.length,
        total_ads_selected: ranked.length,
      })
      .eq('id', runId);

    const { data: insertedAds, error: insertErr } = await supabase
      .from('ads')
      .upsert(ranked, { onConflict: 'run_id,ad_archive_id' })
      .select('*');

    if (insertErr) throw insertErr;

    const batchSize = 4;
    for (let i = 0; i < insertedAds.length; i += batchSize) {
      const batch = insertedAds.slice(i, i + batchSize);
      await Promise.all(
        batch.map((ad) => auditSingleAd(ad, niche, { supabase, cfg, fetchImpl, callGeminiJson: geminiCaller }))
      );
    }

    await supabase
      .from('analysis_runs')
      .update({ status: 'synthesizing' })
      .eq('id', runId);

    const { data: auditedAds } = await supabase
      .from('ads')
      .select('*')
      .eq('run_id', runId)
      .eq('status', 'analyzed')
      .order('days_active', { ascending: false })
      .order('offer_power_score', { ascending: false })
      .limit(15);

    if (!auditedAds || auditedAds.length === 0) {
      throw new Error('No ads passed individual audit.');
    }

    const compactAds = auditedAds.map((a) => ({
      advertiser_name: a.advertiser_name,
      days_active: a.days_active,
      variation_count: a.variation_count,
      verdict: a.verdict,
      category_bucket: a.category_bucket,
      visual_authenticity: a.visual_authenticity,
      funnel_type: a.funnel_type,
      scores: {
        scroll_stop: a.scroll_stop_score,
        offer_power: a.offer_power_score,
        local_trust: a.local_trust_score,
        conversion_friction: a.conversion_friction_score,
        policy_risk: a.policy_risk_score,
      },
      hook_breakdown: a.hook_breakdown,
      offer_deconstruction: a.offer_deconstruction,
      funnel_audit: a.funnel_audit,
      takeaway: a.media_buyer_takeaway,
    }));

    const scopeNote = isMarketMode
      ? `Market-Wide Winners Discovery across multiple competing ${niche.toUpperCase()} advertisers. Name the strongest advertisers, explain exactly WHY their top ads win, and synthesize the best ideas to steal & beat.`
      : `Single Competitor Deep Dive: ${query_brand}`;
    const llmCaller = deps.callGeminiJson || deps.callLlmJson || callLlmJson;
    const { parsed: battlecard, usage } = await llmCaller(
      {
        role: 'strategist',
        model: cfg.strategistModel,
        fallbackModel: cfg.strategistFallbackModel,
        systemPrompt: STRATEGIST_SYSTEM_PROMPT,
        parts: [
          {
            text: `${scopeNote}\nNiche: ${niche}\nGeo: ${target_geo}\nAudited Ads:\n${JSON.stringify(compactAds, null, 2)}`,
          },
        ],
        temperature: 0.3,
        timeoutMs: 60000,
      },
      { fetchImpl, cfg, geminiApiKey: cfg.geminiApiKey, openaiApiKey: cfg.openaiApiKey }
    );

    const stratCost = Number(
      (
        ((Number(usage.promptTokenCount || 0) * 1.25) +
          ((Number(usage.candidatesTokenCount || 0) + Number(usage.thoughtsTokenCount || 0)) * 10.0)) /
        1000000
      ).toFixed(5)
    );
    const totalAuditCost = auditedAds.reduce((acc, a) => acc + Number(a.cost_usd || 0), 0);

    await supabase
      .from('analysis_runs')
      .update({
        status: 'completed',
        battlecard,
        analyzed_count: auditedAds.length,
        total_cost_usd: Number((totalAuditCost + stratCost).toFixed(5)),
        completed_at: new Date().toISOString(),
      })
      .eq('id', runId);

    if (agency_id) {
      const { data: partner } = await supabase
        .from('agency_partners')
        .select('scans_used_this_month')
        .eq('id', agency_id)
        .single();
      if (partner) {
        await supabase
          .from('agency_partners')
          .update({ scans_used_this_month: Number(partner.scans_used_this_month || 0) + 1 })
          .eq('id', agency_id);
      }
    }
    return { status: 'completed', runId, analyzedCount: auditedAds.length };
  } catch (err) {
    await supabase
      .from('analysis_runs')
      .update({
        status: 'failed',
        error_message: String(err.message || err).slice(0, 500),
      })
      .eq('id', runId);
    return { status: 'failed', runId, error: String(err.message || err) };
  }
}
