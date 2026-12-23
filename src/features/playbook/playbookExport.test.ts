import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { PLAYBOOK_EXPORT_OPTIONS, playbookExportFilename } from './playbookExport';
import {
  applyPlaybookContentDefaults, createPlaybookSnapshotMeta, snapshotChipLabel,
} from './playbookModel';
import { applyPlaybookPreset, defaultPlaybookConfig } from '../../lib/playbookStore';
import { makeTestBuild, testData } from './playbookTestFixtures';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';

describe('Playbook v4 defaults and export sheet', () => {
  it('defaults to Compact (22-page preset), not Full', () => {
    const cfg = defaultPlaybookConfig();
    expect(cfg.preset).toBe('compact');
    expect(cfg.detail).toMatchObject({ slots: 'compact', sources: 'index', turnLog: false, coverage: 'brief' });
    const full = applyPlaybookPreset(cfg, 'full');
    expect(full.preset).toBe('full');
    expect(full.detail.sources).toBe('full');
  });

  it('offers the export sheet options consistently: HTML, Markdown, Build JSON, Playbook bundle', () => {
    expect(PLAYBOOK_EXPORT_OPTIONS.map((o) => o.id)).toEqual(['html', 'markdown', 'build-json', 'playbook-bundle']);
    expect(PLAYBOOK_EXPORT_OPTIONS.map((o) => o.label)).toEqual(['HTML', 'Markdown', 'Build JSON', 'Playbook bundle']);
    expect(PLAYBOOK_EXPORT_OPTIONS.map((o) => o.actionLabel)).toEqual([
      'Download HTML', 'Download Markdown', 'Download Build JSON', 'Download bundle',
    ]);
    expect(playbookExportFilename('my-build', 'html')).toBe('my-build.playbook.html');
    expect(playbookExportFilename('my-build', 'markdown')).toBe('my-build.playbook.md');
    expect(playbookExportFilename('my-build', 'build-json')).toBe('my-build.atlas.json');
    expect(playbookExportFilename('my-build', 'playbook-bundle')).toBe('my-build.playbook.json');
  });

  it('turns commentary off when empty and turns Notes on when build notes exist', () => {
    const cfg = defaultPlaybookConfig();
    expect(cfg.sections).toContain('commentary');
    expect(cfg.sections).not.toContain('notes');

    const empty = applyPlaybookContentDefaults(cfg, { hasBuildNotes: false, hasPilotNotes: false, isOverride: false });
    expect(empty.sections).not.toContain('commentary');
    expect(empty.sections).not.toContain('notes');

    const withNotes = applyPlaybookContentDefaults(cfg, { hasBuildNotes: true, hasPilotNotes: false, isOverride: false });
    expect(withNotes.sections).toContain('notes');
    expect(withNotes.sections).not.toContain('commentary');
    // Inserted before pilot/numbers when they are enabled.
    const ordered = applyPlaybookContentDefaults(
      { ...cfg, sections: ['summary', 'slots', 'notes', 'numbers'] },
      { hasBuildNotes: true, hasPilotNotes: true, isOverride: false },
    );
    expect(ordered.sections).toEqual(['summary', 'slots', 'notes', 'numbers']);

    const withPilot = applyPlaybookContentDefaults(
      { ...cfg, sections: ['summary', 'commentary'] },
      { hasBuildNotes: false, hasPilotNotes: true, isOverride: false },
    );
    expect(withPilot.sections).toEqual(['summary', 'commentary']);

    const override = applyPlaybookContentDefaults(cfg, { hasBuildNotes: true, hasPilotNotes: true, isOverride: true });
    expect(override.sections).toContain('commentary');
    expect(override.sections).not.toContain('notes');
  });

  it('builds a compact snapshot chip label and popover-friendly metadata', () => {
    const build = makeTestBuild();
    const config = defaultPlaybookConfig();
    const meta = createPlaybookSnapshotMeta({
      build, config, data: testData, simOptions: DEFAULT_SIM_OPTIONS,
      source: 'share', now: new Date(2026, 11, 22, 18, 13, 0),
    });
    expect(snapshotChipLabel(meta, false)).toBe('Snapshot 18:13');
    expect(snapshotChipLabel(meta, true)).toBe('Snapshot 18:13 · stale');
    expect(snapshotChipLabel(null, false)).toBe('Snapshot');

    const pageSource = fs.readFileSync(path.join(process.cwd(), 'src/features/playbook/PlaybookPage.tsx'), 'utf8');
    expect(pageSource).toContain('data-testid="pb-snapshot-chip"');
    expect(pageSource).toContain('snapshotChipLabel(snapshot?.meta, snapshotStale)');
    expect(pageSource).not.toContain('pb-snapshot-bar');
    expect(pageSource).toContain('data-testid="pb-export-sheet"');
    expect(pageSource).toContain('PLAYBOOK_EXPORT_OPTIONS.map');
    expect(pageSource).toContain('data-testid="pb-inline-options-toggle"');
    expect(pageSource).toContain('data-testid="pb-options-sheet"');
    expect(pageSource).toContain("navigate('/settings?section=playbook')");
    expect(pageSource).toContain('data-testid="pb-page-count"');
    expect(pageSource).toContain('data-testid="pb-override-chip"');
  });
});
