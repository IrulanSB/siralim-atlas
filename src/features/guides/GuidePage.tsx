import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, BarChart3, Bookmark, BookOpen, CheckCircle2, ChevronDown, FileText, FlaskConical,
  PencilRuler, Plus, Sparkles,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { fusedTraitId, primaryTraitId } from '../../lib/build';
import {
  ATLAS_STAGE_META, atlasGuideById, atlasGuidesOf,
} from '../../lib/atlasGuides';
import { buildUpgradePlan } from '../../lib/progression';
import type { Build } from '../../lib/types';
import { CreatureSprite, EmptyState, Modal } from '../../components/ui';
import { Chip, Panel } from '../../components/obsidian';
import { formatDate } from '../../lib/format';
import { stageOptimizeRouteState } from '../upgrade/upgradeLinks';
import {
  atlasTagLabel, difficultyLabel, guideEvidenceLabel, guidePath, guideSpecAccent, guideUpdatedLabel,
  nextGuideStage, prepareAtlasStageBuildForSave, previousGuideStage, resolveGuideStage, saveNameForStage,
  stageShortLabel, uniqueBuildName, validateStageForSave,
} from './guideModel';
import { GuideLoadout, GuideTeamSummary } from './GuideLoadout';
import {
  GuideAcquisitionDetails, GuideCommentaryGrid, GuideEvidencePanel, GuideStageOverview, GuideStageStepper,
  GuideUpgradeSummary,
} from './GuideSections';
import './guide.css';

type PickerMode = 'upgrade' | 'target';

const ROMAN_SLOTS = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;

const CLASS_RGB: Record<string, string> = {
  chaos: '240,122,90',
  death: '167,139,250',
  life: '111,207,151',
  nature: '201,192,106',
  sorcery: '111,184,240',
};

function classRgb(klass?: string | null): string {
  return CLASS_RGB[String(klass ?? '').toLowerCase()] ?? '217,181,106';
}

export function GuidePage() {
  const { slug, stageId: stageParam } = useParams<{ slug: string; stageId?: string }>();
  const { data, index } = useAppData();
  const { builds, importBuild, createBuild } = useBuilds();
  const navigate = useNavigate();

  const guides = useMemo(() => atlasGuidesOf(data), [data]);
  const guide = useMemo(() => atlasGuideById(data, slug), [data, slug]);
  const stageResolution = useMemo(() => resolveGuideStage(guide, stageParam), [guide, stageParam]);
  const stage = stageResolution.stage;
  const stageKey = guide && stage ? `${guide.id}:${stage.id}` : '';
  const prevStage = useMemo(() => (guide && stage ? previousGuideStage(guide, stage.id) : null), [guide, stage]);
  const nextStage = useMemo(() => (guide && stage ? nextGuideStage(guide, stage.id) : null), [guide, stage]);
  const upgradePlan = useMemo(
    () => (prevStage && stage ? buildUpgradePlan(prevStage.build, stage.build, data, index) : null),
    [prevStage, stage, data, index],
  );

  const [pickerOpen, setPickerOpen] = useState<PickerMode | null>(null);
  const [savedCopies, setSavedCopies] = useState<Record<string, string>>({});
  const [moreOpen, setMoreOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNotice(null);
    setError(null);
    setPickerOpen(null);
    setMoreOpen(false);
  }, [stageKey]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && e.target instanceof Node && !moreRef.current.contains(e.target)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  const spec = guide ? index.specById.get(guide.specializationId) ?? null : null;
  const specLabel = guide ? guide.specName || spec?.name || guide.specializationId : '';

  const effectiveCommentary = useMemo(() => {
    if (!guide) return {};
    const pick = (key: 'anointNotes' | 'relicNotes') => {
      const stageVal = stage?.commentary && typeof stage.commentary[key] === 'string' ? stage.commentary[key].trim() : '';
      const guideVal = typeof guide.commentary?.[key] === 'string' ? guide.commentary[key].trim() : '';
      return stageVal || guideVal;
    };
    return { anointNotes: pick('anointNotes'), relicNotes: pick('relicNotes') };
  }, [guide, stage]);

  const pickerBuilds = useMemo(() => {
    if (!guide) return [];
    const specId = guide.specializationId;
    return [...builds].sort((a, b) => {
      const am = a.specializationId === specId ? 0 : 1;
      const bm = b.specializationId === specId ? 0 : 1;
      return am - bm || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  }, [builds, guide]);

  const savedCopyId = stageKey ? savedCopies[stageKey] : undefined;
  const savedCopy: Build | null = savedCopyId ? builds.find((b) => b.id === savedCopyId) ?? null : null;

  if (!guide || !stage) {
    const emptyLibrary = guides.length === 0;
    return (
      <div className="guide-page guide-missing">
        <div className="page-wrap">
          <EmptyState
            icon={<BookOpen size={20} aria-hidden="true" />}
            title="Guide not found"
            action={(
              <div className="row-wrap">
                <Link to="/?tab=guides" className="btn btn-primary">Atlas builds</Link>
                <Link to="/" className="btn"><ArrowLeft size={14} aria-hidden="true" /> Back to builds</Link>
              </div>
            )}
          >
            {emptyLibrary
              ? 'The Atlas builds library is empty in this data snapshot. Saved builds and the Workbench are still available.'
              : 'This Atlas build guide is not in the library, or it has no stage snapshots yet.'}
          </EmptyState>
        </div>
      </div>
    );
  }

  const meta = ATLAS_STAGE_META[stage.id];
  const accent = guideSpecAccent(guide);
  const tags = Array.isArray(guide.tags) ? guide.tags : [];
  const heroVars = { '--sc-rgb': accent.rgb, '--sc': accent.c, '--sc2': accent.c2 } as CSSProperties;

  const ensureSavedCopy = (): Build | null => {
    const existing = savedCopies[stageKey] ? builds.find((b) => b.id === savedCopies[stageKey]) : null;
    if (existing) {
      setError(null);
      return existing;
    }
    const validation = validateStageForSave(stage, data, index);
    if (!validation.ok) {
      setError(`This stage snapshot cannot be saved as-is: ${validation.errors[0] ?? 'validation error'}`);
      return null;
    }
    const name = uniqueBuildName(builds.map((b) => b.name), saveNameForStage(guide, stage));
    const prepared = prepareAtlasStageBuildForSave(stage, guide, { name, now: new Date().toISOString() });
    const created = importBuild(prepared);
    setSavedCopies((prev) => ({ ...prev, [stageKey]: created.id }));
    setError(null);
    return created;
  };

  const handleSave = (mode: 'stay' | 'edit' | 'numbers' | 'playbook' | 'optimize') => {
    setMoreOpen(false);
    const saved = ensureSavedCopy();
    if (!saved) return;
    if (mode === 'edit') {
      navigate(`/build/${saved.id}`);
      return;
    }
    if (mode === 'numbers') {
      navigate(`/build/${saved.id}/numbers`);
      return;
    }
    if (mode === 'playbook') {
      navigate(`/build/${saved.id}/playbook`);
      return;
    }
    if (mode === 'optimize') {
      navigate(`/build/${saved.id}/optimize`, {
        state: stageOptimizeRouteState(stage.id, 'guide', guide.id),
      });
      return;
    }
    setNotice(`Saved “${saved.name}” to Saved builds.`);
  };

  const startUpgradeForBuild = (buildId: string) => {
    setPickerOpen(null);
    navigate(`/build/${buildId}/upgrade?guide=${encodeURIComponent(guide.slug)}&stage=${encodeURIComponent(stage.id)}`);
  };

  const createNewForUpgrade = () => {
    const name = uniqueBuildName(builds.map((b) => b.name), saveNameForStage(guide, stage));
    const created = createBuild(name);
    setPickerOpen(null);
    navigate(`/build/${created.id}/upgrade?guide=${encodeURIComponent(guide.slug)}&stage=${encodeURIComponent(stage.id)}`);
  };

  const guideQuery = `guide=${encodeURIComponent(guide.slug)}&stage=${encodeURIComponent(stage.id)}`;

  return (
    <div className="guide-page">
      <div className="page-wrap">
        <Panel as="header" className="guide-hero guide-head" style={heroVars}>
          <nav className="guide-breadcrumb" aria-label="Breadcrumb">
            <Link to="/">Builds</Link>
            <span aria-hidden="true">/</span>
            <Link to="/?tab=guides">Atlas builds</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{guide.name}</span>
          </nav>

          <div className="guide-title-row">
            <span className="h-seal is-lg" style={{ '--seal-rgb': accent.rgb } as CSSProperties} aria-hidden="true">
              <span className="g-seal-icon"><BookOpen size={20} /></span>
            </span>
            <div className="guide-title-wrap">
              <h1>{guide.name}</h1>
              <div className="guide-badges">
                <Chip tone="gold" className="g-chip" icon={<Sparkles size={11} aria-hidden="true" />} title="Atlas curated build guide — separate from Shared builds">
                  Atlas curated
                </Chip>
                <Chip className="g-chip g-spec-chip"><i aria-hidden="true" />{specLabel}</Chip>
                <Chip className={`g-chip g-diff g-diff-${guide.difficulty}`}>{difficultyLabel(guide.difficulty)}</Chip>
                {tags.map((tag) => <Chip className="g-chip g-tag" key={tag}>{atlasTagLabel(tag)}</Chip>)}
              </div>
            </div>
          </div>

          <p className="guide-head-summary">{guide.summary}</p>

          <div className="guide-action-bar" aria-label="Stage actions">
            <button type="button" className="btn btn-primary guide-save-stage" onClick={() => handleSave('stay')}>
              <Bookmark size={13} aria-hidden="true" /> Save stage
            </button>
            <button
              type="button"
              className="btn guide-upgrade-mine"
              onClick={() => setPickerOpen('upgrade')}
              title="Pick a saved build to upgrade to this guide stage"
            >
              Upgrade my build <ArrowRight size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-ghost guide-optimize-stage"
              onClick={() => handleSave('optimize')}
              title={`Save a copy of this stage and open Optimize with the ${meta.label} planning-envelope preset`}
            >
              <FlaskConical size={13} aria-hidden="true" /> Optimize this stage
            </button>
            <div className="guide-more-wrap" ref={moreRef}>
              <button
                type="button"
                className={`btn btn-ghost guide-more-btn${moreOpen ? ' is-open' : ''}`}
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                aria-controls="guide-more-menu"
                onClick={() => setMoreOpen((v) => !v)}
              >
                More <ChevronDown size={13} aria-hidden="true" />
              </button>
              {moreOpen && (
                <div className="guide-more-menu" id="guide-more-menu" role="menu" aria-label="More save actions">
                  <button type="button" role="menuitem" className="card-menu-item guide-save-open" onClick={() => handleSave('edit')}>
                    <PencilRuler size={14} aria-hidden="true" /><span>Save &amp; open Edit</span>
                  </button>
                  <button type="button" role="menuitem" className="card-menu-item guide-save-open" onClick={() => handleSave('numbers')}>
                    <BarChart3 size={14} aria-hidden="true" /><span>Save &amp; open Numbers</span>
                  </button>
                  <button type="button" role="menuitem" className="card-menu-item guide-save-open" onClick={() => handleSave('playbook')}>
                    <FileText size={14} aria-hidden="true" /><span>Save &amp; open Playbook</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="g-lineup" aria-label={`${meta.label} party lineup`}>
            {Array.from({ length: 6 }, (_, i) => {
              const slot = stage.build.party?.[i];
              const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
              if (!creature) {
                return (
                  <div className="g-lu is-empty" key={i} title={`Slot ${i + 1} · empty`}>
                    <div className="g-lu-ped">
                      <span className="g-lu-rune" aria-hidden="true">{ROMAN_SLOTS[i]}</span>
                      <span className="g-lu-plus" aria-hidden="true">+</span>
                    </div>
                    <span className="g-lu-name">Empty</span>
                    <span className="g-lu-trait is-muted">No creature</span>
                  </div>
                );
              }
              const fusion = slot?.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
              const fusedId = slot ? fusedTraitId(slot, index) : null;
              const innateId = slot ? primaryTraitId(slot, index) ?? creature.traitId : creature.traitId;
              const traitLabel = fusion
                ? (fusedId ? index.traitById.get(fusedId)?.name ?? fusion.traitName : fusion.traitName) ?? 'Fused trait'
                : (innateId ? index.traitById.get(innateId)?.name ?? creature.traitName : creature.traitName) ?? 'Innate trait';
              const tip = `Slot ${i + 1} · ${creature.name}${fusion ? ` + ${fusion.name}` : ''} · ${fusion ? 'Fused trait' : 'Innate trait'}: ${traitLabel}`;
              return (
                <div
                  className="g-lu"
                  key={i}
                  style={{ '--sc-rgb': classRgb(creature.klass) } as CSSProperties}
                  title={tip}
                >
                  <div className="g-lu-ped">
                    <span className="g-lu-rune" aria-hidden="true">{ROMAN_SLOTS[i]}</span>
                    <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="md" />
                    {fusion && (
                      <span className="g-lu-partner" aria-hidden="true">
                        <CreatureSprite name={fusion.name} sprite={fusion.sprite} klass={fusion.klass} size="xs" />
                      </span>
                    )}
                  </div>
                  <span className="g-lu-name">{creature.name}</span>
                  <span className="g-lu-trait"><i aria-hidden="true" />{traitLabel}</span>
                </div>
              );
            })}
          </div>
        </Panel>
      </div>

      <GuideStageStepper guide={guide} activeStageId={stage.id} />

      <div className="page-wrap guide-body">
        {stageResolution.fallback && stageResolution.requested && (
          <div className="guide-banner guide-banner-warn" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>Stage “{stageResolution.requested}” isn’t part of this guide — showing {meta.label}.</span>
          </div>
        )}
        {error && (
          <div className="guide-banner guide-banner-error" role="alert">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {savedCopy && (
          <div className="guide-banner guide-banner-saved" role="status">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>Saved copy: <strong>{savedCopy.name}</strong></span>
            <span className="guide-saved-links">
              <Link to={`/build/${savedCopy.id}`}>Open Edit</Link>
              <Link to={`/build/${savedCopy.id}/numbers`}>Numbers</Link>
              <Link to={`/build/${savedCopy.id}/playbook`}>Playbook</Link>
              <Link to={`/build/${savedCopy.id}/upgrade?${guideQuery}`}>Upgrade</Link>
            </span>
          </div>
        )}

        <GuideStageOverview stage={stage} prevStage={prevStage} data={data} index={index} />

        {prevStage && upgradePlan && (
          <GuideUpgradeSummary
            prevStage={prevStage}
            stage={stage}
            plan={upgradePlan}
            onUseTarget={() => setPickerOpen('target')}
          />
        )}

        <GuideLoadout build={stage.build} index={index} stageLabel={meta.label} />

        <div className="guide-longs">
          <GuideTeamSummary build={stage.build} data={data} index={index} commentary={effectiveCommentary} />
          <GuideCommentaryGrid guide={guide} stage={stage} />
          <GuideEvidencePanel guide={guide} />
          <GuideAcquisitionDetails guide={guide} stage={stage} data={data} index={index} />
        </div>

        <nav className="guide-stage-foot" aria-label="Stage navigation">
          {prevStage ? (
            <Link to={guidePath(guide, prevStage.id)} className="g-pager prev obs-panel obs-lift">
              <span className="g-pager-ic" aria-hidden="true"><ArrowLeft size={15} /></span>
              <span className="g-pager-txt">
                <span className="g-pager-k">Previous stage</span>
                <span className="g-pager-t">{stageShortLabel(prevStage.id)} · {ATLAS_STAGE_META[prevStage.id].band}</span>
                <span className="g-pager-s">{prevStage.headline}</span>
              </span>
            </Link>
          ) : <span className="g-pager is-empty" aria-hidden="true" />}
          {nextStage ? (
            <Link to={guidePath(guide, nextStage.id)} className="g-pager next obs-panel obs-lift guide-next-stage">
              <span className="g-pager-txt">
                <span className="g-pager-k">Next stage</span>
                <span className="g-pager-t">{stageShortLabel(nextStage.id)} · {ATLAS_STAGE_META[nextStage.id].band}</span>
                <span className="g-pager-s">{nextStage.headline}</span>
              </span>
              <span className="g-pager-ic" aria-hidden="true"><ArrowRight size={15} /></span>
            </Link>
          ) : <span className="g-pager is-empty" aria-hidden="true" />}
        </nav>
        <p className="guide-foot-note">
          Atlas guide · revision {guide.revision} · snapshot {guide.evidence.dataVersion || data.meta.snapshot} · curated by {guide.curator} · {guideUpdatedLabel(guide)} · stage snapshots saved to Saved builds stay on this device.
        </p>
      </div>

      <Modal
        open={!!pickerOpen}
        onClose={() => setPickerOpen(null)}
        title="Upgrade to this stage"
        subtitle={`${guide.name} · ${meta.stageLabel}${pickerOpen === 'target' ? ' — choose the saved build to upgrade' : ''}`}
        size="md"
      >
        {pickerBuilds.length === 0 ? (
          <div className="stack">
            <p className="muted">
              No saved builds yet. Start a new build and open its Upgrade plan with this guide stage as the target.
            </p>
            <div className="row-wrap guide-picker-foot">
              <Link to="/" className="btn" onClick={() => setPickerOpen(null)}>Back to builds</Link>
              <button type="button" className="btn btn-primary" onClick={createNewForUpgrade}>
                <Plus size={14} aria-hidden="true" /> New build &amp; upgrade
              </button>
            </div>
          </div>
        ) : (
          <div className="stack">
            <p className="muted small">
              Specialization matches appear first. The Upgrade page compares the build to the {meta.label} snapshot
              and lets you apply changes selectively.
            </p>
            <ul className="guide-picker-list">
              {pickerBuilds.map((b) => {
                const matched = b.specializationId === guide.specializationId;
                const bSpec = b.specializationId ? index.specById.get(b.specializationId)?.name ?? b.specializationId : 'No specialization';
                return (
                  <li key={b.id}>
                    <div className="guide-picker-main">
                      <strong>{b.name}</strong>
                      <span>
                        {bSpec}
                        {matched && <span className="guide-chip guide-picker-match">Spec match</span>}
                        <span className="guide-muted"> · updated {formatDate(b.updatedAt)}</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-gold"
                      onClick={() => startUpgradeForBuild(b.id)}
                    >
                      Upgrade this build <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="row-wrap guide-picker-foot">
              <button type="button" className="btn btn-sm" onClick={createNewForUpgrade}>
                <Plus size={14} aria-hidden="true" /> New build &amp; upgrade
              </button>
              <Link to="/?tab=saved" className="btn btn-sm btn-ghost" onClick={() => setPickerOpen(null)}>
                Saved builds
              </Link>
            </div>
          </div>
        )}
      </Modal>

      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}
