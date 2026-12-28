import {
  AlertTriangle, ArrowDown, ArrowUp, ChevronDown, Info, Plus, RotateCcw, Sparkles, Trash2,
} from 'lucide-react';
import type { ResolvedCompareScenarioPick } from '../../../lib/sim/compareScenarios';
import { COMPARE_MAX_SCENARIO_PICKS } from '../../../lib/sim/compareScenarios';
import { InfoTip } from '../../../components/InfoTip';
import { scenarioPolicyLabel } from './arenaModel';

export function ScenarioSetEditor({
  picks, mode, gateDifficulty, notes, onRepick, onChange, onMove, onRemove, onAdd,
}: {
  picks: ResolvedCompareScenarioPick[];
  mode: 'auto' | 'custom';
  gateDifficulty: number;
  notes: string[];
  onRepick: () => void;
  onChange: (index: number) => void;
  onMove: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
  onAdd: () => void;
}) {
  const full = picks.length >= COMPARE_MAX_SCENARIO_PICKS;
  return (
    <div className="compare-set-editor">
      <div className="compare-set-editor-bar">
        <p className="compare-set-editor-summary">
          <Info size={12} aria-hidden="true" /> {picks.length}/{COMPARE_MAX_SCENARIO_PICKS} benchmark scenarios ·{' '}
          {mode === 'auto' ? 'Auto-picked' : 'Custom set'} · Gate D{gateDifficulty}.
          <InfoTip
            plain
            content="Scenario picks use documented levels (Gate: Ally Lv 100 + difficulty table; realm/master: base hero level); RD is metadata only."
            label="Scenario level details"
          />
        </p>
        <div className="compare-set-editor-actions">
          <button type="button" className="btn btn-sm" onClick={onRepick} aria-label="Reset scenarios to auto-picked benchmarks">
            <Sparkles size={12} aria-hidden="true" /> Re-pick auto
          </button>
          <button type="button" className="btn btn-sm btn-gold" onClick={onAdd} disabled={full}>
            <Plus size={12} aria-hidden="true" /> Add scenario
          </button>
        </div>
      </div>

      {notes.length > 0 && (
        <ul className="compare-scenarios-notes">
          {notes.map((note) => <li key={note}><Info size={12} aria-hidden="true" /> {note}</li>)}
        </ul>
      )}

      <ol className="compare-set-list">
        {picks.map((pick, i) => {
          const policy = scenarioPolicyLabel(pick);
          const allCaveats = [...pick.warnings.map((w) => `Warning: ${w}`), ...pick.caveats];
          return (
            <li
              key={`${pick.key}-${i}`}
              className={`compare-set-row compare-scenario-card is-${pick.profile}${pick.isCurrent ? ' is-current' : ''}`}
              data-scenario-key={pick.key}
              data-scenario-profile={pick.profile}
              aria-label={`Scenario ${i + 1}: ${pick.label}`}
            >
              <div className="compare-set-row-head">
                <span className="compare-scenario-order">{i + 1}</span>
                <div className="compare-set-row-title">
                  <strong className="compare-scenario-name">{pick.label}</strong>
                  <div className="compare-scenario-card-top">
                    <span className="compare-badge is-type">{pick.typeLabel}</span>
                    {pick.isCurrent && <span className="compare-badge is-current">Current</span>}
                    {pick.isAuto && <span className="compare-badge is-auto">Auto-picked</span>}
                    {pick.libraryDef && (
                      <span className={`compare-badge ${pick.libraryDef.statsPolicy === 'data-backed' ? 'is-data' : 'is-proxy'}`}>
                        {policy}
                      </span>
                    )}
                    {pick.isProxy && !pick.libraryDef && <span className="compare-badge is-proxy">Proxy template</span>}
                  </div>
                </div>
              </div>
              <div className="compare-scenario-levels">
                {pick.actorSummary} · {pick.options.horizon} turn{pick.options.horizon === 1 ? '' : 's'} · {pick.options.gearMode === 'max' ? 'Max gear' : 'Benchmark gear'}
                {(pick.options.instability ?? 0) > 0 ? ` · Instability ${pick.options.instability} (fusion approx; properties not simulated)` : ''}
              </div>
              {pick.reasons.length > 0 && (
                <details className="compare-scenario-why">
                  <summary>
                    Why chosen{pick.reasons.length > 1 ? ` (${pick.reasons.length})` : ''}
                    <ChevronDown size={12} aria-hidden="true" />
                  </summary>
                  <ul>
                    {pick.reasons.map((reason, ri) => <li key={ri}>{reason}</li>)}
                    {allCaveats.map((c, ci) => <li key={`c-${ci}`} className="is-caveat">{c}</li>)}
                  </ul>
                </details>
              )}
              {allCaveats.length > 0 && (
                <ul className="compare-scenario-caveats">
                  {allCaveats.slice(0, 2).map((c, ci) => (
                    <li key={ci}><AlertTriangle size={11} aria-hidden="true" /> {c}</li>
                  ))}
                </ul>
              )}
              <div className="compare-scenario-card-actions">
                <button
                  type="button"
                  className="btn btn-sm compare-scenario-action"
                  onClick={() => onChange(i)}
                  aria-label={`Change scenario ${pick.label}`}
                >
                  Change
                </button>
                <button
                  type="button"
                  className="btn btn-sm compare-scenario-action compare-scenario-move"
                  onClick={() => onMove(i, -1)}
                  disabled={i === 0}
                  aria-label={`Move scenario ${pick.label} earlier`}
                >
                  <ArrowUp size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm compare-scenario-action compare-scenario-move"
                  onClick={() => onMove(i, 1)}
                  disabled={i === picks.length - 1}
                  aria-label={`Move scenario ${pick.label} later`}
                >
                  <ArrowDown size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost compare-scenario-action compare-scenario-remove"
                  onClick={() => onRemove(i)}
                  aria-label={`Remove scenario ${pick.label} from comparison`}
                >
                  <Trash2 size={12} aria-hidden="true" /> Remove
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      {picks.length === 0 && (
        <div className="compare-scenarios-empty">
          <Info size={15} aria-hidden="true" />
          <span>No benchmark scenarios selected. Add a scenario or re-pick auto benchmarks.</span>
          <button type="button" className="btn btn-sm btn-gold" onClick={onRepick}>
            <RotateCcw size={12} aria-hidden="true" /> Auto-pick scenarios
          </button>
        </div>
      )}
    </div>
  );
}
