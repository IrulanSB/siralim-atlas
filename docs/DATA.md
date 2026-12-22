# Data, sources and pipeline

Siralim Atlas is built from committed offline snapshots. No page load, build step or rebuild calls the network; only optional capture scripts do (local game extraction and wiki cache refresh) and, when explicitly configured, the optional community backend for live votes/pending. This document records what is in the snapshot, how it is sourced, exact counts, known gaps and how to rebuild/validate.

- Snapshot: **2026-12-19** - ruleset: **Siralim Ultimate 2.0 only** - Steam build **`20548371`**.
- App version: **3.0.0** (Siralim Industrial).
- Live app: https://irulansb.github.io/siralim-atlas/ - Data ledger tab: `#/codex?tab=data`.
- Source labels in the app: **Game** (installed 2.0 game files), **Wiki** (Siralim Ultimate Wiki, wiki.gg), **Game + Wiki**, and explicit **Unknown**. Unknown is never counted as sourced.

## Snapshot layout

```
data/
  snapshots/2026-12-19/      captured game strings + cached wiki pages + snapshot README
  curated/                   curated rules, reference summaries and scenario catalog with evidence
  shared/approved/           one JSON per owner-approved Shared build (starts empty)
public/data/                 generated shards loaded by the app (committed)
  creatures.json, traits.json, materials.json, spells.json, specs.json,
  perks.json, relics.json, cards.json, artifactMods.json, gemProps.json   (10 gameplay shards)
  reference.json             reference tables (324 rows across nine tables)
  rules.json                 artifact/slot/cost/gem/relic/anointment/team rules
  scenarios.json             708 compiled scenarios
  sharedBuilds.json          owner-approved Shared builds only (starts at 0; optional evidence/reactions/revision fields)
  meta.json                  counts, coverage, source registry, gaps, snapshot notes
  api-config.json            optional backend URL (empty = static/offline mode)
public/sprites/              1,198 mirrored game battle sprites (game art; not data)
  icons/                     209 extracted in-game icons + manifest.json (game art; not data)
```

The retired editorial build-guide files are no longer part of the snapshot or build; `meta.json` carries no editorial guide entries. Indexed record counts are unchanged. `data/snapshots/2026-12-19/README.md` documents each captured file. Game strings live in `game/*.json` plus `game/_meta.json` (source SHA-256 per CSV); cached wiki pages live in `wiki/*.json` (creatures, spells, Spell Gems, cards, trait materials, realms, gods, False Gods, Nether Bosses, Gate of the Gods).

## Source provenance

1. **Installed game (`game/*.json`)** - English gameplay strings extracted by `pipeline/capture_snapshot.py` from the locally installed 2.0 build's `localization/*.csv`. Covers names, effect text, rules, fixed data, story boss names, master names and False God lore. `gameTables` in `meta.json` records entry counts and source SHA-256 per CSV (creatures, traits, spells, perks, cards, projects, items, codex, masters, bosses, ui, misc). Installed `data.win` is YYC-compiled with no readable GML code, so mechanics come from documented effects/formulas.
2. **Siralim Ultimate Wiki (wiki.gg)** - cached by `pipeline/fetch_wiki.py` into `wiki/`:
   - Creature infoboxes and pages (class, base stats, Realm Depth, Source, trait, material, Avatars from `/Avatar` pages) for all **1,362** creatures.
   - Spell infoboxes (class, charges, Source) for all **747** spells, including multi-template Colorwave pages matched by class and Ignis Fatuus.
   - Spell Gems table (28 properties, God Shops, Favor Rank 4 / 1 Emblem in 2.0), 2.0 Cards table (155 sets / 465 effects), trait-material categories (1,738 materials), realm/god pages (Emblem Shops, Roaming races, object encounters, challenge traits), Guilds and False God pages.
   - **Scenario reference pages** (Rodian Creature Masters, Nether Bosses, Gate of the Gods, Guilds, False Gods) fetched 2026-12-20 and transcribed into `data/curated/scenarios.json` with source URLs so rebuilds stay offline.
3. **Siralim Ultimate JP Wiki (wikiwiki.jp/siralim_ult/)** - story walkthrough pages `Realm 1~30` and `Realm 31~63` (accessed 2026-12-20) for story boss realms/Realm Depths, Nether Boss trait tiers/fixed-team notes and the False God six-part boss structure. Baked into `data/curated/scenarios.json` with source URLs; 14 blank/JP-progression Favor Rank rows were filled from JP research (2 Azural materials remain without a documented Favor Rank).
4. **Curated/derived inputs (`data/curated/`)** - `core.json` (artifact types/slots/costs, gem/relic/anointment/team rules), `reference.json` (reference summaries), `scenarios.json` (708-entry curated scenario catalog). Every rule/fact notes evidence; scenario entries record confidence, stats policy, provenance claims and unmodeled notes. These are editorial derivations, labeled as such.
5. **Shared builds (`data/shared/approved/*.json` -> `public/data/sharedBuilds.json`)** - owner-approved player submissions only. Built by `pipeline/build_shared_library.py`; the public shard starts empty. Pending, declined, raw or private submissions are never read or published. Approved records may carry optional `issueNumber`, `evidence` (deterministic Simulated summary), `reactions` (GitHub issue reaction snapshot), `supersedes`, `revisionHistory` and `publishedRevision` additions validated by `pipeline/shared_fields.py`; older records without the newer optional fields remain valid. See [../SUBMISSIONS.md](../SUBMISSIONS.md) and [BACKEND.md](BACKEND.md).
6. **Sprites (`public/sprites/`)** - mirrored copies of the game's battle sprites (1,198 files). Game art belongs to Thylacine Studios; sprites are assets, not gameplay data.
   - **In-game icons (`public/sprites/icons/`)** - 209 PNG icons extracted from the installed 2.0 `data.win` by `pipeline/extract_icons.py`: statuses (38), classes (5), stats (6), resources (5), specializations (43), relics (31), minions (17), emblems (30) and trait materials (34), with `manifest.json` and the generated `src/lib/gameIcons.ts`. They are committed assets, not gameplay data, and need no game install for builds or tests; `python pipeline/extract_icons.py --check` checks the committed PNGs, manifest and TypeScript manifest. Game art belongs to Thylacine Studios.

No third-party gameplay spreadsheets or gameplay data APIs are used. External planner/source URLs appear only as optional public provenance on approved Shared builds; they are not decoded for gameplay data. Community votes/pending previews come from public GitHub issues through the optional `iru-api` Worker when configured; they are community metadata, not gameplay data.

### In-game icon extraction

`pipeline/extract_icons.py` is a standard-library Python extractor for the installed Siralim Ultimate 2.0 `data.win` (Steam build `20548371`; source file size and SHA-256 are recorded in the manifest):

- **Decoder:** parses the GameMaker GEN8 `data.win` container (SPRT/TPAG/TXTR chunks), resolves icon sprites by name, decodes GameMaker `fioq` (and bzip2-wrapped `2zoq`) texture pages to RGBA and crops the target 16x16 / 32x32 icons. It is not a gameplay-string or code extractor; it only produces image assets.
- **Outputs:** optimized RGBA PNGs under `public/sprites/icons/<kind>/<slug>.png`, `public/sprites/icons/manifest.json` (schema version, generator, source build/size/SHA-256, counts, total bytes, aliases, icon list/paths/sizes) and the generated `src/lib/gameIcons.ts` manifest consumed by `GameIcon` / `gameIconUrl` / `resolveGameIconKey` (do not edit `gameIcons.ts` by hand).
- **Commands:** `python pipeline/extract_icons.py` re-extracts from the local game install (optional; uses the Steam path or `SIRALIM_GAME_DIR` / `--game-dir`). `python pipeline/extract_icons.py --check` verifies the committed PNG set, manifest counts/bytes/aliases and that `src/lib/gameIcons.ts` matches the manifest; it needs no game install. `pipeline/test_extract_icons.py` adds **15** pipeline tests; its `data.win` decode check is skipped when the game install is absent.
- **PWA caching:** `public/sprites/icons/**` is part of `sprites/**` in Workbox `globIgnores`, so icons are not in the install-time precache; the existing `sprites/*.png` `CacheFirst` runtime cache (`atlas-sprites-v1`, up to 2,500 entries, 30 days) captures them on demand when online (see [DEPLOYMENT.md](DEPLOYMENT.md)).
- **Status:** asset files only, not gameplay data; the 7,317 indexed record count, source coverage and 9 gaps are unchanged. Game art belongs to Thylacine Studios; see [../NOTICE.md](../NOTICE.md).

| Kind | Folder | Icons |
| --- | --- | ---: |
| Statuses | `statuses/` | 38 |
| Classes | `classes/` | 5 |
| Stats | `stats/` | 6 |
| Resources | `resources/` | 5 |
| Specializations | `specs/` | 43 |
| Relics | `relics/` | 31 |
| Minions | `minions/` | 17 |
| Emblems | `emblems/` | 30 |
| Trait materials | `materials/` | 34 |
| **Total** | `public/sprites/icons/` | **209** (54,773 bytes) |

## Counts and coverage

### Catalog counts

| Shard | Records | Notes |
| --- | ---: | --- |
| Creatures | 1,362 | All 1,362 have wiki base stats; 1,351 have documented Realm Depth, **11 without**; 160 new in 2.0; 40 have no trait material (31 Avatars + 9 special entries) |
| Traits | 1,780 | 1,763 sourced, 17 Unknown; 743 are marked does-not-stack |
| Trait materials | 1,738 | 1,721 sourced, 17 Unknown; 40 creatures have no material |
| Spells | 747 | All 747 sourced (including Colorwave variants and Ignis Fatuus); 82 new in 2.0 |
| Specializations | 43 | 3 new in 2.0, 2 challenge, 42 starter-eligible |
| Perks | 661 | All sourced; includes Ascension and Anointment-eligible flags |
| Relics | 31 | 310 rank rows; all sourced |
| Card sets | 155 | 465 tier effects; all sourced |
| Artifact properties | 64 | 62 materials (47 trick + 15 stat) + 2 slot descriptors (1 trait, 1 spell) |
| Spell Gem properties | 28 | All sourced; every property records Favor Rank 4 / 1 Emblem in 2.0 |
| Reference rows | 324 | 30 gods/realms + 31 Avatars + 5 guilds + 10 False Gods + 38 statuses + 27 minions + 67 realm properties + 16 Nemesis modifiers + 100 Favor ranks |
| **Catalog total** | **6,609** | Across **10 gameplay shards** |
| Scenarios | 708 | Separate compiled scenario shard (see below) |
| Shared builds | 0 | Owner-approved submissions only; public shard starts empty |

### Indexed records and source coverage

`meta.json` indexes **7,317 records** = 6,609 catalog records across 10 shards + 708 scenarios.

| Source split | Records | Share |
| --- | ---: | ---: |
| Game only | 235 | 3.2% |
| Wiki only | 5,868 | 80.2% |
| Game + Wiki | 1,180 | 16.1% |
| Unknown only | 34 | 0.5% |
| **Sourced (not Unknown)** | **7,283** | **99.5%** |

Per shard (source coverage, `bySource` in `meta.json`):

| Record type | Total | Sourced | Unknown | Game only | Wiki only | Game + Wiki |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Creatures | 1,362 | 1,362 | 0 | 177 | 1,183 | 2 |
| Traits | 1,780 | 1,763 | 17 | 0 | 1,607 | 156 |
| Materials | 1,738 | 1,721 | 17 | 0 | 1,565 | 156 |
| Spells | 747 | 747 | 0 | 0 | 747 | 0 |
| Specializations | 43 | 43 | 0 | 0 | 0 | 43 |
| Perks | 661 | 661 | 0 | 56 | 0 | 605 |
| Relics | 31 | 31 | 0 | 0 | 0 | 31 |
| Cards | 155 | 155 | 0 | 0 | 155 | 0 |
| Artifact properties | 64 | 64 | 0 | 2 | 62 | 0 |
| Spell Gem properties | 28 | 28 | 0 | 0 | 28 | 0 |
| Scenarios | 708 | 708 | 0 | 0 | 521 | 187 |
| **Overall** | **7,317** | **7,283** | **34** | **235** | **5,868** | **1,180** |

- **Planner text match:** all **4,055 / 4,055** planner text records match the installed 2.0 game strings (counted only when both name and description match a captured game string). Breakdown: traits 1,780/1,780, spells 747/747, perks 661/661, card effects 465/465, relic ranks 310/310, Artifact properties 64/64, Spell Gem properties 28/28.
- **Scenarios** (`public/data/scenarios.json`): 708 total = **272 data-backed** (realm 116 + master 156), **300 Gate of the Gods proxy** and **136 profile-only** (story 21 + nether 105 + falsegod 10). Category counts: realm 116, story 21, nether 105, gate 300, master 156, falsegod 10. Confidence values: derived 116, template 456 (Master 156 + Gate 300), profile 136. See [SIMULATOR.md](SIMULATOR.md) for modeling rules and limits.

## The 9 tracked gaps

All nine gaps are generated into `meta.json` and shown on the Codex Data tab (Overview and record drawers) and in relevant app panels:

1. **Creature Realm Depth:** all 1,362 creatures have wiki base stats (including Avatars from `/Avatar` pages), but 11 have no documented Realm Depth: Animatus, Benthic Guardian, Pandemonium King, Pandemonium Queen, Treasure Golem, Underdweller Fearmonger, Underdweller Hexblade, Underdweller Mischiefmaker, Underdweller Ripper, Underdweller Ritesmaster, Underdweller Rot-thief.
2. **Unknown Backer trait materials (17):** no documented source on the wiki or in installed game strings; kept explicit Unknown: !@#$ing Magnets, Adept's Tool Bag, Burnt Spoon, Counterclockwise Clock, Die Fragments, Ethereal Lens, Forbidden Relic Shard, Gemspike Shield Fragment, Horse Head in a Bed, Manual Kinetic Splitter, Nightmare Eyes, Rigged Die, Ruby Dagger, Sickly Toad's Stool, The Abraxas, Twin Gems, Venomous Stinger.
3. **No material creatures (40):** 31 Avatars and 9 special entries (Animatus, Cloth Abomination, Herbling, Mimic, Pandemonium King, Pandemonium Queen, Pandora, Thylacine, Treasure Golem) have no trait material documented ("No Material Exists"); their traits are innate/fusion/Nether only.
4. **God Shops / Favor ranks:** 205 of 207 regular god-shop creature materials carry Favor Rank/source details (14 blank/JP-progression rows filled from JP research); 2 Azural materials (Death Axe and War Axe) have no documented Favor Rank and keep only Trait Slot and Assassination Mission claims. Spell Gem properties record Favor Rank 4 / 1 Emblem in 2.0.
5. **Profile-only scenarios:** Story bosses (21), Nether Bosses (105) and False Gods (10) have no documented base stats, levels or fixed companion rosters in structured data. They remain readable reference profiles with no invented waves; simulation falls back to the Training Dummy with a warning.
6. **Gate of the Gods proxy limits:** no separately published Gate-god stat block; enemy 1 is an Avatar-backed template (summonable Avatar base stats/class/ultimate spell, scaled at enemy level + benchmark `isBoss` multipliers x25 HP / x1.25 Atk & Int / x1.15 Def / x0.9 Spd), enemies 2-6 are a representative draw from the realm's Roaming-race pool, the 65% global indirect damage reduction is applied, challenge traits are attached (27/30 modeled, 3 unmodeled; some approximate), companions are not the game's exact random draw and the ultimate spell is not simulated as a separate boss action.
7. **Rodian Masters legacy template:** 156 teams from the wiki's legacy table (confidence `template`, credits Aster's Steam guide). Names canonicalized from installed 2.0 master strings; 33 teams intentionally repeat creature IDs (preserved/allowed); 30 teams include documented off-race guests; teams/fusions/guests may differ in 2.0 or under Realm Instability. Mastery trait and family/race override are applied.
8. **Representative realm packs/family stacks:** 5 real-creature family six-stacks (2 curated + 3 derived roster groupings) and 111 representative realm packs are deterministic roster-derived samples, not exact encounter tables. Procedural realm generation, exact enemy level curves, object-encounter species weights, trait/gem rolls and Realm Instability weights/magnitudes are not invented. Fusion probabilities are not modeled.
9. **Simulator boundary:** story boss mechanics, False God six-part behaviors and Nether Boss trait tiers/fixed-team notes remain reference-only; representative Gate companions and the unmodeled Gate ultimate action remain limits; Realm Instability properties, fusion probabilities and exact enemy level curves are not modeled; combat is deterministic expected-value with explicit assumptions, not frame-perfect.

Additional resolved data policy: the Artifact **fourth stat slot** question is settled in data - one innate Artifact stat plus **three socketable Stat Slots at tiers 3/10/35** (the in-game Codex counts the innate stat as a slot; there is no fourth socket). Game-vs-wiki spelling and fixed data use installed 2.0 strings where they differ; difference notes are recorded in curated reference files.

## Snapshot notes (from `meta.json`)

- `gameStrings`: English gameplay strings captured from installed Siralim Ultimate 2.0 build `20548371`.
- `wikiCreatures`: creature infoboxes (species, class, stats, Realm Depth, Source, trait + material) including Avatar pages and disambiguation/spelling fallbacks.
- `wikiSpells`: spell infoboxes (class, charges, Source), including multi-template pages such as Colorwave matched by class.
- `wikiTraitMaterials`: category pages plus rule pages (Nethermancer, Lord Zantai, Mega Magic, Rodian Creature Masters) cached by `pipeline/fetch_wiki.py`.
- `wikiSpellGems`: Spell Gems page (property jewels and God Shops; 2.0 jewel cost 1 Emblem at Favor Rank 4).
- `wikiGods`: 30 god Emblem Shop tables; 14 blank/JP-progression rows filled from JP research; 2 Azural materials have no documented Favor Rank.
- `wikiRealms`, `wikiFalseGods`, `wikiCards`: realm pages (Roaming races, object encounters, god-shop races), False God pages and the 2.0 Cards table (155 sets).
- `curated`: `data/curated/*.json` rule summaries with per-fact evidence.
- `sharedBuilds`: owner-approved Shared builds compiled from `data/shared/approved/*.json`; only reviewed/approved content with public credit, reviewer, dates and public provenance; no private details. Optional `issueNumber`, `evidence`, `reactions`, `supersedes` and `revisionHistory` fields are included when present.
- `scenarios`: 708 scenario catalog (see [SIMULATOR.md](SIMULATOR.md)).
- `meta.json` carries no editorial guide entries; any legacy guide key in older snapshots is ignored/filtered by the Codex Data tab.

## Pipeline and commands

Requirements: Node 20+ and Python 3.11+ (standard library only for pipeline scripts).

```bash
npm run snapshot                       # optional/network-free local capture of installed game strings (pipeline/capture_snapshot.py)
npm run wiki                           # optional network: refresh cached wiki pages (pipeline/fetch_wiki.py)
python pipeline/wiki_refresh.py        # rebuild gameplay shards from snapshot + curated rules
python pipeline/build_scenarios.py     # rebuild public/data/scenarios.json + scenario ledger in meta.json
python pipeline/build_shared_library.py# rebuild public/data/sharedBuilds.json from data/shared/approved/*.json
python pipeline/validate_data.py       # validate all shards, approved Shared builds and scenarios
python pipeline/extract_icons.py       # optional: re-extract public/sprites/icons from the installed 2.0 data.win (--check verifies committed files)
npm run data                           # runs wiki_refresh -> build_scenarios -> build_shared_library -> validate_data
```

- `pipeline/capture_snapshot.py` and the optional `pipeline/extract_icons.py` are the only scripts that read the game installation. `pipeline/fetch_wiki.py` is the only script that calls the wiki API. Everything downstream is offline and deterministic. `pipeline/extract_icons.py --check` and `pipeline/test_extract_icons.py` do not need the game install; the data.win decode check in the test is skipped when the install is absent.
- `pipeline/build_shared_library.py` reads only `data/shared/approved/*.json` and `public/data/*.json`, never pending/raw/private data; it canonicalizes ids and regenerates notes/provenance, validates the optional shared fields via `pipeline/shared_fields.py`, and the shard timestamp is deterministic (latest `approvedAt`, or snapshot date when empty).
- `pipeline/approve_submission.py` validates an owner-approved format-v1/v2 packet (v2 supports partial parties and commentary) and writes one input record; it never commits, pushes or rebuilds shards. `pipeline/publish_submission.py` wraps it as the one-command approve+publish flow (Simulated evidence via `pipeline/sim_evidence.mjs`, reaction snapshot, rebuild/validate/commit, status labels/comment), and `pipeline/submission_queue.py` triages pending issues. See [../SUBMISSIONS.md](../SUBMISSIONS.md).
- `pipeline/validate_data.py` validates all shards, approved Shared builds and scenarios, and honors the `SIRALIM_ATLAS_DATA_DIR` environment variable (default `public/data`) for alternate data directories.
- `npm run data` currently validates: **Validated 6609 records across 10 shards + 0 shared builds + 708 scenarios** (`OK - no hard errors`).

## Checks and local verification

- `npm test` - **1,269 Vitest tests across 94 files** (build rules, codec/import-export, migrations, backup/restore, data counts/coverage/integrity, submissions, full Effect IR corpus snapshots, simulator/engine/trace/optimizer quality/stage caps/variants, background optimizer jobs, Compare and scenario sets, Upgrade diff/model, Playbook, Advisor, settings/Data tools, Codex + Data tab, command palette, pickers, icons, backend client and primitives). Simulator and trace/replay suites live under `src/lib/sim/` and `src/features/sim/replay/`.
- Python tests - **84 tests**: `pipeline/test_approve_submission.py` (40), `pipeline/test_build_shared_library.py` (13), `pipeline/test_extract_icons.py` (15), `pipeline/test_publish_submission.py` (7), `pipeline/test_sim_evidence.py` (2), `pipeline/test_submission_queue.py` (7).
- `python pipeline/validate_data.py` - `Validated 6609 records across 10 shards + 0 shared builds + 708 scenarios.` / `OK - no hard errors.`
- `python pipeline/extract_icons.py --check` - `OK: 209 icons, 54,773 bytes` (status=38, class=5, stat=6, resource=5, spec=43, relic=31, minion=17, emblem=30, material=34; counts, PNGs, manifest and generated TypeScript manifest in sync).
- Browser smoke suite - 52 Playwright checks in `scripts/smoke.mjs` (`npm run smoke`) against a preview/dev server (`BASE_URL=...`, optional `SMOKE_ONLY` filter).
- No GitHub Actions or CI pipeline runs these; run them locally before opening a PR or deploying. Deploy with `npm run deploy` (see [DEPLOYMENT.md](DEPLOYMENT.md)). The optional `iru-api` backend has its own 110 tests in its repository (see [BACKEND.md](BACKEND.md)).
