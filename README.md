# Siralim Atlas — Siralim Ultimate 2.0 Build Planner & Sourcebook

A standalone, offline-first build planner and sourcing companion for **Siralim Ultimate 2.0** (fan-made, unaffiliated with Thylacine Studios). Plan a six-creature party, socket Artifacts and Spell Gems, choose specializations, perks, Anointments, Relics and card targets — then read or print a clean plan sheet with a source card for every chosen item.

**What it is:** a legality-checked loadout sheet plus a per-item “where to get it” guide, with evidence and confidence on every claim.

**What it is not:** a combat simulator, damage calculator, optimizer, save editor, owned-collection tracker, or sync service. Unknown data stays visibly unknown.

## Quick start

```bash
npm install
npm run dev        # local dev server (Vite)
npm run build      # type-check + production build into dist/
npm run preview    # preview the production build
npm test           # Vitest core + data integrity tests
npm run data       # rebuild public/data/*.json from committed snapshots
```

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

## Using it

- **Builds** (`#/`): local build library. Saves live in this browser's `localStorage`. Create, duplicate, delete, export `.atlas.json`, or import a file / share code / share link.
- **Workbench** (`#/build/:id`):
  - **Party rail**: six ordered slots plus Team & rules.
  - **Per slot**: creature, fusion partner, innate/fused/artifact/nether traits, Artifact (type, tier, stat/trick/trait/spell/nether slots), Nether Stone blueprint, Spell Gems (spell, tier, properties), notes.
  - **Team & rules**: specialization, perk ranks, Anointments (Royal cap rules included), Relics and ranks, card-set targets, guild-rank targets, build notes.
  - **Sources panel**: a per-item source card stack for the selected item or every selected item in the slot.
  - **Checks panel**: hard errors vs soft warnings. It checks slot unlocks, material categories, gem class/duplicate/property limits, non-stacking trait conflicts, Anointment caps and eligibility, Relic duplicates and attunement, and more. It does not judge combat strength.
- **Plan sheet** (`#/build/:id/plan`): printable light-paper sheet with the full loadout, team rules, legality summary, every selected item's source cards, Markdown copy, JSON export, share link/code and print-to-PDF.
- **Codex** (`#/codex`): searchable 2.0 reference for creatures, traits, spells, artifact materials, gem properties, relics, specializations, perks, card sets, gods, realms, guilds, False Gods, statuses, minions and realm properties.
- **Data & sources** (`#/data`): snapshot ledger, coverage table, rules footnotes, open gaps and the source registry.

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
- Some new 2.0 creatures (mainly 2.0 additions) lack public base-stat blocks; their stats are shown as not documented.
- Artifact socket percentages and Nether Stone roll odds are not fixed data. The planner records target picks and applies only documented hard caps.
- The wiki mixes pre-2.0 numbers in places; game-file text and official patch notes outrank it and community-only claims carry a Community badge.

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
  lib/                         types, data loader, build model/validation, codec, store, samples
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

- `public/data/`: `meta`, `creatures` (1,402; 1,204 with stats; 160 from the 2.0 sheet), `traits` (1,781; 1,780 verified against local strings), `materials` (1,740), `spells` (747; all 747 texts verified against local strings; 82 new 2.0 spells have no documented specific source yet and carry an Unknown card), `specs` (43, including Antiquarian/Mermaid/Mesmerist with all 48 2.0 perks mapped), `perks` (661), `relics` (31 × 10 ranks), `cards` (155 sets × 3 tiers), `artifactMods` (64), `gemProps` (28), `reference`, `rules`.
- Trait/spell texts prefer the verified local game string; source cards use entity-specific data joined by name from the compendium, 2.0 sheet, God Shops sheet and API. Unmatched entries are flagged rather than dropped or guessed.

## GitHub Pages deployment

The app uses `base: './'` and hash routing, so `dist/` works from a project-page subpath. `.github/workflows/deploy.yml` runs tests + build and deploys `dist/` through GitHub Actions Pages on pushes to `main`. In the repo settings, set **Pages → Build and deployment → Source: GitHub Actions** once. No backend, secrets, or database are required. Until a remote is configured, the repo is local-only.

## Attribution & licenses

- Fan project; not affiliated with or endorsed by Thylacine Studios. Siralim Ultimate, its names, effect text, creature sprites and other game content belong to Thylacine Studios.
- Community data: **Siralim Ultimate Compendium** spreadsheet (EmptyPalms and contributors), **Siralim 2.0 Creatures** spreadsheet, **Rover Microver's Siralim Ultimate API / Unofficial Codex** (GPL-3.0 project; data and sprites used with attribution; no GPL code was copied into this codebase), **Siralim Ultimate Structured Compendium** by Kleptichron (MIT-licensed code/annotations; data derived from game strings + community compilations), and the **Siralim Ultimate Wiki** (wiki.gg).
- Official 2.0 patch notes from Thylacine Studios are quoted/paraphrased for rule changes.
- This repository's own code is currently unlicensed/private pending the owner's decision on publication and license. Third-party data/asset terms remain with their respective sources; see `NOTICE.md`.
