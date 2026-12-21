import { describe, expect, it } from 'vitest';
import { buildToMarkdown, buildPlaybookJsonPayload, collectSourceItems, downloadBuildJson } from '../plan/export';
import { validateBuild } from '../../lib/build';
import { buildPlaybookAssumptions } from './playbookAssumptions';
import { buildStandalonePlaybookHtml } from './playbookHtml';
import { applyPlaybookPreset, defaultPlaybookConfig, normalizePlaybookConfig, type PlaybookConfig } from '../../lib/playbookStore';
import { DEFAULT_SIM_OPTIONS } from '../../lib/sim/types';
import { evaluateBuild } from '../../lib/sim/evaluate';
import { createPlaybookSnapshotMeta } from './playbookModel';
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
    expect(meta.sim?.baselines).toEqual(['Neutral baselines']);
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
