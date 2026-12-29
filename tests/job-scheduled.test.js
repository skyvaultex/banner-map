import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '../scripts/job-categorization/client.mjs';
import { required } from '../scripts/job-categorization/sync.mjs';
import { execute, openSnapshot, prepare, seal } from '../scripts/job-categorization/scheduled.mjs';

const categories = ['Physical Therapist (PT)', ...required].map((name, i) => ({ id: i + 1, name }));
const listing = id => ({ id, state: 'published', title: 'Outpatient Physical Therapist - PRN',
  published_at: '2025-01-01T00:00:00Z', expires_at: null, category_ids: [1], categories: [categories[0].name],
  imported: id % 2 === 0, updated_at: '2026-01-01T00:00:00Z' });

function board(count, alter = () => {}) {
  const records = new Map();
  const writes = [];
  const pages = [];
  const get = id => records.get(id) ?? listing(id);
  const client = createClient({ key: 'fixture', request: async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/v1/categories') return Response.json({ categories });
    if (pathname === '/v1/jobs') {
      assert.equal(searchParams.get('state'), 'published');
      assert.equal(searchParams.has('source'), false);
      const page = Number(searchParams.get('page'));
      pages.push(page);
      const start = (page - 1) * 50;
      const data = { jobs: Array.from({ length: Math.min(50, count - start) }, (_, i) => get(start + i + 1)),
        meta: { current_page: page, total_pages: Math.ceil(count / 50), total_count: count } };
      alter(data, page);
      return Response.json(data);
    }
    const id = Number(pathname.split('/').at(-1));
    if (options.method === 'PATCH') {
      const ids = JSON.parse(options.body).category_ids;
      writes.push(id);
      records.set(id, { ...get(id), category_ids: ids, categories: ids.map(n => categories[n - 1].name) });
    }
    return Response.json(get(id));
  } });
  return { client, pages, writes, records };
}
const run = '12-1';
const snapshot = batch => ({ targets: batch.targets, run });
const metrics = () => ({ failed: 0, updated: 0 });

test('20,000 jobs: two edges, bounded overlapping windows, full coverage in 18 passes', async () => {
  const { client, pages } = board(20000);
  let cursor = 3;
  const seen = new Set();
  for (let n = 0; n < 18; n++) {
    pages.length = 0;
    const scan = await client.window(cursor);
    for (const job of scan.jobs) seen.add(job.id);
    assert.ok(pages.length <= 28);
    assert.deepEqual(pages.slice(0, 2), [1, 2]);
    assert.deepEqual(pages.slice(-2), [399, 400]);
    assert.equal(new Set(pages).size, pages.length);
    cursor = scan.next;
  }
  assert.equal(seen.size, 20000);
  assert.equal(cursor, 3);
});

test('shrinking inventory resets stale cursor and small boards read every page', async () => {
  const { client } = board(1499);
  assert.equal((await client.window(999)).next, 25);
  assert.equal((await board(1000).client.window(25)).jobs.length, 1000);
  assert.equal((await board(0).client.window()).jobs.length, 0);
});

test('duplicate IDs, pagination drift and incomplete pages cannot produce a plan', async () => {
  for (const corrupt of [data => { data.jobs[0].id = 1; }, data => data.meta.total_count++, data => data.jobs.pop()]) {
    const { client, writes } = board(2000, (data, n) => { if (n === 2) corrupt(data); });
    await assert.rejects(prepare(client, 3));
    assert.deepEqual(writes, []);
  }
});

test('hourly batch cap holds cursor on backlog, dry run performs no writes', async () => {
  const { client, writes } = board(20000);
  const batch = await prepare(client, 25);
  assert.equal(batch.next, 25);
  assert.equal(batch.targets.length, 100);
  assert.equal(batch.metrics.deferred, 1300);
  assert.equal(batch.metrics.retrieved, 1400);
  assert.deepEqual(writes, []);
});

test('public-safe encrypted snapshot is authenticated, randomized and contains original IDs', async () => {
  const { client } = board(2);
  const data = snapshot(await prepare(client, 3));
  const key = randomBytes(32).toString('hex');
  const bytes = seal(data, key);
  assert.deepEqual(openSnapshot(bytes, key), data);
  assert.deepEqual(data.targets[0].original, [1]);
  assert.ok(!JSON.stringify(data).includes('Therapist'));
  assert.notDeepEqual(bytes, seal(data, key));
  assert.throws(() => seal(data, ''));
  assert.throws(() => openSnapshot(bytes, '0'.repeat(64)));
  bytes[30] ^= 1;
  assert.throws(() => openSnapshot(bytes, key));
});

test('a lost response after PATCH is not replayed on recovery; edits and later publications are reconsidered', async () => {
  const { client, writes, records } = board(4);
  records.set(4, { ...listing(4), state: 'pending' });
  const first = await prepare(client, 3);
  assert.equal(first.metrics.processed, 3);
  const counters = metrics();
  await assert.rejects(execute({ ...client, update: async (id, ids) => {
    const job = await client.update(id, ids);
    if (id === 2) throw new Error('timeout');
    return job;
  } }, snapshot(first), run, counters), /timeout/);
  assert.deepEqual(counters, { updated: 1, failed: 1 });
  assert.deepEqual(writes, [1, 2]);
  const retry = await prepare(client, 3);
  assert.deepEqual(retry.targets.map(t => t.id), [3]);
  await execute(client, snapshot(retry), run, metrics());
  assert.equal((await prepare(client, 3)).metrics.proposed, 0);
  records.set(4, listing(4));
  records.set(1, { ...records.get(1), title: 'Home Health PT - PRN' });
  const next = await prepare(client, 3);
  assert.deepEqual(next.targets.map(t => t.id), [1, 4]);
  await execute(client, snapshot(next), run, metrics());
  assert.deepEqual(writes, [1, 2, 3, 1, 4]);
  assert.ok(records.get(1).categories.includes('Outpatient'));
});

test('mismatched run, duplicate target, manual edit or expiration after planning blocks writes', async () => {
  const { client, writes, records } = board(1);
  const batch = snapshot(await prepare(client, 3));
  await assert.rejects(execute(client, batch, 'other', metrics()));
  await assert.rejects(execute(client, { run, targets: [...batch.targets, ...batch.targets] }, run, metrics()));
  for (const change of [{ updated_at: '2026-02-01T00:00:00Z' }, { expires_at: '2020-01-01T00:00:00Z' },
    { categories: [], category_ids: [] }]) {
    records.set(1, { ...listing(1), ...change });
    await assert.rejects(execute(client, batch, run, metrics()));
  }
  assert.deepEqual(writes, []);
});

test('incomplete catalog stops the scheduler before any writes', async () => {
  const { client } = board(1);
  await assert.rejects(prepare({ ...client, categories: async () => categories.slice(1, 4) }, 3));
});

test('one shifting page is discarded and the entire window re-read before planning', async () => {
  let shifted = false;
  const { client, pages } = board(101, (data, page) => {
    if (page === 2 && !shifted) {
      data.meta.total_count++;
      shifted = true;
    }
  });
  const batch = await prepare(client, 3);
  assert.deepEqual(pages, [1, 2, 1, 2, 3]);
  assert.equal(batch.metrics.processed, 101);
});

test('simulate 20,000 fresh listings under sustained mixed-source imports with a failed run', async () => {
  // Keep 20k active by retiring older jobs. New jobs enter on both edges.
  let jobs = Array.from({ length: 20000 }, (_, i) => ({ ...listing(i + 1), title: 'PT' }));
  let cursor = 3;
  const changed = new Set();
  const all = new Map(jobs.map(j => [j.id, j]));
  const api = {
    categories: async () => categories,
    window: async start => {
      const end = Math.min(start + 23, 398);
      return { total: jobs.length, next: end < 398 ? end - 1 : 3,
        jobs: [...jobs.slice(0, 100), ...jobs.slice((start - 1) * 50, end * 50), ...jobs.slice(-100)] };
    },
    job: async id => all.get(id),
    update: async (id, ids) => {
      assert.ok(!changed.has(id));
      changed.add(id);
      const updated = { ...all.get(id), category_ids: ids, categories: ids.map(n => categories[n - 1].name) };
      all.set(id, updated);
      return updated;
    }
  };
  let imports = 0;
  for (let hour = 0; hour < 720; hour++) {
    const incoming = Array.from({ length: Math.floor((hour + 1) * 20000 / 720) - imports }, () => listing(20000 + ++imports));
    for (const record of incoming) all.set(record.id, record);
    jobs.splice(10000, incoming.length);
    jobs.unshift(...incoming.slice(0, 14));
    jobs.push(...incoming.slice(14));
    if (hour === 40) continue;
    const batch = await prepare(api, cursor);
    await execute(api, snapshot(batch), run, metrics());
    cursor = batch.next;
    jobs = jobs.map(j => all.get(j.id));
  }
  assert.equal(changed.size, 20000);
});

test('Actions steps require a persisted backup, bind its digest, and emit only counts', t => {
  const temp = mkdtempSync(join(tmpdir(), 'ptc-mock-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const env = { GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '33', GITHUB_RUN_ATTEMPT: '1',
    RUNNER_TEMP: temp, GITHUB_OUTPUT: join(temp, 'outputs'), GITHUB_STEP_SUMMARY: join(temp, 'summary'),
    CATEGORIZATION_WRITE: 'true', JOBBOARDLY_API_KEY: 'test-key-only', CATEGORY_ROLLBACK_KEY: randomBytes(32).toString('hex') };
  const fake = `
    const categories = ${JSON.stringify(categories)};
    let job = ${JSON.stringify(listing(222333444))};
    globalThis.fetch = async (url, options) => {
      if (url.endsWith('/categories')) return Response.json({categories});
      if (url.includes('?')) return Response.json({jobs:[job], meta:{current_page:1,total_pages:1,total_count:1}});
      if (options.method === 'PATCH') {
        console.log('mock patch');
        const ids = JSON.parse(options.body).category_ids;
        job = {...job,category_ids:ids,categories:ids.map(id=>categories[id-1].name)};
      }
      return Response.json(job);
    };`;
  const step = command => spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(fake),
    'scripts/job-categorization/scheduled.mjs', command], { env, encoding: 'utf8', timeout: 10000 });
  assert.equal(step('plan').status, 0);
  const digest = readFileSync(env.GITHUB_OUTPUT, 'utf8').trim().split('=')[1];
  env.SNAPSHOT_DIGEST = digest;
  const missing = step('apply');
  assert.equal(missing.status, 1);
  assert.doesNotMatch(missing.stdout, /mock patch/);
  env.ARTIFACT_ID = '123';
  env.SNAPSHOT_DIGEST = 'incorrect';
  assert.equal(step('apply').status, 1);
  env.SNAPSHOT_DIGEST = digest;
  const ok = step('apply');
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /updated: 1/);
  assert.doesNotMatch(readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8') + ok.stdout, /222333444|Therapist|test-key-only/);
});


test('scheduled AMN import is additive, verified, rollback-ready and idempotent', async () => {
  const { client, records, writes } = board(2);
  const id = name => categories.find(c => c.name === name).id;
  const existing = ['Physical Therapist (PT)', 'Travel'];
  for (const n of [1, 2]) records.set(n, { ...listing(n), title: 'PT', categories: existing,
    category_ids: existing.map(id), url: `https://www.ptcompactstates.com/jobs/pt-${n}0000000`,
    plain_description: 'New graduates welcome. PT position available in our sub-acute/skilled nursing rehab department.' });
  const batch = await prepare(client, 3, true);
  assert.deepEqual(writes, []);
  assert.equal(batch.metrics.skilledId, id('Skilled'));
  assert.equal(batch.metrics.nursingId, id('Skilled Nursing'));
  assert.equal(batch.metrics.skilledAdded, 2);
  assert.equal(batch.metrics.nursingAdded, 2);
  assert.equal(batch.metrics.bothAdded, 2);
  assert.equal(batch.metrics.otherAfter, 0);
  assert.equal(batch.metrics.matchesReviewedSets, false);
  const key = randomBytes(32).toString('hex');
  const backup = openSnapshot(seal(snapshot(batch), key), key);
  assert.deepEqual(backup.targets[1].original, existing.map(id));
  assert.deepEqual(backup.targets[1].planned, [...existing, 'Skilled Nursing', 'Skilled'].map(id));
  await execute(client, backup, run, metrics());
  assert.deepEqual(writes, [1, 2]);
  assert.equal((await prepare(client, 3)).targets.length, 0);
});

test('hold survives changed title, query and a fresh read between plan and apply', async () => {
  const { client, records, writes } = board(1);
  const batch = await prepare(client, 3);
  records.set(1, { ...listing(1), url: 'https://www.ptcompactstates.com/jobs/new-title-7899e450/?ref=a' });
  await assert.rejects(execute(client, snapshot(batch), run, metrics()), /changed/);
  const report = await prepare(client, 3, true);
  assert.equal(report.metrics.held, 1);
  assert.equal(report.targets.length, 0);
  assert.deepEqual(writes, []);
});

test('missing or duplicate native Skilled stops the scheduler', async () => {
  const { client, writes } = board(1);
  for (const list of [categories.filter(c => c.name !== 'Skilled'), [...categories, { id: 777, name: ' skilled ' }]]) {
    await assert.rejects(prepare({ ...client, categories: async () => list }, 3), /catalog incomplete/);
  }
  assert.deepEqual(writes, []);
});
