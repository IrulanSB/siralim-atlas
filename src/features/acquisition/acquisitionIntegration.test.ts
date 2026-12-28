// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild } from '../../lib/build';
import { buildAcquisitionTasks, setAcquisitionDone } from '../../lib/acquisition';
import { AcquisitionButton, AcquisitionPanel, AcquisitionWorkspace } from './index';
import { TeamWorkspace } from '../workbench/TeamWorkspace';
import type { TeamWorkspaceProps } from '../workbench/TeamWorkspace';
import type { SlotTools } from '../workbench/SlotMore';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data: AppData = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  materials: readShard<AppData['materials']>('materials'),
  spells: readShard<AppData['spells']>('spells'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  cards: readShard<AppData['cards']>('cards'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
  reference: readShard<AppData['reference']>('reference'),
  rules: readShard<AppData['rules']>('rules'),
  sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
  scenarios: readShard<AppData['scenarios']>('scenarios'),
};
const index = buildIndexes(data);

function richBuild(): Build {
  const build = createEmptyBuild(data.meta.snapshot, 'Acquisition Sheet Test');
  build.id = 'acq_sheet_test';
  build.specializationId = 'spec:hell-knight';
  const creature = data.creatures.find((c) => c.name === 'Asura Bonebreaker') ?? data.creatures[0]!;
  build.party[0].creatureId = creature.id;
  build.party[1].creatureId = data.creatures.find((c) => c.name === 'Asura Gutslasher')?.id ?? data.creatures[1]!.id;
  return build;
}

function emptyTools(): SlotTools {
  const noop = () => {};
  return {
    clipboard: { slot: false, gear: false },
    clipboardLabel: null,
    copySlot: noop,
    pasteSlot: noop,
    duplicateSlot: noop,
    moveSlot: noop,
    swapSlots: noop,
    clearSlot: noop,
    copyGear: noop,
    pasteGear: noop,
    copyGearToSlot: noop,
    swapGear: noop,
    clearGear: noop,
    applyArtifactToEmpty: noop,
    resetGems: noop,
    duplicateGem: noop,
    resetGem: noop,
    removeGem: noop,
  };
}

function teamProps(build: Build, overrides: Partial<TeamWorkspaceProps> = {}): TeamWorkspaceProps {
  return {
    build,
    data,
    index,
    issues: [],
    onUpdate: () => {},
    onOpenPicker: () => {},
    openSources: () => {},
    onOpenChecks: () => {},
    patchSlot: () => {},
    tools: emptyTools(),
    activeSlot: 0,
    ...overrides,
  };
}

describe('Unified Acquisition checklist (Workstream G)', () => {
  it('AcquisitionButton remains a compact dialog trigger (not mounted in the header)', () => {
    const build = richBuild();
    const tasks = buildAcquisitionTasks(build, data, index);
    const total = tasks.length;
    expect(total).toBeGreaterThan(0);
    const html = renderToStaticMarkup(createElement(AcquisitionButton, {
      build, data, index, className: 'wb-acq-btn',
    }));
    expect(html).toContain('class="acq-btn acq-btn-compact wb-acq-btn"');
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Open Acquisition checklist for Acquisition Sheet Test');
    expect(html).toContain('<span class="acq-btn-label">Acquisition</span>');
    expect(html).toContain(`<span class="acq-btn-count" aria-hidden="true">0/${total}</span>`);
    expect(html).not.toContain('role="dialog"');

    const pageSource = fs.readFileSync(new URL('../workbench/WorkbenchPage.tsx', import.meta.url), 'utf8');
    expect(pageSource).not.toContain('AcquisitionButton');
    expect(pageSource).not.toContain('wb-acq-btn');
  });

  it('Grouped Sheet boxes no longer include an Acquisition tab and show per-box progress mirrors', () => {
    const build = richBuild();
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TeamWorkspace, teamProps(build))));
    expect(html).not.toContain('data-team-tab="acquisition"');
    expect(html).not.toContain('data-team-panel="acquisition"');
    expect(html).not.toContain('team-panel-acquisition');
    expect(html).not.toContain('role="tab"');
    expect(html).toContain('data-box="spec"');
    expect(html).toContain('data-box="notes"');
    expect(html).toContain('data-box="relics"');
    expect(html).toContain('Build-wide');
    // The Spec box mirrors unified checklist progress when the build has scoped tasks.
    expect(html).toContain('class="wb-box-acq"');
    expect(html).toContain('Acquisition checklist: 0 of');
  });

  it('AcquisitionWorkspace hosts the unified checklist on the workspace rail at /build/:id/acquisition', () => {
    const build = richBuild();
    const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/build/${build.id}/acquisition`] },
      createElement(AcquisitionWorkspace, { build, data, index })));
    expect(html).toContain('class="acq-page"');
    expect(html).toContain('class="build-nav"');
    expect(html).toContain(`href="/build/${build.id}/acquisition"`);
    expect(html).toMatch(/class="build-nav-tab is-active"[^>]*>[\s\S]*?<span>Acquisition<\/span>/);
    expect(html).toMatch(/class="build-nav-mobile-item is-active"[^>]*>[\s\S]*?<span>Acquisition<\/span>/);
    expect(html).toContain('Workspace tabs — Acquisition');
    expect(html).toContain('class="acq-panel"');
    expect(html).toContain('aria-label="Acquisition checklist"');
    expect(html).toContain('role="search"');
    expect(html).toContain('aria-label="Search acquisition items"');
    expect(html).toContain('Filter acquisition by category');
    expect(html).toContain('Hide done');
    expect(html).toContain('Reset progress');
    expect(html).toContain('How to get &amp; sources');
    expect(html).toContain('Creatures');
    expect(html).toContain('Spec, perks &amp; anointments');
    expect(html).not.toContain('Acquisition checklist views');
    expect(html).not.toContain('Shopping list');
    expect(html).toContain('0/');
    expect(html).toContain(' done');
    // No native title tooltips in the unified checklist markup.
    expect(html).not.toMatch(/\stitle="/);
  });

  it('AcquisitionPanel fill prop keeps progress and reports an empty build honestly', () => {
    const build = richBuild();
    const filled = renderToStaticMarkup(createElement(AcquisitionPanel, { build, data, index, fill: true }));
    expect(filled).toContain('acq-panel-fill');
    expect(filled).toContain('role="progressbar"');
    expect(filled).toContain('acq-progress-fill');
    expect(filled).toContain('Per-build checklist');
    expect(filled).toContain('Saved with this build');
    expect(filled).toContain('Snapshot');
    const inline = renderToStaticMarkup(createElement(AcquisitionPanel, { build, data, index }));
    expect(inline).toContain('class="acq-panel"');
    expect(inline).not.toContain('acq-panel-fill');

    const empty = createEmptyBuild(data.meta.snapshot, 'Empty checklist');
    const emptyHtml = renderToStaticMarkup(createElement(AcquisitionPanel, { build: empty, data, index, fill: true }));
    expect(emptyHtml).toContain('acq-panel acq-panel-fill acq-empty');
    expect(emptyHtml).toContain('Nothing to acquire yet');
    expect(emptyHtml).not.toContain('role="progressbar"');
  });

  it('mirrors per-box checklist progress from Build.acquisitionDone in the Workbench', () => {
    const build = richBuild();
    build.party[0].artifact = {
      typeId: 'sword', tier: 15, extraUpgrade: false,
      statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: 'spell:flame-lash',
    };
    build.party[0].gems = [{ spellId: 'spell:flame-lash', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] }];
    build.relics = [{ id: 'r1', relicId: 'relic:vitreous', bearer: 0, rank: 10 }];
    const tasks = buildAcquisitionTasks(build, data, index);
    const artifact0 = tasks.filter((t) => t.scopes.some((s) => s.box === 'artifact' && s.slotIndex === 0));
    expect(artifact0.length).toBeGreaterThan(1);
    const done = setAcquisitionDone(build, [artifact0[0]!.id]);
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TeamWorkspace, teamProps(done))));
    expect(html).toContain(`aria-label="Acquisition checklist: 1 of ${artifact0.length} done"`);
    expect(html).toContain('wb-box-acq');
    const relicScope = tasks.filter((t) => t.scopes.some((s) => s.box === 'relics')).length;
    expect(html).toContain(`aria-label="Acquisition checklist: 0 of ${relicScope} done"`);
    // Spec box counts unified tasks (spec unlock) as well.
    const specScope = tasks.filter((t) => t.scopes.some((s) => s.box === 'spec')).length;
    expect(specScope).toBeGreaterThan(0);
    expect(html).toContain(`aria-label="Acquisition checklist: 0 of ${specScope} done"`);
  });

  it('renders saved ticks from Build.acquisitionDone into progress and checked rows', () => {
    const base = richBuild();
    const tasks = buildAcquisitionTasks(base, data, index);
    const first = tasks[0]!;
    const build = setAcquisitionDone(base, [first.id]);
    const html = renderToStaticMarkup(createElement(AcquisitionPanel, { build, data, index }));
    expect(html).toContain(`data-acq-id="${first.id}"`);
    expect(html).toContain(`<strong>1</strong>/${tasks.length} done`);
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('1/');
  });
});
