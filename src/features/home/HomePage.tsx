import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, BookOpen, CheckCircle2, ChevronRight, Copy, Database, Download, FileJson,
  FileText, Layers, Plus, Search, Trash2, Upload, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { decodeBuild } from '../../lib/codec';
import { createPresetLibrary, type PresetBuild } from '../../lib/presets';
import { COMMUNITY_BUILDS } from '../../lib/communityBuilds';
import type { Build, PresetStage } from '../../lib/types';
import { CreatureSprite, EmptyState, Modal } from '../../components/ui';
import { formatDate, formatNumber } from '../../lib/format';
import './home.css';

function downloadJson(build: Build) {
  const blob = new Blob([JSON.stringify(build, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${build.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'siralim-build'}.atlas.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const STAGE_LABEL: Record<PresetStage, string> = { leveling: 'Leveling', midgame: 'Midgame', endgame: 'Endgame' };
const LIB_PAGE = 30;

export function HomePage() {
  const { data, index } = useAppData();
  const { builds, createBuild, importBuild, deleteBuild, duplicateBuild } = useBuilds();
  const navigate = useNavigate();
  const { code } = useParams<{ code?: string }>();
  const [tab, setTab] = useState<'library' | 'mine'>(() => (builds.length === 0 ? 'library' : 'mine'));
  const [query, setQuery] = useState('');
  const [libSpec, setLibSpec] = useState('all');
  const [libStage, setLibStage] = useState<'all' | PresetStage>('all');
  const [libVisible, setLibVisible] = useState(LIB_PAGE);
  const [presetDetail, setPresetDetail] = useState<PresetBuild | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Build | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoImported = useRef(false);

  const presets = useMemo(() => createPresetLibrary(data, index), [data, index]);
  const specNames = useMemo(() => {
    const seen: string[] = [];
    for (const p of presets) if (!seen.includes(p.specName)) seen.push(p.specName);
    return seen;
  }, [presets]);
  const stageCounts = useMemo(() => ({
    leveling: presets.filter((p) => p.stage === 'leveling').length,
    midgame: presets.filter((p) => p.stage === 'midgame').length,
    endgame: presets.filter((p) => p.stage === 'endgame').length,
  }), [presets]);

  const tryImport = (raw: string) => {
    const res = decodeBuild(raw, data, index);
    if (!res.build) { setImportError(res.error ?? 'Could not read that build.'); return; }
    const created = importBuild(res.build);
    setImportOpen(false);
    setImportText('');
    setImportError(null);
    navigate(`/build/${created.id}`);
  };

  useEffect(() => {
    if (!code || autoImported.current) return;
    autoImported.current = true;
    const res = decodeBuild(code, data, index);
    if (res.build) {
      const created = importBuild(res.build);
      navigate(`/build/${created.id}`, { replace: true });
    } else {
      setImportError(res.error ?? 'That shared build link could not be read.');
      setImportOpen(true);
      navigate('/', { replace: true });
    }
  }, [code, data, index, importBuild, navigate]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => { setLibVisible(LIB_PAGE); }, [query, libSpec, libStage, tab]);

  const q = query.trim().toLowerCase();

  const filteredPresets = useMemo(() => {
    return presets.filter((p) => {
      if (libSpec !== 'all' && p.specName !== libSpec) return false;
      if (libStage !== 'all' && p.stage !== libStage) return false;
      if (!q) return true;
      const creatureNames = p.build.party
        .map((s) => (s.creatureId ? index.creatureById.get(s.creatureId)?.name ?? '' : ''))
        .join(' ');
      return `${p.name} ${p.specName} ${p.role} ${p.summary} ${p.tags.join(' ')} ${p.notes} ${creatureNames}`.toLowerCase().includes(q);
    });
  }, [presets, libSpec, libStage, q, index]);

  const filteredBuilds = useMemo(() => {
    const sorted = [...builds].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    if (!q) return sorted;
    return sorted.filter((b) => {
      const spec = b.specializationId ? index.specById.get(b.specializationId)?.name ?? '' : '';
      const names = b.party.map((s) => (s.creatureId ? index.creatureById.get(s.creatureId)?.name ?? '' : '')).join(' ');
      return `${b.name} ${spec} ${names} ${b.notes}`.toLowerCase().includes(q);
    });
  }, [builds, q, index]);

  const onFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
      setImportError(null);
    } catch {
      setImportError('That file could not be read.');
    }
  };

  const uniqueBuildName = (base: string): string => {
    const existing = new Set(builds.map((b) => b.name.toLowerCase()));
    if (!existing.has(base.toLowerCase())) return base;
    let n = 2;
    while (existing.has(`${base} (${n})`.toLowerCase())) n += 1;
    return `${base} (${n})`;
  };

  const usePreset = (preset: PresetBuild, open = true) => {
    const created = importBuild({ ...preset.build, name: uniqueBuildName(preset.name) });
    setPresetDetail(null);
    if (open) {
      navigate(`/build/${created.id}`);
    } else {
      setNotice(`Added “${created.name}” to My builds.`);
      setTab('mine');
    }
  };

  const tc = data.meta.textConfidence;
  const totalTexts = tc.traitsTotal + tc.spellsTotal + tc.perksTotal + tc.cardEffectsTotal + tc.relicRanksTotal + tc.artifactModsTotal + tc.gemPropsTotal;
  const verifiedTexts = tc.traitsVerified + tc.spellsVerified + tc.perksVerified + tc.cardEffectsVerified + tc.relicRanksVerified + tc.artifactModsVerified + tc.gemPropsVerified;

  const presetParty = (preset: PresetBuild, limit = 6) => {
    const out: { key: string; name: string; sprite: string | null; klass: string | null; fusion: string | null }[] = [];
    preset.build.party.forEach((s, i) => {
      const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      if (!c) return;
      const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
      out.push({ key: `${preset.id}-${i}`, name: c.name, sprite: c.sprite, klass: c.klass, fusion: f?.name ?? null });
    });
    return out.slice(0, limit);
  };

  return (
    <div className="home">
      <div className="page-wrap">
        <header className="home-head">
          <div className="home-head-copy">
            <h1>Builds</h1>
            <p>430 presets — 10 for every specialization with a Realm Depth path: <strong>RD 1–25</strong> start → <strong>RD 25–64</strong> story → <strong>RD 65–239</strong> post-story → <strong>RD 240–414</strong> no-Guild → <strong>RD 415+</strong> endgame. Each preset lists when to switch and what it pushes to.</p>
          </div>
          <div className="section-actions">
            <div className="search-field home-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                placeholder={tab === 'library' ? 'Search presets, specs, creatures…' : 'Search builds, creatures, specs…'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={tab === 'library' ? 'Search build library' : 'Search my builds'}
              />
            </div>
            <button type="button" className="btn" onClick={() => { setImportError(null); setImportOpen(true); }}><Upload size={14} aria-hidden="true" /> Import</button>
            <button type="button" className="btn btn-primary" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={14} aria-hidden="true" /> New build</button>
          </div>
        </header>

        <div className="home-tabs" role="tablist" aria-label="Build library and my builds">
          <button type="button" role="tab" aria-selected={tab === 'library'} className={`home-tab${tab === 'library' ? ' is-active' : ''}`} onClick={() => setTab('library')}>
            <BookOpen size={14} aria-hidden="true" /> Build library <span className="home-tab-count">{formatNumber(presets.length)}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'mine'} className={`home-tab${tab === 'mine' ? ' is-active' : ''}`} onClick={() => setTab('mine')}>
            <Layers size={14} aria-hidden="true" /> My builds <span className="home-tab-count">{formatNumber(builds.length)}</span>
          </button>
          <span className="home-tab-note">Local saves · export or share links to move builds between devices</span>
        </div>

        {tab === 'library' ? (
          <main className="lib-panel" role="tabpanel" aria-label="Build library">
            <div className="lib-filters">
              <label className="lib-filter-field">
                <span>Specialization</span>
                <select className="select select-sm" value={libSpec} onChange={(e) => setLibSpec(e.target.value)} aria-label="Filter by specialization">
                  <option value="all">All specializations ({presets.length})</option>
                  {specNames.map((name) => (
                    <option key={name} value={name}>{name} ({presets.filter((p) => p.specName === name).length})</option>
                  ))}
                </select>
              </label>
              <div className="chip-row" role="group" aria-label="Filter by stage and Realm Depth">
                {([
                  ['all', `All stages ${presets.length}`, 'RD 1–415+'],
                  ['leveling', `Leveling ${stageCounts.leveling}`, 'RD 1–64'],
                  ['midgame', `Midgame ${stageCounts.midgame}`, 'RD 65–239'],
                  ['endgame', `Endgame ${stageCounts.endgame}`, 'RD 415+'],
                ] as const).map(([value, label, depthLabel]) => (
                  <button
                    key={value}
                    type="button"
                    className={`chip${libStage === value ? ' is-active' : ''}`}
                    aria-pressed={libStage === value}
                    onClick={() => setLibStage(value)}
                    title={value === 'all' ? 'Every Realm Depth band' : value === 'leveling' ? 'Story leveling builds: RD 1–25 and RD 25–64 (Antiquarian starts at RD 65)' : value === 'midgame' ? 'Post-story push: RD 65–239 (later cores switch at RD 75–90; Antiquarian at RD 240)' : 'Endgame builds: No-Guild RD 240–414 and Guild/RD 415+ setups'}
                  >
                    {label}{value !== 'all' && <span className="chip-depth">{depthLabel}</span>}
                  </button>
                ))}
              </div>
              <span className="lib-count">Showing <strong>{formatNumber(Math.min(libVisible, filteredPresets.length))}</strong> of <strong>{formatNumber(filteredPresets.length)}</strong></span>
            </div>

            {filteredPresets.length === 0 ? (
              <EmptyState icon={<Search size={17} />} title="No presets match those filters" action={<button type="button" className="btn" onClick={() => { setQuery(''); setLibSpec('all'); setLibStage('all'); }}>Clear filters</button>}>
                Try another specialization, stage, or search term.
              </EmptyState>
            ) : (
              <>
                <div className="lib-list">
                  {filteredPresets.slice(0, libVisible).map((p) => {
                    const party = presetParty(p, 4);
                    const filled = p.build.party.filter((s) => s.creatureId).length;
                    return (
                      <article className="lib-row" key={p.id}>
                        <div className="lib-row-main">
                          <div className="lib-row-top">
                            <button type="button" className="lib-row-name" onClick={() => setPresetDetail(p)} title="Open preset details">{p.name}</button>
                            <span className="depth-tag" title={`${p.depth.when} ${p.depth.pushNote}`}>{p.depth.rangeLabel}</span>
                            <span className={`stage-tag stage-${p.stage}`}>{STAGE_LABEL[p.stage]}</span>
                            <span className="lib-role">{p.role}</span>
                          </div>
                          <p className="lib-summary">{p.summary}</p>
                          <div className="build-party">
                            {party.map((c) => (
                              <span className="build-party-chip" key={c.key} title={c.fusion ? `${c.name} · fused with ${c.fusion}` : c.name}>
                                <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xs" />
                                <span>{c.name}</span>
                              </span>
                            ))}
                            {filled > 4 && <span className="build-empty-party">+{filled - 4} more</span>}
                          </div>
                        </div>
                        <div className="lib-row-actions">
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPresetDetail(p)}>Details</button>
                          <button type="button" className="btn btn-sm btn-gold" onClick={() => usePreset(p)}>Use build</button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {filteredPresets.length > libVisible && (
                  <div className="lib-more">
                    <button type="button" className="btn" onClick={() => setLibVisible((v) => v + LIB_PAGE + 30)}>
                      Show 30 more <ChevronRight size={14} aria-hidden="true" />
                    </button>
                    <span>Showing {formatNumber(Math.min(libVisible, filteredPresets.length))} of {formatNumber(filteredPresets.length)} presets</span>
                  </div>
                )}
              </>
            )}

            <details className="lib-community">
              <summary>Proven community builds ({COMMUNITY_BUILDS.length}) — tested Discord setups with external planner links</summary>
              <p className="lib-community-note">
                Curated by <a href="https://gamerofpassion.com/siralim-ultimate-build-directory" target="_blank" rel="noreferrer noopener">Gamer of Passion&apos;s Community Build Directory</a> (2.0, updated Nov 2026). Several preset cores above credit these authors. Full trait, gem and Nether setups open in the external Siralim Planner.
              </p>
              <ul>
                {COMMUNITY_BUILDS.map((cb) => (
                  <li key={cb.link}>
                    <div className="lib-community-head">
                      <a href={cb.link} target="_blank" rel="noreferrer noopener">{cb.name}</a>
                      <span className="lib-community-meta">{cb.spec} · {cb.stageLabel} · tested at RD {cb.rd}{cb.experimental ? ' · experimental' : ''}{cb.credit ? ` · by ${cb.credit}` : ''}</span>
                    </div>
                    <p className="lib-community-desc">{cb.desc}</p>
                    <p className="lib-community-creatures">{cb.creatures}</p>
                  </li>
                ))}
              </ul>
            </details>
          </main>
        ) : (
          <div className="home-layout" role="tabpanel" aria-label="My builds">
            <main className="builds-panel">
              {builds.length === 0 ? (
                <EmptyState
                  icon={<Layers size={18} />}
                  title="No saved builds yet"
                  action={
                    <div className="row-wrap" style={{ justifyContent: 'center' }}>
                      <button type="button" className="btn btn-primary" onClick={() => setTab('library')}><BookOpen size={14} aria-hidden="true" /> Browse the build library</button>
                      <button type="button" className="btn" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={14} aria-hidden="true" /> Blank build</button>
                      <button type="button" className="btn" onClick={() => { setImportOpen(true); setImportError(null); }}><Upload size={14} aria-hidden="true" /> Import a build</button>
                    </div>
                  }
                >
                  Pick a preset from the Build library, start from a blank sheet, or import an exported .atlas.json / share code.
                </EmptyState>
              ) : filteredBuilds.length === 0 ? (
                <EmptyState icon={<Search size={17} />} title="No builds match that search">Try a different name, specialization, or creature.</EmptyState>
              ) : (
                <div className="build-list">
                  <div className="build-list-head" aria-hidden="true">
                    <span>Build</span><span>Party</span><span>Status</span><span>Actions</span>
                  </div>
                  {filteredBuilds.map((b) => {
                    const spec = b.specializationId ? index.specById.get(b.specializationId) : null;
                    const issues = validateBuild(b, data, index);
                    const sum = summarizeIssues(issues);
                    const filled = b.party.filter((s) => s.creatureId).length;
                    const relicCount = b.relics.length;
                    return (
                      <article className="build-card" key={b.id}>
                        <Link to={`/build/${b.id}`} className="build-row-main">
                          <div className="build-row-name">
                            <div className="build-card-title">{b.name}</div>
                            <div className="build-row-sub">
                              {spec ? <span className="spec-tag">{spec.name}</span> : <span className="spec-tag is-empty">No specialization</span>}
                              <span>{filled}/6 slots</span>
                              {relicCount > 0 && <span>{relicCount} relic{relicCount === 1 ? '' : 's'}</span>}
                              <span className="build-updated">{formatDate(b.updatedAt)}</span>
                            </div>
                          </div>
                          <div className="build-party">
                            {b.party.map((slot, i) => {
                              const c = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
                              return c ? (
                                <span className="build-party-chip" key={slot.id} title={`Slot ${i + 1}: ${c.name}`}>
                                  <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xs" />
                                  <span>{c.name}</span>
                                </span>
                              ) : null;
                            })}
                            {filled === 0 && <span className="build-empty-party">No creatures chosen yet</span>}
                          </div>
                          <div className="build-health">
                            {sum.error > 0
                              ? <span className="health health-bad"><XCircle size={13} aria-hidden="true" />{sum.error} error{sum.error === 1 ? '' : 's'}</span>
                              : <span className="health health-ok"><CheckCircle2 size={13} aria-hidden="true" />Legal</span>}
                            {sum.warning > 0 && <span className="health health-warn"><AlertTriangle size={13} aria-hidden="true" />{sum.warning} warning{sum.warning === 1 ? '' : 's'}</span>}
                          </div>
                        </Link>
                        <div className="build-card-foot">
                          <Link to={`/build/${b.id}/plan`} className="btn btn-sm btn-ghost" title="Open the take-to-game plan sheet"><FileText size={13} aria-hidden="true" /> Sheet</Link>
                          <button type="button" className="icon-btn" title="Duplicate build" aria-label={`Duplicate ${b.name}`} onClick={() => { const copy = duplicateBuild(b.id); if (copy) setNotice(`Duplicated as “${copy.name}”.`); }}><Copy size={14} /></button>
                          <button type="button" className="icon-btn" title="Export JSON" aria-label={`Export ${b.name}`} onClick={() => { downloadJson(b); setNotice('Build exported as JSON.'); }}><Download size={14} /></button>
                          <button type="button" className="icon-btn" title="Delete build" aria-label={`Delete ${b.name}`} onClick={() => setDeleteTarget(b)}><Trash2 size={14} /></button>
                          <Link to={`/build/${b.id}`} className="btn btn-sm btn-gold">Open <ChevronRight size={13} aria-hidden="true" /></Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </main>

            <aside className="home-side">
              <section className="side-panel">
                <h2>Start something</h2>
                <div className="side-actions">
                  <button type="button" className="btn btn-block btn-primary" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={14} aria-hidden="true" /> New blank build</button>
                  <button type="button" className="btn btn-block" onClick={() => { setImportError(null); setImportOpen(true); }}><Upload size={14} aria-hidden="true" /> Import file / share code</button>
                  <button type="button" className="btn btn-block" onClick={() => setTab('library')}><BookOpen size={14} aria-hidden="true" /> Build library ({formatNumber(presets.length)})</button>
                </div>
                <p className="side-note">Builds stay in this browser. Use <strong>Sheet → Share</strong> or <strong>Export JSON</strong> to move one to your phone or another PC.</p>
              </section>

              <section className="side-panel">
                <h2>2.0 data</h2>
                <dl className="side-stats">
                  <div><dt>Game build</dt><dd>{data.meta.steamBuildId || '20548371'}</dd></div>
                  <div><dt>Snapshot</dt><dd>{data.meta.snapshot}</dd></div>
                  <div><dt>Creatures</dt><dd>{formatNumber(data.meta.counts.creatures)}</dd></div>
                  <div><dt>Traits</dt><dd>{formatNumber(data.meta.counts.traits)}</dd></div>
                  <div><dt>Spells</dt><dd>{formatNumber(data.meta.counts.spells)}</dd></div>
                  <div><dt>Perks</dt><dd>{formatNumber(data.meta.counts.perks)}</dd></div>
                </dl>
                <p className="side-note">
                  Texts verified in game build {data.meta.steamBuildId || '20548371'}: <strong>{formatNumber(verifiedTexts)}</strong> / {formatNumber(totalTexts)} (traits, spells, perks, card effects, relic ranks, artifact materials, gem properties).
                </p>
                <Link to="/data" className="side-link">Sources, rules &amp; gaps <ArrowRight size={13} aria-hidden="true" /></Link>
              </section>
            </aside>
          </div>
        )}
      </div>

      {/* Preset detail modal */}
      <Modal
        open={!!presetDetail}
        onClose={() => setPresetDetail(null)}
        title={presetDetail?.name ?? ''}
        subtitle={presetDetail ? `${presetDetail.specName} · ${presetDetail.role}` : undefined}
        size="lg"
      >
        {presetDetail && (() => {
          const b = presetDetail.build;
          const party = presetParty(presetDetail, 6);
          const perkIds = Object.keys(b.perkRanks);
          const anointments = b.anointments.map((id) => index.perkById.get(id)?.name ?? id);
          const relics = b.relics.map((r) => `${index.relicById.get(r.relicId ?? '')?.name ?? '?'} (rank ${r.rank})`);
          const cards = Object.entries(b.cardTargets).map(([id, tier]) => `${index.cardById.get(id)?.family ?? id} Tier ${tier}`);
          const guilds = Object.entries(b.guildTargets).map(([id, rank]) => `${id} rank ${rank}`);
          const perkSpent = perkIds.reduce((sum, id) => {
            const p = index.perkById.get(id);
            return sum + (p ? (b.perkRanks[id] ?? 0) * p.costPerRank : 0);
          }, 0);
          const d = presetDetail.depth;
          const pathPresets = presets.filter((x) => x.specName === presetDetail.specName).sort((x, y) => x.pathOrder - y.pathOrder);
          const nextPreset = d.nextPresetId ? presets.find((x) => x.id === d.nextPresetId) ?? null : null;
          return (
            <div className="preset-detail">
              <section className="preset-depth" aria-label="Realm Depth plan">
                <div className="preset-depth-top">
                  <span className="preset-depth-range">{d.rangeLabel}</span>
                  <div className="preset-depth-copy">
                    <strong>{d.switchAt === 1 ? 'Use from the start' : `Switch in at RD ${d.switchAt}`}{d.pushTo ? ` · pushes to RD ${d.pushTo}` : ' · open-ended deep push'}</strong>
                    <span>{d.when} {d.pushNote}</span>
                  </div>
                </div>
                <ul className="preset-reqs">
                  {d.requirements.map((req) => <li key={req}>{req}</li>)}
                </ul>
                <p className="preset-level-note">No separate character level: creature levels follow your highest Realm Depth. At RD 43 the Power level-up at the Fusion Lab unlocks, so new recruits can jump straight to your highest level.</p>
                {nextPreset && (
                  <button type="button" className="btn btn-sm preset-next" onClick={() => setPresetDetail(nextPreset)}>
                    Next upgrade: {nextPreset.name.replace(`${nextPreset.specName} — `, '')} · {nextPreset.depth.rangeLabel} <ArrowRight size={13} aria-hidden="true" />
                  </button>
                )}
              </section>
              <p className="preset-summary">{presetDetail.summary}</p>
              <p className="preset-notes">{b.notes}</p>
              <div className="preset-grid">
                <section>
                  <h3>Party</h3>
                  <ul className="preset-party">
                    {party.map((c) => (
                      <li key={c.key}>
                        <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xs" />
                        <span><strong>{c.name}</strong>{c.fusion ? <em> fused with {c.fusion}</em> : null}</span>
                      </li>
                    ))}
                  </ul>
                </section>
                <section>
                  <h3>Team setup</h3>
                  <dl className="preset-facts">
                    <div><dt>Perks</dt><dd>{perkIds.length} chosen · {formatNumber(perkSpent)} pts</dd></div>
                    <div><dt>Anointments</dt><dd>{anointments.length ? anointments.join(', ') : 'None'}</dd></div>
                    <div><dt>Relics</dt><dd>{relics.length ? relics.join(', ') : 'None'}</dd></div>
                    <div><dt>Card targets</dt><dd>{cards.length ? cards.join(', ') : 'None'}</dd></div>
                    <div><dt>Guild targets</dt><dd>{guilds.length ? guilds.join(', ') : 'None'}</dd></div>
                  </dl>
                </section>
              </div>
              <section className="preset-path" aria-label={`Progression path for ${presetDetail.specName}`}>
                <h3>Progression path — {presetDetail.specName}</h3>
                <div className="preset-path-list">
                  {pathPresets.map((step) => {
                    const active = step.id === presetDetail.id;
                    return (
                      <button
                        key={step.id}
                        type="button"
                        className={`preset-path-step${active ? ' is-current' : ''}`}
                        aria-current={active ? 'true' : undefined}
                        onClick={() => setPresetDetail(step)}
                      >
                        <span className="preset-path-range">{step.depth.rangeLabel}</span>
                        <span className="preset-path-main">
                          <span className="preset-path-name">{step.name.replace(`${step.specName} — `, '')}</span>
                          <span className="preset-path-role">{step.role.replace(/^[^·]+·\s*/, '')}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
              <p className="preset-source">{presetDetail.source.label} · {presetDetail.tags.join(' · ')}</p>
              <div className="row-wrap preset-actions">
                <button type="button" className="btn" onClick={() => usePreset(presetDetail, false)}>Add to my builds</button>
                <button type="button" className="btn btn-primary" onClick={() => usePreset(presetDetail, true)}>Add &amp; open in workbench <ArrowRight size={14} aria-hidden="true" /></button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={importOpen}
        onClose={() => { setImportOpen(false); setImportError(null); }}
        title="Import a build"
        subtitle="Paste a share code, a full share link, or an exported .atlas.json file."
        size="md"
      >
        <div className="stack">
          <label className="import-drop" htmlFor="build-file">
            <FileJson size={20} aria-hidden="true" />
            <div>
              <strong>Choose an exported file</strong>
              <span>JSON export from Siralim Atlas (.atlas.json)</span>
            </div>
            <input id="build-file" ref={fileRef} type="file" accept=".json,.atlas.json,application/json,text/plain" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
            <span className="btn btn-sm">Browse</span>
          </label>
          <div className="rule-labelled"><span>or paste</span></div>
          <textarea
            className="input import-textarea"
            rows={6}
            placeholder="Paste SA1… code, https://…/#/import/SA1… link, or JSON…"
            value={importText}
            onChange={(e) => { setImportText(e.target.value); setImportError(null); }}
            spellCheck={false}
            aria-label="Build code, share link, or JSON"
          />
          {importError && <div className="form-error" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {importError}</div>}
          <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" onClick={() => { setImportOpen(false); setImportError(null); }}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={() => tryImport(importText)} disabled={!importText.trim()}><Upload size={14} aria-hidden="true" /> Import build</button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete this build?"
        size="sm"
      >
        <p className="muted">“{deleteTarget?.name}” will be removed from this browser. This cannot be undone unless you exported a copy.</p>
        <div className="row-wrap" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>Cancel</button>
          <button type="button" className="btn btn-danger" onClick={() => { if (deleteTarget) { deleteBuild(deleteTarget.id); setNotice(`Deleted “${deleteTarget.name}”.`); } setDeleteTarget(null); }}><Trash2 size={14} aria-hidden="true" /> Delete build</button>
        </div>
      </Modal>

      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}
