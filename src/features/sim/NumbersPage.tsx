import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowLeft, ArrowRight, BarChart3, CheckCircle2, FileText, FlaskConical, Gauge, HeartPulse, Play, RotateCcw, Scale, Search, Settings, ShieldAlert, Sparkles, Swords, Timer, X, Zap } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild } from '../../lib/store';
import { validateBuild } from '../../lib/build';
import { consistencyPct, evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { buildTeamProfile } from '../../lib/advisor/profile';
import { measuredAdvice } from '../../lib/advisor/measured';
import { ADVISOR_LOW_COVERAGE_PCT } from '../../lib/advisor/rules';
import { loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { buildComparePath } from '../../lib/compareShare';
import {
  COMPARE_SCENARIO_SET_VERSION, classifyCurrentScenario, type CompareScenarioPickSpec,
} from '../../lib/sim/compareScenarios';
import type {
  CombatantSummary, CoverageSummary, PerTurnMetrics, ResolvedScenario, SimMetrics, SimOptions,
} from '../../lib/sim/types';
import type { ScenarioDef } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { ScenarioSummaryButton, resolvedScenarioDef } from './ScenarioPicker';
import { EmptyState, CreatureSprite } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { Panel, SegmentedTabs, StatTile, type SegmentedTab } from '../../components/obsidian';
import { renderStatusText } from '../../lib/statusText';
import { CLASS_SLUG, classColor, formatNumber } from '../../lib/format';
import {
  BattleTimeline, ReplayPanel,
  buildReplayPlan, clearStoredNumbersScenario, findBeatIndexBySeq, numbersScenarioSourceLabel,
  resolveInitialNumbersScenario, suggestNumbersAutoPick, writeStoredNumbersScenario,
  type NumbersScenarioSource, type ReplayBeat, type ReplayPlan, type ReplayRngMode,
} from './replay';
import '../sim/sim.css';
import './numbers.css';

const NOTICE_VISIBLE_MS = 6000;

type NumbersTab = 'breakdown' | 'replay' | 'log' | 'advisor' | 'coverage';

type EnemyCombatantRuntime = CombatantSummary & {
  wave?: number;
  uid?: string;
  level?: number;
  isBoss?: boolean;
  isProxy?: boolean;
  isDummy?: boolean;
  creatureId?: string | null;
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
  sprite: string | null;
  isDummy: boolean;
  isProxy: boolean;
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
    <div className="numbers-cov-block">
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
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Count-up value for hero tiles (respects reduced motion)
 * -------------------------------------------------------------------------- */
function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    if (!Number.isFinite(value)) {
      setDisplay(value);
      return undefined;
    }
    let reduce = false;
    try {
      reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reduce = false;
    }
    if (reduce) {
      setDisplay(value);
      return undefined;
    }
    let raf = 0;
    let start: number | null = null;
    const duration = 620;
    const tick = (t: number) => {
      if (start == null) start = t;
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(value * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setDisplay(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(display)}</>;
}

const fmtInt = (n: number) => formatNumber(Math.max(0, Math.round(n)));
const fmtPct = (n: number) => `${formatNumber(Math.round(n * 10) / 10)}%`;
const fmtDmg = (n: number) => formatDamage(Math.max(0, Math.round(n)));

function ClassChip({ klass }: { klass?: string | null }) {
  if (!klass) return <span className="numbers-class-chip is-unknown">—</span>;
  const slug = CLASS_SLUG[klass] ?? 'unknown';
  return (
    <span className={`numbers-class-chip class-${slug}`} style={{ '--chip-color': classColor(klass) } as React.CSSProperties}>
      <i aria-hidden="true" />
      {klass}
    </span>
  );
}

function MiniEnemyArt({ row }: { row: EnemyRow }) {
  if (row.sprite) {
    return <CreatureSprite name={row.name} sprite={row.sprite} klass={row.klass} size="xs" className="numbers-mini-sprite" />;
  }
  if (row.isDummy) {
    return <span className="numbers-mini-dummy" title="Training Dummy" aria-hidden="true"><i /></span>;
  }
  return (
    <span className="numbers-mini-sigil">
      <GameIcon kind="class" id={row.klass || 'chaos'} size={20} animate="none" title={`${row.klass || 'Enemy'} class sigil`} />
    </span>
  );
}

/* --------------------------------------------------------------------------
 * Settings slide-over drawer
 * -------------------------------------------------------------------------- */
function SettingsDrawer({
  open, onClose, options, onChange, returnFocusRef,
}: {
  open: boolean;
  onClose: () => void;
  options: SimOptions;
  onChange: (next: SimOptions) => void;
  returnFocusRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => closeRef.current?.focus({ preventScroll: true }), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const root = drawerRef.current;
      if (!root) return;
      const focusables = Array.from(root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((el) => el.getClientRects().length > 0);
      if (focusables.length === 0) {
        e.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && root.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first || active === root) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      const target = previous ?? returnFocusRef.current;
      if (target && document.contains(target)) {
        window.setTimeout(() => target.focus({ preventScroll: true }), 0);
      }
    };
  }, [open, onClose, returnFocusRef]);

  if (!open) return null;
  return (
    <div
      className="numbers-drawer-layer"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <aside
        ref={drawerRef}
        id="numbers-settings-drawer"
        className="numbers-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="numbers-settings-title"
        tabIndex={-1}
      >
        <header className="numbers-drawer-head">
          <div className="numbers-drawer-title-wrap">
            <div className="obs-kicker">Simulation</div>
            <h2 id="numbers-settings-title" className="numbers-drawer-title">Settings</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn numbers-drawer-close"
            onClick={onClose}
            aria-label="Close simulation settings"
            title="Close (Esc)"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="numbers-drawer-body">
          <p className="numbers-drawer-note">
            Level, enemy level override, Realm Depth, turns, gear, dummy overrides and baselines.
            Scenario choice stays in the scenario strip. Settings apply to Numbers, Optimize and Compare.
          </p>
          <SimSettingsPanel
            options={options}
            onChange={onChange}
            showScenario={false}
            showScenarioResolved={false}
          />
          <div className="numbers-drawer-foot">
            <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Numbers cockpit
 * -------------------------------------------------------------------------- */
export function NumbersPage() {
  const { id } = useParams<{ id: string }>();
  return <NumbersCockpit key={id ?? 'missing-build'} id={id} />;
}

function NumbersCockpit({ id }: { id?: string }) {
  const { data, index } = useAppData();
  const build = useBuild(id);
  const location = useLocation();
  const navigate = useNavigate();

  // Auto-pick / Compare-link / session choice resolved once on mount (per build key).
  const [initial] = useState(() => resolveInitialNumbersScenario({
    baseOptions: loadSimOptions(),
    build,
    buildId: build?.id ?? id ?? '',
    data,
    index,
    routeState: location.state,
    search: location.search,
  }));
  const [options, setOptions] = useState<SimOptions>(initial.options);
  const [scenarioSource, setScenarioSource] = useState<NumbersScenarioSource>(initial.source);
  const [scenarioReasons, setScenarioReasons] = useState<string[]>(initial.reasons);
  const [notice, setNotice] = useState<string | null>(() => readRouteNotice(location.state));
  const [tab, setTab] = useState<NumbersTab>('breakdown');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsNonce, setSettingsNonce] = useState(0);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const [replayRng, setReplayRng] = useState<ReplayRngMode>('expected');
  const [replayRequest, setReplayRequest] = useState<{ seq: number | null; nonce: number }>({ seq: null, nonce: 0 });
  const [timelineCursorSeq, setTimelineCursorSeq] = useState<number | null>(null);
  const [logQuery, setLogQuery] = useState('');

  // Clear one-shot route state (notice + scenario handoff already applied at init).
  useEffect(() => {
    const routeNotice = readRouteNotice(location.state);
    if (routeNotice) setNotice(routeNotice);
    if (location.state != null) {
      navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state: null });
    }
  }, [location.state, location.pathname, location.search, location.hash, navigate]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = window.setTimeout(() => setNotice(null), NOTICE_VISIBLE_MS);
    return () => window.clearTimeout(t);
  }, [notice]);

  const result = useMemo(() => {
    if (!build) return null;
    return evaluateBuild(build, data, index, options, 'numbers');
  }, [build, data, index, options]);

  const resolvedRaw = useMemo(() => resolveSimScenario(options, data, index), [options, data, index]);
  const e: SimMetrics | undefined = result?.expected;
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
    const traceEnemies = e.trace?.combatants?.filter((c) => c.side === 'enemy') ?? [];
    return enemies.map((c, idx) => {
      const pos = parseEnemyPos(c);
      const spec = !isDummyLike && !isLegacy && pos.wave != null && pos.slot != null
        ? displayResolved.waves?.[pos.wave]?.[pos.slot]
        : undefined;
      const tc = traceEnemies.find((t) => (
        (c.uid && t.uid === c.uid)
        || (t.name === c.name && (t.slot ?? 0) === (pos.slot ?? 0) && (pos.wave == null || t.wave === pos.wave))
      ));
      const dummy = isDummyLike || tc?.isDummy === true;
      const proxy = !dummy && (c.isProxy === true || tc?.isProxy === true || !!spec?.proxyStats);
      const boss = !dummy && (c.isBoss === true || tc?.isBoss === true || spec?.isBoss === true);
      const tags: string[] = [];
      if (dummy) tags.push('Training dummy');
      else if (proxy) tags.push('Proxy stats');
      if (boss) tags.push('Boss');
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
      const creatureId = tc?.creatureId ?? null;
      const sprite = creatureId ? index.creatureById.get(creatureId)?.sprite ?? null : null;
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
        sprite,
        isDummy: dummy,
        isProxy: proxy,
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

  const expectedTrace = result?.expected.trace ?? null;
  const timelinePlan: ReplayPlan = useMemo(
    () => buildReplayPlan(expectedTrace, { rngMode: 'expected', speed: 1 }),
    [expectedTrace],
  );
  const timelineCursorIndex = useMemo(() => {
    if (tab !== 'replay' || replayRng !== 'expected' || timelineCursorSeq == null) return null;
    if (!timelinePlan.beats.some((b) => b.seq === timelineCursorSeq)) return null;
    return findBeatIndexBySeq(timelinePlan, timelineCursorSeq);
  }, [tab, replayRng, timelineCursorSeq, timelinePlan]);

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

  const handleScenarioChange = useCallback((next: SimOptions) => {
    setOptions(next);
    saveSimOptions(next);
    setScenarioSource('manual');
    setScenarioReasons(['Scenario selected in the picker for this session; auto-pick will not override it.']);
    if (build) {
      writeStoredNumbersScenario(build.id, { source: 'manual', options: next, label: next.scenarioId ?? next.scenario });
    }
  }, [build]);

  const handleSettingsChange = useCallback((next: SimOptions) => {
    setOptions(next);
    saveSimOptions(next);
    if (build && scenarioSource !== 'auto') {
      writeStoredNumbersScenario(build.id, {
        source: scenarioSource === 'link' ? 'link' : 'manual',
        options: next,
      });
    }
  }, [build, scenarioSource]);

  const handleResetAuto = useCallback(() => {
    if (!build) return;
    clearStoredNumbersScenario(build.id);
    const auto = suggestNumbersAutoPick({ baseOptions: options, build, data, index });
    setOptions(auto.options);
    saveSimOptions(auto.options);
    setScenarioSource('auto');
    setScenarioReasons(auto.reasons);
  }, [build, options, data, index]);

  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const openReplayAt = useCallback((_beatIndex: number, beat: ReplayBeat) => {
    setReplayRng('expected');
    setReplayRequest((prev) => ({ seq: beat.seq, nonce: prev.nonce + 1 }));
    setTimelineCursorSeq(beat.seq);
    setTab('replay');
  }, []);

  const handleReplayEventChange = useCallback((_beatIndex: number, seq: number) => {
    setTimelineCursorSeq(seq);
  }, []);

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

  const stripWarnings = (() => {
    const lines: string[] = [];
    const add = (line: string | null | undefined) => {
      const clean = (line ?? '').trim();
      if (clean && !lines.includes(clean)) lines.push(clean);
    };
    if (displayResolved.kind === 'fallback-dummy') {
      add(scenarioWarnings[0] ?? 'Scenario fell back to the training dummy.');
    } else if (displayResolved.category === 'gate') {
      add(scenarioWarnings[0] ?? null);
    } else if (displayResolved.statsPolicy === 'proxy') {
      add('Proxy enemy stats — enemy numbers are approximations.');
    } else if (displayResolved.statsPolicy === 'mixed') {
      add('Mixed stats — proxy-tagged enemies are approximations.');
    }
    return lines;
  })();

  const statusApps = e ? (e.statusApplications ?? timelinePlan.stats.statusApplications) : 0;
  const triggers = e ? (e.triggersFired ?? timelinePlan.stats.triggers) : 0;
  const statusTicks = e ? (e.statusTicks ?? timelinePlan.stats.statusTicks) : 0;
  const critCount = e ? (e.crits ?? timelinePlan.stats.crits) : 0;
  const dodgeCount = e ? (e.dodges ?? timelinePlan.stats.dodges) : 0;

  const tabList: SegmentedTab[] = [
    { id: 'breakdown', label: 'Breakdown', icon: <BarChart3 size={13} aria-hidden="true" /> },
    { id: 'replay', label: 'Replay', icon: <Play size={13} aria-hidden="true" />, count: timelinePlan.beats.length || undefined },
    { id: 'log', label: 'Log', icon: <FileText size={13} aria-hidden="true" />, count: e?.log.length ?? 0 },
    { id: 'advisor', label: 'Advisor', icon: <Sparkles size={13} aria-hidden="true" />, count: measuredStrip.length || undefined },
    { id: 'coverage', label: 'Coverage', icon: <ShieldAlert size={13} aria-hidden="true" />, count: coverageTiers ? `${coverageTiers.modeledPct}%` : undefined },
  ];

  const tabPanelProps = (id: NumbersTab) => ({
    role: 'tabpanel' as const,
    id: `numbers-panel-${id}`,
    'aria-labelledby': `numbers-tab-tab-${id}`,
    tabIndex: 0,
    className: 'numbers-tab-panel obs-enter',
  });

  const filteredLog = e
    ? (logQuery.trim()
      ? e.log.filter((line) => line.toLowerCase().includes(logQuery.trim().toLowerCase()))
      : e.log)
    : [];

  const heroAnimKey = e && result
    ? `${displayResolved.id}|${options.horizon}|${options.gearMode}|${options.scenario}|${options.scenarioId ?? ''}|${e.totalDamage}|${e.teamHpRemainingPct}`
    : 'empty';

  return (
    <div className="numbers-page">
      <BuildWorkspaceNav build={build} />
      <div className="sim-page numbers-shell">
        <header className={`numbers-context${displayResolved.kind === 'fallback-dummy' ? ' is-warn' : ''}`} aria-label="Scenario and simulation context">
          <div className="numbers-strip-main">
            <div className="numbers-scenario-strip" aria-label="Resolved scenario">
              <ScenarioSummaryButton
                options={options}
                onChange={handleScenarioChange}
                variant="field"
                className="numbers-context-trigger"
              />
            </div>
            <div className="numbers-strip-tags">
              <span
                className={`numbers-source-chip is-${scenarioSource}`}
                title={scenarioSource === 'auto'
                  ? 'Auto-picked from build context and the scenario library (Compare suggestion rules).'
                  : scenarioSource === 'link'
                    ? 'Scenario handed over explicitly (for example from Compare).'
                    : 'Selected manually in the scenario picker for this session.'}
              >
                {scenarioSource === 'auto' ? <Sparkles size={11} aria-hidden="true" />
                  : scenarioSource === 'link' ? <Scale size={11} aria-hidden="true" />
                    : <CheckCircle2 size={11} aria-hidden="true" />}
                {numbersScenarioSourceLabel(scenarioSource)}
              </span>
              {scenarioSource === 'auto' && scenarioReasons.length > 0 && (
                <details className="numbers-why">
                  <summary title="Why was this scenario auto-picked?">Why this scenario?</summary>
                  <ul>
                    {scenarioReasons.map((reason, i) => <li key={i}>{reason}</li>)}
                  </ul>
                </details>
              )}
              {scenarioSource !== 'auto' && (
                <button
                  type="button"
                  className="link-btn numbers-autopick-reset"
                  onClick={handleResetAuto}
                  title="Discard this choice and auto-pick a scenario from build context"
                >
                  <RotateCcw size={11} aria-hidden="true" /> Auto-pick
                </button>
              )}
            </div>
          </div>
          <div className="numbers-strip-actions">
            <span className="numbers-context-meta" title="Current simulation settings">
              <span>{options.horizon} turn{options.horizon === 1 ? '' : 's'}</span>
              <span>{options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'}</span>
            </span>
            <Link
              to={compareInScenarioPath}
              className="btn btn-sm btn-ghost numbers-context-compare"
              title="Open Compare with this scenario plus Dummy and Enemy attack benchmarks"
              aria-label="Compare in this scenario"
            >
              <Scale size={12} aria-hidden="true" />
              <span className="numbers-context-compare-label">Compare in this scenario</span>
            </Link>
            <button
              ref={settingsBtnRef}
              type="button"
              className="btn btn-sm numbers-settings-trigger"
              aria-expanded={settingsOpen}
              aria-controls="numbers-settings-drawer"
              aria-label="Simulation settings"
              title="Simulation settings"
              onClick={() => { setSettingsNonce((n) => n + 1); setSettingsOpen(true); }}
            >
              <Settings size={13} aria-hidden="true" />
              <span className="numbers-settings-trigger-label">Settings</span>
            </button>
          </div>
          {stripWarnings.length > 0 && (
            <div className="numbers-strip-warn">
              <AlertTriangle size={12} aria-hidden="true" />
              <span>{stripWarnings[0]}</span>
              {result && (
                <button type="button" className="link-btn" onClick={() => setTab('coverage')}>
                  Coverage &amp; notes
                </button>
              )}
            </div>
          )}
        </header>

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
            <div className="sim-stats numbers-hero" aria-label="Headline outcomes">
              {isClear ? (
                <StatTile
                  className="numbers-hero-tile"
                  tone="gold"
                  icon={<Swords size={12} aria-hidden="true" />}
                  label="Damage to clear"
                  value={<CountUp value={e.totalDamage} format={fmtDmg} />}
                  delta={`${turnsUsed} turn${turnsUsed === 1 ? '' : 's'} · worst ${formatDamage(result.worst.totalDamage)} · best ${formatDamage(result.best.totalDamage)}`}
                  animateKey={`${heroAnimKey}-dmg`}
                  title={`Expected total damage ${formatDamage(e.totalDamage)} over ${turnsUsed} turn${turnsUsed === 1 ? '' : 's'} to clear target HP ${formatDamage(e.targetHp)} / encounter HP ${formatDamage(encounterHp)}.`}
                />
              ) : (
                <StatTile
                  className="numbers-hero-tile"
                  tone="gold"
                  icon={<Swords size={12} aria-hidden="true" />}
                  label={`Expected damage · ${options.horizon} turn${options.horizon === 1 ? '' : 's'}`}
                  value={<CountUp value={e.totalDamage} format={fmtDmg} />}
                  delta={`worst ${formatDamage(result.worst.totalDamage)} to best ${formatDamage(result.best.totalDamage)}`}
                  animateKey={`${heroAnimKey}-dmg`}
                  title={`Expected total damage ${formatDamage(e.totalDamage)} against target HP ${formatDamage(e.targetHp)}.`}
                />
              )}
              {isClear ? (
                <StatTile
                  className={`numbers-hero-tile${clearTurns === 1 ? ' is-strong' : clearTurns == null ? ' is-weak' : ''}`}
                  tone={clearTurns === 1 ? 'success' : clearTurns == null ? 'danger' : undefined}
                  icon={<Timer size={12} aria-hidden="true" />}
                  label="Turns to clear"
                  value={clearTurns != null
                    ? <CountUp value={clearTurns} format={(n) => `${fmtInt(n)} turn${Math.round(n) === 1 ? '' : 's'}`} />
                    : 'Not cleared'}
                  delta={clearTurns != null
                    ? `${wavesCleared}/${wavesTotal} ${waveWord(wavesTotal)} cleared · ${formatNumber(e.enemyHpRemainingPct)}% enemy HP left`
                    : `not cleared in ${options.horizon} turns · ${wavesCleared}/${wavesTotal} ${waveWord(wavesTotal)} · ${formatNumber(e.enemyHpRemainingPct)}% HP left`}
                  animateKey={`${heroAnimKey}-turns`}
                  title="Turns used to clear every wave in this scenario."
                />
              ) : (
                <StatTile
                  className={`numbers-hero-tile${e.ttkTurns === 1 ? ' is-strong' : ''}`}
                  tone={e.ttkTurns === 1 ? 'success' : undefined}
                  icon={<Timer size={12} aria-hidden="true" />}
                  label="Time to kill"
                  value={e.ttkTurns != null
                    ? <CountUp value={e.ttkTurns} format={(n) => `${fmtInt(n)} turn${Math.round(n) === 1 ? '' : 's'}`} />
                    : '—'}
                  delta={e.ttkTurns != null
                    ? `target HP ${formatDamage(e.targetHp)} · ${formatNumber(e.enemyHpRemainingPct)}% left`
                    : `not killed in ${options.horizon} turns · target HP ${formatDamage(e.targetHp)} · ${formatNumber(e.enemyHpRemainingPct)}% left`}
                  animateKey={`${heroAnimKey}-turns`}
                  title="First turn the training dummy reaches zero HP."
                />
              )}
              <StatTile
                className="numbers-hero-tile"
                tone={e.teamHpRemainingPct >= 99 ? 'success' : e.teamHpRemainingPct < 50 ? 'danger' : undefined}
                icon={<HeartPulse size={12} aria-hidden="true" />}
                label="Survivability"
                value={<CountUp value={e.teamHpRemainingPct} format={fmtPct} />}
                delta={`team HP left · took ${formatDamage(e.damageTaken)} · ${e.deaths} death${e.deaths === 1 ? '' : 's'}`}
                animateKey={`${heroAnimKey}-hp`}
                title={`Team HP remaining ${formatNumber(e.teamHpRemainingPct)}% · damage taken ${formatDamage(e.damageTaken)} · healing ${formatDamage(e.healingDone)} · ${e.deaths} death${e.deaths === 1 ? '' : 's'}.`}
              />
              <StatTile
                className="numbers-hero-tile"
                tone={consistencyValueTone(result)}
                icon={<Activity size={12} aria-hidden="true" />}
                label="Consistency"
                value={<CountUp value={consistencyPct(result)} format={(n) => `${fmtInt(n)}%`} />}
                delta={`floor vs expected · worst ${formatDamage(result.worst.totalDamage)}`}
                animateKey={`${heroAnimKey}-cons`}
                title="Worst-case floor divided by expected damage (random procs off vs expected)."
              />
              <StatTile
                className="numbers-hero-tile"
                tone="violet"
                icon={<Zap size={12} aria-hidden="true" />}
                label="Statuses · triggers"
                value={(
                  <span className="numbers-hero-pair">
                    <CountUp value={statusApps} format={fmtInt} />
                    <span aria-hidden="true">·</span>
                    <CountUp value={triggers} format={fmtInt} />
                  </span>
                )}
                delta={`${fmtInt(statusTicks)} status ticks · ${fmtInt(critCount)} crits · ${fmtInt(dodgeCount)} dodges`}
                animateKey={`${heroAnimKey}-trig`}
                title={`${statusApps} status application${statusApps === 1 ? '' : 's'} and ${triggers} trigger${triggers === 1 ? '' : 's'} fired in this simulated run.`}
              />
              <StatTile
                className="numbers-hero-tile"
                tone="info"
                icon={<Gauge size={12} aria-hidden="true" />}
                label="Speed"
                value={<span className="numbers-hero-name" title={e.firstActor ?? undefined}>{e.firstActor ?? '—'}</span>}
                delta={`Acts first · ${e.allyOrder.join(' → ') || 'no allies'}`}
                animateKey={`${heroAnimKey}-speed`}
                title={`First actor: ${e.firstActor ?? '—'} · ally action order: ${e.allyOrder.join(' → ') || 'no allies'}.`}
              />
            </div>

            <Panel
              className="numbers-timeline-panel"
              kicker="Simulated sequence"
              title="Battle timeline"
              tone="gold"
              headActions={(
                <span className="numbers-timeline-meta">
                  <span className="replay-sim-badge" title="Deterministic output from the combat simulator.">
                    <FlaskConical size={11} aria-hidden="true" /> Simulated
                  </span>
                  <span className="numbers-timeline-count">
                    {timelinePlan.beats.length} event{timelinePlan.beats.length === 1 ? '' : 's'} · {timelinePlan.turns.length} turn{timelinePlan.turns.length === 1 ? '' : 's'}
                    {timelinePlan.approxCount > 0 ? ` · ${timelinePlan.approxCount} approx` : ''}
                  </span>
                </span>
              )}
            >
              <p className="numbers-timeline-hint">
                Expected run · lanes show {timelinePlan.lanes.length} combatant{timelinePlan.lanes.length === 1 ? '' : 's'} with HP curves, action pips, statuses and deaths. Click any event or lane to open the Replay at that beat.
              </p>
              <BattleTimeline
                plan={timelinePlan}
                currentBeatIndex={timelineCursorIndex}
                onSelectBeat={openReplayAt}
                onSelectTurn={(_turn, firstBeatIndex) => {
                  const beat = timelinePlan.beats[firstBeatIndex];
                  if (beat) openReplayAt(firstBeatIndex, beat);
                }}
              />
            </Panel>

            <div className="numbers-tabsbar">
              <SegmentedTabs
                tabs={tabList}
                value={tab}
                onChange={(next) => setTab(next as NumbersTab)}
                ariaLabel="Numbers sections"
                idPrefix="numbers-tab"
              />
              <span className="numbers-tabsbar-hint">
                Breakdown is the default view · Replay, Log, Advisor and Coverage keep every detail panel.
              </span>
            </div>

            {tab === 'breakdown' && (
              <div {...tabPanelProps('breakdown')}>
                <div className="sim-grid numbers-breakdown-grid">
                  <section className="sim-panel numbers-turns-panel" aria-label="Damage over turns">
                    <div className="numbers-panel-head">
                      <h2>Damage per turn</h2>
                      <span className="numbers-panel-meta">peak {formatDamage(maxTurnDamage)} / turn</span>
                    </div>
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
                    <p className="sim-panel-note">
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
                      <p className="sim-panel-note">No modeled damage was dealt; unmodeled effects are listed in the Coverage tab.</p>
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

                  <section className="sim-panel numbers-party-panel" aria-label="Party stats">
                    <div className="numbers-panel-head">
                      <h2>Party</h2>
                      <span className="numbers-panel-meta">{e.combatants.filter((c) => c.side === 'ally').length} allies · final stats</span>
                    </div>
                    <div className="sim-table-wrap numbers-party-table-wrap">
                      <table className="sim-table numbers-party-table">
                        <thead>
                          <tr><th>Creature</th><th>Class</th><th className="num">HP</th><th className="num">Atk</th><th className="num">Int</th><th className="num">Def</th><th className="num">Spd</th></tr>
                        </thead>
                        <tbody>
                          {e.combatants.filter((c) => c.side === 'ally').map((c) => {
                            const buildSlot = c.slot != null ? build.party[c.slot] : undefined;
                            const creature = buildSlot?.creatureId ? index.creatureById.get(buildSlot.creatureId) : undefined;
                            return (
                              <tr key={`${c.slot}-${c.name}`}>
                                <td>
                                  <div className="numbers-creature-cell">
                                    <span className="numbers-slot-no">{c.slot != null ? c.slot + 1 : '—'}</span>
                                    <CreatureSprite name={c.name} sprite={creature?.sprite ?? null} klass={c.klass} size="xs" className="numbers-mini-sprite" />
                                    <div className="numbers-creature-main">
                                      <strong>{c.name}</strong>
                                      {c.traits.length > 0 && <div className="sim-muted">{renderStatusText(c.traits.join(' · '), { iconSize: 12 })}</div>}
                                    </div>
                                  </div>
                                </td>
                                <td className="numbers-class-cell"><ClassChip klass={c.klass} /></td>
                                <td className="num">{formatNumber(c.final.health)}</td>
                                <td className="num">{formatNumber(c.final.attack)}</td>
                                <td className="num">{formatNumber(c.final.intelligence)}</td>
                                <td className="num">{formatNumber(c.final.defense)}</td>
                                <td className="num">{formatNumber(c.final.speed)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div className="numbers-mobile-cards numbers-party-cards">
                      {e.combatants.filter((c) => c.side === 'ally').map((c) => {
                        const buildSlot = c.slot != null ? build.party[c.slot] : undefined;
                        const creature = buildSlot?.creatureId ? index.creatureById.get(buildSlot.creatureId) : undefined;
                        return (
                          <article className="numbers-mobile-card" key={`${c.slot}-${c.name}-mobile`}>
                            <div className="numbers-mobile-card-head">
                              <span className="numbers-slot-no">{c.slot != null ? c.slot + 1 : '—'}</span>
                              <CreatureSprite name={c.name} sprite={creature?.sprite ?? null} klass={c.klass} size="xs" className="numbers-mini-sprite" />
                              <strong className="numbers-mobile-card-name">{c.name}</strong>
                              <ClassChip klass={c.klass} />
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
                              {' '}{c.traits.length ? renderStatusText(c.traits.join(' · '), { iconSize: 12 }) : <span className="sim-muted">—</span>}
                            </p>
                            <p className="numbers-mobile-line">
                              <span className="numbers-mobile-label">Kit</span>
                              {' '}{c.artifact ? `Artifact: ${c.artifact}` : 'No Artifact type'} · {c.spellGems.length ? `Gems: ${c.spellGems.join(', ')}` : 'No Spell Gems'}
                            </p>
                          </article>
                        );
                      })}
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
                    {enemyStatsNote && <p className="sim-panel-note numbers-enemy-note">{renderStatusText(enemyStatsNote, { iconSize: 13 })}</p>}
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
                                <div className="numbers-enemy-cell">
                                  <MiniEnemyArt row={row} />
                                  <div className="numbers-creature-main">
                                    <strong>{row.name}</strong>
                                    {row.tags.length > 0 && (
                                      <div className="numbers-enemy-tags">
                                        {row.tags.map((tag) => (
                                          <span key={tag} className={`sim-badge is-${enemyTagTone(tag)}`}>{tag}</span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="numbers-class-cell"><ClassChip klass={row.klass} /></td>
                              <td className="num">{row.level != null ? formatNumber(row.level) : '—'}</td>
                              <td className="numbers-td-wrap">{row.traits.length ? renderStatusText(row.traits.join(' · '), { iconSize: 13 }) : <span className="sim-muted">—</span>}</td>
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
                            <MiniEnemyArt row={row} />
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
                            {' '}{row.traits.length ? renderStatusText(row.traits.join(' · '), { iconSize: 12 }) : <span className="sim-muted">—</span>}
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
              </div>
            )}

            {tab === 'replay' && (
              <div {...tabPanelProps('replay')} className="numbers-tab-panel obs-enter numbers-replay-tab">
                <ReplayPanel
                  key={`replay-${replayRequest.nonce}`}
                  result={result}
                  trace={expectedTrace}
                  rngMode={replayRng}
                  onRngModeChange={setReplayRng}
                  initialEventSeq={replayRequest.seq}
                  title="Battle replay"
                  scenarioLabel={summary.label}
                  buildName={build.name || 'Saved build'}
                  onAssumptions={() => setTab('coverage')}
                  onEventChange={handleReplayEventChange}
                />
              </div>
            )}

            {tab === 'log' && (
              <div {...tabPanelProps('log')}>
                <section className="sim-panel numbers-log-panel" aria-label="Simulated turn log">
                  <div className="numbers-log-head">
                    <div>
                      <h2>Simulated turn log</h2>
                      <p className="numbers-log-meta">
                        Expected run · {filteredLog.length} of {e.log.length} line{e.log.length === 1 ? '' : 's'}
                        {logQuery.trim() ? ` matching “${logQuery.trim()}”` : ''}
                      </p>
                    </div>
                    <div className="search-field numbers-log-search">
                      <Search size={14} aria-hidden="true" />
                      <input
                        type="search"
                        value={logQuery}
                        onChange={(ev) => setLogQuery(ev.target.value)}
                        placeholder="Filter log lines…"
                        aria-label="Filter simulated turn log"
                        autoComplete="off"
                        spellCheck={false}
                      />
                      {logQuery && (
                        <button type="button" className="search-clear" onClick={() => setLogQuery('')} aria-label="Clear log filter">
                          <X size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                  {filteredLog.length === 0 ? (
                    <p className="sim-muted numbers-log-empty">
                      {e.log.length === 0
                        ? 'No log lines recorded for this run.'
                        : 'No log lines match this filter.'}
                    </p>
                  ) : (
                    <div className="sim-log numbers-log-view" role="log" aria-label="Simulated turn log lines">
                      {filteredLog.map((line, i) => {
                        const m = /^(T\d+)\s+([\s\S]*)$/.exec(line);
                        return (
                          <div className="numbers-log-line" key={`${i}-${line.slice(0, 24)}`}>
                            {m ? (
                              <>
                                <span className="numbers-log-turn">{m[1]}</span>
                                <span className="numbers-log-text">{renderStatusText(m[2], { iconSize: 14 })}</span>
                              </>
                            ) : (
                              <span className="numbers-log-text">{renderStatusText(line, { iconSize: 14 })}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}

            {tab === 'advisor' && (
              <div {...tabPanelProps('advisor')}>
                <section className="numbers-advisor-strip" aria-label="Advisor measured next steps" data-measured-count={measuredStrip.length}>
                  <div className="numbers-advisor-head">
                    <div className="numbers-advisor-title">
                      <span className="eyebrow">Advisor · measured next steps</span>
                      <span className="numbers-advisor-sub">From this simulation run only; no extra simulation. Static plan advice lives in Edit.</span>
                    </div>
                    <div className="numbers-advisor-head-links">
                      {lowCoverage && (
                        <button type="button" className="link-btn numbers-advisor-shortcut" onClick={() => setTab('coverage')}>
                          Coverage &amp; unmodeled — {coverageTiers?.modeledPct ?? 0}% modeled · {coverageTiers?.unmodeled ?? 0} unmodeled clause{coverageTiers?.unmodeled === 1 ? '' : 's'} →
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
                          <p className="numbers-advisor-reason">{renderStatusText(item.reason, { iconSize: 13 })}</p>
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
                <p className="numbers-advisor-footnote">
                  The Advisor compares this run against its modeled benchmark; open Coverage to see which clauses are exact, approximate or unmodeled.
                </p>
              </div>
            )}

            {tab === 'coverage' && (
              <div {...tabPanelProps('coverage')} className="numbers-tab-panel obs-enter numbers-coverage-tab">
                {(scenarioWarnings.length > 0 || scenarioUnmodeled.length > 0) && (
                  <section className="numbers-scenario-notes" aria-label="Scenario warnings and documented notes">
                    <h3>Scenario warnings &amp; documented notes</h3>
                    <ul className="sim-cov-list">
                      {scenarioWarnings.map((warning, i) => <li key={`sw-${i}`}><strong>Warning</strong> — {warning}</li>)}
                      {scenarioUnmodeled.map((note, i) => <li key={`su-${i}`}><strong>Documented note</strong> — {note}</li>)}
                    </ul>
                  </section>
                )}
                <Panel className="numbers-cov-panel" kicker="Diagnostics only" title="Modeled coverage & gaps">
                  <CoverageDetailLists coverage={result.coverage} />
                </Panel>
                {showEnemyCoverage && enemyCoverage && enemyCoverageTiers && (
                  <Panel className="numbers-cov-panel numbers-enemy-coverage" kicker="Enemy-side modeling" title={`Enemy coverage & gaps — ${enemyCoverageTiers.exactPct}% exact · ${enemyCoverageTiers.approxPct}% approx · ${enemyCoverageTiers.unmodeledPct}% unmodeled`}>
                    <CoverageDetailLists coverage={enemyCoverage} scope="enemy" />
                  </Panel>
                )}
                <Panel className="numbers-cov-panel numbers-formula-panel" kicker="Assumptions" title={`Modeled formulas & assumptions (${formulaAssumptions.length})`}>
                  {formulaAssumptions.length === 0 ? (
                    <p className="sim-muted">No extra formula assumptions recorded for this run.</p>
                  ) : (
                    <ul className="numbers-formula-list">
                      {formulaAssumptions.map((line, i) => <li key={i}>{line}</li>)}
                    </ul>
                  )}
                </Panel>
              </div>
            )}

            <div className="row-wrap numbers-foot-links">
              <Link to={`/build/${build.id}/optimize`} className="btn btn-sm btn-gold"><FlaskConical size={13} aria-hidden="true" /> Optimize fusion, order &amp; gear</Link>
              <Link to={`/build/${build.id}/compare`} className="btn btn-sm"><Scale size={13} aria-hidden="true" /> Compare with relevant builds</Link>
              <Link to={`/build/${build.id}/playbook`} className="btn btn-sm"><FileText size={13} aria-hidden="true" /> Open Playbook</Link>
            </div>
          </>
        ) : null}
      </div>

      {settingsOpen && (
        <SettingsDrawer
          key={settingsNonce}
          open={settingsOpen}
          onClose={closeSettings}
          options={options}
          onChange={handleSettingsChange}
          returnFocusRef={settingsBtnRef}
        />
      )}
      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}

function consistencyValueTone(result: { expected: SimMetrics; best: SimMetrics; worst: SimMetrics }): 'success' | 'danger' | undefined {
  const value = consistencyPct(result);
  if (value >= 85) return 'success';
  if (value < 50) return 'danger';
  return undefined;
}
