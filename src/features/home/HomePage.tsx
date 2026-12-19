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
import type { Build } from '../../lib/types';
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

export function HomePage() {
  const { data, index } = useAppData();
  const { builds, createBuild, importBuild, deleteBuild, duplicateBuild } = useBuilds();
  const navigate = useNavigate();
  const { code } = useParams<{ code?: string }>();
  const [query, setQuery] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Build | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoImported = useRef(false);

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
    const t = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const filteredBuilds = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...builds].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    if (!q) return sorted;
    return sorted.filter((b) => {
      const spec = b.specializationId ? index.specById.get(b.specializationId)?.name ?? '' : '';
      const names = b.party.map((s) => (s.creatureId ? index.creatureById.get(s.creatureId)?.name ?? '' : '')).join(' ');
      return `${b.name} ${spec} ${names} ${b.notes}`.toLowerCase().includes(q);
    });
  }, [builds, query, index]);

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

  const tc = data.meta.textConfidence;

  return (
    <div className="home">
      <div className="page-wrap">
        <header className="home-head">
          <div className="home-head-copy">
            <h1>Builds</h1>
            <p>Local build library. Saved in this browser only — export a file or share a link to move a build to another device.</p>
          </div>
          <div className="section-actions">
            <div className="search-field home-search">
              <Search size={14} aria-hidden="true" />
              <input type="search" placeholder="Search builds, creatures, specs…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search builds" />
            </div>
            <button type="button" className="btn" onClick={() => { setImportError(null); setImportOpen(true); }}><Upload size={14} aria-hidden="true" /> Import</button>
            <button type="button" className="btn btn-primary" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={14} aria-hidden="true" /> New build</button>
          </div>
        </header>

        <div className="home-layout">
          <main className="builds-panel">
            {builds.length === 0 ? (
              <EmptyState
                icon={<Layers size={18} />}
                title="No builds yet"
                action={
                  <div className="row-wrap" style={{ justifyContent: 'center' }}>
                    <button type="button" className="btn btn-primary" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={14} aria-hidden="true" /> New build</button>
                    <button type="button" className="btn" onClick={() => { setImportOpen(true); setImportError(null); }}><Upload size={14} aria-hidden="true" /> Import a build</button>
                  </div>
                }
              >
                Start from a blank sheet, import an exported .atlas.json file, or paste a share code.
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
                            {b.isSample && <span className="mini-tag mini-gold">Sample</span>}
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
                <Link to="/codex" className="btn btn-block"><BookOpen size={14} aria-hidden="true" /> Browse Codex</Link>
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
                Text verified against game build {data.meta.steamBuildId || '20548371'}: <strong>{formatNumber(tc.traitsVerified)}</strong>/{formatNumber(tc.traitsTotal)} traits, <strong>{formatNumber(tc.spellsVerified)}</strong>/{formatNumber(tc.spellsTotal)} spells{typeof tc.perksVerified === 'number' ? <> , <strong>{formatNumber(tc.perksVerified)}</strong>/{formatNumber(tc.perksTotal ?? data.perks.length)} perks</> : null}.
              </p>
              <Link to="/data" className="side-link">Sources, rules &amp; gaps <ArrowRight size={13} aria-hidden="true" /></Link>
            </section>
          </aside>
        </div>
      </div>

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
