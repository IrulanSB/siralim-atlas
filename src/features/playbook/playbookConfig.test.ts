import { describe, expect, it } from 'vitest';
import {
  applyPlaybookPreset, defaultPlaybookConfig, normalizePlaybookConfig, normalizeSectionOrder,
  readBuildConfig, readGlobalConfig, reconcilePlaybookProgress, saveBuildConfig, saveGlobalConfig,
  type PlaybookConfig, type StorageLike,
} from '../../lib/playbookStore';
import { buildGuideKeyIndex } from './playbookModel';
import type { BuildGuide } from '../../lib/guide';

function fakeStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

describe('Playbook output config', () => {
  it('defaults to the Compact preset with all output settings persisted', () => {
    const cfg = defaultPlaybookConfig();
    expect(cfg.preset).toBe('compact');
    expect(cfg.assumptions).toBe('summary');
    expect(cfg.detail).toMatchObject({ slots: 'compact', coverage: 'brief', sources: 'index', turnLog: false, printTicks: false });
    expect(cfg.pageSize).toBe('a4');
    expect(cfg.margins).toBe('standard');
    expect(cfg.colorMode).toBe('color');
    expect(cfg.sections).toEqual(['summary', 'overview', 'slots', 'team', 'route', 'shopping', 'sources', 'commentary']);
  });

  it('switches to Compact as a one-click preset while preserving sections/paper/ticks', () => {
    const base: PlaybookConfig = {
      ...defaultPlaybookConfig(),
      sections: ['route', 'summary', 'slots'],
      pageSize: 'letter',
      margins: 'narrow',
      colorMode: 'ink',
      detail: { ...defaultPlaybookConfig().detail, printTicks: true },
    };
    const compact = applyPlaybookPreset(base, 'compact');
    expect(compact.preset).toBe('compact');
    expect(compact.assumptions).toBe('summary');
    expect(compact.detail).toMatchObject({ slots: 'compact', coverage: 'brief', sources: 'index', turnLog: false, printTicks: true });
    expect(compact.sections).toEqual(['route', 'summary', 'slots']);
    expect(compact).toMatchObject({ pageSize: 'letter', margins: 'narrow', colorMode: 'ink' });
    const full = applyPlaybookPreset(compact, 'full');
    expect(full.preset).toBe('full');
    expect(full.detail).toMatchObject({ slots: 'full', coverage: 'full', sources: 'full', turnLog: true });
  });

  it('preserves custom section order and validates enums during normalization', () => {
    const cfg = normalizePlaybookConfig({
      preset: 'compact',
      sections: ['numbers', 'bogus', 'route', 'numbers', 'summary'],
      pageSize: 'letter',
      margins: 'narrow',
      colorMode: 'ink',
      assumptions: 'none',
      detail: { slots: 'full', coverage: 'full', sources: 'off', turnLog: true, printTicks: true },
      hideCompleted: true,
      includeConfigInJson: true,
    });
    expect(cfg.sections).toEqual(['numbers', 'route', 'summary']);
    expect(cfg).toMatchObject({
      preset: 'compact', pageSize: 'letter', margins: 'narrow', colorMode: 'ink', assumptions: 'none',
      hideCompleted: true, includeConfigInJson: true,
    });
    expect(cfg.detail).toEqual({ slots: 'full', coverage: 'full', sources: 'off', turnLog: true, printTicks: true });
    expect(normalizePlaybookConfig({ preset: 'nope', pageSize: 'tabloid', margins: 'huge', colorMode: 'neon', assumptions: 'x' }, cfg)).toMatchObject({
      preset: 'compact', pageSize: 'letter', margins: 'narrow', colorMode: 'ink', assumptions: 'none',
    });
    expect(normalizeSectionOrder(['slots', 'slots', 'unknown', 5, 'summary'])).toEqual(['slots', 'summary']);
  });

  it('stores global defaults and per-build overrides without losing precedence', () => {
    const storage = fakeStorage();
    const defaults = defaultPlaybookConfig();
    expect(readGlobalConfig(storage)).toEqual(defaults);
    expect(readBuildConfig('b1', storage)).toEqual({ config: defaults, isOverride: false });

    // Save a custom global default.
    const globalCfg = normalizePlaybookConfig({ ...defaults, preset: 'compact', sections: ['summary', 'route'], pageSize: 'letter' });
    saveGlobalConfig(globalCfg, storage);
    expect(readGlobalConfig(storage)).toMatchObject({ preset: 'compact', sections: ['summary', 'route'], pageSize: 'letter' });
    expect(readBuildConfig('b1', storage)).toEqual({ config: readGlobalConfig(storage), isOverride: false });

    // Locked per-build override survives later global changes.
    const buildCfg = normalizePlaybookConfig({ ...globalCfg, sections: ['numbers', 'summary'], colorMode: 'ink' });
    saveBuildConfig('b1', buildCfg, storage);
    expect(readBuildConfig('b1', storage)).toEqual({ config: buildCfg, isOverride: true });
    saveGlobalConfig({ ...globalCfg, margins: 'narrow' }, storage);
    expect(readBuildConfig('b1', storage).config.colorMode).toBe('ink');
    expect(readBuildConfig('b1', storage).config.margins).toBe('standard');
    expect(readBuildConfig('b2', storage).config.margins).toBe('narrow');

    // Saving as global default while override is locked keeps the override persisted.
    saveGlobalConfig(buildCfg, storage);
    saveBuildConfig('b1', buildCfg, storage);
    expect(readBuildConfig('b1', storage).isOverride).toBe(true);
    expect(readBuildConfig('b1', storage).config).toEqual(buildCfg);

    // Clearing override inherits the latest global config.
    saveBuildConfig('b1', null, storage);
    expect(readBuildConfig('b1', storage)).toEqual({ config: readGlobalConfig(storage), isOverride: false });
  });

  it('migrates legacy v1 section preferences into the config while keeping Compact default', () => {
    const storage = fakeStorage();
    storage.setItem('atlas.playbook.defaults.v1', JSON.stringify(['summary', 'route']));
    storage.setItem('atlas.playbook.build.b1.v1', JSON.stringify(['numbers', 'summary']));
    expect(readGlobalConfig(storage).sections).toEqual(['summary', 'route']);
    expect(readGlobalConfig(storage).preset).toBe('compact');
    const b1 = readBuildConfig('b1', storage);
    expect(b1.isOverride).toBe(true);
    expect(b1.config.sections).toEqual(['summary', 'numbers']);
    expect(b1.config.preset).toBe('compact');
  });

  it('dedupes reconciled progress ids and reports changed status', () => {
    const result = reconcilePlaybookProgress(
      { steps: ['a', 'a', 'stale'], shop: ['s1', 's1', 'gone'] },
      { steps: ['a', 'b'], shop: ['s1'] },
    );
    expect(result.progress).toEqual({ steps: ['a'], shop: ['s1'] });
    expect(result.changed).toBe(true);
    expect(result.removed).toBe(4);
  });
});
