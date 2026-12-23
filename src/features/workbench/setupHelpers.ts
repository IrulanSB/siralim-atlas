import { activePerkPoints, anointmentCap } from '../../lib/build';
import type { AppData, Build, Perk } from '../../lib/types';
import { specPerksFor } from './specChooserHelpers';

export interface SetupDraft {
  specId: string | null;
  perkRanks: Record<string, number>;
  anointments: string[];
  ascensionAllSpecs: boolean;
}

export function createSetupDraft(build: Build): SetupDraft {
  return {
    specId: build.specializationId,
    perkRanks: { ...(build.perkRanks ?? {}) },
    anointments: [...(build.anointments ?? [])],
    ascensionAllSpecs: !!build.ascensionAllSpecs,
  };
}

function sameRanks(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const av = (a[key] ?? 0) > 0 ? a[key] : 0;
    const bv = (b[key] ?? 0) > 0 ? b[key] : 0;
    if (av !== bv) return false;
  }
  return true;
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/** True when the draft would change the stored build (drives CTA disabled state). */
export function setupDraftChanged(build: Build, draft: SetupDraft): boolean {
  if ((build.specializationId ?? null) !== (draft.specId ?? null)) return true;
  if (!!build.ascensionAllSpecs !== !!draft.ascensionAllSpecs) return true;
  if (!sameRanks(build.perkRanks ?? {}, draft.perkRanks ?? {})) return true;
  if (!sameStringList(build.anointments ?? [], draft.anointments ?? [])) return true;
  return false;
}

export function specPerksForDraft(draft: SetupDraft, data: AppData): Perk[] {
  const id = draft.specId;
  if (!id) return [];
  const spec = data.specs.find((s) => s.id === id);
  if (!spec) return [];
  return specPerksFor(spec, data.perks);
}

/** Build a temporary Build from a draft for cap/points calculations. */
export function draftToBuild(build: Build, draft: SetupDraft): Build {
  return {
    ...build,
    specializationId: draft.specId,
    perkRanks: draft.perkRanks,
    anointments: draft.anointments,
    ascensionAllSpecs: draft.ascensionAllSpecs,
  };
}

export function setupPerkPoints(build: Build, draft: SetupDraft, data: AppData): number {
  return activePerkPoints(draftToBuild(build, draft), data).spent;
}

export function setupAnointmentCap(build: Build, draft: SetupDraft, data: AppData): number {
  return anointmentCap(draftToBuild(build, draft), data);
}

/** Rank of a perk in the draft, clamped to the perk's allowed range. */
export function draftPerkRank(draft: SetupDraft, perk: Perk): number {
  const raw = draft.perkRanks[perk.id];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(perk.ranks, Math.round(raw)));
}

export function setDraftPerkRank(draft: SetupDraft, perk: Perk, rank: number): SetupDraft {
  const next = Math.max(0, Math.min(perk.ranks, Number.isFinite(rank) ? Math.round(rank) : 0));
  const perkRanks = { ...draft.perkRanks };
  if (next <= 0) delete perkRanks[perk.id];
  else perkRanks[perk.id] = next;
  return { ...draft, perkRanks };
}

/** Switch the draft's specialization. Existing saved ranks stay untouched. */
export function switchDraftSpec(draft: SetupDraft, specId: string | null): SetupDraft {
  if (draft.specId === specId) return draft;
  return { ...draft, specId };
}

export type QuickFillMode = 'max-normal' | 'max-all' | 'recommended';

/** Fill the selected spec's perk ranks for a quick-fill action. Other specs' ranks stay untouched. */
export function fillDraftPerks(
  draft: SetupDraft,
  data: AppData,
  mode: QuickFillMode,
  recommended: readonly Perk[] = [],
): SetupDraft {
  const perks = specPerksForDraft(draft, data);
  if (perks.length === 0) return draft;
  const perkRanks = { ...draft.perkRanks };
  if (mode === 'recommended') {
    if (recommended.length === 0) return draft;
    for (const perk of recommended) {
      if (perk.ranks > 0) perkRanks[perk.id] = perk.ranks;
    }
    return { ...draft, perkRanks };
  }
  const includeAscension = mode === 'max-all' || draft.ascensionAllSpecs;
  for (const perk of perks) {
    if (perk.ascension && !includeAscension) continue;
    if (perk.ranks > 0) perkRanks[perk.id] = perk.ranks;
  }
  return { ...draft, perkRanks };
}

/** Clear every rank belonging to the selected spec. Other specs' stored ranks stay untouched. */
export function clearDraftPerks(draft: SetupDraft, data: AppData): SetupDraft {
  const perks = specPerksForDraft(draft, data);
  if (perks.length === 0) return draft;
  const perkRanks = { ...draft.perkRanks };
  for (const perk of perks) delete perkRanks[perk.id];
  return { ...draft, perkRanks };
}

export function toggleDraftAnointment(draft: SetupDraft, perkId: string, cap: number): SetupDraft {
  if (draft.anointments.includes(perkId)) {
    return { ...draft, anointments: draft.anointments.filter((id) => id !== perkId) };
  }
  if (draft.anointments.length >= cap) return draft;
  return { ...draft, anointments: [...draft.anointments, perkId] };
}

/** Trim anointments to a cap (used by the Royal over-cap confirmation). */
export function lowerDraftAnointmentsToCap(draft: SetupDraft, cap: number): SetupDraft {
  if (draft.anointments.length <= cap) return draft;
  return { ...draft, anointments: draft.anointments.slice(0, Math.max(0, cap)) };
}

/**
 * Apply a draft to the build as valid picks only:
 * - active spec ranks are clamped to 0..ranks; inactive specs keep their stored ranks
 * - unknown / duplicate / ineligible anointments are dropped and the list is clamped to the cap
 * - perkOrder is pruned for the selected spec
 */
export function applySetupDraft(build: Build, draft: SetupDraft, data: AppData, index: { perkById: Map<string, Perk> }): Build {
  const nextSpecId = draft.specId;
  const nextPerkRanks: Record<string, number> = {};
  for (const [id, raw] of Object.entries(draft.perkRanks ?? {})) {
    const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 0;
    if (n > 0) nextPerkRanks[id] = n;
  }
  // Clamp ranks for the selected spec.
  if (nextSpecId) {
    for (const perk of specPerksFor({ id: nextSpecId, perkIds: [] }, data.perks)) {
      const n = nextPerkRanks[perk.id];
      if (n != null) {
        const clamped = Math.max(0, Math.min(perk.ranks, n));
        if (clamped > 0) nextPerkRanks[perk.id] = clamped;
        else delete nextPerkRanks[perk.id];
      }
    }
  }
  const candidate: Build = {
    ...build,
    specializationId: nextSpecId,
    perkRanks: nextPerkRanks,
    ascensionAllSpecs: !!draft.ascensionAllSpecs,
  };
  const cap = anointmentCap(candidate, data);
  const seen = new Set<string>();
  const anointments: string[] = [];
  for (const pid of draft.anointments ?? []) {
    if (anointments.length >= cap) break;
    if (seen.has(pid)) continue;
    const perk = index.perkById.get(pid) ?? data.perks.find((p) => p.id === pid) ?? null;
    if (!perk || !perk.anointmentEligible) continue;
    seen.add(pid);
    anointments.push(pid);
  }
  const withAnoints: Build = { ...candidate, anointments };
  // Perk pick order is advisory; normalize only for the selected spec via a minimal order prune.
  if (nextSpecId) {
    const allowed = new Set(specPerksFor({ id: nextSpecId, perkIds: [] }, data.perks).map((p) => p.id));
    if (Array.isArray(build.perkOrder)) {
      const nextOrder = build.perkOrder.filter((id) => allowed.has(id) && (nextPerkRanks[id] ?? 0) > 0);
      const stored = [...(build.perkOrder ?? [])];
      withAnoints.perkOrder = nextOrder;
      // Preserve absent indicator when the build never stored an order.
      if (withAnoints.perkOrder.length === stored.length && withAnoints.perkOrder.every((id, i) => id === stored[i])) {
        withAnoints.perkOrder = build.perkOrder;
      }
    }
  }
  return withAnoints;
}

export function setupConfirmLabel(): string {
  return 'Choose & add creatures';
}
