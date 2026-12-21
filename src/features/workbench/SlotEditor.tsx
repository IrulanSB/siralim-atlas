import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  AlertTriangle, ArrowLeftRight, BookOpen, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ClipboardPaste, Copy, Dna, Gem, Info, Layers, Lock,
  Search, Sparkles, Trash2, Wrench, X, XCircle,
} from 'lucide-react';
import type { AppData, DataIndexes, PartySlot, Trait, ValidationIssue } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import { effectiveBaseStats, effectiveCreatureClass } from '../../lib/build';
import type { EffectiveBaseStats } from '../../lib/build';
import { ClassBadge, CreatureSprite } from '../../components/ui';
import { FusionSigil, classTint } from '../../components/Motion';
import { Card } from './Card';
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
  swapFusionRoles: (slotIndex: number) => void;
  jumpField: (field: string) => void;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function useCompactLayout(): boolean {
  const [compact, setCompact] = useState(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 720px)').matches
  ));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 720px)');
    const apply = () => setCompact(mq.matches);
    apply();
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', apply);
    else if (typeof mq.addListener === 'function') mq.addListener(apply);
    return () => {
      if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', apply);
      else if (typeof mq.removeListener === 'function') mq.removeListener(apply);
    };
  }, []);
  return compact;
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

/** Per-card issue count / clean tick shown next to card titles. */
function SectionIssues({ errors, warnings }: { errors: number; warnings: number }) {
  if (errors === 0 && warnings === 0) {
    return (
      <span className="wb-card-issues is-ok" title="No issues in this section">
        <CheckCircle2 size={14} aria-hidden="true" />
        <span className="sr-only">No issues in this section</span>
      </span>
    );
  }
  return (
    <span className="wb-card-issues" title={`${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'} in this section`}>
      {errors > 0 && <span className="wb-card-issue is-error"><XCircle size={13} aria-hidden="true" />{errors}</span>}
      {warnings > 0 && <span className="wb-card-issue is-warn"><AlertTriangle size={13} aria-hidden="true" />{warnings}</span>}
    </span>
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
    <section className="wb-card wb-empty" data-wb-anchor="creature">
      <span className="wb-empty-num" aria-hidden="true">{number}</span>
      <div className="wb-empty-icon" aria-hidden="true">
        <span className="wb-empty-ring" />
        <Layers size={30} />
      </div>
      <div className="eyebrow">Slot {number} · Empty</div>
      <h2 className="wb-empty-title">Choose a creature to open this slot</h2>
      <p className="wb-empty-lede">
        Pick the primary creature for this slot, then fuse it with a partner, apply traits, build its Artifact and plan Spell Gems.
      </p>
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
      <button type="button" className="btn btn-primary btn-lg wb-empty-cta motion-press" onClick={onChoose}>
        <Search size={17} aria-hidden="true" /> Choose a creature
      </button>
      <div className="wb-empty-hints">
        <div>
          <Dna size={15} aria-hidden="true" />
          <strong>Fusion</strong>
          <span>A partner&rsquo;s innate trait becomes this creature&rsquo;s Fused trait.</span>
        </div>
        <div>
          <Sparkles size={15} aria-hidden="true" />
          <strong>Artifact</strong>
          <span>Type and tier unlock stat, trick, trait, spell and Nether slots.</span>
        </div>
        <div>
          <Gem size={15} aria-hidden="true" />
          <strong>Spell Gems</strong>
          <span>Start with 3 slots; Spell Gem Slots materials and a Nether Stone add more.</span>
        </div>
      </div>
    </section>
  );
}

interface TraitBoxProps {
  label: string;
  name: string;
  text: string;
  materialName: string;
  doesNotStack?: boolean;
  onSources: () => void;
}

function TraitBox({ label, name, text, materialName, doesNotStack = false, onSources }: TraitBoxProps) {
  return (
    <div className="wb-trait-box">
      <div className="wb-trait-head">
        <span className="eyebrow">{label}</span>
        <span className="wb-trait-tags">
          {doesNotStack ? <span className="mini-tag mini-warning">Does not stack</span> : null}
        </span>
        <button type="button" className="btn btn-ghost btn-sm wb-src-btn" onClick={onSources}>
          <BookOpen size={13} aria-hidden="true" /> Sources
        </button>
      </div>
      <div className="wb-trait-name">{name}</div>
      {text ? (
        <p className="wb-trait-text">{text}</p>
      ) : (
        <p className="wb-trait-text faint">Trait text is not documented for this entry.</p>
      )}
      <div className="wb-trait-mat">
        <span className="wb-mat-label">Material</span>
        <span>{materialName || 'Not documented'}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Slot toolbar (prev/next + clipboard + slot tools)
// ---------------------------------------------------------------------------

interface SlotToolbarProps {
  slotIndex: number;
  slotCount: number;
  tools: SlotTools;
}

function SlotToolbar({ slotIndex, slotCount, tools }: SlotToolbarProps) {
  const [target, setTarget] = useState('');
  const targetNum = target === '' ? null : Number(target);
  const otherSlots = Array.from({ length: slotCount }, (_, i) => i).filter((i) => i !== slotIndex);
  const runTarget = (fn: (from: number, to: number) => void) => {
    if (targetNum == null || !Number.isFinite(targetNum)) return;
    fn(slotIndex, targetNum);
  };
  return (
    <div className="wb-slotbar" role="group" aria-label="Slot tools">
      <div className="wb-slotbar-nav">
        <button type="button" className="btn btn-secondary btn-sm wb-slotbar-navbtn" onClick={tools.prevSlot} aria-label="Previous slot" title="Previous slot">
          <ChevronLeft size={14} aria-hidden="true" /> Prev
        </button>
        <span className="wb-slotbar-pos" aria-live="polite">Slot {pad2(slotIndex + 1)} / {pad2(slotCount)}</span>
        <button type="button" className="btn btn-secondary btn-sm wb-slotbar-navbtn" onClick={tools.nextSlot} aria-label="Next slot" title="Next slot">
          Next <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="wb-slotbar-quick">
        <button
          type="button"
          className="btn btn-ghost btn-sm wb-slotbar-btn"
          onClick={() => tools.copyGear(slotIndex)}
          title="Copy this slot’s Artifact, Artifact trait, Nether blueprint and Spell Gems"
        >
          <Copy size={13} aria-hidden="true" /> Copy gear
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm wb-slotbar-btn"
          onClick={() => tools.pasteGear(slotIndex)}
          disabled={!tools.clipboard.gear}
          title={tools.clipboard.gear ? `Paste ${tools.clipboardLabel ?? 'copied gear'} into this slot` : 'Copy gear from a slot first'}
        >
          <ClipboardPaste size={13} aria-hidden="true" /> Paste gear
        </button>
      </div>

      <details className="wb-tools">
        <summary className="btn btn-secondary btn-sm wb-tools-summary">
          <Wrench size={13} aria-hidden="true" /> Slot tools <ChevronDown size={13} aria-hidden="true" />
        </summary>
        <div className="wb-tools-panel">
          <div className="wb-tools-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => tools.copySlot(slotIndex)}>
              <Copy size={13} aria-hidden="true" /> Copy slot
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => tools.pasteSlot(slotIndex)}
              disabled={!tools.clipboard.slot}
              title={tools.clipboard.slot ? `Paste ${tools.clipboardLabel ?? 'copied slot'}` : 'Use “Copy slot” first'}
            >
              <ClipboardPaste size={13} aria-hidden="true" /> Paste slot
            </button>
          </div>
          <p className="wb-tools-clip">
            {tools.clipboardLabel ? <>Clipboard: <strong>{tools.clipboardLabel}</strong></> : 'Clipboard is empty.'}
          </p>

          <div className="wb-tools-target">
            <label className="wb-tools-label" htmlFor={`wb-tool-target-${slotIndex}`}>Target slot</label>
            <select
              id={`wb-tool-target-${slotIndex}`}
              className="select select-sm"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="">Choose a slot…</option>
              {otherSlots.map((i) => <option key={i} value={String(i)}>Slot {pad2(i + 1)}</option>)}
            </select>
          </div>

          <div className="wb-tools-grid">
            <button type="button" className="btn btn-secondary btn-sm" disabled={targetNum == null} onClick={() => runTarget(tools.duplicateSlot)}>
              Duplicate to target
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={targetNum == null} onClick={() => runTarget(tools.moveSlot)}>
              Move to target
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={targetNum == null} onClick={() => runTarget(tools.swapSlots)}>
              Swap with target
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={targetNum == null} onClick={() => runTarget(tools.copyGearToSlot)}>
              Copy gear to target
            </button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={targetNum == null} onClick={() => runTarget(tools.swapGear)}>
              Swap gear with target
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => tools.applyArtifactToEmpty(slotIndex)}>
              Apply artifact to empty slots
            </button>
          </div>

          <div className="wb-tools-row">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => tools.resetGems(slotIndex)}>
              Reset gems
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => tools.clearGear(slotIndex)}>
              Clear gear
            </button>
            <button type="button" className="btn btn-ghost btn-sm wb-danger-text" onClick={() => tools.clearSlot(slotIndex)}>
              <Trash2 size={13} aria-hidden="true" /> Clear slot
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Collapsible mobile section
// ---------------------------------------------------------------------------

interface CollapsibleSectionProps {
  anchor: string;
  compact: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  meta?: string;
  errors?: number;
  warnings?: number;
  children: ReactNode;
}

function CollapsibleSection({
  anchor, compact, open, onOpenChange, title, meta, errors = 0, warnings = 0, children,
}: CollapsibleSectionProps) {
  if (!compact) {
    return (
      <section className="wb-collapsible-section" data-wb-anchor={anchor} data-wb-section={anchor}>
        {children}
      </section>
    );
  }
  return (
    <section className="wb-collapsible-section is-compact" data-wb-anchor={anchor} data-wb-section={anchor}>
      <details
        className="wb-collapsible-details"
        open={open}
        onToggle={(e) => onOpenChange(e.currentTarget.open)}
      >
        <summary className="wb-collapsible-summary">
          <span className="wb-collapsible-title">{title}</span>
          {meta ? <span className="wb-collapsible-meta">{meta}</span> : null}
          {errors > 0 || warnings > 0 ? (
            <span className="wb-collapsible-issues">
              {errors > 0 && <span className="wb-card-issue is-error"><XCircle size={12} aria-hidden="true" />{errors}</span>}
              {warnings > 0 && <span className="wb-card-issue is-warn"><AlertTriangle size={12} aria-hidden="true" />{warnings}</span>}
            </span>
          ) : null}
          <ChevronDown size={16} className="wb-collapsible-chev" aria-hidden="true" />
        </summary>
        <div className="wb-collapsible-body">{children}</div>
      </details>
    </section>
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
  onOpenFusionBoard?: () => void;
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

export function SlotEditor({
  slot, slotIndex, slotCount, data, index, issues, patchSlot, openPicker, openSources, onOpenChecks, onClearFocus, tools,
  hasSpec = true, onChooseSpec, onOpenFusionBoard, onRunMax, maxPulse,
}: SlotEditorProps) {
  const number = String(slotIndex + 1).padStart(2, '0');
  const patch = (updater: (slot: PartySlot) => PartySlot) => patchSlot(slotIndex, updater);
  const compact = useCompactLayout();
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const setSectionOpen = (key: string, open: boolean) => setOpenSections((prev) => (prev[key] === open ? prev : { ...prev, [key]: open }));

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;

  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;

  if (!creature) {
    return (
      <div className="wb-slot-editor" data-wb-anchor="slot" data-wb-section="slot">
        <SlotIssueBar errors={errors} warnings={warnings} onOpenChecks={onOpenChecks} />
        <SlotToolbar slotIndex={slotIndex} slotCount={slotCount} tools={tools} />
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
  // The offspring takes the secondary (fusion) parent's class; without a partner it keeps its own.
  const effectiveKlass = effectiveCreatureClass(slot, index);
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
    { label: 'Intelligence', key: 'intelligence', value: effectiveStats.intelligence },
    { label: 'Defense', key: 'defense', value: effectiveStats.defense },
    { label: 'Speed', key: 'speed', value: effectiveStats.speed },
    { label: 'Total', key: 'total', value: effectiveStats.total },
  ] : [];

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

  const focusInnate = () => openSources(traitFocus('Innate trait', creatureTrait, {
    name: innateName, materialName: innateMaterial, creature: creature.name, claims: creature.acquisition,
  }));
  const focusFused = () => {
    if (!fusion) return;
    openSources(traitFocus('Fused trait', fusionTrait, {
      name: fusedName, materialName: fusedMaterial, creature: fusion.name, claims: fusion.acquisition,
    }));
  };

  const renderReadonlyTraitRow = (
    key: string,
    label: string,
    trait: Trait | null,
    fallbackName: string,
    material: string,
    onSources?: () => void,
    actionLabel?: string,
    onAction?: () => void,
  ) => (
    <div className="wb-traitrow" key={key}>
      <span className="wb-traitrow-src">{label}</span>
      <div className="wb-traitrow-main">
        <div className="wb-traitrow-title">
          {trait?.name || fallbackName}
          {trait?.doesNotStack ? <span className="mini-tag mini-warning">Does not stack</span> : null}
        </div>
        {trait?.text
          ? <p className="wb-traitrow-text clamp-2">{trait.text}</p>
          : <p className="wb-traitrow-text faint">{trait ? 'Trait text is not documented for this entry.' : 'Not found in this data snapshot.'}</p>}
        <span className="wb-traitrow-mat">Material · {material || 'not documented'}</span>
      </div>
      <div className="wb-traitrow-actions">
        {onSources ? (
          <button type="button" className="btn btn-ghost btn-sm wb-src-btn" onClick={onSources}>
            <BookOpen size={13} aria-hidden="true" /> Sources
          </button>
        ) : null}
        {onAction ? (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onAction}>
            {actionLabel ?? 'Edit'} <ChevronDown size={13} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );

  // --- Compact-section summaries ---
  const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const filledGems = slot.gems.filter((g) => !!g.spellId).length;
  const artMeta = `${artType?.name ?? 'No type'} · Tier ${art.tier}${art.extraUpgrade ? ' + upgrade' : ''}${slot.nether.enabled ? ' · Nether on' : ''}`;
  const gemMeta = `${filledGems}/${slot.gems.length} socketed`;
  const traitsMeta = extraTraitCount === 0 ? 'none yet' : `${extraTraitCount} extra trait${extraTraitCount === 1 ? '' : 's'}`;

  const traitsCard = (
    <Card
      step="03"
      eyebrow="Traits"
      title={(
        <span className="wb-title-with-issues">
          Extra traits <SectionIssues errors={traitIssues.errors} warnings={traitIssues.warnings} />
        </span>
      )}
    >
      <div className="wb-traitledger">
        {slot.artifactTraitId ? renderReadonlyTraitRow(
          'artifact-trait',
          'Artifact trait',
          artTrait,
          artTraitMissing ? 'Unknown trait' : 'Artifact trait',
          artTrait?.materialName || 'not documented',
          artTrait ? () => openSources(traitFocus('Artifact Trait Slot', artTrait, { name: artTrait.name })) : undefined,
          'Edit in Artifact',
          () => tools.jumpField('artifactTrait'),
        ) : null}
        {netherTraitRows.map(({ traitId, i }) => {
          const t = index.traitById.get(traitId) ?? null;
          return renderReadonlyTraitRow(
            `nether-${i}`,
            `Nether · roll ${i + 1}`,
            t,
            'Unknown trait',
            t?.materialName || 'not documented',
            t ? () => openSources(traitFocus('Nether Stone trait · random roll', t, { name: t.name })) : undefined,
          );
        })}
        {netherEnabledNoTraits ? (
          <div className="wb-traitrow is-placeholder">
            <span className="wb-traitrow-src">Nether</span>
            <p className="wb-traitrow-none">Nether Stone planned — no trait targets listed in the blueprint yet.</p>
          </div>
        ) : null}
        {!slot.artifactTraitId && netherTraitRows.length === 0 && !netherEnabledNoTraits ? (
          <div className="wb-traitrow is-placeholder">
            <span className="wb-traitrow-src">Extra traits</span>
            <div className="wb-traitrow-main">
              <p className="wb-traitrow-none">
                {netherPlannedOff
                  ? 'Nether blueprint entries exist but the blueprint is turned off.'
                  : 'No extra traits yet — use the Artifact Trait Slot or plan a Nether Stone blueprint.'}
              </p>
              <div className="wb-traitrow-actions">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => tools.jumpField('artifactTrait')}>Go to Artifact Trait Slot</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => tools.jumpField('nether')}>Nether blueprint</button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
      <p className="wb-footnote">
        <Info size={13} aria-hidden="true" />
        <span>
          Innate and Fused traits stay on cards 01–02. Artifact traits are socketed in the Artifact Trait Slot; Nether traits are planned in the Nether blueprint.
          {extraTraitCount > 0 || netherEnabledNoTraits ? (
            <>
              {' '}
              <button type="button" className="link-btn wb-inline-link" onClick={() => tools.jumpField(slot.artifactTraitId ? 'artifact' : 'nether')}>
                Edit in Artifact
              </button>
            </>
          ) : null}
        </span>
      </p>
    </Card>
  );

  return (
    <div className="wb-slot-editor" data-wb-anchor="slot" data-wb-section="slot">
      <SlotIssueBar errors={errors} warnings={warnings} onOpenChecks={onOpenChecks} />
      <SlotToolbar slotIndex={slotIndex} slotCount={slotCount} tools={tools} />

      {/* ================= 01 · Creature ================= */}
      <section className="wb-collapsible-section" data-wb-anchor="creature" data-wb-section="creature">
        <Card
          step="01"
          eyebrow={`Creature · Slot ${number}`}
          title={(
            <span className="wb-title-with-issues">
              {creature.name}
              {creature.isNew2_0 ? <span className="mini-tag mini-gold wb-title-tag" title="New in Siralim Ultimate 2.0">2.0</span> : null}
              <SectionIssues errors={creatureIssues.errors} warnings={creatureIssues.warnings} />
            </span>
          )}
          actions={(
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'creature', slotIndex })}>
                <Search size={13} aria-hidden="true" /> Change creature
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm wb-clear-text-btn"
                onClick={clearCreature}
                title="Clears the creature and fusion partner. Artifact and Spell Gem plans stay in the slot."
              >
                <X size={13} aria-hidden="true" /> Clear
              </button>
            </>
          )}
        >
          <div className="wb-creature">
            <div className="wb-creature-figure">
              <span
                key={slot.creatureId ?? 'none'}
                className="motion-summon wb-creature-summon"
                style={{ '--summon-color': classTint(creature.klass) } as CSSProperties}
              >
                <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="xl" />
              </span>
            </div>
            <div className="wb-creature-tags">
              <ClassBadge klass={effectiveKlass || undefined} />
              {fusion && fusion.klass && fusion.klass !== creature.klass ? (
                <span className="wb-role-pill" title="The secondary fusion parent determines the creature's class.">
                  class from {fusion.name}
                </span>
              ) : null}
              <span className="wb-sep" aria-hidden="true">·</span>
              <span className="wb-creature-family">{familyLine}</span>
              {creature.isNew2_0 ? <span className="wb-role-pill">New in 2.0</span> : null}
            </div>
          </div>

          {statPairs.length > 0 && effectiveStats ? (
            <>
              <div className="wb-stats-head">
                <span className="eyebrow">
                  {statsMode === 'averaged' ? 'Fused base stats' : statsMode === 'partner' ? 'Partner base stats' : 'Base stats'}
                </span>
                <span className="wb-stats-note">
                  {statsMode === 'averaged' && fusion && primaryStats
                    ? <>{creature.name} base {primaryStats.total} → <strong>{effectiveStats.total}</strong> total · averaged with {fusion.name} (rounded down)</>
                    : statsMode === 'partner' && fusion
                      ? <>{creature.name} has no documented stats — showing {fusion.name}’s base</>
                      : statsMode === 'primary-only' && fusion
                        ? <>{fusion.name} has no documented stats — primary values kept</>
                        : <>{creature.name} base stats</>}
                </span>
              </div>
              <dl
                className={`wb-stats${statsMode === 'averaged' ? ' is-fused' : ''}`}
                aria-label={statsMode === 'averaged' && fusion ? `${creature.name} fused base stats, averaged with ${fusion.name}` : `${creature.name} base stats`}
              >
                {statPairs.map(({ label, key, value }) => {
                  const baseValue = primaryStats ? primaryStats[key] : null;
                  const tip = primaryStats && effectiveStats
                    ? `${creature.name}: ${baseValue}${fusion ? ` → fused with ${fusion.name}: ${value}` : ` → ${value}`}`
                    : undefined;
                  return (
                    <div key={label} className={`wb-stat${label === 'Total' ? ' is-total' : ''}`} title={tip}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  );
                })}
              </dl>
            </>
          ) : (
            <p className="wb-muted-line">
              <Info size={14} aria-hidden="true" /> Base stats are not documented for {fusion ? 'this creature or its fusion partner' : 'this 2.0 creature'}.
            </p>
          )}

          <TraitBox
            label="Innate trait"
            name={innateName}
            text={innateText}
            materialName={innateMaterial}
            doesNotStack={!!creatureTrait?.doesNotStack}
            onSources={focusInnate}
          />

          {creature.masteryTrait ? (
            <details className="wb-details">
              <summary>
                <span><Sparkles size={13} aria-hidden="true" /> Mastery trait</span>
                <ChevronDown size={14} className="wb-details-chev" aria-hidden="true" />
              </summary>
              <p>{creature.masteryTrait}</p>
            </details>
          ) : null}
        </Card>
      </section>

      {/* ================= 02 · Fusion ================= */}
      <section className="wb-collapsible-section" data-wb-anchor="fusion" data-wb-section="fusion">
        <Card
          step="02"
          eyebrow="Fusion"
          title={(
            <span className="wb-title-with-issues">
              {fusion ? fusion.name : 'Fusion partner'}
              <SectionIssues errors={fusionIssues.errors} warnings={fusionIssues.warnings} />
            </span>
          )}
          actions={fusion ? (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'fusion', slotIndex })}>
                <Dna size={13} aria-hidden="true" /> Change fusion
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm motion-press"
                onClick={() => tools.swapFusionRoles(slotIndex)}
                title="Swap primary and fusion partner roles. Gear, gems and notes stay on this slot."
              >
                <ArrowLeftRight size={13} aria-hidden="true" /> Swap roles
              </button>
              {onOpenFusionBoard ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenFusionBoard}>
                  <Dna size={13} aria-hidden="true" /> Open fusion board
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost btn-sm wb-clear-text-btn" onClick={clearFusion}>
                <X size={13} aria-hidden="true" /> Clear
              </button>
            </>
          ) : onOpenFusionBoard ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenFusionBoard}>
              <Dna size={13} aria-hidden="true" /> Open fusion board
            </button>
          ) : undefined}
        >
          {fusion ? (
            <>
              <div className="wb-fusion-top">
                <CreatureSprite name={fusion.name} sprite={fusion.sprite} klass={fusion.klass} size="lg" />
                <FusionSigil
                  primaryClass={creature.klass}
                  partnerClass={fusion.klass}
                  fused={fusion.id !== creature.id}
                  animateKey={`${slot.creatureId ?? ''}|${slot.fusionId ?? ''}`}
                  size={34}
                  className="wb-fusion-sigil"
                  label={`${creature.name} fused with ${fusion.name}`}
                />
                <div className="wb-fusion-info">
                  <div className="wb-creature-tags">
                    <ClassBadge klass={fusion.klass} />
                    <span className="wb-role-pill" title="The secondary fusion parent determines the creature's effective class.">sets {creature.name}’s class</span>
                    <span className="wb-sep" aria-hidden="true">·</span>
                    <span className="wb-creature-family">{fusionFamilyLine}</span>
                    {fusion.isNew2_0 ? <span className="wb-role-pill">New in 2.0</span> : null}
                  </div>
                  <p className="wb-note">
                    <Dna size={13} aria-hidden="true" />
                    <span>
                      Secondary partner · effective class {effectiveKlass || 'unknown'} · Fused trait {fusedName} · base stats averaged (rounded down).
                    </span>
                  </p>
                </div>
              </div>
              <TraitBox
                label="Fused trait"
                name={fusedName}
                text={fusedText}
                materialName={fusedMaterial}
                doesNotStack={!!fusionTrait?.doesNotStack}
                onSources={focusFused}
              />
            </>
          ) : (
            <div className="wb-prompt">
              <span className="wb-prompt-icon" aria-hidden="true"><Dna size={20} /></span>
              <div className="wb-prompt-body">
                <div className="wb-prompt-title">{fusionMissing ? 'Fusion partner not found' : 'No fusion partner yet'}</div>
                <p>
                  {fusionMissing
                    ? 'The fusion partner saved in this slot is not in this data snapshot. Choose another partner to restore the Fused trait.'
                    : 'Fuse with another creature to inherit its innate trait as this slot’s Fused trait.'}
                </p>
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => openPicker({ kind: 'fusion', slotIndex })}>
                <Dna size={14} aria-hidden="true" /> {fusionMissing ? 'Choose a new partner' : 'Choose fusion partner'}
              </button>
              {onOpenFusionBoard ? (
                <button type="button" className="btn btn-ghost" onClick={onOpenFusionBoard}>
                  Open fusion board
                </button>
              ) : null}
            </div>
          )}
          <p className="wb-footnote" title={data.rules.traitRules.fusion}>
            <Info size={13} aria-hidden="true" />
            <span>Keeps the primary’s name and race; the partner sets the class and Fused trait, and base stats average (rounded down).</span>
          </p>
        </Card>
      </section>

      {/* ================= 03 · Extra traits (collapsed summary on every viewport) ================= */}
      <CollapsibleSection
        anchor="traits"
        compact
        open={!!openSections.traits}
        onOpenChange={(v) => setSectionOpen('traits', v)}
        title="03 · Extra traits"
        meta={traitsMeta}
        errors={traitIssues.errors}
        warnings={traitIssues.warnings}
      >
        {traitsCard}
      </CollapsibleSection>

      {/* ================= 04 · Artifact ================= */}
      <CollapsibleSection
        anchor="artifact"
        compact={compact}
        open={!!openSections.artifact}
        onOpenChange={(v) => setSectionOpen('artifact', v)}
        title="04 · Artifact"
        meta={artMeta}
        errors={artifactIssues.errors}
        warnings={artifactIssues.warnings}
      >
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
      </CollapsibleSection>

      {/* ================= 05 · Spell Gems ================= */}
      <CollapsibleSection
        anchor="gems"
        compact={compact}
        open={!!openSections.gems}
        onOpenChange={(v) => setSectionOpen('gems', v)}
        title="05 · Spell Gems"
        meta={gemMeta}
        errors={gemIssues.errors}
        warnings={gemIssues.warnings}
      >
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
      </CollapsibleSection>

      {/* ================= 06 · Notes (collapsed summary on every viewport) ================= */}
      <CollapsibleSection
        anchor="notes"
        compact
        open={!!openSections.notes}
        onOpenChange={(v) => setSectionOpen('notes', v)}
        title="06 · Notes"
        meta={slot.notes.trim() ? 'Has notes' : 'Empty'}
      >
        <Card step="06" eyebrow="Notes" title="Slot notes">
          <label className="sr-only" htmlFor={`wb-slot-notes-${slot.id}`}>Slot notes for slot {number}</label>
          <textarea
            id={`wb-slot-notes-${slot.id}`}
            className="input wb-notes"
            rows={3}
            value={slot.notes}
            placeholder="Anything to remember for this slot — e.g. why an off-class gem is intentional, or which Relic the bearer should hold."
            onChange={(e) => patch((s) => ({ ...s, notes: e.target.value }))}
          />
          <p className="wb-footnote">
            <Info size={13} aria-hidden="true" />
            <span>Saved with this build. Notes are not read by Checks.</span>
          </p>
        </Card>
      </CollapsibleSection>
    </div>
  );
}
