/**
 * Pure structured diff for owned submission edit revisions (Owner console review).
 *
 * Compares the live submission row against a proposed revision and returns only changed
 * items grouped into human-readable sections: submission details (title/credit/era/summary/
 * strategy/tags/extras/evidence), party creatures, traits, artifacts, netherstones, spell
 * gems, relics, cards, guilds, perks/anointments, and notes/macros. No DOM, no I/O.
 */
import { personalityName } from './personality';
import { renderMacroLine, type MacroRenderContext } from './macros';
import type { AppData, DataIndexes, MacroLineDef } from './types';

export type DiffSectionId =
  | 'details'
  | 'party'
  | 'traits'
  | 'artifacts'
  | 'nether'
  | 'gems'
  | 'relics'
  | 'cards'
  | 'guilds'
  | 'perks'
  | 'notes';

export interface DiffEntry {
  id: string;
  section: DiffSectionId;
  label: string;
  from: string;
  to: string;
}

export interface DiffSection {
  id: DiffSectionId;
  label: string;
  entries: DiffEntry[];
}

export interface RevisionDiff {
  changed: DiffEntry[];
  sections: DiffSection[];
  totalChanges: number;
  identical: boolean;
}

export interface DiffSourceInput {
  build?: unknown;
  title?: unknown;
  credit?: unknown;
  era?: unknown;
  summary?: unknown;
  strategy?: unknown;
  tags?: unknown;
  extras?: unknown;
  meta?: unknown;
  evidence?: unknown;
}

export interface DiffOptions {
  index?: DataIndexes | null;
  data?: AppData | null;
}

const NONE = 'None';

const SECTION_DEFS: readonly { id: DiffSectionId; label: string }[] = [
  { id: 'details', label: 'Submission details' },
  { id: 'party', label: 'Party & creatures' },
  { id: 'traits', label: 'Traits' },
  { id: 'artifacts', label: 'Artifacts' },
  { id: 'nether', label: 'Netherstones' },
  { id: 'gems', label: 'Spell gems' },
  { id: 'relics', label: 'Relics' },
  { id: 'cards', label: 'Cards' },
  { id: 'guilds', label: 'Guilds' },
  { id: 'perks', label: 'Perks & anointments' },
  { id: 'notes', label: 'Notes & macros' },
];

const ERA_LABELS: Record<string, string> = {
  story: 'Story',
  'post-story': 'Post-story',
  gotg: 'Gate of the Gods',
  guilds: 'Guilds',
};

const TAG_LABELS: Record<string, string> = {
  'beginner-friendly': 'Beginner-friendly',
  budget: 'Budget',
  'no-relics': 'No relics',
  endgame: 'Endgame',
  'boss-killer': 'Boss killer',
  'speed-farm': 'Speed farm',
  'auto-battler': 'Auto-battler',
  tanky: 'Tanky',
  'glass-cannon': 'Glass cannon',
  combo: 'Combo',
  'low-apm': 'Low APM',
  'high-apm': 'High APM',
  'realm-push': 'Realm push',
  experimental: 'Experimental',
  thematic: 'Thematic',
};

const EXTRA_TEXT_FIELDS: readonly { key: string; label: string }[] = [
  { key: 'turnOrder', label: 'Turn order' },
  { key: 'macros', label: 'Macros (commentary)' },
  { key: 'statPriorities', label: 'Stat priorities' },
  { key: 'matchups', label: 'Matchups' },
  { key: 'weakness', label: 'Weakness' },
  { key: 'whenToUse', label: 'When to use' },
  { key: 'gate', label: 'Gate / requirements' },
  { key: 'mandatory', label: 'Mandatory pieces' },
  { key: 'anointNotes', label: 'Anointment notes' },
  { key: 'relicNotes', label: 'Relic notes' },
  { key: 'changelog', label: 'Changelog' },
];

// ---------------------------------------------------------------------------
// Small shared readers
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
}

function idText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function numberOr(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value.trim()))) return Number(value.trim());
  return fallback;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec).filter((key) => rec[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(rec[key])}`).join(',')}}`;
}

interface NormalizedBuild {
  present: boolean;
  name: string;
  notes: string;
  specId: string;
  party: Record<string, unknown>[];
  perkRanks: Record<string, unknown>;
  anointments: unknown[];
  ascensionAllSpecs: boolean;
  relics: Record<string, unknown>[];
  cardTargets: Record<string, unknown>;
  guildTargets: Record<string, unknown>;
  itemNotes: Record<string, unknown>;
  macros: unknown[];
}

function normalizeBuild(raw: unknown): NormalizedBuild {
  const rec = asRecord(raw);
  const partyRaw = rec && Array.isArray(rec.party) ? rec.party : [];
  const party: Record<string, unknown>[] = [];
  for (let i = 0; i < 6; i += 1) party.push(asRecord(partyRaw[i]) ?? {});
  return {
    present: !!rec,
    name: text(rec?.name),
    notes: text(rec?.notes),
    specId: idText(rec?.specializationId),
    party,
    perkRanks: asRecord(rec?.perkRanks) ?? {},
    anointments: Array.isArray(rec?.anointments) ? rec!.anointments : [],
    ascensionAllSpecs: rec?.ascensionAllSpecs === true,
    relics: Array.isArray(rec?.relics) ? rec!.relics.map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => !!item) : [],
    cardTargets: asRecord(rec?.cardTargets) ?? {},
    guildTargets: asRecord(rec?.guildTargets) ?? {},
    itemNotes: asRecord(rec?.itemNotes) ?? {},
    macros: Array.isArray(rec?.macros) ? rec!.macros : [],
  };
}

interface NormalizedSource {
  title: string;
  credit: string;
  era: string;
  summary: string;
  strategy: string;
  tags: string[];
  extras: Record<string, unknown>;
  meta: Record<string, unknown>;
  evidence: unknown;
  build: NormalizedBuild;
}

function normalizeSource(input: DiffSourceInput | null | undefined): NormalizedSource {
  const src = asRecord(input) ?? {};
  const extras = asRecord(src.extras) ?? {};
  const meta = asRecord(src.meta) ?? {};
  const pick = (direct: unknown, ...keys: string[]): string => {
    const directText = text(direct);
    if (directText) return directText;
    for (const source of [extras, meta]) {
      for (const key of keys) {
        const value = text(source[key]);
        if (value) return value;
      }
    }
    return '';
  };
  const rawTags = Array.isArray(src.tags)
    ? src.tags
    : Array.isArray(extras.tags)
      ? extras.tags
      : Array.isArray(meta.tags)
        ? meta.tags
        : [];
  const tags = rawTags.map((tag) => idText(tag)).filter(Boolean);
  return {
    title: pick(src.title, 'title'),
    credit: pick(src.credit, 'credit'),
    era: pick(src.era, 'era', 'stage'),
    summary: pick(src.summary, 'summary'),
    strategy: pick(src.strategy, 'strategy'),
    tags,
    extras,
    meta,
    evidence: src.evidence ?? null,
    build: normalizeBuild(src.build),
  };
}

// ---------------------------------------------------------------------------
// Label formatters (game names via DataIndexes, raw ids fallback, never invented)
// ---------------------------------------------------------------------------

function makeLabelers(options: DiffOptions) {
  const index = options.index ?? null;
  const data = options.data ?? null;
  return {
    creature(id: string): string {
      if (!id) return NONE;
      const c = index?.creatureById.get(id);
      if (!c) return id;
      return c.klass ? `${c.name} (${c.klass})` : c.name;
    },
    trait(id: string): string {
      if (!id) return NONE;
      return index?.traitById.get(id)?.name ?? id;
    },
    creatureTrait(creatureId: string): string {
      if (!creatureId) return NONE;
      const c = index?.creatureById.get(creatureId);
      if (!c) return NONE;
      const tid = idText(c.traitId);
      if (tid) return index?.traitById.get(tid)?.name ?? (text(c.traitName) || tid);
      return text(c.traitName) || NONE;
    },
    spell(id: string): string {
      if (!id) return NONE;
      return index?.spellById.get(id)?.name ?? id;
    },
    spec(id: string): string {
      if (!id) return 'Any specialization';
      return index?.specById.get(id)?.name ?? id;
    },
    artifactType(id: string): string {
      if (!id) return NONE;
      return index?.artifactTypeById.get(id)?.name ?? id;
    },
    artMod(id: string): string {
      if (!id) return NONE;
      return index?.artModById.get(id)?.name ?? id;
    },
    gemProp(id: string): string {
      if (!id) return NONE;
      return index?.gemPropById.get(id)?.name ?? id;
    },
    relic(id: string): string {
      if (!id) return NONE;
      return index?.relicById.get(id)?.name ?? id;
    },
    card(id: string): string {
      if (!id) return NONE;
      return index?.cardById.get(id)?.family ?? id;
    },
    guild(id: string): string {
      if (!id) return NONE;
      const guild = data?.reference?.guilds?.find((g) => g.id === id);
      return guild?.name ?? id;
    },
    perk(id: string): string {
      if (!id) return NONE;
      return index?.perkById.get(id)?.name ?? id;
    },
    personality(id: string): string {
      if (!id) return NONE;
      return personalityName(data, id) ?? id;
    },
  };
}

type Labelers = ReturnType<typeof makeLabelers>;

function formatSlotIds(ids: unknown, label: (id: string) => string): string {
  if (!Array.isArray(ids)) return NONE;
  const labels = ids.map((id) => idText(id)).filter(Boolean).map(label);
  return labels.length > 0 ? labels.join(', ') : NONE;
}

function formatGem(gem: Record<string, unknown>, labels: Labelers): string {
  const spellId = idText(gem.spellId);
  const tier = numberOr(gem.tier, 1);
  const props = Array.isArray(gem.propertyIds)
    ? gem.propertyIds.map((id) => idText(id)).filter(Boolean).map((id) => labels.gemProp(id))
    : [];
  if (!spellId && tier <= 1 && props.length === 0) return '';
  const head = spellId ? labels.spell(spellId) : 'Empty gem';
  const parts = [head, `T${tier}`];
  if (props.length > 0) parts.push(props.join(' / '));
  return parts.join(' · ');
}

function formatGems(slot: Record<string, unknown>, labels: Labelers): string {
  const gems = Array.isArray(slot.gems) ? slot.gems.map((g) => asRecord(g)).filter((g): g is Record<string, unknown> => !!g) : [];
  const rows = gems.map((gem) => formatGem(gem, labels)).filter(Boolean);
  return rows.length > 0 ? rows.join('\n') : NONE;
}

function formatTargets(
  map: Record<string, unknown>,
  label: (id: string) => string,
  valueLabel: (value: number) => string,
): string {
  const rows: { key: string; text: string }[] = [];
  for (const [key, raw] of Object.entries(map)) {
    const value = numberOr(raw, 0);
    if (!(value > 0)) continue;
    rows.push({ key, text: `${label(key)} ${valueLabel(value)}` });
  }
  rows.sort((a, b) => a.key.localeCompare(b.key));
  return rows.length > 0 ? rows.map((row) => row.text).join('\n') : NONE;
}

function formatRelics(relics: Record<string, unknown>[], labels: Labelers): string {
  const rows = relics
    .map((relic) => {
      const relicId = idText(relic.relicId);
      if (!relicId) return '';
      const bearerRaw = relic.bearer;
      const bearer = typeof bearerRaw === 'number' && Number.isFinite(bearerRaw) ? Math.trunc(bearerRaw) : null;
      const rank = numberOr(relic.rank, 1);
      const bearerLabel = bearer != null && bearer >= 0 && bearer < 6 ? `slot ${bearer + 1}` : 'unassigned';
      return `${labels.relic(relicId)} — ${bearerLabel} · rank ${rank}`;
    })
    .filter(Boolean);
  return rows.length > 0 ? rows.join('\n') : NONE;
}

function formatAnointments(raw: unknown[], labels: Labelers): string {
  const names = raw.map((id) => idText(id)).filter(Boolean).map((id) => labels.perk(id));
  return names.length > 0 ? names.join(', ') : NONE;
}

function formatMacros(raw: unknown[], options: DiffOptions): string {
  if (!Array.isArray(raw) || raw.length === 0) return NONE;
  const data = options.data ?? null;
  const index = options.index ?? null;
  const ctx: MacroRenderContext = {
    data: data ? { spells: data.spells, traits: data.traits, reference: data.reference } : null,
    index: index ? { spellById: index.spellById, traitById: index.traitById } : null,
  };
  const blocks: string[] = [];
  raw.forEach((entry, i) => {
    const macro = asRecord(entry);
    if (!macro) return;
    const name = text(macro.name) || `Macro ${i + 1}`;
    const lines = Array.isArray(macro.lines) ? macro.lines : [];
    const rendered = lines
      .map((line) => {
        const rec = asRecord(line);
        if (!rec) return '';
        try {
          return renderMacroLine(rec as unknown as MacroLineDef, ctx).text || '';
        } catch {
          try { return JSON.stringify(line); } catch { return ''; }
        }
      })
      .filter(Boolean);
    blocks.push(rendered.length > 0 ? `${name}\n${rendered.map((line) => `  ${line}`).join('\n')}` : name);
  });
  return blocks.length > 0 ? blocks.join('\n\n') : NONE;
}

function formatEvidence(raw: unknown): { summary: string; key: string } {
  if (raw == null) return { summary: NONE, key: 'null' };
  const rec = asRecord(raw);
  if (!rec) return { summary: typeof raw === 'string' ? raw : String(raw), key: stableStringify(raw) };
  const score = typeof rec.score === 'number' && Number.isFinite(rec.score)
    ? `score ${Math.round(rec.score * 10) / 10}`
    : 'no score';
  const generated = text(rec.generatedAt);
  const summary = `Simulated · ${score}${generated ? ` · ${generated}` : ''}`;
  return { summary, key: stableStringify(rec) };
}

function noteLabel(key: string, labels: Labelers): string {
  const slotMatch = /^(artifact|gems):([1-6])$/.exec(key);
  if (slotMatch) {
    const n = Number(slotMatch[2]);
    const kind = slotMatch[1] === 'artifact' ? 'Artifact' : 'Spell Gems';
    return `Slot ${n} · ${kind} note`;
  }
  if (key.startsWith('relic:')) return `Relic note · ${labels.relic(key.slice('relic:'.length))}`;
  if (key.startsWith('card:')) return `Cards note · ${labels.card(key.slice('card:'.length))}`;
  if (key.startsWith('guild:')) return `Guild note · ${labels.guild(key.slice('guild:'.length))}`;
  return `Note · ${key}`;
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

/** Computes a structured, human-readable diff from the live submission to the proposed revision. */
export function diffSubmissionRevision(
  liveInput: DiffSourceInput | null | undefined,
  proposedInput: DiffSourceInput | null | undefined,
  options: DiffOptions = {},
): RevisionDiff {
  const labels = makeLabelers(options);
  const live = normalizeSource(liveInput);
  const proposed = normalizeSource(proposedInput);
  const buckets = new Map<DiffSectionId, DiffEntry[]>();
  for (const def of SECTION_DEFS) buckets.set(def.id, []);

  const push = (section: DiffSectionId, id: string, label: string, from: string, to: string) => {
    if (from === to) return;
    const entry: DiffEntry = { id, section, label, from, to };
    buckets.get(section)!.push(entry);
  };

  // ---- Submission details -------------------------------------------------
  push('details', 'title', 'Title', live.title || NONE, proposed.title || NONE);
  push('details', 'credit', 'Credit', live.credit || NONE, proposed.credit || NONE);
  const eraLabel = (raw: string) => (raw ? ERA_LABELS[raw] ?? raw : NONE);
  push('details', 'era', 'Era', eraLabel(live.era), eraLabel(proposed.era));
  push('details', 'summary', 'Short summary', live.summary || NONE, proposed.summary || NONE);
  push('details', 'strategy', 'Strategy & game plan', live.strategy || NONE, proposed.strategy || NONE);
  const tagLine = (tags: string[]) => {
    const unique = Array.from(new Set(tags)).sort();
    return unique.length > 0 ? unique.map((tag) => TAG_LABELS[tag] ?? tag).join(', ') : NONE;
  };
  push('details', 'tags', 'Tags', tagLine(live.tags), tagLine(proposed.tags));

  for (const field of EXTRA_TEXT_FIELDS) {
    const read = (src: NormalizedSource) => text(src.extras[field.key]) || text(src.meta[field.key]) || NONE;
    push('details', `extra-${field.key}`, field.label, read(live), read(proposed));
  }
  const warningsLine = (src: NormalizedSource) => {
    const raw = Array.isArray(src.extras.contentWarnings) ? src.extras.contentWarnings : src.meta.contentWarnings;
    if (!Array.isArray(raw)) return NONE;
    const lines = raw.map((line) => text(line)).filter(Boolean);
    return lines.length > 0 ? lines.join('\n') : NONE;
  };
  push('details', 'extras-contentWarnings', 'Content warnings', warningsLine(live), warningsLine(proposed));
  const rdLine = (src: NormalizedSource) => {
    for (const bag of [src.extras, src.meta]) {
      const raw = bag.realmDepth ?? bag.rd;
      if (raw !== undefined && raw !== null && raw !== '') {
        const n = numberOr(raw, NaN);
        if (Number.isFinite(n)) return `RD ${n}`;
      }
    }
    return NONE;
  };
  push('details', 'extras-realmDepth', 'Realm depth', rdLine(live), rdLine(proposed));
  const boolLine = (src: NormalizedSource) => ((src.extras.experimental === true || src.meta.experimental === true) ? 'Yes' : 'No');
  push('details', 'extras-experimental', 'Experimental', boolLine(live), boolLine(proposed));
  for (const field of [{ key: 'plannerUrl', label: 'Planner link' }, { key: 'sourceUrl', label: 'Source URL' }]) {
    const read = (src: NormalizedSource) => text(src.extras[field.key]) || text(src.meta[field.key]) || NONE;
    push('details', `extra-${field.key}`, field.label, read(live), read(proposed));
  }
  const liveEvidence = formatEvidence(live.evidence);
  const proposedEvidence = formatEvidence(proposed.evidence);
  if (liveEvidence.key !== proposedEvidence.key) {
    push('details', 'evidence', 'Simulated evidence', liveEvidence.summary, proposedEvidence.summary);
  }

  // ---- Party & creatures --------------------------------------------------
  push('party', 'spec', 'Specialization', labels.spec(live.build.specId), labels.spec(proposed.build.specId));
  push(
    'party',
    'ascension',
    'Ascension: all specs',
    live.build.ascensionAllSpecs ? 'On' : 'Off',
    proposed.build.ascensionAllSpecs ? 'On' : 'Off',
  );

  const itemNotesLive = live.build.itemNotes;
  const itemNotesProposed = proposed.build.itemNotes;

  for (let i = 0; i < 6; i += 1) {
    const slotTag = `Slot ${i + 1}`;
    const lSlot = live.build.party[i];
    const pSlot = proposed.build.party[i];
    const lArt = asRecord(lSlot.artifact) ?? {};
    const pArt = asRecord(pSlot.artifact) ?? {};
    const lNether = asRecord(lSlot.nether) ?? {};
    const pNether = asRecord(pSlot.nether) ?? {};
    const lCreature = idText(lSlot.creatureId);
    const pCreature = idText(pSlot.creatureId);
    const lFusion = idText(lSlot.fusionId);
    const pFusion = idText(pSlot.fusionId);

    // Creatures
    push('party', `slot-${i + 1}-creature`, `${slotTag} · Creature`, labels.creature(lCreature), labels.creature(pCreature));
    push('party', `slot-${i + 1}-fusion`, `${slotTag} · Fusion`, labels.creature(lFusion), labels.creature(pFusion));
    push(
      'party',
      `slot-${i + 1}-personality`,
      `${slotTag} · Personality`,
      labels.personality(idText(lSlot.personality)),
      labels.personality(idText(pSlot.personality)),
    );
    const bonusLabel = (slot: Record<string, unknown>) => {
      const n = Math.max(0, Math.trunc(numberOr(slot.gemSlotBonus, 0)));
      return n > 0 ? `+${n} gem slot${n === 1 ? '' : 's'}` : NONE;
    };
    push('party', `slot-${i + 1}-gemSlotBonus`, `${slotTag} · Gem slot bonus`, bonusLabel(lSlot), bonusLabel(pSlot));

    // Traits: innate (primary creature), fused (fusion creature), artifact trait slot
    push('traits', `slot-${i + 1}-innate`, `${slotTag} · Innate trait`, labels.creatureTrait(lCreature), labels.creatureTrait(pCreature));
    push('traits', `slot-${i + 1}-fused`, `${slotTag} · Fused trait`, labels.creatureTrait(lFusion), labels.creatureTrait(pFusion));
    push(
      'traits',
      `slot-${i + 1}-artifact`,
      `${slotTag} · Artifact trait`,
      labels.trait(idText(lSlot.artifactTraitId)),
      labels.trait(idText(pSlot.artifactTraitId)),
    );

    // Artifacts
    push(
      'artifacts',
      `slot-${i + 1}-type`,
      `${slotTag} · Artifact type`,
      labels.artifactType(idText(lArt.typeId)),
      labels.artifactType(idText(pArt.typeId)),
    );
    const tierLabel = (art: Record<string, unknown>) => {
      const typeId = idText(art.typeId);
      const tier = numberOr(art.tier, 1);
      const extra = art.extraUpgrade === true;
      if (!typeId && tier === 1 && !extra) return NONE;
      return `Tier ${tier}${extra ? ' · extra upgrade' : ''}`;
    };
    push('artifacts', `slot-${i + 1}-tier`, `${slotTag} · Artifact tier`, tierLabel(lArt), tierLabel(pArt));
    push(
      'artifacts',
      `slot-${i + 1}-stat`,
      `${slotTag} · Artifact stat materials`,
      formatSlotIds(lArt.statSlots, (id) => labels.artMod(id)),
      formatSlotIds(pArt.statSlots, (id) => labels.artMod(id)),
    );
    push(
      'artifacts',
      `slot-${i + 1}-trick`,
      `${slotTag} · Artifact trick materials`,
      formatSlotIds(lArt.trickSlots, (id) => labels.artMod(id)),
      formatSlotIds(pArt.trickSlots, (id) => labels.artMod(id)),
    );
    push(
      'artifacts',
      `slot-${i + 1}-spell`,
      `${slotTag} · Artifact spell`,
      labels.spell(idText(lArt.spellSlotId)),
      labels.spell(idText(pArt.spellSlotId)),
    );

    // Netherstones
    const netherNote = (nether: Record<string, unknown>, notes: Record<string, unknown>) => text(nether.note) || text(notes[`nether:${i + 1}`]) || NONE;
    push(
      'nether',
      `slot-${i + 1}-netherstone`,
      `${slotTag} · Netherstone`,
      lNether.enabled === true ? 'Enabled' : 'Off',
      pNether.enabled === true ? 'Enabled' : 'Off',
    );
    push(
      'nether',
      `slot-${i + 1}-netherstone-rarity`,
      `${slotTag} · Netherstone rarity`,
      `Rarity ${Math.max(0, Math.trunc(numberOr(lNether.rarity, 0)))}`,
      `Rarity ${Math.max(0, Math.trunc(numberOr(pNether.rarity, 0)))}`,
    );
    push(
      'nether',
      `slot-${i + 1}-netherstone-traits`,
      `${slotTag} · Netherstone traits`,
      formatSlotIds(lNether.traitIds, (id) => labels.trait(id)),
      formatSlotIds(pNether.traitIds, (id) => labels.trait(id)),
    );
    push(
      'nether',
      `slot-${i + 1}-netherstone-spells`,
      `${slotTag} · Netherstone spells`,
      formatSlotIds(lNether.spellIds, (id) => labels.spell(id)),
      formatSlotIds(pNether.spellIds, (id) => labels.spell(id)),
    );
    const extraSlots = (nether: Record<string, unknown>) => {
      const n = Math.max(0, Math.trunc(numberOr(nether.extraGemSlots, 0)));
      return n > 0 ? `+${n} gem slot${n === 1 ? '' : 's'}` : NONE;
    };
    push(
      'nether',
      `slot-${i + 1}-netherstone-extra`,
      `${slotTag} · Netherstone extra gem slots`,
      extraSlots(lNether),
      extraSlots(pNether),
    );
    push(
      'nether',
      `slot-${i + 1}-netherstone-note`,
      `${slotTag} · Netherstone note`,
      netherNote(lNether, itemNotesLive),
      netherNote(pNether, itemNotesProposed),
    );

    // Spell gems
    push('gems', `slot-${i + 1}-gems`, `${slotTag} · Spell gems`, formatGems(lSlot, labels), formatGems(pSlot, labels));
  }

  // ---- Relics, cards, guilds, perks/anointments ---------------------------
  push('relics', 'relics', 'Relics', formatRelics(live.build.relics, labels), formatRelics(proposed.build.relics, labels));
  push(
    'cards',
    'cards',
    'Card targets',
    formatTargets(live.build.cardTargets, (id) => labels.card(id), (tier) => `Tier ${tier}`),
    formatTargets(proposed.build.cardTargets, (id) => labels.card(id), (tier) => `Tier ${tier}`),
  );
  push(
    'guilds',
    'guilds',
    'Guild targets',
    formatTargets(live.build.guildTargets, (id) => labels.guild(id), (rank) => `rank ${rank}`),
    formatTargets(proposed.build.guildTargets, (id) => labels.guild(id), (rank) => `rank ${rank}`),
  );
  push(
    'perks',
    'perk-ranks',
    'Perk ranks',
    formatTargets(live.build.perkRanks, (id) => labels.perk(id), (rank) => `rank ${rank}`),
    formatTargets(proposed.build.perkRanks, (id) => labels.perk(id), (rank) => `rank ${rank}`),
  );
  push(
    'perks',
    'anointments',
    'Anointments',
    formatAnointments(live.build.anointments, labels),
    formatAnointments(proposed.build.anointments, labels),
  );

  // ---- Notes & macros -----------------------------------------------------
  for (let i = 0; i < 6; i += 1) {
    const lNote = text(itemNotesLive[`slot:${i + 1}`]) || text(live.build.party[i].notes) || NONE;
    const pNote = text(itemNotesProposed[`slot:${i + 1}`]) || text(proposed.build.party[i].notes) || NONE;
    push('notes', `slot-${i + 1}-note`, `Slot ${i + 1} note`, lNote, pNote);
  }
  const noteKeys = Array.from(new Set([...Object.keys(itemNotesLive), ...Object.keys(itemNotesProposed)]))
    .filter((key) => !/^(slot|nether):[1-6]$/.test(key))
    .sort();
  for (const key of noteKeys) {
    push(
      'notes',
      `item-note-${key}`,
      noteLabel(key, labels),
      text(itemNotesLive[key]) || NONE,
      text(itemNotesProposed[key]) || NONE,
    );
  }
  push('notes', 'build-notes', 'Build notes', live.build.notes || NONE, proposed.build.notes || NONE);
  push('notes', 'macros', 'Macros', formatMacros(live.build.macros, options), formatMacros(proposed.build.macros, options));

  const sections: DiffSection[] = [];
  const changed: DiffEntry[] = [];
  for (const def of SECTION_DEFS) {
    const entries = buckets.get(def.id) ?? [];
    if (entries.length === 0) continue;
    sections.push({ id: def.id, label: def.label, entries });
    changed.push(...entries);
  }
  return { changed, sections, totalChanges: changed.length, identical: changed.length === 0 };
}
