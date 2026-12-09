(() => {
  'use strict';

  const globalKey = '__ptcBannerIntegrationV1';
  const sectionSelector = '#section-76351';
  const bannerUrl = 'https://banner-map.vercel.app/';
  const bannerOrigin = 'https://banner-map.vercel.app';
  const heightMessageType = 'ptc-banner:height';
  const minimumHeight = 100;
  const maximumHeight = 5000;

  if (window[globalKey]) {
    window[globalKey].refresh();
    return;
  }

  let currentFrame = null;
  let lastAppliedHeight = 0;
  let refreshPending = false;

  const getBannerFrame = () => {
    const section = document.querySelector(sectionSelector);
    return section?.querySelector('iframe') ?? null;
  };

  const configureFrame = () => {
    const frame = getBannerFrame();
    if (!frame) {
      currentFrame = null;
      lastAppliedHeight = 0;
      return;
    }

    if (frame !== currentFrame) {
      currentFrame = frame;
      lastAppliedHeight = 0;
    }

    frame.dataset.ptcBannerFrame = 'true';
    frame.title ||= 'PT Compact States interactive banner';
    frame.setAttribute('scrolling', 'no');
    frame.setAttribute('width', '100%');
    frame.removeAttribute('height');
    frame.style.display = 'block';
    frame.style.width = '100%';
    frame.style.maxWidth = '100%';
    frame.style.border = '0';
    frame.style.overflow = 'hidden';
    if (lastAppliedHeight > 0) {
      frame.style.height = `${lastAppliedHeight}px`;
    }

    let currentUrl;
    try {
      currentUrl = new URL(frame.src, window.location.href).href;
    } catch {
      currentUrl = '';
    }

    if (currentUrl !== bannerUrl) {
      frame.src = bannerUrl;
    }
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
    if (event.origin !== bannerOrigin) {
      return;
    }

    const frame = getBannerFrame();
    if (!frame || event.source !== frame.contentWindow) {
      return;
    }

    const message = event.data;
    if (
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
