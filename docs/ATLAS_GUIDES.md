# Atlas build guides and Upgrade plans

**Atlas builds** are Siralim Atlas's curated build guides: 12 editorial guides with 60 ordered stage snapshots (five per guide). They are a separate editorial library from **Shared builds** (owner-approved player submissions), and they are not published in or labeled as part of the Shared builds library.

- Sources: `data/guides/<slug>.json` (one guide per file) plus authoring notes in [`data/guides/README.md`](../data/guides/README.md).
- Compiler: `pipeline/build_atlas_guides.py` -> `public/data/atlasGuides.json` (validated by `pipeline/validate_data.py`).
- App: Home **Atlas builds** tab (`#/?tab=guides`), guide pages (`#/guides/<slug>/<stage>`), Optimize stage presets, and the **Upgrade** workspace tab (`#/build/<id>/upgrade`).
- The 12 guides / 60 snapshots are **not** counted in the 7,317 indexed records (6,609 catalog records + 708 scenarios).

## Guide list (12 guides, 60 stages)

Every guide has all five stages in canonical order: `early`, `mid`, `late`, `gate`, `endgame`. All guides report `evidence.verification: "simulated"`, `evidence.rd: 500`, `curator: "Siralum Atlas"`, `revision: 1`, and 97% proxy-shell optimizer coverage (see per-guide gaps). Each stage has 2 upgrade priorities, 2 changes and 2 tips; early stages are partial parties (2-3 creatures), mid has 4-5, late/gate/endgame are 6/6.

| Slug | Name | Specialization | Difficulty | Tags | Archetype summary |
| --- | --- | --- | --- | --- | --- |
| `animator-corpse-bloom` | Animator - Corpse Bloom | Animator | advanced | thematic, tanky, combo | Death-trigger Animatus feeding Thrive On Death, Death and Decay, Wight/Fae/Chimera revives and Animated minions |
| `animator-gilded-animatus` | Animator - Gilded Animatus | Animator | advanced | combo, boss-killer, high-apm | Single-carry Animatus borrowing class, stats, spells and trait from five curated donors, then Live to Serve ascension |
| `demonologist-infernal-court` | Demonologist - Infernal Court | Demonologist | intermediate | thematic, combo, tanky | Class-diverse Greater Demon court (Asmodeus, Beelzebub, Belphegor, Leviathan, Mammon, Satanachia, Lucifer) with lesser-demon feeds |
| `hell-knight-infernal-vanguard` | Hell Knight - Infernal Vanguard | Hell Knight | intermediate | boss-killer, glass-cannon, combo | Crit/Savage sword vanguard stacking extra attacks, crit triggers and Hellion scaling |
| `hell-knight-pyre-charge` | Hell Knight - Pyre Charge | Hell Knight | advanced | combo, boss-killer, thematic | Burning spellblade using Kindling, Pyromania and Efreet shell traits to convert Chaos fire spells into attack-scaled pressure |
| `monk-windborne-celerity` | Monk - Windborne Celerity | Monk | intermediate | auto-battler, boss-killer, combo | Evasion/counter Monk converting dodges into Celerity attacks, Barrier, healing and Snowstorm with Aspect/Rift Dancer triggers |
| `pyromancer-efreet-living-flame` | Pyromancer - Efreet Living Flame | Pyromancer | intermediate | combo, boss-killer, endgame | Six-Efreet Burning engine using Firestarter, Living Flame and Hot Streak for area damage, healing and detonations |
| `shadowbringer-blighted-choir` | Shadowbringer - Blighted Choir | Shadowbringer | intermediate | thematic, tanky, combo | Blighted anti-heal choir keeping enemies Blighted, amplifying enemy healing and converting heals to damage while leeching |
| `siegemaster-unbroken-bulwark` | Siegemaster - Unbroken Bulwark | Siegemaster | beginner | tanky, auto-battler, beginner-friendly | Defend-and-Thorns wall turning every end-of-turn Defend into Barrier, explosions, cleansing, free heals and retaliation |
| `sorcerer-timeline-lockdown` | Sorcerer - Timeline Lockdown | Sorcerer | intermediate | combo, auto-battler, boss-killer | Control Sorcerer stacking Scorned, Silenced, Confused, Stone, Frozen and Sleeping, then abusing Timeline spacing |
| `toxicologist-venom-laboratory` | Toxicologist - Venom Laboratory | Toxicologist | intermediate | combo, boss-killer, thematic | Poison-ramp Toxicologist poisoning itself, healing through damage and turning ticks into debuffs and burst |
| `warden-endless-boon` | Warden - Endless Boon | Warden | intermediate | auto-battler, tanky, combo | Buff-engine support turning every action/hit into team buffs, then cashing them into casts, attacks, shields and immunity |

Specs covered: Animator x2, Hell Knight x2, Demonologist, Monk, Pyromancer, Shadowbringer, Siegemaster, Sorcerer, Toxicologist, Warden (10 specializations, 12 guides). Stage `rdTarget` values: Early 10-22, Mid 45-64, Late 140, Gate 320, Endgame 500.

## Stage vocabulary and planning envelopes

Stage ids and RD bands (`src/lib/atlasGuides.ts`):

| Stage | Label | RD band | Planning envelope (advisory, not a game restriction) |
| --- | --- | --- | --- |
| `early` | Early | RD 1-25 | Artifact <= T5; Gem <= T5; no Relics, cards, Nether, Guilds, Anointments or Ascension; optimizer creature RD <= 25; no Exotics |
| `mid` | Mid | RD 26-64 | Artifact <= T15; Gem <= T10; no Relics, cards, Nether, Guilds, Anointments or Ascension; optimizer creature RD <= 64; Exotics allowed |
| `late` | Late | RD 65-239 | Artifact <= T35; Gem <= T15; Relics allowed (rank <= 100); cards <= Tier 1; no Nether, Guilds, Anointments or Ascension; optimizer creature RD <= 239 |
| `gate` | Gate of the Gods | RD 240-414 | Artifact <= T50 plus extra upgrade; Gem <= T15; Relics; cards <= Tier 2; Nether allowed; no Guilds, Anointments or Ascension; optimizer creature RD <= 414 |
| `endgame` | Endgame | RD 415+ | Artifact <= T50 plus extra upgrade; Gem <= T15; Relics; cards <= Tier 3; Nether, Guilds, Anointments and Ascension allowed; optimizer creature RD uncapped |

- Envelopes are derived from the guide phases in `STAGE_ENVELOPES`; the compiler and validator **enforce** them on Atlas stage builds as planning caps. They are advisory planning guidance, not game restrictions.
- The optimizer uses the same envelopes for **stage presets**: selecting an Atlas stage in Optimize starts with its caps (gear tiers, card/relic caps, allowed systems, candidate creature RD bound) and explicit `gearCaps` merge over the preset. Results list the active caps and reasons.
- Stage builds are full snapshots in the compiled shard (always 6 slots). Early/mid/late/gate may leave unused slots pristine and partial; the `endgame` stage must be 6/6 and pass full legality validation (0 errors). The flagship Hell Knight and Animator guides each have two guides.

## Source schema and compiler behavior

Full authoring rules are in [`data/guides/README.md`](../data/guides/README.md). Summary:

- Top-level strict allowlist: `slug` (kebab-case, <= 80, matches filename), `name` (3-70), `specializationId` (must resolve in `specs.json`; `specName` derived), `tags` (<= 4 from the fixed vocabulary: `beginner-friendly`, `budget`, `no-relics`, `endgame`, `boss-killer`, `speed-farm`, `auto-battler`, `tanky`, `glass-cannon`, `combo`, `low-apm`, `high-apm`, `realm-push`, `experimental`, `thematic`), `difficulty` (`beginner` | `intermediate` | `advanced`), `summary` (20-160), `overview` (80-4000), `commentary` (all 11 fields: `turnOrder` 1-1200, `macros` 1-1200, `statPriorities` 1-800, `matchups` 1-800, `weakness` 1-600, `whenToUse` 1-500, `gate` 1-800, `mandatory` 1-800, `anointNotes` 1-800, `relicNotes` 1-800, `changelog` 1-400; `overview` + commentary combined <= 12,000 chars), `stages`, `evidence`, `curator` (2-60), `revision` (>= 1), optional timestamps.
- **Stages:** ordered canonical subset, unique, must include `early` and `endgame`. Each stage: `id`, `rdTarget` (integer in band), `headline` (3-120), `summary` (20-800), `goals` (1-6), `build` (full Build object), optional `changes` (<= 8), `tips` (<= 8), `commentary` (partial override using commentary keys), `upgradePriority` (<= 8).
- **Evidence:** required `verification` (`simulated` | `in-game` | `mixed`), `dataVersion` (must equal `meta.snapshot`, currently `2026-12-19`), `summary` (20-800); optional `rd` (1-600 or null), `scenarioIds` (<= 20 valid scenario ids), `engineSupport` (`strong` | `moderate` | `partial` | `design-first`), `knownModelGaps` (<= 10 strings, <= 240 chars each), `optimizer` (`dummyDamage >= 0`, `enemySurvivabilityPct` 0-100, `coveragePct` 0-100, <= 8 objectives, <= 8 notes), `sim` (`horizonTurns` 1-50, `clearedScenarios`, `failedScenarios`, <= 8 notes).
- **Compiler:** validates every file strictly; any invalid file rejects the whole batch without rewriting the shard. It canonicalizes `build.id` = `atlasg:<slug>:<stage>`, `build.name` = `<specName> - <guide name> · <Stage label>`, slot ids `ags-<slug>-<stage>-<n>`, relic plan ids `agr-<slug>-<stage>-<n>`, timestamps/dataVersion, drops zero perk/card/guild entries, pads empty gems, strips origins/isSample, and derives `specName` from `specs.json`. Rebuilding with unchanged sources is byte-identical; shard `meta.generatedAt` is deterministic from the latest guide `updatedAt`.
- **Public-text safety:** all text is plain text checked for control characters, HTML/script markup, email addresses, replacement characters, disallowed terms and stale library references. All guide text uses "Atlas builds / Atlas curated / Atlas build guide" terminology.

## Evidence and known model gaps per guide

All 12 guides are `simulated` with `engineSupport`: **strong** (4): Pyromancer, Shadowbringer, Toxicologist, Warden; **moderate** (4): Demonologist, Monk, Siegemaster, Sorcerer; **partial** (2): Hell Knight x2; **design-first** (2): Animator x2. Each has 5 documented known gaps and 8-10 listed simulator scenarios (profile-only scenarios excluded). Evidence claims are planning targets from proxy-shell tests, not guarantees.

- **Animator - Corpse Bloom** (design-first; 6/9 listed scenarios cleared, 3 fail): no Animatus subsystem - Thrive On Death is a wrong-target approximation and Live to Serve, Grimkeeper, Forbidden Magic, Masterpiece and Gray Matter slots are unmodeled/mismodeled. Seven Animator mechanics are dead or approximated (Endowment, Cogmind, Damnation's Edge, Forged by Pain, Masterpiece, Live to Serve, Gray Matter extra Gem slots). Random revive/trait rolls from Raging Spirit and Asclepias Fae are simplified; death-spell health costs, minion persistence and Nether rolls are approximations. 97% coverage (195 exact / 120 approx / 0 unmodeled) covers the ordinary creature shell only.
- **Animator - Gilded Animatus** (design-first; 7/8 cleared): no Animatus subsystem (battle-start fusion, stat theft, spell copy, trait copy, damage split, team resurrection); the same seven Animator mechanics are dead/approximated. Molecular Betrayal, Anguish Through Awareness and Thrive On Death are wrong-target approximations. Validator counts only base, Trick Slot Spell Gem Slots and Nether extra slots, so Gray Matter's five extra slots cannot be listed. 97% coverage (199 exact / 120 approx / 0 unmodeled) describes the ordinary shell, not the in-game payoff.
- **Demonologist - Infernal Court** (moderate; 9/10 cleared): Demonic Consumption, Final Summoning, Inner Demons and Reawakening are compile-dead and intentionally not purchased. Renounce the Light blocks unrelated buffs and minion spells, so some early generic gem buffs are filler. Minion stack consumption order (Brim Fiends, Chaos Satyrs, Fire Imps), Beelzebub random Greater Demon grants and Void Shift redirection are approximated. Paragon attunements are global; Zantai is an Endgame RD 591 pickup. 97% coverage (201 exact / 122 approx / 0 unmodeled); Nether rolls and Artifact socket values are targets.
- **Hell Knight - Infernal Vanguard** (partial; 6/8 cleared): Death Sentence, Executioner and Deadly Calm compile without a scored effect and are kept for installed game text. Dreadnaught, Bolster, Inner Focus and Massacre are approximated or mis-modeled (for example Massacre does not widen Splashing). 97% coverage (196 exact / 116 approx / 0 unmodeled). Enemy benchmark results can report no clear when start-of-battle spells wipe a wave before the turn loop records it; Burning/Pyre ticks, Nether rolls and socket values are planning targets.
- **Hell Knight - Pyre Charge** (partial; 8/8 cleared): Massacre and Inner Focus are mis-modeled and Blazing Soul is approximate; Burning potency and attack-to-spell conversion are not fully faithful. Death Sentence/Executioner-style perks are not scored. 97% coverage (215 exact / 104 approx / 0 unmodeled). Efreet Stoke/Snuff timing and Cerberus forced-cast targeting are approximated; enemy clear can mis-report pre-turn wipes.
- **Monk - Windborne Celerity** (moderate; 8/9 cleared): **critical** - Good Karma compiles to permanent 100% avoid-damage plus permanent Agile in the simulator (in game it grants Agile and raises its activation chance by up to 100%). Dummy damage and 100% survivability are therefore overstated; honest defensive layers are Protective Winds, Serenity, Dampen Harm, Windwalker and Aspect dodge traits. On-dodge trigger ordering (Psychic Dance, Drunken Brawler, Call of the Aspects) is approximated; Fatum & Fortuna was avoided for Arbiter. 97% coverage (189 exact / 138 approx / 0 unmodeled) does not correct the Good Karma error.
- **Pyromancer - Efreet Living Flame** (strong; 8/8 cleared): Pyromancer Burning payoffs (Burn Out, Hot Streak, Conflagration, Pyroblast, Roaring Blaze, From Ashes) are modeled through approx-tier assumptions. Burning tick ordering, Living Flame echo timing and In Flames conversion are approximations. Some perks look strong because they trigger every tick. Enemy clear can mis-report pre-turn wipes. 97% coverage (214 exact / 111 approx / 0 unmodeled).
- **Shadowbringer - Blighted Choir** (strong; 9/9 cleared): Arrogance Is Confidence needs your own creatures Blighted, but this shell has no self-Blight source, so its value is matchup-dependent. Real enemy healing AI differs from the simulator; reactive perks Doomsday, Dystopia and Phantom Pain depend on enemy actions. Dead Divinity's 50% stronger enemy healing is double-edged and approximated. Enemy clear reporting has the pre-turn wipe caveat. 97% coverage (203 exact / 124 approx / 0 unmodeled).
- **Siegemaster - Unbroken Bulwark** (moderate; 6/9 cleared): In Formation and The Best Offense are intentionally not purchased (In Formation's start-of-battle Defend is not a reliable modeled opener; The Best Offense is approximate). 97% coverage (202 exact / 113 approx / 2 unmodeled; 99.4% modeled); defensive triggers and delayed damage have approximation gaps. Low raw damage means timeouts in hard Gate/Master scenarios - it is a wall, not a damage carry. Nether rolls and Shield spell-slot values are targets.
- **Sorcerer - Timeline Lockdown** (moderate; 8/9 cleared): Spell of Roots, Spell of Slumber, Spell of Frost and Slipstream are compile-dead, and Undertow depends on them, so it is not purchased. Gravity's Void/Comfortable Proximity Timeline spacing is harder in real play; control immunity, cleansing and boss action patterns change lockdown uptime. 97% coverage (211 exact / 109 approx / 2 unmodeled; 99.4% modeled). No ascension perk is taken; enemy benchmark survivability is 73.5%.
- **Toxicologist - Venom Laboratory** (strong; 9/9 cleared): Poison potency, tick ordering and Diagnosis's 50% current-health cap are approximations. Teratogen, Side Effects, Addictive Effect, Plague of Toads and Dispersing Plague rely on approx-tier parser assumptions. Incendiary Smog is a Chaos Guild creature only used in Endgame (Gate uses Noxious Smog). Random debuff selection and Nether rolls are not guarantees. 97% coverage (204 exact / 117 approx / 0 unmodeled).
- **Warden - Endless Boon** (strong; 9/10 cleared): Buff-gain trigger ordering, Unending Boon retention (50% clause) and action-buff uptimes are approximated. Soul of the Forest and Bad Medicine Anointments were tested and lowered expected dummy output, so they are omitted. Support value is under-represented by raw dummy damage; enemy clear reporting has pre-turn wipe/long-support-clear caveats. 97% coverage (190 exact / 127 approx / 0 unmodeled).

Scenario ids, cleared/failed lists, optimizer metrics and the full gap strings are stored in `public/data/atlasGuides.json` and shown on each guide page.

## Upgrade plans

The **Upgrade** tab (`#/build/<id>/upgrade`) derives a semantic upgrade plan at runtime from your current saved build to a target snapshot. Deltas are never stored.

- **Targets:** an Atlas guide + stage (selectors; query params `?guide=<slug>&stage=<stage>`; persisted per build) or any Saved / Shared build (via stored target). Initial target resolution uses query, persisted state, build origin and specialization default, with an explanatory notice. Guide targets include next-stage shortcuts.
- **Actions:** grouped semantic actions across categories: `specialization`, `creature`, `fusion`, `artifact-type`, `artifact-tier`, `artifact-extra`, `artifact-stat`, `artifact-trick`, `artifact-trait`, `artifact-spell`, `gem-spell`, `gem-tier`, `gem-property`, `gem-slots`, `nether`, `perk`, `perk-order`, `anointment`, `relic`, `card`, `guild`, `ascension`.
- **Modeled costs:** additional Brimstone (Artifact tiers), Piety (Relic unlock/rank), specialization perk points (rank differences), card copies (required copies at target tier), Guild ranks, and estimated Nether rarity budget (trait target 150, spell target 75 each). Costs are non-negative; downgrades/removals cost 0. Unmodeled costs stay visible as explicit notes (creature acquisition/copy cost, Fusion Lab cost, Artifact stat/trick material and Amber costs, stat Amber/material cost and other systems the model does not price).
- **Prerequisites:** actions carry `requires` ids (for example choosing a creature before a fusion partner, artifact type before trick/tier sockets). Selecting an action expands its prerequisite closure; unchecking a prerequisite cascades off dependents. The UI shows auto-selected prerequisites.
- **Apply:** **Apply selected** / **Apply all** runs `applyUpgradeActions`. Destructive actions (replace/remove existing non-empty content or identity changes) and downgrades require confirmation. Validation errors block apply and are listed. Applying preserves the current build's id, name, createdAt, user notes and slot ids; it is one Undo step with an explicit Undo notice. Matching the target exactly stamps origin attribution (`originGuideId`/`originStageId` for an Atlas target, `originSharedId` for a Shared target); partial application leaves the copy attributed as locally edited. **Save as copy** creates a new saved build with a unique name (and optional jump to Optimize with the target stage preset) without mutating the original. An exact on-target build shows **Already on target**.

## Contributing or editing guides

Atlas guide edits are curated editorial changes, not player submissions. Player builds belong in [../SUBMISSIONS.md](../SUBMISSIONS.md).

1. Edit or add `data/guides/<slug>.json` following the schema above and `data/guides/README.md` (strict allowlist; all text plain text; no private details).
2. Run the compiler and validator locally:

   ```bash
   python pipeline/build_atlas_guides.py
   python pipeline/validate_data.py
   npm test
   ```

   The compiler rejects the entire batch on any error without rewriting `public/data/atlasGuides.json`. Commit the guide source, rebuilt `public/data/atlasGuides.json` and updated `public/data/meta.json`.
3. Keep evidence honest: update `evidence.dataVersion` to the snapshot, set `verification` accurately (`simulated` for simulator-tested shells), record `knownModelGaps`, scenario ids, optimizer metrics and simulator results actually observed. Update `revision`/`updatedAt` and the guide `changelog` commentary.
4. Open a PR or hand the change to the site owner for review. The owner merges curated updates manually and deploys with `npm run deploy`. There is no automatic publication pipeline or CI check; validation is local. Do not edit the compiled shard by hand.
