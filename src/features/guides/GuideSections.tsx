import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowUpRight, BookOpen, Check, ChevronRight, Info, Layers, RefreshCw, Scale, Sparkles, Target, X, Zap,
} from 'lucide-react';
import type { AppData, AtlasGuideRecord, AtlasGuideStage, AtlasGuideStageId, DataIndexes } from '../../lib/types';
import {
  ATLAS_COMMENTARY_FIELDS, ATLAS_COMMENTARY_LABELS, ATLAS_STAGE_META,
  evidenceLabel, stageEnvelopeSummary, stageEnvelopeViolations,
} from '../../lib/atlasGuides';
import { buildAcquisitionGuide } from '../../lib/guide';
import { formatNumber } from '../../lib/format';
import type { UpgradePlan } from '../../lib/progression';
import { Accordion, Chip } from '../../components/obsidian';
import { actionWarningLabels, groupUpgradeActions, upgradeCostChips, type UpgradeActionGroup } from '../upgrade/upgradeModel';
import { guidePath, guideStageSteps, stageEnvelopePills, stageShortLabel } from './guideModel';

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
// Stage stepper — sticky 5-stage bar (Early / Mid / Late / Gate / Endgame)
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
            const shortLabel = stageShortLabel(step.id);
            const content = (
              <>
                <span className="guide-step-top">
                  <span className="guide-step-status" aria-hidden="true">
                    {step.status === 'completed'
                      ? <Check size={11} />
                      : step.status === 'active'
                        ? <span className="guide-step-dot" />
                        : <span className="guide-step-idle" />}
                  </span>
                  <span className="guide-step-label">{shortLabel}</span>
                </span>
                <span className="guide-step-band">{step.meta.band}</span>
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
                title={`${step.meta.stageLabel} — ${step.status === 'completed' ? 'completed stage' : step.status === 'active' ? 'current stage' : 'view stage'} · RD target ${step.stage.rdTarget}`}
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
// Stage plan — headline, summary, envelope pills, Goals / Key changes, Tips
// ---------------------------------------------------------------------------
function BulletList({
  items, ordered = false, diamond = false, className = '',
}: {
  items: string[];
  ordered?: boolean;
  diamond?: boolean;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const overflow = items.length > 3;
  const visible = expanded || !overflow ? items : items.slice(0, 3);
  return (
    <>
      <ul className={`guide-bullets${ordered ? ' guide-bullets-ordered' : ''}${diamond ? ' is-diamond' : ''} ${className}`.trim()}>
        {visible.map((item, i) => <li key={i}>{item}</li>)}
      </ul>
      {overflow && (
        <button
          type="button"
          className="link-btn g-showmore"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}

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
  const pills = stageEnvelopePills(stage.id);
  const prevLabel = prevStage ? ATLAS_STAGE_META[prevStage.id].label : null;
  return (
    <section className="guide-section guide-overview obs-panel" aria-label="Stage overview">
      <div className="guide-plan-head">
        <span className="guide-kicker">{meta.stageLabel}</span>
        <span className="guide-rd-pill">target RD {stage.rdTarget}</span>
      </div>
      <h2 className="guide-stage-headline">{stage.headline}</h2>
      <p className="guide-stage-summary">{stage.summary}</p>

      <div className="g-envelopes" aria-label="Stage planning envelope">
        {pills.map((pill) => {
          if (pill.kind === 'flag') {
            return (
              <span key={pill.key} className={`g-env${pill.on ? ' is-on' : ' is-off'}`}>
                {pill.on ? <Check size={11} aria-hidden="true" /> : <X size={10} aria-hidden="true" />}
                {pill.on ? pill.label : `No ${pill.label}`}
              </span>
            );
          }
          if (pill.value === 'None') {
            return (
              <span key={pill.key} className="g-env is-off">
                <X size={10} aria-hidden="true" /> No {pill.label}
              </span>
            );
          }
          return (
            <span key={pill.key} className="g-env">
              <span>{pill.label}</span>{' '}
              <b>{pill.value}</b>
            </span>
          );
        })}
      </div>

      <div className="guide-overview-grid">
        {goals.length > 0 && (
          <div className="guide-overview-block guide-goals-block">
            <h3 className="g-mini-h"><Target size={12} aria-hidden="true" /> Goals</h3>
            <BulletList items={goals} />
          </div>
        )}
        {changes.length > 0 && (
          <div className="guide-overview-block">
            <h3 className="g-mini-h">
              <RefreshCw size={12} aria-hidden="true" /> Key changes
              {prevLabel && <span className="g-mini-note">from {prevLabel}</span>}
            </h3>
            <BulletList items={changes} diamond />
          </div>
        )}
      </div>

      {(tips.length > 0 || priorities.length > 0) && (
        <div className="g-plan-accs">
          {tips.length > 0 && (
            <Accordion
              className="g-plan-acc g-tips-acc"
              title={<span className="g-acc-title"><Sparkles size={13} aria-hidden="true" /> Tips</span>}
              meta={<span className="g-count-pill">{tips.length}</span>}
            >
              <ul className="guide-bullets guide-tips-list">
                {tips.map((tip, i) => <li key={i}>{tip}</li>)}
              </ul>
            </Accordion>
          )}
          {priorities.length > 0 && (
            <Accordion
              className="g-plan-acc g-priorities-acc"
              title={<span className="g-acc-title"><Target size={13} aria-hidden="true" /> Upgrade priorities</span>}
              meta={<span className="g-count-pill">{priorities.length}</span>}
            >
              <ul className="guide-bullets guide-bullets-ordered">
                {priorities.map((item, i) => <li key={i}>{item}</li>)}
              </ul>
            </Accordion>
          )}
        </div>
      )}

      <div className="guide-envelope" role="note" title={stageEnvelopeSummary(stage.id)}>
        <Info size={12} aria-hidden="true" />
        <span><strong>Planning envelope</strong> · advisory planning caps, not a game restriction.</span>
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
// Upgrade from previous stage — collapsed summary bar with animated preview
// ---------------------------------------------------------------------------
function groupPreviewValue(group: UpgradeActionGroup): string {
  const sum = (key: 'brimstone' | 'piety' | 'perkPoints' | 'cardCopies' | 'guildRanks' | 'netherRarity') => (
    group.actions.reduce((total, action) => total + Math.max(0, action.cost[key] ?? 0), 0)
  );
  const perkPoints = sum('perkPoints');
  if (group.category === 'perk' && perkPoints > 0) return `+${formatNumber(perkPoints)} points`;
  const brimstone = sum('brimstone');
  if (brimstone > 0) return `${formatNumber(brimstone)} Brimstone`;
  const piety = sum('piety');
  if (piety > 0) return `${formatNumber(piety)} Piety`;
  if (group.actions.length === 1) return group.actions[0].title;
  return `${group.actions.length} changes`;
}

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
  const actionChips = upgradeCostChips(plan.summary.cost);
  const unmodeled = plan.summary.cost.unmodeled ?? [];
  const previewItems = groups.map((group) => ({
    key: group.category,
    label: group.label,
    value: groupPreviewValue(group),
    tip: group.actions.map((action) => action.title).join(' · '),
  }));
  return (
    <Accordion
      className="guide-section guide-upgrade-preview g-upg-strip"
      headClassName="g-upg-head"
      title={(
        <span className="g-upg-main">
          <span className="g-upg-ic" aria-hidden="true"><Zap size={15} /></span>
          <span className="g-upg-copy">
            <span className="g-upg-title">Upgrade from {prevLabel}</span>
            <span className="g-upg-chips">
              <Chip className="g-chip"><strong>{plan.actions.length}</strong> action{plan.actions.length === 1 ? '' : 's'}</Chip>
              {plan.summary.destructiveCount > 0 && (
                <Chip tone="ember" className="g-chip"><strong>{plan.summary.destructiveCount}</strong> destructive</Chip>
              )}
              {plan.summary.downgradeCount > 0 && (
                <Chip tone="ember" className="g-chip"><strong>{plan.summary.downgradeCount}</strong> downgrade</Chip>
              )}
              {actionChips.map((chip) => (
                <Chip className="g-chip" key={chip.key} title={chip.label}>
                  <strong>{chip.text}</strong> {chip.label}
                </Chip>
              ))}
            </span>
          </span>
        </span>
      )}
    >
      <div className="g-upg-body">
        {plan.actions.length === 0 ? (
          <p className="guide-muted">No loadout changes from the {prevLabel} snapshot.</p>
        ) : (
          <>
            <div className="g-upg-top">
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
            {unmodeled.length > 0 && (
              <p className="guide-unmodeled">
                <strong>Not priced by the model:</strong> {unmodeled.join(' ')}
              </p>
            )}
            <div className="g-pv-grid">
              {previewItems.map((item) => (
                <div className="g-pv" key={item.key} title={item.tip}>
                  <span className="g-pv-k">{item.label}</span>
                  <span className="g-pv-v">{item.value}</span>
                </div>
              ))}
            </div>
            <Accordion
              className="g-upg-actions-acc"
              title={`All ${plan.actions.length} action${plan.actions.length === 1 ? '' : 's'}`}
              meta={<span className="g-count-pill">{groups.length} group{groups.length === 1 ? '' : 's'}</span>}
            >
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
            </Accordion>
          </>
        )}
      </div>
    </Accordion>
  );
}

// ---------------------------------------------------------------------------
// How to play & commentary (collapsed accordion)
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
    <section className="guide-section-long guide-commentary" aria-label="How to play and commentary">
      <Accordion
        className="g-long-acc"
        headClassName="g-long-head"
        title={(
          <span className="g-long-main">
            <span className="g-long-ic" aria-hidden="true"><BookOpen size={15} /></span>
            <span className="g-long-copy">
              <span className="g-long-title">How to play &amp; commentary</span>
              <span className="g-long-chips">
                <Chip tone="gold" className="g-chip">{rows.length} topic{rows.length === 1 ? '' : 's'}</Chip>
                {rows.map((row) => <Chip className="g-chip" key={row.key}>{row.label}</Chip>)}
              </span>
            </span>
          </span>
        )}
      >
        <div className="g-long-body">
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
        </div>
      </Accordion>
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
  const verificationLabel = ev.verification === 'in-game' ? 'In-game' : ev.verification === 'mixed' ? 'Mixed' : 'Simulated';
  const supportLabel = ev.engineSupport
    ? ({
      strong: 'Strong engine support',
      moderate: 'Moderate engine support',
      partial: 'Partial engine support',
      'design-first': 'Design-first',
    } as const)[ev.engineSupport]
    : null;
  const totalScenarios = cleared.length + failed.length;

  return (
    <section className="guide-section-long guide-evidence" id="guide-evidence" aria-label="Evidence and known gaps">
      <Accordion
        className="g-long-acc"
        headClassName="g-long-head"
        title={(
          <span className="g-long-main">
            <span className="g-long-ic" aria-hidden="true"><Scale size={15} /></span>
            <span className="g-long-copy">
              <span className="g-long-title">Evidence &amp; known gaps</span>
              <span className="g-long-chips">
                <Chip tone={ev.verification === 'simulated' ? 'success' : 'info'} className="g-chip">{verificationLabel}</Chip>
                {supportLabel && <Chip tone={ev.engineSupport === 'partial' || ev.engineSupport === 'design-first' ? 'ember' : undefined} className="g-chip">{supportLabel}</Chip>}
                {totalScenarios > 0 && (
                  <Chip className="g-chip">{cleared.length}/{totalScenarios} scenarios cleared</Chip>
                )}
                <Chip className="g-chip">{gaps.length} known gap{gaps.length === 1 ? '' : 's'}</Chip>
              </span>
            </span>
          </span>
        )}
      >
        <div className="g-long-body">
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
              <div className="g-ev-stats">
                {typeof opt.dummyDamage === 'number' && (
                  <div className="g-ev-stat"><span>Dummy damage · 5 turns</span><strong>{formatNumber(opt.dummyDamage)}</strong></div>
                )}
                {typeof opt.enemySurvivabilityPct === 'number' && (
                  <div className="g-ev-stat"><span>Enemy survivability</span><strong>{opt.enemySurvivabilityPct}%</strong></div>
                )}
                {typeof opt.coveragePct === 'number' && (
                  <div className="g-ev-stat"><span>Clause coverage</span><strong>{opt.coveragePct}%</strong></div>
                )}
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
        </div>
      </Accordion>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Acquisition route & shopping (collapsed accordion)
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
  const totalChips: { key: string; label: string; value: string; unit: string }[] = [
    { key: 'creatures', label: 'Creatures', value: formatNumber(totals.creatures), unit: 'unique' },
    { key: 'fusions', label: 'Fusions', value: formatNumber(totals.fusions), unit: 'fusions' },
    { key: 'brimstone', label: 'Brimstone', value: formatNumber(totals.brimstone), unit: 'Brimstone' },
    { key: 'piety', label: 'Piety', value: formatNumber(totals.piety), unit: 'Piety' },
    { key: 'perks', label: 'Perks', value: formatNumber(totals.perkPoints), unit: 'perk pts' },
    { key: 'cards', label: 'Cards', value: formatNumber(totals.cards), unit: 'card copies' },
    { key: 'relics', label: 'Relics', value: formatNumber(totals.relics), unit: 'relics' },
    { key: 'anointments', label: 'Anointments', value: formatNumber(totals.anointments), unit: 'anointments' },
    { key: 'guilds', label: 'Guild', value: formatNumber(totals.guildTargets), unit: 'guild ranks' },
  ];
  const visibleChips = totalChips.filter((c) => c.value !== '0');
  const headerPriority = ['brimstone', 'piety', 'perks', 'cards', 'guilds'];
  const headerChips = headerPriority
    .map((key) => visibleChips.find((c) => c.key === key))
    .filter((c): c is (typeof visibleChips)[number] => !!c);
  const headerVisible = headerChips.length > 0 ? headerChips : visibleChips.slice(0, 4);

  return (
    <section className="guide-section-long guide-acquisition" aria-label="Acquisition route and shopping">
      <Accordion
        className="g-long-acc"
        headClassName="g-long-head"
        title={(
          <span className="g-long-main">
            <span className="g-long-ic" aria-hidden="true"><Layers size={15} /></span>
            <span className="g-long-copy">
              <span className="g-long-title">Acquisition route &amp; shopping</span>
              <span className="g-long-chips">
                {headerVisible.map((chip) => (
                  <Chip tone={chip.key === 'brimstone' || chip.key === 'piety' ? 'gold' : undefined} className="g-chip" key={chip.key}>
                    <strong>{chip.value}</strong> {chip.unit}
                  </Chip>
                ))}
                <Chip className="g-chip">{acquisition.phases.length} phases · {stepCount} steps · {shopCount} items</Chip>
              </span>
            </span>
          </span>
        )}
      >
        <div className="g-long-body">
          {visibleChips.length > 0 && (
            <div className="guide-acq-totals g-aq-totals">
              {totalChips.map((chip) => (
                <div className={`g-aq-t${chip.value === '0' ? ' is-zero' : ''}`} key={chip.key}>
                  <span className="g-aq-k">{chip.label}</span>
                  <strong className="g-aq-v">{chip.value}</strong>
                  <span className="g-aq-u">{chip.label === 'Guild' ? 'guild ranks' : chip.unit}</span>
                </div>
              ))}
            </div>
          )}
          {acquisition.empty ? (
            <p className="guide-muted">No acquisition steps were derived for this stage snapshot.</p>
          ) : (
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
          )}
        </div>
      </Accordion>
    </section>
  );
}
