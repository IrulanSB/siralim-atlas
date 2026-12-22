import type { Perk, Spec } from '../../lib/types';

export type SpecFilterId = 'all' | 'starter' | 'advanced' | 'challenge';

export interface SpecFilterDef {
  id: SpecFilterId;
  label: string;
}

export const SPEC_FILTERS: readonly SpecFilterDef[] = [
  { id: 'all', label: 'All' },
  { id: 'starter', label: 'Starter' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'challenge', label: 'Challenge' },
];

export const DEFAULT_SPEC_FILTER: SpecFilterId = 'all';

/** Abbreviation for the SpecSeal, deriving initials when the data leaves `abbreviation` blank. */
export function specAbbr(spec: Pick<Spec, 'name' | 'abbreviation'>): string {
  const raw = (spec.abbreviation ?? '').trim();
  if (raw) return raw.toUpperCase().slice(0, 4);
  const words = (spec.name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/* --------------------------------------------------------------------------
   Chooser copy + factual metadata for all specializations.
   `picks` are real perk names from the data snapshot (used for the 4-perk preview);
   specs without curated picks fall back to their first four real perks.
   -------------------------------------------------------------------------- */

export interface SpecMeta {
  /** Accent tint used by the seal ring, tag and selected glow. */
  acc: string;
  /** Two short role tags (original copy). */
  tags: [string, string];
  /** One-line original hook (<= ~58 characters). */
  hook: string;
  /** Short factual mechanic labels (empty when nothing is documented). */
  keys: string[];
  /** Real perk names for the 4-perk preview; resolved against data.perks. */
  picks?: string[];
}

const SPEC_META: Readonly<Record<string, SpecMeta>> = {
  // Curated from the approved mockup (all 17 spec ids below exist in the live data).
  'hell-knight': {
    acc: '#f08a4b',
    tags: ['Fury', 'Striker'],
    hook: 'Charge first, ask questions never.',
    keys: ['Critical damage', 'Attack triggers', 'Spell backup'],
    picks: ['Enduring Rage', 'Reckless Abandon', 'Magma Diver', 'Death Sentence'],
  },
  animator: {
    acc: '#a78bfa',
    tags: ['Arcane', 'Summoner'],
    hook: 'One perfect creature, built by dark science.',
    keys: ['Unique Animatus', 'Start-of-battle buffs', 'Ally support'],
    picks: ['Cogmind', "Damnation's Edge", 'Anguish Through Awareness', 'Dancing Blade'],
  },
  pyromancer: {
    acc: '#ffb057',
    tags: ['Flame', 'Burn'],
    hook: 'Burn everything — allies included.',
    keys: ['Burning debuff', 'Damage over time', 'Allies heal from Burning'],
    picks: ['Firestarter', 'Burn Out', 'Cauterize', 'Conflagration'],
  },
  shadowbringer: {
    acc: '#8b7bf0',
    tags: ['Shadow', 'Attrition'],
    hook: 'Healing magic turned to quiet ruin.',
    keys: ['Blighted debuff', 'Healing triggers', 'Attrition'],
    picks: ['Arrogance Is Confidence', 'Ascent of the Damned', 'Shadow Mending', 'Doomsday'],
  },
  warden: {
    acc: '#6fcf97',
    tags: ['Boon', 'Support'],
    hook: 'Every buff in existence, on everyone.',
    keys: ['Every buff', 'Buff scaling', 'Boon triggers'],
    picks: ['Awareness', 'Convocation', 'Eternal Guardian', 'Earthen Frenzy'],
  },
  monk: {
    acc: '#7fd6b8',
    tags: ['Wind', 'Duelist'],
    hook: 'Dodge, then answer with steel.',
    keys: ['Dodge chance', 'Counter-attacks', 'Speed'],
    picks: ['Celerity', 'Crosswinds', 'Fake Out', 'Dampen Harm'],
  },
  siegemaster: {
    acc: '#b9c4d8',
    tags: ['Bulwark', 'Guardian'],
    hook: 'Hold the line, return the blow.',
    keys: ['Defend command', 'Damage reflection', 'Damage reduction'],
    picks: ['Barricade', 'Defensive Stance', 'Explosive Armor', 'In Formation'],
  },
  toxicologist: {
    acc: '#8fdc7a',
    tags: ['Venom', 'Attrition'],
    hook: 'Poison foes and friends alike.',
    keys: ['Poisoned debuff', 'Self-poison', 'Damage over time'],
    picks: ['Carcinogen', 'Addictive Effect', 'Bioassay', 'Chronic Illness'],
  },
  sorcerer: {
    acc: '#c0a8ff',
    tags: ['Control', 'Caster'],
    hook: 'Enemies never get a turn.',
    keys: ['Enemy delay', 'Timeline control', 'Debuffs'],
    picks: ['Fade', 'Flabbergast', 'Mental Fortitude', 'Calcify'],
  },
  demonologist: {
    acc: '#e08888',
    tags: ['Hellfire', 'Summoner'],
    hook: "Summon hell's legions to do your bidding.",
    keys: ['Greater Demons', 'Lesser Demons', 'Summon synergy'],
    picks: ['Demonic Pact', 'Brim Fiends', 'Final Summoning', 'Demonic Consumption'],
  },
  necromancer: {
    acc: '#9aa5b8',
    tags: ['Undead', 'Summoner'],
    hook: 'Bury them under an undead tide.',
    keys: ['Minions', 'Undead summons', 'Stat support'],
    picks: ['Army of the Damned', 'Animated Dead', "Conquest's Triumph", 'Cruel Creation'],
  },
  paladin: {
    acc: '#f6d792',
    tags: ['Radiance', 'Guardian'],
    hook: 'Take the hit, repay it tenfold.',
    keys: ['Retribution', 'Damage return', 'Endurance'],
    picks: ['Art of War', 'Divine Intervention', 'Retribution', 'Crusade'],
  },
  antiquarian: {
    acc: '#d9b56a',
    tags: ['Relic', 'Scholar'],
    hook: 'Wake the relics the gods forgot.',
    keys: ['Relics', 'Reliquary upgrades', 'Unique blessings'],
    picks: ['Bygone Enhancement', 'Abandoned Altar', 'Forgotten Blessing', 'Idolatry'],
  },
  fanatic: {
    acc: '#f0c987',
    tags: ['Divine', 'Commander'],
    hook: 'Serve the gods; borrow their power.',
    keys: ['Avatars', 'Godspawn', 'Ultimate Spell Gems'],
    picks: ['Army of Gods', 'Deified Armaments', 'Martyr', 'Apostle'],
  },
  royal: {
    acc: '#e6c27a',
    tags: ['Anointment', 'Hybrid'],
    hook: 'Build your own specialization.',
    keys: ['Anointments', 'Extra Anointments', 'Custom spec'],
    picks: ['Master of All', 'Highborn'],
  },
  deprived: {
    acc: '#7e889b',
    tags: ['Challenge', 'Bare'],
    hook: 'No fused traits. No relics. No mercy.',
    keys: ['No fused traits', 'No Avatars', 'No relic effects'],
    picks: ['Total Deprivation', 'Simple Life'],
  },
  pariah: {
    acc: '#e08888',
    tags: ['Challenge', 'Solo'],
    hook: 'Three creatures against the world.',
    keys: ['3 creatures only', 'Limited party', 'Challenge'],
    picks: ['Introversion', 'Lifelong Respite'],
  },

  astrologer: {
    acc: '#c0a8ff',
    tags: ['Fate', 'Planner'],
    hook: 'Plan the battle before it begins.',
    keys: ['Start-of-battle plans', 'Autonomous actions', 'Conditional triggers'],
  },
  bloodmage: {
    acc: '#e07a8a',
    tags: ['Blood', 'Caster'],
    hook: 'Power at the cost of your own creatures.',
    keys: ['Self-damage', 'Power from damage', 'Lifeforce manipulation'],
  },
  brewmaster: {
    acc: '#e6b86a',
    tags: ['Booze', 'Chaos'],
    hook: 'Booze spells for friends and foes alike.',
    keys: ['Booze spells', 'Drunk effects', 'Shared ales'],
  },
  cabalist: {
    acc: '#8b7bf0',
    tags: ['Spell Gem', 'Caster'],
    hook: 'Conjure Spell Gems out of thin air.',
    keys: ['Conjured Spell Gems', 'High-risk casting', 'Fresh charges'],
  },
  cleric: {
    acc: '#6fcf97',
    tags: ['Healing', 'Support'],
    hook: 'Outlast everything with heals and barriers.',
    keys: ['Healing', 'Barriers', 'Resurrection'],
  },
  defiler: {
    acc: '#8fdc7a',
    tags: ['Curse', 'Debuff'],
    hook: 'Weaken foes until they cannot fight back.',
    keys: ['Debuffs', 'Stat reduction', 'Crippling diseases'],
  },
  doombringer: {
    acc: '#f08a4b',
    tags: ['Combo', 'Striker'],
    hook: 'Chain actions and trigger effects again.',
    keys: ['Extra action triggers', 'On-action chains', 'Repeated effects'],
  },
  dreamshade: {
    acc: '#a78bfa',
    tags: ['Inverted', 'Trickster'],
    hook: 'Turn enemy damage into healing.',
    keys: ['Inverted debuff', 'Damage-to-healing', 'Reversed effects'],
  },
  druid: {
    acc: '#9ed36a',
    tags: ['Small Party', 'Scaling'],
    hook: 'Fewer creatures, far greater power.',
    keys: ['Small-party bonuses', 'Up to four creatures', 'Quality over quantity'],
  },
  engineer: {
    acc: '#f0a24b',
    tags: ['Bomb', 'Minion'],
    hook: 'Strap bombs to enemies and light the fuse.',
    keys: ['Bombs', 'Minibot minion', 'Explosions'],
  },
  evoker: {
    acc: '#c0a8ff',
    tags: ['Spell', 'Burst'],
    hook: 'Cast the same spell over and over.',
    keys: ['Repeated casts', 'Enhanced spells', 'Spell damage'],
  },
  gladiator: {
    acc: '#e6c27a',
    tags: ['Arsenal', 'Artifact'],
    hook: 'Master weapons, Arsenal spells and Artifacts.',
    keys: ['Arsenal spells', 'Stronger Artifacts', 'Weapon master'],
  },
  graveborn: {
    acc: '#9aa5b8',
    tags: ['Undead', 'Revival'],
    hook: 'Return stronger every time you fall.',
    keys: ['Empowered revival', 'Death triggers', 'Undead caster'],
  },
  grovetender: {
    acc: '#8fdc7a',
    tags: ['Herbling', 'Growth'],
    hook: 'Grow one Herbling into a force of nature.',
    keys: ['Unique Herbling', 'Battle growth', 'Evolution'],
  },
  inquisitor: {
    acc: '#f6d792',
    tags: ['Holy', 'Healing'],
    hook: 'Healing magic that burns the guilty.',
    keys: ['Offensive healing', 'Healing to damage', 'Answers for everything'],
  },
  mermaid: {
    acc: '#6fb8f0',
    tags: ['Guardian', 'Support'],
    hook: 'A Benthic Guardian shields the whole team.',
    keys: ['Benthic Guardian', 'Healing and defense', 'Protective conduit'],
  },
  mesmerist: {
    acc: '#c0a8ff',
    tags: ['Mind', 'Control'],
    hook: 'Sleep, blind and twist the enemy senses.',
    keys: ['Sleep and Blind', 'Buff and debuff play', 'Reality warping'],
  },
  mime: {
    acc: '#b9c4d8',
    tags: ['Copycat', 'Adaptive'],
    hook: 'Copy enemy actions and turn them back.',
    keys: ['Action copying', 'Enemy mimicry', 'Adaptive growth'],
  },
  purgatorian: {
    acc: '#b39df5',
    tags: ['Afterlife', 'Attrition'],
    hook: 'Keep fighting from beyond the grave.',
    keys: ['Dead creatures act', 'Stronger in death', 'Spirit magic'],
  },
  reaver: {
    acc: '#e08888',
    tags: ['Scaling', 'Bruiser'],
    hook: 'Grow stronger as the battle drags on.',
    keys: ['Long-fight scaling', 'Battle endurance', 'Rising power'],
  },
  'rune-knight': {
    acc: '#f6d792',
    tags: ['Runes', 'Support'],
    hook: 'Rune spells that empower the whole party.',
    keys: ['Rune spells', 'Party-wide bonuses', 'Cumulative buffs'],
  },
  spellweaver: {
    acc: '#a78bfa',
    tags: ['Infusion', 'Caster'],
    hook: 'Stack Infusions, then unleash Colorwave.',
    keys: ['Infusions', 'Colorwave', 'Elemental magic'],
  },
  tribalist: {
    acc: '#e6c27a',
    tags: ['Race', 'Synergy'],
    hook: 'One race, one party, shared bonuses.',
    keys: ['Same-race party', 'Racial synergy', 'Team bonuses'],
  },
  trickster: {
    acc: '#f0c987',
    tags: ['Luck', 'Disruption'],
    hook: 'Reroll fate until luck goes your way.',
    keys: ['Rerolls', 'Luck manipulation', 'Enemy disruption'],
  },
  windrunner: {
    acc: '#7fd6b8',
    tags: ['Speed', 'Sentinel'],
    hook: 'Move first, strike fast, never get caught.',
    keys: ['Speed scaling', 'Enemy disruption', 'Fast sentinels'],
  },
  'witch-doctor': {
    acc: '#8fdc7a',
    tags: ['Hex', 'Control'],
    hook: 'Make enemies destroy each other.',
    keys: ['Hexes and curses', 'Mind control', 'Friendly fire'],
  },
};

const FALLBACK_SPEC_META: SpecMeta = {
  acc: '#d9b56a',
  tags: ['Specialization', 'Generalist'],
  hook: 'Shape your team around a unique rule set.',
  keys: [],
};

/** Slug without the "spec:" prefix. */
export function specSlug(specId: string): string {
  const raw = String(specId ?? '').trim();
  return raw.startsWith('spec:') ? raw.slice('spec:'.length) : raw;
}

/** Curated chooser copy for a spec id (accepts "spec:animator" or "animator"). */
export function specMeta(specId: string): SpecMeta {
  return SPEC_META[specSlug(specId)] ?? FALLBACK_SPEC_META;
}

/** All curated spec slugs (used by coverage tests). */
export function specMetaSlugs(): string[] {
  return Object.keys(SPEC_META);
}

/** Specs with an extra project requirement or unavailable as a standard starter. */
export function specIsAdvanced(spec: Pick<Spec, 'unlock' | 'starterAllowed'>): boolean {
  if (spec.starterAllowed === false) return true;
  const claims = Array.isArray(spec.unlock) ? spec.unlock : [];
  return claims.some((claim) => claim && claim.kind === 'requirement');
}

export type SpecCategoryId = 'starter' | 'advanced' | 'challenge';

export interface SpecCategory {
  id: SpecCategoryId;
  label: string;
}

/** Single display category for a card chip: Challenge > Advanced > Starter. */
export function specCategory(spec: Pick<Spec, 'unlock' | 'starterAllowed' | 'isChallenge'>): SpecCategory {
  if (spec.isChallenge) return { id: 'challenge', label: 'Challenge' };
  if (specIsAdvanced(spec)) return { id: 'advanced', label: 'Advanced' };
  return { id: 'starter', label: 'Starter' };
}

/** Search name, abbreviation, description, unlock text, unlock claims and chooser copy. */
export function specSearchHaystack(spec: Spec): string {
  const unlock = (spec.unlock ?? [])
    .map((claim) => `${claim.kind ?? ''} ${claim.label ?? ''} ${claim.detail ?? ''} ${claim.evidence ?? ''}`)
    .join(' ');
  const meta = specMeta(spec.id);
  return [
    spec.name,
    spec.abbreviation ?? '',
    spec.description ?? '',
    spec.unlockText ?? '',
    unlock,
    meta.hook,
    meta.tags.join(' '),
    meta.keys.join(' '),
  ].join(' ').toLowerCase();
}

export function specMatchesQuery(spec: Spec, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const hay = specSearchHaystack(spec);
  return terms.every((term) => hay.includes(term));
}

export function specMatchesFilter(spec: Spec, filter: SpecFilterId): boolean {
  switch (filter) {
    case 'starter': return spec.starterAllowed === true;
    case 'advanced': return specIsAdvanced(spec);
    case 'challenge': return spec.isChallenge === true;
    case 'all':
    default: return true;
  }
}

/** Stable sort: starter-eligible specializations first, then A–Z by name, then id. */
export function sortSpecsForChooser(specs: readonly Spec[]): Spec[] {
  return [...specs].sort((a, b) => (
    Number(!!b.starterAllowed) - Number(!!a.starterAllowed)
    || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    || a.name.localeCompare(b.name)
    || a.id.localeCompare(b.id)
  ));
}

export function filterSpecs(specs: readonly Spec[], query: string, filter: SpecFilterId): Spec[] {
  return sortSpecsForChooser(specs.filter((spec) => specMatchesFilter(spec, filter) && specMatchesQuery(spec, query)));
}

export function specFilterCounts(specs: readonly Spec[]): Record<SpecFilterId, number> {
  const counts: Record<SpecFilterId, number> = { all: specs.length, starter: 0, advanced: 0, challenge: 0 };
  for (const spec of specs) {
    if (spec.starterAllowed) counts.starter += 1;
    if (specIsAdvanced(spec)) counts.advanced += 1;
    if (spec.isChallenge) counts.challenge += 1;
  }
  return counts;
}

/** Perks belonging to a spec, in the spec's own perk order (falls back to specId match). */
export function specPerksFor(
  spec: Pick<Spec, 'id' | 'perkIds'>,
  allPerks: readonly Perk[],
  perkById?: ReadonlyMap<string, Perk>,
): Perk[] {
  const byId = perkById ?? new Map(allPerks.map((perk) => [perk.id, perk]));
  const fromIds = (Array.isArray(spec.perkIds) ? spec.perkIds : [])
    .map((id) => byId.get(id))
    .filter((perk): perk is Perk => !!perk);
  if (fromIds.length > 0) return fromIds;
  return allPerks.filter((perk) => perk.specId === spec.id);
}

/**
 * Four real perks for the detail preview. Curated picks resolve against the spec's own
 * perks when available; otherwise the first four real perks are used.
 */
export function specPreviewPerks(
  spec: Pick<Spec, 'id' | 'perkIds'>,
  allPerks: readonly Perk[],
  perkById?: ReadonlyMap<string, Perk>,
): Perk[] {
  const perks = specPerksFor(spec, allPerks, perkById);
  const meta = specMeta(spec.id);
  if (meta.picks && meta.picks.length > 0) {
    const picked = meta.picks
      .map((name) => perks.find((perk) => perk.name === name))
      .filter((perk): perk is Perk => !!perk);
    if (picked.length > 0) return picked.slice(0, 4);
  }
  return perks.slice(0, 4);
}

/** Short perk cost/rank label, e.g. "3 pts × 30 ranks" or "100 pts". */
export function perkCostLabel(perk: Pick<Perk, 'ranks' | 'costPerRank'>): string {
  const cost = Number.isFinite(perk.costPerRank) ? Math.max(0, Math.round(perk.costPerRank)) : 0;
  const unit = cost === 1 ? 'pt' : 'pts';
  const ranks = Number.isFinite(perk.ranks) ? Math.max(1, Math.round(perk.ranks)) : 1;
  return ranks > 1 ? `${cost} ${unit} × ${ranks} ranks` : `${cost} ${unit}`;
}

/** Display-ready factual flag list for a spec (no invented roles/recommendations). */
export function specTags(spec: Spec): { id: 'current' | 'new' | 'challenge' | 'starter'; label: string; tone: 'gold' | 'blue' | 'red' | 'neutral' }[] {
  const tags: { id: 'current' | 'new' | 'challenge' | 'starter'; label: string; tone: 'gold' | 'blue' | 'red' | 'neutral' }[] = [];
  if (spec.isNew2_0) tags.push({ id: 'new', label: 'New in 2.0', tone: 'blue' });
  if (spec.isChallenge) tags.push({ id: 'challenge', label: 'Challenge', tone: 'red' });
  if (spec.starterAllowed) tags.push({ id: 'starter', label: 'Starter', tone: 'neutral' });
  return tags;
}
