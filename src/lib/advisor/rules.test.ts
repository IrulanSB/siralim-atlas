import { describe, expect, it } from 'vitest';
import { applyAdviceFix } from './fixes';
import { adviceCoverage, adviceFactChips, adviceMetrics, advicePrimaryAction, parseFacts } from './insights';
import type { AdviceItem } from './types';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, adviceScopeCounts, advisorDismissedKey, clearDismissedAdvice,
  dismissAdviceHash, filterAdviceItems, loadAdvisorPrefs, loadDismissedAdvice, pruneDismissedAdvice,
  saveAdvisorPrefs, saveDismissedAdvice, undismissAdviceHash, type AdvisorStorage,
} from './prefs';
import { ADVISOR_LOW_COVERAGE_PCT, buildAdvisorReport, buildStaticAdvice } from './rules';
import { buildTeamProfile } from './profile';
import { FIXTURE, creatureId, gem, newBuild, spellId, testEnv, traitId } from './testFixtures';
import { validateBuild } from '../build';
import type { SimOptions } from '../sim/types';

function baseThreeCreatureBuild() {
  const b = newBuild('Rules fixture');
  b.specializationId = 'spec:evoker';
  b.party[0].creatureId = FIXTURE.aegisAngel;
  b.party[1].creatureId = FIXTURE.abominationBrute;
  b.party[2].creatureId = FIXTURE.asuraBlooddrinker;
  return b;
}

describe('static Advisor rules', () => {
  it('emits only empty onboarding on an empty build (no false role gaps)', () => {
    const { data, index } = testEnv();
    const build = newBuild('Empty');
    const items = buildStaticAdvice(build, data, index);
    expect(items.map((i) => i.id)).toEqual(['fix:onboarding:empty']);
    expect(items[0].category).toBe('fix');
    expect(items[0].priority).toBe('medium');
    expect(items[0].confidence).toBe('rules');
    expect(items[0].tier).toBe(2);
    expect(items.every((i) => !i.id.startsWith('improve:role-gap'))).toBe(true);
    expect(items.every((i) => !i.id.startsWith('verify:low-coverage'))).toBe(true);
  });

  it('suppresses noisy completeness on partial builds except onboarding', () => {
    const { data, index } = testEnv();
    const build = newBuild('Partial');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    const items = buildStaticAdvice(build, data, index);
    const ids = items.map((i) => i.id);
    expect(ids).toContain('fix:onboarding:partial');
    expect(ids.some((id) => id.startsWith('improve:role-gap'))).toBe(false);
    expect(ids.some((id) => id.startsWith('fix:artifact-unlock'))).toBe(false);
  });

  it('matches role-gap items to the actual profile on a 3-slot team', () => {
    const { data, index } = testEnv();
    const build = baseThreeCreatureBuild();
    const profile = buildTeamProfile(build, data, index);
    const items = buildStaticAdvice(build, data, index, { profile });
    for (const group of ['damage', 'defense', 'healing', 'control', 'support'] as const) {
      const hit = items.find((i) => i.id === `improve:role-gap:${group}`);
      if (profile.roleGroups[group].present) expect(hit, group).toBeUndefined();
      else {
        expect(hit, group).toBeDefined();
        expect(hit!.category).toBe('improve');
        expect(hit!.confidence).toBe('heuristic');
      }
    }
    // Crit payoff without enabler (Thirst For Blood triggers after critical).
    if (profile.hasCritPayoff && !profile.hasCritEnabler) {
      expect(items.some((i) => i.id === 'improve:crit-payoff')).toBe(true);
    }
  });

  it('does not flag a legal configured slot as an error fix', () => {
    const { data, index } = testEnv();
    const build = newBuild('Legal');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.gems[0] = gem({ spellId: FIXTURE.healing, tier: 5, propertyIds: [FIXTURE.swapLife, null, null] });
    slot.artifact = { ...slot.artifact, typeId: 'shield', tier: 3 };
    const profile = buildTeamProfile(build, data, index);
    const issues = validateBuild(build, data, index);
    expect(issues.filter((i) => i.id.startsWith('slot-1-gem') || i.id.startsWith('slot-1-artifact'))).toEqual([]);
    const items = buildStaticAdvice(build, data, index, { profile });
    expect(items.some((i) => i.id.startsWith('fix:gem-') || i.id.startsWith('fix:artifact-'))).toBe(false);
  });

  it('flags locked Artifact features and applies an additive tier repair', () => {
    const { data, index } = testEnv();
    const build = newBuild('Artifact lock');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.artifact = {
      typeId: 'shield', tier: 1, extraUpgrade: false,
      statSlots: [FIXTURE.healthMod, null, null], trickSlots: [null, null], spellSlotId: null,
    };
    const items = buildStaticAdvice(build, data, index);
    const hit = items.find((i) => i.id === 'fix:artifact-unlock:0')!;
    expect(hit).toBeDefined();
    expect(hit.priority).toBe('high');
    expect(hit.confidence).toBe('rules');
    expect(hit.evidence.costs?.[0]?.currency).toBe('Brimstone');
    const apply = hit.actions.find((a) => a.kind === 'apply-fix')!;
    expect(apply.kind).toBe('apply-fix');
    if (apply.kind !== 'apply-fix') return;
    const before = structuredClone(build);
    const fixed = applyAdviceFix(build, data, apply.fix);
    expect(build).toEqual(before); // pure
    expect(fixed.changed).toBe(true);
    expect(fixed.build.party[0].artifact.tier).toBe(3);
    expect(validateBuild(fixed.build, data, index).some((i) => i.id === 'slot-1-stat-locked-0')).toBe(false);
    // Idempotent/no-op when already raised.
    const again = applyAdviceFix(fixed.build, data, apply.fix);
    expect(again.changed).toBe(false);
    expect(again.build).toBe(fixed.build);
  });

  it('flags Spell Gem property/tier/duplicate/off-class issues with safe vs picker actions', () => {
    const { data, index } = testEnv();
    const build = newBuild('Gem issues');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel; // Life
    slot.gems = [
      gem({ spellId: FIXTURE.fireball, tier: 1, propertyIds: [data.gemProps[0].id, data.gemProps[0].id, data.gemProps[1].id] }),
      gem({ spellId: FIXTURE.fireball, tier: 1, propertyIds: [null, null, null] }),
      gem({ spellId: null, tier: 1, propertyIds: [data.gemProps[2].id, null, null] }),
    ];
    const items = buildStaticAdvice(build, data, index);
    const tierFix = items.find((i) => i.id === 'fix:gem-tier:0:0')!;
    expect(tierFix).toBeDefined();
    expect(tierFix.priority).toBe('high');
    expect(tierFix.actions.some((a) => a.kind === 'apply-fix' && a.fix.type === 'set-gem-tier-for-props')).toBe(true);
    const dupProp = items.find((i) => i.id === 'fix:gem-prop-dupe:0:0')!;
    expect(dupProp).toBeDefined();
    const offClass = items.find((i) => i.id === 'fix:gem-class:0:0')!;
    expect(offClass).toBeDefined();
    expect(offClass.priority).toBe('medium');
    const pickerActions = offClass.actions.filter((a) => a.kind === 'picker');
    expect(pickerActions.length).toBeGreaterThanOrEqual(2);
    expect(pickerActions.some((a) => a.kind === 'picker' && a.picker.kind === 'gemProp' && a.picker.suggestedPropId === FIXTURE.swapLife)).toBe(true);
    expect(offClass.actions.some((a) => a.kind === 'apply-fix' && a.fix.type === 'set-gem-tier-for-props')).toBe(false);
    const dupSpell = items.find((i) => i.id === 'fix:gem-duplicate:0')!;
    expect(dupSpell).toBeDefined();
    expect(items.some((i) => i.id === 'fix:gem-nospell:0:2')).toBe(true);

    // Apply repairs and re-check validation.
    const tierFixAction = tierFix.actions.find((a) => a.kind === 'apply-fix')!;
    if (tierFixAction.kind === 'apply-fix') {
      const r = applyAdviceFix(build, data, tierFixAction.fix);
      expect(r.build.party[0].gems[0].tier).toBe(15); // 3 props -> tier 15 (min covering all selected props)
    }
    const dedupeAction = dupSpell.actions.find((a) => a.kind === 'apply-fix')!;
    if (dedupeAction.kind === 'apply-fix') {
      const r = applyAdviceFix(build, data, dedupeAction.fix);
      expect(r.build.party[0].gems[1].spellId).toBeNull();
      expect(validateBuild(r.build, data, index).some((i) => i.id === 'slot-1-gem-duplicate-1')).toBe(false);
    }
  });

  it('flags off-class at tier enough for properties as a suggestion only', () => {
    const { data } = testEnv();
    const build = newBuild('Off class');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.gems[0] = gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] });
    const items = buildStaticAdvice(build, data, testEnv().index);
    const offClass = items.find((i) => i.id === 'fix:gem-class:0:0')!;
    expect(offClass).toBeDefined();
    expect(offClass.actions.every((a) => a.kind !== 'apply-fix')).toBe(true);
  });

  it('flags cross-slot non-stacking traits and anointment repairs', () => {
    const { data, index } = testEnv();
    const build = newBuild('Conflicts');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[1].creatureId = FIXTURE.diamondParagon;
    const stackTrait = traitId('Master of Abominations');
    build.party[0].artifactTraitId = stackTrait;
    build.party[1].artifactTraitId = stackTrait;
    const eligible = data.perks.filter((p) => p.anointmentEligible).map((p) => p.id);
    build.anointments = [eligible[0], eligible[0], ...eligible.slice(1, 8)];
    const items = buildStaticAdvice(build, data, index);
    const stack = items.find((i) => i.id === `fix:nostack:${stackTrait}`)!;
    expect(stack).toBeDefined();
    expect(stack.scope).toBe('team');
    expect(stack.actions.some((a) => a.kind === 'navigate' && a.slotIndex === 0)).toBe(true);
    expect(stack.actions.some((a) => a.kind === 'navigate' && a.slotIndex === 1)).toBe(true);
    const anoint = items.find((i) => i.id === 'fix:anointments')!;
    expect(anoint).toBeDefined();
    expect(anoint.priority).toBe('high');
    const apply = anoint.actions.find((a) => a.kind === 'apply-fix')!;
    if (apply.kind === 'apply-fix') {
      const fixed = applyAdviceFix(build, data, apply.fix);
      expect(fixed.changed).toBe(true);
      expect(fixed.build.anointments).toEqual(eligible.slice(0, 5));
      expect(fixed.build.anointments).not.toContain(eligible[0] + '|dup');
    }
  });

  it('emits upgrade milestones with costs and additive fixes', () => {
    const { data, index } = testEnv();
    const build = newBuild('Milestones');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.artifact = { ...slot.artifact, typeId: 'shield', tier: 1 };
    slot.gems[0] = gem({ spellId: FIXTURE.healing, tier: 1, propertyIds: [null, null, null] });
    const relic = data.relics[0];
    build.relics = [{ id: 'relic_plan_1', relicId: relic.id, bearer: 0, rank: 1 }];
    const items = buildStaticAdvice(build, data, index, { profile: buildTeamProfile(build, data, index) });
    const art = items.find((i) => i.id === 'improve:artifact-milestone:0')!;
    expect(art).toBeDefined();
    expect(art.evidence.costs?.[0]?.currency).toBe('Brimstone');
    const gemItem = items.find((i) => i.id === 'improve:gem-milestone:0')!;
    expect(gemItem).toBeDefined();
    expect(gemItem.actions.some((a) => a.kind === 'apply-fix' && a.fix.type === 'raise-gem-milestone')).toBe(true);
    const relicItem = items.find((i) => i.id === 'improve:relic-milestone:relic_plan_1')!;
    expect(relicItem).toBeDefined();
    expect(relicItem.evidence.costs?.[0]?.currency).toBe('Piety');
    const relicAction = relicItem.actions.find((a) => a.kind === 'apply-fix')!;
    if (relicAction.kind === 'apply-fix') {
      expect(relicAction.fix).toEqual({ type: 'set-relic-rank', planId: 'relic_plan_1', rank: 10 });
      const fixed = applyAdviceFix(build, data, relicAction.fix);
      expect(fixed.build.relics[0].rank).toBe(10);
    }
  });

  it('flags disabled Animatus positional perks with navigate-only actions and inert picks', () => {
    const { data, index } = testEnv();
    const molecular = 'perk:animator:molecular-betrayal';
    const animatus = creatureId('Animatus');
    const build = newBuild('Animator positional conflict');
    build.specializationId = 'spec:animator';
    build.party[0].creatureId = FIXTURE.aegisAngel;
    build.party[1].creatureId = FIXTURE.diamondParagon;
    build.party[2].creatureId = animatus; // Slot 3 = Molecular Betrayal target
    build.perkRanks[molecular] = 1;
    const profile = buildTeamProfile(build, data, index);
    expect(profile.inertPicks.some((p) => p.id === `team:perk:${molecular}`)).toBe(true);
    const items = buildStaticAdvice(build, data, index, { profile });
    const hit = items.find((i) => i.id === `fix:animator-slot-conflict-${molecular}`)!;
    expect(hit).toBeDefined();
    expect(hit.category).toBe('fix');
    expect(hit.reason).toContain('Slot 3');
    expect(hit.reason).toContain('Molecular Betrayal');
    expect(hit.actions.every((a) => a.kind === 'navigate')).toBe(true);
    expect(hit.actions.some((a) => a.kind === 'navigate' && a.target === 'slot' && a.slotIndex === 2)).toBe(true);

    // Anointment also counts and is flagged as an inert anointment pick.
    const anointed = newBuild('Animator positional anointment');
    anointed.party[2].creatureId = animatus;
    anointed.anointments = [molecular];
    const anointedProfile = buildTeamProfile(anointed, data, index);
    expect(anointedProfile.inertPicks.some((p) => p.id === `team:anointment:${molecular}`)).toBe(true);
    const anointedAdvice = buildStaticAdvice(anointed, data, index, { profile: anointedProfile });
    expect(anointedAdvice.some((i) => i.id === `fix:animator-slot-conflict-${molecular}`)).toBe(true);
  });

  it('emits Verify items for unmodeled, approx, inert, low coverage and guild baseline', () => {
    const { data, index } = testEnv();
    const build = newBuild('Verify');
    const slot = build.party[0];
    slot.creatureId = FIXTURE.aegisAngel;
    slot.gems = [
      gem({ spellId: FIXTURE.fireball, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.lycanthropy, tier: 5, propertyIds: [null, null, null] }),
      gem({ spellId: FIXTURE.divineAegis, tier: 5, propertyIds: [null, null, null] }),
    ];
    slot.nether = { ...slot.nether, enabled: true, spellIds: [FIXTURE.resurrection, null, null] };
    build.guildTargets = { life: 20 };
    const profile = buildTeamProfile(build, data, index);
    const simOptions = {
      level: 100, horizon: 5, scenario: 'dummy', gearMode: 'benchmark',
      baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
      dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
    } satisfies SimOptions;
    const items = buildStaticAdvice(build, data, index, { profile, simOptions });
    const unmodeled = items.find((i) => i.id === `verify:unmodeled:${profile.unmodeledPicks[0].id}`)!;
    expect(unmodeled).toBeDefined();
    expect(unmodeled.category).toBe('verify');
    expect(unmodeled.confidence).toBe('modeled');
    expect(unmodeled.evidence.coverage).toBeDefined();
    const approx = items.find((i) => i.id === `verify:approx:${profile.approxPicks[0].id}`)!;
    expect(approx).toBeDefined();
    expect(approx.evidence.assumptionIds && approx.evidence.assumptionIds.length > 0).toBe(true);
    const inert = items.find((i) => i.id.startsWith('verify:inert:'))!;
    expect(inert).toBeDefined();
    const guild = items.find((i) => i.id === 'verify:guild-baseline-off')!;
    expect(guild).toBeDefined();
    expect(guild.confidence).toBe('rules');
    if (profile.coverage.modeledPct < ADVISOR_LOW_COVERAGE_PCT) {
      expect(items.some((i) => i.id === 'verify:low-coverage')).toBe(true);
    }
    // Without sim options, guild note is heuristic, not an error.
    const noOpts = buildStaticAdvice(build, data, index, { profile });
    const guildHeuristic = noOpts.find((i) => i.id === 'verify:guild-baseline-off')!;
    expect(guildHeuristic.confidence).toBe('heuristic');
  });

  it('assembles a merged report with measured items when a sim result is supplied (de-duped by id)', () => {
    const { data, index } = testEnv();
    const build = baseThreeCreatureBuild();
    const profile = buildTeamProfile(build, data, index);
    const options = {
      level: 100, horizon: 5, scenario: 'dummy', gearMode: 'benchmark',
      baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
      dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
    } satisfies SimOptions;
    const sim = {
      options,
      expected: {
        rng: 'expected', totalDamage: 1000, damagePerTurn: [200, 200, 200, 200, 200],
        perTurn: [{ turn: 1, damage: 200, damageTaken: 300, enemyHpRemainingPct: 80, teamHpRemainingPct: 40 }],
        ttkTurns: null, targetHp: 2000, enemyHpRemainingPct: 40, damageTaken: 1500, healingDone: 0,
        teamHpRemainingPct: 40, deaths: 1, firstActor: 'Aegis Angel', allyOrder: ['Aegis Angel'], breakdown: [{ source: 'Fireball', kind: 'spell', amount: 900, pct: 90 }],
        log: [], combatants: [], statusApplications: 0,
      },
      best: { totalDamage: 1400 },
      worst: { totalDamage: 200 },
      bounds: { low: 200, high: 1400 },
      coverage: { total: 1, modeled: 1, pct: 100, entries: [], ignored: [] },
      assumptions: [],
    } as unknown as import('../sim/types').SimResult;
    const report = buildAdvisorReport(build, data, index, { simResult: sim, simOptions: options, profile });
    expect(report.profile).toBe(profile);
    expect(report.staticItems.length).toBeGreaterThan(0);
    expect(report.measuredItems.length).toBeGreaterThan(0);
    expect(report.items.some((i) => i.confidence === 'measured')).toBe(true);
    expect(report.items.some((i) => i.id === 'measured:clear-failure')).toBe(false); // dummy result not clear
    expect(report.items.some((i) => i.id === 'measured:low-survivability')).toBe(true);
    expect(report.items.some((i) => i.id === 'measured:damage-concentration')).toBe(true);
    expect(report.counts.total).toBe(report.items.length);
    expect(report.counts.byCategory.fix + report.counts.byCategory.improve + report.counts.byCategory.verify).toBe(report.counts.total);
    // Sorted Fix→Improve→Verify.
    const cats = report.items.map((i) => i.category);
    expect(cats.indexOf('fix')).toBe(0);
    expect(cats.lastIndexOf('fix')).toBeLessThanOrEqual(cats.indexOf('improve'));
    expect(cats.lastIndexOf('improve')).toBeLessThanOrEqual(cats.indexOf('verify'));
    expect(spellId('Healing')).toBe(FIXTURE.healing);
  });
});

function item(overrides: Partial<AdviceItem> = {}): AdviceItem {
  return {
    id: 'measured:low-survivability',
    category: 'improve',
    priority: 'high',
    tier: 1,
    scope: 'team',
    title: 'Low survivability',
    reason: 'The party finished with 35% team HP.',
    confidence: 'measured',
    evidence: {
      facts: ['teamHpRemainingPct=35%', 'deaths=1', 'damageTaken=1,500', 'unsupported=abc'],
      coverage: { exact: 2, approx: 1, unmodeled: 1, total: 4, modeledPct: 75, exactPct: 50, tier: 'exact' },
    },
    actions: [
      { id: 'go:numbers', label: 'Open Numbers', kind: 'navigate', target: 'numbers' },
      { id: 'go:team', label: 'Review party', kind: 'navigate', target: 'team', anchor: 'overview', primary: true },
    ],
    evidenceHash: 'hash',
    ...overrides,
  };
}

describe('Advisor insight helpers', () => {
  it('parses fact chips, percentage bars and coverage from item evidence without inventing values', () => {
    const facts = parseFacts(item().evidence.facts);
    expect(facts.get('teamHpRemainingPct')).toBe('35%');
    expect(facts.get('unsupported')).toBe('abc');
    const metrics = adviceMetrics(item());
    expect(metrics).toHaveLength(1);
    expect(metrics[0]).toMatchObject({ key: 'teamHpRemainingPct', label: 'Team HP left', value: '35%', pct: 35, tone: 'bad' });
    const chips = adviceFactChips(item());
    expect(chips.map((c) => c.key)).toEqual(['deaths', 'damageTaken']);
    expect(chips[0].tone).toBe('bad');
    expect(adviceCoverage(item())).toEqual({ exactPct: 50, approxPct: 25, unmodeledPct: 25 });
    expect(advicePrimaryAction(item())?.id).toBe('go:team');
    expect(adviceMetrics(item({ evidence: {} }))).toEqual([]);
  });

  it('adds a contextual Realm Instability verification item only when the scenario setting is above 0', () => {
    const { data, index } = testEnv();
    const build = newBuild('Instability context');
    build.party[0].creatureId = FIXTURE.aegisAngel;
    const base: SimOptions = {
      level: 100, horizon: 5, scenario: 'dummy', gearMode: 'benchmark',
      baseline: { guildBonuses: false, mastery: false, knowledge: false, personality: false },
      dummy: { hp: null, defense: null }, scenarioId: null, realmDepth: 1, enemyLevel: null, encounter: null,
    };
    const off = buildStaticAdvice(build, data, index, { simOptions: { ...base, instability: 0 } });
    expect(off.some((i) => i.id === 'verify:instability:0')).toBe(false);
    const on = buildStaticAdvice(build, data, index, { simOptions: { ...base, instability: 3 } });
    const item3 = on.find((i) => i.id === 'verify:instability:3');
    expect(item3).toBeDefined();
    expect(item3?.category).toBe('verify');
    expect(item3?.confidence).toBe('modeled');
    expect(item3?.evidence.facts?.some((f) => f.startsWith('fusionChancePct='))).toBe(true);
    expect(item3?.reason).toContain('Realm Instability 3');
  });
});

{
function memoryStorage(): AdvisorStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

function item(id: string, overrides: Partial<AdviceItem> = {}): AdviceItem {
  return {
    id,
    category: 'improve',
    priority: 'low',
    tier: 3,
    scope: 'team',
    title: id,
    reason: 'reason',
    confidence: 'rules',
    evidence: {},
    actions: [],
    evidenceHash: `hash-${id}`,
    ...overrides,
  };
}

describe('Advisor preferences and dismissals', () => {
  it('uses the locked storage keys and sanitizes prefs', () => {
    expect(ADVISOR_PREFS_KEY).toBe('atlas.advisor.prefs.v1');
    expect(ADVISOR_DISMISSED_PREFIX).toBe('atlas.advisor.dismissed.v1.');
    expect(advisorDismissedKey('build_1')).toBe('atlas.advisor.dismissed.v1.build_1');
    const storage = memoryStorage();
    expect(loadAdvisorPrefs(storage)).toEqual({ modeledOnly: false, hiddenCategories: [], scope: 'all' });
    const saved = saveAdvisorPrefs({
      modeledOnly: true,
      hiddenCategories: ['verify', 'bogus' as never, 'verify'],
      scope: 'slot',
    }, storage);
    expect(saved).toEqual({ modeledOnly: true, hiddenCategories: ['verify'], scope: 'slot' });
    expect(loadAdvisorPrefs(storage)).toEqual(saved);
    storage.setItem(ADVISOR_PREFS_KEY, JSON.stringify({ modeledOnly: 'yes', scope: 'nonsense', hiddenCategories: ['improve'] }));
    expect(loadAdvisorPrefs(storage)).toEqual({ modeledOnly: false, hiddenCategories: ['improve'], scope: 'all' });
    storage.setItem(ADVISOR_PREFS_KEY, '{not json');
    expect(loadAdvisorPrefs(storage).modeledOnly).toBe(false);
  });

  it('dismisses, undismisses, prunes and clears per-build hashes', () => {
    const storage = memoryStorage();
    expect(loadDismissedAdvice('b1', storage)).toEqual([]);
    expect(dismissAdviceHash('b1', 'h1', storage)).toEqual(['h1']);
    expect(dismissAdviceHash('b1', 'h2', storage)).toEqual(['h1', 'h2']);
    expect(dismissAdviceHash('b1', 'h1', storage)).toEqual(['h1', 'h2']);
    expect(loadDismissedAdvice('b1', storage)).toEqual(['h1', 'h2']);
    expect(loadDismissedAdvice('b2', storage)).toEqual([]);
    expect(storage.map.get('atlas.advisor.dismissed.v1.b1')).toBe('["h1","h2"]');
    expect(undismissAdviceHash('b1', 'h1', storage)).toEqual(['h2']);
    expect(undismissAdviceHash('b1', 'missing', storage)).toEqual(['h2']);
    saveDismissedAdvice('b1', ['h2', 'h2', '', 'h3'], storage);
    expect(loadDismissedAdvice('b1', storage)).toEqual(['h2', 'h3']);
    expect(pruneDismissedAdvice('b1', new Set(['h3']), storage)).toEqual(['h3']);
    expect(pruneDismissedAdvice('b1', new Set(['h3', 'h4']), storage)).toEqual(['h3']);
    clearDismissedAdvice('b1', storage);
    expect(loadDismissedAdvice('b1', storage)).toEqual([]);
    expect(storage.map.has('atlas.advisor.dismissed.v1.b1')).toBe(false);
    // Storage failures never throw.
    const broken: AdvisorStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(loadAdvisorPrefs(broken).scope).toBe('all');
    expect(loadDismissedAdvice('b1', broken)).toEqual([]);
    expect(() => dismissAdviceHash('b1', 'h', broken)).not.toThrow();
  });

  it('filters by scope, modeledOnly, hidden categories and dismissals', () => {
    const items: AdviceItem[] = [
      item('fix-slot0', { category: 'fix', priority: 'high', tier: 1, scope: 'slot', slotIndex: 0, confidence: 'rules' }),
      item('improve-heuristic', { category: 'improve', scope: 'team', confidence: 'heuristic' }),
      item('verify-modeled', { category: 'verify', scope: 'slot', slotIndex: 0, confidence: 'modeled' }),
      item('measured-team', { category: 'improve', scope: 'team', confidence: 'measured' }),
      item('dismissed', { category: 'improve', scope: 'team', confidence: 'rules' }),
    ];
    const base = { scope: 'all' as const, activeSlot: 0, modeledOnly: false, hiddenCategories: [] as AdviceItem['category'][], dismissed: new Set(['hash-dismissed']) };
    expect(filterAdviceItems(items, base).map((i) => i.id)).toEqual(['fix-slot0', 'improve-heuristic', 'verify-modeled', 'measured-team']);
    expect(filterAdviceItems(items, { ...base, scope: 'slot' }).map((i) => i.id)).toEqual(['fix-slot0', 'verify-modeled']);
    expect(filterAdviceItems(items, { ...base, scope: 'slot', activeSlot: 1 }).map((i) => i.id)).toEqual([]);
    expect(filterAdviceItems(items, { ...base, scope: 'team' }).map((i) => i.id)).toEqual(['improve-heuristic', 'measured-team']);
    expect(filterAdviceItems(items, { ...base, modeledOnly: true }).map((i) => i.id)).toEqual(['fix-slot0', 'verify-modeled', 'measured-team']);
    expect(filterAdviceItems(items, { ...base, hiddenCategories: ['verify'] }).map((i) => i.id)).not.toContain('verify-modeled');
    expect(adviceScopeCounts(items, 0)).toEqual({ all: 5, slot: 2, team: 3 });
  });
});
}
