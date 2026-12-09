# PT Compact States Map validation

## Result

The local preview passes the destination, responsive-layout, iframe-sizing, and keyboard-focus checks. No live JobBoardly page was changed and nothing was deployed.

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

The iframe height tracked the embedded content at each tested width:

| Viewport width | Iframe height | Embedded content height |
| ---: | ---: | ---: |
| 320 | 483px | 482px |
| 390 | 504px | 503px |
| 768 | 645px | 644px |
| 1024 | 795px | 795px |
| 1440 | 908px | 907px |

The iframe body and SVG state labels use Inter (with system fallbacks); Inter loaded successfully in both documents during browser validation. Active state fills are gold, while states without active privileges now use the same navy as the map background, with white borders and legible white labels. The duplicate map title was removed from the iframe while retaining an accessible main landmark name and the SVG's accessible title and description.

Keyboard Tab navigation enters the embedded SVG and focuses a state link. The focused state receives the same enhanced path stroke and drop-shadow used for pointer hover. Northeast callout links also have matching hover and `:focus-visible` styles.

## Automated checks

`node scripts/verify-compact-map.mjs` passed: 51 directory destinations, 60 map anchors, unchanged geometry and participation selectors, and validated iframe message handling. The integration ignores messages with a wrong origin, wrong source window, invalid type/version, or out-of-range height.

## Local preview and JobBoardly setup

- Preview page: `compact-map-preview.html` (wraps the local map page and native directory/resources).
- Vercel-hosted map files: `compact-map.html` and `compact-map.svg`.
- Paste `compact-map-jobboardly.html` into the JobBoardly page HTML; keep the JobBoardly page's single H1 and do not add another H1 to the snippet.
- The JobBoardly HTML snippet contains its scoped styles. Add only `compact-map-global.js` to Global JS.

The iframe URL points to the existing Vercel project. The project has not been deployed, so the hosted URL will serve these new files only after approval and a later deployment.
