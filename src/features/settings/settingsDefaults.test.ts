import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../../lib/playbookStore';
import { normalizeSimOptions } from '../../lib/sim/settings';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from '../../lib/sim/types';
import { OPTIMIZER_GOAL_PRESETS as SHARED_GOAL_PRESETS } from '../../lib/sim/optimizerPresets';
import { OPTIMIZE_CONFIG_BUILD_PREFIX, OPTIMIZE_PRESETS_KEY, saveOptimizePreset } from '../../lib/optimizeStore';
import { saveComparePicks, loadComparePicks } from '../../lib/compare';
import { loadCompareScenarioSet, saveCompareScenarioSet } from '../../lib/compareShare';
import { defaultPlaybookConfig, PLAYBOOK_SECTIONS } from '../../lib/playbookStore';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY,
  COMPARE_DEFAULTS_KEY, COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX, OPTIMIZE_CONFIG_GLOBAL_KEY,
  PLAYBOOK_CONFIG_GLOBAL_KEY, PLAYBOOK_DEFAULTS_KEY, REPLAY_SPEED_STORAGE_KEY, SIM_OPTIONS_KEY,
  LEGACY_SIM_OPTIONS_KEY, OPTIMIZER_GOAL_PRESETS, applyCompareDefaultsToSession, applyGlobalOptimizePreset, applyOptimizerGoalPreset,
  applyPlaybookDefaultPreset, captureCompareSessionDefaults, clearAdvisorDismissals, clearCompareSavedPicksAndSets,
  copySimDefaultsToCompareBase, defaultGlobalOptimizeConfig, deleteGlobalOptimizePreset, listGlobalOptimizePresets,
  movePlaybookDefaultSection, normalizeGlobalOptimizeConfig, readAdvisorDefaults, readAdvisorDismissalStats, readCompareDefaultPicks,
  readCompareDefaultSet, readCompareDefaults, readCompareSessionSummary, readGlobalOptimizeConfig,
  readPlaybookDefaults, readReplayDefaults, readSimDefaults, resetAdvisorDefaults, resetCompareDefaults,
  resetGlobalOptimizeConfig, resetPlaybookDefaults, resetReplayDefaults, resetSimDefaults,
  resolveCompareBaseDefaults, resolveCompareDefaults, saveGlobalOptimizePreset, setPlaybookDefaultSection,
  toggleAdvisorHiddenCategory,
  writeAdvisorDefaults, writeCompareDefaultPicks, writeCompareDefaultSet, writeCompareDefaults,
  writeGlobalOptimizeConfig, writePlaybookDefaults, writeReplayDefaults, writeSimDefaults,
} from './settingsDefaults';

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  constructor(initial: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(initial)) this.data.set(key, value);
  }
  get length(): number { return this.data.size; }
  key(i: number): string | null { return Array.from(this.data.keys())[i] ?? null; }
  getItem(key: string): string | null { return this.data.has(key) ? this.data.get(key)! : null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
  dump(): Record<string, string> { return Object.fromEntries(this.data.entries()); }
}

describe('Sim + replay defaults', () => {
  it('reads defaults when storage is empty and writes clamped normalised options', () => {
    const storage = new MemoryStorage();
    expect(readSimDefaults(storage)).toEqual(normalizeSimOptions(DEFAULT_SIM_OPTIONS));

    const raw = {
      ...DEFAULT_SIM_OPTIONS,
      level: 0,
      horizon: 99,
      gearMode: 'bogus',
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: true },
      scenario: 'realm',
      realmDepth: 0,
    } as unknown as SimOptions;
    const saved = writeSimDefaults(raw, storage);
    expect(saved.level).toBe(1);
    expect(saved.horizon).toBe(20);
    expect(saved.gearMode).toBe('benchmark');
    expect(saved.baseline).toEqual({ guildBonuses: true, mastery: false, knowledge: true, personality: true });
    expect(saved.scenario).toBe('realm');
    expect(saved.realmDepth).toBe(1);
    expect(JSON.parse(storage.getItem(SIM_OPTIONS_KEY) ?? '{}')).toEqual(saved);
    expect(readSimDefaults(storage)).toEqual(saved);
  });

  it('roundtrips valid sim defaults and falls back to legacy v1', () => {
    const storage = new MemoryStorage();
    const next: SimOptions = {
      ...DEFAULT_SIM_OPTIONS,
      level: 420,
      horizon: 7,
      gearMode: 'max',
      scenario: 'boss',
      baseline: { guildBonuses: true, mastery: true, knowledge: false, personality: true },
    };
    const saved = writeSimDefaults(next, storage);
    expect(readSimDefaults(storage)).toEqual(saved);
    expect(saved.level).toBe(420);

    const legacy = new MemoryStorage({
      [LEGACY_SIM_OPTIONS_KEY]: JSON.stringify({ level: 55, horizon: 3, gearMode: 'max' }),
    });
    const fromLegacy = readSimDefaults(legacy);
    expect(fromLegacy.level).toBe(55);
    expect(fromLegacy.horizon).toBe(3);
    expect(fromLegacy.gearMode).toBe('max');
  });

  it('resets sim defaults by removing stored keys', () => {
    const storage = new MemoryStorage({
      [SIM_OPTIONS_KEY]: JSON.stringify({ level: 999 }),
      [LEGACY_SIM_OPTIONS_KEY]: JSON.stringify({ level: 50 }),
    });
    const reset = resetSimDefaults(storage);
    expect(reset).toEqual(normalizeSimOptions(DEFAULT_SIM_OPTIONS));
    expect(storage.getItem(SIM_OPTIONS_KEY)).toBeNull();
    expect(storage.getItem(LEGACY_SIM_OPTIONS_KEY)).toBeNull();
  });

  it('keeps an existing global optimizer config sim snapshot in sync when Sim defaults change or reset', () => {
    const storage = new MemoryStorage();
    writeGlobalOptimizeConfig({ ...defaultGlobalOptimizeConfig(), gearPolicy: 'keep' }, storage);
    const updated = writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 333, horizon: 8 }, storage);
    const stored = JSON.parse(storage.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY) ?? '{}') as {
      gearPolicy: string; sim: SimOptions;
    };
    expect(stored.gearPolicy).toBe('keep');
    expect(stored.sim.level).toBe(333);
    expect(stored.sim.horizon).toBe(8);
    expect(updated.level).toBe(333);
    resetSimDefaults(storage);
    const afterReset = JSON.parse(storage.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY) ?? '{}') as { sim: SimOptions };
    expect(afterReset.sim).toEqual(normalizeSimOptions(DEFAULT_SIM_OPTIONS));
  });

  it('writes/reads replay speed with clamping and rejects invalid stored values', () => {
    const storage = new MemoryStorage();
    expect(readReplayDefaults(storage)).toBe(1);
    expect(writeReplayDefaults(4, storage)).toBe(4);
    expect(storage.getItem(REPLAY_SPEED_STORAGE_KEY)).toBe('4');
    expect(readReplayDefaults(storage)).toBe(4);
    expect(writeReplayDefaults(0.5, storage)).toBe(0.5);
    expect(readReplayDefaults(storage)).toBe(0.5);
    expect(writeReplayDefaults(9, storage)).toBe(1);
    expect(storage.getItem(REPLAY_SPEED_STORAGE_KEY)).toBe('1');
    storage.setItem(REPLAY_SPEED_STORAGE_KEY, 'banana');
    expect(readReplayDefaults(storage)).toBe(1);
    storage.setItem(REPLAY_SPEED_STORAGE_KEY, '2');
    expect(readReplayDefaults(storage)).toBe(2);
    expect(resetReplayDefaults(storage)).toBe(1);
    expect(storage.getItem(REPLAY_SPEED_STORAGE_KEY)).toBeNull();
  });
});

describe('Optimizer global config + presets', () => {
  it('returns a valid default config when nothing is stored', () => {
    const config = readGlobalOptimizeConfig(new MemoryStorage());
    expect(config.preset).toBe('balanced');
    expect(config.gearPolicy).toBe('free');
    expect(config.fusionPolicy).toBe('prefer');
    // v4.2: no move groups selected by default; player opts into what Optimize may change.
    expect(Object.values(config.moves).every((v) => v === false)).toBe(true);
    expect(config.specMode).toBe('lock');
    expect(config.hardRd).toBe(240);
    expect(config.maxCost).toBe(100000);
    expect(config.sim).toEqual(normalizeSimOptions(DEFAULT_SIM_OPTIONS));
    expect(config.sim).toMatchObject({ horizon: 20, scenario: 'library', baseline: { personality: true }, gearMode: 'benchmark' });
  });

  it('writes only the global config key and normalises invalid fields', () => {
    const buildKey = `${OPTIMIZE_CONFIG_BUILD_PREFIX}build_1.v1`;
    const storage = new MemoryStorage({ [buildKey]: '{"keep":true}' });
    const saved = writeGlobalOptimizeConfig({
      ...defaultGlobalOptimizeConfig(),
      goals: { damage: 999, ttk: -5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 12 },
      presets: [],
      gearPolicy: 'upgrade',
      fusionPolicy: 'require-all',
      partnerPoolScope: 'any',
      hardRd: 999999,
      maxCost: -50,
      stageId: 'mid',
      moves: { ...defaultGlobalOptimizeConfig().moves, gems: false },
      preset: 'dodge-control',
      version: 1,
    } as unknown as ReturnType<typeof defaultGlobalOptimizeConfig>, storage);
    expect(saved.goals.damage).toBe(10);
    expect(saved.goals.ttk).toBe(0);
    expect(saved.goals.control).toBe(10);
    expect(saved.hardRd).toBe(99999);
    expect(saved.maxCost).toBe(0);
    expect(saved.gearPolicy).toBe('upgrade');
    expect(saved.fusionPolicy).toBe('require-all');
    expect(saved.partnerPoolScope).toBe('any');
    expect(saved.stageId).toBe('mid');
    expect(saved.moves.gems).toBe(false);
    expect(saved.moves.roster).toBe(false);
    expect(storage.getItem(buildKey)).toBe('{"keep":true}');
    expect(storage.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBeTruthy();
    expect(readGlobalOptimizeConfig(storage)).toEqual(saved);
  });

  it('applies real-strategy goal presets identically to the Optimize page definitions', () => {
    const base = defaultGlobalOptimizeConfig();
    const neverDie = applyOptimizerGoalPreset(base, 'never-die');
    expect(neverDie.preset).toBe('never-die');
    expect(neverDie.goals.worstSurvival).toBe(10);
    expect(neverDie.goals.survivability).toBe(8);
    expect(neverDie.sim.objective).toBe('no-loss');
    const turn0 = applyOptimizerGoalPreset(neverDie, 'turn0-clear');
    expect(turn0.preset).toBe('turn0-clear');
    expect(turn0.goals.ttk).toBe(10);
    expect(turn0.goals.damage).toBe(9);
    expect(turn0.sim.objective).toBe('clear');
    expect(OPTIMIZER_GOAL_PRESETS.find((p) => p.id === 'never-die')?.tagline).toContain('zero deaths');
    expect(OPTIMIZER_GOAL_PRESETS.every((p) => p.tagline.length > 10 && p.sacrifices.length > 3)).toBe(true);
    const custom = applyOptimizerGoalPreset(turn0, 'not-a-preset');
    expect(custom.preset).toBe('custom');
  });

  it('applies preset objective/survivalTurns and clears prior objective when the preset has none', () => {
    const base = defaultGlobalOptimizeConfig();
    // Put a prior survival objective override on the config first.
    const survivalConfig = normalizeGlobalOptimizeConfig({
      ...base,
      sim: { ...base.sim, objective: 'survival', survivalTurns: 17 },
    }, base);
    expect(survivalConfig.sim).toMatchObject({ objective: 'survival', survivalTurns: 17 });

    const neverDie = applyOptimizerGoalPreset(survivalConfig, 'never-die');
    expect(neverDie.preset).toBe('never-die');
    expect(neverDie.sim).toMatchObject({ objective: 'no-loss', survivalTurns: 5 });

    // Balanced carries no objective: applying it clears the prior No-loss/survival override.
    const balanced = applyOptimizerGoalPreset(neverDie, 'balanced');
    expect(balanced.preset).toBe('balanced');
    expect(balanced.sim).toMatchObject({ objective: 'clear', survivalTurns: 5 });

    // Presets with an explicit Clear objective and presets with no objective both leave Clear.
    const turn0 = applyOptimizerGoalPreset(survivalConfig, 'turn0-clear');
    expect(turn0.sim).toMatchObject({ objective: 'clear', survivalTurns: 5 });
    const dot = applyOptimizerGoalPreset(survivalConfig, 'dot-attrition');
    expect(dot.sim).toMatchObject({ objective: 'clear', survivalTurns: 5 });

    // Settings preset list is the shared optimizerPresets list (no local divergence).
    expect(OPTIMIZER_GOAL_PRESETS).toBe(SHARED_GOAL_PRESETS);
  });

  it('round-trips preset objective/survivalTurns through write and read while preserving other stored sim options', () => {
    const storage = new MemoryStorage();
    writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 250, horizon: 12 }, storage);
    const base = readGlobalOptimizeConfig(storage);

    const neverDie = applyOptimizerGoalPreset(base, 'never-die');
    const saved = writeGlobalOptimizeConfig(neverDie, storage);
    expect(saved.sim).toMatchObject({ objective: 'no-loss', survivalTurns: 5, level: 250, horizon: 12 });
    const readBack = readGlobalOptimizeConfig(storage);
    expect(readBack.preset).toBe('never-die');
    expect(readBack.goals.worstSurvival).toBe(10);
    expect(readBack.sim).toMatchObject({ objective: 'no-loss', survivalTurns: 5, level: 250, horizon: 12 });

    // Switching to a preset with no objective clears the prior No-loss override, keeping other sim options.
    const balanced = applyOptimizerGoalPreset(readBack, 'balanced');
    writeGlobalOptimizeConfig(balanced, storage);
    expect(readGlobalOptimizeConfig(storage).sim).toMatchObject({ objective: 'clear', survivalTurns: 5, level: 250, horizon: 12 });

    // Custom survival objective/turn count round-trips too.
    const customSurvival = normalizeGlobalOptimizeConfig({
      ...readBack,
      preset: 'custom',
      sim: { ...readBack.sim, objective: 'survival', survivalTurns: 12 },
    }, readBack);
    writeGlobalOptimizeConfig(customSurvival, storage);
    expect(readGlobalOptimizeConfig(storage).sim).toMatchObject({ objective: 'survival', survivalTurns: 12, level: 250, horizon: 12 });
  });

  it('migrates old v4.1 stored preset ids (damage/safe/control/budget) to nearest v4.2 presets', () => {
    const base = defaultGlobalOptimizeConfig();
    const migrate = (preset: string) => normalizeGlobalOptimizeConfig({
      ...base,
      preset,
      goals: { damage: 10, ttk: 4, survivability: 1, consistency: 1, speed: 1, acquisition: 0, control: 2 },
      sim: { ...base.sim, objective: 'survival', survivalTurns: 12 },
    }, base);
    const damage = migrate('damage');
    expect(damage.preset).toBe('boss-killer');
    expect(damage.goals).toMatchObject({ damage: 9, ttk: 8, worstSurvival: 2 });
    expect(damage.sim).toMatchObject({ objective: 'clear', survivalTurns: 5 });
    const safe = migrate('safe');
    expect(safe.preset).toBe('never-die');
    expect(safe.goals.worstSurvival).toBe(10);
    expect(safe.sim).toMatchObject({ objective: 'no-loss', survivalTurns: 5 });
    const control = migrate('control');
    expect(control.preset).toBe('dodge-control');
    expect(control.goals.control).toBe(8);
    const budget = migrate('budget');
    expect(budget.preset).toBe('balanced');
    expect(budget.softCost).toBe(false);
    expect(budget.hardRdEnabled).toBe(false);
    // Current ids and custom pass through untouched; unknown ids fall back to balanced.
    expect(migrate('never-die').preset).toBe('never-die');
    expect(migrate('custom').preset).toBe('custom');
    expect(migrate('legacy-unknown').preset).toBe('balanced');
    // Stored global config read path also migrates.
    const storage = new MemoryStorage({
      [OPTIMIZE_CONFIG_GLOBAL_KEY]: JSON.stringify({ ...base, preset: 'safe' }),
    });
    expect(readGlobalOptimizeConfig(storage).preset).toBe('never-die');
    expect(readGlobalOptimizeConfig(storage).sim.objective).toBe('no-loss');
  });

  it('saves, loads, applies and deletes named presets', () => {
    const storage = new MemoryStorage();
    const custom = writeGlobalOptimizeConfig(
      { ...defaultGlobalOptimizeConfig(), preset: 'custom', gearPolicy: 'keep' },
      storage,
    );
    const presets = saveGlobalOptimizePreset('  Late game  ', storage, '2026-12-22T00:00:00.000Z');
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe('Late game');
    expect(JSON.parse(storage.getItem(OPTIMIZE_PRESETS_KEY) ?? '[]')[0].config.gearPolicy).toBe('keep');
    expect(listGlobalOptimizePresets(storage)).toHaveLength(1);

    // Mutate global config, then load the preset into the global slot.
    writeGlobalOptimizeConfig({ ...custom, gearPolicy: 'free' }, storage);
    const applied = applyGlobalOptimizePreset('late GAME', storage);
    expect(applied?.gearPolicy).toBe('keep');
    expect(readGlobalOptimizeConfig(storage).gearPolicy).toBe('keep');
    expect(applyGlobalOptimizePreset('missing', storage)).toBeNull();

    const afterDelete = deleteGlobalOptimizePreset('Late game', storage);
    expect(afterDelete).toEqual([]);
  });

  it('resets only the global config key (presets kept)', () => {
    const storage = new MemoryStorage();
    saveOptimizePreset('Keep me', { ...defaultGlobalOptimizeConfig(), gearPolicy: 'upgrade' }, storage);
    writeGlobalOptimizeConfig({ ...defaultGlobalOptimizeConfig(), gearPolicy: 'keep' }, storage);
    const reset = resetGlobalOptimizeConfig(storage);
    expect(reset.gearPolicy).toBe('free');
    expect(storage.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBeNull();
    expect(listGlobalOptimizePresets(storage)).toHaveLength(1);
  });
});

describe('Playbook global defaults', () => {
  it('reads built-in defaults and roundtrips a full config through the store keys', () => {
    const storage = new MemoryStorage();
    expect(readPlaybookDefaults(storage)).toEqual(defaultPlaybookConfig());

    const compact = applyPlaybookDefaultPreset(defaultPlaybookConfig(), 'compact');
    const moved = movePlaybookDefaultSection(compact, 'summary', 1);
    const toggled = setPlaybookDefaultSection(moved, 'notes', true);
    const saved = writePlaybookDefaults({
      ...toggled,
      pageSize: 'letter',
      margins: 'narrow',
      colorMode: 'ink',
      hideCompleted: true,
      includeConfigInJson: true,
      detail: { ...toggled.detail, printTicks: true },
    }, storage);
    expect(saved.pageSize).toBe('letter');
    expect(saved.margins).toBe('narrow');
    expect(saved.colorMode).toBe('ink');
    expect(saved.hideCompleted).toBe(true);
    expect(saved.includeConfigInJson).toBe(true);
    expect(saved.detail.printTicks).toBe(true);
    expect(saved.sections).toContain('notes');
    expect(saved.sections[0]).toBe('overview');
    expect(readPlaybookDefaults(storage)).toEqual(saved);
    expect(JSON.parse(storage.getItem(PLAYBOOK_DEFAULTS_KEY) ?? '[]')).toEqual(saved.sections);
    expect(storage.getItem(PLAYBOOK_CONFIG_GLOBAL_KEY)).toBeTruthy();
  });

  it('reads legacy section-only defaults and resets both global keys', () => {
    const legacy = new MemoryStorage({
      [PLAYBOOK_DEFAULTS_KEY]: JSON.stringify(['summary', 'numbers']),
    });
    const config = readPlaybookDefaults(legacy);
    expect(config.sections).toEqual(['summary', 'numbers']);
    // Playbook store's canonical order applies; numbers comes last.
    const reset = resetPlaybookDefaults(legacy);
    expect(reset).toEqual(defaultPlaybookConfig());
    expect(legacy.getItem(PLAYBOOK_DEFAULTS_KEY)).toBeNull();
    expect(legacy.getItem(PLAYBOOK_CONFIG_GLOBAL_KEY)).toBeNull();
  });

  it('toggles sections without dropping existing order and ignores bad moves', () => {
    const base = defaultPlaybookConfig();
    const off = setPlaybookDefaultSection(base, 'summary', false);
    expect(off.sections).not.toContain('summary');
    const on = setPlaybookDefaultSection(off, 'summary', true);
    expect(on.sections[on.sections.length - 1]).toBe('summary');
    expect(on.sections.filter((s) => s === 'summary')).toHaveLength(1);
    expect(movePlaybookDefaultSection(base, 'summary', -1)).toEqual(base);
    expect(movePlaybookDefaultSection(base, 'numbers', 1)).toEqual(base);
    expect(PLAYBOOK_SECTIONS.length).toBeGreaterThan(5);
  });
});

describe('Advisor defaults + dismissals', () => {
  it('writes, reads and resets filter prefs', () => {
    const storage = new MemoryStorage();
    expect(readAdvisorDefaults(storage)).toEqual({ modeledOnly: false, hiddenCategories: [], scope: 'all' });
    const saved = writeAdvisorDefaults({ modeledOnly: true, hiddenCategories: ['verify', 'bogus' as never], scope: 'team' }, storage);
    expect(saved).toEqual({ modeledOnly: true, hiddenCategories: ['verify'], scope: 'team' });
    expect(readAdvisorDefaults(storage)).toEqual(saved);
    expect(storage.getItem(ADVISOR_PREFS_KEY)).toBeTruthy();
    expect(resetAdvisorDefaults(storage)).toEqual({ modeledOnly: false, hiddenCategories: [], scope: 'all' });
    expect(storage.getItem(ADVISOR_PREFS_KEY)).toBeNull();
  });

  it('toggles hidden categories without duplicates', () => {
    const base = { modeledOnly: false, hiddenCategories: [] as ('fix' | 'improve' | 'verify')[], scope: 'all' as const };
    const hidden = toggleAdvisorHiddenCategory(base, 'fix', true);
    expect(hidden.hiddenCategories).toEqual(['fix']);
    expect(toggleAdvisorHiddenCategory(hidden, 'fix', true).hiddenCategories).toEqual(['fix']);
    expect(toggleAdvisorHiddenCategory(hidden, 'fix', false).hiddenCategories).toEqual([]);
  });

  it('counts and clears per-build dismissals only', () => {
    const storage = new MemoryStorage({
      [`${ADVISOR_DISMISSED_PREFIX}build_1`]: JSON.stringify(['h1', 'h2']),
      [`${ADVISOR_DISMISSED_PREFIX}build_2`]: JSON.stringify(['h3']),
      [ADVISOR_PREFS_KEY]: JSON.stringify({ modeledOnly: true }),
      other: 'keep',
    });
    expect(readAdvisorDismissalStats(storage)).toEqual({ buildCount: 2, hashCount: 3 });
    const removed = clearAdvisorDismissals(storage);
    expect(removed).toEqual([`${ADVISOR_DISMISSED_PREFIX}build_1`, `${ADVISOR_DISMISSED_PREFIX}build_2`]);
    expect(readAdvisorDismissalStats(storage)).toEqual({ buildCount: 0, hashCount: 0 });
    expect(storage.getItem(ADVISOR_PREFS_KEY)).toBeTruthy();
    expect(storage.getItem('other')).toBe('keep');
  });
});

describe('Compare defaults', () => {
  const plan = {
    version: 1 as const,
    mode: 'custom' as const,
    picks: [{ kind: 'dummy' as const }, { kind: 'enemy-attack' as const }],
    gateDifficulty: 2,
  };

  it('sanitises defaults and stores picks/scenario sets in local keys', () => {
    const storage = new MemoryStorage();
    expect(readCompareDefaults(storage)).toEqual({ version: 1, scenarioMode: 'auto', baseMode: 'sim', baseSettings: null });
    const written = writeCompareDefaults({ scenarioMode: 'custom', baseMode: 'custom' }, storage);
    expect(written.baseMode).toBe('sim'); // no baseSettings -> custom base rejected
    expect(readCompareDefaults(storage).baseMode).toBe('sim');
    expect(JSON.parse(storage.getItem(COMPARE_DEFAULTS_KEY) ?? '{}').scenarioMode).toBe('custom');

    expect(readCompareDefaultPicks(storage)).toEqual([]);
    const picks = writeCompareDefaultPicks([' mine:b1 ', 'bad', 'mine:b1', 'lib:shared:1'], storage);
    expect(picks).toEqual(['mine:b1', 'lib:shared:1']);
    expect(readCompareDefaultPicks(storage)).toEqual(picks);
    writeCompareDefaultPicks([], storage);
    expect(storage.getItem(COMPARE_DEFAULT_PICKS_KEY)).toBeNull();

    expect(readCompareDefaultSet(storage)).toBeNull();
    writeCompareDefaultSet(plan, storage);
    expect(readCompareDefaultSet(storage)).toEqual(plan);
    writeCompareDefaultSet(null, storage);
    expect(storage.getItem(COMPARE_DEFAULT_SET_KEY)).toBeNull();
  });

  it('captures the current session picks/set as defaults and applies them back to a session', () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    expect(readCompareSessionSummary(session)).toEqual({ picksCount: 0, hasSet: false, setMode: null, scenarioCount: 0 });
    const emptyCapture = captureCompareSessionDefaults(local, session);
    expect(emptyCapture.saved).toBe(false);

    saveComparePicks('global', ['mine:b1', 'lib:shared:2'], session);
    saveCompareScenarioSet('global', plan, session);
    expect(readCompareSessionSummary(session)).toEqual({ picksCount: 2, hasSet: true, setMode: 'custom', scenarioCount: 2 });

    const captured = captureCompareSessionDefaults(local, session);
    expect(captured.saved).toBe(true);
    expect(captured.defaults.scenarioMode).toBe('custom');
    expect(captured.picks).toEqual(['mine:b1', 'lib:shared:2']);
    expect(captured.scenarioSet?.picks).toHaveLength(2);
    expect(readCompareDefaultPicks(local)).toEqual(['mine:b1', 'lib:shared:2']);
    expect(readCompareDefaultSet(local)?.gateDifficulty).toBe(2);

    // New session receives the saved defaults.
    const nextSession = new MemoryStorage();
    const applied = applyCompareDefaultsToSession(local, nextSession);
    expect(applied).toEqual({ picks: 2, scenarioSet: true });
    expect(loadComparePicks('global', nextSession)).toEqual(['mine:b1', 'lib:shared:2']);
    expect(loadCompareScenarioSet('global', nextSession)?.plan?.mode).toBe('custom');

    // Auto mode applies picks but clears the session set.
    writeCompareDefaults({ scenarioMode: 'auto' }, local);
    const autoSession = new MemoryStorage();
    saveCompareScenarioSet('global', plan, autoSession);
    const appliedAuto = applyCompareDefaultsToSession(local, autoSession);
    expect(appliedAuto).toEqual({ picks: 2, scenarioSet: false });
    expect(loadCompareScenarioSet('global', autoSession)).toBeNull();
  });

  it('clears saved picks/sets (local + session) while keeping base settings', () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    writeCompareDefaults({ scenarioMode: 'custom', baseMode: 'custom', baseSettings: { ...DEFAULT_SIM_OPTIONS, level: 250 } }, local);
    writeCompareDefaultPicks(['mine:b1'], local);
    writeCompareDefaultSet(plan, local);
    saveComparePicks('global', ['mine:b1'], session);
    saveComparePicks('build:b1', ['lib:x'], session);
    saveCompareScenarioSet('global', plan, session);
    session.setItem('other.session', 'keep');

    const removed = clearCompareSavedPicksAndSets(local, session);
    expect(removed).not.toContain(COMPARE_DEFAULTS_KEY);
    expect(local.getItem(COMPARE_DEFAULT_PICKS_KEY)).toBeNull();
    expect(local.getItem(COMPARE_DEFAULT_SET_KEY)).toBeNull();
    expect(readCompareDefaultPicks(local)).toEqual([]);
    expect(readCompareDefaultSet(local)).toBeNull();
    const defaults = readCompareDefaults(local);
    expect(defaults.scenarioMode).toBe('auto');
    expect(defaults.baseMode).toBe('custom');
    expect(defaults.baseSettings?.level).toBe(250); // base settings preserved
    expect(removed).toContain(COMPARE_DEFAULT_PICKS_KEY);
    expect(removed).toContain(COMPARE_DEFAULT_SET_KEY);
    expect(removed).toContain(`${COMPARE_PICKS_PREFIX}global`);
    expect(removed).toContain(`${COMPARE_PICKS_PREFIX}build:b1`);
    expect(removed).toContain(`${COMPARE_SET_PREFIX}global`);
    expect(session.getItem('other.session')).toBe('keep');
  });

  it('resolves Sim vs custom base settings, copies Sim into custom base and resets all Compare keys', () => {
    const local = new MemoryStorage();
    writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 321, horizon: 9 }, local);
    expect(resolveCompareBaseDefaults(local)).toEqual({
      mode: 'sim',
      options: normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, level: 321, horizon: 9 }),
    });
    const copied = copySimDefaultsToCompareBase(local);
    expect(copied.baseMode).toBe('custom');
    expect(copied.baseSettings?.level).toBe(321);
    expect(resolveCompareBaseDefaults(local).mode).toBe('custom');
    // Custom base is normalised on write too.
    writeCompareDefaults({ baseMode: 'custom', baseSettings: { ...DEFAULT_SIM_OPTIONS, horizon: 99 } }, local);
    expect(resolveCompareBaseDefaults(local).options.horizon).toBe(20);

    writeCompareDefaultPicks(['mine:b1'], local);
    writeCompareDefaultSet(plan, local);
    const reset = resetCompareDefaults(local);
    expect(reset).toEqual({ version: 1, scenarioMode: 'auto', baseMode: 'sim', baseSettings: null });
    expect(local.getItem(COMPARE_DEFAULTS_KEY)).toBeNull();
    expect(local.getItem(COMPARE_DEFAULT_PICKS_KEY)).toBeNull();
    expect(local.getItem(COMPARE_DEFAULT_SET_KEY)).toBeNull();
  });

  it('resolves Compare launch defaults from Sim/custom base, scenario mode, picks and set', () => {
    const local = new MemoryStorage();
    expect(resolveCompareDefaults(local)).toEqual({
      baseMode: 'sim',
      baseSettings: normalizeSimOptions(DEFAULT_SIM_OPTIONS),
      scenarioMode: 'auto',
      defaultPicks: [],
      defaultSet: null,
    });

    writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 111, horizon: 7 }, local);
    writeCompareDefaultPicks(['mine:b1', 'lib:shared:1'], local);
    writeCompareDefaultSet(plan, local);
    const pickOnly = resolveCompareDefaults(local);
    expect(pickOnly.baseMode).toBe('sim');
    expect(pickOnly.baseSettings.level).toBe(111);
    expect(pickOnly.scenarioMode).toBe('auto');
    expect(pickOnly.defaultSet).toBeNull();
    expect(pickOnly.defaultPicks).toEqual(['mine:b1', 'lib:shared:1']);

    writeCompareDefaults({ scenarioMode: 'custom' }, local);
    const customSet = resolveCompareDefaults(local);
    expect(customSet.scenarioMode).toBe('custom');
    expect(customSet.defaultSet).toEqual(plan);

    writeCompareDefaults({ baseMode: 'custom', baseSettings: { ...DEFAULT_SIM_OPTIONS, level: 222 } }, local);
    const customBase = resolveCompareDefaults(local);
    expect(customBase.baseMode).toBe('custom');
    expect(customBase.baseSettings.level).toBe(222);
    expect(customBase.scenarioMode).toBe('custom');

    // Custom mode without a usable set falls back to auto.
    const noSet = new MemoryStorage();
    writeCompareDefaults({ scenarioMode: 'custom' }, noSet);
    expect(resolveCompareDefaults(noSet).scenarioMode).toBe('auto');
    expect(resolveCompareDefaults(noSet).defaultSet).toBeNull();
  });
});
