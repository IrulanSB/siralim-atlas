import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildToMarkdown, buildPlaybookJsonPayload, collectSourceItems, downloadBuildJson } from '../plan/export';
import { specPerks, validateBuild } from '../../lib/build';
import { PartySlotCard, CompactSlotCard } from './PlaybookSheets';
import { buildPlaybookAssumptions } from './playbookAssumptions';
import { buildStandalonePlaybookHtml } from './playbookHtml';
import { applyPlaybookPreset, defaultPlaybookConfig, normalizePlaybookConfig, type PlaybookConfig } from '../../lib/playbookStore';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';
import { evaluateBuild } from '../../lib/sim/evaluate';
import { applyPlaybookContentDefaults, createPlaybookSnapshotMeta, snapshotChipLabel } from './playbookModel';
import { PLAYBOOK_EXPORT_OPTIONS, playbookExportFilename } from './playbookExport';
import { dataWithShared, makeTestBuild, makeTestSharedRecord, testData, testIndex } from './playbookTestFixtures';

function configWith(overrides: Partial<PlaybookConfig>): PlaybookConfig {
  const base = defaultPlaybookConfig();
  return normalizePlaybookConfig({ ...base, ...overrides, detail: { ...base.detail, ...(overrides.detail ?? {}) } }, base);
}

describe('config-aware Playbook Markdown export', () => {
  it('respects selected sections, shared origin/pilot notes, notes separation and compact slots', () => {
    const sourceBuild = makeTestBuild({ name: 'Shared Evoker Sheet' });
    const record = makeTestSharedRecord(sourceBuild, {
      description: 'UNIQUE_SHARED_SUMMARY_TEXT',
      setup: 'UNIQUE_SETUP_TEXT',
      weakness: 'UNIQUE_WEAKNESS_TEXT',
      gate: 'UNIQUE_GATE_TEXT',
      anointNotes: 'UNIQUE_ANOINT_TEXT',
      relicNotes: 'UNIQUE_RELIC_TEXT',
    });
    const data = dataWithShared(record);
    const copy = {
      ...JSON.parse(JSON.stringify(sourceBuild)),
      id: 'build_copy_sheet',
      notes: 'Local note.\n\nOptimized build from “Old” — original untouched.\nResult: score 10',
      originSharedId: record.id,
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
    expect(md).toContain('UNIQUE_SHARED_SUMMARY_TEXT');
    expect(md).toContain('UNIQUE_SETUP_TEXT');
    expect(md).toContain('UNIQUE_WEAKNESS_TEXT');
    expect(md).toContain('UNIQUE_GATE_TEXT');
    expect(md).toContain('UNIQUE_ANOINT_TEXT');
    expect(md).toContain('UNIQUE_RELIC_TEXT');
    expect(md).toContain('## Party slots');
    expect(md).toContain('### Slot 1 — Aegis Angel');
    // Compact card omits empty artifact rows.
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

    // Shared summary/piloting notes must not be duplicated in Notes.
    const notesSlice = md.slice(md.indexOf('## Build notes & optimizer record'));
    expect(notesSlice).not.toContain('UNIQUE_SHARED_SUMMARY_TEXT');
    expect(notesSlice).not.toContain('UNIQUE_SETUP_TEXT');
    expect(notesSlice).not.toContain('Based on approved shared build');
  });

  it('includes a self-describing simulator summary, coverage modes and selectable assumptions', () => {
    const build = makeTestBuild({ name: 'Sim Sheet' });
    const issues = validateBuild(build, testData, testIndex);
    const simResult = evaluateBuild(build, testData, testIndex, { ...DEFAULT_SIM_OPTIONS, horizon: 5 }, 'playbook');
    const fullBase = configWith({
      preset: 'full',
      sections: ['summary', 'numbers'],
      assumptions: 'summary',
      detail: { ...defaultPlaybookConfig().detail, slots: 'full', coverage: 'brief', sources: 'full', turnLog: true },
    });
    const md = buildToMarkdown(build, testData, testIndex, issues, { config: fullBase, simResult, simOptions: DEFAULT_SIM_OPTIONS });
    expect(md).toContain('## Simulator summary');
    expect(md).toContain('**Scenario:**');
    expect(md).toContain('**Horizon:**');
    expect(md).toContain('**Gear:**');
    expect(md).toContain('**Baselines:**');
    expect(md).toMatch(/Ally Lv \d+ vs Enemy Lv \d+/);
    expect(md).toContain('### Modeled formulas & assumptions (summary)');
    expect(md).toContain('Critical chance is 5% base');
    expect(md).not.toMatch(/Critical chance\/damage from Speed has no published formula/i);
    expect(md).not.toMatch(/Numbers tab|See Numbers/i);
    expect(md).toContain('### Coverage');

    const fullAssumptions = buildToMarkdown(build, testData, testIndex, issues, {
      config: { ...fullBase, assumptions: 'full', detail: { ...fullBase.detail, coverage: 'full' } },
      simResult,
      simOptions: DEFAULT_SIM_OPTIONS,
    });
    expect(fullAssumptions).toContain('### Modeled formulas & assumptions (full appendix)');
    expect(fullAssumptions).toContain('#### Critical hits');
    expect(fullAssumptions).toContain('Coverage & unmodeled');
    expect(fullAssumptions).not.toContain('### Modeled formulas & assumptions (summary)');

    const noAssumptions = buildToMarkdown(build, testData, testIndex, issues, {
      config: { ...fullBase, assumptions: 'none' },
      simResult,
      simOptions: DEFAULT_SIM_OPTIONS,
    });
    expect(noAssumptions).not.toContain('Modeled formulas & assumptions');
    expect(noAssumptions).toContain('### Full turn log');
    const noTurnLog = buildToMarkdown(build, testData, testIndex, issues, {
      config: { ...fullBase, assumptions: 'none', detail: { ...fullBase.detail, turnLog: false } },
      simResult,
      simOptions: DEFAULT_SIM_OPTIONS,
    });
    expect(noTurnLog).not.toContain('### Full turn log');
  });

  it('marks full source claim cards with actual URLs and compact index with citation numbers + unknown count', () => {
    const build = makeTestBuild({
      name: 'Sources Sheet',
      guildTargets: { [testData.reference.guilds[0].id]: 5 },
    });
    const issues = validateBuild(build, testData, testIndex);
    const sources = collectSourceItems(build, testData, testIndex);
    expect(sources.team.some((it) => it.key.startsWith('guild:'))).toBe(true);
    const full = buildToMarkdown(build, testData, testIndex, issues, {
      config: configWith({
        sections: ['sources'],
        detail: { ...defaultPlaybookConfig().detail, sources: 'full' },
      }),
    });
    expect(full).toContain('https://siralimultimate.wiki.gg/wiki/Guilds');
    expect(full).toContain('0 of 4 items have no recorded source');
    const index = buildToMarkdown(build, testData, testIndex, issues, {
      config: configWith({
        sections: ['sources'],
        detail: { ...defaultPlaybookConfig().detail, sources: 'index' },
      }),
    });
    expect(index).toContain('Citation index:');
    expect(index).toMatch(/item(?:s)? with unknown source/);
    expect(index).toMatch(/\[\d+\]/);
    expect(index).not.toContain('https://siralimultimate.wiki.gg/wiki/Guilds');
    const off = buildToMarkdown(build, testData, testIndex, issues, {
      config: configWith({ sections: ['sources'], detail: { ...defaultPlaybookConfig().detail, sources: 'off' } }),
    });
    expect(off).not.toContain('## Sources');
  });

  it('exports full reference when matchSelection is false and defaults cleanly for legacy callers', () => {
    const build = makeTestBuild({ notes: 'Keep my note.' });
    const issues = validateBuild(build, testData, testIndex);
    const md = buildToMarkdown(build, testData, testIndex, issues);
    expect(md).toContain('## Party slots');
    expect(md).toContain('## Team & rules');
    expect(md).toContain('## Sources');
    expect(md).toContain('Keep my note.');
    expect(md).not.toMatch(/does not calculate damage|not a combat simulation/);
  });

  it('exports author commentary, slot commentary labels and ordered perks in Markdown and JSON', () => {
    const sourceBuild = makeTestBuild({ name: 'Commentary Evoker' });
    const perks = specPerks(sourceBuild, testData).filter((p) => !p.ascension).slice(0, 2);
    expect(perks).toHaveLength(2);
    sourceBuild.perkRanks = { [perks[0].id]: 2, [perks[1].id]: 1 };
    sourceBuild.perkOrder = [perks[1].id, perks[0].id];
    sourceBuild.party[0].notes = 'Slot one commentary line.';
    const record = makeTestSharedRecord(sourceBuild, {
      description: 'SUMMARY_UNIQUE',
      setup: 'STRATEGY_UNIQUE',
      turnOrder: 'TURN_ORDER_UNIQUE',
      macros: 'MACROS_UNIQUE',
      statPriorities: 'PRIORITIES_UNIQUE',
      matchups: 'MATCHUPS_UNIQUE',
      weakness: 'WEAKNESS_UNIQUE',
      whenToUse: 'WHEN_UNIQUE',
      mandatory: 'MANDATORY_UNIQUE',
      gate: 'GATE_UNIQUE',
      anointNotes: 'ANOINT_UNIQUE',
      relicNotes: 'RELIC_UNIQUE',
      changelog: 'CHANGELOG_UNIQUE',
      contentWarnings: ['WARNING_ONE', 'WARNING_TWO'],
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
    ]) {
      expect(md).toContain(text);
    }
    const commentaryIdx = md.indexOf('## Author commentary & macros');
    const summaryIdx = md.indexOf('## Summary & piloting');
    expect(summaryIdx).toBeGreaterThanOrEqual(0);
    expect(commentaryIdx).toBeGreaterThan(summaryIdx);
    const summarySlice = md.slice(summaryIdx, commentaryIdx);
    expect(summarySlice).toContain('SUMMARY_UNIQUE');
    expect(summarySlice).toContain('STRATEGY_UNIQUE');
    expect(summarySlice).toContain('TURN_ORDER_UNIQUE');
    expect(summarySlice).not.toContain('WEAKNESS_UNIQUE');
    expect(md).toContain('**Slot commentary:** Slot one commentary line.');
    expect(md).toContain('| # | Perk | Ranks | Cost | Effect |');
    const firstIdx = md.indexOf(perks[1].name);
    const secondIdx = md.indexOf(perks[0].name);
    expect(firstIdx).toBeGreaterThan(-1);
    expect(secondIdx).toBeGreaterThan(firstIdx);
    expect(md).toMatch(new RegExp(`\\| 1 \\| ${perks[1].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));

    // Legacy shared records without commentary fields render no empty commentary blocks.
    const legacyRecord = makeTestSharedRecord(sourceBuild, {
      description: '', setup: '', turnOrder: undefined, macros: undefined, statPriorities: undefined,
      matchups: undefined, changelog: undefined, contentWarnings: [], weakness: '', whenToUse: '',
      mandatory: '', gate: '', anointNotes: '', relicNotes: '', reviewerNote: '', provenanceNote: '',
    });
    const legacyData = dataWithShared(legacyRecord);
    const legacyCopy = { ...JSON.parse(JSON.stringify(sourceBuild)), id: 'build_copy_legacy', originSharedId: legacyRecord.id };
    const legacyIssues = validateBuild(legacyCopy, legacyData, testIndex);
    const legacyMd = buildToMarkdown(legacyCopy, legacyData, testIndex, legacyIssues, {
      config: configWith({ sections: ['summary', 'commentary'] }),
    });
    expect(legacyMd).not.toContain('## Author commentary & macros');

    const payload = buildPlaybookJsonPayload(copy, defaultPlaybookConfig());
    expect(payload.build.perkOrder).toEqual([perks[1].id, perks[0].id]);
  });

  it('uses build-wide Spell Gem capacity in Markdown slot sheets', () => {
    const makeAnimatorBuild = (grayMatterRank: number) => {
      const build = makeTestBuild({ name: 'Animator Sheet', specializationId: 'spec:animator' });
      build.perkRanks = grayMatterRank > 0 ? { 'perk:animator:gray-matter': grayMatterRank } : {};
      build.party[0].creatureId = 'creature:aegis-angel';
      build.party[1].creatureId = 'creature:animatus';
      return build;
    };
    const config = configWith({
      sections: ['slots'],
      detail: { ...defaultPlaybookConfig().detail, slots: 'full' },
    });
    const mdFor = (build: ReturnType<typeof makeAnimatorBuild>) => {
      const issues = validateBuild(build, testData, testIndex);
      return buildToMarkdown(build, testData, testIndex, issues, { config, matchSelection: true });
    };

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
  });

  it('builds a JSON export envelope with optional Playbook config', () => {
    const build = makeTestBuild();
    const config = defaultPlaybookConfig();
    const payload = buildPlaybookJsonPayload(build, config, { capturedAt: '2026-12-05T14:32:00.000Z' }, '2026-12-05T14:32:00.000Z');
    expect(payload.format).toBe('siralim-atlas-playbook-json');
    expect(payload.playbookConfig).toEqual(config);
    expect(payload.build.id).toBe(build.id);
    expect(payload.snapshot).toEqual({ capturedAt: '2026-12-05T14:32:00.000Z' });
    expect(typeof downloadBuildJson).toBe('function');
  });
});

describe('Playbook printed slot card capacity', () => {
  it('renders build-wide Spell Gem capacity for Animatus with Gray Matter', () => {
    const makeAnimatorBuild = (grayMatterRank: number) => {
      const build = makeTestBuild({ name: 'Animator Card', specializationId: 'spec:animator' });
      build.perkRanks = grayMatterRank > 0 ? { 'perk:animator:gray-matter': grayMatterRank } : {};
      build.party[0].creatureId = 'creature:aegis-angel';
      build.party[1].creatureId = 'creature:animatus';
      return build;
    };
    const renderSlot = (build: ReturnType<typeof makeAnimatorBuild>, slotIndex: number) => renderToStaticMarkup(createElement(PartySlotCard, {
      slot: build.party[slotIndex],
      slotIndex,
      build,
      data: testData,
      index: testIndex,
    }));

    const baseBuild = makeAnimatorBuild(0);
    expect(renderSlot(baseBuild, 0)).toContain('3 slots available · 3 listed');
    expect(renderSlot(baseBuild, 1)).toContain('3 slots available · 3 listed');

    const perkBuild = makeAnimatorBuild(2);
    expect(renderSlot(perkBuild, 0)).toContain('3 slots available · 3 listed');
    expect(renderSlot(perkBuild, 1)).toContain('5 slots available · 3 listed');
  });

  it('displays explicit slot personality in full/compact sheets and Markdown export', () => {
    const build = makeTestBuild({ name: 'Personality Sheet' });
    build.party[0].creatureId = 'creature:aegis-angel';
    build.party[0].personality = 'personality:lazy';
    const full = renderToStaticMarkup(createElement(PartySlotCard, {
      slot: build.party[0], slotIndex: 0, build, data: testData, index: testIndex,
    }));
    expect(full).toContain('Personality: Lazy');
    expect(full).toContain('+40% Health growth / 20% Attack growth');
    const compact = renderToStaticMarkup(createElement(CompactSlotCard, {
      slot: build.party[0], slotIndex: 0, data: testData, index: testIndex,
    }));
    expect(compact).toContain('Personality: Lazy');
    expect(compact).toContain('Health ↑ / Attack ↓');
    const mdFull = buildToMarkdown(build, testData, testIndex, [], { matchSelection: false });
    expect(mdFull).toContain('**Personality:** Lazy');
    expect(mdFull).toContain('+40% Health growth');
    const compactCfg = applyPlaybookPreset(configWith({
      sections: ['slots'],
      detail: { ...defaultPlaybookConfig().detail, slots: 'compact' },
    }), 'compact');
    const mdCompact = buildToMarkdown(build, testData, testIndex, [], { config: compactCfg, matchSelection: true });
    expect(mdCompact).toContain('**Personality:** Lazy');
  });
});

describe('standalone Playbook HTML export and snapshot metadata', () => {
  it('wraps pre-rendered pages with inline CSS, page size/margins/style and snapshot metadata', () => {
    const html = buildStandalonePlaybookHtml({
      title: 'Test <Build> — Playbook',
      bodyHtml: '<div class="plan-sheet-wrap"><article class="plan-doc plan-page-sheet"><p>Page 1</p><img src="sprites/a.png"></article></div>',
      css: '.plan-page-sheet { color: #111; } @media print { .plan-page-sheet { break-after: page; } }',
      pageSize: 'letter',
      margins: 'narrow',
      colorMode: 'ink',
      printTicks: true,
      capturedAt: '2026-12-05T14:32:00.000Z',
      buildUpdatedAt: '2026-12-04T10:00:00.000Z',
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

  it('captures snapshot metadata from the simulator settings and flags changes', () => {
    const build = makeTestBuild();
    const config = applyPlaybookPreset(defaultPlaybookConfig(), 'compact');
    const meta = createPlaybookSnapshotMeta({
      build, config, data: testData,
      simOptions: { ...DEFAULT_SIM_OPTIONS, scenario: 'library', scenarioId: null, horizon: 12 },
      source: 'share',
      now: new Date('2026-12-05T14:32:00.000Z'),
    });
    expect(meta.source).toBe('share');
    expect(meta.preset).toBe('compact');
    expect(meta.sim?.horizon).toBe(12);
    expect(meta.sim?.baselines).toEqual(['Optimal Personality']);
    expect(meta.capturedAt).toBe('2026-12-05T14:32:00.000Z');
  });
});

describe('assumption helper exports', () => {
  it('does not duplicate registry headline text in summary', () => {
    const assumptions = buildPlaybookAssumptions();
    expect(new Set(assumptions.summary).size).toBe(assumptions.summary.length);
    expect(assumptions.full.length).toBeGreaterThan(5);
  });
});

{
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


  });
});
}
