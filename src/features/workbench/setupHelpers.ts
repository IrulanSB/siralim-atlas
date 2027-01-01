import { activePerkPoints, anointmentCap, partyHasCreature } from '../../lib/build';
import type { AppData, Build, PartySlot, Perk, Spec } from '../../lib/types';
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

export type QuickFillMode = 'max-normal' | 'max-all';

/** Fill the selected spec's perk ranks for a quick-fill action. Other specs' ranks stay untouched. */
export function fillDraftPerks(
  draft: SetupDraft,
  data: AppData,
  mode: QuickFillMode,
): SetupDraft {
  const perks = specPerksForDraft(draft, data);
  if (perks.length === 0) return draft;
  const perkRanks = { ...draft.perkRanks };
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

/** True when a perk can be equipped as an Anointment (eligible and not excluded in 2.0). */
export function isAnointmentEligiblePerk(perk: Pick<Perk, 'anointmentEligible' | 'anointmentExcludedBy2_0'>): boolean {
  return !!perk.anointmentEligible && !perk.anointmentExcludedBy2_0;
}

export interface AnointmentChoice {
  perk: Perk;
  specId: string;
  specName: string;
  /** Full perk text (short effect shown on option rows; full details in InfoTip). */
  effect: string;
  /** Lowercase haystack for search (perk name, owning spec and effect text). */
  search: string;
}

export interface AnointmentGroup {
  specId: string;
  specName: string;
  rows: AnointmentChoice[];
}

/** Every Anointment-eligible perk across all specializations, sorted by owning spec then perk name. */
export function anointmentChoices(data: Pick<AppData, 'perks' | 'specs'>): AnointmentChoice[] {
  const specNames = new Map(data.specs.map((spec) => [spec.id, spec.name]));
  return data.perks
    .filter(isAnointmentEligiblePerk)
    .map((perk) => {
      const specName = specNames.get(perk.specId) ?? (perk.specName || 'Unknown specialization');
      return {
        perk,
        specId: perk.specId,
        specName,
        effect: perk.text,
        search: [perk.name, specName, perk.specName ?? '', perk.text].join(' ').toLowerCase(),
      };
    })
    .sort((a, b) => a.specName.localeCompare(b.specName, undefined, { sensitivity: 'base' })
      || a.perk.name.localeCompare(b.perk.name, undefined, { sensitivity: 'base' })
      || a.perk.id.localeCompare(b.perk.id));
}

/**
 * Searchable groups of eligible perks across all specs. Already-equipped Anointments are
 * excluded from the picker rows; ineligible/excluded perks never enter the choice list.
 */
export function filterAnointmentGroups(
  choices: readonly AnointmentChoice[],
  query: string,
  equippedIds: readonly string[] = [],
): AnointmentGroup[] {
  const equipped = new Set(equippedIds);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, AnointmentGroup>();
  for (const choice of choices) {
    if (equipped.has(choice.perk.id)) continue;
    if (terms.length > 0 && !terms.every((term) => choice.search.includes(term))) continue;
    const key = choice.specId || choice.specName;
    let group = groups.get(key);
    if (!group) {
      group = { specId: choice.specId, specName: choice.specName, rows: [] };
      groups.set(key, group);
    }
    group.rows.push(choice);
  }
  return [...groups.values()];
}

/** Add an eligible perk to the draft's Anointments when absent and under the cap. */
export function addDraftAnointment(
  draft: SetupDraft,
  perk: Pick<Perk, 'id' | 'anointmentEligible' | 'anointmentExcludedBy2_0'>,
  cap: number,
): SetupDraft {
  if (!isAnointmentEligiblePerk(perk)) return draft;
  if (draft.anointments.includes(perk.id)) return draft;
  if (draft.anointments.length >= Math.max(0, cap)) return draft;
  return { ...draft, anointments: [...draft.anointments, perk.id] };
}

/** Remove a perk from the draft's Anointments (no-op when absent). */
export function removeDraftAnointment(draft: SetupDraft, perkId: string): SetupDraft {
  if (!draft.anointments.includes(perkId)) return draft;
  return { ...draft, anointments: draft.anointments.filter((id) => id !== perkId) };
}

export interface DraftAnointmentEntry {
  id: string;
  perk: Perk | null;
  name: string;
  specId: string;
  specName: string;
  effect: string;
  eligible: boolean;
}

/** Resolve the draft's equipped Anointment ids into display rows (owning spec + effect). */
export function resolveDraftAnointments(
  draft: Pick<SetupDraft, 'anointments'>,
  data: Pick<AppData, 'perks' | 'specs'>,
  perkById?: ReadonlyMap<string, Perk>,
): DraftAnointmentEntry[] {
  const byId = perkById ?? new Map(data.perks.map((perk) => [perk.id, perk]));
  const specNames = new Map(data.specs.map((spec) => [spec.id, spec.name]));
  return (draft.anointments ?? []).map((id) => {
    const perk = byId.get(id) ?? null;
    if (!perk) {
      return {
        id,
        perk: null,
        name: id,
        specId: '',
        specName: 'Unknown specialization',
        effect: 'This Anointment is not in the current data snapshot.',
        eligible: false,
      };
    }
    return {
      id,
      perk,
      name: perk.name,
      specId: perk.specId,
      specName: specNames.get(perk.specId) ?? (perk.specName || 'Unknown specialization'),
      effect: perk.text,
      eligible: isAnointmentEligiblePerk(perk),
    };
  });
}

/** Trim anointments to a cap (used by the Royal over-cap confirmation). */
export function lowerDraftAnointmentsToCap(draft: SetupDraft, cap: number): SetupDraft {
  if (draft.anointments.length <= cap) return draft;
  return { ...draft, anointments: draft.anointments.slice(0, Math.max(0, cap)) };
}

/* ---------------------------------------------------------------------------
   Unsaved-draft recovery (in-memory only, per session)
   Back / Inspector tab / box switches unmount the editor; keeping the edited
   draft here lets Spec & Perks reopen it intact until it is saved or discarded.
   --------------------------------------------------------------------------- */

const UNSAVED_SETUP_DRAFT_LIMIT = 16;
const unsavedSetupDrafts = new Map<string, SetupDraft>();

function cloneSetupDraft(draft: SetupDraft): SetupDraft {
  return {
    specId: draft.specId,
    perkRanks: { ...draft.perkRanks },
    anointments: [...draft.anointments],
    ascensionAllSpecs: !!draft.ascensionAllSpecs,
  };
}

export function cacheSetupDraft(buildId: string, draft: SetupDraft): void {
  unsavedSetupDrafts.delete(buildId);
  unsavedSetupDrafts.set(buildId, cloneSetupDraft(draft));
  while (unsavedSetupDrafts.size > UNSAVED_SETUP_DRAFT_LIMIT) {
    const oldest = unsavedSetupDrafts.keys().next().value;
    if (oldest == null) break;
    unsavedSetupDrafts.delete(oldest);
  }
}

/** Cached unsaved draft that still differs from the saved build, else null. */
export function readCachedSetupDraft(build: Build): SetupDraft | null {
  const cached = unsavedSetupDrafts.get(build.id);
  if (!cached) return null;
  if (!setupDraftChanged(build, cached)) {
    unsavedSetupDrafts.delete(build.id);
    return null;
  }
  return cloneSetupDraft(cached);
}

export function clearCachedSetupDraft(buildId: string): void {
  unsavedSetupDrafts.delete(buildId);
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
    if (!perk || !isAnointmentEligiblePerk(perk)) continue;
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
  return 'Save & add creatures';
}

// ---------------------------------------------------------------------------
// Signature (guaranteed) specialization creatures
// ---------------------------------------------------------------------------

export interface SignatureCreatureInfo {
  specId: string;
  specName: string;
  creatureId: string;
  creatureName: string;
}

/** The unique party creature guaranteed by a specialization (data-driven via specs.json), if any. */
export function signatureCreatureForSpec(
  specId: string | null | undefined,
  data: Pick<AppData, 'specs' | 'creatures'>,
): SignatureCreatureInfo | null {
  if (!specId) return null;
  const spec: Spec | undefined = data.specs.find((s) => s.id === specId);
  const creatureId = spec?.signatureCreatureId;
  if (!spec || !creatureId) return null;
  const creature = data.creatures.find((c) => c.id === creatureId);
  if (!creature) return null;
  return { specId: spec.id, specName: spec.name, creatureId: creature.id, creatureName: creature.name };
}

export type SignatureCreatureStatus =
  | 'not-applicable'
  | 'unchanged-spec'
  | 'already-in-party'
  | 'inserted'
  | 'party-full';

export interface SignatureCreatureOutcome {
  /** Party after the signature-creature rule (the original array when unchanged). */
  party: PartySlot[];
  changed: boolean;
  status: SignatureCreatureStatus;
  specId: string | null;
  specName: string | null;
  creatureId: string | null;
  creatureName: string | null;
  /** Slot that received the signature creature, or null. */
  slotIndex: number | null;
}

/**
 * Apply the always-run signature-creature rule for a saved setup draft:
 * - only when the saved spec actually changes to a spec with a signature creature
 * - no duplicate when the creature is already anywhere in the party (primary or fusion)
 * - inserts into the first empty slot (creatureId null), keeping all other slot fields untouched
 * - party full: never replaces a creature (Checks warns about the missing signature creature)
 */
export function applySignatureCreature(
  build: Pick<Build, 'specializationId' | 'party'>,
  draft: Pick<SetupDraft, 'specId'>,
  data: Pick<AppData, 'specs' | 'creatures'>,
): SignatureCreatureOutcome {
  const info = signatureCreatureForSpec(draft.specId, data);
  const base = {
    party: build.party,
    changed: false,
    specId: draft.specId,
    specName: info?.specName ?? null,
    creatureId: info?.creatureId ?? null,
    creatureName: info?.creatureName ?? null,
    slotIndex: null,
  };
  if (!info) return { ...base, status: 'not-applicable' };
  if ((build.specializationId ?? null) === (draft.specId ?? null)) {
    return { ...base, status: 'unchanged-spec' };
  }
  if (partyHasCreature(build.party, info.creatureId)) {
    return { ...base, status: 'already-in-party' };
  }
  const emptyIndex = build.party.findIndex((slot) => !slot.creatureId);
  if (emptyIndex < 0) return { ...base, status: 'party-full' };
  const party = build.party.map((slot, i) => (
    i === emptyIndex ? { ...slot, creatureId: info.creatureId, fusionId: null } : slot
  ));
  return { ...base, party, changed: true, status: 'inserted', slotIndex: emptyIndex };
}

function indefiniteArticle(word: string): string {
  return /^[aeiou]/i.test(word.trim()) ? 'an' : 'a';
}

/** Toast/notice copy for a signature-creature save outcome; null when the save needs no signature message. */
export function signatureCreatureNotice(outcome: SignatureCreatureOutcome | null | undefined): string | null {
  if (!outcome || !outcome.creatureId || !outcome.creatureName || !outcome.specName) return null;
  switch (outcome.status) {
    case 'inserted': {
      const slot = String((outcome.slotIndex ?? 0) + 1).padStart(2, '0');
      return `${outcome.specName} saved — ${outcome.creatureName} added to Slot ${slot}.`;
    }
    case 'already-in-party':
      return `${outcome.specName} saved — ${outcome.creatureName} is already in the party.`;
    case 'party-full':
      return `Party full — ${outcome.creatureName} belongs in ${indefiniteArticle(outcome.specName)} ${outcome.specName} party.`;
    default:
      return null;
  }
}
