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
  ['Skilled Nursing', /\bsnf \/ long term care setting\b/gi],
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

function evidenceFor(name, pattern, text, source) {
  for (const match of text.matchAll(pattern)) {
    const before = text.slice(0, match.index).trimEnd();
    const after = text.slice(match.index + match[0].length).trimStart();
    if (source === 'employment label' && !/\b(?:employment|job|position) type\s*[:=]$/i.test(before)) continue;
    const left = before.slice(-65).split(/[.!?;]/).at(-1);
    const right = after.slice(0, 65);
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
  let title = clean(job.title);
  let description = clean(job.plain_description ?? job.description?.plain);
  const company = clean(job.company_name ?? job.company?.name);
  if (company.length > 2) {
    const brand = new RegExp(RegExp.escape(company), 'gi');
    description = description.replaceAll(brand, ' ');
    title = title.replaceAll(brand, ' ').trim();
  }
  description = description.replace(/company\/brand:.*?(?=location:|compensation:|schedule:|$)/gi, ' ')
    .replace(/physical rehabilitation network\s*\(prn\)|\(prn\) and its family of brands/gi, ' ');
  const evidence = [], review = [];
  const existing = (job.categories ?? []).map(c => typeof c === 'string' ? c : c.name);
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
    } else if (hits.length > 1 && (group === 'work' || hits.some(h => h.source === 'description' && !/work across/i.test(h.context)))) {
      review.push(`${group}: conflicting ${hits.map(h => h.category).join(' / ')}`);
    } else evidence.push(...hits);
  }
  // Benefits expire with the offer; never persist them as additive category IDs.
  return { evidence, review, benefits: benefitEvidence(job) };
}
