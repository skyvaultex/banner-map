import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../scripts/job-categorization/classifier.mjs';
import { skilledReport } from '../scripts/job-categorization/skilled-review.mjs';
import { catalog, plan, required, sync } from '../scripts/job-categorization/sync.mjs';
import { normalize, matches, optionsFor } from '../job-search.js';

const assess = (plain_description, extra = {}) => classify({ title: 'Physical Therapist', plain_description, ...extra }).skilled;
for (const [expected, examples] of Object.entries({
  candidate: [
    'Specialty: Skilled. New graduates are welcome.', 'Specialty: Skilled Rehabilitation',
    'Physical Therapist, Skilled Experience: New Grad Accepted', 'Setting: SNFContract Length: 13 weeks',
    'New grads welcome! You will work in a skilled nursing facility.',
    'SNF experience preferred. Setting: Skilled Nursing Facility.',
    'You will work in a skilled rehabilitation unit.', 'Assignment in post-acute rehabilitation.',
    'Join our team on a dedicated subacute rehab floor.', 'Setting: Post-Acute, Rehabilitative Care, Skilled Nursing, Hospital',
    'Provide therapy services in a sub-acute/skilled nursing facility setting.',
    'You will work with skilled nursing residents.', 'Setting: Skilled rehab',
    'Position in a post-acute care facility.', 'You will work on our post-acute rehabilitation unit.'
  ],
  none: [
    'Minimum of 5 years of clinical experience required.', 'Must have substantial prior clinical experience.',
    'Pediatric or geriatric experience required.', 'Must have SNF experience.', 'SNF experience preferred.',
    'Experience working in a skilled nursing facility required.', 'Preferred: experience in a skilled rehabilitation unit.',
    'Skilled physical therapist needed.', 'Highly skilled, compassionate professionals.',
    'Provide skilled care and skilled physical therapy services.', 'Skilled at assessment and treatment.',
    'Provide skilled rehabilitation services to patients in their homes.', 'Our network includes skilled nursing facilities.',
    'Must perform six skilled home visits per day.', 'Experience in post-acute care preferred.',
    'Setting: Outpatient. Two years of experience required.', 'New grads welcome.', 'Setting: Inpatient Rehabilitation.',
    'We offer skilled nursing to clients at home.', 'Specialty: Skilled therapy services', 'Setting: Home Health.'
  ],
  review: [
    'Secondary coverage in ICF/SNF Rehab.', 'Our building is a skilled nursing and rehab facility.',
    'We provide coverage at homes, skilled nursing facilities and hospice centers.'
  ]
})) for (const text of examples) test(`specialty ${expected}: ${text}`, () => {
  const result = assess(text);
  assert.equal(result.status, expected);
  if (expected === 'candidate') assert.ok(result.evidence.some(hit => hit.rule && hit.match));
});

for (const title of ['Physical Therapist - Skilled', 'Travel PT – Skilled', 'PTA - Skilled Rehab',
  'Physical Therapist Assistant (PTA) - Skilled | New grads welcome', 'PT – Post-Acute Rehabilitation']) {
  test(`specialty does not imply a nursing facility: ${title}`, () => {
    const job = { title, description: { plain: 'New graduates welcome. SNF experience preferred.' } };
    const result = classify(job);
    assert.equal(result.skilled.status, 'candidate');
    assert.ok(!result.evidence.some(e => e.category === 'Skilled Nursing'));
    assert.ok(result.benefits.some(e => e.category === 'New Grad'));
  });
}

test('provider specialty and facility metadata are separate and conflicts require review', () => {
  const disciplineSpecialty = { disciplineName: 'Physical Therapist', specialtyName: 'Skilled' };
  const job = { title: 'PT', disciplineSpecialty };
  assert.equal(classify(job).skilled.status, 'candidate');
  assert.equal(classify({ ...job, title: 'Registered Respiratory Therapist' }).skilled.status, 'review');
  assert.equal(classify({ ...job, facilityType: 'Clinic' }).skilled.status, 'review');
  assert.equal(assess('', { facilityType: 'Skilled Nursing Facility' }).status, 'candidate');
  assert.equal(assess('Setting: SNF.', { categories: ['Outpatient'] }).status, 'review');
  assert.equal(assess('', { categories: ['Skilled Nursing'] }).status, 'review');
  assert.equal(assess('Setting: SNF.', { title: 'Registered Nurse' }).status, 'none');
});

test('projection adds only missing tags, retains unrelated categories and counts Other by setting', () => {
  const jobs = [
    { title: 'PT - Skilled', categories: ['Travel', 'New Grad'] },
    { title: 'PTA', description: { plain: 'Setting: SNF' }, categories: [{ name: 'Per Diem' }] },
    { title: 'PT - SNF', categories: ['Skilled Nursing'] },
    { title: 'PT', categories: ['Skilled Nursing'] },
    { title: 'PT', categories: ['Skilled', 'Outpatient'] },
    { title: 'PT - SNF', categories: ['Skilled'] },
    { title: 'PT', plain_description: 'Minimum 2 years required.' }
  ];
  const original = structuredClone(jobs);
  const report = skilledReport(jobs);
  assert.deepEqual(jobs, original);
  assert.deepEqual(report.counts, { assigned: 2, candidate: 3, review: 1, none: 1 });
  assert.deepEqual(report.rows.map(r => r.additions), [['Skilled'], ['Skilled', 'Skilled Nursing'], ['Skilled'], [], ['Skilled Nursing']]);
  assert.equal(report.before.Other, 4);
  assert.equal(report.after.Other, 2);
  assert.equal(report.after.both, 3);
  assert.equal(report.after.Outpatient, 1);
  assert.equal(report.after['Skilled Nursing only'], 1);
  assert.equal(report.after['Skilled only'], 2);
});

test('specialty is additive alongside work in the planner and filter', () => {
  const index = catalog(required.map((name, i) => ({ name, id: i + 1 })));
  const job = { id: 123, title: 'PT - Skilled', categories: ['Travel'], category_ids: [1] };
  assert.deepEqual(plan(job, index).category_ids, [1, index.names.get('skilled')]);
  assert.ok(required.includes('Skilled'));
  const row = normalize({ ...job, links: { self: 'https://www.ptcompactstates.com/jobs/sample' }, categories: ['Travel', 'Skilled'] });
  assert.ok(optionsFor([row]).work.includes('Skilled'));
  assert.ok(matches(row, { work: ['Skilled'], setting: ['Other'] }));
  assert.ok(matches(row, { work: ['Travel'] }));
});


test('all 19 pending review URLs block every planner even with positive assignment evidence', () => {
  const suffixes = ['9b64ffb7', 'ff847ef4', 'c2a95a4a', '7899e450', '644c043f', 'deea89a2', '56129162',
    'ddddfe16', '8bccea53', '9daa061f', '47839453', '588519fd', 'cb105bd2', '075e3ac5', '870d72ef',
    '75324417', '7100d830', 'efa77b28', '075cfec4'];
  const index = catalog(required.map((name, i) => ({ name, id: i + 1 })));
  const jobs = suffixes.map((suffix, i) => ({ id: i + 1, categories: [], category_ids: [],
    title: 'Travel Physical Therapist - SNF', url: `https://www.ptcompactstates.com/jobs/pt-${suffix}` }));
  for (const job of jobs) {
    assert.deepEqual(plan(job, index).category_ids, []);
    assert.deepEqual(plan(job, index, true).additions, []);
  }
  const report = skilledReport(jobs);
  assert.equal(report.counts.review, 19);
  assert.deepEqual(report.after, report.before);
  assert.equal(plan({ ...jobs[0], url: '/jobs/pt-01234567' }, index).additions.length, 3);
});

test('Skilled does not displace work, practice settings or manual tags', () => {
  const names = [...required, 'Full Time', 'Part Time', 'Contract', 'Manual'];
  const index = catalog(names.map((name, i) => ({ name, id: i + 1 })));
  for (const arrangement of ['Full Time', 'Part Time', 'Contract', 'Travel', 'Per Diem', 'Temp to Perm', 'Permanent']) {
    const categories = [arrangement, 'Manual', 'Skilled Nursing'];
    const job = { id: 7, title: 'PT - SNF', categories, category_ids: categories.map(n => names.indexOf(n) + 1) };
    assert.deepEqual(plan(job, index).additions, ['Skilled']);
    assert.deepEqual(plan(job, index).category_ids, [...job.category_ids, index.names.get('skilled')]);
  }
  assert.deepEqual(plan({ id: 7, title: 'PT - SNF', categories: ['Outpatient'],
    category_ids: [index.names.get('outpatient')] }, index).additions, []);
});


test('direct apply cannot bypass the encrypted snapshot for a specialty batch', async () => {
  const api = { categories: async () => required.map((name, i) => ({ name, id: i + 1 })),
    jobs: async () => [{ id: 42, title: 'PT - SNF', state: 'published', published_at: '2025-01-01',
      expires_at: null, url: '/jobs/pt-ab12cd34', category_ids: [], categories: [] }] };
  assert.equal((await sync(api)).totals.proposed, 1);
  await assert.rejects(sync(api, { apply: true }), /encrypted scheduled workflow/);
});
