(() => {
  'use strict';
  const native = 'https://www.ptcompactstates.com/jobs';
  // PT Compact Commission, https://ptcompact.org/ptc-states, 2026-12-15. Issuing only.
  const active = new Set('AL AK AZ AR CO CT DE DC GA IN IA KS KY LA MD MS MO MT NE NV NH NJ NC ND OH OK OR PA SC SD TN TX UT VT VA WA WV WI'.split(' '));
  const codes = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR VI'.split(' ');
  const names = 'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|District of Columbia|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|Puerto Rico|U.S. Virgin Islands'.split('|');
  const states = new Map(codes.map((code, i) => [code, names[i]]));
  const text = value => typeof value === 'string' ? value.trim() : '';
  const lower = value => text(value).toLowerCase();
  const groups = { profession: 'Profession', work: 'Work arrangement', setting: 'Practice setting', benefit: 'Other Considerations' };
  const benefit = ['Student Loan Assistance', 'Relocation Assistance', 'Sign-On Bonuses', 'New Grad'];
  const legacyLoan = 'Student Loan Forgiveness';
  const work = ['Travel', 'Per Diem', 'Full Time', 'Part Time', 'Contract', 'Permanent', 'Temp to Perm', 'Skilled'];
  const nativeWork = new Map([['fulltime', 'Full Time'], ['parttime', 'Part Time'], ['contract', 'Contract']]);
  const setting = ['Skilled Nursing', 'Acute Care', 'Home Health', 'Outpatient', 'Rehab',
    'Inpatient', 'Senior Living', 'School-Based', 'Other'];
  const aliases = new Map([...work, ...setting, ...benefit, 'PT', 'PTA'].map(name => [lower(name).replace(/-/g, ' '), name]));
  for (const [key, label] of nativeWork) aliases.set(key, label);
  aliases.set(lower(legacyLoan), 'Student Loan Assistance');
  for (const [name, code] of [['Physical Therapist', 'PT'], ['Physical Therapist Assistant', 'PTA']]) {
    aliases.set(lower(name), code);
    aliases.set(lower(`${name} (${code})`), code);
  }

  function stateOf(location) {
    const parts = text(location).split(',').map(s => s.trim());
    const us = /^(United States( of America)?|USA|US)$/i.test(parts.at(-1));
    if (us) parts.pop();
    if (!parts.length || parts.length > 2 || parts.some(p => !p || /[;|/&]|\s(?:or|and)\s/i.test(p))) return '';
    const region = parts.pop().replace(/\s+\d{5}(-\d{4})?$/, '');
    // A bare city like Washington or New York is not reliable state evidence.
    const code = codes.find(key => key === region.toUpperCase() || lower(states.get(key)) === lower(region));
    if (!code) return '';
    if (!parts.length) {
      if (states.has(region)) return code;
      if (!us || ['washington', 'new york'].includes(lower(region))) return '';
    } else {
      const city = parts[0];
      // Reject lists of states, but allow common city/state pairs like Washington, DC.
      if (states.has(city.toUpperCase())) return '';
      const other = codes.find(key => lower(states.get(key)) === lower(city));
      if (other && other !== code && !(other === 'WA' && code === 'DC')) return '';
    }
    return code;
  }

  const postedFormat = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago'
  });
  const salaryFormats = new Map();
  function salaryLabel(salary) {
    const format = amount => {
      if (!Number.isSafeInteger(amount?.cents) || amount.cents <= 0 || !/^[A-Z]{3}$/.test(amount.currency_iso)) return '';
      const minimumFractionDigits = amount.cents % 100 ? 2 : 0;
      const key = `${amount.currency_iso}:${minimumFractionDigits}`;
      if (!salaryFormats.has(key)) {
        salaryFormats.set(key, new Intl.NumberFormat('en-US', {
          style: 'currency', currency: amount.currency_iso, minimumFractionDigits, maximumFractionDigits: 2
        }));
      }
      return salaryFormats.get(key).format(amount.cents / 100);
    };
    const min = format(salary?.minimum);
    const max = format(salary?.maximum);
    if (!min && !max) return '';
    const range = min && max ? (min === max ? min : `${min}–${max}`) : min ? `From ${min}` : `Up to ${max}`;
    return [range, text(salary.schedule)].filter(Boolean).join(' ');
  }

  const employmentTypes = new Map([['fulltime', 'Full-time'], ['parttime', 'Part-time'],
    ['contract', 'Contract'], ['temporary', 'Temporary'], ['internship', 'Internship']]);

  function searchText({ title, company, location, categories }, description) {
    return lower([title, company, location, ...categories, text(description)].join(' '));
  }

  // The build inlines the same classifier for direct feeds and pre-upgrade snapshots.
  const classifyBenefits = typeof document === 'undefined'
    ? require('./scripts/job-categorization/benefits.cjs') : /* inline-benefits */ null;
  function benefitsOf(row, categories) {
    const detected = Array.isArray(row.benefits) ? row.benefits :
      classifyBenefits ? classifyBenefits(row).map(hit => hit.category) : [];
    // The classifier can veto a New Grad tag when the listing requires experience.
    return benefit.filter(name => detected.includes(name) ||
      (name === 'Student Loan Assistance' && detected.includes(legacyLoan)) ||
      (name !== 'New Grad' && categories.includes(name)));
  }

  function normalize(row) {
    const title = text(row?.title);
    const url = text(row?.links?.self);
    if (!title || !/^https:\/\/(?:www\.)?ptcompactstates\.com\/jobs\/[^/?#\s]+/.test(url)) return null;
    const company = text(row.company?.name);
    const location = text(row.company?.location);
    const categories = (Array.isArray(row.categories) ? row.categories : []).map(item => {
      const name = text(typeof item === 'string' ? item : item?.name);
      return aliases.get(lower(name).replace(/-/g, ' ')) || name;
    }).filter(Boolean);
    const keywords = searchText({ title, company, location, categories }, row.description?.plain);
    const logo = text(row.company?.logo);
    const published = new Date(text(row.published_at));
    const posted = Number.isNaN(published.getTime()) ? '' : postedFormat.format(published);
    const expires = row.expires_at == null ? Infinity : Date.parse(text(row.expires_at));
    return { title, url, company, location, state: stateOf(location), categories, keywords, benefits: benefitsOf(row, categories),
      nativeWork: nativeWork.get(row.arrangement),
      expires, pinned: row.sticky === true, highlighted: row.highlighted === true,
      logo: logo.startsWith('https://cdn.jobboardly.com/') ? logo : '',
      salary: salaryLabel(row.salary), employment: employmentTypes.get(row.arrangement) || '', posted };
  }

  function parseFeed(data) {
    if (!Array.isArray(data)) throw new Error('Unexpected feed format');
    const jobs = data.map(normalize).filter(Boolean);
    if (data.length && !jobs.length) throw new Error('No valid listings');
    return jobs;
  }

  function optionsFor(jobs) {
    const profession = new Set(['PT', 'PTA']);
    for (const job of jobs) for (const name of job.categories) {
      if (benefit.includes(name)) continue;
      if (/\b(therapist|therapist assistant|pathologist|audiologist|nurse|physician|technician|trainer|psychologist|dietitian|chiropractor)( \([a-z]+\))?$|^(OT|OTA|COTA|SLP|RN)$/i.test(name)) profession.add(name);
    }
    return { profession: [...profession], work, setting, benefit };
  }

  function hasCategory(job, key, value) {
    if (key === 'benefit') return job.benefits?.includes(value) ?? false;
    if (key === 'work' && job.nativeWork === value) return true;
    if (key === 'setting' && value === 'Other') {
      return !job.categories.some(name => name !== 'Other' && setting.includes(name));
    }
    return job.categories.includes(value);
  }

  function matches(job, filters, skip) {
    return (!filters.q || job.keywords.includes(lower(filters.q))) &&
      (!filters.state || filters.state === job.state) && (!filters.compact || active.has(job.state)) &&
      Object.keys(groups).every(key => key === skip || !filters[key]?.length ||
        filters[key].some(value => hasCategory(job, key, value)));
  }

  function rankedResults(jobs, filters, now = Date.now()) {
    // Stable partition: preserve feed order within each group, never boost a non-match.
    const pinned = [], regular = [];
    for (const job of jobs) {
      if (!matches(job, filters)) continue;
      if ((job.pinned || job.highlighted) && !(job.expires > now)) {
        regular.push({ ...job, pinned: false, highlighted: false });
      } else {
        (job.pinned ? pinned : regular).push(job);
      }
    }
    return pinned.concat(regular);
  }

  function paginate(jobs, requested, size = 10) {
    const pages = Math.max(1, Math.ceil(jobs.length / size));
    const page = Number.isSafeInteger(requested) ? Math.min(pages, Math.max(1, requested)) : 1;
    return { page, pages, items: jobs.slice((page - 1) * size, page * size) };
  }

  function pageWindow(page, pages) {
    if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
    // Reserve the endpoints and slide five numbers around the current page.
    const start = Math.max(2, Math.min(page - 2, pages - 5));
    const numbers = Array.from({ length: 5 }, (_, i) => start + i);
    if (start > 2) numbers.unshift('…');
    if (start + 5 < pages) numbers.push('…');
    return [1, ...numbers, pages];
  }

  function readFilters(url, options) {
    const p = new URL(url).searchParams;
    const state = p.get('state');
    const filters = { q: text(p.get('q')), state: states.has(state) ? state : '', compact: p.get('compact') === '1', page: Number(p.get('page')) || 1 };
    // Accept old shared links, but emit only the current filter name.
    if (p.has('proficiency', 'Skilled')) p.append('work', 'Skilled');
    if (p.getAll('benefit').includes(legacyLoan)) p.append('benefit', 'Student Loan Assistance');
    if (p.getAll('setting').includes('Unspecified')) p.append('setting', 'Other');
    for (const key of Object.keys(groups)) filters[key] = options[key].filter(value => p.getAll(key).includes(value));
    return filters;
  }

  function writeFilters(href, filters) {
    const url = new URL(href);
    url.searchParams.delete('proficiency');
    for (const [key, value] of Object.entries(filters)) {
      url.searchParams.delete(key);
      if (!value || (key === 'page' && value === 1)) continue;
      for (const item of Array.isArray(value) ? value : [value]) url.searchParams.append(key, item === true ? '1' : item);
    }
    return url.href;
  }

  if (typeof module !== 'undefined' && module.exports && typeof document === 'undefined') {
    module.exports = { stateOf, active, normalize, parseFeed, optionsFor, matches, rankedResults, paginate, pageWindow, readFilters, writeFilters };
    return;
  }

  const feed = /^(www\.)?ptcompactstates\.com$/.test(location.hostname)
    ? `${location.origin}/jobs.json` : `${native}.json`;
  const root = document.currentScript?.ptcRoot || document.querySelector('[data-ptc-job-search]');
  const session = root?.ptcSession;
  if (!root || root.dataset.ready || session?.signal.aborted) return;
  const context = session?.context || {};
  const [locked] = Object.keys(context);
  const listeners = session ? { signal: session.signal } : undefined;
  root.dataset.ready = 'true';
  root.innerHTML = `
    <header>${session ? '' : '<h1>Find PT &amp; PTA jobs</h1>'}
      <form role="search"><input type="search" aria-label="Keywords" placeholder="Job title, company or keyword"><button>Search</button></form>
    </header>
    <div class="ptc-layout">
      <details><summary>Refine your job search</summary><div class="ptc-fields"></div></details>
      <section aria-label="Search results">
        <div class="ptc-chips"></div>
        <h2 aria-live="polite" aria-atomic="true" tabindex="-1"></h2>
        <div class="ptc-list"></div><nav aria-label="Results pages"></nav>
        <a class="ptc-native" href="${native}">Browse all jobs on PTCompactStates.com</a>
      </section>
    </div>`;
  // Only suppress JobBoardly's generated duplicate adjacent to this exact embed.
  const wrapper = root.parentElement;
  const heading = wrapper.previousElementSibling;
  if (wrapper.matches('[data-controller="page"] > .rich-text') && heading?.matches('h1') &&
      lower(heading.textContent) === lower(root.querySelector('h1').textContent)) {
    heading.hidden = true;
    if (wrapper.closest('.py-16') && wrapper.matches('.mt-8')) root.classList.add('ptc-embedded');
  }
  const find = selector => root.querySelector(selector);
  const status = find('h2');
  const list = find('.ptc-list');
  const chips = find('.ptc-chips');
  const fields = find('.ptc-fields');
  const nav = find('nav');
  const input = find('input');
  const wide = matchMedia('(min-width: 761px)');
  const layout = () => { find('details').open = wide.matches; };
  wide.addEventListener('change', layout, listeners);
  layout();
  let jobs, options, filters, placementTimer;
  const cached = root.dataset.cache === '1';
  const api = 'https://ptbackend-topaz.vercel.app/api/search-';
  const staleAge = 30 * 60000, maxAge = 60 * 60000;
  let snapshot, generation = 0;
  const warning = document.createElement('p');
  if (cached) {
    warning.hidden = true;
    warning.textContent = 'Listings may be out of date. Check the job board for current openings.';
    status.before(warning);
  }

  async function request(path, timeout = 20000) {
    const response = await fetch(api + path, {
      credentials: 'omit', signal: AbortSignal.timeout(timeout),
      cache: path === 'manifest' ? 'no-store' : 'default'
    });
    if (!response.ok) throw new Error('Search index unavailable');
    return response.json();
  }

  async function chunks(ids, count, timeout) {
    const parts = await Promise.all(ids.map(async id => {
      const part = await request(`index?id=${id}`, timeout);
      if (!Array.isArray(part)) throw new Error('Invalid chunk');
      return part;
    }));
    const rows = parts.flat();
    if (rows.length !== count) throw new Error('Incomplete index');
    return rows;
  }

  async function inventory(manifest) {
    if (!manifest) throw new Error('Missing search manifest');
    const { version, count, inventory, keywords, validatedAt } = manifest;
    const valid = ids => Array.isArray(ids) && (!count || ids.length) &&
      ids.every(id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id));
    if (version !== 1 || !Number.isSafeInteger(count) || count < 0 || !valid(inventory) || !valid(keywords) ||
        !Number.isSafeInteger(validatedAt) || validatedAt > Date.now() || Date.now() >= validatedAt + maxAge) {
      throw new Error('Invalid or expired manifest');
    }
    const rows = await chunks(inventory, count);
    const jobs = rows.map(row => {
      const job = normalize(row);
      if (!job) throw new Error('Invalid listing');
      job.published = row.published_at == null ? -Infinity : Date.parse(text(row.published_at));
      return job;
    });
    const source = { jobs, validatedAt, keywords, ready: !count };
    // Only a legacy snapshot needs descriptions to reconstruct missing facets.
    if (classifyBenefits && (manifest.benefitVersion !== 2 || rows.some(row => !Array.isArray(row.benefits)))) {
      await withKeywords(source, rows);
    }
    return source;
  }

  async function withKeywords(source, legacyRows) {
    // At 1.5 Mbps the 5k description index alone takes over 20 seconds.
    const descriptions = await chunks(source.keywords, source.jobs.length, 45000);
    if (descriptions.some(value => typeof value !== 'string')) throw new Error('Invalid keywords');
    source.jobs.forEach((job, i) => {
      job.keywords = searchText(job, descriptions[i]);
      if (legacyRows) job.benefits = benefitsOf({ ...legacyRows[i], benefits: undefined, description: { plain: descriptions[i] } }, job.categories);
    });
    source.ready = true;
    return source;
  }

  const browse = find('.ptc-native');
  function updateBrowseLink(state, destination = '/custom-job-search') {
    if (session) {
      browse.href = writeFilters(session.filterUrl(), { ...readFilters(native, options), ptc_page: null });
      browse.textContent = 'Reset search';
      return;
    }
    // Clear narrower filters without dropping the state. Retain the native fallback on failure.
    browse.href = state ? `/custom-job-search?state=${state}` : destination;
    browse.textContent = state ? `Browse all jobs in ${states.get(state)}` : 'Browse all jobs on PTCompactStates.com';
  }

  function unavailable() {
    if (session) return session.stop();
    updateBrowseLink('', native);
    clearTimeout(placementTimer);
    generation++;
    jobs = snapshot = null;
    warning.hidden = true;
    for (const node of [fields, chips, nav, list]) node.replaceChildren();
    find('details').hidden = input.disabled = find('form button').disabled = true;
    status.textContent = 'Search unavailable. Browse all jobs using the link below.';
    button(list, 'Retry', load);
  }

  async function searchDescriptions(source, token) {
    try {
      // Share downloads across edits, but only commit the latest navigation.
      source.pending ??= withKeywords(source).catch(async error => {
        if (!source.previous || snapshot !== source) throw error;
        const backup = await inventory(source.previous);
        return backup.ready ? backup : withKeywords(backup);
      });
      const result = await source.pending;
      if (token !== generation) return;
      if (result !== source) install(result);
      else render('replaceState');
    } catch {
      if (token === generation) unavailable();
    }
  }

  function reconciled(source) {
    // The complete route was audited before release. Check every server-rendered
    // card again; only an unpaginated native list proves reverse membership too.
    if (context.state && session.place !== `${states.get(context.state)}, United States`) return false;
    const now = Date.now();
    const urls = new Set();
    const categoryFilters = session.nativeCategory ? readFilters(session.nativeCategory, optionsFor(source.jobs)) : null;
    for (const job of source.jobs) {
      if (job.expires <= now || job.published > now) continue;
      if (locked === 'state' ? job.state !== context.state : locked && !hasCategory(job, locked, context[locked])) continue;
      if (categoryFilters && !matches(job, { work: categoryFilters.work, benefit: categoryFilters.benefit })) continue;
      urls.add(new URL(job.url).pathname);
    }
    const { members, more } = session;
    return (more ? urls.size > members.size : urls.size === members.size) && [...members].every(url => urls.has(url));
  }

  function install(source) {
    if (session && (session.signal.aborted || !reconciled(source))) return session.stop();
    snapshot = source;
    jobs = source.jobs;
    options = optionsFor(jobs);
    fields.replaceChildren();
    buildFields();
    find('details').hidden = input.disabled = find('form button').disabled = false;
    restore();
  }

  function add(parent, tag, content) {
    const node = document.createElement(tag);
    node.textContent = content;
    parent.append(node);
    return node;
  }
  function button(parent, label, action) {
    const node = add(parent, 'button', label);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  function update(patch, focusResults = false) {
    filters = { ...filters, page: 1, ...patch };
    render('pushState');
    if (focusResults) {
      if (!wide.matches) find('details').open = false;
      if (patch.page && !('q' in patch)) {
        status.focus({ preventScroll: true });
        status.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      } else status.focus();
    }
  }
  function checkbox(parent, key, value) {
    const label = add(parent, 'label', '');
    const box = add(label, 'input', '');
    box.type = 'checkbox';
    box.dataset.key = key;
    box.value = value;
    add(label, 'span', value);
    box.onchange = () => update({ [key]: key === 'compact' ? box.checked : box.checked ?
      [...filters[key], value] : filters[key].filter(item => item !== value) });
  }
  function buildFields() {
    const label = add(fields, 'label', 'State or jurisdiction');
    const select = add(label, 'select', '');
    select.add(new Option('All locations', ''));
    for (const [code, name] of states) select.add(new Option(name, code));
    select.disabled = locked === 'state';
    select.onchange = () => update({ state: select.value });
    checkbox(fields, 'compact', 'Compact Jobs Only');
    add(fields, 'small', 'Locations issuing Compact privileges. Individual eligibility varies.');
    for (const [key, title] of Object.entries(groups)) {
      const group = add(fields, 'fieldset', '');
      add(group, 'legend', title);
      for (const value of options[key]) checkbox(group, key, value);
    }
  }
  function render(method) {
    if (session?.signal.aborted) return;
    if (locked) filters[locked] = locked === 'state' ? context.state : [context[locked]];
    const now = Date.now();
    clearTimeout(placementTimer);
    let nextExpiry = Infinity;
    let candidates = jobs, criteria = filters, pending = false;
    if (cached) {
      const token = ++generation;
      const { validatedAt } = snapshot;
      if (now >= validatedAt + maxAge) return unavailable();
      const stale = now >= validatedAt + staleAge;
      warning.hidden = !stale;
      nextExpiry = validatedAt + (stale ? maxAge : staleAge);
      const query = lower(filters.q);
      pending = !!query && !snapshot.ready;
      if (pending) searchDescriptions(snapshot, token);
      // Scan long descriptions once, not once per facet and result.
      criteria = { ...filters, q: '' };
      candidates = [];
      for (const job of jobs) {
        if (!(job.expires > now)) continue;
        if (job.published > now) nextExpiry = Math.min(nextExpiry, job.published);
        if (!(job.published <= now)) continue;
        nextExpiry = Math.min(nextExpiry, job.expires);
        if (pending || (query && !job.keywords.includes(query))) continue;
        candidates.push(stale && (job.pinned || job.highlighted) ?
          { ...job, pinned: false, highlighted: false } : job);
      }
    }
    const results = rankedResults(candidates, criteria, now);
    // Retire paid treatment even if a visitor leaves the results open past expiry.
    for (const job of results) {
      if (job.pinned || job.highlighted) nextExpiry = Math.min(nextExpiry, job.expires);
    }
    if (Number.isFinite(nextExpiry)) {
      placementTimer = setTimeout(refreshTime, Math.min(nextExpiry - now, 2147483647));
    }
    const { page, pages, items } = paginate(results, filters.page);
    if (!pending) filters.page = page;
    if (!session || session.active) {
      const output = { ...filters };
      if (session) {
        delete output[locked];
        // Keep JobBoardly's server-side pagination independent of our page size.
        output.ptc_page = page === 1 ? null : page;
        delete output.page;
      }
      const url = writeFilters(session?.filterUrl() || location.href, output);
      if (url !== location.href) history[method](history.state, '', url);
    }
    input.value = filters.q;
    find('select').value = filters.state;
    updateBrowseLink(filters.state);
    chips.replaceChildren();
    const chip = (value, patch) => button(chips, `${value} ×`, () => update(patch, true)).setAttribute('aria-label', `Remove ${value}`);
    if (filters.q) chip(filters.q, { q: '' });
    if (locked !== 'state' && filters.state) chip(states.get(filters.state), { state: '' });
    const facets = new Map();
    for (const box of fields.querySelectorAll('input')) {
      const { key } = box.dataset;
      const value = box.value;
      const compact = key === 'compact';
      box.checked = compact ? filters.compact : filters[key].includes(value);
      if (key === locked) {
        box.disabled = true;
        continue;
      }
      if (box.checked) chip(value, { [key]: compact ? false : filters[key].filter(v => v !== value) });
      if (!compact) {
        if (pending) {
          box.disabled = false;
          box.nextElementSibling.textContent = value;
          continue;
        }
        if (cached && !facets.has(key)) facets.set(key, candidates.filter(job => matches(job, criteria, key)));
        const count = cached ? facets.get(key).filter(job => hasCategory(job, key, value)).length :
          jobs.filter(job => hasCategory(job, key, value) && matches(job, filters, key)).length;
        box.disabled = !count && !box.checked;
        box.nextElementSibling.textContent = `${value} (${count})`;
      }
    }
    if (chips.childElementCount) button(chips, 'Clear all', () => update(readFilters(native, options), true));
    if (pending) {
      status.textContent = 'Searching jobs…';
      list.replaceChildren();
      nav.replaceChildren();
      return;
    }
    status.textContent = results.length ? `${results.length} ${results.length === 1 ? 'job' : 'jobs'} · Page ${page} of ${pages}` : 'No matching jobs';
    list.replaceChildren();
    if (!items.length) {
      add(list, 'p', 'Try fewer filters or a different keyword.');
      button(list, 'Refresh listings', load);
    }
    for (const job of items) {
      const card = add(list, 'article', '');
      const initials = job.company.split(/\s+/).slice(0, 2).map(word => word.charAt(0)).join('').toUpperCase();
      const logo = add(card, 'div', initials || '–');
      logo.className = 'ptc-logo';
      logo.setAttribute('aria-hidden', 'true');
      if (job.logo) {
        const image = new Image(48, 48);
        image.alt = '';
        image.onload = () => logo.replaceChildren(image);
        image.src = job.logo;
      }
      const body = add(card, 'div', '');
      if (job.highlighted) card.classList.add('ptc-highlighted');
      if (job.pinned || job.highlighted) {
        add(body, 'span', job.pinned ? 'Pinned' : 'Promoted').className = 'ptc-placement';
      }
      add(add(body, 'h3', ''), 'a', job.title).href = job.url;
      add(body, 'p', [job.company, job.location || 'Location not specified'].filter(Boolean).join(' · '));
      const meta = [job.salary, job.employment, job.posted && `Posted ${job.posted}`].filter(Boolean);
      if (meta.length) add(body, 'p', meta.join(' · ')).className = 'ptc-meta';
      const tags = new Set([...job.categories, ...job.benefits]);
      if (job.nativeWork) tags.add(job.nativeWork);
      for (const category of tags) {
        if (category !== 'New Grad' || job.benefits.includes(category)) add(body, 'span', category);
      }
      if (active.has(job.state)) add(body, 'span', 'Compact State').className = 'ptc-compact';
    }
    nav.replaceChildren();
    if (pages > 1) {
      const go = (title, number) => button(nav, title, () => update({ page: number }, true));
      go('Previous', page - 1).disabled = page === 1;
      for (const i of pageWindow(page, pages)) {
        if (i === '…') {
          add(nav, 'span', i).setAttribute('aria-hidden', 'true');
          continue;
        }
        const link = go(i, i);
        link.setAttribute('aria-label', `Page ${i}`);
        if (i === page) link.setAttribute('aria-current', 'page');
      }
      go('Next', page + 1).disabled = page === pages;
    }
    session?.ready();
  }
  function refreshTime() {
    if (!root.isConnected || !jobs) return;
    const draft = input.value;
    render('replaceState');
    if (cached) input.value = draft;
  }
  function restore() {
    if (!jobs || !root.isConnected) return;
    const url = new URL(session?.filterUrl() || location.href);
    if (session) {
      const params = url.searchParams;
      if (params.has('ptc_page')) params.set('page', params.get('ptc_page'));
      for (const key of Object.keys(groups)) {
        if (params.getAll(key).some(value => !options[key].includes(value) &&
          !(key === 'benefit' && value === legacyLoan) && !(key === 'setting' && value === 'Unspecified'))) return session.stop();
      }
      if ((params.has('state') && !states.has(params.get('state'))) ||
          (params.has('compact') && params.get('compact') !== '1') ||
          (params.has('proficiency') && params.get('proficiency') !== 'Skilled')) return session.stop();
    }
    filters = readFilters(url, options);
    render('replaceState');
  }
  find('form').onsubmit = event => {
    event.preventDefault();
    if (jobs) update({ q: input.value.trim() }, true);
  };
  if (session) {
    session.restore = restore;
    session.signal.addEventListener('abort', () => {
      generation++;
      clearTimeout(placementTimer);
    }, { once: true });
  } else window.addEventListener('popstate', restore);
  if (cached) {
    // Background tabs can suspend timers past publication and freshness deadlines.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshTime();
    }, listeners);
  }
  async function load() {
    clearTimeout(placementTimer);
    jobs = null;
    for (const node of [fields, chips, nav, list]) node.replaceChildren();
    status.textContent = 'Loading jobs…';
    find('details').hidden = input.disabled = find('form button').disabled = true;
    if (cached) {
      const token = ++generation;
      warning.hidden = true;
      snapshot = null;
      try {
        const manifest = await request('manifest');
        let source;
        try {
          source = await inventory(manifest);
          source.previous = manifest.previous;
        } catch {
          source = await inventory(manifest?.previous);
        }
        if (token === generation) install(source);
      } catch {
        if (token === generation) unavailable();
      }
      return;
    }
    try {
      // Consume the bootstrap request once. Refresh, retry and standalone previews fetch anew.
      const initial = root.ptcFeed;
      delete root.ptcFeed;
      const response = await (initial ?? fetch(feed, { credentials: 'omit', signal: AbortSignal.timeout(20000) }));
      if (!response?.ok) throw new Error('Inventory unavailable');
      jobs = parseFeed(await response.json());
    } catch {
      status.textContent = 'Unable to load jobs. Please try again.';
      button(list, 'Retry', load);
      return;
    }
    options = optionsFor(jobs);
    buildFields();
    find('details').hidden = input.disabled = find('form button').disabled = false;
    restore();
  }
  load();
})();
