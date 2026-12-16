const test = require('node:test');
const assert = require('node:assert/strict');
const { stateOf, active, normalize, parseFeed, optionsFor, matches, paginate, readFilters, writeFilters } = require('../job-search');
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
const pt = normalize(row);
const ptaRow = { ...row, company: { location: 'San Diego, CA' }, categories: [{ name: 'Physical Therapist Assistant (PTA)' }] };
const pta = normalize(ptaRow);
const unknown = normalize({ ...row, company: { location: 'Portland' } });
const options = optionsFor([pt, pta]);
const jobs = Array.from({ length: 23 }, (_, i) => i);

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
test('URL round trip with multiple selections', () => {
  const filters = { q: 'PT & rehab', profession: ['PT', 'PTA'], work: ['Per Diem'], setting: ['Home Health'], state: 'DC', compact: true, page: 3 };
  assert.deepEqual(readFilters(writeFilters(base, filters), options), filters);
});
test('preserve other params and hash when clearing', () => assert.equal(writeFilters(`${base}?q=a&ref=ad&page=4#top`, readFilters(base, options)), `${base}?ref=ad#top`));
test('ignore invalid options', () => assert.deepEqual(readFilters(`${base}?state=ZZ&profession=bad&compact=no&page=oops`, options), readFilters(base, options)));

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
  let calls = 0, assets = 0;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.href === 'https://banner.test/') return route.fulfill({ path: path.join(__dirname, '..', 'index.html') });
    if (url.href === `${origin}/`) return route.fulfill({ contentType: 'text/html', body: '<iframe width="1100" height="1000" src="https://banner.test/"></iframe>' });
    if (url.href === `${base}.json`) {
      calls++;
      return route.fulfill({ status: calls === 1 ? 503 : 200, headers: { 'Access-Control-Allow-Origin': '*' }, json: [detailed, ...Array(11).fill(row), ptaRow] });
    }
    if (url.origin === origin && route.request().isNavigationRequest() && url.pathname !== '/job-search-test-page.html') {
      const script = '<script defer src="/jobboardly-job-search-loader.js"></script>';
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>Search</title>${script}${script}<main data-controller="page"><h1>Find PT &amp; PTA Jobs</h1><div class="rich-text"><div data-ptc-job-search></div></div></main></html>` });
    }
    if (url.origin !== origin || !/^\/(job-search\.(css|js)|jobboardly-job-search-loader\.js|job-search-test-page\.html)$/.test(url.pathname)) return route.abort();
    if (url.pathname.startsWith('/job-search.')) assets++;
    return route.fulfill({ path: path.join(__dirname, '..', url.pathname) });
  });
  for (const path of ['/jobs', '/custom-job-search/extra', '/s/custom-job-search-old']) {
    await page.goto(origin + path);
    assert.equal(assets, 0);
  }
  await page.goto(`${origin}/custom-job-search`);
  await page.getByText('Retry').click();
  await page.getByText('13 jobs · Page 1 of 2').waitFor();
  assert.equal(assets, 2);
  assert.equal(calls, 2);
  for (const path of ['/custom-job-search/', '/s/custom-job-search', '/s/custom-job-search/']) {
    const before = calls;
    await page.goto(origin + path);
    await page.getByText('13 jobs · Page 1 of 2').waitFor();
    assert.equal(calls, before + 1);
  }
  assert.equal(await page.locator('article').count(), 10);
  assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1);
  assert.equal(await page.locator('.ptc-logo').first().innerText(), 'WC');
  assert.equal(await page.locator('.ptc-meta').innerText(), '$42.50–$55 hourly · Part-time · Posted Dec 13, 2026');
  assert.equal(await page.locator('.ptc-compact').count(), 10);
  for (const [selector, size] of [['article h3 a', '18px'], ['h2', '22px']]) {
    assert.equal(await page.locator(selector).first().evaluate(el => getComputedStyle(el).fontSize), size);
  }
  assert.ok(await page.getByLabel('Permanent (0)').isDisabled());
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
      await page.locator('summary').click();
      assert.ok(await page.locator('select').isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.locator('summary').click();
    }
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(violations.map(v => [v.id, v.nodes.map(n => n.target)]), []);
  }
  // Exercise top-level navigation from the cross-origin homepage embed.
  await page.setViewportSize({ width: 1280, height: 900 });
  const search = `${origin}/custom-job-search`;
  for (const [selector, query] of [
    ['[data-filter-intent="travel"]', '?work=Travel'],
    ['[data-filter-intent="home-health"]', '?setting=Home+Health'],
    ['.us-map a[data-state="TX"]', '?state=TX'],
    ['.map-fallback a', '']
  ]) {
    await page.goto(`${origin}/`);
    const link = page.frameLocator('iframe').locator(selector);
    await link.focus();
    await link.press('Enter');
    await page.waitForURL(search + query);
    for (const refresh of [false, true]) {
      if (refresh) await page.reload();
      await page.getByText(query ? '12 jobs · Page 1 of 2' : '13 jobs · Page 1 of 2').waitFor();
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
  await page.getByText('Clear all').click();
  assert.equal(page.url(), search);
  await page.goto(`${origin}/job-search-test-page.html`);
  await page.getByRole('searchbox').fill('no matches');
  await page.getByRole('searchbox').press('Enter');
  await page.getByText('No matching jobs').waitFor();
  assert.equal(await page.locator('.ptc-native').getAttribute('href'), base);
});
