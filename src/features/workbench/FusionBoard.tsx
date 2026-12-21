import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, ReactNode } from 'react';
import {
  AlertTriangle, ArrowLeftRight, ArrowRight, Check, ChevronLeft, ChevronRight, Info, Plus, Redo2, RotateCcw, Search, Undo2, X,
} from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import type {
  FusionDraft, FusionPair, FusionPairOrder, FusionSeatRef, FusionSeatRole,
} from '../../lib/fusionPlan';
import {
  FUSION_PAIR_COUNT, addRosterCreature, assignSeat, clearSeat, computeFusionApply, createFusionDraft, draftDiffSummary,
  fusionPreview, moveOrSwapSeat, pairInOrder, removeRosterCreature, swapPairRoles, validateFusionDraft,
} from '../../lib/fusionPlan';
import { CREATURE_THEMES } from '../../lib/pickerUtils';
import { formatNumber } from '../../lib/format';
import { ClassBadge, CreatureSprite, Modal } from '../../components/ui';
import { BulkSweep, FusionSigil } from '../../components/Motion';
import {
  FusionClassDelta, FusionPreviewWarnings, FusionStatsTable, FusionTraitBlock, FusionUsageList,
} from './FusionCandidatePreview';
import {
  DEFAULT_FUSION_FILTERS, FUSION_CLASSES, FUSION_LIBRARY_INITIAL_LIMIT, FUSION_LIBRARY_MORE_STEP,
  applyOverwriteSummary, buildCreatureLibrary, creatureFamilyOptions, deltaClass, draftUsage, filterCreatureLibrary,
  formatApplyToastSummary, formatDelta, formatDraftSummary, groupRoster, nextEmptySeat, orderedSeats, pairLabel,
  pairPreviewSummary, parseSeatKey, previewWarningCount, sameSeat, seatKey, seatLabel, seatValue, slotLabel,
} from './fusionBoardHelpers';
import type { CreatureLibraryEntry, FusionLibraryFilters } from './fusionBoardHelpers';
import './fusionBoard.css';

export interface FusionBoardApplyResult {
  build: Build;
  changedCount: number;
  warnings: string[];
  summary: string;
  draft: FusionDraft;
}

export interface FusionBoardProps {
  open: boolean;
  onClose: () => void;
  build: Build;
  data: AppData;
  index: DataIndexes;
  onApply: (result: FusionBoardApplyResult) => void;
}

type NoticeTone = 'info' | 'ok' | 'warn';

interface Notice {
  text: string;
  tone: NoticeTone;
  swapPairIndex?: number;
}

type MobileStep = 'roster' | 'pair' | 'review';

const MOBILE_STEPS: readonly { id: MobileStep; label: string }[] = [
  { id: 'roster', label: 'Roster' },
  { id: 'pair', label: 'Pair' },
  { id: 'review', label: 'Review' },
];

const ROSTER_CAP = FUSION_PAIR_COUNT * 2;
const UNDO_LIMIT = 30;
/** Step workflow is used for phones and narrow tablets; bottom-sheet geometry kicks in at ≤720px. */
const MOBILE_QUERY = '(max-width: 900px)';

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, [query]);
  return matches;
}

/**
 * Slot-anchored Fusion Board modal. Mounts a fresh session whenever `open` becomes true, keeps
 * every edit in local draft state, and only writes to the build through `onApply` after the final
 * Apply/confirm click.
 */
export function FusionBoard(props: FusionBoardProps) {
  if (!props.open) return null;
  return <FusionBoardSession {...props} />;
}

function FusionBoardSession({ onClose, build, data, index, onApply }: FusionBoardProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const orderSelectId = `fb-order-${uid}`;
  const seatTargetId = `fb-seat-target-${uid}`;

  const [draft, setDraft] = useState<FusionDraft>(() => createFusionDraft(build, data));
  const [past, setPast] = useState<FusionDraft[]>([]);
  const [future, setFuture] = useState<FusionDraft[]>([]);
  const [focusedSeat, setFocusedSeat] = useState<FusionSeatRef>({ pairIndex: 0, role: 'primary' });
  const [moveFrom, setMoveFrom] = useState<FusionSeatRef | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pairOrder, setPairOrder] = useState<FusionPairOrder>('primaries-first');
  const [filters, setFilters] = useState<FusionLibraryFilters>(DEFAULT_FUSION_FILTERS);
  const [visibleLimit, setVisibleLimit] = useState(FUSION_LIBRARY_INITIAL_LIMIT);
  const [confirming, setConfirming] = useState(false);
  const [mobileStep, setMobileStep] = useState<MobileStep>('roster');
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const dragFromRef = useRef<FusionSeatRef | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const applyBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setVisibleLimit(FUSION_LIBRARY_INITIAL_LIMIT);
  }, [filters.query, filters.klass, filters.family, filters.theme, filters.usage, filters.sort]);

  // -------------------------------------------------------------------------
  // Derived state
  // -------------------------------------------------------------------------
  const usage = useMemo(() => draftUsage(draft), [draft]);
  const inPlanIds = useMemo(() => new Set(Object.keys(usage.total)), [usage]);
  const issues = useMemo(() => validateFusionDraft(draft, data), [draft, data]);
  const applyResult = useMemo(() => computeFusionApply(draft, build, data), [draft, build, data]);
  const diff = useMemo(() => draftDiffSummary(draft, build), [draft, build]);
  const overwrite = useMemo(() => applyOverwriteSummary(applyResult), [applyResult]);
  const initialPairs = useMemo(() => createFusionDraft(build, data).pairs, [build, data]);
  const draftIsInitial = useMemo(
    () => draft.roster.length === 0
      && draft.pairs.length === initialPairs.length
      && draft.pairs.every((p, i) => p.primary === initialPairs[i]?.primary && p.partner === initialPairs[i]?.partner),
    [draft, initialPairs],
  );
  const pairPreviews = useMemo(
    () => Array.from({ length: FUSION_PAIR_COUNT }, (_, i) => {
      const pair = draft.pairs?.[i] ?? { primary: null, partner: null };
      return fusionPreview(pair.primary, pair.partner, build.party?.[i] ?? null, index, data, {
        draft, build, slotIndex: i,
      });
    }),
    [draft, build, data, index],
  );
  const libraryEntries = useMemo(() => buildCreatureLibrary(data, index), [data, index]);
  const families = useMemo(() => creatureFamilyOptions(data), [data]);
  const filteredCreatures = useMemo(
    () => filterCreatureLibrary(libraryEntries, filters, inPlanIds),
    [libraryEntries, filters, inPlanIds],
  );
  const shownCreatures = filteredCreatures.slice(0, visibleLimit);
  const rosterGroups = useMemo(() => groupRoster(draft.roster), [draft.roster]);

  const focusedPair: FusionPair = draft.pairs?.[focusedSeat.pairIndex] ?? { primary: null, partner: null };
  const focusedPreview = pairPreviews[focusedSeat.pairIndex] ?? pairPreviews[0];
  const focusedPrimaryCreature = focusedPair.primary ? index.creatureById.get(focusedPair.primary) ?? null : null;
  const focusedPartnerCreature = focusedPair.partner ? index.creatureById.get(focusedPair.partner) ?? null : null;

  const nameOf = useCallback((id: string | null | undefined): string => {
    if (!id) return 'Empty';
    return index.creatureById.get(id)?.name ?? id;
  }, [index]);

  const draftSummary = formatDraftSummary(applyResult.changedCount, applyResult.warnings.length);
  const canApply = applyResult.changedCount > 0 && issues.length === 0;
  const applyDisabledReason = issues.length > 0
    ? `Fix ${issues.length} blocking issue${issues.length === 1 ? '' : 's'} on the board before applying.`
    : applyResult.changedCount === 0
      ? 'No changes to apply yet.'
      : undefined;
  const focusedPairLine = pairPreviewSummary(
    focusedPreview,
    focusedPair.primary ? nameOf(focusedPair.primary) : null,
    focusedPair.partner ? nameOf(focusedPair.partner) : null,
  );
  const liveSummary = `${pairLabel(focusedSeat.pairIndex)}: ${focusedPairLine} Draft: ${draftSummary}.`;
  const roster = draft.roster ?? [];
  const rosterFull = roster.length >= ROSTER_CAP;

  // -------------------------------------------------------------------------
  // Draft history + mutations
  // -------------------------------------------------------------------------
  const applyDraft = (next: FusionDraft, nextNotice: Notice | null = null): boolean => {
    if (next === draft) {
      if (nextNotice) setNotice(nextNotice);
      return false;
    }
    setPast((prev) => [...prev.slice(-(UNDO_LIMIT - 1)), draft]);
    setFuture([]);
    setDraft(next);
    setNotice(nextNotice);
    setConfirming(false);
    setMoveFrom(null);
    return true;
  };

  const undo = () => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast(past.slice(0, -1));
    setFuture([draft, ...future].slice(0, UNDO_LIMIT));
    setDraft(prev);
    setNotice({ text: 'Undid the last board change.', tone: 'info' });
    setMoveFrom(null);
    setConfirming(false);
  };

  const redo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture(future.slice(1));
    setPast([...past.slice(-(UNDO_LIMIT - 1)), draft]);
    setDraft(next);
    setNotice({ text: 'Redid the board change.', tone: 'info' });
    setMoveFrom(null);
    setConfirming(false);
  };

  const resetDraft = () => {
    if (draftIsInitial) return;
    const fresh = createFusionDraft(build, data);
    applyDraft(fresh, { text: 'Reset the draft to the current party.', tone: 'info' });
    setFocusedSeat({ pairIndex: 0, role: 'primary' });
    setMobileStep('roster');
  };

  const updateFilters = (patch: Partial<FusionLibraryFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  };

  const resetFilters = () => {
    setFilters(DEFAULT_FUSION_FILTERS);
  };

  const seatCreature = (creatureId: string) => {
    const res = assignSeat(draft, focusedSeat.pairIndex, focusedSeat.role, creatureId, data);
    if (res.blocked) {
      setNotice({
        text: res.notice ?? 'That seat cannot take this creature yet.',
        tone: 'warn',
        ...(res.canSwapRoles ? { swapPairIndex: focusedSeat.pairIndex } : {}),
      });
      return;
    }
    if (!res.changed) {
      setMoveFrom(null);
      const nextSeat = nextEmptySeat(draft, pairOrder, focusedSeat);
      if (nextSeat && !sameSeat(nextSeat, focusedSeat)) {
        setFocusedSeat(nextSeat);
        setNotice({
          text: `${nameOf(creatureId)} is already in ${seatLabel(focusedSeat)}. Focus moved to ${seatLabel(nextSeat)}.`,
          tone: 'info',
        });
      } else {
        setNotice({ text: `${nameOf(creatureId)} is already in ${seatLabel(focusedSeat)}.`, tone: 'info' });
      }
      return;
    }
    const nextSeat = nextEmptySeat(res.draft, pairOrder, focusedSeat) ?? focusedSeat;
    const ok = applyDraft(res.draft, res.notice ? { text: res.notice, tone: res.autoSwapped ? 'ok' : 'info' } : null);
    if (ok) setFocusedSeat(nextSeat);
  };

  const removeSeat = (ref: FusionSeatRef) => {
    const pair = draft.pairs?.[ref.pairIndex] ?? { primary: null, partner: null };
    const value = ref.role === 'primary' ? pair.primary : pair.partner;
    if (!value) return;
    const next = clearSeat(draft, ref.pairIndex, ref.role);
    if (next === draft) return;
    const hadPartner = ref.role === 'primary' && !!pair.partner;
    const text = ref.role === 'primary'
      ? (hadPartner
        ? `Removed ${nameOf(value)} and their fusion partner from ${pairLabel(ref.pairIndex)}.`
        : `Removed ${nameOf(value)} from ${pairLabel(ref.pairIndex)}.`)
      : `Cleared the fusion partner from ${pairLabel(ref.pairIndex)}.`;
    setFocusedSeat(ref);
    applyDraft(next, { text, tone: 'info' });
  };

  const swapRoles = (pairIndex: number) => {
    const pair = draft.pairs?.[pairIndex];
    if (!pair?.primary || !pair?.partner) return;
    const next = swapPairRoles(draft, pairIndex);
    if (next === draft) return;
    applyDraft(next, {
      text: `Swapped ${pairLabel(pairIndex)} roles: ${nameOf(pair.partner)} is now primary and ${nameOf(pair.primary)} is the fusion partner.`,
      tone: 'info',
    });
    setFocusedSeat({ pairIndex, role: 'primary' });
  };

  const clearPair = (pairIndex: number) => {
    const pair = draft.pairs?.[pairIndex];
    if (!pair || (!pair.primary && !pair.partner)) return;
    const next = clearSeat(draft, pairIndex);
    if (next === draft) return;
    applyDraft(next, { text: `Cleared ${pairLabel(pairIndex)}.`, tone: 'info' });
    setFocusedSeat({ pairIndex, role: 'primary' });
  };

  const addToRoster = (creatureId: string) => {
    const currentRoster = draft.roster ?? [];
    if (currentRoster.length >= ROSTER_CAP) {
      setNotice({
        text: `Roster tray is full (${ROSTER_CAP} creatures max). Pair it or remove a token to add more.`,
        tone: 'warn',
      });
      return;
    }
    const next = addRosterCreature(draft, creatureId);
    if (next === draft) return;
    applyDraft(next, {
      text: `Added ${nameOf(creatureId)} to the roster tray (${currentRoster.length + 1}/${ROSTER_CAP}).`,
      tone: 'info',
    });
  };

  const removeRosterOne = (creatureId: string) => {
    const next = removeRosterCreature(draft, creatureId);
    if (next === draft) return;
    applyDraft(next, null);
  };

  const clearRoster = () => {
    if ((draft.roster ?? []).length === 0) return;
    applyDraft({ ...draft, roster: [] }, { text: 'Cleared the roster tray.', tone: 'info' });
  };

  const pairRoster = () => {
    const currentRoster = draft.roster ?? [];
    if (currentRoster.length === 0) return;
    const next = pairInOrder(draft, currentRoster, pairOrder);
    const samePairs = next.pairs.every((p, i) => (
      p.primary === draft.pairs?.[i]?.primary && p.partner === draft.pairs?.[i]?.partner
    ));
    if (samePairs) {
      setNotice({ text: 'Pair in order made no changes — those seats already hold this roster order.', tone: 'info' });
      return;
    }
    const placed = Math.min(currentRoster.length, ROSTER_CAP);
    const extra = currentRoster.length > ROSTER_CAP ? ` Extra tokens beyond ${ROSTER_CAP} were ignored.` : '';
    applyDraft(next, {
      text: `Paired ${placed} roster creature${placed === 1 ? '' : 's'} ${pairOrder === 'primaries-first' ? 'primaries first' : 'pair by pair'}. Roster tokens stay in the tray.${extra}`,
      tone: 'ok',
    });
    setFocusedSeat({ pairIndex: 0, role: 'primary' });
  };

  const moveSeat = (from: FusionSeatRef, to: FusionSeatRef) => {
    const fromVal = seatValue(draft, from);
    if (!fromVal) return;
    const toVal = seatValue(draft, to);
    const fromName = nameOf(fromVal);
    const toName = toVal ? nameOf(toVal) : null;
    const next = moveOrSwapSeat(draft, from, to);
    setFocusedSeat(to);
    if (next === draft) {
      setNotice({
        text: `Can't move ${fromName} to ${seatLabel(to)} — that would leave a fusion partner without a primary or fuse a creature with itself.`,
        tone: 'warn',
      });
      return;
    }
    const text = toName
      ? `Swapped ${fromName} and ${toName} between ${seatLabel(from)} and ${seatLabel(to)}.`
      : `Moved ${fromName} from ${seatLabel(from)} to ${seatLabel(to)}.`;
    applyDraft(next, { text, tone: 'ok' });
  };

  const handleSeatClick = (ref: FusionSeatRef) => {
    const value = seatValue(draft, ref);
    if (moveFrom) {
      if (sameSeat(moveFrom, ref)) {
        setMoveFrom(null);
        setFocusedSeat(ref);
        setNotice({ text: 'Move cancelled.', tone: 'info' });
        return;
      }
      const from = moveFrom;
      setMoveFrom(null);
      moveSeat(from, ref);
      return;
    }
    setFocusedSeat(ref);
    if (value) {
      setMoveFrom(ref);
      setNotice({
        text: `${nameOf(value)} is selected — click another seat to move or swap, or pick a library creature to replace ${seatLabel(ref)}.`,
        tone: 'info',
      });
    } else {
      setNotice(null);
    }
  };

  // Optional desktop drag-and-drop enhancement; click/keyboard always works.
  const onSeatDragStart = (e: ReactDragEvent<HTMLButtonElement>, ref: FusionSeatRef) => {
    dragFromRef.current = ref;
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', seatKey(ref));
    } catch {
      // DataTransfer may be unavailable in synthetic events; dragFromRef still carries the source.
    }
  };

  const onSeatDragEnd = () => {
    dragFromRef.current = null;
  };

  const onSeatDragOver = (e: ReactDragEvent<HTMLDivElement>, ref: FusionSeatRef) => {
    const from = dragFromRef.current;
    if (!from || sameSeat(from, ref)) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = 'move';
    } catch {
      // ignore
    }
  };

  const onSeatDrop = (e: ReactDragEvent<HTMLDivElement>, ref: FusionSeatRef) => {
    const from = dragFromRef.current;
    dragFromRef.current = null;
    if (!from || sameSeat(from, ref)) return;
    e.preventDefault();
    moveSeat(from, ref);
  };

  // -------------------------------------------------------------------------
  // Confirm + apply
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (confirming) confirmBtnRef.current?.focus();
  }, [confirming]);

  useEffect(() => {
    if (!confirming) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setConfirming(false);
        applyBtnRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [confirming]);

  const cancelConfirm = () => {
    setConfirming(false);
    applyBtnRef.current?.focus({ preventScroll: true });
  };

  const finishApply = () => {
    if (applyResult.changedCount <= 0 || issues.length > 0) return;
    const result: FusionBoardApplyResult = {
      build: applyResult.build,
      changedCount: applyResult.changedCount,
      warnings: applyResult.warnings.map((warning) => warning.message),
      summary: formatApplyToastSummary(applyResult.changedCount, applyResult.warnings.length),
      draft,
    };
    setConfirming(false);
    onApply(result);
    onClose();
  };

  const handleApplyClick = () => {
    if (!canApply) return;
    if (confirming) {
      finishApply();
      return;
    }
    if (overwrite.hasPrimaryOverwrite) {
      setMoveFrom(null);
      setNotice(null);
      setConfirming(true);
      return;
    }
    finishApply();
  };

  // -------------------------------------------------------------------------
  // Render helpers
  // -------------------------------------------------------------------------
  const renderNotice = () => {
    if (!notice) return null;
    const Icon = notice.tone === 'warn' ? AlertTriangle : notice.tone === 'ok' ? Check : Info;
    const swapIndex = notice.swapPairIndex;
    return (
      <div className={`fb-notice is-${notice.tone}`} role="status" aria-live="polite">
        <Icon size={14} aria-hidden="true" />
        <span className="fb-notice-text">{notice.text}</span>
        {swapIndex != null ? (
          <button type="button" className="btn btn-sm fb-notice-action" onClick={() => swapRoles(swapIndex)}>
            <ArrowLeftRight size={12} aria-hidden="true" /> Swap roles
          </button>
        ) : null}
        <button type="button" className="fb-notice-x" onClick={() => setNotice(null)} aria-label="Dismiss message">
          <X size={13} aria-hidden="true" />
        </button>
      </div>
    );
  };

  const renderTray = () => (
    <div className="fb-tray" role="group" aria-label="Roster tray">
      <div className="fb-tray-head">
        <span className="fb-tray-title">
          Roster tray
          <span className="fb-tray-count" title={`${roster.length} of ${ROSTER_CAP} roster tokens`}>{roster.length}/{ROSTER_CAP}</span>
        </span>
        <div className="fb-tray-actions">
          <label className="fb-order" htmlFor={orderSelectId}>
            <span>Order</span>
            <select
              id={orderSelectId}
              className="select select-sm"
              value={pairOrder}
              onChange={(e) => {
                const next: FusionPairOrder = e.target.value === 'pair-by-pair' ? 'pair-by-pair' : 'primaries-first';
                setPairOrder(next);
                setNotice({
                  text: `Seat and pairing order: ${next === 'primaries-first' ? 'Primaries first' : 'Pair by pair'}.`,
                  tone: 'info',
                });
              }}
              title="Order used for Pair in order and for auto-advancing the focused seat"
            >
              <option value="primaries-first">Primaries first</option>
              <option value="pair-by-pair">Pair by pair</option>
            </select>
          </label>
          <button
            type="button"
            className="btn btn-sm fb-pair-btn"
            onClick={pairRoster}
            disabled={roster.length === 0}
            title={roster.length === 0
              ? 'Add creatures to the roster tray first'
              : `Fill the 12 seats from ${roster.length} roster token${roster.length === 1 ? '' : 's'} (${pairOrder === 'primaries-first' ? 'primaries first' : 'pair by pair'})`}
          >
            Pair in order
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={clearRoster}
            disabled={roster.length === 0}
            aria-label="Clear roster tray"
          >
            Clear roster
          </button>
        </div>
      </div>
      {rosterGroups.length > 0 ? (
        <div className="fb-tray-tokens" aria-label="Roster tokens">
          {rosterGroups.map(({ id, count }) => {
            const c = index.creatureById.get(id);
            const nm = c?.name ?? id;
            return (
              <div className="fb-token" key={id}>
                <button
                  type="button"
                  className="fb-token-main"
                  onClick={() => seatCreature(id)}
                  title={`Seat ${nm} into ${seatLabel(focusedSeat)}`}
                  aria-label={`Seat ${nm} into ${seatLabel(focusedSeat)} (${count} in roster)`}
                >
                  <CreatureSprite name={nm} sprite={c?.sprite} klass={c?.klass} size="xs" />
                  <span className="fb-token-name">{nm}</span>
                  {count > 1 ? <span className="fb-token-count" title={`${count} copies in roster tray`}>×{count}</span> : null}
                </button>
                <button
                  type="button"
                  className="fb-token-remove"
                  onClick={() => removeRosterOne(id)}
                  aria-label={`Remove one ${nm} from roster tray`}
                  title="Remove one from roster"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="fb-tray-empty">
          Roster empty — use <strong>+</strong> on a library row, then <strong>Pair in order</strong>.
        </p>
      )}
    </div>
  );

  const renderLibraryRow = (entry: CreatureLibraryEntry) => {
    const c = entry.creature;
    const copies = usage.total[c.id] ?? 0;
    const seatedCopies = usage.seats[c.id] ?? 0;
    const rosterCopies = usage.roster[c.id] ?? 0;
    const copyTitle = `${copies} cop${copies === 1 ? 'y' : 'ies'} in draft (${seatedCopies} in seats, ${rosterCopies} in roster)`;
    const metaBits = [
      c.klass || 'Unknown class',
      c.family,
      entry.realmDepth != null ? `RD ${entry.realmDepth}` : null,
    ].filter(Boolean);
    return (
      <div className="fb-row" role="listitem" key={c.id}>
        <button
          type="button"
          className="fb-row-main"
          onClick={() => seatCreature(c.id)}
          aria-label={`Seat ${c.name} into ${seatLabel(focusedSeat)}${copies > 0 ? ` (${copies} already in draft)` : ''}`}
          title={`Seat ${c.name} into ${seatLabel(focusedSeat)}`}
        >
          <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="sm" />
          <span className="fb-row-text">
            <span className="fb-row-title">
              <span className="fb-row-name">{c.name}</span>
              {copies > 0 ? <span className="fb-row-copies" title={copyTitle}>×{copies}</span> : null}
              {c.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
            </span>
            <span className="fb-row-sub">{metaBits.join(' · ')}</span>
            <span className="fb-row-trait" title={c.traitName || 'No innate trait listed'}>
              {c.traitName || 'No innate trait listed'}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="fb-row-add"
          onClick={() => addToRoster(c.id)}
          disabled={rosterFull}
          aria-label={`Add ${c.name} to roster tray${copies > 0 ? ` (${copies} already in draft)` : ''}`}
          title={rosterFull ? `Roster tray is full (${ROSTER_CAP})` : `Add ${c.name} to roster tray`}
        >
          <Plus size={15} aria-hidden="true" />
        </button>
      </div>
    );
  };

  const renderLibrary = () => (
    <section className="fb-library" aria-label="Creature library">
      <div className="fb-lib-head">
        <div className="fb-lib-topline">
          <span className="eyebrow">Creature library</span>
          <span className="fb-lib-target" title="Library rows seat into the focused seat">
            Seat: <strong>{seatLabel(focusedSeat)}</strong>
          </span>
        </div>
        <div className="search-field fb-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={filters.query}
            onChange={(e) => updateFilters({ query: e.target.value })}
            placeholder="Search name, trait, class, family, race…"
            aria-label="Search creatures by name, trait, class, family, or race"
            autoComplete="off"
            spellCheck={false}
          />
          {filters.query ? (
            <button
              type="button"
              className="search-clear"
              onClick={() => updateFilters({ query: '' })}
              aria-label="Clear creature search"
            >
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div className="fb-filters">
          <select
            className="select select-sm"
            value={filters.klass}
            onChange={(e) => updateFilters({ klass: e.target.value })}
            aria-label="Filter by class"
          >
            <option value="">All classes</option>
            {FUSION_CLASSES.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <select
            className="select select-sm"
            value={filters.family}
            onChange={(e) => updateFilters({ family: e.target.value })}
            aria-label="Filter by family"
          >
            <option value="">All families</option>
            {families.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
          <select
            className="select select-sm"
            value={filters.theme}
            onChange={(e) => updateFilters({ theme: e.target.value })}
            aria-label="Filter by theme"
          >
            <option value="">All themes</option>
            {CREATURE_THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <select
            className="select select-sm"
            value={filters.usage}
            onChange={(e) => updateFilters({ usage: e.target.value as FusionLibraryFilters['usage'] })}
            aria-label="Filter by draft usage"
          >
            <option value="all">Any usage</option>
            <option value="in-plan">In plan (seats/roster)</option>
            <option value="unused">Unused</option>
          </select>
          <select
            className="select select-sm fb-sort"
            value={filters.sort}
            onChange={(e) => updateFilters({ sort: e.target.value as FusionLibraryFilters['sort'] })}
            aria-label="Sort creatures"
          >
            <option value="name">Sort: Name (A–Z)</option>
            <option value="total">Sort: Total stats (high → low)</option>
            <option value="health">Sort: Health (high → low)</option>
            <option value="realm">Sort: Realm depth (early → deep)</option>
          </select>
        </div>
        <div className="fb-lib-status">
          <span>
            <strong>{formatNumber(filteredCreatures.length)}</strong> of {formatNumber(libraryEntries.length)} creatures
          </span>
          <span className="fb-lib-hint" title="Click a creature row to seat it in the focused seat; use + to add it to the roster tray">
            + adds to tray
          </span>
        </div>
      </div>
      <div className="fb-lib-list" role="list" aria-label="Creature results">
        {shownCreatures.map((entry) => renderLibraryRow(entry))}
        {filteredCreatures.length === 0 ? (
          <div className="fb-lib-empty">
            <span>No creatures match these filters.</span>
            <button type="button" className="btn btn-sm" onClick={resetFilters}>Reset filters</button>
          </div>
        ) : null}
        {filteredCreatures.length > shownCreatures.length ? (
          <div className="fb-lib-more-wrap">
            <button
              type="button"
              className="btn btn-sm fb-lib-more"
              onClick={() => setVisibleLimit((n) => n + FUSION_LIBRARY_MORE_STEP)}
            >
              Show {Math.min(FUSION_LIBRARY_MORE_STEP, filteredCreatures.length - shownCreatures.length)} more
              {' '}({formatNumber(filteredCreatures.length - shownCreatures.length)} remaining)
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );

  const renderSeat = (pairIndex: number, role: FusionSeatRole) => {
    const pair = draft.pairs?.[pairIndex] ?? { primary: null, partner: null };
    const value = role === 'primary' ? pair.primary : pair.partner;
    const creature = value ? index.creatureById.get(value) ?? null : null;
    const ref: FusionSeatRef = { pairIndex, role };
    const isFocused = sameSeat(focusedSeat, ref);
    const isArmed = sameSeat(moveFrom, ref);
    const roleLetter = role === 'primary' ? 'P' : 'F';
    const roleTitle = role === 'primary' ? 'Primary' : 'Fusion partner';
    const cls = `fb-seat${creature ? ' is-filled' : ' is-empty'}${isFocused ? ' is-focused' : ''}${isArmed ? ' is-armed' : ''}`;

    if (!creature) {
      const cta = role === 'primary' ? 'Choose primary' : 'Choose partner';
      const needsPrimary = role === 'partner' && !pair.primary;
      const sub = needsPrimary
        ? 'Needs a primary first'
        : isFocused
          ? 'Focused — pick a creature'
          : 'Tap to focus';
      return (
        <div
          className={cls}
          key={`${pairIndex}-${role}`}
          role="group"
          aria-label={`${pairLabel(pairIndex)} ${roleTitle} seat, empty`}
          onDragOver={(e) => onSeatDragOver(e, ref)}
          onDrop={(e) => onSeatDrop(e, ref)}
        >
          <button
            type="button"
            className="fb-seat-main fb-seat-empty"
            onClick={() => handleSeatClick(ref)}
            aria-pressed={isFocused}
            aria-label={`${cta} for ${pairLabel(pairIndex)} (${roleTitle} seat${isFocused ? ', focused' : ''})`}
          >
            <span className={`fb-role is-${role}`} aria-hidden="true">{roleLetter}</span>
            <span className="fb-seat-empty-text">
              <span className="fb-seat-empty-title">{cta}</span>
              <span className="fb-seat-empty-sub">{sub}</span>
            </span>
          </button>
        </div>
      );
    }

    const seatCopies = usage.seats[creature.id] ?? 0;
    const removeLabel = role === 'primary'
      ? `Remove ${creature.name}${pair.partner ? ' and its fusion partner' : ''} from ${pairLabel(pairIndex)}`
      : `Clear fusion partner ${creature.name} from ${pairLabel(pairIndex)}`;
    return (
      <div
        className={cls}
        key={`${pairIndex}-${role}`}
        role="group"
        aria-label={`${pairLabel(pairIndex)} ${roleTitle} seat`}
        onDragOver={(e) => onSeatDragOver(e, ref)}
        onDrop={(e) => onSeatDrop(e, ref)}
      >
        <button
          type="button"
          className="fb-seat-main fb-seat-filled"
          onClick={() => handleSeatClick(ref)}
          aria-pressed={isArmed}
          aria-label={`${creature.name}, ${roleTitle} in ${pairLabel(pairIndex)}${isArmed
            ? '. Selected for move or swap — activate another seat to move or swap'
            : '. Activate to select, then activate another seat to move or swap'}`}
          title={isArmed
            ? 'Selected — click another seat to move or swap'
            : 'Click to select, then click another seat to move or swap (or drag)'}
          draggable
          onDragStart={(e) => onSeatDragStart(e, ref)}
          onDragEnd={onSeatDragEnd}
        >
          <span className={`fb-role is-${role}`} aria-hidden="true">{roleLetter}</span>
          <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="sm" />
          <span className="fb-seat-text">
            <span className="fb-seat-name">
              <span className="fb-seat-name-text">{creature.name}</span>
              {seatCopies > 1 ? (
                <span className="fb-copy-badge" title={`${seatCopies} copies across draft seats`}>×{seatCopies}</span>
              ) : null}
            </span>
            <span className="fb-seat-meta">
              {isArmed ? 'Moving — pick a seat' : `${creature.klass || 'Unknown'} · ${creature.family}`}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="fb-seat-remove"
          onClick={() => removeSeat(ref)}
          aria-label={removeLabel}
          title={role === 'primary'
            ? (pair.partner ? 'Remove primary and its fusion partner' : 'Remove primary')
            : 'Clear fusion partner'}
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>
    );
  };

  const renderPairRow = (pairIndex: number) => {
    const pair = draft.pairs?.[pairIndex] ?? { primary: null, partner: null };
    const preview = pairPreviews[pairIndex];
    const primary = pair.primary ? index.creatureById.get(pair.primary) ?? null : null;
    const partner = pair.partner ? index.creatureById.get(pair.partner) ?? null : null;
    const isFocusedPair = focusedSeat.pairIndex === pairIndex;
    const diffEntry = diff.changes.find((c) => c.pairIndex === pairIndex);
    const pairIssueCount = issues.filter((issue) => issue.pairIndex === pairIndex).length;
    const warnCount = previewWarningCount(preview) + pairIssueCount;
    const canSwap = !!pair.primary && !!pair.partner && pair.primary !== pair.partner;
    const deltaTone = deltaClass(preview.totalDelta);
    return (
      <li
        className={`fb-pair${isFocusedPair ? ' is-focused-pair' : ''}${diffEntry ? ' is-changed' : ''}`}
        key={pairIndex}
        aria-label={`${pairLabel(pairIndex)} for ${slotLabel(pairIndex)}`}
      >
        <div className="fb-pair-head">
          <div className="fb-pair-id">
            <span className="fb-pair-num">{pairLabel(pairIndex)}</span>
            <ArrowRight size={11} aria-hidden="true" />
            <span className="fb-pair-slot">{slotLabel(pairIndex)}</span>
            {diffEntry ? <span className="mini-tag mini-gold">Changed</span> : null}
            {pairIssueCount > 0 ? (
              <span className="mini-tag mini-red">{pairIssueCount} issue{pairIssueCount === 1 ? '' : 's'}</span>
            ) : null}
          </div>
          <div className="fb-pair-actions">
            <button
              type="button"
              className="fb-mini-btn"
              onClick={() => swapRoles(pairIndex)}
              disabled={!canSwap}
              aria-label={`Swap primary and fusion partner roles in ${pairLabel(pairIndex)}`}
              title={canSwap
                ? 'Swap primary and fusion partner roles'
                : 'Both a primary and a different fusion partner are needed to swap roles'}
            >
              <ArrowLeftRight size={12} aria-hidden="true" /> Swap roles
            </button>
            <button
              type="button"
              className="fb-mini-btn"
              onClick={() => clearPair(pairIndex)}
              disabled={!pair.primary && !pair.partner}
              aria-label={`Clear ${pairLabel(pairIndex)}`}
              title={pair.partner ? 'Clear both primary and fusion partner' : 'Clear the primary seat'}
            >
              <X size={12} aria-hidden="true" /> Clear pair
            </button>
          </div>
        </div>
        <div className="fb-seats">
          {renderSeat(pairIndex, 'primary')}
          <div className="fb-seat-link">
            <FusionSigil
              primaryClass={primary?.klass}
              partnerClass={partner?.klass}
              fused={!!(pair.primary && pair.partner && pair.primary !== pair.partner)}
              size={24}
              animateKey={`${pair.primary ?? ''}|${pair.partner ?? ''}`}
              label={`${pairLabel(pairIndex)} fusion link`}
            />
          </div>
          {renderSeat(pairIndex, 'partner')}
        </div>
        <div className="fb-pair-summary">
          {pair.primary ? (
            <>
              <span className="fb-sum-item">
                <span className="fb-sum-k">Effective class</span>
                {preview.effectiveClass ? <ClassBadge klass={preview.effectiveClass} /> : <span>Unknown</span>}
                {preview.classChanged && preview.primaryClass ? (
                  <span className="fb-sum-was">was {preview.primaryClass}</span>
                ) : null}
              </span>
              {pair.partner ? (
                <span className={`fb-sum-item fb-sum-delta ${deltaTone}`} title="Total base stat change vs the primary creature (averaged, rounded down)">
                  <span className="fb-sum-k">Total stats</span> <strong>{formatDelta(preview.totalDelta)}</strong>
                </span>
              ) : (
                <span className="fb-sum-item fb-sum-k">No fusion partner yet</span>
              )}
              {warnCount > 0 ? (
                <span className={`fb-sum-item ${pairIssueCount > 0 ? 'fb-sum-block' : 'fb-sum-warn'}`}>
                  <AlertTriangle size={11} aria-hidden="true" /> {warnCount} warning{warnCount === 1 ? '' : 's'}
                </span>
              ) : (
                <span className="fb-sum-item fb-sum-ok"><Check size={11} aria-hidden="true" /> No preview warnings</span>
              )}
            </>
          ) : (
            <span className="fb-sum-item fb-sum-k">Empty pair — choose a primary creature or pair from the roster tray.</span>
          )}
        </div>
      </li>
    );
  };

  const renderPairList = () => (
    <ol className="fb-pair-list" aria-label="Six slot-anchored fusion pairs">
      {Array.from({ length: FUSION_PAIR_COUNT }, (_, i) => renderPairRow(i))}
    </ol>
  );

  const renderPairsColumn = () => (
    <section className="fb-pairs-col" aria-label="Fusion pairs board">
      <div className="fb-pairs-top">
        <div className="fb-pairs-head">
          <div className="fb-pairs-title">
            <span className="eyebrow">Fusion board</span>
            <span className="fb-col-title">6 pairs · 12 seats</span>
          </div>
          <span className="fb-pair-hint-inline">Click a filled seat, then another, to move or swap</span>
        </div>
        {renderTray()}
      </div>
      {renderNotice()}
      {renderPairList()}
    </section>
  );

  const renderDraftChanges = () => {
    const changes = applyResult.changes;
    const warnings = applyResult.warnings;
    return (
      <div className="fb-draft">
        <div className="fb-pv-label">
          Draft changes
          <span className="fb-draft-count">{diff.changedCount} of 6 pairs changed</span>
        </div>
        {issues.length > 0 ? (
          <div className="fb-warnings" role="alert">
            {issues.map((issue, i) => (
              <div
                className="fb-warn-item is-blocking"
                key={`issue-${issue.code}-${issue.pairIndex}-${issue.seat ?? 'pair'}-${i}`}
              >
                <AlertTriangle size={14} aria-hidden="true" />
                <div>
                  <strong>Blocking issue</strong>
                  <p>{issue.message}</p>
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {changes.length === 0 ? (
          <p className="fb-pv-note">No changes yet. Seat creatures on the board to queue changes for this draft.</p>
        ) : (
          <ul className="fb-draft-list">
            {changes.map((change) => {
              const beforePrimary = change.fromCreatureId ? nameOf(change.fromCreatureId) : 'Empty';
              const before = change.fromFusionId ? `${beforePrimary} + ${nameOf(change.fromFusionId)}` : beforePrimary;
              const afterPrimary = change.toCreatureId ? nameOf(change.toCreatureId) : 'Empty';
              const after = change.toFusionId ? `${afterPrimary} + ${nameOf(change.toFusionId)}` : afterPrimary;
              return (
                <li className="fb-draft-change" key={`change-${change.slotIndex}`}>
                  <span className="fb-change-slot">{slotLabel(change.slotIndex)}</span>
                  {before} <ArrowRight size={11} aria-hidden="true" className="fb-change-arrow" /> {after}
                </li>
              );
            })}
          </ul>
        )}
        <p className="fb-gear-note">
          <Info size={12} aria-hidden="true" />
          <span>
            Gear stays in slots: Artifacts, Spell Gems, Nether Stones, notes, and Relic bearers stay on their
            slot numbers — only the primary creature and fusion partner change.
          </span>
        </p>
        {warnings.length > 0 ? (
          <div className="fb-draft-warnings">
            <div className="fb-draft-warnings-title">
              <AlertTriangle size={12} aria-hidden="true" /> Apply warnings ({warnings.length})
            </div>
            {warnings.map((warning, i) => {
              const tone = warning.code === 'primary-replaced'
                ? ' is-relic'
                : warning.code === 'orphan-partner' || warning.code === 'self-fusion'
                  ? ' is-blocking'
                  : warning.code === 'gem-class'
                    ? ' is-gem'
                    : '';
              return (
                <p className={`fb-draft-warn${tone}`} key={`warn-${warning.code}-${warning.slotIndex}-${i}`}>
                  {warning.message}
                </p>
              );
            })}
          </div>
        ) : changes.length > 0 ? (
          <p className="fb-pv-note fb-pv-ok">
            <Check size={13} aria-hidden="true" />
            <span>No apply warnings for this draft.</span>
          </p>
        ) : null}
      </div>
    );
  };

  const renderPreview = () => {
    const hasPrimary = !!focusedPair.primary;
    const hasPartner = !!focusedPair.partner;
    const pairChanged = diff.changes.some((c) => c.pairIndex === focusedSeat.pairIndex);
    const preview = focusedPreview;
    const previewWarnings = previewWarningCount(preview);
    return (
      <section className="fb-pv" aria-label={`Fusion preview for ${pairLabel(focusedSeat.pairIndex)}`}>
        <div className="fb-col-head">
          <div className="fb-pv-title-row">
            <span className="eyebrow">Fusion preview</span>
            {pairChanged ? <span className="mini-tag mini-gold">Changed</span> : null}
          </div>
          <h3 className="fb-col-title">{pairLabel(focusedSeat.pairIndex)} · {slotLabel(focusedSeat.pairIndex)}</h3>
        </div>
        <div className="fb-pv-scroll">
          <div className="fb-pv-parents">
            <div className="fb-pv-parent">
              <span className="eyebrow">Primary</span>
              {focusedPrimaryCreature ? (
                <div className="fb-pv-parent-row">
                  <CreatureSprite
                    name={focusedPrimaryCreature.name}
                    sprite={focusedPrimaryCreature.sprite}
                    klass={focusedPrimaryCreature.klass}
                    size="md"
                  />
                  <div className="fb-pv-parent-text">
                    <strong>{focusedPrimaryCreature.name}</strong>
                    <span>{focusedPrimaryCreature.klass || 'Unknown class'} · {focusedPrimaryCreature.family}</span>
                  </div>
                </div>
              ) : (
                <span className="fb-pv-empty">No primary chosen</span>
              )}
            </div>
            <FusionSigil
              primaryClass={focusedPrimaryCreature?.klass}
              partnerClass={focusedPartnerCreature?.klass}
              fused={hasPrimary && hasPartner && focusedPair.primary !== focusedPair.partner}
              size={32}
              animateKey={`${focusedPair.primary ?? ''}|${focusedPair.partner ?? ''}`}
              label={`${pairLabel(focusedSeat.pairIndex)} fusion preview sigil`}
            />
            <div className="fb-pv-parent fb-pv-parent-partner">
              <span className="eyebrow">Fusion partner</span>
              {focusedPartnerCreature ? (
                <div className="fb-pv-parent-row">
                  <CreatureSprite
                    name={focusedPartnerCreature.name}
                    sprite={focusedPartnerCreature.sprite}
                    klass={focusedPartnerCreature.klass}
                    size="md"
                  />
                  <div className="fb-pv-parent-text">
                    <strong>{focusedPartnerCreature.name}</strong>
                    <span>{focusedPartnerCreature.klass || 'Unknown class'} · {focusedPartnerCreature.family}</span>
                  </div>
                </div>
              ) : (
                <span className="fb-pv-empty">No partner chosen</span>
              )}
            </div>
          </div>

          {hasPrimary ? (
            <BulkSweep
              as="div"
              triggerKey={`${focusedSeat.pairIndex}|${focusedPair.primary ?? ''}|${focusedPair.partner ?? ''}`}
              className="fb-pv-sweep"
            >
              <div className="fb-pv-section">
                <div className="fb-pv-label">Effective class</div>
                <FusionClassDelta preview={preview} />
              </div>
              <div className="fb-pv-section">
                <div className="fb-pv-label">
                  Fused trait
                  {preview.fusedTrait.doesNotStack ? <span className="pill pill-red">Does not stack</span> : null}
                </div>
                <FusionTraitBlock preview={preview} />
              </div>
              <div className="fb-pv-section">
                <div className="fb-pv-label">Averaged base stats</div>
                <FusionStatsTable preview={preview} />
              </div>
              <div className="fb-pv-section">
                <div className="fb-pv-label">
                  Slot conflicts
                  {previewWarnings > 0 ? <span className="fb-pv-warncount">{previewWarnings}</span> : null}
                </div>
                <FusionPreviewWarnings preview={preview} showEmptyHint />
              </div>
              <div className="fb-pv-section">
                <div className="fb-pv-label">Copy usage</div>
                <FusionUsageList preview={preview} />
              </div>
            </BulkSweep>
          ) : (
            <div className="fb-pv-empty-block">
              <p><strong>{pairLabel(focusedSeat.pairIndex)} is empty.</strong></p>
              <p>
                Click <em>Choose primary</em> on the board (or pick a creature from the library) to preview the fused
                class, trait, and averaged base stats.
              </p>
              {hasPartner ? (
                <p className="fb-pv-empty-warn">
                  This pair has a partner without a primary — clear the pair or choose a primary before applying.
                </p>
              ) : null}
            </div>
          )}

          {renderDraftChanges()}
        </div>
        <div className="fb-pv-live" aria-live="polite" aria-atomic="true">{liveSummary}</div>
      </section>
    );
  };

  const mobileStepIndex = MOBILE_STEPS.findIndex((step) => step.id === mobileStep);
  const goBack = () => {
    if (mobileStepIndex > 0) setMobileStep(MOBILE_STEPS[mobileStepIndex - 1].id);
  };
  const goNext = () => {
    if (mobileStepIndex >= 0 && mobileStepIndex < MOBILE_STEPS.length - 1) {
      setMobileStep(MOBILE_STEPS[mobileStepIndex + 1].id);
    }
  };

  const mobileBody = (
    <>
      <div className="fb-steps" role="tablist" aria-label="Fusion Board steps">
        {MOBILE_STEPS.map((step, i) => {
          const active = mobileStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              role="tab"
              id={`fb-step-tab-${step.id}-${uid}`}
              aria-selected={active}
              aria-controls={`fb-step-panel-${uid}`}
              className={`fb-step${active ? ' is-active' : ''}`}
              onClick={() => setMobileStep(step.id)}
            >
              <span className="fb-step-num" aria-hidden="true">{i + 1}</span>
              <span>{step.label}</span>
              {step.id === 'review' && applyResult.changedCount > 0 ? (
                <span className="fb-step-badge">{applyResult.changedCount}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div
        className="fb-mobile"
        id={`fb-step-panel-${uid}`}
        role="tabpanel"
        aria-labelledby={`fb-step-tab-${mobileStep}-${uid}`}
      >
        {mobileStep === 'roster' ? (
          <div className="fb-mobile-pane fb-mobile-roster">
            <div className="fb-mobile-target">
              <label htmlFor={seatTargetId}>Seat to fill</label>
              <select
                id={seatTargetId}
                className="select select-sm"
                value={seatKey(focusedSeat)}
                onChange={(e) => {
                  const ref = parseSeatKey(e.target.value);
                  if (ref) {
                    setFocusedSeat(ref);
                    setMoveFrom(null);
                  }
                }}
              >
                {orderedSeats(pairOrder).map((ref) => (
                  <option key={seatKey(ref)} value={seatKey(ref)}>{seatLabel(ref)}</option>
                ))}
              </select>
            </div>
            {renderTray()}
            {renderNotice()}
            {renderLibrary()}
          </div>
        ) : null}
        {mobileStep === 'pair' ? (
          <div className="fb-mobile-pane fb-mobile-pair">
            {renderTray()}
            {renderNotice()}
            <p className="fb-pair-hint">
              Tap a filled seat to select it, then tap another seat to move or swap. Tap an empty seat to focus it,
              then pick a creature from the Roster step.
            </p>
            {renderPairList()}
          </div>
        ) : null}
        {mobileStep === 'review' ? (
          <div className="fb-mobile-pane fb-mobile-review">
            <div className="fb-pair-chips" role="group" aria-label="Choose a pair to review">
              {Array.from({ length: FUSION_PAIR_COUNT }, (_, i) => {
                const changed = diff.changes.some((c) => c.pairIndex === i);
                const issuePair = issues.some((issue) => issue.pairIndex === i);
                return (
                  <button
                    key={i}
                    type="button"
                    className={`chip fb-pair-chip${focusedSeat.pairIndex === i ? ' is-active' : ''}${issuePair ? ' is-blocking' : ''}`}
                    aria-pressed={focusedSeat.pairIndex === i}
                    onClick={() => {
                      setFocusedSeat({ pairIndex: i, role: 'primary' });
                      setMoveFrom(null);
                    }}
                  >
                    {pairLabel(i)}{changed ? ' ·' : ''}{issuePair ? ' !' : ''}
                  </button>
                );
              })}
            </div>
            {renderNotice()}
            {renderPreview()}
          </div>
        ) : null}
      </div>
    </>
  );

  const desktopBody = (
    <div className="fb-cols">
      {renderLibrary()}
      {renderPairsColumn()}
      {renderPreview()}
    </div>
  );

  const overwriteSlots = overwrite.primaryReplacements.length + overwrite.primaryClearances.length;
  const applyLabel = applyResult.changedCount > 0
    ? `Apply ${applyResult.changedCount} change${applyResult.changedCount === 1 ? '' : 's'}`
    : 'Apply';
  const confirmLabel = `Confirm apply (${applyResult.changedCount})`;

  const confirmPanel: ReactNode = confirming && canApply ? (
    <div className="fb-confirm" role="region" aria-label="Confirm fusion changes">
      <div className="fb-confirm-head">
        <AlertTriangle size={17} aria-hidden="true" />
        <div>
          <strong>
            Apply {applyResult.changedCount} change{applyResult.changedCount === 1 ? '' : 's'} and replace{' '}
            {overwriteSlots} existing primary creature{overwriteSlots === 1 ? '' : 's'}?
          </strong>
          <p>
            Gear stays in slots: Artifacts, Spell Gems, Nether Stones, and notes are untouched. Existing Relic bearers
            stay on their slot numbers and follow the new creature or lose their bearer.
          </p>
        </div>
        <button
          type="button"
          className="icon-btn fb-confirm-x"
          onClick={cancelConfirm}
          aria-label="Back to editing"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <ul className="fb-confirm-list" aria-label="Primary seats being replaced">
        {overwrite.primaryReplacements.map((change) => (
          <li key={`replace-${change.slotIndex}`}>
            <span className="fb-confirm-slot">{slotLabel(change.slotIndex)}</span>{' '}
            {nameOf(change.fromCreatureId)} <ArrowRight size={11} aria-hidden="true" /> {nameOf(change.toCreatureId)}
            {change.relicNames.length > 0 ? (
              <span className="fb-confirm-relic">
                {' '}· Relic {change.relicNames.join(', ')} stays bound to {slotLabel(change.slotIndex)} (new bearer:{' '}
                {nameOf(change.toCreatureId)})
              </span>
            ) : (
              <span className="fb-confirm-relic is-muted"> · No Relic bound to {slotLabel(change.slotIndex)}</span>
            )}
          </li>
        ))}
        {overwrite.primaryClearances.map((change) => (
          <li key={`clear-${change.slotIndex}`}>
            <span className="fb-confirm-slot">{slotLabel(change.slotIndex)}</span>{' '}
            {nameOf(change.fromCreatureId)} <ArrowRight size={11} aria-hidden="true" /> Empty (removed)
            {change.relicNames.length > 0 ? (
              <span className="fb-confirm-relic">
                {' '}· Relic {change.relicNames.join(', ')} stays bound to {slotLabel(change.slotIndex)} with no creature bearer
              </span>
            ) : (
              <span className="fb-confirm-relic is-muted"> · No Relic bound to {slotLabel(change.slotIndex)}</span>
            )}
          </li>
        ))}
      </ul>
      {applyResult.warnings.length > 0 ? (
        <div className="fb-confirm-warnings" aria-label="Apply warnings">
          <strong>
            <AlertTriangle size={12} aria-hidden="true" /> {applyResult.warnings.length} warning
            {applyResult.warnings.length === 1 ? '' : 's'} will be reported
          </strong>
          <ul>
            {applyResult.warnings.map((warning, i) => (
              <li key={`cw-${warning.code}-${warning.slotIndex}-${i}`}>{warning.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="fb-confirm-actions">
        <button type="button" className="btn btn-sm" onClick={cancelConfirm}>Back</button>
        <button ref={confirmBtnRef} type="button" className="btn btn-sm btn-primary" onClick={handleApplyClick}>
          <Check size={14} aria-hidden="true" /> Apply {applyResult.changedCount} change
          {applyResult.changedCount === 1 ? '' : 's'} — gear stays in slots
        </button>
      </div>
    </div>
  ) : null;

  const footer = isMobile ? (
    <div className="fb-foot fb-foot-mobile">
      <div className="fb-foot-row">
        <div className="fb-foot-left">
          <button
            type="button"
            className="icon-btn"
            onClick={undo}
            disabled={past.length === 0}
            aria-label="Undo last board change"
            title="Undo"
          >
            <Undo2 size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={redo}
            disabled={future.length === 0}
            aria-label="Redo board change"
            title="Redo"
          >
            <Redo2 size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={resetDraft}
            disabled={draftIsInitial}
            aria-label="Reset draft to the current party"
            title="Reset draft"
          >
            <RotateCcw size={15} aria-hidden="true" />
          </button>
        </div>
        <span className={`fb-foot-summary${applyResult.warnings.length > 0 ? ' is-warn' : ''}`}>
          {draftSummary}
        </span>
      </div>
      <div className="fb-foot-row fb-foot-nav">
        <button
          type="button"
          className="btn btn-sm"
          onClick={goBack}
          disabled={mobileStepIndex <= 0}
          aria-label="Previous step"
        >
          <ChevronLeft size={14} aria-hidden="true" /> Back
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={goNext}
          disabled={mobileStepIndex >= MOBILE_STEPS.length - 1}
          aria-label="Next step"
        >
          Next <ChevronRight size={14} aria-hidden="true" />
        </button>
        <span className="fb-foot-spacer" />
        <button type="button" className="btn btn-sm btn-ghost fb-cancel-btn" onClick={onClose}>Cancel</button>
        <button
          ref={applyBtnRef}
          type="button"
          className={`btn btn-sm btn-primary fb-apply-btn${confirming ? ' is-confirming' : ''}`}
          onClick={handleApplyClick}
          disabled={!canApply}
          title={applyDisabledReason}
          aria-label={confirming ? confirmLabel : applyLabel}
        >
          {confirming ? <><Check size={14} aria-hidden="true" /> {confirmLabel}</> : applyLabel}
        </button>
      </div>
    </div>
  ) : (
    <div className="fb-foot">
      <div className="fb-foot-left">
        <button
          type="button"
          className="icon-btn"
          onClick={undo}
          disabled={past.length === 0}
          aria-label="Undo last board change"
          title="Undo"
        >
          <Undo2 size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={redo}
          disabled={future.length === 0}
          aria-label="Redo board change"
          title="Redo"
        >
          <Redo2 size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-sm fb-reset-btn"
          onClick={resetDraft}
          disabled={draftIsInitial}
          title="Reset draft to the current party"
        >
          <RotateCcw size={13} aria-hidden="true" /> Reset
        </button>
      </div>
      <div className={`fb-foot-summary${applyResult.warnings.length > 0 ? ' is-warn' : ''}`}>{draftSummary}</div>
      <div className="fb-foot-right">
        <button type="button" className="btn btn-sm" onClick={onClose}>Cancel</button>
        <button
          ref={applyBtnRef}
          type="button"
          className={`btn btn-sm btn-primary fb-apply-btn${confirming ? ' is-confirming' : ''}`}
          onClick={handleApplyClick}
          disabled={!canApply}
          title={applyDisabledReason}
          aria-label={confirming ? confirmLabel : applyLabel}
        >
          {confirming ? <><Check size={14} aria-hidden="true" /> {confirmLabel}</> : applyLabel}
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title="Fusion Board"
      subtitle="Arrange six slot-anchored pairs. Nothing changes on the build until you apply — gear, Relics, and notes stay on their slots."
      size="xl"
      className="fb-modal"
      bodyClassName="fb-body"
      footer={footer}
    >
      <div className="fb-shell">
        {isMobile ? mobileBody : desktopBody}
        {confirmPanel}
      </div>
    </Modal>
  );
}
