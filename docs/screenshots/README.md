# Screenshots

Documentation captures for **v4.0.0 (Siralim Atlas — Siralim Ultimate Build Planner)**. Every PNG was captured from the real app (local Vite dev/preview server) with the four seeded demo Saved builds from [`scripts/tutorial/seed.mjs`](../../scripts/tutorial/seed.mjs) — Hell Knight Endgame, Animator Endgame, Pyromancer Endgame and Hell Knight Mid 4/6 — and the 2026-12-19 / build 20548371 snapshot.

- Desktop captures are **1440×900 at 1x**; `mobile-home.png` is **390×844 at 2x**.
- Every PNG is under **350 kB** (only captures over budget are palette-quantized with Pillow).
- **Shared screenshots use deterministic fixtures.** `shared.png`, `shared-inreview.png` and the Shared capture in the tutorial video use Playwright route interception (`scripts/tutorial/fixtures.mjs`) to return sample approved/in-review records and vote totals built from the seeded demo builds. They exist to show the real UI states; nothing is written to the live backend (`iru-api.iru-api.workers.dev`) and no test data is left in any database. Everywhere else the Shared tab and backend show honest empty states.
- The **tutorial video** is `public/media/tutorial/tutorial-walkthrough-1080p.mp4` (plus 720p, poster, VTT/SRT, `transcript.md`) — see [`public/media/tutorial/transcript.md`](../../public/media/tutorial/transcript.md).

## Files

| File | View |
| --- | --- |
| `home.png` | Home **Builds** command center: dense saved table (4 seeded builds) with Shared tab, Tutorial / Import / New build toolbar, search, sort, filters and per-row Open + actions menu |
| `command-palette.png` | **Ctrl+K command center** open on Home with query `compare`: Go / Builds / Codex / Actions scopes, typed result tabs and grouped Places, Build tools, Settings and Data tools results |
| `workbench.png` | Workbench **Sheet** tab: six-slot party roster with Innate / Fused / Artifact trait slots, markers, inline “open gear” chevron and the docked Inspector panel for Slot 01 |
| `setup-perks.png` | Workbench **Setup** workspace: searchable 43-specialization list with category filters, spec detail panel with role tags and mechanics, and the inline perk editor with ranks, Anointments and quick actions |
| `inline-gear.png` | Workbench **inline gear panel** expanded under Slot 01: artifact type selector, tier, stat/trick slots, artifact trait and the Nether / Spell Gems / Notes tabs |
| `team-planning.png` | Workbench **Team** workspace: spec summary, selected perks and Anointments, and planning tabs for Relics (ranks, bearers, costs), Cards, Guilds and Notes |
| `docked-picker.png` | Docked **creature picker** replacing an innate trait slot, filtered to `efreet`, with live hover preview and candidate rows showing innate traits and source labels |
| `fusion-picker.png` | Docked **fusion partner picker** for Slot 01 filtered to `asura`, with the fusion candidate highlighted and the live preview header (fused trait, effective class, averaged stats) |
| `numbers.png` | Numbers page (Hell Knight Endgame): auto-picked Caustic Reactor scenario, four hero tiles (damage to clear, turns to clear, survivability, consistency), turn chart, outcome bars and party list |
| `numbers-ladder.png` | Numbers **Run overrides** drawer: difficulty / objective / instability / level / turns / gear controls and the **Suggested benchmark ladder** (target pack, boss/Nether check, anchor depth) |
| `replay.png` | **Replay** route mid-playback: turn strip, ally and enemy sprites with HP and statuses, event narration, transport controls, speed selector and event timeline |
| `compare.png` | **Compare** arena board: 3 auto-picked saved builds (contender cards with Replay), scenario tabs, scenario leader / overall verdict banner and the three-column arena metrics |
| `compare-drawer.png` | Compare **Details** drawer open on the Why tab: overall verdict, training dummy / enemy attack / clear profiles, Pareto front, tradeoffs and fairness checks |
| `optimize.png` | **Optimize** results after a real Safe + Efreet family background job: Results header, outcome delta tiles (dummy damage, enemy survival, dummy TTK, weighted score), before/after chart, resulting party, top changes and Results ready job strip |
| `optimize-live.png` | **Optimize config + Q44 Phase Pipeline live stage** during a running job (51%): goal preset, candidate pool, 9/9 change rules, scoring weights, the live stage (species tiles, variant lanes, phase ribbon) and phase text / progress bar |
| `upgrade.png` | **Upgrade** Mid build with the saved Endgame target: target bar, target summary, selection presets, counts/costs and the Before → After diff grouped by slot |
| `upgrade-picker.png` | Upgrade **target combobox** open on the Saved tab: search, Same specialization group with “Same spec” cues, Other specializations group, and Shared / Paste tabs |
| `upgrade-paste.png` | Upgrade target combobox on the **Paste** tab with a real share code pasted: Legal badge, change counts and Load target preview |
| `playbook.png` | **Playbook** Compact sheet (22 pages) with sticky sheet options rail (progress, Paper & print, Detail levels, Sections & order, Defaults), toolbar (Snapshot, Share, Export, Print / Save PDF), pager and parchment cover |
| `playbook-export.png` | Playbook **Export Playbook** dialog: HTML, Markdown with Preview, build JSON (.atlas.json) and Playbook bundle (.playbook.json) options |
| `codex.png` | **Codex** Creatures tab: search row, category tabs (Creatures / Equipment / World), creature stat grid with class chips, bars, totals and trait/material columns |
| `codex-drawer.png` | Codex **creature detail drawer** (Abomination Brute): base stats with comparisons, innate trait with source chips, usage rows and Where to get it claims |
| `codex-data.png` | Codex **Data → Overview** trust dashboard: sourced %, simulatable vs profile-only scenarios, indexed records, creatures, scenarios, and collapsible coverage / methods / gaps blocks |
| `data-explorer.png` | Codex **Data → Data explorer** with a record drawer open: category grid, search, source filters and record fields, sources & acquisition claims and record ID |
| `scenarios.png` | Codex **Scenarios** list (World → Scenarios): Gate of the Gods entries with PROXY readiness badges, realm/depth/enemy summary lines and Simulate / detail actions |
| `settings-hub.png` | **Settings** full-page hub (default Storage & backup): grouped Play / Data / App rail, search, local data summary tiles, Export / Import backup and local data by group table |
| `settings-sim.png` | Settings **Sim & replay** section (`#/settings?section=sim`): ally level, turns, gear assumed, default scenario, realm depth, dummy HP/defense, baselines, replay speed and Restore defaults |
| `shared.png` | Home **Shared → Approved** tab with sample fixture records (2 approved + 2 in review): submitter, party sprites, reaction vote badges, stage/depth/tags and Open / Save a copy actions |
| `shared-inreview.png` | Home **Shared → In review** tab with sample pending fixture submissions: In review badges, spec/submitter byline, party, votes, stage/tags and Open action |
| `submit.png` | Build-context **Submit** (`#/build/demo_hk_end/submit`) step 1 Describe: build summary with party lineup, title/credit/era/summary/strategy fields, revision selector and Live preview rail |
| `submit-preview.png` | Submit step 2 **Preview** with filled demo metadata: public card, Readiness rail (5/5 fields, 0 errors), Simulated evidence tiles (dummy damage, TTK, survivability, consistency), model coverage and Checks |
| `tutorial.png` | **Tutorial** page top: single walkthrough video player (poster + play + chapters rail + 12 chapter links), Now playing row, download / captions chips and the visual Quick start grid |
| `tutorial-steps.png` | Tutorial page **Step-by-step tutorials** below the video: visual guide cards with real screenshots, numbered concise steps and route buttons |
| `mobile-home.png` | Phone Home (390×844 @2x): compact Builds rows, toolbar and three-tab bottom navigation (Builds / Compare / Codex) |

## Regenerate

Start a dev or preview server and point the capture script at it. The script defaults to `http://127.0.0.1:4342/`; use `--base=` or `BASE_URL` for another port (e.g. a preview server on `4195`):

```bash
# Vite dev server (default base)
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4342 --strictPort
node scripts/tutorial/capture-docs-screenshots.mjs

# Or a production preview (build first)
npx vite build
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4195 --strictPort
node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4195/
```

The script captures every desktop/mobile screenshot, then derives the 640×400 JPEG step visuals used by the Tutorial page (`public/media/tutorial/step-*.jpg`: home, setup, workbench/inline gear, numbers, compare, optimize live stage, upgrade, playbook, codex, settings, shared, submit) and finally captures the two Tutorial page screenshots. If you capture with `--only=tutorial` against a preview build, run `npx vite build` first so `dist/` contains the current `step-*.jpg` files.

Flags: `--only=home,codex` (comma-separated ids), `--out=<directory>`, `--base=<url>`, `--skip-visuals`, `--visuals-only`. Requirements: Node with Playwright Chromium and Python + Pillow (used to quantize PNGs over 350 kB and to resize JPEG step visuals). Screenshots are not part of the production build (`docs/` is not copied into `dist/`); the step JPEGs are and stay small (~0.35 MB total).

## Related tutorial assets

- `public/media/tutorial/tutorial-walkthrough-1080p.mp4` — 1:35 walkthrough (H.264 High / AAC, `1,362 creatures`, `747 spells`, `1,003 scenarios`), with `tutorial-walkthrough-720p.mp4`, `poster-walkthrough.jpg`, `tutorial-walkthrough.en.vtt`, `tutorial-walkthrough.en.srt` and `transcript.md`.
- `scripts/tutorial/README.md` — capture/build/verify pipeline for the video and tutorial page.
- `scripts/tutorial/verify-tutorial.mjs` — ffprobe/asset checks plus Playwright checks of `#/tutorial` and every linked route.
