import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('compare context menus', () => {
  it('wires shared ContextMenu options on contenders, picker rows, party tiles, scenarios, matrix and scorecard', () => {
    const compare = read('src/features/sim/ComparePage.tsx');
    expect(compare).toContain("from '../../components/ContextMenu'");
    expect(compare).toContain('useContextMenuDelegation(pageMenu');
    for (const label of [
      "'Open build'", "'Open shared page'", "'Swap build…'", "'View details'", "'Save a copy'",
      "'Copy build name'", "'Copy build link'", "'Copy shared link'", "'Remove from compare'",
      '`Add ${name}`', '`Swap in ${name}`',
    ]) {
      expect(compare, label).toContain(label);
    }
    expect(compare).toContain('onRemove={removeScenarioByKey}');
    expect(compare).toContain('data-compare-pick-source="library"');
    expect(compare).toContain('data-compare-pick-source="mine"');
    expect(compare).toContain('data-compare-details-build={idx}');
    expect(compare).toContain('{pageMenu.menu}');
    expect(compare).toContain('tabIndex={0}');
    expect(compare).not.toContain('onContextMenu={(e) => e.preventDefault()}');

    const party = read('src/features/sim/compare/PartyStrip.tsx');
    expect(party).toContain('useContextMenuDelegation(menu');
    expect(party).toContain("'Copy creature name'");
    expect(party).toContain("'Copy fusion name'");
    expect(party).toContain("'Open in Codex'");
    expect(party).toContain('data-creature-id=');
    expect(party).toContain('{menu.menu}');

    const tabs = read('src/features/sim/compare/ScenarioTabs.tsx');
    expect(tabs).toContain('useContextMenuDelegation(menu');
    expect(tabs).toContain("'Select scenario'");
    expect(tabs).toContain("'Copy scenario name'");
    expect(tabs).toContain("'Remove scenario'");
    expect(tabs).toContain('onRemove?: (key: string) => void;');
    expect(tabs).toContain('ctx.onKeyDown(e)');

    const matrix = read('src/features/sim/compare/ScenarioMatrix.tsx');
    expect(matrix).toContain('useContextMenuDelegation(menu');
    for (const label of [
      "'Open scenario'", "'Copy scenario name'", "'Remove scenario'", "'Open build details'",
      "'Copy build name'", "'Save a copy'", "'Remove from compare'",
    ]) {
      expect(matrix, label).toContain(label);
    }

    const next = read('src/features/sim/compare/NextUpgrades.tsx');
    expect(next).toContain('data-compare-entry-key={entry.key}');

    const solo = read('src/features/sim/compare/SoloScorecard.tsx');
    expect(solo).toContain('useContextMenuTrigger(menu');
    expect(solo).toContain("'Copy scenario name'");
    expect(solo).toContain("'Copy scorecard summary'");
  });
});
