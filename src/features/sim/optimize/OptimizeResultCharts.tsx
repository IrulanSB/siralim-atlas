import type { OptimizerCandidateResultV2, OptimizerResultV2 } from '../../../lib/sim/optimizerTypes';
import { InfoTip } from '../../../components/InfoTip';
import {
  useContextMenu, useContextMenuTrigger, menuItem, type UseContextMenuApi,
} from '../../../components/ContextMenu';
import { copyTextToClipboard } from '../../../lib/submissions';
import { fmtPct, fmtScore, pctDelta } from './optimizeUi';

export interface ScoreAnatomyProps {
  result: OptimizerResultV2;
  view: OptimizerCandidateResultV2;
  rows: OptimizerCandidateResultV2[];
  onSelect: (candidate: OptimizerCandidateResultV2) => void;
  pins?: Set<string>;
  onTogglePin?: (sig: string) => void;
  onSave?: (candidate: OptimizerCandidateResultV2) => void;
  menuApi?: UseContextMenuApi;
}

interface LadderRow {
  candidate: OptimizerCandidateResultV2;
  accepted: boolean;
  selected: boolean;
  widthPct: number;
  delta: string;
}

const MAX_LADDER_ROWS = 9;

function ladderRows(rows: OptimizerCandidateResultV2[], view: OptimizerCandidateResultV2): LadderRow[] {
  const sorted = [...rows].sort((a, b) => a.rank - b.rank);
  const bestScore = Math.max(0, ...sorted.map((r) => (Number.isFinite(r.score) ? r.score : 0)));
  const maxScore = Math.max(bestScore, 1e-9);
  let shown = sorted;
  if (sorted.length > MAX_LADDER_ROWS) {
    shown = sorted.slice(0, MAX_LADDER_ROWS - 1);
    if (!shown.some((r) => r.signature === view.signature)) {
      const selected = sorted.find((r) => r.signature === view.signature);
      if (selected) shown = [...shown, selected];
      else shown = sorted.slice(0, MAX_LADDER_ROWS);
    }
  }
  const best = sorted[0] ?? null;
  return shown.map((candidate) => {
    const score = Number.isFinite(candidate.score) ? candidate.score : 0;
    const delta = best && candidate.signature !== best.signature ? pctDelta(score, best.score) : '';
    return {
      candidate,
      accepted: candidate.signature === best?.signature,
      selected: candidate.signature === view.signature,
      widthPct: Math.max(score > 0 ? 2 : 0, Math.min(100, (score / maxScore) * 100)),
      delta,
    };
  });
}

function ScoreLadderRow({
  candidate, accepted, selected, widthPct, delta, menuApi, pins, onSelect, onTogglePin, onSave,
}: {
  candidate: OptimizerCandidateResultV2;
  accepted: boolean;
  selected: boolean;
  widthPct: number;
  delta: string;
  menuApi: UseContextMenuApi;
  pins?: Set<string>;
  onSelect: (candidate: OptimizerCandidateResultV2) => void;
  onTogglePin?: (sig: string) => void;
  onSave?: (candidate: OptimizerCandidateResultV2) => void;
}) {
  const score = Number.isFinite(candidate.score) ? candidate.score : 0;
  const pinned = pins?.has(candidate.signature) === true;
  const trigger = useContextMenuTrigger(menuApi, () => {
    const items = [
      menuItem('select-candidate', selected ? `Viewing candidate #${candidate.rank}` : `View candidate #${candidate.rank}`, () => onSelect(candidate), { disabled: selected }),
      ...(onTogglePin
        ? [menuItem('toggle-pin', pinned ? `Unpin candidate #${candidate.rank}` : `Pin candidate #${candidate.rank}`, () => onTogglePin(candidate.signature))]
        : []),
      ...(onSave
        ? [menuItem('save-candidate', `Save candidate #${candidate.rank} as new build`, () => onSave(candidate))]
        : []),
      menuItem('copy-candidate', 'Copy score summary', () => {
        void copyTextToClipboard(`#${candidate.rank} ${candidate.label} — score ${fmtScore(score)}`);
      }),
    ];
    return items;
  });
  return (
    <button
      type="button"
      className={`opt-ladder-row${accepted ? ' is-accepted' : ' is-alternative'}${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      aria-label={`${accepted ? 'Accepted result' : 'Alternative'} candidate #${candidate.rank}, score ${fmtScore(score)}${delta ? ` (${delta} vs accepted)` : ''}${selected ? ', currently viewing' : ''}. Show candidate.`}
      onClick={() => onSelect(candidate)}
      {...trigger}
    >
      <span className="opt-ladder-rank">#{candidate.rank}</span>
      <span className="opt-ladder-track" aria-hidden="true">
        <span className="opt-ladder-fill" style={{ width: `${widthPct}%` }} />
      </span>
      <span className="opt-ladder-val">
        <strong>{fmtScore(score)}</strong>
        {delta && <em>{delta}</em>}
      </span>
      <span className="opt-ladder-tag">{selected ? 'Viewing' : accepted ? 'Accepted' : 'Alt'}</span>
    </button>
  );
}

/**
 * Visual result anatomy: real candidate score ladder (accepted best vs alternatives)
 * and the selected candidate's actual weighted objective breakdown.
 */
export function ScoreAnatomy({
  result, view, rows, onSelect, pins, onTogglePin, onSave, menuApi,
}: ScoreAnatomyProps) {
  const localMenu = useContextMenu();
  const menu = menuApi ?? localMenu;
  const ladder = ladderRows(rows, view);
  const shownCount = ladder.length;
  const totalCount = rows.length;
  const components = view.scoreBreakdown ?? [];
  const active = components.filter((c) => c.weight > 0 || c.contribution > 0);
  const maxContribution = Math.max(0, ...active.map((c) => c.contribution));
  const weightTotal = components.reduce((sum, c) => sum + Math.max(0, c.weight), 0);
  const shareFor = (bench: string) => {
    if (weightTotal <= 0) return 0;
    const part = components
      .filter((c) => c.benchmark === bench)
      .reduce((sum, c) => sum + Math.max(0, c.weight), 0);
    return Math.max(0, Math.min(100, (part / weightTotal) * 100));
  };
  const dummyShare = shareFor('dummy');
  const enemyShare = shareFor('enemy');
  const acqShare = shareFor('acquisition');
  const objectiveScore = view.metrics.objectiveScore
    ?? components.reduce((sum, c) => sum + c.contribution, 0);
  const policyDelta = view.score - objectiveScore;
  const enemyMetrics = view.benchmarks.enemy.metrics;
  const worstHp = enemyMetrics.worstSurvivabilityPct;
  const worstDeaths = enemyMetrics.worstDeaths;

  return (
    <section className="opt-block opt-anatomy-block" aria-label="Score anatomy charts">
      <div className="opt-block-head">
        <div className="opt-block-head-main">
          <span className="obs-kicker">Visual breakdown</span>
          <h2>Score anatomy</h2>
        </div>
        <span className="opt-panel-meta">
          #{view.rank} {view.label}
        </span>
      </div>

      <div className="opt-anatomy-grid">
        <div className="opt-anatomy-chart" aria-label="Score ladder — accepted vs alternatives">
          <div className="opt-anatomy-head">
            <h3>Accepted vs alternatives</h3>
            <span>
              Weighted score · showing {shownCount} of {totalCount} candidate{totalCount === 1 ? '' : 's'}
            </span>
          </div>
          <div className="opt-ladder" role="group" aria-label="Ranked candidates by weighted score">
            {ladder.map(({ candidate, accepted, selected, widthPct, delta }) => (
              <ScoreLadderRow
                key={`${candidate.rank}-${candidate.signature}`}
                candidate={candidate}
                accepted={accepted}
                selected={selected}
                widthPct={widthPct}
                delta={delta}
                menuApi={menu}
                pins={pins}
                onSelect={onSelect}
                onTogglePin={onTogglePin}
                onSave={onSave}
              />
            ))}
          </div>
          <div className="opt-chart-key">
            <span><i className="is-accepted" aria-hidden="true" />Accepted #1 (best)</span>
            <span><i className="is-alternative" aria-hidden="true" />Alternatives (not selected)</span>
            <span><i className="is-selected" aria-hidden="true" />Viewing</span>
          </div>
        </div>

        <div className="opt-anatomy-chart" aria-label="Objective breakdown for the selected candidate">
          <div className="opt-anatomy-head">
            <h3>Objective breakdown</h3>
          </div>
          {weightTotal > 0 && (
            <div className="opt-share" aria-label="Scoring weight share by benchmark">
              <div className="opt-share-bar" aria-hidden="true">
                {dummyShare > 0 && <span className="is-dummy" style={{ width: `${dummyShare}%` }} />}
                {enemyShare > 0 && <span className="is-enemy" style={{ width: `${enemyShare}%` }} />}
                {acqShare > 0 && <span className="is-acq" style={{ width: `${acqShare}%` }} />}
              </div>
              <div className="opt-share-key">
                <span><i className="is-dummy" aria-hidden="true" />Dummy {Math.round(dummyShare)}%</span>
                <span><i className="is-enemy" aria-hidden="true" />Enemy {Math.round(enemyShare)}%</span>
                {acqShare > 0.5 && <span><i className="is-acq" aria-hidden="true" />Cost {Math.round(acqShare)}%</span>}
                <span className="opt-share-total">Total weight {fmtScore(weightTotal)}</span>
              </div>
            </div>
          )}
          {active.length === 0 ? (
            <p className="sim-panel-note">No weighted objective components for this candidate.</p>
          ) : (
            <div className="opt-breakdown-bars">
              {active.map((c) => {
                const width = maxContribution > 0
                  ? Math.max(c.contribution > 0 ? 2 : 0, Math.min(100, (c.contribution / maxContribution) * 100))
                  : 0;
                return (
                  <div className={`opt-breakdown-row is-${c.benchmark}`} key={c.key}>
                    <InfoTip
                      plain
                      placement="top"
                      triggerClassName="opt-breakdown-label"
                      label={`${c.label} detail`}
                      content={`${c.label}: ${c.detail}`}
                    >
                      <strong>{c.label}</strong>
                      <em>w {fmtScore(c.weight)} × q {c.quality.toFixed(2)}</em>
                    </InfoTip>
                    <span className="opt-breakdown-track" aria-hidden="true">
                      <span className="opt-breakdown-fill" style={{ width: `${width}%` }} />
                    </span>
                    <span className="opt-breakdown-val">{fmtScore(c.contribution)}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="opt-anatomy-foot">
            <span>Objective <strong>{fmtScore(objectiveScore)}</strong></span>
            {Math.abs(policyDelta) > 0.005 && (
              <span className="opt-anatomy-policy">Policy adjustment <strong>{policyDelta > 0 ? '+' : ''}{fmtScore(policyDelta)}</strong></span>
            )}
            <span>Weighted score <strong>{fmtScore(view.score)}</strong></span>
            {(worstHp != null || worstDeaths != null) && (
              <span className="opt-anatomy-worst">
                Worst-case enemy run{' '}
                {worstHp != null && <strong>{fmtPct(worstHp)}% team HP</strong>}
                {worstDeaths != null && <> · <strong>{worstDeaths} death{worstDeaths === 1 ? '' : 's'}</strong></>}
              </span>
            )}
          </div>
        </div>
      </div>
      {result.infeasible ? <p className="opt-anatomy-note">This run was infeasible.</p> : null}
      {menuApi ? null : localMenu.menu}
    </section>
  );
}

export default ScoreAnatomy;
