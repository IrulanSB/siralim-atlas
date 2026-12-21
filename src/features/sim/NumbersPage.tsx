import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BarChart3, CheckCircle2, FileText, FlaskConical, Info, Scale, ShieldAlert, Sparkles } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild } from '../../lib/store';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import type { SimOptions } from '../../lib/sim/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { EmptyState } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import '../sim/sim.css';
import './numbers.css';

function StatTile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'warn' }) {
  return (
    <div className={`sim-stat${tone ? ` is-${tone}` : ''}`}>
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function NumbersPage() {
  const { id } = useParams<{ id: string }>();
  const { data, index } = useAppData();
  const build = useBuild(id);
  const [options, setOptions] = useState<SimOptions>(() => loadSimOptions());

  const setSim = (next: SimOptions) => { setOptions(next); saveSimOptions(next); };

  const result = useMemo(() => {
    if (!build) return null;
    return evaluateBuild(build, data, index, options, 'numbers');
  }, [build, data, index, options]);

  if (!build) {
    return (
      <div className="sim-page">
        <EmptyState icon={<BarChart3 size={20} />} title="This build isn’t in your library" action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} /> Back to builds</Link>}>
          It may have been deleted, or it was saved in another browser.
        </EmptyState>
      </div>
    );
  }

  const hasCreatures = build.party.some((s) => s.creatureId);
  const e = result?.expected;
  const maxTurnDamage = e ? Math.max(1, ...e.damagePerTurn) : 1;

  return (
    <div className="numbers-page">
      <BuildWorkspaceNav build={build} />
      <div className="sim-page">
        <header className="sim-head">
          <div>
            <div className="eyebrow">Numbers · simulator</div>
            <h1>{build.name || 'Untitled build'}</h1>
            <p>
              Deterministic expected-value model over {options.horizon} turn{options.horizon === 1 ? '' : 's'} at level {formatNumber(options.level)}.
              Unmodeled effects are listed below, never guessed.
            </p>
          </div>
          <div className="sim-head-actions">
            <Link to={`/build/${build.id}/optimize`} className="btn btn-sm btn-gold"><FlaskConical size={14} /> Optimize</Link>
            <Link to={`/build/${build.id}/compare`} className="btn btn-sm"><Scale size={14} /> Compare</Link>
            <Link to={`/build/${build.id}/playbook`} className="btn btn-sm"><FileText size={14} /> Playbook</Link>
            <Link to={`/build/${build.id}`} className="btn btn-sm btn-ghost"><ArrowLeft size={14} /> Edit</Link>
          </div>
        </header>

        <SimSettingsPanel options={options} onChange={setSim} />

        {!hasCreatures ? (
          <div className="sim-empty">
            <EmptyState icon={<Sparkles size={20} />} title="No creatures in this build yet" action={<Link to={`/build/${build.id}`} className="btn btn-primary">Open the workbench <ArrowRight size={14} /></Link>}>
              Add at least one creature in Edit. Numbers then evaluates stats, damage, statuses and modeled effects for the whole party.
            </EmptyState>
          </div>
        ) : result && e ? (
          <>
            <div className="sim-stats">
              <StatTile label={`Damage · ${options.horizon} turns`} value={formatDamage(e.totalDamage)}
                hint={`expected · worst ${formatDamage(result.worst.totalDamage)} to best ${formatDamage(result.best.totalDamage)}`} />
              <StatTile label="Time to kill" value={e.ttkTurns != null ? `${e.ttkTurns} turn${e.ttkTurns === 1 ? '' : 's'}` : 'Not in horizon'}
                hint={`target HP ${formatDamage(e.targetHp)} · ${formatNumber(e.enemyHpRemainingPct)}% left`} tone={e.ttkTurns === 1 ? 'good' : undefined} />
              <StatTile label="Survivability" value={`${formatNumber(e.teamHpRemainingPct)}%`}
                hint={`team HP left · took ${formatDamage(e.damageTaken)} · ${e.deaths} death${e.deaths === 1 ? '' : 's'}`}
                tone={e.teamHpRemainingPct >= 99 ? 'good' : e.teamHpRemainingPct < 50 ? 'warn' : undefined} />
              <StatTile label="Consistency" value={`${formatNumber(Math.round((result.worst.totalDamage / Math.max(1, e.totalDamage)) * 100))}%`}
                hint="floor vs expected (random procs off vs expected)" />
              <StatTile label="Modeled effects" value={`${result.coverage.pct}%`}
                hint={`${result.coverage.modeled} of ${result.coverage.total} active effects · ${result.coverage.ignored.length} unmodeled`}
                tone={result.coverage.pct >= 85 ? 'good' : result.coverage.pct < 50 ? 'warn' : undefined} />
              <StatTile label="Speed" value={e.firstActor ?? '—'} hint={`Acts first · ${e.allyOrder.join(' → ') || 'no allies'}`} />
            </div>

            <div className="sim-grid">
              <section className="sim-panel" aria-label="Damage over turns">
                <h2>Damage per turn</h2>
                <div className="sim-table-wrap">
                  <table className="sim-table">
                    <thead>
                      <tr>
                        <th>Turn</th><th className="num">Damage</th><th className="num">Damage taken</th>
                        <th className="num">Enemy HP</th><th className="num">Team HP</th>
                      </tr>
                    </thead>
                    <tbody>
                      {e.perTurn.map((pt) => (
                        <tr key={pt.turn}>
                          <td>{pt.turn}</td>
                          <td className="num">{formatNumber(pt.damage)}</td>
                          <td className="num">{formatNumber(pt.damageTaken)}</td>
                          <td className="num">{pt.enemyHpRemainingPct}%</td>
                          <td className="num">{pt.teamHpRemainingPct}%</td>
                        </tr>
                      ))}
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
                  {options.scenario === 'dummy'
                    ? 'Training dummy keeps absorbing the full horizon after defeat so damage totals compare cleanly; time-to-kill is recorded when its HP first reaches zero.'
                    : 'The encounter stops when every enemy is defeated; remaining turns show no further damage.'}
                </p>

                <h3>By source</h3>
                {e.breakdown.length === 0 ? (
                  <p className="sim-panel-note">No modeled damage was dealt. Check the coverage list below for unmodeled effects.</p>
                ) : (
                  <div className="numbers-breakdown">
                    {e.breakdown.slice(0, 12).map((b) => (
                      <div className="sim-bar-row" key={b.source}>
                        <span className="sim-bar-label" title={b.source}>{b.source}</span>
                        <span className="sim-bar-track"><span className="sim-bar-fill" style={{ width: `${Math.max(1, b.pct)}%` }} /></span>
                        <span className="sim-bar-val">{formatDamage(b.amount)} · {b.pct}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="sim-panel" aria-label="Party stats">
                <h2>Party</h2>
                <div className="sim-table-wrap">
                  <table className="sim-table">
                    <thead>
                      <tr><th>Slot</th><th>Creature</th><th>Class</th><th className="num">HP</th><th className="num">Atk</th><th className="num">Int</th><th className="num">Def</th><th className="num">Spd</th></tr>
                    </thead>
                    <tbody>
                      {e.combatants.filter((c) => c.side === 'ally').map((c) => (
                        <tr key={`${c.slot}-${c.name}`}>
                          <td className="num">{c.slot != null ? c.slot + 1 : '—'}</td>
                          <td><strong>{c.name}</strong>{c.traits.length > 0 && <div className="sim-muted">{c.traits.join(' · ')}</div>}</td>
                          <td>{c.klass || '—'}</td>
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

            <details className="sim-details" open={result.coverage.pct < 100}>
              <summary><ShieldAlert size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />Coverage &amp; unmodeled effects — {result.coverage.pct}% modeled ({result.coverage.modeled}/{result.coverage.total})</summary>
              <div className="sim-coverage-grid" style={{ marginTop: 8 }}>
                <div>
                  <h3>Unmodeled ({result.coverage.ignored.length})</h3>
                  {result.coverage.ignored.length === 0 ? (
                    <p className="sim-muted"><CheckCircle2 size={12} /> Every active effect in this build has at least one modeled rule.</p>
                  ) : (
                    <ul className="sim-cov-list">
                      {result.coverage.ignored.map((name) => {
                        const entries = result.coverage.entries.filter((x) => !x.modeled && x.name === name);
                        return <li key={name}><strong>{name}</strong>{entries[0]?.ignored ? ` — ${entries[0].ignored}` : ''}</li>;
                      })}
                    </ul>
                  )}
                </div>
                <div>
                  <h3>Modeled rules in this build</h3>
                  <ul className="sim-cov-list">
                    {result.coverage.entries.filter((x) => x.modeled).map((x, i) => (
                      <li key={`${x.name}-${i}`}><strong>{x.name}</strong> — {x.rules.join('; ')}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </details>

            <details className="sim-details">
              <summary><Info size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />Modeled formulas &amp; assumptions</summary>
              <ul>
                {result.assumptions.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </details>

            <details className="sim-details">
              <summary><FileText size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />Simulated turn log ({e.log.length} lines)</summary>
              <pre className="sim-log">{e.log.join('\n') || 'No events recorded.'}</pre>
            </details>

            <div className="row-wrap" style={{ marginTop: 12 }}>
              <Link to={`/build/${build.id}/optimize`} className="btn btn-primary"><FlaskConical size={14} /> Optimize fusion, order &amp; gear</Link>
              <Link to={`/build/${build.id}/compare`} className="btn"><Scale size={14} /> Compare with relevant builds</Link>
              <Link to={`/build/${build.id}/playbook`} className="btn"><FileText size={14} /> Open Playbook</Link>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
