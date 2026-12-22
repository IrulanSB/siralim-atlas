import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  CheckCircle2, ClipboardPaste, Copy, RotateCcw, Sparkles, Trash2,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, ValidationIssue } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import { SectionHead } from '../../components/obsidian';
import { ArtifactEditor } from './ArtifactEditor';
import { GemEditor } from './GemEditor';
import type { MaxPulse, OpenPicker, OpenSources, PatchSlot } from './types';

// ---------------------------------------------------------------------------
// Slot tools (copy/paste/swap/move/clear…) — shared by the More expander and shortcuts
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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function SlotOps({ slotIndex, slotCount, tools }: { slotIndex: number; slotCount: number; tools: SlotTools }) {
  const [pendingOp, setPendingOp] = useState<TargetOp | null>(null);
  const otherSlots = Array.from({ length: slotCount }, (_, i) => i).filter((i) => i !== slotIndex);
  const runTarget = (op: TargetOp, target: number) => {
    if (op === 'duplicate') tools.duplicateSlot(slotIndex, target);
    else if (op === 'move') tools.moveSlot(slotIndex, target);
    else if (op === 'swap') tools.swapSlots(slotIndex, target);
    else if (op === 'copyGear') tools.copyGearToSlot(slotIndex, target);
    else if (op === 'swapGear') tools.swapGear(slotIndex, target);
    setPendingOp(null);
  };
  return (
    <div className="wb-more-ops" role="toolbar" aria-label={`Slot ${pad2(slotIndex + 1)} actions`}>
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
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => tools.copySlot(slotIndex)} title="Copy the whole slot">
        <Copy size={12} aria-hidden="true" /> Copy slot
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => tools.pasteSlot(slotIndex)} disabled={!tools.clipboard.slot} title="Paste a copied slot">
        <ClipboardPaste size={12} aria-hidden="true" /> Paste slot
      </button>
      <select
        className="select select-sm wb-more-select"
        value=""
        aria-label={`More slot operations for Slot ${pad2(slotIndex + 1)}`}
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'applyArtifact') tools.applyArtifactToEmpty(slotIndex);
          else if (v === 'resetGems') tools.resetGems(slotIndex);
          else if (v === 'clearGear') tools.clearGear(slotIndex);
          else if (v === 'clearSlot') tools.clearSlot(slotIndex);
          else if (v) setPendingOp(v as TargetOp);
        }}
      >
        <option value="">Slot operations…</option>
        <option value="duplicate">Duplicate slot to…</option>
        <option value="move">Move slot to…</option>
        <option value="swap">Swap with slot…</option>
        <option value="copyGear">Copy gear to slot…</option>
        <option value="swapGear">Swap gear with slot…</option>
        <option value="applyArtifact">Apply artifact to empty slots</option>
        <option value="resetGems">Reset gems</option>
        <option value="clearGear">Clear gear</option>
        <option value="clearSlot">Clear whole slot</option>
      </select>
      {pendingOp ? (
        <span className="wb-more-targets" role="group" aria-label={TARGET_LABEL[pendingOp]}>
          <span className="wb-more-targets-label">{TARGET_LABEL[pendingOp]}:</span>
          {otherSlots.map((i) => (
            <button key={i} type="button" className="chip dp-chip-sm" onClick={() => runTarget(pendingOp, i)} title={`${TARGET_LABEL[pendingOp]} Slot ${pad2(i + 1)}`}>
              {pad2(i + 1)}
            </button>
          ))}
          <button type="button" className="link-btn" onClick={() => setPendingOp(null)}>Cancel</button>
        </span>
      ) : null}
    </div>
  );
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
      <SectionHead title={title} meta={meta} actions={actions} as="h3" />
      <div className="wb-sec-body">{children}</div>
    </section>
  );
}

/** Inline "More" expander content for one roster row: Artifact, Nether, Spell Gems and Notes. */
export function SlotMore({
  slot, slotIndex, slotCount, build, data, index, issues, patchSlot, openPicker, openSources, onOpenChecks, tools, onRunMax, maxPulse,
}: SlotMoreProps) {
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

  return (
    <div className="wb-more-inner">
      <div className="wb-more-bar">
        <span className="wb-more-kicker">Slot {number} · Artifact, Nether, Spell Gems &amp; Notes</span>
        <SlotOps slotIndex={slotIndex} slotCount={slotCount} tools={tools} />
      </div>
      <div className="wb-more-grid">
        <div className="wb-more-col is-artifact">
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
          />
        </div>
        <div className="wb-more-col is-gems">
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
          <MoreCard
            title="Notes"
            anchor="notes"
            meta={<span className="wb-sec-meta">{slot.notes.trim() ? `${slot.notes.trim().length} chars` : 'Empty'}</span>}
            actions={slot.notes ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => padPatch((s) => ({ ...s, notes: '' }))} title="Clear slot notes">
                <Trash2 size={12} aria-hidden="true" /> Clear
              </button>
            ) : undefined}
          >
            <label className="sr-only" htmlFor={notesId}>Slot notes for slot {number}</label>
            <textarea
              id={notesId}
              className="wb-notes input"
              rows={3}
              value={slot.notes}
              placeholder="Notes for this slot — why an off-class gem is intentional, Relic reminders…"
              onChange={(e) => padPatch((s) => ({ ...s, notes: e.target.value }))}
              spellCheck={false}
            />
          </MoreCard>
        </div>
      </div>
      <div className="wb-more-foot">
        <span><Sparkles size={12} aria-hidden="true" /> Open at tier: {slot.artifact.typeId ? 'artifact slots active' : 'choose an Artifact type in the Artifact block'}</span>
        <span><RotateCcw size={12} aria-hidden="true" /> Changes save automatically · Undo with Ctrl+Z</span>
        <span><CheckCircle2 size={12} aria-hidden="true" /> {build.party.filter((s) => !!s.creatureId).length} of {build.party.length} slots filled</span>
      </div>
    </div>
  );
}
