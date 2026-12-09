import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const integrationCode = await readFile('jobboardly-banner-integration.js', 'utf8');
const listeners = new Map();
const documentListeners = new Map();
let activeFrame;

const addListener = (collection, type, listener) => {
  const entries = collection.get(type) ?? [];
  entries.push(listener);
  collection.set(type, entries);
};

const createFrame = () => {
  let source = 'https://jobboardly.example/embed';
  let sourceAssignments = 0;
  const attributes = new Map([['height', '700']]);

  return {
    contentWindow: {},
    dataset: {},
    style: {},
    title: '',
    get src() {
      return source;
    },
    set src(value) {
      source = value;
      sourceAssignments += 1;
    },
    get sourceAssignments() {
      return sourceAssignments;
    },
    setAttribute(name, value) {
      attributes.set(name, value);
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    getAttribute(name) {
      return attributes.get(name) ?? null;
    }
  };
};

activeFrame = createFrame();
activeFrame.style.height = '700px';

const context = {
  console,
  URL,
  Number,
  Object,
  Math,
  MutationObserver: class {
    constructor(callback) {
      this.callback = callback;
    }
    observe() {}
  },
  document: {
    documentElement: {},
    querySelector(selector) {
      if (selector !== '#section-76351') return null;
      return { querySelector: () => activeFrame };
    },
    addEventListener(type, listener) {
      addListener(documentListeners, type, listener);
    }
  },
  window: {
    location: { href: 'https://www.ptcompactstates.com/' },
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

assert.equal(activeFrame.src, 'https://banner-map.vercel.app/');
assert.equal(activeFrame.sourceAssignments, 1);
assert.equal(activeFrame.style.width, '100%');
assert.equal(activeFrame.style.maxWidth, '100%');
assert.equal(activeFrame.style.height, '700px');
assert.equal(activeFrame.getAttribute('height'), null);
assert.equal(activeFrame.getAttribute('scrolling'), 'no');

const messageListener = listeners.get('message')[0];
messageListener({
  origin: 'https://banner-map.vercel.app',
  source: activeFrame.contentWindow,
  data: { type: 'ptc-banner:height', version: 1, height: 812.2 }
});
assert.equal(activeFrame.style.height, '813px');

for (const invalidMessage of [
  { origin: 'https://evil.example', source: activeFrame.contentWindow, height: 900 },
  { origin: 'https://banner-map.vercel.app', source: {}, height: 900 },
  { origin: 'https://banner-map.vercel.app', source: activeFrame.contentWindow, height: 50 },
  { origin: 'https://banner-map.vercel.app', source: activeFrame.contentWindow, height: 6000 },
  { origin: 'https://banner-map.vercel.app', source: activeFrame.contentWindow, height: '900' }
]) {
  messageListener({
    origin: invalidMessage.origin,
    source: invalidMessage.source,
    data: { type: 'ptc-banner:height', version: 1, height: invalidMessage.height }
  });
}
assert.equal(activeFrame.style.height, '813px');

const listenerCounts = {
  message: listeners.get('message').length,
  pageshow: listeners.get('pageshow').length,
  turboLoad: documentListeners.get('turbo:load').length
};
vm.runInNewContext(integrationCode, context);
assert.deepEqual({
  message: listeners.get('message').length,
  pageshow: listeners.get('pageshow').length,
  turboLoad: documentListeners.get('turbo:load').length
}, listenerCounts);
assert.equal(activeFrame.sourceAssignments, 1);

activeFrame = createFrame();
documentListeners.get('turbo:load')[0]();
assert.equal(activeFrame.src, 'https://banner-map.vercel.app/');
assert.equal(activeFrame.style.height, undefined);

console.log(JSON.stringify({
  originValidation: 'passed',
  sourceWindowValidation: 'passed',
  heightValidation: 'passed',
  duplicateListenerPrevention: 'passed',
  noUnnecessaryReload: 'passed',
  turboFrameReplacement: 'passed'
}, null, 2));
