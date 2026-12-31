# Screenshots

Documentation captures for **v4.1.0 - Siralim Atlas (feedback update)**; **these screenshots predate v4.2.0 through v4.11 and the unreleased post-v4.11.0 main batch** and have not yet been recaptured, so they show stale copy/navigation/layout (Home/Builds/Codex text nav, old footer, 6-tab Sheet/Team or Edit-tab workspaces, drawers/segments/menus, pre-v4.2 charts, old Optimize theatre/job strip, untrimmed Owner copy, local owner console instead of in-app `#/owner`, no header-free visual boxes/scoped hover cards/gem-property combobox/master-detail rails, no v4.6 storage usage meter/Free space safely/Clear optimizer data, no v4.7 IndexedDB builds/snapshots/export reminder/Browser storage estimate, no v4.8 Storage Health panel/topbar Save chip/journal/separate snapshots DB/delete Undo, no auto-backup opt-in/Account versions+trash, no Numbers sticky compact toolbar, no Welcome Home at `#/`, no one-page Numbers jump rail, no numbered Settings flow/automatic persistence, no phase-first Acquisition route, no topbar order Saved chip → Shortcuts → Account → Settings). Live **v4.11.0** has the Upgrade wizard as the 7th Numbers sub-tab, 4-tab workspace nav, Spec & Perks box redesign and sticky compact 7-tab toolbar; **unreleased main** (not yet deployed) changes `#/` to the animated **Welcome Home** (Eternal Carousel Director's Cut + Your Atlas dashboard) with the **Builds landing** at `#/builds`, `/showcase/:slug`, one-page **Numbers** with 8 sections (Overview · Timeline · Breakdown · Advisor · Coverage · Log · Optimize · Upgrade) and a sticky jump rail, topbar Saved chip → Shortcuts → Account → Settings (Jobs removed, single Saved chip, lucide icons), contextual-only keyword lookup, numbered Settings storage flow with automatic persistent storage, phase-first Acquisition, and unified shortcuts. Both use the icon-only Builds/Codex topbar with pure Search icon + minimal GitHub+Owner footer, Builds/Shared/Compare tabs with master-detail preview rails, approved-only Shared, four-tab workspace (**Sheet · Numbers · Playbook · Acquisition**) with 9 header-free visual boxes + Inspector-hosted notes/editors + roster-row ContextMenu, collapsible Codex/Compare rails, Codex Fusion glossary + Fusion base stats formula, Storage Health panel, and lean copy. Recapture in a media pass before presenting screenshots as current. The **Tutorial page, walkthrough media, step visuals, `tutorial.png`/`tutorial-steps.png` and the `scripts/tutorial/` capture/verify pipeline were removed in v4.4**; the remaining 39 PNGs were captured from the real app (local Vite dev/preview server) with the four seeded demo Saved builds from [`scripts/lib/seed.mjs`](../../scripts/lib/seed.mjs) — Hell Knight Endgame, Animator Endgame, Pyromancer Endgame and Hell Knight Mid 4/6 — and the 2026-12-19 / build 20548371 snapshot.

- Desktop captures are **1440×900 at 1x**; phone captures are **390×844 at 2x** (780×1688 PNG): `mobile-home.png`, `optimize-mobile.png`, `playbook-mobile.png` and `playbook-mobile-options.png`.
- Every PNG is **at or under 300 kB** (captures over budget are palette-quantized with Pillow).
- **Shared screenshots used deterministic fixtures** via Playwright route interception (the old `scripts/tutorial/fixtures.mjs` was removed in v4.4) to show sample approved/in-review records built from the seeded demo builds. They exist to show real UI states; nothing is written to the live backend and no test data is left in any database. v4.4 Shared is approved-only (no in-review/status segments), so `shared-inreview.png` shows removed UI.
- **`owner-console.png` is the real local PC-only owner console** (`tools/owner-console`, bound to `127.0.0.1`) captured from a read-only queue/detail view of the local backend (GET requests + selecting a queue row; no owner action is clicked and no token reaches the browser).
- Tutorial video/transcript (`public/media/tutorial/**`) and step JPEGs were deleted in v4.4; no tutorial capture/verify script remains.

## Files

| File | View |
| --- | --- |
| `home.png` | v4.1 Home **Builds** capture: Builds \| Shared segments, Tutorial / Import / New build toolbar, search/sort/filters and compact saved table (4 seeded builds) — stale since v4.4 Builds landing/approved-only Shared/master-detail rail; current main splits Welcome Home (`#/`) and Builds (`#/builds`) |
| `command-palette.png` | **Ctrl+K command center** open on Home with query `compare`: Go / Builds / Codex / Actions scopes, typed result tabs and grouped Places, Build tools, Settings and Data tools results |
| `workbench.png` | Workbench **Sheet** view: six-slot party roster with Innate / Fused / Artifact trait slots, markers and the Inspector dock for Slot 01 (no inline gear panel; gear lives in Team → Gear) |
| `setup-perks.png` | Workbench **Team → Spec & Perks**: searchable 43-specialization list with category filters, spec detail panel with role tags/mechanics and the inline perk editor with ranks, Anointments and quick actions (no Recommended picks) |
| `inline-gear.png` | Workbench **Team → Gear** (replaces the old inline gear panel): six-slot party strip above the fixed **Artifact \| Nether \| Spell Gems \| Notes** editor, with Copy gear / Paste gear / Slot menu |
| `sheet-artifact-picker.png` | Workbench **Sheet Artifact trait picker**: clicking an Artifact trait on the Sheet opens the docked trait picker (search `dance`) with the live preview panel, matches and current-trait check |
| `team-planning.png` | Workbench **Team → Relics**: team summary (spec, points, Anointments, ranked perk chips), Relics planning list with rank/bearer/cost and the Gear · Spec & Perks · Relics · Cards · Guilds · Notes tabs |
| `docked-picker.png` | Docked **creature picker** replacing an innate trait slot, filtered to `efreet`, with the fixed 150px preview band + animation well, candidate rows and source labels |
| `fusion-picker.png` | Docked **fusion partner picker** for Slot 01 filtered to `asura`, with the live preview band (fused trait, effective class, base stats) and the highlighted fusion candidate |
| `numbers.png` | Numbers page (Hell Knight Endgame): auto-picked Caustic Reactor scenario, four hero tiles (damage to clear, turns to clear, survivability, consistency), turn chart, outcome bars and party list |
| `numbers-ladder.png` | Numbers **Run overrides** drawer: difficulty / objective / instability / level / turns / gear controls and the **Suggested benchmark ladder** (target pack, boss/Nether check, anchor depth) |
| `replay.png` | **Replay** route mid-playback: mode-aware outcome banner (**CLEARED · 1 turn · 2 deaths · Enemy HP 0%**, Clear PASS, Expected run), truthful Turn 1 of 1, Defeated overlay, enemy/cast markers, narrated event, transport/speed controls and event timeline |
| `compare.png` | **Compare** arena board (topbar Compare active): 3 auto-picked saved builds, scenario tabs, scenario leader / overall verdict banner and three-column arena metrics; old capture shows the pre-v4.9 6-tab bar (current workspace bar is 4 tabs: Sheet · Numbers · Playbook · Acquisition; on main Optimize + Upgrade are embedded one-page Numbers sections, sub-tabs on live v4.11.0) with Compare in the topbar |
| `compare-drawer.png` | Compare **Details** drawer open on the Why tab: verdict, training dummy / enemy attack / clear profiles, Pareto front, tradeoffs and fairness checks |
| `optimize.png` | **Optimize** results after a real Safe + Efreet family background job: best-result strip, full-width Results header, outcome delta tiles, before/after chart, resulting party, top changes and Results ready job strip |
| `optimize-live.png` | **Optimize** full-width desktop theatre mid-run: goal/pool/change rules rail beside the Q44 live stage (party tiles, variant lanes, phase ribbon, probe/candidate), phase text, Pause / Prev / Next / Replay stage controls, progress bar and job strip |
| `optimize-mobile.png` | **Optimize** phone stage (390×844 @2x): stacked readable live stage with Pause / Prev / Next / Replay controls, phase text and progress bar, plus the compact Results / Setup switch and job strip |
| `upgrade.png` | **Upgrade** Mid build with the saved Endgame target: target bar, target summary, selection presets, counts/costs, apply bar and the Before → After diff grouped by slot (collapsed groups) |
| `upgrade-picker.png` | Upgrade **target combobox** open on the Saved tab: search, the current build marked as this build, Same specialization group with “Same spec” cues, Other specializations group and Shared / Paste tabs |
| `upgrade-paste.png` | Upgrade target combobox on the **Paste** tab with a real share code pasted: Legal badge, change counts and Load target preview |
| `upgrade-reached.png` | **Upgrade target-reached** panel after applying the full target: “Applied 212 actions — now on target.”, Target reached headline, Legal badge, 0 differences proof, next-step actions (Run Optimize / Compare with target / Choose another target / Save as new build) and the expanded collapsed-diff **121 changed fields** list |
| `playbook.png` | **Playbook** Compact sheet (22 pages): sticky sheet-options rail (progress, Paper & print, Detail levels, Sections & order, Defaults), toolbar (Snapshot, Share, Export, Print / Save PDF), pager and parchment cover |
| `playbook-export.png` | v4.1 Playbook **Export Playbook** dialog: HTML, Markdown with Preview, old build JSON (.atlas.json) and Playbook bundle (.playbook.json) options — stale since v4.4 dropped Build JSON (3 formats remain) |
| `playbook-mobile.png` | **Playbook mobile** (390×844 @2x): compact sticky toolbar (Options · Print / PDF · More), 44px Prev/Next pager with page title and stacked **At a glance** overview cards |
| `playbook-mobile-options.png` | Playbook mobile **Options sheet**: Sheet options dialog with 22 A4 pages count, Preset (Compact / Full), Jump to section list, checklist progress and Paper & print / Detail levels groups |
| `codex.png` | **Codex** Creatures tab: search row, category tabs (Creatures / Equipment / World), creature stat grid with class chips, bars, totals and trait/material columns |
| `codex-hover.png` | Codex **passive trait hover preview**: hovering a creature's trait opens the informational preview card below the whole row (no pointer capture) with trait text, source label and material |
| `codex-drawer.png` | Codex **creature detail drawer** (lean 560px sheet): identity strip, base stats with comparisons, innate trait with confidence + Open trait entry, usage slots, grouped Where to get it sources and footer pager/Favorite/Copy link |
| `codex-data.png` | Codex **Data → Overview** trust dashboard: sourced %, simulatable vs profile-only scenarios, indexed records, creatures, scenarios, and collapsible coverage / methods / gaps blocks |
| `data-explorer.png` | Codex **Data → Data explorer** with a record drawer open: category grid, search, source filters and record fields, sources & acquisition claims and record ID |
| `scenarios.png` | Codex **Scenarios** list (World → Scenarios): Gate of the Gods entries with PROXY readiness badges, realm/depth/enemy summary lines and Simulate / detail actions |
| `settings-hub.png` | **Settings** full-page hub (old default Storage & backup layout): grouped Play / Data / App rail, search, local data summary tiles, Export / Import backup and local data by group table — stale since the unreleased main numbered flow (Storage Health overview → 1 On this device → 2 Backup & restore → 3 Browser storage & cleanup → 4 Install as an app → Danger zone) |
| `settings-sim.png` | Settings **Sim & replay** section (`#/settings?section=sim`): ally level, turns, gear assumed, default scenario, realm depth, dummy HP/defense, baselines, replay speed and Restore defaults |
| `shared.png` | v4.1 Home **Shared → Approved** capture (old status segments; v4.4 Shared is approved-only with master-detail preview rail) |
| `shared-inreview.png` | v4.1 Home **Shared → In review** capture — removed UI in v4.4 (public Shared no longer fetches or shows pending/in-review rows) |
| `submit.png` | Build-context **Submit** (`#/build/demo_hk_end/submit`) step 1 Describe: build summary with party lineup, title/credit/era/summary/strategy fields, revision selector and Live preview rail |
| `submit-preview.png` | Submit step 2 **Preview** with filled demo metadata: public card, Readiness rail (fields / errors), Simulated evidence tiles (dummy damage, TTK, survivability, consistency), model coverage and Checks |
| `mobile-home.png` | v4.1 Phone Home (390×844 @2x) capture: Builds rows, old Shared segments, footer links and old bottom navigation — stale since v4.4 icon-only Builds/Codex bottom nav |
| `owner-console.png` | **Owner console** (local PC only, `127.0.0.1`): read-only queue and selected submission detail with stat strip, status tabs, local-only badge and ADMIN ONLY review fields; real local backend data, no action triggered |

New in the feedback update: `sheet-artifact-picker.png`, `codex-hover.png`, `upgrade-reached.png`, `optimize-mobile.png`, `playbook-mobile.png`, `playbook-mobile-options.png` and `owner-console.png`.

## Regenerate

The old capture/verify pipeline (`scripts/tutorial/capture-docs-screenshots.mjs`, `capture-kit.mjs`, `fixtures.mjs`, `capture-tutorial.mjs`, `verify-tutorial.mjs`, video/music/overlay scripts) was **removed in v4.4** together with the Tutorial page and media. A fresh screenshot capture script/pass will need to be created for the v4.4–v4.11 UI and the unreleased main batch (Welcome Home, one-page Numbers, numbered Settings, phase-first Acquisition); `scripts/lib/seed.mjs` remains for seeding demo builds, and `scripts/smoke.mjs` covers current UI behavior (not screenshots). Screenshots are not part of the production build (`docs/` is not copied into `dist/`).

## Root-site assets

The root portfolio landing page (`irulansb.github.io`, cloned separately) keeps stable asset filenames. After recapturing, resize and compress these into `root-site/assets/` (1200×750, ≤300 kB each; keep `fe-field-guide.png` untouched):

| Root-site file | Source capture |
| --- | --- |
| `atlas-workbench.png` | `workbench.png` (hero) |
| `atlas-setup.png` | `setup-perks.png` |
| `atlas-codex.png` | `codex.png` |
| `atlas-numbers.png` | `numbers.png` |
| `atlas-playbook.png` | `playbook.png` |

## Related assets

Tutorial assets and the entire `scripts/tutorial/` directory were removed in v4.4 (no walkthrough video, poster, captions, transcript, step visuals or tutorial route remain). The root-site portfolio repo (separate) still has its own tutorial CTA to update there.
