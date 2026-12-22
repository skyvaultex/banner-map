// Also vendored in ptbackend/lib/benefits.cjs. Keep this function self-contained
// for the direct-feed browser build and previous-generation cache fallback.
module.exports = function benefitEvidence(job) {
  const rules = [
    ['Student Loan Assistance', /\b(?:public service loan forgiveness|pslf|student loan(?: debt)? (?:forgiveness|repayment(?: assistance| program| opportunities| options)?|reimbursement|assistance|contributions?|payment program|support)|student loans?)\b/g],
    ['Relocation Assistance', /\b(?:relocation (?:assistance|support|package|bonus|reimbursement|allowance|expenses)|paid relocation|moving expenses)\b/g],
    ['Sign-On Bonuses', /\b(?:sign ?on|signing) bonus(?:es)?\b/g]
  ];
  const clean = value => String(value ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[’]/g, "'").replace(/(\d)(?=sign[ -]?on)/gi, '$1 ')
    .toLowerCase().replace(/[‐‑–—-]/g, ' ').replace(/\s+/g, ' ').trim();
  const fields = [['title', clean(job.title)], ['description', clean(job.plain_description ?? job.description?.plain)]];
  const tags = (Array.isArray(job.categories) ? job.categories : []).map(c => clean(c?.name ?? c));
  const evidence = [];
  if (tags.includes('student loan forgiveness')) tags.push('student loan assistance');
  for (const [category, pattern] of rules) {
    // Native categories are explicit assignments, not inferred offers.
    if (tags.includes(clean(category))) {
      evidence.push({ category, source: 'category', match: category });
      continue;
    }
    const loan = category === 'Student Loan Assistance';
    let hit, denied = false;
    for (const [source, text] of fields) {
      for (const match of text.matchAll(pattern)) {
        let left = text.slice(Math.max(0, match.index - 100), match.index).split(/[!?;•]|\.(?!\d)/).at(-1);
        if (loan) left = left.split(/\bbut\b|\bincentives:/).at(-1);
        const right = text.slice(match.index + match[0].length, match.index + match[0].length + 95).split(/[!;•]|\.(?!\d)/)[0];
        const tail = right.replace(/^\s*(?:\(pslf\)\s*)?(?:program\s*)?[:* ]*/, '');
        // A loan mention alone is not an offer. Require a contribution or amount
        // directed at the employee's loans, not just tuition or financial advice.
        const contribution = loan && (
          /\b(?:we|employer|company|hospital|clinic) (?:will )?(?:contributes?|(?:make |makes )?contributions?|pays?|repays?|matches?|help you repay) (?:towards? |to |for |on )?(?:your |employee |employees' |their )?$/.test(left) ||
          /\$[1-9][\d,.]*k? (?:a month |per month |per year |monthly |annually )?(?:towards?|to|for|on) (?:your |employee |employees' |their )?$/.test(left)
        );
        if (loan && /^student loans?$/.test(match[0]) && !contribution) continue;
        if (/\b(?:no|not|without|unavailable|ineligible|excluding|excludes|cannot|never|doesn't|don't|isn't|won't|aren't|can't|unable to|no longer)\b[^,]{0,55}$/.test(left) ||
            /^(?:(?:is|are|will|currently|benefit|:|for this (?:role|position)|be|can|are currently)\s+)*(?:no\b|none\b|not\b|unavailable|excluded|ineligible|does not|isn't|aren't|won't|is no longer|\$0\b|n\/a\b)/.test(tail) ||
            /^(?:and|or|,|is|are|for|\$).{0,40}\b(?:not (?:offered|available|provided|included)|unavailable|not applicable|not eligible)\b/.test(tail)) {
          // Distinct loan programs may be offered and excluded in the same ad.
          if (!loan) denied = true;
          continue;
        }
        if (loan && (/\b(?:advice|counseling|guidance|education|resources|webinars?|questions|information|explore|discuss|learn|research|manage|your own)\b[^,]{0,45}$/.test(left) ||
            /^(?:counseling|advice|resources|seminar|webinar|education|guidance|offered by a third party|not guaranteed|is not guaranteed|is the responsibility)/.test(tail))) continue;
        if (/\b(?:may|might|could|possible|potential|ask|inquire|discuss|about|details on|learn more|familiarity|experience|knowledge|discontinued|information on|previous|prior|repaid|seeking|whether|if|request)\b[^,]{0,45}$/.test(left) ||
            /^(?:may|might|could|if|is (?:possible|subject)|potential|repayment|policy|requirements|information|details|questions|discussion|is not|is unavailable|\?)/.test(tail) || /^.{0,45}\?/.test(right)) continue;
        if (!loan && /\brepay\b[^,]{0,45}$/.test(left)) continue;
        const offerVerb = /\b(?:offers?|offering|provides?|providing|includes?|including|receive|with|qualif(?:y|ies|ying) for|eligible (?:to apply )?for|eligible employer for|qualifying (?:employer|site|organization) for|approved for) (?:the |a |an |our |generous |competitive |up to )*$/.test(left);
        const affirmative = /^(?:(?:is|are|also|now|will be|fully|currently) )*(?:available|provided|offered|included|eligible|yes|covered|paid|(?:(?:of |up to )?\$[1-9][\d,.]*k?))\b/.test(tail);
        const amount = /\bup to [1-9]\d*k $|\$[1-9][\d,.]*k?\s*$/.test(left);
        const listed = /\b(?:benefits(?: include)?\s*:|benefits include |we offer )[^:]{0,75}$/.test(left) &&
          !/\b(?:no|not|without|except|excluding|but|policy|potential|possible|may|information|advice|questions)\b/.test(left);
        const loanBenefit = loan && (contribution ||
          /\b(?:repayment (?:assistance|program|options|opportunities)|reimbursement|contributions?|payment program)\b/.test(match[0]) ||
          /^student loan (?:assistance|support)$/.test(match[0]) && /^(?:program|tax free|up to|receive|\$|\w+ up to \$)/.test(right.trim().replace(/^:\s*/, '')));
        const relocation = (category === 'Relocation Assistance' && /^\w+ support\b/.test(tail)) || match[0] === 'paid relocation';
        if (!hit && (loanBenefit || offerVerb || affirmative || amount || listed || relocation || (source === 'title' && !tail))) hit = { category, source, match: match[0] };
      }
    }
    // A denial still overrides description, title and loose synonym matches.
    if (denied) continue;
    const exact = new RegExp('^' + pattern.source + '$');
    if (tags.some(tag => exact.test(tag) && !/^student loans?$/.test(tag))) {
      evidence.push({ category, source: 'category', match: category });
    } else if (hit) evidence.push(hit);
  }
  // An invitation must apply to applicants, not to a mentor's responsibilities.
  const gradFields = fields.map(([source, text]) => [source, text
    .replace(/\b(new|recent) (?:pta?|physical therap(?:y|ist)(?: assistant)?) (grad(?:uate)?s?)\b/g, '$1 $2')
    .replace(/\bnewgrads?\b/g, 'new grads')]);
  const nativeGrad = tags.some(tag => /^new grad(?:uate)?s?$/.test(tag));
  let grad;
  for (const [source, text] of gradFields) {
    const match = text.match(/\b(?:new|recent) grad(?:uate)?s? (?:candidates? |therapists? |pts? |ptas? )?(?:(?:are|is|will be|also|strongly|highly|very|always) )*(?:welcomed?|encouraged(?: to apply)?|invited to apply|eligible|accepted|considered|invited|can apply|may apply|please apply|ok|friendly)\b/) ||
      text.match(/\b(?:new|recent) grad(?:uate)?s? will be (?:trained|mentored)\b/) ||
      text.match(/\b(?:open to|including|welcome|welcomes|accepting|accepts?|consider|hiring|encourage|opportunities for|will train|will hire|applications from) (?:a |all |qualified |motivated |strong |both |the right )?(?:new|recent) grad(?:uate)?s?\b/) ||
      text.match(/\b(?:new|recent) grad(?:uate)?s? and experienced [a-z ]{0,30}are welcome\b/) ||
      text.match(/\bwhether you(?:'re| are) a (?:recent|new) graduate or an experienced\b/) ||
      (source === 'title' && text.match(/\bnew grad(?:uate)?s?\b(?! (?:mentor|supervisor|coordinator|trainer))/));
    if (match && !/\b(?:not|never|cannot|don't|won't|unable to|non|except|excluding)\s*$/.test(text.slice(0, match.index))) {
      grad = { category: 'New Grad', source, match: match[0] };
      break;
    }
  }
  if (grad || nativeGrad) {
    const text = gradFields.map(([, value]) => value).join('. ');
    const rejects = /\b(?:no|not (?:open to|accepting|considering|for|hiring|able to accept)|(?:don't|won't|cannot) (?:accept|hire|consider|welcome)|do not (?:accept|hire|consider|welcome)|excluding|except) (?:any )?(?:new|recent) grad(?:uate)?s?\b/.test(text) ||
      /\b(?:new|recent) grad(?:uate)?s?[: ,]+(?:are |will be |will |should |need |please |must |currently )*(?:no|not|ineligible|excluded|cannot|do not|aren't|won't)\b/.test(text) ||
      /\bexperienced (?:candidates|clinicians|therapists|pts|ptas|applicants) only\b/.test(text);
    const requiresExperience = text.split(/[.!?;•]/).some(clause => {
      // Remove explicit waivers first. Preferences alone are not minimums.
      const requirement = clause.replace(/\b(?:no |without )(?:prior |previous |clinical |work |professional |outpatient |inpatient |pta? |relevant |related )*experience(?: is)? (?:required|necessary)|\bexperience (?:is )?not (?:required|necessary)|\b(?:preferred|desired)[, ]+(?:but )?not required|\b(?:zero|0) years? (?:of )?experience (?:is )?required|\bexperience(?: required)?:\s*(?:minimum )?(?:zero|0) years?\b/g, '');
      if (/\bexperience[: ,]+(?:is |are |strongly |strictly )*(?:required|mandatory|necessary|essential|a must)\b|\bexperience:\s*(?:minimum|at least|required)\b/.test(requirement)) return true;
      if (/\b(?:preferred|a plus|desired)\b/.test(requirement) && !/\b(?:required|mandatory|must)\b/.test(requirement)) return false;
      if (/\b(?:must have|minimum of|at least) (?:[1-9]\d*\+?|one|two|three|four|five) (?:years?|yrs?|months?) (?:in|as|working)\b/.test(requirement)) return true;
      return /\b(?:minimum(?: of)?|at least|must have|must possess|requires?|requiring|required:|mandatory:) (?:[\w+]+ ){0,7}experience\b/.test(requirement) ||
        /\b(?:experience|requirements|qualifications):[^:]{0,45}\b[1-9]\d*\+? (?:years?|yrs?|months?)\b.{0,25}\b(?:required|minimum|of experience)\b/.test(requirement) ||
        /\b(?:[1-9]\d*\+?|one|two|three|four|five) (?:years?|yrs?|months?) (?:of )?(?:\w+ ){0,4}experience (?:is )?(?:a minimum|minimum|needed)\b/.test(requirement);
    });
    if (!rejects && !requiresExperience) evidence.push(nativeGrad ?
      { category: 'New Grad', source: 'category', match: 'New Grad' } : grad);
  }
  return evidence;
};
