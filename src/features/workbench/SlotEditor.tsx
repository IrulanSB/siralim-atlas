import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeftRight, BookOpen, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ClipboardPaste, Copy, Dna, Gem, Info, Layers,
  Plus, RotateCcw, Search, Sparkles, Trash2, X, XCircle,
} from 'lucide-react';
import type { AppData, DataIndexes, PartySlot, SourceClaim, Trait, ValidationIssue } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import { effectiveBaseStats, effectiveCreatureClass } from '../../lib/build';
import type { EffectiveBaseStats } from '../../lib/build';
import { CreatureSprite } from '../../components/ui';
import { FusionSigil, classTint } from '../../components/Motion';
import { Kbd, StatTile, TraitBlock, Chip, EmberField, EmptyDiorama, klassSlug } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { renderStatusText } from '../../lib/statusText';
import { Card, SectionIssues, SourceChip } from './Card';
import { ArtifactEditor } from './ArtifactEditor';
import { GemEditor } from './GemEditor';
import { traitFocus } from './sources';
import type { MaxPulse, OpenPicker, OpenSources, PatchSlot } from './types';

// ---------------------------------------------------------------------------
// Slot tools (copy/paste/swap/move/clear…)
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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

function SlotIssueBar({ errors, warnings, onOpenChecks }: { errors: number; warnings: number; onOpenChecks: () => void }) {
  if (errors === 0 && warnings === 0) return null;
  return (
    <div className={`wb-issuebar${errors > 0 ? ' has-error' : ' has-warn'}`} role="status">
      {errors > 0 ? (
        <span className="wb-issuebar-item is-error"><XCircle size={14} aria-hidden="true" /> {errors} error{errors === 1 ? '' : 's'}</span>
      ) : null}
      {warnings > 0 ? (
        <span className="wb-issuebar-item is-warn"><AlertTriangle size={14} aria-hidden="true" /> {warnings} warning{warnings === 1 ? '' : 's'}</span>
      ) : null}
      <span className="wb-issuebar-text">in this slot</span>
      <button type="button" className="btn btn-ghost btn-sm wb-issuebar-btn" onClick={onOpenChecks}>
        Open checks
      </button>
    </div>
  );
}

function EmptySlotCard({
  number, replaceId, onChoose, hasSpec, onChooseSpec,
}: {
  number: string;
  replaceId: boolean;
  onChoose: () => void;
  hasSpec: boolean;
  onChooseSpec?: () => void;
}) {
  return (
    <section className="wb-card wb-sec wb-empty" data-wb-anchor="creature" data-wb-section="creature">
      <EmptyDiorama
        className="wb-empty-diorama"
        slots={6}
        icon={<span className="wb-empty-bignum" aria-hidden="true">{number}</span>}
        title="Choose a creature"
        line={`Slot ${number} is empty. Pick the primary creature for this slot.`}
        actions={(
          <button type="button" className="btn btn-primary btn-lg wb-empty-cta motion-press" onClick={onChoose}>
            <Search size={17} aria-hidden="true" /> Choose a creature
          </button>
        )}
      />
      {!hasSpec && onChooseSpec ? (
        <button type="button" className="wb-empty-step0 motion-press" onClick={onChooseSpec}>
          <span className="wb-empty-step0-icon" aria-hidden="true"><Sparkles size={16} /></span>
          <span className="wb-empty-step0-text">
            <span className="wb-empty-step0-label">Step 1 · Choose a specialization</span>
            <span className="wb-empty-step0-sub">Sets the perk tree and Anointments. You can skip and choose it later.</span>
          </span>
        </button>
      ) : null}
      {replaceId ? (
        <p className="wb-hint is-warn">
          <AlertTriangle size={13} aria-hidden="true" />
          The creature saved in this slot is not in this data snapshot. Pick a creature to replace it.
        </p>
      ) : null}
      <div className="wb-empty-hints">
        <div>
          <Dna size={15} aria-hidden="true" />
          <strong>Fusion</strong>
          <span>A partner’s innate trait becomes the Fused trait.</span>
        </div>
        <div>
          <Sparkles size={15} aria-hidden="true" />
          <strong>Artifact</strong>
          <span>Type and tier unlock stat, trick, trait, spell and Nether slots.</span>
        </div>
        <div>
          <Gem size={15} aria-hidden="true" />
          <strong>Spell Gems</strong>
          <span>3 base slots; trick materials and a Nether Stone add more.</span>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Slot toolbar (prev/next + clipboard + slot tools menu)
// ---------------------------------------------------------------------------

type TargetOp = 'duplicate' | 'move' | 'swap' | 'copyGear' | 'swapGear';

const TARGET_LABEL: Record<TargetOp, string> = {
  duplicate: 'Duplicate slot to…',
  move: 'Move to slot…',
  swap: 'Swap with slot…',
  copyGear: 'Copy gear to slot…',
  swapGear: 'Swap gear with slot…',
};

interface SlotToolbarProps {
  slotIndex: number;
  slotCount: number;
  tools: SlotTools;
}

function SlotToolbar({ slotIndex, slotCount, tools }: SlotToolbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [targetMode, setTargetMode] = useState<TargetOp | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const uid = `wb-more-${slotIndex}`;
  const otherSlots = Array.from({ length: slotCount }, (_, i) => i).filter((i) => i !== slotIndex);

  const closeMenu = (restoreFocus = false) => {
    setMenuOpen(false);
    setTargetMode(null);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (ev: Event) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
        setTargetMode(null);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setMenuOpen(false);
        setTargetMode(null);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const menu = menuRef.current;
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'));
    items[0]?.focus({ preventScroll: true });
  }, [menuOpen, targetMode]);

  const onMenuKeyDown = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current;
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'));
    const active = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    const idx = active ? items.indexOf(active) : -1;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      items[idx < 0 ? 0 : (idx + 1) % items.length]?.focus();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      items[idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length]?.focus();
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      items[0]?.focus();
    } else if (ev.key === 'End') {
      ev.preventDefault();
      items[items.length - 1]?.focus();
    } else if (ev.key === 'Tab') {
      closeMenu(false);
    }
  };

  const runTarget = (op: TargetOp, target: number) => {
    if (op === 'duplicate') tools.duplicateSlot(slotIndex, target);
    else if (op === 'move') tools.moveSlot(slotIndex, target);
    else if (op === 'swap') tools.swapSlots(slotIndex, target);
    else if (op === 'copyGear') tools.copyGearToSlot(slotIndex, target);
    else if (op === 'swapGear') tools.swapGear(slotIndex, target);
    closeMenu(true);
  };

  const item = (label: string, icon: ReactNode, onSelect: () => void, opts?: { danger?: boolean; disabled?: boolean; title?: string; hint?: string }) => (
    <button
      type="button"
      role="menuitem"
      className={`wb-menu-item${opts?.danger ? ' is-danger' : ''}`}
      disabled={opts?.disabled}
      title={opts?.title ?? label}
      onClick={onSelect}
    >
      {icon}
      <span>{label}</span>
      {opts?.hint ? <span className="wb-menu-hint">{opts.hint}</span> : null}
    </button>
  );

  return (
    <div className="wb-toolbar" role="toolbar" aria-label="Slot actions">
      <button
        type="button"
        className="wb-tbtn wb-tbtn-arrow"
        onClick={tools.prevSlot}
        aria-label="Previous slot"
        title="Previous slot (Alt+← or [)"
      >
        <ChevronLeft size={15} aria-hidden="true" />
      </button>
      <span className="wb-tb-pos" aria-live="polite">Slot {pad2(slotIndex + 1)} / {pad2(slotCount)}</span>
      <button
        type="button"
        className="wb-tbtn wb-tbtn-arrow"
        onClick={tools.nextSlot}
        aria-label="Next slot"
        title="Next slot (Alt+→ or ])"
      >
        <ChevronRight size={15} aria-hidden="true" />
      </button>
      <span className="wb-tb-sep" aria-hidden="true" />
      <button
        type="button"
        className="wb-tbtn"
        onClick={() => tools.copyGear(slotIndex)}
        title="Copy gear — Artifact, Artifact trait, Nether blueprint and Spell Gems (Alt+C)"
      >
        <Copy size={12} aria-hidden="true" /> Copy gear
      </button>
      <button
        type="button"
        className={`wb-tbtn${tools.clipboard.gear ? ' is-ready' : ''}`}
        onClick={() => tools.pasteGear(slotIndex)}
        disabled={!tools.clipboard.gear}
        title={tools.clipboard.gear
          ? `Paste ${tools.clipboardLabel ?? 'copied gear'} into this slot (Alt+V)`
          : 'Copy gear from a slot first (Alt+C)'}
      >
        <ClipboardPaste size={12} aria-hidden="true" /> Paste gear
      </button>
      <div className="wb-more" ref={rootRef}>
        <button
          ref={triggerRef}
          type="button"
          className={`wb-tbtn wb-more-trigger${menuOpen ? ' is-open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? uid : undefined}
          onClick={() => {
            if (menuOpen) closeMenu(false);
            else {
              setTargetMode(null);
              setMenuOpen(true);
            }
          }}
          onKeyDown={(ev) => {
            if (ev.key === 'ArrowDown') {
              ev.preventDefault();
              setTargetMode(null);
              setMenuOpen(true);
            }
          }}
        >
          More <ChevronDown size={12} className="wb-caret" aria-hidden="true" />
        </button>
        {menuOpen ? (
          <div ref={menuRef} id={uid} className="wb-menu" role="menu" aria-label="Slot operations" onKeyDown={onMenuKeyDown}>
            {targetMode ? (
              <div className="wb-menu-group" role="group" aria-label={TARGET_LABEL[targetMode]}>
                <div className="wb-menu-label">{TARGET_LABEL[targetMode]}</div>
                <button type="button" role="menuitem" className="wb-menu-item wb-menu-back" onClick={() => setTargetMode(null)}>
                  <ChevronLeft size={13} aria-hidden="true" /> <span>Back</span>
                </button>
                {otherSlots.map((i) => (
                  <button
                    key={i}
                    type="button"
                    role="menuitem"
                    className="wb-menu-item"
                    onClick={() => runTarget(targetMode, i)}
                  >
                    <span className="wb-menu-slotno">{pad2(i + 1)}</span>
                    <span>Slot {pad2(i + 1)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div className="wb-menu-group" role="group" aria-label="Slot operations">
                  <div className="wb-menu-label">Slot</div>
                  {item('Copy slot', <Copy size={13} aria-hidden="true" />, () => { tools.copySlot(slotIndex); closeMenu(true); })}
                  {item('Paste slot', <ClipboardPaste size={13} aria-hidden="true" />, () => { tools.pasteSlot(slotIndex); closeMenu(true); }, {
                    disabled: !tools.clipboard.slot,
                    title: tools.clipboard.slot ? `Paste ${tools.clipboardLabel ?? 'copied slot'}` : 'Use “Copy slot” first',
                  })}
                  {item('Duplicate slot', <Copy size={13} aria-hidden="true" />, () => setTargetMode('duplicate'))}
                  {item('Move to slot…', <ChevronRight size={13} aria-hidden="true" />, () => setTargetMode('move'))}
                  {item('Swap with slot…', <ArrowLeftRight size={13} aria-hidden="true" />, () => setTargetMode('swap'))}
                  {item('Clear slot', <Trash2 size={13} aria-hidden="true" />, () => { tools.clearSlot(slotIndex); closeMenu(true); }, { danger: true })}
                </div>
                <div className="wb-menu-group" role="group" aria-label="Gear operations">
                  <div className="wb-menu-label">Gear</div>
                  {item('Copy gear to slot…', <Copy size={13} aria-hidden="true" />, () => setTargetMode('copyGear'))}
                  {item('Swap gear', <ArrowLeftRight size={13} aria-hidden="true" />, () => setTargetMode('swapGear'), { title: 'Swap gear with slot…' })}
                  {item('Apply artifact to empty slots', <Sparkles size={13} aria-hidden="true" />, () => { tools.applyArtifactToEmpty(slotIndex); closeMenu(true); })}
                  {item('Reset gems', <RotateCcw size={13} aria-hidden="true" />, () => { tools.resetGems(slotIndex); closeMenu(true); })}
                  {item('Clear gear', <Trash2 size={13} aria-hidden="true" />, () => { tools.clearGear(slotIndex); closeMenu(true); }, { danger: true })}
                </div>
                <div className="wb-menu-foot">
                  <span><Kbd>[</Kbd> <Kbd>]</Kbd> slots</span>
                  <span><Kbd>Alt+C</Kbd> copy · <Kbd>Alt+V</Kbd> paste</span>
                </div>
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Slot editor
// ---------------------------------------------------------------------------

export interface SlotEditorProps {
  slot: PartySlot;
  slotIndex: number;
  /** Total party slots (6) — drives the prev/next labels and the target-slot picker. */
  slotCount: number;
  data: AppData;
  index: DataIndexes;
  /** Issues already filtered to this slot. */
  issues: ValidationIssue[];
  patchSlot: PatchSlot;
  openPicker: OpenPicker;
  openSources: OpenSources;
  onOpenChecks: () => void;
  onClearFocus: () => void;
  tools: SlotTools;
  /** False while the build has no specialization (shows the Step 1 CTA in the empty slot card). */
  hasSpec?: boolean;
  onChooseSpec?: () => void;
  /** Build id for Fusion Board route links. */
  buildId?: string;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  maxPulse?: MaxPulse | null;
}

function countFields(issues: ValidationIssue[], fields: string[]): { errors: number; warnings: number; list: ValidationIssue[] } {
  const list = issues.filter((i) => fields.includes(i.field ?? ''));
  let errors = 0;
  let warnings = 0;
  for (const i of list) {
    if (i.severity === 'error') errors += 1;
    else if (i.severity === 'warning') warnings += 1;
  }
  return { errors, warnings, list };
}

function TraitText({ text, fallback = 'Trait text is not documented for this entry.' }: { text?: string | null; fallback?: string }) {
  if (!text) return <span className="wb-trait-missing">{fallback}</span>;
  return <>{renderStatusText(text, { iconSize: 14 })}</>;
}

interface ExtraTraitRowProps {
  kind: 'artifact' | 'nether';
  kindLabel: string;
  rollLabel?: string;
  trait: Trait | null;
  fallbackName: string;
  material: string;
  claims?: SourceClaim[];
  onSources?: () => void;
  editLabel: string;
  onEdit: () => void;
}

function ExtraTraitRow({ kind, kindLabel, rollLabel, trait, fallbackName, material, claims, onSources, editLabel, onEdit }: ExtraTraitRowProps) {
  const missing = !trait;
  return (
    <li className={`wb-xtrait${trait?.doesNotStack ? ' is-no-stack' : ''}`}>
      <div className="wb-xtrait-top">
        <span className={`wb-kind is-${kind}`}>{kindLabel}</span>
        {rollLabel ? <span className="wb-xtrait-roll">{rollLabel}</span> : null}
        <span className="wb-xtrait-name">{trait?.name || fallbackName}</span>
        {trait?.doesNotStack ? <span className="mini-tag mini-warning">Does not stack</span> : null}
        {!missing ? <SourceChip claims={trait?.acquisition ?? claims} /> : null}
      </div>
      <p className="wb-xtrait-text">
        {trait?.text ? renderStatusText(trait.text, { iconSize: 13 }) : (
          <span className="wb-trait-missing">{missing ? 'Not found in this data snapshot.' : 'Trait text is not documented for this entry.'}</span>
        )}
      </p>
      <div className="wb-xtrait-foot">
        <span className="wb-mat"><span>Material</span><b>{material || 'not documented'}</b></span>
        <span className="wb-xtrait-actions">
          {trait && onSources ? (
            <button type="button" className="wb-link wb-src-link" onClick={onSources}>
              <BookOpen size={12} aria-hidden="true" /> Sources
            </button>
          ) : null}
          <button type="button" className="wb-link wb-xtrait-edit" onClick={onEdit}>
            {editLabel} ↓
          </button>
        </span>
      </div>
    </li>
  );
}

export function SlotEditor({
  slot, slotIndex, slotCount, data, index, issues, patchSlot, openPicker, openSources, onOpenChecks, onClearFocus, tools,
  hasSpec = true, onChooseSpec, buildId, onRunMax, maxPulse,
}: SlotEditorProps) {
  const number = String(slotIndex + 1).padStart(2, '0');
  const patch = (updater: (slot: PartySlot) => PartySlot) => patchSlot(slotIndex, updater);
  const fusionHref = `/build/${buildId ?? ''}/fusion?slot=${slotIndex + 1}`;

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;

  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;

  if (!creature) {
    return (
      <div className="wb-slot-editor" data-wb-anchor="slot" data-wb-section="slot">
        <header className="wb-ed-head">
          <div className="wb-ed-title">
            <div className="wb-ed-rune">Slot {number} / {pad2(slotCount)} <span className="dim">· Empty</span></div>
          </div>
          <SlotToolbar slotIndex={slotIndex} slotCount={slotCount} tools={tools} />
        </header>
        <SlotIssueBar errors={errors} warnings={warnings} onOpenChecks={onOpenChecks} />
        <EmptySlotCard
          number={number}
          replaceId={!!slot.creatureId}
          hasSpec={hasSpec}
          onChooseSpec={onChooseSpec}
          onChoose={() => openPicker({ kind: 'creature', slotIndex })}
        />
      </div>
    );
  }

  const art = slot.artifact;

  // --- Issue buckets per card ---
  const creatureIssues = countFields(issues, ['creature']);
  const fusionIssues = countFields(issues, ['fusion']);
  const traitIssues = countFields(issues, ['traits']);
  const artifactIssues = countFields(issues, ['artifact', 'artifactTrait', 'nether']);
  const gemIssues = countFields(issues, ['gems']);

  // --- Creature ---
  const creatureTrait = index.traitById.get(creature.traitId) ?? null;
  const familyLine = creature.family === creature.race ? creature.family : `${creature.family} · ${creature.race}`;
  const innateName = creatureTrait?.name || creature.traitName || 'Innate trait';
  const innateText = creatureTrait?.text ?? '';
  const innateMaterial = creatureTrait?.materialName || creature.materialName || '';

  // --- Fusion ---
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const hasFusion = !!fusion && fusion.id !== creature.id;
  // The offspring takes the secondary (fusion) parent's class; without a partner it keeps its own.
  const effectiveKlass = effectiveCreatureClass(slot, index) ?? creature.klass ?? '';
  const fusionMissing = !!slot.fusionId && !fusion;
  const fusionTrait = fusion ? index.traitById.get(fusion.traitId) ?? null : null;
  const fusionFamilyLine = fusion && fusion.family !== fusion.race ? `${fusion.family} · ${fusion.race}` : fusion?.family ?? '';
  const fusedName = fusionTrait?.name || fusion?.traitName || 'Fused trait';
  const fusedText = fusionTrait?.text ?? '';
  const fusedMaterial = fusionTrait?.materialName || fusion?.materialName || '';

  // --- Effective base stats (averaged when fused, rounded down) ---
  const primaryStats = creature.hasStats && creature.baseStats ? creature.baseStats : null;
  const fusionStats = fusion?.hasStats && fusion.baseStats ? fusion.baseStats : null;
  const effectiveStats = effectiveBaseStats(slot, index);
  const statsMode: 'base' | 'averaged' | 'partner' | 'primary-only' = primaryStats && fusionStats
    ? 'averaged'
    : fusion && !primaryStats && fusionStats
      ? 'partner'
      : fusion && primaryStats && !fusionStats
        ? 'primary-only'
        : 'base';
  const statPairs: { label: string; key: keyof EffectiveBaseStats; value: number }[] = effectiveStats ? [
    { label: 'Health', key: 'health', value: effectiveStats.health },
    { label: 'Attack', key: 'attack', value: effectiveStats.attack },
    { label: 'Intellect', key: 'intelligence', value: effectiveStats.intelligence },
    { label: 'Defense', key: 'defense', value: effectiveStats.defense },
    { label: 'Speed', key: 'speed', value: effectiveStats.speed },
    { label: 'Total', key: 'total', value: effectiveStats.total },
  ] : [];
  const averagedNumbers = effectiveStats
    ? [effectiveStats.health, effectiveStats.attack, effectiveStats.intelligence, effectiveStats.defense, effectiveStats.speed]
    : [];

  const clearCreature = () => {
    patch((s) => ({ ...s, creatureId: null, fusionId: null }));
    onClearFocus();
  };

  const clearFusion = () => {
    patch((s) => ({ ...s, fusionId: null }));
    onClearFocus();
  };

  // --- Read-only extra traits: Artifact trait (edited in Artifact) + Nether blueprint ---
  const artTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const artTraitMissing = !!slot.artifactTraitId && !artTrait;
  const netherTraitRows = slot.nether.enabled
    ? slot.nether.traitIds
      .map((traitId, i) => ({ traitId, i }))
      .filter((row): row is { traitId: string; i: number } => !!row.traitId)
    : [];
  const netherEnabledNoTraits = slot.nether.enabled && netherTraitRows.length === 0;
  const netherPlannedOff = !slot.nether.enabled && (slot.nether.traitIds.some(Boolean) || slot.nether.spellIds.some(Boolean));
  const extraTraitCount = (slot.artifactTraitId ? 1 : 0) + netherTraitRows.length;
  const netherTraitSlots = Math.max(1, Math.min(3, data.rules.netherStoneRules.maxTraits || 3));

  const focusInnate = () => openSources(traitFocus('Innate trait', creatureTrait, {
    name: innateName, materialName: innateMaterial, creature: creature.name, claims: creature.acquisition,
  }));
  const focusFused = () => {
    if (!fusion) return;
    openSources(traitFocus('Fused trait', fusionTrait, {
      name: fusedName, materialName: fusedMaterial, creature: fusion.name, claims: fusion.acquisition,
    }));
  };

  const selectedKlassSlug = klassSlug(creature.klass) ?? 'gold';

  return (
    <div className="wb-slot-editor" data-wb-anchor="slot" data-wb-section="slot">
      <header className="wb-ed-head">
        <EmberField count={8} variant={selectedKlassSlug} seed={17} className="wb-ed-embers" />
        <div className="wb-ed-title">
          <div className="wb-ed-rune">Slot {number} / {pad2(slotCount)}</div>
          <div className="wb-ed-name-row">
            <h2 className="wb-ed-name">{creature.name}</h2>
            <Chip klass={effectiveKlass} icon={<GameIcon kind="class" id={effectiveKlass} size={13} />}>{effectiveKlass || 'Unknown'}</Chip>
            {creature.isNew2_0 ? <Chip tone="gold">2.0</Chip> : null}
          </div>
        </div>
        <SlotToolbar slotIndex={slotIndex} slotCount={slotCount} tools={tools} />
      </header>
      <SlotIssueBar errors={errors} warnings={warnings} onOpenChecks={onOpenChecks} />

      {/* ================= 01 · Creature ================= */}
      <Card
        step="01"
        anchor="creature"
        title="Creature"
        meta={<SectionIssues errors={creatureIssues.errors} warnings={creatureIssues.warnings} label="the Creature section" />}
      >
        <div className="wb-creature">
          <span
            key={slot.creatureId ?? 'none'}
            className="wb-sprite-hero wb-creature-summon motion-summon"
            style={{ '--summon-color': classTint(creature.klass) } as CSSProperties}
          >
            <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="lg" />
          </span>
          <div className="wb-creature-info">
            <div className="wb-chip-row">
              <Chip klass={effectiveKlass} icon={<GameIcon kind="class" id={effectiveKlass} size={14} />}>{effectiveKlass || 'Unknown class'}</Chip>
              <Chip>Family · {creature.family}</Chip>
              {hasFusion && fusion && fusion.klass !== creature.klass ? (
                <Chip tone="violet" title="The secondary fusion parent determines the effective class.">from {fusion.name}</Chip>
              ) : null}
            </div>
            <p className="wb-creature-sub">
              Race {creature.race}
              {effectiveStats ? <> · Base stats <b>{effectiveStats.total}</b> total</> : null}
            </p>
          </div>
        </div>

        {statPairs.length > 0 && effectiveStats ? (
          <>
            <div className="wb-stats" role="list" aria-label={statsMode === 'averaged' && fusion ? `${creature.name} fused base stats, averaged with ${fusion.name}` : `${creature.name} base stats`}>
              {statPairs.map(({ label, key, value }) => {
                const baseValue = primaryStats ? primaryStats[key] : null;
                const tip = primaryStats
                  ? `${creature.name}: ${baseValue}${fusion ? ` → fused with ${fusion.name}: ${value}` : ` → ${value}`}`
                  : undefined;
                return (
                  <StatTile
                    key={key}
                    role="listitem"
                    className={`wb-stat-tile${key === 'total' ? ' is-total' : ''}`}
                    tone={key === 'total' ? 'gold' : undefined}
                    label={label}
                    value={value}
                    animateKey={`${key}-${value}`}
                    icon={key !== 'total' ? <GameIcon kind="stat" id={key} size={13} /> : undefined}
                    title={tip}
                  />
                );
              })}
            </div>
            <p className="wb-note-line">
              <Info size={13} aria-hidden="true" />
              {statsMode === 'averaged' && fusion && primaryStats ? (
                <span>
                  Fused base stats: {creature.name} {primaryStats.total} → <b>{effectiveStats.total}</b> total · averaged with {fusion.name} (rounded down)
                  {' '}<span className="wb-dim">({averagedNumbers.join(' / ')})</span>
                </span>
              ) : statsMode === 'partner' && fusion ? (
                <span>{creature.name} has no documented stats — showing {fusion.name}’s base</span>
              ) : statsMode === 'primary-only' && fusion ? (
                <span>{fusion.name} has no documented stats — primary values kept</span>
              ) : (
                <span>{creature.name} base stats</span>
              )}
            </p>
          </>
        ) : (
          <p className="wb-muted-line">
            <Info size={14} aria-hidden="true" /> Base stats are not documented for {fusion ? 'this creature or its fusion partner' : 'this 2.0 creature'}.
          </p>
        )}

        <TraitBlock
          className="wb-trait-block"
          kicker={`Innate trait${creatureTrait?.doesNotStack ? ' · Does not stack' : ''}`}
          name={innateName}
          text={<TraitText text={innateText} />}
          meta={<span className="wb-mat"><span className="wb-mat-label">Material</span> <b>{innateMaterial || 'not documented'}</b></span>}
          klass={creature.klass}
        >
          <SourceChip claims={creatureTrait?.acquisition ?? creature.acquisition} />
          <button type="button" className="wb-src-link" onClick={focusInnate} title="Open sources for this trait">
            <BookOpen size={12} aria-hidden="true" /> Sources
          </button>
        </TraitBlock>

        {creature.masteryTrait ? (
          <details className="obs-acc wb-mastery">
            <summary>
              <span><Sparkles size={13} aria-hidden="true" /> Mastery trait</span>
            </summary>
            <div className="obs-acc-content">{renderStatusText(creature.masteryTrait, { iconSize: 14 })}</div>
          </details>
        ) : null}

        <div className="wb-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'creature', slotIndex })}>
            <Search size={13} aria-hidden="true" /> Change creature
          </button>
          <button
            type="button"
            className="wb-btn-text"
            onClick={clearCreature}
            title="Clears the creature and fusion partner. Artifact and Spell Gem plans stay in the slot."
          >
            <X size={13} aria-hidden="true" /> Clear
          </button>
        </div>
      </Card>

      {!hasFusion ? (
        <Link
          to={fusionHref}
          className="wb-nudge"
          title={`Open the Fusion Board for Slot ${number}`}
        >
          <span className="wb-nudge-ico" aria-hidden="true"><Plus size={14} /></span>
          <span>{fusionMissing ? 'Fusion partner is missing in this snapshot — choose one' : 'Next: choose a fusion partner'}</span>
          <span className="wb-nudge-arrow" aria-hidden="true">→</span>
        </Link>
      ) : null}

      {/* ================= 02 · Fusion ================= */}
      <Card
        step="02"
        anchor="fusion"
        title="Fusion"
        meta={(
          <span className="wb-sec-head-meta">
            {hasFusion ? <span className="wb-sec-meta is-ok">● Fused</span> : <span className="wb-sec-meta">Not fused</span>}
            <SectionIssues errors={fusionIssues.errors} warnings={fusionIssues.warnings} label="the Fusion section" />
          </span>
        )}
      >
        {hasFusion && fusion ? (
          <>
            <div className="wb-fusion">
              <div className="wb-fusion-visual">
                <span className="wb-mini-sprite" title={creature.name} aria-hidden="true">
                  <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="sm" />
                </span>
                <FusionSigil
                  primaryClass={creature.klass}
                  partnerClass={fusion.klass}
                  fused={fusion.id !== creature.id}
                  animateKey={`${slot.creatureId ?? ''}|${slot.fusionId ?? ''}`}
                  size={38}
                  className="wb-fusion-sigil motion-fusion-sigil"
                  label={`${creature.name} fused with ${fusion.name}`}
                />
                <span className="wb-mini-sprite wb-partner-sprite" title={fusion.name} aria-hidden="true">
                  <CreatureSprite name={fusion.name} sprite={fusion.sprite} klass={fusion.klass} size="md" />
                </span>
              </div>
              <div className="wb-fusion-id">
                <span className="wb-kicker is-violet">Fused partner</span>
                <div className="wb-fusion-name">{fusion.name}</div>
                <div className="wb-eff-class">
                  <span>Effective class</span>
                  <Chip klass={effectiveKlass} icon={<GameIcon kind="class" id={effectiveKlass} size={12} />}>{effectiveKlass || 'Unknown'}</Chip>
                  <span className="wb-eff-note">inherited from partner</span>
                </div>
                <p className="wb-fusion-hint">Fused trait is {fusion.name}’s innate trait{fusionFamilyLine ? ` · ${fusionFamilyLine}` : ''}.</p>
              </div>
            </div>

            <TraitBlock
              className="wb-trait-block is-fused"
              tone="violet"
              kicker={`Fused trait${fusionTrait?.doesNotStack ? ' · Does not stack' : ''}`}
              name={fusedName}
              text={<TraitText text={fusedText} />}
              meta={<span className="wb-mat"><span className="wb-mat-label">Material</span> <b>{fusedMaterial || 'not documented'}</b></span>}
            >
              <SourceChip claims={fusionTrait?.acquisition ?? fusion.acquisition} />
              <button type="button" className="wb-src-link" onClick={focusFused} title="Open sources for this trait">
                <BookOpen size={12} aria-hidden="true" /> Sources
              </button>
            </TraitBlock>

            <div className="wb-fusion-foot">
              {averagedNumbers.length > 0 ? (
                <span className="wb-avg-mini">
                  Averaged base stats <b>{averagedNumbers.join(' · ')}</b>
                  <span> · Total {effectiveStats?.total}</span>
                </span>
              ) : (
                <span className="wb-avg-mini"><span>Base stats not documented.</span></span>
              )}
              <div className="wb-fusion-actions">
                <Link to={fusionHref} className="wb-btn wb-btn-gold-outline">
                  Edit in Fusion Board <span className="arr" aria-hidden="true">→</span>
                </Link>
                <button type="button" className="wb-btn-text" onClick={clearFusion} title="Clear the fusion partner in this slot (undoable)">
                  Clear fusion
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="wb-prompt wb-prompt-compact">
            <span className="wb-prompt-icon" aria-hidden="true"><Dna size={20} /></span>
            <div className="wb-prompt-body">
              <div className="wb-prompt-title">{fusionMissing ? 'Fusion partner not found' : 'No fusion partner yet'}</div>
              <p>
                {fusionMissing
                  ? 'The fusion partner saved in this slot is not in this data snapshot.'
                  : 'A partner’s innate trait becomes this slot’s Fused trait.'}
              </p>
            </div>
            <Link to={fusionHref} className="wb-btn wb-btn-gold-outline">
              Open Fusion Board <span className="arr" aria-hidden="true">→</span>
            </Link>
          </div>
        )}
      </Card>

      {/* ================= 03 · Extra traits (open by default) ================= */}
      <Card
        step="03"
        anchor="traits"
        title="Extra traits"
        meta={(
          <span className="wb-sec-head-meta">
            <span className="wb-sec-meta">{extraTraitCount} of {1 + netherTraitSlots} filled</span>
            <SectionIssues errors={traitIssues.errors} warnings={traitIssues.warnings} label="the Extra traits section" />
          </span>
        )}
      >
        <ul className="wb-xtraits">
          {slot.artifactTraitId ? (
            <ExtraTraitRow
              kind="artifact"
              kindLabel="Artifact"
              trait={artTrait}
              fallbackName={artTraitMissing ? 'Unknown trait' : 'Artifact trait'}
              material={artTrait?.materialName || 'not documented'}
              onSources={artTrait ? () => openSources(traitFocus('Artifact Trait Slot', artTrait, { name: artTrait.name })) : undefined}
              editLabel="Edit in Artifact"
              onEdit={() => tools.jumpField('artifactTrait')}
            />
          ) : (
            <li className="wb-xtrait is-empty">
              <div className="wb-xtrait-top">
                <span className="wb-kind is-artifact">Artifact</span>
                <span className="wb-xtrait-name is-muted">Empty trait slot</span>
              </div>
              <div className="wb-xtrait-foot">
                <span className="wb-xtrait-empty-note">Socket a trait material in the Artifact Trait Slot.</span>
                <button type="button" className="wb-link wb-xtrait-edit" onClick={() => tools.jumpField('artifactTrait')}>
                  Add in Artifact ↓
                </button>
              </div>
            </li>
          )}

          {netherTraitRows.map(({ traitId, i }) => {
            const t = index.traitById.get(traitId) ?? null;
            return (
              <ExtraTraitRow
                key={`nether-${i}`}
                kind="nether"
                kindLabel="Nether"
                rollLabel={`Roll ${i + 1}`}
                trait={t}
                fallbackName="Unknown trait"
                material={t?.materialName || 'not documented'}
                onSources={t ? () => openSources(traitFocus('Nether Stone trait · random roll', t, { name: t.name })) : undefined}
                editLabel="Edit in Artifact"
                onEdit={() => tools.jumpField('nether')}
              />
            );
          })}

          {netherEnabledNoTraits || !slot.nether.enabled ? (
            <li className="wb-xtrait is-empty">
              <div className="wb-xtrait-top">
                <span className="wb-kind is-nether">Nether</span>
                <span className="wb-xtrait-name is-muted">
                  {netherEnabledNoTraits ? 'No trait rolls listed' : netherPlannedOff ? 'Blueprint off · entries kept' : 'Blueprint off'}
                </span>
              </div>
              <div className="wb-xtrait-foot">
                <span className="wb-xtrait-empty-note">
                  {netherEnabledNoTraits ? 'The Nether blueprint has no trait targets yet.' : netherPlannedOff ? 'Turn the blueprint on to include its traits.' : 'Plan random trait rolls in the Nether Stone blueprint.'}
                </span>
                <button type="button" className="wb-link wb-xtrait-edit" onClick={() => tools.jumpField('nether')}>
                  {netherEnabledNoTraits || netherPlannedOff ? 'Edit in Artifact ↓' : 'Plan in Artifact ↓'}
                </button>
              </div>
            </li>
          ) : null}
        </ul>
      </Card>

      {/* ================= 04 · Artifact ================= */}
      <ArtifactEditor
        slot={slot}
        slotIndex={slotIndex}
        data={data}
        index={index}
        patch={patch}
        openPicker={openPicker}
        openSources={openSources}
        issues={artifactIssues.list}
        onOpenChecks={onOpenChecks}
        onRequestMax={onRunMax}
        maxPulse={maxPulse}
      />

      {/* ================= 05 · Spell Gems ================= */}
      <GemEditor
        slot={slot}
        slotIndex={slotIndex}
        data={data}
        index={index}
        patch={patch}
        openPicker={openPicker}
        openSources={openSources}
        issues={gemIssues.list}
        onOpenChecks={onOpenChecks}
        onDuplicateGem={(gi) => tools.duplicateGem(slotIndex, gi)}
        onResetGem={(gi) => tools.resetGem(slotIndex, gi)}
        onResetGems={() => tools.resetGems(slotIndex)}
        onMaxGems={onRunMax ? () => onRunMax('max-gem-tiers', slotIndex) : undefined}
        maxPulseKey={maxPulse
          && maxPulse.actionId === 'max-gem-tiers'
          && (maxPulse.slotIndex == null || maxPulse.slotIndex === slotIndex)
          ? `${maxPulse.actionId}:${maxPulse.seq}`
          : null}
      />

      {/* ================= 06 · Notes (open by default) ================= */}
      <Card
        step="06"
        anchor="notes"
        title="Notes"
        meta={<span className="wb-sec-meta">{slot.notes.trim() ? 'Slot note' : 'Empty'}</span>}
      >
        <label className="sr-only" htmlFor={`wb-slot-notes-${slot.id}`}>Slot notes for slot {number}</label>
        <textarea
          id={`wb-slot-notes-${slot.id}`}
          className="wb-notes"
          rows={3}
          value={slot.notes}
          placeholder="Notes for this slot — why an off-class gem is intentional, Relic reminders…"
          onChange={(e) => patch((s) => ({ ...s, notes: e.target.value }))}
          spellCheck={false}
        />
      </Card>
    </div>
  );
}
