import type { AppData, Build, DataIndexes, ScenarioDef, SharedBuildRecord } from '../../../lib/types';
import type { CompareEntry } from '../../../lib/compare';
import {
  pickContextScenarios,
  type ScenarioFitBreakdown,
} from '../../../lib/sim/buildContext';
import {
  COMPARE_MAX_SCENARIO_PICKS,
  COMPARE_TARGET_SCENARIO_PICKS,
  COMPARE_SCENARIO_SET_VERSION,
  DEFAULT_GATE_DIFFICULTY,
  classifyCurrentScenario,
  createAutoScenarioPlan,
  extractCompareBuildSignal,
  findCompareScenarioDef,
  parsePickKey,
  pickKeyOf,
  resolveCompareScenarioPlan,
  suggestCompareScenarios,
  type CompareScenarioPickSpec,
  type ResolvedCompareScenarioPick,
} from '../../../lib/sim/compareScenarios';
import type { SimEncounter, SimOptions } from '../../../lib/sim/types';

/* ==========================================================================
 * Numbers scenario selection
 * - Smart auto-pick derived from Compare's suggestion engine (one scenario).
 * - Explicit Compare-link scenario state wins first.
 * - A manual picker choice (or link scenario) is remembered per build in
 *   sessionStorage so auto-pick never overrides it repeatedly.
 * ========================================================================== */

export const NUMBERS_SCENARIO_STORAGE_PREFIX = 'siralim-atlas.numbers.scenario.v1:';
export type NumbersScenarioSource = 'auto' | 'manual' | 'link';
export type ScenarioPatch = Pick<
  SimOptions,
  'scenario' | 'scenarioId' | 'encounter' | 'enemyLevel' | 'realmDepth' | 'level'
>;

/** Scenario-defining subset stored for session restore. */
export function extractScenarioPatch(options: SimOptions): ScenarioPatch {
  return {
    scenario: options.scenario,
    scenarioId: options.scenarioId,
    encounter: options.encounter,
    enemyLevel: options.enemyLevel,
    realmDepth: options.realmDepth,
    level: options.level,
  };
}

const SIM_SCENARIOS = new Set<SimOptions['scenario']>(['dummy', 'realm', 'boss', 'library', 'custom']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validEncounter(value: unknown): value is SimEncounter {
  if (!isPlainObject(value)) return false;
  if (!Array.isArray(value.waves)) return false;
  return value.waves.every((wave) => Array.isArray(wave));
}

function validSimOptionsPatch(raw: Record<string, unknown>, scenarioFieldsOnly = false): Partial<SimOptions> {
  const patch: Partial<SimOptions> = {};
  if (typeof raw.scenario === 'string' && SIM_SCENARIOS.has(raw.scenario as SimOptions['scenario'])) {
    patch.scenario = raw.scenario as SimOptions['scenario'];
  }
  if (raw.scenarioId === null || typeof raw.scenarioId === 'string') patch.scenarioId = raw.scenarioId;
  if (raw.encounter === null || validEncounter(raw.encounter)) patch.encounter = raw.encounter as SimEncounter | null;
  if (raw.enemyLevel === null || (typeof raw.enemyLevel === 'number' && Number.isFinite(raw.enemyLevel))) {
    patch.enemyLevel = raw.enemyLevel as number | null;
  }
  if (typeof raw.realmDepth === 'number' && Number.isFinite(raw.realmDepth)) {
    patch.realmDepth = Math.max(1, Math.round(raw.realmDepth));
  }
  if (typeof raw.level === 'number' && Number.isFinite(raw.level)) {
    patch.level = Math.max(1, Math.round(raw.level));
  }
  if (scenarioFieldsOnly) return patch;

  if (typeof raw.horizon === 'number' && Number.isFinite(raw.horizon)) {
    patch.horizon = Math.max(1, Math.min(20, Math.round(raw.horizon)));
  }
  if (raw.gearMode === 'benchmark' || raw.gearMode === 'max') patch.gearMode = raw.gearMode;
  if (isPlainObject(raw.baseline)) {
    const b = raw.baseline;
    patch.baseline = {
      guildBonuses: b.guildBonuses === true,
      mastery: b.mastery === true,
      knowledge: b.knowledge === true,
      personality: b.personality === true,
    };
  }
  if (isPlainObject(raw.dummy)) {
    const d = raw.dummy;
    const hpOk = d.hp === null || (typeof d.hp === 'number' && Number.isFinite(d.hp));
    const defOk = d.defense === null || (typeof d.defense === 'number' && Number.isFinite(d.defense));
    if (hpOk && defOk) {
      patch.dummy = { hp: d.hp as number | null, defense: d.defense as number | null };
    }
  }
  return patch;
}

function isValidScenarioPatch(patch: Partial<SimOptions> | null | undefined): patch is Partial<SimOptions> {
  if (!patch || !SIM_SCENARIOS.has(patch.scenario as SimOptions['scenario'])) return false;
  if (patch.scenario === 'library') return typeof patch.scenarioId === 'string' && patch.scenarioId.trim() !== '';
  if (patch.scenario === 'custom') {
    const enc = patch.encounter;
    if (!validEncounter(enc)) return false;
    return enc.waves.some((wave) => Array.isArray(wave) && wave.length > 0);
  }
  return true;
}

function cloneOptions(options: SimOptions): SimOptions {
  try {
    return JSON.parse(JSON.stringify(options)) as SimOptions;
  } catch {
    return { ...options };
  }
}

/* --------------------------------------------------------------------------
 * Session storage (per build, session only)
 * -------------------------------------------------------------------------- */

export interface StoredNumbersScenario {
  source: 'manual' | 'link';
  patch: ScenarioPatch;
  pickKey?: string;
  label?: string;
}

function storageAvailable(kind: 'session' | 'local'): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export function numbersScenarioStorageKey(buildId: string): string {
  return `${NUMBERS_SCENARIO_STORAGE_PREFIX}${buildId}`;
}

export function readStoredNumbersScenario(buildId: string): StoredNumbersScenario | null {
  if (!buildId) return null;
  const store = storageAvailable('session');
  if (!store) return null;
  try {
    const raw = store.getItem(numbersScenarioStorageKey(buildId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return null;
    const source = parsed.source === 'link' ? 'link' : parsed.source === 'manual' ? 'manual' : null;
    const patch = isPlainObject(parsed.patch) ? validSimOptionsPatch(parsed.patch, true) : null;
    if (!source || !isValidScenarioPatch(patch)) return null;
    return {
      source,
      patch: patch as ScenarioPatch,
      ...(typeof parsed.pickKey === 'string' ? { pickKey: parsed.pickKey } : {}),
      ...(typeof parsed.label === 'string' ? { label: parsed.label } : {}),
    };
  } catch {
    return null;
  }
}

export function writeStoredNumbersScenario(buildId: string, entry: { source: 'manual' | 'link'; options: SimOptions; pickKey?: string; label?: string }): void {
  if (!buildId) return;
  const store = storageAvailable('session');
  if (!store) return;
  try {
    const payload: StoredNumbersScenario = {
      source: entry.source,
      patch: extractScenarioPatch(entry.options),
      ...(entry.pickKey ? { pickKey: entry.pickKey } : {}),
      ...(entry.label ? { label: entry.label } : {}),
    };
    store.setItem(numbersScenarioStorageKey(buildId), JSON.stringify(payload));
  } catch {
    /* storage unavailable / full — the in-memory selection still applies */
  }
}

export function clearStoredNumbersScenario(buildId: string): void {
  if (!buildId) return;
  const store = storageAvailable('session');
  if (!store) return;
  try {
    store.removeItem(numbersScenarioStorageKey(buildId));
  } catch {
    /* ignore */
  }
}

/* --------------------------------------------------------------------------
 * Single-pick resolution
 * -------------------------------------------------------------------------- */

export interface ResolvedNumbersPick {
  spec: CompareScenarioPickSpec;
  options: SimOptions;
  pick: ResolvedCompareScenarioPick | null;
  label: string;
  detail: string;
  reasons: string[];
}

export function resolveNumbersPick(
  spec: CompareScenarioPickSpec,
  baseOptions: SimOptions,
  data: AppData,
  index: DataIndexes,
): ResolvedNumbersPick | null {
  if (spec.kind === 'current') {
    const options = cloneOptions(baseOptions);
    delete options.lightweight;
    return {
      spec,
      options,
      pick: null,
      label: 'Current settings',
      detail: 'Current simulator scenario kept as-is.',
      reasons: ['Current simulator scenario from settings.'],
    };
  }
  const resolved = resolveCompareScenarioPlan({
    plan: {
      version: COMPARE_SCENARIO_SET_VERSION,
      mode: 'custom',
      picks: [spec],
      gateDifficulty: DEFAULT_GATE_DIFFICULTY,
    },
    baseOptions,
    data,
    index,
  });
  const pick = resolved.picks[0];
  if (!pick) return null;
  return {
    spec,
    options: pick.options,
    pick,
    label: pick.label,
    detail: pick.detail,
    reasons: pick.reasons,
  };
}

/* --------------------------------------------------------------------------
 * Auto-pick (Compare suggestion engine, restricted to one scenario)
 * -------------------------------------------------------------------------- */

export interface NumbersAutoPickArgs {
  baseOptions: SimOptions;
  build: Build;
  data: AppData;
  index: DataIndexes;
  /** Optional shared-library origin override (used by tests / callers with a record). */
  record?: SharedBuildRecord | null;
}

export interface NumbersAutoPick {
  spec: CompareScenarioPickSpec;
  pick: ResolvedCompareScenarioPick;
  options: SimOptions;
  reasons: string[];
  notes: string[];
  label: string;
  detail: string;
  /** Engine build-context fit (0–100) when the context picker chose the scenario. */
  fitScore?: number;
  fit?: ScenarioFitBreakdown;
  matchWhy?: string[];
  changeHints?: string[];
  targetRd?: number | null;
  goal?: string | null;
  contextLabel?: string | null;
}

function pickReasonLines(reasons: string[]): string[] {
  const out: string[] = [];
  for (const line of reasons) {
    const clean = line.trim();
    if (clean && !out.includes(clean)) out.push(clean);
  }
  return out;
}

/**
 * Pick one relevant scenario for Numbers from the build's context (stage/RD tags via
 * shared origin, gate hints, realm pack depth) using Compare's suggestion engine.
 * Priority: context library scenario (Gate proxy / realm pack) → Enemy attack benchmark → Dummy.
 */
export function suggestNumbersAutoPick(args: NumbersAutoPickArgs): NumbersAutoPick {
  const { baseOptions, build, data, index } = args;

  // 1) Engine build-context picker: level / Target RD / goal / party mix + fit score.
  try {
    const ctxPick = pickContextScenarios({
      data,
      index,
      build,
      record: args.record ?? null,
      baseOptions,
      gateDifficulty: baseOptions.difficulty != null && baseOptions.difficulty >= 1 ? baseOptions.difficulty : null,
      limit: 1,
    });
    const primary = ctxPick?.primary;
    if (ctxPick && primary) {
      const spec: CompareScenarioPickSpec = { kind: 'library', id: primary.def.id };
      const resolved = resolveNumbersPick(spec, primary.options ?? baseOptions, data, index);
      if (resolved?.pick) {
        const reasons = pickReasonLines([...primary.why, ...primary.change.slice(0, 1)]).slice(0, 6);
        if (reasons.length === 0) reasons.push('Auto-picked from build context and scenario fit.');
        return {
          spec,
          pick: resolved.pick,
          options: resolved.options,
          reasons,
          notes: [...ctxPick.notes, ...primary.change].filter(Boolean),
          label: resolved.label,
          detail: resolved.detail,
          fitScore: primary.score,
          fit: primary.fit,
          matchWhy: primary.why,
          changeHints: primary.change,
          targetRd: ctxPick.context.targetRd,
          goal: ctxPick.context.goal,
          contextLabel: `${primary.info.partyMixLabel} · Target RD ${ctxPick.context.targetRd ?? '—'} · Goal ${ctxPick.context.goal}`,
        };
      }
    }
  } catch {
    // fall through to legacy Compare suggestion engine
  }

  const entry: CompareEntry = {
    key: `numbers:${build.id}`,
    source: 'mine',
    name: build.name || 'Saved build',
    subtitle: '',
    build,
    ...(args.record ? { record: args.record } : {}),
  };
  const signal = extractCompareBuildSignal(entry, data, index);
  const suggestion = suggestCompareScenarios({
    signals: [signal],
    baseOptions,
    data,
    index,
    maxPicks: COMPARE_MAX_SCENARIO_PICKS,
    targetPicks: COMPARE_TARGET_SCENARIO_PICKS,
  });

  const libraryPick = suggestion.picks.find((p) => p.spec.kind === 'library');
  const orderedSpecs: CompareScenarioPickSpec[] = [];
  if (libraryPick) orderedSpecs.push(libraryPick.spec);
  if (suggestion.picks.some((p) => p.spec.kind === 'enemy-attack')) orderedSpecs.push({ kind: 'enemy-attack' });
  if (suggestion.picks.some((p) => p.spec.kind === 'dummy')) orderedSpecs.push({ kind: 'dummy' });
  if (!orderedSpecs.some((s) => s.kind === 'dummy')) orderedSpecs.push({ kind: 'dummy' });

  for (const spec of orderedSpecs) {
    const resolved = resolveNumbersPick(spec, baseOptions, data, index);
    if (!resolved || !resolved.pick) continue;
    const key = pickKeyOf(spec);
    const suggestionReasons = suggestion.picks.find((p) => pickKeyOf(p.spec) === key)?.reasons ?? [];
    const reasons = pickReasonLines([
      ...suggestionReasons,
      ...resolved.pick.reasons,
    ]);
    if (reasons.length === 0) reasons.push('Auto-picked from build context and the scenario library.');
    return {
      spec,
      pick: resolved.pick,
      options: resolved.options,
      reasons,
      notes: suggestion.notes,
      label: resolved.label,
      detail: resolved.detail,
    };
  }

  // Data snapshot without any usable library scenario: evaluate the training dummy directly.
  const fallbackPlan = createAutoScenarioPlan({
    signals: [signal],
    baseOptions,
    data,
    index,
    maxPicks: COMPARE_MAX_SCENARIO_PICKS,
    targetPicks: COMPARE_TARGET_SCENARIO_PICKS,
  });
  const fallbackSpec = fallbackPlan.picks.find((p) => p.kind === 'dummy') ?? { kind: 'dummy' as const };
  const fallback = resolveNumbersPick(fallbackSpec, baseOptions, data, index);
  if (fallback && fallback.pick) {
    return {
      spec: fallbackSpec,
      pick: fallback.pick,
      options: fallback.options,
      reasons: ['Fallback: Training Dummy baseline.'],
      notes: suggestion.notes,
      label: fallback.label,
      detail: fallback.detail,
    };
  }
  // Extremely defensive: evaluate base options untouched.
  const base = cloneOptions(baseOptions);
  base.scenario = 'dummy';
  base.scenarioId = null;
  base.encounter = null;
  return {
    spec: { kind: 'dummy' },
    pick: {
      spec: { kind: 'dummy' },
      key: 'dummy',
      effectiveKind: 'dummy',
      isCurrent: false,
      isAuto: true,
      options: base,
      resolved: {
        id: 'dummy', name: 'Training Dummy', kind: 'dummy', objective: 'dummy',
        allyLevel: base.level, enemyLevel: base.level, realmDepth: base.realmDepth,
        waves: [], statsPolicy: null, confidence: null, warnings: [], unmodeled: [], tags: [],
      },
      summary: { label: 'Training Dummy', detail: 'No enemy turns', objective: 'dummy', badges: ['Dummy'] },
      label: 'Training Dummy',
      detail: 'No enemy turns',
      profile: 'dummy',
      typeLabel: 'Dummy',
      badges: ['Dummy'],
      reasons: ['Fallback: Training Dummy baseline.'],
      warnings: [],
      caveats: [],
      isProxy: false,
      libraryDef: null,
      actorSummary: `Ally Lv ${base.level} · no enemy turns`,
    },
    options: base,
    reasons: ['Fallback: Training Dummy baseline.'],
    notes: suggestion.notes,
    label: 'Training Dummy',
    detail: 'No enemy turns',
  };
}

/* --------------------------------------------------------------------------
 * Route state / query handoff ("Compare in this scenario" → Numbers)
 * -------------------------------------------------------------------------- */

export type NumbersRouteSelection =
  | { kind: 'pick'; spec: CompareScenarioPickSpec; reasons: string[] }
  | { kind: 'options'; patch: Partial<SimOptions>; reasons: string[] };

function selectionFromPickKey(raw: string): NumbersRouteSelection | null {
  const key = raw.trim();
  if (!key) return null;
  if (key === 'dummy' || key === 'enemy-attack' || key === 'current' || key.startsWith('library:')) {
    const spec = parsePickKey(key);
    if (spec) return { kind: 'pick', spec, reasons: ['Applied scenario from the Compare link.'] };
  }
  return null;
}

function selectionFromValue(value: unknown): NumbersRouteSelection | null {
  if (typeof value === 'string') {
    return selectionFromPickKey(value);
  }
  if (!isPlainObject(value)) return null;
  const kind = typeof value.kind === 'string' ? value.kind.trim() : '';
  if (kind === 'dummy' || kind === 'enemy-attack' || kind === 'current') {
    return { kind: 'pick', spec: { kind } as CompareScenarioPickSpec, reasons: ['Applied scenario from the Compare link.'] };
  }
  if (kind === 'library' && typeof value.id === 'string' && value.id.trim()) {
    return { kind: 'pick', spec: { kind: 'library', id: value.id.trim() }, reasons: ['Applied scenario from the Compare link.'] };
  }
  if (typeof value.key === 'string') {
    const fromKey = selectionFromPickKey(value.key);
    if (fromKey) return fromKey;
  }
  const patch = validSimOptionsPatch(value, false);
  if (isValidScenarioPatch(patch)) {
    return { kind: 'options', patch, reasons: ['Applied scenario from the Compare link.'] };
  }
  return null;
}

/** Read explicit scenario state/query handed to Numbers (first-match wins). */
export function readNumbersRouteSelection(routeState: unknown, search: string): NumbersRouteSelection | null {
  if (isPlainObject(routeState)) {
    const state = routeState;
    const scenarioSet = isPlainObject(state.scenarioSet) ? state.scenarioSet : null;
    const candidates: unknown[] = [
      state.scenarioPick,
      state.scenarioSpec,
      state.pick,
      state.scenario,
      state.simOptions,
      state.options,
      state.scenarioOptions,
      scenarioSet && Array.isArray(scenarioSet.picks) ? scenarioSet.picks[0] : undefined,
    ];
    for (const candidate of candidates) {
      const selection = selectionFromValue(candidate);
      if (selection) return selection;
    }
  }
  try {
    const params = new URLSearchParams(search ?? '');
    const pickParam = params.get('pick') ?? params.get('scenarioPick');
    if (pickParam) {
      const fromPick = selectionFromValue(pickParam);
      if (fromPick) return fromPick;
    }
    const scenario = (params.get('scenario') ?? '').trim();
    if (scenario) {
      if (scenario === 'library') {
        const id = (params.get('scenarioId') ?? params.get('id') ?? '').trim();
        if (id) return { kind: 'pick', spec: { kind: 'library', id }, reasons: ['Applied library scenario from the link.'] };
      } else {
        const fromScenario = selectionFromValue(scenario);
        if (fromScenario) return fromScenario;
      }
    }
  } catch {
    /* ignore malformed query strings */
  }
  return null;
}

/* --------------------------------------------------------------------------
 * Initial resolution
 * -------------------------------------------------------------------------- */

export interface NumbersInitialArgs {
  baseOptions: SimOptions;
  build: Build | null | undefined;
  buildId: string;
  data: AppData;
  index: DataIndexes;
  routeState?: unknown;
  search?: string;
  /** Optional record override (tests). */
  record?: SharedBuildRecord | null;
}

export interface NumbersInitialResolution {
  options: SimOptions;
  source: NumbersScenarioSource;
  pick: ResolvedCompareScenarioPick | null;
  spec: CompareScenarioPickSpec | null;
  reasons: string[];
  notes: string[];
  routeApplied: boolean;
  fitScore?: number;
  fit?: ScenarioFitBreakdown;
  matchWhy?: string[];
  changeHints?: string[];
  targetRd?: number | null;
  goal?: string | null;
  contextLabel?: string | null;
}

function mergeScenarioPatch(base: SimOptions, patch: Partial<SimOptions>): SimOptions {
  const next: SimOptions = { ...cloneOptions(base), ...cloneOptions(patch as SimOptions) };
  delete next.lightweight;
  return next;
}

function resolveRouteSelection(
  selection: NumbersRouteSelection,
  baseOptions: SimOptions,
  data: AppData,
  index: DataIndexes,
): NumbersInitialResolution | null {
  if (selection.kind === 'pick') {
    const resolved = resolveNumbersPick(selection.spec, baseOptions, data, index);
    if (!resolved) return null;
    return {
      options: resolved.options,
      source: 'link',
      pick: resolved.pick,
      spec: selection.spec,
      reasons: pickReasonLines([...selection.reasons, ...resolved.reasons]),
      notes: [],
      routeApplied: true,
    };
  }
  if (!isValidScenarioPatch(selection.patch)) return null;
  return {
    options: mergeScenarioPatch(baseOptions, selection.patch),
    source: 'link',
    pick: null,
    spec: null,
    reasons: pickReasonLines(selection.reasons),
    notes: [],
    routeApplied: true,
  };
}

/**
 * Resolve the options Numbers opens with:
 * 1) explicit Compare/link scenario state or query
 * 2) manual/link choice remembered for this build in sessionStorage
 * 3) smart auto-pick from Compare's suggestion engine
 * 4) untouched saved settings fallback
 */
export function resolveInitialNumbersScenario(args: NumbersInitialArgs): NumbersInitialResolution {
  const baseOptions = cloneOptions(args.baseOptions);
  delete baseOptions.lightweight;
  const { build, buildId, data, index } = args;

  if (build) {
    const route = readNumbersRouteSelection(args.routeState, args.search ?? '');
    if (route) {
      const resolved = resolveRouteSelection(route, baseOptions, data, index);
      if (resolved) {
        writeStoredNumbersScenario(buildId, {
          source: 'link',
          options: resolved.options,
          ...(resolved.spec ? { pickKey: pickKeyOf(resolved.spec) } : {}),
          label: resolved.pick?.label,
        });
        return resolved;
      }
    }

    const stored = readStoredNumbersScenario(buildId);
    if (stored) {
      const options = mergeScenarioPatch(baseOptions, stored.patch);
      return {
        options,
        source: stored.source,
        pick: null,
        spec: null,
        reasons: [stored.source === 'link'
          ? 'Kept the scenario handed over from Compare for this session.'
          : 'Kept your picked scenario for this session.'],
        notes: [],
        routeApplied: false,
      };
    }

    try {
      const auto = suggestNumbersAutoPick({
        baseOptions,
        build,
        data,
        index,
        ...(args.record ? { record: args.record } : {}),
      });
      return {
        options: auto.options,
        source: 'auto',
        pick: auto.pick,
        spec: auto.spec,
        reasons: auto.reasons,
        notes: auto.notes,
        routeApplied: false,
        ...(auto.fitScore != null ? { fitScore: auto.fitScore } : {}),
        ...(auto.fit ? { fit: auto.fit } : {}),
        ...(auto.matchWhy ? { matchWhy: auto.matchWhy } : {}),
        ...(auto.changeHints ? { changeHints: auto.changeHints } : {}),
        ...(auto.targetRd !== undefined ? { targetRd: auto.targetRd } : {}),
        ...(auto.goal !== undefined ? { goal: auto.goal } : {}),
        ...(auto.contextLabel ? { contextLabel: auto.contextLabel } : {}),
      };
    } catch {
      /* fall through to saved options */
    }
  }

  return {
    options: baseOptions,
    source: 'auto',
    pick: null,
    spec: null,
    reasons: ['Saved simulator scenario (auto-pick unavailable).'],
    notes: [],
    routeApplied: false,
  };
}

/** Human label for the currently applied scenario (for compact chips). */
export function numbersScenarioSourceLabel(source: NumbersScenarioSource): string {
  switch (source) {
    case 'manual': return 'Picked';
    case 'link': return 'From Compare';
    default: return 'Auto-picked';
  }
}

/** Export for callers that want to resolve an explicit library pick spec. */
export function numbersLibraryPick(id: string): CompareScenarioPickSpec | null {
  const clean = id.trim();
  return clean ? { kind: 'library', id: clean } : null;
}

/** Re-exported lookup so tests/UI can label a pick without importing compareScenarios directly. */
export function findNumbersScenarioDef(data: AppData, index: DataIndexes, id: string | null | undefined): ScenarioDef | null {
  return findCompareScenarioDef(data, index, id);
}

/** Current-scenario classification re-export for the cockpit strip. */
export function classifyNumbersBaseScenario(options: SimOptions, data: AppData, index: DataIndexes) {
  return classifyCurrentScenario(options, data, index);
}
