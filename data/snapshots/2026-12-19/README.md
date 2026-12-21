# Snapshot 2026-12-19

Ruleset: **Siralim Ultimate 2.0 only** (Steam build `20548371`). Gameplay data in `public/data/*.json` is generated from the installed game files, the Siralim Wiki snapshot below, and `data/curated/`. No runtime or build step calls the network.

## What is here

| Path | Source | Captured | Notes |
| --- | --- | --- | --- |
| `game/*.json` | Locally installed Siralim Ultimate (Steam build `20548371`, `localization/*.csv`) | 2026-12-19 | English gameplay strings + Notes columns for creatures, traits, spells, perks, cards, projects, items, codex, masters, bosses, ui, misc. Extracted by `pipeline/capture_snapshot.py`; `game/_meta.json` holds source SHA-256 per CSV. Used for text verification, rules and fixed game data. |
| `wiki/creatures_wiki.json` | [Siralim Ultimate Wiki — Creatures](https://siralimultimate.wiki.gg/wiki/Creatures) + each creature page's wikitext (`action=query&prop=revisions`) | 2026-12-19 | Cached by `pipeline/fetch_wiki.py`. Feeds species/class, base stats, Realm Depth, Source (acquisition), trait + trait material for all 1,329 creatures with a wiki infobox. |
| `wiki/spells_wiki.json` | [Siralim Ultimate Wiki — Spells](https://siralimultimate.wiki.gg/wiki/Spells) + each spell page's wikitext | 2026-12-19 | Cached by `pipeline/fetch_wiki.py`. Feeds class, charges and Source (acquisition) for 741 spells; Colorwave ×5 and Ignis Fatuus have no wiki page and stay Unknown. |
| `wiki/spell_gems_wiki.json` | [Siralim Ultimate Wiki — Spell Gems](https://siralimultimate.wiki.gg/wiki/Spell_Gems) | 2026-12-19 | Spell Gem property jewels and their God Shops (all 28 properties verified against the wiki table). |
| `wiki/cards.json`, `wiki/cards.wikitext.txt` | [Siralim Ultimate Wiki — Cards](https://siralimultimate.wiki.gg/wiki/Cards) (`action=raw`) | 2026-12-19 | 2.0-updated card-set collection counts for all 155 sets (`family → [tier I, II, III]`) and raw wikitext. |
| `data/curated/scenarios.json` | Siralim Wiki pages [Rodian Creature Masters](https://siralimultimate.wiki.gg/wiki/Rodian_Creature_Masters), [Nether Bosses](https://siralimultimate.wiki.gg/wiki/Nether_Bosses), [Gate of the Gods](https://siralimultimate.wiki.gg/wiki/Gate_of_the_Gods) and Guilds (fetched 2026-12-20), the Siralim Ultimate JP Wiki story walkthrough ([Realm 1~30](https://wikiwiki.jp/siralim_ult/Realm%201~30), [Realm 31~63](https://wikiwiki.jp/siralim_ult/Realm%2031~63)), installed 2.0 game strings and `public/data/creatures.json` | 2026-12-20 | Curated scenario catalog: 5 real family six-stacks, 156 Rodian Master teams (legacy/community wiki table; two spelling aliases resolved; 33 teams intentionally repeat creature IDs), 21 story boss profiles, 35 Nether Bosses × 3 tiers, 30 Gate gods (traits + Difficulty 1–10 level table; proxy god isBoss multipliers disclosed), 10 False God profiles, and representative realm-pack rules. All network research is baked into this file; the builder stays offline. |

Community build metadata and decoded planner links live in `data/community/`:

| Path | Notes |
| --- | --- |
| `community-builds.json` | Metadata for all 334 library builds: author, source post URL + label, planner URL, stage/RD from the post, era confidence, notes/description/setup. |
| `directory-builds.json` | The 16 tested builds from the Gamer of Passion Siralim Ultimate Community Build Directory. |
| `harvest-builds.json` | The 318 additional builds found on public Reddit, Steam Community, Something Awful, YouTube and wiki posts. |
| `decoded-builds.json` | Compact decoding of every planner share link (creature/fusion/Artifact-trait IDs, Nether targets, Anointments, Relics) produced by the Siralim Planner URL decoder. |

`public/data/communityBuilds.json` is generated from those files by `pipeline/build_community_library.py`.

`public/data/scenarios.json` is generated from `data/curated/scenarios.json` plus the creature/trait/spell/gem-property/reference catalogs by `pipeline/build_scenarios.py`. It contains real creature-backed family six-stacks and realm representative packs, 156 wiki Rodian Master teams (labelled `template`; 33 teams intentionally repeat creature IDs as listed in the wiki table and are preserved), 21 profile-only story bosses, 105 profile-only Nether Boss profiles (35 × 3 tiers), 300 Gate of the Gods template/proxy scenarios (30 gods × 10 difficulties; enemy 1 is a clearly labelled proxy whose base stats are the average base stats of statted creatures, scaled at enemy level and then multiplied by the benchmark boss multipliers for `isBoss=true`: health x25, attack x1.25, intelligence x1.25, defense x1.15, speed x0.9; the god's challenge trait, Nether Orbs and other mechanics are recorded but not simulated), and 10 profile-only False God profiles with the six-part boss note. Realm packs are deterministic roster samples, not exact encounters. Every scenario records confidence, stats policy, provenance claims and unmodeled notes.

Sprites in `public/sprites/` are mirrored copies of the game's battle sprites (game art belongs to Thylacine Studios; see `NOTICE.md`). They are asset files only and are not gameplay data.

No community spreadsheet or community API data (Compendium, 2.0 Creatures sheet, Structured Compendium, Rover API tables) is used or kept in this snapshot.

Curated summaries live in `data/curated/` (`core.json`, `reference.json`, `scenarios.json`); every rule or claim notes its evidence or source URL. See `NOTICE.md` and `README.md` for attribution.

## Refresh procedure

1. Launch the updated 2.0 build once so Steam updates the installed files, then run `python pipeline/capture_snapshot.py` to re-extract local strings; record the new Steam build ID in `game/_meta.json`.
2. Run `python pipeline/fetch_wiki.py` to refresh the cached wiki pages for creatures, spells and Spell Gems (network step; everything after is offline).
3. Run `python pipeline/wiki_refresh.py` to rebuild the data shards from the game strings, wiki cache and curated rules.
4. Run `python pipeline/build_community_library.py` to rebuild `public/data/communityBuilds.json` from `data/community/`.
5. Run `python pipeline/build_scenarios.py` to rebuild `public/data/scenarios.json` and refresh the scenario ledger entries in `public/data/meta.json` from `data/curated/scenarios.json`.
6. Run `python pipeline/validate_data.py` (or `npm run data` for steps 3-6). Inspect `public/data/meta.json` and the in-app Data & sources page for coverage and gap changes.
7. Run `npm test`, `npm run build`, then `npm run smoke` against a fresh preview build.
