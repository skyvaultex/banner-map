import { createClient } from './client.mjs';
import { createHash } from 'node:crypto';
import { listingSuffix } from './skilled.mjs';
import { plan, sync } from './sync.mjs';
import { practiceSettings } from './classifier.mjs';

const nursing = 'Skilled Nursing';
const categories = ['Skilled', ...practiceSettings, 'Other'];
function totals() {
  return Object.fromEntries([...categories, 'both', 'Skilled only', 'Skilled Nursing only'].map(name => [name, 0]));
}

function tally(counts, tags) {
  for (const name of categories) {
    if (name === 'Other' ? !practiceSettings.some(setting => tags.has(setting)) : tags.has(name)) counts[name]++;
  }
  if (tags.has('Skilled') && tags.has(nursing)) counts.both++;
  else if (tags.has('Skilled')) counts['Skilled only']++;
  else if (tags.has(nursing)) counts['Skilled Nursing only']++;
}

// Simulate only these two additions, never the entire scheduled work/setting plan.
export function skilledReport(jobs) {
  return summarizeSpecialties(jobs.map(job => plan(job)));
}

export function summarizeSpecialties(plans) {
  const before = totals(), after = totals();
  const counts = { assigned: 0, candidate: 0, review: 0, none: 0 };
  const rows = [];
  for (const { id, url, title, existing, additions: all, skilled, held, evidence } of plans) {
    const tags = new Set(existing);
    const additions = ['Skilled', nursing].filter(name => all.includes(name));
    const assessment = held ? { ...skilled, status: 'review', reason: 'Manual listing hold' } : skilled;
    tally(before, tags);
    counts[assessment.status]++;
    tally(after, new Set([...tags, ...additions]));
    if (additions.length || assessment.status === 'review') {
      rows.push({ id, url, title, existing, additions, ...assessment,
        nursingEvidence: evidence.find(hit => hit.category === nursing) });
    }
  }
  return { active: plans.length, counts, before, after, rows };
}

// Compare the December 29 reviewed URL suffix sets, not just their sizes.
// This is diagnostic only: future imports must not be restricted to this list.
export function specialtyMetrics({ rows, requiredCategoryIds }) {
  const { before, after, counts } = summarizeSpecialties(rows);
  const skilled = rows.filter(row => row.additions.includes('Skilled'));
  const sites = rows.filter(row => row.additions.includes(nursing));
  const held = rows.filter(row => row.held);
  const digest = group => createHash('sha256').update(JSON.stringify(
    group.map(row => listingSuffix(row.url)).sort())).digest('hex');
  return {
    skilledId: requiredCategoryIds.Skilled, nursingId: requiredCategoryIds[nursing],
    skilledAdded: skilled.length, nursingAdded: sites.length,
    bothAdded: skilled.filter(row => row.additions.includes(nursing)).length,
    skilledBefore: before.Skilled, skilledAfter: after.Skilled,
    nursingBefore: before[nursing], nursingAfter: after[nursing], bothAfter: after.both,
    otherBefore: before.Other, otherAfter: after.Other, held: held.length, review: counts.review,
    otherChanges: rows.filter(row => row.additions.some(name => !['Skilled', nursing].includes(name))).length,
    matchesReviewedSets: digest(skilled) === '07c4c57bc9241f142586a70fb23049c9a38ace8087c4a2ff84f1fe56a86ba9d2' &&
      digest(sites) === 'd9fb9d8846e1f91cdc12079acc7b6e31271e0cbe9fc381a9eae02907a33e1492' &&
      digest(held) === '6ea0aec420b553b0eaaee8c8d8db6dda9202f05d8636b3f09fd04e8c42d5d9a3'
  };
}

if (import.meta.main) {
  if (process.argv.length !== 2) throw Error('Read-only review accepts no arguments');
  const client = createClient({ async request(url, options) {
    if (options.method !== 'GET' || !['/v1/jobs', '/v1/categories'].includes(new URL(url).pathname)) throw Error('Unexpected request');
    await new Promise(resolve => setTimeout(resolve, 400));
    return fetch(url, options);
  } });
  const report = await sync(client);
  const metrics = specialtyMetrics(report);
  if (!metrics.skilledId || !metrics.nursingId) throw Error('Missing or ambiguous specialty category');
  console.log(JSON.stringify({ metrics, ...summarizeSpecialties(report.rows) }, null, 2));
}
