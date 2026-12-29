import { assessSpecialty } from './skilled.mjs';
import benefitEvidence from './benefits.cjs';
// Category names are board labels, not employment arrangements such as fulltime.
const types = new Map([
  ['Travel', /\btravel(?:ing|ling|er)?\b/gi],
  ['Per Diem', /\b(?:prn|p\.r\.n|per diem)\b/gi],
  ['Temp to Perm', /\b(?:temp(?:orary)?|contract) to (?:perm(?:anent)?|hire)\b/gi],
  ['Permanent', /\bpermanent\b/gi]
]);
const employmentLabel = /\b(?:employment|job|position) type\s*[:=]/i;
const targetWork = name => name === 'Temp to Perm' || name === 'Permanent';
const settings = new Map([
  ['Skilled Nursing', /\b(?:snf|skilled nursing(?: facility)?)\b/gi],
  ['Acute Care', /\bacute care\b/gi],
  ['Home Health', /\b(?:home health(?: care)?|home based therapy)\b/gi],
  ['Outpatient', /\bout ?patient\b/gi],
  ['Rehab', /\b(?:inpatient rehab(?:ilitation)?|rehab(?:ilitation)? hospital|irf|rehab)\b/gi]
]);
// Secondary evidence for otherwise unclassified jobs. Inpatient rehab stays under Rehab.
const additional = new Map([
  ['Inpatient', /\binpatient\b(?! (?:rehab|rehabilitation|acute))/gi],
  ['Senior Living', /\b(?:senior|assisted) living\b/gi],
  ['School-Based', /\bschool based\b/gi]
]);
export const practiceSettings = [...settings.keys(), ...additional.keys()];
const titleSettings = new Map([...additional, ['Home Health', /\bin home physical therap(?:ist|y)\b/gi]]);
const fallback = new Map([
  ['Home Health', /\b(?:performing home health visits|as a home health physical therap(?:ist|y)|visits to patients['’] homes)\b/gi],
  ['Outpatient', /\b(?:performing outpatient visits|outpatient orthopedic center (?:is seeking|and be part)|clinic offers [^.;]{0,35}outpatient therapy space|outpatient physical therapy provider seeking|treatment of outpatients|treatments for inpatient and outpatient individuals|your work may include: ?outpatient pediatric rehabilitation)\b/gi],
    ['Acute Care', /\bacute \/ inpatient(?= \()/gi],
  ['Rehab', /\b(?:physical therapist(?: assistant)?, (?:inpatient|acute) rehab(?:ilitation)?|primary coverage in acute rehabilitation|inpatient rehab(?:ilitation)? (?:hospital|facility) (?:offering|opening|committed))\b/gi],
  ['Inpatient', /\b(?:setting: inpatient(?! rehab)|treatment of inpatients|treatments for inpatient and outpatient individuals)\b/gi],
  ['Senior Living', /\b(?:position at our senior living community|in our (?:beautiful )?senior living community|senior living opportunity in|at a partnered assisted living facility|setting: (?:senior|assisted) living)\b/gi],
  ['School-Based', /\b(?:school setting(?= (?:part|full) time)|join our team for the school year|setting: school(?: based)?|school based physical therapist(?: assistant)? (?:position|role))\b/gi]
]);
const clean = value => typeof value === 'string' ? value.replace(/&amp;/gi, '&').replace(/[-‐‑–—]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
const across = /work across\b[^.;]*$/i;
const role = /^(?:licensed |float |orthopedic )*(?:physical therap(?:ist|y)|pta?\b|therapist\b|assignment\b|position\b|role\b|job\b)/i;
const context = /(?:setting|schedule|employment type|job type|position|specialty|department|location)\s*[:=]\s*$|\b(?:hiring|seeking|looking for|work(?:ing)? in|assigned to|join|for|at|in)(?: (?:an?|our|the))?(?: modern)?$/i;

// A facility name alone can describe a former job, a referral partner, or an
// employer's network. Require a direct link to this assignment or its duties.
function nursingSite(before, after, source) {
  const left = before.slice(-130).split(/[.!?;•]/).at(-1);
  const right = after.slice(0, 100).split(/[.!?;•]/)[0];
  const qualifiers = right.split(/(?:schedule|location|responsibilities|qualifications):|\b(?:responsibilities|qualifications)\b/i)[0];
  if (/experience\b|background|knowledge|familiarity|preferred|regulations?|network|portfolio|referral/i.test(left) ||
      /\b(?:previous|former|prior|history|training|excluding|without|must have worked|years? (?:of )?work|not|non|never)\b|\bno$/i.test(left) ||
      /^(?:\(snf\)\s*)?(?:experience|preferred|background|regulations?|partners?|network|companies|providers?|agency|services?|care|to clients|and rehabilitative care|required|or\b)/i.test(right) ||
      /\b(?:experience|preferred|background|regulations?)\b/i.test(qualifiers)) return false;
  if (source === 'title') return true;
  if (/^(?:is )?(?:hiring|seeking) (?:an? )?(?:licensed )?(?:physical therap|pta?\b)/i.test(right)) return true;

  // Imported labels can run together, e.g. "FacilityLocation:".
  if (/(?:setting|facility type)\s*[:=]\s*(?:(?:long term care|ltc)\s*\/\s*)?$/i.test(left)) return true;
  if (/location:\s*[^:|]{1,45}$/i.test(left) && /^schedule:/i.test(right)) return true;
  if (/setting:[^:]{0,65},$/i.test(left) && /^facility\s*location:/i.test(right)) return true;

  // Sub-acute is a positive qualifier only for a stated placement or treatment duty.
  if (/\bsub acute\s*\/\s*$/i.test(left)) {
    const opening = /\b(?:position|opening|role|assignment) (?:is )?(?:now )?available in (?:our|a|the) sub acute\s*\/\s*$/i.test(left);
    const duty = /\b(?:provide|deliver|perform) [^.;]{0,55}therapy services in (?:our|a|the) sub acute\s*\/\s*$/i.test(left);
    return (opening && /^rehab(?:ilitation)? department\b/i.test(right)) || (duty && /^setting/i.test(right));
  }
  if (/\b(?:work|working) across\b[^.;]*$/i.test(left)) return true;
  if (/\b(?:work(?:ing)?|assigned|position|role|job|opportunity|services|therapy|rehabilitation team|patients|residents) (?:in|at|to)(?: (?:a|the|our))?$/i.test(left)) return true;
  if (/\b(?:assignments at|join our|in this)$/i.test(left)) return true;
  if (/\b(?:work with|treat)$/i.test(left) && /^residents\b/i.test(right)) return true;
  if (/\bin a long term care(?: \(ltc\))? and$/i.test(left) && /^(?:\(snf\) )?setting\b/i.test(right)) return true;
  if (/\b(?:therapist|assistant|pta?)(?: \(pta?\))?(?: in house)?\s*[:|(/]*$/i.test(left)) return true;
  if (/\bcontract at [^.;]{1,90}\($/i.test(left) && /^\)/.test(right)) return true;
  if (/\b(?:schedule|shifts|weekends?|scheduling)\s*\|$/i.test(left) && /^(?:\(snf\)\s*)?(?:\([A-Z]+\)\s*)?is (?:seeking|looking|hiring)/i.test(right)) return true;
  if (/\bour$/i.test(left) && /^rehab(?:ilitation)? team is (?:looking|hiring|seeking)/i.test(right)) return true;
  if (/\bjoin our in house rehab(?:ilitation)? team[!.]\s*our$/i.test(before) && /^and (?:short term )?rehab(?:ilitation)? facility\b/i.test(right)) return true;
  return /^\/ long term care setting\b/i.test(right);
}

function evidenceFor(name, pattern, text, source) {
  for (const match of text.matchAll(pattern)) {
    const before = text.slice(0, match.index).trimEnd();
    const after = text.slice(match.index + match[0].length).trimStart();
    if (source === 'employment label' && !/\b(?:employment|job|position) type\s*[:=]$/i.test(before)) continue;
    const left = before.slice(-65).split(/[.!?;]/).at(-1);
    const right = after.slice(0, 65);
    // Don't let filtering one site in a network list promote another to sole setting.
    if (settings.has(name) && /\b(?:our reach spans|our network includes|multiple settings nationwide:)/i.test(before.slice(-180).split(/[.!?;]/).at(-1))) continue;
    if (name === 'Skilled Nursing') {
      if (!nursingSite(before, after, source)) continue;
      return { category: name, source, match: match[0],
        context: `${before.slice(-85)} ${match[0]} ${after.slice(0, 45)}`.trim() };
    }
    if (/\b(?:not|no|non|without|excluding|post|sub|former|previous|prior|experience|benefits?|reimbursement|willingness to|ability to)\b/i.test(left) ||
        /^(?:experience|preferred|required|benefits?|reimbursement|stipend|expenses|insurance|allowance|bonus|options?|as needed|alternative|available|opportunities|nursing agency|agency|network)\b/i.test(right)) continue;
    if (name === 'Acute Care' && /\blong term$/i.test(before)) continue;
    if (name === 'Travel' && source !== 'employment label' && !role.test(after) && !/^(?:position|contract|therapy|assignment|job|outpatient|home health|acute care|snf)\b/i.test(after) &&
        !(source === 'title' && !after && /\b(?:therapist|assistant|pta?)$/i.test(before)) && !/(?:job type|employment type):$/i.test(before)) continue;
    if (name === 'Permanent' && (/(?:\b(?:temp(?:orary)?|contract) (?:to|and|or)|potential for|convert to|conversion to)$/i.test(before) ||
        /^(?:residen(?:ce|cy|t)|address|home|license|licensure|relocation|placement agency)\b/i.test(after))) continue;
    if (targetWork(name) && (/^(?:or\b|(?:and|[\/&,])\s*(?:temp(?:orary)?|contract|permanent|travel|per diem|prn)\b)/i.test(after) ||
        /\b(?:temp(?:orary)?|contract|permanent|perm)\s*[\/&,]$/i.test(before))) continue;
    if (name === 'Per Diem' && /(?:network\s*\(|\bat|company\/brand:|clinic address:|also|optional|occasionally)$/i.test(before)) continue;
    if (name === 'Travel' && (/\b(?:local|some|occasional|must|may|willing to)$/i.test(before) || /^(?:\/|to |between |within |up to |\d|is |and |& |nursing)/i.test(after))) continue;
    if (name === 'Rehab' && /^rehabilitation hospital$/i.test(match[0]) && !context.test(before)) continue;
    if (name === 'Rehab' && /^rehab$/i.test(match[0]) && (source !== 'title' || !role.test(after) && !/(?:therapist|pta?)$/i.test(before))) continue;
    if (source === 'description' || source === 'employment label') {
      const explicit = source === 'employment label' || context.test(before) || /(?:therapist(?: assistant)?|pta?|pt[a]?\))\s*[:|(/]*$/i.test(before);
      if (types.has(name)) {
        if (/\b(?:or|options?|alternatively|available|also)\b/i.test(left)) continue;
        if (name === 'Per Diem' && /\b(?:full time|part time)\b/i.test(left) && !/seeking a$/i.test(left)) continue;
        if (/\b(?:options?|alternatively|also available|or full time|or part time)\b/i.test(right)) continue;
        if (!explicit && !(!before && role.test(after))) continue;
      } else {
        const clinical = /^(?:clinic|physical therapy clinic|facility|ortho|pelvic|setting|hospital|unit|center|department|practice)/i.test(after);
        if (!explicit && !(clinical && match.index < 500) && !(role.test(after) && !before) && !across.test(left)) continue;
        if (/\b(?:experience|background|preferred|years?|history)\b/i.test(right.split(/[.;]/)[0])) continue;
      }
    }
    return { category: name, source, match: match[0], context: `${before.slice(-65)} ${match[0]} ${after.slice(0, 35)}`.trim() };
  }
}

export function classify(job) {
  let specialtyTitle = typeof job.title === 'string' ? job.title : '';
  let title = clean(specialtyTitle);
  let description = clean(job.plain_description ?? job.description?.plain);
  const company = clean(job.company_name ?? job.company?.name);
  if (company.length > 2) {
    const brand = new RegExp(RegExp.escape(company), 'gi');
    description = description.replaceAll(brand, ' ');
    title = title.replaceAll(brand, ' ').trim();
    specialtyTitle = specialtyTitle.replaceAll(brand, ' ').trim();
  }
  description = description.replace(/company\/brand:.*?(?=location:|compensation:|schedule:|$)/gi, ' ')
    .replace(/physical rehabilitation network\s*\(prn\)|\(prn\) and its family of brands/gi, ' ');
  const evidence = [], review = [];
  const existing = (job.categories ?? []).map(c => typeof c === 'string' ? c : c.name);
  const facility = clean(job.facilityType);
  for (const [group, rules] of [['work', types], ['setting', settings]]) {
    const find = (text, source) => [...rules].map(([name, pattern]) => evidenceFor(name, pattern, text, source)).filter(Boolean);
    const hits = find(title, 'title');
    if (group === 'work' && employmentLabel.test(description)) {
      // Imported field labels can be flattened against the next HTML label.
      const labeledText = description.replace(/(perm(?:anent)?|hire)(?=(?:Schedule|Shift|Location|Setting|Contract Length):)/gi, '$1 ');
      const labels = find(labeledText, 'employment label');
      if (labels.length && (labels.some(h => targetWork(h.category)) || hits.some(h => targetWork(h.category)) ||
          (!hits.length && find(description, 'description').some(h => targetWork(h.category))))) {
        if (labels.length !== 1 || hits.some(h => h.category !== labels[0].category)) {
          review.push('work: conflicting title or employment labels');
          continue;
        }
        hits.splice(0, hits.length, ...labels);
      }
    }
    if (group === 'setting' && /^(?:skilled nursing facility|snf)$/i.test(facility) &&
        !hits.some(hit => hit.category === 'Skilled Nursing')) {
      hits.push({ category: 'Skilled Nursing', source: 'facilityType', match: facility, context: facility });
    }
    // HTML imports sometimes join a field value directly to the next label.
    if (group === 'setting') description = description
      .replace(/(snf|outpatient|home health|acute care|inpatient)(?=Contract Length:)/gi, '$1 ')
      .replace(/([a-z])Setting:/g, '$1 Setting:')
      .replace(/school setting(?=(?:part|full) time)/gi, 'School Setting ');
    if (group === 'work' && hits.length && /\b(?:or|optional|alternative|options?)\b/i.test(title)) {
      review.push('work: alternative arrangements in title');
      continue;
    }
    if (!hits.length) {
      hits.push(...find(description, 'description'));
      if (group === 'work' && hits.some(h => h.category === 'Per Diem') &&
          (job.arrangement === 'fulltime' || /\bfull time\b/i.test(title))) {
        review.push('work: PRN description conflicts with full-time listing');
        continue;
      }
    }
    if (group === 'work' && hits.some(h => h.category === 'Permanent') &&
        (['temporary', 'contract'].includes(job.arrangement) || /\b(?:employment|job|position) type\s*[:=]\s*(?:temp(?:orary)?|contract)\b/i.test(description))) {
      review.push('work: temporary or contract employment conflicts with Permanent');
      continue;
    }
    if (!hits.length && group === 'setting' && !existing.some(name => practiceSettings.includes(name))) {
      for (const [name, pattern] of titleSettings) {
        const hit = evidenceFor(name, pattern, title, 'title');
        if (hit) hits.push(hit);
      }
      if (!hits.length) {
        for (const [name, pattern] of fallback) {
          const match = description.matchAll(pattern).next().value;
          if (!match) continue;
          const left = description.slice(0, match.index).slice(-65).split(/[.!?;]/).at(-1);
          // Compensation and HR labels are not clinical experience requirements.
          const context = left.replace(/(?:based on experience|prior to start of assignment|union position: no)/gi, '');
          const right = description.slice(match.index + match[0].length, match.index + match[0].length + 55);
          if (/\b(?:no|not|without|previous|prior|experience|excluding|former|preferred)\b/i.test(context) ||
              /^\s*(?:experience|preferred|required|or |optional|background)/i.test(right)) continue;
          hits.push({ category: name, source: 'description', match: match[0], context: left + match[0] + right });
        }
        if (hits.length === 2 && hits.every(h => ['Inpatient', 'Outpatient'].includes(h.category)) &&
            /treatments for inpatient and outpatient individuals|treatment of inpatients.+treatment of outpatients/i.test(description)) {
          evidence.push(...hits);
          continue;
        }
      }
    }
    if (!hits.length) {
      if (!existing.some(name => group === 'setting' ? practiceSettings.includes(name) : rules.has(name))) review.push(`${group}: insufficient evidence`);
    } else if (hits.length > 1 && (group === 'work' || hits.some(h => h.source === 'facilityType') || hits.some(h => h.source === 'description' && !/work across/i.test(h.context)))) {
      review.push(`${group}: conflicting ${hits.map(h => h.category).join(' / ')}`);
    } else evidence.push(...hits);
  }
  // Benefits expire with the offer; never persist them as additive category IDs.
  // Evaluate specialty independently of the mutually exclusive work types.
  const nursing = evidence.find(hit => hit.category === 'Skilled Nursing');
  const conflict = review.some(reason => reason.startsWith('setting: conflicting')) ||
    (nursing && !existing.includes('Skilled Nursing') && existing.some(name => practiceSettings.includes(name)));
  const skilled = assessSpecialty({ job, title: specialtyTitle, description, existing, nursing, conflict });
  return { evidence, review, benefits: benefitEvidence(job), skilled };
}
