# PT Compact States Map validation

## Result

The local preview passes the destination, responsive-layout, iframe-sizing, and keyboard-focus checks. No live JobBoardly page was changed or deployed as part of this update.

## State destinations

- The native HTML directory contains 51 unique guide links: 50 states and Washington, DC.
- All 51 paths match the current `ptcompactstates.com` sitemap.
- The standalone SVG contains 60 links: 51 state shapes and 9 Northeast callouts. Every link matches a directory destination and targets `_top`.
- Washington, DC uses `/s/washington-dc-pt-compact`.
- State path geometry, Northeast label positions, and the original active-state selector set match `pt-compact-map.svg`. Only the map presentation colors and guide-link metadata were changed.

## Responsive and keyboard checks

Tested the local JobBoardly layout at 320, 390, 768, 1024, and 1440 CSS pixels:

| Viewport width | Horizontal overflow | State-directory columns | Embedded map links |
| ---: | :---: | ---: | ---: |
| 320 | None | 2 | 60 |
| 390 | None | 2 | 60 |
| 768 | None | 4 | 60 |
| 1024 | None | 5 | 60 |
| 1440 | None | 6 | 60 |

The iframe tracks the embedded content height, with a 420px minimum on narrow screens:

| Viewport width | Iframe height | Embedded content height |
| ---: | ---: | ---: |
| 320 | 484px | 484px |
| 390 | 505px | 505px |
| 768 | 622px | 622px |
| 1024 | 758px | 758px |
| 1440 | 859px | 859px |

The map wrapper carries the existing `ptc-tb ptc-tb--full-bleed` classes. Its map integration reapplies a viewport-width breakout after the site's generic width reset, keeping the map edge-to-edge while the directory remains centered.

On the live page, a temporary DOM check at 320, 390, 768, 1024, and 1440 viewport widths confirmed the map wrapper aligned to the viewport's left edge and matched its available width without increasing document overflow. The page itself has unrelated existing overflow from the mobile toggle at 320px and desktop header links at 1024px; these are outside the map and were not changed.

The map iframe contains the map, its usage caption, the introduction and a single legend directly beneath the map. The native JobBoardly HTML does not add another legend after the resources. The state directory has an explicit white background for readable contrast on the branded page. The map is 90% width on desktop and returns to full width on narrow screens. The JobBoardly H1 remains visible in a full-bleed navy title band styled to flow directly into the map.

The iframe body and SVG state labels use Inter (with system fallbacks); Inter loaded successfully in both documents during browser validation. Active state fills are gold, while states without active privileges now use the same navy as the map background, with white borders and legible white labels. The duplicate map title was removed from the iframe while retaining an accessible main landmark name and the SVG's accessible title and description.

Keyboard Tab navigation enters the embedded SVG and focuses a state link. The focused state receives the same enhanced path stroke and drop-shadow used for pointer hover. Northeast callout links also have matching hover and `:focus-visible` styles.

## Automated checks

`node scripts/verify-compact-map.mjs` passed: 51 directory destinations, 60 map anchors, unchanged geometry and participation selectors, and validated iframe message handling. The integration ignores messages with a wrong origin, wrong source window, invalid type/version, or out-of-range height.

## Local preview and JobBoardly setup

- Preview page: `compact-map-preview.html` (wraps the local map page and native directory/resources).
- Vercel-hosted map files: `compact-map.html` and `compact-map.svg`.
- Paste `compact-map-jobboardly.html` into the JobBoardly page HTML; keep the JobBoardly page's single H1 and do not add another H1 to the snippet.
- The snippet contains its scoped styles and inline map integration, so no Global CSS or Global JS changes are required.

The iframe URL points to the existing Vercel project. The map assets are already hosted there; apply the updated snippet in the JobBoardly page HTML builder.
