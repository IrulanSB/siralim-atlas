import { memo } from 'react';
import {
  AlertTriangle, Check, ChevronDown, Copy, Pencil, Plus, Sparkles, Trash2,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, ValidationIssue } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import { relicCostTotal } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import {
  cardNoteKey, getItemNote, guildNoteKey, relicNoteKey, slotNoteKey,
} from '../../lib/itemNotes';
import { GameIcon } from '../../components/GameIcon';
import { InfoTip } from '../../components/InfoTip';
import { NoteField } from '../../components/NoteField';
import { Stepper } from '../../components/ui';
import { SetupWorkspace } from './SetupWorkspace';
import type { SetupDraft } from './setupHelpers';
import { ArtifactEditor } from './ArtifactEditor';
import { GemEditor } from './GemEditor';
import { NetherstoneBuilder } from './NetherstoneBuilder';
import { MacrosDetail } from './MacroBuilder';
import type { SlotTools } from './SlotMore';
import { GlossaryText } from './glossary';
import { canAttuneRelicToSlot, relicBearerLabel, relicBearerOccupants } from './pickerConfig';
import { sameBuildForWorkbench } from '../../lib/buildFingerprint';
import type { BoxFocus, BoxKind, MaxPulse, OpenPicker, PatchSlot } from './types';
import {
  menuItem, menuSeparator, menuSubmenu, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isNativeContextTarget(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, textarea, select, label, a, button, [contenteditable="true"]');
}

function isEditableContextTarget(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable="true"]');
}

export interface RelicBearerSlotOption {
  index: number;
  label: string;
  disabled: boolean;
  current: boolean;
}

export interface RelicRowMenuInput {
  hasRelicChoice: boolean;
  hasRelicName: boolean;
  canAttuneActive: boolean;
  hasBearer: boolean;
  bearerOptions: RelicBearerSlotOption[];
  onChange: () => void;
  onAttuneActive: () => void;
  onSetBearer: (slotIndex: number) => void;
  onClearBearer: () => void;
  onCopyName: () => void;
  onRemove: () => void;
}

export function relicRowMenuItems(input: RelicRowMenuInput): ContextMenuEntry[] {
  const items: ContextMenuEntry[] = [
    menuItem('change', input.hasRelicChoice ? 'Change Relic…' : 'Choose Relic…', input.onChange, { icon: <Pencil size={12} /> }),
  ];
  if (input.canAttuneActive) {
    items.push(menuItem('attune-active', 'Attune to active slot', input.onAttuneActive, { icon: <Sparkles size={12} /> }));
  }
  if (input.bearerOptions.length > 0) {
    items.push(menuSubmenu('attune-slot', 'Attune to slot', input.bearerOptions.map((slot) => menuItem(
      `attune-slot-${slot.index}`,
      `${slot.label}${slot.current ? ' (current)' : ''}`,
      () => input.onSetBearer(slot.index),
      { disabled: slot.disabled || slot.current },
    ))));
  }
  items.push(
    menuItem('clear-bearer', 'Clear bearer', input.onClearBearer, { disabled: !input.hasBearer }),
    menuSeparator('copy'),
    menuItem('copy-name', 'Copy relic name', input.onCopyName, { icon: <Copy size={12} />, disabled: !input.hasRelicName }),
    menuSeparator('remove'),
    menuItem('remove', 'Remove Relic', input.onRemove, { icon: <Trash2 size={12} />, danger: true }),
  );
  return items;
}

export interface CardRowMenuInput {
  isKnown: boolean;
  tiers: number[];
  target: number;
  onSetTier: (tier: number) => void;
  onRemove: () => void;
  onCopyName: () => void;
}

export function cardRowMenuItems(input: CardRowMenuInput): ContextMenuEntry[] {
  const items: ContextMenuEntry[] = [];
  if (input.isKnown) {
    items.push(menuSubmenu('set-tier', 'Set target tier', [0, ...input.tiers].map((n) => menuItem(
      `tier-${n}`,
      n === 0 ? 'None' : ROMAN[n] ?? `Tier ${n}`,
      () => input.onSetTier(n),
      { disabled: input.target === n },
    ))));
  }
  items.push(
    menuItem('copy-name', 'Copy set name', input.onCopyName, { icon: <Copy size={12} /> }),
    menuSeparator('remove'),
    menuItem('remove', 'Remove card set', input.onRemove, { icon: <Trash2 size={12} />, danger: true }),
  );
  return items;
}

export interface GuildRowMenuInput {
  rank: number;
  onSetRank: (rank: number) => void;
  onCopyName: () => void;
}

export function guildRowMenuItems(input: GuildRowMenuInput): ContextMenuEntry[] {
  return [
    menuItem('max-rank', 'Set rank to 50', () => input.onSetRank(50), {
      icon: <Check size={12} />, disabled: input.rank >= 50,
    }),
    menuItem('clear-rank', 'Clear target rank', () => input.onSetRank(0), {
      icon: <Trash2 size={12} />, disabled: input.rank <= 0,
    }),
    menuSeparator('copy'),
    menuItem('copy-name', 'Copy guild name', input.onCopyName, { icon: <Copy size={12} /> }),
  ];
}

export interface BoxInspectorProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  boxFocus: BoxFocus;
  activeSlot: number;
  issues: ValidationIssue[];
  patchSlot: PatchSlot;
  openPicker: OpenPicker;
  onOpenChecks: () => void;
  tools: SlotTools;
  onUpdate: (updater: (b: Build) => Build, message?: string, coalesceKey?: string) => void;
  onItemNoteChange: (key: string, value: string) => void;
  onBuildNotesChange: (value: string) => void;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  maxPulse?: MaxPulse | null;
  onFocusBox?: (box: BoxKind, itemId?: string | null) => void;
  setupFirstRun?: boolean;
  onSetupConfirm: (draft: SetupDraft) => void;
  onSetupSaveExit: (draft: SetupDraft) => void;
  onSetupSkip: () => void;
  /** Publish/clear the unsaved Spec & Perks draft preview for the Sheet box (never persisted). */
  onSetupDraftChange?: (preview: Build | null) => void;
}

function DetailSection({ kicker, title, meta, children }: {
  kicker: string; title: string; meta?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section className="wbxd" aria-label={title}>
      <header className="wbxd-head">
        <span className="wbxd-kicker">{kicker}</span>
        <div className="wbxd-title-row">
          <h4 className="wbxd-title">{title}</h4>
          {meta ? <span className="wbxd-meta">{meta}</span> : null}
        </div>
      </header>
      {children}
    </section>
  );
}

function ArtifactDetail({ build, data, index, slotIndex, issues, patchSlot, openPicker, onOpenChecks, onRunMax, maxPulse, onItemNoteChange, onFocusBox }: {
  build: Build; data: AppData; index: DataIndexes; slotIndex: number; issues: ValidationIssue[];
  patchSlot: PatchSlot; openPicker: OpenPicker; onOpenChecks: () => void;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void; maxPulse?: MaxPulse | null;
  onItemNoteChange: (key: string, value: string) => void;
  onFocusBox?: (box: BoxKind, itemId?: string | null) => void;
}) {
  const slot = build.party[slotIndex];
  if (!slot) return null;
  const key = slotNoteKey('artifact', slotIndex);
  const note = getItemNote(build, key);
  const artIssues = issues.filter((i) => i.slotIndex === slotIndex && ['artifact', 'artifactTrait', 'nether'].includes(i.field ?? ''));
  const padPatch = (updater: (s: typeof slot) => typeof slot) => patchSlot(slotIndex, updater);
  return (
    <div className="wbxd-stack">
      <ArtifactEditor
        slot={slot}
        slotIndex={slotIndex}
        data={data}
        index={index}
        patch={padPatch}
        openPicker={openPicker}
        issues={artIssues}
        onOpenChecks={onOpenChecks}
        onRequestMax={onRunMax}
        maxPulse={maxPulse}
        onOpenNetherTab={onFocusBox ? () => onFocusBox('nether') : undefined}
      />
      <NoteField
        label="Artifact note"
        value={note}
        rows={3}
        onChange={(next) => onItemNoteChange(key, next)}
        placeholder="Why this artifact type, tier or material…"
      />
    </div>
  );
}

function GemsDetail({ build, data, index, slotIndex, issues, patchSlot, openPicker, onOpenChecks, tools, onRunMax, maxPulse, onItemNoteChange }: {
  build: Build; data: AppData; index: DataIndexes; slotIndex: number; issues: ValidationIssue[];
  patchSlot: PatchSlot; openPicker: OpenPicker; onOpenChecks: () => void;
  tools: SlotTools; onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void; maxPulse?: MaxPulse | null;
  onItemNoteChange: (key: string, value: string) => void;
}) {
  const slot = build.party[slotIndex];
  if (!slot) return null;
  const key = slotNoteKey('gems', slotIndex);
  const note = getItemNote(build, key);
  const gemIssues = issues.filter((i) => i.slotIndex === slotIndex && i.field === 'gems');
  const padPatch = (updater: (s: typeof slot) => typeof slot) => patchSlot(slotIndex, updater);
  const pulseKey = maxPulse && maxPulse.actionId === 'max-gem-tiers' && (maxPulse.slotIndex == null || maxPulse.slotIndex === slotIndex)
    ? `${maxPulse.actionId}:${maxPulse.seq}`
    : null;
  return (
    <div className="wbxd-stack">
      <GemEditor
        build={build}
        slot={slot}
        slotIndex={slotIndex}
        data={data}
        index={index}
        patch={padPatch}
        openPicker={openPicker}
        issues={gemIssues}
        onOpenChecks={onOpenChecks}
        onDuplicateGem={(gi) => tools.duplicateGem(slotIndex, gi)}
        onResetGem={(gi) => tools.resetGem(slotIndex, gi)}
        onRemoveGem={(gi) => tools.removeGem(slotIndex, gi)}
        onRemoveExtraGems={tools.removeExtraGems ? () => tools.removeExtraGems?.(slotIndex) : undefined}
        onResetGems={() => tools.resetGems(slotIndex)}
        onMaxGems={onRunMax ? () => onRunMax('max-gem-tiers', slotIndex) : undefined}
        maxPulseKey={pulseKey}
      />
      <NoteField
        label="Spell Gems note"
        value={note}
        rows={3}
        onChange={(next) => onItemNoteChange(key, next)}
        placeholder="Gem plan, manual slot reasons, property priorities…"
      />
    </div>
  );
}

function NetherDetail({ build, data, index, slotIndex, patchSlot, openPicker, onRunMax, onItemNoteChange }: {
  build: Build; data: AppData; index: DataIndexes; slotIndex: number;
  patchSlot: PatchSlot; openPicker: OpenPicker;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  onItemNoteChange: (key: string, value: string) => void;
}) {
  const slot = build.party[slotIndex];
  if (!slot) return null;
  const key = slotNoteKey('nether', slotIndex);
  const note = getItemNote(build, key) || slot.nether.note || '';
  const padPatch = (updater: (s: typeof slot) => typeof slot) => patchSlot(slotIndex, updater);
  return (
    <NetherstoneBuilder
      slot={slot}
      slotIndex={slotIndex}
      data={data}
      index={index}
      patch={padPatch}
      openPicker={openPicker}
      onRequestMax={onRunMax}
      noteValue={note}
      onNoteChange={(next) => onItemNoteChange(key, next)}
    />
  );
}

function RelicsDetail({ build, data, index, boxFocus, activeSlot, onOpenPicker, onUpdate, onRunMax, onItemNoteChange }: {
  build: Build; data: AppData; index: DataIndexes; boxFocus: BoxFocus; activeSlot: number;
  onOpenPicker: OpenPicker;
  onUpdate: (updater: (b: Build) => Build, message?: string) => void;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  onItemNoteChange: (key: string, value: string) => void;
}) {
  const relicTotal = build.relics.reduce((sum, rp) => sum + (rp.relicId ? relicCostTotal(rp.rank, data).total : 0), 0);
  const activeIdx = Math.max(0, Math.min(Math.max(0, build.party.length - 1), activeSlot));
  const updateRelic = (planId: string, patch: Partial<(typeof build.relics)[number]>, message?: string) => {
    onUpdate((b) => ({ ...b, relics: b.relics.map((r) => (r.id === planId ? { ...r, ...patch } : r)) }), message);
  };
  const relicNameOfPlan = (planId: string): string => {
    const plan = build.relics.find((x) => x.id === planId);
    const relic = plan?.relicId ? index.relicById.get(plan.relicId) ?? null : null;
    return relic?.name ?? plan?.relicId ?? 'Unknown Relic';
  };
  const removeRelic = (planId: string, name: string) => {
    onUpdate((b) => ({ ...b, relics: b.relics.filter((r) => r.id !== planId) }), `Removed ${name}.`);
  };
  const relicMenu = useContextMenu();
  const relicHandlers = useContextMenuDelegation(relicMenu, (target) => {
    if (isEditableContextTarget(target)) return null;
    const card = target.closest<HTMLElement>('[data-relic-plan]');
    const planId = card?.dataset.relicPlan;
    const rp = planId ? build.relics.find((r) => r.id === planId) : null;
    if (!card || !rp) return null;
    const relic = rp.relicId ? index.relicById.get(rp.relicId) ?? null : null;
    const name = relic?.name ?? 'Relic';
    const occupancy = relicBearerOccupants(build, rp.id);
    const occupantNames = (slotIndex: number): string => (occupancy.get(slotIndex) ?? []).map(relicNameOfPlan).join(', ');
    const canAttuneActive = rp.bearer !== activeIdx && canAttuneRelicToSlot(build, activeIdx, rp.id);
    const bearerOptions: RelicBearerSlotOption[] = build.party.map((_, si) => ({
      index: si,
      label: relicBearerLabel(build, index, si),
      disabled: !!occupantNames(si) && si !== rp.bearer,
      current: rp.bearer === si,
    }));
    const items = relicRowMenuItems({
      hasRelicChoice: !!rp.relicId,
      hasRelicName: !!relic,
      canAttuneActive,
      hasBearer: rp.bearer != null,
      bearerOptions,
      onChange: () => onOpenPicker({ kind: 'teamRelic', slotIndex: 0, planId: rp.id }),
      onAttuneActive: () => updateRelic(
        rp.id,
        { bearer: activeIdx },
        `Attuned ${name} to ${relicBearerLabel(build, index, activeIdx)}.`,
      ),
      onSetBearer: (si) => updateRelic(rp.id, { bearer: si }),
      onClearBearer: () => updateRelic(rp.id, { bearer: null }),
      onCopyName: () => { if (relic) void copyTextToClipboard(relic.name); },
      onRemove: () => removeRelic(rp.id, relic?.name ?? 'relic'),
    });
    return { items, label: 'Relic actions' };
  });
  return (
    <div className="wbxd-stack">
      {relicMenu.menu}
      <div className="wbxd-toolbar">
        <div className="wbxd-toolbar-meta">
          <span className="wbxd-kicker">Relics</span>
          <span className="wbxd-toolbar-sub">
            {build.relics.length > 0 ? `${build.relics.length} planned · ${formatNumber(relicTotal)} Piety · ` : ''}
            awaken {formatNumber(data.rules.relicRules.unlockCostPiety)} Piety
          </span>
        </div>
        <div className="wbxd-toolbar-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onRunMax?.('max-relics')}
            disabled={!onRunMax || build.relics.length === 0}
            aria-label="Max relic ranks — raise every planned Relic to rank 100"
          >
            Max relic ranks
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onOpenPicker({ kind: 'teamRelic', slotIndex: 0 })}
          >
            <Plus size={13} aria-hidden="true" /> Add Relic
          </button>
        </div>
      </div>
      {build.relics.length === 0 ? (
        <p className="wbxd-empty">No Relics planned.</p>
      ) : (
        <div
          className="wbxd-list"
          onContextMenu={(e) => { if (!isNativeContextTarget(e.target)) relicHandlers.onContextMenu(e); }}
          onPointerDown={(e) => { if (!isNativeContextTarget(e.target)) relicHandlers.onPointerDown(e); }}
          onKeyDown={relicHandlers.onKeyDown}
          onClickCapture={relicHandlers.onClickCapture}
        >
          {build.relics.map((rp) => {
            const relic = rp.relicId ? index.relicById.get(rp.relicId) ?? null : null;
            const cost = relicCostTotal(rp.rank, data);
            const rank = Math.max(1, Math.min(100, Math.round(rp.rank || 1)));
            const effects = relic ? [...relic.ranks].sort((a, b) => a.rank - b.rank) : [];
            const unlocked = effects.filter((e) => e.rank <= rank);
            const locked = effects.filter((e) => e.rank > rank);
            const bearerInvalid = rp.bearer != null && (rp.bearer < 0 || rp.bearer >= build.party.length);
            const occupancy = relicBearerOccupants(build, rp.id);
            const occupantNames = (slotIndex: number): string => (occupancy.get(slotIndex) ?? []).map(relicNameOfPlan).join(', ');
            const conflictAtBearer = !bearerInvalid && rp.bearer != null ? occupantNames(rp.bearer) : '';
            const canAttuneActive = rp.bearer !== activeIdx && canAttuneRelicToSlot(build, activeIdx, rp.id);
            const focused = boxFocus.box === 'relics' && boxFocus.itemId && boxFocus.itemId === (rp.relicId ?? rp.id);
            return (
              <article key={rp.id} className={`teamw-relic wbxd-card${focused ? ' is-focused' : ''}`} data-relic-plan={rp.id}>
                <div className="teamw-relic-head">
                  <span className="teamw-relic-ico" aria-hidden="true">
                    <GameIcon kind="relic" id={relic?.id ?? rp.relicId ?? 'relic'} size={28} />
                  </span>
                  <div className="teamw-relic-id">
                    <h4>{relic ? relic.name : rp.relicId ? 'Unknown Relic' : 'Relic not chosen'}</h4>
                    {relic ? (
                      <p>
                        {relic.title}
                        {relic.god && !relic.title.toLowerCase().includes(relic.god.toLowerCase()) ? ` · ${relic.god}` : ''}
                        {' '}· +{data.rules.relicRules.statBonusPerRankPct}% {relic.statBonus}/rank
                      </p>
                    ) : (
                      <p className="is-warn"><AlertTriangle size={12} aria-hidden="true" /> {rp.relicId ? 'Not in this data snapshot — choose another Relic.' : 'No Relic selected yet.'}</p>
                    )}
                  </div>
                  <div className="teamw-row-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onOpenPicker({ kind: 'teamRelic', slotIndex: 0, planId: rp.id })}
                    >
                      {rp.relicId ? 'Change' : 'Choose Relic'}
                    </button>
                    <button type="button" className="icon-btn" onClick={() => removeRelic(rp.id, relic?.name ?? 'relic')} aria-label={`Remove ${relic?.name ?? 'relic'}`}>
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                {rp.relicId ? (
                  <>
                    <div className="teamw-relic-controls">
                      <div className="teamw-field">
                        <span className="teamw-label">Rank</span>
                        <div className="teamw-rank">
                          <Stepper value={rank} min={1} max={100} onChange={(v) => updateRelic(rp.id, { rank: v })} ariaLabel={`${relic?.name ?? 'Relic'} rank`} />
                          <span className="teamw-rank-val">Rank {rp.rank}</span>
                          <span className="teamw-cost">{formatNumber(cost.total)} Piety</span>
                        </div>
                      </div>
                      <div className="teamw-field teamw-bearer">
                        <span className="teamw-label wb-relic-label-row">
                          Bearer
                          <InfoTip
                            content="Each creature can be attuned to one Relic. Slots that already have a Relic are marked and disabled."
                            label="Relic bearer rules"
                          />
                        </span>
                        <select
                          className="select select-sm"
                          value={rp.bearer == null ? '' : String(rp.bearer)}
                          aria-label={`${relic?.name ?? 'Relic'} bearer`}
                          onChange={(e) => updateRelic(rp.id, { bearer: e.target.value === '' ? null : Number(e.target.value) })}
                        >
                          <option value="">Unattuned — no bearer</option>
                          {build.party.map((slot, si) => {
                            const c = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
                            const baseLabel = `Slot ${pad2(si + 1)} — ${c?.name ?? (slot.creatureId ? 'Unknown creature' : 'Empty')}`;
                            const occupiedBy = occupantNames(si);
                            return (
                              <option key={si} value={si} disabled={!!occupiedBy && si !== rp.bearer}>
                                {occupiedBy ? `${baseLabel} · has ${occupiedBy}` : baseLabel}
                              </option>
                            );
                          })}
                        </select>
                        {bearerInvalid ? (
                          <span className="teamw-bearer-line is-warn">Invalid slot ({rp.bearer})</span>
                        ) : conflictAtBearer ? (
                          <span className="teamw-bearer-line is-warn wb-relic-bearer-conflict">
                            <AlertTriangle size={11} aria-hidden="true" />
                            <span>{relicBearerLabel(build, index, rp.bearer)} already has {conflictAtBearer} — one Relic per creature.</span>
                            <InfoTip
                              content="A creature can only be attuned to one Relic at a time. Pick a free slot or clear the other Relic first."
                              label="Relic bearer conflict"
                            />
                          </span>
                        ) : null}
                        {canAttuneActive ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm wb-relic-attune-btn"
                            aria-label={`Attune ${relic?.name ?? 'Relic'} to active ${relicBearerLabel(build, index, activeIdx)}`}
                            onClick={() => updateRelic(
                              rp.id,
                              { bearer: activeIdx },
                              `Attuned ${relic?.name ?? 'Relic'} to ${relicBearerLabel(build, index, activeIdx)}.`,
                            )}
                          >
                            Attune to active slot
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {relic ? (
                      <div className="wbxd-effects">
                        <div className="wbxd-effects-head">
                          <span className="wbxd-kicker">Effects</span>
                          <span className="wbxd-meta">
                            {unlocked.length > 0 ? `${unlocked.length}/${effects.length} unlocked at rank ${rank}` : `rank ${rank}`}
                          </span>
                        </div>
                        <ul className="teamw-effect-list">
                          {unlocked.map((e) => (
                            <li key={e.rank} className="is-unlocked">
                              <span className="teamw-rank-pill">R{e.rank}</span>
                              <span><GlossaryText text={e.text} iconSize={11} /></span>
                              <Check size={12} aria-hidden="true" />
                            </li>
                          ))}
                          {locked.map((e) => (
                            <li key={e.rank} className="is-locked">
                              <span className="teamw-rank-pill">R{e.rank}</span>
                              <span><GlossaryText text={e.text} iconSize={11} /></span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <NoteField
                      label={`${relic?.name ?? 'Relic'} note`}
                      value={getItemNote(build, relicNoteKey(rp.relicId))}
                      rows={2}
                      onChange={(next) => onItemNoteChange(relicNoteKey(rp.relicId!), next)}
                      placeholder="Bearer plan, rank priority, alternative…"
                    />
                  </>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
      <details className="teamw-details teamw-rules">
        <summary><ChevronDown size={12} aria-hidden="true" /> Relic rules &amp; Piety</summary>
        <p>{data.rules.relicRules.attunement} One Relic per creature; duplicates and missing bearers are flagged by Checks.</p>
        <p>{data.rules.relicRules.unlockProject} {data.rules.relicRules.pietySources}</p>
      </details>
    </div>
  );
}

function CardsDetail({ build, index, onOpenPicker, onUpdate, onRunMax, onItemNoteChange }: {
  build: Build; index: DataIndexes; onOpenPicker: OpenPicker;
  onUpdate: (updater: (b: Build) => Build, message?: string) => void;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  onItemNoteChange: (key: string, value: string) => void;
}) {
  const cardEntries = Object.entries(build.cardTargets).filter(([, tier]) => (tier ?? 0) > 0);
  const setCardTarget = (setId: string, tier: number) => {
    onUpdate((b) => {
      const next = { ...b.cardTargets };
      if (tier <= 0) delete next[setId];
      else next[setId] = tier;
      return { ...b, cardTargets: next };
    });
  };
  const removeCardSet = (setId: string, label: string) => {
    onUpdate((b) => {
      const next = { ...b.cardTargets };
      delete next[setId];
      return { ...b, cardTargets: next };
    }, `Removed ${label} target.`);
  };
  const cardMenu = useContextMenu();
  const cardHandlers = useContextMenuDelegation(cardMenu, (target) => {
    if (isEditableContextTarget(target)) return null;
    const card = target.closest<HTMLElement>('[data-card-set]');
    const cid = card?.dataset.cardSet;
    if (!card || !cid) return null;
    const set = index.cardById.get(cid) ?? null;
    const tiers = set ? [...set.tiers].sort((a, b) => a.tier - b.tier).map((t) => t.tier) : [];
    const targetTier = Math.max(0, Math.round(build.cardTargets[cid] ?? 0));
    const label = set ? `${set.family} cards` : cid;
    const items = cardRowMenuItems({
      isKnown: !!set,
      tiers,
      target: targetTier,
      onSetTier: (tier) => setCardTarget(cid, tier),
      onRemove: () => removeCardSet(cid, label),
      onCopyName: () => { void copyTextToClipboard(label); },
    });
    return { items, label: 'Card set actions' };
  });
  return (
    <div className="wbxd-stack">
      {cardMenu.menu}
      <div className="wbxd-toolbar">
        <div className="wbxd-toolbar-meta">
          <span className="wbxd-kicker">Cards</span>
          {cardEntries.length > 0 ? (
            <span className="wbxd-toolbar-sub">{cardEntries.length} set{cardEntries.length === 1 ? '' : 's'} targeted</span>
          ) : null}
        </div>
        <div className="wbxd-toolbar-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onRunMax?.('max-cards')}
            disabled={!onRunMax || cardEntries.length === 0}
            aria-label="Max to Tier III — raise every targeted card set to its highest tier"
          >
            Max to Tier III
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenPicker({ kind: 'teamCard', slotIndex: 0 })}>
            <Plus size={13} aria-hidden="true" /> Add Card
          </button>
        </div>
      </div>
      {cardEntries.length === 0 ? (
        <p className="wbxd-empty">No card sets targeted.</p>
      ) : (
        <div
          className="wbxd-list"
          onContextMenu={(e) => { if (!isNativeContextTarget(e.target)) cardHandlers.onContextMenu(e); }}
          onPointerDown={(e) => { if (!isNativeContextTarget(e.target)) cardHandlers.onPointerDown(e); }}
          onKeyDown={cardHandlers.onKeyDown}
          onClickCapture={cardHandlers.onClickCapture}
        >
          {cardEntries.map(([cid, rawTier]) => {
            const set = index.cardById.get(cid);
            if (!set) {
              return (
                <article key={cid} className="teamw-card-set wbxd-card" data-card-set={cid}>
                  <div className="teamw-row-head">
                    <h4>Unknown card set</h4>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeCardSet(cid, cid)}>
                      <Trash2 size={12} aria-hidden="true" /> Remove
                    </button>
                  </div>
                  <p className="teamw-inline-warn"><AlertTriangle size={12} aria-hidden="true" /> Card set “{cid}” is not in this data snapshot.</p>
                </article>
              );
            }
            const tiers = [...set.tiers].sort((a, b) => a.tier - b.tier);
            const target = Math.max(0, Math.round(rawTier));
            return (
              <article key={cid} className="teamw-card-set wbxd-card" data-card-set={cid}>
                <div className="teamw-row-head">
                  <div className="teamw-row-title">
                    <h4>{set.family} cards</h4>
                    <p>{tiers.map((t) => (t.required > 0 ? t.required : '—')).join(' / ')} cards across {tiers.length} tiers · target {target > 0 ? `Tier ${ROMAN[target] ?? target}` : 'none'}</p>
                  </div>
                  <div className="teamw-row-actions">
                    <div className="teamw-seg" role="group" aria-label={`${set.family} target tier`}>
                      {[0, ...tiers.map((t) => t.tier)].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={`teamw-seg-btn${target === n ? ' is-active' : ''}`}
                          aria-pressed={target === n}
                          onClick={() => setCardTarget(set.id, n)}
                        >
                          {n === 0 ? 'None' : ROMAN[n] ?? n}
                        </button>
                      ))}
                    </div>
                    <button type="button" className="icon-btn" onClick={() => removeCardSet(set.id, `${set.family} cards`)} aria-label={`Remove ${set.family} cards target`}>
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <ul className="teamw-tier-list">
                  {tiers.map((t) => {
                    const reached = target >= t.tier;
                    return (
                      <li key={t.tier} className={`${reached ? 'is-reached' : ''}${target === t.tier ? ' is-target' : ''}`}>
                        <span className="teamw-rank-pill">{ROMAN[t.tier] ?? t.tier}</span>
                        <span className="teamw-tier-body">
                          <b>{t.required > 0 ? `${t.required} cards` : 'Card count unlisted'}{target === t.tier ? ' · Target' : reached ? ' · Reached' : ''}</b>
                          <span><GlossaryText text={t.text} iconSize={11} /></span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <NoteField
                  label={`${set.family} cards note`}
                  value={getItemNote(build, cardNoteKey(cid))}
                  rows={2}
                  onChange={(next) => onItemNoteChange(cardNoteKey(cid), next)}
                  placeholder="Why this card family / tier…"
                />
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function GuildsDetail({ build, data, onUpdate, onRunMax, onItemNoteChange }: {
  build: Build; data: AppData;
  onUpdate: (updater: (b: Build) => Build, message?: string) => void;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  onItemNoteChange: (key: string, value: string) => void;
}) {
  const guildEntries = Object.entries(build.guildTargets).filter(([, rank]) => (rank ?? 0) > 0);
  const setGuildTarget = (guildId: string, rank: number) => {
    onUpdate((b) => {
      const next = { ...b.guildTargets };
      if (rank <= 0) delete next[guildId];
      else next[guildId] = rank;
      return { ...b, guildTargets: next };
    });
  };
  const guildMenu = useContextMenu();
  const guildHandlers = useContextMenuDelegation(guildMenu, (target) => {
    if (isEditableContextTarget(target)) return null;
    const card = target.closest<HTMLElement>('[data-guild]');
    const guildId = card?.dataset.guild;
    const guild = guildId ? data.reference.guilds.find((g) => g.id === guildId) ?? null : null;
    if (!card || !guild) return null;
    const rank = Math.max(0, Math.min(50, Math.round(build.guildTargets[guild.id] ?? 0)));
    const items = guildRowMenuItems({
      rank,
      onSetRank: (nextRank) => setGuildTarget(guild.id, nextRank),
      onCopyName: () => { void copyTextToClipboard(guild.name); },
    });
    return { items, label: 'Guild actions' };
  });
  return (
    <div className="wbxd-stack">
      {guildMenu.menu}
      <div className="wbxd-toolbar">
        <div className="wbxd-toolbar-meta">
          <span className="wbxd-kicker">Guilds</span>
          <span className="wbxd-toolbar-sub">
            {guildEntries.length > 0 ? `${guildEntries.length} / ${data.reference.guilds.length} targeted · ` : ''}
            rank 0–50
          </span>
        </div>
        <div className="wbxd-toolbar-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onRunMax?.('max-guilds')}
            disabled={!onRunMax || guildEntries.length === 0}
            aria-label="Max to 50 — raise every targeted guild to rank 50"
          >
            Max to 50
          </button>
        </div>
      </div>
      <div
        className="wbxd-list"
        onContextMenu={(e) => { if (!isNativeContextTarget(e.target)) guildHandlers.onContextMenu(e); }}
        onPointerDown={(e) => { if (!isNativeContextTarget(e.target)) guildHandlers.onPointerDown(e); }}
        onKeyDown={guildHandlers.onKeyDown}
        onClickCapture={guildHandlers.onClickCapture}
      >
        {data.reference.guilds.map((g) => {
          const raw = build.guildTargets[g.id] ?? 0;
          const rank = Math.max(0, Math.min(50, Math.round(raw || 0)));
          const note = getItemNote(build, guildNoteKey(g.id));
          return (
            <article key={g.id} className={`teamw-guild wbxd-card${rank > 0 ? ' is-active' : ''}`} data-guild={g.id}>
              <div className="teamw-guild-main">
                <div className="teamw-guild-title">
                  <h4>{g.name}</h4>
                  <span className="teamw-currency">
                    <GameIcon kind="resource" id={g.currency.toLowerCase()} size={12} label={g.currency} /> {g.currency}
                  </span>
                  {rank > 0 ? <span className="teamw-rank-pill is-gold">Target {rank}</span> : null}
                </div>
                <p className="wbxd-guild-text"><GlossaryText text={g.bonuses.join(' · ')} iconSize={11} /></p>
                <p className="teamw-muted wbxd-guild-sub">Receptionist: {g.receptionist} · {g.unlock}</p>
              </div>
              <div className="teamw-guild-control">
                <Stepper
                  value={rank}
                  min={0}
                  max={50}
                  onChange={(v) => setGuildTarget(g.id, v)}
                  ariaLabel={`${g.name} target rank`}
                />
                <span className="teamw-rank-val">{rank}/50</span>
                {rank > 0 ? (
                  <button type="button" className="link-btn teamw-clear" onClick={() => setGuildTarget(g.id, 0)} aria-label={`Clear ${g.name} target rank`}>
                    Clear
                  </button>
                ) : null}
              </div>
              {(rank > 0 || note.trim()) ? (
                <div className="wbxd-guild-note">
                  <NoteField
                    label={`${g.name} note`}
                    value={note}
                    rows={2}
                    onChange={(next) => onItemNoteChange(guildNoteKey(g.id), next)}
                    placeholder="Guild currency or rank plan…"
                  />
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
      <details className="teamw-details teamw-rules">
        <summary><ChevronDown size={12} aria-hidden="true" /> Guild rank rules</summary>
        <p>{data.reference.guildNotes}</p>
      </details>
    </div>
  );
}

function BuildNotesDetail({ build, onBuildNotes, onFocusBox }: {
  build: Build; onBuildNotes: (value: string) => void;
  onFocusBox?: (box: BoxKind, itemId?: string | null) => void;
}) {
  return (
    <div className="wbxd-stack">
      <NoteField
        label="Build notes"
        value={build.notes}
        rows={10}
        maxLength={2000}
        onChange={onBuildNotes}
        placeholder="Turn order, swap reminders, why a pick bends a rule…"
        hint="Playbook + Submit."
      />
      <div className="wbxd-shortcuts" aria-label="Item note boxes">
        <span className="wbxd-kicker">Item notes</span>
        <div className="wbxd-shortcut-row">
          {(['artifact', 'nether', 'gems', 'relics', 'cards', 'guilds'] as BoxKind[]).map((box) => (
            <button key={box} type="button" className="chip dp-chip-sm" onClick={() => onFocusBox?.(box)}>
              {box === 'relics' ? 'Relics' : box === 'cards' ? 'Cards' : box === 'guilds' ? 'Guilds' : box[0].toUpperCase() + box.slice(1)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function areBoxInspectorPropsEqual(prev: BoxInspectorProps, next: BoxInspectorProps): boolean {
  if (!sameBuildForWorkbench(prev.build, next.build)) return false;
  if (prev.data !== next.data || prev.index !== next.index) return false;
  if (prev.activeSlot !== next.activeSlot) return false;
  if (
    prev.boxFocus.box !== next.boxFocus.box
    || prev.boxFocus.slotIndex !== next.boxFocus.slotIndex
    || (prev.boxFocus.itemId ?? null) !== (next.boxFocus.itemId ?? null)
  ) return false;
  if (prev.issues !== next.issues) return false;
  if ((prev.setupFirstRun ?? false) !== (next.setupFirstRun ?? false)) return false;
  const pa = prev.maxPulse ?? null;
  const pb = next.maxPulse ?? null;
  if (pa !== pb && (!pa || !pb || pa.actionId !== pb.actionId || pa.seq !== pb.seq || pa.slotIndex !== pb.slotIndex)) return false;
  return true;
}

function BoxInspectorComponent(props: BoxInspectorProps) {
  const {
    build, data, index, boxFocus, activeSlot, issues, patchSlot, openPicker, onOpenChecks,
    tools, onUpdate, onItemNoteChange, onBuildNotesChange, onRunMax, maxPulse, onFocusBox,
    setupFirstRun, onSetupConfirm, onSetupSaveExit, onSetupSkip, onSetupDraftChange,
  } = props;
  const slotIndex = Math.max(0, Math.min(Math.max(0, build.party.length - 1), boxFocus.slotIndex ?? activeSlot));

  switch (boxFocus.box) {
    case 'spec':
      return (
        <div className="wbxd wbxd-spec">
          <SetupWorkspace
            key={build.id}
            build={build}
            data={data}
            index={index}
            firstRun={setupFirstRun || !build.specializationId}
            onConfirm={onSetupConfirm}
            onSaveExit={onSetupSaveExit}
            onSkip={onSetupSkip}
            onDraftChange={onSetupDraftChange}
          />
        </div>
      );
    case 'artifact':
      return (
        <ArtifactDetail
          build={build}
          data={data}
          index={index}
          slotIndex={slotIndex}
          issues={issues}
          patchSlot={patchSlot}
          openPicker={openPicker}
          onOpenChecks={onOpenChecks}
          onRunMax={onRunMax}
          maxPulse={maxPulse}
          onItemNoteChange={onItemNoteChange}
          onFocusBox={onFocusBox}
        />
      );
    case 'nether':
      return (
        <NetherDetail
          build={build}
          data={data}
          index={index}
          slotIndex={slotIndex}
          patchSlot={patchSlot}
          openPicker={openPicker}
          onRunMax={onRunMax}
          onItemNoteChange={onItemNoteChange}
        />
      );
    case 'gems':
      return (
        <GemsDetail
          build={build}
          data={data}
          index={index}
          slotIndex={slotIndex}
          issues={issues}
          patchSlot={patchSlot}
          openPicker={openPicker}
          onOpenChecks={onOpenChecks}
          tools={tools}
          onRunMax={onRunMax}
          maxPulse={maxPulse}
          onItemNoteChange={onItemNoteChange}
        />
      );
    case 'relics':
      return (
        <RelicsDetail
          build={build}
          data={data}
          index={index}
          boxFocus={boxFocus}
          activeSlot={activeSlot}
          onOpenPicker={openPicker}
          onUpdate={onUpdate}
          onRunMax={onRunMax}
          onItemNoteChange={onItemNoteChange}
        />
      );
    case 'cards':
      return (
        <CardsDetail
          build={build}
          index={index}
          onOpenPicker={openPicker}
          onUpdate={onUpdate}
          onRunMax={onRunMax}
          onItemNoteChange={onItemNoteChange}
        />
      );
    case 'guilds':
      return (
        <GuildsDetail
          build={build}
          data={data}
          onUpdate={onUpdate}
          onRunMax={onRunMax}
          onItemNoteChange={onItemNoteChange}
        />
      );
    case 'macros':
      return (
        <MacrosDetail
          build={build}
          data={data}
          index={index}
          boxFocus={boxFocus}
          onUpdate={onUpdate}
        />
      );
    case 'notes':
      return <BuildNotesDetail build={build} onBuildNotes={onBuildNotesChange} onFocusBox={onFocusBox} />;
    default:
      return null;
  }
}

export const BoxInspector = memo(BoxInspectorComponent, areBoxInspectorPropsEqual);

/** Human kicker/title for the Inspector item-focus header. */
export function boxFocusHeader(boxFocus: BoxFocus, build: Build, index: DataIndexes): { kicker: string; title: string; backLabel: string } {
  const slotIndex = Math.max(0, Math.min(Math.max(0, build.party.length - 1), boxFocus.slotIndex));
  const slot = build.party[slotIndex];
  const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const slotLabel = `Slot ${pad2(slotIndex + 1)}${creature ? ` · ${creature.name}` : ''}`;
  const titles: Record<BoxKind, string> = {
    spec: 'Spec & Perks',
    slot: 'Slot note',
    artifact: 'Artifact',
    nether: 'Netherstone Builder',
    gems: 'Spell Gems',
    relics: 'Relics',
    cards: 'Cards',
    guilds: 'Guilds',
    macros: 'Macros',
    notes: 'Build notes',
  };
  const buildWide = boxFocus.box === 'relics' || boxFocus.box === 'cards' || boxFocus.box === 'guilds'
    || boxFocus.box === 'macros' || boxFocus.box === 'notes' || boxFocus.box === 'spec';
  return {
    kicker: buildWide ? `Inspector · ${titles[boxFocus.box]}` : `${slotLabel} · ${titles[boxFocus.box]}`,
    title: titles[boxFocus.box],
    backLabel: buildWide ? `Back to ${slotLabel} creature` : `Back to ${slotLabel} creature`,
  };
}

