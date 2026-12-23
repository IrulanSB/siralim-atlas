# Siralim Atlas — Siralim Ultimate Build Planner

Fan-made build planner, sourcebook and deterministic combat simulator for **Siralim Ultimate 2.0**. Current version **v4.0.0 "Siralim Industrial"** (final public/marketing release). Not affiliated with, sponsored by or endorsed by Thylacine Studios.

- **Live app:** https://irulansb.github.io/siralim-atlas/ — installable offline PWA for desktop and phone.
- **Tutorial:** https://irulansb.github.io/siralim-atlas/#/tutorial — one 1:35 walkthrough video (`tutorial-walkthrough` 1080p/720p MP4 + VTT/SRT + `poster-walkthrough.jpg`, 12 chapters) plus 8 visual Quick Start cards and 9 step-by-step visual guides.
- **Data:** https://irulansb.github.io/siralim-atlas/#/codex?tab=data — Data tab with Overview trust dashboard and Data explorer.
- **Settings:** https://irulansb.github.io/siralim-atlas/#/settings — full-page hub for Sim & replay, Optimize, Playbook, Advisor, Compare, Storage & backup, Shortcuts and About & updates.
- **Source & issues:** https://github.com/IrulanSB/siralim-atlas — **Releases:** https://github.com/IrulanSB/siralim-atlas/releases
- **Siralim Wiki:** https://siralimultimate.wiki.gg/

**Snapshot 2026-12-19** · Siralim Ultimate 2.0 only · Steam build `20548371` · **7,612 indexed records** (99.6% sourced) · **1,003 scenarios** (867 simulatable / 136 profile-only) · **1,362 creatures** · **209 in-game icons** · **23 animation atlases** · **1,576 Vitest tests / 122 files** · **140 Worker tests** · **123 Python tests** · **23 browser smoke checks** · **0 approved Shared builds at launch**

## What is it

Siralim Atlas plans a six-creature Siralim Ultimate 2.0 party end to end in the flat **Siralim Industrial** interface: steel/olive/brass panels, 2–3px corners, an 11px UI floor with 12px body copy, 28–32px desktop controls (44px touch), no gradients or glows, and short one-shot motion that respects `prefers-reduced-motion`. The canonical brand is **Siralim Atlas — Siralim Ultimate Build Planner**; the version number appears only in **Settings → About & updates**.

- **Command center & Settings hub:** flat 760px `Ctrl/⌘+K` palette with **Go · Builds · Codex · Actions** scopes, typed result tabs with counts, settings/data-tool indexing, recents and an in-palette saved-build picker. Full-page `#/settings` with a **Play / Data / App** rail, search, one section at a time, Storage & backup table, scoped resets, Danger zone and About. Shell navigation is **Builds · Compare · Codex** with a labelled Search button, Settings gear, full pinned footer (GitHub · Releases · Siralim Wiki · Tutorial · Data · Settings) and a 7-tab workspace bar (Edit · Numbers · Optimize · Upgrade · Playbook · Compare · Submit).
- **Home — Builds | Shared:** dense saved rows with lean **Open + ⋯** actions (Share…, Export JSON, Duplicate build, Submit build…, Delete build…); **Shared** segmented into **Approved | In review** with cached in-review rows, Retry/stale note, and a **Submissions** receipts panel (status, reviewer note, copy link, resubmit revision, remove).
- **Workbench — Sheet · Team · Setup:** unified builder with a collapsible right dock and hover/focus **peek card**; inline 300px tabbed gear panel **Artifact | Nether | Spell Gems | Notes** with copy/paste gear and a safe **Slot** operations menu with Undo; in-page 3-column **Setup** workspace (searchable 43-spec list, full perk rank/anointment editor starting at 0, quick fills, Royal Highborn cap guard); read-only **Team** summary with Relics, Cards, Guilds and Notes. One docked picker with fixed preview band, stable hover/select, per-build search memory, hidden slide-over Filters, Clear selection and one-shot animation previews.
- **Numbers & Replay:** four hero tiles, simulated sequence strip and collapsible battle timeline, turn chart and outcome/source/party/enemy visuals, scenario chip with Fit/Why/Change/Re-pick, local **Run overrides** (Difficulty 0–10 Gate only, Instability 0–5 not modeled, Objective Clear / No-loss / Survival N, Settings link, suggested benchmark ladder), and deep-link replay at `/build/:id/replay?beat=&rng=&scenario=` with on-demand extracted animation FX.
- **Optimize:** goal-first config rail, persistent background job queue with **All jobs (N)** modal (one active job FIFO, reload-interrupted jobs restored paused, queued reorder/cancel), 4 search variants across up to 4 warm workers, outcome dashboard, **Details & trust**, and the Q44 live phase stage (Formation Bay, Swap Bench, Fusion Crucible, Battle Line) with real Efreet assets.
- **Compare:** up to 3 builds across up to 4 benchmark scenarios on an arena-first board (Raw / Δ vs start, normalized metric bars) with a single **Details** drawer (Why, Fairness & mechanisms, Lineup & coverage, Next upgrades, Build details), on-demand Replay, shared metrics (Consistency capped 0–100 + raw, credited vs raw damage, one triggers/approx source, tied leaders).
- **Upgrade:** saved, Shared or pasted target (`.atlas.json`, share code/link, `.playbook.json` live preview), non-destructive default selection, presets, collapsible diff **By slot / By kind / By cost**, single Apply, Undo and Save as new build.
- **Playbook:** **Compact** 22-page default with preflight, smart defaults (sources index, commentary hidden when empty, notes on when present), sticky desktop rail / mobile Options bottom sheet, real Settings link, Print, Share and one Export sheet (HTML, Markdown, Build JSON, Playbook bundle).
- **Codex + Data:** category switcher **Creatures · Equipment · World** with sub-tabs and a pinned **Data** tab; visual creature stat grid and side drawer, search + Filters panel + chips, Materials icon grid, Scenarios with readiness badges and **Simulate →**. Data tab has **Overview** (dynamic trust dashboard: 99.6% sourced, 867 simulatable, 136 profile-only, 7,612 records, 1,362 creatures, 1,003 scenarios) and **Data explorer** (7,612 indexed records plus Reference 354 = Codex 324 + 30 realms).
- **Submit, Shared page & voting:** backend-native 3-step **Submit** at `/build/:id/submit` (five required Describe fields + collapsed More detail, Preview with Simulated evidence and checks, Turnstile-verified direct submit → receipt **In review**, reviewer notes, **Resubmit revision vN** with Supersedes/diff). Full `/shared/:slug` page with in-app anonymous up/down voting + optional one emoji reaction, Simulated charts, revision timeline, collapsed Details & sources and **Save a copy**. No GitHub account or issue handoff in the user flow.
- **Backend-native community service (`iru-api` v4):** live and healthy at `https://iru-api.iru-api.workers.dev` (`/health` reports `atlasDb: true`, `turnstileRequired: true`) — Cloudflare Worker + D1 `iru-api-atlas` (submissions, votes, reactions, rate limits, cache metadata) + KV `IRU_KV` throttled read cache + hourly cron. Public endpoints: `POST /v1/atlas/submissions`, `GET /v1/atlas/submissions?status=approved`, `GET /v1/atlas/submissions/{id}`, `GET /v1/atlas/pending`, `POST /v1/atlas/submissions/{id}/vote`, `POST /v1/atlas/submissions/{id}/reaction`, `GET /v1/atlas/votes?ids=…`, `GET /v1/atlas/votes/summary?ids=…`, `GET /v1/atlas/submissions/{id}/votes` and `GET /health`; admin endpoints are under `/v1/admin/*` with `Authorization: Bearer ADMIN_TOKEN`. Turnstile is required on submissions and first ballots; anonymous ballots use HMAC-signed tokens; deterministic content filtering holds suspicious submissions and rejects severe ones with generic errors; admin API drives moderation. `public/api-config.json` carries the live Worker URL and public Turnstile site key; emptying/invalidating `apiBaseUrl` disables all community calls and falls back to the committed snapshot/offline mode. Legacy read-only GitHub-backed endpoints are preserved.
- **Tutorial:** one 1:35 walkthrough video (`tutorial-walkthrough` assets, 12 chapters, music + bold captions, no voice-over) plus 8 visual Quick Start cards, 9 step-by-step visual guides and linked routes into Home, Shared, Compare, Codex/Data, Settings and Tutorial; `?chapter=` deep links. No onboarding overlays/checklists anywhere.

Everything works offline after first load (installable PWA). Atlas has no accounts, cookies, tracking or polling. There are **no GitHub Actions or CI**: every release is tested and deployed locally (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).

## Screenshots

| | |
| --- | --- |
| ![Home Builds with lean row menu and Shared segments](docs/screenshots/home.png) **Home** — Builds rows with Open + 5-item ⋯ menu, Shared Approved \| In review, toolbar | ![Workbench unified sheet, dock and peek card](docs/screenshots/workbench.png) **Workbench** — Sheet / Team / Setup, roster trait slots, right dock and inline gear panel |
| ![Docked picker with live fusion preview](docs/screenshots/fusion-picker.png) **Docked picker** — fixed preview band, search memory, hidden Filters overlay, one-shot animation preview | ![Optimize with goal rail, live stage and outcome results](docs/screenshots/optimize.png) **Optimize** — goal-first rail, Q44 live stage, All jobs (N), outcome dashboard and Details & trust |
| ![Compare arena verdict board](docs/screenshots/compare.png) **Compare** — arena board, Raw / Δ vs start bars, single Details drawer | ![Playbook Compact default with sticky rail](docs/screenshots/playbook.png) **Playbook** — Compact default, sticky rail, Export sheet and Print |
| ![Codex category switcher, sub-tabs and creature grid](docs/screenshots/codex.png) **Codex** — Creatures / Equipment / World, pinned Data, visual creature grid and side drawer | ![Codex Data trust dashboard](docs/screenshots/codex-data.png) **Data** — dynamic trust dashboard (Overview) and Data explorer |
| ![Upgrade diff and apply bar](docs/screenshots/upgrade.png) **Upgrade** — Saved / Shared / Paste target, By slot/kind/cost diff, non-destructive default, single Apply | ![Submit three-step backend-native flow](docs/screenshots/submit.png) **Submit** — 3-step Describe / Preview / Submit with Simulated evidence, checks and Turnstile |
| ![Tutorial page with walkthrough video and visual tutorials](docs/screenshots/tutorial.png) **Tutorial** — one walkthrough video, visual step-by-step tutorials and Quick Start routes | ![Mobile Home at 390px](docs/screenshots/mobile-home.png) **Mobile** — 390px Home rows, 3-tab bottom nav and responsive sheets |

The documentation gallery (**34 PNGs** refreshed for v4.0.0) lives in [docs/screenshots/](docs/screenshots/) — see [docs/screenshots/README.md](docs/screenshots/README.md) for captions. Highlights beyond the core set above: [command-palette.png](docs/screenshots/command-palette.png), [setup-perks.png](docs/screenshots/setup-perks.png), [inline-gear.png](docs/screenshots/inline-gear.png), [docked-picker.png](docs/screenshots/docked-picker.png), [numbers-ladder.png](docs/screenshots/numbers-ladder.png), [replay.png](docs/screenshots/replay.png), [compare-drawer.png](docs/screenshots/compare-drawer.png), [optimize-live.png](docs/screenshots/optimize-live.png), [playbook-export.png](docs/screenshots/playbook-export.png), [settings-hub.png](docs/screenshots/settings-hub.png), [shared.png](docs/screenshots/shared.png), [submit-preview.png](docs/screenshots/submit-preview.png) and [tutorial-steps.png](docs/screenshots/tutorial-steps.png).

## Quick start

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

```bash
npm install
npm run dev          # Vite dev server
npm run build        # tsc --noEmit + production build into dist/
npm run preview -- --host 127.0.0.1 --port 4173
npm test             # Vitest: 1,576 tests across 122 files
python -m unittest discover -s pipeline -p "test_*.py"   # 123 Python tests
python pipeline/validate_data.py                          # 6,609 records + 0 shared builds + 1,003 scenarios
python pipeline/extract_icons.py --check                  # 209 icons
python pipeline/extract_sprites.py --check                # 1,358 battle sprites (1,362/1,362 creatures)
python pipeline/extract_animations.py --check             # 23 lossless WebP atlases / 1,080 sprites / 11,327 frames
npm run data         # wiki_refresh -> build_scenarios -> build_shared_library -> validate_data
npm run smoke        # 23-check Playwright suite (scripts/smoke.mjs) against a preview build
npm run deploy       # build and publish dist/ to the gh-pages branch (no CI)
```

- For smoke checks against an existing preview set `BASE_URL` (PowerShell: `$env:BASE_URL='http://127.0.0.1:4173/'`), optionally `SMOKE_ONLY='data,codex'`.
- Optional data capture scripts: `npm run snapshot` (installed game strings), `npm run wiki` (wiki cache), `python pipeline/extract_icons.py`, `python pipeline/extract_sprites.py`, `python pipeline/extract_animations.py`.
- Tutorial assets live in `public/media/tutorial/` and are produced/verified by `scripts/tutorial/`; none of the tutorial media, sprites, icons or animation atlases are in the PWA install-time precache (sprites/animations cache on demand).
- Documentation screenshots are captured locally from a dev/preview server with `node scripts/tutorial/capture-docs-screenshots.mjs` (`--base=`, `--only=`, `--out=`).
- There is no GitHub Actions or CI pipeline. Deployment is a local branch push to `gh-pages`; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

| Guide | What is inside |
| --- | --- |
| [docs/USAGE.md](docs/USAGE.md) | Every page and flow: shell, command center, Settings hub, Home/Saved/Shared/Shared page, Workbench Sheet/Team/Setup, docked picker, Numbers/Replay, Optimize, Compare, Upgrade, Playbook, Codex/Data, Submit, Tutorial, PWA/offline/local data |
| [docs/SIMULATOR.md](docs/SIMULATOR.md) | Formula model, Effect IR/parser, 38 statuses, triggers, minions/resurrection, Gate/Master/proxy rules, shared metrics, Difficulty/Instability/Objectives, dual benchmarks, optimizer algorithms/quality/runtime, trace + Replay deep links, known limits |
| [docs/DATA.md](docs/DATA.md) | Source provenance, exact counts and coverage, 10 tracked gaps, snapshot layout, icons/sprites/animation extraction pipelines, data.win decoding, pipeline commands and validation |
| [docs/BACKEND.md](docs/BACKEND.md) | iru-api v4 architecture: D1 schema, KV read cache, public/admin endpoints, Turnstile, anonymous ballot tokens, content filter, rate limits, legacy endpoints, configuration/deployment/security |
| [docs/TUTORIAL.md](docs/TUTORIAL.md) | Single walkthrough video + visual step-by-step tutorials page, Quick Start routes, media location, production/verification scripts and deep links |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Manual `gh-pages` deployment, backend D1/KV/secrets deploy steps, PWA precache/runtime caching, release checklist, screenshot capture |
| [SUBMISSIONS.md](SUBMISSIONS.md) | Backend-native Submit flow, receipts/revisions, format-v2 schema and limits, moderation/content filter, voting, admin API and `submission_queue.py` / `publish_submission.py` CLI flags, legacy GitHub fallback |
| [docs/INSTABILITY_RESEARCH.md](docs/INSTABILITY_RESEARCH.md) | What the installed 2.0 game documents about Realm Instability 0–5, what is missing, and why the simulator does not model it |
| [NOTICE.md](NOTICE.md) | Fan disclaimer, source attribution, in-game asset ownership, backend/voting attribution |
| [CHANGELOG.md](CHANGELOG.md) | Release history (current: v4.0.0 "Siralim Industrial") |
| [data/snapshots/2026-12-19/](data/snapshots/2026-12-19/) | Captured game strings, cached wiki pages, curated research inputs and extraction artifacts |

## Snapshot at a glance

| Measure | Value |
| --- | --- |
| Creatures | **1,362** — all with wiki base stats and sprites; 1,351 with documented Realm Depth (11 without); 40 with no trait material (31 Avatars + 9 special entries); 160 new in 2.0; **1,197 existing sprites + 161 extracted** from installed `data.win` build `20548371` = 1,358 battle sprites (1,362/1,362 creatures mapped) |
| Traits / trait materials | **1,780** (1,763 sourced, 17 Unknown) / **1,738** (1,721 sourced, 17 Unknown); 4,055/4,055 planner text records match installed 2.0 strings |
| Spells & other catalogs | 747 spells (all sourced), 43 specializations, 661 perks, 31 relics (310 ranks), 155 card sets (465 effects), 64 Artifact entries (62 materials + 2 slot descriptors), 28 Spell Gem properties, 324 Codex reference rows (+30 realm rows = 354 in Data explorer) |
| Indexed records | **7,612** = **6,609** catalog records across 10 gameplay shards + **1,003** scenarios; **99.6% sourced** (7,578 sourced, 34 explicit Unknown) |
| Scenario library | **1,003**: realm **296** (5 family six-stacks + 111 data-backed packs + 180 labeled Proxy depth packs RD 100–239), story **21** profile-only, nether **210** (105 profile-only + 105 Proxy Boss templates), gate **300** (30 gods × D1–D10, Avatar-backed Proxy templates), master **156** (wiki templates), falsegod **20** (10 profile-only + 10 Proxy templates). Readiness: **272 data-backed**, **595 Proxy**, **136 profile-only** → **867 simulatable** |
| In-game icons | **209 PNGs** under `public/sprites/icons/` (38 statuses, 5 classes, 6 stats, 5 resources, 43 specs, 31 relics, 17 minions, 30 emblems, 34 materials) + manifest; assets, not gameplay data |
| Animation atlases | **23 lossless WebP** sheets under `public/anim/` (1,080 sprites / 11,327 frames; 2,898,094 atlas bytes, ~3.1 MB with manifest); on-demand, never precached; 2.0 creature `anim_*` sheets are summon-effect silhouettes, not idles |
| Shared builds | **0 approved at launch** (`public/data/sharedBuilds.json`); live submissions moderated through the iru-api admin API and published by the owner pipeline |
| Known gaps | **10 tracked gaps**, listed in [docs/DATA.md](docs/DATA.md) and on the Codex Data tab |

## Honesty, provenance and credits

- **Source labels:** every catalog record/claim is labeled **Game** (installed 2.0 game strings), **Wiki** (Siralim Ultimate Wiki, wiki.gg), **Game + Wiki** or explicit **Unknown**. Unknown is never counted as sourced and no unmodeled value is invented. Gameplay text and fixed data come from the installed 2.0 files (Steam build `20548371`), the Siralim Wiki and curated rules with per-fact evidence; story/Nether research also uses the Siralim Ultimate JP Wiki walkthrough. Installed `data.win` is YYC-compiled (no readable GML); undocumented magnitudes are named simulator assumptions.
- **Scenario labels:** data-backed entries use real creatures and documented stats; **Proxy** entries are explicitly labeled synthetic templates (Gate Avatar-backed god templates, RD 100–239 proxy depth packs, Nether Boss and False God proxy templates) that use real creatures/benchmark boss multipliers and are never shown as data-backed; **profile-only** entries (136) have no waves, are browse-only, and simulate on the Training Dummy with a warning. Realm Depth is metadata only and never scales enemy level. Realm Instability 0–5 is accepted as a setting but **not modeled** (no numeric modifiers are documented; Nemesis modifiers and realm-property labels are never substituted).
- **Simulator labels:** results are deterministic expected-value model output labeled **Simulated** / **Modeled** / **Proxy** as appropriate, with Exact / Approx / Unmodeled clause coverage and named assumptions; they are model estimates, not in-game measurements or frame-perfect emulation. `Simulated` evidence on submissions is computed by the same engine and labeled as such.
- **Assets:** in-game icons, battle sprites and animation atlases are extracted from the installed 2.0 game (assets only, not gameplay data) or mirrored from existing game sprite files; all Siralim Ultimate content belongs to Thylacine Studios. Where no art exists the UI uses typographic plates, never fake art.
- **Attribution and credits:** see [NOTICE.md](NOTICE.md) for full source attribution, fan disclaimer and third-party notices. Sources include the installed Siralim Ultimate 2.0 game strings, the Siralim Ultimate Wiki (wiki.gg), the Siralim Ultimate JP Wiki walkthrough, Aster's Steam guide (credited by the wiki for the legacy Rodian Master teams), and the **LDNOOBW** disallowed-term lexicon (CC BY 4.0) used by the backend content filter in the separate `iru-api` repository. All Siralim Ultimate content belongs to Thylacine Studios.
- **License:** this repository does not ship a separate LICENSE file; the code and documentation are provided as a fan project without an added license grant, Siralim Ultimate game content remains the property of Thylacine Studios, and third-party source material remains subject to its original owners' and maintainers' terms (see [NOTICE.md](NOTICE.md)).

## Local checks

- `npm test` — **1,576 Vitest tests across 122 files** (build rules, codec/import/export, backup, data integrity, submissions, simulator/Effect IR/engine/trace/replay, optimizer quality/stage caps/variants, background jobs, Compare, Upgrade diff, Playbook, Advisor, Settings/Data tools, Codex/Data, command palette, InfoTip, visual foundation, backend client, icons and animations).
- Python pipeline tests — **123 tests**: `test_approve_submission.py` (40), `test_build_shared_library.py` (13), `test_extract_animations.py` (11), `test_extract_icons.py` (15), `test_extract_sprites.py` (13), `test_iru_api.py` (8), `test_publish_submission.py` (11), `test_sim_evidence.py` (2), `test_submission_queue.py` (10).
- `python pipeline/validate_data.py` — passes: `Validated 6609 records across 10 shards + 0 shared builds + 1003 scenarios`, `OK - no hard errors.`
- `python pipeline/extract_icons.py --check`, `extract_sprites.py --check`, `extract_animations.py --check` — pass for 209 icons, 1,358 battle sprites (1,362/1,362 mapped), and 23 atlases / 1,080 sprites / 11,327 frames.
- `npm run smoke` — 23-check Playwright browser suite in `scripts/smoke.mjs`; tutorial verify — 197/197 checks; optional backend `iru-api` — 140 tests across 4 files in its repository (see [docs/BACKEND.md](docs/BACKEND.md)).
- There is no GitHub Actions or CI; run these locally before releasing.
