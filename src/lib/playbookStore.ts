export type PlaybookSectionId =
  | 'summary' | 'overview' | 'slots' | 'team' | 'route' | 'shopping' | 'sources' | 'commentary' | 'notes' | 'pilot' | 'numbers';

export interface PlaybookSectionDef {
  id: PlaybookSectionId;
  label: string;
  hint: string;
  defaultOn: boolean;
}

export const PLAYBOOK_SECTIONS: PlaybookSectionDef[] = [
  { id: 'summary', label: 'Summary & legality', hint: 'Cover: title, badges, legality checks, pilot notes, provenance and contents with page numbers.', defaultOn: true },
  { id: 'overview', label: 'Party & team at a glance', hint: 'Party sprite strip, totals, party table and team targets on the cover.', defaultOn: true },
  { id: 'slots', label: 'Party slots', hint: 'Compact checklist cards in Compact; full per-slot loadout pages in Full (stats, traits, Artifact, Nether, Gems).', defaultOn: true },
  { id: 'team', label: 'Team rules', hint: 'Selected perks, Anointments, Relics, cards and Guild targets; full rules reference in Full.', defaultOn: true },
  { id: 'route', label: 'Acquisition route', hint: 'Phased action checklist with check-offs and phase progress.', defaultOn: true },
  { id: 'shopping', label: 'Shopping list', hint: 'Aggregated buy list by category with quantities, costs and sources.', defaultOn: true },
  { id: 'sources', label: 'Sources & evidence', hint: 'Citation index (Compact) or full source claim cards with URLs (Full); sources can also be set off/index/full.', defaultOn: true },
  { id: 'commentary', label: 'Author commentary & macros', hint: 'Author commentary: strategy, opening and turn order, macros, stat priorities, matchups, weaknesses, gate notes, mandatory pieces, anointment and relic notes, revision notes and content notes.', defaultOn: true },
  { id: 'notes', label: 'Build notes & optimizer record', hint: 'Local build notes and optimizer record from the build; shared commentary lives in Author commentary & macros and Summary.', defaultOn: false },
  { id: 'pilot', label: 'Pilot notes', hint: 'Optional pilot-notes section: shared commentary notes plus inline editing of build notes.', defaultOn: false },
  { id: 'numbers', label: 'Simulator & benchmarks', hint: 'Deterministic simulator summary with real scenarios, benchmark gear assumptions, Realm Instability 0–5, objective modes, HP/damage charts, benchmark ladder, optimizer presets, stage presets, coverage, assumptions and optional full turn log.', defaultOn: false },
];

export const DEFAULT_PLAYBOOK_SECTIONS: PlaybookSectionId[] = PLAYBOOK_SECTIONS.filter((s) => s.defaultOn).map((s) => s.id);

export const PLAYBOOK_SECTION_IDS = PLAYBOOK_SECTIONS.map((s) => s.id);

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // storage can be blocked; fall back to defaults
  }
  return null;
}

/** Canonical (category) order used by the legacy section API and migration. */
export function normalizeSections(input: unknown): PlaybookSectionId[] {
  if (!Array.isArray(input)) return [...DEFAULT_PLAYBOOK_SECTIONS];
  const wanted = new Set(input.filter((x): x is string => typeof x === 'string'));
  return PLAYBOOK_SECTIONS.filter((s) => wanted.has(s.id)).map((s) => s.id);
}

/** Preserve user-selected section order, dropping unknown ids and duplicates. */
export function normalizeSectionOrder(input: unknown, fallback: readonly PlaybookSectionId[] = DEFAULT_PLAYBOOK_SECTIONS): PlaybookSectionId[] {
  if (!Array.isArray(input)) return [...fallback];
  const valid = new Set<string>(PLAYBOOK_SECTION_IDS);
  const out: PlaybookSectionId[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (typeof raw !== 'string' || !valid.has(raw) || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw as PlaybookSectionId);
  }
  return out;
}

const DEFAULTS_KEY = 'atlas.playbook.defaults.v1';
const buildKey = (id: string) => `atlas.playbook.build.${id}.v1`;
const CONFIG_DEFAULTS_KEY = 'atlas.playbook.config.global.v2';
const configBuildKey = (id: string) => `atlas.playbook.config.build.${id}.v2`;
const progressKey = (id: string) => `atlas.playbook.progress.${id}.v1`;

export interface PlaybookSelection {
  sections: PlaybookSectionId[];
  /** True when this build has its own saved list instead of inheriting the global defaults. */
  isOverride: boolean;
}

/* --------------------------------------------------------------------------
   Output configuration (presets, paper/print settings, section order, detail)
   -------------------------------------------------------------------------- */

export type PlaybookPreset = 'compact' | 'full';
export type PlaybookPageSize = 'a4' | 'letter';
export type PlaybookMargins = 'standard' | 'narrow';
export type PlaybookColorMode = 'color' | 'ink';
export type PlaybookAssumptionDepth = 'summary' | 'full' | 'none';
export type PlaybookSourcesMode = 'off' | 'index' | 'full';
export type PlaybookSlotDetail = 'compact' | 'full';
export type PlaybookCoverageDetail = 'brief' | 'full';

export interface PlaybookDetailConfig {
  slots: PlaybookSlotDetail;
  coverage: PlaybookCoverageDetail;
  sources: PlaybookSourcesMode;
  /** Append the full simulator turn log (when the simulator summary is enabled). */
  turnLog: boolean;
  /** Print current check-off ticks instead of blank paper boxes. */
  printTicks: boolean;
}

export interface PlaybookConfig {
  version: 2;
  preset: PlaybookPreset;
  /** Selected sections in print order. */
  sections: PlaybookSectionId[];
  pageSize: PlaybookPageSize;
  margins: PlaybookMargins;
  colorMode: PlaybookColorMode;
  assumptions: PlaybookAssumptionDepth;
  detail: PlaybookDetailConfig;
  /** On-screen preference: hide checked route/shopping rows. */
  hideCompleted: boolean;
  /** Download the Playbook config alongside build JSON. */
  includeConfigInJson: boolean;
}

export interface PlaybookPresetDef {
  id: PlaybookPreset;
  label: string;
  hint: string;
  assumptions: PlaybookAssumptionDepth;
  detail: Omit<PlaybookDetailConfig, 'printTicks'>;
}

export const PLAYBOOK_PRESETS: Record<PlaybookPreset, PlaybookPresetDef> = {
  compact: {
    id: 'compact',
    label: 'Compact',
    hint: 'Compact 22-page field playbook: cover + overview, checklist cards, action route, buy list, team summary, citation index.',
    assumptions: 'summary',
    detail: { slots: 'compact', coverage: 'brief', sources: 'index', turnLog: false },
  },
  full: {
    id: 'full',
    label: 'Full',
    hint: 'Full reference: separate slot pages, full team rules, full source claim cards with URLs, full assumptions appendix and turn log.',
    assumptions: 'full',
    detail: { slots: 'full', coverage: 'full', sources: 'full', turnLog: true },
  },
};

export function defaultPlaybookConfig(): PlaybookConfig {
  const preset = PLAYBOOK_PRESETS.compact;
  return {
    version: 2,
    preset: 'compact',
    sections: [...DEFAULT_PLAYBOOK_SECTIONS],
    pageSize: 'a4',
    margins: 'standard',
    colorMode: 'color',
    assumptions: preset.assumptions,
    detail: { ...preset.detail, printTicks: false },
    hideCompleted: false,
    includeConfigInJson: false,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function normalizePlaybookConfig(input: unknown, base: PlaybookConfig = defaultPlaybookConfig()): PlaybookConfig {
  if (!isRecord(input)) return { ...base, sections: [...base.sections], detail: { ...base.detail } };
  const presetInputValid = input.preset === 'compact' || input.preset === 'full';
  const preset: PlaybookPreset = presetInputValid ? input.preset as PlaybookPreset : base.preset;
  const presetChanged = presetInputValid && input.preset !== base.preset;
  const presetDef = PLAYBOOK_PRESETS[preset];
  const assumptions: PlaybookAssumptionDepth = input.assumptions === 'summary' || input.assumptions === 'full' || input.assumptions === 'none'
    ? input.assumptions
    : presetChanged ? presetDef.assumptions : base.assumptions;
  const detailIn = isRecord(input.detail) ? input.detail : {};
  const detailBase = presetChanged
    ? { ...presetDef.detail, printTicks: base.detail.printTicks }
    : { ...base.detail };
  const sources: PlaybookSourcesMode = detailIn.sources === 'off' || detailIn.sources === 'index' || detailIn.sources === 'full'
    ? detailIn.sources
    : detailBase.sources;
  const slots: PlaybookSlotDetail = detailIn.slots === 'compact' || detailIn.slots === 'full' ? detailIn.slots : detailBase.slots;
  const coverage: PlaybookCoverageDetail = detailIn.coverage === 'brief' || detailIn.coverage === 'full' ? detailIn.coverage : detailBase.coverage;
  const turnLog = typeof detailIn.turnLog === 'boolean' ? detailIn.turnLog : detailBase.turnLog;
  const printTicks = typeof detailIn.printTicks === 'boolean' ? detailIn.printTicks : detailBase.printTicks;
  const sections = Array.isArray(input.sections)
    ? normalizeSectionOrder(input.sections)
    : [...base.sections];
  return {
    version: 2,
    preset,
    sections,
    pageSize: input.pageSize === 'a4' || input.pageSize === 'letter' ? input.pageSize : base.pageSize,
    margins: input.margins === 'standard' || input.margins === 'narrow' ? input.margins : base.margins,
    colorMode: input.colorMode === 'color' || input.colorMode === 'ink' ? input.colorMode : base.colorMode,
    assumptions,
    detail: { slots, coverage, sources, turnLog, printTicks },
    hideCompleted: typeof input.hideCompleted === 'boolean' ? input.hideCompleted : base.hideCompleted,
    includeConfigInJson: typeof input.includeConfigInJson === 'boolean' ? input.includeConfigInJson : base.includeConfigInJson,
  };
}

/** Switch presets (detail levels + assumption depth) while keeping paper, section list and tick-printing choices. */
export function applyPlaybookPreset(config: PlaybookConfig, preset: PlaybookPreset): PlaybookConfig {
  const def = PLAYBOOK_PRESETS[preset];
  return normalizePlaybookConfig({
    ...config,
    preset,
    assumptions: def.assumptions,
    detail: {
      ...config.detail,
      ...def.detail,
      printTicks: config.detail.printTicks,
    },
  }, config);
}

export interface PlaybookConfigSelection {
  config: PlaybookConfig;
  /** True when this build has its own saved config instead of inheriting the global defaults. */
  isOverride: boolean;
}

/* Legacy section-only API (kept for compatibility and migration) */

export function readGlobalSections(storage: StorageLike | null = defaultStorage()): PlaybookSectionId[] {
  if (!storage) return [...DEFAULT_PLAYBOOK_SECTIONS];
  try {
    const raw = storage.getItem(DEFAULTS_KEY);
    if (!raw) return [...DEFAULT_PLAYBOOK_SECTIONS];
    return normalizeSections(JSON.parse(raw));
  } catch {
    return [...DEFAULT_PLAYBOOK_SECTIONS];
  }
}

export function saveGlobalSections(sections: PlaybookSectionId[], storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try { storage.setItem(DEFAULTS_KEY, JSON.stringify(normalizeSections(sections))); } catch { /* ignore quota */ }
}

export function readBuildSections(buildId: string, storage: StorageLike | null = defaultStorage()): PlaybookSelection {
  const global = readGlobalSections(storage);
  if (!storage) return { sections: global, isOverride: false };
  try {
    const raw = storage.getItem(buildKey(buildId));
    if (raw == null) return { sections: global, isOverride: false };
    return { sections: normalizeSections(JSON.parse(raw)), isOverride: true };
  } catch {
    return { sections: global, isOverride: false };
  }
}

export function saveBuildSections(buildId: string, sections: PlaybookSectionId[] | null, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    if (sections == null) storage.removeItem(buildKey(buildId));
    else storage.setItem(buildKey(buildId), JSON.stringify(normalizeSections(sections)));
  } catch { /* ignore quota */ }
}

/* Full config API */

export function readGlobalConfig(storage: StorageLike | null = defaultStorage()): PlaybookConfig {
  const base = defaultPlaybookConfig();
  if (!storage) return base;
  try {
    const rawV2 = storage.getItem(CONFIG_DEFAULTS_KEY);
    if (rawV2 != null) return normalizePlaybookConfig(JSON.parse(rawV2), base);
  } catch {
    // fall through to legacy v1 defaults
  }
  try {
    const rawV1 = storage.getItem(DEFAULTS_KEY);
    if (rawV1 != null) return { ...base, sections: normalizeSections(JSON.parse(rawV1)), detail: { ...base.detail } };
  } catch {
    // ignore malformed legacy data
  }
  return base;
}

export function saveGlobalConfig(config: PlaybookConfig, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  const normalized = normalizePlaybookConfig(config);
  try {
    storage.setItem(CONFIG_DEFAULTS_KEY, JSON.stringify(normalized));
    storage.setItem(DEFAULTS_KEY, JSON.stringify(normalized.sections));
  } catch { /* ignore quota */ }
}

export function readBuildConfig(buildId: string, storage: StorageLike | null = defaultStorage()): PlaybookConfigSelection {
  const global = readGlobalConfig(storage);
  if (!storage) return { config: { ...global, sections: [...global.sections], detail: { ...global.detail } }, isOverride: false };
  try {
    const rawV2 = storage.getItem(configBuildKey(buildId));
    if (rawV2 != null) {
      return { config: normalizePlaybookConfig(JSON.parse(rawV2), global), isOverride: true };
    }
  } catch {
    // fall through to legacy per-build sections
  }
  try {
    const rawV1 = storage.getItem(buildKey(buildId));
    if (rawV1 != null) {
      return { config: { ...global, sections: normalizeSections(JSON.parse(rawV1)), detail: { ...global.detail } }, isOverride: true };
    }
  } catch {
    // ignore malformed override
  }
  return { config: { ...global, sections: [...global.sections], detail: { ...global.detail } }, isOverride: false };
}

export function saveBuildConfig(buildId: string, config: PlaybookConfig | null, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    if (config == null) {
      storage.removeItem(configBuildKey(buildId));
      storage.removeItem(buildKey(buildId));
      return;
    }
    const normalized = normalizePlaybookConfig(config);
    storage.setItem(configBuildKey(buildId), JSON.stringify(normalized));
    storage.setItem(buildKey(buildId), JSON.stringify(normalized.sections));
  } catch { /* ignore quota */ }
}

/* --------------------------------------------------------------------------
   Check-off progress
   -------------------------------------------------------------------------- */

export interface PlaybookProgress {
  steps: string[];
  shop: string[];
}

export function readPlaybookProgress(buildId: string, storage: StorageLike | null = defaultStorage()): PlaybookProgress {
  if (!storage) return { steps: [], shop: [] };
  try {
    const raw = storage.getItem(progressKey(buildId));
    if (!raw) return { steps: [], shop: [] };
    const parsed = JSON.parse(raw) as Partial<PlaybookProgress>;
    return {
      steps: Array.isArray(parsed.steps) ? parsed.steps.filter((x): x is string => typeof x === 'string') : [],
      shop: Array.isArray(parsed.shop) ? parsed.shop.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { steps: [], shop: [] };
  }
}

export function writePlaybookProgress(buildId: string, progress: PlaybookProgress, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try { storage.setItem(progressKey(buildId), JSON.stringify(progress)); } catch { /* ignore quota */ }
}

export function resetPlaybookProgress(buildId: string, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try { storage.removeItem(progressKey(buildId)); } catch { /* ignore quota */ }
}

export function togglePlaybookProgress(buildId: string, kind: keyof PlaybookProgress, id: string, storage: StorageLike | null = defaultStorage()): PlaybookProgress {
  const progress = readPlaybookProgress(buildId, storage);
  const list = progress[kind];
  const idx = list.indexOf(id);
  if (idx >= 0) list.splice(idx, 1);
  else list.push(id);
  writePlaybookProgress(buildId, progress, storage);
  return progress;
}

export interface PlaybookProgressValidity {
  steps: Iterable<string>;
  shop: Iterable<string>;
  /** Legacy stored ids ("phase:step.id") mapped to the current stable semantic keys. */
  legacyStepMap?: Record<string, string>;
}

/**
 * Keep only progress ids that still exist in the current guide, migrating legacy ids where possible.
 * Completed counts must be computed from the reconciled result, never from raw stored data.
 */
export function reconcilePlaybookProgress(
  progress: PlaybookProgress,
  valid: PlaybookProgressValidity,
): { progress: PlaybookProgress; changed: boolean; removed: number; migrated: number } {
  const stepValid = new Set(valid.steps);
  const shopValid = new Set(valid.shop);
  const legacy = valid.legacyStepMap ?? {};
  let changed = false;
  let removed = 0;
  let migrated = 0;
  const clean = (list: string[], validSet: Set<string>, legacyMap?: Record<string, string>): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const raw of list) {
      let id = raw;
      if (legacyMap && !validSet.has(id) && legacyMap[id]) {
        id = legacyMap[id];
        if (validSet.has(id)) migrated += 1;
      }
      if (!validSet.has(id) || seen.has(id)) {
        changed = true;
        removed += 1;
        continue;
      }
      seen.add(id);
      out.push(id);
      if (id !== raw) changed = true;
    }
    return out;
  };
  const steps = clean(progress.steps, stepValid, legacy);
  const shop = clean(progress.shop, shopValid);
  return { progress: { steps, shop }, changed, removed, migrated };
}

/** Reconcile stored progress on load and persist the pruned list when stale ids were found. */
export function loadReconciledPlaybookProgress(
  buildId: string,
  valid: PlaybookProgressValidity,
  storage: StorageLike | null = defaultStorage(),
): PlaybookProgress {
  const raw = readPlaybookProgress(buildId, storage);
  const result = reconcilePlaybookProgress(raw, valid);
  if (result.changed) writePlaybookProgress(buildId, result.progress, storage);
  return result.progress;
}
