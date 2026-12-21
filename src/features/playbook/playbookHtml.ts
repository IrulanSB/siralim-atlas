import type { PlaybookColorMode, PlaybookMargins, PlaybookPageSize } from '../../lib/playbookStore';

export interface StandalonePlaybookHtmlOptions {
  title: string;
  /** Pre-rendered page HTML (already includes .plan-sheet-wrap/.plan-page-sheet markup). */
  bodyHtml: string;
  /** Inline CSS (Playbook + plan sheet print CSS). */
  css: string;
  pageSize: PlaybookPageSize;
  margins: PlaybookMargins;
  colorMode: PlaybookColorMode;
  printTicks: boolean;
  capturedAt?: string | null;
  buildUpdatedAt?: string | null;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isLetter(pageSize: PlaybookPageSize): boolean {
  return pageSize === 'letter';
}

export function standalonePageCss(pageSize: PlaybookPageSize, margins: PlaybookMargins): string {
  const letter = isLetter(pageSize);
  const width = letter ? '8.5in' : '210mm';
  const height = letter ? '11in' : '297mm';
  const pad = margins === 'narrow' ? '9mm' : '12mm';
  return [
    `@page { size: ${letter ? 'letter' : 'A4'} portrait; margin: 0; }`,
    `.playbook-page.pb-standalone { --pb-paper-w: ${width}; --pb-paper-h: ${height}; --pb-pad-x: ${pad}; --pb-pad-y: ${pad}; background: #fff; color: #1f1b17; min-height: 0; }`,
    `.playbook-page.pb-standalone .plan-sheet-wrap { max-width: none; margin: 0; padding: 0; }`,
    `.playbook-page.pb-standalone .plan-doc.plan-page-sheet { width: ${width}; min-height: ${height}; height: auto; max-height: none; overflow: visible; padding: ${pad} ${pad}; margin: 0 auto; box-shadow: none; border: 0; border-radius: 0; }`,
    `@media print { .playbook-page.pb-standalone .plan-doc.plan-page-sheet { margin: 0 !important; break-after: page; page-break-after: always; } .playbook-page.pb-standalone .plan-doc.plan-page-sheet:last-of-type { break-after: auto; page-break-after: auto; } }`,
    `.playbook-page.pb-standalone .sprite img { display: none; }`,
    `.playbook-page.pb-standalone .sprite::after { content: '✦'; font-size: 0.9em; color: #7d5e22; }`,
    `.playbook-page.pb-standalone .pb-sheet-toggle, .playbook-page.pb-standalone .pb-screen-only, .playbook-page.pb-standalone .pb-notes-editor { display: none !important; }`,
    `.pb-sheet.pb-page { break-after: page; }`,
  ].join('\n');
}

/**
 * Build a self-contained portable `.playbook.html` document: inline CSS, pre-rendered pages,
 * configured page size/margins/colour style and print rules. No external assets required.
 */
export function buildStandalonePlaybookHtml(opts: StandalonePlaybookHtmlOptions): string {
  const cls = [
    'playbook-page',
    'pb-standalone',
    isLetter(opts.pageSize) ? 'pb-letter' : 'pb-a4',
    opts.margins === 'narrow' ? 'pb-narrow' : 'pb-margins-standard',
    opts.colorMode === 'ink' ? 'pb-ink' : 'pb-color',
    opts.printTicks ? 'is-print-ticks' : '',
  ].filter(Boolean).join(' ');
  const meta = [
    opts.capturedAt ? `<meta name="playbook-snapshot-captured" content="${escapeHtml(opts.capturedAt)}">` : '',
    opts.buildUpdatedAt ? `<meta name="playbook-build-updated" content="${escapeHtml(opts.buildUpdatedAt)}">` : '',
    `<meta name="playbook-page-size" content="${isLetter(opts.pageSize) ? 'letter' : 'a4'}">`,
    `<meta name="playbook-margins" content="${escapeHtml(opts.margins)}">`,
    `<meta name="playbook-style" content="${escapeHtml(opts.colorMode)}">`,
  ].filter(Boolean).join('\n');
  const baseCss = [
    ':root { --font-sans: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif; --font-display: "Cinzel", Georgia, "Times New Roman", serif; --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }',
    'html, body { margin: 0; padding: 0; background: #e9e4d9; }',
    'body { font-family: var(--font-sans); }',
    '@media print { html, body { background: #fff !important; } }',
    '.playbook-page.pb-standalone { padding: 0; }',
    '.pb-screen-only { display: none !important; }',
  ].join('\n');
  const pageCss = standalonePageCss(opts.pageSize, opts.margins);
  // Inline SVG/HTML stays intact; strip external sprite images so the standalone file has no broken assets.
  const cleanBody = opts.bodyHtml.replace(/<img\b[^>]*>/gi, '');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(opts.title)}</title>
${meta}
<style>
${baseCss}
${opts.css}
${pageCss}
</style>
</head>
<body>
<div class="${cls}">
${cleanBody}
</div>
</body>
</html>
`;
}
