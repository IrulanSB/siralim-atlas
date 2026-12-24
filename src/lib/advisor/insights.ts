/**
 * Pure presentation helpers for Advisor cards: turn `evidence.facts` into a small set of
 * labelled, honest metric chips/bars and pick the primary suggested action.
 * Never invents numbers — values are parsed verbatim from the facts already attached to items.
 */
import type { AdviceAction, AdviceItem } from './types';

export interface AdviceMetricChip {
  key: string;
  label: string;
  value: string;
  /** 0–100 bar when the fact is a bounded percentage. */
  pct?: number;
  tone?: 'good' | 'warn' | 'bad' | 'neutral';
}

export function parseFacts(facts: readonly string[] | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of facts ?? []) {
    if (typeof raw !== 'string') continue;
    const eq = raw.indexOf('=');
    if (eq <= 0) continue;
    const key = raw.slice(0, eq).trim();
    const value = raw.slice(eq + 1).trim();
    if (!key || !value || out.has(key)) continue;
    out.set(key, value);
  }
  return out;
}

function pctOf(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '').replace(/%/g, '').trim();
  const n = Number.parseFloat(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

const LABELS: Record<string, string> = {
  teamHpRemainingPct: 'Team HP left',
  survivabilityPct: 'Survivability',
  consistencyPct: 'Consistency',
  enemyConsistencyPct: 'Enemy consistency',
  dummyConsistencyPct: 'Dummy consistency',
  topSharePct: 'Top damage share',
  enemyHpRemainingPct: 'Enemy HP left',
  readinessPct: 'Archetype readiness',
  damageTaken: 'Damage taken',
  totalDamage: 'Total damage',
  expectedDamage: 'Expected damage',
  worstDamage: 'Worst-case damage',
  topAmount: 'Top source damage',
  deaths: 'Deaths',
  horizon: 'Horizon',
  statusApplications: 'Statuses applied',
  debuffsApplied: 'Debuffs applied',
  controlQuality: 'Control quality',
  filledSlots: 'Filled slots',
  slotsWithGroup: 'Slots with group',
  candidates: 'Theme candidates',
  equipped: 'Equipped',
  cap: 'Cap',
  instability: 'Realm Instability',
  fusionChancePct: 'Enemy fusion',
  topSource: 'Top source',
  benchmark: 'Benchmark',
  fromTier: 'From tier',
  toTier: 'To tier',
};

const PERCENT_METRICS = new Set([
  'teamHpRemainingPct', 'survivabilityPct', 'consistencyPct', 'enemyConsistencyPct', 'dummyConsistencyPct',
  'topSharePct', 'enemyHpRemainingPct', 'readinessPct',
]);

const MAX_METRICS = 4;

function toneFor(key: string, pct: number): AdviceMetricChip['tone'] {
  if (key === 'teamHpRemainingPct' || key === 'survivabilityPct') return pct < 50 ? 'bad' : pct >= 75 ? 'good' : 'warn';
  if (key.includes('Consistency')) return pct < 60 ? 'bad' : pct >= 85 ? 'good' : 'warn';
  if (key === 'topSharePct') return pct >= 65 ? 'warn' : 'good';
  if (key === 'enemyHpRemainingPct') return pct > 0 ? 'warn' : 'good';
  if (key === 'readinessPct') return pct >= 70 ? 'good' : 'warn';
  return 'neutral';
}

/** Bounded percentage metrics from an item's evidence facts (for mini bars), in fact order. */
export function adviceMetrics(item: Pick<AdviceItem, 'evidence'>): AdviceMetricChip[] {
  const facts = parseFacts(item.evidence.facts);
  const out: AdviceMetricChip[] = [];
  for (const [key, raw] of facts) {
    if (!PERCENT_METRICS.has(key)) continue;
    const pct = pctOf(raw);
    if (pct == null) continue;
    out.push({
      key,
      label: LABELS[key] ?? key,
      value: raw.includes('%') ? raw : `${raw}%`,
      pct,
      tone: toneFor(key, pct),
    });
    if (out.length >= MAX_METRICS) break;
  }
  return out;
}

/** Recognised scalar facts as concise chips (not bars). */
export function adviceFactChips(item: Pick<AdviceItem, 'evidence'>): AdviceMetricChip[] {
  const facts = parseFacts(item.evidence.facts);
  const out: AdviceMetricChip[] = [];
  for (const [key, raw] of facts) {
    if (PERCENT_METRICS.has(key)) continue;
    if (!(key in LABELS)) continue;
    if (key === 'instability') {
      // Instability has its own structured verify item title; skip duplicate chip.
      continue;
    }
    out.push({ key, label: LABELS[key], value: raw, tone: key === 'deaths' && Number(raw) > 0 ? 'bad' : 'neutral' });
    if (out.length >= 4) break;
  }
  return out;
}

/** First primary action, else first available action. */
export function advicePrimaryAction(item: Pick<AdviceItem, 'actions'>, available?: (a: AdviceAction) => boolean): AdviceAction | null {
  const list = available ? item.actions.filter(available) : item.actions;
  if (list.length === 0) return null;
  return list.find((a) => a.primary) ?? list[0];
}

export interface AdviceCoverageBar {
  exactPct: number;
  approxPct: number;
  unmodeledPct: number;
}

export function adviceCoverage(item: Pick<AdviceItem, 'evidence'>): AdviceCoverageBar | null {
  const cov = item.evidence.coverage;
  if (!cov) return null;
  const exact = Math.max(0, Math.min(100, cov.exactPct ?? 0));
  const modeled = Math.max(0, Math.min(100, cov.modeledPct ?? 0));
  const approx = Math.max(0, Math.round((modeled - exact) * 10) / 10);
  const unmodeled = Math.max(0, Math.round((100 - modeled) * 10) / 10);
  return { exactPct: exact, approxPct: approx, unmodeledPct: unmodeled };
}
