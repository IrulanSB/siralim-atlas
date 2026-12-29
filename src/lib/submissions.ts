import { makeEmptyArtifact, makeEmptyNether, validateBuild } from './build';
import { decodeBuild } from './codec';
import { normalizeManualGemSlotBonus } from './gems';
import {
  canonicalItemNoteKey, canonicalItemNotesForPublish, collectBuildNoteTexts, ITEM_NOTES_MAX_ENTRIES,
  ITEM_NOTE_MAX, sanitizeItemNotes, slotNoteKey,
} from './itemNotes';
import { collectMacroTexts, macroShapeErrors, sanitizeMacros } from './macros';
import { acquisitionDoneShapeErrors, sanitizeAcquisitionDone } from './acquisition';
import { idbDelete, idbEntries, idbSet, type IdbKvBackend } from './idbStore';
import { IDB_RECEIPT_SNAPSHOT_PREFIX, receiptSnapshotIdbKey } from './storageKeys';
import type {
  AppData, Build, DataIndexes, GemPlan, PartySlot, RelicPlan, SharedBuildEvidence, SharedBuildReactions,
  SharedBuildRevision, ValidationIssue,
} from './types';
export type { SharedBuildEvidence, SharedBuildReactions, SharedBuildRevision } from './types';

// ---------------------------------------------------------------------------
// Public constants (mirrored by pipeline/approve_submission.py)
// ---------------------------------------------------------------------------
export const ATLAS_REPO = 'IrulanSB/siralim-atlas';
export const PLANNER_URL_HOST = 'berated-bert.github.io';
export const PLANNER_URL_PATH = '/siralim-planner';
export const FORBIDDEN_PROVIDER_RE = /rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium/i;
export const SUBMISSION_FORMAT = 'siralim-atlas-submission';
export const SUBMISSION_FORMAT_VERSION = 2;
export const RECEIPTS_STORAGE_KEY = 'siralim-atlas.submissions.v1';
export const SUBMIT_DRAFT_STORAGE_KEY = 'siralim-atlas.submit-draft.v1';
/** Per-build submission drafts keyed by saved build id. */
export const SUBMIT_DRAFTS_STORAGE_KEY = 'siralim-atlas.submit-drafts.v2';
export const MAX_RECEIPTS = 100;
/** Receipts keep a local detail snapshot only for the newest N entries (storage-quota safe). */
export const MAX_RECEIPT_SNAPSHOTS = 12;

export const SUBMISSION_LIMITS = {
  titleMin: 3,
  titleMax: 70,
  creditMin: 2,
  creditMax: 60,
  summaryMin: 20,
  summaryMax: 160,
  strategyMin: 80,
  strategyMax: 4000,
  turnOrderMin: 1,
  turnOrderMax: 1200,
  macrosMin: 1,
  macrosMax: 1200,
  statPrioritiesMin: 1,
  statPrioritiesMax: 800,
  matchupsMin: 1,
  matchupsMax: 800,
  weaknessMin: 1,
  weaknessMax: 600,
  whenToUseMin: 1,
  whenToUseMax: 500,
  gateMin: 1,
  gateMax: 800,
  mandatoryMin: 1,
  mandatoryMax: 800,
  anointNotesMin: 1,
  anointNotesMax: 800,
  relicNotesMin: 1,
  relicNotesMax: 800,
  changelogMin: 1,
  changelogMax: 400,
  contentWarningsMax: 10,
  contentWarningMaxLen: 200,
  commentaryTotalMax: 12000,
  minCreatures: 1,
  maxCreatures: 6,
  rdMin: 1,
  rdMax: 600,
  tagsMax: 4,
  urlMax: 500,
  buildIdMax: 80,
  buildNameMax: 120,
  notesMax: 2000,
  slotNotesMax: 500,
  idMax: 120,
  maxGems: 16,
  maxRelics: 24,
  maxAnointments: 25,
  maxPerkRanks: 300,
  maxCardTargets: 200,
  maxGuildTargets: 16,
  packetMaxBytes: 131072,
} as const;

export type SubmissionStage = 'story' | 'post-story' | 'gotg' | 'guilds';

export interface SubmissionStageOption {
  id: SubmissionStage;
  label: string;
  band: string;
  hint: string;
}

export const SUBMISSION_STAGES: SubmissionStageOption[] = [
  { id: 'story', label: 'Story', band: 'RD 1–64', hint: 'Story-era build (tested around RD 60 or earlier)' },
  { id: 'post-story', label: 'Post-story', band: 'RD 65+', hint: 'Post-story build (tested around RD 90)' },
  { id: 'gotg', label: 'Gate of the Gods', band: 'RD 240+', hint: 'Gate of the Gods era build (tested around RD 245–340)' },
  { id: 'guilds', label: 'Guilds', band: 'RD 415+', hint: 'Guilds / endgame build (tested around RD 415–540)' },
];

export type SubmissionCommentaryKey =
  | 'turnOrder'
  | 'macros'
  | 'statPriorities'
  | 'matchups'
  | 'weakness'
  | 'whenToUse'
  | 'gate'
  | 'mandatory'
  | 'anointNotes'
  | 'relicNotes'
  | 'changelog';

export interface SubmissionCommentaryFieldDef {
  key: SubmissionCommentaryKey;
  label: string;
  min: number;
  max: number;
  placeholder: string;
}

export const COMMENTARY_FIELD_LABELS = {
  strategy: 'Strategy & game plan',
  turnOrder: 'Turn order',
  macros: 'Macros',
  statPriorities: 'Stat priorities',
  matchups: 'Matchups',
  weakness: 'Weakness',
  whenToUse: 'When to use',
  gate: 'Gate / requirements',
  mandatory: 'Mandatory pieces',
  anointNotes: 'Anointment notes',
  relicNotes: 'Relic notes',
  changelog: 'Changelog',
  contentWarnings: 'Content warnings',
} as const;

export const SUBMISSION_COMMENTARY_FIELDS: SubmissionCommentaryFieldDef[] = [
  { key: 'turnOrder', label: COMMENTARY_FIELD_LABELS.turnOrder, min: SUBMISSION_LIMITS.turnOrderMin, max: SUBMISSION_LIMITS.turnOrderMax, placeholder: 'e.g. Turn 1: buff the healer → Turn 2: shield → then grind bosses' },
  { key: 'macros', label: COMMENTARY_FIELD_LABELS.macros, min: SUBMISSION_LIMITS.macrosMin, max: SUBMISSION_LIMITS.macrosMax, placeholder: 'Key gameplay macros or repeatable actions and when to use them.' },
  { key: 'statPriorities', label: COMMENTARY_FIELD_LABELS.statPriorities, min: SUBMISSION_LIMITS.statPrioritiesMin, max: SUBMISSION_LIMITS.statPrioritiesMax, placeholder: 'Which stats to prioritize on artifacts, gems, and relics.' },
  { key: 'matchups', label: COMMENTARY_FIELD_LABELS.matchups, min: SUBMISSION_LIMITS.matchupsMin, max: SUBMISSION_LIMITS.matchupsMax, placeholder: 'Realms, bosses, or enemy types this party handles well or struggles against.' },
  { key: 'weakness', label: COMMENTARY_FIELD_LABELS.weakness, min: SUBMISSION_LIMITS.weaknessMin, max: SUBMISSION_LIMITS.weaknessMax, placeholder: 'Known weaknesses, counters, or caveats.' },
  { key: 'whenToUse', label: COMMENTARY_FIELD_LABELS.whenToUse, min: SUBMISSION_LIMITS.whenToUseMin, max: SUBMISSION_LIMITS.whenToUseMax, placeholder: 'When to pick this build (era, realm depth, playstyle).' },
  { key: 'gate', label: COMMENTARY_FIELD_LABELS.gate, min: SUBMISSION_LIMITS.gateMin, max: SUBMISSION_LIMITS.gateMax, placeholder: 'Unlock gates, progression requirements, or prerequisite pieces.' },
  { key: 'mandatory', label: COMMENTARY_FIELD_LABELS.mandatory, min: SUBMISSION_LIMITS.mandatoryMin, max: SUBMISSION_LIMITS.mandatoryMax, placeholder: 'Must-have traits, relics, perks, or anointments.' },
  { key: 'anointNotes', label: COMMENTARY_FIELD_LABELS.anointNotes, min: SUBMISSION_LIMITS.anointNotesMin, max: SUBMISSION_LIMITS.anointNotesMax, placeholder: 'Anointment choices and order.' },
  { key: 'relicNotes', label: COMMENTARY_FIELD_LABELS.relicNotes, min: SUBMISSION_LIMITS.relicNotesMin, max: SUBMISSION_LIMITS.relicNotesMax, placeholder: 'Relic bearers, ranks, and alternatives.' },
  { key: 'changelog', label: COMMENTARY_FIELD_LABELS.changelog, min: SUBMISSION_LIMITS.changelogMin, max: SUBMISSION_LIMITS.changelogMax, placeholder: 'Revision history for this build.' },
];

export const SUBMISSION_TAGS = [
  'beginner-friendly',
  'budget',
  'no-relics',
  'endgame',
  'boss-killer',
  'speed-farm',
  'auto-battler',
  'tanky',
  'glass-cannon',
  'combo',
  'low-apm',
  'high-apm',
  'realm-push',
  'experimental',
  'thematic',
] as const;

export type SubmissionTag = (typeof SUBMISSION_TAGS)[number];

export const SUBMISSION_TAG_LABELS: Record<SubmissionTag, string> = {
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

// ---------------------------------------------------------------------------
// Packet types
// ---------------------------------------------------------------------------
export interface SubmissionContent {
  title: string;
  credit: string;
  stage: SubmissionStage;
  rd: number | null;
  tags: SubmissionTag[];
  summary: string;
  strategy: string;
  turnOrder?: string;
  macros?: string;
  statPriorities?: string;
  matchups?: string;
  weakness?: string;
  whenToUse?: string;
  gate?: string;
  mandatory?: string;
  anointNotes?: string;
  relicNotes?: string;
  changelog?: string;
  contentWarnings?: string[];
  experimental: boolean;
  plannerUrl?: string;
  sourceUrl?: string;
  build: Build;
}

export interface SubmissionClientChecks {
  preflight: {
    errors: number;
    warnings: number;
    info: number;
    creatures: number;
  };
  dataVersion: string;
}

export interface SubmissionPacket {
  format: typeof SUBMISSION_FORMAT;
  formatVersion: typeof SUBMISSION_FORMAT_VERSION;
  submissionId: string;
  submittedAt: string;
  content: SubmissionContent;
  clientChecks: SubmissionClientChecks;
}

export interface SubmissionDraft {
  build: Build | null;
  title: string;
  credit: string;
  stage: SubmissionStage | '';
  /** Raw input; blank = not stated. Validated as a whole number 1..600. */
  rd: string;
  tags: string[];
  summary: string;
  strategy: string;
  turnOrder: string;
  macros: string;
  statPriorities: string;
  matchups: string;
  weakness: string;
  whenToUse: string;
  gate: string;
  mandatory: string;
  anointNotes: string;
  relicNotes: string;
  changelog: string;
  /** Raw lines; blank lines are ignored and omitted from the packet. */
  contentWarnings: string[];
  /** Draft-only per-slot commentary overlay (six slots; applied to a copy of the build). */
  slotNotes: string[];
  plannerUrl: string;
  sourceUrl: string;
  experimental: boolean;
}

export type SubmissionFieldKey =
  | 'build'
  | 'title'
  | 'credit'
  | 'stage'
  | 'rd'
  | 'tags'
  | 'summary'
  | 'strategy'
  | 'turnOrder'
  | 'macros'
  | 'statPriorities'
  | 'matchups'
  | 'weakness'
  | 'whenToUse'
  | 'gate'
  | 'mandatory'
  | 'anointNotes'
  | 'relicNotes'
  | 'changelog'
  | 'contentWarnings'
  | 'commentary'
  | 'slotNotes'
  | 'plannerUrl'
  | 'sourceUrl'
  | 'size';

export interface SubmissionBlocker {
  field: SubmissionFieldKey;
  message: string;
  id?: string;
  /** Build-side finding shown to the reviewer; never prevents submission. */
  advisory?: boolean;
}

export interface SubmissionValidation {
  /** No blockers at all (form requirements and build findings clear). */
  ok: boolean;
  /** Form requirements met and a canonical build exists; advisory build blockers/warnings do not prevent submitting. */
  submittable: boolean;
  fieldErrors: Partial<Record<SubmissionFieldKey, string>>;
  blockers: SubmissionBlocker[];
  buildIssues: ValidationIssue[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
  creatures: number;
  canonicalBuild: Build | null;
}

export type BuildPacketResult =
  | { ok: true; packet: SubmissionPacket; validation: SubmissionValidation }
  | { ok: false; packet: null; validation: SubmissionValidation };

// ---------------------------------------------------------------------------
// Small shared helpers
// ---------------------------------------------------------------------------
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function charLength(s: string): number {
  return Array.from(s).length;
}

export function isSubmissionStage(v: unknown): v is SubmissionStage {
  return typeof v === 'string' && SUBMISSION_STAGES.some((s) => s.id === v);
}

export function isSubmissionTag(v: unknown): v is SubmissionTag {
  return typeof v === 'string' && (SUBMISSION_TAGS as readonly string[]).includes(v);
}

export function submissionStageOption(stage: string | null | undefined): SubmissionStageOption | null {
  return SUBMISSION_STAGES.find((s) => s.id === stage) ?? null;
}

/** Stage label used in the local public-card preview, e.g. "Story · RD 1–64". */
export function submissionStageLabel(stage: string | null | undefined): string {
  const opt = submissionStageOption(stage);
  return opt ? `${opt.label} · ${opt.band}` : 'Stage not stated';
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const HTML_TAG_RE = /<\s*\/?\s*[a-zA-Z!?][^>]*>/;
const SCRIPT_TEXT_RE = /\b(?:javascript|vbscript)\s*:/i;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const LEGACY_COMMUNITY_RE = /originCommunityId|communityBuilds|build_community_library|data\/community|community:/i;

export function containsEmail(text: string): boolean {
  return EMAIL_RE.test(text);
}

export function containsHtml(text: string): boolean {
  return HTML_TAG_RE.test(text) || SCRIPT_TEXT_RE.test(text);
}

/** Returns a human reason when public text contains contact details, markup or control characters. */
export function publicTextProblem(text: string): string | null {
  if (CONTROL_RE.test(text)) return 'contains unsupported control characters';
  if (containsHtml(text)) return 'contains HTML or script markup; plain text only';
  if (containsEmail(text)) return 'contains an email address; remove personal contact details';
  if (FORBIDDEN_PROVIDER_RE.test(text)) return 'mentions a forbidden provider; remove provider references';
  if (LEGACY_COMMUNITY_RE.test(text)) return 'contains a legacy community reference; remove it';
  return null;
}

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  const isIpv6 = h.includes(':');
  if (!h.includes('.') && !isIpv6) return true;
  if (isIpv6) {
    if (h === '::' || h === '::1' || h === '0:0:0:0:0:0:0:0' || h === '0:0:0:0:0:0:0:1') return true;
    // Unique-local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8), discard/documentation ranges.
    if (/^(?:f[cd]|fe[89ab]|ff)/.test(h)) return true;
    if (h.startsWith('2001:db8:') || h === '2001:db8::' || h.startsWith('100::')) return true;
    if (h.startsWith('::ffff:')) {
      const tail = h.slice('::ffff:'.length);
      if (tail.includes('.')) return isPrivateHost(tail);
      const mapped = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
      if (!mapped) return true;
      const hi = parseInt(mapped[1], 16);
      const lo = parseInt(mapped[2], 16);
      return isPrivateHost(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return false;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const nums = ipv4.slice(1).map(Number);
    if (nums.some((n) => n > 255)) return true;
    const [a, b] = nums;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export interface UrlCheck {
  ok: boolean;
  url?: string;
  error?: string;
}

/**
 * Validates a public https URL for published provenance. Mirrors
 * pipeline/approve_submission.py: https only, public host, no credentials,
 * no forbidden provider references, no script/data schemes.
 */
export function checkPublicUrl(raw: unknown, label = 'URL'): UrlCheck {
  if (typeof raw !== 'string') return { ok: false, error: `${label} must be text.` };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: `${label} is required.` };
  if (trimmed.length > SUBMISSION_LIMITS.urlMax) {
    return { ok: false, error: `${label} is too long (max ${SUBMISSION_LIMITS.urlMax} characters).` };
  }
  const textProblem = publicTextProblem(trimmed);
  if (textProblem) return { ok: false, error: `${label} ${textProblem}.` };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: `${label} must be a full https:// address.` };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: `${label} must use https:// (the Shared builds pipeline requires https).` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: `${label} must not include a username or password.` };
  }
  if (!parsed.hostname || isPrivateHost(parsed.hostname)) {
    return { ok: false, error: `${label} must point to a public website.` };
  }
  if (FORBIDDEN_PROVIDER_RE.test(trimmed)) {
    return { ok: false, error: `${label} references a forbidden provider.` };
  }
  return { ok: true, url: parsed.href };
}

export function isPublicHttpUrl(raw: unknown): boolean {
  return checkPublicUrl(raw).ok;
}

/** Planner provenance URLs must be https://berated-bert.github.io/siralim-planner… links. */
export function checkPlannerUrl(raw: unknown, label = 'Planner link'): UrlCheck {
  const base = checkPublicUrl(raw, label);
  if (!base.ok || !base.url) return base;
  try {
    const parsed = new URL(base.url);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;
    if (host !== PLANNER_URL_HOST || !(path === PLANNER_URL_PATH || path.startsWith(`${PLANNER_URL_PATH}/`))) {
      return { ok: false, error: `${label} must be a https://${PLANNER_URL_HOST}${PLANNER_URL_PATH}/… link.` };
    }
  } catch {
    return { ok: false, error: `${label} must be a full https:// address.` };
  }
  return base;
}

/** Review-thread URLs must be https GitHub issue links in the Atlas repository. */
export function checkIssueUrl(raw: unknown): UrlCheck {
  const base = checkPublicUrl(raw, 'Review thread URL');
  if (!base.ok || !base.url) return base;
  let parsed: URL;
  try {
    parsed = new URL(base.url);
  } catch {
    return { ok: false, error: 'Review thread URL must be a full https:// address.' };
  }
  const help = `https://github.com/${ATLAS_REPO}/issues/…`;
  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    return { ok: false, error: `Review thread URL must be a GitHub issue link (${help}).` };
  }
  const prefix = `/${ATLAS_REPO.toLowerCase()}/issues/`;
  const pathLower = parsed.pathname.toLowerCase();
  if (!pathLower.startsWith(prefix)) {
    return { ok: false, error: `Review thread URL must point to an issue in ${ATLAS_REPO} (${help}).` };
  }
  const issuePart = pathLower.slice(prefix.length).replace(/\/$/, '');
  if (!/^\d+$/.test(issuePart)) {
    return { ok: false, error: `Review thread URL must be a numbered issue in ${ATLAS_REPO} (${help}).` };
  }
  return base;
}

export function normalizeRd(raw: unknown): { value: number | null; error?: string } {
  if (raw == null) return { value: null };
  const text = String(raw).trim();
  if (!text) return { value: null };
  if (!/^\d+$/.test(text)) {
    return { value: null, error: `Tested Realm Depth must be a whole number from ${SUBMISSION_LIMITS.rdMin} to ${SUBMISSION_LIMITS.rdMax}, or left blank.` };
  }
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < SUBMISSION_LIMITS.rdMin || n > SUBMISSION_LIMITS.rdMax) {
    return { value: null, error: `Tested Realm Depth must be a whole number from ${SUBMISSION_LIMITS.rdMin} to ${SUBMISSION_LIMITS.rdMax}, or left blank.` };
  }
  return { value: n };
}

// ---------------------------------------------------------------------------
// Identification, slugging, legacy issue URL validation
// ---------------------------------------------------------------------------
export function makeSubmissionId(nowMs: number = Date.now(), random: () => number = Math.random): string {
  const t = Math.max(0, Math.floor(nowMs)).toString(36);
  const r = Math.floor(Math.abs(random()) * 36 ** 8).toString(36).padStart(8, '0').slice(0, 8);
  return `sub_${t}${r}`;
}

export function isSubmissionId(v: unknown): v is string {
  return typeof v === 'string' && /^sub_[a-z0-9]{6,40}$/.test(v);
}

export function slugifySubmission(text: string, maxLength = 64): string {
  const ascii = (text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  let slug = ascii.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-');
  if (slug.length > maxLength) slug = slug.slice(0, maxLength).replace(/-+$/g, '');
  return slug;
}

/** Mirrors the approval script's default slug source: "<spec> <title>" (or just title when any-spec). */
export function slugHintFor(title: string, specName?: string | null): string {
  const spec = (specName || '').trim();
  const base = slugifySubmission(spec && spec.toLowerCase() !== 'any specialization' ? `${spec} ${title}` : title);
  return base || 'shared-build';
}

export function formatPacketJson(packet: SubmissionPacket): string {
  return JSON.stringify(packet, null, 2);
}

export function packetByteLength(json: string): number {
  try {
    return new TextEncoder().encode(json).length;
  } catch {
    return json.length;
  }
}

// ---------------------------------------------------------------------------
// Build canonicalization (strict allowlist, no private/unknown fields)
// ---------------------------------------------------------------------------
function cleanText(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '';
}

function cleanNullableId(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, SUBMISSION_LIMITS.idMax) : null;
}

function isBlankId(v: unknown): boolean {
  return v == null || (typeof v === 'string' && v.trim() === '');
}

function allBlankSlots(list: unknown): boolean {
  if (list == null) return true;
  if (!Array.isArray(list)) return false;
  return list.every((item) => item == null || (typeof item === 'string' && item.trim() === ''));
}

/**
 * True when a party slot has no creature AND no equipment, notes, nether blueprint,
 * artifact trait, fusion, or gem plan content. Empty slots must be pristine.
 */
export function isPristineEmptySlot(slot: unknown): boolean {
  if (!isRecord(slot)) return false;
  if (!isBlankId(slot.creatureId)) return false;
  if (!isBlankId(slot.fusionId)) return false;
  if (!isBlankId(slot.artifactTraitId)) return false;
  if (!isBlankId(slot.personality)) return false;
  if (slot.gemSlotBonus != null && slot.gemSlotBonus !== 0) return false;
  if (slot.notes != null && (typeof slot.notes !== 'string' || slot.notes.trim() !== '')) return false;

  const art = slot.artifact;
  if (art != null) {
    if (!isRecord(art)) return false;
    if (!isBlankId(art.typeId)) return false;
    if (art.tier != null && art.tier !== 1) return false;
    if (art.extraUpgrade != null && art.extraUpgrade !== false) return false;
    if (!allBlankSlots(art.statSlots)) return false;
    if (!allBlankSlots(art.trickSlots)) return false;
    if (!isBlankId(art.spellSlotId)) return false;
  }

  const nether = slot.nether;
  if (nether != null) {
    if (!isRecord(nether)) return false;
    if (nether.enabled != null && nether.enabled !== false) return false;
    if (nether.rarity != null && nether.rarity !== 0) return false;
    if (!allBlankSlots(nether.traitIds)) return false;
    if (!allBlankSlots(nether.spellIds)) return false;
    if (nether.extraGemSlots != null && nether.extraGemSlots !== 0) return false;
    if (nether.note != null && (typeof nether.note !== 'string' || nether.note.trim() !== '')) return false;
  }

  const gems = slot.gems;
  if (gems != null) {
    if (!Array.isArray(gems)) return false;
    for (const gem of gems) {
      if (!isRecord(gem)) return false;
      if (!isBlankId(gem.spellId)) return false;
      if (gem.tier != null && gem.tier !== 1) return false;
      if (!allBlankSlots(gem.propertyIds)) return false;
    }
  }
  return true;
}

function emptyCanonicalSlot(id: string): PartySlot {
  return {
    id,
    creatureId: null,
    fusionId: null,
    artifact: makeEmptyArtifact(),
    artifactTraitId: null,
    nether: makeEmptyNether(),
    gems: [],
    notes: '',
  };
}

/** Applies draft slot-commentary values onto a copy of the build (never mutates the saved build). */
export function applySlotNotesOverlay(build: Build, slotNotes: readonly string[] | null | undefined): Build {
  if (!Array.isArray(slotNotes)) return build;
  const partyIn = Array.isArray(build.party) ? build.party : [];
  let itemNotes: Record<string, string> | null = null;
  const party: PartySlot[] = Array.from({ length: 6 }, (_, i) => {
    const base = partyIn[i];
    const hasOverlay = i < slotNotes.length && typeof slotNotes[i] === 'string';
    const note = hasOverlay ? slotNotes[i] : (base?.notes ?? '');
    if (hasOverlay && base) {
      if (!itemNotes) itemNotes = { ...(build.itemNotes ?? {}) };
      const key = slotNoteKey('slot', i);
      if (note.trim()) itemNotes[key] = note;
      else delete itemNotes[key];
    }
    if (!base) {
      return { ...emptyCanonicalSlot(`slot_${i + 1}`), notes: note };
    }
    return { ...base, notes: note };
  });
  const next: Build = { ...build, party };
  if (itemNotes) {
    const sorted = sanitizeItemNotes(itemNotes);
    if (Object.keys(sorted).length > 0) next.itemNotes = sorted;
    else delete next.itemNotes;
  }
  return next;
}

function finiteNumber(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}

function cleanNumberRecord(v: unknown, maxEntries: number): Record<string, number> {
  if (!isRecord(v)) return {};
  const out: Record<string, number> = {};
  let count = 0;
  for (const [key, val] of Object.entries(v)) {
    if (count >= maxEntries) break;
    const k = key.trim().slice(0, SUBMISSION_LIMITS.idMax);
    if (!k) continue;
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    out[k] = val;
    count += 1;
  }
  return out;
}

/**
 * Returns a fresh Build containing only the canonical public fields. Unknown keys, private
 * extras and runtime-only flags (isSample) are stripped so they can never enter a packet.
 */
export function canonicalizeBuildForSubmission(build: Build): Build {
  const buildIn: Record<string, unknown> = isRecord(build) ? (build as unknown as Record<string, unknown>) : {};
  const partyIn: unknown[] = Array.isArray(buildIn.party) ? buildIn.party.slice(0, 6) : [];
  const emptyArt = makeEmptyArtifact();
  const emptyNether = makeEmptyNether();
  const party: PartySlot[] = Array.from({ length: 6 }, (_, i) => {
    const s: Record<string, unknown> = isRecord(partyIn[i]) ? (partyIn[i] as Record<string, unknown>) : {};
    const artIn: Record<string, unknown> = isRecord(s.artifact) ? s.artifact : {};
    const netherIn: Record<string, unknown> = isRecord(s.nether) ? s.nether : {};
    const statIn = Array.isArray(artIn.statSlots) ? artIn.statSlots : [];
    const trickIn = Array.isArray(artIn.trickSlots) ? artIn.trickSlots : [];
    const netherTraitsIn = Array.isArray(netherIn.traitIds) ? netherIn.traitIds : [];
    const netherSpellsIn = Array.isArray(netherIn.spellIds) ? netherIn.spellIds : [];
    const gemsIn = Array.isArray(s.gems) ? s.gems.slice(0, SUBMISSION_LIMITS.maxGems) : [];
    const gemSlotBonus = normalizeManualGemSlotBonus(s.gemSlotBonus);
    const personality = cleanNullableId(s.personality);
    const gems: GemPlan[] = gemsIn.map((g) => {
      const gm: Record<string, unknown> = isRecord(g) ? g : {};
      const propsIn = Array.isArray(gm.propertyIds) ? gm.propertyIds : [];
      return {
        spellId: cleanNullableId(gm.spellId),
        tier: finiteNumber(gm.tier, 1),
        propertyIds: [0, 1, 2].map((pi) => cleanNullableId(propsIn[pi])),
      };
    });
    const slot: PartySlot = {
      id: typeof s.id === 'string' && s.id.trim() ? s.id.trim().slice(0, SUBMISSION_LIMITS.idMax) : `slot_${i + 1}`,
      creatureId: cleanNullableId(s.creatureId),
      fusionId: cleanNullableId(s.fusionId),
      artifact: {
        typeId: cleanNullableId(artIn.typeId),
        tier: finiteNumber(artIn.tier, emptyArt.tier),
        extraUpgrade: artIn.extraUpgrade === true,
        statSlots: [0, 1, 2].map((si) => cleanNullableId(statIn[si])),
        trickSlots: [0, 1].map((si) => cleanNullableId(trickIn[si])),
        spellSlotId: cleanNullableId(artIn.spellSlotId),
      },
      artifactTraitId: cleanNullableId(s.artifactTraitId),
      ...(gemSlotBonus !== undefined ? { gemSlotBonus } : {}),
      ...(personality !== null ? { personality } : {}),
      nether: {
        enabled: netherIn.enabled === true,
        rarity: finiteNumber(netherIn.rarity, emptyNether.rarity),
        traitIds: [0, 1, 2].map((si) => cleanNullableId(netherTraitsIn[si])),
        spellIds: [0, 1, 2].map((si) => cleanNullableId(netherSpellsIn[si])),
        extraGemSlots: finiteNumber(netherIn.extraGemSlots, emptyNether.extraGemSlots),
        note: cleanText(netherIn.note, SUBMISSION_LIMITS.slotNotesMax),
      },
      gems,
      notes: cleanText(s.notes, SUBMISSION_LIMITS.slotNotesMax),
    };
    // Pristine empty slots are normalized to one canonical shape. Slots with null
    // creatureId but leftover content are kept intact so validation can reject them.
    if (slot.creatureId === null && isPristineEmptySlot(slot)) {
      return emptyCanonicalSlot(slot.id);
    }
    return slot;
  });

  const relicIn = Array.isArray(buildIn.relics) ? buildIn.relics.slice(0, SUBMISSION_LIMITS.maxRelics) : [];
  const relics: RelicPlan[] = relicIn.filter(isRecord).map((r, i) => {
    const bearerRaw = r.bearer;
    const bearer = typeof bearerRaw === 'number' && Number.isFinite(bearerRaw) && Number.isInteger(bearerRaw) ? bearerRaw : null;
    return {
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, SUBMISSION_LIMITS.idMax) : `relic_${i + 1}`,
      relicId: cleanNullableId(r.relicId),
      bearer,
      rank: finiteNumber(r.rank, 1),
    };
  });

  const anointments = (Array.isArray(buildIn.anointments) ? buildIn.anointments : [])
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .slice(0, SUBMISSION_LIMITS.maxAnointments)
    .map((x) => x.trim().slice(0, SUBMISSION_LIMITS.idMax));

  const out: Build = {
    id: typeof buildIn.id === 'string' && buildIn.id.trim() ? buildIn.id.trim().slice(0, SUBMISSION_LIMITS.buildIdMax) : 'build_submission',
    name: cleanText(buildIn.name, SUBMISSION_LIMITS.buildNameMax) || 'Submitted build',
    createdAt: typeof buildIn.createdAt === 'string' ? buildIn.createdAt.slice(0, 40) : '',
    updatedAt: typeof buildIn.updatedAt === 'string' ? buildIn.updatedAt.slice(0, 40) : '',
    dataVersion: typeof buildIn.dataVersion === 'string' && buildIn.dataVersion.trim() ? buildIn.dataVersion.trim().slice(0, 40) : 'unknown',
    notes: cleanText(buildIn.notes, SUBMISSION_LIMITS.notesMax),
    specializationId: cleanNullableId(buildIn.specializationId),
    party,
    perkRanks: cleanNumberRecord(buildIn.perkRanks, SUBMISSION_LIMITS.maxPerkRanks),
    anointments,
    ascensionAllSpecs: buildIn.ascensionAllSpecs === true,
    relics,
    cardTargets: cleanNumberRecord(buildIn.cardTargets, SUBMISSION_LIMITS.maxCardTargets),
    guildTargets: cleanNumberRecord(buildIn.guildTargets, SUBMISSION_LIMITS.maxGuildTargets),
  };
  // Note: legacy community, shared and Atlas guide origin fields (originSharedId,
  // originGuideId, originStageId) are intentionally dropped from canonical submission packets.
  // The Shared builds builder rejects legacy community references, so canonical packets stay standalone.
  // Additive item notes: keep only valid canonical entries and drop slot/nether duplicates that
  // already live in mirrored legacy fields so migrated legacy builds hash identically.
  const itemNotes = canonicalItemNotesForPublish({
    itemNotes: isRecord(buildIn.itemNotes) ? (buildIn.itemNotes as Record<string, string>) : undefined,
    party: out.party,
  });
  if (Object.keys(itemNotes).length > 0) out.itemNotes = itemNotes;
  // Additive per-build macro plans: sanitized copy only; omitted when empty so older builds
  // (and their fingerprints) stay unchanged.
  const macros = sanitizeMacros(buildIn.macros);
  if (macros) out.macros = macros;
  // Additive unified acquisition ticks: carried in shared/exported canonical builds; omitted when empty.
  const acquisitionDone = sanitizeAcquisitionDone(buildIn.acquisitionDone);
  if (acquisitionDone) out.acquisitionDone = acquisitionDone;
  return out;
}

// ---------------------------------------------------------------------------
// Preflight validation
// ---------------------------------------------------------------------------
export function emptySubmissionDraft(): SubmissionDraft {
  return {
    build: null,
    title: '',
    credit: '',
    stage: '',
    rd: '',
    tags: [],
    summary: '',
    strategy: '',
    turnOrder: '',
    macros: '',
    statPriorities: '',
    matchups: '',
    weakness: '',
    whenToUse: '',
    gate: '',
    mandatory: '',
    anointNotes: '',
    relicNotes: '',
    changelog: '',
    contentWarnings: [],
    slotNotes: [],
    plannerUrl: '',
    sourceUrl: '',
    experimental: false,
  };
}

function normalizeCommentaryText(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : '';
}

export function normalizeContentWarnings(raw: unknown): string[] {
  const out: string[] = [];
  if (typeof raw === 'string') {
    for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
      const text = line.trim();
      if (text) out.push(text);
    }
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const text = item.replace(/\r\n?/g, '\n').trim();
      if (text) out.push(text);
    }
  }
  return out;
}

interface NormalizedCommentary {
  strategy: string;
  optional: Partial<Record<SubmissionCommentaryKey, string>>;
  contentWarnings: string[];
  total: number;
}

function normalizeDraftCommentary(draft: SubmissionDraft): NormalizedCommentary {
  const strategy = normalizeCommentaryText(draft.strategy);
  const optional: Partial<Record<SubmissionCommentaryKey, string>> = {};
  let total = charLength(strategy);
  for (const field of SUBMISSION_COMMENTARY_FIELDS) {
    const text = normalizeCommentaryText((draft as unknown as Record<string, unknown>)[field.key]);
    if (text) {
      optional[field.key] = text;
      total += charLength(text);
    }
  }
  const contentWarnings = normalizeContentWarnings(draft.contentWarnings);
  for (const warning of contentWarnings) total += charLength(warning);
  return { strategy, optional, contentWarnings, total };
}

function commentaryContentFields(commentary: NormalizedCommentary): Pick<
  SubmissionContent,
  'strategy' | 'contentWarnings' | SubmissionCommentaryKey
> {
  const out: Record<string, unknown> = { strategy: commentary.strategy };
  for (const field of SUBMISSION_COMMENTARY_FIELDS) {
    const text = commentary.optional[field.key];
    if (text) out[field.key] = text;
  }
  if (commentary.contentWarnings.length > 0) out.contentWarnings = [...commentary.contentWarnings];
  return out as Pick<SubmissionContent, 'strategy' | 'contentWarnings' | SubmissionCommentaryKey>;
}

function checkTextField(
  field: SubmissionFieldKey,
  label: string,
  raw: unknown,
  min: number,
  max: number,
  singleLine: boolean,
  addBlocker: (field: SubmissionFieldKey, message: string, id?: string) => void,
): string {
  const text = typeof raw === 'string' ? raw.replace(/\r\n?/g, '\n').trim() : '';
  if (!text) {
    addBlocker(field, `${label} is required.`);
    return '';
  }
  if (singleLine && /[\r\n]/.test(text)) {
    addBlocker(field, `${label} must be a single line.`);
  }
  const len = charLength(text);
  if (len < min) addBlocker(field, `${label} must be at least ${min} characters (currently ${len}).`);
  else if (len > max) addBlocker(field, `${label} must be at most ${max} characters (currently ${len}).`);
  const problem = publicTextProblem(text);
  if (problem) addBlocker(field, `${label} ${problem}.`);
  return text;
}

function validateBuildNotes(build: Build, addBlocker: (field: SubmissionFieldKey, message: string, id?: string) => void): void {
  const texts = [...collectBuildNoteTexts(build), ...collectMacroTexts(build)];
  for (const { label, text } of texts) {
    const problem = publicTextProblem(text);
    if (problem) addBlocker('build', `${label} ${problem}.`);
  }
}

export interface SubmissionValidationOptions {
  /** Local receipts used to block exact duplicates of in-review submissions. */
  receipts?: readonly SubmissionReceipt[];
  /** Override the shared builds list (defaults to data.sharedBuilds). */
  sharedBuilds?: readonly SharedBuildLike[];
}

export function validateSubmissionDraft(
  draft: SubmissionDraft,
  data: AppData,
  index: DataIndexes,
  options: SubmissionValidationOptions = {},
): SubmissionValidation {
  const fieldErrors: Partial<Record<SubmissionFieldKey, string>> = {};
  const blockers: SubmissionBlocker[] = [];
  const addBlocker = (field: SubmissionFieldKey, message: string, id?: string, advisory = false) => {
    blockers.push(advisory ? { field, message, ...(id ? { id } : {}), advisory: true } : (id ? { field, message, id } : { field, message }));
    if (!fieldErrors[field]) fieldErrors[field] = message;
  };

  // --- Build source / legality / party ---
  let canonicalBuild: Build | null = null;
  let buildIssues: ValidationIssue[] = [];
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  let creatures = 0;

  if (!draft.build) {
    addBlocker('build', 'Choose a saved build or load an Atlas share code or link.');
  } else {
    const rawParty = Array.isArray(draft.build.party) ? draft.build.party : [];
    const overlay = Array.isArray(draft.slotNotes) ? draft.slotNotes : null;
    // Enforce overlay slot-commentary length before canonicalization trims notes.
    for (let i = 0; i < 6; i += 1) {
      const hasOverlay = !!overlay && i < overlay.length && typeof overlay[i] === 'string';
      const rawNote: unknown = hasOverlay ? overlay![i] : rawParty[i]?.notes;
      const note = typeof rawNote === 'string' ? rawNote.replace(/\r\n?/g, '\n').trim() : '';
      const len = charLength(note);
      if (len > SUBMISSION_LIMITS.slotNotesMax) {
        addBlocker('slotNotes', `Slot ${i + 1} commentary must be at most ${SUBMISSION_LIMITS.slotNotesMax} characters (currently ${len}).`, `slot-${i + 1}-notes-long`);
      }
    }
    // Validate raw item notes before canonicalization trims/drops invalid entries.
    const rawItemNotes = (draft.build as Build).itemNotes;
    if (rawItemNotes != null) {
      if (!isRecord(rawItemNotes)) {
        addBlocker('build', 'Item notes must be an object mapping note references to text.', 'item-notes-invalid');
      } else {
        const entries = Object.entries(rawItemNotes);
        if (entries.length > ITEM_NOTES_MAX_ENTRIES) {
          addBlocker('build', `Build has too many item notes (at most ${ITEM_NOTES_MAX_ENTRIES}).`, 'item-notes-count');
        }
        for (const [key, value] of entries) {
          if (key.trim().length > 120 || !canonicalItemNoteKey(key)) {
            addBlocker('build', `Item note reference “${key}” is not a supported note key.`, 'item-note-key');
            continue;
          }
          if (typeof value !== 'string') {
            addBlocker('build', `Item note “${key}” must be text.`, 'item-note-type');
            continue;
          }
          const len = charLength(value.replace(/\r\n?/g, '\n').trim());
          if (len > ITEM_NOTE_MAX) {
            addBlocker('build', `Item note “${key}” must be at most ${ITEM_NOTE_MAX} characters (currently ${len}).`, 'item-note-long');
          }
        }
      }
    }
    // Validate raw macro plans before canonicalization drops/normalizes invalid entries.
    const rawMacros = (draft.build as Build).macros;
    if (rawMacros != null) {
      for (const msg of macroShapeErrors(rawMacros)) {
        addBlocker('build', `Macros: ${msg}`, 'macros-invalid');
      }
    }
    // Validate raw acquisition ticks before canonicalization drops invalid entries.
    const rawAcquisitionDone = (draft.build as Build).acquisitionDone;
    if (rawAcquisitionDone != null) {
      for (const msg of acquisitionDoneShapeErrors(rawAcquisitionDone)) {
        addBlocker('build', `Acquisition progress: ${msg}`, 'acquisition-done-invalid');
      }
    }
    const buildForValidation = overlay ? applySlotNotesOverlay(draft.build, overlay) : draft.build;
    canonicalBuild = canonicalizeBuildForSubmission(buildForValidation);

    // Empty slots must be pristine (no gear, gems, notes, nether, fusion, or artifact trait).
    // Build-side findings are advisory: shown to the reviewer, never a local submit gate.
    canonicalBuild.party.forEach((slot, i) => {
      if (!slot.creatureId && !isPristineEmptySlot(slot)) {
        addBlocker(
          'build',
          `Slot ${i + 1} has gear, notes, or other content but no creature. Shown to the reviewer.`,
          `slot-${i + 1}-empty-content`,
          true,
        );
      }
    });

    creatures = canonicalBuild.party.filter((s) => !!s.creatureId && index.creatureById.has(s.creatureId)).length;
    buildIssues = validateBuild(canonicalBuild, data, index);
    errorCount = buildIssues.filter((i) => i.severity === 'error').length;
    warningCount = buildIssues.filter((i) => i.severity === 'warning').length;
    infoCount = buildIssues.filter((i) => i.severity === 'info').length;
    for (const issue of buildIssues) {
      if (issue.severity === 'error') addBlocker('build', issue.message, undefined, true);
    }
    if (errorCount > 0) {
      fieldErrors.build = `${errorCount} legality error${errorCount === 1 ? '' : 's'} in the selected build (shown to the reviewer; submission is still allowed).`;
    }
    if (creatures < SUBMISSION_LIMITS.minCreatures) {
      addBlocker(
        'build',
        `Party has ${creatures} resolving creature${creatures === 1 ? '' : 's'}. At least ${SUBMISSION_LIMITS.minCreatures} creature is recommended; partial parties of ${SUBMISSION_LIMITS.minCreatures}–${SUBMISSION_LIMITS.maxCreatures} are allowed and the reviewer decides.`,
        'party-empty',
        true,
      );
    } else if (creatures > SUBMISSION_LIMITS.maxCreatures) {
      addBlocker('build', `Party has ${creatures} creatures; at most ${SUBMISSION_LIMITS.maxCreatures} are expected. Shown to the reviewer.`, 'party-too-many', true);
    }

    // Relic bearers should target a filled slot (advisory).
    for (const relic of canonicalBuild.relics) {
      if (relic.bearer != null && relic.bearer >= 0 && relic.bearer < 6) {
        const target = canonicalBuild.party[relic.bearer];
        if (!target || !target.creatureId) {
          addBlocker(
            'build',
            `Relic is attuned to slot ${relic.bearer + 1}, which has no creature. Shown to the reviewer.`,
            'relic-bearer-empty',
            true,
          );
        }
      }
    }
    validateBuildNotes(canonicalBuild, addBlocker);

    // Exact duplicates are flagged for the reviewer (advisory); the server stays authoritative.
    const sharedList = options.sharedBuilds ?? sharedBuildsList(data);
    const approvedDuplicate = findDuplicateSharedBuild(canonicalBuild, sharedList);
    if (approvedDuplicate) {
      const label = approvedDuplicate.slug || approvedDuplicate.name || approvedDuplicate.id;
      addBlocker(
        'build',
        `Exact duplicate of an approved Shared build (${label}). Shown to the reviewer; it may be declined as a duplicate.`,
        'duplicate-approved',
        true,
      );
    } else {
      const receiptDuplicate = findInReviewDuplicateReceipt(canonicalBuild, options.receipts ?? [], sharedList);
      if (receiptDuplicate) {
        addBlocker(
          'build',
          `Exact duplicate of an in-review submission (${receiptDuplicate.id}${receiptDuplicate.title ? `: “${receiptDuplicate.title}”` : ''}). Shown to the reviewer; it may be declined as a duplicate.`,
          'duplicate-in-review',
          true,
        );
      }
    }
  }

  // --- Metadata ---
  const title = checkTextField('title', 'Title', draft.title, SUBMISSION_LIMITS.titleMin, SUBMISSION_LIMITS.titleMax, true, addBlocker);
  const credit = checkTextField('credit', 'Credit name', draft.credit, SUBMISSION_LIMITS.creditMin, SUBMISSION_LIMITS.creditMax, true, addBlocker);

  if (!isSubmissionStage(draft.stage)) {
    addBlocker('stage', 'Choose the era where the build was tested.');
  }

  const rdCheck = normalizeRd(draft.rd);
  if (rdCheck.error) addBlocker('rd', rdCheck.error);

  const tags = Array.isArray(draft.tags) ? draft.tags : [];
  if (tags.length > SUBMISSION_LIMITS.tagsMax) {
    addBlocker('tags', `Choose at most ${SUBMISSION_LIMITS.tagsMax} tags (currently ${tags.length}).`);
  }
  const seenTags = new Set<string>();
  for (const tag of tags) {
    if (!isSubmissionTag(tag)) {
      addBlocker('tags', `Unknown tag “${String(tag)}”.`);
    } else if (seenTags.has(tag)) {
      addBlocker('tags', `Tag “${tag}” is selected more than once.`);
    }
    seenTags.add(String(tag));
  }

  const summary = checkTextField('summary', 'Short summary', draft.summary, SUBMISSION_LIMITS.summaryMin, SUBMISSION_LIMITS.summaryMax, false, addBlocker);
  const strategy = checkTextField('strategy', COMMENTARY_FIELD_LABELS.strategy, draft.strategy, SUBMISSION_LIMITS.strategyMin, SUBMISSION_LIMITS.strategyMax, false, addBlocker);
  const commentary = normalizeDraftCommentary(draft);

  for (const field of SUBMISSION_COMMENTARY_FIELDS) {
    const text = normalizeCommentaryText((draft as unknown as Record<string, unknown>)[field.key]);
    if (!text) continue;
    const len = charLength(text);
    if (len < field.min) {
      addBlocker(field.key, `${field.label} must be at least ${field.min} characters (currently ${len}).`);
    } else if (len > field.max) {
      addBlocker(field.key, `${field.label} must be at most ${field.max} characters (currently ${len}).`);
    }
    const problem = publicTextProblem(text);
    if (problem) addBlocker(field.key, `${field.label} ${problem}.`);
  }

  const rawWarnings = (draft as unknown as { contentWarnings?: unknown }).contentWarnings;
  if (Array.isArray(rawWarnings) && rawWarnings.some((item) => typeof item !== 'string')) {
    addBlocker('contentWarnings', 'Content warnings must be text lines.');
  } else if (rawWarnings != null && !Array.isArray(rawWarnings) && typeof rawWarnings !== 'string') {
    addBlocker('contentWarnings', 'Content warnings must be text lines.');
  }
  if (commentary.contentWarnings.length > SUBMISSION_LIMITS.contentWarningsMax) {
    addBlocker('contentWarnings', `Content warnings must have at most ${SUBMISSION_LIMITS.contentWarningsMax} entries (currently ${commentary.contentWarnings.length}).`);
  }
  commentary.contentWarnings.forEach((warning, i) => {
    const len = charLength(warning);
    if (len > SUBMISSION_LIMITS.contentWarningMaxLen) {
      addBlocker('contentWarnings', `Content warning ${i + 1} must be at most ${SUBMISSION_LIMITS.contentWarningMaxLen} characters (currently ${len}).`);
    }
    const problem = publicTextProblem(warning);
    if (problem) addBlocker('contentWarnings', `Content warning ${i + 1} ${problem}.`);
  });

  if (commentary.total > SUBMISSION_LIMITS.commentaryTotalMax) {
    addBlocker(
      'commentary',
      `Commentary is too long (${commentary.total} characters; combined limit ${SUBMISSION_LIMITS.commentaryTotalMax} across Strategy & game plan and optional guide fields).`,
      'commentary-total',
    );
  }

  let plannerUrl: string | undefined;
  if (typeof draft.plannerUrl === 'string' && draft.plannerUrl.trim()) {
    const check = checkPlannerUrl(draft.plannerUrl, 'Planner link');
    if (!check.ok) addBlocker('plannerUrl', check.error!);
    else plannerUrl = check.url;
  }
  let sourceUrl: string | undefined;
  if (typeof draft.sourceUrl === 'string' && draft.sourceUrl.trim()) {
    const check = checkPublicUrl(draft.sourceUrl, 'Source URL');
    if (!check.ok) addBlocker('sourceUrl', check.error!);
    else sourceUrl = check.url;
  }

  // --- Packet size estimate (same shape as the final packet, fixed metadata ids) ---
  if (canonicalBuild) {
    const estimateContent: SubmissionContent = {
      title: title || 'x',
      credit: credit || 'x',
      stage: isSubmissionStage(draft.stage) ? draft.stage : 'story',
      rd: rdCheck.value,
      tags: tags.filter(isSubmissionTag),
      summary: summary || 'x',
      experimental: draft.experimental === true,
      ...(plannerUrl ? { plannerUrl } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      ...commentaryContentFields(commentary),
      strategy: commentary.strategy || strategy || 'x',
      build: canonicalBuild,
    };
    const estimatePacket: SubmissionPacket = {
      format: SUBMISSION_FORMAT,
      formatVersion: SUBMISSION_FORMAT_VERSION,
      submissionId: 'sub_0000000000000000',
      submittedAt: '1970-01-01T00:00:00.000Z',
      content: estimateContent,
      clientChecks: {
        preflight: { errors: errorCount, warnings: warningCount, info: infoCount, creatures },
        dataVersion: data.meta.snapshot,
      },
    };
    const bytes = packetByteLength(JSON.stringify(estimatePacket));
    if (bytes > SUBMISSION_LIMITS.packetMaxBytes) {
      addBlocker('size', `Submission packet is too large (${bytes} bytes; limit ${SUBMISSION_LIMITS.packetMaxBytes}). Shorten build notes, commentary, or slot notes.`);
    }
  }

  return {
    ok: blockers.length === 0 && errorCount === 0 && !!canonicalBuild,
    submittable: !!canonicalBuild && blockers.every((blocker) => blocker.advisory === true),
    fieldErrors,
    blockers,
    buildIssues,
    errorCount,
    warningCount,
    infoCount,
    creatures,
    canonicalBuild,
  };
}

export interface BuildPacketOptions {
  now?: Date;
  submissionId?: string;
  random?: () => number;
}

export function buildSubmissionPacket(
  draft: SubmissionDraft,
  data: AppData,
  index: DataIndexes,
  options: BuildPacketOptions = {},
  validationOptions: SubmissionValidationOptions = {},
): BuildPacketResult {
  const validation = validateSubmissionDraft(draft, data, index, validationOptions);
  if (!validation.ok || !validation.canonicalBuild) return { ok: false, packet: null, validation };

  const now = options.now ?? new Date();
  const rd = normalizeRd(draft.rd).value;
  const tags = (draft.tags as SubmissionTag[]).filter(isSubmissionTag);
  const plannerUrl = typeof draft.plannerUrl === 'string' && draft.plannerUrl.trim() ? checkPlannerUrl(draft.plannerUrl, 'Planner link').url : undefined;
  const sourceUrl = typeof draft.sourceUrl === 'string' && draft.sourceUrl.trim() ? checkPublicUrl(draft.sourceUrl, 'Source URL').url : undefined;
  const commentary = normalizeDraftCommentary(draft);

  const content: SubmissionContent = {
    title: String(draft.title).trim(),
    credit: String(draft.credit).trim(),
    stage: draft.stage as SubmissionStage,
    rd,
    tags: [...tags],
    summary: String(draft.summary).replace(/\r\n?/g, '\n').trim(),
    experimental: draft.experimental === true,
    ...(plannerUrl ? { plannerUrl } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
    ...commentaryContentFields(commentary),
    build: validation.canonicalBuild,
  };

  const packet: SubmissionPacket = {
    format: SUBMISSION_FORMAT,
    formatVersion: SUBMISSION_FORMAT_VERSION,
    submissionId: options.submissionId ?? makeSubmissionId(now.getTime(), options.random ?? Math.random),
    submittedAt: now.toISOString(),
    content,
    clientChecks: {
      preflight: {
        errors: validation.errorCount,
        warnings: validation.warningCount,
        info: validation.infoCount,
        creatures: validation.creatures,
      },
      dataVersion: data.meta.snapshot,
    },
  };

  const bytes = packetByteLength(JSON.stringify(packet));
  if (bytes > SUBMISSION_LIMITS.packetMaxBytes) {
    const message = `Submission packet is too large (${bytes} bytes; limit ${SUBMISSION_LIMITS.packetMaxBytes}).`;
    return {
      ok: false,
      packet: null,
      validation: {
        ...validation,
        ok: false,
        blockers: [...validation.blockers, { field: 'size', message }],
        fieldErrors: { ...validation.fieldErrors, size: message },
      },
    };
  }
  return { ok: true, packet, validation };
}

// ---------------------------------------------------------------------------
// Source input resolution (Saved build share codes / links; no Planner decode)
// ---------------------------------------------------------------------------
export type SubmissionSourceKind = 'share-code' | 'share-link' | 'unknown';

export interface SubmissionSourceResult {
  build: Build | null;
  kind: SubmissionSourceKind;
  error?: string;
}

export function resolveSubmissionSource(input: string, data?: AppData, index?: DataIndexes): SubmissionSourceResult {
  const raw = (input || '').trim();
  if (!raw) return { build: null, kind: 'unknown', error: 'Paste an Atlas share code or share link first.' };
  const kind: SubmissionSourceKind = /#\/import\//.test(raw) || /[?&]code=/.test(raw)
    ? 'share-link'
    : /^SA1/.test(raw)
      ? 'share-code'
      : 'unknown';
  if (raw.startsWith('{')) {
    return {
      build: null,
      kind: 'unknown',
      error: 'Build JSON is no longer accepted. Paste an Atlas share code or share link.',
    };
  }
  if (/^https?:\/\//i.test(raw) && /siralim-planner/i.test(raw)) {
    return {
      build: null,
      kind: 'unknown',
      error: 'Siralim Planner links are accepted only as provenance in the Planner link field. Paste an Atlas share code or Atlas share link here.',
    };
  }
  if (/^https?:\/\//i.test(raw) && kind === 'unknown') {
    return {
      build: null,
      kind: 'unknown',
      error: 'That link is not an Atlas share link. Paste an Atlas SA1… link or share code; Planner or source links belong in the provenance fields.',
    };
  }
  const result = decodeBuild(raw, data, index);
  if (!result.build) return { build: null, kind, error: result.error ?? 'That build could not be read.' };
  return { build: result.build, kind };
}

// ---------------------------------------------------------------------------
// Local receipts (localStorage; SSR/test safe)
// ---------------------------------------------------------------------------
export type SubmissionReceiptStatus = 'in-review' | 'approved' | 'needs-changes' | 'declined';

export interface SubmissionReceiptMetaSnapshot {
  title: string;
  credit: string;
  era: string;
  summary: string;
  strategy: string;
  turnOrder?: string;
  macros?: string;
  statPriorities?: string;
  tags?: string[];
  realmDepth?: number | null;
  supersedes?: string;
}

export interface SubmissionReceiptSnapshot {
  build: Build;
  meta: SubmissionReceiptMetaSnapshot;
}

export interface SubmissionReceipt {
  /** Backend submission id (or legacy local `sub_…` id). */
  id: string;
  title: string;
  slugHint: string;
  buildId?: string;
  /** Short canonical build fingerprint hash so exact in-review duplicates can be blocked. */
  buildHash?: string;
  createdAt: string;
  updatedAt?: string;
  /** Legacy GitHub review-thread URL (kept only for old receipts). */
  issueUrl?: string;
  status?: SubmissionReceiptStatus;
  /** Latest public reviewer note snippet (needs-changes / declined / approved). */
  reviewerNote?: string;
  /** Published shared slug once approved. */
  slug?: string;
  /** Revision number this submission carries. */
  revision?: number;
  /** Approved target (slug or submission id) this submission revises. */
  supersedes?: string;
  /** Local copy of the submitted build + metadata so detail survives build deletion. */
  snapshot?: SubmissionReceiptSnapshot;
}

export interface ReceiptStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultReceiptStorage(): ReceiptStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Access can throw in hardened/private contexts.
  }
  return null;
}

export function normalizeReceiptStatus(raw: unknown): SubmissionReceiptStatus | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().toLowerCase().replace(/[-\s]+/g, '_');
  if (!text) return null;
  if (text === 'approved' || text === 'published') return 'approved';
  if (text === 'in_review' || text === 'pending' || text === 'review' || text === 'queued') return 'in-review';
  if (text === 'needs_changes' || text === 'changes_requested' || text === 'needs_changes_requested') return 'needs-changes';
  if (text === 'declined' || text === 'rejected' || text === 'removed') return 'declined';
  return null;
}

export function receiptStatusLabel(status: SubmissionReceiptStatus | undefined | null): string {
  switch (status) {
    case 'approved': return 'Approved';
    case 'needs-changes': return 'Needs changes';
    case 'declined': return 'Declined';
    default: return 'In review';
  }
}

function cleanSnippet(raw: unknown, max = 500): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const text = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return text ? text.slice(0, max) : undefined;
}

function normalizeReceiptSnapshot(raw: unknown): SubmissionReceiptSnapshot | null {
  if (!isRecord(raw)) return null;
  const buildRaw = isRecord(raw.build) ? raw.build : null;
  if (!buildRaw || !Array.isArray(buildRaw.party)) return null;
  const metaRaw = isRecord(raw.meta) ? raw.meta : {};
  const meta: SubmissionReceiptMetaSnapshot = {
    title: cleanText(metaRaw.title, SUBMISSION_LIMITS.titleMax),
    credit: cleanText(metaRaw.credit, SUBMISSION_LIMITS.creditMax),
    era: cleanText(metaRaw.era, 40),
    summary: cleanText(metaRaw.summary, SUBMISSION_LIMITS.summaryMax),
    strategy: cleanText(metaRaw.strategy, SUBMISSION_LIMITS.strategyMax),
  };
  for (const key of ['turnOrder', 'macros', 'statPriorities'] as const) {
    const value = metaRaw[key];
    if (typeof value === 'string' && value.trim()) meta[key] = value.slice(0, SUBMISSION_LIMITS[key === 'turnOrder' ? 'turnOrderMax' : key === 'macros' ? 'macrosMax' : 'statPrioritiesMax']);
  }
  if (Array.isArray(metaRaw.tags)) {
    const tags = metaRaw.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0).slice(0, SUBMISSION_LIMITS.tagsMax);
    if (tags.length > 0) meta.tags = tags;
  }
  if (typeof metaRaw.realmDepth === 'number' && Number.isFinite(metaRaw.realmDepth)) meta.realmDepth = metaRaw.realmDepth;
  if (typeof metaRaw.supersedes === 'string' && metaRaw.supersedes.trim()) meta.supersedes = metaRaw.supersedes.trim().slice(0, 120);
  return { build: buildRaw as unknown as Build, meta };
}

function normalizeReceipt(raw: unknown): SubmissionReceipt | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 120) : '';
  const title = cleanText(raw.title, SUBMISSION_LIMITS.titleMax);
  const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt.trim().slice(0, 40) : '';
  if (!id || !title || !createdAt) return null;
  const slugHintRaw = typeof raw.slugHint === 'string' ? slugifySubmission(raw.slugHint) : '';
  const out: SubmissionReceipt = {
    id,
    title,
    slugHint: slugHintRaw || slugifySubmission(title) || 'shared-build',
    createdAt,
  };
  if (typeof raw.buildId === 'string' && raw.buildId.trim()) out.buildId = raw.buildId.trim().slice(0, SUBMISSION_LIMITS.buildIdMax);
  if (typeof raw.buildHash === 'string' && /^[a-f0-9]{8,64}$/i.test(raw.buildHash.trim())) {
    out.buildHash = raw.buildHash.trim().toLowerCase().slice(0, 64);
  }
  if (typeof raw.issueUrl === 'string' && raw.issueUrl.trim()) {
    const check = checkIssueUrl(raw.issueUrl);
    if (check.ok && check.url) out.issueUrl = check.url;
  }
  const status = normalizeReceiptStatus(raw.status);
  if (status) out.status = status;
  const reviewerNote = cleanSnippet(raw.reviewerNote, 500);
  if (reviewerNote) out.reviewerNote = reviewerNote;
  if (typeof raw.slug === 'string' && raw.slug.trim()) {
    const slug = slugifySubmission(raw.slug, 80);
    if (slug) out.slug = slug;
  }
  if (typeof raw.revision === 'number' && Number.isSafeInteger(raw.revision) && raw.revision > 0 && raw.revision < 10000) {
    out.revision = raw.revision;
  }
  if (typeof raw.supersedes === 'string' && raw.supersedes.trim()) out.supersedes = raw.supersedes.trim().slice(0, 120);
  if (typeof raw.updatedAt === 'string' && raw.updatedAt.trim()) out.updatedAt = raw.updatedAt.trim().slice(0, 40);
  const snapshot = normalizeReceiptSnapshot(raw.snapshot);
  if (snapshot) out.snapshot = snapshot;
  return out;
}

function normalizeReceipts(list: unknown[], max = MAX_RECEIPTS): SubmissionReceipt[] {
  const out: SubmissionReceipt[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const r = normalizeReceipt(item);
    if (!r || seen.has(r.id)) continue;
    out.push(r);
    seen.add(r.id);
    if (out.length >= max) break;
  }
  return out;
}

const receiptSnapshotMemory = new Map<string, SubmissionReceiptSnapshot>();
let receiptSnapshotWriteChain: Promise<void> = Promise.resolve();

function queueReceiptSnapshotTask(task: () => Promise<void>): void {
  receiptSnapshotWriteChain = receiptSnapshotWriteChain.then(task).catch(() => {});
}

/** Await queued receipt snapshot IndexedDB writes (tests/UI optional). */
export function awaitReceiptSnapshotWrites(): Promise<void> {
  return receiptSnapshotWriteChain;
}

/** Test helper: clear the in-memory receipt snapshot cache. */
export function resetReceiptSnapshotMemoryForTests(): void {
  receiptSnapshotMemory.clear();
  receiptSnapshotWriteChain = Promise.resolve();
}

function stripSnapshot(receipt: SubmissionReceipt): SubmissionReceipt {
  if (!receipt.snapshot) return receipt;
  const { snapshot: _omit, ...rest } = receipt;
  return rest;
}

function attachSnapshots(receipts: SubmissionReceipt[]): SubmissionReceipt[] {
  return receipts.map((receipt) => {
    const snapshot = receiptSnapshotMemory.get(receipt.id);
    return snapshot ? { ...receipt, snapshot } : stripSnapshot(receipt);
  });
}

function readReceiptsMetadata(storage: ReceiptStorage | null): { receipts: SubmissionReceipt[]; hadLegacySnapshots: boolean } {
  if (!storage) return { receipts: [], hadLegacySnapshots: false };
  try {
    const raw = storage.getItem(RECEIPTS_STORAGE_KEY);
    if (!raw) return { receipts: [], hadLegacySnapshots: false };
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { receipts: [], hadLegacySnapshots: false };
    const receipts = normalizeReceipts(parsed);
    const hadLegacySnapshots = receipts.some((receipt) => !!receipt.snapshot);
    return { receipts, hadLegacySnapshots };
  } catch {
    return { receipts: [], hadLegacySnapshots: false };
  }
}

/**
 * Load local receipts metadata from localStorage and attach detail snapshots from the
 * session/IndexedDB snapshot cache (snapshots are never stored in localStorage). Legacy
 * localStorage snapshots are migrated into the snapshot cache and stripped from metadata.
 */
export function loadReceipts(storage: ReceiptStorage | null = defaultReceiptStorage()): SubmissionReceipt[] {
  const { receipts, hadLegacySnapshots } = readReceiptsMetadata(storage);
  if (receipts.length === 0) return [];
  if (!hadLegacySnapshots) return attachSnapshots(receipts);

  let snapshotsKept = 0;
  const stripped = receipts.map((receipt) => {
    if (!receipt.snapshot) return receipt;
    if (snapshotsKept < MAX_RECEIPT_SNAPSHOTS) {
      snapshotsKept += 1;
      if (!receiptSnapshotMemory.has(receipt.id)) {
        receiptSnapshotMemory.set(receipt.id, receipt.snapshot);
      }
      const id = receipt.id;
      const snapshot = receiptSnapshotMemory.get(id)!;
      queueReceiptSnapshotTask(() => idbSet(receiptSnapshotIdbKey(id), JSON.stringify(snapshot)));
      return stripSnapshot(receipt);
    }
    return stripSnapshot(receipt);
  });
  if (storage) {
    try {
      storage.setItem(RECEIPTS_STORAGE_KEY, JSON.stringify(stripped));
    } catch {
      // Best effort; quota/blocked storage must not break receipt display.
    }
  }
  return attachSnapshots(stripped);
}

export function saveReceipts(list: SubmissionReceipt[], storage: ReceiptStorage | null = defaultReceiptStorage()): SubmissionReceipt[] {
  const clean = normalizeReceipts(Array.isArray(list) ? list : []);
  const keptIds = new Set<string>();
  let snapshotsKept = 0;
  const persisted = clean.map((receipt) => {
    const snapshot = receipt.snapshot ?? receiptSnapshotMemory.get(receipt.id);
    if (snapshot && snapshotsKept < MAX_RECEIPT_SNAPSHOTS) {
      snapshotsKept += 1;
      keptIds.add(receipt.id);
      receiptSnapshotMemory.set(receipt.id, snapshot);
      return stripSnapshot(receipt);
    }
    receiptSnapshotMemory.delete(receipt.id);
    return stripSnapshot(receipt);
  });
  const presentIds = new Set(persisted.map((receipt) => receipt.id));
  for (const id of [...receiptSnapshotMemory.keys()]) {
    if (!presentIds.has(id)) {
      receiptSnapshotMemory.delete(id);
      queueReceiptSnapshotTask(() => idbDelete(receiptSnapshotIdbKey(id)));
    }
  }
  for (const receipt of persisted) {
    const id = receipt.id;
    if (keptIds.has(id)) {
      const snapshot = receiptSnapshotMemory.get(id);
      if (snapshot) {
        queueReceiptSnapshotTask(() => idbSet(receiptSnapshotIdbKey(id), JSON.stringify(snapshot)));
      }
    } else {
      queueReceiptSnapshotTask(() => idbDelete(receiptSnapshotIdbKey(id)));
    }
  }
  if (storage) {
    try {
      storage.setItem(RECEIPTS_STORAGE_KEY, JSON.stringify(persisted));
    } catch {
      // Quota/unavailable storage must never break the flow; callers keep the in-memory list.
    }
  }
  return attachSnapshots(persisted);
}

export interface ReceiptSnapshotCacheOptions {
  storage?: ReceiptStorage | null;
  cache?: IdbKvBackend | null;
}

/**
 * Hydrate receipt snapshots from IndexedDB into the session cache (cap MAX_RECEIPT_SNAPSHOTS,
 * pruning stale snapshot entries for receipts that no longer exist). Never uses localStorage
 * for snapshots; when IndexedDB is unavailable the idb layer falls back to memory.
 */
export async function hydrateReceiptSnapshots(options: ReceiptSnapshotCacheOptions = {}): Promise<number> {
  const storage = options.storage === undefined ? defaultReceiptStorage() : options.storage;
  let entries: Array<[string, string]> = [];
  try {
    if (options.cache) entries = await options.cache.entries();
    else entries = await idbEntries();
  } catch {
    return 0;
  }
  const loaded = new Map<string, SubmissionReceiptSnapshot>();
  for (const [key, value] of entries) {
    if (!key.startsWith(IDB_RECEIPT_SNAPSHOT_PREFIX)) continue;
    const id = key.slice(IDB_RECEIPT_SNAPSHOT_PREFIX.length);
    if (!id) continue;
    try {
      const parsed: unknown = JSON.parse(value);
      const snapshot = normalizeReceiptSnapshot(parsed);
      if (snapshot) loaded.set(id, snapshot);
    } catch {
      // Ignore corrupt snapshot payloads.
    }
  }
  const meta = storage === null ? null : readReceiptsMetadata(storage);
  const metaIds = meta ? meta.receipts.map((receipt) => receipt.id) : null;
  let restored = 0;
  const kept = new Set<string>();
  if (metaIds) {
    const allowed = new Set(metaIds);
    for (const id of [...loaded.keys()]) {
      if (!allowed.has(id)) loaded.delete(id);
    }
    for (const id of metaIds) {
      if (kept.size >= MAX_RECEIPT_SNAPSHOTS) break;
      const snapshot = loaded.get(id);
      if (!snapshot) continue;
      kept.add(id);
      if (!receiptSnapshotMemory.has(id)) {
        receiptSnapshotMemory.set(id, snapshot);
        restored += 1;
      }
    }
  } else {
    // No metadata storage available: keep up to the newest MAX_RECEIPT_SNAPSHOTS entries loaded.
    for (const [id, snapshot] of loaded) {
      if (kept.size >= MAX_RECEIPT_SNAPSHOTS) break;
      kept.add(id);
      if (!receiptSnapshotMemory.has(id)) {
        receiptSnapshotMemory.set(id, snapshot);
        restored += 1;
      }
    }
  }
  for (const id of loaded.keys()) {
    if (kept.has(id)) continue;
    queueReceiptSnapshotTask(() => {
      if (options.cache) return options.cache.delete(receiptSnapshotIdbKey(id));
      return idbDelete(receiptSnapshotIdbKey(id));
    });
  }
  return restored;
}

/** Remove every stored receipt snapshot (IndexedDB + session cache). Returns removed IDB entries. */
export async function clearReceiptSnapshots(options: { cache?: IdbKvBackend | null } = {}): Promise<number> {
  receiptSnapshotMemory.clear();
  let removed = 0;
  try {
    const entries = options.cache ? await options.cache.entries() : await idbEntries();
    for (const [key] of entries) {
      if (!key.startsWith(IDB_RECEIPT_SNAPSHOT_PREFIX)) continue;
      if (options.cache) await options.cache.delete(key);
      else await idbDelete(key);
      removed += 1;
    }
  } catch {
    // ignore
  }
  return removed;
}

/** Add or replace a receipt by submission id. Returns the updated list. */
export function addReceipt(receipt: SubmissionReceipt, storage: ReceiptStorage | null = defaultReceiptStorage()): SubmissionReceipt[] {
  const clean = normalizeReceipt(receipt);
  if (!clean) return loadReceipts(storage);
  const current = loadReceipts(storage);
  const existingIndex = current.findIndex((r) => r.id === clean.id);
  const next = existingIndex >= 0
    ? current.map((r, i) => (i === existingIndex ? clean : r))
    : [clean, ...current];
  return saveReceipts(next, storage);
}

export function saveReceipt(receipt: SubmissionReceipt, storage: ReceiptStorage | null = defaultReceiptStorage()): SubmissionReceipt[] {
  return addReceipt(receipt, storage);
}

export type ReceiptPatch = Partial<Pick<
  SubmissionReceipt,
  'issueUrl' | 'status' | 'title' | 'slugHint' | 'buildId' | 'reviewerNote' | 'slug' | 'revision' | 'supersedes' | 'updatedAt' | 'snapshot'
>>;

export function updateReceipt(
  id: string,
  patch: ReceiptPatch,
  storage: ReceiptStorage | null = defaultReceiptStorage(),
): SubmissionReceipt[] {
  const current = loadReceipts(storage);
  const next = current.map((r) => {
    if (r.id !== id) return r;
    const merged: Record<string, unknown> = { ...r, ...patch, id: r.id };
    if (patch.issueUrl === '') delete merged.issueUrl;
    if (patch.reviewerNote === '') delete merged.reviewerNote;
    return normalizeReceipt(merged) ?? r;
  });
  return saveReceipts(next, storage);
}

export function removeReceipt(id: string, storage: ReceiptStorage | null = defaultReceiptStorage()): SubmissionReceipt[] {
  return saveReceipts(loadReceipts(storage).filter((r) => r.id !== id), storage);
}

export function receiptFromPacket(
  packet: SubmissionPacket,
  options: { buildId?: string; slugHint?: string; issueUrl?: string; buildHash?: string } = {},
): SubmissionReceipt {
  const receipt: SubmissionReceipt = {
    id: packet.submissionId,
    title: packet.content.title,
    slugHint: options.slugHint || slugifySubmission(packet.content.title) || 'shared-build',
    createdAt: packet.submittedAt,
    status: 'in-review',
  };
  if (options.buildId) receipt.buildId = options.buildId;
  if (options.buildHash && /^[a-f0-9]{8,64}$/i.test(options.buildHash)) {
    receipt.buildHash = options.buildHash.toLowerCase().slice(0, 64);
  }
  if (options.issueUrl) {
    const check = checkIssueUrl(options.issueUrl);
    if (check.ok && check.url) receipt.issueUrl = check.url;
  }
  return receipt;
}

/** Structural input accepted from the backend submission response. */
export interface AtlasReceiptSubmissionInput {
  id: string;
  status?: string;
  slug?: string | null;
  meta?: {
    title?: string;
    credit?: string;
    era?: string;
    summary?: string;
    strategy?: string;
    turnOrder?: string;
    macros?: string;
    statPriorities?: string;
    tags?: string[];
    realmDepth?: number | null;
    supersedes?: string;
  };
  title?: string;
  reviewerNote?: string | null;
  createdAt?: string;
  updatedAt?: string;
  revision?: number | null;
  supersedes?: string | null;
  build?: Build | null;
}

/** Builds a local receipt from a backend submission response (status defaults to In review). */
export function receiptFromAtlasSubmission(
  submission: AtlasReceiptSubmissionInput,
  options: { buildId?: string; buildHash?: string; now?: Date } = {},
): SubmissionReceipt {
  const meta = submission.meta ?? {};
  const title = (meta.title || submission.title || '').trim().slice(0, SUBMISSION_LIMITS.titleMax) || 'Untitled build';
  const status = normalizeReceiptStatus(submission.status) ?? 'in-review';
  const nowIso = (options.now ?? new Date()).toISOString();
  const receipt: SubmissionReceipt = {
    id: submission.id.trim().slice(0, 120),
    title,
    slugHint: slugifySubmission(title) || 'shared-build',
    createdAt: typeof submission.createdAt === 'string' && submission.createdAt.trim() ? submission.createdAt.trim().slice(0, 40) : nowIso,
    status,
  };
  if (options.buildId) receipt.buildId = options.buildId.slice(0, SUBMISSION_LIMITS.buildIdMax);
  if (options.buildHash && /^[a-f0-9]{8,64}$/i.test(options.buildHash)) receipt.buildHash = options.buildHash.toLowerCase().slice(0, 64);
  if (typeof submission.updatedAt === 'string' && submission.updatedAt.trim()) receipt.updatedAt = submission.updatedAt.trim().slice(0, 40);
  if (typeof submission.slug === 'string' && submission.slug.trim()) {
    const slug = slugifySubmission(submission.slug, 80);
    if (slug) receipt.slug = slug;
  }
  const note = cleanSnippet(submission.reviewerNote, 500);
  if (note) receipt.reviewerNote = note;
  if (typeof submission.revision === 'number' && Number.isSafeInteger(submission.revision) && submission.revision > 0) {
    receipt.revision = submission.revision;
  }
  const supersedes = (submission.supersedes ?? meta.supersedes ?? '').trim();
  if (supersedes) receipt.supersedes = supersedes.slice(0, 120);
  if (submission.build && Array.isArray(submission.build.party)) {
    receipt.snapshot = normalizeReceiptSnapshot({
      build: submission.build,
      meta: {
        title: meta.title ?? title,
        credit: meta.credit ?? '',
        era: meta.era ?? '',
        summary: meta.summary ?? '',
        strategy: meta.strategy ?? '',
        turnOrder: meta.turnOrder,
        macros: meta.macros,
        statPriorities: meta.statPriorities,
        tags: meta.tags,
        realmDepth: meta.realmDepth ?? null,
        supersedes,
      },
    }) ?? undefined;
  }
  return receipt;
}

/** Merges status/reviewer note/slug updates from a backend submission into an existing receipt. */
export function mergeReceiptWithSubmission(
  receipt: SubmissionReceipt,
  submission: AtlasReceiptSubmissionInput,
): SubmissionReceipt {
  const next: SubmissionReceipt = { ...receipt };
  const status = normalizeReceiptStatus(submission.status);
  if (status) next.status = status;
  const note = cleanSnippet(submission.reviewerNote, 500);
  if (note) next.reviewerNote = note;
  if (typeof submission.slug === 'string' && submission.slug.trim()) {
    const slug = slugifySubmission(submission.slug, 80);
    if (slug) next.slug = slug;
  }
  if (typeof submission.revision === 'number' && Number.isSafeInteger(submission.revision) && submission.revision > 0) {
    next.revision = submission.revision;
  }
  if (typeof submission.updatedAt === 'string' && submission.updatedAt.trim()) next.updatedAt = submission.updatedAt.trim().slice(0, 40);
  if (!next.snapshot && submission.build && Array.isArray(submission.build.party)) {
    const meta = submission.meta ?? {};
    const snapshot = normalizeReceiptSnapshot({
      build: submission.build,
      meta: {
        title: meta.title ?? receipt.title,
        credit: meta.credit ?? '',
        era: meta.era ?? '',
        summary: meta.summary ?? '',
        strategy: meta.strategy ?? '',
        turnOrder: meta.turnOrder,
        macros: meta.macros,
        statPriorities: meta.statPriorities,
        tags: meta.tags,
        realmDepth: meta.realmDepth ?? null,
        supersedes: meta.supersedes ?? next.supersedes ?? '',
      },
    });
    if (snapshot) next.snapshot = snapshot;
  }
  return next;
}

// ---------------------------------------------------------------------------
// Shared builds matching (submissionId links a local receipt to an approved build)
// ---------------------------------------------------------------------------
export interface SharedBuildLike {
  id: string;
  slug?: string;
  name?: string;
  submissionId?: string | null;
  issueNumber?: number | null;
  publishedRevision?: number;
  evidence?: SharedBuildEvidence;
  reactions?: SharedBuildReactions;
  supersedes?: string;
  revisionHistory?: SharedBuildRevision[];
  build?: Build;
  author?: string;
  credit?: string;
  stage?: string;
  description?: string;
  setup?: string;
  turnOrder?: string;
  macros?: string;
  statPriorities?: string;
  rd?: number | null;
  tags?: string[];
  approvedAt?: string;
  reviewedAt?: string;
  reviewer?: string;
  reviewerNote?: string;
}

/** Safely reads AppData.sharedBuilds regardless of whether the shard is present. */
export function sharedBuildsList(data: unknown): SharedBuildLike[] {
  const lib = isRecord(data) ? data.sharedBuilds : null;
  const builds = isRecord(lib) && Array.isArray(lib.builds) ? lib.builds : [];
  return builds.filter((b): b is SharedBuildLike => isRecord(b) && typeof b.id === 'string');
}

export function findApprovedSharedBuildForReceipt(
  receipt: (Pick<SubmissionReceipt, 'id'> & Partial<Pick<SubmissionReceipt, 'slug'>>) | null | undefined,
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): SharedBuildLike | null {
  const id = receipt?.id;
  if (!id || !sharedBuilds) return null;
  const byId = sharedBuilds.find((b) => b && typeof b.submissionId === 'string' && b.submissionId === id);
  if (byId) return byId;
  const slug = typeof receipt?.slug === 'string' ? receipt.slug.trim() : '';
  if (!slug) return null;
  return sharedBuilds.find((b) => b && typeof b.slug === 'string' && b.slug === slug) ?? null;
}

/** Map of receipt id -> approved shared build, matched strictly by submissionId or published slug. */
export function findApprovedSharedBuildForReceipts(
  receipts: readonly SubmissionReceipt[],
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): Map<string, SharedBuildLike> {
  const bySubmission = new Map<string, SharedBuildLike>();
  const bySlug = new Map<string, SharedBuildLike>();
  if (sharedBuilds) {
    for (const b of sharedBuilds) {
      if (b && typeof b.submissionId === 'string' && !bySubmission.has(b.submissionId)) bySubmission.set(b.submissionId, b);
      if (b && typeof b.slug === 'string' && b.slug && !bySlug.has(b.slug)) bySlug.set(b.slug, b);
    }
  }
  const out = new Map<string, SharedBuildLike>();
  for (const r of receipts) {
    const slug = typeof r.slug === 'string' ? r.slug.trim() : '';
    const match = bySubmission.get(r.id) ?? (slug ? bySlug.get(slug) ?? null : null);
    if (match) out.set(r.id, match);
  }
  return out;
}

export function receiptStatus(
  receipt: Pick<SubmissionReceipt, 'id'>,
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): 'approved' | 'in-review' {
  return findApprovedSharedBuildForReceipt(receipt, sharedBuilds) ? 'approved' : 'in-review';
}

export function sharedBuildRef(build: SharedBuildLike): string {
  if (typeof build.slug === 'string' && build.slug.trim()) return build.slug.trim();
  return build.id.replace(/^shared:/, '') || build.id;
}

/** Internal app href for the full shared build page (`/shared/:slug`). */
export function sharedBuildViewHref(build: SharedBuildLike): string {
  return `#/shared/${encodeURIComponent(sharedBuildRef(build))}`;
}

/** Effective receipt status: an approved shared match wins, otherwise the stored status. */
export function effectiveReceiptStatus(
  receipt: Pick<SubmissionReceipt, 'id' | 'status'>,
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): SubmissionReceiptStatus {
  if (findApprovedSharedBuildForReceipt(receipt, sharedBuilds)) return 'approved';
  return receipt.status ?? 'in-review';
}

/** Internal page ref for a receipt: published slug when known, otherwise submission id. */
export function receiptViewRef(
  receipt: Pick<SubmissionReceipt, 'id' | 'slug' | 'slugHint'>,
  sharedBuilds?: readonly SharedBuildLike[] | null,
): string {
  const match = sharedBuilds ? findApprovedSharedBuildForReceipt(receipt, sharedBuilds) : null;
  if (match) return sharedBuildRef(match);
  if (typeof receipt.slug === 'string' && receipt.slug.trim()) return receipt.slug.trim();
  return receipt.id;
}

/** Absolute share link for `/shared/:slug-or-id` (uses the current origin when available). */
export function sharedPageUrl(ref: string, origin?: string): string {
  const cleanRef = encodeURIComponent(ref.trim());
  const base = (origin ?? (typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '')).replace(/\/+$/, '');
  return `${base}/#/shared/${cleanRef}`;
}

// Shared build evidence / reactions types live in ./types.ts (re-exported above) so
// pipeline shard fields and submission helpers stay aligned.

// ---------------------------------------------------------------------------
// Exact-duplicate detection + canonical build fingerprinting
// ---------------------------------------------------------------------------
const FINGERPRINT_ROOT_STRIP = new Set([
  'id', 'name', 'createdAt', 'updatedAt', 'dataVersion', 'notes',
  'isSample', 'originSharedId', 'originGuideId', 'originStageId',
]);

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`).join(',')}}`;
}

function stripForFingerprint(value: unknown, root: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => stripForFingerprint(item, false));
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (key === 'id') continue;
      if (root && FINGERPRINT_ROOT_STRIP.has(key)) continue;
      out[key] = stripForFingerprint(value[key], false);
    }
    return out;
  }
  return value;
}

function gemIsEmpty(gem: GemPlan): boolean {
  return !gem.spellId && gem.propertyIds.every((p) => !p) && (gem.tier == null || gem.tier === 1);
}

function canonicalForFingerprint(build: unknown): Build | null {
  if (!isRecord(build) || !Array.isArray(build.party)) return null;
  try {
    const canonical = canonicalizeBuildForSubmission(build as unknown as Build);
    canonical.party = canonical.party.map((slot) => {
      if (!slot.creatureId) return slot;
      const gems = slot.gems.slice();
      while (gems.length > 0 && gemIsEmpty(gems[gems.length - 1])) gems.pop();
      return { ...slot, gems };
    });
    return canonical;
  } catch {
    return null;
  }
}

/**
 * Canonical loadout + spec fingerprint used for exact-duplicate detection.
 * Mirrors the pipeline duplicate check: local identity/timestamps/root notes and generated
 * nested ids are ignored; party content (including slot/nether notes), perks, anointments,
 * relics and card/guild targets are preserved.
 */
export function buildFingerprint(build: unknown): string {
  const canonical = canonicalForFingerprint(build);
  if (!canonical) return '';
  return stableSerialize(stripForFingerprint(canonical, true));
}

function fnv1a64Hex(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

/** Short deterministic build hash stored on local receipts for in-review duplicate blocking. */
export function buildSubmissionHash(build: unknown): string {
  const fp = buildFingerprint(build);
  return fp ? fnv1a64Hex(fp) : '';
}

/** Returns the approved Shared build matching the build content exactly, or null. */
export function findDuplicateSharedBuild(
  build: unknown,
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): SharedBuildLike | null {
  if (!build || !sharedBuilds) return null;
  const fingerprint = buildFingerprint(build);
  if (!fingerprint) return null;
  for (const record of sharedBuilds) {
    if (!record || !isRecord(record.build)) continue;
    if (buildFingerprint(record.build) === fingerprint) return record;
  }
  return null;
}

/** Returns a local in-review receipt with the same build fingerprint (excluding approved ones). */
export function findInReviewDuplicateReceipt(
  build: unknown,
  receipts: readonly SubmissionReceipt[] | null | undefined,
  sharedBuilds?: readonly SharedBuildLike[] | null,
): SubmissionReceipt | null {
  const hash = buildSubmissionHash(build);
  if (!hash || !receipts) return null;
  for (const receipt of receipts) {
    if (!receipt || receipt.buildHash !== hash) continue;
    if (receipt.status === 'declined') continue;
    if (findApprovedSharedBuildForReceipt(receipt, sharedBuilds ?? [])) continue;
    return receipt;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Saved-build submission status (row badge helper for Home / Workbench)
// ---------------------------------------------------------------------------
export interface SavedBuildSubmissionStatus {
  status: 'approved' | 'in-review' | 'needs-changes' | 'declined';
  label: 'Approved' | 'In review' | 'Needs changes' | 'Declined';
  receipt: SubmissionReceipt;
  sharedBuild: SharedBuildLike | null;
  slug: string | null;
  revision: number | null;
}

/**
 * Status of a saved build's latest submission for row badges:
 * approved when a matching receipt's submissionId resolves to a Shared build; otherwise the
 * newest receipt's stored status (In review / Needs changes / Declined). Null when never submitted.
 */
export function submissionStatusForSavedBuild(
  build: { id?: string | null } | string | null | undefined,
  receipts: readonly SubmissionReceipt[] | null | undefined,
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): SavedBuildSubmissionStatus | null {
  const id = typeof build === 'string' ? build : build && typeof build === 'object' ? build.id : null;
  if (!id || !receipts || receipts.length === 0) return null;
  const matching = receipts
    .filter((r): r is SubmissionReceipt => !!r && r.buildId === id)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  if (matching.length === 0) return null;
  for (const receipt of matching) {
    const shared = findApprovedSharedBuildForReceipt(receipt, sharedBuilds ?? []);
    if (shared) {
      const revisionRaw = shared.publishedRevision;
      return {
        status: 'approved',
        label: 'Approved',
        receipt,
        sharedBuild: shared,
        slug: sharedBuildRef(shared),
        revision: typeof revisionRaw === 'number' && Number.isFinite(revisionRaw) ? revisionRaw : null,
      };
    }
  }
  const latest = matching[0];
  if (latest.status === 'needs-changes') {
    return {
      status: 'needs-changes',
      label: 'Needs changes',
      receipt: latest,
      sharedBuild: null,
      slug: null,
      revision: null,
    };
  }
  if (latest.status === 'declined') {
    return {
      status: 'declined',
      label: 'Declined',
      receipt: latest,
      sharedBuild: null,
      slug: null,
      revision: null,
    };
  }
  return {
    status: 'in-review',
    label: 'In review',
    receipt: latest,
    sharedBuild: null,
    slug: null,
    revision: null,
  };
}

/** All receipts for one saved build id, newest first. */
export function receiptsForBuild(
  buildId: string | null | undefined,
  receipts: readonly SubmissionReceipt[] | null | undefined,
): SubmissionReceipt[] {
  if (!buildId || !receipts) return [];
  return receipts
    .filter((receipt) => !!receipt && receipt.buildId === buildId)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

// ---------------------------------------------------------------------------
// Clipboard
// ---------------------------------------------------------------------------
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy textarea copy below.
  }
  try {
    if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  } catch {
    // Ignore: the UI exposes a visible textarea fallback.
  }
  return false;
}

// ---------------------------------------------------------------------------
// Local draft metadata persistence (keeps metadata while editing in workbench)
// ---------------------------------------------------------------------------
export type SubmissionDraftMeta = Omit<SubmissionDraft, 'build'>;

function sanitizeDraftMeta(parsed: unknown): Partial<SubmissionDraftMeta> {
  if (!isRecord(parsed)) return {};
  {
    const out: Partial<SubmissionDraftMeta> = {};
    if (typeof parsed.credit === 'string') out.credit = parsed.credit.slice(0, 120);
    if (typeof parsed.title === 'string') out.title = parsed.title.slice(0, 140);
    if (isSubmissionStage(parsed.stage)) out.stage = parsed.stage;
    if (typeof parsed.rd === 'string') out.rd = parsed.rd.slice(0, 8);
    if (Array.isArray(parsed.tags)) out.tags = parsed.tags.filter(isSubmissionTag).slice(0, SUBMISSION_LIMITS.tagsMax);
    if (typeof parsed.summary === 'string') out.summary = parsed.summary.slice(0, 500);
    if (typeof parsed.strategy === 'string') out.strategy = parsed.strategy.slice(0, 6000);
    for (const field of SUBMISSION_COMMENTARY_FIELDS) {
      const value = parsed[field.key];
      if (typeof value === 'string') out[field.key] = value.slice(0, field.max * 2);
    }
    const rawWarnings = parsed.contentWarnings;
    if (Array.isArray(rawWarnings)) {
      out.contentWarnings = rawWarnings
        .filter((item): item is string => typeof item === 'string')
        .slice(0, 20)
        .map((item) => item.slice(0, SUBMISSION_LIMITS.contentWarningMaxLen * 2));
    }
    const rawSlotNotes = parsed.slotNotes;
    if (Array.isArray(rawSlotNotes)) {
      out.slotNotes = Array.from({ length: 6 }, (_, i) => {
        const item: unknown = rawSlotNotes[i];
        return typeof item === 'string' ? item.slice(0, SUBMISSION_LIMITS.slotNotesMax * 2) : '';
      });
    }
    if (typeof parsed.plannerUrl === 'string') out.plannerUrl = parsed.plannerUrl.slice(0, 600);
    if (typeof parsed.sourceUrl === 'string') out.sourceUrl = parsed.sourceUrl.slice(0, 600);
    if (typeof parsed.experimental === 'boolean') out.experimental = parsed.experimental;
    return out;
  }
}

export function loadDraftMeta(storage: ReceiptStorage | null = defaultReceiptStorage()): Partial<SubmissionDraftMeta> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SUBMIT_DRAFT_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeDraftMeta(JSON.parse(raw));
  } catch {
    return {};
  }
}

function serializeDraftMeta(meta: SubmissionDraftMeta): SubmissionDraftMeta {
  return {
    title: String(meta.title ?? '').slice(0, 140),
    credit: String(meta.credit ?? '').slice(0, 120),
    stage: isSubmissionStage(meta.stage) ? meta.stage : '',
    rd: String(meta.rd || '').slice(0, 8),
    tags: (meta.tags || []).filter(isSubmissionTag).slice(0, SUBMISSION_LIMITS.tagsMax),
    summary: String(meta.summary ?? '').slice(0, 500),
    strategy: String(meta.strategy ?? '').slice(0, 6000),
    turnOrder: (meta.turnOrder || '').slice(0, SUBMISSION_LIMITS.turnOrderMax * 2),
    macros: (meta.macros || '').slice(0, SUBMISSION_LIMITS.macrosMax * 2),
    statPriorities: (meta.statPriorities || '').slice(0, SUBMISSION_LIMITS.statPrioritiesMax * 2),
    matchups: (meta.matchups || '').slice(0, SUBMISSION_LIMITS.matchupsMax * 2),
    weakness: (meta.weakness || '').slice(0, SUBMISSION_LIMITS.weaknessMax * 2),
    whenToUse: (meta.whenToUse || '').slice(0, SUBMISSION_LIMITS.whenToUseMax * 2),
    gate: (meta.gate || '').slice(0, SUBMISSION_LIMITS.gateMax * 2),
    mandatory: (meta.mandatory || '').slice(0, SUBMISSION_LIMITS.mandatoryMax * 2),
    anointNotes: (meta.anointNotes || '').slice(0, SUBMISSION_LIMITS.anointNotesMax * 2),
    relicNotes: (meta.relicNotes || '').slice(0, SUBMISSION_LIMITS.relicNotesMax * 2),
    changelog: (meta.changelog || '').slice(0, SUBMISSION_LIMITS.changelogMax * 2),
    contentWarnings: (meta.contentWarnings || [])
      .filter((item): item is string => typeof item === 'string')
      .slice(0, 20)
      .map((item) => item.slice(0, SUBMISSION_LIMITS.contentWarningMaxLen * 2)),
    slotNotes: Array.from({ length: 6 }, (_, i) => (
      typeof meta.slotNotes?.[i] === 'string' ? meta.slotNotes[i].slice(0, SUBMISSION_LIMITS.slotNotesMax * 2) : ''
    )),
    plannerUrl: String(meta.plannerUrl ?? '').slice(0, 600),
    sourceUrl: String(meta.sourceUrl ?? '').slice(0, 600),
    experimental: meta.experimental === true,
  };
}

export function saveDraftMeta(meta: SubmissionDraftMeta, storage: ReceiptStorage | null = defaultReceiptStorage()): void {
  if (!storage) return;
  try {
    const safe = serializeDraftMeta(meta);
    storage.setItem(SUBMIT_DRAFT_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Non-fatal: draft metadata simply won't survive a reload.
  }
}

export function clearDraftMeta(storage: ReceiptStorage | null = defaultReceiptStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(SUBMIT_DRAFT_STORAGE_KEY, '{}');
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Per-build draft metadata (keyed by saved build id; drafts never bleed across builds)
// ---------------------------------------------------------------------------

function readDraftMap(storage: ReceiptStorage | null): Record<string, unknown> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SUBMIT_DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? { ...parsed } : {};
  } catch {
    return {};
  }
}

export function loadDraftMetaForBuild(
  buildId: string | null | undefined,
  storage: ReceiptStorage | null = defaultReceiptStorage(),
): Partial<SubmissionDraftMeta> {
  const id = typeof buildId === 'string' ? buildId.trim() : '';
  if (!id || !storage) return {};
  const map = readDraftMap(storage);
  return sanitizeDraftMeta(map[id]);
}

export function saveDraftMetaForBuild(
  buildId: string | null | undefined,
  meta: SubmissionDraftMeta,
  storage: ReceiptStorage | null = defaultReceiptStorage(),
): void {
  const id = typeof buildId === 'string' ? buildId.trim() : '';
  if (!id || !storage) return;
  try {
    const map = readDraftMap(storage);
    map[id] = serializeDraftMeta(meta);
    storage.setItem(SUBMIT_DRAFTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Non-fatal: this build's draft simply won't survive a reload.
  }
}

export function clearDraftMetaForBuild(
  buildId: string | null | undefined,
  storage: ReceiptStorage | null = defaultReceiptStorage(),
): void {
  const id = typeof buildId === 'string' ? buildId.trim() : '';
  if (!id || !storage) return;
  try {
    const map = readDraftMap(storage);
    if (!(id in map)) return;
    delete map[id];
    storage.setItem(SUBMIT_DRAFTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function clearAllDraftMetaForBuilds(storage: ReceiptStorage | null = defaultReceiptStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(SUBMIT_DRAFTS_STORAGE_KEY, '{}');
  } catch {
    // ignore
  }
}

export function draftMetaBuildIds(storage: ReceiptStorage | null = defaultReceiptStorage()): string[] {
  return Object.keys(readDraftMap(storage));
}

// ---------------------------------------------------------------------------
// Revision targeting + simple published-revision diff
// ---------------------------------------------------------------------------
export interface RevisionTarget {
  /** Stable target reference (approved shared slug, or record id). */
  ref: string;
  slug: string | null;
  sharedBuild: SharedBuildLike;
  receipt: SubmissionReceipt | null;
  /** Next revision number this submission will carry. */
  nextRevision: number;
  publishedRevision: number;
  title: string;
}

function revisionNumberForShared(shared: SharedBuildLike): number {
  const published = typeof shared.publishedRevision === 'number' && Number.isFinite(shared.publishedRevision)
    ? Math.floor(shared.publishedRevision)
    : 0;
  let historyMax = 0;
  if (Array.isArray(shared.revisionHistory)) {
    for (const entry of shared.revisionHistory) {
      const rev = entry && typeof entry.revision === 'number' && Number.isFinite(entry.revision) ? Math.floor(entry.revision) : 0;
      if (rev > historyMax) historyMax = rev;
    }
  }
  return Math.max(published, historyMax, 1);
}

function revisionTargetForShared(shared: SharedBuildLike, receipt: SubmissionReceipt | null): RevisionTarget {
  const published = revisionNumberForShared(shared);
  const slug = typeof shared.slug === 'string' && shared.slug.trim()
    ? shared.slug.trim()
    : (shared.id.startsWith('shared:') ? shared.id.slice('shared:'.length) : shared.id);
  return {
    ref: sharedBuildRef(shared),
    slug,
    sharedBuild: shared,
    receipt,
    nextRevision: published + 1,
    publishedRevision: published,
    title: typeof shared.name === 'string' && shared.name.trim() ? shared.name.trim() : (shared.build?.name ?? 'Shared build'),
  };
}

/** Every approved Shared build that can be chosen as an optional revision target (newest first). */
export function approvedRevisionTargets(
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
  receipts: readonly SubmissionReceipt[] | null | undefined = [],
): RevisionTarget[] {
  if (!sharedBuilds) return [];
  const list = [...sharedBuilds]
    .filter((s) => !!s && typeof s.id === 'string')
    .sort((a, b) => String(b.approvedAt ?? '').localeCompare(String(a.approvedAt ?? '')));
  return list.map((shared) => {
    const receipt = (receipts ?? []).find((r) => findApprovedSharedBuildForReceipt(r, [shared])) ?? null;
    return revisionTargetForShared(shared, receipt);
  });
}

/** Auto-detects the approved Shared build previously published from this saved build. */
export function detectBuildRevisionTarget(
  build: { id?: string | null } | string | null | undefined,
  receipts: readonly SubmissionReceipt[] | null | undefined,
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): RevisionTarget | null {
  const id = typeof build === 'string' ? build : build && typeof build === 'object' ? build.id : null;
  if (!id || !receipts || !sharedBuilds) return null;
  const matching = receipts
    .filter((r): r is SubmissionReceipt => !!r && r.buildId === id)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  for (const receipt of matching) {
    const shared = findApprovedSharedBuildForReceipt(receipt, sharedBuilds);
    if (shared) return revisionTargetForShared(shared, receipt);
  }
  return null;
}

/** Resolves a user-selected approved target (slug, ref or submission id) to a RevisionTarget. */
export function resolveRevisionTargetByRef(
  ref: string | null | undefined,
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
  receipts: readonly SubmissionReceipt[] | null | undefined = [],
): RevisionTarget | null {
  const key = (ref ?? '').trim().toLowerCase();
  if (!key || !sharedBuilds) return null;
  for (const shared of sharedBuilds) {
    if (!shared || typeof shared.id !== 'string') continue;
    const candidates = [
      shared.slug,
      shared.id,
      sharedBuildRef(shared),
      `shared:${sharedBuildRef(shared)}`,
      typeof shared.submissionId === 'string' ? shared.submissionId : null,
    ].filter((v): v is string => typeof v === 'string' && v.length > 0).map((v) => v.toLowerCase());
    if (candidates.includes(key)) {
      const receipt = (receipts ?? []).find((r) => findApprovedSharedBuildForReceipt(r, [shared])) ?? null;
      return revisionTargetForShared(shared, receipt);
    }
  }
  return null;
}

export interface SubmissionDiffInput {
  title?: string;
  credit?: string;
  stage?: string;
  rd?: string | number | null;
  tags?: readonly string[];
  summary?: string;
  strategy?: string;
  turnOrder?: string;
  macros?: string;
  statPriorities?: string;
}

export interface SubmissionDiffRow {
  field: 'title' | 'credit' | 'era' | 'summary' | 'strategy' | 'turnOrder' | 'macros' | 'statPriorities' | 'realmDepth' | 'tags' | 'roster';
  label: string;
  from: string;
  to: string;
  changed: boolean;
}

const EMPTY_DIFF_VALUE = '—';

function cleanDiffText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
}

function normalizeRdForDiff(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.floor(value);
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

function normalizeTagSet(tags: readonly string[] | null | undefined): string[] {
  return [...new Set((tags ?? []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))].sort();
}

function formatRosterLine(build: Build | null | undefined, index?: DataIndexes): string {
  if (!build || !Array.isArray(build.party)) return EMPTY_DIFF_VALUE;
  const names = build.party
    .filter((slot) => !!slot?.creatureId)
    .map((slot, i) => {
      const creature = slot.creatureId && index ? index.creatureById.get(slot.creatureId) : null;
      const name = creature?.name ?? slot.creatureId ?? `Slot ${i + 1}`;
      const fusion = slot.fusionId ? (index ? index.creatureById.get(slot.fusionId)?.name ?? slot.fusionId : slot.fusionId) : null;
      return fusion ? `${name} + ${fusion}` : name;
    });
  return names.length > 0 ? names.join(', ') : EMPTY_DIFF_VALUE;
}

/**
 * Simple field-by-field diff between a draft submission and a published revision.
 * Returns every tracked field with `changed`; callers usually show changed rows only.
 */
export function diffSubmissionAgainstShared(
  draft: SubmissionDiffInput,
  build: Build | null | undefined,
  shared: SharedBuildLike,
  index?: DataIndexes,
): SubmissionDiffRow[] {
  const rows: SubmissionDiffRow[] = [];
  const add = (
    field: SubmissionDiffRow['field'],
    label: string,
    fromRaw: unknown,
    toRaw: unknown,
    format: (v: unknown) => string = (v) => cleanDiffText(v) || EMPTY_DIFF_VALUE,
  ) => {
    const from = format(fromRaw);
    const to = format(toRaw);
    rows.push({ field, label, from: from || EMPTY_DIFF_VALUE, to: to || EMPTY_DIFF_VALUE, changed: from !== to });
  };
  add('title', 'Title', shared.name, draft.title);
  add('credit', 'Credit', shared.credit || shared.author, draft.credit);
  add('era', 'Era', shared.stage, draft.stage, (v) => (typeof v === 'string' && v.trim() ? submissionStageLabel(v.trim()) : 'Not stated'));
  add('summary', 'Short summary', shared.description, draft.summary);
  add('strategy', 'Strategy & game plan', shared.setup, draft.strategy);
  add('turnOrder', 'Turn order', shared.turnOrder, draft.turnOrder);
  add('macros', 'Macros', shared.macros, draft.macros);
  add('statPriorities', 'Stat priorities', shared.statPriorities, draft.statPriorities);
  add('realmDepth', 'Realm depth', shared.rd, normalizeRdForDiff(draft.rd), (v) => (typeof v === 'number' && Number.isFinite(v) ? `RD ${v}` : 'Not stated'));
  add(
    'tags',
    'Tags',
    Array.isArray(shared.tags) ? shared.tags : [],
    Array.isArray(draft.tags) ? draft.tags : [],
    (v) => {
      const tags = normalizeTagSet(Array.isArray(v) ? v as string[] : []);
      return tags.length > 0 ? tags.map((tag) => (SUBMISSION_TAG_LABELS as Record<string, string>)[tag] ?? tag).join(', ') : EMPTY_DIFF_VALUE;
    },
  );
  add('roster', 'Roster', shared.build, build, (v) => formatRosterLine(v as Build | null | undefined, index));
  return rows;
}

// ---------------------------------------------------------------------------
// Direct backend payload (POST /v1/atlas/submissions)
// ---------------------------------------------------------------------------
export interface AtlasSubmissionMetaPayload {
  title: string;
  credit: string;
  era: string;
  summary: string;
  strategy: string;
  turnOrder?: string;
  macros?: string;
  statPriorities?: string;
  tags?: string[];
  realmDepth?: number;
  supersedes?: string;
}

export type SubmissionMetaDraft = Pick<
  SubmissionDraft,
  'title' | 'credit' | 'stage' | 'rd' | 'tags' | 'summary' | 'strategy' | 'turnOrder' | 'macros' | 'statPriorities'
>;

/** Lean backend meta built from the Describe fields (optional values omitted when blank). */
export function buildAtlasSubmissionMeta(
  draft: SubmissionMetaDraft,
  options: { supersedes?: string | null } = {},
): AtlasSubmissionMetaPayload {
  const meta: AtlasSubmissionMetaPayload = {
    title: String(draft.title ?? '').trim(),
    credit: String(draft.credit ?? '').trim(),
    era: isSubmissionStage(draft.stage) ? draft.stage : String(draft.stage ?? '').trim(),
    summary: String(draft.summary ?? '').replace(/\r\n?/g, '\n').trim(),
    strategy: String(draft.strategy ?? '').replace(/\r\n?/g, '\n').trim(),
  };
  const turnOrder = normalizeCommentaryText(draft.turnOrder);
  if (turnOrder) meta.turnOrder = turnOrder;
  const macros = normalizeCommentaryText(draft.macros);
  if (macros) meta.macros = macros;
  const statPriorities = normalizeCommentaryText(draft.statPriorities);
  if (statPriorities) meta.statPriorities = statPriorities;
  const tags = (Array.isArray(draft.tags) ? draft.tags : []).filter(isSubmissionTag).slice(0, SUBMISSION_LIMITS.tagsMax);
  if (tags.length > 0) meta.tags = tags;
  const rd = normalizeRd(draft.rd).value;
  if (rd != null) meta.realmDepth = rd;
  const supersedes = (options.supersedes ?? '').trim();
  if (supersedes) meta.supersedes = supersedes;
  return meta;
}

/** Builds the direct backend request body `{ build, meta }` (optionally for a revision). */
export function buildAtlasSubmissionRequest(
  draft: SubmissionMetaDraft,
  canonicalBuild: Build,
  options: { supersedes?: string | null } = {},
): { build: Build; meta: AtlasSubmissionMetaPayload } {
  return {
    build: canonicalBuild,
    meta: buildAtlasSubmissionMeta(draft, options),
  };
}
