# NOTICE — sources, attribution, and fan-project status

Siralim Atlas is an unofficial fan-made planner and sourcebook. It is not affiliated with, sponsored by, or endorsed by Thylacine Studios. Siralim Ultimate and all related names, effect text, sprites, artwork, music and other game content are the property of Thylacine Studios. If you enjoy the game, buy it: https://store.steampowered.com/app/1289810/Siralim_Ultimate/

## Gameplay data sources

- **Locally installed Siralim Ultimate (Steam build 20548371)**: English gameplay string tables extracted at `data/snapshots/2026-12-19/game/` for names, effect text, rules and fixed game data.
- **Siralim Ultimate Wiki** (https://siralimultimate.wiki.gg/): creature and spell infoboxes (class, base stats, Realm Depth, Source), the Spell Gems table and Cards table, the Combat, Debuffs and Class page formulas used by the simulator, and rules/sourcing details for artifacts, spell gems, relics/Reliquary, guilds, False Gods, realms, missions and exotics. Community-maintained; where it conflicts with the installed 2.0 build or official 2.0 patch notes, the latter take precedence and the discrepancy is recorded (for example the fourth Artifact Stat Slot gap).
- **Simulator assumptions**: the installed Siralim Ultimate data.win is YYC-compiled and has no readable GML code, so combat mechanics come from the wiki pages and installed game effect text; values not documented in either source are kept as named constants in `src/lib/sim/assumptions.ts` and displayed with every result.
- **Official Siralim Ultimate 2.0 patch notes** (https://www.thylacinestudios.com/blog/siralim-ultimate-2-0-patch-notes): authoritative for 2.0 additions and balance changes, including the third specialization set, Stardust/Glamour, Anointment exclusions, rune/portal changes, the 1-Emblem Spell Gem material price and rule adjustments.
- **Game sprites**: `public/sprites/*.png` are mirrored copies of the game's battle sprites (mirrored via Rover Microver's Siralim Ultimate API repository's `app/data/battle_sprites`; no code from that GPL-3.0 project is used). Game art remains Thylacine Studios' property.

No community-compiled gameplay tables are used: the build library is limited to real player builds decoded from public planner links (below), and the Codex/source data comes only from the installed game and the wiki.

## Community builds

- **Gamer of Passion — Siralim Ultimate Community Build Directory** (https://gamerofpassion.com/siralim-ultimate-build-directory): the 16 tested builds that seeded the library.
- **Public player posts** on Reddit (r/Siralim), Steam Community guides, Something Awful forums, YouTube descriptions and the Siralim Wiki: 318 further builds, all decoded from the Siralim Planner links their authors shared. Every build lists its author, source post and exact planner link; missing fields (what the planner link does not encode) stay empty.
- **Berated Bert's Siralim Planner** (https://berated-bert.github.io/siralim-planner/): external planner whose share-link format is decoded for the community library. Not code-copied and not required at runtime.

## Licensing

No license has been chosen yet for this repository's original code; treat it as private until the owner publishes it. Third-party data, game strings, names, sprites and other game content remain subject to their original owners' and maintainers' terms. Do not redistribute this repository's snapshot or sprites without checking those terms.
