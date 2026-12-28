import type { BoxKind, TeamTab } from './types';

/** Last box selected in the Sheet's grouped panel (persisted per browser profile). */
export const TEAM_TAB_STORAGE_KEY = 'siralim.atlas.wb.teamTab';

export const TEAM_TAB_IDS: readonly TeamTab[] = [
  'spec', 'slot', 'artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes',
];

export const DEFAULT_TEAM_TAB: TeamTab = 'spec';

/** Legacy persisted/route values mapped onto the grouped visual boxes. */
const LEGACY_TAB_MAP: Record<string, TeamTab> = {
  gear: 'artifact',
  slotnotes: 'slot',
  slotnote: 'slot',
  staff: 'artifact',
  // Acquisition moved out of the Sheet categories onto the top workspace rail.
  acquisition: 'spec',
};

/** Normalize an arbitrary stored value into a valid box id. Unknown values fall back to Spec & Perks. */
export function normalizeTeamTab(raw: unknown): TeamTab {
  if (typeof raw !== 'string') return DEFAULT_TEAM_TAB;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_TEAM_TAB;
  if ((TEAM_TAB_IDS as readonly string[]).includes(trimmed)) return trimmed as TeamTab;
  const legacy = LEGACY_TAB_MAP[trimmed.toLowerCase()];
  return legacy ?? DEFAULT_TEAM_TAB;
}

/** Read the remembered box; falls back to Spec & Perks when storage is unavailable/corrupt. */
export function readTeamTab(): TeamTab {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_TEAM_TAB;
    return normalizeTeamTab(window.localStorage.getItem(TEAM_TAB_STORAGE_KEY));
  } catch {
    return DEFAULT_TEAM_TAB;
  }
}

/**
 * Read a remembered box only when the user actually chose one (null when nothing stored).
 * Used so a fresh workbench load keeps the creature Inspector rather than defaulting to Spec.
 */
export function readRememberedBox(): BoxKind | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(TEAM_TAB_STORAGE_KEY);
    if (raw == null || !raw.trim()) return null;
    return normalizeTeamTab(raw);
  } catch {
    return null;
  }
}

/** Persist the selected box; storage failures are ignored (in-memory state still works). */
export function writeTeamTab(box: BoxKind): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(TEAM_TAB_STORAGE_KEY, normalizeTeamTab(box));
    }
  } catch {
    // Storage may be unavailable (private mode/quota); selection still holds for this session.
  }
}
