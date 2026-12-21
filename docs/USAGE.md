# Using Siralim Atlas

This guide walks through every page and feature in the current snapshot (2026-12-19, Siralim Ultimate 2.0 only). For formulas and limits see [SIMULATOR.md](SIMULATOR.md); for data provenance see [DATA.md](DATA.md); for Atlas build guides see [ATLAS_GUIDES.md](ATLAS_GUIDES.md); for submitting a build see [../SUBMISSIONS.md](../SUBMISSIONS.md).

Live app: https://irulansb.github.io/siralim-atlas/

## Screenshot gallery

The repository keeps documentation screenshots in `docs/screenshots/`.

| | |
| --- | --- |
| ![Home library](screenshots/home.png) **Home** - Saved, Shared and Atlas builds | ![Workbench](screenshots/workbench.png) **Workbench** - Edit with Checks and Advisor rail |
| ![Fusion Board](screenshots/fusion-board.png) **Fusion Board** - roster tray and six fusion pairs | ![Numbers and Optimize](screenshots/optimize.png) **Optimize** - dual benchmarks, caps and results |
| ![Compare](screenshots/compare.png) **Compare** - scenario set, overview matrix and per-scenario panels | ![Playbook](screenshots/playbook.png) **Playbook** - printable Full/Compact sheets and options |
| ![Atlas guide](screenshots/guide.png) **Atlas guide** - stages, commentary, evidence and upgrade path | ![Upgrade](screenshots/upgrade.png) **Upgrade** - costed plan, prerequisites and apply controls |
| ![Codex](screenshots/codex.png) **Codex** - 10-tab sourcebook browser | ![Data ledger](screenshots/data.png) **Data** - coverage, sources and tracked gaps |
| ![Tutorial](screenshots/tutorial.png) **Tutorial** - Feature Tour and Full Tutorial | ![Mobile home](screenshots/mobile-home.png) **Mobile** - responsive library and navigation |

## Routes

| Route | Page |
| --- | --- |
| `#/` | Home: Saved builds, Shared builds (when any are approved) and Atlas builds tabs |
| `#/?tab=guides`, `#/?tab=shared`, `#/?shared=<slug>` | Deep links to a library tab or an approved Shared build detail |
| `#/guides/<slug>` and `#/guides/<slug>/<stage>` | Atlas guide page for a stage (`early`, `mid`, `late`, `gate`, `endgame`) |
| `#/build/<id>` | Workbench Edit |
| `#/build/<id>/numbers` | Numbers simulator |
| `#/build/<id>/optimize` | Optimize search |
| `#/build/<id>/upgrade` | Upgrade plan (optional `?guide=<slug>&stage=<stage>`) |
| `#/build/<id>/playbook` | Playbook printer (legacy `/plan` and `/guide` routes redirect here) |
| `#/build/<id>/compare` and `#/compare` | Compare, scoped to a build or global |
| `#/codex` | Codex browser |
| `#/data` | Data & sources ledger |
| `#/submit` (optional `?build=<savedId>`) | Submit a build for owner review |
| `#/import/<SA1...>` | Auto-import a share link/code |
| `#/tutorial` | Tutorial page with videos, chapters and transcript |

---

## Home: Saved, Shared and Atlas builds

![Home library](screenshots/home.png)

The Home toolbar has tabs for **Saved builds**, **Shared builds** and **Atlas builds**. The Shared builds tab appears once at least one submission has been approved and published; Atlas builds is present when the Atlas guide shard is available.

- **Search and filters** apply to the active tab. Filters open in a popover and show an active count. Saved builds filter by specialization and legality and sort by recently updated or name. Shared builds filter by specialization and stage. Atlas builds filter by specialization, stage, difficulty and tag. The search field has a tab-specific label and placeholder.
- **Saved builds layout** switches between **Rows** (compact default: sprite strip, name, badges, summary, actions) and **Cards**. The choice persists locally; mobile always stacks cleanly.
- **Saved build actions:** **Playbook**, **Numbers**, **Open**, and a **More** menu with **Submit for review**, **Share**, **Optimize**, **Upgrade plan**, **Compare**, **Duplicate**, **Export JSON** and **Delete**. Delete opens a confirmation dialog; confirming removes the build and saves the removal immediately and permanently (there is no undo for a deleted build - duplicate or export it first). Every row shows legality/warnings, slots filled, Relics, Shared or Atlas origin badges and updated date.
- **Create blank build** creates a fresh local build and opens the Workbench.
- **Import build** opens a modal that accepts a pasted Atlas `SA1...` share code, an Atlas share link (`#/import/SA1...`), or an exported JSON payload. You can also drag and drop an `.atlas.json` file or browse for one. Importing a link/code with `#/import/<code>` imports it automatically. Invalid data shows an inline error.
- **Share** opens a modal with a share URL and an `SA1...` code, each with a Copy button. Clipboard failures select the text for manual copying.
- **Shared builds** entries show an **Approved build** badge, the public credit ("Submitted by ..."), reviewer display name, review/approval dates, optional reviewer note, tags, stage, tested Realm Depth, provenance links when provided, and a **Save a copy** button. Opening the detail view shows the full plan and lets you **Save a copy**, **Save & open Edit**, **Save & open Numbers** or **Save & open Playbook**. Copies remember their Shared origin (`originSharedId`); approval covers legality, clarity and credit review, not a guarantee of meta strength.
- **Atlas builds** rows show the specialization, tags, difficulty, evidence label with known-gap count, updated date, a stage stepper for the present stages and an action to open the guide or a specific stage.
- Copies made from the retired legacy library are migrated locally: the dead legacy origin and its generated note are removed while the build data and user notes are kept.

Shared builds always start empty in a fresh snapshot; only submissions reviewed and approved by the site owner are ever added to `public/data/sharedBuilds.json`.

---

## Workbench: Edit

![Workbench](screenshots/workbench.png)

The Workbench header merges the build name, specialization shortcut, workspace tabs (**Edit**, **Numbers**, **Optimize**, **Upgrade**, **Playbook**, **Compare**), **Undo / Redo**, save status, legality summary and actions (**Share**, **Maximize**, **Fusion Board**, more actions, **Advisor** count).

- **Undo / Redo** covers every header and slot/gear change. Keyboard shortcuts are `Ctrl+Z` (undo), `Ctrl+Shift+Z` or `Ctrl+Y` (redo) outside text fields and dialogs. History keeps 50 snapshots per build; rapid edits to the same field within 500 ms coalesce into one step. Tool actions and Fusion Board applies use explicit undo steps. Notices with Undo let you reverse the latest action immediately.
- **Save status** shows **Saving** and then **Saved <time>**. Autosave is debounced and flushed on page hide, `beforeunload` and visibility change, so tabs closed shortly after an edit keep the change. If storage fails, the status switches to **Save failed - export JSON** and clicking it downloads the build as an escape hatch.
- **Legality summary** in the header shows error and warning counts; clicking opens the **Checks** rail.

### Specialization chooser

When you start a blank build, the specialization chooser opens automatically (once per build per browser tab unless skipped). You can also open it any time from the specialization chip or the more-actions menu.

- Search by name, abbreviation, description, unlock text and unlock claims.
- Filter by **All**, **Starter-eligible**, **New in 2.0** or **Challenge**. Starter-eligible specializations sort first, then A-Z.
- Each card shows abbreviation seal, name, description, unlock, and tags for **Starter**, **New in 2.0**, or **Challenge**.
- **Skip** (or closing the auto-opened chooser) leaves the specialization unset; you can still plan creatures and choose it later. Specs are not required to be starter-eligible for normal planning.
- Changing specialization prunes the pick order to perks of the new tree. If the Royal/Highborn Anointment cap would drop below your current selections, Atlas asks before trimming so you can cancel. Any specialization change is covered by Undo.

### Party and slot editor

The left rail lists the six party slots with sprites, legality indicators and fill state. Selecting a slot opens its editor:

1. **Creature / Fusion:** choose a primary creature or fusion partner. The fusion preview averages base stats (rounded down), shows the effective class and the fused trait inherited from the partner, and flags blockers. You can **Swap roles** (gear, gems and notes stay in the slot), clear the fusion or clear the creature (Artifact and Spell Gem plans stay). A partner's innate trait becomes the fused trait; self-fusion is blocked.
2. **Traits:** innate and fused trait cards are read-only here with material and trait text; Artifact trait and Nether trait rolls appear in the Extra traits card and jump to their editors. Non-stacking tags and missing text are shown.
3. **Artifact:** type, tier presets, post-50 extra upgrade, the single Artifact Trait Slot (tier 15), Artifact Spell Slot (tier 50), three Stat Slot sockets (tiers 3/10/35) and two Trick Slot sockets (tiers 5/25). The slot model reflects the data: one innate Artifact stat plus three socketable Stat Slots - there is no fourth socket. The Nether Slot unlocks at tier 50 plus the extra upgrade.
4. **Nether Stone:** enable the blueprint, plan rarity, up to three trait targets, up to three spell targets and extra Spell Gem slots. Notes are kept with the slot.
5. **Spell Gems:** Spell Gem slots (3 base, plus Spell Gem Slots trick materials and Nether slots), tier presets, spell picker with filters and recommendations, property selection with unlock tiers, duplicate and class-swap warnings. Spells of the creature's effective class are a clean match; off-class spells are saved and flagged in Checks rather than blocked.
6. **Notes:** per-slot notes live with the build and are included in exports/submission prefill where applicable.

### Paged pickers, target chips and Use next

Creature and fusion pickers are wide panels with a preview side sheet.

- **Search, filters and sorting:** search by name/trait/class/family/race; quick filters (for example unused in party, not already a fusion partner, valid for this slot); class, family and theme filters; sort by name or other criteria. Results are paged in batches starting at 48 rows (`48 of 1,362 results`).
- **Target slot chips:** when opening a creature or fusion picker, the top bar lists all six slots with status (`fused`, `needs partner`, `no primary`, `current`, `needs creature`). Click another target chip to switch which slot you are filling without closing the picker; the side preview updates live.
- **Fusion preview:** highlights effective class, averaged base stats, total stat delta, fused trait text, does-not-stack flags and preview warnings. Clicking a creature row seats it in the current slot; the `+` action adds it to a Fusion Board roster tray.
- **Use next:** picking with **Use next** applies the choice and advances to the next unfilled slot that needs that kind of pick (creature or fusion partner) in party order; if none remain, it confirms that no unfilled slots are left. This makes filling six slots fast.
- **Advisor picks:** when a picker is opened from the Advisor, a banner shows the Advisor's reason and recommended entries are marked. Picker choices stay Undo-able.

### Spell filters and recommended picks

Spell pickers (Spell Gems in the Workbench, Codex Spells tab, custom encounter enemy gems, and Optimize required/banned spell pickers) share one filter system:

- **Role:** damage, AoE, heal, buff, debuff, control, barrier, cleanse, dispel, resurrect, stats, minions, timeline, extra action, charges, arcane, kill.
- **Targeting:** all enemies, all allies, self, random enemy, random ally, dead ally/revive.
- **Coverage:** Exact, Approx, Unmodeled.
- **Source:** the spell's acquisition source kinds (Game/Wiki/Unknown-derived tags).
- **Charges:** Low (<=5), Mid (6-14), High (>=15).
- **Other:** New in 2.0, Low charges, Auto-cast only, Ultimate.
- Options OR within a group and AND across groups; a count badge shows active filters and unknown stale URL options are ignored. Recommended picks surface Advisor-backed suggestions where the picker config supports them.

### Fusion Board

![Fusion Board](screenshots/fusion-board.png)

Open **Fusion Board** from the Workbench header or more-actions menu. It is a draft workspace over your current party:

- The board shows six slot-anchored pairs (Primary + Fusion partner). Empty slots are legal; filled pairs show the preview deltas, effective class and warnings.
- **Creature library:** search by name, trait, class, family or race; filter by class, family, theme and draft usage (unused/in-plan); sort. Library rows seat into the focused seat; the `+` button adds tokens to the **Roster tray** (up to 12 tokens, duplicates grouped with counts).
- **Roster tray:** click **Pair in order** to place roster tokens into empty/focused seats. Order mode chooses **Primaries first** (all primaries then partners) or **Pair by pair**. Individual tokens can be removed or the tray cleared; pairing keeps tokens in the tray for reuse.
- **Seat editing:** click a seat to focus it, then click another seat to move/swap seats. Swap pair roles, clear a pair, reset the draft to the current party, and use board Undo/Redo (up to 30 draft steps). The notice line reports every move, swap or warning with an inline swap action where relevant.
- **Library preview / seat context:** selecting a seat and clicking a library row seats that creature directly; the board validates self-fusion, duplicate roles and overwrite conflicts as you go.
- **Apply:** **Apply** is enabled only when there is at least one change and no blocking issue. If applying would overwrite existing gear-bearing/creature seats, the board shows an overwrite summary and asks for confirmation. Applying writes one atomic build change (one Undo step) and closes the board; warnings are reported in the toast.
- On phones/narrow tablets the board becomes a three-step flow (**Roster -> Pair -> Review**) in a bottom sheet.

### Team & rules

Team & rules has a sticky section nav (Specialization, Perks, Anointments, Relics, Cards, Guilds, Notes) and issue counts per section.

- **Perks & ordered picks:** the selected specialization's perks are listed with rank controls, costs and point totals. Ranked perks are ordered by your **pick order**; use the up/down buttons or drag the handle to reorder (these are Undo steps). Setting a rank to 0 removes the perk from the pick order. Ascension perks and ascending all specializations are handled explicitly.
- **Anointments:** add with **+Anoint**, pick from eligible perks, and manage caps (including Royal/Highborn rules). Ineligible, duplicate and over-cap Anointments are flagged with a **Trim** bulk action.
- **Relics:** add a Relic plan, choose the Relic, bearer and rank (Piety unlock/upgrade costs shown). One Relic per creature; missing bearers and duplicates are flagged. Locked ranks are listed separately.
- **Cards:** pick card sets and tier targets; card copies/costs are shown.
- **Guilds:** set Guild targets and ranks. Guild bonuses are modeled only when the simulator's Guild baseline is enabled.
- **Notes:** general build notes live on the build and appear in Playbook/export/notes sections.

### Checks

The Checks rail filters validation issues by severity (error/warning/info) and scope, anchors to the exact slot field, and offers safe **quick fixes** where unambiguous (for example remove duplicate gem properties, clear an illegal fusion, trim Anointments, set a required artifact tier/upgrade). Section-aware jumps open the right editor section. Opening Team & rules keeps Checks usable from the rail; errors and warnings never block local editing, only the specific action that needs them (for example submission or Save & Compare validation).

### Advisor

The **Advisor** rail collects three kinds of advice without pretending they are equally certain:

- **Rules (`rules`)** - deterministic legality/plan problems and fixes.
- **Heuristics (`heuristic`)** - suggestions such as missing perks/gear or role gaps; they are advice, never errors.
- **Measured (`measured`)** - next steps computed from your latest Numbers/Optimize result for this build (red flags such as timeouts, low survivability, low modeled coverage). Measured items are marked **Stale** when the build changes and can be re-evaluated by rerunning Numbers/Optimize.

Items are ordered **Fix -> Improve -> Verify** and grouped/filterable by scope (all/team/active slot) and confidence. You can hide heuristics, show modeled-only, apply safe additive/repair fixes (with Undo), navigate to a slot/team/coverage/optimizer/numbers, hand off to a picker preloaded with the Advisor reason, or dismiss an item until its evidence changes. **Show dismissed** restores dismissed items. The header chip shows active item count.

### Slot tools and Maximize

- **Slot tools** (in the slot bar): previous/next slot, copy slot to a session clipboard, paste slot, and a **Slot tools** menu with **Duplicate to target**, **Move to target**, **Swap with target**, **Copy gear to target**, **Swap gear with target**, **Apply artifact to empty slots**, and **Clear gear** / **Clear slot**. Target-slot controls are explicit; every action is Undo-able.
- **Maximize** menu groups one target at a time: **Max non-Ascension perks**, **Max all perks (include Ascension)**, **Max Relic ranks**, **Max card set targets**, **Max guild targets**, **Max Artifact tiers**, **Max Artifact tiers + extra upgrade**, **Max Spell Gem tiers**, **Max Nether extra Spell Gem slots**, **Set Nether rarity estimates** and **Trim invalid/extra Anointments**. Each option shows availability, action count, modeled cost chips (perk points, Piety, Brimstone) and disabled reasons. Actions that replace or raise existing content ask for confirmation; **Apply** runs the action and offers Undo. There is deliberately no "max everything" button.

### Mobile Workbench

Below tablet width the Workbench switches to a quick bar (**Slots / Team / Sources / Checks**) and a slot sheet. The Advisor is available from the checks/advisor rail and header menu. Panels that do not apply are hidden rather than shown empty: with Team & rules selected, or with an empty slot, the Sources panel is hidden. Autosave, Undo/Redo and share/import work the same as desktop.

---

## Numbers: deterministic simulator

Numbers evaluates the current build in the chosen scenario. The top strip is compact by default: the resolved scenario summary button, turn count and gear mode, a **Settings** expander, and **Compare in this scenario**.

### Scenario picker

Clicking the resolved scenario opens the picker with four tabs:

- **Quick presets:** **Training Dummy** (default), legacy realm preset (six averaged synthetic enemies) and legacy benchmark boss preset (averaged boss with benchmark boss multipliers: 25x HP, 1.25x Attack/Intelligence, 1.15x Defense, 0.9x Speed).
- **Scenario library:** searchable/filterable 708 scenarios by category (Realm, Story, Nether, Gate of the Gods, Rodian Masters, False Gods), plus Gate god/realm and difficulty filters. Profile-only entries (Story 21, Nether 105, False God 10) are readable with their documented notes but locked from simulation; selecting one falls back to the Training Dummy with a warning. The library shows readiness/confidence badges, realm/god metadata and unmodeled notes.
- **Custom encounter:** build up to 10 waves x 6 enemies per wave. Each enemy takes a real creature, optional fusion partner, level override, **Boss** flag (applies benchmark boss multipliers), up to 6 extra traits and up to 6 Spell Gems (tier 1-15, up to 3 properties each) using the shared spell filter picker. Limits are sanitized and clamped on load.
- **Library notes** explain scenario sources and readiness.

Realm Depth in settings is metadata/availability only: it shows an **Above selected RD** warning badge for scenarios deeper than the entered value but never filters scenarios or scales enemy level. Level, enemy-level override, turns (1-20), gear assumed (benchmark tier 25 / gem 10 / relic 25 vs max tier 50+ / gem 15 / relic 100), Training Dummy HP/Defense overrides and baselines (Guild bonuses, maxed Mastery, Knowledge rank C, optimal Personality) live in **Settings**. Settings persist under `atlas.sim.options.v2`; v1 settings are migrated.

### Results

- For **clear-focused scenarios** (legacy presets, scenario library, custom encounters) the headline tiles show **Damage to clear**, **Turns to clear** (or "Not cleared in horizon"), waves cleared, enemy HP left and team HP remaining. For the **Training Dummy** they show expected **Damage**, **Time to kill**, survivability, consistency and speed.
- **Consistency** compares the expected damage with the worst-case/minimum bound (floor vs expected). Best/worst bounds force random procs on/off with the same action policy.
- **Modeled effects** and the expandable **Coverage & unmodeled effects** panel show clause counts and percentages for Exact / Approx / Unmodeled plus every active modeled/unmodeled entry. **Enemy coverage & gaps** is separate and never mixed into player coverage. Unmodeled effects are listed, never guessed.
- **Advisor - measured next steps** shows measured red flags from this run (for example low coverage, failed clears or enemy pressure) with priority, benchmark context and a link to open Advisor in Edit. It runs no extra simulations.
- **Plan checks** appear when the build has validation issues.
- Further panels: party stats, speed/action order, damage by source, per-turn table/chart, enemy table (class, level, traits, Spell Gems, HP left), modeled formulas & assumptions, and the simulated turn log.
- **Compare in this scenario** opens Compare with this scenario included first plus the built-in Training Dummy and enemy attack benchmark, copying your current simulator settings into a scenario set.

---

## Optimize

![Optimize](screenshots/optimize.png)

Optimize searches locally inside a Web Worker for better legal fusions, party order, traits, Spell Gems, Artifacts, Relics, perks, cards, Anointments, Guilds and specializations under your rules. Nothing is added to Saved builds until **Save copy** or **Save & Compare**.

### Run bar and search

- The compact run bar shows the target build, specialization mode, run/cancel controls and progress with phase text. **Run optimizer** starts a full search (the legacy time-budget option is ignored); **Cancel search** stops safely and leaves existing results. Progress and status are announced.
- **Goal presets:** Balanced, Max damage, Safe, Budget and Control, plus custom per-objective weights (dummy damage, TTK, survivability, consistency, speed, acquisition cost, enemy control). Budget sets soft cost and hard RD filters by default.
- **Dual benchmarks:** every candidate is scored on a deterministic **Training Dummy benchmark** (damage, time-to-kill, Speed score, consistency) and an **Enemy attack benchmark** (real creatures from the current snapshot at the 75th offensive-stat percentile, with real class damage spells; survivability, control, reliability, enemy clear/HP left). Coverage is reported separately and never scored. The chosen scenario remains for Compare/display.

### Pools, moves, locks and rules

- **Pools (What may search):** all 1,362 creatures, current build, party families, party classes, four origins (Godspawn, Exotic, Guild, Special), 14 tag-driven archetype pools (Dodge, On-dodge, Confusion & Chaos, Control, Crit, Buffs/Support, Healing/Leech, Minions, Barrier, Reflect/Counter, Stat Steal, Extra Actions, Timeline, Resurrect), five status themes, general pools, and a searchable **Custom pool** checklist.
- **Moves:** roster, fusions, order, traits, gems, artifacts, relics, perks, cards. Duplicate species are allowed across the party and fusion slots; self-fusion is blocked. A fusion-partner pool selector chooses whether partners come from the same pool, any creature, or only the current roster.
- **Fusion policy:** **Any** (pure score), **Prefer fusions** (default: small bonus for fused filled slots and preserved existing pairs), **Require all slots fused** (hard gate when feasible, best-effort with warning if impossible) and **Preserve existing fusions** (keeps every current non-null pair).
- **Gear replacement policy:** **Optimize freely**, **Upgrade existing**, or **Keep existing** (preserves existing low-tier gear when kept).
- **Locks & rules:** per-slot locks; required and banned creatures, traits, spells, Artifact types, Relics, cards, Guilds, perks and archetypes; specialization scope (lock/any/allowed list); partner pool scope; acquisition constraints (**hard max RD** and/or **soft cost**, optional max cost); other constraints.
- **Stage preset & gear caps:** pick an Atlas stage (**early**, **mid**, **late**, **gate**, **endgame**) to apply its advisory planning envelope (artifact/gem tiers, Relic/card/Nether/Guild/Anointment/Ascension allowances, candidate RD bound), optionally merged with explicit gear caps. Active caps and reasons appear in results; **Clear explicit gear caps** resets overrides. Opening Optimize from a Guide or Upgrade pre-fills the corresponding stage preset.
- **Config presets:** save/load/delete named presets locally, reset config, and **Save settings globally** explicitly. Results and pins auto-restore per build; **Clear saved results & pins** is separate.

### Results

- Ranked alternatives with **Pareto** markers, **Pin candidate** / pinned list, inspected candidate selection, **Why it wins** change summary, resulting party, dual benchmark tiles, weighted score/coverage/acquisition/fusion summaries, coverage details and **Details** (score math, per-effect contribution, clause coverage, assumptions, sources, optimizer notes, searched/not-searched fields, turn logs).
- **Optimized vs made build:** choose a Saved/Shared/approved build (or the original snapshot) and see raw dummy + enemy benchmark metrics side by side. These are raw comparisons; optimizer weights are never applied to the made build. Deltas are made build relative to optimized copy.
- **Save copy** saves the result as a new build and stays on Optimize, showing a snapshot-settings notice.
- **Export JSON** downloads the optimized result.
- **Save & Compare** saves a copy, then opens Compare with the optimized copy and chosen made build embedded as share codes under the snapshot settings.
- Changing settings after a run marks older results stale until you run again or reload; saved results never silently mix settings.

---

## Compare

![Compare](screenshots/compare.png)

Compare puts up to **3 builds** side by side across up to **4 benchmark scenarios**. Open `#/compare` for the global tray or `#/build/<id>/compare` scoped to a build; picks persist per scope in `sessionStorage` and in the URL (`?b=...`).

### Picking builds

- Pick from **Saved builds** or **Shared builds** tabs with search and specialization filters. Every slot in the compare tray (including slot 1/starting build) can be **Swap**ped or **Remove**d.
- **Auto-fill** starts from the current build or a clean Shared anchor and fills with relevant Shared builds: matching specialization, shared creatures/traits, tags, stage/tested RD and higher modeled coverage are preferred. Experimental entries are skipped while any clean Shared build exists. It never includes both a saved build and its Shared origin. With no Shared builds it fills from recent Saved builds.
- Removing the starting build on a build-scoped Compare routes to global Compare and offers **Undo**.
- Picker diagnostics appear for missing, duplicate, malformed or over-limit picks; link issues are recoverable.

### Scenario set

- The **Benchmark scenarios** panel shows the current scenario set. It starts in **Auto** mode and can be edited into a custom set (or re-picked with **Auto-pick**). Built-ins are Training Dummy, Enemy attack benchmark and Current scenario; library picks search by name, realm, god or race and filter by category. Gate proxy picks include difficulty.
- Limit is 4 scenarios. Auto suggestions are deterministic and explain **Why chosen** (for example stage/RD triggers selecting a matching realm pack or Gate of the Gods proxy); auto-picked scenarios use documented fixed levels (Gate: fixed Ally Lv 100 + difficulty enemy table; realm/master: base level) and ignore base enemy level overrides.
- Scenario picks persist per scope and are encoded in share links as `set=...`.

### Reports and controls

- **At a glance:** scenario overview matrix across all picked scenarios with verdicts, plus a **Differences only** toggle that hides rows equal to the starting build. Metrics include damage, turns to kill/clear, survivability, deaths, consistency, speed/order and coverage. **Best** marks the unique best value; **Best - tied** means the best value is shared and is never counted as a lead. **Pareto** / **Dominated** compare focus outcome metrics across scenarios; no opaque single score breaks ties.
- **Per-scenario tabs and panels:** each picked scenario has a result tab with focus metric rows (outcome, quality and info grades with definitions), **Rationale**, **Mechanisms** (debuff/status/trigger/dodge/crit/resurrection/minion counters - informational only, not scored), **Metric definitions**, enemy coverage, damage by source, and per-turn detail.
- **Next upgrades** lists per build: **P0 missing plan items**, the **lowest/losing focus metrics** in the picked scenarios, and links - for saved builds, **Optimize - Upgrade existing**, **Playbook**, **Edit** and the top static Advisor items; for Shared/embedded builds, **Save a copy** first unlocks those actions.
- **Party & fusions**, **Team & plan**, **Turn detail & party order**, **Differences vs starting build**, and **Coverage & assumptions** panels compare the underlying builds. Coverage caution appears when modeled coverage differs between builds; coverage is diagnostic and never part of verdicts.
- **Fairness & provenance** chips show credits, stages, tested RD, partial parties, identical plan fingerprints, experimental flags, provenance links and other caveats. Shared builds follow the submitted plan; blank optional pieces lower coverage instead of being invented.
- **Mobile** stacks the tables into metric cards.
- **Share** builds a link. By default only Shared builds (`b=...`) and the settings snapshot (`s=...`) are included; saved builds are omitted unless **Include saved builds as share codes** is enabled (embeds `sc=` copies and keys them as `mine:embed_N`). The scenario set travels as `set=...`. Links with malformed or unavailable entries show diagnostics and recovery suggestions.
- **Export** menu: **Copy Markdown**, **Export CSV**, and **Print / PDF** (expands details for printing). A compact print header records the scenarios, settings, data snapshot and date.

---

## Playbook

![Playbook](screenshots/playbook.png)

Playbook is a configurable printable A4 / US Letter document generated from the build. The default preset is **Full** (separate slot pages, full team rules, full source claim cards with URLs, full assumptions appendix and turn log); **Compact** produces a field-ready checklist. A **More options** drawer controls layout and content.

### Sections (print order, live page counts)

1. **Summary & legality** - cover, badges, legality, pilot notes, provenance and contents with page numbers (on by default).
2. **Party & team at a glance** - sprite strip, totals, party table and team targets (on).
3. **Party slots** - compact checklist cards in Compact; full per-slot loadout pages in Full (on).
4. **Team rules** - selected perks (in pick order), Anointments, Relics, cards and Guild targets (on).
5. **Acquisition route** - phased checklist rows with check-offs and phase progress (on).
6. **Shopping list** - aggregated quantities, costs and sources by category (on).
7. **Sources & evidence** - citation index in Compact or full source claim cards with URLs in Full (on).
8. **Author commentary & macros** - strategy, opening/turn order, macros, stat priorities, matchups, weaknesses, gate notes, mandatory pieces, Anointment/Relic notes, revision notes and content notes (on).
9. **Build notes & optimizer record** - local notes and optimizer record (off by default).
10. **Pilot notes** - shared setup/weakness/gate notes plus inline editing of build notes (off).
11. **Simulator summary** - full-horizon Numbers summary, settings strip, coverage, assumptions and optional turn log (off).

Drag or use the list controls to change section order; the live count shows pages per preset. You can save section settings globally and optionally override them per build (**Use global default** clears the override). Check-offs are private to the device/browser and persist locally. **Reset check-offs** asks for confirmation and offers **Undo**.

### Options drawer

Paper size (A4 / US Letter), margins (12 mm standard / 9 mm narrow), print colour (colour / ink-friendly), assumption depth (summary / full / none), slot detail (compact / full), coverage detail (brief / full), sources mode (off / index / full), simulator summary turn log, **Print current ticks** (off by default so printed boxes stay blank for paper tracking), hide completed rows on screen, and per-build override vs global defaults.

### Export, snapshot and attribution

- The export menu offers **Print**, **Share** (link/code), **Markdown copy** (preview + download `.playbook.md`), standalone **HTML** (`.playbook.html`, includes embedded CSS and page settings), build JSON (`.atlas.json`) and optionally includes Playbook config in the JSON export (`include config` option).
- Printing/sharing/exporting captures a snapshot of the build, config and identity. Changing config or the build marks the snapshot stale with an explicit **Refresh from build** control. The sheet shows the capture time, snapshot source, data snapshot, page counts and numbered pages.
- The sheet's colophon shows attribution: Shared build/Edited badges, "Reviewed & approved by ..." details when shared, Atlas curated guide/stage attribution for guide copies, locally edited notes, submitter credit and optional Source/Planner links.
- Pager controls (previous/next, jump to page/section) work in preview; print and export render all pages.
- Mobile/touch: pager and section jump remain available; the sheet scales to fit.

---

## Atlas builds

![Atlas guide](screenshots/guide.png)

Atlas builds are curated Atlas build guides stored in `data/guides/*.json` and compiled to `public/data/atlasGuides.json`. They are an editorial library, separate from owner-approved Shared builds and not published in that library. See [ATLAS_GUIDES.md](ATLAS_GUIDES.md) for all 12 guides, policy, schema and contribution steps.

- **Home tab:** browse 12 guides with search and filters (specialization, stage, difficulty, tag). Each row shows specialization, tags, difficulty, evidence label, known-gap count, updated date and mini stage stepper.
- **Guide page (`#/guides/<slug>/<stage>`):** canonical stage stepper (**Early -> Mid -> Late -> Gate -> Endgame**), stage overview (headline, summary, goals, changes, tips, upgrade priorities), effective commentary (stage overrides guide), evidence panel (verification, engine support, snapshot/dataVersion, summary, optimizer metrics, simulator scenarios cleared/failed and notes), and known model gaps. A previous/next stage link and an upgrade summary from the previous stage appear when available. Unknown stage names fall back to the first stage with a notice.
- **Actions:** **Save stage** (stays on the guide, remembers the saved copy), **Save & open Edit**, **Save & open Numbers**, **Save & open Playbook**, **Optimize this stage** (saves a copy and opens Optimize with that stage's planning-envelope preset), and **Upgrade my build** (choose a saved build; opens Upgrade against this stage). Copies saved from a guide carry `originGuideId` / `originStageId`; locally edited copies keep attribution as edited.
- **Acquisition route and shopping list** for the stage are shown on the guide page, using the same evidence/source system as Playbook.

### Upgrade tab

![Upgrade](screenshots/upgrade.png)

The **Upgrade** workspace tab derives a plan from your current build to a target snapshot - an Atlas guide stage (guide + stage selectors) or any saved/Shared build - and applies it safely.

- **Target:** choose an Atlas guide and stage, or another saved/Shared build. A previous guide origin and next stage link appear when known; query params `?guide=<slug>&stage=<stage>` and per-build persisted target selection restore your last target. A notice explains when a default was auto-selected.
- **Plan:** actions are semantic diffs grouped by category (specialization, creature, fusion, Artifact type/tier/extra/stat/trick/trait/spell, Gem spell/tier/property/slots, Nether, perk ranks/order, Anointment, Relic, card, Guild, ascension). Each action shows from -> to, modeled costs (Brimstone, Piety, perk points, card copies, guild ranks, estimated Nether rarity) and unmodeled cost notes (for example currencies or items the model does not price). Totals and destructive/downgrade counts appear in the cost strip.
- **Prerequisites and selection:** selecting an action auto-selects its prerequisites (shown with a marker); unchecking a prerequisite cascades to dependents. Use **Select all** / **Clear** or per-row checkboxes and category groups. On-target builds show **Already on target**; a build matching the target stage has no actions.
- **Apply / Save as copy:** **Apply selected** and **Apply all** validate the preview; actions that are destructive (replace/remove existing content or change identity) or downgrade require confirmation. Applying preserves the current build's id, name, createdAt, user notes and slot ids, writes one Undo step and shows an **Undo** action. Partial application leaves attribution as locally edited; an exact match stamps the target's Atlas guide/stage or Shared origin. **Save as new copy** applies the selection into a new saved build with a unique name (stays on Upgrade or opens Optimize), leaving the original untouched. Validation errors block apply and are listed.
- **Current state:** the selected target snapshot is separate from your build; editing the build marks the plan's fingerprints changed and recomputes. Use header **Undo** or the notice Undo to revert an apply.

---

## Codex

![Codex](screenshots/codex.png)

A single-bar searchable browser with 10 tabs:

| Tab | Entries |
| --- | --- |
| Creatures | 1,362 |
| Traits | 1,780 |
| Spells | 747 |
| Artifacts (Artifact properties) | 64 (62 materials + 2 slot descriptors) |
| Gem properties | 28 |
| Relics | 31 |
| Specializations | 43 |
| Perks | 661 |
| Cards | 155 (465 tier effects) |
| Reference | 324 rows in 9 tables (30 gods/realms, 31 Avatars, 5 guilds, 10 False Gods, 38 statuses, 27 minions, 67 realm properties, 16 Nemesis modifiers, 100 Favor ranks) |

- Shared search/filter state updates the URL so entries and tabs are deep-linkable. Each tab has relevant sorts (for example creatures: name, family, relevance; spells: name plus spell facets and sort), class/family/category filters, quick filters and facets. Creature filter includes an A-Z jump rail; traits filter includes does-not-stack and Artifact-trait-slot facets.
- **Views:** All, Favorites and Recents (per tab, stored locally; up to 24 recent entries). Toggle favorites from lists/details; recents preserve visit order. Codex uses one fixed compact density. Catalog tabs paginate at 30 per page with previous/next and page ranges; Reference uses nine stacked tables with a sticky jump nav.
- **Detail sheet:** full text/source/evidence sections, stats, acquisition claims, cross-links (trait owners, materials, spells, relics, cards), and source badges. Game-text vs wiki text confidence is shown explicitly; Unknown stays Unknown.
- **Artifact tab** groups the 64 entries as artifact property materials plus slot descriptors; **Gem properties** shows the 28 jewel properties with Favor Rank 4 / 1 Emblem acquisition.
- Reference table search matches names, cells and notes across all nine sections.

---

## Data & sources

![Data ledger](screenshots/data.png)

The Data page is the in-app ledger for the committed snapshot:

- Coverage summary: **99.5% sourced** across **7,317 indexed records** - 235 Game only / 5,868 Wiki only / 1,180 Game + Wiki / 34 Unknown. Tabs/cards show creature stats (1,362 / 1,362), new-in-2.0 counts, ruleset (2.0 only), game build `20548371`, 708 scenarios with readiness split (272 data-backed / 300 proxy / 136 profile-only), 4,055 planner text matches and Shared builds count.
- **Source labels** legend: **Game** (installed 2.0 game files), **Wiki** (Siralim Wiki), **Game + Wiki**, and explicit **Unknown**. Unknown is never treated as sourced.
- **Coverage by record type** table with mutually exclusive counts and sourced percentage per catalog.
- **Remaining limits in the snapshot:** 9 tracked gaps generated from `meta.json` (listed in [DATA.md](DATA.md)).
- **Shared builds** ledger: policy text, approved count, generated timestamp, and notes that pending/unapproved/private submissions are never published.
- **Snapshot ledger:** snapshot notes, in-game string table counts (source CSVs and entry counts), captured timestamps and rebuild details. Everything is read from committed JSON; no claim is fetched live.
- Online/offline: the Data page and all shards load locally and are precached for offline use.

---

## Submit

The Submit page prepares a public submission packet for **Shared builds**. The public library starts empty; only records approved by the site owner via the local CLI enter it. Full schema and limits: [../SUBMISSIONS.md](../SUBMISSIONS.md).

1. Choose the source build: a Saved build, or paste an Atlas `SA1...` code / `#/import/SA1...` link / exported JSON. External planner links are not decoded; they belong only in the optional provenance fields.
2. Fill public metadata: **title** (3-70), **public credit name** (2-60), **tested era/stage** (`story` RD 1-64, `post-story` RD 65+, `gotg` RD 240+, `guilds` RD 415+), optional **tested Realm Depth** (1-600), up to **4 unique tags** from the fixed 15-tag vocabulary, **summary** (20-160) and **strategy & game plan** (80-4000, required).
3. Optional author commentary fields (each 1 to its limit; combined with strategy and content warnings <= 12,000 characters): **turn order** (1200), **macros** (1200), **stat priorities** (800), **matchups** (800), **weakness** (600), **when to use** (500), **gate / requirements** (800), **mandatory pieces** (800), **anointment notes** (800), **relic notes** (800), **changelog** (400). **Content warnings** allow up to 10 lines, each up to 200 characters. **Per-slot commentary** up to 500 characters per slot is stored in the build slot notes.
4. Optional provenance: `plannerUrl` (must be `https://berated-bert.github.io/siralim-planner/...` at approval) and `sourceUrl` (public https post/video/guide), both max 500 chars. Optional `experimental` flag.
5. **Preflight:** checks legality, 0 errors (warnings allowed and reported), and party completeness. Partial parties of **1-6 creatures** are allowed; fixed six-slot arrays keep empty slots **pristine** (no gear, gems, Nether, fusion, artifact trait or notes), and Relic bearers must point at filled slots. `preflight.creatures` equals the number of resolving creatures. All public text must be plain text (no HTML/script, control characters or email addresses); packet max 128 KB.
6. **Preview and submit:** preview shows public commentary, slot notes, legality, packet JSON and a checks list. **Build packet** (format v2) saves a local receipt, copies the packet JSON to the clipboard and opens the GitHub issue form (`.github/ISSUE_TEMPLATE/submit-build.yml`). You need a GitHub account to sign in and create the public issue; paste the packet into **Submission packet (JSON)**. Paste the created issue URL back into the receipt if you want the receipt linked.
7. **Receipts:** stored locally under `siralim-atlas.submissions.v1` (max 100). Status starts **In review** and flips to **Approved** when the loaded Shared builds shard contains a matching `submissionId`. Draft metadata is kept locally in `siralim-atlas.submit-draft.v1` (no build payload or private fields). Nothing is published automatically; there is no backend or live polling.

Design and review rules, plain-text restrictions, owner CLI and PR flow are in [../SUBMISSIONS.md](../SUBMISSIONS.md).

---

## Tutorial

![Tutorial page](screenshots/tutorial.png)

Open the in-app Tutorial at `https://irulansb.github.io/siralim-atlas/#/tutorial` (or via the Tutorial link in the docs/README). The page contains:

- The **Feature Tour** highlight video (~4:30) and the **Full Tutorial** (~12:50), hosted with 720p/1080p cuts under `public/media/tutorial/`, plus WebVTT/SRT captions, transcript, posters and a preview GIF.
- Chapter links/timestamps, keyboard-accessible controls, poster-backed HTML5 video with soft WebVTT captions and burned-in captions; no voice track (music + captions).
- Resource links for the active cut: 1080p/720p MP4, WebVTT, SRT, poster, Markdown transcript and preview GIF. Deep links support `?cut=highlight`, `?cut=full` and `?chapter=<id>`.
- A five-step quick start, eight feature cards and links to the live app sections shown in the chapters.

Video files are not precached by the PWA (only the app shell, data and on-demand sprites are), so playback needs a connection or browser cache. GitHub README cannot embed MP4 directly; the README links the tutorial poster to the live page and GitHub Releases carries downloadable cuts. Asset names, chapters and production notes: [TUTORIAL.md](TUTORIAL.md).

---

## Offline PWA, import/export and local data

- **Installable PWA:** manifest with shortcuts to Builds, Codex and Data. The service worker precaches the app shell and all `public/data/*.json` shards (around 8 MB per-file limit; data shards are included), and caches sprites on demand with a CacheFirst runtime cache (up to 2,500 entries, 30 days). Tutorial media, social images and the 404 page are excluded from install-time precache. First load needs a connection; after that the app, Codex, Numbers, Optimize, Compare and Playbook work offline.
- **Saved builds** live only in this browser's `localStorage` (`siralim-atlas.builds.v1`), with debounced saves flushed on page hide/unload. There is no account, server sync or automatic transfer between devices. Use Share (`SA1...` code/link) or Export JSON, then import on the other device.
- **Undo/Redo** is per build and in-memory plus persisted alongside the library state; reloading may reset in-memory undo history while saved build content remains. Undo/Redo never revives a deleted build.
- **Delete** is permanent after confirmation: deleting removes the build and its pending save, flushes storage immediately so a reload cannot restore it, and cannot be undone. Export or duplicate first.
- **Storage unavailable/private mode:** the app still works in memory for the session; save status shows the error and offers JSON export. Playbook check-offs and simulator/optimizer configs may also fall back safely if storage is blocked.
- **Share/import formats:** Atlas share URL (`.../#/import/SA1...`), raw `SA1...` code, and `.atlas.json` build export (including optional Playbook config in JSON exports). Legacy retired-library copies are migrated by stripping the dead origin and generated note.
- **No tracking, no accounts:** no analytics, advertising, backend APIs, hidden admin auth or live polling. Proxy/planner/source URLs are opened only as external links when you click them; Playbook exports are generated locally.
- **Data freshness:** every shard is versioned by snapshot date; rebuild with `npm run data` after refreshing snapshots (see [DATA.md](DATA.md)).
