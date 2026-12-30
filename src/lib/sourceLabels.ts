/**
 * Visible source vocabulary shared by SourceCard and the Data ledger.
 *
 * Siralim Atlas presents evidence as Game, Wiki, Game + Wiki or Unknown.
 * Confidence values from the data pipeline (verified / official / community /
 * derived / proxy / template) are mapped to neutral wording here so raw
 * pipeline terms never leak into visible UI.
 */

import type { SourceClaim } from './types';

export type SourceLabel = 'Game' | 'Wiki' | 'Game + Wiki' | 'Unknown';
export type SourceTone = 'game' | 'wiki' | 'both' | 'unknown';
export type EvidenceKind = SourceTone;

export interface CoverageBySourceLike {
  gameOnly?: number | null;
  wikiOnly?: number | null;
  gameAndWiki?: number | null;
  unknownOnly?: number | null;
}

export interface CoverageLike {
  total?: number | null;
  sourced?: number | null;
  unknownOnly?: number | null;
  bySource?: CoverageBySourceLike | null;
  withStats?: number | null;
  readiness?: Record<string, number | null | undefined> | null;
}

export interface CoveragePartition {
  total: number;
  sourced: number;
  unknownOnly: number;
  gameOnly: number;
  wikiOnly: number;
  gameAndWiki: number;
  /** Records in `total` not accounted for by any bySource bucket (legacy/incomplete data). */
  unclassified: number;
  hasBreakdown: boolean;
  sourcedPct: number;
  unknownPct: number;
  pct: {
    gameOnly: number;
    wikiOnly: number;
    gameAndWiki: number;
    unknownOnly: number;
  };
}

export interface SourceRegistryLike {
  id?: unknown;
  label?: unknown;
  kind?: unknown;
  url?: unknown;
}

export interface FormattedSourceEntry {
  id: string;
  label: string;
  kindLabel: 'Game files' | 'Wiki' | 'Game + Wiki' | 'Source';
  tone: SourceTone;
  url?: string;
}

function extractEvidenceText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(extractEvidenceText).filter(Boolean).join(' ');
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const explicit = record.evidence ?? record.source;
    if (typeof explicit === 'string' && explicit.trim()) {
      // An explicit "none" wins over a stale confidence alias.
      if (explicit.trim().toLowerCase() === 'none') return 'none';
      return explicit;
    }
    if (Array.isArray(explicit) && explicit.length) return extractEvidenceText(explicit);
    const confidence = record.confidence;
    if (typeof confidence === 'string') return confidence;
  }
  return '';
}

/**
 * Normalize an evidence/source/claim value into the canonical source kind.
 * Handles game-files, game+wiki, game-files+wiki, parser/game/community/wiki
 * aliases and unknown/none values. Never returns a confidence label.
 */
export function evidenceKind(value: unknown): EvidenceKind {
  const raw = extractEvidenceText(value).toLowerCase();
  if (!raw) return 'unknown';
  const tokens = raw.split(/[^a-z0-9]+/).filter(Boolean);
  let game = false;
  let wiki = false;
  for (const token of tokens) {
    if (token === 'game' || token === 'games' || token === 'gamefiles' || token === 'gamefile' || token === 'parser' || token === 'verified') {
      game = true;
    } else if (token === 'wiki' || token === 'community' || token === 'wikigg') {
      wiki = true;
    }
  }
  if (game && wiki) return 'both';
  if (game) return 'game';
  if (wiki) return 'wiki';
  return 'unknown';
}

/** One collected source group rendered inside tooltips, peeks and picker previews. */
export interface SourceEntry {
  key: string;
  /** Short label for where this piece sits, e.g. "Innate trait", "Gem 2 · property 1". */
  role: string;
  title: string;
  subtitle?: string;
  claims: SourceClaim[];
}

/** Visible source label (Game / Wiki / Game + Wiki / Unknown) summarized from claims. */
export function claimsSourceLabel(claims: SourceClaim[] | null | undefined): SourceLabel {
  let game = false;
  let wiki = false;
  for (const claim of claims ?? []) {
    const input = claim.evidence && claim.evidence !== 'none' ? claim.evidence : claim.confidence;
    const kind = evidenceKind(input);
    if (kind === 'game') game = true;
    else if (kind === 'wiki') wiki = true;
    else if (kind === 'both') {
      game = true;
      wiki = true;
    }
  }
  if (game && wiki) return 'Game + Wiki';
  if (game) return 'Game';
  if (wiki) return 'Wiki';
  return 'Unknown';
}

/** Visible source label: Game, Wiki, Game + Wiki or Unknown. */
export function sourceLabel(value: unknown): SourceLabel {
  switch (evidenceKind(value)) {
    case 'game': return 'Game';
    case 'wiki': return 'Wiki';
    case 'both': return 'Game + Wiki';
    default: return 'Unknown';
  }
}

/** CSS/UI tone for a source; matches the visible source label family. */
export function sourceTone(value: unknown): SourceTone {
  return evidenceKind(value);
}

/**
 * Neutral visible confidence note (or null when there is nothing useful to
 * add). Never returns "Verified" or "Official" or any patch-notes wording.
 */
export function confidenceLabel(confidence: unknown, evidence?: unknown): string | null {
  const raw = typeof confidence === 'string' ? confidence.trim().toLowerCase() : '';
  if (!raw) return null;
  const kind = evidence === undefined ? 'unknown' : evidenceKind(evidence);
  switch (raw) {
    case 'verified':
      if (kind === 'wiki') return 'Wiki';
      if (kind === 'both') return 'Game + Wiki';
      return 'Game files';
    case 'community':
      return 'Wiki';
    case 'derived':
      return 'Derived';
    case 'proxy':
      return 'Proxy estimate';
    case 'template':
      return 'Wiki template';
    case 'official':
    case 'unknown':
    case 'none':
      return null;
    default: {
      const clean = raw.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!clean || /verified|official|patch|thylacinestudios/i.test(clean)) return null;
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    }
  }
}

function count(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function percent(part: number, total: number): number {
  if (!total) return 0;
  return Math.round((part / total) * 1000) / 10;
}

/**
 * Normalize a coverage entry into a four-way source partition plus honest
 * percentages. Entries without `bySource` (legacy snapshots) leave the source
 * buckets at zero and expose the remainder as `unclassified` rather than
 * guessing which source covered them.
 */
export function coveragePartition(coverage: CoverageLike | null | undefined): CoveragePartition {
  const c = coverage ?? {};
  const total = count(c.total);
  const hasBreakdown = !!c.bySource && typeof c.bySource === 'object';
  const bySource = hasBreakdown ? c.bySource! : undefined;
  const gameOnly = hasBreakdown ? count(bySource?.gameOnly) : 0;
  const wikiOnly = hasBreakdown ? count(bySource?.wikiOnly) : 0;
  const gameAndWiki = hasBreakdown ? count(bySource?.gameAndWiki) : 0;
  const unknownOnly = hasBreakdown && bySource?.unknownOnly != null
    ? count(bySource.unknownOnly)
    : count(c.unknownOnly);
  const sourced = c.sourced != null
    ? count(c.sourced)
    : hasBreakdown
      ? gameOnly + wikiOnly + gameAndWiki
      : Math.max(0, total - unknownOnly);
  const accounted = gameOnly + wikiOnly + gameAndWiki + unknownOnly;
  const unclassified = Math.max(0, total - accounted);
  return {
    total,
    sourced,
    unknownOnly,
    gameOnly,
    wikiOnly,
    gameAndWiki,
    unclassified,
    hasBreakdown,
    sourcedPct: percent(sourced, total),
    unknownPct: percent(unknownOnly, total),
    pct: {
      gameOnly: percent(gameOnly, total),
      wikiOnly: percent(wikiOnly, total),
      gameAndWiki: percent(gameAndWiki, total),
      unknownOnly: percent(unknownOnly, total),
    },
  };
}

const BANNED_SOURCE_WORDING = /(?:^|[^a-z])(?:patch[-_ ]?(?:notes?|2\.0)|patch|official|thylacinestudios)(?:[^a-z]|$)/i;

function matchCase(original: string, replacement: string): string {
  if (original === original.toUpperCase() && original.length > 1) return replacement.toUpperCase();
  if (original[0] === original[0]?.toUpperCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Rewrite pipeline wording that would otherwise leak deprecated confidence or
 * patch-notes terms into visible copy. Keeps the sentence and meaning intact.
 */
export function neutralizeWording(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .replace(/\bno verified source yet\b/gi, 'No documented source yet')
    .replace(/\bverified\b/gi, (m) => matchCase(m, 'confirmed'))
    .replace(/\bverify\b/gi, (m) => matchCase(m, 'check'))
    .replace(/\bofficial\b/gi, (m) => matchCase(m, 'published'))
    .replace(/\bpatch[-_ ]?notes?\b/gi, (m) => matchCase(m, 'update notes'))
    .replace(/\bpatch[-_ ]?2\.0\b/gi, '2.0')
    .replace(/\bpatch\b/gi, (m) => matchCase(m, 'update'));
}

function safeRegistryUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const raw = url.trim();
  if (!raw) return undefined;
  if (BANNED_SOURCE_WORDING.test(raw) || /patch[-_ ]?2\.0/i.test(raw) || /thylacinestudios/i.test(raw)) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

/** Return a safe http(s) evidence URL, dropping legacy patch-notes links. */
export function safeSourceUrl(url: unknown): string | undefined {
  return safeRegistryUrl(url);
}

/**
 * Format the source registry for display: keep Game/Wiki entries, drop any
 * patch-notes/Official legacy entries, and map kinds to neutral visible labels.
 */
export function formatSourceRegistry(entries: unknown): FormattedSourceEntry[] {
  if (!Array.isArray(entries)) return [];
  const seen = new Set<string>();
  const out: FormattedSourceEntry[] = [];
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue;
    const e = item as SourceRegistryLike;
    const id = typeof e.id === 'string' ? e.id.trim() : '';
    const label = typeof e.label === 'string' ? e.label.trim() : '';
    const kind = typeof e.kind === 'string' ? e.kind.trim() : '';
    const rawUrl = typeof e.url === 'string' ? e.url.trim() : '';
    const probe = `${id} ${label} ${kind} ${rawUrl}`.toLowerCase();
    if (!id && !label) continue;
    if (BANNED_SOURCE_WORDING.test(probe) || /patch[-_ ]?2\.0|thylacinestudios/i.test(probe)) continue;
    if (seen.has(id || label)) continue;
    seen.add(id || label);
    const idLower = id.toLowerCase();
    const kindLower = kind.toLowerCase();
    let tone: SourceTone = 'unknown';
    if (kindLower === 'both' || kindLower === 'game+wiki' || kindLower === 'game-files+wiki') {
      tone = 'both';
    } else if (kindLower === 'verified' || kindLower === 'game' || kindLower === 'game-files' || kindLower === 'gamefiles' || kindLower === 'parser' || idLower === 'game-files' || idLower.startsWith('game-files')) {
      tone = 'game';
    } else if (kindLower === 'wiki' || kindLower === 'community' || idLower === 'wiki' || idLower.startsWith('wiki')) {
      tone = 'wiki';
    }
    const kindLabel: FormattedSourceEntry['kindLabel'] =
      tone === 'game' ? 'Game files'
        : tone === 'wiki' ? 'Wiki'
          : tone === 'both' ? 'Game + Wiki'
            : 'Source';
    const url = safeRegistryUrl(e.url);
    const cleanLabel = neutralizeWording(label || id);
    out.push({
      id: id || cleanLabel,
      label: cleanLabel || 'Source',
      kindLabel,
      tone,
      ...(url ? { url } : {}),
    });
  }
  return out;
}
