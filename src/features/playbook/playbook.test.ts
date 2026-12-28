import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Build } from '../../lib/types';
import type { BuildGuide } from '../../lib/guide';
import { buildAcquisitionGuide } from '../../lib/guide';
import { createEmptyBuild, specPerks, validateBuild } from '../../lib/build';
import { cardNoteKey, guildNoteKey, relicNoteKey, setItemNote, slotNoteKey } from '../../lib/itemNotes';
import { ASSUMPTION_LINES } from '../../lib/sim/assumptions';
import { evaluateBuild } from '../../lib/sim/evaluate';
import { resolveSimScenario } from '../../lib/sim/scenarios';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';
import {
  applyPlaybookPreset, defaultPlaybookConfig, loadReconciledPlaybookProgress, normalizePlaybookConfig,
  normalizeSectionOrder, readBuildConfig, readGlobalConfig, readPlaybookProgress, reconcilePlaybookProgress,
  saveBuildConfig, saveGlobalConfig, type PlaybookConfig, type PlaybookProgress, type StorageLike,
} from '../../lib/playbookStore';
import { buildToMarkdown, buildPlaybookJsonPayload, collectSourceItems, downloadBuildJson } from '../plan/export';
import { CompactSlotCard, CompactTeamSummary, PartySlotCard, TeamCardsPanel, TeamGuildsPanel, TeamMacrosPanel, TeamRelicsPanel } from './PlaybookSheets';
import { buildPlaybookAssumptions } from './playbookAssumptions';
import { buildStandalonePlaybookHtml } from './playbookHtml';
import {
  applyPlaybookContentDefaults, buildGuideKeyIndex, buildProvenanceLine, canonicalBuildContent,
  createPlaybookSnapshotMeta, findNextUnchecked, formatClockTime, isSnapshotStale, keyPilotNotes, progressDomId,
  progressValidity, resolveSharedOrigin, sharedPilotNotes, snapshotChipLabel, splitBuildNotes, summarizeProgress,
} from './playbookModel';
import {
  countPlannedPages, pageBudgetForPaper, pageLabel, planCommentaryRows, planDocument, splitTextForPlanning,
  type PlanSectionInput,
} from './playbookPages';
import { PLAYBOOK_EXPORT_OPTIONS, playbookExportFilename } from './playbookExport';
import { dataWithShared, makeTestBuild, makeTestSharedRecord, testData, testIndex } from './playbookTestFixtures';

function configWith(overrides: Partial<PlaybookConfig>): PlaybookConfig {
  const base = defaultPlaybookConfig();
  return normalizePlaybookConfig({ ...base, ...overrides, detail: { ...base.detail, ...(overrides.detail ?? {}) } }, base);
}

function fakeStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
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

describe('Playbook config defaults, persistence and progress reconciliation', () => {
  it('defaults to Compact, switches presets preserving layout, and normalizes custom section order/enums', () => {
    const cfg = defaultPlaybookConfig();
    expect(cfg).toMatchObject({
      preset: 'compact', assumptions: 'summary', pageSize: 'a4', margins: 'standard', colorMode: 'color',
      detail: { slots: 'compact', coverage: 'brief', sources: 'index', turnLog: false, printTicks: false },
      sections: ['summary', 'overview', 'slots', 'team', 'route', 'shopping', 'sources', 'commentary'],
    });
    const base: PlaybookConfig = {
      ...defaultPlaybookConfig(), sections: ['route', 'summary', 'slots'], pageSize: 'letter', margins: 'narrow',
      colorMode: 'ink', detail: { ...defaultPlaybookConfig().detail, printTicks: true },
    };
    const compact = applyPlaybookPreset(base, 'compact');
    expect(compact).toMatchObject({
      preset: 'compact', assumptions: 'summary', sections: ['route', 'summary', 'slots'],
      pageSize: 'letter', margins: 'narrow', colorMode: 'ink',
      detail: { slots: 'compact', coverage: 'brief', sources: 'index', turnLog: false, printTicks: true },
    });
    const full = applyPlaybookPreset(compact, 'full');
    expect(full).toMatchObject({ preset: 'full', detail: { slots: 'full', coverage: 'full', sources: 'full', turnLog: true } });

    const custom = normalizePlaybookConfig({
      preset: 'compact', sections: ['numbers', 'bogus', 'route', 'numbers', 'summary'],
      pageSize: 'letter', margins: 'narrow', colorMode: 'ink', assumptions: 'none',
      detail: { slots: 'full', coverage: 'full', sources: 'off', turnLog: true, printTicks: true },
      hideCompleted: true, includeConfigInJson: true,
    });
    expect(custom.sections).toEqual(['numbers', 'route', 'summary']);
    expect(custom).toMatchObject({
      preset: 'compact', pageSize: 'letter', margins: 'narrow', colorMode: 'ink', assumptions: 'none',
      hideCompleted: true, includeConfigInJson: true,
    });
    expect(custom.detail).toEqual({ slots: 'full', coverage: 'full', sources: 'off', turnLog: true, printTicks: true });
    expect(normalizePlaybookConfig({ preset: 'nope', pageSize: 'tabloid', margins: 'huge', colorMode: 'neon', assumptions: 'x' }, custom))
      .toMatchObject({ preset: 'compact', pageSize: 'letter', margins: 'narrow', colorMode: 'ink', assumptions: 'none' });
    expect(normalizeSectionOrder(['slots', 'slots', 'unknown', 5, 'summary'])).toEqual(['slots', 'summary']);
    expect(PLAYBOOK_EXPORT_OPTIONS.map((o) => o.id)).toEqual(['html', 'markdown', 'build-json', 'playbook-bundle']);
    expect(PLAYBOOK_EXPORT_OPTIONS.map((o) => o.label)).toEqual(['HTML', 'Markdown', 'Build JSON', 'Playbook bundle']);
    expect(PLAYBOOK_EXPORT_OPTIONS.map((o) => o.actionLabel)).toEqual(['Download HTML', 'Download Markdown', 'Download Build JSON', 'Download bundle']);
    expect(playbookExportFilename('my-build', 'html')).toBe('my-build.playbook.html');
    expect(playbookExportFilename('my-build', 'markdown')).toBe('my-build.playbook.md');
    expect(playbookExportFilename('my-build', 'build-json')).toBe('my-build.atlas.json');
    expect(playbookExportFilename('my-build', 'playbook-bundle')).toBe('my-build.playbook.json');
  });

  it('stores global defaults with per-build overrides, migrates legacy v1 preferences and reconciles progress', () => {
    const storage = fakeStorage();
    const defaults = defaultPlaybookConfig();
    expect(readGlobalConfig(storage)).toEqual(defaults);
    expect(readBuildConfig('b1', storage)).toEqual({ config: defaults, isOverride: false });
    const globalCfg = normalizePlaybookConfig({ ...defaults, preset: 'compact', sections: ['summary', 'route'], pageSize: 'letter' });
    saveGlobalConfig(globalCfg, storage);
    expect(readGlobalConfig(storage)).toMatchObject({ preset: 'compact', sections: ['summary', 'route'], pageSize: 'letter' });
    expect(readBuildConfig('b1', storage)).toEqual({ config: readGlobalConfig(storage), isOverride: false });
    const buildCfg = normalizePlaybookConfig({ ...globalCfg, sections: ['numbers', 'summary'], colorMode: 'ink' });
    saveBuildConfig('b1', buildCfg, storage);
    expect(readBuildConfig('b1', storage)).toEqual({ config: buildCfg, isOverride: true });
    saveGlobalConfig({ ...globalCfg, margins: 'narrow' }, storage);
    expect(readBuildConfig('b1', storage).config).toMatchObject({ colorMode: 'ink', margins: 'standard' });
    expect(readBuildConfig('b2', storage).config.margins).toBe('narrow');
    saveGlobalConfig(buildCfg, storage);
    saveBuildConfig('b1', buildCfg, storage);
    expect(readBuildConfig('b1', storage)).toMatchObject({ isOverride: true, config: buildCfg });
    saveBuildConfig('b1', null, storage);
    expect(readBuildConfig('b1', storage)).toEqual({ config: readGlobalConfig(storage), isOverride: false });

    const legacy = fakeStorage();
    legacy.setItem('atlas.playbook.defaults.v1', JSON.stringify(['summary', 'route']));
    legacy.setItem('atlas.playbook.build.b1.v1', JSON.stringify(['numbers', 'summary']));
    expect(readGlobalConfig(legacy)).toMatchObject({ sections: ['summary', 'route'], preset: 'compact' });
    const b1 = readBuildConfig('b1', legacy);
    expect(b1.isOverride).toBe(true);
    expect(b1.config).toMatchObject({ sections: ['summary', 'numbers'], preset: 'compact' });
    const reconciled = reconcilePlaybookProgress(
      { steps: ['a', 'a', 'stale'], shop: ['s1', 's1', 'gone'] },
      { steps: ['a', 'b'], shop: ['s1'] },
    );
    expect(reconciled.progress).toEqual({ steps: ['a'], shop: ['s1'] });
    expect(reconciled).toMatchObject({ changed: true, removed: 4 });
  });

  it('builds semantic keys, prunes/reconciles stored progress and finds the next unchecked item', () => {
    const indexA = buildGuideKeyIndex(miniGuide());
    const indexB = buildGuideKeyIndex(miniGuide());
    expect(indexA.steps.map((s) => s.key)).toEqual(indexB.steps.map((s) => s.key));
    expect(indexA.steps.map((s) => s.key)).toEqual([
      'step:story:creature:get-aegis-angel', 'step:story:creature:get-asura-blooddrinker',
      'step:story:creature:get-aegis-angel~2', 'step:campaign:artifact-craft:craft-1-artifact',
    ]);
    expect(indexA.legacyStepMap['story:creature-story-0']).toBe('step:story:creature:get-aegis-angel');
    expect(indexA.shopKeys).toEqual(['Creatures|creature-a', 'Creatures|creature-b', 'Artifacts|brimstone']);
    expect(progressDomId('step', indexA.steps[0].key)).toBe(progressDomId('step', indexB.steps[0].key));
    expect(progressDomId('step', indexA.steps[0].key)).not.toBe(progressDomId('shop', indexA.steps[0].key));

    const guide = miniGuide();
    const index = buildGuideKeyIndex(guide);
    const raw: PlaybookProgress = {
      steps: [
        'story:creature-story-0', 'step:campaign:artifact-craft:craft-1-artifact',
        'step:story:creature:stale-old-step', 'step:story:creature:get-aegis-angel~2',
      ],
      shop: ['Creatures|creature-a', 'Creatures|gone', 'Artifacts|brimstone'],
    };
    const result = reconcilePlaybookProgress(raw, progressValidity(index));
    expect(result).toMatchObject({ changed: true, migrated: 1, removed: 2 });
    expect(result.progress.steps).toEqual([
      'step:story:creature:get-aegis-angel', 'step:campaign:artifact-craft:craft-1-artifact', 'step:story:creature:get-aegis-angel~2',
    ]);
    expect(result.progress.shop).toEqual(['Creatures|creature-a', 'Artifacts|brimstone']);
    const summary = summarizeProgress(guide, index, raw);
    expect(summary).toMatchObject({ totalSteps: 4, doneSteps: 3, totalShop: 3, doneShop: 2 });
    expect(summary.phases[0]).toMatchObject({ total: 3, done: 2, pct: 67 });

    const storage = fakeStorage();
    storage.setItem('atlas.playbook.progress.b1.v1', JSON.stringify({
      steps: ['step:story:creature:get-aegis-angel', 'stale-id'],
      shop: ['Creatures|creature-a', 'Creatures|stale'],
    }));
    const loaded = loadReconciledPlaybookProgress('b1', progressValidity(index), storage);
    expect(loaded).toEqual({ steps: ['step:story:creature:get-aegis-angel'], shop: ['Creatures|creature-a'] });
    expect(readPlaybookProgress('b1', storage)).toEqual(loaded);

    expect(findNextUnchecked(index, guide, { steps: [], shop: [] })).toMatchObject({ kind: 'step', label: 'Step 1: Get Aegis Angel' });
    expect(findNextUnchecked(index, guide, { steps: [index.steps[0].key], shop: [] })).toMatchObject({ kind: 'step', label: 'Step 2: Get Asura Blooddrinker' });
    expect(findNextUnchecked(index, guide, { steps: index.steps.map((s) => s.key), shop: [] })).toMatchObject({ kind: 'shop', label: 'Buy Aegis Angel (×1)' });
    expect(findNextUnchecked(index, guide, { steps: index.steps.map((s) => s.key), shop: index.shopKeys })).toBeNull();
  });
});

describe('Playbook shared origin, notes, snapshots, attribution and assumptions', () => {
  it('labels shared copies only when canonical content matches, splits notes and lists pilot notes', () => {
    const source = makeTestBuild({ name: 'Shared Plan', updatedAt: '2026-12-01T00:00:00.000Z' });
    const record = makeTestSharedRecord(source);
    const data = dataWithShared(record);
    const copy = { ...JSON.parse(JSON.stringify(source)), id: 'build_copy_1', updatedAt: '2026-12-10T00:00:00.000Z', originSharedId: record.id };
    const clean = resolveSharedOrigin(copy, data, { kind: 'shared', name: record.name, missing: [] });
    expect(clean).toMatchObject({ isShared: true, isEdited: false, approved: true, badgeLabel: 'Approved build' });
    const edited = { ...JSON.parse(JSON.stringify(copy)), notes: 'I changed this build locally.' };
    expect(canonicalBuildContent(edited)).not.toBe(canonicalBuildContent(record.build));
    const dirty = resolveSharedOrigin(edited, data, { kind: 'shared', name: record.name, missing: [] });
    expect(dirty).toMatchObject({ isShared: true, isEdited: true, approved: false, badgeLabel: 'Based on approved shared build — locally edited' });
    const renamed = { ...JSON.parse(JSON.stringify(copy)), name: 'Renamed copy' };
    expect(resolveSharedOrigin(renamed, data, { kind: 'shared', name: record.name, missing: [] }).isEdited).toBe(true);
    const personalized = JSON.parse(JSON.stringify(copy));
    personalized.party[0].personality = 'personality:lazy';
    expect(canonicalBuildContent(personalized)).not.toBe(canonicalBuildContent(record.build));

    const notes = sharedPilotNotes({
      kind: 'shared', description: 'Summary text', setup: 'Strategy text', turnOrder: 'Turn order text',
      macros: 'Macros text', statPriorities: 'Priorities text', matchups: 'Matchups text', weakness: 'Weak text',
      gate: 'Gate text', anointNotes: 'Anoint text', relicNotes: 'Relic text', whenToUse: 'When text',
      mandatory: 'Mandatory text', changelog: 'Revision text', contentWarnings: ['Warning one', 'Warning two'],
      reviewerNote: 'Reviewer text', provenanceNote: 'Provenance text', missing: [],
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
    const legacy = sharedPilotNotes({
      kind: 'shared', description: 'Summary text', setup: 'Strategy text', weakness: 'Weak text', gate: 'Gate text',
      anointNotes: 'Anoint text', relicNotes: 'Relic text', whenToUse: 'When text', mandatory: 'Mandatory text',
      reviewerNote: 'Reviewer text', provenanceNote: '', missing: [],
    });
    expect(legacy.map((n) => n.key)).toEqual(['description', 'setup', 'whenToUse', 'mandatory', 'weakness', 'gate', 'anointNotes', 'relicNotes', 'reviewerNote']);
    expect(legacy.every((n) => n.text.length > 0)).toBe(true);
    expect(keyPilotNotes(legacy, 3).map((n) => n.key)).toEqual(['description', 'setup', 'weakness']);
    const split = splitBuildNotes('My local note.\n\nSecond paragraph.\n\nOptimized build from “Old” — original build untouched.\nNumbers settings: snapshot simulator settings (5 turns).');
    expect(split.localParagraphs).toEqual(['My local note.', 'Second paragraph.']);
    expect(split.optimizerLines[0]).toMatch(/^Optimized build from/);
    expect(split.optimizerLines).toHaveLength(2);
    expect(splitBuildNotes('Only local').optimizerLines).toEqual([]);
  });

  it('captures snapshot metadata, detects staleness and renders compact chip labels', () => {
    const build = makeTestBuild({ name: 'Snapshot Build', updatedAt: '2026-12-03T12:34:00.000Z' });
    const config = {
      version: 2 as const, preset: 'full' as const, sections: ['summary' as const, 'slots' as const, 'numbers' as const],
      pageSize: 'a4' as const, margins: 'standard' as const, colorMode: 'color' as const, assumptions: 'summary' as const,
      detail: { slots: 'full' as const, coverage: 'brief' as const, sources: 'index' as const, turnLog: false, printTicks: false },
      hideCompleted: false, includeConfigInJson: false,
    };
    const simOptions = { ...DEFAULT_SIM_OPTIONS, horizon: 20, gearMode: 'max' as const };
    const resolved = resolveSimScenario(simOptions, testData, testIndex);
    const meta = createPlaybookSnapshotMeta({
      build, config, data: testData, simOptions, resolvedSim: resolved,
      simSummary: { label: resolved.name, detail: 'detail' }, source: 'print', now: new Date('2026-12-05T14:32:00.000Z'),
    });
    expect(meta).toMatchObject({
      buildId: build.id, buildName: 'Snapshot Build', buildUpdatedAt: build.updatedAt, dataSnapshot: testData.meta.snapshot,
      preset: 'full', sections: ['summary', 'slots', 'numbers'], source: 'print',
    });
    expect(meta.sim).toMatchObject({ horizon: 20, gearMode: 'max', scenarioName: resolved.name });
    expect(formatClockTime(meta.capturedAt)).toMatch(/^\d{2}:\d{2}$/);
    expect(isSnapshotStale(meta, build, config)).toBe(false);
    expect(isSnapshotStale(meta, { ...build, updatedAt: '2026-12-06T00:00:00.000Z' }, config)).toBe(true);
    expect(isSnapshotStale(meta, build, { ...config, pageSize: 'letter' })).toBe(true);
    expect(isSnapshotStale(null, build, config)).toBe(false);

    const sharedMeta = createPlaybookSnapshotMeta({
      build: makeTestBuild(), config: applyPlaybookPreset(defaultPlaybookConfig(), 'compact'), data: testData,
      simOptions: { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: null, horizon: 12 },
      source: 'share', now: new Date('2026-12-05T14:32:00.000Z'),
    });
    expect(sharedMeta).toMatchObject({ source: 'share', preset: 'compact', capturedAt: '2026-12-05T14:32:00.000Z', sim: { horizon: 12 } });
    expect(sharedMeta.sim?.baselines).toEqual(['Optimal Personality']);
    const chipMeta = createPlaybookSnapshotMeta({
      build: makeTestBuild(), config: defaultPlaybookConfig(), data: testData, simOptions: DEFAULT_SIM_OPTIONS,
      source: 'share', now: new Date(2026, 11, 22, 18, 13, 0),
    });
    expect(snapshotChipLabel(chipMeta, false)).toBe('Snapshot 18:13');
    expect(snapshotChipLabel(chipMeta, true)).toBe('Snapshot 18:13 · stale');
    expect(snapshotChipLabel(null, false)).toBe('Snapshot');
  });

  it('keeps custom/shared provenance without retired guide attribution and updates content defaults', () => {
    const build = makeTestBuild({ name: 'Custom test build' });
    const origin = buildAcquisitionGuide(build, testData, testIndex).origin;
    expect(origin.kind).toBe('custom');
    expect(origin).not.toHaveProperty('guideId');
    expect(origin).not.toHaveProperty('guideSlug');
    expect(origin).not.toHaveProperty('evidenceLabel');
    expect(sharedPilotNotes(origin)).toEqual([]);
    expect(buildProvenanceLine({
      build, data: testData, index: testIndex, origin,
      shared: { record: null, isShared: false, isEdited: false, approved: false, badgeLabel: null },
    })).toContain('Saved build, using gameplay data');
    const record = makeTestSharedRecord(build, { name: 'Shared test build' });
    const data = dataWithShared(record);
    const copy = { ...JSON.parse(JSON.stringify(build)), id: 'build_copy_shared', originSharedId: record.id };
    const sharedOrigin = buildAcquisitionGuide(copy, data, testIndex).origin;
    const shared = resolveSharedOrigin(copy, data, sharedOrigin);
    expect(shared.isShared).toBe(true);
    expect(buildProvenanceLine({ build: copy, data, index: testIndex, origin: sharedOrigin, shared }))
      .toContain('Shared build "Shared test build" by Test Author');
    const issues = validateBuild(build, testData, testIndex);
    const md = buildToMarkdown(build, testData, testIndex, issues, { config: configWith({ sections: ['summary', 'commentary', 'notes'] }) });
    expect(md).not.toMatch(/Atlas build guide|Atlas curated|#\/guides/);
    expect(md).toContain('### Summary & pilot notes');
    expect(md).toContain('Custom build, using gameplay data');

    const cfg = defaultPlaybookConfig();
    expect(cfg.sections).toContain('commentary');
    expect(cfg.sections).not.toContain('notes');
    const empty = applyPlaybookContentDefaults(cfg, { hasBuildNotes: false, hasPilotNotes: false, isOverride: false });
    expect(empty.sections).not.toContain('commentary');
    expect(empty.sections).not.toContain('notes');
    const withNotes = applyPlaybookContentDefaults(cfg, { hasBuildNotes: true, hasPilotNotes: false, isOverride: false });
    expect(withNotes.sections).toContain('notes');
    expect(withNotes.sections).not.toContain('commentary');
    expect(applyPlaybookContentDefaults({ ...cfg, sections: ['summary', 'slots', 'notes', 'numbers'] }, {
      hasBuildNotes: true, hasPilotNotes: true, isOverride: false,
    }).sections).toEqual(['summary', 'slots', 'notes', 'numbers']);
    expect(applyPlaybookContentDefaults({ ...cfg, sections: ['summary', 'commentary'] }, {
      hasBuildNotes: false, hasPilotNotes: true, isOverride: false,
    }).sections).toEqual(['summary', 'commentary']);
    const override = applyPlaybookContentDefaults(cfg, { hasBuildNotes: true, hasPilotNotes: true, isOverride: true });
    expect(override.sections).toContain('commentary');
    expect(override.sections).not.toContain('notes');
  });

  it('builds concise assumptions, full registry appendix and dedupes engine warnings/extras', () => {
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
    expect(new Set(result.summary).size).toBe(result.summary.length);
    expect(result.full.length).toBeGreaterThan(5);
    const categories = result.full.map((c) => c.category);
    for (const category of ['crit', 'dodge', 'status', 'parser']) expect(categories).toContain(category);
    expect(new Set(categories).size).toBe(categories.length);
    expect(result.full.find((c) => c.category === 'crit')?.entries.some((e) => e.id === 'crit.formula' && /Critical chance is 5% base/i.test(e.headline ?? ''))).toBe(true);
    expect(result.totalCount).toBeGreaterThan(20);
    expect(result.full.flatMap((c) => c.entries.map((e) => `${e.headline ?? ''} ${e.text}`)).join('\n'))
      .not.toMatch(/Critical chance\/damage from Speed has no published formula/i);

    const fakeResult = {
      assumptions: [
        ASSUMPTION_LINES[0], ASSUMPTION_LINES[0], 'Warning: something risky', 'Warning: something risky',
        'Unmodeled: an odd clause', 'A custom extra line not in the registry',
      ],
    } as unknown as Parameters<typeof buildPlaybookAssumptions>[0];
    const merged = buildPlaybookAssumptions(fakeResult);
    expect(merged.warnings).toEqual(['something risky']);
    expect(merged.unmodeled).toEqual(['an odd clause']);
    expect(merged.extras).toEqual(['A custom extra line not in the registry']);
    expect(merged.summary.filter((x) => x === merged.summary[0])).toHaveLength(1);
    expect(merged.totalCount).toBe(merged.full.reduce((n, c) => n + c.entries.length, 0) + 1);
  });
});

describe('Playbook Markdown, JSON, sheets, item notes and macros', () => {
  it('exports config-aware sections, shared pilot notes, simulator summary, coverage and source modes', () => {
    const sourceBuild = makeTestBuild({ name: 'Shared Evoker Sheet' });
    const record = makeTestSharedRecord(sourceBuild, {
      description: 'UNIQUE_SHARED_SUMMARY_TEXT', setup: 'UNIQUE_SETUP_TEXT', weakness: 'UNIQUE_WEAKNESS_TEXT',
      gate: 'UNIQUE_GATE_TEXT', anointNotes: 'UNIQUE_ANOINT_TEXT', relicNotes: 'UNIQUE_RELIC_TEXT',
    });
    const data = dataWithShared(record);
    const copy = {
      ...JSON.parse(JSON.stringify(sourceBuild)), id: 'build_copy_sheet',
      notes: 'Local note.\n\nOptimized build from “Old” — original untouched.\nResult: score 10', originSharedId: record.id,
    };
    const issues = validateBuild(copy, data, testIndex);
    const compact = applyPlaybookPreset(configWith({
      sections: ['summary', 'overview', 'slots', 'route', 'shopping', 'sources', 'notes'],
      detail: { ...defaultPlaybookConfig().detail, slots: 'compact', sources: 'index' },
    }), 'compact');
    const md = buildToMarkdown(copy, data, testIndex, issues, { config: compact, matchSelection: true });
    expect(md).toContain('# Shared Evoker Sheet');
    expect(md).toContain('## Summary & piloting');
    expect(md).toContain('Where this build comes from:');
    expect(md).toContain('Based on approved shared build — locally edited');
    for (const text of ['UNIQUE_SHARED_SUMMARY_TEXT', 'UNIQUE_SETUP_TEXT', 'UNIQUE_WEAKNESS_TEXT', 'UNIQUE_GATE_TEXT', 'UNIQUE_ANOINT_TEXT', 'UNIQUE_RELIC_TEXT']) {
      expect(md).toContain(text);
    }
    expect(md).toContain('## Party slots');
    expect(md).toContain('### Slot 1 — Aegis Angel');
    expect(md).not.toMatch(/^- \*\*Artifact:\*\*/m);
    expect(md).toContain('## Acquisition route');
    expect(md).toContain('## Shopping list');
    expect(md).toContain('## Sources');
    expect(md).toContain('Citation index:');
    expect(md).toMatch(/\[\d+\]/);
    expect(md).toContain('## Build notes & optimizer record');
    expect(md).toContain('Local note.');
    expect(md).toContain('### Optimizer record');
    expect(md).not.toContain('## Simulator summary');
    expect(md).not.toMatch(/does not calculate damage|not a combat simulation|See the Numbers tab/i);
    const notesSlice = md.slice(md.indexOf('## Build notes & optimizer record'));
    for (const duplicated of ['UNIQUE_SHARED_SUMMARY_TEXT', 'UNIQUE_SETUP_TEXT', 'Based on approved shared build']) {
      expect(notesSlice).not.toContain(duplicated);
    }

    const build = makeTestBuild({ name: 'Sim Sheet', notes: 'Keep my note.' });
    const simIssues = validateBuild(build, testData, testIndex);
    const simResult = evaluateBuild(build, testData, testIndex, { ...DEFAULT_SIM_OPTIONS, horizon: 5 }, 'playbook');
    const fullBase = configWith({
      preset: 'full', sections: ['summary', 'numbers'], assumptions: 'summary',
      detail: { ...defaultPlaybookConfig().detail, slots: 'full', coverage: 'brief', sources: 'full', turnLog: true },
    });
    const simMd = buildToMarkdown(build, testData, testIndex, simIssues, { config: fullBase, simResult, simOptions: DEFAULT_SIM_OPTIONS });
    expect(simMd).toContain('## Simulator summary');
    for (const label of ['**Scenario:**', '**Horizon:**', '**Gear:**', '**Baselines:**']) expect(simMd).toContain(label);
    expect(simMd).toMatch(/Ally Lv \d+ vs Enemy Lv \d+/);
    expect(simMd).toContain('### Modeled formulas & assumptions (summary)');
    expect(simMd).toContain('Critical chance is 5% base');
    expect(simMd).not.toMatch(/Critical chance\/damage from Speed has no published formula/i);
    expect(simMd).not.toMatch(/Numbers tab|See Numbers/i);
    expect(simMd).toContain('### Coverage');
    const fullAssumptions = buildToMarkdown(build, testData, testIndex, simIssues, {
      config: { ...fullBase, assumptions: 'full', detail: { ...fullBase.detail, coverage: 'full' } }, simResult, simOptions: DEFAULT_SIM_OPTIONS,
    });
    expect(fullAssumptions).toContain('### Modeled formulas & assumptions (full appendix)');
    expect(fullAssumptions).toContain('#### Critical hits');
    expect(fullAssumptions).toContain('Coverage & unmodeled');
    expect(fullAssumptions).not.toContain('### Modeled formulas & assumptions (summary)');
    const noAssumptions = buildToMarkdown(build, testData, testIndex, simIssues, {
      config: { ...fullBase, assumptions: 'none' }, simResult, simOptions: DEFAULT_SIM_OPTIONS,
    });
    expect(noAssumptions).not.toContain('Modeled formulas & assumptions');
    expect(noAssumptions).toContain('### Full turn log');
    const noTurnLog = buildToMarkdown(build, testData, testIndex, simIssues, {
      config: { ...fullBase, assumptions: 'none', detail: { ...fullBase.detail, turnLog: false } }, simResult, simOptions: DEFAULT_SIM_OPTIONS,
    });
    expect(noTurnLog).not.toContain('### Full turn log');

    const sourceBuild2 = makeTestBuild({ name: 'Sources Sheet', guildTargets: { [testData.reference.guilds[0].id]: 5 } });
    const sourceIssues = validateBuild(sourceBuild2, testData, testIndex);
    expect(collectSourceItems(sourceBuild2, testData, testIndex).team.some((it) => it.key.startsWith('guild:'))).toBe(true);
    const fullSources = buildToMarkdown(sourceBuild2, testData, testIndex, sourceIssues, {
      config: configWith({ sections: ['sources'], detail: { ...defaultPlaybookConfig().detail, sources: 'full' } }),
    });
    expect(fullSources).toContain('https://siralimultimate.wiki.gg/wiki/Guilds');
    expect(fullSources).toContain('0 of 4 items have no recorded source');
    const indexSources = buildToMarkdown(sourceBuild2, testData, testIndex, sourceIssues, {
      config: configWith({ sections: ['sources'], detail: { ...defaultPlaybookConfig().detail, sources: 'index' } }),
    });
    expect(indexSources).toContain('Citation index:');
    expect(indexSources).toMatch(/item(?:s)? with unknown source/);
    expect(indexSources).toMatch(/\[\d+\]/);
    expect(indexSources).not.toContain('https://siralimultimate.wiki.gg/wiki/Guilds');
    const offSources = buildToMarkdown(sourceBuild2, testData, testIndex, sourceIssues, {
      config: configWith({ sections: ['sources'], detail: { ...defaultPlaybookConfig().detail, sources: 'off' } }),
    });
    expect(offSources).not.toContain('## Sources');

    const legacyMd = buildToMarkdown(build, testData, testIndex, simIssues);
    for (const text of ['## Party slots', '## Team & rules', '## Sources', 'Keep my note.']) expect(legacyMd).toContain(text);
    expect(legacyMd).not.toMatch(/does not calculate damage|not a combat simulation/);
    expect(typeof downloadBuildJson).toBe('function');
  });

  it('exports author commentary, ordered perks, annotations and JSON envelope with Playbook config', () => {
    const sourceBuild = makeTestBuild({ name: 'Commentary Evoker' });
    const perks = specPerks(sourceBuild, testData).filter((p) => !p.ascension).slice(0, 2);
    expect(perks).toHaveLength(2);
    sourceBuild.perkRanks = { [perks[0].id]: 2, [perks[1].id]: 1 };
    sourceBuild.perkOrder = [perks[1].id, perks[0].id];
    sourceBuild.party[0].notes = 'Slot one commentary line.';
    const record = makeTestSharedRecord(sourceBuild, {
      description: 'SUMMARY_UNIQUE', setup: 'STRATEGY_UNIQUE', turnOrder: 'TURN_ORDER_UNIQUE', macros: 'MACROS_UNIQUE',
      statPriorities: 'PRIORITIES_UNIQUE', matchups: 'MATCHUPS_UNIQUE', weakness: 'WEAKNESS_UNIQUE', whenToUse: 'WHEN_UNIQUE',
      mandatory: 'MANDATORY_UNIQUE', gate: 'GATE_UNIQUE', anointNotes: 'ANOINT_UNIQUE', relicNotes: 'RELIC_UNIQUE',
      changelog: 'CHANGELOG_UNIQUE', contentWarnings: ['WARNING_ONE', 'WARNING_TWO'],
    });
    const data = dataWithShared(record);
    const copy = { ...JSON.parse(JSON.stringify(sourceBuild)), id: 'build_copy_commentary', originSharedId: record.id };
    const issues = validateBuild(copy, data, testIndex);
    const md = buildToMarkdown(copy, data, testIndex, issues, {
      config: applyPlaybookPreset(configWith({ sections: ['summary', 'slots', 'team', 'commentary'] }), 'full'),
    });
    expect(md).toContain('## Author commentary & macros');
    for (const text of [
      'SUMMARY_UNIQUE', 'STRATEGY_UNIQUE', 'TURN_ORDER_UNIQUE', 'MACROS_UNIQUE', 'PRIORITIES_UNIQUE',
      'MATCHUPS_UNIQUE', 'WEAKNESS_UNIQUE', 'WHEN_UNIQUE', 'MANDATORY_UNIQUE', 'GATE_UNIQUE',
      'ANOINT_UNIQUE', 'RELIC_UNIQUE', 'CHANGELOG_UNIQUE', 'WARNING_ONE\nWARNING_TWO',
    ]) expect(md).toContain(text);
    const commentaryIdx = md.indexOf('## Author commentary & macros');
    const summaryIdx = md.indexOf('## Summary & piloting');
    expect(summaryIdx).toBeGreaterThanOrEqual(0);
    expect(commentaryIdx).toBeGreaterThan(summaryIdx);
    const summarySlice = md.slice(summaryIdx, commentaryIdx);
    for (const text of ['SUMMARY_UNIQUE', 'STRATEGY_UNIQUE', 'TURN_ORDER_UNIQUE']) expect(summarySlice).toContain(text);
    expect(summarySlice).not.toContain('WEAKNESS_UNIQUE');
    expect(md).toContain('**Slot commentary:** Slot one commentary line.');
    expect(md).toContain('| # | Perk | Ranks | Cost | Effect |');
    const firstIdx = md.indexOf(perks[1].name);
    const secondIdx = md.indexOf(perks[0].name);
    expect(firstIdx).toBeGreaterThan(-1);
    expect(secondIdx).toBeGreaterThan(firstIdx);
    expect(md).toMatch(new RegExp(`\\| 1 \\| ${perks[1].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));

    const legacyRecord = makeTestSharedRecord(sourceBuild, {
      description: '', setup: '', turnOrder: undefined, macros: undefined, statPriorities: undefined, matchups: undefined,
      changelog: undefined, contentWarnings: [], weakness: '', whenToUse: '', mandatory: '', gate: '', anointNotes: '',
      relicNotes: '', reviewerNote: '', provenanceNote: '',
    });
    const legacyData = dataWithShared(legacyRecord);
    const legacyCopy = { ...JSON.parse(JSON.stringify(sourceBuild)), id: 'build_copy_legacy', originSharedId: legacyRecord.id };
    const legacyMd = buildToMarkdown(legacyCopy, legacyData, testIndex, validateBuild(legacyCopy, legacyData, testIndex), {
      config: configWith({ sections: ['summary', 'commentary'] }),
    });
    expect(legacyMd).not.toContain('## Author commentary & macros');
    expect(buildPlaybookJsonPayload(copy, defaultPlaybookConfig()).build.perkOrder).toEqual([perks[1].id, perks[0].id]);

    const plain = makeTestBuild();
    const payload = buildPlaybookJsonPayload(plain, defaultPlaybookConfig(), { capturedAt: '2026-12-05T14:32:00.000Z' }, '2026-12-05T14:32:00.000Z');
    expect(payload.format).toBe('siralim-atlas-playbook-json');
    expect(payload.playbookConfig).toEqual(defaultPlaybookConfig());
    expect(payload.build.id).toBe(plain.id);
    expect(payload.snapshot).toEqual({ capturedAt: '2026-12-05T14:32:00.000Z' });
  });

  it('renders build-wide Spell Gem capacity and explicit personalities in sheets and Markdown', () => {
    const makeAnimatorBuild = (grayMatterRank: number) => {
      const build = makeTestBuild({ name: 'Animator Sheet', specializationId: 'spec:animator' });
      build.perkRanks = grayMatterRank > 0 ? { 'perk:animator:gray-matter': grayMatterRank } : {};
      build.party[0].creatureId = 'creature:aegis-angel';
      build.party[1].creatureId = 'creature:animatus';
      return build;
    };
    const mdConfig = configWith({ sections: ['slots'], detail: { ...defaultPlaybookConfig().detail, slots: 'full' } });
    const mdFor = (build: ReturnType<typeof makeAnimatorBuild>) => buildToMarkdown(build, testData, testIndex, validateBuild(build, testData, testIndex), {
      config: mdConfig, matchSelection: true,
    });
    const baseMd = mdFor(makeAnimatorBuild(0));
    const baseSlot1 = baseMd.slice(baseMd.indexOf('### Slot 1'), baseMd.indexOf('### Slot 2'));
    const baseSlot2 = baseMd.slice(baseMd.indexOf('### Slot 2'));
    expect(baseSlot1).toContain('**Spell Gems** (3 slots available)');
    expect(baseSlot2).toContain('**Spell Gems** (3 slots available)');
    const perkMd = mdFor(makeAnimatorBuild(2));
    const perkSlot1 = perkMd.slice(perkMd.indexOf('### Slot 1'), perkMd.indexOf('### Slot 2'));
    const perkSlot2 = perkMd.slice(perkMd.indexOf('### Slot 2'));
    expect(perkSlot1).toContain('**Spell Gems** (3 slots available)');
    expect(perkSlot2).toContain('**Spell Gems** (5 slots available)');

    const renderSlot = (build: ReturnType<typeof makeAnimatorBuild>, slotIndex: number) => renderToStaticMarkup(createElement(PartySlotCard, {
      slot: build.party[slotIndex], slotIndex, build, data: testData, index: testIndex,
    }));
    const baseCard = makeAnimatorBuild(0);
    expect(renderSlot(baseCard, 0)).toContain('3 slots available · 3 listed');
    expect(renderSlot(baseCard, 1)).toContain('3 slots available · 3 listed');
    const perkCard = makeAnimatorBuild(2);
    expect(renderSlot(perkCard, 0)).toContain('3 slots available · 3 listed');
    expect(renderSlot(perkCard, 1)).toContain('5 slots available · 3 listed');
    expect(renderSlot(perkCard, 1)).toContain('5 slots available · 3 listed');

    const build = makeTestBuild({ name: 'Personality Sheet' });
    build.party[0].creatureId = 'creature:aegis-angel';
    build.party[0].personality = 'personality:lazy';
    const full = renderToStaticMarkup(createElement(PartySlotCard, { slot: build.party[0], slotIndex: 0, build, data: testData, index: testIndex }));
    expect(full).toContain('Personality: Lazy');
    expect(full).toContain('+40% Health growth / 20% Attack growth');
    const compact = renderToStaticMarkup(createElement(CompactSlotCard, { slot: build.party[0], slotIndex: 0, data: testData, index: testIndex }));
    expect(compact).toContain('Personality: Lazy');
    expect(compact).toContain('Health ↑ / Attack ↓');
    const mdFull = buildToMarkdown(build, testData, testIndex, [], { matchSelection: false });
    expect(mdFull).toContain('**Personality:** Lazy');
    expect(mdFull).toContain('+40% Health growth');
    const compactCfg = applyPlaybookPreset(configWith({
      sections: ['slots'], detail: { ...defaultPlaybookConfig().detail, slots: 'compact' },
    }), 'compact');
    expect(buildToMarkdown(build, testData, testIndex, [], { config: compactCfg, matchSelection: true })).toContain('**Personality:** Lazy');
  });

  it('renders and exports inline item notes across slot cards, team panels and compact/full Markdown', () => {
    const AEGIS = testData.creatures.find((c) => c.name === 'Aegis Angel')!;
    const FIREBALL = testData.spells.find((s) => s.name === 'Fireball')!;
    const RELIC = testData.relics[0]!;
    const CARD = testData.cards[0]!;
    const GUILD = testData.reference.guilds[0]!;
    let b = createEmptyBuild(testData.meta.snapshot, 'Item Notes Export');
    b.notes = 'Build strategy body';
    b.party[0] = {
      ...b.party[0], creatureId: AEGIS.id,
      artifact: {
        typeId: testData.rules.artifactTypes[0]!.id, tier: 10, extraUpgrade: false,
        statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null,
      },
      nether: { enabled: true, rarity: 100, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
      gems: [
        { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] },
        { spellId: null, tier: 1, propertyIds: [null, null, null] },
        { spellId: null, tier: 1, propertyIds: [null, null, null] },
      ],
    };
    b.relics = [{ id: 'relic_plan_0', relicId: RELIC.id, bearer: 0, rank: 20 }];
    b.cardTargets = { [CARD.id]: 2 };
    b.guildTargets = { [GUILD.id]: 5 };
    b = setItemNote(b, slotNoteKey('slot', 0), 'Slot note body');
    b = setItemNote(b, slotNoteKey('artifact', 0), 'Artifact note body');
    b = setItemNote(b, slotNoteKey('nether', 0), 'Nether note body');
    b = setItemNote(b, slotNoteKey('gems', 0), 'Gems note body');
    b = setItemNote(b, relicNoteKey(RELIC.id), 'Relic note body');
    b = setItemNote(b, cardNoteKey(CARD.id), 'Card note body');
    b = setItemNote(b, guildNoteKey(GUILD.id), 'Guild note body');

    const slot = b.party[0];
    const full = renderToStaticMarkup(createElement(PartySlotCard, { slot, slotIndex: 0, build: b, data: testData, index: testIndex }));
    for (const text of ['Artifact note:', 'Artifact note body', 'Spell Gems note:', 'Gems note body', 'Slot commentary:', 'Slot note body', 'Nether note body']) {
      expect(full).toContain(text);
    }
    const compact = renderToStaticMarkup(createElement(CompactSlotCard, { slot, slotIndex: 0, build: b, data: testData, index: testIndex }));
    for (const text of ['Artifact note body', 'Gems note body', 'Slot note body', 'Nether note body']) expect(compact).toContain(text);
    expect(renderToStaticMarkup(createElement(TeamRelicsPanel, { build: b, data: testData, index: testIndex }))).toContain('Relic note body');
    expect(renderToStaticMarkup(createElement(TeamCardsPanel, { build: b, index: testIndex }))).toContain('Card note body');
    expect(renderToStaticMarkup(createElement(TeamGuildsPanel, { build: b, data: testData }))).toContain('Guild note body');

    const base = defaultPlaybookConfig();
    const md = buildToMarkdown(b, testData, testIndex, [], {
      config: { ...base, preset: 'full', sections: ['slots', 'team', 'notes'], detail: { ...base.detail, slots: 'full' } },
    });
    for (const text of [
      '**Artifact note:** Artifact note body', '**Spell Gems note:** Gems note body', '**Slot commentary:** Slot note body',
      '**Note:** Nether note body', '**Relic note:** Relic note body', '**Card note:** Card note body', 'Guild note body', 'Build strategy body',
    ]) expect(md).toContain(text);
    const compactMd = buildToMarkdown(b, testData, testIndex, [], {
      config: { ...base, preset: 'compact', sections: ['slots', 'team'], detail: { ...base.detail, slots: 'compact' } },
    });
    for (const body of ['Slot note body', 'Artifact note body', 'Nether note body', 'Gems note body', 'Relic note body', 'Card note body', 'Guild note body']) {
      expect(compactMd).toContain(body);
    }
  });

  it('renders per-build macros with verbatim wording, empty state and Markdown sections', () => {
    const HEALING = testData.spells.find((s) => s.name === 'Healing') ?? testData.spells[0]!;
    const TRAIT = testData.traits[0]!;
    const b = createEmptyBuild(testData.meta.snapshot, 'Macro Playbook');
    b.specializationId = 'spec:cleric';
    testData.creatures.slice(0, 6).forEach((c, i) => { b.party[i].creatureId = c.id; });
    b.macros = [
      {
        id: 'macro_triage', name: 'Healing Triage',
        lines: [
          { testGroupId: 'any-ally', conditionId: 'health-lt', conditionParam: '20', actionId: 'cast-on', actionParam: HEALING.id, actionTargetParam: 'that-creature' },
          { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
        ],
      },
      {
        id: 'macro_watch', name: 'Trait Watch',
        lines: [
          { testGroupId: 'any-enemy', conditionId: 'has-trait', conditionParam: TRAIT.id, actionId: 'defend' },
          { testGroupId: 'ally', conditionId: 'has-buff', actionId: 'cast-on' },
        ],
      },
      { id: 'macro_empty', name: 'Empty Slot', lines: [] },
    ];
    const html = renderToStaticMarkup(createElement(TeamMacrosPanel, { build: b, data: testData, index: testIndex }));
    expect(html).toContain('data-plan-macros');
    expect(html).toContain('3 macros');
    expect(html).toContain('Planning reference — recreate these lines in the in-game Macro Editor. Atlas does not run macros.');
    expect(html).toContain('Healing Triage');
    expect(html).toContain('2 / 20 lines');
    expect(html).toContain(`If any ally has &lt; 20% Health, cast ${HEALING.name} on that creature`);
    expect(html).toContain('If this creature has &gt; 20% Health, attack a random enemy');
    expect(html).toContain(`If any enemy trait: ${TRAIT.name}, defend`);
    expect(html).toContain('If ally ({1}) has {1}, cast {1} on {2}');
    expect(html).toContain('is-incomplete');
    expect(html).toContain('Empty Slot');
    expect(html).toContain('This macro doesn&#x27;t have any lines, so it won&#x27;t do anything.');
    expect(html).not.toMatch(/\stitle="/);
    expect(renderToStaticMarkup(createElement(TeamMacrosPanel, { build: createEmptyBuild(testData.meta.snapshot, 'No Macros'), data: testData, index: testIndex }))).toContain('No macros planned for this build.');
    const summary = renderToStaticMarkup(createElement(CompactTeamSummary, { build: b, data: testData, index: testIndex }));
    expect(summary).toContain('Macros');
    expect(summary).toContain('Healing Triage (2 / 20 lines)');
    expect(summary).toContain('Empty Slot (0 / 20 lines)');

    const base = defaultPlaybookConfig();
    const full = buildToMarkdown(b, testData, testIndex, [], {
      config: { ...base, preset: 'full', sections: ['team'], detail: { ...base.detail, slots: 'full' } },
    });
    expect(full).toContain('### Macros');
    expect(full).toContain('#### Healing Triage (2 / 20 lines)');
    expect(full).toContain(`1. If any ally has < 20% Health, cast ${HEALING.name} on that creature`);
    expect(full).toContain('2. If this creature has > 20% Health, attack a random enemy');
    expect(full).toContain(`1. If any enemy trait: ${TRAIT.name}, defend`);
    expect(full).toContain('If ally ({1}) has {1}, cast {1} on {2} _(needs {1}, {2})_');
    expect(full).toContain(`- This macro doesn't have any lines, so it won't do anything.`);
    const compact = buildToMarkdown(b, testData, testIndex, [], {
      config: { ...base, preset: 'compact', sections: ['team'], detail: { ...base.detail, slots: 'compact' } },
    });
    expect(compact).toContain('### Macros');
    expect(compact).toContain('If this creature has > 20% Health, attack a random enemy');
    expect(buildToMarkdown(createEmptyBuild(testData.meta.snapshot, 'No Macros'), testData, testIndex, [], {
      config: { ...base, preset: 'full', sections: ['team'], detail: { ...base.detail, slots: 'full' } },
    })).not.toContain('### Macros');
  });

  it('builds standalone HTML with inlined CSS, print classes, snapshot metadata and page options', () => {
    const html = buildStandalonePlaybookHtml({
      title: 'Test <Build> — Playbook',
      bodyHtml: '<div class="plan-sheet-wrap"><article class="plan-doc plan-page-sheet"><p>Page 1</p><img src="sprites/a.png"></article></div>',
      css: '.plan-page-sheet { color: #111; } @media print { .plan-page-sheet { break-after: page; } }',
      pageSize: 'letter', margins: 'narrow', colorMode: 'ink', printTicks: true,
      capturedAt: '2026-12-05T14:32:00.000Z', buildUpdatedAt: '2026-12-04T10:00:00.000Z',
    });
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>Test &lt;Build&gt; — Playbook</title>');
    expect(html).toContain('<style>');
    expect(html).toContain('@page { size: letter portrait; margin: 0; }');
    expect(html).toContain('.playbook-page.pb-standalone');
    expect(html).toContain('class="playbook-page pb-standalone pb-letter pb-narrow pb-ink is-print-ticks"');
    expect(html).toContain('Page 1');
    expect(html).toContain('playbook-snapshot-captured');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
  });

  it('plans pages deterministically with row slicing, breaks, oversized rows, commentary rows and budget labels', () => {
    const sections: PlanSectionInput[] = [
      {
        sectionId: 'cover', tocLabel: 'Cover', kind: 'summary',
        blocks: [{ kind: 'atomic', id: 'head', units: 10 }, { kind: 'atomic', id: 'contents', units: 10 }],
      },
      {
        sectionId: 'route', tocLabel: 'Acquisition route', kind: 'route',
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
    expect(routePages.at(-1)!.blocks.some((b) => b.blockId === 'phase-b')).toBe(true);

    const breakSections: PlanSectionInput[] = [
      { sectionId: 'cover', tocLabel: 'Cover', kind: 'summary', blocks: [{ kind: 'atomic', id: 'cover', units: 5 }] },
      {
        sectionId: 'slots', tocLabel: 'Party slots', kind: 'slot',
        blocks: [
          { kind: 'atomic', id: 'slot-0', units: 6 },
          { kind: 'atomic', id: 'slot-1', units: 6, breakBefore: true },
          { kind: 'atomic', id: 'slot-2', units: 6, breakBefore: true },
        ],
      },
      { sectionId: 'team', tocLabel: 'Team rules', kind: 'team', blocks: [{ kind: 'atomic', id: 'team', units: 6 }] },
    ];
    const broken = planDocument(breakSections, 30);
    expect(broken.pages.map((p) => p.blocks[0].blockId)).toEqual(['cover', 'slot-0', 'slot-1', 'slot-2', 'team']);
    expect(broken.toc).toEqual([
      { sectionId: 'cover', label: 'Cover', page: 1, endPage: 1, pageCount: 1 },
      { sectionId: 'slots', label: 'Party slots', page: 2, endPage: 4, pageCount: 3 },
      { sectionId: 'team', label: 'Team rules', page: 5, endPage: 5, pageCount: 1 },
    ]);
    expect(countPlannedPages(breakSections, 30)).toBe(5);

    const bigSections: PlanSectionInput[] = [{
      sectionId: 'shopping', tocLabel: 'Shopping list', kind: 'shopping',
      blocks: [{ kind: 'rows', id: 'big', headerUnits: 2, rowUnits: [40, 40, 40] }],
    }];
    const a = planDocument(bigSections, 20);
    expect(a).toEqual(planDocument(bigSections, 20));
    expect(a.pages).toHaveLength(3);
    for (const page of a.pages) {
      expect(page.blocks).toHaveLength(1);
      expect((page.blocks[0].rowEnd ?? 0) - (page.blocks[0].rowStart ?? 0)).toBe(1);
    }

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
    const commentary = planDocument([{
      sectionId: 'commentary', tocLabel: 'Author commentary & macros', kind: 'commentary',
      blocks: [{ kind: 'rows', id: 'commentary-rows', headerUnits: 2, rowUnits: plan.rowUnits }],
    }], 30);
    expect(commentary.pages.length).toBeGreaterThan(1);
    expect(commentary.toc).toEqual([{
      sectionId: 'commentary', label: 'Author commentary & macros', page: 1, endPage: commentary.pages.length, pageCount: commentary.pages.length,
    }]);
    const slices = commentary.pages.flatMap((p) => p.blocks);
    expect(slices.reduce((sum, s) => sum + ((s.rowEnd ?? 0) - (s.rowStart ?? 0)), 0)).toBe(plan.rows.length);
    expect(slices.slice(1).every((s) => s.continued)).toBe(true);

    const a4 = pageBudgetForPaper({ pageSize: 'a4', margins: 'standard' });
    const letter = pageBudgetForPaper({ pageSize: 'letter', margins: 'standard' });
    const narrow = pageBudgetForPaper({ pageSize: 'a4', margins: 'narrow' });
    expect(letter).toBeLessThan(a4);
    expect(narrow).toBeGreaterThan(a4);
    expect(pageLabel('Route', 1, 1)).toBe('Route');
    expect(pageLabel('Route', 2, 3)).toBe('Route (2/3)');
  });
});
