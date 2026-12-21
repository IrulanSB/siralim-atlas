# Siralim Atlas

Offline-first build planner, sourcebook and deterministic combat simulator for **Siralim Ultimate 2.0**. Fan-made; not affiliated with or endorsed by Thylacine Studios.

**Live app:** https://irulansb.github.io/siralim-atlas/ - installable PWA for desktop and phone.
**Tutorial:** https://irulansb.github.io/siralim-atlas/#/tutorial - Feature Tour (~4:30) and Full Tutorial (~12:50), captions, transcript and downloadable cuts.

[![Watch the Siralim Atlas tutorial](public/media/tutorial/poster-highlight.jpg)](https://irulansb.github.io/siralim-atlas/#/tutorial)

GitHub Markdown cannot inline MP4 video. The Tutorial page streams `public/media/tutorial/tutorial-highlight-1080p.mp4` and `tutorial-full-1080p.mp4` (plus 720p cuts); a preview GIF is at `public/media/tutorial/preview.gif`, and release downloads are on [GitHub Releases](https://github.com/IrulanSB/siralim-atlas/releases) (v2.0.0). Details: [docs/TUTORIAL.md](docs/TUTORIAL.md).

**Snapshot 2026-12-19** | Siralim Ultimate 2.0 only | Steam build `20548371` | **7,317 indexed records** (99.5% sourced) | **12 Atlas guides / 60 stage snapshots** | **971 Vitest tests**

## What it is

Siralim Atlas plans a six-creature Siralim Ultimate 2.0 party end to end:

- **Build** - choose a specialization (or skip and choose later), pick and fuse creatures, socket Artifacts and Spell Gems, order perks, plan Relics, Anointments, cards and Guilds. Legality warnings, quick fixes, Undo/Redo and an Advisor help as you go.
- **Simulate** - Numbers runs a deterministic, expected-value combat model against the Training Dummy, 708 library scenarios or a custom encounter, with clause-level Exact / Approx / Unmodeled coverage shown separately from enemy coverage.
- **Optimize** - a local Web Worker search evaluates every creature and fuses/order/gear moves against dual benchmarks (Training Dummy offense + real-enemy attack survival/control), with locks, rules, Atlas stage presets and gear caps.
- **Compare** - put up to three saved or Shared builds side by side across an auto-picked or custom benchmark scenario set, with fairness notes, rationale, mechanism counters, next upgrades and shareable links.
- **Print** - the Playbook is a configurable A4/US-Letter document in Full (default) or Compact preset, with acquisition route check-offs, shopping list, sources, commentary and optional simulator summary.
- **Follow Atlas builds** - 12 Atlas-curated build guides with five ordered stages each (Early, Mid, Late, Gate, Endgame). The Upgrade tab derives a costed, prerequisite-aware plan from your build to any guide stage - or to a saved/Shared build - and applies it with Undo or saves a new copy.
- **Look things up** - the Codex is a 10-tab searchable browser (creatures, traits, spells, Artifacts, gem properties, relics, specializations, perks, cards and 324 reference rows) with filters, favorites, recents and deep links. The Data ledger shows sources, coverage and every open gap.
- **Share locally or submit** - saved builds stay in this browser's storage; share or export with a link, `SA1...` code or JSON. The public **Shared builds** library starts empty and only ever publishes player submissions reviewed and approved by the site owner.

Everything works offline after first load (installable PWA). There is no account system, backend, tracking or live polling.

## Screenshots

| Home - Saved, Shared and Atlas builds | Workbench - Edit, Fusion Board and Advisor |
| --- | --- |
| ![Home library with Saved, Shared and Atlas builds tabs](docs/screenshots/home.png) | ![Workbench party editor with slot cards and Advisor rail](docs/screenshots/workbench.png) |
| **Compare** | **Atlas build guide** |
| ![Compare builds across benchmark scenarios](docs/screenshots/compare.png) | ![Atlas build guide stage page with evidence and upgrade path](docs/screenshots/guide.png) |

More screenshots: [docs/screenshots/](docs/screenshots/) - gallery and captions in [docs/USAGE.md](docs/USAGE.md).

## Feature highlights

- **Home & libraries:** compact Rows default or Cards view; search, filters and sort; Saved builds, Shared builds (when published) and Atlas builds tabs; import by drag-and-drop, `SA1...` code, share link or JSON; copies keep origin badges.
- **Workbench Edit:** specialization chooser (skip allowed; starter-eligible, New in 2.0 and Challenge filters); wide paged pickers (48 rows per page, target-slot chips, Use next, fusion preview, spell filters and recommended picks); **Fusion Board** with roster tray, pair-in-order, seat moves/swaps, role swaps, draft undo and confirm-before-apply; ordered perks (move up/down or drag); **Maximize** menu with per-group actions, confirmation for destructive steps and Undo; slot tools and copy/paste; Checks with quick fixes; **Advisor** tab blending deterministic rules, heuristics and measured next steps (with fixes, navigation and dismissals).
- **Numbers:** compact settings bar, quick presets (Training Dummy default), searchable 708-entry Scenario library, custom encounter builder (up to 10 waves x 6 enemies), clear-focused or dummy metrics, bounds, coverage tiers, assumptions, turn log, Advisor measured strip and **Compare in this scenario**.
- **Optimize:** goal presets (Balanced, Max damage, Safe, Budget, Control), per-objective weights, 14 archetype pools plus status themes/origins/custom pools, 12 move toggles, locks, required/banned constraints, fusion policy (Any / Prefer fusions / Require all fused / Preserve existing), gear policy (free / upgrade / keep), partner-pool scope, acquisition filters, stage presets and gear caps, saved config presets, cancelable background search, pinned/inspected candidates, optimized-vs-made-build comparison, **Save copy**, **Export JSON** and **Save & Compare**.
- **Compare:** up to 3 builds and up to 4 benchmark scenarios; auto-fill from relevant Shared builds (or saved builds when the library is empty); scenario set editor with auto-pick reasons; overview matrix and per-scenario panels; definitions, rationale, mechanism counters, fairness/provenance checks, next upgrades, differences-only view, Markdown/CSV/Print export and links carrying settings, scenario set and optional embedded saved builds.
- **Playbook:** Full default or Compact switch; 11 configurable sections (8 on by default), page counts, jump-to-page and section nav; paper, margins, colour/ink, assumptions depth, sources mode, detail levels, turn log and print-ticks options; acquisition-route check-offs with reset Undo; snapshot staleness with Refresh from build; Print, Share, Markdown, standalone HTML and JSON exports.
- **Atlas builds & Upgrade:** 12 curated guides / 60 stage snapshots with overview, commentary, evidence, known model gaps and per-stage changes/tips; save a stage copy or open it in Optimize with stage caps; Upgrade plan shows modeled costs (Brimstone, Piety, perk points, card copies, guild ranks, Nether rarity) and unmodeled notes, expands prerequisites, confirms destructive actions, applies with Undo and can save as a new copy.
- **Codex & Data:** 10 Codex tabs with search, sorts, facets, favorites, recents, 30-per-page catalog pagination, detail sheets and cross-links; Data ledger with source coverage, snapshot notes, text-match counts, 9 open gaps and the Shared-builds review state.
- **Submit & Shared builds:** format-v2 submission packets support partial parties (1-6 creatures, pristine empty slots), 11 optional commentary fields, content warnings and per-slot notes; GitHub issue is the public review thread; only owner-approved records enter `public/data/sharedBuilds.json` through the local pipeline.
- **PWA & mobile:** installable, offline app shell + data, on-demand sprite caching, responsive rows/cards, mobile navigation and a slot sheet.

## Quick start

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

```bash
npm install
npm run dev          # Vite dev server
npm run build        # type-check + production build into dist/
npm run preview -- --host 127.0.0.1 --port 4173
npm test             # Vitest suite: 971 tests across 67 files
npm run data         # rebuild gameplay, scenario, Atlas-guide and Shared-build shards, then validate
npm run smoke        # Playwright checks against a preview build
npm run deploy       # build and publish dist/ to the gh-pages branch (no CI)
```

For smoke checks against an existing preview, set `BASE_URL=http://127.0.0.1:4173/` (PowerShell: `$env:BASE_URL='http://127.0.0.1:4173/'`), optionally filter with `SMOKE_ONLY='data,codex'`.

There is no GitHub Actions or CI pipeline. Deployment is a local branch push to `gh-pages`; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

| Guide | What is inside |
| --- | --- |
| [docs/USAGE.md](docs/USAGE.md) | Every page and feature: Home, Workbench, Fusion Board, Team, Checks, Advisor, Numbers, Optimize, Compare, Playbook, Atlas builds, Upgrade, Codex, Data, Submit, Tutorial, PWA/import/export/delete behavior |
| [docs/SIMULATOR.md](docs/SIMULATOR.md) | Formula model, Effect IR/parser, all 38 statuses, triggers, minions/resurrection, Gate and Master rules, assumptions, dual benchmarks, coverage tiers, known limits |
| [docs/DATA.md](docs/DATA.md) | Source provenance, exact counts and coverage, 9 residual gaps, snapshot layout, pipeline commands and validation |
| [docs/ATLAS_GUIDES.md](docs/ATLAS_GUIDES.md) | Atlas build guide policy, schema and compiler, all 12 guides, stage envelopes, evidence and known gaps, Upgrade cost rules, how to contribute |
| [docs/TUTORIAL.md](docs/TUTORIAL.md) | Tutorial page, Feature Tour and Full Tutorial videos, captions, transcript, posters, chapter links and asset locations |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Manual `gh-pages` deployment, GitHub Pages setup, PWA precache/runtime caching, social preview upload, screenshots |
| [SUBMISSIONS.md](SUBMISSIONS.md) | Format-v2 packet schema, commentary fields and limits, partial-party rules, GitHub issue flow, owner approval CLI, tests |
| [NOTICE.md](NOTICE.md) | Fan disclaimer, source attribution and ownership |
| [CHANGELOG.md](CHANGELOG.md) | Release milestones |
| [data/snapshots/2026-12-19/README.md](data/snapshots/2026-12-19/README.md) | Captured game strings, cached wiki pages, curated scenario inputs and refresh procedure |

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
| Shared builds | 0 approved at start (public shard starts empty; owner-approved player submissions only) |
| Tracked gaps | 9, listed on the Data page and in [docs/DATA.md](docs/DATA.md) |

## Local checks

- `npm test` - **971 tests across 67 files** passing, covering build rules, sharing/import, data integrity, submissions, the simulator/Effect IR/full engine, optimizer and stage caps, Compare and scenario sets, Atlas guide models, Upgrade, Playbook, Advisor and Codex.
- Python pipeline tests - **59 tests**: `pipeline/test_approve_submission.py` (36), `pipeline/test_build_shared_library.py` (11), `pipeline/test_build_atlas_guides.py` (12).
- `python pipeline/validate_data.py` - passes: **6,609 records across 10 shards + 0 shared builds + 12 Atlas guides + 708 scenarios**, no hard errors.
- `npm run smoke` - Playwright browser suite in `scripts/smoke.mjs` against a production preview; run it locally before a release.

## Attribution

Siralim Atlas is a fan project and is not affiliated with, sponsored by or endorsed by Thylacine Studios. Siralim Ultimate, its names, effect text, sprites, artwork and other game content belong to Thylacine Studios. Gameplay text and fixed data come from the installed 2.0 game files (Steam build 20548371) and the Siralim Ultimate Wiki (wiki.gg); story/Nether research also uses the Siralim Ultimate JP Wiki walkthrough. Scenario rules and Atlas guides are curated editorial derivations and are labeled as such. Source labels in the app are **Game**, **Wiki**, **Game + Wiki** or explicit **Unknown**; no unmodeled value is invented.

See [NOTICE.md](NOTICE.md) for full source attribution and [SUBMISSIONS.md](SUBMISSIONS.md) for Shared-build submissions.
