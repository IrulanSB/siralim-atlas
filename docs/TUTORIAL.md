# Tutorial: one walkthrough video + visual step-by-step tutorials

Siralim Atlas has a compact Tutorial page at **https://irulansb.github.io/siralim-atlas/#/tutorial** (route `#/tutorial`, linked from the Home toolbar and the app-wide footer). It combines **one short walkthrough video** with **fully visual step-by-step tutorials** and linked **Quick Start routes** into the live app. There is **only one walkthrough video** — no second video, no video selector and no separate video-specific URL; every visitor sees the same short walkthrough.

- **Media folder:** `public/media/tutorial/` (served at `./media/tutorial/...`). The folder contains **18 files (24.1 MB)**:
  - `tutorial-walkthrough-1080p.mp4` (1920×1080 master, 1:35, ~15.7 MB) and `tutorial-walkthrough-720p.mp4` (1280×720 alternate, ~7.9 MB);
  - `tutorial-walkthrough.en.vtt` and `tutorial-walkthrough.en.srt` (29 English caption cues matching the burned-in captions);
  - `poster-walkthrough.jpg` (1280×720 poster frame), `transcript.md` (timestamped transcript + chapter table) and 12 `step-*.jpg` visuals (640×400 JPEG, one per Quick Start card/guide: home, setup, workbench, numbers, compare, optimize, upgrade, playbook, codex, settings, shared, submit).
- **Asset stem:** the walkthrough uses the **`tutorial-walkthrough`** asset stem (`tutorial-walkthrough-1080p.mp4`, `tutorial-walkthrough-720p.mp4`, `tutorial-walkthrough.en.vtt`, `tutorial-walkthrough.en.srt`); the poster is `poster-walkthrough.jpg`. The generated `src/features/tutorial/timeline.json` names every asset, duration and file size.
- **Hosting:** GitHub Markdown cannot inline MP4 files, so the Tutorial page is the primary player and [GitHub Releases](https://github.com/IrulanSB/siralim-atlas/releases) carries downloadable walkthrough files. The PWA excludes `media/tutorial/**` from install-time precache; videos stream on demand and never bloat offline storage.
- **No onboarding:** Atlas has no onboarding overlays, checklists or forced tours anywhere. The Tutorial page is an ordinary reference page; all guidance is opt-in.

## Walkthrough video

- **One video, 12 chapters:** the single walkthrough is **1:35 (95 s)** with a 1920×1080 master and a 720p alternate, 30 fps H.264 High/AAC MP4. It has **music only, no voice narration**; bold captions are burned in and also provided as soft WebVTT and SRT tracks for accessibility and silent viewing. The 12 chapters are Home & command center, Workbench, Numbers & benchmark ladder, Replay, Compare builds, Optimize: Q44 live stage, Upgrade plans, Playbook, Codex & Data trust, Settings hub, Shared & voting and Submit a build.
- **Player:** poster-backed HTML5 video with native controls, big Play overlay, chapter rail/segments, elapsed/duration clock, and the active chapter title/time. Videos never autoplay. The `.tut-dls` row exposes **5 `.tut-dl` chips**: 1080p MP4, 720p MP4, VTT, SRT and a Captions link (tooltips show file details/sizes when available from the generated timeline).
- **Chapters:** chapter titles, start times and transcript lines come from the generated `src/features/tutorial/timeline.json`, which `scripts/tutorial/build-video.mjs` writes from the measured clip durations and `scripts/tutorial/timeline.config.mjs`; the page reads it at runtime. Legacy chapter routes from older timelines are sanitized to live routes so no link points at retired pages.
- **Transcript:** a collapsed `<details>` section shows duration/line count and expands into 12 chapter sections with timestamp buttons that seek the player, plus `transcript.md` and poster links.

## Visual step-by-step tutorials and Quick Start routes

- **8 Quick Start cards:** each card pairs a real screenshot (`step-*.jpg`), one short instruction and a link to a live build-free route. The cards cover opening/starting a build, Setup perks, roster/fusions/gear, Numbers & Replay, Compare, Optimize/Upgrade, Codex & Data, and Settings/Shared/Submit.
- **9 visual step-by-step guides:** each card (`step-*.jpg`) teaches one workflow with 3–4 concise numbered steps and route buttons: Workbench, Numbers/Replay/benchmark ladder, Compare arena, Optimize Q44 live stage, Upgrade plans, Playbook, Codex & Data, Settings hub, and Shared/votes/submissions.
- **Route table (matches `TUTORIAL_ROUTES` in `tutorialData.ts` and the Tutorial page):**

  | Tutorial destination | Route | Where it is linked |
  | --- | --- | --- |
  | Home / Builds (saved builds, import, New build) | `#/` | Quick Start cards, chapter links, guide links |
  | Home → Shared tab (Approved / In review) | `#/?tab=shared` | Shared & voting guide links and chapter link |
  | Compare arena | `#/compare` | Quick Start card, chapter link, guide links |
  | Codex | `#/codex` | Quick Start card, chapter link, guide links |
  | Codex → Data tab (Overview + Data explorer) | `#/codex?tab=data` | Guide links |
  | Settings hub | `#/settings` | Quick Start card, chapter link, guide links |
  | Settings → Sim & replay | `#/settings?section=sim` | Settings guide link |
  | Tutorial (this page) | `#/tutorial` | Footer, Home toolbar, chapter/self links |

- **Build-context flows link Home + on-page instructions:** Workbench, Numbers, Replay, Optimize, Upgrade, Playbook and Submit need an open saved build. Their chapter/quick-start/guide links go to **Home** (`#/`) and the on-page text explains the next step (for example “Open a build from Home, then Optimize”); the Tutorial page never emits dead `#/build/<id>` links or seeded build ids. Only the eight real, build-free routes above appear as links.
- **Deep links:** the Tutorial page is `#/tutorial`; `#/tutorial?chapter=<id>` opens the matching chapter paused at its start time (for example `#/tutorial?chapter=workbench`). The first chapter id and unknown ids normalize back to `#/tutorial`; any legacy video-selector query parameter from previous releases is dropped so the single walkthrough is always shown.
- **Accessibility and honesty:** keyboard-accessible chapter/timestamp buttons and tutorial links; reduced-motion safe; captions available as both burned-in text and soft tracks; videos are streamed on demand. Tutorial copy describes modeled simulator behavior honestly and labels model output as Simulated. There is no onboarding or autoplay.

## Production and maintenance

- **Source config:** `scripts/tutorial/timeline.config.mjs` is the single source of truth (one walkthrough, 12 chapters/shots, 95 s, intro/outro card copy, `computeTimeline()`). Supporting pipeline scripts live in `scripts/tutorial/`: `scenes.mjs`, `capture-kit.mjs`, `capture-tutorial.mjs`, `overlay.mjs`, `fixtures.mjs`, `seed.mjs`, `generate-music.py`, `timeline-lib.mjs`, `build-video.mjs`, `capture-docs-screenshots.mjs`, `capture-og.mjs` and `verify-tutorial.mjs`. See [scripts/tutorial/README.md](../scripts/tutorial/README.md) for the capture → music → encode → verify workflow. Timeline state is derived from the config and the measured clip durations.
- **Outputs:** the pipeline writes final files to `public/media/tutorial/` under the `tutorial-walkthrough` stem and regenerates `src/features/tutorial/timeline.json` (runtime manifest) plus `transcript.md`, `poster-walkthrough.jpg`, VTT/SRT captions and the 12 `step-*.jpg` visuals. `build-video.mjs` also removes stale legacy tutorial assets if they reappear. The media folder is built into `dist/` and published with the site but excluded from PWA precache (`vite.config.ts` `globIgnores: ['sprites/**', 'anim/**', 'media/tutorial/**', ...]`).
- **Verification:** `node scripts/tutorial/verify-tutorial.mjs` checks the generated assets, captions/tracks, timeline consistency, 12 step visuals, 34 docs screenshots, OG/social images and Tutorial page behavior (**197 checks at v4.0.0**). Run it after re-rendering media; it is not part of any CI (there is no GitHub Actions).
- **Page components:** `src/features/tutorial/TutorialPage.tsx`, `tutorialData.ts`, `timeline.json` and `tutorial.css` render the single-walkthrough page, the visual tutorials and the linked Quick Start routes. The page contract and generated timeline are verified by `scripts/tutorial/verify-tutorial.mjs` and `src/features/tutorial/tutorialData.test.ts`; keep copy, timeline and media in sync when the page changes.
- **Re-rendering media:** run the tutorial production scripts, confirm `verify-tutorial.mjs` passes, review the Tutorial page, and refresh `docs/screenshots/tutorial.png` / `tutorial-steps.png` with `node scripts/tutorial/capture-docs-screenshots.mjs --only=tutorial` after rebuilding. See [DEPLOYMENT.md](DEPLOYMENT.md) and [screenshots/README.md](screenshots/README.md).
- **Releases:** attach the walkthrough MP4(s), poster and captions to the GitHub Release (`v4.0.0`) for GitHub-native downloads; the live Tutorial page remains the primary player.
