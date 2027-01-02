/**
 * Home showcase data for the Director's Cut Living Portal homepage.
 *
 * v5.2.0: the homepage showcase (hero, Daily featured, Recommended, More like yours,
 * Community builds) uses **real approved Shared builds only** — the approved Worker feed
 * merged with the committed Shared shard. No curated showcase builds, no simulated metrics
 * and no curated fallback appear on the homepage.
 *
 * The curated showcase builds (`curatedShowcase.json` + `evaluateShowcaseSlide`) remain
 * exported here for the legacy read-only `/showcase/:slug` route page only.
 */
import type {
  AppData, Build, DataIndexes, GemPlan, NetherPlan, PartySlot, RelicPlan, SharedBuildRecord,
} from '../../lib/types';
import { makeEmptyArtifact, makeEmptyGem, makeEmptyNether } from '../../lib/build';
import { consistencyOf } from '../../lib/sim/metrics';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from '../../lib/sim/types';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { gameIconUrl } from '../../lib/gameIcons';
import { formatDate } from '../../lib/format';
import curatedDefsJson from './curatedShowcase.json';
import type { FxKey, HeroFxSet } from './showcaseFx';

export const SHOWCASE_SIZE = 5;
/** Max approved Shared builds shown in the hero portal. */
export const APPROVED_HERO_LIMIT = 5;
/** Max approved Shared builds shown in the Recommended rail. */
export const APPROVED_RECOMMENDED_LIMIT = 6;
/** Auto-advance interval for the hero carousel (mirrors welcomeRotation.ts + CSS fills). */
export const SHOWCASE_INTERVAL_MS = 6600;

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
  /** Raw relative sprite paths: primary creatures of the first four filled slots. */
  sprites: string[];
  /** Seven raw sprite paths for the Living Portal diorama (primaries + fusions of the party). */
  heroSprites: string[];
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

/**
 * Living Portal hero art: up to seven real sprites taken from the build's own party —
 * primary creatures first, then fusion sprites — so every slot on the diorama is real art.
 */
export function heroArtForBuild(build: Build, index: DataIndexes): string[] {
  const primary: string[] = [];
  const fusion: string[] = [];
  for (const slot of build.party ?? []) {
    const p = slot.creatureId ? index.creatureById.get(slot.creatureId)?.sprite : null;
    if (p) primary.push(p);
    const f = slot.fusionId ? index.creatureById.get(slot.fusionId)?.sprite : null;
    if (f) fusion.push(f);
  }
  const out: string[] = [];
  const push = (sprite: string | null | undefined) => {
    if (sprite && out.length < 7 && !out.includes(sprite)) out.push(sprite);
  };
  // Diorama order: main, left, right, front (slot-1 fusion), far-left, far-right, crown (slot-2 fusion).
  push(primary[0]); push(primary[1]); push(primary[2]); push(fusion[0]); push(primary[3]); push(primary[4]); push(fusion[1]);
  for (const sprite of [...primary.slice(5), ...fusion.slice(2), ...fusion, ...primary]) push(sprite);
  return out;
}

/* --------------------------------------------------------------------------
   Real approved Shared builds — the only homepage showcase source (v5.2.0)
   -------------------------------------------------------------------------- */

export interface ApprovedBuildCard {
  key: string;
  recordId: string;
  slug: string;
  title: string;
  /** Suggested copy name from the Shared record (real metadata). */
  buildName: string;
  href: string;
  owner: string;
  className: string;
  classKey: string;
  palette: ClassPalette;
  specId: string | null;
  specName: string;
  classIconUrl: string | null;
  specIconUrl: string | null;
  /** Primary creature sprites from the build's first four filled slots. */
  sprites: string[];
  /** Up to seven real sprites (primaries + fusions) for the Living Portal diorama. */
  heroSprites: string[];
  /** Spell / relic / creature FX atlases derived from the build's own contents. */
  fx: HeroFxSet;
  stageLabel: string | null;
  rd: number | null;
  tags: string[];
  description: string;
  approvedAt: string;
  build: Build;
}

const CLASS_HERO_FX: Readonly<Record<string, HeroFxSet>> = {
  chaos: { spell: 'firestorm', relic: 'relicblazefury', creature: 'asura' },
  death: { spell: 'darksummoning', relic: 'relicarbiter', creature: 'animatus' },
  life: { spell: 'holyexplosion', relic: 'relic5740ng', creature: 'seraph' },
  nature: { spell: 'lightningstorm', relic: 'relicblazefury', creature: 'herbling' },
  sorcery: { spell: 'volcano', relic: 'relicarbiter', creature: 'efreet' },
};
const DEFAULT_HERO_FX: HeroFxSet = CLASS_HERO_FX.chaos;

const SPELL_FX_RULES: ReadonlyArray<{ fx: FxKey; pattern: RegExp }> = [
  { fx: 'volcano', pattern: /\b(volcano|lava|magma|eruption|inferno)\b/i },
  { fx: 'meteorshower', pattern: /\b(meteor|comet|starfall)\b/i },
  { fx: 'firestorm', pattern: /\b(fire|flame|burn|blaze|firestorm|wildfire)\b/i },
  { fx: 'lightningstorm', pattern: /\b(lightning|thunder|storm|shock|electr)/i },
  { fx: 'holyexplosion', pattern: /\b(holy|radiant|divine|light|heaven|smite|seraph)\b/i },
  { fx: 'darksummoning', pattern: /\b(dark|death|necro|summon|doom|shadow|plague|corpse|demon|curse)\b/i },
];

const RELIC_FX_BY_ID: Readonly<Record<string, FxKey>> = {
  'relic:blazefury': 'relicblazefury',
  'relic:arbiter': 'relicarbiter',
  'relic:5740-ng': 'relic5740ng',
};

const CREATURE_FX_RULES: ReadonlyArray<{ fx: FxKey; pattern: RegExp }> = [
  { fx: 'asura', pattern: /asura/i },
  { fx: 'seraph', pattern: /seraph/i },
  { fx: 'herbling', pattern: /herbling/i },
  { fx: 'efreet', pattern: /efreet/i },
  { fx: 'animatus', pattern: /lich|animat/i },
];

function spellIdsOfBuild(build: Build): string[] {
  const ids: string[] = [];
  const add = (id: string | null | undefined) => {
    if (typeof id === 'string' && id.trim() && !ids.includes(id)) ids.push(id);
  };
  for (const slot of build.party ?? []) {
    add(slot.artifact?.spellSlotId);
    for (const gem of slot.gems ?? []) add(gem?.spellId);
    for (const id of slot.nether?.spellIds ?? []) add(id);
  }
  return ids;
}

/**
 * Pick real FX atlases for a hero build from the build's own contents: its socketed /
 * nether / artifact spells, its planned relics and its party creatures (then class fallback).
 */
export function heroFxForBuild(build: Build, index: DataIndexes): HeroFxSet {
  const className = buildClassName(build, index).toLowerCase();
  const fallback = CLASS_HERO_FX[className] ?? DEFAULT_HERO_FX;

  let spellFx: FxKey | null = null;
  for (const id of spellIdsOfBuild(build)) {
    const spell = index.spellById.get(id) as
      | { name?: string; text?: string; klass?: string; tags?: unknown }
      | undefined;
    if (!spell) continue;
    const haystack = [
      spell.name ?? '',
      spell.text ?? '',
      spell.klass ?? '',
      JSON.stringify(spell.tags ?? {}),
    ].join(' ');
    const hit = SPELL_FX_RULES.find((rule) => rule.pattern.test(haystack));
    if (hit) {
      spellFx = hit.fx;
      break;
    }
  }

  let relicFx: FxKey | null = null;
  for (const relic of build.relics ?? []) {
    const mapped = relic?.relicId ? RELIC_FX_BY_ID[relic.relicId] : undefined;
    if (mapped) {
      relicFx = mapped;
      break;
    }
  }

  let creatureFx: FxKey | null = null;
  for (const slot of build.party ?? []) {
    for (const id of [slot.creatureId, slot.fusionId]) {
      if (!id) continue;
      const creature = index.creatureById.get(id);
      if (!creature) continue;
      const haystack = `${creature.name ?? ''} ${creature.family ?? ''}`;
      const hit = CREATURE_FX_RULES.find((rule) => rule.pattern.test(haystack));
      if (hit) {
        creatureFx = hit.fx;
        break;
      }
    }
    if (creatureFx) break;
  }

  return {
    spell: spellFx ?? fallback.spell,
    relic: relicFx ?? fallback.relic,
    creature: creatureFx ?? fallback.creature,
  };
}

function cleanText(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Map one approved Shared record to the homepage card model using real metadata only.
 * Class is derived from the build's effective class (fusion class first), spec prefers
 * `build.specializationId` resolved through the data index, and the sprite / FX art comes
 * from the build's own party, spells and relics. Returns null when the record has no build.
 */
export function approvedBuildCard(
  record: SharedBuildRecord | null | undefined,
  index: DataIndexes,
): ApprovedBuildCard | null {
  if (!record || typeof record !== 'object') return null;
  const build = record.build;
  if (!build || !Array.isArray(build.party) || build.party.length === 0) return null;
  // A real showcase build needs at least one creature in its party.
  if (!build.party.some((slot) => !!slot && (!!slot.creatureId || !!slot.fusionId))) return null;
  const slug = cleanText(record.slug) || cleanText(record.id).replace(/^shared:/, '');
  if (!slug) return null;
  const title = cleanText(record.name) || cleanText(record.buildName) || 'Shared build';
  const rawClass = buildClassName(build, index);
  const specId = build.specializationId ?? record.specId ?? null;
  const spec = specId ? index.specById.get(specId) : null;
  const specName = cleanText(spec?.name) || cleanText(record.specName) || 'Any specialization';
  const className = rawClass || 'No class';
  const stageOk = !!record.stage && record.stage !== 'unknown' && cleanText(record.stageLabel).length > 0;
  const rd = typeof record.rd === 'number' && Number.isFinite(record.rd) && record.rd > 0
    ? Math.trunc(record.rd)
    : null;
  const tags = Array.isArray(record.tags)
    ? record.tags.map((tag) => cleanText(tag)).filter(Boolean).slice(0, 4)
    : [];
  return {
    key: cleanText(record.id) || `shared:${slug}`,
    recordId: cleanText(record.id),
    slug,
    title,
    buildName: cleanText(record.buildName),
    href: `/shared/${encodeURIComponent(slug)}`,
    owner: cleanText(record.author) || cleanText(record.credit) || 'Unknown submitter',
    className,
    classKey: rawClass.toLowerCase(),
    palette: paletteForClass(rawClass),
    specId,
    specName,
    classIconUrl: rawClass ? gameIconUrl('class', rawClass) : null,
    specIconUrl: specId ? gameIconUrl('spec', specId) : null,
    sprites: artSpritesForBuild(build, index),
    heroSprites: heroArtForBuild(build, index),
    fx: heroFxForBuild(build, index),
    stageLabel: stageOk ? cleanText(record.stageLabel) : null,
    rd,
    tags,
    description: cleanText(record.description),
    approvedAt: cleanText(record.approvedAt),
    build,
  };
}

/** Approved Shared records → homepage cards (deduped by slug, null builds skipped). */
export function approvedBuildCards(
  records: readonly SharedBuildRecord[] | null | undefined,
  index: DataIndexes,
): ApprovedBuildCard[] {
  const out: ApprovedBuildCard[] = [];
  const seen = new Set<string>();
  for (const record of records ?? []) {
    const card = approvedBuildCard(record, index);
    if (!card) continue;
    const key = card.slug.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(card);
  }
  return out;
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
    heroSprites: heroArtForBuild(build, index),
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
