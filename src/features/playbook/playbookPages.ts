import type { PlaybookConfig } from '../../lib/playbookStore';

/**
 * Deterministic, pure A4/Letter page planner.
 *
 * Sections are described as ordered blocks. Atomic blocks must stay together; row blocks
 * (route steps, shopping items, gem tables, source claims, turn logs) are split safely across
 * pages with their group header repeated on continuation pages. The planner returns the page
 * list plus a table-of-contents with final page numbers so callers never need to guess heights.
 */

export interface PlanAtomicBlock {
  kind: 'atomic';
  id: string;
  /** Estimated height in planner units (1 unit ≈ one compact line). */
  units: number;
  /** Force a new page before this block when the current page already has content. */
  breakBefore?: boolean;
}

export interface PlanRowsBlock {
  kind: 'rows';
  id: string;
  /** Height of the repeated header (phase/category/table head). */
  headerUnits: number;
  /** Estimated height of each row. */
  rowUnits: number[];
  /** Keep at least this many rows with the header before breaking a page (default 1). */
  minRows?: number;
  /** Force a new page before this block when the current page already has content. */
  breakBefore?: boolean;
}

export type PlanBlock = PlanAtomicBlock | PlanRowsBlock;

export interface PlanSectionInput {
  /** Unique section id used for page grouping and lookup. */
  sectionId: string;
  /** Short label for the table of contents. */
  tocLabel: string;
  /** CSS page kind (summary, overview, slot, team, route, shopping, sources, notes, pilot, numbers). */
  kind: string;
  blocks: PlanBlock[];
}

export interface PlannedBlockSlice {
  blockId: string;
  /** Inclusive row start for row blocks. */
  rowStart?: number;
  /** Exclusive row end for row blocks. */
  rowEnd?: number;
  /** True when this slice continues a rows block from a previous page. */
  continued: boolean;
  /** True when this slice is the first block on its page. */
  startsPage: boolean;
}

export interface PlannedPage {
  key: string;
  sectionId: string;
  kind: string;
  /** 1-based index of the page within its section. */
  pageInSection: number;
  /** True for continuation pages of a section. */
  continued: boolean;
  blocks: PlannedBlockSlice[];
}

export interface PlannedTocEntry {
  sectionId: string;
  label: string;
  /** 1-based page number where the section starts. */
  page: number;
  endPage: number;
  pageCount: number;
}

export interface PlanDocumentResult {
  pages: PlannedPage[];
  toc: PlannedTocEntry[];
}

const EPS = 1e-6;

export const PLAYBOOK_PAGE_BUDGET = 74;

/** Page budget: Letter is slightly shorter, narrow margins free a little vertical room. */
export function pageBudgetForPaper(
  config: Pick<PlaybookConfig, 'pageSize' | 'margins'>,
  baseBudget = PLAYBOOK_PAGE_BUDGET,
): number {
  let budget = baseBudget;
  if (config.pageSize === 'letter') budget *= 0.93;
  if (config.margins === 'narrow') budget *= 1.05;
  return Math.round(budget * 100) / 100;
}

function sumUnits(rowUnits: number[], start: number, end: number): number {
  let total = 0;
  for (let i = start; i < end; i += 1) total += rowUnits[i] ?? 0;
  return total;
}

function minNeedForBlock(block: PlanBlock): number {
  if (block.kind === 'atomic') return block.units;
  if (block.rowUnits.length === 0) return 0;
  const minRows = Math.max(1, Math.min(block.minRows ?? 1, block.rowUnits.length));
  return block.headerUnits + sumUnits(block.rowUnits, 0, minRows);
}

/** Plan all selected sections into bounded pages and compute TOC page numbers. */
export function planDocument(sections: PlanSectionInput[], pageBudget: number): PlanDocumentResult {
  const budget = Math.max(1, pageBudget);
  const pages: PlannedPage[] = [];
  const pageRef: { current: PlannedPage | null; remaining: number; pageInSection: number } = {
    current: null,
    remaining: budget,
    pageInSection: 0,
  };

  for (const section of sections) {
    const usableBlocks = section.blocks.filter((b) => b.kind === 'atomic' || b.rowUnits.length > 0);
    if (usableBlocks.length === 0) continue;

    pageRef.current = null;
    pageRef.remaining = budget;
    pageRef.pageInSection = 0;

    const flush = () => {
      if (pageRef.current && pageRef.current.blocks.length > 0) {
        pages.push(pageRef.current);
      }
      pageRef.current = null;
      pageRef.remaining = budget;
    };
    const beginPage = (): PlannedPage => {
      pageRef.pageInSection += 1;
      const page: PlannedPage = {
        key: `${section.sectionId}-${pageRef.pageInSection}`,
        sectionId: section.sectionId,
        kind: section.kind,
        pageInSection: pageRef.pageInSection,
        continued: pageRef.pageInSection > 1,
        blocks: [],
      };
      pageRef.current = page;
      pageRef.remaining = budget;
      return page;
    };
    const ensurePage = (): PlannedPage => pageRef.current ?? beginPage();
    const getCurrent = (): PlannedPage | null => pageRef.current;

    for (let bi = 0; bi < usableBlocks.length; bi += 1) {
      const block = usableBlocks[bi];
      const beforeBreak = getCurrent();
      if (block.breakBefore && beforeBreak && beforeBreak.blocks.length > 0) {
        flush();
      }

      if (block.kind === 'atomic') {
        const beforeAtomic = getCurrent();
        if (beforeAtomic && beforeAtomic.blocks.length > 0 && block.units > pageRef.remaining + EPS) {
          flush();
        }
        const page = ensurePage();
        page.blocks.push({
          blockId: block.id,
          continued: false,
          startsPage: page.blocks.length === 0,
        });
        pageRef.remaining -= block.units;
        continue;
      }

      const rowUnits = block.rowUnits;
      const total = rowUnits.length;
      let idx = 0;
      let blockStarted = false;

      while (idx < total) {
        let page = getCurrent() ?? beginPage();

        if (page.blocks.length > 0) {
          const minRows = Math.max(1, Math.min(block.minRows ?? 1, total - idx));
          const need = block.headerUnits + sumUnits(rowUnits, idx, idx + minRows);
          if (need > pageRef.remaining + EPS) {
            flush();
            page = beginPage();
          }
        }

        const freshPage = page.blocks.length === 0;
        const availableForRows = freshPage ? budget - block.headerUnits : pageRef.remaining - block.headerUnits;
        const start = idx;
        let used = 0;
        while (idx < total) {
          const ru = rowUnits[idx];
          if (idx === start) {
            // Always place at least one row on a fresh/available slice so planning terminates.
            used += ru;
            idx += 1;
            continue;
          }
          if (used + ru > availableForRows + EPS) break;
          used += ru;
          idx += 1;
        }

        page.blocks.push({
          blockId: block.id,
          rowStart: start,
          rowEnd: idx,
          continued: blockStarted,
          startsPage: page.blocks.length === 0,
        });
        pageRef.remaining -= block.headerUnits + used;
        blockStarted = true;

        if (idx < total) {
          flush();
        }
      }
    }

    flush();
  }

  const toc: PlannedTocEntry[] = [];
  pages.forEach((page, index) => {
    const pageNumber = index + 1;
    const last = toc[toc.length - 1];
    if (last && last.sectionId === page.sectionId) {
      last.endPage = pageNumber;
      last.pageCount += 1;
      return;
    }
    const input = sections.find((s) => s.sectionId === page.sectionId);
    toc.push({
      sectionId: page.sectionId,
      label: input?.tocLabel ?? page.sectionId,
      page: pageNumber,
      endPage: pageNumber,
      pageCount: 1,
    });
  });

  return { pages, toc };
}

/** Page label helper: "Route" or "Route (2/3)" for footers/labels. */
export function pageLabel(label: string, pageInSection: number, sectionPageCount: number): string {
  if (sectionPageCount <= 1) return label;
  return `${label} (${pageInSection}/${sectionPageCount})`;
}

/** Total number of pages a document would occupy with a given planner budget. */
export function countPlannedPages(sections: PlanSectionInput[], pageBudget: number): number {
  return planDocument(sections, pageBudget).pages.length;
}

export { minNeedForBlock };
