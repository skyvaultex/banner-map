// Separate from the recurring work + setting sync. No writes without a reviewed digest.
import { createHash } from 'node:crypto';
import { appendFile, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal } from 'node:util';
import { createClient, isId } from './client.mjs';
import { signalSearchRefresh } from './search-refresh.mjs';
import { practiceSettings } from './classifier.mjs';
import { catalog, isActive, plan, verifyUpdate } from './sync.mjs';

const originalIds = [19899, 19900, 19901, 19902, 19903];
const fold = name => name.toLowerCase().replace(/[\s-]+/g, ' ').trim();
const recognized = new Set(practiceSettings.map(fold));
const digest = value => createHash('sha256').update(value).digest('hex');
const sameIds = (a, b) => a.length === b.length && new Set(a).size === a.length && a.every(id => b.includes(id));

export function audit(jobs, categories) {
  const index = categories && catalog(categories);
  const ids = index && practiceSettings.map(name => index.names.get(fold(name)));
  if (ids && (!ids.every(isId) || !equal(ids.slice(0, 5), originalIds))) {
    throw new Error('Missing, duplicate or changed practice setting IDs. Review the category catalog first.');
  }
  const missing = [], counts = {}, seen = new Set();
  const now = Date.now();
  for (const job of jobs) {
    if (!isActive(index ? job : { ...job, state: 'published' }, now)) continue;
    const row = plan(job, index, true);
    const key = index ? row.id : row.url;
    if (!key || seen.has(key)) throw new Error('Missing or duplicate listing');
    seen.add(key);
    if (row.existing.some(name => recognized.has(fold(name)))) continue;
    for (const name of row.additions) counts[name] = (counts[name] || 0) + 1;
    const evidence = row.evidence.filter(e => row.additions.includes(e.category));
    const explicitUnknown = /please contact for setting details/i.test(job.plain_description ?? job.description?.plain);
    missing.push({ url: row.url, title: row.title, additions: row.additions, evidence,
      reason: evidence.length ? 'supported' : explicitUnknown ? 'source withheld setting' :
        row.review.find(r => r.startsWith('setting:')) ?? 'review',
      ...(index && evidence.length ? { before: job, planned: row.category_ids } : {}) });
  }
  const proposed = missing.filter(r => r.additions.length).length;
  const before = seen.size - missing.length;
  return { totals: { active: seen.size, before, proposed, after: before + proposed, unresolved: missing.length - proposed, counts }, ids, missing };
}

// Ignore only the server-generated edit timestamp and the category fields during restoration.
function unchanged({ updated_at, categories, category_ids, ...rest }) { return rest; }

export async function migrate(client, snapshot, journal, record, rollback = false) {
  const categories = await client.categories();
  const index = catalog(categories);
  if (!equal(audit([], categories).ids, snapshot.ids)) throw new Error('Category catalog changed');
  const attempted = new Set(journal.map(entry => entry.id));
  if (!rollback && journal.some(entry => entry.rollback)) throw new Error('Rollback started. Re-plan before applying.');
  const verified = [];
  try {
    for (const { before, planned } of snapshot.missing) {
      if (!before || (rollback && !attempted.has(before.id))) continue;
      const current = await client.job(before.id);
      const target = rollback ? before.category_ids : planned;
      if (!isActive(current) || !equal(unchanged(current), unchanged(before)) || !target.length ||
          !equal(current.categories, current.category_ids.map(id => index.ids.get(id)))) throw new Error(`Changed or inactive job ${before.id}`);
      if (!before.category_ids.length || !before.category_ids.every(id => planned.includes(id)) ||
          !planned.every(id => before.category_ids.includes(id) || snapshot.ids.includes(id))) throw new Error('Invalid settings-only plan');
      if (sameIds(current.category_ids, target)) continue;
      if (rollback ? !sameIds(current.category_ids, planned) :
          !equal(current, before) || !equal(plan(current, index, true).category_ids, planned)) {
        throw new Error(`Stale plan for job ${before.id}`);
      }
      await record({ id: current.id, rollback });
      const saved = await client.update(current.id, target);
      for (const result of [saved, await client.job(current.id)]) {
        verifyUpdate(current, result, target, index.ids, rollback);
      }
      verified.push(current.id);
    }
  } finally {
    if (verified.length) void signalSearchRefresh(verified);
  }
  return verified.length;
}

// Re-read the full published inventory independently of the write responses and journal.
export async function verifyMigration(client, snapshot) {
  const categories = await client.categories();
  const jobs = await client.jobs();
  const report = audit(jobs, categories);
  if (!equal(report.ids, snapshot.ids)) throw new Error('Category catalog changed');
  const index = catalog(categories);
  const live = new Map(jobs.map(job => [job.id, job]));
  const verified = new Set();
  let added = 0;
  for (const { before, planned } of snapshot.missing) {
    if (!before) continue;
    const current = live.get(before.id);
    if (!current || verified.has(before.id)) throw new Error(`Missing or duplicate target ${before.id}`);
    verifyUpdate(before, current, planned, index.ids);
    verified.add(before.id);
    added += planned.length - before.category_ids.length;
  }
  if (verified.size !== snapshot.totals.proposed) throw new Error('Target count mismatch');
  return { verified: verified.size, added, inventory: report.totals };
}

async function run([mode, file, approved, ...extra]) {
  if (extra.length || !['--catalog', '--public', '--dry-run', '--apply', '--verify', '--rollback'].includes(mode)) throw new Error('Expected --catalog, --public, --dry-run, --apply, --verify or --rollback');
  if (mode === '--catalog') {
    const categories = await createClient().categories();
    const { names } = catalog(categories);
    console.table(practiceSettings.map(name => ({ name, id: names.has(fold(name)) ? names.get(fold(name)) ?? 'ambiguous' : 'missing' })));
    audit([], categories);
    return;
  }
  if (mode === '--public') {
    const response = await fetch('https://www.ptcompactstates.com/jobs.json', { credentials: 'omit', signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Feed HTTP ${response.status}`);
    console.log(JSON.stringify(audit(await response.json()), null, 2));
    return;
  }
  if (!file) throw new Error('Supply a new private snapshot path outside the repository');
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const folder = await realpath(dirname(resolve(file)));
  if ((folder + '/').startsWith(root)) throw new Error('Keep private snapshots outside the repository');
  const client = createClient();
  if (mode === '--dry-run') {
    const categories = await client.categories();
    const { ids } = audit([], categories);
    console.table(practiceSettings.map((name, i) => ({ name, id: ids[i] })));
    const snapshot = audit(await client.jobs(), categories);
    if (snapshot.missing.some(r => r.before && !r.before.category_ids.length)) throw new Error('Cannot restore empty category arrays with this client');
    const data = JSON.stringify(snapshot, null, 2);
    await writeFile(file, data, { mode: 0o600, flag: 'wx' });
    console.log(snapshot.totals, digest(data));
    return;
  }
  const data = await readFile(file, 'utf8');
  if (digest(data) !== approved) throw new Error('Supply the reviewed backup SHA-256');
  if (mode === '--verify') {
    console.log(await verifyMigration(client, JSON.parse(data)));
    return;
  }
  const log = file + '.jsonl';
  const rollback = mode === '--rollback';
  let lines;
  try { lines = await readFile(log, 'utf8'); }
  catch (error) { if (rollback || error.code !== 'ENOENT') throw error; lines = ''; }
  const journal = lines.split('\n').filter(Boolean).map(line => JSON.parse(line));
  const record = entry => appendFile(log, JSON.stringify(entry) + '\n', { mode: 0o600 });
  console.log('Verified updates:', await migrate(client, JSON.parse(data), journal, record, rollback));
}

if (import.meta.main) {
  try { await run(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
