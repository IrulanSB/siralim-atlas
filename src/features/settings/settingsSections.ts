import type { BackupStorage } from '../../lib/backup';

/** Grouped category rail for the full-page Settings hub. */
export const SETTINGS_GROUPS = [
  { id: 'play', label: 'Play' },
  { id: 'data', label: 'Data' },
  { id: 'app', label: 'App' },
] as const;

export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]['id'];

/**
 * Settings sections in rail order. `id` is the canonical `?section=` value; aliases below keep
 * older palette/data-tool deep links landing on the right section.
 */
export const SETTINGS_SECTIONS = [
  {
    id: 'sim',
    label: 'Sim & replay',
    group: 'play',
    description: 'Defaults for Numbers, Optimize and Compare.',
    keywords: ['sim', 'simulator', 'replay', 'speed', 'scenario', 'level', 'turns', 'gear', 'baseline', 'dummy'],
  },
  {
    id: 'optimize',
    label: 'Optimize',
    group: 'play',
    description: 'Global fallback config for Optimize.',
    keywords: ['optimizer', 'optimize', 'goals', 'presets', 'fusion', 'partner', 'moves', 'locks', 'caps'],
  },
  {
    id: 'playbook',
    label: 'Playbook',
    group: 'play',
    description: 'Sheet defaults for builds without an override.',
    keywords: ['playbook', 'pdf', 'print', 'sections', 'margins', 'page size', 'compact', 'full'],
  },
  {
    id: 'advisor',
    label: 'Advisor',
    group: 'play',
    description: 'Default filters for the Advisor panel.',
    keywords: ['advisor', 'advice', 'categories', 'scope', 'confidence', 'dismissed'],
  },
  {
    id: 'compare',
    label: 'Compare',
    group: 'play',
    description: 'Launch defaults and saved picks for Compare.',
    keywords: ['compare', 'picks', 'scenario set', 'base settings', 'benchmarks'],
  },
  {
    id: 'storage',
    label: 'Storage & backup',
    group: 'data',
    description: 'Local saves, snapshots, backup files, cloud backup and cleanup.',
    keywords: ['storage', 'backup', 'export', 'import', 'restore', 'snapshots', 'persistent storage', 'protected', 'data', 'reset', 'delete', 'clear', 'cache', 'api cache', 'session', 'danger', 'usage', 'quota', 'free space', 'install'],
  },
  {
    id: 'account',
    label: 'Account & sync',
    group: 'data',
    description: 'Optional cloud backup account, profile and sync.',
    keywords: ['account', 'profile', 'sync', 'cloud backup', 'login', 'sign in', 'password', 'recovery', 'upload', 'conflict', 'usage', 'versions', 'trash'],
  },
  {
    id: 'shortcuts',
    label: 'Shortcuts',
    group: 'app',
    description: 'Keyboard shortcuts in the app.',
    keywords: ['shortcuts', 'keyboard', 'keys', 'hotkeys', 'palette'],
  },
  {
    id: 'about',
    label: 'About & updates',
    group: 'app',
    description: 'Version, data snapshot, links and offline status.',
    keywords: ['about', 'updates', 'version', 'snapshot', 'ruleset', 'offline', 'cache', 'changelog', 'docs', 'github', 'help'],
  },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

/** First-visit landing section when the URL has no `?section=` and nothing is remembered. */
export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = 'storage';

export const SETTINGS_SECTION_QUERY_PARAM = 'section';

/** localStorage key remembering the last open section (app-pref namespace so backups keep it). */
export const SETTINGS_LAST_SECTION_KEY = 'siralim.atlas.settings.section';

export const SETTINGS_SECTION_IDS: readonly SettingsSectionId[] = SETTINGS_SECTIONS.map((s) => s.id);

/** Older section ids / likely palette aliases mapped onto the canonical ids. */
export const SETTINGS_SECTION_ALIASES: Readonly<Record<string, SettingsSectionId>> = {
  optimizer: 'optimize',
  optimize: 'optimize',
  backup: 'storage',
  'data-backup': 'storage',
  tools: 'storage',
  'data-tools': 'storage',
  data: 'storage',
  'storage-backup': 'storage',
  'sim-replay': 'sim',
  'sim-and-replay': 'sim',
  account: 'account',
  profile: 'account',
  sync: 'account',
  cloud: 'account',
  'cloud-sync': 'account',
  app: 'about',
  updates: 'about',
  'app-updates': 'about',
  'app-and-updates': 'about',
  'about-updates': 'about',
  about: 'about',
};

export function isSettingsSectionId(value: unknown): value is SettingsSectionId {
  return typeof value === 'string' && (SETTINGS_SECTION_IDS as readonly string[]).includes(value);
}

/** Normalize a raw query value or stored value to a canonical section id (or null). */
export function normalizeSettingsSection(raw: unknown): SettingsSectionId | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  if (!key) return null;
  if (isSettingsSectionId(key)) return key;
  return SETTINGS_SECTION_ALIASES[key] ?? null;
}

export function readStoredSettingsSection(storage: BackupStorage | null | undefined): SettingsSectionId | null {
  if (!storage) return null;
  try {
    return normalizeSettingsSection(storage.getItem(SETTINGS_LAST_SECTION_KEY));
  } catch {
    return null;
  }
}

export function writeStoredSettingsSection(storage: BackupStorage | null | undefined, section: SettingsSectionId): void {
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_LAST_SECTION_KEY, section);
  } catch {
    // Storage blocked/full: remembering the section is best-effort.
  }
}

export interface SettingsSearchSelection {
  /** Raw `?section=` value as present in the URL, if any. */
  raw: string | null;
  /** Canonical id (aliases normalized) or null when missing/unknown. */
  section: SettingsSectionId | null;
}

export function readSettingsSectionFromSearch(search: string): SettingsSearchSelection {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  } catch {
    return { raw: null, section: null };
  }
  const raw = params.get(SETTINGS_SECTION_QUERY_PARAM);
  return { raw, section: normalizeSettingsSection(raw) };
}

export interface ResolvedSettingsSection {
  section: SettingsSectionId;
  source: 'query' | 'stored' | 'default';
}

/** Resolve the visible section: valid query wins, then remembered section, then the default. */
export function resolveSettingsSection(
  querySection: SettingsSectionId | null,
  storedSection: SettingsSectionId | null,
): ResolvedSettingsSection {
  if (querySection) return { section: querySection, source: 'query' };
  if (storedSection) return { section: storedSection, source: 'stored' };
  return { section: DEFAULT_SETTINGS_SECTION, source: 'default' };
}

/** Deep-link path used by the palette/shell and internal Settings links. */
export function settingsSectionPath(section: SettingsSectionId): string {
  return `/settings?${SETTINGS_SECTION_QUERY_PARAM}=${encodeURIComponent(section)}`;
}

export function settingsSectionLabel(id: SettingsSectionId): string {
  return SETTINGS_SECTIONS.find((s) => s.id === id)?.label ?? id;
}

export function settingsGroupLabel(id: SettingsGroupId): string {
  return SETTINGS_GROUPS.find((g) => g.id === id)?.label ?? id;
}

/** Legacy DOM id helper retained for existing tests/links. */
export function settingsSectionDomId(id: SettingsSectionId): string {
  return `settings-sec-${id}`;
}
