/* Pure helpers for the Codex Materials and Scenarios tabs.
   Source tones mirror the Data explorer / ledger vocabulary (Game, Wiki, Game + Wiki, Unknown)
   and never expose pipeline confidence wording. */
import type { Material, ScenarioDef, ScenarioEnemySpec } from '../../lib/types';
import { confidenceLabel, evidenceKind, sourceLabel, type SourceLabel, type SourceTone } from '../../lib/sourceLabels';
import { compareText } from './codexUtils';

/* ------------------------------------------------------------------ */
/* Source tones                                                        */
/* ------------------------------------------------------------------ */

export const SOURCE_TONE_LABELS: Readonly<Record<SourceTone, SourceLabel>> = {
  game: 'Game',
  wiki: 'Wiki',
  both: 'Game + Wiki',
  unknown: 'Unknown',
};

export function sourceLabelForTone(tone: SourceTone): SourceLabel {
  return SOURCE_TONE_LABELS[tone];
}

export interface ClaimLike {
  kind?: string | null;
  evidence?: string | null;
  confidence?: string | null;
}

/** Evidence tone for a claim list. Unknown claims and ignored mechanical kinds do not count. */
export function claimsSourceTone(
  claims: readonly ClaimLike[] | null | undefined,
  ignoreKinds?: ReadonlySet<string>,
): SourceTone {
  let game = false;
  let wiki = false;
  for (const claim of claims ?? []) {
    if (!claim || typeof claim !== 'object') continue;
    if (ignoreKinds && typeof claim.kind === 'string' && ignoreKinds.has(claim.kind)) continue;
    if (claim.confidence === 'unknown') continue;
    const evidence = claim.evidence;
    if (evidence == null || evidence === '' || evidence === 'none') continue;
    const kind = evidenceKind(evidence);
    if (kind === 'game' || kind === 'both') game = true;
    if (kind === 'wiki' || kind === 'both') wiki = true;
  }
  if (game && wiki) return 'both';
  if (game) return 'game';
  if (wiki) return 'wiki';
  return 'unknown';
}

const MATERIAL_USAGE_KINDS: ReadonlySet<string> = new Set(['traitSlot']);

export function materialSourceTone(m: Pick<Material, 'acquisition'>): SourceTone {
  return claimsSourceTone(m.acquisition, MATERIAL_USAGE_KINDS);
}

export function scenarioSourceTone(s: Pick<ScenarioDef, 'provenance'>): SourceTone {
  return claimsSourceTone(s.provenance);
}

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */

export const MATERIAL_SOURCE_FILTERS = ['all', 'game', 'wiki', 'both', 'unknown'] as const;
export type MaterialSourceFilter = (typeof MATERIAL_SOURCE_FILTERS)[number];

export function isMaterialSourceFilter(value: string | null | undefined): value is MaterialSourceFilter {
  return value != null && (MATERIAL_SOURCE_FILTERS as readonly string[]).includes(value);
}

export const SOURCE_FILTER_LABELS: Readonly<Record<MaterialSourceFilter, string>> = {
  all: 'All sources',
  game: 'Game',
  wiki: 'Wiki',
  both: 'Game + Wiki',
  unknown: 'Unknown',
};

export const MATERIAL_ACQUISITION_FILTERS = [
  'all', 'mission', 'godShop', 'mastery', 'treasure', 'nether', 'boss', 'unknown',
] as const;
export type MaterialAcquisitionFilter = (typeof MATERIAL_ACQUISITION_FILTERS)[number];
export type MaterialAcquisition = Exclude<MaterialAcquisitionFilter, 'all'>;

export function isMaterialAcquisitionFilter(value: string | null | undefined): value is MaterialAcquisitionFilter {
  return value != null && (MATERIAL_ACQUISITION_FILTERS as readonly string[]).includes(value);
}

export const MATERIAL_ACQUISITION_LABELS: Readonly<Record<MaterialAcquisitionFilter, string>> = {
  all: 'All acquisitions',
  mission: 'Assassination mission',
  godShop: 'Mission · God shop',
  mastery: 'Creature Master',
  treasure: 'Treasure',
  nether: 'Nether Boss',
  boss: 'Boss / special',
  unknown: 'No documented source',
};

const ACQUISITION_KIND_ORDER: ReadonlyArray<{ kind: string; bucket: MaterialAcquisition }> = [
  { kind: 'mastery', bucket: 'mastery' },
  { kind: 'netherBoss', bucket: 'nether' },
  { kind: 'nethermancer', bucket: 'nether' },
  { kind: 'godShop', bucket: 'godShop' },
  { kind: 'mission', bucket: 'mission' },
  { kind: 'treasure', bucket: 'treasure' },
  { kind: 'boss', bucket: 'boss' },
  { kind: 'special', bucket: 'boss' },
];

/** Disjoint acquisition bucket derived from the non-mechanical acquisition claims. */
export function materialAcquisition(m: Pick<Material, 'acquisition'>): MaterialAcquisition {
  for (const { kind, bucket } of ACQUISITION_KIND_ORDER) {
    if ((m.acquisition ?? []).some((claim) => claim?.kind === kind)) return bucket;
  }
  return 'unknown';
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

export const SCENARIO_CATEGORIES = ['realm', 'story', 'nether', 'gate', 'master', 'falsegod'] as const;
export type ScenarioCategory = (typeof SCENARIO_CATEGORIES)[number];
export type ScenarioCategoryFilter = 'all' | ScenarioCategory;

export function isScenarioCategoryFilter(value: string | null | undefined): value is ScenarioCategoryFilter {
  return value === 'all' || (value != null && (SCENARIO_CATEGORIES as readonly string[]).includes(value));
}

export const SCENARIO_CATEGORY_LABELS: Readonly<Record<ScenarioCategory, string>> = {
  realm: 'Realm encounter',
  story: 'Story boss',
  nether: 'Nether boss',
  gate: 'Gate of the Gods',
  master: 'Rodian Master',
  falsegod: 'False God',
};

export const SCENARIO_CATEGORY_SHORT_LABELS: Readonly<Record<ScenarioCategory, string>> = {
  realm: 'Realm',
  story: 'Story',
  nether: 'Nether',
  gate: 'Gate',
  master: 'Master',
  falsegod: 'False God',
};

export function scenarioCategoryLabel(category: ScenarioDef['category'] | string): string {
  return SCENARIO_CATEGORY_LABELS[category as ScenarioCategory] ?? String(category);
}

export function scenarioCategoryShortLabel(category: ScenarioDef['category'] | string): string {
  return SCENARIO_CATEGORY_SHORT_LABELS[category as ScenarioCategory] ?? String(category);
}

export const SCENARIO_CATEGORY_TONES: Readonly<Record<ScenarioDef['category'], string>> = {
  realm: 'mini-green',
  story: 'mini-gold',
  nether: 'mini-violet',
  gate: 'mini-blue',
  master: '',
  falsegod: 'mini-red',
};

export const SCENARIO_POLICY_FILTERS = ['all', 'data-backed', 'proxy', 'profile-only', 'mixed'] as const;
export type ScenarioPolicyFilter = (typeof SCENARIO_POLICY_FILTERS)[number];
export type ScenarioPolicy = ScenarioDef['statsPolicy'];

export function isScenarioPolicyFilter(value: string | null | undefined): value is ScenarioPolicyFilter {
  return value != null && (SCENARIO_POLICY_FILTERS as readonly string[]).includes(value);
}

export const SCENARIO_POLICY_LABELS: Readonly<Record<ScenarioPolicy, string>> = {
  'data-backed': 'Data-backed',
  proxy: 'Proxy',
  'profile-only': 'Profile-only',
  mixed: 'Mixed',
};

export function statsPolicyLabel(policy: ScenarioPolicy): string {
  return SCENARIO_POLICY_LABELS[policy] ?? String(policy);
}

export const SCENARIO_POLICY_TONES: Readonly<Record<ScenarioPolicy, string>> = {
  'data-backed': 'mini-green',
  proxy: 'mini-gold',
  'profile-only': '',
  mixed: 'mini-violet',
};

/** Honest readiness wording, aligned with the Data ledger's scenario readiness note. */
export const SCENARIO_POLICY_NOTES: Readonly<Record<ScenarioPolicy, string>> = {
  'data-backed': 'Waves resolve to catalogued creatures with base stats; usable as a data-backed simulator encounter.',
  proxy: 'Representative or Avatar-backed template: waves use labelled proxy estimates, so it falls back with a warning in the Simulator.',
  'profile-only': 'Profile-only reference entry: no waves are documented, so it is not simulator-ready and falls back with a warning.',
  mixed: 'Mix of data-backed waves and labelled estimates; treat the estimated parts as proxy.',
};

export function scenarioConfidenceLabel(confidence: ScenarioDef['confidence']): string {
  return confidenceLabel(confidence) ?? 'Profile';
}

/* Each scenario column sorts in both directions; the historical ids (name, depth,
   category) keep their original direction so old deep links still work. */
export const SCENARIO_SORTS = [
  'name', 'name-desc', 'depth', 'depth-desc', 'category', 'category-desc',
] as const;
export type ScenarioSort = (typeof SCENARIO_SORTS)[number];

export function isScenarioSort(value: string | null | undefined): value is ScenarioSort {
  return value != null && (SCENARIO_SORTS as readonly string[]).includes(value);
}

export const SCENARIO_SORT_LABELS: Readonly<Record<ScenarioSort, string>> = {
  name: 'Name A–Z',
  'name-desc': 'Name Z–A',
  depth: 'Realm depth low → high',
  'depth-desc': 'Realm depth high → low',
  category: 'Category (Realm → False God)',
  'category-desc': 'Category (False God → Realm)',
};

const SCENARIO_CATEGORY_ORDER: Readonly<Record<ScenarioDef['category'], number>> = {
  realm: 0, story: 1, nether: 2, gate: 3, master: 4, falsegod: 5,
};

export function compareScenarioSort(a: ScenarioDef, b: ScenarioDef, sort: ScenarioSort): number {
  if (sort === 'depth' || sort === 'depth-desc') {
    const aMissing = a.realmDepth == null || !Number.isFinite(a.realmDepth);
    const bMissing = b.realmDepth == null || !Number.isFinite(b.realmDepth);
    if (aMissing || bMissing) {
      if (aMissing && bMissing) return compareText(a.name, b.name);
      return aMissing ? 1 : -1; /* missing depth always sorts last */
    }
    const da = a.realmDepth as number;
    const db = b.realmDepth as number;
    if (da !== db) return sort === 'depth-desc' ? db - da : da - db;
    return compareText(a.name, b.name);
  }
  if (sort === 'category' || sort === 'category-desc') {
    const ca = SCENARIO_CATEGORY_ORDER[a.category] ?? 99;
    const cb = SCENARIO_CATEGORY_ORDER[b.category] ?? 99;
    const delta = sort === 'category-desc' ? cb - ca : ca - cb;
    if (delta !== 0) return delta;
    return compareText(a.name, b.name);
  }
  if (sort === 'name-desc') return compareText(b.name, a.name);
  return compareText(a.name, b.name);
}

export interface ScenarioEnemySummary {
  key: string;
  creatureId: string | null;
  creatureName: string | null;
  fusionId: string | null;
  fusionName: string | null;
  label: string | null;
  level: number | null;
  isBoss: boolean;
}

/** Resolve a scenario enemy's creature/fusion ids to display names (never invents a name). */
export function summarizeScenarioEnemy(
  enemy: ScenarioEnemySpec,
  index: number,
  creatureName: (id: string) => string | undefined,
): ScenarioEnemySummary {
  const creatureId = enemy.creatureId ?? null;
  const fusionId = enemy.fusionId ?? null;
  const label = enemy.label?.trim() || null;
  return {
    key: `${creatureId ?? 'none'}:${fusionId ?? ''}:${index}`,
    creatureId,
    creatureName: creatureId ? creatureName(creatureId) ?? null : null,
    fusionId,
    fusionName: fusionId ? creatureName(fusionId) ?? null : null,
    label,
    level: enemy.level ?? null,
    isBoss: !!enemy.isBoss,
  };
}

/** Human label for a provenance evidence value (neutral: derived / wiki / game). */
export function provenanceSourceLabel(evidence: string): SourceLabel {
  return sourceLabel(evidence);
}

/** Compact scenario enemy summary for list rows: total enemies, wave count and a few names. */
export interface ScenarioEnemyBrief {
  enemyCount: number;
  waveCount: number;
  firstWaveCount: number;
  names: string[];
  hasBoss: boolean;
  hasProxy: boolean;
}

export function summarizeScenarioEnemies(
  scenario: Pick<ScenarioDef, 'waves'>,
  creatureName: (id: string) => string | undefined,
  limit = 3,
): ScenarioEnemyBrief {
  const waves = scenario.waves ?? [];
  const names: string[] = [];
  let enemyCount = 0;
  let hasBoss = false;
  let hasProxy = false;
  for (const wave of waves) {
    for (const enemy of wave.enemies ?? []) {
      enemyCount += 1;
      if (enemy.isBoss) hasBoss = true;
      if (enemy.proxyStats) hasProxy = true;
      const base = enemy.creatureId ? creatureName(enemy.creatureId) : undefined;
      const fusion = enemy.fusionId ? creatureName(enemy.fusionId) : undefined;
      const label = enemy.label?.trim() || undefined;
      const name = base && fusion
        ? `${base} + ${fusion}`
        : base ?? fusion ?? label ?? enemy.creatureId ?? null;
      if (name && !names.includes(name)) names.push(name);
    }
  }
  return {
    enemyCount,
    waveCount: waves.length,
    firstWaveCount: waves[0]?.enemies?.length ?? 0,
    names: names.slice(0, limit),
    hasBoss,
    hasProxy,
  };
}

/** Profile-only entries and entries without waves cannot be simulated; proxy entries can. */
export function isScenarioSimulatable(scenario: Pick<ScenarioDef, 'statsPolicy' | 'waves'>): boolean {
  if (scenario.statsPolicy === 'profile-only') return false;
  return (scenario.waves ?? []).some((wave) => (wave.enemies ?? []).length > 0);
}

/** Numbers reads `?scenario=library&scenarioId=...` and applies it as a link pick. */
export function simulateScenarioHref(buildId: string | null | undefined, scenarioId: string): string | null {
  const id = (buildId ?? '').trim();
  if (!id || !scenarioId.trim()) return null;
  return `/build/${encodeURIComponent(id)}/numbers?scenario=library&scenarioId=${encodeURIComponent(scenarioId)}`;
}

/** Most recently updated local build, used as the default Numbers handoff target. */
export function pickSimulateBuildId(
  builds: readonly { id: string; updatedAt?: string | null }[],
): string | null {
  let best: { id: string; at: number; index: number } | null = null;
  builds.forEach((build, index) => {
    if (!build?.id) return;
    const parsed = build.updatedAt ? Date.parse(build.updatedAt) : NaN;
    const at = Number.isFinite(parsed) ? parsed : 0;
    if (!best || at > best.at || (at === best.at && index > best.index)) {
      best = { id: build.id, at, index };
    }
  });
  return best ? (best as { id: string }).id : null;
}

export function matchesSourceToneFilter(tone: SourceTone, filter: MaterialSourceFilter): boolean {
  return filter === 'all' || tone === filter;
}
