# Siralim Atlas — Siralim Ultimate 2.0 Build Planner, Playbook & Simulator

A standalone, offline-first build planner, sourcebook and deterministic simulator for **Siralim Ultimate 2.0** (fan-made, unaffiliated with Thylacine Studios). Build or load a six-creature party, socket Artifacts and Spell Gems, choose specializations, perks, Anointments, Relics and card targets — then read printable A4 pages, inspect modeled numbers, optimize fusion/order/gear, compare builds, and submit a build for owner review. Saved builds stay in this browser; the public **Shared builds** library starts empty and only ever shows player submissions reviewed and approved by the site owner.

**Live:** https://irulansb.github.io/siralim-atlas/ — installable PWA, works on phone and desktop.

The UI is a flat, dense planner in the spirit of Path of Building: a compact builds list, a workbench, a printable Playbook, a Numbers simulator, an Optimizer, a Compare view, a Submit page and a single-bar Codex browser. No hero pages or decorative cards.

**What it is:** a legality-checked loadout sheet, a per-item “where to get it” guide with evidence and confidence on every claim, a **Shared builds** library (owner-approved player submissions, `public/data/sharedBuilds.json`; starts empty), a **708-entry scenario library** (real-creature realm packs, story/Nether/False God profiles, Gate of the Gods proxy encounters and legacy-wiki Rodian Master templates), and a **modeled deterministic combat simulator** with an optimizer that searches legal fusions, party order, trait placement, Spell Gems, Artifacts, Relics, perks, Anointments and card/Guild targets. Gameplay data comes from the **installed 2.0 game files, the Siralim Wiki (wiki.gg), the Siralim Ultimate JP Wiki story walkthrough and curated/derived scenario rules** — no generated presets, community spreadsheets or data APIs. Scenario entries carry confidence, stats policy, provenance and unmodeled notes; derived samples, legacy wiki templates, proxy stats and profile-only entries are explicitly labelled.

**What it is not:** a frame-perfect clone of the game's combat engine or a full simulation of every boss encounter. Every modeled mechanic cites a Siralim Wiki formula or game text; values that are not documented are explicit assumptions listed in the app, every build shows modeled-effect coverage (with enemy coverage tracked separately), and unmodeled effects are listed, never guessed. Profile-only story/Nether/False God entries have no invented enemy waves and fall back to the training dummy with a warning; Gate god stats are a clearly labelled proxy and boss mechanics such as False God six-part fights are not simulated. It is not a save editor, owned-collection tracker, sync service or account system: there is no backend, account login, hidden admin auth or live polling.

## Quick start

```bash
npm install
npm run dev        # local dev server (Vite)
npm run build      # type-check + production build into dist/
npm run preview -- --host 127.0.0.1 --port 4173
npm test           # Vitest suite (build rules, data integrity, scenarios, simulator, optimizer, Compare, Shared builds/submissions, Playbook)
npm run data       # rebuild public/data/*.json from snapshots, curated rules/scenarios and approved Shared builds, then validate
npm run smoke      # Playwright checks against the preview build
```

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

## Using it

- **Saved builds** (`#/`): the local build list (saved in this browser's `localStorage`). Each card shows its party, legality/warnings and actions — **Playbook**, **Numbers**, duplicate, **Export JSON** (`.atlas.json`), delete, **Submit** and **Open**. Create a blank build, or import an `.atlas.json` file / Atlas share code / share link. Copies made from the retired seeded library are migrated locally by stripping the dead legacy origin and generated note while keeping the build data and user notes.
- **Shared builds** (`#/`): the owner-approved public library. The tab appears once the first approved build is published (the shard starts empty). Each entry carries an **Approved build** badge, “Reviewed & approved by &lt;reviewer&gt;” with date and an optional reviewer note, **Submitted by &lt;credit&gt;**, summary, strategy/setup notes, tags, tested Realm Depth, stage, the **CC BY 4.0** license and optional Source/Planner links only when provided. Open details to inspect the full plan and **Save a copy**, **Save & open Edit** or **Save & open Playbook**. Copies remember the shared record through `originSharedId`; approval covers legality, clarity and credit review, not a guarantee of meta strength.
- **Build workspace tabs** on every build: **Edit · Numbers · Optimize · Playbook · Compare**.
- **Edit** (`#/build/:id`): the workbench. Party rail, per-slot editor (creature, fusion, traits, Artifact, Nether, Spell Gems, notes), Team & rules, source cards and Checks. Irrelevant panels disappear: with Team & rules selected, or an empty slot, the Sources tab is hidden and only Checks shows — no empty placeholder panels.
- **Numbers** (`#/build/:id/numbers`): the simulator. Scenario picker with **Quick presets** (training dummy, legacy 6-enemy realm pack, legacy benchmark boss with benchmark boss multipliers: 25× HP, 1.25× Atk/Int, 1.15× Def, 0.9× Spd), the searchable/filterable **Scenario library** (708 entries by category, god/realm and difficulty; profile-only entries are readable but locked from simulation) and a **Custom encounter** builder (up to 10 waves × 6 enemies per wave, each with a real creature, optional fusion partner, level override, Boss flag applying the benchmark boss multipliers: 25× HP, 1.25× Atk/Int, 1.15× Def, 0.9× Spd, up to 6 extra traits and up to 6 Spell Gems with tier 1–15 and up to 3 properties). Also level, enemy-level override, Realm Depth (depth/availability metadata + an “Above selected RD” warning badge only — no scenario filtering and no enemy-level curve; entries listed above the selected RD remain selectable), turns (1–20), gear assumed (benchmark vs max), dummy HP/Defense and baseline toggles (Guild bonuses, maxed Mastery, Knowledge rank C, optimal Personality). Shows resolved scenario badges/warnings and unmodeled notes; for clear scenarios it shows **Damage to clear**, **Turns to clear** (or “not cleared in horizon”), waves cleared, enemy HP left and surviving team HP, plus a wave column in the per-turn table; for the dummy it shows expected damage and time-to-kill. Also best/worst bounds, consistency (floor vs expected), player modeled coverage with a **jump link to Enemy coverage & gaps** and separate enemy modeled coverage, speed/action order, damage by source, party stats, enemy table (class, level, traits, Spell Gems, HP left), formula assumptions and the simulated turn log. Settings persist in `localStorage` under v2 (`atlas.sim.options.v2`) and migrate legacy v1 options.
- **Optimize** (`#/build/:id/optimize`): goal presets (Balanced, Max damage, Safe, Budget) plus per-objective sliders (damage, TTK/clear turns, survivability, consistency, speed, acquisition cost), acquisition modes (optional creature unlock hard max-RD filter and/or soft cost score; independent of scenario Realm Depth metadata, which never filters scenarios), nine per-run move toggles — **Replace creatures** and **Fusion partners** are separate — plus party order, trait placement, Spell Gems, Artifacts, Relics, perks & Anointments, and cards & Guilds. Creature pool picker with live eligible counts: general pools (all 1,329 statted creatures, current build, party families, party classes), 8 archetype themes (Burning includes all Efreets and Master of Efreets, Poison, Bleed, Frozen, Debuffs, Dodge, Barrier, Minions), 5 classes, 163 families, 4 origins (Godspawn, Exotic, Guild, Special) and a searchable **Custom pool** checklist (with “add current build” and clear actions). A second **Required & banned** tab manages required/banned creatures and traits (mutually exclusive; required creatures are force-included even outside the pool, banned creatures are excluded from the pool and fusion partners). Duplicate species are allowed across party and fusion slots (only self-fusion is blocked). Specialization lock or optimizer choice, and a time budget. **Fusion policy** selector: **Any (pure score)**, **Prefer fusions** (default: small near-tie bonus for fused slots and preserved existing pairs), **Require all slots fused** (best-effort fallback warning when impossible) and **Preserve existing fusions** (keeps every current non-null pair). Existing fusion partners stay eligible even when outside the selected creature pool. Runs locally in a **Web Worker** with progress and Cancel. The search uses diverse multi-start fusion seeds, joint roster/fusion moves, a gear-preserving structural refinement pass and archive diversity (retaining both fused and unfused alternatives when they exist). For non-dummy scenarios, displayed damage credit is capped at enemy HP; scoring is unsaturated — it adds continuous raw/overkill quality, clear turns, absolute speed quality (based on the simulator level, not the starting build), survivability, consistency and coverage. Returns the best build, ranked alternatives and Pareto-marked trade-offs, why-it-wins changes, per-effect contribution, resulting party and turn log. Suggestions never edit the current build: **Save as new build** creates a copy; **Export JSON** downloads it.
- **Playbook** (`#/build/:id/playbook`, replaces Plan sheet + Acquisition guide; old `/plan` and `/guide` URLs redirect): a configurable printable A4 document. A sticky side panel lists 9 section checkboxes with live page counts:
  1. Summary & legality
  2. Party & team at a glance
  3. Full slot pages (one page per filled slot)
  4. Team rules (perks/Anointments; Relics/cards/Guilds)
  5. Acquisition route — compact phased checklist rows (step, where, cost), paginated
  6. Shopping list — aggregated quantities, costs and sources, paginated
  7. Sources & evidence — one canonical compact source list per item
  8. Build notes & setup (off by default; saved notes plus Shared build summary, setup, gate/acquisition notes, weaknesses, credit, reviewer note and license)
  9. Simulator summary (off by default; full-horizon Numbers page)

  Defaults are 1–7. Selections save globally and optionally per build (local override, **Use global default** clears it). Route steps and shopping items have persistent check-offs stored in this browser; printed checkboxes stay blank for paper tracking. **Reset check-offs** clears them. The document prints as numbered A4 portrait pages (`Page n / N`), one sheet per page, with blank printed checkboxes and a running footer. Copies of Shared builds show the shared-build attribution (“Shared build”, “Approved build”, submitted credit, reviewer/date, license and optional Source/Planner links) on the sheet. Also offers Markdown copy, JSON export and Share (link/code).
- **Compare** (`#/compare`, or `#/build/:id/compare` for a build): pick up to 3 builds from **Saved builds** or **Shared builds**; picks persist per scope in `sessionStorage` and in the URL (`?b=…`). Auto-fill: when **Shared builds is empty**, global Compare fills with up to 3 of the most recently updated Saved builds, and per-build Compare keeps its starting build first then fills from other Saved builds; when **Shared builds has entries**, auto-fill starts from the build (or the latest Saved build / a deterministic clean Shared anchor on global Compare) and fills with relevant Shared builds — sharing specialization, creatures/traits, tags/stage/tested RD, preferring higher modeled coverage. Experimental entries are skipped while any clean Shared build exists, and a saved build and its shared origin are never both included; suggestions cite their reasons. A caution line flags differing modeled coverage. Side-by-side tables cover every metric with winner highlights, damage by source, party/fusion slots, specialization and coverage gaps under the same simulator settings; clear scenarios compare Damage to clear / Turns to clear / Waves cleared, while dummy scenarios compare expected damage and time-to-kill. The picker has Suggested / Shared builds / Saved builds tabs with search and specialization filters, plus Swap/Add/Remove; Shared builds follow the submitted plan, so optional pieces left blank lower modeled coverage instead of being invented.
- **Submit** (`#/submit`, optionally `#/submit?build=<savedId>`): submit a Saved build (or paste an Atlas share code, Atlas share link or JSON export) for owner review. Client preflight requires 0 legality errors, 6/6 creatures, a title, public credit name, stage, short summary, strategy notes, up to 4 fixed-vocabulary tags, optional tested Realm Depth 1–600, optional provenance URLs, the ownership/credit declaration and CC BY 4.0 acceptance; public text must be plain text without emails, HTML/script or control characters and the packet must fit 128 KB. Siralim Planner links are accepted only as optional provenance (never decoded). On submit, Atlas builds a format-v1 submission packet, saves a local receipt (`siralim-atlas.submissions.v1`; draft metadata in `siralim-atlas.submit-draft.v1`, declarations always reconfirmed), copies the packet JSON to the clipboard and opens the GitHub issue form (`.github/ISSUE_TEMPLATE/submit-build.yml`). A GitHub account is required to sign in and create the public review issue: paste the packet into the **Submission packet (JSON)** field, tick the declarations and submit. Paste the created issue URL back into the receipt if desired. Receipts stay on this device and switch from **In review** to **Approved** when the loaded Shared builds shard contains a record with the same `submissionId`. Nothing is published automatically; owner approval is a local CLI step (`pipeline/approve_submission.py`) followed by `npm run data`, tests, commit and PR/merge — see [`SUBMISSIONS.md`](SUBMISSIONS.md) for the full workflow, packet schema and limits.
- **Codex** (`#/codex`): search bar + tab strip over creatures, traits, spells, artifact materials, gem properties, relics, specializations, perks, card sets, and a reference tab (gods, realms, avatars, guilds, False Gods, statuses, minions, realm properties, nemesis modifiers, favor ranks). Trait, spell and perk text confidence badges separate **Verified** game text from **Wiki transcript** text; reference tables compile from the Siralim Wiki and installed 2.0 data.
- **Data & sources** (`#/data`): game-file verification table, snapshot ledger (including the scenario and Shared builds shards), coverage table, rules footnotes, open gaps, the source registry (installed game files, official 2.0 patch notes, Siralim Wiki) and the Shared builds review-policy/approved-only ledger.

### Simulator model

Formulas come from the Siralim Wiki's Combat, Spell Gems, Debuffs and Class pages plus the installed game's effect text (the installed `data.win` is YYC-compiled and contains no readable GML code; mechanics are implemented from the wiki + text and tested with golden scenarios such as the Efreet/Burning package).

**Modeled:**
- Stats: `Level × Base Stat × Personality% / 100` (30% neutral; 40% class primary / 20% lowest other when optimal Personality is toggled); Artifact type stat, Stat Slot materials, Relic stat bonus (+0.1%/rank), trait/perk stat modifiers.
- Attack damage: `(MAX(Attack − Defense, 0) + 1% Attack) × modifiers` (class strength ×2 / ×0.5, Weak/Berserk, Vulnerable, damage-taken reductions, defending +50% Defense and −35% damage taken).
- Spell damage: potency tiers small/moderate/large/massive/devastating (90/110/120/130/150% of Intelligence + the wiki's +10% base note) with tier-based Defense ignored (0/10/20/30/40%); class uses the spell gem's class; all-enemy spells use the 25% post-defense modifier; deterministic spell selection among equipped damaging gems.
- Indirect damage: `potency × modifiers − 20% Defense`; Burning (30% of afflicter Intelligence, 3 turns), Poisoned (30% of Attack), Bleeding (30% current Health), Weak/Vulnerable, indirect-damage reductions.
- Named/triggered mechanics: the Efreet/Burning package (Ashes to Ashes, Smolder, Living Flame, Infinite Inferno, Stoke, In Flames, Snuff, Master of Efreets, Pyre, Book of the Arsonist, Ceaseless Flame, Inoculant, Intensify, Firedevil's Will, Triple Suns), Pyromancer perks (Firestarter, Living Flame, Hot Streak, Burn Out, Immolation, Kindle the Flame, Conflagration) and many general trait/perk/card/gem/Artifact effects through a conservative parser: unconditional damage/stat/taken-less passives, triggered attack statuses, start-of-battle barriers/statuses, extra attacks, class-strength →2×, Intelligence-scaling attack conversion, per-gem Intelligence scaling, Divine Form, Cana auto-casts, Elbow Grease, Unity/Hybridization approximations, charge/summon/race/status utility as explicit no-numeric-change rules.
- Non-stacking traits: `Trait.doesNotStack` propagates onto the trait model; duplicate copies on the same creature are ignored, party-wide does-not-stack traits apply once per party, and duplicate does-not-stack team-wide enemy traits apply once per wave. Stackable traits keep stacking.
- Artifacts: type proc (Attack/Cast/Defend/Provoke/Start of turn) casting the Artifact Spell Slot spell, stat/trick slots, Artifact Trait Slot, Artifact Spell Slot; Spell Gems with class legality, tiers and modeled properties (Increased Damage, Defense Penetration, Casts on Extra Target, Class Swap); Relics stat bonus; Anointments; one Artifact per slot; Nether Stone trait targets treated optimistically as rolled.
- Scenario enemies: library and custom encounters use real creature wiki base stats, class and neutral Personality scaled at the chosen enemy level; fusion partners average base stats and inherit the fusion class; explicit extra traits and Spell Gems run through the same rule engine (off-class enemy gems use the spell's class); per-enemy level and statScale apply, and `isBoss` enemies then get the benchmark boss multipliers (×25 HP, ×1.25 Attack/Intelligence, ×1.15 Defense, ×0.9 Speed). Legacy realm/boss presets keep averaged synthetic stat lines (the legacy benchmark boss uses the same boss multipliers); Gate god enemy 1 is a labelled proxy marked `isBoss`, so its averaged stats are also scaled at enemy level and then multiplied by benchmark boss multipliers. Unsupported enemy effects are listed in the separate enemy coverage summary.
- Clear-focused scoring: non-dummy scenarios (legacy presets, scenario library and custom encounters) clear waves in order; displayed enemy damage credit is capped at remaining HP (no overkill credit) and results record clear turns, waves cleared, enemy HP left and surviving team HP. The engine also records uncapped `rawDamage` and `overkillDamage`, which the optimizer uses for continuous overkill quality instead of saturating at the clear cap. The training dummy keeps full-horizon damage with time-to-kill recorded separately.
- Status cap (documented assumption): Burning multiplicative potency boosts compound but are capped at 1000× the status's starting potency; Poisoned and Bleeding reuse the same 1000× starting-potency growth cap so repeated stacking stays finite.

**Assumptions (shown in-app):** undocumented magnitudes are named constants — artifact type stat +15% at tier 50, stat slot +10% per matching stat, trick modifiers (+20% attack/spell damage, −15% damage taken, class strength ±25), Guild bonuses ≈0.1% per rank cycling across three lines (rank 50 assumed when toggled), Knowledge rank C +15% / −15% when toggled, maxed Mastery 50 when toggled, benchmark gear tier 25 / gem 10 / relic 25, max gear tier 50+ / gem 15 / relic 100, and a 1000× starting-potency cap on Burning, Poisoned and Bleeding. Critical chance/damage from Speed has no published formula and is not simulated. Turn policy: each creature automatically picks the highest estimated immediate-value action (attack, best modeled damaging gem, or Defend/Provoke when a modeled trigger such as Stoke/Shield/Helmet pays off); enemies use the same simple policy. Training dummy has no enemy turns and absorbs the full horizon after defeat so damage totals compare cleanly while time-to-kill is still recorded separately. Non-dummy scenarios use real creature base stats at the chosen enemy level (or explicit per-enemy overrides), fix Gate of the Gods allies at level 100 and use the wiki Difficulty 1–10 enemy-level table (100, 150, 200, 250, 300, 400, 500, 700, 1,000, 1,500), and score clearing all waves. Boss enemies (`isBoss`) apply benchmark boss multipliers after level scaling (×25 HP, ×1.25 Atk/Int, ×1.15 Def, ×0.9 Spd); the Gate proxy god is marked `isBoss`, and the legacy benchmark boss preset uses the same multipliers on the averaged stat line. Realm Depth is depth/availability metadata plus an “Above selected RD” warning badge only: it has no level curve, never converts into or scales enemy level, and never filters or blocks library scenarios (entries listed above the selected RD remain selectable and show the warning). Gate god stats/classes are undocumented, so enemy 1 is a clearly labelled proxy using the average base stats of all 1,329 statted creatures with proxy class Chaos; its challenge trait is recorded but not simulated. Custom encounter limits are 10 waves, 6 enemies per wave, 6 traits and 6 gems per enemy, and 3 properties per gem (sanitized and clamped on load). Simulator options persist in `localStorage` under v2 (`atlas.sim.options.v2`); legacy v1 options are migrated and normalized. Clear-objective optimizer scoring is unsaturated beyond the binary clear: displayed damage (capped at enemy HP) plus continuous overkill quality `min(16, log2(1 + overkill/targetHp))` weighted 0.15, clear-turn value, absolute speed quality `min(3, log2(1 + speed / (sim level × 10)))`, survivability, consistency and coverage; raw/overkill metrics fall back to expected damage if absent. Fusion policy defaults to **Prefer fusions** (+0.05 per fused filled slot and +0.05 per preserved existing pair); **Any** uses the pure corrected score, **Require all slots fused** is a hard gate when feasible (returning a best-effort build with a warning otherwise), and **Preserve existing fusions** keeps every existing non-null pair. Candidate tie-breaks are deterministic (policy gate, score, fusion preference, raw/uncapped damage, overkill/clear margin, clear turns, survivability, consistency, signature).

**Coverage & bounds:** every active effect is listed as modeled or unmodeled. Player coverage % = modeled / (modeled + unmodeled); enemy effects have their own separate enemy coverage summary and are never mixed into player coverage or optimizer scoring. Expected mode uses probability-weighted procs; best/worst bounds rerun with every random proc forced on or off using the same action policy (player-centric: ally procs favor best, enemy procs favor worst). Unmodeled effects are never silently added.

### Scenario library (708 scenarios)

`data/curated/scenarios.json` is compiled offline by `pipeline/build_scenarios.py` into `public/data/scenarios.json` (and the `meta.json` scenario ledger). Every entry records confidence, stats policy, provenance claims and unmodeled notes:

| Category | Count | Source/modeling |
| --- | --- | --- |
| Realm | 116 | 5 real-creature family six-stacks (2 verified catalog groups + 3 derived roster groupings) and 111 deterministic representative realm packs across 30 realms (story-start and milestone depths 64 / 240 / 415). **Representative packs are roster-derived samples, not exact game encounters.** |
| Story | 21 | Profile-only boss entries (name from installed 2.0 game strings; realm/Realm Depth from the Siralim Ultimate JP Wiki story walkthrough). No waves, stats, levels or companions are invented. |
| Nether | 105 | 35 Nether Bosses × 3 tiers, profile-only (trait names/tier text and tier depths from the Siralim Wiki Nether Bosses page). No waves or invented stats. |
| Gate of the Gods | 300 | 30 gods × 10 difficulties. Allies fixed at level 100; enemy level follows the wiki Difficulty 1–10 table. Enemy 1 is a **clearly labelled proxy god** using average base stats of the 1,329 statted creatures and proxy class Chaos (stats assumed); it is marked `isBoss`, so after level scaling the benchmark boss multipliers apply (25× HP, 1.25× Atk/Int, 1.15× Def, 0.9× Spd). Enemies 2–6 are 5 deterministic real realm creatures (RD ≤ 240). The god's challenge trait is recorded but not simulated. |
| Master | 156 | Rodian Creature Masters six-creature teams from the Siralim Wiki's legacy wiki table (confidence `template`; the wiki credits Aster's Steam guide; two spelling aliases normalized; 33 teams intentionally repeat creature IDs as listed in the wiki table and are preserved). All 156 teams resolve to real statted creature IDs; teams/fusions may differ in 2.0 or under Realm Instability. |
| False God | 10 | Profile-only entries (lore from installed 2.0 game strings; bounty costs/specializations/inscriptions from the Siralim Wiki Guilds table; six-part boss note from the JP Wiki walkthrough). No waves or invented stats. |

**Scenario limitations:** Profile-only entries (story 21, Nether 105, False God 10 — 136 in total) are readable in the library but blocked from simulation; a stale/saved selection falls back to the training dummy with a warning. Gate god stats are assumed proxy values, not documented data, and Gate challenge traits, Nether Boss special mechanics, story boss mechanics and False God six-part body-part fights are not simulated. Realm representative packs and derived family stacks are deterministic samples, not exact encounter tables; enemy levels, traits, Spell Gems, fusions, elite modifiers and Realm Instability are unspecified for them. Gate companions are deterministic realm-pool samples, not the game's random roll. Enemy AI is a simple deterministic policy, and unsupported enemy effects are listed in the separate enemy coverage/unmodeled summary. No community spreadsheets or data APIs are used.

### Shared builds & submissions (starts empty)

The public **Shared builds** library is built from owner-approved player submissions only — there are no seeded builds. The public shard `public/data/sharedBuilds.json` starts empty (`counts.sharedBuilds=0`) and is rebuilt offline by `pipeline/build_shared_library.py` from `data/shared/approved/<slug>.json`; pending, unapproved, private or raw submission data never enters it.

- **Published record:** each entry has a stable `shared:<slug>` id/build id, public title, submitter credit (`author`/`credit`), summary, strategy/setup fields, tags, stage, tested Realm Depth, experimental flag, license (`cc-by-4.0`), reviewer display name, review and approval dates, optional reviewer note, optional source/planner provenance links, a generated public provenance note, canonical build fields (`shared-<slug>`, `ssl-<slug>-N`, `srl-<slug>-N` ids) and recomputed extras. Author-submitted `build.notes` are replaced with generated public approval/provenance prose; unknown/private keys, legacy origin fields and forbidden providers are rejected.
- **Submission workflow:** open **`#/submit`** (optionally `#/submit?build=<savedId>`) from the top nav, Home or a Saved build card. Choose a Saved build or paste an Atlas share code / share link / JSON export (Siralim Planner links are accepted only as optional provenance, never decoded). Preflight requires a legal build (0 errors), all 6 creatures, title/credit/stage/summary/strategy, at most 4 tags, optional tested RD 1–600, optional public provenance URLs, the ownership/credit declaration and CC BY 4.0 acceptance; public text is plain text only (no emails, HTML/script or control characters) and the packet is capped at 128 KB. Atlas builds the format-v1 packet, saves a local receipt, copies the packet JSON and opens the GitHub issue form (`.github/ISSUE_TEMPLATE/submit-build.yml`).
- **GitHub review:** the submitter signs in to GitHub (a GitHub account is required), pastes the packet into the form's **Submission packet (JSON)** field, ticks the three confirmations and opens the public issue. The issue is the public review thread; the owner comments, labels (`submission`, `status:pending`, etc.) and requests changes or suggests edits. The optional issue URL can be saved back to the local receipt. Do not post private contact details — issues and packets are public.
- **Owner approval:** the owner runs `python pipeline/approve_submission.py --issue N --reviewer IrulanSB --note "…"` (or `--packet` / `--body-file`), which validates the packet strictly against `public/data/*.json`, rejects duplicates, writes only `data/shared/approved/<slug>.json` and never commits or pushes. Then `npm run data` rebuilds `public/data/sharedBuilds.json`; tests pass; the approved file and shard are committed, a PR is opened and merging deploys. The full owner CLI, packet schema and limits are in [`SUBMISSIONS.md`](SUBMISSIONS.md).
- **Local receipts & revisions:** receipts live only in this browser (`siralim-atlas.submissions.v1`, max 100) and show **In review** until the loaded Shared builds shard contains a record with the same `submissionId`, then flip to **Approved** with a **View shared build** link. Draft metadata (`siralim-atlas.submit-draft.v1`) survives workbench edits but declarations are always reconfirmed. Edits to an approved build go through review again as a new revision; the old published record stays live until the replacement is approved, rebuilt and merged. The owner may correct metadata or typos during review.
- **No hidden backend:** there is no server, account or admin authentication in Atlas; review happens on GitHub and the public shard is static JSON rebuilt by the repository owner.

### Moving builds between computer and phone

There is **no account, server, or automatic sync**. Saved builds stay in the browser where they were made. To move a build, use **Playbook → Share** (link or `SA1…` code) or **Export JSON**, then paste/import it on the other device. The app is an installable PWA and works offline after the first load.

## Data snapshot

- Snapshot: `2026-12-19` · ruleset: **2.0 only** · Steam build `20548371`.
- **Installed game files:** English gameplay strings captured by `pipeline/capture_snapshot.py` into `data/snapshots/2026-12-19/game/*.json`. All 4,055 planner texts (traits, spells, perks, card effects, relic ranks, artifact materials, gem properties) match the local 2.0 strings; scenario boss names, False God lore and fixed game data also come from these strings.
- **Siralim Wiki (wiki.gg):** cached by `pipeline/fetch_wiki.py` into `data/snapshots/2026-12-19/wiki/` — creature infoboxes (class, base stats, Realm Depth, Source, trait/material), spell infoboxes (class, charges, Source), the Spell Gems table and the 2.0 Cards table. Scenario reference pages (Rodian Creature Masters, Nether Bosses, Gate of the Gods, Guilds, fetched 2026-12-20) are transcribed into `data/curated/scenarios.json` with source URLs.
- **Siralim Ultimate JP Wiki:** story walkthrough pages (`Realm 1~30`, `Realm 31~63`, fetched 2026-12-20) for story boss realms/Realm Depths and the False God six-part boss note; the research is baked into `data/curated/scenarios.json` with source URLs.
- **Curated rules & scenarios** in `data/curated/*.json` with evidence noted per fact.
- **Evidence registry:** the 10 gameplay catalog shards use only `game-files`, `patch-2.0` and `wiki` (plus `none` for explicit unknown gaps); scenario provenance uses `game-files`, `wiki` or explicit derived/profile/template/proxy claims. In the UI, wiki-sourced confidence is labelled **Wiki** (and trait/spell text from the wiki cache is labelled **Wiki transcript**).
- **Scenarios:** `data/curated/scenarios.json` compiled offline into `public/data/scenarios.json` (708 scenarios; see the scenario section above and the snapshot table below).
- **Shared builds:** public shard compiled from `data/shared/approved/*.json` by `pipeline/build_shared_library.py`; starts at 0 approved builds. The submission packet/schema and approval CLI live in `src/lib/submissions.ts`, `pipeline/approve_submission.py` and `.github/ISSUE_TEMPLATE/submit-build.yml`.
- **Sprites:** mirrored copies of the game's battle sprites in `public/sprites/` (1,198 files; game art belongs to Thylacine Studios).

### Snapshot at a glance

| Measure | Value |
| --- | --- |
| Creatures | 1,362 playable entries (1,329 with wiki base stats; 33 without an infobox; 37 non-playable rows dropped) |
| Traits / trait materials | 1,780 / 1,738 (1,321 sourced, 417 Unknown) |
| Spells | 747 (742 sourced; 5 Colorwave variants Unknown) |
| Other catalogs | 43 specializations, 661 perks, 31 relics (310 ranks), 155 card sets (465 effects), 64 artifact materials, 28 Spell Gem properties, 31 Avatars |
| Indexed records | 7,317 across the 10 gameplay catalog shards (6,609 records) + 708 scenarios · sourced 6,895 (94.2%) · Unknown-only 422 |
| Planner texts verified against local 2.0 strings | 4,055 / 4,055 |
| Scenario library | 708 (708/708 with provenance claims; 136 profile-only: story 21, nether 105, falsegod 10 · realm 116, gate 300, master 156) |
| Shared builds | 0 approved (public shard starts empty; owner-approved submissions only) |

### Known gaps (shown in-app)

- The 2.0 in-game Codex says max-tier Artifacts can have a fourth Stat Slot; the documented tier table yields three, so the fourth slot is unresolved.
- 33 creatures (Avatars whose wiki page is a god page, Nightmare, Phenominal Possum) have no wiki infobox; stats/sources stay unknown.
- 417 trait materials (Rodian Mastery, Backer and special boss traits) have no documented standard source; flagged Unknown.
- Spell Gem property Favor tiers are not listed on the wiki Spell Gems table; only the jewel, God Shop and 2.0 1-Emblem price change are recorded.
- Colorwave (Chaos/Death/Life/Nature/Sorcery) has no wiki page yet and carries an explicit Unknown card.
- The Shared builds library starts empty; only owner-approved submissions validated against this snapshot enter `public/data/sharedBuilds.json`. Pending, declined or private submissions are never published, and approval covers legality, clarity and credit review — not a guarantee of meta strength. Submitted builds can leave optional pieces (Artifact type/tier/materials, Spell Gems, cards, perks and so on) blank; blank pieces lower modeled coverage rather than being filled in.
- Scenario profile-only entries (story 21, Nether 105, False God 10 — 136 total) have no documented base stats, levels, traits or fixed companions in structured data; they intentionally carry no waves, are blocked from simulation, and a stale selection falls back to the training dummy with a warning.
- Gate of the Gods god stats/classes are undocumented: enemy 1 is a clearly labelled proxy using average base stats of the 1,329 statted creatures (class Chaos), marked `isBoss` so benchmark boss multipliers apply after level scaling (25× HP, 1.25× Atk/Int, 1.15× Def, 0.9× Spd), plus five deterministic real realm creatures. The god's challenge trait is recorded but not simulated.
- Rodian Creature Master teams come from the Siralim Wiki's legacy wiki table (the wiki credits Aster's Steam guide); two spelling aliases were resolved, 33 teams repeat creature IDs as listed in the wiki table, and teams/fusions may differ in 2.0 or under Realm Instability. They are labelled confidence `template`.
- Realm representative packs and derived family stacks are deterministic roster-derived samples, not exact encounter tables (the two `verified` family groups are complete catalog groupings, still not fixed encounter tables); enemy levels, traits, gems, fusions, elite modifiers and Realm Instability are unspecified. Gate companions are deterministic realm-pool samples, not the game's random 5-creature roll. False God six-part, Nether Boss and story boss mechanics are not simulated.
- The simulator does not model every one of the 1,780 traits or 747 spells; each build shows exact player and enemy modeled coverage and lists unmodeled effects. Seed probabilities, crit-from-Speed and undocumented magnitudes are explicit assumptions above.

## Project layout

```
data/
  snapshots/2026-12-19/        installed-game strings + cached wiki pages
  curated/                     rules, reference summaries and scenario catalog with evidence notes
  shared/approved/             owner-approved input records for Shared builds (one JSON per slug; starts empty)
pipeline/
  capture_snapshot.py          extracts English game strings from the local install
  fetch_wiki.py                caches wiki.gg pages for creatures, spells, Spell Gems, cards
  wiki_refresh.py              rebuilds gameplay data shards from game files + wiki snapshot + curated
  build_scenarios.py           compiles data/curated/scenarios.json -> public/data/scenarios.json
  build_shared_library.py      validates data/shared/approved/*.json -> public/data/sharedBuilds.json
  approve_submission.py        owner review CLI: packet / GitHub issue -> data/shared/approved/<slug>.json
  test_approve_submission.py   Python approval tests
  test_build_shared_library.py Python Shared build shard tests
  validate_data.py             validates the 10 gameplay shards, approved Shared builds and scenarios
public/
  data/                        generated JSON shards (committed; includes sharedBuilds.json + scenarios.json)
  sprites/                     battle sprites (game art)
scripts/
  smoke.mjs                    Playwright end-to-end checks against the preview build
src/
  lib/
    sim/                       engine (formulas/effects/derive/assumptions), scenario resolution + enemy derivation,
                               candidate pools, optimizer + Web Worker, settings v2 migration
    submissions.ts             submission packet build/validate, source parsing, issue URL, local receipts/drafts
    sharedBuilds.ts            Shared build lookups, default anchors and origin helpers
    buildMigration.ts          migrates legacy saved copies (drops dead origins/generated notes, keeps build data)
    playbookStore.ts           Playbook section defaults/overrides + check-off progress
    compare.ts                 Shared build suggestions, guardrails, auto-fill + persistence
    guide.ts, codec.ts, build.ts, types.ts, format.ts, dataLoader, store
  features/
    home/                      Saved builds + Shared builds tabs, import modal, Shared detail modal
    sim/                       NumbersPage, OptimizePage, ComparePage, ScenarioPicker, EncounterBuilder,
                               CandidatePoolModal, SimSettingsPanel
    submit/                    SubmitPage (preflight, packet copy, receipt tracking)
    playbook/                  PlaybookPage, PlaybookSheets (slot & team sheet components)
    workbench, team, codex, data, plan/export.ts
.github/ISSUE_TEMPLATE/
  submit-build.yml             GitHub issue form for public build submissions
```

### Pipeline

```bash
python pipeline/capture_snapshot.py        # optional: re-extract local 2.0 strings
python pipeline/fetch_wiki.py              # optional: refresh cached wiki pages (network)
python pipeline/wiki_refresh.py            # rebuild gameplay shards from game + wiki + curated rules
python pipeline/build_scenarios.py         # rebuild public/data/scenarios.json from curated scenarios
python pipeline/build_shared_library.py    # rebuild public/data/sharedBuilds.json from approved Shared builds
python pipeline/validate_data.py           # validate 10 gameplay shards + approved Shared builds + scenarios
```

`npm run data` runs the last four steps (`wiki_refresh`, `build_scenarios`, `build_shared_library`, `validate_data`).

### Approving a Shared build

```bash
python pipeline/approve_submission.py --issue 42 --reviewer IrulanSB --note "Tested at RD 90"
# or: --packet path/to/packet.json / --body-file issue-body.md
# add --dry-run to validate without writing, --slug <slug> to override, --force to overwrite an existing slug
npm run data      # rebuilds public/data/sharedBuilds.json, then validates
npm test
# commit data/shared/approved/<slug>.json + public/data/sharedBuilds.json, open a PR, merge to deploy
```

See [`SUBMISSIONS.md`](SUBMISSIONS.md) for the packet schema, review flow, CLI details and tests.

## Verification

Verified locally against the final snapshot and tests:

- `npm test` — **378 Vitest tests across 18 files**:
  - `build.test.ts`: legality/cost/perk/gem/artifact/relic rules, fusion class inheritance.
  - `codec.test.ts`: share codes, import/export round-trips, legacy origin/note cleanup.
  - `data.test.ts`: shard counts, game-file text verification, wiki gaps, evidence registry, referential integrity, hygiene, scenario meta/category counts, provenance, profile-only no-wave checks, proxy/roster and Gate boss-multiplier checks, Shared builds shard schema/empty start/no legacy refs.
  - `guide.test.ts`: acquisition-guide invariants on synthetic Shared builds (origin mapping, phase ordering, gating, shopping aggregation).
  - `sharedBuilds.test.ts`, `submissions.test.ts`: Shared build shard/helpers/origin lookup, legacy generated-note sanitization and saved-build migration, submission draft preflight, packet schema/allowlists, source parsing, issue URL/slug helpers, local receipt/draft persistence, approved-shard matching by `submissionId`.
  - `sim/fusionModel.test.ts`: non-stacking trait propagation/deduplication (same creature, party-wide, enemy wave) and stackable team-wide traits.
  - `sim/sim.test.ts`, `sim/burning.test.ts`, `sim/scenarios.test.ts`, `sim/enemies.test.ts`: Efreet/Burning golden rules, parser regressions, stat scaling and formulas, bounds ordering, scenario resolution/fallbacks/summaries, real enemy creatures/fusions/traits/gems, benchmark boss multipliers, proxy labels, clear metrics and enemy coverage.
  - `sim/optimizer.test.ts`, `sim/optimizerFusions.test.ts`, `sim/candidatePools.test.ts`: optimizer golden runs, all-creatures search, fusion policy matrices (prefer/any/require-all/preserve-existing and fallbacks), uncapped overkill/raw scoring, absolute speed stability, multi-start/joint structural search, gear preservation, fused/unfused archive diversity, required/banned constraints, duplicate species, Nether spell preservation and custom/theme pools.
  - `playbookStore.test.ts`, `sim/settings.test.ts`, `compare.test.ts`, `compareAuto.test.ts`: Playbook section overrides/defaults/check-offs, v2 settings persistence + v1 migration, relevant Shared build suggestions/guardrails, empty-library Saved auto-fill fixtures, experimental rules, origin deduplication and session/URL persistence.
- `python pipeline/test_approve_submission.py` — **31 tests passed**: packet extraction, strict validation, build legality errors/warnings, approval CLI dry-run/write/duplicate/force/slug, and compatibility with `pipeline/build_shared_library.py` record normalization.
- `python pipeline/test_build_shared_library.py` — **8 tests passed**: Shared build record normalization, strict allowlists/lengths, shard rebuild determinism and validator rejection of direct bad edits.
- `npm run data` — succeeds (rebuilds gameplay shards, scenarios and Shared builds shard); `python pipeline/validate_data.py` passes: **6,609 records across 10 shards + 0 shared builds + 708 scenarios**, 0 errors.
- `npx tsc --noEmit` — clean.
- `npm run smoke` — **48 Playwright checks passed** against the production preview, covering Home Saved/Shared empty and populated states, legacy build migration, Data/Codex source checks, workspace tabs, submission packet/receipts with mocked approved-shard matching, Numbers/scenario picker/Gate proxy/custom 20-turn multi-wave encounters, Playbook sections and A4 print fit with Simulator summary/20-turn multi-wave sheets, Compare empty/shared fixtures and saved-copy origin handling, Optimize fusion policies/fusions/pool modal/results/Save as new build, mobile/tablet layouts and offline PWA. Run after `npm run build` with a preview server; screenshots land in `test-results/` (git-ignored).

Threading/encoding note: build modes are deterministic expected-value simulations seeded by the build ID; Web Worker optimizer runs in the browser only (no backend).

## Attribution & licenses

- Fan project; not affiliated with or endorsed by Thylacine Studios. Siralim Ultimate, its names, effect text, creature sprites and other game content belong to Thylacine Studios.
- Gameplay data: the installed 2.0 game files, the **Siralim Ultimate Wiki** (wiki.gg), and the official 2.0 patch notes.
- Scenario library: curated in `data/curated/scenarios.json` from the Siralim Wiki's **Creatures**, **Rodian Creature Masters** (a legacy wiki table; the wiki credits Aster's Steam guide; labelled `template`), **Nether Bosses**, **Gate of the Gods** and **Guilds** pages, the installed 2.0 game strings, and the **Siralim Ultimate JP Wiki** story walkthrough (`Realm 1~30`, `Realm 31~63`). Representative realm packs/family stacks are derived deterministically from the atlas creature catalog; Gate god stats are clearly labelled proxy assumptions (average statted-creature base stats, `isBoss` benchmark boss multipliers applied after level scaling); profile-only entries invent no stats or waves.
- Simulator formulas: the Siralim Wiki **Combat**, **Spell Gems**, **Debuffs** and **Class** pages plus the installed game's effect text; undocumented magnitudes are explicit assumptions displayed in-app.
- Shared builds: player submissions reviewed and approved by the site owner; each published record credits its submitter, reviewer and dates, accepts only **CC BY 4.0** for the submitted build content (with the submitter's ownership/permission declaration) and stores optional external Planner/Source links strictly as provenance — Atlas does not decode Siralim Planner links for submissions.
- No community spreadsheets or data APIs (Compendium, 2.0 Creatures sheet, Structured Compendium, Rover API tables) are used.
- Sprites are mirrored copies of the game's battle sprites (mirrored via the Rover Microver Siralim Ultimate API repository's `battle_sprites` folder; asset files only, no GPL code, API data or gameplay tables are used).
- This repository's own code is currently unlicensed/private pending the owner's decision. Third-party data/asset terms remain with their respective sources; approved Shared build content is published under CC BY 4.0 as accepted by the submitter. See [`NOTICE.md`](NOTICE.md) and [`SUBMISSIONS.md`](SUBMISSIONS.md).
