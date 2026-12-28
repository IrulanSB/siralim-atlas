/**
 * Macro share codes (Workstream L).
 *
 * Uses the same LZString URI-component codec approach as build share codes (`codec.ts`),
 * with a distinct `SAM1` prefix so macro codes can never be mistaken for build codes.
 * Future surfaces: MacroBuilder copy/share, Home Import and the
 * `#/macro/import/SAM1…` link route.
 */
import LZString from 'lz-string';
import type { MacroDef } from './types';
import { MACRO_MAX_COUNT, sanitizeMacros } from './macros';

export const MACRO_SHARE_PREFIX = 'SAM1';

export interface MacroShareDecodeResult {
  macros: MacroDef[];
  error?: string;
  warnings: string[];
}

export interface MacroSharePayload {
  v: 1;
  macros: MacroDef[];
}

function normalizeList(input: MacroDef | readonly MacroDef[]): readonly MacroDef[] {
  if (Array.isArray(input)) return input as readonly MacroDef[];
  return [input as MacroDef];
}

/** Encode one macro or a list of macros into an `SAM1…` share code. */
export function encodeMacroShare(input: MacroDef | readonly MacroDef[]): string {
  const rawList = normalizeList(input);
  const clean = sanitizeMacros(rawList);
  if (!clean || clean.length === 0) throw new Error('There are no valid macros to share.');
  const payload: MacroSharePayload = { v: 1, macros: clean.slice(0, MACRO_MAX_COUNT) };
  return MACRO_SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify(payload));
}

/** Pure hash-route path for a share code (`#/macro/import/SAM1…`). */
export function macroShareHash(code: string): string {
  const trimmed = String(code ?? '').trim();
  return `#/macro/import/${trimmed}`;
}

/** Absolute share URL using the current page origin/path (browser only). */
export function buildMacroShareUrl(input: MacroDef | readonly MacroDef[], locationLike?: { origin?: string; pathname?: string }): string {
  const code = encodeMacroShare(input);
  const loc = locationLike ?? (typeof window !== 'undefined' ? window.location : { origin: '', pathname: '' });
  return `${loc.origin ?? ''}${loc.pathname ?? ''}${macroShareHash(code)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractRawMacros(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return null;
  if ('macros' in value) return Array.isArray(value.macros) ? value.macros : null;
  // Single-macro object fallback only when it actually has a lines field (not a build export).
  if ('lines' in value) return [value];
  return null;
}

function countRawLines(list: readonly unknown[]): number {
  let total = 0;
  for (const item of list) {
    if (!isRecord(item) || !Array.isArray(item.lines)) continue;
    total += item.lines.length;
  }
  return total;
}

function stripShareCode(raw: string): string {
  let code = raw;
  const hashIdx = code.indexOf('#/macro/import/');
  if (hashIdx >= 0) code = code.slice(hashIdx + '#/macro/import/'.length);
  const queryIdx = code.indexOf('?code=');
  if (queryIdx >= 0) code = code.slice(queryIdx + '?code='.length);
  // Tolerate a trailing slash/query on the import route after the code.
  const routeTrim = code.search(/[/?#]/);
  if (hashIdx >= 0 && routeTrim > 0) code = code.slice(0, routeTrim);
  code = decodeURIComponent(code).trim();
  // queryIdx may have left encoded content; decode once more only if it still looks encoded.
  if (code.startsWith(MACRO_SHARE_PREFIX)) code = code.slice(MACRO_SHARE_PREFIX.length);
  return code;
}

/**
 * Decode an `SAM1…` share code, `#/macro/import/SAM1…` hash link or full share URL.
 * Invalid/unknown lines are dropped by the shared macro sanitizer (warnings report drops).
 */
export function decodeMacroShare(input: string): MacroShareDecodeResult {
  const raw = String(input ?? '').trim();
  if (!raw) return { macros: [], warnings: [], error: 'Paste a macro share code or link first.' };
  let jsonText: string | null = null;
  try {
    const code = stripShareCode(raw);
    if (!code) return { macros: [], warnings: [], error: 'That macro share code is empty or incomplete.' };
    jsonText = LZString.decompressFromEncodedURIComponent(code);
  } catch {
    return { macros: [], warnings: [], error: 'That macro share code could not be decoded. It may be truncated or from a different app.' };
  }
  if (!jsonText) {
    return { macros: [], warnings: [], error: 'That macro share code could not be decoded. It may be truncated or incomplete.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { macros: [], warnings: [], error: 'The decoded macro data is not valid JSON.' };
  }
  const rawMacros = extractRawMacros(parsed);
  if (!rawMacros || rawMacros.length === 0) {
    return { macros: [], warnings: [], error: 'This code does not contain any Siralim Atlas macros.' };
  }
  const clean = sanitizeMacros(rawMacros) ?? [];
  if (clean.length === 0) {
    return { macros: [], warnings: [], error: 'This code does not contain any valid macros.' };
  }
  const warnings: string[] = [];
  if (clean.length < rawMacros.length) {
    warnings.push(`${rawMacros.length - clean.length} invalid macro entr${rawMacros.length - clean.length === 1 ? 'y was' : 'ies were'} skipped.`);
  }
  const rawLineCount = countRawLines(rawMacros);
  const cleanLineCount = clean.reduce((sum, macro) => sum + macro.lines.length, 0);
  if (cleanLineCount < rawLineCount) {
    warnings.push(`${rawLineCount - cleanLineCount} invalid macro line${rawLineCount - cleanLineCount === 1 ? ' was' : 's were'} skipped.`);
  }
  return { macros: clean, warnings };
}
