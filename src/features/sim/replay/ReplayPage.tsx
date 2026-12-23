import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BarChart3, Play } from 'lucide-react';
import { useAppData } from '../../../lib/data';
import { useBuild } from '../../../lib/store';
import { evaluateBuild } from '../../../lib/sim/evaluate';
import { loadSimOptions } from '../../../lib/sim/settings';
import { describeScenario, resolveSimScenario } from '../../../lib/sim/scenarios';
import { BuildWorkspaceNav } from '../../build/BuildWorkspaceNav';
import { EmptyState } from '../../../components/ui';
import { ReplayPanel } from './ReplayPanel';
import { resolveInitialNumbersScenario } from './numbersScenario';
import { parseRngMode, readNumbersUrlState, setSearchParam, writeNumbersUrlState } from './urlState';
import type { ReplayRngMode } from './plan';
import type { SimOptions } from '../../../lib/sim/types';
import './replay.css';

/**
 * Direct replay route shell (`/build/:id/replay?beat=&rng=&scenario=`).
 * Uses the same ReplayPanel as the Numbers Replay tab and Compare/Optimize modal.
 * Route registration lives in App.tsx (shell agent).
 */
export function ReplayPage() {
  const { id } = useParams<{ id: string }>();
  return <ReplayRoute key={id ?? 'missing'} id={id} />;
}

function ReplayRoute({ id }: { id?: string }) {
  const { data, index } = useAppData();
  const build = useBuild(id);
  const location = useLocation();
  const navigate = useNavigate();
  const searchRef = useRef(location.search);
  searchRef.current = location.search;

  const [initial] = useState(() => resolveInitialNumbersScenario({
    baseOptions: loadSimOptions(),
    build,
    buildId: build?.id ?? id ?? '',
    data,
    index,
    routeState: null,
    search: location.search,
  }));
  const [options] = useState<SimOptions>(initial.options);
  const [seekSeq, setSeekSeq] = useState<number | null>(() => readNumbersUrlState(location.search).beat);
  const lastObservedRef = useRef(location.search);
  const lastWrittenRef = useRef<string | null>(null);

  const rng = parseRngMode(readNumbersUrlState(location.search).rng);

  // External URL changes (back/forward, pasted link) re-seek to the beat param.
  useEffect(() => {
    if (location.search === lastObservedRef.current) return;
    lastObservedRef.current = location.search;
    if (location.search === lastWrittenRef.current) return;
    const beat = readNumbersUrlState(location.search).beat;
    if (beat != null) setSeekSeq(beat);
  }, [location.search]);

  const result = useMemo(() => {
    if (!build) return null;
    return evaluateBuild(build, data, index, options, 'numbers');
  }, [build, data, index, options]);

  const resolved = useMemo(() => resolveSimScenario(options, data, index), [options, data, index]);
  const summary = useMemo(() => describeScenario(resolved), [resolved]);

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
          action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Back to Saved builds</Link>}
        >
          This build isn’t in Saved builds. It may have been removed, or saved on another device.
        </EmptyState>
      </div>
    );
  }

  const numbersSearch = writeNumbersUrlState({
    tab: 'replay',
    rng,
    beat: seekSeq,
    scenario: readNumbersUrlState(location.search).scenario,
  });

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
          <Link to={`/build/${build.id}/numbers${numbersSearch}`} className="btn btn-sm">
            <BarChart3 size={13} aria-hidden="true" /> Numbers
          </Link>
        </header>
        {result ? (
          <ReplayPanel
            result={result}
            rngMode={rng}
            onRngModeChange={handleRng}
            showRngSwitch
            title={null}
            scenarioLabel={summary.label}
            buildName={build.name || 'Saved build'}
            initialEventSeq={seekSeq}
            onEventChange={handleEventChange}
          />
        ) : null}
      </div>
    </div>
  );
}
