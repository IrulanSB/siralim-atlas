import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, ArrowUpRight, BarChart3, BookOpen, CheckCircle2, FileText, FlaskConical,
  PencilRuler, Plus,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import {
  ATLAS_STAGE_META, atlasGuideById, atlasGuidesOf,
} from '../../lib/atlasGuides';
import { buildUpgradePlan } from '../../lib/progression';
import type { Build } from '../../lib/types';
import { EmptyState, Modal } from '../../components/ui';
import { formatDate } from '../../lib/format';
import { stageOptimizeRouteState } from '../upgrade/upgradeLinks';
import {
  atlasTagLabel, difficultyLabel, guideEvidenceLabel, guidePath, guideUpdatedLabel,
  nextGuideStage, prepareAtlasStageBuildForSave, previousGuideStage, resolveGuideStage, saveNameForStage,
  uniqueBuildName, validateStageForSave,
} from './guideModel';
import { GuideLoadout, GuideTeamSummary } from './GuideLoadout';
import {
  GuideAcquisitionDetails, GuideCommentaryGrid, GuideEvidencePanel, GuideStageOverview, GuideStageStepper,
  GuideUpgradeSummary,
} from './GuideSections';
import './guide.css';

type PickerMode = 'upgrade' | 'target';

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
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNotice(null);
    setError(null);
    setPickerOpen(null);
  }, [stageKey]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4200);
    return () => window.clearTimeout(t);
  }, [notice]);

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
        <nav className="guide-breadcrumb" aria-label="Breadcrumb">
          <Link to="/">Builds</Link>
          <span aria-hidden="true">/</span>
          <Link to="/?tab=guides">Atlas builds</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{guide.name}</span>
        </nav>

        <header className="guide-head">
          <div className="guide-head-main">
            <div className="guide-title-row">
              <h1>{guide.name}</h1>
              <span className="atlas-badge" title="Atlas curated build guide — separate from Shared builds">
                <BookOpen size={11} aria-hidden="true" /> Atlas curated
              </span>
              <span className="spec-tag">{specLabel}</span>
              <span className={`guide-diff guide-diff-${guide.difficulty}`}>{difficultyLabel(guide.difficulty)}</span>
            </div>
            {(guide.tags ?? []).length > 0 && (
              <div className="guide-tags">
                {guide.tags.map((tag) => <span className="shared-tag" key={tag}>{atlasTagLabel(tag)}</span>)}
              </div>
            )}
            <p className="guide-head-summary">{guide.summary}</p>
            <div className="guide-head-meta">
              <span className="guide-evidence-pill" title={guide.evidence.summary}>{guideEvidenceLabel(guide)}</span>
              <span className="guide-chip">Revision {guide.revision}</span>
              <span className="guide-chip">Snapshot {guide.evidence.dataVersion || data.meta.snapshot}</span>
              <span className="guide-chip">Curated by {guide.curator}</span>
              <span className="guide-muted">{guideUpdatedLabel(guide)}</span>
              {(guide.evidence.knownModelGaps ?? []).length > 0 && (
                <span
                  className="guide-chip guide-gap-chip"
                  title={(guide.evidence.knownModelGaps ?? []).join(' · ')}
                >
                  {(guide.evidence.knownModelGaps ?? []).length} known model gap{(guide.evidence.knownModelGaps ?? []).length === 1 ? '' : 's'}
                </span>
              )}
            </div>
          </div>
          <div className="guide-head-side">
            <Link to="/?tab=guides" className="btn btn-sm btn-ghost">
              <ArrowLeft size={13} aria-hidden="true" /> Atlas builds
            </Link>
          </div>
        </header>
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

        <div className="guide-action-bar" aria-label="Stage actions">
          <div className="guide-action-primary">
            <button type="button" className="btn btn-primary guide-save-stage" onClick={() => handleSave('stay')}>
              Save stage
            </button>
            <button
              type="button"
              className="btn guide-save-open"
              onClick={() => handleSave('edit')}
              title="Save a copy of this stage to Saved builds and open the Workbench"
            >
              <PencilRuler size={13} aria-hidden="true" /> Save &amp; open Edit
            </button>
            <button
              type="button"
              className="btn guide-save-open"
              onClick={() => handleSave('numbers')}
              title="Save a copy of this stage to Saved builds and open Numbers"
            >
              <BarChart3 size={13} aria-hidden="true" /> Save &amp; open Numbers
            </button>
            <button
              type="button"
              className="btn guide-save-open"
              onClick={() => handleSave('playbook')}
              title="Save a copy of this stage to Saved builds and open its Playbook"
            >
              <FileText size={13} aria-hidden="true" /> Save &amp; open Playbook
            </button>
          </div>
          <div className="guide-action-secondary">
            <button
              type="button"
              className="btn btn-gold guide-upgrade-mine"
              onClick={() => setPickerOpen('upgrade')}
              title="Pick a saved build to upgrade to this guide stage"
            >
              <ArrowUpRight size={13} aria-hidden="true" /> Upgrade my build
            </button>
            <button
              type="button"
              className="btn guide-optimize-stage"
              onClick={() => handleSave('optimize')}
              title={`Save a copy of this stage and open Optimize with the ${meta.label} planning-envelope preset`}
            >
              <FlaskConical size={13} aria-hidden="true" /> Optimize this stage
            </button>
            {nextStage && (
              <Link to={guidePath(guide, nextStage.id)} className="btn btn-ghost guide-next-stage">
                Next: {ATLAS_STAGE_META[nextStage.id].label} <ArrowRight size={13} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>

        <GuideStageOverview stage={stage} prevStage={prevStage} data={data} index={index} />

        {prevStage && upgradePlan && (
          <GuideUpgradeSummary
            prevStage={prevStage}
            stage={stage}
            plan={upgradePlan}
            onUseTarget={() => setPickerOpen('target')}
          />
        )}

        <GuideLoadout build={stage.build} index={index} />
        <GuideTeamSummary build={stage.build} data={data} index={index} commentary={effectiveCommentary} />
        <GuideCommentaryGrid guide={guide} stage={stage} />
        <GuideEvidencePanel guide={guide} />
        <GuideAcquisitionDetails guide={guide} stage={stage} data={data} index={index} />

        <nav className="guide-stage-foot" aria-label="Stage navigation">
          {prevStage ? (
            <Link to={guidePath(guide, prevStage.id)} className="btn btn-sm">
              <ArrowLeft size={13} aria-hidden="true" /> Previous: {ATLAS_STAGE_META[prevStage.id].label}
            </Link>
          ) : <span />}
          {nextStage ? (
            <Link to={guidePath(guide, nextStage.id)} className="btn btn-sm">
              Next: {ATLAS_STAGE_META[nextStage.id].label} <ArrowRight size={13} aria-hidden="true" />
            </Link>
          ) : <span />}
        </nav>
        <p className="guide-foot-note">
          Atlas build guide · revision {guide.revision} · snapshot {guide.evidence.dataVersion || data.meta.snapshot} · stage snapshots saved to Saved builds stay on this device.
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
