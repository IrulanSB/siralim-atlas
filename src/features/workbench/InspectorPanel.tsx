import React from 'react';
import {
  AlertTriangle, ArrowRight, BookOpen, CheckCircle2, Dna, Gem, Info, Search, Sparkles, X, XCircle,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, Trait, ValidationIssue } from '../../lib/types';
import { gemSlotLimit } from '../../lib/gems';
import type { AdvicePickerTarget } from '../../lib/advisor';
import { effectiveBaseStats, effectiveCreatureClass, traitRefsForSlot } from '../../lib/build';
import type { EffectiveBaseStats } from '../../lib/build';
import { CreatureSprite } from '../../components/ui';
import { Chip, TraitBlock } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { InfoTip } from '../../components/InfoTip';
import { GlossaryText } from './glossary';
import type { UseAdvisorReportResult } from './AdvisorPanel';
import { AdvisorPanelView } from './AdvisorPanel';
import { ChecksBody, SourcesBody } from './SourcesAside';
import type { IssueQuickAction } from './SourcesAside';
import { buildSlotSourceEntries, traitFocus } from './sources';
import type { TraitSlotRef } from './workbenchHelpers';
import type { AsideTab, PickerRequest, SourceFocus, TraitSlotKind } from './types';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface InspectorPanelProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  activeSlot: number;
  activeTrait: TraitSlotKind;
  hoverTrait: { slotIndex: number; kind: TraitSlotKind } | null;
  tab: AsideTab;
  onTabChange: (tab: AsideTab) => void;
  onSelectTrait: (kind: TraitSlotKind) => void;
  onOpenPicker: (req: PickerRequest) => void;
  /** Touch/keyboard-accessible alternative to trait drag & drop: swap the active trait slot with another slot's same trait slot. */
  onSwapTrait?: (from: TraitSlotRef, to: TraitSlotRef) => void;
  /** Valid destination slots/kinds for the active trait (from the shared validation-driven helper). */
  swapDestinations?: (from: TraitSlotRef) => TraitSlotRef[];
  /** Navigate to Team → Gear with this slot selected. */
  onOpenGear: (slotIndex: number) => void;
  issues: ValidationIssue[];
  slotIssues: ValidationIssue[];
  onGoToIssue: (issue: ValidationIssue) => void;
  issueQuickActions?: (issue: ValidationIssue) => IssueQuickAction[];
  onIssueQuickAction?: (issue: ValidationIssue, actionId: string) => void;
  issueGoLabel?: (issue: ValidationIssue) => string;
  sourceFocus: SourceFocus | null;
  onClearFocus: () => void;
  onOpenSources: (focus: SourceFocus) => void;
  advisorCount: number;
  advisorHook: UseAdvisorReportResult;
  onAdvisorApplyBuild: (nextBuild: Build, message: string) => void;
  onGoToSlot: (slotIndex: number, anchor?: string) => void;
  onGoToTeam: (section?: string) => void;
  onOpenAdvisorPicker: (target: AdvicePickerTarget) => void;
  onOpenCoverage: () => void;
  onOpenOptimizer: () => void;
  onOpenNumbers: () => void;
  onUndo: () => void;
  onChooseSpec?: () => void;
  hasSpec: boolean;
}

interface ActiveTraitInfo {
  kind: TraitSlotKind;
  slotIndex: number;
  hasTrait: boolean;
  name: string;
  trait: Trait | null;
  material: string;
  claims: Trait['acquisition'];
  doesNotStack: boolean;
  kicker: string;
  subline: string;
  missingText: string;
  promptTitle: string;
  promptLine: string;
  pickerReq: PickerRequest;
  pickerCta: string;
  focus: SourceFocus;
}

function resolveTraitInfo(
  slot: PartySlot, slotIndex: number, kind: TraitSlotKind, index: DataIndexes,
): ActiveTraitInfo {
  const at = `Slot ${pad2(slotIndex + 1)}`;
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const hasFusion = !!creature && !!fusion && fusion.id !== creature.id;
  if (kind === 'innate') {
    const trait = creature ? index.traitById.get(creature.traitId) ?? null : null;
    const name = trait?.name || creature?.traitName || 'Innate trait';
    const material = trait?.materialName || creature?.materialName || '';
    return {
      kind,
      slotIndex,
      hasTrait: !!trait,
      name,
      trait,
      material,
      claims: trait?.acquisition ?? creature?.acquisition ?? [],
      doesNotStack: !!trait?.doesNotStack,
      kicker: 'Innate trait',
      subline: creature ? `class trait · ${creature.name}` : '',
      missingText: 'Innate trait text is not documented for this entry.',
      promptTitle: 'No creature in this slot',
      promptLine: 'Choose a primary creature to see its innate trait here.',
      pickerReq: { kind: 'creature', slotIndex },
      pickerCta: 'Choose creature',
      focus: traitFocus('Innate trait', trait, {
        name, materialName: material, creature: creature?.name, claims: creature?.acquisition,
      }),
    };
  }
  if (kind === 'fused') {
    const trait = hasFusion && fusion ? index.traitById.get(fusion.traitId) ?? null : null;
    const name = trait?.name || fusion?.traitName || 'Fused trait';
    const material = trait?.materialName || fusion?.materialName || '';
    const fused = hasFusion && !!fusion;
    return {
      kind,
      slotIndex,
      hasTrait: fused && !!trait,
      name: fused ? name : 'Not fused',
      trait,
      material,
      claims: trait?.acquisition ?? fusion?.acquisition ?? [],
      doesNotStack: !!trait?.doesNotStack,
      kicker: 'Fused trait',
      subline: fused && fusion ? `via ${fusion.name}` : '',
      missingText: fused ? 'Trait text is not documented for this partner.' : '',
      promptTitle: !creature ? 'Pick a primary creature first' : slot.fusionId && !hasFusion ? 'Fusion partner not in this snapshot' : 'No fusion partner yet',
      promptLine: !creature
        ? 'A slot needs a primary creature before it can fuse.'
        : 'A partner’s innate trait becomes this slot’s Fused trait and sets the effective class.',
      pickerReq: { kind: 'fusion', slotIndex },
      pickerCta: fused ? 'Change partner' : '＋ Choose fusion partner',
      focus: traitFocus('Fused trait', trait, {
        name, materialName: material, creature: fusion?.name, claims: fusion?.acquisition,
      }),
    };
  }
  const trait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const name = trait?.name ?? (slot.artifactTraitId ? 'Unknown trait' : 'Not set');
  const material = trait?.materialName || '';
  return {
    kind: 'artifact',
    slotIndex,
    hasTrait: !!trait,
    name,
    trait,
    material,
    claims: trait?.acquisition ?? [],
    doesNotStack: !!trait?.doesNotStack,
    kicker: 'Artifact trait',
    subline: trait ? `Artifact Trait Slot · T${slot.artifact.tier}` : 'Artifact Trait Slot',
    missingText: 'This trait is not in the current data snapshot.',
    promptTitle: slot.artifactTraitId ? 'Trait missing from this snapshot' : 'Artifact trait not set',
    promptLine: 'Socket a trait material into the Artifact Trait Slot — it adds one extra trait to this creature.',
    pickerReq: { kind: 'artifactTrait', slotIndex },
    pickerCta: slot.artifactTraitId ? 'Choose another trait' : '＋ Choose artifact trait',
    focus: traitFocus('Artifact Trait Slot', trait, { name }),
  };
}

function StatGrid({ stats, fused, primaryTotal }: { stats: EffectiveBaseStats; fused: boolean; primaryTotal: number | null }) {
  const rows: { label: string; key: keyof EffectiveBaseStats; icon?: string }[] = [
    { label: 'Health', key: 'health', icon: 'health' },
    { label: 'Attack', key: 'attack', icon: 'attack' },
    { label: 'Intellect', key: 'intelligence', icon: 'intelligence' },
    { label: 'Defense', key: 'defense', icon: 'defense' },
    { label: 'Speed', key: 'speed', icon: 'speed' },
    { label: 'Total', key: 'total' },
  ];
  return (
    <>
      <div className="wb-insp-stats" role="list" aria-label={fused ? 'Effective fused base stats' : 'Base stats'}>
        {rows.map(({ label, key, icon }) => (
          <div key={key} role="listitem" className={`wb-insp-stat${key === 'total' ? ' is-total' : ''}`}>
            <span className="wb-insp-stat-k">
              {icon ? <GameIcon kind="stat" id={icon} size={11} decorative /> : <Sparkles size={11} aria-hidden="true" />}
              {label}
            </span>
            <span className="wb-insp-stat-v">{stats[key].toLocaleString('en-US')}</span>
          </div>
        ))}
      </div>
      <p className="wb-insp-stat-note">
        {fused
          ? `Averaged with the fusion partner, rounded down${primaryTotal != null ? ` · base total ${primaryTotal.toLocaleString('en-US')} → ${stats.total.toLocaleString('en-US')}` : ''}.`
          : 'Base stats before fusion.'}
      </p>
    </>
  );
}

const InspectorBody = React.memo(function InspectorBody({
  build, slot, slotIndex, activeTrait, hoverTrait, hoverSlot, data, index, issues, slotIssues,
  onSelectTrait, onOpenPicker, onOpenGear, onOpenSources, onTabChange, onChooseSpec, hasSpec,
  onSwapTrait, party, swapTargets, issueQuickActions, onIssueQuickAction,
}: {
  build: Build;
  slot: PartySlot;
  slotIndex: number;
  activeTrait: TraitSlotKind;
  hoverTrait: { slotIndex: number; kind: TraitSlotKind } | null;
  hoverSlot: PartySlot | null;
  data: AppData;
  index: DataIndexes;
  issues: ValidationIssue[];
  slotIssues: ValidationIssue[];
  onSelectTrait: (kind: TraitSlotKind) => void;
  onOpenPicker: (req: PickerRequest) => void;
  onOpenGear: (slotIndex: number) => void;
  onOpenSources: (focus: SourceFocus) => void;
  onTabChange: (tab: AsideTab) => void;
  onChooseSpec?: () => void;
  hasSpec: boolean;
  onSwapTrait?: (from: TraitSlotRef, to: TraitSlotRef) => void;
  party: PartySlot[];
  swapTargets: TraitSlotRef[];
  issueQuickActions?: (issue: ValidationIssue) => IssueQuickAction[];
  onIssueQuickAction?: (issue: ValidationIssue, actionId: string) => void;
}) {
  const number = pad2(slotIndex + 1);
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const hasFusion = !!creature && !!fusion && fusion.id !== creature.id;
  const effectiveKlass = creature ? effectiveCreatureClass(slot, index) ?? creature.klass ?? '' : '';
  const effectiveStats = effectiveBaseStats(slot, index);
  const creatureStats = creature && creature.hasStats ? creature.baseStats : null;

  const hoverValid = !!hoverTrait && !!hoverSlot && buildSlotIndexValid(hoverTrait.slotIndex);
  const targetSlot = hoverValid && hoverSlot ? hoverSlot : slot;
  const targetSlotIndex = hoverValid && hoverTrait ? hoverTrait.slotIndex : slotIndex;
  const traitKind: TraitSlotKind = hoverValid && hoverTrait ? hoverTrait.kind : activeTrait;
  const traitInfo = resolveTraitInfo(targetSlot, targetSlotIndex, traitKind, index);
  const isPreview = hoverValid && hoverTrait && (targetSlotIndex !== slotIndex || hoverTrait.kind !== activeTrait);

  const errors = slotIssues.filter((i) => i.severity === 'error').length;
  const warnings = slotIssues.filter((i) => i.severity === 'warning').length;
  const infos = slotIssues.length - errors - warnings;
  const canSwapActiveTrait = !!onSwapTrait && party.length > 1 && (
    activeTrait === 'innate' ? !!slot.creatureId && !!creature
      : activeTrait === 'fused' ? hasFusion
        : !!slot.artifactTraitId
  );
  const swapTraitLabel = activeTrait === 'innate' ? 'class (innate)' : activeTrait;
  const kindText = (k: TraitSlotKind) => (k === 'innate' ? 'innate' : k === 'fused' ? 'fused' : 'artifact');
  // Real-rule no-stack context (Checks/Advisor own the full warning; Inspector shows the local peer note).
  const noStackPeers = traitInfo?.trait && traitInfo.doesNotStack
    ? party
      .map((peerSlot, i) => ({
        slotIndex: i,
        sources: traitRefsForSlot(peerSlot, index).filter((r) => r.traitId === traitInfo.trait!.id).map((r) => r.source),
      }))
      .filter(({ slotIndex: i, sources }) => sources.length > 0 && i !== targetSlotIndex)
    : [];

  if (!creature) {
    return (
      <div className="wb-insp" data-slot-index={slotIndex}>
        <header className="wb-insp-head">
          <span className="wb-insp-kicker">Slot {number} · Inspector</span>
          <h3 className="wb-insp-title">{slot.creatureId ? 'Unknown creature' : 'Empty slot'}</h3>
          <p className="wb-insp-sub">
            {slot.creatureId
              ? 'The creature saved here is not in this data snapshot. Pick a replacement to restore traits and pickers.'
              : 'Pick the primary creature for this slot. Its innate trait fills the INNATE slot; FUSED and ARTIFACT stay open.'}
          </p>
        </header>
        <div className="wb-insp-cta-row">
          <button type="button" className="btn btn-primary" onClick={() => onOpenPicker({ kind: 'creature', slotIndex })}>
            <Search size={13} aria-hidden="true" /> {slot.creatureId ? 'Replace creature' : 'Choose creature'}
          </button>
          {!hasSpec && onChooseSpec ? (
            <button type="button" className="btn btn-secondary" onClick={onChooseSpec}>
              <Sparkles size={13} aria-hidden="true" /> Choose specialization
            </button>
          ) : null}
        </div>
        <div className="wb-insp-slots-hint">
          <div><span className="wb-tslot-kicker">Innate</span><span>Primary creature trait</span></div>
          <div><span className="wb-tslot-kicker">Fused</span><span>Partner’s innate trait · sets class</span></div>
          <div><span className="wb-tslot-kicker">Artifact</span><span>Artifact Trait Slot trait</span></div>
        </div>
        {slotIssues.length > 0 ? (
          <SlotIssueList
            issues={slotIssues}
            onTabChange={onTabChange}
            issueQuickActions={issueQuickActions}
            onIssueQuickAction={onIssueQuickAction}
          />
        ) : null}
      </div>
    );
  }

  const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
  const rd = typeof creature.realmDepth === 'number' && Number.isFinite(creature.realmDepth) ? creature.realmDepth : null;

  return (
    <div className="wb-insp" data-slot-index={slotIndex}>
      <header className="wb-insp-head">
        <span className="wb-insp-kicker">
          Slot {number} · Inspector{isPreview ? ` · previewing Slot ${pad2(targetSlotIndex + 1)} ${traitKind}` : ''}
        </span>
        <div className="wb-insp-id">
          <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="lg" />
          <div className="wb-insp-id-text">
            <h3 className="wb-insp-title">{creature.name}</h3>
            <div className="wb-insp-meta">
              <Chip klass={effectiveKlass} icon={<GameIcon kind="class" id={effectiveKlass} size={12} />}>
                {effectiveKlass || 'Unknown'}
              </Chip>
              {creature.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
              <span className="wb-insp-meta-line">
                {creature.family}{creature.race !== creature.family ? ` · ${creature.race}` : ''}{rd != null ? ` · RD ${rd}` : ''}
              </span>
            </div>
            <div className="wb-insp-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenPicker({ kind: 'creature', slotIndex })}>
                <Search size={12} aria-hidden="true" /> Change creature
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenGear(slotIndex)}>
                Artifact &amp; gear
              </button>
            </div>
          </div>
        </div>
      </header>

      <section className="wb-insp-sec" aria-label="Stats">
        <div className="wb-insp-sec-head">
          <span className="wb-insp-sec-title">Base stats</span>
          <InfoTip
            placement="top"
            label="About base stats"
            content="Health is hit points; Attack powers basic attacks; Intellect powers spells; Defense reduces incoming damage; Speed affects turn order; Total sums the five. Fusion averages each stat with the partner, rounded down."
          />
          {hasFusion && fusion ? <span className="wb-insp-sec-meta">averaged with {fusion.name}</span> : <span className="wb-insp-sec-meta">unfused</span>}
        </div>
        {effectiveStats ? (
          <StatGrid stats={effectiveStats} fused={hasFusion} primaryTotal={creatureStats?.total ?? null} />
        ) : (
          <p className="wb-insp-note"><Info size={12} aria-hidden="true" /> Base stats are not documented for this creature.</p>
        )}
      </section>

      <section className="wb-insp-sec" aria-label="Active trait">
        <div className="wb-insp-trait-tabs" role="group" aria-label="Trait slot to inspect">
          {(['innate', 'fused', 'artifact'] as TraitSlotKind[]).map((k) => {
            const info = resolveTraitInfo(slot, slotIndex, k, index);
            return (
              <button
                key={k}
                type="button"
                className={`wb-insp-trait-tab${activeTrait === k ? ' is-active' : ''}${info.hasTrait ? ' has-trait' : ''}`}
                aria-pressed={activeTrait === k}
                onClick={() => onSelectTrait(k)}
              >
                <span>{k === 'innate' ? 'Innate' : k === 'fused' ? 'Fused' : 'Artifact'}</span>
              </button>
            );
          })}
        </div>
        {traitInfo ? (
          traitInfo.hasTrait && traitInfo.trait ? (
            <TraitBlock
              className="wb-insp-trait"
              kicker={`${traitInfo.kicker}${traitInfo.subline ? ` · ${traitInfo.subline}` : ''}${traitInfo.doesNotStack ? ' · Does not stack' : ''}`}
              name={traitInfo.name}
              text={<GlossaryText text={traitInfo.trait.text || traitInfo.missingText} iconSize={13} />}
              meta={(
                <span className="wb-insp-trait-meta">
                  <span><span className="wb-mat-label">Material</span> <b>{traitInfo.material || 'not documented'}</b></span>
                  <button type="button" className="wb-src-link" onClick={() => onOpenSources(traitInfo.focus)}>
                    <BookOpen size={11} aria-hidden="true" /> Sources
                  </button>
                  <button type="button" className="link-btn wb-insp-trait-change" onClick={() => onOpenPicker(traitInfo.pickerReq)}>
                    {traitInfo.pickerCta}
                  </button>
                </span>
              )}
              klass={traitInfo.kind === 'innate' ? creature.klass : undefined}
              tone={traitInfo.kind === 'fused' ? 'gold' : traitInfo.kind === 'artifact' ? 'violet' : undefined}
            />
          ) : (
            <div className={`wb-insp-prompt is-${traitInfo.kind}`}>
              <strong>{traitInfo.promptTitle}</strong>
              <p>{traitInfo.promptLine}</p>
              {traitInfo.kind === 'fused' || traitInfo.kind === 'artifact' ? (
                <button type="button" className="btn btn-gold btn-sm" onClick={() => onOpenPicker(traitInfo.pickerReq)}>
                  {traitInfo.pickerCta}
                </button>
              ) : null}
            </div>
          )
        ) : null}
        {noStackPeers.length > 0 ? (
          <p className="wb-insp-nostack-note">
            <AlertTriangle size={12} aria-hidden="true" />
            <span>
              Does not stack — also on {noStackPeers.map(({ slotIndex: i, sources }) => `Slot ${pad2(i + 1)} (${sources.join(', ')})`).join(' · ')}.
            </span>
          </p>
        ) : null}
        {canSwapActiveTrait && swapTargets.length > 0 ? (
          <div className="wb-insp-swap" role="group" aria-label={`Swap ${swapTraitLabel} trait with another trait slot`}>
            <span className="wb-insp-swap-label">Swap with</span>
            {swapTargets.map((target) => {
              const sameKind = target.kind === activeTrait;
              const sameSlot = target.slotIndex === slotIndex;
              const aria = sameSlot
                ? `Swap ${swapTraitLabel} trait with this slot’s ${kindText(target.kind)} trait`
                : `Swap ${swapTraitLabel} trait with Slot ${pad2(target.slotIndex + 1)}${sameKind ? '' : ` ${kindText(target.kind)}`} trait`;
              return (
                <button
                  key={`${target.slotIndex}:${target.kind}`}
                  type="button"
                  className="chip dp-chip-sm wb-insp-swap-chip"
                  aria-label={aria}
                  onClick={() => onSwapTrait?.({ slotIndex, kind: activeTrait }, target)}
                >
                  {sameSlot ? 'Here' : pad2(target.slotIndex + 1)}
                  {!sameKind ? <span className="wb-insp-swap-kind">{kindText(target.kind)}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      <section className="wb-insp-sec" aria-label="Fusion pair">
        <div className="wb-insp-sec-head">
          <span className="wb-insp-sec-title">Fusion pair</span>
          <span className="wb-insp-sec-meta">
            {hasFusion ? 'fused' : 'unfused'}{artType ? ` · Artifact ${artType.name}` : ''}
          </span>
        </div>
        <div className="wb-insp-pair">
          <div className="wb-insp-pair-side">
            {fusion ? (
              <CreatureSprite name={fusion.name} sprite={fusion.sprite} klass={fusion.klass} size="sm" />
            ) : (
              <span className="wb-insp-pair-ph" aria-hidden="true"><Dna size={14} /></span>
            )}
            <span className="wb-insp-pair-text">
              <span className="wb-insp-pair-role">Partner</span>
              <strong>{hasFusion && fusion ? fusion.name : slot.fusionId && !fusion ? 'Unknown partner' : 'None'}</strong>
              {hasFusion && fusion ? (
                <span className="wb-insp-pair-sub">{fusion.klass} · {fusion.family}{fusion.race !== fusion.family ? ` · ${fusion.race}` : ''}</span>
              ) : (
                <span className="wb-insp-pair-sub">Fused trait inherits the partner’s innate trait</span>
              )}
            </span>
          </div>
          <div className="wb-insp-pair-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenPicker({ kind: 'fusion', slotIndex })}>
              {hasFusion ? 'Change partner' : '＋ Choose partner'}
            </button>
            {slot.fusionId ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenPicker({ kind: 'fusion', slotIndex })}>
                Edit fusion
              </button>
            ) : null}
          </div>
        </div>
        <div className="wb-insp-gear-line">
          <span><Gem size={12} aria-hidden="true" /> {slot.gems.filter((g) => !!g.spellId).length}/{gemSlotLimit(build, slotIndex, data, index)} gems socketed</span>
          {slot.nether.enabled ? <span><Sparkles size={12} aria-hidden="true" /> Nether blueprint on</span> : null}
          <span><BookOpen size={12} aria-hidden="true" /> {buildSlotSourceEntries(slot, data, index).length} sources</span>
          <button type="button" className="link-btn wb-insp-gear-edit" onClick={() => onOpenGear(slotIndex)}>Edit artifact →</button>
        </div>
      </section>

      <section className="wb-insp-sec" aria-label="Slot checks">
        <div className="wb-insp-sec-head">
          <span className="wb-insp-sec-title">Warnings &amp; legality</span>
          {slotIssues.length > 0 ? (
            <button type="button" className="link-btn" onClick={() => onTabChange('checks')}>
              Open Checks ({issues.length})
            </button>
          ) : null}
        </div>
        {slotIssues.length === 0 ? (
          <p className="wb-insp-ok"><CheckCircle2 size={13} aria-hidden="true" /> No issues flagged in Slot {number}.</p>
        ) : (
          <>
            <p className="wb-insp-sev-line">
              {errors > 0 ? <span className="is-error"><XCircle size={12} aria-hidden="true" /> {errors} error{errors === 1 ? '' : 's'}</span> : null}
              {warnings > 0 ? <span className="is-warn"><AlertTriangle size={12} aria-hidden="true" /> {warnings} warning{warnings === 1 ? '' : 's'}</span> : null}
              {infos > 0 ? <span className="is-info"><Info size={12} aria-hidden="true" /> {infos} info</span> : null}
            </p>
            <SlotIssueList
              issues={slotIssues}
              onTabChange={onTabChange}
              limit={4}
              issueQuickActions={issueQuickActions}
              onIssueQuickAction={onIssueQuickAction}
            />
          </>
        )}
      </section>
    </div>
  );
});

function buildSlotIndexValid(idx: number): boolean {
  return Number.isInteger(idx) && idx >= 0 && idx < 6;
}

function SlotIssueList({
  issues, onTabChange, limit, issueQuickActions, onIssueQuickAction,
}: {
  issues: ValidationIssue[];
  onTabChange: (tab: AsideTab) => void;
  limit?: number;
  issueQuickActions?: (issue: ValidationIssue) => IssueQuickAction[];
  onIssueQuickAction?: (issue: ValidationIssue, actionId: string) => void;
}) {
  const shown = limit != null ? issues.slice(0, limit) : issues;
  return (
    <>
      <ul className="wb-insp-issues">
        {shown.map((issue) => {
          const trim = onIssueQuickAction
            ? (issueQuickActions?.(issue) ?? []).find((action) => action.id === 'gems-trim')
            : undefined;
          return (
            <li key={issue.id} className={`wb-insp-issue is-${issue.severity}`}>
              {issue.severity === 'error' ? <XCircle size={12} aria-hidden="true" /> : issue.severity === 'warning' ? <AlertTriangle size={12} aria-hidden="true" /> : <Info size={12} aria-hidden="true" />}
              <span className="wb-insp-issue-text">{issue.message}</span>
              {trim ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm wb-insp-issue-act"
                  onClick={() => onIssueQuickAction?.(issue, trim.id)}
                  aria-label={`Remove extra Spell Gems — ${trim.label}`}
                >
                  Remove extra
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {limit != null && issues.length > limit ? (
        <button type="button" className="link-btn wb-insp-more-issues" onClick={() => onTabChange('checks')}>
          +{issues.length - limit} more in Checks <ArrowRight size={11} aria-hidden="true" />
        </button>
      ) : null}
    </>
  );
}

export function InspectorPanel({
  build, data, index, activeSlot, activeTrait, hoverTrait, tab, onTabChange, onSelectTrait, onOpenPicker, onSwapTrait, swapDestinations, onOpenGear,
  issues, slotIssues, onGoToIssue, issueQuickActions, onIssueQuickAction, issueGoLabel,
  sourceFocus, onClearFocus, onOpenSources, advisorCount, advisorHook,
  onAdvisorApplyBuild, onGoToSlot, onGoToTeam, onOpenAdvisorPicker, onOpenCoverage, onOpenOptimizer, onOpenNumbers, onUndo,
  onChooseSpec, hasSpec,
}: InspectorPanelProps) {
  const safeSlotIndex = Math.max(0, Math.min(build.party.length - 1, activeSlot));
  const slot = build.party[safeSlotIndex];
  const sourceCount = sourceFocus ? 1 : slot ? buildSlotSourceEntries(slot, data, index).length : 0;
  const activeTab: AsideTab = tab;
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const swapTargets = React.useMemo<TraitSlotRef[]>(() => {
    if (!slot) return [];
    const from: TraitSlotRef = { slotIndex: safeSlotIndex, kind: activeTrait };
    if (swapDestinations) return swapDestinations(from);
    return build.party
      .map((_, i) => i)
      .filter((i) => i !== safeSlotIndex)
      .map((i) => ({ slotIndex: i, kind: activeTrait }));
  }, [build.party, slot, safeSlotIndex, activeTrait, swapDestinations]);

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: AsideTab) => {
    const order: AsideTab[] = ['inspector', 'advisor', 'checks', 'sources'];
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = order.indexOf(current);
    const next = order[(i + (e.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
    onTabChange(next);
    tabRefs.current[next]?.focus();
  };

  const tabs: { id: AsideTab; label: string; icon: React.ReactNode; count?: React.ReactNode }[] = [
    { id: 'inspector', label: 'Inspector', icon: <Search size={13} aria-hidden="true" /> },
    {
      id: 'advisor', label: 'Advisor', icon: <Sparkles size={13} aria-hidden="true" />,
      count: <span className={`wb-tab-count${advisorCount === 0 ? ' is-ok' : ''}`}>{advisorCount}</span>,
    },
    {
      id: 'checks', label: 'Checks', icon: <AlertTriangle size={13} aria-hidden="true" />,
      count: <span className={`wb-tab-count${issues.length > 0 ? ' is-warn' : ' is-ok'}`}>{issues.length}</span>,
    },
    {
      id: 'sources', label: 'Sources', icon: <BookOpen size={13} aria-hidden="true" />,
      count: <span className="wb-tab-count">{sourceCount}</span>,
    },
  ];

  return (
    <div className="wb-dock-panel wb-inspector-panel" role="region" aria-label="Inspector panel">
      <div className="wb-dock-tabs" role="tablist" aria-label="Inspector, advisor, checks and sources">
        {tabs.map((t) => (
          <button
            key={t.id}
            ref={(el) => { tabRefs.current[t.id] = el; }}
            type="button"
            role="tab"
            id={`wb-tab-${t.id}`}
            aria-selected={activeTab === t.id}
            aria-controls="wb-tabpanel"
            tabIndex={activeTab === t.id ? 0 : -1}
            className={`wb-dock-tab${activeTab === t.id ? ' is-active' : ''}`}
            onClick={() => onTabChange(t.id)}
            onKeyDown={(e) => onTabKeyDown(e, t.id)}
          >
            {t.icon}<span>{t.label}</span>{t.count}
          </button>
        ))}
      </div>
      <div className="wb-dock-body" id="wb-tabpanel" role="tabpanel" aria-labelledby={`wb-tab-${activeTab}`}>
        {activeTab === 'inspector' && slot ? (
          <InspectorBody
            build={build}
            slot={slot}
            slotIndex={safeSlotIndex}
            activeTrait={activeTrait}
            hoverTrait={hoverTrait}
            hoverSlot={hoverTrait ? build.party[hoverTrait.slotIndex] ?? null : null}
            data={data}
            index={index}
            issues={issues}
            slotIssues={slotIssues}
            onSelectTrait={onSelectTrait}
            onOpenPicker={onOpenPicker}
            onOpenGear={onOpenGear}
            onOpenSources={onOpenSources}
            onTabChange={onTabChange}
            onChooseSpec={onChooseSpec}
            hasSpec={hasSpec}
            onSwapTrait={onSwapTrait}
            party={build.party}
            swapTargets={swapTargets}
            issueQuickActions={issueQuickActions}
            onIssueQuickAction={onIssueQuickAction}
          />
        ) : null}
        {activeTab === 'advisor' ? (
          <div className="wb-advisor">
            <AdvisorPanelView
              hook={advisorHook}
              build={build}
              data={data}
              index={index}
              activeSlot={safeSlotIndex}
              onApplyBuild={onAdvisorApplyBuild}
              onGoToSlot={onGoToSlot}
              onGoToTeam={onGoToTeam}
              onOpenPicker={onOpenAdvisorPicker}
              onOpenCoverage={onOpenCoverage}
              onOpenOptimizer={onOpenOptimizer}
              onOpenNumbers={onOpenNumbers}
              onUndo={onUndo}
            />
          </div>
        ) : null}
        {activeTab === 'checks' ? (
          <ChecksBody
            build={build}
            data={data}
            index={index}
            activeSlot={safeSlotIndex}
            issues={issues}
            onGoToIssue={onGoToIssue}
            issueQuickActions={issueQuickActions}
            onIssueQuickAction={onIssueQuickAction}
            issueGoLabel={issueGoLabel}
          />
        ) : null}
        {activeTab === 'sources' ? (
          <SourcesBody
            build={build}
            data={data}
            index={index}
            activeSlot={safeSlotIndex}
            sourceFocus={sourceFocus}
            onClearFocus={onClearFocus}
          />
        ) : null}
      </div>
    </div>
  );
}
