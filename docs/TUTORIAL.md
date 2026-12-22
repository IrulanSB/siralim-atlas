# Tutorial videos and Tutorial page

Siralim Atlas includes a simplified, video-first Tutorial page and two captioned walkthrough cuts showing the planner, simulator, optimizer, Compare, Playbook, Codex, Data ledger and submission flow end to end.

- **Live Tutorial page:** https://irulansb.github.io/siralim-atlas/#/tutorial (route `#/tutorial`)
- **Media folder:** `public/media/tutorial/` (served at `./media/tutorial/...`)
- **Hosting behavior:** GitHub Markdown cannot inline MP4 files. The README links the tutorial poster image to the live Tutorial page; GitHub Releases (v2.1.0) is the download fallback for the MP4 cuts. The PWA intentionally excludes `media/tutorial/**` from install-time precache, so videos stream on demand rather than bloating offline storage.

## Cuts

| Cut | Length | Video files | Poster | Captions | Purpose |
| --- | --- | --- | --- | --- | --- |
| **Feature Tour** (`highlight`, default) | 4:30 | `tutorial-highlight-1080p.mp4`, `tutorial-highlight-720p.mp4` | `poster-highlight.jpg` | `tutorial-highlight.en.vtt`, `tutorial-highlight.en.srt` | Every headline feature in four and a half minutes |
| **Complete Tutorial** (`full`) | 12:50 | `tutorial-full-1080p.mp4`, `tutorial-full-720p.mp4` | `poster-full.jpg` | `tutorial-full.en.vtt`, `tutorial-full.en.srt` | Every feature, end to end, in order |

Also in `public/media/tutorial/`: `preview.gif` (README-friendly 960 px loop) and `transcript.md` (timestamped captions as Markdown). The Tutorial page links `transcript.md` and the poster for the active cut. The cuts were re-captured against the redesigned Obsidian Codex UI with the same asset names; `timeline.json` is rewritten with measured timings and file sizes, and the page stays the source of truth for current timestamps.

Format: 1920x1080 master, 720p alternate, 30 fps, H.264/AAC MP4. The videos have **music only, no voice narration**; captions are burned in and also provided as soft WebVTT/SRT tracks for accessibility and silent viewing. Tutorial videos: Feature Tour 4:30 + Complete Tutorial 12:50 (music + captions, no voice-over).

## Chapters

Chapter titles and exact start/end timestamps come from `src/features/tutorial/timeline.json`, which the production pipeline writes alongside the MP4s; the Tutorial page reads that file so its chapters and transcript always match the published video. Timestamps can shift slightly if a cut is re-rendered or re-captured - use the Tutorial page as the source of truth for current timestamps.

### Feature Tour (`highlight`, 7 chapters)

| Start | Chapter | Summary |
| ---: | --- | --- |
| 0:00 | **Start here** | What Siralim Atlas is and the fastest route through the app. |
| 0:20 | **Builds & Atlas guides** | Saved build cards, the 12-guide Atlas showcase, opening a guide and saving a stage snapshot. |
| 0:49 | **Workbench, fusion & Upgrade** | Edit slots, open the full-screen Fusion Board, use pickers and the Advisor, then plan the next Atlas stage. |
| 1:56 | **Numbers & Optimizer** | Auto-picked scenario, outcome tiles, battle timeline and replay, then run the optimizer and inspect ranked results. |
| 2:54 | **Compare builds** | Arena verdict board, scenario tabs, visual metric bars, Why cards and replay. |
| 3:20 | **Playbook, Codex & Data** | Playbook pages and exports, Codex trait previews and icons, Data overview and explorer. |
| 3:59 | **Submit, mobile & wrap-up** | Split-screen submission flow, 390 px phone layout, offline PWA and next steps. |

### Complete Tutorial (`full`, 13 chapters)

| Start | Chapter | Summary |
| ---: | --- | --- |
| 0:00 | **Start here** | What Siralim Atlas is, the numbers behind it and the route through the tutorial. |
| 0:33 | **Builds home** | Saved build cards, rows/cards toggle, filters, build menu, Atlas showcase and import. |
| 1:28 | **Inside an Atlas guide** | Hero and party strip, stage stepper, loadout, team rules, commentary, evidence and saving a stage snapshot. |
| 2:30 | **Workbench & editing** | Open a saved build, edit the six slot sections, search pickers, open the Fusion Board, use the Advisor and manage Checks/Undo. |
| 4:44 | **Upgrade plan** | Pick a target stage, review cost tiles and the checklist, apply actions and undo safely. |
| 5:33 | **Numbers simulator** | Auto-picked scenario, outcome tiles, battle timeline and Battle Replay, coverage and settings. |
| 6:47 | **Fusion optimizer** | Scoring, pool, locks and rules; watch the scrying orb, read ranked results, replay the sim and save a copy. |
| 8:05 | **Compare builds** | Arena verdict board, scenario drawer, contenders, Why cards, metric bars, share links and replay. |
| 9:07 | **Playbook** | Full and Compact modes, section jumps, check-off progress, exports and printing. |
| 10:10 | **Codex** | Search/filter creatures, trait preview popovers, spell detail and animated reference statuses. |
| 10:58 | **Data ledger** | Coverage, source labels, scenario readiness, the Data explorer and open gaps. |
| 11:28 | **Submit & Shared builds** | Build a legal submission, pass preflight, preview the public card and understand owner review. |
| 12:21 | **Mobile, PWA & wrap-up** | 390 px phone layout, mobile navigation, installable offline PWA and where to go next. |

## Tutorial page features

The in-app Tutorial page (`#/tutorial`) is deliberately video-first and compact:

- **Header:** title, "Two cuts · music + captions" subtitle and an **Open the app** external link.
- **Cut switcher:** two cards (**Feature Tour** default, **Complete Tutorial**) with icons, names, short taglines, durations and a sliding active indicator; arrow keys move between cuts. Selecting a cut keeps a matching active chapter when the other cut has it, otherwise starts at the first chapter (paused, never autoplay).
- **Player area:** poster-backed HTML5 video with native controls, a large Play overlay when paused, chapter marker rail under the player, elapsed/duration clock, **Now playing** chapter title + time, and download chips for the active cut: **1080p MP4**, **720p MP4**, **VTT**, **SRT** (tooltips carry file details/sizes from `timeline.json`).
- **Chapters rail:** chapter count/duration header and a list of chapter **titles + times only** (7 for Feature Tour, 13 for Complete Tutorial); clicking a chapter seeks and plays, and the active chapter highlights and scrolls into view.
- **Quick start:** five linked cards - Pick a guide, Save or import, Shape the party, Test and optimize, Upgrade and submit - so the app can be used without watching the videos.
- **Transcript:** a collapsed `<details>` summary showing duration and line count; expanding reveals chapter sections with timestamp buttons that seek the player, plus links to `transcript.md` and the active poster.
- **Deep links:** `#/tutorial?cut=highlight`, `#/tutorial?cut=full` and `#/tutorial?cut=<cut>&chapter=<id>`; legacy aliases normalize (`tour`/`feature` → `highlight`, `complete`/`tutorial` → `full`), and a chapter id that belongs to the other cut switches cuts automatically so cross-cut links land on the right chapter.
- **Accessibility and honesty:** keyboard-accessible cut tabs, chapter buttons, timeline segments and transcript timestamps; reduced-motion safe; the header labels the cuts "Two cuts · music + captions" (no voice narration). Videos are not part of the offline precache (streamed on demand, as above).
- In the README and docs: README links `public/media/tutorial/poster-highlight.jpg` to the live Tutorial page; `docs/USAGE.md` references `docs/screenshots/tutorial.png`.

## Production and maintenance

- Source timeline/chapter config: `scripts/tutorial/timeline.config.mjs` and `scripts/tutorial/timeline-lib.mjs`. Media output is written to `public/media/tutorial/`; `src/features/tutorial/timeline.json` is the generated runtime manifest (`version`, `cuts`, chapters, transcripts, file sizes). Production tooling includes `scripts/tutorial/build-video.mjs`, `capture-tutorial.mjs`, `overlay.mjs`, `capture-kit.mjs`, scene scripts under `scripts/tutorial/scenes/`, `generate-music.py`, `verify-tutorial.mjs` and `write-placeholder.mjs`; scene recording scripts record the redesigned Obsidian Codex UI and keep the published asset names.
- Placeholder manifest writer: `node scripts/tutorial/write-placeholder.mjs` (used before MP4 generation; writes `source: "placeholder"`). The full production script records Playwright shots, trims/muxes MP4s, generates posters/captions/transcript/preview GIF and overwrites `timeline.json` with real timings and `files` sizes. The videos are media assets, not PWA precache entries (see `vite.config.ts` `globIgnores`).
- Documentation screenshots live under `docs/screenshots/` (`tutorial.png`, etc.) and are captured from a dev or preview build with `scripts/tutorial/capture-docs-screenshots.mjs`; see [DEPLOYMENT.md](DEPLOYMENT.md) and [screenshots/README.md](screenshots/README.md).
- GitHub Releases (v2.1.0) attaches the MP4 cuts/posters for GitHub-native downloads, because README Markdown cannot play MP4 inline. The live Tutorial page remains the primary player.
- The Tutorial page and timeline are maintained by the site owner; they describe the current snapshot behavior, so update chapter copy if a featured flow changes.
