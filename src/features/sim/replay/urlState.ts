import type { ReplayRngMode } from './plan';

/* ==========================================================================
 * URL state helpers for Numbers / Replay / Compare.
 * Pure functions so query round-trips stay unit-testable without a router.
 * ========================================================================== */

export type NumbersTab = 'breakdown' | 'replay' | 'log' | 'advisor' | 'coverage' | 'optimize' | 'upgrade';
export const NUMBERS_TABS: readonly NumbersTab[] = ['breakdown', 'replay', 'log', 'advisor', 'coverage', 'optimize', 'upgrade'];

export interface NumbersUrlState {
  tab: NumbersTab;
  beat: number | null;
  rng: ReplayRngMode;
  scenario: string | null;
  /** Stable Upgrade target key (`saved:<id>` / `shared:<id>`); null when none is selected. */
  target: string | null;
}

const RNG_MODES: readonly ReplayRngMode[] = ['expected', 'best', 'worst'];

function parseParams(search: string): URLSearchParams {
  const raw = (search ?? '').trim();
  const withoutHash = raw.includes('#') ? raw.slice(raw.indexOf('#') + 1) : raw;
  const q = withoutHash.indexOf('?');
  return new URLSearchParams(q >= 0 ? withoutHash.slice(q + 1) : withoutHash.replace(/^\?/, ''));
}

export function parseNumbersTab(value: string | null | undefined): NumbersTab {
  const v = (value ?? '').trim().toLowerCase();
  return (NUMBERS_TABS as readonly string[]).includes(v) ? (v as NumbersTab) : 'breakdown';
}

export function parseRngMode(value: string | null | undefined): ReplayRngMode {
  const v = (value ?? '').trim().toLowerCase();
  return (RNG_MODES as readonly string[]).includes(v) ? (v as ReplayRngMode) : 'expected';
}

export function parseBeat(value: string | null | undefined): number | null {
  if (value == null || value.trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

export function readNumbersUrlState(search: string): NumbersUrlState {
  const params = parseParams(search);
  const scenario = params.get('scenario');
  const target = params.get('target');
  return {
    tab: parseNumbersTab(params.get('tab')),
    beat: parseBeat(params.get('beat')),
    rng: parseRngMode(params.get('rng')),
    scenario: scenario && scenario.trim() ? scenario.trim() : null,
    target: target && target.trim() ? target.trim() : null,
  };
}

export interface WriteNumbersUrlArgs {
  tab: NumbersTab;
  beat?: number | null;
  rng?: ReplayRngMode;
  scenario?: string | null;
  /** Upgrade target key; null removes it, undefined preserves an existing one. */
  target?: string | null;
  /** Full run-context token (`run=`); null removes it, undefined preserves an existing one. */
  run?: string | null;
  /** Existing search string to preserve unrelated params (e.g. `pick=`). */
  search?: string;
  remove?: string[];
}

/** Serialize Numbers URL state. Defaults are omitted to keep links short. */
export function writeNumbersUrlState(args: WriteNumbersUrlArgs): string {
  const params = parseParams(args.search ?? '');
  for (const key of args.remove ?? []) params.delete(key);
  if (args.tab && args.tab !== 'breakdown') params.set('tab', args.tab);
  else params.delete('tab');
  if (args.target && args.target.trim()) params.set('target', args.target.trim());
  else if (args.target === null) params.delete('target');
  if (args.beat != null && Number.isFinite(args.beat) && args.beat >= 0) params.set('beat', String(Math.floor(args.beat)));
  else params.delete('beat');
  if (args.rng && args.rng !== 'expected') params.set('rng', args.rng);
  else params.delete('rng');
  if (args.scenario && args.scenario.trim()) params.set('scenario', args.scenario.trim());
  else if (args.scenario === null) params.delete('scenario');
  if (args.run && args.run.trim()) params.set('run', args.run.trim());
  else if (args.run === null) params.delete('run');
  const s = params.toString();
  return s ? `?${s}` : '';
}

/** Read the raw run-context token from a search string (validated by decodeRunOptionsParam). */
export function readRunParam(search: string): string | null {
  return readSearchParam(search, 'run');
}

/** Replace one query param in an existing search string (empty value removes it). */
export function setSearchParam(search: string, key: string, value: string | null | undefined): string {
  const params = parseParams(search);
  if (value == null || value === '') params.delete(key);
  else params.set(key, value);
  const s = params.toString();
  return s ? `?${s}` : '';
}

export function readSearchParam(search: string, key: string): string | null {
  const value = parseParams(search).get(key);
  return value && value.trim() ? value.trim() : null;
}

/**
 * Resolve the active Compare scenario key from an explicit `?scenario=` param and
 * the resolved pick keys. Falls back to the first pick.
 */
export function resolveActiveCompareScenario(
  search: string,
  pickKeys: string[],
  fallback?: string | null,
): string {
  const requested = readSearchParam(search, 'scenario');
  if (requested && pickKeys.includes(requested)) return requested;
  if (fallback && pickKeys.includes(fallback)) return fallback;
  return pickKeys[0] ?? '';
}

/** Short label for compact scenario tabs/chips (strips long "— representative pack" tails). */
export function shortScenarioLabel(label: string, max = 34): string {
  const clean = label.replace(/\s+—\s+representative pack.*$/i, '').replace(/\s+—\s+.*$/, '').trim() || label.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

/** Extract a depth band label for scenario tabs/chips, e.g. "RD 64". */
export function scenarioDepthTag(label: string): string | null {
  const m = /\bRD\s*(\d+)\b/i.exec(label);
  return m ? `RD ${m[1]}` : null;
}
