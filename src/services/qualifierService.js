/**
 * SureGreet AI — Strict Google Maps & Contractor Lead Qualification Engine
 *
 * Implements:
 * Part 1: Instant Disqualifiers (0 Points — Auto-Reject Before Scoring)
 *    - Review Count < 15 or > 500
 *    - Rating < 4.0 Stars
 *    - No Phone Number or Broken/Unreachable Website
 *    - Inactive Profile (> 6 months stale or Temporarily/Permanently Closed)
 *    - Wrong Category (Commercial-only HVAC, Wholesale Supply, Parts Distributor, New-Construction-only)
 *    - PE Chains, National Franchises, AI/24-7 Call Centers, or Keyword-Stuffed Lead Brokers without real street address
 *
 * Part 2: Google Maps 100-Point Scoring Matrix
 *    1. Fleet Size & Reputation Proxy (Max 25 pts): 20-250 revs (+15) | 251-500 (+8) | 15-19 (+5); 4.5-5.0* (+10) | 4.0-4.4* (+5)
 *    2. Pain & After-Hours Leak Signals (Max 35 pts): Closed 5/6 PM or Sat/Sun (+15) + Static Form (+10) + Review Complaints (+10)
 *    3. Paid Acquisition & Seasonal Urgency (Max 20 pts): Sponsored/LSA/Google or FB Pixel (+15) + Seasonal Weather Urgency (+5)
 *    4. Reachability & Legitimacy Signals (Max 20 pts): Local Area Code Phone (+10) + Verified Shop & Fleet Photos (+5) + Clean Domain Email & Owner (+5)
 *
 * Part 3: Score Cutoffs (Google Sheet Routing)
 *    - 80-100 -> Grade A (Put on Sheet -> Priority #1: Mystery Call + Cold Call + Custom Email + DM)
 *    - 60-79  -> Grade B (Put on Sheet -> Priority #2: Automated 4-Step Email Sequence + DM)
 *    - 0-59   -> Grade C (AUTO-DISCARD -> Never enters your Google Sheet)
 */

export const DEFAULT_QUALIFY_THRESHOLD = 60;

export const TOLL_FREE_AREA_CODES = new Set(['800', '888', '877', '866', '855', '844', '833']);

export const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'aol.com', 'icloud.com',
  'me.com', 'live.com', 'msn.com', 'protonmail.com', 'proton.me', 'comcast.net',
  'att.net', 'sbcglobal.net', 'verizon.net',
]);

export const FAKE_EMAIL_LOCALS = new Set([
  'johndoe', 'janedoe', 'jdoe', 'test', 'example', 'sample', 'demo', 'user', 'yourname', 'your', 'name', 'email', 'nobody', 'noone', 'noreply', 'no-reply',
]);

const GEO_TRADE_PLACEHOLDER_WORDS = new Set([
  'doctor', 'owner', 'founder', 'director', 'medical', 'operations', 'lead', 'manager', 'admin', 'team',
  'info', 'johndoe', 'janedoe', 'jdoe', 'unknown', 'test', 'residents', 'homeowners', 'customers',
  'hvac', 'heating', 'cooling', 'air', 'conditioning', 'plumbing', 'plumber', 'plumbers',
  'roofing', 'roofer', 'roofers', 'roof', 'electrical', 'electric', 'electrician', 'mechanical',
  'restoration', 'service', 'services', 'solutions', 'specialties', 'company', 'contractor', 'contractors',
  'llc', 'inc', 'corp', 'co', 'office', 'dispatch', 'emergency', 'total', 'best', 'premier', 'complete',
  'comfort', 'quality', 'local', 'shop', 'columbus', 'nashville', 'katy', 'carmel', 'indianapolis',
  'mckinney', 'plano', 'prosper', 'brentwood', 'pickerington', 'groveport', 'dublin', 'zionsville',
  'texas', 'tx', 'ohio', 'oh', 'tennessee', 'tn', 'indiana', 'in', 'arizona', 'az', 'phoenix',
]);

const TEMPLATE_OR_AGENCY_RE = /(?:%%|\{\{|\}\}|\bsitename\b|clickwisedesign|\bweb\s*design\b|\bdesign\b|\bagency\b|\bseo\b|\bmarketing\b)/i;

/**
 * Shared single source of truth for detecting blank, generic, domain-slug,
 * or city/trade-only synthetic owner names (e.g. "Columbus Heating", "Katy Residents").
 */
export function isPlaceholderOwnerName(ownerName = '', businessName = '', city = '') {
  const raw = String(ownerName || '').trim();
  if (!raw) return true;
  if (
    /^(doctor|owner|founder|director|medical director|operations lead|operations manager|manager|admin|team|info|johndoe|janedoe|jdoe|unknown|test)\b/i.test(
      raw
    ) ||
    raw.includes('Medical Director') ||
    raw.includes('Operations Lead') ||
    raw.includes('Operations Manager') ||
    raw.toLowerCase().startsWith('owner') ||
    /(?:%%|\{\{|\}\}|\bsitename\b)/i.test(raw)
  ) {
    return true;
  }

  const stripped = raw.replace(/\s*\([^)]+\)\s*$/g, '').trim();
  const strippedLower = stripped.toLowerCase();
  if (
    !strippedLower ||
    /^(?:johndoe|janedoe|jdoe|unknown|owner|admin|office|info|contact|service|sales|dispatch|email)$/i.test(strippedLower)
  ) {
    return true;
  }

  const bizSlug = String(businessName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const ownerSlug = strippedLower.replace(/[^a-z0-9]/g, '');
  if (bizSlug && ownerSlug && ownerSlug.length >= 5 && (bizSlug.startsWith(ownerSlug) || ownerSlug.startsWith(bizSlug.slice(0, 8)))) {
    return true;
  }

  const contextTokens = new Set([
    ...GEO_TRADE_PLACEHOLDER_WORDS,
    ...String(businessName || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
    ...String(city || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
  ]);
  const ownerWords = strippedLower.split(/[^a-z0-9]+/).filter(Boolean);
  if (ownerWords.length > 0 && ownerWords.every((w) => contextTokens.has(w))) {
    return true;
  }

  return false;
}

/**
 * Reject leads carrying template tokens (%%, {{, sitename) or web/marketing agency signatures.
 */
export function isBlockedAgencyOrTemplateLead({ clinicName = '', url = '', email = '', visibleText = '' } = {}) {
  const name = String(clinicName || '').trim();
  const rawUrl = String(url || '').trim();
  const rawEmail = String(email || '').trim();

  if (/(?:%%|\{\{|\}\}|\bsitename\b)/i.test(`${name} ${rawEmail}`)) {
    return { blocked: true, reason: `Template token detected in lead ("${name || rawEmail}")` };
  }
  if (/clickwisedesign|digitalwebpromo/i.test(`${name} ${rawUrl} ${rawEmail}`)) {
    return { blocked: true, reason: `Web/marketing agency domain blocked ("${name || rawUrl}")` };
  }
  if (TEMPLATE_OR_AGENCY_RE.test(name) && !/\b(?:design[- ]build\s+hvac)\b/i.test(name)) {
    return { blocked: true, reason: `Non-contractor agency or template business name ("${name}")` };
  }
  if (visibleText && /\b(?:web\s+design\s+services|seo\s+agency|digital\s+marketing\s+agency|shopify\s+agency)\b/i.test(visibleText)) {
    return { blocked: true, reason: 'Website content belongs to a web/marketing agency' };
  }
  return { blocked: false, reason: null };
}

export const GENERIC_EMAIL_LOCALS = new Set([
  'info', 'service', 'services', 'sales', 'office', 'support', 'contact', 'admin',
  'help', 'hello', 'dispatch', 'dispatcher', 'billing', 'jobs', 'careers', 'team', 'general',
  'mail', 'enquiries', 'inquiry', 'inquiries', 'appointment', 'appointments',
  'estimating', 'webmaster', 'noreply', 'no-reply', 'customerservice', 'customercare',
  'marketing', 'privacy', 'hvac', 'plumbing', 'roofing', 'electrical', 'schedule',
  'quotes', 'quote', 'estimates', 'estimate', 'frontdesk', 'reception',
]);

// Bounded scheduler patterns: avoids substring false-positives like "missionmechanical.com" matching "cal.com"
export const LIVE_SCHEDULER_PATTERNS = [
  /(?<![a-z0-9-])(?:app\.)?cal\.com(?![a-z0-9-])/i,
  /(?<![a-z0-9-])calendly\.com(?![a-z0-9-])/i,
  /(?<![a-z0-9-])acuityscheduling\.com(?![a-z0-9-])/i,
  /housecallpro\.com\/book/i,
  /book\.housecallpro\.com\/book/i,
  /clienthub\.getjobber\.com/i,
  /servicetitan\.com\/web/i,
  /book\.servicetitan\.com/i,
  /book\.broccoli\.com\/widget/i,
  /scheduleengine\.(?:com|net)/i,
  /schedule-now/i,
];

export function hasLiveSchedulerInText(text = '') {
  const s = String(text || '');
  return LIVE_SCHEDULER_PATTERNS.some((re) => re.test(s));
}

export const HARD_BLOCKED_CHAIN_PATTERNS = [
  /\bapex\s*service\s*partners/i,
  /\bturnpoint/i,
  /\bchampions?\s+group\b/i,
  /\bservice\s*champions/i,
  /\bblackstone\b/i,
  /\bcortec\b/i,
  /\bodyssey\b/i,
  /\bwrench\s*group/i,
  /\bars\.com\b/i,
  /\bars\s*\/?\s*rescue\s*rooter\b/i,
  /\bserviceexperts\.com\b/i,
  /\bservice\s+experts\b/i,
  /\brotorooter\.com\b/i,
  /\broto[-\s]?rooter\b/i,
  /\bhappyhiller\.com\b/i,
  /\bhiller\s+plumbing\b/i,
  /\bleecompany\.com\b/i,
  /\blee\s+company\b/i,
  /\bonehourheatandair\.com\b/i,
  /\bonehourair\b/i,
  /\bone\s+hour\s+(?:heating|air|ac|cooling)\b/i,
  /\bbluefrog\s*plumb/i,
  /\bbluefrogplumbing/i,
  /\bbenjaminfranklinplumbing\b/i,
  /\bmister\s*sparky\b/i,
  /\bmr\.?\s*electric\b/i,
  /\bmr\.?\s*appliance\b/i,
  /\bauthority\s*brands\b/i,
  /\bneighborly\b/i,
  /\bservpro\b/i,
  /\bservicemaster\b/i,
  /\bpaul\s+davis\s+restoration\b/i,
  /\bbelfor\b/i,
  /\badeedo\.com\b/i,
  /\bmr\.?\s*rooter\b/i,
  /\baireserv\.com\b/i,
  /\baire\s+serv\b/i,
  /\bhorizonservices\b/i,
  /\bgoettl\b/i,
  /\bairtron\b/i,
  /\bsierraairconditioning\.com\b/i,
  /\bbelred\b/i,
  /\blexairconditioning\.com\b/i,
  /\blex\s*[-]?\s*air\b/i,
  /\bbrody\s*pennell\b/i,
  /\bbrodpannell\b/i,
  /\bbobsheating\.com\b/i,
  /\bbob'?s\s+heating(?:\s*(?:&|and)\s*air)?\b/i,
  /\bwind\s*bender\b/i,
  /\bwindbenderohio\.com\b/i,
  /\bfourseasonsheatingcooling\.com\b/i,
  /\bmorris[-\s]?jenkins\b/i,
  /\bberkeys\b/i,
  /\bbakerbrothersplumbing\b/i,
  /\bgeorgebrazil\b/i,
  /\bchampionair\b/i,
  /\bpremierishere\.com\b/i,
  /\bsummersphc\.com\b/i,
  /\bandersonpha\.com\b/i,
  /\bbillhowe\.com\b/i,
  /\bpeterman\s*brothers\b/i,
  /\bpetermanhvac\.com\b/i,
  /\bwilliamscomfortair\.com\b/i,
  /\bvarsityzone\.com\b/i,
  /\bvarsity\s+zone\b/i,
  /\bstanley\s+steemer\b/i,
  /\bstanleysteemer\.com\b/i,
  /\bdaikin\s+applied\b/i,
  /\bdaikinapplied\.com\b/i,
  /\bhomedepot\.com\b/i,
  /\bthe\s+home\s+depot\b/i,
];

const AFFILIATE_DOMAIN_PATTERNS = [
  /(^|\.)emergency-[a-z0-9-]+\./i,
  /[a-z0-9-]+-pros\./i,
  /[a-z0-9]{4,}pros(?:phoenix|dallas|austin|carmel|indy|chicago|miami|hvac|plumbing|roofing|air|ac)\./i,
  /airconditioneremergency\./i,
  /emergencyhvacservices\./i,
  /emergency-hvac-repair\./i,
  /hvacacrepair\.org/i,
  /brentwoodhvacrepair\./i,
  /topchoiceheatingairconditioning/i,
  /near-?me(?:llc)?\./i,
  /\b(yelp|angi|angieslist|homeadvisor|thumbtack|networx|bark|porch|modernize|craftjack|expertise|mapquest|yellowpages|bbb)\.com$/i,
];

const COMPETITOR_AI_AND_CALLCENTER_PATTERNS = [
  /\bavoca\.ai\b/i,
  /\bavoca\s+ai\b/i,
  /\bpowered\s+by\s+avoca\b/i,
  /\bsmith\.ai\b/i,
  /\bruby\s+receptionists?\b/i,
  /\bnexa\s+receptionists?\b/i,
  /\bjill'?s\s+office\b/i,
  /\bgoodcall\.com\b/i,
  /\bservicebird\b/i,
  /\bzyratalk\b/i,
  /\bdedicated\s+24\/?7\s+(?:in-house\s+)?call\s+center\b/i,
];

const HOT_BELT_HINT = /\b(phoenix|tucson|mesa|scottsdale|chandler|gilbert|glendale,\s*az|arizona|az|miami|tampa|orlando|jacksonville|fort\s+lauderdale|west\s+palm|florida|fl|las\s+vegas|henderson|nevada|nv|austin|houston|san\s+antonio|dallas|fort\s+worth|prosper|celina|fulshear|katy|sugar\s+land|tx|los\s+angeles|san\s+diego|riverside|irvine|anaheim|fresno|palm\s+springs|honolulu|hawaii|hi|louisiana|la)\b/i;
const COLD_BELT_HINT = /\b(carmel|zionsville|indianapolis|fishers|noblesville|indiana|in|dublin|columbus|powell|westerville|cleveland|cincinnati|ohio|oh|brentwood|franklin|nashville|tennessee|tn|chicago|illinois|il|detroit|michigan|mi|minneapolis|minnesota|mn|milwaukee|wisconsin|wi|denver|colorado|co|seattle|bellevue|spokane|tacoma|vancouver,\s*wa|washington|wa|portland|eugene|oregon|or|buffalo|rochester|syracuse|albany|new\s+york|ny|boston|massachusetts|ma|pennsylvania|pa|new\s+jersey|nj|utah|ut)\b/i;

export function getCityClimateProfile(city = '') {
  const c = String(city || '').trim();
  const month = new Date().getUTCMonth() + 1; // 1..12
  const isWinterMonths = month >= 11 || month <= 3;

  if (HOT_BELT_HINT.test(c) && !/\breno\b/i.test(c)) {
    return {
      belt: 'hot_belt',
      label: isWinterMonths ? 'Hot-Belt Cooling / Mild Heating' : 'Peak Cooling Climate',
      forbidTerms: ['furnace', 'snowmelt', 'freeze-up'],
      activeUrgency: true,
    };
  }
  if (COLD_BELT_HINT.test(c) || /\breno\b/i.test(c)) {
    return {
      belt: 'cold_belt',
      label: isWinterMonths ? 'Cold-Belt Winter Freeze / No-Heat Urgency' : 'Four-Season HVAC & Pipe Urgency',
      forbidTerms: [],
      activeUrgency: true,
    };
  }
  return {
    belt: 'mixed',
    label: 'Active Residential Emergency Market',
    forbidTerms: [],
    activeUrgency: Boolean(c && c !== 'US'),
  };
}

export function isAffiliateShellDomain(url = '', visibleText = '') {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const host = u.hostname.toLowerCase();
    if (AFFILIATE_DOMAIN_PATTERNS.some((p) => p.test(host))) {
      return { isAffiliate: true, reason: `Matched affiliate/directory domain pattern (${host})` };
    }
    const parts = host.split('.');
    // Detect city-subdomain scraper shells (e.g. austin.emergencyacpros.com)
    if (parts.length >= 3) {
      const sub = parts[0];
      if (!new Set(['www', 'm', 'web', 'book', 'app', 'schedule', 'mail', 'shop', 'portal', 'blog']).has(sub)) {
        if (/(hvac|plumb|roof|electric|repair|cooling|heating|service|drain)/i.test(parts[1])) {
          return { isAffiliate: true, reason: `City-subdomain lead scraper shell (${host})` };
        }
      }
    }
  } catch (e) {}

  if (/\b(?:we\s+connect\s+you\s+with\s+local\s+contractors|third-party\s+lead\s+network|matched\s+with\s+independent\s+pros)\b/i.test(visibleText || '')) {
    return { isAffiliate: true, reason: 'Lead-broker / affiliate disclaimer detected on page' };
  }
  return { isAffiliate: false, reason: null };
}

export function isEnterpriseOrPeChain(url = '', companyName = '', visibleText = '', email = '') {
  const target = `${url} ${companyName} ${email || ''} ${(visibleText || '').slice(0, 6000)}`;
  for (const pat of HARD_BLOCKED_CHAIN_PATTERNS) {
    if (pat.test(target)) {
      return { matched: true, reason: `Matched PE / National Franchise / Enterprise blocklist (${pat.source.replace(/\\b/g, '')})` };
    }
  }
  return { matched: false, reason: null };
}

export function detectSchedulingStack(visibleText = '', rawSignals = {}, lead = {}) {
  const hay = `${visibleText || ''} ${rawSignals.stackText || ''}`.toLowerCase();
  const explicit = lead.schedulingStack || rawSignals.detectedStack || '';
  const detected = [];

  if (/housecallpro\.com|housecall\s*pro/i.test(hay) || explicit === 'Housecall Pro') detected.push('Housecall Pro');
  if (/getjobber\.com|clienthub\.getjobber|\bjobber\b/i.test(hay) || explicit === 'Jobber') detected.push('Jobber');
  if (/leadconnectorhq\.com|msgsndr\.com|gohighlevel/i.test(hay) || explicit === 'GoHighLevel') detected.push('GoHighLevel');
  if (
    /(?<![a-z0-9-])calendly\.com(?![a-z0-9-])|(?<![a-z0-9-])(?:app\.)?cal\.com(?![a-z0-9-])|calendar\.google\.com|google\s+calendar|scheduleonce/i.test(
      hay
    ) ||
    explicit === 'Google Calendar'
  ) {
    detected.push('Google Calendar');
  }
  if (/outlook\.office365\.com|outlook\.office\.com|bookings\.microsoft\.com|microsoft\s+bookings/i.test(hay) || explicit === 'Outlook') detected.push('Outlook');
  const hasServiceTitan = /servicetitan\.com|scheduleengine/i.test(hay) || explicit === 'ServiceTitan';
  if (hasServiceTitan) detected.push('ServiceTitan');

  const directCompatible = detected.filter((s) => s !== 'ServiceTitan');
  if (directCompatible.length > 0) {
    return {
      stackName: directCompatible[0],
      allDetected: detected,
      compatible: true,
      isServiceTitan: false,
      earned: 10,
      detail: `Compatible stack verified: ${directCompatible.join(', ')}`,
    };
  }

  if (hasServiceTitan) {
    const agreedFallback = Boolean(lead.serviceTitanFallbackAgreed || rawSignals.serviceTitanFallbackAgreed);
    return {
      stackName: 'ServiceTitan (Email/Booking Fallback)',
      allDetected: detected,
      compatible: true,
      isServiceTitan: true,
      requiresFallbackAgreement: !agreedFallback,
      earned: agreedFallback ? 10 : 6,
      detail: agreedFallback
        ? 'ServiceTitan fallback approved by owner'
        : 'ServiceTitan detected — accepted with email/booking-request fallback',
    };
  }

  // Standard contractor contact form / direct phone lines onboard directly onto SureGreet Google Calendar / Cal.com
  if (lead.hasHtmlForm || lead.phone) {
    return {
      stackName: 'Google Calendar / Cal.com Ready',
      allDetected: ['Standard Form / Phone Dispatch'],
      compatible: true,
      isServiceTitan: false,
      earned: 9,
      detail: 'No legacy enterprise lock-in; ready for Google Calendar / Cal.com sync',
    };
  }

  return {
    stackName: 'Unknown',
    allDetected: [],
    compatible: false,
    isServiceTitan: false,
    earned: 0,
    detail: 'No compatible scheduling workflow verified',
  };
}

function extractFleetSize(visibleText) {
  if (!visibleText) return null;
  const patterns = [
    /(?<![#no.\s]\d?\s*)\b(\d{1,3})\s+(?:fully\s+stocked\s+)?(?:service\s+)?trucks?\b/i,
    /\b(\d{1,3})\s+(?:service\s+)?vans?\b/i,
    /\b(\d{1,3})\s+(?:service\s+)?vehicles?\b/i,
    /\bfleet\s+of\s+(?:over\s+)?(\d{1,3})\b/i,
    /(?<![#.])\b(\d{1,2})\s+(?:certified\s+|nates?-certified\s+|licensed\s+)?technicians?\b/i,
  ];
  for (const p of patterns) {
    const m = visibleText.match(p);
    if (m) {
      const idx = m.index ?? 0;
      const before = visibleText.slice(Math.max(0, idx - 8), idx).toLowerCase();
      if (/#$|no\.?\s*$|number\s*$/i.test(before)) continue;
      const val = parseInt(m[1], 10);
      if (val >= 1 && val <= 200) return val;
    }
  }
  return null;
}

function extractYearsInBusiness(visibleText, explicitYears = null) {
  if (Number.isFinite(Number(explicitYears)) && Number(explicitYears) > 0) {
    return Number(explicitYears);
  }
  if (!visibleText) return null;
  const currentYear = new Date().getFullYear();

  const sinceMatch = visibleText.match(/\b(?:since|est\.?|established|founded(?:\s+in)?|serving\s+[^.]{0,30}\s+since)\s+(19[3-9]\d|20[0-2]\d)\b/i);
  if (sinceMatch) {
    const yr = parseInt(sinceMatch[1], 10);
    if (yr >= 1930 && yr <= currentYear) return Math.max(1, currentYear - yr);
  }

  const yrsMatch = visibleText.match(/\b(?:over\s+)?(\d{1,2})\+?\s+years?\s+(?:of\s+)?(?:combined\s+)?(?:hvac|plumbing|roofing|electrical|service|experience|in\s+business)\b/i);
  if (yrsMatch) {
    const y = parseInt(yrsMatch[1], 10);
    if (y >= 1 && y <= 90) return y;
  }
  return null;
}

function extractReviewMetrics(visibleText, jsonLd = null, explicitReviews = null, explicitRating = null) {
  let reviewCount = explicitReviews ?? jsonLd?.reviewCount ?? null;
  let googleRating = explicitRating ?? jsonLd?.ratingValue ?? null;

  if (visibleText) {
    if (reviewCount === null) {
      const revPatterns = [
        /\b([\d,]{2,6})\+?\s*(?:verified\s+)?(?:google|customer|five[- ]star|5[- ]star)\s+reviews?\b/i,
        /\bbased\s+on\s+([\d,]{2,6})\+?\s*reviews?\b/i,
        /\bover\s+([\d,]{2,6})\s*(?:5[- ]star\s+)?reviews?\b/i,
        /\b([\d,]{2,6})\+?\s*reviews?\s+(?:on\s+google|with|and)\b/i,
        /\b([\d,]{2,6})\+?\s+reviews?\b/i,
        /\(\s*([\d,]{2,5})\s*(?:reviews?|ratings?)\s*\)/i,
      ];
      for (const p of revPatterns) {
        const m = visibleText.match(p);
        if (m) {
          const val = parseInt(m[1].replace(/,/g, ''), 10);
          // Skip obvious calendar years like "2024 reviews" or "2025 reviews"
          if (val >= 2015 && val <= 2030 && !/(?:google|customer|five[- ]star|5[- ]star|over|based\s+on)/i.test(m[0])) {
            continue;
          }
          if (val >= 1 && val <= 50000) {
            reviewCount = val;
            break;
          }
        }
      }
    }

    if (googleRating === null) {
      const ratePatterns = [
        /\b([34]\.\d|5\.0)\s*(?:out\s+of\s+5|\/\s*5|stars?|★)\b/i,
        /\brated\s+([34]\.\d|5\.0)\b/i,
      ];
      for (const p of ratePatterns) {
        const m = visibleText.match(p);
        if (m) {
          const r = parseFloat(m[1]);
          if (r >= 3.0 && r <= 5.0) {
            googleRating = Number(r.toFixed(1));
            break;
          }
        }
      }
    }
  }

  return { reviewCount, googleRating };
}

function detectResidentialFocus(visibleText = '', lead = {}) {
  const categoryStr = String(lead.category || '');
  const hay = `${visibleText || ''} ${lead.clinicName || ''} ${lead.treatment || ''} ${categoryStr}`;
  const isWrongGmbCategory =
    /\b(?:heating\s+equipment\s+supplier|plumbing\s+supply\s+store|bathroom\s+supply\s+store|bathroom\s+remodeler|equipment\s+supplier|appliance\s+repair\s+service|home\s+inspector|property\s+maintenance|carpet\s+cleaning\s+service|building\s+materials\s+store|handyman(?:\/handywoman\/handyperson)?|general\s+contractor|remodeler|manufacturer|tool\s+store|consultant|carmel,\s*in\s*\d{5})\b/i.test(
      categoryStr
    );
  const hasExplicitCommercialOnlyPhrase =
    /\b(?:wholesale\s+supply|parts\s+distributor|supply\s+house|parts\s+wholesale|equipment\s+distributor|hvac\s+(?:supply|distributor|wholesale)|plumbing\s+(?:supply|wholesale)|electrical\s+supply|commercial\s+(?:&|and)\s+industrial(?:\s+only)?|we\s+do\s+not\s+service\s+residential|no\s+residential(?:\s+(?:calls?|service|work|jobs?))?|new\s+construction(?:\s+bids?)?\s+only|industrial\s+mechanical\s+contractor(?:\s+only)?)\b/i.test(
      hay
    ) ||
    (/(?<!light\s)(?<!&\s)(?<!and\s)\bcommercial\s+only\b/i.test(hay) &&
      !/\bresidential\b[^.]{0,35}\b(?:&|and|\/)?\s*(?:light\s+)?commercial(?:\s+services?)?\s+only\b/i.test(hay));
  const isWrongCategory =
    isWrongGmbCategory ||
    hasExplicitCommercialOnlyPhrase ||
    (/\b(?:commercial\s+hvac|commercial\s+mechanical|industrial\s+refrigeration|design-build\s+mechanical)\b/i.test(hay) &&
      !/\b(?:residential|homeowner|homeowners|home\s+comfort|your\s+home|house|furnace|heat\s+pump|ac\s+repair)\b/i.test(hay));

  if (isWrongCategory) {
    return { pass: false, detail: 'Wrong category: Commercial-only, Wholesale Supply, Parts Distributor, or New-Construction-only' };
  }

  const isSecurityWall = /\b(?:just\s+a\s+moment|performing\s+security\s+verification|enable\s+javascript\s+and\s+cookies)\b/i.test(visibleText || '');
  const tradeSiteRe = /\b(?:hvac|heating|cooling|air\s+conditioning|plumb|roof|electric|furnace|heat\s+pump|water\s+heater|drain|duct|restoration|flood|thermostat|compressor)\b/i;
  if (visibleText && visibleText.length >= 140 && !isSecurityWall && !tradeSiteRe.test(visibleText)) {
    return { pass: false, detail: 'Wrong category: Live website content is off-topic (no residential trade services found)' };
  }

  const hasResidentialSignals =
    /\b(?:residential|homeowner|homeowners|your\s+home|ac\s+repair|furnace|water\s+heater|drain|roof\s+repair|panel\s+upgrade|water\s+damage|emergency\s+(?:hvac|plumbing|heating|cooling|electrical|roofing))\b/i.test(
      hay
    );
  const hasTradeSignal = tradeSiteRe.test(hay);
  return {
    pass: hasResidentialSignals || hasTradeSignal || Boolean(lead.niche && lead.niche !== 'medspa'),
    detail: hasResidentialSignals
      ? 'Verified US residential home-service contractor'
      : hasTradeSignal
      ? 'Home-service contractor trade verified'
      : 'Residential service unconfirmed',
  };
}

export function isTollFreePhone(phone = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (ten.length !== 10) return null;
  return TOLL_FREE_AREA_CODES.has(ten.slice(0, 3));
}

export function isKeywordStuffedLeadBroker(clinicName = '', streetAddress = '', url = '', visibleText = '') {
  const name = String(clinicName || '').trim();
  const hasStreet = Boolean(String(streetAddress || '').trim());
  const stuffedRe =
    /^(?:24\/?7\s+)?(?:emergency|same[- ]day|best|top|affordable|fast|local|reliable|24\/?7)\s+(?:ac|air\s+conditioning|hvac|heating(?:\s*(?:&|and)\s*(?:air|cooling))?|plumbing|plumber|roofing|roofer|electrical|electrician)\s+(?:repair|service|services|contractors?|company|pros)(?:\s+(?:in|near))?(?:\s+[a-z0-9'.-]+){0,4}$/i;
  if (name && stuffedRe.test(name) && !hasStreet) {
    return { matched: true, reason: `Keyword-stuffed broker listing without street address ("${name}")` };
  }
  const aff = isAffiliateShellDomain(url, visibleText);
  if (aff.isAffiliate) return { matched: true, reason: aff.reason };
  return { matched: false, reason: null };
}

export function scoreReviewVolume(reviewCount) {
  if (reviewCount === null || reviewCount === undefined || !Number.isFinite(Number(reviewCount))) {
    return { earned: 0, tier: 'Unverified' };
  }
  const rc = Number(reviewCount);
  if (rc >= 20 && rc <= 250) return { earned: 15, tier: `${rc} reviews (20–250 sweet spot)` };
  if (rc >= 251 && rc <= 500) return { earned: 8, tier: `${rc} reviews (251–500 tier)` };
  if (rc >= 15 && rc <= 19) return { earned: 5, tier: `${rc} reviews (15–19 tier)` };
  return { earned: 0, tier: `${rc} reviews (out of 15–500 range)` };
}

export function scoreStarRating(googleRating) {
  if (googleRating === null || googleRating === undefined || !Number.isFinite(Number(googleRating))) {
    return { earned: 0, tier: 'Rating N/A' };
  }
  const r = Number(googleRating);
  if (r >= 4.5 && r <= 5.0) return { earned: 10, tier: `${r}* (4.5–5.0 sweet spot)` };
  if (r >= 4.0 && r < 4.5) return { earned: 5, tier: `${r}* (4.0–4.4 tier)` };
  return { earned: 0, tier: `${r}* (<4.0 disqualified)` };
}

function detectIntakeFriction(lead, auditData, visibleText) {
  const signals = [];
  const text = visibleText || '';

  const failedMysteryCall = Boolean(lead.mysteryCallFailed || auditData?.failedMysteryCall);
  const hasStaticForm = Boolean(
    auditData?.hasStaticForm ||
      (lead.hasHtmlForm && !lead.hasLiveScheduler) ||
      (/request\s+(?:a\s+|an\s+)?(?:quote|estimate|service|appointment|callback)|fill\s+out\s+(?:the\s+|our\s+)?form|contact\s+us\s+today/i.test(text) &&
        !lead.hasLiveScheduler)
  );
  const gmbHoursStr = String(lead.gmbHours || '');
  const gmbClosedHours =
    Boolean(lead.closedEveningsOrWeekends) ||
    (/(?:^|\b)Closed\b/i.test(gmbHoursStr) && /(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|\d+\s*AM)/i.test(gmbHoursStr)) ||
    /Closes?\s+(?:4|5|6)(?::00)?\s*PM/i.test(gmbHoursStr);
  const gmbOpen24With247Site =
    /Open\s+24\s*hours/i.test(gmbHoursStr) &&
    /24\s*\/\s*7\s*(?:emergency|service|dispatch|hours)/i.test(text);
  const siteHoursClosed =
    /(?:mon|monday)[\s–-]+(?:fri|friday)[^.]{0,40}(?:4:30|5:00|5pm|5\s*pm|5:30|6:00|17:00)/i.test(text) ||
    /closes?\s+at\s+(?:5|5:00|6|6:00)\s*pm|closed\s+(?:sat|sun|saturday|sunday|weekends?)/i.test(text) ||
    /(?:7|8)(?::\d{2})?\s*am\s*[-–to]+\s*(?:4|5|6)(?::\d{2})?\s*pm/i.test(text) ||
    (lead.jsonLd?.openingHours || []).some((h) => /17:00|17:30|18:00|5:00\s*pm/i.test(h));
  const closesAt5OrWeekends = gmbClosedHours || (!gmbOpen24With247Site && siteHoursClosed);
  const hasReviewComplaints = Boolean(
    auditData?.hasVoicemailComplaint ||
      /called\s+twice|nobody\s+picked\s+up|never\s+called\s+back|straight\s+to\s+voicemail|hard\s+to\s+reach|no\s+call\s*back|slow\s+callback/i.test(text)
  );
  const mentionsAfterHours = Boolean(auditData?.mentionsAfterHours) || /after[- ]hours|voicemail|left\s+a\s+message|next\s+business\s+day/i.test(text);

  if (failedMysteryCall) signals.push('Failed mystery test call (voicemail / unanswered)');
  if (hasStaticForm) signals.push('Emergency / quote page routes to static web form');
  if (closesAt5OrWeekends) signals.push('Closes ~5 PM or closed weekends (100+ unstaffed hrs/wk)');
  if (hasReviewComplaints) signals.push('Reviews mention missed calls / slow callbacks');
  if (mentionsAfterHours && signals.length === 0) signals.push('After-hours voicemail gap noted');

  return {
    hasFriction: signals.length > 0,
    failedMysteryCall,
    hasStaticForm,
    closesAt5OrWeekends,
    hasReviewComplaints,
    signals,
  };
}

function detectHighTicket(visibleText, lead) {
  const combined = `${visibleText || ''} ${lead.treatment || ''} ${(lead.allTreatments || []).join(' ')}`;
  return (
    /system\s+replacement|full\s+replacement/i.test(combined) ||
    /\b(hvac|ac|air\s+conditioning|furnace|heat\s+pump|water\s+heater|roof|panel|generator)\s+(replacement|installation|install|upgrade)\b/i.test(
      combined
    ) ||
    /\bnew\s+(hvac|ac|cooling|heating|roof|generator)\s+system\b/i.test(combined) ||
    /\bfinancing\s+available|monthly\s+payments|maintenance\s+(?:plan|membership|club)|service\s+agreement\b/i.test(combined) ||
    /\$\s*(?:[2-9],?\d{3}|[1-9]\d,?\d{3})\b/.test(combined)
  );
}

function evaluateOwnerIdentity(lead) {
  const doc = (lead.doctorName || '').trim();
  const email = (lead.email || '').trim().toLowerCase();
  const [emailLocal = '', emailDomain = ''] = email.includes('@') ? email.split('@') : ['', ''];
  const isGenericEmail = !emailLocal || GENERIC_EMAIL_LOCALS.has(emailLocal);
  const isFreeWebmail = Boolean(emailDomain && FREE_WEBMAIL_DOMAINS.has(emailDomain));
  const isFakeEmail =
    Boolean(emailLocal && FAKE_EMAIL_LOCALS.has(emailLocal)) ||
    /^email(?:info|sales|contact|admin|service|support|office|hello)/i.test(emailLocal) ||
    /^(?:com|net|org|io|co|biz|info|us)[a-z]{2,}$/i.test(emailDomain.split('.').pop() || '');
  const isPlaceholderDoc = isPlaceholderOwnerName(doc, lead.clinicName || '', lead.city || '');

  const hasVerifiedOwnerName = !isPlaceholderDoc;
  const hasPhone = Boolean(lead.phone);
  const isTollFree = hasPhone ? isTollFreePhone(lead.phone) === true : false;
  const hasLocalPhone = hasPhone && !isTollFree;
  const hasCleanDomainEmail = Boolean(email) && !isFreeWebmail && !isFakeEmail && !isGenericEmail;
  const hasCompanyDomainEmailWithOwner = Boolean(email) && !isFreeWebmail && !isFakeEmail && hasVerifiedOwnerName;
  const cleanEmailAndOwnerEarned = hasCleanDomainEmail || hasCompanyDomainEmailWithOwner ? 5 : 0;

  let detail = 'Missing clean company domain email + verified owner name';
  if (cleanEmailAndOwnerEarned === 5) {
    const cleanName = hasVerifiedOwnerName ? doc.replace(/\s*\([^)]+\)/g, '') : emailLocal;
    detail = `Clean domain email (${email}) + owner (${cleanName})`;
  } else if (isFreeWebmail || isFakeEmail) {
    detail = `Non-business / placeholder email (${email})`;
  } else if (email && isGenericEmail) {
    detail = `Generic inbox (${email}) with no verified owner name`;
  }

  return {
    passesMustHave: cleanEmailAndOwnerEarned > 0 && hasLocalPhone,
    hasVerifiedOwnerName,
    hasCleanDomainEmail,
    isGenericEmail,
    isFreeWebmail,
    isFakeEmail,
    hasPhone,
    hasLocalPhone,
    isTollFree,
    earned: cleanEmailAndOwnerEarned,
    detail,
  };
}

/**
 * Part 3 Action Tier Mapping:
 *   80-100 -> Grade A (Put on Sheet -> Priority #1: Mystery Call + Cold Call + Custom Email + DM)
 *   60-79  -> Grade B (Put on Sheet -> Priority #2: Automated 4-Step Email Sequence + DM)
 *   0-59   -> Grade C (AUTO-DISCARD -> Never enters your Google Sheet)
 */
export function getRatePointTier(score, hardPass = true) {
  if (!hardPass || score < 60) {
    return {
      grade: 'C',
      tier: 'Grade C',
      label: 'Grade C · Auto-Discard (0–59)',
      protocol: 'AUTO-DISCARD → Never enters your Google Sheet.',
      color: 'rose',
    };
  }
  if (score >= 80) {
    return {
      grade: 'A',
      tier: 'Grade A',
      label: 'Grade A · Priority #1 (80–100)',
      protocol: 'Put on Sheet → Priority #1: Mystery Call + Cold Call + Custom Email + DM.',
      color: 'emerald',
    };
  }
  return {
    grade: 'B',
    tier: 'Grade B',
    label: 'Grade B · Priority #2 (60–79)',
    protocol: 'Put on Sheet → Priority #2: Automated 4-Step Email Sequence + DM.',
    color: 'cyan',
  };
}

/**
 * Full Qualification Gate:
 *  - Runs Automatic Disqualifiers (Hard Blocklist)
 *  - Evaluates 6 Hard Must-Haves (ANY NO = Instant Skip)
 *  - Computes 100-Point Matrix (Pain 35 + Fit/Urgency 25 + Ability 20 + Ease/Reach 20)
 */
export function qualifyLead(lead, auditData = null, minScore = DEFAULT_QUALIFY_THRESHOLD) {
  const visibleText =
    lead.visibleText ||
    (lead.rawHtml || '')
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const { reviewCount, googleRating } = extractReviewMetrics(visibleText, lead.jsonLd, lead.reviewCount, lead.googleRating);
  const fleetSize = lead.fleetSize ?? extractFleetSize(visibleText);
  const yearsInBusiness = extractYearsInBusiness(visibleText, lead.yearsInBusiness);
  const streetAddress = String(lead.streetAddress || lead.jsonLd?.streetAddress || '').trim();

  // ── PART 1: INSTANT DISQUALIFIERS (0 Points — Auto-Reject Before Scoring) ─
  const blocklistHits = [];

  if (reviewCount !== null && reviewCount > 500) {
    blocklistHits.push(`Review count ${reviewCount} > 500 (large enterprise / call center)`);
  }
  if (reviewCount !== null && reviewCount < 15) {
    blocklistHits.push(`Review count ${reviewCount} < 15 (too small for $1,000/mo budget)`);
  }
  if (googleRating !== null && googleRating < 4.0) {
    blocklistHits.push(`Rating ${googleRating}★ < 4.0★ minimum reputation threshold`);
  }

  const isDeadOrNoContact =
    !lead.phone ||
    !lead.url ||
    lead.dataSource === 'unreachable' ||
    /\b(?:domainmarket|this\s+domain\s+is\s+(?:actively\s+listed\s+)?for\s+sale|domain\s+for\s+sale|account\s+suspended|domain\s+is\s+parked|file\s+not\s+found\s*\(\s*404|target\s+url\s+returned\s+error\s+404|to\s+match\s+you\s+with\s+local\s+service\s+providers)\b/i.test(
      `${lead.clinicName || ''} ${visibleText}`
    );
  if (isDeadOrNoContact) {
    blocklistHits.push(
      !lead.phone
        ? 'No phone number found'
        : lead.dataSource === 'unreachable' || !lead.url
        ? 'Broken or unreachable website'
        : 'Parked or dead business site'
    );
  }

  const isClosedStatus =
    lead.businessStatus === 'CLOSED_TEMPORARILY' ||
    lead.businessStatus === 'CLOSED_PERMANENTLY' ||
    lead.isClosed === true ||
    /\b(?:temporarily\s+closed|permanently\s+closed)\b/i.test(visibleText);
  const isStaleReviews =
    Boolean(auditData?.noRecentReviews6Mo || lead.noRecentReviews6Mo) ||
    (lead.lastReviewMonthsAgo !== undefined && lead.lastReviewMonthsAgo !== null && Number(lead.lastReviewMonthsAgo) > 6);
  if (isClosedStatus || isStaleReviews) {
    blocklistHits.push(isClosedStatus ? 'Inactive profile: marked Temporarily/Permanently Closed' : 'Inactive profile: most recent Google review > 6 months old');
  }

  const residential = detectResidentialFocus(visibleText, lead);
  if (!residential.pass) {
    blocklistHits.push(residential.detail);
  }

  const chainCheck = isEnterpriseOrPeChain(lead.url, lead.clinicName, visibleText, lead.email);
  const isMultiLocChain = lead.multiLocation?.isMultiLocation === true || chainCheck.matched;
  if (isMultiLocChain) {
    blocklistHits.push(chainCheck.reason || `PE chain / national franchise: ${lead.multiLocation?.reason || 'blocked'}`);
  }

  const hasCompetitorAi =
    Boolean(lead.hasCompetitorAi || auditData?.hasCompetitorAi) ||
    COMPETITOR_AI_AND_CALLCENTER_PATTERNS.some((p) => p.test(visibleText));
  if (hasCompetitorAi) {
    blocklistHits.push('Existing Voice AI or dedicated 24/7 call center detected');
  }

  const agencyBlock = isBlockedAgencyOrTemplateLead({
    clinicName: lead.clinicName,
    url: lead.url,
    email: lead.email,
    visibleText,
  });
  if (agencyBlock.blocked) {
    blocklistHits.push(agencyBlock.reason);
  }

  const brokerCheck = isKeywordStuffedLeadBroker(lead.clinicName, streetAddress, lead.url, visibleText);
  const affiliateCheck = isAffiliateShellDomain(lead.url, visibleText);
  if (brokerCheck.matched) {
    blocklistHits.push(brokerCheck.reason);
  } else if (affiliateCheck.isAffiliate) {
    blocklistHits.push(affiliateCheck.reason);
  }

  const isFamilyOwned =
    !isMultiLocChain &&
    (lead.multiLocation?.isFamilyOwned || /family[- ]owned|family[- ]operated|locally owned|since 19\d\d/i.test(visibleText));

  const owner = evaluateOwnerIdentity(lead);
  const stack = detectSchedulingStack(visibleText, { stackText: lead.stackText, detectedStack: lead.schedulingStack }, lead);
  const pain = detectIntakeFriction(lead, auditData, visibleText);
  const climate = getCityClimateProfile(lead.city);

  const fleetInRange =
    (reviewCount === null || (reviewCount >= 15 && reviewCount <= 500)) &&
    (fleetSize === null || (fleetSize >= 2 && fleetSize <= 15));

  const parsedMin = minScore !== undefined && minScore !== null && minScore !== '' ? Number(minScore) : DEFAULT_QUALIFY_THRESHOLD;
  const threshold = Number.isFinite(parsedMin) ? Math.min(Math.max(parsedMin, 0), 100) : DEFAULT_QUALIFY_THRESHOLD;

  const hasTeamOrFleetPhotoSignals =
    Boolean(lead.hasFleetPhotos || auditData?.hasFleetPhotos) ||
    Boolean(streetAddress && /truck|van|fleet|our\s+team|meet\s+the\s+team|uniform/i.test(visibleText));

  const mustHaves = {
    reviewCountValid: {
      label: '15–500 Reviews',
      pass: reviewCount === null ? true : reviewCount >= 15 && reviewCount <= 500,
      detail: reviewCount !== null ? `${reviewCount} reviews` : 'Reviews unpublished',
    },
    ratingValid: {
      label: '4.0+ Star Rating',
      pass: googleRating === null ? true : googleRating >= 4.0,
      detail: googleRating !== null ? `${googleRating}★` : 'Rating N/A',
    },
    residentialFocus: {
      label: 'US Residential Focus',
      pass: residential.pass,
      detail: residential.detail,
    },
    independentOwnership: {
      label: 'Independent Owner (No PE/Broker)',
      pass: !isMultiLocChain && !brokerCheck.matched && !affiliateCheck.isAffiliate,
      detail: isMultiLocChain ? 'Failed — PE / Franchise' : brokerCheck.matched ? brokerCheck.reason : 'Independent local contractor',
    },
    localPhoneActive: {
      label: 'Active Local Phone & Website',
      pass: !isDeadOrNoContact && owner.hasLocalPhone,
      detail: !lead.phone ? 'Missing phone' : owner.isTollFree ? 'Toll-free line (800/888/877)' : `Local line (${lead.phone})`,
    },
    verifiableIntakeFriction: {
      label: 'Pain / After-Hours Leak',
      pass: pain.hasFriction,
      detail: pain.hasFriction ? pain.signals[0] : 'No closed-hours, form-leak, or callback complaint confirmed',
    },
    // Preserve UI aliases cleanly
    goldilocksFleet: {
      label: '2–15 Trucks / 20–250 Sweet Spot',
      pass: fleetInRange,
      detail: reviewCount !== null ? `${reviewCount} reviews` : fleetSize ? `${fleetSize} trucks` : 'Unpublished',
    },
    verifiablePhoneAndOwner: {
      label: 'Clean Email & Owner',
      pass: owner.earned === 5,
      detail: owner.detail,
    },
    compatibleStack: {
      label: 'Compatible Stack',
      pass: stack.compatible,
      detail: stack.detail,
    },
  };

  const hasAnyAds = Boolean(
    lead.isSponsored ||
      lead.adSignals?.isSponsored ||
      lead.adSignals?.lsaVerified ||
      lead.adSignals?.confirmedGoogleAds ||
      lead.adSignals?.googleAds ||
      lead.adSignals?.metaPixel ||
      lead.adSignals?.gtmOrGtag ||
      lead.adSignals?.tikTokPixel ||
      lead.adSignals?.hasPaidAds
  );

  const eyeTest = {
    reviewsInRange:
      reviewCount !== null
        ? {
            pass: reviewCount >= 15 && reviewCount <= 500,
            value: reviewCount,
            label:
              reviewCount >= 20 && reviewCount <= 250
                ? `${reviewCount} reviews (+15 sweet spot)`
                : reviewCount >= 15 && reviewCount <= 500
                ? `${reviewCount} reviews (in 15–500 range)`
                : `${reviewCount} reviews (auto-disqualified)`,
          }
        : { pass: null, value: null, label: 'Reviews unpublished on site' },
    familyOwned: mustHaves.independentOwnership,
    painConfirmed: mustHaves.verifiableIntakeFriction,
    activeAds: {
      pass: hasAnyAds,
      label: lead.isSponsored || lead.adSignals?.lsaVerified
        ? 'Sponsored / LSA Active (+15)'
        : hasAnyAds
        ? 'Google / FB Pixel Active (+15)'
        : 'No paid acquisition tags detected',
    },
  };

  // Part 1 Instant Reject -> Strictly 0 Points before scoring
  if (blocklistHits.length > 0) {
    const zeroBreakdown = {
      fleetAndReputation: { label: '1. Fleet & Reputation', max: 25, earned: 0, pass: false, subScores: { reviewVolume: 0, starRating: 0 }, detail: 'Auto-rejected in Part 1 (0 pts)' },
      painSignals: { label: '2. Pain & After-Hours', max: 35, earned: 0, pass: false, subScores: { closedHours: 0, staticForm: 0, reviewComplaints: 0, mysteryCall: 0 }, detail: 'Auto-rejected in Part 1 (0 pts)' },
      paidAndSeasonal: { label: '3. Ads & Weather', max: 20, earned: 0, pass: false, subScores: { adSpend: 0, seasonalUrgency: 0 }, detail: 'Auto-rejected in Part 1 (0 pts)' },
      reachability: { label: '4. Reachability & Shop', max: 20, earned: 0, pass: false, subScores: { localAreaCode: 0, verifiedShopPhotos: 0, cleanEmailOwner: 0 }, detail: 'Auto-rejected in Part 1 (0 pts)' },
      fitAndUrgency: { label: '1. Fleet & Reputation', max: 25, earned: 0, pass: false, detail: 'Part 1 auto-discard' },
      abilityToBuy: { label: '3. Ads & Weather', max: 20, earned: 0, pass: false, detail: 'Part 1 auto-discard' },
      easeAndReach: { label: '4. Reachability & Shop', max: 20, earned: 0, pass: false, detail: 'Part 1 auto-discard' },
      intakeFriction: { label: '2. Pain & After-Hours', max: 35, earned: 0, pass: false, detail: 'Part 1 auto-discard' },
      fleetSize: { label: 'Reviews / Fleet', max: 15, earned: 0, pass: false, detected: fleetSize, detail: 'Part 1 auto-discard' },
      ownership: { label: 'Independent Owner', max: 20, earned: 0, pass: false, detail: blocklistHits[0] },
      adSpend: { label: 'Ads / Pixel', max: 15, earned: 0, pass: false, hasLSA: false, hasGoogleAds: false, detail: 'Part 1 auto-discard' },
      highTicket: { label: 'Star Rating', max: 10, earned: 0, pass: false, detail: 'Part 1 auto-discard' },
      ownerContact: { label: 'Email & Owner', max: 5, earned: 0, pass: false, detail: 'Part 1 auto-discard' },
    };

    const tier = getRatePointTier(0, false);
    return {
      score: 0,
      maxScore: 100,
      ratePoints: '0/100',
      threshold,
      qualified: false,
      hardPass: false,
      instantDisqualified: true,
      grade: tier.grade,
      tier: tier.tier,
      tierLabel: tier.label,
      actionProtocol: tier.protocol,
      tierColor: tier.color,
      isChain: isMultiLocChain,
      isFamilyOwned,
      isAffiliate: affiliateCheck.isAffiliate || brokerCheck.matched,
      hasCompetitorAi,
      climate,
      schedulingStack: stack,
      yearsInBusiness,
      reviewCount,
      googleRating,
      fleetSize,
      streetAddress: streetAddress || null,
      mustHaves,
      blocklistHits,
      breakdown: zeroBreakdown,
      eyeTest,
      eyePassCount: Object.values(mustHaves).filter((x) => x.pass).length,
      eyeKnownCount: Object.keys(mustHaves).length,
      disqualifyReasons: blocklistHits,
      qualifiedAt: null,
    };
  }

  // ── PART 2: GOOGLE MAPS 100-POINT SCORING MATRIX ─────────────────────────
  const breakdown = {};

  // 1. Fleet Size & Reputation Proxy (Max 25 Points)
  const revScore = scoreReviewVolume(reviewCount);
  const starScore = scoreStarRating(googleRating);
  const repEarned = Math.min(25, revScore.earned + starScore.earned);
  breakdown.fleetAndReputation = {
    label: '1. Fleet & Reputation',
    max: 25,
    earned: repEarned,
    pass: repEarned >= 15,
    subScores: { reviewVolume: revScore.earned, starRating: starScore.earned },
    detail: `${revScore.tier} | ${starScore.tier}`,
  };

  // 2. Pain & After-Hours Leak Signals (Max 35 Points)
  const painHours = pain.closesAt5OrWeekends ? 15 : 0;
  const painForm = pain.hasStaticForm ? 10 : 0;
  const painReviews = pain.hasReviewComplaints ? 10 : 0;
  const painMystery = pain.failedMysteryCall ? 15 : 0;
  const painEarned = Math.min(35, painHours + painForm + painReviews + painMystery);
  breakdown.painSignals = {
    label: '2. Pain & After-Hours',
    max: 35,
    earned: painEarned,
    pass: painEarned >= 10,
    subScores: { closedHours: painHours, staticForm: painForm, reviewComplaints: painReviews, mysteryCall: painMystery },
    detail: pain.signals.join(' | ') || 'No clear after-hours or form leak detected',
  };

  // 3. Paid Acquisition & Seasonal Urgency (Max 20 Points)
  const adsPts = hasAnyAds ? 15 : 0;
  const weatherPts = climate.activeUrgency ? 5 : 0;
  const paidWeatherEarned = Math.min(20, adsPts + weatherPts);
  breakdown.paidAndSeasonal = {
    label: '3. Ads & Weather',
    max: 20,
    earned: paidWeatherEarned,
    pass: adsPts > 0,
    subScores: { adSpend: adsPts, seasonalUrgency: weatherPts },
    detail: `${eyeTest.activeAds.label} | ${climate.label} (+${weatherPts})`,
  };

  // 4. Reachability & Legitimacy Signals (Max 20 Points)
  const phonePts = owner.hasLocalPhone ? 10 : 0;
  const shopPhotosPts = streetAddress && hasTeamOrFleetPhotoSignals ? 5 : 0;
  const emailOwnerPts = owner.earned;
  const reachEarned = Math.min(20, phonePts + shopPhotosPts + emailOwnerPts);
  breakdown.reachability = {
    label: '4. Reachability & Shop',
    max: 20,
    earned: reachEarned,
    pass: phonePts === 10 && reachEarned >= 10,
    subScores: { localAreaCode: phonePts, verifiedShopPhotos: shopPhotosPts, cleanEmailOwner: emailOwnerPts },
    detail: `${owner.hasLocalPhone ? 'Local area code (+10)' : 'Toll-free line (0)'} | ${shopPhotosPts ? 'Verified address & truck/team photos (+5)' : streetAddress ? 'Street address without team/truck photos' : 'No street address'} | ${owner.detail}`,
  };

  // Legacy aliases preserved cleanly so existing UI views remain compatible
  breakdown.fitAndUrgency = breakdown.fleetAndReputation;
  breakdown.abilityToBuy = breakdown.paidAndSeasonal;
  breakdown.easeAndReach = breakdown.reachability;
  breakdown.intakeFriction = { label: '2. Pain & After-Hours', max: 35, earned: painEarned, pass: painEarned >= 10, detail: breakdown.painSignals.detail };
  breakdown.fleetSize = { label: 'Review Volume', max: 15, earned: revScore.earned, pass: revScore.earned >= 8, detected: fleetSize, detail: revScore.tier };
  breakdown.ownership = { label: 'Independent Owner', max: 20, earned: 20, pass: true, detail: mustHaves.independentOwnership.detail };
  breakdown.adSpend = { label: 'Paid Ads / Pixel', max: 15, earned: adsPts, pass: adsPts > 0, hasLSA: Boolean(lead.adSignals?.lsaVerified), hasGoogleAds: hasAnyAds, detail: eyeTest.activeAds.label };
  breakdown.highTicket = { label: 'Google Rating', max: 10, earned: starScore.earned, pass: starScore.earned >= 5, detail: starScore.tier };
  breakdown.ownerContact = { label: 'Clean Email & Owner', max: 5, earned: emailOwnerPts, pass: emailOwnerPts === 5, detail: owner.detail };

  const totalScore = Math.min(100, repEarned + painEarned + paidWeatherEarned + reachEarned);

  // ── PART 3: SCORE CUTOFFS (80-100 Grade A, 60-79 Grade B, 0-59 Grade C) ─
  const allDisqualifiers = [];
  if (totalScore < threshold) {
    allDisqualifiers.push(`Score ${totalScore}/100 below ${threshold}-pt cutoff (Grade C — Auto-Discard)`);
  }

  const hardPass = blocklistHits.length === 0;
  const qualified = hardPass && totalScore >= threshold;
  const tier = getRatePointTier(totalScore, qualified);

  return {
    score: totalScore,
    maxScore: 100,
    ratePoints: `${totalScore}/100`,
    threshold,
    qualified,
    hardPass,
    instantDisqualified: false,
    grade: tier.grade,
    tier: tier.tier,
    tierLabel: tier.label,
    actionProtocol: tier.protocol,
    tierColor: tier.color,
    isChain: isMultiLocChain,
    isFamilyOwned,
    isAffiliate: affiliateCheck.isAffiliate || brokerCheck.matched,
    hasCompetitorAi,
    climate,
    schedulingStack: stack,
    yearsInBusiness,
    reviewCount,
    googleRating,
    fleetSize,
    streetAddress: streetAddress || null,
    isTollFreePhone: owner.isTollFree,
    hasLocalPhone: owner.hasLocalPhone,
    hasVerifiedShopPhotos: shopPhotosPts > 0,
    hasCleanEmailAndOwner: emailOwnerPts > 0,
    mustHaves,
    blocklistHits,
    breakdown,
    eyeTest,
    eyePassCount: Object.values(mustHaves).filter((x) => x.pass).length,
    eyeKnownCount: Object.keys(mustHaves).length,
    disqualifyReasons: allDisqualifiers,
    qualifiedAt: qualified ? new Date().toISOString() : null,
  };
}

export function getQualificationBadge(qualResult) {
  if (!qualResult) return 'Unscored';
  const { score, grade, qualified } = qualResult;
  return `${qualified ? 'QUALIFIED' : 'REJECTED'} ${score}/100 (Tier ${grade})`;
}
