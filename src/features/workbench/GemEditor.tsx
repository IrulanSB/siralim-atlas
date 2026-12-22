import { AlertTriangle, BookOpen, ChevronDown, Copy, Gem, Info, Lock, Plus, RotateCcw, Search, X } from 'lucide-react';
import type { AppData, DataIndexes, GemPlan, PartySlot, ValidationIssue } from '../../lib/types';
import { defaultGemSlots, extraGemSlots, gemSlotCount, propSlotsForTier } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { Stepper } from '../../components/ui';
import { BulkSweep, GemFacets } from '../../components/Motion';
import { Accordion } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { renderStatusText } from '../../lib/statusText';
import { Card, SectionIssues } from './Card';
import { propFocus, spellFocus } from './sources';
import type { OpenPicker, OpenSources } from './types';

const FALLBACK_PROPERTY_TIERS = [5, 10, 15];

function isUnknownMaterial(name: string | null | undefined): boolean {
  return !name || /not documented/i.test(name);
}

interface GemCardProps {
  gem: GemPlan;
  gi: number;
  totalSlots: number;
  slotIndex: number;
  creatureName: string | null;
  data: AppData;
  index: DataIndexes;
  propertyTiers: number[];
  onSpell: (gi: number, spellId: string | null) => void;
  onTier: (gi: number, tier: number) => void;
  onProp: (gi: number, propIndex: number, propId: string | null) => void;
  onDuplicate?: (gi: number) => void;
  onReset?: (gi: number) => void;
  openPicker: OpenPicker;
  openSources: OpenSources;
}

function GemCard({
  gem, gi, totalSlots, slotIndex, creatureName, data, index, propertyTiers, onSpell, onTier, onProp, onDuplicate, onReset, openPicker, openSources,
}: GemCardProps) {
  const maxTier = data.rules.spellGemRules.maxTier || 15;
  const tier = Math.max(1, Math.min(maxTier, Math.round(gem.tier || 1)));
  const openProps = propSlotsForTier(tier);
  const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
  const milestone = (i: number) => propertyTiers[i] ?? FALLBACK_PROPERTY_TIERS[i] ?? (i + 1) * 5;
  const hasValue = !!gem.spellId;
  const chosenPropNames = gem.propertyIds
    .map((pid) => (pid ? index.gemPropById.get(pid)?.name ?? 'Unknown property' : null))
    .filter((name): name is string => !!name);
  const propSummary = chosenPropNames.length > 0 ? chosenPropNames.join(' · ') : 'No properties chosen';
  // Gem tier presets: 1 plus each property-unlock tier, capped at maxTier, deduped + sorted.
  const tierPresets = Array.from(new Set([1, ...propertyTiers.filter((t) => t <= maxTier), maxTier]))
    .filter((t) => t >= 1 && t <= maxTier)
    .sort((a, b) => a - b);

  return (
    <article className={`wb-gem${hasValue ? ' has-spell' : ' is-empty'}`} data-gem-index={gi}>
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
          </div>
          <div className="wb-gem-meta">
            Tier {tier} · {spell ? `${spell.charges ?? '?'} charges` : 'no spell'} · {gi + 1} of {totalSlots}
          </div>
        </div>
        <span className="wb-gem-head-actions">
          {onDuplicate ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm wb-gem-act"
              onClick={() => onDuplicate(gi)}
              title="Add a copy of this gem as the next Spell Gem; past the slot count, Checks flags the overflow"
            >
              <Copy size={13} aria-hidden="true" /> Duplicate
            </button>
          ) : null}
          {onReset ? (
            <button
              type="button"
              className="icon-btn wb-iconbtn-sm wb-clear-btn"
              onClick={() => onReset(gi)}
              aria-label={`Reset Gem ${gi + 1}`}
              title="Reset this gem (clear spell, tier and properties)"
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      </header>

      <div className="wb-gem-body">
        {hasValue ? (
          <div className="wb-spellbox">
            <div className="wb-spellbox-main">
              {spell ? (
                <p className="wb-picked-text wb-gem-text">{renderStatusText(spell.text, { iconSize: 13 })}</p>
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
                title="Clear spell"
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
                  title={`Tier ${t}${t > 1 ? ` — ${propSlotsForTier(t)} of 3 property slots open` : ' — no property slots yet'}`}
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
                <span className="wb-props-summary-text" title={propSummary}>{propSummary}</span>
              </span>
            )}
            defaultOpen={false}
            className="wb-gem-props-acc"
            headClassName="wb-gemprops-head"
          >
            <div className="wb-props-list">
              {[0, 1, 2].map((pi) => {
                const enabled = pi < openProps;
                const ms = milestone(pi);
                const propId = gem.propertyIds[pi] ?? null;
                const prop = propId ? index.gemPropById.get(propId) ?? null : null;
                const unknown = prop ? isUnknownMaterial(prop.materialName) : false;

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

                return (
                  <div
                    className={`wb-prop-row ${enabled ? 'is-on' : 'is-locked is-warn'}${propId ? ' has-value' : ' is-empty'}`}
                    key={pi}
                  >
                    <div className="wb-prop-head">
                      <span className="wb-prop-no">P{pi + 1}</span>
                      {propId ? (
                        <div className="wb-prop-title">
                          {prop?.name ?? 'Unknown property'}
                          {unknown ? <span className="mini-tag">Unknown</span> : null}
                          {!enabled ? <span className="mini-tag mini-warning">Locked</span> : null}
                        </div>
                      ) : (
                        <div className="wb-prop-title is-empty">No property chosen</div>
                      )}
                      {propId ? (
                        <div className="wb-prop-actions">
                          {prop ? (
                            <button
                              type="button"
                              className="icon-btn wb-iconbtn-sm"
                              onClick={() => openSources(propFocus(`Gem ${gi + 1} · property ${pi + 1}`, prop))}
                              aria-label={`Sources for ${prop.name}`}
                              title="Sources"
                            >
                              <BookOpen size={14} aria-hidden="true" />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="icon-btn wb-iconbtn-sm wb-clear-btn"
                            onClick={() => onProp(gi, pi, null)}
                            aria-label={`Clear property ${pi + 1} in Gem ${gi + 1}`}
                            title="Clear property"
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {propId ? (
                      <>
                        {prop?.text ? <p className="wb-prop-text">{renderStatusText(prop.text, { iconSize: 13 })}</p> : null}
                        <div className="wb-prop-foot">
                          <span className="wb-prop-mat">
                            {prop ? (prop.materialName || 'Material not documented') : 'Not in this data snapshot'}
                          </span>
                          <button
                            type="button"
                            className="link-btn wb-prop-change"
                            onClick={() => openPicker({ kind: 'gemProp', slotIndex, gemIndex: gi, propIndex: pi })}
                          >
                            Change
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="wb-prop-foot">
                        <span className="wb-prop-mat">Opened at tier {ms}</span>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openPicker({ kind: 'gemProp', slotIndex, gemIndex: gi, propIndex: pi })}
                        >
                          <Plus size={13} aria-hidden="true" /> Choose property
                        </button>
                      </div>
                    )}

                    {!enabled && propId ? (
                      <p className="wb-hint is-warn">
                        <AlertTriangle size={12} aria-hidden="true" />
                        Tier {ms} unlocks this property slot. It stays selected while locked; Checks flags it until the tier is raised or the property is cleared.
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
  /** Reset every gem in this slot to empty tier-1 gems. */
  onResetGems?: () => void;
  /** Raise every gem that has a chosen spell in this slot to the gem tier cap. */
  onMaxGems?: () => void;
  /** One-shot sweep trigger after a bulk maximize action. */
  maxPulseKey?: string | number | null;
}

export function GemEditor({
  slot, slotIndex, data, index, patch, openPicker, openSources, issues,
  onDuplicateGem, onResetGem, onResetGems, onMaxGems, maxPulseKey,
}: GemEditorProps) {
  const rules = data.rules.spellGemRules;
  const maxTier = rules.maxTier || 15;
  const propertyTiers = rules.propertyTiers && rules.propertyTiers.length ? rules.propertyTiers : FALLBACK_PROPERTY_TIERS;
  const anyGemDirty = slot.gems.some((g) => !!g.spellId || (g.tier || 1) > 1 || g.propertyIds.some(Boolean));
  const anyGemBelowMax = slot.gems.some((g) => !!g.spellId && (g.tier || 1) < maxTier);

  // Slot-count breakdown: base + "Spell Gem Slots" trick materials + Nether Stone.
  const base = defaultGemSlots(data);
  const trickExtra = extraGemSlots({ ...slot, nether: { ...slot.nether, enabled: false } }, index);
  const netherExtra = slot.nether.enabled ? Math.max(0, Math.min(8, slot.nether.extraGemSlots || 0)) : 0;
  const total = gemSlotCount(slot, data, index);
  const gems = slot.gems;
  const filled = gems.filter((g) => !!g.spellId).length;
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;

  const parts: string[] = [`${base} base`];
  if (trickExtra > 0) parts.push(`+ ${trickExtra} from Spell Gem Slots trick material${trickExtra === 1 ? '' : 's'}`);
  if (netherExtra > 0) parts.push(`+ ${netherExtra} from the Nether Stone`);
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

  return (
    <Card
      step="05"
      anchor="gems"
      title="Spell Gems"
      meta={(
        <span className="wb-sec-head-meta">
          <span className="wb-sec-meta">{filled}/{gems.length} socketed</span>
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
              title={anyGemBelowMax
                ? `Raise every gem with a chosen spell in this slot to tier ${maxTier}`
                : `No gem with a spell is below tier ${maxTier}`}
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
              title="Clear every spell, property and tier in this slot's Spell Gems"
            >
              <RotateCcw size={13} aria-hidden="true" /> Reset gems
            </button>
          ) : null}
        </>
      )}
    >
      <p className="wb-gems-explain">
        <Gem size={14} aria-hidden="true" />
        <span><strong>{total} Spell Gem slot{total === 1 ? '' : 's'}</strong> · {parts.join(' ')}</span>
      </p>

      {gems.length > total ? (
        <p className="wb-hint is-warn" role="status">
          <AlertTriangle size={13} aria-hidden="true" />
          This slot lists {gems.length} gems, but only {total} Spell Gem slots are open. Checks reports the overflow.
        </p>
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
              creatureName={creature?.name ?? null}
              data={data}
              index={index}
              propertyTiers={propertyTiers}
              onSpell={setSpell}
              onTier={setTier}
              onProp={setProp}
              onDuplicate={onDuplicateGem}
              onReset={onResetGem}
              openPicker={openPicker}
              openSources={openSources}
            />
          ))}
        </div>
      </BulkSweep>

      <p className="wb-footnote">
        <Info size={13} aria-hidden="true" />
        <span>{rules.duplicateRule} {rules.classRule} Warnings, not errors.</span>
      </p>
    </Card>
  );
}
