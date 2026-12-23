/**
 * Playbook export sheet definitions.
 *
 * One Export sheet exposes four consistent downloads: standalone HTML, Markdown,
 * Build JSON (`.atlas.json`) and the Playbook bundle (`.playbook.json`). Markdown
 * preview lives in its own modal with copy-only actions (no duplicate downloads).
 */
export type PlaybookExportOptionId = 'html' | 'markdown' | 'build-json' | 'playbook-bundle';

export interface PlaybookExportOptionDef {
  id: PlaybookExportOptionId;
  label: string;
  description: string;
  extension: string;
  actionLabel: string;
}

export const PLAYBOOK_EXPORT_OPTIONS: readonly PlaybookExportOptionDef[] = [
  {
    id: 'html',
    label: 'HTML',
    description: 'Standalone printable sheet with inline styles.',
    extension: '.playbook.html',
    actionLabel: 'Download HTML',
  },
  {
    id: 'markdown',
    label: 'Markdown',
    description: 'Portable Markdown for notes, forums or printing.',
    extension: '.playbook.md',
    actionLabel: 'Download Markdown',
  },
  {
    id: 'build-json',
    label: 'Build JSON',
    description: 'Build snapshot only.',
    extension: '.atlas.json',
    actionLabel: 'Download Build JSON',
  },
  {
    id: 'playbook-bundle',
    label: 'Playbook bundle',
    description: 'Build plus Playbook config and snapshot.',
    extension: '.playbook.json',
    actionLabel: 'Download bundle',
  },
];

export function playbookExportFilename(slug: string, id: PlaybookExportOptionId): string {
  const option = PLAYBOOK_EXPORT_OPTIONS.find((o) => o.id === id);
  return `${slug}${option?.extension ?? '.txt'}`;
}
