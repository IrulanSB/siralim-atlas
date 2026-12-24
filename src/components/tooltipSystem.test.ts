import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { InfoTip, resolveTipPosition, type TipRect } from './InfoTip';
import { GameIcon } from './GameIcon';
import { SourceBadge } from './SourceCard';
import { GlossaryTerm, GlossaryText } from './GlossaryText';
import { renderStatusText } from '../lib/statusText';

/* ==========================================================================
   Global tooltip guard.

   Native browser `title` tooltips are NOT used anywhere in the app: hovering a
   `title` element shows a second, unstyled tooltip on top of our InfoTip/custom
   card (or a low-contrast OS tooltip that never appears on touch). InfoTip is
   the single tooltip/popover primitive; use:
     - <InfoTip content=... label=... /> for hints/help (icon or plain trigger)
     - aria-label / sr-only text for concise button names and extra context
     - InfoTip plain trigger for truncated text/full trait text

   This test parses every non-test TSX/JSX file under src/ with the TypeScript
   AST and fails on any `title` attribute on an intrinsic (DOM/SVG) element
   such as <div title>, <button title>, <span title>, <img title> or a
   React.createElement('div', { title }) equivalent.

   Component props named `title` are fine when they render a visible heading
   (Modal, Panel, Card, EmptyState, Accordion, Disclosure, EmptyDiorama…).

   Allowlist: only legitimate non-tooltip native titles may be listed here,
   keyed by `path:tag` (repo-relative, forward slashes) with a reason. Do NOT
   add UI elements whose native tooltip is merely "not migrated yet".
   ========================================================================== */

const ALLOWED_NATIVE_TITLES: Readonly<Record<string, string>> = {
  // Native titles that are accessibility requirements rather than tooltips:
  // 'src/path/File.tsx:iframe': 'iframes require a title attribute for accessible naming',
};

interface TitleHit {
  file: string;
  line: number;
  tag: string;
  key: string;
  source: string;
}

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (/\.(tsx|jsx)$/.test(entry.name) && !/\.(test|spec)\.[^.]+$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function findNativeTitleAttributes(root: string): TitleHit[] {
  const hits: TitleHit[] = [];
  for (const abs of walkSourceFiles(root)) {
    const rel = path.relative(root, abs).replace(/\\/g, '/');
    const text = fs.readFileSync(abs, 'utf8');
    if (!/\btitle\b/.test(text)) continue;
    const kind = abs.endsWith('.jsx') ? ts.ScriptKind.JSX : ts.ScriptKind.TSX;
    const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, kind);
    const report = (node: ts.Node, tag: string) => {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      hits.push({ file: rel, line, tag, key: `${rel}:${tag}`, source: text.split(/\r?\n/)[line - 1].trim() });
    };
    const visit = (node: ts.Node) => {
      if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'title') {
        const attrs = node.parent;
        const el = attrs?.parent;
        if (el && (ts.isJsxOpeningElement(el) || ts.isJsxSelfClosingElement(el))) {
          const rawTag = el.tagName.getText(sf);
          // Intrinsic DOM/SVG elements are lowercase (`div`, `button`, `iframe`, `svg`).
          // Uppercase/member tags are components whose `title` prop renders a heading.
          if (/^[a-z][a-z0-9-]*$/.test(rawTag)) report(node, rawTag);
        }
      }
      // React.createElement('div', { title: ... }) escape hatch.
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(sf);
        if (callee === 'createElement' || callee === 'React.createElement') {
          const [tagArg, propsArg] = node.arguments;
          if (tagArg && ts.isStringLiteralLike(tagArg) && /^[a-z][a-z0-9-]*$/.test(tagArg.text) && propsArg && ts.isObjectLiteralExpression(propsArg)) {
            for (const prop of propsArg.properties) {
              if (prop.name && prop.name.getText(sf) === 'title') report(prop, tagArg.text);
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return hits;
}

describe('global native title guard', () => {
  it('does not use native title attributes on DOM elements anywhere in non-test src', () => {
    const hits = findNativeTitleAttributes(path.join(process.cwd(), 'src'))
      .filter((hit) => !(hit.key in ALLOWED_NATIVE_TITLES));
    expect(
      hits.map((hit) => `${hit.file}:${hit.line} <${hit.tag}> ${hit.source}`).join('\n'),
      'Native title tooltips are banned app-wide. Replace with InfoTip, aria-label, or sr-only text (see src/components/InfoTip.tsx).',
    ).toBe('');
  });

  it('keeps the allowlist meaningful (only documented non-tooltip exceptions)', () => {
    for (const [key, reason] of Object.entries(ALLOWED_NATIVE_TITLES)) {
      expect(key, 'allowlist keys are path:tag').toMatch(/^src\/.+:[a-z][a-z0-9-]*$/);
      expect(reason.trim().length, `document a reason for ${key}`).toBeGreaterThan(10);
    }
  });
});

describe('shared icon/status primitives never emit native title tooltips', () => {
  it('GameIcon emits no title by default or with decorative, while keeping accessible labels', () => {
    const normal = renderToStaticMarkup(React.createElement(GameIcon, { kind: 'status', id: 'burning' }));
    expect(normal).not.toMatch(/\btitle=/);
    expect(normal).toContain('aria-label="Burning"');
    const decorative = renderToStaticMarkup(React.createElement(GameIcon, { kind: 'class', id: 'death', decorative: true }));
    expect(decorative).not.toMatch(/\btitle=/);
    expect(decorative).toContain('aria-hidden="true"');
    expect(decorative).not.toContain('aria-label=');
  });

  it('renderStatusText marks inline status icons decorative and emits no title', () => {
    const out = renderToStaticMarkup(React.createElement('div', null, renderStatusText('Burning and Protected')));
    expect(out).not.toMatch(/\btitle=/);
    expect(out).toContain('aria-hidden="true"');
    expect(out).toContain('>Burning</span>');
  });

  it('SourceBadge emits no title', () => {
    const out = renderToStaticMarkup(React.createElement(SourceBadge, { source: 'game' }));
    expect(out).not.toMatch(/\btitle=/);
    expect(out).toContain('Game');
  });

  it('InfoTip emits no native title on trigger or popup', () => {
    const closed = renderToStaticMarkup(React.createElement(InfoTip, { content: 'Helpful text' }));
    const open = renderToStaticMarkup(React.createElement(InfoTip, { content: 'Helpful text', defaultOpen: true }));
    const dialog = renderToStaticMarkup(React.createElement(InfoTip, {
      content: React.createElement('p', null, 'Rich help'),
      title: 'Heading',
      variant: 'dialog',
      defaultOpen: true,
    }));
    expect(closed).not.toMatch(/\btitle=/);
    expect(open).not.toMatch(/\btitle=/);
    expect(dialog).not.toMatch(/\btitle=/);
    expect(open).toContain('role="tooltip"');
    expect(dialog).toContain('role="dialog"');
  });

  it('GlossaryText and GlossaryTerm emit no native title and use the shared dialog InfoTip', () => {
    const text = renderToStaticMarkup(React.createElement(GlossaryText, { text: 'Enemies are afflicted with Burning and Confused.' }));
    expect(text).not.toMatch(/\btitle=/);
    expect(text).toContain('gloss-term is-status is-debuff');
    expect(text).toContain('aria-haspopup="dialog"');
    expect(text).toContain('aria-expanded="false"');

    const closed = renderToStaticMarkup(React.createElement(GlossaryTerm, { term: 'brimstone', variant: 'chip' }, '1,000 Brimstone'));
    const open = renderToStaticMarkup(React.createElement(GlossaryTerm, { term: 'brimstone', defaultOpen: true }, 'Brimstone'));
    expect(closed).not.toMatch(/\btitle=/);
    expect(open).not.toMatch(/\btitle=/);
    expect(closed).toContain('is-chip');
    expect(open).toContain('role="dialog"');
    expect(open).toContain('href="#/codex?entry=term%3Abrimstone"');
  });

  it('supports plain triggers for text/chips while keeping button semantics and aria wiring', () => {
    const plain = renderToStaticMarkup(React.createElement(InfoTip, {
      content: 'Full trait text',
      label: 'Full trait text: Ferocity',
      plain: true,
      triggerClassName: 'dp-preview-trait-text',
      children: React.createElement('span', null, 'Clamped trait text'),
    }));
    expect(plain).not.toMatch(/\btitle=/);
    expect(plain).toContain('<button');
    expect(plain).toContain('is-plain');
    expect(plain).toContain('dp-preview-trait-text');
    expect(plain).toContain('aria-label="Full trait text: Ferocity"');
    expect(plain).toContain('aria-expanded="false"');
    expect(plain).toContain('Clamped trait text');
    const open = renderToStaticMarkup(React.createElement(InfoTip, {
      content: 'Full trait text',
      label: 'Full trait text: Ferocity',
      plain: true,
      defaultOpen: true,
    }));
    const tipId = /role="tooltip"[^>]*id="([^"]+)"|id="([^"]+)"[^>]*role="tooltip"/.exec(open);
    const id = tipId?.[1] ?? tipId?.[2];
    expect(id).toBeTruthy();
    expect(open).toContain(`aria-describedby="${id}"`);
    expect(open).toContain('aria-expanded="true"');
  });
});

describe('InfoTip placement clamps every edge and oversized content', () => {
  const rect = (left: number, top: number, width: number, height: number): TipRect => ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  });

  function expectInBounds(
    pos: { top: number; left: number },
    tip: { width: number; height: number },
    viewport: { width: number; height: number },
    padding: number,
  ) {
    expect(pos.left).toBeGreaterThanOrEqual(padding);
    expect(pos.top).toBeGreaterThanOrEqual(padding);
    if (tip.width <= viewport.width - padding * 2) {
      expect(pos.left + tip.width).toBeLessThanOrEqual(viewport.width - padding + 0.01);
    }
    if (tip.height <= viewport.height - padding * 2) {
      expect(pos.top + tip.height).toBeLessThanOrEqual(viewport.height - padding + 0.01);
    }
  }

  it('keeps popups in bounds across 320–1440 widths and short mobile heights', () => {
    const viewports = [
      { width: 320, height: 568 },
      { width: 360, height: 640 },
      { width: 390, height: 844 },
      { width: 768, height: 600 },
      { width: 1440, height: 900 },
    ];
    const tip = { width: 300, height: 180 };
    for (const viewport of viewports) {
      for (const anchor of [
        rect(0, 0, 24, 24),
        rect(viewport.width - 24, 0, 24, 24),
        rect(4, viewport.height - 30, 28, 28),
        rect(viewport.width - 30, viewport.height - 30, 28, 28),
        rect(Math.round(viewport.width / 2), Math.round(viewport.height / 2), 24, 24),
      ]) {
        for (const placement of ['top', 'bottom', 'left', 'right'] as const) {
          const pos = resolveTipPosition({ trigger: anchor, tip, viewport, placement });
          expectInBounds(pos, tip, viewport, 8);
        }
      }
    }
  });

  it('pins oversized popups to the padding edge instead of overflowing the viewport', () => {
    const viewport = { width: 320, height: 480 };
    const tip = { width: 600, height: 700 };
    const pos = resolveTipPosition({ trigger: rect(150, 240, 24, 24), tip, viewport, placement: 'right' });
    expect(pos.left).toBe(8);
    expect(pos.top).toBe(8);
    expect(pos.arrowOffset).toBeGreaterThanOrEqual(10);
  });

  it('honours custom gap and padding values and keeps the arrow inside the card', () => {
    const viewport = { width: 400, height: 300 };
    const tip = { width: 120, height: 40 };
    const trigger = rect(2, 140, 20, 20);
    const pos = resolveTipPosition({ trigger, tip, viewport, placement: 'top', gap: 12, padding: 12 });
    expect(pos.left).toBe(12);
    expect(pos.top).toBe(88);
    expect(pos.arrowOffset).toBeGreaterThanOrEqual(10);
    expect(pos.arrowOffset).toBeLessThanOrEqual(tip.width - 10);
  });
});
