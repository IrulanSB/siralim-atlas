// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import path from 'node:path';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Kicker, BodyText, MetaText } from '../components/obsidian';
import { ALL_FORMULAS, FORMULA_HONESTY_LABELS } from '../data/formulas';
import { confidenceLabel, sourceLabel } from '../lib/sourceLabels';
import { claimsSourceLabel } from '../features/workbench/sources';
import type { SourceClaim } from '../lib/types';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readCss = (name: string) => fs.readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/* ==========================================================================
   1. Global native `title` guard: InfoTip is the only tooltip primitive.
   ========================================================================== */

const ALLOWED_NATIVE_TITLES: Readonly<Record<string, string>> = {};

interface TitleHit { file: string; line: number; tag: string; key: string; source: string }

function walkFiles(dir: string, filter: (name: string) => boolean, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, filter, out);
    else if (filter(entry.name)) out.push(full);
  }
  return out;
}

function findNativeTitleAttributes(root: string): TitleHit[] {
  const hits: TitleHit[] = [];
  const files = walkFiles(root, (name) => /\.(tsx|jsx)$/.test(name) && !/\.(test|spec)\.[^.]+$/.test(name));
  for (const abs of files) {
    const rel = path.relative(root, abs).replace(/\\/g, '/');
    const text = fs.readFileSync(abs, 'utf8');
    if (!/\btitle\b/.test(text)) continue;
    const sf = ts.createSourceFile(abs, text, ts.ScriptTarget.Latest, true, abs.endsWith('.jsx') ? ts.ScriptKind.JSX : ts.ScriptKind.TSX);
    const report = (node: ts.Node, tag: string) => {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      hits.push({ file: rel, line, tag, key: `${rel}:${tag}`, source: text.split(/\r?\n/)[line - 1].trim() });
    };
    const visit = (node: ts.Node) => {
      if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'title') {
        const el = node.parent?.parent;
        if (el && (ts.isJsxOpeningElement(el) || ts.isJsxSelfClosingElement(el))) {
          const rawTag = el.tagName.getText(sf);
          if (/^[a-z][a-z0-9-]*$/.test(rawTag)) report(node, rawTag);
        }
      }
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

describe('locked UI guards', () => {
  it('bans native title attributes on intrinsic DOM elements across non-test src', () => {
    const hits = findNativeTitleAttributes(path.join(ROOT, 'src')).filter((hit) => !(hit.key in ALLOWED_NATIVE_TITLES));
    expect(hits.map((hit) => `${hit.file}:${hit.line} <${hit.tag}> ${hit.source}`).join('\n')).toBe('');
    for (const [key, reason] of Object.entries(ALLOWED_NATIVE_TITLES)) {
      expect(key).toMatch(/^src\/.+:[a-z][a-z0-9-]*$/);
      expect(reason.trim().length).toBeGreaterThan(10);
    }
  });
});

/* ==========================================================================
   2. Visual foundation tokens, contrast and typography floor.
   ========================================================================== */

const cssFiles = {
  'base.css': readCss('base.css'),
  'obsidian.css': readCss('obsidian.css'),
  'motion.css': readCss('motion.css'),
} as const;

interface CssRule { file: string; selector: string; body: string }

function parseRules(css: string, file: string): CssRule[] {
  const clean = stripComments(css);
  const rules: CssRule[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(clean))) {
    const selector = match[1].trim().replace(/\s+/g, ' ');
    if (selector) rules.push({ file, selector, body: match[2] });
  }
  return rules;
}

function rootTokens(css: string): Record<string, string> {
  const match = /:root\s*\{([^}]*)\}/.exec(stripComments(css));
  const tokens: Record<string, string> = {};
  if (!match) return tokens;
  for (const decl of match[1].split(';')) {
    const index = decl.indexOf(':');
    if (index < 0) continue;
    const name = decl.slice(0, index).trim();
    if (name.startsWith('--')) tokens[name] = decl.slice(index + 1).trim();
  }
  return tokens;
}

const rules = Object.entries(cssFiles).flatMap(([file, css]) => parseRules(css, file));
const baseTokens = rootTokens(cssFiles['base.css']);
const obsidianTokens = rootTokens(cssFiles['obsidian.css']);
const motionTokens = rootTokens(cssFiles['motion.css']);

function parseHex(hex: string): [number, number, number] {
  let value = hex.trim().replace('#', '');
  if (value.length === 3) value = value.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as [number, number, number];
}
function channel(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}
function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function resolveColor(tokens: Record<string, string>, name: string): string {
  let value = tokens[name] ?? '';
  for (let depth = 0; depth < 5 && value.startsWith('var('); depth += 1) {
    const inner = /^var\((--[a-zA-Z0-9_-]+)\)$/.exec(value.trim())?.[1];
    if (!inner) break;
    value = tokens[inner] ?? '';
  }
  return value;
}

describe('visual foundation guards', () => {
  it('keeps AA text/accent contrast on every panel surface', () => {
    expect(resolveColor(baseTokens, '--faint')).toBe('#8f9887');
    const panels = ['--panel', '--panel-2', '--panel-3', '--bg', '--bg-inset'].map((name) => {
      const color = resolveColor(baseTokens, name);
      expect(color, name).toMatch(/^#[0-9a-f]{6}$/i);
      return { name, color };
    });
    const textTokens = [
      '--ink', '--ink-soft', '--muted', '--faint', '--gold', '--gold-bright',
      '--success', '--warning', '--danger', '--info', '--violet', '--ember',
      '--class-chaos', '--class-life', '--class-death', '--class-nature', '--class-sorcery',
    ];
    for (const token of textTokens) {
      const color = resolveColor(baseTokens, token);
      expect(color, token).toMatch(/^#[0-9a-f]{6}$/i);
      for (const panel of panels) {
        expect(contrast(color, panel.color), `${token} on ${panel.name}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(baseTokens['--muted-foreground']).toBe('var(--muted)');
  });

  it('enforces the 11px UI floor, 12px body and mono meta tokens', () => {
    expect(baseTokens['--text-ui']).toBe('11px');
    expect(baseTokens['--text-body']).toBe('12px');
    expect(parseFloat(baseTokens['--text-meta-floor'])).toBe(10.5);
    expect(parseFloat(baseTokens['--text-meta'])).toBeGreaterThanOrEqual(10.5);
    expect(parseFloat(baseTokens['--text-meta'])).toBeLessThanOrEqual(11);
    expect(rules.find((r) => r.file === 'base.css' && r.selector === 'body')?.body).toContain('font-size: var(--text-body)');
    expect(baseTokens['--lh-body']).toBe('1.3');

    const decorative = ['.class-glyph', '.sprite-fallback', '.motion-print-seal-text'];
    const violations: string[] = [];
    for (const rule of rules) {
      if (decorative.some((selector) => rule.selector.includes(selector))) continue;
      const sizes: number[] = [];
      for (const match of rule.body.matchAll(/(?:^|;)\s*font-size\s*:\s*([0-9.]+)px/g)) sizes.push(Number(match[1]));
      for (const match of rule.body.matchAll(/(?:^|;)\s*font\s*:\s*([^;]+)/g)) {
        const size = /(?:^|\s)([0-9]+(?:\.[0-9]+)?)px(?:\/|\s|$)/.exec(match[1]);
        if (size) sizes.push(Number(size[1]));
      }
      for (const size of sizes) if (size < 11) violations.push(`${rule.file} ${rule.selector} -> ${size}px`);
    }
    expect(violations).toEqual([]);
    for (const selector of ['.modal-body', '.empty-body', '.obs-trait-text', '.obs-acc-content', '.obs-diorama-line', '.obs-body']) {
      expect(rules.find((r) => r.selector === selector)?.body, selector).toMatch(/font-size:\s*(12px|var\(--text-body\))/);
    }
    expect(rules.find((r) => r.selector === '.obs-meta')?.body).toContain('var(--text-meta)');
    expect(rules.find((r) => r.selector === '.eyebrow')?.body).toContain('var(--text-meta)');
  });

  it('keeps control sizes, 2-3px corners, flat surfaces and motion tokens in range', () => {
    expect(baseTokens['--control-h']).toBe('28px');
    expect(baseTokens['--control-h-lg']).toBe('32px');
    expect(baseTokens['--touch-target']).toBe('44px');
    expect(cssFiles['base.css']).toMatch(/@media \(pointer: coarse\)\s*\{\s*:root\s*\{[^}]*--control-h:\s*var\(--touch-target\)/);
    expect(baseTokens['--radius-sm']).toBe('2px');
    expect(baseTokens['--radius']).toBe('3px');
    expect(baseTokens['--radius-lg']).toBe('3px');

    for (const [file, css] of Object.entries(cssFiles)) {
      const clean = stripComments(css);
      expect(clean, `${file} gradient`).not.toMatch(/(?:linear|radial|conic)-gradient\s*\(/);
      expect(clean, `${file} text-shadow`).not.toMatch(/text-shadow\s*:/);
      expect(clean, `${file} blur`).not.toMatch(/filter\s*:\s*[^;]*blur/);
      expect(clean, `${file} reduced motion`).toContain('@media (prefers-reduced-motion: reduce)');
    }
    expect(obsidianTokens['--obs-glow-gold']).toBe('none');
    expect(obsidianTokens['--obs-glow-violet']).toBe('none');
    const badRadii = rules.flatMap((rule) => [...rule.body.matchAll(/border-radius\s*:\s*([^;]+)/g)]
      .flatMap((m) => {
        const value = m[1];
        const bad = [...value.matchAll(/([0-9]+(?:\.[0-9]+)?)px/g)].filter((px) => Number(px[1]) > 3).map((px) => `${rule.file} ${rule.selector} -> ${px[1]}px`);
        return /%/.test(value) ? [...bad, `${rule.file} ${rule.selector} -> ${value.trim()}`] : bad;
      }));
    expect(badRadii).toEqual([]);
    const badShadows = rules.flatMap((rule) => [...rule.body.matchAll(/box-shadow\s*:\s*([^;]+)/g)]
      .map((m) => m[1].trim())
      .filter((value) => !/rgba\(\s*0\s*,\s*0\s*,\s*0\s*,/.test(value) && !value.startsWith('inset'))
      .map((value) => `${rule.file} ${rule.selector} -> ${value}`));
    expect(badShadows).toEqual([]);

    const ms = (value: string) => Number(/^([0-9.]+)ms$/.exec(value.trim())?.[1]);
    for (const tokens of [baseTokens, obsidianTokens, motionTokens]) {
      expect(ms(tokens['--motion-micro'])).toBeGreaterThanOrEqual(100);
      expect(ms(tokens['--motion-micro'])).toBeLessThanOrEqual(150);
      expect(ms(tokens['--motion-state'])).toBeGreaterThanOrEqual(180);
      expect(ms(tokens['--motion-state'])).toBeLessThanOrEqual(280);
      expect(ms(tokens['--motion-showpiece'])).toBeGreaterThanOrEqual(300);
      expect(ms(tokens['--motion-showpiece'])).toBeLessThanOrEqual(450);
      expect(tokens['--motion-ease-out']).toContain('cubic-bezier');
      expect(tokens['--motion-ease-spring']).toContain('cubic-bezier');
    }
    expect(baseTokens['--motion-showpiece']).toBe(obsidianTokens['--motion-showpiece']);
    expect(baseTokens['--motion-showpiece']).toBe(motionTokens['--motion-showpiece']);
    expect(obsidianTokens['--obs-d1']).toBe('var(--motion-micro)');
    expect(motionTokens['--motion-fast']).toBe('var(--motion-micro)');
    const reduced = stripComments(cssFiles['motion.css']).split('@media (prefers-reduced-motion: reduce)')[1] ?? '';
    expect(reduced).toContain('animation: none !important');
    for (const rule of rules.filter((r) => /animation[^;]*\binfinite\b/.test(r.body))) {
      expect(/is-running|is-saving|motion-inflight-spin/.test(rule.selector), `${rule.file} ${rule.selector}`).toBe(true);
    }
  });
});

/* ==========================================================================
   3. Honesty labels + brand/copy guards.
   ========================================================================== */

const UI_SOURCES: Array<{ file: string; text: string }> = [
  { file: 'index.html', text: read('index.html') },
  { file: 'src/App.tsx', text: read('src/App.tsx') },
  ...walkFiles(path.join(ROOT, 'src', 'features'), (name) => /\.(ts|tsx)$/.test(name) && !name.includes('.test.') && !name.endsWith('.d.ts'))
    .map((full) => ({ file: path.relative(ROOT, full).replace(/\\/g, '/'), text: fs.readFileSync(full, 'utf8') })),
];

function copyViolations(re: RegExp, sources: Array<{ file: string; text: string }> = UI_SOURCES): string[] {
  const hits: string[] = [];
  for (const source of sources) {
    source.text.split(/\r?\n/).forEach((line, index) => {
      const copy = line.replace(/case\s+['"]verified['"]/gi, '').replace(/\bverified\s*:/gi, '');
      if (re.test(copy)) hits.push(`${source.file}:${index + 1}: ${line.trim().slice(0, 160)}`);
    });
  }
  return hits;
}

describe('honesty + copy guards', () => {
  it('uses only Game/Wiki/Game+Wiki/Unknown/Simulated/Modeled/Proxy and never Verified/Official labels', () => {
    expect(FORMULA_HONESTY_LABELS).toEqual(['Game', 'Wiki', 'Game+Wiki', 'Unknown', 'Simulated', 'Modeled', 'Proxy']);
    for (const entry of ALL_FORMULAS) expect(FORMULA_HONESTY_LABELS, entry.id).toContain(entry.label);
    for (const input of ['game-files', 'wiki', 'game-files+wiki', 'none', 'unknown', 'verified', 'community']) {
      expect(['Game', 'Wiki', 'Game + Wiki', 'Unknown'], input).toContain(sourceLabel(input));
    }
    for (const [confidence, evidence] of [['verified', 'game-files'], ['verified', 'wiki'], ['official', 'game'], ['community', 'wiki'], ['proxy', 'unknown']] as const) {
      expect(confidenceLabel(confidence, evidence) ?? '', `${confidence}/${evidence}`).not.toMatch(/verified|official/i);
    }
    const claim = (evidence: string, confidence: SourceClaim['confidence'] = 'verified'): SourceClaim => ({ kind: 'realm', label: 'Test', evidence, confidence });
    expect(claimsSourceLabel([])).toBe('Unknown');
    expect(claimsSourceLabel([claim('game-files')])).toBe('Game');
    expect(claimsSourceLabel([claim('wiki')])).toBe('Wiki');
    expect(claimsSourceLabel([claim('game-files'), claim('wiki')])).toBe('Game + Wiki');
    expect(copyViolations(/\bverified\b/i)).toEqual([]);
    // Rendered typography primitives keep their shared token classes.
    expect(renderToStaticMarkup(createElement(Kicker, null, 'Fused Trait'))).toBe('<span class="obs-kicker">Fused Trait</span>');
    expect(renderToStaticMarkup(createElement(BodyText, null, 'Body copy'))).toBe('<p class="obs-body">Body copy</p>');
    expect(renderToStaticMarkup(createElement(MetaText, { className: 'num' }, '3 of 4'))).toBe('<span class="obs-meta num">3 of 4</span>');
  });

  it('forbids stale brand and retired wording across UI chrome and feature copy', () => {
    const stale: Array<[string, RegExp]> = [
      ['2.0 Build Planner & Sourcebook', /2\.0 Build Planner &(?:amp;)? Sourcebook/i],
      ['old Sourcebook brand', /\bsourcebook\b/i],
      ['Vote on GitHub', /Vote on GitHub/i],
      ['Submit on GitHub', /Submit on GitHub/i],
      ['Never invented', /Never invented/i],
      ['verified claim', /\bverified\b/i],
      ['Legacy preset', /Legacy preset/i],
      ['onboarding', /\bonboarding\b/i],
      ['no accounts claim', /\bno accounts\b/i],
      ['no tracking claim', /\bno tracking\b/i],
      ['builds stay on device claim', /(?:saved\s+)?builds stay on this device/i],
      ['saved on this device claim', /Saved on this device/i],
    ];
    for (const [label, re] of stale) expect(copyViolations(re), label).toEqual([]);
  });

  it('keeps the canonical brand and lean footer', () => {
    const html = read('index.html');
    const app = read('src/App.tsx');
    expect(html).toContain('<title>Siralim Atlas — Siralim Ultimate Build Planner</title>');
    expect(html).toContain('content="Siralim Atlas — Siralim Ultimate Build Planner"');
    expect(app).toContain('<span className="footer-title">Siralim Atlas</span>');
    expect(app).toContain('aria-label="Siralim Atlas — Home"');
    expect(app).not.toMatch(/\bSourcebook\b/i);
    const footerStart = app.indexOf('function ShellFooter()');
    const footerEnd = app.indexOf('function RoutedApp()');
    expect(footerStart).toBeGreaterThan(0);
    expect(footerEnd).toBeGreaterThan(footerStart);
    const footer = app.slice(footerStart, footerEnd);
    for (const needle of ['Siralim Atlas', 'GitHub', 'Owner']) {
      expect(footer, needle).toContain(needle);
    }
    for (const banned of [
      'Changelog', 'Siralim Wiki', 'Siralim Ultimate Build Planner', 'An unofficial fan-made planner',
      'Snapshot', 'to="/codex?tab=data">Data</Link>', 'to="/settings">Settings</Link>', 'No accounts',
      'No tracking', 'stay on this device', 'to="/tutorial"',
    ]) {
      expect(footer, banned).not.toContain(banned);
    }
  });

  it('keeps Submit/home/settings free of dead GitHub handoffs, onboarding and retired labels', () => {
    const submitSources = walkFiles(path.join(ROOT, 'src', 'features', 'submit'), (name) => /\.(ts|tsx)$/.test(name) && !name.includes('.test.'))
      .map((full) => ({ file: path.relative(ROOT, full).replace(/\\/g, '/'), text: fs.readFileSync(full, 'utf8') }));
    expect(copyViolations(/GitHub issue|githubIssueUrl|ISSUE_TEMPLATE|issues\/new|Copy packet|Open issue|Review issues|\.github\//i, submitSources)).toEqual([]);
    for (const source of submitSources) expect(source.text, source.file).not.toMatch(/\bGitHub\b/i);

    const home = [['HomePage', 'src/features/home/HomePage.tsx'], ['SharedCommunity', 'src/features/home/SharedCommunity.tsx'], ['SubmissionsPanel', 'src/features/home/SubmissionsPanel.tsx']] as const;
    for (const [name, file] of home) {
      const text = read(file);
      expect(text, `${name} onboarding`).not.toMatch(/\bonboarding\b/i);
      expect(text, `${name} GitHub vote/submit`).not.toMatch(/Vote on GitHub|Submit on GitHub|Open GitHub Issue/i);
    }
    const sections = read('src/features/settings/settingsSections.ts');
    expect(sections).not.toMatch(/Local workspace|Data backup|Data tools|App & updates/);
    expect(sections).toContain("label: 'Storage & backup'");
  });
});

/* ==========================================================================
   4. Mobile scroll invariants (contained overlay scrollers, chainable in-page).
   ========================================================================== */

function block(css: string, selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  return match ? match[1] : null;
}
function allBlocks(css: string, selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...css.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]!);
}

describe('mobile scroll guards', () => {
  it('keeps shell and overlay panels as contained touch scrollers', () => {
    const shell = stripComments(read('src/styles/shell.css'));
    expect(shell).not.toMatch(/\.app-shell\s*\*\s*\{[^}]*overscroll-behavior\s*:\s*contain/);
    const pane = block(shell, '.scroll-pane');
    expect(pane).toMatch(/overflow-y\s*:\s*auto/);
    expect(pane).toMatch(/overscroll-behavior\s*:\s*contain/);
    expect(pane).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
    expect(pane).toMatch(/touch-action\s*:\s*pan-y/);

    const overlay: Array<[string, string]> = [
      ['src/styles/base.css', '.modal-body'],
      ['src/features/sim/numbers.css', '.numbers-drawer-body'],
      ['src/features/sim/optimize.css', '.cnp-panel'],
      ['src/features/sim/sim.css', '.scn-panel'],
      ['src/features/codex/codex.css', '.codex-page.codex-root .codex-filters-panel'],
      ['src/features/codex/codex.css', '.codex-page.codex-root .codex-drawer-body'],
      ['src/features/data/data.css', '.data-drawer-body'],
      ['src/features/playbook/playbook.css', '.pb-options-sheet-body'],
      ['src/features/command/commandPalette.css', '.cmdk-body'],
    ];
    for (const [file, selector] of overlay) {
      const body = block(stripComments(read(file)), selector);
      expect(body, `${file} ${selector}`).toBeTruthy();
      expect(body, `${file} ${selector}`).toMatch(/overflow(-y)?\s*:\s*(auto|scroll)/);
      expect(body, `${file} ${selector}`).toMatch(/overscroll-behavior\s*:\s*contain/);
      expect(body, `${file} ${selector}`).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
    }
  });

  it('keeps mobile Codex as a two-row tab grid with More sheet and compact creature cards', () => {
    const css = stripComments(read('src/features/codex/codex.css'));
    const tabs = allBlocks(css, '.codex-page.codex-root .codex-tabs');
    expect(tabs.some((body) => /grid-template-columns\s*:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/.test(body) && /overflow\s*:\s*visible/.test(body))).toBe(true);
    const tab = allBlocks(css, '.codex-page.codex-root .codex-tab');
    expect(tab.some((body) => /min-height\s*:\s*40px/.test(body) && /height\s*:\s*40px/.test(body))).toBe(true);
    const cats = allBlocks(css, '.codex-page.codex-root .codex-cats');
    expect(cats.some((body) => /display\s*:\s*none/.test(body))).toBe(true);
    const more = allBlocks(css, '.codex-page.codex-root .codex-more-btn');
    expect(more.length).toBeGreaterThan(0);
    expect(more.some((body) => /display\s*:\s*none/.test(body))).toBe(true);
    const moreMobile = more.find((body) => /min-height\s*:\s*40px/.test(body));
    expect(moreMobile, 'mobile More category button 40px').toBeTruthy();
    const grid = allBlocks(css, '.codex-page.codex-root .codex-creature-grid');
    expect(grid.some((body) => /overflow\s*:\s*visible/.test(body) && /flex-direction\s*:\s*column/.test(body))).toBe(true);
    const row = allBlocks(css, '.codex-page.codex-root.is-compact .codex-creature-grid .codex-creature-row');
    expect(row.some((body) => /grid-template-areas\s*:\s*"name total"\s*"trait trait"/.test(body) && /min-width\s*:\s*0/.test(body))).toBe(true);
    expect(allBlocks(css, '.codex-page.codex-root.is-compact .codex-creature-grid .codex-grid-head').some((body) => /display\s*:\s*none/.test(body))).toBe(true);
    expect(allBlocks(css, '.codex-page.codex-root.is-compact .codex-creature-grid .codex-creature-row .codex-cg-stat').some((body) => /display\s*:\s*none/.test(body))).toBe(true);
    const total = allBlocks(css, '.codex-page.codex-root.is-compact .codex-creature-grid .codex-creature-row .codex-cg-stat.is-total');
    expect(total.some((body) => /grid-area\s*:\s*total/.test(body) && /display\s*:\s*flex/.test(body))).toBe(true);
    expect(css).toMatch(/\[data-compact-family='true'\]\s+\.codex-creature-grid\s+\.codex-cg-family\s*\{\s*display:\s*none/);
  });

  it('keeps workbench dock/pickers contained and in-page scrollers chainable', () => {
    const wb = stripComments(read('src/features/workbench/workbench.css'));
    const dock = block(wb, '.wb-dock.is-mobile-open .wb-dock-body');
    expect(dock).toMatch(/overflow-y\s*:\s*auto/);
    expect(dock).toMatch(/overscroll-behavior\s*:\s*contain/);
    expect(dock).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
    expect(dock).toMatch(/touch-action\s*:\s*pan-y/);
    expect(block(wb, '.wb-dock.is-mobile-open > .wb-dock-panel')).toMatch(/display\s*:\s*flex/);

    for (const [file, selector] of [
      ['src/features/workbench/workbench.css', '.wb-dock > .wb-dock-picker.dp'],
      ['src/features/workbench/dockPicker.css', '.wb-dock-picker.dp'],
    ] as Array<[string, string]>) {
      const body = allBlocks(stripComments(read(file)), selector).find((rule) => /overflow-y\s*:\s*auto/.test(rule));
      expect(body, `${file} ${selector}`).toBeTruthy();
      expect(body).toMatch(/overscroll-behavior\s*:\s*contain/);
      expect(body).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
      expect(body).toMatch(/touch-action\s*:\s*pan-y/);
    }
    for (const [file, selector] of [
      ['src/features/workbench/setup.css', '.setup-list'],
      ['src/features/workbench/setup.css', '.setup-perk-list'],
      ['src/features/workbench/workbench.css', '.wb-roster'],
      ['src/features/workbench/workbench.css', '.wb-team-panel .teamw > .teamw-panel'],
    ] as Array<[string, string]>) {
      const body = block(stripComments(read(file)), selector);
      expect(body, `${file} ${selector}`).toBeTruthy();
      expect(body, `${file} ${selector}`).not.toMatch(/overscroll-behavior\s*:\s*contain/);
      expect(body, `${file} ${selector}`).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
      expect(body, `${file} ${selector}`).toMatch(/touch-action\s*:\s*pan-y/);
    }
    for (const file of ['src/features/settings/settingsPage.css', 'src/features/playbook/playbook.css']) {
      const css = stripComments(read(file));
      const selector = file.includes('settings') ? '.settings-rail' : '.pb-rail';
      for (const body of allBlocks(css, selector)) expect(body, `${file} ${selector}`).not.toMatch(/overscroll-behavior\s*:\s*contain/);
    }
    const compare = stripComments(read('src/features/sim/compare.css'));
    expect(block(compare, '.cv-heat-scroll')).toMatch(/overflow-x\s*:\s*auto/);
    expect(block(compare, '.cv-heat-scroll')).toMatch(/overscroll-behavior-x\s*:\s*contain/);
    expect(block(compare, '.cv-heat-scroll')).not.toMatch(/touch-action\s*:\s*pan-x/);
  });
});
