import { qualifyLead, getQualificationBadge } from '../src/services/qualifierService.js';

// Test case 1: Grade A Google Maps lead (80-100 pts)
const lead1 = {
  url: 'https://smithhvac.com',
  clinicName: 'Smith HVAC & Cooling',
  doctorName: 'John Smith',
  phone: '(317) 555-1234',
  email: 'john@smithhvac.com',
  city: 'Carmel, IN',
  streetAddress: '412 Main St, Carmel, IN',
  hasFleetPhotos: true,
  reviewCount: 84,
  googleRating: 4.8,
  adSignals: { googleAds: true, hasPaidAds: true, metaPixel: true },
  multiLocation: { isMultiLocation: false },
  rawHtml: 'Family owned residential HVAC repair. We have 8 service trucks covering Carmel, IN. Mon-Fri 8am to 5pm. Request a quote to get started.',
};
const r1 = qualifyLead(lead1, { hasStaticForm: true, hasVoicemailComplaint: false, mentionsAfterHours: false, hasFleetPhotos: true });
console.log('\n=== TEST 1: Grade A Google Maps HVAC lead ===');
console.log(getQualificationBadge(r1));
console.log('Score:', r1.score, '| Grade:', r1.grade, '| Qualified:', r1.qualified);
['fleetAndReputation', 'painSignals', 'paidAndSeasonal', 'reachability'].forEach((k) => {
  const v = r1.breakdown[k];
  console.log(` ${v.pass ? '✓' : '✗'} ${v.label}: ${v.earned}/${v.max} — ${v.detail}`);
});

// Test case 2: PE CHAIN (0 pts Instant Disqualifier)
const lead2 = {
  url: 'https://onehourheatandair.com',
  clinicName: 'One Hour Heating & Air',
  doctorName: null,
  phone: '(800) 555-0199',
  email: 'info@bigchain.com',
  adSignals: { googleAds: false, hasPaidAds: false },
  multiLocation: { isMultiLocation: true, reason: 'Matched chain indicator: "our locations"' },
  rawHtml: 'Find your nearest location. Franchise opportunities available. Corporate headquarters.',
};
const r2 = qualifyLead(lead2, { hasStaticForm: false });
console.log('\n=== TEST 2: PE chain (Part 1 = 0 pts reject) ===');
console.log(getQualificationBadge(r2));
console.log('Score:', r2.score, '| Qualified:', r2.qualified);
console.log('Reject reasons:', r2.disqualifyReasons);

// Test case 3: Grade B Automated Sequence lead (60-79 pts)
const lead3 = {
  url: 'https://localacindy.com',
  clinicName: 'Local AC & Heating',
  doctorName: 'Owner / Operations Lead',
  phone: '(317) 999-0188',
  email: 'service@localacindy.com',
  city: 'Carmel, IN',
  reviewCount: 280,
  googleRating: 4.3,
  adSignals: { googleAds: true, hasPaidAds: true },
  multiLocation: { isMultiLocation: false },
  rawHtml: 'Residential emergency AC service. Mon-Fri 8am-5pm. Request a quote.',
};
const r3 = qualifyLead(lead3, { hasStaticForm: true });
console.log('\n=== TEST 3: Grade B Google Maps lead ===');
console.log(getQualificationBadge(r3));
console.log('Score:', r3.score, '| Grade:', r3.grade, '| Qualified:', r3.qualified);
