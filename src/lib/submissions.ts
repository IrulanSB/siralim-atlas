import { makeEmptyArtifact, makeEmptyNether, validateBuild } from './build';
import { decodeBuild } from './codec';
import type {
  AppData, Build, DataIndexes, GemPlan, PartySlot, RelicPlan, ValidationIssue,
} from './types';

// ---------------------------------------------------------------------------
// Public constants (mirrored by pipeline/approve_submission.py)
// ---------------------------------------------------------------------------
export const ATLAS_REPO = 'IrulanSB/siralim-atlas';
export const PLANNER_URL_HOST = 'berated-bert.github.io';
export const PLANNER_URL_PATH = '/siralim-planner';
export const FORBIDDEN_PROVIDER_RE = /rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium/i;
export const SUBMISSION_FORMAT = 'siralim-atlas-submission';
export const SUBMISSION_FORMAT_VERSION = 1;
export const SUBMISSION_LICENSE = 'cc-by-4.0';
export const SUBMISSION_LICENSE_LABEL = 'CC BY 4.0';
export const SUBMISSION_TEMPLATE = 'submit-build.yml';
export const RECEIPTS_STORAGE_KEY = 'siralim-atlas.submissions.v1';
export const SUBMIT_DRAFT_STORAGE_KEY = 'siralim-atlas.submit-draft.v1';
export const MAX_RECEIPTS = 100;

export const SUBMISSION_LIMITS = {
  titleMin: 3,
  titleMax: 70,
  creditMin: 2,
  creditMax: 60,
  summaryMin: 20,
  summaryMax: 160,
  strategyMin: 80,
  strategyMax: 4000,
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
  license: typeof SUBMISSION_LICENSE;
  licenseAccepted: true;
  declarationAccepted: true;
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
  plannerUrl: string;
  sourceUrl: string;
  experimental: boolean;
  declarationAccepted: boolean;
  licenseAccepted: boolean;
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
  | 'plannerUrl'
  | 'sourceUrl'
  | 'declaration'
  | 'license'
  | 'size';

export interface SubmissionBlocker {
  field: SubmissionFieldKey;
  message: string;
}

export interface SubmissionValidation {
  ok: boolean;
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
// Identification, slugging, issue URL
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

export function githubIssueUrl(repo: string = ATLAS_REPO, title?: string): string {
  const base = `https://github.com/${repo}/issues/new?template=${SUBMISSION_TEMPLATE}`;
  const t = (title || '').trim();
  return t ? `${base}&title=${encodeURIComponent(t)}` : base;
}

export function formatPacketForIssue(packet: SubmissionPacket): string {
  return '```json\n' + JSON.stringify(packet, null, 2) + '\n```';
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
    const gems: GemPlan[] = gemsIn.map((g) => {
      const gm: Record<string, unknown> = isRecord(g) ? g : {};
      const propsIn = Array.isArray(gm.propertyIds) ? gm.propertyIds : [];
      return {
        spellId: cleanNullableId(gm.spellId),
        tier: finiteNumber(gm.tier, 1),
        propertyIds: [0, 1, 2].map((pi) => cleanNullableId(propsIn[pi])),
      };
    });
    return {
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
  // Note: legacy origin/community fields are intentionally dropped. The Shared builds
  // builder rejects legacy community references, so canonical packets stay standalone.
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
    plannerUrl: '',
    sourceUrl: '',
    experimental: false,
    declarationAccepted: false,
    licenseAccepted: false,
  };
}

function checkTextField(
  field: SubmissionFieldKey,
  label: string,
  raw: unknown,
  min: number,
  max: number,
  singleLine: boolean,
  addBlocker: (field: SubmissionFieldKey, message: string) => void,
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

function validateBuildNotes(build: Build, addBlocker: (field: SubmissionFieldKey, message: string) => void): void {
  const texts: { label: string; text: string }[] = [{ label: 'Build notes', text: build.notes }];
  build.party.forEach((slot, i) => {
    if (slot.notes) texts.push({ label: `Slot ${i + 1} notes`, text: slot.notes });
    if (slot.nether.note) texts.push({ label: `Slot ${i + 1} Nether notes`, text: slot.nether.note });
  });
  for (const { label, text } of texts) {
    const problem = publicTextProblem(text);
    if (problem) addBlocker('build', `${label} ${problem}.`);
  }
}

export function validateSubmissionDraft(draft: SubmissionDraft, data: AppData, index: DataIndexes): SubmissionValidation {
  const fieldErrors: Partial<Record<SubmissionFieldKey, string>> = {};
  const blockers: SubmissionBlocker[] = [];
  const addBlocker = (field: SubmissionFieldKey, message: string) => {
    blockers.push({ field, message });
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
    addBlocker('build', 'Choose a saved build or load an Atlas share code, link, or JSON export.');
  } else {
    canonicalBuild = canonicalizeBuildForSubmission(draft.build);
    creatures = canonicalBuild.party.filter((s) => !!s.creatureId).length;
    buildIssues = validateBuild(canonicalBuild, data, index);
    errorCount = buildIssues.filter((i) => i.severity === 'error').length;
    warningCount = buildIssues.filter((i) => i.severity === 'warning').length;
    infoCount = buildIssues.filter((i) => i.severity === 'info').length;
    for (const issue of buildIssues) {
      if (issue.severity === 'error') addBlocker('build', issue.message);
    }
    if (errorCount > 0) {
      fieldErrors.build = `${errorCount} legality error${errorCount === 1 ? '' : 's'} in the selected build. Open the workbench to fix ${errorCount === 1 ? 'it' : 'them'}.`;
    }
    if (creatures !== 6) {
      addBlocker('build', `Party has ${creatures} of 6 creatures. Fill all six party slots before submitting.`);
    }
    validateBuildNotes(canonicalBuild, addBlocker);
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
  const strategy = checkTextField('strategy', 'Strategy notes', draft.strategy, SUBMISSION_LIMITS.strategyMin, SUBMISSION_LIMITS.strategyMax, false, addBlocker);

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

  if (draft.declarationAccepted !== true) {
    addBlocker('declaration', 'Confirm the ownership and credit declaration.');
  }
  if (draft.licenseAccepted !== true) {
    addBlocker('license', 'Accept the CC BY 4.0 credit and license terms.');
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
      strategy: strategy || 'x',
      license: SUBMISSION_LICENSE,
      licenseAccepted: true,
      declarationAccepted: true,
      experimental: draft.experimental === true,
      ...(plannerUrl ? { plannerUrl } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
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
      addBlocker('size', `Submission packet is too large (${bytes} bytes; limit ${SUBMISSION_LIMITS.packetMaxBytes}). Shorten build notes or remove detailed slot notes.`);
    }
  }

  return {
    ok: blockers.length === 0 && errorCount === 0 && !!canonicalBuild,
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
): BuildPacketResult {
  const validation = validateSubmissionDraft(draft, data, index);
  if (!validation.ok || !validation.canonicalBuild) return { ok: false, packet: null, validation };

  const now = options.now ?? new Date();
  const rd = normalizeRd(draft.rd).value;
  const tags = (draft.tags as SubmissionTag[]).filter(isSubmissionTag);
  const plannerUrl = typeof draft.plannerUrl === 'string' && draft.plannerUrl.trim() ? checkPlannerUrl(draft.plannerUrl, 'Planner link').url : undefined;
  const sourceUrl = typeof draft.sourceUrl === 'string' && draft.sourceUrl.trim() ? checkPublicUrl(draft.sourceUrl, 'Source URL').url : undefined;

  const content: SubmissionContent = {
    title: String(draft.title).trim(),
    credit: String(draft.credit).trim(),
    stage: draft.stage as SubmissionStage,
    rd,
    tags: [...tags],
    summary: String(draft.summary).replace(/\r\n?/g, '\n').trim(),
    strategy: String(draft.strategy).replace(/\r\n?/g, '\n').trim(),
    license: SUBMISSION_LICENSE,
    licenseAccepted: true,
    declarationAccepted: true,
    experimental: draft.experimental === true,
    ...(plannerUrl ? { plannerUrl } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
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
// Source input resolution (Saved build share codes / links / JSON; no Planner decode)
// ---------------------------------------------------------------------------
export type SubmissionSourceKind = 'json' | 'share-code' | 'share-link' | 'unknown';

export interface SubmissionSourceResult {
  build: Build | null;
  kind: SubmissionSourceKind;
  error?: string;
}

export function resolveSubmissionSource(input: string, data?: AppData, index?: DataIndexes): SubmissionSourceResult {
  const raw = (input || '').trim();
  if (!raw) return { build: null, kind: 'unknown', error: 'Paste an Atlas share code, share link, or JSON export first.' };
  const kind: SubmissionSourceKind = raw.startsWith('{')
    ? 'json'
    : /#\/import\//.test(raw) || /[?&]code=/.test(raw)
      ? 'share-link'
      : /^SA1/.test(raw)
        ? 'share-code'
        : 'unknown';
  if (/^https?:\/\//i.test(raw) && /siralim-planner/i.test(raw)) {
    return {
      build: null,
      kind: 'unknown',
      error: 'Siralim Planner links are accepted only as provenance in the Planner link field. Paste an Atlas share code, Atlas share link, or Atlas JSON export here.',
    };
  }
  if (/^https?:\/\//i.test(raw) && kind === 'unknown') {
    return {
      build: null,
      kind: 'unknown',
      error: 'That link is not an Atlas share link. Paste an Atlas SA1… link, share code, or JSON export; Planner or source links belong in the provenance fields.',
    };
  }
  const result = decodeBuild(raw, data, index);
  if (!result.build) return { build: null, kind, error: result.error ?? 'That build could not be read.' };
  return { build: result.build, kind };
}

// ---------------------------------------------------------------------------
// Local receipts (localStorage; SSR/test safe)
// ---------------------------------------------------------------------------
export interface SubmissionReceipt {
  id: string;
  title: string;
  slugHint: string;
  buildId?: string;
  createdAt: string;
  issueUrl?: string;
  status?: 'in-review' | 'approved';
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

function normalizeReceipt(raw: unknown): SubmissionReceipt | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 64) : '';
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
  if (typeof raw.issueUrl === 'string' && raw.issueUrl.trim()) {
    const check = checkIssueUrl(raw.issueUrl);
    if (check.ok && check.url) out.issueUrl = check.url;
  }
  if (raw.status === 'approved' || raw.status === 'in-review') out.status = raw.status;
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

export function loadReceipts(storage: ReceiptStorage | null = defaultReceiptStorage()): SubmissionReceipt[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECEIPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeReceipts(parsed);
  } catch {
    return [];
  }
}

export function saveReceipts(list: SubmissionReceipt[], storage: ReceiptStorage | null = defaultReceiptStorage()): SubmissionReceipt[] {
  const clean = normalizeReceipts(Array.isArray(list) ? list : []);
  if (storage) {
    try {
      storage.setItem(RECEIPTS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Quota/unavailable storage must never break the flow; callers keep the in-memory list.
    }
  }
  return clean;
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

export function updateReceipt(
  id: string,
  patch: Partial<Pick<SubmissionReceipt, 'issueUrl' | 'status' | 'title' | 'slugHint' | 'buildId'>>,
  storage: ReceiptStorage | null = defaultReceiptStorage(),
): SubmissionReceipt[] {
  const current = loadReceipts(storage);
  const next = current.map((r) => {
    if (r.id !== id) return r;
    const merged: Record<string, unknown> = { ...r, ...patch, id: r.id };
    if (patch.issueUrl === '') delete merged.issueUrl;
    return normalizeReceipt(merged) ?? r;
  });
  return saveReceipts(next, storage);
}

export function removeReceipt(id: string, storage: ReceiptStorage | null = defaultReceiptStorage()): SubmissionReceipt[] {
  return saveReceipts(loadReceipts(storage).filter((r) => r.id !== id), storage);
}

export function receiptFromPacket(
  packet: SubmissionPacket,
  options: { buildId?: string; slugHint?: string; issueUrl?: string } = {},
): SubmissionReceipt {
  const receipt: SubmissionReceipt = {
    id: packet.submissionId,
    title: packet.content.title,
    slugHint: options.slugHint || slugifySubmission(packet.content.title) || 'shared-build',
    createdAt: packet.submittedAt,
    status: 'in-review',
  };
  if (options.buildId) receipt.buildId = options.buildId;
  if (options.issueUrl) {
    const check = checkIssueUrl(options.issueUrl);
    if (check.ok && check.url) receipt.issueUrl = check.url;
  }
  return receipt;
}

// ---------------------------------------------------------------------------
// Shared builds matching (submissionId links a local receipt to an approved build)
// ---------------------------------------------------------------------------
export interface SharedBuildLike {
  id: string;
  slug?: string;
  name?: string;
  submissionId?: string;
  [key: string]: unknown;
}

/** Safely reads AppData.sharedBuilds regardless of whether the shard is present. */
export function sharedBuildsList(data: unknown): SharedBuildLike[] {
  const lib = isRecord(data) ? data.sharedBuilds : null;
  const builds = isRecord(lib) && Array.isArray(lib.builds) ? lib.builds : [];
  return builds.filter((b): b is SharedBuildLike => isRecord(b) && typeof b.id === 'string');
}

export function findApprovedSharedBuildForReceipt(
  receipt: Pick<SubmissionReceipt, 'id'> | null | undefined,
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): SharedBuildLike | null {
  const id = receipt?.id;
  if (!id || !sharedBuilds) return null;
  return sharedBuilds.find((b) => b && typeof b.submissionId === 'string' && b.submissionId === id) ?? null;
}

/** Map of receipt id -> approved shared build, matched strictly by submissionId. */
export function findApprovedSharedBuildForReceipts(
  receipts: readonly SubmissionReceipt[],
  sharedBuilds: readonly SharedBuildLike[] | null | undefined,
): Map<string, SharedBuildLike> {
  const bySubmission = new Map<string, SharedBuildLike>();
  if (sharedBuilds) {
    for (const b of sharedBuilds) {
      if (b && typeof b.submissionId === 'string' && !bySubmission.has(b.submissionId)) bySubmission.set(b.submissionId, b);
    }
  }
  const out = new Map<string, SharedBuildLike>();
  for (const r of receipts) {
    const match = bySubmission.get(r.id);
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

/** Internal app href for a shared build (Builds page query; safe if the page ignores it). */
export function sharedBuildViewHref(build: SharedBuildLike): string {
  return `#/?shared=${encodeURIComponent(sharedBuildRef(build))}`;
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

export function loadDraftMeta(storage: ReceiptStorage | null = defaultReceiptStorage()): Partial<SubmissionDraftMeta> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SUBMIT_DRAFT_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const out: Partial<SubmissionDraftMeta> = {};
    if (typeof parsed.credit === 'string') out.credit = parsed.credit.slice(0, 120);
    if (typeof parsed.title === 'string') out.title = parsed.title.slice(0, 140);
    if (isSubmissionStage(parsed.stage)) out.stage = parsed.stage;
    if (typeof parsed.rd === 'string') out.rd = parsed.rd.slice(0, 8);
    if (Array.isArray(parsed.tags)) out.tags = parsed.tags.filter(isSubmissionTag).slice(0, SUBMISSION_LIMITS.tagsMax);
    if (typeof parsed.summary === 'string') out.summary = parsed.summary.slice(0, 500);
    if (typeof parsed.strategy === 'string') out.strategy = parsed.strategy.slice(0, 6000);
    if (typeof parsed.plannerUrl === 'string') out.plannerUrl = parsed.plannerUrl.slice(0, 600);
    if (typeof parsed.sourceUrl === 'string') out.sourceUrl = parsed.sourceUrl.slice(0, 600);
    if (typeof parsed.experimental === 'boolean') out.experimental = parsed.experimental;
    // Declarations and license acceptance are intentionally never restored from storage;
    // they must be confirmed fresh for each submission.
    return out;
  } catch {
    return {};
  }
}

export function saveDraftMeta(meta: SubmissionDraftMeta, storage: ReceiptStorage | null = defaultReceiptStorage()): void {
  if (!storage) return;
  try {
    const safe: SubmissionDraftMeta = {
      title: meta.title.slice(0, 140),
      credit: meta.credit.slice(0, 120),
      stage: isSubmissionStage(meta.stage) ? meta.stage : '',
      rd: String(meta.rd || '').slice(0, 8),
      tags: (meta.tags || []).filter(isSubmissionTag).slice(0, SUBMISSION_LIMITS.tagsMax),
      summary: meta.summary.slice(0, 500),
      strategy: meta.strategy.slice(0, 6000),
      plannerUrl: meta.plannerUrl.slice(0, 600),
      sourceUrl: meta.sourceUrl.slice(0, 600),
      experimental: meta.experimental === true,
      // Never persist declaration/license acceptance; the UI always asks fresh.
      declarationAccepted: false,
      licenseAccepted: false,
    };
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
