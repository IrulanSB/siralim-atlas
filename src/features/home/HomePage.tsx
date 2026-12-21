import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, BarChart3, BookOpen, CheckCircle2, ChevronRight, Copy, Download, ExternalLink, FileJson,
  FileText, Layers, ListChecks, Plus, Search, Trash2, Upload, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { decodeBuild } from '../../lib/codec';
import {
  COMMUNITY_DIRECTORY_LABEL, COMMUNITY_DIRECTORY_URL, COMMUNITY_STAGE_FILTERS, communityBuildsOf, communityOriginOf,
  communitySpecLabel, confidenceShort, confidenceTone, stageFilterFor,
} from '../../lib/community';
import type { Build, CommunityBuildRecord } from '../../lib/types';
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

const LIB_PAGE = 30;
const STAGE_BADGE: Record<string, string> = {
  story: 'Story', 'post-story': 'Post-story', gotg: 'Gate', guilds: 'Guilds', unknown: 'Unstated',
};

type LibStage = 'all' | 'story' | 'post-story' | 'gotg' | 'guilds' | 'unknown';

export function HomePage() {
  const { data, index } = useAppData();
  const { builds, createBuild, importBuild, deleteBuild, duplicateBuild } = useBuilds();
  const navigate = useNavigate();
  const { code } = useParams<{ code?: string }>();
  const [tab, setTab] = useState<'library' | 'mine'>(() => (builds.length === 0 ? 'library' : 'mine'));
  const [query, setQuery] = useState('');
  const [libSpec, setLibSpec] = useState('all');
  const [libStage, setLibStage] = useState<LibStage>('all');
  const [libVisible, setLibVisible] = useState(LIB_PAGE);
  const [detail, setDetail] = useState<CommunityBuildRecord | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Build | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoImported = useRef(false);

  const community = useMemo(() => communityBuildsOf(data), [data]);
  const specOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of community) counts.set(communitySpecLabel(b), (counts.get(communitySpecLabel(b)) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => (a[0] === 'Any specialization' ? 1 : 0) - (b[0] === 'Any specialization' ? 1 : 0) || a[0].localeCompare(b[0]));
  }, [community]);
  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = { all: community.length, story: 0, 'post-story': 0, gotg: 0, guilds: 0, unknown: 0 };
    for (const b of community) counts[b.stage] = (counts[b.stage] ?? 0) + 1;
    return counts;
  }, [community]);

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

  const filteredCommunity = useMemo(() => {
    return community.filter((b) => {
      if (libSpec !== 'all' && communitySpecLabel(b) !== libSpec) return false;
      if (libStage !== 'all' && b.stage !== libStage) return false;
      if (!q) return true;
      const names = b.build.party
        .flatMap((s) => [s.creatureId, s.fusionId].map((id) => (id ? index.creatureById.get(id)?.name ?? '' : '')))
        .join(' ');
      const anoints = b.build.anointments.map((id) => index.perkById.get(id)?.name ?? '').join(' ');
      return `${b.name} ${b.buildName} ${b.specName ?? 'any specialization'} ${b.author} ${b.stageLabel} ${b.confidenceLabel} ${b.description} ${b.mandatory} ${b.creaturesText} ${names} ${anoints}`.toLowerCase().includes(q);
    });
  }, [community, libSpec, libStage, q, index]);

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

  const copyCommunityBuild = (b: CommunityBuildRecord, mode: 'workbench' | 'playbook' | 'add' = 'workbench') => {
    // Keep the origin community id so the copy remembers its author, source links and planner link.
    const created = importBuild({ ...b.build, name: uniqueBuildName(b.buildName), originCommunityId: b.id });
    setDetail(null);
    if (mode === 'workbench') {
      navigate(`/build/${created.id}`);
    } else if (mode === 'playbook') {
      navigate(`/build/${created.id}/playbook`);
    } else {
      setNotice(`Added “${created.name}” to My builds.`);
      setTab('mine');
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

  const stageTabs: { id: LibStage; label: string; band: string }[] = [
    { id: 'all', label: 'All', band: '' },
    ...COMMUNITY_STAGE_FILTERS.map((s) => ({ id: s.id as LibStage, label: s.label, band: s.band })),
    { id: 'unknown', label: 'Unstated', band: '' },
  ];

  return (
    <div className="home">
      <div className="page-wrap">
        <header className="home-head">
          <div className="home-head-copy">
            <h1>Builds</h1>
            <p>
              <strong>{formatNumber(community.length)} real community builds</strong>, each decoded from a public Siralim Planner link —
              creatures, fusions, traits, Nether traits, Anointments and Relics exactly as shared by their authors. Filter by specialization or era,
              open the author's original post, then load one into the workbench, Numbers or Playbook.
            </p>
          </div>
          <div className="section-actions">
            <div className="search-field home-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                placeholder={tab === 'library' ? 'Search builds, authors, specs, creatures…' : 'Search builds, creatures, specs…'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={tab === 'library' ? 'Search community builds' : 'Search my builds'}
              />
            </div>
            <button type="button" className="btn" onClick={() => { setImportError(null); setImportOpen(true); }}><Upload size={14} aria-hidden="true" /> Import</button>
            <button type="button" className="btn btn-primary" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={14} aria-hidden="true" /> New build</button>
          </div>
        </header>

        <div className="home-tabs" role="tablist" aria-label="Build library and my builds">
          <button type="button" role="tab" aria-selected={tab === 'library'} className={`home-tab${tab === 'library' ? ' is-active' : ''}`} onClick={() => setTab('library')}>
            <BookOpen size={14} aria-hidden="true" /> Build library <span className="home-tab-count">{formatNumber(community.length)}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'mine'} className={`home-tab${tab === 'mine' ? ' is-active' : ''}`} onClick={() => setTab('mine')}>
            <Layers size={14} aria-hidden="true" /> My builds <span className="home-tab-count">{formatNumber(builds.length)}</span>
          </button>
          <span className="home-tab-note">Local saves · export or share links to move builds between devices</span>
        </div>

        {tab === 'library' ? (
          <main className="lib-panel" role="tabpanel" aria-label="Community build library">
            <div className="lib-filters">
              <label className="lib-filter-field">
                <span>Specialization</span>
                <select className="select select-sm" value={libSpec} onChange={(e) => setLibSpec(e.target.value)} aria-label="Filter by specialization">
                  <option value="all">All specializations ({community.length})</option>
                  {specOptions.map(([name, count]) => (
                    <option key={name} value={name}>{name} ({count})</option>
                  ))}
                </select>
              </label>
              <div className="chip-row" role="group" aria-label="Filter by era and Realm Depth">
                {stageTabs.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`chip${libStage === s.id ? ' is-active' : ''}`}
                    aria-pressed={libStage === s.id}
                    onClick={() => setLibStage(s.id)}
                    title={s.id === 'unknown' ? 'The source post does not state a stage or Realm Depth' : (stageFilterFor(s.id).hint || 'Every era')}
                  >
                    {s.label} {stageCounts[s.id] ?? 0}{s.band && <span className="chip-depth">{s.band}</span>}
                  </button>
                ))}
              </div>
              <span className="lib-count">Showing <strong>{formatNumber(Math.min(libVisible, filteredCommunity.length))}</strong> of <strong>{formatNumber(filteredCommunity.length)}</strong></span>
            </div>

            {community.length === 0 ? (
              <EmptyState icon={<BookOpen size={18} aria-hidden="true" />} title="No community builds loaded">
                The community library shard is empty.
              </EmptyState>
            ) : filteredCommunity.length === 0 ? (
              <EmptyState icon={<Search size={17} />} title="No community builds match those filters" action={<button type="button" className="btn" onClick={() => { setQuery(''); setLibSpec('all'); setLibStage('all'); }}>Clear filters</button>}>
                Try another specialization, era, or search term (author names and creatures work too).
              </EmptyState>
            ) : (
              <>
                <div className="lib-list">
                  {filteredCommunity.slice(0, libVisible).map((b) => {
                    const chips = partyChips(b.build, 4);
                    const filled = b.build.party.filter((s) => s.creatureId).length;
                    return (
                      <article className="lib-row" key={b.id}>
                        <div className="lib-row-main">
                          <div className="lib-row-top">
                            <button type="button" className="lib-row-name" onClick={() => setDetail(b)} title="Open community build details">{b.name}</button>
                            <span className={`stage-tag stage-${b.stage}`}>{STAGE_BADGE[b.stage] ?? b.stage}</span>
                            {b.rd != null && <span className="depth-tag" title="Realm Depth mentioned in the source post (author-stated, not verified)">RD {b.rd}</span>}
                            <span className={`conf-tag conf-${confidenceTone(b.confidence)}`} title={b.confidenceLabel}>{confidenceShort(b.confidence)}</span>
                            {b.experimental && <span className="lib-role">Experimental</span>}
                          </div>
                          <p className="lib-byline">
                            <strong>{communitySpecLabel(b)}</strong> · by {b.author} · {b.stageLabel} · {b.extras.creatureCount} creature{b.extras.creatureCount === 1 ? '' : 's'}{b.extras.fusionCount > 0 ? ` · ${b.extras.fusionCount} fused` : ''}
                          </p>
                          {b.description && <p className="lib-summary">{b.description}</p>}
                          <div className="build-party">
                            {chips.map((c) => (
                              <span className="build-party-chip" key={c.key} title={c.fusion ? `${c.name} fused with ${c.fusion} — carries both traits and takes ${c.fusion}'s class` : c.name}>
                                <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xs" />
                                <span className="build-party-pair">
                                  <span className="build-party-name">{c.name}</span>
                                  {c.fusion && <span className="build-party-fusion">+ {c.fusion}</span>}
                                </span>
                              </span>
                            ))}
                            {filled > 4 && <span className="build-empty-party">+{filled - 4} more</span>}
                          </div>
                        </div>
                        <div className="lib-row-actions">
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(b)}>Details</button>
                          <button type="button" className="btn btn-sm btn-gold" onClick={() => copyCommunityBuild(b)}>Use build</button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {filteredCommunity.length > libVisible && (
                  <div className="lib-more">
                    <button type="button" className="btn" onClick={() => setLibVisible((v) => v + LIB_PAGE)}>
                      Show 30 more <ChevronRight size={14} aria-hidden="true" />
                    </button>
                    <span>Showing {formatNumber(Math.min(libVisible, filteredCommunity.length))} of {formatNumber(filteredCommunity.length)} community builds</span>
                  </div>
                )}
              </>
            )}

            <details className="lib-community">
              <summary>About this library — sources, credits and what the planner links do (not) encode</summary>
              <p className="lib-community-note">
                Every build here is a real community build decoded from a public Siralim Planner link. Sources: <a href={COMMUNITY_DIRECTORY_URL} target="_blank" rel="noreferrer noopener">{COMMUNITY_DIRECTORY_LABEL}</a> (16 tested builds)
                plus public Reddit, Steam Community, Something Awful, YouTube and wiki posts. Each card credits its author, links the original post and states the era confidence.
              </p>
              <p className="lib-community-note">
                A Siralim Planner link encodes only the specialization, six creatures with their innate + fused + Artifact traits, Nether Stone trait targets, Anointments and Relics.
                Artifact types/tiers/materials, Spell Gems, cards, scrolls and specialization perks are not part of the link, so they stay empty (Checks lists them as soft warnings) until you fill them in or read the author&apos;s guide.
              </p>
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
                      <button type="button" className="btn" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={14} aria-hidden="true" /> New blank build</button>
                    </div>
                  }
                >
                  Add a community build from the library, import a share link or code, or start a blank build. Saves stay in this browser.
                </EmptyState>
              ) : filteredBuilds.length === 0 ? (
                <EmptyState icon={<Search size={17} />} title="No builds match that search" action={<button type="button" className="btn" onClick={() => setQuery('')}>Clear search</button>}>
                  Try a specialization, creature name or part of the build name.
                </EmptyState>
              ) : (
                <div className="build-list">
                  {filteredBuilds.map((b) => {
                    const issues = validateBuild(b, data, index);
                    const sum = summarizeIssues(issues);
                    const spec = b.specializationId ? index.specById.get(b.specializationId) : null;
                    const origin = communityOriginOf(data, b);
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
                              {origin && <span title={`Copied from community build by ${origin.author}`}>by {origin.author}</span>}
                              <span className="build-updated">{formatDate(b.updatedAt)}</span>
                            </div>
                          </div>
                          <div className="build-party">
                            {partyChips(b, 6).map((c) => (
                              <span className="build-party-chip" key={c.key} title={c.fusion ? `Slot ${c.slot}: ${c.name} fused with ${c.fusion}` : `Slot ${c.slot}: ${c.name}`}>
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
                  <button type="button" className="btn btn-block" onClick={() => setTab('library')}><BookOpen size={14} aria-hidden="true" /> Build library ({formatNumber(community.length)})</button>
                </div>
                <p className="side-note">Builds stay in this browser. Open a build’s <strong>Playbook</strong> to print the sheet with its acquisition route, or <strong>Numbers</strong> to see modeled damage and coverage. Use <strong>Playbook → Share</strong> / <strong>Export JSON</strong> to move it to your phone or another PC.</p>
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
                  Sourced from your installed 2.0 game files and the Siralim Wiki. Texts verified in game build {data.meta.steamBuildId || '20548371'}: <strong>{formatNumber(verifiedTexts)}</strong> / {formatNumber(totalTexts)} (traits, spells, perks, card effects, relic ranks, artifact materials, gem properties).
                </p>
                <Link to="/data" className="side-link">Sources, rules &amp; gaps <ArrowRight size={13} aria-hidden="true" /></Link>
              </section>
            </aside>
          </div>
        )}
      </div>

      {/* Community build detail modal */}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? detail.name : ''}
        subtitle={detail ? `${communitySpecLabel(detail)} · by ${detail.author} · ${detail.stageLabel}` : undefined}
        size="lg"
      >
        {detail && (() => {
          const b = detail.build;
          const party = partyChips(b, 6);
          const partySlots = b.party.map((slot, i) => {
            const c = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
            const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
            const at = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) : null;
            const nt = slot.nether.enabled ? slot.nether.traitIds.filter(Boolean).map((id) => index.traitById.get(id!)?.name ?? '').filter(Boolean) : [];
            const rl = slot.id ? b.relics.find((r) => r.bearer === i && r.relicId) : null;
            const relic = rl?.relicId ? index.relicById.get(rl.relicId) : null;
            return { i, c, f, at, nt, relic };
          }).filter((x) => x.c);
          const anointments = b.anointments.map((id) => index.perkById.get(id)?.name ?? id);
          const relics = b.relics.map((r, i) => ({ slot: (r.bearer ?? i) + 1, name: index.relicById.get(r.relicId ?? '')?.name ?? '?' }));
          const encoded = [
            b.party.some((s) => s.creatureId) && 'creatures',
            b.party.some((s) => s.fusionId) && 'fusions',
            b.party.some((s) => s.artifactTraitId) && 'Artifact traits',
            b.party.some((s) => s.nether.enabled) && 'Nether trait targets',
            anointments.length > 0 && 'Anointments',
            relics.length > 0 && 'Relics',
          ].filter(Boolean) as string[];
          return (
            <div className="preset-detail">
              <div className="lib-detail-badges">
                <span className={`stage-tag stage-${detail.stage}`}>{STAGE_BADGE[detail.stage] ?? detail.stage}</span>
                {detail.rd != null && <span className="depth-tag">RD {detail.rd} mentioned</span>}
                <span className={`conf-tag conf-${confidenceTone(detail.confidence)}`}>{detail.confidenceLabel}</span>
                {detail.experimental && <span className="lib-role">Experimental</span>}
                <span className="lib-role">{detail.specName ?? 'Any specialization'}</span>
              </div>
              {detail.description && <p className="preset-summary">{detail.description}</p>}
              {detail.mandatory && (
                <div className="lib-detail-block">
                  <span className="preset-origin-label">Mandatory / how it works</span>
                  <p>{detail.mandatory}</p>
                </div>
              )}
              {detail.setup && (
                <details className="lib-detail-more">
                  <summary>Full written setup from the author&apos;s guide</summary>
                  <p className="lib-detail-pre">{detail.setup}</p>
                </details>
              )}
              {(detail.gate || detail.weakness) && (
                <div className="lib-detail-grid">
                  {detail.gate && <div className="lib-detail-block"><span className="preset-origin-label">Acquisition / gate notes</span><p>{detail.gate}</p></div>}
                  {detail.weakness && <div className="lib-detail-block"><span className="preset-origin-label">Weaknesses</span><p>{detail.weakness}</p></div>}
                </div>
              )}

              <section>
                <h3>Party</h3>
                <ul className="lib-party-list">
                  {partySlots.map(({ i, c, f, at, nt, relic }) => (
                    <li key={i}>
                      <span className="lib-party-slot">Slot {i + 1}</span>
                      <CreatureSprite name={c!.name} sprite={c!.sprite} klass={c!.klass} size="xs" />
                      <span className="lib-party-main">
                        <span><strong>{c!.name}</strong>{f ? <> fused with <strong>{f.name}</strong> <em>({f.klass} · {index.traitById.get(f.traitId)?.name ?? '?'})</em></> : null}</span>
                        <span className="lib-party-sub">
                          {at ? <>Artifact trait: {at.name}</> : 'No Artifact trait in link'}
                          {relic ? <> · Relic: {relic.name}</> : ''}
                          {nt.length > 0 ? <> · Nether targets: {nt.join(', ')}</> : ''}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                {party.length > 0 && <div className="build-party lib-detail-chips">{party.map((c) => (
                  <span className="build-party-chip" key={c.key}><CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xs" /><span className="build-party-pair"><span className="build-party-name">{c.name}</span>{c.fusion && <span className="build-party-fusion">+ {c.fusion}</span>}</span></span>
                ))}</div>}
              </section>

              <section>
                <h3>Team setup from the planner link</h3>
                <dl className="preset-facts">
                  <div><dt>Specialization</dt><dd>{detail.specName ?? 'Any specialization (none encoded on a spec)'}</dd></div>
                  <div><dt>Anointments</dt><dd>{anointments.length ? anointments.join(', ') : 'None encoded'}</dd></div>
                  <div><dt>Relics</dt><dd>{relics.length ? relics.map((r) => `Slot ${r.slot}: ${r.name}`).join(', ') : 'None encoded'}</dd></div>
                  <div><dt>Artifact traits</dt><dd>{detail.extras.artifactTraitCount || 'None'}</dd></div>
                  <div><dt>Nether trait targets</dt><dd>{detail.extras.netherTraitCount || 'None'}</dd></div>
                </dl>
                <p className="lib-detail-note">
                  <strong>Encoded in the planner link:</strong> {encoded.length ? encoded.join(', ') : 'nothing beyond the link'}.
                  {' '}<strong>Not encoded:</strong> {detail.extras.missing.join(', ')} (and scrolls / personality / realm instability). Those stay empty until you fill them in the workbench — Checks flags the missing Artifact types as soft warnings.
                </p>
              </section>

              <div className="preset-origin">
                <span className="preset-origin-label">Where this build comes from</span>
                <ul className="preset-origin-links">
                  <li>
                    <a href={detail.plannerUrl} target="_blank" rel="noreferrer noopener">
                      <ExternalLink size={12} aria-hidden="true" /> Siralim Planner link
                      <span> · exact share link this build was decoded from</span>
                    </a>
                  </li>
                  <li>
                    <a href={detail.sourceUrl} target="_blank" rel="noreferrer noopener">
                      <ExternalLink size={12} aria-hidden="true" /> {detail.sourceLabel}
                      <span> · by {detail.author}</span>
                    </a>
                  </li>
                  <li>
                    <a href={COMMUNITY_DIRECTORY_URL} target="_blank" rel="noreferrer noopener">
                      <ExternalLink size={12} aria-hidden="true" /> {COMMUNITY_DIRECTORY_LABEL}
                    </a>
                  </li>
                </ul>
                {detail.provenanceNote && <p className="lib-detail-prov">{detail.provenanceNote}</p>}
                {detail.anointNotes && <p className="lib-detail-prov"><strong>Author on Anointments:</strong> {detail.anointNotes}</p>}
                {detail.relicNotes && <p className="lib-detail-prov"><strong>Author on Relics:</strong> {detail.relicNotes}</p>}
              </div>

              <div className="row-wrap preset-actions">
                <button type="button" className="btn" onClick={() => copyCommunityBuild(detail, 'add')}>Add to my builds</button>
                <button type="button" className="btn" onClick={() => copyCommunityBuild(detail, 'workbench')}>Add &amp; open in workbench <ArrowRight size={14} aria-hidden="true" /></button>
                <button type="button" className="btn btn-primary" onClick={() => copyCommunityBuild(detail, 'playbook')} title="Adds a copy to My builds and opens its printable Playbook"><FileText size={14} aria-hidden="true" /> Playbook</button>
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
