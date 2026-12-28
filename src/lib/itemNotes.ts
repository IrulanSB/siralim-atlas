import type { AppData, Build, DataIndexes, PartySlot } from './types';

/**
 * Additive per-item notes attached to a Build (`Build.itemNotes`).
 *
 * Keys are stable references so notes survive copy/paste, codec round-trips, backups,
 * submissions and the approved Shared build pipeline:
 *   - `slot:<1-6>`     per-slot / creature note (mirrored with legacy `party[n].notes`)
 *   - `artifact:<1-6>` Artifact note
 *   - `nether:<1-6>`   Netherstone note (mirrored with legacy `party[n].nether.note`)
 *   - `gems:<1-6>`     Spell Gems note
 *   - `relic:<relicId>` Relic note
 *   - `card:<cardSetId>` Card set note
 *   - `guild:<guildId>` Guild note
 *
 * Build notes stay in legacy `build.notes` (Submit's Strategy field mirrors it).
 * Legacy `party[].notes` and `nether.note` remain the fallback on read and are mirrored
 * on write so older readers and old approved builds keep working.
 */
export const ITEM_NOTE_MAX = 500;
export const ITEM_NOTES_MAX_ENTRIES = 64;
export const ITEM_NOTE_KEY_MAX = 120;

export type ItemNoteSlotKind = 'slot' | 'artifact' | 'nether' | 'gems';
export type ItemNoteEntityKind = 'relic' | 'card' | 'guild';
export type ItemNoteKind = ItemNoteSlotKind | ItemNoteEntityKind;

const SLOT_KEY_RE = /^(slot|artifact|nether|gems):([1-6])$/;
const ENTITY_KEY_RE = /^(relic|card|guild):([^\s\u0000-\u001f\u007f]{1,110})$/;

/** Canonical key for a per-slot note kind (0-based slot index). */
export function slotNoteKey(kind: ItemNoteSlotKind, slotIndex: number): string {
  const n = Math.min(6, Math.max(1, Math.round(slotIndex) + 1));
  return `${kind}:${n}`;
}

export function relicNoteKey(relicId: string): string {
  return `relic:${relicId.trim()}`;
}

export function cardNoteKey(cardSetId: string): string {
  return `card:${cardSetId.trim()}`;
}

export function guildNoteKey(guildId: string): string {
  return `guild:${guildId.trim()}`;
}

/** Validate/normalize a raw key; returns the canonical key or null when unsupported. */
export function canonicalItemNoteKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw;
  if (!key || key !== key.trim() || key.length > ITEM_NOTE_KEY_MAX) return null;
  if (SLOT_KEY_RE.test(key) || ENTITY_KEY_RE.test(key)) return key;
  return null;
}

/** Parse a slot-based key into its kind and 0-based slot index (null for entity keys). */
export function parseSlotNoteKey(key: string): { kind: ItemNoteSlotKind; slotIndex: number } | null {
  const m = SLOT_KEY_RE.exec(key);
  if (!m) return null;
  return { kind: m[1] as ItemNoteSlotKind, slotIndex: Number(m[2]) - 1 };
}

export function itemNoteKind(key: string): ItemNoteKind | null {
  const idx = key.indexOf(':');
  if (idx <= 0) return null;
  const kind = key.slice(0, idx);
  if (kind === 'slot' || kind === 'artifact' || kind === 'nether' || kind === 'gems' || kind === 'relic' || kind === 'card' || kind === 'guild') {
    return kind;
  }
  return null;
}

function normalizeNoteText(value: unknown, max = ITEM_NOTE_MAX): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n?/g, '\n').trim();
  return text.length > max ? text.slice(0, max) : text;
}

/** Sanitized copy of a raw itemNotes map: valid canonical keys, trimmed non-empty text, sorted keys. */
export function sanitizeItemNotes(raw: unknown, maxLen = ITEM_NOTE_MAX): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: [string, string][] = [];
  let count = 0;
  for (const [rawKey, rawValue] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= ITEM_NOTES_MAX_ENTRIES) break;
    if (typeof rawValue !== 'string') continue;
    const key = canonicalItemNoteKey(rawKey);
    if (!key) continue;
    const value = normalizeNoteText(rawValue, maxLen);
    if (!value) continue;
    entries.push([key, value]);
    count += 1;
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const out: Record<string, string> = {};
  for (const [key, value] of entries) out[key] = value;
  return out;
}

/**
 * Sanitize stored `itemNotes` and mirror explicit itemNotes `slot:*` / `nether:*` values into
 * legacy `party[].notes` / `nether.note`. Does NOT copy legacy notes into itemNotes, so legacy
 * builds stay byte-identical through share-code round-trips (readers fall back to legacy).
 */
export function sanitizeBuildItemNotes(build: Build): Build {
  return syncBuildItemNotes(build, false);
}

/**
 * Migrate legacy fields into `itemNotes` and mirror canonical itemNotes back into legacy
 * `party[].notes` / `nether.note`. Pure and idempotent; returns the same object when unchanged.
 * Used when persisted stored builds/backups are loaded.
 */
export function normalizeBuildItemNotes(build: Build): Build {
  return syncBuildItemNotes(build, true);
}

function syncBuildItemNotes(build: Build, migrateLegacy: boolean): Build {
  if (!build || !Array.isArray(build.party)) return build;
  const rawNotes = build.itemNotes && typeof build.itemNotes === 'object' ? build.itemNotes : {};
  const notes = sanitizeItemNotes(rawNotes);
  let notesChanged = false;
  {
    const rawKeys = Object.keys(rawNotes);
    const nextKeys = Object.keys(notes);
    if (rawKeys.length !== nextKeys.length) notesChanged = true;
    else {
      for (const key of nextKeys) {
        if (rawNotes[key] !== notes[key]) { notesChanged = true; break; }
      }
    }
  }
  let partyChanged = false;
  let party: PartySlot[] | null = null;
  const ensureParty = (): PartySlot[] => {
    if (!party) party = build.party.slice();
    return party;
  };

  for (let i = 0; i < Math.min(6, build.party.length); i += 1) {
    const slot = party ? party[i] : build.party[i];
    if (!slot) continue;
    const slotKey = slotNoteKey('slot', i);
    const legacySlot = typeof slot.notes === 'string' ? normalizeNoteText(slot.notes) : '';
    const canonicalSlot = notes[slotKey];
    if (migrateLegacy && canonicalSlot === undefined && legacySlot) {
      notes[slotKey] = legacySlot;
      notesChanged = true;
    }
    const nextSlotNote = notes[slotKey] ?? (migrateLegacy ? '' : (slot.notes ?? ''));
    if ((slot.notes ?? '') !== nextSlotNote) {
      ensureParty()[i] = { ...slot, notes: nextSlotNote };
      partyChanged = true;
    }

    const netherKey = slotNoteKey('nether', i);
    const legacyNether = typeof slot.nether?.note === 'string' ? normalizeNoteText(slot.nether.note) : '';
    const canonicalNether = notes[netherKey];
    if (migrateLegacy && canonicalNether === undefined && legacyNether) {
      notes[netherKey] = legacyNether;
      notesChanged = true;
    }
    const nextNetherNote = notes[netherKey] ?? (migrateLegacy ? '' : (slot.nether?.note ?? ''));
    const currentSlot = party ? party[i] : slot;
    if ((currentSlot.nether?.note ?? '') !== nextNetherNote) {
      const base = party ? party[i] : slot;
      ensureParty()[i] = { ...base, nether: { ...base.nether, note: nextNetherNote } };
      partyChanged = true;
    }
  }

  const sortedNotes = sortNotes(notes);
  if (!notesChanged && !partyChanged) return build;
  const next: Build = party ? { ...build, party } : { ...build };
  if (Object.keys(sortedNotes).length > 0) next.itemNotes = sortedNotes;
  else delete next.itemNotes;
  return next;
}

function sortNotes(notes: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(notes).sort()) out[key] = notes[key];
  return out;
}

/**
 * Read one note. Falls back to legacy `party[].notes` / `nether.note` when the itemNotes
 * entry has not been migrated yet.
 */
export function getItemNote(build: Build, key: string): string {
  const canonical = canonicalItemNoteKey(key);
  if (!canonical) return '';
  const stored = build.itemNotes && typeof build.itemNotes[canonical] === 'string' ? build.itemNotes[canonical] : undefined;
  if (stored !== undefined) return stored;
  const parsed = parseSlotNoteKey(canonical);
  if (parsed && parsed.slotIndex >= 0 && parsed.slotIndex < build.party.length) {
    const slot = build.party[parsed.slotIndex];
    if (!slot) return '';
    if (parsed.kind === 'slot') return typeof slot.notes === 'string' ? slot.notes : '';
    if (parsed.kind === 'nether') return typeof slot.nether?.note === 'string' ? slot.nether.note : '';
  }
  return '';
}

/**
 * Write one note (or clear it when blank). Mirrors `slot:*` into `party[].notes` and
 * `nether:*` into `nether.note` so legacy readers and pipelines stay in sync.
 * Preserves the typed value (including trailing spaces) while editing; use publish
 * helpers for trimmed canonical values.
 */
export function setItemNote(build: Build, key: string, value: string): Build {
  const canonical = canonicalItemNoteKey(key);
  if (!canonical) return build;
  const nextNotes: Record<string, string> = { ...(build.itemNotes ?? {}) };
  const normalized = typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
  const isEmpty = normalized.trim() === '';
  if (isEmpty) delete nextNotes[canonical];
  else nextNotes[canonical] = normalized;

  let next: Build = { ...build };
  if (Object.keys(nextNotes).length > 0) next.itemNotes = sortNotes(nextNotes);
  else delete next.itemNotes;

  const parsed = parseSlotNoteKey(canonical);
  if (parsed && parsed.slotIndex >= 0 && parsed.slotIndex < next.party.length) {
    const idx = parsed.slotIndex;
    const slot = next.party[idx];
    if (slot) {
      if (parsed.kind === 'slot') {
        const notes = isEmpty ? '' : normalized;
        next = { ...next, party: next.party.map((s, i) => (i === idx ? { ...s, notes } : s)) };
      } else if (parsed.kind === 'nether') {
        const note = isEmpty ? '' : normalized;
        next = {
          ...next,
          party: next.party.map((s, i) => (i === idx ? { ...s, nether: { ...s.nether, note } } : s)),
        };
      }
    }
  }
  return next;
}

/**
 * Canonical `itemNotes` for publishing/submission: trims and validates entries and drops
 * `slot:*` / `nether:*` duplicates that already live in mirrored legacy fields, so a
 * migrated legacy build hashes identically to a build without itemNotes.
 */
export function canonicalItemNotesForPublish(build: Pick<Build, 'itemNotes' | 'party'>): Record<string, string> {
  const notes = sanitizeItemNotes(build.itemNotes);
  const party = Array.isArray(build.party) ? build.party : [];
  for (let i = 0; i < Math.min(6, party.length); i += 1) {
    const slot = party[i];
    if (!slot) continue;
    const slotKey = slotNoteKey('slot', i);
    const legacySlot = normalizeNoteText(slot.notes);
    if (notes[slotKey] && legacySlot && notes[slotKey] === legacySlot) delete notes[slotKey];
    const netherKey = slotNoteKey('nether', i);
    const legacyNether = normalizeNoteText(slot.nether?.note);
    if (notes[netherKey] && legacyNether && notes[netherKey] === legacyNether) delete notes[netherKey];
  }
  return notes;
}

export interface BuildNoteField {
  key: string;
  label: string;
  value: string;
  kind: ItemNoteKind;
  slotIndex?: number;
}

function slotHasAnything(slot: PartySlot): boolean {
  if (slot.creatureId || slot.fusionId) return true;
  if (slot.artifact.typeId || slot.artifact.tier > 1 || slot.artifact.extraUpgrade || slot.artifact.spellSlotId) return true;
  if (slot.artifact.statSlots.some(Boolean) || slot.artifact.trickSlots.some(Boolean) || slot.artifactTraitId) return true;
  if (slot.nether.enabled || slot.nether.rarity || slot.nether.traitIds.some(Boolean) || slot.nether.spellIds.some(Boolean) || slot.nether.extraGemSlots) return true;
  if (slot.gems.some((g) => g.spellId || g.tier > 1 || g.propertyIds.some(Boolean))) return true;
  return false;
}

/**
 * All note fields relevant to a build, in a stable display order, for Submit / Playbook
 * pulls. Includes every referenced item note (even blank fields for active items, so the
 * reader can see where notes live) plus non-empty orphan notes.
 */
export function collectBuildNoteFields(
  build: Build,
  index?: DataIndexes | null,
  data?: AppData | null,
): BuildNoteField[] {
  const fields: BuildNoteField[] = [];
  const seen = new Set<string>();
  const push = (key: string, label: string, kind: ItemNoteKind, slotIndex?: number) => {
    if (seen.has(key)) return;
    seen.add(key);
    fields.push({ key, label, value: getItemNote(build, key), kind, ...(slotIndex != null ? { slotIndex } : {}) });
  };
  const pad2 = (n: number) => String(n).padStart(2, '0');

  build.party.forEach((slot, i) => {
    if (!slot || !slotHasAnything(slot)) return;
    const slotLabel = `Slot ${pad2(i + 1)}`;
    push(slotNoteKey('slot', i), `${slotLabel} note`, 'slot', i);
    const artHas = !!slot.artifact.typeId || slot.artifact.tier > 1 || slot.artifact.extraUpgrade || !!slot.artifact.spellSlotId
      || slot.artifact.statSlots.some(Boolean) || slot.artifact.trickSlots.some(Boolean) || !!slot.artifactTraitId;
    if (artHas || getItemNote(build, slotNoteKey('artifact', i))) push(slotNoteKey('artifact', i), `${slotLabel} Artifact note`, 'artifact', i);
    if (slot.nether.enabled || slot.nether.rarity > 0 || slot.nether.traitIds.some(Boolean) || slot.nether.spellIds.some(Boolean) || slot.nether.extraGemSlots > 0 || getItemNote(build, slotNoteKey('nether', i))) {
      push(slotNoteKey('nether', i), `${slotLabel} Netherstone note`, 'nether', i);
    }
    if (slot.gems.some((g) => g.spellId || g.tier > 1 || g.propertyIds.some(Boolean)) || getItemNote(build, slotNoteKey('gems', i))) {
      push(slotNoteKey('gems', i), `${slotLabel} Spell Gems note`, 'gems', i);
    }
  });

  build.relics.forEach((rp, i) => {
    if (!rp.relicId) return;
    const relic = index?.relicById.get(rp.relicId);
    const label = `Relic — ${relic?.name ?? rp.relicId}`;
    push(relicNoteKey(rp.relicId), label, 'relic');
    void i;
  });

  for (const [cid, tier] of Object.entries(build.cardTargets)) {
    if (!(tier > 0)) continue;
    const set = index?.cardById.get(cid);
    push(cardNoteKey(cid), `Cards — ${set?.family ?? cid}`, 'card');
  }

  for (const [gid, rank] of Object.entries(build.guildTargets)) {
    if (!(rank > 0)) continue;
    const guild = data?.reference.guilds.find((g) => g.id === gid);
    push(guildNoteKey(gid), `Guild — ${guild?.name ?? gid}`, 'guild');
  }

  // Preserve any remaining non-empty notes (e.g. orphans or notes on inactive items).
  for (const key of Object.keys(sanitizeItemNotes(build.itemNotes))) {
    if (seen.has(key)) continue;
    const parsed = parseSlotNoteKey(key);
    const value = getItemNote(build, key);
    if (!value.trim()) continue;
    const label = parsed
      ? `Slot ${pad2(parsed.slotIndex + 1)} ${parsed.kind === 'slot' ? 'note' : parsed.kind === 'nether' ? 'Netherstone note' : parsed.kind === 'artifact' ? 'Artifact note' : 'Spell Gems note'}`
      : key;
    fields.push({ key, label, value, kind: (itemNoteKind(key) ?? 'slot') as ItemNoteKind, ...(parsed ? { slotIndex: parsed.slotIndex } : {}) });
  }
  return fields;
}

/** All public note texts on a build, for content/length validation with labels. */
export function collectBuildNoteTexts(build: Build): { label: string; text: string }[] {
  const texts: { label: string; text: string }[] = [];
  if (typeof build.notes === 'string' && build.notes) texts.push({ label: 'Build notes', text: build.notes });
  build.party.forEach((slot, i) => {
    if (typeof slot.notes === 'string' && slot.notes) texts.push({ label: `Slot ${i + 1} commentary`, text: slot.notes });
    if (typeof slot.nether?.note === 'string' && slot.nether.note) texts.push({ label: `Slot ${i + 1} Nether notes`, text: slot.nether.note });
  });
  for (const [key, text] of Object.entries(sanitizeItemNotes(build.itemNotes))) {
    texts.push({ label: `Item note (${key})`, text });
  }
  return texts;
}

/** Insert a missing per-slot key (no-op helper for tests/callers). */
export function itemNoteCount(build: Build): number {
  let n = 0;
  if (build.notes?.trim()) n += 1;
  build.party.forEach((slot) => {
    if (slot.notes?.trim()) n += 1;
    if (slot.nether?.note?.trim()) n += 1;
  });
  const seen = new Set<string>();
  for (const [key, value] of Object.entries(sanitizeItemNotes(build.itemNotes))) {
    if (!value) continue;
    if (key.startsWith('slot:') || key.startsWith('nether:')) continue;
    seen.add(key);
  }
  return n + seen.size;
}
