import { describe, expect, it } from 'vitest';
import type { BuildGuide } from '../../lib/guide';
import { buildAcquisitionGuide } from '../../lib/guide';
import { validateBuild } from '../../lib/build';
import { defaultPlaybookConfig, normalizePlaybookConfig, type PlaybookConfig } from '../../lib/playbookStore';
import { buildToMarkdown } from '../plan/export';
import { ASSUMPTION_LINES } from '../../lib/sim/assumptions';
import { buildPlaybookAssumptions } from './playbookAssumptions';
import {
  reconcilePlaybookProgress, loadReconciledPlaybookProgress, readPlaybookProgress, type PlaybookProgress, type StorageLike,
} from '../../lib/playbookStore';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';
import { resolveSimScenario } from '../../lib/sim/scenarios';
import { dataWithShared, makeTestBuild, makeTestSharedRecord, testData, testIndex } from './playbookTestFixtures';
import {
  buildGuideKeyIndex, canonicalBuildContent, createPlaybookSnapshotMeta, findNextUnchecked, formatClockTime,
  isSnapshotStale, progressDomId, progressValidity, resolveSharedOrigin, sharedPilotNotes, keyPilotNotes, splitBuildNotes,
  summarizeProgress, buildProvenanceLine,
} from './playbookModel';

function fakeStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

function miniGuide(): BuildGuide {
  const step = (id: string, title: string, kind = 'creature') => ({
    id, phase: 'story' as const, kind: kind as never, title, claims: [],
  });
  return {
    phases: [
      {
        meta: { id: 'story', title: 'Story opening', band: 'RD 1–25', summary: '', milestones: [] },
        steps: [
          step('creature-story-0', 'Get Aegis Angel'),
          step('creature-story-1', 'Get Asura Blooddrinker'),
          step('creature-story-2', 'Get Aegis Angel'),
        ],
      },
      {
        meta: { id: 'campaign', title: 'Campaign', band: 'RD 25–64', summary: '', milestones: [] },
        steps: [step('artifact-craft-campaign-0', 'Craft 1 Artifact', 'artifact-craft')],
      },
    ],
    shopping: [
      {
        category: 'Creatures',
        items: [
          { id: 'creature-a', name: 'Aegis Angel', qty: '×1', where: 'Starter', claims: [], phase: 'story' },
          { id: 'creature-b', name: 'Asura Blooddrinker', qty: '×1', where: 'Realm', claims: [], phase: 'story' },
        ],
      },
      {
        category: 'Artifacts',
        items: [{ id: 'brimstone', name: 'Brimstone', qty: '100 total', where: 'Blacksmith', claims: [], phase: 'story' }],
      },
    ],
    totals: { brimstone: 100, piety: 0, perkPoints: 0, cards: 0, creatures: 2, creatureCopies: 2, fusions: 0, relics: 0, anointments: 0, guildTargets: 0 },
    origin: { kind: 'custom', missing: [] },
    community: { kind: 'custom', missing: [] },
    links: [],
    spec: null,
    empty: false,
  };
}

describe('stable check-off keys and progress reconciliation', () => {
  it('creates deterministic semantic keys, disambiguates duplicates and maps legacy ids', () => {
    const guide = miniGuide();
    const indexA = buildGuideKeyIndex(guide);
    const indexB = buildGuideKeyIndex(miniGuide());
    expect(indexA.steps.map((s) => s.key)).toEqual(indexB.steps.map((s) => s.key));
    expect(indexA.steps.map((s) => s.key)).toEqual([
      'step:story:creature:get-aegis-angel',
      'step:story:creature:get-asura-blooddrinker',
      'step:story:creature:get-aegis-angel~2',
      'step:campaign:artifact-craft:craft-1-artifact',
    ]);
    expect(indexA.legacyStepMap['story:creature-story-0']).toBe('step:story:creature:get-aegis-angel');
    expect(indexA.shopKeys).toEqual(['Creatures|creature-a', 'Creatures|creature-b', 'Artifacts|brimstone']);
    expect(progressDomId('step', indexA.steps[0].key)).toBe(progressDomId('step', indexB.steps[0].key));
    expect(progressDomId('step', indexA.steps[0].key)).not.toBe(progressDomId('shop', indexA.steps[0].key));
  });

  it('reconciles stale and legacy ids and never counts stale progress', () => {
    const guide = miniGuide();
    const index = buildGuideKeyIndex(guide);
    const raw: PlaybookProgress = {
      steps: [
        'story:creature-story-0',
        'step:campaign:artifact-craft:craft-1-artifact',
        'step:story:creature:stale-old-step',
        'step:story:creature:get-aegis-angel~2',
      ],
      shop: ['Creatures|creature-a', 'Creatures|gone', 'Artifacts|brimstone'],
    };
    const result = reconcilePlaybookProgress(raw, progressValidity(index));
    expect(result.changed).toBe(true);
    expect(result.migrated).toBe(1);
    expect(result.removed).toBe(2);
    expect(result.progress.steps).toEqual([
      'step:story:creature:get-aegis-angel',
      'step:campaign:artifact-craft:craft-1-artifact',
      'step:story:creature:get-aegis-angel~2',
    ]);
    expect(result.progress.shop).toEqual(['Creatures|creature-a', 'Artifacts|brimstone']);

    const summary = summarizeProgress(guide, index, raw);
    expect(summary.totalSteps).toBe(4);
    expect(summary.doneSteps).toBe(3);
    expect(summary.totalShop).toBe(3);
    expect(summary.doneShop).toBe(2);
    expect(summary.phases[0]).toMatchObject({ total: 3, done: 2, pct: 67 });
  });

  it('prunes stored progress on load and persists the cleaned payload', () => {
    const storage = fakeStorage();
    storage.setItem('atlas.playbook.progress.b1.v1', JSON.stringify({
      steps: ['step:story:creature:get-aegis-angel', 'stale-id'],
      shop: ['Creatures|creature-a', 'Creatures|stale'],
    }));
    const index = buildGuideKeyIndex(miniGuide());
    const loaded = loadReconciledPlaybookProgress('b1', progressValidity(index), storage);
    expect(loaded).toEqual({
      steps: ['step:story:creature:get-aegis-angel'],
      shop: ['Creatures|creature-a'],
    });
    expect(readPlaybookProgress('b1', storage)).toEqual(loaded);
  });

  it('finds the next unchecked route step first, then shopping items', () => {
    const guide = miniGuide();
    const index = buildGuideKeyIndex(guide);
    const first = findNextUnchecked(index, guide, { steps: [], shop: [] });
    expect(first).toMatchObject({ kind: 'step', label: 'Step 1: Get Aegis Angel' });
    const afterOne = findNextUnchecked(index, guide, { steps: [index.steps[0].key], shop: [] });
    expect(afterOne).toMatchObject({ kind: 'step', label: 'Step 2: Get Asura Blooddrinker' });
    const afterAllSteps = findNextUnchecked(index, guide, { steps: index.steps.map((s) => s.key), shop: [] });
    expect(afterAllSteps).toMatchObject({ kind: 'shop', label: 'Buy Aegis Angel (×1)' });
    const done = findNextUnchecked(index, guide, { steps: index.steps.map((s) => s.key), shop: index.shopKeys });
    expect(done).toBeNull();
  });
});

describe('shared-origin copy comparison', () => {
  it('only labels a copy Approved build when canonical content is identical', () => {
    const source = makeTestBuild({ name: 'Shared Plan', updatedAt: '2026-12-01T00:00:00.000Z' });
    const record = makeTestSharedRecord(source);
    const data = dataWithShared(record);
    const copy = { ...JSON.parse(JSON.stringify(source)), id: 'build_copy_1', updatedAt: '2026-12-10T00:00:00.000Z', originSharedId: record.id };
    const clean = resolveSharedOrigin(copy, data, { kind: 'shared', name: record.name, missing: [] });
    expect(clean.isShared).toBe(true);
    expect(clean.isEdited).toBe(false);
    expect(clean.approved).toBe(true);
    expect(clean.badgeLabel).toBe('Approved build');

    const edited = { ...JSON.parse(JSON.stringify(copy)), notes: 'I changed this build locally.' };
    expect(canonicalBuildContent(edited)).not.toBe(canonicalBuildContent(record.build));
    const dirty = resolveSharedOrigin(edited, data, { kind: 'shared', name: record.name, missing: [] });
    expect(dirty.isShared).toBe(true);
    expect(dirty.isEdited).toBe(true);
    expect(dirty.approved).toBe(false);
    expect(dirty.badgeLabel).toBe('Based on approved shared build — locally edited');

    const renamed = { ...JSON.parse(JSON.stringify(copy)), name: 'Renamed copy' };
    expect(resolveSharedOrigin(renamed, data, { kind: 'shared', name: record.name, missing: [] }).isEdited).toBe(true);

    const personalized = JSON.parse(JSON.stringify(copy));
    personalized.party[0].personality = 'personality:lazy';
    expect(canonicalBuildContent(personalized)).not.toBe(canonicalBuildContent(record.build));
  });

  it('exposes all shared piloting/commentary notes and picks 2–3 key notes', () => {
    const notes = sharedPilotNotes({
      kind: 'shared',
      description: 'Summary text',
      setup: 'Strategy text',
      turnOrder: 'Turn order text',
      macros: 'Macros text',
      statPriorities: 'Priorities text',
      matchups: 'Matchups text',
      weakness: 'Weak text',
      gate: 'Gate text',
      anointNotes: 'Anoint text',
      relicNotes: 'Relic text',
      whenToUse: 'When text',
      mandatory: 'Mandatory text',
      changelog: 'Revision text',
      contentWarnings: ['Warning one', 'Warning two'],
      reviewerNote: 'Reviewer text',
      provenanceNote: 'Provenance text',
      missing: [],
    });
    expect(notes.map((n) => n.key)).toEqual([
      'description', 'setup', 'turnOrder', 'macros', 'statPriorities', 'matchups', 'whenToUse', 'mandatory',
      'weakness', 'gate', 'anointNotes', 'relicNotes', 'changelog', 'contentWarnings', 'reviewerNote', 'provenanceNote',
    ]);
    expect(notes.map((n) => n.label)).toEqual([
      'Summary', 'Strategy & game plan', 'Opening, priority & turn order', 'Macros & combo lines',
      'Stat, perk & gear priorities', 'Bosses, gates & farming', 'When to use', 'Mandatory pieces',
      'Weaknesses & counters', 'Acquisition / gate notes', 'Anointment commentary', 'Relic commentary',
      'Revision notes', 'Content notes', 'Reviewer note', 'Provenance',
    ]);
    expect(notes.find((n) => n.key === 'contentWarnings')?.text).toBe('Warning one\nWarning two');
    expect(keyPilotNotes(notes, 3).map((n) => n.key)).toEqual(['description', 'setup', 'turnOrder']);

    // Legacy records without the newer commentary fields still produce no empty notes.
    const legacy = sharedPilotNotes({
      kind: 'shared',
      description: 'Summary text',
      setup: 'Strategy text',
      weakness: 'Weak text',
      gate: 'Gate text',
      anointNotes: 'Anoint text',
      relicNotes: 'Relic text',
      whenToUse: 'When text',
      mandatory: 'Mandatory text',
      reviewerNote: 'Reviewer text',
      provenanceNote: '',
      missing: [],
    });
    expect(legacy.map((n) => n.key)).toEqual(['description', 'setup', 'whenToUse', 'mandatory', 'weakness', 'gate', 'anointNotes', 'relicNotes', 'reviewerNote']);
    expect(legacy.every((n) => n.text.length > 0)).toBe(true);
    expect(keyPilotNotes(legacy, 3).map((n) => n.key)).toEqual(['description', 'setup', 'weakness']);
  });

  it('splits local build notes from the appended optimizer record', () => {
    const split = splitBuildNotes('My local note.\n\nSecond paragraph.\n\nOptimized build from “Old” — original build untouched.\nNumbers settings: snapshot simulator settings (5 turns).');
    expect(split.localParagraphs).toEqual(['My local note.', 'Second paragraph.']);
    expect(split.optimizerLines[0]).toMatch(/^Optimized build from/);
    expect(split.optimizerLines).toHaveLength(2);
    expect(splitBuildNotes('Only local').optimizerLines).toEqual([]);
  });
});

describe('snapshot metadata', () => {
  it('captures immutable build/config/simulator metadata and detects staleness', () => {
    const build = makeTestBuild({ name: 'Snapshot Build', updatedAt: '2026-12-03T12:34:00.000Z' });
    const config = {
      version: 2 as const,
      preset: 'full' as const,
      sections: ['summary' as const, 'slots' as const, 'numbers' as const],
      pageSize: 'a4' as const,
      margins: 'standard' as const,
      colorMode: 'color' as const,
      assumptions: 'summary' as const,
      detail: { slots: 'full' as const, coverage: 'brief' as const, sources: 'index' as const, turnLog: false, printTicks: false },
      hideCompleted: false,
      includeConfigInJson: false,
    };
    const simOptions = { ...DEFAULT_SIM_OPTIONS, horizon: 20, gearMode: 'max' as const };
    const resolved = resolveSimScenario(simOptions, testData, testIndex);
    const meta = createPlaybookSnapshotMeta({
      build, config, data: testData, simOptions, resolvedSim: resolved,
      simSummary: { label: resolved.name, detail: 'detail' },
      source: 'print', now: new Date('2026-12-05T14:32:00.000Z'),
    });
    expect(meta).toMatchObject({
      buildId: build.id,
      buildName: 'Snapshot Build',
      buildUpdatedAt: build.updatedAt,
      dataSnapshot: testData.meta.snapshot,
      preset: 'full',
      sections: ['summary', 'slots', 'numbers'],
      source: 'print',
    });
    expect(meta.sim).toMatchObject({ horizon: 20, gearMode: 'max', scenarioName: resolved.name });
    expect(formatClockTime(meta.capturedAt)).toMatch(/^\d{2}:\d{2}$/);
    expect(isSnapshotStale(meta, build, config)).toBe(false);
    expect(isSnapshotStale(meta, { ...build, updatedAt: '2026-12-06T00:00:00.000Z' }, config)).toBe(true);
    expect(isSnapshotStale(meta, build, { ...config, pageSize: 'letter' })).toBe(true);
    expect(isSnapshotStale(null, build, config)).toBe(false);
  });
});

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

describe('Playbook assumptions sourced from the simulator registry', () => {
  it('builds a concise 5–7 line summary without the superseded legacy crit line', () => {
    const result = buildPlaybookAssumptions();
    expect(result.summary.length).toBeGreaterThanOrEqual(5);
    expect(result.summary.length).toBeLessThanOrEqual(7);
    expect(result.summary.some((line) => /Critical chance is 5% base/i.test(line))).toBe(true);
    expect(result.summary.some((line) => /Critical chance\/damage from Speed has no published formula/i.test(line))).toBe(false);
    expect(result.summary.some((line) => /not simulated/i.test(line))).toBe(false);
    for (const line of result.summary) {
      expect(line.length).toBeGreaterThan(20);
      expect(line).not.toBe(ASSUMPTION_LINES.find((l) => /has no published formula/i.test(l)));
    }
  });

  it('builds a full categorized appendix from every registry entry', () => {
    const result = buildPlaybookAssumptions();
    const categories = result.full.map((c) => c.category);
    expect(categories).toContain('crit');
    expect(categories).toContain('dodge');
    expect(categories).toContain('status');
    expect(categories).toContain('parser');
    expect(new Set(categories).size).toBe(categories.length);
    const crit = result.full.find((c) => c.category === 'crit');
    expect(crit?.entries.some((e) => e.id === 'crit.formula')).toBe(true);
    expect(crit?.entries.find((e) => e.id === 'crit.formula')?.headline).toMatch(/Critical chance is 5% base/i);
    expect(result.totalCount).toBeGreaterThan(20);
    // No legacy contradicting crit line anywhere in the full appendix.
    const allText = result.full.flatMap((c) => c.entries.map((e) => `${e.headline ?? ''} ${e.text}`)).join('\n');
    expect(allText).not.toMatch(/Critical chance\/damage from Speed has no published formula/i);
  });

  it('dedupes engine assumptions and separates scenario warnings/unmodeled notes', () => {
    const fakeResult = {
      assumptions: [
        ASSUMPTION_LINES[0],
        ASSUMPTION_LINES[0],
        'Warning: something risky',
        'Warning: something risky',
        'Unmodeled: an odd clause',
        'A custom extra line not in the registry',
      ],
    } as unknown as Parameters<typeof buildPlaybookAssumptions>[0];
    const result = buildPlaybookAssumptions(fakeResult);
    expect(result.warnings).toEqual(['something risky']);
    expect(result.unmodeled).toEqual(['an odd clause']);
    expect(result.extras).toEqual(['A custom extra line not in the registry']);
    expect(result.summary.filter((x) => x === result.summary[0])).toHaveLength(1);
    expect(result.totalCount).toBe(result.full.reduce((n, c) => n + c.entries.length, 0) + 1);
  });

});
