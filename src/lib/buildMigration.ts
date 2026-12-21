import type { AtlasGuideStageId, Build } from './types';
import { isAtlasGuideStageId } from './atlasGuides';

const MAX_SHARED_ORIGIN_LENGTH = 200;
const MAX_GUIDE_ORIGIN_LENGTH = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Normalize a shared-build origin reference. Only non-empty, whitespace-free strings of a
 * reasonable length are accepted; anything else (legacy/malformed values) becomes undefined.
 */
export function normalizeOriginSharedId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_SHARED_ORIGIN_LENGTH) return undefined;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
  return trimmed;
}

/** Normalize an Atlas guide origin reference (e.g. "atlas:hell-knight"); invalid values become undefined. */
export function normalizeOriginGuideId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_GUIDE_ORIGIN_LENGTH) return undefined;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return undefined;
  return trimmed;
}

/** Keep only a valid Atlas guide stage id ("early"|"mid"|"late"|"gate"|"endgame"). */
export function normalizeOriginStageId(value: unknown): AtlasGuideStageId | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return isAtlasGuideStageId(trimmed) ? trimmed : undefined;
}

/* --------------------------------------------------------------------------
   Legacy generated community note patterns (pipeline/build_community_library.py)
   -------------------------------------------------------------------------- */

const CAPPED_RE_SRC = String.raw`This\s+older\s+planner\s+link\s+lists\s+more\s+Anointments\s+than\s+the\s+2\.0\s+base\s+cap\s+of\s+5;\s+only\s+the\s+first\s+five\s+are\s+kept\s+[—–-]\s+swap\s+them\s+in\s+the\s+workbench\.`;

const COMMUNITY_RE_SRC = String.raw`Community\s+build\s+by\s+[^\n]*?\([^()\n]*\)\.`;

const STAGE_LABEL_RE_SRCS = [
  String.raw`Story\s*·\s*RD\s*1[–-]64`,
  String.raw`Post-story\s*·\s*RD\s*65\+`,
  String.raw`Gate\s+of\s+the\s+Gods\s*·\s*RD\s*240\+`,
  String.raw`Guilds\s*·\s*RD\s*415\+`,
  String.raw`Story\s+era\s+\(inferred\s+from\s+post\)`,
  String.raw`Late\s+game\s+\(inferred\s+from\s+post\)`,
  String.raw`Stage\s+not\s+stated`,
];

const CONFIDENCE_RE_SRCS = [
  String.raw`2\.0\s+era\s*·\s*high\s+confidence`,
  String.raw`2\.0\s+beta\s+era\s*·\s*medium\s+confidence`,
  String.raw`Pre-2\.0\s+era\s*·\s*older\s+link\s*\(still\s+decodes\s+in\s+the\s+2\.0\s+planner\)`,
];

const STAGE_SENTENCE_RE_SRC = [
  `(?:${STAGE_LABEL_RE_SRCS.join('|')})`,
  String.raw`(?:\s*·\s*mentioned\s+RD\s+\d+)?`,
  String.raw`(?:\s*·\s*tested\s+at\s+Realm\s+Depth\s+\d+)?`,
  String.raw`\s*·\s*(?:${CONFIDENCE_RE_SRCS.join('|')})\.`,
].join('');

const SOURCE_SENTENCE_RE_SRC = [
  String.raw`Source:\s+the\s+Siralim\s+Planner\s+link\s+encodes\s+the\s+specialization,\s+creatures\s+\+\s+fusions\s+\+\s+traits,\s+Nether\s+traits,\s+Anointments\s+and\s+Relics\s+only\.`,
  String.raw`Artifact\s+types\/tiers\/materials,\s+Spell\s+Gems,\s+cards,\s+scrolls\s+and\s+specialization\s+perks\s+are\s+not\s+in\s+the\s+link\s*[—–-]\s*fill\s+them\s+in\s+the\s+workbench\s+and\s+read\s+the\s+author's\s+guide\s+for\s+those\s+details\.`,
].join('\\s+');

const MANDATORY_RE_SRC = `Mandatory:\\s*[\\s\\S]*?(?=\\s*(?:${SOURCE_SENTENCE_RE_SRC}))`;

const PLANNER_LINK_RE_SRC = String.raw`Planner\s+link:\s*https?:\/\/\S+`;

const GENERATED_BLOCK_RE_SRC = [
  `(?:${CAPPED_RE_SRC}\\s+)?`,
  `${COMMUNITY_RE_SRC}\\s+`,
  `${STAGE_SENTENCE_RE_SRC}\\s+`,
  `(?:${MANDATORY_RE_SRC}\\s+)?`,
  `${SOURCE_SENTENCE_RE_SRC}\\s+`,
  PLANNER_LINK_RE_SRC,
].join('');

function removeMatches(text: string, source: string): { text: string; changed: boolean } {
  const re = new RegExp(source, 'gi');
  const spans: { start: number; end: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    spans.push({ start: match.index, end: match.index + match[0].length });
    if (match[0].length === 0) re.lastIndex += 1;
  }
  if (spans.length === 0) return { text, changed: false };
  let out = '';
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) out += text.slice(cursor, span.start);
    out += '\n\n';
    cursor = span.end;
  }
  out += text.slice(cursor);
  return { text: out, changed: true };
}

function normalizeNoteText(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.trim());
  const out: string[] = [];
  for (const line of lines) {
    if (!line) {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('');
    } else {
      out.push(line);
    }
  }
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}

/**
 * Remove the generated "Community build by ..." boilerplate written by the retired community
 * library builder, while keeping any notes the user added. Blank lines are normalized.
 * When `aggressive` is set (legacy origin fields were present), individual generated fragments
 * are also stripped even if the complete block was edited.
 */
export function stripLegacyCommunityNotes(notes: unknown, options: { aggressive?: boolean } = {}): string {
  if (typeof notes !== 'string' || !notes) return '';
  let text = notes.replace(/\r\n?/g, '\n');
  const block = removeMatches(text, GENERATED_BLOCK_RE_SRC);
  let touched = block.changed;
  if (block.changed) text = block.text;

  if (touched || options.aggressive) {
    const fragments = [
      CAPPED_RE_SRC,
      COMMUNITY_RE_SRC,
      STAGE_SENTENCE_RE_SRC,
      MANDATORY_RE_SRC,
      SOURCE_SENTENCE_RE_SRC,
      PLANNER_LINK_RE_SRC,
    ];
    for (const source of fragments) {
      const res = removeMatches(text, source);
      if (res.changed) {
        text = res.text;
        touched = true;
      }
    }
  }
  return normalizeNoteText(text);
}

/**
 * Sanitize a legacy build object without mutating it:
 *   - drop `originCommunityId` / `originPresetId` (never throws on malformed values)
 *   - keep only a valid `originSharedId`
 *   - strip the retired community generated note while preserving user notes
 *   - keep the `isSample` flag only when explicitly true (callers drop samples)
 */
export function migrateLegacyBuild(raw: unknown): Build | null {
  if (!isRecord(raw)) return null;
  const hadLegacyOrigin = 'originCommunityId' in raw || 'originPresetId' in raw;
  const rest: Record<string, unknown> = { ...raw };
  delete rest.originCommunityId;
  delete rest.originPresetId;

  const originSharedId = normalizeOriginSharedId(raw.originSharedId);
  delete rest.originSharedId;
  if (originSharedId) rest.originSharedId = originSharedId;

  const originGuideId = normalizeOriginGuideId(raw.originGuideId);
  const originStageId = normalizeOriginStageId(raw.originStageId);
  delete rest.originGuideId;
  delete rest.originStageId;
  if (originGuideId) {
    rest.originGuideId = originGuideId;
    if (originStageId) rest.originStageId = originStageId;
  }

  if (raw.isSample === true) rest.isSample = true;
  else delete rest.isSample;

  rest.notes = stripLegacyCommunityNotes(
    typeof raw.notes === 'string' ? raw.notes : '',
    { aggressive: hadLegacyOrigin },
  );
  return rest as unknown as Build;
}

/** Migrate a persisted `siralim-atlas.builds.v1` array, dropping legacy samples and garbage items. */
export function migrateStoredBuilds(raw: unknown): Build[] {
  if (!Array.isArray(raw)) return [];
  const out: Build[] = [];
  for (const item of raw) {
    if (!isRecord(item) || item.isSample === true) continue;
    const migrated = migrateLegacyBuild(item);
    if (!migrated) continue;
    if (typeof migrated.id !== 'string' || !migrated.id.trim()) continue;
    if (!Array.isArray(migrated.party)) continue;
    out.push(migrated);
  }
  return out;
}
