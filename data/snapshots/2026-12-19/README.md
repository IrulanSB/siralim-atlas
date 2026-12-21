# Snapshot 2026-12-19

Ruleset: **Siralim Ultimate 2.0 only** (Steam build `20548371`). Gameplay data in `public/data/*.json` is generated from the installed game files, the cached Siralim Wiki snapshot, Siralim Ultimate JP Wiki story research, `data/curated/`, `data/guides/` and owner-approved Shared builds. No runtime or build step calls the network.

- Captured game strings: 2026-12-19 (`pipeline/capture_snapshot.py`).
- Scenario research pages fetched 2026-12-20; cached wiki pages last refreshed 2026-12-21 (`pipeline/fetch_wiki.py`).
- Compiled shards generated deterministically by the offline pipeline; see `public/data/meta.json` for exact counts, coverage and gaps.

## What is here

| Path | Source | Captured | Notes |
| --- | --- | --- | --- |
| `game/*.json` | Locally installed Siralim Ultimate 2.0 (Steam build `20548371`, `localization/*.csv`) | 2026-12-19 | English gameplay strings plus Notes columns for creatures, traits, spells, perks, cards, projects, items, codex, masters, bosses, ui and misc. Extracted by `pipeline/capture_snapshot.py`; `game/_meta.json` stores source SHA-256 and entry counts per CSV. Feeds text matching, rules and fixed game data. All 4,055 planner text records match installed 2.0 strings. |
| `wiki/creatures_wiki.json` | Siralim Wiki `Creatures` page + per-creature wikitext | 2026-12-19 (cache refreshed 2026-12-21) | Cached by `pipeline/fetch_wiki.py`. Feeds class, base stats, Realm Depth, Source (acquisition), trait and trait material for all 1,362 creatures, including Avatars from `/Avatar` pages and disambiguation/spelling fallbacks. All 1,362 have base stats; 1,351 have documented Realm Depth and 11 do not. |
| `wiki/spells_wiki.json` | Siralim Wiki `Spells` page + per-spell wikitext | 2026-12-19 (cache refreshed 2026-12-21) | Feeds class, charges and Source (acquisition) for all 747 spells, including multi-template Colorwave pages matched by class and Ignis Fatuus. 82 spells are new in 2.0. All 747 are sourced. |
| `wiki/spell_gems_wiki.json` | Siralim Wiki `Spell_Gems` page | 2026-12-19 | 28 Spell Gem property jewels and their God Shops, matched to the wiki table. Every property records the 2.0 cost of Favor Rank 4 / 1 Emblem. |
| `wiki/cards.json`, `wiki/cards.wikitext.txt` | Siralim Wiki `Cards` page (`action=raw`) | 2026-12-19 | 2.0-updated collection counts for all 155 card sets (465 tier effects) and raw wikitext. |
| `wiki/materials/` pages | Siralim Wiki trait-material categories (`Category:Trait_Materials`, `Category:Mastery_Sigils`, `Category:Nether_Boss_materials`) and rule pages (Nethermancer, Lord Zantai, Mega Magic, Rodian Creature Masters) | 2026-12-19 | Feeds 1,738 trait materials and sources: 1,721 sourced, 17 Backer-family materials stay explicit Unknown. 40 creatures have no material on the wiki (31 Avatars + 9 special entries). |
| `wiki/realms/`, god, False God, Gate and Nether pages | Siralim Wiki realm, god, False God and scenario pages (classes, Roaming races, object encounters, god-shop races, Emblem Shops, challenge traits, six body parts, Rodian Masters, Nether Bosses, Gate of the Gods) | 2026-12-19 / scenario pages 2026-12-20 | Feeds 30 realm/god references, 31 Avatars, realm packs, companion pools, Gate challenge traits and False God reference profiles. 14 blank/JP-progression Favor Rank rows filled from JP research; 2 Azural materials (Death Axe, War Axe) have no documented Favor Rank. |
| `data/curated/{core,reference,scenarios}.json` | Siralim Wiki scenario pages, Siralim Ultimate JP Wiki story walkthrough (`Realm 1~30`, `Realm 31~63`), installed 2.0 game strings and `public/data/*.json` | 2026-12-20 | Curated rules, reference summaries and the 708-entry scenario catalog with evidence and source URLs. All network research is baked into these files; builders stay offline. |
| `data/guides/*.json` | Siralim Atlas editorial curation | current | 12 Atlas build guide sources compiled by `pipeline/build_atlas_guides.py` into `public/data/atlasGuides.json`. Separate editorial library (not Shared builds, not part of the 7,317 indexed records). |
| `data/shared/approved/*.json` | Owner-approved player submissions only | current | Strict public allowlist per file; starts empty. Compiled by `pipeline/build_shared_library.py` into `public/data/sharedBuilds.json`. Pending/private data is never stored here. |

## Catalog and coverage summary

- **Indexed records:** 7,317 = 6,609 gameplay catalog records across 10 shards + 708 scenarios. Source split: 235 Game only / 5,868 Wiki only / 1,180 Game + Wiki / 34 Unknown = **99.5% sourced**. Atlas guides (12 guides / 60 stage snapshots) are counted separately and are not in the 7,317.
- **Creatures (1,362):** all with wiki base stats; 160 new in 2.0; 1,351 with documented Realm Depth; 11 without (Animatus, Benthic Guardian, Pandemonium King, Pandemonium Queen, Treasure Golem, Underdweller Fearmonger, Underdweller Hexblade, Underdweller Mischiefmaker, Underdweller Ripper, Underdweller Ritesmaster, Underdweller Rot-thief). 40 have no trait material (31 Avatars + 9 special entries: Animatus, Cloth Abomination, Herbling, Mimic, Pandemonium King, Pandemonium Queen, Pandora, Thylacine, Treasure Golem).
- **Traits (1,780) and materials (1,738):** 1,763 / 1,721 sourced; the same 17 Backer-family materials are Unknown (listed in `public/data/meta.json` and `docs/DATA.md`): !@#$ing Magnets, Adept's Tool Bag, Burnt Spoon, Counterclockwise Clock, Die Fragments, Ethereal Lens, Forbidden Relic Shard, Gemspike Shield Fragment, Horse Head in a Bed, Manual Kinetic Splitter, Nightmare Eyes, Rigged Die, Ruby Dagger, Sickly Toad's Stool, The Abraxas, Twin Gems, Venomous Stinger.
- **Spells (747):** all sourced, including Colorwave variants and Ignis Fatuus; 82 new in 2.0.
- **Specializations (43):** 3 new in 2.0, 2 challenge, 42 starter-eligible.
- **Other catalogs:** 661 perks, 31 relics (310 ranks), 155 card sets (465 effects), 64 Artifact properties (62 materials: 47 trick + 15 stat; 2 slot descriptors: 1 trait + 1 spell), 28 Spell Gem properties (all Favor Rank 4 / 1 Emblem), 324 reference rows (30 gods/realms, 31 Avatars, 5 guilds, 10 False Gods, 38 statuses, 27 minions, 67 realm properties, 16 Nemesis modifiers, 100 Favor ranks).
- **Artifact slots:** one innate Artifact stat plus three socketable Stat Slots (tiers 3/10/35); there is no fourth socket.
- **God Shops:** 205 of 207 regular god-shop creature materials carry Favor Rank/source details (14 blank/JP-progression rows filled from JP research); the 2 Azural materials (Death Axe, War Axe) have no documented Favor Rank and keep only Trait Slot and Assassination Mission claims. 205 God Shop acquisition claims carry Favor Rank/source details.
- **Planner text match:** 4,055 / 4,055 records match installed 2.0 game strings (traits 1,780, spells 747, perks 661, card effects 465, relic ranks 310, Artifact properties 64, Spell Gem properties 28).

## Scenarios (708)

`public/data/scenarios.json` is compiled from `data/curated/scenarios.json` plus the creature/trait/spell/gem-property/reference catalogs by `pipeline/build_scenarios.py`. It contains 708 scenarios:

| Category | Count | Notes |
| --- | ---: | --- |
| Realm | 116 | 5 real-creature family six-stacks (2 curated + 3 derived from documented six-of-race object encounters) and 111 deterministic representative realm packs across 30 realms (story-start and milestone depths 64 / 240 / 415). Roster-derived samples, not exact encounter tables. |
| Story | 21 | Profile-only: boss names from installed 2.0 strings, realm/Realm Depth from the JP Wiki story walkthrough; 7 include documented JP mechanics. No waves/stats/levels/companions invented. Final Caliban recorded at Realm Depth 63 per installed 2.0 achievement. |
| Nether | 105 | 35 Nether Bosses x 3 tiers, profile-only: class/race, trait names/tier text, materials, fixed-team notes and strategy; tier depths follow the wiki order `70+5i` / `245+5i` / `420+5i`. |
| Gate of the Gods | 300 | 30 gods x 10 difficulties. Allies fixed at Lv 100; enemy level follows the wiki Difficulty 1-10 table (100, 150, 200, 250, 300, 400, 500, 700, 1,000, 1,500). Enemy 1 is an explicitly labeled **Avatar-backed template** using the summonable Avatar's base stats, class and ultimate spell, scaled at enemy level and marked `isBoss` so benchmark boss multipliers apply (health x25, Attack x1.25, Intelligence x1.25, Defense x1.15, Speed x0.9). All Gate enemies receive the wiki's global 65% indirect damage reduction in simulation. Challenge traits: 27/30 modeled, 3 unmodeled (Absence of Light, Loif En't Fair, Spellpocalypse; some approximate). Enemies 2-6 are a representative draw from the realm's documented Roaming-race companion pool, not exact random companions. Caliban is recorded as extra challenge reference; the Avatar's ultimate spell is recorded but not simulated as a separate boss action. |
| Rodian Masters | 156 | Legacy wiki table (wiki credits Aster's Steam guide), confidence `template`; personal names canonicalized from installed 2.0 master strings and two spelling aliases normalized. Master scenarios apply the **Mastery trait** plus the wiki team's **family/race override**. 33 teams intentionally repeat creature IDs (preserved/allowed); 30 teams include documented off-race guests. Teams/fusions/guests may differ in 2.0 or under Realm Instability. |
| False God | 10 | Profile-only: bounty costs, specializations, inscriptions, six documented body parts and per-boss mechanics/strategy; lore from installed 2.0 strings. No waves or invented stats. |

Readiness: **272 data-backed** (realm 116 + master 156), **300 Gate proxy**, **136 profile-only** (story 21 + nether 105 + falsegod 10). Every scenario records confidence, stats policy, provenance claims and unmodeled notes.

### Scenario limits and the 9 tracked gaps

- **Profile-only (136):** story, Nether and False God entries have no documented base stats, levels or fixed companion rosters in structured data; they are readable in the library but blocked from simulation. A stale/saved selection falls back to the Training Dummy with a warning. Documented mechanics/trait tiers/materials/body parts/strategy stay reference-only.
- **Gate proxy limits:** no separately published god stat block, so the Avatar-backed template, global 65% indirect DR, challenge traits (27/30 modeled, 3 unmodeled), representative companion draw and unmodeled ultimate-spell boss action are the explicit boundary.
- **Rodian Master template limits:** legacy wiki templates; intentional duplicate creature IDs (33 teams) and off-race guests (30 teams) are preserved/recorded; Mastery and family/race override applied.
- **Realm samples:** representative packs/family stacks are deterministic roster-derived samples; procedural realm generation, exact enemy level curves, object-encounter species weights, trait/gem rolls and Realm Instability weights/magnitudes are not invented. Fusion probabilities are not modeled.
- **Simulator limits:** deterministic expected-value combat with explicit named assumptions; not a frame-perfect clone. Unmodeled effects stay listed; profile-only scenarios invent no waves.
- **Catalog gaps:** 11 missing Realm Depths, 17 Unknown Backer trait materials, 40 no-material creatures, 2 Azural materials without Favor Rank, and the scenario/simulator limits above are the 9 gaps tracked in `public/data/meta.json` and shown on the Data page. Full list and Unknown names: [`docs/DATA.md`](../../../docs/DATA.md).

## Shared builds (owner-approved public library)

The public Shared builds shard starts empty - no builds are seeded. Submissions arrive through the in-app format-v2 packet pasted into the public GitHub issue form (`submit-build.yml`, labels `submission` / `status:pending`). Format v2 supports partial parties (1-6 creatures with pristine empty slots), optional author commentary fields, content warnings and per-slot notes. The owner reviews in issue comments/labels, requests changes when needed and runs `pipeline/approve_submission.py` locally; only explicitly approved records are written to `data/shared/approved/<slug>.json`, then rebuilt, committed and merged. Pending, declined or private submissions never enter the public data. Full schema, limits, workflow and CLI: [SUBMISSIONS.md](../../../SUBMISSIONS.md).

| Path | Notes |
| --- | --- |
| `data/shared/approved/<slug>.json` | One owner-approved public record per file (strict public allowlist only: credit/author, description/strategy fields, commentary, tags, stage/RD, reviewer display name, optional reviewer note, review/approval dates, publishedRevision, submission id, optional provenance URLs and canonical Build). No raw/pending submissions, private contact details or review threads are stored here. |
| `public/data/sharedBuilds.json` | Generated by `pipeline/build_shared_library.py` from `data/shared/approved/*.json` only. Each published entry carries an **Approved build** badge, "Reviewed & approved by &lt;display name&gt;" with date and optional reviewer note, public credit and commentary. The builder validates the full build, canonicalizes ids (`shared:<slug>`, `shared-<slug>`, `ssl-<slug>-N`, `srl-<slug>-N`), recomputes `extras` and regenerates public build notes from approval/provenance data. The shard timestamp is deterministic (latest `approvedAt`, or the snapshot date when empty). |

Legacy saved copies made from the retired legacy library are migrated locally by stripping the dead legacy origin and its generated note while keeping the build data and user notes; new copies of Shared builds carry `originSharedId`. The retired legacy library has been removed.

## Atlas build guides (separate editorial library)

`data/guides/*.json` holds **12 curated Atlas build guides** compiled by `pipeline/build_atlas_guides.py` into `public/data/atlasGuides.json` (60 stage snapshots, five per guide: `early`, `mid`, `late`, `gate`, `endgame`). They are editorial guides, separate from owner-approved Shared builds and **not** counted in the 7,317 indexed records. Each guide has commentary, evidence (`verification: simulated`, engine support, listed scenarios, optimizer metrics, known model gaps) and advisory planning envelopes. See [docs/ATLAS_GUIDES.md](../../../docs/ATLAS_GUIDES.md).

## Refresh procedure

1. Launch the updated 2.0 build once so Steam updates the installed files, then run `npm run snapshot` (`python pipeline/capture_snapshot.py`) to re-extract local strings; record the new Steam build ID in `game/_meta.json` and update the snapshot metadata/docs if the date/build changes.
2. Optionally run `npm run wiki` (`python pipeline/fetch_wiki.py`) to refresh cached wiki pages (network step; everything after is offline). Update curated research files (`data/curated/*.json`) and any resolved notes (for example fetched-at dates, new ranks) with evidence/source URLs.
3. Edit or add Atlas guide sources in `data/guides/*.json` (schema: `data/guides/README.md`), and add approved Shared build inputs in `data/shared/approved/*.json` only after owner review.
4. Run `npm run data` - executes `wiki_refresh.py`, `build_scenarios.py`, `build_atlas_guides.py`, `build_shared_library.py` and `validate_data.py`. It rebuilds the 10 gameplay shards, scenarios, Atlas guides and Shared builds shard, updates `public/data/meta.json` and validates all counts/gaps/source coverage.
5. Validate: Python pipeline tests (59: 36 approval + 11 Shared-build shard + 12 Atlas guides), `npm test` (971 Vitest tests across 67 files), `npm run build`, and `npm run smoke` against a preview build. There is no GitHub Actions or CI.
6. Inspect `public/data/meta.json` and `#/data` for coverage and gap changes. Commit updated snapshot/curated/guide/approved inputs and generated `public/data/*.json`; deploy separately with `npm run deploy` (see [docs/DEPLOYMENT.md](../../../docs/DEPLOYMENT.md)).

Sprites in `public/sprites/` are mirrored copies of the game's battle sprites (1,198 files; asset files only, not gameplay data). Game art belongs to Thylacine Studios. No third-party gameplay spreadsheets or gameplay data APIs are used. See [NOTICE.md](../../../NOTICE.md) for attribution and [docs/DATA.md](../../../docs/DATA.md) for full source and gap details.
