import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('riddle solver context menus', () => {
  it('wires row, answer, result and example menus while leaving input paste native', () => {
    const modal = read('src/features/riddles/RiddleSolverModal.tsx');
    const css = read('src/features/riddles/riddleSolverModal.css');
    expect(modal).toContain("from '../../components/ContextMenu'");
    expect(modal).toContain('useContextMenuDelegation(menu');
    for (const label of [
      "'Open in Codex'", "'Copy answer'", "'Copy entity name'", "'Copy riddle text'",
      "'Clear input'", "'Use this example'", "'Copy example'",
    ]) {
      expect(modal, label).toContain(label);
    }
    expect(modal).toContain("if (target.closest('input,textarea,select,label')) return null;");
    expect(modal).toContain('data-riddle-href={row.href}');
    expect(modal).toContain('data-riddle-copy={`${answer.entityName} — ${answer.factLabel}: ${answer.answer}`}');
    expect(modal).toContain('{menu.menu}');
    expect(css).toContain('.riddle-content { display: contents; }');
  });
});
