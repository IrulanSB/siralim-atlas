// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import path from 'node:path';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OneShotAnim } from './OneShotAnim';
import { PickerGameIcon, renderPickerStatusText } from './pickerRowBits';

const dir = path.resolve(process.cwd(), 'src/features/workbench');
const read = (file: string): string => fs.readFileSync(path.join(dir, file), 'utf8');
const rawCss = read('dockPicker.css');
const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');

/** Body of the first exact `selector { ... }` rule (flat, non-nested). */
function ruleBody(source: string, selector: string): string {
  const idx = source.indexOf(`${selector} {`);
  expect(idx, selector).toBeGreaterThanOrEqual(0);
  const open = source.indexOf('{', idx);
  const close = source.indexOf('}', open);
  return source.slice(open + 1, close);
}

function pxNumber(body: string, prop: string): number {
  const match = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([0-9.]+)px`).exec(body);
  expect(match, `${prop} in ${body}`).toBeTruthy();
  return Number(match![1]);
}

describe('docked picker preview band CSS invariants', () => {
  it('keeps a single fixed-height preview band whose grid rows fit exactly', () => {
    // One base rule each: no legacy 78px / flex-column overrides left behind.
    expect(rawCss.match(/\.dp-preview-wrap\s*\{/g)?.length).toBe(1);
    expect(rawCss.match(/\.dp-preview-stats\s*\{/g)?.length).toBe(1);
    expect(rawCss.match(/\.dp-preview-side\s*\{/g)?.length).toBe(1);
    // Preview shows the sprite immediately: no one-shot pre-roll FX layers remain.
    expect(rawCss).not.toMatch(/wb-oneshot-anim|dp-summon-sigil/);
    expect(rawCss).not.toContain('dp-preview-main');
    expect(rawCss).not.toMatch(/\.dp-preview-wrap\s*\{[^}]*78px/s);
    expect(rawCss).not.toMatch(/\.dp-preview-wrap\s*\{[^}]*43%/s);

    const wrap = ruleBody(css, '.dp-preview-wrap');
    const bandHeight = pxNumber(wrap, 'height');
    expect(bandHeight).toBeGreaterThanOrEqual(132);
    expect(bandHeight).toBeLessThanOrEqual(150);
    expect(pxNumber(wrap, 'min-height')).toBe(bandHeight);
    expect(pxNumber(wrap, 'max-height')).toBe(bandHeight);
    expect(wrap).toMatch(/overflow:\s*hidden/);

    const preview = ruleBody(css, '.dp-preview');
    expect(preview).toMatch(/display:\s*grid/);
    // Resetting flex-direction is explicit: the old column rule must not win.
    expect(preview).not.toMatch(/flex-direction:\s*column/);
    expect(preview).toMatch(/height:\s*100%/);
    expect(preview).toMatch(/grid-template-columns:\s*58px\s+minmax\(0,\s*1fr\)/);

    const rows = /grid-template-rows:\s*([^;]+)/.exec(preview)?.[1].trim().split(/\s+/).map((v) => parseFloat(v)) ?? [];
    expect(rows).toEqual([58, 30, 42]);
    const rowGap = pxNumber(preview, 'row-gap');
    // padding: <top> <horizontal> [<bottom>] (bottom defaults to top)
    const padParts = /padding:\s*([0-9.]+)px\s+([0-9.]+)px(?:\s+([0-9.]+)px)?/.exec(preview);
    expect(padParts).toBeTruthy();
    const padTop = Number(padParts![1]);
    const padBottom = Number(padParts![3] ?? padParts![1]);
    const hairline = pxNumber(wrap, 'border-bottom');
    const computed = rows.reduce((sum, n) => sum + n, 0) + rowGap * (rows.length - 1) + padTop + padBottom + hairline;
    expect(computed).toBe(bandHeight);
  });

  it('keeps all preview states at the same fixed height and never hides stats on mobile', () => {
    expect(css).not.toMatch(/\.dp-preview-side\s*\{[^}]*display:\s*none/s);
    expect(css.match(/\.dp-preview-wrap\b/g)?.length).toBe(1);
    // Empty state also fills the band (flex centering inside the fixed 100% height).
    const empty = ruleBody(css, '.dp-preview.is-empty');
    expect(empty).toMatch(/display:\s*flex/);
    expect(empty).toMatch(/align-items:\s*center/);
    // Explicit light-mode rule hides trait text (full text returns for the active row).
    expect(css).toMatch(/\.dp-preview\.is-light\s+\.dp-preview-trait-text\s*\{\s*display:\s*none;\s*\}/);
  });

  it('clamps trait text to two lines and keeps the preview well static (no pre-roll FX layers)', () => {
    const traitText = ruleBody(css, '.dp-preview-trait-text');
    expect(traitText).toMatch(/-webkit-line-clamp:\s*2/);
    expect(traitText).toMatch(/overflow:\s*hidden/);
    expect(traitText).toMatch(/grid-column:\s*1\s*\/\s*-1/);
    expect(traitText).toMatch(/font-size:\s*11px/);

    const well = ruleBody(css, '.dp-preview-well');
    expect(well).toMatch(/position:\s*relative/);
    expect(well).toMatch(/overflow:\s*hidden/);
    expect(well).toMatch(/grid-column:\s*1/);
    expect(well).toMatch(/grid-row:\s*1/);

    // No legacy override floating the anim across the preview text, and no FX layers at all.
    expect(css).not.toMatch(/\.dp-preview\.is-generic\s+\.wb-oneshot-anim/);
    expect(css).not.toMatch(/wb-oneshot-anim|dp-summon-sigil|:has\(/);
    expect(css).toMatch(/\.wb-dock-picker\.dp\s*\{[^}]*overflow-y:\s*auto/);
  });

  it('keeps narrow-phone overrides limited to horizontal spacing/type', () => {
    const narrow = /@media \(max-width: 360px\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(narrow).toContain('.dp-preview');
    expect(narrow).not.toMatch(/\bheight\s*:/);
    expect(narrow).not.toMatch(/grid-template-rows/);
    expect(narrow).not.toMatch(/padding:\s/);
    expect(narrow).not.toMatch(/display:\s*none/);
  });
});

describe('docked picker preview accessibility / FX markup', () => {
  it('removes native title tooltips from owned picker files', () => {
    for (const file of ['DockPicker.tsx', 'pickerRowBits.tsx', 'OneShotAnim.tsx', 'animManifest.ts']) {
      const source = read(file);
      expect(source, file).not.toMatch(/\btitle\s*=/);
    }
  });

  it('renders the fallback sigil ring inside the preview (no anim layer before the FX plays)', () => {
    const html = renderToStaticMarkup(createElement(OneShotAnim, {
      query: { category: 'creature', id: 'creature:lich-bloodletter', family: 'Lich' },
      playKey: 'creature:lich-bloodletter:f',
      fallbackRing: true,
      size: 58,
    }));
    expect(html).toContain('dp-summon-sigil');
    expect(html).not.toContain('wb-oneshot-anim');
    expect(html).not.toMatch(/\btitle=/);
  });

  it('renders nothing for OneShotAnim when fallbackRing is off and idle', () => {
    const html = renderToStaticMarkup(createElement(OneShotAnim, {
      query: { category: 'creature', id: 'creature:lich-bloodletter', family: 'Lich' },
      playKey: 'idle',
      size: 56,
    }));
    expect(html).toBe('');
  });

  it('keeps lazy-load stable: no scroll snap on batch append, sentinel re-observed after filters, recents in flow', () => {
    const dock = read('DockPicker.tsx');
    // Scroll-to-cursor must not run when only the lazy-load batch limit changes.
    expect(dock).not.toMatch(/\[activeIndex,\s*limit,\s*scrollRootRef\]/);
    // IntersectionObserver re-attaches when the filter panel closes (sentinel remounts).
    expect(dock).toMatch(/\[results\.length,\s*limit,\s*filtersOpen,\s*scrollRootRef\]/);
    expect(dock).toMatch(/\[mainSorted\.length,\s*limit,\s*filtersOpen,\s*scrollRootRef\]/);
    // Recent-search dropdown is anchored below the controls block (not inside the search field),
    // so it never overlays the Filters/Sort row; closing it cannot shift controls under the pointer.
    expect(css).toMatch(/\.dp-search-wrap\s*\{\s*position:\s*static/);
    expect(css).toMatch(/\.wb-dock-picker \.dp-controls\s*\{[^}]*position:\s*relative/);
    expect(css).toMatch(/\.dp-recents\s*\{[^}]*position:\s*absolute[^}]*top:\s*calc\(100% \+ 2px\)/s);
  });

  it('keeps picker peeks pointer-interactive with clickable nested glossary terms and hover bridging', () => {
    const peek = ruleBody(css, '.info-tip-pop.wb-pick-peek');
    expect(peek).toMatch(/pointer-events:\s*auto/);
    const workbenchCss = read('workbench.css');
    expect(workbenchCss).toMatch(/\.info-tip-pop\.is-rich\.wb-peek\s*\{[^}]*pointer-events:\s*auto/);
    const glossaryCss = read('glossary.css');
    expect(glossaryCss).not.toMatch(/\.wb-pick-peek[^{]*\.gloss-term[^{]*\{[^}]*pointer-events:\s*none/);
    const dock = read('DockPicker.tsx');
    expect(dock).toMatch(/isPointNearTipCluster/);
    expect(dock).toMatch(/onPointerEnter=\{onPeekPointerEnter\}/);
    const peekSource = read('PickerPeek.tsx');
    expect(peekSource).toMatch(/onPointerEnter=\{props\.onPointerEnter\}/);
  });

  it('renders title-less decorative game icons for picker chips, badges and status text', () => {
    const icon = renderToStaticMarkup(createElement(PickerGameIcon, { kind: 'class', id: 'Chaos', size: 11 }));
    expect(icon).toContain('picker-inline-gi');
    expect(icon).toContain('aria-hidden="true"');
    expect(icon).not.toMatch(/\btitle=/);

    const status = renderToStaticMarkup(createElement(
      Fragment,
      null,
      renderPickerStatusText('Gain Immune and Burning for 2 turns.', 12),
    ));
    expect(status).toContain('status-term');
    expect(status).toContain('picker-inline-gi');
    expect(status).not.toMatch(/\btitle=/);
    expect(status).toContain('Immune');
    expect(status).toContain('Burning');
  });
});
