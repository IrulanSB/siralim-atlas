// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import path from 'node:path';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => fs.readFileSync(path.resolve(root, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function block(css: string, selector: string): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  return match ? match[1] : null;
}

describe('v4.2.2 mobile scroll hygiene', () => {
  it('never applies overscroll containment to every shell descendant (overflow:hidden touch trap)', () => {
    const shell = read('src/styles/shell.css');
    expect(shell).not.toMatch(/\.app-shell\s*\*\s*\{[^}]*overscroll-behavior\s*:\s*contain/);
    expect(block(shell, '.scroll-pane')).toMatch(/overflow-y\s*:\s*auto/);
    expect(block(shell, '.scroll-pane')).toMatch(/overscroll-behavior\s*:\s*contain/);
    expect(block(shell, '.scroll-pane')).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
    expect(block(shell, '.scroll-pane')).toMatch(/touch-action\s*:\s*pan-y/);
  });

  it('gives top-level overlay panels their own contained touch scroller', () => {
    const checks: Array<[string, string]> = [
      ['src/styles/base.css', '.modal-body'],
      ['src/features/sim/numbers.css', '.numbers-drawer-body'],
      ['src/features/sim/optimize.css', '.cnp-panel'],
      ['src/features/sim/optimize/jobsStrip.css', '.opt-jobs-pop-body'],
      ['src/features/sim/sim.css', '.scn-panel'],
      ['src/features/codex/codex.css', '.codex-page.codex-root .codex-filters-panel'],
      ['src/features/codex/codex.css', '.codex-page.codex-root .codex-drawer-body'],
      ['src/features/data/data.css', '.data-drawer-body'],
      ['src/features/playbook/playbook.css', '.pb-options-sheet-body'],
      ['src/features/command/commandPalette.css', '.cmdk-body'],
    ];
    for (const [file, selector] of checks) {
      const body = block(read(file), selector);
      expect(body, `${file} ${selector}`).toBeTruthy();
      expect(body, `${file} ${selector}`).toMatch(/overflow(-y)?\s*:\s*(auto|scroll)/);
      expect(body, `${file} ${selector}`).toMatch(/overscroll-behavior\s*:\s*contain/);
      expect(body, `${file} ${selector}`).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
    }
  });

  it('keeps in-page scroll boxes chainable (no contain trap when content fits)', () => {
    const inPage: Array<[string, string]> = [
      ['src/features/settings/settingsPage.css', '.settings-rail'],
      ['src/features/playbook/playbook.css', '.pb-rail'],
      ['src/features/tutorial/tutorial.css', '.tutorial-page .tut-tx-scroll'],
    ];
    for (const [file, selector] of inPage) {
      const css = read(file);
      // Rails live inside a media query, so just inspect the first block matching the selector.
      const rules = [...css.matchAll(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]);
      expect(rules.length, `${file} ${selector}`).toBeGreaterThan(0);
      for (const body of rules) expect(body, `${file} ${selector}`).not.toMatch(/overscroll-behavior\s*:\s*contain/);
    }
  });

  it('makes the mobile workbench inspector sheet body the contained touch scroller', () => {
    const wb = read('src/features/workbench/workbench.css');
    const body = block(wb, '.wb-dock.is-mobile-open .wb-dock-body');
    expect(body).toBeTruthy();
    expect(body).toMatch(/overflow-y\s*:\s*auto/);
    expect(body).toMatch(/overscroll-behavior\s*:\s*contain/);
    expect(body).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
    expect(body).toMatch(/touch-action\s*:\s*pan-y/);
    const panel = block(wb, '.wb-dock.is-mobile-open > .wb-dock-panel');
    expect(panel).toBeTruthy();
    expect(panel).toMatch(/display\s*:\s*flex/);
    expect(panel).toMatch(/flex-direction\s*:\s*column/);
    expect(panel).toMatch(/overflow\s*:\s*hidden/);
  });

  it('adds touch momentum to the docked picker sheet', () => {
    for (const [file, selector] of [
      ['src/features/workbench/workbench.css', '.wb-dock > .wb-dock-picker.dp'],
      ['src/features/workbench/dockPicker.css', '.wb-dock-picker.dp'],
    ] as Array<[string, string]>) {
      const css = read(file);
      const rules = [...css.matchAll(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]!);
      const body = rules.find((r) => /overflow-y\s*:\s*auto/.test(r));
      expect(body, `${file} ${selector}`).toBeTruthy();
      expect(body).toMatch(/overscroll-behavior\s*:\s*contain/);
      expect(body).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
      expect(body).toMatch(/touch-action\s*:\s*pan-y/);
    }
  });

  it('keeps workbench in-page scrollers chainable with touch momentum', () => {
    const setup = read('src/features/workbench/setup.css');
    const wb = read('src/features/workbench/workbench.css');
    for (const [css, selector] of [
      [setup, '.setup-list'],
      [setup, '.setup-perk-list'],
    ] as Array<[string, string]>) {
      const body = block(css, selector);
      expect(body, selector).toBeTruthy();
      expect(body).not.toMatch(/overscroll-behavior\s*:\s*contain/);
      expect(body).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
      expect(body).toMatch(/touch-action\s*:\s*pan-y/);
    }
    for (const selector of ['.wb-roster', '.wb-team-panel .teamw > .teamw-panel']) {
      const body = block(wb, selector);
      expect(body, selector).toBeTruthy();
      expect(body).toMatch(/-webkit-overflow-scrolling\s*:\s*touch/);
      expect(body).toMatch(/touch-action\s*:\s*pan-y/);
    }
  });

  it('keeps horizontal strips x-only so vertical pans chain to the page', () => {
    const compare = read('src/features/sim/compare.css');
    expect(block(compare, '.cv-heat-scroll')).toMatch(/overflow-x\s*:\s*auto/);
    expect(block(compare, '.cv-heat-scroll')).toMatch(/overscroll-behavior-x\s*:\s*contain/);
    expect(block(compare, '.cv-heat-scroll')).not.toMatch(/touch-action\s*:\s*pan-x/);
    const codex = read('src/features/codex/codex.css');
    expect(block(codex, '.codex-page.codex-root .codex-creature-grid')).toMatch(/overflow-x\s*:\s*auto/);
    expect(block(codex, '.codex-page.codex-root .codex-creature-grid')).toMatch(/overscroll-behavior-x\s*:\s*contain/);
  });
});
