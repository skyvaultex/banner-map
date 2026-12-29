# PTCompactStates custom search

## Local preview

From the repository root run `python -m http.server 8000 --bind 127.0.0.1` and open `http://127.0.0.1:8000/job-search-test-page.html`. The preview requests the real public JobBoardly feed, without credentials. Job links navigate to the canonical listing. Do not use `file://` for CORS testing.

## Hosting and opt-in integration (only after approval)

`node scripts/build-search.mjs` builds `dist/` without dependencies. `vercel.json` selects this command and output directory. Use a clean output directory for release. The build copies root HTML, SVG, CSS and JS (including the standalone preview) and rewrites only the built loader to reference SHA-256-fingerprinted search JS and CSS. Do not edit `dist/` or paste a fingerprinted URL into JobBoardly. The loader itself revalidates on each visit. The root preview intentionally exercises the standalone, unhashed path.

1. After deployment approval, verify the Vercel project uses the repository build settings. Check `/`, `/compact-map.html`, existing embeds and `https://banner-map.vercel.app/jobboardly-job-search-loader.js`. Check the two hashed URLs from **that loader** for HTTP 200, correct MIME types, and `Cache-Control: public, max-age=31536000, immutable`. Confirm the loader has `max-age=0, must-revalidate`. The new output publishes only root web assets; check for any external dependencies on other repository paths before rollout. Actual Vercel headers require live verification.
2. Use the existing JobBoardly page at `https://www.ptcompactstates.com/custom-job-search`. The loader accepts `/custom-job-search` and `/s/custom-job-search`, each with or without a trailing slash. Do not edit the native `/jobs` page. Replace the existing feature-branch loader URL in place, not by adding another loader. The resulting page-specific HTML should be:

```html
<div data-ptc-job-search><a href="https://www.ptcompactstates.com/jobs">Browse all jobs on PTCompactStates.com</a></div>
<script defer src="https://banner-map.vercel.app/jobboardly-job-search-loader.js"></script>
```

3. If page HTML strips scripts, keep only the div there and use the same script tag in JobBoardly’s custom footer code, after the mount. Prefer page-specific code. Requires permission to load scripts/styles from the asset origin and connect to `https://www.ptcompactstates.com`. Do not weaken global security settings. The loader is a classic script, requires the marker to exist when it runs, and ignores other paths. Verify via a full page load; if JobBoardly uses partial navigation ensure the loader runs after page insertion or use a full navigation link. Do not paste JS inline since the asset base comes from the loader URL.
4. With browser caching enabled, navigate from the map to `?state=CA` twice. Confirm the map announces the selection, one `/jobs.json` request starts alongside the search assets, the second visit reuses the hashed assets, and Back/Forward restores filters. Verify Browse all jobs resets to `/custom-job-search` retaining only the selected state. Check the native `/jobs` fallback on failure or without JavaScript, mobile controls, and Retry (one new request per attempt). On `/jobs` and the homepage verify no search assets or inventory are requested by the loader. Do not add a homepage feed preload or a global preconnect. Restore the previous loader URL to roll back the JobBoardly change; revert the Vercel deployment separately if necessary.

## Source checks (2026-12-15)

- `https://www.ptcompactstates.com/jobs.json`: JSON array, 38 jobs, same body with `?page=2&per_page=2`. The apex URL instead returned HTTP 200 HTML. CORS allowed `https://banner-map.vercel.app`; Brave rendered the live response with local files intercepted at that origin. No API key. Recheck completeness if JobBoardly changes the feed; pagination here slices the returned array only, ten per page.
- `categories[].name`: Physical Therapist (PT) 20, Physical Therapist Assistant (PTA) 18. No structured work or practice categories; all nine options show disabled zero counts. Neither `fulltime` nor words in the description imply a category. `optionsFor` discovers additional recognized profession labels from real category names; extend its vocabulary for new titles. Selection is OR within groups and AND between groups. Counts apply the other groups. A selected zero-count option remains removable.
- `location` was `onsite`, not a state. Use `company.location` as the feed's reported location, not proof of a job site. Support city/state, state codes, and explicit US state records (including Tennessee, United States). Reject conflicting regions, foreign suffixes, and ambiguous city-only labels. Never infer from free text. Unknowns remain visible without geographic filters. All 38 records resolved at inspection; 23 matched active jurisdictions.
- [PT Compact Commission — Compact Privilege Availability](https://ptcompact.org/ptc-states): 38 actively issuing/accepting jurisdictions, including DC. Maine, Michigan and Rhode Island were enacted only. Recheck the issuing list before release and periodically update `active` and tests. This filter concerns location, not personal licensing eligibility.

## Tests

`node --test tests/job-search.test.js` runs the dependency-free logic tests (browser case skipped). For the optional browser check on Linux, with Brave installed and a recent Node version, use a fresh temporary directory outside the repository:

```sh
TOOLS=$(mktemp -d)
npm install --prefix "$TOOLS" --ignore-scripts --no-audit --no-fund playwright-core @axe-core/playwright
NODE_PATH="$TOOLS/node_modules" PTC_BROWSER=/usr/bin/brave node --test tests/job-search.test.js
```

The browser test intercepts requests with local assets and fixtures. It checks loader isolation and deduplication, HTTP failure/retry, counts, empty results, fallback, filter and pagination history, collapsed mobile controls, overflow and axe at 1280, 375 and 320 px. Also manually check keyboard focus, screen reader announcements, and long real job titles. Try `?profession=PT&compact=1&page=2`, refresh, remove a chip, and navigate Back and Forward. Use offline mode and reload to verify retry and native fallback.

Run all suites with `node --test tests/*.test.js` using the same browser environment, plus `node scripts/verify-compact-map.mjs`, `node scripts/verify-jobboardly-integration.mjs` and `node scripts/verify-banner-responsive.mjs`. The responsive script hardcodes Windows Brave; on Linux substitute `/usr/bin/brave` in memory. The browser suite tests the generated loader on a simulated stable origin, including duplicate tags, early network rejection, manual retry and map status feedback.
