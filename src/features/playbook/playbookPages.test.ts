import { describe, expect, it } from 'vitest';
import {
  countPlannedPages, pageBudgetForPaper, pageLabel, planCommentaryRows, planDocument, splitTextForPlanning,
  type PlanSectionInput,
} from './playbookPages';

describe('deterministic Playbook page planner', () => {
  it('splits row blocks across pages without losing rows, keeping headers per slice', () => {
    const sections: PlanSectionInput[] = [
      {
        sectionId: 'cover',
        tocLabel: 'Cover',
        kind: 'summary',
        blocks: [
          { kind: 'atomic', id: 'head', units: 10 },
          { kind: 'atomic', id: 'contents', units: 10 },
        ],
      },
      {
        sectionId: 'route',
        tocLabel: 'Acquisition route',
        kind: 'route',
        blocks: [
          { kind: 'rows', id: 'phase-a', headerUnits: 4, rowUnits: Array.from({ length: 20 }, () => 2) },
          { kind: 'rows', id: 'phase-b', headerUnits: 3, rowUnits: [2, 2, 2, 2, 2] },
        ],
      },
      { sectionId: 'empty', tocLabel: 'Empty', kind: 'shopping', blocks: [{ kind: 'rows', id: 'none', headerUnits: 2, rowUnits: [] }] },
    ];
    const result = planDocument(sections, 20);
    expect(result.pages.map((p) => p.sectionId)).not.toContain('empty');
    expect(result.toc.map((t) => t.sectionId)).toEqual(['cover', 'route']);
    expect(result.toc[0]).toMatchObject({ page: 1, endPage: 1, pageCount: 1 });
    expect(result.toc[1].page).toBe(2);

    const routePages = result.pages.filter((p) => p.sectionId === 'route');
    expect(routePages.length).toBeGreaterThan(1);
    expect(routePages.map((p) => p.key)).toEqual(routePages.map((_, i) => `route-${i + 1}`));
    expect(routePages.every((p) => p.blocks.length > 0)).toBe(true);
    expect(routePages[0].continued).toBe(false);
    expect(routePages.slice(1).every((p) => p.continued)).toBe(true);

    const phaseA = routePages.flatMap((p) => p.blocks.filter((b) => b.blockId === 'phase-a'));
    const rowsA = phaseA.flatMap((b) => Array.from({ length: (b.rowEnd ?? 0) - (b.rowStart ?? 0) }, (_, i) => (b.rowStart ?? 0) + i));
    expect(rowsA).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(phaseA[0].continued).toBe(false);
    expect(phaseA.slice(1).every((b) => b.continued)).toBe(true);
    expect(phaseA.every((b) => b.startsPage)).toBe(true);

    const phaseB = routePages.flatMap((p) => p.blocks.filter((b) => b.blockId === 'phase-b'));
    const rowsB = phaseB.flatMap((b) => Array.from({ length: (b.rowEnd ?? 0) - (b.rowStart ?? 0) }, (_, i) => (b.rowStart ?? 0) + i));
    expect(rowsB).toEqual([0, 1, 2, 3, 4]);
    // Phase B starts on the same page as the tail of phase A when it fits.
    expect(routePages.at(-1)!.blocks.some((b) => b.blockId === 'phase-b')).toBe(true);
  });

  it('honours breakBefore and keeps TOC page numbers aligned after breaks', () => {
    const sections: PlanSectionInput[] = [
      {
        sectionId: 'cover',
        tocLabel: 'Cover',
        kind: 'summary',
        blocks: [{ kind: 'atomic', id: 'cover', units: 5 }],
      },
      {
        sectionId: 'slots',
        tocLabel: 'Party slots',
        kind: 'slot',
        blocks: [
          { kind: 'atomic', id: 'slot-0', units: 6 },
          { kind: 'atomic', id: 'slot-1', units: 6, breakBefore: true },
          { kind: 'atomic', id: 'slot-2', units: 6, breakBefore: true },
        ],
      },
      {
        sectionId: 'team',
        tocLabel: 'Team rules',
        kind: 'team',
        blocks: [{ kind: 'atomic', id: 'team', units: 6 }],
      },
    ];
    const result = planDocument(sections, 30);
    expect(result.pages.map((p) => p.blocks[0].blockId)).toEqual(['cover', 'slot-0', 'slot-1', 'slot-2', 'team']);
    expect(result.toc).toEqual([
      { sectionId: 'cover', label: 'Cover', page: 1, endPage: 1, pageCount: 1 },
      { sectionId: 'slots', label: 'Party slots', page: 2, endPage: 4, pageCount: 3 },
      { sectionId: 'team', label: 'Team rules', page: 5, endPage: 5, pageCount: 1 },
    ]);
    expect(countPlannedPages(sections, 30)).toBe(5);
  });

  it('is deterministic and handles oversized rows without infinite loops', () => {
    const sections: PlanSectionInput[] = [
      {
        sectionId: 'shopping',
        tocLabel: 'Shopping list',
        kind: 'shopping',
        blocks: [{ kind: 'rows', id: 'big', headerUnits: 2, rowUnits: [40, 40, 40] }],
      },
    ];
    const a = planDocument(sections, 20);
    const b = planDocument(sections, 20);
    expect(a).toEqual(b);
    expect(a.pages).toHaveLength(3);
    for (const page of a.pages) {
      expect(page.blocks).toHaveLength(1);
      expect((page.blocks[0].rowEnd ?? 0) - (page.blocks[0].rowStart ?? 0)).toBe(1);
    }
  });

  it('plans commentary into full-width and paired rows and splits long commentary across pages', () => {
    const longText = Array.from({ length: 18 }, (_, i) => `Paragraph ${i + 1}: ${'detailed strategy guidance '.repeat(9).trim()}.`).join('\n\n');
    expect(splitTextForPlanning(longText, 300).length).toBeGreaterThan(3);
    expect(splitTextForPlanning('   ')).toEqual([]);

    const plan = planCommentaryRows([
      { key: 'description', label: 'Summary', text: 'Short summary.' },
      { key: 'setup', label: 'Strategy & game plan', text: longText },
      { key: 'turnOrder', label: 'Opening, priority & turn order', text: 'Turn one: buff. Turn two: shield.' },
      { key: 'macros', label: 'Macros & combo lines', text: 'Macro one. Macro two.' },
      { key: 'statPriorities', label: 'Stat, perk & gear priorities', text: 'Stack speed.' },
      { key: 'matchups', label: 'Bosses, gates & farming', text: 'Good vs bosses.' },
      { key: 'weakness', label: 'Weaknesses & counters', text: 'Dies to dispel.' },
    ]);
    expect(plan.rows.some((r) => r.kind === 'full' && r.items[0].noteKey === 'setup' && r.items[0].continued)).toBe(true);
    expect(plan.rows.some((r) => r.kind === 'pair' && r.items.length === 2)).toBe(true);
    expect(plan.rows.every((r) => r.units <= 74)).toBe(true);

    const result = planDocument([
      {
        sectionId: 'commentary',
        tocLabel: 'Author commentary & macros',
        kind: 'commentary',
        blocks: [
          { kind: 'rows', id: 'commentary-rows', headerUnits: 2, rowUnits: plan.rowUnits },
        ],
      },
    ], 30);
    expect(result.pages.length).toBeGreaterThan(1);
    expect(result.toc).toEqual([
      { sectionId: 'commentary', label: 'Author commentary & macros', page: 1, endPage: result.pages.length, pageCount: result.pages.length },
    ]);
    const slices = result.pages.flatMap((p) => p.blocks);
    const covered = slices.reduce((sum, s) => sum + ((s.rowEnd ?? 0) - (s.rowStart ?? 0)), 0);
    expect(covered).toBe(plan.rows.length);
    expect(slices.slice(1).every((s) => s.continued)).toBe(true);
  });

  it('adjusts page budget for paper size and margins, and formats page labels', () => {
    const a4 = pageBudgetForPaper({ pageSize: 'a4', margins: 'standard' });
    const letter = pageBudgetForPaper({ pageSize: 'letter', margins: 'standard' });
    const narrow = pageBudgetForPaper({ pageSize: 'a4', margins: 'narrow' });
    expect(letter).toBeLessThan(a4);
    expect(narrow).toBeGreaterThan(a4);
    expect(pageLabel('Route', 1, 1)).toBe('Route');
    expect(pageLabel('Route', 2, 3)).toBe('Route (2/3)');
  });
});
