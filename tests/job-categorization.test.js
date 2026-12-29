import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../scripts/job-categorization/classifier.mjs';
import { createClient } from '../scripts/job-categorization/client.mjs';
import { sync, preview, isActive, parseArgs, verifyUpdate } from '../scripts/job-categorization/sync.mjs';

for (const [title, plain, expected] of [
  ['Physical Therapist - Per Diem', null, ['Per Diem']],
  ['Outpatient Physical Therapist - PRN', '', ['Per Diem', 'Outpatient']],
  ['PTA Home Health', undefined, ['Home Health']],
  ['Float Physical Therapist Assistant (Per-Diem)', '', ['Per Diem']],
  ['Physical Therapist - Full-time', 'Full-time role. Part-time and PRN options available.', []],
  ['PT', 'Travel benefits and PRN opportunities. Rehabilitation is our mission.', []],
  ['Physical Therapist', 'Company/Brand: PRN Physical Therapy Location: Dallas. Physical Rehabilitation Network (PRN)', []],
  ['PT', 'ConVerdia staffing temporary and permanent jobs. Travel reimbursement.', []],
  ['PT - Travel between clinics', 'PT travel mileage covered', []],
  ['Physical Therapist - Full Time', 'PRN Physical Therapist also needed.', []],
  ['PT - Travel Required', 'Some travel to clinics required.', []],
  ['PTA (SNF) - contract-to-hire', '', ['Temp to Perm', 'Skilled Nursing']],
  ['PTA temp-to-permanent', '', ['Temp to Perm']],
  ['Travel PT – Acute-Care', 'Outpatient PT experience preferred.', ['Travel', 'Acute Care']],
  ['PERMANENT PT', 'We offer PRN options.', ['Permanent']],
  ['PT', 'Seeking a PRN licensed Physical Therapist. Setting: Home Health.', ['Per Diem', 'Home Health']],
  ['PT', 'You will work across skilled nursing, assisted living, and outpatient therapy.', ['Skilled Nursing', 'Outpatient']],
  ['PT', 'Experience in inpatient rehabilitation preferred.', []],
  ['PT', 'In a modern inpatient rehabilitation hospital.', ['Rehab']],
  ['PT', 'Join our rehabilitation team at Upstream Rehabilitation.', []],
  ['PT', 'Physical Therapist – Outpatient Ortho. Full-time, part-time, and PRN.', ['Outpatient']],
  ['PT', 'Full time position.', []],
  ['PT - Permanent or PRN', '', []],
  ['PT', 'Job Type: Travel. Job Type: Permanent.', []]
]) test(`${title}: ${plain}`, () => {
  const result = classify({ title, description: { plain } });
  assert.deepEqual(result.evidence.map(e => e.category), expected);
  if (!expected.length) assert.ok(result.review.length);
});

test('company branding does not count as a rehab setting', () => {
  const result = classify({ title: 'PT - City Rehabilitation Hospital', company_name: 'City Rehabilitation Hospital', plain_description: 'Welcome to City Rehabilitation Hospital.' });
  assert.deepEqual(result.evidence, []);
});

test('public feed has no invented IDs and preserves existing categories', () => {
  const result = preview([{ title: 'Outpatient PT - PRN', categories: [{ name: 'Outpatient' }, { name: 'PT' }] }]);
  assert.equal(result.rows[0].id, null);
  assert.deepEqual(result.rows[0].additions, ['Per Diem']);
});
const categories = [{ id: 10, name: 'Physical Therapist (PT)' }, { id: 11, name: 'Manual spotlight' },
  { id: 12, name: 'Outpatient' }, { id: 13, name: 'Per Diem' }];
const job = { id: 42, state: 'published', published_at: '2025-01-01T00:00:00Z', expires_at: null, title: 'Physical Therapist - PRN', plain_description: 'Setting: Outpatient',
  category_ids: [10, 11], categories: categories.slice(0, 2).map(c => c.name) };
const client = request => createClient({ key: 'fixture', request, sleep: async () => {} });
const page = (number, id) => Response.json({ jobs: [{ ...job, id }], meta: { current_page: number, total_pages: 2, total_count: 2 } });

test('documented request shapes, pagination and default read-only behavior', async () => {
  const calls = [];
  const result = await sync(client(async (url, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer fixture');
    calls.push(url);
    return calls.length === 1 ? Response.json({ categories }) : page(calls.length - 1, calls.length);
  }));
  assert.deepEqual(calls, ['/categories', '/jobs?state=published&page=1&per=50', '/jobs?state=published&page=2&per=50'].map(p => 'https://api.jobboardly.com/v1' + p));
  assert.equal(result.totals.proposed, 2);
  assert.equal(result.totals.applied, 0);
});
test('mock write preserves manual IDs, unions uniquely, second pass makes no changes', async () => {
  let current = job, writes = 0;
  const mock = client(async (url, options) => {
    if (url.endsWith('/categories')) return Response.json({ categories });
    if (url.includes('?')) return Response.json({ jobs: [current], meta: { current_page: 1, total_pages: 1, total_count: 1 } });
    assert.equal(url, 'https://api.jobboardly.com/v1/jobs/42');
    if (options.method === 'PATCH') {
      writes++;
      assert.deepEqual(JSON.parse(options.body), { category_ids: [10, 11, 13, 12] });
      current = { ...job, category_ids: [10, 11, 13, 12], categories: [...job.categories, 'Per Diem', 'Outpatient'] };
    }
    return Response.json(current);
  });
  await sync(mock, { apply: true });
  assert.equal((await sync(mock, { apply: true })).totals.unchanged, 1);
  assert.equal(writes, 1);
});
test('missing or ambiguous catalog names are never guessed', async () => {
  const report = await sync({ categories: async () => [...categories.slice(0, 3), { id: 15, name: 'outpatient' }], jobs: async () => [job] });
  assert.equal(report.totals.proposed, 0);
  assert.equal(report.rows[0].review.length, 2);
});
test('stale manual edits stop a mock write', async () => {
  await assert.rejects(sync({ categories: async () => categories, jobs: async () => [job],
    job: async () => ({ ...job, category_ids: [10], categories: job.categories.slice(0, 1) }) }, { apply: true }), /changed/);
});
test('incomplete category data fails closed', async () => {
  await assert.rejects(sync({ categories: async () => categories, jobs: async () => [{ ...job, category_ids: undefined }] }), /inconsistent/);
});
test('repeated page aborts', async () => assert.rejects(client(async () => page(1, 42)).jobs(), /pagination/));
test('401 fails without exposing response text', async () => {
  await assert.rejects(client(async () => new Response('secret', { status: 401 })).categories(), e => /401/.test(e.message) && !e.message.includes('secret'));
});
test('429 honors Retry-After, server errors back off', async () => {
  const waits = [];
  const api = createClient({ key: 'fixture', sleep: async ms => waits.push(ms), request: async () => {
    if (!waits.length) return new Response('', { status: 429, headers: { 'Retry-After': '4' } });
    if (waits.length === 1) return new Response('', { status: 503 });
    return Response.json({ categories });
  } });
  assert.deepEqual(await api.categories(), categories);
  assert.deepEqual(waits, [4000, 2000]);
});
test('no replay on failed PATCH', async () => {
  let calls = 0;
  await assert.rejects(client(async () => { calls++; return new Response('', { status: 409 }); }).update(42, [10]), /409/);
  assert.equal(calls, 1);
});

const instant = '2026-12-16T12:00:00Z';
for (const state of ['draft', 'expired', 'pending', 'rejected', 'reported', 'unpublished', undefined]) {
  test(`exclude state ${state}`, () => assert.equal(isActive({ ...job, state }), false));
}
for (const [label, fields, expected] of [
  ['publication at cutoff, no expiry', { published_at: instant }, true],
  ['scheduled publication', { published_at: '2026-12-16T12:00:01Z' }, false],
  ['unknown publication', { published_at: null }, false],
  ['malformed publication', { published_at: 'invalid' }, false],
  ['expired despite published state', { expires_at: '2026-12-16T05:59:59-06:00' }, false],
  ['expiry at cutoff', { expires_at: instant }, false],
  ['future expiry', { expires_at: '2026-12-16T12:00:01Z' }, true],
  ['missing expiry field', { expires_at: undefined }, false],
  ['malformed expiry', { expires_at: 'invalid' }, false]
]) test(label, () => assert.equal(isActive({ ...job, ...fields }, Date.parse(instant)), expected));

test('exclude inactive listings before planning and surface unresolved category IDs', async () => {
  const result = await sync({ categories: async () => categories, jobs: async () => [job,
    { ...job, id: 43, state: 'draft' }, { ...job, id: 44, expires_at: '2025-02-01T00:00:00Z' }] });
  assert.deepEqual(result.rows.map(row => row.id), [42]);
  assert.equal(result.totals.excluded, 2);
  assert.equal(result.totals.proposed, 1);
  assert.equal(Object.keys(result.requiredCategoryIds).length, 10);
  assert.equal(result.requiredCategoryIds.Outpatient, 12);
  assert.equal(result.requiredCategoryIds.Travel, null);
});

test('single-job CLI never enumerates the board or writes a different record', async () => {
  const calls = [];
  const api = client(async (url, options) => {
    const path = new URL(url).pathname;
    calls.push(`${options.method} ${path}`);
    if (path === '/v1/categories') return Response.json({ categories });
    assert.equal(path, '/v1/jobs/42');
    return Response.json(calls.includes('PATCH /v1/jobs/42') ? { ...job, category_ids: [10, 11, 13, 12], categories: [...job.categories, 'Per Diem', 'Outpatient'] } : job);
  });
  const result = await sync(api, parseArgs(['--apply', '--job-id', '42']));
  assert.equal(result.totals.applied, 1);
  assert.deepEqual(calls, ['GET /v1/categories', 'GET /v1/jobs/42', 'GET /v1/jobs/42', 'PATCH /v1/jobs/42', 'GET /v1/jobs/42']);
});
test('targeted mode defaults to dry run and excludes inactive targets', async () => {
  const api = { categories: async () => categories, job: async id => ({ ...job, id, state: 'expired' }) };
  const opts = parseArgs(['--job-id=42']);
  assert.equal(opts.apply, false);
  assert.equal((await sync(api, opts)).totals.excluded, 1);
  assert.equal((await sync(api, { ...opts, apply: true })).totals.applied, 0);
});
test('wrong job returned on either read always stops before PATCH', async () => {
  for (const wrongRead of [1, 2]) {
    let reads = 0, writes = 0;
    const api = { categories: async () => categories, job: async () => ({ ...job, id: ++reads === wrongRead ? 43 : 42 }), update: () => writes++ };
    await assert.rejects(sync(api, { apply: true, jobId: 42 }), /Unexpected job ID|changed/);
    assert.equal(writes, 0);
  }
});
test('invalid or repeated selectors cannot silently fall back to bulk mode', () => {
  for (const value of ['', '0', '-1', '1.5', '42,43', '1e2', '9007199254740992', '--apply']) {
    assert.throws(() => parseArgs(['--apply', '--job-id', value]));
  }
  assert.throws(() => parseArgs(['--apply', '--job-id']));
  assert.throws(() => parseArgs(['--job-id=42', '--job-id', '43', '--apply']));
  assert.throws(() => parseArgs(['--public', '--job-id', '42']));
  assert.throws(() => parseArgs(['--dry-run', '--apply', '--job-id', '42']));
});

const namesById = new Map(categories.map(c => [c.id, c.name]));
const before = { ...job, updated_at: '2026-01-01T00:00:00Z', company: { name: 'Clinic' } };
const after = { ...before, updated_at: '2026-01-02T00:00:00Z', category_ids: [10, 12, 11, 13],
  categories: [10, 12, 11, 13].map(id => namesById.get(id)) };
test('server timestamp changes and category reordering are permitted', () => {
  verifyUpdate(before, after, [10, 11, 13, 12], namesById);
});
for (const field of [{ title: 'Other title' }, { company: { name: 'Different' } }, { salary_min: 5 },
  { id: 100 }, { state: 'draft' }, { published_at: null }, { category_ids: [10, 12, 13] }, { categories: [] }]) {
  test(`reject unexpected ${Object.keys(field)[0]} change`, () => {
    assert.throws(() => verifyUpdate(before, { ...after, ...field }, after.category_ids, namesById));
  });
}
test('independent GET detects removed field and stops before next job', async () => {
  let writes = 0;
  const { company, ...missing } = after;
  const api = { categories: async () => categories, jobs: async () => [before, { ...before, id: 43 }],
    job: async () => writes ? missing : before, update: async () => { writes++; return after; } };
  await assert.rejects(sync(api, { apply: true }), /company/);
  assert.equal(writes, 1);
});

for (const [label, expected] of [
  ['Employment Type: Temporary-to-Permanent', 'Temp to Perm'],
  ['Job Type: Temp to PermSchedule: Full time', 'Temp to Perm'],
  ['Job Type: Contract-to-Permanent', 'Temp to Perm'],
  ['Job Type: Temp to Perm. Hiring a permanent PT.', 'Temp to Perm'],
  ['Position Type = Permanent. Hiring a temp-to-perm PT.', 'Permanent'],
  ['Job Type: Travel. Hiring a permanent PT.', 'Travel'],
  ['Job Type: Permanent. Job Type: Temp to Perm.', null],
  ['Employment Type: Permanent or Temp to Perm', null],
  ['Job Type: Temp to Perm / Permanent', null],
  ['Employment Type: Temporary. Hiring a permanent PT.', null],
  ['Job Type: Full-time. Permanent address required.', null],
  ['Employment Type: Contract', null]
]) test(`imported employment evidence: ${label}`, () => {
  const { evidence } = classify({ imported: true, title: 'PT', plain_description: label });
  assert.deepEqual(evidence.map(e => [e.category, e.source]), expected ? [[expected, 'employment label']] : []);
});

test('work types never overwrite manual assignments or infer permanence from an arrangement', () => {
  for (const arrangement of ['fulltime', 'parttime', 'temporary', 'contract']) {
    assert.deepEqual(classify({ title: 'PT', arrangement }).evidence, []);
  }
  for (const title of ['PT - Temp / Permanent', 'PT - Permanent license required']) {
    assert.deepEqual(classify({ title }).evidence, []);
  }
  const [row] = preview([{ title: 'PT', categories: [{name:'Permanent'}, {name:'Manual'}],
    description: { plain: 'Job Type: Temp-to-Perm' } }]).rows;
  assert.deepEqual(row.existing, ['Permanent', 'Manual']);
  assert.deepEqual(row.additions, []);
  assert.ok(row.review.includes('Existing work category conflicts with Temp to Perm'));
});

test('aggregator frequency is a source-filtered GET-only count, excluding inactive jobs and private fields', async () => {
  const { aggregatorFrequency } = await import('../scripts/job-categorization/work-frequency.mjs');
  const jobs = ['Temp-to-Perm', 'Permanent', 'Permanent'].map((type, i) => ({ ...job, id: i+1,
    title:'PT', imported:true, plain_description:'Employment Type: '+type, arrangement:'fulltime',
    categories:i===1?['Permanent']:[], category_ids:i===1?[20]:[], expires_at:i===2?'2020-01-01':null }));
  const report = await aggregatorFrequency({key:'fixture',sleep:async()=>{},request:async(url,options)=>{
    assert.equal(options.method,'GET');
    if(url.endsWith('/categories'))return Response.json({categories:[{id:20,name:'Permanent'},{id:21,name:'Temp to Perm'}]});
    assert.equal(new URL(url).searchParams.get('source'),'aggregator');
    return Response.json({jobs,meta:{current_page:1,total_count:3,total_pages:1}});
  }});
  assert.equal(report.active,2);
  assert.equal(report.categories.Permanent.assignedPercent,50);
  assert.equal(report.categories.Permanent.proposed,0);
  assert.equal(report.categories['Temp to Perm'].proposed,1);
  assert.equal(report.categories['Temp to Perm'].matchPercent,50);
  assert.deepEqual(report.categories['Temp to Perm'].evidence,{'employment label':1});
  assert.doesNotMatch(JSON.stringify(report),/fixture|Employment Type:|plain_description|category_ids/);
});

for (const [plain_description, expected] of [
  ['We offer student loan forgiveness. Relocation assistance is provided. $10,000 sign-on bonus!',
    ['Student Loan Assistance', 'Relocation Assistance', 'Sign-On Bonuses']],
  ['Our hospital qualifies for the Public Service Loan Forgiveness (PSLF) program.', ['Student Loan Assistance']],
  ['PSLF eligible; paid relocation; signing bonus: up to $3,000.', ['Student Loan Assistance', 'Relocation Assistance', 'Sign-On Bonuses']],
  ['Student loan repayment assistance and tuition reimbursement', ['Student Loan Assistance']],
  ['No relocation assistance or sign-on bonus. Not eligible for PSLF.', []],
  ['Benefits: relocation assistance is not available. Sign-on bonus: No.', []],
  ['Ask about student loan forgiveness. Relocation assistance may be available.', []],
  ['Sign-on bonus policy. Relocation assistance. Information on PSLF.', []],
  ['We offer a sign-on bonus. Sign-on bonus not available for this position.', []],
  ['We do not offer relocation assistance. No signing bonus offered.', []],
  ['Sign-on bonus: $0. Relocation assistance: N/A.', []]
]) test(`offer evidence: ${plain_description}`, () => {
  assert.deepEqual(classify({ title: 'PT', plain_description }).benefits.map(h => h.category), expected);
});

test('explicit benefits and existing manual categories remain independent of additive writes', () => {
  const job = { title: 'PT', categories: ['Manual', 'Relocation Assistance'], plain_description: 'Sign-on bonus available' };
  const result = classify(job);
  assert.deepEqual(result.benefits.map(h => h.source), ['category', 'description']);
  assert.deepEqual(result.evidence, []);
  assert.deepEqual(job.categories, ['Manual', 'Relocation Assistance']);
});

test('native assignments override inference; denials still suppress loose aliases', () => {
  const job = { title: 'PT', categories: ['Sign-On Bonuses'], plain_description: 'No sign-on bonus offered.' };
  assert.deepEqual(classify(job).benefits.map(h => h.source), ['category']);
  assert.deepEqual(classify({ ...job, categories: ['Signing Bonus'] }).benefits, []);
  assert.deepEqual(job.categories, ['Sign-On Bonuses']);
});

test('native benefit IDs and description matches never cause category writes', async () => {
  const { plan, catalog } = await import('../scripts/job-categorization/sync.mjs');
  const categories = ['Student Loan Assistance', 'Relocation Assistance', 'Sign-On Bonuses'];
  const index = catalog(categories.map((name, i) => ({ id: 19974 + i, name })));
  const result = plan({ id: 1, title: 'PT', category_ids: [19976, 19975], categories: categories.slice(1).reverse(),
    plain_description: 'Signing bonus offered. PSLF eligible.' }, index);
  assert.deepEqual(result.category_ids, [19976, 19975]);
  assert.deepEqual(result.additions, []);
  assert.deepEqual(result.benefits.map(hit => hit.category), categories);
});

for (const plain_description of [
  'New grads welcome!', 'New graduates are encouraged to apply.', 'Recent graduates will be considered.',
  'New grads will be trained.', 'We welcome new PT graduates.', 'Open to new grads.', 'New graduates welcome. No prior experience required.',
  'One year of experience preferred; new graduates are welcome.', 'We will train the right new graduate.',
  'New grads welcome! Experience preferred but not required.', 'New grad friendly.', 'New grads welcome! No prior PT experience required.', 'Experience required: 0 years. New grads welcome.'
]) test(`graduate eligibility: ${plain_description}`, () => {
  assert.deepEqual(classify({ title: 'PT', plain_description }).benefits.map(h => h.category), ['New Grad']);
});
for (const plain_description of [
  'New grads welcome! 2 years of PT experience are required.', 'Mentor new graduates.', 'New grad mentorship program.', 'Graduate of an accredited physical therapy program.',
  'New grads welcome, but must have 2+ years in outpatient therapy.', 'We do not accept new grads.', 'New grads welcome. New graduates will not be considered.',
  'New grads welcome. Must have 2 years of outpatient experience.', 'New grads welcome; minimum of one year of experience.',
  'New grads welcome. Experience: 2 years required.', 'New graduates encouraged to apply. Prior experience required.',
  'New grads welcome, but experienced candidates only.', 'Not open to new grads.'
]) test(`not graduate eligibility: ${plain_description}`, () => {
  assert.deepEqual(classify({ title: 'PT', plain_description }).benefits, []);
});
for (const plain_description of [
  'No student loan repayment but we offer student loan forgiveness.', 'Employer will make contributions to your student loans.',
  'We contribute $200 per month toward your student loans.', 'Employer contributions toward your student loans.', 'Employer student loan contributions.',
  'Student loan repayment program — tax free.', 'We offer student loan assistance.',
  'Up to $25,000 for student loans!', 'Our company pays your student loans.'
]) test(`student loan assistance: ${plain_description}`, () => {
  assert.deepEqual(classify({ title: 'PT', plain_description }).benefits.map(h => h.category), ['Student Loan Assistance']);
});
for (const plain_description of ['Student loan repayment assistance not offered.', 'We provide student loan repayment counseling.',
  'Tuition reimbursement.', 'No student loan contributions.', 'Ask about student loan repayment assistance.', 'Do you have student loans?']) {
  test(`not loan assistance: ${plain_description}`, () => assert.deepEqual(classify({ title: 'PT', plain_description }).benefits, []));
}
test('native legacy and renamed loan tags deduplicate; experience overrides native graduate eligibility', () => {
  const categories = ['Student Loan Forgiveness', 'Student Loan Assistance', 'New Grad'];
  const job = { title: 'PT', categories, plain_description: 'PSLF eligible.' };
  assert.deepEqual(classify(job).benefits.map(h => h.category), ['Student Loan Assistance', 'New Grad']);
  assert.deepEqual(classify({ ...job, plain_description: 'No new graduates.' }).benefits.map(h => h.category), ['Student Loan Assistance']);
});
