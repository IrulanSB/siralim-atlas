import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, BookOpen, Check, CheckCircle2, ChevronRight, Copy, Database, Download, FileJson,
  Layers, MapPin, Plus, Scale, Search, ShieldCheck, Sparkles, Trash2, Upload, X, XCircle, Info,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { decodeBuild } from '../../lib/codec';
import type { Build } from '../../lib/types';
import { CreatureSprite, ClassBadge, ConfidenceBadge, EmptyState, Modal, ClassDot } from '../../components/ui';
import { formatDate, formatNumber, pluralize } from '../../lib/format';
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

function HeroSheet() {
  const { data, index } = useAppData();
  const { builds } = useBuilds();
  const build = builds[0] ?? null;
  const issues = useMemo(() => (build ? validateBuild(build, data, index) : []), [build, data, index]);
  const sum = summarizeIssues(issues);
  const spec = build?.specializationId ? index.specById.get(build.specializationId) : null;
  const slots = build ? build.party.map((s, i) => ({ s, i })).filter(({ s }) => s.creatureId).slice(0, 3) : [];
  const sampleCreatures = slots.length > 0 ? slots : [
    { s: { creatureId: data.creatures.find((c) => c.hasStats && c.klass === 'Life')?.id ?? null, artifact: { typeId: 'shield' } }, i: 0 },
    { s: { creatureId: data.creatures.find((c) => c.hasStats && c.klass === 'Nature')?.id ?? null, artifact: { typeId: 'staff' } }, i: 1 },
    { s: { creatureId: data.creatures.find((c) => c.hasStats && c.klass === 'Death')?.id ?? null, artifact: { typeId: 'sword' } }, i: 2 },
  ];
  const firstTrait = build?.party[0]?.artifactTraitId ? index.traitById.get(build.party[0].artifactTraitId!) : [...index.traitById.values()].find((t) => t.name === 'Lord of the Castle');

  return (
    <div className="hero-sheet" aria-hidden="true">
      <div className="hero-sheet-glow" />
      <div className="sheet-card">
        <div className="sheet-top">
          <div>
            <div className="sheet-kicker">Loadout sheet</div>
            <div className="sheet-title">{build ? build.name.replace(' — sample', '') : 'Cleric Bulwark'}</div>
          </div>
          <span className="mini-tag mini-gold">{spec?.name ?? 'Cleric'}</span>
        </div>
        <div className="sheet-party">
          {sampleCreatures.map(({ s, i }, idx) => {
            const creature = s.creatureId ? index.creatureById.get(s.creatureId) : null;
            if (!creature) return null;
            const art = 'artifact' in s ? (s.artifact as { typeId?: string | null }) : null;
            const artType = art?.typeId ? index.artifactTypeById.get(art.typeId) : null;
            return (
              <div className="sheet-slot" key={idx}>
                <span className="sheet-slot-no">0{idx + 1}</span>
                <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="sm" />
                <div className="sheet-slot-text">
                  <div className="sheet-slot-name">{creature.name}</div>
                  <div className="sheet-slot-sub"><ClassBadge klass={creature.klass} muted />{artType ? <span>· {artType.name}</span> : null}</div>
                </div>
                <Check size={14} className="sheet-slot-ok" />
              </div>
            );
          })}
        </div>
        <div className="sheet-source">
          <div className="sheet-source-head">
            <MapPin size={13} />
            <span>Where to get it</span>
            <span className="sheet-source-chip">Trait slot</span>
          </div>
          <div className="sheet-source-title">{firstTrait?.name ?? 'Lord of the Castle'}</div>
          <div className="sheet-source-line"><span className="mini-tag mini-gold">Community</span> Innate on {firstTrait?.creature ?? 'Besieged Beast'} · material: {firstTrait?.materialName ?? 'Ominous Stone Crest'}</div>
          <div className="sheet-source-line is-muted">or Assassination Mission · Artifact Trait Slot</div>
        </div>
        <div className="sheet-foot">
          <div className="sheet-check">
            {build ? (
              <>
                <span className={`sheet-count ${sum.error ? 'is-bad' : 'is-ok'}`}>{sum.error ? <XCircle size={13} /> : <CheckCircle2 size={13} />}{sum.error} errors</span>
                <span className={`sheet-count ${sum.warning ? 'is-warn' : 'is-ok'}`}><AlertTriangle size={13} />{sum.warning} warnings</span>
              </>
            ) : (
              <span className="sheet-count is-ok"><CheckCircle2 size={13} />0 errors</span>
            )}
          </div>
          <span className="sheet-stamp">2.0 · {formatDate(data.meta.snapshot === '2026-12-19' ? '2026-12-19' : data.meta.generatedAt)}</span>
        </div>
      </div>
      <div className="hero-float hero-float-a"><ConfidenceBadge confidence="verified" small /> <span>game build {data.meta.steamBuildId || '2.0'}</span></div>
      <div className="hero-float hero-float-b"><Sparkles size={13} /><span>Every pick shows its sources — or its gaps</span></div>
    </div>
  );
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

  const totalRecords = Object.values(data.meta.coverage).reduce((a, c) => a + c.total, 0);
  const sourcedRecords = Object.values(data.meta.coverage).reduce((a, c) => a + c.sourced, 0);
  const sourcePct = totalRecords ? Math.round((sourcedRecords / totalRecords) * 100) : 0;
  const sampleBuildsAvailable = builds.length === 0;

  return (
    <div className="home">
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-copy">
            <div className="hero-eyebrow"><span className="hero-rule" />Siralim Ultimate · 2.0 Build Planner &amp; Sourcebook</div>
            <h1>Build the party.<br /><em>Know where every piece comes from.</em></h1>
            <p className="hero-lede">
              Plan a six-creature party, socket every Artifact and Spell Gem, choose specializations, Anointments and Relics — then pull a clean sheet with a sourced trail for every single pick. No accounts. No guesswork. No made-up mechanics.
            </p>
            <div className="hero-actions">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}>
                <Plus size={17} /> Start a new build
              </button>
              <Link to="/codex" className="btn btn-secondary btn-lg"><BookOpen size={16} /> Browse the Codex</Link>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => { setImportError(null); setImportOpen(true); }}>
                <Upload size={15} /> Import a build
              </button>
            </div>
            <div className="hero-stats">
              <div className="hero-stat"><strong>{formatNumber(data.meta.counts.creatures)}</strong><span>creatures indexed</span></div>
              <div className="hero-stat"><strong>{formatNumber(data.meta.counts.traits)}</strong><span>traits with text</span></div>
              <div className="hero-stat"><strong>{formatNumber(data.meta.counts.spells)}</strong><span>spells</span></div>
              <div className="hero-stat"><strong>{formatNumber(data.meta.counts.perks)}</strong><span>perks across {data.meta.counts.specs} specs</span></div>
            </div>
          </div>
          <HeroSheet />
        </div>
      </section>

      <section className="home-section builds-section" id="builds">
        <div className="page-wrap">
          <div className="section-head">
            <div>
              <div className="eyebrow">Your library</div>
              <h2>Builds</h2>
              <p className="section-sub">Stored in this browser only. Export a file or share code whenever you want to move one to another device.</p>
            </div>
            <div className="section-actions">
              <div className="search-field builds-search">
                <Search size={15} />
                <input type="search" placeholder="Search builds, creatures, specs…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search builds" />
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => { setImportError(null); setImportOpen(true); }}><Upload size={15} /> Import</button>
              <button type="button" className="btn btn-primary" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={16} /> New build</button>
            </div>
          </div>

          {builds.length === 0 ? (
            <EmptyState
              icon={<Layers size={20} />}
              title="Your library is empty"
              action={
                <div className="row-wrap" style={{ justifyContent: 'center' }}>
                  <button type="button" className="btn btn-primary" onClick={() => { const b = createBuild(); navigate(`/build/${b.id}`); }}><Plus size={15} /> New build</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setImportOpen(true); setImportError(null); }}><Upload size={15} /> Import a build</button>
                </div>
              }
            >
              Start from a blank sheet, import an exported .atlas.json file, or paste a share code.
            </EmptyState>
          ) : filteredBuilds.length === 0 ? (
            <EmptyState icon={<Search size={18} />} title="No builds match that search">Try a different name, specialization, or creature.</EmptyState>
          ) : (
            <div className="build-grid">
              {filteredBuilds.map((b) => {
                const spec = b.specializationId ? index.specById.get(b.specializationId) : null;
                const issues = validateBuild(b, data, index);
                const sum = summarizeIssues(issues);
                const filled = b.party.filter((s) => s.creatureId).length;
                const firstSpell = b.party.flatMap((s) => s.gems).find((g) => g.spellId)?.spellId;
                const spell = firstSpell ? index.spellById.get(firstSpell) : null;
                return (
                  <article className="build-card" key={b.id}>
                    <Link to={`/build/${b.id}`} className="build-card-main">
                      <div className="build-card-top">
                        <div className="build-card-tags">
                          {b.isSample && <span className="mini-tag mini-gold">Sample</span>}
                          {spec && <span className={`spec-tag ${spec.isChallenge ? 'is-challenge' : ''}`}><ClassDot klass={undefined} />{spec.name}</span>}
                          {!spec && <span className="spec-tag is-empty">No specialization</span>}
                        </div>
                        <span className="build-updated">{formatDate(b.updatedAt)}</span>
                      </div>
                      <h3 className="build-card-title">{b.name}</h3>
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
                      <div className="build-card-meta">
                        <span><Layers size={13} /> {filled}/6 party slots</span>
                        {spell && <span className="muted">· {spell.name}</span>}
                        {b.relics.length > 0 && <span className="muted">· {pluralize(b.relics.length, 'Relic')}</span>}
                      </div>
                    </Link>
                    <div className="build-card-foot">
                      <div className="build-health">
                        {sum.error > 0 ? <span className="health health-bad"><XCircle size={13} />{sum.error} error{sum.error === 1 ? '' : 's'}</span> : <span className="health health-ok"><CheckCircle2 size={13} />Legal</span>}
                        {sum.warning > 0 && <span className="health health-warn"><AlertTriangle size={13} />{sum.warning} warning{sum.warning === 1 ? '' : 's'}</span>}
                      </div>
                      <div className="build-actions">
                        <Link to={`/build/${b.id}/plan`} className="btn btn-sm btn-ghost" title="Open the take-to-game plan sheet"><FileJson size={14} /> Sheet</Link>
                        <button type="button" className="icon-btn" title="Duplicate build" aria-label={`Duplicate ${b.name}`} onClick={() => { const copy = duplicateBuild(b.id); if (copy) setNotice(`Duplicated as “${copy.name}”.`); }}><Copy size={15} /></button>
                        <button type="button" className="icon-btn" title="Export JSON" aria-label={`Export ${b.name}`} onClick={() => { downloadJson(b); setNotice('Build exported as JSON.'); }}><Download size={15} /></button>
                        <button type="button" className="icon-btn" title="Delete build" aria-label={`Delete ${b.name}`} onClick={() => setDeleteTarget(b)}><Trash2 size={15} /></button>
                        <Link to={`/build/${b.id}`} className="btn btn-sm btn-gold">Open <ChevronRight size={14} /></Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="home-section pillars-section">
        <div className="page-wrap">
          <div className="section-head">
            <div>
              <div className="eyebrow">What this is — and isn't</div>
              <h2>A sheet you can trust, with the receipts attached.</h2>
            </div>
          </div>
          <div className="pillar-grid">
            <article className="pillar-card">
              <div className="pillar-icon"><ShieldCheck size={20} /></div>
              <h3>A legal sheet, not a simulator</h3>
              <p>Slot thresholds, Spell Gem tiers and property counts, fusion traits, non-stacking warnings, Anointment caps, Relic attunement and Royal rules are checked against cited 2.0 rules. It deliberately does not compute damage or pretend to prove a build is optimal.</p>
              <Link to="/data" className="pillar-link">See the rules &amp; gaps <ArrowRight size={14} /></Link>
            </article>
            <article className="pillar-card">
              <div className="pillar-icon"><MapPin size={20} /></div>
              <h3>Every piece has a paper trail</h3>
              <p>Select a creature, trait material, spell, Anointment, Relic, card set or gem jewel and its source card shows where it comes from, what it costs, what it requires, and how confident we are. Unknown stays unknown.</p>
              <Link to="/codex" className="pillar-link">Browse sources in the Codex <ArrowRight size={14} /></Link>
            </article>
            <article className="pillar-card">
              <div className="pillar-icon"><Scale size={20} /></div>
              <h3>Honest about 2.0</h3>
              <p>Game strings come from your installed 2.0 build ({data.meta.steamBuildId || 'build 20548371'}). The Compendium, 2.0 Creatures sheet, Rover API, wiki and official patch notes fill in the rest. Conflicts and gaps are listed openly on the Data page.</p>
              <Link to="/data" className="pillar-link">{sourcePct}% of indexed entries have a source <ArrowRight size={14} /></Link>
            </article>
          </div>
          <div className="snapshot-strip">
            <div><span className="eyebrow">Snapshot</span><strong>{data.meta.snapshot}</strong></div>
            <div><span className="eyebrow">Game build</span><strong>{data.meta.steamBuildId || '—'}</strong></div>
            <div><span className="eyebrow">Records indexed</span><strong>{formatNumber(totalRecords)}</strong></div>
            <div><span className="eyebrow">Sourced records</span><strong>{formatNumber(sourcedRecords)} <span className="faint">({sourcePct}%)</span></strong></div>
            <Link to="/data" className="btn btn-sm btn-secondary">Open data ledger <ArrowRight size={14} /></Link>
          </div>
        </div>
      </section>

      <Modal
        open={importOpen}
        onClose={() => { setImportOpen(false); setImportError(null); }}
        title="Import a build"
        subtitle="Paste a share code, a full share link, or an exported .atlas.json file."
        size="md"
      >
        <div className="stack">
          <label className="import-drop" htmlFor="build-file">
            <FileJson size={22} />
            <div>
              <strong>Choose an exported file</strong>
              <span>JSON export from Siralim Atlas (.atlas.json)</span>
            </div>
            <input id="build-file" ref={fileRef} type="file" accept=".json,.atlas.json,application/json,text/plain" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
            <span className="btn btn-sm btn-secondary">Browse</span>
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
          {importError && <div className="form-error" role="alert"><AlertTriangle size={15} aria-hidden="true" /> {importError}</div>}
          <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" onClick={() => { setImportOpen(false); setImportError(null); }}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={() => tryImport(importText)} disabled={!importText.trim()}><Upload size={15} /> Import build</button>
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
        <div className="row-wrap" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
          <button type="button" className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>Cancel</button>
          <button type="button" className="btn btn-danger" onClick={() => { if (deleteTarget) { deleteBuild(deleteTarget.id); setNotice(`Deleted “${deleteTarget.name}”.`); } setDeleteTarget(null); }}><Trash2 size={15} /> Delete build</button>
        </div>
      </Modal>

      {notice && <div className="toast" role="status"><CheckCircle2 size={15} /> {notice}</div>}
    </div>
  );
}
