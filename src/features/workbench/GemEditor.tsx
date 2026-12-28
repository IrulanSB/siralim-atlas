import { useState } from 'react';
import { AlertTriangle, BookOpen, Copy, Gem, Info, Lock, RotateCcw, Search, Trash2, X } from 'lucide-react';
import type { AppData, Build, DataIndexes, GemPlan, PartySlot, ValidationIssue } from '../../lib/types';
import { propSlotsForTier } from '../../lib/build';
import { gemPropertyDescription } from '../../data/propertyDescriptions';
import {
  GemPropertyCombobox, gemPropertyCapacityHint, nextOpenPropertySlot,
} from './GemPropertyCombobox';
import { clampManualGemSlotBonus, creatureGemCapacity, MANUAL_GEM_SLOT_CAP, normalizeManualGemSlotBonus } from '../../lib/gems';
import { formatNumber } from '../../lib/format';
import { formulaCodexHref } from '../../lib/formulaCodex';
import { Stepper } from '../../components/ui';
import { InfoTip } from '../../components/InfoTip';
import { BulkSweep, GemFacets } from '../../components/Motion';
import { Accordion } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { Card, SectionIssues } from './Card';
import { GlossaryTerm, GlossaryText } from './glossary';
import { propFocus, spellFocus } from './sources';
import type { OpenPicker, OpenSources } from './types';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger,
} from '../../components/ContextMenu';

const FALLBACK_PROPERTY_TIERS = [5, 10, 15];

function isUnknownMaterial(name: string | null | undefined): boolean {
  return !name || /not documented/i.test(name);
}

interface GemCardProps {
  gem: GemPlan;
  gi: number;
  totalSlots: number;
  slotIndex: number;
  slotGems: readonly GemPlan[];
  creatureName: string | null;
  data: AppData;
  index: DataIndexes;
  propertyTiers: number[];
  onSpell: (gi: number, spellId: string | null) => void;
  onTier: (gi: number, tier: number) => void;
  onProp: (gi: number, propIndex: number, propId: string | null) => void;
  onDuplicate?: (gi: number) => void;
  onReset?: (gi: number) => void;
  onRemove?: (gi: number) => void;
  overCapacity?: boolean;
  openPicker: OpenPicker;
  openSources: OpenSources;
}

function GemCard({
  gem, gi, totalSlots, slotIndex, slotGems, creatureName, data, index, propertyTiers, onSpell, onTier, onProp, onDuplicate, onReset, onRemove, overCapacity = false, openPicker, openSources,
}: GemCardProps) {
  const [propPicker, setPropPicker] = useState<{ mode: 'add' } | { mode: 'change'; index: number } | null>(null);
  const maxTier = data.rules.spellGemRules.maxTier || 15;
  const tier = Math.max(1, Math.min(maxTier, Math.round(gem.tier || 1)));
  const openProps = propSlotsForTier(tier);
  const nextOpenProp = nextOpenPropertySlot(gem, openProps);
  const capacityHint = gemPropertyCapacityHint(openProps, propertyTiers);
  const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
  const milestone = (i: number) => propertyTiers[i] ?? FALLBACK_PROPERTY_TIERS[i] ?? (i + 1) * 5;
  const hasValue = !!gem.spellId;
  const gemHasContent = hasValue || tier > 1 || gem.propertyIds.some(Boolean);
  const canRemove = !!onRemove && (gemHasContent || overCapacity);
  const chosenPropNames = gem.propertyIds
    .map((pid) => (pid ? index.gemPropById.get(pid)?.name ?? 'Unknown property' : null))
    .filter((name): name is string => !!name);
  const propSummary = chosenPropNames.length > 0 ? chosenPropNames.join(' · ') : 'No properties chosen';
  // Gem tier presets: 1 plus each property-unlock tier, capped at maxTier, deduped + sorted.
  const tierPresets = Array.from(new Set([1, ...propertyTiers.filter((t) => t <= maxTier), maxTier]))
    .filter((t) => t >= 1 && t <= maxTier)
    .sort((a, b) => a - b);

  const openSpellPicker = () => openPicker({ kind: 'gemSpell', slotIndex, gemIndex: gi });
  const gemMenu = useContextMenu();
  const gemTrigger = useContextMenuTrigger(gemMenu, () => [
    menuItem('change-spell', hasValue ? 'Change spell…' : 'Choose spell…', openSpellPicker),
    menuItem('clear-spell', 'Clear spell', () => onSpell(gi, null), { disabled: !hasValue }),
    menuSeparator('gem'),
    menuItem('reset-gem', 'Reset gem', () => onReset?.(gi), { disabled: !onReset || overCapacity, danger: true }),
    menuItem('remove-gem', 'Remove gem', () => onRemove?.(gi), { disabled: !canRemove, danger: true }),
  ]);

  return (
    <article
      className={`wb-gem${hasValue ? ' has-spell' : ' is-empty'}${overCapacity ? ' is-over-capacity' : ''}`}
      data-gem-index={gi}
      onContextMenu={gemTrigger.onContextMenu}
      onPointerDown={gemTrigger.onPointerDown}
      onClickCapture={gemTrigger.onClickCapture}
      onKeyDown={gemTrigger.onKeyDown}
    >
      {gemMenu.menu}
      <header className="wb-gem-head">
        <span className="wb-gem-facets-wrap">
          <GemFacets
            klass={spell?.klass}
            lit={openProps}
            max={3}
            animateKey={`${gem.spellId ?? 'empty'}:${tier}`}
            size={30}
            label={`Gem ${gi + 1} facets, ${openProps} unlocked property slot${openProps === 1 ? '' : 's'}`}
          />
        </span>
        <div className="wb-gem-id">
          <div className="wb-gem-name">
            <span className="wb-gem-no"><Gem size={12} aria-hidden="true" /> Gem {gi + 1}</span>
            <span className="wb-gem-sep" aria-hidden="true">·</span>
            <span className="wb-gem-spell">
              {spell?.klass ? <GameIcon kind="class" id={spell.klass} size={14} /> : null}
              {hasValue ? (spell?.name ?? 'Unknown spell') : 'Empty gem'}
            </span>
            {spell?.klass ? <span className="wb-gem-klass">{spell.klass}</span> : null}
            {spell?.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
            {overCapacity ? <span className="mini-tag mini-warning">Over capacity</span> : null}
          </div>
          <div className="wb-gem-meta">
            <GlossaryTerm term="spell-gem-tier">Tier {tier}</GlossaryTerm>
            {' · '}{spell ? `${spell.charges ?? '?'} charges` : 'no spell'} · {gi + 1} of {totalSlots}
          </div>
        </div>
        <span className="wb-gem-head-actions">
          {onDuplicate ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm wb-gem-act"
              onClick={() => onDuplicate(gi)}
              aria-label="Duplicate — add a copy of this gem as the next Spell Gem; past the slot count, Checks flags the overflow"
            >
              <Copy size={13} aria-hidden="true" /> Duplicate
            </button>
          ) : null}
          {onReset && !overCapacity ? (
            <button
              type="button"
              className="icon-btn wb-iconbtn-sm wb-clear-btn"
              onClick={() => onReset(gi)}
              aria-label={`Reset Gem ${gi + 1}`}
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          ) : null}
          {canRemove ? (
            <button
              type="button"
              className={`icon-btn wb-iconbtn-sm wb-gem-remove${overCapacity ? ' has-label' : ''}`}
              onClick={() => onRemove?.(gi)}
              aria-label={overCapacity ? `Remove extra Gem ${gi + 1} — over capacity` : `Remove Gem ${gi + 1}`}
            >
              <Trash2 size={14} aria-hidden="true" />
              {overCapacity ? <span>Remove</span> : null}
            </button>
          ) : null}
        </span>
      </header>

      <div className="wb-gem-body">
        {hasValue ? (
          <div className="wb-spellbox">
            <div className="wb-spellbox-main">
              {spell ? (
                <p className="wb-picked-text wb-gem-text"><GlossaryText text={spell.text} iconSize={13} /></p>
              ) : (
                <p className="wb-hint is-warn">
                  <AlertTriangle size={12} aria-hidden="true" /> Not found in this data snapshot. Clear it and choose again.
                </p>
              )}
            </div>
            <div className="wb-spellbox-actions">
              {spell ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm wb-src-btn"
                  onClick={() => openSources(spellFocus(`Gem ${gi + 1} spell`, spell, creatureName ? `for ${creatureName}` : undefined))}
                >
                  <BookOpen size={13} aria-hidden="true" /> Sources
                </button>
              ) : null}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'gemSpell', slotIndex, gemIndex: gi })}>
                Change
              </button>
              <button
                type="button"
                className="icon-btn wb-clear-btn"
                onClick={() => onSpell(gi, null)}
                aria-label={`Clear the spell in Gem ${gi + 1}`}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="wb-pickbtn wb-pickbtn-lg"
            onClick={() => openPicker({ kind: 'gemSpell', slotIndex, gemIndex: gi })}
          >
            <span className="wb-pickbtn-icon" aria-hidden="true"><Search size={16} /></span>
            <span className="wb-pickbtn-text">
              <strong>Choose a spell</strong>
              <span>Search {formatNumber(data.spells.length)} spells</span>
            </span>
          </button>
        )}

        <div className="wb-gemtier">
          <div className="wb-gemtier-row">
            <span className="wb-field-label" id={`wb-gemtier-${gi}`}>Gem tier</span>
            <Stepper
              value={tier}
              min={1}
              max={maxTier}
              onChange={(v) => onTier(gi, v)}
              ariaLabel={`Gem ${gi + 1} tier`}
            />
            <div className="wb-gemtier-presets" role="group" aria-label={`Gem ${gi + 1} tier presets`}>
              {tierPresets.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`chip wb-preset-chip${tier === t ? ' is-active' : ''}`}
                  aria-pressed={tier === t}
                  aria-label={`Tier ${t}${t > 1 ? ` — ${propSlotsForTier(t)} of 3 property slots open` : ' — no property slots yet'}`}
                  onClick={() => onTier(gi, t)}
                >
                  T{t}
                </button>
              ))}
            </div>
          </div>
          <p className={`wb-gemtier-status${openProps === 0 ? ' is-none' : ''}`}>
            <strong key={`tier-${tier}`} className="motion-tier-pop">Tier {tier}</strong>
            {' → '}
            {openProps === 0
              ? `no property slots open yet (first at tier ${milestone(0)})`
              : `${openProps} of 3 property slots open`}
          </p>
        </div>

        <div className="wb-gem-props">
          <Accordion
            title="Properties"
            icon={<Gem size={13} aria-hidden="true" />}
            meta={(
              <span className="wb-props-meta">
                <span className="wb-props-count">{openProps} of 3 open</span>
                <span className="wb-props-summary-text">{propSummary}</span>
              </span>
            )}
            defaultOpen={false}
            className="wb-gem-props-acc"
            headClassName="wb-gemprops-head"
          >
            <div className="wb-props-hint-row">
              <span className="wb-props-hint">{capacityHint}</span>
              {nextOpenProp < 0 && openProps > 0 ? (
                <span className="wb-props-hint is-full">All open slots filled</span>
              ) : null}
            </div>

            {gem.propertyIds.some(Boolean) ? (
              <div className="wb-gemp-chips" aria-label={`Selected properties for Gem ${gi + 1}`}>
                {gem.propertyIds.map((pid, pi) => {
                  if (!pid) return null;
                  const chosen = index.gemPropById.get(pid) ?? null;
                  const locked = pi >= openProps;
                  return (
                    <span className={`wb-gemp-chip${locked ? ' is-locked' : ''}`} key={pi} data-prop-slot={pi + 1}>
                      <span className="wb-gemp-chip-ico" aria-hidden="true">
                        {chosen ? <GameIcon kind="emblem" id={chosen.god} size={12} decorative /> : <Gem size={12} />}
                      </span>
                      <span className="wb-gemp-chip-slot">P{pi + 1}</span>
                      <span className="wb-gemp-chip-name">{chosen?.name ?? 'Unknown property'}</span>
                      {locked ? <Lock size={11} aria-hidden="true" /> : null}
                      <button
                        type="button"
                        className="wb-gemp-chip-x"
                        aria-label={`Remove ${chosen?.name ?? 'property'} from Gem ${gi + 1}`}
                        onClick={() => onProp(gi, pi, null)}
                      >
                        <X size={11} aria-hidden="true" />
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : null}

            <GemPropertyCombobox
              gem={gem}
              gi={gi}
              openProps={openProps}
              propertyTiers={propertyTiers}
              data={data}
              mode="add"
              slotGems={slotGems}
              open={propPicker?.mode === 'add'}
              onOpenChange={(next) => setPropPicker(next ? { mode: 'add' } : null)}
              onPick={(pi, propId) => onProp(gi, pi, propId)}
            />

            <div className="wb-props-list">
              {[0, 1, 2].map((pi) => {
                const enabled = pi < openProps;
                const ms = milestone(pi);
                const propId = gem.propertyIds[pi] ?? null;
                const prop = propId ? index.gemPropById.get(propId) ?? null : null;
                const unknown = prop ? isUnknownMaterial(prop.materialName) : false;
                const effect = prop ? gemPropertyDescription(prop).text : null;

                if (!enabled && !propId) {
                  return (
                    <div className="wb-prop is-locked" key={pi}>
                      <span className="wb-prop-no">P{pi + 1}</span>
                      <span className="wb-prop-locktext">
                        <Lock size={12} aria-hidden="true" /> Tier {ms} unlocks this property slot
                      </span>
                    </div>
                  );
                }

                if (!propId) {
                  return (
                    <div className="wb-prop-row is-on is-empty" key={pi}>
                      <div className="wb-prop-head">
                        <span className="wb-prop-no">P{pi + 1}</span>
                        <div className="wb-prop-title is-empty">No property chosen</div>
                      </div>
                      <div className="wb-prop-foot">
                        <span className="wb-prop-mat">Open at tier {ms}</span>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    className={`wb-prop-row ${enabled ? 'is-on' : 'is-locked is-warn'} has-value`}
                    key={pi}
                  >
                    <div className="wb-prop-head">
                      <span className="wb-prop-no">P{pi + 1}</span>
                      <div className="wb-prop-title">
                        {prop?.name ?? 'Unknown property'}
                        {unknown ? <span className="mini-tag">Unknown</span> : null}
                        {!enabled ? <span className="mini-tag mini-warning">Locked</span> : null}
                      </div>
                      {prop ? (
                        <div className="wb-prop-actions">
                          <button
                            type="button"
                            className="icon-btn wb-iconbtn-sm"
                            onClick={() => openSources(propFocus(`Gem ${gi + 1} · property ${pi + 1}`, prop))}
                            aria-label={`Sources for ${prop.name}`}
                          >
                            <BookOpen size={14} aria-hidden="true" />
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {effect ? <p className="wb-prop-text">{effect}</p> : null}
                    <div className="wb-prop-foot">
                      <span className="wb-prop-mat">
                        {prop
                          ? `${prop.materialName || 'Material not documented'}${prop.god ? ` · ${prop.god}` : ''}`
                          : 'Not in this data snapshot'}
                      </span>
                      <GemPropertyCombobox
                        gem={gem}
                        gi={gi}
                        openProps={openProps}
                        propertyTiers={propertyTiers}
                        data={data}
                        mode="change"
                        changeIndex={pi}
                        slotGems={slotGems}
                        open={propPicker?.mode === 'change' && propPicker.index === pi}
                        onOpenChange={(next) => setPropPicker(next ? { mode: 'change', index: pi } : null)}
                        onPick={(slot, nextPropId) => onProp(gi, slot, nextPropId)}
                      />
                    </div>

                    {!enabled && propId ? (
                      <p className="wb-hint is-warn">
                        <AlertTriangle size={12} aria-hidden="true" />
                        Tier {ms} unlocks this property slot; Checks flags it.
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </Accordion>
        </div>
      </div>
    </article>
  );
}

export interface GemEditorProps {
  build: Build;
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
  /** Duplicate a gem into the next free Spell Gem slot (respects the slot count). */
  onDuplicateGem?: (gi: number) => void;
  /** Reset a single gem to an empty tier-1 gem. */
  onResetGem?: (gi: number) => void;
  /** Remove a gem from this slot's list (quick delete; Undo restores it). */
  onRemoveGem?: (gi: number) => void;
  /** Remove every gem past the slot's gem capacity in one action (Undo restores them). */
  onRemoveExtraGems?: () => void;
  /** Reset every gem in this slot to empty tier-1 gems. */
  onResetGems?: () => void;
  /** Raise every gem that has a chosen spell in this slot to the gem tier cap. */
  onMaxGems?: () => void;
  /** One-shot sweep trigger after a bulk maximize action. */
  maxPulseKey?: string | number | null;
}

export function GemEditor({
  build, slot, slotIndex, data, index, patch, openPicker, openSources, issues,
  onDuplicateGem, onResetGem, onRemoveGem, onRemoveExtraGems, onResetGems, onMaxGems, maxPulseKey,
}: GemEditorProps) {
  const rules = data.rules.spellGemRules;
  const maxTier = rules.maxTier || 15;
  const propertyTiers = rules.propertyTiers && rules.propertyTiers.length ? rules.propertyTiers : FALLBACK_PROPERTY_TIERS;
  const anyGemDirty = slot.gems.some((g) => !!g.spellId || (g.tier || 1) > 1 || g.propertyIds.some(Boolean));
  const anyGemBelowMax = slot.gems.some((g) => !!g.spellId && (g.tier || 1) < maxTier);

  // Capacity comes from the central rule helper: base + Trick Slots + Nether + active perks/traits.
  const capacity = creatureGemCapacity(build, slotIndex, data, index);
  const base = capacity.base;
  const total = capacity.max;
  const manualSlots = clampManualGemSlotBonus(slot.gemSlotBonus);
  const bonusSources = capacity.sources.filter((s) => s.kind !== 'base' && s.active && s.value !== 0);
  const gems = slot.gems;
  const filled = gems.filter((g) => !!g.spellId).length;
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;

  const parts: string[] = [`${base} base`];
  for (const source of bonusSources) {
    parts.push(`${source.value > 0 ? '+' : ''}${source.value} ${source.label}`);
  }
  const gemIssueErrors = (issues ?? []).filter((i) => i.severity === 'error').length;
  const gemIssueWarnings = (issues ?? []).filter((i) => i.severity === 'warning').length;

  const setSpell = (gi: number, spellId: string | null) => {
    patch((s) => ({ ...s, gems: s.gems.map((g, k) => (k === gi ? { ...g, spellId } : g)) }));
  };
  const setTier = (gi: number, next: number) => {
    const tier = Math.max(1, Math.min(maxTier, Math.round(next)));
    patch((s) => ({ ...s, gems: s.gems.map((g, k) => (k === gi ? { ...g, tier } : g)) }));
  };
  // All three property slots are always stored; lowering the tier keeps them (Checks flags the mismatch).
  const setProp = (gi: number, pi: number, propId: string | null) => {
    patch((s) => ({
      ...s,
      gems: s.gems.map((g, k) => (k === gi
        ? { ...g, propertyIds: [0, 1, 2].map((j) => (j === pi ? propId : (g.propertyIds[j] ?? null))) }
        : g)),
    }));
  };
  const setManualSlots = (next: number) => {
    const bonus = normalizeManualGemSlotBonus(next);
    patch((s) => {
      if (bonus === undefined) {
        const { gemSlotBonus: _drop, ...rest } = s;
        return rest;
      }
      return { ...s, gemSlotBonus: bonus };
    });
  };

  return (
    <Card
      anchor="gems"
      title="Spell Gems"
      meta={(
        <span className="wb-sec-head-meta">
          <span className="wb-sec-meta">{filled}/{total} socketed{gems.length !== total ? ` · ${gems.length} listed` : ''}</span>
          <SectionIssues errors={gemIssueErrors} warnings={gemIssueWarnings} label="the Spell Gems section" />
        </span>
      )}
      actions={(
        <>
          {onMaxGems ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm wb-gem-maxall motion-press"
              onClick={onMaxGems}
              disabled={!anyGemBelowMax}
              aria-label={anyGemBelowMax
                ? `All gems → tier ${maxTier} — raise every gem with a chosen spell in this slot to tier ${maxTier}`
                : `All gems → tier ${maxTier} — no gem with a spell is below tier ${maxTier}`}
            >
              All gems → T{maxTier}
            </button>
          ) : null}
          {onResetGems ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm wb-gem-resetall"
              onClick={onResetGems}
              disabled={!anyGemDirty}
              aria-label="Reset gems — clear every spell, property and tier in this slot's Spell Gems"
            >
              <RotateCcw size={13} aria-hidden="true" /> Reset gems
            </button>
          ) : null}
        </>
      )}
    >
      <div className="wb-gems-explain" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Gem size={14} aria-hidden="true" />
        <span><strong>{total} Spell Gem slot{total === 1 ? '' : 's'}</strong> · {parts.join(' ')}</span>
        <a
          className="wb-how-link"
          href={formulaCodexHref('spell-gem-capacity')}
          aria-label="How Spell Gem slots are counted — open Codex Formulas"
        >
          How?
        </a>
        <span className="wb-gems-manual" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
          <span className="wb-field-label">Manual slots</span>
          <InfoTip
            label="Manual Spell Gem slots"
            content="Optional manual override for temporary or extra Spell Gem capacity sources the app does not model automatically (for example situational effects or Ethereal/temporary in-battle gems). Adds 0–8 slots to this creature only. Ethereal/temporary gems are never counted automatically."
          />
          <Stepper
            value={manualSlots}
            min={0}
            max={MANUAL_GEM_SLOT_CAP}
            onChange={setManualSlots}
            ariaLabel="Manual Spell Gem slots"
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setManualSlots(0)}
            disabled={manualSlots === 0}
            aria-label="Clear manual Spell Gem slots"
          >
            Clear
          </button>
        </span>
      </div>

      {gems.length > total ? (
        <div className="wb-hint is-warn wb-gem-overflow" role="status">
          <AlertTriangle size={13} aria-hidden="true" />
          <span>This slot lists {gems.length} gems, but only {total} Spell Gem slots are open. Checks reports the overflow.</span>
          {onRemoveExtraGems ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm wb-gem-remove-extra"
              onClick={onRemoveExtraGems}
              aria-label={`Remove extra — keep the first ${total} Spell Gem${total === 1 ? '' : 's'} in this slot`}
            >
              <Trash2 size={12} aria-hidden="true" /> Remove extra
            </button>
          ) : null}
        </div>
      ) : null}
      {gems.length < total ? (
        <p className="wb-hint" role="status">
          <Info size={13} aria-hidden="true" />
          {total - gems.length} more Spell Gem slot{total - gems.length === 1 ? '' : 's'} will appear on the next change to this slot.
        </p>
      ) : null}

      <BulkSweep as="div" triggerKey={maxPulseKey} className="wb-gems-sweep">
        <div className="wb-gems-list">
          {gems.map((gem, gi) => (
            <GemCard
              key={gi}
              gem={gem}
              gi={gi}
              totalSlots={total}
              slotIndex={slotIndex}
              slotGems={gems}
              creatureName={creature?.name ?? null}
              data={data}
              index={index}
              propertyTiers={propertyTiers}
              onSpell={setSpell}
              onTier={setTier}
              onProp={setProp}
              onDuplicate={onDuplicateGem}
              onReset={onResetGem}
              onRemove={onRemoveGem}
              overCapacity={gi >= total}
              openPicker={openPicker}
              openSources={openSources}
            />
          ))}
        </div>
      </BulkSweep>

      <p className="wb-footnote">
        <Info size={13} aria-hidden="true" />
        <span>Duplicate and off-class gems are warnings only.</span>
      </p>
    </Card>
  );
}
