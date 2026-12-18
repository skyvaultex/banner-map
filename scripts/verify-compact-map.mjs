import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const [mapSvg, sourceSvg, hostedPage, jobboardlyHtml] = await Promise.all([
  readFile('compact-map.svg', 'utf8'),
  readFile('pt-compact-map.svg', 'utf8'),
  readFile('compact-map.html', 'utf8'),
  readFile('compact-map-jobboardly.html', 'utf8')
]);
const inlineCss = jobboardlyHtml.match(/<style>([\s\S]*?)<\/style>/i)?.[1] ?? '';
const inlineScript = jobboardlyHtml.match(/<script>([\s\S]*?)<\/script>/i)?.[1] ?? '';
assert(inlineScript.includes('__ptcCompactMapJobBoardlyInlineV1'),
  'HTML snippet should include its own map integration script');

const stateLinksInDirectory = [...jobboardlyHtml.matchAll(
  /<li><a href="(https:\/\/www\.ptcompactstates\.com\/s\/[^"]+)" target="_top">([^<]+)<\/a><\/li>/g
)].map(([, href, name]) => ({ href, name }));
assert.equal(stateLinksInDirectory.length, 51, 'Directory should include 50 states and Washington, DC');
assert.equal(new Set(stateLinksInDirectory.map(({ href }) => href)).size, 51, 'Guide destinations should be unique');
assert.equal(stateLinksInDirectory.find(({ name }) => name === 'Washington, DC')?.href,
  'https://www.ptcompactstates.com/s/washington-dc-pt-compact');

const stateHrefSet = new Set(stateLinksInDirectory.map(({ href }) => href));
const mapLinks = [...mapSvg.matchAll(/<a\b([^>]*)>/g)].map(([, attributes]) => {
  const state = attributes.match(/\bdata-state="([A-Z]{2})"/)?.[1];
  const href = attributes.match(/\bhref="([^"]+)"/)?.[1];
  return { state, href, target: attributes.match(/\btarget="([^"]+)"/)?.[1] };
}).filter(({ state }) => state);
assert.equal(mapLinks.length, 60, 'Map should include 51 state shapes and 9 Northeast callouts');
assert.equal(new Set(mapLinks.map(({ state }) => state)).size, 51, 'Map should cover each state and DC');
assert(mapLinks.every(({ href }) => stateHrefSet.has(href)), 'Map links must match native state-guide destinations');
assert(mapLinks.every(({ target }) => target === '_top'), 'All map links must navigate the top-level window');

const stateNames = stateLinksInDirectory.map(({ name }) => name);
assert.deepEqual(stateNames, [...stateNames].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
  'State directory should be alphabetical');
assert(!/<h1\b/i.test(jobboardlyHtml), 'JobBoardly HTML must not duplicate its page H1');
assert(!/<h[12]\b/i.test(hostedPage), 'Embedded map must not repeat the JobBoardly page title');
assert(jobboardlyHtml.includes('src="https://banner-map.vercel.app/compact-map.html"'));
assert(/<section class="[^"]*\bptc-tb\b[^"]*\bptc-tb--full-bleed\b[^"]*"/.test(jobboardlyHtml),
  'Map section should use the existing full-bleed utility classes');
const mapFigurePosition = hostedPage.indexOf('<figure class="ptc-map-embed__figure">');
const legendPosition = hostedPage.indexOf('<div class="ptc-map-embed__legend"');
assert(mapFigurePosition >= 0 && mapFigurePosition < legendPosition,
  'Map caption and legend should appear directly below the map');
assert(!hostedPage.includes('Select a state to explore its PT Compact guide'),
  'The embedded map must not duplicate the native page introduction');
assert(!jobboardlyHtml.includes('ptc-map-jobboardly__legend'),
  'JobBoardly HTML should not add a duplicate legend at the page footer');
const framePosition = jobboardlyHtml.indexOf('class="ptc-map-jobboardly__frame"');
const directoryPosition = jobboardlyHtml.indexOf('id="ptc-state-guides"');
assert(framePosition < directoryPosition, 'Map should appear before the state directory');
assert(/\.ptc-map-embed__object\s*\{[^}]*width:\s*90%;/s.test(hostedPage),
  'Desktop map should be 10% smaller');
assert(/@media \(max-width: 640px\)\s*\{[\s\S]*?\.ptc-map-embed__object\s*\{[^}]*width:\s*100%;/s.test(hostedPage),
  'Map should retain full width on small screens');
assert(!inlineCss.includes('main h1 {'),
  'JobBoardly page title should remain visible');
assert(inlineCss.includes('> div:has(> h1) h1') && inlineCss.includes('background: #17316c;'),
  'Visible JobBoardly title should be styled as part of the navy map hero');
assert(inlineCss.includes('main .max-w-5xl:has(.ptc-map-jobboardly)'));
assert(inlineCss.includes('main .rich-text:has(.ptc-map-jobboardly)'));
assert(jobboardlyHtml.includes('Explore PT Compact Guides by State'));
assert(jobboardlyHtml.includes('https://www.ptcompactstates.com/faq'));
assert(jobboardlyHtml.includes('https://www.ptcompactstates.com/jobs'));
assert.match(jobboardlyHtml, /class="ptc-map-jobboardly__resource-card" href="https:\/\/www\.ptcompactstates\.com\/compact-state-guide"[^>]*>\s*<span[^>]*>Compact Guide/);
const banner = await readFile('index.html', 'utf8');
assert(banner.includes('Click on each state to search current PT/PTA jobs'));
for (const source of [banner, mapSvg]) {
  for (const code of 'NH MA RI CT NJ MD DE DC VT'.split(' ')) {
    const links = [...source.matchAll(/<a\b([^>]+)>\s*<title>([^<]+)<\/title>/g)]
      .filter(([, attrs]) => attrs.includes(`data-state="${code}"`));
    assert.equal(links.length, 2, `Missing shape or label tooltip for ${code}`);
    assert.equal(links[0][2], links[1][2]);
    assert(links[1][1].includes(`aria-label="${code} — `));
  }
}

const getPathGeometry = (svg) => [...svg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(([, path]) => path);
const getLabelPositions = (svg) => [...svg.matchAll(/\btransform="(translate\([^"]+\))"/g)].map(([, position]) => position);
assert.deepEqual(getPathGeometry(mapSvg), getPathGeometry(sourceSvg), 'State path geometry must remain unchanged');
assert.deepEqual(getLabelPositions(mapSvg), getLabelPositions(sourceSvg), 'Northeast label positions must remain unchanged');

const getActiveStates = (svg) => {
  const style = svg.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? '';
  return [...style.matchAll(/#ptc-us-map #([A-Z]{2})/g)].map(([, state]) => state).sort();
};
assert.deepEqual(getActiveStates(mapSvg), getActiveStates(sourceSvg),
  'Existing participation classifications must remain unchanged');
assert(mapSvg.includes('fill: #17316C !important; stroke: #FFFFFF !important;'));
assert(mapSvg.includes('fill: #F0C14B !important;'));
assert(mapSvg.includes('.state-label { fill: #FFFFFF; stroke: #17316C; }'));
assert(mapSvg.includes('.state-label.active { fill: #17316C; stroke: #FFFFFF; }'));
assert(/\.ptc-map-embed__swatch--inactive\s*\{\s*background:\s*#17316C;/i.test(hostedPage),
  'Inactive-state legend swatch should match the map background');
assert(mapSvg.includes('font-family: Inter, ui-sans-serif, system-ui'));
assert(mapSvg.includes('fonts.googleapis.com/css2?family=Inter'));
assert(mapSvg.includes('href="https://www.ptcompactstates.com/s/washington-dc-pt-compact"'));
assert(!mapSvg.includes('/s/district-of-columbia-pt-compact'));
assert(inlineCss.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'));
assert(inlineCss.includes('var(--pcs-font-sans'));
assert(/\.ptc-map-jobboardly__directory\s*\{[^}]*background:\s*#fff;/s.test(inlineCss),
  'State directory should keep a white background on the branded navy page');
assert(hostedPage.includes('new ResizeObserver(reportHeight)'));
assert(hostedPage.includes("window.parent.postMessage"));

const listeners = new Map();
const documentListeners = new Map();
let activeFrame;

const addListener = (collection, type, listener) => {
  const entries = collection.get(type) ?? [];
  entries.push(listener);
  collection.set(type, entries);
};

const createFrame = () => ({
  src: 'https://banner-map.vercel.app/compact-map.html',
  contentWindow: {},
  style: {},
  attributes: new Map([['height', '700']]),
  title: '',
  setAttribute(name, value) {
    this.attributes.set(name, value);
  },
  removeAttribute(name) {
    this.attributes.delete(name);
  },
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
});

const wrapper = {
  dataset: { mapOrigin: 'https://banner-map.vercel.app' },
  classList: { contains: (className) => className === 'ptc-tb--full-bleed' },
  style: {
    setProperty(name, value, priority) {
      wrapperStyles.set(name, { value, priority });
    }
  },
  querySelector: () => activeFrame
};
const wrapperStyles = new Map([
  ['left', { value: '0', priority: 'important' }],
  ['width', { value: '100%', priority: 'important' }],
  ['transform', { value: 'none', priority: 'important' }]
]);
const titleStyles = new Map();
const title = {
  style: {
    setProperty(name, value, priority) {
      titleStyles.set(name, { value, priority });
    }
  }
};
activeFrame = createFrame();
const context = {
  URL,
  Number,
  Object,
  Math,
  ResizeObserver: class {
    observe() {}
  },
  MutationObserver: class {
    observe() {}
  },
  document: {
    documentElement: { clientWidth: 1024 },
    querySelector(selector) {
      if (selector === '.ptc-map-jobboardly') return wrapper;
      if (selector === '#ptc-compact-map-iframe') return activeFrame;
      if (selector === 'main .max-w-5xl:has(.ptc-map-jobboardly) > div:has(> h1)') return title;
      return null;
    },
    addEventListener(type, listener) {
      addListener(documentListeners, type, listener);
    }
  },
  window: {
    location: { href: 'https://www.ptcompactstates.com/compact-state-map' },
    requestAnimationFrame(callback) {
      callback();
      return 1;
    },
    setTimeout(callback) {
      callback();
      return 1;
    },
    clearTimeout() {},
    addEventListener(type, listener) {
      addListener(listeners, type, listener);
    }
  }
};

vm.runInNewContext(inlineScript, context);
assert.equal(activeFrame.style.height, '420px');
assert.equal(activeFrame.getAttribute('height'), null);
assert.equal(activeFrame.getAttribute('scrolling'), 'no');
assert.equal(wrapperStyles.get('width')?.value, '1024px');
assert.equal(wrapperStyles.get('width')?.priority, 'important');
assert.equal(wrapperStyles.get('max-width')?.value, '1024px');
assert.equal(wrapperStyles.get('left')?.value, '50%');
assert.equal(wrapperStyles.get('transform')?.value, 'translateX(-50%)');
assert.equal(titleStyles.get('width')?.value, '1024px');
assert.equal(titleStyles.get('transform')?.value, 'translateX(-50%)');
context.document.documentElement.clientWidth = 390;
listeners.get('resize')[0]();
assert.equal(wrapperStyles.get('width')?.value, '390px', 'Viewport breakout should update after resize');
assert.equal(titleStyles.get('width')?.value, '390px', 'Title breakout should update after resize');

const messageListener = listeners.get('message')[0];
messageListener({
  origin: 'https://banner-map.vercel.app',
  source: activeFrame.contentWindow,
  data: { type: 'ptc-compact-map:height', version: 1, height: 812.2 }
});
assert.equal(activeFrame.style.height, '813px');

for (const invalidMessage of [
  { origin: 'https://evil.example', source: activeFrame.contentWindow, type: 'ptc-compact-map:height', version: 1, height: 900 },
  { origin: 'https://banner-map.vercel.app', source: {}, type: 'ptc-compact-map:height', version: 1, height: 900 },
  { origin: 'https://banner-map.vercel.app', source: activeFrame.contentWindow, type: 'other', version: 1, height: 900 },
  { origin: 'https://banner-map.vercel.app', source: activeFrame.contentWindow, type: 'ptc-compact-map:height', version: 2, height: 900 },
  { origin: 'https://banner-map.vercel.app', source: activeFrame.contentWindow, type: 'ptc-compact-map:height', version: 1, height: 50 },
  { origin: 'https://banner-map.vercel.app', source: activeFrame.contentWindow, type: 'ptc-compact-map:height', version: 1, height: 5001 },
  { origin: 'https://banner-map.vercel.app', source: activeFrame.contentWindow, type: 'ptc-compact-map:height', version: 1, height: '900' }
]) {
  messageListener({
    origin: invalidMessage.origin,
    source: invalidMessage.source,
    data: {
      type: invalidMessage.type,
      version: invalidMessage.version,
      height: invalidMessage.height
    }
  });
}
assert.equal(activeFrame.style.height, '813px', 'Invalid messages must not change iframe height');

const listenerCount = listeners.get('message').length;
vm.runInNewContext(inlineScript, context);
assert.equal(listeners.get('message').length, listenerCount, 'Inline integration must not register duplicate listeners');

activeFrame = createFrame();
documentListeners.get('turbo:load')[0]();
assert.equal(activeFrame.style.height, '420px', 'Replaced JobBoardly iframe should use the compact fallback height');

console.log(JSON.stringify({
  directoryDestinations: 51,
  mapAnchorLinks: mapLinks.length,
  uniqueMapDestinations: new Set(mapLinks.map(({ href }) => href)).size,
  pathGeometry: 'unchanged',
  participationClasses: 'unchanged',
  mapHeroLayout: 'passed',
  inlinePageIntegration: 'passed',
  iframeMessageValidation: 'passed',
  mobileGridAndResourceLinks: 'passed'
}, null, 2));
