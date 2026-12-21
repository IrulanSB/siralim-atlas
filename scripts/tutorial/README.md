# Tutorial video pipeline (`scripts/tutorial/`)

Reproducible capture → music → encode → verification pipeline for the two tutorial cuts on
`/#/tutorial`:

| Cut | Label | Length | Files |
| --- | --- | --- | --- |
| `highlight` | Feature Tour | 4:30 (270 s) | `tutorial-highlight-1080p.mp4`, `tutorial-highlight-720p.mp4`, `tutorial-highlight.en.vtt/.srt` |
| `full` | Complete Tutorial | 12:50 (770 s) | `tutorial-full-1080p.mp4`, `tutorial-full-720p.mp4`, `tutorial-full.en.vtt/.srt` |

Shared assets: `poster-highlight.jpg`, `poster-full.jpg`, `shot-*.jpg` (feature cards),
`preview.gif`, `transcript.md`. Everything lives in `public/media/tutorial/` (excluded from the
service-worker precache in `vite.config.ts`).

Both cuts are recorded from the **real app** against real compiled Atlas guides and four seeded
Saved builds derived from `public/data/atlasGuides.json` stage snapshots (Hell Knight Endgame,
Animator Endgame, Pyromancer Endgame, Hell Knight Mid 4/6). No Shared builds are seeded — the
Shared library is empty and the videos say so. Music is synthesized from scratch with NumPy; there
is **no voice narration** and no third-party media.

## Requirements

- Node 20+ with the repo's `playwright` (Chromium installed via `npx playwright install chromium`).
- Python 3.10+ with `numpy` (only needed by `generate-music.py`).
- FFmpeg + FFprobe with libx264 and AAC (the scripts default to a portable static build extracted
  under `C:/Windows/Temp/opencode/video-prod/ffmpeg/...`; override with `FFMPEG` / `FFPROBE` env
  vars or put `ffmpeg`/`ffprobe` on `PATH`).
- A production build: `npm run build` (the capture script starts `vite preview` on port 4195
  automatically when no server is reachable).

Working files (JPEG frames, intermediate encodes, WAV music) go to
`C:/Windows/Temp/opencode/video-prod/tutorial` by default (`TUTORIAL_WORK` overrides). Nothing
large is written into the repo besides the final `public/media/tutorial/**` assets.

## One-time / full rebuild

```powershell
npm run build
node scripts/tutorial/capture-tutorial.mjs                  # ~20 min: 20 title cards + 57 app shots
node scripts/tutorial/build-video.mjs                       # music + encode + posters + captions + timeline.json
node scripts/tutorial/verify-tutorial.mjs                   # ffprobe + Playwright checks on port 4195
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

## Files

| File | Purpose |
| --- | --- |
| `timeline.config.mjs` | Single source of truth: cuts, chapters, shots, target durations, title-card copy. Edit target durations here (the outro card absorbs small remainders, 4–10 s). |
| `scenes/part1..part4.mjs` | Modular scene scripts (`shot id → { topic, run(ctx) }`): real clicks, typing, scrolling, callouts and captions. |
| `capture-kit.mjs` | Screencast frame recorder (JPEG frames + timing marks + caption spans), overlay injection, mobile-iframe stage helpers, dry mode. |
| `overlay.mjs` | Browser-side overlay (topic chip, bold captions, callout boxes, pointer + click ripples), title-card HTML and the 390×844 phone stage. |
| `seed.mjs` | Builds the four demo Saved builds from real Atlas guide stage snapshots (`localStorage` key `siralim-atlas.builds.v1`). |
| `capture-tutorial.mjs` | Playwright driver. Starts `vite preview` on 4195 if needed, records cards and shots, keeps marks/captions in `manifest.json`. |
| `generate-music.py` | NumPy synthesizer for the two original 108 BPM dark-fantasy/synth beds (48 kHz stereo WAV). |
| `timeline-lib.mjs` | Timeline computation, VTT/SRT caption generation, transcripts, `timeline.json` writer (shared with `write-placeholder.mjs`). |
| `build-video.mjs` | Frame-concat → 1080p30 intermediates → cut masters → loudness-normalized music mux → CRF or two-pass budgeted H.264/AAC MP4s (1080p + 720p), posters, thumbs, `preview.gif`, `transcript.md`, `timeline.json`. |
| `verify-tutorial.mjs` | ffprobe assets, caption/timeline integrity, and Playwright checks of `/#/tutorial` (tabs, video metadata, chapters, deep links, transcript, downloads, Home card, footer, mobile 390 no overflow, autoplay absent). |

## How timings stay in lockstep

1. Each shot is recorded in real time at 1920×1080 with a visible browser (`#root { zoom: 1.2 }`)
   and the injected overlay. The recorder stores `in` (after page setup), `actionEnd`, `duration`
   and caption spans relative to the first frame.
2. `build-video.mjs` trims every shot from `in` to its `target` seconds and trims title cards to
   per-cut durations. The intro card skips its first ~0.9 s of entrance animation and has no fade-in
   so frame 0 (and the Tutorial page preview) opens on the finished title card. Chapter start/end
   times are the cumulative sums of those trims; the outro card absorbs the remainder so each cut
   hits 270 s / 770 s exactly.
3. The same computed timeline, measured caption spans and final file sizes are written to
   `src/features/tutorial/timeline.json`, which `TutorialPage.tsx` renders. Re-run
   `build-video.mjs` after changing any target so chapter timestamps and transcripts stay exact.

## Overlay, captions and music

- Captions are **baked in** by `overlay.mjs` (38 px bold white with a dark gradient bar) and also
  emitted as soft `.vtt`/`.srt` tracks plus `transcript.md`.
- Caption text is plain-English narration of real on-screen actions; `<em>…</em>` renders gold.
- Music: 108 BPM, D minor (i–VI–III–VII with a lift to III–VII–i–VI), additive-synth pads, plucks,
  sub bass, kick/snare/hats, risers/impacts. It is soft-clipped and peak-normalized in Python; the
  build measures LUFS with `loudnorm`, applies a linear gain to −14 LUFS (with a look-ahead limiter
  if needed) and encodes AAC 48 kHz stereo (160 kbps for the tour at 1080p, 128 kbps otherwise)
  with 0.5 s fade-in / 1.8 s fade-out.

## Size budgets

`build-video.mjs` enforces per-file budgets (highlight 1080p 24.5 MB / 720p 12.6 MB, full 1080p
44.5 MB / 720p 27.5 MB) with two-pass ABR (libx264 preset `slower`, High profile, yuv420p, 30 fps,
`aq-mode=3`, 5 B-frames; CRF overshoots these budgets by 2–3× on 1080p UI capture). Every file stays
below GitHub's 50 MB limit and `public/media/tutorial` stays under ~120 MB (currently ~112 MB).
The build measures the final audio for LUFS / true peak and `verify-tutorial.mjs` re-checks
loudness, first-frame brightness, stream metadata, captions and the Tutorial page.

## Notes / limitations

- Screencasts capture real frames at variable rate (roughly 15–30 fps on motion) and are
  normalized to 30 fps during assembly; static moments are held.
- The mobile chapter embeds the real app in a 390×844 same-origin iframe inside a branded showcase
  stage; the rest of the video is the real app at a 1600×900 logical layout.
- Shared builds are never faked: the Shared library is empty, so the Submit chapter shows the
  owner-review workflow, preflight checks and the Data ledger's "0 approved shared builds".
- `c4-artifact` and similar scenes intentionally show labels/hover states without changing data
  unless the caption says an action was applied.
