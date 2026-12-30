const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const origin = 'https://www.ptcompactstates.com';
const assets = 'https://banner-map.vercel.app';
const backend = 'https://ptbackend-topaz.vercel.app';
const loader = 'jobboardly-job-search-loader.js';
const inventory = '1'.repeat(64), keywords = '2'.repeat(64);
const job = (title, setting = 'Outpatient', location = 'Hartford, CT', extra = {}) => ({
  title, links: { self: `${origin}/jobs/${title}` }, company: { location },
  categories: ['PT', 'Permanent', setting].map(name => ({ name })), ...extra
});
const ct = [
  ...Array.from({ length: 10 }, (_, i) => job(`Clinic${i}`)),
  job('Local', 'Skilled Nursing', undefined, { highlighted: true }),
  job('Pin', 'Outpatient', undefined, { sticky: true })
];
const nursing = [ct[10], job('South', 'Skilled Nursing', 'Austin, TX')];
const rows = [...ct, nursing[1]];
rows[0].categories.push({ name: 'Temp to Perm' });
const jobs = '/jobs', state = '/s/ct', setting = '/s/skilled-nursing';

function markup(route, members) {
  const filters = `<div class="boards-jobs-filters"><form action="/jobs" data-controller="job-filters" data-job-filters-async-value="true">
    <input name="q"><input name="place" value="${route === state ? 'Connecticut, United States' : route === '/s/ar' ? 'Arkansas, United States' : ''}">
    <button>Search</button></form></div>`;
  const list = `<div id="native-list">${members.map(({ title }) =>
    `<a href="/jobs/${title}">${title}</a>`).join('')}</div>`;
  const heading = '<h1>Find therapy jobs</h1>';
  const content = route === jobs ? `<section id="section-76329">${heading}<div class="job-board-main-grid">${filters}${list}</div></section>` :
    `<div class="col-span-3">${filters}</div><div class="col-span-9">
      <div class="rich-text">${heading}</div><div>${list}</div></div>`;
  return `<!doctype html><title>Original search</title><link rel="canonical" href="${origin}${route}">
    <script>
      history.replaceState({ turbo: {}, marker: 1 }, '', location.href);
      window.unwantedVisits = 0;
      addEventListener('popstate', e => {
        if (e.state?.turbo || document.querySelector('form[data-controller="job-filters"]')) window.unwantedVisits++;
      });
    </script><main id="main-content">${content}</main>
    <script src="${assets}/jobboardly-global.js"></script>`;
}

test('native job search enhancement', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'native-search-'));
  t.after(() => fs.rmSync(stage, { recursive: true, force: true }));
  execFileSync(process.execPath, [path.join(__dirname, '../scripts/build-search.mjs'), stage]);
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());

  async function open(t, route, { fail, slowParse, members = route === jobs ? rows : route === setting ? nursing : ct } = {}) {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const pathname = route.split('?')[0];
    t.after(() => page.close());
    page.setDefaultTimeout(4000);
    const calls = [];
    const data = new Map([
      [`${backend}/api/search-manifest`, { version: 1, benefitVersion: 2, validatedAt: Date.now(), count: rows.length,
        inventory: [inventory], keywords: [keywords], previous: null }],
      [`${backend}/api/search-index?id=${inventory}`, rows.map(row => ({ ...row, benefits: [] }))],
      [`${backend}/api/search-index?id=${keywords}`, rows.map(() => '')]
    ]);
    await page.context().route('**/*', async request => {
      const url = new URL(request.request().url());
      const name = url.pathname.slice(1);
      if (url.href === origin + route) {
        let body = markup(pathname, members);
        if (slowParse) {
          const script = body.slice(body.lastIndexOf('<script'));
          body = body.replace(script, '').replace('</a>', '</a>' + script + '<script src="/parser-pause.js"></script>');
        }
        return request.fulfill({ contentType: 'text/html; charset=utf-8', body });
      }
      if (name === 'parser-pause.js') {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        return request.fulfill({ contentType: 'text/javascript', body: '' });
      }
      if (url.href === `${backend}/contact-forms.js`) return request.fulfill({ contentType: 'text/javascript', body: '' });
      if (url.origin === assets) {
        const kind = /^job-search\.[a-f0-9]{20}\.(js|css)$/.exec(name)?.[1];
        if (kind || name === loader || name === 'jobboardly-global.js') {
          calls.push(kind || name);
          if (fail === name || (kind && fail === kind)) return request.abort();
          return request.fulfill({ path: path.join(stage, name) });
        }
      }
      if (data.has(url.href)) {
        calls.push('api');
        if (fail === 'keywords' && url.searchParams.get('id') === keywords) return request.abort();
        return request.fulfill({ status: fail === 'api' ? 503 : 200,
          headers: { 'access-control-allow-origin': '*' }, json: data.get(url.href) });
      }
      return request.abort();
    });
    await page.goto(origin + route, { waitUntil: 'networkidle' });
    assert.ok(calls.includes('jobboardly-global.js'));
    assert.equal(await page.title(), 'Original search');
    assert.equal(await page.locator('[rel=canonical]').getAttribute('href'), origin + pathname);
    assert.equal(await page.locator('main h1').count(), 1);
    assert.ok(await page.getByRole('heading', { name: 'Find therapy jobs' }).isVisible());
    const links = page.locator('#native-list a');
    assert.deepEqual(await links.evaluateAll(nodes => nodes.map(a => a.href)), members.map(row => row.links.self));
    const search = page.locator('[data-ptc-job-search]');
    const titles = () => search.locator('h3').allTextContents();
    async function fallback() {
      assert.ok(await page.locator('.boards-jobs-filters input[name=place]').isVisible());
      assert.ok(await links.first().isVisible());
      assert.equal(await search.locator('h3:visible').count(), 0);
    }
    return { page, calls, search, titles, fallback };
  }

  await t.test('waits for the complete native list before reconciliation', async t => {
    const { search } = await open(t, setting, { slowParse: true });
    assert.equal(await search.locator('h3:visible').count(), 2);
  });

  await t.test('/jobs: paid order and pagination history', async t => {
    const { page, calls, search, titles } = await open(t, jobs);
    assert.ok(calls.includes(loader));
    await search.getByText('13 jobs · Page 1 of 2').waitFor();
    const first = ['Pin', ...ct.slice(0, 9).map(row => row.title)];
    assert.deepEqual(await titles(), first);
    assert.equal(await search.locator('.ptc-placement').textContent(), 'Pinned');
    await search.getByRole('button', { name: 'Next' }).click();
    const second = ['Clinic9', 'Local', 'South'];
    assert.deepEqual(await titles(), second);
    assert.equal(await search.locator('.ptc-highlighted h3').textContent(), 'Local');
    assert.equal(new URL(page.url()).searchParams.get('ptc_page'), '2');
    await page.goBack();
    await search.getByText('13 jobs · Page 1 of 2').waitFor();
    assert.deepEqual(await titles(), first);
    await page.goForward();
    await search.getByText('13 jobs · Page 2 of 2').waitFor();
    assert.deepEqual(await titles(), second);
    assert.equal(await page.evaluate(() => window.unwantedVisits), 0);
    assert.equal(await page.evaluate(() => history.state.marker), 1);
  });

  for (const route of [state, setting]) {
    await t.test(`${route}: clear restores landing context`, async t => {
      const { page, search, titles } = await open(t, route);
      const expected = route === state ? ['Pin', ...ct.slice(0, 9).map(row => row.title)] : ['Local', 'South'];
      const summary = search.getByText(route === state ? '12 jobs · Page 1 of 2' : '2 jobs · Page 1 of 1');
      await summary.waitFor();
      assert.deepEqual(await titles(), expected);
      if (route === state) await search.locator('input[value="Skilled Nursing"]').check();
      else await search.locator('select').selectOption('CT');
      await search.getByText('1 job · Page 1 of 1').waitFor();
      assert.deepEqual(await titles(), ['Local']);
      await search.getByRole('button', { name: 'Clear all' }).click();
      await summary.waitFor();
      assert.deepEqual(await titles(), expected);
      assert.equal(new URL(page.url()).pathname, route);
    });
  }

  for (const route of [jobs, state]) for (const fail of [loader, 'css', 'js', 'api']) {
    await t.test(`${route}: native fallback on ${fail} failure`, async t => {
      const { calls, fallback } = await open(t, route, { fail });
      assert.ok(calls.includes(fail), `Expected ${fail} request`);
      await fallback();
    });
  }
  for (const route of ['/s/dc', '/s/ma', '/s/connecticut-pt-compact', '/s/ct?state=MA', '/jobs?salary_min=500', '/jobs?page=2', '/jobs/new', '/jobs/clinic/apply']) {
    await t.test(`${route}: excluded`, async t => {
      const { calls, fallback } = await open(t, route);
      assert.deepEqual(calls, ['jobboardly-global.js']);
      await fallback();
    });
  }
  for (const route of ['/s/temp-to-perm', '/jobs?category_id%5B%5D=19897&utm_source=organic']) {
    await t.test(`${route}: Temp to Perm without a redirect`, async t => {
      const { page, search, titles } = await open(t, route, { members: [ct[0]] });
      await search.getByText('1 job · Page 1 of 1').waitFor();
      assert.deepEqual(await titles(), ['Clinic0']);
      assert.ok(await search.locator('input[value="Temp to Perm"]').isChecked());
      assert.equal(page.url(), origin + route);
      if (route.startsWith('/jobs')) {
        await search.getByRole('button', { name: 'Clear all' }).click();
        assert.equal(page.url(), origin + '/jobs?utm_source=organic');
      }
    });
  }
  await t.test('keyword outage after handoff restores the native form and the typed keyword', async t => {
    const { page, search, fallback } = await open(t, jobs, { fail: 'keywords' });
    const keyword = search.getByRole('searchbox');
    await keyword.fill('therapy');
    await keyword.press('Enter');
    await page.locator('#native-list').waitFor();
    await fallback();
    assert.equal(await page.locator('.boards-jobs-filters form').getAttribute('data-controller'), 'job-filters');
    assert.equal(await page.locator('.boards-jobs-filters input[name=q]').inputValue(), 'therapy');
  });
  await t.test('Arkansas: a mismatched job must not activate the allowlisted route', async t => {
    const { calls, fallback } = await open(t, '/s/ar', { members: [ct[0]] });
    assert.ok(calls.includes('api'));
    await fallback();
  });
  await t.test('CT: same count but different membership stays native', async t => {
    const { calls, fallback } = await open(t, state, { members: [...ct.slice(0, -1), nursing[1]] });
    assert.ok(calls.includes('api'));
    await fallback();
  });
});
