# Native search — December 30, 2026 predeployment review

**Release review.** No Theme Builder publication, redirects, job edits or indexing changes. Approved native corrections: Arkansas and Massachusetts region settings, Rehab category and introductory content.

50 eligible routes: `/jobs` plus 38 geographic pages and 11 profession, work and setting pages. 13 geographic searches remain native. All 51 Compact Guides remain untouched. All other paths are outside the new registry. `/custom-job-search` retains its own entry point and gains Temp to Perm.

## Evidence and limits

- Compared all 62 native search-result sets by individual job path against a captured 1,597-job custom index. Followed pagination through 126 native HTML responses (62 geographic and 64 specialty); no duplicate paths within any set. This is a point-in-time comparison, not an atomic snapshot. Refresh before release if inventory or configuration changes materially.
- `/jobs` is separately gated by the native job board, visible job URLs and pagination, not included in the 62 landing-page comparisons. The staged replay showed 1,597 jobs. The native `/jobs?page=...` contract remains separate from ten-result `ptc_page` navigation.
- Local replay used the actual staged assets, captured JobBoardly HTML and browser bundle. All 62 search pages, `/jobs` and the Connecticut guide passed desktop routing checks; `/jobs`, CT, Skilled Nursing and Temp to Perm also ran at mobile width. Delayed module loading, navigation, paid flags (synthetic), dependency failure recovery, locked filters and clearing were checked. Project: 403 passed, including the 4,000-listing fixture and opt-in homepage DOM check. Backend: 78 passed. No skips.
- Post-correction sitemap: `/jobs` and all 113 `/s/` paths match the dashboard inventory. No URL, title, canonical, metadata, structured data or sitemap edits. Original headings, introductory copy and job links remain in the DOM. No Google re-indexing or ranking outcome is inferred.
- Runtime: wait for CSS, script, index and first render before hiding native controls/results. Verify the native state label and membership of visible server listings; require both directions when unpaginated. For paginated sets only the server-rendered slice can be checked without fetching extra pages per visitor. Re-audit full sets when changing eligibility. Unknown or conflicting parameters, native pagination, mismatches, user interaction during loading and failed dependencies retain native search. No JS means native pages as usual.
- `ptc_page` and search refinements use same-document history. Existing unrelated theme draft and unrelated working-tree edits are not part of this release. No checkout or job application was submitted.

## Geographic reconciliation

Missing = native-only; extra = custom-only. Equal counts do not guarantee equality. The route registry is an allowlist, not a two-letter wildcard.

| Path | Native | Custom | Missing | Extra | Decision |
|---|---:|---:|---:|---:|---|
| `/s/ak` | 9 | 9 | 0 | 0 | Enhance |
| `/s/al` | 5 | 5 | 0 | 0 | Enhance |
| `/s/ar` | 8 | 8 | 0 | 0 | Enhance: corrected to Arkansas |
| `/s/az` | 28 | 28 | 0 | 0 | Enhance |
| `/s/ca` | 187 | 184 | 3 | 0 | Native: membership differs |
| `/s/co` | 66 | 65 | 1 | 0 | Native: membership differs |
| `/s/ct` | 29 | 29 | 0 | 0 | Enhance |
| `/s/dc` | 11 | 5 | 6 | 0 | Native: six ambiguous Washington locations |
| `/s/de` | 7 | 7 | 0 | 0 | Enhance |
| `/s/fl` | 73 | 76 | 1 | 4 | Native: membership differs |
| `/s/ga` | 34 | 34 | 0 | 0 | Enhance |
| `/s/hi` | 15 | 15 | 0 | 0 | Enhance |
| `/s/ia` | 21 | 21 | 0 | 0 | Enhance |
| `/s/id` | 4 | 5 | 0 | 1 | Native: membership differs |
| `/s/il` | 48 | 48 | 0 | 0 | Enhance |
| `/s/in` | 34 | 33 | 1 | 0 | Native: membership differs |
| `/s/ks` | 33 | 33 | 0 | 0 | Enhance |
| `/s/ky` | 13 | 13 | 0 | 0 | Enhance |
| `/s/la` | 14 | 14 | 0 | 0 | Enhance |
| `/s/ma` | 77 | 78 | 0 | 1 | Native: location corrected; custom-only Middleboro listing c0a0257a |
| `/s/md` | 43 | 43 | 0 | 0 | Enhance |
| `/s/me` | 2 | 2 | 0 | 0 | Enhance |
| `/s/mi` | 28 | 26 | 2 | 0 | Native: membership differs |
| `/s/mn` | 33 | 34 | 0 | 1 | Native: membership differs |
| `/s/mo` | 15 | 15 | 1 | 1 | Native: different URLs despite equal counts |
| `/s/ms` | 4 | 4 | 0 | 0 | Enhance |
| `/s/mt` | 11 | 11 | 0 | 0 | Enhance |
| `/s/nc` | 44 | 44 | 0 | 0 | Enhance |
| `/s/nd` | 8 | 8 | 0 | 0 | Enhance |
| `/s/ne` | 5 | 5 | 0 | 0 | Enhance |
| `/s/nh` | 31 | 31 | 0 | 0 | Enhance |
| `/s/nj` | 74 | 74 | 0 | 0 | Enhance |
| `/s/nm` | 14 | 14 | 0 | 0 | Enhance |
| `/s/nv` | 6 | 6 | 0 | 0 | Enhance |
| `/s/ny` | 49 | 47 | 2 | 0 | Native: membership differs |
| `/s/oh` | 18 | 18 | 0 | 0 | Enhance |
| `/s/ok` | 27 | 27 | 0 | 0 | Enhance |
| `/s/or` | 40 | 40 | 0 | 0 | Enhance |
| `/s/pa` | 56 | 51 | 5 | 0 | Native: membership differs |
| `/s/ri` | 4 | 4 | 0 | 0 | Enhance |
| `/s/sc` | 43 | 43 | 0 | 0 | Enhance |
| `/s/sd` | 7 | 7 | 0 | 0 | Enhance |
| `/s/tn` | 33 | 33 | 0 | 0 | Enhance |
| `/s/tx` | 83 | 83 | 0 | 0 | Enhance |
| `/s/ut` | 8 | 8 | 0 | 0 | Enhance |
| `/s/va` | 61 | 62 | 0 | 1 | Native: membership differs |
| `/s/vt` | 13 | 13 | 0 | 0 | Enhance |
| `/s/wa` | 65 | 65 | 0 | 0 | Enhance |
| `/s/wi` | 8 | 8 | 0 | 0 | Enhance |
| `/s/wv` | 11 | 11 | 0 | 0 | Enhance |
| `/s/wy` | 5 | 5 | 0 | 0 | Enhance |

## Specialty routes — all eligible

| Path | ID | Matching job URLs in each set |
|---|---:|---:|
| `/s/acute-care` | 19900 | 29 |
| `/s/home-health` | 19901 | 137 |
| `/s/outpatient` | 19902 | 388 |
| `/s/per-diem` | 19896 | 134 |
| `/s/permanent` | 19898 | 36 |
| `/s/pt` | 19859 | 1071 |
| `/s/pta` | 19860 | 526 |
| `/s/rehab` | 19903 | 77 |
| `/s/skilled-nursing` | 19899 | 174 |
| `/s/temp-to-perm` | 19897 | 1 |
| `/s/travel` | 19895 | 355 |

## Rehab correction and rollback

JobBoardly Search Page 46206: Outpatient (19902) → Rehab (19903). Backed up and verified before update. Re-read all 13 editable configuration fields; only the category changed. Public results now match all 77 Rehab listings. The later approved introductory copy now describes rehabilitation jobs. Its wrapper and map link are unchanged.

Private backup (ignored, not part of the deploy): `ptbackend/.vercel/jobs-preview/rehab-46206-original.json`. SHA-256 `60dca640c1d7235d0251157bba2a10ea0c77474e6ecf235a23504b5fd2ac1f58`. If rollback is authorized, compare the current form against the backup first, then restore only the category if no other change intervened.

## Approved follow-up corrections

Read-back verified the Arkansas Region 3618, Massachusetts Region 3666 and Rehab intro against original form data. Backups and post-edit copies: `ptbackend/.vercel/jobs-preview/release/{ar,ma,rehab}.json` and `{ar,ma,rehab}-verified.json` (private). Restore only changed fields and only after comparing the current form with the corresponding verified copy. A frontend rollback does not revert CMS changes.

## Compact Guide exclusions

- `/s/alabama-pt-compact`
- `/s/alaska-pt-compact`
- `/s/arizona-pt-compact`
- `/s/arkansas-pt-compact`
- `/s/california-pt-compact`
- `/s/colorado-pt-compact`
- `/s/connecticut-pt-compact`
- `/s/delaware-pt-compact`
- `/s/florida-pt-compact`
- `/s/georgia-pt-compact`
- `/s/hawaii-pt-compact`
- `/s/idaho-pt-compact`
- `/s/illinois-pt-compact`
- `/s/indiana-pt-compact`
- `/s/iowa-pt-compact`
- `/s/kansas-pt-compact`
- `/s/kentucky-pt-compact`
- `/s/louisiana-pt-compact`
- `/s/maine-pt-compact`
- `/s/maryland-pt-compact`
- `/s/massachusetts-pt-compact`
- `/s/michigan-pt-compact`
- `/s/minnesota-pt-compact`
- `/s/mississippi-pt-compact`
- `/s/missouri-pt-compact`
- `/s/montana-pt-compact`
- `/s/nebraska-pt-compact`
- `/s/nevada-pt-compact`
- `/s/new-hampshire-pt-compact`
- `/s/new-jersey-pt-compact`
- `/s/new-mexico-pt-compact`
- `/s/new-york-pt-compact`
- `/s/north-carolina-pt-compact`
- `/s/north-dakota-pt-compact`
- `/s/ohio-pt-compact`
- `/s/oklahoma-pt-compact`
- `/s/oregon-pt-compact`
- `/s/pennsylvania-pt-compact`
- `/s/rhode-island-pt-compact`
- `/s/south-carolina-pt-compact`
- `/s/south-dakota-pt-compact`
- `/s/tennessee-pt-compact`
- `/s/texas-pt-compact`
- `/s/utah-pt-compact`
- `/s/vermont-pt-compact`
- `/s/virginia-pt-compact`
- `/s/washington-dc-pt-compact`
- `/s/washington-pt-compact`
- `/s/west-virginia-pt-compact`
- `/s/wisconsin-pt-compact`
- `/s/wyoming-pt-compact`
