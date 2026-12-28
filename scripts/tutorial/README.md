# Tutorial, screenshot and share-image pipeline (`scripts/tutorial/`)

Reproducible capture → music → encode → verification pipeline for the **one** short tutorial walkthrough on `/#/tutorial`, the visual step-by-step tutorials, `docs/screenshots/` and the Open Graph share images.

> **v4.3.0 release caveat — media is still v4.1.** Page copy notes Submit blockers/warnings are advisory (shown to the reviewer, who decides) and carries the v4.3.0 version label/footnote. The Tutorial page copy (Quick start cards, 9 step-by-step guides, 4.3.0 version notes) reflects the v4.3.0 release label, but the walkthrough video/captions/transcript/poster, the 12 `step-*.jpg` visuals, the 41 `docs/screenshots/*.png` captures and the capture scripts (`capture-tutorial.mjs`, `scenes.mjs`, `capture-docs-screenshots.mjs`, `capture-og.mjs`) are **v4.1.0 captures** recorded against the v4.1 feedback-update UI. They have not yet been re-recorded for the current UI; `verify-tutorial.mjs` verifies the current page copy + the real v4.1 media/assets without faking either.

## Walkthrough video (single cut)

| Asset | Details |
| --- | --- |
| `public/media/tutorial/tutorial-walkthrough-1080p.mp4` | 1920×1080, 30 fps, H.264 High + AAC 160k, 1:35 (95 s, 12 chapters), ~15.7 MB |
| `public/media/tutorial/tutorial-walkthrough-720p.mp4` | 1280×720, 30 fps, H.264 High + AAC 128k, ~7.9 MB |
| `public/media/tutorial/tutorial-walkthrough.en.vtt` / `.srt` | 30 English caption cues (matching burned-in captions) |
| `public/media/tutorial/poster-walkthrough.jpg` | 1280×720 poster frame (Sheet Artifact trait picker, 104 KB) |
| `public/media/tutorial/transcript.md` | Timestamped transcript + chapter table |
| `public/media/tutorial/step-*.jpg` | 12 step visuals (640×400 JPEG) derived from the fresh docs captures |
| `src/features/tutorial/timeline.json` | Chapters, transcript, asset names and file sizes read by `TutorialPage` (timeline content is still the v4.1 video cut; page Quick start/guides copy carries the v4.3.0 version label) |

There is **no second cut** (the old `tutorial-full-*` / `tutorial-highlight-*` sets, `preview.gif`,
old posters and `shot-*.jpg` thumbnails were removed; `build-video.mjs` also cleans them if they
reappear). The 95 s timeline is 12 chapters across the feedback-update experience: Home + Ctrl+K,
Workbench (Sheet + Artifact picker + Team Gear party strip/fixed editor + Spec & Perks), Numbers +
benchmark ladder, Replay (mode-aware outcome banner + truthful turns), Compare + details drawer,
Optimize full-width live theatre + results, Upgrade target reached, Playbook, Codex hover preview +
lean drawer + Data trust, Settings hub, Shared & voting, Submit.

The video is a v4.1.0 capture from the real app with the four seeded demo builds constructed by
`seed.mjs` from the public data shards (Hell Knight Endgame/Mid, Animator Endgame, Pyromancer
Endgame). Shared builds, in-review submissions and votes in the video, screenshots and docs use
deterministic Playwright route fixtures from `fixtures.mjs`; the live backend is blocked with
honest empty responses everywhere else and nothing is written to it. Music is synthesized from
scratch with NumPy — no voice narration, no third-party media.

## Requirements

- Node 20+ with the repo's `playwright` (Chromium installed via `npx playwright install chromium`).
- Python 3.10+ with `numpy` and `Pillow`. `build-video.mjs` / `capture-docs-screenshots.mjs` /
  `capture-og.mjs` auto-detect the uv-managed interpreter at
  `C:/Users/iru/AppData/Roaming/uv/python/cpython-3.13-windows-x86_64-none/python.exe`; override
  with `PYTHON` if yours lives elsewhere (`python` on PATH is often the Windows Store alias when
  spawned from Node). The v4.1 capture scripts are **not yet updated for the v4.2.3–v4.3.0 UI** (stale
  selectors/pre-v4.2 flows) — recapture work is pending; do not run them blindly against the current UI
  expecting current output.
- FFmpeg + FFprobe with libx264 and AAC. Scripts default to the portable build under
  `C:/Windows/Temp/opencode/video-prod/ffmpeg/ffmpeg-9.1-essentials_build/bin/`; override with
  `FFMPEG` / `FFPROBE`.
- A serving app on port 4195: a Vite dev server
  (`node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4195 --strictPort`) or a production
  preview (`npx vite build` + `vite preview`). Capture and verify scripts auto-detect a reachable
  `BASE_URL` and otherwise start `vite preview` on 4195 themselves.
- For `owner-console.png`, the local PC-only owner console on `http://127.0.0.1:8788/`
  (`node tools/owner-console/server.mjs --port 8788`; read-only capture, optional — skipped with a
  warning when not running; override with `OWNER_CONSOLE_URL` or `--owner-url=`).

Working files (raw JPEG frames, intermediates, WAV music, manifest) go to
`C:/Windows/Temp/opencode/video-prod/tutorial-v4` (`TUTORIAL_WORK` overrides). Only final assets
are written into the repo.

## Walkthrough: capture → build → verify

```powershell
$env:BASE_URL='http://127.0.0.1:4342/'
node scripts/tutorial/capture-tutorial.mjs                  # intro/outro cards + 12 real-app shots
node scripts/tutorial/build-video.mjs                       # music + encode (1080p/720p) + poster + captions + timeline
node scripts/tutorial/verify-tutorial.mjs                   # ffprobe + assets + docs/screenshots + Playwright checks
Remove-Item Env:BASE_URL
```

Incremental workflows:

```powershell
node scripts/tutorial/capture-tutorial.mjs --shots --only=w-home,w-compare
node scripts/tutorial/capture-tutorial.mjs --shots --chapters=workbench,optimize
node scripts/tutorial/capture-tutorial.mjs --cards           # intro/outro title cards only
node scripts/tutorial/capture-tutorial.mjs --list            # print chapters + shot targets

# Fast selector rehearsal (no frames written, sleeps scaled down, separate dry manifest)
$env:TUTORIAL_DRY='1'; node scripts/tutorial/capture-tutorial.mjs --shots; Remove-Item Env:TUTORIAL_DRY

node scripts/tutorial/build-video.mjs --music                # force music regeneration
node scripts/tutorial/build-video.mjs --posters-only         # refresh poster/timeline/transcript only
```

`ctx.reset()` clears app-namespaced `localStorage`/`sessionStorage` keys and reloads with the four
seeded demo builds, so shots never inherit preferences. Service workers are blocked and the live
backend is stubbed with honest empty responses in capture contexts so route fixtures always reach
the page deterministically.

### Scenes and timing

Each shot is recorded in real time at 1920×1080 with `#root { zoom: 1.2 }` (1600×900 logical
layout), a flat-industrial brand/topic chip, bold captions, callout boxes and a pointer cursor.
`ctx.markIn()` marks the trimmed start after setup actions. `build-video.mjs` trims each shot
to its target duration; the outro card absorbs the remainder so the cut hits exactly 95.0 s
(config `CUTS.walkthrough.duration = 95`, intro 2.2 s + outro 3.6 s). Chapter bounds, transcript
timestamps, captions and file sizes are all derived from the same timeline and written to
`timeline.json`.

| Chapter | Shot | Start | What it shows |
| --- | --- | --- | --- |
| `home` | `w-home` (+ intro card 2.2 s) | 0:00 | Builds home table → Ctrl+K palette searching `compare` |
| `workbench` | `w-workbench` | 0:09 | Sheet roster → Artifact trait picker (`dance`) → Team Gear party strip + fixed editor → Spec & Perks |
| `numbers` | `w-numbers` | 0:22 | Hero tiles → Run overrides + suggested benchmark ladder |
| `replay` | `w-replay` | 0:29 | Expected replay playback → Worst case WIPED banner, truthful turns, Defeated overlays, enemy-turn markers |
| `compare` | `w-compare` | 0:34 | Arena board → Details drawer |
| `optimize` | `w-optimize` | 0:40 | Safe + Efreet family, Replace creatures + Fusion partners, live theatre → improved results |
| `upgrade` | `w-upgrade` | 0:54 | Target picker → grouped diff → All preset + confirm → Target reached panel |
| `playbook` | `w-playbook` | 1:04 | Compact sheet → Export dialog (mobile toolbar/Options sheet mentioned) |
| `codex` | `w-codex` | 1:09 | Creature grid → passive hover trait preview → lean drawer → Data trust dashboard |
| `settings` | `w-settings` | 1:18 | Sim & replay → Storage & backup |
| `shared` | `w-shared` | 1:22 | Approved + In review sample fixtures with votes |
| `submit` | `w-submit` | 1:27 | Preview step with readiness + Simulated evidence |
| outro | card | 1:31 | Branded close (3.6 s) |

### Overlay, captions, music and budgets

- `overlay.mjs`: flat industrial steel/olive/brass overlay — topic chip (clear of the topbar
  search at `right: 440px`), captions (37 px bold, `<em>` in brass), callouts, cursor + click
  ripple, and the intro/outro title-card HTML.
- Captions are baked in and also emitted as soft VTT/SRT + `transcript.md`. Copy avoids banned
  wording (`verified`, `verify`, `unverified`, `official`, `patch notes`) and retired two-cut
  names. The Shared scene is labelled `Shared · sample data` with sample-data callouts.
- Music: `generate-music.py` synthesizes the 96 s 108 BPM D-minor bed (48 kHz stereo WAV);
  `build-video.mjs` normalizes to -14 LUFS / true peak ≤ -1 dBTP with fades and encodes AAC.
- Size budgets: 1080p ≤ 16 MB, 720p ≤ 8 MB via two-pass H.264 ABR (preset `slower`, High profile,
  yuv420p, 30 fps, `aq-mode=3`, faststart). Media folder stays under ~30 MB including step visuals
  (currently 24.0 MB across 18 files).

## Docs screenshots + tutorial step visuals

`capture-docs-screenshots.mjs` captures **41 PNGs** in `docs/screenshots/` (desktop 1440×900;
phone captures `mobile-home.png`, `optimize-mobile.png`, `playbook-mobile.png`,
`playbook-mobile-options.png` at 390×844 @2x = 780×1688), keeps each at or under 300 kB with
Pillow quantization, derives the 12 `public/media/tutorial/step-*.jpg` visuals (640×400 JPEG)
from fresh captures, then captures the two Tutorial page screenshots. Shared shots use the route
fixtures; Submit uses demo metadata without touching the backend; every other page gets honest
empty backend responses. `owner-console.png` is read from the local PC-only owner console when
reachable (GET + selecting a row; no action triggered).

> **v4.3.0 caveat:** the 41 PNGs and 12 step visuals currently in the repo are **v4.1.0 captures**;
> `docs/screenshots/README.md` flags them as predating v4.2.0 through v4.3.0 (stale workspace/footer copy,
> pre-v4.2 Optimize presets/charts, no v4.2 Compare/Playbook visuals, no five-tab Sheet/Numbers/Optimize/Upgrade/Playbook rail,
> Sheet categories panel, Acquisition checklist or live-only Optimize/topbar Jobs). `capture-docs-screenshots.mjs` still contains v4.1 selectors (e.g.
> `.opt-preset-row ... Safe`, old Upgrade selectors) and has not been updated for the v4.3.0 capture pass.

```powershell
# Preview base on 4195 (rebuild first so dist contains the current Tutorial page + step JPEGs)
npx vite build
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4195 --strictPort
# optional owner console in another terminal: node tools/owner-console/server.mjs --port 8788
node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4195/

# Individual shots / re-derive step visuals only / refresh tutorial page shots
node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4195/ --only=home,codex
node scripts/tutorial/capture-docs-screenshots.mjs --visuals-only
node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4195/ --only=tutorial
```

If you capture with `--only=tutorial` against a preview build, run `npx vite build` first so
`dist/media/tutorial/step-*.jpg` exists (dev servers serve `public/` live). See
[`docs/screenshots/README.md`](../../docs/screenshots/README.md) for every file and the root-site
asset mapping (`atlas-workbench.png`, `atlas-setup.png`, `atlas-codex.png`, `atlas-numbers.png`,
`atlas-playbook.png` — 1200×750, ≤300 kB, stable filenames).

## OG / social share images

**Current (v4.3.0) assets** are generated by the root script `scripts/generate-social.mjs`
(`node scripts/generate-social.mjs`), which renders the Rune Compass icon set plus:
`public/og-image.png` (1200×630) and `public/social-preview.png` (1280×640 — GitHub repository
social preview, upload manually). `index.html` references `og-image.png` for `og:image` and
`twitter:image`; both share images are excluded from the service-worker precache in
`vite.config.ts`.

`scripts/tutorial/capture-og.mjs` is the **legacy v4.1 capture script** (it renders both files at
1200×630 from the v4.1 `workbench.png` / `optimize-live.png` screenshots). It has not been
updated to the v4.2 layout and should not be run for the v4.3.0 release; use
`scripts/generate-social.mjs` instead. `verify-tutorial.mjs` checks the actual current assets
(OG 1200×630 ≤ 480 KB, social preview 1280×640 ≤ 600 KB).

## Files

| File | Purpose |
| --- | --- |
| `timeline.config.mjs` | Single source of truth: the one walkthrough cut, 12 chapters/shots/targets (95 s), intro/outro card copy, `computeTimeline()`. |
| `scenes.mjs` | One scene per shot (`w-home` … `w-submit`): real clicks, typing, scrolling, callouts, captions, fixture install/removal. |
| `capture-kit.mjs` | Screencast frame recorder (JPEG frames + timing marks + caption spans), overlay injection, dry mode, deterministic `reset()`, service-worker blocking, empty backend stub. |
| `overlay.mjs` | Browser-side overlay (flat-industrial chip, captions, callouts, cursor) + title-card HTML. |
| `seed.mjs` | Builds the four demo Saved builds from real public data shards (`localStorage` key `siralim-atlas.builds.v1`). |
| `fixtures.mjs` | Deterministic approved/in-review/vote fixtures for Shared + Submit visuals via Playwright route interception (never sent to the live API) plus `installEmptyBackend()` for honest empty reads. |
| `capture-tutorial.mjs` | Playwright driver (`BASE_URL` or auto-starts `vite preview` on 4195); records 2 title cards + 12 shots into `manifest.json`. |
| `generate-music.py` | NumPy synthesizer for the 96 s walkthrough music bed (48 kHz stereo WAV). |
| `timeline-lib.mjs` | Caption cues, VTT/SRT, transcript, markdown, `timeline.json` writer. |
| `build-video.mjs` | Segment trims → master → two-pass H.264/AAC 1080p + 720p → poster → VTT/SRT → transcript → `timeline.json`; removes stale assets. |
| `verify-tutorial.mjs` | 209 checks: ffprobe assets/captions/transcript/frames, single video set, 41 docs PNGs (≤300 kB), step visuals, OG/social images (OG 1200×630, social preview 1280×640), and Playwright checks of `/#/tutorial` (v4.3.0 copy label + v4.1 media), deep links, transcript seek, quick start + 9 visual guides, linked routes with mocked empty submissions/votes/health, keyboard palette, Shared/Submit fixtures, 6-tab **Sheet · Numbers · Optimize · Upgrade · Playbook · Acquisition** workspace rail (no Team tab, `?mode=team` canonicalizes to Sheet), footer Owner/trimmed Owner dialog, desktop widths and 390px/360px mobile. |
| `capture-docs-screenshots.mjs` | **v4.1 capture script — needs current-UI update.** Captures the 41 docs PNGs + derives tutorial step JPEGs + captures tutorial page screenshots (+ optional local owner console shot). |
| `capture-og.mjs` | **legacy v4.1 script — superseded** by `scripts/generate-social.mjs` for current OG/social/icon assets. |

## Notes / limitations

- Screencasts capture real frames at variable rate and are normalized to 30 fps during assembly;
  static moments are held. Intermediate encodes live in temp, not in the repo.
- The Optimize video shot narrows the real background job to Safe + Efreet family + Replace
  creatures / Fusion partners so the full-width live theatre and improved results both fit the
  14.2 s shot; the docs `optimize.png` runs the full 9/9 move set and `optimize-live.png` /
  `optimize-mobile.png` capture the live theatre. All use the real optimizer worker.
- Shared/Approved and In review examples in the video and docs are fixture responses (labelled
  as sample data); the live backend currently has no approved or pending submissions. The app's
  real Shared state is the honest empty state verified by `verify-tutorial.mjs`.
- `owner-console.png` reflects the real local PC-only owner console at capture time (read-only
  queue/detail view); it is not part of the deployed site and contains no token.
- `scripts/smoke.mjs` is outside this pipeline's scope and uses the v4.3.0 expectations (Home/Builds/Codex nav, Builds/Shared/Compare tabs, 6-tab **Sheet · Numbers · Optimize · Upgrade · Playbook · Acquisition** workspace rail with no Team tab and `?mode=team` canonicalizing to Sheet, grouped boxes + Inspector editors, top-rail Acquisition checklist, real gem capacity/quick remove, perk-aware advice, Artifact field order, tooltip hover persistence, footer Owner, live-only Optimize/topbar Jobs, trimmed Owner copy, v4.3.0) while still checking the single-walkthrough selectors/assets (`.tut-sub`, one `video`, `poster-walkthrough.jpg`, `tutorial-walkthrough-1080p.mp4`, no `.tut-cut-card`, 8 quick-start steps, 12 chapters).
- **Remaining v4.1 media/scripts for the v4.3.0 release pass:**
  - `public/media/tutorial/tutorial-walkthrough-{1080p,720p}.mp4`, poster, VTT/SRT, transcript and `timeline.json` content are v4.1 captures; the Tutorial page copy around them carries the v4.3.0 label.
  - `public/media/tutorial/step-*.jpg` (12) and `docs/screenshots/*.png` (41) are v4.1 visuals (flagged in `docs/screenshots/README.md`).
  - Capture scripts `capture-tutorial.mjs`, `scenes.mjs`, `capture-docs-screenshots.mjs`, `capture-og.mjs` and `fixtures.mjs` (mock health/submissions routes) are not yet updated for the current UI; `scripts/generate-social.mjs` is the current share/icon generator.
