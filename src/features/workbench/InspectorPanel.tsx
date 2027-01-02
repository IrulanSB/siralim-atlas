import React from 'react';
import {
  AlertTriangle, ArrowLeft, Copy, Dna, Gem, Hammer, Info, ListChecks, PanelRightClose, Pencil, Search, Sparkles,
  Trash2,
} from 'lucide-react';
import type { AppData, Build, Creature, DataIndexes, PartySlot, Trait, ValidationIssue } from '../../lib/types';
import type { AdvicePickerTarget } from '../../lib/advisor';
import { effectiveBaseStats, effectiveCreatureClass } from '../../lib/build';
import type { EffectiveBaseStats } from '../../lib/build';
import { CreatureSprite } from '../../components/ui';
import { Chip, TraitBlock } from '../../components/obsidian';
import { NoteField } from '../../components/NoteField';
import { getItemNote, slotNoteKey } from '../../lib/itemNotes';
import { GameIcon } from '../../components/GameIcon';
import { GlossaryText } from './glossary';
import { PersonalityPicker } from './PersonalityPicker';
import { formulaCodexHref } from '../../lib/formulaCodex';
import type { UseAdvisorReportResult } from './AdvisorPanel';
import { AdvisorPanelView } from './AdvisorPanel';
import { ChecksBody } from './ChecksBody';
import type { IssueQuickAction } from './ChecksBody';
import { buildSlotSourceEntries } from './sources';
import { SourceChip } from './Card';
import { boxFocusHeader } from './BoxInspector';
import { acquisitionProgressForBox } from '../../lib/acquisitionSelectors';
import type { AcquisitionBoxKind } from '../../lib/acquisition';
import { sameBuildForWorkbench } from '../../lib/buildFingerprint';
import type { AsideTab, BoxFocus, MaxPulse, PickerRequest, TraitSlotKind } from './types';
import { useCountRoll, useCountUp, useStampCollapse } from './motionPack';
import {
  NOOP_HOVER_SUBSCRIBE, NULL_HOVER_SNAPSHOT, type TraitHoverStore,
} from './traitHover';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isNativeMenuTarget(target: EventTarget | null, root: Element): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, label, a, [contenteditable="true"]')) return true;
  const btn = target.closest('button');
  return !!btn && btn !== root;
}

function isTypingMenuTarget(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable="true"]');
}

/** Wrap trigger handlers so native controls inside a row keep their own context menu. */
function guardMenuTrigger(trigger: ReturnType<typeof useContextMenuTrigger>) {
  return {
    onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
      if (isNativeMenuTarget(e.target, e.currentTarget)) return;
      trigger.onContextMenu(e);
    },
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (isNativeMenuTarget(e.target, e.currentTarget)) return;
      trigger.onPointerDown(e);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (isTypingMenuTarget(e.target)) return;
      trigger.onKeyDown(e);
    },
    onClickCapture: trigger.onClickCapture,
  };
}

export interface InspectorTraitMenuInput {
  kind: TraitSlotKind;
  hasValue: boolean;
  hasTrait: boolean;
  traitText?: string | null;
  canClear: boolean;
  onChange: () => void;
  onClear: () => void;
  onCopyName: () => void;
  onCopyText: () => void;
}

export function traitChangeLabel(kind: TraitSlotKind, hasValue: boolean): string {
  if (kind === 'innate') return hasValue ? 'Change creature…' : 'Choose creature…';
  if (kind === 'fused') return hasValue ? 'Change fusion…' : 'Choose fusion partner…';
  return hasValue ? 'Change artifact trait…' : 'Choose artifact trait…';
}

export function inspectorTraitMenuItems(input: InspectorTraitMenuInput): ContextMenuEntry[] {
  return [
    menuItem('change', traitChangeLabel(input.kind, input.hasValue), input.onChange, { icon: <Pencil size={12} /> }),
    menuItem('clear', 'Clear', input.onClear, { icon: <Trash2 size={12} />, danger: true, disabled: !input.canClear }),
    menuSeparator('copy'),
    menuItem('copy-name', 'Copy trait name', input.onCopyName, { icon: <Copy size={12} />, disabled: !input.hasTrait }),
    menuItem('copy-text', 'Copy trait text', input.onCopyText, {
      icon: <Copy size={12} />, disabled: !input.hasTrait || !input.traitText,
    }),
  ];
}

export interface InspectorCreatureMenuInput {
  canClearCreature: boolean;
  canClearFusion: boolean;
  onChangeCreature: () => void;
  onChangeFusion: () => void;
  onChangeArtifactTrait: () => void;
  onClearCreature: () => void;
  onClearFusion: () => void;
  onCopyName: () => void;
  onCopySummary: () => void;
}

export function inspectorCreatureMenuItems(input: InspectorCreatureMenuInput): ContextMenuEntry[] {
  return [
    menuItem('change-creature', 'Change creature…', input.onChangeCreature, { icon: <Pencil size={12} /> }),
    menuItem('change-fusion', 'Change fusion…', input.onChangeFusion),
    menuItem('change-artifact-trait', 'Change artifact trait…', input.onChangeArtifactTrait),
    menuSeparator('clear'),
    menuItem('clear-creature', 'Clear creature', input.onClearCreature, {
      icon: <Trash2 size={12} />, danger: true, disabled: !input.canClearCreature,
    }),
    menuItem('clear-fusion', 'Clear fusion partner', input.onClearFusion, {
      icon: <Trash2 size={12} />, danger: true, disabled: !input.canClearFusion,
    }),
    menuSeparator('copy'),
    menuItem('copy-name', 'Copy creature name', input.onCopyName, { icon: <Copy size={12} /> }),
    menuItem('copy-summary', 'Copy slot summary', input.onCopySummary, { icon: <Copy size={12} /> }),
  ];
}

export interface InspectorFusionMenuInput {
  changeLabel: string;
  hasFusionId: boolean;
  canClear: boolean;
  canCopyName: boolean;
  onChange: () => void;
  onClear: () => void;
  onCopyName: () => void;
}

export function inspectorFusionMenuItems(input: InspectorFusionMenuInput): ContextMenuEntry[] {
  return [
    menuItem('change', input.changeLabel, input.onChange, { icon: <Pencil size={12} /> }),
    menuItem('clear', 'Clear fusion partner', input.onClear, {
      icon: <Trash2 size={12} />, danger: true, disabled: !input.canClear || !input.hasFusionId,
    }),
    menuSeparator('copy'),
    menuItem('copy-name', 'Copy partner name', input.onCopyName, { icon: <Copy size={12} />, disabled: !input.canCopyName }),
  ];
}

export interface InspectorGearMenuInput {
  onOpenArtifact: () => void;
  onOpenNether: () => void;
  onOpenGems: () => void;
  onCopySummary: () => void;
}

export function inspectorGearMenuItems(input: InspectorGearMenuInput): ContextMenuEntry[] {
  return [
    menuItem('open-artifact', 'Open Artifact in Inspector', input.onOpenArtifact, { icon: <Hammer size={12} /> }),
    menuItem('open-nether', 'Open Netherstone Builder', input.onOpenNether, { icon: <Sparkles size={12} /> }),
    menuItem('open-gems', 'Open Spell Gems', input.onOpenGems, { icon: <Gem size={12} /> }),
    menuSeparator('copy'),
    menuItem('copy-gear-summary', 'Copy gear summary', input.onCopySummary, { icon: <Copy size={12} /> }),
  ];
}

/** Plain-text slot summary for the copy action on the Inspector creature header. */
export function inspectorSlotSummary(slot: PartySlot, slotIndex: number, index: DataIndexes): string {
  const number = pad2(slotIndex + 1);
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  if (!creature) return `Slot ${number} — ${slot.creatureId ? 'Unknown creature' : 'Empty slot'}`;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const hasFusion = !!fusion && fusion.id !== creature.id;
  const klass = effectiveCreatureClass(slot, index) ?? creature.klass ?? 'Unknown';
  const stats = effectiveBaseStats(slot, index);
  const innate = index.traitById.get(creature.traitId);
  const fused = hasFusion && fusion ? index.traitById.get(fusion.traitId) ?? null : null;
  const artifact = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  return [
    `Slot ${number} — ${creature.name}${hasFusion && fusion ? ` (fused with ${fusion.name})` : ''}`,
    stats
      ? `Class ${klass} · Base stats ${stats.health}/${stats.attack}/${stats.intelligence}/${stats.defense}/${stats.speed} (Total ${stats.total})`
      : `Class ${klass}`,
    `Innate: ${innate?.name ?? creature.traitName ?? '—'} · Fused: ${fused?.name ?? (hasFusion ? '—' : 'None')} · Artifact: ${artifact?.name ?? 'None'}`,
  ].join('\n');
}

const TRAIT_KINDS: readonly TraitSlotKind[] = ['innate', 'fused', 'artifact'];

export interface InspectorMotionCue {
  slotIndex: number;
  slotId: string;
  prevSlot: PartySlot;
}

export interface InspectorPanelProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  activeSlot: number;
  activeTrait: TraitSlotKind;
  /** Pre-change snapshot of the active slot (survives picker open/close remounts). */
  motionCue?: InspectorMotionCue | null;
  /** Pre-change issue counts for the Checks tab/summary roll after a picker remount. */
  motionChecksFrom?: { total: number; error: number; warning: number; info: number } | null;
  /** Explicit hover preview (tests/SSR); omit in Workbench to subscribe to `hoverStore`. */
  hoverTrait?: { slotIndex: number; kind: TraitSlotKind } | null;
  /** External trait hover store so hovering a roster tile does not re-render the Sheet. */
  hoverStore?: TraitHoverStore;
  tab: AsideTab;
  onTabChange: (tab: AsideTab) => void;
  onOpenPicker: (req: PickerRequest) => void;
  /** Coalesced item-note write (Slot note field in the creature Inspector). */
  onItemNoteChange?: (key: string, value: string) => void;
  /** Patch the active slot (personality selector). Optional for SSR/pure callers. */
  patchSlot?: (slotIndex: number, updater: (slot: PartySlot) => PartySlot) => void;
  issues: ValidationIssue[];
  slotIssues: ValidationIssue[];
  onGoToIssue: (issue: ValidationIssue) => void;
  issueQuickActions?: (issue: ValidationIssue) => IssueQuickAction[];
  onIssueQuickAction?: (issue: ValidationIssue, actionId: string) => void;
  issueGoLabel?: (issue: ValidationIssue) => string;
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
  /** In-flow collapse control inside the dock tab strip (desktop only). */
  onCollapse?: () => void;
  /** Item-focus state when a grouped bottom-panel box is open in Inspector. */
  boxFocus?: BoxFocus | null;
  /** Rendered detail surface for the focused box (ArtifactEditor, NetherstoneBuilder, etc.). */
  boxDetail?: React.ReactNode;
  /** State signals for the focused box detail (used by memo comparison). */
  boxSetupFirstRun?: boolean;
  boxPulse?: MaxPulse | null;
  /** Return to the creature/slot Inspector view. */
  onExitBoxFocus?: () => void;
}

interface TraitInfo {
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
}

function resolveTraitInfo(
  slot: PartySlot, slotIndex: number, kind: TraitSlotKind, index: DataIndexes,
): TraitInfo {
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
      pickerCta: creature ? 'Change creature' : 'Choose creature',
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
  };
}

function StatValue({ value, initialFrom }: { value: number; initialFrom?: number | null }) {
  const { value: shown, flashSeq, flashing } = useCountUp(value, initialFrom ?? null);
  return (
    <span key={flashSeq} className={`wb-insp-stat-v${flashing ? ' is-flash' : ''}`}>
      {shown.toLocaleString('en-US')}
    </span>
  );
}

function StatGrid({
  stats, fused, fromStats,
}: {
  stats: EffectiveBaseStats;
  fused: boolean;
  fromStats?: EffectiveBaseStats | null;
}) {
  const rows: { label: string; key: keyof EffectiveBaseStats; icon?: string }[] = [
    { label: 'Health', key: 'health', icon: 'health' },
    { label: 'Attack', key: 'attack', icon: 'attack' },
    { label: 'Intellect', key: 'intelligence', icon: 'intelligence' },
    { label: 'Defense', key: 'defense', icon: 'defense' },
    { label: 'Speed', key: 'speed', icon: 'speed' },
    { label: 'Total', key: 'total' },
  ];
  return (
    <div className="wb-insp-stats" role="list" aria-label={fused ? 'Effective fused base stats' : 'Base stats'}>
      {rows.map(({ label, key, icon }) => (
        <div key={key} role="listitem" className={`wb-insp-stat${key === 'total' ? ' is-total' : ''}`}>
          <span className="wb-insp-stat-k">
            {icon ? <GameIcon kind="stat" id={icon} size={11} decorative /> : <Sparkles size={11} aria-hidden="true" />}
            {label}
          </span>
          <StatValue value={stats[key]} initialFrom={fromStats?.[key] ?? null} />
        </div>
      ))}
    </div>
  );
}

function TraitInfoContent({
  info, active, creatureKlass, onOpenPicker, motionClass = '',
}: {
  info: TraitInfo;
  active: boolean;
  creatureKlass?: string;
  onOpenPicker: (req: PickerRequest) => void;
  motionClass?: string;
}) {
  void active;
  const motion = motionClass ? ` ${motionClass}` : '';
  if (info.hasTrait && info.trait) {
    return (
      <TraitBlock
        className={`wb-insp-trait${motion}`}
        kicker={`${info.kicker}${info.subline ? ` · ${info.subline}` : ''}${info.doesNotStack ? ' · Does not stack' : ''}`}
        name={info.name}
        text={<GlossaryText text={info.trait.text || info.missingText} iconSize={13} />}
        meta={(
          <span className="wb-insp-trait-meta">
            <span><span className="wb-mat-label">Material</span> <b>{info.material || 'not documented'}</b></span>
            <SourceChip
              claims={info.claims}
              role={info.kicker}
              title={info.name}
              subtitle={info.subline || undefined}
            />
            <button type="button" className="link-btn wb-insp-trait-change" onClick={() => onOpenPicker(info.pickerReq)}>
              {info.pickerCta}
            </button>
          </span>
        )}
        klass={info.kind === 'innate' ? creatureKlass : undefined}
        tone={info.kind === 'fused' ? 'gold' : info.kind === 'artifact' ? 'violet' : undefined}
      />
    );
  }
  return (
    <div className={`wb-insp-prompt is-${info.kind}${motion}`}>
      <span className="wb-insp-prompt-kicker">{info.kicker}</span>
      <strong>{info.promptTitle}</strong>
      <p>{info.promptLine}</p>
      {info.kind === 'fused' || info.kind === 'artifact' ? (
        <button type="button" className="btn btn-gold btn-sm" onClick={() => onOpenPicker(info.pickerReq)}>
          {info.pickerCta}
        </button>
      ) : null}
    </div>
  );
}

interface TraitBlockSnapshot {
  info: TraitInfo;
  creatureKlass?: string;
}

function traitInfoIdentity(info: TraitInfo): string {
  return `${info.kind}|${info.hasTrait ? (info.trait?.id ?? info.name) : 'none'}|${info.name}|${info.subline}`;
}

function TraitInfoBlock({
  info, active, timedTarget, creatureKlass, onOpenPicker, animate = false, motionFrom = null, traitMenu,
}: {
  info: TraitInfo;
  active: boolean;
  timedTarget?: boolean;
  creatureKlass?: string;
  onOpenPicker: (req: PickerRequest) => void;
  /** Main Inspector trait rows animate on trait changes; preview blocks stay static. */
  animate?: boolean;
  /** Pre-change trait snapshot when the Inspector remounts after a picker apply. */
  motionFrom?: { identity: string; value: TraitBlockSnapshot } | null;
  /** Omit on preview blocks (no actions for a hovered roster trait). */
  traitMenu?: { hasValue: boolean; canClear: boolean; onClear: () => void };
}) {
  const identity = traitInfoIdentity(info);
  const motion = useStampCollapse<TraitBlockSnapshot>(
    identity,
    { info, creatureKlass },
    { enabled: animate, initialPrevious: motionFrom },
  );
  const traitMenuState = useContextMenu();
  const traitTrigger = useContextMenuTrigger(traitMenuState, () => (
    traitMenu
      ? inspectorTraitMenuItems({
        kind: info.kind,
        hasValue: traitMenu.hasValue,
        hasTrait: info.hasTrait,
        traitText: info.trait?.text ?? null,
        canClear: traitMenu.canClear,
        onChange: () => onOpenPicker(info.pickerReq),
        onClear: traitMenu.onClear,
        onCopyName: () => { void copyTextToClipboard(info.name); },
        onCopyText: () => { if (info.trait?.text) void copyTextToClipboard(info.trait.text); },
      })
      : null
  ), { disabled: !traitMenu });
  const blockProps = timedTarget ? { 'data-insp-trait-block': info.kind } : { 'data-insp-preview': info.kind };
  if (motion.leaving) {
    return (
      <div className={`wb-insp-trait-block is-${info.kind} is-leaving`} {...blockProps} aria-hidden="true">
        <TraitInfoContent
          info={motion.leaving.info}
          active={false}
          creatureKlass={motion.leaving.creatureKlass}
          onOpenPicker={onOpenPicker}
          motionClass="is-leaving"
        />
      </div>
    );
  }
  const menuHandlers = traitMenu ? guardMenuTrigger(traitTrigger) : {};
  return (
    <>
      <div
        className={`wb-insp-trait-block is-${info.kind}${active ? ' is-active' : ''}${motion.stamping ? ' is-stamp' : ''}`}
        {...blockProps}
        {...menuHandlers}
      >
        <TraitInfoContent
          info={info}
          active={active}
          creatureKlass={creatureKlass}
          onOpenPicker={onOpenPicker}
          motionClass={motion.stamping ? 'is-stamp' : ''}
        />
      </div>
      {traitMenu ? traitMenuState.menu : null}
    </>
  );
}

function EmptySlotInspector({
  build, slot, slotIndex, number, hasSpec, onChooseSpec, onOpenPicker, onItemNoteChange,
}: {
  build: Build;
  slot: PartySlot;
  slotIndex: number;
  number: string;
  hasSpec: boolean;
  onChooseSpec?: () => void;
  onOpenPicker: (req: PickerRequest) => void;
  onItemNoteChange?: (key: string, value: string) => void;
}) {
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => {
    const items: ContextMenuEntry[] = [
      menuItem(
        'choose-creature',
        slot.creatureId ? 'Replace creature…' : 'Choose creature…',
        () => onOpenPicker({ kind: 'creature', slotIndex }),
        { icon: <Search size={12} /> },
      ),
    ];
    if (!hasSpec && onChooseSpec) {
      items.push(
        menuSeparator('spec'),
        menuItem('choose-spec', 'Choose specialization…', onChooseSpec, { icon: <Sparkles size={12} /> }),
      );
    }
    return items;
  });
  return (
    <>
      <div className="wb-insp" data-slot-index={slotIndex} {...guardMenuTrigger(trigger)}>
        <header className="wb-insp-head">
          <span className="wb-insp-kicker">Slot {number} · Inspector</span>
          <h3 className="wb-insp-title">{slot.creatureId ? 'Unknown creature' : 'Empty slot'}</h3>
          <p className="wb-insp-sub">
            {slot.creatureId
              ? 'Not in this data snapshot. Pick a replacement.'
              : 'Pick a creature.'}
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
        <SlotNoteEditor build={build} slotIndex={slotIndex} number={number} onNoteChange={onItemNoteChange} />
      </div>
      {menu.menu}
    </>
  );
}

function CreatureIdBlock({
  creature, effectiveKlass, rd, slot, slotIndex, slotSummary, onOpenPicker, onClearTrait,
}: {
  creature: Creature;
  effectiveKlass: string;
  rd: number | null;
  slot: PartySlot;
  slotIndex: number;
  slotSummary: string;
  onOpenPicker: (req: PickerRequest) => void;
  onClearTrait?: (kind: TraitSlotKind) => void;
}) {
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => inspectorCreatureMenuItems({
    canClearCreature: !!onClearTrait && !!slot.creatureId,
    canClearFusion: !!onClearTrait && !!slot.fusionId,
    onChangeCreature: () => onOpenPicker({ kind: 'creature', slotIndex }),
    onChangeFusion: () => onOpenPicker({ kind: 'fusion', slotIndex }),
    onChangeArtifactTrait: () => onOpenPicker({ kind: 'artifactTrait', slotIndex }),
    onClearCreature: () => onClearTrait?.('innate'),
    onClearFusion: () => onClearTrait?.('fused'),
    onCopyName: () => { void copyTextToClipboard(creature.name); },
    onCopySummary: () => { void copyTextToClipboard(slotSummary); },
  }));
  return (
    <>
      <div
        className="wb-insp-id"
        tabIndex={0}
        aria-label={`Slot ${pad2(slotIndex + 1)} ${creature.name} actions`}
        {...guardMenuTrigger(trigger)}
      >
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
        </div>
      </div>
      {menu.menu}
    </>
  );
}

function FusionSideBlock({
  slot, slotIndex, fusion, hasFusion, hasCreature, onOpenPicker, onClearTrait,
}: {
  slot: PartySlot;
  slotIndex: number;
  fusion: Creature | null;
  hasFusion: boolean;
  hasCreature: boolean;
  onOpenPicker: (req: PickerRequest) => void;
  onClearTrait?: (kind: TraitSlotKind) => void;
}) {
  const menu = useContextMenu();
  const changeFusion = () => {
    if (!hasCreature) onOpenPicker({ kind: 'creature', slotIndex });
    else onOpenPicker({ kind: 'fusion', slotIndex });
  };
  const trigger = useContextMenuTrigger(menu, () => inspectorFusionMenuItems({
    changeLabel: !hasCreature
      ? 'Choose creature…'
      : slot.fusionId ? 'Change fusion partner…' : 'Choose fusion partner…',
    hasFusionId: !!slot.fusionId,
    canClear: !!onClearTrait,
    canCopyName: !!(hasFusion && fusion),
    onChange: changeFusion,
    onClear: () => onClearTrait?.('fused'),
    onCopyName: () => { if (fusion) void copyTextToClipboard(fusion.name); },
  }));
  return (
    <>
      <div className="wb-insp-pair-side" tabIndex={0} aria-label="Fusion partner actions" {...guardMenuTrigger(trigger)}>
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
      {menu.menu}
    </>
  );
}

function GearLineBlock({
  slot, number, entries, onGoToTeam,
}: {
  slot: PartySlot;
  number: string;
  entries: ReturnType<typeof buildSlotSourceEntries>;
  onGoToTeam: (section?: string) => void;
}) {
  const gems = slot.gems.filter((g) => !!g.spellId).length;
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => inspectorGearMenuItems({
    onOpenArtifact: () => onGoToTeam('artifact'),
    onOpenNether: () => onGoToTeam('nether'),
    onOpenGems: () => onGoToTeam('gems'),
    onCopySummary: () => {
      void copyTextToClipboard(
        `Slot ${number} — ${gems} gems socketed${slot.nether.enabled ? ' · Nether blueprint on' : ''}`,
      );
    },
  }));
  return (
    <>
      <div
        className="wb-insp-gear-line"
        tabIndex={0}
        aria-label={`Slot ${number} gear summary actions`}
        {...guardMenuTrigger(trigger)}
      >
        <span><Gem size={12} aria-hidden="true" /> {gems} gems socketed</span>
        {slot.nether.enabled ? <span><Sparkles size={12} aria-hidden="true" /> Nether blueprint on</span> : null}
        <SourceChip
          entries={entries}
          role={`Slot ${number}`}
          title="Collected sources"
          placement="top"
        />
      </div>
      {menu.menu}
    </>
  );
}

function SlotNoteEditor({ build, slotIndex, number, onNoteChange }: {
  build: Build;
  slotIndex: number;
  number: string;
  onNoteChange?: (key: string, value: string) => void;
}) {
  const key = slotNoteKey('slot', slotIndex);
  const value = getItemNote(build, key);
  return (
    <section className="wb-insp-sec wb-insp-slot-note" aria-label="Slot note">
      <NoteField
        label={`Slot ${number} note`}
        value={value}
        rows={6}
        maxLength={500}
        onChange={(next) => onNoteChange?.(key, next)}
        placeholder="Why this creature is here, swap reminders, off-class gem intent…"
        hint="Playbook + Submit."
      />
    </section>
  );
}

const InspectorBody = React.memo(function InspectorBody({
  build, slot, slotIndex, activeTrait, hoverTrait, hoverSlot, data, index, motionCue,
  onOpenPicker, onItemNoteChange, onPersonalityChange, onClearTrait, onChooseSpec, hasSpec, onGoToTeam,
}: {
  build: Build;
  slot: PartySlot;
  slotIndex: number;
  activeTrait: TraitSlotKind;
  hoverTrait: { slotIndex: number; kind: TraitSlotKind } | null;
  hoverSlot: PartySlot | null;
  data: AppData;
  index: DataIndexes;
  motionCue?: InspectorMotionCue | null;
  onOpenPicker: (req: PickerRequest) => void;
  onItemNoteChange?: (key: string, value: string) => void;
  onPersonalityChange?: (value: string | null) => void;
  onClearTrait?: (slotIndex: number, kind: TraitSlotKind) => void;
  onChooseSpec?: () => void;
  hasSpec: boolean;
  onGoToTeam: (section?: string) => void;
}) {
  const number = pad2(slotIndex + 1);
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const hasFusion = !!creature && !!fusion && fusion.id !== creature.id;
  const effectiveKlass = creature ? effectiveCreatureClass(slot, index) ?? creature.klass ?? '' : '';
  const effectiveStats = effectiveBaseStats(slot, index);
  const slotSourceEntries = buildSlotSourceEntries(slot, data, index);

  const hoverValid = !!hoverTrait && !!hoverSlot;
  const targetSlotIndex = hoverValid && hoverTrait ? hoverTrait.slotIndex : slotIndex;
  const previewing = !!(hoverValid && hoverTrait && targetSlotIndex !== slotIndex);
  const previewKind = previewing && hoverTrait ? hoverTrait.kind : null;

  if (!creature) {
    return (
      <EmptySlotInspector
        build={build}
        slot={slot}
        slotIndex={slotIndex}
        number={number}
        hasSpec={hasSpec}
        onChooseSpec={onChooseSpec}
        onOpenPicker={onOpenPicker}
        onItemNoteChange={onItemNoteChange}
      />
    );
  }

  const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
  const rd = typeof creature.realmDepth === 'number' && Number.isFinite(creature.realmDepth) ? creature.realmDepth : null;
  const traitInfos = TRAIT_KINDS.map((kind) => resolveTraitInfo(slot, slotIndex, kind, index));
  const prevSlotForMotion = motionCue && motionCue.slotIndex === slotIndex && motionCue.slotId === slot.id
    ? motionCue.prevSlot
    : null;
  const prevStatsForMotion = prevSlotForMotion ? effectiveBaseStats(prevSlotForMotion, index) : null;
  const prevTraitInfosForMotion = prevSlotForMotion
    ? TRAIT_KINDS.map((kind) => resolveTraitInfo(prevSlotForMotion, slotIndex, kind, index))
    : null;
  const prevCreatureForMotion = prevSlotForMotion?.creatureId
    ? index.creatureById.get(prevSlotForMotion.creatureId) ?? null
    : null;
  const previewInfo = previewing && hoverTrait && hoverSlot
    ? resolveTraitInfo(hoverSlot, targetSlotIndex, hoverTrait.kind, index)
    : null;
  const previewCreature = previewing && hoverSlot?.creatureId
    ? index.creatureById.get(hoverSlot.creatureId) ?? null
    : null;
  const previewTraitKind = previewKind ?? activeTrait;
  const slotSummary = inspectorSlotSummary(slot, slotIndex, index);
  const clearTrait = onClearTrait ? (kind: TraitSlotKind) => onClearTrait(slotIndex, kind) : undefined;

  return (
    <div className="wb-insp" data-slot-index={slotIndex}>
      <header className="wb-insp-head">
        <span className="wb-insp-kicker">
          Slot {number} · Inspector{previewing ? ` · previewing Slot ${pad2(targetSlotIndex + 1)} ${previewTraitKind}` : ''}
        </span>
        <CreatureIdBlock
          creature={creature}
          effectiveKlass={effectiveKlass}
          rd={rd}
          slot={slot}
          slotIndex={slotIndex}
          slotSummary={slotSummary}
          onOpenPicker={onOpenPicker}
          onClearTrait={clearTrait}
        />
      </header>

      <section className="wb-insp-sec" aria-label="Stats">
        <div className="wb-insp-sec-head">
          <span className="wb-insp-sec-title">Base stats</span>
          <span className="wb-insp-sec-meta">{hasFusion && fusion ? `averaged with ${fusion.name}` : 'unfused'}</span>
        </div>
        {effectiveStats ? (
          <StatGrid stats={effectiveStats} fused={hasFusion} fromStats={prevStatsForMotion} />
        ) : (
          <p className="wb-insp-note"><Info size={12} aria-hidden="true" /> Base stats not documented.</p>
        )}
        <div className="wb-insp-personality">
          <div className="wb-insp-personality-head">
            <span className="wb-insp-personality-label-wrap">
              <span className="wb-insp-personality-label">Personality</span>
              <a
                className="wb-how-link"
                href={formulaCodexHref('stat-level-growth')}
                aria-label="How personalities change stat growth — open Codex Formulas"
              >
                How?
              </a>
            </span>
            <PersonalityPicker
              data={data}
              value={slot.personality ?? null}
              onChange={onPersonalityChange}
              slotIndex={slotIndex}
            />
          </div>
        </div>
      </section>

      <section className="wb-insp-sec" aria-label="Traits">
        <div className="wb-insp-sec-head">
          <span className="wb-insp-sec-title">Traits</span>
          <span className="wb-insp-sec-meta">Innate · Fused · Artifact</span>
        </div>
        {previewInfo ? (
          <div className="wb-insp-preview-wrap">
            <span className="wb-insp-preview-label">
              Previewing Slot {pad2(targetSlotIndex + 1)} · {previewTraitKind}
            </span>
            <TraitInfoBlock
              info={{ ...previewInfo, kicker: `${previewInfo.kicker} · previewing Slot ${pad2(targetSlotIndex + 1)}` }}
              active={false}
              creatureKlass={previewCreature?.klass}
              onOpenPicker={onOpenPicker}
            />
          </div>
        ) : null}
        <div className="wb-insp-traits-stack">
          {traitInfos.map((info, traitIdx) => {
            const prevInfo = prevTraitInfosForMotion?.[traitIdx] ?? null;
            const hasValue = info.kind === 'innate'
              ? !!slot.creatureId
              : info.kind === 'fused' ? !!slot.fusionId : !!slot.artifactTraitId;
            return (
              <TraitInfoBlock
                key={info.kind}
                info={info}
                active={info.kind === activeTrait}
                timedTarget
                animate
                creatureKlass={creature.klass}
                onOpenPicker={onOpenPicker}
                motionFrom={prevInfo ? {
                  identity: traitInfoIdentity(prevInfo),
                  value: { info: prevInfo, creatureKlass: prevCreatureForMotion?.klass },
                } : null}
                traitMenu={{
                  hasValue,
                  canClear: !!clearTrait && hasValue,
                  onClear: () => clearTrait?.(info.kind),
                }}
              />
            );
          })}
        </div>
      </section>

      <section className="wb-insp-sec" aria-label="Fusion pair">
        <div className="wb-insp-sec-head">
          <span className="wb-insp-sec-title">Fusion pair</span>
          <span className="wb-insp-sec-meta">
            {hasFusion ? 'fused' : 'unfused'}{artType ? ` · Artifact ${artType.name}` : ''}
          </span>
        </div>
        <div className="wb-insp-pair">
          <FusionSideBlock
            slot={slot}
            slotIndex={slotIndex}
            fusion={fusion}
            hasFusion={hasFusion}
            hasCreature
            onOpenPicker={onOpenPicker}
            onClearTrait={clearTrait}
          />
        </div>
        <GearLineBlock
          slot={slot}
          number={number}
          entries={slotSourceEntries}
          onGoToTeam={onGoToTeam}
        />
      </section>

      <SlotNoteEditor build={build} slotIndex={slotIndex} number={number} onNoteChange={onItemNoteChange} />
    </div>
  );
});

function sameBoxFocus(a: BoxFocus | null, b: BoxFocus | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.box === b.box && a.slotIndex === b.slotIndex && (a.itemId ?? null) === (b.itemId ?? null);
}

function sameHoverTarget(
  a: { slotIndex: number; kind: TraitSlotKind } | null | undefined,
  b: { slotIndex: number; kind: TraitSlotKind } | null | undefined,
): boolean {
  if (a == null || b == null) return (a ?? null) === (b ?? null) || (a == null && b == null);
  return a.slotIndex === b.slotIndex && a.kind === b.kind;
}

function samePulse(a: MaxPulse | null | undefined, b: MaxPulse | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.actionId === b.actionId && a.seq === b.seq && a.slotIndex === b.slotIndex;
}

function sameMotionCue(a: InspectorMotionCue | null | undefined, b: InspectorMotionCue | null | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.slotIndex === b.slotIndex && a.slotId === b.slotId && a.prevSlot === b.prevSlot;
}

function sameChecksFrom(
  a: InspectorPanelProps['motionChecksFrom'],
  b: InspectorPanelProps['motionChecksFrom'],
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.total === b.total && a.error === b.error && a.warning === b.warning && a.info === b.info;
}

function areInspectorPanelPropsEqual(prev: InspectorPanelProps, next: InspectorPanelProps): boolean {
  if (!sameBuildForWorkbench(prev.build, next.build)) return false;
  if (prev.data !== next.data || prev.index !== next.index) return false;
  if (prev.activeSlot !== next.activeSlot || prev.activeTrait !== next.activeTrait) return false;
  if (!sameMotionCue(prev.motionCue, next.motionCue)) return false;
  if (!sameChecksFrom(prev.motionChecksFrom, next.motionChecksFrom)) return false;
  if (prev.tab !== next.tab) return false;
  if (prev.issues !== next.issues) return false;
  if (!sameBoxFocus(prev.boxFocus ?? null, next.boxFocus ?? null)) return false;
  if ((prev.boxDetail != null) !== (next.boxDetail != null)) return false;
  if ((prev.boxSetupFirstRun ?? false) !== (next.boxSetupFirstRun ?? false)) return false;
  if (!samePulse(prev.boxPulse ?? null, next.boxPulse ?? null)) return false;
  if (prev.hasSpec !== next.hasSpec) return false;
  if (prev.advisorCount !== next.advisorCount) return false;
  const pendingPrev = !!prev.advisorHook.pending;
  const pendingNext = !!next.advisorHook.pending;
  if (pendingPrev !== pendingNext) return false;
  if (prev.tab === 'advisor' && prev.advisorHook !== next.advisorHook) return false;
  if (prev.hoverStore !== next.hoverStore) return false;
  if (!sameHoverTarget(prev.hoverTrait, next.hoverTrait)) return false;
  return true;
}

function InspectorPanelComponent({
  build, data, index, activeSlot, activeTrait, motionCue = null, motionChecksFrom = null, hoverTrait: hoverTraitProp, hoverStore, tab, onTabChange, onOpenPicker, onItemNoteChange, patchSlot,
  issues, slotIssues, onGoToIssue, issueQuickActions, onIssueQuickAction, issueGoLabel,
  advisorCount, advisorHook,
  onAdvisorApplyBuild, onGoToSlot, onGoToTeam, onOpenAdvisorPicker, onOpenCoverage, onOpenOptimizer, onOpenNumbers, onUndo,
  onChooseSpec, hasSpec, onCollapse, boxFocus = null, boxDetail = null, boxSetupFirstRun = false, boxPulse = null, onExitBoxFocus,
}: InspectorPanelProps) {
  void slotIssues;
  const hoverEnabled = !!hoverStore && hoverTraitProp === undefined && !(tab === 'inspector' && !!boxFocus && !!boxDetail);
  const subscribeHover = React.useCallback(
    (onChange: () => void) => (hoverEnabled && hoverStore ? hoverStore.subscribe(onChange) : NOOP_HOVER_SUBSCRIBE()),
    [hoverEnabled, hoverStore],
  );
  const getHoverSnapshot = React.useCallback(
    () => (hoverEnabled && hoverStore ? hoverStore.get() : NULL_HOVER_SNAPSHOT()),
    [hoverEnabled, hoverStore],
  );
  const storeHover = React.useSyncExternalStore(subscribeHover, getHoverSnapshot, getHoverSnapshot);
  const hoverTrait = hoverTraitProp !== undefined ? hoverTraitProp : storeHover;
  const advisorPending = !!advisorHook.pending;
  const safeSlotIndex = Math.max(0, Math.min(build.party.length - 1, activeSlot));
  const slot = build.party[safeSlotIndex];
  const activeTab: AsideTab = tab;
  const focusHeader = boxFocus ? boxFocusHeader(boxFocus, build, index) : null;
  const focusAcq = React.useMemo(() => {
    if (!boxFocus) return null;
    const box = boxFocus.box;
    if (!['spec', 'artifact', 'nether', 'gems', 'relics', 'cards', 'guilds'].includes(box)) return null;
    const scopedSlot = box === 'artifact' || box === 'nether' || box === 'gems'
      ? (boxFocus.slotIndex ?? safeSlotIndex)
      : undefined;
    return acquisitionProgressForBox(build, data, index, box as AcquisitionBoxKind, scopedSlot);
  }, [boxFocus, build, data, index, safeSlotIndex]);
  const checksRoll = useCountRoll(issues.length, { initialFrom: motionChecksFrom?.total ?? null });
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const onPersonalityChange = React.useMemo(() => (
    patchSlot
      ? (value: string | null) => patchSlot(safeSlotIndex, (s) => {
        if (!value) {
          const { personality: _drop, ...rest } = s;
          return rest;
        }
        return { ...s, personality: value };
      })
      : undefined
  ), [patchSlot, safeSlotIndex]);
  const onClearTrait = React.useMemo(() => (
    patchSlot
      ? (slotIndex: number, kind: TraitSlotKind) => {
        if (kind === 'innate') {
          patchSlot(slotIndex, (s) => ({ ...s, creatureId: null, fusionId: null }));
        } else if (kind === 'fused') {
          patchSlot(slotIndex, (s) => ({ ...s, fusionId: null }));
        } else {
          patchSlot(slotIndex, (s) => ({ ...s, artifactTraitId: null }));
        }
      }
      : undefined
  ), [patchSlot]);

  const onTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: AsideTab) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    const order: AsideTab[] = ['inspector', 'advisor', 'checks'];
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
      count: advisorPending
        ? (
          <span
            className="wb-tab-count is-pending"
            data-pending="true"
            aria-label="Advisor recommendations loading"
          >
            …
          </span>
        )
        : <span className={`wb-tab-count${advisorCount === 0 ? ' is-ok' : ''}`}>{advisorCount}</span>,
    },
    {
      id: 'checks', label: 'Checks', icon: <AlertTriangle size={13} aria-hidden="true" />,
      count: (
        <span
          key={`checks-${checksRoll.seq}`}
          className={`wb-tab-count${issues.length > 0 ? ' is-warn' : ' is-ok'}${checksRoll.roll ? ' is-roll is-pop' : ''}`}
        >
          {issues.length}
        </span>
      ),
    },
  ];

  return (
    <div className="wb-dock-panel wb-inspector-panel" role="region" aria-label="Inspector panel">
      <div className="wb-dock-tabbar">
        <div className="wb-dock-tabs" role="tablist" aria-label="Inspector, advisor and checks">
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
        {onCollapse ? (
          <button
            type="button"
            className="wb-dock-collapse"
            onClick={onCollapse}
            aria-label="Hide inspector panel"
            aria-expanded="true"
          >
            <PanelRightClose size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="wb-dock-body" id="wb-tabpanel" role="tabpanel" aria-labelledby={`wb-tab-${activeTab}`}>
        {activeTab === 'inspector' && boxFocus && boxDetail ? (
          <div className="wb-insp-focus" data-box-focus={boxFocus.box}>
            <div className="wb-insp-focus-bar">
              <button
                type="button"
                className="wb-insp-back"
                onClick={() => onExitBoxFocus?.()}
                aria-label={focusHeader?.backLabel ?? 'Back to creature'}
              >
                <ArrowLeft size={13} aria-hidden="true" />
                <span>{focusHeader?.backLabel ?? 'Back to creature'}</span>
              </button>
              <span className="wb-insp-focus-kicker">{focusHeader?.kicker}</span>
              {focusAcq && focusAcq.total > 0 ? (
                <span
                  className={`wb-insp-acq${focusAcq.done >= focusAcq.total ? ' is-done' : ''}`}
                  aria-label={`Acquisition checklist for this box: ${focusAcq.done} of ${focusAcq.total} done`}
                >
                  <ListChecks size={11} aria-hidden="true" /> Acquisition {focusAcq.done}/{focusAcq.total}
                </span>
              ) : null}
            </div>
            {boxDetail}
          </div>
        ) : null}
        {activeTab === 'inspector' && !(boxFocus && boxDetail) && slot ? (
          <InspectorBody
            key={`${safeSlotIndex}:${slot.id}`}
            build={build}
            slot={slot}
            slotIndex={safeSlotIndex}
            activeTrait={activeTrait}
            hoverTrait={hoverTrait}
            hoverSlot={hoverTrait ? build.party[hoverTrait.slotIndex] ?? null : null}
            data={data}
            index={index}
            motionCue={motionCue}
            onOpenPicker={onOpenPicker}
            onItemNoteChange={onItemNoteChange}
            onPersonalityChange={onPersonalityChange}
            onClearTrait={onClearTrait}
            onChooseSpec={onChooseSpec}
            hasSpec={hasSpec}
            onGoToTeam={onGoToTeam}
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
            motionFrom={motionChecksFrom}
            onGoToIssue={onGoToIssue}
            issueQuickActions={issueQuickActions}
            onIssueQuickAction={onIssueQuickAction}
            issueGoLabel={issueGoLabel}
          />
        ) : null}
      </div>
    </div>
  );
}

export const InspectorPanel = React.memo(InspectorPanelComponent, areInspectorPanelPropsEqual);
