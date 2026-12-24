import { describe, expect, it } from 'vitest';
import materialsJson from '../../../public/data/materials.json';
import scenariosJson from '../../../public/data/scenarios.json';
import metaJson from '../../../public/data/meta.json';
import type { Material, ScenarioDef, ScenarioEnemySpec } from '../../lib/types';
import {
  MATERIAL_ACQUISITION_FILTERS, MATERIAL_ACQUISITION_LABELS, SCENARIO_CATEGORIES,
  SCENARIO_CATEGORY_LABELS, SCENARIO_POLICY_LABELS, compareScenarioSort, isScenarioSimulatable,
  matchesSourceToneFilter, materialAcquisition, materialSourceTone, pickSimulateBuildId,
  scenarioCategoryLabel, scenarioSourceTone, simulateScenarioHref, sourceLabelForTone,
  summarizeScenarioEnemies, summarizeScenarioEnemy, type MaterialAcquisition, type MaterialSourceFilter,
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

  it('derives scenario library counts by category and policy from the shard and metadata', () => {
    const metaCoverage = (metaJson.coverage as Record<string, {
      total: number;
      readiness?: Record<string, number>;
    }>).scenarios;
    const categories: Record<string, number> = {};
    const policies: Record<string, number> = {};
    for (const entry of scenarios) {
      categories[entry.category] = (categories[entry.category] ?? 0) + 1;
      policies[entry.statsPolicy] = (policies[entry.statsPolicy] ?? 0) + 1;
    }
    expect(scenarios).toHaveLength(metaCoverage.total);
    expect(metaJson.counts.scenarios).toBe(metaCoverage.total);
    expect(SCENARIO_CATEGORIES).toEqual(['realm', 'story', 'nether', 'gate', 'master', 'falsegod']);
    expect(Object.keys(categories).sort()).toEqual([...SCENARIO_CATEGORIES].sort());
    expect(Object.values(categories).reduce((a, b) => a + b, 0)).toBe(metaCoverage.total);
    expect(Object.values(policies).reduce((a, b) => a + b, 0)).toBe(metaCoverage.total);
    expect(categories.gate).toBe(300);
    expect(categories.falsegod).toBeGreaterThan(0);
    const profileOnly = policies['profile-only'] ?? 0;
    if (metaCoverage.readiness?.profileOnly != null) {
      expect(profileOnly).toBe(metaCoverage.readiness.profileOnly);
    }
    expect(policies['data-backed'] ?? 0).toBeGreaterThan(0);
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
    expect([a, b, c].sort((x, y) => compareScenarioSort(x, y, 'name-desc')).map((x) => x.name))
      .toEqual(['Gamma', 'Beta', 'Alpha']);
    expect([a, b, c].sort((x, y) => compareScenarioSort(x, y, 'depth')).map((x) => x.name))
      .toEqual(['Beta', 'Alpha', 'Gamma']);
    // Missing depth sorts last in both directions.
    expect([a, b, c].sort((x, y) => compareScenarioSort(x, y, 'depth-desc')).map((x) => x.name))
      .toEqual(['Alpha', 'Beta', 'Gamma']);
    expect([a, b, c].sort((x, y) => compareScenarioSort(x, y, 'category')).map((x) => x.name))
      .toEqual(['Beta', 'Alpha', 'Gamma']);
    expect([a, b, c].sort((x, y) => compareScenarioSort(x, y, 'category-desc')).map((x) => x.name))
      .toEqual(['Gamma', 'Alpha', 'Beta']);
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

  it('summarizes scenario waves for compact rows and decides simulate eligibility', () => {
    const names: Record<string, string> = {
      'creature:ace': 'Ace Luckmantria',
      'creature:club': 'Club Luckmantria',
    };
    const entry = scenario({
      id: 'scenario:test',
      name: 'Test scenario',
      waves: [
        { enemies: [{ creatureId: 'creature:ace', label: 'Boss', isBoss: true }, { creatureId: 'creature:club' }] },
        { enemies: [{ creatureId: 'creature:ace', fusionId: 'creature:club', proxyStats: { health: 10, attack: 10, intelligence: 10, defense: 10, speed: 10 } }] },
      ],
    });
    const summary = summarizeScenarioEnemies(entry, (id) => names[id], 2);
    expect(summary.enemyCount).toBe(3);
    expect(summary.waveCount).toBe(2);
    expect(summary.firstWaveCount).toBe(2);
    expect(summary.hasBoss).toBe(true);
    expect(summary.hasProxy).toBe(true);
    expect(summary.names).toEqual(['Ace Luckmantria', 'Club Luckmantria']);
    expect(summarizeScenarioEnemies(scenario({ id: 'scenario:empty', name: 'Empty', waves: [] }), () => undefined)).toEqual({
      enemyCount: 0, waveCount: 0, firstWaveCount: 0, names: [], hasBoss: false, hasProxy: false,
    });

    expect(isScenarioSimulatable({ statsPolicy: 'data-backed', waves: entry.waves })).toBe(true);
    expect(isScenarioSimulatable({ statsPolicy: 'proxy', waves: entry.waves })).toBe(true);
    expect(isScenarioSimulatable({ statsPolicy: 'profile-only', waves: entry.waves })).toBe(false);
    expect(isScenarioSimulatable({ statsPolicy: 'data-backed', waves: [] })).toBe(false);
  });

  it('builds Numbers handoff links and picks the most recently updated build', () => {
    expect(simulateScenarioHref(null, 'scenario:x')).toBeNull();
    expect(simulateScenarioHref('', 'scenario:x')).toBeNull();
    expect(simulateScenarioHref('build-1', 'scenario:gate:4080:d1')).toBe(
      '/build/build-1/numbers?scenario=library&scenarioId=scenario%3Agate%3A4080%3Ad1',
    );
    expect(pickSimulateBuildId([])).toBeNull();
    expect(pickSimulateBuildId([
      { id: 'older', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'newer', updatedAt: '2026-06-01T00:00:00.000Z' },
      { id: 'bad-date', updatedAt: 'not a date' },
    ])).toBe('newer');
    expect(pickSimulateBuildId([
      { id: 'first', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'tie', updatedAt: '2026-01-01T00:00:00.000Z' },
    ])).toBe('tie');
    expect(matchesSourceToneFilter('wiki', 'all')).toBe(true);
    expect(matchesSourceToneFilter('wiki', 'wiki')).toBe(true);
    expect(matchesSourceToneFilter('wiki', 'game')).toBe(false);
  });
});
