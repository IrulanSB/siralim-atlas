# Siralim Atlas

Offline-first build planner, sourcebook and deterministic combat simulator for **Siralim Ultimate 2.0**. Fan-made; not affiliated with or endorsed by Thylacine Studios. Version **v2.1.0** (Obsidian Codex).

**Live app:** https://irulansb.github.io/siralim-atlas/ - installable PWA for desktop and phone.
**Tutorial:** https://irulansb.github.io/siralim-atlas/#/tutorial - Feature Tour (4:30) and Complete Tutorial (12:50), music and captions (no voice-over), transcript, chapters and downloadable cuts.

[![Watch the Siralim Atlas tutorial](public/media/tutorial/poster-highlight.jpg)](https://irulansb.github.io/siralim-atlas/#/tutorial)

GitHub Markdown cannot inline MP4 video. The Tutorial page streams `public/media/tutorial/tutorial-highlight-1080p.mp4` and `tutorial-full-1080p.mp4` (plus 720p cuts); a preview GIF is at `public/media/tutorial/preview.gif`, and release downloads are on [GitHub Releases](https://github.com/IrulanSB/siralim-atlas/releases) (v2.1.0). Details: [docs/TUTORIAL.md](docs/TUTORIAL.md).

**Snapshot 2026-12-19** | Siralim Ultimate 2.0 only | Steam build `20548371` | **7,317 indexed records** (99.5% sourced) | **12 Atlas guides / 60 stage snapshots** | **209 in-game icons** | **1,173 Vitest tests / 87 files**

## What it is

Siralim Atlas plans a six-creature Siralim Ultimate 2.0 party end to end, now in the **Obsidian Codex** interface: layered dark panels, gold and violet forge accents, class/status colors, in-game icons extracted from the 2.0 `data.win`, and CSS-only in-game-inspired motion (fusion ritual, trait rune, gem facets, forge marks, ink save sigil, scrying orb, status micro-icons, stat pip pops, spec-tinted embers) that respects reduced motion.

- **Home** - Saved builds in Cards or compact Rows, Shared builds when published, and Atlas build showcase cards with fanned parties and 5-stage timelines; search, filters, import/export, sharing and origin badges. A global **Command palette** (`Ctrl/⌘+K`) and **Settings** sheet (`Ctrl/⌘+,`) cover navigation, backup export/import, reset and PWA updates.
- **Build & Fusion** - six-section slot editing (Creature, Fusion, Extra traits, Artifact, Spell Gems, Notes), spec chooser showcase grid + detail panel, unified pickers, party drag reorder, Advisor/Checks/Sources drawers, Maximize, Undo/Redo and keyboard shortcuts. The full-screen **Fusion Board** route (`/build/:id/fusion`) is trait-first: party rail, trait-text search with relevance and highlighting, recommended partners shelf, drag/drop, live autosave and a replayable merge preview.
- **Numbers & Battle Replay** - deterministic expected-value combat model against the Training Dummy, 708 library scenarios or custom encounters, with smart auto-picked scenarios, clause-level Exact / Approx / Unmodeled coverage, a battle timeline and an on-demand **Battle Replay** (play/pause, 0.5×-4×, step, scrub, Expected/Best/Worst, approximate-event markers, assumptions).
- **Optimize** - local Web Worker search over every creature, fusion, order, gear and spec choice against dual benchmarks (Training Dummy + real-enemy attack), with pool/locks/rules modal, policies, stage caps, animated scrying orb, benchmark/party/change/alternative result tiles and on-demand replay simulation.
- **Compare** - arena verdict board for up to three saved or Shared builds across auto-picked or custom benchmark scenarios: scenario tabs and setup drawer, contenders, Why cards, normalized metric bars with Raw numbers, per-contender Replay, fairness/next-upgrades/build/lineup drawers, share links and Markdown/CSV/Print reports.
- **Playbook** - configurable A4/US-Letter document in Full (default) or Compact preset with parchment sheets, acquisition check-offs, shopping list, sources, commentary and optional simulator summary, wrapped in compact Obsidian chrome.
- **Atlas builds & Upgrade** - 12 Atlas-curated guides with five ordered stages each (Early, Mid, Late, Gate, Endgame), visual guide pages, costed Upgrade plans that apply with Undo or save a new copy, and stage presets in Optimize.
- **Codex & Data** - 10-tab searchable Codex with in-game icons, inline status terms, trait hover/focus previews, filters, favorites, recents and deep links; Data page with an Overview trust dashboard and a searchable **Data explorer** across the indexed shards.
- **Submit & Shared builds** - split-screen format-v2 submission editor with live Public card / Reviewer snapshot preview, essentials-first commentary, a **More commentary (optional)** accordion and a 4-step progress bar. The public **Shared builds** library starts empty; only owner-approved submissions are ever published.

Everything works offline after first load (installable PWA). There is no account system, backend, tracking or live polling.

## Screenshots

| Home - Saved cards and Atlas builds | Workbench - six-section Edit flow |
| --- | --- |
| ![Home Saved builds in Obsidian Codex Cards view](docs/screenshots/home.png) | ![Workbench Edit with party rail, six sections and Advisor strip](docs/screenshots/workbench.png) |
| **Fusion Board** | **Compare arena verdict board** |
| ![Full-screen trait-first Fusion Board with recommended partners and fused trait](docs/screenshots/fusion-board.png) | ![Compare with three auto-picked saved builds, scenario tabs and verdict](docs/screenshots/compare.png) |

More screenshots: [docs/screenshots/](docs/screenshots/) - gallery and captions in [docs/USAGE.md](docs/USAGE.md).

## Feature highlights

- **Obsidian Codex motion & icons:** CSS-only fusion ritual, trait rune, class/status colors, gem facets, forge tiers, ink save sigil, scrying orb with rifts, status micro-icons, stat pip pops and spec-tinted embers; 209 extracted icons for statuses, classes, stats, resources, specs, relics, minions, emblems and trait materials; inline status terms and Codex trait previews; reduced motion respected.
- **Home & libraries:** Saved cards default or compact Rows; search, filters, sort, rename, drag/drop or paste import, share link/code, duplicate/export/delete; Atlas showcase cards with 5-stage timelines; Shared builds when published; no tutorial banner.
- **Workbench:** six sections per slot, full trait text, Fusion result linking to the Fusion route, slim slot toolbar with More operations, slot clipboard and target operations, keyboard shortcuts (`[` `]` / Alt+←→, Alt+C/V, Ctrl/⌘+Z / Shift+Z, `?`), party drag reorder, unified pickers with full trait previews, Checks quick fixes, Advisor and Sources drawers, Maximize menu, 50-step Undo/Redo and autosave.
- **Numbers & Replay:** smart auto-picked scenario, scenario picker (quick presets, 708-entry library, custom encounters), settings drawer, tabs (Breakdown, Replay, Log, Advisor, Coverage), battle timeline, full log search, on-demand Battle Replay with Expected/Best/Worst, approximate markers, assumptions and coverage, and **Compare in this scenario** handoff.
- **Optimize:** Safe/Balanced/Max damage/Budget/Control presets, custom weights, pool modal (archetypes, themes, origins, families, classes, custom pools, Required & banned, Locks & gear), fusion/gear policies, stage presets and gear caps, acquisition limits, saved config presets, scrying-orb progress, benchmark tiles with Replay sim, Resulting party, Top changes, Why this wins, Alternatives, made-build comparison, Save copy / Export / Save & Compare.
- **Compare:** arena verdict board, scenario tabs and setup drawer, contenders with fairness chips, Why cards, visual metric bars with Raw numbers and Δ vs start, on-demand Replay per contender × scenario, Fairness & mechanisms / Next upgrades / Build details / Lineup & coverage drawers, share links with optional embedded saved builds, Markdown/CSV/Print exports.
- **Playbook:** Full default or Compact switch, 11 configurable sections, options drawer, page counts, pager and section jump, acquisition check-offs, snapshot refresh, Print / Share / Markdown / standalone HTML / JSON exports, attribution and colophon.
- **Atlas builds & Upgrade:** visual guide hero, party lineup, 5-stage stepper, stage overview with accordions, loadout, commentary/evidence/acquisition sections; save stage, save & open Edit/Numbers/Playbook, Optimize this stage, Upgrade my build; Upgrade target selects, target party tiles, envelope pills, cost tiles, prerequisites, selective apply with confirmation/Undo and save as new copy.
- **Codex & Data:** 10 Codex tabs with icons, status-term rendering, trait preview, search/facets/sorts, favorites, recents, 30-per-page pagination, detail sheets and cross-links; Data Overview (coverage, source labels, game-file text matches, 9 gaps, rules, registry, ledger) and Data Explorer with 7,317 indexed records, source filters, paging and detail drawer.
- **Submit & Shared builds:** split-screen format-v2 packet editor, live preview, readiness checks, partial parties (1-6 creatures, pristine empty slots), all 11 optional commentary fields plus content warnings and per-slot notes; GitHub issue review thread; owner approval CLI and public shard built only from approved records.
- **Command palette, Settings & PWA:** `Ctrl/⌘+K` jump to pages/builds/entries or run actions; `Ctrl/⌘+,` opens Settings with backup export, import preview/replace, reset confirmation, version/snapshot facts and PWA update check; installable offline app shell + data shards, on-demand sprite/icon runtime caching, responsive layouts.

## Quick start

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

```bash
npm install
npm run dev          # Vite dev server
npm run build        # type-check + production build into dist/
npm run preview -- --host 127.0.0.1 --port 4173
npm test             # Vitest suite: 1,173 tests across 87 files
npm run data         # rebuild gameplay, scenario, Atlas-guide and Shared-build shards, then validate
npm run smoke        # Playwright browser suite in scripts/smoke.mjs against a preview build
npm run deploy       # build and publish dist/ to the gh-pages branch (no CI)
```

For smoke checks against an existing preview, set `BASE_URL=http://127.0.0.1:4173/` (PowerShell: `$env:BASE_URL='http://127.0.0.1:4173/'`), optionally filter with `SMOKE_ONLY='data,codex'`. Documentation screenshots are captured from a dev or preview server with `node scripts/tutorial/capture-docs-screenshots.mjs` (`BASE_URL` or `--base=`, `--only=`, `--out=`).

There is no GitHub Actions or CI pipeline. Deployment is a local branch push to `gh-pages`; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

| Guide | What is inside |
| --- | --- |
| [docs/USAGE.md](docs/USAGE.md) | Every page and flow: shell, command palette, settings/backup, Home, Workbench, Fusion Board, Team, Checks, Advisor, Numbers, Battle Replay, Optimize, Compare, Playbook, Atlas guides, Upgrade, Codex, Data, Submit, Tutorial, PWA/import/export/delete |
| [docs/SIMULATOR.md](docs/SIMULATOR.md) | Formula model, Effect IR/parser, 38 statuses, triggers, minions/resurrection, Gate and Master rules, assumptions, dual benchmarks, coverage tiers, structured trace + Battle Replay, known limits |
| [docs/DATA.md](docs/DATA.md) | Source provenance, exact counts and coverage, 9 residual gaps, snapshot layout, icon extraction pipeline, data.win decoder, pipeline commands and validation |
| [docs/ATLAS_GUIDES.md](docs/ATLAS_GUIDES.md) | Atlas build guide policy, schema and compiler, all 12 guides, stage envelopes, evidence and known gaps, guide/Upgrade UI, Upgrade cost rules |
| [docs/TUTORIAL.md](docs/TUTORIAL.md) | Simplified Tutorial page, Feature Tour and Complete Tutorial videos, captions, transcript, posters, chapters, deep links and asset locations |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Manual `gh-pages` deployment, GitHub Pages setup, PWA precache/runtime caching, social preview upload, screenshot regeneration |
| [SUBMISSIONS.md](SUBMISSIONS.md) | Format-v2 packet schema, essentials-first commentary fields and limits, partial-party rules, GitHub issue flow, owner approval CLI, tests |
| [NOTICE.md](NOTICE.md) | Fan disclaimer, source attribution, in-game icon ownership |
| [CHANGELOG.md](CHANGELOG.md) | Release milestones (current: v2.1.0) |
| [data/snapshots/2026-12-19/README.md](data/snapshots/2026-12-19/README.md) | Captured game strings, cached wiki pages, curated inputs, icon extraction artifacts and refresh procedure |

## Snapshot at a glance

| Measure | Value |
| --- | --- |
| Creatures | 1,362 (all 1,362 with wiki base stats; 1,351 with documented Realm Depth, 11 without; 160 new in 2.0) |
| Traits / trait materials | 1,780 (1,763 sourced, 17 Unknown) / 1,738 (1,721 sourced, 17 Unknown); 40 creatures have no material (31 Avatars + 9 special entries) |
| Spells | 747 (all 747 sourced, including Colorwave variants and Ignis Fatuus; 82 new in 2.0) |
| Other catalogs | 43 specializations (3 new in 2.0, 2 challenge), 661 perks, 31 relics (310 ranks), 155 card sets (465 effects), 64 Artifact properties (62 materials + 2 slot descriptors), 28 Spell Gem properties (Favor Rank 4 / 1 Emblem), 324 reference rows |
| Indexed records | **7,317** = 6,609 catalog records in 10 gameplay shards (235 Game only / 5,868 Wiki only / 1,180 Game + Wiki / 34 Unknown; 99.5% sourced) + 708 scenarios. Atlas guides (12 guides / 60 stage snapshots) are a separate editorial library and are not counted in the 7,317. |
| Scenario library | 708: 272 data-backed (116 realm + 156 Master), 300 Gate of the Gods Avatar-backed proxy templates, 136 profile-only (21 story + 105 Nether + 10 False God) |
| Planner text match | 4,055 / 4,055 planner text records match installed 2.0 game strings |
| In-game icons | 209 PNGs in `public/sprites/icons/` (38 statuses, 5 classes, 6 stats, 5 resources, 43 specs, 31 relics, 17 minions, 30 emblems, 34 materials) + manifest; asset files, not gameplay data |
| Shared builds | 0 approved at start (public shard starts empty; owner-approved player submissions only) |
| Tracked gaps | 9, listed on the Data page and in [docs/DATA.md](docs/DATA.md) |

## Local checks

- `npm test` - **1,173 tests across 87 files** passing, covering build rules, sharing/import, backup, data integrity, submissions, the simulator/Effect IR/trace/full engine, optimizer and stage caps, Compare and scenario sets, Atlas guide models, Upgrade, Playbook, Advisor, command palette, icons and Codex.
- Python pipeline tests - **74 tests**: `pipeline/test_approve_submission.py` (36), `pipeline/test_build_shared_library.py` (11), `pipeline/test_build_atlas_guides.py` (12), `pipeline/test_extract_icons.py` (15).
- `python pipeline/validate_data.py` - passes: **6,609 records across 10 shards + 0 shared builds + 12 Atlas guides + 708 scenarios**, no hard errors.
- `python pipeline/extract_icons.py --check` - passes: **209 icons**, 54,773 bytes, manifest and TypeScript manifest in sync.
- Browser smoke suite - **61 Playwright checks** in `scripts/smoke.mjs` (`npm run smoke`) against a preview build; run locally before a release.

## Attribution

Siralim Atlas is a fan project and is not affiliated with, sponsored by or endorsed by Thylacine Studios. Siralim Ultimate, its names, effect text, sprites, icons, artwork and other game content belong to Thylacine Studios. Gameplay text and fixed data come from the installed 2.0 game files (Steam build 20548371) and the Siralim Ultimate Wiki (wiki.gg); story/Nether research also uses the Siralim Ultimate JP Wiki walkthrough. In-game icons are extracted from the installed 2.0 `data.win` by `pipeline/extract_icons.py` and are asset files only, not gameplay data. Scenario rules and Atlas guides are curated editorial derivations and are labeled as such. Source labels in the app are **Game**, **Wiki**, **Game + Wiki** or explicit **Unknown**; no unmodeled value is invented.

See [NOTICE.md](NOTICE.md) for full source attribution and [SUBMISSIONS.md](SUBMISSIONS.md) for Shared-build submissions.
