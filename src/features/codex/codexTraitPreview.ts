/* Pure helpers for the floating Codex trait preview: trigger eligibility/delay,
   whole-row placement that never covers the hovered row, and the visible source label. */
import { evidenceKind, sourceLabel, type EvidenceKind, type SourceLabel } from '../../lib/sourceLabels';
import type { SourceClaim } from '../../lib/types';

export const TRAIT_PREVIEW_DELAY_MS = 120;
export const TRAIT_PREVIEW_CLOSE_DELAY_MS = 150;
/** Extra tolerance around the row+card cluster while the pointer crosses the gap. */
export const TRAIT_PREVIEW_HOVER_MARGIN = 8;
export const TRAIT_PREVIEW_CARD_WIDTH = 388;
export const TRAIT_PREVIEW_GAP = 8;
export const TRAIT_PREVIEW_MARGIN = 12;

export type TraitPreviewTriggerKind = 'mouse' | 'pen' | 'keyboard' | 'touch';

/** Delay before opening, or null when the trigger should never open a hover preview (touch). */
export function traitPreviewOpenDelay(kind: TraitPreviewTriggerKind): number | null {
  if (kind === 'touch') return null;
  if (kind === 'keyboard') return 0;
  return TRAIT_PREVIEW_DELAY_MS;
}

export function previewTriggerKindForPointer(pointerType: string | null | undefined): TraitPreviewTriggerKind {
  const value = String(pointerType ?? '').toLowerCase();
  if (value === 'touch') return 'touch';
  if (value === 'pen') return 'pen';
  return 'mouse';
}

/** Keyboard focus opens the preview; focus caused by touch/pen taps or mouse clicks does not. */
export function previewTriggerKindForFocus(
  lastPointerType: 'mouse' | 'touch' | 'pen',
  focusVisible: boolean,
): TraitPreviewTriggerKind | null {
  if (lastPointerType === 'touch' || lastPointerType === 'pen') return null;
  return focusVisible ? 'keyboard' : null;
}

export interface TraitPreviewAnchor {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface TraitPreviewPoint {
  x: number;
  y: number;
}

/**
 * True when the pointer is over the hovered row/card or inside the bridge
 * corridor covering both. Keeps the passive Codex trait preview open while the
 * pointer travels slowly off the row and rests on the card; once the pointer
 * leaves that cluster the delayed close can fire.
 */
export function isPointNearTraitPreviewCluster(
  point: TraitPreviewPoint | null | undefined,
  row: TraitPreviewAnchor | null | undefined,
  card: TraitPreviewAnchor | null | undefined,
  margin = TRAIT_PREVIEW_HOVER_MARGIN,
): boolean {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  const rects = [row, card].filter((rect): rect is TraitPreviewAnchor => rect != null);
  if (rects.length === 0) return false;
  const left = Math.min(...rects.map((rect) => rect.left)) - margin;
  const right = Math.max(...rects.map((rect) => rect.right)) + margin;
  const top = Math.min(...rects.map((rect) => rect.top)) - margin;
  const bottom = Math.max(...rects.map((rect) => rect.bottom)) + margin;
  return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
}

export interface TraitPreviewPosition {
  left: number;
  top: number;
  placement: 'top' | 'bottom';
  /** Available height when the card must shrink to stay clear of the hovered row. */
  maxHeight?: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/** True when two viewport-space rectangles share any area. */
export function traitPreviewRectsOverlap(a: TraitPreviewAnchor, b: TraitPreviewAnchor): boolean {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0.01 && height > 0.01;
}

/**
 * Place the passive preview card under the hovered row when it fits, otherwise flip above it.
 * The card is clamped horizontally inside the viewport (margin) and is guaranteed to never
 * overlap the anchor row vertically: if neither side fits the full card, it chooses the roomier
 * side and returns a maxHeight that shrinks the card clear of the row instead of covering it.
 */
export function computeTraitPreviewPosition(input: {
  anchor: TraitPreviewAnchor;
  card: { width: number; height: number };
  viewport: { width: number; height: number };
  margin?: number;
  gap?: number;
}): TraitPreviewPosition {
  const margin = Math.max(0, input.margin ?? TRAIT_PREVIEW_MARGIN);
  const gap = Math.max(0, input.gap ?? TRAIT_PREVIEW_GAP);
  const cardWidth = Math.max(0, Number.isFinite(input.card.width) ? input.card.width : 0);
  const cardHeight = Math.max(0, Number.isFinite(input.card.height) ? input.card.height : 0);
  const viewportWidth = Math.max(0, input.viewport.width);
  const viewportHeight = Math.max(0, input.viewport.height);

  const maxLeft = Math.max(margin, viewportWidth - cardWidth - margin);
  const left = clamp(input.anchor.left, margin, maxLeft);

  const spaceBelow = viewportHeight - margin - (input.anchor.bottom + gap);
  const spaceAbove = (input.anchor.top - gap) - margin;
  let placement: 'top' | 'bottom';
  if (spaceBelow >= cardHeight) placement = 'bottom';
  else if (spaceAbove >= cardHeight) placement = 'top';
  else placement = spaceBelow >= spaceAbove ? 'bottom' : 'top';

  if (placement === 'bottom') {
    const top = input.anchor.bottom + gap;
    const available = Math.max(0, viewportHeight - margin - top);
    if (available < cardHeight) {
      return {
        left: Math.round(left),
        top: Math.round(top),
        placement,
        maxHeight: Math.max(0, Math.floor(available)),
      };
    }
    return { left: Math.round(left), top: Math.round(top), placement };
  }

  const available = Math.max(0, input.anchor.top - gap - margin);
  if (available < cardHeight) {
    const top = input.anchor.top - gap - available;
    return {
      left: Math.round(left),
      top: Math.round(top),
      placement,
      maxHeight: Math.max(0, Math.floor(available)),
    };
  }
  return {
    left: Math.round(left),
    top: Math.round(input.anchor.top - gap - cardHeight),
    placement,
  };
}

export interface TraitPreviewSourceInfo {
  label: SourceLabel;
  tone: EvidenceKind;
}

/** Visible Game / Wiki / Game + Wiki / Unknown label for a trait's text provenance. */
export function traitPreviewSource(
  info: { textConfidence?: string | null; acquisition?: readonly SourceClaim[] | null } | null | undefined,
): TraitPreviewSourceInfo {
  const confidence = typeof info?.textConfidence === 'string' ? info.textConfidence.trim() : '';
  const evidence = confidence
    ? confidence
    : (info?.acquisition ?? []).map((claim) => claim?.evidence).filter(Boolean).join(' ');
  const tone = evidenceKind(evidence);
  return { label: sourceLabel(evidence), tone };
}

/** The full trait rule text, or null when the snapshot has no documented text. */
export function traitPreviewText(trait: { text?: string | null } | null | undefined): string | null {
  const text = typeof trait?.text === 'string' ? trait.text.trim() : '';
  return text || null;
}

export function traitPreviewHasName(name: string | null | undefined): boolean {
  return typeof name === 'string' && name.trim().length > 0;
}
