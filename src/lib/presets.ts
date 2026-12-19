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
  build: Build;
}

type SlotRole = 'carry' | 'caster' | 'tank' | 'support' | 'hybrid';

interface CoreSlotDef {
  creature: string;
  fusion?: string;
  artifactTrait?: string;
  role: SlotRole;
  /** Preferred artifact type override (defaults to role). */
  artifactType?: string;
}

interface CoreDef {
  id: string;
  name: string;
  summary: string;
  credit?: string;
  slots: CoreSlotDef[];
}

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
    summary: 'Healing, Barriers, resurrection and fused Angels/Paragons outlast everything while scaled damage closes fights.',
    slots: [
      { creature: 'Aegis Angel', fusion: 'Diamond Paragon', role: 'tank' },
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
    credit: 'community Phase Warrior Siegemaster (Oscanius757)',
    slots: [
      { creature: 'Phase Champion', fusion: 'Planetary Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'carry' },
      { creature: 'Phase Executioner', fusion: 'Stardust Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'carry' },
      { creature: 'Phase Spellblade', fusion: 'Lost Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'caster' },
      { creature: 'Phase Paladin', fusion: 'Amaranthine', artifactTrait: 'Master of Phase Warriors', role: 'tank' },
      { creature: 'Phase Marauder', fusion: 'Nexus Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'carry' },
      { creature: 'Phase Rogue', fusion: 'Enclave Amaranth', artifactTrait: 'Master of Phase Warriors', role: 'carry' },
    ],
  },
  {
    id: 'chain', name: 'Chain Lightning Battery',
    summary: 'Styx Banshee starts battle with Summon Animated Gem and chains Lightning through the enemy team; Lich Necromancer keeps charges up.',
    credit: 'community Chain Lightning Evoker (Overzealous)',
    slots: [
      { creature: 'Phase Champion', role: 'tank' },
      { creature: 'Styx Banshee', role: 'caster', artifactType: 'staff' },
      { creature: 'Imp Bishop', role: 'support' },
      { creature: 'Unguided Psychic', role: 'support' },
      { creature: 'The Lost', role: 'hybrid' },
      { creature: 'Lich Necromancer', role: 'caster' },
    ],
  },
  {
    id: 'occult', name: 'Occultist Triad',
    summary: 'Three Occultists share Master of Occultists while Shallan and Living Arbiter keep the engine alive.',
    credit: 'community Never Battle, Never Lose Evoker (Westrah)',
    slots: [
      { creature: 'Zealot Occultist', role: 'caster' },
      { creature: 'Occultist Spellbinder', artifactTrait: 'Master of Occultists', role: 'support' },
      { creature: 'Raptor Occultist', role: 'caster' },
      { creature: 'Shallan', role: 'support' },
      { creature: 'Living Arbiter', role: 'tank' },
      { creature: 'Arcus Vulpes', role: 'carry' },
    ],
  },
  {
    id: 'diabolic', name: 'Holiday Spirit Loop',
    summary: 'Four Diabolic Horde creatures plus Holiday Spirit fusions trigger heal/on-death loops; Royal Phoenix carries Ancestral Phoenix.',
    credit: 'community Pseudo-Infinite Holiday Spirit Loop (HideoKojima)',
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
    credit: 'community Hell Knight Renaissance (HideoKojima)',
    slots: [
      { creature: 'Brownie Captain', fusion: 'Asura Gutslasher', role: 'carry' },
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
    credit: 'community Siegemasterless Mermaid (HideoKojima)',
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
    credit: 'community Oooops All Herblings (AlienPrimate, idea by Snacks)',
    slots: [
      { creature: 'Herbling', role: 'carry' },
      { creature: 'Necro Grimoire', artifactTrait: 'Internal Struggle', role: 'caster' },
      { creature: 'Apis Protector', role: 'support' },
      { creature: 'Soulwarper', role: 'caster' },
      { creature: 'Clawing Cockatrice', role: 'support' },
      { creature: 'Pit Guard', role: 'tank' },
    ],
  },
  {
    id: 'gods', name: 'Avatar Ascendant',
    summary: 'Three Avatars (4080, Genaros, Shallan) and three Godspawn (The Lost, Kalasag, Mumu) with Army of Gods or Fanatic Multitheism.',
    credit: 'community Gods and Godspawn shells (400+ community builds)',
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
    credit: 'community Permanent Invisibility (Westrah, corrections by TMaz94)',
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

/* --------------------------------------------------------------------------
   Spec profiles (starter pairs from the 2.0 wiki Specializations table)
   -------------------------------------------------------------------------- */
const SPEC_PROFILES: Record<string, SpecProfile> = {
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

const EARLY_POOL = [
  'Aegis Angel', 'Diamond Paragon', 'Diamond Luckmantria', 'Unicorn Vivifier', 'Unicorn Holycaster', 'Cosmos Vulpes',
  'Asura Blooddrinker', 'Whiskull', 'Smoke Devil', 'Magma Golem', 'Volcanic Efreet', 'Dread Hound', 'Imp Hexer',
  'Troll Alemaster', 'Pit Guard', 'Centaur Duelist', 'Brownie Captain', 'Terror Wight', 'Nix Shadowjumper',
  'Apis Protector', 'Nephilim Cleric', 'Lich Shadowcaster',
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

/** Allocate a specialization's own perks up to a point budget. */
function planPerks(ctx: PresetCtx, spec: Spec, budget: number, opts: { keywords: string[]; ascension: boolean; zenith: boolean }): Record<string, number> {
  const ranks: Record<string, number> = {};
  const specPerks = ctx.data.perks.filter((p) => p.specName === spec.name);
  if (spec.name === 'Royal') {
    // Royal: Highborn is the Ascension perk; Master of All is the 1500-point capstone.
    const highborn = pickPerk(ctx, 'Highborn', 'Royal');
    const master = pickPerk(ctx, 'Master of All', 'Royal');
    // Highborn is Royal's Ascension perk (1 point); every endgame Royal budget also covers the 1500-point Master of All.
    const wantsPair = opts.ascension || budget >= 1500;
    if (highborn && wantsPair) ranks[highborn.id] = 1;
    const total = master ? master.costPerRank + (ranks[highborn?.id ?? ''] ? highborn!.costPerRank : 0) : 0;
    if (master && budget + (ranks[highborn?.id ?? ''] && budget >= 1500 ? 1 : 0) >= total) ranks[master.id] = 1;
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
  if (mode === 'boss') {
    for (const name of BOSS_ANOINTMENTS) add(name);
    addAnyFromPool();
    return out;
  }
  if (mode === 'avatar') {
    add('Army of Gods');
    if (spec.name === 'Fanatic') add('Multitheism');
    addAnyFromPool();
    return out;
  }
  for (const name of ANOINTMENTS_BY_ROLE[profile.role]) add(name);
  if (core && (core.id === 'phase' || core.id === 'diabolic')) add('We Are Pack');
  if (core && core.id === 'gods') {
    add('Army of Gods');
    if (spec.name === 'Fanatic') add('Multitheism');
  }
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

function buildGems(ctx: PresetCtx, klass: string, role: SlotRole, tier: number, count: number): GemPlan[] {
  const spells = classSpellList(ctx, klass, role, count);
  const propKeys = GEM_PROPS[role];
  const openProps = propSlotsForTier(tier);
  return Array.from({ length: count }, (_, i) => ({
    spellId: spells[i]?.id ?? null,
    tier,
    propertyIds: [0, 1, 2].map((pi) => (pi < openProps ? propOf(ctx, propKeys[pi]) : null)),
  }));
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
  stage: StageSpec;
  variant: 'fresh' | 'campaign' | 'midgame' | 'endgame';
  slotIndex: number;
  specSeed: number;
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
    const spellList = classSpellList(ctx, effectiveClass, role, 4);
    art.spellSlotId = spellList[2]?.id ?? spellList[0]?.id ?? null;
  }
  slot.artifact = art;

  // --- Artifact trait ---
  if (stage.traitSlot) {
    const wanted = o.artifactTrait ?? ARTIFACT_TRAITS[(specSeed + slotIndex * 3) % ARTIFACT_TRAITS.length];
    let trait = traitOf(ctx, wanted);
    if (trait && usedTraitIds.has(trait.id)) trait = null;
    if (!trait) {
      for (const name of ARTIFACT_TRAITS) {
        const t = traitOf(ctx, name);
        if (t && !usedTraitIds.has(t.id)) { trait = t; break; }
      }
    }
    if (trait) { slot.artifactTraitId = trait.id; usedTraitIds.add(trait.id); }
  }

  // --- Nether blueprint (random in game; planner records target rolls) ---
  const nether = makeEmptyNether();
  if (stage.nether) {
    nether.enabled = true;
    nether.rarity = 200;
    const pool = ARTIFACT_TRAITS.map((n) => traitOf(ctx, n)).filter((t): t is Trait => !!t && !usedTraitIds.has(t.id));
    nether.traitIds = [pool[(specSeed + slotIndex) % Math.max(1, pool.length)]?.id ?? null, pool[(specSeed + slotIndex + 3) % Math.max(1, pool.length)]?.id ?? null, null];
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
  slot.gems = buildGems(ctx, effectiveClass, role, gemTier, totalGems);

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
  const list: BuildConfig[] = [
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
  return list;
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

  // Which core hosts this config (Deprived cannot use Avatars, so its "Avatar" slot uses core 1 without Gods).
  let coreId = cfg.coreId;
  let suffix = cfg.suffix;
  if (isDeprived && coreId === 'gods') {
    coreId = profile.cores[1];
    suffix = `Ascendant Beasts · ${CORE_BY_ID.get(coreId)?.name ?? coreId}`;
  }
  const core = coreId ? CORE_BY_ID.get(coreId) ?? null : null;
  if (coreId && !core) throw new Error(`Preset core not found: ${coreId}`);

  const stage = { tier: cfg.tier, extraUpgrade: cfg.extraUpgrade, nether: cfg.nether, traitSlot: cfg.traitSlot };
  const slots: PartySlot[] = [];

  if (core) {
    const hasGodsCore = core.id === 'gods' && !isDeprived;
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
        stage, variant: cfg.variant, slotIndex: i, specSeed,
      }));
    });
    void hasGodsCore;
  } else {
    // Leveling: starter pair + early pool; campaign fuses two slots.
    const count = isPariah ? 3 : 6;
    const roster = earlyRoster(spec, profile, specSeed, count);
    roster.forEach((name, i) => {
      let fusionName: string | undefined;
      if (cfg.variant === 'campaign' && !isDeprived && i >= 2) {
        // Fuse campaign slots 3 & 4 with the starters' partners for an early power spike (kept on-class by the gem builder).
        const partner = roster[(i + 1) % roster.length];
        if (partner !== name) fusionName = partner;
      }
      const roleCycle: SlotRole[] = profile.role === 'spell' ? ['caster', 'support', 'caster', 'carry', 'support', 'hybrid']
        : profile.role === 'defense' || profile.role === 'health' ? ['tank', 'support', 'carry', 'support', 'caster', 'tank']
          : ['carry', 'tank', 'caster', 'support', 'hybrid', 'carry'];
      slots.push(buildSlot({
        ctx, spec, profile, creatureName: name, fusionName, role: roleCycle[i % roleCycle.length],
        stage, variant: cfg.variant, slotIndex: i, specSeed,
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
  const perkRanks = planPerks(ctx, spec, cfg.budget, { keywords: profile.keywords, ascension: cfg.ascension, zenith: cfg.zenith });
  let anointCount = cfg.anointCount;
  if (isRoyal) {
    if (cfg.anointMode === 'none') anointCount = 0;
    else if (cfg.zenith) anointCount = 20; // base 5 + Highborn ascension 5 + Master of All 10
    else if (cfg.anointMode === 'role' || cfg.anointMode === 'pool') anointCount = 18; // base 5 + Highborn 3 + Master of All 10
    else anointCount = 18;
    if (cfg.variant === 'midgame') anointCount = 15; // Master of All only (no Highborn until Ascension)
  }
  // Leveling / midgame variants never equip anointments (Guilds unlock after the story).
  if (cfg.anointMode === 'none' || cfg.variant === 'fresh' || cfg.variant === 'campaign' || cfg.variant === 'midgame') anointCount = 0;
  const anointments = anointCount > 0
    ? pickAnointments(ctx, spec, profile, core, anointCount, cfg.anointMode === 'none' ? 'pool' : cfg.anointMode)
    : [];
  // Gods core endgame builds on non-Fanatic specs need Army of Gods to field 3 Avatars.
  if (core?.id === 'gods' && !isDeprived && anointCount > 0 && spec.name !== 'Fanatic') {
    const army = pickPerk(ctx, 'Army of Gods', undefined, true);
    if (army && !anointments.includes(army.id)) {
      if (anointments.length >= anointCount) anointments.pop();
      anointments.unshift(army.id);
    }
  }

  // --- Relics ---
  const relics = [];
  if (!isDeprived && cfg.relicCount > 0) {
    const used = new Set<string>();
    const filled = slots.map((s, i) => ({ s, i })).filter(({ s }) => !!s.creatureId);
    const count = Math.min(cfg.relicCount, filled.length);
    for (let k = 0; k < count; k += 1) {
      const { i } = filled[k];
      const role = core?.slots[i]?.role ?? (k === 0 ? 'carry' : k === 1 ? 'tank' : k === 2 ? 'caster' : k === 3 ? 'support' : k === 4 ? 'hybrid' : 'support');
      const relic = chooseRelicForRole(ctx, role, used, specSeed + k);
      if (!relic) continue;
      relics.push({ id: `prelic-${spec.id}-${k}`, relicId: relic.id, bearer: i, rank: cfg.relicRank });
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
    ? `Core: ${core.name}${core.credit ? ` (${core.credit})` : ''}. ${core.summary}`
    : `Opening plan: ${profile.theme}`;
  const stageText: Record<BuildConfig['variant'], string> = {
    fresh: 'Fresh-save setup: starter creatures plus early-realm creatures, tier-5 Artifacts and a small perk budget. No Relics, Anointments, cards or Guild ranks.',
    campaign: 'Campaign upgrade: tier-15 Artifacts open the Trait Slot, two campaign slots are fused and the perk budget grows. Still no Guild-locked systems.',
    midgame: 'Post-story setup (RD 65+): full core, tier-35 Artifacts, three Relics and one card target. Anointments are left off because Guilds unlock at RD 415.',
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
  build.notes = `${stageText[cfg.variant]} ${coreText}${noteExtra}${anointText} Generated from the 2.0 snapshot and legal-checked — tune to your drops.`;

  const tags = [spec.name, cfg.stage, ...cfg.tags];
  const summary = core ? core.summary : `${profile.theme} Starter-friendly ${cfg.variant === 'fresh' ? 'opening' : 'campaign'} setup with ${filledCount} creatures.`;

  return {
    id: build.id,
    name: build.name,
    specId: spec.id,
    specName: spec.name,
    stage: cfg.stage,
    role: cfg.roleLabel,
    tags,
    summary,
    notes: build.notes,
    source: { kind: 'forge', label: core?.credit ? `Atlas Forge preset · core inspired by ${core.credit}` : 'Atlas Forge preset' },
    build,
  };
}

/** Build the full library: 10 presets per specialization. */
export function createPresetLibrary(data: AppData, index: DataIndexes): PresetBuild[] {
  const ctx = makeCtx(data, index);
  const out: PresetBuild[] = [];
  const order = new Map<string, number>(SPEC_NAMES_43.map((n, i) => [n, i]));
  const specs = [...data.specs].sort((a, b) => (order.get(a.name) ?? 99) - (order.get(b.name) ?? 99) || a.name.localeCompare(b.name));
  for (const spec of specs) {
    const profile = SPEC_PROFILES[spec.name];
    if (!profile) continue;
    const seed = order.get(spec.name) ?? 0;
    for (const cfg of configsFor(spec, profile)) {
      const preset = createPresetForConfig(spec, profile, cfg, seed, ctx);
      if (preset) out.push(preset);
    }
  }
  return out;
}
