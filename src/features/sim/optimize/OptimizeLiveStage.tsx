import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties, type RefObject,
} from 'react';
import { RELIC_ICONS } from '../../../lib/gameIcons';
import {
  BUILTIN_POOLS, encodeCandidatePoolMode, parseCandidatePoolMode,
  type CandidatePoolSelection, type CandidateMode,
} from '../../../lib/sim/candidatePools';
import './optimizeLiveStage.css';

/* ==========================================================================
   Siralim Atlas v4.2 — Optimize live stage
   Displays only real optimizer request/progress/result data: the source build
   party while a job runs, real phase/percent/detail, and the accepted result
   party on Done. Decorative visuals are aria-hidden; the parent keeps the
   accessible phase text, detail line and progressbar.
   ========================================================================== */

export type GearPolicyId = 'free' | 'upgrade' | 'keep';

export interface VariantLaneProp {
  key?: string;
  label?: string;
  pct?: number;
  phase?: string;
  done?: boolean;
}

export interface OptimizeLiveStageProps {
  /** Real optimizer progress percentage 0..100. */
  pct?: number;
  /** Real optimizer phase label (verbatim). */
  phase?: string;
  /** Real progress detail line. */
  detail?: string;
  /** Source build (fallback: request.build). */
  build?: any;
  /** OptimizerRequestInput (or OptimizeJob-like object with .request). */
  request?: any;
  /** OptimizerResultV2 — only displayed as accepted state/outcome on phase 'Done'. */
  result?: any;
  /** Per-variant task progress for the four real workers (Balanced / Fusion-focused / Roster-focused / Gear-focused). */
  variants?: VariantLaneProp[];
  running?: boolean;
  /** Optional AppData for resolving creatures/spells/traits/relics/specs by id. */
  data?: any;
  /** Pool label override (fallback: request.poolLabel / candidateMode). */
  poolLabel?: string;
  /** Override prefers-reduced-motion (tests / previews). */
  reducedMotion?: boolean;
  className?: string;
}

/* --------------------------------------------------------------------------
   Formatting helpers
   -------------------------------------------------------------------------- */

function clampNum(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function titleCase(value: string): string {
  return value
    .trim()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function idSlug(id: string | null | undefined): string {
  const raw = String(id ?? '').trim();
  if (!raw) return '';
  return raw.includes(':') ? raw.slice(raw.lastIndexOf(':') + 1) : raw;
}

function nameFromId(id: string | null | undefined): string {
  const slug = idSlug(id);
  if (!slug) return '';
  const parts = slug.split('-');
  const out: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (part.toLowerCase() === 's' && out.length > 0) {
      out[out.length - 1] = `${out[out.length - 1]}'s`;
    } else {
      out.push(part.length ? part[0].toUpperCase() + part.slice(1) : part);
    }
  }
  return out.join(' ');
}

function creatureInitials(name: string | null | undefined): string {
  const words = String(name ?? '')
    .replace(/['\u2019]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function hashInt(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function fmtInt(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const fmt = (n: number, suffix: string) => {
    const rounded = Math.round(n * 10) / 10;
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return `${text}${suffix}`;
  };
  if (abs >= 1e9) return fmt(value / 1e9, 'B');
  if (abs >= 1e6) return fmt(value / 1e6, 'M');
  if (abs >= 1e3) return fmt(value / 1e3, 'K');
  return String(Math.round(value));
}

function artifactTypeName(typeId: string | null | undefined): string {
  const slug = idSlug(typeId).toLowerCase();
  if (!slug) return '';
  return titleCase(slug);
}

function artifactAbbr(typeName: string | null | undefined): string {
  const k = String(typeName ?? '').trim().toLowerCase();
  if (k.startsWith('staff')) return 'St';
  if (k.startsWith('sword')) return 'Sw';
  if (k.startsWith('helmet')) return 'He';
  if (k.startsWith('shield')) return 'Sh';
  if (k.startsWith('boots')) return 'Bo';
  return k ? k.slice(0, 2).replace(/^./, (c) => c.toUpperCase()) : 'A';
}

function classTint(klass: string | null | undefined): string {
  const k = String(klass ?? '').trim().toLowerCase();
  if (k === 'chaos') return 'var(--class-chaos, #cf7a66)';
  if (k === 'death') return 'var(--class-death, #9f92cf)';
  if (k === 'life') return 'var(--class-life, #8fb37f)';
  if (k === 'nature') return 'var(--class-nature, #b8aa62)';
  if (k === 'sorcery') return 'var(--class-sorcery, #7a9fb0)';
  return 'var(--muted, #99a190)';
}

/* --------------------------------------------------------------------------
   Pipeline model (verbatim optimizer phases)
   -------------------------------------------------------------------------- */

export type MoveId = 'roster' | 'fusions' | 'order' | 'traits' | 'gems' | 'artifacts' | 'relics' | 'perks' | 'cards';

const ALL_MOVES_TRUE: Record<MoveId, boolean> = {
  roster: true, fusions: true, order: true, traits: true, gems: true, artifacts: true, relics: true, perks: true, cards: true,
};

export type BeatKind =
  | 'scoring' | 'spec-check' | 'roster' | 'pairing' | 'order' | 'traits' | 'gems' | 'artifacts' | 'relics'
  | 'perks' | 'cards' | 'refine-fusion' | 'refine-roster' | 'refine-gear' | 'spec-revisit'
  | 'ranking' | 'enriching' | 'merging' | 'done' | 'infeasible' | 'queued' | 'starting' | 'error' | 'scan';

export interface PhaseDef {
  key: string;
  phase: string;
  short: string;
  kind: BeatKind;
  order: number;
}

/** Canonical optimizer phase order (verbatim labels from optimizer.ts / optimizeJobsCore.ts). */
export const PHASE_DEFS: readonly PhaseDef[] = [
  { key: 'scoring', phase: 'Scoring candidate pools', short: 'Scoring', kind: 'scoring', order: 1 },
  { key: 'spec-check', phase: 'Checking specializations', short: 'Spec check', kind: 'spec-check', order: 2 },
  { key: 'roster', phase: 'Searching creature roster & fusions', short: 'Roster & fusions', kind: 'roster', order: 3 },
  { key: 'pairing', phase: 'Pairing fusion partners', short: 'Pairing', kind: 'pairing', order: 4 },
  { key: 'order', phase: 'Searching party order', short: 'Party order', kind: 'order', order: 5 },
  { key: 'traits', phase: 'Searching trait placement', short: 'Traits', kind: 'traits', order: 6 },
  { key: 'gems', phase: 'Searching Spell Gems', short: 'Spell Gems', kind: 'gems', order: 7 },
  { key: 'artifacts', phase: 'Searching Artifacts', short: 'Artifacts', kind: 'artifacts', order: 8 },
  { key: 'relics', phase: 'Searching Relics', short: 'Relics', kind: 'relics', order: 9 },
  { key: 'perks', phase: 'Searching Perks & Anointments', short: 'Perks & Anoint.', kind: 'perks', order: 10 },
  { key: 'cards', phase: 'Searching Cards & Guilds', short: 'Cards & Guilds', kind: 'cards', order: 11 },
  { key: 'refine-fusion', phase: 'Refining fusion pairings after gear', short: 'Refine fusions', kind: 'refine-fusion', order: 12 },
  { key: 'refine-roster', phase: 'Refining roster & fusions', short: 'Refine roster', kind: 'refine-roster', order: 13 },
  { key: 'refine-gear', phase: 'Refining gear after structure', short: 'Refine gear', kind: 'refine-gear', order: 14 },
  { key: 'spec-revisit', phase: 'Revisiting specializations', short: 'Spec revisit', kind: 'spec-revisit', order: 15 },
  { key: 'ranking', phase: 'Ranking results', short: 'Ranking', kind: 'ranking', order: 16 },
  { key: 'enriching', phase: 'Enriching finalists', short: 'Finalists', kind: 'enriching', order: 17 },
  { key: 'merging', phase: 'Merging variant results', short: 'Merging', kind: 'merging', order: 18 },
  { key: 'done', phase: 'Done', short: 'Done', kind: 'done', order: 19 },
];

const PHASE_DEF_BY_KEY = new Map(PHASE_DEFS.map((d) => [d.key, d]));
const PHASE_DEF_BY_PHASE = new Map(PHASE_DEFS.map((d) => [d.phase, d]));

export const INFEASIBLE_PHASE = 'No candidate satisfies requirements';
export const VARIANT_ERROR_PHASE = 'Handling variant error';
export const MERGING_PHASE = 'Merging variant results';

const BEAT_ORDER: Record<BeatKind, number> = {
  queued: 0, error: 0, infeasible: 0, scan: 0, starting: 1, scoring: 1, 'spec-check': 2, roster: 3, pairing: 4,
  order: 5, traits: 6, gems: 7, artifacts: 8, relics: 9, perks: 10, cards: 11, 'refine-fusion': 12,
  'refine-roster': 13, 'refine-gear': 14, 'spec-revisit': 15, ranking: 16, enriching: 17, merging: 18, done: 19,
};

const HUB_CAPTIONS: Record<BeatKind, string> = {
  queued: 'QUEUED', error: 'ERROR', infeasible: 'STOP', scan: 'SCANNING', starting: 'STARTING', scoring: 'SCORING',
  'spec-check': 'SPEC', roster: 'ROSTER', pairing: 'FUSION', order: 'ORDER', traits: 'TRAITS', gems: 'SPELL GEMS',
  artifacts: 'ARTIFACTS', relics: 'RELICS', perks: 'ANOINT.', cards: 'CARDS', 'refine-fusion': 'REFINING',
  'refine-roster': 'REFINING', 'refine-gear': 'REFINING', 'spec-revisit': 'SPEC', ranking: 'RANKING',
  enriching: 'FINALISTS', merging: 'MERGING', done: 'DONE',
};

export interface RibbonCell {
  key: string;
  phase: string;
  short: string;
  kind: BeatKind;
  /** True when the optimizer emits the phase label but the move is disabled (e.g. party order). */
  gated?: boolean;
  /** Gear policy tag applied to gear phases ('keep' | 'upgrade'). */
  policy?: 'keep' | 'upgrade';
}

export interface RibbonContext {
  moves?: Partial<Record<MoveId, boolean>>;
  specMode?: 'lock' | 'choose';
  /** True when the Fusion-focused variant (extra fusion pairing pass) is part of the run. */
  hasFusionVariant?: boolean;
  gearPolicy?: GearPolicyId;
  phase?: string;
}

/**
 * Build the visible ribbon cells for a request. Disabled moves remove their cells
 * (never greyed out); party order stays as a gated cell because the optimizer always
 * emits its label; 'Checking/Revisiting specializations' only exist in choose mode.
 */
export function buildRibbonCells(ctx: RibbonContext = {}): RibbonCell[] {
  const moves: Record<MoveId, boolean> = { ...ALL_MOVES_TRUE, ...(ctx.moves ?? {}) };
  const specMode = ctx.specMode === 'choose' ? 'choose' : 'lock';
  const hasFusionVariant = ctx.hasFusionVariant !== false;
  const policyTag = ctx.gearPolicy === 'keep' || ctx.gearPolicy === 'upgrade' ? ctx.gearPolicy : undefined;
  const cells: RibbonCell[] = [];
  const push = (key: string, opts: { gated?: boolean; policy?: 'keep' | 'upgrade' } = {}) => {
    const def = PHASE_DEF_BY_KEY.get(key);
    if (!def) return;
    cells.push({ key: def.key, phase: def.phase, short: def.short, kind: def.kind, ...opts });
  };
  push('scoring');
  if (specMode === 'choose') push('spec-check');
  if (moves.roster || moves.fusions) push('roster');
  if ((moves.roster || moves.fusions) && moves.fusions) push('pairing');
  push('order', { gated: !moves.order });
  if (moves.traits) push('traits', { policy: policyTag });
  if (moves.gems) push('gems', { policy: policyTag });
  if (moves.artifacts) push('artifacts', { policy: policyTag });
  if (moves.relics) push('relics', { policy: policyTag });
  if (moves.perks) push('perks', { policy: policyTag });
  if (moves.cards) push('cards', { policy: policyTag });
  if (moves.fusions && hasFusionVariant) push('refine-fusion', { policy: policyTag });
  push('refine-roster');
  push('refine-gear', { policy: policyTag });
  if (specMode === 'choose') push('spec-revisit', { policy: policyTag });
  push('ranking');
  push('enriching');
  push('merging');
  push('done');
  const rawPhase = String(ctx.phase ?? '').trim();
  if (rawPhase === INFEASIBLE_PHASE) {
    cells.push({ key: 'infeasible', phase: INFEASIBLE_PHASE, short: 'No candidate', kind: 'infeasible' });
  }
  return cells;
}

/**
 * Resolve a real progress.phase string to the index of its ribbon cell.
 * - exact verbatim match first
 * - job-level phases map to their cell (Queued has no cell -> -1)
 * - hidden/disabled-move phases fall back to the nearest preceding visible cell
 * - unknown phase strings return -1 (no detached highlight)
 */
export function phaseToCellIndex(cells: readonly RibbonCell[], phase: string | null | undefined): number {
  const raw = typeof phase === 'string' ? phase.trim() : '';
  if (!raw || raw === 'Queued') return -1;
  if (raw === 'Starting worker' || raw === 'Starting workers') return cells.length > 0 ? 0 : -1;
  if (raw === VARIANT_ERROR_PHASE) return -1;
  if (raw === INFEASIBLE_PHASE) {
    const idx = cells.findIndex((c) => c.phase === INFEASIBLE_PHASE);
    return idx;
  }
  const exact = cells.findIndex((c) => c.phase === raw);
  if (exact >= 0) return exact;
  if (raw === 'Refining fusion pairings after gear') {
    const alias = cells.findIndex((c) => c.phase === 'Refining roster & fusions');
    if (alias >= 0) return alias;
  }
  // Embedded verbatim label (e.g. "Balanced: Searching Relics — ..."), longest match wins.
  let embedded = -1;
  let embeddedLen = 0;
  for (let i = 0; i < cells.length; i += 1) {
    const label = cells[i].phase;
    if (raw.includes(label) && label.length > embeddedLen) {
      embedded = i;
      embeddedLen = label.length;
    }
  }
  if (embedded >= 0) return embedded;
  // Hidden/disabled move phase: find its canonical def, snap to nearest preceding visible cell.
  let def = PHASE_DEF_BY_PHASE.get(raw);
  if (!def) {
    let defLen = 0;
    for (const d of PHASE_DEFS) {
      if (raw.includes(d.phase) && d.phase.length > defLen) {
        def = d;
        defLen = d.phase.length;
      }
    }
  }
  if (def) {
    let fallback = -1;
    for (let i = 0; i < cells.length; i += 1) {
      const cellDef = PHASE_DEF_BY_PHASE.get(cells[i].phase);
      if (cellDef && cellDef.order <= def.order) fallback = i;
    }
    if (fallback >= 0) return fallback;
    return cells.length > 0 ? 0 : -1;
  }
  return -1;
}

/** Short ribbon label for a phase string (used by variant lanes). */
export function shortLabelForPhase(phase: string | null | undefined): string {
  const raw = typeof phase === 'string' ? phase.trim() : '';
  if (!raw) return '';
  const def = PHASE_DEF_BY_PHASE.get(raw);
  if (def) return def.short;
  if (raw === 'Starting worker' || raw === 'Starting workers') return 'Starting';
  if (raw === 'Queued') return 'Queued';
  if (raw === VARIANT_ERROR_PHASE) return 'Error';
  if (raw === INFEASIBLE_PHASE) return 'No candidate';
  if (raw === 'Refining fusion pairings after gear') return 'Refine fusions';
  return raw.length > 16 ? `${raw.slice(0, 15)}…` : raw;
}

/** Normalize per-variant task progress from a stage phase string. */
export function beatKindForPhase(phase: string | null | undefined, cells: readonly RibbonCell[] = []): BeatKind {
  const raw = typeof phase === 'string' ? phase.trim() : '';
  if (!raw) return 'scan';
  if (raw === 'Queued') return 'queued';
  if (raw === 'Starting worker' || raw === 'Starting workers') return 'starting';
  if (raw === VARIANT_ERROR_PHASE) return 'error';
  if (raw === INFEASIBLE_PHASE) return 'infeasible';
  const idx = phaseToCellIndex(cells, raw);
  if (idx >= 0 && cells[idx]) return cells[idx].kind;
  const def = PHASE_DEF_BY_PHASE.get(raw);
  if (def) return def.kind;
  if (raw === MERGING_PHASE) return 'merging';
  if (raw === 'Done') return 'done';
  return 'scan';
}

/** 8-segment rule: returns 8 fill fractions (0..1) for the real pct. */
export function segmentsForPct(pct: number): number[] {
  const safe = typeof pct === 'number' && Number.isFinite(pct) ? clampNum(pct, 0, 100) : 0;
  return Array.from({ length: 8 }, (_, i) => clampNum((safe - i * 12.5) / 12.5, 0, 1));
}

/** Test whether a phase string represents the accepted/terminal Done state. */
export function isDonePhase(phase: string | null | undefined): boolean {
  return typeof phase === 'string' && phase.trim() === 'Done';
}

/* --------------------------------------------------------------------------
   Detail parsing + pool resolution
   -------------------------------------------------------------------------- */

const EVALUATED_RE = /(\d[\d,]*)\s+evaluated/gi;
export function parseEvaluated(detail: string | null | undefined): number | null {
  const text = typeof detail === 'string' ? detail : '';
  if (!text) return null;
  let last: string | null = null;
  EVALUATED_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = EVALUATED_RE.exec(text)) !== null) last = m[1];
  if (!last) return null;
  const n = Number(last.replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function parseVariantCounts(detail: string | null | undefined): { done: number; total: number } | null {
  const m = /(\d+)\s*\/\s*(\d+)\s+variants?\s+done/i.exec(String(detail ?? ''));
  if (!m) return null;
  const done = Number(m[1]);
  const total = Number(m[2]);
  if (!Number.isFinite(done) || !Number.isFinite(total)) return null;
  return { done: Math.max(0, done), total: Math.max(1, total) };
}

function parseEligible(detail: string | null | undefined): number | null {
  const m = /([\d,]+)\s+eligible/i.exec(String(detail ?? ''));
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function parseStatted(detail: string | null | undefined): number | null {
  const m = /([\d,]+)\s+statted/i.exec(String(detail ?? ''));
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function parseTraitPool(detail: string | null | undefined): number | null {
  const m = /\bpool\s+(\d+)/i.exec(String(detail ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function parseFinalistCount(detail: string | null | undefined): number | null {
  const m = /(\d+)\s+candidates?\s+with\s+full/i.exec(String(detail ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

export interface PoolCoreInfo {
  isBurning: boolean;
  label: string;
  short: string;
  eligible: number | null;
  statted: number | null;
  detailEligible: number | null;
  detailStatted: number | null;
}

function poolLabelForMode(mode: string): string {
  const raw = mode.trim();
  const lower = raw.toLowerCase();
  if (!raw) return 'All creatures';
  const canonical = lower === 'efreet-burning' ? 'theme:burning' : lower;
  const builtin = BUILTIN_POOLS.find((p) => p.id.toLowerCase() === canonical);
  if (builtin) return builtin.label;
  if (canonical === 'custom') return 'Custom pool';
  if (canonical.startsWith('class:')) return `${titleCase(raw.slice(6))} class`;
  if (canonical.startsWith('family:')) return `${titleCase(raw.slice(7))} family`;
  if (canonical.startsWith('origin:')) return `${titleCase(raw.slice(7))} origin`;
  if (canonical.startsWith('theme:')) return `${titleCase(raw.slice(6))} theme`;
  return titleCase(raw);
}

/** Human label for a parsed single/multi pool selection (mirrors candidatePools.poolLabel). */
export function poolLabelForSelection(selection: CandidatePoolSelection): string {
  const modes = selection.modes.length > 0 ? selection.modes : (['all'] as CandidateMode[]);
  const parts = modes.map((mode) => poolLabelForMode(mode));
  if (selection.classes.length > 0) parts.push(`${selection.classes.join(' / ')} class only`);
  if (selection.families.length > 0) parts.push(`${selection.families.join(' / ')} family only`);
  if (selection.origins.length > 0) parts.push(`${selection.origins.join(' / ')} origin only`);
  return parts.join(' + ');
}

/** Resolve the active candidate pool: Burning pool badge/candidates only for pure Burning theme. */
export function resolvePoolInfo(
  request: any,
  detail?: string,
  poolLabelOverride?: string,
  known?: { eligible?: number | null; statted?: number | null },
): PoolCoreInfo {
  const rawMode = String(request?.candidateMode ?? 'all').trim();
  const selection = parseCandidatePoolMode(rawMode);
  const canonical = encodeCandidatePoolMode(selection);
  const isBurning = canonical === 'theme:burning';
  const label = (poolLabelOverride && poolLabelOverride.trim()) || (request?.poolLabel && String(request.poolLabel).trim()) || poolLabelForSelection(selection);
  const detailEligible = parseEligible(detail);
  const detailStatted = parseStatted(detail);
  const eligible = detailEligible ?? (known?.eligible ?? null);
  const statted = detailStatted ?? (known?.statted ?? null);
  return {
    isBurning,
    label,
    short: isBurning ? 'BURNING POOL' : label.toUpperCase(),
    eligible,
    statted,
    detailEligible,
    detailStatted,
  };
}

/* --------------------------------------------------------------------------
   Variant lanes
   -------------------------------------------------------------------------- */

export interface VariantDef {
  key: 'balanced' | 'fusion' | 'roster' | 'gear';
  label: string;
  initial: string;
}

export const VARIANT_DEFS: readonly VariantDef[] = [
  { key: 'balanced', label: 'Balanced', initial: 'B' },
  { key: 'fusion', label: 'Fusion-focused', initial: 'F' },
  { key: 'roster', label: 'Roster-focused', initial: 'R' },
  { key: 'gear', label: 'Gear-focused', initial: 'G' },
];

export type LaneState = 'pending' | 'running' | 'done' | 'error';

export interface LaneInfo {
  key: string;
  label: string;
  initial: string;
  pct: number;
  phase: string;
  done: boolean;
  state: LaneState;
  lead: boolean;
}

function variantDefFor(input: { key?: string; label?: string }): VariantDef | null {
  const key = String(input.key ?? '').trim().toLowerCase();
  const label = String(input.label ?? '').trim().toLowerCase();
  for (const def of VARIANT_DEFS) {
    if (key === def.key || key === def.label.toLowerCase() || label === def.label.toLowerCase() || key.startsWith(def.key) || label.startsWith(def.label.toLowerCase())) {
      return def;
    }
  }
  return null;
}

/** Parse "Label: phase — detail · Label: phase" aggregate parts from progress.detail. */
function parseAggregateVariantPhases(detail: string): { key: string; phase: string }[] {
  const text = String(detail ?? '');
  if (!text) return [];
  const hits: { key: string; phase: string; at: number }[] = [];
  for (const def of VARIANT_DEFS) {
    const needle = `${def.label}: `;
    const at = text.indexOf(needle);
    if (at < 0) continue;
    let rest = text.slice(at + needle.length);
    const cuts: number[] = [];
    const dash = rest.indexOf(' — ');
    if (dash >= 0) cuts.push(dash);
    for (const other of VARIANT_DEFS) {
      const next = rest.indexOf(` · ${other.label}: `);
      if (next >= 0) cuts.push(next);
    }
    const cut = cuts.length ? Math.min(...cuts) : rest.length;
    rest = rest.slice(0, cut).trim();
    if (rest) hits.push({ key: def.key, phase: rest, at });
  }
  hits.sort((a, b) => a.at - b.at);
  return hits.map(({ key, phase }) => ({ key, phase }));
}

export interface DeriveLanesArgs {
  variants?: VariantLaneProp[];
  detail?: string;
  pct: number;
  phase: string;
  isDone?: boolean;
}

/**
 * Resolve the four real variant worker lanes (Balanced / Fusion-focused /
 * Roster-focused / Gear-focused) from explicit per-task progress or from the
 * aggregate progress.detail string emitted by optimizeJobsCore.
 */
export function deriveLanes(args: DeriveLanesArgs): LaneInfo[] {
  const phase = String(args.phase ?? '').trim();
  const outerDone = args.isDone === true || phase === 'Done';
  const outerPct = Number.isFinite(args.pct) ? clampNum(args.pct, 0, 100) : 0;
  const provided = (args.variants ?? []).filter((v): v is VariantLaneProp => !!v);

  if (provided.length > 0) {
    const lanes: LaneInfo[] = provided.map((v, idx) => {
      const def = variantDefFor(v);
      const key = def?.key ?? String(v.key ?? `v${idx}`);
      const label = def?.label ?? String(v.label ?? v.key ?? `Variant ${idx + 1}`);
      const done = outerDone || v.done === true || String(v.phase ?? '').trim() === 'Done';
      const rawPct = toNumber(v.pct);
      const pct = done ? 100 : clampNum(rawPct ?? outerPct, 0, 100);
      const vPhase = done ? (String(v.phase ?? '').trim() || 'Done') : String(v.phase ?? '').trim();
      let state: LaneState;
      if (done) state = 'done';
      else if (phase === 'Queued') state = 'pending';
      else if (vPhase || rawPct != null) state = vPhase || pct > 0 || outerPct > 0 || phase.startsWith('Starting') ? 'running' : 'pending';
      else state = 'pending';
      return {
        key,
        label,
        initial: def?.initial ?? (label.trim().charAt(0).toUpperCase() || '?'),
        pct,
        phase: vPhase || (state === 'running' ? phase : ''),
        done,
        state,
        lead: false,
      };
    });
    // Lead = most advanced running lane; ties keep canonical B/F/R/G order.
    let leadIdx = -1;
    for (let i = 0; i < lanes.length; i += 1) {
      if (lanes[i].state !== 'running') continue;
      if (leadIdx < 0 || lanes[i].pct > lanes[leadIdx].pct + 1e-9) leadIdx = i;
    }
    if (leadIdx >= 0) lanes[leadIdx].lead = true;
    return lanes;
  }

  const counts = parseVariantCounts(args.detail);
  const parsed = parseAggregateVariantPhases(String(args.detail ?? ''));
  const total = clampInt(counts?.total ?? 4, 1, 4);
  const doneCount = outerDone ? total : clampInt(counts?.done ?? 0, 0, total);
  const lanes: LaneInfo[] = VARIANT_DEFS.slice(0, total).map((def) => ({
    key: def.key,
    label: def.label,
    initial: def.initial,
    pct: 0,
    phase: '',
    done: false,
    state: 'pending' as LaneState,
    lead: false,
  }));
  const parsedKeys = new Set<string>();
  for (const p of parsed) {
    const lane = lanes.find((l) => l.key === p.key);
    if (!lane) continue;
    parsedKeys.add(p.key);
    const done = p.phase === 'Done';
    lane.phase = p.phase;
    lane.done = done;
    lane.state = done ? 'done' : 'running';
    lane.pct = done ? 100 : clampNum(outerPct, 1, 99);
  }
  let unparsedDone = doneCount;
  for (const lane of lanes) {
    if (parsedKeys.has(lane.key)) continue;
    if (outerDone) {
      lane.done = true;
      lane.state = 'done';
      lane.pct = 100;
      lane.phase = 'Done';
    } else if (unparsedDone > 0) {
      lane.done = true;
      lane.state = 'done';
      lane.pct = 100;
      lane.phase = 'Done';
      unparsedDone -= 1;
    }
  }
  // If the aggregate phase is a worker phase but no lane parsed as running, the
  // single remaining un-finished lane is the one reporting it.
  const jobLevel = new Set(['Queued', 'Starting worker', 'Starting workers', 'Merging variant results', VARIANT_ERROR_PHASE, 'Done']);
  if (!outerDone && phase && !jobLevel.has(phase)) {
    const anyRunning = lanes.some((l) => l.state === 'running');
    if (!anyRunning) {
      const pending = lanes.find((l) => l.state === 'pending');
      if (pending) {
        pending.state = 'running';
        pending.phase = phase;
        pending.pct = clampNum(outerPct, 1, 99);
      }
    }
  } else if (phase === 'Starting worker' || phase === 'Starting workers') {
    const first = lanes.find((l) => l.state === 'pending');
    if (first) {
      first.state = 'running';
      first.phase = phase;
      first.pct = clampNum(outerPct, 1, 99);
    }
  }
  // Detail lists the most advanced running task first; use that as lead.
  let leadKey: string | null = parsed[0]?.key ?? null;
  if (leadKey) {
    const lane = lanes.find((l) => l.key === leadKey && l.state === 'running');
    if (lane) lane.lead = true;
    else leadKey = null;
  }
  if (!leadKey) {
    let leadIdx = -1;
    for (let i = 0; i < lanes.length; i += 1) {
      if (lanes[i].state !== 'running') continue;
      if (leadIdx < 0 || lanes[i].pct > lanes[leadIdx].pct + 1e-9) leadIdx = i;
    }
    if (leadIdx >= 0) lanes[leadIdx].lead = true;
  }
  return lanes;
}

export function variantReadout(lanes: readonly LaneInfo[]): string {
  const total = lanes.length;
  if (total === 0) return 'VARIANTS —';
  const done = lanes.filter((l) => l.done).length;
  const lead = lanes.find((l) => l.lead);
  if (done === total) return `VARIANTS ${done}/${total} DONE`;
  if (lead) {
    const prefix = done > 0 ? `VARIANTS ${done}/${total} DONE` : `VARIANTS 0/${total}`;
    return `${prefix} · ${lead.label.toUpperCase()} LEAD`;
  }
  return done > 0 ? `VARIANTS ${done}/${total} DONE` : `VARIANTS 0/${total}`;
}

/* --------------------------------------------------------------------------
   Real build / result resolution
   -------------------------------------------------------------------------- */

export interface CreatureInfo {
  id: string;
  name: string;
  klass: string | null;
  traitName: string;
  sprite: string | null;
}

export interface ArtifactView {
  typeName: string;
  tier: number;
  extraUpgrade: boolean;
  spellName: string | null;
}

export interface GemView {
  spellName: string;
  tier: number;
  properties: string[];
}

export interface RelicView {
  id: string;
  name: string;
  icon: string | null;
  rank: number;
}

export interface PartySlotView {
  primary: CreatureInfo | null;
  fusion: CreatureInfo | null;
  artifact: ArtifactView | null;
  artifactTrait: string | null;
  nether: string[];
  gems: GemView[];
  relic: RelicView | null;
  locked: Record<string, boolean>;
}

export interface DataIdx {
  creatureById: Map<string, any>;
  relicById: Map<string, any>;
  spellById: Map<string, any>;
  traitById: Map<string, any>;
  perkById: Map<string, any>;
  artifactTypeById: Map<string, any>;
  gemPropById: Map<string, any>;
  cardById: Map<string, any>;
  guildById: Map<string, any>;
  specs: any[];
}

function indexAppData(data: any): DataIdx {
  const idx: DataIdx = {
    creatureById: new Map(), relicById: new Map(), spellById: new Map(), traitById: new Map(),
    perkById: new Map(), artifactTypeById: new Map(), gemPropById: new Map(), cardById: new Map(), guildById: new Map(), specs: [],
  };
  if (!data || typeof data !== 'object') return idx;
  for (const c of Array.isArray(data.creatures) ? data.creatures : []) if (c?.id) idx.creatureById.set(String(c.id), c);
  for (const r of Array.isArray(data.relics) ? data.relics : []) if (r?.id) idx.relicById.set(String(r.id), r);
  for (const s of Array.isArray(data.spells) ? data.spells : []) if (s?.id) idx.spellById.set(String(s.id), s);
  for (const t of Array.isArray(data.traits) ? data.traits : []) if (t?.id) idx.traitById.set(String(t.id), t);
  for (const p of Array.isArray(data.perks) ? data.perks : []) if (p?.id) idx.perkById.set(String(p.id), p);
  for (const a of (Array.isArray(data.rules?.artifactTypes) ? data.rules.artifactTypes : Array.isArray(data.artifactTypes) ? data.artifactTypes : [])) if (a?.id) idx.artifactTypeById.set(String(a.id), a);
  for (const g of Array.isArray(data.gemProps) ? data.gemProps : []) if (g?.id) idx.gemPropById.set(String(g.id), g);
  for (const c of Array.isArray(data.cards) ? data.cards : []) if (c?.id) idx.cardById.set(String(c.id), c);
  for (const g of Array.isArray(data.reference?.guilds) ? data.reference.guilds : []) if (g?.id) idx.guildById.set(String(g.id), g);
  if (Array.isArray(data.specs)) idx.specs = data.specs;
  return idx;
}

function resolveCreatureById(id: string, dataIdx: DataIdx): CreatureInfo {
  const raw = String(id ?? '').trim();
  const dc = dataIdx.creatureById.get(raw);
  return {
    id: raw,
    name: String(dc?.name ?? (nameFromId(raw) || 'Creature')),
    klass: dc?.klass ?? null,
    traitName: String(dc?.traitName ?? ''),
    sprite: dc?.sprite ?? null,
  };
}

function resolveCreatureFromRaw(raw: any, dataIdx: DataIdx): CreatureInfo | null {
  if (!raw) return null;
  if (typeof raw === 'string') return resolveCreatureById(raw, dataIdx);
  const id = String(raw.id ?? raw.creatureId ?? '').trim();
  const dc = id ? dataIdx.creatureById.get(id) : undefined;
  const name = String(raw.name ?? dc?.name ?? (id ? nameFromId(id) : '')).trim();
  if (!name && !id) return null;
  return {
    id: id || name,
    name: name || 'Creature',
    klass: raw.klass ?? dc?.klass ?? null,
    traitName: String(raw.traitName ?? dc?.traitName ?? ''),
    sprite: raw.sprite ? String(raw.sprite) : (dc?.sprite ?? null),
  };
}

function spellNameFromId(id: string | null | undefined, dataIdx: DataIdx): string {
  const raw = String(id ?? '').trim();
  if (!raw) return '';
  return String(dataIdx.spellById.get(raw)?.name ?? nameFromId(raw));
}

function traitNameFromId(id: string | null | undefined, dataIdx: DataIdx): string {
  const raw = String(id ?? '').trim();
  if (!raw) return '';
  return String(dataIdx.traitById.get(raw)?.name ?? nameFromId(raw));
}

function relicFromId(id: string | null | undefined, rank: number, dataIdx: DataIdx): RelicView | null {
  const raw = String(id ?? '').trim();
  if (!raw) return null;
  const name = String(dataIdx.relicById.get(raw)?.name ?? nameFromId(raw));
  const slug = idSlug(raw);
  const iconKey = RELIC_ICONS[raw] ? raw : `relic:${slug}`;
  const icon = RELIC_ICONS[iconKey] ?? null;
  return { id: raw, name, icon, rank: Number.isFinite(rank) ? rank : 100 };
}

function artifactFromRaw(art: any, dataIdx: DataIdx): ArtifactView | null {
  if (!art) return null;
  const typeId = art.typeId ?? null;
  let typeName = art.typeName ? String(art.typeName) : '';
  if (!typeName && typeId) {
    const lookup = dataIdx.artifactTypeById.get(String(typeId));
    typeName = String(lookup?.name ?? artifactTypeName(typeId));
  }
  if (!typeName) return null;
  const spellId = art.spellSlotId ?? null;
  const spellName = art.spellName ? String(art.spellName) : (spellId ? spellNameFromId(spellId, dataIdx) : null);
  return {
    typeName,
    tier: Math.max(1, Math.round(toNumber(art.tier) ?? 1)),
    extraUpgrade: !!art.extraUpgrade,
    spellName: spellName || null,
  };
}

function makeSlotView(): PartySlotView {
  return {
    primary: null, fusion: null, artifact: null, artifactTrait: null, nether: [], gems: [], relic: null, locked: {},
  };
}

function resolvePartyFromBuild(build: any, dataIdx: DataIdx): PartySlotView[] {
  const rawParty: any[] = Array.isArray(build?.party) ? build.party : [];
  const rawRelics: any[] = Array.isArray(build?.relics) ? build.relics : [];
  const slots: PartySlotView[] = [];
  for (let i = 0; i < 6; i += 1) {
    const raw = rawParty[i] ?? null;
    const view = makeSlotView();
    if (raw) {
      if (raw.primary !== undefined) {
        view.primary = resolveCreatureFromRaw(raw.primary, dataIdx);
        view.fusion = raw.fusion ? resolveCreatureFromRaw(raw.fusion, dataIdx) : null;
      } else {
        view.primary = raw.creatureId ? resolveCreatureById(String(raw.creatureId), dataIdx) : null;
        view.fusion = raw.fusionId ? resolveCreatureById(String(raw.fusionId), dataIdx) : null;
      }
      view.artifact = artifactFromRaw(raw.artifact, dataIdx);
      const atRaw = raw.artifactTraitId ?? raw.artTrait?.id ?? null;
      const atName = raw.artTrait?.name ?? null;
      view.artifactTrait = atRaw ? traitNameFromId(atRaw, dataIdx) : (atName ? String(atName) : null);
      const netherIds: any[] = Array.isArray(raw.nether?.traitIds) ? raw.nether.traitIds : (Array.isArray(raw.netherTraitIds) ? raw.netherTraitIds : []);
      view.nether = netherIds.filter(Boolean).map((tid) => traitNameFromId(String(tid), dataIdx));
      const rawGems: any[] = Array.isArray(raw.gems) ? raw.gems : [];
      view.gems = rawGems
        .map((g: any) => {
          const name = g?.spellName ? String(g.spellName) : (g?.spellId ? spellNameFromId(String(g.spellId), dataIdx) : '');
          if (!name) return null;
          const properties = (Array.isArray(g?.propertyIds) ? g.propertyIds : [])
            .filter(Boolean)
            .map((pid: any) => String(dataIdx.gemPropById.get(String(pid))?.name ?? nameFromId(pid)));
          return { spellName: name, tier: Math.max(1, Math.round(toNumber(g?.tier) ?? 15)), properties };
        })
        .filter((g): g is GemView => g != null);
    }
    const rawRelic = rawRelics.find((r) => r && Number(r.bearer) === i);
    if (rawRelic?.relicId) view.relic = relicFromId(String(rawRelic.relicId), Math.round(toNumber(rawRelic.rank) ?? 100), dataIdx);
    slots.push(view);
  }
  return slots;
}

function cloneSlotView(slot: PartySlotView): PartySlotView {
  return {
    primary: slot.primary ? { ...slot.primary } : null,
    fusion: slot.fusion ? { ...slot.fusion } : null,
    artifact: slot.artifact ? { ...slot.artifact } : null,
    artifactTrait: slot.artifactTrait,
    nether: [...slot.nether],
    gems: slot.gems.map((g) => ({ ...g, properties: [...g.properties] })),
    relic: slot.relic ? { ...slot.relic } : null,
    locked: { ...slot.locked },
  };
}

function normalizeMoves(input: any): Record<MoveId, boolean> {
  const out: Record<MoveId, boolean> = { ...ALL_MOVES_TRUE };
  if (input && typeof input === 'object') {
    for (const id of Object.keys(ALL_MOVES_TRUE) as MoveId[]) {
      if (input[id] !== undefined) out[id] = !!input[id];
    }
  }
  return out;
}

function normalizeGearPolicy(request: any): GearPolicyId {
  const raw = request?.gearPolicy;
  if (raw === 'upgrade' || raw === 'keep') return raw;
  return 'free';
}

function hasLock(locks: any, keys: string[], slot: number): boolean {
  if (!locks || typeof locks !== 'object') return false;
  for (const key of keys) {
    const arr = locks[key];
    if (Array.isArray(arr) && arr[slot]) return true;
  }
  return false;
}

function lockKeysForBeat(beat: BeatKind): string[] {
  switch (beat) {
    case 'roster': return ['creature'];
    case 'pairing': return ['fusion'];
    case 'order': return ['position'];
    case 'traits': return ['traits', 'gear'];
    case 'gems': return ['gems', 'gear'];
    case 'artifacts': return ['artifact', 'gear'];
    case 'relics': return ['relic', 'gear'];
    case 'refine-fusion': return ['fusion'];
    case 'refine-roster': return ['creature'];
    case 'refine-gear': return ['gear'];
    default: return [];
  }
}

function pickFocusSlot(desired: number, lockKeys: string[], locks: any): { slot: number; locked: boolean } {
  const base = clampInt(desired, 0, 5);
  if (lockKeys.length === 0) return { slot: base, locked: false };
  const open: number[] = [];
  for (let i = 0; i < 6; i += 1) if (!hasLock(locks, lockKeys, i)) open.push(i);
  if (open.length === 0) return { slot: base, locked: true };
  if (open.includes(base)) return { slot: base, locked: false };
  const next = open.find((i) => i > base) ?? open[0];
  return { slot: next, locked: false };
}

/* --------------------------------------------------------------------------
   Plates / bench model
   -------------------------------------------------------------------------- */

type PlateKind = 'creature' | 'glyph' | 'relic' | 'empty' | 'none';

interface BenchPlate {
  kind: PlateKind;
  creature?: CreatureInfo | null;
  glyph?: string;
  glyphTone?: string;
  relic?: RelicView | null;
  title: string;
  sub: string;
}

export type BenchKind = 'swap' | 'press' | 'insert' | 'kept' | 'order' | 'scan' | 'refine' | 'rank' | 'merge' | 'result' | 'status';

interface BenchModel {
  kind: BenchKind;
  verdict: string;
  status: string;
  curLabel: string;
  candLabel: string;
  current: BenchPlate;
  candidate: BenchPlate;
  caption: string;
  summary?: string;
}

function plateCreature(creature: CreatureInfo | null | undefined, sub = '', title?: string): BenchPlate {
  if (!creature) return { kind: 'empty', glyph: '—', title: title ?? 'None', sub };
  return { kind: 'creature', creature, title: title ?? creature.name, sub };
}

function plateGlyph(glyph: string, title: string, sub: string, glyphTone = 'neutral'): BenchPlate {
  return { kind: 'glyph', glyph, glyphTone, title, sub };
}

function plateEmpty(title: string, sub: string, glyph = '+'): BenchPlate {
  return { kind: 'empty', glyph, title, sub };
}

function plateRelic(relic: RelicView | null | undefined, title?: string, sub?: string): BenchPlate {
  if (!relic) return { kind: 'empty', glyph: '—', title: title ?? 'None', sub: sub ?? '' };
  return {
    kind: 'relic',
    relic,
    glyph: 'R',
    title: title ?? relic.name,
    sub: sub ?? `Rank ${relic.rank}`,
  };
}

function plateForAspectSource(aspect: 'traits' | 'gems' | 'artifacts' | 'relics', slot: PartySlotView, index: number): BenchPlate {
  if (aspect === 'traits') {
    return slot.artifactTrait
      ? plateGlyph('T', slot.artifactTrait, `Artifact Trait · Slot ${index + 1}`, 'trait')
      : plateEmpty('Empty trait', `Slot ${index + 1} · Artifact Trait`, 'T');
  }
  if (aspect === 'gems') {
    const gem = slot.gems[0];
    return gem
      ? plateGlyph('G1', gem.spellName, `T${gem.tier} · Slot ${index + 1} Gem 1`, 'gem')
      : plateEmpty('Empty gem', `Slot ${index + 1} · Gem 1`, 'G');
  }
  if (aspect === 'artifacts') {
    const art = slot.artifact;
    return art
      ? plateGlyph(artifactAbbr(art.typeName), `${art.typeName} T${art.tier}${art.extraUpgrade ? '+' : ''}`, art.spellName ? `Spell: ${art.spellName}` : 'No spell slot', 'artifact')
      : plateEmpty('Empty artifact', `Slot ${index + 1} · Artifact`, 'A');
  }
  const relic = slot.relic;
  return relic ? plateRelic(relic, relic.name, `Rank ${relic.rank} · Slot ${index + 1}`) : plateEmpty('Empty relic', `Slot ${index + 1} · Relic`, 'R');
}

function slotFocusReadout(
  beat: BeatKind,
  slotIndex: number,
  sourceParty: PartySlotView[],
  focusLocked: boolean,
  moves: Record<MoveId, boolean>,
  pool: PoolCoreInfo,
  gearPolicy: GearPolicyId,
  build: any,
): string {
  const slotNo = slotIndex + 1;
  const slot = sourceParty[slotIndex] ?? makeSlotView();
  const primary = slot.primary;
  const primaryName = primary ? primary.name.toUpperCase() : 'EMPTY SLOT';
  if (beat === 'queued') return 'WAITING FOR ACTIVE JOB';
  if (beat === 'starting' || beat === 'scan') return '';
  if (beat === 'roster') {
    if (!moves.roster) return 'CREATURE SEARCH OFF · KEPT';
    if (focusLocked) return `SLOT ${slotNo} LOCKED · KEPT`;
    return `SLOT ${slotNo} · ${primaryName} · ${pool.label.toUpperCase()}`;
  }
  if (beat === 'pairing' || beat === 'refine-fusion') {
    if (!moves.fusions) return 'FUSION PARTNERS OFF · KEPT';
    if (focusLocked) return `SLOT ${slotNo} FUSION LOCKED · KEPT`;
    return `SLOT ${slotNo} · ${primaryName}${slot.fusion ? ` + ${slot.fusion.name.toUpperCase()}` : ' · NO FUSION'}`;
  }
  if (beat === 'order') return moves.order ? 'ORDER 1–6 CHECKED · KEPT' : 'ORDER DISABLED · KEPT';
  if (beat === 'traits') {
    if (focusLocked) return `SLOT ${slotNo} LOCKED · KEPT`;
    if (gearPolicy === 'keep') return 'GEAR POLICY KEEP · KEPT';
    return `SLOT ${slotNo} · ${(slot.artifactTrait ?? 'NO TRAIT').toUpperCase()}`;
  }
  if (beat === 'gems') {
    if (focusLocked) return `SLOT ${slotNo} GEM LOCKED · KEPT`;
    if (gearPolicy === 'keep') return 'GEAR POLICY KEEP · KEPT';
    const g = slot.gems[0];
    return `SLOT ${slotNo} · ${(g?.spellName ?? 'NO GEM').toUpperCase()}${g ? ` T${g.tier}` : ''}`;
  }
  if (beat === 'artifacts') {
    if (focusLocked) return `SLOT ${slotNo} ARTIFACT LOCKED · KEPT`;
    if (gearPolicy === 'keep') return 'GEAR POLICY KEEP · KEPT';
    const a = slot.artifact;
    return `SLOT ${slotNo} · ${a ? `${a.typeName.toUpperCase()} T${a.tier}${a.extraUpgrade ? '+' : ''}` : 'NO ARTIFACT'}`;
  }
  if (beat === 'relics') {
    if (focusLocked) return `SLOT ${slotNo} RELIC LOCKED · KEPT`;
    if (gearPolicy === 'keep') return 'GEAR POLICY KEEP · KEPT';
    return `SLOT ${slotNo} · ${slot.relic ? `${slot.relic.name.toUpperCase()} R${slot.relic.rank}` : 'NO RELIC'}`;
  }
  if (beat === 'perks') {
    const count = Array.isArray(build?.anointments) ? build.anointments.length : 0;
    return `ANOINTMENTS ${count}/5${moves.perks ? '' : ' · OFF'}`;
  }
  if (beat === 'cards') {
    const count = build?.cardTargets && typeof build.cardTargets === 'object'
      ? Object.values(build.cardTargets).filter((v) => Number(v) > 0).length : 0;
    return `CARD SETS ${count}/4${moves.cards ? '' : ' · OFF'}`;
  }
  if (beat === 'spec-check' || beat === 'spec-revisit') {
    const specId = build?.specializationId;
    const specName = specId ? String(specId).split(':').pop()?.replace(/-/g, ' ') : '';
    return (specName || 'SPECIALIZATION').toUpperCase();
  }
  if (beat === 'refine-roster') {
    if (!moves.roster) return 'CREATURE SEARCH OFF · KEPT';
    if (focusLocked) return `SLOT ${slotNo} LOCKED · KEPT`;
    return `SLOT ${slotNo} · ${primaryName}`;
  }
  if (beat === 'refine-gear') {
    if (gearPolicy === 'keep') return 'GEAR POLICY KEEP · KEPT';
    return `SLOT ${slotNo} · ${slot.artifact ? `${slot.artifact.typeName.toUpperCase()} T${slot.artifact.tier}` : 'GEAR'}`;
  }
  if (beat === 'ranking') return 'FINALISTS RANKED';
  if (beat === 'enriching') return 'FULL EXPECTED/BEST/WORST RUNS';
  if (beat === 'merging') return '4 VARIANTS MERGED';
  if (beat === 'infeasible') return INFEASIBLE_PHASE.toUpperCase();
  return '';
}

/* --------------------------------------------------------------------------
   Result parsing / accepted view
   -------------------------------------------------------------------------- */

export interface AcceptedView {
  party: PartySlotView[] | null;
  outcome: string | null;
  judged: number | null;
  finalists: number | null;
  summary: { fused: number; relics: number; cards: number; anointments: number };
  topSlot: PartySlotView | null;
}

export function formatOutcome(result: any): string | null {
  const metrics = result?.best?.metrics ?? result?.metrics ?? null;
  if (!metrics || typeof metrics !== 'object') return null;
  const parts: string[] = [];
  const dmg = toNumber(metrics.expectedDamage);
  if (dmg != null) parts.push(`DUMMY ${formatCompact(dmg)}`);
  const surv = toNumber(metrics.survivabilityPct);
  if (surv != null) {
    const rounded = Math.round(surv * 10) / 10;
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    parts.push(`ENEMY ${text}% HP`);
  }
  return parts.length ? parts.join(' · ') : null;
}

function deriveAccepted(result: any, dataIdx: DataIdx): AcceptedView | null {
  if (!result || typeof result !== 'object') return null;
  const best = result.best ?? result;
  const build = best?.build && typeof best.build === 'object' ? best.build : null;
  const party = build ? resolvePartyFromBuild(build, dataIdx) : null;
  const outcome = formatOutcome(result);
  const judgedRaw = toNumber(result.judged ?? result.evaluatedBuilds);
  const finalistsRaw = Array.isArray(result.alternatives) ? 1 + result.alternatives.length : null;
  if (!party && !outcome && judgedRaw == null) return null;
  let fused = 0;
  let relics = 0;
  if (party) {
    for (const s of party) {
      if (s.fusion) fused += 1;
      if (s.relic) relics += 1;
    }
  }
  const cards = build?.cardTargets && typeof build.cardTargets === 'object'
    ? Object.values(build.cardTargets).filter((v) => Number(v) > 0).length
    : 0;
  const anointments = Array.isArray(build?.anointments) ? build.anointments.length : 0;
  const topSlot = party?.find((s) => s.primary) ?? party?.[0] ?? null;
  return {
    party,
    outcome,
    judged: judgedRaw != null ? Math.round(judgedRaw) : null,
    finalists: finalistsRaw,
    summary: { fused, relics, cards, anointments },
    topSlot,
  };
}

function artifactLine(slot: PartySlotView | null | undefined): string {
  if (!slot?.artifact) return '';
  const art = slot.artifact;
  const base = `${art.typeName} T${art.tier}${art.extraUpgrade ? '+' : ''}`;
  return art.spellName ? `${base} · ${art.spellName}` : base;
}

/* --------------------------------------------------------------------------
   Stage model derivation (pure, real data only)
   -------------------------------------------------------------------------- */

interface StageModel {
  phase: string;
  detail: string;
  pct: number;
  pctDisplay: number;
  isDone: boolean;
  beat: BeatKind;
  cells: RibbonCell[];
  activeIndex: number;
  pool: PoolCoreInfo;
  lanes: LaneInfo[];
  variantsReadout: string;
  evaluated: number | null;
  traitPool: number | null;
  finalistCount: number | null;
  focusSlot: number;
  focusLocked: boolean;
  sourceParty: PartySlotView[];
  displayParty: PartySlotView[];
  accepted: AcceptedView | null;
  bench: BenchModel;
  hubCaption: string;
  blText: string;
  brText: string;
  moves: Record<MoveId, boolean>;
  gearPolicy: GearPolicyId;
  specMode: 'lock' | 'choose';
  locks: any;
  request: any;
}

interface BenchContext {
  beat: BeatKind;
  phase: string;
  detail: string;
  pct: number;
  moves: Record<MoveId, boolean>;
  gearPolicy: GearPolicyId;
  specMode: 'lock' | 'choose';
  locks: any;
  pool: PoolCoreInfo;
  sourceParty: PartySlotView[];
  focusSlot: number;
  focusLocked: boolean;
  finalistCount: number | null;
  accepted: AcceptedView | null;
  isDone: boolean;
  requestScope: string;
  build: any;
  specLabel: string;
  allowedSpecCount: number | null;
  anointmentNames: string[];
  cardNames: string[];
  guildNames: string[];
}

interface GearBenchPart {
  kind: BenchKind;
  verdict: string;
  curLabel: string;
  candLabel: string;
  current: BenchPlate;
  candidate: BenchPlate;
  caption: string;
}

const ASPECT_LABEL: Record<'traits' | 'gems' | 'artifacts' | 'relics', string> = {
  traits: 'trait',
  gems: 'spell gem',
  artifacts: 'artifact',
  relics: 'relic',
};

function buildGearBench(
  aspect: 'traits' | 'gems' | 'artifacts' | 'relics',
  ctx: BenchContext,
  opts: { verdictOverride?: string; curLabelOverride?: string; candLabelOverride?: string; captionFallback?: string } = {},
): GearBenchPart {
  const slotIdx = ctx.focusSlot;
  const slotNo = slotIdx + 1;
  const slot = ctx.sourceParty[slotIdx] ?? makeSlotView();
  const policy = ctx.gearPolicy;
  const locked = ctx.focusLocked || hasLock(ctx.locks, aspect === 'artifacts' ? ['artifact', 'gear'] : aspect === 'relics' ? ['relic', 'gear'] : [aspect, 'gear'], slotIdx);
  const baseVerdict = opts.verdictOverride ?? 'SEARCH';
  const aspectLabel = ASPECT_LABEL[aspect];
  const curLabel = opts.curLabelOverride ?? `${aspectLabel.toUpperCase()} · SLOT ${slotNo}`;
  const srcPlate = plateForAspectSource(aspect, slot, slotIdx);

  if (policy === 'keep') {
    return {
      kind: 'kept',
      verdict: 'KEPT',
      curLabel,
      candLabel: opts.candLabelOverride ?? 'GEAR POLICY · KEEP',
      current: srcPlate,
      candidate: srcPlate,
      caption: 'gear policy: keep existing · no gear changes',
    };
  }
  if (locked) {
    return {
      kind: 'kept',
      verdict: 'KEPT',
      curLabel,
      candLabel: opts.candLabelOverride ?? 'SLOT LOCKED',
      current: srcPlate,
      candidate: srcPlate,
      caption: `slot ${slotNo} locked · ${aspectLabel} kept`,
    };
  }

  if (policy === 'upgrade') {
    const hasExisting = aspect === 'traits'
      ? !!(slot.artifactTrait || slot.nether.length)
      : aspect === 'gems' ? slot.gems.length > 0 : aspect === 'artifacts' ? !!slot.artifact : !!slot.relic;
    if (!hasExisting) {
      return {
        kind: 'kept',
        verdict: 'KEPT',
        curLabel,
        candLabel: opts.candLabelOverride ?? 'UPGRADE · EMPTY',
        current: srcPlate,
        candidate: plateEmpty('No existing gear', 'upgrade keeps identities', '—'),
        caption: 'gear policy: upgrade existing · empty slot kept',
      };
    }
    return {
      kind: 'insert',
      verdict: opts.verdictOverride ?? 'UPGRADE',
      curLabel,
      candLabel: opts.candLabelOverride ?? 'UPGRADE · SAME IDENTITY',
      current: srcPlate,
      candidate: plateGlyph('↑', 'Upgrade existing', `Slot ${slotNo} · ${aspectLabel} identity kept`, 'neutral'),
      caption: opts.captionFallback ?? `gear policy: upgrade existing · candidate refines this ${aspectLabel}`,
    };
  }

  // gearPolicy === 'free': search this slot's real item; never invent a candidate item.
  const hasExisting = aspect === 'traits'
    ? !!(slot.artifactTrait || slot.nether.length)
    : aspect === 'gems' ? slot.gems.length > 0 : aspect === 'artifacts' ? !!slot.artifact : !!slot.relic;
  return {
    kind: 'insert',
    verdict: baseVerdict,
    curLabel,
    candLabel: opts.candLabelOverride ?? `CANDIDATE · ${aspectLabel.toUpperCase()}`,
    current: srcPlate,
    candidate: plateGlyph('+', 'Search', `Slot ${slotNo} · ${hasExisting ? `replace ${aspectLabel}` : `fill ${aspectLabel}`}`, 'neutral'),
    caption: opts.captionFallback ?? `searching ${aspectLabel} options for slot ${slotNo}`,
  };
}

function conciseDetail(detail: string | null | undefined, max = 104): string {
  const text = String(detail ?? '').trim();
  if (!text) return '';
  const parts = text.split(' · ').map((p) => p.trim()).filter(Boolean);
  const meaningful = parts.find((p) => !/^\d+\/\d+\s+variants?\s+done$/i.test(p)) ?? parts[0] ?? '';
  const cleaned = meaningful.replace(/^Balanced:\s*/i, '');
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

function buildBenchModel(ctx: BenchContext): BenchModel {
  const {
    beat, phase, detail, moves, gearPolicy, specMode, pool, sourceParty, focusSlot, focusLocked,
    accepted, isDone, locks,
  } = ctx;
  const shortDetail = conciseDetail(detail);
  const status = isDone ? (accepted ? 'RESULT' : '') : (beat === 'queued' ? '' : 'LIVE');
  const slotNo = focusSlot + 1;
  const srcSlot = sourceParty[focusSlot] ?? makeSlotView();
  const srcPrimary = srcSlot.primary;

  if (beat === 'queued') {
    return {
      kind: 'status', verdict: 'QUEUED', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('…', 'Queued', 'Waiting for the active job.', 'neutral'),
      caption: shortDetail || 'Waiting for the active optimizer job to finish.',
    };
  }
  if (beat === 'starting') {
    return {
      kind: 'status', verdict: 'START', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('…', 'Starting workers', 'Loading simulator data once per worker.', 'neutral'),
      caption: 'Starting background optimizer workers.',
    };
  }
  if (beat === 'infeasible') {
    return {
      kind: 'status', verdict: 'STOP', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('×', 'No candidate satisfies requirements', detail || 'Infeasible optimizer run.', 'danger'),
      caption: detail || INFEASIBLE_PHASE,
    };
  }
  if (beat === 'error') {
    return {
      kind: 'status', verdict: 'ERROR', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('!', phase, detail || 'Variant task failed.', 'danger'),
      caption: detail || phase,
    };
  }
  if (beat === 'done') {
    if (accepted && accepted.party) {
      const top = accepted.topSlot ?? accepted.party.find((s) => s.primary) ?? accepted.party[0];
      const primary = top?.primary ?? null;
      const partner = top?.fusion ?? null;
      const artText = artifactLine(top);
      const s = accepted.summary;
      const summaryBits: string[] = [];
      if (s.fused > 0) summaryBits.push(`${s.fused} fused`);
      if (s.cards > 0) summaryBits.push(`${s.cards} card sets`);
      if (s.anointments > 0) summaryBits.push(`${s.anointments} anointments`);
      const summary = summaryBits.join(' · ');
      const captionBits: string[] = [];
      if (summary) captionBits.push(summary);
      if (artText) captionBits.push(artText);
      return {
        kind: 'result',
        verdict: 'RESULT',
        status: 'RESULT',
        curLabel: 'RESULT · SLOT 1',
        candLabel: partner ? 'PARTNER · FUSED' : 'ACCEPTED BUILD',
        current: plateCreature(primary, primary ? (partner ? `Fused · ${partner.name}` : `${primary.klass ?? 'Creature'} · accepted`) : 'Finalist 1'),
        candidate: partner
          ? plateCreature(partner, partner.traitName || partner.klass || 'Partner')
          : (top ? plateForAspectSource('artifacts', top, 0) : plateEmpty('Accepted build', '')),
        caption: captionBits.join(' · ') || detail || 'Accepted result',
        summary: summary || undefined,
      };
    }
    if (accepted && accepted.outcome) {
      return {
        kind: 'status', verdict: 'DONE', status: 'RESULT', curLabel: '', candLabel: '',
        current: { kind: 'none', title: '', sub: '' },
        candidate: plateGlyph('✓', 'Done', accepted.outcome, 'neutral'),
        caption: accepted.outcome,
      };
    }
    return {
      kind: 'status', verdict: 'DONE', status: '', curLabel: '', candLabel: '',
      current: { kind: 'none', title: '', sub: '' },
      candidate: plateGlyph('✓', 'Done', detail || '100%', 'neutral'),
      caption: detail || 'Done',
    };
  }

  if (beat === 'scoring') {
    const counts = [
      pool.eligible != null ? `${fmtInt(pool.eligible)} eligible` : '',
      pool.statted != null ? `${fmtInt(pool.statted)} statted` : '',
    ].filter(Boolean).join(' · ');
    return {
      kind: 'scan',
      verdict: 'SCAN',
      status,
      curLabel: `CURRENT · SLOT ${slotNo}`,
      candLabel: `CANDIDATE · ${pool.short}`,
      current: plateCreature(srcPrimary, srcPrimary ? `Source · ${srcPrimary.klass ?? 'Creature'}` : 'Empty slot'),
      candidate: plateGlyph(pool.isBurning ? 'B' : 'P', pool.label, counts || 'Candidate pool scan', 'neutral'),
      caption: shortDetail || `Scanning ${pool.label}`,
    };
  }
  if (beat === 'spec-check' || beat === 'spec-revisit') {
    const title = specMode === 'choose' ? 'Choose specialization' : 'Locked specialization';
    const allowed = ctx.allowedSpecCount != null ? `${ctx.allowedSpecCount} allowed` : ctx.specLabel;
    return {
      kind: 'scan',
      verdict: beat === 'spec-check' ? 'CHECK' : 'REVISIT',
      status,
      curLabel: 'SPECIALIZATION',
      candLabel: `SCOPE · ${allowed.toUpperCase()}`,
      current: plateGlyph('S', title, ctx.specLabel, 'spec'),
      candidate: plateGlyph('S', allowed, specMode === 'choose' ? 'Allowed specializations' : 'Current build spec', 'spec'),
      caption: shortDetail || `${title}: ${ctx.specLabel}`,
    };
  }
  if (beat === 'roster') {
    if (!moves.roster) {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: `CURRENT · SLOT ${slotNo}`, candLabel: 'CREATURE SEARCH OFF',
        current: plateCreature(srcPrimary, srcPrimary ? `Source · Slot ${slotNo}` : 'Empty slot'),
        candidate: plateCreature(srcPrimary, 'Kept'),
        caption: 'creature replacement disabled · kept',
      };
    }
    const effLocked = focusLocked || hasLock(locks, ['creature'], focusSlot);
    if (effLocked) {
      return {
        kind: 'kept', verdict: 'KEPT', status,
        curLabel: `CURRENT · SLOT ${slotNo}`, candLabel: 'SLOT LOCKED',
        current: plateCreature(srcPrimary, srcPrimary ? `Source · Slot ${slotNo}` : 'Empty slot'),
        candidate: plateCreature(srcPrimary, 'Creature locked'),
        caption: `slot ${slotNo} locked · creature kept`,
      };
    }
    const counts = pool.eligible != null ? `${fmtInt(pool.eligible)} eligible` : pool.label;
    return {
      kind: 'swap', verdict: 'SEARCH', status,
      curLabel: `CURRENT · SLOT ${slotNo}`,
      candLabel: `SHORTLIST · ${pool.short}`,
      current: plateCreature(srcPrimary, srcPrimary ? `Source · ${srcPrimary.klass ?? 'Creature'}` : 'Empty slot'),
      candidate: plateGlyph('?', 'Shortlist', `${pool.label} · ${counts}${pool.statted != null ? ` · ${fmtInt(pool.statted)} statted` : ''}`, 'neutral'),
      caption: shortDetail || `Searching roster in ${pool.label}`,
    };
  }
  if (beat === 'pairing' || beat === 'refine-fusion') {
    const isRefine = beat === 'refine-fusion';
    const primary = srcPrimary;
    const partner = srcSlot.fusion;
    const scopeRaw = String(ctx.requestScope ?? 'same');
    const scopeLabel = scopeRaw === 'any' ? 'Any creature' : scopeRaw === 'current' ? 'Current only' : 'Same as pool';
    if (!moves.fusions) {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: `PRIMARY · SLOT ${slotNo}`, candLabel: 'FUSION PARTNERS OFF',
        current: plateCreature(primary, primary?.traitName || 'Primary'),
        candidate: plateCreature(primary, 'Kept'),
        caption: 'fusion partners disabled · kept',
      };
    }
    const effLocked = focusLocked || hasLock(locks, ['fusion'], focusSlot);
    if (effLocked) {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: `PRIMARY · SLOT ${slotNo}`, candLabel: 'FUSION LOCKED',
        current: plateCreature(primary, primary ? `${primary.klass ?? 'Creature'} · ${primary.traitName || 'Primary'}` : 'Primary'),
        candidate: plateCreature(partner, partner ? 'Fusion kept' : 'Locked'),
        caption: `slot ${slotNo} fusion locked · kept`,
      };
    }
    return {
      kind: 'press',
      verdict: isRefine ? 'REFINE' : 'FUSE',
      status,
      curLabel: `${isRefine ? 'REFINE' : 'PRIMARY'} · SLOT ${slotNo}`,
      candLabel: `PARTNER · ${scopeLabel.toUpperCase()}`,
      current: plateCreature(primary, primary ? `${primary.klass ?? 'Creature'} · ${primary.traitName || 'Primary'}` : 'Primary'),
      candidate: partner
        ? plateCreature(partner, `${partner.klass ?? 'Partner'} · ${partner.traitName || 'Partner'}`)
        : plateGlyph('+', 'Partner search', `${scopeLabel} · Slot ${slotNo}`, 'neutral'),
      caption: shortDetail || (partner ? `Current fusion: ${partner.name}` : `Searching fusion partners · ${scopeLabel}`),
    };
  }
  if (beat === 'order') {
    const gated = !moves.order;
    const effLocked = !gated && hasLock(locks, ['position'], focusSlot);
    return {
      kind: gated || effLocked ? 'kept' : 'order',
      verdict: 'KEPT',
      status,
      curLabel: 'CURRENT · ORDER',
      candLabel: gated ? 'CANDIDATE · ORDER OFF' : effLocked ? 'SLOT LOCKED' : 'CANDIDATE · ORDER',
      current: plateGlyph('1-6', 'Party order', 'Slots 1 2 3 4 5 6', 'order'),
      candidate: plateGlyph(gated || effLocked ? '—' : '=', gated ? 'Order disabled' : effLocked ? 'Position locked' : 'Order checked', gated ? 'moves.order off · kept' : effLocked ? `slot ${slotNo} locked · kept` : 'Slots 1–6 ordered', 'order'),
      caption: gated ? 'party order move off · kept' : effLocked ? `slot ${slotNo} position locked · kept` : 'order checked · no swap',
    };
  }
  if (beat === 'traits' || beat === 'gems' || beat === 'artifacts' || beat === 'relics') {
    const part = buildGearBench(beat, ctx, { captionFallback: shortDetail || undefined });
    const caption = part.verdict === 'KEPT' ? part.caption : (shortDetail || part.caption);
    return { ...part, status, caption };
  }
  if (beat === 'perks') {
    const count = ctx.anointmentNames.length;
    const sub = count > 0 ? ctx.anointmentNames.slice(0, 3).join(' · ') : 'None';
    if (!moves.perks) {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: `ANOINTMENTS · ${count}/5`, candLabel: 'PERKS OFF',
        current: plateGlyph('A', `Anointments ${count}/5`, sub, 'anoint'),
        candidate: plateGlyph('A', 'Perks & anointments off', 'Kept', 'anoint'),
        caption: 'perk search disabled · kept',
      };
    }
    return {
      kind: 'insert', verdict: 'SEARCH', status,
      curLabel: `ANOINTMENTS · ${count}/5`,
      candLabel: 'CANDIDATE · PERK / ANOINTMENT',
      current: plateGlyph('A', `Anointments ${count}/5`, sub, 'anoint'),
      candidate: plateGlyph('+', 'Search perks', `${ctx.specLabel} · slots ${count}/5 filled`, 'anoint'),
      caption: shortDetail || `Searching perks & anointments · ${ctx.specLabel}`,
    };
  }
  if (beat === 'cards') {
    const count = ctx.cardNames.length;
    const guildCount = ctx.guildNames.length;
    const sub = count > 0 ? ctx.cardNames.slice(0, 3).join(' · ') : 'None';
    if (!moves.cards) {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: `CARDS · ${count}/4`, candLabel: 'CARDS OFF',
        current: plateGlyph('C', `Card sets ${count}/4`, sub, 'card'),
        candidate: plateGlyph('C', 'Cards & guilds off', 'Kept', 'card'),
        caption: 'card & guild search disabled · kept',
      };
    }
    return {
      kind: 'insert', verdict: 'SEARCH', status,
      curLabel: `CARDS · ${count}/4`,
      candLabel: 'CANDIDATE · CARD SET',
      current: plateGlyph('C', `Card sets ${count}/4`, sub, 'card'),
      candidate: plateGlyph('+', 'Search card sets', `${guildCount > 0 ? ctx.guildNames.slice(0, 2).join(', ') : 'No guild targets'} · ${count}/4 sets`, 'card'),
      caption: shortDetail || (guildCount > 0 ? `Searching cards & guilds · ${ctx.guildNames.slice(0, 2).join(', ')}` : 'Searching cards & guilds'),
    };
  }
  if (beat === 'refine-roster') {
    if (!moves.roster) {
      return {
        kind: 'kept', verdict: 'KEPT', status, curLabel: `REFINE · SLOT ${slotNo}`, candLabel: 'CREATURE SEARCH OFF',
        current: plateCreature(srcPrimary, srcPrimary ? `Slot ${slotNo}` : 'Empty slot'),
        candidate: plateCreature(srcPrimary, 'Kept'),
        caption: 'creature replacement disabled · kept',
      };
    }
    const effLocked = focusLocked || hasLock(locks, ['creature'], focusSlot);
    return {
      kind: effLocked ? 'kept' : 'refine',
      verdict: effLocked ? 'KEPT' : 'REFINE',
      status,
      curLabel: `REFINE · SLOT ${slotNo}`,
      candLabel: effLocked ? 'CREATURE LOCKED' : 'WIDER POOL',
      current: plateCreature(srcPrimary, srcPrimary ? `${srcPrimary.klass ?? 'Creature'} · source` : 'Empty slot'),
      candidate: effLocked
        ? plateCreature(srcPrimary, 'Kept')
        : plateGlyph('+', 'Wider search', pool.label, 'neutral'),
      caption: shortDetail || `Refining roster in ${pool.label}`,
    };
  }
  if (beat === 'refine-gear') {
    const aspects: ('gems' | 'artifacts' | 'relics' | 'traits')[] = ['gems', 'artifacts', 'relics', 'traits'];
    const enabled = aspects.filter((a) => moves[a]);
    if (enabled.length === 0 || gearPolicy === 'keep') {
      return {
        kind: 'kept', verdict: 'KEPT', status,
        curLabel: `REFINE · SLOT ${slotNo}`,
        candLabel: gearPolicy === 'keep' ? 'GEAR POLICY · KEEP' : 'NO GEAR MOVES',
        current: plateCreature(srcPrimary, srcPrimary ? `Slot ${slotNo}` : ''),
        candidate: plateGlyph('—', 'Gear held', gearPolicy === 'keep' ? 'keep existing' : 'gear moves off', 'neutral'),
        caption: shortDetail || 'gear refinement pass',
      };
    }
    const aspect = enabled[hashInt(`${phase}|${detail}|${Math.round(ctx.pct)}`) % enabled.length];
    const part = buildGearBench(aspect, ctx, {
      verdictOverride: 'REFINE',
      curLabelOverride: `REFINE · SLOT ${slotNo}`,
      candLabelOverride: `REFINE · ${ASPECT_LABEL[aspect].toUpperCase()}`,
      captionFallback: shortDetail || undefined,
    });
    const effLocked = focusLocked || gearPolicy !== 'free';
    return {
      ...part,
      status,
      caption: part.verdict === 'KEPT' ? part.caption : (shortDetail || part.caption),
      kind: effLocked ? 'kept' : part.kind,
    };
  }
  if (beat === 'ranking') {
    const count = ctx.finalistCount;
    return {
      kind: 'rank', verdict: 'RANK', status,
      curLabel: 'RANKING',
      candLabel: count != null ? `FINALISTS · ${count}` : 'FINALISTS',
      current: plateGlyph('#1', 'Ranking', count != null ? `${count} finalists` : 'By objective score', 'neutral'),
      candidate: plateGlyph('#', count != null ? `${count} finalists` : 'Finalists', 'Awaiting accepted result', 'neutral'),
      caption: shortDetail || 'Ranking results',
    };
  }
  if (beat === 'enriching') {
    const count = ctx.finalistCount;
    return {
      kind: 'rank', verdict: 'ENRICH', status,
      curLabel: 'ENRICHING',
      candLabel: 'FULL BENCHMARK RUNS',
      current: plateGlyph('E', 'Finalists', 'Expected · Best · Worst', 'neutral'),
      candidate: plateGlyph('R', count != null ? `${count} candidates` : 'Finalists', 'full expected/best/worst runs', 'neutral'),
      caption: shortDetail || 'Full expected/best/worst runs',
    };
  }
  if (beat === 'merging') {
    return {
      kind: 'merge', verdict: 'MERGE', status,
      curLabel: 'VARIANTS',
      candLabel: 'MERGED RESULT',
      current: plateGlyph('BFRG', '4 variants', 'Balanced · Fusion · Roster · Gear', 'neutral'),
      candidate: plateGlyph('✓', 'Merged', 'All variant searches finished.', 'neutral'),
      caption: shortDetail || 'All 4 variant searches finished.',
    };
  }
  // Unknown / neutral phase card.
  return {
    kind: 'status', verdict: 'SCAN', status,
    curLabel: '', candLabel: '',
    current: { kind: 'none', title: '', sub: '' },
    candidate: plateCreature(srcPrimary, shortDetail || phase, srcPrimary?.name ?? phase),
    caption: shortDetail || phase,
  };
}

function liveFocusDesired(beat: BeatKind, pct: number, detail: string, phase: string): number {
  if (beat === 'roster') {
    const frac = clampNum((pct - 10) / 10, 0, 0.999);
    return Math.floor(frac * 6);
  }
  if (beat === 'pairing' || beat === 'refine-fusion') {
    return hashInt(`${detail}|${Math.round(pct)}`) % 3;
  }
  if (beat === 'gems' || beat === 'relics' || beat === 'artifacts' || beat === 'traits') {
    return hashInt(`${phase}|${detail}|${Math.round(pct)}`) % 6;
  }
  if (beat === 'order' || beat === 'refine-roster' || beat === 'refine-gear') {
    return hashInt(`${detail}|${Math.round(pct)}`) % 6;
  }
  return 0;
}

function deriveStageModel(args: {
  pctProp: number | undefined;
  phaseProp: string | undefined;
  detailProp: string | undefined;
  buildProp: any;
  requestProp: any;
  resultProp: any;
  variantsProp: VariantLaneProp[] | undefined;
  runningProp: boolean | undefined;
  dataIdx: DataIdx;
  poolLabelProp: string | undefined;
  cachedPool: { eligible: number | null; statted: number | null };
}): StageModel {
  const request = args.requestProp ?? null;
  const phase = String(args.phaseProp ?? '').trim() || 'Starting worker';
  const detail = String(args.detailProp ?? '');
  const pctRaw = toNumber(args.pctProp) ?? 0;
  const pct = clampNum(pctRaw, 0, 100);
  const pctDisplay = Math.round(pct);
  const isDone = isDonePhase(phase);
  const moves = normalizeMoves(request?.moves);
  const gearPolicy = normalizeGearPolicy(request);
  const specMode = request?.specMode === 'choose' ? 'choose' : 'lock';
  const locks = request?.locks && typeof request.locks === 'object' ? request.locks : {};
  // The job request carries the source build snapshot; explicit build prop is a fallback.
  const build = request?.build ?? args.buildProp ?? null;
  // Accepted state/outcome is only read from a real result on the terminal Done phase.
  const result = isDone ? (args.resultProp ?? null) : null;

  const variantsProp = args.variantsProp;
  const hasFusionVariant = Array.isArray(variantsProp) && variantsProp.length > 0
    ? variantsProp.some((v) => variantDefFor(v)?.key === 'fusion')
    : true;
  const cells = buildRibbonCells({ moves, specMode, hasFusionVariant, gearPolicy, phase });
  const activeIndex = phaseToCellIndex(cells, phase);
  const beat: BeatKind = beatKindForPhase(phase, cells);

  const sourceParty = resolvePartyFromBuild(build, args.dataIdx);
  const knownPool = { eligible: args.cachedPool.eligible, statted: args.cachedPool.statted };
  const pool = resolvePoolInfo(request, detail, args.poolLabelProp, knownPool);
  const lanes = deriveLanes({ variants: variantsProp, detail, pct, phase, isDone });
  const variantsReadout = variantReadout(lanes);

  const accepted = isDone && result ? deriveAccepted(result, args.dataIdx) : null;
  const acceptedParty = accepted?.party ?? null;
  const displayParty = acceptedParty ? acceptedParty.map((s) => cloneSlotView(s)) : sourceParty.map((s) => cloneSlotView(s));

  const desired = liveFocusDesired(beat, pct, detail, phase);
  const focus = pickFocusSlot(desired, lockKeysForBeat(beat), locks);
  let focusSlot = focus.slot;
  let focusLocked = focus.locked;
  if (beat === 'refine-gear') {
    focusLocked = !focus.locked && hasLock(locks, ['gear'], focusSlot);
  }

  const evaluated = parseEvaluated(detail);
  const traitPool = parseTraitPool(detail);
  const finalistCount = parseFinalistCount(detail) ?? accepted?.finalists ?? null;
  const specId = build?.specializationId ? String(build.specializationId) : '';
  const specRecord = specId ? args.dataIdx.specs.find((s: any) => String(s?.id) === specId) : null;
  const specLabel = specRecord?.name
    ? String(specRecord.name)
    : specId ? (nameFromId(specId) || specId) : (specMode === 'choose' ? 'Choose spec' : 'Any spec');
  const allowedSpecCount = specMode === 'choose'
    ? (Array.isArray(request?.allowedSpecIds) ? request.allowedSpecIds.length : args.dataIdx.specs.length)
    : null;
  const anointmentNames = (Array.isArray(build?.anointments) ? build.anointments : [])
    .filter(Boolean)
    .map((pid: any) => String(args.dataIdx.perkById.get(String(pid))?.name ?? nameFromId(pid)));
  const cardNames = build?.cardTargets && typeof build.cardTargets === 'object'
    ? Object.entries(build.cardTargets).filter(([, v]) => Number(v) > 0)
      .map(([id, tier]) => `${String(args.dataIdx.cardById.get(id)?.family ?? nameFromId(id))} T${tier}`)
    : [];
  const guildNames = build?.guildTargets && typeof build.guildTargets === 'object'
    ? Object.entries(build.guildTargets).filter(([, v]) => Number(v) > 0)
      .map(([id, rank]) => `${String(args.dataIdx.guildById.get(id)?.name ?? nameFromId(id))} ${rank}`)
    : [];

  const benchCtx: BenchContext = {
    beat, phase, detail, pct, moves, gearPolicy, specMode, locks, pool, sourceParty,
    focusSlot, focusLocked, finalistCount, accepted, isDone,
    requestScope: String(request?.partnerPoolScope ?? 'same'),
    build, specLabel, allowedSpecCount, anointmentNames, cardNames, guildNames,
  };
  const bench = buildBenchModel(benchCtx);

  // Corner readouts: only real evaluated builds, judged total and real outcome.
  let blText: string;
  if (isDone && accepted?.judged != null) {
    blText = `${fmtInt(accepted.judged)} BUILDS${accepted.finalists != null ? ` · ${fmtInt(accepted.finalists)} FINALISTS` : ''}`;
  } else if (evaluated != null) {
    blText = `EVALUATED ${fmtInt(evaluated)}${beat === 'traits' && traitPool != null ? ` · POOL ${fmtInt(traitPool)} TRAITS` : ''}`;
  } else if (isDone && accepted?.judged != null) {
    blText = `EVALUATED ${fmtInt(accepted.judged)}`;
  } else {
    blText = 'EVALUATED 0';
  }

  let brText: string;
  if (isDone && accepted?.outcome) {
    brText = accepted.outcome;
  } else {
    const focusObj = slotFocusReadout(beat, focusSlot, sourceParty, focusLocked, moves, pool, gearPolicy, build);
    const phaseUpper = phase.toUpperCase();
    brText = focusObj ? `${phaseUpper} · ${focusObj}` : phaseUpper;
  }

  return {
    phase,
    detail,
    pct,
    pctDisplay,
    isDone,
    beat,
    cells,
    activeIndex,
    pool,
    lanes,
    variantsReadout,
    evaluated,
    traitPool,
    finalistCount,
    focusSlot,
    focusLocked,
    sourceParty,
    displayParty,
    accepted,
    bench,
    hubCaption: HUB_CAPTIONS[beat] ?? 'SEARCHING',
    blText,
    brText,
    moves,
    gearPolicy,
    specMode,
    locks,
    request,
  };
}

/* --------------------------------------------------------------------------
   Visual sub-components
   -------------------------------------------------------------------------- */

function assetUrl(relative: string | null | undefined): string {
  if (!relative) return '';
  if (/^(?:https?:|data:|\/\/)/i.test(relative)) return relative;
  const base = (import.meta as any).env?.BASE_URL ?? './';
  const prefix = String(base).endsWith('/') ? String(base) : `${base}/`;
  return `${prefix}${relative.replace(/^\/+/, '')}`;
}

function Sprite({ creature, className = '', fallbackClass = '' }: { creature: CreatureInfo | null | undefined; className?: string; fallbackClass?: string }) {
  if (!creature) return <span className={`ols-sprite-missing ${fallbackClass}`} aria-hidden="true">—</span>;
  if (creature.sprite) {
    return (
      <img
        className={('ols-sprite-img ' + className).trim()}
        src={assetUrl(creature.sprite)}
        alt=""
        draggable={false}
        loading="lazy"
        decoding="async"
      />
    );
  }
  return (
    <span
      className={('ols-monogram ' + fallbackClass).trim()}
      style={{ '--ols-class': classTint(creature.klass) } as CSSProperties}
    >
      {creatureInitials(creature.name)}
    </span>
  );
}

function PlateWell({ plate, side = 'current' }: { plate: BenchPlate; side?: 'current' | 'candidate' }) {
  if (plate.kind === 'creature' && plate.creature) {
    // Creatures live only in the party bay; the operation bench shows a role marker
    // plus the name readout instead of repeating the creature sprite.
    return (
      <span className="ols-pan-well is-creature-marker" data-plate="creature" data-creature={plate.creature.name} data-side={side}>
        <span className="ols-glyph is-role" aria-hidden="true">{side === 'current' ? '●' : '＋'}</span>
      </span>
    );
  }
  if (plate.kind === 'relic' && plate.relic) {
    return (
      <span className="ols-pan-well is-glyph" data-plate="relic" data-relic={plate.relic.name}>
        <span className="ols-glyph is-relic" aria-hidden="true">R</span>
      </span>
    );
  }
  if (plate.kind === 'glyph') {
    return (
      <span className="ols-pan-well is-glyph" data-plate="glyph" data-tone={plate.glyphTone ?? 'neutral'}>
        <span className={`ols-glyph is-${plate.glyphTone ?? 'neutral'}`} aria-hidden="true">{plate.glyph ?? '·'}</span>
      </span>
    );
  }
  if (plate.kind === 'empty') {
    return (
      <span className="ols-pan-well is-empty" data-plate="empty">
        <span className="ols-glyph is-empty" aria-hidden="true">{plate.glyph ?? '+'}</span>
      </span>
    );
  }
  return <span className="ols-pan-well is-none" data-plate="none" aria-hidden="true" />;
}

function BenchView({
  bench, beat, tilesState,
}: {
  bench: BenchModel;
  beat: BeatKind;
  tilesState: { isDone: boolean; accepted: boolean };
}) {
  const { kind, verdict, status } = bench;
  const verdictClass = `is-${verdict.toLowerCase()}`;

  if (kind === 'status') {
    return (
      <div className={`ols-bench ols-bench-status is-${kind}`} data-bench={kind} data-verdict={verdict}>
        <div className="ols-bench-body is-status">
          <div className="ols-status-card">
            <PlateWell plate={bench.candidate} side="candidate" />
            <span className="ols-pan-text">
              <b>{bench.candidate.title}</b>
              <em>{bench.candidate.sub}</em>
            </span>
          </div>
        </div>
        <div className="ols-bench-foot">
          <span className="ols-bench-cap">{bench.caption}</span>
        </div>
      </div>
    );
  }

  if (kind === 'merge') {
    return (
      <div className={`ols-bench ols-bench-merge is-${kind}`} data-bench={kind} data-verdict={verdict}>
        <div className="ols-bench-top">
          <span className="ols-bench-label is-cur">{bench.curLabel}</span>
          <span className={`ols-verdict ${verdictClass}`}>
            {status ? <i className="ols-status">{status}</i> : null}{verdict}
          </span>
          <span className="ols-bench-label is-cand">{bench.candLabel}</span>
        </div>
        <div className="ols-bench-body is-merge">
          <span className="ols-merge-chips" aria-hidden="true">
            {VARIANT_DEFS.map((d, i) => <i key={d.key} className="ols-merge-chip" style={{ '--ols-i': i } as CSSProperties}>{d.initial}</i>)}
          </span>
          <span className="ols-merge-arrow" aria-hidden="true">→</span>
          <span className="ols-merge-out" aria-hidden="true">✓</span>
        </div>
        <div className="ols-bench-foot">
          <span className="ols-bench-cap">{bench.caption}</span>
        </div>
      </div>
    );
  }

  const counted = tilesState.accepted && bench.kind === 'result';
  return (
    <div
      className={`ols-bench ols-bench-${kind} is-${kind}${counted ? ' is-accepted' : ''}`}
      data-bench={kind}
      data-verdict={verdict}
      data-status={status}
    >
      <div className="ols-bench-top">
        <span className="ols-bench-label is-cur">{bench.curLabel}</span>
        <span className={`ols-verdict ${verdictClass}`}>
          {status ? <i className="ols-status">{status}</i> : null}{verdict}
        </span>
        <span className="ols-bench-label is-cand">{bench.candLabel}</span>
      </div>
      <div
        className={`ols-bench-body is-${kind}${kind === 'press' ? ' is-press' : ''}`}
        key={`${beat}-${bench.current.title}-${bench.candidate.title}`}
      >
        <div className={`ols-pan ols-pan-cur is-${kind}`} data-side="current">
          <PlateWell plate={bench.current} side="current" />
          <span className="ols-pan-text">
            <b>{bench.current.title}</b>
            <em>{bench.current.sub}</em>
          </span>
        </div>
        <span className={`ols-causal is-${kind}`} aria-hidden="true">
          {kind === 'press' ? (
            <svg viewBox="0 0 12 16" width="10" height="14" focusable="false">
              <path d="M2 3 L9 3 L6 8 L9 13 L2 13" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          ) : kind === 'kept' || kind === 'order' ? (
            <svg viewBox="0 0 14 14" width="11" height="11" focusable="false">
              <path d="M2 7.5 L5.5 11 L12 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          ) : kind === 'result' ? (
            <svg viewBox="0 0 14 14" width="11" height="11" focusable="false">
              <path d="M2 7.5 L5.5 11 L12 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          ) : (
            <svg viewBox="0 0 14 12" width="12" height="10" focusable="false">
              <path d="M1 6 H12 M8.5 2.5 L12 6 L8.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              {kind === 'swap' || kind === 'scan' ? <path d="M3.5 2.5 L0.5 6 L3.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.65" /> : null}
            </svg>
          )}
        </span>
        <div className={`ols-pan ols-pan-cand is-${kind}`} data-side="candidate">
          <PlateWell plate={bench.candidate} side="candidate" />
          <span className="ols-pan-text">
            <b>{bench.candidate.title}</b>
            <em>{bench.candidate.sub}</em>
          </span>
        </div>
      </div>
      <div className="ols-bench-foot">
        <span className="ols-bench-cap">{bench.caption}</span>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Phase ribbon (measured active bar, exact alignment)
   -------------------------------------------------------------------------- */

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

interface RibbonGeom {
  left: number;
  width: number;
  offset: number;
}

function PhaseRibbon({
  cells, activeIndex, phase, reduced,
}: {
  cells: RibbonCell[];
  activeIndex: number;
  phase: string;
  reduced: boolean;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const activeCellRef = useRef<HTMLSpanElement>(null);
  const [geom, setGeom] = useState<RibbonGeom | null>(null);

  const measure = useCallback(() => {
    const cell = activeCellRef.current;
    const track = trackRef.current;
    const viewport = viewportRef.current;
    if (!cell || !track) {
      setGeom((prev) => (prev == null ? prev : null));
      return;
    }
    const left = cell.offsetLeft;
    const width = cell.offsetWidth;
    let offset = 0;
    if (viewport) {
      const vw = viewport.clientWidth;
      const tw = track.scrollWidth;
      if (tw > vw + 0.5) {
        const center = left + width / 2;
        offset = Math.max(vw - tw, Math.min(0, vw / 2 - center));
      }
    }
    setGeom((prev) => (
      prev && Math.abs(prev.left - left) < 0.5 && Math.abs(prev.width - width) < 0.5 && Math.abs(prev.offset - offset) < 0.5
        ? prev
        : { left, width, offset }
    ));
  }, []);

  const cellsKey = cells.map((c) => c.key).join('|');

  useIsoLayoutEffect(() => {
    measure();
  }, [measure, activeIndex, cellsKey, phase]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      if (trackRef.current) ro.observe(trackRef.current);
      if (viewportRef.current) ro.observe(viewportRef.current);
      if (activeCellRef.current) ro.observe(activeCellRef.current);
    }
    // Fonts loading can change label widths once.
    const fonts = (document as any).fonts;
    if (fonts?.ready?.then) {
      fonts.ready.then(() => measure()).catch(() => undefined);
    }
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [measure, activeIndex, cellsKey, phase]);

  const measured = geom != null && activeIndex >= 0;
  const trackStyle: CSSProperties = geom ? { transform: `translate3d(${geom.offset}px, 0, 0)` } : {};
  const markerStyle: CSSProperties | undefined = measured && geom
    ? { transform: `translate3d(${geom.left}px, 0, 0)`, width: `${geom.width}px` }
    : undefined;

  return (
    <div
      className={`ols-ribbon${measured ? ' is-measured' : ''}${activeIndex < 0 ? ' is-idle' : ''}${reduced ? ' is-reduced' : ''}`}
      data-active-index={activeIndex}
      data-active-phase={activeIndex >= 0 ? cells[activeIndex]?.phase : ''}
    >
      <div className="ols-ribbon-viewport" ref={viewportRef}>
        <div className="ols-ribbon-track" ref={trackRef} style={trackStyle}>
          {cells.map((cell, i) => {
            const state = activeIndex < 0 ? 'upcoming' : i < activeIndex ? 'passed' : i === activeIndex ? 'active' : 'upcoming';
            const isActive = i === activeIndex;
            return (
              <span
                key={cell.key}
                ref={isActive ? activeCellRef : null}
                className={`ols-rb-cell is-${state}${cell.gated ? ' is-gated' : ''}${cell.policy ? ` is-policy-${cell.policy}` : ''}`}
                data-phase={cell.phase}
                data-cell-index={i}
                data-state={state}
                data-gated={cell.gated ? 'true' : undefined}
                data-policy={cell.policy}
              >
                {state === 'passed' ? <i className="ols-rb-tick" aria-hidden="true">✓</i> : null}
                <span className="ols-rb-label">{isActive ? cell.phase : cell.short}</span>
              </span>
            );
          })}
          {activeIndex >= 0 ? (
            <span
              className={`ols-ribbon-marker${measured ? ' is-measured' : ''}`}
              data-ribbon-bar="true"
              data-target-index={activeIndex}
              data-target-phase={cells[activeIndex]?.phase}
              style={markerStyle}
              aria-hidden="true"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Party tile grid (single home for creatures: real source party / accepted party)
   -------------------------------------------------------------------------- */

function PartyGrid({
  party, focusSlot, beat, moves, locks, accepted, focusLocked,
}: {
  party: PartySlotView[];
  focusSlot: number;
  beat: BeatKind;
  moves: Record<MoveId, boolean>;
  locks: any;
  accepted: boolean;
  focusLocked: boolean;
}) {
  const isRosterBeat = beat === 'roster' && moves.roster;
  const seatClassFor = (i: number, slot: PartySlotView): string => {
    if (accepted) return '';
    if (beat === 'pairing' && moves.fusions && slot.fusion && !hasLock(locks, ['fusion'], i)) return 'is-seating-partner';
    if (beat === 'traits' && moves.traits && (slot.artifactTrait || slot.nether.length > 0)) return 'is-seating-trait';
    if (beat === 'gems' && moves.gems && slot.gems.length > 0) return 'is-seating-gems';
    if (beat === 'artifacts' && moves.artifacts && slot.artifact) return 'is-seating-artifact';
    if (beat === 'relics' && moves.relics && slot.relic) return 'is-seating-relic';
    return '';
  };
  const tileLocked = (i: number): boolean => hasLock(locks, lockKeysForBeat(beat), i);
  const refineBeat = beat === 'refine-roster' || beat === 'refine-gear' || beat === 'refine-fusion';

  return (
    <div
      className={[
        'ols-party',
        isRosterBeat ? 'is-swapping-party' : '',
        refineBeat ? 'is-refining' : '',
        beat === 'order' && moves.order && !accepted ? 'is-order-scan' : '',
        accepted ? 'is-accepted' : '',
      ].filter(Boolean).join(' ')}
      data-beat={beat}
    >
      {Array.from({ length: 6 }, (_, i) => {
        const slot = party[i] ?? makeSlotView();
        const isFocus = i === focusSlot && !accepted;
        const locked = tileLocked(i);
        const classFor = seatClassFor(i, slot);
        const delay = `${(i % 3) * 45 + Math.floor(i / 3) * 90}ms`;
        const tileClasses = [
          'ols-tile',
          isFocus ? 'is-focus' : '',
          locked ? 'is-locked' : '',
          classFor,
          accepted ? 'is-accepted' : '',
        ].filter(Boolean).join(' ');
        return (
          <div
            key={i}
            className={tileClasses}
            data-slot={i + 1}
            data-rank={i < 3 ? '1' : '2'}
            data-has-partner={slot.fusion ? 'true' : undefined}
            data-has-artifact={slot.artifact ? 'true' : undefined}
            data-gem-count={slot.gems.length}
            data-has-relic={slot.relic ? 'true' : undefined}
            data-has-trait={slot.artifactTrait ? 'true' : undefined}
            data-locked={locked ? 'true' : undefined}
            style={{ '--ols-i': i, '--ols-delay': delay } as CSSProperties}
          >
            <span className="ols-tile-num">{i + 1}</span>
            <span className="ols-tile-sprite">
              <Sprite creature={slot.primary} />
            </span>
            {slot.fusion ? (
              <span className="ols-tile-partner" data-partner={slot.fusion.name}>
                <Sprite creature={slot.fusion} />
                <b className="ols-plus" aria-hidden="true">+</b>
              </span>
            ) : null}
            {slot.relic ? (
              <span className="ols-tile-relic" data-relic={slot.relic.name}>
                {slot.relic.icon ? (
                  <img className="ols-relic-img" src={assetUrl(slot.relic.icon)} alt="" draggable={false} loading="lazy" />
                ) : (
                  <i className="ols-relic-letter">R</i>
                )}
              </span>
            ) : null}
            <span className="ols-tile-strip">
              <i className={`ols-cell ols-cell-a${slot.artifact ? ' is-on' : ''}`} data-cell="artifact">
                {slot.artifact ? artifactAbbr(slot.artifact.typeName) : 'A'}
              </i>
              {[0, 1, 2].map((g) => (
                <i
                  key={g}
                  className={`ols-cell ols-cell-g${g < slot.gems.length ? ' is-on' : ''}`}
                  data-cell="gem"
                  data-gem={g + 1}
                  style={{ '--ols-g': g } as CSSProperties}
                />
              ))}
              <i className={`ols-cell ols-cell-t${slot.artifactTrait ? ' is-on' : ''}`} data-cell="trait">T</i>
              <i className={`ols-cell ols-cell-n${slot.nether.length > 0 ? ' is-on' : ''}`} data-cell="nether">N</i>
            </span>
          </div>
        );
      })}
      {focusLocked && !accepted ? <span className="ols-lock-tag" aria-hidden="true">LOCKED</span> : null}
    </div>
  );
}

/* --------------------------------------------------------------------------
   Hub readout
   -------------------------------------------------------------------------- */

function Hub({
  pct, pctDisplay, caption,
}: {
  pct: number;
  pctDisplay: number;
  caption: string;
}) {
  const segments = segmentsForPct(pct);
  const litTicks = Math.floor((clampNum(pct, 0, 100) / 100) * 12);
  return (
    <div className="ols-hub" data-pct={pctDisplay}>
      <svg className="ols-hub-ring" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <circle className="ols-ring-bg" cx="32" cy="32" r="29" />
        <circle
          className="ols-ring-arc"
          cx="32"
          cy="32"
          r="29"
          pathLength={100}
          strokeDasharray={`${clampNum(pct, 0, 100)} 100`}
          transform="rotate(-90 32 32)"
        />
        <circle className="ols-ring-inner" cx="32" cy="32" r="23.5" />
        <g className="ols-ring-ticks">
          {Array.from({ length: 12 }, (_, i) => (
            <line
              key={i}
              className={`ols-ring-tick${i < litTicks ? ' is-lit' : ''}`}
              x1="32"
              y1="4.5"
              x2="32"
              y2="7"
              transform={`rotate(${i * 30} 32 32)`}
            />
          ))}
        </g>
      </svg>
      <span className="ols-hub-pct">{pctDisplay}<small>%</small></span>
      <span className="ols-segs" data-segments="8" aria-hidden="true">
        {segments.map((fill, i) => (
          <i
            key={i}
            className={`ols-seg${fill >= 1 ? ' is-full' : fill > 0 ? ' is-part' : ''}`}
            data-seg={i + 1}
            data-fill={Math.round(fill * 100)}
          >
            <b style={{ width: `${Math.round(fill * 1000) / 10}%` }} />
          </i>
        ))}
      </span>
      <span className="ols-hub-cap">{caption}</span>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Hooks (reduced motion + offscreen/hidden animation pause)
   -------------------------------------------------------------------------- */

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduced(!!mq.matches);
    apply();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    if (typeof mq.addListener === 'function') {
      mq.addListener(apply);
      return () => mq.removeListener(apply);
    }
    return undefined;
  }, []);
  return reduced;
}

function useStagePaused(ref: RefObject<HTMLDivElement | null>): boolean {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const el = ref.current;
    let hidden = document.hidden;
    let inView = true;
    const apply = () => setPaused(hidden || !inView);
    const onVisibility = () => {
      hidden = document.hidden;
      apply();
    };
    document.addEventListener('visibilitychange', onVisibility);
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && el) {
      io = new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (entry) {
          inView = entry.isIntersecting;
          apply();
        }
      }, { threshold: 0.01 });
      io.observe(el);
    }
    apply();
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      io?.disconnect();
    };
  }, [ref]);
  return paused;
}

/* --------------------------------------------------------------------------
   Main component
   -------------------------------------------------------------------------- */

export function OptimizeLiveStage(props: OptimizeLiveStageProps) {
  const {
    pct, phase, detail, build, request, result, variants, running, data, poolLabel,
    reducedMotion, className = '',
  } = props;

  // Accept either the bare request/result or a job-like wrapper ({ request, result }).
  const requestInput = request?.request && !request.moves && !request.build ? request.request : request;
  const resultInput = result?.best ? result : (result?.result ?? result);

  const rootRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();
  const reduced = reducedMotion ?? prefersReduced;
  const offscreenPaused = useStagePaused(rootRef);

  // Cache real pool counts parsed from earlier progress details (details drop them later).
  const poolCacheRef = useRef<{ eligible: number | null; statted: number | null }>({ eligible: null, statted: null });
  const dataIdx = useMemoDataIndex(data);
  const model = deriveStageModel({
    pctProp: pct,
    phaseProp: phase,
    detailProp: detail,
    buildProp: build,
    requestProp: requestInput,
    resultProp: resultInput,
    variantsProp: variants,
    runningProp: running,
    dataIdx,
    poolLabelProp: poolLabel,
    cachedPool: poolCacheRef.current,
  });
  if (model.pool.detailEligible != null) poolCacheRef.current.eligible = model.pool.detailEligible;
  if (model.pool.detailStatted != null) poolCacheRef.current.statted = model.pool.detailStatted;

  const activeCell = model.activeIndex >= 0 ? model.cells[model.activeIndex] : null;
  const phaseLabel = (activeCell?.phase ?? model.phase).toUpperCase();
  const hasAcceptedParty = !!(model.isDone && model.accepted?.party);
  const tileParty = model.displayParty;
  const showResultOutcome = !!(model.isDone && model.accepted?.outcome);

  const rootStyle = { '--ols-pct': `${model.pct}%` } as CSSProperties;
  const classes = [
    'ols',
    `ols-beat-${model.beat}`,
    model.isDone ? 'is-done' : '',
    model.isDone && model.accepted ? 'is-accepted' : '',
    'is-live',
    model.bench.kind === 'press' ? 'is-fusing' : '',
    reduced ? 'is-reduced' : '',
    offscreenPaused ? 'is-paused' : '',
    !model.isDone && model.bench.status ? 'is-probing' : '',
    className,
  ].filter(Boolean).join(' ');

  const pool = model.pool;
  const poolText = [
    pool.label.toUpperCase(),
    pool.eligible != null ? `${fmtInt(pool.eligible)} ELIGIBLE` : '',
    pool.statted != null ? `${fmtInt(pool.statted)} STATTED` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="ols-shell">
      <div
        ref={rootRef}
        className={classes}
        style={rootStyle}
        aria-hidden="true"
        data-ols="live-stage"
        data-phase={model.phase}
        data-beat={model.beat}
        data-active-index={model.activeIndex}
        data-pct={model.pctDisplay}
        data-mode="live"
        data-pool-burning={pool.isBurning ? 'true' : 'false'}
        data-pool-label={pool.label}
        data-verdict={model.bench.verdict}
        data-bench={model.bench.kind}
        data-focus-slot={model.focusSlot + 1}
        data-evaluated={model.evaluated ?? ''}
        data-reduced={reduced ? 'true' : undefined}
        data-paused={offscreenPaused ? 'true' : undefined}
        data-accepted={model.isDone && model.accepted ? 'true' : undefined}
        data-running={model.isDone || model.phase === 'Queued' ? 'false' : (running === false ? 'false' : 'true')}
      >
        {/* Top rail: pool (left) · variants (right) — real readouts only */}
        <div className="ols-rail ols-rail-top">
          <span className={`ols-pool${pool.isBurning ? ' is-burning' : ''}`} data-pool={pool.isBurning ? 'burning' : 'other'}>
            {pool.isBurning ? (
              <img
                className="ols-pool-icon"
                src={assetUrl('sprites/icons/statuses/burning.png')}
                alt=""
                draggable={false}
                data-icon="burning"
              />
            ) : null}
            <span className="ols-pool-text">{poolText}</span>
          </span>
          <span className="ols-variants" data-variants-readout={model.variantsReadout}>
            <span className="ols-variants-text">{model.variantsReadout}</span>
            <span className="ols-vpins">
              {model.lanes.map((lane) => (
                <i
                  key={lane.key}
                  className={`ols-vpin is-${lane.state}${lane.lead ? ' is-lead' : ''}`}
                  data-variant={lane.key}
                  data-state={lane.state}
                  data-lead={lane.lead ? 'true' : undefined}
                >
                  {lane.initial}
                </i>
              ))}
            </span>
          </span>
        </div>

        {/* Phase Pipeline ribbon (verbatim phases; active cell + measured bar) */}
        <PhaseRibbon cells={model.cells} activeIndex={model.activeIndex} phase={model.phase} reduced={reduced} />

        {/* Four real variant lanes (B/F/R/G) */}
        <div className="ols-lanes" data-lanes="4">
          {model.lanes.map((lane) => (
            <span
              key={lane.key}
              className={`ols-lane is-${lane.state}${lane.lead ? ' is-lead' : ''}`}
              data-variant={lane.key}
              data-state={lane.state}
              data-phase={lane.phase}
              data-pct={Math.round(lane.pct)}
              data-done={lane.done ? 'true' : undefined}
            >
              <i className="ols-lane-key">{lane.initial}</i>
              <span className="ols-lane-track">
                <span className="ols-lane-fill" style={{ width: `${clampNum(lane.pct, 0, 100)}%` }} />
                <span className="ols-lane-pin" style={{ left: `${clampNum(lane.pct, 0, 100)}%` }} />
              </span>
              <span className="ols-lane-label">{shortLabelForPhase(lane.phase) || (lane.state === 'pending' ? 'queued' : '')}</span>
            </span>
          ))}
        </div>

        {/* Operation bay: party (single home for creatures) | progress hub | operation readout */}
        <div className="ols-bay" data-beat={model.beat}>
          <PartyGrid
            party={tileParty}
            focusSlot={model.focusSlot}
            beat={model.beat}
            moves={model.moves}
            locks={model.locks}
            accepted={hasAcceptedParty}
            focusLocked={model.focusLocked}
          />

          <Hub pct={model.pct} pctDisplay={model.pctDisplay} caption={model.hubCaption} />

          <BenchView
            bench={model.bench}
            beat={model.beat}
            tilesState={{ isDone: model.isDone, accepted: hasAcceptedParty }}
          />
        </div>

        {/* Bottom rail: evaluated (left) · active phase + object / real outcome on Done (right) */}
        <div className="ols-rail ols-rail-bottom">
          <span className="ols-evaluated" data-evaluated-text={model.blText}>{model.blText}</span>
          <span className={`ols-focus${showResultOutcome ? ' is-outcome' : ''}`} data-outcome={showResultOutcome ? 'true' : undefined}>
            {model.brText}
          </span>
        </div>

        {/* Screen-reader-only live summary: the visible parent already provides accessible copy,
            this keeps the hidden stage's current state inspectable for tests/devtools. */}
        <span className="ols-sr" data-phase-label={phaseLabel} data-state="live" />
      </div>
    </div>
  );
}

function useMemoDataIndex(data: any): DataIdx {
  const ref = useRef<{ data: any; idx: DataIdx } | null>(null);
  if (!ref.current || ref.current.data !== data) {
    ref.current = { data, idx: indexAppData(data) };
  }
  return ref.current.idx;
}

export default OptimizeLiveStage;
