import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceSettings } from '../scripts/job-categorization/classifier.mjs';
import { sync } from '../scripts/job-categorization/sync.mjs';
import { execute, prepare } from '../scripts/job-categorization/scheduled.mjs';
import { audit, migrate } from '../scripts/job-categorization/settings-backfill.mjs';
import { signalSearchRefresh } from '../scripts/job-categorization/search-refresh.mjs';

const categories = [...practiceSettings.map((name, i) => ({ name, id: 19899 + i })),
  ...['PT', 'Travel', 'Per Diem', 'Permanent', 'Temp to Perm'].map((name, i) => ({ name, id: 10 + i }))];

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
  assert.equal(options.body, undefined);
  assert.deepEqual(options.headers, { Authorization: 'Bearer fixture' });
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
  assert.equal(post.mock.callCount(), fail - 1);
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
  assert.equal(post.mock.callCount(), 2);
});

test('optional secret and sanitized best-effort errors', async t => {
  const { post } = fixture(t);
  const warn = t.mock.method(console, 'warn', () => {});
  delete process.env.SEARCH_SIGNAL_SECRET;
  await signalSearchRefresh();
  assert.equal(post.mock.callCount(), 0);
  process.env.SEARCH_SIGNAL_SECRET = 'fixture';
  post.mock.mockImplementation(async () => new Response('fixture', { status: 503 }));
  await signalSearchRefresh();
  post.mock.mockImplementation(async () => { throw Error('fixture'); });
  await signalSearchRefresh();
  assert.equal(warn.mock.callCount(), 2);
  for (const call of warn.mock.calls) assert.doesNotMatch(call.arguments.join(' '), /fixture/);
});
