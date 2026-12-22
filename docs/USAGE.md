# Using Siralim Atlas

This guide walks through every page and flow in **v3.0.0** (Siralim Industrial) for the current snapshot (2026-12-19, Siralim Ultimate 2.0 only). For formulas and limits see [SIMULATOR.md](SIMULATOR.md); for data provenance see [DATA.md](DATA.md); for the optional community backend see [BACKEND.md](BACKEND.md); for submitting a build see [../SUBMISSIONS.md](../SUBMISSIONS.md).

Live app: https://irulansb.github.io/siralim-atlas/ - Tutorial: https://irulansb.github.io/siralim-atlas/#/tutorial

## Screenshot gallery

The repository keeps documentation screenshots in `docs/screenshots/` (captured from the Siralim Industrial UI).

| | |
| --- | --- |
| ![Home library](screenshots/home.png) **Home** - Builds dense table, Shared tab, toolbar actions and mini party sprites | ![Workbench](screenshots/workbench.png) **Workbench** - unified roster with Innate/Fused/Artifact trait slots and docked Inspector |
| ![Fusion picker](screenshots/fusion-picker.png) **Fusion partner picker** - docked picker with live fused trait, effective class and averaged stats preview | ![Optimize](screenshots/optimize.png) **Optimize** - Safe + Efreet family background run, dual benchmark tiles and Resulting party |
| ![Compare](screenshots/compare.png) **Compare** - arena verdict board, scenario tabs, contenders and verdict | ![Playbook](screenshots/playbook.png) **Playbook** - sticky desktop options rail, toolbar/pager and parchment sheet |
| ![Codex](screenshots/codex.png) **Codex** - 13 flat category tabs and compact creature list | ![Codex Data](screenshots/codex-data.png) **Codex Data** - Overview trust dashboard with coverage and snapshot tiles |
| ![Upgrade](screenshots/upgrade.png) **Upgrade** - saved Endgame target, before/after diff, costs and apply bar | ![Submit](screenshots/submit.png) **Submit** - build-context Describe step with live preview and Checks rail |
| ![Tutorial](screenshots/tutorial.png) **Tutorial** - cut switcher, poster player, chapters and quick start | ![Mobile home](screenshots/mobile-home.png) **Mobile** - 390x844 dense build rows and bottom navigation |

## Routes

| Route | Page |
| --- | --- |
| `#/` | Home: **Builds** and **Shared** tabs; optional `?tab=shared`, `?shared=<slug>`, `?import=1` (legacy `?tab=guides` falls back to Builds) |
| `#/build/<id>` | Workbench Edit - unified Sheet / Team (optional `?slot=1..6`; legacy `/build/<id>/fusion?slot=N` redirects here) |
| `#/build/<id>/submit` | Build-context Submit (Describe -> Preview -> Submit) |
| `#/build/<id>/numbers` | Numbers simulator cockpit |
| `#/build/<id>/optimize` | Optimize search, background jobs and results |
| `#/build/<id>/upgrade` | Upgrade diff and apply plan |
| `#/build/<id>/playbook` | Playbook printer (legacy `/build/<id>/plan` and `/build/<id>/guide` redirect here) |
| `#/build/<id>/compare` and `#/compare` | Compare arena board, scoped to a build or global |
| `#/codex` | Codex with 13 flat tabs; `#/codex?tab=data` opens the merged Data tab |
| `#/tutorial` | Simplified video-first Tutorial page (linked from the Home toolbar) |
| `#/import/<SA1...>` | Auto-import a share link/code |
| `#/guides`, `#/guides/<slug>`, `#/guides/<slug>/<stage>` | Redirect to Home (the old guide library was removed) |
| `#/data` | Redirects to `#/codex?tab=data` |
| `#/submit` | Redirects to Home (submit from a saved build instead) |

---

## Design system, shell and navigation

- **Siralim Industrial (Direction C):** flat steel/olive/brass surfaces, olive-brass hairlines, 2-3px corners, ultra-dense 11-12px controls, a fixed 36px top bar and 34px workspace bar, Trebuchet MS headings and Segoe UI body text. No gradients, glows, embers or idle decorative loops. Short, crisp showpiece motion remains for the scrying orb, fusion preview, replay stage and specialization seal; `prefers-reduced-motion` disables animation and all content remains in its final state.
- **One fixed UI for everyone:** there is no Rows/Cards view toggle, no density/compact toggle and no per-user display options. Settings holds behavior defaults, data tools and shortcuts only.
- **Top bar:** brand link, primary navigation **Builds · Compare · Codex** with a sliding brass underline, snapshot pill (`2.0 · build 20548371`), command palette button (`Ctrl K`) and Settings gear (`Ctrl+,`). On build routes the top bar scrolls away while the compact workspace bar stays sticky.
- **Workspace bar:** build name/back, tabs **Edit · Numbers · Optimize · Upgrade · Playbook · Compare**, Undo/Redo (Workbench), save status, legality pill, Maximize, Share and More.
- **Mobile navigation:** fixed bottom bar with **Builds · Compare · Codex** and a sliding indicator. Phone layouts stack cleanly; Settings becomes a bottom sheet, Playbook options become inline below 1180px.
- **Footer (non-build routes):** GitHub · Releases · Siralim Wiki links, fan disclaimer ("not affiliated with or endorsed by Thylacine Studios"), snapshot/build and "No accounts. No tracking. Saved builds stay on this device." Tutorial is not in the top bar or footer; it is linked from the Home toolbar only.
- **Icons and status terms:** class, stat, status, resource, specialization, relic, minion, emblem and material icons are in-game PNGs from `public/sprites/icons/` rendered through `GameIcon`. Inline status names in trait/spell/effect text carry their micro-icon; trait/effect previews open on hover or keyboard focus in the Codex and Inspector. Icons are decorative/identification assets; every text label remains readable without them.
- **Command palette (`Ctrl/⌘+K`):** opens from anywhere outside an open dialog. Pages are **Builds**, **Compare** and **Codex**; commands include New build, Import build, Open settings and Export backup. Search also covers saved builds, creatures, traits, spells, relics, perks and statuses, grouped with counts and match highlights. `↑`/`↓` navigate, `Enter` opens, `Esc` closes, `Tab` stays in the search field; focus returns to the trigger on close.
- **Settings sheet (`Ctrl/⌘+,` or gear):** right drawer (~560px desktop, bottom sheet on phone) with 9 compact sections. **All changes save instantly** (brief "Saved" badge; no Apply button). Pages keep quick one-off/per-build overrides and do not overwrite global keys. See [Settings hub](#settings-hub).

---

## Settings hub

Open with `Ctrl/⌘+,`, the top-bar gear, or the command palette. Sections:

1. **Data backup** - saved build count, preference count and approximate local data size; **Export backup** downloads `siralim-atlas-backup-YYYY-MM-DD.json` with all saved builds and local app preferences under `siralim-atlas.*`, `siralim.atlas.*` and `atlas.*` namespaces (service-worker caches, session-only picks and sprite cache are excluded). **Import backup** validates, previews counts/date/version/build names, warns that importing replaces all local builds and preferences, and confirms with **Replace local data** (reloads to Home). **Reset local data** asks for confirmation and clears saved builds and preferences on this device (cannot be undone).
2. **Sim & replay defaults** - global defaults for Numbers, Optimize and Compare base settings: ally level, turns, gear assumed (benchmark/max), default scenario, Realm Depth, dummy HP/Defense overrides, baselines (Guild bonuses, Mastery max 50, Knowledge rank C, Optimal personality) and default replay speed (0.5x/1x/2x/4x). Stored in `atlas.sim.options.v2` and `siralim-atlas.replay.speed.v1`.
3. **Optimizer defaults** - global fallback config (goal preset, gear policy, fusion policy, partner pool, stage planning caps, spec mode, move groups, acquisition/search bounds) plus named config preset management (save/load/delete) and Reset. Per-build configs take precedence; per-build locks and required/banned lists stay on Optimize.
4. **Playbook defaults** - global preset (Compact/Full), Paper & print (page size, margins, colour/ink style, assumptions depth, print current ticks, hide completed rows, include Playbook config in JSON export), detail levels (slots, sources, coverage, turn log), default sections and order, and reset. Per-build overrides stay on Playbook with **Use global default** to clear them.
5. **Advisor defaults** - modeled-only default, scope default, visible advice categories and **Clear dismissals** across builds (with confirmation). Dismissals are stored per build; clearing restores hidden advice.
6. **Compare defaults** - scenario set default (**Auto-pick benchmarks** or **Saved custom set**), save current session picks/set as default, **Apply to session**, clear saved picks & set, base settings mode (**Use Sim & replay defaults** or a Compare-specific custom snapshot edited with the same Sim fields), and Reset.
7. **Data tools** - storage breakdown table by group (Saved builds, Sim & replay, Optimizer, Playbook, Advisor, Compare defaults, Codex favorites & recents, Picker recents, Submissions, Other preferences; counts and bytes), per-group clearing with inline confirmation for **Codex favorites & recents**, **Picker recents**, **Optimizer presets, config & results**, **Playbook progress, defaults & overrides**, **Advisor dismissals & prefs**, **Compare saved picks & sets**, **Submission drafts & receipts**, and **Cached sprite images** (Cache Storage). Clearing is immediate and cannot be undone; full backup/reset lives in Data backup.
8. **Shortcuts** - reference tables for **Global** (palette, Settings, Esc, picker arrows/Enter), **Builder · Workbench** (slots, gear copy/paste, undo/redo, help), **Codex** (`/`, `[`/`]`, tab arrows, Home/End) and **Replay** (event/turn stepping, Space, Home).
9. **App & updates** - Version `3.0.0`, data snapshot, ruleset and **Check for updates** (asks the service worker to update and reports offline-cache/update status), plus Close.

---

## Home: Builds | Shared

![Home library](screenshots/home.png)

Home has a concise two-row toolbar: **Builds** (count) and **Shared** (count) tabs are always shown (Shared stays visible with an empty state), plus **Tutorial**, **Import** and **New build** actions. There is no header Submit button and no view toggle. Search filters the active tab; sort options and a Filters popover apply to the active tab.

- **Builds (Saved):** dense table rows with mini party sprites: **Name** (inline rename via pencil or double-click), **Spec**, **Party** (mini sprites), **Status** (legality error/warning chips, `N/6 slots`, plus **In review** or **Approved** when a local receipt matches the build), **Origin** (`Local`, `Shared · <author>`, `Locally edited`), **Updated**, and **Actions** (**Open**, **Playbook**, **Numbers**, **More**). The More menu contains **Submit for review** (opens `/build/<id>/submit`), **Share**, **Optimize**, **Upgrade plan**, **Compare**, **Duplicate**, **Export JSON** and **Delete** (confirmed, permanent). Search by build/creature/spec; filter by specialization and legality; sort Recently updated or Name. Fresh Home shows a New build / Import empty state.
- **Shared:** dense table rows with **Name** (Approved badge, optional Revision N badge, Experimental tag), **Spec · Submitter · stage · approved date**, **Party** (mini sprites + count; partial party badge under 6), **Votes** badge (net score, stale dot when cached), **Stage/Tested RD/tags**, and **Actions** (**Details**, **Save a copy**). Search by build/submitter/spec/creature; filters by specialization and stage; sort **Curated order** or **Most upvoted** (net, then up, total, date). Page size 30 with **Show 30 more**. Shared empty state explains approved builds appear after review; when the community API is configured, it notes that open submissions appear under In review.
- **Shared detail modal:** Approved build badge, partial-party badge, stage/RD, Experimental, Revision badge; "Reviewed & approved by <reviewer>" and "Submitted by <author>"; tags; **Community votes** (net, source badge snapshot/live, breakdown for all 8 reactions, captured time, stale/error notes, **Vote on GitHub**, and **Refresh votes** when live); grouped commentary (How to play, Matchups & weaknesses, Team commentary, Revision & reviewer) with content notes highlighted; **Party** list (creatures, fusions, artifacts/traits/mods, gems, Nether, Relics, slot notes, empty slots); **Team setup** (spec, perks, Anointments, Relics, cards, guilds); **Simulated summary** (coverage tiers + bar, dummy metrics, enemy metrics, score/assumptions, disclaimer that it is a deterministic model estimate and not an in-game measurement); **Revision N** history/supersedes expander; Provenance (Source/Planner links when supplied, reviewed/published dates, revision); actions **Save a copy**, **Save & open Edit**, **Save & open Numbers**, **Save & open Playbook**. Copies keep `originSharedId`.
- **In review (pending submissions):** when the optional backend is configured (non-empty `public/api-config.json`), the Shared tab loads `/v1/atlas/pending` and shows an **In review** section below approved builds: newest first, max 40, count, note that votes carry over on approval, stale-cache indicator, and **Refresh**. Rows show preview title, In review badge, spec/stage/credit/date, party mini sprites/count, vote badge, stage/RD/tags, **Details** and **Vote on GitHub**. The pending detail modal shows preview summary/strategy, author commentary, party preview, **Community votes** with breakdown/Vote on GitHub/Refresh/Open issue, and no editing. Backend off or offline: this section is hidden and approved records use bundled snapshot data.
- **Create blank build** opens the Workbench with the specialization chooser; **Import build** opens a modal accepting an Atlas `SA1...` code, a share link (`#/import/SA1...`), or an exported `.atlas.json` file (drag/drop or browse). `#/import/<code>` imports automatically; invalid input shows an inline error. **Share** opens a modal with a share URL and `SA1...` code, each with Copy.
- **Legacy copies:** saved copies from the retired legacy library are migrated locally by stripping the dead origin and generated note while keeping build data and user notes.

Shared builds always start empty in a fresh snapshot; only submissions reviewed and approved by the site owner ever enter `public/data/sharedBuilds.json`.

---

## Workbench: unified builder

![Workbench](screenshots/workbench.png)

The build workspace header merges the build controls into one compact bar (back/name, specialization chip, workspace tabs, Undo/Redo, save status, legality pill, Maximize, Share and More). The mode bar below offers **Sheet** (unified build sheet) and **Team** (team rules), a contextual description and the `?` keyboard-shortcuts help popover (keyboard icon button at the right).

- **Undo / Redo:** covers every header, slot, gear and team change; `Ctrl/⌘+Z` undo, `Ctrl/⌘+Shift+Z` or `Ctrl+Y` redo outside text fields and dialogs. History keeps 50 snapshots per build; rapid edits to the same field within 500 ms coalesce. Tool actions, Advisor fixes, Maximize actions and Upgrade applies are explicit Undo steps with notices.
- **Save status:** the ink save sigil shows **Saving…**, then **Saved <time>**. Autosave is debounced and flushed on page hide, `beforeunload` and visibility change. If storage fails, status switches to **Save failed - export JSON**; clicking downloads the build as an escape hatch.
- **Legality pill:** shows errors or **Legal** (and warnings); clicking opens the Checks tab in the docked panel.
- **Header More menu:** Change/Choose specialization, Keyboard shortcuts, Export JSON, Duplicate build, **Submit for review** (links to `/build/<id>/submit`). Share opens the share modal.
- **Keyboard shortcuts:** `[` or `Alt+←` previous slot, `]` or `Alt+→` next slot, `Alt+C` copy gear, `Alt+V` paste gear, `Ctrl/⌘+Z` undo, `Ctrl/⌘+Shift+Z` / `Ctrl+Y` redo, `?` toggle shortcuts panel, `Esc` closes pickers/popovers. Shortcuts ignore text fields and open dialogs. The `?` help popover mirrors the panel; the Settings Shortcuts section repeats it with Codex/Replay/Global groups.

### Specialization chooser

For a blank build the chooser opens automatically once per build per browser tab unless skipped. Open it any time from the spec chip or header More menu.

- **Compact list + detail:** 43 specializations in a searchable, filterable list (All, Starter-eligible, New in 2.0, Challenge) with in-game seal icons, name, tags, hook, perk count and category. Selecting a row shows the detail panel with large seal, hook, description (expandable), key mechanics, perk highlights and optional "View all N perks" accordion. All 43 carry hooks.
- **Actions:** **Choose <Name>** confirms; **Skip for now** leaves the specialization unset (any specialization remains legal later). On first run, choosing or skipping lands on **Slot 01 with the creature picker open** and a single next-step cue in the roster; later spec changes return to the sheet. Changing spec prunes perk pick order; if the Anointment cap would drop below current selections, Atlas asks before trimming. Covered by Undo.

### Party roster and trait slots

The **Sheet** mode is a unified build sheet: left column six roster rows, right column docked Inspector/picker. Each row shows drag grip, slot number, creature button (sprite, name, effective class, family/race, RD; click to change/open picker) and **three visible trait slots**:

- **Innate** - primary creature's class trait (click opens creature picker).
- **Fused** - partner's innate trait inherited via fusion (click opens fusion partner picker); `FUSE` tag when fused, `NEXT` cue on the next unfused slot, `NS` marker when the trait does not stack.
- **Artifact** - Artifact Trait Slot trait (click opens artifact trait picker); `NS` when non-stacking.

Row markers show Nether blueprint status, count of filled Spell Gems, slot-note presence and legality dot. Hovering/focusing a trait previews it in the Inspector; the chevron opens the **More** expander. Roster header shows legend, filled/fused counts and `18 trait slots`; footer repeats trait-slot guidance and drag/More hints. Drag the grip onto another row to reorder (or focus grip + `Alt+↑/↓`); slot contents move, Relic bearers follow, Undo restores. One next-step cue highlights the first empty slot or first unfused creature. Empty rows show **Start here - Choose a creature** or **Choose a creature**; above the roster a spec cue appears until a specialization is selected.

### Inline fusion and live preview

![Fusion partner picker](screenshots/fusion-picker.png)

Fusion lives inline in the sheet - there is no separate Fusion page or workspace tab (legacy `/build/:id/fusion?slot=N` redirects to the sheet at that slot). Selecting a slot's **Fused** trait slot or partner action opens the docked fusion picker.

- The picker lists all creatures with fast indexed search, class/family/race/theme/source/usage filters, stat minimums (Total/HP/Attack/Speed), quick chips (Recent, In party, Not in party), automatic Relevance while typing and 11 sorts: Relevance (auto), Name A-Z, Total stats, HP, Attack, Intelligence, Defense, Speed, Realm Depth early/deep, Realm Depth deep/early, Trait A-Z.
- Rows show sprite, class, family/race, RD, innate trait name + full text, usage badges (primary/fusion in slots), and **Fuse** / **Fused** action (primary itself is disabled for fusion). Hovering/focusing/arrowing updates the **Live preview**: fused trait (name, full text, material/source, does-not-stack marker), **Effective class** with change note ("Chaos -> Sorcery (from the partner)" or keeps class), **Averaged base stats** (HP/ATK/INT/DEF/SPD/Total with before -> after deltas; floor of both parents), and conflict warnings (self-fusion, off-class Spell Gems, non-stacking trait conflicts).
- Clicking a candidate applies immediately (saved via autosave; Undo available), or **Fuse & next** applies and advances to the next unfused slot needing a partner. **Clear selection** clears the slot fusion. Keyboard `↑`/`↓` move, `Enter` chooses, `Esc` returns to Inspector; picker rows are prefiltered/cached for fast typing.

### Docked inspector and picker

![Workbench](screenshots/workbench.png)

The right dock has tabs **Inspector** (countless), **Advisor** (item count), **Checks** (issue count) and **Sources** (source count). Keyboard left/right moves tabs.

- **Inspector:** for the selected slot shows slot header, creature sprite/class/family/race/RD, quick **Change creature** and **Artifact & gear** (opens More) actions, **Base stats** (averaged with fusion partner when fused, with base total delta), Innate/Fused/Artifact trait tabs with full trait text + status icons + material + **Sources** link + change button, **Fusion pair** block (partner details, Change partner / Edit fusion), sources count/Edit gear link, and slot Checks summary with quick fixes/links. Hovering a trait slot elsewhere previews that slot/trait in the Inspector.
- **Advisor, Checks, Sources:** the same features as before, now docked tabs rather than slide-over drawers. Advisor shows Rules / Heuristics / Measured advice with category chips, scope filter (All / This slot / Team), modeled-only toggle, confidence tags, Apply fixes with Undo, jump/picker actions, dismiss/restore (Show dismissed) and stale markers for measured advice. Checks filters by severity/scope, anchors and safe quick fixes, and opens the relevant slot section/More expander/Team section; its Data & sources footnote links to the Codex Data tab. Sources lists source cards for the active slot or whole team and focuses a specific trait/Artifact/Gem claim when opened from a Sources link.
- **Picker mode:** choosing a creature, fusion, trait, spell, artifact mod, gem property, nether target, artifact trait/spell, etc. replaces the Inspector pane with the **Integrated picker** (docked picker) while keeping the roster visible. Creature/fusion pickers use the full filter bar and live preview above; generic pickers share indexed search, quick filters, facets, sorts, favorites/recents and full description rows. Click a row/action to apply immediately; **Use & next** / **Fuse & next** advances where supported; **Clear selection** appears when allowed; Esc returns to Inspector; a banner shows Advisor reasons when opened from Advisor.

### More expander: Artifact, Nether, Spell Gems, Notes and slot tools

The row chevron expands an inline **More** panel under that slot:

- **Slot tools bar:** **Copy gear** (`Alt+C`), **Paste gear** (`Alt+V`), **Copy slot**, **Paste slot**, and a **Slot operations…** select with **Duplicate slot to…**, **Move slot to…**, **Swap with slot…**, **Copy gear to slot…**, **Swap gear with slot…**, **Apply artifact to empty slots**, **Reset gems**, **Clear gear** and **Clear whole slot**. Target operations open inline slot-number chips (plus Cancel); every action is Undo-able.
- **Artifact:** forge-tier summary, Artifact type, tier presets, post-50 extra upgrade, Artifact Trait Slot (tier 15), Artifact Spell Slot (tier 50), three Stat Slot sockets (tiers 3/10/35), two Trick Slot sockets (tiers 5/25), and the **Nether Stone** blueprint (enable, rarity estimate with match-estimate action, up to 3 trait targets, 3 spell targets, extra Spell Gem slots up to cap, note). One innate Artifact stat plus three socketable Stat Slots - no fourth socket. Per-section Max controls use the Maximize confirmation system and pulse the changed area.
- **Spell Gems:** base 3 slots plus Nether extra slots, tier presets, spell picker, property selection with unlock tiers, duplicate/reset/max actions and off-class/duplicate warnings (off-class gems are saved and flagged in Checks, not blocked).
- **Notes:** per-slot notes kept with the build and included in exports/submission prefill.
- **Footer:** artifact slot state, autosave/Undo hint, filled count.

### Team & rules (Team mode)

Switch **Sheet | Team** in the mode bar. Sticky section nav: **Spec**, **Perks**, **Anointments**, **Relics**, **Cards**, **Guilds**, **Notes**, with issue counts.

- **Spec:** current specialization summary and change button.
- **Perks & ordered picks:** perks for the selected spec with rank controls, costs, point totals; ranked perks follow pick order using up/down buttons or drag handles (Undo steps); rank 0 removes from order; Ascension perks / ascending all specs are explicit.
- **Anointments:** add with **+Anoint**, pick eligible perks, manage caps (Royal/Highborn rules), flag ineligible/duplicate/over-cap entries with a **Trim** action.
- **Relics:** add plans, choose Relic, bearer and rank with Piety costs; one per creature; duplicates/missing bearers flagged; locked ranks listed separately.
- **Cards / Guilds:** card set tier targets with copies/costs; Guild targets/ranks modeled when Guild baseline is enabled.
- **Notes:** build notes appear in Playbook/exports/notes sections.

### Maximize menu

**Maximize** groups one target at a time: Max non-Ascension perks, Max all perks (include Ascension), Max Relic ranks, Max card set targets, Max guild targets, Max Artifact tiers, Max Artifact tiers + extra upgrade, Max Spell Gem tiers, Max Nether extra Spell Gem slots, Set Nether rarity estimates and Trim invalid/extra Anointments (optionally scoped to the active slot). Each shows availability, action count, modeled cost chips (perk points, Piety, Brimstone) and disabled reasons; costly/destructive actions confirm with a summary and apply as one Undo step. There is deliberately no "max everything" button.

### Mobile Workbench

Below desktop width (<1023px) the sheet becomes a single column: roster above the dock, inspector below (static, no fixed height) and the picker occupies the docked pane with its list height capped; below 720px filter grids compress to two columns and trait slots stay three across. Autosave, Undo/Redo, inline fusion, More expander and pickers work as on desktop.

---

## Numbers: deterministic simulator

Numbers evaluates the current build in the chosen scenario. The cockpit has a context strip, a Battle timeline panel, and tabbed detail panels (Breakdown, Replay, Log, Advisor, Coverage), all restyled in flat dense industrial chrome. Settings controls are in a slide-over drawer and scenario choice stays in the scenario strip.

### Context strip and scenario picker

- **Scenario summary button (with Change):** opens the picker. Source chip shows **Auto-picked**, **Manual** or **Linked** (handoff). Auto-picked is the default: a smart suggestion from build context (stage/RD/creatures/spec) with a **Why this scenario?** expander listing reasons. Manual/linked choices show **Auto-pick** to discard the choice and auto-select again. Choices persist per build so auto-pick never overrides a manual pick.
- **Scenario picker tabs:** **Quick presets** (Training Dummy default, legacy realm preset, legacy benchmark boss preset with boss multipliers 25x HP, 1.25x Atk/Int, 1.15x Def, 0.9x Speed), **Scenario library** (searchable/filterable 708 scenarios: Realm, Story, Nether, Gate of the Gods, Rodian Masters, False Gods; Gate god/realm/difficulty filters; readiness/confidence badges; profile-only entries are readable but blocked from simulation and fall back to the Training Dummy with a warning), **Custom encounter** (up to 10 waves x 6 enemies; per enemy creature, fusion, level override, Boss flag, up to 6 extra traits and 6 Spell Gems with shared spell picker; limits sanitized on load) and **Library notes**.
- **Context meta/actions:** turns and gear mode, plan warnings, **Compare in this scenario** (opens Compare with this scenario plus Dummy and Enemy attack, copying settings), **Settings** button. The Settings drawer contains level, enemy level override, Realm Depth (metadata/availability only with **Above selected RD** warning badge; never filters or scales), turns (1-20), gear assumed (benchmark tier 25 / gem 10 / relic 25 vs max tier 50+ / gem 15 / relic 100), Training Dummy HP/Defense overrides and baselines (Guild bonuses, maxed Mastery, Knowledge rank C, optimal Personality). Defaults live in Settings; edits here are quick overrides for the current view/session and do not overwrite global Settings defaults. Stored manual scenario options remain per build.

### Headline results

- **Clear-focused scenarios:** tiles show **Damage to clear**, **Turns to clear** (or "Not cleared in horizon"), **Survivability** (team HP left, damage taken, deaths), **Consistency** (worst-case floor vs expected), **Statuses · triggers** (ticks/crits/dodges) and **Speed** (first actor and ally order).
- **Training Dummy:** tiles show expected **Damage**, **Time to kill**, survivability, consistency, statuses/triggers and speed.
- **Bounds:** best/worst rerun with every random proc forced on/off under the same policy.

### Battle timeline

A **Simulated** badge and event/turn counts (with approximate-event count when nonzero) head a compact lane timeline: each combatant lane shows an HP curve, action pips, statuses and deaths across turns. Hover for details; click any event, lane or turn to open the **Replay** tab at that beat. The timeline is built from the expected run's structured trace.

### Tabs

- **Breakdown:** damage per turn table and bars (wave column for multi-wave fights), damage by source (top 12 with share), party final stats with sprites/icons and traits, **What each slot brings**, enemies with wave/slot, class, level, traits, Spell Gems, HP left, tags (Training dummy / Proxy stats / Boss / Synthetic) and enemy stats notes, plus scenario warnings and documented notes.
- **Replay:** full **Battle replay** panel (below).
- **Log:** simulated turn log with filter/search, line count, status icons inside log lines and a no-match state.
- **Advisor:** measured next steps from this run only (no extra simulation), priority badges, benchmark context and links into Edit/coverage; if no red flags it says so.
- **Coverage:** scenario warnings/notes, player **Modeled coverage & gaps** (Exact/Approx/Unmodeled clause counts and lists), separate **Enemy coverage & gaps** for non-dummy scenarios, and **Modeled formulas & assumptions**.

### Battle replay panel

- **Header:** title/scenario/build context, **Simulated** badge, mode description, **Expected / Best / Worst** RNG switch, **Coverage & assumptions** link.
- **Stage and controls:** animated stage with lanes for combatants (HP bars, status icons, floating amounts); transport controls **Restart**, **Previous turn**, **Previous event**, **Play/Pause**, **Next event**, **Next turn**; speed buttons **0.5x, 1x, 2x, 4x** (default from Settings, last chosen persisted). The timeline strip shows turn bands and event dots colored by tone (damage, heal, barrier, status, crit, dodge, death, revive, summon, turn), with a distinct hollow/pattern marker for **approximate modeling**. Scrub by clicking or dragging; click a turn band to jump. Keyboard shortcuts when focused: `←`/`→` step events, `↑`/`↓` step turns, `Home` restart, `Space` play/pause.
- **Footer:** current beat kind, source and note, approximate event count, and **Trace truncated at the event cap** when applicable. The **Assumptions & modeled coverage** expander lists Exact/Approx/Unmodeled clause chips and assumption lines; coverage is diagnostic and never changes outcomes.
- **Trace availability:** replays need a structured trace. Full Numbers evaluations record one; lightweight optimizer/Compare runs do not, so Optimize/Compare compute a full evaluation on demand when you press Replay (Numbers always has one).

Footer shortcuts: **Optimize fusion, order & gear**, **Compare with relevant builds**, **Open Playbook**.

---

## Optimize

![Optimize](screenshots/optimize.png)

Optimize searches locally in a persistent Web Worker pool for better legal fusions, party order, traits, Spell Gems, Artifacts, Relics, perks, cards, Anointments, Guilds and specializations under your rules. There is no optimizer scenario selector: every candidate is scored on the dual **Training Dummy** and **Enemy attack** benchmarks. There is also **no effort or time-budget choice** - every run uses the full best parallel search. Nothing is added to Saved builds until **Save as new build** or **Save & Compare**.

### Run bar and configuration sidebar

- **Run bar:** **Pool · locks · rules** card (opens the pool modal and summarizes active pool/eligible/statted counts, gear policy and acquisition filters), **Specialization** select (Lock current spec or Optimizer chooses with allowed-spec checkboxes in Advanced), and **Run optimizer** / **Cancel search** (or **Cancel queued**). A narrow-screen status dock mirrors the run/cancel control.
- **Simulation (local snapshot):** same simulator fields (level, enemy level, RD, turns, gear, dummy HP/Defense, baselines) scoped to this build's Optimize snapshot; changes do not overwrite global Sim defaults (Settings owns defaults; edits save as this build's override). No "Save settings globally" button.
- **Scoring:** goal presets **Balanced**, **Max damage**, **Safe**, **Control**, **Budget**; **Custom weights** accordion (dummy damage, TTK, survivability, consistency, speed, acquisition cost, enemy control) with warnings when acquisition weight/soft cost disagree; fusion policy (**Any**, **Prefer fusions** default - strong +0.75/fused slot +0.25/preserved pair bonus, **Require all slots fused**, **Preserve existing fusions**) with hints.
- **What may change:** nine move groups (Replace creatures, Fusion partners, Party order, Trait placement, Spell Gems, Artifacts, Relics, Perks & Anointments, Cards & Guilds) with All/None shortcuts; roster and fusion partners are separate toggles.
- **Advanced - gear & rules:** gear replacement policy (**Optimize freely**, **Upgrade existing**, **Keep existing**), partner fusion pool scope (same pool / any creature / current roster), generic **Stage preset & gear caps** (None/uncapped or Early / Mid / Late / Gate / Endgame; active caps summary, **Clear explicit gear caps**, advisory planning envelopes only), allowed specializations when optimizer chooses spec, **Open locks & gear** / **Required & banned** buttons, acquisition (hard RD filter, soft cost score, hard acquisition cost cap), and **Config & saved results** (Reset config to global defaults, Clear saved results & pins; last config restores per build; defaults and named config presets are managed in Settings).
- **Pool modal (`Creature pool, locks & rules`):** three tabs **Pool** (active pool/eligible counts, hard RD/banned/required chips, archetype readiness, 14 tag-driven archetype pools with candidate counts and exact/approx/unmodeled readiness, pool search, groups for all creatures, current build, families, classes, origins, status themes, general pools and custom pool checklist), **Required & banned** (creature, trait, spell, Artifact type, Relic, card, Guild, perk/anointment and archetype lists), and **Locks & gear** (per-slot locks and gear replacement policy). Changes apply immediately; footer summarizes active pool/eligibility, constraints, locks, gear policy and hard RD; **Done** closes.

### Background jobs and job strip

- **Queue behavior:** starting a run creates a background job in the app-level queue. Job state is persisted in the app-level `OptimizeJobsProvider` above the router, so active/queued/terminal state survives navigation and stays visible in the docked strip. Jobs run **one at a time (FIFO)**; starting the same build + request again while running/queued dedupes to the existing job. Each job runs the four parallel variants (balanced, fusion, roster, gear) across up to 4 persistent workers, merges them deterministically, and persists results/pins/selection per build (selected candidate and pins saved with debounced writes). Jobs keep running while you navigate to other pages. Only one job runs at once; additional starts show as **Queued** with their own cancel button. Cancelling the active job terminates only its busy workers; idle workers stay warm.
- **Docked job strip (all routes):** appears at the bottom of the viewport whenever a job is active, queued, or has recent terminal rows. Active row shows build name, phase, progress bar, percentage, elapsed time and **Cancel**; queued group shows count plus up to two queued build names with `×` cancel buttons (and `+N` when more); terminal rows show **Results ready** + build name + **Open results** + dismiss, or **Failed** + error + dismiss (up to three recent). It is offset above the build workspace bar and stays above page content.
- **Completion toast:** when a job finishes (or fails), a toast reports completion with **Open results** (done) or the error, plus dismiss. It never auto-navigates; open the results when ready. The strip and toast are dismissible.
- **On the Optimize page:** the run area shows the scrying orb with phase/percentage/detail/elapsed, **Queued** note or "runs continue while you navigate" hint, and Cancel. The latest matching job result auto-displays when it completes or when the page mounts with a persisted snapshot; a stale notice appears if settings changed since the snapshot. The original build stays untouched until saved.

### Progress and results

- **Result header:** pool/fusion/gear/hard RD/cost cap/spec/stage/gear-cap chips; actions **Save as new build**, **Save & Compare** (requires a compare target), **Export** (Download JSON / Copy JSON) and **Pin candidate**; **Compare against** select (original source build, Saved builds, Shared builds); meta line (candidates evaluated, creatures scored, pool/shortlist size, real benchmark enemies, elapsed); stale notice if settings changed.
- **Benchmark tiles:** **Training Dummy** (Expected damage, weight ring, TTK, Speed, Consistency, worst-best range) and **Enemy attack** (Survivability %, weight ring, Control, Reliability, Enemy TTK or HP left, deaths/damage taken/healed), each showing current-build comparison deltas and a **Replay sim** button.
- **Score facts:** weighted score (objective + policy adjustment), clause coverage Exact/Approx/Unmodeled (not scored), acquisition cost, fusions count.
- **Resulting party:** six slot cards with sprites, fusion partner, fused-trait chip, Artifact tier, gem count, Relic and trait icons; summary lists for Anointments, Relics, Cards and Guilds.
- **Top changes / Why this wins:** parsed change rows by area (party order, fusions, spec, gems, artifacts, traits, relics, perks, cards, guilds); **Why this wins** accordion with summary, change rows and warnings/unmodeled/inert picks.
- **Alternatives:** ranked rows with rank/score, dummy/enemy/coverage summaries, Pareto markers, pin/select/save/export/compare actions.
- **Made comparison, Next steps and Details:** side-by-side raw metrics vs the made build (weights never applied to it); next-step strip; **Details** accordion (score math table, clause coverage table, per-effect contribution, benchmarks/sources/searched fields, assumptions & formulas, optimizer notes, turn logs). On-demand replay uses cached full evaluations per candidate + benchmark.

### Replay sim, save and handoff

- **Replay sim** on either benchmark tile runs a full (trace-capturing) simulation locally for the inspected candidate and opens the Battle Replay modal with Expected/Best/Worst, speed/step/scrub controls and assumptions; it computes on demand, caches in memory and saves nothing.
- **Save as new build** (or "Save separate build anyway" when no changes) saves the result as a new build and stays on Optimize with a snapshot-settings notice. **Export** downloads or copies JSON. **Save & Compare** saves a copy, then opens Compare with the optimized copy and chosen made build embedded as share codes under the snapshot settings and an auto scenario set.

Algorithms, dual benchmarks, scoring, parallel variants, staged screening, pools, fusion-pair/swap/roster-exchange searches, deterministic merge, stage presets and quality/runtime notes are documented in [SIMULATOR.md](SIMULATOR.md#optimizer-and-dual-benchmarks).

---

## Compare

![Compare](screenshots/compare.png)

Compare puts up to **3 builds** side by side across up to **4 benchmark scenarios** on an **Arena verdict board**. Open `#/compare` for the global board or `#/build/<id>/compare` scoped to a build; picks persist per scope in `sessionStorage` and the URL (`?b=...`), while defaults come from **Settings -> Compare defaults** (base settings mode, saved default picks, scenario set auto/custom). Quick base overrides in the page stay local to the visit and do not overwrite Settings keys.

### Header and scenario bar

- **Header:** back link (or build workspace nav when scoped), title and summary line (builds, scenarios, snapshot), **Share**, **Export** menu (**Copy Markdown**, **Export CSV**) and **Print / PDF**. A print-only header records builds, scenarios, settings, snapshot/date and warnings.
- **Arena scenarios bar:** title, mode badge (**Auto-picked** / **Custom set**), selected count, **Re-pick auto** and **Edit scenarios** buttons, scenario tabs with sliding indicator (each tab has type/profile/auto badges and actor summary), notes, and a compact **Base settings** row (opens the scenario drawer) with **Reset defaults** (resets to the Settings base defaults).
- **Scenarios & base settings drawer:** edit the set (up to 4 picks; add/replace/move/remove, auto-pick, Gate difficulty) and adjust shared simulator settings inline. The scenario modal lets you add library scenarios, built-ins or the current scenario, with warnings for proxy/profile-only entries. Link settings (`s=...`) display a banner with **Use my settings**; otherwise local overrides apply only to this visit.

### Contenders and picking builds

- **Contenders:** up to three cards (slot 1 = starting build) with spec crest, badges (**Starting build**, **Saved build** / **Shared build**, **Approved build**, **Experimental**, **Link copy**, **Embedded**), party strip, active scenario score badge + key numbers + leads/ties, fairness chips (party size/partial, spec, tested RD, stage, author, revision, coverage, missing plan items, legality/warnings, same-plan fingerprint), relevance reasons, direct links (Edit/Numbers/Playbook/Optimize) or **Save a copy** + Shared links, and **Build details**. Swap/remove controls are on every card. **Build details** opens a drawer with full active-scenario metrics and coverage assumptions.
- **Add build** opens the picker modal with **Suggested** (relevant Shared builds with reasons; empty library falls back to saved builds; Settings default picks seed the global tray when no explicit link/session overrides exist), **Shared library** and **Saved builds** tabs, search/filters, coverage/missing-plan facts and disabled reasons. **Reset picks**, **Compare my saved builds**, **Clear tray**, recovery banner and diagnostics handle empty/missing/malformed/over-limit picks with Undo where applicable. Auto-fill prefers relevant Shared builds, skips experimental while clean ones exist, and never includes both a saved build and its Shared origin.

### Verdict, Why cards and matrix

- **Arena verdict hero:** active scenario verdict headline/detail, overall verdict, **Replay <leader>**, **Fairness & mechanisms**, **Next upgrades**, **Lineup & coverage** buttons, overall leader card, stats (scenario leads, shared tops, Pareto finishes), caveats chips with **Review fairness**, and failure/loading banners.
- **Why cards:** Overall verdict, Training dummy profile, Enemy attack profile, Clear objective profile, scenario summary, Tradeoff, Pareto front & dominance, Notable mechanisms and Fairness & caveats, with leader chips.
- **Accordions:** **At a glance matrix - every build x every scenario** (click a cell to switch scenario; replay from the matrix) and **Metric definitions & how leaders work**. No opaque single score: **Best** marks the unique best; **Best · tied** counts as a tie and never as a lead; coverage, mechanism counters and info rows are never scored.

### Arena board (active scenario)

- **Board header:** scenario title, badges (type, profile, policy), actor summary, options (turns, gear, target HP), **Why** reason line, flags/warnings, display toggles **Raw numbers** and **Δ vs start**, and quick drawer links.
- **Verdict line:** leader title, margin and verdict text; pending state shows progress.
- **Contender columns:** slot/start label, spec crest, name, **Replay** button (runs an on-demand full simulation for that build x scenario, then opens Battle Replay), outcome status badge with icon (**Best**, **Best · tied**, **Pareto**, **Dominated**, etc.), key numbers, lead/tie counts, metric rows with normalized bars (leader = 100%), value, delta and secondary text/tooltip; **Numbers in scenario** handoff (carries the scenario/settings) and **Build details**.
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

Playbook is a configurable printable A4 / US Letter document generated from the build, wrapped in compact industrial chrome while keeping the parchment **sheets**. Default preset is **Full**; **Compact** produces a field-ready checklist.

### Toolbar, sticky rail and inline options

- **Toolbar (sticky):** **Compact · N pages** / **Full · N pages** segmented chips with sliding indicator (the preset control lives in the toolbar only), **Share**, **Export** menu (**Markdown**, **Export HTML**, **Export JSON**) and **Print / Save PDF**. The snapshot bar under it shows capture time, "Frozen metadata for print and export" or stale state with **Refresh from build**.
- **Desktop >=1180px:** sticky right **Sheet options rail** with a pinned header (page count) and **Progress checklist** (overall %, route steps checked, shopping items checked, **Continue to next unchecked**, **Reset check-offs** with confirm/Undo), then collapsible groups **Paper & print** (page size A4/US Letter, margins standard 12 mm / narrow 9 mm, style colour / ink-friendly, assumptions summary/full/none, print current ticks, hide completed rows, include Playbook config in JSON export), **Detail levels** (slots compact/full, sources off/index/full, coverage brief/full, turn log appendix), **Sections & order** (checkboxes, hints, per-section page counts, up/down ordering), and **Defaults** (only **Use global default** to clear a build override; global defaults live in Settings). There is no overlay options drawer and no duplicated mobile jump/progress panel.
- **Below 1180px:** options appear as a collapsible **Options** `<details>` block above the sheets (same groups, pinned progress in the inline body), while the sticky toolbar and pager remain.
- **Pager (sticky):** progress bar, Prev / **Page N / total** / Next, **Jump to section…** select and preset · paper meta. On small screens the pager wraps (full-width Jump select) and parchment sheets gain per-page collapse/expand toggles; print/export still render all numbered pages.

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

Use the list controls to change order; check-offs persist locally per build (reset asks confirmation and offers Undo); **Print current ticks** is off by default so printed boxes stay blank.

### Export, snapshot and attribution

- Exports: Print, Share (link/code), Markdown copy/preview + `.playbook.md`, standalone `.playbook.html` (embedded CSS + page settings), build JSON `.atlas.json` with optional Playbook config (`include config`). Printing/sharing/exporting captures a snapshot of build/config/identity; later edits mark it stale with **Refresh from build**.
- The sheet colophon shows Shared/Edited badges, reviewer approval details, locally edited notes, submitter credit and optional Source/Planner links. Pager works in preview; print/export render all numbered pages.

---

## Codex + Data (13 tabs)

![Codex](screenshots/codex.png)

A single-bar searchable browser with 13 flat tabs:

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
| Materials (trait materials) | 1,738 |
| Scenarios | 708 |
| Reference | 324 rows in 9 tables (30 gods/realms, 31 Avatars, 5 guilds, 10 False Gods, 38 statuses, 27 minions, 67 realm properties, 16 Nemesis modifiers, 100 Favor ranks) |
| Data | Overview trust dashboard + Data explorer (7,317 indexed records) |

- **Search and shelf:** shared search/filter state updates the URL for deep links; `/` focuses search. Each tab has sorts, filters and facets (Creatures: compact grouped list with class badges, stat icons, material icons, A-Z rail; Traits: does-not-stack and Artifact-trait-slot facets; Spells: full spell filter bar; Materials: acquisition/source/category filters and source chips; Scenarios: category, stats policy, sort and readiness badges; Reference: nine stacked tables with jump nav). Views: **All**, **Favorites**, **Recent** per tab (stored locally, up to 24 recent). Catalog tabs paginate 30 per page.
- **Icons, status terms and trait preview:** rows, cards and detail sheets use in-game icons for class, stat, material, spec, relic, emblem and resource. Trait/effect text renders inline status terms with their micro-icons. Creature trait previews open on hover or focus (click opens the trait entry).
- **Materials & Scenarios collection rows:** flat dense rows with icons/source chips (Materials) and category/policy/tier/difficulty badges (Scenarios); detail sheet shows provenance, evidence and acquisition facts.
- **Detail sheet:** full text/source/evidence, stats, acquisition claims, cross-links (trait owners, materials, spells, relics, cards), source badges, sibling navigation (`[` / `]`) and favorites; Unknown stays Unknown. Rule/data links from the Artifact tab and detail sheets open the Codex Data tab (`#/codex?tab=data`).

### Data tab (merged)

![Codex Data](screenshots/codex-data.png)

The standalone Data page was removed; `/data` redirects to `#/codex?tab=data` and the PWA Data shortcut points here. The tab toolbar has segmented **Overview** and **Data explorer** views (with 7,317 count), an About expander and snapshot/build meta.

- **Overview:** **99.5% sourced** coverage hero (7,283 of 7,317 indexed records carry a Game, Wiki or Game + Wiki source; Game only 235, Wiki only 5,868, Game + Wiki 1,180, Unknown 34; footer names Unknown records), snapshot tiles (Ruleset 2.0 only, Game build `20548371`, Creatures 1,362, Scenarios 708, Game-file text matches 4,055 / 4,055, Shared builds 0), Source labels cards + "Never invented" callout, **Coverage by record type** table, creature stats and scenario readiness cards, Artifact catalog split (62 materials + 2 descriptors), Matched to installed 2.0 files cards, **Open gaps** (9 generated gaps), **System rules & footnotes**, **Where the data comes from** registry, Shared builds review/publication details, and **Snapshot ledger** (snapshot notes with any legacy guide key filtered out, captured game string tables, rebuild details).
- **Data explorer:** category tiles **All 7,317**, the 10 gameplay shards (Creatures, Traits, Material, Spells, Specializations, Perks, Relics, Cards, Artifact properties, Gem properties), **Scenarios**, and **Reference 354** (reference rows counted separately from the 7,317 indexed records); search with highlighted matches, **Sort** (Default order / Name A-Z), source filters **All sources / Game / Wiki / Game + Wiki / Unknown** with counts, result summary, table (glyph/icon, category, meta/badges, source badge) and **Show 50 more** paging. The **record drawer** shows glyph, name, subtitle, source/badges, full text/rules with status icons, **Fields** grid, **Sources & acquisition** claims, **Open in Codex** when available, shard reference, **Raw record JSON** expander with **Copy JSON**, and Esc/backdrop close.

---

## Upgrade

![Upgrade](screenshots/upgrade.png)

The **Upgrade** workspace tab derives a costed, prerequisite-aware before/after plan from the current build to any Saved or Shared build (or pasted share code/import link/JSON) and applies it safely. There is no guide/stage selector or stage-envelope UI; generic stage caps live in Optimize.

- **Target bar:** path `Upgrade <current> -> <target or No target>`, **Target build** select grouped Saved builds / Shared builds (spec-matching builds first, then others), and **Paste code / link / JSON** toggle with input + **Load** (share code `SA1...`, `#/import/SA1...` link, or exported JSON; invalid input shows an inline error). If a target is invalid or illegal, a banner warns and apply may be blocked.
- **Target summary:** source badge **Saved / Shared / Pasted**, target name, spec chip, Legal or error chip; change count `N changes · N slots`; **Unmodeled: N** expander listing unmodeled cost notes.
- **Sticky apply bar:** selected count (`N / N selected`), auto-prerequisite count (`N auto`), validation errors if any, **Unpriced** expander, quick presets **All**, **Non-destructive**, **Gear**, **Creatures+team**, **None**, grouped cost chips (**Brimstone**, **Piety**, **Perk points**, **Card copies**, **Guild ranks**, **Nether rarity**) or "No modeled cost", and actions **Apply selected**, **Apply all**, **Save as new build**, **Optimize** (opens Optimize for this build).
- **Before -> After diff:** seven cards - **Slot I-VI** and **Team** - six slot cards show Creature, Fusion, Innate trait, Fused trait, Artifact trait, Artifact type/tier/extra upgrade, stat slots, trick slots, Artifact spell slot, gem slots and per-gem summaries, Nether Stone and traits/spells; Team card shows Specialization, Ascension, Perks, Perk order, Anointments, Relics, Cards, Guilds. Header shows change count/slots, slot filter (**All**, Slot 1-6, Team) and **Changes only** toggle; changed fields render `from -> to` (new values highlighted; unchanged fields muted). Selected actions highlight affected fields.
- **Grouped change list:** actions grouped by category (Specialization, Creatures, Fusion, Artifact type/tier/extra/stat/trick/trait/spell, Spell Gem spells/tiers/properties/slots, Nether Stone, Perks, Perk pick order, Anointments, Relics, Card targets, Guild targets, Ascension) with checkboxes, `from -> to`, modeled costs, unmodeled notes, prerequisite/auto badges, destructive/downgrade badges and collapsible groups (+ Collapse/Expand all). Selecting an action auto-selects prerequisites; unchecking a prerequisite cascades off dependents. Per-action details describe changes; max controls respect locks/legality.
- **Apply and save:** destructive or downgrade actions open a confirmation listing counts and affected actions; confirming (or non-destructive apply) preserves build id, name, createdAt, user notes and slot ids, writes one Undo step, and shows an applied-diff banner listing changed fields with **Undo**. Exact matches show an **On target** panel ("This build's loadout matches the selected target snapshot") with **Save copy**; partial application stays on the pending plan. Validation errors block apply. **Save as new build** creates a unique copy with a target-oriented name and stays/links as appropriate; Undo history covers the applied step.

---

## Submit (build context) and voting

Submit is not a top-level page; open it from a build's workspace More menu (**Submit for review**) or a Builds row menu. `/submit` redirects to Home. Full schema, limits, owner review and CLI: [../SUBMISSIONS.md](../SUBMISSIONS.md).

![Submit](screenshots/submit.png)

- **Header and steps:** build workspace bar; **Shared builds** kicker, `Submit: <build name>`, Back to build, Review issues; three-step progress **1 Describe**, **2 Preview**, **3 Submit** (the build is fixed on `/build/<id>/submit`, so the old Choose build step is skipped). The page is split-screen: editor column + right rail **Live preview** and **Checks**.
- **Describe:** fixed build summary (spec seal, name, party strip with icons/fusion pairs, legality, **Edit in workbench**); title (3-70), public credit name (2-60), tested era (`story` RD 1-64, `post-story` RD 65+, `gotg` RD 240+, `guilds` RD 415+), optional tested RD (1-600), up to 4 unique tags, short summary (20-160), and Essentials commentary: required **Strategy & game plan** (80-4,000, combined counter) plus Turn order, Macros and Stat priorities. **More commentary (optional)** accordion holds matchups, weakness, when to use, gate, mandatory pieces, anointment notes, relic notes, revision notes/changelog and **Content warnings** (up to 10 x 200 chars). Optional per-slot commentary per filled slot (max 500; empty slots stay pristine); optional provenance Planner link and Source URL (public https); Experimental checkbox. Combined author text <= 12,000 chars; plain text only (no HTML/script/control chars/email). Partial parties 1-6 are valid.
- **Preview:** public privacy card, readiness summary, collapsible **Packet JSON preview** (format v2, preview only - id/timestamp generated on submit), **Go to submit action** jump.
- **Live preview / Checks rail:** tabs **Public card** / **Reviewer snapshot**; readiness chips (blockers/errors/warnings/creatures/combined chars); Checks sections Readiness (blockers jump to fields), Build (legal errors/warnings/spec), Metadata, Commentary and duplicate checks; submit button **Copy packet & open GitHub issue** (disabled until ready) builds the packet, saves a local receipt, copies JSON and opens the prefilled GitHub issue form; **Open GitHub Issue** link; note that a GitHub account is required.
- **Duplicate blocking:** validation rejects an exact duplicate of an approved Shared build (`duplicate-approved`) or of a local in-review receipt with a matching canonical `buildHash` (`duplicate-in-review`). Change the build before resubmitting; approved copies still need a fresh review.
- **Receipts and saved status:** stored locally under `siralim-atlas.submissions.v1` (max 100) with `id` (submissionId), `title`, `slugHint`, `buildId`, `buildHash`, `createdAt`, optional `issueUrl` and status. Status starts **In review** and flips to **Approved** when the loaded Shared builds shard contains the matching `submissionId`; receipts can store/edit the issue URL and be removed. Home saved rows show an **In review** or **Approved** chip for the originating `buildId` via the shared status helper. Draft metadata is kept in `siralim-atlas.submit-draft.v1` (no build payload or private fields).
- **After submit:** confirmation panel repeats **Open GitHub Issue** and **Copy packet again**, reminds the submitter to paste the packet and optionally enter the existing slug/submission ID in **Supersedes**, and lists local receipts with links.

### Voting and In review

- **Votes are GitHub reactions on the submission issue only:** `+1` (up) = +1, `-1` (down) = -1, net = up - down; total sums all eight tracked reactions - up, down, heart, laugh, hooray, confused, rocket, eyes. Comments are never counted.
- **Approved Shared builds:** Votes badge in the row (net score; stale dot when cached), sort by **Most upvoted**, and in the detail modal a **Community votes** section with net/up/down, 8-reaction breakdown, source (live / snapshot), captured time, stale/error notes, **Vote on GitHub**, and **Refresh votes** (live fetch with `refresh=1`). `refresh=1` bypasses both the Worker's fresh cache and the app's local cache; if live fetch fails, the last known/snapshot counts stay displayed with a note.
- **Pending submissions:** with `public/api-config.json` configured, the Shared tab loads `/v1/atlas/pending` and shows an **In review** list (newest first, max 40) with Refresh and stale-cache note; rows and detail modal show preview metadata/summary/strategy/commentary, party preview, reactions, **Vote on GitHub**, **Refresh votes** and **Open issue**. Pending votes carry over to the approved record automatically via the same `issueNumber`; approval snapshots reactions into the `reactions` field.
- **Merge and fallback:** the app merges live vote entries over the shard snapshot (1-hour API cache + 1-hour `localStorage` cache, never caching errors); with the backend disabled or unreachable it uses the shard snapshot/offline state silently. No polling, accounts or cookies in Atlas. See [BACKEND.md](BACKEND.md) for endpoints/cache/security and [SUBMISSIONS.md](../SUBMISSIONS.md) for approval tooling.

---

## Tutorial

![Tutorial page](screenshots/tutorial.png)

Open the in-app Tutorial at `https://irulansb.github.io/siralim-atlas/#/tutorial` (Home toolbar **Tutorial** link).

- **Header:** title, "Two cuts · music + captions" and **Open the app** link.
- **Cut switcher:** two large cards with icons, names, short taglines (Quick tour / Full walkthrough) and durations from `timeline.json` - **Feature Tour** (~3:30, default) and **Complete Tutorial** (~10:00) - with a sliding indicator and arrow/Home/End navigation.
- **Player area:** poster-backed HTML5 video with native controls, big Play button, chapter marker rail, elapsed/duration clock, **Now playing** chapter title + time and download chips (**1080p MP4**, **720p MP4**, **VTT**, **SRT** with file-size tooltips). No voice track (music + bold captions; burned-in and soft WebVTT). Videos never autoplay.
- **Chapters rail:** chapter titles and start times from `timeline.json` (counts vary with the final cuts); clicking a chapter seeks and plays, and the active chapter highlights and scrolls into view as the video progresses.
- **Quick start:** five linked cards - Pick or import a build, Pick a specialization, Fill traits and fuse inline, Simulate and replay, Playbook and submit.
- **Transcript:** collapsed `<details>` showing duration and caption line count; expands to chapter sections with timestamp buttons that seek the player, plus `transcript.md` and poster links.
- **Deep links:** `?cut=highlight|full` and `?chapter=<id>`; legacy aliases normalize (`tour`/`feature` -> `highlight`, `complete`/`tutorial` -> `full`). A chapter id belonging to the other cut switches cuts automatically and seeks paused to that chapter. Legacy chapter routes in older timelines are sanitized to live routes.
- Videos are not precached by the PWA (streamed on demand). GitHub Releases carries downloadable cuts; asset names, chapters and production notes: [TUTORIAL.md](TUTORIAL.md).

---

## Offline PWA, import/export and local data

- **Installable PWA:** manifest with shortcuts to Builds, Codex and Data (`#/codex?tab=data`). Workbox precaches the app shell, route chunks, `api-config.json` and all `public/data/*.json` shards (8 MB per-file limit) and caches sprites/icons on demand with a `CacheFirst` runtime cache (`atlas-sprites-v1`, up to 2,500 entries, 30 days). `sprites/**` (including `sprites/icons/**`), tutorial media, social images and the 404 page are excluded from install-time precache. First load needs a connection; after that Home, Codex/Data, Numbers, Optimize, Compare, Playbook, Upgrade, Submit and Tutorial chrome work offline.
- **Saved builds** live only in this browser's `localStorage` (`siralim-atlas.builds.v1`), with debounced saves flushed on page hide/unload. There is no account, server sync or automatic transfer between devices; optional sync codes are deferred. Use Share (`SA1...` code/link) or Export JSON for individual builds; use **Settings -> Data backup** for a full local backup.
- **Backup / restore / reset:** Settings exports builds + app preferences as `siralim-atlas-backup-YYYY-MM-DD.json`; import validates and previews then replaces all local builds and preferences after confirmation (reloads to Home); Reset clears builds and preferences after confirmation (cannot be undone). Service-worker caches, session-only Compare picks and sprite cache are excluded from backups; Data tools clears individual groups.
- **Undo/Redo:** per build; reloading may reset in-memory undo history while saved build content remains. Undo/Redo never revives a deleted build.
- **Delete** is permanent after confirmation: removes the build and its pending save, flushes storage immediately so a reload cannot restore it, and cannot be undone. Export or duplicate first.
- **Storage unavailable/private mode:** the app works in memory for the session; save status shows the error and offers JSON export. Playbook check-offs and simulator/optimizer configs fall back safely when storage is blocked.
- **Share/import formats:** Atlas share URL (`.../#/import/SA1...`), raw `SA1...` code and `.atlas.json` build export (including optional Playbook config in JSON exports).
- **Community backend config:** `public/api-config.json` (served `./api-config.json`) holds `{ "apiBaseUrl": "" }` by default. Empty/invalid disables every community network call. A deployed `iru-api` Worker URL enables live votes and In-review rows; all responses are cached and failures fall back to the shard snapshot/offline mode. Atlas itself has no analytics, advertising, accounts or hidden admin auth. Root portfolio anonymous visit counts are separate (see [BACKEND.md](BACKEND.md)).
- **Data freshness:** every shard is versioned by snapshot date; rebuild with `npm run data` after refreshing snapshots (see [DATA.md](DATA.md)).
