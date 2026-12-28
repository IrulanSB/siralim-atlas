# Screenshots

Documentation captures for **v4.1.0 — Siralim Atlas (feedback update)**; **these screenshots predate v4.2.0 and v4.2.1 (and v4.2.3 and v4.3.0)** and have not yet been recaptured, so they can show stale copy/navigation (older 6-tab **Sheet · Team** or Edit-tab workspaces, Team → Gear/Spec & Perks panes, Party synergy matrix, footer Tutorial link, pre-v4.2 presets/charts, old Optimize theatre/job strip, untrimmed Owner copy, the local owner console instead of the in-app `#/owner` page, and no Sheet categories panel, header/category Acquisition checklist, 5-tab rail, gem quick-remove or Artifact ordering). The current v4.3.0 UI uses the Home/Builds/Codex nav, Builds/Shared/Compare tabs, six-tab workspace (**Sheet · Numbers · Optimize · Upgrade · Playbook · Acquisition**) and grouped boxes + Inspector editors; recapture every screenshot and tutorial visual in a media pass before presenting them as current. Every PNG was captured from the real app (local Vite dev/preview server) with the four seeded demo Saved builds from [`scripts/tutorial/seed.mjs`](../../scripts/tutorial/seed.mjs) — Hell Knight Endgame, Animator Endgame, Pyromancer Endgame and Hell Knight Mid 4/6 — and the 2026-12-19 / build 20548371 snapshot.

- Desktop captures are **1440×900 at 1x**; phone captures are **390×844 at 2x** (780×1688 PNG): `mobile-home.png`, `optimize-mobile.png`, `playbook-mobile.png` and `playbook-mobile-options.png`.
- Every PNG is **at or under 300 kB** (captures over budget are palette-quantized with Pillow).
- **Shared screenshots use deterministic fixtures.** `shared.png`, `shared-inreview.png` and the Shared capture in the tutorial video use Playwright route interception (`scripts/tutorial/fixtures.mjs`) to return sample approved/in-review records and vote totals built from the seeded demo builds. They exist to show the real UI states; nothing is written to the live backend (`iru-api.iru-api.workers.dev`) and no test data is left in any database. Everywhere else the Shared tab, Home pending badge and backend reads use honest empty responses (fixtures are blocked during capture).
- **`owner-console.png` is the real local PC-only owner console** (`tools/owner-console`, bound to `127.0.0.1`) captured from a read-only queue/detail view of the local backend (GET requests + selecting a queue row; no owner action is clicked and no token reaches the browser). If the console is not running, that capture is skipped with a warning.
- The **tutorial video** is `public/media/tutorial/tutorial-walkthrough-1080p.mp4` (plus 720p, poster, VTT/SRT, `transcript.md`) — see [`public/media/tutorial/transcript.md`](../../public/media/tutorial/transcript.md).

## Files

| File | View |
| --- | --- |
| `home.png` | Home **Builds** command center: Builds \| Shared segments, Tutorial / Import / New build toolbar, search/sort/filters and the compact saved table (4 seeded builds) with Open + row actions menu |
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
| `compare.png` | **Compare** arena board (topbar Compare active): 3 auto-picked saved builds, scenario tabs, scenario leader / overall verdict banner and three-column arena metrics; build workspaces use the 6-tab bar (Edit · Numbers · Optimize · Upgrade · Playbook · Submit) with Compare in the topbar |
| `compare-drawer.png` | Compare **Details** drawer open on the Why tab: verdict, training dummy / enemy attack / clear profiles, Pareto front, tradeoffs and fairness checks |
| `optimize.png` | **Optimize** results after a real Safe + Efreet family background job: best-result strip, full-width Results header, outcome delta tiles, before/after chart, resulting party, top changes and Results ready job strip |
| `optimize-live.png` | **Optimize** full-width desktop theatre mid-run: goal/pool/change rules rail beside the Q44 live stage (party tiles, variant lanes, phase ribbon, probe/candidate), phase text, Pause / Prev / Next / Replay stage controls, progress bar and job strip |
| `optimize-mobile.png` | **Optimize** phone stage (390×844 @2x): stacked readable live stage with Pause / Prev / Next / Replay controls, phase text and progress bar, plus the compact Results / Setup switch and job strip |
| `upgrade.png` | **Upgrade** Mid build with the saved Endgame target: target bar, target summary, selection presets, counts/costs, apply bar and the Before → After diff grouped by slot (collapsed groups) |
| `upgrade-picker.png` | Upgrade **target combobox** open on the Saved tab: search, the current build marked as this build, Same specialization group with “Same spec” cues, Other specializations group and Shared / Paste tabs |
| `upgrade-paste.png` | Upgrade target combobox on the **Paste** tab with a real share code pasted: Legal badge, change counts and Load target preview |
| `upgrade-reached.png` | **Upgrade target-reached** panel after applying the full target: “Applied 212 actions — now on target.”, Target reached headline, Legal badge, 0 differences proof, next-step actions (Run Optimize / Compare with target / Choose another target / Save as new build) and the expanded collapsed-diff **121 changed fields** list |
| `playbook.png` | **Playbook** Compact sheet (22 pages): sticky sheet-options rail (progress, Paper & print, Detail levels, Sections & order, Defaults), toolbar (Snapshot, Share, Export, Print / Save PDF), pager and parchment cover |
| `playbook-export.png` | Playbook **Export Playbook** dialog: HTML, Markdown with Preview, build JSON (.atlas.json) and Playbook bundle (.playbook.json) options |
| `playbook-mobile.png` | **Playbook mobile** (390×844 @2x): compact sticky toolbar (Options · Print / PDF · More), 44px Prev/Next pager with page title and stacked **At a glance** overview cards |
| `playbook-mobile-options.png` | Playbook mobile **Options sheet**: Sheet options dialog with 22 A4 pages count, Preset (Compact / Full), Jump to section list, checklist progress and Paper & print / Detail levels groups |
| `codex.png` | **Codex** Creatures tab: search row, category tabs (Creatures / Equipment / World), creature stat grid with class chips, bars, totals and trait/material columns |
| `codex-hover.png` | Codex **passive trait hover preview**: hovering a creature's trait opens the informational preview card below the whole row (no pointer capture) with trait text, source label and material |
| `codex-drawer.png` | Codex **creature detail drawer** (lean 560px sheet): identity strip, base stats with comparisons, innate trait with confidence + Open trait entry, usage slots, grouped Where to get it sources and footer pager/Favorite/Copy link |
| `codex-data.png` | Codex **Data → Overview** trust dashboard: sourced %, simulatable vs profile-only scenarios, indexed records, creatures, scenarios, and collapsible coverage / methods / gaps blocks |
| `data-explorer.png` | Codex **Data → Data explorer** with a record drawer open: category grid, search, source filters and record fields, sources & acquisition claims and record ID |
| `scenarios.png` | Codex **Scenarios** list (World → Scenarios): Gate of the Gods entries with PROXY readiness badges, realm/depth/enemy summary lines and Simulate / detail actions |
| `settings-hub.png` | **Settings** full-page hub (default Storage & backup): grouped Play / Data / App rail, search, local data summary tiles, Export / Import backup and local data by group table |
| `settings-sim.png` | Settings **Sim & replay** section (`#/settings?section=sim`): ally level, turns, gear assumed, default scenario, realm depth, dummy HP/defense, baselines, replay speed and Restore defaults |
| `shared.png` | Home **Shared → Approved** tab with sample fixture records (2 approved + 2 in review): submitter, party sprites, reaction vote badges, stage/depth/tags and Open / Save a copy actions |
| `shared-inreview.png` | Home **Shared → In review** tab with sample pending fixture submissions: In review badges, spec/submitter byline, party, votes, stage/tags and Open action |
| `submit.png` | Build-context **Submit** (`#/build/demo_hk_end/submit`) step 1 Describe: build summary with party lineup, title/credit/era/summary/strategy fields, revision selector and Live preview rail |
| `submit-preview.png` | Submit step 2 **Preview** with filled demo metadata: public card, Readiness rail (fields / errors), Simulated evidence tiles (dummy damage, TTK, survivability, consistency), model coverage and Checks |
| `tutorial.png` | **Tutorial** page top: single walkthrough video player (poster + play + chapter rail + 12 chapter links), Now playing row, download / captions chips, Quick start grid and step-by-step guides |
| `tutorial-steps.png` | Tutorial page **Step-by-step tutorials** below the video: visual guide cards with real screenshots, numbered concise steps and route buttons |
| `mobile-home.png` | Phone Home (390×844 @2x): compact Builds rows, Builds \| Shared segments, toolbar, search/sort/filters, footer links and the three-tab bottom navigation (Builds / Compare / Codex) |
| `owner-console.png` | **Owner console** (local PC only, `127.0.0.1`): read-only queue and selected submission detail with stat strip, status tabs, local-only badge and ADMIN ONLY review fields; real local backend data, no action triggered |

New in the feedback update: `sheet-artifact-picker.png`, `codex-hover.png`, `upgrade-reached.png`, `optimize-mobile.png`, `playbook-mobile.png`, `playbook-mobile-options.png` and `owner-console.png`.

## Tutorial step visuals derived from these captures

`capture-docs-screenshots.mjs` resizes 12 fresh captures into the 640×400 JPEG visuals in `public/media/tutorial/`:

| Step visual | Derived from |
| --- | --- |
| `step-home.jpg` | `home.png` |
| `step-setup.jpg` | `setup-perks.png` |
| `step-workbench.jpg` | `inline-gear.png` (Team → Gear party strip + fixed editor) |
| `step-numbers.jpg` | `numbers.png` |
| `step-compare.jpg` | `compare.png` |
| `step-optimize.jpg` | `optimize-live.png` |
| `step-upgrade.jpg` | `upgrade.png` |
| `step-playbook.jpg` | `playbook.png` |
| `step-codex.jpg` | `codex.png` |
| `step-settings.jpg` | `settings-hub.png` |
| `step-shared.jpg` | `shared.png` |
| `step-submit.jpg` | `submit-preview.png` |

## Regenerate

Start a dev or preview server and point the capture script at it. The script defaults to `http://127.0.0.1:4342/`; use `--base=` or `BASE_URL` for another port (e.g. a preview server on `4195`). For `owner-console.png`, start the local owner console (`node tools/owner-console/server.mjs --port 8788`, default `http://127.0.0.1:8788/`) or pass `--owner-url=`; without it that one shot is skipped.

```bash
# Vite dev server (default base)
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4342 --strictPort

# Local owner console in another terminal (optional, for owner-console.png)
node tools/owner-console/server.mjs --port 8788

node scripts/tutorial/capture-docs-screenshots.mjs

# Or a production preview (build first so the Tutorial page + step JPEGs are current)
npx vite build
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4195 --strictPort
node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4195/
```

The script captures every desktop/mobile screenshot, derives the 640×400 JPEG step visuals, and finally captures the two Tutorial page screenshots. If you capture with `--only=tutorial` against a preview build, run `npx vite build` first so `dist/` contains the current `step-*.jpg` files.

Flags: `--only=home,codex` (comma-separated ids), `--out=<directory>`, `--base=<url>`, `--owner-url=<url>`, `--skip-visuals`, `--visuals-only`. Requirements: Node with Playwright Chromium and Python + Pillow (used to quantize PNGs over 300 kB and to resize JPEG step visuals). Screenshots are not part of the production build (`docs/` is not copied into `dist/`); the step JPEGs are and stay small (~0.35 MB total).

## Root-site assets

The root portfolio landing page (`irulansb.github.io`, cloned separately) keeps stable asset filenames. After recapturing, resize and compress these into `root-site/assets/` (1200×750, ≤300 kB each; keep `fe-field-guide.png` untouched):

| Root-site file | Source capture |
| --- | --- |
| `atlas-workbench.png` | `workbench.png` (hero) |
| `atlas-setup.png` | `setup-perks.png` |
| `atlas-codex.png` | `codex.png` |
| `atlas-numbers.png` | `numbers.png` |
| `atlas-playbook.png` | `playbook.png` |

## Related tutorial assets

- `public/media/tutorial/tutorial-walkthrough-1080p.mp4` — 1:35 walkthrough (H.264 High / AAC), with `tutorial-walkthrough-720p.mp4`, `poster-walkthrough.jpg`, `tutorial-walkthrough.en.vtt`, `tutorial-walkthrough.en.srt` and `transcript.md`.
- `scripts/tutorial/README.md` — capture/build/verify pipeline for the video and tutorial page.
- `scripts/tutorial/verify-tutorial.mjs` — ffprobe/asset checks plus Playwright checks of `#/tutorial` and every linked route.
