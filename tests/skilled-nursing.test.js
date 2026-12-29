import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, practiceSettings } from '../scripts/job-categorization/classifier.mjs';
import { plan, catalog } from '../scripts/job-categorization/sync.mjs';

const name = 'Skilled Nursing';
const settings = plain_description => classify({ title: 'Physical Therapist', plain_description })
  .evidence.map(hit => hit.category).filter(category => practiceSettings.includes(category));

for (const text of [
  'A PT position is now available in our sub-acute/skilled nursing rehab department located in NY.',
  'PTA position is available in our sub‑acute / skilled nursing rehabilitation department.',
  'Provide comprehensive and compassionate therapy services in a sub-acute/skilled nursing facility settingWork collaboratively.',
  'Previous SNF experience preferred. You will work in a skilled nursing facility.',
  'No weekends Pay: $28 per hour Setting: Skilled Nursing Facility (SNF)',
  'PTASetting: Long-Term Care / Skilled Nursing Community - Hartford City',
  'DescriptionLocation: Bonne Vie Skilled Nursing Facility Schedule: Full-Time',
  'Setting: Nursing Home, Rehabilitation Center, Skilled Nursing FacilityLocation: Lexington, KYPay: hourly (based on experience/location)',
  'Join our clinical rehabilitation team in a Long-Term Care (LTC) and Skilled Nursing Facility (SNF) setting.',
  'Needed for a 13-week travel contract at a care center in Forest City, IA (skilled nursing).',
  'Physical Therapist – In-House – Skilled Nursing PRN',
  'Our skilled nursing rehabilitation team is looking for a PT.',
  'You will work with skilled nursing residents.',
  'In this skilled nursing role, you will carry out the plan of care.',
  'Flexible Schedule | Skilled Nursing Facility (SNF) is seeking a PT.',
  'SNF / Long-Term Care Setting',
  'Setting: SNFContract Length: 12 weeks'
]) test(`SNF placement: ${text}`, () => assert.deepEqual(settings(text), [name]));

for (const text of [
  'Prior experience in a sub-acute/skilled nursing facility setting is preferred.',
  'PreferredExperience in a Skilled Nursing Facility (SNF), Post-Acute Care, or Long-Term Care.',
  'Must have experience working in a skilled nursing facility.',
  'Must have worked in a skilled nursing facility.',
  'SNF experience preferred. New graduates welcome.',
  'Knowledge of rules relating to documentation in skilled nursing facilities.',
  'We are a trusted leader in skilled nursing, short-term rehab, and long-term care.',
  'Our network includes skilled nursing facilities, outpatient clinics and assisted living.',
  'Our reach spans skilled nursing centers, assisted living facilities, outpatient clinics.',
  'Multiple settings nationwide: CCRC, SNF, Assisted Living, Outpatient Clinics, Home Health.',
  'We provide skilled nursing and rehabilitative care to clients at home.',
  'Our services include skilled nursing, physical therapy and social work.',
  'We offer 24/7 skilled nursing care and therapy services.',
  'Our company operates a network of 200 skilled nursing facilities.',
  'We work with skilled nursing facility partners.',
  'Not assigned to a skilled nursing facility.',
  'Skilled physical therapist providing skilled therapy services.'
]) test(`not SNF placement: ${text}`, () => assert.deepEqual(settings(text), []));

test('SNF evidence does not replace existing settings or add Skilled', () => {
  const index = catalog(['PT', 'Per Diem', 'Outpatient', name, 'Skilled'].map((name, i) => ({ id: i + 1, name })));
  const job = { id: 1, title: 'PT', categories: ['PT', 'Per Diem'], category_ids: [1, 2],
    plain_description: 'PT position is available in our sub-acute/skilled nursing rehab department.' };
  assert.deepEqual(plan(job, index, true).category_ids, [1, 2, 4]);
  for (const [category, id] of [['Outpatient', 3], [name, 4]]) {
    const assigned = { ...job, categories: [...job.categories, category], category_ids: [1, 2, id] };
    assert.deepEqual(plan(assigned, index, true).category_ids, assigned.category_ids);
  }
  assert.deepEqual(settings('Setting: SNF. Setting: Outpatient.'), []);
});
