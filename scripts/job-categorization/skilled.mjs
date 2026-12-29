// This specialty describes the assignment, not the clinician's seniority. A
// provider's discipline/specialty label does not establish the facility type.
const discipline = /\b(?:physical therap(?:y|ist)(?: assistant)?|pta?)\b/i;
const designation = /\b(?:physical therap(?:y|ist)(?: assistant)?|pta?)(?:\s*\(pta?\))?\s*[-–—|,:/]\s*(skilled(?: rehab(?:ilitation)?)?|(?:post[- ]?acute|sub[- ]?acute) rehab(?:ilitation)?)(?=\s*(?:$|[|,;–—]|- |\())/i;
const specialty = /^(?:skilled(?: rehab(?:ilitation)?| nursing)?|snf|(?:post|sub)[- ]?acute rehab(?:ilitation)?)$/i;
const rehab = /\b(?:skilled rehab(?:ilitation)?|(?:post|sub) ?acute (?:rehab(?:ilitation)?|care))\b/gi;
const incidental = /experience\b|\b(?:preferred|former|previous|prior|history|regulations?|network|knowledge|referrals?|providers?|without|not|no|excluding|clients? of)\b/i;

function specialtyEvidence(title, description) {
  const named = title.match(designation);
  if (named && !incidental.test(title.slice(0, named.index))) return { source: 'title', match: named[0], rule: 'specialty title' };
  const qualification = description.match(/\b(?:physical therapist(?: assistant)?|pta?),\s*skilled(?=\s+(?:experience|licenses?|references|certifications?)\s*:)/i);
  if (qualification && !incidental.test(description.slice(0, qualification.index).slice(-60).split(/[.!?;•]/).at(-1))) return { source: 'description', match: qualification[0], rule: 'discipline and specialty label' };
  for (const [source, text] of [['title', title], ['description', description]]) {
    for (const m of text.matchAll(/\b(?:specialty|speciality|setting|assignment|unit)\s*[:=]\s*(skilled(?: rehab(?:ilitation)?| nursing)?|(?:post|sub) ?acute(?: rehab(?:ilitation)?| care)?)(?=\s*(?:$|[.!;,|•]|(?:schedule|shift|location|contract length):))/gi)) {
      if (!incidental.test(text.slice(0, m.index).slice(-65).split(/[.!?;•]/).at(-1)))
        return { source, match: m[0], rule: 'specialty or setting label' };
    }
    const normalized = text.replace(/[-‐‑–—]+/g, ' ');
    for (const m of normalized.matchAll(rehab)) {
      const left = normalized.slice(0, m.index).slice(-110).split(/[.!?;•]/).at(-1);
      const right = normalized.slice(m.index + m[0].length, m.index + m[0].length + 55).split(/[.!?;•]/)[0];
      if (incidental.test(left + ' ' + right)) continue;
      const placement = /\b(?:work(?:ing)?|assigned|placement|position|assignment|role|therapy|patients) (?:at|in|on|to) (?:an? |the |our )?$/i.test(left);
      const unit = /^ (?:floor|unit|department|facility|center|setting|assignment|team|program)\b/i.test(right);
      if ((unit && (placement || source === 'title' || /\bjoin our\b/i.test(left))) ||
          (placement && !right.trim() && /rehab/i.test(m[0]))) {
        return { source, match: left + m[0] + right, rule: 'rehabilitation assignment' };
      }
    }
  }
}

export function assessSpecialty({ job, title, description, existing, nursing, conflict }) {
  if (existing.some(name => /^skilled$/i.test(name.trim()))) return { status: 'assigned', evidence: [] };
  const provider = job.disciplineSpecialty;
  const role = provider?.disciplineName || title;
  const therapy = discipline.test(role) || (!provider?.disciplineName && existing.some(name => discipline.test(name)));
  const label = provider?.specialtyName?.trim();
  const facility = job.facilityType?.trim();
  const tagged = existing.some(name => /^skilled nursing$/i.test(name.trim()));
  const explicit = label && specialty.test(label) ? { source: 'specialtyName', match: label, rule: 'provider specialty' }
    : specialtyEvidence(title, description);
  const evidence = [];
  if (explicit) evidence.push(explicit);
  if (nursing) evidence.push({ source: nursing.source, match: nursing.context, rule: 'nursing placement' });
  if (!therapy) return { status: 'none', evidence: [] };
  if (evidence.length) {
    const mismatchedTitle = /\b(?:respiratory therapist|registered nurse|surgical technician)\b/i.test(title);
    if (conflict || mismatchedTitle || (label && !specialty.test(label)) || /^(?:clinic|outpatient clinic|wellness clinic)$/i.test(facility))
      return { status: 'review', reason: 'conflicting specialty or setting', evidence };
    return { status: 'candidate', evidence };
  }
  // A tag alone, mixed coverage or a site profile is not a verified assignment.
  const possible = description.match(/\b(?:secondary coverage in [^.;]{0,20}snf|(?:skilled nursing|snf) (?:and |& )?(?:rehab(?:ilitation)? )?(?:facility|community|suites|residents)|skilled nursing facilities|(?:post|sub) ?acute (?:care facility|rehab(?:ilitation)? (?:floor|unit|facility))|skilled nursing, hospital)\b/i);
  if (tagged || possible) {
    const context = possible && description.slice(Math.max(0, possible.index - 100), possible.index + possible[0].length + 45);
    if (tagged || !/preferred|experience|network|regulations?|referral|facilities across|partners?|our reach spans|governing functions|not assigned|no coverage/i.test(context)) {
      return { status: 'review', reason: tagged ? 'existing nursing tag without placement evidence' : 'verify assignment site',
        evidence: [{ source: tagged ? 'category' : 'description', match: tagged ? 'Skilled Nursing' : context }] };
    }
  }
  return { status: 'none', evidence: [] };
}

// Stable public listing suffixes, not titles or employer names. Hold all categories
// pending manual review, including the North Bellmore/Melville conflict (7899e450).
const pendingReview = new Set([
  '075cfec4', '075e3ac5', '47839453', '56129162', '588519fd',
  '644c043f', '7100d830', '75324417', '7899e450', '870d72ef',
  '8bccea53', '9b64ffb7', '9daa061f', 'c2a95a4a', 'cb105bd2',
  'ddddfe16', 'deea89a2', 'efa77b28', 'ff847ef4',
]);

export function listingSuffix(url) {
  return url?.split(/[?#]/, 1)[0].match(/[-/]([a-f0-9]{8})\/?$/i)?.[1].toLowerCase();
}

export function heldListing(job) {
  return pendingReview.has(listingSuffix(job.url ?? job.links?.self));
}
