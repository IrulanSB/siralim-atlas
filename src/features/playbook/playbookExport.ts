/**
 * Playbook export sheet definitions.
 *
 * One Export sheet exposes three consistent downloads: standalone HTML, Markdown
 * and the Playbook bundle (`.playbook.json`). Markdown
 * preview lives in its own modal with copy-only actions (no duplicate downloads).
 */
export type PlaybookExportOptionId = 'html' | 'markdown' | 'playbook-bundle';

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
