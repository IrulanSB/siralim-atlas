import type { AppData, DataIndexes, ScenarioDef } from '../types';
import { resolveSimScenario } from './scenarios';
import type { ResolvedScenario, SimOptions } from './types';
import { DEFAULT_SIM_OPTIONS } from './types';

export type AnchorDepth = 240 | 415;

export interface BenchmarkLadderCheck {
  id: 'target' | 'boss' | 'anchor';
  label: string;
  purpose: string;
  scenarioId: string | null;
  def: ScenarioDef | null;
  resolved: ResolvedScenario | null;
  options: SimOptions | null;
  realmDepth: number | null;
  readiness: ScenarioDef['statsPolicy'] | null;
  isProxy: boolean;
  available: boolean;
  why: string[];
}

export interface BenchmarkLadder {
  targetRd: number | null;
  targetLevel: number;
  anchorDepth: AnchorDepth;
  checks: [BenchmarkLadderCheck, BenchmarkLadderCheck, BenchmarkLadderCheck];
  notes: string[];
}

function cloneOptions(options: SimOptions): SimOptions {
  try {
    return JSON.parse(JSON.stringify(options)) as SimOptions;
  } catch {
    return { ...options };
  }
}

function simulatable(def: ScenarioDef): boolean {
  return def.statsPolicy !== 'profile-only' && Array.isArray(def.waves) && def.waves.some((w) => (w?.enemies?.length ?? 0) > 0);
}

function isRealmPack(def: ScenarioDef): boolean {
  return def.category === 'realm' && (def.id.startsWith('realm:pack:') || def.id.startsWith('realm:proxy:'));
}

export function nearestAnchorDepth(targetRd: number | null | undefined): AnchorDepth {
  const rd = typeof targetRd === 'number' && Number.isFinite(targetRd) ? targetRd : 64;
  return rd <= 240 ? 240 : 415;
}

function nearestRealmPack(defs: ScenarioDef[], targetRd: number, opts: { exactDepth?: number; sameRealm?: string | null; preferBelow?: boolean } = {}): ScenarioDef | null {
  let pool = defs.filter((d) => isRealmPack(d) && simulatable(d) && typeof d.realmDepth === 'number' && Number.isFinite(d.realmDepth));
  if (opts.exactDepth != null) pool = pool.filter((d) => d.realmDepth === opts.exactDepth);
  if (pool.length === 0) return null;
  if (opts.sameRealm) {
    const same = pool.filter((d) => d.realm === opts.sameRealm);
    if (same.length > 0) pool = same;
  }
  const below = pool.filter((d) => (d.realmDepth ?? 0) <= targetRd);
  const search = opts.preferBelow && below.length > 0 ? below : pool;
  return [...search].sort((a, b) => {
    const da = Math.abs((a.realmDepth ?? 0) - targetRd);
    const db = Math.abs((b.realmDepth ?? 0) - targetRd);
    if (da !== db) return da - db;
    const ra = (b.realmDepth ?? 0) - (a.realmDepth ?? 0);
    if (ra !== 0) return ra;
    // Prefer data-backed on depth ties, then stable id.
    const pa = a.statsPolicy === 'data-backed' ? 0 : 1;
    const pb = b.statsPolicy === 'data-backed' ? 0 : 1;
    return pa - pb || a.id.localeCompare(b.id);
  })[0] ?? null;
}

function nearestNetherProxy(defs: ScenarioDef[], targetRd: number): ScenarioDef | null {
  const pool = defs.filter((d) =>
    d.category === 'nether' && d.proxy === true && simulatable(d) && typeof d.realmDepth === 'number');
  if (pool.length === 0) return null;
  const below = pool.filter((d) => (d.realmDepth ?? 0) <= targetRd);
  const search = below.length > 0 ? below : pool;
  return [...search].sort((a, b) => {
    const da = Math.abs((a.realmDepth ?? 0) - targetRd);
    const db = Math.abs((b.realmDepth ?? 0) - targetRd);
    if (da !== db) return da - db;
    return (b.realmDepth ?? 0) - (a.realmDepth ?? 0) || a.id.localeCompare(b.id);
  })[0] ?? null;
}

function nearestGateProxy(defs: ScenarioDef[]): ScenarioDef | null {
  return defs.find((d) => d.category === 'gate' && d.id === 'gate:4080:d1' && simulatable(d))
    ?? defs.find((d) => d.category === 'gate' && simulatable(d))
    ?? null;
}

function optionsForDef(base: SimOptions, def: ScenarioDef): SimOptions {
  const opts = cloneOptions(base);
  opts.scenario = 'library';
  opts.scenarioId = def.id;
  opts.enemyLevel = null;
  opts.encounter = null;
  delete opts.lightweight;
  if (typeof def.realmDepth === 'number' && Number.isFinite(def.realmDepth)) {
    opts.realmDepth = Math.max(1, Math.min(99999, Math.round(def.realmDepth)));
  }
  if (def.allyLevel != null && Number.isFinite(def.allyLevel)) {
    opts.level = Math.max(1, Math.min(100000, Math.round(def.allyLevel)));
  }
  return opts;
}

function buildCheck(args: {
  id: BenchmarkLadderCheck['id'];
  label: string;
  purpose: string;
  def: ScenarioDef | null;
  baseOptions: SimOptions;
  data: AppData;
  index: DataIndexes;
  why: string[];
}): BenchmarkLadderCheck {
  const { def, baseOptions, data, index } = args;
  if (!def) {
    return {
      id: args.id,
      label: args.label,
      purpose: args.purpose,
      scenarioId: null,
      def: null,
      resolved: null,
      options: null,
      realmDepth: null,
      readiness: null,
      isProxy: false,
      available: false,
      why: args.why,
    };
  }
  const options = optionsForDef(baseOptions, def);
  const resolved = resolveSimScenario(options, data, index);
  return {
    id: args.id,
    label: args.label,
    purpose: args.purpose,
    scenarioId: def.id,
    def,
    resolved,
    options,
    realmDepth: typeof def.realmDepth === 'number' ? def.realmDepth : null,
    readiness: def.statsPolicy,
    isProxy: def.statsPolicy === 'proxy' || def.proxy === true,
    available: resolved.kind === 'library',
    why: args.why,
  };
}

/**
 * 3-check benchmark ladder built from real scenario data:
 *  1) Target pack — nearest realm pack to Target RD (including labeled proxy RD 100-239 packs).
 *  2) Boss / Nether check — nearest labeled Nether Boss proxy template to Target RD.
 *  3) Anchor depth 240/415 — realm pack at the next anchor (240 when target <= 240, else 415).
 * Pure: returns ids/options/resolved definitions; the caller runs each check.
 */
export function buildBenchmarkLadder(args: {
  data: AppData;
  index: DataIndexes;
  targetRd?: number | null;
  targetLevel?: number | null;
  targetPackId?: string | null;
  anchorDepth?: AnchorDepth | null;
  baseOptions?: SimOptions | null;
  excludeScenarioIds?: string[] | null;
}): BenchmarkLadder {
  const { data, index } = args;
  const defs = Array.isArray(data?.scenarios?.scenarios) ? data.scenarios.scenarios : [];
  const base = args.baseOptions ?? DEFAULT_SIM_OPTIONS;
  const targetRd = typeof args.targetRd === 'number' && Number.isFinite(args.targetRd)
    ? Math.max(1, Math.min(99999, Math.round(args.targetRd)))
    : (typeof base.realmDepth === 'number' && base.realmDepth > 1 ? base.realmDepth : null);
  const effectiveTargetRd = targetRd ?? 64;
  const excluded = new Set(args.excludeScenarioIds ?? []);
  const pool = defs.filter((d) => !excluded.has(d.id));
  const anchorDepth: AnchorDepth = args.anchorDepth === 415 || args.anchorDepth === 240
    ? args.anchorDepth
    : nearestAnchorDepth(effectiveTargetRd);
  const notes: string[] = [];

  // 1) Target pack
  let targetDef: ScenarioDef | null = null;
  if (args.targetPackId) {
    const explicit = pool.find((d) => d.id === args.targetPackId && isRealmPack(d) && simulatable(d));
    if (explicit) targetDef = explicit;
  }
  if (!targetDef) targetDef = nearestRealmPack(pool, effectiveTargetRd);
  if (targetDef) {
    notes.push(`Target pack: ${targetDef.name} (RD ${targetDef.realmDepth}; ${targetDef.statsPolicy}${targetDef.proxy ? ', labeled proxy' : ''}).`);
  } else {
    notes.push('Target pack unavailable: no simulatable realm pack in this snapshot.');
  }

  // 2) Nearest boss / Nether check
  let bossDef = nearestNetherProxy(pool, effectiveTargetRd);
  let bossWhy: string[] = [];
  if (bossDef) {
    bossWhy = [`Nearest labeled Nether Boss proxy template to Target RD ${effectiveTargetRd} (RD ${bossDef.realmDepth}, distance ${Math.abs((bossDef.realmDepth ?? 0) - effectiveTargetRd)}).`];
  } else {
    bossDef = nearestGateProxy(pool);
    bossWhy = bossDef
      ? ['No Nether Boss proxy templates in this snapshot; using the Gate of the Gods proxy boss check instead.']
      : ['No simulatable boss proxy available in this snapshot.'];
  }
  if (bossDef) {
    notes.push(`Boss/Nether check: ${bossDef.name} (RD ${bossDef.realmDepth ?? '—'}; ${bossDef.proxy ? 'labeled proxy' : bossDef.statsPolicy}).`);
  }

  // 3) Anchor depth realm pack
  let anchorDef = nearestRealmPack(pool, anchorDepth, { exactDepth: anchorDepth, sameRealm: targetDef?.realm ?? null });
  if (!anchorDef) anchorDef = nearestRealmPack(pool, anchorDepth, { exactDepth: anchorDepth });
  if (!anchorDef) anchorDef = nearestRealmPack(pool, anchorDepth);
  if (anchorDef) {
    notes.push(`Anchor depth ${anchorDepth}: ${anchorDef.name} (RD ${anchorDef.realmDepth ?? '—'}; ${anchorDef.statsPolicy}).`);
  } else {
    notes.push(`Anchor depth ${anchorDepth} unavailable: no simulatable anchor realm pack in this snapshot.`);
  }
  if (targetRd == null) {
    notes.push('No Target RD supplied; ladder defaulted target pack to RD 64 while anchor uses 240.');
  }

  const targetLevel = typeof args.targetLevel === 'number' && Number.isFinite(args.targetLevel)
    ? Math.max(1, Math.min(100000, Math.round(args.targetLevel)))
    : base.level;

  const targetCheck = buildCheck({
    id: 'target',
    label: 'Target pack',
    purpose: 'Representative realm pack at the build Target Realm Depth (proxy depth packs cover RD 100-239).',
    def: targetDef,
    baseOptions: base,
    data,
    index,
    why: targetDef
      ? [`Nearest realm pack to Target RD ${effectiveTargetRd}: RD ${targetDef.realmDepth}; target RD is metadata only and does not scale enemy level.`]
      : ['No simulatable target pack found.'],
  });
  const bossCheck = buildCheck({
    id: 'boss',
    label: 'Boss / Nether check',
    purpose: 'Nearest labeled Nether Boss proxy template as a boss benchmark between target depth and anchor.',
    def: bossDef,
    baseOptions: base,
    data,
    index,
    why: bossWhy,
  });
  const anchorCheck = buildCheck({
    id: 'anchor',
    label: `Anchor depth ${anchorDepth}`,
    purpose: 'Next milestone realm pack at anchor depth 240 (Gate start) or 415 (endgame).',
    def: anchorDef,
    baseOptions: base,
    data,
    index,
    why: anchorDef
      ? [`Anchor depth ${anchorDepth} (${effectiveTargetRd <= 240 ? 'Gate start / post-midgame anchor' : 'Endgame anchor'}): ${anchorDef.name}.`]
      : [`No anchor pack at depth ${anchorDepth}.`],
  });

  return {
    targetRd,
    targetLevel,
    anchorDepth,
    checks: [targetCheck, bossCheck, anchorCheck],
    notes,
  };
}

/** Convenience: map ladder checks to scenario ids (nulls dropped) for Compare/benchmark runs. */
export function benchmarkLadderScenarioIds(ladder: BenchmarkLadder): string[] {
  return ladder.checks.map((c) => c.scenarioId).filter((id): id is string => !!id);
}
