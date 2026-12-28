/**
 * Siralim Planner link import (Workstream L).
 *
 * Pure decoder/mapper for public Siralim Planner URLs:
 *   ?b=<18 trait UIDs>&s=<2-letter spec>&a=<3-char anointment IDs>&r=<6 relic UIDs>&n=<18 nether UIDs>
 *
 * Planner stores traits rather than creatures, so innate/fused trait UIDs are mapped through
 * the owning Atlas creature (`creature.traitId`); artifact-trait and Nether Stone slots accept
 * any Atlas trait. Unknown/unmapped fields are skipped and reported in `unresolved[]` with
 * clear reasons. Artifact details, gems, cards, guilds and personality are not stored by
 * Planner and stay at their empty Atlas defaults (documented in the draft notes).
 */
import type {
  AppData,
  Build,
  Creature,
  Perk,
  Relic,
  Spec,
  Trait,
} from './types';
import { createEmptyBuild, defaultGemSlots, makeEmptyArtifact, makeEmptyGem, makeEmptyNether } from './build';
import {
  PLANNER_ANOINTMENTS,
  PLANNER_SPEC_ABBREVIATIONS,
  PLANNER_TRAIT_UID_ALIASES,
  PLANNER_UNRESOLVED_ANOINTMENTS,
} from '../data/plannerMapping';

export const PLANNER_IMPORT_MISSING_NOTE =
  'Siralim Planner does not store artifact details, gems, cards, guilds or personality — fill those in after import.';

const PLANNER_HOST = 'berated-bert.github.io';
const PLANNER_PATH = '/siralim-planner';

/** UTF-8 bytes for MD5 (TextEncoder is available in browsers and Node 18+). */
function utf8Bytes(input: string): Uint8Array {
  return new TextEncoder().encode(input);
}

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
] as const;

const MD5_K = new Int32Array(64);
for (let i = 0; i < 64; i += 1) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) | 0;
}

function wordHexLE(word: number): string {
  let out = '';
  for (let i = 0; i < 4; i += 1) {
    out += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
  }
  return out;
}

/** Synchronous MD5 hex digest (RFC 1321) used for Planner trait UIDs. */
export function md5Hex(input: string): string {
  const bytes = utf8Bytes(String(input ?? ''));
  const byteLength = bytes.length;
  const paddedLength = Math.ceil((byteLength + 9) / 64) * 64;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(bytes);
  buffer[byteLength] = 0x80;
  const bitLength = byteLength * 8;
  const low = bitLength >>> 0;
  const high = Math.floor(bitLength / 0x100000000) >>> 0;
  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLength - 8, low, true);
  view.setUint32(paddedLength - 4, high, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const words = new Uint32Array(16);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) words[i] = view.getUint32(offset + i * 4, true);
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i += 1) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const sum = (F + A + MD5_K[i]! + words[g]!) | 0;
      const shift = MD5_S[i]!;
      const rotated = (sum << shift) | (sum >>> (32 - shift));
      const nextB = (B + rotated) | 0;
      A = D;
      D = C;
      C = B;
      B = nextB;
    }
    a0 = (a0 + A) | 0;
    b0 = (b0 + B) | 0;
    c0 = (c0 + C) | 0;
    d0 = (d0 + D) | 0;
  }
  return wordHexLE(a0) + wordHexLE(b0) + wordHexLE(c0) + wordHexLE(d0);
}

/** Planner trait UID: md5(family.toLowerCase() + '_' + creature.toLowerCase() + '_' + trait.toLowerCase())[:6]. */
export function plannerTraitUid(family: string, creature: string, traitName: string): string {
  return md5Hex(`${family}_${creature}_${traitName}`.toLowerCase()).slice(0, 6);
}

/** Planner relic UID: lowercase letters-only title characters at indexes 5 and 12 (31/31 verified). */
export function plannerRelicUid(title: string): string | null {
  const raw = String(title ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (raw.length <= 12) return null;
  return raw[5]! + raw[12]!;
}

export interface PlannerLinkParams {
  b: string | null;
  s: string | null;
  a: string | null;
  r: string | null;
  n: string | null;
}

export type PlannerLinkParseResult =
  | { ok: true; url: string; params: PlannerLinkParams }
  | { ok: false; error: string };

/** Accepts a full Planner link or a bare query string (`?b=…` / `b=…`). */
export function parseSiralimPlannerLink(input: string): PlannerLinkParseResult {
  const raw = String(input ?? '').trim();
  if (!raw) return { ok: false, error: 'Paste a Siralim Planner link first.' };
  let search = '';
  let displayUrl = raw;
  if (/^https?:\/\//i.test(raw)) {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return { ok: false, error: 'That does not look like a valid Siralim Planner link.' };
    }
    if (parsed.hostname.toLowerCase() !== PLANNER_HOST) {
      return { ok: false, error: `Only ${PLANNER_HOST} Siralim Planner links can be imported.` };
    }
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    if (path !== PLANNER_PATH) {
      return { ok: false, error: `That link is not a Siralim Planner page (expected ${PLANNER_PATH}/).` };
    }
    search = parsed.search.replace(/^\?/, '');
    displayUrl = parsed.href;
  } else if (raw.startsWith('?')) {
    search = raw.slice(1);
  } else if (/(?:^|&)b=/.test(raw)) {
    search = raw;
  } else {
    return { ok: false, error: 'Paste a full Siralim Planner link (https://berated-bert.github.io/siralim-planner/?b=…) or its ?b=… query string.' };
  }
  if (!search) return { ok: false, error: 'That Siralim Planner link has no query parameters.' };
  const params = new URLSearchParams(search);
  const get = (name: string): string | null => {
    const value = params.get(name);
    return value === null || value === '' ? null : value;
  };
  const parsedParams: PlannerLinkParams = {
    b: get('b'),
    s: get('s'),
    a: get('a'),
    r: get('r'),
    n: get('n'),
  };
  if (!parsedParams.b) {
    return { ok: false, error: 'Planner link is missing the b= build string.' };
  }
  return { ok: true, url: displayUrl, params: parsedParams };
}

export type PlannerIssueKind =
  | 'link'
  | 'malformed'
  | 'truncated'
  | 'extra-slot'
  | 'unknown-spec'
  | 'unknown-trait'
  | 'trait-not-owned'
  | 'ambiguous-owner'
  | 'unknown-anointment'
  | 'anointment-unresolved'
  | 'duplicate-anointment'
  | 'unknown-relic'
  | 'ambiguous-relic';

export interface PlannerImportIssue {
  kind: PlannerIssueKind;
  field: 'link' | 'b' | 'n' | 's' | 'a' | 'r' | string;
  /** 0-based party member index when applicable. */
  member?: number;
  /** Trait/relic/anointment slot label when applicable. */
  slot?: string;
  raw?: string;
  message: string;
  /** Candidate Atlas ids when an ambiguous mapping was skipped. */
  candidates?: string[];
}

export interface PlannerMemberPreview {
  index: number;
  creatureId: string | null;
  creatureName: string | null;
  fusionId: string | null;
  fusionName: string | null;
  artifactTraitId: string | null;
  artifactTraitName: string | null;
  netherTraitIds: (string | null)[];
  netherTraitNames: (string | null)[];
  netherEnabled: boolean;
  relicId: string | null;
  relicName: string | null;
  raw: {
    innateUid: string | null;
    fusedUid: string | null;
    artifactTraitUid: string | null;
    netherUids: (string | null)[];
    relicUid: string | null;
  };
}

export interface PlannerImportPreview {
  name: string;
  specializationId: string | null;
  specializationName: string | null;
  anointmentIds: string[];
  anointmentNames: string[];
  members: PlannerMemberPreview[];
}

export interface PlannerImportSummary {
  memberCount: number;
  fusionCount: number;
  artifactTraitCount: number;
  netherTraitCount: number;
  relicCount: number;
  anointmentCount: number;
  unresolvedCount: number;
}

export interface PlannerImportResult {
  ok: boolean;
  error?: string;
  draft: Build | null;
  preview: PlannerImportPreview | null;
  /** Per-member preview (same array as preview.members when preview exists). */
  members: PlannerMemberPreview[];
  unresolved: PlannerImportIssue[];
  notes: string[];
  summary: PlannerImportSummary;
}

interface PlannerLookupIndex {
  traitByUid: Map<string, Trait[]>;
  ownersByTraitId: Map<string, Creature[]>;
  specByAbbreviation: Map<string, Spec>;
  perkById: Map<string, Perk>;
  relicByUid: Map<string, Relic[]>;
}

const lookupCache = new WeakMap<AppData, PlannerLookupIndex>();

function addToMapList<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function plannerLookup(data: AppData): PlannerLookupIndex {
  const cached = lookupCache.get(data);
  if (cached) return cached;

  const traitByUid = new Map<string, Trait[]>();
  for (const trait of data.traits) {
    const uid = plannerTraitUid(trait.family, trait.creature, trait.name);
    addToMapList(traitByUid, uid, trait);
  }
  for (const alias of PLANNER_TRAIT_UID_ALIASES) {
    const trait = data.traits.find((item) => item.id === alias.atlasId);
    if (!trait) continue;
    const uid = plannerTraitUid(alias.plannerFamily, alias.plannerCreature, alias.plannerTrait);
    addToMapList(traitByUid, uid, trait);
  }

  const ownersByTraitId = new Map<string, Creature[]>();
  for (const creature of data.creatures) {
    if (creature.traitId) addToMapList(ownersByTraitId, creature.traitId, creature);
  }

  const specByAbbreviation = new Map<string, Spec>();
  const specById = new Map(data.specs.map((spec) => [spec.id, spec] as const));
  for (const [abbreviation, specId] of Object.entries(PLANNER_SPEC_ABBREVIATIONS)) {
    const spec = specById.get(specId);
    if (spec) specByAbbreviation.set(abbreviation.toUpperCase(), spec);
  }
  // Fallback for any spec record carrying its own abbreviation.
  for (const spec of data.specs) {
    const abbreviation = (spec.abbreviation ?? '').trim().toUpperCase();
    if (abbreviation && !specByAbbreviation.has(abbreviation)) specByAbbreviation.set(abbreviation, spec);
  }

  const perkById = new Map(data.perks.map((perk) => [perk.id, perk] as const));

  const relicByUid = new Map<string, Relic[]>();
  for (const relic of data.relics) {
    const uid = plannerRelicUid(relic.title || relic.name);
    if (uid) addToMapList(relicByUid, uid, relic);
  }

  const index: PlannerLookupIndex = { traitByUid, ownersByTraitId, specByAbbreviation, perkById, relicByUid };
  lookupCache.set(data, index);
  return index;
}

interface TokenizeResult {
  tokens: (string | null)[];
  issues: PlannerImportIssue[];
}

function tokenizeFixedWidth(
  raw: string,
  width: number,
  field: 'b' | 'n' | 'r',
  label: string,
  expected: number,
  options: { allowShort?: boolean; hexUid?: boolean } = {},
): TokenizeResult {
  const tokens: (string | null)[] = [];
  const issues: PlannerImportIssue[] = [];
  let current = '';
  let slotNumber = 0;
  const pushToken = (token: string | null) => {
    slotNumber += 1;
    tokens.push(token);
  };
  const checkShape = (token: string): boolean => {
    if (options.hexUid) return /^[0-9a-fA-F]{6}$/.test(token);
    return /^[a-z]{2}$/i.test(token);
  };
  for (const char of raw) {
    if (char === '_') {
      if (current.length > 0) {
        issues.push({
          kind: 'malformed',
          field,
          member: field === 'r' ? Math.floor(slotNumber) : Math.floor(slotNumber / 3),
          raw: `${current}_`,
          message: `Malformed ${label} entry "${current}_" in ${field}= (expected ${width} characters or "_"); the slot was left empty.`,
        });
        pushToken(null);
        current = '';
      } else {
        pushToken(null);
      }
      continue;
    }
    current += char;
    if (current.length === width) {
      if (checkShape(current)) {
        pushToken(current.toLowerCase());
      } else {
        issues.push({
          kind: 'malformed',
          field,
          member: field === 'r' ? Math.floor(slotNumber) : Math.floor(slotNumber / 3),
          raw: current,
          message: `Invalid ${label} entry "${current}" in ${field}=; the slot was left empty.`,
        });
        pushToken(null);
      }
      current = '';
    }
  }
  if (current.length > 0) {
    issues.push({
      kind: 'truncated',
      field,
      member: Math.floor(slotNumber / (field === 'r' ? 1 : 3)),
      raw: current,
      message: `Truncated ${label} entry "${current}" at the end of ${field}= (expected ${width} characters or "_"); the partial slot was left empty.`,
    });
    pushToken(null);
  }
  if (!options.allowShort && tokens.length < expected) {
    issues.push({
      kind: 'truncated',
      field,
      raw,
      message: `${field}= has ${tokens.length} of ${expected} ${label} slots; missing slots were left empty.`,
    });
  }
  if (tokens.length > expected) {
    const extra = tokens.slice(expected);
    if (extra.some((token) => token !== null)) {
      issues.push({
        kind: 'extra-slot',
        field,
        raw,
        message: `${field}= has more than ${expected} ${label} slots; extra entries were skipped.`,
      });
    }
  }
  return { tokens: tokens.slice(0, expected), issues };
}

const ROLE_NAMES = ['innate', 'fused', 'artifact-trait'] as const;
const ROLE_LABELS: Record<(typeof ROLE_NAMES)[number], string> = {
  innate: 'innate trait',
  fused: 'fused trait',
  'artifact-trait': 'artifact trait',
};

function emptyMemberPreview(index: number): PlannerMemberPreview {
  return {
    index,
    creatureId: null,
    creatureName: null,
    fusionId: null,
    fusionName: null,
    artifactTraitId: null,
    artifactTraitName: null,
    netherTraitIds: Array.from({ length: 3 }, () => null),
    netherTraitNames: Array.from({ length: 3 }, () => null),
    netherEnabled: false,
    relicId: null,
    relicName: null,
    raw: {
      innateUid: null,
      fusedUid: null,
      artifactTraitUid: null,
      netherUids: Array.from({ length: 3 }, () => null),
      relicUid: null,
    },
  };
}

function emptySummary(unresolvedCount = 0): PlannerImportSummary {
  return {
    memberCount: 0,
    fusionCount: 0,
    artifactTraitCount: 0,
    netherTraitCount: 0,
    relicCount: 0,
    anointmentCount: 0,
    unresolvedCount,
  };
}

function fatalResult(error: string, notes: string[] = []): PlannerImportResult {
  return {
    ok: false,
    error,
    draft: null,
    preview: null,
    members: [],
    unresolved: [{ kind: 'link', field: 'link', message: error }],
    notes,
    summary: emptySummary(1),
  };
}

/**
 * Decode one Siralim Planner link into an Atlas draft build, per-member preview, unresolved
 * field list and notes. Never throws on malformed input; fatal link/`b=` problems return
 * `ok: false` with a user-readable `error`.
 */
export function importFromSiralimPlanner(input: string, data: AppData): PlannerImportResult {
  const parsed = parseSiralimPlannerLink(input);
  if (!parsed.ok) return fatalResult(parsed.error);
  const { params } = parsed;
  if (!data || !Array.isArray(data.traits) || !Array.isArray(data.creatures) || !Array.isArray(data.specs)) {
    return fatalResult('Atlas data is not loaded yet; cannot import a Siralim Planner link.');
  }
  const lookup = plannerLookup(data);
  const unresolved: PlannerImportIssue[] = [];
  const gemSlots = Math.max(0, defaultGemSlots(data));
  const draft = createEmptyBuild(data.meta?.snapshot ?? 'unknown', 'Siralim Planner import');
  draft.notes = PLANNER_IMPORT_MISSING_NOTE;
  const members: PlannerMemberPreview[] = Array.from({ length: 6 }, (_, i) => emptyMemberPreview(i));

  for (let i = 0; i < 6; i += 1) {
    const slot = draft.party[i]!;
    slot.gems = Array.from({ length: gemSlots }, () => makeEmptyGem());
    slot.artifact = makeEmptyArtifact();
    slot.nether = makeEmptyNether();
    slot.artifactTraitId = null;
    slot.creatureId = null;
    slot.fusionId = null;
    slot.notes = '';
    delete slot.personality;
    delete slot.gemSlotBonus;
    slot.artifactTraitId = null;
  }

  const resolveTraitByUid = (
    uid: string,
    field: 'b' | 'n',
    member: number,
    slotLabel: string,
    requireOwnerFor: 'innate' | 'fused' | null,
  ): { trait: Trait | null; owner: Creature | null } => {
    const matches = lookup.traitByUid.get(uid) ?? [];
    if (matches.length === 0) {
      unresolved.push({
        kind: 'unknown-trait',
        field,
        member,
        slot: slotLabel,
        raw: uid,
        message: `Unknown trait UID "${uid}" in ${field}= for member ${member + 1} ${slotLabel}; the field was left empty.`,
      });
      return { trait: null, owner: null };
    }
    if (matches.length > 1) {
      unresolved.push({
        kind: 'unknown-trait',
        field,
        member,
        slot: slotLabel,
        raw: uid,
        candidates: matches.map((item) => item.id),
        message: `Trait UID "${uid}" in ${field}= matches multiple Atlas traits (${matches.map((item) => item.name).join(', ')}); the field was left empty.`,
      });
      return { trait: null, owner: null };
    }
    const trait = matches[0]!;
    if (!requireOwnerFor) return { trait, owner: null };
    const owners = lookup.ownersByTraitId.get(trait.id) ?? [];
    if (owners.length === 0) {
      unresolved.push({
        kind: 'trait-not-owned',
        field,
        member,
        slot: slotLabel,
        raw: uid,
        candidates: [trait.id],
        message: `Trait "${trait.name}" (${uid}) is not an innate trait of any Atlas creature and cannot be used as a ${ROLE_LABELS[requireOwnerFor]}; it can only be used as an Artifact Trait or Nether Stone trait.`,
      });
      return { trait, owner: null };
    }
    if (owners.length > 1) {
      unresolved.push({
        kind: 'ambiguous-owner',
        field,
        member,
        slot: slotLabel,
        raw: uid,
        candidates: owners.map((item) => item.id),
        message: `Trait "${trait.name}" (${uid}) is owned by multiple Atlas creatures (${owners.map((item) => item.name).join(', ')}); cannot choose the ${ROLE_LABELS[requireOwnerFor]} unambiguously, so the field was left empty.`,
      });
      return { trait, owner: null };
    }
    return { trait, owner: owners[0]! };
  };

  // b= : 6 members × [innate, fused, artifact-trait] = 18 slots.
  if (params.b) {
    const bParsed = tokenizeFixedWidth(params.b, 6, 'b', 'trait', 18, { hexUid: true });
    unresolved.push(...bParsed.issues);
    for (let i = 0; i < 6; i += 1) {
      const member = members[i]!;
      const slot = draft.party[i]!;
      for (let roleIndex = 0; roleIndex < 3; roleIndex += 1) {
        const uid = bParsed.tokens[i * 3 + roleIndex] ?? null;
        const role = ROLE_NAMES[roleIndex]!;
        if (!uid) continue;
        if (role === 'innate') {
          member.raw.innateUid = uid;
          const resolved = resolveTraitByUid(uid, 'b', i, 'innate trait', 'innate');
          if (resolved.owner) {
            slot.creatureId = resolved.owner.id;
            member.creatureId = resolved.owner.id;
            member.creatureName = resolved.owner.name;
          }
        } else if (role === 'fused') {
          member.raw.fusedUid = uid;
          const resolved = resolveTraitByUid(uid, 'b', i, 'fused trait', 'fused');
          if (resolved.owner) {
            slot.fusionId = resolved.owner.id;
            member.fusionId = resolved.owner.id;
            member.fusionName = resolved.owner.name;
          }
        } else {
          member.raw.artifactTraitUid = uid;
          const resolved = resolveTraitByUid(uid, 'b', i, 'artifact trait', null);
          if (resolved.trait) {
            slot.artifactTraitId = resolved.trait.id;
            member.artifactTraitId = resolved.trait.id;
            member.artifactTraitName = resolved.trait.name;
          }
        }
      }
    }
  }

  // n= : 6 members × 3 Nether Stone trait slots = 18 slots.
  if (params.n) {
    const nParsed = tokenizeFixedWidth(params.n, 6, 'n', 'nether trait', 18, { hexUid: true });
    unresolved.push(...nParsed.issues);
    for (let i = 0; i < 6; i += 1) {
      const member = members[i]!;
      const slot = draft.party[i]!;
      const traitIds: (string | null)[] = [null, null, null];
      for (let netherIndex = 0; netherIndex < 3; netherIndex += 1) {
        const uid = nParsed.tokens[i * 3 + netherIndex] ?? null;
        if (!uid) continue;
        member.raw.netherUids[netherIndex] = uid;
        const resolved = resolveTraitByUid(uid, 'n', i, `nether trait ${netherIndex + 1}`, null);
        if (resolved.trait) {
          traitIds[netherIndex] = resolved.trait.id;
          member.netherTraitIds[netherIndex] = resolved.trait.id;
          member.netherTraitNames[netherIndex] = resolved.trait.name;
        }
      }
      if (traitIds.some(Boolean)) {
        slot.nether = {
          ...makeEmptyNether(),
          enabled: true,
          traitIds,
        };
        member.netherEnabled = true;
      }
    }
  }

  // s= : specialization abbreviation (43/43 mapped via curated Planner mapping by name).
  let specialization: Spec | null = null;
  if (params.s) {
    const rawSpec = params.s.trim().toUpperCase();
    const spec = lookup.specByAbbreviation.get(rawSpec) ?? null;
    if (!spec) {
      unresolved.push({
        kind: 'unknown-spec',
        field: 's',
        raw: params.s,
        message: `Unknown Planner specialization abbreviation "${params.s}"; specialization was left unset.`,
      });
    } else {
      draft.specializationId = spec.id;
      specialization = spec;
    }
  }

  // a= : concatenated 3-character anointment UIDs.
  const anointmentIds: string[] = [];
  const anointmentNames: string[] = [];
  if (params.a) {
    const rawA = params.a.trim();
    if (rawA.length % 3 !== 0) {
      unresolved.push({
        kind: 'malformed',
        field: 'a',
        raw: rawA,
        message: `Anointment string a= has ${rawA.length} characters (not a multiple of 3); the trailing partial ID was skipped.`,
      });
    }
    const seen = new Set<string>();
    for (let offset = 0; offset + 3 <= rawA.length; offset += 3) {
      const rawUid = rawA.slice(offset, offset + 3);
      const uid = rawUid.toUpperCase();
      if (seen.has(uid)) {
        unresolved.push({
          kind: 'duplicate-anointment',
          field: 'a',
          slot: 'anointment',
          raw: rawUid,
          message: `Planner anointment ID "${rawUid}" appears more than once; duplicate was skipped.`,
        });
        continue;
      }
      seen.add(uid);
      const mappedPerkId = PLANNER_ANOINTMENTS[uid];
      if (mappedPerkId) {
        const perk = lookup.perkById.get(mappedPerkId);
        if (!perk) {
          unresolved.push({
            kind: 'unknown-anointment',
            field: 'a',
            slot: 'anointment',
            raw: rawUid,
            message: `Planner anointment "${rawUid}" mapped to ${mappedPerkId}, which is not present in this Atlas data snapshot; skipped.`,
          });
          continue;
        }
        anointmentIds.push(perk.id);
        anointmentNames.push(perk.name);
        continue;
      }
      const knownUnresolved = PLANNER_UNRESOLVED_ANOINTMENTS[uid];
      if (knownUnresolved) {
        unresolved.push({
          kind: 'anointment-unresolved',
          field: 'a',
          slot: 'anointment',
          raw: rawUid,
          candidates: [],
          message: `Planner anointment "${rawUid}" (${knownUnresolved.name}, ${knownUnresolved.specName}) has no matching Atlas perk; skipped.`,
        });
        continue;
      }
      unresolved.push({
        kind: 'unknown-anointment',
        field: 'a',
        slot: 'anointment',
        raw: rawUid,
        message: `Unknown Planner anointment ID "${rawUid}"; skipped.`,
      });
    }
    draft.anointments = anointmentIds;
  }

  // r= : up to 6 relic UIDs (2 lowercase letters each; `_` empty), one per party member.
  if (params.r) {
    const rParsed = tokenizeFixedWidth(params.r, 2, 'r', 'relic', 6, { allowShort: true });
    unresolved.push(...rParsed.issues);
    for (let i = 0; i < 6; i += 1) {
      const uid = rParsed.tokens[i] ?? null;
      const member = members[i]!;
      if (!uid) continue;
      member.raw.relicUid = uid;
      const matches = lookup.relicByUid.get(uid) ?? [];
      if (matches.length === 0) {
        unresolved.push({
          kind: 'unknown-relic',
          field: 'r',
          member: i,
          slot: 'relic',
          raw: uid,
          message: `Unknown Planner relic ID "${uid}" for member ${i + 1}; relic was skipped.`,
        });
        continue;
      }
      if (matches.length > 1) {
        unresolved.push({
          kind: 'ambiguous-relic',
          field: 'r',
          member: i,
          slot: 'relic',
          raw: uid,
          candidates: matches.map((item) => item.id),
          message: `Planner relic ID "${uid}" matches multiple Atlas relics (${matches.map((item) => item.name).join(', ')}); relic was skipped.`,
        });
        continue;
      }
      const relic = matches[0]!;
      draft.relics.push({
        id: `planner_relic_${i}_${relic.id.replace(/^relic:/, '')}`,
        relicId: relic.id,
        bearer: i,
        rank: 1,
      });
      member.relicId = relic.id;
      member.relicName = relic.name;
    }
  }

  const preview: PlannerImportPreview = {
    name: draft.name,
    specializationId: draft.specializationId,
    specializationName: specialization?.name ?? null,
    anointmentIds,
    anointmentNames,
    members,
  };
  const summary: PlannerImportSummary = {
    memberCount: members.filter((member) => member.creatureId !== null).length,
    fusionCount: members.filter((member) => member.fusionId !== null).length,
    artifactTraitCount: members.filter((member) => member.artifactTraitId !== null).length,
    netherTraitCount: members.reduce((n, member) => n + member.netherTraitIds.filter(Boolean).length, 0),
    relicCount: draft.relics.length,
    anointmentCount: draft.anointments.length,
    unresolvedCount: unresolved.length,
  };
  return {
    ok: true,
    draft,
    preview,
    members,
    unresolved,
    notes: [PLANNER_IMPORT_MISSING_NOTE],
    summary,
  };
}
