import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Compass, Undo2 } from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { useAppData } from '../../lib/data';
import { useBuild, useBuildSaveStatus, useBuilds } from '../../lib/store';
import { EmptyDiorama } from '../../components/obsidian';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { FusionBoard } from './FusionBoard';
import {
  applyClearPartner, applyPartnerAssignment, applyPartnerSwap, countFusionPairs, parseSlotParam, slotLabel,
  slotParamValue,
} from './fusionBoardHelpers';
import './fusionBoard.css';

/**
 * Full-screen Fusion Board route (/build/:id/fusion). Reads `?slot=N` (1-based, clamped 1..6)
 * to focus a slot initially and mirrors focus changes back into the query string (replace).
 */
export function FusionPage() {
  const { id } = useParams<{ id: string }>();
  const build = useBuild(id);
  const { data, index } = useAppData();
  if (!build) {
    return (
      <div className="fz-page fz-notfound">
        <EmptyDiorama
          title="Build not found"
          line="This build may have been deleted, or the link points to a build that is not stored on this device."
          icon={<Compass size={22} aria-hidden="true" />}
          slots={0}
          actions={<Link to="/" className="btn btn-primary">Back to builds</Link>}
        />
      </div>
    );
  }
  return <FusionBoardPage build={build} data={data} index={index} />;
}

interface ToastState {
  id: number;
  text: string;
  undo?: boolean;
}

function FusionBoardPage({ build, data, index }: { build: Build; data: AppData; index: DataIndexes }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { updateBuild, undoBuild, canUndo } = useBuilds();
  const saveStatus = useBuildSaveStatus(build.id);
  const slotParam = searchParams.get('slot');
  const [focusedSlot, setFocusedSlot] = useState(() => parseSlotParam(slotParam));
  const [toast, setToast] = useState<ToastState | null>(null);
  const [savePulse, setSavePulse] = useState(0);
  const toastSeq = useRef(0);
  const opSeq = useRef(0);
  const prevSaveRef = useRef(saveStatus.state);

  // Keep focus in sync when ?slot changes externally (back/forward or Edit-tab links).
  useEffect(() => {
    const next = parseSlotParam(slotParam);
    setFocusedSlot((prev) => (prev === next ? prev : next));
  }, [slotParam]);

  const focusSlot = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(5, Number.isFinite(next) ? Math.trunc(next) : 0));
    setFocusedSlot(clamped);
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      params.set('slot', slotParamValue(clamped));
      return params;
    }, { replace: true });
  }, [setSearchParams]);

  const showToast = useCallback((text: string, opts?: { undo?: boolean }) => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, text, undo: !!opts?.undo });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.undo ? 5200 : 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (prevSaveRef.current === 'saving' && saveStatus.state === 'saved') {
      setSavePulse((n) => n + 1);
    }
    prevSaveRef.current = saveStatus.state;
  }, [saveStatus.state]);

  const undoAvailable = canUndo(build.id);

  const handleUndo = useCallback(() => {
    if (!canUndo(build.id)) return;
    undoBuild(build.id);
    showToast('Undid last change');
  }, [build.id, canUndo, undoBuild, showToast]);

  const handleAssign = useCallback((slotIndex: number, creatureId: string) => {
    const check = applyPartnerAssignment(build, slotIndex, creatureId);
    if (check.error) {
      showToast(check.error);
      return;
    }
    if (!check.changed) return;
    const name = index.creatureById.get(creatureId)?.name ?? creatureId;
    opSeq.current += 1;
    // Unique key per click: every assignment is its own history step (no coalescing).
    updateBuild(build.id, (b) => {
      const next = applyPartnerAssignment(b, slotIndex, creatureId);
      return next.changed ? next.build : b;
    }, { coalesceKey: `fz-assign-${opSeq.current}` });
    showToast(`${slotLabel(slotIndex)} fused with ${name}`, { undo: true });
  }, [build, index, showToast, updateBuild]);

  const handleClear = useCallback((slotIndex: number) => {
    if (!build.party[slotIndex]?.fusionId) return;
    opSeq.current += 1;
    updateBuild(build.id, (b) => {
      const next = applyClearPartner(b, slotIndex);
      return next.changed ? next.build : b;
    }, { coalesceKey: `fz-clear-${opSeq.current}` });
    showToast(`${slotLabel(slotIndex)} fusion cleared`, { undo: true });
  }, [build, showToast, updateBuild]);

  const handleSwap = useCallback((fromSlot: number, toSlot: number) => {
    const check = applyPartnerSwap(build, fromSlot, toSlot);
    if (check.error) {
      showToast(check.error);
      return;
    }
    if (!check.changed) return;
    opSeq.current += 1;
    updateBuild(build.id, (b) => {
      const next = applyPartnerSwap(b, fromSlot, toSlot);
      return next.changed ? next.build : b;
    }, { coalesceKey: `fz-swap-${opSeq.current}` });
    focusSlot(toSlot);
    showToast(`Swapped partners between ${slotLabel(fromSlot)} and ${slotLabel(toSlot)}`, { undo: true });
  }, [build, focusSlot, showToast, updateBuild]);

  const pairs = useMemo(() => countFusionPairs(build), [build]);
  const pairWord = pairs === 1 ? 'pair' : 'pairs';
  const statusLabel = saveStatus.state === 'saving'
    ? `${pairs} ${pairWord} · saving…`
    : saveStatus.state === 'error'
      ? `${pairs} ${pairWord} · storage error`
      : `${pairs} ${pairWord} · saved automatically`;

  return (
    <div className="fusion-page">
      <BuildWorkspaceNav build={build} />
      <div className="fz-page">
        <div className="fz-head">
          <h1 className="fz-title">Fusion Board</h1>
          <span
            className={`fz-save-status${saveStatus.state === 'saving' ? ' is-saving' : ''}${savePulse > 0 ? ' is-pulsing' : ''}`}
            role="status"
            aria-live="polite"
          >
            <span className="fz-status-dot" aria-hidden="true" />
            <span className="fz-status-text" key={`status-${savePulse}`}>{statusLabel}</span>
          </span>
          <span className="fz-head-spacer" />
          <button
            type="button"
            className="fz-undo-btn"
            onClick={handleUndo}
            disabled={!undoAvailable}
            aria-label={undoAvailable ? 'Undo last change' : 'Undo last change (nothing to undo)'}
            title={undoAvailable ? 'Undo last change' : 'Nothing to undo'}
          >
            <Undo2 size={14} aria-hidden="true" />
            <span>Undo</span>
          </button>
        </div>
        <FusionBoard
          build={build}
          data={data}
          index={index}
          focusedSlot={focusedSlot}
          saveState={saveStatus.state}
          savePulse={savePulse}
          undoAvailable={undoAvailable}
          onFocusSlot={focusSlot}
          onAssignPartner={handleAssign}
          onClearPartner={handleClear}
          onSwapPartners={handleSwap}
          onUndo={handleUndo}
          onToast={showToast}
        />
      </div>
      {toast ? (
        <div className="fz-toast" role="status" aria-live="polite" aria-atomic="true" key={toast.id}>
          <span className="fz-toast-glyph" aria-hidden="true">
            <svg viewBox="0 0 14 14" fill="none" focusable="false">
              <path d="M7 1.2 8.7 5.3 12.8 7 8.7 8.7 7 12.8 5.3 8.7 1.2 7 5.3 5.3Z" fill="currentColor" />
            </svg>
          </span>
          <span className="fz-toast-text">{toast.text}</span>
          {toast.undo ? (
            <>
              <span className="fz-toast-sep" aria-hidden="true">·</span>
              <button type="button" className="fz-toast-undo" onClick={handleUndo}>Undo</button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
