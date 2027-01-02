/**
 * Pure Acquisition extras: farm-route buckets, full-build shopping/copy text,
 * Codex deep links, honest entity tiles and within-phase sorting.
 *
 * Display-only: nothing here changes stable task ids or `Build.acquisitionDone`.
 * Every label/subtitle/cost comes from committed snapshot claims or rules.
 */
import type { AppData, DataIndexes } from './types';
import type { AcquisitionTask } from './acquisition';
import {
  ACQUISITION_NO_SOURCE_LABEL, acquisitionDisplaySourceLabel, acquisitionTaskSource, isAcquisitionUnknownSourceTask,
} from './acquisition';
import { CLASS_SLUG } from './format';
import { resolveGameIcon } from './gameIcons';
import { GUIDE_PHASES, type BuildGuide, type GuidePhaseId } from './guide';
import { claimsSourceLabel, type SourceLabel } from './sourceLabels';

/* --------------------------------------------------------------------------
   Farm routes (source-first buckets)
   -------------------------------------------------------------------------- */

export const ACQUISITION_ROUTE_IDS = [
  'relic', 'nether', 'falseGod', 'card', 'material', 'godShop', 'inscription',
  'realm', 'fusion', 'innate', 'traitSlot', 'guild', 'perk', 'unknown', 'other',
] as const;
export type AcquisitionRouteId = (typeof ACQUISITION_ROUTE_IDS)[number];

const ROUTE_INDEX: Record<AcquisitionRouteId, number> = Object.fromEntries(
  ACQUISITION_ROUTE_IDS.map((id, index) => [id, index]),
) as Record<AcquisitionRouteId, number>;

export const ACQUISITION_ROUTE_GLYPHS: Record<AcquisitionRouteId, string> = {
  relic: 'RE',
  nether: 'NE',
  falseGod: 'FG',
  card: 'CA',
  material: 'AM',
  godShop: 'GS',
  inscription: 'SP',
  realm: 'RD',
  fusion: 'FU',
  innate: 'IN',
  traitSlot: 'TS',
  guild: 'GU',
  perk: 'PK',
  unknown: '?',
  other: '•',
};

const ROUTE_LABELS: Record<AcquisitionRouteId, string> = {
  relic: 'Reliquary — Relics',
  nether: 'Nether Slot random rolls',
  falseGod: 'False God',
  card: 'Card drops',
  material: 'Trick & stat materials',
  godShop: 'God Shops',
  inscription: 'Standard spell inscriptions',
  realm: 'Wild realms',
  fusion: 'Fusion Lab',
  innate: 'Innate traits',
  traitSlot: 'Trait Slot materials',
  guild: 'Guilds',
  perk: 'Specialization tree',
  unknown: ACQUISITION_NO_SOURCE_LABEL,
  other: 'Other recorded sources',
};

/**
 * Deterministic route bucket for one task: first matching claim kind in priority
 * order; claim-less tasks go to Unknown; unhandled kinds stay explicit as Other.
 */
export function acquisitionRouteIdForTask(task: Pick<AcquisitionTask, 'claims'>): AcquisitionRouteId {
  const claims = task.claims ?? [];
  if (claims.length === 0) return 'unknown';
  const kinds = new Set(claims.map((claim) => claim.kind));
  if (kinds.has('relic')) return 'relic';
  if (kinds.has('falseGod') || kinds.has('anointment')) return 'falseGod';
  if (kinds.has('nether')) return 'nether';
  if (kinds.has('card')) return 'card';
  if (kinds.has('material')) return 'material';
  if (kinds.has('gemMaterial') || kinds.has('godShop')) return 'godShop';
  if (kinds.has('inscription')) return 'inscription';
  if (kinds.has('realm')) return 'realm';
  if (kinds.has('fusion')) return 'fusion';
  if (kinds.has('innate')) return 'innate';
  if (kinds.has('guild')) return 'guild';
  if (kinds.has('traitSlot') || kinds.has('mission')) return 'traitSlot';
  if (kinds.has('spec') || kinds.has('starter') || kinds.has('project')) return 'perk';
  return 'other';
}

interface RouteMeta {
  label: string;
  sub: string;
  glyph: string;
}

const FALLBACK_SUBS: Record<Exclude<AcquisitionRouteId, 'falseGod' | 'perk' | 'realm' | 'traitSlot' | 'other'>, string> = {
  relic: 'Awaken + rank at the Reliquary (RD 65+)',
  nether: 'Tier-50 Artifact + extra upgrade',
  card: 'Battle drops against matching families',
  material: 'Realm loot, chests & shops',
  godShop: 'Spells + Spell Gem jewels',
  inscription: 'Rhea the Enchanter',
  fusion: 'Fused trait targets',
  innate: 'Come with the creature',
  guild: 'RD 415+ · Guild projects',
  unknown: 'No sources recorded — track manually',
};

function uniqNonEmpty(values: readonly (string | null | undefined)[], limit = 3): string[] {
  const out: string[] = [];
  for (const raw of values) {
    const value = (raw ?? '').replace(/\s+/g, ' ').trim();
    if (value && !out.includes(value)) out.push(value);
    if (out.length >= limit) break;
  }
  return out;
}

function realmNameFromClaim(claim: { location?: string; label: string }): string {
  const location = claim.location?.trim();
  if (location) return location;
  const match = claim.label.match(/^Wild encounter\s*[—–-]\s*(.+)$/i);
  return match ? match[1]!.trim() : '';
}

function falseGodNameFromClaim(claim: { label: string; detail?: string }): string {
  const match = claim.label.match(/^False God(?: Anointment pool)?\s*[—–-]\s*(.+)$/i);
  if (match) return match[1]!.trim();
  return '';
}

function routeMeta(id: AcquisitionRouteId, tasks: readonly AcquisitionTask[], data?: AppData): RouteMeta {
  const glyph = ACQUISITION_ROUTE_GLYPHS[id];
  if (id === 'unknown') return { label: ROUTE_LABELS.unknown, sub: FALLBACK_SUBS.unknown, glyph };
  if (id === 'falseGod') {
    const gods = uniqNonEmpty(tasks.flatMap((task) => task.claims
      .filter((claim) => claim.kind === 'falseGod')
      .map((claim) => falseGodNameFromClaim(claim))), 3);
    return {
      label: gods.length > 0 ? `False God — ${gods.join(', ')}` : 'False God bounties',
      sub: 'Bounty rewards — spells and Anointments',
      glyph,
    };
  }
  if (id === 'realm') {
    const realmNames = new Map<string, string>();
    for (const realm of data?.reference?.realms ?? []) {
      if (realm?.name) realmNames.set(realm.name.toLowerCase(), realm.name);
    }
    const realms = uniqNonEmpty(tasks.flatMap((task) => task.claims
      .filter((claim) => claim.kind === 'realm')
      .map((claim) => {
        const raw = realmNameFromClaim(claim);
        return realmNames.get(raw.toLowerCase()) ?? raw;
      })), 3);
    return {
      label: ROUTE_LABELS.realm,
      sub: realms.length > 0 ? realms.join(' · ') : 'Wild realm encounters',
      glyph,
    };
  }
  if (id === 'traitSlot') {
    const hasMission = tasks.some((task) => task.claims.some((claim) => claim.kind === 'mission'));
    return {
      label: ROUTE_LABELS.traitSlot,
      sub: hasMission ? 'Assassination Mission (Knowledge rank S)' : 'Artifact Trait Slot materials',
      glyph,
    };
  }
  if (id === 'perk') {
    const hasAscension = tasks.some((task) => task.type === 'ascension' || task.phase === 'ascension');
    return {
      label: ROUTE_LABELS.perk,
      sub: hasAscension ? 'Specialization perk tree + Ascension' : 'Specialization perk tree',
      glyph,
    };
  }
  if (id === 'other') {
    const kinds = uniqNonEmpty(tasks.flatMap((task) => task.claims.map((claim) => claim.kind)), 3);
    return {
      label: ROUTE_LABELS.other,
      sub: kinds.length > 0 ? `Claim kinds: ${kinds.join(', ')}` : 'Other recorded claim kinds',
      glyph,
    };
  }
  return { label: ROUTE_LABELS[id], sub: FALLBACK_SUBS[id], glyph };
}

export interface AcquisitionRoute {
  id: AcquisitionRouteId;
  label: string;
  sub: string;
  glyph: string;
  /** Route card is dashed/honest for claim-less Unknown tasks. */
  isUnknown: boolean;
  /** All tasks in this route, canonical task order. */
  tasks: AcquisitionTask[];
  missing: AcquisitionTask[];
  done: AcquisitionTask[];
  allTotal: number;
  doneCount: number;
  missingCount: number;
  pct: number;
  complete: boolean;
}

/**
 * Group tasks into source-first farm routes with done/missing progress.
 * Completed routes sort last; route ties break by total size then fixed order.
 */
export function buildAcquisitionRoutes(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
  data?: AppData,
): AcquisitionRoute[] {
  const doneSet = new Set(Array.isArray(done) ? done : []);
  const grouped = new Map<AcquisitionRouteId, AcquisitionTask[]>();
  for (const task of tasks) {
    const id = acquisitionRouteIdForTask(task);
    const list = grouped.get(id);
    if (list) list.push(task);
    else grouped.set(id, [task]);
  }
  const routes: AcquisitionRoute[] = [];
  for (const id of ACQUISITION_ROUTE_IDS) {
    const list = grouped.get(id);
    if (!list || list.length === 0) continue;
    const meta = routeMeta(id, list, data);
    const doneTasks = list.filter((task) => doneSet.has(task.id));
    const missing = list.filter((task) => !doneSet.has(task.id));
    routes.push({
      id,
      label: meta.label,
      sub: meta.sub,
      glyph: meta.glyph,
      isUnknown: id === 'unknown',
      tasks: list,
      missing,
      done: doneTasks,
      allTotal: list.length,
      doneCount: doneTasks.length,
      missingCount: missing.length,
      pct: list.length > 0 ? Math.round((doneTasks.length / list.length) * 100) : 0,
      complete: missing.length === 0,
    });
  }
  routes.sort((a, b) =>
    Number(a.complete) - Number(b.complete)
    || b.missingCount - a.missingCount
    || b.allTotal - a.allTotal
    || ROUTE_INDEX[a.id] - ROUTE_INDEX[b.id]);
  return routes;
}

/* --------------------------------------------------------------------------
   Codex links + entity visuals (real sprites/icons or honest monogram glyph)
   -------------------------------------------------------------------------- */

/** Codex deep link for an entity id: `#/codex?entry=<id>`. */
export function acquisitionCodexUrl(entityId: string | null | undefined): string | null {
  const id = (entityId ?? '').trim();
  if (!id) return null;
  return `#/codex?entry=${encodeURIComponent(id)}`;
}

export interface AcquisitionTaskVisual {
  /** Relative public asset path (creature sprite or manifest icon) or null. */
  image: string | null;
  /** Two-letter monogram shown when no real icon exists (never fake art). */
  glyph: string;
  /** Real class rail slug (chaos/death/life/nature/sorcery) when the entity has a class. */
  classSlug: string | null;
  /** Tile kind marker: sprite/spec/relic/emblem/material/resource or a glyph kind. */
  iconKind: string;
  /** Codex hash link when the task maps to a Codex entry. */
  codexUrl: string | null;
}

const TYPE_GLYPHS: Record<AcquisitionTask['type'], string> = {
  creature: 'CR',
  trait: 'TR',
  'artifact-type': 'AT',
  mod: 'AM',
  spell: 'SP',
  'gem-prop': 'GP',
  nether: 'NE',
  relic: 'RE',
  card: 'CA',
  guild: 'GU',
  spec: 'SC',
  perk: 'PK',
  anointment: 'AN',
  ascension: 'AS',
};

const CLASS_SLUG_BY_LOWER = new Map<string, string>(
  Object.entries(CLASS_SLUG).map(([name, slug]) => [name.toLowerCase(), slug]),
);

function classSlugFor(value: string | null | undefined): string | null {
  if (!value) return null;
  return CLASS_SLUG_BY_LOWER.get(value.trim().toLowerCase()) ?? null;
}

function visualForTask(
  task: AcquisitionTask,
  data: AppData,
  index: DataIndexes,
): AcquisitionTaskVisual {
  const base = {
    image: null as string | null,
    glyph: TYPE_GLYPHS[task.type] ?? '?',
    classSlug: null as string | null,
    iconKind: task.type as string,
    codexUrl: acquisitionCodexUrl(task.entityId),
  };
  const entityId = task.entityId;
  if (!entityId) return base;
  if (task.type === 'creature') {
    const creature = index.creatureById.get(entityId);
    if (creature) {
      return {
        ...base,
        image: creature.sprite || null,
        classSlug: classSlugFor(creature.klass),
        iconKind: 'sprite',
      };
    }
    return base;
  }
  if (task.type === 'trait') {
    const trait = index.traitById.get(entityId);
    const material = trait?.materialId ? resolveGameIcon('material', trait.materialId) : null;
    return {
      ...base,
      image: material,
      classSlug: classSlugFor(trait?.class),
      iconKind: material ? 'material' : 'trait',
    };
  }
  if (task.type === 'spell') {
    const spell = index.spellById.get(entityId);
    return { ...base, classSlug: classSlugFor(spell?.klass), iconKind: 'spell' };
  }
  if (task.type === 'gem-prop') {
    const prop = index.gemPropById.get(entityId);
    const emblem = prop ? resolveGameIcon('emblem', prop.god) : null;
    return { ...base, image: emblem, iconKind: emblem ? 'emblem' : 'gem-prop' };
  }
  if (task.type === 'relic') {
    const relic = resolveGameIcon('relic', entityId);
    return { ...base, image: relic, iconKind: relic ? 'relic' : 'relic-glyph' };
  }
  if (task.type === 'guild') {
    const guild = (data.reference?.guilds ?? []).find((item) => `guild:${item.id}` === entityId);
    const resource = guild ? resolveGameIcon('resource', guild.currency) : null;
    return { ...base, image: resource, iconKind: resource ? 'resource' : 'guild' };
  }
  if (task.type === 'spec') {
    const spec = resolveGameIcon('spec', entityId);
    return { ...base, image: spec, iconKind: spec ? 'spec' : 'spec-glyph' };
  }
  if (task.type === 'perk' || task.type === 'anointment' || task.type === 'ascension') {
    const perk = index.perkById.get(entityId);
    const specId = perk?.specId ?? (task.type === 'ascension' ? entityId : null);
    const spec = specId ? resolveGameIcon('spec', specId) : null;
    return { ...base, image: spec, iconKind: spec ? 'spec' : task.type };
  }
  return base;
}

/** Resolve an honest tile (real sprite/icon from the manifests, else monogram glyph + class rail). */
export function acquisitionTaskVisual(
  task: AcquisitionTask,
  data: AppData,
  index: DataIndexes,
): AcquisitionTaskVisual {
  return visualForTask(task, data, index);
}

/* --------------------------------------------------------------------------
   Copy / shopping text formatters
   -------------------------------------------------------------------------- */

function nf(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString('en-US');
}

function buildPrefix(buildName: string | undefined, fallback: string): string {
  const name = (buildName ?? '').trim();
  return name || fallback;
}

export interface AcquisitionCopyOptions {
  buildName?: string;
  data?: AppData;
  snapshot?: string;
}

/**
 * Full-build shopping list plaintext (same shopping aggregation as the Playbook).
 * Full build quantities are NOT tick-adjusted; the header says so explicitly.
 */
export function formatAcquisitionShoppingText(
  guide: Pick<BuildGuide, 'shopping' | 'totals'>,
  buildName?: string,
): string {
  const lines: string[] = [];
  const totalLines = guide.shopping.reduce((sum, group) => sum + group.items.length, 0);
  const name = buildName?.trim();
  lines.push(`${name ? `${name} — ` : ''}Shopping list (${totalLines} lines · full build)`);
  if (totalLines === 0) {
    lines.push('', 'No shopping items for this build.');
    return lines.join('\n');
  }
  const t = guide.totals;
  lines.push(
    '',
    `Budget: ${nf(t.brimstone)} Brimstone · ${nf(t.piety)} Piety · ${nf(t.perkPoints)} perk points · ${t.cards} cards · ${t.creatures} creatures (${t.creatureCopies} copies) · ${t.relics} relics · ${t.anointments} anointments · ${t.guildTargets} guild target${t.guildTargets === 1 ? '' : 's'}`,
  );
  for (const group of guide.shopping) {
    lines.push('', `[${group.category}]`);
    for (const item of group.items) {
      const cost = item.cost ? ` — ${item.cost}` : '';
      lines.push(`- ${item.name} ${item.qty} — ${item.where}${cost}`);
    }
  }
  return lines.join('\n');
}

/** Remaining tasks grouped by source-first farm route, for clipboard hand-off. */
export function formatAcquisitionByRouteText(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
  options: AcquisitionCopyOptions = {},
): string {
  const doneSet = new Set(Array.isArray(done) ? done : []);
  const missingCount = tasks.reduce((sum, task) => sum + (doneSet.has(task.id) ? 0 : 1), 0);
  const lines = [
    `${buildPrefix(options.buildName, 'Acquisition')} — Acquisition by farm route (${missingCount} left)`,
  ];
  if (missingCount === 0) {
    lines.push('', 'All caught up — no remaining items.');
    return lines.join('\n');
  }
  const phaseMeta = new Map(GUIDE_PHASES.map((phase) => [phase.id, phase]));
  const routes = buildAcquisitionRoutes(tasks, done, options.data);
  for (const route of routes) {
    const missing = route.tasks.filter((task) => !doneSet.has(task.id));
    if (missing.length === 0) continue;
    lines.push('', `${route.label} (${missing.length}) — ${route.sub}`);
    for (const task of missing) {
      const band = phaseMeta.get(task.phase)?.band ?? task.phase;
      lines.push(`- ${task.title}${task.qty ? ` ${task.qty}` : ''} · ${band} · ${acquisitionDisplaySourceLabel(claimsSourceLabel(task.claims))}`);
    }
  }
  return lines.join('\n');
}

/** Unknown-source tasks (0 claims) with honest missing/tracked split for enrichment. */
export function formatAcquisitionUnknownText(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
  options: AcquisitionCopyOptions = {},
): string {
  const doneSet = new Set(Array.isArray(done) ? done : []);
  const unknown = tasks.filter((task) => isAcquisitionUnknownSourceTask(task));
  const missing = unknown.filter((task) => !doneSet.has(task.id));
  const tracked = unknown.filter((task) => doneSet.has(task.id));
  const phaseMeta = new Map(GUIDE_PHASES.map((phase) => [phase.id, phase]));
  const snapshot = options.snapshot?.trim();
  const lines = [
    `${buildPrefix(options.buildName, 'Acquisition')} — ${ACQUISITION_NO_SOURCE_LABEL} (${missing.length} missing, ${unknown.length} total${snapshot ? ` · snapshot ${snapshot}` : ''})`,
    '',
    'No sources recorded — track manually; candidate for source enrichment:',
  ];
  for (const task of missing) {
    const meta = phaseMeta.get(task.phase);
    const band = meta?.band ?? task.phase;
    const title = meta?.title ?? task.phase;
    lines.push(`- ${task.title}${task.qty ? ` ${task.qty}` : ''} · ${band} · ${title} · 0 claims`);
  }
  if (missing.length === 0) lines.push('- None — every no-source item is ticked.');
  if (tracked.length > 0) {
    lines.push('', 'Tracked manually (ticked, 0 claims):');
    for (const task of tracked) {
      const band = phaseMeta.get(task.phase)?.band ?? task.phase;
      lines.push(`- ${task.title}${task.qty ? ` ${task.qty}` : ''} · ${band}`);
    }
  }
  return lines.join('\n');
}

/* --------------------------------------------------------------------------
   Within-phase sorting (display only; route order remains canonical)
   -------------------------------------------------------------------------- */

export type AcquisitionSort = 'route' | 'gate' | 'source';

export const ACQUISITION_SORT_OPTIONS: readonly { id: AcquisitionSort; label: string }[] = [
  { id: 'route', label: 'Route order' },
  { id: 'gate', label: 'Gate' },
  { id: 'source', label: 'Source confidence' },
];

const SOURCE_SORT_RANK: Record<SourceLabel, number> = {
  'Game + Wiki': 0,
  Game: 1,
  Wiki: 2,
  Unknown: 3,
};

/** Sort a phase/group list for display: route order (default), gate text or source label. */
export function sortAcquisitionTasks<T extends AcquisitionTask>(
  tasks: readonly T[],
  sort: AcquisitionSort,
): T[] {
  if (sort === 'route') return [...tasks];
  return [...tasks].sort((a, b) => {
    if (sort === 'gate') {
      const aGate = (a.gate ?? '').trim();
      const bGate = (b.gate ?? '').trim();
      if (aGate !== bGate) {
        if (!aGate) return 1;
        if (!bGate) return -1;
        const byGate = aGate.localeCompare(bGate, undefined, { numeric: true, sensitivity: 'base' });
        if (byGate !== 0) return byGate;
      }
    } else {
      const bySource = SOURCE_SORT_RANK[acquisitionTaskSource(a).label]
        - SOURCE_SORT_RANK[acquisitionTaskSource(b).label];
      if (bySource !== 0) return bySource;
    }
    return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });
}

/** Phase ids valid for prefs (all seven route phases). */
export function isAcquisitionPhaseId(value: unknown): value is GuidePhaseId {
  return typeof value === 'string' && GUIDE_PHASES.some((phase) => phase.id === value);
}
