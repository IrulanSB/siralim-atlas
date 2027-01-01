import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { validateBuild } from '../build';
import type { EffectIR } from '../sim/ir';
import type { OptimizerBenchmarkMetrics, OptimizerBenchmarkResult, OptimizerCandidateResultV2 } from '../sim/optimizerTypes';
import type { SimOptions, SimResult } from '../sim/types';
import { applyAdviceFix } from './fixes';
import { adviceCoverage, adviceFactChips, adviceMetrics, advicePrimaryAction, parseFacts } from './insights';
import { benchmarkNameForSimOptions, formatSimSettings, measuredAdvice, measuredAdviceFromOptimize, measuredAdviceIsStale, simOptionsKey } from './measured';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, adviceScopeCounts, advisorDismissedKey, clearDismissedAdvice,
  dismissAdviceHash, filterAdviceItems, loadAdvisorPrefs, loadDismissedAdvice, pruneDismissedAdvice, saveAdvisorPrefs,
  saveDismissedAdvice, undismissAdviceHash,
} from './prefs';
import type { AdvisorStorage } from './prefs';
import { buildTeamProfile, buildFingerprint } from './profile';
import {
  compareSpellRecommendations, recommendationsForPicker, recommendAnointments, recommendCards, recommendGemProps,
  recommendGuilds, recommendRelics, recommendSpells, recommendTraits,
} from './recommend';
import type { SpellRecommendation } from './recommend';
import { roleTagsForModel, roleTagsForSpell, roleTagsForTrait, roleTagsForText, rolesBySource, ROLE_IDS, ROLE_LABELS, ROLE_GROUPS, roleLabel } from './roles';
import { ADVISOR_LOW_COVERAGE_PCT, buildAdvisorReport, buildStaticAdvice } from './rules';
import { FIXTURE, creatureId, gem, newBuild, spellId, testEnv, traitId } from './testFixtures';
import {
  adviceRowMetric, adviceTemplate, briefAdviceReason, buildAdvisorTriage, collectTriageItemIds,
  ADVICE_CARD_SUMMARY_MAX,
} from './triage';
import type { AdviceItem } from './types';
import { countAdviceItems } from './util';
import { advisorProfileNeedsArchetypeReadiness, collectAdvisorBuildJobs, collectArchetypeReadinessJobs } from './warmup';
import { AdvisorPanelView, type UseAdvisorReportResult } from '../../features/workbench/AdvisorPanel';

function baseThreeCreatureBuild() {
  const b = newBuild('Rules fixture');
  b.specializationId = 'spec:evoker';
  b.party[0].creatureId = FIXTURE.aegisAngel;
  b.party[1].creatureId = FIXTURE.abominationBrute;
  b.party[2].creatureId = FIXTURE.asuraBlooddrinker;
  return b;
}
const OPTIONS: SimOptions = {
  level: 100, horizon: 5, scenario: 'dummy', gearMode: 'benchmark',
  baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
  dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
};

describe('static Advisor rules', () => {
  it('emits onboarding/role gaps appropriately and does not flag legal configured slots', () => {
    const { data, index } = testEnv();
    const empty = buildStaticAdvice(newBuild('Empty'), data, index);
    expect(empty.map((i) => i.id)).toEqual(['fix:onboarding:empty']);
    expect(empty[0]).toMatchObject({ category: 'fix', priority: 'medium', confidence: 'rules', tier: 2 });
    expect(empty.every((i) => !i.id.startsWith('improve:role-gap') && !i.id.startsWith('verify:low-coverage'))).toBe(true);

    const partial = newBuild('Partial');
    partial.party[0].creatureId = FIXTURE.aegisAngel;
    const partialItems = buildStaticAdvice(partial, data, index);
    expect(partialItems.map((i) => i.id)).toContain('fix:onboarding:partial');
    expect(partialItems.some((i) => i.id.startsWith('improve:role-gap') || i.id.startsWith('fix:artifact-unlock'))).toBe(false);

    const build = baseThreeCreatureBuild();
    const profile = buildTeamProfile(build, data, index);
    const items = buildStaticAdvice(build, data, index, { profile });
    for (const group of ['damage', 'defense', 'healing', 'control', 'support'] as const) {
      const hit = items.find((i) => i.id === `improve:role-gap:${group}`);
      if (profile.roleGroups[group].present) expect(hit, group).toBeUndefined();
      else expect(hit, group).toMatchObject({ category: 'improve', confidence: 'heuristic' });
    }
    if (profile.hasCritPayoff && !profile.hasCritEnabler) expect(items.some((i) => i.id === 'improve:crit-payoff')).toBe(true);

    const legal = newBuild('Legal');
    legal.party[0].creatureId = FIXTURE.aegisAngel;
    legal.party[0].gems[0] = gem({ spellId: FIXTURE.healing, tier: 5, propertyIds: [FIXTURE.swapLife, null, null] });
    legal.party[0].artifact = { ...legal.party[0].artifact, typeId: 'shield', tier: 3 };
    expect(validateBuild(legal, data, index).filter((i) => i.id.startsWith('slot-1-gem') || i.id.startsWith('slot-1-artifact'))).toEqual([]);
    const legalItems = buildStaticAdvice(legal, data, index, { profile: buildTeamProfile(legal, data, index) });
    expect(legalItems.some((i) => i.id.startsWith('fix:gem-') || i.id.startsWith('fix:artifact-'))).toBe(false);
  });

  it('flags artifact/gem issues with safe fixes and verifies animatus/anointments/milestones', () => {
    const { data, index } = testEnv();
    const artifactBuild = newBuild('Artifact lock');
    artifactBuild.party[0].creatureId = FIXTURE.aegisAngel;
    artifactBuild.party[0].artifact = { typeId: 'shield', tier: 1, extraUpgrade: false, statSlots: [FIXTURE.healthMod, null, null], trickSlots: [null, null], spellSlotId: null };
    const artItems = buildStaticAdvice(artifactBuild, data, index);
    const artHit = artItems.find((i) => i.id === 'fix:artifact-unlock:0')!;
    expect(artHit).toMatchObject({ priority: 'high', confidence: 'rules' });
    expect(artHit.evidence.costs?.[0]?.currency).toBe('Brimstone');
    const artApply = artHit.actions.find((a) => a.kind === 'apply-fix')!;
    const before = structuredClone(artifactBuild);
    if (artApply.kind === 'apply-fix') {
      const fixed = applyAdviceFix(artifactBuild, data, artApply.fix);
      expect(artifactBuild).toEqual(before);
      expect(fixed.changed).toBe(true);
      expect(fixed.build.party[0].artifact.tier).toBe(3);
      expect(validateBuild(fixed.build, data, index).some((i) => i.id === 'slot-1-stat-locked-0')).toBe(false);
      expect(applyAdviceFix(fixed.build, data, artApply.fix)).toMatchObject({ changed: false, build: fixed.build });
    }

    const gemBuild = newBuild('Gem issues');
    gemBuild.party[0].creatureId = FIXTURE.aegisAngel;
    gemBuild.party[0].gems = [
      gem({ spellId: FIXTURE.fireball, tier: 1, propertyIds: [data.gemProps[0].id, data.gemProps[0].id, data.gemProps[1].id] }),
      gem({ spellId: FIXTURE.fireball, tier: 1, propertyIds: [null, null, null] }),
      gem({ spellId: null, tier: 1, propertyIds: [data.gemProps[2].id, null, null] }),
    ];
    const items = buildStaticAdvice(gemBuild, data, index);
    const tierFix = items.find((i) => i.id === 'fix:gem-tier:0:0')!;
    expect(tierFix).toMatchObject({ priority: 'high' });
    expect(tierFix.actions.some((a) => a.kind === 'apply-fix' && a.fix.type === 'set-gem-tier-for-props')).toBe(true);
    expect(items.some((i) => i.id === 'fix:gem-prop-dupe:0:0')).toBe(true);
    const offClass = items.find((i) => i.id === 'fix:gem-class:0:0')!;
    expect(offClass.priority).toBe('medium');
    expect(offClass.actions.filter((a) => a.kind === 'picker').length).toBeGreaterThanOrEqual(2);
    expect(offClass.actions.some((a) => a.kind === 'picker' && a.picker.kind === 'gemProp' && a.picker.suggestedPropId === FIXTURE.swapLife)).toBe(true);
    expect(offClass.actions.some((a) => a.kind === 'apply-fix' && a.fix.type === 'set-gem-tier-for-props')).toBe(false);
    const dupSpell = items.find((i) => i.id === 'fix:gem-duplicate:0')!;
    expect(items.some((i) => i.id === 'fix:gem-nospell:0:2')).toBe(true);
    const tierAction = tierFix.actions.find((a) => a.kind === 'apply-fix')!;
    if (tierAction.kind === 'apply-fix') expect(applyAdviceFix(gemBuild, data, tierAction.fix).build.party[0].gems[0].tier).toBe(15);
    const dedupeAction = dupSpell.actions.find((a) => a.kind === 'apply-fix')!;
    if (dedupeAction.kind === 'apply-fix') {
      const fixed = applyAdviceFix(gemBuild, data, dedupeAction.fix);
      expect(fixed.build.party[0].gems[1].spellId).toBeNull();
      expect(validateBuild(fixed.build, data, index).some((i) => i.id === 'slot-1-gem-duplicate-1')).toBe(false);
    }
    const offClassSuggestion = newBuild('Off class');
    offClassSuggestion.party[0].creatureId = FIXTURE.aegisAngel;
    offClassSuggestion.party[0].gems[0] = gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] });
    const suggestion = buildStaticAdvice(offClassSuggestion, data, index).find((i) => i.id === 'fix:gem-class:0:0')!;
    expect(suggestion.actions.every((a) => a.kind !== 'apply-fix')).toBe(true);

    const conflict = newBuild('Conflicts');
    conflict.party[0].creatureId = FIXTURE.aegisAngel;
    conflict.party[1].creatureId = FIXTURE.diamondParagon;
    const stackTrait = traitId('Master of Abominations');
    conflict.party[0].artifactTraitId = stackTrait;
    conflict.party[1].artifactTraitId = stackTrait;
    const eligible = data.perks.filter((p) => p.anointmentEligible).map((p) => p.id);
    conflict.anointments = [eligible[0], eligible[0], ...eligible.slice(1, 8)];
    const conflictItems = buildStaticAdvice(conflict, data, index);
    const stack = conflictItems.find((i) => i.id === `fix:nostack:${stackTrait}`)!;
    expect(stack.scope).toBe('team');
    expect(stack.actions.some((a) => a.kind === 'navigate' && a.slotIndex === 0)).toBe(true);
    expect(stack.actions.some((a) => a.kind === 'navigate' && a.slotIndex === 1)).toBe(true);
    const anoint = conflictItems.find((i) => i.id === 'fix:anointments')!;
    expect(anoint.priority).toBe('high');
    const anointApply = anoint.actions.find((a) => a.kind === 'apply-fix')!;
    if (anointApply.kind === 'apply-fix') {
      const fixed = applyAdviceFix(conflict, data, anointApply.fix);
      expect(fixed.changed).toBe(true);
      expect(fixed.build.anointments).toEqual(eligible.slice(0, 5));
    }

    const milestone = newBuild('Milestones');
    milestone.party[0].creatureId = FIXTURE.aegisAngel;
    milestone.party[0].artifact = { ...milestone.party[0].artifact, typeId: 'shield', tier: 1 };
    milestone.party[0].gems[0] = gem({ spellId: FIXTURE.healing, tier: 1, propertyIds: [null, null, null] });
    milestone.relics = [{ id: 'relic_plan_1', relicId: data.relics[0].id, bearer: 0, rank: 1 }];
    const milestoneItems = buildStaticAdvice(milestone, data, index, { profile: buildTeamProfile(milestone, data, index) });
    expect(milestoneItems.find((i) => i.id === 'improve:artifact-milestone:0')?.evidence.costs?.[0]?.currency).toBe('Brimstone');
    expect(milestoneItems.find((i) => i.id === 'improve:gem-milestone:0')?.actions.some((a) => a.kind === 'apply-fix' && a.fix.type === 'raise-gem-milestone')).toBe(true);
    const relicItem = milestoneItems.find((i) => i.id === 'improve:relic-milestone:relic_plan_1')!;
    expect(relicItem.evidence.costs?.[0]?.currency).toBe('Piety');
    const relicAction = relicItem.actions.find((a) => a.kind === 'apply-fix')!;
    if (relicAction.kind === 'apply-fix') {
      expect(relicAction.fix).toEqual({ type: 'set-relic-rank', planId: 'relic_plan_1', rank: 10 });
      expect(applyAdviceFix(milestone, data, relicAction.fix).build.relics[0].rank).toBe(10);
    }
  });

  it('flags disabled Animatus perks, emits Verify items and merges measured advice into reports', () => {
    const { data, index } = testEnv();
    const molecular = 'perk:animator:molecular-betrayal';
    const animatus = creatureId('Animatus');
    const animator = newBuild('Animator positional conflict');
    animator.specializationId = 'spec:animator';
    animator.party[0].creatureId = FIXTURE.aegisAngel;
    animator.party[1].creatureId = FIXTURE.diamondParagon;
    animator.party[2].creatureId = animatus;
    animator.perkRanks[molecular] = 1;
    const profile = buildTeamProfile(animator, data, index);
    expect(profile.inertPicks.some((p) => p.id === `team:perk:${molecular}`)).toBe(true);
    const hit = buildStaticAdvice(animator, data, index, { profile }).find((i) => i.id === `fix:animator-slot-conflict-${molecular}`)!;
    expect(hit).toMatchObject({ category: 'fix' });
    expect(hit.reason).toContain('Slot 3');
    expect(hit.reason).toContain('Molecular Betrayal');
    expect(hit.actions.every((a) => a.kind === 'navigate')).toBe(true);
    expect(hit.actions.some((a) => a.kind === 'navigate' && a.target === 'slot' && a.slotIndex === 2)).toBe(true);
    const anointed = newBuild('Animator positional anointment');
    anointed.party[2].creatureId = animatus;
    anointed.anointments = [molecular];
    const anointedProfile = buildTeamProfile(anointed, data, index);
    expect(anointedProfile.inertPicks.some((p) => p.id === `team:anointment:${molecular}`)).toBe(true);
    expect(buildStaticAdvice(anointed, data, index, { profile: anointedProfile }).some((i) => i.id === `fix:animator-slot-conflict-${molecular}`)).toBe(true);

    const verify = newBuild('Verify');
    verify.party[0].creatureId = FIXTURE.aegisAngel;
    verify.party[0].gems = [
      gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.lycanthropy, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.divineAegis, tier: 5, propertyIds: [null, null, null] }),
    ];
    verify.party[0].nether = { ...verify.party[0].nether, enabled: true, spellIds: [FIXTURE.resurrection, null, null] };
    verify.guildTargets = { life: 20 };
    const verifyProfile = buildTeamProfile(verify, data, index);
    const items = buildStaticAdvice(verify, data, index, { profile: verifyProfile, simOptions: OPTIONS });
    const unmodeled = items.find((i) => i.id === `verify:unmodeled:${verifyProfile.unmodeledPicks[0].id}`)!;
    expect(unmodeled).toMatchObject({ category: 'verify', confidence: 'modeled' });
    expect(unmodeled.evidence.coverage).toBeDefined();
    const approx = items.find((i) => i.id === `verify:approx:${verifyProfile.approxPicks[0].id}`)!;
    expect(approx.evidence.assumptionIds?.length).toBeGreaterThan(0);
    expect(items.find((i) => i.id.startsWith('verify:inert:'))).toBeDefined();
    expect(items.find((i) => i.id === 'verify:guild-baseline-off')?.confidence).toBe('rules');
    if (verifyProfile.coverage.modeledPct < ADVISOR_LOW_COVERAGE_PCT) expect(items.some((i) => i.id === 'verify:low-coverage')).toBe(true);
    expect(buildStaticAdvice(verify, data, index, { profile: verifyProfile }).find((i) => i.id === 'verify:guild-baseline-off')?.confidence).toBe('heuristic');

    const build = baseThreeCreatureBuild();
    const threeProfile = buildTeamProfile(build, data, index);
    const sim = {
      options: OPTIONS,
      expected: {
        rng: 'expected', totalDamage: 1000, damagePerTurn: [200, 200, 200, 200, 200],
        perTurn: [{ turn: 1, damage: 200, damageTaken: 300, enemyHpRemainingPct: 80, teamHpRemainingPct: 40 }],
        ttkTurns: null, targetHp: 2000, enemyHpRemainingPct: 40, damageTaken: 1500, healingDone: 0,
        teamHpRemainingPct: 40, deaths: 1, firstActor: 'Aegis Angel', allyOrder: ['Aegis Angel'],
        breakdown: [{ source: 'Fireball', kind: 'spell', amount: 900, pct: 90 }], log: [], combatants: [], statusApplications: 0,
      },
      best: { totalDamage: 1400 }, worst: { totalDamage: 200 }, bounds: { low: 200, high: 1400 },
      coverage: { total: 1, modeled: 1, pct: 100, entries: [], ignored: [] }, assumptions: [],
    } as unknown as SimResult;
    const report = buildAdvisorReport(build, data, index, { simResult: sim, simOptions: OPTIONS, profile: threeProfile });
    expect(report).toMatchObject({ profile: threeProfile });
    expect(report.staticItems.length).toBeGreaterThan(0);
    expect(report.measuredItems.length).toBeGreaterThan(0);
    expect(report.items.some((i) => i.confidence === 'measured')).toBe(true);
    expect(report.items.some((i) => i.id === 'measured:clear-failure')).toBe(false);
    expect(report.items.some((i) => i.id === 'measured:low-survivability')).toBe(true);
    expect(report.items.some((i) => i.id === 'measured:damage-concentration')).toBe(true);
    expect(report.counts.total).toBe(report.items.length);
    const cats = report.items.map((i) => i.category);
    expect(cats.indexOf('fix')).toBe(0);
    expect(cats.lastIndexOf('fix')).toBeLessThanOrEqual(cats.indexOf('improve'));
    expect(cats.lastIndexOf('improve')).toBeLessThanOrEqual(cats.indexOf('verify'));
  });
});

describe('Advisor insights, preferences and dismissals', () => {
  const item = (overrides: Partial<AdviceItem> = {}): AdviceItem => ({
    id: 'measured:low-survivability', category: 'improve', priority: 'high', tier: 1, scope: 'team',
    title: 'Low survivability', reason: 'The party finished with 35% team HP.', confidence: 'measured',
    evidence: {
      facts: ['teamHpRemainingPct=35%', 'deaths=1', 'damageTaken=1,500', 'unsupported=abc'],
      coverage: { exact: 2, approx: 1, unmodeled: 1, total: 4, modeledPct: 75, exactPct: 50, tier: 'exact' },
    },
    actions: [
      { id: 'go:numbers', label: 'Open Numbers', kind: 'navigate', target: 'numbers' },
      { id: 'go:team', label: 'Review party', kind: 'navigate', target: 'team', anchor: 'overview', primary: true },
    ],
    evidenceHash: 'hash', ...overrides,
  });

  it('parses fact chips/coverage and adds Realm Instability context only when active', () => {
    const facts = parseFacts(item().evidence.facts);
    expect(facts.get('teamHpRemainingPct')).toBe('35%');
    expect(facts.get('unsupported')).toBe('abc');
    expect(adviceMetrics(item())).toMatchObject([{ key: 'teamHpRemainingPct', label: 'Team HP left', value: '35%', pct: 35, tone: 'bad' }]);
    const chips = adviceFactChips(item());
    expect(chips.map((c) => c.key)).toEqual(['deaths', 'damageTaken']);
    expect(chips[0].tone).toBe('bad');
    expect(adviceCoverage(item())).toEqual({ exactPct: 50, approxPct: 25, unmodeledPct: 25 });
    expect(advicePrimaryAction(item())?.id).toBe('go:team');
    expect(adviceMetrics(item({ evidence: {} }))).toEqual([]);

    const { data, index } = testEnv();
    const build = newBuild('Instability context');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    expect(buildStaticAdvice(build, data, index, { simOptions: { ...OPTIONS, instability: 0 } }).some((i) => i.id === 'verify:instability:0')).toBe(false);
    const item3 = buildStaticAdvice(build, data, index, { simOptions: { ...OPTIONS, instability: 3 } }).find((i) => i.id === 'verify:instability:3')!;
    expect(item3).toMatchObject({ category: 'verify', confidence: 'modeled' });
    expect(item3.evidence.facts?.some((f) => f.startsWith('fusionChancePct='))).toBe(true);
    expect(item3.reason).toContain('Realm Instability 3');
  });

});

describe('Advisor roles, vocabulary and provenance', () => {

  it('distinguishes exact/approx clauses, doNothing utility, text fallback and status dependencies', () => {
    const ir: EffectIR = {
      sourceKind: 'spell', sourceId: 'test:mixed', name: 'Mixed',
      clauses: [
        {
          id: 'c0', text: 'Deal a moderate amount of damage to the target.', trigger: 'activated', conditions: [],
          target: { kind: 'primaryTarget' },
          actions: [{ type: 'dealDamage', damageKind: 'spell', amount: { scaling: 'stat', stat: 'intelligence', value: 1 } }],
          tier: 'exact', assumptionIds: [], tags: [],
        },
        {
          id: 'c1', text: 'The target recovers a moderate amount of health.', trigger: 'activated', conditions: [],
          target: { kind: 'primaryTarget' }, actions: [{ type: 'heal', amount: { scaling: 'flat', value: 25 } }],
          tier: 'approx', assumptionIds: ['parser.unstated_magnitude'], tags: [],
        },
      ],
      tags: [],
    };
    const facts = roleTagsForModel({ ir }, { text: 'Deal damage. Heal target.' });
    expect(facts.roles.damage).toContain('ir-exact');
    expect(facts.roles.heal).toContain('ir-approx');
    expect(facts.roles.heal).not.toContain('ir-exact');
    expect(facts.coverage).toMatchObject({ exact: 1, approx: 1, tier: 'approx' });
    const noopIr: EffectIR = {
      sourceKind: 'trait', sourceId: 'test:noop', name: 'Noop',
      clauses: [{
        id: 'c0', text: 'Does nothing.', trigger: 'passive', conditions: [], target: { kind: 'self' },
        actions: [{ type: 'doNothing', reason: 'utility/no-op', utility: 'flavor' }], tier: 'exact', assumptionIds: [], tags: [],
      }],
      tags: [],
    };
    const noop = roleTagsForModel({ ir: noopIr }, { text: 'Does nothing.', tags: { verbs: ['deal_damage'], triggers: ['passive'] } });
    expect(noop.utility).toBe(true);
    expect(noop.utilityReasons.length).toBeGreaterThan(0);
    expect(noop.roleList).toEqual([]);
    expect(noop.coverage).toMatchObject({ tier: 'unmodeled', unmodeled: 1, exact: 0 });
    const fallback = roleTagsForModel({}, { text: 'This creature deals damage and heals allies whenever it attacks.' });
    expect(fallback.roleList).toEqual(expect.arrayContaining(['damage', 'heal']));
    for (const role of fallback.roleList) expect(fallback.roles[role]).toContain('text-fallback');
    expect(fallback.coverage).toMatchObject({ total: 0, tier: 'unmodeled' });
    const direct = roleTagsForText('Custom', 'Deals damage to the target.');
    expect(direct.roleList).toContain('damage');
    expect(direct.roles.damage).toContain('text-fallback');
    const statusFacts = roleTagsForModel({}, {
      text: 'Your creatures deal damage. If all allies are Efreets, enemies are Frozen.',
      tags: {
        triggers: ['passive'], verbs: ['deal_damage', 'apply_status'], targets: ['enemies'],
        statusInteractions: ['Frozen|inflicts'], conditions: ['team_composition'],
      },
    });
    expect(statusFacts.roleList).toEqual(expect.arrayContaining(['damage', 'debuff', 'control', 'hard-control']));
    expect(statusFacts.roles['hard-control']).toContain('data-tag');
    expect(statusFacts.dependencies.some((d) => d.kind === 'race' && /Efreet/i.test(d.value ?? ''))).toBe(true);
  });
});

describe('spell recommendations and picker helpers', () => {
  const mockRec = (exact: boolean, score: number, name: string): SpellRecommendation => ({
    id: `spell:${name.toLowerCase()}`, name, klass: 'Life', score, reasons: [], warnings: [],
    coverageTier: exact ? 'exact' : 'approx', exact, approx: !exact, facts: null as unknown as SpellRecommendation['facts'],
  });

  it('recommends modeled class spells, allows approx with warnings and excludes unmodeled', () => {
    const { data, index } = testEnv();
    const build = newBuild('Rec gem');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems = [gem({ spellId: null, tier: 5, propertyIds: [null, null, null] }), gem(), gem()];
    const result = recommendSpells({ mode: 'gem', slotIndex: 0, build, data, index, currentGemIndex: 0, maxResults: 250 });
    expect(result.orderedIds).toContain(FIXTURE.healing);
    expect(result.orderedIds).not.toContain(FIXTURE.lycanthropy);
    expect(result.excludedUnmodeled).toContain(FIXTURE.lycanthropy);
    expect(result.reasons[FIXTURE.healing]).toContain('Healing');
    expect(result.reasons[FIXTURE.healing]).toContain('Matches Life class');
    expect(result.reasons[FIXTURE.healing]).toContain('Approx coverage');
    expect(result.recommendation).toMatchObject({ heuristic: true, title: 'Recommended for this slot', maxPinned: 4 });
    for (const id of result.orderedIds) expect(result.reasons[id].length).toBeGreaterThan(0);
    const asLife = recommendSpells({ mode: 'gem', slotIndex: 0, build, data, index, candidateSpellIds: [FIXTURE.fireball], effectiveClass: 'Life' });
    const asChaos = recommendSpells({ mode: 'gem', slotIndex: 0, build, data, index, candidateSpellIds: [FIXTURE.fireball], effectiveClass: 'Chaos' });
    expect(asChaos.scores[FIXTURE.fireball]).toBeGreaterThan(asLife.scores[FIXTURE.fireball]);
    expect(asChaos.warnings[FIXTURE.fireball] ?? []).not.toEqual(expect.arrayContaining([expect.stringMatching(/Off-class/)]));
    expect(asLife.warnings[FIXTURE.fireball]?.some((w) => /Off-class/.test(w))).toBe(true);
    const approxResult = recommendSpells({ mode: 'gem', slotIndex: 0, build, data, index, candidateSpellIds: [FIXTURE.divineAegis, FIXTURE.healing], maxResults: 10 });
    expect(approxResult.orderedIds).toContain(FIXTURE.divineAegis);
    expect(approxResult.warnings[FIXTURE.divineAegis]).toEqual(expect.arrayContaining([expect.stringMatching(/Approx/)]));
    expect(approxResult.reasons[FIXTURE.divineAegis]).toContain('Approx coverage');
    expect(approxResult.ordered.find((r) => r.id === FIXTURE.divineAegis)).toMatchObject({ approx: true, coverageTier: 'approx' });
    const exact = mockRec(true, 5, 'Exact');
    const approx = mockRec(false, 5, 'Approx');
    expect(compareSpellRecommendations(exact, approx)).toBeLessThan(0);
    expect(compareSpellRecommendations(approx, exact)).toBeGreaterThan(0);
    expect(compareSpellRecommendations(mockRec(true, 6, 'Higher'), exact)).toBeLessThan(0);
  });

  it('warns on duplicates/off-class/attack-leaning/low charges and handles modes and generic recommenders', () => {
    const { data, index } = testEnv();
    const build = newBuild('Warnings');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems = [gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] }), gem({ spellId: null, tier: 5, propertyIds: [null, null, null] }), gem()];
    const warned = recommendSpells({ mode: 'gem', slotIndex: 0, build, data, index, currentGemIndex: 1, candidateSpellIds: [FIXTURE.fireball, FIXTURE.healing], maxResults: 10 });
    const fireballWarnings = warned.warnings[FIXTURE.fireball] ?? [];
    expect(fireballWarnings.some((w) => /Off-class/.test(w))).toBe(true);
    expect(fireballWarnings.some((w) => /Already in Gem 1/.test(w))).toBe(true);
    expect(warned.scores[FIXTURE.fireball]).toBeLessThan(warned.scores[FIXTURE.healing]);

    const modes = newBuild('Modes');
    modes.party[0].creatureId = FIXTURE.aegisAngel;
    modes.party[0].gems[0] = gem({ spellId: FIXTURE.healing, tier: 5, propertyIds: [null, null, null] });
    modes.party[0].nether = { ...modes.party[0].nether, enabled: true, spellIds: [FIXTURE.fireball, null, null] };
    const artifact = recommendSpells({ mode: 'artifact', slotIndex: 0, build: modes, data, index, candidateSpellIds: [FIXTURE.healing, FIXTURE.fireball], maxResults: 10 });
    expect(artifact.warnings[FIXTURE.healing]?.some((w) => /Already in Spell Gem 1/.test(w))).toBe(true);
    expect(artifact.orderedIds).toContain(FIXTURE.fireball);
    const nether = recommendSpells({ mode: 'nether', slotIndex: 0, build: modes, data, index, candidateSpellIds: [FIXTURE.fireball, FIXTURE.healing], maxResults: 10 });
    expect(nether.warnings[FIXTURE.fireball]?.some((w) => /Already targeted/.test(w))).toBe(true);
    const pickerInput = recommendationsForPicker('gem', 0, modes, data, index, { candidateSpellIds: [FIXTURE.healing], currentGemIndex: 0 });
    expect(pickerInput).toMatchObject({ orderedIds: [FIXTURE.healing], heuristic: true, title: 'Recommended for this slot', maxPinned: 4 });
    expect(pickerInput.scores?.[FIXTURE.healing]).toBeGreaterThan(0);
    expect(pickerInput.reasons?.[FIXTURE.healing]).toBeTruthy();
    const small = recommendSpells({ mode: 'gem', slotIndex: 0, build: modes, data, index, candidateSpellIds: [FIXTURE.healing] });
    expect(small.meta.customPoolNote).toContain('only 1 modeled spell');

    const caster = newBuild('Caster');
    caster.party[0].creatureId = FIXTURE.abominationBrute;
    const casterResult = recommendSpells({ mode: 'gem', slotIndex: 0, build: caster, data, index, candidateSpellIds: [FIXTURE.healing, FIXTURE.blastwave], effectiveClass: 'All', maxResults: 10 });
    const blast = casterResult.ordered.find((r) => r.id === FIXTURE.blastwave)!;
    expect(blast.warnings.some((w) => /Attack \(22\) exceeds Intelligence \(12\)/.test(w))).toBe(true);
    expect(blast.warnings.some((w) => /Low charges \(5\)/.test(w))).toBe(true);
    const grace = recommendSpells({ mode: 'gem', slotIndex: 0, build: caster, data, index, candidateSpellIds: ['spell:saving-grace'], effectiveClass: 'All', maxResults: 10 });
    expect(grace.orderedIds).toContain('spell:saving-grace');
    expect(grace.warnings['spell:saving-grace']?.some((w) => /Cannot be cast manually/.test(w))).toBe(true);
    expect(grace.warnings['spell:saving-grace']?.some((w) => /Approx/.test(w))).toBe(true);

    const helpers = newBuild('Helpers');
    helpers.party[0].creatureId = FIXTURE.aegisAngel;
    helpers.party[0].gems[0] = gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] });
    const props = recommendGemProps({ build: helpers, data, index, slotIndex: 0, gemIndex: 0, maxResults: 8 });
    expect(props.orderedIds[0]).toBe(FIXTURE.swapLife);
    expect(props.reasons[FIXTURE.swapLife]).toMatch(/Fixes off-class gem/);
    expect(props.heuristic).toBe(true);
    const traits = recommendTraits({ build: helpers, data, index, slotIndex: 0, traitIds: ['trait:ferocity', 'trait:blood-weapon', 'trait:hand-of-light'], maxResults: 5 });
    expect(traits.orderedIds).toContain('trait:ferocity');
    expect(traits.orderedIds).not.toContain('trait:hand-of-light');
    const relics = recommendRelics({ build: helpers, data, index, slotIndex: 0, maxResults: 5 });
    expect(relics.items.length).toBeGreaterThan(0);
    expect(relics.items.length).toBeLessThanOrEqual(5);
    expect(recommendAnointments({ build: helpers, data, index, maxResults: 5 }).items.length).toBeGreaterThan(0);
    expect(recommendCards({ build: helpers, data, index, maxResults: 5 }).items.length).toBeGreaterThan(0);
    const guilds = recommendGuilds({ build: helpers, data, index });
    expect(guilds).toMatchObject({ items: expect.any(Array) });
    expect(guilds.items).toHaveLength(5);
    expect(guilds.orderedIds).toHaveLength(5);
  });
});

describe('buildTeamProfile', () => {
  it('handles empty/partial awareness, memoizes by fingerprint and records slot roles/coverage/inert picks', () => {
    const { data, index } = testEnv();
    const empty = newBuild('Empty');
    const emptyProfile = buildTeamProfile(empty, data, index);
    expect(emptyProfile).toMatchObject({ empty: true, partial: false, filledSlots: 0, picks: [], teamRoles: [] });
    expect(emptyProfile.emptySlotIndexes).toHaveLength(6);
    const partial = newBuild('Partial');
    partial.party[0].creatureId = FIXTURE.aegisAngel;
    expect(buildTeamProfile(partial, data, index)).toMatchObject({
      empty: false, partial: true, filledSlots: 1, filledSlotIndexes: [0], emptySlotIndexes: [1, 2, 3, 4, 5],
    });

    const build = newBuild('Coverage');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    const fp1 = buildFingerprint(build, data);
    const p1 = buildTeamProfile(build, data, index);
    expect(buildTeamProfile(build, data, index)).toBe(p1);
    expect(p1.fingerprint).toBe(fp1);
    build.party[0].gems[0] = gem({ spellId: FIXTURE.healing, tier: 5 });
    const fp2 = buildFingerprint(build, data);
    expect(fp2).not.toBe(fp1);
    const p3 = buildTeamProfile(build, data, index);
    expect(p3).not.toBe(p1);
    expect(p3.teamRoles).toContain('heal');

    const slotBuild = newBuild('Slots');
    slotBuild.party[0].creatureId = FIXTURE.aegisAngel;
    slotBuild.party[0].gems = [
      gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.healing, tier: 5, propertyIds: [FIXTURE.swapLife, null, null] }),
      gem({ spellId: FIXTURE.divineAegis, tier: 5, propertyIds: [null, null, null] }),
    ];
    slotBuild.party[1].creatureId = FIXTURE.abominationBrute;
    slotBuild.party[1].gems = [
      gem({ spellId: FIXTURE.lycanthropy, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.lycanthropy, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.blastwave, tier: 5, propertyIds: [null, null, null] }),
    ];
    const profile = buildTeamProfile(slotBuild, data, index);
    expect(profile).toMatchObject({ filledSlots: 2, partial: true });
    const s0 = profile.slots[0];
    expect(s0).toMatchObject({ creatureName: 'Aegis Angel', effectiveClass: 'Life' });
    expect(s0.roles).toEqual(expect.arrayContaining(['damage', 'heal', 'barrier']));
    expect(s0.spellClasses.map((c) => c.klass).sort()).toEqual(['Chaos', 'Life']);
    expect(s0.gems[0]).toMatchObject({ spellName: 'Fireball', offClass: true });
    expect(s0.gems[1]).toMatchObject({ spellName: 'Healing', swappedClass: 'Life', offClass: false });
    expect(s0.approxPicks.some((p) => p.name === 'Divine Aegis')).toBe(true);
    expect(s0.unmodeledPicks).toEqual([]);
    const s1 = profile.slots[1];
    expect(s1.gems[0].spellName).toBe('Lycanthropy');
    expect(s1.gems[1].duplicate).toBe(true);
    expect(s1.unmodeledPicks.filter((p) => p.name === 'Lycanthropy').length).toBe(2);
    expect(s1.unmodeledPicks.every((p) => p.coverageTier === 'unmodeled' || p.coverage.unmodeled > 0)).toBe(true);
    expect(s1.gems[2]).toMatchObject({ spellName: 'Blastwave', duplicate: false });
    expect(profile.teamRoles).toEqual(expect.arrayContaining(['damage', 'heal', 'barrier', 'debuff']));
    expect(profile.roleGroups.healing.present).toBe(true);
    expect(profile.coverage.total).toBeGreaterThan(0);
    expect(profile.coverage.modeledPct).toBeGreaterThan(0);
    expect(profile.unmodeledPicks.length).toBeGreaterThanOrEqual(2);
    expect(profile.approxPicks.some((p) => p.name === 'Divine Aegis')).toBe(true);
    expect(profile).toMatchObject({ hasCritEnabler: false, hasCritPayoff: false });

    const inert = newBuild('Inert');
    inert.party[0].creatureId = FIXTURE.aegisAngel;
    inert.party[0].nether = { ...inert.party[0].nether, enabled: true, spellIds: [FIXTURE.fireball, null, null] };
    inert.party[0].artifact.spellSlotId = FIXTURE.healing;
    const inertProfile = buildTeamProfile(inert, data, index);
    expect(inertProfile.slots[0].inertPicks.some((p) => p.kind === 'nether-spell' && p.name === 'Fireball')).toBe(true);
    expect(inertProfile.slots[0].inertPicks.some((p) => p.kind === 'artifact-spell' && p.name === 'Healing')).toBe(true);
    expect(inertProfile.slots[0].roles).not.toContain('heal');

    const nether = newBuild('Nether traits');
    nether.party[0].creatureId = FIXTURE.aegisAngel;
    nether.party[0].nether = { ...nether.party[0].nether, enabled: true, traitIds: [traitId('Master of Abominations'), null, null], spellIds: [FIXTURE.fireball, null, null] };
    const netherProfile = buildTeamProfile(nether, data, index);
    expect(netherProfile.slots[0].picks.some((p) => p.kind === 'trait' && p.name === 'Master of Abominations')).toBe(true);
    expect(netherProfile.slots[0].inertPicks.some((p) => p.kind === 'nether-spell')).toBe(true);
    expect(netherProfile.dependencies.some((d) => d.kind === 'race' || d.kind === 'team')).toBe(true);
  });

});

function simResult(overrides: Partial<SimResult['expected']> = {}, opts: SimOptions = OPTIONS): SimResult {
  const expected = {
    rng: 'expected', totalDamage: 1000, damagePerTurn: [200, 200, 200, 200, 200],
    perTurn: [{ turn: 1, damage: 200, damageTaken: 100, enemyHpRemainingPct: 80, teamHpRemainingPct: 90 }],
    ttkTurns: null, targetHp: 1000, enemyHpRemainingPct: 0, damageTaken: 100, healingDone: 50,
    teamHpRemainingPct: 90, deaths: 0, firstActor: 'Aegis Angel', allyOrder: ['Aegis Angel'],
    breakdown: [{ source: 'Fireball', kind: 'spell', amount: 400, pct: 40 }], log: [], combatants: [], statusApplications: 4, ...overrides,
  };
  return {
    expected: expected as SimResult['expected'], best: { totalDamage: 1100 } as unknown as SimResult['best'],
    worst: { totalDamage: 950 } as unknown as SimResult['worst'], bounds: { low: 950, high: 1100 },
    coverage: { total: 2, modeled: 2, pct: 100, entries: [], ignored: [], clauses: { exact: 2, approx: 0, unmodeled: 0 } },
    assumptions: [], options: opts,
  };
}
function optMetrics(overrides: Partial<OptimizerBenchmarkMetrics> = {}): OptimizerBenchmarkMetrics {
  return {
    expectedDamage: 1000, bestDamage: 1200, worstDamage: 800, rawDamage: 1000, overkillDamage: 0,
    ttkTurns: 3, clearTurns: 3, targetHp: 3000, survivabilityPct: 85, consistencyPct: 90, speedScore: 5,
    damageTaken: 500, healingDone: 100, deaths: 0, enemyHpRemainingPct: 0, waves: 1, wavesCleared: 1,
    controlRaw: 4, controlQuality: 2.5, statusApplications: 4, debuffsApplied: 3, triggersFired: 2,
    dodges: 1, crits: 1, resurrections: 0, minionsSummoned: 0, coveragePct: 100, fusedCount: 0, ...overrides,
  };
}
function bench(id: 'dummy' | 'enemy', metrics: OptimizerBenchmarkMetrics): OptimizerBenchmarkResult {
  return {
    id, label: id === 'enemy' ? 'Enemy attack benchmark' : 'Training Dummy benchmark',
    scenarioName: id === 'enemy' ? 'Enemy attack benchmark' : 'Training Dummy', description: '',
    objective: id === 'enemy' ? 'clear' : 'dummy', metrics, coverageTiers: { exact: 4, approx: 0, unmodeled: 0 },
    coveragePct: 100, options: { ...OPTIONS },
  };
}
function candidate(overrides: { dummy?: Partial<OptimizerBenchmarkMetrics>; enemy?: Partial<OptimizerBenchmarkMetrics>; breakdown?: { source: string; kind: string; amount: number; pct: number }[] } = {}): OptimizerCandidateResultV2 {
  const dummy = bench('dummy', optMetrics(overrides.dummy));
  const enemy = bench('enemy', optMetrics(overrides.enemy));
  return {
    rank: 1, score: 50, label: 'Candidate', summary: '',
    metrics: {
      expectedDamage: dummy.metrics.expectedDamage, bestDamage: dummy.metrics.bestDamage, worstDamage: dummy.metrics.worstDamage,
      ttkTurns: dummy.metrics.ttkTurns, survivabilityPct: enemy.metrics.survivabilityPct, consistencyPct: enemy.metrics.consistencyPct,
      coveragePct: 100, speedScore: dummy.metrics.speedScore, acquisitionCost: 0,
    },
    breakdown: overrides.breakdown, build: newBuild('Candidate build'), changes: [], benchmarks: { dummy, enemy },
    scoreBreakdown: [], signature: 'sig-1',
    coverage: { total: 4, modeled: 4, pct: 100, entries: [], ignored: [] },
    enemyCoverage: { total: 2, modeled: 2, pct: 100, entries: [], ignored: [] },
    coverageTiers: { exact: 4, approx: 0, unmodeled: 0, exactPct: 100, modeledPct: 100, approxPct: 0 },
    warnings: [], unmodeledPicks: [], inertPicks: [], approxPicks: [],
  };
}

describe('measured advice', () => {
  it('formats benchmark names/settings/keys and emits measured items with limits and staleness', () => {
    expect(benchmarkNameForSimOptions(OPTIONS)).toBe('Training Dummy');
    expect(benchmarkNameForSimOptions({ ...OPTIONS, scenario: 'boss' })).toBe('Boss preset');
    expect(benchmarkNameForSimOptions({ ...OPTIONS, scenario: 'library', scenarioId: 'scn:1' })).toContain('scn:1');
    expect(formatSimSettings(OPTIONS)).toContain('Ally Lv 100');
    expect(formatSimSettings(OPTIONS)).toContain('5 turns');
    expect(formatSimSettings(OPTIONS)).toContain('benchmark gear');
    expect(simOptionsKey(OPTIONS)).toBe(simOptionsKey({ ...OPTIONS, lightweight: true }));
    expect(simOptionsKey(OPTIONS)).not.toBe(simOptionsKey({ ...OPTIONS, horizon: 9 }));

    const { data, index } = testEnv();
    const build = newBuild('Measured');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].gems[0] = gem({ spellId: 'spell:fireball', tier: 5, propertyIds: [null, null, null] });
    const profile = buildTeamProfile(build, data, index);
    const opts: SimOptions = { ...OPTIONS, scenario: 'custom', encounter: { waves: [[{ creatureId: FIXTURE.aegisAngel }]], label: 'Test Wave' } };
    const result = simResult({
      waves: 2, wavesCleared: 1, clearTurns: null, enemyHpRemainingPct: 55, teamHpRemainingPct: 35, deaths: 1,
      totalDamage: 1000, breakdown: [{ source: 'Fireball', kind: 'spell', amount: 900, pct: 90 }], statusApplications: 0,
    }, opts);
    (result.worst as { totalDamage: number }).totalDamage = 300;
    const items = measuredAdvice(result, opts, build, profile, { limit: 6 });
    const ids = items.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining([
      'measured:clear-failure', 'measured:low-survivability', 'measured:damage-concentration',
      'measured:consistency-low', 'measured:control-low',
    ]));
    for (const item of items) {
      expect(item).toMatchObject({ confidence: 'measured' });
      expect(item.evidence.benchmark).toMatchObject({
        name: 'Test Wave', simKey: simOptionsKey(result.options), buildFingerprint: profile.fingerprint,
      });
      expect(item.evidence.benchmark?.stale).toBeFalsy();
      expect(item.evidence.benchmark?.settings).toContain('Ally Lv 100');
      expect(item.evidence.facts?.length).toBeGreaterThan(0);
    }
    expect(items.find((i) => i.id === 'measured:clear-failure')).toMatchObject({ priority: 'high' });
    expect(items.find((i) => i.id === 'measured:clear-failure')!.reason).toMatch(/55%/);
    expect(items.find((i) => i.id === 'measured:clear-failure')!.reason).toMatch(/1\/2 waves/);
    expect(items.find((i) => i.id === 'measured:low-survivability')!.reason).toMatch(/1 death/);
    expect(items.find((i) => i.id === 'measured:damage-concentration')!.reason).toMatch(/Fireball/);
    expect(items.find((i) => i.id === 'measured:damage-concentration')!.reason).toMatch(/90%/);
    expect(items.find((i) => i.id === 'measured:low-survivability')).toMatchObject({ tier: 1 });

    expect(measuredAdvice(simResult(), OPTIONS, build, null)).toEqual([]);
    const limited = measuredAdvice(simResult({
      teamHpRemainingPct: 20, deaths: 2, breakdown: [{ source: 'X', kind: 'spell', amount: 1000, pct: 100 }], statusApplications: 0,
    }), OPTIONS, build, null, { limit: 1 });
    expect(limited).toHaveLength(1);
    expect(limited[0].id).toBe('measured:low-survivability');
    const staleItems = measuredAdvice(simResult({ teamHpRemainingPct: 30 }, OPTIONS), { ...OPTIONS, horizon: 9 }, newBuild('Stale'), null);
    expect(staleItems[0].evidence.benchmark?.stale).toBe(true);
    expect(measuredAdviceIsStale(staleItems[0], { simKey: simOptionsKey({ ...OPTIONS, horizon: 9 }) })).toBe(true);
    expect(measuredAdviceIsStale(staleItems[0], { buildFingerprint: 'other' })).toBe(true);
  });

  it('emits the unmodeled healing caveat and optimizer measured advice with caps', () => {
    const { data, index } = testEnv();
    const build = newBuild('Healing caveat');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[0].artifactTraitId = 'trait:master-of-bards';
    const coverage = {
      total: 1, modeled: 0, pct: 0,
      entries: [{ kind: 'trait' as const, name: 'Unmodeled Healing Aura', modeled: false, rules: [], ignored: 'heals allies but is not modeled', tier: 'unmodeled' as const }],
      ignored: ['Unmodeled Healing Aura'], clauses: { exact: 0, approx: 0, unmodeled: 1 },
    };
    const result = simResult({ healingDone: 0 });
    result.coverage = coverage;
    const profile = buildTeamProfile(build, data, index);
    const caveat = measuredAdvice(result, OPTIONS, build, profile, { limit: 6 }).find((i) => i.id === 'measured:unmodeled-healing-caveat')!;
    expect(caveat).toMatchObject({ category: 'verify', confidence: 'measured' });
    expect(caveat.reason).toContain('Unmodeled Healing Aura');
    expect(caveat.reason).toContain('0');

    const candBuild = newBuild('Opt candidate');
    candBuild.party[0].creatureId = FIXTURE.aegisAngel;
    candBuild.party[0].gems[0] = gem({ spellId: 'spell:fireball', tier: 5, propertyIds: [null, null, null] });
    const candProfile = buildTeamProfile(candBuild, data, index);
    const cand = candidate({
      enemy: { clearTurns: null, enemyHpRemainingPct: 40, survivabilityPct: 30, deaths: 1, consistencyPct: 40, debuffsApplied: 0, statusApplications: 0, controlQuality: 0 },
      dummy: { consistencyPct: 95 }, breakdown: [{ source: 'Fireball', kind: 'spell', amount: 900, pct: 90 }],
    });
    const optItems = measuredAdviceFromOptimize(cand, null, candProfile, { limit: 8 });
    expect(optItems.map((i) => i.id)).toEqual(expect.arrayContaining([
      'measured:optimize-enemy-clear-failure', 'measured:optimize-low-survivability', 'measured:optimize-consistency-low',
      'measured:optimize-damage-concentration', 'measured:optimize-control-low',
    ]));
    for (const it of optItems) {
      expect(it.confidence).toBe('measured');
      expect(it.evidence.benchmark?.name).toBeTruthy();
      expect(it.evidence.benchmark?.settings).toContain('Ally Lv 100');
      expect(it.evidence.benchmark?.candidateSignature).toBe('sig-1');
    }
    expect(measuredAdviceFromOptimize(cand, null, candProfile, { limit: 2 })).toHaveLength(2);
    expect(measuredAdviceIsStale(optItems[0], { buildFingerprint: 'different' })).toBe(true);
  });
});

describe('applyAdviceFix and warmup jobs', () => {
  it('raises tiers, trims/dedupes gems and updates artifact/gem properties additively', () => {
    const { data, index } = testEnv();
    const artifact = newBuild('Artifact fixes');
    artifact.party[0].creatureId = FIXTURE.aegisAngel;
    artifact.party[0].artifact = { typeId: 'shield', tier: 6, extraUpgrade: false, statSlots: [FIXTURE.healthMod, null, null], trickSlots: [null, null], spellSlotId: null };
    const before = structuredClone(artifact);
    const raised = applyAdviceFix(artifact, data, { type: 'raise-artifact-tier', slotIndex: 0, minTier: 10 });
    expect(artifact).toEqual(before);
    expect(raised.build.party[0].artifact).toMatchObject({ tier: 10, typeId: 'shield' });
    expect(applyAdviceFix(raised.build, data, { type: 'raise-artifact-tier', slotIndex: 0, minTier: 3 })).toMatchObject({ changed: false, build: raised.build });
    const extra = applyAdviceFix(artifact, data, { type: 'raise-artifact-tier', slotIndex: 0, minTier: 50, extraUpgrade: true });
    expect(extra.build.party[0].artifact).toMatchObject({ tier: 50, extraUpgrade: true });
    expect(validateBuild(extra.build, data, index).filter((i) => i.scope === 'slot' && i.slotIndex === 0 && i.field === 'artifact')).toEqual([]);

    const gems = newBuild('Gem fixes');
    gems.party[0].creatureId = FIXTURE.aegisAngel;
    const props = data.gemProps.slice(0, 3).map((p) => p.id);
    gems.party[0].gems = [
      gem({ spellId: FIXTURE.healing, tier: 1, propertyIds: [props[0], props[1], props[2]] }),
      gem({ spellId: FIXTURE.healing, tier: 1, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.fireball, tier: 1, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.divineAegis, tier: 1, propertyIds: [null, null, null] }),
    ];
    const gemBefore = structuredClone(gems);
    expect(applyAdviceFix(gems, data, { type: 'set-gem-tier-for-props', slotIndex: 0, gemIndex: 0 }).build.party[0].gems[0].tier).toBe(15);
    expect(gems).toEqual(gemBefore);
    const trim = applyAdviceFix(gems, data, { type: 'trim-overflow-gems', slotIndex: 0 });
    expect(trim.build.party[0].gems.map((g) => g.spellId)).toEqual([FIXTURE.healing, FIXTURE.healing, FIXTURE.fireball]);
    expect(applyAdviceFix(trim.build, data, { type: 'trim-overflow-gems', slotIndex: 0 })).toMatchObject({ changed: false, build: trim.build });
    const dedupe = applyAdviceFix(gems, data, { type: 'dedupe-gems', slotIndex: 0 });
    expect(dedupe.build.party[0].gems[1].spellId).toBeNull();
    expect(validateBuild(dedupe.build, data, index).some((i) => i.id === 'slot-1-gem-duplicate-1')).toBe(false);
    expect(applyAdviceFix(gems, data, { type: 'raise-gem-milestone', slotIndex: 0, tier: 5 }).build.party[0].gems.every((g) => g.tier >= 5)).toBe(true);
    expect(applyAdviceFix(gems, data, { type: 'set-gem-tier', slotIndex: 0, gemIndex: 2, tier: 999 }).build.party[0].gems[2].tier).toBe(data.rules.spellGemRules.maxTier);

    const propBuild = newBuild('Props');
    propBuild.party[0].creatureId = FIXTURE.aegisAngel;
    propBuild.party[0].gems[0] = gem({ spellId: null, tier: 1, propertyIds: [props[0], props[1], props[0]] });
    expect(applyAdviceFix(propBuild, data, { type: 'clear-duplicate-props', slotIndex: 0, gemIndex: 0 }).build.party[0].gems[0].propertyIds).toEqual([props[0], props[1], null]);
    const cleared = applyAdviceFix(propBuild, data, { type: 'clear-gem-props', slotIndex: 0, gemIndex: 0 });
    expect(cleared.build.party[0].gems[0].propertyIds).toEqual([null, null, null]);
    expect(applyAdviceFix(cleared.build, data, { type: 'clear-gem-props', slotIndex: 0, gemIndex: 0 })).toMatchObject({ changed: false, build: cleared.build });
  });

  it('handles team fixes, malformed actions and warmup jobs safely', () => {
    const { data, index } = testEnv();
    const build = newBuild('Team fixes');
    build.specializationId = 'spec:evoker';
    build.party[0].creatureId = FIXTURE.aegisAngel;
    const eligible = data.perks.filter((p) => p.anointmentEligible).map((p) => p.id);
    build.anointments = [eligible[0], eligible[0], ...eligible.slice(1, 8)];
    const trim = applyAdviceFix(build, data, { type: 'trim-anointments' });
    expect(trim.build.anointments).toEqual(eligible.slice(0, 5));
    expect(applyAdviceFix(trim.build, data, { type: 'trim-anointments' }).changed).toBe(false);
    build.relics = [{ id: 'rp1', relicId: data.relics[0].id, bearer: 0, rank: 3 }];
    const rank = applyAdviceFix(build, data, { type: 'set-relic-rank', planId: 'rp1', rank: 10 });
    expect(rank.build.relics[0].rank).toBe(10);
    expect(applyAdviceFix(rank.build, data, { type: 'set-relic-rank', planId: 'rp1', rank: 5 }).changed).toBe(false);
    expect(applyAdviceFix(build, data, { type: 'set-relic-rank', planId: 'missing', rank: 10 }).changed).toBe(false);
    expect(applyAdviceFix(build, data, { type: 'max-perks' }).changed).toBe(true);
    expect(applyAdviceFix({ ...build, cardTargets: { [data.cards[0].id]: 1 } }, data, { type: 'max-cards' }).changed).toBe(true);
    expect(applyAdviceFix({ ...build, guildTargets: { life: 2 } }, data, { type: 'max-guilds' }).build.guildTargets.life).toBe(50);
    const maxGems = applyAdviceFix({ ...build, party: build.party.map((s, i) => (i === 0 ? { ...s, gems: [gem({ spellId: FIXTURE.healing, tier: 1 }), gem(), gem()] } : s)) }, data, { type: 'max-gems' });
    expect(maxGems.build.party[0].gems[0].tier).toBe(15);
    // prettier-ignore
    const malformed = applyAdviceFix(build, data, { type: 'raise-artifact-tier', slotIndex: 99, minTier: 10 });
    expect(malformed).toMatchObject({ changed: false, build });
    expect(applyAdviceFix(build, data, { type: 'set-gem-tier-for-props', slotIndex: 0, gemIndex: 99 })).toMatchObject({ changed: false, build });

    const warm = newBuild('Warmup');
    warm.specializationId = 'spec:evoker';
    warm.party[0].creatureId = FIXTURE.aegisAngel;
    warm.party[0].gems = [
      gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [FIXTURE.swapLife, null, null] }),
      gem({ spellId: FIXTURE.healing, tier: 10 }), gem({ spellId: FIXTURE.divineAegis, tier: 15 }),
    ];
    warm.party[1].creatureId = FIXTURE.abominationBrute;
    warm.party[1].fusionId = FIXTURE.asuraBlooddrinker;
    warm.relics = [{ id: 'rp1', relicId: data.relics[0].id, bearer: 0, rank: 5 }];
    warm.cardTargets = { [data.cards[0].id]: 2 };
    const reportBefore = buildAdvisorReport(warm, data, index);
    const jobs = collectAdvisorBuildJobs(warm, data, index);
    expect(jobs.length).toBeGreaterThan(0);
    expect(new Set(jobs.map((j) => j.key)).size).toBe(jobs.length);
    for (const job of jobs) job.run();
    const reportAfter = buildAdvisorReport(warm, data, index);
    expect(reportAfter.items.map((i) => i.id)).toEqual(reportBefore.items.map((i) => i.id));
    expect(reportAfter.counts).toEqual(reportBefore.counts);
    const archetypeJobs = collectArchetypeReadinessJobs(data, index);
    expect(archetypeJobs.length).toBeGreaterThan(500);
    expect(new Set(archetypeJobs.map((j) => j.key)).size).toBe(archetypeJobs.length);
    for (const job of archetypeJobs.slice(0, 5)) job.run();
    expect(advisorProfileNeedsArchetypeReadiness(buildTeamProfile(newBuild('Empty'), data, index))).toBe(false);
  });
});

function triageItem(overrides: Partial<AdviceItem> & { id: string; title: string }): AdviceItem {
  const base: AdviceItem = {
    id: overrides.id,
    category: 'verify',
    priority: 'low',
    tier: 3,
    scope: 'team',
    title: overrides.title,
    reason: 'Reason sentence.',
    confidence: 'modeled',
    evidence: {},
    actions: [{ id: `act:${overrides.id}`, label: 'Open coverage', kind: 'navigate', target: 'coverage' }],
    evidenceHash: `hash:${overrides.id}`,
  };
  return { ...base, ...overrides };
}

describe('Advisor triage feed', () => {
  it('orders top cards by category, priority and confidence and dedupes duplicate ids', () => {
    const items: AdviceItem[] = [
      triageItem({ id: 'verify:inert:x', title: 'Inert pick: X', priority: 'medium' }),
      triageItem({ id: 'improve:low', title: 'Improve low', category: 'improve', confidence: 'heuristic' }),
      triageItem({ id: 'fix:high', title: 'Fix high', category: 'fix', priority: 'high', confidence: 'rules' }),
      triageItem({ id: 'verify:high', title: 'Verify high', priority: 'high', confidence: 'rules' }),
      triageItem({ id: 'improve:high', title: 'Improve high', category: 'improve', priority: 'high', confidence: 'measured' }),
      triageItem({ id: 'fix:high', title: 'Fix high (duplicate)', category: 'fix', priority: 'high', confidence: 'rules' }),
      triageItem({ id: 'fix:medium', title: 'Fix medium', category: 'fix', priority: 'medium', confidence: 'rules' }),
    ];
    const triage = buildAdvisorTriage(items);
    expect(triage.top.map((i) => i.id)).toEqual(['fix:high', 'fix:medium', 'improve:high']);
    expect(collectTriageItemIds(triage)).toEqual([
      'fix:high', 'fix:medium', 'improve:high', 'improve:low', 'verify:high', 'verify:inert:x',
    ]);
    expect(new Set(collectTriageItemIds(triage)).size).toBe(6);

    const confidence = buildAdvisorTriage([
      triageItem({ id: 'f:heur', title: 'H', category: 'fix', priority: 'high', confidence: 'heuristic' }),
      triageItem({ id: 'f:rule', title: 'R', category: 'fix', priority: 'high', confidence: 'rules' }),
      triageItem({ id: 'f:meas', title: 'M', category: 'fix', priority: 'high', confidence: 'measured' }),
    ], 2);
    expect(confidence.top.map((i) => i.id)).toEqual(['f:rule', 'f:meas']);
  });

  it('groups repeated templates by template/severity with counts and keeps distinct items separate', () => {
    const fillers = [
      triageItem({ id: 'fix:a', title: 'Fix A', category: 'fix', priority: 'high', confidence: 'rules' }),
      triageItem({ id: 'fix:b', title: 'Fix B', category: 'fix', priority: 'medium', confidence: 'rules' }),
      triageItem({ id: 'improve:a', title: 'Improve A', category: 'improve', priority: 'high', confidence: 'modeled' }),
    ];
    const inert = [1, 2, 3, 4, 5].map((n) => triageItem({
      id: `verify:inert:slot:0:gem:${n}`,
      title: `Inert pick: Spell ${n}`,
      category: 'verify',
      priority: 'medium',
      confidence: 'modeled',
      actions: [{ id: `go:slot:0:${n}`, label: 'Go to Slot 01', kind: 'navigate', target: 'slot', slotIndex: 0, primary: true }],
    }));
    const grouped = buildAdvisorTriage([...fillers, ...inert]);
    expect(grouped.top.map((i) => i.id)).toEqual(['fix:a', 'fix:b', 'improve:a']);
    expect(grouped.entries).toHaveLength(1);
    const entry = grouped.entries[0]!;
    expect(entry.kind).toBe('group');
    if (entry.kind !== 'group') throw new Error('expected group');
    expect(entry.templateId).toBe('verify:inert');
    expect(entry.label).toBe('Inert pick');
    expect(entry.category).toBe('verify');
    expect(entry.priority).toBe('medium');
    expect(entry.items.map((i) => i.id)).toEqual(inert.map((i) => i.id));
    expect(entry.items.map((i) => i.actions[0]?.label)).toEqual(['Go to Slot 01', 'Go to Slot 01', 'Go to Slot 01', 'Go to Slot 01', 'Go to Slot 01']);

    const split = buildAdvisorTriage([
      ...fillers,
      triageItem({ id: 'verify:inert:low1', title: 'Inert pick: Low 1', priority: 'low' }),
      triageItem({ id: 'verify:inert:low2', title: 'Inert pick: Low 2', priority: 'low' }),
      triageItem({ id: 'verify:inert:med1', title: 'Inert pick: Med 1', priority: 'medium' }),
      triageItem({ id: 'verify:inert:med2', title: 'Inert pick: Med 2', priority: 'medium' }),
    ]);
    expect(split.entries.map((e) => (e.kind === 'group' ? `${e.templateId}:${e.priority}:${e.items.length}` : e.item.id)))
      .toEqual(['verify:inert:medium:2', 'verify:inert:low:2']);

    const distinct = buildAdvisorTriage([
      triageItem({ id: 'improve:role-gap:defense', title: 'No defensive tools detected', category: 'improve', priority: 'medium', confidence: 'heuristic' }),
      triageItem({ id: 'improve:role-gap:healing', title: 'No healing or sustain detected', category: 'improve', priority: 'medium', confidence: 'heuristic' }),
      triageItem({ id: 'fix:gem-tier:0:0', title: 'Raise Gem 1 in Slot 01 to tier 5', category: 'fix', priority: 'high', confidence: 'rules' }),
      triageItem({ id: 'fix:gem-tier:1:0', title: 'Raise Gem 1 in Slot 02 to tier 5', category: 'fix', priority: 'high', confidence: 'rules' }),
    ], 0);
    expect(distinct.top).toEqual([]);
    expect(distinct.entries.every((e) => e.kind === 'row')).toBe(true);
    expect(distinct.entries).toHaveLength(4);
    expect(adviceTemplate(distinct.entries[0]!.kind === 'row' ? distinct.entries[0]!.item : triageItem({ id: 'x', title: 'X' }))).toBeNull();
  });

  it('preserves every item and action exactly once across top cards, rows and groups', () => {
    const items: AdviceItem[] = [
      triageItem({ id: 'fix:a', title: 'Fix A', category: 'fix', priority: 'high', confidence: 'rules' }),
      triageItem({ id: 'fix:b', title: 'Fix B', category: 'fix', priority: 'medium', confidence: 'rules' }),
      triageItem({ id: 'improve:a', title: 'Improve A', category: 'improve', priority: 'high', confidence: 'modeled' }),
      triageItem({ id: 'verify:inert:a', title: 'Inert pick: A', priority: 'medium' }),
      triageItem({ id: 'verify:inert:b', title: 'Inert pick: B', priority: 'medium' }),
      triageItem({ id: 'verify:single', title: 'Modeled coverage is 50%', priority: 'medium' }),
      triageItem({ id: 'verify:approx:a', title: 'Approx coverage: A', priority: 'low' }),
      triageItem({ id: 'verify:approx:b', title: 'Approx coverage: B', priority: 'low' }),
    ];
    const triage = buildAdvisorTriage(items);
    const reachable = collectTriageItemIds(triage);
    expect(reachable.slice().sort()).toEqual(items.map((i) => i.id).sort());
    expect(new Set(reachable).size).toBe(items.length);
    const byId = new Map(
      [...triage.top, ...triage.entries.flatMap((e) => (e.kind === 'group' ? e.items : [e.item]))].map((i) => [i.id, i]),
    );
    for (const original of items) {
      expect(byId.get(original.id)).toBe(original);
      expect(byId.get(original.id)!.actions).toBe(original.actions);
      expect(byId.get(original.id)!.evidence).toBe(original.evidence);
    }
    const groupTemplates = triage.entries.filter((e) => e.kind === 'group').map((e) => e.kind === 'group' ? `${e.templateId}:${e.items.length}` : '');
    expect(groupTemplates).toEqual(['verify:inert:2', 'verify:approx:2']);
  });

  it('handles empty input, blank reasons and tiny row metrics', () => {
    expect(buildAdvisorTriage([])).toEqual({ top: [], entries: [] });
    expect(collectTriageItemIds(buildAdvisorTriage([]))).toEqual([]);
    expect(briefAdviceReason('')).toBe('');
    expect(briefAdviceReason('First sentence. Second sentence.')).toBe('First sentence.');
    expect(briefAdviceReason('Single line without period')).toBe('Single line without period');
    // Long reasons are capped on a word boundary with a clean ellipsis (never mid-word).
    const archetype = briefAdviceReason('6 slots already match Buffs / Support; 375 candidate creatures (100% modeled readiness) fit the theme.');
    expect(archetype).toBe('6 slots already match Buffs / Support; 375 candidate creatures…');
    expect(archetype.length).toBeLessThanOrEqual(ADVICE_CARD_SUMMARY_MAX);
    expect(briefAdviceReason('1 guild target planned (Sorcery Guild rank 50), but the current Numbers settings have Guild bonuses baseline off, so they do not affect simulated numbers.'))
      .toBe('1 guild target planned (Sorcery Guild rank 50)…');
    expect(briefAdviceReason('Nether spell target 1: Nether spell targets are rolled randomly and not simulated as castable.'))
      .toBe('Nether spell target 1: Nether spell targets are rolled randomly…');
    expect(briefAdviceReason('one two three four five six', 14)).toBe('one two…');
    expect(briefAdviceReason('supercalifragilisticexpialidocious', 12)).toBe('supercalifr…');
    expect(adviceRowMetric(triageItem({
      id: 'metric',
      title: 'Metric',
      evidence: { facts: ['teamHpRemainingPct=35%', 'deaths=1'] },
    }))).toMatchObject({ key: 'teamHpRemainingPct', label: 'Team HP left', value: '35%' });
  });

  it('renders top cards, collapsed repeat groups and hidden details with accessible disclosures', () => {
    const { data, index } = testEnv();
    const build = newBuild('Triage SSR');
    const profile = buildTeamProfile(build, data, index);
    const items: AdviceItem[] = [
      triageItem({
        id: 'fix:fusion:1',
        title: 'Fix fusion setup in Slot 2',
        category: 'fix',
        priority: 'high',
        confidence: 'rules',
        scope: 'slot',
        slotIndex: 1,
        reason: 'Slot 2: a creature cannot be fused with itself. Choose a different partner.',
        actions: [{ id: 'pick:fusion:1', label: 'Choose fusion partner', kind: 'picker', picker: { kind: 'fusion', slotIndex: 1 }, primary: true }],
      }),
      triageItem({
        id: 'improve:lean',
        title: 'Lean into Buffs',
        category: 'improve',
        priority: 'medium',
        confidence: 'heuristic',
        reason: '6 slots already match Buffs. Long explanation follows.',
        actions: [{ id: 'go:optimizer', label: 'Open Optimizer with this theme', kind: 'navigate', target: 'optimizer', primary: true }],
      }),
      triageItem({
        id: 'verify:guild-baseline-off',
        title: 'Guild bonuses baseline is off',
        category: 'verify',
        priority: 'medium',
        confidence: 'rules',
        reason: 'Guild targets planned but the baseline is off.',
      }),
      ...Array.from({ length: 4 }, (_, i) => triageItem({
        id: `verify:inert:slot:${i}:gem:0`,
        title: `Inert pick: Spell ${i + 1}`,
        category: 'verify',
        priority: 'medium',
        confidence: 'modeled',
        evidence: {
          pickIds: [`pick:${i}`],
          coverage: { exact: 0, approx: 0, unmodeled: 1, total: 1, modeledPct: 0, exactPct: 0, tier: 'unmodeled' },
        },
        reason: 'Nether spell target 1: no simulated effect.',
        actions: [{ id: `go:slot:${i}`, label: `Go to Slot 0${i + 1}`, kind: 'navigate', target: 'slot', slotIndex: i, primary: true }],
      })),
    ];
    const counts = countAdviceItems(items);
    const hook = {
      report: { profile, fingerprint: 'fp', items, staticItems: items, measuredItems: [], counts, buildId: build.id },
      items,
      counts,
      totalCount: items.length,
      dismissed: [],
      dismiss: () => {},
      restore: () => {},
      clearDismissed: () => {},
    } as unknown as UseAdvisorReportResult;
    const html = renderToStaticMarkup(createElement(AdvisorPanelView, {
      build,
      data,
      index,
      onApplyBuild: () => {},
      onOpenPicker: () => {},
      hook,
    }));
    expect(html).toContain('data-advisor-fingerprint="fp"');
    expect(html).toContain('data-advisor-section="top"');
    expect(html).toContain('data-advisor-top="true"');
    expect(html).toContain('Fix fusion setup in Slot 2');
    expect(html).toContain('Choose fusion partner');
    expect(html).toContain('data-advisor-group="true"');
    expect(html).toContain('data-advice-template="verify:inert"');
    expect(html).toContain('data-advisor-group-count="4"');
    expect(html).toContain('×4');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="');
    expect(html).toContain('Expand details');
    expect(html).not.toContain(' title="');
    expect(html).toMatch(/class="adv-group-panel"[^>]*hidden/);
    expect(html).toMatch(/class="adv-details-panel"[^>]*hidden/);
    const filters = /<div class="chip-row adv-filters"[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
    expect(filters).toContain('Build');
    expect(filters).not.toMatch(/\bTeam\b/);
  });
});
