import type { SimOptions } from './types';

/**
 * Realm Instability (0-5) — honest research-backed status.
 *
 * Installed 2.0 game strings (codex + teleportation shrine UI + tutorial; see
 * pipeline/instability_research.json and docs/INSTABILITY_RESEARCH.md) establish:
 *  - the 0-5 scale (0 = off), and
 *  - qualitative effects: other-realm creatures can spawn, more/stronger Realm
 *    Properties, enemies have a chance to be Fused, greater rewards, more Gate
 *    key fragments from Nether Bosses.
 *
 * No per-level numeric table (extra Realm Properties count, fusion chance,
 * stat/reward scaling) is published in the readable game strings, localization
 * or snapshot. Therefore this module intentionally applies NO modifiers.
 * `nemesisModifiers` (16) and `realmProperties` (67 labels) are separate
 * reference-only systems and are NEVER substituted as Instability modifiers.
 */
export const INSTABILITY_MIN = 0;
export const INSTABILITY_MAX = 5;
export const INSTABILITY_STATUS = 'not_modeled' as const;
export const INSTABILITY_NOT_MODELED_LABEL = 'Not modeled in snapshot';
export const INSTABILITY_RESEARCH_FILE = 'pipeline/instability_research.json';

export type InstabilityStatus = typeof INSTABILITY_STATUS;

export interface InstabilityEffectDoc {
  id: 'cross-realm-spawns' | 'more-stronger-realm-properties' | 'enemy-fusion-chance' | 'greater-rewards' | 'gate-key-fragments' | 'gate-companion-randomization';
  summary: string;
  quote: string;
  sourceKey: string;
  magnitudeDocumented: false;
  modeled: false;
}

export interface InstabilitySourceDoc {
  key: string;
  table: 'codex.json' | 'ui.json' | 'wiki';
  text: string;
}

export interface InstabilityMetadata {
  status: InstabilityStatus;
  level: number;
  scale: { min: 0; max: 5; off: 0; label: string };
  statusLabel: string;
  /** Always empty: no invented or reference-substituted modifiers. */
  modifiers: readonly never[];
  appliesToSimulation: false;
  rewardEffectsModeled: false;
  documentedEffects: InstabilityEffectDoc[];
  sources: InstabilitySourceDoc[];
  summary: string;
  reason: string;
  researchFile: string;
  neverSubstitute: string;
}

const EFFECTS: InstabilityEffectDoc[] = [
  {
    id: 'cross-realm-spawns',
    summary: 'Creatures from other realms can spawn in realms where they normally could not be found.',
    quote: "Creatures from other realms can spawn in realms they normally couldn't be found in.",
    sourceKey: 'L_CODD_REALMS_REALM_INSTABILITY',
    magnitudeDocumented: false,
    modeled: false,
  },
  {
    id: 'more-stronger-realm-properties',
    summary: 'The number of Realm Properties increases and they are stronger; the Teleshrine UI shows "Extra Realm Properties: {1}".',
    quote: "Number of Realm Properties will increase and they'll all be stronger.",
    sourceKey: 'L_CODD_REALMS_REALM_INSTABILITY',
    magnitudeDocumented: false,
    modeled: false,
  },
  {
    id: 'enemy-fusion-chance',
    summary: 'Enemies have a chance to be Fused.',
    quote: 'Enemies have a chance to be Fused.',
    sourceKey: 'L_CODD_REALMS_REALM_INSTABILITY',
    magnitudeDocumented: false,
    modeled: false,
  },
  {
    id: 'greater-rewards',
    summary: 'Greater rewards from realms at higher Instability.',
    quote: 'In return for the increased difficulty that comes with Realm Instability, you will earn greater rewards from these realms as well.',
    sourceKey: 'L_CODD_REALMS_REALM_INSTABILITY',
    magnitudeDocumented: false,
    modeled: false,
  },
  {
    id: 'gate-key-fragments',
    summary: 'Higher Instability yields more Gate key fragments/keys from Nether Bosses.',
    quote: 'The higher your Realm Instability, the more Key Fragments you\'ll receive.',
    sourceKey: 'L_CODD_GATEOFTHEGODS_GATE_OF_THE_GODS_KEYS',
    magnitudeDocumented: false,
    modeled: false,
  },
  {
    id: 'gate-companion-randomization',
    summary: 'After entering a realm with Instability on, Gate of the Gods fights also use random creatures instead of native ones (wiki).',
    quote: 'If the last time you entered a realm was with Realm Instability on, it causes fights in Gate of the Gods to ALSO have random creatures instead of native ones.',
    sourceKey: 'gate_wiki.json',
    magnitudeDocumented: false,
    modeled: false,
  },
];

const SOURCES: InstabilitySourceDoc[] = [
  {
    key: 'L_CODD_REALMS_REALM_INSTABILITY',
    table: 'codex.json',
    text: "Later on, you will be able to adjust a value called Realm Instability at the Teleportation Shrine. Realm Instability can be set from 1 to 5, or you can simply turn it off by setting it to 0.\n\nRealm Instability has several effects on your realms:\n- Creatures from other realms can spawn in realms they normally couldn't be found in.\n- Number of Realm Properties will increase and they'll all be stronger.\n- Enemies have a chance to be Fused.\n\nIn return for the increased difficulty that comes with Realm Instability, you will earn greater rewards from these realms as well.",
  },
  {
    key: 'L_TELESHRINE_INSTABILITY_INFO2',
    table: 'ui.json',
    text: 'Extra Realm Properties: {1} (1 = number of extra realm properties)',
  },
  {
    key: 'L_TUTORIAL_DESC_REALM_INSTABILITY',
    table: 'ui.json',
    text: 'Realm Instability can be set from 1 to 5, or you can simply turn it off by setting it to 0.',
  },
  {
    key: 'gate_wiki.json',
    table: 'wiki',
    text: 'If the last time you entered a realm was with Realm Instability on, it causes fights in Gate of the Gods to ALSO have random creatures instead of native ones.',
  },
];

const METADATA_CACHE: InstabilityMetadata[] = Array.from({ length: INSTABILITY_MAX + 1 }, (_, level) => ({
  status: INSTABILITY_STATUS,
  level,
  scale: { min: 0, max: 5, off: 0, label: '0 = Off · 1-5 = Instability levels' },
  statusLabel: INSTABILITY_NOT_MODELED_LABEL,
  modifiers: [],
  appliesToSimulation: false,
  rewardEffectsModeled: false,
  documentedEffects: EFFECTS,
  sources: SOURCES,
  summary: level === 0
    ? 'Instability 0 (off). Realm Instability 0-5 is not modeled in this snapshot: no modifiers are applied.'
    : `Instability ${level} selected. Realm Instability 0-5 is not modeled in this snapshot: only qualitative 2.0 game-string effects are documented, so no modifiers are applied.`,
  reason: 'Installed 2.0 strings document the 0-5 scale and qualitative effects (cross-realm spawns, more/stronger Realm Properties, enemy Fusion chance, greater rewards, Gate key fragments) but no per-level numeric magnitudes, fusion chances or property counts. No modifiers are invented.',
  researchFile: INSTABILITY_RESEARCH_FILE,
  neverSubstitute: 'Nemesis modifiers (16) and realm property labels (67) are reference-only and are never used as Instability modifiers.',
}));

export function normalizeInstabilityLevel(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 0;
  return Math.max(INSTABILITY_MIN, Math.min(INSTABILITY_MAX, Math.round(n)));
}

/** Pure Settings/Run helper: set Instability 0-5 without touching any other simulation field. */
export function applyInstabilityOverride(options: SimOptions, level: unknown): SimOptions {
  return { ...options, instability: normalizeInstabilityLevel(level) };
}

/** Honest metadata for a 0-5 Instability level; never changes combat. */
export function resolveInstabilityMetadata(level: unknown): InstabilityMetadata {
  return METADATA_CACHE[normalizeInstabilityLevel(level)]!;
}

export function describeInstability(level: unknown): string {
  const l = normalizeInstabilityLevel(level);
  return l === 0 ? 'Instability 0 (Off) · Not modeled in snapshot' : `Instability ${l} · Not modeled in snapshot`;
}

/** UI option labels for Instability 0-5 (all honestly marked not modeled). */
export function instabilityOptions(): { value: number; label: string; status: InstabilityStatus }[] {
  return Array.from({ length: INSTABILITY_MAX + 1 }, (_, value) => ({
    value,
    label: value === 0 ? 'Instability 0 (Off)' : `Instability ${value}`,
    status: INSTABILITY_STATUS,
  }));
}

export function instabilityStatusSummary(level: unknown): {
  status: InstabilityStatus;
  statusLabel: string;
  level: number;
  appliesToSimulation: false;
  modifiers: [];
  researchFile: string;
} {
  const meta = resolveInstabilityMetadata(level);
  return {
    status: meta.status,
    statusLabel: meta.statusLabel,
    level: meta.level,
    appliesToSimulation: false,
    modifiers: [],
    researchFile: meta.researchFile,
  };
}
