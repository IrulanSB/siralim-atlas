export type PlaybookSectionId =
  | 'summary' | 'overview' | 'slots' | 'team' | 'route' | 'shopping' | 'sources' | 'notes' | 'numbers';

export interface PlaybookSectionDef {
  id: PlaybookSectionId;
  label: string;
  hint: string;
  defaultOn: boolean;
}

export const PLAYBOOK_SECTIONS: PlaybookSectionDef[] = [
  { id: 'summary', label: 'Summary & legality', hint: 'Build title, checks, where it comes from and questions.', defaultOn: true },
  { id: 'overview', label: 'Party & team at a glance', hint: 'One-row party table plus spec, perks, Anointments, Relics, cards and Guilds.', defaultOn: true },
  { id: 'slots', label: 'Full slot pages', hint: 'One A4 page per filled creature slot with stats, traits, Artifact, Nether and Gems.', defaultOn: true },
  { id: 'team', label: 'Team rules', hint: 'Specialization / perks / Anointments page and Relics / cards / Guilds page.', defaultOn: true },
  { id: 'route', label: 'Acquisition route', hint: 'Compact phased checklist of every step, where to get it and what it costs.', defaultOn: true },
  { id: 'shopping', label: 'Shopping list', hint: 'Aggregated quantities, costs and places to buy everything the build needs.', defaultOn: true },
  { id: 'sources', label: 'Sources & evidence', hint: 'Compact source claims for every selected item (one canonical list per item).', defaultOn: true },
  { id: 'notes', label: 'Build notes & author setup', hint: 'Your notes plus the community author description, mandatory pieces, setup and weaknesses.', defaultOn: false },
  { id: 'numbers', label: 'Simulator summary', hint: 'Modeled damage, survivability, consistency, coverage and assumptions from the Numbers tab.', defaultOn: false },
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

export function normalizeSections(input: unknown): PlaybookSectionId[] {
  if (!Array.isArray(input)) return [...DEFAULT_PLAYBOOK_SECTIONS];
  const wanted = new Set(input.filter((x): x is string => typeof x === 'string'));
  return PLAYBOOK_SECTIONS.filter((s) => wanted.has(s.id)).map((s) => s.id);
}

const DEFAULTS_KEY = 'atlas.playbook.defaults.v1';
const buildKey = (id: string) => `atlas.playbook.build.${id}.v1`;
const progressKey = (id: string) => `atlas.playbook.progress.${id}.v1`;

export interface PlaybookSelection {
  sections: PlaybookSectionId[];
  /** True when this build has its own saved list instead of inheriting the global defaults. */
  isOverride: boolean;
}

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
