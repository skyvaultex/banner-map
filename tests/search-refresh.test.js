import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceSettings } from '../scripts/job-categorization/classifier.mjs';
import { sync } from '../scripts/job-categorization/sync.mjs';
import { execute, prepare } from '../scripts/job-categorization/scheduled.mjs';
import { audit, migrate } from '../scripts/job-categorization/settings-backfill.mjs';
import { signalSearchRefresh } from '../scripts/job-categorization/search-refresh.mjs';

const categories = [...practiceSettings.map((name, i) => ({ name, id: 19899 + i })),
  ...['PT', 'Travel', 'Per Diem', 'Permanent', 'Temp to Perm', 'Skilled'].map((name, i) => ({ name, id: 10 + i }))];

function fixture(t) {
  const original = process.env.SEARCH_SIGNAL_SECRET;
  t.after(() => {
    if (original === undefined) delete process.env.SEARCH_SIGNAL_SECRET;
    else process.env.SEARCH_SIGNAL_SECRET = original;
  });
  process.env.SEARCH_SIGNAL_SECRET = 'fixture';
  const post = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  const rows = [1, 2].map(id => ({ id, state: 'published', published_at: '2025-01-01', expires_at: null,
    title: 'Outpatient Physical Therapist', categories: ['PT'], category_ids: [10] }));
  const client = { categories: async () => categories, jobs: async () => rows,
    window: async () => ({ jobs: rows, next: 1 }), job: async id => rows[id - 1],
    async update(id, ids) {
      return rows[id - 1] = { ...rows[id - 1], category_ids: ids,
        categories: ids.map(n => categories.find(c => c.id === n).name) };
    } };
  return { client, post, rows };
}

function payloads(post) {
  return post.mock.calls.map(call => JSON.parse(call.arguments[1].body));
}

test('sync signals once without waiting, never for dry run or no-op', async t => {
  const { client, post } = fixture(t);
  post.mock.mockImplementation(() => new Promise(() => {}));
  await sync(client);
  assert.equal(post.mock.callCount(), 0);
  assert.equal((await sync(client, { apply: true })).totals.applied, 2);
  await sync(client, { apply: true });
  assert.equal(post.mock.callCount(), 1);
  const [url, options] = post.mock.calls[0].arguments;
  assert.equal(url, 'https://ptbackend-topaz.vercel.app/api/search-signal');
  assert.equal(options.method, 'POST');
  assert.deepEqual(payloads(post), [{ version: 1, jobIds: [1, 2] }]);
  assert.deepEqual(options.headers, { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' });
  assert.equal(options.redirect, 'error');
  assert.ok(options.signal instanceof AbortSignal);
});

for (const fail of [1, 2]) test(`scheduled readback failure on row ${fail}`, async t => {
  const { client, post, rows } = fixture(t);
  const batch = await prepare(client, 1);
  const stale = rows[fail - 1];
  client.job = async id => id === fail ? stale : rows[id - 1];
  await assert.rejects(execute(client, { ...batch, run: 'test' }, 'test', batch.metrics), /Unverified/);
  assert.equal(batch.metrics.failed, 1);
  assert.equal(batch.metrics.updated, fail - 1);
  assert.deepEqual(payloads(post), fail === 1 ? [] : [{ version: 1, jobIds: [1] }]);
});

test('backfill and partially failed rollback both signal verified changes', async t => {
  const { client, rows, post } = fixture(t);
  const snapshot = audit(rows, categories);
  const journal = [];
  const record = entry => journal.push(entry);
  assert.equal(await migrate(client, snapshot, journal, record), 2);
  assert.equal(post.mock.callCount(), 1);
  rows[1] = { ...rows[1], title: 'changed' };
  await assert.rejects(migrate(client, snapshot, journal, record, true), /Changed/);
  assert.deepEqual(payloads(post), [{ version: 1, jobIds: [1, 2] }, { version: 1, jobIds: [1] }]);
});

for (const mode of ['sync', 'apply', 'rollback']) test(`${mode} excludes failed readback`, async t => {
  const { client, rows, post } = fixture(t);
  const snapshot = audit(rows, categories);
  const journal = [];
  const record = entry => journal.push(entry);
  if (mode === 'rollback') {
    await migrate(client, snapshot, journal, record);
    post.mock.resetCalls();
  }
  const stale = rows[1];
  client.job = async id => id === 2 ? stale : rows[0];
  await assert.rejects(mode === 'sync' ? sync(client, { apply: true }) :
    migrate(client, snapshot, journal, record, mode === 'rollback'), /Unverified/);
  assert.deepEqual(payloads(post), [{ version: 1, jobIds: [1] }]);
});

test('filters and deduplicates across batches, continuing after a failed request', async t => {
  const { post } = fixture(t);
  const warn = t.mock.method(console, 'warn', () => {});
  const invalid = [0, -1, 1.5, '3', null, true, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1];
  await signalSearchRefresh([]);
  await signalSearchRefresh(invalid);
  assert.equal(post.mock.callCount(), 0);
  post.mock.mockImplementationOnce(() => { throw Error('fixture'); });
  const ids = Array.from({ length: 200 }, (_, i) => i + 1);
  await signalSearchRefresh([...invalid, ...ids, 1, Number.MAX_SAFE_INTEGER, 200]);
  assert.deepEqual(payloads(post), [ids.slice(0, 100), ids.slice(100), [Number.MAX_SAFE_INTEGER]]
    .map(jobIds => ({ version: 1, jobIds })));
  assert.equal(warn.mock.callCount(), 1);
});

test('legacy signal remains bodyless', async t => {
  const { post } = fixture(t);
  await signalSearchRefresh();
  const options = post.mock.calls[0].arguments[1];
  assert.equal(options.body, undefined);
  assert.deepEqual(options.headers, { Authorization: 'Bearer fixture' });
});

test('optional secret and sanitized best-effort errors', async t => {
  const { post } = fixture(t);
  const warn = t.mock.method(console, 'warn', () => {});
  delete process.env.SEARCH_SIGNAL_SECRET;
  await signalSearchRefresh([1]);
  assert.equal(post.mock.callCount(), 0);
  process.env.SEARCH_SIGNAL_SECRET = 'fixture';
  post.mock.mockImplementation(async () => new Response('fixture', { status: 503 }));
  await signalSearchRefresh([1]);
  post.mock.mockImplementation(async () => { throw Error('fixture'); });
  await signalSearchRefresh([1]);
  assert.equal(warn.mock.callCount(), 2);
  for (const call of warn.mock.calls) assert.doesNotMatch(call.arguments.join(' '), /fixture/);
});

test('verified imported work additions reach the existing refresh signal once and keep manual IDs',async t=>{
  const { client, rows, post }=fixture(t);
  for (const [i, job] of rows.entries()) {
    job.title='PT';
    job.imported=true;
    job.plain_description=i?'Job Type: Permanent':'Employment Type: Temp to Permanent';
  }
  const batch=await prepare(client,3);
  await execute(client,{...batch,run:'work-types'},'work-types',batch.metrics);
  assert.deepEqual(rows.map(r=>r.category_ids),[[10,14],[10,13]]);
  assert.deepEqual(payloads(post),[{version:1,jobIds:[1,2]}]);
  assert.equal((await prepare(client,3)).targets.length,0);
});
