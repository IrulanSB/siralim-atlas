import { useMemo } from 'react';
import { formatDamage } from '../../../lib/sim/evaluate';
import { CurveChart, ChartLegend, ContributionBars, TurnBarsChart } from './CombatCharts';
import { buildReplayInsights } from './insights';
import type { ReplayPlan } from './plan';
import './replay.css';

/**
 * Compact trace-truth charts inside the replay panel:
 * HP by turn, per-turn damage recap, top actor contribution.
 * Everything follows the currently selected RNG mode trace (plan).
 */
export function ReplayInsights({ plan }: { plan: ReplayPlan }) {
  const insights = useMemo(() => buildReplayInsights(plan), [plan]);
  if (!insights.hasTrace) return null;

  const hpSeries = [
    { key: 'ally', label: 'Ally HP', tone: 'ally' as const, values: insights.hpByTurn.map((p) => p.allyPct) },
    { key: 'enemy', label: 'Enemy HP', tone: 'enemy' as const, values: insights.hpByTurn.map((p) => p.enemyPct) },
  ];
  const damageSeries = [
    { key: 'dealt', label: 'Dealt', tone: 'gold' as const, values: insights.turnDamage.map((t) => t.dealt) },
    { key: 'taken', label: 'Taken', tone: 'enemy' as const, values: insights.turnDamage.map((t) => t.taken) },
  ];
  const actorRows = insights.damageByActor.slice(0, 6).map((actor) => ({
    key: actor.key,
    label: actor.name,
    value: actor.amount,
    tone: actor.side === 'ally' ? ('ally' as const) : ('enemy' as const),
    meta: `${actor.pct}%`,
  }));

  return (
    <section className="replay-insights" aria-label="Replay visual summary">
      <div className="replay-insight-card">
        <div className="replay-insight-head">
          <span>HP by turn</span>
          <span className="replay-insight-meta">avg lane %</span>
        </div>
        <CurveChart
          series={hpSeries}
          turns={insights.turns}
          height={62}
          includeStart
          ariaLabel={`Average lane HP by turn from 100% start: ${hpSeries[0]!.values.map((v, i) => `T${insights.turns[i]} ally ${v}% enemy ${hpSeries[1]!.values[i]}%`).join('; ')}`}
        />
        <ChartLegend items={[
          { key: 'ally', label: 'Ally HP', tone: 'ally' },
          { key: 'enemy', label: 'Enemy HP', tone: 'enemy' },
        ]} />
      </div>

      <div className="replay-insight-card">
        <div className="replay-insight-head">
          <span>Damage by turn</span>
          <span className="replay-insight-meta">trace events</span>
        </div>
        <TurnBarsChart
          series={damageSeries}
          turns={insights.turns}
          height={54}
          formatValue={formatDamage}
          ariaLabel="Damage dealt and taken by turn from the replay trace"
        />
        <div className="replay-insight-totals">
          <span>Dealt <strong>{formatDamage(insights.totals.damageDealt)}</strong></span>
          <span>Taken <strong>{formatDamage(insights.totals.damageTaken)}</strong></span>
          <span>Healed <strong>{formatDamage(insights.totals.healing)}</strong></span>
        </div>
      </div>

      <div className="replay-insight-card">
        <div className="replay-insight-head">
          <span>Top actors</span>
          <span className="replay-insight-meta">trace damage</span>
        </div>
        <ContributionBars
          rows={actorRows}
          format={formatDamage}
          ariaLabel="Damage dealt by actor from the replay trace"
          emptyText="No damage events in this trace."
        />
      </div>

      {insights.truncated && (
        <p className="replay-insights-note">Partial trace — later events were not captured.</p>
      )}
    </section>
  );
}
