import { AlertTriangle, BookOpen, Check, ChevronDown, Info, Lock, Plus, X } from 'lucide-react';
import type { AppData, DataIndexes, PartySlot } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import { NETHER_RARITY_CAP, NETHER_RARITY_SPELL_COST, NETHER_RARITY_TRAIT_COST } from '../../lib/maximize';
import { artifactTierRules, netherSlotUnlocked } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { Stepper } from '../../components/ui';
import { SourceChip } from './Card';
import { GlossaryText } from './glossary';
import { spellFocus, traitFocus } from './sources';
import type { OpenPicker, OpenSources } from './types';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger,
} from '../../components/ContextMenu';

function clampTier(tier: number, maxTier: number): number {
  const n = Number.isFinite(tier) ? Math.round(tier) : 1;
  return Math.max(1, Math.min(maxTier, n));
}

// Nether Stone blueprint content (inside the Nether Stone accordion)
// ---------------------------------------------------------------------------

interface NetherTileProps {
  slotIndex: number;
  dataIndex: DataIndexes;
  valueId: string | null;
  openPicker: OpenPicker;
  onClear: () => void;
}

function NetherTraitTile({ i, slotIndex, dataIndex, valueId, openPicker, openSources, onClear }: NetherTileProps & { i: number; openSources: OpenSources }) {
  const trait = valueId ? dataIndex.traitById.get(valueId) ?? null : null;
  const change = () => openPicker({ kind: 'netherTrait', slotIndex, index: i });
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => [
    menuItem('change', valueId ? 'Change…' : 'Choose trait…', change),
    menuSeparator('clear'),
    menuItem('clear', 'Clear', onClear, { danger: true, disabled: !valueId }),
  ]);
  return (
    <div
      className={`wb-ntile${valueId ? ' has-value' : ''}`}
      onContextMenu={trigger.onContextMenu}
      onPointerDown={trigger.onPointerDown}
      onClickCapture={trigger.onClickCapture}
      onKeyDown={trigger.onKeyDown}
    >
      {menu.menu}
      <div className="wb-ntile-head">
        <span className="wb-ntile-label">Trait {i + 1}</span>
        <span className="wb-ntile-roll">random roll</span>
      </div>
      {valueId ? (
        <>
          <div className="wb-ntile-name">
            <span>{trait?.name ?? 'Unknown trait'}</span>
            {trait?.doesNotStack ? <span className="mini-tag mini-warning">No-stack</span> : null}
            {trait ? <SourceChip claims={trait.acquisition} /> : null}
          </div>
          {trait ? <div className="wb-ntile-sub">Material · {trait.materialName || 'not documented'}</div> : null}
          {trait?.text ? <p className="wb-ntile-text"><GlossaryText text={trait.text} iconSize={13} /></p> : null}
          {!trait ? <p className="wb-hint is-warn">Not found in this data snapshot.</p> : null}
          <div className="wb-ntile-actions">
            {trait ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm wb-src-btn"
                onClick={() => openSources(traitFocus(`Nether Stone trait ${i + 1} · random roll`, trait, { name: trait.name }))}
              >
                <BookOpen size={13} aria-hidden="true" /> Sources
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'netherTrait', slotIndex, index: i })}>
              Change
            </button>
            <button type="button" className="icon-btn wb-clear-btn" onClick={onClear} aria-label={`Clear Nether trait ${i + 1}`}>
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="wb-pickbtn" onClick={() => openPicker({ kind: 'netherTrait', slotIndex, index: i })}>
          <Plus size={14} aria-hidden="true" /> Choose trait
        </button>
      )}
    </div>
  );
}

function NetherSpellTile({ i, slotIndex, dataIndex, valueId, openPicker, openSources, onClear }: NetherTileProps & { i: number; openSources: OpenSources }) {
  const spell = valueId ? dataIndex.spellById.get(valueId) ?? null : null;
  const change = () => openPicker({ kind: 'netherSpell', slotIndex, index: i });
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => [
    menuItem('change', valueId ? 'Change…' : 'Choose spell…', change),
    menuSeparator('clear'),
    menuItem('clear', 'Clear', onClear, { danger: true, disabled: !valueId }),
  ]);
  return (
    <div
      className={`wb-ntile${valueId ? ' has-value' : ''}`}
      onContextMenu={trigger.onContextMenu}
      onPointerDown={trigger.onPointerDown}
      onClickCapture={trigger.onClickCapture}
      onKeyDown={trigger.onKeyDown}
    >
      {menu.menu}
      <div className="wb-ntile-head">
        <span className="wb-ntile-label">Spell {i + 1}</span>
        <span className="wb-ntile-roll">random trigger</span>
      </div>
      {valueId ? (
        <>
          <div className="wb-ntile-name">
            <span>{spell?.name ?? 'Unknown spell'}</span>
            {spell?.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
            {spell ? <SourceChip claims={spell.acquisition} /> : null}
          </div>
          {spell ? <div className="wb-ntile-sub">{spell.klass || 'Unknown class'} · {spell.charges ?? '?'} charges</div> : null}
          {spell?.text ? <p className="wb-ntile-text"><GlossaryText text={spell.text} iconSize={13} /></p> : null}
          {!spell ? <p className="wb-hint is-warn">Not found in this data snapshot.</p> : null}
          <div className="wb-ntile-actions">
            {spell ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm wb-src-btn"
                onClick={() => openSources(spellFocus(`Nether Stone spell ${i + 1}`, spell, 'random trigger'))}
              >
                <BookOpen size={13} aria-hidden="true" /> Sources
              </button>
            ) : null}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'netherSpell', slotIndex, index: i })}>
              Change
            </button>
            <button type="button" className="icon-btn wb-clear-btn" onClick={onClear} aria-label={`Clear Nether spell ${i + 1}`}>
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="wb-pickbtn" onClick={() => openPicker({ kind: 'netherSpell', slotIndex, index: i })}>
          <Plus size={14} aria-hidden="true" /> Choose spell
        </button>
      )}
    </div>
  );
}

export interface NetherEditorProps {
  slot: PartySlot;
  slotIndex: number;
  data: AppData;
  index: DataIndexes;
  patch: (updater: (slot: PartySlot) => PartySlot) => void;
  openPicker: OpenPicker;
  openSources: OpenSources;
  onRequestMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
}

export function NetherEditor({ slot, slotIndex, data, index, patch, openPicker, openSources, onRequestMax }: NetherEditorProps) {
  const art = slot.artifact;
  const nether = slot.nether;
  const rules = data.rules.netherStoneRules;
  const tierRules = artifactTierRules(data);
  const maxTier = tierRules.maxTier;
  const tier = clampTier(art.tier, maxTier);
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
  // Planning ahead is allowed: the blueprint can be turned on while locked (Checks flags it until unlocked).
  const setEnabled = (enabled: boolean) => patchNether((n) => ({ ...n, enabled }));
  const setRarity = (raw: string) => {
    const n = raw.trim() === '' ? 0 : Number(raw);
    if (Number.isNaN(n)) return;
    patchNether((prev) => ({ ...prev, rarity: Math.max(0, Math.min(9999, Math.round(n))) }));
  };
  const setTraitAt = (i: number, value: string | null) => {
    patchNether((n) => ({ ...n, traitIds: n.traitIds.map((v, k) => (k === i ? value : v)) }));
  };
  const setSpellAt = (i: number, value: string | null) => {
    patchNether((n) => ({ ...n, spellIds: n.spellIds.map((v, k) => (k === i ? value : v)) }));
  };

  return (
    <div className={`wb-nether-inner${nether.enabled ? ' is-on' : ''}${unlocked ? '' : ' is-locked'}`}>
      <p className="wb-nether-sub">Nether Slot · {requirement}</p>
      <label className="wb-toggle wb-toggle-nether">
        <input
          type="checkbox"
          checked={nether.enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        <span className="wb-toggle-box" aria-hidden="true"><Check size={13} /></span>
        <span className="wb-toggle-text">
          <span className="wb-toggle-title">Plan a Nether Stone</span>
          <span className="wb-toggle-sub">
            Up to {maxTraits} traits, {maxSpells} spells, extra Spell Gem slots and a rarity budget. Rolls are random.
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
        <div className="wb-nether-body">
          <div className="wb-nether-actions" role="group" aria-label="Nether Stone shortcuts">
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
              Match rarity to estimate{rarityEstimate > 0 ? ` (${formatNumber(rarityEstimate)})` : ''}
            </button>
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

          <div className="wb-nether-top">
            <label className="wb-field wb-rarity">
              <span className="wb-field-label">Rarity budget <span className="wb-field-hint">0–9,999</span></span>
              <input
                type="number"
                className="input"
                min={0}
                max={9999}
                step={10}
                inputMode="numeric"
                value={nether.rarity}
                onChange={(e) => setRarity(e.target.value)}
                aria-label="Nether Stone rarity budget, 0 to 9999"
              />
            </label>
            <p className="wb-nether-estimate">
              {listCost > 0 ? (
                <>
                  Estimated rarity cost: <strong>{formatNumber(listCost)}</strong>{' '}
                  ({chosenTraits} trait × {formatNumber(rules.traitRarityCost)} + {chosenSpells} spell × {formatNumber(rules.spellRarityCost)}). Budget guide, not a guarantee.
                </>
              ) : (
                <>Rarity is the budget for random rolls — an estimate, not a guarantee.</>
              )}
            </p>
          </div>

          <div className="wb-nether-group">
            <div className="wb-nether-group-head">
              <h5>Traits <span>random rolls</span></h5>
              <span className="wb-nether-count">{chosenTraits}/{maxTraits} listed</span>
            </div>
            <div className="wb-nether-grid">
              {Array.from({ length: maxTraits }, (_, i) => (
                <NetherTraitTile
                  key={i}
                  i={i}
                  slotIndex={slotIndex}
                  dataIndex={index}
                  valueId={nether.traitIds[i] ?? null}
                  openPicker={openPicker}
                  openSources={openSources}
                  onClear={() => setTraitAt(i, null)}
                />
              ))}
            </div>
          </div>

          <div className="wb-nether-group">
            <div className="wb-nether-group-head">
              <h5>Spells <span>random trigger</span></h5>
              <span className="wb-nether-count">{chosenSpells}/{maxSpells} listed</span>
            </div>
            <div className="wb-nether-grid">
              {Array.from({ length: maxSpells }, (_, i) => (
                <NetherSpellTile
                  key={i}
                  i={i}
                  slotIndex={slotIndex}
                  dataIndex={index}
                  valueId={nether.spellIds[i] ?? null}
                  openPicker={openPicker}
                  openSources={openSources}
                  onClear={() => setSpellAt(i, null)}
                />
              ))}
            </div>
          </div>

          <div className="wb-nether-bottom">
            <div className="wb-field wb-nether-slots">
              <span className="wb-field-label">Extra Spell Gem slots</span>
              <div className="wb-nether-stepper">
                <Stepper
                  value={nether.extraGemSlots}
                  min={0}
                  max={maxExtra}
                  onChange={(v) => patchNether((n) => ({ ...n, extraGemSlots: v }))}
                  ariaLabel="Extra Spell Gem slots granted by the Nether Stone"
                />
                <span className="wb-field-hint">
                  Each adds a Spell Gem slot (0–{maxExtra}).
                </span>
              </div>
            </div>
            <label className="wb-field wb-nether-note">
              <span className="wb-field-label">Blueprint note</span>
              <input
                type="text"
                className="input"
                value={nether.note}
                maxLength={200}
                placeholder="e.g. two defensive traits and one extra gem slot"
                onChange={(e) => patchNether((n) => ({ ...n, note: e.target.value }))}
              />
            </label>
          </div>
        </div>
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

// ---------------------------------------------------------------------------
