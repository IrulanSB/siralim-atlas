import { describe, expect, it } from 'vitest';
import { FIXTURE, gem, newBuild, testEnv } from './testFixtures';
import { buildAdvisorReport } from './rules';
import { buildTeamProfile } from './profile';
import {
  advisorProfileNeedsArchetypeReadiness, collectAdvisorBuildJobs, collectArchetypeReadinessJobs,
} from './warmup';

describe('advisor warmup jobs', () => {
  it('warms build analyzers without changing report output and produces unique job keys', () => {
    const { data, index } = testEnv();
    const build = newBuild('Warmup');
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems = [
      gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [FIXTURE.swapLife, null, null] }),
      gem({ spellId: FIXTURE.healing, tier: 10 }),
      gem({ spellId: FIXTURE.divineAegis, tier: 15 }),
    ];
    build.party[1].creatureId = FIXTURE.abominationBrute;
    build.party[1].fusionId = FIXTURE.asuraBlooddrinker;
    const relic = data.relics[0]!;
    build.relics = [{ id: 'rp1', relicId: relic.id, bearer: 0, rank: 5 }];
    const card = data.cards[0]!;
    build.cardTargets = { [card.id]: 2 };

    const reportBefore = buildAdvisorReport(build, data, index);
    const jobs = collectAdvisorBuildJobs(build, data, index);
    expect(jobs.length).toBeGreaterThan(0);
    expect(new Set(jobs.map((j) => j.key)).size).toBe(jobs.length);
    for (const job of jobs) job.run();
    const reportAfter = buildAdvisorReport(build, data, index);
    expect(reportAfter.items.map((i) => i.id)).toEqual(reportBefore.items.map((i) => i.id));
    expect(reportAfter.counts).toEqual(reportBefore.counts);
  });

  it('collects creature trait jobs for archetype readiness and mirrors the archetype condition', () => {
    const { data, index } = testEnv();
    const jobs = collectArchetypeReadinessJobs(data, index);
    expect(jobs.length).toBeGreaterThan(500);
    expect(new Set(jobs.map((j) => j.key)).size).toBe(jobs.length);
    for (const job of jobs.slice(0, 5)) job.run();

    const emptyProfile = buildTeamProfile(newBuild('Empty'), data, index);
    expect(advisorProfileNeedsArchetypeReadiness(emptyProfile)).toBe(false);
  });
});
