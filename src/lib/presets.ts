/**
 * Build library — 10 ready-to-play presets for every specialization (43 × 10 = 430).
 *
 * Every preset is generated from real 2.0 entities and validated by the planner's own legality checks
 * (see presets.test.ts). Each specialization gets:
 *   1. Story Start      — leveling, starter creatures, cheap artifacts, small perk budget, no Guild systems
 *   2. Campaign Carry   — leveling, upgraded campaign setup (tier 15 artifacts, trait slot, bigger perk budget)
 *   3. Post-Story Push  — midgame (RD 65+), first full core, tier 35 artifacts, 3 Relics, no Anointments yet
 *   4–6. three Endgame cores — tier 50 + Nether forge, 6 Relics, 5 Anointments, maxed perks
 *   7. Avatar Ascendant — Gods/Godspawn core (Army of Gods where needed; skipped for Deprived)
 *   8. Boss Slayer      — defensive core + survival Anointments for deep pushes
 *   9. Ascended Zenith  — Ascension perk, all targets maxed (Royal: 20 Anointments)
 *  10. No-Guild Champion— endgame power without Anointments, for saves before Guilds (RD 415)
 *
 * Core shells are inspired by public community builds (credited in each preset's notes); the fill,
 * perks, gems and validation are generated from the 2.0 snapshot. Presets are starting points to tune,
 * not a claim of simulated DPS.
 */
import type { AppData, ArtifactMod, Build, CardSet, Creature, DataIndexes, GemPlan, PartySlot, Perk, PresetStage, Relic, Spec, Spell, Trait } from './types';
import { createEmptyBuild, createEmptySlot, gemSlotCount, makeEmptyArtifact, makeEmptyGem, makeEmptyNether, propSlotsForTier } from './build';

export interface PresetSource {
  kind: 'forge' | 'community';
  label: string;
  author?: string;
  url?: string;
}

export type PresetDepthKind = 'story' | 'campaign' | 'poststory' | 'noguild' | 'endgame' | 'avatar' | 'boss' | 'zenith';

export interface DepthPlan {
  kind: PresetDepthKind;
  /** Realm Depth at which this preset becomes the right build to switch to. */
  switchAt: number;
  /** Highest Realm Depth this setup is meant to push comfortably; null = open-ended endgame (RD 415+). */
  pushTo: number | null;
  /** Compact label such as "RD 25–64" or "RD 415+". */
  rangeLabel: string;
  when: string;
  pushNote: string;
  requirements: string[];
  nextPresetId?: string;
  nextName?: string;
  nextAt?: number;
}

export interface PresetBuild {
  id: string;
  name: string;
  specId: string;
  specName: string;
  stage: PresetStage;
  role: string;
  tags: string[];
  summary: string;
  notes: string;
  source: PresetSource;
  /** Realm Depth guidance: when to switch in, what it pushes to, and the next upgrade. */
  depth: DepthPlan;
  /** Progression order within the specialization (1 = Story Start … 10 = Ascended Zenith). */
  pathOrder: number;
  build: Build;
}

type DepthBase = Omit<DepthPlan, 'kind' | 'nextPresetId' | 'nextName' | 'nextAt'>;

/**
 * Realm Depth guidance. Unlock milestones used: story ends at RD 64 (post-story RD 65+); Otherworld Portals at
 * RD 30; Reliquary and tier-50 Artifact pushes after the story; Gate of the Gods content at RD 240+;
 * Guilds, Anointments and False Gods at RD 415+. Ranges are planning guidance, not a combat simulation.
 */
const DEPTH_TABLE: Record<PresetDepthKind, DepthBase> = {
  story: {
    switchAt: 1, pushTo: 25, rangeLabel: 'RD 1–25',
    when: 'Start here on a new save.',
    pushNote: 'Tuned for the opening ~25 Realm Depths while you collect starters, early creatures and first Artifacts.',
    requirements: ['New save (Royal needs Royal Mode)', 'Starter pair + early-realm creatures', 'Tier-5 Artifacts and ~120 perk points', 'No Relics, Anointments, cards or Guild ranks'],
  },
  campaign: {
    switchAt: 25, pushTo: 64, rangeLabel: 'RD 25–64',
    when: 'Switch around RD 25, or as soon as you can craft tier-15 Artifacts and have ~300 perk points.',
    pushNote: 'Pushes the rest of the story to RD 64.',
    requirements: ['Tier-15 Artifacts (Trait Slot unlocks)', '~300 perk points', 'Two fused campaign slots', 'No Guild systems needed'],
  },
  poststory: {
    switchAt: 65, pushTo: 239, rangeLabel: 'RD 65–239',
    when: 'Switch at RD 65 when the story is complete and the Reliquary project opens; some cores come online a little later (RD 70–90, e.g. Phase Warriors at RD 90).',
    pushNote: 'Pushes post-story, Nether Realms and the tier-1 Nether Bosses (RD 70–240) toward the Gate of the Gods at RD 240.',
    requirements: ['Story complete (RD 64) + Reliquary project complete', 'Tier-35 Artifacts; 3 Relics (rank 30)', 'Full core online (~700 perk points)', 'No Anointments yet (Guilds open at RD 415)'],
  },
  noguild: {
    switchAt: 240, pushTo: 414, rangeLabel: 'RD 240–414',
    when: 'Switch at RD 240, once every creature has a tier-50 Artifact with the post-50 Nether upgrade and your Reliquary Relics are ranked.',
    pushNote: 'The strongest setup available before Guilds; pushes the tier-2 Nether Boss depths up to RD 414.',
    requirements: ['Tier-50 Artifacts + Nether forge on every creature (~604k Brimstone total)', 'Relics on every creature at rank 80 (~2.1M Piety total)', '~1500 perk points; no Anointments or Guild ranks needed'],
  },
  endgame: {
    switchAt: 415, pushTo: null, rangeLabel: 'RD 415+',
    when: 'Switch at RD 415 (effectively 416+) once Guilds and Anointments are unlocked by defeating the RD 415 Nether Boss and completing a Guild project.',
    pushNote: 'Open-ended endgame: push RD 415+ at the highest Realm Instability your gear clears cleanly (RI5 farming once it is comfortable).',
    requirements: ['Guilds unlocked (RD 415) + Guild project complete', 'Tier-50 Artifacts + Nether forge on every creature (~604k Brimstone)', 'Relics on every creature + 5 Anointments (Royal 15; 20 with Ascended Zenith)', '~1500–1700 perk points; Guild rank 30 and card targets as goals'],
  },
  avatar: {
    switchAt: 415, pushTo: null, rangeLabel: 'RD 415+',
    when: 'Switch at RD 415+ with Guilds unlocked for Army of Gods. (Fanatic fields 3 Avatars natively and can start at RD 240–245 once the Gate of the Gods and Godspawn Heart projects are done.)',
    pushNote: 'God-push setup for Avatar/Godspawn fights and deep realms.',
    requirements: ['Gate of the Gods project at RD 240 (all 35 tier-1 Nether Bosses defeated): 4080, Genaros, Shallan', 'Godspawn Heart projects (Favor 20 + 50 Emblems each): The Lost, Kalasag, Mumu', 'Army of Gods Anointment (Guilds, RD 415) — Fanatic fields 3 Avatars natively and buys Army of Gods as a perk', '~1600 perk points, Tier-50 Artifacts + Nether, Relics on all six'],
  },
  boss: {
    switchAt: 415, pushTo: null, rangeLabel: 'RD 415+',
    when: 'Switch at RD 415+ for False Gods, Gate of the Gods difficulty pushes and Realm Instability 5 farming.',
    pushNote: 'Built for long fights with survival Anointments, Relics and Nether targets.',
    requirements: ['Guilds unlocked (RD 415) + Guild project complete', 'Tier-50 Artifacts + Nether forge, ~1700 perk points', 'Survival Anointments (Last Stand, Ascendant, Shining Force, Singleton…)'],
  },
  zenith: {
    switchAt: 415, pushTo: null, rangeLabel: 'RD 415+ · Ascended',
    when: 'Switch at RD 415+ only after Ascending this specialization: defeat all 30 gods at Difficulty 10 or higher at the Gate of the Gods with it (Caliban optional).',
    pushNote: 'Maxed target build for the deepest pushes — high Realm Instability and False Gods (the most geared players push well past RD 540).',
    requirements: ['Ascension completed: 30 gods at Difficulty 10+ with this specialization', 'Tier-50 Artifacts + Nether forge, Relics on every creature at rank 100 (~3.18M Piety)', '~2400 perk points, max card targets, Guild rank 50, Ascension perk slotted'],
  },
};

const DEPTH_BY_INDEX: PresetDepthKind[] = ['story', 'campaign', 'poststory', 'endgame', 'endgame', 'endgame', 'avatar', 'boss', 'zenith', 'noguild'];
const PATH_BY_INDEX = [1, 2, 3, 5, 6, 7, 9, 8, 10, 4];

type SlotRole = 'carry' | 'caster' | 'tank' | 'support' | 'hybrid';

interface CoreSlotDef {
  creature: string;
  fusion?: string;
  artifactTrait?: string;
  role: SlotRole;
  /** Preferred artifact type override (defaults to role). */
  artifactType?: string;
  /** Fixed spell for the Artifact Spell Slot (tier 50+), e.g. Chain Lightning on Styx Banshee. */
  artifactSpell?: string;
  /** Fixed Spell Gem list for this slot (names must match the slot's effective class or be granted by a trait). */
  gems?: string[];
}

interface CoreDef {
  id: string;
  name: string;
  summary: string;
  credit?: string;
  /** Earliest Realm Depth at which every creature/fusion in this core is reasonably available. */
  minDepth: number;
  /** Community-proven conditions that make the core function; shown in notes and enforced by the generator. */
  mandatory?: string;
  slots: CoreSlotDef[];
}

/** Cores whose engine needs specific Guild Anointments — never used in pre-Guild presets. */
const ANOINTMENT_DEPENDENT_CORES = new Set(['chain', 'diabolic', 'shade', 'guardian', 'herbling']);
/** Community Occultist Triad: the three Occultists and Arcus Vulpes share the same six damaging Spell Gems. */
const OCCULT_DAMAGE_GEMS = ['Rapture', 'Steel Storm', 'Prismatic Channeling', 'Snowstorm', 'Greater Dispel', 'Promethean Blaze'];

type SpecRole = 'attack' | 'spell' | 'defense' | 'health' | 'minions' | 'debuff' | 'race' | 'hybrid';

interface SpecProfile {
  cores: [string, string, string, string];
  role: SpecRole;
  keywords: string[];
  theme: string;
  starters: [string, string];
  note?: string;
}

const SPEC_NAMES_43 = [
  'Animator', 'Bloodmage', 'Cabalist', 'Cleric', 'Defiler', 'Evoker', 'Hell Knight', 'Inquisitor', 'Monk', 'Necromancer',
  'Pyromancer', 'Reaver', 'Sorcerer', 'Warden', 'Witch Doctor', 'Antiquarian', 'Astrologer', 'Brewmaster', 'Demonologist',
  'Doombringer', 'Dreamshade', 'Druid', 'Engineer', 'Fanatic', 'Gladiator', 'Graveborn', 'Grovetender', 'Mermaid', 'Mesmerist',
  'Mime', 'Paladin', 'Purgatorian', 'Royal', 'Rune Knight', 'Shadowbringer', 'Siegemaster', 'Spellweaver', 'Toxicologist',
  'Tribalist', 'Trickster', 'Windrunner', 'Deprived', 'Pariah',
] as const;

/* --------------------------------------------------------------------------
   Cores — shells assembled from 2.0 creatures; several follow public community builds
   -------------------------------------------------------------------------- */
const CORES: CoreDef[] = [
  {
    id: 'life', name: 'Life Wall',
    summary: 'Healing, Barriers, resurrection and fused Life creatures outlast everything while scaled damage closes fights.',
    minDepth: 75,
    slots: [
      { creature: 'Aegis Angel', fusion: 'Unicorn Holycaster', role: 'tank' },
      { creature: 'Diamond Paragon', fusion: 'Aegis Angel', role: 'support' },
      { creature: 'Diamond Luckmantria', role: 'carry' },
      { creature: 'Unicorn Holycaster', role: 'support' },
      { creature: 'Cosmos Vulpes', role: 'caster' },
      { creature: 'Unicorn Vivifier', role: 'support' },
    ],
  },
  {
    id: 'fire', name: 'Ashen Pyre',
    summary: 'Burning, fire spells and on-attack triggers clear waves before enemies take a turn.',
    minDepth: 65,
    slots: [
      { creature: 'Magma Golem', role: 'tank' },
      { creature: 'Volcanic Efreet', role: 'caster' },
      { creature: 'Ashmouth Cerberus', role: 'carry' },
      { creature: 'Pontiff of Luck', role: 'support' },
      { creature: 'Phase Knight', role: 'hybrid' },
      { creature: 'Brownie Captain', fusion: 'Asura Gutslasher', role: 'carry' },
    ],
  },
  {
    id: 'phase', name: 'Phase Warrior Vanguard',
    summary: 'Six Phase Warriors with Amaranth fusions share Master of Phase Warriors; Stellar Flare and False Beliefs finish fights.',
    minDepth: 90,
    credit: 'community Phase Warrior Siegemaster (Oscanius757)',
    mandatory: 'All six slots are Phase Warriors with Master of Phase Warriors socketed; put Stellar Flare or False Beliefs in the Artifact Spell Slots.',
    slots: [
      { creature: 'Phase Champion', fusion: 'Planetary Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'carry', artifactSpell: 'Stellar Flare' },
      { creature: 'Phase Executioner', fusion: 'Stardust Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'carry', artifactSpell: 'Stellar Flare' },
      { creature: 'Phase Spellblade', fusion: 'Lost Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'caster', artifactSpell: 'False Beliefs' },
      { creature: 'Phase Paladin', fusion: 'Amaranthine', artifactTrait: 'Master of Phase Warriors', role: 'tank', artifactSpell: 'False Beliefs' },
      { creature: 'Phase Marauder', fusion: 'Nexus Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'carry', artifactSpell: 'Stellar Flare' },
      { creature: 'Phase Rogue', fusion: 'Enclave Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'carry', artifactSpell: 'Stellar Flare' },
    ],
  },
  {
    id: 'chain', name: 'Chain Lightning Battery',
    summary: 'Styx Banshee fused with Raven Acolyte for its Sorcery class casts Summon Animated Gem and triggers Chain Lightning from its Artifact Spell Slot; Lich Necromancer keeps charges up.',
    minDepth: 415,
    credit: 'community Chain Lightning Evoker (Overzealous)',
    mandatory: "Chain Lightning sits in Styx Banshee's Artifact Spell Slot, Summon Animated Gem is equipped, Outcast No Longer turns the team into Phase Warriors and We Are Pack is required. Wands on everyone; fill the other slots from the Full setup.",
    slots: [
      { creature: 'Phase Champion', role: 'tank' },
      { creature: 'Styx Banshee', fusion: 'Raven Acolyte', role: 'caster', artifactType: 'staff', artifactSpell: 'Chain Lightning', gems: ['Summon Animated Gem', 'Recharge', 'Greater Dispel'] },
      { creature: 'Imp Bishop', role: 'support' },
      { creature: 'Unguided Psychic', role: 'support' },
      { creature: 'The Lost', artifactTrait: 'Outcast No Longer', role: 'hybrid' },
      { creature: 'Lich Necromancer', role: 'caster' },
    ],
  },
  {
    id: 'occult', name: 'Occultist Triad',
    summary: 'Three Occultists share Master of Occultists while Outcast No Longer turns the back line into Occultists too; Shallan and Living Arbiter keep the engine alive.',
    minDepth: 240,
    credit: 'community Never Battle, Never Lose Evoker (Westrah)',
    mandatory: 'Keep an Occultist in the first slot and Outcast No Longer in the team (socketed on Living Arbiter) so Master of Occultists counts all six; give the Occultists and Arcus Vulpes the same damaging Spell Gems.',
    slots: [
      { creature: 'Zealot Occultist', role: 'caster', gems: OCCULT_DAMAGE_GEMS },
      { creature: 'Occultist Spellbinder', artifactTrait: 'Master of Occultists', role: 'support', gems: OCCULT_DAMAGE_GEMS },
      { creature: 'Raptor Occultist', role: 'caster', gems: OCCULT_DAMAGE_GEMS },
      { creature: 'Shallan', role: 'support', gems: [...OCCULT_DAMAGE_GEMS, 'Curse of the Swarm', 'Conductive Chains'] },
      { creature: 'Living Arbiter', artifactTrait: 'Outcast No Longer', role: 'tank', gems: ['Benediction', 'Holy Protection', 'Holy Bulwark', 'Requiem', 'Breath of Life', 'Major Resurrection', 'Covenant'] },
      { creature: 'Arcus Vulpes', role: 'carry', gems: OCCULT_DAMAGE_GEMS },
    ],
  },
  {
    id: 'diabolic', name: 'Holiday Spirit Loop',
    summary: 'Four Diabolic Horde creatures plus Holiday Spirit fusions trigger heal/on-death loops; Royal Phoenix carries Ancestral Phoenix.',
    minDepth: 415,
    credit: 'community Pseudo-Infinite Holiday Spirit Loop (HideoKojima)',
    mandatory: 'Holiday Spirit comes from the Life Guild shop (RD 415+); keep all four Diabolic Horde creatures together so their traits count each other.',
    slots: [
      { creature: 'Diabolic Commander', fusion: 'Holiday Spirit', role: 'carry' },
      { creature: 'Diabolic Nemesis', fusion: 'Holiday Spirit', role: 'support' },
      { creature: 'Dusk Ossein', fusion: 'Holiday Spirit', role: 'hybrid' },
      { creature: 'Diabolic Rebel', fusion: 'Holiday Spirit', role: 'carry' },
      { creature: 'Royal Phoenix', fusion: 'Ancestral Phoenix', role: 'caster' },
      { creature: 'Calumnier Fop', fusion: 'Holiday Spirit', role: 'support' },
    ],
  },
  {
    id: 'brownie', name: 'Brownie One-Punch',
    summary: 'Brownie Captain leads a Brownie-counting attack squad; Outcast No Longer spreads the race to the back line.',
    minDepth: 90,
    credit: 'community Hell Knight Renaissance (HideoKojima)',
    mandatory: 'Master of Brownies sits on Brownie Captain, Outcast No Longer makes the last three creatures Brownies and We Are Pack is the key Anointment.',
    slots: [
      { creature: 'Brownie Captain', fusion: 'Asura Gutslasher', artifactTrait: 'Master of Brownies', role: 'carry' },
      { creature: 'Centaur Duelist', role: 'carry' },
      { creature: 'Clamorous Cockatrice', artifactTrait: 'Outcast No Longer', role: 'support' },
      { creature: 'Feeling Arbiter', role: 'carry' },
      { creature: 'Phase Knight', role: 'hybrid' },
      { creature: 'One-Punch Snowman', role: 'carry' },
    ],
  },
  {
    id: 'guardian', name: 'Guardian Defense Loop',
    summary: 'Benthic Guardian in the middle with Embolden soaks hits for Pit Guards and Nephilim Cleric while Defense-scaling damage grinds enemies down.',
    minDepth: 65,
    credit: 'community Siegemasterless Mermaid (HideoKojima)',
    mandatory: 'Mermaid only (Benthic Guardian is its exclusive creature). Benthic Guardian stays in the middle with Embolden, and Anger Management is the Anointment the loop cannot run without.',
    slots: [
      { creature: 'Phase Knight', role: 'hybrid' },
      { creature: 'Pit Guard', role: 'tank' },
      { creature: 'Benthic Guardian', artifactTrait: 'Embolden', role: 'tank' },
      { creature: 'Pit Guard', role: 'tank' },
      { creature: 'Nephilim Cleric', role: 'support' },
      { creature: 'Aegis Angel', role: 'support' },
    ],
  },
  {
    id: 'animatus', name: 'Animatus Provoke Stack',
    summary: 'The Animatus feeds on the party while provoke triggers stack stats; keep the order and provoke with everyone except Maniac Mutant.',
    minDepth: 75,
    credit: 'community Animator Provoke Stack (ProbablyShawn, refinements by AlienPrimate)',
    slots: [
      { creature: 'Lich Shadowcaster', role: 'support' },
      { creature: 'Terror Wight', role: 'tank' },
      { creature: 'Animatus', role: 'carry' },
      { creature: 'Maniac Mutant', role: 'carry' },
      { creature: 'Nix Shadowjumper', role: 'support' },
      { creature: 'Calumnier Fop', role: 'hybrid' },
    ],
  },
  {
    id: 'herbling', name: 'Herbling Evolution Loop',
    summary: 'Herbling evolves through Tiers while the Necro Grimoire casts Evolution; every heal feeds the loop.',
    minDepth: 75,
    credit: 'community Oooops All Herblings (AlienPrimate, idea by Snacks)',
    mandatory: 'Necro Grimoire carries Internal Struggle and Evolution in its Artifact Spell Slot; Summon Belphegor and Anger Management are the two Anointments the loop cannot run without.',
    slots: [
      { creature: 'Herbling', role: 'carry' },
      { creature: 'Necro Grimoire', artifactTrait: 'Internal Struggle', artifactSpell: 'Evolution', role: 'caster' },
      { creature: 'Apis Protector', role: 'support' },
      { creature: 'Soulwarper', role: 'caster' },
      { creature: 'Clawing Cockatrice', role: 'support' },
      { creature: 'Pit Guard', role: 'tank' },
    ],
  },
  {
    id: 'gods', name: 'Avatar Ascendant',
    summary: 'Three Avatars (4080, Genaros, Shallan) and three Godspawn (The Lost, Kalasag, Mumu) with Army of Gods or Fanatic Multitheism.',
    minDepth: 240,
    credit: 'community Gods and Godspawn shells (400+ community builds)',
    mandatory: 'Gate of the Gods at RD 240+ for the three Avatars; non-Fanatic specs need the Army of Gods Anointment (Guilds, RD 415) to field three Avatars, while Fanatic does it natively.',
    slots: [
      { creature: '4080', fusion: 'Raven Acolyte', role: 'caster' },
      { creature: 'The Lost', role: 'hybrid' },
      { creature: 'Genaros', role: 'carry' },
      { creature: 'Shallan', role: 'support' },
      { creature: 'Kalasag', role: 'tank' },
      { creature: 'Mumu', role: 'carry' },
    ],
  },
  {
    id: 'shade', name: 'Permanent Invisibility',
    summary: 'Shades fade into Invisibility while Venedon, Onyx Carbuncle and Omnipotent Deity keep the team firing.',
    minDepth: 240,
    credit: 'community Permanent Invisibility (Westrah, corrections by TMaz94)',
    mandatory: 'Nightstalker (Trickster Anointment) makes the team Invisible at the start of battle; Venedon is an Avatar from the Gate of the Gods, so the full shell is a Guild-era (RD 415+) setup.',
    slots: [
      { creature: 'Drifting Shade', role: 'support' },
      { creature: 'Wandering Shade', role: 'caster' },
      { creature: 'Hoar Shade', role: 'carry' },
      { creature: 'Venedon', role: 'carry' },
      { creature: 'Onyx Carbuncle', role: 'tank' },
      { creature: 'Omnipotent Deity', role: 'caster' },
    ],
  },
];
const CORE_BY_ID = new Map(CORES.map((c) => [c.id, c]));

/** Cores built around a specialization-exclusive creature can only be fielded by that specialization. */
const SPEC_EXCLUSIVE_CORES: Record<string, string> = {
  animatus: 'Animator',
  herbling: 'Grovetender',
  guardian: 'Mermaid',
};
const FALLBACK_CORE_POOL = ['fire', 'life', 'brownie', 'phase', 'diabolic'];

/** Resolve a spec's four core slots, replacing cores whose signature creature that spec cannot obtain. */
function allowedCoresFor(specName: string, profile: SpecProfile): [string, string, string, string] {
  const out: string[] = [];
  for (const id of profile.cores) {
    let coreId = id;
    const owner = SPEC_EXCLUSIVE_CORES[coreId];
    // The Gods/Avatar core is always added as its own Avatar Ascendant preset; keep it out of the regular core slots.
    if (coreId === 'gods' || (owner && owner !== specName)) {
      const alt = FALLBACK_CORE_POOL.find((c) => !out.includes(c) && !profile.cores.includes(c as never)) ?? FALLBACK_CORE_POOL.find((c) => !out.includes(c));
      if (!alt) continue;
      coreId = alt;
    }
    if (!out.includes(coreId)) out.push(coreId);
  }
  while (out.length < 4) {
    const alt = FALLBACK_CORE_POOL.find((c) => !out.includes(c));
    if (!alt) break;
    out.push(alt);
  }
  return out.slice(0, 4) as [string, string, string, string];
}

/* --------------------------------------------------------------------------
   Spec profiles (starter pairs from the 2.0 wiki Specializations table)
   -------------------------------------------------------------------------- */
export const SPEC_PROFILES: Record<string, SpecProfile> = {
  Animator: { cores: ['animatus', 'diabolic', 'phase', 'guardian'], role: 'minions', keywords: ['animatus', 'die', 'dies', 'death', 'provoke', 'health'], theme: 'Feed the Animatus: allies fall, it inherits stats and explodes.', starters: ['Animatus', 'Abyssal Spectre'] },
  Bloodmage: { cores: ['life', 'diabolic', 'guardian', 'animatus'], role: 'health', keywords: ['health', 'heal', 'recover', 'damage', 'barrier'], theme: 'Stack maximum Health and turn Health into damage and healing.', starters: ['Forsaken Swampdweller', 'Gravebane Wight'] },
  Cabalist: { cores: ['chain', 'occult', 'fire', 'gods'], role: 'spell', keywords: ['spell', 'ethereal', 'cast', 'random', 'charge'], theme: 'Free Ethereal casts and random spell value.', starters: ['Djinn Dreamweaver', 'Skyward Vulpes'] },
  Cleric: { cores: ['life', 'guardian', 'phase', 'gods'], role: 'health', keywords: ['heal', 'barrier', 'health', 'resurrect', 'damage'], theme: 'Outlast everything with healing, Barriers and resurrection.', starters: ['Unicorn Holycaster', 'Cosmos Vulpes'] },
  Defiler: { cores: ['diabolic', 'shade', 'fire', 'animatus'], role: 'debuff', keywords: ['debuff', 'weak', 'vulnerable', 'poison', 'burn', 'blight', 'enemy', 'afflict'], theme: 'Spread debuffs, then execute weakened enemies.', starters: ['Dread Spectre', 'Spitting Pit Worm'] },
  Evoker: { cores: ['chain', 'occult', 'fire', 'gods'], role: 'spell', keywords: ['spell', 'cast', 'gem', 'ethereal', 'charge', 'intelligence'], theme: 'Spell spam with extra casts and Ethereal gems.', starters: ['Spider Occultist', 'Villous Wolpertinger'] },
  'Hell Knight': { cores: ['brownie', 'fire', 'phase', 'animatus'], role: 'attack', keywords: ['attack', 'burning', 'burn', 'critical', 'damage', 'defend'], theme: 'Attack-first bruiser with Burning and splash damage.', starters: ['Asura Bonebreaker', 'Asura Heartripper'] },
  Inquisitor: { cores: ['shade', 'life', 'guardian', 'brownie'], role: 'hybrid', keywords: ['dodge', 'invisible', 'attack', 'speed', 'turn', 'timeline'], theme: 'Evasion, timeline tricks and counter-attacks.', starters: ['Smoke Devil', 'Clairvoyant Spirit'] },
  Monk: { cores: ['guardian', 'shade', 'life', 'brownie'], role: 'defense', keywords: ['dodge', 'attack', 'speed', 'defense', 'counter'], theme: 'Dodge-tank martial artist with counter chains.', starters: ['Summer Aspect', 'Woodka'] },
  Necromancer: { cores: ['diabolic', 'animatus', 'occult', 'shade'], role: 'minions', keywords: ['minion', 'death', 'resurrect', 'corpse', 'die', 'dies'], theme: 'Minion army and death triggers.', starters: ['Dread Hound', 'Infernal Inquisitor'] },
  Pyromancer: { cores: ['fire', 'diabolic', 'chain', 'gods'], role: 'debuff', keywords: ['burning', 'burn', 'fire', 'living flame', 'spell'], theme: 'Everyone burns: Firestarter and Kindle the Flame turn fire into sustain.', starters: ['Magma Golem', 'Volcanic Efreet'] },
  Reaver: { cores: ['brownie', 'fire', 'phase', 'shade'], role: 'attack', keywords: ['attack', 'critical', 'damage', 'kill', 'dies', 'health'], theme: 'Reckless attacker that snowballs kills.', starters: ['Inox Apocalypse', 'Fallen Carnage'] },
  Sorcerer: { cores: ['shade', 'chain', 'occult', 'fire'], role: 'debuff', keywords: ['debuff', 'stun', 'snare', 'silence', 'weak', 'enemy', 'spell'], theme: 'Control caster that shuts enemies down.', starters: ['Frostbite Yeti', 'Moss Golem'] },
  Warden: { cores: ['guardian', 'life', 'phase', 'diabolic'], role: 'defense', keywords: ['health', 'defense', 'barrier', 'heal', 'ally', 'damage'], theme: 'Protect the party with barriers, Defense and defensive buffs.', starters: ['Priest Vizier', 'Roost Watcher'] },
  'Witch Doctor': { cores: ['diabolic', 'animatus', 'occult', 'shade'], role: 'minions', keywords: ['minion', 'sacrifice', 'health', 'death', 'cast', 'damage'], theme: 'Sacrifice and hex loops with minions and Spell Tap copies.', starters: ['Gimp Mummy', 'Goldblight Angel'] },
  Antiquarian: { cores: ['life', 'phase', 'guardian', 'diabolic'], role: 'hybrid', keywords: ['relic', 'perk', 'artifact', 'stat', 'ability'], theme: 'Relic-powered team; there are no starter creatures — unlock the project after awakening 10 Relics.', starters: ['Aegis Angel', 'Diamond Paragon'], note: 'Antiquarian cannot be chosen at New Game. Awaken 10 Relics at the Reliquary to unlock its project first; the "leveling" presets here are early-Reliquary setups.' },
  Astrologer: { cores: ['chain', 'occult', 'gods', 'fire'], role: 'spell', keywords: ['start', 'battle', 'buff', 'minion', 'ethereal', 'cast'], theme: 'Start-of-battle setup with buffs, minions and Ethereal spells.', starters: ['Raven Defiler', 'Crypt Bat'] },
  Brewmaster: { cores: ['fire', 'diabolic', 'brownie', 'animatus'], role: 'attack', keywords: ['random', 'chaos', 'brew', 'drink', 'attack', 'buff'], theme: 'Chaotic high-variance brawling with Brewmaster random buffs.', starters: ['Whiskull', 'Troll Alemaster'] },
  Demonologist: { cores: ['diabolic', 'gods', 'fire', 'animatus'], role: 'minions', keywords: ['minion', 'demon', 'greater demon', 'start', 'battle', 'sorcery', 'death'], theme: 'Greater Demon minions and start-of-battle bombs.', starters: ['Chaos Salamander', 'Wicked Carver'] },
  Doombringer: { cores: ['diabolic', 'fire', 'animatus', 'occult'], role: 'minions', keywords: ['on-death', 'death', 'dies', 'die', 'trigger', 'start'], theme: 'Trigger every on-death effect; Doombringer chains destruction.', starters: ['Shadow Demon', 'Doomblight Angel'] },
  Dreamshade: { cores: ['life', 'chain', 'shade', 'guardian'], role: 'spell', keywords: ['heal', 'recover', 'random', 'dream', 'spell', 'cast', 'ethereal'], theme: 'Overheal-style healing and random spell value.', starters: ['Asclepias Fae', 'Mythicant Populi'] },
  Druid: { cores: ['life', 'guardian', 'diabolic', 'animatus'], role: 'hybrid', keywords: ['ally', 'allies', 'four', 'creature', 'buff', 'defense', 'heal'], theme: 'Only four creatures, but every slot is a powerhouse.', starters: ['Brownie Loner', 'Wall Giant'] },
  Engineer: { cores: ['phase', 'guardian', 'fire', 'brownie'], role: 'defense', keywords: ['speed', 'artifact', 'trick', 'bomb', 'defense', 'stat'], theme: 'Artifact tricks and Speed stacking; bombs clear battles.', starters: ['Toxdweller Slasher', 'Armored Maniac'] },
  Fanatic: { cores: ['gods', 'diabolic', 'phase', 'fire'], role: 'hybrid', keywords: ['avatar', 'godspawn', 'race', 'buff', 'trait', 'minion'], theme: 'Avatars and Godspawn: up to 3 Avatars, or Multitheism value from the whole team.', starters: ['Aja Birku', 'Emlai'] },
  Gladiator: { cores: ['brownie', 'phase', 'guardian', 'fire'], role: 'attack', keywords: ['artifact', 'stat', 'trick', 'attack', 'defend', 'provoke'], theme: 'Artifact stat scaling and Arena-style brawling.', starters: ['Silverbone Construct', 'Valkyrie Scout'] },
  Graveborn: { cores: ['diabolic', 'animatus', 'shade', 'occult'], role: 'spell', keywords: ['resurrect', 'death', 'health', 'spell', 'die', 'dies'], theme: 'Resurrection power spikes and glass-cannon stats.', starters: ['Dread Wight', 'Augmented Ossein'] },
  Grovetender: { cores: ['herbling', 'life', 'guardian', 'diabolic'], role: 'health', keywords: ['herbling', 'evolve', 'evolution', 'tier', 'heal', 'health'], theme: 'Evolve the Herbling through Tiers for a one-creature army.', starters: ['Herbling', 'Wisp Seer'] },
  Mermaid: { cores: ['guardian', 'life', 'shade', 'phase'], role: 'health', keywords: ['guardian', 'heal', 'mania', 'defense', 'shell', 'adjacent'], theme: 'Guardians, healing and Mania attrition.', starters: ['Benthic Guardian', 'Pearlescent Denizen'] },
  Mesmerist: { cores: ['shade', 'occult', 'chain', 'guardian'], role: 'debuff', keywords: ['sleep', 'sleeping', 'buff', 'debuff', 'mind', 'enemy', 'spell'], theme: 'Sleep and control magic that turns enemies against themselves.', starters: ['Marionette Hypnotist', 'War Automaton'] },
  Mime: { cores: ['occult', 'shade', 'phase', 'animatus'], role: 'hybrid', keywords: ['copy', 'casts', 'spell', 'repeats', 'action', 'enemy'], theme: 'Copy enemy actions and repeat the best ones.', starters: ['Plated Warhog', 'Vicious Wolpertinger'] },
  Paladin: { cores: ['guardian', 'life', 'phase', 'diabolic'], role: 'defense', keywords: ['defense', 'health', 'holy', 'barrier', 'heal', 'damage'], theme: 'Unkillable holy knight; Defense and recovery.', starters: ['Blood Crusader', 'Unicorn Vivifier'] },
  Purgatorian: { cores: ['diabolic', 'animatus', 'occult', 'shade'], role: 'minions', keywords: ['death', 'resurrect', 'dead', 'dies', 'die', 'corpse', 'on-death'], theme: 'Death loops: let allies fall and trigger on-death effects.', starters: ['Crazed Leper', 'Maniac Huntsman'] },
  Royal: { cores: ['gods', 'phase', 'diabolic', 'life'], role: 'hybrid', keywords: ['anointment', 'perk', 'relic', 'artifact', 'stat'], theme: 'Custom specialization: cherry-pick the strongest perks as up to 20 Anointments.', starters: ['Legion', 'Nguruvilu'], note: 'Royal has no perks of its own. Play Royal Mode to start with it; otherwise unlock every other specialization first.' },
  'Rune Knight': { cores: ['phase', 'brownie', 'fire', 'chain'], role: 'attack', keywords: ['rune', 'attack', 'stat', 'spell', 'enchant', 'on-attack'], theme: 'Stack one huge stat and spam Rune spells.', starters: ['Bound Cerberus', 'Aspect of Change'] },
  Shadowbringer: { cores: ['diabolic', 'life', 'shade', 'occult'], role: 'spell', keywords: ['blighted', 'heal', 'enemy', 'damage', 'recover'], theme: 'Turn healing into Blighted damage.', starters: ['Leper Blightbringer', 'Mite Interloper'] },
  Siegemaster: { cores: ['guardian', 'phase', 'animatus', 'fire'], role: 'defense', keywords: ['defense', 'bomb', 'artifact', 'guardian', 'health', 'damage'], theme: 'Stack Defense; bombs and Defense-scaling damage.', starters: ['Bastion', 'Chaos Guard'] },
  Spellweaver: { cores: ['chain', 'occult', 'gods', 'shade'], role: 'spell', keywords: ['spell', 'class', 'gem', 'infusion', 'cast', 'charge'], theme: 'Cast every class; Colorwave and Infusion payoffs.', starters: ['Crystaldune Gemling', 'Vampiric Wolpertinger'] },
  Toxicologist: { cores: ['herbling', 'diabolic', 'shade', 'fire'], role: 'attack', keywords: ['poison', 'poisoned', 'blight', 'blighted', 'toxin', 'attack', 'enemy'], theme: 'Poison and Blight stacking with high Attack.', starters: ['Cancerous Smog', 'Spitting Arachnalisk'] },
  Tribalist: { cores: ['diabolic', 'life', 'fire', 'phase'], role: 'race', keywords: ['race', 'tribe', 'ally', 'allies', 'same', 'stat'], theme: 'Stack one race and share stats through tribal synergy.', starters: ['Moon Hunter', 'Light Hunter'] },
  Trickster: { cores: ['occult', 'brownie', 'fire', 'shade'], role: 'hybrid', keywords: ['random', 'luck', 'chance', 'dodge', 'trick', 'attack'], theme: 'Chaos, luck and random-effect payoffs.', starters: ['Wicked Carver', 'Nix Scoundrel'] },
  Windrunner: { cores: ['brownie', 'shade', 'phase', 'chain'], role: 'attack', keywords: ['speed', 'timeline', 'fast', 'dodge', 'turn'], theme: 'Speed stacking and timeline manipulation.', starters: ['Electropod Ant', 'Electropod Fly'] },
  Deprived: { cores: ['fire', 'life', 'diabolic', 'brownie'], role: 'attack', keywords: ['nothing', 'creature', 'attack', 'health', 'damage'], theme: 'Challenge run: no Fused traits, no Avatars and no Relic effects — pure creature power.', starters: ['Chocolate Paragon', 'Dryad Seductress'], note: 'Deprived ignores Fused traits and Relic effects and cannot use Avatars. These presets leave fusions and Relics empty on purpose.' },
  Pariah: { cores: ['brownie', 'life', 'fire', 'guardian'], role: 'attack', keywords: ['three', 'creature', 'attack', 'damage', 'health'], theme: 'Challenge run: only 3 creatures, so each slot is a self-sufficient monster.', starters: ['Skeleton Sniper', 'Haunted Golem'], note: 'Pariah limits the party to 3 creatures. Slots 4–6 stay empty on purpose.' },
};

/* --------------------------------------------------------------------------
   Component tables
   -------------------------------------------------------------------------- */
const ARTIFACT_TRAITS = [
  "Katarina's Return", 'Everglow', 'Embolden', 'Internal Struggle', 'Outcast No Longer', 'Stoke', 'Surprise!', 'Supersonic', 'Lifebinder', 'Reinvigoration',
];

const CLASS_SPELLS: Record<string, { damage: string[]; utility: string[] }> = {
  Chaos: { damage: ['Apocalypse', 'Firestorm', 'Chaos Bolt', 'Volatile Strike', 'Raze', 'Demonwrath'], utility: ['Clayman', 'Volatile Strike'] },
  Death: { damage: ['Rapture', 'Blood Moon', 'Finger of Death', 'Blood Burst', 'Dreadblade', 'Evil Eye'], utility: ['Bone Armor', 'Dying Wish'] },
  Life: { damage: ['Stellar Flare', 'False Beliefs', 'Holy Blast', 'Fist of Heavens', 'Phoenix Burst'], utility: ['Major Healing', 'Resurrection', 'Life Orb', 'Healing', 'Minor Resurrection'] },
  Nature: { damage: ['Chain Lightning', 'Shellbust', 'Avalanche', 'Earthquake', 'Explosive Arrow', 'Glacier'], utility: ['Gift of the Wild', 'Abundance', 'Evolution', 'Herd Immunity'] },
  Sorcery: { damage: ['Laser Beam', 'Prismatic Channeling', 'Frost Hammer', 'Powered Blast', 'Dream Stomp'], utility: ['Greater Dispel', 'Recharge', 'Astral Dimension', 'Timewalk', 'Haste', 'Summon Animated Gem', 'Wormhole'] },
};

const GEM_PROPS: Record<SlotRole, string[]> = {
  carry: ['INCREASEDDAMAGE', 'CASTSTWICE', 'DEFENSEPENETRATION'],
  caster: ['INCREASEDDAMAGE', 'CASTSTWICE', 'STATPOTENCY'],
  tank: ['DURATION', 'MORECHARGES', 'INCREASEDHEALING'],
  support: ['INCREASEDHEALING', 'CASTSTWICE', 'SHARED'],
  hybrid: ['INCREASEDDAMAGE', 'INCREASEDHEALING', 'MORECHARGES'],
};

/** Gem property key that makes a gem count as the given creature class. */
const SWAP_PROP_FOR_CLASS: Record<string, string> = {
  Chaos: 'SWAPCHAOS', Death: 'SWAPDEATH', Life: 'SWAPLIFE', Nature: 'SWAPNATURE', Sorcery: 'SWAPSORCERY',
};

const ROLE_TRICKS: Record<SlotRole, [string, string]> = {
  carry: ['ATTACKDAMAGE', 'CRITICALCHANCE'],
  caster: ['SPELLPOTENCY', 'DAMAGEREDUCTION'],
  tank: ['DAMAGEREDUCTION', 'DODGECHANCE'],
  support: ['SPELLGEMSLOTS', 'DAMAGEREDUCTION'],
  hybrid: ['ATTACKDAMAGE', 'DAMAGEREDUCTION'],
};

const ROLE_ARTIFACT: Record<SlotRole, string> = { carry: 'sword', caster: 'staff', tank: 'shield', support: 'helmet', hybrid: 'boots' };

const ATTACK_STATS = ['ATTACK', 'ATTACKSPEED', 'HEALTHATTACK'];
const SPELL_STATS = ['INTELLIGENCE', 'INTELLIGENCESPEED', 'HEALTHINTELLIGENCE'];
const TANK_STATS = ['HEALTH', 'DEFENSE', 'HEALTHDEFENSE'];
const SUPPORT_STATS = ['HEALTH', 'INTELLIGENCE', 'HEALTHINTELLIGENCE'];
const HYBRID_STATS = ['ATTACK', 'INTELLIGENCE', 'HEALTH'];

const RELIC_STATS: Record<SlotRole, string[]> = {
  carry: ['Attack', 'Speed'],
  caster: ['Intelligence', 'Speed'],
  tank: ['Defense', 'Health'],
  support: ['Health', 'Intelligence', 'Defense'],
  hybrid: ['Attack', 'Intelligence', 'Health', 'Speed', 'Defense'],
};

const ANOINTMENTS_BY_ROLE: Record<SpecRole, string[]> = {
  attack: ['Ascendant', 'Elbow Grease', 'Shining Force', 'Last Stand', 'Singleton'],
  spell: ['Hand of the Magi', 'Expanded Mind', 'Echo', 'Spell Power', 'Incantation'],
  defense: ['Last Stand', 'Shining Force', 'Ascendant', 'Singleton', 'Elbow Grease'],
  health: ['Ascendant', 'Overheal', 'High Tide', 'Shining Force', 'Last Stand'],
  minions: ['Summon Belphegor', 'Incantation', 'Ascendant', 'Hand of the Magi', 'Expanded Mind'],
  debuff: ['Firestarter', 'Nightstalker', 'Arrogance Is Confidence', 'Ascendant', 'Singleton'],
  race: ['We Are Pack', 'Union', 'Hybridization', 'Elbow Grease', 'Ascendant'],
  hybrid: ['Ascendant', 'Hand of the Magi', 'Elbow Grease', 'We Are Pack', 'Singleton'],
};

const ENDGAME_ANOINTMENT_POOL = [
  'Ascendant', 'Hand of the Magi', 'Elbow Grease', 'Singleton', 'Shining Force', 'Last Stand', 'Echo', 'Efficiency', 'Expanded Mind',
  'Spell Power', 'Incantation', 'We Are Pack', 'Union', 'Hybridization', 'Overheal', 'High Tide', 'Anger Management', 'Arrogance Is Confidence',
  'Firestarter', 'Kindle the Flame', 'Summon Belphegor', 'Multitheism', 'Nightstalker', 'Army of Gods', 'Lucidity', 'Unity',
  'Crosswinds', 'Retention', 'Voracity', 'Miracle', 'Brimstone',
];

const BOSS_ANOINTMENTS = ['Last Stand', 'Ascendant', 'Shining Force', 'Singleton', 'Elbow Grease', 'Hand of the Magi'];

// Creatures reachable in the opening ~20 Realm Depths (wiki Realm Depth data), used for leveling presets.
const EARLY_POOL = [
  'Unicorn Vivifier', 'Dread Hound', 'Terror Wight', 'Lich Shadowcaster', 'Calumnier Fop', 'Maniac Mutant',
  'Wicked Carver', 'Dusk Ossein', 'Abyssal Spectre', 'Phase Knight', 'Phase Spellblade', 'Raven Acolyte',
  'Djinn Dreamweaver', 'Volcanic Efreet', 'Ashmouth Cerberus', 'Crypt Bat',
];

/* --------------------------------------------------------------------------
   Lookup context
   -------------------------------------------------------------------------- */
const nk = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

interface PresetCtx {
  data: AppData;
  index: DataIndexes;
  traitsByName: Map<string, Trait>;
  perksByName: Map<string, Perk>;
  relicsByName: Map<string, Relic>;
  modsByKey: Map<string, ArtifactMod>;
  propsByKey: Map<string, { id: string }>;
}

function makeCtx(data: AppData, index: DataIndexes): PresetCtx {
  const traitsByName = new Map<string, Trait>();
  for (const t of data.traits) if (!traitsByName.has(nk(t.name))) traitsByName.set(nk(t.name), t);
  const perksByName = new Map<string, Perk>();
  for (const p of data.perks) if (!perksByName.has(nk(p.name))) perksByName.set(nk(p.name), p);
  const relicsByName = new Map<string, Relic>();
  for (const r of data.relics) if (!relicsByName.has(nk(r.name))) relicsByName.set(nk(r.name), r);
  const modsByKey = new Map<string, ArtifactMod>();
  for (const m of data.artifactMods) modsByKey.set(m.key, m);
  const propsByKey = new Map<string, { id: string }>();
  for (const p of data.gemProps) propsByKey.set(p.key, p);
  return { data, index, traitsByName, perksByName, relicsByName, modsByKey, propsByKey };
}

const creatureOf = (ctx: PresetCtx, name: string): Creature | null => ctx.index.creatureByName.get(nk(name)) ?? null;
const traitOf = (ctx: PresetCtx, name: string): Trait | null => ctx.traitsByName.get(nk(name)) ?? null;
const spellOf = (ctx: PresetCtx, name: string): Spell | null => ctx.index.spellByName.get(nk(name)) ?? null;
const relicOf = (ctx: PresetCtx, name: string): Relic | null => ctx.relicsByName.get(nk(name)) ?? null;
const modOf = (ctx: PresetCtx, key: string): ArtifactMod | null => ctx.modsByKey.get(key) ?? null;
const propOf = (ctx: PresetCtx, key: string) => ctx.propsByKey.get(key)?.id ?? null;

function pickPerk(ctx: PresetCtx, name: string, specName?: string, anointOnly = false): Perk | null {
  const matches = ctx.data.perks.filter((p) => nk(p.name) === nk(name) && (!specName || p.specName === specName));
  if (anointOnly) return matches.find((p) => p.anointmentEligible) ?? null;
  return matches[0] ?? null;
}

function scorePerk(p: Perk, keywords: string[]): number {
  const hay = `${p.name} ${p.text}`.toLowerCase();
  let score = 0;
  for (const k of keywords) if (hay.includes(k)) score += 3;
  if (p.ranks === 1) score += 2;
  score += Math.min(5, p.costPerRank / 40);
  if (/maximum bonus|per rank/i.test(p.text)) score += 0.5;
  return score;
}

/** Anointments a community core needs to function (or that define it). */
function coreRequiredAnointments(core: CoreDef | null): string[] {
  if (!core) return [];
  switch (core.id) {
    case 'phase':
    case 'diabolic':
    case 'brownie':
    case 'chain':
      return ['We Are Pack'];
    case 'shade':
      return ['Nightstalker'];
    case 'guardian':
      return ['Anger Management'];
    case 'herbling':
      return ['Summon Belphegor', 'Anger Management'];
    case 'gods':
      return ['Army of Gods'];
    default:
      return [];
  }
}

interface PlanPerkOpts {
  keywords: string[];
  ascension: boolean;
  zenith: boolean;
  /** Royal only: buy Master of All / Highborn only when the build actually equips Anointments. */
  royalAnoints?: boolean;
  /** Perks the active spec must buy itself (core needs their effect and Anointments cannot use own-spec perks). */
  forcePerkNames?: string[];
}

/** Allocate a specialization's own perks up to a point budget. */
function planPerks(ctx: PresetCtx, spec: Spec, budget: number, opts: PlanPerkOpts): Record<string, number> {
  const ranks: Record<string, number> = {};
  const specPerks = ctx.data.perks.filter((p) => p.specName === spec.name);
  if (spec.name === 'Royal') {
    if (!opts.royalAnoints) return ranks;
    const master = pickPerk(ctx, 'Master of All', 'Royal');
    const highborn = pickPerk(ctx, 'Highborn', 'Royal');
    // Master of All (1500) is the standard Royal capstone (+10 Anointments); Highborn is the Ascension perk and only comes with Ascended builds.
    if (master) ranks[master.id] = 1;
    if (opts.zenith && highborn) ranks[highborn.id] = 1;
    return ranks;
  }
  const candidates = specPerks
    .filter((p) => !p.ascension)
    .map((p) => ({ p, score: scorePerk(p, opts.keywords) }))
    .sort((a, b) => b.score - a.score || a.p.costPerRank - b.p.costPerRank || a.p.name.localeCompare(b.p.name));
  let left = budget;
  for (const { p } of candidates) {
    if (p.costPerRank <= 0) continue;
    if (left < p.costPerRank) continue;
    const maxAffordable = Math.min(p.ranks, Math.floor(left / p.costPerRank));
    if (maxAffordable <= 0) continue;
    // Big single-rank perks are bought whole; scaling perks buy as many ranks as fit (at least 1).
    const buy = p.ranks === 1 ? 1 : maxAffordable;
    ranks[p.id] = buy;
    left -= buy * p.costPerRank;
    if (left < 15) break;
  }
  // The ascension perk is always worth its 1 point in Ascended builds.
  if (opts.ascension) {
    const asc = specPerks.find((p) => p.ascension);
    if (asc && opts.zenith && asc.costPerRank <= left) ranks[asc.id] = 1;
  }
  // Core-required perks owned by this specialization (We Are Pack on Tribalist, Nightstalker on Trickster, Army of Gods on Fanatic...).
  for (const name of opts.forcePerkNames ?? []) {
    const p = pickPerk(ctx, name, spec.name);
    if (p) ranks[p.id] = p.ranks;
  }
  return ranks;
}

function pickAnointments(ctx: PresetCtx, spec: Spec, profile: SpecProfile, core: CoreDef | null, count: number, mode: 'role' | 'boss' | 'pool' | 'avatar'): string[] {
  if (count <= 0) return [];
  const out: string[] = [];
  const add = (name: string) => {
    if (out.length >= count) return;
    const p = pickPerk(ctx, name, undefined, true);
    if (!p) return;
    if (p.specName === spec.name) return;
    if (out.includes(p.id)) return;
    out.push(p.id);
  };
  const addAnyFromPool = () => {
    for (const name of ENDGAME_ANOINTMENT_POOL) add(name);
  };
  // Core-defining Anointments always come first so the role priority list cannot crowd them out.
  for (const name of coreRequiredAnointments(core)) add(name);
  if (mode === 'boss') {
    for (const name of BOSS_ANOINTMENTS) add(name);
    addAnyFromPool();
    return out.slice(0, count);
  }
  if (mode === 'avatar') {
    addAnyFromPool();
    return out.slice(0, count);
  }
  for (const name of ANOINTMENTS_BY_ROLE[profile.role]) add(name);
  if (mode === 'pool') addAnyFromPool();
  addAnyFromPool();
  return out.slice(0, count);
}

function chooseRelicForRole(ctx: PresetCtx, role: SlotRole, used: Set<string>, offset: number): Relic | null {
  const want = RELIC_STATS[role];
  const all = ctx.data.relics;
  for (let i = 0; i < all.length; i += 1) {
    const relic = all[(i + offset) % all.length];
    if (used.has(relic.id)) continue;
    if (want.includes(relic.statBonus)) {
      used.add(relic.id);
      return relic;
    }
  }
  for (const relic of all) {
    if (!used.has(relic.id)) { used.add(relic.id); return relic; }
  }
  return null;
}

function classSpellList(ctx: PresetCtx, klass: string, role: SlotRole, total: number): Spell[] {
  const table = CLASS_SPELLS[klass] ?? CLASS_SPELLS.Chaos;
  const dmg = table.damage.map((n) => spellOf(ctx, n)).filter((s): s is Spell => !!s && s.klass === klass);
  const util = table.utility.map((n) => spellOf(ctx, n)).filter((s): s is Spell => !!s && s.klass === klass);
  const order: Record<SlotRole, number[]> = {
    // Even indices = damage table, odd indices = utility table.
    carry: [0, 2, 1, 4, 3, 6, 5, 8],
    caster: [0, 2, 4, 1, 6, 3, 8, 5],
    tank: [1, 3, 0, 5, 2, 7, 4, 9],
    support: [1, 3, 5, 0, 7, 2, 9, 4],
    hybrid: [0, 1, 2, 3, 4, 5, 6, 7],
  };
  const seq: Spell[] = [];
  for (const idx of order[role]) {
    const spell = idx % 2 === 0 ? dmg[idx / 2] : util[(idx - 1) / 2];
    if (spell && !seq.some((s) => s.id === spell.id)) seq.push(spell);
    if (seq.length >= total) break;
  }
  // Fallback: any spell of the class.
  if (seq.length < total) {
    for (const s of ctx.data.spells) {
      if (s.klass === klass && !seq.some((x) => x.id === s.id)) seq.push(s);
      if (seq.length >= total) break;
    }
  }
  return seq;
}

function buildGems(ctx: PresetCtx, klass: string, role: SlotRole, tier: number, count: number, explicit: Spell[] = []): GemPlan[] {
  let spells = explicit.slice(0, count);
  if (spells.length < count) {
    const extra = classSpellList(ctx, klass, role, count + spells.length).filter((s) => !spells.some((x) => x.id === s.id));
    spells = [...spells, ...extra].slice(0, count);
  }
  const propKeys = GEM_PROPS[role];
  const openProps = propSlotsForTier(tier);
  return Array.from({ length: count }, (_, i) => {
    const keys = [...propKeys];
    const spell = spells[i];
    // Off-class gems in an explicit community loadout get a Class Swap property so the gem counts as the creature's class.
    const swapKey = SWAP_PROP_FOR_CLASS[klass];
    if (spell && swapKey && spell.klass !== klass && openProps > 0 && !keys.slice(0, openProps).includes(swapKey)) {
      keys[Math.min(openProps, keys.length) - 1] = swapKey;
    }
    return {
      spellId: spell?.id ?? null,
      tier,
      propertyIds: [0, 1, 2].map((pi) => (pi < openProps ? propOf(ctx, keys[pi]) : null)),
    };
  });
}

function statsForRole(ctx: PresetCtx, role: SlotRole, specRole: SpecRole): (string | null)[] {
  const statKeys = role === 'carry'
    ? (specRole === 'spell' || specRole === 'health' || specRole === 'debuff' ? SPELL_STATS : ATTACK_STATS)
    : role === 'caster' ? SPELL_STATS
      : role === 'tank' ? TANK_STATS
        : role === 'support' ? SUPPORT_STATS
          : (specRole === 'spell' ? SPELL_STATS : HYBRID_STATS);
  return statKeys.map((k) => modOf(ctx, k)?.id ?? null);
}

/* --------------------------------------------------------------------------
   Slot builder
   -------------------------------------------------------------------------- */
interface StageSpec {
  tier: number;
  extraUpgrade: boolean;
  nether: boolean;
  traitSlot: boolean;
}

interface SlotBuildOptions {
  ctx: PresetCtx;
  spec: Spec;
  profile: SpecProfile;
  creatureName: string;
  fusionName?: string;
  role: SlotRole;
  artifactType?: string;
  artifactTrait?: string;
  /** Core slot definition, for per-slot overrides (artifact spell, fixed gems). */
  slotDef?: CoreSlotDef;
  stage: StageSpec;
  variant: 'fresh' | 'campaign' | 'midgame' | 'endgame';
  slotIndex: number;
  specSeed: number;
  /** Non-stacking traits already placed in earlier slots of this party; auto-picked traits avoid them. */
  blockedTraits: Set<string>;
}

function buildSlot(o: SlotBuildOptions): PartySlot {
  const { ctx, spec, profile, stage, role, variant, slotIndex, specSeed } = o;
  const creature = creatureOf(ctx, o.creatureName);
  if (!creature) throw new Error(`Preset creature not found: ${o.creatureName}`);
  const isDeprived = spec.name === 'Deprived';
  const fusion = !isDeprived && o.fusionName ? creatureOf(ctx, o.fusionName) : null;
  if (!isDeprived && o.fusionName && !fusion) throw new Error(`Preset fusion not found: ${o.fusionName}`);

  const effectiveClass = (fusion?.klass || creature.klass || 'Chaos') as string;
  const slot = createEmptySlot(0);
  slot.id = `pslot-${spec.id}-${slotIndex}`;
  slot.creatureId = creature.id;
  slot.fusionId = fusion?.id ?? null;

  const innateTrait = ctx.index.traitById.get(creature.traitId ?? '') ?? null;
  const fusedTrait = fusion ? ctx.index.traitById.get(fusion.traitId ?? '') ?? null : null;
  const usedTraitIds = new Set<string>([innateTrait?.id ?? '', fusedTrait?.id ?? ''].filter(Boolean));

  // --- Artifact ---
  const art = makeEmptyArtifact();
  art.typeId = ctx.index.artifactTypeById.has(o.artifactType ?? '') ? (o.artifactType as string) : (ROLE_ARTIFACT[role] ?? 'sword');
  art.tier = stage.tier;
  art.extraUpgrade = stage.extraUpgrade;
  const statIds = statsForRole(ctx, role, profile.role);
  const statCount = stage.tier >= 35 ? 3 : stage.tier >= 10 ? 2 : stage.tier >= 3 ? 1 : 0;
  art.statSlots = [0, 1, 2].map((i) => (i < statCount ? statIds[i] ?? null : null));
  const tricks = ROLE_TRICKS[role];
  const trickCount = stage.tier >= 25 ? 2 : stage.tier >= 5 ? 1 : 0;
  art.trickSlots = [0, 1].map((i) => (i < trickCount ? modOf(ctx, tricks[i])?.id ?? null : null));
  if (stage.tier >= 50) {
    const explicitSpell = o.slotDef?.artifactSpell ? spellOf(ctx, o.slotDef.artifactSpell) : null;
    const spellList = classSpellList(ctx, effectiveClass, role, 4);
    art.spellSlotId = explicitSpell?.id ?? spellList[2]?.id ?? spellList[0]?.id ?? null;
  }
  slot.artifact = art;

  // --- Artifact trait ---
  if (stage.traitSlot) {
    const explicit = o.artifactTrait ? traitOf(ctx, o.artifactTrait) : null;
    const allowed = (t: Trait | null): t is Trait => !!t && !usedTraitIds.has(t.id) && (t === explicit || !(t.doesNotStack && o.blockedTraits.has(t.id)));
    let trait: Trait | null = explicit && allowed(explicit) ? explicit : null;
    if (!trait) {
      const wanted = traitOf(ctx, ARTIFACT_TRAITS[(specSeed + slotIndex * 3) % ARTIFACT_TRAITS.length]);
      if (wanted && allowed(wanted)) trait = wanted;
    }
    if (!trait) {
      for (const name of ARTIFACT_TRAITS) {
        const t = traitOf(ctx, name);
        if (t && allowed(t)) { trait = t; break; }
      }
    }
    if (trait) { slot.artifactTraitId = trait.id; usedTraitIds.add(trait.id); }
  }

  // --- Nether blueprint (random in game; planner records target rolls) ---
  const nether = makeEmptyNether();
  if (stage.nether) {
    nether.enabled = true;
    nether.rarity = 200;
    const pool = ARTIFACT_TRAITS
      .map((n) => traitOf(ctx, n))
      .filter((t): t is Trait => !!t && !usedTraitIds.has(t.id) && !(t.doesNotStack && o.blockedTraits.has(t.id)));
    const pickAt = (offset: number) => (pool.length ? pool[(specSeed + slotIndex + offset) % pool.length] : null);
    const n1 = pickAt(0);
    const n2raw = pickAt(2);
    const n2 = n2raw && n2raw.id !== n1?.id ? n2raw : pool.find((t) => t.id !== n1?.id) ?? null;
    nether.traitIds = [n1?.id ?? null, n2?.id ?? null, null];
    if (n1) usedTraitIds.add(n1.id);
    if (n2) usedTraitIds.add(n2.id);
    const spells = classSpellList(ctx, effectiveClass, role, 3);
    nether.spellIds = [spells[0]?.id ?? null, null, null];
    nether.extraGemSlots = role === 'carry' || role === 'caster' || role === 'hybrid' ? 1 : 0;
    nether.note = 'Target Nether Stone roll — random in game. Trait, spell and extra gem slot are goals to chase.';
  }
  slot.nether = nether;
  slot.gems = [];

  // --- Spell gems: 3 base + Spell Gem Slots tricks + Nether extra slots ---
  const totalGems = gemSlotCount(slot, ctx.data, ctx.index);
  const gemTier = variant === 'fresh' ? 5 : variant === 'campaign' ? 10 : 15;
  const explicitGems = (o.slotDef?.gems ?? []).map((n) => spellOf(ctx, n)).filter((s): s is Spell => !!s);
  slot.gems = buildGems(ctx, effectiveClass, role, gemTier, totalGems, explicitGems);

  // Register this slot's non-stacking traits so later slots do not auto-pick duplicates.
  for (const tid of usedTraitIds) {
    const t = ctx.index.traitById.get(tid);
    if (t?.doesNotStack) o.blockedTraits.add(tid);
  }

  // Notes
  const roleText: Record<SlotRole, string> = {
    carry: 'Damage carry', caster: 'Spell carry', tank: 'Tank / frontline', support: 'Support / healer', hybrid: 'Flexible damage',
  };
  slot.notes = `${roleText[role]}${fusion ? ` · fused with ${fusion.name} (${fusion.klass} class, gains ${fusedTrait?.name ?? fusion.traitName})` : ''}.`;
  return slot;
}

/* --------------------------------------------------------------------------
   Build presets per specialization
   -------------------------------------------------------------------------- */
interface BuildConfig {
  suffix: string;
  stage: PresetStage;
  roleLabel: string;
  variant: 'fresh' | 'campaign' | 'midgame' | 'endgame';
  coreId: string | null; // null = leveling pool
  budget: number;
  tier: number;
  extraUpgrade: boolean;
  nether: boolean;
  traitSlot: boolean;
  relicCount: number;
  relicRank: number;
  anointMode: 'none' | 'role' | 'boss' | 'pool' | 'avatar';
  anointCount: number;
  cardCount: number;
  cardTier: number;
  guildRank: number;
  ascension: boolean;
  zenith: boolean;
  ascensionAllSpecs?: boolean;
  tags: string[];
  depthKind: PresetDepthKind;
  pathOrder: number;
}

const STAGE_CONF: Record<string, StageSpec> = {
  fresh: { tier: 5, extraUpgrade: false, nether: false, traitSlot: false },
  campaign: { tier: 15, extraUpgrade: false, nether: false, traitSlot: true },
  midgame: { tier: 35, extraUpgrade: false, nether: false, traitSlot: true },
  endgame: { tier: 50, extraUpgrade: true, nether: true, traitSlot: true },
};

function configsFor(spec: Spec, profile: SpecProfile): BuildConfig[] {
  const [c0, c1, c2, c3] = profile.cores;
  const n0 = CORE_BY_ID.get(c0)?.name ?? c0;
  const n1 = CORE_BY_ID.get(c1)?.name ?? c1;
  const n2 = CORE_BY_ID.get(c2)?.name ?? c2;
  // Boss Slayer should not borrow the Gods/Avatar core (it has no Army of Gods anointment budget); fall back to core 3.
  const bossCore = c3 === 'gods' ? c2 : c3;
  const n3 = CORE_BY_ID.get(bossCore)?.name ?? bossCore;
  const raw: Array<Omit<BuildConfig, 'depthKind' | 'pathOrder'>> = [
    {
      suffix: 'Story Start', stage: 'leveling', roleLabel: 'Leveling · Story', variant: 'fresh', coreId: null, budget: 120,
      tier: 5, extraUpgrade: false, nether: false, traitSlot: false, relicCount: 0, relicRank: 0, anointMode: 'none', anointCount: 0,
      cardCount: 0, cardTier: 0, guildRank: 0, ascension: false, zenith: false, tags: ['leveling', 'story', 'no guild systems'],
    },
    {
      suffix: 'Campaign Carry', stage: 'leveling', roleLabel: 'Leveling · Campaign', variant: 'campaign', coreId: null, budget: 320,
      tier: 15, extraUpgrade: false, nether: false, traitSlot: true, relicCount: 0, relicRank: 0, anointMode: 'none', anointCount: 0,
      cardCount: 0, cardTier: 0, guildRank: 0, ascension: false, zenith: false, tags: ['leveling', 'campaign', 'no guild systems'],
    },
    {
      suffix: `Post-Story Push · ${n0}`, stage: 'midgame', roleLabel: 'Midgame · Post-story', variant: 'midgame', coreId: c0, budget: 700,
      tier: 35, extraUpgrade: false, nether: false, traitSlot: true, relicCount: 3, relicRank: 30, anointMode: 'none', anointCount: 0,
      cardCount: 1, cardTier: 1, guildRank: 0, ascension: false, zenith: false, tags: ['midgame', 'post-story', 'no anointments'],
    },
    {
      suffix: `Endgame · ${n0}`, stage: 'endgame', roleLabel: 'Endgame · Core', variant: 'endgame', coreId: c0, budget: 1500,
      tier: 50, extraUpgrade: true, nether: true, traitSlot: true, relicCount: 6, relicRank: 100, anointMode: 'role', anointCount: 5,
      cardCount: 2, cardTier: 2, guildRank: 30, ascension: false, zenith: false, tags: ['endgame', 'core', 'anointments', 'nether'],
    },
    {
      suffix: `Endgame · ${n1}`, stage: 'endgame', roleLabel: 'Endgame · Alternative', variant: 'endgame', coreId: c1, budget: 1500,
      tier: 50, extraUpgrade: true, nether: true, traitSlot: true, relicCount: 6, relicRank: 100, anointMode: 'role', anointCount: 5,
      cardCount: 2, cardTier: 2, guildRank: 30, ascension: false, zenith: false, tags: ['endgame', 'alternative', 'anointments', 'nether'],
    },
    {
      suffix: `Endgame · ${n2}`, stage: 'endgame', roleLabel: 'Endgame · Alternative', variant: 'endgame', coreId: c2, budget: 1500,
      tier: 50, extraUpgrade: true, nether: true, traitSlot: true, relicCount: 6, relicRank: 100, anointMode: 'role', anointCount: 5,
      cardCount: 2, cardTier: 2, guildRank: 30, ascension: false, zenith: false, tags: ['endgame', 'alternative', 'anointments', 'nether'],
    },
    {
      suffix: 'Avatar Ascendant', stage: 'endgame', roleLabel: 'Endgame · Gods & Godspawn', variant: 'endgame', coreId: 'gods', budget: 1600,
      tier: 50, extraUpgrade: true, nether: true, traitSlot: true, relicCount: 6, relicRank: 100, anointMode: 'avatar', anointCount: 5,
      cardCount: 2, cardTier: 2, guildRank: 30, ascension: false, zenith: false, tags: ['endgame', 'avatars', 'godspawn', 'anointments'],
    },
    {
      suffix: `Boss Slayer · ${n3}`, stage: 'endgame', roleLabel: 'Endgame · Boss killer', variant: 'endgame', coreId: bossCore, budget: 1700,
      tier: 50, extraUpgrade: true, nether: true, traitSlot: true, relicCount: 6, relicRank: 100, anointMode: 'boss', anointCount: 5,
      cardCount: 2, cardTier: 3, guildRank: 30, ascension: false, zenith: false, tags: ['endgame', 'boss killer', 'anointments', 'nether'],
    },
    {
      suffix: 'Ascended Zenith', stage: 'endgame', roleLabel: 'Endgame · Ascended', variant: 'endgame', coreId: c0, budget: 2400,
      tier: 50, extraUpgrade: true, nether: true, traitSlot: true, relicCount: 6, relicRank: 100, anointMode: 'role', anointCount: 5,
      cardCount: 3, cardTier: 3, guildRank: 50, ascension: true, zenith: true, ascensionAllSpecs: spec.name === 'Royal', tags: ['endgame', 'ascended', 'maxed', 'anointments'],
    },
    {
      suffix: `No-Guild Champion · ${n1}`, stage: 'endgame', roleLabel: 'Endgame · No Guilds', variant: 'endgame', coreId: c1, budget: 1500,
      tier: 50, extraUpgrade: true, nether: true, traitSlot: true, relicCount: 6, relicRank: 80, anointMode: 'none', anointCount: 0,
      cardCount: 2, cardTier: 2, guildRank: 0, ascension: false, zenith: false, tags: ['endgame', 'no anointments', 'pre-guilds'],
    },
  ];
  return raw.map((cfg, i) => ({ ...cfg, depthKind: DEPTH_BY_INDEX[i], pathOrder: PATH_BY_INDEX[i] }));
}

function earlyRoster(spec: Spec, profile: SpecProfile, specSeed: number, count: number): string[] {
  const starters = profile.starters.slice(0, Math.min(2, count));
  const out = [...starters];
  let idx = specSeed % EARLY_POOL.length;
  let guard = 0;
  while (out.length < count && guard < EARLY_POOL.length * 2) {
    const name = EARLY_POOL[idx % EARLY_POOL.length];
    if (!out.includes(name)) out.push(name);
    idx += 1;
    guard += 1;
  }
  return out.slice(0, count);
}

function cardSetsForParty(ctx: PresetCtx, slots: PartySlot[], limit: number, tier: number): Record<string, number> {
  const out: Record<string, number> = {};
  const seen = new Set<string>();
  for (const slot of slots) {
    const creature = slot.creatureId ? ctx.index.creatureById.get(slot.creatureId) : null;
    if (!creature) continue;
    const card: CardSet | undefined = ctx.index.cardByName.get(nk(creature.race)) ?? ctx.index.cardByName.get(nk(creature.family));
    if (!card || seen.has(card.id)) continue;
    seen.add(card.id);
    out[card.id] = Math.max(1, Math.min(tier, card.tiers.length));
    if (Object.keys(out).length >= limit) break;
  }
  return out;
}

function guildForParty(ctx: PresetCtx, slots: PartySlot[]): string | null {
  const counts = new Map<string, number>();
  for (const slot of slots) {
    const creature = slot.creatureId ? ctx.index.creatureById.get(slot.creatureId) : null;
    if (!creature?.klass) continue;
    const id = nk(creature.klass);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = -1;
  for (const [id, count] of counts) {
    if (count > bestCount) { best = id; bestCount = count; }
  }
  return best;
}

function createPresetForConfig(spec: Spec, profile: SpecProfile, cfg: BuildConfig, specSeed: number, ctx: PresetCtx): PresetBuild | null {
  const { data } = ctx;
  const isDeprived = spec.name === 'Deprived';
  const isPariah = spec.name === 'Pariah';
  const isRoyal = spec.name === 'Royal';
  const isAntiquarian = spec.name === 'Antiquarian';

  // Which core hosts this config (Deprived cannot use Avatars, so its "Avatar" slot uses core 1 without Gods).
  let coreId = cfg.coreId;
  let suffix = cfg.suffix;
  if (isDeprived && coreId === 'gods') {
    coreId = profile.cores[1];
    suffix = `Ascendant Beasts · ${CORE_BY_ID.get(coreId)?.name ?? coreId}`;
  }
  // Stage-appropriate cores: post-story (RD 65+) cannot use Guild/Avatar cores, and the No-Guild build
  // stays off Guild creatures, Avatar-dependent cores and the Gods core (no Army of Gods without Guilds).
  if (cfg.depthKind === 'poststory' || cfg.depthKind === 'noguild') {
    const cores = profile.cores.map((id) => CORE_BY_ID.get(id)).filter((c): c is CoreDef => !!c);
    const maxDepth = cfg.depthKind === 'poststory' ? 90 : 240;
    const preGuildOk = (c: CoreDef) => !ANOINTMENT_DEPENDENT_CORES.has(c.id) && c.id !== 'occult' && c.id !== 'gods' && c.minDepth <= maxDepth;
    const chosen = cores.find(preGuildOk) ?? CORE_BY_ID.get('fire')!;
    if (chosen.id !== coreId) {
      coreId = chosen.id;
      suffix = `${cfg.depthKind === 'poststory' ? 'Post-Story Push' : 'No-Guild Champion'} · ${chosen.name}`;
    }
  }
  const core = coreId ? CORE_BY_ID.get(coreId) ?? null : null;
  if (coreId && !core) throw new Error(`Preset core not found: ${coreId}`);

  // Realm Depth plan for this preset.
  const depthKind: PresetDepthKind = isDeprived && cfg.depthKind === 'avatar' ? 'endgame' : cfg.depthKind;
  const depthBase = DEPTH_TABLE[depthKind];
  const depth: DepthPlan = { kind: depthKind, ...depthBase, requirements: [...depthBase.requirements] };
  if (isDeprived && cfg.depthKind === 'avatar') {
    depth.when = 'Switch at RD 415+ with Guilds unlocked. Deprived cannot field Avatars, so this variant stays on a non-Avatar core.';
    depth.pushNote = 'Deep-push setup built around Deprived restrictions (no fusions, no Relic effects, no Avatars).';
    depth.requirements = ['Tier-50 Artifacts + Nether forge', 'Relic effects are ignored by Deprived, so Relics stay empty', 'Fused traits are ignored by Deprived, so no fusions are used'];
  }
  // Post-story presets wait for cores whose creatures come online later (e.g. Phase Warriors around RD 90).
  const coreMinDepth = core?.minDepth ?? 65;
  if (depthKind === 'poststory' && coreMinDepth > depth.switchAt) {
    depth.switchAt = coreMinDepth;
    depth.rangeLabel = `RD ${coreMinDepth}–${depth.pushTo ?? 239}`;
    depth.when = `Switch at RD ${coreMinDepth} once ${core?.name ?? 'the core'} is available after the story.`;
  }
  // Fanatic fields 3 Avatars natively, so its Avatar preset starts as soon as the Gate of the Gods content opens.
  if (depthKind === 'avatar' && spec.name === 'Fanatic') {
    depth.switchAt = 240;
    depth.rangeLabel = 'RD 240+';
    depth.when = 'Switch at RD 240–245 once the Gate of the Gods project is done and the three Godspawn Hearts are bought. Fanatic fields all 3 Avatars natively and buys Army of Gods rank 2 as a perk, so the party, gear and perks work before Guilds; the 5 Anointments in this preset only equip once Guilds unlock at RD 415.';
    depth.pushNote = 'God-push setup for Avatar/Godspawn fights and deep realms; finish the gear and add the Anointments at RD 415.';
    depth.requirements = ['Gate of the Gods project at RD 240 (all 35 tier-1 Nether Bosses defeated): 4080, Genaros, Shallan', 'Godspawn Heart projects (Favor 20 + 50 Emblems each): The Lost, Kalasag, Mumu', 'Fanatic fields 3 Avatars natively; other specs need Army of Gods (Guilds, RD 415) to field them', 'Party, gear and perks work at RD 240+; the 5 Guild Anointments in this preset wait for RD 415', 'Tier-50 Artifacts + Nether, Relics on all six'];
  }
  // Royal before Guilds only exists in Royal Mode (normal saves unlock Royal last, after all specs + an Anointment).
  if (isRoyal && (depthKind === 'story' || depthKind === 'campaign' || depthKind === 'poststory' || depthKind === 'noguild')) {
    depth.requirements = [...depth.requirements, 'Royal Mode only before RD 415 — normal saves unlock Royal last'];
  }
  // Antiquarian has no starter creatures: its first two presets are early-Reliquary setups after the project unlocks.
  if (spec.name === 'Antiquarian') {
    if (depthKind === 'story') {
      depth.switchAt = 65; depth.pushTo = 90; depth.rangeLabel = 'RD 65–90';
      depth.when = 'Finish the story first: Antiquarian has no starter creatures. Complete the Reliquary project, awaken at least 10 Relics, unlock the specialization project, then start here.';
      depth.pushNote = 'Early Reliquary setup (tier-5 Artifacts) for learning Antiquarian before the next step.';
      depth.requirements = ['Story complete (RD 64) + Reliquary project complete', 'At least 10 Relics awakened to unlock the Antiquarian project', 'Tier-5 Artifacts, 2 Relics (rank 10) and ~120 perk points', 'Shown pair is a placeholder — use early-Reliquary creatures you own; no Anointments, cards or Guild ranks'];
    } else if (depthKind === 'campaign') {
      depth.switchAt = 90; depth.pushTo = 239; depth.rangeLabel = 'RD 90–239';
      depth.when = 'Switch at RD 90 once Antiquarian is unlocked and your first Relics are ranked.';
      depth.pushNote = 'Pushes the post-story Reliquary grind toward the Gate of the Gods (RD 240).';
      depth.requirements = ['Antiquarian project unlocked (10 Relics awakened)', 'Tier-15 Artifacts (Trait Slot unlocks)', '4 Relics (rank 25) and ~320 perk points; two campaign slots fused', 'No Anointments, cards or Guild ranks'];
    } else if (depthKind === 'poststory') {
      depth.switchAt = 240; depth.pushTo = 414; depth.rangeLabel = 'RD 240–414';
      depth.when = 'Switch at RD 240 when the full Relic engine is online and the Gate of the Gods content is open.';
      depth.pushNote = 'Pushes RD 240–414 with the full core and Relic scaling before Guilds.';
      depth.requirements = ['Antiquarian project unlocked (10 Relics awakened)', 'Full core online (~700 perk points)', 'Tier-35 Artifacts; 3 Relics (rank 30)', 'No Anointments yet (Guilds open at RD 415)'];
    }
  }

  const stage = { tier: cfg.tier, extraUpgrade: cfg.extraUpgrade, nether: cfg.nether, traitSlot: cfg.traitSlot };
  const slots: PartySlot[] = [];
  // Non-stacking traits already used by earlier slots; auto-picked Artifact/Nether traits avoid them party-wide.
  const blockedTraits = new Set<string>();
  if (core) {
    // Pre-seed every non-stacking trait the core brings innately, through fusions or as an explicit Artifact trait,
    // so no earlier slot's automatic Artifact/Nether pick duplicates a later slot's trait.
    for (const cs of core.slots.slice(0, isPariah ? 3 : 6)) {
      const ids = [creatureOf(ctx, cs.creature)?.traitId, isDeprived ? null : (cs.fusion ? creatureOf(ctx, cs.fusion)?.traitId : null), cs.artifactTrait ? traitOf(ctx, cs.artifactTrait)?.id : null];
      for (const tid of ids) if (tid && ctx.index.traitById.get(tid)?.doesNotStack) blockedTraits.add(tid);
    }
  }

  if (core) {
    // Pariah: only 3 creatures. Deprived: strip fusions. Gods core on non-Fanatic specs is fine (Army of Gods is slotted).
    const maxSlots = isPariah ? 3 : 6;
    core.slots.slice(0, maxSlots).forEach((cs, i) => {
      slots.push(buildSlot({
        ctx, spec, profile,
        creatureName: cs.creature,
        fusionName: cs.fusion,
        role: cs.role,
        artifactType: cs.artifactType,
        artifactTrait: cs.artifactTrait,
        slotDef: cs,
        stage, variant: cfg.variant, slotIndex: i, specSeed, blockedTraits,
      }));
    });
  } else {
    // Leveling: starter pair + early pool; campaign fuses two slots.
    const count = isPariah ? 3 : 6;
    const roster = earlyRoster(spec, profile, specSeed, count);
    roster.forEach((name, i) => {
      let fusionName: string | undefined;
      if (cfg.variant === 'campaign' && !isDeprived && i >= 2 && i < 4) {
        // Fuse campaign slots 3 & 4 for an early power spike (gems follow the fusion partner's class).
        const partner = roster[(i + 1) % roster.length];
        if (partner !== name) fusionName = partner;
      }
      const roleCycle: SlotRole[] = profile.role === 'spell' ? ['caster', 'support', 'caster', 'carry', 'support', 'hybrid']
        : profile.role === 'defense' || profile.role === 'health' ? ['tank', 'support', 'carry', 'support', 'caster', 'tank']
          : ['carry', 'tank', 'caster', 'support', 'hybrid', 'carry'];
      slots.push(buildSlot({
        ctx, spec, profile, creatureName: name, fusionName, role: roleCycle[i % roleCycle.length],
        stage, variant: cfg.variant, slotIndex: i, specSeed, blockedTraits,
      }));
    });
  }

  // Fill remaining empty slots (Pariah) with default empty slots (3 blank gems, matching the editor model).
  while (slots.length < 6) {
    const empty = createEmptySlot();
    empty.id = `pslot-${spec.id}-${slots.length}`;
    slots.push(empty);
  }

  // --- Perks & Anointments ---
  // Leveling / midgame / No-Guild variants never equip Anointments (Guilds unlock at RD 415).
  const effectiveAnointMode: 'role' | 'boss' | 'pool' | 'avatar' = cfg.anointMode === 'none' || (isDeprived && cfg.anointMode === 'avatar')
    ? 'role'
    : cfg.anointMode;
  let anointCount = cfg.anointCount;
  if (cfg.anointMode === 'none' || cfg.variant !== 'endgame') anointCount = 0;
  else if (isRoyal) anointCount = cfg.zenith ? 20 : 15; // Master of All (+10); Highborn (+5 with ascensionAllSpecs) only on Ascended Zenith
  // Perks this specialization must buy itself because a core needs their effect (Anointments cannot use own-spec perks).
  const forcePerkNames: string[] = [];
  if (anointCount > 0) {
    for (const name of coreRequiredAnointments(core)) {
      if (pickPerk(ctx, name, spec.name)) forcePerkNames.push(name);
    }
  }
  if (spec.name === 'Fanatic' && core?.id === 'gods') forcePerkNames.push('Army of Gods'); // 3 Avatars natively require rank 2
  const perkRanks = planPerks(ctx, spec, cfg.budget, {
    keywords: profile.keywords, ascension: cfg.ascension, zenith: cfg.zenith,
    royalAnoints: anointCount > 0, forcePerkNames,
  });
  const anointments = anointCount > 0 ? pickAnointments(ctx, spec, profile, core, anointCount, effectiveAnointMode) : [];

  // --- Relics ---
  const relics = [];
  // Antiquarian's first two steps happen after the story, so they can already field Relics (its whole engine).
  const relicCountEff = isAntiquarian && depthKind === 'story' ? 2 : isAntiquarian && depthKind === 'campaign' ? 4 : cfg.relicCount;
  const relicRankEff = isAntiquarian && depthKind === 'story' ? 10 : isAntiquarian && depthKind === 'campaign' ? 25 : cfg.relicRank;
  if (!isDeprived && relicCountEff > 0) {
    const used = new Set<string>();
    const filled = slots.map((s, i) => ({ s, i })).filter(({ s }) => !!s.creatureId);
    const count = Math.min(relicCountEff, filled.length);
    for (let k = 0; k < count; k += 1) {
      const { i } = filled[k];
      const role = core?.slots[i]?.role ?? (k === 0 ? 'carry' : k === 1 ? 'tank' : k === 2 ? 'caster' : k === 3 ? 'support' : k === 4 ? 'hybrid' : 'support');
      const relic = chooseRelicForRole(ctx, role, used, specSeed + k);
      if (!relic) continue;
      relics.push({ id: `prelic-${spec.id}-${k}`, relicId: relic.id, bearer: i, rank: relicRankEff });
    }
  }

  const cardTargets = cfg.cardCount > 0 ? cardSetsForParty(ctx, slots, cfg.cardCount, cfg.cardTier) : {};
  const guildTargets: Record<string, number> = {};
  if (cfg.guildRank > 0) {
    const gid = guildForParty(ctx, slots);
    if (gid) guildTargets[gid] = cfg.guildRank;
  }

  const build = createEmptyBuild(data.meta.snapshot, `${spec.name} — ${suffix}`);
  build.id = `preset-${spec.id.replace(/^spec:/, '')}-${cfg.suffix.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  build.createdAt = '2026-12-19T00:00:00.000Z';
  build.updatedAt = '2026-12-19T00:00:00.000Z';
  build.specializationId = spec.id;
  build.party = slots;
  build.perkRanks = perkRanks;
  build.anointments = anointments;
  build.ascensionAllSpecs = !!cfg.ascensionAllSpecs;
  build.relics = relics;
  build.cardTargets = cardTargets;
  build.guildTargets = guildTargets;

  // --- Notes & metadata ---
  const filledCount = slots.filter((s) => s.creatureId).length;
  const coreText = core
    ? `Core: ${core.name}${core.credit ? ` (${core.credit})` : ''}. ${core.summary}${core.mandatory ? ` Mandatory: ${core.mandatory}` : ''}`
    : `Opening plan: ${profile.theme}`;
  const stageText: Record<BuildConfig['variant'], string> = {
    fresh: isAntiquarian
      ? 'Early-Reliquary opening: Antiquarian has no starter creatures, so the shown pair is a placeholder — bring any early-realm creatures you own. Tier-5 Artifacts, 2 Relics at rank 10 and a small perk budget, with no Anointments, cards or Guild ranks (10 Relics must be awakened at the Reliquary to unlock the specialization).'
      : 'Fresh-save setup: starter creatures plus early-realm creatures, tier-5 Artifacts and a small perk budget. No Relics, Anointments, cards or Guild ranks.',
    campaign: isAntiquarian
      ? 'Early-Reliquary upgrade: tier-15 Artifacts open the Trait Slot, two campaign slots are fused, 4 Relics at rank 25 are equipped and the perk budget grows. Still no Guild-locked systems.'
      : 'Campaign upgrade: tier-15 Artifacts open the Trait Slot, two campaign slots are fused and the perk budget grows. Still no Guild-locked systems.',
    midgame: isAntiquarian
      ? 'Post-story setup (RD 240+): full core, tier-35 Artifacts, three Relics and one card target. Anointments are left off because Guilds unlock at RD 415.'
      : 'Post-story setup (RD 65+): full core, tier-35 Artifacts, three Relics and one card target. Anointments are left off because Guilds unlock at RD 415.',
    endgame: cfg.tags.includes('no anointments')
      ? 'Endgame without Guild systems: tier-50 Artifacts with the Nether forge and maxed perks, but no Anointments or Guild rank so it works before RD 415.'
      : cfg.ascension
        ? 'Maxed Ascended setup: tier-50 Artifacts with the Nether forge, a Relic on every creature, full Anointments, maxed card targets and Guild rank 50. Includes the specialization Ascension perk (requires ascending the spec at the Gate of the Gods).'
        : 'Maxed endgame setup: tier-50 Artifacts with the Nether forge, a Relic on every creature, full Anointments, card targets and a Guild rank 30 target.',
  };
  const noteExtra = profile.note ? ` ${profile.note}` : '';
  const anointText = anointments.length > 0
    ? ` Anointments: ${anointments.map((id) => ctx.index.perkById.get(id)?.name ?? id).join(', ')}.`
    : '';
  build.notes = `Depth ${depth.rangeLabel}: ${depth.when} ${depth.pushNote} ${stageText[cfg.variant]} ${coreText}${noteExtra}${anointText} Generated from the 2.0 snapshot and legal-checked — tune to your drops.`;

  const isDeprivedAvatarVariant = isDeprived && cfg.depthKind === 'avatar';
  const tags = [spec.name, cfg.stage, ...cfg.tags];
  const finalTags = isDeprivedAvatarVariant
    ? [...new Set([...tags.filter((t) => t !== 'avatars' && t !== 'godspawn'), 'no avatars'])]
    : tags;
  const summary = core
    ? core.summary
    : isAntiquarian
      ? `${profile.theme} ${cfg.variant === 'fresh' ? 'Early-Reliquary opening' : 'Early-Reliquary upgrade'} plan with ${filledCount} placeholder creatures.`
      : `${profile.theme} Starter-friendly ${cfg.variant === 'fresh' ? 'opening' : 'campaign'} setup with ${filledCount} creatures.`;

  return {
    id: build.id,
    name: build.name,
    specId: spec.id,
    specName: spec.name,
    stage: cfg.stage,
    role: isDeprivedAvatarVariant ? 'Endgame · Non-Avatar core' : cfg.roleLabel,
    tags: finalTags,
    summary,
    notes: build.notes,
    source: { kind: 'forge', label: core?.credit ? `Atlas Forge preset · core inspired by ${core.credit}` : 'Atlas Forge preset' },
    depth,
    pathOrder: cfg.pathOrder,
    build,
  };
}

/** Build the full library: 10 presets per specialization, ordered along that spec's progression path. */
export function createPresetLibrary(data: AppData, index: DataIndexes): PresetBuild[] {
  const ctx = makeCtx(data, index);
  const bySpec = new Map<string, PresetBuild[]>();
  const order = new Map<string, number>(SPEC_NAMES_43.map((n, i) => [n, i]));
  const specs = [...data.specs].sort((a, b) => (order.get(a.name) ?? 99) - (order.get(b.name) ?? 99) || a.name.localeCompare(b.name));
  for (const spec of specs) {
    const profile = SPEC_PROFILES[spec.name];
    if (!profile) continue;
    const seed = order.get(spec.name) ?? 0;
    const list: PresetBuild[] = [];
    const resolvedProfile: SpecProfile = { ...profile, cores: allowedCoresFor(spec.name, profile) };
    for (const cfg of configsFor(spec, resolvedProfile)) {
      const preset = createPresetForConfig(spec, resolvedProfile, cfg, seed, ctx);
      if (preset) list.push(preset);
    }
    list.sort((a, b) => a.pathOrder - b.pathOrder);
    bySpec.set(spec.name, list);
  }

  // Link each step of the progression path to the next upgrade and mention it in the build notes.
  const out: PresetBuild[] = [];
  for (const spec of specs) {
    const list = bySpec.get(spec.name);
    if (!list) continue;
    const by = (kind: PresetDepthKind) => list.find((p) => p.depth.kind === kind);
    const story = by('story');
    const campaign = by('campaign');
    const poststory = by('poststory');
    const noguild = by('noguild');
    const firstEndgame = list.find((p) => p.depth.kind === 'endgame' && p.pathOrder === 5) ?? by('endgame');
    const zenith = by('zenith');
    const link = (from: PresetBuild | undefined, to: PresetBuild | undefined) => {
      if (!from || !to) return;
      from.depth.nextPresetId = to.id;
      from.depth.nextName = to.name;
      from.depth.nextAt = to.depth.switchAt;
      const at = to.depth.kind === 'zenith'
        ? 'after Ascension (RD 415+)'
        : to.depth.pushTo === null ? `at RD ${to.depth.switchAt}+` : `at RD ${to.depth.switchAt}`;
      from.build.notes += ` Next upgrade: ${to.name} ${at}.`;
    };
    link(story, campaign);
    link(campaign, poststory);
    link(poststory, noguild);
    link(noguild, firstEndgame);
    link(firstEndgame, zenith);
    link(by('boss'), zenith);
    link(list.find((p) => p.pathOrder === 9), zenith);
    out.push(...list);
  }
  return out;
}
