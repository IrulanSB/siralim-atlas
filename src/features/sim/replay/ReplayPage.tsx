import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BarChart3, Play } from 'lucide-react';
import { useAppData } from '../../../lib/data';
import { useBuild } from '../../../lib/store';
import { evaluateBuild } from '../../../lib/sim/evaluate';
import { loadSimOptions } from '../../../lib/sim/settings';
import { resolveDefaultSimOptions } from '../../../lib/sim/defaults';
import { describeScenario, resolveSimScenario } from '../../../lib/sim/scenarios';
import { BuildWorkspaceNav } from '../../build/BuildWorkspaceNav';
import { EmptyState } from '../../../components/ui';
import { ReplayPanel } from './ReplayPanel';
import {
  applyRunOptionsPatch,
  encodeRunOptionsParam,
  extractRunOptionsPatch,
  readRunOptionsPatchFromSearch,
  resolveReplayRouteOptions,
  writeStoredNumbersRun,
} from './numbersScenario';
import { parseRngMode, readNumbersUrlState, setSearchParam, writeNumbersUrlState } from './urlState';
import { readRunControls } from './runContext';
import { objectiveLabel } from '../../../lib/sim/objectives';
import { SIM_TRACE_FULL_MAX_EVENTS, type SimOptions, type SimResult } from '../../../lib/sim/types';
import type { ReplayRngMode } from './plan';
import './replay.css';

/**
 * Direct replay route shell (`/build/:id/replay?run=&beat=&rng=&scenario=`).
 * Restores the full run context from Numbers (`run=` token or session) and
 * evaluates with those exact options. Uses the same ReplayPanel as the Numbers
 * Replay tab and Compare/Optimize modal.
 */
export function ReplayPage() {
  const { id } = useParams<{ id: string }>();
  return <ReplayRoute key={id ?? 'missing'} id={id} />;
}

function sameRunOptions(a: SimOptions, b: SimOptions): boolean {
  try {
    return JSON.stringify(extractRunOptionsPatch(a)) === JSON.stringify(extractRunOptionsPatch(b));
  } catch {
    return false;
  }
}

function ReplayRoute({ id }: { id?: string }) {
  const { data, index } = useAppData();
  const build = useBuild(id);
  const location = useLocation();
  const navigate = useNavigate();
  const searchRef = useRef(location.search);
  searchRef.current = location.search;

  const [initial] = useState(() => resolveReplayRouteOptions({
    baseOptions: resolveDefaultSimOptions(loadSimOptions(), build, data),
    build,
    buildId: build?.id ?? id ?? '',
    data,
    index,
    search: location.search,
  }));
  const [options, setOptions] = useState<SimOptions>(initial.options);
  const [seekSeq, setSeekSeq] = useState<number | null>(() => readNumbersUrlState(location.search).beat);
  const lastObservedRef = useRef(location.search);
  const lastWrittenRef = useRef<string | null>(null);

  const rng = parseRngMode(readNumbersUrlState(location.search).rng);

  // Keep the session run context aligned with the direct replay route.
  useEffect(() => {
    if (build) writeStoredNumbersRun(build.id, options);
  }, [build, options]);

  // External URL changes (back/forward, pasted link) re-seek / restore run context.
  useEffect(() => {
    if (location.search === lastObservedRef.current) return;
    lastObservedRef.current = location.search;
    if (location.search === lastWrittenRef.current) return;
    const beat = readNumbersUrlState(location.search).beat;
    if (beat != null) setSeekSeq(beat);
    const runPatch = readRunOptionsPatchFromSearch(location.search);
    if (runPatch) {
      const merged = applyRunOptionsPatch(loadSimOptions(), runPatch);
      setOptions((cur) => (sameRunOptions(cur, merged) ? cur : merged));
    }
  }, [location.search]);

  const result = useMemo(() => {
    if (!build) return null;
    return evaluateBuild(build, data, index, options, 'numbers');
  }, [build, data, index, options]);

  const resolved = useMemo(() => resolveSimScenario(options, data, index), [options, data, index]);
  const summary = useMemo(() => describeScenario(resolved), [resolved]);

  const loadFullTrace = useCallback((): Promise<SimResult | null> => new Promise((resolve) => {
    if (!build) { resolve(null); return; }
    // Defer so the loading state paints; same options + seed key, higher trace cap.
    window.setTimeout(() => {
      try {
        resolve(evaluateBuild(build, data, index, { ...options, traceLimit: SIM_TRACE_FULL_MAX_EVENTS }, 'numbers'));
      } catch {
        resolve(null);
      }
    }, 30);
  }), [build, data, index, options]);

  const replaceSearch = useCallback((nextSearch: string) => {
    lastWrittenRef.current = nextSearch;
    lastObservedRef.current = nextSearch;
    navigate({ pathname: location.pathname, search: nextSearch, hash: location.hash }, { replace: true });
  }, [location.pathname, location.hash, navigate]);

  const handleRng = useCallback((mode: ReplayRngMode) => {
    replaceSearch(setSearchParam(searchRef.current, 'rng', mode === 'expected' ? null : mode));
  }, [replaceSearch]);

  const handleEventChange = useCallback((_beatIndex: number, seq: number) => {
    const beat = readNumbersUrlState(searchRef.current).beat;
    if (beat === seq) return;
    replaceSearch(setSearchParam(searchRef.current, 'beat', String(seq)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replaceSearch]);

  if (!build) {
    return (
      <div className="sim-page">
        <EmptyState
          icon={<BarChart3 size={20} />}
          title="Build not found"
          action={<Link to="/builds" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Back to Saved builds</Link>}
        >
          This build isn’t in Saved builds. It may have been removed, or saved on another device.
        </EmptyState>
      </div>
    );
  }

  const original = readNumbersUrlState(location.search);
  const runToken = encodeRunOptionsParam(options);
  const numbersSearch = writeNumbersUrlState({
    tab: 'replay',
    rng,
    beat: seekSeq,
    scenario: original.scenario ?? undefined,
    run: runToken,
  });
  const controls = readRunControls(options);
  const objectiveText = objectiveLabel(controls.objective, controls.survivalTurns);

  return (
    <div className="numbers-page replay-page">
      <BuildWorkspaceNav build={build} />
      <div className="sim-page numbers-shell replay-page-shell">
        <header className="replay-page-head">
          <div className="replay-page-title">
            <span className="obs-kicker"><Play size={11} aria-hidden="true" /> Replay</span>
            <h1>{build.name || 'Saved build'}</h1>
            <span className="replay-page-scenario">{summary.label}</span>
          </div>
          <div className="replay-page-actions">
            <span className="replay-page-context" aria-label="Run context">
              <span className="replay-context-chip">{options.horizon} turn{options.horizon === 1 ? '' : 's'} horizon</span>
              <span className="replay-context-chip">Objective {objectiveText}</span>
              {controls.difficulty > 0 && <span className="replay-context-chip">Difficulty {controls.difficulty}</span>}
              {controls.instability > 0 && <span className="replay-context-chip">Instability {controls.instability} · fusion approx; properties not simulated</span>}
              <span className="replay-context-chip">{options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'}</span>
              {initial.restoredFromRunParam && <span className="replay-context-chip is-restored">Run context preserved</span>}
            </span>
            <Link to={`/build/${build.id}/numbers${numbersSearch}`} className="btn btn-sm">
              <BarChart3 size={13} aria-hidden="true" /> Numbers
            </Link>
          </div>
        </header>
        {result ? (
          <ReplayPanel
            result={result}
            resolved={resolved}
            rngMode={rng}
            onRngModeChange={handleRng}
            showRngSwitch
            showInstability={false}
            title={null}
            scenarioLabel={summary.label}
            buildName={build.name || 'Saved build'}
            initialEventSeq={seekSeq}
            onEventChange={handleEventChange}
            onLoadFullTrace={loadFullTrace}
          />
        ) : null}
      </div>
    </div>
  );
}
