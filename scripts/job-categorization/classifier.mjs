// Category names are board labels, not employment arrangements such as fulltime.
const types = new Map([
  ['Travel', /\btravel(?:ing|ling|er)?\b/gi],
  ['Per Diem', /\b(?:prn|p\.r\.n|per diem)\b/gi],
  ['Temp to Perm', /\b(?:temp(?:orary)? to perm(?:anent)?|contract to hire|temp to hire)\b/gi],
  ['Permanent', /\bpermanent\b/gi]
]);
const settings = new Map([
  ['Skilled Nursing', /\b(?:snf|skilled nursing(?: facility)?)\b/gi],
  ['Acute Care', /\bacute care\b/gi],
  ['Home Health', /\b(?:home health(?: care)?|home based therapy)\b/gi],
  ['Outpatient', /\bout ?patient\b/gi],
  ['Rehab', /\b(?:inpatient rehab(?:ilitation)?|rehab(?:ilitation)? hospital|irf|rehab)\b/gi]
]);
const clean = value => typeof value === 'string' ? value.replace(/&amp;/gi, '&').replace(/[-‐‑–—]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
const across = /work across\b[^.;]*$/i;
const role = /^(?:licensed |float |orthopedic )*(?:physical therap(?:ist|y)|pta?\b|therapist\b|assignment\b|position\b|role\b|job\b)/i;
const context = /(?:setting|schedule|employment type|job type|position|specialty|department|location)\s*[:=]\s*$|\b(?:hiring|seeking|looking for|work(?:ing)? in|assigned to|join|for|at|in)(?: (?:an?|our|the))?(?: modern)?$/i;

function evidenceFor(name, pattern, text, source) {
  for (const match of text.matchAll(pattern)) {
    const before = text.slice(0, match.index).trimEnd();
    const after = text.slice(match.index + match[0].length).trimStart();
    const left = before.slice(-65).split(/[.!?;]/).at(-1);
    const right = after.slice(0, 65);
    if (/\b(?:not|no|non|without|excluding|post|sub|former|previous|prior|experience|benefits?|reimbursement|willingness to|ability to)\b/i.test(left) ||
        /^(?:experience|preferred|required|benefits?|reimbursement|stipend|expenses|insurance|allowance|bonus|options?|as needed|alternative|available|opportunities|nursing agency|agency|network)\b/i.test(right)) continue;
    if (name === 'Travel' && !role.test(after) && !/^(?:position|contract|therapy|assignment|job|outpatient|home health|acute care|snf)\b/i.test(after) &&
        !(source === 'title' && !after && /\b(?:therapist|assistant|pta?)$/i.test(before)) && !/(?:job type|employment type):$/i.test(before)) continue;
    if (name === 'Permanent' && /(?:temp(?:orary)? to|temporary and|potential for)$/i.test(before)) continue;
    if (name === 'Per Diem' && /(?:network\s*\(|\bat|company\/brand:|clinic address:|also|optional|occasionally)$/i.test(before)) continue;
    if (name === 'Travel' && (/\b(?:local|some|occasional|must|may|willing to)$/i.test(before) || /^(?:\/|to |between |within |up to |\d|is |and |& |nursing)/i.test(after))) continue;
    if (name === 'Rehab' && /^rehabilitation hospital$/i.test(match[0]) && !context.test(before)) continue;
    if (name === 'Rehab' && /^rehab$/i.test(match[0]) && (source !== 'title' || !role.test(after) && !/(?:therapist|pta?)$/i.test(before))) continue;
    if (source === 'description') {
      const explicit = context.test(before) || /(?:therapist(?: assistant)?|pta?|pt[a]?\))\s*[:|(/]*$/i.test(before);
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
  for (const [group, rules] of [['work', types], ['setting', settings]]) {
    const find = (text, source) => [...rules].map(([name, pattern]) => evidenceFor(name, pattern, text, source)).filter(Boolean);
    const hits = find(title, 'title');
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
    const existing = (job.categories ?? []).map(c => typeof c === 'string' ? c : c.name);
    if (!hits.length) {
      if (!existing.some(name => rules.has(name))) review.push(`${group}: insufficient evidence`);
    } else if (hits.length > 1 && (group === 'work' || hits.some(h => h.source === 'description' && !/work across/i.test(h.context)))) {
      review.push(`${group}: conflicting ${hits.map(h => h.category).join(' / ')}`);
    } else evidence.push(...hits);
  }
  return { evidence, review };
}
