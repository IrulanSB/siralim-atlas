import React, { useEffect, useId, useReducer, useRef, useState } from 'react';
import { ChevronDown, Copy, Pencil, Trash2 } from 'lucide-react';
import type { AppData, PersonalityRule, PersonalityStat } from '../../lib/types';
import { GameIcon } from '../../components/GameIcon';
import { formulaCodexHref } from '../../lib/formulaCodex';
import {
  PERSONALITY_STATS, PERSONALITY_STAT_LABELS, personalityEffectText, personalityRuleOf, personalityRulesOf,
  personalityStatShort,
} from '../../lib/personality';
import { getTopmostModalDialog, hasOpenMenu, isEscapeKeyEvent } from '../../lib/hotkeys';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';

/** Compact 3-letter stat labels used in the 5×5 matrix axes (11px floor). */
export const PERSONALITY_MATRIX_SHORT_LABELS: Record<PersonalityStat, string> = {
  health: 'Hlt',
  attack: 'Atk',
  intelligence: 'Int',
  defense: 'Def',
  speed: 'Spd',
};

/** Same Codex Formulas anchor the old Inspector "How?" link used. */
export const PERSONALITY_GLOSSARY_HREF = formulaCodexHref('stat-level-growth');

/** Preview/tooltip string shared by the picker cells, preview line and row InfoTip. */
export function personalityPreviewText(rule: Pick<PersonalityRule, 'name' | 'boostStat' | 'penaltyStat'>): string {
  return `${rule.name}: ${personalityEffectText(rule)}`;
}

/** Clipboard text for the personality copy actions (e.g. `Careful (Health ↑ / Attack ↓)`). */
export function personalityClipboardText(rule: Pick<PersonalityRule, 'name' | 'boostStat' | 'penaltyStat'>): string {
  return `${rule.name} (${personalityStatShort(rule)})`;
}

export interface PersonalityTriggerMenuInput {
  hasValue: boolean;
  isDisabled: boolean;
  onOpen: () => void;
  onClear: () => void;
  onCopy: () => void;
}

export function personalityTriggerMenuItems(input: PersonalityTriggerMenuInput): ContextMenuEntry[] {
  return [
    menuItem('open', 'Change personality…', input.onOpen, { icon: <Pencil size={12} />, disabled: input.isDisabled }),
    menuItem('clear', 'Clear personality', input.onClear, {
      icon: <Trash2 size={12} />, danger: true, disabled: input.isDisabled || !input.hasValue,
    }),
    menuSeparator('copy'),
    menuItem('copy', 'Copy personality', input.onCopy, { icon: <Copy size={12} />, disabled: !input.hasValue }),
  ];
}

export interface PersonalityCellMenuInput {
  name: string;
  hasValue: boolean;
  isDisabled: boolean;
  onSet: () => void;
  onCopy: () => void;
  onClear: () => void;
}

export function personalityCellMenuItems(input: PersonalityCellMenuInput): ContextMenuEntry[] {
  return [
    menuItem('set', `Set ${input.name}`, input.onSet, { icon: <Pencil size={12} />, disabled: input.isDisabled }),
    menuItem('copy', 'Copy personality', input.onCopy, { icon: <Copy size={12} /> }),
    menuSeparator('clear'),
    menuItem('clear', 'Clear personality', input.onClear, {
      icon: <Trash2 size={12} />, danger: true, disabled: input.isDisabled || !input.hasValue,
    }),
  ];
}

export interface PersonalityMatrixCell {
  boostStat: PersonalityStat;
  penaltyStat: PersonalityStat;
  rule: PersonalityRule | null;
  diagonal: boolean;
  disabled: boolean;
  /** Value committed when picked (null for the neutral diagonal / unavailable cells). */
  value: string | null;
  /** Hover/focus preview text (`Name: +40% <Boost> growth / 20% <Penalty> growth`). */
  preview: string | null;
  ariaLabel: string;
}

/** 5×5 stat-pair matrix: rows = boost stat, columns = penalty stat, diagonal neutral. */
export function personalityMatrixCells(source: AppData | Pick<AppData, 'rules'>): PersonalityMatrixCell[] {
  const rules = personalityRulesOf(source);
  const out: PersonalityMatrixCell[] = [];
  for (const boostStat of PERSONALITY_STATS) {
    for (const penaltyStat of PERSONALITY_STATS) {
      const diagonal = boostStat === penaltyStat;
      const rule = diagonal
        ? null
        : rules.find((r) => r.boostStat === boostStat && r.penaltyStat === penaltyStat) ?? null;
      const preview = rule ? personalityPreviewText(rule) : null;
      out.push({
        boostStat,
        penaltyStat,
        rule,
        diagonal,
        disabled: diagonal || !rule,
        value: rule ? rule.id : null,
        preview,
        ariaLabel: diagonal
          ? `${PERSONALITY_STAT_LABELS[boostStat]} — neutral (no personality)`
          : preview ?? `${PERSONALITY_STAT_LABELS[boostStat]} boosted / ${PERSONALITY_STAT_LABELS[penaltyStat]} penalized — unavailable`,
      });
    }
  }
  return out;
}

export interface PersonalityPickerState {
  open: boolean;
  /** Focus returns to the trigger once after a keyboard/Esc or selection close. */
  restoreFocus: boolean;
}

export type PersonalityPickerEvent =
  | { type: 'toggle' }
  | { type: 'select' }
  | { type: 'escape' }
  | { type: 'outside' }
  | { type: 'close' }
  | { type: 'focus-restored' };

export const PERSONALITY_PICKER_INITIAL: PersonalityPickerState = Object.freeze({
  open: false,
  restoreFocus: false,
});

/** Pure open/close/focus transition used by the picker (unit-tested without a DOM). */
export function personalityPickerReducer(
  state: PersonalityPickerState,
  event: PersonalityPickerEvent,
): PersonalityPickerState {
  switch (event.type) {
    case 'toggle':
      return state.open
        ? { open: false, restoreFocus: false }
        : { open: true, restoreFocus: false };
    case 'select':
    case 'escape':
      return state.open ? { open: false, restoreFocus: true } : state;
    case 'outside':
    case 'close':
      return state.open ? { open: false, restoreFocus: false } : state;
    case 'focus-restored':
      return state.restoreFocus ? { open: state.open, restoreFocus: false } : state;
    default:
      return state;
  }
}

/** Compact two-stat icon chip: boosted stat icon + `+`, penalized stat icon + `−`. */
export function PersonalityStatPair({
  rule,
}: {
  rule: Pick<PersonalityRule, 'boostStat' | 'penaltyStat'>;
}) {
  return (
    <span className="wb-pers-pair" aria-hidden="true">
      <span className="wb-pers-stat is-up">
        <GameIcon kind="stat" id={rule.boostStat} size={10} decorative />
        <span className="wb-pers-sign">+</span>
      </span>
      <span className="wb-pers-stat is-down">
        <GameIcon kind="stat" id={rule.penaltyStat} size={10} decorative />
        <span className="wb-pers-sign">−</span>
      </span>
    </span>
  );
}

function PersonalityOptionCell({
  rule, cell, selected, hasValue, isDisabled, onSelect, onHover, onLeave,
}: {
  rule: PersonalityRule;
  cell: PersonalityMatrixCell;
  selected: boolean;
  hasValue: boolean;
  isDisabled: boolean;
  onSelect: (value: string | null) => void;
  onHover: (id: string) => void;
  onLeave: (id: string) => void;
}) {
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => personalityCellMenuItems({
    name: rule.name,
    hasValue,
    isDisabled,
    onSet: () => onSelect(rule.id),
    onCopy: () => { void copyTextToClipboard(personalityClipboardText(rule)); },
    onClear: () => onSelect(null),
  }), { disabled: isDisabled });
  return (
    <>
      <button
        type="button"
        className={`wb-pers-cell is-option${selected ? ' is-selected' : ''}`}
        aria-pressed={selected}
        aria-label={cell.preview ?? cell.ariaLabel}
        data-personality-id={rule.id}
        data-boost={cell.boostStat}
        data-penalty={cell.penaltyStat}
        onClick={() => onSelect(rule.id)}
        onMouseEnter={() => onHover(rule.id)}
        onMouseLeave={() => onLeave(rule.id)}
        onFocus={() => onHover(rule.id)}
        onBlur={() => onLeave(rule.id)}
        {...trigger}
      >
        <PersonalityStatPair rule={rule} />
      </button>
      {menu.menu}
    </>
  );
}

export interface PersonalityPickerProps {
  data: AppData | Pick<AppData, 'rules'>;
  value: string | null | undefined;
  onChange?: (value: string | null) => void;
  slotIndex?: number;
  disabled?: boolean;
  /** Render the matrix open on first paint (SSR/tests). */
  defaultOpen?: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function PersonalityPicker({
  data, value, onChange, slotIndex = 0, disabled = false, defaultOpen = false,
}: PersonalityPickerProps) {
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const popoverId = `wb-pers-pop-${baseId}`;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [state, dispatch] = useReducer(
    personalityPickerReducer,
    defaultOpen,
    (open) => ({ open, restoreFocus: false }),
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const rules = personalityRulesOf(data);
  const currentRule = personalityRuleOf(data, value);
  const currentId = currentRule ? currentRule.id : null;
  const cells = personalityMatrixCells(data);
  const cellByStat = new Map<string, PersonalityMatrixCell>();
  for (const cell of cells) cellByStat.set(`${cell.boostStat}:${cell.penaltyStat}`, cell);
  const hoveredRule = hoveredId ? rules.find((r) => r.id === hoveredId) ?? null : null;
  const previewRule = hoveredRule ?? currentRule;
  const open = state.open;
  const isDisabled = disabled || !onChange;

  const closeWithFocus = () => {
    triggerRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (!root) return;
      const target = event.target;
      // Menus portal to <body>: clicking a context-menu item is not an outside click.
      if (target instanceof Element && target.closest('.ctx-menu')) return;
      if (target instanceof Node && root.contains(target)) return;
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const focusWasInside = !!(active && root.contains(active));
      dispatch({ type: 'outside' });
      if (focusWasInside) closeWithFocus();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isEscapeKeyEvent(event) || hasOpenMenu()) return;
      // Capture phase so the open matrix closes before a containing mobile dock/modal sheet
      // handles the same Esc; bail when a higher modal or a focused InfoTip owns the key.
      const root = rootRef.current;
      const topModal = getTopmostModalDialog();
      if (topModal && root && !topModal.contains(root)) return;
      const active = document.activeElement;
      if (active && active.closest('.info-tip-pop')) return;
      event.preventDefault();
      event.stopPropagation();
      dispatch({ type: 'escape' });
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  useEffect(() => {
    if (open || !state.restoreFocus) return undefined;
    triggerRef.current?.focus({ preventScroll: true });
    dispatch({ type: 'focus-restored' });
    return undefined;
  }, [open, state.restoreFocus]);

  const handleSelect = (next: string | null) => {
    if (isDisabled) return;
    onChange?.(next);
    setHoveredId(null);
    dispatch({ type: 'select' });
  };

  const triggerMenu = useContextMenu();
  const triggerTrigger = useContextMenuTrigger(triggerMenu, () => personalityTriggerMenuItems({
    hasValue: !!currentRule,
    isDisabled,
    onOpen: () => { if (!open) dispatch({ type: 'toggle' }); },
    onClear: () => handleSelect(null),
    onCopy: () => { if (currentRule) void copyTextToClipboard(personalityClipboardText(currentRule)); },
  }), { disabled: isDisabled });
  const clearHover = (id: string) => setHoveredId((cur) => (cur === id ? null : cur));

  const triggerLabel = currentRule
    ? `Personality: ${currentRule.name} (${personalityEffectText(currentRule)}). Change personality.`
    : 'Personality: Unset / Global baseline. Change personality.';

  return (
    <div className="wb-pers-picker" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`wb-pers-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label={triggerLabel}
        disabled={isDisabled}
        onClick={(e) => {
          e.stopPropagation();
          if (isDisabled) return;
          dispatch({ type: 'toggle' });
        }}
        {...triggerTrigger}
      >
        {currentRule ? (
          <>
            <span className="wb-pers-trigger-name">{currentRule.name}</span>
            <PersonalityStatPair rule={currentRule} />
          </>
        ) : (
          <span className="wb-pers-trigger-name is-unset">Unset / Global baseline</span>
        )}
        <ChevronDown size={12} aria-hidden="true" className="wb-pers-chev" />
      </button>
      {triggerMenu.menu}
      {open ? (
        <div
          className="wb-pers-pop"
          id={popoverId}
          role="dialog"
          aria-label={`Personality matrix — Slot ${pad2(slotIndex + 1)}`}
          data-personality-matrix
        >
          <div className="wb-pers-pop-head">
            <span className="wb-pers-pop-title">Personality matrix</span>
            <span className="wb-pers-pop-axes">Boost ↓ · Penalty →</span>
          </div>
          <div className="wb-pers-matrix" role="group" aria-label="Boost stat (rows) by penalized stat (columns)">
            <span className="wb-pers-corner" aria-hidden="true">+ / −</span>
            {PERSONALITY_STATS.map((stat) => (
              <span key={`col-${stat}`} className="wb-pers-col-head" aria-hidden="true">
                <GameIcon kind="stat" id={stat} size={10} decorative />
                <span>{PERSONALITY_MATRIX_SHORT_LABELS[stat]}</span>
              </span>
            ))}
            {PERSONALITY_STATS.map((boostStat) => (
              <React.Fragment key={`row-${boostStat}`}>
                <span className="wb-pers-row-head" aria-hidden="true">
                  <GameIcon kind="stat" id={boostStat} size={10} decorative />
                  <span>{PERSONALITY_MATRIX_SHORT_LABELS[boostStat]}</span>
                </span>
                {PERSONALITY_STATS.map((penaltyStat) => {
                  const cell = cellByStat.get(`${boostStat}:${penaltyStat}`);
                  if (!cell) return null;
                  const key = `${boostStat}:${penaltyStat}`;
                  if (cell.disabled || !cell.rule) {
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`wb-pers-cell${cell.diagonal ? ' is-diagonal' : ' is-unavailable'}`}
                        aria-label={cell.ariaLabel}
                        data-boost={boostStat}
                        data-penalty={penaltyStat}
                        disabled
                        tabIndex={-1}
                      >
                        <span className="wb-pers-cell-neutral" aria-hidden="true">{cell.diagonal ? '–' : '·'}</span>
                      </button>
                    );
                  }
                  const rule = cell.rule;
                  const selected = rule.id === currentId;
                  return (
                    <PersonalityOptionCell
                      key={rule.id}
                      rule={rule}
                      cell={cell}
                      selected={selected}
                      hasValue={!!currentRule}
                      isDisabled={isDisabled}
                      onSelect={handleSelect}
                      onHover={setHoveredId}
                      onLeave={clearHover}
                    />
                  );
                })}
              </React.Fragment>
            ))}
          </div>
          <p className="wb-pers-preview" role="status" aria-live="polite">
            {previewRule
              ? personalityPreviewText(previewRule)
              : 'Unset / Global baseline — no personality growth change.'}
          </p>
          <div className="wb-pers-pop-foot">
            <button
              type="button"
              className={`wb-pers-unset${currentId == null ? ' is-selected' : ''}`}
              aria-pressed={currentId == null}
              data-personality-unset
              onClick={() => handleSelect(null)}
            >
              Unset / Global baseline
            </button>
            <a
              className="wb-pers-link"
              href={PERSONALITY_GLOSSARY_HREF}
              onClick={() => dispatch({ type: 'close' })}
            >
              Personality glossary → Codex
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default PersonalityPicker;
