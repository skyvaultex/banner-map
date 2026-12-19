const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const origin = 'https://www.ptcompactstates.com';
const api = 'https://ptbackend-topaz.vercel.app/api/search-';
const loaderName = 'jobboardly-job-search-loader.js';
const loader = fs.readFileSync(path.join(__dirname, '..', loaderName), 'utf8');
const now = Date.UTC(2026, 11, 19);
const id = n => String(n).repeat(64);
const job = (title, categories = ['PT', 'Travel'], location = 'Austin, TX', extra = {}) => ({
  title, links: { self: `${origin}/jobs/${title}` }, company: { location },
  categories: categories.map(name => ({ name })), ...extra
});
const regular = Array.from({ length: 10 }, (_, i) => job(`Clinic${i}`, ['PT', 'Permanent', 'Outpatient']));
const rows = [
  job('West', undefined, 'Oakland, CA'), job('North', undefined, 'Denver, CO'),
  job('Assistant', ['PTA', 'Travel']), job('Local', undefined, undefined, { highlighted: true }),
  ...regular, job('FirstPin', ['PT', 'Travel', 'Other', 'Home Health'], undefined, { sticky: true }),
  job('SecondPin', ['PT', 'Permanent'], undefined, { sticky: true })
];
const descriptions = rows.map(row => ['Local', 'North'].includes(row.title) ? 'Vestibular therapy' : '');
const manifest = { version: 1, validatedAt: now, count: rows.length, inventory: [id(1)], keywords: [id(2)], previous: null };
const previous = { ...manifest, count: 1, inventory: [id(3)], keywords: [id(4)] };

test('preproduction search loader', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());
  assert.match(loader, /const USE_CACHE = false;/);

  async function open(t, { cached = true, query = '', artifacts = {} } = {}) {
    const page = await browser.newPage();
    t.after(() => page.close());
    page.setDefaultTimeout(4000);
    await page.clock.install({ time: now - 1000 });
    await page.clock.pauseAt(now);
    const calls = [];
    const data = { manifest, 1: rows, 2: descriptions, 3: [job('Backup')], 4: ['Vestibular'],
      feed: rows.map((row, i) => ({ ...row, description: { plain: descriptions[i] } })), ...artifacts };
    await page.route('**/*', route => {
      const url = route.request().url();
      if (route.request().isNavigationRequest()) return route.fulfill({ contentType: 'text/html; charset=utf-8',
        body: `<div data-ptc-job-search></div><script src="/${loaderName}"></script>` });
      if (url === `${origin}/${loaderName}`) return route.fulfill({ contentType: 'text/javascript',
        body: cached ? loader.replace('const USE_CACHE = false;', 'const USE_CACHE = true;') : loader });
      if (url === `${origin}/job-search.js` || url === `${origin}/job-search.css`) {
        return route.fulfill({ path: path.join(__dirname, '..', path.basename(url)) });
      }
      const key = url === `${origin}/jobs.json` ? 'feed' : url === `${api}manifest` ? 'manifest' :
        ['1', '2', '3', '4'].find(n => url === `${api}index?id=${id(n)}`);
      if (!key) return route.abort();
      calls.push(key);
      return data[key] == null ? route.fulfill({ status: 404 }) : route.fulfill({ json: data[key] });
    });
    await page.goto(`${origin}/custom-job-search${query}`);
    const titles = () => page.locator('h3').allTextContents();
    const check = value => page.locator(`input[value="${value}"]`).check();
    return { page, calls, titles, check };
  }

  for (const cached of [false, true]) {
    const mode = cached ? 'cache' : 'feed';
    const initial = cached ? ['manifest', '1'] : ['feed'];
    await t.test(`${mode}: paid order across pages, all filters and description search`, async t => {
      const { page, calls, titles, check } = await open(t, { cached });
      await page.getByText('16 jobs · Page 1 of 2').waitFor();
      const ordered = ['FirstPin', 'SecondPin', ...rows.slice(0, -2).map(row => row.title)];
      assert.deepEqual(await titles(), ordered.slice(0, 10));
      assert.deepEqual(await page.locator('.ptc-placement').allTextContents(), ['Pinned', 'Pinned', 'Promoted']);
      assert.equal(await page.locator('.ptc-highlighted h3').textContent(), 'Local');
      await page.getByRole('button', { name: 'Next' }).click();
      assert.deepEqual(await titles(), ordered.slice(10));
      assert.equal(new URL(page.url()).searchParams.get('page'), '2');
      await check('Compact Jobs Only');
      assert.ok(!new URL(page.url()).searchParams.has('page'));
      assert.ok(!(await titles()).includes('West'));
      await page.locator('select').selectOption('TX');
      await check('PT');
      await check('Travel');
      assert.deepEqual(await titles(), ['FirstPin', 'Local']);
      await check('Other');
      assert.deepEqual(await titles(), ['Local']);
      assert.deepEqual(calls, initial);
      await check('PTA');
      assert.deepEqual(await titles(), ['Assistant', 'Local']);
      const input = page.locator('input[type=search]');
      await input.fill('VESTIBULAR');
      await input.press('Enter');
      await page.getByText('1 job · Page 1 of 1').waitFor();
      assert.deepEqual(await titles(), ['Local']);
      assert.deepEqual(calls, cached ? [...initial, '2'] : initial);
    });

    await t.test(`${mode}: legacy setting canonicalizes without dropping other selections`, async t => {
      const { page, titles, calls } = await open(t, { cached,
        query: '?state=TX&profession=PT&work=Travel&setting=Unspecified&setting=Other&setting=Home+Health' });
      await page.getByText('2 jobs · Page 1 of 1').waitFor();
      assert.deepEqual(await titles(), ['FirstPin', 'Local']);
      assert.deepEqual(new URL(page.url()).searchParams.getAll('setting'), ['Home Health', 'Other']);
      assert.ok(await page.locator('input[value="Other"]').isChecked());
      assert.deepEqual(calls, initial);
    });
  }

  for (const [name, broken, expected] of [
    ['missing inventory', { 1: null }, ['manifest', '1', '3', '4']],
    ['invalid descriptions', { 2: descriptions.map(() => 42) }, ['manifest', '1', '2', '3', '4']]
  ]) {
    await t.test(`${name}: switch to complete previous snapshot and clamp page`, async t => {
      const { page, calls, titles } = await open(t, { query: '?q=vestibular&page=2',
        artifacts: { manifest: { ...manifest, previous }, ...broken } });
      await page.getByText('Backup', { exact: true }).waitFor();
      assert.deepEqual(await titles(), ['Backup']);
      assert.equal(new URL(page.url()).search, '?q=vestibular');
      assert.deepEqual(calls, expected);
    });
  }

  for (const [name, artifacts, expected] of [
    ['missing manifest', { manifest: null }, ['manifest']],
    ['invalid ID', { manifest: { ...manifest, inventory: ['bad'] } }, ['manifest']],
    ['incomplete inventory', { 1: rows.slice(1) }, ['manifest', '1']],
    ['missing keywords', { 2: null }, ['manifest', '1', '2']]
  ]) {
    await t.test(`${name}: fail closed without requesting the feed`, async t => {
      const { page, calls, titles } = await open(t, { artifacts, query: '?q=vestibular' });
      await page.getByText('Retry').waitFor();
      assert.deepEqual(await titles(), []);
      assert.ok(await page.locator('.ptc-native').isVisible());
      assert.deepEqual(calls, expected);
    });
  }

  await t.test('open results lose paid placement at 30 minutes and close at 60', async t => {
    const { page, calls, titles } = await open(t, { query: '?work=Travel' });
    await page.getByText('FirstPin', { exact: true }).waitFor();
    await page.clock.fastForward(1800000 - 1);
    assert.equal((await titles())[0], 'FirstPin');
    assert.equal(await page.locator('.ptc-placement').count(), 2);
    await page.clock.fastForward(1);
    assert.ok(await page.getByText(/out of date/).isVisible());
    assert.equal(await page.locator('.ptc-placement,.ptc-highlighted').count(), 0);
    assert.deepEqual(await titles(), ['West', 'North', 'Assistant', 'Local', 'FirstPin']);
    await page.clock.fastForward(1800000);
    assert.deepEqual(await titles(), []);
    assert.ok(await page.getByText('Retry').isVisible());
    assert.ok(await page.locator('form button').isDisabled());
    assert.deepEqual(calls, ['manifest', '1']);
  });
});
