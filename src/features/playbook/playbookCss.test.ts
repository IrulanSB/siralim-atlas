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

  it('uses 11–12px chrome type and compact mobile sticky toolbar row', () => {
    expect(playbookCss).toMatch(/\.pb-toolbar-inner\s*\{[^}]*min-height:\s*44px/s);
    expect(playbookCss).toMatch(/\.pb-inline-options-summary\s*\{[^}]*min-height:\s*34px/s);
    expect(playbookCss).toContain('.pb-btn-label { display: none; }');
    expect(playbookCss).not.toMatch(/\.pb-toolbar[^{]*\{[^}]*font-size:\s*(?:9|10)(?:\.\d+)?px/s);
  });
});
