# Siralim Atlas — Siralim Ultimate 2.0 Build Planner & Sourcebook

A standalone, offline-first build planner and sourcing companion for **Siralim Ultimate 2.0** (fan-made, unaffiliated with Thylacine Studios). Build or load a six-creature party, socket Artifacts and Spell Gems, choose specializations, perks, Anointments, Relics and card targets — then read or print an A4 plan sheet with a source card for every chosen item and a step-by-step acquisition guide.

**Live:** https://irulansb.github.io/siralim-atlas/ — installable PWA, works on phone and desktop.

The UI is a flat, dense planner in the spirit of Path of Building: a compact build list, a three-pane workbench (party rail / editor / sources + checks), a single-bar Codex browser, and a printable plan sheet. No hero pages or decorative cards.

**What it is:** a legality-checked loadout sheet, a per-item “where to get it” guide with evidence and confidence on every claim, and a library of **334 real community builds** decoded from public Siralim Planner share links. Gameplay data comes only from the **installed 2.0 game files and the Siralim Wiki** — no generated presets and no community spreadsheets or data APIs.

**What it is not:** a combat simulator, damage calculator, optimizer, save editor, owned-collection tracker, or sync service. Unknown data stays visibly unknown, and fields a planner link does not encode stay empty.

## Quick start

```bash
npm install
npm run dev        # local dev server (Vite)
npm run build      # type-check + production build into dist/
npm run preview    # preview the production build
npm test           # Vitest core + data integrity tests
npm run data       # rebuild public/data/*.json from snapshots + community links, then validate
```

End-to-end smoke checks use Playwright's Chromium against a preview build:

```bash
npm run build
npm run preview -- --port 4173    # leave running in another terminal
npm run smoke                     # 31 checks + screenshots -> test-results/
```

Requires Node 20+ (built with Node 26) and Python 3.11+ for the data pipeline.

## Using it

- **Builds** (`#/`): two tabs — **Build library** (334 community builds; filter by specialization and source era/stage, search by name, author, creature or Anointment, open details, one-click **Use build** / **Add to my builds** / **Acquisition guide**) and **My builds** (local list with party, legality and actions; saved in this browser's `localStorage`; create, duplicate, delete, export `.atlas.json`, or import a file / share code / share link).
- **Workbench** (`#/build/:id`):
  - **Party rail**: six ordered slots plus Team & rules.
  - **Per slot**: creature, fusion partner, innate/fused/artifact/nether traits, Artifact (type, tier, stat/trick/trait/spell/nether slots), Nether Stone blueprint, Spell Gems (spell, tier, properties), notes.
  - **Team & rules**: specialization, perk ranks, Anointments (Royal cap rules included), Relics and ranks, card-set targets, guild-rank targets, build notes.
  - **Sources panel**: a per-item source card stack for the selected item or every selected item in the slot.
  - **Checks panel**: hard errors vs soft warnings. It checks slot unlocks, material categories, gem class/duplicate/property limits, non-stacking trait conflicts, Anointment caps and eligibility, Relic duplicates and attunement, and more. It does not judge combat strength.
- **Plan sheet** (`#/build/:id/plan`): paginated into numbered **A4 pages** (210 × 297 mm) — a summary page (legality, origin, party & team at a glance), one full page per filled party slot, team-rule pages (specialization/perks/Anointments; Relics/cards/Guilds), and compact sources pages. Every page has a running footer with the build name, snapshot, game build and `Page n / N`. `@page { size: A4; margin: 0 }` with one sheet per printed page; also includes Markdown copy, JSON export, share link/code and print-to-PDF. On screens ≤ 820 px the pages reflow into single-column cards.
- **Acquisition guide** (`#/build/:id/guide`): the action-first companion to the plan sheet, opened from the **Acquisition guide** button beside Plan sheet in the workbench, from every community build's Details modal (it copies the build and jumps straight to the guide) or from the plan-sheet toolbar. Read-only, no checkboxes. It turns any build into:
  - a **route** of phases — Unlock & perks → Story opening (RD 1–25) → Campaign (RD 25–64) → Post-story (RD 65–239) → Gate of the Gods (RD 240–414) → Guilds & Anointments (RD 415+) → Ascension (only when the build buys the Ascension perk); where every step is one dense line (what to get or do, where, cost, RD/tier gate) and opens into bullets, per-slot items and the exact evidence cards with wiki links; and
  - a **shopping list** that aggregates every piece the build encodes: creatures (primaries + fusion partners, ×copies), Artifact Trait Slot materials, Stat Amber (×5 per stat slot), trick materials, Brimstone for authored Artifact plans, Spell Gems and spells (gems, Artifact Spell Slot, Nether targets combined), gem-property jewels, Nether Stone target rolls, Relics with unlock + rank costs in Piety, card counts, Guild ranks, perks and Anointments.
  - The header shows totals and **where the build comes from** — for community copies: author, stage, stated Realm Depth, era confidence, the author's original post, the exact Siralim Planner link it was decoded from, and a note listing which pieces the planner link does not encode.
- **Codex** (`#/codex`): search bar + tab strip over dense rows for creatures, traits, spells, artifact materials, gem properties, relics, specializations, perks, card sets, and a reference tab (gods, realms, avatars, guilds, False Gods, statuses, minions, realm properties, nemesis modifiers, favor ranks).
- **Data & sources** (`#/data`): game-file verification table, snapshot ledger, coverage table, rules footnotes, open gaps, the source registry (game files, official 2.0 patch notes, wiki) and a community-library ledger.

### Community build library (334 builds)

Every row is a real build shared by a player that carries a Siralim Planner link, decoded by our URL decoder and validated with the planner's own validator:

- **Sources:** 16 tested builds from [Gamer of Passion's Siralim Ultimate Community Build Directory](https://gamerofpassion.com/siralim-ultimate-build-directory) plus 318 builds from public Reddit (r/Siralim), Steam Community, Something Awful, YouTube and wiki posts. Every card credits its author and links the original post and planner share link.
- **What the planner link encodes:** specialization (or none), six creature slots with fusion partners, the 18 traits (innate + fused + Artifact trait per slot), Nether Stone trait targets, Anointments and Relics (bearer + relic id). We also decode the 18-char `b` block, 2-char Relic ids and 3-char Anointment codes directly from `b`, `s`, `a`, `r` query parameters.
- **What it does not encode:** Artifact type, tier, stat/trick materials and spell slot; Spell Gem picks and properties; cards; scrolls; personality; Realm Instability; specialization perk ranks. Those fields stay **empty** and are listed as missing — nothing is invented. Checks therefore flags `slot-artifact-no-type` (308 builds have only that warning; 26 are warning-free) and `team-no-spec` info for Any-spec builds. Artifact traits are legal at tier 15 minimum and Nether targets at tier 50 + extra upgrade; the guide treats those minimum tiers as synthetic (no crafting cost) and only emits trait-material / Nether steps.
- **Flags kept from the source post:** era confidence (`2.0` ×66, `2.0-era` ×22, `pre-2.0` ×246), stage (Story ×25, Post-story ×3, Gate of the Gods ×3, Guilds ×30, stage not stated ×273), author-stated tested Realm Depth (41 builds) and experimental flag (2 builds). Older links that encoded more than five Anointments are capped to the 2.0 cap of five with a note.
- **Validation:** all 334 builds validate with zero errors. Full-library tests cover counts, flags, references, codec round-trips and acquisition-guide invariants.

### Moving builds between computer and phone

There is **no account, server, or automatic sync**. Saves stay in the browser where you made them. To move a build, use **Plan sheet → Share** (link or `SA1…` code) or **Export JSON**, then paste/import it on the other device. The app is an installable PWA and works offline after the first load.

## Data snapshot

- Snapshot: `2026-12-19` · ruleset: **2.0 only** · Steam build `20548371`.
- **Installed game files:** English gameplay strings captured by `pipeline/capture_snapshot.py` into `data/snapshots/2026-12-19/game/*.json`. All 4,055 planner texts (traits, spells, perks, card effects, relic ranks, artifact materials, gem properties) match the local 2.0 strings.
- **Siralim Wiki (wiki.gg):** cached by `pipeline/fetch_wiki.py` into `data/snapshots/2026-12-19/wiki/`. Creature infoboxes supply class, base stats, Realm Depth, Source, trait and trait material; spell infoboxes supply class, charges and Source; the Spell Gems table supplies all 28 property jewels and God Shops; the Cards table supplies 2.0 card-set counts for all 155 sets.
- **Curated rules** in `data/curated/*.json` with evidence noted per fact (artifact costs, Reliquary costs, Royal Anointment caps, False God pools, 2.0 patch-note changes).
- **Evidence registry:** only `game-files`, `patch-2.0` and `wiki` (plus `none` for explicit unknown gaps). No Rover API, Compendium, 2.0 Creatures sheet or Structured Compendium evidence remains in any shard or in the source registry.
- **Sprites** are mirrored copies of the game's battle sprites in `public/sprites/` (1,198 files; game art belongs to Thylacine Studios). Creatures without a sprite show a class-colored monogram.

### Snapshot at a glance

| Measure | Value |
| --- | --- |
| Creatures | 1,362 playable entries (1,329 with wiki base stats; 33 without an infobox — Avatars, Nightmare, Phenominal Possum; 37 non-playable boss/NPC rows dropped) |
| Traits / trait materials | 1,780 / 1,738 (1,321 with a known source, 417 Unknown) |
| Spells | 747 (742 with a source; 5 Colorwave variants Unknown; Ignis Fatuus kept from game files) |
| Other catalogs | 43 specializations, 661 perks, 31 relics (310 ranks), 155 card sets (465 effects), 64 artifact materials, 28 Spell Gem properties, 31 Avatars |
| Indexed records (10 shards) | 6,609 |
| Records with at least one known way to obtain them | 6,187 (93.6%) |
| Records with only an explicit Unknown acquisition card | 422 (417 trait materials + 5 Colorwave spells) |
| Planner texts verified against local 2.0 strings | 4,055 / 4,055 |
| Community builds | 334 (0 errors, 308 warn-only, 26 clean) |

### Confidence model

| Badge | Meaning |
| --- | --- |
| **Verified** | Read directly from the installed 2.0 build / in-game text. |
| **Official** | Official 2.0 patch notes or developer material. |
| **Wiki** (stored id `community`) | Siralim Wiki (wiki.gg) or derived from it; traceable to a wiki page, not developer-confirmed. |
| **Unknown** | Not documented in our sources (`evidence: none`). Left as a gap; never guessed. |

Coverage, every known gap and the community-library ledger are visible on the **Data & sources** page and generated into `public/data/meta.json`.

### Known gaps (shown in-app)

- The 2.0 in-game Codex says maximum-tier Artifacts can have up to **4 Stat Slots**, while the documented tier table yields three (3, 10, 35). The planner uses the documented table and flags the fourth slot as unresolved.
- 33 creatures (mostly Avatars whose wiki page is a god page, plus Nightmare and Phenominal Possum) have no wiki infobox; their stats and sources are shown as unknown rather than guessed (Nightmare keeps its game-file source).
- Trait materials sold in God Shops are no longer listed as separate shop claims; the wiki's Assassination Mission route and the Artifact Trait Slot material are shown instead. 417 materials (Rodian Mastery, Backer and special boss traits) have no documented standard source and are flagged Unknown.
- Card-set collection counts use the wiki's 2.0 Cards table for all 155 sets, enforced with the game's 2.0 card-effect text.
- Spell Gem property Favor tiers are not listed on the wiki Spell Gems table; only the jewel, its God Shop and the 2.0 1-Emblem price change are recorded.
- Colorwave (Chaos/Death/Life/Nature/Sorcery) has no wiki page yet and carries an explicit Unknown card.
- Siralim Planner share links encode only traits, Nether traits, specialization, Anointments and Relics; Artifacts, Spell Gems, cards, scrolls, personalities and perk ranks are left unplanned unless the author's guide lists them.

## Project layout

```
data/
  snapshots/2026-12-19/        installed-game strings + cached wiki pages
  curated/                     rules + reference summaries with evidence notes
  community/                   community build metadata + decoded planner links
pipeline/
  capture_snapshot.py          extracts English game strings from the local install
  fetch_wiki.py                caches wiki.gg pages for creatures, spells, Spell Gems
  wiki_refresh.py              rebuilds the data shards from game files + wiki snapshot
  build_community_library.py   converts data/community/*.json -> public/data/communityBuilds.json
  validate_data.py             validates the shards + community library
  make_icons.py                generates PWA icons
public/
  data/                        generated JSON shards (committed)
  sprites/                     battle sprites (game art)
src/
  lib/                         types, data loader, build model/validation, codec, store, guide, community helpers
  components/                  shared UI, Picker, SourceCard
  features/home|workbench|team|plan|guide|codex|data/
  styles/                      base tokens + shell
```

### Pipeline

```bash
python pipeline/capture_snapshot.py        # optional: re-extract local 2.0 strings
python pipeline/fetch_wiki.py              # optional: refresh cached wiki pages (network)
python pipeline/wiki_refresh.py            # rebuild public/data/*.json from game + wiki + curated
python pipeline/build_community_library.py # rebuild public/data/communityBuilds.json
python pipeline/validate_data.py           # validate shards + community builds
```

`npm run data` runs the last three steps. `wiki_refresh.py` only reads committed snapshots and `public/data` (for the base catalogs it preserves); it never fetches live data. To decode additional community links, use the Siralim Planner decoder documented in the session notes and merge new entries into `data/community/` before rebuilding the library.

### Data model notes

- `public/data/`: `creatures` (1,362; 1,329 with wiki stats; 160 new in 2.0; `realmDepth` from wiki), `traits` (1,780; material names/ids, owners, wiki mission/innate claims + game-file fusion/trait-slot/nether rules), `materials` (1,738; sourced through their traits), `spells` (747), `specs` (43), `perks` (661), `relics` (31 × 10 ranks), `cards` (155 × 3 tiers), `artifactMods` (64), `gemProps` (28), `reference` (gods/realms, 31 Avatars, guilds, False Gods, statuses, minions, realm properties, nemesis modifiers, favor ranks), `rules`, `meta`, plus `communityBuilds` (334 decoded player builds).
- Community build copies keep `originCommunityId`; `src/lib/community.ts` resolves author/source/planner links, stage filters and confidence labels. The share codec preserves `originCommunityId` and ignores legacy `originPresetId` / `isSample` flags.
- `src/lib/guide.ts` builds the acquisition guide directly from a `Build` plus optional `CommunityBuildRecord`; per-slot copy, phase gates, spell-gem bucketing and shopping aggregation are covered by `guide.test.ts` for all 334 builds.

## GitHub Pages deployment

The app uses `base: './'` and hash routing, so `dist/` works from a project-page subpath. `.github/workflows/deploy.yml` runs tests + build and deploys `dist/` through GitHub Actions Pages on pushes to `main`. In the repo settings, set **Pages → Build and deployment → Source: GitHub Actions** once. No backend, secrets, or database are required.

## Verification

- `npm test` — 190 Vitest tests across:
  - `build.test.ts`: validation/cost/perk/gem/artifact/relic rules, fusion class inheritance, community-library audit (334 builds, 0 errors, flags, planner-only fields left empty, representative builds).
  - `codec.test.ts`: share codes, URL/import, malformed input, round-trips of all 334 community builds preserving `originCommunityId`, legacy flag cleanup.
  - `data.test.ts`: shard counts, game-file text verification, Anointment eligibility, card thresholds, material canonical names, reference normalization, Gate of the Gods sourcing, spell wiki gaps, source registries, referential integrity, duplicate IDs, markup/mojibake hygiene, snapshot sanitisation.
  - `guide.test.ts`: acquisition-guide invariants for all 334 community builds — phase order, creature/fusion coverage, totals vs costs, author origin/missing list, spell-gate bucketing, custom/Any-spec/empty builds, aggregated shopping rows.
- `python pipeline/validate_data.py` — 6,609 records across 10 shards + 334 community builds, no hard errors.
- `npm run smoke` — 31 Playwright checks against the production preview: community library (334 builds, spec/stage filters, detail modal with author + planner/source links + not-encoded notes), acquisition guide (phases, fusions, shopping list, author origin, step sources, workbench/plan links), data page (3 allowed sources + community ledger), Codex search + detail sheets with modal focus trap/restore, community build in workbench + team panel, paginated A4 plan sheet (15–17 pages for test builds, numbered footers, one 297 mm page per sheet with no overflow on screen or print, print emulation), share code/link round-trip and import, new-build editing + mismatch warning, reload persistence, mobile layouts with no horizontal overflow (home, codex, workbench, plan sheet, guide), mobile Codex deep-link tab centering, tablet nav labels + workbench quick bar, and offline PWA reload of home + Codex. Screenshots land in `test-results/` (git-ignored).
- Modal dialogs move focus inside, trap Tab/Shift+Tab and restore focus to the trigger on close; import errors announce via `role="alert"`; light/dark small text meets WCAG AA contrast.

## Attribution & licenses

- Fan project; not affiliated with or endorsed by Thylacine Studios. Siralim Ultimate, its names, effect text, creature sprites and other game content belong to Thylacine Studios.
- Gameplay data: the installed 2.0 game files, the **Siralim Ultimate Wiki** (wiki.gg) and the official 2.0 patch notes.
- Community builds: **Gamer of Passion — Siralim Ultimate Community Build Directory** plus public player posts on Reddit (r/Siralim), Steam Community, Something Awful, YouTube and the Siralim Wiki. Each build credits its author and links the original post and Siralim Planner share link. **Berated Bert's Siralim Planner** is the external planner whose link format is decoded; no code is copied and it is not required at runtime.
- Sprites are mirrored copies of the game's battle sprites (mirrored via the Rover Microver Siralim Ultimate API repository's `battle_sprites` folder; no GPL code is used).
- This repository's own code is currently unlicensed/private pending the owner's decision on publication and license. Third-party data/asset terms remain with their respective sources; see `NOTICE.md`.
