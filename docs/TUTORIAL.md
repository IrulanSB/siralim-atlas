# Tutorial videos and Tutorial page

Siralim Atlas includes an in-app Tutorial page and two captioned walkthrough cuts showing the planner, simulator, optimizer, Compare, Playbook, Codex, Data ledger and submission flow end to end.

- **Live Tutorial page:** https://irulansb.github.io/siralim-atlas/#/tutorial (route `#/tutorial`)
- **Media folder:** `public/media/tutorial/` (served at `./media/tutorial/...`)
- **Hosting behavior:** GitHub Markdown cannot inline MP4 files. The README links the tutorial poster image to the live Tutorial page; GitHub Releases (v2.0.0) is the download fallback for the MP4 cuts. The PWA intentionally excludes `media/tutorial/**` from install-time precache, so videos stream on demand rather than bloating offline storage.

## Cuts

| Cut | Length | Video files | Poster | Captions | Purpose |
| --- | --- | --- | --- | --- | --- |
| **Feature Tour** (`highlight`) | 4:30 | `tutorial-highlight-1080p.mp4`, `tutorial-highlight-720p.mp4` | `poster-highlight.jpg` | `tutorial-highlight.en.vtt`, `tutorial-highlight.en.srt` | Every headline feature in four and a half minutes |
| **Complete Tutorial** (`full`) | 12:50 | `tutorial-full-1080p.mp4`, `tutorial-full-720p.mp4` | `poster-full.jpg` | `tutorial-full.en.vtt`, `tutorial-full.en.srt` | Every feature, end to end, in order |

Also in `public/media/tutorial/`: `preview.gif` (README-friendly 960 px loop), `transcript.md` (timestamped captions as Markdown), eight feature-card thumbnails (`shot-guides.jpg`, `shot-workbench.jpg`, `shot-numbers.jpg`, `shot-compare.jpg`, `shot-playbook.jpg`, `shot-codex.jpg`, `shot-data.jpg`, `shot-submit.jpg`) and any downloadable transcript copies generated with the media.

Format: 1920x1080 master, 720p alternate, 30 fps, H.264/AAC MP4. The videos have **music only, no voice narration**; captions are burned in and also provided as soft WebVTT/SRT tracks for accessibility and silent viewing.

## Chapters

Chapter titles, summaries and exact start/end timestamps come from `src/features/tutorial/timeline.json`, which the production pipeline writes alongside the MP4s; the Tutorial page reads that file so its chapter list and transcripts always match the published video. Timestamps can shift slightly if a cut is re-rendered - use the Tutorial page as the source of truth for current timestamps.

### Feature Tour (`highlight`, 7 chapters)

1. **Start here** - what Siralim Atlas is and the fastest route through the app.
2. **Builds & Atlas guides** - Saved builds on this device, the 12-guide Atlas library and saving a stage snapshot.
3. **Workbench, fusion & Upgrade** - edit slots and fusions with Advisor guidance, then apply the next Atlas stage.
4. **Numbers & Optimizer** - read modeled metrics, switch scenarios, run the optimizer and inspect ranked results.
5. **Compare builds** - auto-filled tray, smart benchmark scenarios, overview matrix and deltas.
6. **Playbook, Codex & Data** - Playbook pages, Codex search and the Data ledger in one sweep.
7. **Submit, mobile & wrap-up** - owner-review submission flow, 390 px phone layout, offline PWA and next steps.

### Complete Tutorial (`full`, 13 chapters)

1. **Start here** - what Siralim Atlas is, the numbers behind it and the route through the tutorial.
2. **Builds home** - saved builds, rows/cards, filters, row menu, import and export.
3. **Inside an Atlas guide** - stage stepper, loadout, team rules, commentary, evidence and saving a stage snapshot.
4. **Workbench & editing** - open a saved build, edit slots, pick creatures/fusions, browse Artifacts, use the Advisor and manage Checks/Undo.
5. **Upgrade plan** - pick a target stage, review the checklist, apply actions and undo safely.
6. **Numbers simulator** - read metrics, inspect damage sources, switch scenarios, run a modeled fight and tune settings.
7. **Fusion optimizer** - scoring, pool, locks and rules; run the optimizer, read ranked results and save a copy.
8. **Compare builds** - auto-filled tray, smart scenarios, overview matrix, scenario tabs, rationale and share links.
9. **Playbook** - Full and Compact modes, section jumps, check-off progress, exports and printing.
10. **Codex** - search/filter creatures, detail sheets, spell filters and reference tables.
11. **Data ledger** - coverage, source labels, scenario readiness, the Shared count and open gaps.
12. **Submit & Shared builds** - build a legal submission, pass preflight, preview the public card and understand owner review.
13. **Mobile, PWA & wrap-up** - 390 px phone layout, mobile navigation, installable offline PWA and where to go next.

## Tutorial page features

The in-app Tutorial page (`#/tutorial`) provides:

- Two selectable cuts (**Feature Tour** default and **Complete Tutorial**), switchable from the page or `?cut=highlight` / `?cut=full`; a poster-backed HTML5 video player with soft WebVTT captions and burned-in captions.
- Deep links per chapter: `#/tutorial?cut=full&chapter=guides` (a chapter id that belongs to the other cut switches cuts automatically), plus chapter timestamp buttons that seek the video and an app link (`Open ...`) for the route demonstrated there.
- Full timestamped transcript per cut rendered from `timeline.json` (chapter headings plus caption lines), plus a Markdown transcript link.
- Resource list for the active cut: 1080p MP4, 720p MP4, WebVTT, SRT, poster frame, Markdown transcript and preview GIF (files with sizes when the build wrote them into `timeline.json`).
- Five-step offline quick start, eight feature cards with thumbnails and app links, and external links (live app, GitHub repository, Releases, Siralim Wiki).
- Keyboard-accessible controls, reduced-motion friendliness and responsive layout for phone and desktop.
- A note that the cuts use music and captions with no voice narration, and that videos are not part of the offline precache.
- In the README and docs: README links `public/media/tutorial/poster-highlight.jpg` to the live Tutorial page; docs/USAGE references `docs/screenshots/tutorial.png`.

## Production and maintenance

- Source timeline/chapter config: `scripts/tutorial/timeline.config.mjs` and `scripts/tutorial/timeline-lib.mjs`. Media output is written to `public/media/tutorial/`; `src/features/tutorial/timeline.json` is the generated runtime manifest (`version`, `cuts`, chapters, transcripts, file sizes).
- Placeholder manifest writer: `node scripts/tutorial/write-placeholder.mjs` (used before MP4 generation; writes `source: "placeholder"`). The full production script records Playwright shots, trims/muxes MP4s, generates posters/captions/transcript/preview GIF and overwrites `timeline.json` with real timings and `files` sizes. The videos are media assets, not PWA precache entries (see `vite.config.ts` `globIgnores`).
- Documentation screenshots live under `docs/screenshots/` (`tutorial.png`, etc.) and are captured from a preview build with `scripts/tutorial/capture-docs-screenshots.mjs`; see [DEPLOYMENT.md](DEPLOYMENT.md).
- GitHub Releases (v2.0.0) should attach the MP4 cuts/posters if you want GitHub-native downloads, because README Markdown cannot play MP4 inline. The live Tutorial page remains the primary player.
- The Tutorial page and timeline are maintained by the site owner; they describe the current snapshot behavior, so update chapter copy if a featured flow changes.
