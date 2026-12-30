(() => {
  const target = document.currentScript.ptcRoot;
  if (!target && !/^\/(?:s\/)?custom-job-search\/?$/.test(location.pathname)) return;
  const mount = target || document.querySelector('[data-ptc-job-search]');
  const session = target?.ptcSession;
  if (target && (!session || session.signal.aborted || !target.isConnected)) return;
  if (!mount || mount.dataset.loading || mount.dataset.ready) return;
  const base = document.currentScript.src;
  mount.dataset.loading = 'true';
  const USE_CACHE = true;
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
  script.ptcRoot = target;
  script.onerror = () => {
    session?.stop();
    delete mount.dataset.loading;
    delete mount.ptcFeed;
    css.remove();
    script.remove();
  };
  if (!session) return document.head.append(css, script);
  // No unstyled handoff: a failed stylesheet leaves the native form usable.
  session.signal.addEventListener('abort', () => {
    css.remove();
    script.remove();
  }, { once: true });
  css.onerror = session.stop;
  css.onload = () => {
    if (!session.signal.aborted) document.head.append(script);
  };
  document.head.append(css);
})();
