import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  TRAIT_PREVIEW_CLOSE_DELAY_MS, TRAIT_PREVIEW_DELAY_MS, TRAIT_PREVIEW_GAP, TRAIT_PREVIEW_HOVER_MARGIN,
  computeTraitPreviewPosition, isPointNearTraitPreviewCluster, previewTriggerKindForFocus,
  previewTriggerKindForPointer, traitPreviewHasName, traitPreviewOpenDelay,
  traitPreviewRectsOverlap, traitPreviewSource, traitPreviewText,
  type TraitPreviewAnchor,
} from './codexTraitPreview';
import { Highlight, TextConfidence, Disclosure } from './CodexBits';
import { TraitPreviewCard } from './CodexTraitPreviewView';
import { normalizeCodexClaims } from './codexUtils';
import type { SourceClaim } from '../../lib/types';

const claim = (evidence: string): SourceClaim => ({
  kind: 'mission', label: 'A mission', evidence, confidence: 'verified',
});

const cardRect = (pos: { left: number; top: number; maxHeight?: number }, naturalHeight: number): TraitPreviewAnchor => {
  const height = pos.maxHeight != null ? Math.min(naturalHeight, pos.maxHeight) : naturalHeight;
  return { left: pos.left, top: pos.top, right: pos.left + 388, bottom: pos.top + height };
};

describe('trait preview trigger eligibility', () => {
  it('delays mouse hover ~120ms, opens keyboard focus immediately and never opens for touch', () => {
    expect(TRAIT_PREVIEW_DELAY_MS).toBe(120);
    expect(traitPreviewOpenDelay('mouse')).toBe(120);
    expect(traitPreviewOpenDelay('pen')).toBe(120);
    expect(traitPreviewOpenDelay('keyboard')).toBe(0);
    expect(traitPreviewOpenDelay('touch')).toBeNull();
  });

  it('maps pointer types and only allows keyboard-visible focus to open a preview', () => {
    expect(previewTriggerKindForPointer('mouse')).toBe('mouse');
    expect(previewTriggerKindForPointer('pen')).toBe('pen');
    expect(previewTriggerKindForPointer('touch')).toBe('touch');
    expect(previewTriggerKindForPointer(undefined)).toBe('mouse');
    expect(previewTriggerKindForFocus('mouse', true)).toBe('keyboard');
    expect(previewTriggerKindForFocus('mouse', false)).toBeNull();
    expect(previewTriggerKindForFocus('touch', true)).toBeNull();
    expect(previewTriggerKindForFocus('pen', true)).toBeNull();
  });

  it('accepts real trait names only', () => {
    expect(traitPreviewHasName('Flesh Rot')).toBe(true);
    expect(traitPreviewHasName('   ')).toBe(false);
    expect(traitPreviewHasName(null)).toBe(false);
  });
});

describe('trait preview placement', () => {
  const viewport = { width: 1200, height: 800 };

  it('anchors to the whole row and places the card below row.bottom + gap with zero overlap', () => {
    const row: TraitPreviewAnchor = { left: 200, top: 300, right: 420, bottom: 356 };
    const pos = computeTraitPreviewPosition({
      anchor: row,
      card: { width: 388, height: 180 },
      viewport,
    });
    expect(pos).toEqual({ left: 200, top: 356 + TRAIT_PREVIEW_GAP, placement: 'bottom' });
    expect(traitPreviewRectsOverlap(row, cardRect(pos, 180))).toBe(false);
  });

  it('flips above row.top - gap when below would overflow the viewport, still clear of the row', () => {
    const row: TraitPreviewAnchor = { left: 200, top: 760, right: 420, bottom: 816 };
    const viewportTall = { width: 1200, height: 900 };
    const pos = computeTraitPreviewPosition({
      anchor: row,
      card: { width: 388, height: 180 },
      viewport: viewportTall,
    });
    expect(pos).toEqual({ left: 200, top: 760 - TRAIT_PREVIEW_GAP - 180, placement: 'top' });
    expect(traitPreviewRectsOverlap(row, cardRect(pos, 180))).toBe(false);
  });

  it('clamps horizontally inside the viewport on both edges', () => {
    const leftEdge = computeTraitPreviewPosition({
      anchor: { left: 2, top: 100, right: 120, bottom: 156 },
      card: { width: 388, height: 200 },
      viewport,
    });
    expect(leftEdge.left).toBe(12);
    const rightEdge = computeTraitPreviewPosition({
      anchor: { left: 1100, top: 100, right: 1190, bottom: 156 },
      card: { width: 388, height: 200 },
      viewport,
    });
    expect(rightEdge.left).toBe(viewport.width - 388 - 12);
  });

  it('never overlaps the row even when neither side fits (shrinks via maxHeight) and honors custom margins', () => {
    const row: TraitPreviewAnchor = { left: 100, top: 30, right: 200, bottom: 86 };
    const tight = computeTraitPreviewPosition({
      anchor: row,
      card: { width: 300, height: 760 },
      viewport: { width: 360, height: 800 },
      margin: 10,
      gap: 6,
    });
    expect(tight).toEqual({ left: 50, top: 92, placement: 'bottom', maxHeight: 698 });
    expect(traitPreviewRectsOverlap(row, cardRect(tight, 760))).toBe(false);

    const nearBottomRow: TraitPreviewAnchor = { left: 100, top: 600, right: 200, bottom: 656 };
    const nearBottom = computeTraitPreviewPosition({
      anchor: nearBottomRow,
      card: { width: 300, height: 500 },
      viewport: { width: 800, height: 800 },
    });
    expect(nearBottom).toEqual({ left: 100, top: 600 - 8 - 500, placement: 'top' });
    expect(traitPreviewRectsOverlap(nearBottomRow, cardRect(nearBottom, 500))).toBe(false);

    const tinyRow: TraitPreviewAnchor = { left: 100, top: 700, right: 200, bottom: 756 };
    const tinyAbove = computeTraitPreviewPosition({
      anchor: tinyRow,
      card: { width: 300, height: 900 },
      viewport: { width: 800, height: 800 },
    });
    expect(tinyAbove.placement).toBe('top');
    expect(tinyAbove.maxHeight).toBe(680);
    expect(traitPreviewRectsOverlap(tinyRow, cardRect(tinyAbove, 900))).toBe(false);
  });
});

describe('trait preview hover bridge', () => {
  const row: TraitPreviewAnchor = { left: 200, top: 300, right: 1450, bottom: 356 };
  const card: TraitPreviewAnchor = { left: 200, top: 364, right: 588, bottom: 520 };

  it('keeps the preview alive over the row, on the card, and in the gap between them', () => {
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 320 }, row, card)).toBe(true);
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 360 }, row, card)).toBe(true);
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 400 }, row, card)).toBe(true);
    // Wobble within the margin of the card's top-left edge stays in the cluster.
    expect(isPointNearTraitPreviewCluster({ x: 200 - TRAIT_PREVIEW_HOVER_MARGIN + 1, y: 364 }, row, card)).toBe(true);
  });

  it('closes once the pointer leaves both the row and the card', () => {
    expect(isPointNearTraitPreviewCluster({ x: 200 - TRAIT_PREVIEW_HOVER_MARGIN - 2, y: 400 }, row, card)).toBe(false);
    expect(isPointNearTraitPreviewCluster({ x: 800, y: 560 }, row, card)).toBe(false);
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 560 }, row, card)).toBe(false);
    expect(isPointNearTraitPreviewCluster(null, row, card)).toBe(false);
    expect(isPointNearTraitPreviewCluster({ x: 300, y: 320 }, null, null)).toBe(false);
    // Grace delay is long enough to travel the 8px gap slowly.
    expect(TRAIT_PREVIEW_CLOSE_DELAY_MS).toBeGreaterThanOrEqual(120);
  });
});

describe('trait preview content selection', () => {
  it('uses Game / Wiki / Game + Wiki / Unknown source labels only', () => {
    expect(traitPreviewSource({ textConfidence: 'verified' })).toEqual({ label: 'Game', tone: 'game' });
    expect(traitPreviewSource({ textConfidence: 'community' })).toEqual({ label: 'Wiki', tone: 'wiki' });
    expect(traitPreviewSource({ acquisition: [claim('verified'), claim('community')] }))
      .toEqual({ label: 'Game + Wiki', tone: 'both' });
    expect(traitPreviewSource({ acquisition: [claim(''), claim('none')] }))
      .toEqual({ label: 'Unknown', tone: 'unknown' });
    expect(traitPreviewSource(null)).toEqual({ label: 'Unknown', tone: 'unknown' });
  });

  it('returns the trimmed full trait text or null when undocumented', () => {
    expect(traitPreviewText({ text: '  Deals damage to Burning enemies.  ' }))
      .toBe('Deals damage to Burning enemies.');
    expect(traitPreviewText({ text: '   ' })).toBeNull();
    expect(traitPreviewText(undefined)).toBeNull();
  });

  it('renders the hover card as passive information with no buttons, links or native title attributes', () => {
    const out = renderToStaticMarkup(createElement(TraitPreviewCard, {
      traitName: 'Manipulate Fear',
      traitText: 'Enemy creatures with Weak have 50% less attack.',
      materialName: 'Gore Stitches',
      materialId: 'material:gore-stitches',
      source: { label: 'Game', tone: 'game' },
    }));
    expect(out).toContain('Manipulate Fear');
    expect(out).toContain('Gore Stitches');
    expect(out).toContain('codex-preview-text');
    expect(out).not.toContain('<button');
    expect(out).not.toContain('<a ');
    expect(out).not.toContain('codex-preview-close');
    expect(out).not.toContain('codex-preview-action');
    expect(out).not.toMatch(/\stitle=/);
  });

  it('renders trait text confidence as a source chip without extra wording', () => {
    const out = renderToStaticMarkup(createElement(TextConfidence, { value: 'verified' }));
    expect(out).toContain('codex-source-chip');
    expect(out).toContain('>Game<');
    expect(out).not.toMatch(/files|transcript/i);
    expect(out).not.toMatch(/\stitle=/);
  });

  it('keeps the codex-hl highlight class on result text when a query is present', () => {
    const out = renderToStaticMarkup(createElement(Highlight, { text: 'Flesh Rot spreads', tokens: ['rot'] }));
    expect(out).toContain('codex-hl');
    expect(out).toContain('obs-hl');
    expect(out).toContain('>Rot</mark>');
  });
});

describe('codex drawer helpers', () => {
  it('collapses secondary disclosure blocks closed by default', () => {
    const out = renderToStaticMarkup(createElement(Disclosure, {
      title: 'More details',
      meta: 'Mechanics tags',
      children: createElement('p', null, 'Hidden body'),
    }));
    expect(out).toContain('<details');
    expect(out).not.toMatch(/<details[^>]*\bopen\b/);
    expect(out).toContain('More details');
    expect(out).toContain('Mechanics tags');
  });

  it('normalises claim evidence and strips repeated build stamps and false material pointers', () => {
    const claims: SourceClaim[] = [
      {
        kind: 'spec', label: 'Animator specialization perk', evidence: 'game-files', confidence: 'verified',
        detail: 'Available in the Animator perk tree. Perk text is verified from the installed 2.0 game build (Steam build 20548371).',
      },
      {
        kind: 'traitSlot', label: 'Artifact Trait Slot — material: Gore Stitches', evidence: 'game-files', confidence: 'verified',
        detail: 'Socket Gore Stitches into the Artifact Trait Slot to grant Manipulate Fear. Material sources are listed below.',
      },
      {
        kind: 'innate', label: 'Innate trait of Gore Abomination', evidence: 'wiki', confidence: 'community',
        detail: 'Obtain Gore Abomination; its innate trait is Manipulate Fear.',
      },
    ];
    const out = normalizeCodexClaims(claims);
    expect(out.hasGameEvidence).toBe(true);
    expect(out.claims[0].evidence).toBe('game');
    expect(out.claims[0].detail).toBe('Available in the Animator perk tree.');
    expect(out.claims[1].evidence).toBe('game');
    expect(out.claims[1].detail).toBe('Socket Gore Stitches into the Artifact Trait Slot to grant Manipulate Fear.');
    expect(out.claims[2].evidence).toBe('wiki');
    expect(out.claims[2].detail).toBe('Obtain Gore Abomination; its innate trait is Manipulate Fear.');
    for (const item of out.claims) {
      expect(item.detail ?? '').not.toMatch(/build 20548371|Material sources are listed below/);
    }
  });
});
