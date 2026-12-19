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

Community build metadata and decoded planner links live in `data/community/`:

| Path | Notes |
| --- | --- |
| `community-builds.json` | Metadata for all 334 library builds: author, source post URL + label, planner URL, stage/RD from the post, era confidence, notes/description/setup. |
| `directory-builds.json` | The 16 tested builds from the Gamer of Passion Siralim Ultimate Community Build Directory. |
| `harvest-builds.json` | The 318 additional builds found on public Reddit, Steam Community, Something Awful, YouTube and wiki posts. |
| `decoded-builds.json` | Compact decoding of every planner share link (creature/fusion/Artifact-trait IDs, Nether targets, Anointments, Relics) produced by the Siralim Planner URL decoder. |

`public/data/communityBuilds.json` is generated from those files by `pipeline/build_community_library.py`.

Sprites in `public/sprites/` are mirrored copies of the game's battle sprites (game art belongs to Thylacine Studios; see `NOTICE.md`). They are asset files only and are not gameplay data.

No community spreadsheet or community API data (Compendium, 2.0 Creatures sheet, Structured Compendium, Rover API tables) is used or kept in this snapshot.

Curated summaries live in `data/curated/` (`core.json`, `reference.json`); every rule or claim notes its evidence or source URL. See `NOTICE.md` and `README.md` for attribution.

## Refresh procedure

1. Launch the updated 2.0 build once so Steam updates the installed files, then run `python pipeline/capture_snapshot.py` to re-extract local strings; record the new Steam build ID in `game/_meta.json`.
2. Run `python pipeline/fetch_wiki.py` to refresh the cached wiki pages for creatures, spells and Spell Gems (network step; everything after is offline).
3. Run `python pipeline/wiki_refresh.py` to rebuild the data shards from the game strings, wiki cache and curated rules.
4. Run `python pipeline/build_community_library.py` to rebuild `public/data/communityBuilds.json` from `data/community/`.
5. Run `python pipeline/validate_data.py` (or `npm run data` for steps 3-5). Inspect `public/data/meta.json` and the in-app Data & sources page for coverage and gap changes.
6. Run `npm test`, `npm run build`, then `npm run smoke` against a fresh preview build.
