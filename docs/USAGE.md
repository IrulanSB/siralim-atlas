# Using Siralim Atlas

This guide walks through every page and flow in **v2.1.0** (Obsidian Codex) for the current snapshot (2026-12-19, Siralim Ultimate 2.0 only). For formulas and limits see [SIMULATOR.md](SIMULATOR.md); for data provenance see [DATA.md](DATA.md); for Atlas build guides see [ATLAS_GUIDES.md](ATLAS_GUIDES.md); for submitting a build see [../SUBMISSIONS.md](../SUBMISSIONS.md).

Live app: https://irulansb.github.io/siralim-atlas/

## Screenshot gallery

The repository keeps documentation screenshots in `docs/screenshots/`.

| | |
| --- | --- |
| ![Home library](screenshots/home.png) **Home** - Saved cards, Atlas builds tab and Obsidian Codex shell | ![Workbench](screenshots/workbench.png) **Workbench** - Edit slot 01, party rail and Advisor/Checks/Sources strip |
| ![Fusion Board](screenshots/fusion-board.png) **Fusion Board** - trait-first three-zone board, shelf and fused trait preview | ![Optimize](screenshots/optimize.png) **Optimize** - Safe + Efreet family search, benchmark tiles and resulting party |
| ![Compare](screenshots/compare.png) **Compare** - arena verdict board, scenario tabs, contenders and verdict | ![Playbook](screenshots/playbook.png) **Playbook** - Full 70-page chrome, pager and sheet |
| ![Atlas guide](screenshots/guide.png) **Atlas guide** - hero, party lineup, stage stepper and stage plan | ![Upgrade](screenshots/upgrade.png) **Upgrade** - target Late, target summary, cost tiles and actions |
| ![Codex](screenshots/codex.png) **Codex** - compact creature list with icons and trait previews | ![Data overview](screenshots/data.png) **Data** - Overview trust dashboard and coverage table |
| ![Tutorial](screenshots/tutorial.png) **Tutorial** - cut switcher, poster player, chapters and quick start | ![Mobile home](screenshots/mobile-home.png) **Mobile** - 390×844 Saved cards and bottom navigation |

## Routes

| Route | Page |
| --- | --- |
| `#/` | Home: Saved builds, Shared builds (when any are approved) and Atlas builds tabs |
| `#/?tab=guides`, `#/?tab=shared`, `#/?shared=<slug>` | Deep links to a library tab or an approved Shared build detail |
| `#/guides/<slug>` and `#/guides/<slug>/<stage>` | Atlas guide page for a stage (`early`, `mid`, `late`, `gate`, `endgame`) |
| `#/build/<id>` | Workbench Edit |
| `#/build/<id>/fusion` | Full-screen Fusion Board (optional `?slot=1..6`) |
| `#/build/<id>/numbers` | Numbers simulator cockpit |
| `#/build/<id>/optimize` | Optimize search and results |
| `#/build/<id>/upgrade` | Upgrade plan (optional `?guide=<slug>&stage=<stage>`) |
| `#/build/<id>/playbook` | Playbook printer (legacy `/plan` and `/guide` routes redirect here) |
| `#/build/<id>/compare` and `#/compare` | Compare arena board, scoped to a build or global |
| `#/codex` | Codex browser |
| `#/data` | Data ledger (Overview and Data explorer tabs) |
| `#/submit` (optional `?build=<savedId>`) | Split-screen submission editor |
| `#/import/<SA1...>` | Auto-import a share link/code |
| `#/tutorial` | Simplified video-first Tutorial page |

---

## Shell, navigation, command palette and Settings

- **Top bar:** brand link, primary navigation (**Builds**, **Compare**, **Codex**, **Data**, **Submit**, **Tutorial**) with a sliding gold indicator, snapshot pill (`2.0 · build 20548371`), command palette button (`Ctrl K`) and Settings gear (`Ctrl+,`). On build routes the main top bar scrolls away while the compact 36px workspace bar (**Edit · Fusion · Numbers · Optimize · Upgrade · Playbook · Compare**) stays sticky with its own sliding active underline.
- **Route transitions and mobile navigation:** route pages enter with a short Obsidian rise transition; below phone width the primary nav becomes a fixed bottom bar (**Builds**, **Compare**, **Codex**, **Data**, **Tutorial**) with a sliding indicator. Reduced-motion preferences disable transitions and decorative motion; all static content remains visible.
- **Icons and status terms:** class, stat, status, resource, specialization, relic, minion, emblem and material icons are in-game PNGs from `public/sprites/icons/` rendered through `GameIcon`. Inline status names in trait/spell/effect text carry their status micro-icon (hover/focus animates subtly); trait/effect previews open on hover or keyboard focus in the Codex. Icons are decorative/identification assets; every text label remains readable without them.
- **Command palette (`Ctrl/⌘+K`):** opens from anywhere outside an open dialog. Search pages, saved builds, creatures, traits, spells, guides and actions; results are grouped with counts and highlight matches. `↑`/`↓` navigate, `Enter` opens, `Esc` closes, `Tab` stays in the search field. Actions include new build, export backup, open Settings and jumps to Codex/Data/Compare/Submit/Tutorial and saved builds/guides. Focus returns to the trigger on close.
- **Settings sheet (`Ctrl/⌘+,` or gear):** slides in from the right.
  - **Data backup:** shows saved build count, preference count and approximate local data size. **Export backup** downloads `siralim-atlas-backup-YYYY-MM-DD.json` containing all saved builds plus local app preferences under the `siralim-atlas.*`, `siralim.atlas.*` and `atlas.*` namespaces (service-worker caches, sessionStorage and secrets are excluded). **Import backup** validates the file, shows a preview (build/preference counts, export date, app version, build names) and warns that importing **replaces all local builds and preferences**; confirming replaces storage and reloads to Home. **Reset local data** asks for confirmation, clears saved builds and all app preferences on the device (cannot be undone) and reloads.
  - **App & updates:** Version (`2.1.0`), Data snapshot (`2026-12-19 · build 20548371`), Ruleset (`Siralim Ultimate 2.0`), and **Check for updates** / **App updates**, which asks the service worker registration to update and reports whether the offline cache is active, an update is installing, or the app is up to date.
- **Footer:** links to Tutorial, GitHub, Releases and Siralim Wiki, fan disclaimer, snapshot/build and "No accounts. No tracking." note.

---

## Home: Saved, Shared and Atlas builds

![Home library](screenshots/home.png)

The Home toolbar has **Saved builds** (count), **Shared builds** (only when at least one is approved) and **Atlas builds** (count) tabs, plus **Import**, **Submit** and **+ New build**. There is no tutorial banner.

- **Search and filters:** search applies to the active tab. A Filters popover shows the active count. Saved builds filter by specialization and legality and sort by recently updated or name. Shared builds filter by specialization and stage. Atlas builds filter by specialization, stage, difficulty and tag.
- **Saved layouts:** **Cards** is the default (spec seal, title, legality/slots/origin chips, six-tile party strip with gold fusion pins, metadata, actions); **Rows** is the compact single-line variant. The choice persists locally; phone widths stack cleanly.
- **Saved build actions:** **Open**, **Playbook**, **Numbers** and a **More** menu with **Submit for review**, **Share**, **Optimize**, **Upgrade plan**, **Compare**, **Duplicate**, **Export JSON** and **Delete**. Click the pencil (or double-click the title) to rename inline. Delete asks for confirmation, removes the build and saves the removal immediately and permanently (there is no undo for a deleted build - duplicate or export it first). Cards show legality/warnings, filled slots, Relic count, origin badges (`Atlas · <stage>` or `Shared · <author>`) and updated date.
- **Create blank build** creates a fresh local build and opens the Workbench with the specialization chooser.
- **Import build** opens a modal accepting an Atlas `SA1...` share code, an Atlas share link (`#/import/SA1...`) or exported JSON. Drag and drop an `.atlas.json` file or browse for one. `#/import/<code>` imports automatically; invalid input shows an inline error.
- **Share** opens a modal with a share URL and an `SA1...` code, each with Copy. Clipboard failures select the text for manual copying.
- **Shared builds:** entries show an **Approved build** badge, public credit ("Submitted by ..."), reviewer display name, review/approval dates, optional reviewer note, tags, stage, tested Realm Depth, provenance links when supplied and **Save a copy**. The detail view shows the full plan and **Save a copy**, **Save & open Edit**, **Save & open Numbers** and **Save & open Playbook**. Copies keep `originSharedId`; approval covers legality, clarity and credit review, not a guarantee of meta strength.
- **Atlas builds:** showcase cards with fanned endgame party sprites, Atlas-curated badge, difficulty, specialization seal, tags, one-line pitch, a five-node stage timeline (**Early → Mid → Late → Gate → Endgame** with target RD tooltips) linking straight to stages, evidence label and known-gap count, **View guide** and **Endgame** actions. Clicking a stage node opens that stage.
- **Legacy copies:** saved copies from the retired legacy library are migrated locally by stripping the dead origin and generated note while keeping the build data and user notes.

Shared builds always start empty in a fresh snapshot; only submissions reviewed and approved by the site owner ever enter `public/data/sharedBuilds.json`.

---

## Workbench: Edit

![Workbench](screenshots/workbench.png)

The workbench uses a single compact header bar (build back link, editable build name, specialization seal chip, workspace tabs, Undo/Redo, ink save sigil + save status, legality pill, Maximize, Share and More menu), a party rail, a strip with **Advisor**, **Checks** and **Sources** drawer buttons plus a `?` shortcuts button, and the active editor.

- **Undo / Redo:** covers every header and slot/gear change; `Ctrl/⌘+Z` undo, `Ctrl/⌘+Shift+Z` or `Ctrl+Y` redo outside text fields and dialogs. History keeps 50 snapshots per build; rapid edits to the same field within 500 ms coalesce. Tool actions, Advisor fixes, Maximize actions and Fusion Board assignments are explicit steps with Undo notices.
- **Save status:** the ink save sigil shows **Saving…**, then **Saved <time>**. Autosave is debounced and flushed on page hide, `beforeunload` and visibility change. If storage fails, status switches to **Save failed - export JSON**; clicking it downloads the build as an escape hatch.
- **Legality pill:** shows errors or **Legal** (and warning count); clicking opens the **Checks** drawer.
- **Workbench keyboard shortcuts:** `[` or `Alt+←` previous slot, `]` or `Alt+→` next slot, `Alt+C` copy gear, `Alt+V` paste gear, `Ctrl/⌘+Z` undo, `Ctrl/⌘+Shift+Z` / `Ctrl+Y` redo, `?` toggle the shortcuts panel. Shortcuts ignore text fields and open dialogs. The panel is also available from the `?` button and the More menu.

### Specialization chooser

When you start a blank build, the specialization chooser opens automatically (once per build per browser tab unless skipped). Open it any time from the spec chip or the More menu.

- **Showcase grid:** 43 specialization cards with in-game seals, name, tags (starter category, New in 2.0, Challenge), a short hook, perk count and category. Search by name, abbreviation, description, unlock text and claims; filter **All**, **Starter-eligible**, **New in 2.0** or **Challenge**.
- **Detail panel:** shows the selected spec's large seal, hook, description (expandable when long), key mechanics, perks (highlight preview plus **View all N perks** accordion) and rules notes, all 43 specs carry hooks.
- **Skip** (or closing the auto-opened chooser) leaves the specialization unset; you can still plan creatures and choose it later. Specs are not required to be starter-eligible for normal planning.
- Changing specialization prunes the pick order to perks of the new tree. If the Royal/Highborn Anointment cap would drop below current selections, Atlas asks before trimming so you can cancel. Any specialization change is covered by Undo.

### Party rail and drag reorder

The left rail lists the six party slots with sprites, fill state, fusion partner name, fused-trait chip and legality dot; onboarding buttons **Plan fusions →** and **Team & rules** sit at the top and bottom. Drag a slot card onto another to reorder the party (or use the grip); the active slot and Relic bearers follow their slots, and the reorder is one Undo step. Below tablet width the rail becomes a horizontal party strip.

### Slot editor: six-section flow

Selecting a slot opens its editor with a header (Slot NN / 06, creature name, class chip and slim toolbar) and six numbered sections:

1. **01 · Creature:** sprite hero, class/family/race, base stats with in-game stat icons and stat pip pops, full innate trait text with inline status terms, material, source chip and Sources link, Mastery trait accordion when present, **Change creature** and **Clear** (keeps Artifact/Spell Gem plans).
2. **02 · Fusion:** compact fusion result - primary and partner sprites, fusion sigil, effective class inherited from partner, partner's full fused trait text, material/source, averaged base stats note, **Edit in Fusion Board →** link and **Clear fusion**. Unfused slots show **Open Fusion Board →** (and a "Next: choose a fusion partner" nudge links to the same route with the slot focused).
3. **03 · Extra traits:** Artifact trait and Nether Stone trait rolls with full text, material, does-not-stack markers, Sources links and jump-to-editor actions.
4. **04 · Artifact:** forge-tier summary, Artifact type, tier presets, post-50 extra upgrade, Artifact Trait Slot (tier 15), Artifact Spell Slot (tier 50), three Stat Slot sockets (tiers 3/10/35), two Trick Slot sockets (tiers 5/25) and the Nether Stone blueprint (enable, rarity estimate, up to 3 trait targets, 3 spell targets, extra Spell Gem slots, notes). One innate Artifact stat plus three socketable Stat Slots - there is no fourth socket. Per-section Max controls and confirmations use the Maximize system.
5. **05 · Spell Gems:** base 3 slots plus extra slots, tier presets, spell picker, property selection with unlock tiers, duplicate/reset/max actions and off-class or duplicate warnings (off-class gems are saved and flagged in Checks, not blocked).
6. **06 · Notes:** per-slot notes kept with the build and included in exports/submission prefill.

### Slot toolbar, More and shortcuts

- **Slim slot toolbar:** **Previous slot**, `Slot NN / 06`, **Next slot**, **Copy gear**, **Paste gear** and **More**.
- **More menu:** Slot group (**Copy slot**, **Paste slot**, **Duplicate slot**, **Move to slot…**, **Swap with slot…**, **Clear slot**) and Gear group (**Copy gear to slot…**, **Swap gear**, **Apply artifact to empty slots**, **Reset gems**, **Clear gear**). Target operations open an explicit slot picker; every action is Undo-able.

### Pickers

Creature, fusion, item, spell and property pickers share the Obsidian picker:

- Unified search across names and full trait/effect text with match counts and highlighting; full unclamped trait text in rows and the preview panel.
- Wide panels with target-slot chips (`fused`, `needs partner`, `no primary`, `current`, `needs creature`) to switch target slot without closing; live fusion preview (effective class, averaged stats, stat deltas, fused trait text, non-stacking warnings).
- **Use next** applies the choice and advances to the next unfilled slot needing that pick; if none remain it confirms completion.
- Quick filters, class/family/theme facets, sort options, 48-row paging, favorites/recents where supported, spell filters (role, targeting, coverage, source, charges, other) with OR-within / AND-across counts, and Advisor-recommended picks/banner when opened from the Advisor.

### Fusion Board (route `/build/:id/fusion`)

![Fusion Board](screenshots/fusion-board.png)

Open from the **Fusion** workspace tab, a slot's **Edit in Fusion Board →** link, or the rail onboarding button. This is a full-screen, trait-first, live-autosaving board (no modal Apply step) laid out in three zones:

- **Party slots rail:** six slots with rune number, conflict marker, fused-trait chip, sprites/sigil, primary name and drag partner handle. Click a slot to focus it (kept in `?slot=1..6`); drag a slot's partner handle onto another slot to swap partners. Conflicts (self-fusion, missing primary, off-class gems, no-stack traits) are flagged.
- **Candidate browser (trait-first):** search **traits, creatures, classes** with automatic **Relevance** sorting while typing (with an `Auto` badge), highlighted match terms and full unclamped trait text with inline status icons; filters for Class, Family and Theme; sort by Relevance, Name A–Z, Total stats or Realm depth; **Recommended for Slot NN** shelf when not searching; creature rows show class/family/RD, innate trait name + full text and usage count, with **Fuse** / **Fused** buttons. Drag any candidate row onto a slot or use Fuse.
- **Fusion Preview panel:** primary and partner plates around the animated fusion sigil, effective class chip and rule, **Fused Trait** block (name, full text with status icons, material, source, does-not-stack marker), **Fused base stats** table (before → after → delta for Health/Attack/Intelligence/Defense/Speed and Total), conflict/shift lines, **Replay merge animation** button, live **Saved automatically** status, Undo availability, and **Clear fusion**.
- **Header:** title, pair count + **saved automatically** status, **Undo**; each assignment/clear/swap is one Undo step with an Undo toast. Changes are written live to the build (no confirmation), and narrow screens stack the zones.

### Team & rules

Sticky section nav (Specialization, Perks, Anointments, Relics, Cards, Guilds, Notes) with issue counts.

- **Perks & ordered picks:** perks for the selected spec with rank controls, costs, point totals; ranked perks follow pick order using up/down buttons or drag handles (Undo steps). Rank 0 removes the perk from order. Ascension perks / ascending all specs are explicit.
- **Anointments:** add with **+Anoint**, pick eligible perks, manage caps (Royal/Highborn rules), flag ineligible/duplicate/over-cap entries with a **Trim** action.
- **Relics:** add Relic plans, choose Relic, bearer and rank (Piety costs shown); one per creature, duplicates/missing bearers flagged, locked ranks listed separately.
- **Cards / Guilds:** card set tier targets with copies/costs; Guild targets/ranks modeled only when the Guild baseline is enabled.
- **Notes:** build notes appear in Playbook/exports/notes sections.

### Checks, Advisor and Sources drawers

The Advisor, Checks and Sources buttons on the strip open right-side slide-over drawers (backdrop, Esc or Close; focus returns to the trigger). Buttons show live counts/severity; each drawer keeps its content and quick actions.

- **Checks:** filters issues by severity and scope, anchors to the exact slot field and offers safe quick fixes where unambiguous (remove duplicate gem properties, clear illegal fusion, trim Anointments, set required artifact tier/upgrade). Section-aware jumps open the right section. Errors/warnings never block local editing, only specific actions (submission, Save & Compare).
- **Advisor:** three kinds of advice - **Rules** (deterministic legality/plan problems and fixes), **Heuristics** (suggestions such as missing perks/gear or role gaps; never errors) and **Measured** (next steps from the latest Numbers/Optimize result; marked **Stale** when the build changes). Items are ordered Fix → Improve → Verify, filterable by scope and confidence; hide heuristics/modeled-only, apply safe fixes with Undo, navigate to slot/team/coverage/optimizer/numbers, hand off to a picker preloaded with the reason, or dismiss until evidence changes (**Show dismissed** restores).
- **Sources:** collected source cards for the active slot or whole team, with focus on a specific trait/Artifact/Gem claim from the slot's Sources links.

### Maximize menu

**Maximize** groups one target at a time: **Max non-Ascension perks**, **Max all perks (include Ascension)**, **Max Relic ranks**, **Max card set targets**, **Max guild targets**, **Max Artifact tiers**, **Max Artifact tiers + extra upgrade**, **Max Spell Gem tiers**, **Max Nether extra Spell Gem slots**, **Set Nether rarity estimates** and **Trim invalid/extra Anointments** (optionally scoped to the active slot). Each shows availability, action count, modeled cost chips (perk points, Piety, Brimstone) and disabled reasons. Costly/destructive actions confirm with a summary and apply as one Undo step. There is deliberately no "max everything" button.

### Mobile Workbench

Below tablet width the party rail becomes a horizontal strip, the slot editor stacks vertically, and the Advisor/Checks/Sources drawers open as bottom sheets. Sources are hidden when not applicable; autosave, Undo/Redo, share/import and pickers work as on desktop.

---

## Numbers: deterministic simulator

Numbers evaluates the current build in the chosen scenario. The cockpit has a context strip, a Battle timeline panel, and tabbed detail panels (Breakdown, Replay, Log, Advisor, Coverage).

### Context strip and scenario picker

- **Scenario summary button** opens the picker. A source chip shows **Auto-picked**, **Manual** or **Linked** (handoff). Auto-picked is the default: a smart suggestion from build context (stage/RD/creatures/spec) with a **Why this scenario?** expander listing reasons. Manual/linked choices show **Auto-pick** to discard the choice and auto-select again. Choices persist per build so auto-pick never overrides a manual pick.
- **Scenario picker tabs:** **Quick presets** (Training Dummy default, legacy realm preset, legacy benchmark boss preset with boss multipliers 25x HP, 1.25x Atk/Int, 1.15x Def, 0.9x Speed), **Scenario library** (searchable/filterable 708 scenarios: Realm, Story, Nether, Gate of the Gods, Rodian Masters, False Gods; Gate god/realm/difficulty filters; readiness/confidence badges; profile-only entries are readable but blocked from simulation and fall back to the Training Dummy with a warning), **Custom encounter** (up to 10 waves × 6 enemies; per enemy creature, fusion, level override, Boss flag, up to 6 extra traits and 6 Spell Gems with shared spell picker; limits sanitized on load) and **Library notes**.
- **Strip meta and actions:** turns and gear mode, **Compare in this scenario** (opens Compare with this scenario first plus Dummy and Enemy attack, copying settings), **Settings** button, plan checks, and strip warnings for proxy/fallback scenarios.
- **Settings drawer:** Realm Depth (metadata/availability only with **Above selected RD** warning badge; never filters or scales), level, enemy-level override, turns (1-20), gear assumed (benchmark tier 25 / gem 10 / relic 25 vs max tier 50+ / gem 15 / relic 100), Training Dummy HP/Defense overrides and baselines (Guild bonuses, maxed Mastery, Knowledge rank C, optimal Personality). Settings persist under `atlas.sim.options.v2` (v1 migrated).

### Headline results

- **Clear-focused scenarios:** tiles show **Damage to clear**, **Turns to clear** (or "Not cleared in horizon"), **Survivability** (team HP left, damage taken, deaths), **Consistency** (worst-case floor vs expected), **Statuses · triggers** (ticks/crits/dodges) and **Speed** (first actor and ally order).
- **Training Dummy:** tiles show expected **Damage**, **Time to kill**, survivability, consistency, statuses/triggers and speed.
- **Bounds:** best/worst rerun with every random proc forced on/off under the same policy.

### Battle timeline

A **Simulated** badge and event/turn counts (with approximate-event count when nonzero) head a compact lane timeline: each combatant lane shows an HP curve, action pips, statuses and deaths across turns. Hover for details; click any event, lane or turn to open the **Replay** tab at that beat. The timeline is built from the expected run's structured trace.

### Tabs

- **Breakdown:** damage per turn table and bars (wave column for multi-wave fights), damage by source (top 12 with share), party final stats with sprites/icons and traits, **What each slot brings**, enemies with wave/slot, class, level, traits, Spell Gems, HP left, tags (Training dummy / Proxy stats / Boss / Synthetic) and enemy stats notes, plus scenario warnings and documented notes.
- **Replay:** full **Battle replay** panel (see below).
- **Log:** simulated turn log with a filter/search field, line count, status icons inside log lines and a no-match state.
- **Advisor:** measured next steps from this run only (no extra simulation), priority badges, benchmark context and links into Edit/coverage; if no red flags it says so.
- **Coverage:** scenario warnings/notes, player **Modeled coverage & gaps** (Exact/Approx/Unmodeled clause counts and lists), separate **Enemy coverage & gaps** for non-dummy scenarios, and **Modeled formulas & assumptions**.

### Battle replay panel

- **Header:** title/scenario/build context, **Simulated** badge, mode description, **Expected / Best / Worst** RNG switch, **Coverage & assumptions** link.
- **Stage and controls:** animated stage with lanes for combatants (HP bars, status icons, floating amounts); transport controls **Restart**, **Previous turn**, **Previous event**, **Play/Pause**, **Next event**, **Next turn**; speed buttons **0.5×, 1×, 2×, 4×** (last speed persisted under `siralim-atlas.replay.speed.v1`). The timeline strip shows turn bands and event dots colored by tone (damage, heal, barrier, status, crit, dodge, death, revive, summon, turn), with a distinct hollow/pattern marker for **approximate modeling**. Scrub by clicking or dragging; click a turn band to jump. Keyboard shortcuts when the panel is focused: `←`/`→` step events, `↑`/`↓` step turns, `Home` restart, `Space` play/pause.
- **Footer:** current beat kind, source and note, approximate event count, and **Trace truncated at the event cap** when applicable. The **Assumptions & modeled coverage** expander lists Exact/Approx/Unmodeled clause chips and archived assumption lines; coverage is diagnostic and never changes outcomes.
- **Trace availability:** replays need a structured trace. Full Numbers evaluations record one; lightweight optimizer/Compare runs do not, so Optimize/Compare compute a full evaluation on demand when you press Replay (Numbers always has one).

Footer shortcuts: **Optimize fusion, order & gear**, **Compare with relevant builds**, **Open Playbook**.

---

## Optimize

![Optimize](screenshots/optimize.png)

Optimize searches locally inside a Web Worker for better legal fusions, party order, traits, Spell Gems, Artifacts, Relics, perks, cards, Anointments, Guilds and specializations under your rules. There is no optimizer scenario selector: every candidate is scored on the dual **Training Dummy** and **Enemy attack** benchmarks. Nothing is added to Saved builds until **Save as new build** or **Save & Compare**.

### Run bar

- **Pool · locks · rules** card opens the pool modal and summarizes active pool, eligible/statted counts, hard RD and gear policy. **Specialization** select locks the current spec or lets the optimizer choose (allowed list in Advanced). **Search effort: Max effort** (full plan to convergence) is fixed. **Run optimizer** / **Cancel search** buttons (plus a sticky status dock below tablet width). The legacy time-budget input is ignored.
- **Simulation (local snapshot):** the same simulator settings panel (level, enemy level, RD, turns, gear assumed, dummy HP/Defense, baselines) scoped to this Optimize snapshot; changes do not overwrite global simulator settings. **Save settings globally (explicit)** copies them to the global options.
- **Scoring:** goal presets **Balanced**, **Max damage**, **Safe**, **Budget**, **Control**; **Custom weights** accordion (dummy damage, TTK, survivability, consistency, speed, acquisition cost, enemy control); fusion policy (**Any**, **Prefer fusions** default, **Require all slots fused**, **Preserve existing fusions**) with hints; warnings when acquisition weight/soft cost disagree.
- **What may change:** nine move groups (Replace creatures, Fusion partners, Party order, Trait placement, Spell Gems, Artifacts, Relics, Perks & Anointments, Cards & Guilds) with All/None shortcuts; roster and fusion partners are separate toggles.
- **Advanced — gear & rules:** gear replacement policy (**Optimize freely**, **Upgrade existing**, **Keep existing**), partner fusion pool scope (same pool / any creature / current roster), Atlas stage preset + gear caps (active caps summary, **Clear explicit gear caps**), allowed specializations when optimizer chooses spec, **Open locks & gear** / **Required & banned** buttons, acquisition (hard RD filter, soft cost, hard cost cap), and **Config presets** (save/load/delete named presets, reset config, clear saved results & pins). Results/pins auto-restore per build.

### Pool modal

**Creature pool, locks & rules** is a three-tab modal: **Pool** (active pool/eligible counts, hard RD/banned/required chips, archetype readiness, **14 tag-driven archetype pools** with candidate counts and exact/approx/unmodeled readiness, pool search, groups for all creatures, current build, families, classes, origins, status themes, general pools, custom pool checklist), **Required & banned** (creature, trait, spell, Artifact type, Relic, card, Guild, perk/anointment and archetype lists), and **Locks & gear** (per-slot locks and gear replacement policy). Changes apply immediately; footer summarizes active pool/eligibility, constraints, locks, gear policy and hard RD; **Done** closes.

### Progress and results

- **Scrying orb:** while running, an animated scrying orb (rune orbits, aura, arcane rift glimpses, progress ring with phase notches tinted by the leading class) shows phase/detail, percentage, progress bar and Cancel; previous results stay below until the new run finishes. On narrow screens a compact dock shows the scrying ring and Run/Cancel.
- **Result header:** pool/fusion/gear/hard RD/cost cap/spec/stage/gear-cap chips; actions **Save as new build**, **Save & Compare** (requires a compare target), **Export** (Download JSON / Copy JSON) and **Pin candidate**; **Compare against** select (Original source build, Saved builds, Approved Shared builds); meta line (Max effort full plan, candidates evaluated, creatures scored, pool/shortlist size, real benchmark enemies, elapsed); stale notice if settings changed.
- **Benchmark tiles:** **Training Dummy** (Expected damage, weight ring, TTK, Speed, Consistency, worst–best range) and **Enemy attack** (Survivability %, weight ring, Control, Reliability, Enemy TTK or HP left, deaths/damage taken/healed), each showing current-build comparison deltas and a **Replay sim** button.
- **Score facts:** weighted score (objective + policy adjustment), clause coverage Exact/Approx/Unmodeled (not scored), acquisition cost, fusions count.
- **Resulting party:** six slot cards with sprites, fusion partner, fused-trait chip, Artifact tier, gem count, Relic and trait icons; summary lists for Anointments, Relics, Cards and Guilds.
- **Top changes / Why this wins:** parsed change rows by area (party order, fusions, spec, gems, artifacts, traits, relics, perks, cards, guilds); **Why this wins** accordion with summary, change rows and warnings/unmodeled/inert picks.
- **Alternatives:** ranked rows with rank/score, dummy/enemy/coverage summaries, Pareto markers, pin/select/save/export/compare actions.
- **Made comparison, Next steps and Details:** side-by-side raw metrics vs the made build (weights never applied to it); next-step strip; **Details** accordion (score math table, clause coverage table, per-effect contribution, benchmarks/sources/searched fields, assumptions & formulas, optimizer notes, turn logs). On-demand replay uses cached full evaluations per candidate + benchmark.

### Replay sim

**Replay sim** on either benchmark tile runs a full (trace-capturing) simulation locally for the inspected candidate and opens the Battle Replay modal with Expected/Best/Worst, speed/step/scrub controls and assumptions; it computes on demand, caches in memory and saves nothing.

### Save and handoff

- **Save as new build** (or "Save separate build anyway" when no changes) saves the result as a new build and stays on Optimize with a snapshot-settings notice.
- **Export** downloads or copies JSON.
- **Save & Compare** saves a copy, then opens Compare with the optimized copy and chosen made build embedded as share codes under the snapshot settings and an auto scenario set.

---

## Compare

![Compare](screenshots/compare.png)

Compare puts up to **3 builds** side by side across up to **4 benchmark scenarios** on an **Arena verdict board**. Open `#/compare` for the global board or `#/build/<id>/compare` scoped to a build; picks persist per scope in `sessionStorage` and the URL (`?b=...`).

### Header and scenario bar

- **Header:** back link (or build workspace nav when scoped), title and summary line (builds, scenarios, snapshot, link settings), **Share**, **Export** menu (**Copy Markdown**, **Export CSV**) and **Print / PDF**. A print-only header records builds, scenarios, settings, snapshot/date and warnings.
- **Arena scenarios bar:** title, mode badge (**Auto-picked** / **Custom set**), selected count, **Re-pick auto** and **Edit scenarios** buttons, scenario tabs with sliding indicator (each tab has type/profile/auto badges and actor summary), notes, and a compact **Base settings** row (opens the scenario drawer) with **Reset defaults**.
- **Scenarios & base settings drawer:** edit the set (up to 4 picks; add/replace/move/remove, auto-pick, Gate difficulty) and adjust shared simulator settings inline. Scenario modal lets you add library scenarios, built-ins or the current scenario, with warnings for proxy/profile-only entries.

### Contenders and picking builds

- **Contenders:** up to three cards (slot 1 = starting build) with spec crest, badges (**Starting build**, **Saved build** / **Shared build**, **Approved build**, **Experimental**, **Link copy**, **Embedded**), party strip, active scenario score badge + key numbers + leads/ties, fairness chips (party size/partial, spec, tested RD, stage, author, revision, coverage, missing plan items, legality/warnings, same-plan fingerprint), relevance reasons, direct links (Edit/Numbers/Playbook/Optimize) or **Save a copy** + Shared links, and **Build details**. Swap/remove controls are on every card. **Build details** opens a drawer with full active-scenario metrics and coverage assumptions.
- **Add build** opens the picker modal with **Suggested** (relevant Shared builds with reasons; empty library falls back to saved builds), **Shared library** and **Saved builds** tabs, search/filters, coverage/missing-plan facts and disabled reasons. **Reset picks**, **Compare my saved builds**, **Clear tray**, **Reset picks** recovery banner and diagnostics handle empty/missing/malformed/over-limit picks with Undo where applicable. Auto-fill prefers relevant Shared builds, skips experimental while clean ones exist, and never includes both a saved build and its Shared origin.

### Verdict, Why cards and matrix

- **Arena verdict hero:** active scenario verdict headline/detail, overall verdict, **Replay <leader>**, **Fairness & mechanisms**, **Next upgrades**, **Lineup & coverage** buttons, overall leader card, stats (scenario leads, shared tops, Pareto finishes), caveats chips with **Review fairness**, and failure/loading banners.
- **Why cards:** Overall verdict, Training dummy profile, Enemy attack profile, Clear objective profile, scenario summary, Tradeoff, Pareto front & dominance, Notable mechanisms and Fairness & caveats, with leader chips.
- **Accordions:** **At a glance matrix — every build × every scenario** (click a cell to switch scenario; replay from the matrix) and **Metric definitions & how leaders work**. No opaque single score: **Best** marks the unique best; **Best · tied** counts as a tie and never as a lead; coverage, mechanism counters and info rows are never scored.

### Arena board (active scenario)

- **Board header:** scenario title, badges (type, profile, policy), actor summary, options (turns, gear, target HP), **Why** reason line, flags/warnings, display toggles **Raw numbers** (exact values instead of compact formatted values) and **Δ vs start** (detailed tables show change vs starting build), and quick drawer links.
- **Verdict line:** leader title, margin and verdict text; pending state shows progress.
- **Contender columns:** slot/start label, spec crest, name, **Replay** button (runs an on-demand full simulation for that build × scenario, then opens Battle Replay), outcome status badge with icon (**Best**, **Best · tied**, **Pareto**, **Dominated**, etc.), key numbers, lead/tie counts, metric rows with normalized bars (leader = 100%), value, delta and secondary text/tooltip; **Numbers in scenario** handoff (carries the scenario/settings) and **Build details**.
- **Legend and focus metrics:** bars normalize to row leaders; **All scenario focus metrics & metric definitions** accordion shows focus metrics table, profile notes, hidden metrics and **More metrics** (informational, not scored) plus definitions and delta rules.
- **Replay:** each contender column and the verdict hero can request an on-demand replay; the modal shows the same Battle Replay panel with Expected/Best/Worst, assumptions and coverage, and nothing is saved.

### Drawers

- **Fairness & mechanisms:** fairness caveats, active scenario rationale with warnings/caveats, mechanism counters (informational), enemy coverage, damage-by-source comparison, definitions/verdict rules.
- **Next upgrades:** per build P0 missing plan items and lowest/losing focus metrics, with Optimize (Upgrade existing) / Playbook links and static Advisor items for saved builds; Shared/embedded builds need **Save a copy** first.
- **Build details:** full active-scenario numbers and coverage for one contender.
- **Lineup & coverage:** party & fusions table, team & plan table, differences vs starting build, turn detail & party order, and per-build coverage & assumptions; **Differences only vs <starting build>** toggle filters rows equal to slot 1.

### Share, exports and mobile

- **Share** builds a link; Shared builds (`b=...`) and the settings snapshot (`s=...`) are included by default, saved builds only when **Include saved builds as share codes** embeds `sc=` copies; scenario set travels as `set=...`. Links with bad/missing entries show diagnostics/recovery.
- **Export** menu: Copy Markdown, Export CSV; **Print / PDF** expands details and prints a compact header. Reports are computed fresh (never contain pending rows).
- Mobile stacks tables into metric cards; drawers become full-screen sheets.

---

## Playbook

![Playbook](screenshots/playbook.png)

Playbook is a configurable printable A4 / US Letter document generated from the build, wrapped in compact Obsidian chrome while keeping the parchment **sheets**. Default preset is **Full**; **Compact** produces a field-ready checklist.

### Toolbar and pager

- **Toolbar:** **Compact · N pages** / **Full · N pages** segmented chips with sliding indicator, **Options** button (count of sections on), **Share**, **Export** menu (**Markdown**, **Export HTML**, **Export JSON**) and **Print / Save PDF**. The snapshot bar under it shows capture time, "Frozen metadata for print and export" or stale state with **Refresh from build**.
- **Pager:** progress bar, Prev / **Page N / total** / Next, **Jump to section…** select and preset · paper meta. On mobile a **Jump to** select and collapsible sheets replace the pager.
- **Sheet options drawer:** preset chips, Paper & print (page size A4/US Letter, margins standard 12 mm / narrow 9 mm, style colour / ink-friendly, assumptions summary/full/none, print current ticks, hide completed rows, include Playbook config in JSON export), detail levels (slots compact/full, sources off/index/full, coverage brief/full, turn log appendix), and **Sections & order** with checkboxes, hints, per-section page counts, up/down ordering, save global/default and per-build override controls, reset and check-off progress clearing.

### Sections (print order, live page counts)

1. **Summary & legality** - cover, badges, legality, pilot notes, provenance and contents with page numbers (on by default).
2. **Party & team at a glance** - sprite strip, totals, party table and team targets (on).
3. **Party slots** - compact checklist cards in Compact; full per-slot loadout pages in Full (on).
4. **Team rules** - selected perks (pick order), Anointments, Relics, cards and Guild targets (on).
5. **Acquisition route** - phased checklist rows with check-offs and phase progress (on).
6. **Shopping list** - aggregated quantities, costs and sources by category (on).
7. **Sources & evidence** - citation index in Compact or full source claim cards with URLs in Full (on).
8. **Author commentary & macros** - strategy, opening/turn order, macros, stat priorities, matchups, weaknesses, gate notes, mandatory pieces, Anointment/Relic notes, revision notes and content notes (on).
9. **Build notes & optimizer record** - local notes and optimizer record (off by default).
10. **Pilot notes** - shared setup/weakness/gate notes plus inline editing of build notes (off).
11. **Simulator summary** - full-horizon Numbers summary, settings strip, coverage, assumptions and optional turn log (off).

Drag/use the list controls to change order; check-offs persist locally (reset asks confirmation and offers Undo); **Print current ticks** is off by default so printed boxes stay blank.

### Export, snapshot and attribution

- Exports: Print, Share (link/code), Markdown copy/preview + `.playbook.md`, standalone `.playbook.html` (embedded CSS + page settings), build JSON `.atlas.json` with optional Playbook config (`include config`). Printing/sharing/exporting captures a snapshot of build/config/identity; later edits mark it stale with **Refresh from build**.
- The sheet colophon shows Shared/Edited badges, reviewer approval details, Atlas guide/stage attribution, locally edited notes, submitter credit and optional Source/Planner links. Pager works in preview; print/export render all numbered pages.

---

## Atlas builds

![Atlas guide](screenshots/guide.png)

Atlas builds are curated Atlas build guides stored in `data/guides/*.json` and compiled to `public/data/atlasGuides.json` - an editorial library separate from owner-approved Shared builds. See [ATLAS_GUIDES.md](ATLAS_GUIDES.md) for all 12 guides, policy, schema and contribution steps.

- **Home showcase:** see Home above (fanned endgame party, one-liner pitch, five-stage timeline links, evidence and gaps).
- **Guide page (`#/guides/<slug>/<stage>`):** visual hero panel with breadcrumb, seal, title, **Atlas curated** / spec / difficulty / tag chips, summary, action bar (**Save stage**, **Upgrade my build**, **Optimize this stage**, **More** menu with Save & open Edit/Numbers/Playbook) and a six-tile party lineup with sprites, fused partners and innate/fused trait names.
- **Stage stepper:** sticky five-stage navigation (**Early → Mid → Late → Gate → Endgame**) with band labels and active state; unknown stage names fall back to the first stage with a notice.
- **Stage plan:** overview panel (stage label, target RD, headline, summary, planning-envelope pills, **Goals** and **Key changes from <previous>**, **Tips** and **Upgrade priorities** accordions, advisory envelope notice and envelope violations), **Upgrade from <previous stage>** accordion when a previous stage exists, stage loadout, team summary, guide commentary grid, evidence panel (verification, engine support, snapshot, metrics, scenarios, known model gaps) and acquisition details. Previous/next stage pager links close the page.
- **Actions:** **Save stage** stays on the guide and remembers the copy; **Save & open Edit/Numbers/Playbook**; **Optimize this stage** saves a copy and opens Optimize with that stage's planning-envelope preset; **Upgrade my build** opens a picker modal (spec-matching builds first) to open Upgrade against the stage, or create a new build and upgrade. Copies carry `originGuideId` / `originStageId`; local edits keep the attribution as edited.

### Upgrade tab

![Upgrade](screenshots/upgrade.png)

The **Upgrade** workspace tab derives a plan from your build to a target snapshot and applies it safely.

- **Header:** **Upgrade plan**, **On stage** pill → **Target** pill, on-target badge, origin line, **Next stage** shortcut, Undo, Edit build, Numbers, Playbook.
- **Target card:** styled selects with fixed labels for **Guide**, **Stage** and **Build** (saved or Shared targets), persisted per build and restorable from `?guide=<slug>&stage=<stage>`. A notice explains auto-selected defaults.
- **Target summary:** target title, chips (Atlas guide, spec, stage band, legality), RD target/headline + summary or saved/Shared target description, **Target party** tiles (slots I–VI with fusion pins), envelope pills for Atlas targets, and unmodeled cost caveat.
- **Plan:** cost tiles with fixed labels - **Brimstone**, **Piety**, **Perk points**, **Card copies**, **Guild ranks**, **Nether rarity** - plus unmodeled notes; toolbar with selected count, auto-prerequisite count, **Select all** / **None**, **Apply selected**, **Apply all**, **Save as new build**, **Optimize for this stage**; destructive/downgrade confirmation banner; grouped semantic actions with from → to, modeled costs, unmodeled notes and prerequisite markers. Selecting an action auto-selects prerequisites; unchecking a prerequisite cascades off dependents.
- **Apply / save:** destructive or downgrade actions confirm before applying; applying preserves id, name, createdAt, user notes and slot ids, writes one Undo step and shows an **Undo** notice. Exact matches stamp the Atlas/Shared target origin; partial application stays attributed as locally edited. **Save as new build** creates a unique copy (optionally jumping to Optimize with the stage preset). Validation errors block apply; an on-target build shows **Already on target**.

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

- **Search and shelf:** shared search/filter state updates the URL for deep links; `/` focuses search. Each tab has sorts, filters and facets (Creatures: compact grouped list with class badges, stat icons, material icons, A–Z rail; Traits: does-not-stack and Artifact-trait-slot facets; Spells: full spell filter bar; Reference: nine stacked tables with jump nav). Views: **All**, **Favorites**, **Recent** per tab (stored locally, up to 24 recent). Catalog tabs paginate 30 per page.
- **Icons, status terms and trait preview:** rows, cards and detail sheets use in-game icons for class, stat, material, spec, relic, emblem and resource. Trait/effect text renders inline status terms with their micro-icons. Creature trait previews open on hover or focus (click opens the trait entry).
- **Detail sheet:** full text/source/evidence, stats, acquisition claims, cross-links (trait owners, materials, spells, relics, cards), source badges, sibling navigation (`[` / `]`) and favorites; Unknown stays Unknown.

---

## Data & sources

![Data overview](screenshots/data.png)

The Data page header has an About expander and links to Codex and builds, then a toolbar with two views: **Overview** (trust dashboard) and **Data explorer** (7,317 indexed records), plus snapshot/build meta.

### Overview

- **Coverage hero:** **99.5% sourced** - 7,283 of 7,317 indexed records carry a Game, Wiki or Game + Wiki source, with a stacked source bar and legend: Game only 235, Wiki only 5,868, Game + Wiki 1,180, Unknown 34; footer names the Unknown records.
- **Snapshot tiles:** Ruleset (2.0 only), Game build (`20548371`), Creatures (1,362; stats/new 2.0), Scenarios (708; data-backed/proxy/profile-only), Game-file text matches (4,055 / 4,055), Shared builds (0), Atlas build guides (12 guides / 60 stages).
- **Source labels:** Game, Wiki, Game + Wiki, Unknown cards plus the "Never invented" callout.
- **Coverage by record type:** exclusive counts per shard and overall with sourced percentages.
- **Supporting panels:** creature stats and scenario readiness cards, Artifact catalog split (62 materials + 2 slot descriptors), **Matched to installed 2.0 files** text-match cards, **Open gaps** (9 generated gaps), **System rules & footnotes** (Artifacts, Spell Gems, Relics & Piety, Anointments & perks, Nether Stones, Traits & fusions), **Where the data comes from** registry, Shared builds review/publication details, and **Snapshot ledger** (snapshot notes, Atlas guide summary, captured game string tables, rebuild details).

### Data explorer

- **Category tiles:** All, Creatures, Traits, Material, Spells, Specializations, Perks, Relics, Cards, Artifact properties, Gem properties, Scenarios and Reference, each with counts; a note separates the 7,317 indexed records (6,609 catalog + 708 scenarios) from the 324 Reference rows, Shared builds and Atlas guides.
- **Controls:** search (highlights matches, deferred input), **Sort** (Default order / Name A–Z), source filter chips **All sources / Game / Wiki / Game + Wiki / Unknown** with counts, result summary, table (record with sprite or icon glyph, category, meta/badges, source badge) and **Show 50 more** paging.
- **Record drawer:** opens from any row; shows glyph, name, subtitle, source/badges, full text/rules with status icons, **Fields** detail grid, **Sources & acquisition** claims (with source badges, meta and links), **Open in Codex** when available, shard record reference, **Raw record JSON** expander with **Copy JSON**, and Esc/backdrop close.

---

## Submit

The Submit page prepares a public submission packet for **Shared builds**. The public library starts empty; only records approved by the site owner via the local CLI enter it. Full schema and limits: [../SUBMISSIONS.md](../SUBMISSIONS.md).

- **Header and progress:** title, back link, Review issues link, privacy lede and a four-step progress nav - **1 Choose build**, **2 Describe**, **3 Preview**, **4 Submit** - with Back/Next step controls. The page is split-screen: the editor is the main column and a sticky right rail holds **Live preview** and **Checks**.
- **Step 1 · Choose the build:** switch between **Saved build** (list with spec, party count, legality counts) and **Paste share code / link / JSON** (textarea + **Load preview**; external planner links are provenance only). A selected-build summary shows spec seal, name, party strip with icons/fusion pairs, legality alert (errors, empty party, structural blockers, legal partial/full party with warning count) and Edit/Open a copy in workbench.
- **Step 2 · Describe the build:** title (3-70), public credit name (2-60), tested era (`story` RD 1-64, `post-story` RD 65+, `gotg` RD 240+, `guilds` RD 415+), optional tested RD (1-600), up to 4 unique tags from the 15-tag vocabulary, short summary (20-160), and **Essentials** commentary: required **Strategy & game plan** (80-4,000, combined counter shown) plus **Turn order**, **Macros** and **Stat priorities**. An accordion **More commentary (optional)** holds matchups, weakness, when to use, gate, mandatory pieces, anointment notes, relic notes, revision/changelog and **Content warnings** (up to 10 lines × 200 chars). Optional **Slot commentary** per filled slot (max 500 chars; empty slots stay pristine); optional provenance **Planner link** (`https://berated-bert.github.io/siralim-planner/...`) and **Original source URL** (public https), plus the **Experimental build** checkbox. Combined author text (strategy + optional fields + content warnings) must stay ≤ 12,000 characters. All format-v2 fields are present; all public text is plain text (no HTML/script, control characters or email addresses).
- **Step 3 · Preview & finalize:** public submission/privacy card, readiness summary (blockers/warnings), collapsible **Packet JSON preview** (format v2, preview only - id/timestamp generated on submit) and a **Go to submit action** jump.
- **Right rail · Live preview and Checks:** live preview tabs **Public card** / **Reviewer snapshot**; readiness chips (Ready/blockers, errors, warnings, N/6 creatures, combined chars); **Checks** sections Readiness (blockers jump to fields), Build (build selected, party count, legality errors, warnings, spec), Metadata and Commentary checklists with jump-to-field links; submit button **Copy packet & open GitHub issue** (disabled until ready) with note that it builds the packet, saves a local receipt, copies the JSON and opens the prefilled GitHub issue form. A GitHub account is required to post.
- **Receipts:** stored locally under `siralim-atlas.submissions.v1` (max 100). Status starts **In review** and flips to **Approved** when the loaded Shared builds shard contains the matching `submissionId`; receipts can store the issue URL and be removed. Draft metadata is kept in `siralim-atlas.submit-draft.v1` (no build payload or private fields). Nothing publishes automatically; there is no backend or live polling.

Design and review rules, plain-text restrictions, owner CLI and PR flow are in [../SUBMISSIONS.md](../SUBMISSIONS.md).

---

## Tutorial

![Tutorial page](screenshots/tutorial.png)

Open the in-app Tutorial at `https://irulansb.github.io/siralim-atlas/#/tutorial`. The page is video-first:

- **Header:** title, "Two cuts · music + captions" and **Open the app** link.
- **Cut switcher:** two large cards with icons, names, short taglines and durations - **Feature Tour** (4:30, default) and **Complete Tutorial** (12:50) - with a sliding indicator and arrow-key navigation.
- **Player area:** poster-backed HTML5 video with native controls, big Play button, chapter marker rail, elapsed/duration clock, **Now playing** chapter title + time and download chips (**1080p MP4**, **720p MP4**, **VTT**, **SRT** with file-size tooltips). No voice track (music + captions; burned-in and soft WebVTT). Videos never autoplay.
- **Chapters rail:** titles and start times only (7 chapters on Feature Tour, 13 on Complete Tutorial); clicking a chapter seeks and plays; the active chapter highlights and scrolls into view as the video progresses.
- **Quick start:** five linked cards - Pick a guide, Save or import, Shape the party, Test and optimize, Upgrade and submit.
- **Transcript:** collapsed `<details>` showing duration and caption line count; expands to chapter sections with timestamp buttons that seek the player, plus `transcript.md` and poster links.
- **Deep links:** `?cut=highlight|full` and `?chapter=<id>`; legacy aliases normalize (`tour`/`feature` → `highlight`, `complete`/`tutorial` → `full`). A chapter id belonging to the other cut switches cuts automatically and seeks paused to that chapter.
- Videos are not precached by the PWA (streamed on demand). GitHub Releases carries downloadable cuts; the README links the poster to the live page. Asset names, chapters and production notes: [TUTORIAL.md](TUTORIAL.md).

---

## Offline PWA, import/export and local data

- **Installable PWA:** manifest with shortcuts to Builds, Codex and Data. Workbox precaches the app shell, route chunks and all `public/data/*.json` shards (8 MB per-file limit; data shards included) and caches sprites/icons on demand with a `CacheFirst` runtime cache (`atlas-sprites-v1`, up to 2,500 entries, 30 days). `sprites/**` (including `sprites/icons/**`), tutorial media, social images and the 404 page are excluded from install-time precache. First load needs a connection; after that Home, Codex, Numbers, Optimize, Compare, Playbook, Data and guides work offline.
- **Saved builds** live only in this browser's `localStorage` (`siralim-atlas.builds.v1`), with debounced saves flushed on page hide/unload. There is no account, server sync or automatic transfer between devices. Use Share (`SA1...` code/link) or Export JSON for individual builds; use **Settings → Export backup** for a full local backup.
- **Backup / restore / reset:** Settings exports builds + app preferences as `siralim-atlas-backup-YYYY-MM-DD.json`; import validates and previews then replaces all local builds and preferences after confirmation (reloads to Home); Reset clears builds and preferences after confirmation (cannot be undone). Service-worker caches are excluded from backups.
- **Undo/Redo:** per build; reloading may reset in-memory undo history while saved build content remains. Undo/Redo never revives a deleted build.
- **Delete** is permanent after confirmation: removes the build and its pending save, flushes storage immediately so a reload cannot restore it, and cannot be undone. Export or duplicate first.
- **Storage unavailable/private mode:** the app works in memory for the session; save status shows the error and offers JSON export. Playbook check-offs and simulator/optimizer configs fall back safely when storage is blocked.
- **Share/import formats:** Atlas share URL (`.../#/import/SA1...`), raw `SA1...` code and `.atlas.json` build export (including optional Playbook config in JSON exports). Legacy retired-library copies are migrated by stripping the dead origin and generated note.
- **No tracking, no accounts:** no analytics, advertising, backend APIs, hidden admin auth or live polling. Proxy/planner/source URLs open only as external links when clicked; Playbook exports are generated locally.
- **Data freshness:** every shard is versioned by snapshot date; rebuild with `npm run data` after refreshing snapshots (see [DATA.md](DATA.md)).
