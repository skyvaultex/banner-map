const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const origin = 'https://www.ptcompactstates.com';
const api = 'https://ptbackend-topaz.vercel.app/api/search-';
const now = Date.UTC(2026, 11, 19);
const id = n => String(n).repeat(64);
const job = (title, extra) => ({ title, links: { self: `${origin}/jobs/${title}` },
  categories: [{ name: 'Travel' }], benefits: [], ...extra });
const manifest = { version: 1, benefitVersion: 2, count: 2, inventory: [id(1)], keywords: [id(2), id(3)], validatedAt: now, previous: null };
const previous = { ...manifest, count: 1, inventory: [id(4)], keywords: [id(5)] };

test('cached job search', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());

  const fs = require('node:fs');
  const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ptc-cache-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  require('node:child_process').execFileSync(process.execPath, [path.resolve(__dirname, '../scripts/build-search.mjs'), out]);

  async function open(t, data = manifest, overrides = {}, query = '', cache = '1', directDefault = false) {
    const page = await browser.newPage();
    t.after(() => page.close());
    page.setDefaultTimeout(4000);
    await page.clock.install({ time: now - 1000 });
    await page.clock.pauseAt(now);
    const calls = [];
    const chunks = { 1: [job('First'), job('Second')], 2: ['Mixed  Case'], 3: ['Other'],
      4: [job('Previous')], 5: ['Other'], ...overrides };
    await page.route('**/*', route => {
      const url = route.request().url();
      if (route.request().isNavigationRequest()) return route.fulfill({ contentType: 'text/html; charset=utf-8',
        body: `<div data-ptc-job-search data-cache="${cache}"></div><script src="/jobboardly-job-search-loader.js"></script>` });
      if (directDefault && url.endsWith('/jobboardly-job-search-loader.js')) {
        const loader = require('node:fs').readFileSync(path.join(out, path.basename(url)), 'utf8');
        return route.fulfill({ contentType: 'text/javascript', body: loader.replace('const USE_CACHE = true;', 'const USE_CACHE = false;') });
      }
      if (url.endsWith('.js')) return route.fulfill({ path: path.join(out, path.basename(url)), contentType: 'text/javascript' });
      if (url.endsWith('.css')) return route.fulfill({ path: path.join(out, path.basename(url)), contentType: 'text/css' });
      if (url === `${origin}/jobs.json`) {
        calls.push('feed');
        return route.fulfill({ json: [job('Live', { benefits: undefined, description: { plain: 'PSLF eligible.' } })] });
      }
      if (url === `${api}manifest`) {
        calls.push('manifest');
        return route.fulfill({ json: data });
      }
      const key = new URL(url).searchParams.get('id')?.[0];
      if (url !== `${api}index?id=${id(key)}`) return route.abort();
      calls.push(key);
      return typeof chunks[key] === 'function' ? chunks[key](route) : route.fulfill({ json: chunks[key] });
    });
    await page.goto(`${origin}/custom-job-search${query}`);
    const search = async q => {
      await page.locator('input[type=search]').fill(q);
      await page.locator('input[type=search]').press('Enter');
    };
    return { page, calls, search };
  }

  await t.test('4,000 cached listings paginate and filter without keyword downloads', async t => {
    const rows = Array.from({ length: 4000 }, (_, i) => job('Clinic' + i, {
      arrangement: i % 2 ? 'fulltime' : 'contract'
    }));
    const { page, calls } = await open(t, { ...manifest, count: rows.length }, { 1: rows }, '?page=400');
    await page.getByText('4000 jobs · Page 400 of 400').waitFor();
    assert.equal(await page.locator('article').count(), 10);
    await page.getByLabel('Contract (2000)').check();
    await page.getByText('2000 jobs · Page 1 of 200').waitFor();
    assert.deepEqual(calls, ['manifest', '1']);
  });

  await t.test('cards show all cached benefits once, independent of selected filters', async t => {
    const benefits = ['Student Loan Assistance', 'Relocation Assistance', 'Sign-On Bonuses', 'New Grad'];
    const { page, calls } = await open(t, manifest, { 1: [
      job('First', { categories: [{ name: 'Travel' }, { name: 'Student Loan Forgiveness' }], benefits }),
      job('Second', { categories: [{ name: 'New Grad' }], benefits: [] })
    ] });
    await page.locator('article').first().waitFor();
    const tags = page.locator('article').first().locator('span');
    assert.deepEqual(await tags.allTextContents(), ['Travel', ...benefits]);
    assert.equal(await page.locator('article').nth(1).locator('span').count(), 0);
    await page.getByLabel('New Grad (1)').check();
    assert.equal(await page.locator('article').count(), 1);
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 800 });
      assert.deepEqual(await tags.allTextContents(), ['Travel', ...benefits]);
      assert.ok(await tags.evaluateAll(nodes => nodes.every(n => {
        const card = n.closest('article').getBoundingClientRect();
        const tag = n.getBoundingClientRect();
        return tag.left >= card.left && tag.right <= card.right && tag.bottom <= card.bottom;
      })));
    }
    assert.deepEqual(calls, ['manifest', '1']);
  });

  await t.test('mobile benefit facets use inventory alone, combine and restore from shared URLs', async t => {
    const { page, calls } = await open(t, manifest, { 1: [
      job('First', { arrangement: 'parttime', categories: [{ name: 'Relocation Assistance' }, { name: 'Student Loan Forgiveness' }], benefits: ['Relocation Assistance'] }),
      job('Second', { benefits: ['Sign-On Bonuses'] })
    ] }, '?work=Part+Time');
    await page.setViewportSize({ width: 375, height: 800 });
    await page.getByText('First', { exact: true }).waitFor();
    await page.locator('details summary').click();
    await page.getByText('Other Considerations').waitFor();
    assert.equal(await page.getByLabel('Student Loan Assistance (1)').count(), 1);
    assert.equal(await page.locator('input[value="Relocation Assistance"]').count(), 1);
    await page.getByLabel('Relocation Assistance (1)').check();
    assert.equal(new URL(page.url()).searchParams.get('benefit'), 'Relocation Assistance');
    assert.equal(await page.locator('h3').count(), 1);
    assert.deepEqual(calls, ['manifest', '1']);
    await page.reload();
    await page.getByText('First', { exact: true }).waitFor();
    assert.ok(await page.locator('input[value="Relocation Assistance"]').isChecked());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });

  await t.test('pre-upgrade benefit indexes reclassify from matching descriptions', async t => {
    const { page } = await open(t, { ...manifest, benefitVersion: undefined }, {
      1: [job('First'), job('Second', { categories: [{ name: 'New Grad' }] })],
      2: ['New grads welcome! Student loan repayment assistance.'], 3: ['Experience required.']
    }, '?benefit=New+Grad');
    await page.getByText('First', { exact: true }).waitFor();
    assert.deepEqual(await page.locator('h3').allTextContents(), ['First']);
    assert.equal(await page.getByLabel('Student Loan Assistance (1)').count(), 1);
  });

  await t.test('legacy snapshots recover benefit evidence from their matching keyword index', async t => {
    const { page, calls } = await open(t, manifest, {
      1: [job('Old', { benefits: undefined }), job('Other', { benefits: undefined })],
      2: ['Sign-on bonus: $2,000'], 3: ['No signing bonus.']
    }, '?benefit=Sign-On+Bonuses');
    await page.getByText('Old', { exact: true }).waitFor();
    assert.deepEqual(await page.locator('h3').allTextContents(), ['Old']);
    assert.deepEqual(calls.sort(), ['1', '2', '3', 'manifest']);
  });

  await t.test('only literal 1 opts in with the direct rollback loader', async t => {
    const { page, calls } = await open(t, manifest, {}, '', 'true', true);
    await page.getByText('Live', { exact: true }).waitFor();
    assert.deepEqual(calls, ['feed']);
    assert.ok(await page.getByLabel('Student Loan Assistance (1)').isEnabled());
  });

  await t.test('lazy ordered descriptions retain spacing, field boundaries and counts', async t => {
    const { page, calls, search } = await open(t);
    await page.getByText('First', { exact: true }).waitFor();
    assert.deepEqual(calls, ['manifest', '1']);
    await search('TRAVEL mixed  case');
    await page.getByText('Travel (1)', { exact: true }).waitFor();
    assert.deepEqual(await page.locator('h3').allTextContents(), ['First']);
    await search('mixed case');
    await page.getByText('No matching jobs').waitFor();
    await search('other');
    assert.deepEqual(await page.locator('h3').allTextContents(), ['Second']);
    assert.deepEqual(calls.sort(), ['1', '2', '3', 'manifest']);
  });

  await t.test('publication, expiration, promotion cutoff and hard cutoff without interaction', async t => {
    const { page } = await open(t, manifest, { 1: [job('Soon', { published_at: new Date(now + 1000) }),
      job('Paid', { sticky: true, highlighted: true, expires_at: new Date(now + 31 * 60000) })] });
    await page.locator('.ptc-placement').waitFor();
    const titles = () => page.locator('h3').allTextContents();
    assert.deepEqual(await titles(), ['Paid']);
    await page.clock.fastForward(1000);
    assert.deepEqual(await titles(), ['Paid', 'Soon']);
    await page.clock.fastForward(30 * 60000 - 1000);
    assert.deepEqual(await titles(), ['Soon', 'Paid']);
    assert.equal(await page.locator('.ptc-placement,.ptc-highlighted').count(), 0);
    assert.ok(await page.getByText(/out of date/).isVisible());
    await page.clock.fastForward(60000);
    assert.deepEqual(await titles(), ['Soon']);
    await page.clock.fastForward(29 * 60000);
    assert.deepEqual(await titles(), []);
    assert.ok(await page.locator('.ptc-native').isVisible());
    assert.ok(await page.locator('form button').isDisabled());
  });

  for (const [name, overrides] of [['inventory', { 1: [] }], ['keywords', { 2: [42] }]]) {
    await t.test(`bad ${name} switches entire snapshot on deep link`, async t => {
      const { page, calls } = await open(t, { ...manifest, previous }, overrides, '?q=other');
      await page.getByText('Previous', { exact: true }).waitFor();
      assert.deepEqual(await page.locator('h3').allTextContents(), ['Previous']);
      assert.ok(!calls.includes('feed'));
    });
  }

  await t.test('state browse links revert to native search when the cache expires', async t => {
    const { page } = await open(t, manifest, {}, '?state=DC&work=Travel');
    await page.getByText('No matching jobs').waitFor();
    const link = page.locator('.ptc-native');
    assert.equal(await link.getAttribute('href'), '/custom-job-search?state=DC');
    await page.clock.fastForward(60 * 60000);
    await page.getByText('Retry').waitFor();
    assert.equal(await link.getAttribute('href'), origin + '/jobs');
  });

  await t.test('invalid chunk IDs fail closed before fetching', async t => {
    const { page, calls } = await open(t, { ...manifest, keywords: ['A'.repeat(64)] });
    await page.getByText('Retry').waitFor();
    assert.deepEqual(calls, ['manifest']);
  });

  await t.test('late keyword response cannot revive an expired snapshot', async t => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const { page } = await open(t, { ...manifest, validatedAt: now - 3599000 }, { 2: async route => {
      await gate;
      await route.fulfill({ json: ['First'] });
    } }, '?q=other');
    await page.getByText('Searching jobs…').waitFor();
    await page.clock.fastForward(1000);
    await page.getByText('Retry').waitFor();
    const finished = page.waitForResponse(`${api}index?id=${id(2)}`);
    release();
    await (await finished).finished();
    assert.equal(await page.locator('article').count(), 0);
    assert.ok(await page.getByText('Retry').isVisible());
  });

  await t.test('back during keyword load restores inventory; forward reuses download', async t => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const { page, calls, search } = await open(t, manifest, { 2: async route => {
      await gate;
      await route.fulfill({ json: ['First'] });
    } });
    await page.locator('h3').first().waitFor();
    await search('other');
    assert.equal(await page.locator('h2').textContent(), 'Searching jobs…');
    await page.goBack();
    await page.getByText('First', { exact: true }).waitFor();
    release();
    await page.goForward();
    await page.getByText('Travel (1)', { exact: true }).waitFor();
    assert.deepEqual(await page.locator('h3').allTextContents(), ['Second']);
    assert.equal(calls.filter(key => key === '2').length, 1);
  });
});
