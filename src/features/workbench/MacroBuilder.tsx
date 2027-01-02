import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode,
} from 'react';
import {
  ArrowDown, ArrowUp, ChevronDown, Copy, Download, FileUp, Pencil, Plus, ScrollText, Search, Trash2, X,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, MacroDef, MacroLineDef } from '../../lib/types';
import type { BoxFocus } from './types';
import {
  MACRO_ACTIONS, MACRO_CLASS_NAMES, MACRO_CONDITION_GROUPS, MACRO_CONDITIONS, MACRO_GUIDE,
  MACRO_LABELS, MACRO_MAX_LINES, MACRO_PARAM_KINDS, MACRO_TARGET_GROUPS, MACRO_TEST_GROUPS,
  MACRO_UNKNOWNS, macroAction, macroActionOptionLabel, macroCondition, macroGuideParagraphs,
  macroTestGroup, type MacroParamKindId,
} from '../../data/macroReference';
import {
  MACRO_MAX_COUNT, MACRO_NAME_MAX, addMacro, addMacroLine, macroToText, moveMacroLine,
  newMacroId, normalizeMacroParam, patchMacroLine, removeMacro, removeMacroLine, renameMacro,
  renderMacroLine, replaceMacroLine,
} from '../../lib/macros';
import { copyTextToClipboard } from '../../lib/submissions';
import { formatMacroText } from '../../lib/macroText';
import { buildMacroShareUrl, encodeMacroShare } from '../../lib/macroShare';
import {
  appendMacrosToBuild, downloadTextFile, macroImportFilename, parseMacroImport, previewMacrosWithNames,
} from '../../lib/macroImport';
import { keywordInsertTypes } from '../../lib/keywordSearchUi';
import { useKeywordSearch } from '../search/KeywordSearchContext';
import { MacroImportPanel } from './MacroImportBits';
import './macroBuilder.css';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger, type ContextMenuEntry,
} from '../../components/ContextMenu';

const NUMERIC_KINDS = new Set<MacroParamKindId>(['percent', 'count', 'turn', 'rank']);

function isNativeMenuTarget(target: EventTarget | null, root: Element): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, label, a, [contenteditable="true"]')) return true;
  const btn = target.closest('button');
  return !!btn && btn !== root;
}

function isTypingMenuTarget(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable="true"]');
}

function guardMenuTrigger(trigger: ReturnType<typeof useContextMenuTrigger>) {
  return {
    onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
      if (isNativeMenuTarget(e.target, e.currentTarget)) return;
      trigger.onContextMenu(e);
    },
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (isNativeMenuTarget(e.target, e.currentTarget)) return;
      trigger.onPointerDown(e);
    },
    onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
      if (isTypingMenuTarget(e.target)) return;
      trigger.onKeyDown(e);
    },
    onClickCapture: trigger.onClickCapture,
  };
}

export interface MacroRowMenuInput {
  lineCount: number;
  onEdit: () => void;
  onCopyName: () => void;
  onCopyText: () => void;
  onDelete: () => void;
}

export function macroRowMenuItems(input: MacroRowMenuInput): ContextMenuEntry[] {
  return [
    menuItem('edit', 'Edit macro', input.onEdit, { icon: <Pencil size={12} /> }),
    menuItem('copy-name', 'Copy macro name', input.onCopyName, { icon: <Copy size={12} /> }),
    menuItem('copy-text', 'Copy macro text', input.onCopyText, { icon: <Copy size={12} />, disabled: input.lineCount === 0 }),
    menuSeparator('delete'),
    menuItem('delete', 'Delete macro…', input.onDelete, { icon: <Trash2 size={12} />, danger: true }),
  ];
}

export interface MacroLineMenuInput {
  text: string;
  lineIndex: number;
  lineCount: number;
  onMove: (delta: -1 | 1) => void;
  onCopyText: () => void;
  onRemove: () => void;
}

export function macroLineMenuItems(input: MacroLineMenuInput): ContextMenuEntry[] {
  return [
    menuItem('move-up', 'Move line up', () => input.onMove(-1), {
      icon: <ArrowUp size={12} />, disabled: input.lineIndex === 0,
    }),
    menuItem('move-down', 'Move line down', () => input.onMove(1), {
      icon: <ArrowDown size={12} />, disabled: input.lineIndex >= input.lineCount - 1,
    }),
    menuItem('copy-text', 'Copy line text', input.onCopyText, { icon: <Copy size={12} />, disabled: !input.text }),
    menuSeparator('remove'),
    menuItem('remove', 'Remove line', input.onRemove, { icon: <Trash2 size={12} />, danger: true }),
  ];
}

function paramFieldLabel(kind: MacroParamKindId): string {
  switch (kind) {
    case 'percent': return 'Health %';
    case 'class': return 'Class';
    case 'trait': return 'Trait';
    case 'buff': return 'Buff';
    case 'debuff': return 'Debuff';
    case 'minion': return 'Minion';
    case 'spell': return 'Spell';
    case 'target': return 'Target';
    case 'slot': return 'Numbered slot';
    case 'turn': return 'Turn number';
    case 'rank': return 'Knowledge Rank';
    default: return 'Value';
  }
}

/** Numeric input with a local draft so out-of-range typing never commits a bad value. */
function NumericParamControl({ kind, value, onChange, ariaLabel }: {
  kind: 'percent' | 'count' | 'turn' | 'rank';
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  ariaLabel: string;
}) {
  const def = MACRO_PARAM_KINDS[kind];
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => {
    setDraft(value ?? '');
  }, [value, kind]);
  const invalid = draft.trim() !== '' && normalizeMacroParam(kind, draft) === undefined;
  const hint = invalid
    ? `Enter a whole number ${def.min ?? 0}–${def.max ?? 999}.`
    : (def.hint ?? '');
  return (
    <div className="wbm-pick">
      <input
        className={`input wbm-num${invalid ? ' is-invalid' : ''}`}
        type="number"
        inputMode="numeric"
        min={def.min}
        max={def.max}
        step={1}
        value={draft}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        placeholder="—"
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (raw.trim() === '') onChange(undefined);
          else {
            const normalized = normalizeMacroParam(kind, raw);
            if (normalized !== undefined) onChange(normalized);
          }
        }}
        onBlur={() => { if (invalid) setDraft(value ?? ''); }}
      />
      {hint ? <span className={`wbm-param-hint${invalid ? ' is-warn' : ''}`}>{hint}</span> : null}
    </div>
  );
}

interface OptionRow { value: string; label: string }

/** Select control for small captured vocabularies (slot numbers, classes, statuses, minions, targets). */
function SimpleSelectControl({ kind, value, onChange, ariaLabel, data, action }: {
  kind: 'slot' | 'class' | 'buff' | 'debuff' | 'minion' | 'target';
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  ariaLabel: string;
  data: AppData;
  action?: ReactNode;
}) {
  const options = useMemo<OptionRow[]>(() => {
    switch (kind) {
      case 'slot': {
        const min = MACRO_PARAM_KINDS.slot.min ?? 1;
        const max = MACRO_PARAM_KINDS.slot.max ?? 6;
        return Array.from({ length: max - min + 1 }, (_, i) => ({ value: String(min + i), label: String(min + i) }));
      }
      case 'class':
        return MACRO_CLASS_NAMES.map((name) => ({ value: name, label: name }));
      case 'buff':
      case 'debuff':
        return data.reference.statuses
          .filter((s) => s.kind === kind)
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((s) => ({ value: s.id, label: s.name }));
      case 'minion':
        return data.reference.minions
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((m) => ({ value: m.id, label: m.name }));
      case 'target':
        return MACRO_TARGET_GROUPS.map((g) => ({ value: g.id, label: g.template }));
      default:
        return [];
    }
  }, [kind, data]);
  const haveValue = value != null && options.some((o) => o.value === value);
  return (
    <div className="wbm-pick">
      <select
        className="select select-sm"
        value={haveValue ? value : ''}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">{`Choose ${paramFieldLabel(kind).toLowerCase()}…`}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {action}
    </div>
  );
}

/** Searchable select for the large captured vocabularies (traits, spells). */
function SearchSelectControl({ kind, value, onChange, ariaLabel, data, action }: {
  kind: 'trait' | 'spell';
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  ariaLabel: string;
  data: AppData;
  action?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const all = useMemo(() => {
    const rows = kind === 'trait'
      ? data.traits.map((t) => ({ id: t.id, name: t.name }))
      : data.spells.map((s) => ({ id: s.id, name: s.name }));
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }, [kind, data]);
  const q = query.trim().toLowerCase();
  const matched = q ? all.filter((o) => o.name.toLowerCase().includes(q)) : all;
  const cap = 80;
  const shown = matched.slice(0, cap);
  if (value && !shown.some((o) => o.id === value)) {
    const picked = all.find((o) => o.id === value);
    shown.unshift(picked ?? { id: value, name: `${value} (not in this snapshot)` });
  }
  const noun = kind === 'trait' ? 'traits' : 'spells';
  const countText = matched.length === 0
    ? 'No matches.'
    : matched.length > cap
      ? `${shown.length} of ${matched.length} shown — type to narrow.`
      : `${matched.length} shown.`;
  return (
    <div className="wbm-pick">
      <input
        className="input wbm-search"
        type="search"
        value={query}
        placeholder={`Search ${all.length} ${noun}…`}
        aria-label={`Search ${noun}`}
        onChange={(e) => setQuery(e.target.value)}
      />
      <select
        className="select select-sm"
        value={value ?? ''}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">{kind === 'trait' ? 'Choose trait…' : 'Choose spell…'}</option>
        {shown.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <span className="wbm-param-hint">{countText}</span>
      {action}
    </div>
  );
}

function MacroParamControl({ kind, value, onChange, ariaLabel, data }: {
  kind: MacroParamKindId;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  ariaLabel: string;
  data: AppData;
}) {
  const keywordSearch = useKeywordSearch();
  const canInsert = keywordInsertTypes(kind) !== null;
  const keywordAction = canInsert ? (
    <button
      type="button"
      className="btn btn-ghost btn-sm wbm-kw-btn"
      onClick={() => keywordSearch.openKeywordSearch({
        mode: 'insert',
        insertKind: kind,
        contextLabel: ariaLabel,
        onInsert: (next) => onChange(next),
      })}
      aria-label={`Search keywords to insert into ${ariaLabel}`}
    >
      <Search size={11} aria-hidden="true" /> Keywords
    </button>
  ) : undefined;
  if (kind === 'trait' || kind === 'spell') {
    return <SearchSelectControl kind={kind} value={value} onChange={onChange} ariaLabel={ariaLabel} data={data} action={keywordAction} />;
  }
  if (NUMERIC_KINDS.has(kind)) {
    return <NumericParamControl kind={kind as 'percent' | 'count' | 'turn' | 'rank'} value={value} onChange={onChange} ariaLabel={ariaLabel} />;
  }
  return (
    <SimpleSelectControl
      kind={kind as 'slot' | 'class' | 'buff' | 'debuff' | 'minion' | 'target'}
      value={value}
      onChange={onChange}
      ariaLabel={ariaLabel}
      data={data}
      action={keywordAction}
    />
  );
}

function MacroLineEditor({ macro, line, lineIndex, lineCount, data, index, onPatch, onMove, onRemove }: {
  macro: MacroDef;
  line: MacroLineDef;
  lineIndex: number;
  lineCount: number;
  data: AppData;
  index: DataIndexes;
  onPatch: (patch: Partial<MacroLineDef>) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  const group = macroTestGroup(line.testGroupId);
  const condition = macroCondition(line.conditionId);
  const action = macroAction(line.actionId);
  const rendered = renderMacroLine(line, { data, index });
  const n = lineIndex + 1;
  const conditionsByGroup = useMemo(() => {
    const map = new Map<string, typeof MACRO_CONDITIONS>();
    for (const g of MACRO_CONDITION_GROUPS) map.set(g.id, []);
    for (const c of MACRO_CONDITIONS) {
      const list = map.get(c.group);
      if (list) list.push(c);
    }
    return map;
  }, []);
  const lineMenu = useContextMenu();
  const lineTrigger = useContextMenuTrigger(lineMenu, () => macroLineMenuItems({
    text: rendered.text,
    lineIndex,
    lineCount,
    onMove,
    onCopyText: () => { if (rendered.text) void copyTextToClipboard(rendered.text); },
    onRemove,
  }));
  return (
    <>
      <article
        className={`wbm-line${rendered.complete ? '' : ' is-incomplete'}`}
        data-macro-line={lineIndex}
        data-macro-id={macro.id}
        {...guardMenuTrigger(lineTrigger)}
      >
        <div className="wbm-line-head">
        <div className="wbm-line-preview">
          <span className="wbm-line-no" aria-hidden="true">{n}</span>
          <p className="wbm-line-text">{rendered.text}</p>
        </div>
        <div className="wbm-line-moves">
          <button
            type="button"
            className="icon-btn wbm-move-btn"
            onClick={() => onMove(-1)}
            disabled={lineIndex === 0}
            aria-label={`${MACRO_LABELS.moveUp.text} — line ${n}`}
          >
            <ArrowUp size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn wbm-move-btn"
            onClick={() => onMove(1)}
            disabled={lineIndex >= lineCount - 1}
            aria-label={`${MACRO_LABELS.moveDown.text} — line ${n}`}
          >
            <ArrowDown size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn wbm-move-btn"
            onClick={onRemove}
            aria-label={`${MACRO_LABELS.removeLine.text} — line ${n}`}
          >
            <Trash2 size={12} aria-hidden="true" />
          </button>
        </div>
      </div>
      {!rendered.complete ? (
        <p className="wbm-line-missing">Needs {rendered.missing.join(', ')} to match the in-game wording.</p>
      ) : null}
      <div className="wbm-line-fields">
        <div className="wbm-field">
          <label className="wbm-field-label" htmlFor={`wbm-${macro.id}-${lineIndex}-group`}>Creatures</label>
          <select
            id={`wbm-${macro.id}-${lineIndex}-group`}
            className="select select-sm"
            value={line.testGroupId}
            aria-label={`Line ${n} creatures`}
            onChange={(e) => onPatch({ testGroupId: e.target.value, testGroupParam: undefined })}
          >
            {MACRO_TEST_GROUPS.map((g) => <option key={g.id} value={g.id}>{g.template}</option>)}
          </select>
        </div>
        {group?.param ? (
          <div className="wbm-field">
            <span className="wbm-field-label">{paramFieldLabel(group.param)}</span>
            <MacroParamControl
              kind={group.param}
              value={line.testGroupParam}
              onChange={(value) => onPatch({ testGroupParam: value })}
              ariaLabel={`Line ${n} numbered slot`}
              data={data}
            />
          </div>
        ) : null}
        <div className="wbm-field">
          <label className="wbm-field-label" htmlFor={`wbm-${macro.id}-${lineIndex}-cond`}>Condition</label>
          <select
            id={`wbm-${macro.id}-${lineIndex}-cond`}
            className="select select-sm"
            value={line.conditionId}
            aria-label={`Line ${n} condition`}
            onChange={(e) => onPatch({ conditionId: e.target.value, conditionParam: undefined })}
          >
            {MACRO_CONDITION_GROUPS.map((g) => (
              <optgroup key={g.id} label={g.label}>
                {(conditionsByGroup.get(g.id) ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.template}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        {condition?.param ? (
          <div className="wbm-field">
            <span className="wbm-field-label">{paramFieldLabel(condition.param)}</span>
            <MacroParamControl
              kind={condition.param}
              value={line.conditionParam}
              onChange={(value) => onPatch({ conditionParam: value })}
              ariaLabel={`Line ${n} ${paramFieldLabel(condition.param)}`}
              data={data}
            />
          </div>
        ) : null}
        <div className="wbm-field">
          <label className="wbm-field-label" htmlFor={`wbm-${macro.id}-${lineIndex}-action`}>Action</label>
          <select
            id={`wbm-${macro.id}-${lineIndex}-action`}
            className="select select-sm"
            value={line.actionId}
            aria-label={`Line ${n} action`}
            onChange={(e) => onPatch({ actionId: e.target.value, actionParam: undefined, actionTargetParam: undefined })}
          >
            {MACRO_ACTIONS.map((a) => (
              <option key={a.id} value={a.id}>{macroActionOptionLabel(a)}</option>
            ))}
          </select>
        </div>
        {(action?.params ?? []).map((param) => (
          <div className="wbm-field" key={param.field}>
            <span className="wbm-field-label">{paramFieldLabel(param.kind)}</span>
            <MacroParamControl
              kind={param.kind}
              value={line[param.field]}
              onChange={(value) => onPatch({ [param.field]: value })}
              ariaLabel={`Line ${n} ${paramFieldLabel(param.kind)}`}
              data={data}
            />
          </div>
        ))}
      </div>
      </article>
      {lineMenu.menu}
    </>
  );
}

function MacroRow({
  macro, copyText, active, onSelect, onDeleteConfirm,
}: {
  macro: MacroDef;
  copyText: string;
  active: boolean;
  onSelect: () => void;
  onDeleteConfirm: () => void;
}) {
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => macroRowMenuItems({
    lineCount: macro.lines.length,
    onEdit: onSelect,
    onCopyName: () => { void copyTextToClipboard(macro.name.trim() || 'Macro'); },
    onCopyText: () => { void copyTextToClipboard(copyText); },
    onDelete: onDeleteConfirm,
  }));
  return (
    <>
      <button
        type="button"
        className={`wbm-macro-row${active ? ' is-active' : ''}`}
        aria-pressed={active}
        onClick={onSelect}
        {...trigger}
      >
        <span className="wbm-macro-row-name">{macro.name.trim() || 'Macro'}</span>
        <span className="wbm-macro-row-meta">{macro.lines.length} / {MACRO_MAX_LINES} lines</span>
      </button>
      {menu.menu}
    </>
  );
}

export interface MacrosDetailProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  boxFocus: BoxFocus;
  onUpdate: (updater: (b: Build) => Build, message?: string, coalesceKey?: string) => void;
}

/**
 * Inspector item-focus surface for the Macros box: verbatim in-game guide, saved macro list
 * and the up-to-20-line macro builder (planning reference only — no execution).
 */
export function MacrosDetail({ build, data, index, boxFocus, onUpdate }: MacrosDetailProps) {
  const macros = build.macros ?? [];
  const focusId = boxFocus.itemId ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (focusId && macros.some((m) => m.id === focusId)) return focusId;
    return macros[0]?.id ?? null;
  });
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState<'idle' | 'code' | 'link' | 'text' | 'fail'>('idle');
  const [importOpen, setImportOpen] = useState(false);
  const [importSource, setImportSource] = useState('');
  const [importNames, setImportNames] = useState<Record<number, string>>({});
  const [importStatus, setImportStatus] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  // Follow explicit item focus (e.g. "Add macro" in the box created a new macro id).
  useEffect(() => {
    if (focusId && macros.some((m) => m.id === focusId)) {
      setSelectedId(focusId);
      setCopied('idle');
      setShareCopied('idle');
      setConfirmId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId]);

  // Keep the selection valid when the selected macro is removed or the list changes.
  const selected = macros.find((m) => m.id === selectedId) ?? macros[0] ?? null;
  useEffect(() => {
    if (selectedId && !macros.some((m) => m.id === selectedId)) setSelectedId(macros[0]?.id ?? null);
  }, [macros, selectedId]);

  const handleAddMacro = () => {
    if (macros.length >= MACRO_MAX_COUNT) return;
    const id = newMacroId();
    onUpdate((b) => addMacro(b, { id }).build);
    setSelectedId(id);
    setConfirmId(null);
    setCopied('idle');
    setShareCopied('idle');
    setImportNotice(null);
  };

  const handleRemove = (macroId: string) => {
    onUpdate((b) => removeMacro(b, macroId), 'Removed macro.');
    setConfirmId(null);
    setCopied('idle');
    setShareCopied('idle');
  };

  const selectedMacro = selected;
  const ctx = useMemo(() => ({ data, index }), [data, index]);
  const plainText = selectedMacro ? macroToText(selectedMacro, ctx) : '';
  const shareCode = useMemo(() => {
    if (!selectedMacro) return '';
    try { return encodeMacroShare(selectedMacro); } catch { return ''; }
  }, [selectedMacro]);
  const shareLink = useMemo(() => {
    if (!selectedMacro || !shareCode) return '';
    try { return buildMacroShareUrl(selectedMacro); } catch { return ''; }
  }, [selectedMacro, shareCode]);
  const deferredImportSource = useDeferredValue(importSource);
  const importPreview = useMemo(() => parseMacroImport(deferredImportSource, ctx), [deferredImportSource, ctx]);
  const importMacros = useMemo(() => previewMacrosWithNames(importPreview, importNames), [importPreview, importNames]);
  const remainingSlots = Math.max(0, MACRO_MAX_COUNT - macros.length);

  const handleShareCopy = async (kind: 'code' | 'link' | 'text', text: string) => {
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    setShareCopied(ok ? kind : 'fail');
  };

  const handleDownload = () => {
    if (!selectedMacro) return;
    downloadTextFile(macroImportFilename(selectedMacro.name), formatMacroText([selectedMacro], ctx));
  };

  const selectMacro = (macroId: string) => {
    setSelectedId(macroId);
    setConfirmId(null);
    setCopied('idle');
    setShareCopied('idle');
  };

  const requestDeleteMacro = (macroId: string) => {
    setSelectedId(macroId);
    setConfirmId(macroId);
    setCopied('idle');
    setShareCopied('idle');
    setImportNotice(null);
  };

  const handleImportAdd = () => {
    const freshPreview = parseMacroImport(importSource, ctx);
    const freshMacros = previewMacrosWithNames(freshPreview, importNames);
    if (freshMacros.length === 0) {
      setImportStatus({ tone: 'warn', text: freshPreview.error ?? 'No resolved macro lines to import.' });
      return;
    }
    const result = appendMacrosToBuild(build, freshMacros);
    if (result.added.length === 0) {
      setImportStatus({ tone: 'warn', text: result.error ?? 'No macros could be added.' });
      return;
    }
    onUpdate(() => result.build, result.added.length === 1 ? 'Imported macro.' : `Imported ${result.added.length} macros.`);
    setSelectedId(result.added[0]!.id);
    setImportOpen(false);
    setImportSource('');
    setImportNames({});
    setImportStatus(null);
    setImportNotice(
      `Imported ${result.added.length} macro${result.added.length === 1 ? '' : 's'} to this build.`
      + (result.skipped > 0 ? ` ${result.skipped} skipped (${MACRO_MAX_COUNT}-macro cap).` : ''),
    );
  };

  return (
    <div className="wbxd-stack wbm" data-macros-detail>
      <p className="wbm-banner" role="note">
        <ScrollText size={13} aria-hidden="true" />
        <span>Planning only; Atlas does not run macros.</span>
      </p>

      <details className="teamw-details teamw-rules wbm-guide">
        <summary><ChevronDown size={12} aria-hidden="true" /> In-game guide ({MACRO_GUIDE.length} pages, verbatim)</summary>
        <div className="wbm-guide-pages">
          {MACRO_GUIDE.map((page) => (
            <article key={page.id} className="wbm-guide-page" data-guide-page={page.id}>
              <h5>{page.title}</h5>
              {macroGuideParagraphs(page).map((para, i) => <p key={i}>{para}</p>)}
            </article>
          ))}
        </div>
      </details>

      <div className="wbm-list-block">
        <div className="wbxd-toolbar">
          <div className="wbxd-toolbar-meta">
            <span className="wbxd-kicker">Saved macros</span>
            <span className="wbxd-toolbar-sub">
              {macros.length} / {MACRO_MAX_COUNT} saved · up to {MACRO_MAX_LINES} lines each
            </span>
          </div>
          <div className="wbxd-toolbar-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => { setImportOpen((open) => !open); setImportStatus(null); setImportNotice(null); }}
              aria-expanded={importOpen}
              aria-label="Import macro from text or SAM1 code or link"
            >
              <FileUp size={13} aria-hidden="true" /> Import macro
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleAddMacro}
              disabled={macros.length >= MACRO_MAX_COUNT}
              aria-label="Add macro to this build"
            >
              <Plus size={13} aria-hidden="true" /> Add macro
            </button>
          </div>
        </div>
        {macros.length === 0 ? (
          <p className="wbxd-empty">No macros saved.</p>
        ) : (
          <div className="wbm-macro-list" role="group" aria-label="Saved macros">
            {macros.map((macro) => (
              <MacroRow
                key={macro.id}
                macro={macro}
                copyText={macroToText(macro, ctx)}
                active={selectedMacro?.id === macro.id}
                onSelect={() => selectMacro(macro.id)}
                onDeleteConfirm={() => requestDeleteMacro(macro.id)}
              />
            ))}
          </div>
        )}
      </div>

      {importOpen ? (
        <div className="wbm-import-panel" data-macro-import-panel>
          <div className="wbm-import-head">
            <span className="wbxd-kicker">Import macro</span>
            <button
              type="button"
              className="icon-btn wbm-import-close"
              onClick={() => setImportOpen(false)}
              aria-label="Close macro import"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
          <MacroImportPanel
            preview={importPreview}
            value={importSource}
            onValueChange={(next) => { setImportSource(next); setImportNames({}); setImportStatus(null); }}
            nameOverrides={importNames}
            onNameChange={(blockIndex, name) => setImportNames((prev) => ({ ...prev, [blockIndex]: name }))}
            ariaLabel="Paste macro text, SAM1 code or link"
          />
          <div className="wbm-import-actions">
            <span className="wbm-param-hint">
              {remainingSlots} of {MACRO_MAX_COUNT} macro slots free · up to {MACRO_MAX_LINES} lines each
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleImportAdd}
              disabled={importPreview.kind === 'empty' || importMacros.length === 0 || remainingSlots === 0}
              aria-label="Add imported macros to this build"
            >
              <Plus size={12} aria-hidden="true" /> Add to build
            </button>
          </div>
          {remainingSlots === 0 ? (
            <p className="wbm-status is-warn" role="status">
              This build already has {MACRO_MAX_COUNT} macros (the maximum). Delete one before importing.
            </p>
          ) : null}
          {importStatus ? (
            <p className={`wbm-status${importStatus.tone === 'warn' ? ' is-warn' : ''}`} role="status">{importStatus.text}</p>
          ) : null}
        </div>
      ) : null}
      {importNotice ? <p className="wbm-status" role="status">{importNotice}</p> : null}

      {selectedMacro ? (
        <div className="wbm-editor" data-macro-editor={selectedMacro.id}>
          <div className="wbm-editor-head">
            <span className="wbxd-kicker">{MACRO_LABELS.editMacro.text}</span>
            <span className="wbm-count" aria-label={`${selectedMacro.lines.length} of ${MACRO_MAX_LINES} lines`}>
              {selectedMacro.lines.length} / {MACRO_MAX_LINES} lines
            </span>
          </div>

          <div className="wbm-field">
            <label className="wbm-field-label" htmlFor={`wbm-name-${selectedMacro.id}`}>Macro name</label>
            <input
              id={`wbm-name-${selectedMacro.id}`}
              className="input wbm-name"
              type="text"
              value={selectedMacro.name}
              maxLength={MACRO_NAME_MAX}
              placeholder={MACRO_LABELS.renamePrompt.text}
              aria-label="Macro name"
              spellCheck={false}
              onChange={(e) => {
                const id = selectedMacro.id;
                const next = e.target.value;
                onUpdate((b) => renameMacro(b, id, next), undefined, `wb-macro-name-${id}`);
              }}
            />
          </div>

          <div className="wbm-lines-head">
            <span className="wbm-lines-title">Lines</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                const id = selectedMacro.id;
                onUpdate((b) => addMacroLine(b, id));
              }}
              disabled={selectedMacro.lines.length >= MACRO_MAX_LINES}
              aria-label="Add Line to this macro"
            >
              <Plus size={13} aria-hidden="true" /> {MACRO_LABELS.addLine.text}
            </button>
          </div>
          {selectedMacro.lines.length >= MACRO_MAX_LINES ? (
            <p className="wbm-max-lines">{MACRO_LABELS.maxLinesMessage.text}</p>
          ) : null}

          {selectedMacro.lines.length === 0 ? (
            <p className="wbxd-empty">{MACRO_LABELS.noLines.text}</p>
          ) : (
            <div className="wbm-lines">
              {selectedMacro.lines.map((line, lineIndex) => (
                <MacroLineEditor
                  key={`${selectedMacro.id}:${lineIndex}`}
                  macro={selectedMacro}
                  line={line}
                  lineIndex={lineIndex}
                  lineCount={selectedMacro.lines.length}
                  data={data}
                  index={index}
                  onPatch={(patch) => {
                    const id = selectedMacro.id;
                    const fields = Object.keys(patch).sort().join(',');
                    onUpdate(
                      (b) => {
                        const current = b.macros?.find((m) => m.id === id);
                        const currentLine = current?.lines[lineIndex];
                        if (!current || !currentLine) return b;
                        return replaceMacroLine(b, id, lineIndex, patchMacroLine(currentLine, patch));
                      },
                      undefined,
                      `wb-macro-line-${id}-${lineIndex}-${fields}`,
                    );
                  }}
                  onMove={(delta) => {
                    const id = selectedMacro.id;
                    onUpdate((b) => moveMacroLine(b, id, lineIndex, delta));
                  }}
                  onRemove={() => {
                    const id = selectedMacro.id;
                    onUpdate((b) => removeMacroLine(b, id, lineIndex));
                  }}
                />
              ))}
            </div>
          )}

          <div className="wbm-editor-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const ok = await copyTextToClipboard(plainText);
                setCopied(ok ? 'ok' : 'fail');
              }}
              aria-label={`${MACRO_LABELS.copyMacro.text} as plain text`}
            >
              <Copy size={12} aria-hidden="true" /> {MACRO_LABELS.copyMacro.text}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm wbm-danger"
              onClick={() => setConfirmId(selectedMacro.id)}
              aria-label="Delete this macro"
            >
              <Trash2 size={12} aria-hidden="true" /> Delete macro
            </button>
          </div>
          {copied === 'ok' ? <p className="wbm-status" role="status">Copied macro text (name + complete lines).</p> : null}
          {copied === 'fail' ? <p className="wbm-status is-warn" role="status">Clipboard blocked — open Plain text and copy it manually.</p> : null}

          <details className="teamw-details teamw-rules wbm-share" data-macro-share>
            <summary><ChevronDown size={12} aria-hidden="true" /> Share macro (SAM1 code, link, .txt)</summary>
            <div className="wbm-share-body">
              <label className="wbm-field-label" htmlFor={`wbm-share-code-${selectedMacro.id}`}>SAM1 share code</label>
              <div className="wbm-share-row">
                <input
                  id={`wbm-share-code-${selectedMacro.id}`}
                  className="input wbm-share-input"
                  type="text"
                  readOnly
                  value={shareCode}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Macro share code"
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleShareCopy('code', shareCode)}
                  disabled={!shareCode}
                  aria-label="Copy SAM1 macro share code"
                >
                  <Copy size={12} aria-hidden="true" /> Code
                </button>
              </div>
              <span className="wbm-field-label">Share link</span>
              <div className="wbm-share-row">
                <input
                  className="input wbm-share-input"
                  type="text"
                  readOnly
                  value={shareLink}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Macro share link"
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleShareCopy('link', shareLink)}
                  disabled={!shareLink}
                  aria-label="Copy macro share link"
                >
                  <Copy size={12} aria-hidden="true" /> Link
                </button>
              </div>
              <div className="wbm-editor-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleShareCopy('text', formatMacroText([selectedMacro], ctx))}
                  aria-label="Copy macro as Copy-Macro text"
                >
                  <Copy size={12} aria-hidden="true" /> Copy text
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleDownload}
                  aria-label="Download macro as .txt file"
                >
                  <Download size={12} aria-hidden="true" /> Download .txt
                </button>
              </div>
              {shareCopied !== 'idle' ? (
                <p className={`wbm-status${shareCopied === 'fail' ? ' is-warn' : ''}`} role="status">
                  {shareCopied === 'code'
                    ? 'Copied SAM1 share code.'
                    : shareCopied === 'link'
                      ? 'Copied share link.'
                      : shareCopied === 'text'
                        ? 'Copied Copy-Macro text.'
                        : 'Clipboard blocked — select the field and copy it manually.'}
                </p>
              ) : null}
              <p className="wbm-param-hint">
                Share links open the import preview; the same code or text can be pasted in Home Import.
              </p>
            </div>
          </details>

          {confirmId === selectedMacro.id ? (
            <div className="wbm-confirm" role="alertdialog" aria-label="Confirm delete macro">
              <p>Delete “{selectedMacro.name.trim() || 'Macro'}” from this build?</p>
              <div className="wbm-editor-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmId(null)}>Cancel</button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => handleRemove(selectedMacro.id)}>Delete macro</button>
              </div>
            </div>
          ) : null}

          <details className="teamw-details teamw-rules wbm-copy-details">
            <summary><ChevronDown size={12} aria-hidden="true" /> Plain text</summary>
            <pre className="wbm-copy-preview" data-macro-copy-text>{plainText}</pre>
          </details>
        </div>
      ) : null}

      <details className="teamw-details teamw-rules wbm-unknowns">
        <summary><ChevronDown size={12} aria-hidden="true" /> Not captured from the game (Unknown)</summary>
        <ul>
          {MACRO_UNKNOWNS.map((note) => <li key={note}>{note}</li>)}
        </ul>
      </details>
    </div>
  );
}

export default MacrosDetail;
