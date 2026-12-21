import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, BarChart3, CheckCircle2, ChevronRight, Copy, Download, ExternalLink, FileJson,
  FileText, Layers, Plus, Search, Send, ShieldCheck, Trash2, Upload, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { decodeBuild } from '../../lib/codec';
import {
  SHARED_STAGE_FILTERS, sharedBuildEntry, sharedBuildById, sharedBuildsOf, sharedOriginOf, sharedSpecLabel,
  stageFilterFor,
} from '../../lib/sharedBuilds';
import { SUBMISSION_TAG_LABELS } from '../../lib/submissions';
import type { Build, SharedBuildRecord } from '../../lib/types';
import { CreatureSprite, EmptyState, Modal } from '../../components/ui';
import { formatDate, formatNumber } from '../../lib/format';
import './home.css';

type HomeTab = 'saved' | 'shared';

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

function tagLabel(tag: string): string {
  return (SUBMISSION_TAG_LABELS as Record<string, string>)[tag] ?? tag.replace(/-/g, ' ');
}

function licenseLabel(id: string | null | undefined): string {
  if (!id) return 'Not stated';
  const key = id.trim().toLowerCase();
  if (key === 'cc-by-4.0') return 'CC BY 4.0';
  if (key === 'cc-by-sa-4.0') return 'CC BY-SA 4.0';
  if (key === 'cc0-1.0') return 'CC0 1.0';
  return id;
}

/** Only https links are rendered as clickable provenance. */
function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

const LIB_PAGE = 30;

export function HomePage() {
  const { data, index } = useAppData();
  const { builds, createBuild, importBuild, deleteBuild, duplicateBuild } = useBuilds();
  const navigate = useNavigate();
  const { code } = useParams<{ code?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const shared = useMemo(() => sharedBuildsOf(data), [data]);
  const [tab, setTab] = useState<HomeTab>(() => (builds.length === 0 && shared.length > 0 ? 'shared' : 'saved'));
  const [query, setQuery] = useState('');
  const [libSpec, setLibSpec] = useState('all');
  const [libStage, setLibStage] = useState('all');
  const [libVisible, setLibVisible] = useState(LIB_PAGE);
  const [detail, setDetail] = useState<SharedBuildRecord | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Build | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoImported = useRef(false);

  const activeTab: HomeTab = tab === 'shared' && shared.length === 0 ? 'saved' : tab;

  const openImport = () => { setImportError(null); setImportOpen(true); };
  const closeImport = () => { setImportOpen(false); setImportError(null); };
  const startNewBuild = () => { const b = createBuild(); navigate(`/build/${b.id}`); };

  const selectTab = (next: HomeTab) => {
    if (next === activeTab) return;
    setTab(next);
    setQuery('');
    setLibSpec('all');
    setLibStage('all');
  };

  const clearSharedFilters = () => {
    setQuery('');
    setLibSpec('all');
    setLibStage('all');
  };

  const tryImport = (raw: string) => {
    const res = decodeBuild(raw, data, index);
    if (!res.build) { setImportError(res.error ?? 'Could not read that build.'); return; }
    const created = importBuild(res.build);
    closeImport();
    setImportText('');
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
      setImportError(res.error ?? 'That build share link could not be read.');
      setImportOpen(true);
      navigate('/', { replace: true });
    }
  }, [code, data, index, importBuild, navigate]);

  const sharedParam = searchParams.get('shared');
  useEffect(() => {
    if (!sharedParam) return;
    const record = sharedBuildById(data, sharedParam);
    if (record) {
      setTab('shared');
      setDetail(record);
    } else {
      setNotice('Build not found.');
    }
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('shared');
      return next;
    }, { replace: true });
  }, [sharedParam, data, setSearchParams]);

  const importParam = searchParams.get('import');
  useEffect(() => {
    const hashImport = importParam === '1';
    let windowImport = false;
    try {
      windowImport = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('import') === '1';
    } catch {
      windowImport = false;
    }
    if (!hashImport && !windowImport) return;
    setImportError(null);
    setImportOpen(true);
    if (hashImport) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('import');
        return next;
      }, { replace: true });
    }
    if (windowImport) {
      try {
        const next = new URLSearchParams(window.location.search);
        next.delete('import');
        const qs = next.toString();
        window.history.replaceState(
          window.history.state,
          '',
          `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`,
        );
      } catch {
        // History replacement is best-effort; the modal still opens.
      }
    }
  }, [importParam, setSearchParams]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => { setLibVisible(LIB_PAGE); }, [query, libSpec, libStage, activeTab]);

  const q = query.trim().toLowerCase();

  const specOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of shared) {
      const label = sharedSpecLabel(rec);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => (
      (a[0] === 'Any specialization' ? 1 : 0) - (b[0] === 'Any specialization' ? 1 : 0) || a[0].localeCompare(b[0])
    ));
  }, [shared]);

  const stageOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of shared) counts.set(rec.stage, (counts.get(rec.stage) ?? 0) + 1);
    const order = [...SHARED_STAGE_FILTERS.map((s) => s.id), 'unknown'];
    return [...counts.entries()]
      .sort((a, b) => {
        const ai = order.indexOf(a[0]);
        const bi = order.indexOf(b[0]);
        return (ai === -1 ? order.length : ai) - (bi === -1 ? order.length : bi) || a[0].localeCompare(b[0]);
      })
      .map(([id, count]) => {
        const info = stageFilterFor(id);
        const label = info.label || id;
        return { id, label: `${label}${info.band ? ` · ${info.band}` : ''}`, count };
      });
  }, [shared]);

  const filteredShared = useMemo(() => {
    return shared.filter((rec) => {
      if (libSpec !== 'all' && sharedSpecLabel(rec) !== libSpec) return false;
      if (libStage !== 'all' && rec.stage !== libStage) return false;
      if (!q) return true;
      const names = rec.build.party
        .flatMap((s) => [s.creatureId, s.fusionId].map((id) => (id ? index.creatureById.get(id)?.name ?? '' : '')))
        .join(' ');
      const haystack = [
        rec.name, rec.buildName, rec.author, rec.credit, sharedSpecLabel(rec), rec.stageLabel,
        rec.description, rec.whenToUse, rec.mandatory, rec.gate, rec.weakness, rec.setup,
        rec.anointNotes, rec.relicNotes, rec.tags.join(' '), (rec.contentWarnings ?? []).join(' '), names,
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [shared, libSpec, libStage, q, index]);

  const filteredBuilds = useMemo(() => {
    const sorted = [...builds].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    if (!q) return sorted;
    return sorted.filter((b) => {
      const spec = b.specializationId ? index.specById.get(b.specializationId)?.name ?? '' : '';
      const names = b.party
        .flatMap((s) => [s.creatureId, s.fusionId].map((id) => (id ? index.creatureById.get(id)?.name ?? '' : '')))
        .join(' ');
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

  const copySharedBuild = (record: SharedBuildRecord, mode: 'save' | 'workbench' | 'playbook') => {
    // sharedBuildEntry keeps originSharedId pointing at the approved shared record; importBuild sanitizes and re-ids.
    const entry = sharedBuildEntry(record);
    const created = importBuild({ ...entry.build, name: uniqueBuildName(entry.build.name || record.name) });
    setDetail(null);
    if (mode === 'workbench') {
      navigate(`/build/${created.id}`);
    } else if (mode === 'playbook') {
      navigate(`/build/${created.id}/playbook`);
    } else {
      setNotice(`Saved “${created.name}” to Saved builds.`);
      setTab('saved');
      setQuery('');
      setLibSpec('all');
      setLibStage('all');
    }
  };

  const tc = data.meta.textConfidence;
  const totalTexts = tc.traitsTotal + tc.spellsTotal + tc.perksTotal + tc.cardEffectsTotal + tc.relicRanksTotal + tc.artifactModsTotal + tc.gemPropsTotal;
  const verifiedTexts = tc.traitsVerified + tc.spellsVerified + tc.perksVerified + tc.cardEffectsVerified + tc.relicRanksVerified + tc.artifactModsVerified + tc.gemPropsVerified;

  const partyChips = (build: Build, limit = 6) => {
    const out: { key: string; name: string; sprite: string | null; klass: string | null; fusion: string | null; slot: number }[] = [];
    build.party.forEach((s, i) => {
      const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      if (!c) return;
      const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
      out.push({ key: `${build.id}-${i}`, name: c.name, sprite: c.sprite, klass: c.klass, fusion: f?.name ?? null, slot: i + 1 });
    });
    return out.slice(0, limit);
  };

  return (
    <div className="home">
      <div className="page-wrap">
        <header className="home-head">
          <div className="home-head-copy">
            <h1>Builds</h1>
            {activeTab === 'shared' ? (
              <p>
                <strong>{formatNumber(shared.length)} approved build{shared.length === 1 ? '' : 's'}</strong> reviewed by the site owner
                before publishing. Save a copy to edit, inspect Numbers or print the Playbook.
              </p>
            ) : builds.length > 0 ? (
              <p>
                <strong>{formatNumber(builds.length)} saved build{builds.length === 1 ? '' : 's'}</strong> on this device. Create or import
                builds, then export a copy or share code to move between devices.
              </p>
            ) : shared.length > 0 ? (
              <p>
                <strong>{formatNumber(shared.length)} approved build{shared.length === 1 ? '' : 's'}</strong> in Shared builds reviewed by the
                site owner. Save a copy to edit, or start a build on this device.
              </p>
            ) : (
              <p>Save builds on this device, import a share code or file, or submit a build for owner review.</p>
            )}
          </div>
          <div className="section-actions">
            <div className="search-field home-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                placeholder={activeTab === 'shared' ? 'Search shared builds, submitters, specs, creatures…' : 'Search saved builds, creatures, specs…'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={activeTab === 'shared' ? 'Search shared builds' : 'Search saved builds'}
              />
            </div>
            <button type="button" className="btn" onClick={openImport}><Upload size={14} aria-hidden="true" /> Import build</button>
            <Link to="/submit" className="btn"><Send size={14} aria-hidden="true" /> Submit a build</Link>
            <button type="button" className="btn btn-primary" onClick={startNewBuild}><Plus size={14} aria-hidden="true" /> New build</button>
          </div>
        </header>

        <div className="home-tabs" role="tablist" aria-label="Saved builds and shared builds">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'saved'}
            className={`home-tab${activeTab === 'saved' ? ' is-active' : ''}`}
            onClick={() => selectTab('saved')}
          >
            <Layers size={14} aria-hidden="true" /> Saved builds <span className="home-tab-count">{formatNumber(builds.length)}</span>
          </button>
          {shared.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'shared'}
              className={`home-tab${activeTab === 'shared' ? ' is-active' : ''}`}
              onClick={() => selectTab('shared')}
            >
              <ShieldCheck size={14} aria-hidden="true" /> Shared builds <span className="home-tab-count">{formatNumber(shared.length)}</span>
            </button>
          )}
          <span className="home-tab-note">Saved on this device · Shared builds are owner-reviewed</span>
        </div>

        {activeTab === 'shared' ? (
          <main className="lib-panel shared-panel" role="tabpanel" aria-label="Shared builds">
            <div className="lib-filters">
              <label className="lib-filter-field">
                <span>Specialization</span>
                <select
                  className="select select-sm"
                  value={libSpec}
                  onChange={(e) => setLibSpec(e.target.value)}
                  aria-label="Filter shared builds by specialization"
                >
                  <option value="all">All specializations ({formatNumber(shared.length)})</option>
                  {specOptions.map(([name, count]) => (
                    <option key={name} value={name}>{name} ({formatNumber(count)})</option>
                  ))}
                </select>
              </label>
              <label className="lib-filter-field">
                <span>Stage</span>
                <select
                  className="select select-sm"
                  value={libStage}
                  onChange={(e) => setLibStage(e.target.value)}
                  aria-label="Filter shared builds by stage"
                >
                  <option value="all">All stages ({formatNumber(shared.length)})</option>
                  {stageOptions.map((s) => (
                    <option key={s.id} value={s.id}>{s.label} ({formatNumber(s.count)})</option>
                  ))}
                </select>
              </label>
              <span className="lib-count">
                Showing <strong>{formatNumber(Math.min(libVisible, filteredShared.length))}</strong> of <strong>{formatNumber(filteredShared.length)}</strong>
              </span>
            </div>

            {filteredShared.length === 0 ? (
              <EmptyState
                icon={<Search size={17} aria-hidden="true" />}
                title="No shared builds match those filters"
                action={<button type="button" className="btn" onClick={clearSharedFilters}>Clear filters</button>}
              >
                Try another specialization, stage, or search term (submitters and creature names work too).
              </EmptyState>
            ) : (
              <>
                <div className="lib-list">
                  {filteredShared.slice(0, libVisible).map((rec) => {
                    const chips = partyChips(rec.build, 4);
                    const filled = rec.build.party.filter((s) => s.creatureId).length;
                    const stageLabel = stageFilterFor(rec.stage).label;
                    const author = rec.author || rec.credit || 'Unknown submitter';
                    const reviewer = rec.reviewer || 'site owner';
                    const approvedDate = formatDate(rec.approvedAt || rec.reviewedAt);
                    return (
                      <article className="lib-row shared-row" key={rec.id}>
                        <div className="lib-row-main">
                          <div className="lib-row-top">
                            <button type="button" className="lib-row-name" onClick={() => setDetail(rec)} title="Open shared build details">{rec.name}</button>
                            <span className="approved-badge" title="Reviewed and approved by the site owner">
                              <ShieldCheck size={11} aria-hidden="true" /> Approved build
                            </span>
                            <span className={`stage-tag stage-${rec.stage}`}>{stageLabel}</span>
                            {rec.rd != null && (
                              <span className="depth-tag" title="Tested Realm Depth reported by the submitter">Tested RD {rec.rd}</span>
                            )}
                            {rec.experimental && <span className="shared-exp-tag">Experimental</span>}
                          </div>
                          <p className="lib-byline">
                            <strong>{sharedSpecLabel(rec)}</strong> · Submitted by {author} · Reviewed &amp; approved by {reviewer} · {approvedDate}
                          </p>
                          {rec.tags.length > 0 && (
                            <div className="shared-tags">
                              {rec.tags.map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
                            </div>
                          )}
                          {rec.description && <p className="lib-summary">{rec.description}</p>}
                          {rec.reviewerNote && (
                            <p className="shared-reviewer-strip"><strong>Reviewer note:</strong> {rec.reviewerNote}</p>
                          )}
                          {chips.length > 0 && (
                            <div className="build-party">
                              {chips.map((c) => (
                                <span
                                  className="build-party-chip"
                                  key={c.key}
                                  title={c.fusion ? `${c.name} fused with ${c.fusion} — carries both traits and takes ${c.fusion}'s class` : c.name}
                                >
                                  <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xs" />
                                  <span className="build-party-pair">
                                    <span className="build-party-name">{c.name}</span>
                                    {c.fusion && <span className="build-party-fusion">+ {c.fusion}</span>}
                                  </span>
                                </span>
                              ))}
                              {filled > 4 && <span className="build-empty-party">+{filled - 4} more</span>}
                            </div>
                          )}
                        </div>
                        <div className="lib-row-actions">
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(rec)}>Details</button>
                          <button type="button" className="btn btn-sm btn-gold" onClick={() => copySharedBuild(rec, 'save')}>Save a copy</button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {filteredShared.length > libVisible && (
                  <div className="lib-more">
                    <button type="button" className="btn" onClick={() => setLibVisible((v) => v + LIB_PAGE)}>
                      Show {LIB_PAGE} more <ChevronRight size={14} aria-hidden="true" />
                    </button>
                    <span>Showing {formatNumber(Math.min(libVisible, filteredShared.length))} of {formatNumber(filteredShared.length)} shared builds</span>
                  </div>
                )}
              </>
            )}
          </main>
        ) : (
          <div className="home-layout" role="tabpanel" aria-label="Saved builds">
            <main className="builds-panel">
              {builds.length === 0 ? (
                <div className="home-empty">
                  <EmptyState
                    icon={<Layers size={18} aria-hidden="true" />}
                    title="No saved builds yet"
                    action={
                      <div className="row-wrap home-empty-actions">
                        <button type="button" className="btn btn-primary" onClick={startNewBuild}><Plus size={14} aria-hidden="true" /> New build</button>
                        <button type="button" className="btn" onClick={openImport}><Upload size={14} aria-hidden="true" /> Import build</button>
                        <Link to="/submit" className="btn"><Send size={14} aria-hidden="true" /> Submit a build</Link>
                      </div>
                    }
                  >
                    Start a blank build, import a share code or file, or save a copy from Shared builds. Saved builds stay on this device.
                  </EmptyState>
                  <ol className="home-steps" aria-label="How saved builds work">
                    <li>
                      <span className="home-step-num">01</span>
                      <div className="home-step-copy">
                        <strong>Build</strong>
                        <span>Start blank or import an Atlas share code, link, or JSON file.</span>
                      </div>
                    </li>
                    <li>
                      <span className="home-step-num">02</span>
                      <div className="home-step-copy">
                        <strong>Save on this device</strong>
                        <span>Saved builds use local storage; export a copy to move between devices.</span>
                      </div>
                    </li>
                    <li>
                      <span className="home-step-num">03</span>
                      <div className="home-step-copy">
                        <strong>Submit for review</strong>
                        <span>Owner-approved builds publish in Shared builds. <Link to="/submit">Submit a build</Link></span>
                      </div>
                    </li>
                  </ol>
                </div>
              ) : filteredBuilds.length === 0 ? (
                <EmptyState
                  icon={<Search size={17} aria-hidden="true" />}
                  title="No saved builds match that search"
                  action={<button type="button" className="btn" onClick={() => setQuery('')}>Clear search</button>}
                >
                  Try a specialization, creature name or part of the build name.
                </EmptyState>
              ) : (
                <div className="build-list">
                  {filteredBuilds.map((b) => {
                    const issues = validateBuild(b, data, index);
                    const sum = summarizeIssues(issues);
                    const spec = b.specializationId ? index.specById.get(b.specializationId) : null;
                    const origin = sharedOriginOf(data, b);
                    const originAuthor = origin ? (origin.author || origin.credit || 'Unknown submitter') : null;
                    const filled = b.party.filter((s) => s.creatureId).length;
                    const relicCount = b.relics.filter((r) => r.relicId).length;
                    return (
                      <article className="build-card" key={b.id}>
                        <Link to={`/build/${b.id}`} className="build-row-main">
                          <div className="build-row-name">
                            <div className="build-card-title">{b.name}</div>
                            <div className="build-row-sub">
                              {spec ? <span className="spec-tag">{spec.name}</span> : <span className="spec-tag is-empty">No specialization</span>}
                              <span>{filled}/6 slots</span>
                              {relicCount > 0 && <span>{relicCount} relic{relicCount === 1 ? '' : 's'}</span>}
                              {origin && (
                                <span className="build-origin" title={`Saved from shared build “${origin.name}”`}>
                                  Shared origin · {originAuthor}
                                </span>
                              )}
                              <span className="build-updated">{formatDate(b.updatedAt)}</span>
                            </div>
                          </div>
                          <div className="build-party">
                            {partyChips(b, 6).map((c) => (
                              <span
                                className="build-party-chip"
                                key={c.key}
                                title={c.fusion ? `Slot ${c.slot}: ${c.name} fused with ${c.fusion}` : `Slot ${c.slot}: ${c.name}`}
                              >
                                <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xs" />
                                <span className="build-party-pair">
                                  <span className="build-party-name">{c.name}</span>
                                  {c.fusion && <span className="build-party-fusion">+ {c.fusion}</span>}
                                </span>
                              </span>
                            ))}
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
                          <Link to={`/build/${b.id}/playbook`} className="btn btn-sm btn-ghost" title="Open the printable Playbook (sheet + acquisition guide)"><FileText size={13} aria-hidden="true" /> Playbook</Link>
                          <Link to={`/build/${b.id}/numbers`} className="icon-btn" title="Open Numbers: simulated damage and coverage" aria-label={`Numbers for ${b.name}`}><BarChart3 size={14} aria-hidden="true" /></Link>
                          <button type="button" className="icon-btn" title="Duplicate build" aria-label={`Duplicate ${b.name}`} onClick={() => { const copy = duplicateBuild(b.id); if (copy) setNotice(`Duplicated as “${copy.name}”.`); }}><Copy size={14} /></button>
                          <button type="button" className="icon-btn" title="Export JSON" aria-label={`Export ${b.name}`} onClick={() => { downloadJson(b); setNotice('Build exported as JSON.'); }}><Download size={14} /></button>
                          <button type="button" className="icon-btn" title="Delete build" aria-label={`Delete ${b.name}`} onClick={() => setDeleteTarget(b)}><Trash2 size={14} /></button>
                          <Link to={`/submit?build=${encodeURIComponent(b.id)}`} className="btn btn-sm btn-ghost home-submit-link" title="Submit this build for owner review" aria-label={`Submit ${b.name} for review`}><Send size={13} aria-hidden="true" /> Submit</Link>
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
                  <button type="button" className="btn btn-block btn-primary" onClick={startNewBuild}><Plus size={14} aria-hidden="true" /> New build</button>
                  <button type="button" className="btn btn-block" onClick={openImport}><Upload size={14} aria-hidden="true" /> Import build</button>
                </div>
                <p className="side-note">
                  Saved builds stay on this device. Open a build’s <strong>Playbook</strong> to print the sheet and acquisition route, or
                  {' '}<strong>Numbers</strong> to see modeled damage and coverage. Export a copy as JSON or a share code to move it between devices.
                </p>
              </section>

              <section className="side-panel">
                <h2>Shared builds</h2>
                <p className="side-note side-note-first">
                  Shared builds are reviewed and approved by the site owner before publishing. Approved submissions appear in the Shared builds tab.
                </p>
                <div className="side-actions side-actions-spaced">
                  {shared.length > 0 && (
                    <button type="button" className="btn btn-block" onClick={() => selectTab('shared')}>
                      <ShieldCheck size={14} aria-hidden="true" /> Browse shared builds ({formatNumber(shared.length)})
                    </button>
                  )}
                  <Link to="/submit" className="btn btn-block"><Send size={14} aria-hidden="true" /> Submit a build</Link>
                </div>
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
                  Sourced from the installed 2.0 game files and the Siralim Wiki. Texts verified in game build {data.meta.steamBuildId || '20548371'}: <strong>{formatNumber(verifiedTexts)}</strong> / {formatNumber(totalTexts)} (traits, spells, perks, card effects, relic ranks, artifact materials, gem properties).
                </p>
                <Link to="/data" className="side-link">Sources, rules &amp; gaps <ArrowRight size={13} aria-hidden="true" /></Link>
              </section>
            </aside>
          </div>
        )}
      </div>

      {/* Shared build detail modal */}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? detail.name : ''}
        subtitle={detail
          ? `${sharedSpecLabel(detail)} · Submitted by ${detail.author || detail.credit || 'Unknown submitter'} · ${detail.stageLabel || stageFilterFor(detail.stage).label}${detail.rd != null ? ` · Tested RD ${detail.rd}` : ''}`
          : undefined}
        size="lg"
      >
        {detail && (() => {
          const rec = detail;
          const b = rec.build;
          const author = rec.author || rec.credit || 'Unknown submitter';
          const reviewer = rec.reviewer || 'site owner';
          const specLabel = sharedSpecLabel(rec);
          const stageLabel = rec.stageLabel || stageFilterFor(rec.stage).label;
          const sourceUrl = safeHttpsUrl(rec.sourceUrl);
          const plannerUrl = safeHttpsUrl(rec.plannerUrl);
          const anointments = b.anointments.map((id) => index.perkById.get(id)?.name ?? id);
          const relicFacts = b.relics
            .filter((r) => r.relicId)
            .map((r, i) => {
              const slot = (r.bearer ?? i) + 1;
              const name = index.relicById.get(r.relicId!)?.name ?? r.relicId!;
              return `Slot ${slot}: ${name}${r.rank > 1 ? ` (rank ${r.rank})` : ''}`;
            });
          const cardFacts = Object.entries(b.cardTargets)
            .filter(([, tier]) => tier > 0)
            .map(([cardId, tier]) => `${index.cardById.get(cardId)?.family ?? cardId} (Tier ${tier})`);
          const guildFacts = Object.entries(b.guildTargets)
            .filter(([, rank]) => rank > 0)
            .map(([guildId, rank]) => `${data.reference.guilds.find((g) => g.id === guildId)?.name ?? guildId} (Rank ${rank})`);

          const partySlots: {
            index: number;
            creature: { name: string; sprite: string | null; klass: string };
            fusionName: string | null;
            fusionTrait: string | null;
            artifactTypeName: string | null;
            artifactTier: number;
            extraUpgrade: boolean;
            artifactTraitName: string | null;
            statMods: string[];
            trickMods: string[];
            gemLines: string[];
            netherEnabled: boolean;
            netherTraits: string[];
            netherSpells: string[];
            relicName: string | null;
            relicRank: number | null;
            notes: string;
          }[] = [];
          b.party.forEach((slot, i) => {
            const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
            if (!creature) return;
            const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
            const artifactTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) : null;
            const statMods = slot.artifact.statSlots.filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id!);
            const trickMods = slot.artifact.trickSlots.filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id!);
            const gemLines = slot.gems
              .filter((g) => !!g.spellId)
              .map((g) => {
                const spellName = index.spellById.get(g.spellId!)?.name ?? g.spellId!;
                const props = g.propertyIds.filter(Boolean).map((pid) => index.gemPropById.get(pid!)?.name ?? pid!);
                return `${spellName} (T${g.tier}${props.length ? ` · ${props.join(', ')}` : ''})`;
              });
            const netherTraits = slot.nether.enabled
              ? slot.nether.traitIds.filter(Boolean).map((id) => index.traitById.get(id!)?.name ?? id!)
              : [];
            const netherSpells = slot.nether.enabled
              ? slot.nether.spellIds.filter(Boolean).map((id) => index.spellById.get(id!)?.name ?? id!)
              : [];
            const relicPlan = b.relics.find((r) => r.bearer === i && r.relicId);
            const relic = relicPlan && relicPlan.relicId ? index.relicById.get(relicPlan.relicId) : null;
            partySlots.push({
              index: i,
              creature: { name: creature.name, sprite: creature.sprite, klass: creature.klass },
              fusionName: fusion?.name ?? null,
              fusionTrait: fusion ? (index.traitById.get(fusion.traitId)?.name ?? null) : null,
              artifactTypeName: slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId)?.name ?? null : null,
              artifactTier: slot.artifact.tier,
              extraUpgrade: slot.artifact.extraUpgrade,
              artifactTraitName: artifactTrait?.name ?? null,
              statMods,
              trickMods,
              gemLines,
              netherEnabled: slot.nether.enabled,
              netherTraits,
              netherSpells,
              relicName: relic?.name ?? null,
              relicRank: relicPlan?.rank ?? null,
              notes: slot.notes,
            });
          });

          const noteFields: { key: string; label: string; text: string | undefined; wide?: boolean }[] = [
            { key: 'when', label: 'When to use', text: rec.whenToUse, wide: true },
            { key: 'mandatory', label: 'Mandatory / how it works', text: rec.mandatory, wide: true },
            { key: 'gate', label: 'Acquisition / gate notes', text: rec.gate },
            { key: 'weakness', label: 'Weaknesses', text: rec.weakness },
            { key: 'setup', label: 'Setup', text: rec.setup, wide: true },
            { key: 'anoint', label: 'Anointment notes', text: rec.anointNotes },
            { key: 'relic', label: 'Relic notes', text: rec.relicNotes },
          ];
          const visibleNotes = noteFields.filter((n) => !!n.text && n.text.trim().length > 0);

          return (
            <div className="preset-detail shared-detail">
              <div className="lib-detail-badges">
                <span className="approved-badge">
                  <ShieldCheck size={12} aria-hidden="true" /> Approved build
                </span>
                <span className={`stage-tag stage-${rec.stage}`}>{stageLabel}</span>
                {rec.rd != null && (
                  <span className="depth-tag" title="Tested Realm Depth reported by the submitter">Tested RD {rec.rd}</span>
                )}
                {rec.experimental && <span className="shared-exp-tag">Experimental</span>}
              </div>

              <div className="shared-approval">
                <span>Reviewed &amp; approved by <strong>{reviewer}</strong> · {formatDate(rec.approvedAt || rec.reviewedAt)}</span>
                <span>Submitted by <strong>{author}</strong></span>
              </div>

              {rec.tags.length > 0 && (
                <div className="shared-tags">
                  {rec.tags.map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
                </div>
              )}

              {rec.description && <p className="preset-summary">{rec.description}</p>}

              {rec.reviewerNote && (
                <div className="shared-reviewer-note">
                  <span className="preset-origin-label">Reviewer note</span>
                  <p>{rec.reviewerNote}</p>
                </div>
              )}

              {rec.contentWarnings && rec.contentWarnings.length > 0 && (
                <div className="shared-warning-strip">
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span><strong>Content warnings:</strong> {rec.contentWarnings.join(' · ')}</span>
                </div>
              )}

              {visibleNotes.length > 0 && (
                <div className="shared-notes">
                  {visibleNotes.map((n) => (
                    <div className={`lib-detail-block shared-note${n.wide ? ' shared-note-wide' : ''}`} key={n.key}>
                      <span className="preset-origin-label">{n.label}</span>
                      <p>{n.text}</p>
                    </div>
                  ))}
                </div>
              )}

              <section className="shared-section">
                <h3>Party</h3>
                {partySlots.length === 0 ? (
                  <p className="muted small">No creatures listed in this build.</p>
                ) : (
                  <ul className="lib-party-list">
                    {partySlots.map((s) => {
                      const artifactPlanned = !!s.artifactTypeName || s.artifactTier > 1 || s.extraUpgrade || !!s.artifactTraitName
                        || s.statMods.length > 0 || s.trickMods.length > 0;
                      return (
                        <li key={s.index}>
                          <span className="lib-party-slot">Slot {s.index + 1}</span>
                          <CreatureSprite name={s.creature.name} sprite={s.creature.sprite} klass={s.creature.klass} size="xs" />
                          <span className="lib-party-main">
                            <span>
                              <strong>{s.creature.name}</strong>
                              {s.fusionName ? (
                                <> fused with <strong>{s.fusionName}</strong>{s.fusionTrait ? <em> ({s.fusionTrait})</em> : null}</>
                              ) : null}
                            </span>
                            <span className="lib-party-sub">
                              {artifactPlanned ? (
                                <>
                                  Artifact: {s.artifactTypeName ?? 'No type'} · Tier {s.artifactTier}
                                  {s.extraUpgrade ? ' · extra upgrade' : ''}
                                  {s.artifactTraitName ? ` · Artifact trait: ${s.artifactTraitName}` : ''}
                                  {s.statMods.length ? ` · Stat mods: ${s.statMods.join(', ')}` : ''}
                                  {s.trickMods.length ? ` · Trick mods: ${s.trickMods.join(', ')}` : ''}
                                </>
                              ) : 'Artifact: none planned'}
                            </span>
                            {s.gemLines.length > 0 && <span className="lib-party-sub">Spell Gems: {s.gemLines.join('; ')}</span>}
                            {s.netherEnabled && (s.netherTraits.length > 0 || s.netherSpells.length > 0) && (
                              <span className="lib-party-sub">
                                Nether Stone: {s.netherTraits.length ? s.netherTraits.join(', ') : 'no trait targets'}
                                {s.netherSpells.length ? ` · Spells: ${s.netherSpells.join(', ')}` : ''}
                              </span>
                            )}
                            {s.relicName && (
                              <span className="lib-party-sub">
                                Relic: {s.relicName}{s.relicRank && s.relicRank > 1 ? ` (rank ${s.relicRank})` : ''}
                              </span>
                            )}
                            {s.notes && <span className="lib-party-sub">Slot notes: {s.notes}</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="shared-section">
                <h3>Team setup</h3>
                <dl className="preset-facts shared-facts">
                  <div><dt>Specialization</dt><dd>{specLabel}</dd></div>
                  <div><dt>Anointments</dt><dd>{anointments.length ? anointments.join(', ') : 'None'}</dd></div>
                  <div><dt>Relics</dt><dd>{relicFacts.length ? relicFacts.join('; ') : 'None'}</dd></div>
                  <div><dt>Cards</dt><dd>{cardFacts.length ? cardFacts.join('; ') : 'None'}</dd></div>
                  <div><dt>Guilds</dt><dd>{guildFacts.length ? guildFacts.join('; ') : 'None'}</dd></div>
                </dl>
              </section>

              <div className="preset-origin shared-provenance">
                <span className="preset-origin-label">Provenance</span>
                {(sourceUrl || plannerUrl) ? (
                  <ul className="preset-origin-links">
                    {sourceUrl && (
                      <li>
                        <a href={sourceUrl} target="_blank" rel="noreferrer noopener">
                          <ExternalLink size={12} aria-hidden="true" /> Source link
                        </a>
                      </li>
                    )}
                    {plannerUrl && (
                      <li>
                        <a href={plannerUrl} target="_blank" rel="noreferrer noopener">
                          <ExternalLink size={12} aria-hidden="true" /> Planner link
                        </a>
                      </li>
                    )}
                  </ul>
                ) : (
                  <p className="lib-detail-prov">No external source or Planner link was provided.</p>
                )}
                {rec.provenanceNote && <p className="lib-detail-prov">{rec.provenanceNote}</p>}
                <dl className="preset-facts shared-facts shared-record-facts">
                  <div><dt>Approved</dt><dd>{formatDate(rec.approvedAt)}</dd></div>
                  <div><dt>Reviewed</dt><dd>{formatDate(rec.reviewedAt)}</dd></div>
                  <div><dt>Revision</dt><dd>{rec.publishedRevision ? `Published revision ${rec.publishedRevision}` : '—'}</dd></div>
                  <div><dt>License</dt><dd>{licenseLabel(rec.license)}</dd></div>
                </dl>
              </div>

              <div className="row-wrap preset-actions shared-actions">
                <button type="button" className="btn" onClick={() => copySharedBuild(rec, 'save')}>
                  <Copy size={14} aria-hidden="true" /> Save a copy
                </button>
                <button type="button" className="btn" onClick={() => copySharedBuild(rec, 'workbench')}>
                  Save &amp; open Edit <ArrowRight size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => copySharedBuild(rec, 'playbook')}
                  title="Saves a copy to Saved builds and opens its printable Playbook"
                >
                  <FileText size={14} aria-hidden="true" /> Save &amp; open Playbook
                </button>
              </div>
              <p className="shared-approval-note">Approval covers legality, clarity and credit review; it is not a guarantee of meta strength.</p>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={importOpen}
        onClose={closeImport}
        title="Import build"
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
            <button type="button" className="btn btn-ghost" onClick={closeImport}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={() => tryImport(importText)} disabled={!importText.trim()}>
              <Upload size={14} aria-hidden="true" /> Import build
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete this build?"
        size="sm"
      >
        <p className="muted">“{deleteTarget?.name}” will be removed from Saved builds on this device. Export a build copy first to keep it.</p>
        <div className="row-wrap" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>Cancel</button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              if (deleteTarget) {
                deleteBuild(deleteTarget.id);
                setNotice(`Deleted “${deleteTarget.name}”.`);
              }
              setDeleteTarget(null);
            }}
          >
            <Trash2 size={14} aria-hidden="true" /> Delete build
          </button>
        </div>
      </Modal>

      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}
