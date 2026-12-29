import { isDeepStrictEqual } from 'node:util';
import { heldListing } from './skilled.mjs';
import { classify, practiceSettings } from './classifier.mjs';
import { createClient, isId } from './client.mjs';
import { signalSearchRefresh } from './search-refresh.mjs';

const fold = name => name.trim().toLowerCase().replace(/[\s-]+/g, ' ');
const work = ['Travel', 'Per Diem', 'Temp to Perm', 'Permanent'];

export const required = [...work, 'Skilled Nursing', 'Acute Care', 'Home Health', 'Outpatient', 'Rehab', 'Skilled'];

export function isActive(job, now = Date.now()) {
  if (job.state !== 'published' || typeof job.published_at !== 'string' ||
      !(Date.parse(job.published_at) <= now)) return false;
  return job.expires_at === null ||
    (typeof job.expires_at === 'string' && Date.parse(job.expires_at) > now);
}

export function catalog(categories) {
  const names = new Map(), ids = new Map();
  for (const { id, name } of categories) {
    if (!isId(id) || typeof name !== 'string' || !name.trim() || ids.has(id)) throw new Error('Invalid category catalog');
    ids.set(id, name);
    const key = fold(name);
    names.set(key, names.has(key) ? null : id);
  }
  return { names, ids };
}

export function plan(job, index, settingsOnly = false) {
  const { evidence, review, benefits, skilled } = classify(job);
  let existing, ids;
  if (index) {
    if (!isId(job.id) || !Array.isArray(job.category_ids) || !Array.isArray(job.categories) ||
        job.category_ids.length !== job.categories.length || job.category_ids.some((id, i) =>
          !index.ids.has(id) || index.ids.get(id) !== job.categories[i])) {
      throw new Error(`Missing or inconsistent category data for job ${job.id}; refusing updates`);
    }
    ids = [...new Set(job.category_ids)];
    existing = ids.map(id => index.ids.get(id));
  } else existing = (job.categories ?? []).map(c => c.name ?? c);
  const assigned = new Set(existing.map(fold));
  const additions = [];
  const held = heldListing(job);
  if (held) review.push('Manual hold pending listing review');
  else if (skilled.status === 'review') review.push(`Specialty: ${skilled.reason}`);
  if (!settingsOnly && skilled.status === 'candidate') {
    evidence.push({ category: 'Skilled', ...skilled.evidence[0] });
  }
  const hasSetting = practiceSettings.some(name => assigned.has(fold(name)));
  for (const { category } of evidence) {
    if (held || skilled.status === 'review') break;
    if (category === 'Skilled Nursing' && hasSetting) continue;
    if (settingsOnly && (!practiceSettings.includes(category) || hasSetting)) continue;
    if (assigned.has(fold(category))) continue;
    if (work.includes(category) && work.some(name => assigned.has(fold(name)))) {
      review.push(`Existing work category conflicts with ${category}`);
      continue;
    }
    if (index) {
      const id = index.names.get(fold(category));
      if (!id) {
        review.push(`Missing or ambiguous category: ${category}`);
        continue;
      }
      ids.push(id);
    }
    additions.push(category);
  }
  return { id: job.id ?? null, title: job.title, url: job.url ?? job.links?.self, held, skilled,
    existing, additions, evidence, benefits, review, category_ids: ids };
}

export function summarize(rows) {
  const proposed = rows.filter(row => row.additions.length).length;
  return { processed: rows.length, proposed, unchanged: rows.length - proposed,
    manualReview: rows.filter(row => row.review.length).length };
}

export function verifyUpdate(before, after, expectedIds, namesById, restoring = false) {
  const allowed = new Set(['categories', 'category_ids', 'updated_at']);
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!allowed.has(key) && !isDeepStrictEqual(before[key], after[key])) {
      throw new Error(`Unexpected field change on ${before.id}: ${key}`);
    }
  }
  const ids = after.category_ids;
  if (!Array.isArray(ids) || ids.length !== expectedIds.length || new Set(ids).size !== ids.length ||
      !expectedIds.every(id => ids.includes(id)) || (!restoring && !before.category_ids.every(id => ids.includes(id))) ||
      !isDeepStrictEqual(after.categories, ids.map(id => namesById.get(id))) || !isActive(after)) {
    throw new Error(`Unverified update for ${before.id}; stop and inspect the board`);
  }
}

export async function applyRow(client, id, index, matchesSnapshot, settingsOnly = false) {
  const fresh = await client.job(id);
  if (fresh.id !== id || !isActive(fresh)) throw new Error(`Job ${id} changed or inactive; rerun dry-run`);
  const current = plan(fresh, index, settingsOnly);
  if (!current.additions.length || !matchesSnapshot(fresh, current)) throw new Error(`Job ${id} changed; rerun dry-run`);
  const updated = await client.update(id, current.category_ids);
  verifyUpdate(fresh, updated, current.category_ids, index.ids);
  verifyUpdate(fresh, await client.job(id), current.category_ids, index.ids);
}

export async function sync(client, { apply = false, jobId } = {}) {
  if (jobId !== undefined && !isId(jobId)) throw new Error('Invalid job ID');
  const index = catalog(await client.categories());
  const requiredCategoryIds = Object.fromEntries(required.map(name => [name, index.names.get(fold(name)) ?? null]));
  const jobs = jobId === undefined ? await client.jobs() : [await client.job(jobId)];
  if (jobId !== undefined && jobs[0]?.id !== jobId) throw new Error('Unexpected job ID');
  const now = Date.now();
  const rows = jobs.filter(job => isActive(job, now)).map(job => plan(job, index));
  // Never allow the direct CLI to bypass the scheduler's pre-write backup.
  if (apply && rows.some(row => row.additions.some(name => ['Skilled', 'Skilled Nursing'].includes(name)))) {
    throw new Error('Specialty additions require the encrypted scheduled workflow');
  }
  const verified = [];
  try {
    for (const row of apply ? rows : []) {
      if (!row.additions.length) continue;
      await applyRow(client, row.id, index, (_, current) => isDeepStrictEqual(current, row));
      verified.push(row.id);
    }
  } finally {
    if (verified.length) void signalSearchRefresh(verified);
  }
  return { mode: apply ? 'apply' : 'management dry-run', requiredCategoryIds, rows,
    totals: { retrieved: jobs.length, excluded: jobs.length - rows.length, ...summarize(rows), applied: verified.length } };
}

export function preview(jobs) {
  const rows = jobs.map(job => plan(job));
  return { mode: 'public dry-run (no internal IDs or category catalog)', rows, totals: summarize(rows) };
}

export function parseArgs(args) {
  let mode, jobId;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--job-id' || arg.startsWith('--job-id=')) {
      const value = arg === '--job-id' ? args[++i] : arg.slice('--job-id='.length);
      if (jobId !== undefined || !/^[1-9]\d*$/.test(value) || !isId(Number(value))) {
        throw new Error('Expected exactly one positive integer for --job-id');
      }
      jobId = Number(value);
    } else if (!mode && ['--public', '--apply', '--dry-run'].includes(arg)) mode = arg;
    else throw new Error('Unknown or conflicting synchronization arguments');
  }
  if (mode === '--public' && jobId !== undefined) throw new Error('Public feed has no internal job IDs');
  return { jobId, apply: mode === '--apply', publicFeed: mode === '--public' };
}

async function main(args) {
  const options = parseArgs(args);
  if (options.publicFeed) {
    const response = await fetch('https://www.ptcompactstates.com/jobs.json', { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Public feed: HTTP ${response.status}`);
    return preview(await response.json());
  }
  return sync(createClient(), options);
}

if (import.meta.main) {
  try { console.log(JSON.stringify(await main(process.argv.slice(2)), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
