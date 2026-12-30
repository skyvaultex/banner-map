(() => {
  'use strict';

  const globalKey = '__ptcJobBoardlyGlobalV1';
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

  // Board-specific category IDs from JobBoardly's native category picker.
  const nativeBenefits = new Map([
    ['19974', 'Student Loan Assistance'],
    ['19975', 'Relocation Assistance'],
    ['19976', 'Sign-On Bonuses']
  ]);
  function benefitDestination(href, keepPath = false) {
    if (!URL.canParse(href)) return;
    const url = new URL(href);
    if (url.origin !== location.origin || !/^\/jobs\/?$/.test(url.pathname)) return;
    const params = url.searchParams;
    const ids = [...params.getAll('category_id'), ...params.getAll('category_id[]')];
    // Never discard another native facet when converting a combined URL.
    if (!ids.length || ids.some(id => !nativeBenefits.has(id))) return;
    for (const key of params.keys()) {
      if (!/^(?:category_id(?:\[\])?|benefit|profession|work|setting|state|compact|q|page|ref|utm_.*|gclid|fbclid)$/.test(key)) return;
    }
    params.delete('category_id');
    params.delete('category_id[]');
    for (const id of ids) {
      const name = nativeBenefits.get(id);
      if (!params.getAll('benefit').includes(name)) params.append('benefit', name);
    }
    if (!keepPath) url.pathname = '/custom-job-search';
    return url.href;
  }
  // Only paths with exact full-inventory URL parity are eligible. No /s/* wildcard:
  // PT is a profession, DC is ambiguous, and licensing guides share this prefix.
  const searchRoutes = new Map([
    ['/jobs', {}],
    ...'AK AL AR AZ CT DE GA HI IL IA KS KY LA ME MD MS MT NE NV NH NJ NM NC ND OH OK OR RI SC SD TN TX UT VT WA WV WI WY'.split(' ')
      .map(code => [`/s/${code.toLowerCase()}`, { state: code }]),
    ['/s/pt', { profession: 'PT' }],
    ['/s/pta', { profession: 'PTA' }],
    ['/s/travel', { work: 'Travel' }],
    ['/s/per-diem', { work: 'Per Diem' }],
    ['/s/temp-to-perm', { work: 'Temp to Perm' }],
    ['/s/permanent', { work: 'Permanent' }],
    ['/s/skilled-nursing', { setting: 'Skilled Nursing' }],
    ['/s/acute-care', { setting: 'Acute Care' }],
    ['/s/home-health', { setting: 'Home Health' }],
    ['/s/outpatient', { setting: 'Outpatient' }],
    ['/s/rehab', { setting: 'Rehab' }]
  ]);
  const attempted = new WeakSet();
  let enhancement;

  function enhanceSearch() {
    // DOMContentLoaded schedules another refresh once all native links and pagination are parsed.
    if (document.readyState === 'loading') return;
    const path = location.pathname.replace(/\/$/, '');
    const context = searchRoutes.get(path);
    if (!context || document.documentElement.hasAttribute('data-turbo-preview')) return;
    const panel = document.querySelector('main .boards-jobs-filters');
    if (!panel || attempted.has(panel) || document.querySelector('.pcs-state-page, [data-ptc-job-search]')) return;
    const filterUrl = () => {
      const url = new URL(benefitDestination(location.href, true) || location.href);
      const ids = [...url.searchParams.getAll('category_id'), ...url.searchParams.getAll('category_id[]')];
      if (path === '/jobs' && ids.length === 1 && ids[0] === '19897' && !url.searchParams.has('work')) {
        url.searchParams.delete('category_id');
        url.searchParams.delete('category_id[]');
        url.searchParams.set('work', searchRoutes.get('/s/temp-to-perm').work);
      }
      return url.href;
    };
    const initial = new URL(location.href).searchParams;
    const params = new URL(filterUrl()).searchParams;
    // Native page numbers refer to groups of 50, not the custom groups of 10.
    for (const key of params.keys()) {
      if (!/^(q|state|profession|work|setting|compact|benefit|proficiency|ptc_page|ref|utm_.*|gclid|fbclid)$/.test(key)) return;
      if (key in context && params.getAll(key).some(value => value !== context[key])) return;
    }
    if (['state', 'q', 'ptc_page', 'compact'].some(key => params.getAll(key).length > 1) ||
        (params.has('ptc_page') && !/^[1-9]\d*$/.test(params.get('ptc_page'))) ||
        (context.work && params.has('proficiency'))) return;
    const board = path === '/jobs';
    const column = panel.closest('.col-span-3');
    const content = column?.parentElement.querySelector(':scope > .col-span-9');
    const grid = panel.closest('#section-76329 .job-board-main-grid');
    const results = board ? grid : content?.querySelector(':scope > div:not(.rich-text)');
    if (!results || (!board && !content.querySelector(':scope > .rich-text'))) return;
    const links = [...results.querySelectorAll('a[href]')].filter(a => a.origin === location.origin);
    const members = new Set(links.filter(a => /^\/jobs\/[^/]+$/.test(a.pathname) && a.pathname !== '/jobs/new').map(a => a.pathname));
    if (!members.size || results.contains(document.activeElement) || panel.contains(document.activeElement)) return;
    const edited = input => ['checkbox', 'radio'].includes(input.type)
      ? input.checked !== input.defaultChecked : input.value !== input.defaultValue;
    if ([...panel.querySelectorAll('input:not([type=submit])')].some(edited)) return;
    attempted.add(panel);
    const more = links.some(a => a.pathname.replace(/\/$/, '') === path && new URL(a.href).searchParams.has('page'));
    const targets = board ? [grid] : [column, results];
    const counts = grid?.previousElementSibling;
    if (board && counts?.matches('div.flex') && !counts.querySelector('h1')) targets.push(counts);
    const root = document.createElement('div');
    root.dataset.ptcJobSearch = '';
    root.style.display = 'none';
    const previousColumn = content?.style.gridColumn;
    const display = targets.map(el => [el, el.style.display, el.style.getPropertyPriority('display')]);
    const asyncForm = panel.querySelector('form[data-controller~="job-filters"][data-job-filters-async-value="true"]');
    const controllers = asyncForm?.getAttribute('data-controller');
    root.dataset.turbo = 'false';
    const loader = document.createElement('script');
    const controller = new AbortController();
    const { signal } = controller;
    const token = crypto.randomUUID();
    const stop = () => {
      if (signal.aborted) return;
      controller.abort();
      if (session.active) {
        for (const [el, value, priority] of display) el.style.setProperty('display', value, priority);
        if (content) content.style.gridColumn = previousColumn;
        if (asyncForm) asyncForm.setAttribute('data-controller', controllers);
        const q = panel.querySelector('input[name=q]');
        if (q) q.value = new URL(location.href).searchParams.get('q') || '';
      }
      root.remove();
      loader.remove();
      if (enhancement === session) enhancement = null;
    };
    const session = {
      context, members, more, path, token, signal, stop, filterUrl,
      // A native category query already narrowed the server-rendered set.
      nativeCategory: board && (initial.has('category_id') || initial.has('category_id[]')) ? filterUrl() : null,
      place: panel.querySelector('input[name=place]')?.defaultValue,
      ready() {
        if (session.active) return;
        if (signal.aborted || !root.isConnected || !panel.isConnected || location.pathname.replace(/\/$/, '') !== path ||
            panel.contains(document.activeElement) || results.contains(document.activeElement)) return stop();
        session.active = true;
        // Turbo and the native async form may already have registered popstate
        // handlers before this module loads. Neither owns our local pagination.
        const { turbo, ...state } = history.state || {};
        history.replaceState({ ...state, ptcSearch: token }, '', location.href);
        if (asyncForm) {
          const other = controllers.split(/\s+/).filter(c => c !== 'job-filters');
          asyncForm.setAttribute('data-controller', other.join(' '));
        }
        for (const el of targets) el.style.setProperty('display', 'none', 'important');
        if (content) content.style.gridColumn = '1 / -1';
        root.style.removeProperty('display');
      }
    };
    enhancement = root.ptcSession = session;
    for (const event of ['input', 'submit', 'change', 'pointerdown']) {
      panel.addEventListener(event, stop, { signal, once: true });
    }
    results.before(root);
    loader.src = bannerOrigin + '/jobboardly-job-search-loader.js';
    loader.ptcRoot = root;
    loader.onerror = stop;
    document.head.append(loader);
  }

  // Handle only entries created by this live search, never another Turbo page.
  window.addEventListener('popstate', event => {
    if (!event.state?.ptcSearch) return;
    if (enhancement?.active && event.state.ptcSearch === enhancement.token &&
        location.pathname.replace(/\/$/, '') === enhancement.path) {
      enhancement.restore();
    } else {
      // A different document (e.g. Back from a Turbo visit) needs the server page.
      location.reload();
    }
  }, true);
  for (const type of ['turbo:before-cache', 'turbo:before-render']) {
    document.addEventListener(type, () => enhancement?.stop());
  }

  function fixStateSearch() {
    const guide = document.querySelector('.pcs-state-page[data-state]');
    const intro = guide?.querySelector('.native-jobs-intro[id]');
    const state = intro?.id.match(/^([a-z]{2})-jobs$/i)?.[1].toUpperCase();
    if (state) {
      if (alertStates.has(state) && !guide.querySelector('.ptc-state-alert')) {
        const section = document.createElement('section');
        section.className = 'ptc-state-alert';
        const heading = document.createElement('h2');
        heading.textContent = `Never Miss New PT or PTA Jobs In ${state}`;
        const description = document.createElement('p');
        description.textContent = 'Sign up for job alerts straight to your inbox.';
        const link = document.createElement('a');
        link.href = `/?alert_state=${state}#section-78084`;
        link.textContent = `Get ${state} Job Alerts`;
        section.append(heading, description, link);
        intro.before(section);
      }
      // Resource cards are CMS content. Keep the separate Compact-only CTA intact.
      const destination = `/custom-job-search?state=${state}`;
      for (const link of guide.querySelectorAll('.resource-links a[href]')) {
        if (link.origin !== location.origin || !/^\/(?:jobs|custom-job-search|s\/[a-z]{2})\/?$/i.test(link.pathname)) continue;
        if (link.getAttribute('href') !== destination) link.href = destination;
      }
    }
    const stateSearch = /^\/s\/[a-z]{2}\/?$/i.test(location.pathname) &&
      document.querySelector('.boards-jobs-filters input[name="place"]')?.defaultValue;
    if (state || stateSearch) {
      const button = document.querySelector('.boards-jobs-filters input[type="submit"][value="Filter jobs"]');
      if (button) {
        button.value = 'Refine your job search';
        button.dataset.disableWith = button.value;
      }
    }
  }

  // Only the audited CMS sections should replace native search links, not the fallback.
  const searchSections = new Map([
    ['/', '#section-78085'],
    ['/faq', '.pcs-state-page :is(.jobs-cta, .faq-container)'],
    ['/blog', '#section-79333']
  ]);
  function fixSearchLinks() {
    const section = searchSections.get(location.pathname.replace(/\/$/, '') || '/');
    if (!section) return;
    for (const link of document.querySelectorAll(`${section} a[href]`)) {
      if (link.href === `${location.origin}/jobs` || link.href === 'https://www.ptcompactstates.com/jobs') {
        link.href = '/custom-job-search';
      }
    }
  }

  // Verified US Region IDs from this board's /places lookup. The native
  // location picker serializes these as Region-<id>, not state abbreviations.
  const alertStates = new Map([
    ['AL', { name: 'Alabama', value: 'Region-3634' }],
    ['AK', { name: 'Alaska', value: 'Region-3664' }],
    ['AZ', { name: 'Arizona', value: 'Region-3655' }],
    ['AR', { name: 'Arkansas', value: 'Region-3618' }],
    ['CA', { name: 'California', value: 'Region-3650' }],
    ['CO', { name: 'Colorado', value: 'Region-3651' }],
    ['CT', { name: 'Connecticut', value: 'Region-3635' }],
    ['DE', { name: 'Delaware', value: 'Region-3620' }],
    ['DC', { name: 'District of Columbia', value: 'Region-3619' }],
    ['FL', { name: 'Florida', value: 'Region-3621' }],
    ['GA', { name: 'Georgia', value: 'Region-3622' }],
    ['HI', { name: 'Hawaii', value: 'Region-3663' }],
    ['ID', { name: 'Idaho', value: 'Region-3656' }],
    ['IL', { name: 'Illinois', value: 'Region-3637' }],
    ['IN', { name: 'Indiana', value: 'Region-3638' }],
    ['IA', { name: 'Iowa', value: 'Region-3636' }],
    ['KS', { name: 'Kansas', value: 'Region-3623' }],
    ['KY', { name: 'Kentucky', value: 'Region-3665' }],
    ['LA', { name: 'Louisiana', value: 'Region-3624' }],
    ['ME', { name: 'Maine', value: 'Region-3639' }],
    ['MD', { name: 'Maryland', value: 'Region-3625' }],
    ['MA', { name: 'Massachusetts', value: 'Region-3666' }],
    ['MI', { name: 'Michigan', value: 'Region-3640' }],
    ['MN', { name: 'Minnesota', value: 'Region-3641' }],
    ['MS', { name: 'Mississippi', value: 'Region-3627' }],
    ['MO', { name: 'Missouri', value: 'Region-3626' }],
    ['MT', { name: 'Montana', value: 'Region-3657' }],
    ['NE', { name: 'Nebraska', value: 'Region-3642' }],
    ['NV', { name: 'Nevada', value: 'Region-3653' }],
    ['NH', { name: 'New Hampshire', value: 'Region-3643' }],
    ['NJ', { name: 'New Jersey', value: 'Region-3644' }],
    ['NM', { name: 'New Mexico', value: 'Region-3652' }],
    ['NY', { name: 'New York', value: 'Region-3645' }],
    ['NC', { name: 'North Carolina', value: 'Region-3628' }],
    ['ND', { name: 'North Dakota', value: 'Region-3658' }],
    ['OH', { name: 'Ohio', value: 'Region-3646' }],
    ['OK', { name: 'Oklahoma', value: 'Region-3629' }],
    ['OR', { name: 'Oregon', value: 'Region-3659' }],
    ['PA', { name: 'Pennsylvania', value: 'Region-3667' }],
    ['RI', { name: 'Rhode Island', value: 'Region-3647' }],
    ['SC', { name: 'South Carolina', value: 'Region-3630' }],
    ['SD', { name: 'South Dakota', value: 'Region-3660' }],
    ['TN', { name: 'Tennessee', value: 'Region-3631' }],
    ['TX', { name: 'Texas', value: 'Region-3632' }],
    ['UT', { name: 'Utah', value: 'Region-3654' }],
    ['VT', { name: 'Vermont', value: 'Region-3648' }],
    ['VA', { name: 'Virginia', value: 'Region-3668' }],
    ['WA', { name: 'Washington', value: 'Region-3661' }],
    ['WV', { name: 'West Virginia', value: 'Region-3633' }],
    ['WI', { name: 'Wisconsin', value: 'Region-3649' }],
    ['WY', { name: 'Wyoming', value: 'Region-3662' }],
  ]);
  const alertCategories = [
    "19859",
    "19860",
    "19895",
    "19896",
    "19898",
    "19899",
    "19900",
    "19901",
    "19902",
    "19903",
    "19949",
    "19950",
    "19951",
    ...nativeBenefits.keys(),
  ];
  const alertTypes = ["20266", "20267", "20268"];
  const placeName = "subscriber[preferred_place_ids][]";

  function updateAlertCount(group) {
    const checked = group.querySelectorAll("input:checked");
    const count = checked.length;
    if (count === 1 && checked[0].name === placeName) {
      group.querySelector("summary span").textContent = ': ' + checked[0].closest('label').textContent;
      return;
    }
    group.querySelector("summary span").textContent = count
      ? ` (${count})`
      : " (Any)";
  }

  function enhanceAlerts() {
    if (location.pathname !== "/") return;
    const form = document.querySelector(
      '#section-78084 form[data-controller~="subscribers"]',
    );
    if (!form || form.action !== location.origin + "/subscribers") return;
    const options = form.querySelector('[data-subscribers-target="options"]');
    const places = options?.querySelector(
      '[data-controller="place-multi-select"]',
    );
    const row = places?.parentElement;
    if (
      !row ||
      row.children.length !== 3 ||
      !places.querySelector('[data-place-multi-select-target="hiddenInputs"]')
    )
      return;
    const frequency = options.querySelector(
      'input[name="subscriber[receives_summary_frequency]"]',
    );
    if (!frequency || frequency.value !== "weekly" || row.contains(frequency))
      return;

    const filters = document.createElement("div");
    filters.className = "ptc-alerts";
    function addGroup(title, name, choices) {
      const group = document.createElement("details");
      const summary = document.createElement("summary");
      summary.append(title, document.createElement("span"));
      const list = document.createElement("div");
      const clear = document.createElement("button");
      clear.type = "button";
      clear.textContent = "Clear selection";
      clear.disabled = frequency.disabled;
      list.append(clear);
      for (const [text, value, checked] of choices) {
        const label = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.name = name;
        box.value = value;
        box.defaultChecked = checked;
        box.disabled = frequency.disabled;
        label.append(box, text);
        list.append(label);
      }
      group.append(summary, list);
      updateAlertCount(group);
      filters.append(group);
    }

    // Replace both checklists and their hidden mirrors atomically. Leaving
    // either mirror in the form would silently submit deselected defaults.
    for (const [title, key, ids] of [
      ["Categories", "category", alertCategories],
      ["Job types", "arrangement", alertTypes],
    ]) {
      const name = `subscriber[preferred_${key}_ids][]`;
      const choices = [];
      for (const id of ids) {
        const box = row.querySelector(
          `input[type="checkbox"][name="${name}"][value="${id}"]`,
        );
        const text = box?.closest("label")?.textContent.trim();
        if (!text) return;
        choices.push([text, id, box.checked]);
      }
      addGroup(title, name, choices);
    }
    const selected = new Set(
      [...places.querySelectorAll(`input[name="${placeName}"]`)].map(
        (input) => input.value,
      ),
    );
    // Seed only a fresh form. Never override a native preference or reapply
    // on a validation response after the visitor cleared the state.
    const requested = new URLSearchParams(location.search).get('alert_state');
    const preset = !selected.size && !form.closest('turbo-frame[complete]')
      ? alertStates.get(requested) : null;
    const states = Array.from(alertStates.values(), ({ name, value }) => [
      name, value, selected.delete(value) || value === preset?.value,
    ]);
    if (selected.size) return; // Preserve existing city or international selections.
    addGroup("States", placeName, states);
    if (!document.getElementById("ptc-alert-styles")) {
      const link = document.createElement("link");
      link.id = "ptc-alert-styles";
      link.rel = "stylesheet";
      link.href = bannerOrigin + "/homepage-alerts.css";
      link.dataset.turboPermanent = "";
      document.head.append(link);
    }
    row.replaceWith(filters);
  }

  document.addEventListener("change", (event) => {
    const group = event.target.closest?.("#section-78084 .ptc-alerts details");
    if (group) updateAlertCount(group);
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("#section-78084 .ptc-alerts button");
    if (!button) return;
    const group = button.closest("details");
    for (const box of group.querySelectorAll("input")) box.checked = false;
    updateAlertCount(group);
  });

  const scheduleRefresh = () => {
    if (refreshPending) {
      return;
    }

    refreshPending = true;
    window.requestAnimationFrame(() => {
      refreshPending = false;
      configureFrame();
      fixLayout();
      fixHeader();
      fixStateSearch();
      enhanceSearch();
      fixSearchLinks();
      for (const link of document.querySelectorAll('main a[href*="/map"]')) {
        if (link.origin === location.origin && /^\/map\/?$/.test(link.pathname)) {
          link.pathname = "/compact-state-map";
        }
      }
      const fees = document.querySelector('.pcs-compact-guide .cg-table-scroll:not([tabindex])');
      if (fees) {
        fees.tabIndex = 0;
        fees.setAttribute('role', 'region');
        fees.setAttribute('aria-label', 'Compact privilege fees by state');
      }
      enhanceAlerts();
      for (const link of document.querySelectorAll('a[href*="category_id"]')) {
        if (!(link instanceof HTMLAnchorElement)) continue;
        const destination = benefitDestination(link.href);
        if (destination) link.href = destination;
      }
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

  function fixLayout() {
    document.querySelectorAll('#section-78086 :is(h1, h2, h3)').forEach(el => {
      el.style.setProperty('text-wrap', 'balance', 'important');
    });
    const styles = {
      width: '100%', 'max-width': '100%', left: '0', right: 'auto',
      'margin-left': '0', 'margin-right': '0', transform: 'none', 'box-sizing': 'border-box'
    };
    document.querySelectorAll('.ptc-tb--full-bleed').forEach(el => {
      for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value, 'important');
    });
    document.querySelectorAll('.boards-jobs-filters').forEach(el => {
      el.parentElement?.style.setProperty('top', '110px', 'important');
    });
  }

  const destinations = [
    ['All Jobs', '/custom-job-search'],
    ['Physical Therapist (PT)', '/custom-job-search?profession=PT'],
    ['Physical Therapist Assistant (PTA)', '/custom-job-search?profession=PTA'],
    ['Job Alerts', '/#section-78084']
  ];

  function addDropdown(container, mobile) {
    if (!container || container.querySelector('.ptc-jobs-dropdown')) return;
    const link = container.querySelector('a[href="/jobs"]');
    if (!link) return;
    const dropdown = document.createElement('details');
    dropdown.className = 'ptc-jobs-dropdown';
    Object.assign(dropdown.style, {
      position: 'relative', minWidth: '0', maxWidth: '100%', boxSizing: 'border-box'
    });
    const trigger = document.createElement('summary');
    trigger.className = link.className;
    Object.assign(trigger.style, { cursor: 'pointer', listStyle: 'none' });
    trigger.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;">Jobs
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span>`;
    const menu = document.createElement('div');
    Object.assign(menu.style, {
      position: mobile ? 'static' : 'absolute', top: '100%', left: '0',
      width: mobile ? 'auto' : '310px', maxWidth: mobile ? '100%' : 'none',
      margin: mobile ? '4px 16px 8px' : '0', boxSizing: 'border-box', background: '#ffffff',
      borderRadius: '4px', boxShadow: '0 8px 24px #00000025', padding: '6px', zIndex: '100'
    });
    for (const [label, href] of destinations) {
      const item = document.createElement('a');
      item.href = href;
      item.textContent = label;
      Object.assign(item.style, {
        display: 'block', padding: '10px 14px', color: '#232F65', fontSize: '14px',
        fontWeight: '500', textDecoration: 'none', borderRadius: '3px', whiteSpace: 'normal',
        overflowWrap: 'break-word'
      });
      menu.appendChild(item);
    }
    dropdown.append(trigger, menu);
    link.replaceWith(dropdown);
  }

  function fixHeader() {
    const header = document.querySelector('#board-header-links')?.closest('header');
    if (!header) return;
    header.querySelectorAll('a[href="/companies"]').forEach(link => {
      link.style.setProperty('display', 'none', 'important');
    });
    header.querySelectorAll('a[href="/session/new"]').forEach(link => {
      const container = link.closest('#mobile-menu') || header.querySelector('#board-header-links');
      const button = container?.querySelector('a[href="/registration"]');
      if (button) link.className = button.className;
    });
    addDropdown(header.querySelector('#board-header-links'), false);
    addDropdown(header.querySelector('#board-header-links-mobile'), true);
    const mobileMenu = header.querySelector('#mobile-menu');
    if (mobileMenu) mobileMenu.style.paddingBottom = '16px';
  }

  // Turbo restores cloned markup without element listeners. Delegate to the document instead.
  for (const type of ['mouseover', 'mouseout']) {
    document.addEventListener(type, event => {
      const item = event.target.closest?.('.ptc-jobs-dropdown a');
      if (item) item.style.background = type === 'mouseover' ? '#F0F3F9' : 'transparent';
    });
  }
  function closeDropdowns(event) {
    // A same-page anchor doesn't unload the header, so close the native mobile overlay too.
    const alertLink = event.target.closest?.('.ptc-jobs-dropdown a[href="/#section-78084"]');
    if (alertLink) {
      alertLink.closest('details').open = false;
      if (alertLink.closest('#mobile-menu')?.offsetHeight) {
        alertLink.closest('header')?.querySelector('button[aria-controls="mobile-menu"]')?.click();
      }
    }
    document.querySelectorAll('.ptc-jobs-dropdown[open]').forEach(dropdown => {
      if (event.type !== 'click' || !dropdown.contains(event.target)) dropdown.open = false;
    });
  }
  document.addEventListener('click', closeDropdowns);
  document.addEventListener('turbo:before-cache', closeDropdowns);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const dropdown = document.activeElement?.closest('.ptc-jobs-dropdown[open]');
    if (dropdown) {
      dropdown.open = false;
      dropdown.querySelector('summary')?.focus();
    }
  });

  const styles = document.createElement('link');
  styles.rel = 'stylesheet';
  styles.href = bannerOrigin + '/jobboardly-global.css';
  styles.dataset.turboPermanent = '';
  styles.id = 'ptc-board-styles';
  document.head.append(styles);

  // Native fragment navigation can precede the board stylesheet and web fonts.
  // Reuse the target's scroll-margin, but never pull a reader back after input.
  let fragment;
  function alignFragment() {
    const target = fragment;
    if (!target) return;
    requestAnimationFrame(async () => {
      await document.fonts.ready;
      if (fragment === target && target.isConnected && target.matches(':target')) {
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
  }
  function trackFragment() {
    fragment = document.querySelector('.pcs-state-page :target');
    alignFragment();
  }
  for (const event of ['pointerdown', 'wheel', 'keydown', 'touchstart']) {
    window.addEventListener(event, () => { fragment = null; }, { passive: true });
  }
  document.addEventListener('load', event => {
    if (event.target.id === 'ptcs-global-stylesheet') alignFragment();
  }, true);
  window.addEventListener('load', alignFragment);
  window.addEventListener('hashchange', trackFragment);
  document.addEventListener('turbo:load', trackFragment);
  document.addEventListener('DOMContentLoaded', trackFragment, { once: true });
  trackFragment();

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
  import('https://ptbackend-topaz.vercel.app/contact-forms.js').catch(error => {
    console.error('PT Compact States: contact forms failed to load', error);
  });
})();
