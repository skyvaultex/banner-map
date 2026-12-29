const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

const source = readFileSync('jobboardly-global.js', 'utf8');
const url = 'https://banner-map.vercel.app/jobboardly-global.js';

test('global module has a dedicated cross-origin import rule', () => {
  const rule = require('../vercel.json').headers.find(h => h.source === new URL(url).pathname);
  assert.deepEqual(rule.headers, [{ key: 'Access-Control-Allow-Origin', value: '*' }]);
  new Function(source);
});

test('global module survives repeat imports and Turbo navigation', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const links = '<a href="/jobs">Jobs</a><a href="/registration" class="signup"></a><a href="/session/new"></a><a href="/companies"></a>';
  const markup = `<header><div id="board-header-links">${links}</div><div id="mobile-menu"><div id="board-header-links-mobile">${links}</div></div></header>
    <div id="section-76351"><iframe></iframe></div><section id="section-78086"><h2>Heading</h2></section>
    <div class="ptc-tb--full-bleed"></div><aside><div class="boards-jobs-filters"></div></aside>`;
  await page.route('**/*', route => {
    const href = route.request().url();
    const js = body => route.fulfill({ body, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' } });
    if (href.startsWith(url)) return js(source);
    if (href === 'https://ptbackend-topaz.vercel.app/contact-forms.js') return js('window.contactLoaded = true;');
    if (href === 'https://www.ptcompactstates.com/') return route.fulfill({ body: markup, contentType: 'text/html' });
    if (href === 'https://banner-map.vercel.app/') return route.fulfill({ contentType: 'text/html', body: `<script>parent.postMessage({type:'ptc-banner:height', version:1, height:430}, '*')</script>` });
    return route.abort();
  });
  await page.goto('https://www.ptcompactstates.com/');
  const counts = await page.evaluate(async url => {
    let observers = 0, listeners = 0;
    window.MutationObserver = class extends MutationObserver { constructor(fn) { super(fn); observers++; } };
    for (const target of [window, document]) {
      const add = target.addEventListener.bind(target);
      target.addEventListener = (...args) => { listeners++; add(...args); };
    }
    await import(url);
    const initial = listeners;
    await import(url + '?repeat');
    return [observers, listeners - initial];
  }, url);
  assert.deepEqual(counts, [1, 0]);
  await page.waitForFunction(() => window.contactLoaded && document.querySelector('iframe').style.height === '430px', null, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => ['aside', 'h2', '.ptc-tb--full-bleed', 'a[href="/companies"]'].map((s, i) =>
    document.querySelector(s).style.getPropertyValue(['top', 'text-wrap', 'width', 'display'][i]))), ['110px', 'balance', '100%', 'none']);
  assert.equal(await page.locator('a.signup[href="/session/new"]').count(), 2);
  const dropdowns = page.locator('.ptc-jobs-dropdown');
  const destinations = ['/custom-job-search', '/custom-job-search?profession=PT', '/custom-job-search?profession=PTA', '/#section-78084'];
  for (const i of [0, 1]) {
    const dropdown = dropdowns.nth(i);
    assert.deepEqual(await dropdown.locator('a').evaluateAll(nodes => nodes.map(a => a.getAttribute('href'))), destinations);
    assert.equal(await dropdown.locator('a').last().textContent(), 'Job Alerts');
    await dropdown.locator('summary').click();
    await dropdown.locator('a').first().focus();
    await page.keyboard.press('Escape');
    assert.equal(await dropdown.evaluate(d => !d.open && d.querySelector('summary') === document.activeElement), true);
  }
  await dropdowns.first().locator('summary').click();
  await dropdowns.first().locator('a').last().click();
  assert.equal(new URL(page.url()).hash, '#section-78084');
  assert.equal(await page.locator('.ptc-jobs-dropdown[open]').count(), 0);
  await dropdowns.first().locator('summary').click();
  await page.evaluate(() => document.dispatchEvent(new Event('turbo:before-cache')));
  assert.equal(await page.locator('details[open]').count(), 0);
  await page.evaluate(html => {
    document.body.innerHTML = html;
    document.dispatchEvent(new Event('turbo:render'));
  }, markup);
  await page.waitForSelector('.ptc-jobs-dropdown', { timeout: 5000 });
  assert.equal(await dropdowns.count(), 2);
  assert.deepEqual(errors, []);
});

test('every banner shape and callout keeps its state search and job tooltip', () => {
  for (const file of ['index.html', 'herobanner.html', 'herobanner-embed.html', 'pt-compact-map.svg']) {
    const html = readFileSync(file, 'utf8');
    const links = [...html.matchAll(/<a ([^>]*data-state="([A-Z]{2})"[^>]*)>\s*<title>([^<]+)<\/title>/g)];
    assert.equal(links.length, 60, file);
    assert.equal(new Set(links.map(m => m[2])).size, 51, file);
    for (const [, attrs, state, title] of links) {
      assert.ok(attrs.includes(`href="https://www.ptcompactstates.com/custom-job-search?state=${state}"`), file);
      assert.ok(attrs.includes('target="_top"'));
      assert.match(title, / PT and PTA jobs$/);
    }
  }
});

test('late board styles realign state deep links below the header', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route('**/*', route => {
    if (route.request().resourceType() === 'document') return route.fulfill({
      contentType: 'text/html',
      body: '<article class="pcs-state-page"><div></div><section id="tx-cost" style="height:1500px">Cost</section></article>'
    });
    if (route.request().url().endsWith('/global.css')) return route.fulfill({
      contentType: 'text/css', body: 'div{height:1200px} section{scroll-margin-top:6rem}'
    });
    return route.abort();
  });
  await page.goto('https://www.ptcompactstates.com/s/texas-pt-compact#tx-cost');
  await page.addScriptTag({ content: source });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.id = 'ptcs-global-stylesheet';
    link.href = '/global.css';
    document.head.append(link);
    resolve();
  }))));
  await page.waitForFunction(() => document.querySelector('#tx-cost').getBoundingClientRect().top === 96, null, { timeout: 3000 });
});

test('native benefit links preserve custom filters and leave unrelated native searches alone', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const origin = 'https://www.ptcompactstates.com';
  await page.route('**/*', route => route.request().isNavigationRequest()
    ? route.fulfill({ contentType: 'text/html', body: '<main></main>' }) : route.abort());
  await page.goto(origin + '/');
  await page.addScriptTag({ content: source });
  const links = ['/jobs?category_id=19974&state=TX#results', '/jobs?category_id%5B%5D=19975&category_id[]=19975&category_id[]=19976',
    '/jobs?category_id=19896', '/jobs?category_id[]=19976&category_id[]=19896', '/jobs?category_id=19976&location=Boston',
    'https://example.org/jobs?category_id=19976', '/custom-job-search?benefit=Sign-On+Bonuses'];
  await page.evaluate(links => links.forEach(href => {
    const a = document.createElement('a');
    a.setAttribute('href', href);
    document.body.append(a);
  }), links);
  await page.waitForSelector('a[href*="benefit=Student"]', { state: 'attached', timeout: 3000 });
  assert.deepEqual(await page.locator('a').evaluateAll(nodes => nodes.map(a => a.getAttribute('href'))), [
    origin + '/custom-job-search?state=TX&benefit=Student+Loan+Assistance#results',
    origin + '/custom-job-search?benefit=Relocation+Assistance&benefit=Sign-On+Bonuses', ...links.slice(2)]);
  await page.evaluate(() => {
    history.pushState({}, '', '/jobs?category_id=19976');
    document.dispatchEvent(new Event('turbo:load'));
  });
  await page.waitForURL(origin + '/custom-job-search?benefit=Sign-On+Bonuses', { timeout: 3000 });
});

test('state resource links recover the guide state without changing Compact-only or unrelated links', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.request().isNavigationRequest() ? route.fulfill({
    contentType: 'text/html', body: `<article class="pcs-state-page" data-state="Washington, DC">
    <a href="/custom-job-search?state=DC&compact=1">Compact only</a>
    <nav class="resource-links"><a href="/faq">FAQ</a><a href="/s/dc">Jobs</a></nav>
    <section class="native-jobs-intro" id="dc-jobs"></section></article>
    <div class="boards-jobs-filters"><input type="submit" value="Filter jobs"></div>`
  }) : route.abort());
  await page.goto('https://www.ptcompactstates.com/s/washington-dc-pt-compact');
  await page.addScriptTag({ content: source });
  await page.waitForSelector('a[href="/custom-job-search?state=DC"]', { timeout: 3000 });
  assert.deepEqual(await page.locator('a').evaluateAll(nodes => nodes.map(n => n.getAttribute('href'))),
    ['/custom-job-search?state=DC&compact=1', '/faq', '/custom-job-search?state=DC', '/?alert_state=DC#section-78084']);
  assert.equal(await page.locator('input').inputValue(), 'Refine your job search');
});

test('only general CMS search links change across Turbo visits', { skip: !process.env.PTC_BROWSER }, async t => {
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.PTC_BROWSER });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.request().isNavigationRequest()
    ? route.fulfill({ contentType: 'text/html', body: '<main></main>' }) : route.abort());
  await page.goto('https://www.ptcompactstates.com/');
  await page.addScriptTag({ content: source });
  for (const [path, html, count] of [
    ['/', '<section id="section-78085"><a href="/jobs">View all →</a><a href="/jobs?page=2">Next</a></section>', 1],
    ['/faq', '<article class="pcs-state-page"><section class="jobs-cta"><a href="/jobs">Search PT &amp; PTA Jobs</a></section><div class="faq-container"><a href="https://www.ptcompactstates.com/jobs">PT compact jobs</a></div></article>', 2],
    ['/blog/', '<section id="section-79333"><a href="/jobs">Search PT &amp; PTA Jobs</a></section>', 1],
    ['/custom-job-search', '<div data-ptc-job-search><a href="/jobs">Browse all jobs</a></div>', 0],
    ['/s/tx', '<a href="/jobs">Jobs</a>', 0]
  ]) {
    await page.evaluate(([path, html]) => {
      history.pushState({}, '', path);
      document.querySelector('main').innerHTML = html + '<a class="fallback" href="/jobs">Fallback</a>';
      document.dispatchEvent(new Event('turbo:render'));
      return new Promise(resolve => requestAnimationFrame(() => resolve()));
    }, [path, html]);
    assert.equal(await page.locator('a[href="/custom-job-search"]').count(), count);
    assert.equal(await page.locator('.fallback').getAttribute('href'), '/jobs');
    if (path === '/') assert.equal(await page.getByText('Next').getAttribute('href'), '/jobs?page=2');
  }
});
