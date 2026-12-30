import type { BuildContext } from './sim/buildContext';
import type { DifficultyApplication } from './sim/difficulty';
import type { InstabilityMetadata } from './sim/instability';
import type { ObjectiveEvaluation } from './sim/objectives';

export type Confidence = 'verified' | 'official' | 'community' | 'unknown';
export type ClassName = 'Chaos' | 'Death' | 'Life' | 'Nature' | 'Sorcery';

export interface SourceClaim {
  kind: string;
  label: string;
  detail?: string;
  evidence: string;
  confidence: Confidence;
  evidenceUrl?: string;
  location?: string;
  cost?: string;
  prerequisites?: string;
}

export interface SourceRegistryEntry {
  id: string;
  label: string;
  kind: string;
  url?: string;
}

export interface Creature {
  id: string;
  name: string;
  family: string;
  race: string;
  klass: string;
  baseStats: { health: number; attack: number; intelligence: number; defense: number; speed: number; total: number } | null;
  traitName: string;
  traitId: string;
  materialName: string;
  materialId: string;
  sprite: string | null;
  isNew2_0: boolean;
  masteryTrait: string;
  /** Wiki Realm Depth for this creature (null when not listed, e.g. Avatars or creatures without a wiki page). */
  realmDepth?: number | null;
  acquisition: SourceClaim[];
  hasStats: boolean;
}

export interface Trait {
  id: string;
  name: string;
  text: string;
  textConfidence: 'verified' | 'community';
  class: string;
  family: string;
  creature: string;
  materialName: string;
  materialId: string;
  slots: string[];
  doesNotStack: boolean;
  tags: Record<string, string[]>;
  acquisition: SourceClaim[];
}

export interface Material {
  id: string;
  name: string;
  owners: string[];
  traits: string[];
  acquisition: SourceClaim[];
  searchBlob?: string;
}

export interface Spell {
  id: string;
  name: string;
  text: string;
  textConfidence: 'verified' | 'community';
  klass: string;
  charges: number | null;
  isNew2_0: boolean;
  tags: Record<string, string[]>;
  acquisition: SourceClaim[];
  legacyApiOnly?: boolean;
}

export interface Spec {
  id: string;
  name: string;
  abbreviation: string;
  description: string;
  unlockText: string;
  unlock: SourceClaim[];
  perkIds: string[];
  isNew2_0: boolean;
  isChallenge: boolean;
  starterAllowed: boolean;
  /** Unique party creature guaranteed while this specialization is active (e.g. Animator → Animatus). */
  signatureCreatureId?: string;
}

export interface Perk {
  id: string;
  name: string;
  text: string;
  textConfidence: 'verified' | 'community';
  specName: string;
  specId: string;
  ranks: number;
  costPerRank: number;
  ascension: boolean;
  anointmentEligible: boolean;
  anointmentExcludedBy2_0: boolean;
  tags: Record<string, string[]>;
  acquisition: SourceClaim[];
}

export interface RelicRank {
  rank: number;
  text: string;
}

export interface Relic {
  id: string;
  name: string;
  title: string;
  god: string;
  statBonus: string;
  ranks: RelicRank[];
  acquisition: SourceClaim[];
}

export interface CardTier {
  tier: number;
  required: number;
  text: string;
}

export interface CardSet {
  id: string;
  family: string;
  tiers: CardTier[];
  acquisition: SourceClaim[];
}

export interface ArtifactMod {
  id: string;
  key: string;
  name: string;
  text: string;
  category: 'stat' | 'trick' | 'trait' | 'spell';
  slotType: string;
  materialName: string;
  stats: string[];
  acquisition: SourceClaim[];
}

export interface GemProp {
  id: string;
  key: string;
  name: string;
  text: string;
  materialName: string;
  god: string;
  /** Favor Rank required at the god's shop (1 Emblem in 2.0); absent on legacy records. */
  favorRank?: number;
  acquisition: SourceClaim[];
}

export interface ArtifactType {
  id: string;
  name: string;
  stat: string;
  trigger: string;
  proc: number;
  note: string;
}

export interface ArtifactSlotRule {
  id: string;
  type: 'stat' | 'trick' | 'trait' | 'spell' | 'nether';
  label: string;
  tier: number;
  requiresExtraUpgrade?: boolean;
}

export interface RulesData {
  meta: { snapshot: string; ruleset: string; sources: SourceRegistryEntry[] };
  artifactTypes: ArtifactType[];
  artifactSlots: ArtifactSlotRule[];
  artifactCosts: {
    craft: number;
    tierUpgrade: { from: number; cost: number; to: number }[];
    extraUpgrade: number;
    cumulativeTo50: number;
    cumulativeAll: number;
    note: string;
  };
  artifactRules: {
    maxTier: number;
    extraUpgradeMax: string;
    statSlotsDocumented: number;
    statSlotDiscrepancy: string;
    /** One innate artifact-type stat line (not a socket); the Codex total includes it. */
    innateStatSlot: number;
    /** Socketable Stat Slots unlocked at tiers 3, 10 and 35. */
    statSlotsSocketable: number;
    statSlotsTotal: number;
    statSlotExplanation: string;
    trickSlots: number;
    traitSlots: number;
    spellSlots: number;
    netherSlots: number;
    unsocketing: string;
    artifactSpellSlot: string;
    classStrengthCap2_0: string;
    palette?: string;
  };
  spellGemRules: {
    defaultSlots: number;
    maxTier: number;
    propertyTiers: number[];
    duplicateRule: string;
    classRule: string;
    notes: string;
    crafting: string;
    uniqueSpells: string;
  };
  netherStoneRules: {
    maxTraits: number;
    maxSpells: number;
    traitRarityCost: number;
    spellRarityCost: number;
    estimatedMaxSpellSlots: number;
    notes: string[];
  };
  relicRules: {
    unlockCostPiety: number;
    upgradeCostFormula: string;
    upgradeNote: string;
    perkRanks: number[];
    statBonusPerRankPct: number;
    maxPerkRank: number;
    attunement: string;
    unlockProject: string;
    pietySources: string;
  };
  anointmentRules: {
    baseCap: number;
    excludedPerks: string[];
    nonAnointmentPerks: string[];
    nonAnointmentNote?: string;
    eligibilityRule?: string;
    royal: { highbornExtra: number; highbornAscensionExtra: number; masterOfAllExtra: number };
    sources: string;
    sourceKind: string;
  };
  positionalPerks?: PositionalPerkRule[];
  personalities?: PersonalityRule[];
  traitRules: { sources: string[]; fusion: string; stackNote: string; materialUse: string };
  teamRules: { partySize: number; perkPointRule: string; notACombatEngine: string };
  sourceRegistry: SourceRegistryEntry[];
}

/** Curated positional perk: disabled when the subject creature is in its target party slot. */
export interface PositionalPerkRule {
  perkId: string;
  subjectCreatureId: string;
  /** 1-based party slot targeted by the perk (2..6). */
  targetPartySlot: number;
}

export type PersonalityStat = 'health' | 'attack' | 'intelligence' | 'defense' | 'speed';

/**
 * Curated personality rule from rules.personalities (mapped 1:1 from the in-game
 * Codex personality pages: +40% growth to boostStat, 20% growth to penaltyStat,
 * 30% neutral growth to the other three stats).
 */
export interface PersonalityRule {
  id: string;
  name: string;
  boostStat: PersonalityStat;
  penaltyStat: PersonalityStat;
}

export interface Guild {
  id: string;
  name: string;
  currency: string;
  receptionist: string;
  bonuses: string[];
  unlock: string;
}

export interface FalseGod {
  name: string;
  bountyCost: string;
  specs: string[];
  inscriptions: string[];
}

export interface ReferenceRealmObjectEncounter {
  race: string;
  object: string;
}

export interface ReferenceRealm {
  name: string;
  god: string;
  classes: string[];
  roamingRaces: string[];
  objectEncounters: ReferenceRealmObjectEncounter[];
  godShopRaces: string[];
  sourceUrl?: string;
}

export interface ReferenceData {
  guilds: Guild[];
  guildNotes: string;
  falseGods: FalseGod[];
  falseGodNotes: string[];
  godsAndRealms: { god: string; realm: string }[];
  godsAndRealmsNote: string;
  avatars: { avatar: string; godspawn: string; realm: string; ultimateSpell: string; dumplingSkin: string }[];
  realmProperties: { tag?: string; target: string; name: string; text: string; hidden: boolean }[];
  realmPropertiesNote?: string;
  nemesisModifiers: { name: string; text: string }[];
  statuses: { id: string; name: string; kind: string; text: string; meta: Record<string, unknown> }[];
  minions: { id: string; name: string; text: string; meta: Record<string, unknown> }[];
  favorRanks: { rank: number | null; favorNeeded: number | null; totalFavor: number | null }[];
  realms?: ReferenceRealm[];
  realmsNote?: string;
}

export interface ScenarioEnemySpec {
  creatureId: string | null;
  fusionId?: string | null;
  traitIds?: string[];
  gems?: { spellId: string; tier: number; propertyIds?: string[] }[];
  level?: number | null;
  statScale?: number;
  isBoss?: boolean;
  label?: string;
  proxyStats?: { health: number; attack: number; intelligence: number; defense: number; speed: number } | null;
  proxyClass?: string | null;
  /** Optional explicit enemy artifact tier override (1-50); missing = modeled from Realm Depth. */
  artifactTier?: number | null;
}

export interface ScenarioWave {
  label?: string;
  enemies: ScenarioEnemySpec[];
}

export interface ScenarioProvenanceClaim {
  kind: string;
  label: string;
  detail?: string;
  evidence: string;
  confidence: string;
  sourceRef?: string;
  sourceUrl?: string;
}

export interface ScenarioTraitTier {
  tier: number;
  text: string;
}

export interface ScenarioMaterialRef {
  id: string;
  name: string;
  tier: number;
}

export interface ScenarioNetherMember {
  name: string;
  klass: string;
  race: string;
}

export interface ScenarioFalseGodPart {
  name: string;
  behavior: string;
}

export interface ScenarioDuplicateGroup {
  creatureId: string;
  name: string;
  count: number;
}

export interface ScenarioOffRaceGuest {
  creatureId: string;
  name: string;
  family?: string;
  count: number;
}

export interface ScenarioEncounterSource {
  kind?: string;
  realm?: string;
  object?: string;
  race?: string;
  count?: number;
  sourceUrl?: string;
}

export interface ScenarioGateModifiers {
  indirectDamageReductionPct?: number;
}

export interface ScenarioGateSpecialFoe {
  name: string;
  traitId: string;
  traitName: string;
  traitText: string;
  note: string;
  sourceUrl?: string;
}

export interface ScenariosMeta {
  snapshot: string;
  ruleset: string;
  gameBuildId: string;
  counts: Record<string, number>;
  gateModifiers?: ScenarioGateModifiers;
  gateSpecialFoes?: ScenarioGateSpecialFoe[];
  realmInstability?: {
    name: string;
    aliases?: string[];
    min: number;
    max: number;
    off: number;
    unlockRealmDepth?: number;
    documentedEffects?: string[];
    modeling?: {
      enemyFusion?: string;
      realmProperties?: string;
      notModeled?: string[];
    };
    researchFile?: string;
  };
  notes?: string[];
}

export interface ScenarioSchemaFlags {
  proxy?: boolean;
  syntheticRoster?: boolean;
  dataBackedEnemies?: boolean;
  profileReference?: boolean;
}

export interface ScenarioDef {
  id: string;
  name: string;
  category: 'realm' | 'story' | 'nether' | 'gate' | 'master' | 'falsegod';
  group?: string;
  realm?: string | null;
  realmDepth?: number | null;
  tier?: number | null;
  difficulty?: number | null;
  description: string;
  confidence: 'verified' | 'template' | 'profile' | 'derived' | 'proxy';
  statsPolicy: 'data-backed' | 'mixed' | 'proxy' | 'profile-only';
  objective: 'clear';
  allyLevel?: number | null;
  enemyLevel?: number | null;
  waves: ScenarioWave[];
  tags?: string[];
  provenance?: ScenarioProvenanceClaim[];
  unmodeled?: string[];
  notes?: string;
  /* Documented reference profiles (optional; not all entries are simulatable waves). */
  mechanics?: string[];
  klass?: string;
  race?: string;
  members?: ScenarioNetherMember[];
  traitName?: string;
  traitTiers?: ScenarioTraitTier[];
  traitMaterials?: ScenarioMaterialRef[];
  tierMaterial?: ScenarioMaterialRef;
  strategy?: string;
  fixedTeamNotes?: string[];
  bodyPartCount?: number;
  parts?: ScenarioFalseGodPart[];
  sourceUrl?: string;
  avatarBacked?: boolean;
  avatarCreatureId?: string;
  avatarName?: string;
  avatarClass?: string;
  avatarBaseStats?: { health: number; attack: number; intelligence: number; defense: number; speed: number };
  ultimateSpell?: string;
  ultimateSpellId?: string;
  traitId?: string;
  traitText?: string;
  gateModifiers?: ScenarioGateModifiers;
  companionPool?: string[];
  companionPoolSize?: number;
  companionSample?: string[];
  masterName?: string;
  wikiAuthor?: string;
  masteryTraitId?: string;
  masteryTraitName?: string;
  duplicateCreatureIds?: string[];
  duplicateGroups?: ScenarioDuplicateGroup[];
  duplicateCount?: number;
  offRaceGuests?: ScenarioOffRaceGuest[];
  guestCount?: number;
  raceChangeTraitIds?: string[];
  encounterSource?: ScenarioEncounterSource;
  packPoolKind?: string;
  /** Labeled proxy coverage template flags (real creatures in a synthetic roster / template). */
  proxy?: boolean;
  proxyKind?: string;
  proxySource?: string;
  sourceProfileId?: string;
  schemaFlags?: ScenarioSchemaFlags;
}

export interface ScenariosData {
  meta: ScenariosMeta;
  scenarios: ScenarioDef[];
  notes?: string[];
}

export interface CoverageBySource {
  gameOnly: number;
  wikiOnly: number;
  gameAndWiki: number;
  unknownOnly: number;
}

export interface Coverage {
  total: number;
  sourced: number;
  unknownOnly: number;
  bySource?: CoverageBySource;
  withStats?: number;
  readiness?: Record<string, number>;
}

export interface TextConfidenceCounts {
  traitsVerified: number;
  traitsTotal: number;
  spellsVerified: number;
  spellsTotal: number;
  perksVerified: number;
  perksTotal: number;
  cardEffectsVerified: number;
  cardEffectsTotal: number;
  relicRanksVerified: number;
  relicRanksTotal: number;
  artifactModsVerified: number;
  artifactModsTotal: number;
  gemPropsVerified: number;
  gemPropsTotal: number;
}

export interface MetaData {
  name: string;
  version: string;
  ruleset: string;
  snapshot: string;
  generatedAt: string;
  steamBuildId: string;
  gameCapturedAt: string;
  wikiFetchedAt?: string;
  gameTables: Record<string, { entries: number; sourceSha256: string; sourceBytes: number }>;
  counts: Record<string, number>;
  coverage: Record<string, Coverage>;
  textConfidence: TextConfidenceCounts;
  gaps: string[];
  sourceRegistry: SourceRegistryEntry[];
  snapshotNotes: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Shared builds (owner-approved public submissions only)
// ---------------------------------------------------------------------------
/** Optional deterministic-engine evidence summary attached to approved shared records. */
export interface SharedBuildEvidence {
  kind: 'simulated';
  generatedAt: string;
  dataVersion: string;
  coverage: {
    exact: number;
    approx: number;
    unmodeled: number;
    exactPct: number;
    approxPct: number;
    modeledPct: number;
    unmodeledPct: number;
  };
  dummy: {
    expectedDamage: number;
    ttkTurns: number | null;
    speed: number;
    consistencyPct: number;
  };
  enemy: {
    survivabilityPct: number;
    control: number;
    reliabilityPct: number;
    ttkTurns: number | null;
    enemyHpRemainingPct?: number;
  };
  score?: number;
  assumptionsCount?: number;
}

/** Optional GitHub issue reaction snapshot (submission issue only). */
export interface SharedBuildReactions {
  up: number;
  down: number;
  heart: number;
  laugh: number;
  hooray: number;
  confused: number;
  rocket: number;
  eyes: number;
  total: number;
  net: number;
  capturedAt: string;
}

/** One published revision entry recorded on a revised shared build. */
export interface SharedBuildRevision {
  revision: number;
  submissionId?: string;
  approvedAt?: string;
  supersedes?: string;
  title?: string;
}

export interface SharedBuildExtras {
  fusionCount: number;
  anointmentCount: number;
  relicCount: number;
  netherTraitCount: number;
  artifactTraitCount: number;
  /** Number of creatures planned in the party (0-6). */
  creatureCount: number;
  missing: string[];
}

export interface SharedBuildRecord {
  /** Stable id, e.g. "shared:chain-lightning-evoker". */
  id: string;
  slug: string;
  /** Packet reference id for local receipts. */
  submissionId?: string | null;
  /** Public title. */
  name: string;
  /** Build name used when a copy is added to Saved builds, e.g. "Evoker — Chain Lightning Evoker". */
  buildName: string;
  specId: string | null;
  specName: string | null;
  anySpec: boolean;
  stage: 'story' | 'post-story' | 'gotg' | 'guilds' | 'unknown';
  stageLabel: string;
  rd: number | null;
  experimental: boolean;
  tags: string[];
  /** Public submitter credit name. */
  author: string;
  credit: string;
  description: string;
  whenToUse?: string;
  mandatory?: string;
  gate?: string;
  weakness?: string;
  setup?: string;
  anointNotes?: string;
  relicNotes?: string;
  /** Author commentary on turn order. */
  turnOrder?: string;
  /** Author commentary on macro / combo lines. */
  macros?: string;
  /** Author commentary on stat priorities. */
  statPriorities?: string;
  /** Author commentary on matchups and problem encounters. */
  matchups?: string;
  /** Author revision history / changelog. */
  changelog?: string;
  contentWarnings?: string[];
  /** Reviewer display name, e.g. "IrulanSB". */
  reviewer: string;
  reviewerNote?: string;
  reviewedAt: string;
  approvedAt: string;
  publishedRevision: number;
  /** Submission GitHub issue number; reactions from pending carry over to the approved build. */
  issueNumber?: number;
  /** Optional simulated-engine evidence summary (not a verified game measurement). */
  evidence?: SharedBuildEvidence;
  /** Optional bundled/snapshot GitHub reaction counts (offline fallback). */
  reactions?: SharedBuildReactions;
  /** Optional slug/id/ref of the revision this record supersedes. */
  supersedes?: string;
  /** Optional compact revision history. */
  revisionHistory?: SharedBuildRevision[];
  /** Optional source post/video. */
  sourceUrl?: string | null;
  /** Optional provenance planner link. */
  plannerUrl?: string | null;
  provenanceNote: string;
  build: Build;
  extras: SharedBuildExtras;
}

export interface SharedBuildLibrary {
  meta: {
    schemaVersion: number;
    generatedAt: string;
    count: number;
    reviewPolicy: string;
    note: string;
  };
  builds: SharedBuildRecord[];
}

// ---------------------------------------------------------------------------
// Stage planning presets (shared by optimizer stage presets and Upgrade targets)
// ---------------------------------------------------------------------------
/** Stage planning preset id: Early / Mid / Late / Gate / Endgame. */
export type StagePresetId = 'early' | 'mid' | 'late' | 'gate' | 'endgame';

/** @deprecated compatibility alias for StagePresetId (stage preset vocabulary). */
export type AtlasGuideStageId = StagePresetId;

export interface AppData {
  meta: MetaData;
  creatures: Creature[];
  traits: Trait[];
  materials: Material[];
  spells: Spell[];
  specs: Spec[];
  perks: Perk[];
  relics: Relic[];
  cards: CardSet[];
  artifactMods: ArtifactMod[];
  gemProps: GemProp[];
  reference: ReferenceData;
  rules: RulesData;
  sharedBuilds: SharedBuildLibrary;
  scenarios: ScenariosData;
}

export interface DataIndexes {
  creatureById: Map<string, Creature>;
  creatureByName: Map<string, Creature>;
  traitById: Map<string, Trait>;
  materialById: Map<string, Material>;
  spellById: Map<string, Spell>;
  spellByName: Map<string, Spell>;
  specById: Map<string, Spec>;
  perkById: Map<string, Perk>;
  relicById: Map<string, Relic>;
  cardByName: Map<string, CardSet>;
  cardById: Map<string, CardSet>;
  artModById: Map<string, ArtifactMod>;
  gemPropById: Map<string, GemProp>;
  artifactTypeById: Map<string, ArtifactType>;
  sharedBuildById?: Map<string, SharedBuildRecord>;
  scenarioById: Map<string, ScenarioDef>;
}

// ---------------------------------------------------------------------------
// Build plan model
// ---------------------------------------------------------------------------
export interface GemPlan {
  spellId: string | null;
  tier: number;
  propertyIds: (string | null)[];
}

export interface ArtifactPlan {
  typeId: string | null;
  tier: number;
  extraUpgrade: boolean;
  statSlots: (string | null)[];
  trickSlots: (string | null)[];
  spellSlotId: string | null;
}

export interface NetherPlan {
  enabled: boolean;
  rarity: number;
  traitIds: (string | null)[];
  spellIds: (string | null)[];
  extraGemSlots: number;
  note: string;
}

export interface PartySlot {
  id: string;
  creatureId: string | null;
  fusionId: string | null;
  artifact: ArtifactPlan;
  /** Trait granted by the Artifact's Trait Slot */
  artifactTraitId: string | null;
  nether: NetherPlan;
  gems: GemPlan[];
  /**
   * Optional explicit slot personality id from rules.personalities (omitted/null = unset,
   * keeps the simulator's global Personality baseline toggle for this slot). Fusion inherits
   * the primary creature's slot personality. An explicit value always overrides the baseline
   * toggle for this slot.
   */
  personality?: string | null;
  /**
   * Optional user-recorded manual Spell Gem slot adjustment (integer 0..8, omitted/0 = none).
   * Covers temporary/extra capacity sources the data model does not enumerate; Ethereal/temporary
   * in-battle gems are not automatically counted.
   */
  gemSlotBonus?: number;
  notes: string;
}

export interface RelicPlan {
  id: string;
  relicId: string | null;
  bearer: number | null;
  rank: number;
}

/**
 * One line of a per-build macro plan (planning reference only; not executed by the app).
 * Ids reference the curated macro reference (`data/curated/macroReference.json`); parameter
 * fields hold ids for data-backed vocabularies (spell/trait/status/minion ids), class names,
 * test-group ids, or whole-number strings.
 */
export interface MacroLineDef {
  testGroupId: string;
  /** Numbered slot (1–6) for `ally ({1})` / `enemy ({1})`. */
  testGroupParam?: string;
  conditionId: string;
  conditionParam?: string;
  actionId: string;
  /** First action parameter (`attack {1}`, `cast {1}`, …). */
  actionParam?: string;
  /** Second action parameter for `cast {1} on {2}`. */
  actionTargetParam?: string;
}

/** A saved per-build macro (up to 20 lines) — carries the in-game wording reference. */
export interface MacroDef {
  id: string;
  name: string;
  lines: MacroLineDef[];
}

export interface Build {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  dataVersion: string;
  isSample?: boolean;
  /** Approved shared build this copy was made from; drives its origin links and guide header. */
  originSharedId?: string;
  notes: string;
  specializationId: string | null;
  party: PartySlot[];
  /** perkId -> ranks purchased (only the active spec's perks count toward the sheet) */
  perkRanks: Record<string, number>;
  /** Active spec's selected/ranked perk ids in author pick order (advisory; normalized by perkOrder helpers). */
  perkOrder?: string[];
  /** perkIds equipped as Anointments */
  anointments: string[];
  /** Royal Highborn: treat all non-challenge specs as ascended (+5 instead of +3) */
  ascensionAllSpecs: boolean;
  relics: RelicPlan[];
  /** cardSetId -> target tier 1..3 (0/undefined = none) */
  cardTargets: Record<string, number>;
  /** guildId -> target rank 0..50 */
  guildTargets: Record<string, number>;
  /** Explicit build context (Ally level, Target RD, Goal, party mix) used by context-aware scenario picking. */
  context?: BuildContext;
  /**
   * Additive inline notes keyed by stable refs (slot/artifact/nether/gems:<1-6>,
   * relic:<relicId>, card:<cardSetId>, guild:<guildId>). Legacy build.notes / party[].notes /
   * nether.note stay compatible and are mirrored for slot/nether notes.
   */
  itemNotes?: Record<string, string>;
  /**
   * Additive per-build macro plans (Workstream J). Omitted/empty for builds without macros
   * so older builds, share codes, backups and approved records remain valid.
   */
  macros?: MacroDef[];
  /**
   * Unified Acquisition checklist task ids ticked done (Workstream G). Stable `type:key` ids
   * derived from the build; omitted/empty when nothing is ticked so older builds, share codes,
   * backups and approved records remain valid. Saved with the build (local + cloud sync).
   */
  acquisitionDone?: string[];
}

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  id: string;
  severity: IssueSeverity;
  scope: 'slot' | 'team' | 'build';
  slotIndex?: number;
  field?: string;
  message: string;
}

export interface ArtifactCostSummary {
  tierCost: number; // craft + tier upgrades, cumulative
  extraUpgrade: number;
  total: number;
}

export interface RelicCostSummary {
  unlock: number;
  upgrades: number;
  total: number;
}

export type PickerItem = {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  meta?: string;
  badges?: { label: string; tone?: string }[];
  searchText?: string;
  sprite?: string | null;
  accent?: string;
  group?: string;
  /** Source claims for this row's entity (shown in hover peeks and the pinned preview). */
  claims?: SourceClaim[];
};
