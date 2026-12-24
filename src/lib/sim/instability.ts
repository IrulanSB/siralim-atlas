import type { SimOptions } from './types';

/**
 * Realm Instability (0-5) — partially modeled with honest labels.
 *
 * The game's real name is Realm Instability (not "Insanity"); range 0-5, 0 = off.
 * Unlocked after the Realm Depth 33 story boss; not available on story-boss depths.
 *
 * Installed 2.0 game strings + wiki establish:
 *  - the 0-5 scale (0 = off);
 *  - enemies have a chance to be Fused;
 *  - number of Realm Properties increases (Realm Properties make enemies stronger);
 *  - creatures from other realms can spawn; greater rewards; more Gate key fragments;
 *  - Gate fights use random companions if the last realm entered had Instability on.
 *
 * No per-level numeric fusion-chance, stat-multiplier or property-power table is
 * published, and Realm Instability is NOT Game Difficulty (0-10 Gate tiers).
 *
 * What this module models:
 *  - Enemy fusion presence: deterministic, labeled MODELING APPROXIMATION
 *    (15% chance per Instability level, capped at 75%) applied to non-boss enemies in
 *    eligible scenarios (realm / master / custom). Real creature fusion math + fused trait.
 *  - Extra Realm Properties counted as metadata only: 2 per Instability level (wiki:
 *    one shown + one hidden). Their effects are NOT simulated; no property labels or
 *    nemesis modifiers are substituted.
 *  - Everything else is reported as documented-but-not-modeled: no invented flat
 *    enemy level/stat multiplier, no cross-realm roster replacement, no reward scaling.
 */
export const INSTABILITY_MIN = 0;
export const INSTABILITY_MAX = 5;
export const INSTABILITY_STATUS = 'partially_modeled' as const;
export const INSTABILITY_STATUS_LABEL = 'Enemy fusion modeled (approx); Realm Properties not simulated';
/** @deprecated Legacy export kept for existing callers; prefer INSTABILITY_STATUS_LABEL. */
export const INSTABILITY_NOT_MODELED_LABEL = INSTABILITY_STATUS_LABEL;
export const INSTABILITY_RESEARCH_FILE = 'pipeline/instability_research.json';
export const INSTABILITY_UNLOCK_REALM_DEPTH = 33;
export const INSTABILITY_FUSION_PCT_PER_LEVEL = 15;
export const INSTABILITY_FUSION_PCT_CAP = 75;
export const INSTABILITY_EXTRA_PROPERTIES_PER_LEVEL = 2;

export type InstabilityStatus = typeof INSTABILITY_STATUS;

export interface InstabilityEffectDoc {
  id: 'cross-realm-spawns' | 'more-stronger-realm-properties' | 'enemy-fusion-chance' | 'greater-rewards' | 'gate-key-fragments' | 'gate-companion-randomization';
  summary: string;
  quote: string;
  sourceKey: string;
  magnitudeDocumented: boolean;
  modeled: boolean;
  /** How the simulator treats this effect. */
  modeling: 'modeled-approximation' | 'presence-only' | 'not-modeled';
}

export interface InstabilitySourceDoc {
  key: string;
  table: 'codex.json' | 'ui.json' | 'wiki';
  text: string;
}

export interface InstabilityModifier {
  id: string;
  label: string;
  status: 'modeled-approximation' | 'not-modeled';
  detail: string;
}

export interface InstabilityMetadata {
  status: InstabilityStatus;
  level: number;
  scale: { min: 0; max: 5; off: 0; label: string };
  statusLabel: string;
  /** Concrete modeled effect descriptors (empty at level 0). */
  modifiers: InstabilityModifier[];
  /** True when any effect is applied in simulation (fusion approximation at level > 0). */
  appliesToSimulation: boolean;
  rewardEffectsModeled: false;
  /** Modeling approximation: probability (0-1) used to fuse eligible non-boss enemies. */
  fusionChance: number;
  fusionChancePct: number;
  /** Wiki count: 2 extra Realm Properties per Instability level (one shown + one hidden). Effects not simulated. */
  extraRealmProperties: number;
  unlockRealmDepth: number;
  documentedEffects: InstabilityEffectDoc[];
  sources: InstabilitySourceDoc[];
  summary: string;
  reason: string;
  researchFile: string;
  neverSubstitute: string;
}

export function normalizeInstabilityLevel(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return 0;
  return Math.max(INSTABILITY_MIN, Math.min(INSTABILITY_MAX, Math.round(n)));
}

/** Modeling approximation for the undocumented per-level enemy fusion chance (0-1). */
export function instabilityFusionChance(level: unknown): number {
  const l = normalizeInstabilityLevel(level);
  if (l <= 0) return 0;
  return Math.min(INSTABILITY_FUSION_PCT_CAP, l * INSTABILITY_FUSION_PCT_PER_LEVEL) / 100;
}

export function instabilityFusionChancePct(level: unknown): number {
  return Math.round(instabilityFusionChance(level) * 100);
}

/** Wiki-documented extra Realm Property count (metadata only; effects are not simulated). */
export function instabilityExtraProperties(level: unknown): number {
  return normalizeInstabilityLevel(level) * INSTABILITY_EXTRA_PROPERTIES_PER_LEVEL;
}

/** Pure Settings/Run helper: set Instability 0-5 without touching any other simulation field. */
export function applyInstabilityOverride(options: SimOptions, level: unknown): SimOptions {
  return { ...options, instability: normalizeInstabilityLevel(level) };
}

const EFFECTS: InstabilityEffectDoc[] = [
  {
    id: 'enemy-fusion-chance',
    summary: 'Enemies have a chance to be Fused. Modeled as a deterministic approximation (15% per level, capped at 75%) for eligible non-boss enemies; real fusion stat averaging and fused trait apply.',
    quote: 'Enemies have a chance to be Fused.',
    sourceKey: 'L_CODD_REALMS_REALM_INSTABILITY',
    magnitudeDocumented: false,
    modeled: true,
    modeling: 'modeled-approximation',
  },
  {
    id: 'more-stronger-realm-properties',
    summary: 'The number of Realm Properties increases and they are stronger; the Teleshrine UI shows "Extra Realm Properties: {1}". Presence is surfaced as metadata (wiki: 2 per Instability level, one shown + one hidden); property effects are not simulated.',
    quote: "Number of Realm Properties will increase and they'll all be stronger.",
    sourceKey: 'L_CODD_REALMS_REALM_INSTABILITY',
    magnitudeDocumented: false,
    modeled: false,
    modeling: 'presence-only',
  },
  {
    id: 'cross-realm-spawns',
    summary: 'Creatures from other realms can spawn in realms where they normally could not be found. Not modeled: scenario rosters stay data-backed.',
    quote: "Creatures from other realms can spawn in realms they normally couldn't be found in.",
    sourceKey: 'L_CODD_REALMS_REALM_INSTABILITY',
    magnitudeDocumented: false,
    modeled: false,
    modeling: 'not-modeled',
  },
  {
    id: 'greater-rewards',
    summary: 'Greater rewards from realms at higher Instability. Not modeled (no combat effect or published multiplier).',
    quote: 'In return for the increased difficulty that comes with Realm Instability, you will earn greater rewards from these realms as well.',
    sourceKey: 'L_CODD_REALMS_REALM_INSTABILITY',
    magnitudeDocumented: false,
    modeled: false,
    modeling: 'not-modeled',
  },
  {
    id: 'gate-key-fragments',
    summary: 'Higher Instability yields more Gate key fragments/keys from Nether Bosses. Not modeled.',
    quote: 'The higher your Realm Instability, the more Key Fragments you\'ll receive.',
    sourceKey: 'L_CODD_GATEOFTHEGODS_GATE_OF_THE_GODS_KEYS',
    magnitudeDocumented: false,
    modeled: false,
    modeling: 'not-modeled',
  },
  {
    id: 'gate-companion-randomization',
    summary: 'After entering a realm with Instability on, Gate of the Gods fights also use random creatures instead of native ones (wiki). Not modeled: Gate companions stay a labeled representative sample.',
    quote: 'If the last time you entered a realm was with Realm Instability on, it causes fights in Gate of the Gods to ALSO have random creatures instead of native ones.',
    sourceKey: 'gate_wiki.json',
    magnitudeDocumented: false,
    modeled: false,
    modeling: 'not-modeled',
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
  {
    key: 'realms_wiki.json',
    table: 'wiki',
    text: 'Realm Instability (community wiki): each Instability level adds two Realm Properties (one shown, one hidden). Property magnitudes remain undocumented in the readable snapshot.',
  },
];

function buildMetadata(level: number): InstabilityMetadata {
  const fusionPct = instabilityFusionChancePct(level);
  const extraProps = instabilityExtraProperties(level);
  const modifiers: InstabilityModifier[] = level === 0 ? [] : [
    {
      id: 'enemy-fusion-chance',
      label: `Enemy fusion chance ≈ ${fusionPct}% (modeled approximation)`,
      status: 'modeled-approximation',
      detail: `Deterministic ${fusionPct}% chance per eligible non-boss enemy (${INSTABILITY_FUSION_PCT_PER_LEVEL}% per level, capped at ${INSTABILITY_FUSION_PCT_CAP}%). The real game's exact chance is not published; this is a labeled simulator model.`,
    },
    {
      id: 'realm-properties',
      label: `${extraProps} extra Realm Properties (not simulated)`,
      status: 'not-modeled',
      detail: 'Wiki: 2 extra Realm Properties per Instability level (one shown + one hidden). Their effects and magnitudes are not simulated; no invented property modifiers are applied.',
    },
  ];
  return {
    status: INSTABILITY_STATUS,
    level,
    scale: { min: 0, max: 5, off: 0, label: '0 = Off · 1-5 = Realm Instability levels' },
    statusLabel: INSTABILITY_STATUS_LABEL,
    modifiers,
    appliesToSimulation: level > 0,
    rewardEffectsModeled: false,
    fusionChance: instabilityFusionChance(level),
    fusionChancePct: fusionPct,
    extraRealmProperties: extraProps,
    unlockRealmDepth: INSTABILITY_UNLOCK_REALM_DEPTH,
    documentedEffects: EFFECTS,
    sources: SOURCES,
    summary: level === 0
      ? 'Realm Instability 0 (off). No Instability modifiers applied.'
      : `Realm Instability ${level}: modeled as an approx ${fusionPct}% enemy fusion chance for eligible non-boss enemies; ${extraProps} extra Realm Properties are present but not simulated. No flat enemy level/stat multiplier is applied.`,
    reason: 'Installed 2.0 strings and the wiki document the 0-5 scale and qualitative effects, but publish no per-level fusion chance, property power or stat table. Enemy fusion presence is modeled with an explicit labeled approximation; Realm Properties are counted but not simulated; no stat multiplier is invented.',
    researchFile: INSTABILITY_RESEARCH_FILE,
    neverSubstitute: 'Nemesis modifiers (16) and realm property labels (67) are reference-only and are never used as Instability modifiers.',
  };
}

const METADATA_CACHE: InstabilityMetadata[] = Array.from({ length: INSTABILITY_MAX + 1 }, (_, level) => buildMetadata(level));

/** Honest metadata for a 0-5 Instability level; fusion approximation applies at level > 0. */
export function resolveInstabilityMetadata(level: unknown): InstabilityMetadata {
  return METADATA_CACHE[normalizeInstabilityLevel(level)]!;
}

export function describeInstability(level: unknown): string {
  const l = normalizeInstabilityLevel(level);
  if (l === 0) return 'Instability 0 (Off)';
  return `Instability ${l} · enemy fusion ~${instabilityFusionChancePct(l)}% (modeled approx) · ${instabilityExtraProperties(l)} extra Realm Properties (not simulated)`;
}

/** UI option labels for Instability 0-5. */
export function instabilityOptions(): { value: number; label: string; status: InstabilityStatus }[] {
  return Array.from({ length: INSTABILITY_MAX + 1 }, (_, value) => ({
    value,
    label: value === 0
      ? 'Instability 0 (Off)'
      : `Instability ${value} · ~${instabilityFusionChancePct(value)}% enemy fusion (approx)`,
    status: INSTABILITY_STATUS,
  }));
}

export function instabilityStatusSummary(level: unknown): {
  status: InstabilityStatus;
  statusLabel: string;
  level: number;
  appliesToSimulation: boolean;
  modifiers: InstabilityModifier[];
  researchFile: string;
} {
  const meta = resolveInstabilityMetadata(level);
  return {
    status: meta.status,
    statusLabel: meta.statusLabel,
    level: meta.level,
    appliesToSimulation: meta.appliesToSimulation,
    modifiers: [...meta.modifiers],
    researchFile: meta.researchFile,
  };
}
