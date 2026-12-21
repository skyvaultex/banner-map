import { setTimeout as wait } from 'node:timers/promises';
import { createClient } from './client.mjs';
import { sync } from './sync.mjs';

const targets = ['Temp to Perm', 'Permanent'];
const arrangements = new Set(['fulltime', 'parttime', 'contract', 'temporary', 'volunteer', 'internship', 'apprentice', 'casual']);

// The imported boolean also covers other importers. Use JobBoardly's source filter.
export async function aggregatorFrequency({ key = process.env.JOBBOARDLY_API_KEY, request = fetch, sleep = wait } = {}) {
  let next = 0;
  const client = createClient({ key, sleep, request: async (url, options) => {
    const endpoint = new URL(url);
    if (options.method !== 'GET' || !['/v1/jobs', '/v1/categories'].includes(endpoint.pathname)) throw Error('Unexpected request');
    if (endpoint.pathname === '/v1/jobs') endpoint.searchParams.set('source', 'aggregator');
    if (next > Date.now()) await sleep(next - Date.now());
    next = Date.now() + 400;
    return request(endpoint.href, options);
  } });
  const jobs = await client.jobs();
  const report = await sync({ categories: client.categories, jobs: async () => jobs });
  const { rows } = report;
  const active = new Set(rows.map(row => row.id));
  const employmentTypes = {};
  for (const job of jobs) {
    if (!active.has(job.id)) continue;
    const type = job.arrangement == null ? 'missing' : arrangements.has(job.arrangement) ? job.arrangement : 'other';
    employmentTypes[type] = (employmentTypes[type] ?? 0) + 1;
  }
  const percent = count => rows.length ? +(100 * count / rows.length).toFixed(2) : null;
  const categories = {};
  for (const name of targets) {
    const assigned = rows.filter(row => row.existing.includes(name)).length;
    const proposed = rows.filter(row => row.additions.includes(name)).length;
    const matches = rows.flatMap(row => row.evidence.filter(e => e.category === name));
    const evidence = {};
    for (const hit of matches) evidence[hit.source] = (evidence[hit.source] ?? 0) + 1;
    categories[name] = { assigned, assignedPercent: percent(assigned), matches: matches.length,
      matchPercent: percent(matches.length), proposed, evidence };
  }
  return { source: 'aggregator', published: jobs.length, active: rows.length, employmentTypes, categories };
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 2) throw Error();
    console.log(JSON.stringify(await aggregatorFrequency(), null, 2));
  } catch {
    console.error('Read-only aggregator audit failed. Check JOBBOARDLY_API_KEY and retry with stable pagination.');
    process.exitCode = 1;
  }
}
