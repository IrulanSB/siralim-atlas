# Data, sources and pipeline

Siralim Atlas is built from committed offline snapshots. No page load, build step or rebuild calls the network; only optional capture scripts do (local game extraction and wiki cache refresh) and, when configured, the community backend for live submissions/votes. This document records what is in the snapshot, how it is sourced, exact counts, known gaps and how to rebuild/validate.

- **Snapshot:** 2026-12-19 · **ruleset:** Siralim Ultimate 2.0 only · **Steam build:** `20548371`.
- **App version:** `5.1.0` is **live** (released 2027-01-01 as a two-repo release: Worker first, then frontend): version bumped in all five places (`package.json`, `package-lock.json` top-level + `packages[""].version`, `src/lib/backup.ts` `APP_VERSION`, `public/data/meta.json` version only; `BACKUP_VERSION = 1` stays), built/gated locally (Vitest 54 files / 979 tests; fast 53 / 975; owner 61; Python 178; validation 6,609 records / 1,003 scenarios; build precache 168 entries / 20,599.68 KiB; full local smoke passed 30/30 sections in 539.5 s with zero console/script errors), deployed to `gh-pages` `ef4bbf746f00f4462cf3d64e825bc3190f1a9327` (main release commit `442a5c1`, bundle `assets/index-DK0ldGbw.js`), live `meta.json` 5.1.0 confirmed, and verified by read-only live smoke 30/30 sections in 556.6 s with zero console/script errors. **No data changes** — `public/data/meta.json` changes only `version` and the snapshot/counts/shards/10 gaps are unchanged; the Worker was redeployed first on 2027-01-01 as `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` (content-filter numeric hardening + 8s Turnstile siteverify timeout; no D1 migration applied/needed; migrations remain applied, 18 seeded videos; bindings intact; cron preserved; 273/273 local tests across 9 files + typecheck; previous v5.0.0 Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`). **Previous live frontend was `5.0.0`** (released 2027-01-01 in a two-repo release: Worker `3b951e37` live first, then frontend `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a`, main release commit `ff67c9d` + verification `caddfd7`, bundle `assets/index-Xr2p2_kN.js`; live `meta.json` 5.0.0, live smoke 30/30 in 552.0 s; data snapshot and curated counts unchanged; see [CHANGELOG.md](../CHANGELOG.md); version shown in-app only in Settings → About & updates). v5.0.0 added the static curated fallback `public/data/videos.json` (not indexed record data; counts unchanged) and live Worker migrations `migrations/0004_videos.sql` + `0005_seed_videos.sql` (`ATLAS_DB`) and `migrations_backup/0002_backup_dedupe.sql` (`BACKUP_DB`), applied remotely 2027-01-01 on Worker `3b951e37`; previous live frontend v4.13.0 (released 2026-12-31; frontend-only with no data changes) was `gh-pages` `d656aaa` / bundle `assets/index-Dv8QAEc2.js`.
- **Live app:** https://irulansb.github.io/siralim-atlas/ · **Home:** `#/` (v5.1.0 Lean Director's Cut live; previous live v5.0.0: Director's Cut Living Portal + Videos section; v4.13.0 added the Director's Cut portal; v4.12.0 served the Eternal Carousel; v4.11.0 served Builds there) · **Builds landing:** `#/builds` · **Showcase:** `#/showcase/:slug` · **Data tab:** `#/codex?tab=data` · **Settings:** `#/settings` (Tutorial was removed in v4.4; `#/tutorial` and `/guides` redirect to Builds).
- **Source labels:** **Game** (installed 2.0 game files), **Wiki** (Siralim Ultimate Wiki, wiki.gg), **Game + Wiki**, and explicit **Unknown**. Unknown is never counted as sourced.

## Snapshot layout

```text
data/
  snapshots/2026-12-19/      captured game strings + cached wiki pages + snapshot research
  curated/                   curated rules, reference summaries and scenario catalog with evidence
  shared/approved/           one JSON per owner-approved Shared build (starts empty)
public/data/                 generated shards loaded by the app (committed)
  creatures.json, traits.json, materials.json, spells.json, specs.json,
  perks.json, relics.json, cards.json, artifactMods.json, gemProps.json   (10 gameplay shards)
  reference.json             reference tables (324 rows across nine tables)
  rules.json                 artifact/slot/cost/gem/relic/anointment/positional-perk/personality/riddle-template/trait/team rules
  scenarios.json             1,003 compiled scenarios; meta includes realmInstability research/modeling metadata; enemies may carry optional artifactTier 1-50 overrides
  sharedBuilds.json          owner-approved Shared builds only (committed snapshot starts at 0; live approvals overlay it via the Worker; optional evidence/reactions/revision fields)
  videos.json                static curated fallback for owner-curated Community videos (v5.0.0 release; 18 approved real Siralim Ultimate YouTube videos, not indexed record data)
  meta.json                  counts, coverage, source registry, 10 gaps, snapshot notes
  api-config.json            live backend URL + public Turnstile site key (empty URL = static/offline mode)
public/sprites/              1,358 battle sprite PNGs + manifest.json (1,362/1,362 creatures mapped) + placeholder marker
  icons/                     209 extracted in-game icons + manifest.json (game art; not data)
public/anim/                 23 lossless WebP animation atlases + manifest.json (on-demand FX; not data)
```

The Codex **Terms** tab is powered by an app-side glossary catalog under `src/data/glossary/` (statuses, stats, combat terms, mechanics and currencies). It is derived reference/help content for InfoTips and Codex deep links and is **not** part of the 7,612 indexed records or the 10 gameplay shards; no data counts change.

**`public/data/videos.json` (v5.0.0 release, 2027-01-01)** is a static curated fallback for the Community videos feature: **18 approved real Siralim Ultimate YouTube videos** (12 recommended + 6 alternates; every candidate verified via YouTube oEmbed + watch page + search on 2027-01-01), owner-curated, with categories **Guides 3, Builds & Combos 4, Runs & Boss Fights 4, News & Trailers 3, Community 4** (17 community channels + 1 official Thylacine Studios trailer; *Sisyphus Reborn* appears twice — Runs + News). It uses the same camelCase item shape as `GET /v1/videos` (`id`, `title`, `creator`, `creatorUrl`, `description`, `category`, `durationSeconds`, `recordedOn`, `tags`, `addedAt`, `updatedAt`) and is loaded only when the live Worker video feed errors or returns invalid data (with an explicit **Curated fallback** badge); since v5.1.0 a successful empty live feed (`[]`) stays empty and never resurrects this static fallback (`fetchVideosWithFallback` returns `{videos: [], source: 'live'}`). It is **not indexed record data**: it is not one of the 10 gameplay shards and `pipeline/validate_data.py` does not count it, so counts stay **6,609 records / 1,003 scenarios** and the 10 tracked gaps are unchanged. Worker-side curation lives in `ATLAS_DB` additive migrations `0004_videos.sql` (`videos`, `video_flags`) and `0005_seed_videos.sql` (idempotent `INSERT OR IGNORE` of the same 18 videos; applied remotely 2027-01-01, `videos` table 18 rows on live Worker `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` (applied on v5.0.0 Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`; no new migration in the v5.1.0 Worker redeploy)); cloud-backup dedupe lives in `BACKUP_DB` `migrations_backup/0002_backup_dedupe.sql` (applied remotely 2027-01-01, `backup_builds.content_hash` present). Those migrations are backend schema/seed files, not Atlas snapshot shards.

The retired editorial build-guide files are no longer part of the snapshot or build; `meta.json` carries no editorial guide entries. Indexed record counts are unchanged by that removal. `data/snapshots/2026-12-19/README.md` is the snapshot research folder's own note; the authoritative current machine-readable ledger is `public/data/meta.json` and this document. Game strings live in `game/*.json` plus `game/_meta.json` (source SHA-256 per CSV); cached wiki pages live in `wiki/*.json` (creatures, spells, Spell Gems, cards, trait materials, realms, gods, False Gods, Nether Bosses, Gate of the Gods).

## Source provenance

1. **Installed game (`game/*.json`)** — English gameplay strings extracted by `pipeline/capture_snapshot.py` from the locally installed 2.0 build's `localization/*.csv`. Covers names, effect text, rules, fixed data, story boss names, master names and False God lore. `gameTables` in `meta.json` records entry counts and source SHA-256 per CSV (creatures, traits, spells, perks, cards, projects, items, codex, masters, bosses, ui, misc). Installed `data.win` is YYC-compiled with no readable GML code, so mechanics come from documented effects/formulas.
2. **Siralim Ultimate Wiki (wiki.gg)** — cached by `pipeline/fetch_wiki.py` into `wiki/`:
   - Creature infoboxes and pages (class, base stats, Realm Depth, Source, trait, material, Avatars from `/Avatar` pages) for all **1,362** creatures.
   - Spell infoboxes (class, charges, Source) for all **747** spells, including multi-template Colorwave pages matched by class and Ignis Fatuus.
   - Spell Gems table (28 properties, God Shops, Favor Rank 4 / 1 Emblem in 2.0), 2.0 Cards table (155 sets / 465 effects), trait-material categories (1,738 materials), realm/god pages (Emblem Shops, Roaming races, object encounters, challenge traits), Guilds and False God pages.
   - **Scenario reference pages** (Rodian Creature Masters, Nether Bosses, Gate of the Gods, Guilds, False Gods) fetched 2026-12-20 and transcribed into `data/curated/scenarios.json` with source URLs so rebuilds stay offline.
3. **Siralim Ultimate JP Wiki (wikiwiki.jp/siralim_ult/)** — story walkthrough pages `Realm 1~30` and `Realm 31~63` (accessed 2026-12-20) for story boss realms/Realm Depths, Nether Boss trait tiers/fixed-team notes and the False God six-part boss structure. Baked into `data/curated/scenarios.json` with source URLs; 14 blank/JP-progression Favor Rank rows were filled from JP research (2 Azural materials remain without a documented Favor Rank).
4. **Curated/derived inputs (`data/curated/`)** — `core.json` (artifact types/slots/costs, gem/relic/anointment/team rules, personalities, positional perks and the four verbatim Riddle Dwarf templates `rules.riddleTemplates` from the installed `dialog.csv` `L_D_RIDDLE1`–`4`), `reference.json` (reference summaries), `scenarios.json` (1,003-entry curated scenario catalog). Every rule/fact notes evidence; scenario entries record confidence, stats policy, proxy flags, schema flags, provenance claims and unmodeled notes. These are editorial derivations, labeled as such. Scenario-level research metadata (`scenarios.json` `meta.realmInstability`, generated from `pipeline/instability_research.json`) records the Realm Instability 0–5 scale, unlock depth, documented effects and partial-modeling policy; it adds no records.
5. **Shared builds (`data/shared/approved/*.json` → `public/data/sharedBuilds.json`)** — owner-approved player submissions only. Built by `pipeline/build_shared_library.py`; the public shard starts empty. Pending, held, declined, raw or private submissions are never read or published. Approved records may carry optional `issueNumber`, `evidence` (deterministic Simulated summary), `reactions` (aggregate reaction snapshot), `supersedes`, `revisionHistory` and `publishedRevision` fields validated by `pipeline/shared_fields.py`; older records without newer optional fields remain valid. See [../SUBMISSIONS.md](../SUBMISSIONS.md) and [BACKEND.md](BACKEND.md).
6. **Asset extracts (`public/sprites/`, `public/sprites/icons/`, `public/anim/`)** — game art assets, not gameplay data (details below). All Siralim Ultimate content belongs to Thylacine Studios; see [../NOTICE.md](../NOTICE.md).

No third-party gameplay spreadsheets or gameplay data APIs are used. External planner/source URLs appear only as optional public provenance on submissions/approved Shared builds; they are not decoded for gameplay data. Community votes/submissions come from the `iru-api` v4 backend and D1 when configured; they are community metadata, not gameplay data. Owner-curated Community videos (v5.0.0 release, 2027-01-01; live, Worker + frontend) come from the committed static fallback `public/data/videos.json` or the live Worker `/v1/videos` feed when available; they are curated community metadata, not gameplay data or indexed records.

### In-game icon extraction

`pipeline/extract_icons.py` is a standard-library Python extractor for the installed Siralim Ultimate 2.0 `data.win` (Steam build `20548371`; source file size and SHA-256 are recorded in the manifest):

- **Decoder:** parses the GameMaker GEN8 `data.win` container (SPRT/TPAG/TXTR chunks), resolves icon sprites by name, decodes GameMaker `fioq` (and bzip2-wrapped `2zoq`) texture pages to RGBA and crops the target 16×16 / 32×32 icons. It is not a gameplay-string or code extractor; it only produces image assets.
- **Outputs:** optimized RGBA PNGs under `public/sprites/icons/<kind>/<slug>.png`, `public/sprites/icons/manifest.json` (schema version, generator, source build/size/SHA-256, counts, total bytes, aliases, icon paths/sizes) and the generated `src/lib/gameIcons.ts` manifest consumed by `GameIcon` / `gameIconUrl` / `resolveGameIconKey` (do not edit `gameIcons.ts` by hand).
- **Commands:** `python pipeline/extract_icons.py` re-extracts from the local game install (optional; uses the Steam path or `SIRALIM_GAME_DIR` / `--game-dir`). `python pipeline/extract_icons.py --check` verifies the committed PNG set, manifest counts/bytes/aliases and that `src/lib/gameIcons.ts` matches the manifest; it needs no game install. `pipeline/test_extract_icons.py` adds **15** pipeline tests; its `data.win` decode check is skipped when the game install is absent.
- **PWA caching:** `public/sprites/icons/**` is under `sprites/**` in Workbox `globIgnores`, so icons are not in the install-time precache; the runtime `sprites/*.png` `CacheFirst` cache (`atlas-sprites-v1`, up to 2,500 entries, 30 days) captures them on demand when online (see [DEPLOYMENT.md](DEPLOYMENT.md)).
- **Status:** asset files only, not gameplay data; the 7,612 indexed record count, source coverage and 10 gaps are unaffected.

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

### Creature sprites

`pipeline/extract_sprites.py` extracts missing battle sprites from the same installed 2.0 `data.win` (build `20548371`) and maintains `public/sprites/manifest.json` + `data/sprites/extracted.json` mappings:

- **Committed set:** **1,358** battle sprite PNGs (`public/sprites/manifest.json`: `total: 1358`, `extracted: 161`, `repoExisting: 1197`, total bytes 2,670,266) plus the tiny `spr_crits_battle_placeholder.png` marker. All **1,362 / 1,362** creatures resolve to a sprite (some creatures share a sprite/family fallback). Extracted sprites were audit-verified against the game (4 direct checks + 157 planner-decode/overworld matches).
- **Commands:** `python pipeline/extract_sprites.py` (local install; optional) and `python pipeline/extract_sprites.py --check` verify the committed files/manifest and report `OK: 1358 battle sprites (161 extracted + 1197 repo-existing) ... 1362/1362 creatures mapped`. `pipeline/test_extract_sprites.py` adds **13** pipeline tests (game-install checks skipped when absent).
- **PWA caching:** `public/sprites/*.png` is under `sprites/**` (never precached) and served by the on-demand `atlas-sprites-v1` runtime cache. Game art belongs to Thylacine Studios.

### Animation atlases

`pipeline/extract_animations.py` produces on-demand replay/UI effect atlases from the installed 2.0 game's animation data:

- **Committed set:** **23 lossless WebP atlases** under `public/anim/` (atlas bytes **2,898,094**, ~3.1 MB including manifest/metadata), containing **1,080 sprites / 11,327 frames** on 64×64 cells (16-column grid, default 12 fps, one-shot playback). Breakdown: creature **391 sprites / 4,606 frames** (including `anim_*` summon-effect silhouettes, not idle animations), relic **31 / 429**, spell **658 / 6,292**. Mappings reported by `--check`: creature 197 direct + 148 family (46 unmapped), relic 31/31, spell 593/658.
- **Commands:** `python pipeline/extract_animations.py` and `python pipeline/extract_animations.py --check` (`OK: 1080 animation sprites / 11327 frames in 23 lossless WebP atlases ...`); `pipeline/test_extract_animations.py` adds **11** pipeline tests.
- **Runtime:** `public/anim/manifest.json` is fetched on demand (`StaleWhileRevalidate` cache `atlas-anim-manifest-v1`); WebP atlases are `CacheFirst` (`atlas-anim-v1`, 32 entries, 30 days) and fetched only when a picker preview or Battle Replay needs FX (max 2 concurrent, static under reduced motion). Nothing under `anim/**` is precached. The 2.0 creature `anim_*` sheets are documented as summon-effect silhouettes, not idle animations.

## Counts and coverage

### Catalog counts

| Shard | Records | Notes |
| --- | ---: | --- |
| Creatures | 1,362 | All 1,362 have wiki base stats; 1,351 have documented Realm Depth, **11 without**; 160 new in 2.0; 40 have no trait material (31 Avatars + 9 special entries) |
| Traits | 1,780 | 1,763 sourced, 17 Unknown; includes non-stacking traits |
| Trait materials | 1,738 | 1,721 sourced, 17 Unknown; 40 creatures have no material |
| Spells | 747 | All 747 sourced (including Colorwave variants and Ignis Fatuus); 82 new in 2.0 |
| Specializations | 43 | 3 new in 2.0, 2 challenge, 42 starter-eligible, all with hooks |
| Perks | 661 | All sourced; includes Ascension and Anointment-eligible flags |
| Relics | 31 | 310 rank rows; all sourced |
| Card sets | 155 | 465 tier effects; all sourced |
| Artifact properties | 64 | 62 materials (47 trick + 15 stat) + 2 slot descriptors (1 trait, 1 spell) |
| Spell Gem properties | 28 | All sourced; every property records Favor Rank 4 / 1 Emblem in 2.0 |
| Reference rows | 324 | 30 gods/realms + 31 Avatars + 5 guilds + 10 False Gods + 38 statuses + 27 minions + 67 realm properties + 16 Nemesis modifiers + 100 Favor ranks |
| **Catalog total** | **6,609** | Across **10 gameplay shards** |
| Scenarios | **1,003** | Separate compiled scenario shard (see below) |
| Shared builds | 0 | Owner-approved submissions only; public shard starts empty |

### Specialization signature creatures (`signatureCreatureId`)

Three of the 43 specializations in `public/data/specs.json` carry an optional `signatureCreatureId` (the guaranteed unique party creature for that specialization in the installed 2.0 game):

- `spec:animator` → `creature:animatus` (Animatus)
- `spec:grovetender` → `creature:herbling` (Herbling)
- `spec:mermaid` → `creature:benthic-guardian` (Benthic Guardian)

The field is typed on `Spec` in `src/lib/types.ts`. `pipeline/validate_data.py` validates each optional value: it must be a non-empty creature id, must reference an existing creature, and no two specializations may claim the same creature. These links are metadata only — they add no records and leave counts, coverage and the 10 gaps unchanged. They drive the Workbench spec-switch auto-insert and Checks warnings (`src/features/workbench/setupHelpers.ts`, `src/lib/build.ts`); see [USAGE.md](USAGE.md#sheet-roster-inspector-and-categories). **Party uniqueness rule (v4.2.1):** each signature creature may appear **at most once in a party across primary and fusion slots** (`team-signature-duplicate-<creatureId>`), enforced by shared build validation and the optimizer; ordinary duplicate species remain legal. Validator coverage lives in `pipeline/test_build_shared_library.py`.

### Indexed records and source coverage

`meta.json` indexes **7,612 records** = **6,609** catalog records across 10 shards + **1,003** scenarios. **7,578 (99.6%)** are sourced; **34** are explicit Unknown.

| Source split | Catalog (6,609) | Scenarios (1,003) | Records (7,612) | Share |
| --- | ---: | ---: | ---: | ---: |
| Game only | 235 | 0 | 235 | 3.1% |
| Wiki only | 5,347 | 806 | 6,153 | 80.8% |
| Game + Wiki | 993 | 197 | 1,190 | 15.6% |
| Unknown only | 34 | 0 | 34 | 0.4% |
| **Sourced (not Unknown)** | **6,575** | **1,003** | **7,578** | **99.6%** |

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
| Scenarios | 1,003 | 1,003 | 0 | 0 | 806 | 197 |
| **Overall** | **7,612** | **7,578** | **34** | **235** | **6,153** | **1,190** |

- **Planner text match:** all **4,055 / 4,055** planner text records match installed 2.0 game strings (counted only when both name and description match a captured string). Breakdown (`textConfidence` in `meta.json`): traits 1,780/1,780, spells 747/747, perks 661/661, card effects 465/465, relic ranks 310/310, Artifact properties 64/64, Spell Gem properties 28/28.
- **Scenarios** (`public/data/scenarios.json`): **1,003 total** = **272 data-backed** (realm 116 + master 156), **595 Proxy** (realm depth packs 180 + Gate 300 + Nether Boss templates 105 + False God templates 10) and **136 profile-only** (story 21 + nether 105 + falsegod 10). Category counts: realm **296**, story **21**, nether **210**, gate **300**, master **156**, falsegod **20**. Confidence values: derived 116, template 456, proxy 295, profile 136. **Counts are unchanged from the previous snapshot.** See [SIMULATOR.md](SIMULATOR.md) for modeling rules and limits.

### Scenario schema additions (v4.2, no new scenario count)

- **`meta.realmInstability`** (validated by `pipeline/validate_data.py`): `name: "Realm Instability"`, legacy search alias `"insanity"`, scale `min: 0`, `max: 5`, `off: 0`, `unlockRealmDepth: 33`, `documentedEffects`, `modeling` (`enemyFusion`, `realmProperties`, `notModeled`), `researchFile: "pipeline/instability_research.json"` and scale source. It explicitly records the **partial model**: enemy fusion presence is a labeled deterministic approximation (15% per Instability level, capped at 75%, for eligible non-boss enemies in realm/master/custom encounters); extra Realm Properties are counted (wiki: 2 per level, one shown + one hidden) but their effects are not simulated; **no flat enemy level/stat multiplier** is modeled; cross-realm spawns, rewards and Gate companion randomization are not modeled.
- **Optional enemy `artifactTier`** (`ScenarioEnemySpec.artifactTier`, integer 1–50 or null; `src/lib/types.ts`, sanitized by `normalizeSimEncounter`): explicit override for an enemy's artifact tier. Missing/blank uses the modeled depth-scaled tier (`src/lib/sim/enemyLoadout.ts`: T5 at RD 1 up to T50 at RD 240+, with all unlocked stat/trick slots). The custom scenario/boss builder exposes the field; the compiled library scenarios do not set per-enemy overrides (their enemies use the depth-scaled default). `encounter` payloads are stored in `SimOptions.encounter` (up to 10 waves × 6 enemies).
- **Enemy loadout (modeled approximation, not data):** class-legal **property-less T15 Spell Gems** (up to 3 auto-assigned when none supplied), class artifact scaled by Realm Depth, no Relics/cards/Guilds/Nether Stone, innate/fused traits, and labeled benchmark boss multipliers for `isBoss` entries. These are simulator assumptions, not asserted game drops.

| Category | Total | Composition | Readiness |
| --- | ---: | --- | --- |
| Realm | 296 | 5 family six-stacks (2 curated + 3 derived roster group), 111 data-backed representative realm packs, 180 labeled Proxy depth packs (RD 100–239) | 116 data-backed + 180 Proxy |
| Story | 21 | 21 profile-only boss profiles (7 with documented JP mechanics) | 21 profile-only |
| Nether | 210 | 105 profile-only Nether Boss profiles + 105 labeled Proxy Nether Boss templates | 105 profile-only + 105 Proxy |
| Gate of the Gods | 300 | 30 gods × D1–D10 Avatar-backed proxy template encounters | 300 Proxy |
| Rodian Creature Masters | 156 | Wiki legacy six-creature teams (`template`) | 156 data-backed |
| False God | 20 | 10 profile-only boss profiles + 10 labeled Proxy False God templates | 10 profile-only + 10 Proxy |

## The 10 tracked gaps

All ten gaps are generated into `meta.json` and shown on the Codex Data tab (Overview and record drawers) and in relevant app panels:

1. **Creature Realm Depth:** all 1,362 creatures have wiki base stats (including Avatars from `/Avatar` pages), but 11 have no documented Realm Depth: Animatus, Benthic Guardian, Pandemonium King, Pandemonium Queen, Treasure Golem, Underdweller Fearmonger, Underdweller Hexblade, Underdweller Mischiefmaker, Underdweller Ripper, Underdweller Ritesmaster, Underdweller Rot-thief.
2. **Unknown Backer trait materials (17):** no documented source on the wiki or in installed game strings; kept explicit Unknown: !@#$ing Magnets, Adept's Tool Bag, Burnt Spoon, Counterclockwise Clock, Die Fragments, Ethereal Lens, Forbidden Relic Shard, Gemspike Shield Fragment, Horse Head in a Bed, Manual Kinetic Splitter, Nightmare Eyes, Rigged Die, Ruby Dagger, Sickly Toad's Stool, The Abraxas, Twin Gems, Venomous Stinger.
3. **No material creatures (40):** 31 Avatars and 9 special entries (Animatus, Cloth Abomination, Herbling, Mimic, Pandemonium King, Pandemonium Queen, Pandora, Thylacine, Treasure Golem) have no trait material documented ("No Material Exists"); their traits are innate/fusion/Nether only.
4. **God Shops / Favor ranks:** 2 of 207 regular god-shop creature materials (Death Axe and War Axe, Azural) have no documented Favor Rank on the wiki or JP progression research; their material/trait records keep only Trait Slot and Assassination Mission claims (no rank invented). 14 blank/JP-progression rows were filled from JP research; Spell Gem properties record Favor Rank 4 / 1 Emblem in 2.0.
5. **Profile-only scenarios (136):** Story bosses (21), Nether Bosses (105) and False Gods (10) have no documented base stats, levels or fixed companion rosters in structured data. They remain readable reference profiles with no invented waves; simulation falls back to the Training Dummy with a warning.
6. **Gate of the Gods proxy limits (300):** no separately published Gate-god stat block; enemy 1 is an Avatar-backed template (summonable Avatar base stats/class/ultimate spell, scaled at enemy level + benchmark `isBoss` multipliers ×25 HP / ×1.25 Atk & Int / ×1.15 Def / ×0.9 Spd), enemies 2–6 are a representative draw from the realm's Roaming-race pool, the 65% global indirect damage reduction is applied, and challenge traits are attached (27/30 modeled, 3 unmodeled; some approximate). Companions are not the game's exact random draw and the ultimate spell is not simulated as a separate boss action.
7. **Rodian Masters legacy template (156):** teams from the wiki's legacy table (confidence `template`, credited Aster's Steam guide). Names canonicalized from installed 2.0 master strings; 33 teams intentionally repeat creature IDs (preserved/allowed); 30 teams include documented off-race guests; teams/fusions/guests may differ in 2.0 or under Realm Instability. Mastery trait and family/race override are applied.
8. **Representative realm packs/family stacks (116 data-backed) and proxy depth packs (180):** 5 real-creature family six-stacks (2 curated + 3 derived roster groupings) and 111 representative realm packs are deterministic roster-derived samples, not exact encounter tables. The 180 proxy depth packs fill RD 100–239 with real data-backed creatures in synthetic rosters (explicitly labeled Proxy). Procedural realm generation, exact enemy level curves, object-encounter species weights, trait/gem rolls and Realm Instability property weights/magnitudes are not published and are not invented. **Realm Instability 0–5 is partially modeled**: enemy fusion presence uses a deterministic labeled approximation (15% per level, capped 75%) for eligible non-boss enemies; Realm Properties are counted (2 per level) but not simulated; no flat stat/level multiplier is invented. Enemy loadouts (class artifact scaled by depth up to T50 + up to 3 class-legal property-less T15 Spell Gems) are labeled Modeled approximations.
9. **Nether Boss / False God proxy templates (105 + 10):** labeled approximations — real statted creatures are mapped deterministically to documented themes/body parts, and core boss enemies use benchmark `isBoss` multipliers. Exact boss stats, traits, fixed teams and mechanics remain unmodeled. The 136 original profile-only entries stay profile-only; proxy templates are additional labeled coverage. Realm Instability 0–5 is partially modeled as noted above (enemy fusion approximation; Realm Properties counted not simulated; no flat stat/level multiplier).
10. **Simulator boundary:** story boss mechanics, False God six-part behaviors and Nether Boss trait tiers/fixed-team notes remain reference-only on profile entries; labeled proxy templates do not simulate those mechanics. Gate/Nether/False God companions and god templates remain limits; Realm Instability property effects, cross-realm spawns, rewards, Gate companion randomization and exact enemy level curves are not modeled (only the labeled fusion-presence approximation applies); combat is a deterministic expected-value model with explicit assumptions, not frame-perfect. Enemy loadouts are labeled Modeled approximations, not published game stats.

Additional resolved data policy: the Artifact **fourth stat slot** question is settled in data — one innate Artifact stat plus **three socketable Stat Slots at tiers 3/10/35** (the in-game Codex counts the innate stat as a slot; there is no fourth socket). Game-vs-wiki spelling and fixed data use installed 2.0 strings where they differ; difference notes are recorded in curated reference files.

## Snapshot notes (from `meta.json`)

- `gameStrings`: English gameplay strings captured from installed Siralim Ultimate 2.0 build `20548371`.
- `wikiCreatures`: creature infoboxes (species, class, stats, Realm Depth, Source, trait + material) including Avatar pages and disambiguation/spelling fallbacks.
- `wikiSpells`: spell infoboxes (class, charges, Source), including multi-template pages such as Colorwave matched by class.
- `wikiTraitMaterials`: material infoboxes plus rule pages (Nethermancer, Lord Zantai, Mega Magic, Rodian Creature Masters) cached by `pipeline/fetch_wiki.py`.
- `wikiSpellGems`: Spell Gems page (property jewels and God Shops; 2.0 jewel cost 1 Emblem at Favor Rank 4).
- `wikiGods`: 30 god Emblem Shop tables; 14 blank/JP-progression rows filled from JP research; 2 Azural materials remain rank-unverified.
- `wikiRealms`, `wikiFalseGods`, `wikiCards`: realm pages (classes, Roaming races, object encounters, god-shop races), False God pages and the 2.0 Cards table (155 sets).
- `curated`: `data/curated/*.json` rule summaries with per-fact evidence.
- `sharedBuilds`: owner-approved Shared builds compiled from `data/shared/approved/*.json`; only reviewed/approved content with public credit, reviewer, dates and public provenance; no private details. Optional `issueNumber`, `evidence`, `reactions`, `supersedes`, `revisionHistory` and `publishedRevision` fields included when present.
- `scenarios`: 1,003-entry scenario catalog — 5 derived roster samples for documented 6-of-race realm object encounters, 111 data-backed realm representative packs, 180 labeled proxy depth packs filling RD 100–239 (real data-backed creatures in synthetic rosters), 156 Siralim Wiki Rodian Master teams (legacy template; canonical names; 33 intentional duplicate-ID teams; off-race guests recorded), 21 story boss profiles (7 with documented JP mechanics; final Caliban at Realm Depth 63 per installed 2.0 achievement), 105 Nether Boss profiles + 105 labeled proxy templates, 300 Gate of the Gods Avatar-backed template encounters, and 10 False God profiles + 10 labeled proxy False God templates. The 136 original profile-only entries stay profile-only; proxy templates are additional labeled coverage. `meta.realmInstability` records the Realm Instability 0–5 scale/effects and partial-modeling policy; enemy specs support optional `artifactTier` overrides (none set in the generated library, available in custom encounters).
- `meta.json` carries no editorial guide entries; any legacy guide key in older snapshots is ignored/filtered by the Codex Data tab.
- **v5.1.0 (2027-01-01; live — Worker redeployed first as `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4`, no D1 migration; then frontend `gh-pages` `ef4bbf746f00f4462cf3d64e825bc3190f1a9327` / main release commit `442a5c1` / bundle `assets/index-DK0ldGbw.js`; no data changes):** counts, shards, snapshots (2026-12-19), `public/data/meta.json` counts/meta and the 10 gaps are unchanged — `version` only changes to `5.1.0`; still **6,609 records across 10 shards + 1,003 scenarios**. No schema or data edits; `public/data/videos.json` remains the static curated fallback (18 videos, not indexed record data and not counted by `pipeline/validate_data.py`); Worker live `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` (content-filter numeric hardening + 8s Turnstile siteverify timeout; no D1 migration applied/needed; previous v5.0.0 Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`). Full local smoke passed 30/30 sections in 539.5 s with zero console/script errors; live `meta.json` 5.1.0 confirmed and read-only live smoke passed 30/30 sections in 556.6 s with zero console/script errors.
- **v5.0.0 (released 2027-01-01; previous live frontend — two-repo release: Worker `3b951e37` live first, then frontend `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a` / main release commit `ff67c9d` + verification `caddfd7` / bundle `assets/index-Xr2p2_kN.js`, live `meta.json` 5.0.0; no indexed data changes):** counts, shards, snapshots (2026-12-19), `public/data/meta.json` counts/meta (`version` only changed to `5.0.0`) and the 10 gaps are unchanged — **6,609 records across 10 shards + 1,003 scenarios**. Adds only the static curated fallback `public/data/videos.json` (18 owner-curated real Siralim Ultimate YouTube videos, not indexed record data and not counted by `pipeline/validate_data.py`) plus Worker schema/seed migrations `0004_videos.sql` / `0005_seed_videos.sql` on `ATLAS_DB` and `0002_backup_dedupe.sql` on `BACKUP_DB` (applied remotely 2027-01-01; Worker live at v5.0.0 `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`, current live Worker `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4`).
- **v4.13.0 (released 2026-12-31, no data changes):** counts, shards, snapshots (2026-12-19), `public/data/meta.json` counts/meta (`version` only changed to `4.13.0`) and the 10 gaps are unchanged. App-side only: simulator accuracy pass 3 (calc+tests), icon-only Saved chip, Compare solo scorecard, Codex mobile tabs/cards, PWA update prompt, enemy-only damage kinds + `Simulated damage dealt`, expanded Acquisition (Farm board default + Route command toggle), Director's Cut Living Portal homepage, and Numbers Observatory Rail (real replay, tick benches, local-only remembered ticks, 2-step Upgrade). No data schema fields or records changed.
- **v4.12.0 (released 2026-12-31, no data changes):** counts, shards, snapshots (2026-12-19), `public/data/meta.json` counts/meta and the 10 gaps are unchanged — **6,609 catalog records across 10 shards + 1,003 scenarios (272 data-backed / 595 Proxy / 136 profile-only)**. App-side changes: simulator accuracy audit passes 1+2 (the 595 Proxy scenarios now include Gate's 300 in `scenarioCoverage.proxyTemplates`, and Gate scenarios show `Proxy` in command search/benchmark fallback ladder; no scenario data or readiness labels changed), animated Welcome Home at `#/`, one-page Numbers dashboard, phase-first Acquisition, chrome/topbar cleanup, numbered Settings flow + automatic persistence, and unified shortcuts. Meta gaps stay unfabricated.
- **v4.2.2 (no data changes):** counts, shards, snapshots, `public/data/meta.json` counts/meta and the 10 gaps are unchanged; `public/data/meta.json` reports version `4.2.2`. v4.2.2 changes are app-side only (Sheet absorbs Team, flattened Sheet categories + remembered category, in-app Acquisition checklist, real Spell Gem capacity/perk/trait/class rules + quick remove-gem, perk-aware advice, Artifact ordering, Inspector handle rail, tooltip hover persistence, native per-panel mobile scrolling) and add no data schema fields or records. The `signatureCreatureId` links and all shard contents are unchanged.
- **v4.2.1 (no data changes):** counts, shards, snapshots, `public/data/meta.json` counts/meta and the 10 gaps are unchanged; `public/data/meta.json` reports version `4.2.1`. v4.2.1 changes are app-side only (workspace tabs, cross-slot trait drag & drop, optimizer legality/signature uniqueness, live-only Optimize stage, tooltip/Owner copy fixes) and add no data schema fields or records.
- **v4.2.0 (no data changes):** counts, shards, snapshots, 7,612 indexed records, 1,003 scenarios and the 10 gaps stay the same. `public/data/scenarios.json` `meta` adds `realmInstability` (partial model: fusion approximation, properties counted not simulated, no flat stat multiplier); `ScenarioEnemySpec` accepts optional `artifactTier` (1–50) for custom encounters; enemy loadouts are a labeled simulator model (depth-scaled class artifact + up to 3 class-legal property-less T15 Spell Gems). `public/data/meta.json` reports version `4.2.0`; glossary terms live under `src/data/glossary/` and are not indexed data.
- **v4.1.0 (historical, no data changes):** counts, shards, snapshots and the 10 gaps were unchanged. `public/data/specs.json` added the three `signatureCreatureId` links validated above; the Codex **Data → Overview** shows the snapshot/build line once with compact disclosures, and all trust tiles and source totals still derive from loaded shards/`meta.json`.

## Pipeline and commands

Requirements: Node 20+ and Python 3.11+ (standard library only for pipeline scripts).

```bash
npm run snapshot                       # optional local capture of installed game strings (pipeline/capture_snapshot.py; no network)
npm run wiki                           # optional network: refresh cached wiki pages (pipeline/fetch_wiki.py)
python pipeline/wiki_refresh.py        # rebuild gameplay shards from snapshot + curated rules
python pipeline/build_scenarios.py     # rebuild public/data/scenarios.json + scenario ledger in meta.json
python pipeline/build_shared_library.py# rebuild public/data/sharedBuilds.json from data/shared/approved/*.json
python pipeline/validate_data.py       # validate all shards, approved Shared builds and scenarios
python pipeline/extract_icons.py       # optional: re-extract public/sprites/icons from installed 2.0 data.win (--check verifies committed files)
python pipeline/extract_sprites.py     # optional: extract missing battle sprites + manifest (--check verifies committed files)
python pipeline/extract_animations.py  # optional: extract lossless WebP animation atlases + manifest (--check verifies committed files)
python pipeline/research_instability.py# regenerate pipeline/instability_research.json from installed strings (no network)
npm run data                           # wiki_refresh -> build_scenarios -> build_shared_library -> validate_data
```

- Only the capture/extraction scripts (`capture_snapshot.py`, `extract_icons.py`, `extract_sprites.py`, `extract_animations.py`, `research_instability.py`) read the game installation; `fetch_wiki.py` is the only script that calls the wiki API. Everything downstream is offline and deterministic. The `--check` modes and their tests do not need the game install (install-dependent test cases skip when absent).
- `wiki_refresh.py`, `build_scenarios.py`, `build_shared_library.py` and `validate_data.py` take no subcommand arguments (the earlier four scripts do not use argparse); do not pass `--help` to them. `validate_data.py` honors the `SIRALIM_ATLAS_DATA_DIR` environment variable (default `public/data`) for alternate data directories.
- `pipeline/build_shared_library.py` reads only `data/shared/approved/*.json` and public data, never pending/raw/private data; it canonicalizes ids, regenerates notes/provenance and validates optional shared fields via `pipeline/shared_fields.py`. Its shard timestamp is deterministic (latest `approvedAt`, or snapshot date when empty).
- `pipeline/approve_submission.py` validates an owner-approved format-v1/v2 packet; `pipeline/publish_submission.py` is the one-command approve/publish flow (Simulated evidence via `pipeline/sim_evidence.mjs`, reaction snapshot, rebuild/validate/local commit, admin API PATCH); `pipeline/submission_queue.py` triages the backend queue. See [../SUBMISSIONS.md](../SUBMISSIONS.md).
- `npm run data` validates: **Validated 6609 records across 10 shards + 0 shared builds + 1003 scenarios** (`OK - no hard errors.`), including the optional `signatureCreatureId` links in `specs.json`, the scenario `meta.realmInstability` policy fields and scenario enemy `artifactTier` bounds.
- `pipeline/build_scenarios.py` now writes `meta.realmInstability` from the curated research metadata; `pipeline/validate_data.py` rejects missing/malformed instability metadata (must name Realm Instability, declare 0–5 with 0 = off, unlock at RD 33, list modeled/not-modeled effects and state no flat enemy stat/level multiplier). Custom-encounter `artifactTier` is sanitized to an integer 1–50 by the app.

## Checks and local verification

- `npm test` — Vitest suite (simulator/Effect IR/engine/trace/truth, defaults/Instability/enemy loadout, optimizer presets/scoring/multi-pool/search bounds, charts/visuals, workbench split/picker/trait compare/drag-swap/glossary, owner page, Home/Shared categories/sorting, Codex/Terms/glossary links, command palette, tooltip AST guard, data integrity, backup, icons/animations). Run it for the current exact test count; this doc intentionally avoids stale totals.
- Owner console — **61 Node tests** (`node --test tools/owner-console`); local PC-only fallback tooling, not part of the data pipeline.
- Python pipeline tests — run `python -m unittest discover -s pipeline -p "test_*.py"` for the current total (suites cover approval/publish/library, extraction, `iru_api`, sim evidence, submission queue and the pipeline validators; the count is not restated here).
- `python pipeline/validate_data.py` — `Validated 6609 records across 10 shards + 0 shared builds + 1003 scenarios.` / `OK - no hard errors.`
- `python pipeline/extract_icons.py --check` — `OK: 209 icons, 54,773 bytes` (status=38, class=5, stat=6, resource=5, spec=43, relic=31, minion=17, emblem=30, material=34).
- `python pipeline/extract_sprites.py --check` — `OK: 1358 battle sprites (161 extracted + 1197 repo-existing), 2,670,266 bytes; 1362/1362 creatures mapped`.
- `python pipeline/extract_animations.py --check` — `OK: 1080 animation sprites / 11327 frames in 23 lossless WebP atlases (2,898,094 bytes); mappings: creature 197 direct + 148 family (46 unmapped), relic 31/31, spell 593/658`.
- Browser smoke suite - Playwright checks in `scripts/smoke.mjs` (`npm run smoke`) against a preview/dev server (`BASE_URL`, optional `SMOKE_ONLY`). It is smoke-only since v4.4 removed the Tutorial page/media and `scripts/tutorial/verify-tutorial.mjs`; the v4.13.0 suite updates the full smoke suite (Director's Cut Living Portal homepage + `/builds?new=1`, icon-only Saved chip, Compare solo, Codex mobile tabs/cards, PWA update prompt, Numbers Observatory Rail with real replay/tick cells/remembered ticks/2-step Upgrade, expanded Acquisition Farm default + Route command, numbered Settings storage flow + auto-persist, unified shortcuts, plus retained Workbench/Optimize/Compare/Codex/Shared/Settings/storage/cloud backup/PWA coverage) and passes **29/29 sections** locally against a fresh production preview (`499.7 s`, zero console errors; `numbers-sticky` section retired) and live (512.4 s; meta 4.13.0 + bundle `assets/index-Dv8QAEc2.js`, Worker `/health` 200). v4.12.0 passed **30/30 sections** locally against a fresh production preview (`476.5 s`) and live (490.4 s); v4.11.0 last passed **30/30 sections** locally (`429.5 s`) and live (v4.10.0 29/29; v4.9.0 29/29; v4.8.0 28/28). The optional `iru-api` backend has **273 tests across 9 files** for the live Worker `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` + typecheck (previous v5.0.0 Worker `3b951e37` had 270/270 across 9 files; earlier `a802b02` + `48caed1` had 236 tests across 8 files; earlier Worker `6a08371`: 214 tests across 7 files, deployed 2026-12-28 before the v4.4.0 frontend, unchanged for frontend-only v4.5.0–v4.13.0). The v4.8.0+ frontend uses Worker `a802b02` + `BACKUP_DB` (`iru-api-backups`, production id bound, `migrations_backup/0001_cloud_backup.sql` applied remotely), deployed before the v4.8.0 frontend; the v4.9.0, v4.10.0 and v4.11.0 frontends (2026-12-30) and the v4.12.0/v4.13.0 frontends (2026-12-31) are frontend-only on the same Worker and v4.13.0 was the last release on that Worker before v5.0.0. **v5.0.0 release (2027-01-01; live — two-repo release: Worker then frontend):** `scripts/smoke.mjs` has a `videos` section (**30 sections** total) and updates home-empty/workbench/cloud-v48/mobile/guards including roster badge coverage; passed **30/30 sections** locally against a fresh production preview (**534.1 s**, zero console/script errors) and **30/30** live (**552.0 s**, zero console errors; live `meta.json` 5.0.0 + bundle `assets/index-Xr2p2_kN.js`, `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a`, main release commit `ff67c9d`); `public/data/videos.json` is a static curated fallback (not an indexed shard, `validate:data` still reports **6,609 records across 10 shards + 1,003 scenarios**); Worker tests **270/270 across 9 files** + typecheck at v5.0.0; Worker live at v5.0.0 `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266` (previous `a802b02`/`48caed1` was 236 tests across 8 files; current live Worker `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` has 273/273 across 9 files + typecheck). **v5.1.0 (2027-01-01; live — Worker redeployed first as `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` with no D1 migration; then frontend `gh-pages` `ef4bbf746f00f4462cf3d64e825bc3190f1a9327` / main release commit `442a5c1` / bundle `assets/index-DK0ldGbw.js`, live `meta.json` 5.1.0 confirmed):** smoke suite stays **30 sections** with updated homepage/videos/Codex assertions plus v5.1.0 Workbench/Advisor/Save-status-popover/roster coverage; targeted runs passed (home/videos 8 sections 127.8 s; Wave A 11 sections 247.3 s); full local release smoke passed 30/30 sections in 539.5 s with zero console/script errors; read-only live smoke passed 30/30 sections in 556.6 s with zero console/script errors. Local gate: Vitest **54 files / 979 tests** (fast 53 / 975), owner 61, Python 178, `validate:data` 6,609 records / 10 shards + 0 shared builds / 1,003 scenarios, `check:version` 5.1.0 in 5 places, build precache 168 entries / 20,599.68 KiB; Worker live `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` (no D1 migration applied or needed; content-filter numeric hardening + 8s Turnstile siteverify timeout).
- No GitHub Actions or CI runs these; run them locally before opening a PR or deploying. Deploy with `npm run deploy` (see [DEPLOYMENT.md](DEPLOYMENT.md)).
