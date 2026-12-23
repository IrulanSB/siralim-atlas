# Realm Instability research (Siralim Ultimate 2.0, build 20548371)

Status in the Atlas simulator (v4.0.0): **`not_modeled`**. The scale is real (0–5) and is accepted as a setting in **Settings → Sim & replay** and in Numbers' local **Run overrides** drawer, but no
simulator modifiers are applied and no numeric assumptions were invented. The Run overrides control is labeled
**"Not modeled in snapshot"** and selecting a value above 0 adds an explicit simulation warning that no modifiers were applied.

## Sources inspected

- Installed localization: `C:/Program Files (x86)/Steam/steamapps/common/Siralim Ultimate/localization/{codex,ui}.csv`
- Installed `data.win` (GEN8, ~904 MB): readable string tables/UI keys only; string key hits confirm the same
  localization keys are embedded. It does not carry GML bytecode (the game is a YYC/LLVM build; numeric code lives
  in `SiralimUltimate.exe`).
- Repo snapshot: `data/snapshots/2026-12-19/game/{codex,ui}.json` (verbatim English strings, same wording as
  installed CSVs), `wiki/gate_wiki.json`, `wiki/nether_bosses_wiki.json`.
- Generated machine-readable evidence: `pipeline/instability_research.json` (produced by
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

Additional installed strings:

- `L_TUTORIAL_DESC_REALM_INSTABILITY`: repeats the 0–5 scale and the three effects (other-realm creatures, stronger
  Realm Properties, Fused enemies, greater rewards).
- `L_CODD_REALMS_REALM_PROPERTIES`: “The higher your Realm Instability, the more properties you'll encounter.”
- `L_TELESHRINE_INSTABILITY_INFO2`: `Extra Realm Properties: {1}` with note `1 = number of extra realm properties`.
- `L_CODD_GATEOFTHEGODS_GATE_OF_THE_GODS_KEYS` / `L_CODD_NETHERBOSSES_INTRODUCTION`: higher Instability gives more
  Gate key fragments/keys from Nether Bosses.
- Wiki `gate_wiki.json`: if the last realm entry had Instability on, Gate of the Gods fights also use random
  creatures instead of native ones. Wiki `nether_bosses_wiki.json` notes the key-fragment increase
  (“need to add how many exactly”).

## What is NOT documented / extractable

- No per-level table of extra Realm Properties counts (only the UI placeholder `{1}`).
- No fusion chance per Instability level.
- No per-property magnitude scaling, enemy stat multipliers, spawn weights, or reward/key multipliers.
- 67 realm-property labels exist in `public/data/reference.json`, but labels only; no values or magnitudes. The 16
  Nemesis modifiers are a separate system and are not Instability.

## Decision implemented

- `SimOptions.instability` accepts 0–5 (normalized/clamped; default 0).
- `src/lib/sim/instability.ts` exposes status `'not_modeled'`, the 0–5 scale, verbatim documented effects, sources
  and empty `modifiers: []`; `resolveSimScenario` attaches this metadata and never alters enemy stats, waves,
  levels or rewards.
- UI can show the honest label (“Realm Instability 0–5 · not modeled in snapshot”) and must not present Nemesis
  modifiers or realm-property labels as Instability 1–5 modifiers.
- If exact numeric tables are documented later, add them to a curated data file and wire modifiers only then.
- The same honest status is surfaced in the Codex Data gaps (10 tracked gaps) and simulator assumptions; see
  [SIMULATOR.md](SIMULATOR.md) for the Difficulty/Objective/Instability override behavior.
