import LZString from 'lz-string';
import type { Build } from './types';
import { createEmptyBuild, makeEmptyArtifact, makeEmptyGem, makeEmptyNether, normalizeBuildGems } from './build';
import { normalizeManualGemSlotBonus } from './gems';
import { normalizePersonalityId } from './personality';
import { sanitizeBuildItemNotes, sanitizeItemNotes } from './itemNotes';
import { sanitizeBuildMacros, sanitizeMacros } from './macros';
import { sanitizeAcquisitionDone, sanitizeBuildAcquisitionDone } from './acquisition';
import type { AppData, DataIndexes } from './types';
import {
  migrateLegacyBuild,
  normalizeOriginSharedId,
  stripLegacyCommunityNotes,
} from './buildMigration';

export {
  migrateLegacyBuild, normalizeOriginSharedId, stripLegacyCommunityNotes,
} from './buildMigration';

export const SHARE_PREFIX = 'SA1';

export function encodeBuild(build: Build): string {
  // Share codes always carry the normalized build (legacy community origins/notes stripped).
  const normalized = migrateLegacyBuild(build) ?? build;
  const { isSample: _isSample, ...rest } = normalized;
  return SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify(rest));
}

export interface DecodeResult {
  build: Build | null;
  error?: string;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sanitizePerkOrderInput(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Defensive parsing of an imported build share code/link (or raw build snapshot JSON). */
export function decodeBuild(input: string, data?: AppData, index?: DataIndexes): DecodeResult {
  const raw = (input || '').trim();
  if (!raw) return { build: null, error: 'Paste a build share code or link first.' };
  let jsonText: string | null = null;
  try {
    if (raw.startsWith('{')) {
      jsonText = raw;
    } else {
      let code = raw;
      const hashIdx = code.indexOf('#/import/');
      if (hashIdx >= 0) code = code.slice(hashIdx + '#/import/'.length);
      const qIdx = code.indexOf('?code=');
      if (qIdx >= 0) code = code.slice(qIdx + '?code='.length);
      code = decodeURIComponent(code).trim();
      if (code.startsWith(SHARE_PREFIX)) code = code.slice(SHARE_PREFIX.length);
      jsonText = LZString.decompressFromEncodedURIComponent(code);
    }
  } catch {
    return { build: null, error: 'That code could not be decoded. It may be truncated or from a different app.' };
  }
  if (!jsonText) return { build: null, error: 'That code could not be decoded. It may be truncated or incomplete.' };
  let obj: unknown;
  try {
    obj = JSON.parse(jsonText);
  } catch {
    return { build: null, error: 'The decoded data is not valid JSON.' };
  }
  if (!isObject(obj)) return { build: null, error: 'This does not look like a Siralim Atlas build.' };
  const base = createEmptyBuild(typeof obj.dataVersion === 'string' ? obj.dataVersion : 'unknown', typeof obj.name === 'string' ? obj.name : 'Imported build');
  const pick = <T,>(v: unknown, fallback: T): T => (v === undefined || v === null ? fallback : (v as T));
  const partyIn = Array.isArray(obj.party) ? obj.party : [];
  const party = base.party.map((emptySlot, i) => {
    const s = isObject(partyIn[i]) ? (partyIn[i] as Record<string, unknown>) : {};
    const artIn = isObject(s.artifact) ? s.artifact : {};
    const netherIn = isObject(s.nether) ? s.nether : {};
    const gemsIn = Array.isArray(s.gems) ? s.gems : [];
    const emptyArt = makeEmptyArtifact();
    const emptyNether = makeEmptyNether();
    const gemSlotBonus = normalizeManualGemSlotBonus(s.gemSlotBonus);
    const personality = normalizePersonalityId(s.personality, data);
    let slot = {
      ...emptySlot,
      creatureId: typeof s.creatureId === 'string' ? s.creatureId : null,
      fusionId: typeof s.fusionId === 'string' ? s.fusionId : null,
      artifactTraitId: typeof s.artifactTraitId === 'string' ? s.artifactTraitId : null,
      ...(gemSlotBonus !== undefined ? { gemSlotBonus } : {}),
      ...(personality !== undefined ? { personality } : {}),
      notes: typeof s.notes === 'string' ? s.notes : '',
      artifact: {
        typeId: typeof artIn.typeId === 'string' ? artIn.typeId : null,
        tier: typeof artIn.tier === 'number' ? artIn.tier : 1,
        extraUpgrade: artIn.extraUpgrade === true,
        statSlots: emptyArt.statSlots.map((_, si) => (Array.isArray(artIn.statSlots) && typeof artIn.statSlots[si] === 'string' ? artIn.statSlots[si] as string : null)),
        trickSlots: emptyArt.trickSlots.map((_, si) => (Array.isArray(artIn.trickSlots) && typeof artIn.trickSlots[si] === 'string' ? artIn.trickSlots[si] as string : null)),
        spellSlotId: typeof artIn.spellSlotId === 'string' ? artIn.spellSlotId : null,
      },
      nether: {
        enabled: netherIn.enabled === true,
        rarity: typeof netherIn.rarity === 'number' ? netherIn.rarity : 0,
        traitIds: emptyNether.traitIds.map((_, si) => (Array.isArray(netherIn.traitIds) && typeof netherIn.traitIds[si] === 'string' ? netherIn.traitIds[si] as string : null)),
        spellIds: emptyNether.spellIds.map((_, si) => (Array.isArray(netherIn.spellIds) && typeof netherIn.spellIds[si] === 'string' ? netherIn.spellIds[si] as string : null)),
        extraGemSlots: typeof netherIn.extraGemSlots === 'number' ? netherIn.extraGemSlots : 0,
        note: typeof netherIn.note === 'string' ? netherIn.note : '',
      },
      gems: gemsIn.slice(0, 16).map((g) => {
        const gm = isObject(g) ? g : {};
        return {
          spellId: typeof gm.spellId === 'string' ? gm.spellId : null,
          tier: typeof gm.tier === 'number' ? gm.tier : 1,
          propertyIds: [0, 1, 2].map((pi) => (Array.isArray(gm.propertyIds) && typeof gm.propertyIds[pi] === 'string' ? gm.propertyIds[pi] as string : null)),
        };
      }),
    };
    // Missing/empty gem lists fall back to the default empty gems; exact sizing
    // happens after the whole build is assembled so perk/trait capacity applies.
    if (slot.gems.length === 0) slot.gems = [makeEmptyGem(), makeEmptyGem(), makeEmptyGem()];
    return slot;
  });
  const iso = new Date().toISOString();
  const hadLegacyOrigin = 'originCommunityId' in obj || 'originPresetId' in obj;
  const originSharedId = normalizeOriginSharedId(obj.originSharedId);
  const perkOrder = sanitizePerkOrderInput(obj.perkOrder);
  const itemNotes = sanitizeItemNotes(obj.itemNotes);
  const macros = sanitizeMacros(obj.macros);
  const acquisitionDone = sanitizeAcquisitionDone(obj.acquisitionDone);
  const build: Build = {
    ...base,
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 120) : 'Imported build',
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : iso,
    updatedAt: iso,
    dataVersion: base.dataVersion,
    ...(originSharedId ? { originSharedId } : {}),
    // Legacy originGuideId/originStageId fields are intentionally dropped on import.
    notes: stripLegacyCommunityNotes(typeof obj.notes === 'string' ? obj.notes : '', { aggressive: hadLegacyOrigin }),
    specializationId: typeof obj.specializationId === 'string' ? obj.specializationId : null,
    party,
    perkRanks: isObject(obj.perkRanks) ? Object.fromEntries(Object.entries(obj.perkRanks).filter(([, v]) => typeof v === 'number')) as Record<string, number> : {},
    ...(perkOrder !== undefined ? { perkOrder } : {}),
    anointments: Array.isArray(obj.anointments) ? obj.anointments.filter((x): x is string => typeof x === 'string') : [],
    ascensionAllSpecs: obj.ascensionAllSpecs === true,
    relics: Array.isArray(obj.relics) ? obj.relics.filter(isObject).map((r) => ({
      id: typeof r.id === 'string' ? r.id : `relic_${Math.random().toString(36).slice(2, 8)}`,
      relicId: typeof r.relicId === 'string' ? r.relicId : null,
      bearer: typeof r.bearer === 'number' ? r.bearer : null,
      rank: typeof r.rank === 'number' ? r.rank : 1,
    })) : [],
    cardTargets: isObject(obj.cardTargets) ? Object.fromEntries(Object.entries(obj.cardTargets).filter(([, v]) => typeof v === 'number')) as Record<string, number> : {},
    guildTargets: isObject(obj.guildTargets) ? Object.fromEntries(Object.entries(obj.guildTargets).filter(([, v]) => typeof v === 'number')) as Record<string, number> : {},
    ...(Object.keys(itemNotes).length > 0 ? { itemNotes } : {}),
    ...(macros ? { macros } : {}),
    ...(acquisitionDone ? { acquisitionDone } : {}),
  };
  // drop sample flag on imported copies
  delete build.isSample;
  const normalized = sanitizeBuildAcquisitionDone(sanitizeBuildMacros(sanitizeBuildItemNotes(build)));
  return { build: data && index ? normalizeBuildGems(normalized, data, index) : normalized };
}

export function buildShareUrl(build: Build): string {
  const code = encodeBuild(build);
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#/import/${code}`;
}
