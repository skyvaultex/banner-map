(() => {
  if (!/^\/(?:s\/)?custom-job-search\/?$/.test(location.pathname)) return;
  const mount = document.querySelector('[data-ptc-job-search]');
  if (!mount || mount.dataset.loading || mount.dataset.ready) return;
  const base = document.currentScript.src;
  mount.dataset.loading = 'true';
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('job-search.css', base);
  const script = document.createElement('script');
  script.src = new URL('job-search.js', base);
  script.onerror = () => {
    delete mount.dataset.loading;
    css.remove();
    script.remove();
  };
  document.head.append(css, script);
})();
