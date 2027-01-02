import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('acquisition context menus and neutral no-source wording', () => {
  it('wires task rows, route cards, shopping lines, queue rows, phases and route filters', () => {
    const parts = read('src/features/acquisition/AcquisitionParts.tsx');
    expect(parts).toContain("from '../../components/ContextMenu'");
    expect(parts).toContain('useContextMenuTrigger(menu');
    for (const label of ["'Mark done'", "'Mark not done'", "'Copy name'", "'Copy task details'", "'Open in Codex'"]) {
      expect(parts, label).toContain(label);
    }

    const farm = read('src/features/acquisition/FarmBoardView.tsx');
    expect(farm).toContain('useContextMenuDelegation(menu');
    expect(farm).toContain("'Mark route done'");
    expect(farm).toContain("'Clear route'");
    expect(farm).toContain("'Copy route name'");
    expect(farm).toContain("'Copy missing items in route'");

    const route = read('src/features/acquisition/RouteCommandView.tsx');
    expect(route).toContain('useContextMenuTrigger(nextMenu');
    expect(route).toContain('useContextMenuDelegation(queueMenu');
    expect(route).toContain('useContextMenuDelegation(mapMenu');
    expect(route).toContain('useContextMenuDelegation(phaseMenu');
    for (const label of [
      "'Jump to task'", "'Mark phase done'", "'Clear phase'", "'Copy phase name'",
      "'Copy no-source list'", "'Mark done'", "'Show in list'",
    ]) {
      expect(route, label).toContain(label);
    }

    const cards = read('src/features/acquisition/AcquisitionCards.tsx');
    expect(cards).toContain('useContextMenuDelegation(menu');
    expect(cards).toContain("'Copy line'");
    expect(cards).toContain("'Copy item name'");
    expect(cards).toContain("'Filter to this route'");
    expect(cards).toContain("'Clear route filter'");
  });

  it('uses neutral no-source wording and hides zero no-source counts', () => {
    const files = [
      'src/features/acquisition/AcquisitionParts.tsx',
      'src/features/acquisition/AcquisitionCards.tsx',
      'src/features/acquisition/FarmBoardView.tsx',
      'src/features/acquisition/RouteCommandView.tsx',
      'src/features/acquisition/AcquisitionButton.tsx',
      'src/features/acquisition/acquisitionUi.ts',
    ];
    const combined = files.map(read).join('\n');
    for (const stale of ['Unknown sources', 'unknown left', 'Copy unknown list', 'unknown source']) {
      expect(combined, stale).not.toContain(stale);
    }
    expect(combined).toContain('No source recorded');
    expect(combined).toContain('Copy no-source list');
    expect(combined).toContain("label: 'No source'");
    expect(read('src/features/acquisition/RouteCommandView.tsx')).toContain('remainingCounts.unknown > 0 ? (');
    expect(read('src/features/acquisition/FarmBoardView.tsx')).toContain('remainingCounts.unknown > 0 ?');
    expect(read('src/lib/acquisitionRoutes.ts')).toContain('unknown: ACQUISITION_NO_SOURCE_LABEL');
  });
});
