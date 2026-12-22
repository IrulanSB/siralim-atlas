/**
 * Atlas build guide (Home tab + Guide page) helpers: stage navigation, list filtering/search,
 * evidence/difficulty labels and safe snapshot preparation for saving a stage copy.
 */
import type {
  AppData, AtlasGuideDifficulty, AtlasGuideRecord, AtlasGuideStage, AtlasGuideStageId, Build, DataIndexes, PartySlot,
} from '../../lib/types';
import {
  ATLAS_GUIDE_DIFFICULTIES, ATLAS_GUIDE_STAGES, ATLAS_GUIDE_TAGS, ATLAS_GUIDE_TAG_LABELS, ATLAS_STAGE_META, STAGE_ENVELOPES,
  atlasGuideById, atlasGuideStage, atlasGuidesOf, evidenceLabel, isAtlasGuideStageId, stageIndex,
  type AtlasGuideTag,
} from '../../lib/atlasGuides';
import { createEmptySlot, validateBuild } from '../../lib/build';

export const ATLAS_DIFFICULTY_LABELS: Record<AtlasGuideDifficulty, string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

export function difficultyLabel(difficulty: AtlasGuideDifficulty | string | null | undefined): string {
  if (difficulty === 'beginner' || difficulty === 'intermediate' || difficulty === 'advanced') {
    return ATLAS_DIFFICULTY_LABELS[difficulty];
  }
  return difficulty ? String(difficulty) : 'Unrated';
}

export function atlasTagLabel(tag: string): string {
  return (ATLAS_GUIDE_TAG_LABELS as Record<string, string>)[tag] ?? tag.replace(/-/g, ' ');
}

/** Compact stage label for steppers/timelines ("Gate" instead of "Gate of the Gods"). */
export function stageShortLabel(stageId: AtlasGuideStageId): string {
  if (stageId === 'gate') return 'Gate';
  return ATLAS_STAGE_META[stageId]?.label ?? stageId;
}

/** Stage spec slug without the `spec:` prefix, e.g. "hell-knight". */
export function guideSpecKey(guide: Pick<AtlasGuideRecord, 'specializationId'> | null | undefined): string {
  return String(guide?.specializationId ?? '').trim().replace(/^spec:/i, '');
}

export interface GuideSpecAccent {
  /** RGB triplet for rgba() composition. */
  rgb: string;
  /** Ring / edge color. */
  c: string;
  /** Bright label color. */
  c2: string;
}

const SPEC_ACCENTS: Readonly<Record<string, GuideSpecAccent>> = {
  'hell-knight': { rgb: '240,138,75', c: '#f08a4b', c2: '#ffd39a' },
  animator: { rgb: '167,139,250', c: '#8b6df0', c2: '#d5c6ff' },
  pyromancer: { rgb: '242,150,80', c: '#e87a3e', c2: '#ffcf8a' },
  sorcerer: { rgb: '120,145,255', c: '#6f86f2', c2: '#c3d0ff' },
  warden: { rgb: '111,207,151', c: '#3f9e78', c2: '#a9ecd0' },
  demonologist: { rgb: '224,120,150', c: '#c25a7a', c2: '#ffbfd2' },
  monk: { rgb: '111,207,151', c: '#3f9e78', c2: '#a9ecd0' },
  shadowbringer: { rgb: '167,139,250', c: '#8b6df0', c2: '#d5c6ff' },
  siegemaster: { rgb: '125,184,232', c: '#5a96c8', c2: '#c3e2ff' },
  toxicologist: { rgb: '160,200,90', c: '#8aa83c', c2: '#dceba8' },
};

const DEFAULT_SPEC_ACCENT: GuideSpecAccent = { rgb: '217,181,106', c: '#d9b56a', c2: '#f6d792' };

/** Spec-tinted accent for seals, hero glows and chips (falls back to Atlas gold). */
export function guideSpecAccent(guide: Pick<AtlasGuideRecord, 'specializationId'> | null | undefined): GuideSpecAccent {
  return SPEC_ACCENTS[guideSpecKey(guide)] ?? DEFAULT_SPEC_ACCENT;
}

/**
 * Short original showcase one-liners for highlighted guides (approved mockup copy),
 * derived from each guide's real summary. Other guides fall back to guidePitchDerived().
 */
export const GUIDE_PITCHES: Readonly<Record<string, string>> = {
  'hell-knight-infernal-vanguard': 'Crit-Savage sword line that snowballs extra attacks into a late-battle execution engine.',
  'hell-knight-pyre-charge': 'Burning spellblade that turns Chaos fire spells into attack-scaled pressure.',
  'animator-gilded-animatus': 'One borrowed super-carry, five donors, then a Live to Serve ascension.',
  'pyromancer-efreet-living-flame': 'Six-Efreet Burning engine with endless area damage, healing and detonations.',
  'sorcerer-timeline-lockdown': 'Control shell that stacks debuffs, then bends the Timeline to lock enemies down.',
  'warden-endless-boon': 'Support wall that turns every action into team buffs, then cashes them in.',
  'animator-corpse-bloom': 'Death-trigger Animatus shell that feeds Thrive On Death and Death and Decay while minions grind enemies down.',
  'demonologist-infernal-court': 'Class-diverse Demonologist court that summons seven lords while lesser demons feed every action.',
  'monk-windborne-celerity': 'Evasion-and-counter Monk shell that turns dodges into Celerity attacks, barrier, healing and Snowstorm.',
  'shadowbringer-blighted-choir': 'Blighted anti-heal choir that keeps enemies Blighted and turns every heal into damage.',
  'siegemaster-unbroken-bulwark': 'Defend-and-Thorns wall that turns every end-of-turn defense into barriers, explosions and free heals.',
  'toxicologist-venom-laboratory': 'Poison-ramp Toxicologist that poisons itself on purpose, then turns every tick into debuffs and burst.',
};

/** First-sentence fallback derived from the real guide summary (no invented facts). */
export function guidePitchDerived(summary: string | null | undefined, maxLength = 150): string {
  const clean = String(summary ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLength) return clean;
  const cut = clean.slice(0, maxLength + 1);
  const sentenceEnd = cut.search(/[.!?](?:\s|$)/);
  if (sentenceEnd > 0) return cut.slice(0, sentenceEnd + 1).trim();
  const boundary = cut.lastIndexOf(' ');
  return `${cut.slice(0, boundary > 60 ? boundary : maxLength).trimEnd()}…`;
}

/** Showcase one-liner: approved copy when available, otherwise derived from the real summary. */
export function guidePitch(guide: Pick<AtlasGuideRecord, 'slug' | 'summary'> | null | undefined): string {
  if (!guide) return '';
  return GUIDE_PITCHES[guide.slug] ?? guidePitchDerived(guide.summary);
}

/** Showcase ordering: curated highlight guides first in the approved order, then the rest. */
export function orderGuidesForShowcase(guides: readonly AtlasGuideRecord[]): AtlasGuideRecord[] {
  const featured = Object.keys(GUIDE_PITCHES);
  const rank = new Map(featured.map((slug, i) => [slug, i]));
  return [...guides].sort((a, b) => {
    const ra = rank.get(a.slug);
    const rb = rank.get(b.slug);
    if (ra != null && rb != null) return ra - rb;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return 0;
  });
}

/** Honest card meta: "Simulated · Optimizer-tested" when the evidence has optimizer data. */
export function guideEvidenceMeta(guide: Pick<AtlasGuideRecord, 'evidence'> | null | undefined): string {
  if (!guide) return 'Evidence not stated';
  const ev = guide.evidence;
  const opt = ev?.optimizer;
  const hasOptimizer = !!opt && (
    typeof opt.dummyDamage === 'number' || typeof opt.enemySurvivabilityPct === 'number'
    || typeof opt.coveragePct === 'number'
    || (opt.objectives?.length ?? 0) > 0 || (opt.notes?.length ?? 0) > 0
  );
  if (ev?.verification === 'simulated' && hasOptimizer) return 'Simulated · Optimizer-tested';
  return evidenceLabel(ev);
}

export type EnvelopePill =
  | { key: string; label: string; kind: 'cap'; value: string }
  | { key: string; label: string; kind: 'flag'; on: boolean };

/** Planning-envelope pills in canonical order (each label/value is its own element, never concatenated). */
export function stageEnvelopePills(stageId: AtlasGuideStageId): EnvelopePill[] {
  const env = STAGE_ENVELOPES[stageId];
  if (!env) return [];
  return [
    { key: 'artifacts', label: 'Artifacts', kind: 'cap', value: `≤ T${env.maxArtifactTier}${env.allowExtraUpgrade ? '+' : ''}` },
    { key: 'gems', label: 'Gems', kind: 'cap', value: `≤ T${env.maxGemTier}` },
    { key: 'relics', label: 'Relics', kind: 'cap', value: env.maxRelicRank > 0 ? `≤ rank ${env.maxRelicRank}` : 'None' },
    { key: 'cards', label: 'Cards', kind: 'cap', value: env.maxCardTier > 0 ? `≤ Tier ${env.maxCardTier}` : 'None' },
    { key: 'nether', label: 'Nether', kind: 'flag', on: env.allowNether },
    { key: 'guilds', label: 'Guilds', kind: 'flag', on: env.allowGuilds },
    { key: 'anointments', label: 'Anointments', kind: 'flag', on: env.allowAnointments },
    { key: 'ascension', label: 'Ascension', kind: 'flag', on: env.allowAscension },
  ];
}

export function atlasDifficultyOptionsOrder(): readonly AtlasGuideDifficulty[] {
  return ATLAS_GUIDE_DIFFICULTIES;
}

export function atlasTagOptionsOrder(): readonly AtlasGuideTag[] {
  return ATLAS_GUIDE_TAGS;
}

// ---------------------------------------------------------------------------
// Guide & stage lookup / navigation
// ---------------------------------------------------------------------------
export function findAtlasGuideBySlugOrId(
  guides: readonly AtlasGuideRecord[],
  slugOrId: string | null | undefined,
): AtlasGuideRecord | null {
  if (!slugOrId) return null;
  const direct = guides.find((g) => g.slug === slugOrId || g.id === slugOrId);
  if (direct) return direct;
  return guides.find((g) => g.id === `atlas:${slugOrId}`) ?? null;
}

export function guideBySlug(data: AppData | null | undefined, slugOrId: string | null | undefined): AtlasGuideRecord | null {
  return atlasGuideById(data, slugOrId);
}

export function guidePath(guide: Pick<AtlasGuideRecord, 'slug'>, stageId?: AtlasGuideStageId | null): string {
  const base = `/guides/${encodeURIComponent(guide.slug)}`;
  return stageId ? `${base}/${stageId}` : base;
}

/** Present stages of a guide in canonical stage order (robust to malformed ordering/duplicate ids). */
export function guideStagesOf(guide: AtlasGuideRecord | null | undefined): AtlasGuideStage[] {
  if (!guide || !Array.isArray(guide.stages)) return [];
  const out: AtlasGuideStage[] = [];
  for (const id of ATLAS_GUIDE_STAGES) {
    const stage = guide.stages.find((s) => s && s.id === id);
    if (stage && stage.build) out.push(stage);
  }
  return out;
}

export interface GuideStageResolution {
  stage: AtlasGuideStage | null;
  stageId: AtlasGuideStageId | null;
  requested: string | null;
  /** True when a requested stage was missing from the guide and the default stage was used instead. */
  fallback: boolean;
}

/**
 * Resolve the stage route parameter for a guide. Missing/empty uses `early` (or the first present stage);
 * an unknown stage (or one the guide omits) falls back to the same default with `fallback: true`.
 */
export function resolveGuideStage(
  guide: AtlasGuideRecord | null | undefined,
  stageParam: string | null | undefined,
): GuideStageResolution {
  const stages = guideStagesOf(guide);
  const requestedRaw = typeof stageParam === 'string' ? stageParam.trim() : '';
  const requested = requestedRaw || null;
  if (stages.length === 0) return { stage: null, stageId: null, requested, fallback: false };
  if (requestedRaw) {
    const exact = stages.find((s) => s.id === requestedRaw);
    if (exact) return { stage: exact, stageId: exact.id, requested, fallback: false };
  }
  const fallbackStage = stages.find((s) => s.id === 'early') ?? stages[0];
  return {
    stage: fallbackStage,
    stageId: fallbackStage.id,
    requested,
    fallback: !!requestedRaw,
  };
}

export type GuideStageStatus = 'completed' | 'active' | 'available' | 'unavailable';

export interface GuideStageStep {
  id: AtlasGuideStageId;
  meta: (typeof ATLAS_STAGE_META)[AtlasGuideStageId];
  present: boolean;
  status: GuideStageStatus;
  stage: AtlasGuideStage | null;
}

/** Full canonical 5-stage stepper state for a guide at the active stage. */
export function guideStageSteps(
  guide: AtlasGuideRecord | null | undefined,
  activeStageId: AtlasGuideStageId | null | undefined,
): GuideStageStep[] {
  const stages = guideStagesOf(guide);
  const presentIds = new Set(stages.map((s) => s.id));
  const activeValid = activeStageId && presentIds.has(activeStageId) ? activeStageId : null;
  const activeIdx = activeValid ? stageIndex(activeValid) : -1;
  return ATLAS_GUIDE_STAGES.map((id) => {
    const present = presentIds.has(id);
    const idx = stageIndex(id);
    let status: GuideStageStatus;
    if (!present) status = 'unavailable';
    else if (activeValid === id) status = 'active';
    else if (activeIdx >= 0 && idx < activeIdx) status = 'completed';
    else status = 'available';
    return {
      id,
      meta: ATLAS_STAGE_META[id],
      present,
      status,
      stage: stages.find((s) => s.id === id) ?? null,
    };
  });
}

export function previousGuideStage(
  guide: AtlasGuideRecord | null | undefined,
  stageId: AtlasGuideStageId,
): AtlasGuideStage | null {
  const stages = guideStagesOf(guide);
  const idx = stages.findIndex((s) => s.id === stageId);
  if (idx <= 0) return null;
  return stages[idx - 1] ?? null;
}

export function nextGuideStage(
  guide: AtlasGuideRecord | null | undefined,
  stageId: AtlasGuideStageId,
): AtlasGuideStage | null {
  const stages = guideStagesOf(guide);
  const idx = stages.findIndex((s) => s.id === stageId);
  if (idx < 0 || idx >= stages.length - 1) return null;
  return stages[idx + 1] ?? null;
}

/** Compact row label, e.g. "5 stages · Early → Endgame". */
export function guideStageRangeLabel(guide: AtlasGuideRecord | null | undefined): string {
  const stages = guideStagesOf(guide);
  if (stages.length === 0) return 'No stages';
  const first = ATLAS_STAGE_META[stages[0].id]?.label ?? stages[0].id;
  const last = ATLAS_STAGE_META[stages[stages.length - 1].id]?.label ?? stages[stages.length - 1].id;
  return `${stages.length} stage${stages.length === 1 ? '' : 's'} · ${first} → ${last}`;
}

/** Evidence label plus engine support, e.g. "Simulated · Strong engine support". */
export function guideEvidenceLabel(guide: AtlasGuideRecord | null | undefined): string {
  if (!guide) return 'Evidence not stated';
  return evidenceLabel(guide.evidence);
}

export function guideUpdatedLabel(guide: Pick<AtlasGuideRecord, 'updatedAt' | 'createdAt'>): string {
  const iso = guide.updatedAt || guide.createdAt;
  if (!iso) return 'Updated date not stated';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Updated date not stated';
  return `Updated ${d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}`;
}

// ---------------------------------------------------------------------------
// Home list filtering / search
// ---------------------------------------------------------------------------
export interface AtlasGuideFilters {
  query: string;
  specId: string;
  stageId: 'all' | AtlasGuideStageId;
  difficulty: 'all' | AtlasGuideDifficulty;
  tag: string;
}

export const EMPTY_ATLAS_GUIDE_FILTERS: AtlasGuideFilters = {
  query: '',
  specId: 'all',
  stageId: 'all',
  difficulty: 'all',
  tag: 'all',
};

export function countActiveAtlasGuideFilters(filters: AtlasGuideFilters): number {
  return (filters.specId !== 'all' ? 1 : 0)
    + (filters.stageId !== 'all' ? 1 : 0)
    + (filters.difficulty !== 'all' ? 1 : 0)
    + (filters.tag !== 'all' ? 1 : 0);
}

export function atlasGuideSearchText(
  guide: AtlasGuideRecord,
  index?: DataIndexes | null,
): string {
  const parts: string[] = [
    guide.name, guide.slug, guide.id, guide.specName, guide.specializationId,
    difficultyLabel(guide.difficulty), guide.summary, guide.overview, guide.curator,
    ...guide.tags, ...guide.tags.map(atlasTagLabel),
    ...Object.values(guide.commentary ?? {}),
    guide.evidence?.summary ?? '', ...(guide.evidence?.knownModelGaps ?? []),
    ...(guide.evidence?.sim?.clearedScenarios ?? []), ...(guide.evidence?.sim?.failedScenarios ?? []),
    ...(guide.evidence?.optimizer?.notes ?? []), ...(guide.evidence?.optimizer?.objectives ?? []),
  ];
  for (const stage of guideStagesOf(guide)) {
    parts.push(stage.id, stage.headline, stage.summary, ...(stage.goals ?? []), ...(stage.changes ?? []), ...(stage.tips ?? []));
    parts.push(...Object.values(stage.commentary ?? {}));
    if (!index) continue;
    for (const slot of stage.build.party ?? []) {
      if (slot?.creatureId) parts.push(index.creatureById.get(slot.creatureId)?.name ?? '');
      if (slot?.fusionId) parts.push(index.creatureById.get(slot.fusionId)?.name ?? '');
      if (slot?.notes) parts.push(slot.notes);
    }
    if (stage.build.notes) parts.push(stage.build.notes);
  }
  return parts.filter((p): p is string => typeof p === 'string' && p.length > 0).join(' ').toLowerCase();
}

export function filterAtlasGuides(
  guides: readonly AtlasGuideRecord[],
  filters: AtlasGuideFilters,
  index?: DataIndexes | null,
): AtlasGuideRecord[] {
  const q = filters.query.trim().toLowerCase();
  return guides.filter((guide) => {
    if (filters.specId !== 'all' && guide.specializationId !== filters.specId) return false;
    if (filters.stageId !== 'all' && !guideStagesOf(guide).some((s) => s.id === filters.stageId)) return false;
    if (filters.difficulty !== 'all' && guide.difficulty !== filters.difficulty) return false;
    if (filters.tag !== 'all' && !(guide.tags ?? []).includes(filters.tag)) return false;
    if (!q) return true;
    return atlasGuideSearchText(guide, index).includes(q);
  });
}

export interface AtlasFilterOption {
  id: string;
  label: string;
  count: number;
  band?: string;
}

export function atlasGuideSpecOptions(
  guides: readonly AtlasGuideRecord[],
  index?: DataIndexes | null,
): AtlasFilterOption[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const guide of guides) {
    const id = guide.specializationId || 'none';
    const label = guide.specName || (id !== 'none' ? index?.specById.get(id)?.name : null) || 'Unknown specialization';
    const cur = counts.get(id);
    if (cur) cur.count += 1;
    else counts.set(id, { label, count: 1 });
  }
  return [...counts.entries()]
    .map(([id, v]) => ({ id, label: v.label, count: v.count }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function atlasGuideStageOptions(guides: readonly AtlasGuideRecord[]): AtlasFilterOption[] {
  return ATLAS_GUIDE_STAGES.map((id) => {
    const count = guides.filter((g) => guideStagesOf(g).some((s) => s.id === id)).length;
    const meta = ATLAS_STAGE_META[id];
    return { id, label: `${meta.label} · ${meta.band}`, band: meta.band, count };
  }).filter((o) => o.count > 0);
}

export function atlasGuideDifficultyOptions(guides: readonly AtlasGuideRecord[]): AtlasFilterOption[] {
  return ATLAS_GUIDE_DIFFICULTIES.map((id) => ({
    id,
    label: ATLAS_DIFFICULTY_LABELS[id],
    count: guides.filter((g) => g.difficulty === id).length,
  })).filter((o) => o.count > 0);
}

export function atlasGuideTagOptions(guides: readonly AtlasGuideRecord[]): AtlasFilterOption[] {
  const used = new Set<string>();
  for (const g of guides) for (const tag of g.tags ?? []) used.add(tag);
  return ATLAS_GUIDE_TAGS.filter((tag) => used.has(tag)).map((tag) => ({
    id: tag,
    label: ATLAS_GUIDE_TAG_LABELS[tag],
    count: guides.filter((g) => (g.tags ?? []).includes(tag)).length,
  }));
}

// ---------------------------------------------------------------------------
// Saving a stage snapshot as a Saved build
// ---------------------------------------------------------------------------
function deepCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function padSlots<T>(value: readonly T[] | null | undefined, length: number, fallback: T): T[] {
  const out = Array.isArray(value) ? value.slice(0, length) : [];
  while (out.length < length) out.push(fallback);
  return out;
}

/** Unique saved-build name against existing names (case-insensitive, appends " (2)", " (3)"…). */
export function uniqueBuildName(existingNames: Iterable<string>, base: string): string {
  const cleaned = (base || '').trim() || 'Untitled build';
  const existing = new Set<string>();
  for (const name of existingNames) existing.add(String(name ?? '').trim().toLowerCase());
  if (!existing.has(cleaned.toLowerCase())) return cleaned;
  let n = 2;
  while (existing.has(`${cleaned} (${n})`.toLowerCase())) n += 1;
  return `${cleaned} (${n})`;
}

/** Default saved copy name for a guide stage snapshot. */
export function saveNameForStage(guide: Pick<AtlasGuideRecord, 'specName' | 'name'>, stage: AtlasGuideStage): string {
  const base = (stage.build?.name ?? '').trim();
  if (base) return base;
  const meta = ATLAS_STAGE_META[stage.id];
  return `${guide.specName} — ${guide.name} · ${meta?.label ?? stage.id}`;
}

export interface PrepareStageSaveOptions {
  name?: string;
  now?: string;
  /** Custom id factory for fresh relic plan ids (defaults to a random id). */
  relicIdFactory?: (index: number) => string;
}

/**
 * Prepare a deep-cloned, valid Build snapshot for `importBuild` from a guide stage:
 * 6 party slots with complete defaults, fresh relic plan ids, new origin/timestamps and a unique name.
 * `importBuild` then assigns the build id, slot ids, timestamps and normalizes Spell Gem slots.
 */
export function prepareAtlasStageBuildForSave(
  stage: AtlasGuideStage,
  guide: Pick<AtlasGuideRecord, 'id' | 'specName' | 'name'>,
  opts: PrepareStageSaveOptions = {},
): Build {
  const clone = deepCloneJson(stage.build);
  const now = opts.now ?? new Date().toISOString();
  const incomingParty = Array.isArray(clone.party) ? clone.party : [];
  const party: PartySlot[] = Array.from({ length: 6 }, (_, i) => {
    const raw = incomingParty[i] as Partial<PartySlot> | undefined;
    if (!raw) {
      const empty = createEmptySlot();
      return { ...empty, id: `slot_${i + 1}` };
    }
    const artIn: Partial<PartySlot['artifact']> = raw.artifact ?? {};
    const netherIn: Partial<PartySlot['nether']> = raw.nether ?? {};
    const gemsIn: PartySlot['gems'] = Array.isArray(raw.gems) ? raw.gems : [];
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : `slot_${i + 1}`,
      creatureId: typeof raw.creatureId === 'string' ? raw.creatureId : null,
      fusionId: typeof raw.fusionId === 'string' ? raw.fusionId : null,
      artifact: {
        typeId: typeof artIn.typeId === 'string' ? artIn.typeId : null,
        tier: typeof artIn.tier === 'number' ? artIn.tier : 1,
        extraUpgrade: artIn.extraUpgrade === true,
        statSlots: padSlots(artIn.statSlots, 3, null),
        trickSlots: padSlots(artIn.trickSlots, 2, null),
        spellSlotId: typeof artIn.spellSlotId === 'string' ? artIn.spellSlotId : null,
      },
      artifactTraitId: typeof raw.artifactTraitId === 'string' ? raw.artifactTraitId : null,
      nether: {
        enabled: netherIn.enabled === true,
        rarity: typeof netherIn.rarity === 'number' && Number.isFinite(netherIn.rarity) ? netherIn.rarity : 0,
        traitIds: padSlots(netherIn.traitIds, 3, null),
        spellIds: padSlots(netherIn.spellIds, 3, null),
        extraGemSlots: typeof netherIn.extraGemSlots === 'number' && Number.isFinite(netherIn.extraGemSlots) ? netherIn.extraGemSlots : 0,
        note: typeof netherIn.note === 'string' ? netherIn.note : '',
      },
      gems: gemsIn.map((gem) => ({
        spellId: typeof gem?.spellId === 'string' ? gem.spellId : null,
        tier: typeof gem?.tier === 'number' ? gem.tier : 1,
        propertyIds: padSlots(gem?.propertyIds, 3, null),
      })),
      notes: typeof raw.notes === 'string' ? raw.notes : '',
    };
  });
  const relicIdFactory = opts.relicIdFactory ?? ((i: number) => `relic_${Math.random().toString(36).slice(2, 9)}${i}`);
  const relics = (Array.isArray(clone.relics) ? clone.relics : []).map((plan, i) => ({
    id: relicIdFactory(i),
    relicId: plan?.relicId ?? null,
    bearer: plan?.bearer ?? null,
    rank: typeof plan?.rank === 'number' ? plan.rank : 1,
  }));
  const out: Build = {
    ...clone,
    name: opts.name ?? saveNameForStage(guide, stage),
    createdAt: now,
    updatedAt: now,
    isSample: undefined,
    originGuideId: guide.id,
    originStageId: stage.id,
    notes: typeof clone.notes === 'string' ? clone.notes : '',
    specializationId: clone.specializationId ?? null,
    party,
    perkRanks: clone.perkRanks && typeof clone.perkRanks === 'object' ? { ...clone.perkRanks } : {},
    anointments: Array.isArray(clone.anointments) ? [...clone.anointments] : [],
    ascensionAllSpecs: clone.ascensionAllSpecs === true,
    relics,
    cardTargets: clone.cardTargets && typeof clone.cardTargets === 'object' ? { ...clone.cardTargets } : {},
    guildTargets: clone.guildTargets && typeof clone.guildTargets === 'object' ? { ...clone.guildTargets } : {},
  };
  delete out.originSharedId;
  if (Array.isArray(clone.perkOrder)) out.perkOrder = [...clone.perkOrder];
  return out;
}

export interface StageSaveValidation {
  ok: boolean;
  errors: string[];
  warnings: number;
}

/** Validate the guide stage snapshot before saving it as a Saved build. */
export function validateStageForSave(stage: AtlasGuideStage, data: AppData, index: DataIndexes): StageSaveValidation {
  const issues = validateBuild(stage.build, data, index);
  const errors = issues.filter((i) => i.severity === 'error').map((i) => i.message);
  return { ok: errors.length === 0, errors, warnings: issues.filter((i) => i.severity === 'warning').length };
}

/** Stage ids present in a guide (canonical order). */
export function stageIdsOfGuide(guide: AtlasGuideRecord | null | undefined): AtlasGuideStageId[] {
  return guideStagesOf(guide).map((s) => s.id).filter(isAtlasGuideStageId);
}

export function guideHasStage(guide: AtlasGuideRecord | null | undefined, stageId: AtlasGuideStageId): boolean {
  return !!guide && !!atlasGuideStage(guide, stageId);
}

export function allAtlasGuides(data: AppData | null | undefined): AtlasGuideRecord[] {
  return atlasGuidesOf(data);
}
