import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { StorageLike } from '../../lib/playbookStore';
import type { BackupStorage } from '../../lib/backup';
import { BUILDS_STORAGE_KEY } from '../../lib/backup';
import { normalizeAccountLimits } from '../../lib/accountApi';
import { applyBackup, estimateAppDataBytes, exportBackup, validateBackup } from '../../lib/backup';
import { normalizeSimOptions } from '../../lib/sim/settings';
import { DEFAULT_SIM_OPTIONS, type SimOptions } from '../../lib/sim/types';
import { OPTIMIZER_GOAL_PRESETS as SHARED_GOAL_PRESETS } from '../../lib/sim/optimizerPresets';
import { OPTIMIZE_JOBS_KEY } from '../../lib/optimizeJobsCore';
import { OPTIMIZE_PRESETS_KEY, saveOptimizePreset } from '../../lib/optimizeStore';
import { saveComparePicks, loadComparePicks } from '../../lib/compare';
import { loadCompareScenarioSet, saveCompareScenarioSet } from '../../lib/compareShare';
import { defaultPlaybookConfig, PLAYBOOK_SECTIONS } from '../../lib/playbookStore';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY,
  COMPARE_DEFAULTS_KEY, COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX, OPTIMIZE_CONFIG_GLOBAL_KEY,
  PLAYBOOK_CONFIG_GLOBAL_KEY, PLAYBOOK_DEFAULTS_KEY, REPLAY_SPEED_STORAGE_KEY, SIM_OPTIONS_KEY,
  LEGACY_SIM_OPTIONS_KEY, OPTIMIZER_GOAL_PRESETS, applyCompareDefaultsToSession, applyGlobalOptimizePreset,
  applyOptimizerGoalPreset, applyPlaybookDefaultPreset, captureCompareSessionDefaults, clearAdvisorDismissals,
  clearCompareSavedPicksAndSets, copySimDefaultsToCompareBase, defaultGlobalOptimizeConfig,
  deleteGlobalOptimizePreset, listGlobalOptimizePresets, movePlaybookDefaultSection, normalizeGlobalOptimizeConfig,
  readAdvisorDefaults, readAdvisorDismissalStats, readCompareDefaultPicks, readCompareDefaultSet,
  readCompareDefaults, readCompareSessionSummary, readGlobalOptimizeConfig, readPlaybookDefaults,
  readReplayDefaults, readSimDefaults, resetAdvisorDefaults, resetCompareDefaults, resetGlobalOptimizeConfig,
  resetPlaybookDefaults, resetReplayDefaults, resetSimDefaults, resolveCompareBaseDefaults,
  resolveCompareDefaults, saveGlobalOptimizePreset, setPlaybookDefaultSection, toggleAdvisorHiddenCategory,
  writeAdvisorDefaults, writeCompareDefaultPicks, writeCompareDefaultSet, writeCompareDefaults,
  writeGlobalOptimizeConfig, writePlaybookDefaults, writeReplayDefaults, writeSimDefaults,
} from './settingsDefaults';
import {
  APP_SHELL_CACHE_PREFIX, ESTIMATED_LOCAL_STORAGE_QUOTA_BYTES, ESTIMATED_LOCAL_STORAGE_QUOTA_CHARS,
  EXPORT_REMINDER_DAYS, EXPORT_REMINDER_MS, LAST_EXPORT_KEY, SPRITE_CACHE_PREFIX, browserPersistStatusLabel,
  buildIdbStorageStats, canRequestPersistentStorage, classifyIdbStorageKey, clearLocalStorageGroup,
  clearSessionStorage, clearSpriteCaches, clearTableGroup, classifyLocalStorageKey, getBrowserStorageManager,
  mergeStorageBreakdownWithIdb, mergeStorageSnapshots, readAppShellCacheNames, readBrowserPersistStatus,
  readBrowserStorageEstimate, readExportReminder, readIdbStorageStats, readLastExport, readLocalStorageUsage,
  readSessionStorageStats, readSpriteCacheNames, readStorageBreakdown, readStorageGroupStats, readTableGroupStats,
  requestPersistentStorage, resetSettingsKeepBuilds, restoreStorageSnapshot, snapshotAllLocalPrefKeys,
  snapshotAllSessionKeys, snapshotLocalKeys, snapshotSessionKeys, writeLastExport,
  type CacheStorageLike, type StorageManagerLike,
} from './settingsDataTools';
import { freeSpaceSafely } from '../../lib/storageCleanup';
import { idbEntries, idbSet, resetIdbStoreForTests } from '../../lib/idbStore';
import {
  createBuildsSnapshot, createMemoryBuildsBackend, listBuildsSnapshots, replaceAllBuildsInDb,
  resetBuildsIdbForTests, setBuildsIdbBackendForTests, type BuildsSnapshot,
} from '../../lib/buildsIdb';
import { BrowserStorageCard, InstallAppCard, SnapshotsList, persistStatusExplanation } from './storageCards';
import {
  AUTO_PERSIST_MAX_ATTEMPTS_PER_LOAD, STORAGE_PERSIST_ASKED_KEY, INSTALL_HINT_DISMISSED_KEY,
  detectInstallPlatform, dismissInstallHint, ensureAutoPersistenceBoot, getAutoPersistSnapshot,
  getInstallHintContent, getInstallPromptSnapshot, getInstallPromptState, initInstallPromptCapture,
  isInstallHintDismissed, maybeAutoRequestPersistence, promptInstallApp, readPersistAsked,
  resetAutoPersistenceForTests, resetInstallPromptCaptureForTests, resetInstallPromptForTests,
  retryAutoPersistence, shouldShowInstallHintBanner, subscribeAutoPersist,
  type BeforeInstallPromptEventLike,
} from '../../lib/storageHints';
import {
  deriveSaveIndicator, latestSaveTimestamp, readJournalSummary, readSaveIndicatorFromStorage, summarizeJournal,
} from '../../lib/saveStatus';
import {
  buildCloudHealthRows, buildStorageHealthTiles, cloudDailyLine, persistenceModeLabel, summarizeCloudUsage,
} from './storageHealth';
import {
  autoBackupStateCopy, buildCloudUsageRows, describeCloudStatus, formatRelativeTime, formatResetsAt,
  listCloudFailures, trashExpiryLabel, trashItemActive, versionMetaLabel, type CloudStatusLineInput,
} from '../account/accountHelpers';
import { writeBuildsJournalTab, clearBuildsJournal, readBuildsPriorStateMarker, writeBuildsPriorStateMarker } from '../../lib/buildsJournal';
import type { Build } from '../../lib/types';
import {
  BUILDS_JOURNAL_KEY, BUILDS_STATE_MARKER_KEY, CORRUPT_BUILDS_BACKUP_KEY, IDB_OPTIMIZE_JOBS_KEY,
  IDB_RECEIPT_SNAPSHOT_PREFIX,
} from '../../lib/storageKeys';
import { cleanupLegacyStorage } from '../../lib/storageCleanup';
import { runCommandPaletteBackupExport } from '../command/commandBackup';
import { FAVORITES_KEY, OPTIMIZE_RESULT_GLOBAL_KEY, PLAYBOOK_PROGRESS_PREFIX, PLAYBOOK_SNAPSHOT_PREFIX, RECENTS_KEY } from './settingsDefaults';
import {
  DEFAULT_SETTINGS_SECTION, SETTINGS_GROUPS, SETTINGS_LAST_SECTION_KEY, SETTINGS_SECTION_ALIASES,
  SETTINGS_SECTION_IDS, SETTINGS_SECTIONS, normalizeSettingsSection, readSettingsSectionFromSearch,
  readStoredSettingsSection, resolveSettingsSection, settingsGroupLabel, settingsSectionDomId,
  settingsSectionLabel, settingsSectionPath, writeStoredSettingsSection,
} from './settingsSections';
import { SETTINGS_SEARCH_FIELDS, highlightParts, searchSettings, tokenizeSettingsQuery } from './settingsSearch';
import { WORKBENCH_SHORTCUTS, matchWorkbenchShortcut } from '../workbench/workbenchHelpers';
import {
  GLOBAL_SHORTCUT_DEFS, isContextMenuKey, matchGlobalHotkey, type HotkeyContext, type HotkeyEventLike,
} from '../../lib/hotkeys';
import {
  PICKER_ACTION_KEYCAPS, PICKER_NAV_KEYCAPS, isPickerNavKey, matchPickerKey, pickerNavTarget,
  type PickerKeyInput,
} from '../../lib/pickerKeys';
import { SHORTCUT_GROUPS, SHORTCUT_OVERLAY_GROUPS, SHORTCUT_OVERLAY_GROUP_IDS } from './shortcutsData';
import {
  backupSummaryLine, buildNamesPreview, formatBackupDate, formatBytes, formatDateTime, pluralize, readLocalStats,
} from './settingsUtils';
import {
  SaveChipButton, handleSavePopoverKeyDown, isSavePopoverOutsidePointer, navigateToStorageHealth,
  saveChipAriaLabel, shouldFocusSavePopover, toggleSavePopover, type SavePopoverKeyEvent,
} from './SaveChip';
import { SaveStatusDialog, buildSaveStatusPanelModel } from './SaveStatusPopover';

class MemoryStorage implements StorageLike, BackupStorage {
  data = new Map<string, string>();
  constructor(initial: Record<string, string> = {}) {
    for (const [key, value] of Object.entries(initial)) this.data.set(key, value);
  }
  get length(): number { return this.data.size; }
  key(i: number): string | null { return Array.from(this.data.keys())[i] ?? null; }
  getItem(key: string): string | null { return this.data.has(key) ? this.data.get(key)! : null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
  keys(): string[] { return Array.from(this.data.keys()).sort(); }
}

const BUILD_KEY = 'siralim-atlas.builds.v1';
const API_VOTE_KEY = 'siralim-atlas.iru.votes.v1:12';
const API_PENDING_KEY = 'siralim-atlas.iru.pending.v1';

function seededLocal(): MemoryStorage {
  return new MemoryStorage({
    [BUILD_KEY]: JSON.stringify([{ id: 'b1' }, { id: 'b2' }]),
    [SIM_OPTIONS_KEY]: '{"level":100}',
    [REPLAY_SPEED_STORAGE_KEY]: '2',
    [OPTIMIZE_CONFIG_GLOBAL_KEY]: '{"version":1}',
    [OPTIMIZE_PRESETS_KEY]: '[]',
    [OPTIMIZE_RESULT_GLOBAL_KEY]: '{}',
    'atlas.optimize.config.build.b1.v1': '{}',
    [PLAYBOOK_DEFAULTS_KEY]: '[]',
    [PLAYBOOK_CONFIG_GLOBAL_KEY]: '{}',
    [`${PLAYBOOK_PROGRESS_PREFIX}b1.v1`]: '{"steps":[]}',
    [ADVISOR_PREFS_KEY]: '{}',
    [`${ADVISOR_DISMISSED_PREFIX}b1`]: '["h"]',
    [COMPARE_DEFAULTS_KEY]: '{"version":1}',
    [COMPARE_DEFAULT_PICKS_KEY]: '["mine:b1"]',
    [COMPARE_DEFAULT_SET_KEY]: '{}',
    [FAVORITES_KEY]: '{"creatures":["creature:1"]}',
    [RECENTS_KEY]: '[]',
    'siralim.atlas.picker.recents.creature': '["creature:1"]',
    'siralim-atlas.submissions.v1': '[]',
    'siralim-atlas.submit-draft.v1': '{}',
    'siralim-atlas.submit-drafts.v2': '{"b1":{}}',
    'siralim.atlas.home.view': 'cards',
    [LAST_EXPORT_KEY]: '2026-12-22T09:30:00.000Z',
    [API_VOTE_KEY]: '{"savedAt":1,"data":{}}',
    [API_PENDING_KEY]: '{"savedAt":1,"data":{"pending":[]}}',
    unrelated: 'keep',
  });
}

function seededSession(): MemoryStorage {
  return new MemoryStorage({
    [`${COMPARE_PICKS_PREFIX}global`]: '["mine:b1"]',
    [`${COMPARE_PICKS_PREFIX}build:b1`]: '[]',
    [`${COMPARE_SET_PREFIX}global`]: '{}',
    [`${PLAYBOOK_SNAPSHOT_PREFIX}b1`]: '{}',
    'siralim-atlas.numbers.scenario.v1:b1': '{}',
    'siralim.atlas.wb.specSkipped.b1': '1',
    'siralim.atlas.wb.slotClipboard': '{"slot":1}',
    unrelated: 'keep',
  });
}

describe('Sim, replay and optimizer defaults', () => {
  it('clamps/normalises Sim defaults, reads legacy v1 and resets while syncing optimizer snapshot', () => {
    const storage = new MemoryStorage();
    expect(readSimDefaults(storage)).toEqual(normalizeSimOptions(DEFAULT_SIM_OPTIONS));
    const raw = {
      ...DEFAULT_SIM_OPTIONS, level: 0, horizon: 99, gearMode: 'bogus',
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: true },
      scenario: 'realm', realmDepth: 0,
    } as unknown as SimOptions;
    const saved = writeSimDefaults(raw, storage);
    expect(saved).toMatchObject({
      level: 1, horizon: 20, gearMode: 'benchmark', scenario: 'realm', realmDepth: 1,
      baseline: { guildBonuses: true, mastery: false, knowledge: true, personality: true },
    });
    expect(JSON.parse(storage.getItem(SIM_OPTIONS_KEY) ?? '{}')).toEqual(saved);
    expect(readSimDefaults(storage)).toEqual(saved);

    const next: SimOptions = {
      ...DEFAULT_SIM_OPTIONS, level: 420, horizon: 7, gearMode: 'max', scenario: 'boss',
      baseline: { guildBonuses: true, mastery: true, knowledge: false, personality: true },
    };
    expect(readSimDefaults(storage)).toEqual(saved);
    const nextSaved = writeSimDefaults(next, storage);
    expect(nextSaved.level).toBe(420);
    expect(readSimDefaults(storage)).toEqual(nextSaved);
    const legacy = new MemoryStorage({ [LEGACY_SIM_OPTIONS_KEY]: JSON.stringify({ level: 55, horizon: 3, gearMode: 'max' }) });
    expect(readSimDefaults(legacy)).toMatchObject({ level: 55, horizon: 3, gearMode: 'max' });

    const resetStore = new MemoryStorage({
      [SIM_OPTIONS_KEY]: JSON.stringify({ level: 999 }),
      [LEGACY_SIM_OPTIONS_KEY]: JSON.stringify({ level: 50 }),
    });
    expect(resetSimDefaults(resetStore)).toEqual(normalizeSimOptions(DEFAULT_SIM_OPTIONS));
    expect(resetStore.getItem(SIM_OPTIONS_KEY)).toBeNull();
    expect(resetStore.getItem(LEGACY_SIM_OPTIONS_KEY)).toBeNull();

    const syncStore = new MemoryStorage();
    writeGlobalOptimizeConfig({ ...defaultGlobalOptimizeConfig(), gearPolicy: 'keep' }, syncStore);
    const updated = writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 333, horizon: 8 }, syncStore);
    const stored = JSON.parse(syncStore.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY) ?? '{}') as { gearPolicy: string; sim: SimOptions };
    expect(stored.gearPolicy).toBe('keep');
    expect(stored.sim).toMatchObject({ level: 333, horizon: 8 });
    expect(updated.level).toBe(333);
    resetSimDefaults(syncStore);
    const afterReset = JSON.parse(syncStore.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY) ?? '{}') as { sim: SimOptions };
    expect(afterReset.sim).toEqual(normalizeSimOptions(DEFAULT_SIM_OPTIONS));
  });

  it('reads/writes/clamps replay speed and resets the stored key', () => {
    const storage = new MemoryStorage();
    expect(readReplayDefaults(storage)).toBe(1);
    expect(writeReplayDefaults(4, storage)).toBe(4);
    expect(storage.getItem(REPLAY_SPEED_STORAGE_KEY)).toBe('4');
    expect(readReplayDefaults(storage)).toBe(4);
    expect(writeReplayDefaults(0.5, storage)).toBe(0.5);
    expect(readReplayDefaults(storage)).toBe(0.5);
    expect(writeReplayDefaults(9, storage)).toBe(1);
    expect(readReplayDefaults(storage)).toBe(1);
    storage.setItem(REPLAY_SPEED_STORAGE_KEY, 'banana');
    expect(readReplayDefaults(storage)).toBe(1);
    storage.setItem(REPLAY_SPEED_STORAGE_KEY, '2');
    expect(readReplayDefaults(storage)).toBe(2);
    expect(resetReplayDefaults(storage)).toBe(1);
    expect(storage.getItem(REPLAY_SPEED_STORAGE_KEY)).toBeNull();
  });

  it('reads/writes global optimizer config with defaults, normalisation and build-scope isolation', () => {
    const storage = new MemoryStorage();
    const config = readGlobalOptimizeConfig(storage);
    expect(config).toMatchObject({
      preset: 'balanced', gearPolicy: 'free', fusionPolicy: 'prefer', specMode: 'lock', hardRd: 240, maxCost: 100000,
    });
    expect(Object.values(config.moves).every((v) => v === false)).toBe(true);
    expect(config.sim).toEqual(normalizeSimOptions(DEFAULT_SIM_OPTIONS));
    expect(config.sim).toMatchObject({ horizon: 20, scenario: 'library', baseline: { personality: true }, gearMode: 'benchmark' });

    const buildKey = 'atlas.optimize.config.build.build_1.v1';
    const store = new MemoryStorage({ [buildKey]: '{"keep":true}' });
    const saved = writeGlobalOptimizeConfig({
      ...defaultGlobalOptimizeConfig(),
      goals: { damage: 999, ttk: -5, survivability: 4, consistency: 3, speed: 2, acquisition: 0, control: 12 },
      presets: [], gearPolicy: 'upgrade', fusionPolicy: 'require-all', partnerPoolScope: 'any', hardRd: 999999, maxCost: -50,
      stageId: 'mid', moves: { ...defaultGlobalOptimizeConfig().moves, gems: false }, preset: 'dodge-control', version: 1,
    } as unknown as ReturnType<typeof defaultGlobalOptimizeConfig>, store);
    expect(saved.goals).toMatchObject({ damage: 10, ttk: 0, control: 10 });
    expect(saved).toMatchObject({ hardRd: 99999, maxCost: 0, gearPolicy: 'upgrade', fusionPolicy: 'require-all', partnerPoolScope: 'any', stageId: 'mid' });
    expect(saved.moves).toMatchObject({ gems: false, roster: false });
    expect(store.getItem(buildKey)).toBe('{"keep":true}');
    expect(store.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBeTruthy();
    expect(readGlobalOptimizeConfig(store)).toEqual(saved);
  });

  it('applies goal presets, objective/survival round-trips and migrates v4.1 preset ids', () => {
    const storage = new MemoryStorage();
    writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 250, horizon: 12 }, storage);
    const base = readGlobalOptimizeConfig(storage);
    const neverDie = applyOptimizerGoalPreset(base, 'never-die');
    expect(neverDie).toMatchObject({ preset: 'never-die', goals: { worstSurvival: 10, survivability: 8 } });
    expect(neverDie.sim).toMatchObject({ objective: 'no-loss', survivalTurns: 5 });
    expect(OPTIMIZER_GOAL_PRESETS.find((p) => p.id === 'never-die')?.tagline).toContain('zero deaths');
    expect(OPTIMIZER_GOAL_PRESETS.every((p) => p.tagline.length > 10 && p.sacrifices.length > 3)).toBe(true);
    expect(OPTIMIZER_GOAL_PRESETS).toBe(SHARED_GOAL_PRESETS);
    const turn0 = applyOptimizerGoalPreset(neverDie, 'turn0-clear');
    expect(turn0).toMatchObject({ preset: 'turn0-clear', goals: { ttk: 10, damage: 9 }, sim: { objective: 'clear' } });
    expect(applyOptimizerGoalPreset(turn0, 'not-a-preset').preset).toBe('custom');

    const survivalConfig = normalizeGlobalOptimizeConfig({
      ...base, sim: { ...base.sim, objective: 'survival', survivalTurns: 17 },
    }, base);
    expect(survivalConfig.sim).toMatchObject({ objective: 'survival', survivalTurns: 17 });
    const survNever = applyOptimizerGoalPreset(survivalConfig, 'never-die');
    expect(survNever.sim).toMatchObject({ objective: 'no-loss', survivalTurns: 5 });
    expect(applyOptimizerGoalPreset(survNever, 'balanced').sim).toMatchObject({ objective: 'clear', survivalTurns: 5 });
    expect(applyOptimizerGoalPreset(survivalConfig, 'turn0-clear').sim).toMatchObject({ objective: 'clear', survivalTurns: 5 });
    expect(applyOptimizerGoalPreset(survivalConfig, 'dot-attrition').sim).toMatchObject({ objective: 'clear', survivalTurns: 5 });

    const saved = writeGlobalOptimizeConfig(neverDie, storage);
    expect(saved.sim).toMatchObject({ objective: 'no-loss', survivalTurns: 5, level: 250, horizon: 12 });
    const readBack = readGlobalOptimizeConfig(storage);
    expect(readBack).toMatchObject({ preset: 'never-die', goals: { worstSurvival: 10 } });
    expect(readBack.sim).toMatchObject({ objective: 'no-loss', survivalTurns: 5, level: 250, horizon: 12 });
    writeGlobalOptimizeConfig(applyOptimizerGoalPreset(readBack, 'balanced'), storage);
    expect(readGlobalOptimizeConfig(storage).sim).toMatchObject({ objective: 'clear', survivalTurns: 5, level: 250, horizon: 12 });
    const customSurvival = normalizeGlobalOptimizeConfig({
      ...readBack, preset: 'custom', sim: { ...readBack.sim, objective: 'survival', survivalTurns: 12 },
    }, readBack);
    writeGlobalOptimizeConfig(customSurvival, storage);
    expect(readGlobalOptimizeConfig(storage).sim).toMatchObject({ objective: 'survival', survivalTurns: 12, level: 250, horizon: 12 });

    const migrate = (preset: string) => normalizeGlobalOptimizeConfig({
      ...defaultGlobalOptimizeConfig(), preset,
      goals: { damage: 10, ttk: 4, survivability: 1, consistency: 1, speed: 1, acquisition: 0, control: 2 },
      sim: { ...defaultGlobalOptimizeConfig().sim, objective: 'survival', survivalTurns: 12 },
    }, defaultGlobalOptimizeConfig());
    expect(migrate('damage')).toMatchObject({ preset: 'boss-killer', goals: { damage: 9, ttk: 8, worstSurvival: 2 }, sim: { objective: 'clear', survivalTurns: 5 } });
    expect(migrate('safe')).toMatchObject({ preset: 'never-die', goals: { worstSurvival: 10 }, sim: { objective: 'no-loss', survivalTurns: 5 } });
    expect(migrate('control')).toMatchObject({ preset: 'dodge-control', goals: { control: 8 } });
    expect(migrate('budget')).toMatchObject({ preset: 'balanced', softCost: false, hardRdEnabled: false });
    expect(migrate('never-die').preset).toBe('never-die');
    expect(migrate('custom').preset).toBe('custom');
    expect(migrate('legacy-unknown').preset).toBe('balanced');
    const migratedStore = new MemoryStorage({ [OPTIMIZE_CONFIG_GLOBAL_KEY]: JSON.stringify({ ...defaultGlobalOptimizeConfig(), preset: 'safe' }) });
    expect(readGlobalOptimizeConfig(migratedStore)).toMatchObject({ preset: 'never-die', sim: { objective: 'no-loss' } });
  });

  it('saves, applies and deletes named presets and resets only the global config key', () => {
    const storage = new MemoryStorage();
    const custom = writeGlobalOptimizeConfig(
      { ...defaultGlobalOptimizeConfig(), preset: 'custom', gearPolicy: 'keep' }, storage,
    );
    const presets = saveGlobalOptimizePreset('  Late game  ', storage, '2026-12-22T00:00:00.000Z');
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe('Late game');
    expect(JSON.parse(storage.getItem(OPTIMIZE_PRESETS_KEY) ?? '[]')[0].config.gearPolicy).toBe('keep');
    expect(listGlobalOptimizePresets(storage)).toHaveLength(1);
    writeGlobalOptimizeConfig({ ...custom, gearPolicy: 'free' }, storage);
    expect(applyGlobalOptimizePreset('late GAME', storage)?.gearPolicy).toBe('keep');
    expect(readGlobalOptimizeConfig(storage).gearPolicy).toBe('keep');
    expect(applyGlobalOptimizePreset('missing', storage)).toBeNull();
    expect(deleteGlobalOptimizePreset('Late game', storage)).toEqual([]);

    const resetStore = new MemoryStorage();
    saveOptimizePreset('Keep me', { ...defaultGlobalOptimizeConfig(), gearPolicy: 'upgrade' }, resetStore);
    writeGlobalOptimizeConfig({ ...defaultGlobalOptimizeConfig(), gearPolicy: 'keep' }, resetStore);
    expect(resetGlobalOptimizeConfig(resetStore).gearPolicy).toBe('free');
    expect(resetStore.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBeNull();
    expect(listGlobalOptimizePresets(resetStore)).toHaveLength(1);
  });
});

describe('Playbook, advisor and compare defaults', () => {
  it('round-trips Playbook defaults, reads legacy section lists, resets and toggles sections', () => {
    const storage = new MemoryStorage();
    expect(readPlaybookDefaults(storage)).toEqual(defaultPlaybookConfig());
    const compact = applyPlaybookDefaultPreset(defaultPlaybookConfig(), 'compact');
    const moved = movePlaybookDefaultSection(compact, 'summary', 1);
    const toggled = setPlaybookDefaultSection(moved, 'notes', true);
    const saved = writePlaybookDefaults({
      ...toggled, pageSize: 'letter', margins: 'narrow', colorMode: 'ink', hideCompleted: true,
      detail: { ...toggled.detail, printTicks: true },
    }, storage);
    expect(saved).toMatchObject({
      pageSize: 'letter', margins: 'narrow', colorMode: 'ink', hideCompleted: true,
      detail: { ...saved.detail, printTicks: true },
    });
    expect(saved.sections).toContain('notes');
    expect(saved.sections[0]).toBe('overview');
    expect(readPlaybookDefaults(storage)).toEqual(saved);
    expect(JSON.parse(storage.getItem(PLAYBOOK_DEFAULTS_KEY) ?? '[]')).toEqual(saved.sections);
    expect(storage.getItem(PLAYBOOK_CONFIG_GLOBAL_KEY)).toBeTruthy();

    const legacy = new MemoryStorage({ [PLAYBOOK_DEFAULTS_KEY]: JSON.stringify(['summary', 'numbers']) });
    expect(readPlaybookDefaults(legacy).sections).toEqual(['summary', 'numbers']);
    expect(resetPlaybookDefaults(legacy)).toEqual(defaultPlaybookConfig());
    expect(legacy.getItem(PLAYBOOK_DEFAULTS_KEY)).toBeNull();
    expect(legacy.getItem(PLAYBOOK_CONFIG_GLOBAL_KEY)).toBeNull();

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

  it('persists advisor prefs, toggles categories uniquely and clears per-build dismissals only', () => {
    const storage = new MemoryStorage();
    expect(readAdvisorDefaults(storage)).toEqual({ modeledOnly: false, hiddenCategories: [], scope: 'all' });
    const saved = writeAdvisorDefaults({ modeledOnly: true, hiddenCategories: ['verify', 'bogus' as never], scope: 'team' }, storage);
    expect(saved).toEqual({ modeledOnly: true, hiddenCategories: ['verify'], scope: 'team' });
    expect(readAdvisorDefaults(storage)).toEqual(saved);
    expect(storage.getItem(ADVISOR_PREFS_KEY)).toBeTruthy();
    expect(resetAdvisorDefaults(storage)).toEqual({ modeledOnly: false, hiddenCategories: [], scope: 'all' });
    expect(storage.getItem(ADVISOR_PREFS_KEY)).toBeNull();
    const base = { modeledOnly: false, hiddenCategories: [] as ('fix' | 'improve' | 'verify')[], scope: 'all' as const };
    const hidden = toggleAdvisorHiddenCategory(base, 'fix', true);
    expect(hidden.hiddenCategories).toEqual(['fix']);
    expect(toggleAdvisorHiddenCategory(hidden, 'fix', true).hiddenCategories).toEqual(['fix']);
    expect(toggleAdvisorHiddenCategory(hidden, 'fix', false).hiddenCategories).toEqual([]);

    const seeded = new MemoryStorage({
      [`${ADVISOR_DISMISSED_PREFIX}build_1`]: JSON.stringify(['h1', 'h2']),
      [`${ADVISOR_DISMISSED_PREFIX}build_2`]: JSON.stringify(['h3']),
      [ADVISOR_PREFS_KEY]: JSON.stringify({ modeledOnly: true }),
      other: 'keep',
    });
    expect(readAdvisorDismissalStats(seeded)).toEqual({ buildCount: 2, hashCount: 3 });
    expect(clearAdvisorDismissals(seeded)).toEqual([`${ADVISOR_DISMISSED_PREFIX}build_1`, `${ADVISOR_DISMISSED_PREFIX}build_2`]);
    expect(readAdvisorDismissalStats(seeded)).toEqual({ buildCount: 0, hashCount: 0 });
    expect(seeded.getItem(ADVISOR_PREFS_KEY)).toBeTruthy();
    expect(seeded.getItem('other')).toBe('keep');
  });

  it('sanitises Compare defaults/picks/sets and resolves base settings plus resets', () => {
    const plan = {
      version: 1 as const, mode: 'custom' as const,
      picks: [{ kind: 'dummy' as const }, { kind: 'enemy-attack' as const }], gateDifficulty: 2,
    };
    const storage = new MemoryStorage();
    expect(readCompareDefaults(storage)).toEqual({ version: 1, scenarioMode: 'auto', baseMode: 'sim', baseSettings: null });
    const written = writeCompareDefaults({ scenarioMode: 'custom', baseMode: 'custom' }, storage);
    expect(written.baseMode).toBe('sim');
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

    const baseStore = new MemoryStorage();
    writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 321, horizon: 9 }, baseStore);
    expect(resolveCompareBaseDefaults(baseStore)).toEqual({
      mode: 'sim', options: normalizeSimOptions({ ...DEFAULT_SIM_OPTIONS, level: 321, horizon: 9 }),
    });
    const copied = copySimDefaultsToCompareBase(baseStore);
    expect(copied).toMatchObject({ baseMode: 'custom', baseSettings: { level: 321 } });
    expect(resolveCompareBaseDefaults(baseStore).mode).toBe('custom');
    writeCompareDefaults({ baseMode: 'custom', baseSettings: { ...DEFAULT_SIM_OPTIONS, horizon: 99 } }, baseStore);
    expect(resolveCompareBaseDefaults(baseStore).options.horizon).toBe(20);
    writeCompareDefaultPicks(['mine:b1'], baseStore);
    writeCompareDefaultSet(plan, baseStore);
    expect(resetCompareDefaults(baseStore)).toEqual({ version: 1, scenarioMode: 'auto', baseMode: 'sim', baseSettings: null });
    expect(baseStore.getItem(COMPARE_DEFAULTS_KEY)).toBeNull();
    expect(baseStore.getItem(COMPARE_DEFAULT_PICKS_KEY)).toBeNull();
    expect(baseStore.getItem(COMPARE_DEFAULT_SET_KEY)).toBeNull();
  });

  it('captures/applies Compare session defaults, clears saved picks/sets and resolves launch defaults', () => {
    const plan = {
      version: 1 as const, mode: 'custom' as const,
      picks: [{ kind: 'dummy' as const }, { kind: 'enemy-attack' as const }], gateDifficulty: 2,
    };
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    expect(readCompareSessionSummary(session)).toEqual({ picksCount: 0, hasSet: false, setMode: null, scenarioCount: 0 });
    expect(captureCompareSessionDefaults(local, session).saved).toBe(false);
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
    const nextSession = new MemoryStorage();
    expect(applyCompareDefaultsToSession(local, nextSession)).toEqual({ picks: 2, scenarioSet: true });
    expect(loadComparePicks('global', nextSession)).toEqual(['mine:b1', 'lib:shared:2']);
    expect(loadCompareScenarioSet('global', nextSession)?.plan?.mode).toBe('custom');
    writeCompareDefaults({ scenarioMode: 'auto' }, local);
    const autoSession = new MemoryStorage();
    saveCompareScenarioSet('global', plan, autoSession);
    expect(applyCompareDefaultsToSession(local, autoSession)).toEqual({ picks: 2, scenarioSet: false });
    expect(loadCompareScenarioSet('global', autoSession)).toBeNull();

    const clearLocal = new MemoryStorage();
    const clearSession = new MemoryStorage();
    writeCompareDefaults({ scenarioMode: 'custom', baseMode: 'custom', baseSettings: { ...DEFAULT_SIM_OPTIONS, level: 250 } }, clearLocal);
    writeCompareDefaultPicks(['mine:b1'], clearLocal);
    writeCompareDefaultSet(plan, clearLocal);
    saveComparePicks('global', ['mine:b1'], clearSession);
    saveComparePicks('build:b1', ['lib:x'], clearSession);
    saveCompareScenarioSet('global', plan, clearSession);
    clearSession.setItem('other.session', 'keep');
    const removed = clearCompareSavedPicksAndSets(clearLocal, clearSession);
    expect(removed).not.toContain(COMPARE_DEFAULTS_KEY);
    expect(clearLocal.getItem(COMPARE_DEFAULT_PICKS_KEY)).toBeNull();
    expect(clearLocal.getItem(COMPARE_DEFAULT_SET_KEY)).toBeNull();
    expect(readCompareDefaults(clearLocal)).toMatchObject({ scenarioMode: 'auto', baseMode: 'custom', baseSettings: { level: 250 } });
    expect(removed).toEqual(expect.arrayContaining([
      COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY, `${COMPARE_PICKS_PREFIX}global`,
      `${COMPARE_PICKS_PREFIX}build:b1`, `${COMPARE_SET_PREFIX}global`,
    ]));
    expect(clearSession.getItem('other.session')).toBe('keep');

    const launch = new MemoryStorage();
    expect(resolveCompareDefaults(launch)).toEqual({
      baseMode: 'sim', baseSettings: normalizeSimOptions(DEFAULT_SIM_OPTIONS), scenarioMode: 'auto', defaultPicks: [], defaultSet: null,
    });
    writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 111, horizon: 7 }, launch);
    writeCompareDefaultPicks(['mine:b1', 'lib:shared:1'], launch);
    writeCompareDefaultSet(plan, launch);
    const pickOnly = resolveCompareDefaults(launch);
    expect(pickOnly).toMatchObject({ baseMode: 'sim', scenarioMode: 'auto', defaultSet: null });
    expect(pickOnly.baseSettings.level).toBe(111);
    expect(pickOnly.defaultPicks).toEqual(['mine:b1', 'lib:shared:1']);
    writeCompareDefaults({ scenarioMode: 'custom' }, launch);
    expect(resolveCompareDefaults(launch)).toMatchObject({ scenarioMode: 'custom', defaultSet: plan });
    writeCompareDefaults({ baseMode: 'custom', baseSettings: { ...DEFAULT_SIM_OPTIONS, level: 222 } }, launch);
    expect(resolveCompareDefaults(launch)).toMatchObject({ baseMode: 'custom', baseSettings: { level: 222 }, scenarioMode: 'custom' });
    const noSet = new MemoryStorage();
    writeCompareDefaults({ scenarioMode: 'custom' }, noSet);
    expect(resolveCompareDefaults(noSet)).toMatchObject({ scenarioMode: 'auto', defaultSet: null });
  });
});

describe('settings sections, search, shortcuts and helpers', () => {
  it('defines settings groups/sections, clean copy, searchable metadata and shortcut tables', () => {
    expect(SETTINGS_GROUPS.map((g) => [g.id, g.label])).toEqual([['play', 'Play'], ['data', 'Data'], ['app', 'App']]);
    expect(SETTINGS_SECTIONS.map((s) => [s.id, s.label, s.group])).toEqual([
      ['sim', 'Sim & replay', 'play'], ['optimize', 'Optimize', 'play'], ['playbook', 'Playbook', 'play'],
      ['advisor', 'Advisor', 'play'], ['compare', 'Compare', 'play'], ['storage', 'Storage & backup', 'data'],
      ['account', 'Account & sync', 'data'], ['shortcuts', 'Shortcuts', 'app'], ['about', 'About & updates', 'app'],
    ]);
    expect(SETTINGS_SECTION_IDS).toEqual(['sim', 'optimize', 'playbook', 'advisor', 'compare', 'storage', 'account', 'shortcuts', 'about']);
    expect(settingsSectionLabel('storage')).toBe('Storage & backup');
    expect(settingsGroupLabel('app')).toBe('App');
    expect(settingsSectionDomId('sim')).toBe('settings-sec-sim');
    const copy = SETTINGS_SECTIONS.map((s) => `${s.label} ${s.description} ${s.keywords.join(' ')}`).join(' ');
    expect(copy).not.toMatch(/Local workspace|Data backup|Data tools|App & updates/);
    expect(copy).not.toMatch(/atlas\.|siralim-atlas\.|siralim\.atlas\./);
    for (const section of SETTINGS_SECTIONS) {
      const fields = SETTINGS_SEARCH_FIELDS[section.id];
      expect(fields.length).toBeGreaterThan(0);
      expect(new Set(fields.map((f) => f.id)).size).toBe(fields.length);
    }

    expect(SHORTCUT_GROUPS.map((g) => g.id)).toEqual(['global', 'builder', 'picker', 'list', 'codex', 'replay']);
    expect(SHORTCUT_OVERLAY_GROUP_IDS).toEqual(['global', 'builder', 'picker', 'list']);
    expect(SHORTCUT_OVERLAY_GROUPS.map((g) => g.label)).toEqual(['Global', 'Workbench', 'Pickers', 'Lists']);
    for (const group of SHORTCUT_GROUPS) {
      expect(group.label.length).toBeGreaterThan(0);
      expect(group.rows.length).toBeGreaterThan(0);
      for (const row of group.rows) {
        expect(row.keys.length).toBeGreaterThan(0);
        expect(row.keys.every((k) => k.trim().length > 0)).toBe(true);
        expect(row.description.trim().length).toBeGreaterThan(0);
      }
    }
    const builder = SHORTCUT_GROUPS.find((g) => g.id === 'builder')!;
    const derived = WORKBENCH_SHORTCUTS.map((s) => ({ keys: [...s.keys], description: s.label }));
    expect(builder.rows.slice(0, derived.length)).toEqual(derived);
    const builderText = builder.rows.flatMap((r) => r.keys).join(' ');
    for (const key of ['[', ']', 'Alt+C', 'Alt+V', 'Ctrl/⌘+Z', 'Ctrl/⌘+Y', '↑', 'F10', 'Ctrl/⌘+Enter']) expect(builderText).toContain(key);
    expect(builder.rows.some((r) => r.keys.includes('?'))).toBe(false);
    const allKeys = (id: string) => SHORTCUT_GROUPS.find((g) => g.id === id)!.rows.flatMap((r) => r.keys);
    expect(allKeys('global')).toEqual(expect.arrayContaining(['Ctrl/⌘+K', 'Ctrl/⌘+,', 'Alt+R', '?', 'Esc']));
    expect(allKeys('picker')).toEqual(expect.arrayContaining(['↑', '↓', 'Home', 'End', 'PgUp', 'PgDn', 'Enter', 'Alt+Enter', 'Shift+F10', 'ContextMenu', 'Esc']));
    expect(allKeys('list')).toEqual(expect.arrayContaining(['↑', '↓', 'Enter', 'F2', 'Shift+F10', 'Right-click', 'Esc']));
    expect(allKeys('codex')).toEqual(expect.arrayContaining(['/', '[', ']', '←', '→', 'Home', 'End']));
    expect(allKeys('replay')).toEqual(expect.arrayContaining(['←', '→', '↑', '↓', 'Space', 'Home']));
  });

  it('keeps the overlay reference and shortcut handlers consistent in both directions', () => {
    const allKeys = (id: string) => SHORTCUT_GROUPS.find((g) => g.id === id)!.rows.flatMap((r) => r.keys);
    const globalCtx: HotkeyContext = { typing: false, modalOpen: false, pickerOpen: false };
    const ev = (patch: Partial<HotkeyEventLike>): HotkeyEventLike => ({
      key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...patch,
    });

    // Global: rows come from GLOBAL_SHORTCUT_DEFS, and every def id is reachable by matchGlobalHotkey
    // from the exact keycaps shown (plus Esc handled by overlays).
    const globalRows = SHORTCUT_GROUPS.find((g) => g.id === 'global')!.rows;
    const globalDefRows = globalRows.filter((r) => !r.keys.includes('Esc'));
    expect(globalDefRows).toEqual(GLOBAL_SHORTCUT_DEFS.map((d) => ({ keys: [...d.keys], description: d.description })));
    expect(globalRows.some((r) => r.keys.length === 1 && r.keys[0] === 'Esc')).toBe(true);
    const globalActions = new Set<string>();
    for (const def of GLOBAL_SHORTCUT_DEFS) {
      const events: HotkeyEventLike[] = def.id === 'palette'
        ? [ev({ key: 'k', ctrlKey: true }), ev({ key: 'K', metaKey: true })]
        : def.id === 'settings'
          ? [ev({ key: ',', ctrlKey: true }), ev({ key: ',', metaKey: true })]
          : def.id === 'riddle'
            ? [ev({ key: 'r', altKey: true }), ev({ key: 'R', altKey: true }), ev({ key: '®', code: 'KeyR', altKey: true })]
            : [ev({ key: '?', shiftKey: true })];
      for (const event of events) {
        const action = matchGlobalHotkey(event, globalCtx);
        expect(action, `${def.id} ${JSON.stringify(event)}`).toBe(def.id);
        if (action) globalActions.add(action);
      }
    }
    expect([...globalActions].sort()).toEqual(GLOBAL_SHORTCUT_DEFS.map((d) => d.id).sort());
    // Unlisted keys/mods must not trigger any global action.
    for (const bad of [
      ev({ key: '?', shiftKey: true, ctrlKey: true }), ev({ key: 'r', altKey: true, ctrlKey: true }),
      ev({ key: 'k', ctrlKey: true, shiftKey: true }), ev({ key: '?', shiftKey: true, repeat: true }),
    ]) expect(matchGlobalHotkey(bad, globalCtx)).toBeNull();

    // Workbench: every WORKBENCH_SHORTCUTS row is derived from the handler table and every id
    // is reachable by matchWorkbenchShortcut from its displayed keycaps (2-way).
    const workbenchIds = new Set(WORKBENCH_SHORTCUTS.map((s) => s.id));
    const reachable = new Set<string>();
    for (const evt of [
      ev({ key: '[' }), ev({ key: 'ArrowLeft', altKey: true }),
      ev({ key: ']' }), ev({ key: 'ArrowRight', altKey: true }),
      ev({ key: 'c', altKey: true }), ev({ key: 'ç', code: 'KeyC', altKey: true }),
      ev({ key: 'v', altKey: true }), ev({ key: '√', code: 'KeyV', altKey: true }),
      ev({ key: 'z', ctrlKey: true }), ev({ key: 'z', metaKey: true }),
      ev({ key: 'z', ctrlKey: true, shiftKey: true }), ev({ key: 'Z', metaKey: true, shiftKey: true }),
      ev({ key: 'y', ctrlKey: true }), ev({ key: 'y', metaKey: true }),
    ]) {
      const action = matchWorkbenchShortcut(evt);
      if (action) reachable.add(action);
    }
    expect([...reachable].sort()).toEqual([...workbenchIds].sort());

    // Context menus: Shift+F10 / ContextMenu trigger helper matches the listed keycaps.
    expect(isContextMenuKey(ev({ key: 'F10', shiftKey: true }))).toBe(true);
    expect(isContextMenuKey(ev({ key: 'ContextMenu' }))).toBe(true);
    expect(isContextMenuKey(ev({ key: 'ContextMenu', code: 'ContextMenu' }))).toBe(true);
    expect(isContextMenuKey(ev({ key: 'F10' }))).toBe(false);
    expect(isContextMenuKey(ev({ key: 'F10', shiftKey: true, ctrlKey: true }))).toBe(false);

    // Pickers: every PickerNavKey is shown via PICKER_NAV_KEYCAPS and every listed keycap maps
    // to a matchPickerKey intent (2-way, no missing/extra keys).
    const pickerKeys = allKeys('picker');
    const expectedPickerKeys = new Set<string>([
      ...Object.values(PICKER_NAV_KEYCAPS),
      PICKER_ACTION_KEYCAPS.choose,
      PICKER_ACTION_KEYCAPS.useNext,
      ...PICKER_ACTION_KEYCAPS.menu,
      PICKER_ACTION_KEYCAPS.escape,
    ]);
    expect(new Set(pickerKeys)).toEqual(expectedPickerKeys);
    const basePicker: PickerKeyInput = {
      key: '', onSearch: false, onRow: false, nativeControl: false, interactive: false,
    };
    expect(Object.keys(PICKER_NAV_KEYCAPS).sort()).toEqual(['ArrowDown', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp']);
    for (const [key, cap] of Object.entries(PICKER_NAV_KEYCAPS)) {
      expect(isPickerNavKey(key)).toBe(true);
      expect(pickerKeys).toContain(cap);
      const intent = matchPickerKey({ ...basePicker, key });
      expect(intent).toEqual({ type: 'nav', key, fromSearch: false });
      expect(pickerNavTarget(key, 5, 12)).not.toBeNull();
    }
    expect(matchPickerKey({ ...basePicker, key: 'Home', onSearch: true })).toBeNull();
    expect(matchPickerKey({ ...basePicker, key: 'End', onSearch: true })).toBeNull();
    expect(matchPickerKey({ ...basePicker, key: 'ArrowDown', nativeControl: true })).toBeNull();
    expect(matchPickerKey({ ...basePicker, key: 'Enter', onSearch: true })).toEqual({ type: 'choose', useNext: false });
    expect(matchPickerKey({ ...basePicker, key: 'Enter', altKey: true, onSearch: true })).toEqual({ type: 'choose', useNext: true });
    expect(matchPickerKey({ ...basePicker, key: 'Enter', onRow: true, interactive: true })).toEqual({ type: 'choose', useNext: false });
    expect(matchPickerKey({ ...basePicker, key: 'Enter', interactive: true })).toBeNull();
    expect(matchPickerKey({ ...basePicker, key: 'Enter', repeat: true, onSearch: true })).toBeNull();
    expect(matchPickerKey({ ...basePicker, key: 'Escape' })).toEqual({ type: 'escape' });
    expect(matchPickerKey({ ...basePicker, key: 'Escape', repeat: true })).toBeNull();
    expect(matchPickerKey({ ...basePicker, key: 'Escape', defaultPrevented: true })).toBeNull();
    expect(matchPickerKey({ ...basePicker, key: 'F10', shiftKey: true, onSearch: true })).toEqual({ type: 'menu' });
    expect(matchPickerKey({ ...basePicker, key: 'ContextMenu', onRow: true })).toEqual({ type: 'menu' });
    expect(matchPickerKey({ ...basePicker, key: 'F10', shiftKey: true, nativeControl: true })).toBeNull();
    expect(matchPickerKey({ ...basePicker, key: 'ArrowDown', ctrlKey: true })).toBeNull();
    expect(matchPickerKey({ ...basePicker, key: 'ArrowDown', isComposing: true })).toBeNull();

    // Lists: the listed keycaps are exactly the keyboard affordances documented for lists.
    expect(new Set(allKeys('list'))).toEqual(new Set([
      '↑', '↓', 'Enter', 'F2', 'Home', 'End', 'Shift+F10', 'ContextMenu', 'Right-click', 'Long-press', '←', '→', 'Esc',
    ]));
  });

  it('normalizes section aliases, deep links, resolution precedence and stored section', () => {
    expect(normalizeSettingsSection('storage')).toBe('storage');
    expect(normalizeSettingsSection(' SIM ')).toBe('sim');
    expect(normalizeSettingsSection('optimizer')).toBe('optimize');
    expect(normalizeSettingsSection('backup')).toBe('storage');
    expect(normalizeSettingsSection('tools')).toBe('storage');
    expect(normalizeSettingsSection('app')).toBe('about');
    expect(normalizeSettingsSection('updates')).toBe('about');
    expect(normalizeSettingsSection('nope')).toBeNull();
    expect(normalizeSettingsSection('')).toBeNull();
    expect(normalizeSettingsSection(null)).toBeNull();
    expect(SETTINGS_SECTION_ALIASES.backup).toBe('storage');
    expect(readSettingsSectionFromSearch('?section=storage')).toEqual({ raw: 'storage', section: 'storage' });
    expect(readSettingsSectionFromSearch('foo=1&section=sim')).toEqual({ raw: 'sim', section: 'sim' });
    expect(readSettingsSectionFromSearch('?section=backup')).toEqual({ raw: 'backup', section: 'storage' });
    expect(readSettingsSectionFromSearch('')).toEqual({ raw: null, section: null });
    expect(readSettingsSectionFromSearch('?section=bogus')).toEqual({ raw: 'bogus', section: null });
    expect(settingsSectionPath('optimize')).toBe('/settings?section=optimize');
    expect(settingsSectionPath('storage')).toBe('/settings?section=storage');
    expect(DEFAULT_SETTINGS_SECTION).toBe('storage');
    expect(resolveSettingsSection('sim', 'about')).toEqual({ section: 'sim', source: 'query' });
    expect(resolveSettingsSection(null, 'compare')).toEqual({ section: 'compare', source: 'stored' });
    expect(resolveSettingsSection(null, null)).toEqual({ section: 'storage', source: 'default' });
    const storage = new MemoryStorage();
    expect(readStoredSettingsSection(storage)).toBeNull();
    writeStoredSettingsSection(storage, 'shortcuts');
    expect(storage.getItem(SETTINGS_LAST_SECTION_KEY)).toBe('shortcuts');
    expect(readStoredSettingsSection(storage)).toBe('shortcuts');
    storage.setItem(SETTINGS_LAST_SECTION_KEY, 'optimizer');
    expect(readStoredSettingsSection(storage)).toBe('optimize');
    storage.setItem(SETTINGS_LAST_SECTION_KEY, 'bogus');
    expect(readStoredSettingsSection(storage)).toBeNull();
    expect(readStoredSettingsSection(null)).toBeNull();
    expect(() => writeStoredSettingsSection(null, 'sim')).not.toThrow();
  });

  it('searches settings fields/sections, handles empty/unknown queries and highlights literal tokens', () => {
    expect(tokenizeSettingsQuery('   ')).toEqual([]);
    for (const q of ['', '   ']) {
      const result = searchSettings(q);
      expect(result).toMatchObject({ active: false, matches: [], sectionIds: [], totalFields: 0 });
    }
    const backup = searchSettings('backup');
    expect(backup.active).toBe(true);
    expect(backup.sectionIds).toContain('storage');
    const storageMatch = backup.matches.find((m) => m.section.id === 'storage')!;
    expect(storageMatch.fields.map((f) => f.label)).toEqual(expect.arrayContaining(['Export backup', 'Import backup']));
    expect(storageMatch.fields.map((f) => f.label)).not.toContain('Saved builds');
    expect(storageMatch.fields.map((f) => f.label)).not.toContain('Protect storage');
    expect(searchSettings('persistent storage').matches.find((m) => m.section.id === 'storage')?.fields.map((f) => f.label))
      .toContain('Storage protection');
    expect(searchSettings('replay speed')).toMatchObject({ sectionIds: ['sim'] });
    expect(searchSettings('replay speed').matches[0].fields.map((f) => f.label)).toContain('Replay speed');
    expect(searchSettings('api cache')).toMatchObject({ sectionIds: ['storage'] });
    expect(searchSettings('api cache').matches[0].fields.map((f) => f.label)).toContain('API cache');
    expect(searchSettings('ctrl k')).toMatchObject({ sectionIds: ['shortcuts'] });
    expect(searchSettings('ctrl k').matches[0].fields.map((f) => f.label)).toContain('Command palette');
    expect(searchSettings('version').sectionIds).toContain('about');
    const aboutMatch = searchSettings('version').matches.find((m) => m.section.id === 'about')!;
    expect(aboutMatch.fields.map((f) => f.label)).toContain('Version');
    const multi = searchSettings('storage export');
    expect(multi).toMatchObject({ sectionIds: ['storage'] });
    expect(multi.matches[0].fields.map((f) => f.label)).toContain('Export backup');
    expect(multi.totalFields).toBeGreaterThan(0);
    expect(searchSettings('zzzznotasetting')).toMatchObject({ active: true, matches: [], sectionIds: [], totalFields: 0 });

    expect(highlightParts('Export backup', 'backup')).toEqual([
      { text: 'Export ', match: false }, { text: 'backup', match: true },
    ]);
    expect(highlightParts('Export backup', 'EXPORT')).toEqual([
      { text: 'Export', match: true }, { text: ' backup', match: false },
    ]);
    expect(highlightParts('Storage & backup', 'storage backup').filter((p) => p.match).map((p) => p.text)).toEqual(['Storage', 'backup']);
    expect(highlightParts('Sim & replay', '')).toEqual([{ text: 'Sim & replay', match: false }]);
    expect(highlightParts('', 'sim')).toEqual([]);
    expect(highlightParts('Ctrl/⌘+K', 'Ctrl/⌘+K')).toEqual([{ text: 'Ctrl/⌘+K', match: true }]);
    expect(highlightParts('a.b', '.')).toEqual([
      { text: 'a', match: false }, { text: '.', match: true }, { text: 'b', match: false },
    ]);
  });

  it('formats byte sizes, counts, dates, import summaries and local stats safely', () => {
    expect(formatBytes(0)).toBe('0 KB');
    expect(formatBytes(Number.NaN)).toBe('0 KB');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(48 * 1024)).toBe('48 KB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.5 MB');
    expect(pluralize(1, 'build')).toBe('1 build');
    expect(pluralize(0, 'build')).toBe('0 builds');
    expect(pluralize(3, 'preference')).toBe('3 preferences');
    expect(pluralize(2, 'entry', 'entries')).toBe('2 entries');
    expect(formatBackupDate('2026-12-22T09:30:00.000Z')).toBe('2026-12-22');
    expect(formatBackupDate('not-a-date')).toBe('not-a-date');
    const local = new Date(2026, 11, 22, 9, 5, 0);
    expect(formatDateTime(local.toISOString())).toBe('2026-12-22 09:05');
    expect(formatDateTime(null)).toBe('Never');
    expect(formatDateTime(undefined)).toBe('Never');
    expect(formatDateTime('not-a-date')).toBe('not-a-date');
    expect(backupSummaryLine({ builds: 1, prefCount: 4 })).toBe('1 build · 4 preferences');
    expect(backupSummaryLine({ builds: 0, prefCount: 0 })).toBe('0 builds · 0 preferences');
    expect(buildNamesPreview([])).toBe('');
    expect(buildNamesPreview(['Alpha', 'Beta'])).toBe('Alpha, Beta');
    expect(buildNamesPreview(['A', 'B', 'C', 'D'], 3)).toBe('A, B, C +1 more');

    expect(readLocalStats(null)).toEqual({ prefCount: 0, bytes: 0 });
    const storage = new MemoryStorage({
      [BUILDS_STORAGE_KEY]: '[]',
      'siralim-atlas.codex.favorites.v1': '{}',
      'atlas.sim.options.v2': '{"a":1}',
      'unrelated.key': 'x'.repeat(500),
    });
    const stats = readLocalStats(storage);
    expect(stats.prefCount).toBe(2);
    expect(stats.bytes).toBe((
      (BUILDS_STORAGE_KEY.length + 2) + ('siralim-atlas.codex.favorites.v1'.length + 2) + ('atlas.sim.options.v2'.length + 7)
    ) * 2);
    const hostile: BackupStorage = {
      length: 3,
      key: () => { throw new Error('blocked'); },
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(readLocalStats(hostile)).toEqual({ prefCount: 0, bytes: 0 });
  });
});

describe('settings storage data tools', () => {
  it('groups local storage keys into rows and keeps API cache separate from app data estimates', () => {
    const empty = readStorageBreakdown(null);
    expect(empty).toMatchObject({ totalKeys: 0, totalBytes: 0, prefCount: 0, buildCount: 0 });
    expect(empty.rows.map((r) => r.id)).toEqual([
      'builds', 'sim', 'optimizer', 'playbook', 'advisor', 'compare', 'codex', 'picker', 'submissions',
      'corruptBackup', 'account', 'other', 'apiCache',
    ]);
    const storage = seededLocal();
    const breakdown = readStorageBreakdown(storage);
    const byId = Object.fromEntries(breakdown.rows.map((r) => [r.id, r]));
    expect(byId.builds).toMatchObject({ count: 1, keys: [BUILD_KEY] });
    expect(breakdown.buildCount).toBe(2);
    expect(byId.sim.count).toBe(2);
    expect(byId.optimizer.count).toBe(4);
    expect(byId.playbook.count).toBe(3);
    expect(byId.advisor.count).toBe(2);
    expect(byId.compare.count).toBe(3);
    expect(byId.codex.count).toBe(2);
    expect(byId.picker.count).toBe(1);
    expect(byId.submissions.count).toBe(3);
    expect(byId.other.keys).toEqual(['siralim.atlas.home.view', LAST_EXPORT_KEY].sort());
    expect(byId.apiCache.keys).toEqual([API_PENDING_KEY, API_VOTE_KEY].sort());
    expect(breakdown.totalKeys).toBe(25);
    expect(breakdown.prefCount).toBe(22);
    const cacheBytes = ([API_VOTE_KEY, API_PENDING_KEY]).reduce((sum, key) => (
      sum + (key.length + (storage.getItem(key)?.length ?? 0)) * 2
    ), 0);
    expect(breakdown.totalBytes - estimateAppDataBytes(storage)).toBe(cacheBytes);
    expect(breakdown.totalBytes).toBeGreaterThan(0);
  });

  it('classifies keys, handles hostile/missing storage and reads group stats', () => {
    expect(classifyLocalStorageKey(API_VOTE_KEY)).toBe('apiCache');
    expect(classifyLocalStorageKey('siralim-atlas.iru.pending.v1')).toBe('apiCache');
    expect(classifyLocalStorageKey('siralim-atlas.iru.ballots.v1:sub_1')).toBe('account');
    expect(classifyLocalStorageKey('siralim-atlas.iru.auth.v1')).toBe('account');
    expect(classifyLocalStorageKey('siralim-atlas.iru.cloudSync.v1')).toBe('account');
    expect(classifyLocalStorageKey('atlas.sim.options.v2')).toBe('sim');
    expect(classifyLocalStorageKey('unrelated')).toBeNull();
    const hostile: BackupStorage = {
      length: 4,
      key: () => { throw new Error('blocked'); },
      getItem: () => { throw new Error('blocked'); },
      setItem: () => {},
      removeItem: () => {},
    };
    const breakdown = readStorageBreakdown(hostile);
    expect(breakdown).toMatchObject({ totalKeys: 0, totalBytes: 0 });
    expect(readSessionStorageStats(hostile)).toEqual({ count: 0, bytes: 0, keys: [] });
    expect(clearTableGroup('codex', hostile, hostile)).toEqual([]);
    expect(readStorageGroupStats('codex', null, null)).toEqual({ count: 0, bytes: 0, keys: [] });
    expect(readSessionStorageStats(null)).toEqual({ count: 0, bytes: 0, keys: [] });
    expect(clearLocalStorageGroup('codex', null)).toEqual([]);
    expect(clearSessionStorage(null)).toEqual([]);
    expect(resetSettingsKeepBuilds(null)).toEqual([]);

    const local = seededLocal();
    const session = seededSession();
    expect(readStorageGroupStats('optimizer', local).count).toBe(4);
    expect(readTableGroupStats('session', local, session).count).toBe(7);
    expect(readTableGroupStats('apiCache', local, session).count).toBe(2);
    expect(readSessionStorageStats(session).keys).toContain('siralim.atlas.wb.slotClipboard');
    expect(readStorageGroupStats('codex', null).count).toBe(0);
  });

  it('clears each local table group without touching other groups, Playbook/Compare session state or builds', () => {
    const local = seededLocal();
    expect(clearTableGroup('codex', local, null)).toEqual([FAVORITES_KEY, RECENTS_KEY].sort());
    expect(local.getItem(FAVORITES_KEY)).toBeNull();
    expect(local.getItem(SIM_OPTIONS_KEY)).not.toBeNull();
    const picker = seededLocal();
    expect(clearTableGroup('picker', picker, null)).toEqual(['siralim.atlas.picker.recents.creature']);
    expect(picker.getItem('siralim.atlas.picker.recents.creature')).toBeNull();
    const opt = seededLocal();
    expect(clearTableGroup('optimizer', opt, null)).toEqual([
      OPTIMIZE_CONFIG_GLOBAL_KEY, OPTIMIZE_PRESETS_KEY, OPTIMIZE_RESULT_GLOBAL_KEY, 'atlas.optimize.config.build.b1.v1',
    ].sort());
    expect(opt.getItem(OPTIMIZE_PRESETS_KEY)).toBeNull();
    expect(opt.getItem(SIM_OPTIONS_KEY)).not.toBeNull();
    const adv = seededLocal();
    expect(clearTableGroup('advisor', adv, null)).toEqual([ADVISOR_PREFS_KEY, `${ADVISOR_DISMISSED_PREFIX}b1`].sort());
    const subs = seededLocal();
    expect(clearTableGroup('submissions', subs, null)).toEqual([
      'siralim-atlas.submissions.v1', 'siralim-atlas.submit-draft.v1', 'siralim-atlas.submit-drafts.v2',
    ].sort());
    expect(subs.getItem('siralim.atlas.home.view')).toBe('cards');

    const pbLocal = seededLocal();
    const pbSession = seededSession();
    expect(clearTableGroup('playbook', pbLocal, pbSession)).toEqual([
      PLAYBOOK_CONFIG_GLOBAL_KEY, PLAYBOOK_DEFAULTS_KEY, `${PLAYBOOK_PROGRESS_PREFIX}b1.v1`,
    ].sort());
    expect(pbSession.getItem(`${PLAYBOOK_SNAPSHOT_PREFIX}b1`)).toBe('{}');
    expect(pbLocal.getItem(COMPARE_DEFAULTS_KEY)).not.toBeNull();
    expect(clearTableGroup('compare', pbLocal, pbSession)).toEqual([
      COMPARE_DEFAULTS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY,
    ].sort());
    expect(pbSession.getItem(`${COMPARE_PICKS_PREFIX}global`)).not.toBeNull();

    const apiLocal = seededLocal();
    const apiSession = seededSession();
    expect(clearTableGroup('apiCache', apiLocal, apiSession)).toEqual([API_PENDING_KEY, API_VOTE_KEY].sort());
    expect(apiLocal.getItem(BUILD_KEY)).not.toBeNull();
    expect(apiLocal.getItem(LAST_EXPORT_KEY)).not.toBeNull();
    expect(readTableGroupStats('apiCache', apiLocal, apiSession).count).toBe(0);
    expect(clearSessionStorage(apiSession)).toHaveLength(7);
    expect([...apiSession.data.keys()]).toEqual(['unrelated']);

    const other = seededLocal();
    expect(clearTableGroup('other', other, null)).toEqual(['siralim.atlas.home.view', LAST_EXPORT_KEY].sort());
    expect(other.getItem(BUILD_KEY)).not.toBeNull();
    expect(other.getItem(ADVISOR_PREFS_KEY)).not.toBeNull();
    const builds = seededLocal();
    expect(clearTableGroup('builds', builds, null)).toEqual([BUILD_KEY]);
    expect(builds.getItem(BUILD_KEY)).toBeNull();
    expect(builds.getItem(SIM_OPTIONS_KEY)).not.toBeNull();

    const resetLocal = seededLocal();
    const removed = resetSettingsKeepBuilds(resetLocal);
    expect(removed).toEqual(expect.arrayContaining([SIM_OPTIONS_KEY, FAVORITES_KEY, ADVISOR_PREFS_KEY]));
    expect(removed).not.toContain(BUILD_KEY);
    expect(removed).not.toContain(API_VOTE_KEY);
    expect(removed).not.toContain('unrelated');
    expect(resetLocal.getItem(BUILD_KEY)).not.toBeNull();
    expect(resetLocal.getItem(API_VOTE_KEY)).not.toBeNull();
    expect(resetLocal.getItem(SIM_OPTIONS_KEY)).toBeNull();
    expect(resetLocal.getItem('unrelated')).toBe('keep');
  });

  it('Reset settings keeps the corrupt-builds backup; explicit row Clear still removes it with undo', () => {
    const local = seededLocal();
    local.setItem(CORRUPT_BUILDS_BACKUP_KEY, '[{"broken":');
    local.setItem(SIM_OPTIONS_KEY, '{"level":100}');
    const snapshot = snapshotAllLocalPrefKeys(local);
    expect(Object.keys(snapshot.local)).not.toContain(CORRUPT_BUILDS_BACKUP_KEY);
    const removed = resetSettingsKeepBuilds(local);
    expect(removed).not.toContain(BUILD_KEY);
    expect(removed).not.toContain(CORRUPT_BUILDS_BACKUP_KEY);
    expect(local.getItem(CORRUPT_BUILDS_BACKUP_KEY)).toBe('[{"broken":');
    expect(local.getItem(BUILD_KEY)).not.toBeNull();
    expect(local.getItem(SIM_OPTIONS_KEY)).toBeNull();
    restoreStorageSnapshot(local, null, snapshot);
    expect(local.getItem(SIM_OPTIONS_KEY)).toBe('{"level":100}');
    expect(local.getItem(CORRUPT_BUILDS_BACKUP_KEY)).toBe('[{"broken":');

    const stats = readStorageGroupStats('corruptBackup', local);
    expect(stats.keys).toEqual([CORRUPT_BUILDS_BACKUP_KEY]);
    const rowSnapshot = snapshotLocalKeys(local, stats.keys);
    expect(clearTableGroup('corruptBackup', local, null)).toEqual([CORRUPT_BUILDS_BACKUP_KEY]);
    expect(local.getItem(CORRUPT_BUILDS_BACKUP_KEY)).toBeNull();
    restoreStorageSnapshot(local, null, rowSnapshot);
    expect(local.getItem(CORRUPT_BUILDS_BACKUP_KEY)).toBe('[{"broken":');
  });

  it('captures and restores exact/prefixed local and session snapshots including reset undo', () => {
    const local = new MemoryStorage({ a: '1', b: '2' });
    const snapshot = snapshotLocalKeys(local, ['a', 'missing']);
    local.removeItem('a');
    local.setItem('missing', 'new');
    local.setItem('c', 'keep');
    expect(restoreStorageSnapshot(local, null, snapshot).local).toEqual(['a', 'missing']);
    expect(local.getItem('a')).toBe('1');
    expect(local.getItem('missing')).toBeNull();
    expect(local.getItem('c')).toBe('keep');

    const prefLocal = seededLocal();
    const prefSession = seededSession();
    const prefSnapshot = mergeStorageSnapshots(
      snapshotLocalKeys(prefLocal, [], [ADVISOR_DISMISSED_PREFIX]),
      snapshotSessionKeys(prefSession, [], [COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX]),
    );
    expect(Object.keys(prefSnapshot.local)).toEqual([`${ADVISOR_DISMISSED_PREFIX}b1`]);
    clearLocalStorageGroup('advisor', prefLocal);
    clearSessionStorage(prefSession);
    restoreStorageSnapshot(prefLocal, prefSession, prefSnapshot);
    expect(prefLocal.getItem(`${ADVISOR_DISMISSED_PREFIX}b1`)).toBe('["h"]');
    expect(prefSession.getItem(`${COMPARE_PICKS_PREFIX}global`)).toBe('["mine:b1"]');
    expect(prefSession.getItem('siralim.atlas.wb.slotClipboard')).toBeNull();

    const undoLocal = seededLocal();
    const undoSession = seededSession();
    const localSnapshot = snapshotAllLocalPrefKeys(undoLocal);
    const sessionSnapshot = snapshotAllSessionKeys(undoSession);
    expect(resetSettingsKeepBuilds(undoLocal).length).toBeGreaterThan(0);
    clearSessionStorage(undoSession);
    restoreStorageSnapshot(undoLocal, undoSession, mergeStorageSnapshots(localSnapshot, sessionSnapshot));
    expect(undoLocal.getItem(SIM_OPTIONS_KEY)).toBe('{"level":100}');
    expect(undoLocal.getItem(FAVORITES_KEY)).toBe('{"creatures":["creature:1"]}');
    expect(undoSession.getItem('siralim.atlas.wb.slotClipboard')).toBe('{"slot":1}');
    expect(undoLocal.getItem(BUILD_KEY)).not.toBeNull();

    const simLocal = new MemoryStorage();
    writeSimDefaults({ ...DEFAULT_SIM_OPTIONS, level: 333, horizon: 8 }, simLocal);
    writeReplayDefaults(4, simLocal);
    writeGlobalOptimizeConfig({ ...defaultGlobalOptimizeConfig(), gearPolicy: 'keep' }, simLocal);
    const simSnapshot = snapshotLocalKeys(simLocal, [SIM_OPTIONS_KEY, REPLAY_SPEED_STORAGE_KEY, OPTIMIZE_CONFIG_GLOBAL_KEY]);
    resetSimDefaults(simLocal);
    resetReplayDefaults(simLocal);
    expect(readSimDefaults(simLocal).level).not.toBe(333);
    expect(readReplayDefaults(simLocal)).toBe(1);
    restoreStorageSnapshot(simLocal, null, simSnapshot);
    expect(readSimDefaults(simLocal)).toMatchObject({ level: 333, horizon: 8 });
    expect(readReplayDefaults(simLocal)).toBe(4);
    expect(JSON.parse(simLocal.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY) ?? '{}')).toMatchObject({ gearPolicy: 'keep' });
  });

  it('writes/reads last export timestamps and lists/deletes scoped sprite/app-shell caches', async () => {
    const local = new MemoryStorage();
    expect(readLastExport(local)).toBeNull();
    expect(writeLastExport(local, new Date('2026-12-22T09:30:00.000Z'))).toBe('2026-12-22T09:30:00.000Z');
    expect(local.getItem(LAST_EXPORT_KEY)).toBe('2026-12-22T09:30:00.000Z');
    expect(readLastExport(local)).toBe('2026-12-22T09:30:00.000Z');
    local.setItem(LAST_EXPORT_KEY, 'not-a-date');
    expect(readLastExport(local)).toBeNull();
    expect(readLastExport(null)).toBeNull();
    expect(writeLastExport(null, new Date('2026-12-22T09:30:00.000Z'))).toBe('2026-12-22T09:30:00.000Z');
    expect(writeLastExport(local, 'bad')).toBeNull();

    const store: CacheStorageLike = {
      keys: vi.fn(async () => [
        `${SPRITE_CACHE_PREFIX}-v2`, `${APP_SHELL_CACHE_PREFIX}-v2-http://x`, 'other-cache', `${SPRITE_CACHE_PREFIX}-v1`,
      ]),
      delete: vi.fn(async () => true),
    };
    expect(await readSpriteCacheNames(store)).toEqual([`${SPRITE_CACHE_PREFIX}-v1`, `${SPRITE_CACHE_PREFIX}-v2`]);
    expect(await readAppShellCacheNames(store)).toEqual([`${APP_SHELL_CACHE_PREFIX}-v2-http://x`]);
    expect(await readSpriteCacheNames(null)).toBeNull();
    expect(await readAppShellCacheNames(null)).toBeNull();
    expect(await clearSpriteCaches(null)).toBeNull();
    const deleted: string[] = [];
    const clearStore: CacheStorageLike = {
      keys: vi.fn(async () => [`${SPRITE_CACHE_PREFIX}-v2`, 'workbox-precache-v2-http://x', `${SPRITE_CACHE_PREFIX}-v1`]),
      delete: vi.fn(async (name: string) => { deleted.push(name); return true; }),
    };
    expect(await clearSpriteCaches(clearStore)).toEqual([`${SPRITE_CACHE_PREFIX}-v1`, `${SPRITE_CACHE_PREFIX}-v2`]);
    expect(deleted).toEqual([`${SPRITE_CACHE_PREFIX}-v2`, `${SPRITE_CACHE_PREFIX}-v1`]);
    expect(clearStore.delete).not.toHaveBeenCalledWith('workbox-precache-v2-http://x');
    const failingKeys: CacheStorageLike = { keys: async () => { throw new Error('blocked'); }, delete: async () => true };
    expect(await clearSpriteCaches(failingKeys)).toEqual([]);
    expect(await readSpriteCacheNames(failingKeys)).toEqual([]);
    const failingDelete: CacheStorageLike = { keys: async () => [`${SPRITE_CACHE_PREFIX}-v1`], delete: async () => { throw new Error('nope'); } };
    expect(await clearSpriteCaches(failingDelete)).toEqual([]);
  });

  it('counts and clears persisted optimizer jobs with the optimizer storage row', () => {
    const local = seededLocal();
    local.setItem(OPTIMIZE_JOBS_KEY, '[]');
    expect(classifyLocalStorageKey(OPTIMIZE_JOBS_KEY)).toBe('optimizer');
    expect(readStorageGroupStats('optimizer', local).keys).toContain(OPTIMIZE_JOBS_KEY);
    const removed = clearTableGroup('optimizer', local, null);
    expect(removed).toContain(OPTIMIZE_JOBS_KEY);
    expect(local.getItem(OPTIMIZE_JOBS_KEY)).toBeNull();
    expect(local.getItem(OPTIMIZE_CONFIG_GLOBAL_KEY)).toBeNull();
    expect(local.getItem(OPTIMIZE_PRESETS_KEY)).toBeNull();
  });

  it('shows corrupt backup, localStorage usage meter and IndexedDB stats in the storage breakdown', () => {
    const storage = seededLocal();
    storage.setItem(CORRUPT_BUILDS_BACKUP_KEY, '[{"broken":');
    storage.setItem('unrelated.filler', 'x'.repeat(1000));
    const breakdown = readStorageBreakdown(storage);
    const corrupt = breakdown.rows.find((r) => r.id === 'corruptBackup')!;
    expect(classifyLocalStorageKey(CORRUPT_BUILDS_BACKUP_KEY)).toBe('corruptBackup');
    expect(corrupt.count).toBe(1);
    expect(corrupt.keys).toEqual([CORRUPT_BUILDS_BACKUP_KEY]);
    expect(corrupt.bytes).toBe((CORRUPT_BUILDS_BACKUP_KEY.length + '[{"broken":'.length) * 2);
    expect(breakdown.prefCount).toBe(22);
    expect(clearTableGroup('corruptBackup', storage, null)).toEqual([CORRUPT_BUILDS_BACKUP_KEY]);
    expect(storage.getItem(CORRUPT_BUILDS_BACKUP_KEY)).toBeNull();

    const usage = readLocalStorageUsage(storage);
    let chars = 0;
    for (const key of storage.keys()) chars += key.length + (storage.getItem(key)?.length ?? 0);
    expect(usage).toMatchObject({
      usedChars: chars,
      usedBytes: chars * 2,
      quotaChars: ESTIMATED_LOCAL_STORAGE_QUOTA_CHARS,
      quotaBytes: ESTIMATED_LOCAL_STORAGE_QUOTA_BYTES,
      estimated: true,
    });
    expect(ESTIMATED_LOCAL_STORAGE_QUOTA_CHARS).toBe(5_242_880);
    expect(usage.percent).toBe(Math.round((usage.usedBytes / usage.quotaBytes) * 1000) / 10);
    const emptyUsage = readLocalStorageUsage(null);
    expect(emptyUsage).toMatchObject({ usedChars: 0, usedBytes: 0, percent: 0 });
    const fullUsage = readLocalStorageUsage(new MemoryStorage({ big: 'x'.repeat(ESTIMATED_LOCAL_STORAGE_QUOTA_CHARS) }));
    expect(fullUsage.percent).toBe(100);

    const entries: Array<[string, string]> = [
      [`${IDB_RECEIPT_SNAPSHOT_PREFIX}sub_1`, '{"build":{}}'],
      [`${IDB_RECEIPT_SNAPSHOT_PREFIX}sub_2`, '{}'],
      [IDB_OPTIMIZE_JOBS_KEY, '{"jobs":[]}'],
      ['siralim-atlas.iru.pending.v1', '{}'],
      ['siralim-atlas.iru.votes.v1:1', '{}'],
      ['unrelated', 'x'],
    ];
    expect(classifyIdbStorageKey(entries[0][0])).toBe('submissions');
    expect(classifyIdbStorageKey(IDB_OPTIMIZE_JOBS_KEY)).toBe('optimizer');
    expect(classifyIdbStorageKey('siralim-atlas.iru.pending.v1')).toBe('apiCache');
    expect(classifyIdbStorageKey('receiptless')).toBeNull();
    const idb = buildIdbStorageStats(entries);
    expect(idb.submissions.count).toBe(2);
    expect(idb.optimizer.count).toBe(1);
    expect(idb.apiCache.count).toBe(2);
    expect(idb.totalCount).toBe(5);
    expect(idb.totalBytes).toBeGreaterThan(0);
    const merged = mergeStorageBreakdownWithIdb(readStorageBreakdown(storage), idb);
    const byId = Object.fromEntries(merged.rows.map((r) => [r.id, r]));
    const baseById = Object.fromEntries(readStorageBreakdown(storage).rows.map((r) => [r.id, r]));
    expect(byId.submissions.count).toBe(baseById.submissions.count + 2);
    expect(byId.submissions.bytes).toBe(baseById.submissions.bytes + idb.submissions.bytes);
    expect(byId.optimizer.count).toBe(baseById.optimizer.count + 1);
    expect(byId.apiCache.count).toBe(baseById.apiCache.count + 2);
    expect(merged.totalBytes).toBe(readStorageBreakdown(storage).totalBytes + idb.totalBytes);
    expect(mergeStorageBreakdownWithIdb(readStorageBreakdown(storage), null)).toEqual(readStorageBreakdown(storage));

    // Saved builds moved to IndexedDB: the builds row/size/totals come from the builds DB when
    // the legacy localStorage key is absent, and are not double-counted in fallback mode.
    const buildsStats = { count: 3, bytes: 4242, keys: ['b1', 'b2', 'b3'] };
    const idbWithBuilds = buildIdbStorageStats(entries, buildsStats);
    expect(idbWithBuilds.builds).toEqual(buildsStats);
    expect(idbWithBuilds.totalCount).toBe(8);
    expect(idbWithBuilds.totalBytes).toBe(idb.totalBytes + 4242);
    const idbLocal = seededLocal();
    idbLocal.removeItem(BUILD_KEY);
    const baseNoLegacy = readStorageBreakdown(idbLocal);
    const mergedBuilds = mergeStorageBreakdownWithIdb(baseNoLegacy, idbWithBuilds);
    const buildsRow = mergedBuilds.rows.find((r) => r.id === 'builds')!;
    expect(buildsRow).toMatchObject({ count: 3, bytes: 4242 });
    expect(mergedBuilds.buildCount).toBe(3);
    expect(mergedBuilds.totalBytes).toBe(baseNoLegacy.totalBytes + 4242 + (idb.totalBytes - 0));
    const fallbackLocal = seededLocal();
    const fallbackMerged = mergeStorageBreakdownWithIdb(readStorageBreakdown(fallbackLocal), idbWithBuilds);
    expect(fallbackMerged.rows.find((r) => r.id === 'builds')!.count).toBe(1);
    expect(fallbackMerged.rows.find((r) => r.id === 'builds')!.bytes).toBe(baseById.builds.bytes);
  });

  it('reads builds DB count/size alongside IndexedDB cache stats', async () => {
    resetIdbStoreForTests();
    const backend = createMemoryBuildsBackend();
    setBuildsIdbBackendForTests(backend);
    try {
      const build = { id: 'build_b1', name: 'B1', party: [] } as unknown as Build;
      await replaceAllBuildsInDb(backend, [build], 'fresh');
      await idbSet(`${IDB_RECEIPT_SNAPSHOT_PREFIX}sub_1`, '{}');
      const stats = await readIdbStorageStats();
      expect(stats.builds.count).toBe(1);
      expect(stats.builds.keys).toEqual(['build_b1']);
      expect(stats.builds.bytes).toBeGreaterThan(0);
      expect(stats.submissions.count).toBe(1);
      expect(stats.totalCount).toBe(2);
      expect(stats.totalBytes).toBeGreaterThan(0);
    } finally {
      resetBuildsIdbForTests();
    }
  });

  it('freeSpaceSafely removes legacy/orphan/picker/expired cache data and protects real data', async () => {
    const storage = new MemoryStorage({
      [BUILD_KEY]: JSON.stringify([{ id: 'b1' }]),
      [SIM_OPTIONS_KEY]: '{"level":100}',
      [OPTIMIZE_RESULT_GLOBAL_KEY]: '{"snapshot":{}}',
      'atlas.optimize.result.build.b1.v1': '{"snapshot":{}}',
      'atlas.optimize.jobs.v1': '{"jobs":[]}',
      [API_PENDING_KEY]: '{"data":{}}',
      [API_VOTE_KEY]: '{"data":{}}',
      'siralim-atlas.iru.ballots.v1:sub_1': '{"token":"keep"}',
      'siralim-atlas.iru.auth.v1': '{"token":"auth"}',
      'siralim-atlas.iru.cloudSync.v1': '{"enabled":true}',
      'atlas.optimize.config.build.b1.v1': '{"keep":true}',
      'atlas.optimize.config.build.orphan.v1': '{"drop":true}',
      'atlas.numbers.ticks.b1.v1': '{"v":1,"goals":{"damage":5}}',
      'atlas.numbers.ticks.orphan.v1': '{"v":1,"goals":{"damage":5}}',
      'atlas.playbook.progress.orphan.v1': '{"steps":[]}',
      'atlas.advisor.dismissed.v1.orphan': '[]',
      'atlas.acquisition.ui.orphan.v1': '{}',
      'siralim.atlas.picker.memory.v1.b1.creature': '{}',
      'siralim.atlas.picker.recents.creature': '["creature:1"]',
      [CORRUPT_BUILDS_BACKUP_KEY]: 'corrupt',
      'siralim-atlas.submissions.v1': JSON.stringify([{ id: 'sub_1', title: 'R', slugHint: 'r', createdAt: '2026-01-01T00:00:00.000Z' }]),
      'siralim-atlas.submit-drafts.v2': JSON.stringify({ b1: { title: 'keep' }, orphan: { title: 'drop' } }),
      'siralim-atlas.owner.token.v1': 'secret',
    });
    resetIdbStoreForTests();
    const now = 1_800_000_000_000;
    await idbSet('siralim-atlas.iru.pending.v1', JSON.stringify({ savedAt: now - 10 * 60 * 60 * 1000, data: { pending: [] } }));
    await idbSet('siralim-atlas.iru.votes.v1:1', JSON.stringify({ savedAt: now - 1000, data: {} }));
    await idbSet(IDB_OPTIMIZE_JOBS_KEY, JSON.stringify({
      version: 1, savedAt: now,
      jobs: [{ id: 'done', status: 'done' }, { id: 'paused', status: 'paused' }],
    }));
    await idbSet(`${IDB_RECEIPT_SNAPSHOT_PREFIX}sub_1`, '{"build":{}}');
    const result = await freeSpaceSafely(storage, { knownBuildIds: ['b1'], now });
    expect(result.freedBytes).toBeGreaterThan(0);
    expect(result.freedItems).toBeGreaterThan(0);
    expect(storage.getItem(OPTIMIZE_RESULT_GLOBAL_KEY)).toBeNull();
    expect(storage.getItem('atlas.optimize.result.build.b1.v1')).toBeNull();
    expect(storage.getItem('atlas.optimize.jobs.v1')).toBeNull();
    expect(storage.getItem(API_PENDING_KEY)).toBeNull();
    expect(storage.getItem(API_VOTE_KEY)).toBeNull();
    expect(storage.getItem('atlas.optimize.config.build.orphan.v1')).toBeNull();
    expect(storage.getItem('atlas.numbers.ticks.orphan.v1')).toBeNull();
    expect(storage.getItem('atlas.playbook.progress.orphan.v1')).toBeNull();
    expect(storage.getItem('atlas.advisor.dismissed.v1.orphan')).toBeNull();
    expect(storage.getItem('atlas.acquisition.ui.orphan.v1')).toBeNull();
    expect(storage.getItem('siralim.atlas.picker.memory.v1.b1.creature')).toBeNull();
    for (const key of [
      BUILD_KEY, SIM_OPTIONS_KEY, 'siralim-atlas.iru.ballots.v1:sub_1', 'siralim-atlas.iru.auth.v1',
      'siralim-atlas.iru.cloudSync.v1', 'atlas.optimize.config.build.b1.v1', 'atlas.numbers.ticks.b1.v1',
      'siralim.atlas.picker.recents.creature',
      CORRUPT_BUILDS_BACKUP_KEY, 'siralim-atlas.submissions.v1', 'siralim-atlas.owner.token.v1',
    ]) {
      expect(storage.getItem(key), key).not.toBeNull();
    }
    expect(JSON.parse(storage.getItem('siralim-atlas.submit-drafts.v2')!)).toEqual({ b1: { title: 'keep' } });
    const entries = new Map(await idbEntries());
    expect(entries.has('siralim-atlas.iru.pending.v1')).toBe(false);
    expect(entries.has('siralim-atlas.iru.votes.v1:1')).toBe(true);
    expect(entries.has(`${IDB_RECEIPT_SNAPSHOT_PREFIX}sub_1`)).toBe(true);
    const jobs = JSON.parse(entries.get(IDB_OPTIMIZE_JOBS_KEY)!) as { jobs: Array<{ id: string }> };
    expect(jobs.jobs.map((j) => j.id)).toEqual(['paused']);
    expect(result.removedCacheEntries).toBe(1);
    expect(result.removedJobRecords).toBe(1);
  });
});

describe('v4.7 storage: snapshots, export reminder and browser storage', () => {
  it('marks the last export reminder overdue when never exported or older than 14 days', () => {
    const now = Date.parse('2026-12-29T12:00:00.000Z');
    const empty = new MemoryStorage();
    expect(readExportReminder(empty, now)).toEqual({
      lastExport: null, overdue: true, ageDays: null, warning: 'Never — export a backup',
    });
    expect(EXPORT_REMINDER_DAYS).toBe(14);
    const fresh = new MemoryStorage();
    writeLastExport(fresh, new Date(now - 24 * 60 * 60 * 1000));
    expect(readExportReminder(fresh, now)).toMatchObject({ overdue: false, ageDays: 1, warning: null });
    const boundary = new MemoryStorage();
    writeLastExport(boundary, new Date(now - EXPORT_REMINDER_MS));
    expect(readExportReminder(boundary, now)).toMatchObject({ overdue: false, warning: null });
    const old = new MemoryStorage();
    writeLastExport(old, new Date(now - EXPORT_REMINDER_MS - 1000));
    const reminder = readExportReminder(old, now);
    expect(reminder).toMatchObject({ overdue: true, ageDays: 14, warning: 'Overdue — export a backup' });
    expect(reminder.lastExport).toBe(new Date(now - EXPORT_REMINDER_MS - 1000).toISOString());
    // Exporting updates the timestamp and clears the overdue state.
    writeLastExport(old, new Date(now));
    expect(readExportReminder(old, now)).toMatchObject({ overdue: false, ageDays: 0, warning: null });
    const future = new MemoryStorage();
    writeLastExport(future, new Date(now + 60_000));
    expect(readExportReminder(future, now)).toMatchObject({ overdue: false, ageDays: 0, warning: null });
    expect(readExportReminder(null, now).overdue).toBe(true);
    expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe('2.5 GB');
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.0 GB');
  });

  it('reads browser storage usage/quota and persistent status via navigator.storage', async () => {
    const estimate = vi.fn(async () => ({ usage: 25 * 1024 * 1024, quota: 100 * 1024 * 1024 }));
    const persisted = vi.fn(async () => true);
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { estimate, persisted, persist } });
    try {
      expect(getBrowserStorageManager()).not.toBeNull();
      expect(canRequestPersistentStorage()).toBe(true);
      expect(await readBrowserStorageEstimate()).toEqual({
        supported: true, usageBytes: 25 * 1024 * 1024, quotaBytes: 100 * 1024 * 1024, percent: 25,
      });
      expect(await readBrowserPersistStatus()).toBe('protected');
      expect(await requestPersistentStorage()).toBe('granted');
      expect(persist).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('navigator', {
      storage: {
        estimate: async () => ({ usage: 1024, quota: 0 }),
        persisted: async () => false,
        persist: async () => false,
      },
    });
    try {
      expect(await readBrowserStorageEstimate()).toMatchObject({ supported: true, percent: 0 });
      expect(await readBrowserPersistStatus()).toBe('unprotected');
      expect(await requestPersistentStorage()).toBe('denied');
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('navigator', {
      storage: {
        estimate: async () => { throw new Error('blocked'); },
        persisted: async () => { throw new Error('blocked'); },
        persist: async () => { throw new Error('blocked'); },
      },
    });
    try {
      expect(await readBrowserStorageEstimate()).toEqual({ supported: false, usageBytes: null, quotaBytes: null, percent: null });
      expect(await readBrowserPersistStatus()).toBe('unsupported');
      expect(await requestPersistentStorage()).toBe('denied');
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('navigator', {});
    try {
      expect(getBrowserStorageManager()).toBeNull();
      expect(canRequestPersistentStorage()).toBe(false);
      expect(await readBrowserStorageEstimate()).toEqual({ supported: false, usageBytes: null, quotaBytes: null, percent: null });
      expect(await readBrowserPersistStatus()).toBe('unsupported');
      expect(await requestPersistentStorage()).toBe('unsupported');
    } finally {
      vi.unstubAllGlobals();
    }

    const fake: StorageManagerLike = {
      estimate: async () => ({ usage: 3_000_000_000, quota: 10_000_000_000 }),
      persisted: async () => false,
    };
    expect(await readBrowserStorageEstimate(fake)).toMatchObject({ supported: true, percent: 30 });
    expect(await readBrowserPersistStatus(fake)).toBe('unprotected');
    expect(canRequestPersistentStorage(fake)).toBe(false);
    expect(await requestPersistentStorage(fake)).toBe('unsupported');
    expect(await readBrowserStorageEstimate(null)).toEqual({ supported: false, usageBytes: null, quotaBytes: null, percent: null });
    expect(browserPersistStatusLabel('protected')).toBe('Protected: Yes');
    expect(browserPersistStatusLabel('unprotected')).toBe('Protected: No');
    expect(browserPersistStatusLabel('unsupported')).toBe('Protected: Unsupported');
    expect(browserPersistStatusLabel(null)).toBe('Protected: …');
  });

  it('keeps snapshots across cleanup and backup flows and excludes them from slim backups', async () => {
    resetIdbStoreForTests();
    resetBuildsIdbForTests();
    const backend = createMemoryBuildsBackend();
    setBuildsIdbBackendForTests(backend);
    try {
      const a = { id: 'build_b1', name: 'Snap Build', party: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' } as unknown as Build;
      const b = { ...a, id: 'build_b2', name: 'Other Build' } as unknown as Build;
      await replaceAllBuildsInDb(backend, [a, b], 'fresh');
      const snap = await createBuildsSnapshot(backend, { builds: [a, b], reason: 'auto', now: 1000 });
      expect(snap).not.toBeNull();
      const local = seededLocal();
      local.removeItem(BUILD_KEY);
      const session = seededSession();
      await freeSpaceSafely(local, { knownBuildIds: [a.id, b.id], now: 1_800_000_000_000 });
      clearTableGroup('optimizer', local, session);
      clearTableGroup('apiCache', local, session);
      clearTableGroup('corruptBackup', local, session);
      resetSettingsKeepBuilds(local);
      expect(backend.raw.snapshots.size).toBe(1);
      expect(backend.raw.builds.size).toBe(2);
      expect((await listBuildsSnapshots(backend)).map((item) => item.id)).toEqual([snap!.id]);

      const backup = exportBackup(local, [a, b], { now: new Date('2026-12-29T00:00:00.000Z') });
      expect(JSON.stringify(backup)).not.toContain(snap!.id);
      expect(Object.keys(backup.prefs).some((key) => /snapshot/i.test(key))).toBe(false);
      expect(validateBackup(JSON.stringify(backup)).ok).toBe(true);

      const imported = { ...b, id: 'build_imported', name: 'Imported Build' } as unknown as Build;
      const importBackup = exportBackup(new MemoryStorage(), [imported], { now: new Date('2026-12-29T01:00:00.000Z') });
      await applyBackup(local, importBackup, {
        persistBuilds: async (builds) => { await replaceAllBuildsInDb(backend, builds, 'restore'); },
      });
      expect(backend.raw.snapshots.size).toBe(1);
      expect((await listBuildsSnapshots(backend)).map((item) => item.id)).toEqual([snap!.id]);
      expect(backend.raw.builds.has('build_imported')).toBe(true);
    } finally {
      resetBuildsIdbForTests();
    }
  });

  it('renders snapshot rows/empty state and browser storage card markup', () => {
    const createdAt = new Date(2026, 11, 29, 10, 5, 0).getTime();
    const snap: BuildsSnapshot = {
      version: 1,
      id: 'snap_1',
      createdAt,
      reason: 'before-delete-builds',
      label: 'Before delete builds',
      builds: [{ id: 'build_1', name: 'Build One', party: [] } as unknown as Build],
    };
    const emptyHtml = renderToStaticMarkup(createElement(SnapshotsList, {
      snapshots: [], loaded: true, onRestore: () => {},
    }));
    expect(emptyHtml).toContain('No snapshots yet');
    const html = renderToStaticMarkup(createElement(SnapshotsList, {
      snapshots: [snap], loaded: true, onRestore: () => {},
    }));
    expect(html).toContain('data-snapshot-id="snap_1"');
    expect(html).toContain('data-snapshot-reason="before-delete-builds"');
    expect(html).toContain('2026-12-29 10:05');
    expect(html).toContain('1 build');
    expect(html).toContain('Before delete builds');
    expect(html).toContain('>Restore</button>');
    expect(html).toContain('tabindex="0"');
    expect(html).not.toMatch(/\stitle=/);

    const cardHtml = renderToStaticMarkup(createElement(BrowserStorageCard, {
      estimate: { supported: true, usageBytes: 5 * 1024 * 1024, quotaBytes: 100 * 1024 * 1024, percent: 5 },
      persistStatus: 'unprotected',
    }));
    expect(cardHtml).toContain('Browser storage');
    expect(cardHtml).toContain('5.0 MB of 100.0 MB (5%)');
    expect(cardHtml).toContain('Protected: No');
    expect(cardHtml).toContain('Storage protection');
    expect(cardHtml).toContain('data-persist-status="unprotected"');
    expect(cardHtml).not.toContain('settings-protect-btn');
    expect(cardHtml).not.toContain('Protect storage');
    expect(cardHtml).toContain('Browser-reported estimate');
    expect(cardHtml).toMatch(/asks automatically at launch/i);
    expect(persistStatusExplanation('protected')).toMatch(/Requested automatically/i);
    expect(persistStatusExplanation('unprotected')).toMatch(/asks automatically at launch/i);
    expect(persistStatusExplanation('unsupported')).toMatch(/does not support persistent storage/i);
    expect(persistStatusExplanation(null)).toMatch(/Checking/i);

    const protectedHtml = renderToStaticMarkup(createElement(BrowserStorageCard, {
      estimate: { supported: true, usageBytes: 5 * 1024 * 1024, quotaBytes: 100 * 1024 * 1024, percent: 5 },
      persistStatus: 'protected',
    }));
    expect(protectedHtml).toContain('Protected: Yes');
    expect(protectedHtml).not.toContain('Protect storage');
    expect(protectedHtml).not.toContain('settings-protect-btn');

    const unsupportedHtml = renderToStaticMarkup(createElement(BrowserStorageCard, {
      estimate: { supported: false, usageBytes: null, quotaBytes: null, percent: null },
      persistStatus: 'unsupported',
    }));
    expect(unsupportedHtml).toContain('Unavailable');
    expect(unsupportedHtml).toContain('Protected: Unsupported');
    expect(unsupportedHtml).not.toContain('settings-protect-btn');
    expect(unsupportedHtml).not.toContain('Protect storage');
    expect(unsupportedHtml).toMatch(/does not support persistent storage/i);
  });
});

describe('v4.8 settings storage protection + Command Palette export reminder', () => {
  it('keeps journal/marker across settings reset, cleanup and free space; keeps them out of slim backups', () => {
    const local = seededLocal();
    local.setItem(BUILDS_JOURNAL_KEY, '{"version":1,"updatedAt":1,"tabs":{}}');
    local.setItem(BUILDS_STATE_MARKER_KEY, '{"version":1,"hadBuilds":true,"count":1,"updatedAt":1}');
    local.setItem(CORRUPT_BUILDS_BACKUP_KEY, '[{"broken":');
    const snapshot = snapshotAllLocalPrefKeys(local);
    expect(Object.keys(snapshot.local)).not.toContain(BUILDS_JOURNAL_KEY);
    expect(Object.keys(snapshot.local)).not.toContain(BUILDS_STATE_MARKER_KEY);
    expect(Object.keys(snapshot.local)).not.toContain(CORRUPT_BUILDS_BACKUP_KEY);
    expect(classifyLocalStorageKey(BUILDS_JOURNAL_KEY)).toBeNull();
    expect(classifyLocalStorageKey(BUILDS_STATE_MARKER_KEY)).toBeNull();

    const removed = resetSettingsKeepBuilds(local);
    expect(removed).not.toContain(BUILDS_JOURNAL_KEY);
    expect(removed).not.toContain(BUILDS_STATE_MARKER_KEY);
    expect(local.getItem(BUILDS_JOURNAL_KEY)).toContain('"version":1');
    expect(local.getItem(BUILDS_STATE_MARKER_KEY)).toContain('"hadBuilds":true');
    expect(local.getItem(CORRUPT_BUILDS_BACKUP_KEY)).toBe('[{"broken":');
    expect(local.getItem(BUILD_KEY)).not.toBeNull();

    const freed = cleanupLegacyStorage(local, { knownBuildIds: ['build_b1'], removePickerMemory: true });
    expect(freed.freedKeys).not.toContain(BUILDS_JOURNAL_KEY);
    expect(freed.freedKeys).not.toContain(BUILDS_STATE_MARKER_KEY);
    expect(local.getItem(BUILDS_JOURNAL_KEY)).toContain('"version":1');
    expect(local.getItem(BUILDS_STATE_MARKER_KEY)).toContain('"hadBuilds":true');

    const backup = exportBackup(local, [{ id: 'b1', name: 'B1', party: [] } as unknown as Build], {
      now: new Date('2026-12-29T00:00:00Z'),
    });
    expect(backup.prefs).not.toHaveProperty(BUILDS_JOURNAL_KEY);
    expect(backup.prefs).not.toHaveProperty(BUILDS_STATE_MARKER_KEY);
    expect(backup.prefs).not.toHaveProperty(CORRUPT_BUILDS_BACKUP_KEY);
    expect(local.getItem(BUILDS_JOURNAL_KEY)).toContain('"version":1');
  });

  it('Command Palette export updates Last export timestamp so the Settings reminder clears', () => {
    const storage = new MemoryStorage({ [LAST_EXPORT_KEY]: '2026-11-01T00:00:00.000Z' });
    const now = new Date('2026-12-29T10:15:00.000Z');
    expect(readExportReminder(storage, now.getTime())).toMatchObject({
      overdue: true, warning: expect.stringMatching(/^Overdue .+ export a backup$/),
    });
    let downloads = 0;
    const build = { id: 'b1', name: 'Palette Build', party: [] } as unknown as Build;
    const backup = runCommandPaletteBackupExport(storage, [build], {
      now,
      download: () => { downloads += 1; },
    });
    expect(downloads).toBe(1);
    expect(backup?.builds?.map((item) => item.id)).toEqual(['b1']);
    expect(storage.getItem(LAST_EXPORT_KEY)).toBe(now.toISOString());
    expect(readLastExport(storage)).toBe(now.toISOString());
    expect(readExportReminder(storage, now.getTime())).toMatchObject({
      overdue: false, warning: null, lastExport: now.toISOString(), ageDays: 0,
    });
  });
});

describe('v4.8 Storage Health edge states and install card fallbacks', () => {
  it('renders installed/other-browser install cards and handles malformed helper inputs', () => {
    const installedHtml = renderToStaticMarkup(createElement(InstallAppCard, {
      install: { canPrompt: false, installed: true, platform: 'chromium' },
      hint: null, hintDismissed: false, busy: false, note: 'Installed', showDismissedHint: false,
      onInstall: () => {}, onDismissHint: () => {}, onShowHint: () => {},
    }));
    expect(installedHtml).toContain('running as an app');
    expect(installedHtml).not.toContain('settings-install-btn');
    const otherHtml = renderToStaticMarkup(createElement(InstallAppCard, {
      install: { canPrompt: false, installed: false, platform: 'other' },
      hint: null, hintDismissed: false, busy: false, note: null, showDismissedHint: false,
      onInstall: () => {}, onDismissHint: () => {}, onShowHint: () => {},
    }));
    expect(otherHtml).toContain('Use browser menu');
    expect(otherHtml).toContain('newly installed app can start with separate storage');

    expect(formatResetsAt('not-a-date')).toBe('');
    expect(formatRelativeTime(null, 1000)).toBe('');
    expect(formatRelativeTime('bogus', 1000)).toBe('');
    expect(trashExpiryLabel('bogus', 1000)).toBe('Expiry unknown');
    expect(formatResetsAt(new Date(Date.parse('2026-12-29T23:59:00.000Z')).toISOString())).toBe('11:59 PM UTC');
    expect(getInstallHintContent('other')).toBeNull();
    expect(getInstallHintContent('chromium')).toBeNull();
    const tiles = buildStorageHealthTiles({
      saveIndicator: deriveSaveIndicator({ saveStatuses: { b: { state: 'error', error: 'Quota full' } }, pendingJournalOps: 2 }),
      persistStatus: 'unsupported',
      persistenceMode: 'localStorage',
      buildCount: 0,
      snapshotCount: 0,
      snapshotLimit: 3,
      exportReminder: { lastExport: '2026-12-29T00:00:00.000Z', overdue: false, ageDays: 0, warning: null },
      cloudStatus: { signedIn: false, autoBackup: 'unset', syncing: false, initialized: false, lastSyncedAt: null, outboxPending: 0, pause: null, global: null },
      now: 1000,
    });
    expect(tiles.find((t) => t.id === 'save')).toMatchObject({ value: 'Not saved', tone: 'danger' });
    expect(tiles.find((t) => t.id === 'protected')).toMatchObject({ value: 'Protected: Unsupported', tone: 'idle' });
    expect(tiles.find((t) => t.id === 'protected')?.detail).toMatch(/does not support persistent storage/i);
    expect(tiles.find((t) => t.id === 'protected')?.detail).not.toMatch(/Protect storage/);
    expect(tiles.find((t) => t.id === 'persistence')).toMatchObject({ value: 'localStorage fallback', tone: 'warn' });
    expect(tiles.find((t) => t.id === 'export')).toMatchObject({ tone: 'ok' });
    expect(tiles.find((t) => t.id === 'cloud')).toMatchObject({ value: 'Signed out', tone: 'idle' });
    expect(summarizeCloudUsage(null, null)).toMatchObject({ builds: '0 / 150 builds', trash: '0 items · 0 KB / 4.0 MB' });
    expect(buildCloudHealthRows(null, null).every((r) => r.percent === 0 && r.used === 0)).toBe(true);
  });
});

describe('v4.8 save indicator, storage hints, Storage Health and account helpers', () => {
  it('derives Saved / Saving / Journal N / Not saved indicator states with timestamps', () => {
    expect(deriveSaveIndicator({ saveStatuses: {} })).toMatchObject({ kind: 'saved', label: 'Saved', tone: 'ok' });
    const saving = deriveSaveIndicator({ saveStatuses: { b1: { state: 'saving', at: 1000 } }, pendingJournalOps: 2 });
    expect(saving).toMatchObject({ kind: 'saving', label: 'Saving…', tone: 'idle', pendingJournalOps: 2 });
    expect(saving.detail).toMatch(/recovery journal/);
    const journal = deriveSaveIndicator({ saveStatuses: { b1: { state: 'saved', at: 2000 } }, pendingJournalOps: 3 });
    expect(journal).toMatchObject({ kind: 'journal', label: 'Journal 3', tone: 'warn', pendingJournalOps: 3, lastSavedAt: 2000 });
    expect(journal.detail).toMatch(/replay automatically/);
    const error = deriveSaveIndicator({ saveStatuses: { b1: { state: 'error', error: 'Quota full', at: 1000 } }, pendingJournalOps: 1 });
    expect(error).toMatchObject({ kind: 'error', label: 'Not saved', tone: 'danger' });
    expect(error.detail).toMatch(/Quota full/);
    expect(latestSaveTimestamp({ a: { state: 'saved', at: 5 }, b: { state: 'saved', at: 9 }, c: { state: 'saved' } })).toBe(9);

    const storage = new MemoryStorage();
    const build1 = { id: 'build_0001', name: 'A', party: [] } as unknown as Build;
    writeBuildsJournalTab(storage, 'tab1', {
      seq: 1, updatedAt: 1234, order: ['build_0001'], ops: [{ kind: 'upsert', id: 'build_0001', seq: 1, at: 1234, build: build1 }],
    });
    const journalSummary = readJournalSummary(storage);
    expect(journalSummary).toMatchObject({ pendingOps: 1, updatedAt: 1234 });
    expect(summarizeJournal(null)).toEqual({ pendingOps: 0, updatedAt: null });
    writeBuildsPriorStateMarker(storage, 1, 5678);
    expect(readBuildsPriorStateMarker(storage)).toMatchObject({ count: 1, updatedAt: 5678 });
    const fromStorage = readSaveIndicatorFromStorage(storage, { build_0001: { state: 'saved', at: 999 } });
    expect(fromStorage).toMatchObject({ kind: 'journal', label: 'Journal 1', lastSavedAt: 999 });
    clearBuildsJournal(storage);
    const storedSaved = readSaveIndicatorFromStorage(storage, { build_0001: { state: 'saved', at: 999 } });
    expect(storedSaved).toMatchObject({ kind: 'saved', label: 'Saved', lastSavedAt: 999 });
    expect(storedSaved.detail).toMatch(/saved locally/);
    expect(deriveSaveIndicator({ saveStatuses: {}, markerUpdatedAt: 444 }).lastSavedAt).toBe(444);
  });

  it('auto-requests persistent storage on boot, retries after interaction/save with limits, and handles grant/deny/unsupported', async () => {
    resetAutoPersistenceForTests();
    const storage = new MemoryStorage();
    // A legacy marker from the old "once after first save" rule must not block boot requests.
    storage.setItem(STORAGE_PERSIST_ASKED_KEY, '{"askedAt":1}');
    expect(readPersistAsked(storage)).toBe(true);
    let notified = 0;
    const unsubscribe = subscribeAutoPersist(() => { notified += 1; });
    const calls = { persisted: 0, persist: 0 };
    const granted = {
      persisted: async () => { calls.persisted += 1; return false; },
      persist: async () => { calls.persist += 1; return true; },
    };
    const boot = ensureAutoPersistenceBoot({ storage, manager: granted, now: () => 111 });
    expect(boot).toBe(ensureAutoPersistenceBoot({ storage, manager: granted, now: () => 222 }));
    expect(await boot).toBe('granted');
    expect(calls).toEqual({ persisted: 1, persist: 1 });
    expect(getAutoPersistSnapshot()).toMatchObject({
      status: 'protected', inFlight: false, attempts: 1, persistCalls: 1, lastResult: 'granted',
    });
    expect(notified).toBeGreaterThan(0);
    expect(readPersistAsked(storage)).toBe(true);
    expect(storage.getItem(STORAGE_PERSIST_ASKED_KEY)).toContain('111');
    // Already protected: no further persist() attempts from triggers.
    expect(await retryAutoPersistence('interaction')).toBe('skipped');
    expect(await retryAutoPersistence('save')).toBe('skipped');
    expect(calls.persist).toBe(1);
    unsubscribe();
    resetAutoPersistenceForTests();

    // Already persisted → skips persist() but reports honest protected status.
    const storage2 = new MemoryStorage();
    const already = { persisted: async () => true, persist: async () => { throw new Error('should not call'); } };
    expect(await ensureAutoPersistenceBoot({ storage: storage2, manager: already, now: () => 10 })).toBe('skipped');
    expect(getAutoPersistSnapshot()).toMatchObject({ status: 'protected', persistCalls: 0 });
    expect(readPersistAsked(storage2)).toBe(true);
    resetAutoPersistenceForTests();

    // Denied: boot attempt, then one retry after first interaction and one after first save (capped).
    const storage3 = new MemoryStorage();
    let denyCalls = 0;
    const denied = { persisted: async () => false, persist: async () => { denyCalls += 1; return false; } };
    expect(await ensureAutoPersistenceBoot({ storage: storage3, manager: denied, now: () => 20 })).toBe('denied');
    expect(getAutoPersistSnapshot()).toMatchObject({ status: 'unprotected', attempts: 1, persistCalls: 1 });
    expect(await retryAutoPersistence('interaction')).toBe('denied');
    expect(getAutoPersistSnapshot()).toMatchObject({ status: 'unprotected', attempts: 2, persistCalls: 2 });
    expect(await retryAutoPersistence('interaction')).toBe('skipped');
    expect(await retryAutoPersistence('save')).toBe('denied');
    expect(getAutoPersistSnapshot()).toMatchObject({
      status: 'unprotected', attempts: AUTO_PERSIST_MAX_ATTEMPTS_PER_LOAD, persistCalls: 3,
    });
    expect(await retryAutoPersistence('save')).toBe('skipped');
    expect(denyCalls).toBe(3);
    resetAutoPersistenceForTests();

    // Unsupported browsers report unsupported honestly and never throw or retry.
    const storage4 = new MemoryStorage();
    expect(await ensureAutoPersistenceBoot({ storage: storage4, manager: null, now: () => 40 })).toBe('unsupported');
    expect(getAutoPersistSnapshot()).toMatchObject({ status: 'unsupported', lastResult: 'unsupported' });
    expect(await retryAutoPersistence('save')).toBe('skipped');
    expect(readPersistAsked(storage4)).toBe(true);
    resetAutoPersistenceForTests();

    // Direct single-attempt helper is never blocked by the legacy marker and never throws.
    const legacy = new MemoryStorage({ [STORAGE_PERSIST_ASKED_KEY]: '{"askedAt":1}' });
    let directCalls = 0;
    const direct = { persisted: async () => false, persist: async () => { directCalls += 1; return true; } };
    expect(await maybeAutoRequestPersistence({ storage: legacy, manager: direct, now: 77 })).toBe('granted');
    expect(directCalls).toBe(1);
    expect(legacy.getItem(STORAGE_PERSIST_ASKED_KEY)).toContain('77');
    const throwing = { persisted: async () => { throw new Error('nope'); }, persist: async () => { throw new Error('denied'); } };
    expect(await maybeAutoRequestPersistence({ storage: new MemoryStorage(), manager: throwing, now: 50 })).toBe('denied');
    resetAutoPersistenceForTests();
  });

  it('detects install platforms, builds Safari/iOS hints with backup-first warning, and captures beforeinstallprompt', async () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
    const ipadDesktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
    const macSafari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
    const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
    const androidChrome = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
    const firefox = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0';
    const iosChrome = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1';
    expect(detectInstallPlatform({ userAgent: iphone, platform: 'iPhone', maxTouchPoints: 5 })).toBe('ios-safari');
    expect(detectInstallPlatform({ userAgent: macSafari, platform: 'MacIntel', maxTouchPoints: 5 })).toBe('ios-safari');
    expect(detectInstallPlatform({ userAgent: ipadDesktop, platform: 'MacIntel', maxTouchPoints: 0 })).toBe('macos-safari');
    expect(detectInstallPlatform({ userAgent: chrome, platform: 'Win32', maxTouchPoints: 0 })).toBe('chromium');
    expect(detectInstallPlatform({ userAgent: androidChrome, platform: 'Linux armv8l', maxTouchPoints: 5 })).toBe('chromium');
    expect(detectInstallPlatform({ userAgent: firefox, platform: 'Win32', maxTouchPoints: 0 })).toBe('other');
    expect(detectInstallPlatform({ userAgent: iosChrome, platform: 'iPhone', maxTouchPoints: 5 })).toBe('other');

    const iosHint = getInstallHintContent('ios-safari')!;
    expect(iosHint.steps.join(' ')).toMatch(/Share/);
    expect(iosHint.steps.join(' ')).toMatch(/Add to Home Screen/);
    expect(iosHint.warning).toMatch(/Back up or sync/i);
    expect(iosHint.warning).toMatch(/separate, empty storage/i);
    const macHint = getInstallHintContent('macos-safari')!;
    expect(macHint.steps.join(' ')).toMatch(/File/);
    expect(macHint.steps.join(' ')).toMatch(/Add to Dock/);
    expect(macHint.warning).toMatch(/Back up or sync/i);
    expect(getInstallHintContent('chromium')).toBeNull();

    // Dismissible hint remembered per device.
    const hintStore = new MemoryStorage();
    expect(isInstallHintDismissed(hintStore)).toBe(false);
    expect(shouldShowInstallHintBanner('ios-safari', hintStore, 1, false)).toBe(true);
    expect(shouldShowInstallHintBanner('ios-safari', hintStore, 0, false)).toBe(false);
    expect(shouldShowInstallHintBanner('chromium', hintStore, 1, false)).toBe(false);
    expect(shouldShowInstallHintBanner('ios-safari', hintStore, 1, true)).toBe(false);
    dismissInstallHint(hintStore, 99);
    expect(isInstallHintDismissed(hintStore)).toBe(true);
    expect(hintStore.getItem(INSTALL_HINT_DISMISSED_KEY)).toContain('99');
    expect(shouldShowInstallHintBanner('ios-safari', hintStore, 1, false)).toBe(false);

    // beforeinstallprompt capture + appinstalled refresh + prompt().
    resetInstallPromptForTests();
    resetInstallPromptCaptureForTests();
    const listeners = new Map<string, ((event: Event) => void)[]>();
    const fakeWindow = {
      addEventListener: (type: string, listener: (event: Event) => void) => {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      removeEventListener: (type: string, listener: (event: Event) => void) => {
        listeners.set(type, (listeners.get(type) ?? []).filter((l) => l !== listener));
      },
    };
    const cleanup = initInstallPromptCapture(fakeWindow);
    expect(listeners.get('beforeinstallprompt')).toHaveLength(1);
    let prevented = false;
    let prompted = 0;
    const event = {
      preventDefault: () => { prevented = true; },
      prompt: async () => { prompted += 1; },
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    } as unknown as BeforeInstallPromptEventLike;
    for (const listener of listeners.get('beforeinstallprompt') ?? []) listener(event);
    expect(prevented).toBe(true);
    expect(getInstallPromptSnapshot().canPrompt).toBe(true);
    expect(getInstallPromptState()).toBe(getInstallPromptSnapshot());
    expect(await promptInstallApp()).toBe('accepted');
    expect(prompted).toBe(1);
    expect(getInstallPromptSnapshot()).toMatchObject({ canPrompt: false, installed: true });
    for (const listener of listeners.get('appinstalled') ?? []) listener(new Event('appinstalled'));
    expect(getInstallPromptSnapshot().installed).toBe(true);
    expect(await promptInstallApp()).toBe('unavailable');
    cleanup();
    expect(listeners.get('beforeinstallprompt')).toHaveLength(0);
    resetInstallPromptForTests();

    // Install card markup: native prompt, Safari hint + warning, and installed state.
    const promptHtml = renderToStaticMarkup(createElement(InstallAppCard, {
      install: { canPrompt: true, installed: false, platform: 'chromium' },
      hint: null, hintDismissed: false, busy: false, note: null, showDismissedHint: false,
      onInstall: () => {}, onDismissHint: () => {}, onShowHint: () => {},
    }));
    expect(promptHtml).toContain('data-install-app');
    expect(promptHtml).toContain('Install app');
    expect(promptHtml).toContain('settings-install-btn');
    const safariHtml = renderToStaticMarkup(createElement(InstallAppCard, {
      install: { canPrompt: false, installed: false, platform: 'ios-safari' },
      hint: iosHint, hintDismissed: false, busy: false, note: null, showDismissedHint: false,
      onInstall: () => {}, onDismissHint: () => {}, onShowHint: () => {},
    }));
    expect(safariHtml).toContain('Add to Home Screen');
    expect(safariHtml).toContain('Back up or sync your builds FIRST');
    expect(safariHtml).toContain('settings-install-dismiss');
    const hiddenHtml = renderToStaticMarkup(createElement(InstallAppCard, {
      install: { canPrompt: false, installed: false, platform: 'ios-safari' },
      hint: iosHint, hintDismissed: true, busy: false, note: null, showDismissedHint: false,
      onInstall: () => {}, onDismissHint: () => {}, onShowHint: () => {},
    }));
    expect(hiddenHtml).toContain('Show install steps');
    expect(hiddenHtml).not.toContain('settings-install-warning');
  });

  it('builds Storage Health tiles, cloud health rows and Account helper copy from live status', () => {
    const now = Date.parse('2026-12-29T12:00:00.000Z');
    const saveIndicator = deriveSaveIndicator({ saveStatuses: { b: { state: 'saved', at: now - 5000 } } });
    const cloudInput = {
      signedIn: true, autoBackup: 'enabled' as const, syncing: false, initialized: true,
      lastSyncedAt: new Date(now - 120_000).toISOString(), outboxPending: 0, pause: null,
      global: { ok: true, paused: false, resetsAt: new Date(now + 3600_000).toISOString() },
      lastError: null, daily: null, now,
    };
    const tiles = buildStorageHealthTiles({
      saveIndicator,
      persistStatus: 'protected',
      persistenceMode: 'indexeddb',
      buildCount: 3,
      snapshotCount: 2,
      snapshotLimit: 3,
      exportReminder: { lastExport: null, overdue: true, ageDays: null, warning: 'Never - export a backup' },
      cloudStatus: cloudInput,
      now,
    });
    expect(tiles.map((t) => t.id)).toEqual(['save', 'protected', 'persistence', 'lastSaved', 'builds', 'export', 'cloud']);
    expect(tiles.find((t) => t.id === 'save')).toMatchObject({ label: 'Local save', value: 'Saved', tone: 'ok' });
    expect(tiles.find((t) => t.id === 'protected')).toMatchObject({ value: 'Protected: Yes', tone: 'ok' });
    expect(tiles.find((t) => t.id === 'persistence')).toMatchObject({ value: 'IndexedDB', tone: 'ok' });
    expect(tiles.find((t) => t.id === 'builds')?.detail).toBe('2 of 3 local snapshots kept');
    expect(tiles.find((t) => t.id === 'export')).toMatchObject({ value: 'Never exported', tone: 'danger' });
    expect(tiles.find((t) => t.id === 'cloud')).toMatchObject({ value: 'Synced 2 min ago', tone: 'ok' });
    // Storage Health parity: scheduled pending local changes use the same auto-timing copy as Account/popover.
    const pendingCloudInput = {
      ...cloudInput,
      pendingChanges: 3,
      dirtySince: new Date(now - 120_000).toISOString(),
      lastEditAt: new Date(now - 60_000).toISOString(),
    };
    const pendingStatus = describeCloudStatus(pendingCloudInput);
    expect(pendingStatus.label).toBe('3 changes pending');
    expect(pendingStatus.detail).toContain('Backs up automatically in 4 min');
    expect(pendingStatus.detail).not.toMatch(/Sync now/i);
    const pendingTiles = buildStorageHealthTiles({
      saveIndicator,
      persistStatus: 'protected',
      persistenceMode: 'indexeddb',
      buildCount: 3,
      snapshotCount: 2,
      snapshotLimit: 3,
      exportReminder: { lastExport: null, overdue: true, ageDays: null, warning: 'Never - export a backup' },
      cloudStatus: pendingCloudInput,
      now,
    });
    expect(pendingTiles.find((t) => t.id === 'cloud')).toMatchObject({
      value: pendingStatus.label, detail: pendingStatus.detail, tone: pendingStatus.tone,
    });
    const notBackedUpInput = { ...cloudInput, notBackedUp: 2 };
    const notBackedUpStatus = describeCloudStatus(notBackedUpInput);
    expect(notBackedUpStatus).toMatchObject({ label: '2 not backed up', tone: 'warn' });
    expect(buildStorageHealthTiles({
      saveIndicator, persistStatus: 'protected', persistenceMode: 'indexeddb', buildCount: 3, snapshotCount: 2,
      snapshotLimit: 3, exportReminder: { lastExport: null, overdue: true, ageDays: null, warning: 'Never' },
      cloudStatus: notBackedUpInput, now,
    }).find((t) => t.id === 'cloud')).toMatchObject({ value: '2 not backed up', tone: 'warn' });
    expect(persistenceModeLabel('indexeddb')).toBe('IndexedDB');
    expect(persistenceModeLabel('localStorage')).toBe('localStorage fallback');

    const usage = {
      buildsCount: 3, bytesUsed: 1024 * 1024, versionsCount: 4, versionsBytes: 512 * 1024,
      trashCount: 1, trashBytes: 64 * 1024, totalBytes: 1024 * 1024 + 512 * 1024 + 64 * 1024,
      tombstoneCount: 0, tombstonedCount: 0, totalBuilds: 5, rows: 8,
    };
    const limits = normalizeAccountLimits({});
    const rows = buildCloudHealthRows(usage, limits);
    expect(rows.map((r) => r.id)).toEqual(['builds', 'active', 'total', 'history', 'trash']);
    expect(rows[0]).toMatchObject({ label: 'Active cloud builds', value: '3 / 150', used: 3, limit: 150 });
    expect(rows[1].value).toMatch(/1\.00 MB \/ 4\.00 MB/);
    expect(rows[3].value).toMatch(/4 versions/);
    expect(rows.every((r) => r.percent >= 0 && r.percent <= 100)).toBe(true);
    expect(summarizeCloudUsage(usage, limits)).toMatchObject({
      builds: '3 / 150 builds',
      versions: '4 versions · 512 KB / 8.0 MB',
      trash: '1 item · 64 KB / 4.0 MB',
    });
    expect(cloudDailyLine(null, limits)).toMatch(/200 \/ day/);
    expect(cloudDailyLine({ creditsRemaining: 150, creditsLimit: 200, syncCallsRemaining: 1990, syncCallsLimit: 2000 }, limits)).toBe('Daily credits: 150 / 200 left · sync calls 1990 / 2000');

    // Cloud status lines: signed out / off / unset / synced / syncing / outbox / paused / quota / error.
    expect(describeCloudStatus({ ...cloudInput, signedIn: false })).toMatchObject({ label: 'Signed out', tone: 'idle' });
    expect(describeCloudStatus({ ...cloudInput, autoBackup: 'local_only' })).toMatchObject({ label: 'Off — local-only', tone: 'idle' });
    expect(describeCloudStatus({ ...cloudInput, autoBackup: 'unset' })).toMatchObject({ label: 'Not chosen yet', tone: 'warn' });
    expect(describeCloudStatus({ ...cloudInput, syncing: true })).toMatchObject({ label: 'Syncing…', tone: 'idle' });
    expect(describeCloudStatus({ ...cloudInput, outboxPending: 2 })).toMatchObject({ label: '2 queued changes', tone: 'warn' });
    expect(describeCloudStatus({ ...cloudInput, initialized: false })).toMatchObject({ label: 'Not synced yet' });
    expect(describeCloudStatus({ ...cloudInput, lastError: { message: 'Offline', retryable: true } })).toMatchObject({ label: 'Offline — pending', tone: 'warn' });
    const pausedLine = describeCloudStatus({
      ...cloudInput,
      pause: { kind: 'budget', error: 'sync_budget_exceeded', message: 'Daily write budget reached.', until: now + 60_000, resetsAt: new Date(now + 60_000).toISOString(), at: new Date(now).toISOString() },
      global: { ok: true, paused: false, resetsAt: new Date(now + 60_000).toISOString() },
    });
    expect(pausedLine.label).toBe('Paused');
    expect(pausedLine.detail).toMatch(/resumes after/);
    const quotaLine = describeCloudStatus({
      ...cloudInput,
      pause: { kind: 'quota', error: 'build_quota_exceeded', message: 'Cloud build limit reached.', until: null, at: new Date(now).toISOString() },
    });
    expect(quotaLine).toMatchObject({ label: 'Cloud full — paused', tone: 'warn' });
    expect(quotaLine.detail).toMatch(/Local saving keeps working/);
    const pausedGlobal = describeCloudStatus({ ...cloudInput, global: { ok: false, paused: true, resetsAt: new Date(now + 3600_000).toISOString(), reason: 'capacity' } });
    expect(pausedGlobal.label).toBe('Paused');
    expect(pausedGlobal.detail).toMatch(/temporarily paused/);

    const usageRows = buildCloudUsageRows(usage, limits);
    expect(usageRows[2]).toMatchObject({ id: 'total', label: 'Account total' });
    expect(usageRows[2].valueLabel).toMatch(/\/ 16\.00 MB/);
    expect(usageRows[1].detail).toMatch(/active builds/);

    expect(formatResetsAt(new Date(now).toISOString())).toBe('12:00 PM UTC');
    expect(formatResetsAt(null)).toBe('');
    expect(formatRelativeTime(new Date(now - 20_000).toISOString(), now)).toBe('just now');
    expect(formatRelativeTime(new Date(now - 5 * 60_000).toISOString(), now)).toBe('5 min ago');
    expect(formatRelativeTime(new Date(now - 3 * 3600_000).toISOString(), now)).toBe('3 h ago');
    expect(formatRelativeTime(new Date(now - 2 * 86400_000).toISOString(), now)).toBe('2 d ago');
    expect(trashExpiryLabel(new Date(now + 3 * 86400_000).toISOString(), now)).toBe('3 days left');
    expect(trashExpiryLabel(new Date(now + 3 * 3600_000).toISOString(), now)).toBe('3 hours left');
    expect(trashExpiryLabel(new Date(now - 1000).toISOString(), now)).toBe('Expired');
    expect(trashExpiryLabel(null, now)).toBe('Expiry unknown');
    const trashItem = {
      id: 'build_0001', title: 'Gone', version: 2, sizeBytes: 100, buildBytes: 90, metaBytes: 10,
      createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(),
      deletedAt: new Date(now).toISOString(), expiresAt: new Date(now + 1000).toISOString(),
    };
    expect(trashItemActive(trashItem, now)).toBe(true);
    expect(trashItemActive(trashItem, now + 2000)).toBe(false);
    expect(versionMetaLabel({ version: 3, current: true })).toBe('v3 · current');
    expect(versionMetaLabel({ version: 2, current: false })).toBe('v2');
    expect(autoBackupStateCopy('enabled', 2)).toMatchObject({ label: 'Automatic backup on', tone: 'ok' });
    expect(autoBackupStateCopy('local_only', 2)).toMatchObject({ label: 'Local-only', tone: 'idle' });
    expect(autoBackupStateCopy('unset', 0)).toMatchObject({ label: 'Backup not chosen yet', tone: 'warn' });
    expect(listCloudFailures({
      build_0001: { error: 'build_too_large', message: 'Too large', kind: 'oversized', hash: 'h', title: 'Big', at: '' },
    })).toEqual([{ id: 'build_0001', title: 'Big', message: 'Too large', kind: 'oversized' }]);
  });
});

describe('v5.1.0 save chip status popover', () => {
  it('keeps the locked icon-only chip markup/aria, toggles without navigating and opens Storage Health from the popover link', () => {
    const saved = deriveSaveIndicator({ saveStatuses: {} });
    const saving = deriveSaveIndicator({ saveStatuses: { b: { state: 'saving', at: 1000 } }, pendingJournalOps: 1 });
    const journal = deriveSaveIndicator({ saveStatuses: { b: { state: 'saved', at: 2000 } }, pendingJournalOps: 3 });
    const error = deriveSaveIndicator({ saveStatuses: { b: { state: 'error', error: 'Quota full', at: 1000 } } });
    const toggle = vi.fn();
    const render = (indicator: typeof saved, open: boolean) => renderToStaticMarkup(createElement(SaveChipButton, {
      indicator, open, popoverId: 'save-status-popover-test', onToggle: toggle,
    }));

    const savedHtml = render(saved, false);
    expect(savedHtml).toContain('class="topbar-save-chip is-saved"');
    expect(savedHtml).toContain('data-save-chip="saved"');
    expect(savedHtml).toContain('aria-label="Save status: Saved. Open save status details."');
    expect(savedHtml).toContain('aria-haspopup="dialog"');
    expect(savedHtml).toContain('aria-expanded="false"');
    expect(savedHtml).not.toContain('aria-controls');
    expect(savedHtml).not.toContain('topbar-tool');
    expect(savedHtml).not.toMatch(/\stitle=/);
    expect(savedHtml.match(/<svg/g)?.length).toBe(1);
    expect(savedHtml).toContain('topbar-save-chip-dot');
    expect(savedHtml.replace(/<[^>]*>/g, '')).toBe('');
    expect(saveChipAriaLabel(saved)).toBe('Save status: Saved. Open save status details.');
    expect(saveChipAriaLabel(journal)).toBe('Save status: Journal 3. Open save status details.');

    const openHtml = render(saved, true);
    expect(openHtml).toContain('aria-expanded="true"');
    expect(openHtml).toContain('aria-controls="save-status-popover-test"');
    expect(openHtml).not.toContain('topbar-tool');

    const savingHtml = render(saving, false);
    expect(savingHtml).toContain('is-saving');
    expect(savingHtml).toContain('is-spinning');
    expect(savingHtml).toContain('data-save-chip="saving"');
    const journalHtml = render(journal, false);
    expect(journalHtml).toContain('class="topbar-save-chip is-journal"');
    expect(journalHtml).toContain('data-save-chip="journal"');
    const errorHtml = render(error, false);
    expect(errorHtml).toContain('class="topbar-save-chip is-error"');
    expect(errorHtml).toContain('data-save-chip="error"');
    expect(errorHtml).toContain('aria-label="Save status: Not saved. Open save status details."');

    // Clicking the chip only toggles the popover; no navigation is involved.
    const setOpen = vi.fn();
    toggleSavePopover(false, setOpen);
    toggleSavePopover(true, setOpen);
    expect(setOpen.mock.calls).toEqual([[true], [false]]);
    // Focus moves into the dialog only after its anchored layout is resolved (visible).
    expect(shouldFocusSavePopover(true, false)).toBe(false);
    expect(shouldFocusSavePopover(false, true)).toBe(false);
    expect(shouldFocusSavePopover(true, true)).toBe(true);

    // Popover footer link closes first, then navigates to Settings → Storage & backup.
    const order: string[] = [];
    const navigate = vi.fn((to: string) => { order.push(`nav:${to}`); });
    const close = vi.fn(() => { order.push('close'); });
    navigateToStorageHealth(navigate, close);
    expect(close).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(settingsSectionPath('storage'));
    expect(navigate).toHaveBeenCalledWith('/settings?section=storage');
    expect(order).toEqual(['close', 'nav:/settings?section=storage']);
  });

  it('closes on topmost Esc (returning focus to the chip) and on outside pointerdown only', () => {
    const makeEvent = (patch: Partial<SavePopoverKeyEvent> = {}): SavePopoverKeyEvent => ({
      key: 'Escape',
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      ...patch,
    });
    const close = vi.fn();
    const triggerFocus = vi.fn();
    const focusTrigger = () => triggerFocus();

    const esc = makeEvent();
    expect(handleSavePopoverKeyDown(esc, { close, focusTrigger })).toBe(true);
    expect(esc.preventDefault).toHaveBeenCalledTimes(1);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(triggerFocus).toHaveBeenCalledTimes(1);

    for (const ignored of [
      makeEvent({ key: 'Enter' }),
      makeEvent({ defaultPrevented: true }),
      makeEvent({ repeat: true }),
      makeEvent({ isComposing: true }),
    ]) {
      expect(handleSavePopoverKeyDown(ignored, { close, focusTrigger })).toBe(false);
      expect(ignored.preventDefault).not.toHaveBeenCalled();
      expect(ignored.stopPropagation).not.toHaveBeenCalled();
    }
    expect(close).toHaveBeenCalledTimes(1);
    expect(triggerFocus).toHaveBeenCalledTimes(1);

    const chipNode = {} as Node;
    const popupNode = {} as Node;
    const outsideNode = {} as Node;
    const chip = { contains: (node: Node | null) => node === chipNode };
    const popup = { contains: (node: Node | null) => node === popupNode };
    expect(isSavePopoverOutsidePointer(chipNode, chip, popup)).toBe(false);
    expect(isSavePopoverOutsidePointer(popupNode, chip, popup)).toBe(false);
    expect(isSavePopoverOutsidePointer(outsideNode, chip, popup)).toBe(true);
    expect(isSavePopoverOutsidePointer(null, chip, popup)).toBe(false);
    expect(isSavePopoverOutsidePointer(outsideNode, null, null)).toBe(true);
  });

  it('builds every panel row from live helpers (indicator, journal, snapshots, export, cloud) and renders the dialog', () => {
    const now = Date.parse('2026-12-31T12:00:00.000Z');
    const cloudBase: CloudStatusLineInput = {
      signedIn: false, autoBackup: 'unset', syncing: false, initialized: false, lastSyncedAt: null,
      outboxPending: 0, pause: null, global: null, lastError: null, daily: null, now,
    };
    const emptyExport = readExportReminder(new MemoryStorage(), now);
    const row = (model: ReturnType<typeof buildSaveStatusPanelModel>, id: string) => model.rows.find((r) => r.id === id)!;
    const modelFor = (indicator: ReturnType<typeof deriveSaveIndicator>, extra: Partial<Parameters<typeof buildSaveStatusPanelModel>[0]> = {}) =>
      buildSaveStatusPanelModel({
        indicator, buildCount: 0, snapshotCount: null, exportReminder: emptyExport, cloud: cloudBase, now, ...extra,
      });
    const cloudRow = (patch: Partial<CloudStatusLineInput>) =>
      row(modelFor(deriveSaveIndicator({ saveStatuses: {} }), { cloud: { ...cloudBase, ...patch } }), 'cloud');

    const saved = deriveSaveIndicator({ saveStatuses: {} });
    const empty = modelFor(saved);
    expect(empty).toMatchObject({ kind: 'saved', label: 'Saved', tone: 'ok', detail: 'All changes are saved locally.' });
    expect(row(empty, 'lastCommit')).toMatchObject({ label: 'Last local commit', value: 'No saves yet' });
    expect(row(empty, 'journalOps')).toMatchObject({ label: 'Pending journal ops', value: '0', tone: 'idle' });
    expect(row(empty, 'localBuilds')).toMatchObject({ label: 'Local builds', value: '0 builds · —' });
    expect(row(empty, 'export')).toMatchObject({ label: 'Export reminder', value: 'Never — export a backup', tone: 'danger' });
    expect(row(empty, 'cloud')).toMatchObject({ label: 'Cloud backup', value: 'Signed out', tone: 'idle' });

    const at = Date.parse('2026-12-31T11:59:00.000Z');
    const errorIndicator = deriveSaveIndicator({
      saveStatuses: { b: { state: 'error', error: 'Quota full' } }, lastSavedAt: at, pendingJournalOps: 2,
    });
    const errorModel = modelFor(errorIndicator, {
      buildCount: 3,
      snapshotCount: 1,
      snapshotLimit: 3,
      exportReminder: readExportReminder(new MemoryStorage({ [LAST_EXPORT_KEY]: '2026-12-01T00:00:00.000Z' }), now),
    });
    expect(errorModel).toMatchObject({ kind: 'error', label: 'Not saved', tone: 'danger' });
    expect(errorModel.detail).toContain('Quota full');
    expect(row(errorModel, 'lastCommit').value).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(row(errorModel, 'journalOps')).toMatchObject({ value: '2', tone: 'warn' });
    expect(row(errorModel, 'localBuilds')).toMatchObject({ value: '3 builds · 1/3 snapshots' });
    expect(row(errorModel, 'export')).toMatchObject({ value: 'Overdue — export a backup', tone: 'danger' });

    const journalIndicator = deriveSaveIndicator({ saveStatuses: { b: { state: 'saved', at } }, pendingJournalOps: 3 });
    const journalModel = modelFor(journalIndicator, {
      buildCount: 1,
      snapshotCount: 0,
      exportReminder: readExportReminder(new MemoryStorage({ [LAST_EXPORT_KEY]: new Date(now - 3600_000).toISOString() }), now),
    });
    expect(journalModel).toMatchObject({ kind: 'journal', label: 'Journal 3' });
    expect(row(journalModel, 'journalOps')).toMatchObject({ value: '3', tone: 'warn' });
    expect(row(journalModel, 'localBuilds')).toMatchObject({ value: '1 build · 0/3 snapshots' });
    expect(row(journalModel, 'export')).toMatchObject({ tone: 'ok' });
    expect(row(journalModel, 'export').value).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);

    expect(cloudRow({ signedIn: true, autoBackup: 'local_only' })).toMatchObject({ value: 'Off — local-only', tone: 'idle' });
    expect(cloudRow({
      signedIn: true, autoBackup: 'enabled', initialized: true, lastSyncedAt: new Date(now - 5 * 60_000).toISOString(),
    })).toMatchObject({ value: 'Synced 5 min ago', tone: 'ok' });
    expect(cloudRow({ signedIn: true, autoBackup: 'enabled', initialized: true, outboxPending: 2 }))
      .toMatchObject({ value: '2 queued changes', tone: 'warn' });
    expect(cloudRow({ signedIn: true, autoBackup: 'enabled', initialized: true, pendingChanges: 3 }))
      .toMatchObject({ value: '3 changes pending', tone: 'warn' });
    expect(cloudRow({
      signedIn: true, autoBackup: 'enabled', initialized: true, pendingChanges: 1,
      dirtySince: new Date(now - 120_000).toISOString(), lastEditAt: new Date(now - 60_000).toISOString(),
    })).toMatchObject({ value: '1 pending — Backs up automatically in 4 min', tone: 'warn' });
    expect(cloudRow({ signedIn: true, autoBackup: 'enabled', initialized: true, notBackedUp: 1 }))
      .toMatchObject({ value: '1 not backed up', tone: 'warn' });
    const saveWarnModel = modelFor(deriveSaveIndicator({ saveStatuses: {} }), {
      cloud: { ...cloudBase, signedIn: true, autoBackup: 'enabled', initialized: true },
      cloudSaveWarning: 'Cloud sync state could not be saved in this browser.',
    });
    expect(row(saveWarnModel, 'cloud')).toMatchObject({ tone: 'warn' });
    expect(row(saveWarnModel, 'cloud').value).toContain('state not saved');
    expect(cloudRow({
      signedIn: true, autoBackup: 'enabled', initialized: true,
      lastError: { message: 'Network unavailable', retryable: true },
    })).toMatchObject({ value: 'Offline — pending', tone: 'warn' });
    expect(cloudRow({
      signedIn: true, autoBackup: 'enabled', initialized: true,
      lastError: { message: 'Server error', retryable: false },
    })).toMatchObject({ value: 'Sync error', tone: 'danger' });
    expect(cloudRow({
      signedIn: true, autoBackup: 'enabled', initialized: true,
      pause: {
        kind: 'budget', error: 'sync_budget_exceeded', message: 'Daily budget reached.',
        until: now + 60_000, resetsAt: new Date(now + 60_000).toISOString(), at: new Date(now).toISOString(),
      },
    }).value).toMatch(/^Paused until .+ UTC$/);
    expect(cloudRow({
      signedIn: true, autoBackup: 'enabled', initialized: true,
      global: { ok: false, paused: true, resetsAt: new Date(now + 3600_000).toISOString() },
    }).value).toMatch(/^Paused until .+ UTC$/);

    // Rendered dialog: state label/detail, all five rows, Storage Health link, aria/role, no native titles/copy.
    const dialogModel = modelFor(deriveSaveIndicator({ saveStatuses: { b: { state: 'saved', at } } }), {
      buildCount: 2, snapshotCount: 1, snapshotLimit: 3,
    });
    const html = renderToStaticMarkup(createElement(SaveStatusDialog, {
      id: 'save-status-popover-test', model: dialogModel, onOpenStorageHealth: () => {},
    }));
    for (const needle of [
      'role="dialog"', 'aria-modal="true"', 'aria-label="Save status"', 'id="save-status-popover-test"',
      'tabindex="-1"', 'data-save-status-popover="true"', 'data-save-status-state="saved"',
      '>Saved<', 'All changes are saved locally', 'Last local commit', 'Pending journal ops', 'Local builds',
      '2 builds · 1/3 snapshots', 'Export reminder', 'Never — export a backup', 'Cloud backup', 'Signed out',
      'data-save-status-open-storage="true"', 'Open Storage Health →',
    ]) expect(html, needle).toContain(needle);
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/this device/i);
    expect(html.match(/data-save-status-row=/g)?.length).toBe(5);
    expect(html.match(/tabindex="0"/g)?.length).toBe(5);

    const savingHtml = renderToStaticMarkup(createElement(SaveStatusDialog, {
      id: 'save-status-popover-saving',
      model: modelFor(deriveSaveIndicator({ saveStatuses: { b: { state: 'saving', at: 1000 } }, pendingJournalOps: 1 })),
      onOpenStorageHealth: () => {},
    }));
    expect(savingHtml).toContain('data-save-status-state="saving"');
    expect(savingHtml).toContain('is-spinning');
    expect(savingHtml).toContain('Saving…');
  });
});

