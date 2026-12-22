# Tutorial videos and Tutorial page

Siralim Atlas includes a simplified, video-first Tutorial page and two captioned walkthrough cuts showing the planner, simulator, optimizer, Compare, Playbook, 13-tab Codex/Data, Settings and build-context submission flow on the final **Siralim Industrial** UI.

- **Live Tutorial page:** https://irulansb.github.io/siralim-atlas/#/tutorial (route `#/tutorial`, linked only from the Home toolbar).
- **Media folder:** `public/media/tutorial/` (served at `./media/tutorial/...`).
- **Hosting behavior:** GitHub Markdown cannot inline MP4 files. The README links the tutorial poster image to the live Tutorial page; [GitHub Releases](https://github.com/IrulanSB/siralim-atlas/releases/tag/v3.0.0) is the download fallback for the MP4 cuts. The PWA intentionally excludes `media/tutorial/**` from install-time precache, so videos stream on demand rather than bloating offline storage.

## Cuts

The current cuts are **shorter** than the previous recordings and were re-captured against the final industrial UI: roughly **3:30** for the Feature Tour and **~10:00** for the Complete Tutorial (exact durations are measured from the final MP4s and shown on the Tutorial page).

| Cut | Approx. length | Video files | Poster | Captions | Purpose |
| --- | --- | --- | --- | --- | --- |
| **Feature Tour** (`highlight`, default) | ~3:30 | `tutorial-highlight-1080p.mp4`, `tutorial-highlight-720p.mp4` | `poster-highlight.jpg` | `tutorial-highlight.en.vtt`, `tutorial-highlight.en.srt` | Every headline feature in a quick tour |
| **Complete Tutorial** (`full`) | ~10:00 | `tutorial-full-1080p.mp4`, `tutorial-full-720p.mp4` | `poster-full.jpg` | `tutorial-full.en.vtt`, `tutorial-full.en.srt` | Every feature, end to end, in order |

Also in `public/media/tutorial/`: `preview.gif` (README-friendly 960 px loop) and `transcript.md` (timestamped captions as Markdown). The Tutorial page links `transcript.md` and the poster for the active cut. Asset names are unchanged so existing links and downloads keep working; `timeline.json` is rewritten with measured timings and file sizes by the production pipeline. **Current chapter timestamps come from the Tutorial page and `src/features/tutorial/timeline.json`**, not from this document.

Format: 1920x1080 master, 720p alternate, 30 fps, H.264/AAC MP4. The videos have **music only, no voice narration**; bold captions are burned in and also provided as soft WebVTT/SRT tracks for accessibility and silent viewing.

## Chapters and timeline

Chapter titles, chapter counts and exact start/end timestamps come from `src/features/tutorial/timeline.json`, which the production pipeline writes alongside the final MP4s; the Tutorial page reads that file so its chapters and transcript always match the published video. The new cuts use the final industrial UI flows (Home Builds/Shared, unified Workbench with inline fusion and docked picker, background Optimize jobs, Upgrade diff, Playbook rail, 13-tab Codex + Data, build-context Submit). Because timestamps shift whenever a cut is re-rendered or re-captured, this guide intentionally avoids duplicating per-chapter start times or fixed chapter counts - use the Tutorial page as the source of truth for current chapters, durations and transcript lines.

`src/features/tutorial/tutorialData.ts` also sanitizes any legacy chapter links in an older `timeline.json` (`/guides*` and `/submit` -> Home, `/data` -> `/codex?tab=data`) so chapter links never point at retired routes; once new media/timeline are generated, the current chapter routes are used directly.

## Tutorial page features

The in-app Tutorial page (`#/tutorial`) is deliberately video-first and compact:

- **Header:** title, "Two cuts · music + captions" subtitle and an **Open the app** external link.
- **Cut switcher:** two cards (**Feature Tour** default, **Complete Tutorial**) with icons, short taglines (Quick tour / Full walkthrough) and durations from `timeline.json`, plus a sliding active indicator; arrow/Home/End keys move between cuts. Selecting a cut keeps a matching active chapter when the other cut has it, otherwise starts at the first chapter (paused, never autoplay).
- **Player area:** poster-backed HTML5 video with native controls, a large Play overlay when paused, chapter marker rail under the player, elapsed/duration clock, **Now playing** chapter title + time, and download chips for the active cut: **1080p MP4**, **720p MP4**, **VTT**, **SRT** (tooltips carry file details/sizes from `timeline.json`).
- **Chapters rail:** chapter count/duration header and a list of chapter **titles + times only**; clicking a chapter seeks and plays, and the active chapter highlights and scrolls into view.
- **Quick start:** five linked cards - Pick or import a build, Pick a specialization, Fill traits and fuse inline, Simulate and replay, Playbook and submit - so the app can be used without watching the videos.
- **Transcript:** a collapsed `<details>` summary showing duration and line count; expanding reveals chapter sections with timestamp buttons that seek the player, plus links to `transcript.md` and the active poster.
- **Deep links:** `#/tutorial?cut=highlight`, `#/tutorial?cut=full` and `#/tutorial?cut=<cut>&chapter=<id>`; legacy aliases normalize (`tour`/`feature` -> `highlight`, `complete`/`tutorial` -> `full`), and a chapter id that belongs only to the other cut switches cuts automatically so cross-cut links land on the right chapter.
- **Accessibility and honesty:** keyboard-accessible cut tabs, chapter buttons, timeline segments and transcript timestamps; reduced-motion safe; the header labels the cuts "Two cuts · music + captions" (no voice narration). Videos are not part of the offline precache (streamed on demand). The tutorial describes modeled simulator behavior honestly and uses Simulated wording for model output.

## Production and maintenance

- Source timeline/chapter config: `scripts/tutorial/timeline.config.mjs` and `scripts/tutorial/timeline-lib.mjs`; state snapshot in `scripts/tutorial/timeline-state.json`. Media output is written to `public/media/tutorial/`; `src/features/tutorial/timeline.json` is the generated runtime manifest (`version`, `cuts`, chapters, transcripts, file sizes).
- Production scripts in `scripts/tutorial/` were updated for the Siralim Industrial UI: `build-video.mjs`, `capture-tutorial.mjs`, `overlay.mjs`, `capture-kit.mjs`, scene scripts under `scripts/tutorial/scenes/`, `generate-music.py`, `write-placeholder.mjs`, `verify-tutorial.mjs`, and the guide-free `seed.mjs` (four ordinary demo builds: Hell Knight Endgame/Mid, Animator, Pyromancer). `verify-tutorial.mjs` checks the current asset names, captions/tracks, timeline consistency and page assets.
- Placeholder manifest writer: `node scripts/tutorial/write-placeholder.mjs` (used before MP4 generation; writes `source: "placeholder"`). The full production script records Playwright shots from the final UI, trims/muxes MP4s, generates posters/captions/transcript/preview GIF and overwrites `timeline.json` with real timings and `files` sizes. Videos are media assets, not PWA precache entries (see `vite.config.ts` `globIgnores`).
- When cuts are re-rendered: run the tutorial production scripts, confirm `verify-tutorial.mjs` passes, review the Tutorial page, and refresh `docs/screenshots/tutorial.png` with `node scripts/tutorial/capture-docs-screenshots.mjs --only=tutorial`.
- Documentation screenshots live under `docs/screenshots/` (including `tutorial.png`) and are captured from a dev or preview build with `scripts/tutorial/capture-docs-screenshots.mjs`; see [DEPLOYMENT.md](DEPLOYMENT.md) and [screenshots/README.md](screenshots/README.md).
- GitHub Releases (`v3.0.0`) attaches the MP4 cuts/posters/captions for GitHub-native downloads, because README Markdown cannot play MP4 inline. The live Tutorial page remains the primary player.
- The Tutorial page and timeline are maintained by the site owner; they describe the current snapshot behavior, so update chapter copy and re-run production tooling if a featured flow changes.
