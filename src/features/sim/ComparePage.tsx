import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, BarChart3, CheckCircle2, ExternalLink, FlaskConical, Info, Plus, Scale, Search, Trophy, X,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild, useBuilds } from '../../lib/store';
import { communityEntry, myBuildEntry, suggestRelevantLibrary, type CompareEntry } from '../../lib/compare';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { loadSimOptions, saveSimOptions } from '../../lib/sim/settings';
import type { SimOptions, SimResult } from '../../lib/sim/types';
import type { Build } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { SimSettingsPanel } from '../sim/SimSettingsPanel';
import { EmptyState } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import '../sim/sim.css';
import './compare.css';

function avgSpeed(result: SimResult): number {
  const allies = result.expected.combatants.filter((c) => c.side === 'ally');
  if (!allies.length) return 0;
  return allies.reduce((s, c) => s + c.final.speed, 0) / allies.length;
}

function slotLine(slot: Build['party'][number] | undefined, creatureName: (id: string | null) => string, traitName: (id: string | null) => string): string {
  if (!slot?.creatureId) return '— empty —';
  const f = slot.fusionId ? ` + ${creatureName(slot.fusionId)}` : '';
  const at = slot.artifactTraitId ? ` · ${traitName(slot.artifactTraitId)}` : '';
  return `${creatureName(slot.creatureId)}${f}${at}`;
}

function coverageShort(result: SimResult): string {
  const c = result.coverage;
  if (c.total === 0) return 'No active effects';
  return `${c.modeled}/${c.total} modeled (${c.pct}%)${c.ignored.length ? ` · unmodeled: ${c.ignored.slice(0, 3).join(', ')}${c.ignored.length > 3 ? '…' : ''}` : ''}`;
}

export function ComparePage() {
  const { id } = useParams<{ id?: string }>();
  const { data, index } = useAppData();
  const { builds, createBuild } = useBuilds();
  const navigate = useNavigate();
  const anchorBuild = useBuild(id);
  const [options, setOptions] = useState<SimOptions>(() => loadSimOptions());
  const [selected, setSelected] = useState<CompareEntry[]>([]);
  const [libQuery, setLibQuery] = useState('');
  const [libSpec, setLibSpec] = useState('all');
  const [pickerTab, setPickerTab] = useState<'suggested' | 'library' | 'mine'>('suggested');
  const [notice, setNotice] = useState<string | null>(null);
  const autoPicked = useRef(false);

  const setSim = (next: SimOptions) => { setOptions(next); saveSimOptions(next); };

  useEffect(() => {
    if (id && anchorBuild) {
      setSelected((prev) => {
        const anchorKey = `mine:${anchorBuild.id}`;
        const rest = prev.filter((e) => e.key !== anchorKey && e.key !== `lib:${anchorBuild.originCommunityId ?? ''}`);
        return [myBuildEntry(anchorBuild), ...rest].slice(0, 3);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, anchorBuild?.id]);

  // Global /compare: start from the most recently updated saved build if there is one.
  useEffect(() => {
    if (id || autoPicked.current || builds.length === 0) return;
    autoPicked.current = true;
    const latest = [...builds].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))[0];
    setSelected([myBuildEntry(latest)]);
  }, [id, builds]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2800);
    return () => window.clearTimeout(t);
  }, [notice]);

  const anchorEntry = selected[0] ?? null;
  const suggestions = useMemo(() => {
    if (!anchorEntry) return [];
    return suggestRelevantLibrary(anchorEntry.build, data, index, 6);
  }, [anchorEntry, data, index]);

  const selectedLibraryIds = useMemo(() => new Set(selected.map((e) => e.record?.id).filter(Boolean) as string[]), [selected]);
  const selectedKeys = useMemo(() => new Set(selected.map((e) => e.key)), [selected]);

  const addEntry = (entry: CompareEntry) => {
    if (selectedKeys.has(entry.key)) return;
    if (selected.length >= 3) { setNotice('Compare holds up to 3 builds — remove one first.'); return; }
    setSelected((prev) => [...prev, entry]);
  };
  const removeEntry = (key: string) => {
    if (id && selected[0]?.key === key) return; // anchor stays on the per-build Compare route
    setSelected((prev) => prev.filter((e) => e.key !== key));
  };

  const evaluations = useMemo(() => {
    const out = new Map<string, SimResult>();
    for (const entry of selected) {
      try {
        out.set(entry.key, evaluateBuild(entry.build, data, index, options, 'compare'));
      } catch {
        // An invalid/empty build should not crash the Compare page; it will show as zeroed metrics.
      }
    }
    return out;
  }, [selected, data, index, options]);

  const anySuggestions = suggestions.filter((s) => !selectedLibraryIds.has(s.record.id));
  const library = data.communityBuilds.builds;
  const specList = useMemo(() => [...new Set(library.map((b) => b.specName ?? 'Any specialization'))].sort(), [library]);
  const filteredLibrary = useMemo(() => {
    const q = libQuery.trim().toLowerCase();
    return library.filter((b) => {
      if (selectedLibraryIds.has(b.id)) return false;
      const spec = b.specName ?? 'Any specialization';
      if (libSpec !== 'all' && spec !== libSpec) return false;
      if (!q) return true;
      return `${b.name} ${b.buildName} ${b.author} ${spec} ${b.stageLabel} ${b.description}`.toLowerCase().includes(q);
    }).slice(0, 40);
  }, [library, libQuery, libSpec, selectedLibraryIds]);
  const unselectedMy = useMemo(() => builds.filter((b) => !selectedKeys.has(`mine:${b.id}`)).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')), [builds, selectedKeys]);

  if (id && !anchorBuild) {
    return (
      <div className="sim-page">
        <EmptyState icon={<Scale size={20} />} title="This build isn’t in your library" action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} /> Back to builds</Link>}>
          It may have been deleted, or it was saved in another browser.
        </EmptyState>
      </div>
    );
  }

  const entries = selected;
  const hasTwo = entries.length >= 2;

  const metricRows: { key: string; label: string; dir: 'max' | 'min' | 'none'; raw: (number | null)[]; text: string[] }[] = [
    { key: 'exp', label: 'Expected damage', dir: 'max', raw: entries.map((e) => evaluations.get(e.key)?.expected.totalDamage ?? null), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? formatDamage(r.expected.totalDamage) : '—'; }) },
    { key: 'best', label: 'Best-case damage', dir: 'max', raw: entries.map((e) => evaluations.get(e.key)?.best.totalDamage ?? null), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? formatDamage(r.best.totalDamage) : '—'; }) },
    { key: 'worst', label: 'Worst-case damage', dir: 'max', raw: entries.map((e) => evaluations.get(e.key)?.worst.totalDamage ?? null), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? formatDamage(r.worst.totalDamage) : '—'; }) },
    { key: 'ttk', label: 'Turns to kill', dir: 'min', raw: entries.map((e) => { const r = evaluations.get(e.key); return r ? (r.expected.ttkTurns ?? 999) : null; }), text: entries.map((e) => { const r = evaluations.get(e.key); if (!r) return '—'; return r.expected.ttkTurns != null ? `${r.expected.ttkTurns} turn${r.expected.ttkTurns === 1 ? '' : 's'}` : `>${options.horizon}`; }) },
    { key: 'surv', label: 'Team HP left', dir: 'max', raw: entries.map((e) => evaluations.get(e.key)?.expected.teamHpRemainingPct ?? null), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? `${r.expected.teamHpRemainingPct}%` : '—'; }) },
    { key: 'taken', label: 'Damage taken', dir: 'min', raw: entries.map((e) => evaluations.get(e.key)?.expected.damageTaken ?? null), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? formatDamage(r.expected.damageTaken) : '—'; }) },
    { key: 'heal', label: 'Healing done', dir: 'max', raw: entries.map((e) => evaluations.get(e.key)?.expected.healingDone ?? null), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? formatDamage(r.expected.healingDone) : '—'; }) },
    { key: 'deaths', label: 'Deaths', dir: 'min', raw: entries.map((e) => evaluations.get(e.key)?.expected.deaths ?? null), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? String(r.expected.deaths) : '—'; }) },
    { key: 'cons', label: 'Consistency (floor / expected)', dir: 'max', raw: entries.map((e) => { const r = evaluations.get(e.key); return r ? (r.expected.totalDamage > 0 ? r.worst.totalDamage / r.expected.totalDamage : 0) : null; }), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? `${Math.round((r.worst.totalDamage / Math.max(1, r.expected.totalDamage)) * 100)}%` : '—'; }) },
    { key: 'cov', label: 'Modeled coverage', dir: 'max', raw: entries.map((e) => evaluations.get(e.key)?.coverage.pct ?? null), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? `${r.coverage.pct}%` : '—'; }) },
    { key: 'speed', label: 'Average party Speed', dir: 'max', raw: entries.map((e) => { const r = evaluations.get(e.key); return r ? Math.round(avgSpeed(r)) : null; }), text: entries.map((e) => { const r = evaluations.get(e.key); return r ? formatNumber(Math.round(avgSpeed(r))) : '—'; }) },
    { key: 'first', label: 'Acts first', dir: 'none', raw: entries.map(() => null), text: entries.map((e) => evaluations.get(e.key)?.expected.firstActor ?? '—') },
  ];

  const bestIndex = (row: { dir: 'max' | 'min' | 'none'; raw: (number | null)[] }): number => {
    if (row.dir === 'none' || row.raw.every((v) => v == null)) return -1;
    let best = -1; let bestVal: number | null = null;
    row.raw.forEach((v, i) => {
      if (v == null) return;
      if (bestVal == null || (row.dir === 'max' ? v > bestVal : v < bestVal)) { bestVal = v; best = i; }
    });
    // Avoid awarding "best" for a 0-vs-0 tie or when fewer than 2 finite values exist.
    const finite = row.raw.filter((v) => v != null) as number[];
    if (finite.length < 2 || new Set(finite).size < 2) return -1;
    return best;
  };

  const breakdownSources = useMemo(() => {
    const totals = new Map<string, number>();
    for (const entry of entries) {
      const r = evaluations.get(entry.key);
      for (const b of r?.expected.breakdown ?? []) totals.set(b.source, Math.max(totals.get(b.source) ?? 0, b.amount));
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([s]) => s);
  }, [entries, evaluations]);

  return (
    <div className="compare-page">
      {id && anchorBuild ? (
        <BuildWorkspaceNav build={anchorBuild} />
      ) : (
        <header className="compare-topbar">
          <div className="compare-topbar-inner">
            <Link to="/" className="btn btn-sm btn-ghost"><ArrowLeft size={14} /> Builds</Link>
            <span className="compare-topbar-title">Compare</span>
            <span className="compare-topbar-note">Up to 3 builds · My builds + 334 community builds</span>
          </div>
        </header>
      )}
      <div className="sim-page">
        <header className="sim-head">
          <div>
            <div className="eyebrow">Compare · same simulator, same assumptions</div>
            <h1>{id && anchorBuild ? `Compare ${anchorBuild.name || 'build'}` : 'Compare builds'}</h1>
            <p>
              Add up to three builds. Relevant community library builds are suggested from the first build by specialization, shared creatures/traits
              and similar stage / Realm Depth; you can also pick any build from My builds or the full library.
            </p>
          </div>
          <div className="sim-head-actions">
            {id && anchorBuild && (
              <>
                <Link to={`/build/${anchorBuild.id}/numbers`} className="btn btn-sm"><BarChart3 size={14} /> Numbers</Link>
                <Link to={`/build/${anchorBuild.id}/optimize`} className="btn btn-sm"><FlaskConical size={14} /> Optimize</Link>
                <Link to={`/build/${anchorBuild.id}`} className="btn btn-sm btn-ghost"><ArrowLeft size={14} /> Edit</Link>
              </>
            )}
            {!id && (
              <Link to="/" className="btn btn-sm btn-ghost"><ArrowLeft size={14} /> All builds</Link>
            )}
          </div>
        </header>

        <SimSettingsPanel options={options} onChange={setSim} compact />

        <div className="compare-picked" aria-label="Selected builds">
          {entries.length === 0 ? (
            <p className="sim-muted">No builds selected yet. Pick a build below or from the library suggestions.</p>
          ) : entries.map((entry, i) => {
            const rec = entry.record;
            const isAnchor = !!id && i === 0;
            return (
              <div className={`compare-chip${i >= 0 ? ` is-slot-${i}` : ''}`} key={entry.key}>
                <div className="compare-chip-body">
                  <strong>{entry.name}</strong>
                  <span>{entry.subtitle}{rec?.stageLabel ? ` · ${rec.stageLabel}` : rec ? ` · ${rec.stageLabel}` : ''}</span>
                  {rec && (
                    <span className="compare-chip-links">
                      <a href={rec.sourceUrl} target="_blank" rel="noreferrer noopener">Original post <ExternalLink size={10} /></a>
                      <a href={rec.plannerUrl} target="_blank" rel="noreferrer noopener">Planner link <ExternalLink size={10} /></a>
                    </span>
                  )}
                </div>
                {!isAnchor ? (
                  <button type="button" className="icon-btn" aria-label={`Remove ${entry.name} from comparison`} title="Remove" onClick={() => removeEntry(entry.key)}><X size={14} /></button>
                ) : (
                  <span className="sim-pill">Starting build</span>
                )}
              </div>
            );
          })}
        </div>

        {entries.length < 3 && (
          <section className="compare-picker">
            <div className="compare-picker-tabs" role="tablist" aria-label="Add a build to compare">
              <button type="button" role="tab" aria-selected={pickerTab === 'suggested'} className={`compare-picker-tab${pickerTab === 'suggested' ? ' is-active' : ''}`} onClick={() => setPickerTab('suggested')}>
                <Trophy size={14} /> Suggested {anchorEntry ? `(${suggestions.length})` : ''}
              </button>
              <button type="button" role="tab" aria-selected={pickerTab === 'library'} className={`compare-picker-tab${pickerTab === 'library' ? ' is-active' : ''}`} onClick={() => setPickerTab('library')}>
                <Search size={14} /> Community library
              </button>
              <button type="button" role="tab" aria-selected={pickerTab === 'mine'} className={`compare-picker-tab${pickerTab === 'mine' ? ' is-active' : ''}`} onClick={() => setPickerTab('mine')}>
                <Plus size={14} /> My builds ({unselectedMy.length})
              </button>
            </div>

            {pickerTab === 'suggested' && (
              <div className="compare-suggest-list">
                {!anchorEntry ? (
                  <p className="sim-muted">Pick a starting build first; relevant community builds will be suggested here automatically.</p>
                ) : anySuggestions.length === 0 ? (
                  <p className="sim-muted">No more relevant community builds found for this starting build. Try the Community library tab.</p>
                ) : anySuggestions.map((s) => (
                  <div className="compare-suggest-row" key={s.record.id}>
                    <div className="compare-suggest-main">
                      <strong>{s.record.name}</strong>
                      <span className="sim-muted">
                        {s.record.specName ?? 'Any specialization'} · by {s.record.author} · {s.record.stageLabel}
                        {s.record.rd != null ? ` · RD ${s.record.rd}` : ''} · {s.record.confidenceLabel}
                      </span>
                      <span className="compare-reasons">{s.reasons.map((r) => <span className="sim-pill" key={r}>{r}</span>)}</span>
                    </div>
                    <button type="button" className="btn btn-sm btn-gold" onClick={() => addEntry(communityEntry(s.record))}><Plus size={13} /> Compare</button>
                  </div>
                ))}
              </div>
            )}

            {pickerTab === 'library' && (
              <>
                <div className="compare-lib-filters">
                  <input className="input" type="search" placeholder="Search name, author, description…" value={libQuery} onChange={(e) => setLibQuery(e.target.value)} aria-label="Search community library" />
                  <select className="select" value={libSpec} onChange={(e) => setLibSpec(e.target.value)} aria-label="Filter library by specialization">
                    <option value="all">All specializations</option>
                    {specList.map((s) => <option value={s} key={s}>{s}</option>)}
                  </select>
                </div>
                <div className="compare-lib-list">
                  {filteredLibrary.map((rec) => (
                    <div className="compare-lib-row" key={rec.id}>
                      <div>
                        <strong>{rec.name}</strong>
                        <span className="sim-muted">{rec.specName ?? 'Any specialization'} · by {rec.author} · {rec.stageLabel}{rec.rd != null ? ` · RD ${rec.rd}` : ''}</span>
                      </div>
                      <button type="button" className="btn btn-sm" onClick={() => addEntry(communityEntry(rec))}><Plus size={13} /> Add</button>
                    </div>
                  ))}
                  {filteredLibrary.length === 0 && <p className="sim-muted">No community builds match that search.</p>}
                </div>
              </>
            )}

            {pickerTab === 'mine' && (
              <div className="compare-lib-list">
                {unselectedMy.length === 0 ? (
                  <p className="sim-muted">No other saved builds in this browser. <button type="button" className="link-btn" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}>Create one</button> or add a community build from the Home library.</p>
                ) : unselectedMy.map((b) => (
                  <div className="compare-lib-row" key={b.id}>
                    <div>
                      <strong>{b.name || 'Untitled build'}</strong>
                      <span className="sim-muted">{b.party.filter((s) => s.creatureId).length}/6 creatures{b.originCommunityId ? ' · copied from community library' : ''}</span>
                    </div>
                    <button type="button" className="btn btn-sm" onClick={() => addEntry(myBuildEntry(b))}><Plus size={13} /> Add</button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {entries.length === 0 ? (
          <div className="sim-empty">
            <EmptyState icon={<Scale size={20} />} title="Pick builds to compare" action={<button type="button" className="btn btn-primary" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={14} /> New build</button>}>
              Choose a saved build or a community library build above. The Compare view evaluates every column with the same simulator settings and assumptions.
            </EmptyState>
          </div>
        ) : (
          <>
            {!hasTwo && (
              <div className="sim-panel-note compare-single-note"><Info size={13} /> Add at least one more build to see the side-by-side table and winners per metric. The starting build is already evaluated.</div>
            )}
            <section className="compare-panel" aria-label="Metric comparison">
              <h2>Metrics</h2>
              <div className="sim-table-wrap">
                <table className="sim-table compare-table">
                  <thead>
                    <tr>
                      <th>Metric</th>
                      {entries.map((entry) => (
                        <th key={entry.key}>
                          <div className="compare-th-name">{entry.name}</div>
                          <span className="compare-th-sub">{entry.source === 'library' ? 'Community build' : 'My build'}{entry.record ? ` · ${entry.record.confidenceLabel}` : ''}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {metricRows.map((row) => {
                      const best = bestIndex(row);
                      return (
                        <tr key={row.key}>
                          <th scope="row">{row.label}</th>
                          {entries.map((entry, i) => (
                            <td key={entry.key} className={`${i === best ? 'is-best' : ''} ${row.dir !== 'none' ? 'num' : ''}`}>
                              {row.text[i]}{i === best && <CheckCircle2 size={12} className="compare-best-icon" aria-label="Best" />}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                    <tr>
                      <th scope="row">Damage per turn</th>
                      {entries.map((entry) => {
                        const r = evaluations.get(entry.key);
                        return <td key={entry.key} className="compare-turns">{r ? r.expected.damagePerTurn.map((d, ti) => <span key={ti}><em>T{ti + 1}</em> {formatDamage(d)}</span>) : '—'}</td>;
                      })}
                    </tr>
                    <tr>
                      <th scope="row">Party order &amp; targets</th>
                      {entries.map((entry) => {
                        const r = evaluations.get(entry.key);
                        if (!r) return <td key={entry.key}>—</td>;
                        return (
                          <td key={entry.key} className="compare-order">
                            {r.expected.combatants.filter((c) => c.side === 'ally').map((c) => (
                              <span key={`${c.slot}-${c.name}`}><em>{c.slot != null ? `S${c.slot + 1}` : ''}</em> {c.name}{c.artifact ? ` · ${c.artifact}` : ''}</span>
                            ))}
                            <span className="sim-muted">Acts first: {r.expected.firstActor ?? '—'}</span>
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            {breakdownSources.length > 0 && (
              <section className="compare-panel" aria-label="Damage source comparison">
                <h2>Damage by source</h2>
                <div className="sim-table-wrap">
                  <table className="sim-table compare-table">
                    <thead>
                      <tr>
                        <th>Source</th>
                        {entries.map((entry) => <th key={entry.key}>{entry.name}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {breakdownSources.map((src) => {
                        const vals = entries.map((entry) => evaluations.get(entry.key)?.expected.breakdown.find((b) => b.source === src) ?? null);
                        const max = Math.max(...vals.map((v) => v?.amount ?? 0));
                        return (
                          <tr key={src}>
                            <th scope="row">{src}</th>
                            {vals.map((v, i) => (
                              <td key={entries[i].key} className={`num${v && v.amount === max && max > 0 ? ' is-best' : ''}`}>
                                {v ? `${formatDamage(v.amount)} · ${v.pct}%` : '—'}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="compare-panel" aria-label="Party side by side">
              <h2>Party &amp; fusions</h2>
              <div className="sim-table-wrap">
                <table className="sim-table compare-table compare-party-table">
                  <thead>
                    <tr>
                      <th>Slot</th>
                      {entries.map((entry) => <th key={entry.key}>{entry.name}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {[0, 1, 2, 3, 4, 5].map((si) => (
                      <tr key={si}>
                        <th scope="row">{si + 1}</th>
                        {entries.map((entry) => (
                          <td key={entry.key}>{slotLine(entry.build.party[si], (cid) => (cid ? index.creatureById.get(cid)?.name ?? cid : '—'), (tid) => (tid ? index.traitById.get(tid)?.name ?? tid : '—'))}</td>
                        ))}
                      </tr>
                    ))}
                    <tr>
                      <th scope="row">Specialization</th>
                      {entries.map((entry) => {
                        const spec = entry.build.specializationId ? index.specById.get(entry.build.specializationId) : null;
                        return <td key={entry.key}>{spec ? spec.name : 'Any specialization (none)'}{entry.build.ascensionAllSpecs ? ' · ascension mode' : ''}</td>;
                      })}
                    </tr>
                    <tr>
                      <th scope="row">Coverage &amp; gaps</th>
                      {entries.map((entry) => {
                        const r = evaluations.get(entry.key);
                        return <td key={entry.key} className="compare-cov">{r ? coverageShort(r) : '—'}</td>;
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <p className="sim-panel-note compare-foot">
              <Info size={13} /> Numbers come from the same deterministic simulator and options for every column. Open a build's Numbers tab for the full
              coverage list, per-effect rules, assumptions and turn log; community builds with missing Artifact types, gems or perk ranks show a lower
              modeled coverage and fewer simulated parts rather than invented ones.
            </p>
          </>
        )}
      </div>
      {notice && <div className="toast" role="status"><Info size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}
