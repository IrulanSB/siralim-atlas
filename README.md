# Siralim Atlas

Offline-first build planner, sourcebook and deterministic combat simulator for **Siralim Ultimate 2.0**. Fan-made; not affiliated with or endorsed by Thylacine Studios. Version **v3.0.0** (Siralim Industrial).

**Live app:** https://irulansb.github.io/siralim-atlas/ - installable PWA for desktop and phone.
**Tutorial:** https://irulansb.github.io/siralim-atlas/#/tutorial - Feature Tour (~3:30) and Complete Tutorial (~10:00), music and bold captions (no voice-over), chapters and downloadable cuts.
**Release:** [v3.0.0](https://github.com/IrulanSB/siralim-atlas/releases/tag/v3.0.0) (tutorial downloads and release notes; see [Releases](https://github.com/IrulanSB/siralim-atlas/releases)).

[![Watch the Siralim Atlas tutorial](public/media/tutorial/poster-highlight.jpg)](https://irulansb.github.io/siralim-atlas/#/tutorial)

GitHub Markdown cannot inline MP4 video. The Tutorial page streams `public/media/tutorial/tutorial-highlight-1080p.mp4` and `tutorial-full-1080p.mp4` (plus 720p cuts); a preview GIF is at `public/media/tutorial/preview.gif`. Details: [docs/TUTORIAL.md](docs/TUTORIAL.md).

**Snapshot 2026-12-19** | Siralim Ultimate 2.0 only | Steam build `20548371` | **7,317 indexed records** (99.5% sourced) | **708 scenarios** | **209 in-game icons** | **1,269 Vitest tests / 94 files** | **84 Python tests**

## What is it

Siralim Atlas plans a six-creature Siralim Ultimate 2.0 party end to end in the **Siralim Industrial** interface (Direction C): flat steel/olive/brass surfaces, 2-3px corners, ultra-dense 11-12px controls, a 36px top bar and 34px workspace bar, Trebuchet MS headings / Segoe UI text, and crisp fast showpiece motion that respects reduced motion. One fixed UI for everyone - no layout, density or display toggles.

- **Home - Builds | Shared:** dense table rows with mini party sprites for Saved builds and owner-approved Shared builds; search, filters, sorting (including Most upvoted), import, inline rename, per-row actions, Shared detail modal with community votes, revision history and a Simulated evidence summary. In-review submissions from the optional community API appear below Shared builds with preview and reactions.
- **Workbench - unified builder:** six-row roster with three visible trait slots per creature (Innate, Fused, Artifact), inline fusion partner picker with live fused-trait / effective-class / averaged-stats preview, and a docked right-hand inspector/picker (Inspector, Advisor, Checks, Sources) with fast indexed search and a full filter bar. A More expander per row holds Artifact, Nether, Spell Gems, Notes and slot tools; Sheet | Team switches to the compact team rules editor.
- **Numbers & Compare:** deterministic expected-value combat simulator with auto-picked scenarios, change/why strip, outcome tiles, battle timeline, Breakdown/Replay/Log/Advisor/Coverage tabs, on-demand Battle Replay, and a flat dense settings drawer. Compare is an arena verdict board for up to three builds across auto-picked or custom scenarios with Why cards, fairness drawers, per-contender Replay, share links and Markdown/CSV/Print reports.
- **Optimize:** background job queue with one running job at a time (FIFO, duplicate request dedupe), a persistent worker pool of up to four workers, and four parallel search variants (balanced, fusion, roster, gear) merged deterministically. A docked job strip and completion toast stay available across routes; no effort setting - every run uses the best search. Selected candidate, pins and results persist per build.
- **Upgrade:** target any Saved or Shared build or paste a share code/link/JSON, inspect a before/after diff for Slots I-VI and Team, pick actions with presets and prerequisite cascades, review grouped changes and grouped costs plus unmodeled chips, confirm destructive changes, apply with Undo and save a copy.
- **Playbook:** printable A4/US-Letter parchment sheets with a sticky desktop options rail (>=1180px), inline collapsible options below that, sticky toolbar and pager, checklist progress, Share, Markdown / standalone HTML / JSON exports and Print / Save PDF.
- **Codex + Data (13 flat tabs):** Creatures, Traits, Spells, Artifacts, Gem properties, Relics, Specializations, Perks, Cards, Materials (1,738), Scenarios (708), Reference (324), and Data (Overview trust dashboard + Data explorer across 7,317 indexed records, 10 shards, scenarios and 354 reference rows with raw JSON drawer).
- **Settings hub:** one right-hand drawer (bottom sheet on phone) with nine instant-save sections - Data backup, Sim & replay defaults, Optimizer defaults, Playbook defaults, Advisor defaults, Compare defaults, Data tools, Shortcuts and App & updates.
- **Submit, voting & Shared builds:** Submit lives in the build workspace (`/build/:id/submit`) with three steps (Describe, Preview, Submit), format-v2 packets including partial 1-6 creature parties, duplicate blocking, local receipts with In review / Approved chips, Simulated evidence and GitHub reaction voting on the submission issue.
- **Optional community backend (`iru-api`):** a zero-cost Cloudflare Worker + KV + hourly Cron hub supplies cached live votes, the In-review queue, root-site project cards and anonymous daily counters. `public/api-config.json` ships with `{ "apiBaseUrl": "" }`: empty means the app is fully static/offline and falls back to shard snapshots; deploy once and paste the Worker URL to enable live community data.

Everything works offline after first load (installable PWA). Atlas has no accounts, tracking or live polling. Screenshots and full docs are below; backend deployment notes are in [docs/BACKEND.md](docs/BACKEND.md).
No GitHub Actions or CI: every release is tested and deployed locally (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).

## Screenshots

| Home - Builds dense table | Workbench - unified sheet + inspector |
| --- | --- |
| ![Home Builds table with four seeded builds](docs/screenshots/home.png) | ![Workbench unified roster with trait slots and docked inspector](docs/screenshots/workbench.png) |
| **Fusion partner picker** | **Optimize - background job results** |
| ![Docked fusion partner picker with live fusion preview](docs/screenshots/fusion-picker.png) | ![Optimize results with dual benchmark tiles and resulting party](docs/screenshots/optimize.png) |
| **Compare arena board** | **Playbook with sticky rail** |
| ![Compare arena verdict board with three saved builds](docs/screenshots/compare.png) | ![Playbook with sticky options rail and first parchment page](docs/screenshots/playbook.png) |
| **Codex - 13 tabs** | **Codex Data tab** |
| ![Codex Creatures tab showing 13 category tabs](docs/screenshots/codex.png) | ![Codex Data tab trust dashboard](docs/screenshots/codex-data.png) |
| **Upgrade diff** | **Submit (build context)** |
| ![Upgrade before and after diff with saved target](docs/screenshots/upgrade.png) | ![Submit Describe step with live preview and checks](docs/screenshots/submit.png) |
| **Tutorial** | **Mobile Home** |
| ![Tutorial page with two cuts, player, chapters and quick start](docs/screenshots/tutorial.png) | ![Phone Home at 390px with dense build rows and bottom navigation](docs/screenshots/mobile-home.png) |

More screenshots: [docs/screenshots/](docs/screenshots/) - gallery and captions in [docs/USAGE.md](docs/USAGE.md).

## Quick start

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

```bash
npm install
npm run dev          # Vite dev server
npm run build        # type-check + production build into dist/
npm run preview -- --host 127.0.0.1 --port 4173
npm test             # Vitest suite: 1,269 tests across 94 files
npm run data         # rebuild gameplay, scenario and Shared-build shards, then validate
npm run smoke        # Playwright browser suite in scripts/smoke.mjs against a preview build
npm run deploy       # build and publish dist/ to the gh-pages branch (no CI)
```

For smoke checks against an existing preview, set `BASE_URL=http://127.0.0.1:4173/` (PowerShell: `$env:BASE_URL='http://127.0.0.1:4173/'`), optionally filter with `SMOKE_ONLY='data,codex'`. Documentation screenshots are captured from a dev or preview server with `node scripts/tutorial/capture-docs-screenshots.mjs` (`BASE_URL` or `--base=`, `--only=`, `--out=`). There is no GitHub Actions or CI pipeline. Deployment is a local branch push to `gh-pages`; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

| Guide | What is inside |
| --- | --- |
| [docs/USAGE.md](docs/USAGE.md) | Every page and flow: shell, Settings hub, Home Builds/Shared, voting and In review, Workbench unified sheet/pickers/More, Inspector/Advisor/Checks/Sources, Numbers, Battle Replay, Optimize background jobs, Compare, Playbook sticky rail, Codex 13 tabs + Data, Upgrade diff, build-context Submit, Tutorial, PWA/import/export/delete |
| [docs/SIMULATOR.md](docs/SIMULATOR.md) | Formula model, Effect IR/parser, 38 statuses, triggers, minions/resurrection, Gate and Master rules, assumptions, dual benchmarks, coverage tiers, structured trace + Battle Replay, optimizer algorithms/quality/runtime, known limits |
| [docs/DATA.md](docs/DATA.md) | Source provenance, exact counts and coverage, 9 residual gaps, snapshot layout, icon extraction pipeline, data.win decoder, pipeline commands and validation |
| [docs/BACKEND.md](docs/BACKEND.md) | Optional `iru-api` Cloudflare Worker: endpoints and response shapes, KV cache model, free-tier limits, deployment, `api-config.json`, root-site counters, generic repo feeds, privacy/CORS/security |
| [docs/TUTORIAL.md](docs/TUTORIAL.md) | Simplified Tutorial page, Feature Tour and Complete Tutorial cuts, captions, transcript, posters, chapters, deep links and asset locations |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Manual `gh-pages` deployment, GitHub Pages setup, PWA precache/runtime caching, backend/root deploy summary, social preview upload, screenshot regeneration |
| [SUBMISSIONS.md](SUBMISSIONS.md) | Format-v2 packet schema, commentary limits, partial-party rules, build-context Submit flow, GitHub issue template, owner `publish_submission.py` / `submission_queue.py` CLI, optional evidence and reaction fields |
| [NOTICE.md](NOTICE.md) | Fan disclaimer, source attribution, in-game icon ownership, optional backend and GitHub reactions note |
| [CHANGELOG.md](CHANGELOG.md) | Release milestones (current: v3.0.0) |
| [data/snapshots/2026-12-19/README.md](data/snapshots/2026-12-19/README.md) | Captured game strings, cached wiki pages, curated inputs, Shared-build schema and icon extraction artifacts |

## Snapshot at a glance

| Measure | Value |
| --- | --- |
| Creatures | 1,362 (all 1,362 with wiki base stats; 1,351 with documented Realm Depth, 11 without; 160 new in 2.0) |
| Traits / trait materials | 1,780 (1,763 sourced, 17 Unknown) / 1,738 (1,721 sourced, 17 Unknown); 40 creatures have no material (31 Avatars + 9 special entries) |
| Spells | 747 (all 747 sourced, including Colorwave variants and Ignis Fatuus; 82 new in 2.0) |
| Other catalogs | 43 specializations (3 new in 2.0, 2 challenge), 661 perks, 31 relics (310 ranks), 155 card sets (465 effects), 64 Artifact properties (62 materials + 2 slot descriptors), 28 Spell Gem properties (Favor Rank 4 / 1 Emblem), 324 reference rows |
| Indexed records | **7,317** = 6,609 catalog records in 10 gameplay shards (235 Game only / 5,868 Wiki only / 1,180 Game + Wiki / 34 Unknown; 99.5% sourced) + 708 scenarios |
| Scenario library | 708: 272 data-backed (116 realm + 156 Master), 300 Gate of the Gods Avatar-backed proxy templates, 136 profile-only (21 story + 105 Nether + 10 False God) |
| Planner text match | 4,055 / 4,055 planner text records match installed 2.0 game strings |
| In-game icons | 209 PNGs in `public/sprites/icons/` (38 statuses, 5 classes, 6 stats, 5 resources, 43 specs, 31 relics, 17 minions, 30 emblems, 34 materials) + manifest; asset files, not gameplay data |
| Shared builds | 0 approved at launch (public shard starts empty; owner-approved player submissions only; optional new schema fields on approved records) |
| Tracked gaps | 9, listed on the Codex Data tab and in [docs/DATA.md](docs/DATA.md) |

## Local checks

- `npm test` - **1,269 tests across 94 files** covering build rules, sharing/import, backup, data integrity, submissions, the simulator/Effect IR/trace/full engine, optimizer quality/stage caps/variants, background jobs, Compare, Upgrade diff, Playbook, Advisor, settings/Data tools, command palette, Backend client, icons and Codex.
- Python pipeline tests - **84 tests**: `pipeline/test_approve_submission.py` (40), `pipeline/test_build_shared_library.py` (13), `pipeline/test_extract_icons.py` (15), `pipeline/test_publish_submission.py` (7), `pipeline/test_sim_evidence.py` (2), `pipeline/test_submission_queue.py` (7).
- `python pipeline/validate_data.py` - passes: **Validated 6609 records across 10 shards + 0 shared builds + 708 scenarios**, no hard errors.
- `python pipeline/extract_icons.py --check` - passes: **209 icons**, 54,773 bytes, manifest and TypeScript manifest in sync.
- Browser smoke suite - **52 Playwright checks** in `scripts/smoke.mjs` (`npm run smoke`) against a preview build; run locally before a release.

## Attribution

Siralim Atlas is a fan project and is not affiliated with, sponsored by or endorsed by Thylacine Studios. Siralim Ultimate, its names, effect text, sprites, icons, artwork and other game content belong to Thylacine Studios. Gameplay text and fixed data come from the installed 2.0 game files (Steam build 20548371) and the Siralim Ultimate Wiki (wiki.gg); story/Nether research also uses the Siralim Ultimate JP Wiki walkthrough. In-game icons are extracted from the installed 2.0 `data.win` by `pipeline/extract_icons.py` and are asset files only, not gameplay data. Scenario rules are curated editorial derivations and are labeled as such. Source labels in the app are **Game**, **Wiki**, **Game + Wiki** or explicit **Unknown**; no unmodeled value is invented.

Community votes are GitHub reactions on public submission issues; the optional `iru-api` Worker reads public GitHub data and is documented in [docs/BACKEND.md](docs/BACKEND.md). See [NOTICE.md](NOTICE.md) for full source attribution and [SUBMISSIONS.md](SUBMISSIONS.md) for Shared-build submissions.
