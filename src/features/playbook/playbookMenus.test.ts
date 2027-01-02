import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('playbook context menus', () => {
  it('wires TOC, checklist, sources and party-card menus without overriding inputs', () => {
    const page = read('src/features/playbook/PlaybookPage.tsx');
    expect(page).toContain("from '../../components/ContextMenu'");
    expect(page).toContain('useContextMenuDelegation(sheetMenu');
    for (const label of [
      "'Jump to section'", "'Copy section name'", "'Mark done'", "'Mark not done'",
      "'Copy step text'", "'Copy shopping item'", "'Copy source text'", "'Copy link'",
      "'Copy item name'", "'Copy creature name'", "'Copy fusion name'", "'Open in Codex'",
    ]) {
      expect(page, label).toContain(label);
    }
    expect(page).toContain("if (target.closest('input,textarea,select,label')) return null;");
    expect(page).toContain('{...sheetMenuCtx}');
    expect(page).toContain('{sheetMenu.menu}');
    expect(page).toContain('tabIndex={0}');

    const sheets = read('src/features/playbook/PlaybookSheets.tsx');
    expect(sheets).toContain('data-creature-name={creature?.name ?? \'\'}');
    expect(sheets).toContain('data-fusion-name={partner?.name ?? \'\'}');
    expect(sheets).toContain('data-creature-id={slot.creatureId ?? \'\'}');
    expect(sheets).toContain('plan-source-item is-compact');
  });
});
