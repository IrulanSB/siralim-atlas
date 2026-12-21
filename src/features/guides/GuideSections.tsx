import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, Check, ChevronRight } from 'lucide-react';
import type { AppData, AtlasGuideRecord, AtlasGuideStage, AtlasGuideStageId, DataIndexes } from '../../lib/types';
import {
  ATLAS_COMMENTARY_FIELDS, ATLAS_COMMENTARY_LABELS, ATLAS_STAGE_META, STAGE_ENVELOPES,
  evidenceLabel, stageEnvelopeSummary, stageEnvelopeViolations,
} from '../../lib/atlasGuides';
import { buildAcquisitionGuide } from '../../lib/guide';
import { formatNumber } from '../../lib/format';
import type { UpgradePlan } from '../../lib/progression';
import { actionWarningLabels, groupUpgradeActions, upgradeCostChips } from '../upgrade/upgradeModel';
import { guidePath, guideStageSteps } from './guideModel';

function CostChips({ cost }: { cost: Parameters<typeof upgradeCostChips>[0] }) {
  const chips = upgradeCostChips(cost);
  if (chips.length === 0) return null;
  return (
    <span className="guide-cost-chips">
      {chips.map((chip) => (
        <span className="guide-cost-chip" key={chip.key} title={chip.label}>
          <strong>{chip.text}</strong> {chip.label}
        </span>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Stage stepper
// ---------------------------------------------------------------------------
export function GuideStageStepper({
  guide,
  activeStageId,
}: {
  guide: AtlasGuideRecord;
  activeStageId: AtlasGuideStageId | null;
}) {
  const steps = guideStageSteps(guide, activeStageId);
  return (
    <div className="guide-stepper-bar">
      <div className="page-wrap">
        <nav className="guide-stepper" aria-label="Guide stages">
          {steps.map((step) => {
            const content = (
              <>
                <span className="guide-step-status" aria-hidden="true">
                  {step.status === 'completed' ? <Check size={11} /> : step.status === 'active' ? <span className="guide-step-dot" /> : null}
                </span>
                <span className="guide-step-copy">
                  <span className="guide-step-label">{step.meta.label}</span>
                  <span className="guide-step-band">{step.meta.band}</span>
                </span>
                <span className="sr-only">
                  {step.status === 'completed' ? ' (completed)' : step.status === 'active' ? ' (current stage)' : step.status === 'unavailable' ? ' (not in this guide)' : ''}
                </span>
              </>
            );
            return step.present && step.stage ? (
              <Link
                key={step.id}
                to={guidePath(guide, step.id)}
                className={`guide-step is-${step.status}`}
                aria-current={step.status === 'active' ? 'step' : undefined}
                data-stage-id={step.id}
                title={`${step.meta.stageLabel} — ${step.status === 'completed' ? 'completed stage' : step.status === 'active' ? 'current stage' : 'view stage'}`}
              >
                {content}
              </Link>
            ) : (
              <span
                key={step.id}
                className="guide-step is-unavailable"
                aria-disabled="true"
                data-stage-id={step.id}
                title={`${step.meta.label} is not part of this guide`}
              >
                {content}
              </span>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stage overview
// ---------------------------------------------------------------------------
export function GuideStageOverview({
  stage,
  prevStage,
  data,
  index,
}: {
  stage: AtlasGuideStage;
  prevStage: AtlasGuideStage | null;
  data: AppData;
  index: DataIndexes;
}) {
  const meta = ATLAS_STAGE_META[stage.id];
  const violations = stageEnvelopeViolations(stage.build, stage.id, data, index);
  const changes = (stage.changes ?? []).filter((c) => typeof c === 'string' && c.trim().length > 0);
  const tips = (stage.tips ?? []).filter((t) => typeof t === 'string' && t.trim().length > 0);
  const priorities = (stage.upgradePriority ?? []).filter((p) => typeof p === 'string' && p.trim().length > 0);
  const goals = (stage.goals ?? []).filter((g) => typeof g === 'string' && g.trim().length > 0);
  const env = STAGE_ENVELOPES[stage.id];
  return (
    <section className="guide-section guide-overview" aria-label="Stage overview">
      <div className="guide-overview-top">
        <span className="guide-kicker">{meta.stageLabel}</span>
        <span className="guide-rd-pill">RD target {stage.rdTarget}</span>
        <span className="guide-env-pill">
          Artifacts ≤ T{env.maxArtifactTier}{env.allowExtraUpgrade ? '+' : ''} · Gems ≤ T{env.maxGemTier}
        </span>
      </div>
      <h2 className="guide-stage-headline">{stage.headline}</h2>
      <p className="guide-stage-summary">{stage.summary}</p>

      <div className="guide-overview-grid">
        {goals.length > 0 && (
          <div className="guide-overview-block guide-goals-block">
            <h3>Goals</h3>
            <ul className="guide-bullets">
              {goals.map((goal, i) => <li key={i}>{goal}</li>)}
            </ul>
          </div>
        )}
        {changes.length > 0 && (
          <div className="guide-overview-block">
            <h3>Changes from {prevStage ? ATLAS_STAGE_META[prevStage.id].label : 'previous stage'}</h3>
            <ul className="guide-bullets">
              {changes.map((change, i) => <li key={i}>{change}</li>)}
            </ul>
          </div>
        )}
        {tips.length > 0 && (
          <div className="guide-overview-block">
            <h3>Tips</h3>
            <ul className="guide-bullets">
              {tips.map((tip, i) => <li key={i}>{tip}</li>)}
            </ul>
          </div>
        )}
        {priorities.length > 0 && (
          <div className="guide-overview-block">
            <h3>Upgrade priorities</h3>
            <ol className="guide-bullets guide-bullets-ordered">
              {priorities.map((item, i) => <li key={i}>{item}</li>)}
            </ol>
          </div>
        )}
      </div>

      <div className="guide-envelope" role="note">
        <strong>Planning envelope (advisory):</strong> {stageEnvelopeSummary(stage.id)}
      </div>
      {violations.length > 0 && (
        <div className="guide-envelope-warn" role="note">
          <div className="guide-envelope-warn-head">
            <AlertTriangle size={14} aria-hidden="true" />
            <strong>Planning-envelope notice (advisory, not a legality error)</strong>
          </div>
          <ul className="guide-bullets">
            {violations.map((v, i) => <li key={i}>{v}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Upgrade from previous stage preview
// ---------------------------------------------------------------------------
export function GuideUpgradeSummary({
  prevStage,
  stage,
  plan,
  onUseTarget,
}: {
  prevStage: AtlasGuideStage;
  stage: AtlasGuideStage;
  plan: UpgradePlan;
  onUseTarget: () => void;
}) {
  const groups = groupUpgradeActions(plan.actions);
  const prevLabel = ATLAS_STAGE_META[prevStage.id].label;
  const nextLabel = ATLAS_STAGE_META[stage.id].label;
  return (
    <section className="guide-section guide-upgrade-preview" aria-label="Upgrade from previous stage">
      <div className="guide-section-head">
        <h2>Upgrade from {prevLabel} → {nextLabel}</h2>
        <span className="guide-section-meta">
          {plan.actions.length} action{plan.actions.length === 1 ? '' : 's'}
          {plan.summary.destructiveCount > 0 ? ` · ${plan.summary.destructiveCount} destructive` : ''}
          {plan.summary.downgradeCount > 0 ? ` · ${plan.summary.downgradeCount} downgrade` : ''}
        </span>
      </div>
      {plan.actions.length === 0 ? (
        <p className="guide-muted">No loadout changes from the {prevLabel} snapshot.</p>
      ) : (
        <>
          <div className="guide-upgrade-top">
            <CostChips cost={plan.summary.cost} />
            {plan.summary.requiresConfirmation && (
              <span className="guide-warn-pill">
                <AlertTriangle size={12} aria-hidden="true" /> {plan.summary.destructiveCount} destructive · {plan.summary.downgradeCount} downgrade
              </span>
            )}
            <button type="button" className="btn btn-sm btn-gold guide-use-target-btn" onClick={onUseTarget}>
              <ArrowUpRight size={13} aria-hidden="true" /> Use this stage as upgrade target
            </button>
          </div>
          {plan.summary.cost.unmodeled.length > 0 && (
            <p className="guide-unmodeled">
              <strong>Not priced by the model:</strong> {plan.summary.cost.unmodeled.join(' ')}
            </p>
          )}
          <div className="guide-upgrade-groups">
            {groups.map((group) => (
              <div className="guide-upgrade-group" key={group.category}>
                <h3>
                  {group.label} <span>{group.actions.length}</span>
                </h3>
                <ul className="guide-upgrade-list">
                  {group.actions.map((action) => {
                    const warnings = actionWarningLabels(action);
                    return (
                      <li className="guide-upgrade-action" key={action.id} data-action-id={action.id}>
                        <div className="guide-upgrade-action-main">
                          <strong>{action.title}</strong>
                          <span>{action.detail}</span>
                        </div>
                        <div className="guide-upgrade-action-meta">
                          <CostChips cost={action.cost} />
                          {warnings.map((w) => (
                            <span className="guide-action-warn" key={w}>{w}</span>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Commentary + evidence
// ---------------------------------------------------------------------------
export function GuideCommentaryGrid({
  guide,
  stage,
}: {
  guide: AtlasGuideRecord;
  stage: AtlasGuideStage;
}) {
  const rows = ATLAS_COMMENTARY_FIELDS.map((key) => {
    const stageRaw = stage.commentary && typeof stage.commentary[key] === 'string' ? stage.commentary[key] : '';
    const stageValue = (stageRaw ?? '').trim();
    const guideValue = typeof guide.commentary?.[key] === 'string' ? guide.commentary[key].trim() : '';
    const text = stageValue || guideValue;
    return {
      key,
      label: ATLAS_COMMENTARY_LABELS[key],
      text,
      stageOverride: stageValue.length > 0,
    };
  }).filter((r) => r.text.length > 0);

  return (
    <section className="guide-section guide-commentary" aria-label="How to play and commentary">
      <div className="guide-section-head">
        <h2>How to play &amp; commentary</h2>
        <span className="guide-section-meta">
          {rows.length} note{rows.length === 1 ? '' : 's'}
          {rows.some((r) => r.stageOverride) ? ` · ${rows.filter((r) => r.stageOverride).length} stage override${rows.filter((r) => r.stageOverride).length === 1 ? '' : 's'}` : ''}
        </span>
      </div>
      <div className="guide-overview-copy">
        <div className="guide-block-label">Guide overview</div>
        <p>{guide.overview}</p>
      </div>
      {rows.length > 0 && (
        <div className="guide-commentary-grid">
          {rows.map((row) => (
            <article className="guide-commentary-row" key={row.key}>
              <header>
                <h3>{row.label}</h3>
                {row.stageOverride && <span className="guide-chip guide-stage-chip" title="Stage-specific commentary overrides the guide note">Stage note</span>}
              </header>
              <p>{row.text}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function compactList(values: string[] | undefined): string[] {
  return Array.isArray(values) ? values.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : [];
}

export function GuideEvidencePanel({ guide }: { guide: AtlasGuideRecord }) {
  const ev = guide.evidence;
  const gaps = compactList(ev.knownModelGaps);
  const scenarios = compactList(ev.scenarioIds);
  const opt = ev.optimizer;
  const sim = ev.sim;
  const cleared = compactList(sim?.clearedScenarios);
  const failed = compactList(sim?.failedScenarios);
  const simNotes = compactList(sim?.notes);
  const optObjectives = compactList(opt?.objectives);
  const optNotes = compactList(opt?.notes);
  const hasOptimizer = !!opt && (
    typeof opt.dummyDamage === 'number' || typeof opt.enemySurvivabilityPct === 'number' || typeof opt.coveragePct === 'number'
    || optObjectives.length > 0 || optNotes.length > 0
  );
  const hasSim = !!sim && (
    typeof sim.horizonTurns === 'number' || cleared.length > 0 || failed.length > 0 || simNotes.length > 0
  );

  return (
    <section className="guide-section guide-evidence" id="guide-evidence" aria-label="Evidence and known gaps">
      <div className="guide-section-head">
        <h2>Evidence &amp; known model gaps</h2>
        <span className="guide-section-meta">{evidenceLabel(ev)}</span>
      </div>
      <div className="guide-evidence-top">
        <span className="guide-evidence-pill">{evidenceLabel(ev)}</span>
        <span className="guide-chip">Snapshot {ev.dataVersion || 'not stated'}</span>
        <span className="guide-chip">Revision {guide.revision}</span>
        {ev.rd != null && <span className="guide-chip">Evidence RD {ev.rd}</span>}
        <span className="guide-chip">Curated by {guide.curator}</span>
      </div>
      <p className="guide-evidence-summary">{ev.summary}</p>

      {scenarios.length > 0 && (
        <div className="guide-evidence-block">
          <div className="guide-block-label">Scenario IDs</div>
          <div className="guide-chip-row">{scenarios.map((id) => <span className="guide-chip" key={id}>{id}</span>)}</div>
        </div>
      )}

      {gaps.length > 0 && (
        <div className="guide-evidence-block guide-gaps">
          <div className="guide-block-label">Known model gaps ({gaps.length})</div>
          <ul className="guide-bullets">
            {gaps.map((gap, i) => <li key={i}>{gap}</li>)}
          </ul>
        </div>
      )}

      {hasOptimizer && opt && (
        <div className="guide-evidence-block">
          <div className="guide-block-label">Optimizer metrics &amp; caveats</div>
          <div className="guide-chip-row">
            {typeof opt.dummyDamage === 'number' && <span className="guide-cost-chip"><strong>{formatNumber(opt.dummyDamage)}</strong> dummy damage</span>}
            {typeof opt.enemySurvivabilityPct === 'number' && <span className="guide-cost-chip"><strong>{opt.enemySurvivabilityPct}%</strong> enemy survivability</span>}
            {typeof opt.coveragePct === 'number' && <span className="guide-cost-chip"><strong>{opt.coveragePct}%</strong> coverage</span>}
          </div>
          {optObjectives.length > 0 && (
            <p className="guide-evidence-line"><strong>Objectives:</strong> {optObjectives.join(' · ')}</p>
          )}
          {optNotes.length > 0 && (
            <ul className="guide-bullets">
              {optNotes.map((note, i) => <li key={i}>{note}</li>)}
            </ul>
          )}
        </div>
      )}

      {hasSim && sim && (
        <div className="guide-evidence-block">
          <div className="guide-block-label">Simulator coverage &amp; notes</div>
          <div className="guide-chip-row">
            {typeof sim.horizonTurns === 'number' && <span className="guide-chip">Horizon {sim.horizonTurns} turns</span>}
            {cleared.length > 0 && <span className="guide-chip">Cleared {cleared.length}</span>}
            {failed.length > 0 && <span className="guide-chip">Failed {failed.length}</span>}
          </div>
          {cleared.length > 0 && (
            <p className="guide-evidence-line"><strong>Cleared scenarios:</strong> {cleared.join(', ')}</p>
          )}
          {failed.length > 0 && (
            <p className="guide-evidence-line"><strong>Failed scenarios:</strong> {failed.join(', ')}</p>
          )}
          {simNotes.length > 0 && (
            <ul className="guide-bullets">
              {simNotes.map((note, i) => <li key={i}>{note}</li>)}
            </ul>
          )}
        </div>
      )}
      <p className="guide-evidence-caveat">
        Evidence is reported by the guide curator for snapshot {ev.dataVersion || 'not stated'} and reflects modeled coverage, not a guarantee of in-game performance.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Acquisition route & shopping (collapsible compact details)
// ---------------------------------------------------------------------------
export function GuideAcquisitionDetails({
  guide,
  stage,
  data,
  index,
}: {
  guide: AtlasGuideRecord;
  stage: AtlasGuideStage;
  data: AppData;
  index: DataIndexes;
}) {
  const acquisition = useMemo(
    () => buildAcquisitionGuide(stage.build, data, index, { atlas: { guide, stage } }),
    [guide, stage, data, index],
  );
  const stepCount = acquisition.phases.reduce((sum, phase) => sum + phase.steps.length, 0);
  const shopCount = acquisition.shopping.reduce((sum, group) => sum + group.items.length, 0);
  const totals = acquisition.totals;
  const totalChips: { key: string; label: string; value: string }[] = [
    { key: 'creatures', label: 'Creatures', value: formatNumber(totals.creatures) },
    { key: 'fusions', label: 'Fusions', value: formatNumber(totals.fusions) },
    { key: 'brimstone', label: 'Brimstone', value: formatNumber(totals.brimstone) },
    { key: 'piety', label: 'Piety', value: formatNumber(totals.piety) },
    { key: 'perks', label: 'Perk points', value: formatNumber(totals.perkPoints) },
    { key: 'cards', label: 'Cards', value: formatNumber(totals.cards) },
    { key: 'relics', label: 'Relics', value: formatNumber(totals.relics) },
    { key: 'anointments', label: 'Anointments', value: formatNumber(totals.anointments) },
    { key: 'guilds', label: 'Guild targets', value: formatNumber(totals.guildTargets) },
  ];
  const visibleChips = totalChips.filter((c) => c.value !== '0');
  return (
    <section className="guide-section guide-acquisition" aria-label="Acquisition route and shopping">
      <div className="guide-section-head">
        <h2>Acquisition route &amp; shopping</h2>
        <span className="guide-section-meta">{acquisition.phases.length} phases · {stepCount} steps · {shopCount} shopping items</span>
      </div>
      {visibleChips.length > 0 && (
        <div className="guide-chip-row guide-acq-totals">
          {visibleChips.map((chip) => (
            <span className="guide-cost-chip" key={chip.key}><strong>{chip.value}</strong> {chip.label}</span>
          ))}
        </div>
      )}
      {acquisition.empty ? (
        <p className="guide-muted">No acquisition steps were derived for this stage snapshot.</p>
      ) : (
        <details className="guide-acq-details">
          <summary>
            <ChevronRight size={14} aria-hidden="true" className="guide-acq-chev" />
            <span>Acquisition route &amp; shopping details</span>
            <span className="guide-acq-summary-meta">{acquisition.phases.length} phases · {stepCount} steps · {shopCount} items</span>
          </summary>
          <div className="guide-acq-body">
            {acquisition.phases.map((phase) => (
              <section className="guide-acq-phase" key={phase.meta.id}>
                <h3>
                  <span className="guide-phase-band">{phase.meta.band}</span> {phase.meta.title}
                  <span className="guide-phase-count">{phase.steps.length} step{phase.steps.length === 1 ? '' : 's'}</span>
                </h3>
                <ol className="guide-acq-steps">
                  {phase.steps.map((step) => (
                    <li key={step.id}>
                      <strong>{step.title}</strong>
                      <span className="guide-acq-step-meta">
                        {step.where && <span>{step.where}</span>}
                        {step.cost && <span className="guide-cost-chip">{step.cost}</span>}
                        {step.gate && <span className="guide-chip">{step.gate}</span>}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
            {acquisition.shopping.length > 0 && (
              <section className="guide-acq-shop">
                <h3>Shopping list</h3>
                <div className="guide-acq-shop-grid">
                  {acquisition.shopping.map((group) => (
                    <div className="guide-acq-shop-group" key={group.category}>
                      <h4>{group.category} <span>{group.items.length}</span></h4>
                      <ul>
                        {group.items.map((item) => (
                          <li key={item.id}>
                            <strong>{item.name}</strong> <span className="guide-chip">{item.qty}</span>
                            <span className="guide-acq-shop-meta">
                              {item.where}{item.cost ? ` · ${item.cost}` : ''}{item.note ? ` · ${item.note}` : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </details>
      )}
    </section>
  );
}
