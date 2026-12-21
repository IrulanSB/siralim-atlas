/**
 * Acquisition guide model — turns a build into a read-only, ordered plan:
 *   1. a route of action steps by Realm Depth / unlock phase (what to get, where, cost, what it unlocks), and
 *   2. one aggregated shopping list of every piece the build needs.
 *
 * Everything is derived from the 2.0 snapshot's own records (wiki + game-file acquisition claims, rules and
 * costs). Nothing here is saved or shared; it is a view over a build.
 */
import type {
  AppData, AtlasGuideRecord, AtlasGuideStage, AtlasGuideStageId, Build, CardSet, Creature, DataIndexes, Guild,
  GuideCommentaryKey, PartySlot, Perk, Relic, SharedBuildRecord, SourceClaim, Spec, Spell, Trait,
} from './types';
import { artifactCost, relicCostTotal } from './build';
import { selectedPerksInOrder } from './perkOrder';
import { sharedBuildById } from './sharedBuilds';
import {
  ATLAS_STAGE_META, evidenceLabel, resolveGuideOrigin, stageLabelFor, type AtlasGuideOriginResolution,
} from './atlasGuides';

/* --------------------------------------------------------------------------
   Phases
   -------------------------------------------------------------------------- */
export type GuidePhaseId = 'unlock' | 'story' | 'campaign' | 'poststory' | 'gate' | 'guilds' | 'ascension';

export interface GuidePhaseMeta {
  id: GuidePhaseId;
  title: string;
  band: string;
  summary: string;
  milestones: string[];
}

export const GUIDE_PHASES: GuidePhaseMeta[] = [
  {
    id: 'unlock',
    title: 'Unlock & perks',
    band: 'Start',
    summary: 'Unlock the specialization and start buying its perks as Realm Quests pay points out.',
    milestones: [
      'Pick the specialization at New Game (every spec except Antiquarian), or finish its Everett unlock project',
      'Perk points come from Realm Quests and are shared across specializations',
    ],
  },
  {
    id: 'story',
    title: 'Story opening',
    band: 'RD 1–25',
    summary: 'Collect early creatures, fuse them, and craft the first Artifacts and Spell Gems.',
    milestones: [
      'Fusion Lab fusions from around RD 10',
      'Craft Artifacts at the Blacksmith — Stat Slot I opens at tier 3',
      'Artifacts to tier 5 (Trick Slot I) · Spell Gems to tier 5 (first property)',
    ],
  },
  {
    id: 'campaign',
    title: 'Campaign',
    band: 'RD 25–64',
    summary: 'Upgrade through the rest of the story and finish the RD 64 boss.',
    milestones: [
      'Otherworld Portals from RD 30 — Exotic creatures (wiki RD 20 exotics sit here)',
      'Power level-up at the Fusion Lab unlocks at RD 43',
      'Artifacts to tier 15 (Trait Slot) · Spell Gems to tier 10 (second property)',
    ],
  },
  {
    id: 'poststory',
    title: 'Post-story',
    band: 'RD 65–239',
    summary: 'Reliquary project, Relics, Nether Realms and the tier-1 Nether Bosses.',
    milestones: [
      'Reliquary project at RD 65 unlocks Relics',
      'First Nether Boss at RD 70, then a new tier-1 Nether Boss every 5 RD',
      'Artifacts to tier 35 · Spell Gems to tier 15 (third property) · Card Tier 1',
    ],
  },
  {
    id: 'gate',
    title: 'Gate of the Gods',
    band: 'RD 240–414',
    summary: 'Finish the gear, chase Nether Stones and open the Gate of the Gods.',
    milestones: [
      'Gate of the Gods project at RD 240 — defeat all 35 tier-1 Nether Bosses',
      'Tier-50 Artifacts + the extra upgrade open the Nether Slot',
      'Relics to final rank · Card Tier 2',
    ],
  },
  {
    id: 'guilds',
    title: 'Guilds & Anointments',
    band: 'RD 415+',
    summary: 'Unlock Guilds, rank them up and claim Anointments from False God bounties.',
    milestones: [
      'RD 415 Nether Boss + Guild project unlock Guilds',
      'Guild shop items and Guild ranks',
      'False God bounties award Anointments · Card Tier 3',
    ],
  },
  {
    id: 'ascension',
    title: 'Ascension',
    band: 'RD 415+ · Ascended',
    summary: 'Ascend the specialization at the Gate of the Gods and slot its Ascension perk.',
    milestones: ['Defeat 30 gods at Difficulty 10+ with this specialization (Caliban optional)'],
  },
];

const PHASE_INDEX: Record<GuidePhaseId, number> = {
  unlock: 0, story: 1, campaign: 2, poststory: 3, gate: 4, guilds: 5, ascension: 6,
};

export function laterPhase(a: GuidePhaseId, b: GuidePhaseId): GuidePhaseId {
  return PHASE_INDEX[a] >= PHASE_INDEX[b] ? a : b;
}

export function phaseForRealmDepth(rd: number): GuidePhaseId {
  if (rd <= 25) return 'story';
  if (rd <= 64) return 'campaign';
  if (rd <= 239) return 'poststory';
  if (rd <= 414) return 'gate';
  return 'guilds';
}

/** Map a Shared build stage id (or unknown) onto an acquisition-guide phase hint. */
export function phaseForSharedStage(stage: string | null | undefined): GuidePhaseId | null {
  switch (stage) {
    case 'story': return 'story';
    case 'post-story': return 'poststory';
    case 'gotg': return 'gate';
    case 'guilds': return 'guilds';
    default: return null;
  }
}

/* --------------------------------------------------------------------------
   Public model
   -------------------------------------------------------------------------- */
export type GuideStepKind =
  | 'spec' | 'perk' | 'creature' | 'fusion'
  | 'artifact-craft' | 'artifact-tier' | 'artifact-stat' | 'artifact-trick' | 'artifact-trait' | 'artifact-spell'
  | 'gem' | 'gem-tier' | 'gem-prop' | 'nether'
  | 'relic' | 'card' | 'guild' | 'anointment' | 'ascension';

export interface GuideItem {
  label: string;
  detail?: string;
  stat?: string;
}

export interface GuideStep {
  id: string;
  phase: GuidePhaseId;
  kind: GuideStepKind;
  /** One-line imperative action, e.g. "Fuse Aegis Angel + Raven Acolyte". */
  title: string;
  /** Compact where-to-go label, e.g. "Blood Grove · Kingdom of Heretics". */
  where?: string;
  /** Cost string, e.g. "72,000 Brimstone" or "504,900 Piety". */
  cost?: string;
  /** Short gate tag, e.g. "RD 75+", "Guilds · RD 415+" or "Tier 15". */
  gate?: string;
  bullets?: string[];
  items?: GuideItem[];
  claims: SourceClaim[];
}

export const SHOP_CATEGORIES = [
  'Unlock', 'Creatures', 'Traits & materials', 'Artifacts', 'Spell Gems', 'Relics', 'Cards', 'Guild', 'Perks & Anointments',
] as const;

export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

export interface ShoppingItem {
  id: string;
  name: string;
  /** Quantity / amount label, e.g. "×3", "×60 cards", "rank 30". */
  qty: string;
  where: string;
  cost?: string;
  note?: string;
  claims: SourceClaim[];
  phase: GuidePhaseId;
}

export interface ShoppingGroup {
  category: ShopCategory;
  items: ShoppingItem[];
}

export interface GuideTotals {
  brimstone: number;
  piety: number;
  perkPoints: number;
  cards: number;
  /** Unique creatures needed (primaries + fusion partners). */
  creatures: number;
  /** Total creature copies needed, counting duplicates. */
  creatureCopies: number;
  fusions: number;
  relics: number;
  anointments: number;
  guildTargets: number;
}

export interface GuideLink { label: string; url: string; }

export interface GuideOrigin {
  kind: 'shared' | 'custom' | 'atlas';
  /** Shared build or Atlas guide display name. */
  name?: string;
  /** Atlas build guide attribution fields. */
  guideId?: string;
  guideSlug?: string;
  guideName?: string;
  stageId?: AtlasGuideStageId;
  /** Human evidence label, e.g. "Simulated · Strong engine support" (alias: evidenceLabel). */
  evidence?: string;
  evidenceLabel?: string;
  evidenceSummary?: string;
  knownModelGaps?: string[];
  guideRevision?: number;
  curator?: string;
  author?: string;
  credit?: string;
  reviewer?: string;
  reviewedAt?: string;
  reviewerNote?: string;
  approvedAt?: string;
  sourceUrl?: string;
  plannerUrl?: string;
  stageLabel?: string;
  rd?: number | null;
  description?: string;
  mandatory?: string;
  setup?: string;
  gate?: string;
  weakness?: string;
  whenToUse?: string;
  turnOrder?: string;
  macros?: string;
  statPriorities?: string;
  matchups?: string;
  changelog?: string;
  contentWarnings?: string[];
  anointNotes?: string;
  relicNotes?: string;
  provenanceNote?: string;
  missing: string[];
}

export interface BuildGuide {
  phases: { meta: GuidePhaseMeta; steps: GuideStep[] }[];
  shopping: ShoppingGroup[];
  totals: GuideTotals;
  origin: GuideOrigin;
  /** Backward-compatible alias for `origin`. */
  community: GuideOrigin;
  links: GuideLink[];
  spec: Spec | null;
  empty: boolean;
}

/* --------------------------------------------------------------------------
   Small helpers
   -------------------------------------------------------------------------- */
function nf(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString('en-US');
}

function shortText(text: string | null | undefined, max = 190): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > 60 ? space : max).trim()}…`;
}

function dedupeClaims(list: (SourceClaim | null | undefined)[]): SourceClaim[] {
  const seen = new Set<string>();
  const out: SourceClaim[] = [];
  for (const c of list) {
    if (!c) continue;
    const key = JSON.stringify([
      c.kind, c.label, c.detail ?? '', c.evidence ?? '', c.confidence,
      c.evidenceUrl ?? '', c.location ?? '', c.cost ?? '', c.prerequisites ?? '',
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/** First part of a claim label, handling the "Wild encounter — Realm" shape. */
function shortClaimLabel(c: SourceClaim): string {
  if (c.kind === 'realm') {
    const m = c.label.match(/^Wild encounter\s*[—–-]\s*(.+)$/i);
    if (m) return m[1].trim();
    return c.location ?? 'Wild realm encounter';
  }
  const dash = c.label.indexOf(' — ');
  return (dash > 0 ? c.label.slice(0, dash) : c.label).trim();
}

function joinLabels(labels: string[], max = 3): string {
  const unique = [...new Set(labels.filter(Boolean))];
  if (unique.length <= max) return unique.join(' · ');
  return `${unique.slice(0, max).join(' · ')} +${unique.length - max} more`;
}

/** Short where-label for a creature's acquisition claims. */
export function creatureWhere(claims: SourceClaim[]): string {
  const usable = claims.filter((c) => c.confidence !== 'unknown');
  const nonStarter = usable.filter((c) => c.kind !== 'starter');
  const pool = nonStarter.length ? nonStarter : usable;
  if (!pool.length) {
    const unk = claims.find((c) => c.kind === 'unknown');
    return unk ? 'No documented source yet' : 'Source not documented';
  }
  return joinLabels(pool.map(shortClaimLabel), 3);
}

function spellWhere(claims: SourceClaim[]): string {
  const usable = claims.filter((c) => c.confidence !== 'unknown');
  if (!usable.length) return 'No documented source yet';
  return joinLabels(usable.map(shortClaimLabel), 2);
}

function traitMaterialWhere(claims: SourceClaim[]): string {
  const mission = claims.find((c) => c.kind === 'mission');
  const shop = claims.find((c) => c.kind === 'godShop');
  const unknown = claims.find((c) => c.kind === 'unknown');
  const special = claims.find((c) => c.kind === 'special');
  const routes: string[] = [];
  if (shop) {
    const cost = shop.cost?.trim();
    routes.push(`${shortClaimLabel(shop)}${cost ? ` (${cost})` : ''}`);
  }
  if (mission) routes.push('Assassination Mission (Knowledge rank S)');
  if (routes.length) return routes.join(' · ');
  if (unknown) return 'No documented material source (Rodian Mastery / special)';
  if (special) return shortClaimLabel(special);
  return 'Trait material — source not documented';
}

function gemPropFavorRank(prop: AppData['gemProps'][number]): number {
  const value = prop.favorRank;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 4;
}

function gemPropFavorLabel(prop: AppData['gemProps'][number]): string {
  return `Favor Rank ${gemPropFavorRank(prop)} · 1 Emblem in 2.0`;
}

/** Claims worth showing for a trait material (drops the innate/fusion/nether noise). */
function traitMaterialClaims(trait: Trait): SourceClaim[] {
  const keep = new Set(['traitSlot', 'mission', 'special', 'godShop', 'unknown']);
  return (trait.acquisition ?? []).filter((c) => keep.has(c.kind));
}

function artifactModWhere(claims: SourceClaim[]): string {
  const c = claims.find((x) => x.kind === 'material') ?? claims[0];
  if (!c) return 'Artifact material';
  if (/^Stat material/i.test(c.label)) return 'Stat material — realm loot & shops';
  if (/^Trick material/i.test(c.label)) return 'Trick material — realm loot, chests & shops';
  return shortClaimLabel(c);
}

function specWhere(spec: Spec): string {
  const kinds = new Set((spec.unlock ?? []).map((c) => c.kind));
  if (spec.name === 'Antiquarian') return 'Everett unlock project (needs 10 Relics awakened)';
  if (spec.name === 'Royal') return 'Royal Mode New Game, or Everett project';
  if (kinds.has('starter') && kinds.has('project')) return 'New Game starter or Everett unlock project';
  if (kinds.has('project')) return 'Everett unlock project';
  return 'Specialization unlock';
}

function guildClaim(guild: Guild, data: AppData): SourceClaim {
  return {
    kind: 'guild',
    label: 'Siralim Ultimate Wiki — Guilds',
    detail: `${guild.name}: ${guild.bonuses.join(', ')}. Currency: ${guild.currency}. ${data.reference.guildNotes}`,
    evidence: 'wiki',
    confidence: 'community',
    evidenceUrl: 'https://siralimultimate.wiki.gg/wiki/Guilds',
    location: `Receptionist: ${guild.receptionist}`,
    prerequisites: guild.unlock,
  };
}

function upgradeCostBetween(data: AppData, fromTier: number, toTier: number): number {
  return data.rules.artifactCosts.tierUpgrade
    .filter((r) => r.to > fromTier && r.to <= toTier)
    .reduce((sum, r) => sum + r.cost, 0);
}

/**
 * When a spell first becomes obtainable:
 *   guilds — only Guild shops / False God bounties (Guilds, RD 415+)
 *   gate   — only an Avatar's Ultimate spell (Gate of the Gods, RD 240+)
 *   story  — anything with a standard inscription, starter, shop, arena or other open source
 */
export function spellGatePhase(spell: Spell): GuidePhaseId {
  const claims = spell.acquisition ?? [];
  const kinds = claims.map((c) => c.kind);
  if (kinds.length > 0 && kinds.every((k) => k === 'guild' || k === 'falseGod')) return 'guilds';
  if (kinds.length > 0 && kinds.every((k) => k === 'special')
    && claims.every((c) => /^Avatar of\b/i.test(c.label))) return 'gate';
  return 'story';
}

function rawPhaseForCreature(
  creature: Creature, depthHint: GuidePhaseId | null,
): GuidePhaseId {
  const claims = creature.acquisition ?? [];
  const kinds = new Set(claims.map((c) => c.kind));
  if (kinds.has('starter')) return 'unlock';
  if (kinds.has('guild')) return 'guilds';
  if (kinds.has('gotg')) return 'gate';
  if (claims.some((c) => /Specialization/i.test(c.label) && c.kind === 'special')) return 'unlock';
  if (kinds.has('exotic') || kinds.has('stardust')) return 'campaign';
  const rd = creature.realmDepth;
  if (typeof rd === 'number') return phaseForRealmDepth(rd);
  // Unknown depth with a real source: leveling era builds place realm creatures in the story; otherwise the open realms.
  if (depthHint === 'story' || depthHint === 'campaign') return 'story';
  return 'poststory';
}

/** Chip shown next to a creature step: claim-driven gates win over the raw wiki Realm Depth. */
function creatureGateChip(c: Creature): string | undefined {
  const claims = c.acquisition ?? [];
  const kinds = new Set(claims.map((k) => k.kind));
  if (kinds.has('starter')) return 'Starter';
  if (kinds.has('guild')) return 'Guilds · RD 415+';
  if (kinds.has('gotg')) return 'Gate of the Gods';
  if (kinds.has('exotic') || kinds.has('stardust')) return 'RD 30+ · Otherworld Portal';
  if (typeof c.realmDepth === 'number') return `RD ${c.realmDepth}+`;
  return undefined;
}

function atlasStageHint(stageId: AtlasGuideStageId): GuidePhaseId {
  switch (stageId) {
    case 'early': return 'story';
    case 'mid': return 'campaign';
    case 'late': return 'poststory';
    case 'gate': return 'gate';
    case 'endgame': return 'guilds';
  }
}

function linkLabelFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    const lastPart = parts.length ? decodeURIComponent(parts[parts.length - 1]).replace(/_/g, ' ') : '';
    if (u.hostname.endsWith('wiki.gg')) return `Siralim Wiki — ${lastPart || 'home'}`;
    return lastPart ? `${lastPart} — ${u.hostname}` : u.hostname;
  } catch {
    return url;
  }
}

/* --------------------------------------------------------------------------
   Main builder
   -------------------------------------------------------------------------- */
export interface BuildGuideAtlasOrigin {
  guide: AtlasGuideRecord;
  stage: AtlasGuideStage;
}

export interface BuildGuideOptions {
  /** Shared library record for this build when known; defaults to looking up build.originSharedId. */
  shared?: SharedBuildRecord | null;
  /** Alias for `shared`. */
  origin?: SharedBuildRecord | null;
  /** Backward-compatible alias for `shared`. */
  community?: SharedBuildRecord | null;
  /** Explicit Atlas guide origin (otherwise resolved from originGuideId/originStageId or exact loadout match). */
  atlas?: BuildGuideAtlasOrigin | null;
}

function atlasOriginResolution(
  build: Build,
  data: AppData,
  opts: BuildGuideOptions,
  sharedResolved: boolean,
): AtlasGuideOriginResolution | null {
  if (opts.atlas !== undefined) {
    if (!opts.atlas) return null;
    const { guide, stage } = opts.atlas;
    return {
      guide,
      stage,
      stageId: stage.id,
      exact: true,
      attributed: true,
      guideId: guide.id,
      guideSlug: guide.slug,
      stageLabel: stageLabelFor(stage.id),
    };
  }
  if (build.originGuideId) return resolveGuideOrigin(build, data);
  if (!sharedResolved) return resolveGuideOrigin(build, data);
  return null;
}

export function buildAcquisitionGuide(
  build: Build,
  data: AppData,
  index: DataIndexes,
  opts: BuildGuideOptions = {},
): BuildGuide {
  const explicitShared = opts.shared ?? opts.origin ?? opts.community ?? null;
  const sharedLookup = explicitShared ?? sharedBuildById(data, build.originSharedId);
  const atlasResolvedRaw = atlasOriginResolution(build, data, opts, !!sharedLookup);
  const atlasResolved = atlasResolvedRaw && atlasResolvedRaw.stage ? atlasResolvedRaw : null;
  const shared = explicitShared ?? (atlasResolved ? null : sharedLookup);
  const depthHint = shared
    ? phaseForSharedStage(shared.stage)
    : atlasResolved
      ? atlasStageHint(atlasResolved.stage!.id)
      : null;
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;

  const phaseSteps = new Map<GuidePhaseId, GuideStep[]>();
  for (const p of GUIDE_PHASES) phaseSteps.set(p.id, []);
  const addStep = (step: Omit<GuideStep, 'id'> & { id?: string }): GuideStep => {
    const full: GuideStep = { ...step, id: step.id ?? `${step.kind}-${step.phase}-${phaseSteps.get(step.phase)!.length}` };
    phaseSteps.get(step.phase)!.push(full);
    return full;
  };

  /* --- Shopping collectors --- */
  const creatureNeeds = new Map<string, CreatureNeed>();
  const needCreature = (creature: Creature, phase: GuidePhaseId, opts2: { primarySlot?: number; partnerFor?: string } = {}): CreatureNeed => {
    const key = creature.name.toLowerCase();
    let need = creatureNeeds.get(key);
    if (!need) {
      need = { name: creature.name, creature, phase, rd: typeof creature.realmDepth === 'number' ? creature.realmDepth : null, primarySlots: [], partnerFor: [], count: 0 };
      creatureNeeds.set(key, need);
    } else {
      need.phase = laterPhase(need.phase, phase);
    }
    need.count += 1;
    if (opts2.primarySlot != null && !need.primarySlots.includes(opts2.primarySlot)) need.primarySlots.push(opts2.primarySlot);
    if (opts2.partnerFor && !need.partnerFor.includes(opts2.partnerFor)) need.partnerFor.push(opts2.partnerFor);
    return need;
  };

  interface TraitMaterialNeed { trait: Trait; count: number; slots: string[]; }
  const traitMaterialNeeds = new Map<string, TraitMaterialNeed>();

  interface TrickNeed { modId: string; count: number; slots: string[]; }
  const trickNeeds = new Map<string, TrickNeed>();

  interface StatNeed { slots: { slotLabel: string; modName: string; text: string }[]; amber: number; }
  const statNeeds: Record<'story' | 'campaign' | 'poststory', StatNeed> = {
    story: { slots: [], amber: 0 }, campaign: { slots: [], amber: 0 }, poststory: { slots: [], amber: 0 },
  };

  interface SpellNeed { spell: Spell; gemCount: number; artifactCount: number; netherCount: number; gemSlots: string[]; artifactSlots: string[]; }
  const spellNeeds = new Map<string, SpellNeed>();
  const needSpell = (spell: Spell): SpellNeed => {
    let n = spellNeeds.get(spell.id);
    if (!n) { n = { spell, gemCount: 0, artifactCount: 0, netherCount: 0, gemSlots: [], artifactSlots: [] }; spellNeeds.set(spell.id, n); }
    return n;
  };

  interface PropNeed { propId: string; count: number; gems: string[]; }
  const propNeeds = new Map<string, PropNeed>();
  interface NetherNeed { slots: { slotLabel: string; traitNames: string[]; spellNames: string[]; extra: number }[]; count: number; traits: Trait[]; }
  const netherNeed: NetherNeed = { slots: [], count: 0, traits: [] };

  /* --- 1. Specialization unlock --- */
  if (spec) {
    const reqClaims = (spec.unlock ?? []).filter((c) => c.kind === 'requirement');
    addStep({
      phase: 'unlock',
      kind: 'spec',
      title: `Unlock the ${spec.name} specialization`,
      where: specWhere(spec),
      bullets: [
        ...reqClaims.map((c) => shortText(c.detail ?? c.label, 220)),
        'If another specialization was chosen at New Game, complete the Everett project at the Wardrobe to switch.',
      ],
      claims: spec.unlock ?? [],
    });
  }

  /* --- 2. Perks (active specialization only, in author pick order) --- */
  const perks = spec
    ? selectedPerksInOrder(build, data).map((entry) => ({ perk: entry.perk, rank: entry.rank, order: entry.orderIndex + 1 }))
    : [];
  const normalPerks = perks.filter((x) => !x.perk.ascension);
  const ascensionPerks = perks.filter((x) => x.perk.ascension);
  const perkSpecClaim = (p: Perk): SourceClaim | undefined => (p.acquisition ?? []).find((c) => c.kind === 'spec');
  if (normalPerks.length) {
    const total = normalPerks.reduce((sum, x) => sum + x.rank * x.perk.costPerRank, 0);
    addStep({
      phase: 'unlock',
      kind: 'perk',
      title: `Buy ${normalPerks.length} ${spec?.name ?? ''} perk${normalPerks.length === 1 ? '' : 's'} in pick order (${nf(total)} pts)`,
      where: 'Specialization perk tree',
      cost: `${nf(total)} perk points`,
      bullets: [
        'Perk points come from Realm Quests and are shared across specializations — buy these in pick order as the points come in.',
        ...(normalPerks.length > 1 ? [`Recommended pick order: ${normalPerks.map(({ perk, order }) => `#${order} ${perk.name}`).join(' → ')}.`] : []),
        ...(spec?.name === 'Royal' ? ['Royal has no tree of its own: Master of All (and Highborn once Ascended) raise the Anointment cap.'] : []),
      ],
      items: normalPerks.map(({ perk, rank, order }) => ({
        label: `#${order} ${perk.name}${rank > 1 ? ` ×${rank}` : ''}`,
        detail: shortText(perk.text, 170),
        stat: `${nf(rank * perk.costPerRank)} pts`,
      })),
      claims: dedupeClaims([perkSpecClaim(normalPerks[0].perk)]),
    });
  }

  /* --- 3. Creatures + fusions --- */
  const slotIndexes = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => !!slot.creatureId);
  for (const { slot, i } of slotIndexes) {
    const primary = index.creatureById.get(slot.creatureId!);
    if (!primary) continue;
    const phase = rawPhaseForCreature(primary, depthHint);
    needCreature(primary, phase, { primarySlot: i });
    if (slot.fusionId) {
      const partner = index.creatureById.get(slot.fusionId);
      if (partner) needCreature(partner, rawPhaseForCreature(partner, depthHint), { partnerFor: primary.name });
    }
  }
  const sortedCreatureNeeds = [...creatureNeeds.values()].sort((a, b) =>
    PHASE_INDEX[a.phase] - PHASE_INDEX[b.phase] || (a.rd ?? 9999) - (b.rd ?? 9999) || a.name.localeCompare(b.name));
  for (const need of sortedCreatureNeeds) {
    const c = need.creature;
    const uses: string[] = [];
    if (need.primarySlots.length) uses.push(`Party: ${need.primarySlots.map((i) => `Slot ${i + 1}`).join(', ')}`);
    if (need.partnerFor.length) uses.push(`Fusion partner for ${need.partnerFor.join(', ')}`);
    addStep({
      phase: need.phase,
      kind: 'creature',
      title: `Get ${c.name}${need.count > 1 ? ` ×${need.count}` : ''}`,
      where: creatureWhere(c.acquisition ?? []),
      gate: creatureGateChip(c),
      bullets: [
        `${c.klass || '?'} · ${c.race || '?'} race / family · innate ${c.traitName || '?'}.`,
        ...uses,
      ],
      claims: c.acquisition ?? [],
    });
  }
  // Fusion steps in party order (only when both parents resolve).
  let fusionPairs = 0;
  for (const { slot, i } of slotIndexes) {
    if (!slot.fusionId) continue;
    const primary = index.creatureById.get(slot.creatureId!);
    const partner = index.creatureById.get(slot.fusionId);
    if (!primary || !partner) continue;
    fusionPairs += 1;
    const primaryTrait = index.traitById.get(primary.traitId);
    const partnerTrait = index.traitById.get(partner.traitId);
    const phase = laterPhase(laterPhase(rawPhaseForCreature(primary, depthHint), rawPhaseForCreature(partner, depthHint)), 'story');
    const fusionClaim = (partnerTrait?.acquisition ?? []).find((c) => c.kind === 'fusion');
    addStep({
      phase,
      kind: 'fusion',
      title: `Fuse ${primary.name} + ${partner.name}`,
      where: 'Fusion Lab',
      bullets: [
        `${primary.name} keeps its race and innate ${primaryTrait?.name ?? primary.traitName}; it gains ${partnerTrait?.name ?? partner.traitName} as its Fused trait${partnerTrait ? ` — ${shortText(partnerTrait.text, 160)}` : '.'}`,
        `Offspring class becomes ${partner.klass || partnerTrait?.class || '?'} (inherited from ${partner.name}), so this slot's Spell Gems use ${partner.klass || partnerTrait?.class || 'that'} gems.`,
      ],
      claims: dedupeClaims([fusionClaim]),
    });
  }

  /* --- 4. Artifacts: craft, tier milestones, extra upgrade (only authored Artifact plans) --- */
  const artifactEntries = build.party
    .map((slot, i) => ({ slot, i }))
    .filter(({ slot }) => !!slot.creatureId && (!!slot.artifact.typeId || slot.artifact.extraUpgrade
      || slot.artifact.statSlots.some(Boolean) || slot.artifact.trickSlots.some(Boolean) || !!slot.artifact.spellSlotId))
    .map(({ slot, i }) => {
      const primary = index.creatureById.get(slot.creatureId!);
      const type = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
      return {
        slot, i,
        creatureName: primary?.name ?? `Slot ${i + 1}`,
        typeName: type?.name ?? (slot.artifact.typeId ? slot.artifact.typeId : 'Artifact'),
        label: `Slot ${i + 1} · ${primary?.name ?? 'Creature'} (${type?.name ?? 'Artifact'})`,
        // Planner links store only the Artifact trait / Nether traits; a tier without any other Artifact plan is just
        // the minimum legal tier for those traits, not a planned crafting step.
        synthetic: !slot.artifact.typeId && !slot.artifact.statSlots.some(Boolean) && !slot.artifact.trickSlots.some(Boolean) && !slot.artifact.spellSlotId,
      };
    });
  const plannedArtifacts = artifactEntries.filter((e) => !e.synthetic);

  if (plannedArtifacts.length) {
    const craftEach = data.rules.artifactCosts.craft;
    const artRules = data.rules.artifactRules;
    const statSlotTiers = data.rules.artifactSlots
      .filter((r) => r.type === 'stat')
      .map((r) => r.tier)
      .sort((a, b) => a - b);
    const socketableStatSlots = artRules.statSlotsSocketable ?? statSlotTiers.length;
    const totalStatSlots = artRules.statSlotsTotal ?? ((artRules.innateStatSlot ?? 1) + socketableStatSlots);
    const innateStatCopy = artRules.innateStatSlot === 1
      ? 'Innate artifact stat'
      : `${artRules.innateStatSlot} innate artifact stats`;
    const slotUnlockCopy = [...data.rules.artifactSlots]
      .sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id))
      .map((r) => `${r.label} at ${r.tier}`)
      .join(', ');
    const typesCount = new Map<string, number>();
    for (const e of plannedArtifacts) typesCount.set(e.typeName, (typesCount.get(e.typeName) ?? 0) + 1);
    addStep({
      phase: 'story',
      kind: 'artifact-craft',
      title: `Craft ${plannedArtifacts.length} Artifact${plannedArtifacts.length === 1 ? '' : 's'}`,
      where: 'Blacksmith',
      cost: `${nf(craftEach * plannedArtifacts.length)} Brimstone`,
      bullets: [
        `Types: ${[...typesCount.entries()].map(([name, n]) => `${name}${n > 1 ? ` ×${n}` : ''}`).join(', ')}.`,
        `${innateStatCopy} + ${socketableStatSlots} socketed Stat Slots (tiers ${statSlotTiers.join(', ')}); the Codex's ${totalStatSlots} includes the innate stat.`,
        `Unlock tiers: ${slotUnlockCopy}. The post-50 extra upgrade opens the Nether Slot.`,
      ],
      items: plannedArtifacts.map((e) => ({
        label: e.label,
        detail: `Target tier ${e.slot.artifact.tier}${e.slot.artifact.extraUpgrade ? ' + extra upgrade' : ''}`,
        stat: `${nf(craftEach)} Brimstone`,
      })),
      claims: [],
    });

    const milestones: { tier: number; phase: GuidePhaseId }[] = [
      { tier: 5, phase: 'story' }, { tier: 10, phase: 'campaign' }, { tier: 15, phase: 'campaign' },
      { tier: 25, phase: 'poststory' }, { tier: 35, phase: 'poststory' }, { tier: 50, phase: 'gate' },
    ];
    let prevTier = 1;
    for (const { tier, phase } of milestones) {
      const eligible = plannedArtifacts.filter((e) => e.slot.artifact.tier >= tier);
      if (eligible.length) {
        const each = upgradeCostBetween(data, prevTier, tier);
        const unlockLabels = data.rules.artifactSlots.filter((r) => r.tier === tier).map((r) => r.label);
        addStep({
          phase,
          kind: 'artifact-tier',
          title: `Upgrade ${eligible.length} Artifact${eligible.length === 1 ? '' : 's'} to tier ${tier}`,
          where: 'Blacksmith',
          cost: `${nf(each * eligible.length)} Brimstone`,
          gate: `Tier ${tier}`,
          bullets: [
            ...(unlockLabels.length ? [`Unlocks: ${unlockLabels.join(', ')}.`] : []),
            tier === 50 ? 'The Artifact Spell Slot is cast automatically according to the Artifact type.' : `Cost covers tier ${prevTier} → ${tier} (${nf(each)} Brimstone each).`,
            ...(tier === 15 ? ['Socket the trait materials listed below into the new Trait Slots.'] : []),
          ],
          items: eligible.map((e) => ({ label: e.label, detail: `tier ${prevTier} → ${tier}`, stat: `${nf(each)} Brimstone` })),
          claims: [],
        });
      }
      prevTier = tier;
    }
    const extraEntries = plannedArtifacts.filter((e) => e.slot.artifact.extraUpgrade);
    if (extraEntries.length) {
      const extraEach = data.rules.artifactCosts.extraUpgrade;
      addStep({
        phase: 'gate',
        kind: 'artifact-tier',
        title: `Add the extra upgrade to ${extraEntries.length} Artifact${extraEntries.length === 1 ? '' : 's'}`,
        where: 'Blacksmith',
        cost: `${nf(extraEach * extraEntries.length)} Brimstone`,
        gate: 'Tier 50 + extra',
        bullets: ['Unlocks the Nether Slot, where a Nether Stone blueprint is socketed.'],
        items: extraEntries.map((e) => ({ label: e.label, detail: 'tier 50 + extra upgrade', stat: `${nf(extraEach)} Brimstone` })),
        claims: [],
      });
    }
  }

  /* --- 5. Artifact stat/trick materials, trait materials, Artifact Spell Slot --- */
  const statUnlockTiers = data.rules.artifactSlots.filter((r) => r.type === 'stat').map((r) => r.tier);
  const trickUnlockTiers = data.rules.artifactSlots.filter((r) => r.type === 'trick').map((r) => r.tier);

  for (const e of plannedArtifacts) {
    e.slot.artifact.statSlots.forEach((modId, si) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      if (!mod) return;
      const tier = statUnlockTiers[si] ?? 3;
      const phase: 'story' | 'campaign' | 'poststory' = tier >= 35 ? 'poststory' : tier >= 10 ? 'campaign' : 'story';
      statNeeds[phase].slots.push({ slotLabel: `Slot ${e.i + 1} · ${e.creatureName}`, modName: mod.name, text: mod.text });
      statNeeds[phase].amber += 5;
    });
    e.slot.artifact.trickSlots.forEach((modId, ti) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      if (!mod) return;
      const tier = trickUnlockTiers[ti] ?? 5;
      const phase: GuidePhaseId = tier >= 25 ? 'poststory' : tier >= 10 ? 'campaign' : 'story';
      const key = `${phase}|${modId}`;
      const need = trickNeeds.get(key) ?? { modId, count: 0, slots: [] };
      need.count += 1;
      need.slots.push(`Slot ${e.i + 1} · ${e.creatureName} · Trick Slot ${['I', 'II'][ti] ?? ti + 1}`);
      trickNeeds.set(key, need);
    });
  }
  // Trait materials apply to every planned Artifact Trait Slot, even when the rest of the Artifact plan is empty
  // (shared build planner links encode the trait but not the Artifact type/tier).
  for (const { slot, i } of slotIndexes) {
    if (!slot.artifactTraitId) continue;
    const trait = index.traitById.get(slot.artifactTraitId);
    if (!trait) continue;
    const creatureName = index.creatureById.get(slot.creatureId!)?.name ?? `Slot ${i + 1}`;
    const need = traitMaterialNeeds.get(trait.id) ?? { trait, count: 0, slots: [] };
    need.count += 1;
    need.slots.push(`Slot ${i + 1} · ${creatureName}`);
    traitMaterialNeeds.set(trait.id, need);
  }

  // Stat Amber steps, one per phase bucket.
  (['story', 'campaign', 'poststory'] as const).forEach((phase) => {
    const need = statNeeds[phase];
    if (!need.slots.length) return;
    const statMod = data.artifactMods.find((m) => m.materialName.toLowerCase().includes('amber'));
    const claims = dedupeClaims(statMod?.acquisition ?? []);
    addStep({
      phase,
      kind: 'artifact-stat',
      title: `Socket ${need.amber} Stat Amber across ${need.slots.length} stat slot${need.slots.length === 1 ? '' : 's'}`,
      where: 'Stat material · Amber (realm loot & shops)',
      bullets: [
        'Each stat slot takes 5 Amber; Amber boosts one stat or a weaker hybrid of two stats, scaling with Artifact tier.',
        `Stat targets: ${need.slots.map((s) => `${s.slotLabel}: ${s.modName}`).join(' · ')}.`,
      ],
      items: need.slots.map((s) => ({ label: s.slotLabel, detail: `${s.modName} — ${s.text}`, stat: '5 Amber' })),
      claims,
    });
  });

  // Trick material steps.
  const sortedTricks = [...trickNeeds.entries()].sort((a, b) => {
    const pa = PHASE_INDEX[a[0].split('|')[0] as GuidePhaseId];
    const pb = PHASE_INDEX[b[0].split('|')[0] as GuidePhaseId];
    return pa - pb || a[0].localeCompare(b[0]);
  });
  for (const [key, need] of sortedTricks) {
    const phase = key.split('|')[0] as GuidePhaseId;
    const mod = index.artModById.get(need.modId);
    if (!mod) continue;
    addStep({
      phase,
      kind: 'artifact-trick',
      title: `Socket ${mod.name} ×${need.count} (${mod.materialName})`,
      where: artifactModWhere(mod.acquisition ?? []),
      bullets: [
        shortText(mod.text, 180),
        'Trick materials drop as realm loot and from chests/shops; socketed into Artifact Trick Slots at the Blacksmith.',
      ],
      items: need.slots.map((s) => ({ label: s, detail: mod.name })),
      claims: mod.acquisition ?? [],
    });
  }

  // Trait materials (Artifact Trait Slot).
  for (const need of traitMaterialNeeds.values()) {
    const trait = need.trait;
    const matName = (trait.materialName || '').trim();
    const countLabel = need.count > 1 ? ` ×${need.count}` : '';
    addStep({
      phase: 'campaign',
      kind: 'artifact-trait',
      title: matName
        ? `Socket trait material ${matName}${countLabel} — ${trait.name}`
        : `Socket a trait for ${trait.name}${countLabel} (Artifact Trait Slot)`,
      where: traitMaterialWhere(trait.acquisition ?? []),
      bullets: [
        `${trait.name}: ${shortText(trait.text, 190)}${trait.doesNotStack ? ' (does not stack)' : ''}`,
        matName
          ? 'Socket the material in the Artifact Trait Slot at the Blacksmith (tier 15+; any Artifact type can hold it).'
          : 'No trait material is documented for this trait in the 2.0 snapshot — Artifact Trait Slot only.',
      ],
      items: need.slots.map((s) => ({ label: s, detail: `Artifact Trait Slot → ${trait.name}` })),
      claims: dedupeClaims(traitMaterialClaims(trait)),
    });
  }

  // Artifact Spell Slot spells (authored plans only).
  const artifactSpellGroups = new Map<string, { spell: Spell; count: number; slots: string[] }>();
  for (const e of plannedArtifacts) {
    const sid = e.slot.artifact.spellSlotId;
    if (!sid) continue;
    const spell = index.spellById.get(sid);
    if (!spell) continue;
    const g = artifactSpellGroups.get(sid) ?? { spell, count: 0, slots: [] };
    g.count += 1;
    g.slots.push(`Slot ${e.i + 1} · ${e.creatureName} (${e.typeName})`);
    artifactSpellGroups.set(sid, g);
    const sn = needSpell(spell);
    sn.artifactCount += 1;
    sn.artifactSlots.push(`Slot ${e.i + 1} · ${e.creatureName}`);
  }
  for (const g of artifactSpellGroups.values()) {
    addStep({
      phase: laterPhase(spellGatePhase(g.spell), 'gate'),
      kind: 'artifact-spell',
      title: `Socket ${g.spell.name} in the Artifact Spell Slot${g.count > 1 ? ` ×${g.count}` : ''}`,
      where: spellWhere(g.spell.acquisition ?? []),
      bullets: [
        shortText(g.spell.text, 170),
        `${g.spell.klass} spell · ${g.spell.charges ?? '?'} charges · cast automatically according to the Artifact type.`,
        'Requires tier-50 Artifacts (the Artifact Spell Slot opens at tier 50).',
      ],
      items: g.slots.map((s) => ({ label: s, detail: g.spell.name })),
      claims: g.spell.acquisition ?? [],
    });
  }

  /* --- 6. Spell Gems --- */
  interface GemEntry { si: number; gi: number; creatureName: string; slot: PartySlot; spell: Spell; gate: GuidePhaseId; propIds: (string | null)[]; }
  const gemEntries: GemEntry[] = [];
  for (const { slot, i } of slotIndexes) {
    const creature = index.creatureById.get(slot.creatureId!);
    slot.gems.forEach((gem, gi) => {
      if (!gem.spellId) return;
      const spell = index.spellById.get(gem.spellId);
      if (!spell) return;
      const maxProps = gem.tier >= 15 ? 3 : gem.tier >= 10 ? 2 : gem.tier >= 5 ? 1 : 0;
      gemEntries.push({
        si: i, gi, creatureName: creature?.name ?? `Slot ${i + 1}`, slot, spell,
        gate: spellGatePhase(spell),
        propIds: gem.propertyIds.slice(0, maxProps),
      });
    });
  }
  // Craft base gems (tier 5) by spell, in the phase where the spell first becomes obtainable.
  const gemSpellGroups = new Map<string, { spell: Spell; gate: GuidePhaseId; count: number; slots: string[] }>();
  for (const g of gemEntries) {
    const grp = gemSpellGroups.get(g.spell.id) ?? { spell: g.spell, gate: g.gate, count: 0, slots: [] };
    grp.count += 1;
    grp.slots.push(`Slot ${g.si + 1} · Gem ${g.gi + 1} (${g.creatureName})`);
    gemSpellGroups.set(g.spell.id, grp);
    const sn = needSpell(g.spell);
    sn.gemCount += 1;
    sn.gemSlots.push(`Slot ${g.si + 1} · Gem ${g.gi + 1}`);
  }
  for (const grp of gemSpellGroups.values()) {
    addStep({
      phase: grp.gate,
      kind: 'gem',
      title: `Craft ${grp.spell.name} Spell Gem${grp.count > 1 ? ` ×${grp.count}` : ''}`,
      where: spellWhere(grp.spell.acquisition ?? []),
      gate: 'Tier 5',
      bullets: [
        `${grp.spell.klass} spell · ${grp.spell.charges ?? '?'} charges. ${shortText(grp.spell.text, 150)}`,
        'Craft Spell Gems at Rhea the Enchanter from a permanent inscription plus Crystal; a gem can only be equipped by a creature of its class (Class Swap overrides that).',
        ...(grp.gate === 'gate' ? ['This is an Avatar Ultimate spell — it becomes available at the Gate of the Gods (RD 240+).'] : []),
        ...(grp.gate === 'guilds' ? ['This spell comes from Guilds / False God bounties — it becomes available at RD 415+.'] : []),
      ],
      items: grp.slots.map((s) => ({ label: s, detail: `${grp.spell.klass} · ${grp.spell.charges ?? '?'} charges` })),
      claims: grp.spell.acquisition ?? [],
    });
  }
  // Gem tier upgrades, bucketed by when each gem is actually obtainable.
  const gemTierTargets: { tier: number; basePhase: GuidePhaseId; propSlot: number }[] = [
    { tier: 10, basePhase: 'campaign', propSlot: 2 },
    { tier: 15, basePhase: 'poststory', propSlot: 3 },
  ];
  for (const { tier, basePhase, propSlot } of gemTierTargets) {
    for (const phase of ['campaign', 'poststory', 'gate', 'guilds'] as GuidePhaseId[]) {
      const eligible = gemEntries.filter((g) => g.slot.gems[g.gi]?.tier >= tier && laterPhase(g.gate, basePhase) === phase);
      if (!eligible.length) continue;
      const bySlot = new Map<number, { name: string; count: number }>();
      for (const g of eligible) {
        const cur = bySlot.get(g.si) ?? { name: g.creatureName, count: 0 };
        cur.count += 1;
        bySlot.set(g.si, cur);
      }
      addStep({
        phase,
        kind: 'gem-tier',
        title: `Upgrade ${eligible.length} Spell Gem${eligible.length === 1 ? '' : 's'} to tier ${tier}`,
        where: 'Rhea the Enchanter',
        gate: `Tier ${tier}`,
        bullets: [
          `Opens property slot ${propSlot} on each gem (tier ${tier}).`,
          'Spell Gem tiers and properties scale with Crystal spent at Rhea the Enchanter.',
        ],
        items: [...bySlot.entries()].map(([si, v]) => ({
          label: `Slot ${si + 1} · ${v.name}`,
          detail: `${v.count} gem${v.count === 1 ? '' : 's'}`,
          stat: `→ tier ${tier}`,
        })),
        claims: [],
      });
    }
  }
  // Gem properties: index 0 -> tier 5/story, 1 -> tier 10/campaign, 2 -> tier 15/poststory; bucket by the gem's own phase.
  const propPhases: GuidePhaseId[] = ['story', 'campaign', 'poststory'];
  const propTiers = [5, 10, 15];
  for (let pi = 0; pi < 3; pi += 1) {
    const basePhase = propPhases[pi];
    for (const phase of ['story', 'campaign', 'poststory', 'gate', 'guilds'] as GuidePhaseId[]) {
      const counts = new Map<string, { count: number; gems: string[] }>();
      for (const g of gemEntries) {
        const pid = g.propIds[pi];
        if (!pid) continue;
        if (laterPhase(g.gate, basePhase) !== phase) continue;
        const cur = counts.get(pid) ?? { count: 0, gems: [] };
        cur.count += 1;
        cur.gems.push(`Slot ${g.si + 1} · Gem ${g.gi + 1} (${g.spell.name})`);
        counts.set(pid, cur);
        const pn = propNeeds.get(pid) ?? { propId: pid, count: 0, gems: [] };
        pn.count += 1;
        pn.gems.push(`Slot ${g.si + 1} · Gem ${g.gi + 1} (${g.spell.name})`);
        propNeeds.set(pid, pn);
      }
      const sortedProps = [...counts.entries()].sort((a, b) => (index.gemPropById.get(a[0])?.name ?? '').localeCompare(index.gemPropById.get(b[0])?.name ?? ''));
      for (const [pid, v] of sortedProps) {
        const prop = index.gemPropById.get(pid);
        if (!prop) continue;
        addStep({
          phase,
          kind: 'gem-prop',
          title: `Add ${prop.name} to ${v.count} Spell Gem${v.count === 1 ? '' : 's'}`,
          where: `${prop.materialName} jewel · ${prop.god} God Shop — ${gemPropFavorLabel(prop)}`,
          gate: `Tier ${propTiers[pi]}`,
          bullets: [
            `${prop.name}: ${shortText(prop.text, 160)}`,
            `Buy the ${prop.materialName} jewel at the ${prop.god} God Shop (${gemPropFavorLabel(prop)}); Experiment Missions can also reward it. Then apply it at Rhea the Enchanter.`,
          ],
          items: v.gems.map((s) => ({ label: s, detail: prop.name })),
          claims: prop.acquisition ?? [],
        });
      }
    }
  }

  /* --- 7. Nether Stones --- */
  for (const { slot, i } of slotIndexes) {
    const n = slot.nether;
    if (!n.enabled) continue;
    const tids = n.traitIds.filter(Boolean) as string[];
    const sids = n.spellIds.filter(Boolean) as string[];
    if (!tids.length && !sids.length && n.extraGemSlots <= 0) continue;
    const traits = tids.map((id) => index.traitById.get(id)).filter((t): t is Trait => !!t);
    const spells = sids.map((id) => index.spellById.get(id)).filter((s): s is Spell => !!s);
    for (const spell of spells) {
      const sn = needSpell(spell);
      sn.netherCount += 1;
    }
    netherNeed.count += 1;
    netherNeed.traits.push(...traits);
    netherNeed.slots.push({
      slotLabel: `Slot ${i + 1} · ${index.creatureById.get(slot.creatureId!)?.name ?? 'Creature'}`,
      traitNames: traits.map((t) => t.name),
      spellNames: spells.map((s) => s.name),
      extra: n.extraGemSlots,
    });
  }
  if (netherNeed.count > 0) {
    const netherClaims = dedupeClaims(netherNeed.traits.flatMap((t) => (t.acquisition ?? []).filter((c) => c.kind === 'nether')));
    addStep({
      phase: 'gate',
      kind: 'nether',
      title: `Chase Nether Stone target rolls on ${netherNeed.count} Artifact${netherNeed.count === 1 ? '' : 's'}`,
      where: 'Nether Slot — random rolls',
      bullets: [
        'Nether Stones roll randomly: the traits, spells and extra gem slots below are targets to chase, not guaranteed picks.',
        'Needs a tier-50 Artifact with the extra upgrade (Nether Slot).',
      ],
      items: netherNeed.slots.map((s) => ({
        label: s.slotLabel,
        detail: [
          s.traitNames.length ? `Traits: ${s.traitNames.join(', ')}` : '',
          s.spellNames.length ? `Spells: ${s.spellNames.join(', ')}` : '',
          s.extra > 0 ? `+${s.extra} extra gem slot` : '',
        ].filter(Boolean).join(' · '),
      })),
      claims: netherClaims,
    });
  }

  /* --- 8. Relics --- */
  const relicRows: ShoppingItem[] = [];
  let pietyTotal = 0;
  for (const plan of build.relics) {
    if (!plan.relicId) continue;
    const relic: Relic | undefined = index.relicById.get(plan.relicId);
    if (!relic) continue;
    const rank = Math.max(1, Math.min(100, plan.rank || 1));
    const cost = relicCostTotal(rank, data);
    pietyTotal += cost.total;
    const bearerName = plan.bearer != null ? index.creatureById.get(build.party[plan.bearer]?.creatureId ?? '')?.name ?? null : null;
    addStep({
      phase: 'poststory',
      kind: 'relic',
      title: `Unlock Relic ${relic.name} (${nf(cost.unlock)} Piety)`,
      where: 'Reliquary — awaken Relic',
      cost: `${nf(cost.unlock)} Piety`,
      bullets: [
        ...(plan.bearer != null
          ? [`Attune to Slot ${plan.bearer + 1}${bearerName ? ` · ${bearerName}` : ''} (free at the Reliquary).`]
          : ['Attune it to its bearer at the Reliquary (free).']),
        `Stat bonus: ${relic.statBonus} (+0.1% per rank to the bearer).`,
        'Requires the Reliquary project, available once the main story is complete (RD 65+).',
      ],
      claims: relic.acquisition ?? [],
    });
    if (rank > 1) {
      addStep({
        phase: rank <= 30 ? 'poststory' : 'gate',
        kind: 'relic',
        title: `Rank ${relic.name} to rank ${rank}`,
        where: 'Reliquary — upgrade with Piety',
        cost: `${nf(cost.upgrades)} Piety`,
        bullets: [`Rank 1 → ${rank}: ${nf(cost.upgrades)} Piety. Perk ranks unlock at ranks 10, 20, … 100.`],
        claims: dedupeClaims((relic.acquisition ?? []).filter((c) => c.kind === 'relic' && /upgrade/i.test(c.label)).slice(0, 1)),
      });
    }
    relicRows.push({
      id: `relic-${relic.id}`,
      name: `Relic ${relic.name}`,
      qty: '×1',
      where: 'Reliquary (RD 65+)',
      cost: `${nf(cost.total)} Piety (unlock + rank ${rank})`,
      note: `Rank ${rank} · ${relic.statBonus}${plan.bearer != null ? ` · attune to Slot ${plan.bearer + 1}${bearerName ? ` (${bearerName})` : ''}` : ''}`,
      claims: relic.acquisition ?? [],
      phase: 'poststory',
    });
  }

  /* --- 9. Cards --- */
  const cardRows: ShoppingItem[] = [];
  let cardsTotal = 0;
  for (const [cardId, tier] of Object.entries(build.cardTargets)) {
    if (!tier) continue;
    const card: CardSet | undefined = index.cardById.get(cardId);
    if (!card) continue;
    const targetTier = Math.max(1, Math.min(3, tier));
    const req = card.tiers.find((t) => t.tier === targetTier)?.required ?? 0;
    cardsTotal += req;
    const phase: GuidePhaseId = targetTier === 1 ? 'poststory' : targetTier === 2 ? 'gate' : 'guilds';
    const dropClaim = (card.acquisition ?? []).find((c) => c.kind === 'card');
    addStep({
      phase,
      kind: 'card',
      title: `Collect ${req} ${card.family} cards (Card Tier ${targetTier})`,
      where: dropClaim ? shortClaimLabel(dropClaim) : `${card.family} card drops`,
      bullets: [
        `Card set completion is account-wide; Tier ${targetTier} unlocks once ${req} ${card.family} cards are collected.`,
        'Cards drop from battles against creatures of the set and rarely from treasure; higher creature Knowledge improves drop odds (rank A is best).',
      ],
      items: card.tiers.filter((t) => t.tier <= targetTier).map((t) => ({
        label: `Tier ${t.tier} · ${t.required} cards`,
        detail: t.text,
      })),
      claims: card.acquisition ?? [],
    });
    cardRows.push({
      id: `card-${card.id}`,
      name: `${card.family} cards`,
      qty: `×${req} cards`,
      where: dropClaim ? shortClaimLabel(dropClaim) : `${card.family} drops`,
      note: `Card Tier ${targetTier}`,
      claims: card.acquisition ?? [],
      phase,
    });
  }

  /* --- 10. Guilds --- */
  const guildRows: ShoppingItem[] = [];
  for (const [gid, rank] of Object.entries(build.guildTargets)) {
    if (!rank) continue;
    const guild = data.reference.guilds.find((g) => g.id === gid) ?? null;
    const guildName = guild?.name ?? gid;
    const claim = guild ? guildClaim(guild, data) : null;
    addStep({
      phase: 'guilds',
      kind: 'guild',
      title: `Reach rank ${rank} in the ${guildName}`,
      where: 'Guilds (unlocked at RD 415+)',
      bullets: guild
        ? [
          `Currency: ${guild.currency} · Receptionist: ${guild.receptionist}.`,
          `Bonuses: ${guild.bonuses.join(', ')}.`,
          `Unlock: ${guild.unlock}`,
        ]
        : ['Guilds unlock at RD 415+.'],
      claims: claim ? [claim] : [],
    });
    guildRows.push({
      id: `guild-${gid}`,
      name: guildName,
      qty: `rank ${rank}`,
      where: 'Guilds (RD 415+)',
      note: guild ? `Currency: ${guild.currency} · Bonuses: ${guild.bonuses.join(', ')}` : undefined,
      claims: claim ? [claim] : [],
      phase: 'guilds',
    });
  }

  /* --- 11. Anointments --- */
  const anointmentRows: ShoppingItem[] = [];
  for (const id of build.anointments) {
    const perk = index.perkById.get(id);
    if (!perk) continue;
    const claims = (perk.acquisition ?? []).filter((c) => c.kind === 'anointment' || c.kind === 'falseGod');
    const gods = claims.filter((c) => c.kind === 'falseGod').map((c) => c.label.replace(/^False God Anointment pool\s*[—–-]\s*/i, '').trim());
    const where = gods.length ? `False God bounty — ${joinLabels(gods, 3)}` : 'False God bounty (Guilds)';
    addStep({
      phase: 'guilds',
      kind: 'anointment',
      title: `Unlock Anointment: ${perk.name}`,
      where,
      bullets: [
        shortText(perk.text, 170),
        'Pick it as a reward from a False God bounty once Guilds are unlocked (RD 415+). Using it does not require its home specialization.',
      ],
      claims,
    });
    anointmentRows.push({
      id: `anointment-${perk.id}`,
      name: perk.name,
      qty: '×1',
      where: `False God bounty${gods.length ? ` (${gods.length} eligible False God${gods.length === 1 ? '' : 's'})` : ''}`,
      note: shortText(perk.text, 140),
      claims,
      phase: 'guilds',
    });
  }

  /* --- 12. Ascension (only when this build actually buys the Ascension perk) --- */
  if (ascensionPerks.length) {
    const ascNames = ascensionPerks.map((x) => x.perk.name);
    addStep({
      phase: 'ascension',
      kind: 'ascension',
      title: `Ascend ${spec?.name ?? 'the specialization'}`,
      where: 'Gate of the Gods (RD 240+)',
      bullets: [
        'Defeat all 30 gods at Difficulty 10 or higher at the Gate of the Gods using this specialization (Caliban optional).',
        'Ascension is a requirement gate and a floor, not the finish line — deep pushes continue past RD 540.',
      ],
      claims: [],
    });
    const total = ascensionPerks.reduce((sum, x) => sum + x.rank * x.perk.costPerRank, 0);
    addStep({
      phase: 'ascension',
      kind: 'perk',
      title: `Buy Ascension perk${ascensionPerks.length === 1 ? '' : 's'} in pick order: ${ascNames.join(', ')}`,
      where: 'Specialization perk tree (after Ascension)',
      cost: `${nf(total)} perk points`,
      bullets: [
        'Ascension perks only become purchasable after ascending the specialization.',
        ...(ascensionPerks.length > 1 ? [`Recommended pick order: ${ascensionPerks.map(({ perk, order }) => `#${order} ${perk.name}`).join(' → ')}.`] : []),
      ],
      items: ascensionPerks.map(({ perk, rank, order }) => ({
        label: `#${order} ${perk.name}${rank > 1 ? ` ×${rank}` : ''}`,
        detail: shortText(perk.text, 170),
        stat: `${nf(rank * perk.costPerRank)} pts`,
      })),
      claims: dedupeClaims([perkSpecClaim(ascensionPerks[0].perk)]),
    });
  }

  /* --- Shopping list aggregation --- */
  const shop = new Map<ShopCategory, ShoppingItem[]>();
  for (const c of SHOP_CATEGORIES) shop.set(c, []);
  const pushShop = (category: ShopCategory, item: Omit<ShoppingItem, 'id'> & { id?: string }) => {
    const list = shop.get(category)!;
    list.push({ ...item, id: item.id ?? `${category}-${list.length}` });
  };

  if (spec) {
    pushShop('Unlock', {
      id: 'spec-unlock', name: `Unlock ${spec.name} specialization`, qty: '×1', where: specWhere(spec),
      claims: spec.unlock ?? [], phase: 'unlock',
    });
  }
  if (ascensionPerks.length) {
    pushShop('Unlock', {
      id: 'ascension-unlock', name: `Ascend ${spec?.name ?? 'specialization'}`, qty: '×1',
      where: 'Gate of the Gods — 30 gods at Difficulty 10+', claims: [], phase: 'ascension',
    });
  }

  for (const need of sortedCreatureNeeds) {
    const c = need.creature;
    const noteParts: string[] = [];
    if (need.primarySlots.length) noteParts.push(`Party: ${need.primarySlots.map((i) => `Slot ${i + 1}`).join(', ')}`);
    if (need.partnerFor.length) noteParts.push(`Fusion partner for ${need.partnerFor.join(', ')}`);
    pushShop('Creatures', {
      id: `creature-${c.id}`, name: c.name, qty: `×${need.count}`, where: creatureWhere(c.acquisition ?? []),
      note: noteParts.join(' · '), claims: c.acquisition ?? [], phase: need.phase,
    });
  }

  for (const need of traitMaterialNeeds.values()) {
    const matName = (need.trait.materialName || '').trim();
    pushShop('Traits & materials', {
      id: `traitmat-${need.trait.id}`,
      name: matName ? `${matName} (${need.trait.name})` : `${need.trait.name} trait (Artifact Trait Slot)`,
      qty: `×${need.count}`,
      where: traitMaterialWhere(need.trait.acquisition ?? []),
      note: 'Artifact Trait Slot material',
      claims: dedupeClaims(traitMaterialClaims(need.trait)),
      phase: 'campaign',
    });
  }
  const amberStatCount = plannedArtifacts.reduce((sum, e) => sum + e.slot.artifact.statSlots.filter(Boolean).length, 0);
  if (amberStatCount > 0) {
    const statMod = data.artifactMods.find((m) => m.materialName.toLowerCase().includes('amber'));
    const totalAmber = amberStatCount * 5;
    pushShop('Traits & materials', {
      id: 'stat-amber', name: 'Amber (stat material)', qty: `×${nf(totalAmber)} (5 × ${amberStatCount} stat slot${amberStatCount === 1 ? '' : 's'})`,
      where: 'Stat material · realm loot & shops', note: 'Amber boosts one stat or a weaker hybrid, scaling with Artifact tier',
      claims: dedupeClaims(statMod?.acquisition ?? []), phase: 'story',
    });
  }
  const trickShopTotals = new Map<string, { modId: string; count: number; phase: GuidePhaseId }>();
  for (const [key, need] of trickNeeds) {
    const phase = key.split('|')[0] as GuidePhaseId;
    const cur = trickShopTotals.get(need.modId);
    if (cur) cur.count += need.count;
    else trickShopTotals.set(need.modId, { modId: need.modId, count: need.count, phase });
  }
  for (const t of trickShopTotals.values()) {
    const mod = index.artModById.get(t.modId);
    if (!mod) continue;
    pushShop('Traits & materials', {
      id: `trick-${mod.id}`, name: `${mod.materialName} (${mod.name})`, qty: `×${t.count}`,
      where: artifactModWhere(mod.acquisition ?? []), note: 'Trick Slot material', claims: mod.acquisition ?? [], phase: t.phase,
    });
  }

  const brimstoneBreakdown = plannedArtifacts.length
    ? plannedArtifacts.reduce((acc, e) => {
      const cost = artifactCost(e.slot.artifact.tier, e.slot.artifact.extraUpgrade, data);
      return {
        craft: acc.craft + data.rules.artifactCosts.craft,
        upgrades: acc.upgrades + (cost.tierCost - data.rules.artifactCosts.craft),
        extra: acc.extra + cost.extraUpgrade,
        total: acc.total + cost.total,
      };
    }, { craft: 0, upgrades: 0, extra: 0, total: 0 })
    : { craft: 0, upgrades: 0, extra: 0, total: 0 };
  if (brimstoneBreakdown.total > 0) {
    pushShop('Artifacts', {
      id: 'brimstone', name: 'Brimstone (Artifact crafting + upgrades)', qty: `${nf(brimstoneBreakdown.total)} total`, where: 'Blacksmith',
      note: `Craft ${nf(brimstoneBreakdown.craft)} · tier upgrades ${nf(brimstoneBreakdown.upgrades)} · extra upgrades ${nf(brimstoneBreakdown.extra)}`,
      claims: [], phase: 'story',
    });
  }
  if (netherNeed.count > 0) {
    pushShop('Artifacts', {
      id: 'nether-stones', name: 'Nether Stones (random target rolls)', qty: `×${netherNeed.count}`, where: 'Nether Slot — random rolls',
      note: netherNeed.slots.map((s) => [
        s.traitNames.join('/'), s.spellNames.join('/'), s.extra > 0 ? `+${s.extra} gem slot` : '',
      ].filter(Boolean).join(' · ')).filter(Boolean).join(' | '),
      claims: dedupeClaims(netherNeed.traits.flatMap((t) => (t.acquisition ?? []).filter((c) => c.kind === 'nether'))),
      phase: 'gate',
    });
  }

  for (const sn of spellNeeds.values()) {
    const parts: string[] = [];
    if (sn.gemCount > 0) parts.push(`${sn.gemCount} gem${sn.gemCount === 1 ? '' : 's'}`);
    if (sn.artifactCount > 0) parts.push(`${sn.artifactCount} Artifact Spell Slot${sn.artifactCount === 1 ? '' : 's'}`);
    if (sn.netherCount > 0) parts.push(`${sn.netherCount} Nether target${sn.netherCount === 1 ? '' : 's'}`);
    pushShop('Spell Gems', {
      id: `spell-${sn.spell.id}`, name: sn.spell.name, qty: `×${parts.join(' + ')}`,
      where: spellWhere(sn.spell.acquisition ?? []), note: `${sn.spell.klass} spell · ${sn.spell.charges ?? '?'} charges`,
      claims: sn.spell.acquisition ?? [], phase: spellGatePhase(sn.spell),
    });
  }
  for (const pn of propNeeds.values()) {
    const prop = index.gemPropById.get(pn.propId);
    if (!prop) continue;
    pushShop('Spell Gems', {
      id: `prop-${prop.id}`, name: `${prop.materialName} jewel — ${prop.name}`, qty: `×${pn.count}`,
      where: `${prop.god} God Shop — ${gemPropFavorLabel(prop)}`,
      note: `Adds ${prop.name} to ${pn.count} Spell Gem${pn.count === 1 ? '' : 's'} at Rhea the Enchanter`,
      claims: prop.acquisition ?? [], phase: 'story',
    });
  }

  for (const r of relicRows) pushShop('Relics', r);
  for (const c of cardRows) pushShop('Cards', c);
  for (const g of guildRows) pushShop('Guild', g);

  for (const { perk, rank, order } of normalPerks) {
    pushShop('Perks & Anointments', {
      id: `perk-${perk.id}`, name: perk.name, qty: `${rank} rank${rank === 1 ? '' : 's'} · ${nf(rank * perk.costPerRank)} pts`,
      where: 'Specialization perk tree',
      note: `Pick order #${order} · ${shortText(perk.text, 140)}`, claims: [], phase: 'unlock',
    });
  }
  for (const { perk, rank, order } of ascensionPerks) {
    pushShop('Perks & Anointments', {
      id: `perk-${perk.id}`, name: `${perk.name} (Ascension perk)`, qty: `${rank} rank${rank === 1 ? '' : 's'} · ${nf(rank * perk.costPerRank)} pts`,
      where: 'Specialization perk tree (after Ascension)',
      note: `Pick order #${order} · ${shortText(perk.text, 140)}`, claims: [], phase: 'ascension',
    });
  }
  for (const a of anointmentRows) pushShop('Perks & Anointments', a);

  const shopping: ShoppingGroup[] = SHOP_CATEGORIES
    .map((category) => ({ category, items: shop.get(category)! }))
    .filter((g) => g.items.length > 0);

  const totals: GuideTotals = {
    brimstone: brimstoneBreakdown.total,
    piety: pietyTotal,
    perkPoints: perks.reduce((sum, x) => sum + x.rank * x.perk.costPerRank, 0),
    cards: cardsTotal,
    creatures: creatureNeeds.size,
    creatureCopies: [...creatureNeeds.values()].reduce((sum, n) => sum + n.count, 0),
    fusions: fusionPairs,
    relics: relicRows.length,
    anointments: anointmentRows.length,
    guildTargets: guildRows.length,
  };

  /* --- Origin + external links --- */
  let origin: GuideOrigin;
  if (shared) {
    origin = {
      kind: 'shared',
      name: shared.name,
      author: shared.author,
      credit: shared.credit,
      reviewer: shared.reviewer,
      reviewedAt: shared.reviewedAt,
      reviewerNote: shared.reviewerNote ?? '',
      approvedAt: shared.approvedAt,
      sourceUrl: shared.sourceUrl ?? undefined,
      plannerUrl: shared.plannerUrl ?? undefined,
      stageLabel: shared.stageLabel,
      rd: shared.rd,
      description: shared.description ?? '',
      mandatory: shared.mandatory ?? '',
      setup: shared.setup ?? '',
      gate: shared.gate ?? '',
      weakness: shared.weakness ?? '',
      whenToUse: shared.whenToUse ?? '',
      turnOrder: shared.turnOrder ?? '',
      macros: shared.macros ?? '',
      statPriorities: shared.statPriorities ?? '',
      matchups: shared.matchups ?? '',
      changelog: shared.changelog ?? '',
      contentWarnings: Array.isArray(shared.contentWarnings)
        ? shared.contentWarnings.filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        : [],
      anointNotes: shared.anointNotes ?? '',
      relicNotes: shared.relicNotes ?? '',
      provenanceNote: shared.provenanceNote ?? '',
      missing: Array.isArray(shared.extras?.missing) ? shared.extras.missing : [],
    };
  } else if (atlasResolved && atlasResolved.stage) {
    const guide = atlasResolved.guide;
    const stage: AtlasGuideStage = atlasResolved.stage;
    const effCommentary = (key: GuideCommentaryKey): string =>
      (stage.commentary && typeof stage.commentary[key] === 'string' ? stage.commentary[key] : undefined)
      ?? guide.commentary?.[key]
      ?? '';
    const stageId = stage.id;
    const stageLabel = ATLAS_STAGE_META[stageId]?.stageLabel ?? stageLabelFor(stageId);
    origin = {
      kind: 'atlas',
      name: guide.name,
      author: guide.curator,
      credit: guide.curator,
      guideId: guide.id,
      guideSlug: guide.slug,
      guideName: guide.name,
      stageId,
      stageLabel,
      rd: stage.rdTarget,
      description: guide.summary,
      setup: guide.overview,
      turnOrder: effCommentary('turnOrder'),
      macros: effCommentary('macros'),
      statPriorities: effCommentary('statPriorities'),
      matchups: effCommentary('matchups'),
      weakness: effCommentary('weakness'),
      whenToUse: effCommentary('whenToUse'),
      gate: effCommentary('gate'),
      mandatory: effCommentary('mandatory'),
      anointNotes: effCommentary('anointNotes'),
      relicNotes: effCommentary('relicNotes'),
      changelog: effCommentary('changelog'),
      contentWarnings: [],
      curator: guide.curator,
      guideRevision: guide.revision,
      evidence: evidenceLabel(guide.evidence),
      evidenceLabel: evidenceLabel(guide.evidence),
      evidenceSummary: guide.evidence.summary,
      knownModelGaps: [...(guide.evidence.knownModelGaps ?? [])],
      provenanceNote: `Atlas build guide · revision ${guide.revision} · evidence ${guide.evidence.verification}.`,
      missing: [],
    };
  } else {
    origin = {
      kind: 'custom',
      missing: [],
    };
  }

  const linkMap = new Map<string, string>();
  for (const steps of phaseSteps.values()) {
    for (const step of steps) {
      for (const c of step.claims) {
        if (!c.evidenceUrl) continue;
        if (!linkMap.has(c.evidenceUrl)) linkMap.set(c.evidenceUrl, linkLabelFromUrl(c.evidenceUrl));
      }
    }
  }
  const links: GuideLink[] = [...linkMap.entries()].map(([url, label]) => ({ label, url }));

  const phases = GUIDE_PHASES
    .map((meta) => ({ meta, steps: phaseSteps.get(meta.id)! }))
    .filter((p) => p.steps.length > 0);

  const empty = phases.length === 0 && shopping.length === 0;

  return { phases, shopping, totals, origin, community: origin, links, spec, empty };
}

interface CreatureNeed {
  name: string;
  creature: Creature;
  phase: GuidePhaseId;
  rd: number | null;
  primarySlots: number[];
  partnerFor: string[];
  count: number;
}
