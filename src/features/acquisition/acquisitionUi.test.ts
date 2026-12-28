import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Build } from '../../lib/types';
import { createEmptyBuild } from '../../lib/build';
import { buildAcquisitionTasks, setAcquisitionDone } from '../../lib/acquisition';
import { testData, testIndex } from '../playbook/playbookTestFixtures';
import { AcquisitionPanel } from './AcquisitionButton';
import {
  ACQUISITION_UI_VERSION,
  acquisitionUiKey,
  defaultAcquisitionUiState,
  normalizeAcquisitionUiState,
  readAcquisitionUiState,
  writeAcquisitionUiState,
  type AcquisitionUiStorage,
} from './acquisitionUi';

function fakeStorage(): AcquisitionUiStorage & { dump: () => Map<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
    dump: () => map,
  };
}

function uiBuild(): Build {
  const build = createEmptyBuild(testData.meta.snapshot, 'UI build');
  build.id = 'acq_ui_build';
  build.specializationId = 'spec:hell-knight';
  build.party[0].creatureId = 'creature:asura-bonebreaker';
  build.party[0].artifact = {
    typeId: 'sword', tier: 15, extraUpgrade: false,
    statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:flame-lash',
  };
  build.party[0].gems = [{ spellId: 'spell:flame-lash', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] }];
  build.relics = [{ id: 'r1', relicId: 'relic:vitreous', bearer: 0, rank: 10 }];
  return build;
}

describe('acquisition UI preference persistence (per build, separate from ticks)', () => {
  it('reads defaults, writes versioned state and remembers hide done + category filter', () => {
    const storage = fakeStorage();
    expect(acquisitionUiKey('acq_ui_build')).toBe('atlas.acquisition.ui.acq_ui_build.v1');
    expect(acquisitionUiKey('build with/slash')).toBe('atlas.acquisition.ui.build%20with%2Fslash.v1');
    expect(readAcquisitionUiState('acq_ui_build', storage)).toEqual(defaultAcquisitionUiState());
    writeAcquisitionUiState('acq_ui_build', { hideDone: true, category: 'spell' }, storage);
    const raw = JSON.parse(storage.getItem(acquisitionUiKey('acq_ui_build'))!);
    expect(raw).toMatchObject({ version: ACQUISITION_UI_VERSION, hideDone: true, category: 'spell' });
    expect(readAcquisitionUiState('acq_ui_build', storage)).toEqual({ hideDone: true, category: 'spell' });
    // Scoped per build.
    expect(readAcquisitionUiState('other_build', storage)).toEqual(defaultAcquisitionUiState());
    // UI state never writes ticks or legacy progress keys.
    expect([...storage.dump().keys()]).toEqual([acquisitionUiKey('acq_ui_build')]);
  });

  it('normalizes malformed blobs and tolerates unavailable storage', () => {
    const storage = fakeStorage();
    storage.setItem(acquisitionUiKey('bad'), '{not json');
    expect(readAcquisitionUiState('bad', storage)).toEqual(defaultAcquisitionUiState());
    storage.setItem(acquisitionUiKey('weird'), JSON.stringify({ hideDone: 'yes', category: 'nope' }));
    expect(readAcquisitionUiState('weird', storage)).toEqual(defaultAcquisitionUiState());
    storage.setItem(acquisitionUiKey('legit'), JSON.stringify({ hideDone: true, category: 'relic' }));
    expect(readAcquisitionUiState('legit', storage)).toEqual({ hideDone: true, category: 'relic' });
    expect(normalizeAcquisitionUiState(null)).toEqual(defaultAcquisitionUiState());
    expect(normalizeAcquisitionUiState([])).toEqual(defaultAcquisitionUiState());
    expect(() => writeAcquisitionUiState('x', { hideDone: true, category: 'all' }, null)).not.toThrow();
    expect(readAcquisitionUiState('x', null)).toEqual(defaultAcquisitionUiState());
  });

  it('applies remembered hide-done / category filters when rendering the checklist', () => {
    const base = uiBuild();
    const tasks = buildAcquisitionTasks(base, testData, testIndex);
    const creature = tasks.find((t) => t.category === 'creature')!;
    const build = setAcquisitionDone(base, [creature.id]);
    const storage = fakeStorage();
    writeAcquisitionUiState(build.id, { hideDone: true, category: 'all' }, storage);
    const hidden = renderToStaticMarkup(createElement(AcquisitionPanel, { build, data: testData, index: testIndex, storage }));
    // The done creature task is hidden; other open tasks remain.
    expect(hidden).not.toContain(`data-acq-id="${creature.id}"`);
    expect(hidden).not.toContain(`<strong>${creature.title}</strong>`);
    expect(hidden).toContain('Show done');
    expect(hidden).toContain('Creatures');

    writeAcquisitionUiState(build.id, { hideDone: false, category: 'relic' }, storage);
    const filtered = renderToStaticMarkup(createElement(AcquisitionPanel, { build, data: testData, index: testIndex, storage }));
    expect(filtered).toContain('Relics');
    expect(filtered).toMatch(/reliquary/i);
    expect(filtered).not.toContain('data-acq-category="creature"');
    expect(filtered).not.toContain('data-acq-category="spell"');
    expect(filtered).toContain('aria-pressed="true"');
  });
});
