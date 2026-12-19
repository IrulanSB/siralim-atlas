# Siralim Atlas — Siralim Ultimate 2.0 Build Planner & Sourcebook

A standalone, offline-first build planner and sourcing companion for **Siralim Ultimate 2.0** (fan-made, unaffiliated with Thylacine Studios). Plan a six-creature party, socket Artifacts and Spell Gems, choose specializations, perks, Anointments, Relics and card targets — then read or print a clean plan sheet with a source card for every chosen item.

**Live:** https://irulansb.github.io/siralim-atlas/ — installable PWA, works on phone and desktop.

The UI is a flat, dense planner in the spirit of Path of Building: a compact build list, a three-pane workbench (party rail / editor / sources + checks), a single-bar Codex browser, and a printable plan sheet. No hero pages or decorative cards.

**What it is:** a legality-checked loadout sheet plus a per-item “where to get it” guide, with evidence and confidence on every claim — and a **Build library of 430 presets** (10 per specialization: leveling → maxed endgame) plus a credited index of 16 proven community builds.

**What it is not:** a combat simulator, damage calculator, optimizer, save editor, owned-collection tracker, or sync service. Unknown data stays visibly unknown.

## Quick start

```bash
npm install
npm run dev        # local dev server (Vite)
npm run build      # type-check + production build into dist/
npm run preview    # preview the production build
npm test           # Vitest core + data integrity tests
npm run data       # rebuild public/data/*.json and validate the shards
```

End-to-end smoke checks use Playwright's Chromium against a preview build:

```bash
npm run build
npm run preview -- --port 4173    # leave running in another terminal
npm run smoke                     # screenshots + interaction checks -> test-results/
```

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

## Using it

- **Builds** (`#/`): two tabs — **Build library** (430 presets, filter by specialization and stage, open details, one-click “Use build”) and **My builds** (local list with party, legality and actions; saved in this browser's `localStorage`; create, duplicate, delete, export `.atlas.json`, or import a file / share code / share link).
- **Workbench** (`#/build/:id`):
  - **Party rail**: six ordered slots plus Team & rules.
  - **Per slot**: creature, fusion partner, innate/fused/artifact/nether traits, Artifact (type, tier, stat/trick/trait/spell/nether slots), Nether Stone blueprint, Spell Gems (spell, tier, properties), notes.
  - **Team & rules**: specialization, perk ranks, Anointments (Royal cap rules included), Relics and ranks, card-set targets, guild-rank targets, build notes.
  - **Sources panel**: a per-item source card stack for the selected item or every selected item in the slot.
  - **Checks panel**: hard errors vs soft warnings. It checks slot unlocks, material categories, gem class/duplicate/property limits, non-stacking trait conflicts, Anointment caps and eligibility, Relic duplicates and attunement, and more. It does not judge combat strength.
- **Plan sheet** (`#/build/:id/plan`): printable light-paper sheet with the full loadout, team rules, legality summary, every selected item's source cards, Markdown copy, JSON export, share link/code and print-to-PDF.
- **Codex** (`#/codex`): search bar + tab strip over dense rows for creatures, traits, spells, artifact materials, gem properties, relics, specializations, perks, card sets, and a reference tab (gods, realms, avatars, guilds, False Gods, statuses, minions, realm properties, nemesis modifiers, favor ranks).
- **Data & sources** (`#/data`): game-file verification table, snapshot ledger, coverage table, rules footnotes, open gaps and the source registry.

### Build library (430 presets)

Every one of the 43 specializations has 10 presets, generated from the 2.0 snapshot and checked by the planner's own validator (zero errors, zero warnings):

| # | Preset | Stage | Realm Depth | What it is |
| --- | --- | --- | --- | --- |
| 1 | **Story Start** | Leveling | **RD 1–25** | Canonical starter pair + early-realm creatures (all from the opening ~20 depths), tier-5 Artifacts, small perk budget. No Relics, Anointments, cards or Guild ranks. |
| 2 | **Campaign Carry** | Leveling | **RD 25–64** | Switch around RD 25: tier-15 Artifacts (Trait Slot opens), two fused slots, ~300 perk points. Pushes the story to RD 64. |
| 3 | **Post-Story Push** | Midgame | **RD 65–239** | Switch at RD 65 when the story is complete and the Reliquary project opens; cores whose creatures come online later switch at RD 75–90 (Life Wall 75; Brownie, Phase Warrior and Animatus/Herbling cores 75–90). Tier-35 Artifacts, three Relics, one card target, ~700 perk points. No Anointments yet. **Antiquarian** has no starters: its first two presets are early-Reliquary steps at RD 65–90 and RD 90–239. |
| 4 | **No-Guild Champion** | Endgame | **RD 240–414** | Switch at RD 240 once every creature has a tier-50 Artifact with the post-50 Nether upgrade (~604.5k Brimstone total) and Relics are ranked (rank 80, ~2.1M Piety total). Full core, card target, ~1500 perk points, no Anointments or Guild rank. Strongest setup before RD 415. |
| 5–7 | **Endgame · three cores** | Endgame | **RD 415+** | Switch at RD 415 (effectively 416+) after the RD 415 Nether Boss and a Guild project unlock Guilds: five Anointments, Guild rank 30, card targets, maxed gear. |
| 8 | **Boss Slayer** | Endgame | **RD 415+** | Defensive core with survival Anointments (Last Stand, Ascendant, Shining Force, Singleton…) for bosses, False Gods, Gate of the Gods difficulty pushes and RI5 farming. |
| 9 | **Avatar Ascendant** | Endgame | **RD 415+** (Fanatic **RD 240+**) | 4080 / Genaros / Shallan + three Godspawn; non-Fanatic specs need Army of Gods (Guilds, RD 415). Fanatic fields three Avatars natively (buying Army of Gods as a perk for the second slot) and can switch at RD 240–245 once the Gate of the Gods project and Godspawn Hearts are done. Deprived gets a non-Avatar endgame variant instead. |
| 10 | **Ascended Zenith** | Endgame | **RD 415+ · Ascended** | RD 415 is only the floor and the preset is requirement-gated: Ascend the specialization first (30 gods at Difficulty 10+ at the Gate of the Gods with it; Caliban optional). Then maxed card targets, Guild rank 50, Ascension perk, ~2400 perk points. Royal fields 20 Anointments. Deep-endgame guidance goes to RD 540+ and beyond (build-specific materials at RD 540; Zantai 590/591; Thylacine 941) — not a universal gate. |

Each preset stores a **depth plan** (`switchAt`, `pushTo`, requirements checklist, next upgrade). The library lists the RD band next to every preset, the Details sheet shows a "Switch in at RD X · pushes to RD Y" banner with requirements and a **Next upgrade** button, and the modal shows the full 10-step progression path for that specialization with clickable steps. The same depth plan and "Next upgrade" hint are written into each build's notes, so they also appear on the plan sheet and Markdown export.

Realm Depth milestones used for the ranges (from the 2.0 wiki, game Codex and the community build directory): Otherworld Portals at RD 30; Reliquary and Refinery systems around RD 40; **Power level-up at the Fusion Lab unlocks at RD 43** (new recruits jump straight to your highest level); story ends at RD 64 (post-story and Reliquary project at RD 65); first Nether Boss at RD 70 and tier-1 Nether Bosses every 5 depths through RD 240; Gate of the Gods project at RD 240; Guilds, Anointments and False Gods unlock at RD 415 (Guild project turn-in at 415/416); the third Scylla material at RD 540 (build-specific); experienced players push well past that. No separate character level exists — creature levels follow your highest Realm Depth. Ranges are planning guidance, not a combat simulation.

- Per-specialization restrictions are honored: **Pariah** uses 3 creatures with 3 empty slots; **Deprived** uses no fusions, Relics or Avatars; **Royal** has no perks of its own — leveling and pre-Guild presets have zero perks/Anointments, non-Zenith endgame presets buy Master of All (1500 pts, +10 Anointments = 15), and only Ascended Zenith adds Highborn (the Ascension perk, 20 Anointments). Before RD 415 Royal presets work in Royal Mode only, since normal saves unlock Royal last. **Antiquarian** has no starter creatures: unlock its project after awakening 10 Relics; its first two presets note that requirement, are labelled as early-Reliquary setups, and equip 2 Relics (rank 10) and 4 Relics (rank 25) so its Relic perks actually do something.
- Stage-appropriate, core-accurate presets: the Animatus, Herbling and Guardian cores are only used by Animator, Grovetender and Mermaid (their signature creature is specialization-exclusive); Anointment-dependent cores (Chain Lightning, Occultist Triad, Holiday Spirit, Guardian, Herbling, Shade) never appear before Guilds; Post-Story Push only picks cores whose creatures are available by RD 65–90 and No-Guild Champion avoids Guild creatures, Avatar cores and the Gods core. Leveling rosters draw only on each spec's starter pair plus creatures from the opening ~20 Realm Depths. The generator enforces each community core's mandatory pieces: We Are Pack on phase/diabolic/brownie/chain cores, Nightstalker on the Shade core, Anger Management on the Guardian core, Summon Belphegor + Anger Management on the Herbling core, Army of Gods on the Gods core for non-Fanatic specs (Fanatic buys Army of Gods rank 2 as a perk when fielding three Avatars), Chain Lightning in Styx Banshee's Artifact Spell Slot with Summon Animated Gem equipped, Stellar Flare / False Beliefs in the Phase Warriors' Artifact Spell Slots, shared damaging Spell Gems across the Occultist Triad, Evolution in Necro Grimoire's Artifact Spell Slot, and Trainer sigils (Master of Phase Warriors / Master of Occultists / Master of Brownies) socketed in the right slots — all written into each core's summary and notes. Non-stacking traits are never auto-picked twice across a party.
- The 12 team cores are inspired by public community builds (Phase Warrior Siegemaster by Oscanius757, Chain Lightning Evoker by Overzealous, Occultist Evoker by Westrah, Holiday Spirit Purgatorian / Brownie Hell Knight / Guardian Mermaid / Animatus Animator by HideoKojima and others, Herbling Grovetender by AlienPrimate, Shade Inquisitor by Westrah) — credited in each preset's notes. Perks, Artifacts, Relics and Nether targets are generated from the snapshot, and remaining Spell Gems use class-appropriate fill, so treat presets as strong starting plans to tune, not simulated DPS proofs.
- Below the presets, the library lists **16 proven community builds** from Gamer of Passion's Community Build Directory (stage, tested Realm Depth, credited authors, external Siralim Planner links).

### Moving builds between computer and phone

There is **no account, server, or automatic sync**. Saves stay in the browser where you made them. To move a build, use **Plan sheet → Share** (link or `SA1…` code) or **Export JSON**, then paste/import it on the other device. The app is an installable PWA and works offline after the first load.

## Data snapshot

- Snapshot: `2026-12-19` · ruleset: **2.0 only**.
- Canonical text source: the locally installed game at `C:\Program Files (x86)\Steam\steamapps\common\Siralim Ultimate` (Steam build `20548371`, localization CSVs captured 2026-12-19). `pipeline/capture_snapshot.py` extracts English gameplay strings into `data/snapshots/2026-12-19/game/*.json`; nothing downstream reads the game install.
- Public snapshot inputs committed under `data/snapshots/2026-12-19/`:
  - **Siralim Ultimate Compendium** spreadsheet (Version 2.0 tabs: Traits, Spells, Relics, Cards, God Shops, Riddles, Avatar Reference Sheet, Blessings, Realm Properties, Nemesis Modifiers, Favor Ranks).
  - **Siralim 2.0 Creatures** spreadsheet (new creature → class/race/trait/material/realm/mastery mapping).
  - **Structured Compendium** normalized data + index (game strings, feature tags/slots, perks, specializations, relics, cards, statuses, minions, realm properties).
  - **Rover Microver Siralim Ultimate API** base-game `creatures.csv` + `spells.csv` (sources, base stats, sprites) and spell sources.
  - Curated rule summaries in `data/curated/*.json` with evidence noted per fact (e.g., Artifact tier costs, Reliquary costs, Royal Anointment caps, False God pools from the wiki/Guilds page, 2.0 patch notes).
- Sprites are the community API's battle sprites in `public/sprites/` (1,198 files). Creatures without a sprite (mostly new 2.0 creatures) show a class-colored monogram, never a fabricated image.

### Game-file verification

Planner text is matched against the English strings of the installed 2.0 build (`data/snapshots/2026-12-19/game/*.json`) rather than trusted from community sheets:

| Catalog | Matched to game strings |
| --- | --- |
| Trait texts | 1,780 / 1,780 |
| Spell texts | 747 / 747 |
| Perk texts | 661 / 661 (221 keep the Structured Compendium's per-rank / “Maximum Bonus” annotation when the base wording matches; outdated community wording is replaced by the game string) |
| Card set effects | 465 / 465 |
| Relic rank effects | 310 / 310 (one 2.0 key alias: god `4080` → `ROBO`) |
| Artifact materials | 64 / 64 |
| Spell Gem properties | 28 / 28 |
| **Total** | **4,055 / 4,055** |

Names are matched against local game strings too: creature names 1,395/1,399, trait names 1,780/1,780, spell names 747/747, perk names 661/661, material names 1,732/1,738 (canonical names from `items.csv` `L_MAT_*`), card-set names 155/155. The live counts are recorded in `meta.textConfidence` and shown on the Data page.

What the localization files do **not** contain — creature base stats, habitats/sources, card collection thresholds, shop tiers — still comes from the cited 2.0 wiki, 2.0 Creatures sheet, Compendium and Rover API, and keeps its Community badge. Splitting verified game text from community-sourced tables is deliberate.

### Snapshot at a glance

| Measure | Value |
| --- | --- |
| Indexed records (10 shards) | 6,646 |
| Records with at least one known way to obtain them | 6,232 (93.8%) |
| Records with only an explicit Unknown acquisition card | 414 (42 special/boss creatures — 35 of them identified as Nether Bosses — + 82 new 2.0 spells with no documented specific source yet + 290 Rodian Mastery/Backer/boss trait materials with no standard source) |
| Trait texts verified against local 2.0 strings | 1,780 / 1,780 |
| Spell texts verified against local 2.0 strings | 747 / 747 |
| All planner texts matched to local 2.0 game strings | 4,055 / 4,055 (traits, spells, perks, card effects, relic ranks, artifact mods, gem properties) |

### Confidence model

| Badge | Meaning |
| --- | --- |
| **Verified** | Read directly from the installed 2.0 build / in-game text. |
| **Official** | Official 2.0 patch notes or developer material. |
| **Community** | Compendium, wiki, Rover API or Structured Compendium with a traceable citation. |
| **Unknown** | Not documented in our sources. Left as a gap; never guessed. |

Coverage and every known gap are visible on the **Data & sources** page and generated into `public/data/meta.json`.

### Known gaps (shown in-app)

- The 2.0 in-game Codex says maximum-tier Artifacts can have up to **4 Stat Slots**, while the documented tier table yields three (3, 10, 35). The planner uses the documented table and flags the fourth slot as unresolved until its unlock condition is verified.
- Some new 2.0 spells have no documented specific inscription source yet; they carry an explicit “no verified source yet” card.
- 290 trait materials belonging to Rodian Mastery, Backer or special boss traits have no documented standard creature, shop or mission target. Their Trait Slot use is known, but their acquisition shows an explicit Unknown card rather than a guessed Assassination target.
- Card-set collection counts: the Compendium sheet is stale or missing for most sets (it differs from the 2.0-updated wiki Cards table on 136 of 155 sets and leaves 18 sets unlisted). The planner uses the wiki’s 2.0 table, which covers all 155 sets and includes the new 2.0 families.
- 19 legacy Compendium trait-material names (mostly older Backer/boss traits) do not exist in the 2.0 game item strings; their names are kept as printed in the Compendium and flagged Community.
- Anneltha is present in the game data, Rover API and wiki but absent from the Compendium’s Avatar Reference Sheet; its Avatar row is added from those sources, leaving undocumented cells (Godspawn, Dumpling skin) blank rather than guessed.
- The Compendium God Shops sheet still lists Spell Gem dust/jewels at 10 Emblems, but the official 2.0 patch notes lowered them to 1 Emblem each; the planner shows the 2.0 price.
- Some new 2.0 creatures (mainly 2.0 additions) lack public base-stat blocks; their stats are shown as not documented.
- Artifact socket percentages and Nether Stone roll odds are not fixed data. The planner records target picks and applies only documented hard caps.
- The wiki mixes pre-2.0 numbers in places; game-file text and official patch notes outrank it and community-only claims carry a Community badge.
- The game's English localization files do not include creature base stats, habitat/source tables, card collection thresholds or shop tiers; those are taken from the cited 2.0 wiki / 2.0 Creatures sheet / Compendium / Rover API. Text, names and materials use the local build strings.

## Project layout

```
data/
  snapshots/2026-12-19/        pinned game strings + public source snapshots
  curated/                     rules + reference summaries with evidence notes
pipeline/
  capture_snapshot.py          extracts English game strings from the local install
  xlsx_reader.py               dependency-free .xlsx reader
  build_data.py                joins snapshots + curated data -> public/data/*.json
  make_icons.py                generates PWA icons
public/
  data/                        generated JSON shards (committed)
  sprites/                     base-game battle sprites (community API)
src/
  lib/                         types, data loader, build model/validation, codec, store, presets (430-build library), communityBuilds
  components/                  shared UI, Picker, SourceCard
  features/home|workbench|team|plan|codex|data/
  styles/                      base tokens + shell
```

### Pipeline

```bash
python pipeline/capture_snapshot.py   # optional: re-extract local 2.0 strings into the snapshot
python pipeline/build_data.py         # rebuild public/data/*.json
```

`pipeline/build_data.py` only reads `data/snapshots/2026-12-19` and `data/curated`; it never fetches live data. To refresh for a later 2.0 patch: update snapshots, re-run `capture_snapshot.py` + `build_data.py`, inspect `public/data/meta.json` and the Data page, and update `data/curated` footnotes where needed.

### Data model notes

- `public/data/`: `meta`, `creatures` (1,399; 1,201 with stats; 160 from the 2.0 sheet; Rover API name typos folded into canonical creatures), `traits` (1,780; all 1,780 verified against local strings), `materials` (1,738; names canonicalized against the 2.0 game item strings), `spells` (747; all 747 texts verified against local strings; 82 new 2.0 spells have no documented specific source yet and carry an Unknown card), `specs` (43, including Antiquarian/Mermaid/Mesmerist with all 48 2.0 perks mapped), `perks` (661; 605 Anointment-eligible under the 2.0.36 rule), `relics` (31 × 10 ranks), `cards` (155 sets × 3 tiers using the 2.0 wiki counts), `artifactMods` (64), `gemProps` (28), `reference` (31 Avatars), `rules`.
- Trait/spell texts prefer the verified local game string; source cards use entity-specific data joined by name from the compendium, 2.0 sheet, God Shops sheet and API. Unmatched entries are flagged rather than dropped or guessed.

## GitHub Pages deployment

The app uses `base: './'` and hash routing, so `dist/` works from a project-page subpath. `.github/workflows/deploy.yml` runs tests + build and deploys `dist/` through GitHub Actions Pages on pushes to `main`. In the repo settings, set **Pages → Build and deployment → Source: GitHub Actions** once. No backend, secrets, or database are required. Until a remote is configured, the repo is local-only.

## Verification

- `npm test` — 192 Vitest tests across `build.test.ts` (validation/cost/perk/gem/artifact/relic rules, fusion class inheritance, preset audit), `codec.test.ts` (share codes, URL/import, malformed input, preset round-trips), `data.test.ts` (counts, game-file text verification, Anointment eligibility, card thresholds, material canonical names, reference normalization, Gate of the Gods sourcing, referential integrity, duplicate IDs, markup/mojibake hygiene) and `presets.test.ts` (430 presets = 10 per spec, zero validation issues, leveling/endgame requirements, Realm Depth plans and 10-step progression links, stage-appropriate cores, mandatory community-core Anointments/gear, non-stacking trait uniqueness, Avatar/Army of Gods legality, Pariah/Deprived/Royal/Antiquarian rules, Ascension checks).
- `python pipeline/validate_data.py` — 6,646 records across 10 shards, no hard errors.
- `npm run smoke` — 27 Playwright checks against the production preview: 430-preset library + spec/stage filters + preset detail modal, data ledger, Codex search + detail sheets with modal focus trap/restore, preset loaded in workbench + team panel, plan sheet + print emulation, share code/link round-trip, new-build editing + mismatch warning, reload persistence, mobile layouts with no horizontal overflow, mobile Codex deep-link tab centering, tablet nav labels + workbench quick bar, and offline PWA reload of home + Codex. Screenshots land in `test-results/` (git-ignored).
- Modal dialogs move focus inside, trap Tab/Shift+Tab and restore focus to the trigger on close; import errors announce via `role="alert"`; light/dark small text meets WCAG AA contrast.

## Attribution & licenses

- Fan project; not affiliated with or endorsed by Thylacine Studios. Siralim Ultimate, its names, effect text, creature sprites and other game content belong to Thylacine Studios.
- Community data: **Siralim Ultimate Compendium** spreadsheet (EmptyPalms and contributors), **Siralim 2.0 Creatures** spreadsheet, **Rover Microver's Siralim Ultimate API / Unofficial Codex** (GPL-3.0 project; data and sprites used with attribution; no GPL code was copied into this codebase), **Siralim Ultimate Structured Compendium** by Kleptichron (MIT-licensed code/annotations; data derived from game strings + community compilations), and the **Siralim Ultimate Wiki** (wiki.gg).
- Official 2.0 patch notes from Thylacine Studios are quoted/paraphrased for rule changes.
- This repository's own code is currently unlicensed/private pending the owner's decision on publication and license. Third-party data/asset terms remain with their respective sources; see `NOTICE.md`.
