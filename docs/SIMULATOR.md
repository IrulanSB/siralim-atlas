# Simulator model

Siralim Atlas v4.2.2 ships a deterministic, expected-value combat simulator for **Siralim Ultimate 2.0**. It powers **Numbers**, **Optimize**, **Compare**, **Battle Replay** (including the `/build/:id/replay` deep link) and the Simulated evidence in **Submit**, Shared pages and **Playbook**. This document describes what is modeled, how coverage and shared metrics are reported, the structured trace and replay contract, Difficulty/Objective/Instability behavior, the optimizer's algorithms/quality/runtime, the explicit assumptions boundary and what is intentionally left unmodeled.

Source basis: installed 2.0 game effect text (Steam build `20548371`), the **Siralim Wiki** formulas (Combat, Spell Gems, Debuffs, Class and related pages), the Siralim Ultimate JP Wiki story research for scenario metadata, and explicit named assumptions in `src/lib/sim/assumptionRegistry.ts` and `src/lib/sim/assumptions.ts`. The installed `data.win` is YYC-compiled and contains no readable GML code; mechanics are implemented from documented text/formulas and checked by golden tests.

The simulator is **not** a frame-perfect clone of the game engine and does not simulate every boss mechanic. Unknown magnitudes are exposed as assumptions, and unmodeled effects remain listed as unmodeled.

## Pipeline and Effect IR

Every gameplay text record is parsed into a clause-level **Effect IR** (`src/lib/sim/effectParser.ts`, `src/lib/sim/ir.ts`, `src/lib/sim/compile.ts`) and executed by the engine (`src/lib/sim/engine.ts`).

- **Parser / IR:** each sentence or clause is typed with trigger, target, conditions, actions, status references, tags, source span, tier (`exact` | `approx` | `unmodeled`), assumption ids for approximate clauses and an explicit reason for unmodeled clauses. Utility/flavor/transformation clauses are `unmodeled` with `doNothing` actions; they are never counted as exact.
- **Compilation:** parsed clauses are compiled into rule modifiers (stat/rule hooks) and executable actions/conditions. Safe modeled actions drive the engine; approximate clauses must reference at least one registered assumption id (validated by tests).
- **Execution:** the engine evaluates derived parties and enemy waves turn by turn with a prioritized trigger processing system, action caps and deterministic expected-value rolls. Best/worst bounds rerun the same policy with every random proc forced on or off.

### Corpus coverage (current snapshot)

Counts are asserted by `src/lib/sim/effects.test.ts` and shown in the app as clause-level coverage. An entry with any executable modeled clause is listed as modeled even if a separate utility clause inside it remains unmodeled.

| Source | Entries | Modeled entries | Clauses | Exact | Approx | Unmodeled |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Traits | 1,780 | 1,777 | 2,094 | 1,087 | 1,004 | 3 |
| Spells | 747 | 747 | 952 | 503 | 448 | 1 |
| Perks | 661 | 659 | 741 | 218 | 520 | 3 |
| Card tiers | 465 | 406 | 465 | 363 | 43 | 59 |
| Relic rank lines | 310 | 310 | 317 | 253 | 64 | 0 |
| Artifact properties | 64 | 64 | 64 | 1 | 63 | 0 |
| Spell Gem properties | 28 | 28 | 28 | 16 | 12 | 0 |
| **Total** | **4,055** | **3,991** | **4,661** | **2,441** | **2,154** | **66** |

- Approximate clauses always carry a registered assumption id; exact clauses carry none.
- Unmodeled clauses are non-combat utility, transformation or flavor effects; they are listed under coverage, never guessed.
- Player coverage is tracked separately from **Enemy coverage**. Enemy text is parsed through the same IR path and reported separately; neither is part of optimizer scoring.

## Defaults and baselines (v4.2)

Authoritative constants live in `src/lib/sim/types.ts` (`DEFAULT_SIM_OPTIONS`), `src/lib/sim/defaults.ts`, `src/lib/sim/optimizerPresets.ts`, `src/lib/sim/settings.ts` and `src/features/settings/settingsDefaults.ts`.

| Setting | Default | Notes |
| --- | --- | --- |
| Ally level | **100** | Gate of the Gods ally level and a clean mid/late benchmark; ally stats = level × base stat × personality. configurable 1–100000. |
| Turn horizon | **20** | 1–20; gives DoT, attrition and ramp strategies room to resolve. |
| Default scenario | **Real library auto** | Nearest real data-backed simulatable Realm encounter to the run depth; the run depth is at least the party's highest creature acquisition/unlock depth. Never Training Dummy by default. |
| Realm Depth | **party acquisition depth, min 1** | Metadata/label only (1–99999); never converted into enemy level. Any depth can be entered via custom stage/depth field. |
| Gear assumed | **Benchmark** | Artifact **T50** with all **3 stat + 2 trick slots** filled (max normal tier, no post-50 extra upgrade/Nether slot), **T15 Spell Gems**, no Relics, no cards, no Guilds, no Nether Stone. **Max** adds the extra upgrade/Nether slot, rank-100 Relics and card/Guild optimization in Optimize. Numbers/Compare simulate the build's actual equipped gear. |
| Optimal personality | **ON** | For unset party slots, assumes personality was changed: +40% class primary stat and 20% lowest other stat instead of 30% all stats. An explicit slot personality (Workbench Inspector) always overrides this toggle for that slot. |
| Guild bonuses | **OFF** | Late-game system; when on, assumes rank-50 Guild bonuses (~0.1% per rank cycling three lines). |
| Maxed Mastery | **OFF** | Late-game system; when on, assumes 50 Mastery for all races. |
| Codex knowledge rank C | **OFF** | Knowledge is farmed per species; when on, +15% damage dealt / −15% taken vs that species. |
| Replay speed | **1×** | 0.5× / 1× / 2× / 4×; persisted in Settings. |
| Optimizer spec mode | **Lock** | Optimize keeps the current specialization unless the player chooses "choose allowed specs". |
| Optimizer move groups | **all OFF** | Player opts into Replace creatures / Fusion partners / Party order / Trait placement / Spell Gems / Artifacts / Relics / Perks & Anointments / Cards & Guilds. |
| Fusion policy | **prefer** | Small tie-break only: +0.05 per fused filled slot, +0.02 per preserved existing pair (capped at 6 fused slots); objective score decides. |
| Partner pool | **same** | Fusion partners come from the selected pool(s)/filters (plus existing partners and required creatures); **any** = every statted creature; **current** = source build only. |

Stored v4.1 built-in default-shaped options are treated as never customized so upgraded users receive the v4.2 real-scenario defaults; customized options and explicit scenario choices are preserved. Legacy v4.1 optimizer preset ids map to the nearest v4.2 preset (`damage → boss-killer`, `safe → never-die`, `control → dodge-control`, `budget → balanced`).

## Statuses (all 38 modeled)

The status registry (`src/lib/sim/statusRegistry.ts`) defines exactly 38 statuses and all are modeled in the engine:

Agile, Arcane, Barrier, Berserk, Bleeding, Blighted, Blind, Bomb, Burning, Confused, Cursed, Defensive, Disarmed, Feared, Frozen, Immune, Inverted, Invisible, Leeching, Mania, Mending, Poisoned, Proficient, Protected, Rebirth, Repelling, Savage, Scorned, Shelled, Silenced, Sleeping, Snared, Splashing, Stone, Taunting, Vulnerable, Warded, Weak.

The engine covers buffs/debuffs, durations/turn ticks, status caps and stacking-potency limits, Confusion action redirection, Blind, Frozen thaw, Snared timeline effects, Rebirth, Shelled, Invisible, Barrier absorption, Blighted healing inversion, Mending, Splash damage, Proficient, Disarmed, Warded, Feared, Stone crit suppression, Taunting target pressure and more. Buff/debuff keywords and registry-backed status lists are parsed without filtering out statuses.

## Core mechanics

### Stats and derivation

- Base stat formula: `Level x Base Stat x Personality% / 100`. Personality is 30% neutral; with **optimal Personality** toggled, the class primary stat is 40% and the lowest other stat is 20%. (The default baseline assumes optimal personality ON.) An explicit per-slot personality from `rules.personalities` (mapped 1:1 from the game Codex: 40% boost stat / 20% penalty stat / 30% others) always overrides the baseline toggle for that slot; fusion uses the primary slot's personality, unset slots keep the toggle and enemies stay neutral.
- Artifact type stat, Stat Slot materials, Relic stat bonus (+0.1%/rank), trait/perk/card/gem-property modifiers, Nether sources and temporary status/stat modifiers derive final stats with floors and diminishing rules recorded as named assumptions.
- Artifacts: one type per slot, tier rules (stat/trick/trait/spell sockets unlocking at tiers), single Artifact Trait Slot, Artifact Spell Slot and the resolved socket model: **one innate Artifact stat plus three socketable Stat Slots at tiers 3/10/35** (no fourth socket). Type procs (Attack/Cast/Defend/Provoke/Start of turn) can cast the Artifact Spell Slot spell.
- Spell Gems: tiers 1–15, property slots unlocking at tiers, all 28 modeled properties (including class-swap and bonus-slot properties). **Capacity follows real creature/perk/trait rules** (`src/lib/gems.ts`, shared by validation, Optimize sanitation, Advisor fixes, Upgrade prerequisites and the Workbench UI): base `spellGemRules.defaultSlots` + each Artifact **Spell Gem Slots** trick material + enabled Nether Stone extra slots (clamped to the snapshot cap) + active perks (**Evoker Expanded Mind** +1/rank to all, **Animator Gray Matter** +1/rank to **Animatus**, **Druid Sovereignty** +1 per missing party member, **Mermaid Taste For Treasure** +5 to your Guardian) + active traits (**Adept Wizarding** +1 all and does not stack, **Spell Tap** +3 holder, **Prismagic** +3 holder, **Conduit Strike** +1 per unique party class on the holder, **Master of Shapeshifters** +1 per Shapeshifter to Shapeshifters, **Proof Is In The Pudding** +1 per Dumpling to Dumplings). Active perks come from `src/lib/activePerks.ts` (own-specialization ranked perks or Anointments at rank 1). **Class legality** accounts for Class Swap properties, the fusion partner's effective class, class-unlocking traits (for example Pandora, Master of Gemlings, Spectrometry, Prismagic, Powerful Draw, Yowl/Maow/Hisss/Chattering Chant/Thrillful Trills/Purrr) and Evoker class-mastery perks. Off-class gems and duplicates are still permitted by the plan schema and flagged by rules-aware Checks/Advisor warnings when no rule allows them; gem overflow errors/warnings show the capacity breakdown.
- Relics, Anointments, cards, Guilds and perks apply through the same derived-rule layer. Nether Stone trait targets are treated optimistically as rolled (not random in expected mode beyond documented behavior).

### Damage and healing

- **Attack damage:** `(MAX(Attack - Defense, 0) + 1% Attack) x modifiers`; class strength multipliers (×2 for the class's strong stat / ×0.5 for its weak stat), Weak/Berserk/Vulnerable, damage-taken reductions, Defending (+50% Defense, −35% damage taken) and related effects.
- **Spell damage:** potency tiers small/moderate/large/massive/devastating = 90/110/120/130/150% of Intelligence plus the wiki's +10% base note; tier-based Defense ignored (0/10/20/30/40%); the spell uses the gem's class; all-enemy spells use the post-defense 25% modifier; deterministic spell selection among equipped damaging gems.
- **Indirect damage:** `potency x modifiers - 20% Defense`; Burning (30% of afflicter Intelligence, 3 turns), Poisoned (30% of Attack), Bleeding (30% of current Health), Weak/Vulnerable, indirect-damage reductions including Gate of the Gods' global 65% reduction.
- **Status growth cap:** Burning/Poisoned/Bleeding stacking potency boosts compound but are capped at 1000× the status's starting potency.
- **Healing/leeching:** healing, overheal, Leeching, Blighted (inverts healing), Mending, Splashing, Barrier absorption, resurrection/Rebirth limits and health costs (for example Lich Bloodletter-style costs) are implemented or explicitly approximated via assumption ids.
- **Cleansing/dispelling/status transfer** and charge/Arcane rules are handled through the action/condition primitives; any unsupported variation remains listed as unmodeled.

### Dodge, critical hits and action selection

- **Dodge:** base 5% plus up to 30 percentage points from Speed ratio, overall cap 90%; independent additional dodge sources multiply; enemy floor caps 30% normal / 60% high or boss (assumption id exposes the split). Dodge triggers (on-dodge counters, casts, buffs) are processed by the trigger system.
- **Critical hits:** base 5% chance scaling with attacker/target Speed when faster (minimum 5%); critical damage bonus is `25% + max(0, 100% + 100% x ln(attacker Speed / target Speed))` (a derived fit of wiki breakpoints recorded as an explicit assumption). Attacks and spells can crit; indirect damage cannot. Stone suppresses critical hits unless immune.
- **Turn policy:** each creature deterministically picks the highest estimated immediate-value action among attacking, the best modeled damaging Spell Gem, or Defend/Provoke when a modeled trigger (Stoke/Shield/Helmet-style) pays off. Enemies use the same simple policy. This is an explicit AI simplification, not a game AI clone.
- **Training Dummy:** no enemy turns; absorbs the full horizon after defeat so damage totals compare cleanly; time-to-kill is recorded separately. Explicit test tool only, never the default.
- **Clear-focused scenarios:** non-dummy scenarios clear waves in order. Displayed damage credit is capped at remaining HP, while uncapped `rawDamage`/`overkillDamage` are recorded for the optimizer's continuous overkill quality and shared metrics.

### Outcome truth and objectives

- **Explicit outcome:** the engine computes `outcome: SimOutcome` once from actual battle state (`'clear' | 'wipe' | 'timeout'`) and writes it to `SimMetrics.outcome` and `SimResult.outcome`. `clearedFromMetrics`/`outcomeOf` treat it as authoritative; legacy/synthetic metrics without `outcome` fall back to the shared field inference. Outcome is never re-derived from damage or UI text.
- **Pre-battle / turn-0 clears:** damage and kills during pre-battle setup (or wave-start triggers when the next wave enters) are attributed to turn 1. If every wave is defeated before turn 1, the engine still sets `outcome: 'clear'`, `clearTurns = 1`, populates `perTurn` and sets `wavesCleared`, so the run is credited as **Clear** (no "1-turn clear" label is shown in the UI).
- **Objective evaluation:** `evaluateObjective` runs on the expected metrics from engine truth. `prepareOptionsForObjective` bumps `horizon` to at least Survival N (capped at 20) for Survival runs. **Clear** passes when the run cleared; **No-loss** requires Clear with 0 ally deaths; **Survival N** passes on any clear (clearing early satisfies the early-clear clause) or when the team is alive through turn N with at least one ally remaining. Training Dummy objectives are N/A.
- **Compare parity:** Compare prepares options with `prepareOptionsForObjective` and computes `objectiveEvaluation` with `evaluateObjective`, exactly like Numbers/Optimize/evidence. Evaluation cache keys (`compareEvalCacheKey` / `compareOptionsSignature`) include difficulty, instability, normalized objective and normalized survival turns (plus build fingerprint, scenario/encounter, gear, baselines, level, horizon, dummy and seed key), so runs with different run controls never share cached results.

### Timeline, minions, resurrection and triggers

- **Timeline:** speed/action ordering, Snared, extra turns/actions, start/end-of-round and start/end-of-turn triggers, first actor and per-turn party order are modeled.
- **Trigger engine:** prioritized triggers with action/trigger caps per step and explicit auto-action limits; trigger ids and ordering rules are registered and surfaced as assumptions where the wiki/game does not publish exact ordering. `trait.periodicEnemyStatuses` is null-safe (see [Gate regression fix](#gate-regression-fix)).
- **Minions:** 27 minion definitions from `src/lib/sim/minions.ts` with summoning, stacking, turn ticks/attacks, caps and minion-damage modifiers.
- **Resurrection/Rebirth:** resurrection effects, Rebirth buffs, once-per-battle/Second Life-style limits and death-trigger loops respect caps; non-terminating loops are prevented by caps and listed assumptions.
- **Non-stacking traits:** `Trait.doesNotStack` is propagated into the trait model. Duplicate copies on one creature are ignored, party-wide does-not-stack traits apply once per party, and duplicate enemy team-wide does-not-stack traits apply once per wave. Stackable traits stack.

## Scenarios

`public/data/scenarios.json` contains **1,003 scenarios** (unchanged count) compiled offline from `data/curated/scenarios.json`; its `meta` includes `realmInstability` research metadata (`src/lib/types.ts` `ScenariosMeta` / `ScenarioRealmInstabilityMeta`).

| Category | Count | Readiness / modeling |
| --- | ---: | --- |
| Realm | 296 | **116 data-backed** (5 real-creature family six-stacks: 2 curated groups + 3 derived roster groupings from documented six-of-race object encounters; plus 111 deterministic representative realm packs across 30 realms at story-start and milestone depths 64/240/415) and **180 labeled Proxy depth packs** filling RD 100–239 (30 realms × 6 depths: real data-backed creatures in synthetic rosters). Representative packs are roster-derived samples, not exact game encounter tables. |
| Story | 21 | Profile-only (7 include documented JP mechanics notes): boss names from installed 2.0 strings, realm/Realm Depth from the JP Wiki walkthrough (final Caliban recorded at RD 63 per the installed 2.0 achievement). No waves, stats, levels or companions invented; readable but locked from simulation and falls back to the Training Dummy with a warning. |
| Nether | 210 | **105 profile-only** Nether Boss profiles (35 bosses × 3 tiers: class/race, trait names/tier text, materials, fixed-team notes and strategy from Wiki/JP Wiki; tier depths follow the wiki order `70+5i` / `245+5i` / `420+5i`) plus **105 labeled Proxy Nether Boss templates** (35 bosses × 3 tiers: real statted creatures mapped deterministically to documented themes, with benchmark boss multipliers on core bosses). |
| Gate of the Gods | 300 | 30 gods × 10 difficulties, **Avatar-backed proxy template**: fixed Ally Lv 100, enemy level from Difficulty 1–10 table (100, 150, 200, 250, 300, 400, 500, 700, 1,000, 1,500). Enemy 1 uses the summonable Avatar's base stats/class/ultimate spell scaled at enemy level and marked `isBoss` so benchmark multipliers apply (health ×25, Attack ×1.25, Intelligence ×1.25, Defense ×1.15, Speed ×0.9). All Gate enemies receive the wiki's global 65% indirect damage reduction. Enemies 2–6 are a representative draw from the realm's documented Roaming-race companion pool, not exact random companions. The god's recorded challenge trait is attached to the god enemy. |
| Rodian Creature Masters | 156 | Six-creature teams from the Siralim Wiki legacy table (`confidence: template`; the wiki credits Aster's Steam guide). Personal names canonicalized from installed 2.0 master strings; two spelling aliases normalized. Scenarios apply the **Mastery trait** plus the wiki team's **family/race override**. 33 teams intentionally repeat creature IDs and are preserved; 30 teams include documented off-race guests. Teams/fusions may differ in 2.0 or under Realm Instability. |
| False God | 20 | **10 profile-only** (bounty costs, specializations, inscriptions, six documented body parts and per-boss mechanics/strategy from Wiki/JP Wiki, with lore from installed 2.0 strings; no waves or invented stats) plus **10 labeled Proxy templates** (six real creatures mapped to documented body-part names). |

Readiness split: **272 data-backed** + **595 Proxy** = **867 simulatable**; **136 profile-only**. Confidence labels: `derived` 116, `template` 456 (Master 156 + Gate 300), `proxy` 295 (realm 180 + nether 105 + falsegod 10), `profile` 136. Proxy entries use real creatures/benchmark multipliers and are never shown as data-backed.

### Defaults and selection

- **Real realm encounter (auto)** is the default: `pickDefaultScenario` chooses the nearest simulatable **data-backed** Realm pack to the target depth (fallback to labeled proxy/depth packs only when no data-backed realm entry exists). The run depth is at least the party's highest creature acquisition/unlock depth (`partyMaxAcquisitionDepth`), and an explicit scenario selection is always preserved.
- **Real boss check:** `pickDefaultBossScenario` selects the nearest simulatable Nether Boss template to the depth, falling back to a Gate god template then a False God template; proxy/template labels stay visible.
- Realm Depth accepts **1–99999**. It is metadata only: displays an "Above selected RD" warning badge when a library scenario's listed depth exceeds the entered value, never filters/blocks selection, never converts to enemy level and has no level curve.
- Profile-only entries (136: story 21, Nether 105, False God 10) remain readable but blocked from simulation; a stale/saved selection falls back to the Training Dummy with a warning.

### Enemy loadout (Modeled approximation)

Enemies use real creature base stats, class and neutral personality at the scenario/override enemy level; explicit per-enemy level/statScale/proxyStats overrides still apply. In addition, each enemy gets the labeled **Modeled approximation** loadout from `src/lib/sim/enemyLoadout.ts` unless the scenario/custom encounter specifies explicit values:

- **Traits:** innate trait plus fused trait when fused; optional extra `traitIds` (custom encounters up to 6).
- **Spell Gems:** the first up to 3 distinct class-legal **property-less T15** damaging spells (auto-assigned when a spec lists no gems); explicit custom gems are honored (tier 1–15, up to 3 properties each).
- **Class artifact:** the class primary-stat artifact type and materials, with tier scaled from Realm Depth by `ENEMY_ARTIFACT_TIER_SCHEDULE`: RD 1 → **T5**, RD 15 → **T10**, RD 30 → **T15**, RD 50 → **T20**, RD 75 → **T30**, RD 100 → **T35**, RD 150 → **T40**, RD 200 → **T45**, RD 240+ → **T50**. Every unlocked stat slot (3) and trick slot (2) is filled (primary-stat material; offense/damage-reduction tricks; Sorcery uses spell potency + damage reduction). Gate/False God templates use their endgame depth when no explicit depth exists; custom encounters may set an **artifact tier override (1–50)** (`ScenarioEnemySpec.artifactTier`). No Relics, cards, Guilds or Nether Stones are assumed for enemies.
- Boss (`isBoss`) benchmark multipliers remain labeled approximations: health ×25, Attack ×1.25, Intelligence ×1.25, Defense ×1.15, Speed ×0.9.

### Custom encounters and boss builder

Up to **10 waves**, **6 enemies per wave**. Each enemy takes a real creature, optional fusion partner, optional label, level override (1–100000), **artifact tier override (1–50)**, Boss flag, up to **6 extra traits** and up to **6 Spell Gems** (tier 1–15, up to 3 properties each). Inputs are sanitized/clamped on load (`normalizeSimEncounter`). Fusion partners average base stats, inherit the fusion class and use the enemy's class for gem legality modeling. `ScenarioEnemySpec.artifactTier` is optional; generated library scenarios do not set it (they use the depth-scaled default), while the custom builder writes it when supplied.

### Realm Instability 0–5 (partially modeled)

The real game name is **Realm Instability** (0 = off, 1–5, unlocked after the Realm Depth 33 story boss; not Gate difficulty; some players call it "insanity" — that is not the in-game name). It is **partially modeled** with explicit labels (`INSTABILITY_STATUS = 'partially_modeled'`, `src/lib/sim/instability.ts`; research ledger `pipeline/instability_research.json`):

- **Enemy fusion presence — Modeled approximation:** eligible **non-boss** enemies without an existing fusion in **realm**, **master** and **custom** scenarios get a deterministic chance to fuse with another real creature from their wave: **≈15% per Instability level, capped at 75%** (level 1 ≈ 15% … level 5 = 75%). Real fusion stat averaging and fused trait apply. The exact game fusion chance is not published; this is a labeled simulator approximation.
- **Realm Properties — counted but not simulated:** wiki: **2 extra Realm Properties per Instability level** (one shown + one hidden) are surfaced as metadata/summary counts; their effects and magnitudes are **not simulated** and no property labels or Nemesis modifiers are substituted.
- **No flat stat/level multiplier:** no documented number exists, so no enemy level/stat multiplier is applied for Instability. Instability is not Gate Difficulty.
- **Not modeled:** cross-realm creature spawns/roster replacement, reward scaling, Gate key fragments and Gate companion randomization; these are listed in unmodeled notes. Scenarios add a partial-model warning and summary counts (`instabilityFusedCount`, `instabilityFusionChancePct`, `instabilityExtraProperties`).

### Scenario limitations and known gaps

- **Profile-only entries (136):** Story 21, Nether 105, False God 10. No documented base stats, levels or fixed companion rosters in structured data; readable in the library but blocked from simulation. A stale/saved selection falls back to the Training Dummy with a warning. Mechanics/traits/materials/strategy stay reference-only.
- **Gate of the Gods (300):** no separately published Gate-god stat block exists, so the Avatar-backed template, global 65% indirect DR, recorded challenge traits and representative companion pool are the explicit boundary. Challenge traits: **27/30 modeled**, **3 unmodeled** (Absence of Light, Loif En't Fair, Spellpocalypse; some others approximate). The Avatar's ultimate spell is recorded but not simulated as a separate boss action. Caliban's extra 30-god challenge fight is recorded as extra reference.
- **Rodian Masters (156):** legacy wiki templates; 33 teams preserve duplicate creature IDs and 30 document off-race guests. The Mastery trait and family/race override are applied. Teams/fusions/guests may differ in 2.0 or under Realm Instability.
- **Realm packs/family stacks/proxy depth packs:** data-backed packs/stacks are deterministic roster-derived samples, not exact encounter tables; the 180 proxy depth packs are explicitly labeled synthetic encounters using real creatures. Realm generation is procedural; exact enemy level curves, object-encounter species weights, trait/gem rolls and Realm Instability property weights/magnitudes are not published and are not invented. Fusion presence under Instability uses only the labeled approximation above.
- **Nether Boss / False God proxy templates (115):** labeled approximations mapped from real creatures to documented themes/body parts; exact boss stats, traits, fixed teams and mechanics remain unmodeled.
- **Realm Depth settings:** Realm Depth is availability/depth metadata only. It displays an "Above selected RD" warning badge when a library scenario's listed depth exceeds the entered value, but never filters or blocks scenario selection, never converts to enemy level and has no level curve.
- **Combat boundary:** deterministic expected-value simulation with named assumptions, not a frame-perfect clone. Story boss mechanics, False God six-part behaviors and Nether Boss trait tiers/fixed-team notes remain reference-only on profile entries; proxy templates do not simulate those mechanics.

The **10 tracked data gaps** (including the 11 missing Realm Depths, 17 Unknown Backer trait materials, 40 no-material creatures, 2 Azural materials without Favor Rank, the scenario limits above, the proxy-template limitation and simulator limits) are listed in [DATA.md](DATA.md) and on the Codex Data tab.

## Difficulty, objectives, Instability and the benchmark ladder

Run-level controls live in Numbers' **Run overrides** drawer (right slide-over, "This run only") and are local-only (reset on reload); global defaults stay in Settings → Sim & replay. Overrides never overwrite global keys.

- **Difficulty (0–10, Gate only):** `0` = None (no Gate difficulty override); `1`–`10` select Gate difficulties D1–D10 and apply only to **Gate of the Gods** scenarios — non-Gate scenarios ignore the value. Gate uses Ally Lv 100 fixed and the enemy level table **100, 150, 200, 250, 300, 400, 500, 700, 1,000, 1,500** for D1–D10, plus the 65% global indirect damage reduction. `src/lib/sim/difficulty.ts` owns the table/metadata.
- **Objective:** **Clear** (default; defeat all waves in the horizon), **No-loss** (clear + zero ally deaths) or **Survival N** (N = 1–20 turns; keep at least one ally alive through N turns **or clear earlier** — an early clear passes). PASS/FAIL is evaluated on the **expected** run from engine truth and shown on the hero meta line (labeled **Expected run**) and in Replay; the objective does not change damage numbers or coverage.
- **Realm Instability (0–5):** partially modeled as described above; **Never die** preset sets the **No-loss** objective and raises the worst-case survival weight. Run overrides labels Instability options with the approximation (`Instability N · ~X% enemy fusion (approx)`) and scenario summaries warn that Realm Properties are counted but not simulated and no flat stat multiplier is applied.
- **Suggested ladder:** a deterministic 3-check benchmark ladder in `src/lib/sim/benchmarkLadder.ts` shows up in the Numbers scenario popover and Run overrides: **Target pack** (nearest realm pack to target RD, including labeled proxy depth packs), **Boss / Nether check** (nearest labeled Nether Boss proxy template to target RD, falling back to a Gate proxy boss check when none exist), and **Anchor depth 240 or 415** (next milestone realm pack: Gate start/post-midgame anchor 240 or Endgame anchor 415). Each check carries an explanatory "why" note and is not a hard restriction.

### Gate regression fix

A crash in `trait.periodicEnemyStatuses` was fixed in `src/lib/sim/engine.ts` (null-safe handling), and `src/lib/sim/engine.test.ts` asserts that all **30 Gate gods × 10 difficulties** (300 scenarios) are enabled and simulatable and that representative Gate scenarios simulate without throwing.

## Optimizer and dual benchmarks

`Optimize` runs a local search in Web Workers (`src/lib/sim/optimizer.ts`, `optimizer.worker.ts`, orchestrated by `src/lib/optimizeJobs.tsx`). There is **no effort, time-budget or speed/quality choice** in the UI — every run uses the full parallel best-search configuration. A 10-minute internal safety guard prevents runaway runs and is not exposed as an option. Every candidate is scored on the dual **Training Dummy** and **Enemy attack** benchmarks; the selected scenario is kept for Compare/display and never used to fake the benchmarks.

**Hard legality gate (v4.2.1, extended in v4.2.2):** every candidate must pass central build validation (`isBuildLegal` / `buildLegalityErrors` via `validateBuild`) before it is scored, archived or returned. In v4.2.2 gem-capacity sanitization runs after perks/cards/guilds/relics are sanitized and uses the same perk/trait/party-aware `gemSlotLimit` as validation, so extra gem slots from active perks (for example Animator Gray Matter for Animatus) are preserved while overflow is trimmed to the real cap; class-permission checks in validation/Advisor also use the shared rules. This enforces, among other rules, that specialization **signature creatures** (Animatus, Herbling, Benthic Guardian) appear **at most once in a party across primary and fusion slots** (`team-signature-duplicate-<creatureId>`); optimizer candidate generation, repair and auto-insert respect the rule, existing partners stay eligible, and source builds containing duplicate signature creatures are repaired deterministically (never by silently damaging unrelated slots). Sanitizers normalize slot shapes and repair locked/unusable Nether blueprint content (trait/spell targets, extra gem slots, rarity) and artifact/Nether slot state, so Optimize can never evaluate or return an invalid candidate.

### Background jobs and worker pool

- **App-level queue:** `OptimizeJobsProvider` sits above the router, so jobs keep running while navigating anywhere. The queue runs **one job at a time (FIFO)**; starting an identical `buildId + requestKey` while one is running or queued dedupes to the existing job. Job state (active, queued, terminal results/failed) is shared with the **Jobs chip in the global top bar** on every route (desktop popover / mobile bottom sheet: **Active / Queued / Finished** groups with Resume, Cancel, queue reorder, Open results and dismiss). Queued jobs can be reordered (↑/↓) or cancelled. The Optimize page uses a consistent layout — **left configuration rail** (goal presets, candidate pool, specialization, scoring, What may change, collapsed Advanced setup including stage presets) beside the **main showcase/results** column — and its live stage is live-only: real request/progress data while running, settling on the **accepted final result** (no playback controls such as Pause/Prev/Next/Replay/Skip/speed and no synthetic probe parties).
- **Persistent worker pool:** up to **4 workers**, capped by `navigator.hardwareConcurrency` (minimum 1), stay alive between runs so loaded shard data and simulator indexes remain warm. A job dispatches its four search variants in parallel across the pool. Cancelling an active job terminates only its busy workers; idle workers stay warm. Cancelling a queued job removes it before it starts.
- **Reload and resume:** persisted active jobs are restored on page reload as **Paused** (never auto-resumed) with **Resume** / **Cancel**; completed results, pins and selection persist per build. On completion a toast offers **Open results** (no automatic navigation). The global top-bar Jobs chip shows the active job's progress % / Paused / Queued state and job count; its popover/sheet shows active, queued and finished rows, worker count and actions.
- **Progress and merge:** per-variant weighted progress is aggregated and throttled (~80 ms); once all four variants finish, results are merged deterministically and persisted in one completion step.

### Goal presets and scoring

The 10 real strategy presets (`src/lib/sim/optimizerPresets.ts`, shared by Settings and Optimize) are each a transparent weighting of the existing dual-benchmark score, with plain-language **optimizes** and **sacrifices** copy:

| Preset | Focus / trade-off | Notes |
| --- | --- | --- |
| **Balanced** (default) | All-round damage, clear speed, survival, reliability; no single strategy maxed | default weights |
| **Never die** | Zero deaths / near-full team HP even in the worst-case enemy attack; gives up clear speed and farming | raises `worstSurvival` weight to 10 and sets objective **No-loss** |
| **Turn-0 clear** | Kill every enemy before it takes a normal turn (pre-battle casts, attacks, procs); gives up long fights | high damage/TTK/speed/consistency |
| **Speed farm** | Fast, consistent realm pack clears for loot/emblems; gives up boss safety | objective Clear |
| **Boss killer** | Single-target burst, scaling and boss-safe consistency for Nether/Gate/False God fights; gives up multi-enemy farming speed | objective Clear |
| **DoT / attrition** | Burning, Poisoned, Bleeding and indirect damage grind over turns; gives up turn-0 burst | |
| **Stat stack** | Start-of-battle/aura scaling, buffs and enemy stat shred; gives up turn-0 pressure | |
| **Multi-cast & extra turns** | Extra casts, attacks and turns; gives up worst-case defense | |
| **Dodge / control lock** | Dodge/immunity plus hard control (Freeze, Sleep, Silence, Snare, Confusion, Fear); gives up damage/speed | |
| **Minions / tribal** | Minion summoning, sacrifice and all-same-family synergy; gives up immediate burst | |
| **Custom weights** | Player-edited weights | preset becomes custom when weights/objective/cost flags diverge |

Scoring details:

- **Dual benchmarks:** every candidate is scored on a deterministic **Training Dummy benchmark** (expected damage, time-to-kill, Speed score, consistency) and an **Enemy attack benchmark** — a **full 6-enemy wave** of real creatures from the current snapshot at the 75th percentile of offensive stat score `max(Attack, Intelligence) + 0.5 × Speed + 0.15 × min(Attack, Intelligence)`, each with its real innate trait plus the modeled fair enemy loadout (**T50 artifact** with unlocked stat/trick slots and up to 3 class-legal property-less **T15** damaging Spell Gems). Both use the snapshot's level, horizon, gear mode and baseline toggles.
- **Score components:** dummy damage ratio vs starting build, dummy TTK value, absolute Speed quality, enemy expected survival, **worst-case survival** (worst-run team HP% / 100, halved if any ally dies in the worst-case run; full quality only with 0 deaths; weighted only when `worstSurvival > 0`, e.g. Never die), enemy control (debuffs applied, triggers, dodges, resurrections, minions; log-scaled), enemy reliability/consistency (worst-case damage floor / expected) and optional **build cost** (soft cost bonus only when the player enables "Value cheaper-to-build upgrades" and cost weight > 0). Coverage is shown separately and is never scored.
- **Fusion policies:** `prefer` (default) adds a small tie-break after the objective (**+0.05 per fused filled slot**, **+0.02 per preserved existing pair**, capped at 6 fused slots) so objective score decides; `any` uses pure objective score with fusion search still active; `require-all` gates every filled slot to be fused when feasible (best-effort warning when impossible); `preserve-existing` keeps every existing non-null fusion pair and may fuse previously unfused slots. Existing fusion partners remain eligible even when outside the selected creature pool; only banned creatures/traits, self-fusion or required/banned constraints remove them.
- **Candidate ordering:** deterministic total order — policy gate (require-all / preserve-existing), score, fusion-policy preference, uncapped raw damage, overkill/clear margin, fewer clear turns, survivability, consistency, then build signature; at least one fused and one unfused alternative is retained when both exist.

### Search variants, candidate pools and bounds

`OPTIMIZER_VARIANTS` runs four complementary deterministic searches per job; each has its own seed, start count, round/pass counts, candidate windows and fusion-pair depth:

| Variant | Focus |
| --- | --- |
| `balanced` | Balanced multi-start search across roster, fusions and all gear (4 structural rounds, 3 order passes, 4 gear passes) |
| `fusion` | Extra fusion seeds, wider partner pools, dedicated primary × partner pairing depth (2 starts, 2 fusion-pair alternatives, 5 partners, extra pair phase after first gear pass) |
| `roster` | Wider creature pooling, party exchanges and order passes (2 starts, wider roster windows) |
| `gear` | Deeper gear refinement with extra widened challenger windows (2 gear-wide rounds, 3 gear passes) |

Algorithms shared across variants:

- **Staged screening and partial cache:** candidates can be screened against the current baseline with an optimistic upper bound (`SCREEN_MARGIN = 0.01`). Stage 1 runs the lightweight dummy evaluation plus optimistic enemy assumptions; stage 2 adds the enemy expected run; full expected/best/worst evaluation (best-case/logs/coverage) is re-run only for final candidates. Partial results are cached per build signature (`partialCache`) and reused; screened-out sentinels are never archived.
- **Wider pools and staged option windows:** metadata shortlists keep base sizes (creature shortlist 56 for all pools / 48 for capped pools; partner shortlist 56), while challenger rounds draw from widened effective pools up to **96 primaries and 96 partners**. The first gear pass evaluates full base option lists (traits 8, spells 4, gem properties 5, artifact types 8, stat mods 4, trick mods 2, artifact spells 4, relics 5, Anointments 8, cards 8, guilds 12); later convergence passes narrow to top windows and widened challenger rounds evaluate additional chunks.
- **Structural moves:** per-slot creature/fusion/trait/gem/artifact/relic/perk/card/guild searches plus fusion partner swaps, primary/partner role swaps, two-slot roster exchanges, dedicated primary × partner pair evaluation (including alternate primaries and unfusing), party order passes, multi-start trajectories and outer structural-refinement plateau moves. All moves honor slot locks, required/banned constraints, gear policy, partner-pool scope and stage/gear caps; infeasible required items produce an explicit infeasible notice.
- **Candidate pools (multi-select):** built-in general pools (All creatures, Current build, Party families, Party classes), 14 tag-driven archetype pools, status themes, classes, families, origins and Custom pool. Selected pools combine with **OR** (any selected pool matches), then fine-grained **class / family / origin** filters apply (AND). Trait selection stays global unless every selected pool is a theme. Counts reflect hard RD, filters and banned creatures; required creatures/additions outside the pool are added. Encoding is backwards-compatible (`multi:…` JSON; single mode without filters stays the original string).
- **Search bounds (plain language):**
  - **Hard Realm Depth filter:** optional cap (`hardRdEnabled`, 1–99999) rejects candidate creatures unlocking above the cap (for example "only creatures I can already catch at RD 240").
  - **Gear policy:** Optimize freely (default; auto-fills legal gear to the selected Gear assumed target — Benchmark or Max — then searches enabled move groups), Upgrade existing (keeps gear identities, only upgrades tiers/ranks and fills missing sub-slots), Keep existing (never adds/replaces/upgrades gear; only legality and hard-RD repairs).
  - **Stage caps:** optional advisory planning envelope with RD band and gear caps; default is uncapped. It removes/limits over-cap candidates and reports them in the result notes. Generic presets: Early (RD 1–25; artifacts/gems ≤ T5, no Relics/cards/Nether/Guilds/Anointments/Ascension; creatures ≤ RD 25, no exotics), Mid (RD 26–64; artifacts ≤ T15, gems ≤ T10; creatures ≤ RD 64; exotics allowed), Late (RD 65–239; artifacts ≤ T35, gems ≤ T15, Relics ≤ rank 100, cards ≤ Tier 1; creatures ≤ RD 239), Gate (RD 240–414; artifacts ≤ T50 + extra upgrade, gems ≤ T15, Relics ≤ 100, cards ≤ Tier 2, Nether allowed; creatures ≤ RD 414), Endgame (RD 415–99999; artifacts ≤ T50 + extra upgrade, gems ≤ T15, Relics ≤ 100, cards ≤ Tier 3; Nether, Guilds, Anointments and Ascension allowed; no RD cap).
  - **Build cost:** optional soft cost weight (needs "Value cheaper-to-build upgrades" enabled to affect ranking) and optional hard maximum acquisition cost cap (`maxAcquisitionCost`); both use the modeled cost estimates, not in-game currencies.
  - **Required / banned lists:** force or exclude creatures, traits, spells, artifact types, relics, cards, guilds, perks and archetypes; an item cannot be both required and banned.
  - **Slot locks:** Creature, Fusion, Position, Keep gear and finer Artifact/Gems/Traits locks pin those assignments during search.
- **Advanced setup:** collapsed by default and fixed in v4.2; contains simulator snapshot settings, fusion policy, gear policy, partner pool, stage/gear caps, acquisition bounds and config/results reset. Global defaults live in Settings → Optimize.

### Search variants merge and quality/runtime notes

- **Deterministic variant merge:** `mergeOptimizerResults` sorts variant results deterministically, picks the best overall feasible candidate across variants, unions unique alternatives (deduped by signature plus visible change/metrics key, up to 10, ensuring both fused and unfused categories when both were evaluated), takes the max elapsed time, sums judged counts and unions warnings/notes. Completion order of workers never changes the result.
- **Quality guardrails:** `src/lib/sim/optimizer.test.ts` asserts the small default fusion tie-break (and pure other policies), the four variant ids and a benchmark fixture where the default search finds a legal improving build with the modeled enemy loadout. `optimizerStageCaps.test.ts` covers generic stage/gear caps and preset resolution.
- **Runtime notes:** runtime depends on pool size, enabled move groups, variant work, machine CPU and `hardwareConcurrency` (capped at 4 workers). With the default all-move-groups-off configuration, runs only search what the player enabled; enabling roster/fusions/gear across a full 1,362-creature pool is the slowest case. First use warms worker data/index caches (one-time per worker); later runs benefit from the persistent pool. Results, pins, selected candidate and last config persist per build; jobs survive in-app navigation, while a full page reload restores active work as paused (persisted results remain).
- **On-demand replay:** Optimize runs are lightweight (no trace). Pressing **Replay sim** on a result runs a full `evaluateBuild` for the inspected candidate with the snapshot's benchmark options (cached in memory by candidate signature + benchmark + options) and opens the replay modal; nothing is saved.

## Structured event trace and Battle Replay

Every full (non-lightweight) simulation records a deterministic, append-ordered **`SimTrace`** alongside the legacy string `log`. The contract lives in `src/lib/sim/trace.ts`.

### Trace shape

- **`SimTrace`:** `events[]`, `combatants[]`, optional `limit` (the applied event cap) and optional `truncated: true`.
- **Event fields:** `seq` (strictly increasing from 0), `turn` (1..horizon; pre-battle setup beats are attributed to turn 1), `kind`, actor identity (`actorUid`, `actor`, `actorSide`, `actorSlot`), target identity (`targetUid`, `target`, `targetSide`, `targetSlot`), `action`, rounded `amount`, canonical `statusId`, `source`, `spellName`, `crit`, `dodge`, `approx`, causal `control` (`'confused' | 'blind'` when targeting was altered), `note`, and post-event `actorHp`/`targetHp` when a live fighter reference was available.
- **Event kinds (16):** `attack`, `cast`, `statusApply`, `statusTick`, `statusExpire`, `heal`, `barrier`, `proc`, `extraTurn`, `timeline`, `death`, `summon`, `revive`, `dodge`, `crit`, `other`. Attacks emit one `attack` per hit (critical hits also set `crit: true` and emit a `crit` event); dodges/avoidances emit `dodge`; casts record the cast beat and damage beats; status application/tick/expiry are distinct (`statusExpire.note` carries the reason); Barrier grants/absorptions use `barrier` events instead of duplicate `statusApply`; procs record trigger id/outcome when available; `other` covers beats without a dedicated kind (defend/provoke, shields, negates, minion effects).
- **Combatant metadata:** `uid`, `side`, `slot`, `wave`, `name`, `klass`, `creatureId`, `level`, `maxHp`, `startHp`, `isBoss`, `isProxy`, `isDummy`. Identity matches the runtime combatants; proxy/boss/dummy tags drive UI badges.
- **Approximate markers:** `approx: true` is set only where cheaply and honestly determinable — events produced by an IR clause whose effective tier is `approx` (propagated into damage/heal/barrier/status/revive/cast/timeline/summon events and retained on later status ticks/expiry), cast events for spell models whose overall IR tier is `approx`, and `proc` events for approximate trigger clauses. Events without determinable provenance leave `approx` undefined; no precision is invented for legacy named-trait shortcuts or expected-mode probability weighting.
- **Caps and determinism:** default cap **1,200 events** (`SIM_TRACE_MAX_EVENTS`). `options.traceLimit` sets a different cap (normalized positive integer); **Load full log** re-evaluates with `SIM_TRACE_FULL_MAX_EVENTS = 6,000`. The applied cap is recorded on `trace.limit` and read by the replay plan (`plan.traceLimit`). Once the cap is hit, further events are dropped and `truncated: true` is set. The legacy `log` keeps its own 400-entry / 220-line caps untouched. For the same build, options, RNG mode and seed key the trace is byte-for-byte stable.
- **Lightweight vs full:** lightweight helpers (`evaluateQuick`, any options with `lightweight: true`) — used by optimizer/Compare hot paths — do not allocate or capture a trace (`SimMetrics.trace` is undefined). Numbers always runs a full evaluation. For optimizer/Compare contexts, a trace is obtained on demand by calling `evaluateBuild(...)` with full options and `traceLimit: SIM_TRACE_FULL_MAX_EVENTS` (6,000); the result exposes `trace` on `expected`, `best` and `worst`.

### Battle Replay, deep link and FX

`src/features/sim/replay/` turns a trace into a deterministic scene plan (`buildReplayPlan`) shared by Numbers, Optimize, Compare and the standalone replay route.

- **Numbers timeline and sequence:** the expected-run trace drives one lane per combatant with HP curves, action pips, statuses and deaths across turns. Clicking any event, lane or turn opens the Replay tab at that beat. The Numbers sequence strip shows event/turn counts, approximate count and duration, with a View/Hide timeline disclosure and **Open replay** action. Numbers also shows a landing **Turn chart** (damage and HP by turn with wave markers), outcome/source/party/enemy visuals and damage-type/status/event-mix charts.
- **Combat charts and insights:** Numbers, Compare and Replay share inline SVG/CSS charts (`src/features/sim/replay/CombatCharts.tsx`, `charts.css`): multi-series HP/team-HP curves, per-turn damage bars, range bands and `ReplayInsights` (trace-truth HP curves, action/event mix, turn damage, causal notes). All are labeled with trace truth and never invent precision. Compare adds arena charts (`CompareCharts.tsx`): HP curves, worst→best ranges, per-turn damage, clickable scenario × build heatmap, profile radar vs comparison leader, benchmark ladder and lead-share bars. Playbook prints print-safe visual blocks from the same numbers.
- **Replay panel:** stage lanes animate HP/status/amounts from recorded beats; transport controls play/pause, restart, step event, step turn and scrub the timeline; speeds **0.5×, 1×, 2×, 4×** (default **1×**); keyboard `←`/`→` step events, `↑`/`↓` step turns, `Home` restart, `Space` play/pause when the panel is focused. Event dots are tone-colored and approximate events use a distinct marker; event/source/note and approximate count appear in the footer. `buildReplayOutcome` builds a persistent **mode-aware outcome banner** from engine truth for the active Expected/Best/Worst run: **CLEARED / FAILED / WIPED** with turns, deaths, enemy HP, reason and objective status (`Expected run` / `Best case run` / `Worst case run`). The stage adds **Defeated** overlays/tags for dead units, enemy turn/cast markers, modeled **causal notes** (Confused → redirected to ally, Blinded → random target, from `control`/`note`), and turn labels from the true run length. On truncation the replay plan is flagged `truncated`, a truncation banner reports the full-simulation outcome (`replayTruncationMessage`), and **Load full log** re-runs the same evaluation with `traceLimit = 6,000`; the stage shows only the captured partial snapshot while the outcome banner stays engine-truth.
- **RNG modes:** **Expected**, **Best** and **Worst** select the corresponding trace from the full result (`result.expected.trace`, `result.best.trace`, `result.worst.trace`); switching modes pauses and re-seeks. Expected is the default. The outcome banner and objective chip follow the selected mode (Numbers' objective chip is explicitly the **Expected run** result). Coverage/assumption expanders show clause counts and assumption lines; coverage is diagnostic and never changes outcomes or damage.
- **Replay deep link:** `/build/:id/replay?run=&beat=&rng=&scenario=` renders the same `ReplayPanel` directly with the workspace bar, title, scenario label, run-context chips (horizon, objective, difficulty, instability, gear, **Run context preserved**) and Numbers link. `resolveReplayRouteOptions` restores the full Numbers run context from the `run=` token (`encodeRunOptionsParam` / `decodeRunOptionsParam`) or the session fallback, validates it and evaluates with those exact options (plus `traceLimit: 6,000` and `Load full log` support). URL-synced beat/RNG/scenario parameters make a replay beat shareable: `rng=expected|best|worst`, a beat index and an optional scenario key. Nothing is edited or saved.
- **On-demand FX:** picker previews and Battle Replay animate extracted one-shot FX from the lazy animation atlases (`src/features/sim/replay/fxAtlas.ts` / `src/features/workbench/OneShotAnim.tsx`), at most 2 concurrent, fetching WebP sheets only when needed (`public/anim/manifest.json`, 23 lossless atlases, 1,080 sprites / 11,327 frames, ~3.1 MB). Reduced motion keeps previews/replay static. Random pre-sprite creature animation is removed; sprites stay static until real one-shot animation/FX playback. Atlases are excluded from PWA precache.
- **Optimize and Compare:** the Optimize result's **Replay sim** and each Compare contender/leader **Replay** run a full on-demand evaluation (never lightweight, 6,000-event trace limit) and open the shared replay modal with `Load full log` wired; Compare consolidates replay launches to two buttons (verdict banner owns the leader, contender cards own the rest). Results are cached in memory and nothing is persisted.
- **Honesty:** Battle Replay is a deterministic visualization of recorded simulator events, not a frame-perfect recreation of the game engine. It renders the same modeled damage, healing, statuses, triggers and approximations reported in Numbers/results; unmodeled effects remain unmodeled and are not invented for replay. Approximate markers appear only where the trace records them. The deterministic 2.0 `data.win` / game engine is not reverse-engineered.

## Shared metrics, objectives and verdict semantics

The same metric helpers (`src/lib/sim/metrics.ts`, `objectives.ts`, `difficulty.ts`, `benchmarkLadder.ts`, `runContext.ts`) are used by Numbers, Optimize results, Compare and evidence/report exports so every surface agrees:

- **Consistency** is clamped to **0–100** for display and scoring, while the raw ratio/percentage is retained separately and never shown as an uncapped 0–100 value.
- **Damage accounting:** **credited** damage is capped at remaining enemy HP for clear-focused displays; **raw** damage and overkill are tracked separately and shown as a delta/secondary value. Optimizer continuous quality may use uncapped overkill, but displayed damage stays credited.
- **One source for triggers/approximate counts:** the Replay plan is authoritative when present, then the trace, then metrics, so status/trigger counts and approximate-event counts never disagree between tabs/panels.
- **Objective PASS/FAIL** (Clear / No-loss / Survival N) is evaluated on the expected run from engine truth (`clearedFromMetrics` / `outcome`, with prepared horizon for Survival); an early clear satisfies Survival N. It is shown alongside results and replay without rewriting efficiency metrics, and the Numbers chip is labeled **Expected run**.
- **Tied leaders:** Compare returns every best index for a metric and marks ties as **Best · tied**; ties never count as a lead (`ties never count as leads`). Pareto/fairness/coverage/mechanism rows are informational and never scored.
- **Optimizer made-comparison metrics** are raw (unweighted by the goal policy); weights apply only to candidate ordering.
- **Run-control cache keys:** Compare's evaluation cache key includes difficulty, instability, normalized objective and survival turns, so results for different run controls never collide.

## Assumptions and coverage reporting

- **Assumption registry:** undocumented magnitudes or modeling decisions have stable ids in `src/lib/sim/assumptionRegistry.ts` with category, confidence, generic source note, used-by tags, constants and structured params. Approximate IR clauses and status definitions reference these ids. Examples: dodge/crit formulas and caps, Confusion duration/chance, Mending 30% vs wiki 25% conflict, Splashing 50% vs wiki 100% conflict, status potency caps, action/trigger caps, enemy floor caps, healing rounding and auto-action selection.
- **Coverage tiers:** every active effect is shown as Exact (all clauses executed with no assumptions), Approx (executed with registered assumptions) or Unmodeled (listed, never guessed). Clauses are the unit for percentages; entries are also counted. Playbook/Numbers/Optimize/Compare show player coverage, and non-dummy scenarios show enemy coverage separately.
- **Bounds:** expected mode uses probability-weighted rolls. Best/worst rerun with every random proc forced on/off under the same policy (player-centric: ally procs favor best, enemy procs favor worst). Consistency compares floor vs expected.
- **Gear/baseline toggles:** benchmark gear = artifact **tier 50** (all 3 stat + 2 trick slots, no extra upgrade) / Spell Gem **tier 15** / **no Relics**, no cards, no Guilds, no Nether Stone; max gear adds the post-50 extra upgrade/Nether slot, rank-100 Relics and card/Guild optimization. Baselines default: Optimal personality ON (40% primary / 20% lowest other), Guild bonuses OFF (when on: 0.1% per rank cycling three lines, rank 50 assumed), maxed Mastery OFF (when on: 50), Codex knowledge rank C OFF (when on: +15% / −15%). Artifact type stat +15% at tier 50, stat slot +10% per matching stat, trick modifiers (+20% attack/spell damage, −15% damage taken, class strength ×25) are named assumption constants shown in the app. Enemy artifacts use the same named assumption magnitudes scaled by `tier / 50`, with offense/damage-reduction tricks (Sorcery: spell potency + damage reduction).
- **Honesty rules:** approximate clauses always carry assumptions; exact clauses never do; utility/no-op/flavor clauses never count as exact; unmodeled effects remain listed; profile-only scenarios never receive invented waves; Gate, Master, realm templates and proxy templates boundaries are labeled in the UI and exports; traces/replays mark approximate events only where determinable and never add invented precision. Realm Instability approximations and enemy loadouts are always labeled as such.

## Verification

Simulator and trace/replay suites live under `src/lib/sim/` and `src/features/sim/`, with build/Workbench helpers in `src/lib/` and `src/features/workbench/`. For v4.2.2+ the local suite includes tests for defaults/party-aware scenario selection, partial Realm Instability metadata/fusion, fair enemy loadout, optimizer presets/migration/worstSurvival/multi-pool/search bounds, optimizer signature uniqueness/legality repair (`optimizer.test.ts`, `optimizerLegality.test.ts`), real Spell Gem capacity/class permissions (`src/lib/gems.ts`, `src/lib/activePerks.ts`), perk-aware advice, Gate regression, metrics/objectives/difficulty, run context, trace/replay/truth, engine trace truth, Replay insights/charts, Compare arena charts + inline setup/rail model, optimizer quality/stage caps/theatre, Workbench visual boxes/remembered box/gem-property combobox, picker preview/cross-slot trait drag & drop/Inspector swap, Artifact field order, in-app Acquisition checklist/store, InfoTip hover persistence/nested links, PWA update prompt, and owner page API/storage/copy guard. Counts for the full suite are intentionally not restated here — run the checks yourself:

- `npm test` — Vitest suite (including the simulator suites above).
- `python pipeline/validate_data.py` — `Validated 6609 records across 10 shards + 0 shared builds + 1003 scenarios` (`OK - no hard errors`).
- `node --test tools/owner-console` — **61** local owner-console Node tests.
- Optional `iru-api` repository — **214 tests** across 7 files (Worker 6a08371 must be deployed before the v4.4 frontend).
- `npm run smoke` (Playwright; smoke-only, the Tutorial verify script was removed in v4.4) — asserts v4.4 UI expectations (Builds landing, icon-only shell, Builds/Shared master-detail rails, approved-only Shared, Codex 5 class chips + collapsible rail, Compare inline setup + Details rail, Workbench visual boxes + gem-property combobox, lean copy, no Tutorial) and passes locally (23/23 sections against a preview, version still 4.3.0). There is no GitHub Actions/CI and no GitHub Releases. Docs screenshots remain v4.1 media until recaptured.
