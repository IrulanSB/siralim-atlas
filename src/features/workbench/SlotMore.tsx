import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  CheckCircle2, ChevronDown, ClipboardPaste, Copy, MoreHorizontal, Trash2, X,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, ValidationIssue } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import { Modal } from '../../components/ui';
import { ArtifactEditor } from './ArtifactEditor';
import { GemEditor } from './GemEditor';
import { NetherEditor } from './NetherEditor';
import type { GearTab, MaxPulse, OpenPicker, OpenSources, PatchSlot } from './types';

// ---------------------------------------------------------------------------
// Slot tools (copy/paste/swap/move/clear…) — shared by the gear panel and shortcuts
// ---------------------------------------------------------------------------

export interface SlotTools {
  clipboard: { slot: boolean; gear: boolean };
  clipboardLabel: string | null;
  prevSlot: () => void;
  nextSlot: () => void;
  copySlot: (slotIndex: number) => void;
  pasteSlot: (slotIndex: number) => void;
  duplicateSlot: (from: number, to: number) => void;
  moveSlot: (from: number, to: number) => void;
  swapSlots: (a: number, b: number) => void;
  clearSlot: (slotIndex: number) => void;
  copyGear: (slotIndex: number) => void;
  pasteGear: (slotIndex: number) => void;
  copyGearToSlot: (from: number, to: number) => void;
  swapGear: (a: number, b: number) => void;
  clearGear: (slotIndex: number) => void;
  applyArtifactToEmpty: (slotIndex: number) => void;
  resetGems: (slotIndex: number) => void;
  duplicateGem: (slotIndex: number, gemIndex: number) => void;
  resetGem: (slotIndex: number, gemIndex: number) => void;
  jumpField: (field: string) => void;
}

type TargetOp = 'duplicate' | 'move' | 'swap' | 'copyGear' | 'swapGear';

const TARGET_LABEL: Record<TargetOp, string> = {
  duplicate: 'Duplicate to',
  move: 'Move to',
  swap: 'Swap with',
  copyGear: 'Copy gear to',
  swapGear: 'Swap gear with',
};

type ConfirmOp = 'resetGems' | 'clearGear' | 'clearSlot';

const CONFIRM_COPY: Record<ConfirmOp, { title: string; message: string; confirm: string }> = {
  resetGems: {
    title: 'Reset Spell Gems?',
    message: 'Every Spell Gem in this slot returns to empty (spell, tier and properties cleared).',
    confirm: 'Reset gems',
  },
  clearGear: {
    title: 'Clear gear?',
    message: 'Clears the Artifact, Artifact trait, Nether blueprint and Spell Gems in this slot. Creature and notes stay.',
    confirm: 'Clear gear',
  },
  clearSlot: {
    title: 'Clear whole slot?',
    message: 'Clears the creature, fusion partner, gear and notes in this slot. Bound Relics become unattuned.',
    confirm: 'Clear slot',
  },
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function slotOpsSummary(tab: GearTab, slot: PartySlot, index: DataIndexes): string | null {
  if (tab === 'artifact') {
    const art = slot.artifact;
    const type = art.typeId ? index.artifactTypeById.get(art.typeId)?.name ?? 'Artifact' : 'No artifact';
    return `${type} · T${art.tier}${art.extraUpgrade ? '+' : ''}`;
  }
  if (tab === 'nether') {
    return slot.nether.enabled ? `On · rarity ${slot.nether.rarity}` : 'Off';
  }
  if (tab === 'gems') {
    const filled = slot.gems.filter((g) => !!g.spellId).length;
    return `${filled}/${slot.gems.length} socketed`;
  }
  return slot.notes.trim() ? `${slot.notes.trim().length} chars` : 'Empty';
}

export interface SlotMoreProps {
  slot: PartySlot;
  slotIndex: number;
  slotCount: number;
  build: Build;
  data: AppData;
  index: DataIndexes;
  issues: ValidationIssue[];
  patchSlot: PatchSlot;
  openPicker: OpenPicker;
  openSources: OpenSources;
  onOpenChecks: () => void;
  tools: SlotTools;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  maxPulse?: MaxPulse | null;
  activeTab?: GearTab;
  onTabChange?: (tab: GearTab) => void;
  onCloseMore?: () => void;
}

const GEAR_TABS: { id: GearTab; label: string }[] = [
  { id: 'artifact', label: 'Artifact' },
  { id: 'nether', label: 'Nether' },
  { id: 'gems', label: 'Spell Gems' },
  { id: 'notes', label: 'Notes' },
];

function SlotMenu({
  slotIndex, slotCount, tools, onClose,
}: {
  slotIndex: number;
  slotCount: number;
  tools: SlotTools;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pendingOp, setPendingOp] = useState<TargetOp | null>(null);
  const [confirmOp, setConfirmOp] = useState<ConfirmOp | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const otherSlots = Array.from({ length: slotCount }, (_, i) => i).filter((i) => i !== slotIndex);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(ev.target as Node)) {
        setOpen(false);
        setPendingOp(null);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setOpen(false);
        setPendingOp(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const chooseTarget = (op: TargetOp, target: number) => {
    if (op === 'duplicate') tools.duplicateSlot(slotIndex, target);
    else if (op === 'move') tools.moveSlot(slotIndex, target);
    else if (op === 'swap') tools.swapSlots(slotIndex, target);
    else if (op === 'copyGear') tools.copyGearToSlot(slotIndex, target);
    else if (op === 'swapGear') tools.swapGear(slotIndex, target);
    setPendingOp(null);
    setOpen(false);
  };

  const requestConfirm = (op: ConfirmOp) => {
    setOpen(false);
    setPendingOp(null);
    setConfirmOp(op);
  };

  const runConfirm = () => {
    if (!confirmOp) return;
    if (confirmOp === 'resetGems') tools.resetGems(slotIndex);
    else if (confirmOp === 'clearGear') tools.clearGear(slotIndex);
    else if (confirmOp === 'clearSlot') tools.clearSlot(slotIndex);
    setConfirmOp(null);
    onClose();
  };

  const copy = confirmOp ? CONFIRM_COPY[confirmOp] : null;

  return (
    <div className="wb-slot-menu-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`btn btn-secondary btn-sm wb-slot-menu-btn${open ? ' is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => { setOpen((v) => !v); setPendingOp(null); }}
        title={`Slot ${pad2(slotIndex + 1)} menu — slot operations`}
      >
        <MoreHorizontal size={13} aria-hidden="true" /> Slot
      </button>
      {open ? (
        <div className="wb-slot-menu" role="menu" aria-label={`Slot ${pad2(slotIndex + 1)} operations`}>
          <button type="button" role="menuitem" className="wb-slot-menu-item" onClick={() => { tools.copySlot(slotIndex); setOpen(false); }}>
            <Copy size={12} aria-hidden="true" /> Copy slot
          </button>
          <button type="button" role="menuitem" className="wb-slot-menu-item" disabled={!tools.clipboard.slot} onClick={() => { tools.pasteSlot(slotIndex); setOpen(false); }}>
            <ClipboardPaste size={12} aria-hidden="true" /> Paste slot
          </button>
          <div className="wb-slot-menu-sep" role="separator" />
          {(['duplicate', 'move', 'swap', 'copyGear', 'swapGear'] as TargetOp[]).map((op) => (
            <button
              key={op}
              type="button"
              role="menuitem"
              className={`wb-slot-menu-item${pendingOp === op ? ' is-active' : ''}`}
              onClick={() => setPendingOp((prev) => (prev === op ? null : op))}
            >
              {TARGET_LABEL[op]}…
            </button>
          ))}
          {pendingOp ? (
            <div className="wb-slot-menu-targets" role="group" aria-label={TARGET_LABEL[pendingOp]}>
              <span className="wb-slot-menu-targets-label">{TARGET_LABEL[pendingOp]}:</span>
              {otherSlots.map((i) => (
                <button key={i} type="button" className="chip dp-chip-sm" onClick={() => chooseTarget(pendingOp, i)} title={`${TARGET_LABEL[pendingOp]} Slot ${pad2(i + 1)}`}>
                  {pad2(i + 1)}
                </button>
              ))}
            </div>
          ) : null}
          <div className="wb-slot-menu-sep" role="separator" />
          <button type="button" role="menuitem" className="wb-slot-menu-item" onClick={() => { tools.applyArtifactToEmpty(slotIndex); setOpen(false); }}>
            Apply artifact to empty slots
          </button>
          <button type="button" role="menuitem" className="wb-slot-menu-item is-danger" onClick={() => requestConfirm('resetGems')}>
            Reset Spell Gems…
          </button>
          <button type="button" role="menuitem" className="wb-slot-menu-item is-danger" onClick={() => requestConfirm('clearGear')}>
            Clear gear…
          </button>
          <button type="button" role="menuitem" className="wb-slot-menu-item is-danger" onClick={() => requestConfirm('clearSlot')}>
            <Trash2 size={12} aria-hidden="true" /> Clear whole slot…
          </button>
        </div>
      ) : null}
      <Modal
        open={!!confirmOp}
        onClose={() => setConfirmOp(null)}
        title={copy?.title ?? 'Confirm slot operation'}
        size="sm"
        footer={(
          <div className="wb-confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmOp(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={runConfirm}>
              {copy?.confirm ?? 'Confirm'}
            </button>
          </div>
        )}
      >
        <div className="wb-confirm-body">
          <p className="wb-confirm-summary">{copy?.message}</p>
          <p className="wb-confirm-note">Undo restores this change immediately after it is applied.</p>
        </div>
      </Modal>
    </div>
  );
}

function MoreCard({
  title, meta, actions, anchor, children,
}: {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
  anchor?: string;
  children: ReactNode;
}) {
  return (
    <section className="wb-card wb-sec wb-more-card" data-wb-anchor={anchor}>
      <div className="wb-more-card-head">
        <h3>{title}</h3>
        {meta ? <span className="wb-sec-meta">{meta}</span> : null}
        {actions}
      </div>
      <div className="wb-sec-body">{children}</div>
    </section>
  );
}

/** Inline gear panel for one roster row: fixed-height tabbed Artifact | Nether | Spell Gems | Notes. */
export function SlotMore({
  slot, slotIndex, slotCount, build, data, index, issues, patchSlot, openPicker, openSources, onOpenChecks, tools,
  onRunMax, maxPulse, activeTab, onTabChange, onCloseMore,
}: SlotMoreProps) {
  const [localTab, setLocalTab] = useState<GearTab>(activeTab ?? 'artifact');
  const tab: GearTab = activeTab ?? localTab;
  const setTab = (next: GearTab) => {
    setLocalTab(next);
    onTabChange?.(next);
  };
  const padPatch = (updater: (s: PartySlot) => PartySlot) => patchSlot(slotIndex, updater);
  const artIssues = issues.filter((i) => ['artifact', 'artifactTrait', 'nether'].includes(i.field ?? ''));
  const gemIssues = issues.filter((i) => i.field === 'gems');
  const number = pad2(slotIndex + 1);
  const notesId = `wb-slot-notes-${slot.id}`;
  const artifactPulseKey = maxPulse
    && (maxPulse.actionId === 'max-artifact-tiers' || maxPulse.actionId === 'max-artifact-complete')
    && (maxPulse.slotIndex == null || maxPulse.slotIndex === slotIndex)
    ? `${maxPulse.actionId}:${maxPulse.seq}`
    : null;
  const gemPulseKey = maxPulse
    && maxPulse.actionId === 'max-gem-tiers'
    && (maxPulse.slotIndex == null || maxPulse.slotIndex === slotIndex)
    ? `${maxPulse.actionId}:${maxPulse.seq}`
    : null;

  const tabLabel = (id: GearTab, base: string) => {
    const summary = slotOpsSummary(id, slot, index);
    return (
      <>
        <span>{base}</span>
        {id === 'nether' ? <span className={`wb-gear-dot${slot.nether.enabled ? ' is-on' : ''}`} aria-hidden="true" /> : null}
        {summary ? <span className="wb-gear-tab-sum">{summary}</span> : null}
      </>
    );
  };

  return (
    <div className="wb-more-inner wb-gear-panel">
      <div className="wb-gear-bar">
        <div className="wb-gear-tabs" role="tablist" aria-label={`Slot ${number} gear`}>
          {GEAR_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`wb-gear-tab is-${t.id}${tab === t.id ? ' is-active' : ''}`}
              data-gear-tab={t.id}
              onClick={() => setTab(t.id)}
            >
              {tabLabel(t.id, t.label)}
            </button>
          ))}
        </div>
        <div className="wb-gear-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => tools.copyGear(slotIndex)} title="Copy Artifact, Artifact trait, Nether blueprint and Spell Gems (Alt+C)">
            <Copy size={12} aria-hidden="true" /> Copy gear
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => tools.pasteGear(slotIndex)}
            disabled={!tools.clipboard.gear}
            title={tools.clipboard.gear ? `Paste ${tools.clipboardLabel ?? 'copied gear'} (Alt+V)` : 'Copy gear from a slot first (Alt+C)'}
          >
            <ClipboardPaste size={12} aria-hidden="true" /> Paste gear
          </button>
          <SlotMenu slotIndex={slotIndex} slotCount={slotCount} tools={tools} onClose={() => onCloseMore?.()} />
          {onCloseMore ? (
            <button type="button" className="icon-btn wb-gear-close" onClick={onCloseMore} aria-label={`Close gear panel for Slot ${number}`} title="Close">
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="wb-gear-body" role="tabpanel" data-gear-panel={tab}>
        {tab === 'artifact' ? (
          <div className="wb-gear-pane is-artifact" data-wb-anchor="artifact">
            <ArtifactEditor
              slot={slot}
              slotIndex={slotIndex}
              data={data}
              index={index}
              patch={padPatch}
              openPicker={openPicker}
              openSources={openSources}
              issues={artIssues}
              onOpenChecks={onOpenChecks}
              onRequestMax={onRunMax}
              maxPulse={artifactPulseKey || maxPulse ? maxPulse : null}
              onOpenNetherTab={() => setTab('nether')}
            />
          </div>
        ) : null}

        {tab === 'nether' ? (
          <div className="wb-gear-pane is-nether" data-wb-anchor="nether">
            <div className="wb-gear-pane-head">
              <h3>Nether Stone</h3>
              <span className="wb-sec-meta">
                {slot.nether.enabled
                  ? `On · ${slot.nether.traitIds.filter(Boolean).length} trait${slot.nether.traitIds.filter(Boolean).length === 1 ? '' : 's'} · ${slot.nether.spellIds.filter(Boolean).length} spell${slot.nether.spellIds.filter(Boolean).length === 1 ? '' : 's'}`
                  : 'Off'}
              </span>
            </div>
            <NetherEditor
              slot={slot}
              slotIndex={slotIndex}
              data={data}
              index={index}
              patch={padPatch}
              openPicker={openPicker}
              openSources={openSources}
              onRequestMax={onRunMax}
            />
          </div>
        ) : null}

        {tab === 'gems' ? (
          <div className="wb-gear-pane is-gems" data-wb-anchor="gems">
            <GemEditor
              slot={slot}
              slotIndex={slotIndex}
              data={data}
              index={index}
              patch={padPatch}
              openPicker={openPicker}
              openSources={openSources}
              issues={gemIssues}
              onOpenChecks={onOpenChecks}
              onDuplicateGem={(gi) => tools.duplicateGem(slotIndex, gi)}
              onResetGem={(gi) => tools.resetGem(slotIndex, gi)}
              onResetGems={() => tools.resetGems(slotIndex)}
              onMaxGems={onRunMax ? () => onRunMax('max-gem-tiers', slotIndex) : undefined}
              maxPulseKey={gemPulseKey}
            />
          </div>
        ) : null}

        {tab === 'notes' ? (
          <div className="wb-gear-pane is-notes" data-wb-anchor="notes">
            <MoreCard
              title="Slot notes"
              anchor="notes"
              meta={slot.notes.trim() ? `${slot.notes.trim().length} chars` : 'Empty'}
              actions={slot.notes ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => padPatch((s) => ({ ...s, notes: '' }))} title="Clear slot notes">
                  Clear
                </button>
              ) : undefined}
            >
              <label className="sr-only" htmlFor={notesId}>Slot notes for slot {number}</label>
              <textarea
                id={notesId}
                className="wb-notes input"
                rows={6}
                value={slot.notes}
                placeholder="Why an off-class gem is intentional, Relic reminders…"
                onChange={(e) => padPatch((s) => ({ ...s, notes: e.target.value }))}
                spellCheck={false}
              />
              <p className="wb-gear-note-hint"><CheckCircle2 size={12} aria-hidden="true" /> Slot notes print in the Playbook. Build strategy lives in Team → Notes.</p>
            </MoreCard>
          </div>
        ) : null}
      </div>
    </div>
  );
}
