# Using Siralim Atlas

This guide walks through every page and flow in **v4.0.0 "Siralim Industrial"** (final public/marketing release) for the current snapshot (**2026-12-19**, Siralim Ultimate 2.0 only, Steam build `20548371`). For simulator formulas and limits see [SIMULATOR.md](SIMULATOR.md); for data provenance see [DATA.md](DATA.md); for the community backend see [BACKEND.md](BACKEND.md); for submitting a build see [../SUBMISSIONS.md](../SUBMISSIONS.md); for tutorial media see [TUTORIAL.md](TUTORIAL.md).

- **Live app:** https://irulansb.github.io/siralim-atlas/
- **Tutorial:** https://irulansb.github.io/siralim-atlas/#/tutorial
- **Data:** https://irulansb.github.io/siralim-atlas/#/codex?tab=data
- **Settings:** https://irulansb.github.io/siralim-atlas/#/settings

The canonical brand is **Siralim Atlas — Siralim Ultimate Build Planner**. Version `4.0.0` appears in the app only under **Settings → About & updates**; there are no onboarding screens, tours or checklists anywhere.

## Screenshot gallery

Documentation screenshots live in `docs/screenshots/` (see [screenshots/README.md](screenshots/README.md) for the full gallery, including any additional v4 captures). Desktop captures are 1440×900; `mobile-home.png` is 390×844 at 2×.

| | |
| --- | --- |
| ![Home Builds with lean row menu](screenshots/home.png) **Home** — Builds rows with Open + 5-item ⋯ menu, Builds \| Shared tabs, toolbar | ![Workbench unified sheet and dock](screenshots/workbench.png) **Workbench** — Sheet mode roster, trait slots, right dock and inline gear panel |
| ![Docked picker with live preview](screenshots/fusion-picker.png) **Docked picker** — fixed preview band, filters, Sort, Use & next / Fuse & next | ![Optimize with live stage and results](screenshots/optimize.png) **Optimize** — goal-first rail, live stage, job strip and outcome dashboard |
| ![Compare arena verdict board](screenshots/compare.png) **Compare** — arena-first board, Raw/Δ toggles, single Details drawer | ![Playbook Compact with sticky rail](screenshots/playbook.png) **Playbook** — Compact default, sticky rail, Export sheet and Print |
| ![Codex categories and sub-tabs](screenshots/codex.png) **Codex** — Creatures / Equipment / World categories, pinned Data, visual grids and drawers | ![Codex Data trust dashboard](screenshots/codex-data.png) **Data** — Overview trust dashboard and Data explorer |
| ![Upgrade diff and apply bar](screenshots/upgrade.png) **Upgrade** — Saved / Shared / Paste targets, By slot/kind/cost diff, Non-destructive selection | ![Submit three-step flow](screenshots/submit.png) **Submit** — Describe → Preview → Submit with Simulated evidence, checks and Turnstile |
| ![Tutorial page](screenshots/tutorial.png) **Tutorial** — single short walkthrough, visual step-by-step tutorials and Quick Start routes | ![Mobile Home](screenshots/mobile-home.png) **Mobile** — 390px Home rows and 3-tab bottom navigation |

## Routes

| Route | Page |
| --- | --- |
| `#/` | Home: **Builds** and **Shared** tabs; optional `?tab=shared`, `?shared=<slug>` (legacy), `?import=1` |
| `#/build/<id>` | Workbench **Sheet · Team · Setup** modes (optional `?slot=1..6`; legacy `/build/<id>/fusion?slot=N` redirects here) |
| `#/build/<id>/submit` | Build-context Submit (Describe → Preview → Submit; optional `?revise=<receiptId>`) |
| `#/build/<id>/numbers` | Numbers simulator workspace |
| `#/build/<id>/optimize` | Optimize goal-first config, background jobs and results |
| `#/build/<id>/upgrade` | Upgrade diff and apply plan |
| `#/build/<id>/playbook` | Playbook generator (legacy `/build/<id>/plan` and `/plan`/`/guide` redirects) |
| `#/build/<id>/compare` and `#/compare` | Compare arena board, scoped to a build or global (also `#/compare` handoff links) |
| `#/build/<id>/replay?beat=&rng=&scenario=` | Replay deep link: single replay player with the build workspace bar |
| `#/codex` | Codex categories; `#/codex?tab=data` opens the Data tab (Overview/Data explorer; `dataView=overview` forces Overview) |
| `#/tutorial` | Tutorial: one short walkthrough + visual step-by-step tutorials + Quick Start routes |
| `#/settings` | Full-page Settings hub (`?section=<id>` deep links) |
| `#/shared/<slug>` | Full Shared build page (approved, pending/in-review or local receipt preview; voting + evidence) |
| `#/import/<SA1...>` | Auto-import an Atlas share code/link |
| `#/data` | Redirects to `#/codex?tab=data` |
| `#/submit` | Redirects to Home (Submit is opened from a saved build) |
| `#/guides*` | Redirects to Home (the old guide library was retired) |

---

## Design system, shell and navigation

- **Siralim Industrial:** flat steel/olive/brass surfaces with olive-brass hairlines, 2–3px corners, 28–32px desktop controls (44px touch targets), 11px UI floor and 12px body copy, Trebuchet MS headings and Segoe UI body text. No gradients, glows, colored outer shadows or idle decorative loops. Motion tokens are short one-shot transitions (micro 120ms, state 200ms, showpiece 340ms) with continuous motion only for in-flight indicators (saving/running) and `prefers-reduced-motion` honored; all content remains readable in its final state.
- **One fixed UI for everyone:** no density/view-mode toggles and no per-user display options. Settings holds behavior defaults, storage/backup, shortcuts reference and About.
- **Top bar (36px, sticky):** brand **Siralim Atlas — Siralim Ultimate Build Planner**, primary navigation **Builds · Compare · Codex** with a sliding brass underline, snapshot pill (`2.0 · build 20548371`), labelled **Search** button (`Ctrl/⌘+K`), and Settings gear (`Ctrl/⌘+,`). On build routes the workspace bar stays sticky and the top bar scrolls away.
- **Workspace bar (34px):** build name/back, **Edit · Numbers · Optimize · Upgrade · Playbook · Compare · Submit** tabs (7 tabs), save status, legality pill and Build actions menu.
- **Mobile navigation:** fixed bottom bar with **Builds · Compare · Codex** and a sliding indicator. Phone layouts stack cleanly; Settings uses a list→section flow and Playbook options use a bottom sheet.
- **Footer (non-build routes, pinned):** links **GitHub · Releases · Siralim Wiki · Tutorial · Data · Settings**, fan disclaimer ("not affiliated with or endorsed by Thylacine Studios"), snapshot/build line and "No accounts. No tracking. Saved builds stay on this device."
- **Icons and InfoTips:** class, stat, status, resource, specialization, relic, minion, emblem and material icons are in-game PNGs from `public/sprites/icons/` rendered via `GameIcon`. Trait/effect previews open through the accessible **InfoTip** primitive (tooltip or dialog variant, hover/focus/click-pin, `Esc`, focus restore) and side drawers; icons are identification aids, and every label remains readable without them. Where no art exists the UI uses typographic plates, never fake art.
- **No onboarding:** no welcome overlay, checklist, guided tour or onboarding copy appears anywhere; Tutorial is an ordinary page linked from the Home toolbar and footer.

### Command center (`Ctrl/⌘+K`)

- **Dialog:** flat 760px command palette opened from anywhere outside an open dialog; `Esc` closes and restores focus.
- **Scopes:** **Go · Builds · Codex · Actions** (`Alt+←/→` switch scopes). Result types include All, Saved builds, Places, Build tools, Actions, Settings, Data tools, Creatures, Traits, Spells, Relics, Perks and Statuses with live counts on typed tabs (`Tab` cycles result types).
- **Search coverage:** pages (Home, Compare, Codex, Tutorial, Settings, Data tab), saved builds, build tools (Numbers, Optimize, Upgrade, Playbook, Compare, Submit, Share, Export, Duplicate, Delete), actions (New build, Import, Check for updates, Export backup), all Settings sections and fields, Data tools, and indexed Codex records. Matches are highlighted; copy actions avoid accidental clipboard writes unless explicitly chosen.
- **Saved-build handling:** with no build open, choosing a build tool shows an in-palette saved-build picker plus a **New build for …** row; recent choices are remembered (up to 8 recents).
- **Keys:** `↑`/`↓` navigate, `Enter` opens, `Tab` cycles result types, `Alt+←/→` switches scopes, `Esc` closes.

---

## Settings hub (`#/settings`)

Open with `Ctrl/⌘+,`, the top-bar gear, or the command palette. Settings is a **full page**, not a drawer. A grouped rail shows **Play** (Sim & replay, Optimize, Playbook, Advisor, Compare), **Data** (Storage & backup) and **App** (Shortcuts, About & updates) — **8 sections** in total. Only one section is shown at a time; `?section=<id>` deep links work, the last section is remembered (`siralim.atlas.settings.section`), default is `storage` (Storage & backup). Typing in the search box matches section names and field labels with highlighted results; on mobile a section list leads to the active section with an **All settings** back button. Every control saves instantly (no Apply button).

1. **Sim & replay** — global defaults stored in `atlas.sim.options.v2` and `siralim-atlas.replay.speed.v1`: ally level, turns, gear assumed (benchmark/max), default scenario, Realm Depth, Training Dummy HP/Defense overrides, baselines (Guild bonuses, maxed Mastery, Knowledge rank C, Optimal personality) and default replay speed (0.5×/1×/2×/4×).
2. **Optimize** — global fallback config (goal preset, gear policy, fusion policy, partner pool scope, stage planning caps, specialization lock/choices, move groups, acquisition/search bounds), named global config presets (save/load/delete), **Restore defaults** and reset. Per-build configs take precedence; locks/required/banned stay on Optimize.
3. **Playbook** — global defaults for builds without an override: preset **Compact/Full**, Paper & print (page size, margins, color/ink-friendly style, assumptions depth, print current ticks, hide completed rows, include Playbook config in JSON export), detail levels (slots, sources, coverage, turn log), default sections and order, and **Restore defaults**. Per-build overrides live on Playbook with a **Settings → Playbook** link and **Clear override**.
4. **Advisor** — modeled-only default, scope default, advice category visibility and **Clear dismissals** across builds (confirmation). Dismissals are stored per build; clearing restores hidden advice.
5. **Compare** — scenario set default (**Auto-pick benchmarks** or **Saved custom set**), save current session picks/set as default, **Apply to session**, clear saved picks & set, base settings mode (**Use Sim & replay defaults** or a Compare-specific custom snapshot edited with the same Sim fields), and reset.
6. **Storage & backup** — summary tiles (Saved builds, Preferences, Total size, Last export), **Export backup** (`siralim-atlas-backup-YYYY-MM-DD.json`, format v1: saved builds + local preferences under `siralim-atlas.*`, `siralim.atlas.*` and `atlas.*`, including submission drafts/receipts; excludes API caches, service-worker caches and session data), **Import backup** with a preview and a **Replace local data** confirmation that reloads Home, and a **14-row storage table** grouped by data type: builds, sim, optimizer, playbook, advisor, compare, codex, picker, submissions, other, API cache, session, sprites and app shell, each with counts/bytes and scoped **Clear** buttons (inline confirmation + Undo toast for data groups; sprite/browser caches are listed separately). A collapsed **Danger zone** holds **Reset settings only** (keeps saved builds), **Delete saved builds only**, and **Delete everything…** (modal with optional **Export backup first**, cancel, and delete; clears builds, preferences, defaults, API cache, session data and cached images). All destructive actions ask for confirmation.
7. **Shortcuts** — reference tables for **Global**, **Workbench** (derived from the app shortcut map; help toggle filtered), **Codex** and **Replay** keys.
8. **About & updates** — Version `4.0.0` (the only place the version is shown in the app), Data snapshot, Ruleset, Online/Offline status and offline app-shell cache status, **Check for updates** (asks the service worker to update and reports the result), and links **Releases**, **Documentation**, **GitHub** and **Tutorial**.

---

## Home: Builds | Shared

![Home Builds](screenshots/home.png)

Home has a concise toolbar with **Builds** and **Shared** tabs (Shared stays visible with an empty state), plus **Tutorial**, **Import** and **New build** actions. There is no header Submit button and no view toggle. Search filters the active tab; **Filters** opens a popover and sort applies to the active tab.

- **Builds (Saved):** dense table rows with mini party sprites: **Name** (inline rename), **Spec**, **Party** (mini sprites + slot count), **Legality/status chips**, **Origin** (`Local`, `Shared · <author>`, `Locally edited`), **Updated**, and lean actions **Open** + **⋯**. The **⋯** menu has exactly five items: **Share…**, **Export JSON**, **Duplicate build**, **Submit build…** and **Delete build…** (confirmed, permanent). Local submission receipts add **In review**, **Approved**, **Needs changes** or **Declined** status chips for the originating build. There are no per-row Playbook/Numbers/Compare shortcuts — open a build and use the workspace tabs. Search matches build/creature/spec; filters cover specialization and legality; sort by Recently updated or Name. A fresh Home shows the New build / Import empty state.
- **Submissions receipts:** the **Submissions (N)** button on the Shared tab opens the local receipts panel (`siralim-atlas.submissions.v1`): each receipt shows status, title, ID, submitted time, reviewer note snippet, and actions **Open submission**, **Copy link**, **Resubmit revision** (for `needs_changes`/`declined`/approved targets) and **Remove** (removes the local receipt only). Status is refreshed from the backend when configured.
- **Shared tab:** segmented control **Approved (N) | In review (N)** (In review appears only when `public/api-config.json` has a backend URL). The **Submissions (N)** button opens receipts. **Approved** rows show Name (Approved badge, optional Revision N, Experimental), **Spec · Submitter · stage · approved date**, **Party** mini sprites/count, **Votes** (net, reaction summary), Stage/Tags, and actions **Open** + **Save a copy**. Search matches build/submitter/spec/creature; filters cover specialization and stage; sort is **Curated order** or **Most upvoted**; 30 rows per page with **Show 30 more**. Shared starts empty in a fresh snapshot.
- **In review:** with the backend configured, loads the cached pending/in-review feed from `GET /v1/atlas/pending` (newest first). Rows show status badges (**In review**, **Needs changes**, **Declined**), preview metadata, party, aggregate votes and **Open**. A stale note ("Showing the last cached in-review list.") appears with **Retry** when serving cached/offline data; errors show **Retry**. Pending rows no longer offer GitHub reaction actions — voting happens on the Shared page via the backend.
- **Opening a Shared row** navigates to the full **`/shared/<slug>`** page (not a modal). A local receipt or pending submission resolves at `/shared/<id-or-slug>` while in review/needs changes/declined.
- **Import:** opens a modal accepting an Atlas `SA1...` code, a share link (`#/import/SA1...`) or an exported `.atlas.json` file (drag/drop or browse); `#/import/<code>` imports automatically; invalid input shows an inline error.
- **Create blank build** opens the Workbench Setup workspace with the specialization editor. **Share** opens a modal with share URL and `SA1...` code, each with Copy. Saved builds from older libraries strip dead origin fields and generated notes while preserving build data and notes.

---

## Shared build page (`#/shared/<slug>`)

A full page with the same flat chrome, reachable from Shared rows, receipts, `Open submission` links and shared links. Offline or when the API is unreachable it falls back to the committed snapshot, cached pending entry or local receipt with a clear snapshot/offline badge and **Retry** where applicable.

- **Hero:** back link to Shared builds, status badge (**Approved** or current status), **Revision N** badge, **Experimental**, snapshot/saved-copy chip, title, **Submitted by <credit>**, spec seal, stage/tags, summary and strategy/commentary. Reviewer approval shows reviewer name/date and reviewer note when present.
- **Party loadout and team setup:** creature cards with sprites, fusion pair, traits, Artifact, Nether, Spell Gems and slot notes; collapsible **Details & sources** holds party/team details, provenance links (Source/Planner) and full sources.
- **Simulated evidence:** charts computed locally from the canonical build with the same deterministic simulator engine (dummy/enemy/coverage summary labeled **Simulated** — a deterministic model estimate, not an in-game measurement).
- **Community votes:** `VotingBar` with **Up / Down** buttons, 6 optional emoji reactions (heart, laugh, hooray, confused, rocket, eyes), aggregate counts and net score, source (live/snapshot), captured time, error/Retry notes, and an optional Turnstile widget when the backend requires verification. First vote/reaction creates an anonymous ballot token stored on this device per submission (`siralim-atlas.iru.ballots.v1:<id>`); no accounts/cookies. Offline or without a backend, counts come from the committed record/snapshot and voting controls explain that a connection is required.
- **Revision timeline:** revision history and supersedes linkage when present. **Save a copy** saves the build locally with `originSharedId`; **Copy link** copies the page URL. Approval covers legality/clarity/credit review, not a guarantee of meta strength.

---

## Workbench: Sheet · Team · Setup

![Workbench Sheet](screenshots/workbench.png)

The Workbench combines three workspaces selected by the mode switch **Sheet | Team | Setup** in the compact header. The header shows back, editable build name, specialization chip (opens Setup), workspace tabs, autosave status and legality pill, plus **⋯ Build actions** containing the same five items as Home (**Share…**, **Export JSON**, **Duplicate build**, **Submit build…**, **Delete build…**). Legacy Maximize/Undo header chrome and the `?` shortcuts popover were removed; `?` remains a keyboard shortcut reference in Settings and the Command Center.

- **Undo/Redo:** covers every header, slot, gear, team, Setup and Team change; `Ctrl/⌘+Z` undo, `Ctrl/⌘+Shift+Z` or `Ctrl+Y` redo outside text fields/dialogs. History keeps 50 snapshots per build; rapid edits to the same field coalesce; tool actions, Advisor fixes and Upgrade applies are explicit Undo steps with notices.
- **Autosave:** debounced local save with a save status sigil (**Saving…**, **Saved <time>**), flushed on page hide/visibility/unload. If storage fails, status switches to **Save failed — export JSON** with a one-click JSON escape hatch.
- **Legality pill:** shows error/warning counts or **Legal**; clicking opens the Checks tab in the right dock.
- **Keyboard:** `[`/`]` or `Alt+←/→` previous/next slot; `Alt+C` copy gear, `Alt+V` paste gear; `Ctrl/⌘+Z` / `Ctrl/⌘+Shift+Z`/`Ctrl+Y`; `Alt+↑/↓` reorder focused slot; `Esc` closes pickers/popovers.

### Sheet mode

- **Roster (left column):** six slot rows with drag grip (drag to reorder or `Alt+↑/↓`), slot index, creature button (sprite, name, effective class, family/race, RD — click to change/open picker) and **three trait slots**: **Innate** (primary creature's class trait), **Fused** (partner's innate trait via fusion; `FUSE` marker when fused, `NEXT` cue on the next unfused slot), **Artifact** (Artifact Trait Slot). `NS` marks non-stacking traits. Row markers show Nether status, filled Spell Gem count, slot-note presence and legality dot. One next-step cue highlights the first empty slot or first unfused creature; empty rows show **Start here — Choose a creature** / **Choose a creature**.
- **Peek card:** hovering or focusing a creature opens a fixed **372×420 peek card** with base stats, innate/fused trait full text, Artifact, Nether, Spell Gems and notes; keyboard focus is retained and the card never blocks editing.
- **Inline gear panel (300px):** the row chevron **More** opens an inline panel under that slot with four tabs: **Artifact | Nether | Spell Gems | Notes**. It includes **Copy gear** (`Alt+C`), **Paste gear** (`Alt+V`) and a **Slot ⋯** menu: **Copy slot**, **Paste slot**, **Duplicate to…**, **Move to…**, **Swap with…**, **Copy gear to…**, **Swap gear with…**, **Apply artifact to empty slots**, **Reset Spell Gems…**, **Clear gear…** and **Clear whole slot…**. Target actions use inline slot chips and Cancel; destructive clearing asks for confirmation; every action is Undo-able. Artifact editing includes type, tier presets, extra upgrade, Artifact Trait Slot (tier 15), Artifact Spell Slot (tier 50), three Stat Slot sockets (tiers 3/10/35), two Trick Slot sockets (tiers 5/25), and the Nether Stone blueprint (enable, rarity estimate, trait/spell targets, extra Spell Gem slots, note). One innate Artifact stat plus three socketable Stat Slots — there is no fourth socket. Spell Gems include tier, spell picker, property selection, resets and off-class/duplicate warnings (flagged in Checks, not blocked). Notes are per-slot text.
- **Right dock (`wb-dock`, collapsible Inspector):** tabs **Inspector / Advisor / Checks / Sources**, with a collapse/expand handle. Inspector shows the selected slot's creature, stats (averaged with fusion partner when fused), Innate/Fused/Artifact traits with full text/sources, fusion pair actions and quick links; Advisor shows Rules / Heuristics / Measured advice with category chip filters, scope filter, modeled-only toggle, confidence tags, Apply fixes with Undo, dismiss/restore and stale markers for measured advice; Checks filters by severity/scope, anchors to the affected field and offers safe quick fixes/links; Sources lists source cards for the active slot or whole team and focuses a specific claim. Clicking a trait elsewhere previews it in the Inspector.
- **Docked picker:** choosing any slot field/creature replaces the dock content with the picker (`.dp.wb-dock-picker`) while keeping the roster visible. It has a header (`Slot NN · …`), a **fixed-height 78px preview band** (light preview on hover; full trait/creature detail on keyboard selection), active filter chips, quick filters (recent picks/recommended), Sort, search and results; **Filters** opens a hidden slide-over overlay dialog; **Clear selection** and **Use & next** / **Fuse & next** actions apply immediately and advance when supported; `Esc` returns to the Inspector. Search/filters per picker kind are remembered per build in localStorage, and generic pickers keep their own per-build query. One-shot FX previews play from the lazy animation atlas (max 2 concurrent; static under reduced motion; no fake art).

### Team mode

Read-only summary with **Edit → Setup** access: spec and tags, perk points, Anointments and cap, ranked perks, and tabs **Relics / Cards / Guilds / Notes**.

- **Relics:** add/change/remove Relic plans, bearer select, rank stepper 1–100 with Piety costs, rank rules detail and **Max relic ranks**.
- **Cards:** add/remove card targets with tier segmented controls and copy/cost summaries.
- **Guilds:** guild targets and ranks 0–50, clear, **Max guild ranks** and rules notes.
- **Notes:** inline editing of the build's strategy notes (used by Playbook/exports).

### Setup mode

In-page three-column workspace for specialization, perks and Anointments:

- **Left column:** searchable list of **43 specializations** with filters **All / Starter-eligible / New in 2.0 / Challenge**, showing `N of 43 specializations`.
- **Middle column:** selected specialization detail with seal, name, tags, description, key mechanics, perk count and Anointment cap.
- **Right column — Perk editor:** perk points spent, Anointments `x/cap` pips, quick fills **Recommended**, **Max non-Ascension**, **Clear**, an **Include Ascension perks** toggle (Royal Highborn rules), perk rows with rank steppers, add/max actions and **+ Anoint / − Anoint** controls. Starting rank is 0.
- **Spec guard:** switching specs/ascension that would lower the Anointment cap below selected Anointments shows **"Lower Anointments and switch?"** before trimming. Header actions are **Back**, **Skip for now** and **Choose & add creatures** (`Ctrl/⌘+Enter`). A blank first-run build lands in Setup; choosing/skipping lands on Slot 01 with the creature picker open. Any specialization remains legal later.
- **Team workspace** remains the separate read-only team summary described above.

### Mobile Workbench

Below desktop width the layout stacks: roster above the dock, Inspector/picker below or capped in height, 3 trait slots stay visible, filter grids compress, and the mode switch/More/Slot actions remain keyboard/pointer accessible.

---

## Numbers: deterministic simulator

Numbers evaluates the current build in the chosen scenario. It has a context strip, a four-tile headline, a sequence strip, tabbed detail panels and the docked **Run overrides** drawer; global simulator defaults live in **Settings → Sim & replay**.

### Context strip, scenario popover and modal

- **Scenario chip:** `label · RD · source` where source is **Auto-picked**, **Manual** or **Linked** (handoff). Opening the chip popover shows the scenario summary, **Fit N%** badge with Depth / Readiness / Affinity / Goal bars, badges, **"Why this scenario"** reasons, **"Change: …"** notes, scenario notes, three **Suggested ladder** checks and actions **Change scenario** and **Re-pick**. Auto-pick is the default smart suggestion from build context; a manual pick persists per build and is not overridden by auto-pick; auto/manual choices update the strip.
- **Scenario modal:** tabs **Quick presets** (Training Dummy default and benchmark boss presets), **Scenario library** (all **1,003** scenarios with search, category/Gate filters, RD/readiness badges and notes) and **Custom encounter** (up to 10 waves × 6 enemies; real creatures, optional fusion, level override, Boss flag, up to 6 extra traits and 6 Spell Gems; inputs sanitized). Profile-only entries remain readable but are blocked from simulation and fall back to the Training Dummy with a warning.
- **Run overrides drawer (local to this run):** right slide-over headed **"This run only"** with override count, **Settings › Sim & replay** link, **Difficulty 0–10 · Gate only** (0 = None; D1–D10 apply only to Gate scenarios; ignored for non-Gate), **Objective** (Clear / No-loss / Survival N 1–20; PASS/FAIL evaluated on the expected run), **Instability 0–5** labeled **"Not modeled in snapshot"** (no modifiers applied), simulator fields from `SimSettingsPanel` (level, turns, gear, baselines, etc.), **Suggested ladder** checks (Target pack, Boss/Nether check, Anchor depth 240 or 415), **Reset overrides**, **Edit defaults** and **Done**. Overrides are local-only and reset on reload; they never overwrite global Settings defaults.

### Hero tiles and sequence

- **Four hero tiles:** **Damage to clear** (or **Damage (dummy)**) with credited vs raw/overkill delta, **Turns to clear** (or **Time to kill**), **Survivability** (team HP left, damage taken, deaths) and **Consistency** (clamped 0–100 with raw value retained). A meta line shows the objective **PASS/FAIL** chip, Speed/first actor, statuses/triggers and a Best/Worst expander.
- **Sequence strip:** `N events · N turns · approx · duration` with a **View/Hide timeline** disclosure rendering the simulated Battle Timeline (lanes per combatant with HP curves, action pips, statuses and deaths; click any beat to jump to Replay) and an **Open replay** button that opens the deep-link replay view.
- **Five tabs:**
  - **Breakdown:** Turn chart, Outcome bars, By source, Party visual + stats table, Enemies visual + table.
  - **Replay:** the shared **Battle Replay** panel (below).
  - **Log:** searchable simulated turn log with icons and no-match state.
  - **Advisor:** measured next steps from this run only (no extra simulation), priority badges, benchmark context and links into Edit/coverage.
  - **Coverage:** scenario warnings/notes, player coverage tiers/lists (Exact / Approx / Unmodeled), enemy coverage for non-dummy scenarios and modeled formulas/assumptions.
- **Replay panel:** shared by Numbers Replay, `/build/:id/replay`, Compare and Optimize. Header shows build/scenario context, **Simulated** badge, RNG selector **Expected / Best / Worst**, coverage link and assumptions; transport controls Restart, Previous/Next turn, Previous/Next event, Play/Pause, speed **0.5× / 1× / 2× / 4×**; scrubbable timeline with turn bands and event dots (approximate events get a distinct marker); keyboard `←`/`→` step events, `↑`/`↓` step turns, `Home` restart, `Space` play/pause when focused. Traces retain up to **1,200 events** and show a truncation notice when capped. Extracted animation FX play on demand (≤2 concurrent, static under reduced motion).
- **Replay deep link:** `#/build/<id>/replay?beat=&rng=&scenario=` renders the same `ReplayPanel` as a standalone route with the 7-tab workspace bar, title, scenario label and Numbers link; URL-synced beat/RNG/scenario updates let you share an exact beat. No edits/saves occur here.

---

## Optimize

![Optimize](screenshots/optimize.png)

Optimize searches locally in background Web Workers for legal fusions, order, traits, Spell Gems, Artifacts, Relics, perks, cards, Anointments, Guilds and specializations. Each run evaluates candidates on both a deterministic **Training Dummy** and **Enemy attack** benchmark; the selected scenario is kept for Compare/display. The goal-first configuration rail replaces the old run bar; per-build config persists separately from global Settings.

- **Run bar:** Optimize kicker, goal preset summary, pool/meta summary, **Run optimizer** (or Running / Paused / Queued with Cancel/Resume where applicable), and the persistent job strip below.
- **Configuration rail:**
  - **Goal presets:** Balanced, Max damage, Safe, Control, Budget and Custom weights (dummy damage, TTK, survivability, consistency, speed, acquisition cost, enemy control).
  - **Candidate pool card:** opens the **Pool · locks · rules** modal with tabs **Pool** (active counts, archetype pools, search/groups), **Required & banned** and **Locks & gear**.
  - **Specialization:** lock current spec or let the Optimizer choose from allowed specs.
  - **Scoring goal weights** accordion; **What may change** with nine move groups (Replace creatures, Fusion partners, Party order, Trait placement, Spell Gems, Artifacts, Relics, Perks & Anointments, Cards & Guilds) and All/None shortcuts.
  - **Advanced (local-only):** setup snapshot and simulator settings; fusion policy (**Any**, **Prefer fusions**, **Require all slots fused**, **Preserve existing fusions**); gear policy (**Optimize freely**, **Upgrade existing**, **Keep existing**); partner pool scope; generic **Stage preset & gear caps** (Early/Mid/Late/Gate/Endgame advisory caps); acquisition (hard RD, soft cost, hard cost cap); **Config & saved results** (Reset config, Clear saved results & pins). Global defaults are managed in Settings → Optimize.
- **Background jobs:** starting a run creates an app-level job (one active job FIFO; identical build + request while running/queued dedupes to the existing job). Each job runs four parallel variants (**balanced**, **fusion**, **roster**, **gear**) across up to **4 persistent workers** (capped by `hardwareConcurrency` and 4) and merges them deterministically. Jobs keep running across navigation; active job state persists and a reload-interrupted job is restored as **Paused** (never auto-resumed) with Resume/Cancel. Cancelling terminates only that job's busy workers; queued jobs can be reordered or cancelled. The job strip appears on all routes showing active phase/progress/elapsed/Cancel, queued count, latest terminal status, worker count and an **All jobs (N)** button opening the modal (Active / Queued / Finished with Open results/dismiss). A completion toast offers **Open results** (no automatic navigation).
- **Live stage (`OptimizeLiveStage`):** decorative aria-hidden phase stage with **Formation Bay**, **Swap Bench**, **Fusion Crucible** and **Battle Line**, causal ring/matrix/constellation motion, real Efreet golden assets, aligned phase ribbon and progress/status text outside the decoration; pauses to a static state under reduced motion/paused jobs.
- **Results:** outcome dashboard shows starting build → optimized **#rank** tiles and chart; **Details & trust** covers made comparison, benchmark details, next steps, score/coverage, assumptions, optimizer notes and turn logs on open. Actions: **Save as new build**, **Save & Compare**, **Export JSON** (download/copy), **Pin** candidate, and on-demand **Replay sim** (full trace evaluation cached in memory; nothing saved). The original build stays untouched until saved.

---

## Compare

![Compare](screenshots/compare.png)

Compare puts up to **3 builds** side by side across up to **4 benchmark scenarios** on an arena-first page. Open `#/compare` for the global board or `#/build/<id>/compare` scoped to a build. Defaults come from **Settings → Compare** (base settings mode, saved default picks, scenario set); session picks persist per scope, and link-provided settings (`s=...`) apply with a **Use my settings** banner.

- **Header and scenario strip:** back/build nav, title and summary, scenario strip with tabs (leader/type/proxy/warn flags), **Re-pick**, **Scenarios** drawer (scenario set + base settings + scenario library/custom encounter, with warnings for proxy/profile-only entries), **Details**, **Share**, **Export** menu (**Copy Markdown**, **Export CSV**) and **Print / Save PDF**.
- **Contender cards:** up to three builds (slot 1 = starting build) with spec crest, source badges (Starting/Saved/Shared/Approved/Experimental/Link copy/Embedded), party visuals, active-scenario score/key numbers/leads/ties, fairness chips, relevance facts, and **Add build** picker with tabs **Suggested / Shared builds / Saved builds**. Removing/replacing builds and recovery from invalid/missing/over-limit links are handled inline with Undo where applicable.
- **Verdict banner:** active-scenario leader, verdict text, **Replay** for the leader, fairness/coverage/next-upgrade signals and caveats.
- **Arena board:** one scenario header with Raw `#` and **Δ vs start** toggles; per-contender columns with outcome badge (**Best**, **Best · tied**, **Pareto**, **Dominated**, etc.), normalized metric bars to the row leader, value + delta vs leader and "not scored" tags; accordions for **All metrics & definitions**, focus metrics, hidden metrics and **More metrics** with definitions. Consistency is clamped 0–100 with raw retained; damage distinguishes credited (HP-capped) vs raw/overkill; triggers/approximate-event counts come from one authoritative source (Replay plan > trace > metrics); tied leaders return every tied best index and ties never count as leads.
- **Single Details drawer:** tabs **Why** (charts/cards + scenario matrix accordion with a differences-only toggle), **Fairness & mechanisms**, **Lineup & coverage**, **Next upgrades** and **Build details**; opens from contender/board links and closes back to the board. On-demand contender/leader **Replay** opens the shared replay modal (full trace computed on demand; nothing saved).
- **Share/exports:** Share builds a link (Shared builds `b=…` and settings snapshot `s=…`; saved builds only embedded as share codes when **Include saved builds as share codes** is chosen; scenario set travels as `set=…`). Reports are computed fresh and never include pending rows. Mobile stacks metric tables into cards and drawers into full-screen sheets.

---

## Upgrade

![Upgrade](screenshots/upgrade.png)

Upgrade derives a prerequisite-aware, costed before/after plan from the current build to a target and applies it safely. Targets are chosen from **Saved builds**, **Shared builds** or **Paste** (share code `SA1...`, `#/import/SA1...` link, exported JSON, or `.playbook.json` bundle, with live paste preview and inline errors).

- **Target panel:** source badge (Saved/Shared/Pasted), target name, spec chip, Legal/error chip, change count and slot count, and an **Unmodeled: N** expander for unmodeled cost notes.
- **Sticky apply bar:** selected count (`N / N selected`), auto-prerequisite count (`N auto`), validation errors, **Unpriced** notes, cost chips (**Brimstone, Piety, perk points, card copies, Guild ranks, Nether rarity** or "No modeled cost"), presets **Non-destructive (default)**, **All**, **Gear**, **Creatures+team**, **None**, and actions **Apply N changes** (single primary Apply), **Save as new build** and **Optimize**.
- **Before → After diff:** seven cards (**Slot I–VI** and **Team**) showing creature, fusion, traits, Artifact type/tier/slots, Spell Gems, Nether, perks, Anointments, Relics, cards and Guilds. Includes a slot filter and **Changes only** toggle, with changed fields rendered `from → to`. Additional collapsible views group the plan **By slot / By kind / By cost**.
- **Grouped action list:** actions grouped by category with checkboxes, prerequisite/auto badges, destructive/downgrade badges, modeled costs and unmodeled notes. Selecting an action auto-selects prerequisites; unchecking a prerequisite cascades off dependents. The default **Non-destructive** preset genuinely excludes destructive/downgrade actions even through prerequisites.
- **Applying:** destructive/downgrade actions require a confirmation listing what will change; applying preserves build id/name/createdAt/notes/slot ids, writes one Undo step and shows an applied banner with **Undo**. Exact matches show an **On target** panel with **Save copy**. Validation errors block apply; **Save as new build** creates a copy with a target-oriented name.

---

## Playbook

![Playbook](screenshots/playbook.png)

Playbook generates a printable document (parchment sheets) from the build with compact industrial chrome. The default preset is **Compact** (22 pages for the reference demo build; live page counts are shown in the UI — **Full** is available for expanded detail).

- **Toolbar:** preset chips **Compact · N pages / Full · N pages** (preset control lives only in the toolbar), **Share**, **Export**, and **Print / Save PDF**.
- **Snapshot bar:** capture time and "Frozen metadata for print and export", or a stale notice with **Refresh from build**.
- **Sticky pager:** progress bar, **Prev / Page N / total / Next**, **Jump to section…** select and preset/paper metadata.
- **Desktop ≥1180px:** a sticky right **Sheet options rail** (292px) with pinned header/page count and:
  - **Progress checklist:** checked steps, **Continue to next unchecked**, **Reset check-offs** with confirmation/Undo;
  - **Paper & print:** page size A4/US Letter, margins, colour/ink-friendly style, assumptions depth, print current ticks, hide completed rows, include Playbook config in JSON export;
  - **Detail levels:** slots, sources, coverage, turn log;
  - **Sections & order:** 11 section toggles with hints and per-section page counts plus reorder controls;
  - **Defaults:** shows whether a build override exists, **Clear override** / **Use global default**, and a link to **Settings › Playbook**.
- **Below 1180px:** options collapse into an **Options** button that opens a bottom-sheet (`pb-options-sheet`, `role="dialog"`) with the same groups; the sticky toolbar and pager remain.
- **Sections (default smart handling):** 1 Summary & legality; 2 Party & team at a glance; 3 Party slots; 4 Team rules; 5 Acquisition route; 6 Shopping list; 7 Sources & evidence; 8 Author commentary & macros; 9 Build notes & optimizer record; 10 Pilot notes; 11 Simulator summary. Smart defaults: **Author commentary** is hidden when the build has no commentary; **Build notes** turns on automatically when the build has notes (unless overridden); the sources index is on by default; **Print current ticks** is off by default so printed boxes stay blank. Check-offs persist locally and privately per build with Reset/Undo; changing order/sections/settings is local to the build.
- **Export sheet:** one **Export Playbook** sheet with four options — **HTML** (`.playbook.html`), **Markdown** (copy/download `.playbook.md` with a preview modal and copy actions), **Build JSON** (`.atlas.json`, optional Playbook config) and **Playbook bundle** (`.playbook.json`). **Print / Save PDF** uses the browser print dialog with all numbered pages expanded.
- **Attribution:** colophon shows Shared/Edited badges, submitter credit, reviewer approval and provenance links when present.

---

## Codex + Data

![Codex](screenshots/codex.png)

Codex is a single search-first browser with three categories and a pinned **Data** tab:

- **Creatures** category: sub-tabs **Creatures, Traits, Spells, Relics, Specializations, Perks**.
- **Equipment** category: sub-tabs **Artifacts, Gem properties, Cards, Materials**.
- **World** category: sub-tabs **Scenarios, Reference**.
- **Data** (pinned): segmented **Overview | Data explorer**; `#/codex?tab=data` (and `/data`) defaults to **Data explorer** unless `dataView=overview`; the topbar/command center can open either.

Common tools: a single search-first header with `/` shortcut, views **All / Favorites / Recents** per tab (favorites/recents stored locally, up to 24 recent), a **Filters** button opening a filter panel with removable active chips and Reset, and quick filter chips. Pagination is 30 rows per page (load more).

- **Creatures:** default sort by family with a visual stat grid (`.codex-creature-grid`: CREATURE / HP / ATK / INT / DEF / SPD / TOTAL / TRAIT), 30 per page, A–Z rail when sorting by name; clicking opens a side detail drawer with favorite, prev/next (`[`/`]`), `Esc` close, stats, traits, sources and cross-links.
- **Traits / Spells / Relics / Specializations / Perks / Cards / Artifact & Gem properties:** filterable dense collections with source badges, facets, detail drawers and cross-links; trait/effect text renders inline status terms with micro-icons and hover/focus previews. Materials use an icon grid (`.codex-material-grid`). Unknown text stays explicit Unknown.
- **Scenarios:** grouped by category (realm, story, nether, gate, master, falsegod) with readiness badges (**Data-backed**, **Proxy template**, **Profile only**), RD/difficulty/enemy summary and a **Simulate →** link that opens Numbers with the most recent build (disabled when no build exists or for profile-only entries). Controls: **1,003** scenarios.
- **Reference:** 9 stacked tables with jump nav (324 rows): gods/realms, Avatars, guilds, False Gods, statuses, minions, realm properties, Nemesis modifiers and Favor ranks.
- **Data — Overview:** dynamic trust dashboard computed from loaded shards: six tiles (**99.6% sourced**, **867 simulatable**, **136 profile-only**, **7,612 records**, **1,362 creatures**, **1,003 scenarios**), source explanations, game-file text matches (4,055/4,055), **Open gaps** (10), system rules/footnotes, registry, Shared builds info and snapshot ledger.
- **Data — Data explorer:** category tiles **All 7,612**, the 10 gameplay shards, **Scenarios** (1,003) and **Reference 354** (= Codex 324 rows + 30 realms; counted separately), search with highlighted matches, source filters (**All sources / Game / Wiki / Game + Wiki / Unknown** with counts), sort, paged table and a record drawer with full text/rules with status icons, **Fields**, **Sources & acquisition**, **Open in Codex**, shard reference and a **Raw record JSON** expander with **Copy JSON**.

---

## Submit and community voting

![Submit](screenshots/submit.png)

Submit is a build-context workspace opened from the workspace bar **Submit** tab, a build's **⋯** menu (**Submit build…**) or a Submissions receipt. Route: `/build/<id>/submit` (the build is fixed; `/submit` redirects Home). Full schema, moderation, API and owner CLI details are in [../SUBMISSIONS.md](../SUBMISSIONS.md) and [BACKEND.md](BACKEND.md).

- **Three steps:** **1 Describe**, **2 Preview**, **3 Submit**.
- **Describe:** fixed build summary (**Edit in workbench**); required fields **Title** (3–70), **Credit** (2–60), **Era** (Story RD 1–64 / Post-story RD 65+ / Gate of the Gods RD 240+ / Guilds RD 415+), **Short summary** (20–160) and **Strategy & game plan** (80–4,000, combined author-text counter). Collapsed **More detail (optional):** Turn order (≤1,200), Macros (≤1,200), Stat priorities (≤800), Realm depth (optional 1–600) and Tags (up to 4 of the fixed 15). An optional **Supersedes** selector lists approved Shared builds/receipts as revision targets and shows the next revision number plus a live changed-fields `from → to` diff.
- **Preview:** public card preview, locally computed **Simulated evidence** charts, and the **Checks** rail: Ready/blocker count and five checks — **Roster**, **Spec**, **Legal**, **Duplicate**, **Evidence**; blockers jump to the relevant field/step, warnings are listed as reviewer-visible.
- **Submit:** summary, backend status, **Turnstile** widget when required (site key from `api-config.json` or `/health`), and **Submit build** / **Submit revision vN**. Sends `{ build, meta, turnstileToken }` to `POST /v1/atlas/submissions`. If offline/no backend, the action is disabled with "Submissions are offline — review backend is not configured"; blockers or duplicate checks also disable it.
- **Result:** confirmation **"In review"** with status chip, title, ID, submitted time, Supersedes/revision info, reviewer note when present, and actions **Open submission**, **Copy link**, **Submit another**, **Back to build**. Drafts persist per build (`siralim-atlas.submit-drafts.v2`); receipts persist at `siralim-atlas.submissions.v1`.
- **Statuses and revisions:** receipts stay **In review** until the backend updates them to **Approved**, **Needs changes** or **Declined** (synced via `GET /v1/atlas/submissions/{id}`); reviewer notes appear on receipts and the Shared page. A `needs_changes`/`Declined` build can be revised via **Resubmit revision** (`/build/<id>/submit?revise=<receiptId>`). There is no GitHub account, issue form, packet copy/paste or issue URL in the user flow.
- **Voting on Shared pages:** anonymous in-app up/down vote + optional emoji reaction via the backend; first ballot is Turnstile-verified and returns an HMAC-signed ballot token stored per submission on device; one ballot per submission, changeable/removable. Offline/snapshot mode shows cached counts and disables writes.

---

## Tutorial

See [TUTORIAL.md](TUTORIAL.md) for media, production and deep links. The Tutorial page at `#/tutorial` (Home toolbar and footer link) contains **one 1:35 walkthrough video** (12 chapters; music + bold captions, no voice-over; `tutorial-walkthrough` assets, `poster-walkthrough.jpg`, VTT/SRT, transcript; no second video or selector), **8 visual Quick Start cards** and **9 fully visual step-by-step guides** with links to real routes: Home (`#/`), Shared (`#/?tab=shared`), Compare (`#/compare`), Codex (`#/codex`), Data (`#/codex?tab=data`), Settings (`#/settings`), Sim & replay (`#/settings?section=sim`) and Tutorial (`#/tutorial`). Build-context flows (Workbench, Numbers/Replay, Optimize, Upgrade, Playbook, Submit) link Home plus on-page instructions instead of dead build ids; `?chapter=` deep links open a chapter paused. Videos never autoplay and `public/media/tutorial/**` is excluded from PWA precache so videos stream on demand. There is no onboarding anywhere in Atlas.

---

## Offline PWA, import/export and local data

- **Installable PWA:** manifest with shortcuts to **Builds** (`#/`), **Codex** (`#/codex`) and **Data** (`#/codex?tab=data`). Workbox precaches the app shell, route chunks, `api-config.json` and all `public/data/*.json` shards (8 MB per-file limit) and caches sprites/icons on demand (`atlas-sprites-v1`, up to 2,500 entries, 30 days); animation atlases use on-demand caches (`atlas-anim-manifest-v1` / `atlas-anim-v1`, 32 entries, 30 days). `sprites/**` (including `sprites/icons/**`), `anim/**`, `media/tutorial/**`, social images and the 404 page are excluded from install-time precache. First load needs a connection; afterward Home, Codex/Data, Numbers, Optimize, Compare, Playbook, Upgrade, Submit, Settings and Tutorial chrome work offline.
- **Saved builds** live only in this browser's `localStorage` (`siralim-atlas.builds.v1`), saved debounced and flushed on page hide/unload. There is no account or cloud sync; use Share (`SA1...` code/link), Export JSON or **Settings → Storage & backup** for backups.
- **Storage & backup:** export downloads `siralim-atlas-backup-YYYY-MM-DD.json` (saved builds + local preferences, including submission drafts/receipts under `siralim-atlas.*`, `siralim.atlas.*` and `atlas.*`); import previews counts/date/version/build names and requires **Replace local data** before replacing everything and reloading Home; the storage table lists 14 groups with scoped clearing; Danger zone offers reset settings only, delete saved builds only, or delete everything (with an optional backup export first).
- **Undo/Redo and delete:** per-build history keeps 50 steps; Delete removes a build permanently after confirmation (flush immediately; Undo cannot revive a deleted build). Export or duplicate first.
- **Storage unavailable/private mode:** the app works in memory for the session; autosave surfaces the failure and offers JSON export. Playbook check-offs and simulator/optimizer configs fall back safely.
- **Share/import formats:** Atlas share URL (`.../#/import/SA1...`), raw `SA1...` code and `.atlas.json` build export (including optional Playbook config in JSON exports); `.playbook.json` bundles can be pasted as Upgrade targets.
- **Community backend config:** `public/api-config.json` ships with the live Worker URL and public Turnstile site key. Empty/invalid `apiBaseUrl` disables every community call and uses committed snapshots/offline state. API caches and ballots live under `siralim-atlas.iru.*` / `siralim-atlas.iru.ballots.v1:<id>`, are excluded from backups and are cleared by Storage & backup. Atlas has no analytics, advertising, accounts or hidden admin auth. Root portfolio anonymous visit counts are separate (see [BACKEND.md](BACKEND.md)).
- **Data freshness:** every shard is versioned by snapshot date; rebuild with `npm run data` after refreshing snapshots (see [DATA.md](DATA.md)).
