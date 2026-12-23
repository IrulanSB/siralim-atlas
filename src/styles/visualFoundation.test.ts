// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import path from 'node:path';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BodyText, Kicker, MetaText } from '../components/obsidian';

const readCss = (name: string) => fs.readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const files = {
  'base.css': readCss('base.css'),
  'obsidian.css': readCss('obsidian.css'),
  'motion.css': readCss('motion.css'),
} as const;

interface CssRule {
  file: string;
  selector: string;
  body: string;
}

function parseRules(css: string, file: string): CssRule[] {
  const clean = stripComments(css);
  const rules: CssRule[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(clean))) {
    const selector = match[1].trim().replace(/\s+/g, ' ');
    if (!selector) continue;
    rules.push({ file, selector, body: match[2] });
  }
  return rules;
}

const rules = Object.entries(files).flatMap(([file, css]) => parseRules(css, file));

function rootTokens(css: string): Record<string, string> {
  const clean = stripComments(css);
  const match = /:root\s*\{([^}]*)\}/.exec(clean);
  const tokens: Record<string, string> = {};
  if (!match) return tokens;
  for (const decl of match[1].split(';')) {
    const index = decl.indexOf(':');
    if (index < 0) continue;
    const name = decl.slice(0, index).trim();
    const value = decl.slice(index + 1).trim();
    if (name.startsWith('--')) tokens[name] = value;
  }
  return tokens;
}

const baseTokens = rootTokens(files['base.css']);
const obsidianTokens = rootTokens(files['obsidian.css']);
const motionTokens = rootTokens(files['motion.css']);

/* ---------- contrast math (WCAG 2.x) ---------- */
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

describe('visual system tokens — contrast', () => {
  it('uses AA --faint and keeps all text/accent tokens >= 4.5:1 on panel surfaces', () => {
    expect(resolveColor(baseTokens, '--faint')).toBe('#8f9887');
    const panels = ['--panel', '--panel-2', '--panel-3', '--bg', '--bg-inset'].map((name) => ({
      name,
      color: resolveColor(baseTokens, name),
    }));
    for (const panel of panels) {
      expect(panel.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    const textTokens = [
      '--ink', '--ink-soft', '--muted', '--faint', '--gold', '--gold-bright',
      '--success', '--warning', '--danger', '--info', '--violet', '--ember',
      '--class-chaos', '--class-life', '--class-death', '--class-nature', '--class-sorcery',
    ];
    for (const token of textTokens) {
      const color = resolveColor(baseTokens, token);
      expect(color, token).toMatch(/^#[0-9a-f]{6}$/i);
      for (const panel of panels) {
        const ratio = contrast(color, panel.color);
        expect(ratio, `${token} on ${panel.name} (${color} / ${panel.color})`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(resolveColor(baseTokens, '--faint'), resolveColor(baseTokens, '--panel'))).toBeGreaterThanOrEqual(4.5);
    expect(baseTokens['--muted-foreground']).toBe('var(--muted)');
  });
});

describe('visual system tokens — typography floor', () => {
  const decorativeSelectors = [
    '.class-glyph',
    '.sprite-fallback',
    '.motion-print-seal-text',
  ];

  it('defines 11px UI floor, 12px body and 10.5–11px mono metadata tokens', () => {
    expect(baseTokens['--text-ui']).toBe('11px');
    expect(baseTokens['--text-body']).toBe('12px');
    expect(parseFloat(baseTokens['--text-meta-floor'])).toBe(10.5);
    const meta = parseFloat(baseTokens['--text-meta']);
    expect(meta).toBeGreaterThanOrEqual(10.5);
    expect(meta).toBeLessThanOrEqual(11);
    const bodyRule = rules.find((rule) => rule.file === 'base.css' && rule.selector === 'body');
    expect(bodyRule?.body).toContain('font-size: var(--text-body)');
    expect(baseTokens['--lh-body']).toBe('1.3');
  });

  it('has no text below 11px in shared primitives except documented decorative glyphs/SVG art', () => {
    const violations: string[] = [];
    for (const rule of rules) {
      if (decorativeSelectors.some((selector) => rule.selector.includes(selector))) continue;
      const sizes: number[] = [];
      for (const match of rule.body.matchAll(/(?:^|;)\s*font-size\s*:\s*([0-9.]+)px/g)) {
        sizes.push(Number(match[1]));
      }
      for (const match of rule.body.matchAll(/(?:^|;)\s*font\s*:\s*([^;]+)/g)) {
        const size = /(?:^|\s)([0-9]+(?:\.[0-9]+)?)px(?:\/|\s|$)/.exec(match[1]);
        if (size) sizes.push(Number(size[1]));
      }
      for (const size of sizes) {
        if (size < 11) violations.push(`${rule.file} ${rule.selector} -> ${size}px`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps body copy at 12px in shared primitives without increasing line boxes', () => {
    const selectors = ['.modal-body', '.empty-body', '.obs-trait-text', '.obs-acc-content', '.obs-diorama-line', '.obs-body'];
    for (const selector of selectors) {
      const rule = rules.find((r) => r.selector === selector);
      expect(rule, selector).toBeTruthy();
      expect(rule?.body, selector).toMatch(/font-size:\s*(12px|var\(--text-body\))/);
    }
    expect(rules.find((r) => r.selector === '.obs-meta')?.body).toContain('var(--text-meta)');
    expect(rules.find((r) => r.selector === '.eyebrow')?.body).toContain('var(--text-meta)');
  });
});

describe('visual system tokens — controls, corners, flat surfaces', () => {
  it('defines 28–32px desktop controls and 44px touch primitives', () => {
    expect(baseTokens['--control-h']).toBe('28px');
    expect(baseTokens['--control-h-lg']).toBe('32px');
    expect(baseTokens['--touch-target']).toBe('44px');
    const values = [parseFloat(baseTokens['--control-h']), parseFloat(baseTokens['--control-h-lg'])];
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(28);
      expect(value).toBeLessThanOrEqual(32);
    }
    expect(baseTokens['--touch-target']).toBe('44px');
    expect(files['base.css']).toMatch(/@media \(pointer: coarse\)\s*\{\s*:root\s*\{[^}]*--control-h:\s*var\(--touch-target\)/);
    for (const selector of ['.btn', '.input, .select, textarea.input', '.icon-btn', '.search-field', '.stepper']) {
      const rule = rules.find((r) => r.file === 'base.css' && r.selector === selector);
      expect(rule?.body, selector).toMatch(/var\(--control-h\)/);
    }
    for (const selector of ['input.obs-field, select.obs-field', '.obs-field-wrap, .search-field.obs-field', '.obs-acc-head, details.obs-acc > summary', '.obs-tab']) {
      const rule = rules.find((r) => r.file === 'obsidian.css' && r.selector === selector);
      expect(rule?.body, selector).toMatch(/var\(--control-h\)/);
    }
  });

  it('keeps 2–3px corners everywhere in shared CSS', () => {
    expect(baseTokens['--radius-sm']).toBe('2px');
    expect(baseTokens['--radius']).toBe('3px');
    expect(baseTokens['--radius-lg']).toBe('3px');
    const violations: string[] = [];
    for (const rule of rules) {
      for (const match of rule.body.matchAll(/border-radius\s*:\s*([^;]+)/g)) {
        const value = match[1];
        const px = [...value.matchAll(/([0-9]+(?:\.[0-9]+)?)px/g)].map((m) => Number(m[1]));
        for (const size of px) {
          if (size > 3) violations.push(`${rule.file} ${rule.selector} -> ${size}px`);
        }
        if (/%/.test(value)) violations.push(`${rule.file} ${rule.selector} -> ${value.trim()}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('has no gradients, glows or colored outer shadows in shared CSS', () => {
    for (const [file, css] of Object.entries(files)) {
      const clean = stripComments(css);
      expect(clean, `${file} gradient`).not.toMatch(/(?:linear|radial|conic)-gradient\s*\(/);
      expect(clean, `${file} text-shadow`).not.toMatch(/text-shadow\s*:/);
      expect(clean, `${file} drop-shadow`).not.toMatch(/drop-shadow\s*\(/);
      expect(clean, `${file} blur filter`).not.toMatch(/filter\s*:\s*[^;]*blur/);
    }
    expect(obsidianTokens['--obs-glow-gold']).toBe('none');
    expect(obsidianTokens['--obs-glow-violet']).toBe('none');
    for (const [name, value] of Object.entries(obsidianTokens)) {
      if (name.startsWith('--obs-grad-')) {
        expect(value, name).not.toMatch(/gradient\s*\(/);
      }
    }
    const badShadows: string[] = [];
    for (const rule of rules) {
      for (const match of rule.body.matchAll(/box-shadow\s*:\s*([^;]+)/g)) {
        const value = match[1].trim();
        const neutralBlack = /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,/.test(value);
        const inset = value.startsWith('inset');
        if (!neutralBlack && !inset) badShadows.push(`${rule.file} ${rule.selector} -> ${value}`);
      }
    }
    expect(badShadows).toEqual([]);
    expect(baseTokens['--shadow-1']).toMatch(/rgba\(0,\s*0,\s*0/);
    expect(baseTokens['--shadow-2']).toMatch(/rgba\(0,\s*0,\s*0/);
  });

  it('ships the InfoTip styles and drops the legacy .obs-tooltip shim', () => {
    for (const selector of ['.info-tip', '.info-tip-trigger', '.info-tip-pop', '.info-tip-title', '.info-tip-body']) {
      expect(rules.some((r) => r.file === 'obsidian.css' && r.selector.includes(selector)), selector).toBe(true);
    }
    expect(files['obsidian.css']).not.toContain('.obs-tooltip');
    expect(files['obsidian.css']).not.toContain('linear-gradient');
  });
});

describe('motion foundation', () => {
  function ms(value: string): number {
    const match = /^([0-9.]+)ms$/.exec(value.trim());
    expect(match, value).toBeTruthy();
    return Number(match![1]);
  }

  it('defines micro/state/showpiece tokens in range in base, obsidian and motion CSS', () => {
    for (const tokens of [baseTokens, obsidianTokens, motionTokens]) {
      const micro = ms(tokens['--motion-micro']);
      const state = ms(tokens['--motion-state']);
      const showpiece = ms(tokens['--motion-showpiece']);
      expect(micro).toBeGreaterThanOrEqual(100);
      expect(micro).toBeLessThanOrEqual(150);
      expect(state).toBeGreaterThanOrEqual(180);
      expect(state).toBeLessThanOrEqual(280);
      expect(showpiece).toBeGreaterThanOrEqual(300);
      expect(showpiece).toBeLessThanOrEqual(450);
      expect(tokens['--motion-ease-out']).toContain('cubic-bezier');
      expect(tokens['--motion-ease-spring']).toContain('cubic-bezier');
    }
    expect(baseTokens['--motion-micro']).toBe(obsidianTokens['--motion-micro']);
    expect(baseTokens['--motion-state']).toBe(obsidianTokens['--motion-state']);
    expect(baseTokens['--motion-showpiece']).toBe(obsidianTokens['--motion-showpiece']);
    expect(baseTokens['--motion-micro']).toBe(motionTokens['--motion-micro']);
    expect(baseTokens['--motion-state']).toBe(motionTokens['--motion-state']);
    expect(baseTokens['--motion-showpiece']).toBe(motionTokens['--motion-showpiece']);
  });

  it('keeps legacy motion/duration aliases in range for feature CSS compatibility', () => {
    const resolve = (tokens: Record<string, string>, value: string): string => {
      let current = value.trim();
      for (let depth = 0; depth < 5 && current.startsWith('var('); depth += 1) {
        const inner = /^var\((--[a-zA-Z0-9_-]+)\)$/.exec(current)?.[1];
        if (!inner) break;
        current = (tokens[inner] ?? '').trim();
      }
      return current;
    };
    expect(baseTokens['--obs-d1']).toBe('var(--motion-micro)');
    expect(ms(resolve(baseTokens, baseTokens['--obs-d2']))).toBeGreaterThanOrEqual(180);
    expect(ms(resolve(baseTokens, baseTokens['--obs-d2']))).toBeLessThanOrEqual(280);
    expect(baseTokens['--obs-d3']).toBe('var(--motion-state)');
    expect(ms(baseTokens['--obs-d4'])).toBeGreaterThanOrEqual(300);
    expect(ms(baseTokens['--obs-d4'])).toBeLessThanOrEqual(450);
    expect(motionTokens['--motion-fast']).toBe('var(--motion-micro)');
    expect(ms(resolve(motionTokens, motionTokens['--motion-fast']))).toBeGreaterThanOrEqual(100);
    expect(ms(resolve(motionTokens, motionTokens['--motion-fast']))).toBeLessThanOrEqual(150);
    expect(ms(resolve(motionTokens, motionTokens['--motion-mid']))).toBeGreaterThanOrEqual(180);
    expect(ms(resolve(motionTokens, motionTokens['--motion-mid']))).toBeLessThanOrEqual(280);
    expect(ms(resolve(motionTokens, motionTokens['--motion-pop']))).toBeGreaterThanOrEqual(180);
    expect(ms(resolve(motionTokens, motionTokens['--motion-pop']))).toBeLessThanOrEqual(280);
    expect(ms(resolve(motionTokens, motionTokens['--motion-draw']))).toBeGreaterThanOrEqual(300);
    expect(ms(resolve(motionTokens, motionTokens['--motion-draw']))).toBeLessThanOrEqual(450);
    expect(ms(resolve(motionTokens, motionTokens['--motion-sweep']))).toBeGreaterThanOrEqual(300);
    expect(ms(resolve(motionTokens, motionTokens['--motion-sweep']))).toBeLessThanOrEqual(450);
  });

  it('provides helper classes for micro/state/showpiece/one-shot enter and in-flight spin', () => {
    const required = [
      '.motion-micro', '.motion-state', '.motion-showpiece', '.motion-enter',
      '.motion-enter-scale', '.motion-slide-in', '.motion-reveal', '.motion-inflight-spin',
    ];
    for (const selector of required) {
      const rule = rules.find((r) => r.file === 'motion.css' && r.selector === selector);
      expect(rule, selector).toBeTruthy();
    }
    expect(rules.find((r) => r.selector === '.motion-enter')?.body).toContain('var(--motion-state)');
    expect(rules.find((r) => r.selector === '.motion-reveal')?.body).toContain('var(--motion-showpiece)');
    expect(rules.find((r) => r.selector === '.motion-showpiece')?.body).toContain('animation-iteration-count: 1');
    const reduced = stripComments(files['motion.css']).split('@media (prefers-reduced-motion: reduce)')[1] ?? '';
    expect(reduced.length).toBeGreaterThan(100);
    expect(reduced).toContain('animation: none !important');
    for (const helper of ['.motion-enter', '.motion-reveal', '.motion-inflight-spin', '.motion-showpiece']) {
      expect(reduced).toContain(helper);
    }
    expect(stripComments(files['base.css'])).toContain('@media (prefers-reduced-motion: reduce)');
    expect(stripComments(files['obsidian.css'])).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('reserves infinite animations for real in-flight states only', () => {
    const looping = rules.filter((rule) => /animation[^;]*\binfinite\b/.test(rule.body));
    expect(looping.length).toBeGreaterThan(0);
    for (const rule of looping) {
      expect(
        /is-running|is-saving|motion-inflight-spin/.test(rule.selector),
        `${rule.file} ${rule.selector} loops unconditionally`,
      ).toBe(true);
    }
    // Loops from the ink sigil are scoped to the saving state, never idle/saved.
    expect(rules.some((r) => r.selector === '.ink-save-ink' && /infinite/.test(r.body))).toBe(false);
    expect(rules.some((r) => r.selector === '.ink-save-wave' && /infinite/.test(r.body))).toBe(false);
  });

  it('deletes obsolete unused keyframes while keeping every remaining keyframe referenced', () => {
    const obsolete = [
      'fade-in', 'pop-in', 'obs-merge-core', 'obs-sigil-surge', 'obs-burst-spark',
      'obs-gem-spark', 'obs-scry-spin', 'obs-save-pulse', 'obs-hl-pulse',
    ];
    const keyframes: string[] = [];
    for (const css of Object.values(files)) {
      const clean = stripComments(css);
      for (const match of clean.matchAll(/@keyframes\s+([a-zA-Z0-9_-]+)/g)) {
        keyframes.push(match[1]);
        expect(obsolete, match[1]).not.toContain(match[1]);
      }
    }
    expect(keyframes.length).toBeGreaterThan(20);

    const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const sources: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(css|ts|tsx)$/.test(entry.name)) sources.push(full);
      }
    };
    walk(srcDir);
    sources.push(path.resolve(srcDir, '..', 'index.html'));
    const texts = sources.map((file) => {
      try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
    });
    const unused = keyframes.filter((name) => {
      const re = new RegExp(`\\b${name}\\b`, 'g');
      const total = texts.reduce((sum, text) => sum + (text.match(re)?.length ?? 0), 0);
      return total <= 1;
    });
    expect(unused).toEqual([]);
  });
});

describe('typography primitives', () => {
  it('render Kicker, BodyText and MetaText with the shared token classes', () => {
    const kicker = renderToStaticMarkup(createElement(Kicker, null, 'Fused Trait'));
    expect(kicker).toBe('<span class="obs-kicker">Fused Trait</span>');
    const kickerDiv = renderToStaticMarkup(createElement(Kicker, { as: 'div', className: 'extra' }, 'Kicker'));
    expect(kickerDiv).toBe('<div class="obs-kicker extra">Kicker</div>');

    const body = renderToStaticMarkup(createElement(BodyText, null, 'Body copy'));
    expect(body).toBe('<p class="obs-body">Body copy</p>');
    const bodyDiv = renderToStaticMarkup(createElement(BodyText, { as: 'div', id: 'help', className: 'tight' }, 'Help'));
    expect(bodyDiv).toBe('<div class="obs-body tight" id="help">Help</div>');

    const meta = renderToStaticMarkup(createElement(MetaText, { className: 'num' }, '3 of 4'));
    expect(meta).toBe('<span class="obs-meta num">3 of 4</span>');
  });
});
