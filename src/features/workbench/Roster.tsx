import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight, ChevronDown, ChevronUp, ClipboardPaste, Copy, CopyPlus, Eraser, Eye, FileText, Gem, GripVertical, Hammer,
  MoveRight, Pencil, Plus, RotateCcw, Sparkles, Trash2,
} from 'lucide-react';
import type {
  AppData, ArtifactPlan, Build, DataIndexes, PartySlot, RelicPlan, Trait, ValidationIssue,
} from '../../lib/types';
import { effectiveCreatureClass } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { CreatureSprite } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { personalityEffectText, personalityRuleOf } from '../../lib/personality';
import { PersonalityStatPair } from './PersonalityPicker';
import {
  HOVER_BRIDGE_RETRY_MS, HOVER_LEAVE_GRACE_MS, InfoTip, isPointNearTipCluster, useTipPosition,
  type TipLayout, type TipPoint,
} from '../../components/InfoTip';
import { prefersReducedMotionNow } from './animManifest';
import {
  classRailColors, railStyle, useChuteSwap, useIsoLayoutEffect, useStampCollapse, type SpriteSnapshot,
} from './motionPack';
import type { PickerRequest, TraitSlotKind } from './types';
import type { TraitSlotRef } from './workbenchHelpers';
import { buildPeekCardModel } from './peekModel';
import { GlossaryText } from './glossary';
import { SourcesBlock } from '../../components/SourceCard';
import {
  menuItem, menuSeparator, menuSubmenu, useContextMenu, useContextMenuTrigger, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { nextStepCueFromParty, type StepCue } from '../../lib/pickerFlow';
import { hasOpenMenu, isEscapeKeyEvent, isTypingTarget } from '../../lib/hotkeys';

export type { StepCue } from '../../lib/pickerFlow';

/** Context actions dispatched to the WorkbenchPage (clipboard / clear confirm stay page-owned). */
export type RosterContextAction =
  | { type: 'copy-slot'; slotIndex: number }
  | { type: 'paste-slot'; slotIndex: number }
  | { type: 'copy-gear'; slotIndex: number }
  | { type: 'paste-gear'; slotIndex: number }
  | { type: 'copy-gear-to'; from: number; to: number }
  | { type: 'swap-gear'; from: number; to: number }
  | { type: 'duplicate-slot'; from: number; to: number }
  | { type: 'move-slot'; from: number; to: number }
  | { type: 'swap-slot'; from: number; to: number }
  | { type: 'apply-artifact-empty'; slotIndex: number }
  | { type: 'reset-gems'; slotIndex: number }
  | { type: 'clear-gear'; slotIndex: number }
  | { type: 'clear-slot'; slotIndex: number }
  | { type: 'clear-trait'; slotIndex: number; kind: TraitSlotKind };

export interface RosterFlash {
  slotIndex: number;
  kind: TraitSlotKind;
  key: string;
}

export interface RosterProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  issues: ValidationIssue[];
  activeSlot: number;
  activeTrait: TraitSlotKind;
  flash: RosterFlash | null;
  /** Accepted for compatibility; trait hover preview is subscribed by the Inspector instead. */
  hoverTrait?: { slotIndex: number; kind: TraitSlotKind } | null;
  onSelectSlot: (slotIndex: number, kind?: TraitSlotKind) => void;
  onHoverTrait: (slotIndex: number, kind: TraitSlotKind | null) => void;
  onOpenPicker: (req: PickerRequest) => void;
  onReorderSlot: (from: number, to: number) => void;
  /** Sheet trait drag & drop: swap/move a trait slot with another trait slot (validation-driven). */
  onSwapTrait?: (from: TraitSlotRef, to: TraitSlotRef) => void;
  /** True when dropping `from` on `to` would produce a valid change (drag-over affordance). */
  canSwapTrait?: (from: TraitSlotRef, to: TraitSlotRef) => boolean;
  onChooseSpec?: () => void;
  hasSpec: boolean;
  /** Select the slot and show it in Inspector (never opens the creature replace picker). */
  onInspectCreature?: (slotIndex: number) => void;
  /** Select the slot, open Inspector and target this trait block (never opens a picker). */
  onInspectTrait?: (slotIndex: number, kind: TraitSlotKind) => void;
  /** Roster row/trait context-menu actions (copy/paste/swap gear, clear slot/trait). */
  onRosterAction?: (action: RosterContextAction) => void;
  /** Whether the slot / gear clipboard currently holds a payload (enables Paste items). */
  clipboard?: { slot: boolean; gear: boolean };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface SlotIssueCounts {
  errors: number;
  warnings: number;
  infos: number;
}

/** Per-slot issue counts (computed once per build change in the parent). */
export function slotIssueCountsMap(party: PartySlot[], issues: ValidationIssue[]): SlotIssueCounts[] {
  const out: SlotIssueCounts[] = party.map(() => ({ errors: 0, warnings: 0, infos: 0 }));
  for (const issue of issues) {
    if (issue.scope !== 'slot' || issue.slotIndex == null) continue;
    const bucket = out[issue.slotIndex];
    if (!bucket) continue;
    if (issue.severity === 'error') bucket.errors += 1;
    else if (issue.severity === 'warning') bucket.warnings += 1;
    else bucket.infos += 1;
  }
  return out;
}

/** True when the slot's artifact plan carries no configured artifact (type/tier/upgrades/slots). */
export function rosterArtifactPlanned(slot: PartySlot): boolean {
  if (slot.artifactTraitId) return true;
  const a: ArtifactPlan = slot.artifact;
  return !!a.typeId
    || (a.tier || 1) > 1
    || !!a.extraUpgrade
    || !!a.spellSlotId
    || a.statSlots.some(Boolean)
    || a.trickSlots.some(Boolean);
}

export type RosterBadgeKind = 'relic' | 'artifact' | 'nether' | 'gems';

/** Option D gear-rail cell kinds in display order (relic → artifact → nether → gems). */
export function rosterBadgeKinds(slot: PartySlot, slotIndex: number, relics: RelicPlan[]): RosterBadgeKind[] {
  const kinds: RosterBadgeKind[] = [];
  if (relics.some((r) => !!r.relicId && r.bearer === slotIndex)) kinds.push('relic');
  if (rosterArtifactPlanned(slot)) kinds.push('artifact');
  const netherEntries = slot.nether.traitIds.some(Boolean) || slot.nether.spellIds.some(Boolean) || (slot.nether.extraGemSlots || 0) > 0;
  if (slot.nether.enabled || netherEntries) kinds.push('nether');
  if (slot.gems.some((g) => !!g.spellId)) kinds.push('gems');
  return kinds;
}

export const MAX_EQUIP_FLASHES = 2;
/** Lifetime of a roster equip-flash element: shared 260ms frame highlight + margin. */
export const EQUIP_FLASH_MS = 320;
/** Hover-intent delay before a trait tile opens its peek / hover-compare preview. */
export const TRAIT_HOVER_INTENT_MS = 110;

/**
 * Cap concurrent one-shot equip highlights (default <=2) and stamp newly changed
 * slots with a fresh key so their shared `.motion-slot-equip-layer` replays. When
 * more slots change than the cap allows, the newly changed slots win; untouched
 * active flashes keep their existing key.
 */
export function capEquipFlashes(
  current: Readonly<Record<string, number>>,
  changed: readonly string[],
  stamp: number,
  max: number = MAX_EQUIP_FLASHES,
): Record<string, number> {
  const limit = Math.max(1, Math.floor(max));
  const ids: string[] = [];
  for (const id of [...Object.keys(current), ...changed]) {
    if (!ids.includes(id)) ids.push(id);
  }
  const kept = ids.slice(Math.max(0, ids.length - limit));
  const next: Record<string, number> = {};
  kept.forEach((id) => {
    const prev = current[id];
    const changedAt = changed.indexOf(id);
    next[id] = changedAt >= 0 ? Math.max(stamp + changedAt, (prev ?? 0) + 1) : (prev ?? stamp);
  });
  return next;
}

/**
 * One-shot cue target — uses the same fill sequence as Use & next:
 * for each slot in order: base creature → fusion creature → artifact trait.
 */
export function nextStepCue(build: Build): StepCue | null {
  return nextStepCueFromParty(build.party);
}

// ---------------------------------------------------------------------------
// Fixed peek card (full creature / trait / gear info; never shifts layout)
// ---------------------------------------------------------------------------

interface PeekState {
  slotIndex: number;
  /** Trait slot for trait-tile peeks; null for the creature-button peek (card only, no hover-compare). */
  kind: TraitSlotKind | null;
  /** Trigger element the portaled card is anchored to (re-measured on scroll/resize). */
  anchor: HTMLElement;
}

interface ClusterBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function pointInElementRect(el: HTMLElement | null | undefined, point: TipPoint): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0
    && point.x >= r.left - 1 && point.x <= r.right + 1
    && point.y >= r.top - 1 && point.y <= r.bottom + 1;
}

/** True when the point is over any element box or over a DOM descendant hit at that point. */
function pointOverElements(point: TipPoint | null, elements: Array<HTMLElement | null | undefined>): boolean {
  if (!point) return false;
  const els = elements.filter((el): el is HTMLElement => !!el);
  for (const el of els) if (pointInElementRect(el, point)) return true;
  if (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
    const hit = document.elementFromPoint(point.x, point.y);
    if (hit) return els.some((el) => el === hit || el.contains(hit));
  }
  return false;
}

function clusterBounds(elements: Array<HTMLElement | null | undefined>): ClusterBounds | null {
  const rects = elements
    .filter((el): el is HTMLElement => !!el)
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  if (rects.length === 0) return null;
  return {
    left: Math.min(...rects.map((r) => r.left)),
    top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)),
    bottom: Math.max(...rects.map((r) => r.bottom)),
  };
}

/** Elements that keep the hover-compare preview alive: tile, peek card, Inspector trait preview and glossary popups. */
function compareKeepElements(cmp: PeekState, peekPop: HTMLElement | null): HTMLElement[] {
  const els: HTMLElement[] = [cmp.anchor];
  if (peekPop) els.push(peekPop);
  if (typeof document === 'undefined') return els;
  const inspectorTrait = document.querySelector<HTMLElement>('.wb-insp-trait');
  if (inspectorTrait) els.push(inspectorTrait);
  document.querySelectorAll<HTMLElement>('.info-tip-pop.gloss-tip').forEach((el) => els.push(el));
  return els;
}

function PeekCard({
  slot, slotIndex, kind, data, index, layout, popRef, onPointerEnter, onPointerLeave,
}: {
  slot: PartySlot;
  slotIndex: number;
  kind: TraitSlotKind | null;
  data: AppData;
  index: DataIndexes;
  layout: TipLayout | null;
  popRef: React.RefObject<HTMLDivElement | null>;
  onPointerEnter: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerLeave: (event: React.PointerEvent<HTMLDivElement>) => void;
}) {
  const model = buildPeekCardModel(slot, slotIndex, kind, data, index);
  const style: React.CSSProperties = layout
    ? ({
      top: layout.pos.top,
      left: layout.pos.left,
      '--tip-max-w': `${layout.maxWidth}px`,
      '--tip-max-h': `${layout.maxHeight}px`,
    } as React.CSSProperties)
    : { visibility: 'hidden' };

  return (
    <div
      ref={popRef}
      className="info-tip-pop is-rich wb-peek"
      role="tooltip"
      data-peek-slot={slotIndex}
      data-peek-kind={kind ?? 'full'}
      style={style}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className="wb-peek-head">
        <span className="wb-peek-idx">{model.kicker}</span>
        <strong>{model.name}</strong>
        {model.meta ? <span className="wb-peek-meta">{model.meta}</span> : null}
      </div>
      {model.sections.map((section, sectionIndex) => {
        if (section.type === 'stats') {
          return (
            <div className="wb-peek-stats" aria-label="Base stats" key={`stats-${sectionIndex}`}>
              {section.stats.map((row) => (
                <span key={row.key}>{row.label} <b>{formatNumber(row.value)}</b></span>
              ))}
            </div>
          );
        }
        if (section.type === 'personality') {
          return (
            <div className="wb-peek-row" key={`personality-${sectionIndex}`}>
              <span className="wb-peek-k">{section.kicker}</span>
              <b>{section.name}</b>
              {section.effect ? <p>{section.effect}</p> : null}
            </div>
          );
        }
        if (section.type === 'trait') {
          return (
            <div className="wb-peek-row" key={`trait-${sectionIndex}`}>
              <span className="wb-peek-k">{section.kicker}</span>
              <b>
                {section.name}
                {section.doesNotStack ? <span className="wb-peek-nostack">Does not stack</span> : null}
              </b>
              <p><GlossaryText text={section.text} iconSize={11} /></p>
            </div>
          );
        }
        if (section.type === 'artifact') {
          return (
            <div className="wb-peek-row" key={`artifact-${sectionIndex}`}>
              {section.kicker ? <span className="wb-peek-k">{section.kicker}</span> : null}
              {section.name ? <b>{section.name}</b> : null}
              {section.statMods.length > 0 ? <p>{section.statMods.join(' · ')}</p> : null}
              {section.trickMods.length > 0 ? <p>{section.trickMods.join(' · ')}</p> : null}
              {section.trait ? (
                <>
                  <p>
                    <strong>Trait:</strong> {section.trait.name}
                    {section.trait.doesNotStack ? <span className="wb-peek-nostack">Does not stack</span> : null}
                  </p>
                  <p><GlossaryText text={section.trait.text} iconSize={11} /></p>
                </>
              ) : null}
              {section.spell ? <p>Spell: {section.spell}</p> : null}
            </div>
          );
        }
        if (section.type === 'nether') {
          return (
            <div className="wb-peek-row" key={`nether-${sectionIndex}`}>
              <span className="wb-peek-k">{section.kicker}</span>
              <b>{section.name}</b>
              {section.lines.map((line, lineIndex) => <p key={lineIndex}>{line}</p>)}
              {section.note ? <p>Note: {section.note}</p> : null}
            </div>
          );
        }
        if (section.type === 'gems') {
          return (
            <div className="wb-peek-row" key={`gems-${sectionIndex}`}>
              <span className="wb-peek-k">{section.kicker}</span>
              <ul className="wb-peek-gems">
                {section.lines.map((g, i) => (
                  <li key={i}><b>{g.spell}</b> T{g.tier}{g.props ? ` · ${g.props}` : ''}</li>
                ))}
              </ul>
            </div>
          );
        }
        return (
          <div className="wb-peek-row" key={`notes-${sectionIndex}`}>
            <span className="wb-peek-k">{section.kicker}</span>
            <p>{section.text}</p>
          </div>
        );
      })}
      {model.sources.length > 0 ? (
        <div className="wb-peek-sources">
          <SourcesBlock entries={model.sources} compact />
        </div>
      ) : null}
    </div>
  );
}

interface TraitSlotProps {
  kind: TraitSlotKind;
  /** Stable identity of the trait content; changes trigger the collapse + stamp motion. */
  motionKey: string;
  name: string;
  subline: string;
  tag?: string | null;
  cue?: boolean;
  active: boolean;
  empty?: boolean;
  missing?: boolean;
  noStack?: boolean;
  disabled?: boolean;
  /** Tile holds a movable trait: show the drag grip and allow drag/keyboard swap. */
  canDrag?: boolean;
  /** True while this tile is the drag source. */
  dragging?: boolean;
  /** Active trait drag hovering this tile: 'ok' same kind, 'bad' cross-kind. */
  dropState?: 'ok' | 'bad' | null;
  onActivate?: () => void;
  /** Explicit change affordance (the labelled Innate / Fused / Artifact button) opens the picker. */
  onChange: () => void;
  /** Square tile click: focus this trait in Inspector (never opens the picker). */
  onInspect: () => void;
  onHover: () => void;
  onPeek: (el: HTMLElement | null) => void;
  onTraitDragStart?: (e: ReactDragEvent<HTMLButtonElement>) => void;
  onTraitDragOver?: (e: ReactDragEvent<HTMLButtonElement>) => void;
  onTraitDrop?: (e: ReactDragEvent<HTMLButtonElement>) => void;
  onTraitDragEnd?: () => void;
  onTraitDragLeave?: () => void;
  /** Alt+Arrow Up/Down swaps this trait with the adjacent slot's same slot. */
  onSwapKey?: (direction: -1 | 1) => void;
  /** Roster row index + slot count for the context menu's Clear / Swap with slot submenu. */
  slotIndex?: number;
  slotCount?: number;
  onClear?: () => void;
  onSwapToSlot?: (targetSlotIndex: number) => void;
  canSwapWith?: (targetSlotIndex: number) => boolean;
}

interface TraitSlotDisplay {
  name: string;
  subline: string;
  tag: string | null;
  cue: boolean;
  empty: boolean;
  missing: boolean;
  noStack: boolean;
}

function TraitSlot({
  kind, motionKey, name, subline, tag, cue = false, active, empty = false, missing = false, noStack = false, disabled = false,
  canDrag = false, dragging = false, dropState = null,
  onActivate, onChange, onInspect, onHover, onPeek, onTraitDragStart, onTraitDragOver, onTraitDrop, onTraitDragEnd, onTraitDragLeave, onSwapKey,
  slotIndex = 0, slotCount = 0, onClear, onSwapToSlot, canSwapWith,
}: TraitSlotProps) {
  void onActivate;
  const display: TraitSlotDisplay = { name, subline, tag: tag ?? null, cue, empty, missing, noStack };
  const motion = useStampCollapse<TraitSlotDisplay>(motionKey, display);
  const shown = motion.leaving ?? display;
  const bodyMotion = motion.leaving ? ' is-leaving' : motion.stamping ? ' is-stamp' : '';
  const tileEmpty = shown.empty;
  const tileMissing = shown.missing;
  const tileCue = shown.cue;
  const traitMenu = useContextMenu();
  const traitTrigger = useContextMenuTrigger(traitMenu, () => {
    const items: ContextMenuEntry[] = [
      menuItem('inspect', 'Inspect', () => onInspect(), { icon: <Eye size={12} /> }),
      menuItem('change', 'Change…', () => onChange(), { icon: <Pencil size={12} /> }),
      menuItem('clear', 'Clear', () => onClear?.(), {
        icon: <Trash2 size={12} />, danger: true, disabled: !onClear || empty,
      }),
    ];
    const others = Array.from({ length: slotCount }, (_, i) => i).filter((i) => i !== slotIndex);
    if (others.length > 0 && onSwapToSlot) {
      items.push(menuSubmenu('swap-with', 'Swap with slot', others.map((to) => {
        const blocked = empty || !canDrag || (canSwapWith ? !canSwapWith(to) : false);
        return menuItem(`swap-${to}`, `Slot ${pad2(to + 1)}`, () => onSwapToSlot(to), {
          disabled: blocked,
          icon: <ArrowLeftRight size={12} />,
        });
      }), { disabled: empty }));
    }
    return items;
  });
  const kicker = kind === 'innate' ? 'Innate' : kind === 'fused' ? 'Fused' : 'Artifact';
  const draggable = canDrag && !!onTraitDragStart;
  const enterTimerRef = useRef<number | null>(null);
  const cancelHoverOpen = () => {
    if (enterTimerRef.current != null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
  };
  useEffect(() => () => {
    if (enterTimerRef.current != null) window.clearTimeout(enterTimerRef.current);
  }, []);
  const openHover = (el: HTMLElement) => {
    cancelHoverOpen();
    onHover();
    onPeek(el);
  };
  // Short hover-intent: crossing a neighbouring tile/edge on the way to the peek
  // card or Inspector must not hijack the open preview, while resting on a tile
  // opens it promptly.
  const scheduleHoverOpen = (el: HTMLElement) => {
    cancelHoverOpen();
    enterTimerRef.current = window.setTimeout(() => {
      enterTimerRef.current = null;
      onHover();
      onPeek(el);
    }, TRAIT_HOVER_INTENT_MS);
  };
  const closeHover = () => {
    cancelHoverOpen();
    onPeek(null);
  };
  return (
    <div
      className={`wb-tslot is-${kind}${active ? ' is-active' : ''}${tileEmpty ? ' is-empty' : ''}${tileMissing ? ' is-missing' : ''}${tileCue ? ' is-cue' : ''}${dragging ? ' is-dragging' : ''}${dropState ? ` is-drop-${dropState}` : ''}`}
      data-trait-slot={kind}
    >
      <span className={`wb-tslot-body${bodyMotion}`}>
        <span className="wb-tslot-head">
          <button
            type="button"
            className="wb-tslot-change"
            onClick={(e) => { e.stopPropagation(); cancelHoverOpen(); onChange(); }}
            aria-label={`Change ${kicker.toLowerCase()} trait — ${shown.name}`}
            draggable={false}
          >
            <span className="wb-tslot-kicker">{kicker}</span>
            <Pencil size={9} aria-hidden="true" />
          </button>
          {shown.tag ? <span className={`wb-tslot-tag${shown.tag === 'FUSE' ? ' is-fuse' : ''}${shown.tag === 'NEXT' ? ' is-next' : ''}`}>{shown.tag}</span> : null}
          {shown.noStack ? <span className="wb-tslot-tag is-warn">NS</span> : null}
          {draggable ? <span className="wb-tslot-grip" aria-hidden="true"><GripVertical size={10} /></span> : null}
        </span>
        <button
          type="button"
          className="wb-tslot-main"
          aria-pressed={active}
          aria-label={`Inspect ${kicker} trait: ${shown.name}${shown.subline ? ` — ${shown.subline}` : ''}${shown.noStack ? ' (does not stack)' : ''}${draggable ? '. Drag onto any valid trait slot, or press Alt plus Arrow Up or Down, to swap.' : ''}`}
          disabled={disabled}
          draggable={draggable}
          onClick={(e) => { e.stopPropagation(); cancelHoverOpen(); onInspect(); }}
          onMouseEnter={(e) => { scheduleHoverOpen(e.currentTarget); }}
          onMouseLeave={closeHover}
          onFocus={(e) => { openHover(e.currentTarget); }}
          onBlur={closeHover}
          onDragStart={draggable ? (e) => { cancelHoverOpen(); onTraitDragStart(e); } : undefined}
          onDragOver={onTraitDragOver}
          onDrop={onTraitDrop}
          onDragEnd={onTraitDragEnd}
          onDragLeave={onTraitDragLeave}
          onContextMenu={traitTrigger.onContextMenu}
          onPointerDown={(e) => { e.stopPropagation(); traitTrigger.onPointerDown(e); }}
          onClickCapture={traitTrigger.onClickCapture}
          onKeyDown={(e) => {
            traitTrigger.onKeyDown(e);
            if (!e.altKey || e.shiftKey || e.ctrlKey || e.metaKey || e.repeat || e.nativeEvent.isComposing || !onSwapKey) return;
            if (e.key === 'ArrowUp') { e.preventDefault(); onSwapKey(-1); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); onSwapKey(1); }
          }}
        >
          <span className="wb-tslot-name">{shown.name}</span>
          <span className="wb-tslot-sub">{shown.subline}</span>
        </button>
      </span>
      {traitMenu.menu}
      {active && canDrag && onSwapKey ? (
        <span className="wb-tslot-move" role="group" aria-label={`Swap ${kicker.toLowerCase()} trait with adjacent slot`}>
          <button
            type="button"
            className="wb-tslot-move-btn"
            aria-label={`Move ${kicker.toLowerCase()} trait to previous slot`}
            onClick={(e) => { e.stopPropagation(); cancelHoverOpen(); onSwapKey(-1); }}
          >
            <ChevronUp size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="wb-tslot-move-btn"
            aria-label={`Move ${kicker.toLowerCase()} trait to next slot`}
            onClick={(e) => { e.stopPropagation(); cancelHoverOpen(); onSwapKey(1); }}
          >
            <ChevronDown size={11} aria-hidden="true" />
          </button>
        </span>
      ) : null}
    </div>
  );
}

interface RosterRowProps {
  slot: PartySlot;
  slotIndex: number;
  data: AppData;
  index: DataIndexes;
  relics: RelicPlan[];
  selected: boolean;
  activeTrait: TraitSlotKind | null;
  counts: SlotIssueCounts;
  flashKind: TraitSlotKind | null;
  flashKey: string | null;
  cue: 'creature' | 'fused' | 'artifact' | null;
  slotCount: number;
  clipboardSlot: boolean;
  clipboardGear: boolean;
  onRosterAction?: (action: RosterContextAction) => void;
  onSwapTraitTo?: (from: TraitSlotRef, to: TraitSlotRef) => void;
  canSwapTrait?: (from: TraitSlotRef, to: TraitSlotRef) => boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  isFirst: boolean;
  isLast: boolean;
  equipKey: number | null;
  onSelectSlot: (slotIndex: number, kind?: TraitSlotKind) => void;
  onInspectCreature?: (slotIndex: number) => void;
  onInspectTrait?: (slotIndex: number, kind: TraitSlotKind) => void;
  onHoverTrait: (slotIndex: number, kind: TraitSlotKind | null) => void;
  onOpenPicker: (req: PickerRequest) => void;
  onReorderSlot: (from: number, to: number) => void;
  onPeek: (slotIndex: number, kind: TraitSlotKind | null, el: HTMLElement | null) => void;
  onClosePeek: () => void;
  onDragStart: (slotIndex: number, e: ReactDragEvent<HTMLElement>) => void;
  onDragOver: (slotIndex: number, e: ReactDragEvent<HTMLDivElement>) => void;
  onDrop: (slotIndex: number, e: ReactDragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  traitDrag: TraitSlotRef | null;
  traitOver: (TraitSlotRef & { ok: boolean }) | null;
  onTraitDragStart: (ref: TraitSlotRef, e: ReactDragEvent<HTMLButtonElement>) => void;
  onTraitDragOver: (ref: TraitSlotRef, e: ReactDragEvent<HTMLButtonElement>) => void;
  onTraitDrop: (ref: TraitSlotRef, e: ReactDragEvent<HTMLButtonElement>) => void;
  onTraitDragLeave: (ref: TraitSlotRef) => void;
  onTraitDragEnd: () => void;
  onSwapTraitKey: (ref: TraitSlotRef, direction: -1 | 1) => void;
}

const EMPTY_SLOT_COUNTS: SlotIssueCounts = Object.freeze({ errors: 0, warnings: 0, infos: 0 });

function areRosterRowPropsEqual(prev: RosterRowProps, next: RosterRowProps): boolean {
  if (prev.slot !== next.slot || prev.slotIndex !== next.slotIndex) return false;
  if (prev.data !== next.data || prev.index !== next.index || prev.relics !== next.relics) return false;
  if (prev.selected !== next.selected || prev.activeTrait !== next.activeTrait) return false;
  if (
    prev.counts.errors !== next.counts.errors
    || prev.counts.warnings !== next.counts.warnings
    || prev.counts.infos !== next.counts.infos
  ) return false;
  if (prev.flashKind !== next.flashKind || prev.flashKey !== next.flashKey || prev.cue !== next.cue) return false;
  if (prev.slotCount !== next.slotCount || prev.clipboardSlot !== next.clipboardSlot || prev.clipboardGear !== next.clipboardGear) return false;
  if (prev.onRosterAction !== next.onRosterAction || prev.onSwapTraitTo !== next.onSwapTraitTo || prev.canSwapTrait !== next.canSwapTrait) return false;
  if (
    prev.isDragging !== next.isDragging || prev.isDropTarget !== next.isDropTarget
    || prev.isFirst !== next.isFirst || prev.isLast !== next.isLast
  ) return false;
  if (prev.equipKey !== next.equipKey) return false;
  const dragPrev = prev.traitDrag && prev.traitDrag.slotIndex === prev.slotIndex ? prev.traitDrag.kind : null;
  const dragNext = next.traitDrag && next.traitDrag.slotIndex === next.slotIndex ? next.traitDrag.kind : null;
  if (dragPrev !== dragNext) return false;
  const overPrev = prev.traitOver && prev.traitOver.slotIndex === prev.slotIndex ? `${prev.traitOver.kind}:${prev.traitOver.ok}` : null;
  const overNext = next.traitOver && next.traitOver.slotIndex === next.slotIndex ? `${next.traitOver.kind}:${next.traitOver.ok}` : null;
  if (overPrev !== overNext) return false;
  if (prev.onSelectSlot !== next.onSelectSlot) return false;
  if (prev.onInspectCreature !== next.onInspectCreature) return false;
  if (prev.onInspectTrait !== next.onInspectTrait) return false;
  if (prev.onHoverTrait !== next.onHoverTrait) return false;
  if (prev.onOpenPicker !== next.onOpenPicker) return false;
  if (prev.onReorderSlot !== next.onReorderSlot) return false;
  if (prev.onPeek !== next.onPeek || prev.onClosePeek !== next.onClosePeek) return false;
  if (prev.onDragStart !== next.onDragStart || prev.onDragOver !== next.onDragOver || prev.onDrop !== next.onDrop || prev.onDragEnd !== next.onDragEnd) return false;
  if (
    prev.onTraitDragStart !== next.onTraitDragStart || prev.onTraitDragOver !== next.onTraitDragOver
    || prev.onTraitDrop !== next.onTraitDrop || prev.onTraitDragLeave !== next.onTraitDragLeave
    || prev.onTraitDragEnd !== next.onTraitDragEnd || prev.onSwapTraitKey !== next.onSwapTraitKey
  ) return false;
  return true;
}

const RosterRow = React.memo(function RosterRow({
  slot, slotIndex, data, index, relics, selected, activeTrait, counts, flashKind, flashKey, cue,
  slotCount, clipboardSlot, clipboardGear, onRosterAction, onSwapTraitTo, canSwapTrait,
  isDragging, isDropTarget, isFirst, isLast, onSelectSlot, onInspectCreature, onInspectTrait, onHoverTrait,
  onOpenPicker, onReorderSlot, onPeek, onClosePeek,
  onDragStart, onDragOver, onDrop, onDragEnd, equipKey,
  traitDrag, traitOver, onTraitDragStart, onTraitDragOver, onTraitDrop, onTraitDragLeave, onTraitDragEnd, onSwapTraitKey,
}: RosterRowProps) {
  void counts;
  const rowMenu = useContextMenu();
  const rowTrigger = useContextMenuTrigger(rowMenu, () => {
    const others = Array.from({ length: slotCount }, (_, i) => i).filter((i) => i !== slotIndex);
    const items: ContextMenuEntry[] = [
      menuItem('select', 'Select', () => onSelectSlot(slotIndex), { icon: <Eye size={12} /> }),
      menuSeparator(),
      menuItem('change-creature', 'Change creature…', openCreature, { icon: <Pencil size={12} /> }),
      menuItem('change-fusion', 'Change fusion…', openFusion),
      menuItem('change-artifact-trait', 'Change artifact trait…', openArtifactTrait),
      menuSeparator(),
      menuItem('copy-slot', 'Copy slot', () => onRosterAction?.({ type: 'copy-slot', slotIndex }), { icon: <Copy size={12} /> }),
      menuItem('paste-slot', 'Paste slot', () => onRosterAction?.({ type: 'paste-slot', slotIndex }), {
        icon: <ClipboardPaste size={12} />, disabled: !clipboardSlot,
      }),
      menuItem('copy-gear', 'Copy gear', () => onRosterAction?.({ type: 'copy-gear', slotIndex }), { icon: <Copy size={12} />, shortcut: 'Alt+C' }),
      menuItem('paste-gear', 'Paste gear', () => onRosterAction?.({ type: 'paste-gear', slotIndex }), {
        icon: <ClipboardPaste size={12} />, disabled: !clipboardGear, shortcut: 'Alt+V',
      }),
    ];
    if (others.length > 0) {
      items.push(menuSubmenu('slot-to', 'Move/Swap slot to', others.flatMap((to) => [
        menuItem(`duplicate-slot-${to}`, `Duplicate to Slot ${pad2(to + 1)}`, () => onRosterAction?.({ type: 'duplicate-slot', from: slotIndex, to }), {
          icon: <CopyPlus size={12} />,
        }),
        menuItem(`move-slot-${to}`, `Move to Slot ${pad2(to + 1)}`, () => onRosterAction?.({ type: 'move-slot', from: slotIndex, to }), {
          icon: <MoveRight size={12} />,
        }),
        menuItem(`swap-slot-${to}`, `Swap with Slot ${pad2(to + 1)}`, () => onRosterAction?.({ type: 'swap-slot', from: slotIndex, to }), {
          icon: <ArrowLeftRight size={12} />,
        }),
      ])));
      items.push(menuSubmenu('gear-to', 'Move/Swap gear to slot', others.flatMap((to) => [
        menuItem(`copy-gear-${to}`, `Copy gear to Slot ${pad2(to + 1)}`, () => onRosterAction?.({ type: 'copy-gear-to', from: slotIndex, to }), {
          icon: <Copy size={12} />,
        }),
        menuItem(`swap-gear-${to}`, `Swap gear with Slot ${pad2(to + 1)}`, () => onRosterAction?.({ type: 'swap-gear', from: slotIndex, to }), {
          icon: <ArrowLeftRight size={12} />,
        }),
      ])));
    }
    items.push(
      menuSeparator(),
      menuItem('apply-artifact', 'Apply artifact to empty slots', () => onRosterAction?.({ type: 'apply-artifact-empty', slotIndex }), {
        icon: <Sparkles size={12} />,
      }),
      menuItem('reset-gems', 'Reset Spell Gems…', () => onRosterAction?.({ type: 'reset-gems', slotIndex }), {
        danger: true, icon: <RotateCcw size={12} />,
      }),
      menuItem('clear-gear', 'Clear gear…', () => onRosterAction?.({ type: 'clear-gear', slotIndex }), {
        danger: true, icon: <Eraser size={12} />,
      }),
      menuSeparator(),
      menuItem('clear-slot', 'Clear slot…', () => onRosterAction?.({ type: 'clear-slot', slotIndex }), { danger: true, icon: <Trash2 size={12} /> }),
    );
    return items;
  });
  const number = pad2(slotIndex + 1);
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const hasFusion = !!creature && !!fusion && fusion.id !== creature.id;
  const fusionMissing = !!slot.fusionId && (!fusion || fusion.id === slot.creatureId);
  const effectiveKlass = creature ? effectiveCreatureClass(slot, index) ?? creature.klass ?? '' : '';
  const innateTrait: Trait | null = creature ? index.traitById.get(creature.traitId) ?? null : null;
  const fusedTrait: Trait | null = hasFusion && fusion ? index.traitById.get(fusion.traitId) ?? null : null;
  const artTrait: Trait | null = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
  const personalityRule = personalityRuleOf(data, slot.personality);

  const familyLine = creature ? (creature.family === creature.race ? creature.family : `${creature.family} · ${creature.race}`) : '';
  const rd = creature && typeof creature.realmDepth === 'number' && Number.isFinite(creature.realmDepth)
    ? `RD ${creature.realmDepth}`
    : '';
  const metaLine = [familyLine, rd].filter(Boolean).join(' · ');
  const netherOn = slot.nether.enabled;
  const netherEntries = slot.nether.traitIds.some(Boolean) || slot.nether.spellIds.some(Boolean) || (slot.nether.extraGemSlots || 0) > 0;
  const hasNotes = slot.notes.trim().length > 0;
  // Option D 2×2 gear micro-rail (relic bearer → artifact planned → nether blueprint → spell gem count).
  const relicPlan = relics.find((r) => !!r.relicId && r.bearer === slotIndex) ?? null;
  const relicName = relicPlan && relicPlan.relicId ? index.relicById.get(relicPlan.relicId)?.name ?? relicPlan.relicId : '';
  const artifactPlanned = rosterArtifactPlanned(slot);
  const gemCount = slot.gems.filter((g) => !!g.spellId).length;
  const badgeKinds = rosterBadgeKinds(slot, slotIndex, relics);
  const netherLabel = netherOn
    ? `Nether blueprint on${netherEntries ? ' — entries planned' : ''}`
    : 'Nether blueprint off — entries kept';

  const hover = (kind: TraitSlotKind) => () => onHoverTrait(slotIndex, kind);
  const peek = (kind: TraitSlotKind) => (el: HTMLElement | null) => onPeek(slotIndex, kind, el);

  const openCreature = () => { onClosePeek(); onOpenPicker({ kind: 'creature', slotIndex }); };
  const inspectCreature = () => {
    onClosePeek();
    if (onInspectCreature) onInspectCreature(slotIndex);
    else onSelectSlot(slotIndex);
  };
  const openFusion = () => {
    onClosePeek();
    if (!creature) {
      openCreature();
      return;
    }
    onOpenPicker({ kind: 'fusion', slotIndex });
  };
  const openArtifactTrait = () => { onClosePeek(); onOpenPicker({ kind: 'artifactTrait', slotIndex }); };
  const inspectTrait = (kind: TraitSlotKind) => {
    onClosePeek();
    if (onInspectTrait) onInspectTrait(slotIndex, kind);
    else onSelectSlot(slotIndex, kind);
  };

  // --- Workbench motion pack: sprite chute + class-color rail ---
  const primarySprite: SpriteSnapshot | null = creature
    ? { id: creature.id, name: creature.name, sprite: creature.sprite, klass: creature.klass }
    : null;
  const fusionSprite: SpriteSnapshot | null = hasFusion && fusion
    ? { id: fusion.id, name: fusion.name, sprite: fusion.sprite, klass: fusion.klass }
    : null;
  const primaryChute = useChuteSwap(primarySprite);
  const fusionChute = useChuteSwap(fusionSprite);
  // Option D: single primary-class rail (no split primary/fusion two-tone segment).
  const railColor = creature ? classRailColors(creature.klass, null, false).primary : null;

  // --- Trait slot content ---
  const innateName = creature
    ? (innateTrait?.name || creature.traitName || 'Innate trait')
    : (slot.creatureId ? 'Unknown creature' : 'No creature');
  const innateSub = creature ? (innateTrait?.doesNotStack ? 'innate · does not stack' : 'class trait') : '＋ Choose creature';

  let fusedName: string;
  let fusedSub: string;
  let fusedTag: string | null = null;
  let fusedEmpty = false;
  let fusedMissing = false;
  if (hasFusion && fusion) {
    fusedName = fusedTrait?.name || fusion.traitName || 'Fused trait';
    fusedSub = `via ${fusion.name}`;
    fusedTag = 'FUSE';
  } else if (fusionMissing) {
    fusedName = 'Partner missing';
    fusedSub = '＋ Choose a partner';
    fusedEmpty = true;
    fusedMissing = true;
  } else if (!creature) {
    fusedName = 'No creature';
    fusedSub = 'Pick a creature first';
    fusedEmpty = true;
  } else if (cue === 'fused') {
    fusedName = '＋ Fusion';
    fusedSub = 'Choose a partner';
    fusedTag = 'NEXT';
  } else {
    fusedName = '＋ Choose partner';
    fusedSub = 'inherits innate trait';
  }

  const artifactName = artTrait?.name ?? (slot.artifactTraitId ? 'Unknown trait' : 'Not set');
  const artifactSub = artTrait
    ? `T${slot.artifact.tier}${artType ? ` · ${artType.name.toLowerCase()}` : ' · artifact trait'}`
    : (slot.artifactTraitId ? 'missing in snapshot' : '＋ Choose trait');
  const artifactEmpty = !artTrait;
  const innateMotionKey = `innate|${slot.creatureId ?? 'none'}|${creature?.id ?? ''}|${innateName}`;
  const fusedMotionKey = `fused|${hasFusion && fusion ? fusion.id : (slot.fusionId ?? 'none')}|${fusedName}|${fusedMissing ? 'missing' : ''}`;
  const artifactMotionKey = `artifact|${slot.artifactTraitId ?? 'none'}|${artifactName}`;

  const traitWiring = (kind: TraitSlotKind, canDrag: boolean) => {
    const over = traitOver && traitOver.slotIndex === slotIndex && traitOver.kind === kind ? traitOver : null;
    return {
      canDrag,
      dragging: !!traitDrag && traitDrag.slotIndex === slotIndex && traitDrag.kind === kind,
      dropState: over ? (over.ok ? ('ok' as const) : ('bad' as const)) : null,
      onTraitDragStart: (e: ReactDragEvent<HTMLButtonElement>) => onTraitDragStart({ slotIndex, kind }, e),
      onTraitDragOver: (e: ReactDragEvent<HTMLButtonElement>) => onTraitDragOver({ slotIndex, kind }, e),
      onTraitDrop: (e: ReactDragEvent<HTMLButtonElement>) => onTraitDrop({ slotIndex, kind }, e),
      onTraitDragLeave: () => onTraitDragLeave({ slotIndex, kind }),
      onTraitDragEnd,
      onSwapKey: canDrag ? (dir: -1 | 1) => onSwapTraitKey({ slotIndex, kind }, dir) : undefined,
    };
  };

  return (
    <div
      className={`wb-row${selected ? ' is-selected' : ''}${creature ? '' : ' is-empty'}${isDragging ? ' is-dragging' : ''}${isDropTarget ? ' is-drop-target' : ''}${cue === 'creature' ? ' is-start' : ''}`}
      data-slot-index={slotIndex}
      data-slot-id={slot.id}
      data-selected={selected ? 'true' : undefined}
      aria-current={selected ? 'true' : undefined}
      onClick={() => { onSelectSlot(slotIndex); onClosePeek(); }}
      onContextMenu={rowTrigger.onContextMenu}
      onPointerDown={rowTrigger.onPointerDown}
      onKeyDown={rowTrigger.onKeyDown}
      onClickCapture={rowTrigger.onClickCapture}
      onDragOver={(e) => onDragOver(slotIndex, e)}
      onDrop={(e) => onDrop(slotIndex, e)}
    >
      {rowMenu.menu}
      {railColor ? (
        <span className="wb-row-classrail" aria-hidden="true" style={{ backgroundColor: railColor }} />
      ) : null}
      <div className="wb-row-main">
        <span
          className="wb-row-grip"
          draggable
          role="button"
          tabIndex={0}
          aria-label={`Reorder Slot ${number}. Drag, or press Alt+Arrow Up or Down.`}
          onClick={(e) => e.stopPropagation()}
          onDragStart={(e) => onDragStart(slotIndex, e)}
          onDragEnd={onDragEnd}
          onKeyDown={(e) => {
            if (!e.altKey || e.shiftKey || e.ctrlKey || e.metaKey || e.repeat || e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowUp' && slotIndex > 0) { e.preventDefault(); onReorderSlot(slotIndex, slotIndex - 1); }
            else if (e.key === 'ArrowDown' && !isLast) { e.preventDefault(); onReorderSlot(slotIndex, slotIndex + 1); }
          }}
        >
          <GripVertical size={13} aria-hidden="true" />
        </span>

        <div className="wb-row-creature-wrap">
          <button
            type="button"
            className="wb-row-creature"
            onClick={(e) => { e.stopPropagation(); inspectCreature(); }}
            onMouseEnter={(e) => onPeek(slotIndex, null, e.currentTarget)}
            onMouseLeave={() => onPeek(slotIndex, null, null)}
            onFocus={(e) => onPeek(slotIndex, null, e.currentTarget)}
            onBlur={() => onPeek(slotIndex, null, null)}
            aria-label={creature
              ? `Inspect Slot ${number} creature ${creature.name}${hasFusion && fusion ? ` fused with ${fusion.name}` : ''}`
              : `Inspect Slot ${number} — empty slot`}
          />
          <span className="wb-row-creature-view">
            <span className={`wb-row-sprite-wrap${creature || primaryChute.leaving ? '' : ' is-empty'}`}>
              {creature || primaryChute.leaving ? (
                <>
                  <span className="wb-row-sprite-sock">
                    {primaryChute.leaving ? (
                      <span key={`out-${primaryChute.seq}`} className="wb-row-chute-sprite is-exit" aria-hidden="true">
                        <CreatureSprite name={primaryChute.leaving.name} sprite={primaryChute.leaving.sprite} klass={primaryChute.leaving.klass} size="sm" />
                      </span>
                    ) : null}
                    {creature ? (
                      <span key={`in-${primaryChute.seq}`} className={`wb-row-chute-sprite${primaryChute.active ? ' is-enter' : ''}`}>
                        <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="sm" />
                      </span>
                    ) : null}
                  </span>
                  {hasFusion && fusion || fusionChute.leaving ? (
                    <span className="wb-row-fusion-sprite">
                      {fusionChute.leaving ? (
                        <span key={`out-${fusionChute.seq}`} className="wb-row-chute-sprite is-exit" aria-hidden="true">
                          <CreatureSprite name={fusionChute.leaving.name} sprite={fusionChute.leaving.sprite} klass={fusionChute.leaving.klass} size="xs" />
                        </span>
                      ) : null}
                      {hasFusion && fusion ? (
                        <span key={`in-${fusionChute.seq}`} className={`wb-row-chute-sprite${fusionChute.active ? ' is-enter' : ''}`}>
                          <CreatureSprite name={fusion.name} sprite={fusion.sprite} klass={fusion.klass} size="xs" />
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                  {equipKey != null ? <span key={equipKey} className="wb-row-sprite-equip motion-slot-equip-layer" aria-hidden="true" /> : null}
                </>
              ) : (
                <span className="wb-row-sprite-empty" aria-hidden="true"><Plus size={15} /></span>
              )}
            </span>
            <span className="wb-row-creature-text">
              {creature ? (
                <>
                  <span className="wb-row-name">
                    {effectiveKlass ? <GameIcon kind="class" id={effectiveKlass} size={12} label={effectiveKlass} /> : null}
                    <span className="wb-row-name-text">{creature.name}</span>
                  </span>
                  <span className="wb-row-meta">
                    <span className="wb-row-meta-text">{metaLine}</span>
                    {personalityRule ? (
                      <InfoTip
                        plain
                        placement="top"
                        className="wb-row-pers-wrap"
                        triggerClassName="wb-row-personality"
                        label={`Personality: ${personalityRule.name} (${personalityEffectText(personalityRule)})`}
                        content={`${personalityRule.name}: ${personalityEffectText(personalityRule)}`}
                      >
                        <PersonalityStatPair rule={personalityRule} />
                      </InfoTip>
                    ) : null}
                    {hasNotes ? (
                      <InfoTip
                        plain
                        placement="top"
                        className="wb-row-meta-note"
                        triggerClassName="c-meta-note"
                        label="Slot note exists"
                        content="Slot note exists"
                      >
                        <FileText size={11} aria-hidden="true" />
                      </InfoTip>
                    ) : null}
                  </span>
                </>
              ) : (
                <>
                  <span className="wb-row-name is-empty">
                    {slot.creatureId ? 'Unknown creature' : cue === 'creature' ? 'Start here · Choose a creature' : 'Choose a creature'}
                  </span>
                  <span className="wb-row-meta">
                    <span className="wb-row-meta-text">{slot.creatureId ? 'Not in this snapshot · opens Inspector' : 'Empty slot · opens Inspector'}</span>
                    {hasNotes ? (
                      <InfoTip
                        plain
                        placement="top"
                        className="wb-row-meta-note"
                        triggerClassName="c-meta-note"
                        label="Slot note exists"
                        content="Slot note exists"
                      >
                        <FileText size={11} aria-hidden="true" />
                      </InfoTip>
                    ) : null}
                  </span>
                </>
              )}
            </span>
            {badgeKinds.length > 0 ? (
              <span className="wb-row-gear" role="group" aria-label={`Slot ${number} gear`}>
                {badgeKinds.map((badgeKind) => {
                  if (badgeKind === 'relic' && relicPlan?.relicId) {
                    const label = `Relic bearer — ${relicName}`;
                    return (
                      <InfoTip
                        key={badgeKind}
                        plain
                        placement="top"
                        className="wb-gear-cell"
                        triggerClassName="wb-gear-badge is-relic"
                        label={label}
                        content={label}
                      >
                        <GameIcon kind="relic" id={relicPlan.relicId} size={12} decorative />
                      </InfoTip>
                    );
                  }
                  if (badgeKind === 'artifact') {
                    return (
                      <InfoTip
                        key={badgeKind}
                        plain
                        placement="top"
                        className="wb-gear-cell"
                        triggerClassName="wb-gear-badge is-artifact"
                        label="Artifact planned"
                        content="Artifact planned"
                      >
                        <Hammer size={11} aria-hidden="true" />
                      </InfoTip>
                    );
                  }
                  if (badgeKind === 'nether') {
                    return (
                      <InfoTip
                        key={badgeKind}
                        plain
                        placement="top"
                        className="wb-gear-cell"
                        triggerClassName={`wb-gear-badge ${netherOn ? 'is-nether-on' : 'is-nether-off'}`}
                        label={netherLabel}
                        content={netherLabel}
                      >
                        <Sparkles size={11} aria-hidden="true" />
                      </InfoTip>
                    );
                  }
                  if (badgeKind === 'gems' && gemCount > 0) {
                    const label = `${gemCount} Spell Gem${gemCount > 1 ? 's' : ''} socketed`;
                    return (
                      <InfoTip
                        key={badgeKind}
                        plain
                        placement="top"
                        className="wb-gear-cell"
                        triggerClassName="wb-gear-badge is-gems"
                        label={label}
                        content={label}
                      >
                        <Gem size={11} aria-hidden="true" />
                        <span className="wb-gear-count">{gemCount}</span>
                      </InfoTip>
                    );
                  }
                  return null;
                })}
              </span>
            ) : null}
          </span>
        </div>

        <div className="wb-row-traits" role="group" aria-label={`Slot ${number} trait slots`}>
          <TraitSlot
            kind="innate"
            motionKey={innateMotionKey}
            name={innateName}
            subline={innateSub}
            empty={!creature}
            missing={!!slot.creatureId && !creature}
            noStack={!!innateTrait?.doesNotStack}
            active={selected && activeTrait === 'innate'}
            onInspect={() => inspectTrait('innate')}
            onChange={openCreature}
            onHover={hover('innate')}
            onPeek={peek('innate')}
            slotIndex={slotIndex}
            slotCount={slotCount}
            onClear={slot.creatureId ? () => onRosterAction?.({ type: 'clear-trait', slotIndex, kind: 'innate' }) : undefined}
            canSwapWith={canSwapTrait ? (to) => canSwapTrait({ slotIndex, kind: 'innate' }, { slotIndex: to, kind: 'innate' }) : undefined}
            onSwapToSlot={onSwapTraitTo ? (to) => onSwapTraitTo({ slotIndex, kind: 'innate' }, { slotIndex: to, kind: 'innate' }) : undefined}
            {...traitWiring('innate', !!slot.creatureId && !!creature)}
          />
          <TraitSlot
            kind="fused"
            motionKey={fusedMotionKey}
            name={fusedName}
            subline={fusedSub}
            tag={fusedTag}
            cue={cue === 'fused'}
            empty={fusedEmpty}
            missing={fusedMissing}
            noStack={!!fusedTrait?.doesNotStack}
            active={selected && activeTrait === 'fused'}
            onInspect={() => inspectTrait('fused')}
            onChange={openFusion}
            onHover={hover('fused')}
            onPeek={peek('fused')}
            slotIndex={slotIndex}
            slotCount={slotCount}
            onClear={slot.fusionId ? () => onRosterAction?.({ type: 'clear-trait', slotIndex, kind: 'fused' }) : undefined}
            canSwapWith={canSwapTrait ? (to) => canSwapTrait({ slotIndex, kind: 'fused' }, { slotIndex: to, kind: 'fused' }) : undefined}
            onSwapToSlot={onSwapTraitTo ? (to) => onSwapTraitTo({ slotIndex, kind: 'fused' }, { slotIndex: to, kind: 'fused' }) : undefined}
            {...traitWiring('fused', hasFusion)}
          />
          <TraitSlot
            kind="artifact"
            motionKey={artifactMotionKey}
            name={artifactName}
            subline={artifactSub}
            tag={cue === 'artifact' ? 'NEXT' : null}
            cue={cue === 'artifact'}
            empty={artifactEmpty}
            missing={!!slot.artifactTraitId && !artTrait}
            noStack={!!artTrait?.doesNotStack}
            active={selected && activeTrait === 'artifact'}
            onInspect={() => inspectTrait('artifact')}
            onChange={openArtifactTrait}
            onHover={hover('artifact')}
            onPeek={peek('artifact')}
            slotIndex={slotIndex}
            slotCount={slotCount}
            onClear={slot.artifactTraitId ? () => onRosterAction?.({ type: 'clear-trait', slotIndex, kind: 'artifact' }) : undefined}
            canSwapWith={canSwapTrait ? (to) => canSwapTrait({ slotIndex, kind: 'artifact' }, { slotIndex: to, kind: 'artifact' }) : undefined}
            onSwapToSlot={onSwapTraitTo ? (to) => onSwapTraitTo({ slotIndex, kind: 'artifact' }, { slotIndex: to, kind: 'artifact' }) : undefined}
            {...traitWiring('artifact', !!slot.artifactTraitId)}
          />
        </div>

        <span className="wb-row-reorder" role="group" aria-label={`Reorder Slot ${number}`}>
          <button
            type="button"
            className="wb-row-reorder-btn"
            disabled={isFirst}
            aria-label={`Move Slot ${number} up`}
            onClick={(e) => { e.stopPropagation(); if (!isFirst) onReorderSlot(slotIndex, slotIndex - 1); }}
          >
            <ChevronUp size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="wb-row-reorder-btn"
            disabled={isLast}
            aria-label={`Move Slot ${number} down`}
            onClick={(e) => { e.stopPropagation(); if (!isLast) onReorderSlot(slotIndex, slotIndex + 1); }}
          >
            <ChevronDown size={12} aria-hidden="true" />
          </button>
        </span>

        {flashKind ? <span key={flashKey ?? `${flashKind}`} className={`wb-row-flash is-${flashKind}`} aria-hidden="true" /> : null}
      </div>
    </div>
  );
}, areRosterRowPropsEqual);

function sameFlash(a: RosterFlash | null, b: RosterFlash | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.slotIndex === b.slotIndex && a.kind === b.kind && a.key === b.key;
}

function areRosterPropsEqual(prev: RosterProps, next: RosterProps): boolean {
  if (prev.build.party !== next.build.party || prev.build.relics !== next.build.relics) return false;
  if (prev.data !== next.data || prev.index !== next.index || prev.issues !== next.issues) return false;
  if (prev.activeSlot !== next.activeSlot || prev.activeTrait !== next.activeTrait) return false;
  if (!sameFlash(prev.flash, next.flash)) return false;
  if (prev.hasSpec !== next.hasSpec) return false;
  if ((prev.onInspectCreature != null) !== (next.onInspectCreature != null)) return false;
  if ((prev.onInspectTrait != null) !== (next.onInspectTrait != null)) return false;
  if (prev.onSelectSlot !== next.onSelectSlot || prev.onHoverTrait !== next.onHoverTrait) return false;
  if (prev.onOpenPicker !== next.onOpenPicker || prev.onReorderSlot !== next.onReorderSlot) return false;
  if (prev.onSwapTrait !== next.onSwapTrait || prev.canSwapTrait !== next.canSwapTrait) return false;
  if (prev.onChooseSpec !== next.onChooseSpec) return false;
  if (prev.onRosterAction !== next.onRosterAction) return false;
  if ((prev.clipboard?.slot ?? false) !== (next.clipboard?.slot ?? false)) return false;
  if ((prev.clipboard?.gear ?? false) !== (next.clipboard?.gear ?? false)) return false;
  if (prev.onInspectCreature !== next.onInspectCreature || prev.onInspectTrait !== next.onInspectTrait) return false;
  return true;
}

function RosterComponent({
  build, data, index, issues, activeSlot, activeTrait, flash,
  onSelectSlot, onHoverTrait, onOpenPicker, onReorderSlot, onSwapTrait, canSwapTrait, onChooseSpec, hasSpec,
  onInspectCreature, onInspectTrait, onRosterAction, clipboard,
}: RosterProps) {
  const dragFromRef = useRef<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const activeSlotRef = useRef(activeSlot);
  activeSlotRef.current = activeSlot;
  const [railGeom, setRailGeom] = useState<{ top: number; height: number } | null>(null);
  const [railReady, setRailReady] = useState(false);
  const measureRail = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const row = list.querySelector<HTMLElement>(`[data-slot-index="${activeSlotRef.current}"]`);
    if (!row) return;
    const listRect = list.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const top = rowRect.top - listRect.top + list.scrollTop;
    const height = rowRect.height;
    setRailGeom((prev) => (
      prev && Math.abs(prev.top - top) < 0.5 && Math.abs(prev.height - height) < 0.5
        ? prev
        : { top, height }
    ));
  }, []);
  useIsoLayoutEffect(() => {
    measureRail();
  }, [measureRail, activeSlot, build.party]);
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setRailReady(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return undefined;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measureRail());
      ro.observe(list);
      const row = list.querySelector<HTMLElement>(`[data-slot-index="${activeSlot}"]`);
      if (row) ro.observe(row);
    }
    window.addEventListener('resize', measureRail);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measureRail);
    };
  }, [measureRail, activeSlot, build.party]);
  const [traitDrag, setTraitDrag] = useState<TraitSlotRef | null>(null);
  const traitDragRef = useRef<TraitSlotRef | null>(null);
  const swapValidityRef = useRef<Map<string, boolean>>(new Map());
  const [traitOver, setTraitOver] = useState<(TraitSlotRef & { ok: boolean }) | null>(null);
  const [peek, setPeek] = useState<PeekState | null>(null);
  const [compare, setCompare] = useState<PeekState | null>(null);
  const [equipFlashes, setEquipFlashes] = useState<Record<string, number>>({});
  const prevCreaturesRef = useRef<Record<string, string | null> | null>(null);
  const flashTimersRef = useRef<Record<string, number>>({});
  const equipFlashesRef = useRef<Record<string, number>>({});
  const flashSeqRef = useRef(0);
  const commitEquipFlashes = useCallback((next: Record<string, number>) => {
    equipFlashesRef.current = next;
    setEquipFlashes(next);
  }, []);
  const peekAnchorRef = useRef<HTMLElement | null>(null);
  const peekPopRef = useRef<HTMLDivElement | null>(null);
  const peekTimerRef = useRef<number | null>(null);
  const compareTimerRef = useRef<number | null>(null);
  const peekRef = useRef<PeekState | null>(null);
  const compareRef = useRef<PeekState | null>(null);
  const lastPointerRef = useRef<TipPoint | null>(null);
  const pointerLeftDocRef = useRef(false);
  const onHoverTraitRef = useRef(onHoverTrait);
  onHoverTraitRef.current = onHoverTrait;
  const onSelectSlotRef = useRef(onSelectSlot);
  onSelectSlotRef.current = onSelectSlot;
  const onOpenPickerRef = useRef(onOpenPicker);
  onOpenPickerRef.current = onOpenPicker;
  const onReorderSlotRef = useRef(onReorderSlot);
  onReorderSlotRef.current = onReorderSlot;
  const onSwapTraitRef = useRef(onSwapTrait);
  onSwapTraitRef.current = onSwapTrait;
  const canSwapTraitRef = useRef(canSwapTrait);
  canSwapTraitRef.current = canSwapTrait;
  const onInspectCreatureRef = useRef(onInspectCreature);
  onInspectCreatureRef.current = onInspectCreature;
  const onInspectTraitRef = useRef(onInspectTrait);
  onInspectTraitRef.current = onInspectTrait;
  const partyLengthRef = useRef(build.party.length);
  partyLengthRef.current = build.party.length;
  peekRef.current = peek;
  compareRef.current = compare;
  peekAnchorRef.current = peek?.anchor ?? null;

  const cancelPeekClose = useCallback(() => {
    if (peekTimerRef.current != null) {
      window.clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
    }
  }, []);

  const cancelCompareClose = useCallback(() => {
    if (compareTimerRef.current != null) {
      window.clearTimeout(compareTimerRef.current);
      compareTimerRef.current = null;
    }
  }, []);

  const clearCompareFor = useCallback((target: PeekState) => {
    const cur = compareRef.current;
    if (!cur || cur.slotIndex !== target.slotIndex || cur.kind !== target.kind || cur.anchor !== target.anchor) return;
    compareRef.current = null;
    setCompare((prev) => (prev && prev.slotIndex === cur.slotIndex && prev.kind === cur.kind && prev.anchor === cur.anchor ? null : prev));
    onHoverTraitRef.current(cur.slotIndex, null);
  }, []);

  const closePeekNow = useCallback(() => {
    cancelPeekClose();
    cancelCompareClose();
    peekRef.current = null;
    setPeek(null);
    const cur = compareRef.current;
    compareRef.current = null;
    setCompare((prev) => (prev ? null : prev));
    if (cur) onHoverTraitRef.current(cur.slotIndex, null);
  }, [cancelPeekClose, cancelCompareClose]);

  const schedulePeekClose = useCallback((target: PeekState) => {
    cancelPeekClose();
    const check = () => {
      peekTimerRef.current = null;
      const cur = peekRef.current;
      if (!cur || cur.slotIndex !== target.slotIndex || cur.kind !== target.kind || cur.anchor !== target.anchor) return;
      const point = lastPointerRef.current;
      const els = [cur.anchor, peekPopRef.current];
      if (!pointerLeftDocRef.current && point && pointOverElements(point, els)) return;
      if (!pointerLeftDocRef.current && point) {
        const bounds = clusterBounds(els);
        if (isPointNearTipCluster(point, bounds, null)) {
          peekTimerRef.current = window.setTimeout(check, HOVER_BRIDGE_RETRY_MS);
          return;
        }
      }
      peekRef.current = null;
      setPeek((prev) => (prev && prev.slotIndex === cur.slotIndex && prev.kind === cur.kind && prev.anchor === cur.anchor ? null : prev));
    };
    peekTimerRef.current = window.setTimeout(check, HOVER_LEAVE_GRACE_MS);
  }, [cancelPeekClose]);

  const clearCompareForRef = useRef(clearCompareFor);
  clearCompareForRef.current = clearCompareFor;
  const scheduleCompareClose = useCallback((target: PeekState) => {
    cancelCompareClose();
    const check = () => {
      compareTimerRef.current = null;
      const cur = compareRef.current;
      if (!cur || cur.slotIndex !== target.slotIndex || cur.kind !== target.kind || cur.anchor !== target.anchor) return;
      const point = lastPointerRef.current;
      const els = compareKeepElements(cur, cur.kind != null ? peekPopRef.current : null);
      if (!pointerLeftDocRef.current && point && pointOverElements(point, els)) return;
      if (!pointerLeftDocRef.current && point) {
        const bounds = clusterBounds(els);
        if (isPointNearTipCluster(point, bounds, null)) {
          compareTimerRef.current = window.setTimeout(check, HOVER_BRIDGE_RETRY_MS);
          return;
        }
      }
      clearCompareForRef.current(target);
    };
    compareTimerRef.current = window.setTimeout(check, HOVER_LEAVE_GRACE_MS);
  }, [cancelCompareClose]);

  const peekLayout = useTipPosition({
    open: !!peek,
    anchorRef: peekAnchorRef,
    popRef: peekPopRef,
    placement: 'right',
    // Keep the card edge inside the 4px trait-grid gap so travelling from a tile
    // into its peek never crosses over the neighbouring tile's hover target.
    gap: 3,
    padding: 8,
    deps: [peek?.slotIndex, peek?.anchor],
  });

  const counts = useMemo(() => slotIssueCountsMap(build.party, issues), [build.party, issues]);
  const cue = useMemo(() => nextStepCue(build), [build.party]); // eslint-disable-line react-hooks/exhaustive-deps

  // One-shot flat equip highlight when a slot's creature changes (not on first render).
  // At most two flashes run at once; reduced motion triggers none (shared motion CSS hides any).
  useEffect(() => {
    const prev = prevCreaturesRef.current;
    const next: Record<string, string | null> = {};
    for (const slot of build.party) next[slot.id] = slot.creatureId;
    if (prev) {
      const changed = build.party
        .filter((slot) => prev[slot.id] !== undefined && prev[slot.id] !== slot.creatureId && !!slot.creatureId)
        .map((slot) => slot.id);
      if (changed.length > 0) {
        if (prefersReducedMotionNow()) {
          for (const timer of Object.values(flashTimersRef.current)) window.clearTimeout(timer);
          flashTimersRef.current = {};
          if (Object.keys(equipFlashesRef.current).length > 0) commitEquipFlashes({});
        } else {
          flashSeqRef.current += 1;
          const stamp = Date.now() + flashSeqRef.current * 1000;
          const capped = capEquipFlashes(equipFlashesRef.current, changed, stamp);
          const changedSet = new Set(changed);
          for (const id of Object.keys(flashTimersRef.current)) {
            if (!(id in capped)) {
              window.clearTimeout(flashTimersRef.current[id]);
              delete flashTimersRef.current[id];
            }
          }
          for (const id of Object.keys(capped)) {
            if (!changedSet.has(id)) continue;
            if (flashTimersRef.current[id] != null) window.clearTimeout(flashTimersRef.current[id]);
            flashTimersRef.current[id] = window.setTimeout(() => {
              delete flashTimersRef.current[id];
              const cur = equipFlashesRef.current;
              if (!(id in cur)) return;
              const copy = { ...cur };
              delete copy[id];
              commitEquipFlashes(copy);
            }, EQUIP_FLASH_MS);
          }
          commitEquipFlashes(capped);
        }
      }
    }
    prevCreaturesRef.current = next;
  }, [build.party]);

  useEffect(() => () => {
    for (const timer of Object.values(flashTimersRef.current)) window.clearTimeout(timer);
    if (peekTimerRef.current != null) window.clearTimeout(peekTimerRef.current);
    if (compareTimerRef.current != null) window.clearTimeout(compareTimerRef.current);
  }, []);

  // Track pointer coordinates while the peek / hover-compare preview is active so the
  // pointer can travel from a trait tile into the peek card (or Inspector preview)
  // across the gap without the card or preview closing.
  useEffect(() => {
    if (!peek && !compare) return undefined;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointerLeftDocRef.current = false;
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      const target = event.target instanceof Element ? event.target : null;
      const curPeek = peekRef.current;
      if (curPeek) {
        const overPeek = !!target && (curPeek.anchor.contains(target) || !!peekPopRef.current?.contains(target));
        if (overPeek) cancelPeekClose();
        else if (peekTimerRef.current == null) schedulePeekClose(curPeek);
      }
      const curCmp = compareRef.current;
      if (curCmp) {
        const traitPeekOpen = peekRef.current?.kind != null;
        const overCmp = !!target && (
          curCmp.anchor.contains(target)
          || (traitPeekOpen && !!peekPopRef.current?.contains(target))
          || !!target.closest('.wb-insp-trait')
          || !!target.closest('.info-tip-pop.gloss-tip')
        );
        if (overCmp) cancelCompareClose();
        else if (compareTimerRef.current == null) scheduleCompareClose(curCmp);
      }
    };
    const onOut = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      if (event.relatedTarget != null) return;
      pointerLeftDocRef.current = true;
      const curPeek = peekRef.current;
      if (curPeek) schedulePeekClose(curPeek);
      const curCmp = compareRef.current;
      if (curCmp) scheduleCompareClose(curCmp);
    };
    const onBlur = () => {
      pointerLeftDocRef.current = true;
      const curPeek = peekRef.current;
      if (curPeek) schedulePeekClose(curPeek);
      const curCmp = compareRef.current;
      if (curCmp) scheduleCompareClose(curCmp);
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerout', onOut, true);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerout', onOut, true);
      window.removeEventListener('blur', onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peek, compare]);

  // Esc dismisses the hover peek and hover-compare preview without waiting for pointer leave.
  useEffect(() => {
    if (!peek && !compare) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEscapeKeyEvent(event) && !hasOpenMenu()) {
        closePeekNow();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peek, compare]);

  // Clicks outside the peek/Inspector preview dismiss the hover peek so it can never sit
  // over the next target (e.g. the dock handle); clicks inside keep nested glossary links usable.
  useEffect(() => {
    if (!peek && !compare) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target) {
        if (peekPopRef.current?.contains(target)) return;
        if (target.closest('.info-tip-pop')) return;
        if (target.closest('.wb-insp-trait') && compareRef.current) {
          cancelPeekClose();
          peekRef.current = null;
          setPeek(null);
          return;
        }
      }
      closePeekNow();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peek, compare]);

  const showPeek = useCallback((slotIndex: number, kind: TraitSlotKind | null, el: HTMLElement | null) => {
    if (!el) {
      const curPeek = peekRef.current;
      if (curPeek && curPeek.slotIndex === slotIndex && curPeek.kind === kind) schedulePeekClose(curPeek);
      if (kind != null) {
        const curCmp = compareRef.current;
        if (curCmp && curCmp.slotIndex === slotIndex && curCmp.kind === kind) scheduleCompareClose(curCmp);
      }
      return;
    }
    cancelPeekClose();
    pointerLeftDocRef.current = false;
    const next: PeekState = { slotIndex, kind, anchor: el };
    peekRef.current = next;
    setPeek((cur) => (cur && cur.slotIndex === slotIndex && cur.kind === kind && cur.anchor === el ? cur : next));
    if (kind != null) {
      cancelCompareClose();
      compareRef.current = next;
      setCompare((cur) => (cur && cur.slotIndex === slotIndex && cur.kind === kind && cur.anchor === el ? cur : next));
    }
  }, [schedulePeekClose, scheduleCompareClose, cancelPeekClose, cancelCompareClose]);

  const handlePeekPointerEnter = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    pointerLeftDocRef.current = false;
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    cancelPeekClose();
    const cur = peekRef.current;
    if (cur && cur.kind != null) {
      cancelCompareClose();
      if (!compareRef.current) {
        compareRef.current = cur;
        setCompare(cur);
        onHoverTraitRef.current(cur.slotIndex, cur.kind);
      }
    }
  }, [cancelPeekClose, cancelCompareClose]);

  const handlePeekPointerLeave = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    const curPeek = peekRef.current;
    if (curPeek) schedulePeekClose(curPeek);
    if (curPeek?.kind != null) {
      const curCmp = compareRef.current;
      if (curCmp) scheduleCompareClose(curCmp);
    }
  }, [schedulePeekClose, scheduleCompareClose]);

  const handleDragStart = useCallback((idx: number, e: ReactDragEvent<HTMLElement>) => {
    dragFromRef.current = idx;
    setDragFrom(idx);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(idx));
    } catch {
      // Synthetic events may not expose dataTransfer; state still carries the source.
    }
  }, []);
  const handleDragOver = useCallback((idx: number, e: ReactDragEvent<HTMLDivElement>) => {
    if (dragFromRef.current == null) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
    setDragOver((cur) => (cur === idx ? cur : idx));
  }, []);
  const handleDrop = useCallback((idx: number, e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const from = dragFromRef.current;
    dragFromRef.current = null;
    setDragFrom(null);
    setDragOver(null);
    if (from == null || from === idx) return;
    onReorderSlotRef.current(from, idx);
  }, []);
  const handleDragEnd = useCallback(() => {
    dragFromRef.current = null;
    setDragFrom(null);
    setDragOver(null);
  }, []);

  // --- Trait drag & drop (innate ↔ innate, fused ↔ fused, artifact ↔ artifact) ---
  const clearTraitDrag = useCallback(() => {
    traitDragRef.current = null;
    swapValidityRef.current.clear();
    setTraitDrag(null);
    setTraitOver(null);
  }, []);

  const handleTraitDragStart = useCallback((ref: TraitSlotRef, e: ReactDragEvent<HTMLButtonElement>) => {
    traitDragRef.current = ref;
    swapValidityRef.current.clear();
    setTraitDrag(ref);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', `trait:${ref.kind}:${ref.slotIndex}`);
    } catch {
      // Synthetic events may not expose dataTransfer; state still carries the source.
    }
  }, []);

  const handleTraitDragOver = useCallback((ref: TraitSlotRef, e: ReactDragEvent<HTMLButtonElement>) => {
    const from = traitDragRef.current;
    if (!from) return;
    e.preventDefault();
    e.stopPropagation();
    try { e.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
    if (from.slotIndex === ref.slotIndex && from.kind === ref.kind) {
      setTraitOver(null);
      return;
    }
    const cacheKey = `${from.slotIndex}:${from.kind}>${ref.slotIndex}:${ref.kind}`;
    let ok = swapValidityRef.current.get(cacheKey);
    if (ok === undefined) {
      ok = canSwapTraitRef.current ? canSwapTraitRef.current(from, ref) : from.kind === ref.kind;
      swapValidityRef.current.set(cacheKey, ok);
    }
    setTraitOver((cur) => (
      cur && cur.slotIndex === ref.slotIndex && cur.kind === ref.kind && cur.ok === ok
        ? cur
        : { ...ref, ok }
    ));
  }, []);

  const handleTraitDrop = useCallback((ref: TraitSlotRef, e: ReactDragEvent<HTMLButtonElement>) => {
    const from = traitDragRef.current;
    if (!from) return;
    e.preventDefault();
    e.stopPropagation();
    clearTraitDrag();
    onSwapTraitRef.current?.(from, ref);
  }, [clearTraitDrag]);

  const handleTraitDragLeave = useCallback((ref: TraitSlotRef) => {
    setTraitOver((cur) => (cur && cur.slotIndex === ref.slotIndex && cur.kind === ref.kind ? null : cur));
  }, []);

  const handleSwapTraitKey = useCallback((ref: TraitSlotRef, direction: -1 | 1) => {
    const target = ref.slotIndex + direction;
    if (target < 0 || target >= partyLengthRef.current) return;
    onSwapTraitRef.current?.(ref, { slotIndex: target, kind: ref.kind });
  }, []);

  const handleSelectSlot = useCallback((slotIndex: number, kind?: TraitSlotKind) => {
    onSelectSlotRef.current(slotIndex, kind);
  }, []);
  const handleHoverTrait = useCallback((slotIndex: number, kind: TraitSlotKind | null) => {
    onHoverTraitRef.current(slotIndex, kind);
  }, []);
  const handleOpenPicker = useCallback((req: PickerRequest) => {
    onOpenPickerRef.current(req);
  }, []);
  const handleReorderSlot = useCallback((from: number, to: number) => {
    onReorderSlotRef.current(from, to);
  }, []);
  const handleInspectCreature = useCallback((slotIndex: number) => {
    const inspect = onInspectCreatureRef.current;
    if (inspect) inspect(slotIndex);
    else onSelectSlotRef.current(slotIndex);
  }, []);
  const handleInspectTrait = useCallback((slotIndex: number, kind: TraitSlotKind) => {
    const inspect = onInspectTraitRef.current;
    if (inspect) inspect(slotIndex, kind);
    else onSelectSlotRef.current(slotIndex, kind);
  }, []);
  const handleSwapTraitTo = useCallback((from: TraitSlotRef, to: TraitSlotRef) => {
    onSwapTraitRef.current?.(from, to);
  }, []);
  const canSwapTraitForMenu = useCallback((from: TraitSlotRef, to: TraitSlotRef) => {
    const fn = canSwapTraitRef.current;
    return fn ? fn(from, to) : from.kind === to.kind;
  }, []);

  /** Roster keyboard: ↑↓ selects the previous/next slot (focus follows), Enter opens its Inspector. */
  const handleRosterListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (isTypingTarget(e.target)) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    const row = target?.closest<HTMLElement>('[data-slot-index]') ?? null;
    if (!row || !e.currentTarget.contains(row)) return;
    const current = Number(row.getAttribute('data-slot-index'));
    if (!Number.isFinite(current)) return;
    const len = partyLengthRef.current;
    const next = Math.max(0, Math.min(len - 1, current + (e.key === 'ArrowDown' ? 1 : -1)));
    if (next === current) return;
    e.preventDefault();
    onSelectSlotRef.current(next);
    const btn = e.currentTarget.querySelector<HTMLElement>(`[data-slot-index="${next}"] .wb-row-creature`);
    btn?.focus();
  };

  const peekSlot = peek ? build.party[peek.slotIndex] : null;

  return (
    <section className="wb-roster" aria-label="Party roster">
      {!hasSpec && onChooseSpec ? (
        <button type="button" className="wb-roster-spec-cue" onClick={onChooseSpec}>
          <Sparkles size={13} aria-hidden="true" />
          <span><strong>Choose a specialization</strong> — sets perks, Anointments and checks.</span>
          <span className="wb-roster-spec-cue-cta">Choose →</span>
        </button>
      ) : null}

      <div className="wb-roster-list-wrap">
        <span
          className={`wb-roster-rail${railReady ? '' : ' is-instant'}`}
          aria-hidden="true"
          data-rail-slot={activeSlot}
          style={railGeom ? railStyle(railGeom.top, railGeom.height) : undefined}
        />
        <div ref={listRef} className="wb-roster-list" role="list" aria-label="Slots" onKeyDown={handleRosterListKeyDown}>
          {build.party.map((slot, idx) => {
          const flashHere = flash && flash.slotIndex === idx ? flash : null;
          return (
            <div key={slot.id} role="listitem">
              <RosterRow
                slot={slot}
                slotIndex={idx}
                data={data}
                index={index}
                relics={build.relics}
                selected={activeSlot === idx}
                activeTrait={activeSlot === idx ? activeTrait : null}
                counts={counts[idx] ?? EMPTY_SLOT_COUNTS}
                flashKind={flashHere?.kind ?? null}
                flashKey={flashHere?.key ?? null}
                cue={cue && cue.slotIndex === idx ? cue.kind : null}
                slotCount={build.party.length}
                clipboardSlot={!!clipboard?.slot}
                clipboardGear={!!clipboard?.gear}
                onRosterAction={onRosterAction}
                onSwapTraitTo={handleSwapTraitTo}
                canSwapTrait={canSwapTraitForMenu}
                isDragging={dragFrom === idx}
                isDropTarget={dragOver === idx && dragFrom != null && dragFrom !== idx}
                isFirst={idx === 0}
                isLast={idx === build.party.length - 1}
                equipKey={equipFlashes[slot.id] ?? null}
                onSelectSlot={handleSelectSlot}
                onInspectCreature={handleInspectCreature}
                onInspectTrait={handleInspectTrait}
                onHoverTrait={handleHoverTrait}
                onOpenPicker={handleOpenPicker}
                onReorderSlot={handleReorderSlot}
                onPeek={showPeek}
                onClosePeek={closePeekNow}
                onDragStart={handleDragStart}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onDragEnd={handleDragEnd}
                traitDrag={traitDrag}
                traitOver={traitOver}
                onTraitDragStart={handleTraitDragStart}
                onTraitDragOver={handleTraitDragOver}
                onTraitDrop={handleTraitDrop}
                onTraitDragLeave={handleTraitDragLeave}
                onTraitDragEnd={clearTraitDrag}
                onSwapTraitKey={handleSwapTraitKey}
              />
            </div>
          );
          })}
        </div>
      </div>

      {peek && peekSlot && typeof document !== 'undefined'
        ? createPortal(
          <PeekCard
            slot={peekSlot}
            slotIndex={peek.slotIndex}
            kind={peek.kind}
            data={data}
            index={index}
            layout={peekLayout}
            popRef={peekPopRef}
            onPointerEnter={handlePeekPointerEnter}
            onPointerLeave={handlePeekPointerLeave}
          />,
          document.body,
        )
        : null}
    </section>
  );
}

export const Roster = React.memo(RosterComponent, areRosterPropsEqual);

export { RosterRow };
