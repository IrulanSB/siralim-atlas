import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  AlertTriangle, BookOpen, Check, ChevronDown, Footprints, HardHat, Hammer, Info, Lock, Plus, Shield, Sparkles, Sword, Swords,
  Trash2, Wand2, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type {
  AppData, ArtifactPlan, ArtifactSlotRule, DataIndexes, PartySlot, SourceClaim, ValidationIssue,
} from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import { NETHER_RARITY_CAP, NETHER_RARITY_SPELL_COST, NETHER_RARITY_TRAIT_COST } from '../../lib/maximize';
import { artifactCost, artifactSlotUnlocked, artifactTierRules, makeEmptyArtifact, netherSlotUnlocked } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { Stepper } from '../../components/ui';
import { BulkSweep, ForgeMark } from '../../components/Motion';
import { Accordion } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { InfoTip } from '../../components/InfoTip';
import { Card, SectionIssues, SourceChip } from './Card';
import { GlossaryTerm, GlossaryText, codexHref } from './glossary';
import { spellFocus, traitFocus } from './sources';
import type { MaxPulse, OpenPicker, OpenSources } from './types';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger, type ContextMenuEntry,
} from '../../components/ContextMenu';

const TYPE_ICONS: Record<string, LucideIcon> = {
  helmet: HardHat,
  sword: Sword,
  staff: Wand2,
  shield: Shield,
  boots: Footprints,
};

function clampTier(tier: number, maxTier: number): number {
  const n = Number.isFinite(tier) ? Math.round(tier) : 1;
  return Math.max(1, Math.min(maxTier, n));
}

/** Short, data-driven Stat Slot note (innate stat + socketed slots). */
function artifactStatSlotExplanation(data: AppData): string {
  const ar = data.rules.artifactRules;
  const tiers = data.rules.artifactSlots
    .filter((rule) => rule.type === 'stat')
    .map((rule) => rule.tier)
    .sort((a, b) => a - b);
  if (tiers.length > 0 && ar.statSlotsSocketable != null && ar.statSlotsTotal != null) {
    return `Innate stat + ${ar.statSlotsSocketable} socketed Stat Slots (tiers ${tiers.join(', ')}); Codex total ${ar.statSlotsTotal} includes the innate stat.`;
  }
  return ar.statSlotExplanation?.trim()
    || 'Innate stat plus socketed Stat Slots; the Codex total includes the innate stat.';
}

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------

function Picked({ name, badges, sub, text }: { name: string; badges?: ReactNode; sub?: string; text?: string }) {
  return (
    <>
      <div className="wb-picked-name">
        {name}
        {badges ? <span className="wb-picked-badges">{badges}</span> : null}
      </div>
      {sub ? <div className="wb-picked-sub">{sub}</div> : null}
      {text ? <p className="wb-picked-text"><GlossaryText text={text} iconSize={13} /></p> : null}
    </>
  );
}

interface ArtSlotRowProps {
  rule: ArtifactSlotRule;
  locked: boolean;
  hasValue: boolean;
  chooseLabel: string;
  onChoose?: () => void;
  onClear?: () => void;
  warningText?: string;
  /** Optional DOM anchor for Checks "Go to …" jumps (e.g. artifactTrait). */
  anchor?: string;
  /** Plays the one-shot unseal pop when this slot just unlocked. */
  unseal?: boolean;
  children: ReactNode;
}

function ArtSlotRow({ rule, locked, hasValue, chooseLabel, onChoose, onClear, warningText, anchor, unseal = false, children }: ArtSlotRowProps) {
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => {
    const items: ContextMenuEntry[] = [];
    if (onChoose) items.push(menuItem('change', hasValue ? 'Change…' : 'Choose…', onChoose));
    if (onChoose && onClear) items.push(menuSeparator('clear'));
    if (onClear) items.push(menuItem('clear', 'Clear', onClear, { danger: true, disabled: !hasValue }));
    return items;
  });
  return (
    <div
      className={`wb-artslot ${locked ? 'is-locked' : 'is-open'}${hasValue ? ' has-value' : ''}${locked && hasValue ? ' is-warn' : ''}`}
      data-wb-anchor={anchor}
      data-slot-type={rule.type}
      onContextMenu={trigger.onContextMenu}
      onPointerDown={trigger.onPointerDown}
      onClickCapture={trigger.onClickCapture}
      onKeyDown={trigger.onKeyDown}
    >
      {menu.menu}
      <div className="wb-artslot-rail">
        <span className="wb-artslot-label">{rule.label}</span>
        <span className={`wb-state ${locked ? 'is-locked' : 'is-open'}${unseal ? ' motion-unseal' : ''}`}>
          {locked ? <Lock size={11} aria-hidden="true" /> : <Check size={11} aria-hidden="true" />}
          {locked ? `Tier ${rule.tier}` : 'Open'}
        </span>
      </div>
      <div className="wb-artslot-main">
        {children}
        {warningText ? (
          <p className="wb-hint is-warn"><AlertTriangle size={12} aria-hidden="true" /> {warningText}</p>
        ) : null}
      </div>
      {onChoose ? (
        <div className="wb-artslot-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onChoose}>
            {hasValue ? 'Change' : chooseLabel}
          </button>
          {hasValue && onClear ? (
            <button
              type="button"
              className="icon-btn wb-clear-btn"
              onClick={onClear}
              aria-label={`Clear ${rule.label}`}
            >
              <X size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Artifact editor
// ---------------------------------------------------------------------------

export interface ArtifactEditorProps {
  slot: PartySlot;
  slotIndex: number;
  data: AppData;
  index: DataIndexes;
  patch: (updater: (slot: PartySlot) => PartySlot) => void;
  openPicker: OpenPicker;
  openSources: OpenSources;
  /** Issues already filtered to this slot (drives the header count / tick). */
  issues?: ValidationIssue[];
  onOpenChecks?: () => void;
  /** Route maximize actions through the WorkbenchPage (single snapshot, Undo toast/confirm). */
  onRequestMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  /** Switch the categories panel to its Nether category. */
  onOpenNetherTab?: () => void;
  /** One-shot pulse after a bulk maximize action so the affected sections play sweep feedback. */
  maxPulse?: MaxPulse | null;
}

export function ArtifactEditor({ slot, slotIndex, data, index, patch, openPicker, openSources, issues, onRequestMax, maxPulse, onOpenNetherTab }: ArtifactEditorProps) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [artifactSlotsOpen, setArtifactSlotsOpen] = useState(true);
  const [unlockFlash, setUnlockFlash] = useState<Set<string>>(() => new Set());
  const prevTierRef = useRef<number | null>(null);
  const prevExtraRef = useRef<boolean | null>(null);

  const art = slot.artifact;
  const rules = data.rules;
  const statSlotCopy = artifactStatSlotExplanation(data);
  const tierRules = artifactTierRules(data);
  const maxTier = tierRules.maxTier;
  const netherTier = tierRules.netherTier;
  const tier = clampTier(art.tier, maxTier);
  const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const TypeIcon = artType ? TYPE_ICONS[artType.id] ?? Shield : Hammer;
  const extraCost = rules.artifactCosts.extraUpgrade;
  const cost = artifactCost(tier, art.extraUpgrade, data);
  const canAddExtra = tier >= netherTier;
  const netherUnlocked = netherSlotUnlocked(tier, art.extraUpgrade, data);
  const netherRequirement = `Artifact tier ${netherTier}${tierRules.netherRequiresExtraUpgrade ? ' + post-50 upgrade' : ''}`;
  const issueErrors = (issues ?? []).filter((i) => i.severity === 'error').length;
  const issueWarnings = (issues ?? []).filter((i) => i.severity === 'warning').length;

  // Track tier/upgrade changes so newly unlocked slot rows can play the one-shot unseal pop.
  useEffect(() => {
    const prevTier = prevTierRef.current;
    const prevExtra = prevExtraRef.current;
    prevTierRef.current = tier;
    prevExtraRef.current = art.extraUpgrade;
    if (prevTier == null || prevExtra == null) return;
    if (prevTier === tier && prevExtra === art.extraUpgrade) return;
    const newlyUnlocked = rules.artifactSlots
      .filter((rule) => !artifactSlotUnlocked(rule, prevTier, prevExtra) && artifactSlotUnlocked(rule, tier, art.extraUpgrade))
      .map((rule) => rule.id);
    if (newlyUnlocked.length === 0) return;
    setUnlockFlash(new Set(newlyUnlocked));
    const timer = window.setTimeout(() => setUnlockFlash(new Set()), 720);
    return () => window.clearTimeout(timer);
  }, [tier, art.extraUpgrade, rules.artifactSlots]);

  const artifactPulseKey = maxPulse
    && (maxPulse.actionId === 'max-artifact-tiers' || maxPulse.actionId === 'max-artifact-complete')
    && (maxPulse.slotIndex == null || maxPulse.slotIndex === slotIndex)
    ? `${maxPulse.actionId}:${maxPulse.seq}`
    : null;

  const hasContent = !!art.typeId || art.tier > 1 || art.extraUpgrade || art.spellSlotId != null
    || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;

  // Collapsed "Artifact slots" summary: chosen names/counts stay visible without expanding the block.
  const chosenTraitName = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId)?.name ?? 'Unknown trait' : null;
  const chosenSpellName = art.spellSlotId ? index.spellById.get(art.spellSlotId)?.name ?? 'Unknown spell' : null;
  const filledStatCount = art.statSlots.filter(Boolean).length;
  const filledTrickCount = art.trickSlots.filter(Boolean).length;
  // Canonical Artifact field order everywhere: Stat Slots 1..n -> Trick Slots -> Trait Slot -> Spell Slot -> Nether Slot.
  const slotSummaryChips = [
    ...art.statSlots.map((id, i) => (id ? `Stat ${i + 1}: ${index.artModById.get(id)?.name ?? 'Unknown'}` : null)),
    ...art.trickSlots.map((id, i) => (id ? `Trick ${i + 1}: ${index.artModById.get(id)?.name ?? 'Unknown'}` : null)),
    chosenTraitName ? `Trait: ${chosenTraitName}` : null,
    chosenSpellName ? `Spell: ${chosenSpellName}` : null,
  ].filter((bit): bit is string => !!bit);
  const summaryStatBits = art.statSlots
    .map((id, i) => (id ? `Stat ${i + 1}: ${index.artModById.get(id)?.name ?? 'Unknown'}` : null))
    .filter(Boolean) as string[];
  const summaryTrickBits = art.trickSlots
    .map((id, i) => (id ? `Trick ${i + 1}: ${index.artModById.get(id)?.name ?? 'Unknown'}` : null))
    .filter(Boolean) as string[];
  const orderedSlotRules = [
    ...rules.artifactSlots.filter((r) => r.type === 'stat'),
    ...rules.artifactSlots.filter((r) => r.type === 'trick'),
    ...rules.artifactSlots.filter((r) => r.type === 'trait'),
    ...rules.artifactSlots.filter((r) => r.type === 'spell'),
    ...rules.artifactSlots.filter((r) => r.type === 'nether'),
  ];
  const summaryParts = [
    ...summaryStatBits.slice(0, 1),
    summaryStatBits.length > 1 ? `+${summaryStatBits.length - 1} stat${summaryStatBits.length - 1 === 1 ? '' : 's'}` : null,
    ...summaryTrickBits.slice(0, 1),
    summaryTrickBits.length > 1 ? `+${summaryTrickBits.length - 1} trick${summaryTrickBits.length - 1 === 1 ? '' : 's'}` : null,
    chosenTraitName ? `Trait: ${chosenTraitName}` : null,
    chosenSpellName ? `Spell: ${chosenSpellName}` : null,
  ].filter((bit): bit is string => !!bit);
  const openSlotCount = rules.artifactSlots.filter((r) => artifactSlotUnlocked(r, tier, art.extraUpgrade)).length;

  const netherTraitsChosen = slot.nether.traitIds.filter(Boolean).length;
  const netherSpellsChosen = slot.nether.spellIds.filter(Boolean).length;
  const netherExtraChosen = Math.max(0, Math.min(8, slot.nether.extraGemSlots || 0));
  const netherSummaryChips = slot.nether.enabled
    ? [`Rarity ${formatNumber(slot.nether.rarity)}`, 'On', ...(netherTraitsChosen ? [`${netherTraitsChosen} trait${netherTraitsChosen === 1 ? '' : 's'}`] : []), ...(netherSpellsChosen ? [`${netherSpellsChosen} spell${netherSpellsChosen === 1 ? '' : 's'}`] : []), ...(netherExtraChosen ? [`+${netherExtraChosen} gem`] : [])]
    : ['Off'];

  const updateArtifact = (updater: (a: ArtifactPlan) => ArtifactPlan) => {
    patch((s) => ({ ...s, artifact: updater(s.artifact) }));
  };
  const chooseType = (typeId: string) => updateArtifact((a) => ({ ...a, typeId }));
  const setTier = (next: number) => updateArtifact((a) => ({ ...a, tier: clampTier(next, maxTier) }));
  const setExtra = (checked: boolean) => updateArtifact((a) => ({ ...a, extraUpgrade: checked }));
  const setStat = (i: number, value: string | null) => updateArtifact((a) => ({
    ...a, statSlots: a.statSlots.map((v, k) => (k === i ? value : v)),
  }));
  const setTrick = (i: number, value: string | null) => updateArtifact((a) => ({
    ...a, trickSlots: a.trickSlots.map((v, k) => (k === i ? value : v)),
  }));
  const setArtifactSpell = (value: string | null) => updateArtifact((a) => ({ ...a, spellSlotId: value }));
  const setArtifactTrait = (value: string | null) => patch((s) => ({ ...s, artifactTraitId: value }));

  const removeArtifact = () => {
    setConfirmRemove(false);
    patch((s) => ({ ...s, artifact: makeEmptyArtifact(), artifactTraitId: null }));
  };

  // --- tier helpers ---
  const milestoneTiers = Array.from(new Set(
    rules.artifactSlots.filter((r) => r.type !== 'nether').map((r) => r.tier),
  )).sort((a, b) => a - b);
  // Milestone preset chips: 1, every slot unlock tier, and Max — deduped and sorted.
  const presetTiers = Array.from(new Set([1, ...milestoneTiers, maxTier]))
    .filter((t) => t >= 1 && t <= maxTier)
    .sort((a, b) => a - b);
  const tierLabel = (t: number) => `T${t}${t === maxTier ? ' · Max' : ''}`;
  const tierUnlockHint = (t: number): string => {
    const names = rules.artifactSlots.filter((r) => t >= r.tier).map((r) => r.label);
    const next = rules.artifactSlots.find((r) => r.type !== 'nether' && r.tier > t);
    if (names.length === 0) return next ? `Tier ${t} — next unlock: ${next.label} at tier ${next.tier}` : `Tier ${t}`;
    return `Tier ${t} — ${names.join(', ')}${next ? ` · next: ${next.label} at tier ${next.tier}` : ''}`;
  };
  const pct = ((tier - 1) / Math.max(1, maxTier - 1)) * 100;
  const nextUnlock = rules.artifactSlots.find((r) => r.type !== 'nether' && !artifactSlotUnlocked(r, tier, art.extraUpgrade));
  const tierHelper = nextUnlock
    ? `Next: ${nextUnlock.label} at tier ${nextUnlock.tier}`
    : (netherUnlocked ? 'Every slot unlocked.' : `Nether Slot: ${netherRequirement}`);
  const unlockedSlots = rules.artifactSlots.filter((r) => artifactSlotUnlocked(r, tier, art.extraUpgrade));
  const firstSlot = rules.artifactSlots.find((r) => r.type !== 'nether');

  // --- slot rows ---
  let statCursor = 0;
  let trickCursor = 0;
  const slotRows: ReactNode[] = orderedSlotRules.map((rule) => {
    const locked = !artifactSlotUnlocked(rule, tier, art.extraUpgrade);

    if (rule.type === 'stat') {
      const i = statCursor;
      statCursor += 1;
      const valueId = art.statSlots[i] ?? null;
      const mod = valueId ? index.artModById.get(valueId) ?? null : null;
      const choose = () => openPicker({ kind: 'stat', slotIndex, index: i });
      return (
        <ArtSlotRow
          key={rule.id}
          rule={rule}
          locked={locked}
          hasValue={!!valueId}
          chooseLabel="Choose"
          onChoose={choose}
          onClear={() => setStat(i, null)}
          unseal={unlockFlash.has(rule.id)}
          warningText={locked && valueId ? `Planned while locked (opens at tier ${rule.tier}). Checks flags it.` : undefined}
        >
          {valueId && mod ? (
            <Picked
              name={mod.name}
              badges={<SourceChip claims={mod.acquisition} />}
              sub={`${mod.materialName}${mod.stats.length ? ` · ${mod.stats.join(' / ')}` : ''}`}
              text={mod.text}
            />
          ) : valueId ? (
            <Picked name="Unknown material" sub="Not in this data snapshot" />
          ) : (
            <div className="wb-picked-empty">No stat material planned.</div>
          )}
        </ArtSlotRow>
      );
    }

    if (rule.type === 'trick') {
      const i = trickCursor;
      trickCursor += 1;
      const valueId = art.trickSlots[i] ?? null;
      const mod = valueId ? index.artModById.get(valueId) ?? null : null;
      const isGemTrick = mod?.key === 'SPELLGEMSLOTS';
      const choose = () => openPicker({ kind: 'trick', slotIndex, index: i });
      return (
        <ArtSlotRow
          key={rule.id}
          rule={rule}
          locked={locked}
          hasValue={!!valueId}
          chooseLabel="Choose"
          onChoose={choose}
          onClear={() => setTrick(i, null)}
          unseal={unlockFlash.has(rule.id)}
          warningText={locked && valueId ? `Planned while locked (opens at tier ${rule.tier}). Checks flags it.` : undefined}
        >
          {valueId && mod ? (
            <Picked
              name={mod.name}
              badges={(
                <>
                  <SourceChip claims={mod.acquisition} />
                  {isGemTrick ? <span className="mini-tag mini-gold">+1 Spell Gem slot</span> : null}
                </>
              )}
              sub={`Material · ${mod.materialName}`}
              text={mod.text}
            />
          ) : valueId ? (
            <Picked name="Unknown material" sub="Not in this data snapshot" />
          ) : (
            <div className="wb-picked-empty">No trick material planned.</div>
          )}
        </ArtSlotRow>
      );
    }

    if (rule.type === 'trait') {
      const valueId = slot.artifactTraitId;
      const trait = valueId ? index.traitById.get(valueId) ?? null : null;
      const choose = () => openPicker({ kind: 'artifactTrait', slotIndex });
      return (
        <ArtSlotRow
          key={rule.id}
          rule={rule}
          locked={locked}
          hasValue={!!valueId}
          chooseLabel="Choose"
          onChoose={choose}
          onClear={() => setArtifactTrait(null)}
          anchor="artifactTrait"
          unseal={unlockFlash.has(rule.id)}
          warningText={locked && valueId ? `Planned while locked (opens at tier ${rule.tier}). Checks flags it.` : undefined}
        >
          {valueId && trait ? (
            <Picked
              name={trait.name}
              badges={(
                <>
                  <SourceChip claims={trait.acquisition} />
                  {trait.doesNotStack ? <span className="mini-tag mini-warning">Does not stack</span> : null}
                </>
              )}
              sub={`Material · ${trait.materialName || 'not documented'}`}
              text={trait.text}
            />
          ) : valueId ? (
            <Picked name="Unknown trait" sub="Not in this data snapshot" />
          ) : (
            <div className="wb-picked-empty">
              No trait planned.{locked ? ' Socket the trait material once this slot unlocks.' : ''}
            </div>
          )}
        </ArtSlotRow>
      );
    }

    if (rule.type === 'spell') {
      const valueId = art.spellSlotId;
      const spell = valueId ? index.spellById.get(valueId) ?? null : null;
      const choose = () => openPicker({ kind: 'artifactSpell', slotIndex });
      return (
        <ArtSlotRow
          key={rule.id}
          rule={rule}
          locked={locked}
          hasValue={!!valueId}
          chooseLabel="Choose"
          onChoose={choose}
          onClear={() => setArtifactSpell(null)}
          unseal={unlockFlash.has(rule.id)}
          warningText={locked && valueId ? `Planned while locked (opens at tier ${rule.tier}). Checks flags it.` : undefined}
        >
          {valueId && spell ? (
            <Picked
              name={spell.name}
              badges={(
                <>
                  <SourceChip claims={spell.acquisition} />
                  {spell.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
                </>
              )}
              sub={`${spell.klass || 'Unknown class'} · ${spell.charges ?? '?'} charges · gem tier and properties ignored`}
              text={spell.text}
            />
          ) : valueId ? (
            <Picked name="Unknown spell" sub="Not in this data snapshot" />
          ) : (
            <div className="wb-picked-empty">No spell planned for the Artifact Spell Slot.</div>
          )}
        </ArtSlotRow>
      );
    }

    // Nether slot summary row — editing happens in the Nether Stone tab/panel.
    const nether = slot.nether;
    const netherSpells = nether.spellIds.filter(Boolean).length;
    return (
      <ArtSlotRow
        key={rule.id}
        rule={rule}
        locked={locked}
        hasValue={nether.enabled}
        chooseLabel=""
        unseal={unlockFlash.has(rule.id)}
        warningText={nether.enabled && locked ? `Blueprint on while locked — needs ${netherRequirement}. Checks flags it.` : undefined}
      >
        {nether.enabled ? (
          <>
            <div className="wb-picked-name">
              Nether Stone blueprint
              <span className="mini-tag mini-violet">Rarity {formatNumber(nether.rarity)}</span>
            </div>
            <div className="wb-picked-sub">
              {netherTraitsChosen} trait{netherTraitsChosen === 1 ? '' : 's'} · {netherSpells} spell{netherSpells === 1 ? '' : 's'} · +{netherExtraChosen} Spell Gem slot{netherExtraChosen === 1 ? '' : 's'}
            </div>
          </>
        ) : (
          <div className="wb-picked-empty">
            {locked ? 'Nothing planned — planning is allowed before the slot unlocks.' : 'Nothing planned — open Nether.'}
          </div>
        )}
        <div className="wb-artslot-jump">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenNetherTab?.()}>
            {nether.enabled ? 'Edit blueprint' : 'Open Nether'} <ChevronDown size={13} aria-hidden="true" />
          </button>
        </div>
      </ArtSlotRow>
    );
  });

  return (
    <Card
      anchor="artifact"
      title="Artifact"
      meta={(
        <span className="wb-sec-head-meta">
          <span className="wb-sec-meta">Forge tier {tier}</span>
          <SectionIssues errors={issueErrors} warnings={issueWarnings} label="the Artifact section" />
        </span>
      )}
    >
      {/* --- Summary row --- */}
      <div className="wb-art-summary">
        <span className="wb-forge">
          <ForgeMark tier={tier} size={42} className="wb-art-forge" />
        </span>
        <div className="wb-art-main">
          <div className="wb-art-title">
            <span className="wb-art-type-ico" aria-hidden="true"><TypeIcon size={15} /></span>
            <span>{artType?.name ?? 'No artifact type'}</span>
            <GlossaryTerm term="artifact-tier" variant="chip" className="wb-tier-term">Tier {tier}</GlossaryTerm>
            {art.extraUpgrade ? <span className="wb-art-tag is-post">post-{netherTier}</span> : null}
          </div>
          <div className="wb-art-sub">
            {summaryParts.length > 0
              ? summaryParts.join(' · ')
              : 'No slots chosen yet — open Artifact slots to plan.'}
          </div>
        </div>
        <InfoTip
          plain
          variant="dialog"
          hoverOpen
          placement="top"
          triggerClassName="wb-cost-pill"
          label={`Artifact cost: ${formatNumber(cost.total)} Brimstone — how the cost works and where Brimstone comes from`}
          title="Artifact cost & Brimstone"
          content={(
            <span className="wb-cost-info">
              <p>
                <b>{formatNumber(cost.total)} Brimstone</b> covers crafting ({formatNumber(cost.tierCost)} at tier {tier}){art.extraUpgrade ? ` plus the post-${netherTier} upgrade (${formatNumber(cost.extraUpgrade)})` : ''}.
                {' '}Tier upgrades are step-priced: T1 → {maxTier} totals {formatNumber(rules.artifactCosts.cumulativeTo50)}; the post-{netherTier} upgrade adds {formatNumber(rules.artifactCosts.extraUpgrade)}.
              </p>
              <p>
                Brimstone is the {data.reference.guilds.find((g) => g.currency.toLowerCase() === 'brimstone')?.name ?? 'Chaos Guild'} currency. Craft and upgrade Artifacts at the Blacksmith.
              </p>
              <a className="wb-gloss-link" href={codexHref('brimstone')}>Open in Codex →</a>
            </span>
          )}
        >
          <GameIcon kind="resource" id="brimstone" size={15} decorative />
          <span>
            <strong key={`cost-${cost.total}-${art.extraUpgrade}`} className="motion-tier-pop wb-cost-num">{formatNumber(cost.total)}</strong>
            <small>Brimstone</small>
          </span>
        </InfoTip>
        {hasContent ? (
          <div className="wb-art-remove">
            {confirmRemove ? (
              <>
                <span className="wb-confirm-text">Remove this artifact plan{slot.nether.enabled ? ' (Nether blueprint kept and flagged)' : ''}?</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmRemove(false)}>Keep</button>
                <button type="button" className="btn btn-danger btn-sm" onClick={removeArtifact}>
                  <Trash2 size={13} aria-hidden="true" /> Remove
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm wb-remove-btn" onClick={() => setConfirmRemove(true)}>
                <Trash2 size={13} aria-hidden="true" /> Remove artifact
              </button>
            )}
          </div>
        ) : null}
      </div>

      {/* --- Artifact slots accordion --- */}
      <div className="wb-acc-wrap" data-acc="artifactSlots">
        <Accordion
          title="Artifact slots"
          icon={<Sparkles size={14} aria-hidden="true" />}
          meta={(
            <span className="wb-acc-chips">
              {slotSummaryChips.length > 0
                ? slotSummaryChips.map((chip) => <span key={chip} className="wb-acc-chip">{chip}</span>)
                : <span className="wb-acc-chip is-muted">None chosen yet</span>}
              <span className="wb-acc-chip is-count">{rules.artifactSlots.length} slots · {openSlotCount} open</span>
            </span>
          )}
          open={artifactSlotsOpen}
          onOpenChange={setArtifactSlotsOpen}
          className="wb-artslots-acc"
        >
          {/* Type */}
          <div className="wb-art-head">
            <h4 className="wb-subhead"><Hammer size={14} aria-hidden="true" /> Artifact type</h4>
          </div>
          <div className="wb-type-grid" role="group" aria-label="Artifact type">
            {rules.artifactTypes.map((t) => {
              const Icon = TYPE_ICONS[t.id] ?? Shield;
              const selected = art.typeId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`wb-type${selected ? ' is-active' : ''}`}
                  aria-pressed={selected}
                  aria-label={`${t.name} — ${t.note}`}
                  onClick={() => chooseType(t.id)}
                >
                  <span className="wb-type-top">
                    <span className="wb-type-icon" aria-hidden="true"><Icon size={18} /></span>
                    {selected ? <span className="wb-type-check" aria-hidden="true"><Check size={12} /></span> : null}
                  </span>
                  <span className="wb-type-name">{t.name}</span>
                  <span className="wb-type-stat">{t.stat}</span>
                  <span className="wb-type-proc">{t.proc}% on {t.trigger.toLowerCase()}</span>
                </button>
              );
            })}
          </div>
          <p className="wb-note">
            {artType ? <Swords size={13} aria-hidden="true" /> : <Info size={13} aria-hidden="true" />}
            <span className={artType ? undefined : 'muted'}>
              {artType ? artType.note : 'Choose a type to set the Artifact’s base stat and Spell Slot trigger.'}
            </span>
          </p>

          <hr className="wb-rule" />

          {/* Tier + cost */}
          <div className="wb-subhead-row">
            <h4 className="wb-subhead"><Hammer size={14} aria-hidden="true" /> Artifact tier</h4>
            <div key={`tier-${tier}`} className="wb-tier-display motion-forge-sweep" aria-live="polite">
              <span key={`tier-pop-${tier}`} className="wb-tier-big motion-tier-pop">{tier}</span>
              <span className="wb-tier-of">/ {maxTier}</span>
            </div>
          </div>

          <div className="wb-tier-flex">
            <div className="wb-tier-controls">
              <input
                type="range"
                className="wb-range"
                min={1}
                max={maxTier}
                step={1}
                value={tier}
                onChange={(e) => setTier(Number(e.target.value))}
                aria-label="Artifact tier"
                style={{ '--wb-pct': `${pct}%` } as CSSProperties}
              />
              <div className="wb-tier-ticks" aria-hidden="true">
                {milestoneTiers.map((t) => (
                  <span
                    key={t}
                    className={`wb-tick${tier >= t ? ' is-past' : ''}`}
                    style={{ left: `${((t - 1) / Math.max(1, maxTier - 1)) * 100}%` }}
                  >
                    <i />T{t}
                  </span>
                ))}
              </div>
              <div className="wb-tier-row">
                <Stepper value={tier} min={1} max={maxTier} onChange={setTier} ariaLabel="Artifact tier" />
                <span className="wb-tier-helper">{tierHelper}</span>
              </div>
              <div className="wb-tier-presets" role="group" aria-label="Artifact tier presets">
                {presetTiers.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`chip wb-preset-chip${tier === t ? ' is-active' : ''}`}
                    aria-pressed={tier === t}
                    aria-label={`${tierLabel(t)} — ${tierUnlockHint(t)}`}
                    onClick={() => setTier(t)}
                  >
                    {tierLabel(t)}
                  </button>
                ))}
                <button
                  type="button"
                  className={`chip wb-preset-chip wb-preset-complete motion-press${tier >= maxTier && art.extraUpgrade ? ' is-active' : ''}`}
                  onClick={() => onRequestMax?.('max-artifact-complete', slotIndex)}
                  disabled={!onRequestMax || (tier >= maxTier && art.extraUpgrade)}
                  aria-label={`Set Artifact to tier ${maxTier} plus the post-${netherTier} upgrade (${formatNumber(extraCost)} Brimstone, confirms cost first)`}
                >
                  T{maxTier} + post-{netherTier}
                </button>
              </div>
            </div>

            <div className="wb-cost-breakdown" role="group" aria-label="Artifact Brimstone cost">
              <div className="wb-cost-row">
                <span>Tier {tier} · craft + upgrades</span>
                <strong>{formatNumber(cost.tierCost)}</strong>
              </div>
              {art.extraUpgrade ? (
                <div className="wb-cost-row">
                  <span>Post-{netherTier} upgrade</span>
                  <strong>+{formatNumber(cost.extraUpgrade)}</strong>
                </div>
              ) : null}
              <div className="wb-cost-row is-total">
                <span>Total Brimstone</span>
                <strong>{formatNumber(cost.total)}</strong>
              </div>
            </div>
          </div>

          {/* Post-50 upgrade */}
          <label className={`wb-toggle${canAddExtra ? '' : ' is-disabled'}`}>
            <input
              type="checkbox"
              checked={art.extraUpgrade}
              disabled={!canAddExtra}
              onChange={(e) => setExtra(e.target.checked)}
            />
            <span className="wb-toggle-box" aria-hidden="true"><Check size={13} /></span>
            <span className="wb-toggle-text">
              <span className="wb-toggle-title">Post-50 upgrade — unlock the Nether Slot</span>
              <span className="wb-toggle-sub">
                +{formatNumber(extraCost)} Brimstone{canAddExtra ? ' · does not raise the tier' : ` · set tier to ${netherTier} to enable`}
              </span>
            </span>
          </label>

          {art.extraUpgrade && !canAddExtra ? (
            <p className="wb-hint is-warn" role="status">
              <AlertTriangle size={13} aria-hidden="true" />
              Upgrade on while the Artifact is tier {tier} — raise it to tier {netherTier} or turn the upgrade off. Checks flags this; nothing was cleared.
            </p>
          ) : null}

          <div className="wb-unlocked">
            <span className="wb-unlocked-label">Open at this tier</span>
            <div className="wb-unlocked-chips">
              {unlockedSlots.length > 0 ? (
                unlockedSlots.map((s) => (
                  <span key={s.id} className="chip wb-unlocked-chip">{s.label}</span>
                ))
              ) : (
                <span className="wb-unlocked-none">
                  None yet{firstSlot ? ` — ${firstSlot.label} opens at tier ${firstSlot.tier}` : ''}.
                </span>
              )}
            </div>
          </div>

          <hr className="wb-rule" />

          <p className="wb-footnote">
            <Info size={13} aria-hidden="true" />
            <span>{statSlotCopy}</span>
          </p>
          <BulkSweep as="div" triggerKey={artifactPulseKey} className="wb-artslots-sweep">
            <div className="wb-artslots">{slotRows}</div>
          </BulkSweep>
          <p className="wb-footnote">
            <Info size={13} aria-hidden="true" />
            <span>{rules.artifactRules.unsocketing} Lowering the tier keeps slots with a warning until cleared or raised again.</span>
          </p>
        </Accordion>
      </div>

    </Card>
  );
}
