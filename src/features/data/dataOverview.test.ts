import { describe, expect, it } from 'vitest';
import { buildTrustSummary, proseTeaser, visibleSnapshotNotes } from './DataOverview';
import metaJson from '../../../public/data/meta.json';
import scenariosJson from '../../../public/data/scenarios.json';
import creaturesJson from '../../../public/data/creatures.json';
import referenceJson from '../../../public/data/reference.json';
import type { AppData } from '../../lib/types';

const data = {
  meta: metaJson,
  scenarios: scenariosJson,
  creatures: creaturesJson,
  reference: referenceJson,
  traits: [],
  materials: [],
  spells: [],
  specs: [],
  perks: [],
  relics: [],
  cards: [],
  artifactMods: [],
  gemProps: [],
} as unknown as AppData;

describe('DataOverview snapshot notes', () => {
  it('filters legacy atlasGuides keys and keeps the remaining ledger notes', () => {
    const notes = visibleSnapshotNotes({
      gameStrings: 'Installed 2.0 strings.',
      sharedBuilds: 'Owner-approved builds only.',
      scenarios: 'Scenario library notes.',
      atlasGuides: 'Atlas builds: curated guides.',
      atlasGuideBuilds: 'Any atlas key is removed.',
    });
    expect(notes.map(([key]) => key)).toEqual(['gameStrings', 'sharedBuilds', 'scenarios']);
  });

  it('tolerates missing snapshot notes', () => {
    expect(visibleSnapshotNotes(undefined)).toEqual([]);
    expect(visibleSnapshotNotes(null)).toEqual([]);
  });

  it('teases long gap/note prose down to one compact line without losing facts when expanded', () => {
    const long = 'Creature data comes from the Siralim Wiki creature infoboxes and the installed 2.0 game strings: all 1362 creatures are covered by the snapshot.';
    const teaser = proseTeaser(long, 64);
    expect(teaser.length).toBeLessThanOrEqual(65);
    expect(teaser.endsWith('…')).toBe(true);
    expect(proseTeaser('Short note.', 64)).toBe('Short note.');
    expect(proseTeaser('', 64)).toBe('');
    expect(proseTeaser(null, 64)).toBe('');
  });
});

describe('DataOverview trust summary', () => {
  it('derives headline counts from meta, scenarios and creatures rather than constants', () => {
    const summary = buildTrustSummary(data);
    const scenarioList = scenariosJson.scenarios;
    const profileOnly = scenarioList.filter((entry) => entry.statsPolicy === 'profile-only').length;
    const simulatable = scenarioList.filter((entry) => entry.statsPolicy !== 'profile-only').length;
    const coverageTotal = Object.values(metaJson.coverage).reduce((sum, entry) => sum + entry.total, 0);

    expect(summary.totalRecords).toBe(coverageTotal);
    expect(summary.scenarioCount).toBe(scenarioList.length);
    expect(summary.profileOnly).toBe(profileOnly);
    expect(summary.simulatable).toBe(simulatable);
    expect(summary.simulatable + summary.profileOnly).toBe(summary.scenarioCount);
    expect(summary.creatureCount).toBe(creaturesJson.length);
    expect(summary.referenceTotal).toBe(354);
    expect(summary.referenceCodex).toBe(324);
    expect(summary.referenceRealms).toBe(30);
    expect(summary.referenceTotal).toBe(summary.referenceCodex + summary.referenceRealms);
  });

  it('recomputes simulatable/profile-only counts when the scenario shard changes', () => {
    const changed = {
      ...data,
      meta: {
        ...metaJson,
        coverage: {
          ...metaJson.coverage,
          scenarios: {
            total: 4,
            sourced: 4,
            unknownOnly: 0,
            bySource: { gameOnly: 0, wikiOnly: 4, gameAndWiki: 0, unknownOnly: 0 },
            readiness: { dataBacked: 99, proxy: 99, profileOnly: 99 },
          },
        },
      },
      scenarios: {
        meta: scenariosJson.meta,
        scenarios: [
          { id: 's1', statsPolicy: 'data-backed', waves: [{ enemies: [{}] }] },
          { id: 's2', statsPolicy: 'proxy', waves: [{ enemies: [{}] }] },
          { id: 's3', statsPolicy: 'mixed', waves: [{ enemies: [{}] }] },
          { id: 's4', statsPolicy: 'profile-only', waves: [] },
        ],
      },
    } as unknown as AppData;
    const summary = buildTrustSummary(changed);
    expect(summary.scenarioCount).toBe(4);
    expect(summary.dataBacked).toBe(1);
    expect(summary.proxy).toBe(1);
    expect(summary.mixed).toBe(1);
    expect(summary.profileOnly).toBe(1);
    expect(summary.simulatable).toBe(3);
    expect(summary.totalRecords).toBe(
      Object.values(metaJson.coverage).reduce((sum, entry) => sum + entry.total, 0)
        - metaJson.coverage.scenarios.total + 4,
    );
  });
});
