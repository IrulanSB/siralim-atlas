import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, BarChart3, CheckCircle2, FileText, FlaskConical, Info, Scale, ShieldAlert, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild } from '../../lib/store';
import { validateBuild } from '../../lib/build';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { buildTeamProfile } from '../../lib/advisor/profile';
import { measuredAdvice } from '../../lib/advisor/measured';
import { ADVISOR_LOW_COVERAGE_PCT } from '../../lib/advisor/rules';
import { loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { buildComparePath } from '../../lib/compareShare';
import {
  COMPARE_SCENARIO_SET_VERSION, classifyCurrentScenario, type CompareScenarioPickSpec,
} from '../../lib/sim/compareScenarios';
import type { CombatantSummary, CoverageSummary, PerTurnMetrics, ResolvedScenario, SimMetrics, SimOptions } from '../../lib/sim/types';
import type { ScenarioDef } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { ScenarioSummaryButton, resolvedScenarioDef } from './ScenarioPicker';
import { EmptyState } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import '../sim/sim.css';
import './numbers.css';

const NOTICE_VISIBLE_MS = 6000;

type EnemyCombatantRuntime = CombatantSummary & {
  wave?: number;
  uid?: string;
  level?: number;
  isBoss?: boolean;
  isProxy?: boolean;
};

interface EnemyRow {
  key: string;
  wave: number | null;
  slot: number | null;
  name: string;
  klass: string;
  level: number | null;
  traits: string[];
  gems: string[];
  hpRemaining: number;
  maxHp: number;
  hpPct: number;
  tags: string[];
}

function readRouteNotice(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const notice = (state as { notice?: unknown }).notice;
  return typeof notice === 'string' && notice.trim() ? notice.trim() : null;
}

function parseEnemyPos(c: EnemyCombatantRuntime): { wave: number | null; slot: number | null } {
  let wave = typeof c.wave === 'number' && Number.isFinite(c.wave) ? c.wave : null;
  let slot = typeof c.slot === 'number' && Number.isFinite(c.slot) ? c.slot : null;
  if (c.uid) {
    const m = /^enemy:w(\d+):s(\d+):/.exec(c.uid);
    if (m) {
      if (wave == null) wave = Number(m[1]);
      if (slot == null) slot = Number(m[2]);
    } else if (/^enemy:legacy:/.test(c.uid) && wave == null) {
      wave = 0;
    }
  }
  return { wave, slot };
}

function mergeScenarioWarnings(resolved: ResolvedScenario, assumptions: string[]): ResolvedScenario {
  const extra = assumptions
    .filter((line) => line.startsWith('Warning: '))
    .map((line) => line.slice('Warning: '.length).trim())
    .filter(Boolean);
  if (extra.length === 0) return resolved;
  const warnings = [...resolved.warnings];
  const seen = new Set(warnings.map((w) => w.toLowerCase()));
  for (const warning of extra) {
    const key = warning.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      warnings.push(warning);
    }
  }
  return { ...resolved, warnings };
}

function waveNumbersForTurns(
  perTurn: PerTurnMetrics[],
  combatants: CombatantSummary[],
  wavesTotal: number,
): (number | null)[] {
  if (perTurn.length === 0) return [];
  if (wavesTotal <= 1) return perTurn.map(() => (wavesTotal === 1 ? 1 : null));
  const waveHp: number[] = Array.from({ length: wavesTotal }, () => 0);
  for (const c of combatants) {
    if (c.side !== 'enemy') continue;
    const pos = parseEnemyPos(c as EnemyCombatantRuntime);
    const w = pos.wave ?? 0;
    if (w >= 0 && w < waveHp.length) waveHp[w] += Math.max(0, c.maxHp);
  }
  const total = waveHp.reduce((sum, hp) => sum + hp, 0);
  if (total <= 0 || waveHp.some((hp) => hp <= 0)) return perTurn.map(() => null);
  const cumulative: number[] = [];
  let acc = 0;
  for (const hp of waveHp) {
    acc += hp;
    cumulative.push(acc);
  }
  // enemyHpRemainingPct is rounded to 0.1%; allow a small tolerance around wave boundaries.
  const eps = total * 0.0015;
  let prevSpent = 0;
  return perTurn.map((pt, i) => {
    const frac = Math.max(0, Math.min(100, pt.enemyHpRemainingPct)) / 100;
    const spent = (1 - frac) * total;
    let wave = 1;
    while (wave < wavesTotal && spent > cumulative[wave - 1] + eps) wave += 1;
    if (wave < wavesTotal && spent <= cumulative[wave - 1] + eps && prevSpent >= cumulative[wave - 1] - eps && i > 0) {
      wave += 1;
    }
    prevSpent = spent;
    return wave;
  });
}

function enemyTagTone(tag: string): 'neutral' | 'warn' | 'bad' | 'info' {
  if (/proxy|synthetic/i.test(tag)) return 'warn';
  if (/boss/i.test(tag)) return 'bad';
  if (/dummy/i.test(tag)) return 'neutral';
  return 'info';
}

interface CoverageTierInfo {
  exact: number;
  approx: number;
  unmodeled: number;
  total: number;
  exactPct: number;
  approxPct: number;
  unmodeledPct: number;
  modeledPct: number;
}

function coverageTierInfo(coverage: CoverageSummary): CoverageTierInfo {
  const exact = coverage.clauses?.exact ?? coverage.exact ?? coverage.tierCounts?.exact ?? 0;
  const approx = coverage.clauses?.approx ?? coverage.approx ?? coverage.tierCounts?.approx ?? 0;
  const unmodeled = coverage.clauses?.unmodeled ?? coverage.unmodeled ?? coverage.tierCounts?.unmodeled
    ?? Math.max(0, coverage.total - coverage.modeled);
  const total = exact + approx + unmodeled;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);
  return {
    exact,
    approx,
    unmodeled,
    total,
    exactPct: pct(exact),
    approxPct: pct(approx),
    unmodeledPct: pct(unmodeled),
    modeledPct: pct(exact + approx),
  };
}

interface CoverageUnmodeledRow {
  name: string;
  slotLabel?: string;
  parts: string[];
  assumptions: string[];
}

interface CoverageApproxRow {
  name: string;
  slotLabel?: string;
  clauses: string[];
  assumptions: string[];
}

interface CoverageDetails {
  unmodeled: CoverageUnmodeledRow[];
  approx: CoverageApproxRow[];
  assumptions: string[];
}

function coverageEntryDetails(coverage: CoverageSummary): CoverageDetails {
  const unmodeled: CoverageUnmodeledRow[] = [];
  const approx: CoverageApproxRow[] = [];
  const allAssumptions = new Set<string>();
  for (const entry of coverage.entries) {
    const assumptions = new Set<string>();
    for (const id of entry.assumptionIds ?? []) {
      assumptions.add(id);
      allAssumptions.add(id);
    }
    const parts: string[] = [];
    const approxClauses: string[] = [];
    for (const clause of entry.clauses ?? []) {
      for (const id of clause.assumptionIds ?? []) {
        assumptions.add(id);
        allAssumptions.add(id);
      }
      if (clause.tier === 'unmodeled') {
        const reason = clause.unmodeledReason ?? 'unmodeled';
        parts.push(clause.text ? `${reason}: ${clause.text}` : reason);
      } else if (clause.tier === 'approx') {
        const text = clause.text?.trim() || clause.actionTypes.join('/') || 'approx clause';
        const ids = clause.assumptionIds?.length ? ` [${clause.assumptionIds.join(', ')}]` : '';
        approxClauses.push(`${text}${ids}`);
      }
    }
    for (const part of entry.unmodeledParts ?? []) {
      if (!parts.includes(part)) parts.push(part);
    }
    if (!entry.modeled && parts.length === 0) {
      const reason = entry.ignored?.trim();
      parts.push(reason || 'Not modeled by the engine.');
    }
    if (parts.length > 0) {
      unmodeled.push({
        name: entry.name,
        ...(entry.slotLabel ? { slotLabel: entry.slotLabel } : {}),
        parts: [...new Set(parts)],
        assumptions: [...assumptions],
      });
    }
    if (approxClauses.length > 0) {
      approx.push({
        name: entry.name,
        ...(entry.slotLabel ? { slotLabel: entry.slotLabel } : {}),
        clauses: [...new Set(approxClauses)],
        assumptions: [...assumptions],
      });
    }
  }
  return { unmodeled, approx, assumptions: [...allAssumptions].sort() };
}

function CoverageTierStats({ coverage }: { coverage: CoverageSummary }) {
  const tiers = coverageTierInfo(coverage);
  return (
    <div className="numbers-cov-tiers" role="list" aria-label="Coverage tiers">
      <div className="numbers-cov-tier is-exact" role="listitem">
        <span className="numbers-cov-tier-label">Exact</span>
        <strong>{formatNumber(tiers.exact)}</strong>
        <span className="numbers-cov-tier-sub">{tiers.exactPct}% of clauses</span>
      </div>
      <div className="numbers-cov-tier is-approx" role="listitem">
        <span className="numbers-cov-tier-label">Approx</span>
        <strong>{formatNumber(tiers.approx)}</strong>
        <span className="numbers-cov-tier-sub">{tiers.approxPct}% of clauses</span>
      </div>
      <div className="numbers-cov-tier is-unmodeled" role="listitem">
        <span className="numbers-cov-tier-label">Unmodeled</span>
        <strong>{formatNumber(tiers.unmodeled)}</strong>
        <span className="numbers-cov-tier-sub">{tiers.unmodeledPct}% of clauses</span>
      </div>
    </div>
  );
}

function CoverageDetailLists({ coverage, scope }: { coverage: CoverageSummary; scope?: 'enemy' }) {
  const details = coverageEntryDetails(coverage);
  const modeledEntries = coverage.entries.filter((entry) => entry.modeled);
  const enemy = scope === 'enemy';
  return (
    <>
      <CoverageTierStats coverage={coverage} />
      <p className="numbers-cov-legend">
        Exact = executed from documented text; Approx = executed using named assumptions; Unmodeled = documented but not simulated.
        Coverage is diagnostic only; it does not affect damage or scores.
      </p>
      <div className="sim-coverage-grid numbers-cov-grid">
        <div>
          <h3>{enemy ? 'Unmodeled enemy parts & reasons' : 'Unmodeled parts & reasons'} ({details.unmodeled.length})</h3>
          {details.unmodeled.length === 0 ? (
            <p className="sim-muted"><CheckCircle2 size={12} aria-hidden="true" /> No unmodeled parts recorded.</p>
          ) : (
            <ul className="sim-cov-list">
              {details.unmodeled.map((entry, i) => (
                <li key={`${entry.name}-${i}`}>
                  <strong>{entry.slotLabel ? `${entry.slotLabel} · ` : ''}{entry.name}</strong>
                  {entry.parts.length > 0 && <> — {entry.parts.join(' · ')}</>}
                  {entry.assumptions.length > 0 && (
                    <span className="numbers-cov-assumptions">Assumptions: {entry.assumptions.join(', ')}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3>{enemy ? 'Modeled enemy traits, gems & mechanics' : 'Modeled rules in this build'} ({modeledEntries.length})</h3>
          {modeledEntries.length === 0 ? (
            <p className="sim-muted">No modeled {enemy ? 'enemy effects' : 'effects'} were recorded for this run.</p>
          ) : (
            <ul className="sim-cov-list">
              {modeledEntries.map((entry, i) => (
                <li key={`${entry.slotLabel ?? ''}-${entry.name}-${i}`}>
                  <strong>{entry.slotLabel ? `${entry.slotLabel} · ` : ''}{entry.name}</strong>
                  {entry.rules.length > 0 ? ` — ${entry.rules.join('; ')}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3>{enemy ? 'Approx enemy clauses & assumptions' : 'Approx clauses & assumptions'} ({details.approx.length})</h3>
          {details.approx.length === 0 ? (
            <p className="sim-muted">No approx clauses in {enemy ? 'enemy effects' : 'this build'}.</p>
          ) : (
            <ul className="sim-cov-list">
              {details.approx.map((entry, i) => (
                <li key={`${entry.name}-${i}`}>
                  <strong>{entry.slotLabel ? `${entry.slotLabel} · ` : ''}{entry.name}</strong>
                  {entry.clauses.map((clause, ci) => <span className="numbers-cov-approx" key={ci}>{clause}</span>)}
                </li>
              ))}
            </ul>
          )}
          <h3>Assumption ids ({details.assumptions.length})</h3>
          {details.assumptions.length === 0 ? (
            <p className="sim-muted">No assumption ids recorded.</p>
          ) : (
            <p className="numbers-cov-assumption-ids">
              {details.assumptions.map((id) => <code key={id}>{id}</code>)}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

function StatTile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'warn' }) {
  return (
    <div className={`sim-stat${tone ? ` is-${tone}` : ''}`} title={hint}>
      <span className="label" title={label}>{label}</span>
      <span className="value">{value}</span>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function NumbersPage() {
  const { id } = useParams<{ id: string }>();
  const { data, index } = useAppData();
  const build = useBuild(id);
  const location = useLocation();
  const navigate = useNavigate();
  const [options, setOptions] = useState<SimOptions>(() => loadSimOptions());
  const [notice, setNotice] = useState<string | null>(() => readRouteNotice(location.state));
  const enemyCoverageRef = useRef<HTMLDetailsElement>(null);
  const coverageRef = useRef<HTMLDetailsElement>(null);
  // Compact density: settings start collapsed on every width; the context line carries the summary.
  const [settingsOpen, setSettingsOpen] = useState(false);

  const setSim = (next: SimOptions) => { setOptions(next); saveSimOptions(next); };

  // Save-from-Optimize notice: show it, then replace history state so refresh doesn't repeat it.
  useEffect(() => {
    const routeNotice = readRouteNotice(location.state);
    if (!routeNotice) return;
    setNotice(routeNotice);
    navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
  }, [location.state, location.pathname, location.search, location.hash, navigate]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), NOTICE_VISIBLE_MS);
    return () => window.clearTimeout(t);
  }, [notice]);

  const result = useMemo(() => {
    if (!build) return null;
    return evaluateBuild(build, data, index, options, 'numbers');
  }, [build, data, index, options]);

  const resolvedRaw = useMemo(() => resolveSimScenario(options, data, index), [options, data, index]);
  const e: SimMetrics | undefined = result?.expected;
  // Engine results carry waves/clearTurns only for actual clear encounters; derive fallback otherwise.
  const actualClear = !!e && (e.waves != null || e.clearTurns != null);
  const resolved = useMemo<ResolvedScenario>(() => {
    if (resolvedRaw.objective === 'clear' && e && !actualClear) {
      return { ...resolvedRaw, kind: 'fallback-dummy', objective: 'dummy' };
    }
    return resolvedRaw;
  }, [resolvedRaw, e, actualClear]);
  const displayResolved = useMemo(() => {
    const merged = mergeScenarioWarnings(resolved, result?.assumptions ?? []);
    if (resolved.kind === 'fallback-dummy' && merged.warnings.length === 0) {
      return { ...merged, warnings: ['No simulatable enemies could be derived; using the training dummy instead.'] };
    }
    return merged;
  }, [resolved, result]);
  const summary = useMemo(() => describeScenario(displayResolved), [displayResolved]);
  const planIssues = useMemo(
    () => (build ? validateBuild(build, data, index) : []),
    [build, data, index],
  );
  const advisorProfile = useMemo(
    () => (build ? buildTeamProfile(build, data, index) : null),
    [build, data, index],
  );
  const advisorMeasured = useMemo(() => {
    if (!build || !result) return [];
    return measuredAdvice(result, options, build, advisorProfile, {
      limit: 3,
      benchmarkName: summary.label,
      settingsLabel: `${summary.detail} · Ally Lv ${formatNumber(displayResolved.allyLevel)} · ${options.horizon} turn${options.horizon === 1 ? '' : 's'} · ${options.gearMode === 'max' ? 'max gear' : 'benchmark gear'}`,
      ...(advisorProfile ? { buildFingerprint: advisorProfile.fingerprint } : {}),
    });
  }, [build, result, options, advisorProfile, summary.label, summary.detail, displayResolved.allyLevel]);

  const enemyRows = useMemo<EnemyRow[]>(() => {
    if (!e) return [];
    const enemies = e.combatants.filter((c) => c.side === 'enemy') as EnemyCombatantRuntime[];
    const isDummyLike = displayResolved.kind === 'dummy' || displayResolved.kind === 'fallback-dummy';
    const isLegacy = !!displayResolved.legacyPreset;
    return enemies.map((c, idx) => {
      const pos = parseEnemyPos(c);
      const spec = !isDummyLike && !isLegacy && pos.wave != null && pos.slot != null
        ? displayResolved.waves?.[pos.wave]?.[pos.slot]
        : undefined;
      const tags: string[] = [];
      if (isDummyLike) tags.push('Training dummy');
      else if (c.isProxy === true || !!spec?.proxyStats) tags.push('Proxy stats');
      if (!isDummyLike && (c.isBoss === true || spec?.isBoss === true)) tags.push('Boss');
      if (isLegacy) tags.push(displayResolved.legacyPreset === 'boss' ? 'Synthetic boss' : 'Synthetic enemy');
      const runtimeLevel = typeof c.level === 'number' && Number.isFinite(c.level) ? c.level : null;
      const specLevel = spec?.level != null && Number.isFinite(Number(spec.level)) ? Number(spec.level) : null;
      const level = runtimeLevel ?? specLevel ?? displayResolved.enemyLevel;
      const fallbackTraits = (spec?.traitIds ?? [])
        .map((tid) => index.traitById.get(tid)?.name ?? tid)
        .filter(Boolean);
      const traits = c.traits?.length ? c.traits : fallbackTraits;
      const specGems = (spec?.gems ?? []).map((g) => ({
        name: index.spellById.get(g.spellId)?.name ?? g.spellId,
        tier: g.tier,
      }));
      const gemNames = c.spellGems?.length ? c.spellGems : specGems.map((g) => g.name);
      const gems = gemNames.map((name) => {
        const hit = specGems.find((g) => g.name === name);
        return hit ? `${name} (T${hit.tier})` : name;
      });
      const maxHp = Math.max(0, c.maxHp ?? 0);
      const hpRemaining = Math.max(0, c.hpRemaining ?? 0);
      const hpPct = maxHp > 0 ? Math.round((hpRemaining / maxHp) * 1000) / 10 : 0;
      return {
        key: c.uid ?? `enemy-${idx}-${c.name}`,
        wave: isDummyLike ? null : pos.wave,
        slot: pos.slot,
        name: c.name || 'Enemy',
        klass: c.klass || '—',
        level,
        traits,
        gems,
        hpRemaining,
        maxHp,
        hpPct,
        tags,
      };
    });
  }, [e, displayResolved, index]);

  const isClear = actualClear;
  const wavesTotal = isClear && e
    ? (e.waves ?? (resolved.legacyPreset ? 1 : Math.max(1, resolved.waves.length || 1)))
    : 0;
  const wavesCleared = isClear && e
    ? (e.wavesCleared ?? (e.clearTurns != null ? wavesTotal : 0))
    : 0;
  const clearTurns = e ? (e.clearTurns ?? e.ttkTurns) : null;
  const encounterHp = e ? (e.encounterHp ?? e.targetHp) : 0;
  const turnsUsed = e
    ? (isClear ? (clearTurns ?? Math.max(1, e.perTurn.length || options.horizon)) : options.horizon)
    : options.horizon;
  const waveTurnNumbers = useMemo(
    () => (e && isClear && wavesTotal > 1 ? waveNumbersForTurns(e.perTurn, e.combatants, wavesTotal) : []),
    [e, isClear, wavesTotal],
  );

  const enemyCoverage = result?.enemyCoverage;
  const showEnemyCoverage = !!enemyCoverage && (isClear || enemyCoverage.total > 0);
  const enemyStatsNote = useMemo(() => {
    if (!e || enemyRows.length === 0) return null;
    const def: ScenarioDef | null = resolvedScenarioDef(displayResolved);
    if (displayResolved.kind === 'dummy') return 'Training dummy has no enemy turns, traits or spell gems.';
    if (displayResolved.kind === 'fallback-dummy') {
      if (def?.category === 'falsegod' && (def.parts?.length || def.bodyPartCount != null)) {
        const count = def.bodyPartCount ?? def.parts?.length ?? 0;
        return `Profile only (${count} documented parts): parts, mechanics and strategy are reference notes, not simulated waves.`;
      }
      if (def?.category === 'nether') {
        return `Profile only${def.traitName ? ` (${def.traitName})` : ''}: class/race, trait tiers and strategy are reference notes, not simulated waves.`;
      }
      if (def?.category === 'story') {
        return 'Profile only: documented story mechanics are reference notes, not simulated waves.';
      }
      const prefix = displayResolved.profileOnly ? 'Profile-only scenario — no documented enemy stats. ' : '';
      return `${prefix}${displayResolved.warnings[0] ?? 'Scenario fell back to the training dummy.'}`;
    }
    if (displayResolved.category === 'gate') {
      const bits: string[] = ['Gate of the Gods: Ally Lv 100 and Difficulty 1–10 enemy levels'];
      if (def?.avatarBacked) {
        const avatar = def.avatarName ? ` (${def.avatarName}${def.avatarClass ? ` · ${def.avatarClass}` : ''})` : '';
        bits.push(`Avatar-backed god template${avatar}`);
      }
      if (def?.companionPoolSize != null) bits.push(`companions sampled from a ${def.companionPoolSize}-creature pool`);
      if (def?.gateModifiers?.indirectDamageReductionPct != null) {
        bits.push(`${def.gateModifiers.indirectDamageReductionPct}% indirect DR applied to all enemies`);
      }
      if (def?.traitName) bits.push(`challenge trait ${def.traitName} modeled on the Gate god proxy`);
      return `${bits.join(' · ')} · enemy numbers are approximations.`;
    }
    if (displayResolved.statsPolicy === 'proxy') return 'Proxy enemy stats — enemy numbers are approximations, not documented wiki creature stats.';
    if (displayResolved.statsPolicy === 'mixed') return 'Mixed stats — enemies tagged Proxy stats are approximations.';
    if (displayResolved.legacyPreset === 'realm') return 'Legacy realm preset: six synthetic enemies at the averaged benchmark stat line (not real creature kits).';
    if (displayResolved.legacyPreset === 'boss') return 'Legacy boss preset: one synthetic benchmark boss with elevated stats (not a real creature kit).';
    return null;
  }, [displayResolved, enemyRows.length, e]);

  if (!build) {
    return (
      <div className="sim-page">
        <EmptyState icon={<BarChart3 size={20} />} title="Build not found" action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Back to Saved builds</Link>}>
          This build isn’t in Saved builds. It may have been removed, or saved on another device.
        </EmptyState>
      </div>
    );
  }

  const hasCreatures = build.party.some((s) => s.creatureId);
  const maxTurnDamage = e ? Math.max(1, ...e.damagePerTurn) : 1;
  const enemyWord = (n: number) => `enem${n === 1 ? 'y' : 'ies'}`;
  const waveWord = (n: number) => `wave${n === 1 ? '' : 's'}`;
  const planErrors = planIssues.filter((issue) => issue.severity === 'error');
  const planWarnings = planIssues.filter((issue) => issue.severity === 'warning');
  const scenarioWarnings = displayResolved.warnings ?? [];
  const scenarioUnmodeled = displayResolved.unmodeled ?? [];
  const coverageTiers = result ? coverageTierInfo(result.coverage) : null;
  const enemyCoverageTiers = enemyCoverage ? coverageTierInfo(enemyCoverage) : null;
  const formulaAssumptions = result
    ? result.assumptions.filter((line) => !/^Warning: |^Unmodeled: /.test(line))
    : [];
  const jumpToEnemyCoverage = () => {
    const el = enemyCoverageRef.current;
    if (!el) return;
    el.open = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const jumpToCoverage = () => {
    const el = coverageRef.current;
    if (!el) return;
    el.open = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const measuredStrip = advisorMeasured.slice(0, 3);
  const lowCoverage = !!coverageTiers && (coverageTiers.modeledPct < ADVISOR_LOW_COVERAGE_PCT || coverageTiers.unmodeled > 0);

  // "Compare in this scenario" handoff: current options + explicit scenario set (current first,
  // then Dummy and Enemy attack; current is omitted when it is the dummy or not simulatable).
  const currentCompareClass = classifyCurrentScenario(options, data, index);
  const compareScenarioPicks: CompareScenarioPickSpec[] = [];
  const compareScenarioIdentities = new Set<string>();
  if (currentCompareClass.simulatable) {
    compareScenarioPicks.push({ kind: 'current' });
    if (currentCompareClass.identity) compareScenarioIdentities.add(currentCompareClass.identity);
  }
  if (!compareScenarioIdentities.has('dummy')) {
    compareScenarioPicks.push({ kind: 'dummy' });
    compareScenarioIdentities.add('dummy');
  }
  if (!compareScenarioIdentities.has('enemy-attack')) {
    compareScenarioPicks.push({ kind: 'enemy-attack' });
    compareScenarioIdentities.add('enemy-attack');
  }
  const compareInScenarioPath = buildComparePath([], {
    route: `/build/${build.id}/compare`,
    settings: options,
    scenarioSet: {
      version: COMPARE_SCENARIO_SET_VERSION,
      mode: 'custom',
      picks: compareScenarioPicks,
      gateDifficulty: 1,
    },
  });

  return (
    <div className="numbers-page">
      <BuildWorkspaceNav build={build} />
      <div className="sim-page">
        <div className="numbers-settings-details">
          <div className={`numbers-context${displayResolved.kind === 'fallback-dummy' ? ' is-warn' : ''}`}>
            <div className="numbers-scenario-strip" aria-label="Resolved scenario">
              <ScenarioSummaryButton
                options={options}
                onChange={setSim}
                variant="field"
                className="numbers-context-trigger"
              />
            </div>
            <div className="numbers-context-meta">
              <span>{options.horizon} turn{options.horizon === 1 ? '' : 's'}</span>
              <span>{options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'}</span>
            </div>
            <button
              type="button"
              className="numbers-settings-summary"
              aria-expanded={settingsOpen}
              aria-controls="numbers-settings-body"
              aria-label="Simulation settings"
              title="Simulation settings"
              onClick={() => setSettingsOpen((open) => !open)}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              <span className="numbers-settings-summary-title">Settings</span>
              <span className="numbers-settings-summary-chevron" aria-hidden="true">▾</span>
            </button>
            <Link
              to={compareInScenarioPath}
              className="btn btn-sm btn-ghost numbers-context-compare"
              title="Open Compare with this scenario plus Dummy and Enemy attack benchmarks"
              aria-label="Compare in this scenario"
            >
              <Scale size={12} aria-hidden="true" />
              <span className="numbers-context-compare-label">Compare in this scenario</span>
            </Link>
          </div>
          <div
            id="numbers-settings-body"
            className={`numbers-settings-body${settingsOpen ? '' : ' is-collapsed'}`}
          >
            <SimSettingsPanel options={options} onChange={setSim} showScenario={false} showScenarioResolved={false} />
          </div>
        </div>

        {hasCreatures && planIssues.length === 0 && (
          <p className="numbers-checks is-ok">
            <CheckCircle2 size={12} aria-hidden="true" />
            <span>Plan checks: legal — no validation issues.</span>
          </p>
        )}
        {hasCreatures && planIssues.length > 0 && (
          <section className={`numbers-checks${planErrors.length > 0 ? ' is-error' : ''}`} aria-label="Plan checks">
            <div className="numbers-checks-head">
              <AlertTriangle size={13} aria-hidden="true" />
              <strong>Plan checks</strong>
              <span>{planErrors.length} error{planErrors.length === 1 ? '' : 's'} · {planWarnings.length} warning{planWarnings.length === 1 ? '' : 's'}</span>
            </div>
            {planErrors.length > 0 && (
              <ul className="numbers-checks-list">
                {planErrors.map((issue, i) => (
                  <li key={`err-${issue.id}-${i}`}>
                    <strong>{issue.scope}{issue.slotIndex != null ? ` ${issue.slotIndex + 1}` : ''}</strong> — {issue.message}
                  </li>
                ))}
              </ul>
            )}
            {planWarnings.length > 0 && (
              planWarnings.length <= 5 ? (
                <ul className="numbers-checks-list">
                  {planWarnings.map((issue, i) => (
                    <li key={`warn-${issue.id}-${i}`}>
                      <strong>{issue.scope}{issue.slotIndex != null ? ` ${issue.slotIndex + 1}` : ''} warning</strong> — {issue.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <details className="numbers-checks-details">
                  <summary>Warnings ({planWarnings.length})</summary>
                  <ul className="numbers-checks-list">
                    {planWarnings.map((issue, i) => (
                      <li key={`warn-${issue.id}-${i}`}>
                        <strong>{issue.scope}{issue.slotIndex != null ? ` ${issue.slotIndex + 1}` : ''} warning</strong> — {issue.message}
                      </li>
                    ))}
                  </ul>
                </details>
              )
            )}
          </section>
        )}

        {!hasCreatures ? (
          <div className="sim-empty">
            <EmptyState icon={<Sparkles size={20} />} title="No creatures in this build yet" action={<Link to={`/build/${build.id}`} className="btn btn-primary">Open the workbench <ArrowRight size={14} /></Link>}>
              Add at least one creature in Edit. Numbers then evaluates stats, damage, statuses and modeled effects for the whole party.
            </EmptyState>
          </div>
        ) : result && e ? (
          <>
            <div className="sim-stats">
              {isClear ? (
                <>
                  <StatTile label={`Damage to clear · ${turnsUsed} turn${turnsUsed === 1 ? '' : 's'}`} value={formatDamage(e.totalDamage)}
                    hint={`target HP ${formatDamage(e.targetHp)} / total encounter HP ${formatDamage(encounterHp)} · worst ${formatDamage(result.worst.totalDamage)} to best ${formatDamage(result.best.totalDamage)}`} />
                  <StatTile label="Turns to clear" value={clearTurns != null ? `${clearTurns} turn${clearTurns === 1 ? '' : 's'}` : 'Not cleared'}
                    hint={clearTurns != null
                      ? `${wavesCleared}/${wavesTotal} ${waveWord(wavesTotal)} cleared · ${formatNumber(e.enemyHpRemainingPct)}% enemy HP left`
                      : `not cleared in ${options.horizon} turns · ${wavesCleared}/${wavesTotal} ${waveWord(wavesTotal)} · ${formatNumber(e.enemyHpRemainingPct)}% HP left`}
                    tone={clearTurns === 1 ? 'good' : clearTurns == null ? 'warn' : undefined} />
                </>
              ) : (
                <>
                  <StatTile label={`Damage · ${options.horizon} turns`} value={formatDamage(e.totalDamage)}
                    hint={`expected · worst ${formatDamage(result.worst.totalDamage)} to best ${formatDamage(result.best.totalDamage)}`} />
                  <StatTile label="Time to kill" value={e.ttkTurns != null ? `${e.ttkTurns} turn${e.ttkTurns === 1 ? '' : 's'}` : '—'}
                    hint={e.ttkTurns != null
                      ? `target HP ${formatDamage(e.targetHp)} · ${formatNumber(e.enemyHpRemainingPct)}% left`
                      : `not killed in ${options.horizon} turns · target HP ${formatDamage(e.targetHp)} · ${formatNumber(e.enemyHpRemainingPct)}% left`} tone={e.ttkTurns === 1 ? 'good' : undefined} />
                </>
              )}
              <StatTile label="Survivability" value={`${formatNumber(e.teamHpRemainingPct)}%`}
                hint={`team HP left · took ${formatDamage(e.damageTaken)} · ${e.deaths} death${e.deaths === 1 ? '' : 's'}`}
                tone={e.teamHpRemainingPct >= 99 ? 'good' : e.teamHpRemainingPct < 50 ? 'warn' : undefined} />
              <StatTile label="Consistency" value={`${formatNumber(Math.round((result.worst.totalDamage / Math.max(1, e.totalDamage)) * 100))}%`}
                hint="floor vs expected (random procs off vs expected)" />
              <StatTile label="Modeled effects" value={`${coverageTiers?.modeledPct ?? result.coverage.pct}%`}
                hint={coverageTiers
                  ? `${formatNumber(coverageTiers.exact)} exact · ${formatNumber(coverageTiers.approx)} approx · ${formatNumber(coverageTiers.unmodeled)} unmodeled clauses`
                  : `${result.coverage.modeled} of ${result.coverage.total} active effects`}
                tone={(coverageTiers?.modeledPct ?? result.coverage.pct) >= 85 ? 'good' : (coverageTiers?.modeledPct ?? result.coverage.pct) < 50 ? 'warn' : undefined} />
              <StatTile label="Speed" value={e.firstActor ?? '—'} hint={`Acts first · ${e.allyOrder.join(' → ') || 'no allies'}`} />
            </div>

            <section className="numbers-advisor-strip" aria-label="Advisor measured next steps" data-measured-count={measuredStrip.length}>
              <div className="numbers-advisor-head">
                <div className="numbers-advisor-title">
                  <span className="eyebrow">Advisor · measured next steps</span>
                  <span className="numbers-advisor-sub">From this simulation run only; no extra simulation. Static plan advice lives in Edit.</span>
                </div>
                <div className="numbers-advisor-head-links">
                  {lowCoverage && (
                    <button type="button" className="link-btn numbers-advisor-shortcut" onClick={jumpToCoverage}>
                      Coverage &amp; unmodeled — {coverageTiers?.modeledPct ?? 0}% modeled · {coverageTiers?.unmodeled ?? 0} unmodeled clause{coverageTiers?.unmodeled === 1 ? '' : 's'} ↓
                    </button>
                  )}
                  <Link to={`/build/${build.id}`} state={{ openAdvisor: true }} className="link-btn numbers-advisor-open">
                    Open Advisor in Edit
                  </Link>
                </div>
              </div>
              {measuredStrip.length === 0 ? (
                <p className="numbers-advisor-none">
                  <CheckCircle2 size={12} aria-hidden="true" /> No measured red flags in this run.
                </p>
              ) : (
                <ul className="numbers-advisor-list">
                  {measuredStrip.map((item) => (
                    <li key={item.id} className={`numbers-advisor-item is-${item.priority}`} data-advisor-item-id={item.id}>
                      <div className="numbers-advisor-item-top">
                        <strong>{item.title}</strong>
                        <span className={`sim-badge ${item.priority === 'high' ? 'is-bad' : item.priority === 'medium' ? 'is-warn' : 'is-info'}`}>
                          {item.priority === 'high' ? 'High' : item.priority === 'medium' ? 'Medium' : 'Low'}
                        </span>
                        <span className="sim-badge">Measured</span>
                      </div>
                      <p className="numbers-advisor-reason">{item.reason}</p>
                      {item.evidence.benchmark && (
                        <span className="numbers-advisor-bench" title={item.evidence.benchmark.settings}>
                          {item.evidence.benchmark.name}
                          {item.evidence.benchmark.summary ? ` · ${item.evidence.benchmark.summary}` : ''}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="sim-grid">
              <section className="sim-panel" aria-label="Damage over turns">
                <h2>Damage per turn</h2>
                <div className="sim-table-wrap">
                  <table className="sim-table numbers-turn-table">
                    <thead>
                      <tr>
                        <th>Turn</th>
                        {wavesTotal > 1 && <th>Wave</th>}
                        <th className="num">Damage</th><th className="num">Damage taken</th>
                        <th className="num">Enemy HP</th><th className="num">Team HP</th>
                      </tr>
                    </thead>
                    <tbody>
                      {e.perTurn.map((pt, idx) => {
                        const turnWave = wavesTotal > 1 ? waveTurnNumbers[idx] : null;
                        const isTransition = wavesTotal > 1 && idx > 0 && waveTurnNumbers[idx] !== waveTurnNumbers[idx - 1];
                        return (
                          <tr key={pt.turn} className={isTransition ? 'numbers-wave-transition' : undefined}>
                            <td>{pt.turn}</td>
                            {wavesTotal > 1 && (
                              <td className="numbers-wave-cell" title={turnWave != null ? `Wave ${turnWave}` : undefined}>
                                {turnWave != null ? `Wave ${turnWave}` : '—'}
                              </td>
                            )}
                            <td className="num">{formatNumber(pt.damage)}</td>
                            <td className="num">{formatNumber(pt.damageTaken)}</td>
                            <td className="num">{pt.enemyHpRemainingPct}%</td>
                            <td className="num">{pt.teamHpRemainingPct}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="numbers-turnbars" aria-hidden="true">
                  {e.perTurn.map((pt) => (
                    <div className="numbers-turnbar" key={pt.turn} title={`Turn ${pt.turn}: ${formatNumber(pt.damage)}`}>
                      <span style={{ height: `${Math.max(2, Math.round((pt.damage / maxTurnDamage) * 100))}%` }} />
                      <em>T{pt.turn}</em>
                    </div>
                  ))}
                </div>
                <p className="sim-panel-note" style={{ marginTop: 6 }}>
                  {!isClear
                    ? 'Training dummy keeps absorbing the full horizon after defeat so damage totals compare cleanly; time-to-kill is recorded when its HP first reaches zero.'
                    : (
                      <>
                        Fights end when all {wavesTotal} {waveWord(wavesTotal)} are cleared; unused turns count as zero damage.
                        {' '}Enemy HP % tracks the full encounter ({formatDamage(e.targetHp)} target HP / {formatDamage(encounterHp)} total) and damage credit is capped at remaining enemy HP.
                        {clearTurns != null
                          ? ` Cleared in ${clearTurns} turn${clearTurns === 1 ? '' : 's'}.`
                          : ` Not cleared within ${options.horizon} turns (${formatNumber(e.enemyHpRemainingPct)}% enemy HP left).`}
                      </>
                    )}
                </p>

                <h3>By source</h3>
                {e.breakdown.length === 0 ? (
                  <p className="sim-panel-note">No modeled damage was dealt; unmodeled effects are listed in the coverage section below.</p>
                ) : (
                  <>
                    <div className="numbers-breakdown">
                      {e.breakdown.slice(0, 12).map((b) => (
                        <div className="sim-bar-row" key={b.source} title={`${b.source} · ${b.kind} · ${formatDamage(b.amount)} (${b.pct}%)`}>
                          <span className="sim-bar-label" title={b.source}>{b.source}</span>
                          <span className="sim-bar-track"><span className="sim-bar-fill" style={{ width: `${Math.max(1, b.pct)}%` }} /></span>
                          <span className="sim-bar-val">{formatDamage(b.amount)} · {b.pct}%</span>
                        </div>
                      ))}
                    </div>
                    {e.breakdown.length > 12 && (
                      <p className="sim-panel-note numbers-breakdown-more">Showing top 12 of {e.breakdown.length} sources.</p>
                    )}
                  </>
                )}
              </section>

              <section className="sim-panel" aria-label="Party stats">
                <h2>Party</h2>
                <div className="sim-table-wrap numbers-party-table-wrap">
                  <table className="sim-table numbers-party-table">
                    <thead>
                      <tr><th>Creature</th><th>Class</th><th className="num">HP</th><th className="num">Atk</th><th className="num">Int</th><th className="num">Def</th><th className="num">Spd</th></tr>
                    </thead>
                    <tbody>
                      {e.combatants.filter((c) => c.side === 'ally').map((c) => (
                        <tr key={`${c.slot}-${c.name}`}>
                          <td>
                            <div className="numbers-creature-cell">
                              <span className="numbers-slot-no">{c.slot != null ? c.slot + 1 : '—'}</span>
                              <div className="numbers-creature-main">
                                <strong>{c.name}</strong>
                                {c.traits.length > 0 && <div className="sim-muted">{c.traits.join(' · ')}</div>}
                              </div>
                            </div>
                          </td>
                          <td className="numbers-class-cell">{c.klass || '—'}</td>
                          <td className="num">{formatNumber(c.final.health)}</td>
                          <td className="num">{formatNumber(c.final.attack)}</td>
                          <td className="num">{formatNumber(c.final.intelligence)}</td>
                          <td className="num">{formatNumber(c.final.defense)}</td>
                          <td className="num">{formatNumber(c.final.speed)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="numbers-mobile-cards numbers-party-cards">
                  {e.combatants.filter((c) => c.side === 'ally').map((c) => (
                    <article className="numbers-mobile-card" key={`${c.slot}-${c.name}-mobile`}>
                      <div className="numbers-mobile-card-head">
                        <span className="numbers-slot-no">{c.slot != null ? c.slot + 1 : '—'}</span>
                        <strong className="numbers-mobile-card-name">{c.name}</strong>
                        <span className="sim-badge is-info">{c.klass || '—'}</span>
                      </div>
                      <dl className="numbers-mobile-stats" aria-label={`${c.name} final stats`}>
                        {([
                          ['HP', c.final.health],
                          ['Atk', c.final.attack],
                          ['Int', c.final.intelligence],
                          ['Def', c.final.defense],
                          ['Spd', c.final.speed],
                        ] as [string, number][]).map(([label, value]) => (
                          <div key={label} title={formatNumber(value)}>
                            <dt>{label}</dt>
                            <dd>{formatDamage(value)}</dd>
                          </div>
                        ))}
                      </dl>
                      <p className="numbers-mobile-line">
                        <span className="numbers-mobile-label">Traits</span>
                        {' '}{c.traits.length ? c.traits.join(' · ') : <span className="sim-muted">—</span>}
                      </p>
                    </article>
                  ))}
                </div>
                <h3>What each slot brings</h3>
                <ul className="numbers-slotlist">
                  {e.combatants.filter((c) => c.side === 'ally').map((c) => (
                    <li key={`${c.slot}-${c.name}-kit`}>
                      <strong>{c.name}</strong>
                      <span>{c.artifact ? `Artifact: ${c.artifact}` : 'No Artifact type'} · {c.spellGems.length ? `Gems: ${c.spellGems.join(', ')}` : 'No Spell Gems'}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            {enemyRows.length > 0 && (
              <section className="sim-panel numbers-enemies-panel" aria-label="Enemies">
                <div className="numbers-panel-head">
                  <h2>Enemies{isClear ? ` · ${wavesTotal} ${waveWord(wavesTotal)}` : ''}</h2>
                  <span className="numbers-enemy-meta">
                    {enemyRows.length} {enemyWord(enemyRows.length)} · target HP {formatDamage(encounterHp)}
                  </span>
                </div>
                {enemyStatsNote && <p className="sim-panel-note numbers-enemy-note">{enemyStatsNote}</p>}
                <div className="sim-table-wrap numbers-enemy-table-wrap">
                  <table className="sim-table numbers-enemy-table">
                    <thead>
                      <tr>
                        <th>Wave</th><th className="num">Slot</th><th>Enemy</th><th>Class</th><th className="num">Lv</th>
                        <th>Traits</th><th>Spell gems</th><th className="num">HP left / max</th>
                      </tr>
                    </thead>
                    <tbody>
                      {enemyRows.map((row) => (
                        <tr key={row.key}>
                          <td>{row.wave != null ? `Wave ${row.wave + 1}` : '—'}</td>
                          <td className="num">{row.slot != null ? row.slot + 1 : '—'}</td>
                          <td>
                            <strong>{row.name}</strong>
                            {row.tags.length > 0 && (
                              <div className="numbers-enemy-tags">
                                {row.tags.map((tag) => (
                                  <span key={tag} className={`sim-badge is-${enemyTagTone(tag)}`}>{tag}</span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="numbers-class-cell">{row.klass}</td>
                          <td className="num">{row.level != null ? formatNumber(row.level) : '—'}</td>
                          <td className="numbers-td-wrap">{row.traits.length ? row.traits.join(' · ') : <span className="sim-muted">—</span>}</td>
                          <td className="numbers-td-wrap">{row.gems.length ? row.gems.join(' · ') : <span className="sim-muted">—</span>}</td>
                          <td className="num" title={`${formatNumber(row.hpRemaining)} / ${formatNumber(row.maxHp)} HP (${row.hpPct}%)`}>
                            {formatDamage(row.hpRemaining)} / {formatDamage(row.maxHp)}
                            <div className="sim-muted numbers-hp-pct">{row.hpPct}%</div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="numbers-mobile-cards numbers-enemy-cards">
                  {enemyRows.map((row) => (
                    <article className="numbers-mobile-card" key={`${row.key}-mobile`}>
                      <div className="numbers-mobile-card-head">
                        <strong className="numbers-mobile-card-name">{row.name}</strong>
                        {row.tags.length > 0 && (
                          <span className="numbers-enemy-tags">
                            {row.tags.map((tag) => (
                              <span key={tag} className={`sim-badge is-${enemyTagTone(tag)}`}>{tag}</span>
                            ))}
                          </span>
                        )}
                      </div>
                      <p className="numbers-mobile-meta-line">
                        {row.wave != null ? `Wave ${row.wave + 1}` : 'No wave'}
                        {' · '}{row.slot != null ? `Slot ${row.slot + 1}` : 'Slot —'}
                        {' · '}{row.klass}
                        {' · '}Lv {row.level != null ? formatNumber(row.level) : '—'}
                      </p>
                      <p className="numbers-mobile-line">
                        <span className="numbers-mobile-label">Traits</span>
                        {' '}{row.traits.length ? row.traits.join(' · ') : <span className="sim-muted">—</span>}
                      </p>
                      <p className="numbers-mobile-line">
                        <span className="numbers-mobile-label">Spell gems</span>
                        {' '}{row.gems.length ? row.gems.join(' · ') : <span className="sim-muted">—</span>}
                      </p>
                      <div className="numbers-mobile-hp" title={`${formatNumber(row.hpRemaining)} / ${formatNumber(row.maxHp)} HP`}>
                        <span className="numbers-mobile-label">HP left</span>
                        <strong>{formatDamage(row.hpRemaining)} / {formatDamage(row.maxHp)}</strong>
                        <span className="sim-muted">({row.hpPct}%)</span>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            <details ref={coverageRef} className="sim-details numbers-coverage-details" open={(coverageTiers?.modeledPct ?? result.coverage.pct) < 100}>
              <summary>
                <ShieldAlert size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                Coverage &amp; unmodeled effects — {coverageTiers?.exactPct ?? 0}% exact · {coverageTiers?.approxPct ?? 0}% approx · {coverageTiers?.unmodeledPct ?? 0}% unmodeled
              </summary>
              <div className="numbers-cov-body">
                {(scenarioWarnings.length > 0 || scenarioUnmodeled.length > 0) && (
                  <section className="numbers-scenario-notes" aria-label="Scenario warnings and documented notes">
                    <h3>Scenario warnings &amp; documented notes</h3>
                    <ul className="sim-cov-list">
                      {scenarioWarnings.map((warning, i) => <li key={`sw-${i}`}><strong>Warning</strong> — {warning}</li>)}
                      {scenarioUnmodeled.map((note, i) => <li key={`su-${i}`}><strong>Documented note</strong> — {note}</li>)}
                    </ul>
                  </section>
                )}
                <CoverageDetailLists coverage={result.coverage} />
                {showEnemyCoverage && enemyCoverage && enemyCoverageTiers && (
                  <p className="numbers-cov-crosslink">
                    <button type="button" className="link-btn" onClick={jumpToEnemyCoverage}>
                      Enemy coverage &amp; gaps — {enemyCoverageTiers.exactPct}% exact · {enemyCoverageTiers.approxPct}% approx · {enemyCoverageTiers.unmodeledPct}% unmodeled ↓
                    </button>
                  </p>
                )}
              </div>
            </details>

            {showEnemyCoverage && enemyCoverage && enemyCoverageTiers && (
              <details
                className="sim-details numbers-enemy-coverage"
                id="numbers-enemy-coverage"
                ref={enemyCoverageRef}
                open={(enemyCoverageTiers.modeledPct) < 100 || enemyCoverage.ignored.length > 0}
              >
                <summary>
                  <ShieldAlert size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                  Enemy coverage &amp; gaps — {enemyCoverageTiers.exactPct}% exact · {enemyCoverageTiers.approxPct}% approx · {enemyCoverageTiers.unmodeledPct}% unmodeled
                </summary>
                <div className="numbers-cov-body">
                  <CoverageDetailLists coverage={enemyCoverage} scope="enemy" />
                </div>
              </details>
            )}

            <details className="sim-details">
              <summary><Info size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />Modeled formulas &amp; assumptions ({formulaAssumptions.length})</summary>
              <ul>
                {formulaAssumptions.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </details>

            <details className="sim-details">
              <summary><FileText size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />Simulated turn log ({e.log.length} lines)</summary>
              <pre className="sim-log">{e.log.join('\n') || 'No events recorded.'}</pre>
            </details>

            <div className="row-wrap numbers-foot-links">
              <Link to={`/build/${build.id}/optimize`} className="btn btn-sm btn-gold"><FlaskConical size={13} /> Optimize fusion, order &amp; gear</Link>
              <Link to={`/build/${build.id}/compare`} className="btn btn-sm"><Scale size={13} /> Compare with relevant builds</Link>
              <Link to={`/build/${build.id}/playbook`} className="btn btn-sm"><FileText size={13} /> Open Playbook</Link>
            </div>
          </>
        ) : null}
      </div>
      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}
