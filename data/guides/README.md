# Atlas build guide sources (`data/guides/<slug>.json`)

Each `*.json` file in this folder is one curated **Atlas build guide** (Atlas builds). The compiler
`pipeline/build_atlas_guides.py` validates and canonicalizes these files into
`public/data/atlasGuides.json`; `pipeline/validate_data.py` re-validates the compiled shard.
Atlas builds are **separate from Shared builds** (owner-approved player submissions). Terminology in
all text must be **Atlas builds / Atlas curated / Atlas build guide** — never "official" or
"Approved build".

Run `npm run data` (or `python pipeline/build_atlas_guides.py`) after editing. Invalid files reject the
whole batch without rewriting the shard. Re-running with unchanged sources is byte-identical.

## Top-level schema (strict allowlist — unknown keys rejected)

| Key | Required | Rules |
| --- | --- | --- |
| `slug` | yes | lowercase kebab-case, ≤80 chars, must match filename (`<slug>.json`) |
| `name` | yes | 3–70 chars, single line |
| `specializationId` | yes | resolves in `specs.json`; `specName` is derived by the compiler |
| `tags` | yes | ≤4 unique tags from the fixed vocab below |
| `difficulty` | yes | `beginner` \| `intermediate` \| `advanced` |
| `summary` | yes | 20–160 chars, single line |
| `overview` | yes | 80–4000 chars |
| `commentary` | yes | object with **all 11** keys below, each 1–limit |
| `stages` | yes | canonical order, unique, must include `early` and `endgame` |
| `evidence` | yes | evidence object below |
| `curator` | yes | 2–60 chars, single line |
| `revision` | yes | integer ≥1 |
| `createdAt` | no | ISO timestamp (≤40 chars); defaults to `<snapshot>T00:00:00.000Z` |
| `updatedAt` | no | ISO timestamp ≥ `createdAt`; defaults to snapshot timestamp |

**Fixed tag vocabulary (≤4):** `beginner-friendly`, `budget`, `no-relics`, `endgame`, `boss-killer`,
`speed-farm`, `auto-battler`, `tanky`, `glass-cannon`, `combo`, `low-apm`, `high-apm`, `realm-push`,
`experimental`, `thematic`.

**Commentary fields (all required on the guide; optional subset on a stage):**
`turnOrder` (1–1200), `macros` (1–1200), `statPriorities` (1–800), `matchups` (1–800),
`weakness` (1–600), `whenToUse` (1–500), `gate` (1–800), `mandatory` (1–800),
`anointNotes` (1–800), `relicNotes` (1–800), `changelog` (1–400).
`overview` + all commentary fields combined must be ≤12,000 characters.

### `evidence`

Required: `verification` (`simulated` | `in-game` | `mixed`), `dataVersion` (must equal the current
`meta.snapshot`, e.g. `2026-12-19`), `summary` (20–800 chars).
Optional: `rd` (1–600 or null), `scenarioIds` (≤20 ids that resolve in `scenarios.json`),
`engineSupport` (`strong` | `moderate` | `partial` | `design-first`), `knownModelGaps` (≤10 strings,
each ≤240 chars), `optimizer` (`dummyDamage` ≥0, `enemySurvivabilityPct` 0–100, `coveragePct` 0–100,
`objectives` ≤8 strings, `notes` ≤8 strings), `sim` (`horizonTurns` 1–50, `clearedScenarios`,
`failedScenarios`, `notes` ≤8 strings).

## Stages

Canonical order (all guides must include `early` and `endgame`; intermediate stages may be omitted):

| Stage | RD band (`rdTarget`) | Planning envelope (advisory, not a game restriction) |
| --- | --- | --- |
| `early` | 1–25 | Artifact ≤T5 · Gem ≤T5 · no Relics/cards/Nether/Guilds/Anointments/Ascension |
| `mid` | 26–64 | Artifact ≤T15 · Gem ≤T10 · no Relics/cards/Nether/Guilds/Anointments/Ascension |
| `late` | 65–239 | Artifact ≤T35 · Gem ≤T15 · Relics allowed · cards ≤T1 · no Nether/Guilds/Anointments/Ascension |
| `gate` | 240–414 | Artifact ≤T50 (+ extra upgrade) · Gem ≤T15 · Relics · cards ≤T2 · Nether allowed · no Guilds/Anointments/Ascension |
| `endgame` | 415–600 | Artifact ≤T50 (+ extra) · Gem ≤T15 · Relics · cards ≤T3 · Nether/Guilds/Anointments/Ascension allowed |

Each stage object:
- Required: `id`, `rdTarget` (integer in band), `headline` (3–120, single line), `summary` (20–800),
  `goals` (1–6 strings, each 1–200), `build` (full Build snapshot).
- Optional: `changes` (≤8 strings, 1–200), `tips` (≤8 strings, 1–240),
  `commentary` (partial object using commentary keys, each 1–limit), `upgradePriority`
  (≤8 strings, each 1–160).

Stage builds are full snapshots (6 party slots). Partial parties (1–6 creatures) are legal for
early/mid/late/gate if unused slots are pristine (or simply omit/empty gear there). The `endgame`
stage must field 6/6 creatures and be fully legal (0 `validateBuild` errors). Every stage build's
`specializationId` must equal the guide `specializationId`; `perkRanks`/`perkOrder` may only use that
specialization's perks. Relic bearers must target a filled slot. `nether` content requires an enabled
Nether Stone and Artifact tier 50 + extra upgrade. Gems are padded to the available slot count, so
omitting empty trailing gems is fine; more gems than slots is rejected.

### Build source shape

`build` is a `Build` object (`id`, `name`, `createdAt`, `updatedAt`, `dataVersion`, `isSample`,
`originSharedId`, `originGuideId`, `originStageId` are accepted but stripped/overwritten):

```json
{
  "notes": "",
  "specializationId": "spec:hell-knight",
  "party": [
    {
      "creatureId": "creature:...",
      "fusionId": null,
      "artifact": {
        "typeId": "sword",
        "tier": 5,
        "extraUpgrade": false,
        "statSlots": ["artmod:attack", null, null],
        "trickSlots": ["artmod:attackdamage", null],
        "spellSlotId": null
      },
      "artifactTraitId": null,
      "nether": {
        "enabled": false, "rarity": 0,
        "traitIds": [null, null, null], "spellIds": [null, null, null],
        "extraGemSlots": 0, "note": ""
      },
      "gems": [
        { "spellId": "spell:...", "tier": 5, "propertyIds": ["gemprop:...", null, null] }
      ],
      "notes": "Slot note preserved by the compiler."
    }
  ],
  "perkRanks": { "perk:...": 3 },
  "perkOrder": ["perk:..."],
  "anointments": [],
  "ascensionAllSpecs": false,
  "relics": [{ "relicId": "relic:...", "bearer": 0, "rank": 1 }],
  "cardTargets": { "cardset:...": 1 },
  "guildTargets": { "life": 10 }
}
```

The compiler keeps `perkOrder`, build notes, slot notes and Nether notes; it canonicalizes:
- `build.id` → `atlasg:<slug>:<stage>`
- `build.name` → `<guide name> · <Stage label>` when the guide name already starts with `<specName> — `; otherwise `<specName> — <guide name> · <Stage label>`
- slot ids → `ags-<slug>-<stage>-<n>`
- relic plan ids → `agr-<slug>-<stage>-<n>`
- timestamps/dataVersion → guide `createdAt`/`updatedAt` and `meta.snapshot`
- zero-valued `perkRanks`, `cardTargets`, `guildTargets` entries are dropped; empty gems are padded
  to the available gem slot count; origins/isSample are stripped.

## Health & safety

All public text is checked for control characters, HTML/script markup, email addresses, forbidden
provider names, legacy community references, replacement characters and disallowed terminology
("official", "Approved build"). Use plain text only. Do not include private/unknown keys — they are
rejected.
