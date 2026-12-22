// Also vendored in ptbackend/lib/benefits.cjs. Keep this function self-contained
// for the direct-feed browser build and previous-generation cache fallback.
module.exports = function benefitEvidence(job) {
  const rules = [
    ['Student Loan Forgiveness', /\b(?:(?:student|public service) loan forgiveness|pslf)\b/g],
    ['Relocation Assistance', /\b(?:relocation (?:assistance|support|package|bonus|reimbursement|allowance|expenses)|paid relocation|moving expenses)\b/g],
    ['Sign-On Bonuses', /\b(?:sign ?on|signing) bonus(?:es)?\b/g]
  ];
  const clean = value => String(value ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[’]/g, "'").replace(/(\d)(?=sign[ -]?on)/gi, '$1 ')
    .toLowerCase().replace(/[‐‑–—-]/g, ' ').replace(/\s+/g, ' ').trim();
  const fields = [['title', clean(job.title)], ['description', clean(job.plain_description ?? job.description?.plain)]];
  const tags = (Array.isArray(job.categories) ? job.categories : []).map(c => clean(c?.name ?? c));
  const evidence = [];
  for (const [category, pattern] of rules) {
    // Native categories are explicit assignments, not inferred offers.
    if (tags.includes(clean(category))) {
      evidence.push({ category, source: 'category', match: category });
      continue;
    }
    let hit, denied = false;
    for (const [source, text] of fields) {
      for (const match of text.matchAll(pattern)) {
        const left = text.slice(Math.max(0, match.index - 100), match.index).split(/[!?;•]|\.(?!\d)/).at(-1);
        const right = text.slice(match.index + match[0].length, match.index + match[0].length + 95).split(/[!;•]|\.(?!\d)/)[0];
        const tail = right.replace(/^\s*(?:\(pslf\)\s*)?(?:program\s*)?[:* ]*/, '');
        if (/\b(?:no|not|without|unavailable|ineligible|excluding|excludes|cannot|never|doesn't|don't|isn't|won't|aren't|can't|unable to|no longer)\b[^,]{0,55}$/.test(left) ||
            /^(?:(?:is|are|will|currently|benefit|:|for this (?:role|position)|be|can|are currently)\s+)*(?:no\b|none\b|not\b|unavailable|excluded|ineligible|does not|isn't|aren't|won't|is no longer|\$0\b|n\/a\b)/.test(tail) ||
            /^(?:and|or|,|is|are|for|\$).{0,40}\b(?:not (?:offered|available|provided|included)|unavailable|not applicable|not eligible)\b/.test(tail)) {
          denied = true;
          continue;
        }
        if (/\b(?:may|might|could|possible|potential|ask|inquire|discuss|about|details on|learn more|familiarity|experience|knowledge|discontinued|information on|previous|prior|repaid|repay|seeking|whether|if|request)\b[^,]{0,45}$/.test(left) ||
            /^(?:may|might|could|if|is (?:possible|subject)|potential|repayment|policy|requirements|information|details|questions|discussion|is not|is unavailable|\?)/.test(tail) || /^.{0,45}\?/.test(right)) continue;
        const offerVerb = /\b(?:offers?|offering|provides?|providing|includes?|including|receive|with|qualif(?:y|ies|ying) for|eligible (?:to apply )?for|eligible employer for|qualifying (?:employer|site|organization) for|approved for) (?:the |a |an |our |generous |competitive |up to )*$/.test(left);
        const affirmative = /^(?:(?:is|are|also|now|will be|fully|currently) )*(?:available|provided|offered|included|eligible|yes|covered|paid|(?:(?:of |up to )?\$[1-9][\d,.]*k?))\b/.test(tail);
        const amount = /\bup to [1-9]\d*k $|\$[1-9][\d,.]*k?\s*$/.test(left);
        const listed = /\b(?:benefits(?: include)?\s*:|benefits include |we offer )[^:]{0,75}$/.test(left) &&
          !/\b(?:no|not|without|except|excluding|but|policy|potential|possible|may|information|advice|questions)\b/.test(left);
        const relocation = (category === 'Relocation Assistance' && /^\w+ support\b/.test(tail)) || match[0] === 'paid relocation';
        if (!hit && (offerVerb || affirmative || amount || listed || relocation || (source === 'title' && !tail))) hit = { category, source, match: match[0] };
      }
    }
    // A denial still overrides description, title and loose synonym matches.
    if (denied) continue;
    const exact = new RegExp('^' + pattern.source + '$');
    if (tags.some(tag => exact.test(tag))) {
      evidence.push({ category, source: 'category', match: category });
    } else if (hit) evidence.push(hit);
  }
  return evidence;
};
