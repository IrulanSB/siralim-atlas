import { describe, expect, it } from 'vitest';
import { FIXTURE, gem, newBuild, testEnv } from './advisor/testFixtures';
import { buildAcquisitionTasks, summarizeAcquisitionScopes } from './acquisition';
import { acquisitionProgressForBox, acquisitionScopesForBuild, buildAcquisitionTasksForBuild } from './acquisitionSelectors';

describe('acquisition selector caching', () => {
  it('reuses the task list across display-only edits and acquisition ticks, and recomputes on content edits', () => {
    const { data, index } = testEnv();
    const build = newBuild('Acq Cache');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems[0] = gem({ spellId: FIXTURE.healing, tier: 5 });
    build.party[1].creatureId = FIXTURE.diamondParagon;
    build.specializationId = 'spec:evoker';

    const tasks = buildAcquisitionTasksForBuild(build, data, index);
    expect(tasks).toEqual(buildAcquisitionTasks(build, data, index));
    expect(tasks.length).toBeGreaterThan(0);

    const renamed: typeof build = { ...build, name: 'Renamed', updatedAt: '2099-01-01T00:00:00.000Z' };
    expect(buildAcquisitionTasksForBuild(renamed, data, index)).toBe(tasks);

    const ticked: typeof build = { ...build, acquisitionDone: [tasks[0]!.id] };
    expect(buildAcquisitionTasksForBuild(ticked, data, index)).toBe(tasks);
    expect(acquisitionScopesForBuild(ticked, data, index)).toEqual(summarizeAcquisitionScopes(tasks, ticked.acquisitionDone));
    expect(acquisitionProgressForBox(ticked, data, index, 'relics')).toEqual(
      acquisitionScopesForBuild(ticked, data, index)['relics'] ?? null,
    );

    const edited: typeof build = {
      ...build,
      party: build.party.map((slot, i) => (i === 0 ? { ...slot, creatureId: FIXTURE.abominationBrute } : slot)),
    };
    expect(buildAcquisitionTasksForBuild(edited, data, index)).not.toBe(tasks);
  });
});
