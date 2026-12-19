(() => {
  if (!/^\/(?:s\/)?custom-job-search\/?$/.test(location.pathname)) return;
  const mount = document.querySelector('[data-ptc-job-search]');
  if (!mount || mount.dataset.loading || mount.dataset.ready) return;
  const base = document.currentScript.src;
  mount.dataset.loading = 'true';
  const USE_CACHE = false;
  if (USE_CACHE) mount.dataset.cache = '1';
  if (mount.dataset.cache !== '1') {
    // Attach a rejection handler immediately: the network may fail before the UI loads.
    const feed = /^(www\.)?ptcompactstates\.com$/.test(location.hostname)
      ? `${location.origin}/jobs.json` : 'https://www.ptcompactstates.com/jobs.json';
    mount.ptcFeed = fetch(feed, {
      credentials: 'omit', signal: AbortSignal.timeout(20000)
    }).catch(() => null);
  }
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('job-search.css', base);
  const script = document.createElement('script');
  script.src = new URL('job-search.js', base);
  script.onerror = () => {
    delete mount.dataset.loading;
    delete mount.ptcFeed;
    css.remove();
    script.remove();
  };
  document.head.append(css, script);
})();
