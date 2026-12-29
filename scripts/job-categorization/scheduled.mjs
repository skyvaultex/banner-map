import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createClient, isId, PaginationDrift } from './client.mjs';
import { applyRow, catalog, sync } from './sync.mjs';

import { specialtyMetrics } from './skilled-review.mjs';
import { signalSearchRefresh } from './search-refresh.mjs';

const limit = 100;
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const fingerprint = (job, row) => digest([job.updated_at, job.category_ids, row]);

// Store only opaque plan fingerprints and rollback IDs, never titles or descriptions.
export function seal(value, key) {
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('Expected a 32-byte hex encryption key');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function openSnapshot(bytes, key) {
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('Invalid decryption key');
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
}

export async function prepare(client, cursor, full = false) {
  const categories = await client.categories();
  // Concurrent imports can move an offset while a window is being read. Discard
  // the entire partial read and retry once, never combine pages across attempts.
  let scan;
  if (full) scan = { jobs: await client.jobs(), next: cursor };
  else {
    try { scan = await client.window(cursor); }
    catch (error) {
      if (!(error instanceof PaginationDrift)) throw error;
      scan = await client.window(cursor);
    }
  }
  const report = await sync({ categories: async () => categories, jobs: async () => scan.jobs });
  if (Object.values(report.requiredCategoryIds).some(id => !isId(id))) throw new Error('Category catalog incomplete');
  const byId = new Map(scan.jobs.map(job => [job.id, job]));
  const { retrieved, processed, unchanged, excluded, proposed, manualReview } = report.totals;
  const targets = report.rows.filter(row => row.additions.length).slice(0, limit).map(row => {
    const job = byId.get(row.id);
    return { id: job.id, original: job.category_ids, planned: row.category_ids, hash: fingerprint(job, row) };
  });
  const deferred = proposed - targets.length;
  return {
    metrics: { inventory: scan.total ?? retrieved, retrieved, processed, proposed, skipped: unchanged + excluded,
      ambiguous: manualReview, deferred, updated: 0, failed: 0, ...(full ? specialtyMetrics(report) : {}) },
    next: deferred ? cursor : scan.next,
    targets
  };
}

// Only a successful workflow advances the scan. A lost response is never retried
// as a PATCH: the next run re-plans from the board, including prior successes.
export async function execute(client, snapshot, run, metrics) {
  const { targets } = snapshot;
  if (!run || snapshot.run !== run || !targets.length || targets.length > limit ||
      targets.some(t => !isId(t.id)) || new Set(targets.map(t => t.id)).size !== targets.length) {
    throw new Error('Invalid batch');
  }
  const index = catalog(await client.categories());
  const verified = [];
  try {
    for (const target of targets) {
      await applyRow(client, target.id, index, (fresh, row) =>
        fingerprint(fresh, row) === target.hash && digest(target.original) === digest(fresh.category_ids) &&
        digest(target.planned) === digest(row.category_ids));
      verified.push(target.id);
      metrics.updated++;
    }
  } catch (error) {
    metrics.failed++;
    throw error;
  } finally {
    if (verified.length) void signalSearchRefresh(verified);
  }
}

function summary(metrics, status) {
  const text = Object.entries(metrics).map(([name, value]) => `${name}: ${value}`).join(' · ');
  console.log(`${status} — ${text}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${status}\n\n${text}\n`);
}

async function workflow(command) {
  const env = process.env;
  const run = `${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`;
  const write = env.CATEGORIZATION_WRITE === 'true';
  const metrics = { updated: 0, failed: 0 };
  let requests = 0, nextStart = 0;
  try {
    if (env.GITHUB_ACTIONS !== 'true' || !env.GITHUB_RUN_ID || !env.RUNNER_TEMP || !['plan', 'apply'].includes(command)) throw new Error();
    const path = join(env.RUNNER_TEMP, 'rollback.enc');
    const cursorFile = join(env.RUNNER_TEMP, 'ptc-page');
    const client = createClient({ request: async (url, options) => {
      if (options.method !== 'GET' && !(command === 'apply' && write && options.method === 'PATCH')) throw new Error();
      if (Date.now() < nextStart) await wait(nextStart - Date.now());
      nextStart = Date.now() + 400;
      requests++;
      return fetch(url, options);
    } });
    if (command === 'plan') {
      const saved = existsSync(cursorFile) ? Number(readFileSync(cursorFile, 'utf8')) : 3;
      const cursor = isId(saved) && saved >= 3 ? saved : 3;
      const batch = await prepare(client, cursor, !write && env.FULL_SCAN === 'true');
      if (write && !/^[a-f0-9]{64}$/i.test(env.CATEGORY_ROLLBACK_KEY)) throw new Error('Invalid snapshot key');
      Object.assign(metrics, batch.metrics);
      if (write && batch.targets.length) {
        const bytes = seal({ run, at: new Date().toISOString(), targets: batch.targets }, env.CATEGORY_ROLLBACK_KEY);
        writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
        appendFileSync(env.GITHUB_OUTPUT, `snapshot=${createHash('sha256').update(bytes).digest('hex')}\n`);
      }
      // This is only a candidate: cache/save runs after backup and verification succeed.
      if (write) writeFileSync(cursorFile, String(batch.next), { mode: 0o600 });
      summary({ ...metrics, requests, cursor, next: batch.next }, write ? 'Planned' : 'Dry run');
    } else {
      if (!write || !env.ARTIFACT_ID) throw new Error();
      const bytes = readFileSync(path);
      if (createHash('sha256').update(bytes).digest('hex') !== env.SNAPSHOT_DIGEST) throw new Error();
      await execute(client, openSnapshot(bytes, env.CATEGORY_ROLLBACK_KEY), run, metrics);
      summary({ ...metrics, requests }, 'Verified');
    }
  } catch (error) {
    const status = error.message.match(/HTTP (\d{3})/)?.[1];
    summary({ ...metrics, requests }, `Stopped during ${command === 'apply' ? 'verification/update' : 'planning'}${status ? ` (HTTP ${status})` : ''}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await workflow(process.argv[2]);
