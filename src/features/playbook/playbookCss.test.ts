import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const playbookCss = fs.readFileSync(path.join(root, 'src/features/playbook/playbook.css'), 'utf8');
const planCss = fs.readFileSync(path.join(root, 'src/features/plan/plan.css'), 'utf8');

describe('v4 CSS cleanup (bundled + standalone Playbook export sources)', () => {
  it('removes dead legacy Obsidian/Plan chrome but keeps parchment sheet + print rules', () => {
    const bundled = `${planCss}\n${playbookCss}`;
    for (const dead of [
      '.plan-toolbar', '.plan-share', '.plan-toast', '.plan-foot', '.plan-missing',
      '.plan-page-heading', '.plan-head-notes', '.plan-head-snapshot', '.plan-anoint-table',
      '.pb-options {', '.pb-export-menu', '.pb-snapshot-bar',
    ]) {
      expect(bundled.includes(dead), dead).toBe(false);
    }
    expect(bundled).toContain('.plan-doc {');
    expect(bundled).toContain('.plan-doc.plan-page-sheet');
    expect(bundled).toContain('@media print');
    expect(playbookCss).toContain('.pb-snapshot-chip');
    expect(playbookCss).toContain('.pb-options-sheet');
    expect(playbookCss).toContain('.pb-export-sheet');
    expect(playbookCss).toContain('.pb-rail');
  });

  it('uses 11–12px chrome type, labelled mobile controls and single-row 44px sticky toolbar/pager', () => {
    expect(playbookCss).toMatch(/\.pb-toolbar-inner\s*\{[^}]*min-height:\s*33px/s);
    expect(playbookCss).toMatch(/\.pb-inline-options-summary\s*\{[^}]*min-height:\s*34px/s);
    // Mobile actions keep visible labels instead of collapsing to unlabeled 32px icons.
    expect(playbookCss).not.toMatch(/\.pb-btn-label\s*\{\s*display:\s*none/);
    expect(playbookCss).not.toMatch(/\.pb-print-btn\s*\{\s*width:\s*32px/);
    expect(playbookCss).toMatch(/@media screen and \(max-width: 720px\)[\s\S]*?\.pb-toolbar-inner\s*\{[^}]*height:\s*44px/s);
    expect(playbookCss).toMatch(/@media screen and \(max-width: 720px\)[\s\S]*?\.pb-pager-jump\s*\{\s*display:\s*none/s);
    expect(playbookCss).toMatch(/@media screen and \(max-width: 720px\)[\s\S]*?\.pb-pager-btn\s*\{[^}]*min-height:\s*44px/s);
    expect(playbookCss).toMatch(/\.pb-overflow-item\s*\{[^}]*min-height:\s*48px/s);
    expect(playbookCss).toMatch(/\.pb-jump-item\s*\{[^}]*min-height:\s*32px/s);
    expect(playbookCss).not.toMatch(/\.pb-toolbar[^{]*\{[^}]*font-size:\s*(?:9|10)(?:\.\d+)?px/s);
  });

  it('stacks the At a glance overview table on phone screens only and keeps print/desktop table styles', () => {
    expect(playbookCss).toMatch(/@media screen and \(max-width: 720px\)\s*\{[\s\S]*?\.pb-overview \.plan-overview-table thead\s*\{\s*display:\s*none/s);
    expect(playbookCss).toMatch(/\.pb-overview \.plan-overview-table td::before\s*\{[^}]*content:\s*attr\(data-label\)/s);
    const pageSource = fs.readFileSync(path.join(root, 'src/features/playbook/PlaybookPage.tsx'), 'utf8');
    for (const label of ['Slot', 'Creature', 'Artifact', 'Traits', 'Relic']) {
      expect(pageSource).toContain(`data-label="${label}"`);
    }
    // Mobile sticky stack uses the 0px mobile workspace offset; desktop keeps the 34px nav offset.
    expect(playbookCss).toContain('--pb-workspace-h: var(--workspace-h, 34px)');
    expect(playbookCss).toMatch(/@media screen and \(max-width: 720px\)[\s\S]*?--pb-workspace-h:\s*0px/);
  });
});
