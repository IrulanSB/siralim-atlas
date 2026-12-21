# Siralim Atlas — Siralim Ultimate 2.0 Build Planner, Playbook & Simulator

A standalone, offline-first build planner, sourcebook and deterministic simulator for **Siralim Ultimate 2.0** (fan-made, unaffiliated with Thylacine Studios). Build or load a six-creature party, socket Artifacts and Spell Gems, choose specializations, perks, Anointments, Relics and card targets — then read printable A4 pages, inspect modeled numbers, optimize fusion/order/gear, and compare builds.

**Live:** https://irulansb.github.io/siralim-atlas/ — installable PWA, works on phone and desktop.

The UI is a flat, dense planner in the spirit of Path of Building: a compact build list, a workbench, a printable Playbook, a Numbers simulator, an Optimizer, a Compare view and a single-bar Codex browser. No hero pages or decorative cards.

**What it is:** a legality-checked loadout sheet, a per-item “where to get it” guide with evidence and confidence on every claim, a **library of 334 real community builds** decoded from public Siralim Planner links, a **708-entry scenario library** (real-creature realm packs, story/Nether/False God profiles, Gate of the Gods proxy encounters and legacy/community Rodian Master templates), and a **modeled deterministic combat simulator** with an optimizer that searches legal fusions, party order, trait placement, Spell Gems, Artifacts, Relics, perks, Anointments and card/Guild targets. Gameplay data comes from the **installed 2.0 game files, the Siralim Wiki (wiki.gg), the Siralim Ultimate JP Wiki story walkthrough and curated/derived scenario rules** — no generated presets, community spreadsheets or data APIs. Scenario entries carry confidence, stats policy, provenance and unmodeled notes; derived samples, legacy/community templates, proxy stats and profile-only entries are explicitly labelled.

**What it is not:** a frame-perfect clone of the game's combat engine or a full simulation of every boss encounter. Every modeled mechanic cites a Siralim Wiki formula or game text; values that are not documented are explicit assumptions listed in the app, every build shows modeled-effect coverage (with enemy coverage tracked separately), and unmodeled effects are listed, never guessed. Profile-only story/Nether/False God entries have no invented enemy waves and fall back to the training dummy with a warning; Gate god stats are a clearly labelled proxy and boss mechanics such as False God six-part fights are not simulated. It is not a save editor, owned-collection tracker or sync service.

## Quick start

```bash
npm install
npm run dev        # local dev server (Vite)
npm run build      # type-check + production build into dist/
npm run preview -- --host 127.0.0.1 --port 4173
npm test           # 304 Vitest core, simulator, optimizer, scenario and data integrity tests
npm run data       # rebuild public/data/*.json from snapshots, curated rules/scenarios and community links, then validate
npm run smoke      # 43 Playwright checks against the preview build
```

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

## Using it

- **Builds** (`#/`): **Build library** (334 community builds; filter by specialization or era/stage, search by name, author, creature or Anointment, open details, one-click **Use build** / **Add to my builds** / **Playbook**) and **My builds** (local list with party, legality and actions; saved in this browser's `localStorage`; create, duplicate, delete, export `.atlas.json`, or import a file / share code / share link).
- **Build workspace tabs** on every build: **Edit · Numbers · Optimize · Playbook · Compare**.
- **Edit** (`#/build/:id`): the workbench. Party rail, per-slot editor (creature, fusion, traits, Artifact, Nether, Spell Gems, notes), Team & rules, source cards and Checks. Irrelevant panels disappear: with Team & rules selected, or an empty slot, the Sources tab is hidden and only Checks shows — no empty placeholder panels.
- **Numbers** (`#/build/:id/numbers`): the simulator. Scenario picker with **Quick presets** (training dummy, legacy 6-enemy realm pack, legacy benchmark boss with benchmark boss multipliers: 25× HP, 1.25× Atk/Int, 1.15× Def, 0.9× Spd), the searchable/filterable **Scenario library** (708 entries by category, god/realm and difficulty; profile-only entries are readable but locked from simulation) and a **Custom encounter** builder (up to 10 waves × 6 enemies per wave, each with a real creature, optional fusion partner, level override, Boss flag applying the benchmark boss multipliers: 25× HP, 1.25× Atk/Int, 1.15× Def, 0.9× Spd, up to 6 extra traits and up to 6 Spell Gems with tier 1–15 and up to 3 properties). Also level, enemy-level override, Realm Depth (depth/availability metadata + an “Above your current RD” warning badge only — no scenario filtering and no enemy-level curve; entries listed above your RD remain selectable), turns (1–20), gear assumed (benchmark vs max), dummy HP/Defense and baseline toggles (Guild bonuses, maxed Mastery, Knowledge rank C, optimal Personality). Shows resolved scenario badges/warnings and unmodeled notes; for clear scenarios it shows **Damage to clear**, **Turns to clear** (or “not cleared in horizon”), waves cleared, enemy HP left and surviving team HP, plus a wave column in the per-turn table; for the dummy it shows expected damage and time-to-kill. Also best/worst bounds, consistency (floor vs expected), player modeled coverage with a **jump link to Enemy coverage & gaps** and separate enemy modeled coverage, speed/action order, damage by source, party stats, enemy table (class, level, traits, Spell Gems, HP left), formula assumptions and the simulated turn log. Settings persist in `localStorage` under v2 and migrate legacy v1 options.
- **Optimize** (`#/build/:id/optimize`): goal presets (Balanced, Max damage, Safe, Budget) plus per-objective sliders (damage, TTK/clear turns, survivability, consistency, speed, acquisition cost), acquisition modes (optional creature unlock hard max-RD filter and/or soft cost score; independent of scenario Realm Depth metadata, which never filters scenarios), nine per-run move toggles — **Replace creatures** and **Fusion partners** are separate — plus party order, trait placement, Spell Gems, Artifacts, Relics, perks & Anointments, and cards & Guilds. Creature pool picker with live eligible counts: general pools (all 1,329 statted creatures, current build, party families, party classes), 8 archetype themes (Burning includes all Efreets and Master of Efreets, Poison, Bleed, Frozen, Debuffs, Dodge, Barrier, Minions), 5 classes, 163 families, 4 origins (Godspawn, Exotic, Guild, Special) and a searchable **Custom pool** checklist (with “add current build” and clear actions). A second **Required & banned** tab manages required/banned creatures and traits (mutually exclusive; required creatures are force-included even outside the pool, banned creatures are excluded from the pool and fusion partners). Duplicate species are allowed across party and fusion slots (only self-fusion is blocked). Specialization lock or optimizer choice, and a time budget. Runs locally in a **Web Worker** with progress and Cancel; non-dummy scenarios use clear-focused scoring (damage credit capped at enemy HP, turns-to-clear, survivability), while enemy modeled coverage stays separate from the player coverage score. Returns the best build, ranked alternatives and Pareto-marked trade-offs, why-it-wins changes, per-effect contribution, resulting party and turn log. Suggestions never edit the current build: **Save as new build** creates a copy; **Export JSON** downloads it.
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
- **Compare** (`#/compare`, or `#/build/:id/compare` for a build): pick up to 3 builds from My builds or the 334-build community library; picks persist per scope in `sessionStorage` and in the URL (`?b=…`). Auto-fill starts from the build (or the latest My build / a deterministic community anchor on global Compare) and selects relevant community builds with guardrails preferring 2.0 / high-confidence and higher modeled coverage, downranking experimental entries and excluding the copied origin; suggestions cite shared specialization, creatures/traits and similar author-stated stage/Realm Depth. A caution line flags differing modeled coverage, pre-2.0 eras or experimental builds. Side-by-side tables cover every metric with winner highlights, damage by source, party/fusion slots, specialization and coverage gaps under the same simulator settings; clear scenarios compare Damage to clear / Turns to clear / Waves cleared, while dummy scenarios compare expected damage and time-to-kill.
- **Codex** (`#/codex`): search bar + tab strip over creatures, traits, spells, artifact materials, gem properties, relics, specializations, perks, card sets, and a reference tab (gods, realms, avatars, guilds, False Gods, statuses, minions, realm properties, nemesis modifiers, favor ranks).
- **Data & sources** (`#/data`): game-file verification table, snapshot ledger (including the scenario shard), coverage table, rules footnotes, open gaps, the source registry (game files, official 2.0 patch notes, wiki) and a community-library ledger.

### Simulator model

Formulas come from the Siralim Wiki's Combat, Spell Gems, Debuffs and Class pages plus the installed game's effect text (the installed `data.win` is YYC-compiled and contains no readable GML code; mechanics are implemented from the wiki + text and tested with golden scenarios such as the Efreet/Burning package).

**Modeled:**
- Stats: `Level × Base Stat × Personality% / 100` (30% neutral; 40% class primary / 20% lowest other when optimal Personality is toggled); Artifact type stat, Stat Slot materials, Relic stat bonus (+0.1%/rank), trait/perk stat modifiers.
- Attack damage: `(MAX(Attack − Defense, 0) + 1% Attack) × modifiers` (class strength ×2 / ×0.5, Weak/Berserk, Vulnerable, damage-taken reductions, defending +50% Defense and −35% damage taken).
- Spell damage: potency tiers small/moderate/large/massive/devastating (90/110/120/130/150% of Intelligence + the wiki's +10% base note) with tier-based Defense ignored (0/10/20/30/40%); class uses the spell gem's class; all-enemy spells use the 25% post-defense modifier; deterministic spell selection among equipped damaging gems.
- Indirect damage: `potency × modifiers − 20% Defense`; Burning (30% of afflicter Intelligence, 3 turns), Poisoned (30% of Attack), Bleeding (30% current Health), Weak/Vulnerable, indirect-damage reductions.
- Named/triggered mechanics: the Efreet/Burning package (Ashes to Ashes, Smolder, Living Flame, Infinite Inferno, Stoke, In Flames, Snuff, Master of Efreets, Pyre, Book of the Arsonist, Ceaseless Flame, Inoculant, Intensify, Firedevil's Will, Triple Suns), Pyromancer perks (Firestarter, Living Flame, Hot Streak, Burn Out, Immolation, Kindle the Flame, Conflagration) and many general trait/perk/card/gem/Artifact effects through a conservative parser: unconditional damage/stat/taken-less passives, triggered attack statuses, start-of-battle barriers/statuses, extra attacks, class-strength ->2×, Intelligence-scaling attack conversion, per-gem Intelligence scaling, Divine Form, Cana auto-casts, Elbow Grease, Unity/Hybridization approximations, charge/summon/race/status utility as explicit no-numeric-change rules.
- Artifacts: type proc (Attack/Cast/Defend/Provoke/Start of turn) casting the Artifact Spell Slot spell, stat/trick slots, Artifact Trait Slot, Artifact Spell Slot; Spell Gems with class legality, tiers and modeled properties (Increased Damage, Defense Penetration, Casts on Extra Target, Class Swap); Relics stat bonus; Anointments; one Artifact per slot; Nether Stone trait targets treated optimistically as rolled.
- Scenario enemies: library and custom encounters use real creature wiki base stats, class and neutral Personality scaled at the chosen enemy level; fusion partners average base stats and inherit the fusion class; explicit extra traits and Spell Gems run through the same rule engine (off-class enemy gems use the spell's class); per-enemy level and statScale apply, and `isBoss` enemies then get the benchmark boss multipliers (×25 HP, ×1.25 Attack/Intelligence, ×1.15 Defense, ×0.9 Speed). Legacy realm/boss presets keep averaged synthetic stat lines (the legacy benchmark boss uses the same boss multipliers); Gate god enemy 1 is a labelled proxy marked `isBoss`, so its averaged stats are also scaled at enemy level and then multiplied by benchmark boss multipliers. Unsupported enemy effects are listed in the separate enemy coverage summary.
- Clear-focused scoring: non-dummy scenarios (legacy presets, scenario library and custom encounters) clear waves in order; enemy damage credit is capped at remaining HP (no overkill), and results record clear turns, waves cleared, enemy HP left and surviving team HP. The training dummy keeps full-horizon damage with time-to-kill recorded separately.
- Status cap (documented assumption): Burning multiplicative potency boosts compound but are capped at 1000× the status's starting potency; Poisoned and Bleeding reuse the same 1000× starting-potency growth cap so repeated stacking stays finite.

**Assumptions (shown in-app):** undocumented magnitudes are named constants — artifact type stat +15% at tier 50, stat slot +10% per matching stat, trick modifiers (+20% attack/spell damage, −15% damage taken, class strength ±25), Guild bonuses ≈0.1% per rank cycling across three lines (rank 50 assumed when toggled), Knowledge rank C +15% / −15% when toggled, maxed Mastery 50 when toggled, benchmark gear tier 25 / gem 10 / relic 25, max gear tier 50+ / gem 15 / relic 100, and a 1000× starting-potency cap on Burning, Poisoned and Bleeding. Critical chance/damage from Speed has no published formula and is not simulated. Turn policy: each creature automatically picks the highest estimated immediate-value action (attack, best modeled damaging gem, or Defend/Provoke when a modeled trigger such as Stoke/Shield/Helmet pays off); enemies use the same simple policy. Training dummy has no enemy turns and absorbs the full horizon after defeat so damage totals compare cleanly while time-to-kill is still recorded separately. Non-dummy scenarios use real creature base stats at the chosen enemy level (or explicit per-enemy overrides), fix Gate of the Gods allies at level 100 and use the wiki Difficulty 1–10 enemy-level table (100, 150, 200, 250, 300, 400, 500, 700, 1,000, 1,500), and score clearing all waves. Boss enemies (`isBoss`) apply benchmark boss multipliers after level scaling (×25 HP, ×1.25 Atk/Int, ×1.15 Def, ×0.9 Spd); the Gate proxy god is marked `isBoss`, and the legacy benchmark boss preset uses the same multipliers on the averaged stat line. Realm Depth is depth/availability metadata plus an “Above your current RD” warning badge only: it has no level curve, never converts into or scales enemy level, and never filters or blocks library scenarios (entries listed above your RD remain selectable and show the warning). Gate god stats/classes are undocumented, so enemy 1 is a clearly labelled proxy using the average base stats of all 1,329 statted creatures with proxy class Chaos; its challenge trait is recorded but not simulated. Custom encounter limits are 10 waves, 6 enemies per wave, 6 traits and 6 gems per enemy, and 3 properties per gem (sanitized and clamped on load). Simulator options persist in `localStorage` under v2 (`atlas.sim.options.v2`); legacy v1 options are migrated and normalized.

**Coverage & bounds:** every active effect is listed as modeled or unmodeled. Player coverage % = modeled / (modeled + unmodeled); enemy effects have their own separate enemy coverage summary and are never mixed into player coverage or optimizer scoring. Expected mode uses probability-weighted procs; best/worst bounds rerun with every random proc forced on or off using the same action policy (player-centric: ally procs favor best, enemy procs favor worst). Unmodeled effects are never silently added.

### Scenario library (708 scenarios)

`data/curated/scenarios.json` is compiled offline by `pipeline/build_scenarios.py` into `public/data/scenarios.json` (and the `meta.json` scenario ledger). Every entry records confidence, stats policy, provenance claims and unmodeled notes:

| Category | Count | Source/modeling |
| --- | --- | --- |
| Realm | 116 | 5 real-creature family six-stacks (2 verified catalog groups + 3 derived roster groupings) and 111 deterministic representative realm packs across 30 realms (story-start and milestone depths 64 / 240 / 415). **Representative packs are roster-derived samples, not exact game encounters.** |
| Story | 21 | Profile-only boss entries (name from installed 2.0 game strings; realm/Realm Depth from the Siralim Ultimate JP Wiki story walkthrough). No waves, stats, levels or companions are invented. |
| Nether | 105 | 35 Nether Bosses × 3 tiers, profile-only (trait names/tier text and tier depths from the Siralim Wiki Nether Bosses page). No waves or invented stats. |
| Gate of the Gods | 300 | 30 gods × 10 difficulties. Allies fixed at level 100; enemy level follows the wiki Difficulty 1–10 table. Enemy 1 is a **clearly labelled proxy god** using average base stats of the 1,329 statted creatures and proxy class Chaos (stats assumed); it is marked `isBoss`, so after level scaling the benchmark boss multipliers apply (25× HP, 1.25× Atk/Int, 1.15× Def, 0.9× Spd). Enemies 2–6 are 5 deterministic real realm creatures (RD ≤ 240). The god's challenge trait is recorded but not simulated. |
| Master | 156 | Rodian Creature Masters six-creature teams from the Siralim Wiki's community-maintained table (legacy/community template, confidence `template`; wiki credits Aster's Steam guide; two spelling aliases normalized; 33 teams intentionally repeat creature IDs as listed in the wiki table and are preserved). All 156 teams resolve to real statted creature IDs; teams/fusions may differ in 2.0 or under Realm Instability. |
| False God | 10 | Profile-only entries (lore from installed 2.0 game strings; bounty costs/specializations/inscriptions from the Siralim Wiki Guilds table), including the documented six-part boss note. No waves or invented stats. |

**Scenario limitations:** Profile-only entries (story 21, Nether 105, False God 10) are readable in the library but blocked from simulation; a stale/saved selection falls back to the training dummy with a warning. Gate god stats are assumed proxy values, not documented data, and Gate challenge traits, Nether Boss special mechanics, story boss mechanics and False God six-part body-part fights are not simulated. Realm representative packs and derived family stacks are deterministic samples, not exact encounter tables; enemy levels, traits, Spell Gems, fusions, elite modifiers and Realm Instability are unspecified for them. Gate companions are deterministic realm-pool samples, not the game's random roll. Enemy AI is a simple deterministic policy, and unsupported enemy effects are listed in the separate enemy coverage/unmodeled summary. No community spreadsheets or data APIs are used.

### Community build library (334 builds)

Every row is a real build shared by a player that carries a Siralim Planner link, decoded by our URL decoder and validated with the planner's own validator:

- **Sources:** 16 tested builds from [Gamer of Passion's Siralim Ultimate Community Build Directory](https://gamerofpassion.com/siralim-ultimate-build-directory) plus 318 builds from public Reddit (r/Siralim), Steam Community, Something Awful, YouTube and wiki posts. Every card credits its author and links the original post and planner share link.
- **What the planner link encodes:** specialization (or none), six creature slots with fusion partners, the 18 traits (innate + fused + Artifact trait per slot), Nether Stone trait targets, Anointments and Relics. Missing Artifact types, Spell Gems, cards, scrolls, personalities and perk ranks stay empty and are flagged (308 builds have only the `slot-artifact-no-type` warning, 26 are clean, 0 errors). The simulator lists those gaps and scores only encoded pieces.
- **Flags kept from the source post:** era confidence (`2.0` ×66, `2.0-era` ×22, `pre-2.0` ×246), stage (Story ×25, Post-story ×3, Gate of the Gods ×3, Guilds ×30, unstated ×273), author-stated tested Realm Depth (41 builds) and experimental flag (2 builds).

### Moving builds between computer and phone

There is **no account, server, or automatic sync**. Saves stay in the browser where they were made. To move a build, use **Playbook → Share** (link or `SA1…` code) or **Export JSON**, then paste/import it on the other device. The app is an installable PWA and works offline after the first load.

## Data snapshot

- Snapshot: `2026-12-19` · ruleset: **2.0 only** · Steam build `20548371`.
- **Installed game files:** English gameplay strings captured by `pipeline/capture_snapshot.py` into `data/snapshots/2026-12-19/game/*.json`. All 4,055 planner texts (traits, spells, perks, card effects, relic ranks, artifact materials, gem properties) match the local 2.0 strings; scenario boss names, False God lore and fixed game data also come from these strings.
- **Siralim Wiki (wiki.gg):** cached by `pipeline/fetch_wiki.py` into `data/snapshots/2026-12-19/wiki/` — creature infoboxes (class, base stats, Realm Depth, Source, trait/material), spell infoboxes (class, charges, Source), the Spell Gems table and the 2.0 Cards table. Scenario reference pages (Rodian Creature Masters, Nether Bosses, Gate of the Gods, Guilds, fetched 2026-12-20) are transcribed into `data/curated/scenarios.json` with source URLs.
- **Siralim Ultimate JP Wiki:** story walkthrough pages (`Realm 1~30`, `Realm 31~63`, fetched 2026-12-20) for story boss realms/Realm Depths and the False God six-part boss note; the research is baked into `data/curated/scenarios.json` with source URLs.
- **Curated rules & scenarios** in `data/curated/*.json` with evidence noted per fact.
- **Evidence registry:** the 10 gameplay shards use only `game-files`, `patch-2.0` and `wiki` (plus `none` for explicit unknown gaps); scenario provenance uses `game-files`, `wiki` or explicit `derived` claims.
- **Scenarios:** `data/curated/scenarios.json` compiled offline by `pipeline/build_scenarios.py` into `public/data/scenarios.json` (708 scenarios; see the scenario section above and the snapshot table below).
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
| Scenario library | 708 (708/708 with provenance claims; profile-only entries document identity/context only): realm 116 · story 21 · nether 105 · gate 300 · master 156 · falsegod 10 |
| Community builds | 334 (0 validation errors; 308 warn-only, 26 clean) |

### Known gaps (shown in-app)

- The 2.0 in-game Codex says max-tier Artifacts can have a fourth Stat Slot; the documented tier table yields three, so the fourth slot is unresolved.
- 33 creatures (Avatars whose wiki page is a god page, Nightmare, Phenominal Possum) have no wiki infobox; stats/sources stay unknown.
- 417 trait materials (Rodian Mastery, Backer and special boss traits) have no documented standard source; flagged Unknown.
- Spell Gem property Favor tiers are not listed on the wiki Spell Gems table; only the jewel, God Shop and 2.0 1-Emblem price change are recorded.
- Colorwave (Chaos/Death/Life/Nature/Sorcery) has no wiki page yet and carries an explicit Unknown card.
- Siralim Planner links do not encode Artifacts, Spell Gems, cards, scrolls, personalities or perk ranks; community builds leave those empty unless authored elsewhere.
- Scenario profile-only entries (story 21, Nether 105, False God 10) have no documented base stats, levels, traits or fixed companions in structured data; they intentionally carry no waves, are blocked from simulation, and a stale selection falls back to the training dummy with a warning.
- Gate of the Gods god stats/classes are undocumented: enemy 1 is a clearly labelled proxy using average base stats of the 1,329 statted creatures (class Chaos), marked `isBoss` so benchmark boss multipliers apply after level scaling (25× HP, 1.25× Atk/Int, 1.15× Def, 0.9× Spd), plus five deterministic real realm creatures. The god's challenge trait is recorded but not simulated.
- Rodian Creature Master teams come from the Siralim Wiki's community/legacy table (wiki credits Aster's Steam guide); two spelling aliases were resolved, 33 teams repeat creature IDs as listed in the wiki table, and teams/fusions may differ in 2.0 or under Realm Instability. They are labelled confidence `template`.
- Realm representative packs and derived family stacks are deterministic roster-derived samples, not exact encounter tables (the two `verified` family groups are complete catalog groupings, still not fixed encounter tables); enemy levels, traits, gems, fusions, elite modifiers and Realm Instability are unspecified. Gate companions are deterministic realm-pool samples, not the game's random 5-creature roll. False God six-part, Nether Boss and story boss mechanics are not simulated.
- The simulator does not model every one of the 1,780 traits or 747 spells; each build shows exact player and enemy modeled coverage and lists unmodeled effects. Seed probabilities, crit-from-Speed and undocumented magnitudes are explicit assumptions above.

## Project layout

```
data/
  snapshots/2026-12-19/        installed-game strings + cached wiki pages
  curated/                     rules, reference summaries and scenario catalog with evidence notes
  community/                   community build metadata + decoded planner links
pipeline/
  capture_snapshot.py          extracts English game strings from the local install
  fetch_wiki.py                caches wiki.gg pages for creatures, spells, Spell Gems
  wiki_refresh.py              rebuilds gameplay data shards from game files + wiki snapshot + curated
  build_community_library.py   converts data/community/*.json -> public/data/communityBuilds.json
  build_scenarios.py           compiles data/curated/scenarios.json -> public/data/scenarios.json
  validate_data.py             validates the shards + community library + scenario library
public/
  data/                        generated JSON shards (committed)
  sprites/                     battle sprites (game art)
src/
  lib/
    sim/                       engine (formulas/effects/derive/assumptions), scenario resolution + enemy derivation,
                               candidate pools, optimizer + Web Worker, settings v2 migration
    playbookStore.ts           Playbook section defaults/overrides + check-off progress
    compare.ts                 relevant community library suggestions, guardrails, auto-fill + persistence
    guide.ts, community.ts, codec.ts, build.ts, dataLoader, store
  features/
    build/BuildWorkspaceNav   Edit · Numbers · Optimize · Playbook · Compare tab bar
    sim/                      NumbersPage, OptimizePage, ComparePage, ScenarioPicker, EncounterBuilder,
                               CandidatePoolModal, SimSettingsPanel
    playbook/                 PlaybookPage, PlaybookSheets (slot & team sheet components)
    workbench, team, codex, data, home, plan/export.ts
```

### Pipeline

```bash
python pipeline/capture_snapshot.py        # optional: re-extract local 2.0 strings
python pipeline/fetch_wiki.py              # optional: refresh cached wiki pages (network)
python pipeline/wiki_refresh.py            # rebuild gameplay shards from game + wiki + curated rules
python pipeline/build_community_library.py # rebuild public/data/communityBuilds.json
python pipeline/build_scenarios.py         # rebuild public/data/scenarios.json from curated scenarios
python pipeline/validate_data.py           # validate shards + community builds + scenarios
```

`npm run data` runs the last four steps.

## Verification

- `npm test` — **304 Vitest tests** across 15 files:
  - `build.test.ts` (123): legality/cost/perk/gem/artifact/relic rules, fusion class inheritance, community-library audit.
  - `codec.test.ts` (26): share codes, import/export round-trips of all 334 community builds, legacy flag cleanup.
  - `data.test.ts` (40): shard counts, game-file text verification, wiki gaps, evidence registry, referential integrity, hygiene, scenario meta/category counts, provenance, profile-only no-wave, proxy/roster and Gate boss-multiplier checks.
  - `guide.test.ts` (8): acquisition-guide invariants for all 334 community builds.
  - `sim/sim.test.ts` (11): Efreet/Burning golden rules, conservative text parser regressions (conditional text is not misread), stat scaling, attack formula, bounds ordering, empty/realm scenarios, gear stats.
  - `sim/burning.test.ts` (2), `sim/scenarios.test.ts` (14), `sim/enemies.test.ts` (20): Burning potency cap and long-stack finiteness, scenario resolution/fallbacks/summaries, real enemy creatures/fusions/traits/gems, benchmark boss multipliers, proxy labels, enemy waves/clear metrics, enemy coverage and enemy-side regressions (Chain Lightning bounds, Poisoned source attribution, Burning heal interactions, periodic status weighting, determinism).
  - `sim/optimizer.test.ts` (3), `sim/optimizerFusions.test.ts` (16), `sim/candidatePools.test.ts` (12): Efreet/Burning golden optimization, all-creatures search within the time budget, split roster/fusion moves, duplicate species, required/banned constraints, trait protection, Nether spell preservation, custom/theme pools and clear-focused scoring.
  - `playbookStore.test.ts` (5), `sim/settings.test.ts` (9), `compare.test.ts` (4), `compareAuto.test.ts` (11): section overrides/defaults/check-offs, v2 settings persistence + v1 migration, relevant-library suggestions, auto-fill/guardrails, experimental penalties, and session/URL persistence.
- `python pipeline/validate_data.py` — 6,609 records across 10 shards + 334 community builds + 708 scenarios, 0 errors.
- `npm run smoke` — **43 Playwright checks** against the production preview: community library filters + modal; workspace tabs; empty Sources panel hidden on Team & rules; Numbers default Training Dummy metrics/coverage/per-turn table/assumptions; scenario picker (Quick presets, 708 library categories/counts, profile-only cards blocked, Gate proxy labels); Numbers Gate D10 (clear labels, fixed ally Lv 100 vs enemy Lv 1500, proxy warning, six enemies, enemy coverage + jump link); Luckmantria family six-stack; custom encounter builder + settings persistence across reload; Playbook section toggles + live page count + Simulator summary + global-default restore; persistent check-offs; A4 print fit with no clipped content and blank printed checkboxes; Markdown/Share modals; legacy `/plan`/`/guide` redirects; Data/Codex source checks; per-build Compare auto-fill + winners + source/party tables; Compare persistence/reset/swap/add + picker search/spec filters; Compare clear-scenario labels + Waves cleared; global `/compare` fresh auto-fill; Optimize run bar + 9 move toggles incl. Replace creatures/Fusion partners; creature pool modal (rich groups, Burning/Efreet pool, required/banned toggles); Optimize scenario picker + family-stack apply; progress/Cancel; full Optimize result + Pareto alternatives + clean fusion line; stale-result banner; Save as new build; new-build validation warning + reload persistence; share-code import; mobile flows (home, Codex, deep link, workbench, Numbers dummy default, Playbook, Compare auto-fill, Optimize sticky Run); tablet nav/quick bar + Optimize sticky Run; offline PWA home + Codex. Screenshots land in `test-results/` (git-ignored).

Threading/encoding note: build modes are deterministic expected-value simulations seeded by the build ID; Web Worker optimizer runs in the browser only (no backend).

## Attribution & licenses

- Fan project; not affiliated with or endorsed by Thylacine Studios. Siralim Ultimate, its names, effect text, creature sprites and other game content belong to Thylacine Studios.
- Gameplay data: the installed 2.0 game files, the **Siralim Ultimate Wiki** (wiki.gg), and the official 2.0 patch notes.
- Scenario library: curated in `data/curated/scenarios.json` from the Siralim Wiki's **Creatures**, **Rodian Creature Masters** (a community-maintained legacy table; the wiki credits Aster's Steam guide; treated as `template`), **Nether Bosses**, **Gate of the Gods** and **Guilds** pages, the installed 2.0 game strings, and the **Siralim Ultimate JP Wiki** story walkthrough (`Realm 1~30`, `Realm 31~63`). Representative realm packs/family stacks are derived deterministically from the atlas creature catalog; Gate god stats are clearly labelled proxy assumptions (average statted-creature base stats, `isBoss` benchmark boss multipliers applied after level scaling); profile-only entries invent no stats or waves.
- Simulator formulas: the Siralim Wiki **Combat**, **Spell Gems**, **Debuffs** and **Class** pages plus the installed game's effect text; undocumented magnitudes are explicit assumptions displayed in-app.
- Community builds: **Gamer of Passion — Siralim Ultimate Community Build Directory** plus public player posts on Reddit (r/Siralim), Steam Community, Something Awful, YouTube and the Siralim Wiki. Each build credits its author and links the original post and planner share link. **Berated Bert's Siralim Planner** is the external planner whose link format is decoded.
- Sprites are mirrored copies of the game's battle sprites (mirrored via the Rover Microver Siralim Ultimate API repository's `battle_sprites` folder; asset files only, no GPL code, API data or gameplay tables are used).
- No community spreadsheets or data APIs (Compendium, 2.0 Creatures sheet, Structured Compendium, Rover API tables) are used.
- This repository's own code is currently unlicensed/private pending the owner's decision. Third-party data/asset terms remain with their respective sources; see `NOTICE.md`.
