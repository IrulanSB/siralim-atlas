# Community planner import, macro text/share, keyword search & formulas (Workstream L)

This page documents the pure core modules, curated data and UI wiring added for community-planner polish. Nothing here calls the network at runtime, edits the Worker/backend, or changes version metadata.

## Siralim Planner import (`src/lib/siralimPlannerImport.ts`)

Public Siralim Planner links use the form:

```
https://berated-bert.github.io/siralim-planner/?b=<18 trait UIDs>&s=<spec>&a=<anointment IDs>&r=<relic UIDs>&n=<18 nether UIDs>
```

- `b` holds 6 party members × 3 trait slots `[innate, fused, artifact-trait]`. Each slot is a 6-character trait UID or `_` for empty.
- `n` (optional) holds 6 party members × 3 Nether Stone trait slots (trait slots 4–6 per member in Planner), same 6-character UID or `_` format.
- Trait UID = `md5(family.toLowerCase() + '_' + creature.toLowerCase() + '_' + trait.toLowerCase())[:6]`, recomputed at runtime from Atlas trait records. Two Planner spelling variants are carried as aliases in `data/curated/plannerMapping.json`: `Phenominal Possum` ↔ `Phenomenal Possum`, and `Scoundrel Strike` ↔ `Scoundrel's Strike`.
- Innate/fused UIDs map through the Atlas trait to the owning creature (`creature.traitId`); traits not owned by a creature (Backer/Nether-only traits) are skipped for innate/fused slots with an explicit unresolved reason, but remain valid as artifact traits or Nether traits. Ambiguous duplicate owners are reported rather than guessed.
- `s` is the 2-letter specialization abbreviation; all 43/43 specializations match by name (the Atlas data lacks abbreviations for Antiquarian `AQ`, Mermaid `MD` and Mesmerist `MM`, which the curated mapping supplies).
- `a` is concatenated 3-character anointment IDs (`spec abbreviation` + uppercase letter of the perk position in Planner's perk list). 604 IDs exist: 603 map to Atlas perks and `SMK` (`Purge`, Siegemaster) is reported in the unresolved list because Atlas has no matching perk.
- `r` holds up to 6 two-letter relic UIDs (or `_`), one per party member. Relic UID = lowercase ASCII letters-only characters at indexes 5 and 12 of the Relic's full title (31/31 verified); mapped plans are `{ relicId, bearer: memberIndex, rank: 1 }`.
- Artifact details, Spell Gems, cards, guilds and personality are not stored by Planner and remain empty Atlas defaults. The draft notes: `Siralim Planner does not store artifact details, gems, cards, guilds or personality — fill those in after import.`
- Malformed/truncated fields are handled without throwing: valid pieces still import, skipped fields are listed in `unresolved[]`, and fatal problems (not a Planner link, missing `b=`) return `ok: false` with a readable `error`.

Public API: `importFromSiralimPlanner(input, data)` returns `{ ok, error?, draft, preview, members, unresolved, notes, summary }`; helpers `parseSiralimPlannerLink`, `plannerTraitUid`, `plannerRelicUid`, `md5Hex` are exported for previews/tests.

### Provenance & license (Siralim Planner)

`data/curated/plannerMapping.json` is a compact interoperability mapping generated offline from the public **Siralim Planner** repository (`https://github.com/berated-bert/siralim-planner`, `version2` branch, commit `f6fe5ca9537785805a44ef30e3b9fd77fcde1536`), which is licensed **GPL-3.0**. Siralim Planner is a fan-made project by berated-bert.

- No Planner source code is copied into Atlas. The UID algorithms were independently reimplemented in TypeScript from the documented formats above; only factual identifier mappings (43 spec abbreviations → Atlas spec ids, 603 anointment UIDs → Atlas perk ids, 1 known-unresolved anointment record, and 2 trait-name spelling aliases) are stored.
- The mapping file retains attribution, source URLs and the GPL-3.0 notice. To the extent these mapping facts are treated as a derivative of Planner data, the mapping table is distributed under GPL-3.0 with attribution; Atlas's own game data comes from its installed-game/wiki snapshot as documented in `NOTICE.md`.
- Runtime import never contacts Planner or GitHub; it only parses the pasted link and uses committed Atlas data.

## Copy-Macro text & share codes

- `src/lib/macroText.ts`: `formatMacroText(macros, ctx?)` emits the Copy-Macro format (name line, exact-wording lines, blank line between macros). `parseMacroText(text, ctx?)` ignores `#` comment lines, separates blocks on blank lines, and returns per-line `ok`/`unresolved` results with parsed `MacroLineDef`s for OK lines. Unresolved lines are reported (never guessed) and skipped from the imported macros. `parseMacroLineText` parses a single line.
- `src/lib/macroShare.ts`: `SAM1` share codes use the same LZString URI-component codec approach as build share codes (`codec.ts`), with payload `{ v: 1, macros: [...] }`. `encodeMacroShare`, `decodeMacroShare`, `macroShareHash` (`#/macro/import/SAM1…`) and `buildMacroShareUrl` accept/emit single or multiple macros; decoding strips share links, validates through the shared macro sanitizer, and reports dropped invalid entries as warnings.

## In-context keyword search (`src/lib/keywordSearch.ts`)

`searchKeywords(query, data, { limit?, types? })` searches traits, spells, perks, glossary terms/statuses, and artifact / Spell Gem / realm properties. Ranking reuses `rankSearch` from `searchText.tsx` (exact/name matches rank above description mentions; every query token must match). Each result includes `type`, `typeLabel`, `subtype?`, `name`, verbatim `description`, `excerpt`, highlight ranges (`nameHighlights`, `descriptionHighlights`, `excerptHighlights`), the existing `SourceLabel` chip/tone, and a `#/codex?entry=…` deep link. `silenced` returns the Silenced status entry first plus traits and spells whose text mentions Silenced. `collectKeywordDocs` exposes the indexed corpus for tests/tools.

## Formula reference (`src/data/formulas.ts`)

Curated formula entries are grouped into **Stats & personality**, **Spell Gem capacity**, and **Damage, critical hits & dodge**. Every entry has an exact honesty label from `Game`, `Wiki`, `Game+Wiki`, `Unknown`, `Simulated`, `Modeled`, `Proxy`, explicit source references (verified against `SIM_CONSTANTS`, the assumption registry, `data.rules`, perks/traits/mods/creatures/statuses, and captured game strings) and worked examples. The Lv 100 Lazy Abomination Brute example uses the actual simulator formula (levels × base × 40%/30%/20% growth): Health 100 × 42 × 0.40 = 1,680; Attack 100 × 22 × 0.20 = 440; the unmodified Level × Base Stat product is 4,200 and neutral 30% growth gives 1,260. Gem capacity shows `3 base + 1 Spell Gem Slots trick + 1 Expanded Mind rank = 5` with the trick-magnitude caveat noted.

## UI wiring (Workstream L)

### Home Import modal & global paste target (`src/features/home/HomePage.tsx`, `ImportPreviewBits.tsx`, `src/lib/importDetect.ts`)

The Home **Import** modal (also opened by `/?import=1` and the command palette **Import build** action) detects pasted input in this order: Siralim Planner link/`?b=` query → SAM1 macro code/link → build JSON → build share code/link → Copy-Macro text → Siralim in-game export text → in-game/other text. Existing `SA1…` code/link, `.atlas.json`, drag/drop and `#/import/<code>` flows are unchanged.

- **Siralim Planner preview:** decodes locally with `importFromSiralimPlanner` and previews the spec, anointments, per-member creature/fusion/artifact trait/Nether traits, relic (rank 1, bearer), unresolved items (skipped) and the missing-fields note. **Import as new build** creates a local build named `Planner import — <Spec>` and opens its Workbench; artifact details, gems, cards, guilds and personality stay empty.
- **Siralim in-game export preview (`src/lib/siralimExport.ts`, Workstream H):** detects `========== CHARACTER` / `========== CREATURES` headers or `Spell Gems:` + `Innate Trait:` labels (single-line flattened or multi-line). Parses locally against the committed data: `Name, Spec` character header → build name `<Name>'s <Spec> build`; each `Level N <Name>` creature (level ignored, matched in `creatureByName`) → `creatureId`, `Personality:` → `personality` id, `Race / Class` line noted (export does not print fusion, so slots import unfused), base stat lines skipped with a note, `Innate Trait:` validated against the creature/looked up by name, `Artifact: <Type>` → `typeId`, `NN% <Mod>` lines → Stat/Trick Slots by exact material name (the first of 4 stat lines is treated as the artifact's innate stat; percentage rolls dropped with a note), `(Empty Trait Slot)` → `artifactTraitId: null`, an unlabeled line after the trait slot is assigned only when it exactly matches a Spell name (`artifact.spellSlotId`, e.g. `Death Blossom`), `(Empty Nether Slot)` → Nether disabled (filled Nether content is left unparsed/disabled and reported), `Spell Gems:` split by longest exact Spell names, `Relic: <Name> (Rank N)` → `RelicPlan { relicId, bearer, rank }`. **Only printed fields are imported; missing fields stay unset:** artifact tier `0`, Spell Gem tiers `0` with null properties, Nether disabled, fusion `null`, unknown personalities omitted — validation therefore flags unset tiers until the user fills them. Unknown names stay `null` in `unresolved[]` with a unique closest-match suggestion (never auto-applied); unknown sections/text go to `unknownLines[]` as “Not parsed yet”; incomplete pastes set `truncated`. Printed Spell Gems beyond modeled capacity keep every gem via an explicit `gemSlotBonus` (manual Spell Gem slots) recorded in the slot notes. **Import as new build** creates the local build with notes listing unset/unresolved/not-parsed items and opens its Workbench.
- **Macro preview:** detects `SAM1…` codes, `#/macro/import/SAM1…` links and pasted Copy-Macro text (a macro name line followed by verbatim `If <test group> …, <action>` lines; lines starting with `#` are ignored). Shows per-line OK/unresolved + editable macro names. Choose a local build and **Add to build** (one Undo step) or use **Copy macro** to copy the Copy-Macro text. No local build → guidance; in-game guide text shows a format hint instead of being parsed.
- **MacroBuilder / MacrosDetail (`MacroBuilder.tsx`):** existing **Copy Macro** stays. **Share macro** exposes the SAM1 code, share link, **Copy text** and **Download .txt**; **Import macro** opens an inline editable preview (paste text or SAM1 code/link → per-line OK/unresolved, editable names, cap messages) and **Add to build** respects the 24-macro / 20-line / 60-character caps as one Undo step.
- **`#/macro/import/SAM1…` route (`MacroImportPage.tsx`):** standalone route (also `/build/:id/macro/import/SAM1…` or `?build=<id>`) decodes and previews the macro, lets the user pick a local build (or preselects the route/query build) and adds it with Undo-friendly save. Invalid/truncated codes show the decoder error; no local builds shows guidance. **Download .txt** is also available from MacroBuilder; backups/Playbook/JSON exports are unchanged.

### In-context keyword search overlay (`src/features/search/`, `src/lib/keywordSearchUi.ts`)

A modal keyword overlay (dense, 390px-safe, `Esc` closes, focus restored) searches traits, spells, perks, glossary terms/statuses and artifact/Gem/realm properties via `searchKeywords`, grouped with source chips, highlighted verbatim excerpts and Codex deep links. Open it from the **Keywords** button in the DockPicker header (picker mode), the Workbench header keyword button (browse), the command palette **Keyword search** action, or a MacroBuilder trait/spell/buff/debuff parameter **Keywords** button (insert mode). In picker mode **Filter this picker** applies the query to the open picker's search in place; in parameter mode **Insert** fills the parameter with the matching trait/spell/status id (trait, spell, buff and debuff params only).

### Codex Formulas category + How? links (`src/features/codex/CodexFormulas.tsx`, `src/lib/formulaCodex.ts`)

The Codex adds a **Formulas** category (tab `formulas`) rendering `FORMULA_GROUPS` as worked-example cards with exact honesty label chips. Entries use `formula:<id>` detail ids resolved through the shared Codex rail (`CodexDetail`, `codexEntries`, `codexDocs`, `codexUrl`): deep links like `#/codex?tab=formulas&entry=formula%3Aspell-gem-capacity` open the entry, Codex search matches formulas, and resolvable formula references (creatures, traits, perks, artifact properties, statuses) cross-link into their Codex entries. Concise **How?** links jump to the matching formula entry from the Numbers Coverage formula/assumption panel (attack damage, crit chance/bonus, expected crit multiplier, dodge), the Spell Gems capacity breakdown (`spell-gem-capacity`) and the Inspector personality selector / InfoTip area (`stat-level-growth`).
