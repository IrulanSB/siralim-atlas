# Tutorial video pipeline (`scripts/tutorial/`)

Reproducible capture → music → encode → verification pipeline for the two tutorial cuts on
`/#/tutorial`, recorded against the final **Siralim Industrial** UI:

| Cut | Label | Length | Files |
| --- | --- | --- | --- |
| `highlight` | Feature Tour | 3:30 (210 s, 9 chapters) | `tutorial-highlight-1080p.mp4`, `tutorial-highlight-720p.mp4`, `tutorial-highlight.en.vtt/.srt` |
| `full` | Complete Tutorial | 10:00 (600 s, 13 chapters) | `tutorial-full-1080p.mp4`, `tutorial-full-720p.mp4`, `tutorial-full.en.vtt/.srt` |

Shared assets: `poster-highlight.jpg`, `poster-full.jpg`, `shot-*.jpg` (feature thumbnails for the
current chapters), `preview.gif`, `transcript.md`. Everything lives in `public/media/tutorial/`
(excluded from the service-worker precache in `vite.config.ts`).

Both cuts are recorded from the **real app** with the four seeded Saved demo builds constructed by
`seed.mjs` directly from the public data shards (Hell Knight Endgame, Animator Endgame, Pyromancer
Endgame, Hell Knight Mid 4/6 — no Atlas guide fields). The Shared tab is kept honest: no Shared
builds or votes are seeded, so it shows its empty state; the voting backend is not configured.
Music is synthesized from scratch with NumPy; there is **no voice narration** and no third-party media.

## Requirements

- Node 20+ with the repo's `playwright` (Chromium installed via `npx playwright install chromium`).
- Python 3.10+ with `numpy` (only needed by `generate-music.py` when the WAV cache is missing/older).
  If `python` on PATH is only the Windows Store alias, set `PYTHON` to a real interpreter, e.g. the
  uv-managed `C:/Users/iru/AppData/Roaming/uv/python/cpython-3.13-windows-x86_64-none/python.exe`.
- FFmpeg + FFprobe with libx264 and AAC (the scripts default to a portable static build extracted
  under `C:/Windows/Temp/opencode/video-prod/ffmpeg/...`; override with `FFMPEG` / `FFPROBE` env
  vars or put `ffmpeg`/`ffprobe` on `PATH`).
- A serving app on port 4195: a Vite dev server
  (`node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4195 --strictPort`), or a production
  preview (`npm run build` + `vite preview`). Both `capture-tutorial.mjs` and `verify-tutorial.mjs`
  auto-detect an already reachable `BASE_URL` and otherwise start `vite preview` themselves.

Working files (JPEG frames, intermediate encodes, WAV music) go to
`C:/Windows/Temp/opencode/video-prod/tutorial` by default (`TUTORIAL_WORK` overrides). Nothing
large is written into the repo besides the final `public/media/tutorial/**` assets.

## One-time / full rebuild

```powershell
$env:BASE_URL='http://127.0.0.1:4195/'
node scripts/tutorial/capture-tutorial.mjs                  # title cards + 38 app shots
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
four demo builds by default, so shots never inherit preferences from earlier scenes. `reset()`
also accepts an empty seed array for the fresh-browser Home empty-state shot.

## What the scenes cover (Siralim Industrial UI)

- **Start here** — hook montage across Home, Workbench, Numbers, Compare, Optimize, Upgrade,
  Playbook, Codex, Data and Submit. Home: concise toolbar (`Tutorial · Import · New build`), dense
  `Builds | Shared` table rows with spec, mini party sprites, legality, origin, date and
  `Open · Playbook · Numbers · ⋯`; Shared empty state; fresh-browser empty state; import modal.
- **Builds & Shared** — search, spec/legality filters, row `⋯` menu (Submit for review, Share,
  Optimize, Upgrade plan, Compare, Duplicate, Export JSON, Delete confirm with Cancel), honest
  Shared tab (no seeded votes), import modal, fresh empty state.
- **The unified Workbench** — New build → compact specialization chooser (list + detail, search,
  Choose) → Slot 1 selected with the docked creature picker auto-opened; docked picker on an empty
  slot with context header, full filter bar (Class/Family/Race/Theme/Source/Usage/stat minimums),
  sort with Relevance auto, quick chips, candidate rows with full innate trait text and live
  preview; clicking the FUSED slot opens the fusion partner picker with `burning` highlights and
  live fusion preview (fused trait, effective class, averaged stats, conflicts), pick + Undo;
  Inspector tabs (Inspector | Advisor | Checks | Sources) with full trait text, stats and fusion
  pair; row More expander (Artifact, Nether, Spell Gems, Notes autosave, slot operations); Team
  switch (spec, perks, Anointments, Relics, cards, guilds); Build bar (More menu, keyboard shortcuts
  popover, Share modal, Maximize trigger, Undo/Redo, Saved, Legal).
- **Numbers & Replay** — auto-picked scenario strip + Why this scenario?, hero tiles, battle
  timeline; Scenario library (708, Gate of the Gods filter) + Apply + Coverage tiers; event dot →
  Replay tab at that beat, 2× speed, Play, stage, RNG Expected/Best/Worst; settings drawer (turns
  5 → 10 recompute).
- **Compare builds** — auto-filled tray (3/3 saved builds), smart AUTO scenarios, arena setup
  drawer, Share modal with saved builds embedded as share codes; verdict + Why cards, Raw numbers
  toggle, at-a-glance matrix, contender details drawer, Replay modal.
- **Optimize in the background** — run bar (pool/locks/rules, spec lock, Run optimizer; no effort
  UI), scoring presets, what-may-change groups, pool modal (Frozen theme, Locks & gear); run with
  the scrying orb rifts, bottom job strip, navigate to Home while running, completion toast +
  Open results, strip `Results ready`; results benchmark tiles, party lineup, top changes,
  alternatives, Replay sim, Save as new build and Save & Compare → Compare.
- **Upgrade plan** — target selector (Saved/Shared), paste share code/link/JSON panel, summary,
  Before → After diff cards with slot filter, quick presets (All / Non-destructive / Gear /
  Creatures+team / None), grouped costs, sticky apply bar, Apply all confirm, applied diff banner
  and Undo back to the original build.
- **Playbook** — sticky right options rail at desktop (progress checklist, paper & print, detail
  levels, sections & order, defaults), sticky toolbar (presets only in the toolbar) and pager,
  TOC / section jumps, shopping-list check-offs, export menu, Share modal, print button.
- **Codex** — 13 flat tabs (Creatures, Traits, Spells, Artifacts, Gem properties, Relics,
  Specializations, Perks, Cards, Materials, Scenarios, Reference, Data); creature search + detail
  modal (stats, trait, Favorite, Copy link); Materials source/acquisition filters; Scenarios
  category/backing chips; Reference status-effect tables.
- **Data & sources** — the Data tab inside Codex: Overview (source labels, coverage by record
  type, snapshot facts) and Data explorer (categories, search `burning`, record drawer, source
  chips, Traits category).
- **Submit a build** — `/build/:id/submit` with the workspace bar and 3 steps
  Describe → Preview → Submit; legal partial 4/6 party alert; filled fields turn the Checks rail
  green; Public card / Reviewer snapshot live preview; Packet JSON preview; Copy packet & open
  GitHub issue confirmation; local `In review` receipt and duplicate blocking on revisit.
- **Settings & command palette** — Settings hub drawer with 9 sections (Data backup, Sim & replay,
  Optimizer, Playbook, Advisor, Compare, Data tools, Shortcuts, App & updates) and live value
  edits; Ctrl+K command palette (pages Builds/Compare/Codex + commands, search `compare`, Enter);
  Tutorial page (two cuts, chapters, transcript, no autoplay).
- **Mobile & PWA** — 390×844 phone stage with Home (Tutorial toolbar link, dense rows), three-tab
  bottom nav (Builds · Compare · Codex), Tutorial page, then the mobile Workbench with row More
  gear and the offline-ready PWA story (shell + data precached, sprites on demand, videos online).

## Files

| File | Purpose |
| --- | --- |
| `timeline.config.mjs` | Single source of truth: cuts, chapters, shots, target durations, title-card copy. Targets are balanced within each chapter after capture so shots end near their action end while cut totals stay 210 s / 600 s. |
| `scenes/part1..part4.mjs` | Modular scene scripts (`shot id → { topic, run(ctx) }`): real clicks, typing, scrolling, callouts and captions. |
| `capture-kit.mjs` | Screencast frame recorder (JPEG frames + timing marks + caption spans), overlay injection, mobile-iframe stage helpers, dry mode, deterministic `reset()`. Grants clipboard permissions and closes Submit popups. |
| `overlay.mjs` | Browser-side overlay (topic chip, bold captions, callout boxes, pointer + click ripples), title-card HTML and the 390×844 phone stage. The zoom style compensates the Submit rail height for CSS zoom. |
| `seed.mjs` | Builds the four demo Saved builds from real public data shards (`localStorage` key `siralim-atlas.builds.v1`). |
| `capture-tutorial.mjs` | Playwright driver. Uses `BASE_URL` (or starts `vite preview`) on 4195, records cards and shots, keeps marks/captions in `manifest.json`. |
| `generate-music.py` | NumPy synthesizer for the two original 108 BPM dark-fantasy/synth beds (48 kHz stereo WAV, 210 s / 600 s). |
| `timeline-lib.mjs` | Timeline computation, VTT/SRT caption generation, transcripts, `timeline.json` writer (shared with `write-placeholder.mjs`). |
| `build-video.mjs` | Frame-concat → 1080p30 intermediates → cut masters → loudness-normalized music mux → two-pass budgeted H.264/AAC MP4s (1080p + 720p), posters, thumbs (`shot-home/workbench/numbers/compare/optimize/upgrade/playbook/codex/data/submit.jpg`), `preview.gif`, `transcript.md`, `timeline.json`. Removes obsolete `shot-guides.jpg`. |
| `timeline-state.json` | Offsets for the `preview.gif` montage clips, resolved against the built timeline. |
| `verify-tutorial.mjs` | ffprobe assets (streams, duration 210 s / 600 s, sizes, faststart, first-frame luma, loudness), caption/timeline integrity, banned-wording guard, and Playwright checks of `/#/tutorial` + Home (cut tabs 3:30 / 10:00, video metadata, no autoplay, poster/tracks, 9/13 chapters, chapter/now-playing/download chips, quick start 5 steps, transcript details + timestamp seek, deep links, new nav: topbar 3 links, mobile 3 tabs, Home Tutorial toolbar link, footer GitHub/Releases/Wiki, mobile 390 no overflow, zero console errors). |

## How timings stay in lockstep

1. Each shot is recorded in real time at 1920×1080 with a visible browser (`#root { zoom: 1.2 }`)
   and the injected overlay. The recorder stores `in` (after page setup), `actionEnd`, `duration`
   and caption spans relative to the first frame.
2. `build-video.mjs` trims every shot from `in` to its `target` seconds and trims title cards to
   per-cut durations. The intro card skips its first ~0.93 s of entrance animation and has no fade-in
   so frame 0 (and the Tutorial page preview) opens on the finished title card. Chapter start/end
   times are the cumulative sums of those trims; the outro card absorbs the remainder (4–10 s) so
   each cut hits 210 s / 600 s exactly.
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
  `patch notes`) and retired copy (Atlas guides, old Data page, 4:30 / 12:50 durations).
- Music: 108 BPM, D minor (i–VI–III–VII with a lift to III–VII–i–VI), additive-synth pads, plucks,
  sub bass, kick/snare/hats, risers/impacts. It is soft-clipped and peak-normalized in Python; the
  build measures LUFS with `loudnorm`, applies a linear gain to −14 LUFS (with a look-ahead limiter
  if needed) and encodes AAC 48 kHz stereo (160 kbps for the tour at 1080p, 128 kbps otherwise)
  with 0.5 s fade-in / 1.8 s fade-out.

## Size budgets

`build-video.mjs` enforces per-file budgets (highlight 1080p 20 MB / 720p 10 MB, full 1080p
42 MB / 720p 24 MB) with two-pass ABR (libx264 preset `slower`, High profile, yuv420p, 30 fps,
`aq-mode=3`, 5 B-frames). Every file stays below GitHub's 50 MB limit and
`public/media/tutorial` stays under ~120 MB. The build measures the final audio for LUFS / true peak
and `verify-tutorial.mjs` re-checks loudness, first-frame brightness, stream metadata, captions and
the Tutorial page.

## Notes / limitations

- Screencasts capture real frames at variable rate (roughly 15–30 fps on motion) and are
  normalized to 30 fps during assembly; static moments are held.
- The mobile chapters embed the real app in a 390×844 same-origin iframe inside a branded showcase
  stage; the rest of the video is the real app at a 1600×900 logical layout.
- Shared builds are never faked: the Shared archive is empty and no votes/backend entries are
  seeded, so the videos show honest empty states.
- The optimizer result snapshots can report extreme scientific-notation damage values from the
  simulator engine; scenes only point at real controls/results and never fabricate numbers.
- Chromium's CSS zoom paints the Maximize popover off-frame; the video points at the Maximize
  trigger and describes it without opening that popover.
- If a scene fails because a selector drifted, run the `TUTORIAL_DRY=1` rehearsal for that shot, fix
  the scene to the real UI (do not restyle the app for the video), recapture that shot, rebalance
  targets if needed, and rebuild.
