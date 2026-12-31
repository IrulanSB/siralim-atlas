/**
 * Pure settings search index + highlight helpers. Keeps section and field metadata in one
 * place so the Settings search box can filter sections and jump to matching fields.
 */
import { SETTINGS_SECTIONS, type SettingsSectionId } from './settingsSections';

export interface SettingsFieldDef {
  id: string;
  label: string;
  keywords?: readonly string[];
}

export interface SettingsSearchSectionDef {
  id: SettingsSectionId;
  fields: readonly SettingsFieldDef[];
}

export const SETTINGS_SEARCH_FIELDS: Readonly<Record<SettingsSectionId, readonly SettingsFieldDef[]>> = {
  sim: [
    { id: 'ally-level', label: 'Ally level', keywords: ['level', 'creature level'] },
    { id: 'turns', label: 'Turn horizon', keywords: ['turns', 'horizon'] },
    { id: 'gear-mode', label: 'Gear assumed', keywords: ['gear', 'benchmark', 'max gear', 'relics', 'gems'] },
    { id: 'scenario', label: 'Default scenario', keywords: ['scenario', 'real', 'realm', 'boss', 'auto', 'instability', 'insanity'] },
    { id: 'realm-depth', label: 'Realm depth', keywords: ['realm depth', 'rd', 'depth'] },
    { id: 'dummy-hp', label: 'Dummy HP', keywords: ['dummy', 'health'] },
    { id: 'dummy-defense', label: 'Dummy defense', keywords: ['dummy', 'defense'] },
    { id: 'baselines', label: 'Baselines', keywords: ['guild bonuses', 'mastery', 'knowledge', 'personality'] },
    { id: 'replay-speed', label: 'Replay speed', keywords: ['replay', 'speed', 'battle replay'] },
  ],
  optimize: [
    { id: 'goal-preset', label: 'Goal preset', keywords: ['goals', 'balanced', 'never die', 'turn-0', 'speed farm', 'boss killer', 'dot', 'stat stack', 'multi-cast', 'dodge', 'minions'] },
    { id: 'gear-policy', label: 'Artifact, Nether & gems', keywords: ['gear', 'artifact', 'nether', 'gem', 'gems', 'policy'] },
    { id: 'fusion-policy', label: 'Fusion policy', keywords: ['fusion'] },
    { id: 'partner-pool', label: 'Partner pool', keywords: ['partner', 'pool', 'scope'] },
    { id: 'stage-caps', label: 'Stage caps', keywords: ['stage', 'caps', 'gear caps'] },
    { id: 'spec-mode', label: 'Specialization mode', keywords: ['specialization', 'spec'] },
    { id: 'moves', label: 'Move groups', keywords: ['moves', 'roster', 'fusions', 'traits', 'gems', 'artifacts', 'relics', 'perks', 'cards'] },
    { id: 'bounds', label: 'Build cost & depth limits', keywords: ['soft cost', 'cheaper', 'hard realm depth', 'build cost', 'acquisition'] },
    { id: 'hard-rd', label: 'Max creature unlock depth', keywords: ['realm depth', 'rd cap', 'unlock'] },
    { id: 'max-cost', label: 'Max build cost', keywords: ['cost', 'build cost', 'brimstone', 'acquisition'] },
    { id: 'presets', label: 'Named presets', keywords: ['presets', 'save preset', 'global config'] },
  ],
  playbook: [
    { id: 'preset', label: 'Playbook preset', keywords: ['compact', 'full'] },
    { id: 'page-size', label: 'Page size', keywords: ['a4', 'letter', 'paper'] },
    { id: 'margins', label: 'Margins', keywords: ['margin', 'standard', 'narrow'] },
    { id: 'print-style', label: 'Print style', keywords: ['colour', 'color', 'ink'] },
    { id: 'assumptions', label: 'Assumptions', keywords: ['summary', 'full', 'none'] },
    { id: 'detail-levels', label: 'Detail levels', keywords: ['slots', 'sources', 'coverage'] },
    { id: 'turn-log', label: 'Turn log appendix', keywords: ['turn log', 'appendix'] },
    { id: 'print-ticks', label: 'Print current ticks', keywords: ['ticks', 'checklist'] },
    { id: 'hide-completed', label: 'Hide completed rows', keywords: ['completed', 'checklist'] },
    { id: 'sections', label: 'Default sections & order', keywords: ['sections', 'order', 'page order'] },
  ],
  advisor: [
    { id: 'scope', label: 'Default scope', keywords: ['scope', 'all advice', 'this slot', 'team'] },
    { id: 'confidence', label: 'Modeled & rules only', keywords: ['confidence', 'modeled', 'rules'] },
    { id: 'categories', label: 'Visible categories', keywords: ['categories', 'filters'] },
    { id: 'dismissed', label: 'Dismissed advice', keywords: ['dismissed', 'hidden advice', 'clear dismissals'] },
  ],
  compare: [
    { id: 'scenario-mode', label: 'Scenario mode', keywords: ['auto', 'custom scenario set', 'scenario set'] },
    { id: 'saved-set', label: 'Saved set', keywords: ['saved scenario set', 'gate difficulty'] },
    { id: 'save-session', label: 'Save current session as default', keywords: ['session', 'picks'] },
    { id: 'apply-session', label: 'Apply to session', keywords: ['session', 'apply'] },
    { id: 'clear-picks', label: 'Clear saved picks & set', keywords: ['clear', 'picks', 'scenario set'] },
    { id: 'base-mode', label: 'Compare base', keywords: ['base settings', 'sim defaults', 'custom base'] },
  ],
  storage: [
    { id: 'storage-health', label: 'Storage Health', keywords: ['save status', 'saved', 'saving', 'journal', 'local save', 'protected', 'persistence', 'last local commit'] },
    { id: 'cloud-backup', label: 'Cloud backup + versions & trash', keywords: ['cloud', 'sync', 'versions', 'trash', 'off-device', 'limits', 'quota', 'usage', 'automatic backup', 'local-only'] },
    { id: 'install-app', label: 'Install app', keywords: ['install', 'pwa', 'home screen', 'dock', 'safari', 'ios'] },
    { id: 'storage-usage', label: 'Storage usage', keywords: ['usage', 'meter', 'quota', 'full', 'estimate', 'browser storage', 'advanced storage details'] },
    { id: 'build-snapshots', label: 'Build snapshots', keywords: ['snapshot', 'restore', 'undo', 'backup', 'history', 'on this device'] },
    { id: 'storage-protection', label: 'Storage protection', keywords: ['persistent storage', 'persisted', 'eviction', 'browser storage', 'storage protection', 'automatic'] },
    { id: 'free-space', label: 'Free space safely', keywords: ['free space', 'cleanup', 'cache', 'quota'] },
    { id: 'clear-optimizer', label: 'Clear optimizer data', keywords: ['optimizer', 'results', 'jobs', 'clear'] },
    { id: 'export-backup', label: 'Export backup', keywords: ['backup', 'download', 'export'] },
    { id: 'import-backup', label: 'Import backup', keywords: ['backup', 'restore', 'import', 'upload'] },
    { id: 'last-export', label: 'Last export', keywords: ['backup date', 'last backup'] },
    { id: 'saved-builds', label: 'Saved builds', keywords: ['builds', 'library', 'clear builds', 'delete builds'] },
    { id: 'sim-data', label: 'Sim & replay defaults', keywords: ['sim', 'replay', 'clear'] },
    { id: 'optimizer-data', label: 'Optimizer data', keywords: ['optimizer', 'presets', 'configs', 'results', 'clear'] },
    { id: 'playbook-data', label: 'Playbook data', keywords: ['playbook', 'progress', 'defaults', 'clear'] },
    { id: 'advisor-data', label: 'Advisor data', keywords: ['advisor', 'dismissals', 'prefs', 'clear'] },
    { id: 'compare-data', label: 'Compare data', keywords: ['compare', 'picks', 'scenario set', 'clear'] },
    { id: 'codex-data', label: 'Codex favorites & recents', keywords: ['codex', 'favorites', 'recents', 'clear'] },
    { id: 'picker-data', label: 'Picker recents', keywords: ['picker', 'recents', 'clear'] },
    { id: 'submissions-data', label: 'Submission drafts & receipts', keywords: ['submissions', 'drafts', 'receipts', 'clear'] },
    { id: 'other-data', label: 'Other app preferences', keywords: ['preferences', 'home view', 'upgrade targets', 'clear'] },
    { id: 'api-cache', label: 'API cache', keywords: ['cache', 'votes', 'pending', 'shared'] },
    { id: 'session-data', label: 'Session data', keywords: ['session', 'recipes', 'picks', 'snapshots', 'scenario', 'clipboard', 'clear'] },
    { id: 'sprite-cache', label: 'Sprite image cache', keywords: ['cache', 'sprites', 'icons', 'images', 'clear'] },
    { id: 'app-shell-cache', label: 'Offline app-shell cache', keywords: ['cache', 'offline', 'service worker', 'app shell'] },
    { id: 'reset-settings', label: 'Reset settings only', keywords: ['danger zone', 'reset', 'keep builds'] },
    { id: 'delete-builds', label: 'Delete saved builds only', keywords: ['danger zone', 'delete', 'builds'] },
    { id: 'delete-everything', label: 'Delete everything', keywords: ['danger zone', 'delete', 'reset', 'clear all'] },
  ],
  account: [
    { id: 'account-status', label: 'Account status', keywords: ['profile', 'signed in', 'guest', 'username', 'display name'] },
    { id: 'cloud-sync', label: 'Cloud build sync', keywords: ['sync now', 'pending', 'last synced', 'upload local builds', 'conflicts', 'offline', 'automatic backup', 'local-only', 'outbox'] },
    { id: 'cloud-versions', label: 'Cloud version history', keywords: ['versions', 'history', 'restore', 'preview', 'last 5'] },
    { id: 'cloud-trash', label: 'Cloud trash', keywords: ['trash', 'restore', 'delete forever', 'purge', '30 days'] },
    { id: 'cloud-usage', label: 'Usage & limits', keywords: ['150 builds', '4 MB', '16 MB', 'storage', 'quota', 'versions', 'trash', 'daily credits'] },
    { id: 'account-password', label: 'Change password & log out', keywords: ['password', 'recovery codes', 'sign out', 'log out', 'session'] },
  ],
  shortcuts: [
    { id: 'palette', label: 'Command palette', keywords: ['ctrl k', 'cmd k', '⌘ k', 'search and jump'] },
    { id: 'settings-shortcut', label: 'Open Settings', keywords: ['ctrl ,', 'cmd ,', '⌘ ,', 'comma'] },
    { id: 'dialog-keys', label: 'Dialog, picker and list keys', keywords: ['esc', 'enter', 'arrows', 'escape'] },
    { id: 'workbench-shortcuts', label: 'Workbench shortcuts', keywords: ['slot', 'gear', 'undo', 'redo', 'alt c', 'alt v'] },
    { id: 'codex-shortcuts', label: 'Codex shortcuts', keywords: ['/', '[', ']', 'detail', 'tabs'] },
    { id: 'replay-shortcuts', label: 'Replay shortcuts', keywords: ['space', 'arrow keys', 'replay', 'turn'] },
  ],
  about: [
    { id: 'version', label: 'Version', keywords: ['app version', 'release'] },
    { id: 'snapshot', label: 'Data snapshot', keywords: ['snapshot', 'build', 'steam build'] },
    { id: 'ruleset', label: 'Ruleset', keywords: ['2.0', 'rules'] },
    { id: 'updates', label: 'Check for updates', keywords: ['update', 'service worker', 'offline cache'] },
    { id: 'offline-cache', label: 'Offline cache status', keywords: ['offline', 'cache', 'app shell', 'clear app-shell cache'] },
    { id: 'links', label: 'Changelog, Docs, GitHub', keywords: ['changelog', 'docs', 'documentation', 'github', 'links', 'help'] },
  ],
};

export interface SettingsSearchMatch {
  section: (typeof SETTINGS_SECTIONS)[number];
  fields: readonly SettingsFieldDef[];
  /** True when the query matched the section label/description/keywords directly. */
  sectionMatched: boolean;
}

export interface SettingsSearchResults {
  query: string;
  active: boolean;
  matches: SettingsSearchMatch[];
  sectionIds: SettingsSectionId[];
  totalFields: number;
}

export function tokenizeSettingsQuery(query: string): string[] {
  return String(query ?? '')
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function containsAll(haystack: string, tokens: readonly string[]): boolean {
  return tokens.every((token) => haystack.includes(normalize(token) || token.toLowerCase()));
}

export function searchSettings(query: string): SettingsSearchResults {
  const tokens = tokenizeSettingsQuery(query).map((token) => normalize(token)).filter(Boolean);
  const active = tokens.length > 0;
  if (!active) {
    return { query, active: false, matches: [], sectionIds: [], totalFields: 0 };
  }
  const matches: SettingsSearchMatch[] = [];
  let totalFields = 0;
  for (const section of SETTINGS_SECTIONS) {
    const sectionHay = normalize(
      `${section.label} ${section.description} ${section.keywords.join(' ')} ${section.id}`,
    );
    const sectionMatched = containsAll(sectionHay, tokens);
    const fields = (SETTINGS_SEARCH_FIELDS[section.id] ?? []).filter((field) => {
      const fieldHay = normalize(`${field.label} ${(field.keywords ?? []).join(' ')}`);
      if (containsAll(fieldHay, tokens)) return true;
      // Section-level match narrows to fields touching at least one query token.
      return sectionMatched && tokens.some((token) => fieldHay.includes(token));
    });
    if (!sectionMatched && fields.length === 0) continue;
    matches.push({ section, fields, sectionMatched });
    totalFields += fields.length;
  }
  return {
    query,
    active: true,
    matches,
    sectionIds: matches.map((m) => m.section.id),
    totalFields,
  };
}

export interface HighlightPart {
  text: string;
  match: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Split text into highlighted/unhighlighted parts for every query token. */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const tokens = tokenizeSettingsQuery(query).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!text) return [];
  if (tokens.length === 0) return [{ text, match: false }];
  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'ig');
  const parts: HighlightPart[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > lastIndex) parts.push({ text: text.slice(lastIndex, index), match: false });
    parts.push({ text: match[0], match: true });
    lastIndex = index + match[0].length;
  }
  if (lastIndex < text.length) parts.push({ text: text.slice(lastIndex), match: false });
  return parts.length > 0 ? parts : [{ text, match: false }];
}
