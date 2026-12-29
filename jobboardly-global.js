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
  function benefitDestination(href) {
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
    url.pathname = '/custom-job-search';
    return url.href;
  }
  function routeBenefitPage() {
    const destination = benefitDestination(location.href);
    if (destination) location.replace(destination);
  }
  document.addEventListener('turbo:load', routeBenefitPage);
  routeBenefitPage();

  function fixStateSearch() {
    const guide = document.querySelector('.pcs-state-page[data-state]');
    const state = guide?.querySelector('.native-jobs-intro[id]')?.id.match(/^([a-z]{2})-jobs$/i)?.[1].toUpperCase();
    if (state) {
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
  const alertStates = {
    Alabama: 3634,
    Alaska: 3664,
    Arizona: 3655,
    Arkansas: 3618,
    California: 3650,
    Colorado: 3651,
    Connecticut: 3635,
    Delaware: 3620,
    "District of Columbia": 3619,
    Florida: 3621,
    Georgia: 3622,
    Hawaii: 3663,
    Idaho: 3656,
    Illinois: 3637,
    Indiana: 3638,
    Iowa: 3636,
    Kansas: 3623,
    Kentucky: 3665,
    Louisiana: 3624,
    Maine: 3639,
    Maryland: 3625,
    Massachusetts: 3666,
    Michigan: 3640,
    Minnesota: 3641,
    Mississippi: 3627,
    Missouri: 3626,
    Montana: 3657,
    Nebraska: 3642,
    Nevada: 3653,
    "New Hampshire": 3643,
    "New Jersey": 3644,
    "New Mexico": 3652,
    "New York": 3645,
    "North Carolina": 3628,
    "North Dakota": 3658,
    Ohio: 3646,
    Oklahoma: 3629,
    Oregon: 3659,
    Pennsylvania: 3667,
    "Rhode Island": 3647,
    "South Carolina": 3630,
    "South Dakota": 3660,
    Tennessee: 3631,
    Texas: 3632,
    Utah: 3654,
    Vermont: 3648,
    Virginia: 3668,
    Washington: 3661,
    "West Virginia": 3633,
    Wisconsin: 3649,
    Wyoming: 3662,
  };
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
    const count = group.querySelectorAll("input:checked").length;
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
    const states = Object.entries(alertStates).map(([name, id]) => [
      name,
      `Region-${id}`,
      selected.delete(`Region-${id}`),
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
      fixSearchLinks();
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
    ['Physical Therapist Assistant (PTA)', '/custom-job-search?profession=PTA']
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
