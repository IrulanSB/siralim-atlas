import { describe, expect, it } from 'vitest';
import { buildAcquisitionGuide } from '../../lib/guide';
import { validateBuild } from '../../lib/build';
import { defaultPlaybookConfig, normalizePlaybookConfig, type PlaybookConfig } from '../../lib/playbookStore';
import { buildToMarkdown } from '../plan/export';
import { dataWithShared, makeTestBuild, makeTestSharedRecord, testData, testIndex } from './playbookTestFixtures';
import { buildProvenanceLine, resolveSharedOrigin, sharedPilotNotes } from './playbookModel';

function configWith(overrides: Partial<PlaybookConfig>): PlaybookConfig {
  const base = defaultPlaybookConfig();
  return normalizePlaybookConfig({ ...overrides, detail: { ...base.detail, ...(overrides.detail ?? {}) } }, base);
}

describe('Playbook attribution', () => {
  it('keeps custom and shared provenance while omitting retired guide attribution', () => {
    const build = makeTestBuild({ name: 'Custom test build' });
    const origin = buildAcquisitionGuide(build, testData, testIndex).origin;
    expect(origin.kind).toBe('custom');
    expect(origin).not.toHaveProperty('guideId');
    expect(origin).not.toHaveProperty('guideSlug');
    expect(origin).not.toHaveProperty('evidenceLabel');
    expect(sharedPilotNotes(origin)).toEqual([]);
    expect(buildProvenanceLine({
      build,
      data: testData,
      index: testIndex,
      origin,
      shared: { record: null, isShared: false, isEdited: false, approved: false, badgeLabel: null },
    })).toContain('Saved build, using gameplay data');

    const record = makeTestSharedRecord(build, { name: 'Shared test build' });
    const data = dataWithShared(record);
    const copy = { ...JSON.parse(JSON.stringify(build)), id: 'build_copy_shared', originSharedId: record.id };
    const sharedOrigin = buildAcquisitionGuide(copy, data, testIndex).origin;
    const shared = resolveSharedOrigin(copy, data, sharedOrigin);
    expect(shared.isShared).toBe(true);
    expect(buildProvenanceLine({
      build: copy,
      data,
      index: testIndex,
      origin: sharedOrigin,
      shared,
    })).toContain('Shared build "Shared test build" by Test Author');
  });

  it('does not write retired guide attribution or /guides links in Markdown export', () => {
    const build = makeTestBuild({ name: 'Custom test build' });
    const issues = validateBuild(build, testData, testIndex);
    const md = buildToMarkdown(build, testData, testIndex, issues, {
      config: configWith({ sections: ['summary', 'commentary', 'notes'] }),
    });
    expect(md).not.toMatch(/Atlas build guide|Atlas curated|#\/guides/);
    expect(md).toContain('### Summary & pilot notes');
    expect(md).toContain('Custom build, using gameplay data');
  });
});
