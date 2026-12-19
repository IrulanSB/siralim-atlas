import {
  AlertTriangle, BookOpen, Check, ChevronDown, Dna, Gem, Info, Layers, Lock, Search, Sparkles, X, XCircle,
} from 'lucide-react';
import type { AppData, DataIndexes, PartySlot, Trait, ValidationIssue } from '../../lib/types';
import { ClassBadge, CreatureSprite } from '../../components/ui';
import { Card } from './Card';
import { ArtifactEditor } from './ArtifactEditor';
import { GemEditor } from './GemEditor';
import { traitFocus } from './sources';
import type { OpenPicker, OpenSources, PatchSlot } from './types';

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

function EmptySlotCard({ number, replaceId, onChoose }: { number: string; replaceId: boolean; onChoose: () => void }) {
  return (
    <section className="wb-card wb-empty">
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
      {replaceId ? (
        <p className="wb-hint is-warn">
          <AlertTriangle size={13} aria-hidden="true" />
          The creature saved in this slot is not in this data snapshot. Pick a creature to replace it.
        </p>
      ) : null}
      <button type="button" className="btn btn-primary btn-lg wb-empty-cta" onClick={onChoose}>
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
// Slot editor
// ---------------------------------------------------------------------------

export interface SlotEditorProps {
  slot: PartySlot;
  slotIndex: number;
  data: AppData;
  index: DataIndexes;
  /** Issues already filtered to this slot. */
  issues: ValidationIssue[];
  patchSlot: PatchSlot;
  openPicker: OpenPicker;
  openSources: OpenSources;
  onOpenChecks: () => void;
  onClearFocus: () => void;
}

export function SlotEditor({
  slot, slotIndex, data, index, issues, patchSlot, openPicker, openSources, onOpenChecks, onClearFocus,
}: SlotEditorProps) {
  const number = String(slotIndex + 1).padStart(2, '0');
  const patch = (updater: (slot: PartySlot) => PartySlot) => patchSlot(slotIndex, updater);

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;

  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;

  if (!creature) {
    return (
      <div className="wb-slot-editor">
        <SlotIssueBar errors={errors} warnings={warnings} onOpenChecks={onOpenChecks} />
        <EmptySlotCard
          number={number}
          replaceId={!!slot.creatureId}
          onChoose={() => openPicker({ kind: 'creature', slotIndex })}
        />
      </div>
    );
  }

  const art = slot.artifact;

  // --- Creature ---
  const creatureTrait = index.traitById.get(creature.traitId) ?? null;
  const familyLine = creature.family === creature.race ? creature.family : `${creature.family} · ${creature.race}`;
  const innateName = creatureTrait?.name || creature.traitName || 'Innate trait';
  const innateText = creatureTrait?.text ?? '';
  const innateMaterial = creatureTrait?.materialName || creature.materialName || '';
  const stats = creature.hasStats && creature.baseStats
    ? ([
      ['Health', creature.baseStats.health],
      ['Attack', creature.baseStats.attack],
      ['Intelligence', creature.baseStats.intelligence],
      ['Defense', creature.baseStats.defense],
      ['Speed', creature.baseStats.speed],
      ['Total', creature.baseStats.total],
    ] as const)
    : null;

  const clearCreature = () => {
    patch((s) => ({ ...s, creatureId: null, fusionId: null }));
    onClearFocus();
  };

  // --- Fusion ---
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  // The offspring takes the secondary (fusion) parent's class.
  const effectiveKlass = fusion?.klass || creature.klass;
  const fusionMissing = !!slot.fusionId && !fusion;
  const fusionTrait = fusion ? index.traitById.get(fusion.traitId) ?? null : null;
  const fusionFamilyLine = fusion && fusion.family !== fusion.race ? `${fusion.family} · ${fusion.race}` : fusion?.family ?? '';
  const fusedName = fusionTrait?.name || fusion?.traitName || 'Fused trait';
  const fusedText = fusionTrait?.text ?? '';
  const fusedMaterial = fusionTrait?.materialName || fusion?.materialName || '';

  const clearFusion = () => {
    patch((s) => ({ ...s, fusionId: null }));
    onClearFocus();
  };

  // --- Artifact trait slot (detailed picker lives in the Traits card) ---
  const artTier = art.tier;
  const artTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const artTraitMissing = !!slot.artifactTraitId && !artTrait;
  const artTraitUnlocked = artTier >= 15;

  const focusInnate = () => openSources(traitFocus('Innate trait', creatureTrait, {
    name: innateName, materialName: innateMaterial, creature: creature.name, claims: creature.acquisition,
  }));
  const focusFused = () => {
    if (!fusion) return;
    openSources(traitFocus('Fused trait', fusionTrait, {
      name: fusedName, materialName: fusedMaterial, creature: fusion.name, claims: fusion.acquisition,
    }));
  };
  const focusArtTrait = () => {
    if (!artTrait) return;
    openSources(traitFocus('Artifact Trait Slot', artTrait, { name: artTrait.name }));
  };

  // --- Read-only trait ledger rows ---
  const netherTraitRows = slot.nether.enabled
    ? slot.nether.traitIds
      .map((traitId, i) => ({ traitId, i }))
      .filter((row): row is { traitId: string; i: number } => !!row.traitId)
    : [];
  const netherEnabledNoTraits = slot.nether.enabled && netherTraitRows.length === 0;

  const renderLedgerRow = (
    key: string,
    label: string,
    trait: Trait | null,
    fallbackName: string,
    material?: string,
    onSources?: () => void,
  ) => (
    <div className="wb-traitrow" key={key}>
      <span className="wb-traitrow-src">{label}</span>
      <div className="wb-traitrow-main">
        <div className="wb-traitrow-title">
          {trait?.name || fallbackName}
          {trait?.doesNotStack ? <span className="mini-tag mini-warning">Does not stack</span> : null}
        </div>
        {trait?.text ? <p className="wb-traitrow-text clamp-2">{trait.text}</p> : <p className="wb-traitrow-text faint">Trait text is not documented for this entry.</p>}
        {material ? <span className="wb-traitrow-mat">Material · {material}</span> : null}
      </div>
      {onSources ? (
        <button type="button" className="btn btn-ghost btn-sm wb-src-btn" onClick={onSources}>
          <BookOpen size={13} aria-hidden="true" /> Sources
        </button>
      ) : null}
    </div>
  );

  return (
    <div className="wb-slot-editor">
      <SlotIssueBar errors={errors} warnings={warnings} onOpenChecks={onOpenChecks} />

      {/* ================= 01 · Creature ================= */}
      <Card
        step="01"
        eyebrow={`Creature · Slot ${number}`}
        title={(
          <>
            {creature.name}
            {creature.isNew2_0 ? <span className="mini-tag mini-gold wb-title-tag" title="New in Siralim Ultimate 2.0">2.0</span> : null}
          </>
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
            <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="xl" />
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

        {stats ? (
          <dl className="wb-stats" aria-label={`${creature.name} base stats`}>
            {stats.map(([label, value]) => (
              <div key={label} className={`wb-stat${label === 'Total' ? ' is-total' : ''}`}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="wb-muted-line">
            <Info size={14} aria-hidden="true" /> Base stats are not documented for this 2.0 creature.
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

      {/* ================= 02 · Fusion ================= */}
      <Card
        step="02"
        eyebrow="Fusion"
        title={fusion ? fusion.name : 'Fusion partner'}
        actions={fusion ? (
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'fusion', slotIndex })}>
              <Dna size={13} aria-hidden="true" /> Change fusion
            </button>
            <button type="button" className="btn btn-ghost btn-sm wb-clear-text-btn" onClick={clearFusion}>
              <X size={13} aria-hidden="true" /> Clear
            </button>
          </>
        ) : undefined}
      >
        {fusion ? (
          <>
            <div className="wb-fusion-top">
              <CreatureSprite name={fusion.name} sprite={fusion.sprite} klass={fusion.klass} size="lg" />
              <div className="wb-fusion-info">
                <div className="wb-creature-tags">
                  <ClassBadge klass={fusion.klass} />
                  <span className="wb-sep" aria-hidden="true">·</span>
                  <span className="wb-creature-family">{fusionFamilyLine}</span>
                  {fusion.isNew2_0 ? <span className="wb-role-pill">New in 2.0</span> : null}
                </div>
                <p className="wb-note">
                  <Dna size={13} aria-hidden="true" />
                  <span>
                    {fusion.name} is the secondary fusion partner. Its innate trait passes to {creature.name} as the Fused trait;
                    {' '}{creature.name} keeps its name and race, takes {fusion.name}&apos;s class, and averages base stats (rounded down).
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
          </div>
        )}
        <p className="wb-footnote">
          <Info size={13} aria-hidden="true" />
          <span>{data.rules.traitRules.fusion}</span>
        </p>
      </Card>

      {/* ================= 03 · Traits ================= */}
      <Card step="03" eyebrow="Traits" title="Traits on this creature">
        <div className="wb-traitledger">
          {renderLedgerRow('innate', 'Innate', creatureTrait, innateName, undefined, focusInnate)}
          {fusion ? (
            renderLedgerRow('fused', 'Fused', fusionTrait, fusedName, undefined, focusFused)
          ) : (
            <div className="wb-traitrow is-placeholder">
              <span className="wb-traitrow-src">Fused</span>
              <p className="wb-traitrow-none">No fusion partner yet — choose one above to add the Fused trait.</p>
            </div>
          )}
          {netherTraitRows.map(({ traitId, i }) => {
            const t = index.traitById.get(traitId) ?? null;
            return renderLedgerRow(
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
              <p className="wb-traitrow-none">Nether Stone planned — no traits listed in the blueprint yet.</p>
            </div>
          ) : null}
        </div>

        <div className="wb-subblock">
          <div className="wb-subblock-head">
            <h4 className="wb-subhead"><Sparkles size={14} aria-hidden="true" /> Artifact Trait Slot</h4>
            <span className={`wb-state ${artTraitUnlocked ? 'is-open' : 'is-locked'}`}>
              {artTraitUnlocked ? <Check size={11} aria-hidden="true" /> : <Lock size={11} aria-hidden="true" />}
              {artTraitUnlocked ? `Unlocked at tier 15` : 'Locked · tier 15'}
            </span>
          </div>

          {artTrait || artTraitMissing ? (
            <div className="wb-pickedbox">
              <div className="wb-pickedbox-head">
                <div className="wb-pickedbox-title">
                  {artTrait ? artTrait.name : 'Unknown trait'}
                  {artTrait?.doesNotStack ? <span className="mini-tag mini-warning">Does not stack</span> : null}
                </div>
                <div className="wb-pickedbox-actions">
                  {artTrait ? (
                    <button type="button" className="btn btn-ghost btn-sm wb-src-btn" onClick={focusArtTrait}>
                      <BookOpen size={13} aria-hidden="true" /> Sources
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => openPicker({ kind: 'artifactTrait', slotIndex })}
                  >
                    Change
                  </button>
                  <button
                    type="button"
                    className="icon-btn wb-clear-btn"
                    onClick={() => patch((s) => ({ ...s, artifactTraitId: null }))}
                    aria-label="Clear artifact trait"
                    title="Clear artifact trait"
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
              {artTrait ? (
                <p className="wb-pickedbox-text">{artTrait.text}</p>
              ) : (
                <p className="wb-hint is-warn">
                  <AlertTriangle size={12} aria-hidden="true" /> This trait is not in the current data snapshot. Choose another.
                </p>
              )}
              <div className="wb-pickedbox-meta">
                <span className="wb-mat-label">Material</span>
                <span>{artTrait?.materialName || 'Not documented'}</span>
                <span className="wb-sep" aria-hidden="true">·</span>
                <span>Socketed at the Blacksmith{artTrait?.doesNotStack ? ' · does not stack with duplicate copies' : ''}</span>
              </div>
            </div>
          ) : (
            <div className="wb-prompt is-inline">
              <div className="wb-prompt-body">
                <div className="wb-prompt-title">No artifact trait planned</div>
                <p>Socket a trait material into the Artifact&rsquo;s Trait Slot to grant this creature an extra trait.</p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => openPicker({ kind: 'artifactTrait', slotIndex })}
              >
                <Sparkles size={14} aria-hidden="true" /> Choose artifact trait
              </button>
            </div>
          )}

          {!artTraitUnlocked ? (
            <p className="wb-hint is-warn">
              <Lock size={13} aria-hidden="true" />
              Unlocks at Artifact tier 15 (currently tier {artTier}). You can plan the trait now — Checks flags it until the tier is raised.
            </p>
          ) : null}
        </div>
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
      />

      {/* ================= 06 · Notes ================= */}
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
          <span>Saved locally with this build. Notes are for you — Checks does not read them.</span>
        </p>
      </Card>
    </div>
  );
}
