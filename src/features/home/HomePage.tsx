import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, BarChart3, BookOpen, CheckCircle2, ChevronDown, ChevronRight, Copy, Download, ExternalLink, FileJson,
  FileText, Film, FlaskConical, Layers, LayoutGrid, List, MoreHorizontal, Pencil, PlayCircle, Plus, Scale, Search, Send, Share2, ShieldCheck, SlidersHorizontal,
  Trash2, Upload, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { selectedPerksInOrder } from '../../lib/perkOrder';
import { decodeBuild } from '../../lib/codec';
import {
  SHARED_STAGE_FILTERS, sharedBuildEntry, sharedBuildById, sharedBuildsOf, sharedOriginOf, sharedSpecLabel,
  stageFilterFor,
} from '../../lib/sharedBuilds';
import {
  ATLAS_GUIDE_STAGES, ATLAS_STAGE_META, atlasGuideById, atlasGuidesOf, evidenceLabel,
} from '../../lib/atlasGuides';
import {
  atlasGuideDifficultyOptions, atlasGuideSpecOptions, atlasGuideStageOptions, atlasGuideTagOptions, atlasTagLabel,
  countActiveAtlasGuideFilters, difficultyLabel, EMPTY_ATLAS_GUIDE_FILTERS, filterAtlasGuides, guideStageRangeLabel,
  guideStagesOf, guideUpdatedLabel, type AtlasGuideFilters,
} from '../guides/guideModel';
import { SUBMISSION_TAG_LABELS } from '../../lib/submissions';
import type { AtlasGuideDifficulty, AtlasGuideRecord, AtlasGuideStageId, Build, DataIndexes, SharedBuildRecord } from '../../lib/types';
import { CreatureSprite, EmptyState, Modal } from '../../components/ui';
import { ShareBuildModal } from '../../components/ShareBuildModal';
import { formatDate, formatNumber } from '../../lib/format';
import { getCut, mediaUrl, tutorialHref } from '../tutorial/tutorialData';
import './home.css';

type HomeTab = 'saved' | 'shared' | 'guides';
type HomeView = 'rows' | 'cards';

const HOME_VIEW_KEY = 'siralim.atlas.home.view';

function loadHomeView(): HomeView {
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem(HOME_VIEW_KEY) === 'cards') return 'cards';
  } catch {
    // Storage can be unavailable in private / restricted contexts; default to Rows.
  }
  return 'rows';
}

interface PartyChip {
  key: string;
  name: string;
  sprite: string | null;
  klass: string | null;
  fusion: string | null;
  slot: number;
}

/** Compact 6-sprite strip (24px class-tinted sprites, gold "+" fusion marker). */
function PartyStrip({ chips, filled }: { chips: PartyChip[]; filled: number }) {
  const names = chips.map((c) => (c.fusion ? `${c.name} + ${c.fusion}` : c.name));
  return (
    <div className="build-party" aria-label={filled === 0 ? 'No creatures chosen yet' : `Party: ${names.join(', ')}`}>
      {chips.map((c) => (
        <span
          className="build-party-chip"
          key={c.key}
          title={c.fusion ? `Slot ${c.slot}: ${c.name} fused with ${c.fusion}` : `Slot ${c.slot}: ${c.name}`}
        >
          <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xs" />
          {c.fusion && <span className="party-fusion-pin" aria-hidden="true">+</span>}
        </span>
      ))}
      {filled === 0 && <span className="build-empty-party">No creatures chosen yet</span>}
      {chips.length > 0 && <span className="build-party-names" aria-hidden="true">{names.join(' · ')}</span>}
    </div>
  );
}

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

/** Compact Atlas builds row (~66px desktop; stacked card on mobile). */
function AtlasGuideRow({ guide, index }: { guide: AtlasGuideRecord; index: DataIndexes }) {
  const stages = guideStagesOf(guide);
  const presentIds = new Set(stages.map((s) => s.id));
  const specName = guide.specName || index.specById.get(guide.specializationId)?.name || guide.specializationId;
  const tags = Array.isArray(guide.tags) ? guide.tags : [];
  const endgameId = presentIds.has('endgame') ? 'endgame' : stages[stages.length - 1]?.id ?? null;
  const endgameLabel = presentIds.has('endgame') ? 'Open endgame' : endgameId ? `Open ${ATLAS_STAGE_META[endgameId].label}` : 'No stages';
  const base = `/guides/${encodeURIComponent(guide.slug)}`;
  const gaps = guide.evidence.knownModelGaps ?? [];
  return (
    <article className="lib-row atlas-row" data-guide-slug={guide.slug}>
      <div className="atlas-row-main">
        <div className="atlas-row-top">
          <Link to={base} className="atlas-row-name" title={`Open ${guide.name} guide`}>{guide.name}</Link>
          <span className="atlas-badge"><BookOpen size={11} aria-hidden="true" /> Atlas curated</span>
          <span className="spec-tag" title="Specialization">{specName}</span>
          <span className={`guide-diff guide-diff-${guide.difficulty}`}>{difficultyLabel(guide.difficulty)}</span>
          {tags.slice(0, 2).map((tag) => (
            <span className="shared-tag" key={tag}>{atlasTagLabel(tag)}</span>
          ))}
          {tags.length > 2 && (
            <span className="shared-tag shared-tag-more" title={tags.slice(2).map(atlasTagLabel).join(', ')}>
              +{tags.length - 2}
            </span>
          )}
        </div>
        <div className="atlas-row-meta">
          <span className="atlas-stages-label">{guideStageRangeLabel(guide)}</span>
          <span
            className="atlas-evidence"
            title={`${evidenceLabel(guide.evidence)} — ${guide.evidence.summary}${gaps.length ? ` · ${gaps.length} known model gap${gaps.length === 1 ? '' : 's'}` : ''}`}
          >
            {evidenceLabel(guide.evidence)}
          </span>
          <span className="build-updated" title={guide.updatedAt}>{guideUpdatedLabel(guide)}</span>
        </div>
        <p className="atlas-row-summary" title={guide.summary}>{guide.summary}</p>
      </div>
      <div className="atlas-row-side">
        <div
          className="atlas-mini-steps"
          role="group"
          aria-label={`Stages in ${guide.name}: ${stages.map((s) => ATLAS_STAGE_META[s.id].label).join(', ') || 'none'}`}
        >
          {ATLAS_GUIDE_STAGES.map((id) => {
            const meta = ATLAS_STAGE_META[id];
            const present = presentIds.has(id);
            return present ? (
              <Link
                key={id}
                to={`${base}/${id}`}
                className="atlas-mini-step is-present"
                title={`${meta.stageLabel} — open stage snapshot`}
                aria-label={`Open ${guide.name} ${meta.stageLabel}`}
                data-stage-id={id}
              >
                <span className="atlas-mini-dot" aria-hidden="true" />
              </Link>
            ) : (
              <span key={id} className="atlas-mini-step is-missing" title={`${meta.label} not in this guide`} data-stage-id={id} aria-hidden="true" />
            );
          })}
        </div>
        <div className="atlas-row-actions">
          <Link to={base} className="btn btn-sm btn-gold atlas-view-link">View guide</Link>
          {endgameId ? (
            <Link to={`${base}/${endgameId}`} className="btn btn-sm btn-ghost atlas-endgame-link">
              {endgameLabel} <ChevronRight size={13} aria-hidden="true" />
            </Link>
          ) : (
            <span className="btn btn-sm btn-ghost is-disabled" aria-disabled="true">{endgameLabel}</span>
          )}
        </div>
      </div>
    </article>
  );
}

const LIB_PAGE = 30;

function sharedCreatureCount(rec: SharedBuildRecord): number {
  const raw = rec.extras?.creatureCount;
  const count = typeof raw === 'number' && Number.isFinite(raw)
    ? raw
    : (rec.build?.party ?? []).filter((slot) => !!slot?.creatureId).length;
  return Math.max(0, Math.min(6, Math.round(count)));
}

function sharedPartyBadge(rec: SharedBuildRecord): { text: string; partial: boolean } {
  const count = sharedCreatureCount(rec);
  return count < 6
    ? { text: `Partial party · ${count}/6 creatures`, partial: true }
    : { text: `${count}/6 creatures`, partial: false };
}

/** Slim tutorial banner: thumbnail + Feature Tour / Complete deep links. */
function HomeTutorialCard() {
  const tour = getCut('highlight');
  const full = getCut('full');
  return (
    <aside className="home-tutorial-card" aria-label="Watch the Siralim Atlas tutorial">
      <Link to={tutorialHref('highlight')} className="home-tutorial-thumb" tabIndex={-1} aria-hidden="true">
        <img
          src={mediaUrl(tour.poster)}
          alt=""
          width={160}
          height={90}
          loading="lazy"
          decoding="async"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
        <span className="home-tutorial-play"><PlayCircle size={15} aria-hidden="true" /></span>
      </Link>
      <div className="home-tutorial-copy">
        <span className="home-tutorial-title">Watch the tutorial</span>
        <span className="home-tutorial-sub">Real app capture · captions + music · no voice-over</span>
      </div>
      <div className="home-tutorial-links">
        <Link to={tutorialHref('highlight')} className="home-tutorial-link is-primary">
          <PlayCircle size={13} aria-hidden="true" /> Feature Tour <span className="home-tutorial-time">{tour.durationLabel}</span>
        </Link>
        <Link to={tutorialHref('full')} className="home-tutorial-link">
          <Film size={13} aria-hidden="true" /> Complete <span className="home-tutorial-time">{full.durationLabel}</span>
        </Link>
      </div>
    </aside>
  );
}

export function HomePage() {
  const { data, index } = useAppData();
  const { builds, createBuild, importBuild, deleteBuild, duplicateBuild, patchBuild } = useBuilds();
  const navigate = useNavigate();
  const { code } = useParams<{ code?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const shared = useMemo(() => sharedBuildsOf(data), [data]);
  const guides = useMemo(() => atlasGuidesOf(data), [data]);
  const [tab, setTab] = useState<HomeTab>(() => {
    const explicit = searchParams.get('tab');
    if (explicit === 'saved') return 'saved';
    if (explicit === 'shared' && shared.length > 0) return 'shared';
    if (explicit === 'guides' && guides.length > 0) return 'guides';
    if (builds.length === 0 && guides.length > 0) return 'guides';
    if (builds.length === 0 && shared.length > 0) return 'shared';
    return 'saved';
  });
  const [query, setQuery] = useState('');
  const [savedSpec, setSavedSpec] = useState('all');
  const [savedLegality, setSavedLegality] = useState<'all' | 'errors' | 'legal' | 'warnings'>('all');
  const [savedSort, setSavedSort] = useState<'updated' | 'name'>('updated');
  const [libSpec, setLibSpec] = useState('all');
  const [libStage, setLibStage] = useState('all');
  const [guideSpec, setGuideSpec] = useState('all');
  const [guideStage, setGuideStage] = useState<'all' | AtlasGuideStageId>('all');
  const [guideDifficulty, setGuideDifficulty] = useState<'all' | AtlasGuideDifficulty>('all');
  const [guideTag, setGuideTag] = useState('all');
  const [libVisible, setLibVisible] = useState(LIB_PAGE);
  const [detail, setDetail] = useState<SharedBuildRecord | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Build | null>(null);
  const [shareTarget, setShareTarget] = useState<Build | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<HomeView>(loadHomeView);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoImported = useRef(false);
  const dragDepth = useRef(0);
  const renameActiveRef = useRef<string | null>(null);
  const titleNavTimer = useRef<number | null>(null);
  const filtersRef = useRef<HTMLDivElement>(null);

  const activeTab: HomeTab = tab === 'shared' && shared.length === 0
    ? 'saved'
    : tab === 'guides' && guides.length === 0
      ? 'saved'
      : tab;

  const openImport = () => { setImportError(null); setDragActive(false); dragDepth.current = 0; setImportOpen(true); };
  const closeImport = () => { setImportOpen(false); setImportError(null); setDragActive(false); dragDepth.current = 0; };
  const startNewBuild = () => { const b = createBuild(); navigate(`/build/${b.id}`, { state: { chooseSpec: true } }); };

  const setTabParam = (next: HomeTab) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (next === 'shared') params.set('tab', 'shared');
      else if (next === 'guides') params.set('tab', 'guides');
      else params.delete('tab');
      return params;
    }, { replace: true });
  };

  const selectTab = (next: HomeTab) => {
    if (next === activeTab) return;
    setTab(next);
    setQuery('');
    setSavedSpec('all');
    setSavedLegality('all');
    setLibSpec('all');
    setLibStage('all');
    setGuideSpec('all');
    setGuideStage('all');
    setGuideDifficulty('all');
    setGuideTag('all');
    setMenuOpenId(null);
    setFiltersOpen(false);
    setTabParam(next);
  };

  // Deep link: /?tab=shared or /?tab=guides (Saved remains the default when no explicit tab applies).
  const tabParam = searchParams.get('tab');
  useEffect(() => {
    if (tabParam === 'guides' && guides.length > 0) setTab('guides');
    else if (tabParam === 'shared' && shared.length > 0) setTab('shared');
    else if (tabParam === 'saved') setTab('saved');
  }, [tabParam, guides.length, shared.length]);

  const clearSharedFilters = () => {
    setQuery('');
    setLibSpec('all');
    setLibStage('all');
  };

  const clearSavedFilters = () => {
    setQuery('');
    setSavedSpec('all');
    setSavedLegality('all');
  };

  const clearGuideFilters = () => {
    setQuery('');
    setGuideSpec('all');
    setGuideStage('all');
    setGuideDifficulty('all');
    setGuideTag('all');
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

  useEffect(() => { setLibVisible(LIB_PAGE); }, [query, libSpec, libStage, activeTab, guideSpec, guideStage, guideDifficulty, guideTag]);

  const q = query.trim().toLowerCase();

  const guideFilters = useMemo<AtlasGuideFilters>(() => ({
    query,
    specId: guideSpec,
    stageId: guideStage,
    difficulty: guideDifficulty,
    tag: guideTag,
  }), [query, guideSpec, guideStage, guideDifficulty, guideTag]);
  const filteredGuides = useMemo(() => filterAtlasGuides(guides, guideFilters, index), [guides, guideFilters, index]);
  const guideSpecOptions = useMemo(() => atlasGuideSpecOptions(guides, index), [guides, index]);
  const guideStageOptions = useMemo(() => atlasGuideStageOptions(guides), [guides]);
  const guideDifficultyOptions = useMemo(() => atlasGuideDifficultyOptions(guides), [guides]);
  const guideTagOptions = useMemo(() => atlasGuideTagOptions(guides), [guides]);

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
        rec.turnOrder, rec.macros, rec.statPriorities, rec.matchups, rec.changelog,
        rec.anointNotes, rec.relicNotes, rec.tags.join(' '), (rec.contentWarnings ?? []).join(' '), names,
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [shared, libSpec, libStage, q, index]);

  const savedValidation = useMemo(() => {
    const byId = new Map<string, ReturnType<typeof summarizeIssues>>();
    let withErrors = 0;
    let legal = 0;
    let withWarnings = 0;
    for (const b of builds) {
      const sum = summarizeIssues(validateBuild(b, data, index));
      byId.set(b.id, sum);
      if (sum.error > 0) withErrors += 1;
      else legal += 1;
      if (sum.warning > 0) withWarnings += 1;
    }
    return { byId, withErrors, legal, withWarnings };
  }, [builds, data, index]);

  const savedSpecOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of builds) {
      const id = b.specializationId && index.specById.has(b.specializationId) ? b.specializationId : 'none';
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([id, count]) => ({
        id,
        name: id === 'none' ? 'No specialization' : index.specById.get(id)?.name ?? 'Unknown specialization',
        count,
      }))
      .sort((a, b) => (a.id === 'none' ? 1 : 0) - (b.id === 'none' ? 1 : 0) || a.name.localeCompare(b.name));
  }, [builds, index]);

  const filteredBuilds = useMemo(() => {
    const filtered = builds.filter((b) => {
      if (savedSpec !== 'all') {
        const specId = b.specializationId && index.specById.has(b.specializationId) ? b.specializationId : 'none';
        if (specId !== savedSpec) return false;
      }
      if (savedLegality !== 'all') {
        const sum = savedValidation.byId.get(b.id);
        if (!sum) return false;
        if (savedLegality === 'errors' && sum.error === 0) return false;
        if (savedLegality === 'legal' && sum.error > 0) return false;
        if (savedLegality === 'warnings' && sum.warning === 0) return false;
      }
      if (!q) return true;
      const spec = b.specializationId ? index.specById.get(b.specializationId)?.name ?? '' : '';
      const names = b.party
        .flatMap((s) => [s.creatureId, s.fusionId].map((id) => (id ? index.creatureById.get(id)?.name ?? '' : '')))
        .join(' ');
      return `${b.name} ${spec} ${names} ${b.notes}`.toLowerCase().includes(q);
    });
    if (savedSort === 'name') {
      filtered.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
        || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    } else {
      filtered.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    }
    return filtered;
  }, [builds, savedSpec, savedLegality, savedSort, savedValidation, q, index]);

  useEffect(() => {
    if (!menuOpenId) return;
    const onDown = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target.closest('.card-menu') : null;
      if (!el || el.getAttribute('data-menu-id') !== menuOpenId) setMenuOpenId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpenId(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpenId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HOME_VIEW_KEY, viewMode);
    } catch {
      // Persisting the view choice is best-effort.
    }
  }, [viewMode]);

  useEffect(() => {
    if (!filtersOpen) return;
    const onDown = (e: MouseEvent) => {
      if (filtersRef.current && e.target instanceof Node && !filtersRef.current.contains(e.target)) setFiltersOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFiltersOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [filtersOpen]);

  // Close the filter popover whenever the active tab changes by any route (deep link, shared modal).
  useEffect(() => {
    setFiltersOpen(false);
    setMenuOpenId(null);
  }, [activeTab]);

  useEffect(() => () => {
    if (titleNavTimer.current != null) window.clearTimeout(titleNavTimer.current);
  }, []);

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

  const onDropFiles = (e: ReactDragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) void onFile(file);
  };

  const beginRename = (build: Build) => {
    setMenuOpenId(null);
    renameActiveRef.current = build.id;
    setRenamingId(build.id);
    setRenameDraft(build.name);
  };

  const cancelRename = () => {
    renameActiveRef.current = null;
    setRenamingId(null);
    setRenameDraft('');
  };

  const commitRename = (build: Build) => {
    if (renameActiveRef.current !== build.id) return;
    renameActiveRef.current = null;
    const next = renameDraft.trim() || 'Untitled build';
    setRenamingId(null);
    setRenameDraft('');
    if (next !== build.name) {
      patchBuild(build.id, { name: next }, { coalesceKey: `rename:${build.id}` });
      setNotice(`Renamed to “${next}”.`);
    }
  };

  const handleTitleClick = (e: ReactMouseEvent<HTMLAnchorElement>, build: Build) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (e.detail > 1) {
      if (titleNavTimer.current != null) {
        window.clearTimeout(titleNavTimer.current);
        titleNavTimer.current = null;
      }
      return;
    }
    if (titleNavTimer.current != null) window.clearTimeout(titleNavTimer.current);
    titleNavTimer.current = window.setTimeout(() => {
      titleNavTimer.current = null;
      navigate(`/build/${build.id}`);
    }, 220);
  };

  const handleTitleDoubleClick = (e: ReactMouseEvent<HTMLAnchorElement>, build: Build) => {
    e.preventDefault();
    e.stopPropagation();
    if (titleNavTimer.current != null) {
      window.clearTimeout(titleNavTimer.current);
      titleNavTimer.current = null;
    }
    beginRename(build);
  };

  const handleRowClick = (e: ReactMouseEvent<HTMLDivElement>, build: Build) => {
    if (e.defaultPrevented) return;
    const target = e.target instanceof Element ? e.target.closest('a, button, input, select, textarea') : null;
    if (target) return;
    navigate(`/build/${build.id}`);
  };

  const uniqueBuildName = (base: string): string => {
    const existing = new Set(builds.map((b) => b.name.toLowerCase()));
    if (!existing.has(base.toLowerCase())) return base;
    let n = 2;
    while (existing.has(`${base} (${n})`.toLowerCase())) n += 1;
    return `${base} (${n})`;
  };

  const copySharedBuild = (record: SharedBuildRecord, mode: 'save' | 'workbench' | 'playbook' | 'numbers') => {
    // sharedBuildEntry keeps originSharedId pointing at the approved shared record; importBuild sanitizes and re-ids.
    const entry = sharedBuildEntry(record);
    const created = importBuild({ ...entry.build, name: uniqueBuildName(entry.build.name || record.name) });
    setDetail(null);
    if (mode === 'workbench') {
      navigate(`/build/${created.id}`);
    } else if (mode === 'playbook') {
      navigate(`/build/${created.id}/playbook`);
    } else if (mode === 'numbers') {
      navigate(`/build/${created.id}/numbers`);
    } else {
      setNotice(`Saved “${created.name}” to Saved builds.`);
      setTab('saved');
      setTabParam('saved');
      setQuery('');
      setSavedSpec('all');
      setSavedLegality('all');
      setLibSpec('all');
      setLibStage('all');
    }
  };

  const partyChips = (build: Build, limit = 6): PartyChip[] => {
    const out: { key: string; name: string; sprite: string | null; klass: string | null; fusion: string | null; slot: number }[] = [];
    build.party.forEach((s, i) => {
      const c = s.creatureId ? index.creatureById.get(s.creatureId) : null;
      if (!c) return;
      const f = s.fusionId ? index.creatureById.get(s.fusionId) : null;
      out.push({ key: `${build.id}-${i}`, name: c.name, sprite: c.sprite, klass: c.klass, fusion: f?.name ?? null, slot: i + 1 });
    });
    return out.slice(0, limit);
  };

  const savedFilterCount = (savedSpec !== 'all' ? 1 : 0) + (savedLegality !== 'all' ? 1 : 0);
  const sharedFilterCount = (libSpec !== 'all' ? 1 : 0) + (libStage !== 'all' ? 1 : 0);
  const guideFilterCount = countActiveAtlasGuideFilters(guideFilters);
  const filterCount = activeTab === 'shared' ? sharedFilterCount : activeTab === 'guides' ? guideFilterCount : savedFilterCount;
  const filtersPopoverId = 'home-filters-pop';
  const searchPlaceholder = activeTab === 'guides'
    ? 'Search Atlas builds, specs, creatures, tags…'
    : activeTab === 'shared'
      ? 'Search shared builds, submitters, specs, creatures…'
      : 'Search saved builds, creatures, specs…';
  const searchLabel = activeTab === 'guides' ? 'Search Atlas builds' : activeTab === 'shared' ? 'Search shared builds' : 'Search saved builds';
  const filtersLabel = activeTab === 'guides' ? 'Filter Atlas builds' : activeTab === 'shared' ? 'Filter shared builds' : 'Filter saved builds';

  return (
    <div className="home">
      <div className="page-wrap">
        <header className="home-head">
          <h1 className="sr-only">Builds</h1>
          <div className="home-tabs" role="tablist" aria-label="Saved builds, shared builds and Atlas builds">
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
            {guides.length > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'guides'}
                className={`home-tab home-tab-guides${activeTab === 'guides' ? ' is-active' : ''}`}
                onClick={() => selectTab('guides')}
                title="Atlas curated build guides with stage snapshots"
              >
                <BookOpen size={14} aria-hidden="true" /> Atlas builds <span className="home-tab-count">{formatNumber(guides.length)}</span>
              </button>
            )}
          </div>

          <div className="search-field home-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={searchLabel}
            />
          </div>

          {(activeTab === 'shared' || activeTab === 'guides' || builds.length > 0) && (
            <div className="home-controls">
              {activeTab === 'saved' && (
                <select
                  className="select select-sm home-sort"
                  value={savedSort}
                  onChange={(e) => setSavedSort(e.target.value as 'updated' | 'name')}
                  aria-label="Sort saved builds"
                  title="Sort saved builds"
                >
                  <option value="updated">Recently updated</option>
                  <option value="name">Name (A–Z)</option>
                </select>
              )}
              <div className="home-filters" ref={filtersRef}>
                <button
                  type="button"
                  className={`btn btn-sm home-filters-btn${filtersOpen ? ' is-open' : ''}${filterCount > 0 ? ' has-filters' : ''}`}
                  aria-haspopup="dialog"
                  aria-expanded={filtersOpen}
                  aria-controls={filtersPopoverId}
                  onClick={() => setFiltersOpen((v) => !v)}
                  title={filtersLabel}
                >
                  <SlidersHorizontal size={13} aria-hidden="true" />
                  <span>Filters{filterCount > 0 ? ` (${filterCount})` : ''}</span>
                  <ChevronDown size={13} aria-hidden="true" className="home-filters-chev" />
                </button>
                {filtersOpen && (
                  <div className="home-filters-pop" id={filtersPopoverId} role="dialog" aria-label={filtersLabel}>
                    {activeTab === 'guides' ? (
                      <>
                        <label className="lib-filter-field">
                          <span>Specialization</span>
                          <select
                            className="select select-sm"
                            value={guideSpec}
                            onChange={(e) => setGuideSpec(e.target.value)}
                            aria-label="Filter Atlas builds by specialization"
                          >
                            <option value="all">All specializations ({formatNumber(guides.length)})</option>
                            {guideSpecOptions.map((s) => (
                              <option key={s.id} value={s.id}>{s.label} ({formatNumber(s.count)})</option>
                            ))}
                          </select>
                        </label>
                        <label className="lib-filter-field">
                          <span>Stage</span>
                          <select
                            className="select select-sm"
                            value={guideStage}
                            onChange={(e) => setGuideStage(e.target.value as 'all' | AtlasGuideStageId)}
                            aria-label="Filter Atlas builds by stage"
                          >
                            <option value="all">All stages ({formatNumber(guides.length)})</option>
                            {guideStageOptions.map((s) => (
                              <option key={s.id} value={s.id}>{s.label} ({formatNumber(s.count)})</option>
                            ))}
                          </select>
                        </label>
                        <div className="home-filters-pop-row">
                          <label className="lib-filter-field">
                            <span>Difficulty</span>
                            <select
                              className="select select-sm"
                              value={guideDifficulty}
                              onChange={(e) => setGuideDifficulty(e.target.value as 'all' | AtlasGuideDifficulty)}
                              aria-label="Filter Atlas builds by difficulty"
                            >
                              <option value="all">All ({formatNumber(guides.length)})</option>
                              {guideDifficultyOptions.map((d) => (
                                <option key={d.id} value={d.id}>{d.label} ({formatNumber(d.count)})</option>
                              ))}
                            </select>
                          </label>
                          <label className="lib-filter-field">
                            <span>Tag</span>
                            <select
                              className="select select-sm"
                              value={guideTag}
                              onChange={(e) => setGuideTag(e.target.value)}
                              aria-label="Filter Atlas builds by tag"
                            >
                              <option value="all">All tags</option>
                              {guideTagOptions.map((t) => (
                                <option key={t.id} value={t.id}>{t.label} ({formatNumber(t.count)})</option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <div className="home-filters-foot">
                          <span className="lib-count">
                            Showing <strong>{formatNumber(filteredGuides.length)}</strong> of <strong>{formatNumber(guides.length)}</strong> Atlas builds
                          </span>
                          {guideFilterCount > 0 && (
                            <button type="button" className="link-btn" onClick={clearGuideFilters}>Clear filters</button>
                          )}
                        </div>
                      </>
                    ) : activeTab === 'shared' ? (
                      <>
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
                        <div className="home-filters-foot">
                          <span className="lib-count">
                            Showing <strong>{formatNumber(Math.min(libVisible, filteredShared.length))}</strong> of <strong>{formatNumber(filteredShared.length)}</strong>
                          </span>
                          {sharedFilterCount > 0 && (
                            <button type="button" className="link-btn" onClick={clearSharedFilters}>Clear filters</button>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <label className="lib-filter-field">
                          <span>Specialization</span>
                          <select
                            className="select select-sm"
                            value={savedSpec}
                            onChange={(e) => setSavedSpec(e.target.value)}
                            aria-label="Filter saved builds by specialization"
                          >
                            <option value="all">All specializations ({formatNumber(builds.length)})</option>
                            {savedSpecOptions.map((s) => (
                              <option key={s.id} value={s.id}>{s.name} ({formatNumber(s.count)})</option>
                            ))}
                          </select>
                        </label>
                        <label className="lib-filter-field">
                          <span>Legality</span>
                          <select
                            className="select select-sm"
                            value={savedLegality}
                            onChange={(e) => setSavedLegality(e.target.value as 'all' | 'errors' | 'legal' | 'warnings')}
                            aria-label="Filter saved builds by legality"
                          >
                            <option value="all">All builds ({formatNumber(builds.length)})</option>
                            <option value="errors">Has errors ({formatNumber(savedValidation.withErrors)})</option>
                            <option value="legal">Legal ({formatNumber(savedValidation.legal)})</option>
                            <option value="warnings">Has warnings ({formatNumber(savedValidation.withWarnings)})</option>
                          </select>
                        </label>
                        <div className="home-filters-foot">
                          <span className="lib-count">
                            Showing <strong>{formatNumber(filteredBuilds.length)}</strong> of <strong>{formatNumber(builds.length)}</strong>
                          </span>
                          {savedFilterCount > 0 && (
                            <button type="button" className="link-btn" onClick={clearSavedFilters}>Clear filters</button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
              {activeTab === 'saved' && (
                <div className="home-view-toggle" role="group" aria-label="Saved builds layout">
                  <button
                    type="button"
                    className={`home-view-btn${viewMode === 'rows' ? ' is-active' : ''}`}
                    aria-pressed={viewMode === 'rows'}
                    onClick={() => setViewMode('rows')}
                    title="Rows view"
                    aria-label="Rows view"
                  >
                    <List size={14} aria-hidden="true" /><span>Rows</span>
                  </button>
                  <button
                    type="button"
                    className={`home-view-btn${viewMode === 'cards' ? ' is-active' : ''}`}
                    aria-pressed={viewMode === 'cards'}
                    onClick={() => setViewMode('cards')}
                    title="Cards view"
                    aria-label="Cards view"
                  >
                    <LayoutGrid size={14} aria-hidden="true" /><span>Cards</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="section-actions">
            <button type="button" className="btn home-import-btn" onClick={openImport} aria-label="Import build" title="Import a build from a share code, link or JSON file">
              <Upload size={14} aria-hidden="true" /><span className="home-act-label">Import</span>
            </button>
            <Link to="/submit" className="btn home-head-submit" aria-label="Submit a build" title="Submit a build for owner review">
              <Send size={14} aria-hidden="true" /><span className="home-act-label">Submit</span>
            </Link>
            <button type="button" className="btn btn-primary home-new-btn" onClick={startNewBuild}>
              <Plus size={14} aria-hidden="true" /><span>New build</span>
            </button>
          </div>
        </header>

        {activeTab === 'guides' ? (
          <main className="lib-panel atlas-panel" role="tabpanel" aria-label="Atlas builds">
            {filteredGuides.length === 0 ? (
              <EmptyState
                icon={<Search size={17} aria-hidden="true" />}
                title="No Atlas builds match those filters"
                action={<button type="button" className="btn" onClick={clearGuideFilters}>Clear filters</button>}
              >
                Try another specialization, stage, difficulty, tag or search term.
              </EmptyState>
            ) : (
              <div className="lib-list atlas-list">
                {filteredGuides.map((guide) => (
                  <AtlasGuideRow key={guide.id} guide={guide} index={index} />
                ))}
              </div>
            )}
          </main>
        ) : activeTab === 'shared' ? (
          <main className="lib-panel shared-panel" role="tabpanel" aria-label="Shared builds">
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
                    const chips = partyChips(rec.build, 6);
                    const filled = rec.build.party.filter((s) => s.creatureId).length;
                    const stageLabel = stageFilterFor(rec.stage).label;
                    const author = rec.author || rec.credit || 'Unknown submitter';
                    const reviewer = rec.reviewer || 'site owner';
                    const approvedDate = formatDate(rec.approvedAt || rec.reviewedAt);
                    const partyBadge = sharedPartyBadge(rec);
                    return (
                      <article className="lib-row shared-row" key={rec.id}>
                        <div className="lib-row-main">
                          <div className="lib-row-top">
                            <button type="button" className="lib-row-name" onClick={() => setDetail(rec)} title="Open shared build details">{rec.name}</button>
                            <span className="approved-badge" title={`Reviewed and approved by ${reviewer}`}>
                              <ShieldCheck size={11} aria-hidden="true" /> Approved build
                            </span>
                            <span
                              className={`shared-party-badge${partyBadge.partial ? ' is-partial' : ' is-full'}`}
                              title={partyBadge.partial ? 'This shared build fills fewer than six party slots' : 'Full six-creature party'}
                            >
                              {partyBadge.text}
                            </span>
                            <span className={`stage-tag stage-${rec.stage}`}>{stageLabel}</span>
                            {rec.rd != null && (
                              <span className="depth-tag" title="Tested Realm Depth reported by the submitter">Tested RD {rec.rd}</span>
                            )}
                            {rec.experimental && <span className="shared-exp-tag">Experimental</span>}
                          </div>
                          <div className="lib-row-meta">
                            <p className="lib-byline" title={`Submitted by ${author} · Reviewed & approved by ${reviewer}`}>
                              <strong>{sharedSpecLabel(rec)}</strong> · {author} · {approvedDate}
                            </p>
                            {rec.tags.length > 0 && (
                              <div className="shared-tags">
                                {rec.tags.slice(0, 2).map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
                                {rec.tags.length > 2 && (
                                  <span className="shared-tag shared-tag-more" title={rec.tags.slice(2).map(tagLabel).join(', ')}>
                                    +{rec.tags.length - 2}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          {rec.description && <p className="lib-summary" title={rec.description}>{rec.description}</p>}
                        </div>
                        <div className="shared-row-side">
                          <PartyStrip chips={chips} filled={filled} />
                          <div className="lib-row-actions">
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDetail(rec)}>Details</button>
                            <button type="button" className="btn btn-sm btn-gold" onClick={() => copySharedBuild(rec, 'save')}>Save a copy</button>
                          </div>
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
          <main className="builds-panel" role="tabpanel" aria-label="Saved builds">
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
                        <Link to={tutorialHref('highlight')} className="btn home-tutorial-cta">
                          <PlayCircle size={14} aria-hidden="true" /> Watch the tour <span className="home-tutorial-time">{getCut('highlight').durationLabel}</span>
                        </Link>
                      </div>
                    }
                  >
                    Saved builds stay on this device.
                  </EmptyState>
                  <ol className="home-steps" aria-label="How saved builds work">
                    <li>
                      <span className="home-step-num">01</span>
                      <div className="home-step-copy">
                        <strong>Build</strong>
                        <span>Start blank or import an Atlas share code or JSON file.</span>
                      </div>
                    </li>
                    <li>
                      <span className="home-step-num">02</span>
                      <div className="home-step-copy">
                        <strong>Save on this device</strong>
                        <span>Stored locally; export a copy to move between devices.</span>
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
              ) : (
                <>
                  {filteredBuilds.length === 0 ? (
                    <EmptyState
                      icon={<Search size={17} aria-hidden="true" />}
                      title="No saved builds match those filters"
                      action={<button type="button" className="btn" onClick={clearSavedFilters}>Clear filters</button>}
                    >
                      Try another specialization, legality filter, or search term.
                    </EmptyState>
                  ) : (
                    <div className={`build-list view-${viewMode}`}>
                      {filteredBuilds.map((b) => {
                        const sum = savedValidation.byId.get(b.id) ?? { error: 0, warning: 0, info: 0 };
                        const spec = b.specializationId ? index.specById.get(b.specializationId) : null;
                        const origin = sharedOriginOf(data, b);
                        const originAuthor = origin ? (origin.author || origin.credit || 'Unknown submitter') : null;
                        const atlasOrigin = !origin && b.originGuideId ? atlasGuideById(data, b.originGuideId) : null;
                        const filled = b.party.filter((s) => s.creatureId).length;
                        const relicCount = b.relics.filter((r) => r.relicId).length;
                        const isRenaming = renamingId === b.id;
                        const menuOpen = menuOpenId === b.id;
                        const chips = partyChips(b, 6);
                        return (
                          <article className={`build-card${menuOpen ? ' is-menu-open' : ''}`} data-build-id={b.id} key={b.id}>
                            <div className="build-row-main" onClick={(e) => handleRowClick(e, b)}>
                              <div className="build-row-name">
                                <div className="build-card-title-row">
                                  {isRenaming ? (
                                    <input
                                      className="build-card-title-input"
                                      value={renameDraft}
                                      onChange={(e) => setRenameDraft(e.target.value)}
                                      onBlur={() => commitRename(b)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') { e.preventDefault(); commitRename(b); }
                                        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelRename(); }
                                      }}
                                      onClick={(e) => e.stopPropagation()}
                                      onDoubleClick={(e) => e.stopPropagation()}
                                      onFocus={(e) => e.currentTarget.select()}
                                      aria-label={`Rename ${b.name}`}
                                      placeholder="Build name"
                                      maxLength={80}
                                      autoFocus
                                    />
                                  ) : (
                                    <>
                                      <Link
                                        to={`/build/${b.id}`}
                                        className="build-card-title"
                                        title="Open build (double-click the name to rename)"
                                        onClick={(e) => handleTitleClick(e, b)}
                                        onDoubleClick={(e) => handleTitleDoubleClick(e, b)}
                                      >
                                        {b.name}
                                      </Link>
                                      <button
                                        type="button"
                                        className="build-rename-btn"
                                        aria-label={`Rename ${b.name}`}
                                        title="Rename build"
                                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); beginRename(b); }}
                                      >
                                        <Pencil size={12} aria-hidden="true" />
                                      </button>
                                    </>
                                  )}
                                </div>
                                <div className="build-row-sub">
                                  {spec ? <span className="spec-tag">{spec.name}</span> : <span className="spec-tag is-empty">No specialization</span>}
                                  <span className="build-health">
                                    {sum.error > 0
                                      ? <span className="health health-bad"><XCircle size={12} aria-hidden="true" />{sum.error} error{sum.error === 1 ? '' : 's'}</span>
                                      : <span className="health health-ok"><CheckCircle2 size={12} aria-hidden="true" />Legal</span>}
                                    {sum.warning > 0 && <span className="health health-warn"><AlertTriangle size={12} aria-hidden="true" />{sum.warning} warning{sum.warning === 1 ? '' : 's'}</span>}
                                  </span>
                                  <span className="build-row-slots" title={`${filled} of 6 party slots filled`}>{filled}/6 slots</span>
                                  {relicCount > 0 && <span className="build-row-relics">{relicCount} relic{relicCount === 1 ? '' : 's'}</span>}
                                  {origin && (
                                    <span className="build-origin" title={`Saved from shared build “${origin.name}”`}>
                                      Shared origin · {originAuthor}
                                    </span>
                                  )}
                                  {atlasOrigin && (
                                    <span
                                      className="build-origin"
                                      title={`Saved from Atlas build guide “${atlasOrigin.name}”${b.originStageId && ATLAS_STAGE_META[b.originStageId] ? ` · ${ATLAS_STAGE_META[b.originStageId].label}` : ''}`}
                                    >
                                      Atlas guide · {atlasOrigin.name}{b.originStageId && ATLAS_STAGE_META[b.originStageId] ? ` · ${ATLAS_STAGE_META[b.originStageId].label}` : ''}
                                    </span>
                                  )}
                                  <span className="build-updated" title={`Updated ${formatDate(b.updatedAt)}`}>{formatDate(b.updatedAt)}</span>
                                </div>
                              </div>
                              <PartyStrip chips={chips} filled={filled} />
                              <div className="build-row-actions">
                                <Link to={`/build/${b.id}/playbook`} className="btn btn-sm btn-ghost home-playbook-link" title="Open the printable Playbook (sheet + acquisition guide)" aria-label={`Playbook for ${b.name}`}>
                                  <FileText size={13} aria-hidden="true" /><span className="home-act-label">Playbook</span>
                                </Link>
                                <Link to={`/build/${b.id}/numbers`} className="btn btn-sm btn-ghost home-numbers-link" title="Open Numbers: simulated damage and coverage" aria-label={`Numbers for ${b.name}`}>
                                  <BarChart3 size={13} aria-hidden="true" /><span className="home-act-label">Numbers</span>
                                </Link>
                                <div className="card-menu" data-menu-id={b.id} onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    className={`btn btn-sm btn-ghost card-menu-trigger${menuOpen ? ' is-open' : ''}`}
                                    aria-haspopup="menu"
                                    aria-expanded={menuOpen}
                                    aria-controls={`saved-card-menu-${b.id}`}
                                    aria-label={`More actions for ${b.name}`}
                                    title="Submit, Share, Optimize, Compare, Duplicate, Export JSON, Delete"
                                    onClick={() => setMenuOpenId((cur) => (cur === b.id ? null : b.id))}
                                  >
                                    <MoreHorizontal size={15} aria-hidden="true" />
                                  </button>
                                  {menuOpen && (
                                    <div className="card-menu-pop" id={`saved-card-menu-${b.id}`} role="menu" aria-label={`More actions for ${b.name}`}>
                                      <Link
                                        role="menuitem"
                                        to={`/submit?build=${encodeURIComponent(b.id)}`}
                                        className="card-menu-item home-submit-link"
                                        title="Submit this build for owner review"
                                        aria-label={`Submit ${b.name} for review`}
                                        onClick={() => setMenuOpenId(null)}
                                      >
                                        <Send size={14} aria-hidden="true" /><span>Submit for review</span>
                                      </Link>
                                      <button
                                        type="button"
                                        role="menuitem"
                                        className="card-menu-item"
                                        onClick={() => { setMenuOpenId(null); setShareTarget(b); }}
                                      >
                                        <Share2 size={14} aria-hidden="true" /><span>Share</span>
                                      </button>
                                      <Link role="menuitem" to={`/build/${b.id}/optimize`} className="card-menu-item" onClick={() => setMenuOpenId(null)}>
                                        <FlaskConical size={14} aria-hidden="true" /><span>Optimize</span>
                                      </Link>
                                      <Link role="menuitem" to={`/build/${b.id}/upgrade`} className="card-menu-item home-upgrade-link" onClick={() => setMenuOpenId(null)}>
                                        <ArrowUpRight size={14} aria-hidden="true" /><span>Upgrade plan</span>
                                      </Link>
                                      <Link role="menuitem" to={`/build/${b.id}/compare`} className="card-menu-item" onClick={() => setMenuOpenId(null)}>
                                        <Scale size={14} aria-hidden="true" /><span>Compare</span>
                                      </Link>
                                      <div className="card-menu-sep" role="separator" />
                                      <button
                                        type="button"
                                        role="menuitem"
                                        className="card-menu-item"
                                        onClick={() => {
                                          setMenuOpenId(null);
                                          const copy = duplicateBuild(b.id);
                                          if (copy) setNotice(`Duplicated as “${copy.name}”.`);
                                        }}
                                      >
                                        <Copy size={14} aria-hidden="true" /><span>Duplicate</span>
                                      </button>
                                      <button
                                        type="button"
                                        role="menuitem"
                                        className="card-menu-item"
                                        onClick={() => { setMenuOpenId(null); downloadJson(b); setNotice('Build exported as JSON.'); }}
                                      >
                                        <Download size={14} aria-hidden="true" /><span>Export JSON</span>
                                      </button>
                                      <div className="card-menu-sep" role="separator" />
                                      <button
                                        type="button"
                                        role="menuitem"
                                        className="card-menu-item is-danger"
                                        onClick={() => { setMenuOpenId(null); setDeleteTarget(b); }}
                                      >
                                        <Trash2 size={14} aria-hidden="true" /><span>Delete</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                                <Link to={`/build/${b.id}`} className="btn btn-sm btn-gold home-open-link" title={`Open ${b.name} in the workbench`}>
                                  Open <ChevronRight size={13} aria-hidden="true" />
                                </Link>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </main>
        )}

        <HomeTutorialCard />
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

          const partyBadge = sharedPartyBadge(rec);
          const partyPerks = selectedPerksInOrder(b, data).map(({ perk, rank, orderIndex }) => `${orderIndex + 1}. ${perk.name} ${rank}/${perk.ranks}`);
          const emptySlotLabels = b.party
            .map((slot, i) => (slot?.creatureId ? null : `Slot ${i + 1}`))
            .filter((label): label is string => !!label);
          const commentaryGroups: {
            key: string;
            title: string;
            notes: { key: string; label: string; text: string; wide?: boolean; warn?: boolean }[];
          }[] = [
            {
              key: 'how-to-play',
              title: 'How to play',
              notes: [
                { key: 'summary', label: 'Summary', text: rec.description ?? '', wide: true },
                { key: 'setup', label: 'Strategy & game plan', text: rec.setup ?? '', wide: true },
                { key: 'turnOrder', label: 'Opening & turn order', text: rec.turnOrder ?? '', wide: true },
                { key: 'macros', label: 'Macros & combos', text: rec.macros ?? '', wide: true },
                { key: 'statPriorities', label: 'Priorities (stats, perks & gear)', text: rec.statPriorities ?? '' },
                { key: 'whenToUse', label: 'When to use', text: rec.whenToUse ?? '' },
              ],
            },
            {
              key: 'matchups',
              title: 'Matchups & weaknesses',
              notes: [
                { key: 'matchups', label: 'Matchups', text: rec.matchups ?? '', wide: true },
                { key: 'weakness', label: 'Weaknesses & counters', text: rec.weakness ?? '', wide: true },
                { key: 'gate', label: 'Acquisition / gate notes', text: rec.gate ?? '', wide: true },
              ],
            },
            {
              key: 'team',
              title: 'Team commentary',
              notes: [
                { key: 'mandatory', label: 'Mandatory pieces', text: rec.mandatory ?? '', wide: true },
                { key: 'anointNotes', label: 'Anointment commentary', text: rec.anointNotes ?? '', wide: true },
                { key: 'relicNotes', label: 'Relic commentary', text: rec.relicNotes ?? '', wide: true },
              ],
            },
            {
              key: 'revision',
              title: 'Revision & reviewer',
              notes: [
                { key: 'changelog', label: 'Revision notes', text: rec.changelog ?? '', wide: true },
                { key: 'reviewerNote', label: 'Reviewer note', text: rec.reviewerNote ?? '', wide: true },
                {
                  key: 'contentWarnings',
                  label: 'Content notes',
                  text: Array.isArray(rec.contentWarnings) ? rec.contentWarnings.join('\n') : '',
                  wide: true,
                  warn: true,
                },
                { key: 'provenanceNote', label: 'Provenance', text: rec.provenanceNote ?? '', wide: true },
              ],
            },
          ]
            .map((group) => ({ ...group, notes: group.notes.filter((note) => note.text.trim().length > 0) }))
            .filter((group) => group.notes.length > 0);

          return (
            <div className="preset-detail shared-detail">
              <div className="lib-detail-badges">
                <span className="approved-badge">
                  <ShieldCheck size={12} aria-hidden="true" /> Approved build
                </span>
                <span
                  className={`shared-party-badge${partyBadge.partial ? ' is-partial' : ' is-full'}`}
                  title={partyBadge.partial ? 'This shared build fills fewer than six party slots' : 'Full six-creature party'}
                >
                  {partyBadge.text}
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

              {commentaryGroups.length > 0 && (
                <div className="shared-commentary">
                  {commentaryGroups.map((group) => (
                    <section className="shared-commentary-group" key={group.key}>
                      <h3>{group.title}</h3>
                      <div className="shared-notes">
                        {group.notes.map((note) => (
                          <div
                            className={`lib-detail-block shared-note${note.wide ? ' shared-note-wide' : ''}${note.warn ? ' shared-note-warning' : ''}`}
                            key={note.key}
                          >
                            <span className="preset-origin-label">
                              {note.warn && <AlertTriangle size={11} aria-hidden="true" />} {note.label}
                            </span>
                            <p>{note.text.trim()}</p>
                          </div>
                        ))}
                      </div>
                    </section>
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
                            {s.notes && <span className="lib-party-sub lib-party-slot-notes">Slot commentary: {s.notes}</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {emptySlotLabels.length > 0 && (
                  <p className="shared-empty-slots">Empty slots: {emptySlotLabels.join(', ')}.</p>
                )}
              </section>

              <section className="shared-section">
                <h3>Team setup</h3>
                <dl className="preset-facts shared-facts">
                  <div><dt>Specialization</dt><dd>{specLabel}</dd></div>
                  {partyPerks.length > 0 && (
                    <div><dt>Perks</dt><dd>{partyPerks.join('; ')}</dd></div>
                  )}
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
                <dl className="preset-facts shared-facts shared-record-facts">
                  <div><dt>Approved</dt><dd>{formatDate(rec.approvedAt)}</dd></div>
                  <div><dt>Reviewed</dt><dd>{formatDate(rec.reviewedAt)}</dd></div>
                  <div><dt>Revision</dt><dd>{rec.publishedRevision ? `Published revision ${rec.publishedRevision}` : '—'}</dd></div>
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
                  className="btn"
                  onClick={() => copySharedBuild(rec, 'numbers')}
                  title="Saves a copy to Saved builds and opens its Numbers page"
                >
                  <BarChart3 size={14} aria-hidden="true" /> Save &amp; open Numbers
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
          <label
            className={`import-drop${dragActive ? ' is-dragging' : ''}`}
            htmlFor="build-file"
            onDragEnter={(e) => {
              e.preventDefault();
              dragDepth.current += 1;
              setDragActive(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
              if (!dragActive) setDragActive(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              dragDepth.current = Math.max(0, dragDepth.current - 1);
              if (dragDepth.current === 0) setDragActive(false);
            }}
            onDrop={onDropFiles}
          >
            <FileJson size={20} aria-hidden="true" />
            <div>
              <strong>{dragActive ? 'Drop file to load it' : 'Drag & drop or choose a file'}</strong>
              <span>JSON export from Siralim Atlas (.atlas.json)</span>
            </div>
            <input
              id="build-file"
              ref={fileRef}
              type="file"
              accept=".json,.atlas.json,application/json,text/plain"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onFile(file);
                e.target.value = '';
              }}
            />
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

      <ShareBuildModal
        build={shareTarget}
        open={!!shareTarget}
        onClose={() => setShareTarget(null)}
        onNotice={(message) => setNotice(message)}
      />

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
