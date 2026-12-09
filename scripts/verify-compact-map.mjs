import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const [mapSvg, sourceSvg, hostedPage, jobboardlyHtml, integrationCode] = await Promise.all([
  readFile('compact-map.svg', 'utf8'),
  readFile('pt-compact-map.svg', 'utf8'),
  readFile('compact-map.html', 'utf8'),
  readFile('compact-map-jobboardly.html', 'utf8'),
  readFile('compact-map-global.js', 'utf8')
]);
const inlineCss = jobboardlyHtml.match(/<style>([\s\S]*?)<\/style>/i)?.[1] ?? '';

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
assert(jobboardlyHtml.includes('https://www.ptcompactstates.com/faq'));
assert(jobboardlyHtml.includes('https://www.ptcompactstates.com/jobs'));
assert(jobboardlyHtml.includes('https://www.ptcompactstates.com/'));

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
  querySelector: () => activeFrame
};
activeFrame = createFrame();
const context = {
  URL,
  Number,
  Object,
  Math,
  MutationObserver: class {
    observe() {}
  },
  document: {
    documentElement: {},
    querySelector(selector) {
      if (selector === '.ptc-map-jobboardly') return wrapper;
      if (selector === '#ptc-compact-map-iframe') return activeFrame;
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
    addEventListener(type, listener) {
      addListener(listeners, type, listener);
    }
  }
};

vm.runInNewContext(integrationCode, context);
assert.equal(activeFrame.style.height, '780px');
assert.equal(activeFrame.getAttribute('height'), null);
assert.equal(activeFrame.getAttribute('scrolling'), 'no');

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
vm.runInNewContext(integrationCode, context);
assert.equal(listeners.get('message').length, listenerCount, 'Integration must not register duplicate listeners');

activeFrame = createFrame();
documentListeners.get('turbo:load')[0]();
assert.equal(activeFrame.style.height, '780px', 'Replaced JobBoardly iframe should be initialized');

console.log(JSON.stringify({
  directoryDestinations: 51,
  mapAnchorLinks: mapLinks.length,
  uniqueMapDestinations: new Set(mapLinks.map(({ href }) => href)).size,
  pathGeometry: 'unchanged',
  participationClasses: 'unchanged',
  iframeMessageValidation: 'passed',
  mobileGridAndResourceLinks: 'passed'
}, null, 2));
