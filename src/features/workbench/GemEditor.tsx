import { AlertTriangle, BookOpen, Gem, Info, Lock, Plus, Search, X } from 'lucide-react';
import type { AppData, DataIndexes, GemPlan, PartySlot } from '../../lib/types';
import { defaultGemSlots, extraGemSlots, gemSlotCount, propSlotsForTier } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { ClassDot, Stepper } from '../../components/ui';
import { Card } from './Card';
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
  openPicker: OpenPicker;
  openSources: OpenSources;
}

function GemCard({
  gem, gi, totalSlots, slotIndex, creatureName, data, index, propertyTiers, onSpell, onTier, onProp, openPicker, openSources,
}: GemCardProps) {
  const maxTier = data.rules.spellGemRules.maxTier || 15;
  const tier = Math.max(1, Math.min(maxTier, Math.round(gem.tier || 1)));
  const openProps = propSlotsForTier(tier);
  const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
  const milestone = (i: number) => propertyTiers[i] ?? FALLBACK_PROPERTY_TIERS[i] ?? (i + 1) * 5;
  const hasValue = !!gem.spellId;

  return (
    <article className={`wb-gem${hasValue ? ' has-spell' : ' is-empty'}`}>
      <header className="wb-gem-head">
        <span className="wb-gem-no"><Gem size={13} aria-hidden="true" /> Gem {gi + 1}</span>
        <span className="wb-gem-meta">
          Slot {gi + 1} of {totalSlots}{spell ? ` · ${spell.name}` : ''}
        </span>
      </header>

      <div className="wb-gem-cols">
        {/* --- Spell + tier --- */}
        <div className="wb-gem-col">
          {hasValue ? (
            <div className="wb-spellbox">
              <div className="wb-spellbox-main">
                <div className="wb-picked-name">
                  <ClassDot klass={spell?.klass} />
                  {spell?.name ?? 'Unknown spell'}
                  {spell?.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
                </div>
                {spell ? (
                  <div className="wb-picked-sub">{spell.klass || 'Unknown class'} · {spell.charges ?? '?'} charges</div>
                ) : (
                  <p className="wb-hint is-warn">
                    <AlertTriangle size={12} aria-hidden="true" /> Not found in this data snapshot. Clear it and choose again.
                  </p>
                )}
                {spell?.text ? <p className="wb-picked-text clamp-3">{spell.text}</p> : null}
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
                <span>Search {formatNumber(data.spells.length)} spells by name, class, effect or source</span>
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
            </div>
            <p className={`wb-gemtier-status${openProps === 0 ? ' is-none' : ''}`}>
              <strong>Tier {tier}</strong>
              {' → '}
              {openProps === 0
                ? `no property slots open yet (first at tier ${milestone(0)})`
                : `${openProps} of 3 property slot${openProps === 1 ? '' : 's'} open`}
            </p>
          </div>
        </div>

        {/* --- Properties --- */}
        <div className="wb-gem-col wb-props">
          <div className="wb-props-head">
            <h5>Properties</h5>
            <span className="wb-props-count">{openProps} of 3 open</span>
          </div>

          {[0, 1, 2].map((pi) => {
            const enabled = pi < openProps;
            const ms = milestone(pi);
            const propId = gem.propertyIds[pi] ?? null;
            const prop = propId ? index.gemPropById.get(propId) ?? null : null;
            const unknown = prop ? isUnknownMaterial(prop.materialName) : false;

            // Locked and empty: just a quiet hint.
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
                className={`wb-prop ${enabled ? 'is-on' : 'is-locked is-warn'}${propId ? ' has-value' : ' is-empty'}`}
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
                    {prop?.text ? <p className="wb-prop-text clamp-2">{prop.text}</p> : null}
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
                    Tier {ms} unlocks this property slot. It is still selected while locked, so Checks flags it until the tier is raised or the property is cleared.
                  </p>
                ) : null}
              </div>
            );
          })}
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
}

export function GemEditor({ slot, slotIndex, data, index, patch, openPicker, openSources }: GemEditorProps) {
  const rules = data.rules.spellGemRules;
  const maxTier = rules.maxTier || 15;
  const propertyTiers = rules.propertyTiers && rules.propertyTiers.length ? rules.propertyTiers : FALLBACK_PROPERTY_TIERS;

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
  const noExtras = trickExtra === 0 && netherExtra === 0;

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
      eyebrow="Spell Gems"
      title="Spell Gems"
      actions={(
        <span className="pill pill-gold wb-gem-pill">
          <Gem size={12} aria-hidden="true" /> {filled}/{gems.length} socketed
        </span>
      )}
    >
      <p className="wb-gems-explain">
        <Gem size={15} aria-hidden="true" />
        <span>
          <strong>{total} Spell Gem slot{total === 1 ? '' : 's'}</strong> for this creature: {parts.join(' ')}.
          {noExtras ? ' Trick materials with “Spell Gem Slots” and a Nether Stone can add more.' : ''}
        </span>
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
            openPicker={openPicker}
            openSources={openSources}
          />
        ))}
      </div>

      <p className="wb-footnote">
        <Info size={13} aria-hidden="true" />
        <span>
          {rules.duplicateRule} {rules.classRule} Both are warnings, not hard errors — override them with traits, Relics or gem properties when that is the plan.
        </span>
      </p>
    </Card>
  );
}
