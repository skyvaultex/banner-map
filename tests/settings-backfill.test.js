import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, practiceSettings } from '../scripts/job-categorization/classifier.mjs';
import { audit, migrate, verifyMigration } from '../scripts/job-categorization/settings-backfill.mjs';
import { prepare } from '../scripts/job-categorization/scheduled.mjs';
import { optionsFor } from '../job-search.js';

const categories = [...practiceSettings.map((name, i) => ({ id: 19899 + i, name })),
  ...['PT', 'Travel', 'Per Diem', 'Permanent', 'Temp to Perm', 'Skilled'].map((name, i) => ({ name, id: 10 + i }))];
const job = { id: 1, state: 'published', published_at: '2025-01-01', expires_at: null, updated_at: 'initial',
  title: 'School-Based Physical Therapist - PRN', category_ids: [10], categories: ['PT'], imported: true };

test('read-only migration verification checks exact additions, preserved metadata and missing targets', async () => {
  const snapshot = audit([job], categories);
  const saved = { ...job, updated_at: 'later', categories: ['PT', 'School-Based'], category_ids: [10, 19906] };
  const read = jobs => verifyMigration({ categories: async () => categories, jobs: async () => jobs }, snapshot);
  const result = await read([saved]);
  assert.equal(result.verified, 1);
  assert.equal(result.added, 1);
  assert.equal(result.inventory.proposed, 0);
  await assert.rejects(read([job]), /Unverified/);
  await assert.rejects(read([{ ...saved, sticky: true }]), /Unexpected field/);
  await assert.rejects(read([]), /Missing/);
});

test('settings match the search taxonomy; Other and Unspecified are not write targets', () => {
  assert.deepEqual(optionsFor([]).setting, [...practiceSettings, 'Other']);
  assert.ok(!practiceSettings.includes('Other') && !practiceSettings.includes('Unspecified'));
});
for (const [title, description, expected] of [
  ['PT', 'DaysSetting: SNFContract Length: 6 weeks', ['Skilled Nursing']],
  ['PT', 'Setting: InpatientContract Length: 6 weeks', ['Inpatient']],
  ['PT', 'Setting: Home HealthContract Length: 6 weeks', ['Home Health']],
  ['PT', 'School SettingPart Time', ['School-Based']],
  ['School-Based Physical Therapist', '', ['School-Based']],
  ['PT - Assisted Living Setting', '', ['Senior Living']],
  ['In-Home Physical Therapist', '', ['Home Health']],
  ['PT - Inpatient Rehabilitation', '', ['Rehab']],
  ['PT', 'Physical Therapist, Acute Rehabilitation in Hilo', ['Rehab']],
  ['PT', 'Treatment of inpatients and treatment of outpatients', ['Outpatient', 'Inpatient']],
  ['PT', 'Setting: Please contact for setting details', []],
  ['PT', 'Accredited school of physical therapy. Pediatric experience preferred.', []],
  ['PT', 'Prior treatment of inpatients preferred. Assisted living experience required.', []],
  ['PT', 'Our network partners with senior living communities and behavioral health hospitals.', []],
  ['PT - Long-Term Acute Care', '', []],
  ['PT', 'Setting: Inpatient or school based', []]
]) test(`setting evidence: ${title} ${description}`, () => {
  assert.deepEqual(classify({ title, plain_description: description }).evidence.map(e => e.category), expected);
});

test('scheduler adds optional settings for future imports without requiring them for old catalogs', async () => {
  const board = { categories: async () => categories, jobs: async () => [job] };
  const result = await prepare(board, 3, true);
  assert.deepEqual(result.targets[0].planned, [10, 12, 19906]);
  board.categories = async () => categories.filter(c => c.name !== 'School-Based');
  assert.deepEqual((await prepare(board, 3, true)).targets[0].planned, [10, 12]);
  assert.throws(() => audit([job], categories.slice(0, 5)), /catalog/);
});

test('backfill is setting-only, skips existing classifications and never replays changes or rolls back unrelated edits', async () => {
  const assigned = { ...job, id: 2, categories: ['PT', 'Rehab'], category_ids: [10, 19903] };
  const snapshot = audit([job, assigned, { ...job, state: 'draft', id: 3 }], categories);
  assert.equal(snapshot.totals.active, 2);
  assert.equal(snapshot.missing.length, 1);
  assert.deepEqual(snapshot.missing[0].planned, [10, 19906]);
  let live = { ...job, updated_at: 'edited' };
  const log = [], writes = [];
  const client = { categories: async () => categories, job: async () => live,
    update: async (id, ids) => {
      writes.push(ids);
      live = { ...live, category_ids: ids, categories: ids.map(n => categories.find(c => c.id === n).name), updated_at: 'saved' };
      return live;
    } };
  const run = (rollback = false) => migrate(client, snapshot, log, entry => log.push(entry), rollback);
  await assert.rejects(run(), /Stale/);
  live = job;
  assert.equal(await run(), 1);
  assert.equal(await run(), 0);
  const applied = live;
  live = { ...live, title: 'changed' };
  await assert.rejects(run(true), /Changed/);
  live = applied;
  assert.equal(await run(true), 1);
  assert.equal(await run(true), 0);
  assert.deepEqual(writes, [[10, 19906], [10]]);
});
