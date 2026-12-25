/**
 * Optimize page UI helpers: pure formatting, change-row parsing, dominance and
 * on-demand replay keys. No React/DOM access so everything here is unit-testable.
 */
import { FUSION_POLICIES } from '../../../lib/sim/types';
import type { FusionPolicy, SimOptions } from '../../../lib/sim/types';
import { normalizeObjectiveMode, normalizeSurvivalTurns } from '../../../lib/sim/objectives';
import type {
  OptimizerCandidateResultV2, OptimizerRequestInput, OptimizerResultV2, OptimizerScoreComponent,
  ResolvedOptimizerGearCaps,
} from '../../../lib/sim/optimizerTypes';

export interface ResultSnapshot {
  result: OptimizerResultV2;
  request: OptimizerRequestInput;
  requestKey: string;
  fusionPolicy: FusionPolicy;
  presetLabel: string;
  movesSummary: string;
  poolLabel: string;
}

/* -------------------------------------------------------------------------- */
/* Formatting                                                                  */
/* -------------------------------------------------------------------------- */

export function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function fmtPct(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function fmtScore(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** Compact elapsed label for running background jobs (e.g. "4.2s", "12s", "1m 5s"). */
export function formatJobElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0.0s';
  if (ms < 60000) {
    const sec = ms / 1000;
    return `${sec < 10 ? sec.toFixed(1) : Math.round(sec)}s`;
  }
  const totalSec = Math.round(ms / 1000);
  return `${Math.floor(totalSec / 60)}m ${totalSec % 60}s`;
}

export function fusionPolicyLabel(policy: FusionPolicy | string | null | undefined): string {
  const id = policy ?? 'prefer';
  return FUSION_POLICIES.find((p) => p.id === id)?.label ?? 'Prefer fusions';
}

export function pctDelta(a: number, b: number): string {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return '';
  const pct = ((a - b) / Math.abs(b)) * 100;
  if (Math.abs(pct) < 0.05) return '';
  if (pct >= 1000) return `\u00d7${(a / b).toLocaleString('en-US', { maximumFractionDigits: 1 })}`;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) >= 100 ? 0 : 1)}%`;
}

/** Candidates not dominated on dummy damage/TTK/Speed and enemy expected + worst-case survival/control/reliability. */
export function paretoSet(rows: OptimizerCandidateResultV2[]): Set<OptimizerCandidateResultV2> {
  const out = new Set<OptimizerCandidateResultV2>();
  for (const r of rows) {
    const dominated = rows.some((o) => {
      if (o === r) return false;
      const a = o.benchmarks;
      const b = r.benchmarks;
      let better = false;
      let worse = false;
      const cmp = (x: number, y: number) => {
        if (x > y + 1e-9) better = true;
        else if (x < y - 1e-9) worse = true;
      };
      cmp(a.dummy.metrics.expectedDamage, b.dummy.metrics.expectedDamage);
      cmp(-(a.dummy.metrics.ttkTurns ?? 999), -(b.dummy.metrics.ttkTurns ?? 999));
      cmp(a.enemy.metrics.survivabilityPct, b.enemy.metrics.survivabilityPct);
      const aw = a.enemy.metrics.worstSurvivabilityPct;
      const bw = b.enemy.metrics.worstSurvivabilityPct;
      if (aw != null && bw != null) cmp(aw, bw);
      const ad = a.enemy.metrics.worstDeaths;
      const bd = b.enemy.metrics.worstDeaths;
      if (ad != null && bd != null) cmp(-ad, -bd);
      cmp(a.enemy.metrics.controlQuality, b.enemy.metrics.controlQuality);
      cmp(a.enemy.metrics.consistencyPct, b.enemy.metrics.consistencyPct);
      cmp(a.dummy.metrics.speedScore, b.dummy.metrics.speedScore);
      return better && !worse;
    });
    if (!dominated) out.add(r);
  }
  return out;
}

export function gearPolicyNote(policy: string | null | undefined): string {
  switch (policy) {
    case 'upgrade':
      return 'Keeps existing Artifact, Nether, Spell Gem, Relic, card and Guild choices; only upgrades tiers/ranks and fills missing sub-slots.';
    case 'keep':
      return 'Never adds, replaces or upgrades items; only legality and hard-RD repairs run. Disabled moves always keep existing values.';
    case 'free':
    default:
      return 'Fills legal Artifacts, Nether, gems, Relics, cards and Guilds to the benchmark or max target, then searches enabled moves.';
  }
}

export function gearCapsSummary(caps: ResolvedOptimizerGearCaps): string {
  const parts = [
    `artifacts T${caps.maxArtifactTier}${caps.allowExtraUpgrade ? '+' : ''}`,
    `gems T${caps.maxGemTier}`,
    caps.maxRelicRank > 0 ? `relics ≤R${caps.maxRelicRank}` : 'no relics',
    caps.maxCardTier > 0 ? `cards ≤T${caps.maxCardTier}` : 'no cards',
    caps.allowNether ? 'Nether' : 'no Nether',
    caps.allowGuilds ? 'Guilds' : 'no Guilds',
    caps.allowAnointments ? 'Anointments' : 'no Anointments',
    caps.allowAscension ? 'Ascension' : 'no Ascension',
  ];
  if (caps.maxCreatureRd != null) parts.push(`creature RD ≤${caps.maxCreatureRd}`);
  if (!caps.allowExotics) parts.push('no exotics');
  return parts.join(' · ');
}

/* -------------------------------------------------------------------------- */
/* Change rows                                                                 */
/* -------------------------------------------------------------------------- */

export type ChangeArea =
  | 'party' | 'fusions' | 'spec' | 'gems' | 'nether-spells' | 'artifacts' | 'traits'
  | 'relics' | 'perks' | 'anointments' | 'cards' | 'guilds' | 'no-changes' | 'other';

export interface ChangeRow {
  area: ChangeArea;
  label: string;
  body: string;
  raw: string;
}

export const CHANGE_PREVIEW_ROWS = 4;

interface PrefixDef {
  area: Exclude<ChangeArea, 'other' | 'no-changes' | 'anointments' | 'guilds'>;
  label: string;
  re: RegExp;
}

const CHANGE_PREFIXES: readonly PrefixDef[] = [
  { area: 'party', label: 'Party order', re: /^Party:\s*/i },
  { area: 'fusions', label: 'Fusions', re: /^Fusions:\s*/i },
  { area: 'spec', label: 'Specialization', re: /^Specialization:\s*/i },
  { area: 'gems', label: 'Spell Gems', re: /^Spell Gems:\s*/i },
  { area: 'nether-spells', label: 'Nether spells', re: /^Nether spells:\s*/i },
  { area: 'artifacts', label: 'Artifacts', re: /^Artifacts:\s*/i },
  { area: 'traits', label: 'Trait placement', re: /^Trait placement:\s*/i },
  { area: 'relics', label: 'Relics', re: /^Relics:\s*/i },
  { area: 'perks', label: 'Perks', re: /^Perks:\s*/i },
  { area: 'cards', label: 'Cards', re: /^Cards:\s*/i },
];

/**
 * Parse optimizer `changes` strings (e.g. "Party: A, B", "Perks: X R2 · Anointments: Y")
 * into compact labeled rows. Drops blank/empty-Fusions lines; splits the combined
 * Perks/Anointments and Cards/Guilds lines into separate rows.
 */
export function parseChangeRows(changes: readonly string[]): ChangeRow[] {
  const out: ChangeRow[] = [];
  for (const input of changes) {
    const raw = String(input ?? '').trim();
    if (!raw) continue;
    if (/^Fusions:\s*$/i.test(raw)) continue;
    if (/^No changes\b/i.test(raw)) {
      const body = raw.replace(/^No changes\b[\s—–-]*/i, '').trim();
      out.push({
        area: 'no-changes',
        label: 'No changes',
        body: body || 'Current build already scored best under these settings.',
        raw,
      });
      continue;
    }
    const def = CHANGE_PREFIXES.find((p) => p.re.test(raw));
    if (!def) {
      const colon = raw.indexOf(':');
      if (colon > 0 && colon <= 40) {
        const rawLabel = raw.slice(0, colon).trim();
        const body = raw.slice(colon + 1).trim();
        out.push({
          area: 'other',
          label: rawLabel ? rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1) : 'Change',
          body: body || raw,
          raw,
        });
      } else {
        out.push({ area: 'other', label: 'Change', body: raw, raw });
      }
      continue;
    }
    const body = raw.replace(def.re, '').trim();
    if (def.area === 'perks') {
      const split = body.match(/^(.*?)(?:\s*·\s*Anointments:\s*(.*))?$/i);
      const perksBody = (split?.[1] ?? body).trim();
      const anointments = split?.[2]?.trim();
      out.push({ area: 'perks', label: 'Perks', body: perksBody || body, raw });
      if (anointments !== undefined) {
        out.push({ area: 'anointments', label: 'Anointments', body: anointments || 'none', raw });
      }
      continue;
    }
    if (def.area === 'cards') {
      const split = body.match(/^(.*?)(?:\s*·\s*Guilds:\s*(.*))?$/i);
      const cardsBody = (split?.[1] ?? body).trim();
      const guilds = split?.[2]?.trim();
      out.push({ area: 'cards', label: 'Cards', body: cardsBody || body, raw });
      if (guilds !== undefined) {
        out.push({ area: 'guilds', label: 'Guilds', body: guilds || 'none', raw });
      }
      continue;
    }
    out.push({ area: def.area, label: def.label, body: body || raw, raw });
  }
  return out;
}

/** One-line change summary used on alternative cards. */
export function conciseChangeLine(changes: string[]): string {
  const clean = changes
    .map((c) => c.trim())
    .filter((c) => c.length > 0 && !/^Fusions:\s*$/i.test(c));
  if (clean.length === 0 || clean.every((c) => /^No changes\b/i.test(c))) {
    return 'No changes — current build already best';
  }
  const pick = clean.find((c) => /^Specialization:/i.test(c))
    ?? clean.find((c) => /^Party:/i.test(c))
    ?? clean[0];
  const colon = pick.indexOf(':');
  const head = colon >= 0 ? pick.slice(0, colon).trim() : 'Change';
  let body = colon >= 0 ? pick.slice(colon + 1).trim() : pick;
  if (/^No changes\b/i.test(head)) return 'No changes — current build already best';
  if (body.includes(',')) {
    const parts = body.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 3) body = `${parts.slice(0, 3).join(', ')} +${parts.length - 3} more`;
  }
  if (body.length > 70) body = `${body.slice(0, 68).trimEnd()}…`;
  const otherAreas = clean.length - 1;
  return `${head}: ${body}${otherAreas > 0 ? ` · +${otherAreas} more area${otherAreas === 1 ? '' : 's'}` : ''}`;
}

/** Share (0–100) of the snapshot's scoring weight allocated to one benchmark. */
export function benchmarkWeightShare(
  breakdown: readonly Pick<OptimizerScoreComponent, 'benchmark' | 'weight'>[] | null | undefined,
  benchmark: 'dummy' | 'enemy',
): number {
  if (!breakdown || breakdown.length === 0) return 0;
  let total = 0;
  let part = 0;
  for (const component of breakdown) {
    const weight = Number.isFinite(component.weight) ? Math.max(0, component.weight) : 0;
    total += weight;
    if (component.benchmark === benchmark) part += weight;
  }
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (part / total) * 100));
}

/* -------------------------------------------------------------------------- */
/* On-demand replay                                                            */
/* -------------------------------------------------------------------------- */

export type ReplayBenchmark = 'dummy' | 'enemy';

export interface ReplayBenchmarkSpec {
  benchmark: ReplayBenchmark;
  /** Dialog title. */
  title: string;
  /** Benchmark label shown in the replay header and used as a scenario label. */
  scenarioLabel: string;
  /** Accessible label for the tile's "Replay sim" button. */
  buttonAriaLabel: string;
}

export function replayBenchmarkSpec(benchmark: ReplayBenchmark): ReplayBenchmarkSpec {
  return benchmark === 'dummy'
    ? {
        benchmark,
        title: 'Battle replay — Training Dummy',
        scenarioLabel: 'Training Dummy benchmark',
        buttonAriaLabel: 'Replay Training Dummy simulation',
      }
    : {
        benchmark,
        title: 'Battle replay — Enemy attack',
        scenarioLabel: 'Enemy attack benchmark',
        buttonAriaLabel: 'Replay enemy attack simulation',
      };
}

/** Clone SimOptions for a full (trace-capturing) on-demand replay: never lightweight. */
export function replayOptionsFor(options: SimOptions): SimOptions {
  const copy = JSON.parse(JSON.stringify(options)) as SimOptions;
  delete copy.lightweight;
  return copy;
}

/** Stable key over the simulation fields that affect replay output (ignores `lightweight`). */
export function replayOptionsKey(options: SimOptions): string {
  return JSON.stringify({
    level: options.level,
    horizon: options.horizon,
    scenario: options.scenario,
    scenarioId: options.scenarioId ?? null,
    gearMode: options.gearMode,
    baseline: {
      guildBonuses: !!options.baseline?.guildBonuses,
      mastery: !!options.baseline?.mastery,
      knowledge: !!options.baseline?.knowledge,
      personality: !!options.baseline?.personality,
    },
    dummy: { hp: options.dummy?.hp ?? null, defense: options.dummy?.defense ?? null },
    realmDepth: options.realmDepth,
    enemyLevel: options.enemyLevel ?? null,
    encounter: options.encounter ?? null,
    difficulty: options.difficulty ?? 0,
    instability: options.instability ?? 0,
    objective: normalizeObjectiveMode(options.objective),
    survivalTurns: normalizeSurvivalTurns(options.survivalTurns),
  });
}

/** Cache key for a full replay: candidate signature + benchmark + benchmark options. */
export function replayCacheKey(
  signature: string,
  benchmark: ReplayBenchmark,
  options: SimOptions | null | undefined,
): string {
  if (!options) return `${benchmark}|${signature}|missing-options`;
  return `${benchmark}|${signature}|${replayOptionsKey(options)}`;
}
