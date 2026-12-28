/**
 * Macro import/export wiring helpers (Workstream L UI).
 *
 * Pure helpers shared by the MacroBuilder import panel, the Home import modal and the
 * standalone `#/macro/import/SAM1…` route: parse pasted Copy-Macro text or a SAM1 share
 * code/link into a preview (per-line OK/unresolved), append macros to a build respecting
 * the count/name/line caps, and parse the import hash route. Browser-only file download
 * is guarded so the module stays importable in Node tests.
 */
import type { Build, DataIndexes, MacroDef, MacroLineDef } from './types';
import { decodeMacroShare, MACRO_SHARE_PREFIX } from './macroShare';
import { formatMacroText, parseMacroText, type ParsedMacroLine } from './macroText';
import {
  MACRO_MAX_COUNT, MACRO_MAX_LINES, MACRO_NAME_MAX, newMacroId, normalizeMacroName,
  renderMacroLine, sanitizeMacroLine, type MacroRenderContext,
} from './macros';
import { macroDefaultName } from '../data/macroReference';

export interface MacroImportBlock {
  index: number;
  name: string;
  lines: ParsedMacroLine[];
  /** Importable macro for this block (null when nothing usable parsed). */
  macro: MacroDef | null;
  source: 'share' | 'text';
}

export interface MacroImportPreview {
  kind: 'share' | 'text' | 'empty';
  source: string;
  blocks: MacroImportBlock[];
  macros: MacroDef[];
  unresolved: ParsedMacroLine[];
  counts: { macros: number; lines: number; ok: number; unresolved: number };
  errors: string[];
  warnings: string[];
  /** Fatal/empty input problem (e.g. invalid/truncated SAM1 code). */
  error?: string;
}

/** True when the pasted text is a SAM1 share code, hash link or full share URL. */
export function isMacroShareText(raw: string): boolean {
  const text = String(raw ?? '').trim();
  if (!text) return false;
  if (text.startsWith(MACRO_SHARE_PREFIX)) return true;
  if (text.includes('#/macro/import/')) return true;
  if (text.includes(`?code=${MACRO_SHARE_PREFIX}`) || text.includes(`&code=${MACRO_SHARE_PREFIX}`)) return true;
  return false;
}

function emptyCounts(): MacroImportPreview['counts'] {
  return { macros: 0, lines: 0, ok: 0, unresolved: 0 };
}

/**
 * Parse a macro import source (SAM1 share code/link or Copy-Macro text) into an editable
 * preview. Share codes are validated by the shared sanitizer; text input reports per-line
 * OK/unresolved results and never guesses unknown wording.
 */
export function parseMacroImport(raw: string, ctx?: MacroRenderContext | null): MacroImportPreview {
  const source = typeof raw === 'string' ? raw : '';
  const trimmed = source.trim();
  if (!trimmed) {
    return {
      kind: 'empty', source, blocks: [], macros: [], unresolved: [], counts: emptyCounts(), errors: [], warnings: [],
    };
  }

  if (isMacroShareText(trimmed)) {
    const decoded = decodeMacroShare(trimmed);
    if (decoded.error) {
      return {
        kind: 'share', source, blocks: [], macros: [], unresolved: [], counts: emptyCounts(),
        errors: [], warnings: decoded.warnings, error: decoded.error,
      };
    }
    const blocks: MacroImportBlock[] = decoded.macros.map((macro, index) => {
      const lines: ParsedMacroLine[] = macro.lines.map((line, lineIndex) => {
        const rendered = renderMacroLine(line, ctx);
        if (rendered.complete) {
          return {
            lineNumber: lineIndex + 2,
            raw: rendered.text,
            status: 'ok',
            line,
            text: rendered.text,
          };
        }
        return {
          lineNumber: lineIndex + 2,
          raw: rendered.text,
          status: 'unresolved',
          line,
          error: `Needs ${rendered.missing.join(', ')} to match the in-game wording.`,
        };
      });
      return {
        index,
        name: macro.name,
        lines,
        // Shared codes preserve incomplete planning lines; text imports skip unresolved lines.
        macro,
        source: 'share',
      };
    });
    const allLines = blocks.flatMap((block) => block.lines);
    const ok = allLines.filter((line) => line.status === 'ok').length;
    return {
      kind: 'share',
      source,
      blocks,
      macros: decoded.macros,
      unresolved: allLines.filter((line) => line.status === 'unresolved'),
      counts: {
        macros: blocks.length,
        lines: allLines.length,
        ok,
        unresolved: allLines.length - ok,
      },
      errors: [],
      warnings: decoded.warnings,
    };
  }

  const parsed = parseMacroText(trimmed, ctx);
  const blocks: MacroImportBlock[] = parsed.blocks.map((block) => ({
    index: block.index,
    name: block.name,
    lines: block.lines,
    macro: block.macro && parsed.macros.includes(block.macro) ? block.macro : null,
    source: 'text',
  }));
  return {
    kind: 'text',
    source,
    blocks,
    macros: parsed.macros,
    unresolved: parsed.unresolved,
    counts: parsed.counts,
    errors: parsed.errors,
    warnings: [],
  };
}

/** Importable macros from a preview in block order, applying editable name overrides by block index. */
export function previewMacrosWithNames(preview: MacroImportPreview, names: Record<number, string> = {}): MacroDef[] {
  const out: MacroDef[] = [];
  for (const block of preview.blocks) {
    if (!block.macro) continue;
    const override = names[block.index];
    out.push(override !== undefined && override !== block.macro.name ? { ...block.macro, name: override } : block.macro);
  }
  return out;
}

/**
 * Append parsed macros to a build with fresh ids, respecting the per-build macro cap, the
 * 60-character name cap and the 20-line cap. `names` overrides block names by index (used
 * by the editable preview). Returns the original build when nothing could be added.
 */
export function appendMacrosToBuild(
  build: Build,
  macros: readonly MacroDef[],
  options: { names?: Record<number, string> } = {},
): { build: Build; added: MacroDef[]; skipped: number; error?: string } {
  const existing = build.macros ?? [];
  const capacity = Math.max(0, MACRO_MAX_COUNT - existing.length);
  if (macros.length === 0) {
    return { build, added: [], skipped: 0, error: 'No resolved macro lines to import.' };
  }
  if (capacity === 0) {
    return {
      build,
      added: [],
      skipped: macros.length,
      error: `This build already has ${MACRO_MAX_COUNT} macros (the maximum). Delete one before importing another.`,
    };
  }
  const added: MacroDef[] = [];
  for (let i = 0; i < macros.length && added.length < capacity; i += 1) {
    const source = macros[i]!;
    const rawName = options.names?.[i] ?? source.name;
    const name = normalizeMacroName(rawName) || normalizeMacroName(source.name) || macroDefaultName(existing.length + added.length + 1);
    const lines: MacroLineDef[] = [];
    for (const rawLine of (source.lines ?? []).slice(0, MACRO_MAX_LINES)) {
      const clean = sanitizeMacroLine(rawLine);
      if (clean) lines.push(clean);
    }
    let id = newMacroId();
    while (existing.some((macro) => macro.id === id) || added.some((macro) => macro.id === id)) id = newMacroId();
    added.push({ id, name: name.slice(0, MACRO_NAME_MAX), lines });
  }
  const skipped = macros.length - added.length;
  if (added.length === 0) {
    return { build, added: [], skipped, error: 'No valid macros could be added to this build.' };
  }
  return { build: { ...build, macros: [...existing, ...added] }, added, skipped };
}

/** Safe `.txt` filename for a macro export. */
export function macroImportFilename(name: string): string {
  const slug = String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `siralim-macro-${slug || 'macro'}.txt`;
}

/** Browser-only plain-text download helper (guarded for SSR/tests). */
export function downloadTextFile(filename: string, text: string, mime = 'text/plain;charset=utf-8'): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Hash-route path for importing a share code, optionally targeting a saved build. */
export function macroImportHash(code: string, buildId?: string | null): string {
  const clean = String(code ?? '').trim();
  const base = `#/macro/import/${clean}`;
  return buildId ? `${base}?build=${encodeURIComponent(buildId)}` : base;
}

export interface MacroImportRoute {
  code: string;
  buildId: string | null;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Parse a hash location for macro import:
 *   `#/macro/import/SAM1…` (optional `?build=<id>`)
 *   `#/build/<id>/macro/import/SAM1…`
 * Returns null for any other route. The code itself is returned decoded; validation stays
 * with `decodeMacroShare`.
 */
export function parseMacroImportHash(hash: string): MacroImportRoute | null {
  const raw = String(hash ?? '').trim();
  if (!raw) return null;
  let route = raw.startsWith('#') ? raw.slice(1) : raw;
  if (!route.startsWith('/')) return null;
  let query = '';
  const qIndex = route.indexOf('?');
  if (qIndex >= 0) {
    query = route.slice(qIndex + 1);
    route = route.slice(0, qIndex);
  }
  const params = new URLSearchParams(query);
  const buildFromQuery = params.get('build');
  const buildMatch = /^\/build\/([^/]+)\/macro\/import\/([^/]+)\/?$/.exec(route);
  if (buildMatch) {
    return { code: safeDecode(buildMatch[2]!), buildId: safeDecode(buildMatch[1]!) };
  }
  const match = /^\/macro\/import\/([^/]+)\/?$/.exec(route);
  if (!match) return null;
  return { code: safeDecode(match[1]!), buildId: buildFromQuery ? buildFromQuery : null };
}

/** Format macros for Copy Macro text / .txt download. */
export function macroExportText(macros: readonly MacroDef[], ctx?: MacroRenderContext | null): string {
  return formatMacroText(macros, ctx);
}

/** Re-exported for tests/tools that build import previews without importing core modules. */
export type { MacroLineDef };
export type MacroImportContext = MacroRenderContext & { index?: DataIndexes | null };
