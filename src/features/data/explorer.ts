/* Pure helpers for the read-only Data explorer.
   Builds one searchable record per catalog/scenario/reference entry straight from
   the data shards. The indexed categories are the 10 catalog shards (6,609
   records) plus the 708 scenarios = 7,317 indexed records. Reference tables are
   kept in their own category and are NOT counted in the 7,317 indexed ledger,
   and Shared builds are deliberately not part of the explorer. */
import type {
  AppData, ArtifactMod, CardSet, Creature, GemProp, Material, Perk, Relic, ScenarioDef, Spec, Spell, Trait,
} from '../../lib/types';
import type { IconKind } from '../../lib/gameIcons';
import { hasGameIcon } from '../../lib/gameIcons';
import {
  confidenceLabel, evidenceKind, neutralizeWording, sourceLabel,
  type SourceLabel, type SourceTone,
} from '../../lib/sourceLabels';
import { rankSearch, type SearchFields } from '../../lib/searchText';
import { gemPropertyDescription } from '../../data/propertyDescriptions';
import { referenceIdBuilders } from '../../lib/referenceEntries';
import { resolveClaimEvidenceUrl, type ClaimUrlLike } from '../../lib/wikiLinks';

export type ExplorerCategoryId =
  | 'creatures' | 'traits' | 'materials' | 'spells' | 'specs' | 'perks'
  | 'relics' | 'cards' | 'artifactMods' | 'gemProps' | 'scenarios' | 'reference';

export type ExplorerFilterCategory = 'all' | ExplorerCategoryId;
export type ExplorerSourceFilter = 'all' | SourceTone;
/** Columns that can be sorted (default keeps catalog order / query relevance). */
export type ExplorerSortKey = 'default' | 'name' | 'category' | 'realm' | 'source';
export type ExplorerSortColumn = Exclude<ExplorerSortKey, 'default'>;
export type ExplorerSortDir = 'asc' | 'desc';
export type ExplorerSortId =
  | 'default'
  | 'name-asc' | 'name-desc'
  | 'category-asc' | 'category-desc'
  | 'realm-asc' | 'realm-desc'
  | 'source-asc' | 'source-desc';
/** Legacy `'name'` is still accepted as an alias for `'name-asc'`. */
export type ExplorerSortInput = ExplorerSortId | 'name';

export const EXPLORER_SORT_OPTIONS: ReadonlyArray<{ id: ExplorerSortId; label: string }> = Object.freeze([
  { id: 'default', label: 'Default order' },
  { id: 'name-asc', label: 'Name A\u2013Z' },
  { id: 'name-desc', label: 'Name Z\u2013A' },
  { id: 'category-asc', label: 'Category A\u2013Z' },
  { id: 'category-desc', label: 'Category Z\u2013A' },
  { id: 'realm-asc', label: 'Realm depth low \u2192 high' },
  { id: 'realm-desc', label: 'Realm depth high \u2192 low' },
  { id: 'source-asc', label: 'Source A\u2013Z' },
  { id: 'source-desc', label: 'Source Z\u2013A' },
]);

const SORT_ID_RE = /^(name|category|realm|source)-(asc|desc)$/;

/** Normalize any sort input (including legacy `'name'`) to a canonical id. */
export function normalizeExplorerSort(sort: ExplorerSortInput | string | null | undefined): ExplorerSortId {
  if (!sort || sort === 'default') return 'default';
  if (sort === 'name') return 'name-asc';
  const match = SORT_ID_RE.exec(sort);
  return match ? `${match[1]}-${match[2]}` as ExplorerSortId : 'default';
}

/** Split a sort id into its column key + direction (`default` -> `{ key: 'default', dir: 'asc' }`). */
export function parseExplorerSort(sort: ExplorerSortInput | string | null | undefined): { key: ExplorerSortKey; dir: ExplorerSortDir } {
  const id = normalizeExplorerSort(sort);
  if (id === 'default') return { key: 'default', dir: 'asc' };
  const match = SORT_ID_RE.exec(id)!;
  return { key: match[1] as ExplorerSortColumn, dir: match[2] as ExplorerSortDir };
}

/** Clicking a column header: a new column starts ascending; the active column flips direction. */
export function toggleExplorerSort(current: ExplorerSortInput | string | null | undefined, column: ExplorerSortColumn): ExplorerSortId {
  const parsed = parseExplorerSort(current);
  const dir: ExplorerSortDir = parsed.key === column && parsed.dir === 'asc' ? 'desc' : 'asc';
  return `${column}-${dir}` as ExplorerSortId;
}

export interface ExplorerCategoryDef {
  id: ExplorerCategoryId;
  label: string;
  /** Included in the 7,317-record indexed ledger (catalog + scenarios). */
  indexed: boolean;
}

/** Category order mirrors the data ledger: catalog shards, scenarios, reference tables. */
export const EXPLORER_CATEGORIES: readonly ExplorerCategoryDef[] = [
  { id: 'creatures', label: 'Creatures', indexed: true },
  { id: 'traits', label: 'Traits', indexed: true },
  { id: 'materials', label: 'Materials', indexed: true },
  { id: 'spells', label: 'Spells', indexed: true },
  { id: 'specs', label: 'Specs', indexed: true },
  { id: 'perks', label: 'Perks', indexed: true },
  { id: 'relics', label: 'Relics', indexed: true },
  { id: 'cards', label: 'Cards', indexed: true },
  { id: 'artifactMods', label: 'Artifact mods', indexed: true },
  { id: 'gemProps', label: 'Gem props', indexed: true },
  { id: 'scenarios', label: 'Scenarios', indexed: true },
  { id: 'reference', label: 'Reference', indexed: false },
];

export const EXPLORER_CATEGORY_LABELS: Readonly<Record<ExplorerCategoryId, string>> = Object.freeze(
  Object.fromEntries(EXPLORER_CATEGORIES.map((c) => [c.id, c.label])) as Record<ExplorerCategoryId, string>,
);

export interface ExplorerIcon {
  kind: IconKind;
  id: string;
}

export interface ExplorerClaim {
  label: string;
  detail?: string;
  source: SourceLabel;
  sourceTone: SourceTone;
  meta?: string;
  url?: string;
}

export interface ExplorerDetailField {
  label: string;
  value: string;
}

export interface ExplorerScenarioMeta {
  category: string;
  categoryLabel: string;
  realm: string | null;
  realmDepth: number | null;
  confidenceLabel: string;
  statsPolicyLabel: string;
}

export interface ExplorerRecord {
  /** Globally unique key (`<category>:<refId>`). */
  key: string;
  category: ExplorerCategoryId;
  categoryLabel: string;
  /** Original shard id (or synthetic id for reference rows). */
  refId: string;
  name: string;
  subtitle: string;
  /** Full rule/description text (never clamped; rendered in full in the drawer). */
  text: string;
  source: SourceLabel;
  sourceTone: SourceTone;
  sprite?: string | null;
  klass?: string | null;
  icon?: ExplorerIcon | null;
  badges: string[];
  scenario?: ExplorerScenarioMeta;
  details: ExplorerDetailField[];
  claims: ExplorerClaim[];
  codexHref: string | null;
  raw: unknown;
  search: SearchFields;
  /** Stable build order for the default (catalog) sort. */
  order: number;
}

const TONE_TO_LABEL: Readonly<Record<SourceTone, SourceLabel>> = {
  game: 'Game',
  wiki: 'Wiki',
  both: 'Game + Wiki',
  unknown: 'Unknown',
};

const TRAIT_USAGE_KINDS = new Set(['fusion', 'traitSlot', 'nether']);
const MATERIAL_USAGE_KINDS = new Set(['traitSlot']);

interface RawClaimLike {
  kind?: unknown;
  label?: unknown;
  detail?: unknown;
  evidence?: unknown;
  confidence?: unknown;
  evidenceUrl?: unknown;
  sourceUrl?: unknown;
  location?: unknown;
  cost?: unknown;
  prerequisites?: unknown;
}

function clean(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function safeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const raw = value.trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function claimSourceTone(claims: readonly RawClaimLike[] | null | undefined, ignoreKinds?: ReadonlySet<string>): SourceTone {
  let game = false;
  let wiki = false;
  for (const claim of claims ?? []) {
    if (!claim || typeof claim !== 'object') continue;
    if (ignoreKinds && typeof claim.kind === 'string' && ignoreKinds.has(claim.kind)) continue;
    if (claim.confidence === 'unknown') continue;
    const evidence = claim.evidence;
    if (evidence == null || evidence === '' || evidence === 'none') continue;
    const kind = evidenceKind(evidence);
    if (kind === 'game' || kind === 'both') game = true;
    if (kind === 'wiki' || kind === 'both') wiki = true;
  }
  if (game && wiki) return 'both';
  if (game) return 'game';
  if (wiki) return 'wiki';
  return 'unknown';
}

function claimSource(claim: RawClaimLike): { label: SourceLabel; tone: SourceTone } {
  const rawEvidence = claim.evidence;
  let probe: unknown = claim;
  if (claim.confidence === 'unknown' && (rawEvidence == null || rawEvidence === '' || rawEvidence === 'none')) {
    probe = 'none';
  }
  const label = sourceLabel(probe);
  const tone = evidenceKind(probe);
  return { label, tone };
}

function buildClaims(claims: readonly RawClaimLike[] | null | undefined): ExplorerClaim[] {
  const out: ExplorerClaim[] = [];
  for (const claim of claims ?? []) {
    if (!claim || typeof claim !== 'object') continue;
    const src = claimSource(claim);
    /* Undocumented placeholder claims stay out of the public explorer. */
    if (src.tone === 'unknown') continue;
    const metaParts: string[] = [];
    const location = neutralizeWording(clean(claim.location));
    const cost = neutralizeWording(clean(claim.cost));
    const prerequisites = neutralizeWording(clean(claim.prerequisites));
    if (location) metaParts.push(`Where: ${location}`);
    if (cost) metaParts.push(`Cost: ${cost}`);
    if (prerequisites) metaParts.push(`Requires: ${prerequisites}`);
    const url = resolveClaimEvidenceUrl(claim as unknown as ClaimUrlLike) ?? safeHttpUrl(claim.evidenceUrl) ?? safeHttpUrl(claim.sourceUrl);
    const detail = neutralizeWording(clean(claim.detail));
    out.push({
      label: neutralizeWording(clean(claim.label) || clean(claim.kind) || 'Source'),
      ...(detail ? { detail } : {}),
      source: src.label,
      sourceTone: src.tone,
      ...(metaParts.length ? { meta: metaParts.join(' · ') } : {}),
      ...(url ? { url } : {}),
    });
  }
  return out;
}

function field(label: string, value: unknown): ExplorerDetailField | null {
  const text = clean(value);
  return text ? { label, value: neutralizeWording(text) } : null;
}

function fields(...items: Array<ExplorerDetailField | null | undefined>): ExplorerDetailField[] {
  return items.filter((item): item is ExplorerDetailField => item !== null && item !== undefined);
}

function orDash(value: unknown): string {
  const text = clean(value);
  return text || '—';
}

function joinOrDash(values: readonly unknown[] | null | undefined, separator = ' · '): string {
  const parts = (values ?? []).map(clean).filter(Boolean);
  return parts.length ? parts.join(separator) : '—';
}

function iconIf(kind: IconKind, id: string | null | undefined): ExplorerIcon | null {
  if (!id) return null;
  return hasGameIcon(kind, id) ? { kind, id } : null;
}

function encodeParam(value: string): string {
  return encodeURIComponent(value);
}

/** Codex deep-link path for categories that have a detail view in the Codex. */
export function codexHrefFor(category: ExplorerCategoryId, refId: string): string | null {
  const id = encodeParam(refId);
  switch (category) {
    case 'creatures':
      return `/codex?tab=creatures&entryTab=creatures&entry=${id}`;
    case 'traits':
      return `/codex?tab=traits&entryTab=traits&entry=${id}`;
    case 'materials':
      return `/codex?tab=materials&entryTab=ingredients&entry=${id}`;
    case 'spells':
      return `/codex?tab=spells&entryTab=spells&entry=${id}`;
    case 'specs':
      return `/codex?tab=specs&entryTab=specs&entry=${id}`;
    case 'perks':
      return `/codex?tab=perks&entryTab=perks&entry=${id}`;
    case 'relics':
      return `/codex?tab=relics&entryTab=relics&entry=${id}`;
    case 'cards':
      return `/codex?tab=cards&entryTab=cards&entry=${id}`;
    case 'artifactMods':
      return `/codex?tab=artifacts&entryTab=artifacts&entry=${id}`;
    case 'gemProps':
      return `/codex?tab=gems&entryTab=gems&entry=${id}`;
    case 'scenarios':
      return `/codex?tab=scenarios&entryTab=scenarios&entry=${id}`;
    case 'reference':
      return `/codex?tab=reference&entryTab=reference&entry=${id}`;
    default:
      return null;
  }
}

export function tagRecordText(tags: Record<string, string[]> | null | undefined): string {
  if (!tags) return '';
  return Object.entries(tags)
    .filter(([, values]) => Array.isArray(values) && values.length > 0)
    .map(([key, values]) => `${key}: ${values.join(', ')}`)
    .join('\n');
}

export function scenarioCategoryLabel(category: ScenarioDef['category']): string {
  switch (category) {
    case 'realm': return 'Realm encounter';
    case 'story': return 'Story boss';
    case 'nether': return 'Nether boss';
    case 'gate': return 'Gate of the Gods';
    case 'master': return 'Rodian Master';
    case 'falsegod': return 'False God';
    default: return category;
  }
}

export function statsPolicyLabel(policy: ScenarioDef['statsPolicy']): string {
  switch (policy) {
    case 'data-backed': return 'Data-backed';
    case 'proxy': return 'Proxy';
    case 'profile-only': return 'Profile-only';
    case 'mixed': return 'Mixed';
    default: return String(policy);
  }
}

function scenarioConfidenceLabel(confidence: ScenarioDef['confidence']): string {
  return confidenceLabel(confidence) ?? 'Profile';
}

interface ExplorerMaps {
  creatureName: Map<string, string>;
  traitName: Map<string, string>;
  spellName: Map<string, string>;
}

function buildMaps(data: AppData): ExplorerMaps {
  const creatureName = new Map<string, string>();
  for (const c of data.creatures) creatureName.set(c.id, c.name);
  const traitName = new Map<string, string>();
  for (const t of data.traits) traitName.set(t.id, t.name);
  const spellName = new Map<string, string>();
  for (const s of data.spells) spellName.set(s.id, s.name);
  return { creatureName, traitName, spellName };
}

function scenarioWaveLines(scenario: ScenarioDef, maps: ExplorerMaps): string {
  if (!scenario.waves?.length) return 'No waves (profile-only fallback)';
  const lines = scenario.waves.map((wave, waveIndex) => {
    const enemies = (wave.enemies ?? []).map((enemy) => {
      const base = enemy.creatureId ? (maps.creatureName.get(enemy.creatureId) ?? enemy.creatureId) : null;
      const fusion = enemy.fusionId ? (maps.creatureName.get(enemy.fusionId) ?? enemy.fusionId) : null;
      const label = clean(enemy.label);
      const parts = [base, fusion ? `+ ${fusion}` : null, label ? `(${label})` : null].filter(Boolean);
      return parts.length ? parts.join(' ') : 'Unspecified enemy';
    });
    const title = `Wave ${waveIndex + 1}${wave.label ? ` — ${wave.label}` : ''}`;
    return `${title}: ${enemies.length ? enemies.join(', ') : 'No enemies'}`;
  });
  return lines.join('\n');
}

function scenarioTools(scenario: ScenarioDef, maps: ExplorerMaps): string {
  const lists: string[] = [];
  if (scenario.unmodeled?.length) lists.push(`Unmodeled:\n${scenario.unmodeled.map((line) => `- ${line}`).join('\n')}`);
  if (scenario.mechanics?.length) lists.push(`Mechanics:\n${scenario.mechanics.map((line) => `- ${line}`).join('\n')}`);
  if (scenario.strategy) lists.push(`Strategy: ${scenario.strategy}`);
  if (scenario.notes) lists.push(`Notes: ${scenario.notes}`);
  if (scenario.fixedTeamNotes?.length) lists.push(`Fixed team notes:\n${scenario.fixedTeamNotes.map((line) => `- ${line}`).join('\n')}`);
  return lists.join('\n\n');
}

export interface BuildExplorerOptions {
  /** Include the reference tables category (default true). */
  includeReference?: boolean;
}

/** Build the complete explorer record list from the loaded data shards. */
export function buildExplorerRecords(data: AppData, options: BuildExplorerOptions = {}): ExplorerRecord[] {
  const includeReference = options.includeReference !== false;
  const maps = buildMaps(data);
  const out: ExplorerRecord[] = [];
  let order = 0;

  const add = (record: Omit<ExplorerRecord, 'order'>) => {
    out.push({ ...record, order: order++ });
  };

  /* Creatures */
  for (const c of data.creatures as Creature[]) {
    const tone = claimSourceTone(c.acquisition);
    const claims = buildClaims(c.acquisition);
    const stats = c.baseStats
      ? `Health ${c.baseStats.health} · Attack ${c.baseStats.attack} · Intelligence ${c.baseStats.intelligence} · Defense ${c.baseStats.defense} · Speed ${c.baseStats.speed} · Total ${c.baseStats.total}`
      : 'No base stats recorded';
    const badges: string[] = [];
    if (c.isNew2_0) badges.push('New in 2.0');
    if (c.realmDepth != null) badges.push(`RD ${c.realmDepth}`);
    add({
      key: `creatures:${c.id}`,
      category: 'creatures',
      categoryLabel: EXPLORER_CATEGORY_LABELS.creatures,
      refId: c.id,
      name: c.name,
      subtitle: `${c.family} · ${c.klass}`,
      text: '',
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      sprite: c.sprite,
      klass: c.klass,
      icon: null,
      badges,
      details: fields(
        field('Family', c.family),
        field('Race', c.race),
        field('Class', c.klass),
        field('Base stats', stats),
        field('Realm Depth', c.realmDepth != null ? `RD ${c.realmDepth}` : 'Not documented'),
        field('Innate trait', c.traitName),
        field('Trait material', c.materialName || 'No material documented'),
        field('Mastery trait', c.masteryTrait),
        field('New in 2.0', c.isNew2_0 ? 'Yes' : 'No'),
        field('Record id', c.id),
      ),
      claims,
      codexHref: codexHrefFor('creatures', c.id),
      raw: c,
      search: {
        primary: [c.name, c.id],
        secondary: [c.traitName, c.materialName, c.masteryTrait, c.family, c.race, c.klass],
        keywords: [
          'creature', c.klass, c.family, c.race, c.isNew2_0 ? 'new in 2.0' : '',
          ...claims.map((claim) => claim.label),
        ],
      },
    });
  }

  /* Traits */
  for (const t of data.traits as Trait[]) {
    const tone = claimSourceTone(t.acquisition, TRAIT_USAGE_KINDS);
    const claims = buildClaims(t.acquisition);
    const badges: string[] = [];
    if (t.doesNotStack) badges.push('Does not stack');
    if (t.slots.length) badges.push(...t.slots.map((slot) => `Slot: ${slot}`));
    add({
      key: `traits:${t.id}`,
      category: 'traits',
      categoryLabel: EXPLORER_CATEGORY_LABELS.traits,
      refId: t.id,
      name: t.name,
      subtitle: [t.class, t.family].filter(Boolean).join(' · ') || 'Trait',
      text: t.text,
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      klass: t.class,
      icon: iconIf('class', t.class),
      badges,
      details: fields(
        field('Class', t.class),
        field('Family', t.family),
        field('Creature', t.creature),
        field('Material', t.materialName),
        field('Slots', joinOrDash(t.slots)),
        field('Does not stack', t.doesNotStack ? 'Yes' : 'No'),
        field('Tags', tagRecordText(t.tags)),
        field('Record id', t.id),
      ),
      claims,
      codexHref: codexHrefFor('traits', t.id),
      raw: t,
      search: {
        primary: [t.name, t.id],
        secondary: [t.text, t.class, t.family, t.creature, t.materialName, tagRecordText(t.tags)],
        keywords: ['trait', ...t.slots, t.doesNotStack ? 'does not stack' : '', ...claims.map((claim) => claim.label)],
      },
    });
  }

  /* Trait materials */
  for (const m of data.materials as Material[]) {
    const tone = claimSourceTone(m.acquisition, MATERIAL_USAGE_KINDS);
    const claims = buildClaims(m.acquisition);
    add({
      key: `materials:${m.id}`,
      category: 'materials',
      categoryLabel: EXPLORER_CATEGORY_LABELS.materials,
      refId: m.id,
      name: m.name,
      subtitle: `Trait material · ${m.traits.length} trait${m.traits.length === 1 ? '' : 's'} · ${m.owners.length} owner${m.owners.length === 1 ? '' : 's'}`,
      text: '',
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      icon: iconIf('material', m.id),
      badges: [],
      details: fields(
        field('Owners', joinOrDash(m.owners)),
        field('Traits granted', joinOrDash(m.traits)),
        field('Search text', m.searchBlob),
        field('Record id', m.id),
      ),
      claims,
      codexHref: codexHrefFor('materials', m.id),
      raw: m,
      search: {
        primary: [m.name, m.id],
        secondary: [m.searchBlob, ...m.owners, ...m.traits],
        keywords: ['material', 'trait material', ...claims.map((claim) => claim.label)],
      },
    });
  }

  /* Spells */
  for (const s of data.spells as Spell[]) {
    const tone = claimSourceTone(s.acquisition);
    const claims = buildClaims(s.acquisition);
    const badges: string[] = [];
    if (s.isNew2_0) badges.push('New in 2.0');
    add({
      key: `spells:${s.id}`,
      category: 'spells',
      categoryLabel: EXPLORER_CATEGORY_LABELS.spells,
      refId: s.id,
      name: s.name,
      subtitle: `${s.klass} · ${s.charges != null ? `${s.charges} charges` : 'charges not documented'}`,
      text: s.text,
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      klass: s.klass,
      icon: iconIf('class', s.klass),
      badges,
      details: fields(
        field('Class', s.klass),
        field('Charges', s.charges != null ? String(s.charges) : 'Not documented'),
        field('New in 2.0', s.isNew2_0 ? 'Yes' : 'No'),
        field('Tags', tagRecordText(s.tags)),
        field('Record id', s.id),
      ),
      claims,
      codexHref: codexHrefFor('spells', s.id),
      raw: s,
      search: {
        primary: [s.name, s.id],
        secondary: [s.text, s.klass, tagRecordText(s.tags)],
        keywords: ['spell', s.isNew2_0 ? 'new in 2.0' : '', ...claims.map((claim) => claim.label)],
      },
    });
  }

  /* Specializations */
  for (const s of data.specs as Spec[]) {
    const tone = claimSourceTone(s.unlock);
    const claims = buildClaims(s.unlock);
    const badges: string[] = [];
    if (s.isChallenge) badges.push('Challenge');
    if (s.starterAllowed) badges.push('Starter');
    if (s.isNew2_0) badges.push('New in 2.0');
    add({
      key: `specs:${s.id}`,
      category: 'specs',
      categoryLabel: EXPLORER_CATEGORY_LABELS.specs,
      refId: s.id,
      name: s.name,
      subtitle: `${s.abbreviation} · ${s.isChallenge ? 'Challenge specialization' : s.starterAllowed ? 'Starter specialization' : 'Specialization'}`,
      text: s.description,
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      icon: iconIf('spec', s.id),
      badges,
      details: fields(
        field('Abbreviation', s.abbreviation),
        field('Unlock text', s.unlockText),
        field('New in 2.0', s.isNew2_0 ? 'Yes' : 'No'),
        field('Challenge specialization', s.isChallenge ? 'Yes' : 'No'),
        field('Starter allowed', s.starterAllowed ? 'Yes' : 'No'),
        field('Record id', s.id),
      ),
      claims,
      codexHref: codexHrefFor('specs', s.id),
      raw: s,
      search: {
        primary: [s.name, s.abbreviation, s.id],
        secondary: [s.description, s.unlockText, s.abbreviation],
        keywords: ['spec', 'specialization', ...badges, ...claims.map((claim) => claim.label)],
      },
    });
  }

  /* Perks */
  for (const p of data.perks as Perk[]) {
    const tone = claimSourceTone(p.acquisition);
    const claims = buildClaims(p.acquisition);
    const badges: string[] = [];
    if (p.ascension) badges.push('Ascension');
    if (p.anointmentExcludedBy2_0) badges.push('Not anointment-eligible');
    else if (p.anointmentEligible) badges.push('Anointment-eligible');
    add({
      key: `perks:${p.id}`,
      category: 'perks',
      categoryLabel: EXPLORER_CATEGORY_LABELS.perks,
      refId: p.id,
      name: p.name,
      subtitle: `${p.specName} · ${p.ranks} rank${p.ranks === 1 ? '' : 's'} · ${p.costPerRank} pts`,
      text: p.text,
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      icon: iconIf('spec', p.specId),
      badges,
      details: fields(
        field('Specialization', p.specName),
        field('Ranks', String(p.ranks)),
        field('Cost per rank', String(p.costPerRank)),
        field('Ascension perk', p.ascension ? 'Yes' : 'No'),
        field('Anointment-eligible', p.anointmentEligible ? 'Yes' : 'No'),
        field('Excluded from Anointments in 2.0', p.anointmentExcludedBy2_0 ? 'Yes' : 'No'),
        field('Tags', tagRecordText(p.tags)),
        field('Record id', p.id),
      ),
      claims,
      codexHref: codexHrefFor('perks', p.id),
      raw: p,
      search: {
        primary: [p.name, p.id],
        secondary: [p.text, p.specName, tagRecordText(p.tags)],
        keywords: ['perk', p.specName, ...badges, ...claims.map((claim) => claim.label)],
      },
    });
  }

  /* Relics */
  for (const r of data.relics as Relic[]) {
    const tone = claimSourceTone(r.acquisition);
    const claims = buildClaims(r.acquisition);
    const rankText = r.ranks.map((rank) => `Rank ${rank.rank}: ${rank.text}`).join('\n');
    add({
      key: `relics:${r.id}`,
      category: 'relics',
      categoryLabel: EXPLORER_CATEGORY_LABELS.relics,
      refId: r.id,
      name: r.name,
      subtitle: `${r.god} · ${r.statBonus}`,
      text: '',
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      icon: iconIf('relic', r.id),
      badges: [`${r.ranks.length} rank effects`],
      details: fields(
        field('Title', r.title),
        field('God', r.god),
        field('Stat bonus', r.statBonus),
        field('Rank effects', rankText),
        field('Record id', r.id),
      ),
      claims,
      codexHref: codexHrefFor('relics', r.id),
      raw: r,
      search: {
        primary: [r.name, r.title, r.id],
        secondary: [r.god, r.statBonus, ...r.ranks.map((rank) => rank.text)],
        keywords: ['relic', ...claims.map((claim) => claim.label)],
      },
    });
  }

  /* Card sets */
  for (const c of data.cards as CardSet[]) {
    const tone = claimSourceTone(c.acquisition);
    const claims = buildClaims(c.acquisition);
    const tierText = c.tiers.map((tier) => `Tier ${tier.tier} (${tier.required} cards): ${tier.text}`).join('\n');
    add({
      key: `cards:${c.id}`,
      category: 'cards',
      categoryLabel: EXPLORER_CATEGORY_LABELS.cards,
      refId: c.id,
      name: c.family,
      subtitle: `Card set · ${c.tiers.length} tier${c.tiers.length === 1 ? '' : 's'}`,
      text: '',
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      badges: [],
      details: fields(
        field('Family', c.family),
        field('Tier effects', tierText),
        field('Record id', c.id),
      ),
      claims,
      codexHref: codexHrefFor('cards', c.id),
      raw: c,
      search: {
        primary: [c.family, c.id],
        secondary: [...c.tiers.map((tier) => tier.text), `tier ${c.tiers.length}`],
        keywords: ['card', 'card set', ...claims.map((claim) => claim.label)],
      },
    });
  }

  /* Artifact mods / materials */
  for (const m of data.artifactMods as ArtifactMod[]) {
    const tone = claimSourceTone(m.acquisition);
    const claims = buildClaims(m.acquisition);
    add({
      key: `artifactMods:${m.id}`,
      category: 'artifactMods',
      categoryLabel: EXPLORER_CATEGORY_LABELS.artifactMods,
      refId: m.id,
      name: m.name,
      subtitle: `${m.category} · ${m.slotType}${m.materialName ? ` · ${m.materialName}` : ''}`,
      text: m.text,
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      icon: null,
      badges: [m.category],
      details: fields(
        field('Category', m.category),
        field('Slot type', m.slotType),
        field('Material', m.materialName),
        field('Stats', joinOrDash(m.stats)),
        field('Key', m.key),
        field('Record id', m.id),
      ),
      claims,
      codexHref: codexHrefFor('artifactMods', m.id),
      raw: m,
      search: {
        primary: [m.name, m.key, m.id],
        secondary: [m.text, m.category, m.slotType, m.materialName, ...m.stats],
        keywords: ['artifact', 'artifact property', m.category, ...claims.map((claim) => claim.label)],
      },
    });
  }

  /* Gem properties */
  for (const g of data.gemProps as GemProp[]) {
    const tone = claimSourceTone(g.acquisition);
    const claims = buildClaims(g.acquisition);
    const effect = gemPropertyDescription(g);
    add({
      key: `gemProps:${g.id}`,
      category: 'gemProps',
      categoryLabel: EXPLORER_CATEGORY_LABELS.gemProps,
      refId: g.id,
      name: g.name,
      subtitle: `${g.god} · ${g.materialName}`,
      text: effect.text,
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      icon: null,
      badges: [],
      details: fields(
        field('Effect', effect.text),
        field('Property roll text', g.text),
        field('Material jewel', g.materialName),
        field('God', g.god),
        field('Favor rank', g.favorRank != null ? String(g.favorRank) : 'Not documented'),
        field('Key', g.key),
        field('Record id', g.id),
      ),
      claims,
      codexHref: codexHrefFor('gemProps', g.id),
      raw: g,
      search: {
        primary: [g.name, g.key, g.id],
        secondary: [effect.text, g.text, g.materialName, g.god],
        keywords: ['spell gem', 'gem property', ...claims.map((claim) => claim.label)],
      },
    });
  }

  /* Scenarios */
  for (const s of data.scenarios.scenarios as ScenarioDef[]) {
    const tone = claimSourceTone(s.provenance as RawClaimLike[] | undefined);
    const claims = buildClaims(s.provenance as RawClaimLike[] | undefined);
    const categoryLabel = scenarioCategoryLabel(s.category);
    const confidence = scenarioConfidenceLabel(s.confidence);
    const policy = statsPolicyLabel(s.statsPolicy);
    const realmLine = [s.realm ? s.realm : null, s.realmDepth != null ? `RD ${s.realmDepth}` : null].filter(Boolean).join(' · ');
    const badges = [policy, confidence];
    if (s.tier != null) badges.push(`Tier ${s.tier}`);
    add({
      key: `scenarios:${s.id}`,
      category: 'scenarios',
      categoryLabel: EXPLORER_CATEGORY_LABELS.scenarios,
      refId: s.id,
      name: s.name,
      subtitle: `${categoryLabel}${realmLine ? ` · ${realmLine}` : ''}`,
      text: neutralizeWording(s.description || ''),
      source: TONE_TO_LABEL[tone],
      sourceTone: tone,
      icon: null,
      badges,
      scenario: {
        category: s.category,
        categoryLabel,
        realm: s.realm ?? null,
        realmDepth: s.realmDepth ?? null,
        confidenceLabel: confidence,
        statsPolicyLabel: policy,
      },
      details: fields(
        field('Category', categoryLabel),
        field('Group', s.group),
        field('Realm', orDash(s.realm)),
        field('Realm Depth', s.realmDepth != null ? `RD ${s.realmDepth}` : 'Not documented'),
        field('Tier', s.tier != null ? String(s.tier) : ''),
        field('Difficulty', s.difficulty != null ? String(s.difficulty) : ''),
        field('Confidence label', confidence),
        field('Stats policy', policy),
        field('Objective', s.objective),
        field('Ally level', s.allyLevel != null ? String(s.allyLevel) : ''),
        field('Enemy level', s.enemyLevel != null ? String(s.enemyLevel) : ''),
        field('Waves', scenarioWaveLines(s, maps)),
        field('Tags', joinOrDash(s.tags)),
        field('Reference notes', scenarioTools(s, maps)),
        field('Record id', s.id),
      ),
      claims,
      codexHref: codexHrefFor('scenarios', s.id),
      raw: s,
      search: {
        primary: [s.name, s.id],
        secondary: [
          s.description, s.group, s.realm, s.realmDepth != null ? `rd ${s.realmDepth}` : '',
          s.tags?.join(' '), scenarioWaveLines(s, maps), s.notes, s.strategy,
        ],
        keywords: [
          'scenario', s.category, categoryLabel, policy, confidence,
          s.realmDepth != null ? 'realm depth' : '', ...claims.map((claim) => claim.label),
        ],
      },
    });
  }

  /* Reference tables (not part of the 7,317 indexed ledger) */
  if (includeReference) {
    const ref = data.reference;
    const refCategoryLabel = EXPLORER_CATEGORY_LABELS.reference;
    const pushReference = (
      keyId: string,
      name: string,
      subtitle: string,
      text: string,
      tone: SourceTone,
      details: Array<ExplorerDetailField | null | undefined>,
      searchParts: { primary?: string[]; secondary?: string[]; keywords?: string[] },
      extra: Partial<Pick<ExplorerRecord, 'icon' | 'klass' | 'sprite' | 'badges' | 'raw'>> = {},
    ) => {
      add({
        key: `reference:${keyId}`,
        category: 'reference',
        categoryLabel: refCategoryLabel,
        refId: keyId,
        name,
        subtitle,
        text: neutralizeWording(text),
        source: TONE_TO_LABEL[tone],
        sourceTone: tone,
        badges: [`Table: ${subtitle.split(' · ')[0]}`, ...(extra.badges ?? [])],
        details: fields(field('Table', subtitle), ...details),
        claims: [],
        codexHref: codexHrefFor('reference', keyId),
        raw: extra.raw ?? { name, subtitle, text },
        search: {
          primary: searchParts.primary ?? [name, keyId],
          secondary: [text, subtitle, ...(searchParts.secondary ?? [])],
          keywords: ['reference', 'reference table', ...(searchParts.keywords ?? [])],
        },
      });
    };

    for (const s of ref.statuses ?? []) {
      const metaText = Object.entries(s.meta ?? {}).map(([k, v]) => `${k}: ${String(v)}`).join('\n');
      pushReference(
        referenceIdBuilders.status(s.name),
        s.name,
        `${s.kind} status`,
        s.text,
        'wiki',
        [
          field('Kind', s.kind),
          field('Details', metaText),
          field('Record id', s.id),
        ],
        { keywords: [s.kind, 'status effect', 'status'], secondary: [metaText] },
        { icon: iconIf('status', s.id), raw: s, badges: [s.kind] },
      );
    }

    for (const m of ref.minions ?? []) {
      const metaText = Object.entries(m.meta ?? {}).map(([k, v]) => `${k}: ${String(v)}`).join('\n');
      pushReference(
        referenceIdBuilders.minion(m.name),
        m.name,
        'Minion',
        m.text,
        'wiki',
        [
          field('Details', metaText),
          field('Record id', m.id),
        ],
        { keywords: ['minion', 'summon'], secondary: [metaText] },
        { icon: iconIf('minion', m.id), raw: m },
      );
    }

    (ref.realmProperties ?? []).forEach((rp, i) => {
      pushReference(
        referenceIdBuilders.realmProperty(rp.name),
        rp.name,
        `${rp.target} realm property`,
        rp.text,
        'both',
        [
          field('Target', rp.target),
          field('Tag', rp.tag),
          field('Hidden', rp.hidden ? 'Yes' : 'No'),
          field('Record index', String(i + 1)),
        ],
        { keywords: [rp.target ?? '', 'realm property', rp.hidden ? 'hidden' : 'visible'], secondary: [rp.tag ?? ''] },
        { raw: rp, badges: [rp.hidden ? 'Hidden' : 'Visible'] },
      );
    });

    (ref.nemesisModifiers ?? []).forEach((mod, i) => {
      pushReference(
        referenceIdBuilders.nemesis(mod.name),
        mod.name,
        'Nemesis modifier',
        mod.text,
        'wiki',
        [field('Record id', `nemesisModifier:${i}`)],
        { keywords: ['nemesis', 'modifier'] },
        { raw: mod },
      );
    });

    type GodRealmRow = {
      god: string;
      realm: string;
      classes?: string[];
      roamingRaces?: string[];
      objectEncounters?: Array<{ race: string; object: string }>;
      godShopRaces?: string[];
      sourceUrl?: string;
    };
    for (const g of (ref.godsAndRealms ?? []) as GodRealmRow[]) {
      const objectLines = (g.objectEncounters ?? []).map((o) => `${o.race} — ${o.object}`).join('\n');
      pushReference(
        referenceIdBuilders.godRealm(g.god),
        `${g.god} · ${g.realm}`,
        'God & realm',
        '',
        'both',
        [
          field('God', g.god),
          field('Realm', g.realm),
          field('Classes', joinOrDash(g.classes)),
          field('Roaming races', joinOrDash(g.roamingRaces)),
          field('Object encounters', objectLines),
          field('God shop races', joinOrDash(g.godShopRaces)),
        ],
        { secondary: [g.realm, ...(g.classes ?? []), ...(g.roamingRaces ?? []), ...(g.godShopRaces ?? [])], keywords: ['god', 'realm'] },
        { icon: iconIf('emblem', g.god), raw: g },
      );
    }

    for (const a of ref.avatars ?? []) {
      pushReference(
        referenceIdBuilders.avatar(a.avatar),
        a.avatar,
        `Avatar · ${a.realm}`,
        '',
        'both',
        [
          field('Avatar', a.avatar),
          field('Godspawn', a.godspawn),
          field('Realm', a.realm),
          field('Ultimate spell', a.ultimateSpell),
          field('Dumpling skin', a.dumplingSkin),
        ],
        { primary: [a.avatar, a.realm], secondary: [a.godspawn, a.ultimateSpell, a.realm], keywords: ['avatar', 'godspawn', 'realm'] },
        { icon: iconIf('emblem', a.avatar), raw: a },
      );
    }

    for (const fg of ref.falseGods ?? []) {
      pushReference(
        referenceIdBuilders.falseGod(fg.name),
        fg.name,
        'False God',
        '',
        'wiki',
        [
          field('Bounty cost', fg.bountyCost),
          field('Specializations', joinOrDash(fg.specs)),
          field('Inscriptions', joinOrDash(fg.inscriptions)),
        ],
        { secondary: [fg.bountyCost, ...(fg.specs ?? []), ...(fg.inscriptions ?? [])], keywords: ['false god', 'bounty'] },
        { raw: fg },
      );
    }

    for (const g of ref.guilds ?? []) {
      pushReference(
        referenceIdBuilders.guild(g.id),
        g.name,
        `${g.currency} guild`,
        '',
        'wiki',
        [
          field('Currency', g.currency),
          field('Receptionist', g.receptionist),
          field('Bonuses', joinOrDash(g.bonuses)),
          field('Unlock', g.unlock),
        ],
        { secondary: [g.currency, g.receptionist, ...(g.bonuses ?? []), g.unlock], keywords: ['guild', 'currency'] },
        { icon: iconIf('resource', g.currency), raw: g },
      );
    }

    for (const r of ref.realms ?? []) {
      const objectLines = (r.objectEncounters ?? []).map((o) => `${o.race} — ${o.object}`).join('\n');
      pushReference(
        referenceIdBuilders.realm(r.name),
        r.name,
        `Realm · ${r.god}`,
        '',
        'wiki',
        [
          field('God', r.god),
          field('Classes', joinOrDash(r.classes)),
          field('Roaming races', joinOrDash(r.roamingRaces)),
          field('Object encounters', objectLines),
          field('God shop races', joinOrDash(r.godShopRaces)),
        ],
        { secondary: [r.god, ...(r.classes ?? []), ...(r.roamingRaces ?? []), ...(r.godShopRaces ?? [])], keywords: ['realm', 'god'] },
        { raw: r },
      );
    }

    for (const fr of ref.favorRanks ?? []) {
      const keyId = referenceIdBuilders.favorRank(fr.rank);
      pushReference(
        keyId,
        `Favor Rank ${fr.rank ?? '—'}`,
        'Favor rank',
        '',
        'wiki',
        [
          field('Rank', fr.rank != null ? String(fr.rank) : '—'),
          field('Favor needed', fr.favorNeeded != null ? String(fr.favorNeeded) : '—'),
          field('Total favor', fr.totalFavor != null ? String(fr.totalFavor) : '—'),
        ],
        { keywords: ['favor', 'favor rank'], secondary: [fr.rank != null ? `rank ${fr.rank}` : ''] },
        { raw: fr },
      );
    }
  }

  return out;
}

export interface ExplorerCounts {
  all: number;
  byCategory: Record<ExplorerCategoryId, number>;
  indexed: number;
}

export interface ExplorerReferenceCounts {
  /** Rows in the nine Codex reference tables (outside the indexed record count). */
  codex: number;
  /** Realm detail rows (30 realms) added to the explorer reference category. */
  realms: number;
  /** codex + realms (354 with the current snapshot). */
  total: number;
}

/** Reference breakdown shown in the explorer header: Reference 354 = Codex 324 + 30 realms. */
export function explorerReferenceCounts(data: AppData): ExplorerReferenceCounts {
  const ref = data.reference;
  if (!ref) return { codex: 0, realms: 0, total: 0 };
  const codex = (ref.godsAndRealms?.length ?? 0)
    + (ref.avatars?.length ?? 0)
    + (ref.guilds?.length ?? 0)
    + (ref.falseGods?.length ?? 0)
    + (ref.statuses?.length ?? 0)
    + (ref.minions?.length ?? 0)
    + (ref.realmProperties?.length ?? 0)
    + (ref.nemesisModifiers?.length ?? 0)
    + (ref.favorRanks?.length ?? 0);
  const realms = ref.realms?.length ?? 0;
  return { codex, realms, total: codex + realms };
}

/** Category counts derived from the actual records (never hardcoded shard totals). */
export function explorerCategoryCounts(records: readonly ExplorerRecord[]): ExplorerCounts {
  const byCategory = Object.fromEntries(EXPLORER_CATEGORIES.map((c) => [c.id, 0])) as Record<ExplorerCategoryId, number>;
  let indexed = 0;
  for (const record of records) {
    byCategory[record.category] += 1;
    if (record.category !== 'reference') indexed += 1;
  }
  return { all: indexed, byCategory, indexed };
}

export interface ExplorerSourceCounts {
  all: number;
  game: number;
  wiki: number;
  both: number;
  unknown: number;
}

function inCategory(record: ExplorerRecord, category: ExplorerFilterCategory): boolean {
  if (category === 'all') return record.category !== 'reference';
  return record.category === category;
}

/** Source filter counts for the active category (before the text query). */
export function explorerSourceCounts(
  records: readonly ExplorerRecord[],
  category: ExplorerFilterCategory,
): ExplorerSourceCounts {
  const counts: ExplorerSourceCounts = { all: 0, game: 0, wiki: 0, both: 0, unknown: 0 };
  for (const record of records) {
    if (!inCategory(record, category)) continue;
    counts.all += 1;
    counts[record.sourceTone] += 1;
  }
  return counts;
}

export interface ExplorerFilterOptions {
  category?: ExplorerFilterCategory;
  query?: string;
  source?: ExplorerSourceFilter;
  sort?: ExplorerSortInput;
}

function compareSortText(a: string, b: string): number {
  return a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });
}

/**
 * Deterministic comparator for explicit sorts. Unknown/missing values always
 * sink to the end regardless of direction; ties break on default catalog order
 * (`order`), so equal keys never shuffle between renders.
 */
function compareExplorerSort(a: ExplorerRecord, b: ExplorerRecord, key: ExplorerSortColumn, dir: ExplorerSortDir): number {
  const sign = dir === 'asc' ? 1 : -1;
  let cmp = 0;
  if (key === 'name') {
    const av = a.name.trim();
    const bv = b.name.trim();
    if (!av || !bv) cmp = av ? -1 : bv ? 1 : 0;
    else cmp = sign * compareSortText(av, bv);
  } else if (key === 'category') {
    const av = a.categoryLabel.trim();
    const bv = b.categoryLabel.trim();
    if (!av || !bv) cmp = av ? -1 : bv ? 1 : 0;
    else cmp = sign * compareSortText(av, bv);
  } else if (key === 'source') {
    const aUnknown = a.sourceTone === 'unknown' || !a.source.trim();
    const bUnknown = b.sourceTone === 'unknown' || !b.source.trim();
    if (aUnknown || bUnknown) cmp = aUnknown && bUnknown ? 0 : aUnknown ? 1 : -1;
    else cmp = sign * compareSortText(a.source, b.source);
  } else if (key === 'realm') {
    const av = a.scenario?.realmDepth;
    const bv = b.scenario?.realmDepth;
    const aValid = typeof av === 'number' && Number.isFinite(av);
    const bValid = typeof bv === 'number' && Number.isFinite(bv);
    if (!aValid || !bValid) cmp = aValid && !bValid ? -1 : !aValid && bValid ? 1 : 0;
    else cmp = sign * ((av as number) - (bv as number));
  }
  if (cmp !== 0) return cmp;
  if (a.order !== b.order) return a.order - b.order;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/**
 * Filter, rank and sort explorer records. Empty query preserves the category
 * default order; a non-empty query ranks by relevance (name > text > keywords)
 * unless an explicit column sort is chosen. Every column sort is bidirectional
 * with unknown values last and deterministic catalog-order tie-breaks.
 */
export function filterExplorerRecords(
  records: readonly ExplorerRecord[],
  options: ExplorerFilterOptions = {},
): ExplorerRecord[] {
  const category = options.category ?? 'all';
  const query = (options.query ?? '').trim();
  const source = options.source ?? 'all';
  const { key: sortKey, dir: sortDir } = parseExplorerSort(options.sort);
  const matched: Array<{ record: ExplorerRecord; score: number }> = [];
  for (const record of records) {
    if (!inCategory(record, category)) continue;
    if (source !== 'all' && record.sourceTone !== source) continue;
    const search = query ? rankSearch(query, record.search) : { score: 0, matched: true };
    if (!search.matched) continue;
    matched.push({ record, score: search.score });
  }
  matched.sort((a, b) => {
    if (sortKey !== 'default') return compareExplorerSort(a.record, b.record, sortKey as ExplorerSortColumn, sortDir);
    if (query && b.score !== a.score) return b.score - a.score;
    return a.record.order - b.record.order;
  });
  return matched.map((entry) => entry.record);
}

/** Human label for a source filter value, using the canonical source vocabulary. */
export function explorerSourceFilterLabel(source: ExplorerSourceFilter): SourceLabel | 'All sources' {
  if (source === 'all') return 'All sources';
  return TONE_TO_LABEL[source];
}

/** Visible category filter option (includes the synthetic "All indexed" option). */
export interface ExplorerCategoryOption {
  id: ExplorerFilterCategory;
  label: string;
  count: number;
  indexed: boolean;
}

export function explorerCategoryOptions(counts: ExplorerCounts): ExplorerCategoryOption[] {
  const options: ExplorerCategoryOption[] = [
    { id: 'all', label: 'All indexed', count: counts.all, indexed: true },
  ];
  for (const category of EXPLORER_CATEGORIES) {
    options.push({
      id: category.id,
      label: category.label,
      count: counts.byCategory[category.id],
      indexed: category.indexed,
    });
  }
  return options;
}
