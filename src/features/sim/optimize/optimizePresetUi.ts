/**
 * UI-facing adapter for optimizer goal presets.
 *
 * The simulator/config module owns the preset definitions (ids, weights, helpers,
 * objective settings and any plain-language copy). The Optimize page renders
 * whatever presets are exported there, reading common field aliases defensively so
 * new strategy presets appear with clear "what it optimizes / what it sacrifices"
 * copy without hardcoding a fixed preset list in the page.
 */
import * as configModule from './optimizeConfig';
import {
  DEFAULT_GOAL_PRESET_ID, OPTIMIZER_GOAL_PRESETS, optimizerGoalPreset,
} from '../../../lib/sim/optimizerPresets';
import type { OptimizerGoalWeights } from '../../../lib/sim/optimizerTypes';
import type { SimOptions } from '../../../lib/sim/types';

type AnyRecord = Record<string, unknown>;

export interface PresetUiDef {
  id: string;
  label: string;
  /** Plain one-line statement of what the preset maximizes. */
  optimizes: string;
  /** Plain one-line trade-off / sacrifice, when different from optimizes. */
  sacrifices: string;
  /** Combined concise sentence used for tooltips/aria. */
  description: string;
  /** Optional objective label (e.g. "No-loss objective" / "Survive 20 turns"). */
  objectiveLabel: string | null;
  weights: OptimizerGoalWeights;
  softCost: boolean;
  hardRd: boolean;
  hardRdValue: number | null;
  objective: 'clear' | 'no-loss' | 'survival' | null;
  survivalTurns: number | null;
  /** Optional sim overrides carried by the preset (objective/survival/instability/...). */
  simPatch: Partial<SimOptions> | null;
  /** Short numeric weight readout for tooltips/accessibility. */
  weightSummary: string;
}

const KNOWN_GOAL_LABELS: Record<string, string> = {
  damage: 'Dummy damage',
  ttk: 'kill speed',
  speed: 'Speed',
  survivability: 'team survival',
  worstSurvival: 'worst-case survival',
  control: 'enemy control',
  consistency: 'reliability',
  acquisition: 'low cost',
};

const KNOWN_GOAL_SHORT: Record<string, string> = {
  damage: 'Damage',
  ttk: 'TTK',
  speed: 'Speed',
  survivability: 'Survival',
  worstSurvival: 'Worst-case',
  control: 'Control',
  consistency: 'Reliability',
  acquisition: 'Cost',
};

/**
 * Compact Optimize-card copy overrides (UI-only; shared preset data remains the source
 * for ids/weights/objectives and Settings wording). Keeps every card line inside two
 * rows in the desktop rail and avoids repeating objective badges (Never die / No-loss).
 */
const CARD_COPY_OVERRIDES: Readonly<Record<string, string>> = {
  'never-die': 'Near-full team HP even in the worst-case enemy attack.',
  'boss-killer': 'Single-target burst and boss-safe consistency for Nether, Gate and False God.',
  'dodge-control': 'Dodge/immunity plus hard control: Freeze, Sleep, Silence, Snare, Confusion, Fear.',
};

function record(value: unknown): AnyRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as AnyRecord : null;
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function firstSentence(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const stop = clean.search(/[.!?](?:\s|$)/);
  if (stop > 12 && stop < clean.length - 2) return clean.slice(0, stop + 1).trim();
  return clean;
}

function listText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim()).join(', ');
  return '';
}

function rawPresetList(): AnyRecord[] {
  const mod = configModule as unknown as AnyRecord;
  const candidates = [mod.GOAL_PRESETS, OPTIMIZER_GOAL_PRESETS, mod.GOAL_PRESET_DEFS, mod.OPTIMIZE_PRESETS];
  for (const list of candidates) {
    if (Array.isArray(list) && list.length > 0) return list.filter((p): p is AnyRecord => !!record(p));
  }
  return [];
}

function rawDefaultPresetId(): string {
  const mod = configModule as unknown as AnyRecord;
  return firstString(mod.DEFAULT_GOAL_PRESET, DEFAULT_GOAL_PRESET_ID, mod.DEFAULT_PRESET_ID);
}

function readWeights(raw: AnyRecord): OptimizerGoalWeights {
  const source = record(raw.weights) ?? record(raw.goals) ?? record(raw.goalWeights) ?? record(raw.objectiveWeights) ?? {};
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(source)) {
    const n = typeof value === 'number' && Number.isFinite(value) ? value : Number(value);
    if (Number.isFinite(n)) out[key] = n;
  }
  return out as unknown as OptimizerGoalWeights;
}

function weightEntriesFor(weights: OptimizerGoalWeights): { id: string; label: string; short: string; value: number }[] {
  const mod = configModule as unknown as AnyRecord;
  const defs = Array.isArray(mod.GOAL_DEFS) ? mod.GOAL_DEFS as { id: string; label?: string; short?: string }[] : [];
  const entries: { id: string; label: string; short: string }[] = defs.length > 0
    ? defs.map((d) => ({
      id: String(d.id),
      label: d.label ?? KNOWN_GOAL_LABELS[d.id] ?? d.id,
      short: d.short ?? KNOWN_GOAL_SHORT[d.id] ?? d.id,
    }))
    : Object.keys(KNOWN_GOAL_LABELS).map((id) => ({ id, label: KNOWN_GOAL_LABELS[id], short: KNOWN_GOAL_SHORT[id] }));
  const seen = new Set(entries.map((e) => e.id));
  for (const [id, value] of Object.entries(weights as unknown as Record<string, number>)) {
    if (seen.has(id) || !Number.isFinite(value) || value <= 0) continue;
    seen.add(id);
    entries.push({ id, label: KNOWN_GOAL_LABELS[id] ?? id, short: KNOWN_GOAL_SHORT[id] ?? id });
  }
  return entries.map((e) => ({
    ...e,
    value: Math.max(0, Math.round(Number((weights as unknown as Record<string, number>)[e.id] ?? 0))),
  }));
}

function describeFromWeights(weights: OptimizerGoalWeights): { optimizes: string; sacrifices: string } {
  const entries = weightEntriesFor(weights);
  const active = entries.filter((e) => e.value > 0);
  if (active.length === 0) {
    return { optimizes: 'Custom scoring weights.', sacrifices: '' };
  }
  const sorted = [...active].sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  const max = sorted[0].value;
  let top = sorted.filter((e, i) => i < 2 || e.value >= max * 0.85);
  top = top.slice(0, 3);
  const topIds = new Set(top.map((e) => e.id));
  const optimizes = `Prioritizes ${top.map((e) => (KNOWN_GOAL_LABELS[e.id] ?? e.label).toLowerCase()).join(' + ')}.`;
  const lows = entries
    .filter((e) => !topIds.has(e.id) && e.id !== 'acquisition' && e.value <= Math.max(1, Math.round(max * 0.25)))
    .sort((a, b) => a.value - b.value || a.id.localeCompare(b.id))
    .slice(0, 2);
  const sacrifices = lows.length > 0
    ? `Deprioritizes ${lows.map((e) => (KNOWN_GOAL_LABELS[e.id] ?? e.label).toLowerCase()).join(' and ')}.`
    : '';
  return { optimizes, sacrifices };
}

function combineCopy(optimizes: string, sacrifices: string): string {
  const a = optimizes.replace(/\s+/g, ' ').trim();
  const b = sacrifices.replace(/\s+/g, ' ').trim();
  if (!a && !b) return '';
  if (!b) return a;
  if (!a) return b;
  const aEnd = /[.!?]$/.test(a) ? a : `${a}.`;
  return `${aEnd} ${b}`;
}

function deriveCopy(raw: AnyRecord, weights: OptimizerGoalWeights): { optimizes: string; sacrifices: string } {
  const summary = firstString(
    raw.summary, raw.tagline, raw.blurb, raw.description, raw.desc,
    raw.what, raw.goal, raw.optimizes, raw.focus, raw.plain, raw.line,
  );
  const rawTradeoff = listText(
    raw.sacrifices ?? raw.sacrifice ?? raw.tradeoff ?? raw.tradeoffs ?? raw.tradeOff
    ?? raw.costs ?? raw.cost ?? raw.downside ?? raw.sacrificed ?? raw.givesUp ?? raw.tradeoffText,
  );
  let optimizes = firstString(raw.optimizes, raw.goal, raw.focus, raw.what, raw.whatItOptimizes, raw.tagline);
  let sacrifices = rawTradeoff || firstString(raw.sacrificesText, raw.givesUpText);

  if (summary) {
    const parts = summary.split(/\s+[—–-]\s+|\s*\|\s*|\s*·\s*/).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2 && !optimizes) {
      optimizes = parts[0];
      if (!sacrifices) sacrifices = parts.slice(1).join(' · ');
    } else if (!optimizes) {
      optimizes = summary;
    }
  }
  if (!optimizes && !sacrifices) {
    return describeFromWeights(weights);
  }
  if (!optimizes) {
    const derived = describeFromWeights(weights);
    optimizes = firstSentence(summary) || derived.optimizes;
    if (!sacrifices) sacrifices = derived.sacrifices;
  }
  if (!sacrifices && !rawTradeoff && !summary) {
    sacrifices = describeFromWeights(weights).sacrifices;
  }
  if (optimizes && sacrifices && optimizes.toLowerCase() === sacrifices.toLowerCase()) sacrifices = '';
  if (!optimizes && summary) optimizes = summary;
  if (!optimizes) optimizes = 'Uses these scoring weights.';
  return { optimizes, sacrifices };
}

function readObjective(raw: AnyRecord): { objective: PresetUiDef['objective']; survivalTurns: number | null } {
  const nested = record(raw.sim) ?? record(raw.simPatch) ?? record(raw.settings) ?? {};
  const rawObj = firstString(raw.objective, raw.simObjective, raw.objectiveMode, nested.objective).toLowerCase();
  let objective: PresetUiDef['objective'] = null;
  if (rawObj === 'no-loss' || rawObj === 'noloss' || rawObj === 'no_loss') objective = 'no-loss';
  else if (rawObj === 'survival' || rawObj === 'survive') objective = 'survival';
  else if (rawObj === 'clear') objective = 'clear';
  const rawTurns = raw.survivalTurns ?? raw.surviveTurns ?? raw.turns ?? nested.survivalTurns;
  const turnsNum = typeof rawTurns === 'number' ? rawTurns : Number(rawTurns);
  const survivalTurns = Number.isFinite(turnsNum) && turnsNum > 0 ? Math.round(turnsNum) : null;
  return { objective, survivalTurns };
}

function readSimPatch(raw: AnyRecord, objective: PresetUiDef['objective'], survivalTurns: number | null): Partial<SimOptions> | null {
  const nested = record(raw.simPatch) ?? record(raw.settings) ?? record(raw.sim);
  const patch: Record<string, unknown> = {};
  if (nested) {
    for (const key of ['level', 'horizon', 'scenario', 'scenarioId', 'realmDepth', 'enemyLevel', 'gearMode', 'baseline', 'dummy', 'encounter', 'difficulty', 'instability', 'objective', 'survivalTurns']) {
      if (nested[key] !== undefined) patch[key] = nested[key];
    }
  }
  for (const key of ['level', 'horizon', 'scenarioId', 'realmDepth', 'instability'] as const) {
    if (raw[key] !== undefined) patch[key] = raw[key];
  }
  if (objective) patch.objective = objective;
  if (survivalTurns != null) patch.survivalTurns = survivalTurns;
  return Object.keys(patch).length > 0 ? (patch as Partial<SimOptions>) : null;
}

function rawHardRdValue(raw: AnyRecord): number | null {
  for (const value of [raw.hardRdValue, raw.hardRdMax, raw.hardRdCap, raw.maxRd, raw.realmDepth, raw.maxRealmDepth]) {
    const n = typeof value === 'number' ? value : Number(value);
    if (Number.isFinite(n) && n > 0) return Math.round(n);
  }
  if (typeof raw.hardRd === 'number' && Number.isFinite(raw.hardRd) && raw.hardRd > 0) return Math.round(raw.hardRd);
  return null;
}

/** All presets exported by the simulator config, adapted for the Optimize page. */
export function listPresetUiDefs(): PresetUiDef[] {
  const list = rawPresetList();
  const out: PresetUiDef[] = [];
  for (const raw of list) {
    const id = firstString(raw.id, raw.key, raw.preset);
    if (!id) continue;
    const label = firstString(raw.label, raw.name, raw.title, raw.shortLabel, raw.short, id);
    const weights = readWeights(raw);
    const rawCopy = deriveCopy(raw, weights);
    const copy = {
      optimizes: CARD_COPY_OVERRIDES[id] ?? rawCopy.optimizes,
      sacrifices: rawCopy.sacrifices,
    };
    const { objective, survivalTurns } = readObjective(raw);
    const entries = weightEntriesFor(weights).filter((e) => e.value > 0 || e.id === 'acquisition');
    const hardRd = raw.hardRd === true || raw.hardRdEnabled === true || typeof raw.hardRd === 'number';
    const softCost = raw.softCost === true || raw.softCostScoring === true || raw.softCostEnabled === true;
    const objectiveLabel = objective === 'no-loss'
      ? 'No-loss objective'
      : objective === 'survival'
        ? `Survive ${survivalTurns ?? 20} turns`
        : objective === 'clear'
          ? 'Clear objective'
          : null;
    out.push({
      id,
      label,
      optimizes: copy.optimizes,
      sacrifices: copy.sacrifices,
      description: combineCopy(copy.optimizes, copy.sacrifices),
      objectiveLabel,
      weights,
      softCost,
      hardRd,
      hardRdValue: hardRd ? (rawHardRdValue(raw) ?? 240) : null,
      objective,
      survivalTurns,
      simPatch: readSimPatch(raw, objective, survivalTurns),
      weightSummary: entries.map((e) => `${e.short} ${e.value}`).join(' · '),
    });
  }
  return out;
}

let cachedDefs: PresetUiDef[] | null = null;

/** Memoized preset list (preset definitions are static module data). */
export function presetUiDefs(): PresetUiDef[] {
  if (!cachedDefs) cachedDefs = listPresetUiDefs();
  return cachedDefs;
}

export function defaultPresetId(): string {
  const defs = presetUiDefs();
  const wanted = rawDefaultPresetId();
  if (wanted && defs.some((p) => p.id === wanted)) return wanted;
  return defs[0]?.id ?? 'custom';
}

export function presetUiDef(id: string | null | undefined): PresetUiDef | null {
  if (!id) return null;
  return presetUiDefs().find((p) => p.id === id) ?? null;
}

/** Keep known preset ids; unknown stored ids fall back to the config default. */
export function normalizePresetId(id: string | null | undefined): string {
  if (id === 'custom') return 'custom';
  if (id && presetUiDef(id)) return id;
  return defaultPresetId();
}

/** Merge a preset's objective/sim overrides into a SimOptions snapshot. */
export function applyPresetSimOverrides(sim: SimOptions, def: PresetUiDef): SimOptions {
  if (!def.simPatch) return sim;
  return { ...sim, ...def.simPatch, baseline: { ...sim.baseline, ...(def.simPatch.baseline ?? {}) }, dummy: { ...sim.dummy, ...(def.simPatch.dummy ?? {}) } };
}

/** Display label for any preset id (known presets, custom, or honest fallback). */
export function presetDisplayLabel(id: string): string {
  const def = presetUiDef(id);
  if (def) return def.label;
  if (id === 'custom') return 'Custom weights';
  const direct = optimizerGoalPreset(id);
  if (direct) return direct.label;
  const fn = (configModule as unknown as AnyRecord).goalPresetLabel;
  if (typeof fn === 'function') {
    try {
      const label = (fn as (value: string) => unknown)(id);
      if (typeof label === 'string' && label.trim()) return label;
    } catch {
      /* fall through */
    }
  }
  return 'Custom weights';
}
