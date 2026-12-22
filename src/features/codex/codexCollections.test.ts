import { describe, expect, it } from 'vitest';
import materialsJson from '../../../public/data/materials.json';
import scenariosJson from '../../../public/data/scenarios.json';
import metaJson from '../../../public/data/meta.json';
import type { Material, ScenarioDef, ScenarioEnemySpec } from '../../lib/types';
import {
  MATERIAL_ACQUISITION_FILTERS, MATERIAL_ACQUISITION_LABELS, SCENARIO_CATEGORIES,
  SCENARIO_CATEGORY_LABELS, SCENARIO_POLICY_LABELS, compareScenarioSort, materialAcquisition,
  materialSourceTone, scenarioCategoryLabel, scenarioSourceTone, sourceLabelForTone,
  summarizeScenarioEnemy, type MaterialAcquisition, type MaterialSourceFilter,
} from './codexCollections';

const materials = materialsJson as unknown as Material[];
const scenarios = (scenariosJson as unknown as { scenarios: ScenarioDef[] }).scenarios;

describe('Codex Materials helpers', () => {
  it('derives disjoint acquisition buckets that cover all 1,738 materials', () => {
    const counts: Record<MaterialAcquisition, number> = {
      mission: 0, godShop: 0, mastery: 0, treasure: 0, nether: 0, boss: 0, unknown: 0,
    };
    for (const material of materials) counts[materialAcquisition(material)] += 1;
    expect(counts).toEqual({
      mission: 1116, godShop: 205, mastery: 156, treasure: 117, nether: 105, boss: 22, unknown: 17,
    });
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(1738);
    expect(materials).toHaveLength(1738);
    expect(MATERIAL_ACQUISITION_FILTERS).toHaveLength(8);
    for (const key of MATERIAL_ACQUISITION_FILTERS) {
      expect(MATERIAL_ACQUISITION_LABELS[key].length).toBeGreaterThan(0);
    }
  });

  it('classifies sources with the shared Game/Wiki/Game + Wiki/Unknown labels', () => {
    const counts: Record<MaterialSourceFilter, number> = { all: 0, game: 0, wiki: 0, both: 0, unknown: 0 };
    for (const material of materials) {
      const tone = materialSourceTone(material);
      counts[tone] += 1;
      counts.all += 1;
    }
    const coverage = (metaJson.coverage as Record<string, { total: number; bySource: Record<string, number> }>).materials;
    expect(counts).toEqual({
      all: coverage.total,
      game: coverage.bySource.gameOnly,
      wiki: coverage.bySource.wikiOnly,
      both: coverage.bySource.gameAndWiki,
      unknown: coverage.bySource.unknownOnly,
    });
    expect(counts).toEqual({ all: 1738, game: 0, wiki: 1565, both: 156, unknown: 17 });
    expect(sourceLabelForTone('both')).toBe('Game + Wiki');
    expect(sourceLabelForTone('unknown')).toBe('Unknown');
  });

  it('ignores traitSlot mechanics and explicit unknown evidence when deriving tones', () => {
    const synthetic = (acquisition: Material['acquisition']): Material => ({
      id: 'material:x', name: 'X', owners: [], traits: [], acquisition,
    });
    expect(materialSourceTone(synthetic([
      { kind: 'traitSlot', label: 'socket', evidence: 'game-files', confidence: 'verified' },
      { kind: 'unknown', label: 'none', evidence: 'none', confidence: 'unknown' },
    ]))).toBe('unknown');
    expect(materialAcquisition(synthetic([
      { kind: 'mission', label: 'mission', evidence: 'wiki', confidence: 'community' },
      { kind: 'treasure', label: 'chest', evidence: 'wiki', confidence: 'community' },
    ]))).toBe('mission');
    expect(materialAcquisition(synthetic([
      { kind: 'boss', label: 'boss', evidence: 'wiki', confidence: 'community' },
      { kind: 'special', label: 'special', evidence: 'wiki', confidence: 'community' },
    ]))).toBe('boss');
  });
});

describe('Codex Scenarios helpers', () => {
  const scenario = (overrides: Partial<ScenarioDef> & Pick<ScenarioDef, 'id' | 'name'>): ScenarioDef => ({
    category: 'realm',
    description: '',
    confidence: 'derived',
    statsPolicy: 'data-backed',
    objective: 'clear',
    waves: [],
    ...overrides,
  });

  it('keeps the 708 scenario library counts by category and policy', () => {
    const categories: Record<string, number> = {};
    const policies: Record<string, number> = {};
    for (const entry of scenarios) {
      categories[entry.category] = (categories[entry.category] ?? 0) + 1;
      policies[entry.statsPolicy] = (policies[entry.statsPolicy] ?? 0) + 1;
    }
    expect(scenarios).toHaveLength(708);
    expect(SCENARIO_CATEGORIES).toEqual(['realm', 'story', 'nether', 'gate', 'master', 'falsegod']);
    expect(categories).toEqual({ realm: 116, story: 21, nether: 105, gate: 300, master: 156, falsegod: 10 });
    expect(policies).toEqual({ 'data-backed': 272, proxy: 300, 'profile-only': 136 });
    for (const key of SCENARIO_CATEGORIES) {
      expect(SCENARIO_CATEGORY_LABELS[key].length).toBeGreaterThan(0);
      expect(scenarioCategoryLabel(key)).toBe(SCENARIO_CATEGORY_LABELS[key]);
    }
    expect(SCENARIO_POLICY_LABELS['profile-only']).toBe('Profile-only');
  });

  it('derives scenario source tones without inventing a source', () => {
    const counts = { game: 0, wiki: 0, both: 0, unknown: 0 };
    for (const entry of scenarios) counts[scenarioSourceTone(entry)] += 1;
    const coverage = (metaJson.coverage as Record<string, { bySource: Record<string, number> }>).scenarios.bySource;
    expect(counts).toEqual({
      game: coverage.gameOnly, wiki: coverage.wikiOnly, both: coverage.gameAndWiki, unknown: coverage.unknownOnly,
    });
    expect(counts.unknown).toBe(0);
  });

  it('sorts by name, realm depth (missing last) and category order', () => {
    const a = scenario({ id: 'scenario:a', name: 'Alpha', realmDepth: 30, category: 'story' });
    const b = scenario({ id: 'scenario:b', name: 'Beta', realmDepth: 10, category: 'realm' });
    const c = scenario({ id: 'scenario:c', name: 'Gamma', realmDepth: null, category: 'gate' });
    expect([a, b, c].sort((x, y) => compareScenarioSort(x, y, 'name')).map((x) => x.name))
      .toEqual(['Alpha', 'Beta', 'Gamma']);
    expect([a, b, c].sort((x, y) => compareScenarioSort(x, y, 'depth')).map((x) => x.name))
      .toEqual(['Beta', 'Alpha', 'Gamma']);
    expect([a, b, c].sort((x, y) => compareScenarioSort(x, y, 'category')).map((x) => x.name))
      .toEqual(['Beta', 'Alpha', 'Gamma']);
  });

  it('resolves enemy creature and fusion names from ids without guessing', () => {
    const enemy: ScenarioEnemySpec = {
      creatureId: 'creature:ace-luckmantria',
      fusionId: 'creature:club-luckmantria',
      label: 'Boss',
      level: 75,
      isBoss: true,
    };
    const info = summarizeScenarioEnemy(enemy, 0, (id) => (
      id === 'creature:ace-luckmantria' ? 'Ace Luckmantria'
        : id === 'creature:club-luckmantria' ? 'Club Luckmantria' : undefined
    ));
    expect(info.creatureName).toBe('Ace Luckmantria');
    expect(info.fusionName).toBe('Club Luckmantria');
    expect(info.label).toBe('Boss');
    expect(info.level).toBe(75);
    expect(info.isBoss).toBe(true);
    expect(summarizeScenarioEnemy({ creatureId: 'creature:missing' }, 1, () => undefined).creatureName).toBeNull();
  });
});
