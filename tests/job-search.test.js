const test = require('node:test');
const assert = require('node:assert/strict');
const { stateOf, active, normalize, parseFeed, optionsFor, matches, rankedResults, paginate, pageWindow, readFilters, writeFilters } = require('../job-search');
const base = 'https://www.ptcompactstates.com/jobs';
const row = {
  title: 'Clinical lead', company: { name: 'Well Clinic', location: 'Dallas, Texas, United States' },
  location: 'onsite', description: { plain: 'Acute Care practice' }, links: { self: `${base}/clinical-lead` },
  categories: ['Physical Therapist (PT)', 'Travel', 'Home Health'].map(name => ({ name }))
};
const detailed = { ...row, title: 'LongTitle'.repeat(18), company: { ...row.company, logo: 'https://cdn.jobboardly.com/missing' },
  arrangement: 'parttime', published_at: '2026-12-13T13:29:12-06:00',
  salary: { schedule: 'hourly', minimum: { cents: 4250, currency_iso: 'USD' }, maximum: { cents: 5500, currency_iso: 'USD' } } };
test('formats available listing metadata', () => {
  const job = normalize(detailed);
  assert.equal(job.salary, '$42.50–$55 hourly');
  assert.equal(job.employment, 'Part-time');
  assert.equal(job.posted, 'Dec 13, 2026');
  assert.equal(job.logo, detailed.company.logo);
});
test('does not invent metadata or use third-party logos', () => {
  const job = normalize({ ...row, published_at: 'invalid', company: { logo: 'https://example.org/logo' } });
  for (const key of ['salary', 'posted', 'employment', 'logo']) assert.equal(job[key], '');
});
const countryOnly = { ...row, company: { location: 'United States' } };
test('country-only imported job does not abort the 193-record feed or imply a state', () => {
  const rows = Array(193).fill(row);
  rows[80] = countryOnly;
  const parsed = parseFeed(rows);
  assert.equal(parsed.length, 193);
  assert.equal(parsed[80].location, 'United States');
  assert.equal(parsed[80].state, '');
  assert.ok(matches(parsed[80], {}));
  assert.ok(!matches(parsed[80], { state: 'TX' }));
  assert.ok(!matches(parsed[80], { compact: true }));
  for (const name of ['United States of America', 'US', 'USA', ' us ']) assert.equal(stateOf(name), '');
});
test('accepts listing URLs only on the two supported HTTPS hosts', () => {
  const listing = host => normalize({ ...row, links: { self: `https://${host}/jobs/clinical-lead` } });
  assert.ok(listing('ptcompactstates.com'));
  assert.ok(listing('www.ptcompactstates.com'));
  assert.equal(listing('ptcompactstates.com.example.org'), null);
  assert.equal(listing('preview.ptcompactstates.com'), null);
});
const pt = normalize(row);
const ptaRow = { ...row, company: { location: 'San Diego, CA' }, categories: [{ name: 'Physical Therapist Assistant (PTA)' }] };
const pta = normalize(ptaRow);
const unknown = normalize({ ...row, company: { location: 'Portland' } });
const options = optionsFor([pt, pta]);
const jobs = Array.from({ length: 23 }, (_, i) => i);

test('pins only matching listings before pagination and preserves feed order within groups', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ ...row, title: `Job ${i}`, highlighted: i === 8 }));
  const jobs = parseFeed([...rows, { ...ptaRow, sticky: true }, { ...row, sticky: true, title: 'Job A' },
    { ...row, sticky: true, highlighted: true, title: 'Job B' }, { ...row, sticky: true, title: 'Other' }]);
  const results = rankedResults(jobs, { state: 'TX', profession: ['PT'], q: 'job', compact: true, work: ['Travel'], setting: ['Home Health'] });
  assert.deepEqual(results.map(j => j.title), ['Job A', 'Job B', ...rows.map(j => j.title)]);
  assert.equal(paginate(results, 1).items[0].title, 'Job A');
  assert.equal(paginate(results, 2).items[0].highlighted, true);
  assert.deepEqual(rankedResults(jobs, { state: 'CA', profession: ['PTA'] }), [jobs[12]]);
  assert.equal(jobs[0].title, 'Job 0');
});

test('placement expires at the deadline and malformed expiry or non-boolean flags cannot promote', () => {
  const deadline = '2027-01-01T00:00:00-06:00';
  const jobs = parseFeed([row, ...[deadline, 'invalid'].map(expires_at => ({ ...row, expires_at, sticky: true, highlighted: true })),
    { ...row, sticky: 'false', highlighted: 1 }]);
  assert.equal(rankedResults(jobs, {}, Date.parse(deadline) - 1)[0], jobs[1]);
  const expired = rankedResults(jobs, {}, Date.parse(deadline));
  assert.equal(expired[0], jobs[0]);
  assert.ok(expired.every(job => !job.pinned && !job.highlighted));
});

test('normalizes JobBoardly structured data', () => {
  assert.deepEqual(pt.categories, ['PT', 'Travel', 'Home Health']);
  assert.equal(pt.state, 'TX');
  assert.equal(pt.url, row.links.self);
});
test('invalid JSON shape fails instead of reporting no jobs', () => assert.throws(() => parseFeed({ jobs: [] })));
test('valid empty array', () => assert.deepEqual(parseFeed([]), []));
test('bad entries do not break valid listings', () => assert.deepEqual(parseFeed([null, {}, row]), [pt]));
test('rejects unsafe job links', () => assert.throws(() => parseFeed([{ ...row, links: { self: 'javascript:alert(1)' } }])));
test('missing categories are allowed', () => assert.deepEqual(normalize({ ...row, categories: null }).categories, []));
test('legacy Unspecified URLs normalize to one Other selection alongside existing filters', () => {
  const url = `${base}?ref=guide&setting=Unspecified&setting=Other&setting=Inpatient&state=TX#jobs`;
  const filters = readFilters(url, options);
  assert.deepEqual(filters.setting, ['Inpatient', 'Other']);
  assert.equal(writeFilters(url, filters), `${base}?ref=guide&state=TX&setting=Inpatient&setting=Other#jobs`);
  assert.deepEqual(readFilters(`${base}?setting=Unspecified`, options).setting, ['Other']);
  assert.ok(!matches({ ...pt, categories: ['Other', 'Rehab'] }, { setting: ['Other'] }));
});
test('expanded setting deep links, derived Other and paid filtering agree', () => {
  for (const name of ['School-Based', 'Senior Living', 'Inpatient', 'Other']) {
    const categories = name === 'Other' ? [{ name: 'Travel' }] : [{ name }];
    const listing = normalize({ ...row, categories, sticky: true });
    const filters = readFilters(writeFilters(base, { setting: [name] }), options);
    assert.deepEqual(filters.setting, [name]);
    assert.deepEqual(rankedResults([pt, listing], filters), [listing]);
    assert.equal(matches(listing, { setting: ['Other'] }), name === 'Other');
  }
});
test('additional profession comes from an actual category', () => assert.deepEqual(optionsFor([{ categories: ['Occupational Therapist (OT)', 'Travel'] }]).profession, ['PT', 'PTA', 'Occupational Therapist (OT)']));
for (const [name, job, filters, expected] of [
  ['case-insensitive title', pt, { q: ' CLINICAL ' }, true],
  ['employer keyword', pt, { q: 'well clinic' }, true],
  ['description keyword', pt, { q: 'acute' }, true],
  ['missing keyword', pta, { q: 'unknown' }, false],
  ['PT excludes PTA', pta, { profession: ['PT'] }, false],
  ['PTA match', pta, { profession: ['PTA'] }, true],
  ['state match', pt, { state: 'TX' }, true],
  ['other state', pt, { state: 'CA' }, false],
  ['ambiguous unrestricted', unknown, {}, true],
  ['ambiguous state excluded', unknown, { state: 'OR' }, false],
  ['ambiguous Compact excluded', unknown, { compact: true }, false],
  ['active Compact', pt, { compact: true }, true],
  ['nonmember', pta, { compact: true }, false],
  ['Travel category', pt, { work: ['Travel'] }, true],
  ['no missing work category match', pt, { work: ['Permanent'] }, false],
  ['setting match', pt, { setting: ['Home Health'] }, true],
  ['description cannot create category', pt, { setting: ['Acute Care'] }, false],
  ['OR within group', pta, { profession: ['PT', 'PTA'] }, true],
  ['AND across groups', pt, { profession: ['PT'], work: ['Travel'], setting: ['Home Health'], compact: true, q: 'lead', state: 'TX' }, true],
  ['one failed filter excludes', pt, { work: ['Travel'], state: 'CA' }, false]
]) test(name, () => assert.equal(matches(job, filters), expected));
for (const [location, expected] of [
  ['Tennessee, United States', 'TN'], ['Washington, DC 20001', 'DC'], ['Portland, OR', 'OR'],
  ['Seattle, Washington, USA', 'WA'], ['Washington', ''], ['Toronto, ON, Canada', ''],
  ['Washington, United States', ''], ['tx, ca', ''], ['New York, NY', 'NY'], ['TX, CA', ''], ['Austin, TX / Denver, CO', ''], ['Remote', ''], [null, '']
]) test(`geography: ${location}`, () => assert.equal(stateOf(location), expected));
test('issuing jurisdictions exclude enacted-only states', () => {
  assert.equal(active.size, 38);
  for (const code of ['ME', 'MI', 'RI']) assert.ok(!active.has(code));
});
test('first page', () => assert.deepEqual(paginate(jobs, 1).items, jobs.slice(0, 10)));
test('last partial page and clamp', () => assert.deepEqual(paginate(jobs, 50), { page: 3, pages: 3, items: [20, 21, 22] }));
test('invalid page', () => assert.equal(paginate(jobs, -1).page, 1));
test('empty page', () => assert.deepEqual(paginate([], 3).items, []));
test('pagination shows all small pages and only marks actual gaps', () => {
  assert.deepEqual(pageWindow(4, 7), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(pageWindow(1, 8), [1, 2, 3, 4, 5, 6, '…', 8]);
  assert.deepEqual(pageWindow(8, 8), [1, '…', 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(pageWindow(1000, 2000), [1, '…', 998, 999, 1000, 1001, 1002, '…', 2000]);
});
test('large page windows retain the current page and endpoints with seven unique numbers', () => {
  for (let page = 1; page <= 2000; page++) {
    const numbers = pageWindow(page, 2000).filter(Number.isInteger);
    assert.equal(numbers.length, 7);
    assert.equal(numbers[0], 1);
    assert.equal(numbers.at(-1), 2000);
    assert.ok(numbers.includes(page));
    assert.ok(numbers.slice(1).every((n, i) => n > numbers[i]));
  }
});
test('MA deep link filters by region, not matching letters elsewhere', () => {
  const filters = readFilters(`${base}?state=MA`, options);
  const locations = ['Watertown, Massachusetts, United States', 'Boston, MA', 'Madison, TN', 'Omaha, NE'];
  const results = locations.map(location => normalize({ ...row, company: { location } })).filter(job => matches(job, filters));
  assert.deepEqual(results.map(job => job.location), locations.slice(0, 2));
});
test('URL round trip with multiple selections', () => {
  const filters = { q: 'PT & rehab', profession: ['PT', 'PTA'], work: ['Per Diem', 'Skilled'], setting: ['Home Health'], benefit: ['Student Loan Assistance', 'Sign-On Bonuses'], state: 'DC', compact: true, page: 3 };
  assert.deepEqual(readFilters(writeFilters(base, filters), options), filters);
});
test('preserve other params and hash when clearing', () => assert.equal(writeFilters(`${base}?q=a&ref=ad&page=4#top`, readFilters(base, options)), `${base}?ref=ad#top`));
test('ignore invalid options', () => assert.deepEqual(readFilters(`${base}?state=ZZ&profession=bad&compact=no&page=oops`, options), readFilters(base, options)));

function buildSearch(t, direct = false) {
  const fs = require('node:fs');
  const path = require('node:path');
  const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ptc-search-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  require('node:child_process').execFileSync(process.execPath, [path.resolve(__dirname, '../scripts/build-search.mjs'), out]);
  if (direct) {
    const file = path.join(out, 'jobboardly-job-search-loader.js');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('const USE_CACHE = true;', 'const USE_CACHE = false;'));
  }
  return out;
}

test('built loader references content hashes for both assets and preserves the homepage', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const out = buildSearch(t);
  const loader = fs.readFileSync(path.join(out, 'jobboardly-job-search-loader.js'), 'utf8');
  for (const ext of ['js', 'css']) {
    const bytes = fs.readFileSync(path.join(out, `job-search.${ext}`));
    if (ext === 'js') assert.ok(bytes.toString().includes(String(require('../scripts/job-categorization/benefits.cjs'))));
    const hash = require('node:crypto').createHash('sha256').update(bytes).digest('hex').slice(0, 20);
    const asset = `job-search.${hash}.${ext}`;
    assert.ok(loader.includes(`'${asset}'`));
    assert.deepEqual(fs.readFileSync(path.join(out, asset)), bytes);
  }
  assert.deepEqual(fs.readFileSync(path.join(out, 'index.html')), fs.readFileSync(path.resolve(__dirname, '../index.html')));
});

// Playwright routing disables the HTTP cache, so exercise real conditional GETs on loopback.
test('warm feed revalidation serves the cached inventory after a wire 304', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const fs = require('node:fs');
  const path = require('node:path');
  const out = buildSearch(t, true);
  const statuses = [];
  const server = require('node:http').createServer((req, res) => {
    if (req.url === '/custom-job-search') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end('<div data-ptc-job-search></div><script src="/jobboardly-job-search-loader.js"></script>');
    }
    if (req.url === '/jobs.json') {
      const status = req.headers['if-none-match'] === '"inventory"' ? 304 : 200;
      statuses.push(status);
      res.writeHead(status, { 'Content-Type': 'application/json', ETag: '"inventory"', 'Cache-Control': 'private, max-age=0, must-revalidate' });
      return res.end(status === 200 ? JSON.stringify([countryOnly, row]) : undefined);
    }
    if (!/^\/job[a-z0-9.-]+\.(js|css)$/.test(req.url)) return res.writeHead(404).end();
    res.setHeader('Content-Type', req.url.endsWith('.js') ? 'text/javascript' : 'text/css');
    res.end(fs.readFileSync(path.join(out, req.url)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.fetch = (url, options) => fetch(new URL(url).pathname, options);
  });
  for (const status of [200, 304]) {
    await page.goto(`http://127.0.0.1:${server.address().port}/custom-job-search`);
    await page.getByText('2 jobs · Page 1 of 1').waitFor({ timeout: 5000 });
    assert.equal(statuses.at(-1), status);
  }
  assert.deepEqual(statuses, [200, 304]);
});

// Optional Chromium check: intercept both the host page and feed, never touch production.
test('responsive UI, loader isolation, accessibility, retry and browser history', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const { AxeBuilder } = require('@axe-core/playwright');
  const path = require('node:path');
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const origin = new URL(base).origin;
  const out = buildSearch(t, true);
  const cdn = 'https://banner-map.vercel.app';
  const apex = 'https://ptcompactstates.com';
  let calls = 0, assets = 0;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.feedCalls = [];
    window.fetch = (url, options) => {
      if (String(url).endsWith('/jobs.json')) {
        window.feedCalls.push([options.credentials, !!options.signal, !!document.querySelector('[data-ready]')]);
      }
      return fetch(url, options);
    };
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.href === 'https://banner.test/') return route.fulfill({ path: path.join(__dirname, '..', 'index.html') });
    if (url.href === `${origin}/`) return route.fulfill({ contentType: 'text/html', body: '<iframe width="1100" height="1000" src="https://banner.test/"></iframe>' });
    if (url.href === `${base}.json`) {
      calls++;
      return route.fulfill({ status: calls === 1 ? 503 : 200, headers: { 'Access-Control-Allow-Origin': '*' }, json: [{ ...row, highlighted: true, arrangement: 'fulltime', categories: [...row.categories, 'Contract', 'Skilled'] }, ...Array(10).fill(row), { ...detailed, sticky: true, highlighted: true, description: { plain: 'Acute Care practice. New grads welcome.' } }, ptaRow] });
    }
    if ([origin, apex].includes(url.origin) && route.request().isNavigationRequest() && url.pathname !== '/job-search-test-page.html') {
      const script = `<script defer src="${cdn}/jobboardly-job-search-loader.js"></script>`;
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>Search</title>${script}${script}<main data-controller="page"><h1>Find PT &amp; PTA Jobs</h1><div class="rich-text"><div data-ptc-job-search></div></div></main></html>` });
    }
    if (![origin, cdn].includes(url.origin) || !/^\/(job-search\.(?:[a-f0-9]{20}\.)?(css|js)|jobboardly-job-search-loader\.js|job-search-test-page\.html)$/.test(url.pathname)) return route.abort();
    if (url.pathname.startsWith('/job-search.')) assets++;
    return route.fulfill({ path: path.join(out, url.pathname) });
  });
  for (const path of ['/jobs', '/custom-job-search/extra', '/s/custom-job-search-old']) {
    await page.goto(origin + path);
    assert.equal(assets, 0);
  }
  await page.goto(`${origin}/custom-job-search`);
  await page.getByText('Retry').waitFor();
  assert.equal(await page.locator('.ptc-native').getAttribute('href'), base);
  await page.getByText('Retry').click();
  await page.getByText('13 jobs · Page 1 of 2').waitFor();
  assert.equal(assets, 2);
  assert.equal(calls, 2);
  assert.deepEqual(await page.evaluate(() => window.feedCalls), [['omit', true, false], ['omit', true, true]]);
  for (const path of ['/custom-job-search/', '/s/custom-job-search', '/s/custom-job-search/']) {
    const before = calls;
    await page.goto(origin + path);
    await page.getByText('13 jobs · Page 1 of 2').waitFor();
    assert.equal(calls, before + 1);
  }
  assert.equal(await page.locator('article').count(), 10);
  assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1);
  assert.equal(await page.locator('.ptc-logo').first().innerText(), 'WC');
  assert.deepEqual(await page.locator('article.ptc-highlighted .ptc-placement').allTextContents(), ['Pinned', 'Promoted']);
  assert.equal(await page.locator('article').first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 249, 230)');
  assert.deepEqual(await page.locator('.ptc-meta').allTextContents(), ['$42.50–$55 hourly · Part-time · Posted Dec 13, 2026', 'Full-time']);
  for (const tag of ['Part Time', 'Full Time', 'Contract', 'Skilled']) {
    assert.equal(await page.locator('article').getByText(tag, { exact: true }).count(), 1);
  }
  assert.equal(await page.locator('.ptc-compact').count(), 10);
  for (const [selector, size] of [['article h3 a', '18px'], ['h2', '22px']]) {
    assert.equal(await page.locator(selector).first().evaluate(el => getComputedStyle(el).fontSize), size);
  }
  assert.equal(await page.locator('legend', { hasText: 'Proficiency' }).count(), 0);
  for (const [label, group] of [['Skilled', 'Work arrangement'], ['Skilled Nursing', 'Practice setting']]) {
    const box = page.locator(`input[value="${label}"]`);
    assert.equal(await box.evaluate(el => el.closest('fieldset').querySelector('legend').textContent), group);
    assert.equal(await box.getAttribute('type'), 'checkbox');
  }
  assert.ok(await page.getByLabel('Permanent (0)').isDisabled());
  assert.ok(await page.getByLabel('Other (1)').isEnabled());
  assert.ok(await page.getByLabel('School-Based (0)').isDisabled());
  const title = page.locator('article h3 a').first();
  const decoration = () => title.evaluate(el => getComputedStyle(el).textDecorationLine);
  assert.equal(await decoration(), 'none');
  await title.hover();
  assert.equal(await decoration(), 'underline');
  const next = page.getByText('Next');
  await next.hover();
  await page.waitForFunction(() => {
    const style = getComputedStyle(document.querySelector('nav button:last-child'));
    return style.backgroundColor === 'rgb(234, 184, 40)' && style.color === 'rgb(27, 57, 126)';
  });
  await next.click();
  assert.equal(await page.locator('article').count(), 3);
  assert.equal(await page.locator('.ptc-compact').count(), 2);
  await page.waitForFunction(() => document.activeElement.matches('h2') && document.activeElement.getBoundingClientRect().top >= 0);
  await page.getByLabel('PTA (1)').check();
  assert.equal(await page.locator('.ptc-placement').count(), 0);
  assert.equal(await page.locator('article').count(), 1);
  await page.goBack();
  await page.getByText('13 jobs · Page 2 of 2').waitFor();
  await page.goForward();
  await page.getByText('1 job · Page 1 of 1').waitFor();
  await page.getByText('Clear all').click();
  for (const width of [1440, 768, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForFunction(wide => document.querySelector('details').open === wide, width > 760);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width <= 375) {
      assert.equal(await page.locator('summary').innerText(), 'Refine your job search');
      await page.locator('summary').click();
      assert.ok(await page.locator('select').isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.locator('summary').click();
    }
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(violations.map(v => [v.id, v.nodes.map(n => n.target)]), []);
  }
  await page.goto(`${origin}/custom-job-search?setting=Unspecified`);
  await page.getByText('1 job · Page 1 of 1').waitFor();
  assert.ok(await page.getByLabel('Other (1)').isChecked());
  assert.equal(page.url(), `${origin}/custom-job-search?setting=Other`);
  // A rejected bootstrap request must surface Retry, not trigger an automatic second fetch.
  await page.route(`${base}.json`, route => route.abort(), { times: 1 });
  await page.goto(`${origin}/custom-job-search`);
  await page.getByText('Retry').waitFor();
  assert.deepEqual(await page.evaluate(() => window.feedCalls), [['omit', true, false]]);
  await page.getByText('Retry').click();
  await page.getByText('13 jobs · Page 1 of 2').waitFor();
  assert.deepEqual(errors, []);
  // Exercise top-level navigation from the cross-origin homepage embed.
  await page.setViewportSize({ width: 1280, height: 900 });
  const search = `${origin}/custom-job-search`;
  for (const [selector, query] of [
    ['[data-filter-intent="travel"]', '?work=Travel'],
    ['[data-filter-intent="part-time"]', '?work=Part+Time'],
    ['[data-filter-intent="full-time"]', '?work=Full+Time'],
    ['[data-filter-intent="contract"]', '?work=Contract'],
    ['[data-filter-intent="new-grad"]', '?benefit=New+Grad'],
    ['[data-filter-intent="home-health"]', '?setting=Home+Health'],
    ['.us-map a[data-state="TX"]', '?state=TX'],
    ['.map-fallback a', '']
  ]) {
    const before = calls;
    await page.goto(`${origin}/`);
    const frame = page.frameLocator('iframe');
    const link = frame.locator(selector);
    if (query === '?state=TX') {
      const status = frame.locator('.map-status');
      // Cancel only after the map's listener runs, so the status can be inspected before leaving.
      const activate = ctrlKey => link.evaluate((el, ctrlKey) => {
        document.addEventListener('click', e => e.preventDefault(), { once: true });
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey }));
      }, ctrlKey);
      await activate(true);
      assert.equal(await status.textContent(), '');
      await activate(false);
      assert.equal(await status.innerText(), 'Loading Texas jobs…');
      await link.evaluate(() => window.dispatchEvent(new Event('pageshow')));
      assert.equal(await status.textContent(), '');
    }
    assert.equal(calls, before);
    await link.focus();
    await link.press('Enter');
    await page.waitForURL(search + query);
    for (const refresh of [false, true]) {
      if (refresh) await page.reload();
      const expected = ['?work=Part+Time', '?work=Full+Time', '?work=Contract', '?benefit=New+Grad'].includes(query) ? '1 job · Page 1 of 1' : query ? '12 jobs · Page 1 of 2' : '13 jobs · Page 1 of 2';
      await page.getByText(expected).waitFor();
      assert.equal(page.url(), search + query);
      if (query === '?state=TX') assert.equal(await page.locator('select').inputValue(), 'TX');
      else if (query) assert.ok(await page.locator('input:checked').first().isChecked());
    }
  }
  await page.goto(search + '?work=Per+Diem');
  await page.getByText('No matching jobs').waitFor();
  await page.getByRole('button', { name: 'Remove Per Diem' }).click();
  await page.getByLabel('Travel (12)').check();
  await page.locator('select').selectOption('TX');
  await page.getByLabel('Home Health (12)').check();
  await page.reload();
  await page.getByText('12 jobs · Page 1 of 2').waitFor();
  assert.equal(await page.locator('input:checked').count(), 2);
  assert.equal(await page.locator('select').inputValue(), 'TX');
  assert.equal(await page.locator('.ptc-native').getAttribute('href'), '/custom-job-search?state=TX');
  await page.getByText('Clear all').click();
  assert.equal(await page.locator('.ptc-native').getAttribute('href'), '/custom-job-search');
  assert.equal(page.url(), search);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 });
    for (const state of ['', '?state=TX']) {
      await page.goto(search + (state ? state + '&' : '?') + 'work=Travel&page=2');
      await page.getByText('12 jobs · Page 2 of 2').waitFor();
      await page.locator('.ptc-native').click();
      await page.waitForURL(search + state);
      await page.getByText(state ? '12 jobs · Page 1 of 2' : '13 jobs · Page 1 of 2').waitFor();
    }
  }
  await page.route(`${base}.json`, route => route.fulfill({ json: [...Array(201).fill(row), ptaRow] }));
  await page.goto(search + '?ref=ad&state=TX&work=Travel&page=10#jobs');
  await page.getByText('201 jobs · Page 10 of 21').waitFor();
  const nav = page.locator('nav');
  assert.equal(await nav.locator('button').count(), 9);
  assert.equal(await nav.locator('span[aria-hidden=true]').count(), 2);
  assert.equal(await nav.locator('[aria-current=page]').innerText(), '10');
  await nav.getByLabel('Page 21', { exact: true }).click();
  assert.equal(page.url(), search + '?ref=ad&state=TX&page=21&work=Travel#jobs');
  assert.ok(await nav.getByText('Next').isDisabled());
  await nav.getByText('Previous').click();
  await page.goBack();
  await page.getByText('201 jobs · Page 21 of 21').waitFor();
  await page.goForward();
  await page.getByText('201 jobs · Page 20 of 21').waitFor();
  await nav.getByLabel('Page 1', { exact: true }).click();
  assert.ok(await nav.getByText('Previous').isDisabled());
  assert.equal(page.url(), search + '?ref=ad&state=TX&work=Travel#jobs');
  let apexCalls = 0;
  await page.route(`${apex}/jobs.json`, route => route.fulfill({ status: ++apexCalls === 1 ? 503 : 200, json: [countryOnly] }));
  await page.goto(`${apex}/custom-job-search`);
  await page.getByText('Retry').click();
  await page.getByText('1 job · Page 1 of 1').waitFor();
  assert.equal(apexCalls, 2);
  assert.deepEqual(await page.evaluate(() => window.feedCalls), [['omit', true, false], ['omit', true, true]]);
  await page.unroute(`${base}.json`);
  const beforePreview = calls;
  await page.goto(`${cdn}/job-search-test-page.html`);
  await page.getByText('13 jobs · Page 1 of 2').waitFor();
  assert.equal(calls, beforePreview + 1);
  await page.getByRole('searchbox').fill('no matches');
  await page.getByRole('searchbox').press('Enter');
  await page.getByText('No matching jobs').waitFor();
  assert.equal(await page.locator('.ptc-native').getAttribute('href'), '/custom-job-search');
  assert.equal(await page.locator('.ptc-native').innerText(), 'Browse all jobs on PTCompactStates.com');
});

test('part-time and benefit search combine with existing facets without changing categories', () => {
  const job = normalize({ ...detailed, title: row.title, description: { plain: 'We offer a signing bonus and relocation assistance.' } });
  assert.deepEqual(job.categories, ['PT', 'Travel', 'Home Health']);
  assert.deepEqual(job.benefits, ['Relocation Assistance', 'Sign-On Bonuses']);
  const filters = readFilters(`${base}?work=Part+Time&benefit=Sign-On+Bonuses&state=TX&setting=Home+Health&q=lead`, options);
  assert.deepEqual(filters.work, ['Part Time']);
  assert.ok(matches(job, filters));
  assert.ok(!matches(job, { ...filters, benefit: ['Student Loan Assistance'] }));
  assert.ok(matches(job, { ...filters, benefit: ['Student Loan Assistance', 'Relocation Assistance'] }));
  assert.ok(!matches(normalize({ ...row, title: 'Not part time', arrangement: 'fulltime' }), { work: ['Part Time'] }));
  assert.ok(matches(normalize({ ...row, categories: [{name:'Part-Time'}] }), { work: ['Part Time'] }));
  assert.ok(options.work.includes('Permanent') && options.work.includes('Temp to Perm'));
});

test('native benefits union with cached detections only under Other Considerations', () => {
  const categories = [{ name: 'Sign-On Bonuses' }, { name: 'Relocation Assistance' }];
  const job = normalize({ ...row, categories, benefits: ['Sign-On Bonuses', 'Student Loan Forgiveness', 'Sign-On Bonuses'] });
  const options = optionsFor([job]);
  assert.deepEqual(job.benefits, ['Student Loan Assistance', 'Relocation Assistance', 'Sign-On Bonuses']);
  for (const name of job.benefits) {
    assert.deepEqual(Object.keys(options).filter(key => options[key].includes(name)), ['benefit']);
    assert.ok(matches(job, { benefit: [name], state: 'TX', setting: ['Other'] }));
  }
  assert.deepEqual(normalize({ ...row, categories, description: { plain: 'Sign-on bonus available. PSLF eligible.' } }).benefits, job.benefits);
});

test('loan links canonicalize once and preserve combined filters, page and tracking', () => {
  const href = `${base}?benefit=Student+Loan+Forgiveness&benefit=Student+Loan+Assistance&benefit=New+Grad&state=TX&work=Travel&page=2&ref=mail#results`;
  const filters = readFilters(href, options);
  assert.deepEqual(filters.benefit, ['Student Loan Assistance', 'New Grad']);
  const url = new URL(writeFilters(href, filters));
  assert.deepEqual(url.searchParams.getAll('benefit'), filters.benefit);
  for (const [key, value] of Object.entries({ state: 'TX', work: 'Travel', page: '2', ref: 'mail' })) assert.equal(url.searchParams.get(key), value);
  assert.equal(url.hash, '#results');
  const old = normalize({ ...row, categories: [{ name: 'Student Loan Forgiveness' }], benefits: [] });
  assert.deepEqual(old.categories, ['Student Loan Assistance']);
  assert.deepEqual(old.benefits, ['Student Loan Assistance']);
});

test('New Grad combines with state and work while respecting eligibility conflicts', () => {
  const filters = readFilters(`${base}?benefit=New+Grad&state=TX&work=Travel`, options);
  const grad = normalize({ ...row, description: { plain: 'New graduates are welcome.' } });
  assert.ok(matches(grad, filters));
  assert.ok(!matches(grad, { ...filters, state: 'CA' }));
  assert.ok(!matches(grad, { ...filters, work: ['Permanent'] }));
  const tagged = { ...row, categories: [...row.categories, { name: 'New Grad' }] };
  assert.ok(matches(normalize(tagged), filters));
  assert.ok(!matches(normalize({ ...tagged, benefits: [] }), filters));
  assert.ok(!matches(normalize({ ...tagged, description: { plain: 'Prior experience is required.' } }), filters));
});

test('assigned facets coexist with native work and do not imply a practice setting', () => {
  const job = normalize({ ...row, arrangement: 'contract', categories: ['Full-Time', 'Skilled', 'Temp to Perm'] });
  for (const value of ['Full Time', 'Contract']) assert.ok(matches(job, { work: [value] }));
  assert.ok(matches(job, { work: ['Skilled'], setting: ['Other'] }));
  assert.ok(job.categories.includes('Temp to Perm'));
  assert.deepEqual(readFilters(base + '?work=Temp+to+Perm', options).work, ['Temp to Perm']);
  const nursing = normalize({ ...row, categories: ['Skilled Nursing'], description: { plain: 'Skilled therapist' } });
  assert.ok(!matches(nursing, { work: ['Skilled'] }));
});

test('Skilled coexists with each work arrangement and Skilled Nursing', () => {
  for (const value of ['Full Time', 'Part Time', 'Contract', 'Travel', 'Per Diem', 'Permanent', 'Temp to Perm']) {
    const job = normalize({ ...row, categories: [value, 'Skilled', 'Skilled Nursing'] });
    assert.ok(matches(job, { work: [value] }));
    assert.ok(matches(job, { work: ['Skilled'], setting: ['Skilled Nursing'] }));
    assert.deepEqual(readFilters(writeFilters(base, { work: [value, 'Skilled'] }), options).work, [value, 'Skilled']);
  }
});

test('old Skilled links migrate to work once and stay cleared', () => {
  const url = base + '?proficiency=Skilled&work=Travel&ref=shared';
  const filters = readFilters(url, options);
  assert.deepEqual(filters.work, ['Travel', 'Skilled']);
  assert.equal(writeFilters(url, filters), base + '?ref=shared&work=Travel&work=Skilled');
  assert.deepEqual(readFilters(writeFilters(url, { ...filters, work: [] }), options).work, []);
});
