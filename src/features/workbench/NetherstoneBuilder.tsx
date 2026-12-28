import {
  AlertTriangle, BookOpen, Check, ChevronDown, Info, Lock, Minus, Plus, Sparkles, X,
} from 'lucide-react';
import type { AppData, DataIndexes, PartySlot } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import { NETHER_RARITY_CAP, NETHER_RARITY_SPELL_COST, NETHER_RARITY_TRAIT_COST } from '../../lib/maximize';
import { artifactTierRules, netherSlotUnlocked } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { InfoTip } from '../../components/InfoTip';
import { NoteField } from '../../components/NoteField';
import { Stepper } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { SourceChip } from './Card';
import { GlossaryText } from './glossary';
import { spellFocus, traitFocus } from './sources';
import type { OpenPicker, OpenSources } from './types';

function clampTier(tier: number, maxTier: number): number {
  const n = Number.isFinite(tier) ? Math.round(tier) : 1;
  return Math.max(1, Math.min(maxTier, n));
}

export interface NetherstoneBuilderProps {
  slot: PartySlot;
  slotIndex: number;
  data: AppData;
  index: DataIndexes;
  patch: (updater: (slot: PartySlot) => PartySlot) => void;
  openPicker: OpenPicker;
  openSources: OpenSources;
  onRequestMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  /** Inline nether note value (shared itemNotes model, legacy nether.note mirror). */
  noteValue: string;
  onNoteChange: (value: string) => void;
}

/**
 * Full visual Netherstone builder shown in the right-rail Inspector when the Netherstone
 * box is selected (Q3-B). Compact summary stays in the grid; all editing lives here:
 * enable toggle, rarity budget frame, 3 trait tiles, 3 spell tiles, extra Spell Gem slot
 * pips/stepper and the shared inline note.
 */
export function NetherstoneBuilder({
  slot, slotIndex, data, index, patch, openPicker, openSources, onRequestMax, noteValue, onNoteChange,
}: NetherstoneBuilderProps) {
  const art = slot.artifact;
  const nether = slot.nether;
  const rules = data.rules.netherStoneRules;
  const tierRules = artifactTierRules(data);
  const maxTier = tierRules.maxTier;
  const tier = clampTier(art.tier, maxTier);
  const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const unlocked = netherSlotUnlocked(tier, art.extraUpgrade, data);
  const requirement = `Artifact tier ${tierRules.netherTier}${tierRules.netherRequiresExtraUpgrade ? ' + post-50 upgrade' : ''}`;

  const maxTraits = Math.max(1, Math.min(3, rules.maxTraits || 3));
  const maxSpells = Math.max(1, Math.min(3, rules.maxSpells || 3));
  const maxExtra = Math.max(0, Math.min(8, rules.estimatedMaxSpellSlots || 8));

  const chosenTraits = nether.traitIds.slice(0, maxTraits).filter(Boolean).length;
  const chosenSpells = nether.spellIds.slice(0, maxSpells).filter(Boolean).length;
  const listCost = chosenTraits * (rules.traitRarityCost || 0) + chosenSpells * (rules.spellRarityCost || 0);
  const estimateTraits = nether.traitIds.filter((id) => typeof id === 'string' && id.trim().length > 0).length;
  const estimateSpells = nether.spellIds.filter((id) => typeof id === 'string' && id.trim().length > 0).length;
  const rarityEstimate = Math.min(
    NETHER_RARITY_CAP,
    estimateTraits * NETHER_RARITY_TRAIT_COST + estimateSpells * NETHER_RARITY_SPELL_COST,
  );
  const canMatchRarity = rarityEstimate > nether.rarity;
  const extraSlotsMax = Math.max(0, Math.round(Number.isFinite(rules.estimatedMaxSpellSlots) ? rules.estimatedMaxSpellSlots : 8));
  const canMaxExtraSlots = nether.extraGemSlots < extraSlotsMax;

  const patchNether = (updater: (n: PartySlot['nether']) => PartySlot['nether']) => {
    patch((s) => ({ ...s, nether: updater(s.nether) }));
  };
  const setEnabled = (enabled: boolean) => patchNether((n) => ({ ...n, enabled }));
  const setRarity = (raw: string) => {
    const n = raw.trim() === '' ? 0 : Number(raw);
    if (Number.isNaN(n)) return;
    patchNether((prev) => ({ ...prev, rarity: Math.max(0, Math.min(9999, Math.round(n))) }));
  };
  const bumpRarity = (delta: number) => patchNether((prev) => ({
    ...prev,
    rarity: Math.max(0, Math.min(9999, Math.round((prev.rarity || 0) + delta))),
  }));
  const setTraitAt = (i: number, value: string | null) => {
    patchNether((n) => ({ ...n, traitIds: n.traitIds.map((v, k) => (k === i ? value : v)) }));
  };
  const setSpellAt = (i: number, value: string | null) => {
    patchNether((n) => ({ ...n, spellIds: n.spellIds.map((v, k) => (k === i ? value : v)) }));
  };

  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const extra = Math.max(0, Math.min(maxExtra, nether.extraGemSlots || 0));

  return (
    <div className={`wbn${nether.enabled ? ' is-on' : ''}${unlocked ? '' : ' is-locked'}`}>
      <header className="wbn-frame">
        <div className="wbn-frame-main">
          <span className="wbn-stone-ico" aria-hidden="true"><Sparkles size={18} /></span>
          <div className="wbn-frame-id">
            <h4>Nether Stone</h4>
            <p>
              Slot {String(slotIndex + 1).padStart(2, '0')}
              {creature ? ` · ${creature.name}` : ''}
              {artType ? ` · ${artType.name}` : ''}
              {' '}· {nether.enabled ? 'Blueprint on' : 'Blueprint off'}
            </p>
          </div>
        </div>
        <div className="wbn-frame-badges">
          <span className="wbn-badge is-gold">Rarity {formatNumber(nether.rarity)}</span>
          <span className={`wbn-badge${nether.enabled ? ' is-on' : ''}`}>{nether.enabled ? 'ON' : 'OFF'}</span>
        </div>
      </header>

      <label className="wb-toggle wb-toggle-nether wbn-toggle">
        <input
          type="checkbox"
          checked={nether.enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        <span className="wb-toggle-box" aria-hidden="true"><Check size={13} /></span>
        <span className="wb-toggle-text">
          <span className="wb-toggle-title">Plan a Nether Stone</span>
          <span className="wb-toggle-sub">
            Up to {maxTraits} traits, {maxSpells} spells, extra Spell Gem slots and a rarity budget. Rolls are random — record the targets you want.
          </span>
        </span>
      </label>

      {!unlocked ? (
        <p className={`wb-hint${nether.enabled ? ' is-warn' : ''}`} role={nether.enabled ? 'status' : undefined}>
          {nether.enabled ? <AlertTriangle size={13} aria-hidden="true" /> : <Lock size={13} aria-hidden="true" />}
          {nether.enabled
            ? `Blueprint on while locked — needs ${requirement}. Checks flags this; entries are kept.`
            : `Nether Slot locked — needs ${requirement}. Planning ahead is allowed.`}
        </p>
      ) : null}

      {nether.enabled ? (
        <>
          <section className="wbn-sec" aria-label="Rarity budget">
            <div className="wbn-sec-head">
              <span className="wbn-sec-title">Rarity budget</span>
              <InfoTip
                label="About the Nether Stone rarity budget"
                content="Rarity is the budget for random rolls on a Nether Stone. Use Match rarity to estimate as a planning guide — it is not a guarantee of the rolled result."
                placement="top"
              />
              <span className="wbn-sec-meta">0–9,999 · est. {formatNumber(rarityEstimate)}</span>
            </div>
            <div className="wbn-rarity-row">
              <button type="button" className="wbn-step-btn" onClick={() => bumpRarity(-10)} aria-label="Lower rarity budget by 10">
                <Minus size={13} aria-hidden="true" />
              </button>
              <input
                type="number"
                className="input wbn-rarity-input"
                min={0}
                max={9999}
                step={10}
                inputMode="numeric"
                value={nether.rarity}
                onChange={(e) => setRarity(e.target.value)}
                aria-label="Nether Stone rarity budget, 0 to 9999"
              />
              <button type="button" className="wbn-step-btn" onClick={() => bumpRarity(10)} aria-label="Raise rarity budget by 10">
                <Plus size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm motion-press"
                onClick={() => onRequestMax?.('estimate-nether-rarity', slotIndex)}
                disabled={!onRequestMax || !canMatchRarity}
                aria-label={rarityEstimate <= 0
                  ? 'Match rarity to estimate — add trait or spell rolls to estimate a rarity budget'
                  : canMatchRarity
                    ? `Match rarity to estimate — raise rarity to the estimated budget (${formatNumber(rarityEstimate)})`
                    : 'Match rarity to estimate — rarity is already at or above the estimate'}
              >
                Match rarity{rarityEstimate > 0 ? ` (${formatNumber(rarityEstimate)})` : ''}
              </button>
            </div>
            <p className="wbn-estimate">
              {listCost > 0 ? (
                <>
                  Estimated rarity cost: <strong>{formatNumber(listCost)}</strong>{' '}
                  ({chosenTraits} trait × {formatNumber(rules.traitRarityCost)} + {chosenSpells} spell × {formatNumber(rules.spellRarityCost)}). Budget guide, not a guarantee.
                </>
              ) : (
                <>Rarity is the budget for random rolls — an estimate, not a guarantee.</>
              )}
            </p>
          </section>

          <section className="wbn-sec" aria-label="Nether Stone traits">
            <div className="wbn-sec-head">
              <span className="wbn-sec-title">Traits</span>
              <InfoTip
                label="About Nether Stone traits"
                content="A Nether Stone rolls up to three random traits. Pick the traits you are rolling for; the result is random, so this is a blueprint and not a guarantee."
                placement="top"
              />
              <span className="wbn-sec-meta">{chosenTraits}/{maxTraits} listed · random rolls</span>
            </div>
            <div className="wbn-tiles">
              {Array.from({ length: maxTraits }, (_, i) => {
                const valueId = nether.traitIds[i] ?? null;
                const trait = valueId ? index.traitById.get(valueId) ?? null : null;
                return (
                  <div className={`wbn-tile${valueId ? ' has-value' : ''}`} key={`trait-${i}`}>
                    <div className="wbn-tile-head">
                      <span className="wbn-tile-label">Trait {i + 1}</span>
                      <InfoTip
                        label={`About Nether Stone trait slot ${i + 1}`}
                        content="Random roll: a Nether Stone grants a random trait when rolled. Recording a target here lists what you want and feeds the rarity estimate."
                        placement="top"
                      />
                    </div>
                    {valueId && trait ? (
                      <>
                        <div className="wbn-tile-name">
                          <GameIcon kind="material" id={trait.materialId || trait.id} size={16} decorative />
                          <span>{trait.name}</span>
                          {trait.doesNotStack ? <span className="mini-tag mini-warning">No-stack</span> : null}
                          <SourceChip claims={trait.acquisition} />
                        </div>
                        <div className="wbn-tile-sub">Material · {trait.materialName || 'not documented'}</div>
                        <p className="wbn-tile-text"><GlossaryText text={trait.text} iconSize={12} /></p>
                        <div className="wbn-tile-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm wb-src-btn"
                            onClick={() => openSources(traitFocus(`Nether Stone trait ${i + 1} · random roll`, trait, { name: trait.name }))}
                          >
                            <BookOpen size={12} aria-hidden="true" /> Sources
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'netherTrait', slotIndex, index: i })}>
                            Change trait
                          </button>
                          <button type="button" className="icon-btn wb-clear-btn" onClick={() => setTraitAt(i, null)} aria-label={`Clear Nether trait ${i + 1}`}>
                            <X size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    ) : valueId ? (
                      <>
                        <div className="wbn-tile-name"><span>Unknown trait</span></div>
                        <p className="wb-hint is-warn">Not found in this data snapshot.</p>
                        <div className="wbn-tile-actions">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'netherTrait', slotIndex, index: i })}>
                            Change trait
                          </button>
                          <button type="button" className="icon-btn wb-clear-btn" onClick={() => setTraitAt(i, null)} aria-label={`Clear Nether trait ${i + 1}`}>
                            <X size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    ) : (
                      <button type="button" className="wb-pickbtn wbn-pick" onClick={() => openPicker({ kind: 'netherTrait', slotIndex, index: i })}>
                        <Plus size={13} aria-hidden="true" /> Choose trait
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="wbn-sec" aria-label="Nether Stone spells">
            <div className="wbn-sec-head">
              <span className="wbn-sec-title">Spells</span>
              <InfoTip
                label="About Nether Stone spells"
                content="A Nether Stone rolls up to three random-trigger spells. List the spells you are rolling for; the trigger is random and not guaranteed."
                placement="top"
              />
              <span className="wbn-sec-meta">{chosenSpells}/{maxSpells} listed · random trigger</span>
            </div>
            <div className="wbn-tiles">
              {Array.from({ length: maxSpells }, (_, i) => {
                const valueId = nether.spellIds[i] ?? null;
                const spell = valueId ? index.spellById.get(valueId) ?? null : null;
                return (
                  <div className={`wbn-tile${valueId ? ' has-value' : ''}`} key={`spell-${i}`}>
                    <div className="wbn-tile-head">
                      <span className="wbn-tile-label">Spell {i + 1}</span>
                      <InfoTip
                        label={`About Nether Stone spell slot ${i + 1}`}
                        content="Random trigger: a Nether Stone casts its spells on a random trigger when rolled. Record the spells you want here."
                        placement="top"
                      />
                    </div>
                    {valueId && spell ? (
                      <>
                        <div className="wbn-tile-name">
                          {spell.klass ? <GameIcon kind="class" id={spell.klass} size={15} decorative /> : null}
                          <span>{spell.name}</span>
                          {spell.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
                          <SourceChip claims={spell.acquisition} />
                        </div>
                        <div className="wbn-tile-sub">{spell.klass || 'Unknown class'} · {spell.charges ?? '?'} charges</div>
                        {spell.text ? <p className="wbn-tile-text"><GlossaryText text={spell.text} iconSize={12} /></p> : null}
                        <div className="wbn-tile-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm wb-src-btn"
                            onClick={() => openSources(spellFocus(`Nether Stone spell ${i + 1}`, spell, 'random trigger'))}
                          >
                            <BookOpen size={12} aria-hidden="true" /> Sources
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'netherSpell', slotIndex, index: i })}>
                            Change spell
                          </button>
                          <button type="button" className="icon-btn wb-clear-btn" onClick={() => setSpellAt(i, null)} aria-label={`Clear Nether spell ${i + 1}`}>
                            <X size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    ) : valueId ? (
                      <>
                        <div className="wbn-tile-name"><span>Unknown spell</span></div>
                        <p className="wb-hint is-warn">Not found in this data snapshot.</p>
                        <div className="wbn-tile-actions">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'netherSpell', slotIndex, index: i })}>
                            Change spell
                          </button>
                          <button type="button" className="icon-btn wb-clear-btn" onClick={() => setSpellAt(i, null)} aria-label={`Clear Nether spell ${i + 1}`}>
                            <X size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    ) : (
                      <button type="button" className="wb-pickbtn wbn-pick" onClick={() => openPicker({ kind: 'netherSpell', slotIndex, index: i })}>
                        <Plus size={13} aria-hidden="true" /> Choose spell
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="wbn-sec" aria-label="Extra Spell Gem slots">
            <div className="wbn-sec-head">
              <span className="wbn-sec-title">Extra Spell Gem slots</span>
              <span className="wbn-sec-meta">{extra} / {maxExtra}</span>
            </div>
            <div className="wbn-extra-row">
              <span className="wbn-pips" aria-hidden="true">
                {Array.from({ length: Math.max(1, extraSlotsMax) }, (_, i) => (
                  <span key={i} className={`wb-pip${i < extra ? ' is-on' : ''}`} />
                ))}
              </span>
              <Stepper
                value={extra}
                min={0}
                max={maxExtra}
                onChange={(v) => patchNether((n) => ({ ...n, extraGemSlots: v }))}
                ariaLabel="Extra Spell Gem slots granted by the Nether Stone"
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm motion-press"
                onClick={() => onRequestMax?.('max-nether-extra-gems', slotIndex)}
                disabled={!onRequestMax || !canMaxExtraSlots}
                aria-label={canMaxExtraSlots
                  ? `Extra gem slots → ${extraSlotsMax} — set this Nether Stone's extra Spell Gem slots to ${extraSlotsMax}`
                  : `Extra gem slots → ${extraSlotsMax} — already at ${extraSlotsMax} extra Spell Gem slots`}
              >
                Extra gem slots → {extraSlotsMax}
              </button>
            </div>
            <p className="wbn-estimate">Each extra slot adds one Spell Gem slot (0–{maxExtra}).</p>
          </section>

          <section className="wbn-sec" aria-label="Nether Stone note">
            <NoteField
              label="Netherstone note"
              value={noteValue}
              rows={3}
              maxLength={500}
              onChange={onNoteChange}
              placeholder="e.g. two defensive traits and one extra gem slot"
              hint="Stored with the build's inline notes and mirrored to the legacy Nether blueprint note."
            />
          </section>
        </>
      ) : unlocked ? (
        <p className="wb-nether-idle">
          <Info size={13} aria-hidden="true" />
          Nether Slot is open. Turn on &ldquo;Plan a Nether Stone&rdquo; to record random rolls.
        </p>
      ) : null}

      <details className="wb-details wb-nether-faq">
        <summary>
          <span><BookOpen size={13} aria-hidden="true" /> How Nether Stones work</span>
          <ChevronDown size={14} className="wb-details-chev" aria-hidden="true" />
        </summary>
        <ul>
          {rules.notes.map((note, i) => <li key={i}>{note}</li>)}
        </ul>
      </details>
    </div>
  );
}

export default NetherstoneBuilder;
