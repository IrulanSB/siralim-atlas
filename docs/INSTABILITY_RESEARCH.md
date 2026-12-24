# Realm Instability research (Siralim Ultimate 2.0, build 20548371)

**Game name:** **Realm Instability** (not "Realm Insanity" — "insanity" is only a common player misnomer kept as a search alias in `scenarios.json` metadata; the installed game strings and wiki call it Realm Instability).

Status in the Atlas simulator (v4.2.1): **`partially_modeled`** (`src/lib/sim/instability.ts`, `pipeline/instability_research.json`). The scale is real (0–5; 0 = off, unlocked after the Realm Depth 33 story boss; not Gate difficulty) and is accepted in **Settings → Sim & replay** and in Numbers' local **Run overrides** drawer. The game publishes no per-level fusion chance, property power or enemy stat table, so the simulator models only what it can label honestly: enemy fusion presence is a deterministic **modeled approximation**, while Realm Properties are counted as metadata and their effects are **not simulated**.

## Sources inspected

- Installed localization: `C:/Program Files (x86)/Steam/steamapps/common/Siralim Ultimate/localization/{codex,ui}.csv`
- Installed `data.win` (GEN8, ~904 MB): readable string tables/UI keys only; string key hits confirm the same
  localization keys are embedded. It does not carry GML bytecode (the game is a YYC/LLVM build; numeric code lives
  in `SiralimUltimate.exe`).
- Repo snapshot: `data/snapshots/2026-12-19/game/{codex,ui}.json` (verbatim English strings, same wording as
  installed CSVs), `wiki/gate_wiki.json`, `wiki/nether_bosses_wiki.json` and realm pages.
- Generated machine-readable evidence: `pipeline/instability_research.json` (produced/updated by
  `pipeline/research_instability.py`).

## What the installed 2.0 game actually says

Verbatim Codex entry `L_CODD_REALMS_REALM_INSTABILITY`:

> Later on, you will be able to adjust a value called Realm Instability at the Teleportation Shrine. Realm
> Instability can be set from 1 to 5, or you can simply turn it off by setting it to 0.
>
> Realm Instability has several effects on your realms:
> - Creatures from other realms can spawn in realms they normally couldn't be found in.
> - Number of Realm Properties will increase and they'll all be stronger.
> - Enemies have a chance to be Fused.
>
> In return for the increased difficulty that comes with Realm Instability, you will earn greater rewards from
> these realms as well.

Additional installed strings and wiki pages:

- `L_TUTORIAL_DESC_REALM_INSTABILITY`: repeats the 0–5 scale and the three effects (other-realm creatures, stronger
  Realm Properties, Fused enemies, greater rewards).
- `L_CODD_REALMS_REALM_PROPERTIES`: “The higher your Realm Instability, the more properties you'll encounter.”
- `L_TELESHRINE_INSTABILITY_INFO2`: `Extra Realm Properties: {1}` with note `1 = number of extra realm properties`.
- `L_TELESHRINE_HIDDEN_PROPERTIES`: `Hidden Realm Properties: {1}` (one shown + one hidden per wiki/UI).
- `L_CODD_GATEOFTHEGODS_GATE_OF_THE_GODS_KEYS` / `L_CODD_NETHERBOSSES_INTRODUCTION`: higher Instability gives more
  Gate key fragments/keys from Nether Bosses.
- Wiki `gate_wiki.json`: if the last realm entry had Instability on, Gate of the Gods fights also use random
  creatures instead of native ones. Wiki `nether_bosses_wiki.json` notes the key-fragment increase
  (“need to add how many exactly”).
- Wiki realm pages: each Instability level adds **2 Realm Properties** (one shown, one hidden); property magnitudes
  remain undocumented.

## What is NOT documented / extractable

- No per-level table of extra Realm Properties counts beyond the wiki's 2-per-level count (UI placeholder `{1}`).
- No fusion chance per Instability level (the game only says enemies "have a chance to be Fused").
- No per-property magnitude scaling, enemy stat/level multiplier, spawn weights, or reward/key multipliers.
- 67 realm-property labels exist in `public/data/reference.json`, but labels only; no values or magnitudes. The 16
  Nemesis modifiers are a separate system and are not Instability.

## Decision implemented (partial model)

- `SimOptions.instability` accepts 0–5 (normalized/clamped; default 0). `scenarios.json` carries matching
  `meta.realmInstability` metadata (name, alias, 0–5 scale, unlock RD 33, documented effects, modeling policy,
  research file).
- `src/lib/sim/instability.ts` exposes status **`partially_modeled`**, the 0–5 scale, verbatim documented effects,
  sources and concrete modifiers:
  - **Enemy fusion presence — modeled approximation:** eligible **non-boss** enemies (without an existing fusion and
    without proxy stats) in **realm**, **master** and **custom** scenarios get a deterministic chance of
    **15% per Instability level, capped at 75%** (level 1 → 15%, level 5 → 75%) to fuse with another real creature
    from their wave. Real fusion stat averaging and fused trait apply; the exact game chance is not published and
    the approximation is labeled everywhere. `resolveSimScenario` applies this deterministically, reports
    `instabilityFusedCount` / `instabilityFusionChancePct` and adds a partial-model warning; exact scenario fusion
    choices are not overridden.
  - **Realm Properties — counted, not simulated:** wiki count **2 extra Realm Properties per Instability level**
    (one shown + one hidden) is surfaced as metadata (`extraRealmProperties`) and summary copy, but property effects
    and magnitudes are **not simulated** and no property labels or Nemesis modifiers are substituted.
  - **No flat multiplier:** no flat enemy level or stat multiplier is applied for Instability; Instability is not
    Gate difficulty.
  - **Not modeled:** cross-realm creature spawns/roster replacement, reward scaling, Gate key fragments and Gate
    companion randomization remain listed as unmodeled notes.
- UI shows honest labels such as `Realm Instability 0–5`, `Enemies have a chance to be Fused (modeled approximation)`
  and `Realm Properties counted (not simulated)`; Nemesis modifiers and realm-property labels are never presented as
  Instability 1–5 modifiers.
- If exact numeric tables are documented later, add them to a curated data file (and update this doc, the research
  ledger and tests) before wiring further modifiers.

## Sources kept in the research ledger

`pipeline/instability_research.json` keeps the verbatim source strings and keys (`L_CODT_REALMS_REALM_INSTABILITY`,
`L_CODD_REALMS_REALM_INSTABILITY`, `L_CODD_REALMS_REALM_PROPERTIES`, `L_TELESHRINE_INSTABILITY`,
`L_TELESHRINE_INSTABILITY_HEADER`, `L_TELESHRINE_INSTABILITY_INFO1/INFO2`, `L_TELESHRINE_HIDDEN_PROPERTIES`,
`L_TUTORIAL_REALM_INSTABILITY`, `L_TUTORIAL_DESC_REALM_INSTABILITY`, `L_TUTORIAL_DESC_REALM_PROPERTIES`,
`L_CODD_GATEOFTHEGODS_GATE_OF_THE_GODS_KEYS`, `L_CODD_NETHERBOSSES_INTRODUCTION`, `L_CHOICE_GOBLET_GREETING`) plus the
wiki file references and the partial-modeling decision notes. See [SIMULATOR.md](SIMULATOR.md) for the
Difficulty/Objective/Instability override behavior and [DATA.md](DATA.md) for the scenario schema metadata.
