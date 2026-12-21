# Siralim Atlas — Siralim Ultimate 2.0 Build Planner, Playbook & Simulator

A standalone, offline-first build planner, sourcebook and deterministic simulator for **Siralim Ultimate 2.0** (fan-made, unaffiliated with Thylacine Studios). Build or load a six-creature party, socket Artifacts and Spell Gems, choose specializations, perks, Anointments, Relics and card targets — then read printable A4 pages, inspect modeled numbers, optimize fusion/order/gear, and compare builds.

**Live:** https://irulansb.github.io/siralim-atlas/ — installable PWA, works on phone and desktop.

The UI is a flat, dense planner in the spirit of Path of Building: a compact build list, a workbench, a printable Playbook, a Numbers simulator, an Optimizer, a Compare view and a single-bar Codex browser. No hero pages or decorative cards.

**What it is:** a legality-checked loadout sheet, a per-item “where to get it” guide with evidence and confidence on every claim, a **library of 334 real community builds** decoded from public Siralim Planner links, and a **modeled deterministic combat simulator** with an optimizer that searches legal fusions, party order, trait placement, Spell Gems, Artifacts, Relics, perks, Anointments and card/Guild targets. Gameplay data comes only from the **installed 2.0 game files and the Siralim Wiki** — no generated presets and no community spreadsheets or data APIs.

**What it is not:** a frame-perfect clone of the game's combat engine. Every modeled mechanic cites a Siralim Wiki formula or game text; values that are not documented are explicit assumptions listed in the app, every build shows modeled-effect coverage, and unmodeled effects are listed, never guessed. It is not a save editor, owned-collection tracker or sync service.

## Quick start

```bash
npm install
npm run dev        # local dev server (Vite)
npm run build      # type-check + production build into dist/
npm run preview -- --host 127.0.0.1 --port 4173
npm test           # Vitest core, simulator, optimizer, data integrity tests
npm run data       # rebuild public/data/*.json from snapshots + community links, then validate
npm run smoke      # 30 Playwright checks against the preview build
```

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

## Using it

- **Builds** (`#/`): **Build library** (334 community builds; filter by specialization or era/stage, search by name, author, creature or Anointment, open details, one-click **Use build** / **Add to my builds** / **Playbook**) and **My builds** (local list with party, legality and actions; saved in this browser's `localStorage`; create, duplicate, delete, export `.atlas.json`, or import a file / share code / share link).
- **Build workspace tabs** on every build: **Edit · Numbers · Optimize · Playbook · Compare**.
- **Edit** (`#/build/:id`): the workbench. Party rail, per-slot editor (creature, fusion, traits, Artifact, Nether, Spell Gems, notes), Team & rules, source cards and Checks. Irrelevant panels disappear: with Team & rules selected, or an empty slot, the Sources tab is hidden and only Checks shows — no empty placeholder panels.
- **Numbers** (`#/build/:id/numbers`): the simulator. Scenario (training dummy / 6-enemy realm pack / benchmark boss), level, turns (default 5), gear assumed (benchmark vs max), dummy HP/Defense and baseline toggles (Guild bonuses, maxed Mastery, Knowledge rank C, optimal Personality). Shows expected damage with worst/best bounds, time-to-kill, team HP left and damage taken, consistency (floor vs expected), modeled coverage, speed/action order, per-turn table and chart, damage by source, party stats, coverage & unmodeled-effect lists, formula assumptions and the simulated turn log.
- **Optimize** (`#/build/:id/optimize`): goal presets (Balanced, Max damage, Safe, Budget) plus per-objective sliders (damage, TTK, survivability, consistency, speed, acquisition cost), acquisition modes (hard “available by RD X” filter and/or soft cost score), eight per-run move toggles (fusion mapping, party order, trait placement, Spell Gems, Artifacts, Relics, perks & Anointments, cards & Guilds), creature pool (all 1,362 / Efreet+Burning golden pool / current build creatures), specialization lock or optimizer choice, required/banned creatures and traits, and a time budget. Runs locally in a **Web Worker** with progress and Cancel. Returns the best build, ranked alternatives and Pareto-marked trade-offs, why-it-wins changes, per-effect contribution, resulting party and turn log. Suggestions never edit the current build: **Save as new build** creates a copy; **Export JSON** downloads it.
- **Playbook** (`#/build/:id/playbook`, replaces Plan sheet + Acquisition guide; old `/plan` and `/guide` URLs redirect): a configurable printable A4 document. A sticky side panel lists 9 section checkboxes with live page counts:
  1. Summary & legality
  2. Party & team at a glance
  3. Full slot pages (one page per filled slot)
  4. Team rules (perks/Anointments; Relics/cards/Guilds)
  5. Acquisition route — compact phased checklist rows (step, where, cost), paginated
  6. Shopping list — aggregated quantities, costs and sources, paginated
  7. Sources & evidence — one canonical compact source list per item
  8. Build notes & author setup (off by default)
  9. Simulator summary (off by default; full-horizon Numbers page)

  Defaults are 1–7. Selections save globally and optionally per build (local override, **Use global default** clears it). Route steps and shopping items have persistent check-offs stored in this browser; printed checkboxes stay blank for paper tracking. **Reset check-offs** clears them. The document prints as numbered A4 portrait pages (`Page n / N`), one sheet per page, with blank printed checkboxes and a running footer. Also offers Markdown copy, JSON export and Share (link/code).
- **Compare** (`#/compare`, or `#/build/:id/compare` for a build): pick up to 3 builds from My builds or the 334-build community library. When started from a build, relevant community builds are auto-suggested and scored by same specialization, shared creatures/traits and similar author-stated stage/Realm Depth (with reasons). Side-by-side tables cover every metric with winner highlights, damage by source, party/fusion slots, specialization and coverage gaps, all under the same simulator settings.
- **Codex** (`#/codex`): search bar + tab strip over creatures, traits, spells, artifact materials, gem properties, relics, specializations, perks, card sets, and a reference tab (gods, realms, avatars, guilds, False Gods, statuses, minions, realm properties, nemesis modifiers, favor ranks).
- **Data & sources** (`#/data`): game-file verification table, snapshot ledger, coverage table, rules footnotes, open gaps, the source registry (game files, official 2.0 patch notes, wiki) and a community-library ledger.

### Simulator model

Formulas come from the Siralim Wiki's Combat, Spell Gems, Debuffs and Class pages plus the installed game's effect text (the installed `data.win` is YYC-compiled and contains no readable GML code; mechanics are implemented from the wiki + text and tested with golden scenarios such as the Efreet/Burning package).

**Modeled:**
- Stats: `Level × Base Stat × Personality% / 100` (30% neutral; 40% class primary / 20% lowest other when optimal Personality is toggled); Artifact type stat, Stat Slot materials, Relic stat bonus (+0.1%/rank), trait/perk stat modifiers.
- Attack damage: `(MAX(Attack − Defense, 0) + 1% Attack) × modifiers` (class strength ×2 / ×0.5, Weak/Berserk, Vulnerable, damage-taken reductions, defending +50% Defense and −35% damage taken).
- Spell damage: potency tiers small/moderate/large/massive/devastating (90/110/120/130/150% of Intelligence + the wiki's +10% base note) with tier-based Defense ignored (0/10/20/30/40%); class uses the spell gem's class; all-enemy spells use the 25% post-defense modifier; deterministic spell selection among equipped damaging gems.
- Indirect damage: `potency × modifiers − 20% Defense`; Burning (30% of afflicter Intelligence, 3 turns), Poisoned (30% of Attack), Bleeding (30% current Health), Weak/Vulnerable, indirect-damage reductions.
- Named/triggered mechanics: the Efreet/Burning package (Ashes to Ashes, Smolder, Living Flame, Infinite Inferno, Stoke, In Flames, Snuff, Master of Efreets, Pyre, Book of the Arsonist, Ceaseless Flame, Inoculant, Intensify, Firedevil's Will, Triple Suns), Pyromancer perks (Firestarter, Living Flame, Hot Streak, Burn Out, Immolation, Kindle the Flame, Conflagration) and many general trait/perk/card/gem/Artifact effects through a conservative parser: unconditional damage/stat/taken-less passives, triggered attack statuses, start-of-battle barriers/statuses, extra attacks, class-strength ->2×, Intelligence-scaling attack conversion, per-gem Intelligence scaling, Divine Form, Cana auto-casts, Elbow Grease, Unity/Hybridization approximations, charge/summon/race/status utility as explicit no-numeric-change rules.
- Artifacts: type proc (Attack/Cast/Defend/Provoke/Start of turn) casting the Artifact Spell Slot spell, stat/trick slots, Artifact Trait Slot, Artifact Spell Slot; Spell Gems with class legality, tiers and modeled properties (Increased Damage, Defense Penetration, Casts on Extra Target, Class Swap); Relics stat bonus; Anointments; one Artifact per slot; Nether Stone trait targets treated optimistically as rolled.

**Assumptions (shown in-app):** undocumented magnitudes are named constants — artifact type stat +15% at tier 50, stat slot +10% per matching stat, trick modifiers (+20% attack/spell damage, −15% damage taken, class strength ±25), Guild bonuses ≈0.1% per rank cycling across three lines (rank 50 assumed when toggled), Knowledge rank C +15% / −15% when toggled, maxed Mastery 50 when toggled, benchmark gear tier 25 / gem 10 / relic 25, max gear tier 50+ / gem 15 / relic 100. Critical chance/damage from Speed has no published formula and is not simulated. Turn policy: each creature automatically picks the highest estimated immediate-value action (attack, best modeled damaging gem, or Defend/Provoke when a modeled trigger such as Stoke/Shield/Helmet pays off). Training dummy absorbs the full horizon after defeat so damage totals compare cleanly while time-to-kill is still recorded separately. Enemy presets use the average wiki stat line at the chosen level and a simple attack policy.

**Coverage & bounds:** every active effect is listed as modeled or unmodeled. Coverage % = modeled / (modeled + unmodeled). Expected mode uses probability-weighted procs; best/worst bounds rerun with every random proc forced on or off using the same action policy. Unmodeled effects are never silently added.

### Community build library (334 builds)

Every row is a real build shared by a player that carries a Siralim Planner link, decoded by our URL decoder and validated with the planner's own validator:

- **Sources:** 16 tested builds from [Gamer of Passion's Siralim Ultimate Community Build Directory](https://gamerofpassion.com/siralim-ultimate-build-directory) plus 318 builds from public Reddit (r/Siralim), Steam Community, Something Awful, YouTube and wiki posts. Every card credits its author and links the original post and planner share link.
- **What the planner link encodes:** specialization (or none), six creature slots with fusion partners, the 18 traits (innate + fused + Artifact trait per slot), Nether Stone trait targets, Anointments and Relics. Missing Artifact types, Spell Gems, cards, scrolls, personalities and perk ranks stay empty and are flagged (308 builds have only the `slot-artifact-no-type` warning, 26 are clean, 0 errors). The simulator lists those gaps and scores only encoded pieces.
- **Flags kept from the source post:** era confidence (`2.0` ×66, `2.0-era` ×22, `pre-2.0` ×246), stage (Story ×25, Post-story ×3, Gate of the Gods ×3, Guilds ×30, unstated ×273), author-stated tested Realm Depth (41 builds) and experimental flag (2 builds).

### Moving builds between computer and phone

There is **no account, server, or automatic sync**. Saves stay in the browser where they were made. To move a build, use **Playbook → Share** (link or `SA1…` code) or **Export JSON**, then paste/import it on the other device. The app is an installable PWA and works offline after the first load.

## Data snapshot

- Snapshot: `2026-12-19` · ruleset: **2.0 only** · Steam build `20548371`.
- **Installed game files:** English gameplay strings captured by `pipeline/capture_snapshot.py` into `data/snapshots/2026-12-19/game/*.json`. All 4,055 planner texts (traits, spells, perks, card effects, relic ranks, artifact materials, gem properties) match the local 2.0 strings.
- **Siralim Wiki (wiki.gg):** cached by `pipeline/fetch_wiki.py` into `data/snapshots/2026-12-19/wiki/` — creature infoboxes (class, base stats, Realm Depth, Source, trait/material), spell infoboxes (class, charges, Source), the Spell Gems table and the 2.0 Cards table.
- **Curated rules** in `data/curated/*.json` with evidence noted per fact.
- **Evidence registry:** only `game-files`, `patch-2.0` and `wiki` (plus `none` for explicit unknown gaps).
- **Community builds:** metadata and decoded planner links in `data/community/`, built into `public/data/communityBuilds.json` by `pipeline/build_community_library.py`.
- **Sprites:** mirrored copies of the game's battle sprites in `public/sprites/` (1,198 files; game art belongs to Thylacine Studios).

### Snapshot at a glance

| Measure | Value |
| --- | --- |
| Creatures | 1,362 playable entries (1,329 with wiki base stats; 33 without an infobox; 37 non-playable rows dropped) |
| Traits / trait materials | 1,780 / 1,738 (1,321 sourced, 417 Unknown) |
| Spells | 747 (742 sourced; 5 Colorwave variants Unknown) |
| Other catalogs | 43 specializations, 661 perks, 31 relics (310 ranks), 155 card sets (465 effects), 64 artifact materials, 28 Spell Gem properties, 31 Avatars |
| Indexed records (10 shards) | 6,609 · sourced 6,187 (93.6%) · Unknown-only 422 |
| Planner texts verified against local 2.0 strings | 4,055 / 4,055 |
| Community builds | 334 (0 validation errors; 308 warn-only, 26 clean) |

### Known gaps (shown in-app)

- The 2.0 in-game Codex says max-tier Artifacts can have a fourth Stat Slot; the documented tier table yields three, so the fourth slot is unresolved.
- 33 creatures (Avatars whose wiki page is a god page, Nightmare, Phenominal Possum) have no wiki infobox; stats/sources stay unknown.
- 417 trait materials (Rodian Mastery, Backer and special boss traits) have no documented standard source; flagged Unknown.
- Spell Gem property Favor tiers are not listed on the wiki Spell Gems table; only the jewel, God Shop and 2.0 1-Emblem price change are recorded.
- Colorwave (Chaos/Death/Life/Nature/Sorcery) has no wiki page yet and carries an explicit Unknown card.
- Siralim Planner links do not encode Artifacts, Spell Gems, cards, scrolls, personalities or perk ranks; community builds leave those empty unless authored elsewhere.
- The simulator does not model every one of the 1,780 traits or 747 spells; each build shows exact modeled coverage and lists unmodeled effects. Seed probabilities, crit-from-Speed and undocumented magnitudes are explicit assumptions above.

## Project layout

```
data/
  snapshots/2026-12-19/        installed-game strings + cached wiki pages
  curated/                     rules + reference summaries with evidence notes
  community/                   community build metadata + decoded planner links
pipeline/
  capture_snapshot.py          extracts English game strings from the local install
  fetch_wiki.py                caches wiki.gg pages for creatures, spells, Spell Gems
  wiki_refresh.py              rebuilds the data shards from game files + wiki snapshot
  build_community_library.py   converts data/community/*.json -> public/data/communityBuilds.json
  validate_data.py             validates the shards + community library
public/
  data/                        generated JSON shards (committed)
  sprites/                     battle sprites (game art)
src/
  lib/
    sim/                       engine (formulas/effects/derive/assumptions), optimizer + Web Worker, settings
    playbookStore.ts           Playbook section defaults/overrides + check-off progress
    compare.ts                 relevant community library suggestions
    guide.ts, community.ts, codec.ts, build.ts, dataLoader, store
  features/
    build/BuildWorkspaceNav   Edit · Numbers · Optimize · Playbook · Compare tab bar
    sim/                      NumbersPage, OptimizePage, ComparePage, SimSettingsPanel
    playbook/                 PlaybookPage, PlaybookSheets (slot & team sheet components)
    workbench, team, codex, data, home, plan/export.ts
```

### Pipeline

```bash
python pipeline/capture_snapshot.py        # optional: re-extract local 2.0 strings
python pipeline/fetch_wiki.py              # optional: refresh cached wiki pages (network)
python pipeline/wiki_refresh.py            # rebuild public/data/*.json from game + wiki + curated
python pipeline/build_community_library.py # rebuild public/data/communityBuilds.json
python pipeline/validate_data.py           # validate shards + community builds
```

`npm run data` runs the last three steps.

## Verification

- `npm test` — **216 Vitest tests**:
  - `build.test.ts`: legality/cost/perk/gem/artifact/relic rules, fusion class inheritance, community-library audit.
  - `codec.test.ts`: share codes, import/export round-trips of all 334 community builds, legacy flag cleanup.
  - `data.test.ts`: shard counts, game-file text verification, wiki gaps, evidence registry (only game-files/patch-2.0/wiki/none), referential integrity, hygiene.
  - `guide.test.ts`: acquisition-guide invariants for all 334 community builds.
  - `sim/sim.test.ts`: Efreet/Burning golden rules, conservative text parser regressions (conditional text is not misread), stat scaling, attack formula, bounds ordering, empty/realm scenarios, gear stats.
  - `sim/optimizer.test.ts`: Efreet/Burning golden optimization (legal, improved, coverage ≥75%, fusions/gear/traits selected), all-creatures mode scoring all 1,329 statted creatures within the time budget, banned/required constraints.
  - `playbookStore.test.ts`, `sim/settings.test.ts`, `compare.test.ts`: section overrides/defaults/check-offs, simulator option persistence, relevant-library suggestions.
- `python pipeline/validate_data.py` — 6,609 records across 10 shards + 334 community builds, 0 errors.
- `npm run smoke` — **30 Playwright checks** against the production preview: community library filters + modal, workspace tabs, empty Sources panel hidden on Team & rules, Numbers metrics + realm scenario damage taken + coverage/assumption lists, Playbook section toggles + live page count + Simulator summary page + global-default restore, persistent check-offs across reload, print fit on A4 (20 pages, no clipping, blank printed checkboxes), Markdown/Share modals, legacy `/plan`/`/guide` redirects, real Web Worker Optimize run (Efreet golden pool, spec choice, Save as new build, Pareto alternatives, explanation), Compare suggestions + winners + source/party tables + library picker + global `/compare`, new build validation warning + reload persistence, share-code import, Data/Codex checks, mobile (home, codex deep link, workbench, Numbers, Playbook, Compare, Optimize) with no body overflow, tablet nav/quick bar, and offline PWA home + Codex. Screenshots land in `test-results/` (git-ignored).

Threading/encoding note: build modes are deterministic expected-value simulations seeded by the build ID; Web Worker optimizer runs in the browser only (no backend).

## Attribution & licenses

- Fan project; not affiliated with or endorsed by Thylacine Studios. Siralim Ultimate, its names, effect text, creature sprites and other game content belong to Thylacine Studios.
- Gameplay data: the installed 2.0 game files, the **Siralim Ultimate Wiki** (wiki.gg), and the official 2.0 patch notes.
- Simulator formulas: the Siralim Wiki **Combat**, **Spell Gems**, **Debuffs** and **Class** pages plus the installed game's effect text; undocumented magnitudes are explicit assumptions displayed in-app.
- Community builds: **Gamer of Passion — Siralim Ultimate Community Build Directory** plus public player posts on Reddit (r/Siralim), Steam Community, Something Awful, YouTube and the Siralim Wiki. Each build credits its author and links the original post and planner share link. **Berated Bert's Siralim Planner** is the external planner whose link format is decoded.
- Sprites are mirrored copies of the game's battle sprites (mirrored via the Rover Microver Siralim Ultimate API repository's `battle_sprites` folder; no GPL code is used).
- This repository's own code is currently unlicensed/private pending the owner's decision. Third-party data/asset terms remain with their respective sources; see `NOTICE.md`.
