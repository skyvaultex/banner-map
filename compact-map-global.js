(() => {
  'use strict';

  const globalKey = '__ptcCompactMapIntegrationV1';
  const wrapperSelector = '.ptc-map-jobboardly';
  const iframeSelector = '#ptc-compact-map-iframe';
  const heightMessageType = 'ptc-compact-map:height';
  const minimumHeight = 100;
  const maximumHeight = 5000;

  if (window[globalKey]) {
    window[globalKey].refresh();
    return;
  }

  let currentFrame = null;
  let lastAppliedHeight = 0;
  let refreshPending = false;

  const getMapFrame = () => {
    const wrapper = document.querySelector(wrapperSelector);
    return wrapper?.querySelector(iframeSelector) ?? null;
  };

  const configureFrame = () => {
    const frame = getMapFrame();
    if (!frame) {
      currentFrame = null;
      lastAppliedHeight = 0;
      return;
    }

    if (frame !== currentFrame) {
      currentFrame = frame;
      lastAppliedHeight = 0;
    }

    frame.title ||= 'PT Compact States interactive map';
    frame.setAttribute('scrolling', 'no');
    frame.setAttribute('width', '100%');
    frame.removeAttribute('height');
    frame.style.display = 'block';
    frame.style.width = '100%';
    frame.style.maxWidth = '100%';
    frame.style.border = '0';
    frame.style.overflow = 'hidden';
    frame.style.height = lastAppliedHeight > 0 ? `${lastAppliedHeight}px` : '780px';
  };

  const scheduleRefresh = () => {
    if (refreshPending) {
      return;
    }

    refreshPending = true;
    window.requestAnimationFrame(() => {
      refreshPending = false;
      configureFrame();
    });
  };

  const handleHeightMessage = (event) => {
    const wrapper = document.querySelector(wrapperSelector);
    const frame = getMapFrame();
    if (!wrapper || !frame || event.source !== frame.contentWindow) {
      return;
    }

    const configuredOrigin = wrapper.dataset.mapOrigin;
    let iframeOrigin;
    try {
      iframeOrigin = new URL(frame.src, window.location.href).origin;
    } catch {
      return;
    }

    const message = event.data;
    if (
      !configuredOrigin ||
      iframeOrigin !== configuredOrigin ||
      event.origin !== configuredOrigin ||
      !message ||
      typeof message !== 'object' ||
      message.type !== heightMessageType ||
      message.version !== 1 ||
      typeof message.height !== 'number' ||
      !Number.isFinite(message.height)
    ) {
      return;
    }

    const nextHeight = Math.ceil(message.height);
    if (nextHeight < minimumHeight || nextHeight > maximumHeight) {
      return;
    }

    if (frame !== currentFrame) {
      currentFrame = frame;
      lastAppliedHeight = 0;
    }

    if (Math.abs(nextHeight - lastAppliedHeight) < 2) {
      return;
    }

    lastAppliedHeight = nextHeight;
    frame.style.height = `${nextHeight}px`;
  };

  const turboEvents = ['turbo:load', 'turbo:render', 'turbo:frame-load'];
  turboEvents.forEach((eventName) => document.addEventListener(eventName, scheduleRefresh));
  document.addEventListener('DOMContentLoaded', scheduleRefresh, { once: true });
  window.addEventListener('pageshow', scheduleRefresh);
  window.addEventListener('message', handleHeightMessage);

  const mutationObserver = new MutationObserver(scheduleRefresh);
  mutationObserver.observe(document.documentElement, {
    childList: true,
    subtree: true
  });

  const api = Object.freeze({ refresh: scheduleRefresh });
  Object.defineProperty(window, globalKey, {
    value: api,
    configurable: true
  });

  scheduleRefresh();
})();
