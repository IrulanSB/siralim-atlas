import type { TeamTab } from './types';

/** Last category selected in the Sheet's bottom panel (persisted per browser profile). */
export const TEAM_TAB_STORAGE_KEY = 'siralim.atlas.wb.teamTab';

export const TEAM_TAB_IDS: readonly TeamTab[] = [
  'spec', 'artifact', 'nether', 'gems', 'slotNotes', 'relics', 'cards', 'guilds', 'notes',
];

export const DEFAULT_TEAM_TAB: TeamTab = 'spec';

/** Legacy persisted/route values mapped onto the flattened categories. */
const LEGACY_TAB_MAP: Record<string, TeamTab> = {
  gear: 'artifact',
  slotnotes: 'slotNotes',
  staff: 'artifact',
  // Acquisition moved out of the Sheet categories onto the top workspace rail.
  acquisition: 'spec',
};

/**
 * Normalize an arbitrary stored value into a valid category. Unknown values fall back to the
 * sensible default (Spec & Perks); old `gear` selections migrate to Artifact.
 */
export function normalizeTeamTab(raw: unknown): TeamTab {
  if (typeof raw !== 'string') return DEFAULT_TEAM_TAB;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_TEAM_TAB;
  if ((TEAM_TAB_IDS as readonly string[]).includes(trimmed)) return trimmed as TeamTab;
  const legacy = LEGACY_TAB_MAP[trimmed.toLowerCase()];
  return legacy ?? DEFAULT_TEAM_TAB;
}

/** Read the remembered category; falls back to Spec & Perks when storage is unavailable/corrupt. */
export function readTeamTab(): TeamTab {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_TEAM_TAB;
    return normalizeTeamTab(window.localStorage.getItem(TEAM_TAB_STORAGE_KEY));
  } catch {
    return DEFAULT_TEAM_TAB;
  }
}

/** Persist the selected category; storage failures are ignored (in-memory state still works). */
export function writeTeamTab(tab: TeamTab): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TEAM_TAB_STORAGE_KEY, normalizeTeamTab(tab));
    }
  } catch {
    // Storage may be unavailable (private mode/quota); selection still holds for this session.
  }
}
