import type { AppData, Build } from './types';

/**
 * Content-fingerprint helpers for build-derived memoization.
 *
 * Semantic fields affect validation / Advisor / optimizer results. Display-only and
 * checklist fields (name, timestamps, free-form notes, item notes, acquisition ticks)
 * never affect those results, so editing them must reuse cached work.
 */

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function hashString(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Fields included in the semantic fingerprint:
 * - party semantic fields: creature/fusion, artifact, artifact trait, personality, nether
 *   blueprint (minus its free-form note), gems, manual gemSlotBonus
 * - specialization, perks (ranks + order), anointments, ascension override
 * - relics, card targets, guild targets
 * - macros (planning content, intentionally included)
 *
 * Excluded: name, createdAt/updatedAt, build.notes, slot.notes, nether.note,
 * build.itemNotes and build.acquisitionDone.
 */
export function buildSemanticFingerprint(build: Build, data?: Pick<AppData, 'meta'>): string {
  const content = {
    v: `${data?.meta?.snapshot ?? ''}|${data?.meta?.version ?? ''}|${build.dataVersion ?? ''}`,
    id: build.id,
    spec: build.specializationId ?? null,
    ascensionAllSpecs: !!build.ascensionAllSpecs,
    party: (build.party ?? []).map((slot) => ({
      id: slot.id,
      creatureId: slot.creatureId ?? null,
      fusionId: slot.fusionId ?? null,
      artifact: {
        typeId: slot.artifact?.typeId ?? null,
        tier: slot.artifact?.tier ?? 1,
        extraUpgrade: !!slot.artifact?.extraUpgrade,
        statSlots: slot.artifact?.statSlots ?? [],
        trickSlots: slot.artifact?.trickSlots ?? [],
        spellSlotId: slot.artifact?.spellSlotId ?? null,
      },
      artifactTraitId: slot.artifactTraitId ?? null,
      personality: slot.personality ?? null,
      nether: {
        enabled: !!slot.nether?.enabled,
        rarity: slot.nether?.rarity ?? 0,
        traitIds: slot.nether?.traitIds ?? [],
        spellIds: slot.nether?.spellIds ?? [],
        extraGemSlots: slot.nether?.extraGemSlots ?? 0,
      },
      gems: (slot.gems ?? []).map((gem) => ({
        spellId: gem.spellId ?? null,
        tier: gem.tier,
        propertyIds: gem.propertyIds ?? [],
      })),
      gemSlotBonus: slot.gemSlotBonus ?? 0,
    })),
    perkRanks: build.perkRanks ?? {},
    perkOrder: build.perkOrder ?? null,
    anointments: build.anointments ?? [],
    relics: build.relics ?? [],
    cardTargets: build.cardTargets ?? {},
    guildTargets: build.guildTargets ?? {},
    macros: build.macros ?? [],
  };
  return hashString(stableStringify(content));
}

const WORKBENCH_DISPLAY_ONLY_FIELDS = new Set(['name', 'updatedAt', 'createdAt']);

/**
 * UI memo comparator: true when every build field except display-only name/timestamps
 * keeps the same reference. Notes, itemNotes, acquisitionDone and macros are included
 * because workbench surfaces display them.
 */
export function sameBuildForWorkbench(prev: Build, next: Build): boolean {
  if (prev === next) return true;
  if (prev.id !== next.id) return false;
  const prevRecord = prev as unknown as Record<string, unknown>;
  const nextRecord = next as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(prevRecord), ...Object.keys(nextRecord)]);
  for (const key of keys) {
    if (WORKBENCH_DISPLAY_ONLY_FIELDS.has(key)) continue;
    if (!Object.is(prevRecord[key], nextRecord[key])) return false;
  }
  return true;
}

/** True when only display-only build fields (name/timestamps) changed. */
export function sameBuildIgnoringDisplay(prev: Build, next: Build): boolean {
  return sameBuildForWorkbench(prev, next);
}
