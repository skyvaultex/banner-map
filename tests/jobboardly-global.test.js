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
  const destinations = ['/custom-job-search', '/custom-job-search?profession=PT', '/custom-job-search?profession=PTA'];
  for (const i of [0, 1]) {
    const dropdown = dropdowns.nth(i);
    assert.deepEqual(await dropdown.locator('a').evaluateAll(nodes => nodes.map(a => a.getAttribute('href'))), destinations);
    await dropdown.locator('summary').click();
    await dropdown.locator('a').first().focus();
    await page.keyboard.press('Escape');
    assert.equal(await dropdown.evaluate(d => !d.open && d.querySelector('summary') === document.activeElement), true);
  }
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
