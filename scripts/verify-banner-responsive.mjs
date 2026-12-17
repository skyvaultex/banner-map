import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const bravePath = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const bannerUrl = pathToFileURL(path.resolve('index.html')).href;
const profileDir = await mkdtemp(path.join(os.tmpdir(), 'ptc-banner-test-'));

const browser = spawn(bravePath, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--remote-debugging-port=0',
  `--user-data-dir=${profileDir}`,
  'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });

const browserWebSocketUrl = await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('Timed out waiting for Brave DevTools')), 15000);
  let stderr = '';

  browser.stderr.setEncoding('utf8');
  browser.stderr.on('data', (chunk) => {
    stderr += chunk;
    const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
    if (match) {
      clearTimeout(timeout);
      resolve(match[1]);
    }
  });
  browser.once('exit', (code) => {
    clearTimeout(timeout);
    reject(new Error(`Brave exited before DevTools was ready (${code})\n${stderr}`));
  });
});

const socket = new WebSocket(browserWebSocketUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 1;
const pending = new Map();

socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  if (!message.id || !pending.has(message.id)) {
    return;
  }

  const { resolve, reject } = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) {
    reject(new Error(message.error.message));
  } else {
    resolve(message.result);
  }
});

const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});

const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
await cdp('Page.enable', {}, sessionId);
await cdp('Runtime.enable', {}, sessionId);
await cdp('Page.navigate', { url: bannerUrl }, sessionId);

const evaluate = async (expression) => {
  const result = await cdp('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  }, sessionId);
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text);
  }
  return result.result.value;
};

await evaluate(`new Promise((resolve) => {
  if (document.readyState === 'complete') resolve();
  else window.addEventListener('load', resolve, { once: true });
})`);

const interactionCheck = await evaluate(`(() => {
  const labelLink = document.querySelector('.northeast-label-link');
  const stateCode = labelLink?.dataset.state;
  const statePath = stateCode ? document.querySelector('.us-map #' + stateCode) : null;
  const stateLink = statePath?.closest('a');

  labelLink?.dispatchEvent(new Event('mouseenter'));
  const labelHighlightsState = statePath?.classList.contains('is-hovered') === true;
  labelLink?.dispatchEvent(new Event('mouseleave'));
  const labelClearsState = statePath?.classList.contains('is-hovered') === false;

  stateLink?.dispatchEvent(new Event('mouseenter'));
  const stateHighlightsLabel = labelLink?.classList.contains('is-hovered') === true;
  stateLink?.dispatchEvent(new Event('mouseleave'));
  const stateClearsLabel = labelLink?.classList.contains('is-hovered') === false;

  const ctas = Array.from(document.querySelectorAll('.actions .button'));
  const search = 'https://www.ptcompactstates.com/custom-job-search';
  const linksTo = (link, url) => link?.getAttribute('href') === url && link.getAttribute('target') === '_top';
  const chipsMatch = (id, key, values) => {
    const links = Array.from(document.querySelectorAll('#' + id + ' + .chips a'));
    return links.length === values.length && values.every(value => {
      const link = links.find(item => item.textContent.trim() === value);
      return linksTo(link, search + '?' + new URLSearchParams({ [key]: value }));
    });
  };
  const states = Array.from(document.querySelectorAll('.us-map a[data-state]'));

  return {
    labelHighlightsState,
    labelClearsState,
    stateHighlightsLabel,
    stateClearsLabel,
    ctaLinksPreserved: ctas.length === 2 && ctas.every(link => link.target === '_top') &&
      ctas.find(link => link.textContent.trim() === 'Speak with a Recruiter')?.href === 'https://www.ptcompactstates.com/contact-recruiter' &&
      ctas.find(link => link.textContent.trim() === 'Contact Us')?.href === 'https://www.ptcompactstates.com/contact-us',
    workLinks: chipsMatch('ptc-popular-jobs', 'work', ['Travel', 'Per Diem', 'Temp to Perm', 'Permanent']),
    settingLinks: chipsMatch('ptc-popular-specialties', 'setting', ['Skilled Nursing', 'Acute Care', 'Home Health', 'Outpatient', 'Rehab']),
    stateLinks: states.length === 60 && new Set(states.map(link => link.dataset.state)).size === 51 &&
      states.every(link => linksTo(link, search + '?state=' + link.dataset.state)),
    browseAll: linksTo(document.querySelector('.map-fallback a'), search)
  };
})()`);

const desktopWidths = [1280, 1440, 1920, 2560];
const zoomLevels = [0.67, 0.75, 0.8, 0.9, 1, 1.25, 1.5];
const responsiveWidths = [320, 375, 390, 430, 768, 1024];
const cases = [
  ...desktopWidths.flatMap((physicalWidth) => zoomLevels.map((zoom) => ({
    label: `${physicalWidth}px @ ${Math.round(zoom * 100)}%`,
    physicalWidth,
    zoom,
    cssWidth: Math.round(physicalWidth / zoom)
  }))),
  ...responsiveWidths.map((cssWidth) => ({
    label: `${cssWidth}px @ 100%`,
    physicalWidth: cssWidth,
    zoom: 1,
    cssWidth
  }))
];

const results = [];

for (const testCase of cases) {
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: testCase.cssWidth,
    height: 2400,
    deviceScaleFactor: testCase.zoom,
    mobile: false
  }, sessionId);

  const layout = await evaluate(`new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const banner = document.querySelector('#ptc-home.pt-compact-banner');
      const hero = banner.querySelector('.hero');
      const bannerRect = banner.getBoundingClientRect();
      const heroRect = hero.getBoundingClientRect();
      const descendantBottom = Array.from(banner.querySelectorAll('*')).reduce((bottom, element) => {
        return Math.max(bottom, element.getBoundingClientRect().bottom - bannerRect.top);
      }, 0);
      const documentWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
      resolve({
        innerWidth: window.innerWidth,
        devicePixelRatio: window.devicePixelRatio,
        bannerHeight: Math.ceil(bannerRect.height),
        heroHeight: Math.ceil(heroRect.height),
        descendantBottom: Math.ceil(descendantBottom),
        blockedChips: Array.from(banner.querySelectorAll('.chips a')).filter(link => {
          const rect = link.getBoundingClientRect();
          return [0.1, 0.5, 0.9].some(fraction => !link.contains(document.elementFromPoint(
            rect.left + rect.width * fraction, rect.top + rect.height / 2
          )));
        }).map(link => link.textContent.trim()),
        horizontalOverflow: documentWidth > window.innerWidth + 1,
        clippedBottom: descendantBottom > bannerRect.height + 1,
        heading: document.querySelector('#ptc-popular-specialties')?.textContent.trim(),
        linkCount: banner.querySelectorAll('a').length,
        topTargetCount: banner.querySelectorAll('a[target="_top"]').length
      });
    }));
  })`);

  await cdp('Emulation.setDeviceMetricsOverride', {
    width: testCase.cssWidth,
    height: layout.bannerHeight,
    deviceScaleFactor: testCase.zoom,
    mobile: false
  }, sessionId);

  const fitted = await evaluate(`new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve({
      innerHeight: window.innerHeight,
      scrollHeight: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
      hasVerticalScrollbar: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) > window.innerHeight + 1
    })));
  })`);

  results.push({ ...testCase, ...layout, ...fitted });
}

const failures = results.filter((result) => (
  result.blockedChips.length ||
  result.horizontalOverflow ||
  result.clippedBottom ||
  result.hasVerticalScrollbar ||
  result.heading !== 'Popular Practice Settings' ||
  result.linkCount !== result.topTargetCount
));
const interactionFailures = Object.entries(interactionCheck)
  .filter(([, passed]) => !passed)
  .map(([name]) => name);

console.log(JSON.stringify({
  cases: results.length,
  failures: failures.length,
  interactionCheck,
  interactionFailures,
  heightRange: {
    minimum: Math.min(...results.map((result) => result.bannerHeight)),
    maximum: Math.max(...results.map((result) => result.bannerHeight))
  },
  results,
  failureDetails: failures
}, null, 2));

socket.close();
const browserExited = new Promise((resolve) => browser.once('exit', resolve));
browser.kill();
await Promise.race([
  browserExited,
  new Promise((resolve) => setTimeout(resolve, 3000))
]);
await rm(profileDir, {
  recursive: true,
  force: true,
  maxRetries: 5,
  retryDelay: 200
});

if (failures.length > 0 || interactionFailures.length > 0) {
  process.exitCode = 1;
}
