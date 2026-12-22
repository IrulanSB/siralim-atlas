import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  TRAIT_PREVIEW_DELAY_MS, computeTraitPreviewPosition, previewTriggerKindForFocus,
  previewTriggerKindForPointer, traitPreviewHasName, traitPreviewOpenDelay,
  traitPreviewSource, traitPreviewText,
} from './codexTraitPreview';
import { Highlight, TextConfidence } from './CodexBits';
import type { SourceClaim } from '../../lib/types';

const claim = (evidence: string): SourceClaim => ({
  kind: 'mission', label: 'A mission', evidence, confidence: 'verified',
});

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

  it('places the card below the anchor when there is room and aligns to its left edge', () => {
    const pos = computeTraitPreviewPosition({
      anchor: { left: 200, top: 300, right: 420, bottom: 340 },
      card: { width: 388, height: 240 },
      viewport,
    });
    expect(pos).toEqual({ left: 200, top: 348, placement: 'bottom' });
  });

  it('flips above the anchor when below would overflow the viewport', () => {
    const pos = computeTraitPreviewPosition({
      anchor: { left: 200, top: 680, right: 420, bottom: 720 },
      card: { width: 388, height: 240 },
      viewport,
    });
    expect(pos).toEqual({ left: 200, top: 432, placement: 'top' });
  });

  it('clamps horizontally inside the viewport on both edges', () => {
    const leftEdge = computeTraitPreviewPosition({
      anchor: { left: 2, top: 100, right: 120, bottom: 140 },
      card: { width: 388, height: 200 },
      viewport,
    });
    expect(leftEdge.left).toBe(12);
    const rightEdge = computeTraitPreviewPosition({
      anchor: { left: 1100, top: 100, right: 1190, bottom: 140 },
      card: { width: 388, height: 200 },
      viewport,
    });
    expect(rightEdge.left).toBe(viewport.width - 388 - 12);
  });

  it('keeps the card on-screen when neither side has enough room and honors custom margins', () => {
    const tight = computeTraitPreviewPosition({
      anchor: { left: 100, top: 30, right: 200, bottom: 60 },
      card: { width: 300, height: 760 },
      viewport: { width: 360, height: 800 },
      margin: 10,
      gap: 6,
    });
    expect(tight.left).toBe(50);
    expect(tight.top).toBe(30);
    expect(tight.placement).toBe('bottom');

    const nearBottom = computeTraitPreviewPosition({
      anchor: { left: 100, top: 600, right: 200, bottom: 780 },
      card: { width: 300, height: 500 },
      viewport: { width: 800, height: 800 },
    });
    expect(nearBottom.placement).toBe('top');
    expect(nearBottom.top).toBe(92);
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

  it('renders trait text confidence as a source chip without extra wording', () => {
    const out = renderToStaticMarkup(createElement(TextConfidence, { value: 'verified' }));
    expect(out).toContain('codex-source-chip');
    expect(out).toContain('>Game<');
    expect(out).not.toMatch(/files|transcript/i);
  });

  it('keeps the codex-hl highlight class on result text when a query is present', () => {
    const out = renderToStaticMarkup(createElement(Highlight, { text: 'Flesh Rot spreads', tokens: ['rot'] }));
    expect(out).toContain('codex-hl');
    expect(out).toContain('obs-hl');
    expect(out).toContain('>Rot</mark>');
  });
});
