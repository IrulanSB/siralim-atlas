# Tutorial video pipeline (`scripts/tutorial/`)

Reproducible capture → music → encode → verification pipeline for the two tutorial cuts on
`/#/tutorial`:

| Cut | Label | Length | Files |
| --- | --- | --- | --- |
| `highlight` | Feature Tour | 4:30 (270 s, 7 chapters) | `tutorial-highlight-1080p.mp4`, `tutorial-highlight-720p.mp4`, `tutorial-highlight.en.vtt/.srt` |
| `full` | Complete Tutorial | 12:50 (770 s, 13 chapters) | `tutorial-full-1080p.mp4`, `tutorial-full-720p.mp4`, `tutorial-full.en.vtt/.srt` |

Shared assets: `poster-highlight.jpg`, `poster-full.jpg`, `shot-*.jpg` (feature thumbnails),
`preview.gif`, `transcript.md`. Everything lives in `public/media/tutorial/` (excluded from the
service-worker precache in `vite.config.ts`).

Both cuts are recorded from the **real app** against real compiled Atlas guides and four seeded
Saved builds derived from `public/data/atlasGuides.json` stage snapshots (Hell Knight Endgame,
Animator Endgame, Pyromancer Endgame, Hell Knight Mid 4/6). No Shared builds are seeded — the
Shared archive is empty and the videos say so. Music is synthesized from scratch with NumPy; there
is **no voice narration** and no third-party media.

## Requirements

- Node 20+ with the repo's `playwright` (Chromium installed via `npx playwright install chromium`).
- Python 3.10+ with `numpy` (only needed by `generate-music.py` when the WAV cache is missing/older).
- FFmpeg + FFprobe with libx264 and AAC (the scripts default to a portable static build extracted
  under `C:/Windows/Temp/opencode/video-prod/ffmpeg/...`; override with `FFMPEG` / `FFPROBE` env
  vars or put `ffmpeg`/`ffprobe` on `PATH`).
- A serving app on port 4195: a production preview (`npm run build` + `vite preview`), or a Vite dev
  server (`node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4195 --strictPort`). Both
  `capture-tutorial.mjs` and `verify-tutorial.mjs` auto-detect an already reachable `BASE_URL` and
  otherwise start `vite preview` themselves.

Working files (JPEG frames, intermediate encodes, WAV music) go to
`C:/Windows/Temp/opencode/video-prod/tutorial` by default (`TUTORIAL_WORK` overrides). Nothing
large is written into the repo besides the final `public/media/tutorial/**` assets.

## One-time / full rebuild

```powershell
$env:BASE_URL='http://127.0.0.1:4195/'
node scripts/tutorial/capture-tutorial.mjs                  # title cards + 57 app shots
node scripts/tutorial/build-video.mjs                       # music + encode + posters + captions + timeline.json
node scripts/tutorial/verify-tutorial.mjs                   # ffprobe + Playwright checks
Remove-Item Env:BASE_URL
git add public/media/tutorial src/features/tutorial scripts/tutorial
```

## Incremental workflows

```powershell
# Re-record only some shots or one chapter, then rebuild
node scripts/tutorial/capture-tutorial.mjs --shots --only=c4-fusion,c7-results
node scripts/tutorial/capture-tutorial.mjs --shots --chapters=workbench,optimize
node scripts/tutorial/capture-tutorial.mjs --cards           # title cards only
node scripts/tutorial/capture-tutorial.mjs --list            # print the cut/shot/target table

# Fast selector rehearsal (no frames written, sleeps scaled down, separate dry manifest)
$env:TUTORIAL_DRY='1'; node scripts/tutorial/capture-tutorial.mjs --shots --chapters=workbench; Remove-Item Env:TUTORIAL_DRY

# Build only one cut, or refresh posters/thumbs/gif/timeline only
node scripts/tutorial/build-video.mjs --cut=highlight
node scripts/tutorial/build-video.mjs --posters-only
node scripts/tutorial/build-video.mjs --music               # force music regeneration
```

Every `reset()` clears app-namespaced `localStorage`/`sessionStorage` keys before re-seeding the
four demo builds and the Home Cards view, so shots never inherit preferences from earlier scenes.

## What the scenes cover (Obsidian Codex UI)

- **Start here** — hook montage across Home, Guides, Workbench, Fusion Board, Numbers, Compare,
  Optimize, Playbook, Codex, Data and Submit. Home Saved roomy cards: spec seals, party tiles,
  fusion pins, Playback/Numbers quick links, ⋯ menu (Submit, Share, Optimize, Upgrade, Compare,
  Duplicate, Export, Delete confirm), filters popover, search and Cards/Rows toggle.
- **Builds & Atlas guides** — Atlas showcase cards with fanned party, tags, evidence, difficulty and
  the five-stage timeline; filters + search; guide hero with party strip, stepper, full-trait
  loadout + Artifact & gems accordion, Team rules, Upgrade priorities, commentary/evidence/
  acquisition accordions, Save stage banner, More menu and Upgrade my build.
- **Workbench & Fusion Board** — party rail, six numbered sections, Edit in Fusion Board, slot
  toolbar (Copy gear + `]` shortcut), full-screen Fusion Board at `/build/:id/fusion?slot=2` (search
  `burning` with highlights + relevance Auto badge + status icons, Recommended shelf, Fuse merge,
  Undo toast, replay merge, undo), creature picker, spell/Gem picker, Artifact accordion, Advisor
  drawer, More menu + keyboard shortcuts popover, Maximize confirm, Checks/Sources drawers, Notes
  save pulse and Share modal.
- **Upgrade plan** — On stage → Target selects (Late), cost tiles, plan toolbar, check/uncheck,
  destructive confirm, On target state, Optimize/Playbook actions and Undo.
- **Numbers** — auto-picked scenario strip + Why this scenario?, hero tiles, battle timeline,
  click event → Replay tab with stage, speed, Play, controls and Approx markers, scenario library /
  quick presets, Coverage tiers and Settings drawer.
- **Optimizer** — run bar, scoring/moves/advanced config, pool modal (`.cnp-`), Frozen theme pool,
  scrying orb with rifts while running, ranked results, party lineup, top changes, alternatives and
  Replay sim / Save as new build / Save & Compare → Compare.
- **Compare** — arena verdict board with three auto-filled saved builds, scenario tabs, Share modal
  with saved builds embedded as share codes (picks + settings + `set=`), Edit scenarios drawer,
  scenario add modal, verdict/Why cards, Exact numbers / vs start toggles, at-a-glance matrix, Build
  details drawer and Replay modal.
- **Playbook** — Full 70-page / Compact 23-page presets, TOC jump, pager/section select, check-offs,
  sheet options drawer, print, export menu and Share snapshot.
- **Codex** — ten tabs, creature list icons, trait hover preview popover, creature detail modal with
  sources, spell filters + detail, Reference tables with animated Status effects icons.
- **Data** — Overview dashboard (source labels, snapshot tiles, coverage by record type) and Data
  explorer (categories, search `burning`, detail drawer, source chips).
- **Submit** — split editor + live preview: saved/paste source, partial-party Mid build, essentials
  fields, tags, strategies, More commentary accordion, Public card / Reviewer snapshot toggle,
  packet JSON preview, privacy card and submission checks rail.
- **Mobile & PWA** — 390×844 phone stage with the new Saved cards + five-tab bottom nav + Tutorial
  page, then the mobile Workbench with drawer/Artifact accordion and the PWA precache story.

## Files

| File | Purpose |
| --- | --- |
| `timeline.config.mjs` | Single source of truth: cuts, chapters, shots, target durations, title-card copy. Targets are balanced within each chapter after capture so shots end near their action end while cut totals stay 270 s / 770 s. |
| `scenes/part1..part4.mjs` | Modular scene scripts (`shot id → { topic, run(ctx) }`): real clicks, typing, scrolling, callouts and captions. |
| `capture-kit.mjs` | Screencast frame recorder (JPEG frames + timing marks + caption spans), overlay injection, mobile-iframe stage helpers, dry mode, deterministic `reset()`. |
| `overlay.mjs` | Browser-side overlay (topic chip, bold captions, callout boxes, pointer + click ripples), title-card HTML and the 390×844 phone stage. |
| `seed.mjs` | Builds the four demo Saved builds from real Atlas guide stage snapshots (`localStorage` key `siralim-atlas.builds.v1`). |
| `capture-tutorial.mjs` | Playwright driver. Auto-detects a reachable server or starts `vite preview` on 4195, records cards and shots, keeps marks/captions in `manifest.json`. |
| `generate-music.py` | NumPy synthesizer for the two original 108 BPM dark-fantasy/synth beds (48 kHz stereo WAV). |
| `timeline-lib.mjs` | Timeline computation, VTT/SRT caption generation, transcripts, `timeline.json` writer (shared with `write-placeholder.mjs`). |
| `build-video.mjs` | Frame-concat → 1080p30 intermediates → cut masters → loudness-normalized music mux → two-pass budgeted H.264/AAC MP4s (1080p + 720p), posters, thumbs, `preview.gif`, `transcript.md`, `timeline.json`. |
| `timeline-state.json` | Offsets for the `preview.gif` montage clips, resolved against the built timeline. |
| `verify-tutorial.mjs` | ffprobe assets (streams, duration, sizes, faststart, first-frame luma, loudness), caption/timeline integrity, banned-wording guard, and Playwright checks of `/#/tutorial` + Home (cut tabs, video metadata, no autoplay, poster/tracks, 7/13 chapters, chapter/now-playing/download chips, quick start 5 steps, transcript details + timestamp seek, deep links, no old feature cards/Home tutorial card, footer Tutorial link, desktop/mobile widths with 5-tab mobile nav, zero console errors). |

## How timings stay in lockstep

1. Each shot is recorded in real time at 1920×1080 with a visible browser (`#root { zoom: 1.2 }`)
   and the injected overlay. The recorder stores `in` (after page setup), `actionEnd`, `duration`
   and caption spans relative to the first frame.
2. `build-video.mjs` trims every shot from `in` to its `target` seconds and trims title cards to
   per-cut durations. The intro card skips its first ~0.9 s of entrance animation and has no fade-in
   so frame 0 (and the Tutorial page preview) opens on the finished title card. Chapter start/end
   times are the cumulative sums of those trims; the outro card absorbs the remainder (4–10 s) so
   each cut hits 270 s / 770 s exactly.
3. The same computed timeline, measured caption spans and final file sizes are written to
   `src/features/tutorial/timeline.json`, which `TutorialPage.tsx` renders. Re-run
   `build-video.mjs` after changing any target so chapter timestamps and transcripts stay exact.
   `src/features/tutorial/tutorialData.test.ts` reads the generated timeline for durations, chapter
   ids/contiguity, transcript timestamps and line counts.

## Overlay, captions and music

- Captions are **baked in** by `overlay.mjs` (38 px bold white with a dark gradient bar) and also
  emitted as soft `.vtt`/`.srt` tracks plus `transcript.md`.
- Caption text is plain-English narration of real on-screen actions; `<em>…</em>` renders gold.
  Captions and callouts avoid banned wording (`verified`, `verify`, `unverified`, `official`,
  `patch notes`) and keep Atlas curated / Simulated / owner-reviewed labels honest.
- Music: 108 BPM, D minor (i–VI–III–VII with a lift to III–VII–i–VI), additive-synth pads, plucks,
  sub bass, kick/snare/hats, risers/impacts. It is soft-clipped and peak-normalized in Python; the
  build measures LUFS with `loudnorm`, applies a linear gain to −14 LUFS (with a look-ahead limiter
  if needed) and encodes AAC 48 kHz stereo (160 kbps for the tour at 1080p, 128 kbps otherwise)
  with 0.5 s fade-in / 1.8 s fade-out.

## Size budgets

`build-video.mjs` enforces per-file budgets (highlight 1080p 24.5 MB / 720p 12.6 MB, full 1080p
44.5 MB / 720p 27.5 MB) with two-pass ABR (libx264 preset `slower`, High profile, yuv420p, 30 fps,
`aq-mode=3`, 5 B-frames). Every file stays below GitHub's 50 MB limit and
`public/media/tutorial` stays under ~120 MB. The build measures the final audio for LUFS / true peak
and `verify-tutorial.mjs` re-checks loudness, first-frame brightness, stream metadata, captions and
the Tutorial page.

## Notes / limitations

- Screencasts capture real frames at variable rate (roughly 15–30 fps on motion) and are
  normalized to 30 fps during assembly; static moments are held.
- The mobile chapter embeds the real app in a 390×844 same-origin iframe inside a branded showcase
  stage; the rest of the video is the real app at a 1600×900 logical layout.
- Shared builds are never faked: the Shared archive is empty, so the Submit/Data chapters show the
  owner-review workflow, local receipts, preflight checks and honest empty states.
- The optimizer result snapshots currently report extreme scientific-notation damage values from
  the simulator engine; scenes only point at real controls/results and never fabricate numbers.
- If a scene fails because a selector drifted, run the `TUTORIAL_DRY=1` rehearsal for that shot, fix
  the scene to the real UI (do not restyle the app for the video), recapture that shot, rebalance
  targets if needed, and rebuild.
