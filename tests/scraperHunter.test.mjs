import test from 'node:test';
import assert from 'node:assert/strict';
import {
  qualifyLead,
  detectSchedulingStack,
  hasLiveSchedulerInText,
  GENERIC_EMAIL_LOCALS,
  isTollFreePhone,
  scoreReviewVolume,
  scoreStarRating,
} from '../src/services/qualifierService.js';
import {
  SHEET_20_HEADERS,
  formatLeads20ColTsv,
  formatLeads20ColCsv,
} from '../src/services/googleSheets.js';
import { isSafePublicHttpUrl, extractVisibleText } from '../src/services/scraperService.js';
import {
  commitLeadToSupabase,
  getNextCascadeCity,
  ORDERED_CASCADE_CITIES,
  buildHuntJobState,
} from '../src/services/leadHunterService.js';
import { runDigitalAudit } from '../src/services/auditorService.js';
import {
  isBlockedAgencyOrTemplateLead,
  isSendableEmail,
  normalizeBusinessName,
} from '../src/services/stageSequenceService.js';
import { formatSalutation } from '../src/templates/outreachTemplates.js';

test('cal.com boundary detection prevents mechanical domains from triggering Google Calendar', () => {
  assert.equal(hasLiveSchedulerInText('Visit https://missionmechanical.com for service'), false);
  assert.equal(hasLiveSchedulerInText('Visit https://local.com/hvac'), false);
  assert.equal(hasLiveSchedulerInText('Book at https://cal.com/archit/15min'), true);
  assert.equal(hasLiveSchedulerInText('Book at https://app.cal.com/team/call'), true);
  assert.equal(hasLiveSchedulerInText('https://calendly.com/acme-hvac'), true);

  const stack = detectSchedulingStack('Powered by https://missionmechanical.com and servicetitan.com', {}, { hasHtmlForm: true });
  assert.equal(stack.isServiceTitan, true);
  assert.equal(stack.allDetected.includes('Google Calendar'), false);
});

test('SSRF URL guard blocks loopback, private LAN, cloud metadata, and allows valid HTTPS contractor sites', () => {
  assert.equal(isSafePublicHttpUrl('http://127.0.0.1:10000/secret'), false);
  assert.equal(isSafePublicHttpUrl('http://localhost:3000'), false);
  assert.equal(isSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafePublicHttpUrl('http://10.0.0.5/admin'), false);
  assert.equal(isSafePublicHttpUrl('http://172.16.0.1/status'), false);
  assert.equal(isSafePublicHttpUrl('http://192.168.1.1'), false);
  assert.equal(isSafePublicHttpUrl('ftp://missionmechanical.com'), false);
  assert.equal(isSafePublicHttpUrl('https://missionmechanical.com'), true);
  assert.equal(isSafePublicHttpUrl('jwheatingandair.com'), true);
});

test('Part 1 instant disqualifiers enforce 0 points across reviews, rating, inactive, wrong category, PE chains, and addressless brokers', () => {
  const oneHour = qualifyLead({
    url: 'https://pitzersonehourair.com',
    clinicName: "Pitzer's One Hour Air Conditioning and Heating",
    phone: '(928) 985-4107',
    email: 'office@pitzersonehourair.com',
    doctorName: 'Jane Doe (Owner)',
    niche: 'hvac',
    visibleText: 'Mon-Fri 8am-5pm. Residential AC repair and system replacement.',
  });
  assert.equal(oneHour.score, 0);
  assert.equal(oneHour.qualified, false);
  assert.equal(oneHour.isChain, true);

  const lowRating = qualifyLead({
    url: 'https://badacshop.com',
    clinicName: 'Bad AC Shop',
    phone: '(317) 555-0144',
    reviewCount: 45,
    googleRating: 3.9,
    niche: 'hvac',
    visibleText: 'Residential AC repair.',
  });
  assert.equal(lowRating.score, 0);
  assert.equal(lowRating.qualified, false);

  const tooFewReviews = qualifyLead({
    url: 'https://tinyacshop.com',
    clinicName: 'Tiny AC Shop',
    phone: '(317) 555-0144',
    reviewCount: 14,
    googleRating: 4.9,
    niche: 'hvac',
    visibleText: 'Residential AC repair.',
  });
  assert.equal(tooFewReviews.score, 0);
  assert.equal(tooFewReviews.qualified, false);

  const staleClosed = qualifyLead({
    url: 'https://staleacshop.com',
    clinicName: 'Stale AC Shop',
    phone: '(317) 555-0144',
    reviewCount: 60,
    googleRating: 4.7,
    lastReviewMonthsAgo: 8,
    niche: 'hvac',
    visibleText: 'Residential AC repair.',
  });
  assert.equal(staleClosed.score, 0);
  assert.equal(staleClosed.qualified, false);

  const wholesale = qualifyLead({
    url: 'https://hvacpartswholesale.com',
    clinicName: 'Midwest HVAC Wholesale Supply',
    phone: '(317) 555-0144',
    reviewCount: 80,
    googleRating: 4.8,
    niche: 'hvac',
    visibleText: 'Wholesale supply and parts distributor for contractors.',
  });
  assert.equal(wholesale.score, 0);
  assert.equal(wholesale.qualified, false);

  const keywordBroker = qualifyLead({
    url: 'https://carmelcomfortleadz.com',
    clinicName: '24/7 Emergency AC Repair Carmel',
    phone: '(317) 555-0144',
    reviewCount: 40,
    googleRating: 4.6,
    streetAddress: '',
    niche: 'hvac',
    visibleText: 'Emergency AC repair.',
  });
  assert.equal(keywordBroker.score, 0);
  assert.equal(keywordBroker.qualified, false);
  assert.equal(keywordBroker.isAffiliate, true);
});

test('Part 2 Google Maps 100-pt matrix awards exact scores for toll-free, gmail/johndoe, review bands, and full 100/100 Grade A', () => {
  assert.equal(isTollFreePhone('(800) 555-0199'), true);
  assert.equal(isTollFreePhone('+1 (317) 733-8686'), false);
  assert.equal(scoreReviewVolume(85).earned, 15);
  assert.equal(scoreReviewVolume(300).earned, 8);
  assert.equal(scoreReviewVolume(17).earned, 5);
  assert.equal(scoreStarRating(4.6).earned, 10);
  assert.equal(scoreStarRating(4.2).earned, 5);

  const perfect = qualifyLead(
    {
      url: 'https://solidlocalhvac.com',
      clinicName: 'Solid Local HVAC',
      phone: '(317) 733-8686',
      email: 'mike@solidlocalhvac.com',
      doctorName: 'Mike Solid (Owner)',
      city: 'Carmel, IN',
      streetAddress: '412 N Range Line Rd, Carmel, IN',
      hasFleetPhotos: true,
      reviewCount: 85,
      googleRating: 4.8,
      niche: 'hvac',
      isSponsored: true,
      adSignals: { metaPixel: true },
      visibleText:
        'Family owned residential AC repair & HVAC replacement. Mon-Fri 8:00 AM to 5:00 PM, closed weekends. Reviews mention straight to voicemail and hard to reach. Request a quote.',
    },
    { hasStaticForm: true, hasVoicemailComplaint: true, hasFleetPhotos: true }
  );
  assert.equal(perfect.score, 100);
  assert.equal(perfect.grade, 'A');
  assert.equal(perfect.qualified, true);
  assert.equal(perfect.breakdown.fleetAndReputation.earned, 25);
  assert.equal(perfect.breakdown.painSignals.earned, 35);
  assert.equal(perfect.breakdown.paidAndSeasonal.earned, 20);
  assert.equal(perfect.breakdown.reachability.earned, 20);

  const webmailAndTollFree = qualifyLead({
    url: 'https://tollfreehvac.com',
    clinicName: 'Toll Free HVAC Co',
    phone: '(888) 733-8686',
    email: 'johndoe@gmail.com',
    doctorName: 'John Doe (Owner)',
    city: 'Carmel, IN',
    reviewCount: 300,
    googleRating: 4.2,
    niche: 'hvac',
    visibleText: 'Residential AC repair.',
  });
  assert.equal(webmailAndTollFree.breakdown.fleetAndReputation.earned, 13);
  assert.equal(webmailAndTollFree.breakdown.reachability.subScores.localAreaCode, 0);
  assert.equal(webmailAndTollFree.breakdown.reachability.subScores.cleanEmailOwner, 0);
  assert.equal(webmailAndTollFree.grade, 'C');
  assert.equal(webmailAndTollFree.qualified, false);
});

test('fleet #1 and calendar year reviews do not cause false-positive disqualifications', () => {
  const res = qualifyLead(
    {
      url: 'https://solidlocalhvac.com',
      clinicName: 'Solid Local HVAC',
      phone: '(317) 733-8686',
      email: 'mike@solidlocalhvac.com',
      doctorName: 'Mike Solid (Owner)',
      city: 'Carmel, IN',
      niche: 'hvac',
      adSignals: { confirmedGoogleAds: true },
      visibleText:
        'Family owned residential AC repair & HVAC replacement since 2012. Voted #1 technicians in Carmel 2024 reviews showcase. 185 Google reviews, 4.9 stars. Mon-Fri 8:00 AM to 5:00 PM. Request a quote.',
    },
    { hasStaticForm: true }
  );

  assert.equal(res.fleetSize, null);
  assert.equal(res.reviewCount, 185);
  assert.equal(res.score, 85);
  assert.equal(res.grade, 'A');
  assert.equal(res.qualified, true);
});

test('20-column Google Sheet export outputs exact headers A-T and excludes Grade C (<60)', () => {
  assert.equal(SHEET_20_HEADERS.length, 20);
  assert.equal(SHEET_20_HEADERS[0], 'Business Name');
  assert.equal(SHEET_20_HEADERS[14], "Decision Maker's Linkedin");
  assert.equal(SHEET_20_HEADERS[15], "Decision Maker's IG/Facebook Profile");
  assert.equal(SHEET_20_HEADERS[19], 'Pixel?');

  const sampleLeads = [
    {
      clinicName: 'Grade A Shop',
      url: 'https://gradeashop.com',
      niche: 'hvac',
      phone: '(317) 555-0101',
      city: 'Carmel, IN',
      state: 'IN',
      country: 'US',
      firstName: 'Mike',
      lastName: 'Miller',
      ownerTitle: 'Owner',
      email: 'mike@gradeashop.com',
      adSignals: { googleAds: true, metaPixel: true },
      qualification: { score: 88, grade: 'A', qualified: true, reviewCount: 110 },
    },
    {
      clinicName: 'Grade C Discard Shop',
      url: 'https://gradecshop.com',
      phone: '(800) 555-0199',
      qualification: { score: 42, grade: 'C', qualified: false, reviewCount: 20 },
    },
  ];
  const tsv = formatLeads20ColTsv(sampleLeads);
  const lines = tsv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].startsWith('Grade A Shop\thttps://gradeashop.com'));
  assert.ok(!tsv.includes('Grade C Discard Shop'));

  const csv = formatLeads20ColCsv(sampleLeads);
  assert.ok(!csv.includes('Grade C Discard Shop'));
});

test('qualifyLead honors explicit minScore=0 instead of coercing to 60', () => {
  const res = qualifyLead({
    url: 'https://familyhvac.com',
    clinicName: 'Family HVAC',
    phone: '(317) 555-0111',
    email: 'john@familyhvac.com',
    doctorName: 'John Doe (Owner)',
    city: 'Carmel, IN',
    niche: 'hvac',
    visibleText: 'Residential AC repair. Request a quote.',
  }, { hasStaticForm: true }, 0);

  assert.equal(res.threshold, 0);
  assert.equal(res.qualified, true);
});

test('commitLeadToSupabase rejects leads without a verified email rather than fabricating info@', async () => {
  const res = await commitLeadToSupabase({
    url: 'https://crowsheatandair.com',
    clinicName: "Crow's Heat & Air",
    phone: '(972) 548-1323',
    email: null,
    qualification: { score: 82, grade: 'A', qualified: true, disqualifyReasons: [] },
  });

  assert.equal(res.success, false);
  assert.equal(res.noEmail, true);
});

test('runDigitalAudit correctly identifies static form on mechanical domain without false cal.com hit', async () => {
  const html = `
    <html><body>
      <h1>Mission Mechanical Heating & Cooling</h1>
      <p>Visit missionmechanical.com — Request an estimate for Emergency AC Repair. Closed weekends.</p>
      <form><input name="name"><input name="phone"><textarea name="issue"></textarea></form>
    </body></html>
  `;
  const audit = await runDigitalAudit({
    url: 'https://missionmechanical.com',
    niche: 'hvac',
    htmlContent: html,
  });

  assert.equal(audit.success, true);
  assert.equal(audit.hasStaticForm, true);
  assert.ok(!audit.specificObservation.includes('patient'), 'Trade contractor audit must never use medical copy');
});

test('cascade city progression advances cleanly across cities and wraps cleanly', () => {
  const first = ORDERED_CASCADE_CITIES[0];
  const last = ORDERED_CASCADE_CITIES[ORDERED_CASCADE_CITIES.length - 1];
  assert.equal(getNextCascadeCity('Carmel, IN'), 'Zionsville, IN');
  assert.equal(getNextCascadeCity(last), first);
  assert.equal(getNextCascadeCity(''), first);
});

test('extractVisibleText strips HTML script/style noise and keeps clean visible content', () => {
  const txt = extractVisibleText('<html><script>alert(1)</script><style>body{}</style><body><h1>Hello&nbsp;HVAC &amp; Cooling</h1></body></html>');
  assert.equal(txt, 'Hello HVAC & Cooling');
});

test('qualifyLead awards 15 ad points for Google/FB ads and keeps 0 on organic-only', () => {
  const explicitAds = qualifyLead({
    url: 'https://hvacsample.com',
    clinicName: 'HVAC Sample',
    phone: '(317) 555-0100',
    doctorName: 'John Smith (Owner)',
    adSignals: { googleAds: true, hasPaidAds: true },
    visibleText: 'Mon-Fri 8am-5pm. Request a quote.',
  });
  assert.equal(explicitAds.breakdown.paidAndSeasonal.subScores.adSpend, 15);

  const organicOnly = qualifyLead({
    url: 'https://hvacsample2.com',
    clinicName: 'HVAC Sample 2',
    phone: '(317) 555-0101',
    doctorName: 'Jane Smith (Owner)',
    adSignals: { googleAds: false, hasPaidAds: false },
    visibleText: 'Mon-Fri 8am-5pm. Request a quote.',
  });
  assert.equal(organicOnly.breakdown.paidAndSeasonal.subScores.adSpend, 0);
});

test('buildHuntJobState disables Telegram notifications on scrape even if caller requests notifyTelegram=true', () => {
  const job = buildHuntJobState({
    city: 'Carmel, IN',
    niche: 'hvac',
    limit: 10,
    minScore: 0,
    notifyTelegram: true,
  });
  assert.equal(job.notifyTelegram, false);
  assert.equal(job.minScore, 0);
  assert.equal(job.status, 'running');
});

test('real-world Google Maps & Harvey edge cases: parked domain-for-sale, non-trade agency site, light commercial phrasing, PE email, and GMB hours', () => {
  // 1. Parked broker domain with footer "Domain for Sale" & "match you with local service providers"
  const parked = qualifyLead({
    url: 'https://www.colesonheatingandair.com',
    clinicName: 'Coleson Heating and Air',
    phone: '(317) 975-0809',
    reviewCount: 77,
    googleRating: 4.9,
    niche: 'hvac',
    visibleText: `${'HVAC service content '.repeat(45)} to match you with local service providers. Domain for Sale: This domain is actively listed for sale. CALL NOW (877) 659-0184`,
  });
  assert.equal(parked.score, 0);
  assert.equal(parked.instantDisqualified, true);

  // 2. Off-topic marketing agency linked from a contractor GMB profile
  const offTopic = qualifyLead({
    url: 'https://digitalwebpromo.com',
    clinicName: 'Bedell plumbing | Heating & Cooling Services',
    phone: '(317) 891-2700',
    reviewCount: 303,
    googleRating: 4.7,
    niche: 'hvac',
    visibleText:
      'digitalwebpromo Digital Marketing Strategy Ecommerce SEO Ecommerce PPC Shopify SEO Pay per click Marketing Strategy Content Marketing Social Media Advertising Web Design Services Studio Team Portfolio Contact Us Today.',
  });
  assert.equal(offTopic.score, 0);
  assert.equal(offTopic.instantDisqualified, true);

  // 3. Residential HVAC shop saying "Residential & light commercial only" must NOT be false-rejected
  const dutch = qualifyLead(
    {
      url: 'https://www.dutchheatingandcooling.com',
      clinicName: 'Dutch Heating and Cooling',
      phone: '(317) 399-7839',
      email: 'dutchheatingandcooling@gmail.com',
      city: 'Noblesville, IN',
      streetAddress: '215 S 10th St',
      reviewCount: 38,
      googleRating: 4.8,
      gmbHours: 'Closed Opens 12 AM Mon',
      niche: 'hvac',
      visibleText:
        'Furnace Repair AC Install Heat Pumps. Residential & light commercial only — units 5 tons and under. Send the form and a real human calls back.',
    },
    { hasStaticForm: true }
  );
  assert.equal(dutch.instantDisqualified, false);
  assert.equal(dutch.qualified, true);
  assert.equal(dutch.score, 65);
  assert.equal(dutch.grade, 'B');

  // 4. PE email domain (@turnpointservices.com) and non-hyphenated *-pros affiliate trigger Part 1 (0 pts)
  const turnpointEmail = qualifyLead({
    url: 'https://wolfgangscooling.com',
    clinicName: 'Wolfgangs Cooling, Heating & Plumbing',
    phone: '(480) 582-1810',
    email: 'andrea.martinez@turnpointservices.com',
    niche: 'hvac',
    visibleText: 'Residential HVAC and plumbing repair in Phoenix, AZ.',
  });
  assert.equal(turnpointEmail.score, 0);
  assert.equal(turnpointEmail.instantDisqualified, true);

  // 5. Google Maps "Open 24 hours" + "24/7 emergency service" must not earn false closed-hours points from office hours footnote
  const true247 = qualifyLead(
    {
      url: 'https://nardcoheating.com',
      clinicName: 'Nardco Heating & Air Conditioning',
      phone: '(765) 221-8187',
      email: 'info@nardcoheating.com',
      doctorName: 'David Sylvester (Owner)',
      city: 'Carmel, IN',
      streetAddress: '755 W Carmel Dr Ste B30',
      hasFleetPhotos: true,
      reviewCount: 292,
      googleRating: 4.9,
      gmbHours: 'Open 24 hours',
      adSignals: { googleAds: true, lsaVerified: true, hasPaidAds: true },
      niche: 'hvac',
      visibleText:
        'Residential HVAC & Plumbing since 1961. Our Business Hours Monday - Friday 8:00am - 4:00pm. Our Service Hours 24 / 7 emergency service 365 Days a Year. Schedule Online.',
    },
    { hasStaticForm: true, hasFleetPhotos: true }
  );
  assert.equal(true247.breakdown.painSignals.subScores.closedHours, 0);
  assert.equal(true247.score, 68);
  assert.equal(true247.grade, 'B');
});

test('24-col Google Maps plumbing updates: Book online ServiceTitan/HousecallPro/Broccoli links and remodel/handyman categories', () => {
  const bathRemodel = qualifyLead({
    url: 'https://example-bath.com',
    clinicName: 'Metro Bath Solutions',
    phone: '(317) 555-0144',
    reviewCount: 45,
    googleRating: 4.9,
    category: 'Bathroom remodeler',
    niche: 'plumbing',
    visibleText: 'Acrylic tub and shower replacement in one day.',
  });
  assert.equal(bathRemodel.score, 0);
  assert.equal(bathRemodel.instantDisqualified, true);

  const indianaFlow = qualifyLead(
    {
      url: 'https://www.indianaflow.com',
      clinicName: 'Indiana Flow',
      phone: '(317) 463-3569',
      email: 'dispatch@indianaflow.com',
      city: 'Indianapolis, IN',
      streetAddress: '9753 Crosspoint Blvd',
      reviewCount: 33,
      googleRating: 5.0,
      gmbHours: 'Closed Opens 8 AM Mon',
      stackText: 'https://book.housecallpro.com/book/Indiana-Flow/123',
      hasLiveScheduler: true,
      hasHtmlForm: true,
      hasFleetPhotos: true,
      niche: 'plumbing',
      visibleText: 'Residential plumbing repair and water heater replacement.',
    },
    { hasFleetPhotos: true }
  );
  assert.equal(indianaFlow.instantDisqualified, false);
  assert.equal(indianaFlow.breakdown.painSignals.subScores.staticForm, 0);
  assert.equal(indianaFlow.breakdown.compatibility, undefined);
  assert.equal(indianaFlow.schedulingStack.stackName, 'Housecall Pro');
});

test('scraper/auditor hygiene rejects %%sitename%%, clickwisedesign, concatenated/fake emails, and AC copy on roofing leads', async () => {
  // 1. Malformed concatenated & synthetic emails blocked deterministically
  assert.equal(isSendableEmail('emailinfo@clickwisedesign.comsales'), false);
  assert.equal(isSendableEmail('jdoe@email.com'), false);
  assert.equal(isSendableEmail('johndoe@email.com'), false);
  assert.equal(isSendableEmail('test@roofing.com'), false);
  assert.equal(isSendableEmail('noreply@roofing.com'), false);
  assert.equal(isSendableEmail('your@email.com'), false);
  assert.equal(isSendableEmail('adam@robinsroofingservices.com'), true);

  // 2. Template tokens & web/marketing agencies rejected before CRM insert
  assert.equal(isBlockedAgencyOrTemplateLead({ clinicName: '%%sitename%%', email: 'emailinfo@clickwisedesign.comsales' }).blocked, true);
  assert.equal(isBlockedAgencyOrTemplateLead({ clinicName: 'Click Wise Design', url: 'https://clickwisedesign.com' }).blocked, true);

  const agencyCommit = await commitLeadToSupabase({
    url: 'https://clickwisedesign.com',
    clinicName: '%%sitename%%',
    phone: '(469) 854-0025',
    email: 'emailinfo@clickwisedesign.comsales',
    niche: 'roofing',
    qualification: { score: 83, grade: 'A', qualified: true },
  });
  assert.equal(agencyCommit.success, false);
  assert.equal(agencyCommit.disqualified, true);

  const fakeEmailCommit = await commitLeadToSupabase({
    url: 'https://allredbrothersplumbing.com',
    clinicName: 'Allred Brothers Plumbing Specialties',
    phone: '(214) 491-5422',
    email: 'jdoe@email.com',
    niche: 'plumbing',
    qualification: { score: 65, grade: 'B', qualified: true },
  });
  assert.equal(fakeEmailCommit.success, false);
  assert.equal(fakeEmailCommit.noEmail, true);

  // 3. Domain business name normalization & city/trade fake owner fallback
  assert.equal(normalizeBusinessName('ohioroofingsolutions.com'), 'Ohio Roofing Solutions');
  assert.equal(
    formatSalutation('Columbus Heating (Owner)', 'TemperaturePro Columbus', 'hvac', 'Columbus, OH'),
    'team at TemperaturePro Columbus'
  );

  // 4. Roofing audit never falls back to Emergency AC Repair
  const roofAudit = await runDigitalAudit({
    url: 'https://advantageroofingtx.com',
    niche: 'roofing',
    htmlContent: '<html><body><h1>Advantage Roofing</h1><p>24/7 storm roof repair and roof inspections in Katy TX.</p></body></html>',
  });
  assert.equal(roofAudit.success, true);
  assert.equal(/ac repair|hvac|furnace/i.test(`${roofAudit.primaryService} ${roofAudit.specificObservation}`), false);
});
