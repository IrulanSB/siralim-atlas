// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AppData, Build } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild } from '../../lib/build';
import { AcquisitionButton, AcquisitionPanel, AcquisitionWorkspace, buildAcquisitionChecklist } from './index';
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
    activeTab: 'artifact',
    onSetupConfirm: () => {},
    onSetupSaveExit: () => {},
    onSetupSkip: () => {},
    ...overrides,
  };
}

describe('Acquisition lives on the top workspace rail (v4.2.4 workstream A)', () => {
  it('AcquisitionButton component remains a compact dialog trigger (not mounted in the header)', () => {
    const build = richBuild();
    const checklist = buildAcquisitionChecklist(build, data, index);
    const total = checklist.stepKeys.length + checklist.shopKeys.length;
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

  it('Sheet bottom categories no longer include Acquisition and never render the checklist', () => {
    const build = richBuild();
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TeamWorkspace, teamProps(build, { activeTab: 'notes' }))));
    expect(html).not.toContain('data-team-tab="acquisition"');
    expect(html).not.toContain('data-team-panel="acquisition"');
    expect(html).not.toContain('team-panel-acquisition');
    expect(html).not.toContain('acquisition');
    const tabs = [...html.matchAll(/role="tab"[^>]*>([^<]+)/g)].map((m) => m[1]!.trim());
    expect(tabs).toEqual(['Spec &amp; Perks', 'Artifact', 'Nether', 'Spell Gems', 'Slot Notes', 'Relics', 'Cards', 'Guilds', 'Build Notes']);
    expect(tabs).not.toContain('Acquisition');
  });

  it('AcquisitionWorkspace hosts the checklist on the workspace rail at /build/:id/acquisition', () => {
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
    expect(html).toContain('role="tablist" aria-label="Acquisition checklist views"');
    expect(html).toContain('Route');
    expect(html).toContain('Shopping list');
    expect(html).toContain('Hide done');
    expect(html).toContain('Reset');
    expect(html).toContain('0/');
    expect(html).toContain(' done');
  });

  it('AcquisitionPanel fill prop keeps progress/tabs and reports an empty build honestly', () => {
    const build = richBuild();
    const filled = renderToStaticMarkup(createElement(AcquisitionPanel, { build, data, index, fill: true }));
    expect(filled).toContain('acq-panel-fill');
    expect(filled).toContain('role="progressbar"');
    expect(filled).toContain('acq-progress-fill');
    // Persistence + printed-Playbook distinction is stated once, in the footnote.
    expect(filled).toContain('Per-build checklist · separate from the printed Playbook.');
    expect(filled.match(/printed Playbook/g) ?? []).toHaveLength(1);
    expect(filled.match(/Per-build checklist/g) ?? []).toHaveLength(1);
    expect(filled).not.toContain('Saved on this device');
    expect(filled).toContain('Totals:');
    const inline = renderToStaticMarkup(createElement(AcquisitionPanel, { build, data, index }));
    expect(inline).toContain('class="acq-panel"');
    expect(inline).not.toContain('acq-panel-fill');

    const empty = createEmptyBuild(data.meta.snapshot, 'Empty checklist');
    const emptyHtml = renderToStaticMarkup(createElement(AcquisitionPanel, { build: empty, data, index, fill: true }));
    expect(emptyHtml).toContain('acq-panel acq-empty acq-panel-fill');
    expect(emptyHtml).toContain('Nothing to acquire yet');
    expect(emptyHtml).not.toContain('Playbook');
    expect(emptyHtml).not.toContain('this device');
  });
});
