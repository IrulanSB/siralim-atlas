/**
 * Home showcase data for the Eternal Carousel welcome page.
 *
 * Slides are built from the player's saved builds first (most recent, class-diverse order) and
 * topped up with five curated showcase builds assembled from committed data records. Every
 * number shown on the hero comes from the real simulator (`evaluateBuild`) against a named
 * library scenario and is labelled `Simulated`.
 */
import type {
  AppData, Build, DataIndexes, GemPlan, NetherPlan, PartySlot, RelicPlan,
} from '../../lib/types';
import { makeEmptyArtifact, makeEmptyGem, makeEmptyNether } from '../../lib/build';
import { consistencyOf } from '../../lib/sim/metrics';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from '../../lib/sim/types';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { gameIconUrl } from '../../lib/gameIcons';
import { formatDate, formatNumber } from '../../lib/format';
import curatedDefsJson from './curatedShowcase.json';

export const SHOWCASE_SIZE = 5;
/** Auto-advance interval; mirrored by the CSS progress fill. */
export const SHOWCASE_INTERVAL_MS = 6000;

const CURATED_TIMESTAMP = '2026-12-20T18:40:00.000Z';
const SHOWCASE_SEED_KEY = 'atlas';

export type ShowcaseSource = 'saved' | 'curated';

export interface ClassPalette {
  /** Solid class accent hex. */
  hex: string;
  /** Comma-separated RGB triplet for rgba() tints. */
  rgb: string;
  /** Deep backdrop tint. */
  deep: string;
  /** Bright accent for sprites/particles. */
  accent: string;
}

/** Class scene palettes (Chaos / Death / Life / Nature / Sorcery) from the approved mockup. */
export const CLASS_PALETTES: Record<string, ClassPalette> = {
  chaos: { hex: '#cf7a66', rgb: '207,122,102', deep: '#2a130f', accent: '#f4b49e' },
  death: { hex: '#9f92cf', rgb: '159,146,207', deep: '#17132a', accent: '#d2c6f5' },
  life: { hex: '#8fb37f', rgb: '143,179,127', deep: '#0f1d12', accent: '#cde9bb' },
  nature: { hex: '#b8aa62', rgb: '184,170,98', deep: '#1c1a0d', accent: '#ecde9c' },
  sorcery: { hex: '#7a9fb0', rgb: '122,159,176', deep: '#0c1822', accent: '#c2e2f1' },
};

/** Honest neutral palette for builds without a recognized class (e.g. empty builds). */
export const NEUTRAL_PALETTE: ClassPalette = {
  hex: '#c0a25c', rgb: '192,162,92', deep: '#1a1710', accent: '#f0dca8',
};

export function paletteForClass(klass: string | null | undefined): ClassPalette {
  const key = String(klass ?? '').trim().toLowerCase();
  return CLASS_PALETTES[key] ?? NEUTRAL_PALETTE;
}

/** BASE_URL-aware URL for a committed public asset path (creature sprites, etc.). */
export function assetUrl(rel: string | null | undefined): string | null {
  if (!rel) return null;
  if (/^(?:https?:)?\/\//.test(rel) || rel.startsWith('data:')) return rel;
  const base = import.meta.env?.BASE_URL ?? './';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}${rel.replace(/^\/+/, '')}`;
}

export function paletteCssVars(palette: ClassPalette): Record<string, string> {
  return {
    '--w-col': palette.hex,
    '--w-rgb': palette.rgb,
    '--w-deep': palette.deep,
    '--w-acc': palette.accent,
  };
}

export interface CuratedSlotDef {
  creatureId: string;
  fusionId: string | null;
  artifact: {
    typeId: string | null;
    tier: number;
    extraUpgrade: boolean;
    statSlots: (string | null)[];
    trickSlots: (string | null)[];
    spellSlotId: string | null;
  };
  artifactTraitId: string | null;
  nether: NetherPlan;
  gems: GemPlan[];
}

export interface CuratedLoadoutDef {
  key: string;
  slug: string;
  heroName: string;
  shortLabel: string;
  tagline: string;
  scenarioId: string;
  scenarioRd: number;
  buildName: string;
  specId: string;
  party: (CuratedSlotDef | null)[];
  perkRanks: Record<string, number>;
  perkOrder?: string[];
  anointments: string[];
  ascensionAllSpecs?: boolean;
  relics: { relicId: string; bearer: number; rank: number }[];
  cardTargets: Record<string, number>;
  guildTargets: Record<string, number>;
}

export const CURATED_LOADOUT_DEFS = curatedDefsJson as unknown as CuratedLoadoutDef[];

function emptySlot(id: string, baseGems: number): PartySlot {
  return {
    id,
    creatureId: null,
    fusionId: null,
    artifact: makeEmptyArtifact(),
    artifactTraitId: null,
    nether: makeEmptyNether(),
    gems: Array.from({ length: baseGems }, makeEmptyGem),
    notes: '',
  };
}

/** Materialize a curated showcase build from committed records. */
export function buildCuratedBuild(def: CuratedLoadoutDef, data: AppData): Build {
  const baseGems = data.rules?.spellGemRules?.defaultSlots ?? 3;
  const party: PartySlot[] = Array.from({ length: 6 }, (_, i) => {
    const src = def.party[i];
    const slotId = `curated:${def.slug}:slot_${i + 1}`;
    if (!src) return emptySlot(slotId, baseGems);
    return {
      id: slotId,
      creatureId: src.creatureId,
      fusionId: src.fusionId,
      artifact: {
        typeId: src.artifact.typeId,
        tier: src.artifact.tier,
        extraUpgrade: src.artifact.extraUpgrade,
        statSlots: [...src.artifact.statSlots],
        trickSlots: [...src.artifact.trickSlots],
        spellSlotId: src.artifact.spellSlotId,
      },
      artifactTraitId: src.artifactTraitId,
      nether: {
        enabled: src.nether.enabled,
        rarity: src.nether.rarity,
        traitIds: [...src.nether.traitIds],
        spellIds: [...src.nether.spellIds],
        extraGemSlots: src.nether.extraGemSlots,
        note: src.nether.note ?? '',
      },
      gems: src.gems.map((gem) => ({
        spellId: gem.spellId,
        tier: gem.tier,
        propertyIds: [...gem.propertyIds],
      })),
      notes: '',
    };
  });
  const relics: RelicPlan[] = def.relics.map((relic, i) => ({
    id: `curated:${def.slug}:relic_${i + 1}`,
    relicId: relic.relicId,
    bearer: relic.bearer,
    rank: relic.rank,
  }));
  return {
    id: `curated:${def.slug}`,
    name: def.buildName,
    createdAt: CURATED_TIMESTAMP,
    updatedAt: CURATED_TIMESTAMP,
    dataVersion: data.meta.snapshot,
    notes: '',
    specializationId: def.specId,
    party,
    perkRanks: { ...def.perkRanks },
    perkOrder: [...(def.perkOrder ?? Object.keys(def.perkRanks))],
    anointments: [...def.anointments],
    ascensionAllSpecs: def.ascensionAllSpecs === true,
    relics,
    cardTargets: { ...def.cardTargets },
    guildTargets: { ...def.guildTargets },
  };
}

export interface ShowcaseSlide {
  key: string;
  source: ShowcaseSource;
  build: Build;
  /** Curated showcase slug (null for saved builds). */
  slug: string | null;
  title: string;
  shortLabel: string;
  tagline: string;
  specId: string | null;
  specName: string;
  className: string;
  classKey: string;
  palette: ClassPalette;
  specIconUrl: string | null;
  classIconUrl: string | null;
  /** Raw relative sprite paths in hero order: [main, left, right, far]. */
  sprites: string[];
  scenarioId: string;
  scenarioRd: number;
  ctaTo: string;
  ctaLabel: 'Continue building' | 'Open build';
}

export interface ShowcaseMetrics {
  damage: number;
  turns: number | null;
  survivabilityPct: number;
  consistencyPct: number;
  outcome: string;
  scenarioId: string;
  scenarioLabel: string;
}

function specInfoForBuild(
  build: Build,
  data: AppData,
  index: DataIndexes,
): { specId: string | null; specName: string; specIconUrl: string | null } {
  const specId = build.specializationId ?? null;
  const spec = specId ? index.specById.get(specId) : null;
  const specName = spec?.name ?? 'No specialization';
  let specIconUrl: string | null = null;
  if (specId) {
    specIconUrl = gameIconUrl('spec', specId) ?? gameIconUrl('spec', specId.replace(/^spec:/, ''));
  }
  return { specId, specName, specIconUrl };
}

/** Effective class of a build: the first party slot's creature (fusion class when fused). */
export function buildClassName(build: Build, index: DataIndexes): string {
  for (const slot of build.party ?? []) {
    if (slot.fusionId) {
      const fused = index.creatureById.get(slot.fusionId);
      if (fused?.klass) return fused.klass;
    }
    if (slot.creatureId) {
      const primary = index.creatureById.get(slot.creatureId);
      if (primary?.klass) return primary.klass;
    }
  }
  return '';
}

/** Primary creature sprites from the first four filled slots. */
export function artSpritesForBuild(build: Build, index: DataIndexes): string[] {
  const out: string[] = [];
  for (const slot of build.party ?? []) {
    if (!slot.creatureId) continue;
    const sprite = index.creatureById.get(slot.creatureId)?.sprite;
    if (sprite) out.push(sprite);
    if (out.length >= 4) break;
  }
  return out;
}

/** Per-spec showcase scenarios (all real library scenarios). */
const SPEC_SCENARIOS: Record<string, { scenarioId: string; rd: number }> = {
  'spec:hell-knight': { scenarioId: 'realm:pack:caustic-reactor:rd415', rd: 415 },
  'spec:animator': { scenarioId: 'realm:pack:amalgam-gardens:rd415', rd: 415 },
  'spec:cleric': { scenarioId: 'realm:pack:unsullied-meadows:rd415', rd: 415 },
  'spec:grovetender': { scenarioId: 'realm:pack:overgrown-temple:rd415', rd: 415 },
  'spec:pyromancer': { scenarioId: 'realm:family:unicorn', rd: 90 },
};

/** Class-based fallback for saved builds outside the five curated showcase specializations. */
const CLASS_SCENARIOS: Record<string, { scenarioId: string; rd: number }> = {
  chaos: { scenarioId: 'realm:pack:caustic-reactor:rd415', rd: 415 },
  death: { scenarioId: 'realm:pack:amalgam-gardens:rd415', rd: 415 },
  life: { scenarioId: 'realm:pack:unsullied-meadows:rd415', rd: 415 },
  nature: { scenarioId: 'realm:pack:overgrown-temple:rd415', rd: 415 },
  sorcery: { scenarioId: 'realm:pack:azure-dream:rd415', rd: 415 },
};

export function scenarioForBuild(build: Build, klass: string): { scenarioId: string; rd: number } {
  const bySpec = build.specializationId ? SPEC_SCENARIOS[build.specializationId] : undefined;
  if (bySpec) return bySpec;
  const byClass = CLASS_SCENARIOS[String(klass ?? '').trim().toLowerCase()];
  if (byClass) return byClass;
  return CLASS_SCENARIOS.chaos;
}

export function savedShortLabel(name: string): string {
  const base = (name || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || 'Build';
  const parts = base.split(/\s+[—–-]\s+/);
  const tail = parts.length > 1 ? parts[parts.length - 1] : base;
  const word = tail.trim().split(/\s+/)[0] || base;
  return word.slice(0, 14);
}

/** Recent-first saved build order (newest updatedAt, then createdAt, then name). */
export function sortSavedBuilds(builds: readonly Build[] | null | undefined): Build[] {
  return [...(builds ?? [])].filter(Boolean).sort((a, b) => {
    const au = Date.parse(a.updatedAt ?? '') || 0;
    const bu = Date.parse(b.updatedAt ?? '') || 0;
    if (bu !== au) return bu - au;
    const ac = Date.parse(a.createdAt ?? '') || 0;
    const bc = Date.parse(b.createdAt ?? '') || 0;
    if (bc !== ac) return bc - ac;
    return String(a.name ?? '').localeCompare(String(b.name ?? ''));
  });
}

const curatedSlidesCache = new WeakMap<AppData, ShowcaseSlide[]>();

function makeCuratedSlide(def: CuratedLoadoutDef, data: AppData, index: DataIndexes): ShowcaseSlide {
  const build = buildCuratedBuild(def, data);
  const spec = specInfoForBuild(build, data, index);
  const className = buildClassName(build, index);
  return {
    key: `curated:${def.key}`,
    source: 'curated',
    build,
    slug: def.slug,
    title: def.heroName,
    shortLabel: def.shortLabel,
    tagline: def.tagline,
    specId: spec.specId,
    specName: spec.specName,
    className: className || 'No class',
    classKey: className.toLowerCase(),
    palette: paletteForClass(className),
    specIconUrl: spec.specIconUrl,
    classIconUrl: className ? gameIconUrl('class', className) : null,
    sprites: artSpritesForBuild(build, index),
    scenarioId: def.scenarioId,
    scenarioRd: def.scenarioRd,
    ctaTo: `/showcase/${def.slug}`,
    ctaLabel: 'Open build',
  };
}

/** Curated showcase slides (5 classes), cached per data snapshot object. */
export function curatedShowcaseSlides(data: AppData, index: DataIndexes): ShowcaseSlide[] {
  const cached = curatedSlidesCache.get(data);
  if (cached) return cached;
  const slides = CURATED_LOADOUT_DEFS.map((def) => makeCuratedSlide(def, data, index));
  curatedSlidesCache.set(data, slides);
  return slides;
}

function makeSavedSlide(build: Build, data: AppData, index: DataIndexes): ShowcaseSlide {
  const spec = specInfoForBuild(build, data, index);
  const className = buildClassName(build, index);
  const scenario = scenarioForBuild(build, className);
  const title = (build.name ?? '').trim() || 'Untitled build';
  const partyCount = (build.party ?? []).filter((slot) => !!slot.creatureId).length;
  const updated = formatDate(build.updatedAt);
  return {
    key: `saved:${build.id}`,
    source: 'saved',
    build,
    slug: null,
    title,
    shortLabel: savedShortLabel(title),
    tagline: `Saved build · ${partyCount} ${partyCount === 1 ? 'creature' : 'creatures'} · updated ${updated}`,
    specId: spec.specId,
    specName: spec.specName,
    className: className || 'No class',
    classKey: className.toLowerCase(),
    palette: paletteForClass(className),
    specIconUrl: spec.specIconUrl,
    classIconUrl: className ? gameIconUrl('class', className) : null,
    sprites: artSpritesForBuild(build, index),
    scenarioId: scenario.scenarioId,
    scenarioRd: scenario.rd,
    ctaTo: `/build/${encodeURIComponent(build.id)}`,
    ctaLabel: 'Continue building',
  };
}

/**
 * Showcase selection: saved builds first (most recent, one per class before repeats, up to 5),
 * then curated real builds filling the remaining slots without repeating a class or spec.
 * Zero saved builds -> the five curated builds across all classes.
 */
export function selectShowcaseSlides(
  savedBuilds: readonly Build[] | null | undefined,
  data: AppData,
  index: DataIndexes,
): ShowcaseSlide[] {
  const sorted = sortSavedBuilds(savedBuilds);
  const unique: Build[] = [];
  const seenIds = new Set<string>();
  for (const build of sorted) {
    const id = String(build.id ?? '');
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    unique.push(build);
  }

  // Pass 1: newest build per class (class diversity); pass 2: remaining builds by recency.
  const picked: Build[] = [];
  const seenClasses = new Set<string>();
  for (const build of unique) {
    if (picked.length >= SHOWCASE_SIZE) break;
    const classKey = buildClassName(build, index).toLowerCase();
    if (!seenClasses.has(classKey)) {
      seenClasses.add(classKey);
      picked.push(build);
    }
  }
  for (const build of unique) {
    if (picked.length >= SHOWCASE_SIZE) break;
    if (!picked.includes(build)) picked.push(build);
  }

  const slides: ShowcaseSlide[] = picked.map((build) => makeSavedSlide(build, data, index));
  const usedClasses = new Set(slides.map((slide) => slide.classKey).filter(Boolean));
  const usedSpecs = new Set(slides.map((slide) => slide.specId).filter((id): id is string => !!id));
  const usedKeys = new Set(slides.map((slide) => slide.key));

  for (const slide of curatedShowcaseSlides(data, index)) {
    if (slides.length >= SHOWCASE_SIZE) break;
    if (usedClasses.has(slide.classKey) || (slide.specId && usedSpecs.has(slide.specId)) || usedKeys.has(slide.key)) continue;
    slides.push(slide);
    usedClasses.add(slide.classKey);
    if (slide.specId) usedSpecs.add(slide.specId);
    usedKeys.add(slide.key);
  }

  // Guarantee five slides when every remaining curated class is already represented.
  if (slides.length < SHOWCASE_SIZE) {
    for (const slide of curatedShowcaseSlides(data, index)) {
      if (slides.length >= SHOWCASE_SIZE) break;
      if ((slide.specId && usedSpecs.has(slide.specId)) || usedKeys.has(slide.key)) continue;
      slides.push(slide);
      usedKeys.add(slide.key);
      if (slide.specId) usedSpecs.add(slide.specId);
    }
  }

  return slides;
}

/** Short scenario label derived from the committed scenario record (e.g. "Caustic Reactor · RD 415"). */
export function scenarioDisplayName(data: AppData, scenarioId: string): string {
  const list = data.scenarios?.scenarios ?? [];
  const def = list.find((item) => item.id === scenarioId);
  if (!def) return 'Scenario unavailable';
  const rawName = String(def.name ?? scenarioId);
  const base = rawName.replace(/\s+—\s+representative pack\s+\(RD \d+\)\s*$/i, '').trim() || rawName;
  const rawDef = def as unknown as { rd?: unknown; realmDepth?: unknown };
  const rd = typeof rawDef.rd === 'number' ? rawDef.rd : rawDef.realmDepth;
  return typeof rd === 'number' && Number.isFinite(rd) ? `${base} · RD ${rd}` : base;
}

const showcaseMetricsCache = new WeakMap<Build, Map<string, ShowcaseMetrics>>();

/** Cached metrics for a slide, if it was already evaluated. */
export function peekShowcaseMetrics(slide: ShowcaseSlide): ShowcaseMetrics | null {
  const map = showcaseMetricsCache.get(slide.build);
  return map?.get(`${slide.scenarioId}|${slide.scenarioRd}`) ?? null;
}

/**
 * Evaluate a showcase slide against its named library scenario with the real engine.
 * Returns null until the scenarios shard is loaded (or if the scenario is missing).
 */
export function evaluateShowcaseSlide(slide: ShowcaseSlide, data: AppData, index: DataIndexes): ShowcaseMetrics | null {
  const scenarioList = data.scenarios?.scenarios ?? [];
  if (scenarioList.length === 0) return null;
  const scenario = index.scenarioById.get(slide.scenarioId) ?? scenarioList.find((item) => item.id === slide.scenarioId);
  if (!scenario) return null;
  let map = showcaseMetricsCache.get(slide.build);
  const cacheKey = `${slide.scenarioId}|${slide.scenarioRd}`;
  const cached = map?.get(cacheKey);
  if (cached) return cached;
  const options: SimOptions = {
    ...DEFAULT_SIM_OPTIONS,
    scenario: 'library',
    scenarioId: slide.scenarioId,
    realmDepth: slide.scenarioRd,
  };
  const result = evaluateBuild(slide.build, data, index, options, SHOWCASE_SEED_KEY, ['expected', 'worst']);
  const expected = result.expected;
  const turnsRaw = expected.ttkTurns ?? expected.clearTurns ?? null;
  const surv = Number.isFinite(expected.teamHpRemainingPct) ? expected.teamHpRemainingPct : 0;
  const metrics: ShowcaseMetrics = {
    damage: Number.isFinite(expected.totalDamage) ? Math.max(0, expected.totalDamage) : 0,
    turns: turnsRaw != null && Number.isFinite(turnsRaw) ? Math.max(0, turnsRaw) : null,
    survivabilityPct: Math.max(0, Math.min(100, surv)),
    consistencyPct: consistencyOf(expected.totalDamage, result.worst.totalDamage).pct,
    outcome: expected.outcome ?? 'timeout',
    scenarioId: slide.scenarioId,
    scenarioLabel: scenarioDisplayName(data, slide.scenarioId),
  };
  if (!map) {
    map = new Map<string, ShowcaseMetrics>();
    showcaseMetricsCache.set(slide.build, map);
  }
  map.set(cacheKey, metrics);
  return metrics;
}

export interface ShowcaseMetricView {
  key: 'damage' | 'turns' | 'survivability' | 'consistency';
  label: string;
  value: string;
  barPct: number;
  zero: boolean;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function formatTurnsValue(turns: number | null | undefined): string {
  if (turns == null || !Number.isFinite(turns)) return '—';
  const n = Math.max(1, Math.round(turns));
  return `${n} ${n === 1 ? 'turn' : 'turns'}`;
}

export function formatPercentValue(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return '—';
  const v = clampPct(pct);
  if (v >= 99.95) return '100%';
  return `${v.toFixed(1)}%`;
}

/** Hero metric cells (label, formatted value and 0-100 bar fill). */
export function showcaseMetricViews(metrics: ShowcaseMetrics | null | undefined): ShowcaseMetricView[] {
  const damage = metrics ? metrics.damage : null;
  const turns = metrics ? metrics.turns : null;
  const surv = metrics ? metrics.survivabilityPct : null;
  const cons = metrics ? metrics.consistencyPct : null;
  const damagePositive = damage != null && damage > 0;
  const turnsBar = turns != null ? Math.max(8, Math.min(100, Math.round(100 / Math.max(1, turns)))) : 0;
  return [
    {
      key: 'damage', label: 'Damage',
      value: damage == null ? '—' : formatDamage(damage),
      barPct: damagePositive ? 100 : 0,
      zero: !damagePositive,
    },
    {
      key: 'turns', label: 'Turns',
      value: formatTurnsValue(turns),
      barPct: turnsBar,
      zero: turnsBar <= 0,
    },
    {
      key: 'survivability', label: 'Survivability',
      value: formatPercentValue(surv),
      barPct: surv == null ? 0 : clampPct(surv),
      zero: surv == null || surv <= 0,
    },
    {
      key: 'consistency', label: 'Consistency',
      value: cons == null ? '—' : `${Math.round(clampPct(cons))}%`,
      barPct: cons == null ? 0 : clampPct(cons),
      zero: cons == null || cons <= 0,
    },
  ];
}

export interface AtlasTotals {
  records: number;
  scenarios: number;
  creatures: number;
  specs: number;
}

/**
 * Real Atlas totals from committed meta counts (falls back to loaded shard lengths).
 * Records = the 10 catalog shards: creatures, traits, materials, spells, specs, perks, relics,
 * cards, artifact mods and gem properties (6,609 at v4.12.0).
 */
export function atlasTotals(data: AppData): AtlasTotals {
  const counts = (data.meta?.counts ?? {}) as unknown as Record<string, unknown>;
  const count = (key: string, fallback: number): number => {
    const value = Number(counts[key]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  const creatures = count('creatures', data.creatures?.length ?? 0);
  const traits = count('traits', data.traits?.length ?? 0);
  const materials = count('materials', data.materials?.length ?? 0);
  const spells = count('spells', data.spells?.length ?? 0);
  const specs = count('specs', data.specs?.length ?? 0);
  const perks = count('perks', data.perks?.length ?? 0);
  const relics = count('relics', data.relics?.length ?? 0);
  const cards = count('cards', data.cards?.length ?? 0);
  const artifactMods = count('artifactMods', data.artifactMods?.length ?? 0);
  const gemProps = count('gemProps', data.gemProps?.length ?? 0);
  const records = creatures + traits + materials + spells + specs + perks + relics + cards + artifactMods + gemProps;
  const scenarios = count('scenarios', data.scenarios?.scenarios?.length ?? 0);
  return { records, scenarios, creatures, specs };
}

/** Formatted Atlas totals for display (comma-grouped). */
export function formattedAtlasTotals(totals: AtlasTotals): { key: keyof AtlasTotals; label: string; value: string }[] {
  return [
    { key: 'records', label: 'records', value: formatNumber(totals.records) },
    { key: 'scenarios', label: 'scenarios', value: formatNumber(totals.scenarios) },
    { key: 'creatures', label: 'creatures', value: formatNumber(totals.creatures) },
    { key: 'specs', label: 'specs', value: formatNumber(totals.specs) },
  ];
}

export interface SavedBuildVisual {
  palette: ClassPalette;
  specName: string;
  className: string;
  specIconUrl: string | null;
  sprites: string[];
  partyCount: number;
  shortDate: string;
  longDate: string;
}

function shortDateOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Display info for saved-build cards (continue + recent). */
export function savedBuildVisual(build: Build, data: AppData, index: DataIndexes): SavedBuildVisual {
  const spec = specInfoForBuild(build, data, index);
  const className = buildClassName(build, index);
  return {
    palette: paletteForClass(className),
    specName: spec.specName,
    className: className || 'No class',
    specIconUrl: spec.specIconUrl,
    sprites: artSpritesForBuild(build, index),
    partyCount: (build.party ?? []).filter((slot) => !!slot.creatureId).length,
    shortDate: shortDateOf(build.updatedAt),
    longDate: formatDate(build.updatedAt),
  };
}
