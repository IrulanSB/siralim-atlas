# Snapshot 2026-12-19

Ruleset: **Siralim Ultimate 2.0 only**. Everything in `public/data/*.json` is generated from this folder plus `data/curated/`. No runtime or build step calls the network.

## What is here

| Path | Source | Retrieved / captured | Notes |
| --- | --- | --- | --- |
| `game/*.json` | Locally installed Siralim Ultimate (Steam build `20548371`, `localization/*.csv`) | 2026-12-19 | English gameplay strings + Notes columns for creatures, traits, spells, perks, cards, projects, items, codex, masters, bosses, ui, misc. Extracted by `pipeline/capture_snapshot.py`; `game/_meta.json` holds source SHA-256 per CSV. |
| `compendium.xlsx` | [Siralim Ultimate Compendium](https://docs.google.com/spreadsheets/d/1qvWwf1fNB5jN8bJ8dFGAVzC7scgDCoBO-hglwjTT4iY/edit) (Version 2.0) | 2026-12-19 | Tabs: Traits, Spells, Relics, Cards, Riddles, God Shops, Avatar Reference Sheet, Blessings of the Gods, Realm Properties, Nemesis Modifiers, Favor Ranks — updated for game version 2.0 by its maintainers. |
| `creatures20.xlsx`, `creatures20.csv` | [Siralim 2.0 Creatures](https://docs.google.com/spreadsheets/d/1PGKg013mcIsd-k7uocXfjcHIgttEuv956CNijCTZkME/edit) | 2026-12-19 | New 2.0 creatures → class, trait name/description, race, trait material, realm, Rodian Mastery trait. |
| `structured/index.json` | [Siralim Ultimate Structured Compendium](https://github.com/Kleptichron/siralim-ultimate-structured-compendium) | 2026-12-19 | Built from the repo's `data/normalized` + annotations (`npm run build-index`). 4,164 records (1,780 traits, 747 spells, 661 perks, 465 card effects, 310 relic effects, 43 specs, 77 realm properties, 27 minions, 38 buffs/debuffs, 16 nemesis modifiers). Used for resolved text, slot tags, feature tags and spec/perk records. |
| `structured/normalized/*.json`, `structured/source_game/*.json`, `structured/source_csv/*.csv` | Same Structured Compendium snapshot | 2026-12-19 | Raw normalized records, game-string tables (including `tokens.json` for resolving `{TOKENS}`), and community CSVs. MIT-licensed project code/annotations; game text remains Thylacine Studios'. |
| `wiki/cards.json`, `wiki/cards.wikitext.txt` | [Siralim Ultimate Wiki — Cards](https://siralimultimate.wiki.gg/wiki/Cards) (`action=raw`) | 2026-12-19 | 2.0-updated card-set collection counts (155 sets, `family → [tier I, II, III]`), used for the planner instead of the Compendium sheet's older counts. Raw wikitext kept alongside the parsed JSON. |
| `api/creatures.csv`, `api/spells.csv` | [Rover Microver's Siralim Ultimate API](https://github.com/rovermicrover/siralim-ultimate-api) (base game v1.1.1) | 2026-12-19 | 1,201 creature rows (base stats, family, class, sources, innate trait, battle sprite filename) and 668 base-game spell rows with source labels. Treated as base-game/community data, never as proof of a 2.0 change. |
| `../../public/sprites/*.png` | Rover API `app/data/battle_sprites` | 2026-12-19 | 1,198 battle sprites (community API copies of game sprites; game art belongs to Thylacine Studios). |
| `game/*.json` (text verification) | Locally installed Siralim Ultimate 2.0 capture (`Steam build 20548371`) | 2026-12-19 | No new snapshot files needed: the already-captured `game/*.json` strings are the verification source for perk, card-effect, relic-rank, artifact-mod and spell-gem-property text. |

Curated summaries live in `data/curated/` (`core.json`, `reference.json`); every rule or claim notes its evidence or source URL. See `NOTICE.md` and `README.md` for attribution.

## Refresh procedure

1. Launch the updated 2.0 build once so Steam updates the installed files.
2. Run `python pipeline/capture_snapshot.py` to re-extract local strings; record the new Steam build ID in `game/_meta.json`.
3. Replace the public snapshot files above if newer community sheets or exports are available, and note the retrieval date.
4. Run `npm run data` (rebuild + validation). Inspect `public/data/meta.json` and the in-app Data & sources page: text drift, new/unmatched records, and coverage changes will show up there.
5. Run `npm test` and `npm run smoke` against a fresh preview build.
