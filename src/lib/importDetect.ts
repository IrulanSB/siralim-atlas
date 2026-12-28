/**
 * Import input detection for the Home import modal / global paste target (Workstream L).
 *
 * Pure precedence rules shared by the modal UI and tests. Existing build flows stay on
 * `decodeBuild`; this only classifies what the user pasted so the modal can route to the
 * Planner preview, macro preview, Siralim in-game export preview, or build flow. Order:
 *   1. Siralim Planner link / bare ?b= query
 *   2. SAM1 macro share code or #/macro/import/SAM1… link
 *   3. build share code (SA1… / #/import/…) or JSON
 *   4. Copy-Macro text (name line, then lines starting with the verbatim "If " label)
 *   5. Siralim in-game export text (CHARACTER/CREATURES headers, or Spell Gems: + Innate Trait:)
 *   6. anything else multiline (e.g. copied in-game guide text) → guidance
 */
import { MACRO_LABELS, MACRO_TEST_GROUPS } from '../data/macroReference';
import { MACRO_SHARE_PREFIX } from './macroShare';
import { parseSiralimPlannerLink, type PlannerImportPreview } from './siralimPlannerImport';
import { looksLikeSiralimExportInput } from './siralimExport';

export { looksLikeSiralimExportInput } from './siralimExport';

/** Static leading text of each captured test group ("this creature", "any ally", "ally (", …). */
const MACRO_GROUP_PREFIXES = MACRO_TEST_GROUPS
  .map((group) => group.template.split('{')[0]!.trimEnd() || group.template)
  .sort((a, b) => b.length - a.length);

/** True when a line has the verbatim Copy-Macro shape: "If <test group> …, <action>" (not guide prose). */
export function looksLikeMacroCommandLine(line: string): boolean {
  const prefix = `${MACRO_LABELS.if.text} `;
  const trimmed = String(line ?? '').trim();
  if (!trimmed.startsWith(prefix) || !trimmed.includes(', ')) return false;
  const body = trimmed.slice(prefix.length);
  return MACRO_GROUP_PREFIXES.some((groupPrefix) => body.startsWith(groupPrefix));
}

export type ImportInputKind =
  | 'empty'
  | 'planner'
  | 'macro-share'
  | 'build-json'
  | 'build-code'
  | 'macro-text'
  | 'siralim-export'
  | 'in-game-text'
  | 'unknown';

export interface ImportInputDetection {
  kind: ImportInputKind;
}

const PLANNER_HOST_RE = /^https?:\/\/(?:www\.)?berated-bert\.github\.io\/siralim-planner(?:[/?#]|$)/i;

/** True when raw text targets Siralim Planner (valid link/query or a malformed Planner attempt). */
export function looksLikeSiralimPlannerInput(raw: string): boolean {
  const text = String(raw ?? '').trim();
  if (!text) return false;
  if (parseSiralimPlannerLink(text).ok) return true;
  if (PLANNER_HOST_RE.test(text)) return true;
  if (/^\?b=/.test(text) || /^b=/.test(text) || /[?&]b=[a-z0-9_]+/i.test(text) && /^(?:\?|[a-z]+=)/i.test(text)) return true;
  return false;
}

/** True when raw text is a macro share code/link (SAM1…, #/macro/import/SAM1…). */
export function looksLikeMacroShareInput(raw: string): boolean {
  const text = String(raw ?? '').trim();
  if (!text) return false;
  if (text.startsWith(MACRO_SHARE_PREFIX)) return true;
  if (text.includes('#/macro/import/')) return true;
  return text.includes(`code=${MACRO_SHARE_PREFIX}`);
}

/** True when raw text is a build share code/link (SA1… or #/import/…). */
export function looksLikeBuildShareInput(raw: string): boolean {
  const text = String(raw ?? '').trim();
  if (!text) return false;
  return text.startsWith('SA1') || text.includes('#/import/');
}

/** Classify pasted import text for the Home modal. */
export function detectImportInput(raw: string): ImportInputDetection {
  const text = String(raw ?? '').trim();
  if (!text) return { kind: 'empty' };

  if (looksLikeSiralimPlannerInput(text)) return { kind: 'planner' };
  if (looksLikeMacroShareInput(text)) return { kind: 'macro-share' };
  if (text.startsWith('{')) return { kind: 'build-json' };
  if (looksLikeBuildShareInput(text)) return { kind: 'build-code' };

  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  if (lines.length >= 2) {
    const first = lines[0]!;
    const hasCommand = lines.slice(1).some(looksLikeMacroCommandLine);
    if (!looksLikeMacroCommandLine(first) && hasCommand) return { kind: 'macro-text' };
  }
  // In-game export paste: section headers or the creature labels. Checked after macro flow
  // so Copy-Macro text keeps precedence; malformed/non-export prose falls through below.
  if (looksLikeSiralimExportInput(text)) return { kind: 'siralim-export' };
  if (lines.length >= 2) return { kind: 'in-game-text' };
  return { kind: 'unknown' };
}

/** Draft name for a Planner import: `Planner import — <Spec>`. */
export function plannerImportBuildName(preview: Pick<PlannerImportPreview, 'specializationName'> | null | undefined): string {
  const spec = preview?.specializationName?.trim();
  return `Planner import — ${spec || 'Unknown spec'}`;
}
