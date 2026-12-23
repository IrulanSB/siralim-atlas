import type { DataIndexes, SharedBuildRecord } from '../../lib/types';
import type { PendingPreview, PendingPreviewPartySlot } from '../../lib/iruApi';
import { CreatureSprite } from '../../components/ui';

export const ROMAN_SLOTS = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;

export interface SavedTile {
  slot: number;
  name: string | null;
  sprite: string | null;
  klass: string | null;
  fusionName: string | null;
  fusionSprite: string | null;
  fusionKlass: string | null;
  title: string;
}

function emptyTile(slotNo: number): SavedTile {
  return {
    slot: slotNo,
    name: null,
    sprite: null,
    klass: null,
    fusionName: null,
    fusionSprite: null,
    fusionKlass: null,
    title: `Empty slot ${ROMAN_SLOTS[slotNo - 1]}`,
  };
}

function tileForIds(
  slotNo: number,
  creatureId: string | null | undefined,
  fusionId: string | null | undefined,
  index: DataIndexes,
): SavedTile | null {
  const creature = creatureId ? index.creatureById.get(creatureId) ?? null : null;
  if (!creature) return null;
  const fusion = fusionId ? index.creatureById.get(fusionId) ?? null : null;
  const fusedTraitName = fusion
    ? (fusion.traitId ? index.traitById.get(fusion.traitId)?.name ?? fusion.traitName : fusion.traitName) ?? null
    : null;
  return {
    slot: slotNo,
    name: creature.name,
    sprite: creature.sprite,
    klass: creature.klass,
    fusionName: fusion?.name ?? null,
    fusionSprite: fusion?.sprite ?? null,
    fusionKlass: fusion?.klass ?? null,
    title: fusion
      ? `Slot ${slotNo} · ${creature.name} · Fusion: ${fusion.name} · Fused trait: ${fusedTraitName ?? '—'}`
      : `Slot ${slotNo} · ${creature.name}`,
  };
}

export function buildPartyTiles(
  slots: readonly ({ creatureId: string | null; fusionId: string | null } | null | undefined)[],
  index: DataIndexes,
): SavedTile[] {
  return Array.from({ length: 6 }, (_, i) => {
    const slotNo = i + 1;
    const slot = slots[i];
    return tileForIds(slotNo, slot?.creatureId, slot?.fusionId, index) ?? emptyTile(slotNo);
  });
}

export function savedPartyTiles(build: { party?: readonly ({ creatureId: string | null; fusionId: string | null } | null | undefined)[] }, index: DataIndexes): SavedTile[] {
  return buildPartyTiles(build.party ?? [], index);
}

export function sharedPartyTiles(rec: SharedBuildRecord, index: DataIndexes): SavedTile[] {
  return buildPartyTiles(rec.build?.party ?? [], index);
}

/**
 * Pending-submission party strip from a preview's creature/fusion ids.
 * Returns null when no preview party slot resolves to a known creature.
 */
export function pendingPartyTiles(preview: PendingPreview | null | undefined, index: DataIndexes): SavedTile[] | null {
  const party: PendingPreviewPartySlot[] | undefined = preview?.party;
  if (!Array.isArray(party) || party.length === 0) return null;
  let anyKnown = false;
  const tiles = Array.from({ length: 6 }, (_, i) => {
    const slot = party[i];
    const tile = tileForIds(i + 1, slot?.creatureId, slot?.fusionId, index);
    if (tile) {
      anyKnown = true;
      return tile;
    }
    return emptyTile(i + 1);
  });
  return anyKnown ? tiles : null;
}

function partyAriaLabel(tiles: SavedTile[], label?: string): string {
  const filled = tiles.filter((t) => t.name);
  if (label) return label;
  if (filled.length === 0) return 'No creatures chosen yet';
  return `Party: ${filled.map((t) => (t.fusionName ? `${t.name} + ${t.fusionName}` : t.name)).join(', ')}`;
}

/**
 * Compact six-sprite party strip: 23px primary sprites (+ fusion pin) with a larger
 * hover/focus preview card (absolute overlay — the table row never grows).
 */
export function MiniParty({ tiles, label }: { tiles: SavedTile[]; label?: string }) {
  const filled = tiles.filter((t) => t.name);
  const aria = partyAriaLabel(tiles, label);
  const previewTiles = tiles.filter((t) => t.name);
  return (
    <span className="hl-party-wrap">
      <span className="hl-party" role="img" aria-label={aria} tabIndex={0} title={previewTiles.length > 0 ? 'Focus for party preview' : undefined}>
        {tiles.map((t) => (t.name ? (
          <span className={`hl-mini${t.fusionName ? ' has-fusion' : ''}`} key={t.slot} title={t.title}>
            <CreatureSprite name={t.name} sprite={t.sprite} klass={t.klass} size="xs" />
            {t.fusionName ? <span className="hl-fusion-pin" aria-hidden="true" /> : null}
          </span>
        ) : (
          <span className="hl-mini is-empty" key={t.slot} title={`Empty slot ${ROMAN_SLOTS[t.slot - 1]}`} aria-hidden="true">
            {ROMAN_SLOTS[t.slot - 1]}
          </span>
        )))}
      </span>
      {previewTiles.length > 0 && (
        <span className="hl-party-preview" aria-hidden="true">
          {tiles.map((t) => (t.name ? (
            <span className="hl-party-preview-tile" key={t.slot}>
              <CreatureSprite name={t.name} sprite={t.sprite} klass={t.klass} size="md" />
              <span className="hl-party-preview-text">
                <strong>{t.name}</strong>
                {t.fusionName ? <em>+ {t.fusionName}</em> : null}
              </span>
            </span>
          ) : null))}
        </span>
      )}
    </span>
  );
}

/** Full six-slot party lineup for the Shared build page (42px sprites, names + fusions). */
export function PartyLineup({ tiles, label }: { tiles: SavedTile[]; label?: string }) {
  const filled = tiles.filter((t) => t.name);
  return (
    <ol className="shared-party-lineup" aria-label={partyAriaLabel(tiles, label)}>
      {tiles.map((t) => (
        <li
          key={t.slot}
          className={`shared-lineup-slot${t.name ? (t.fusionName ? ' has-fusion' : '') : ' is-empty'}`}
          title={t.title}
        >
          <span className="shared-lineup-no" aria-hidden="true">{ROMAN_SLOTS[t.slot - 1]}</span>
          {t.name ? (
            <>
              <span className="shared-lineup-sprite">
                <CreatureSprite name={t.name} sprite={t.sprite} klass={t.klass} size="md" />
              </span>
              <span className="shared-lineup-text">
                <strong>{t.name}</strong>
                {t.fusionName ? <em>+ {t.fusionName}</em> : <span className="shared-lineup-empty-note">No fusion</span>}
              </span>
            </>
          ) : (
            <span className="shared-lineup-text shared-lineup-empty-text">Empty slot</span>
          )}
        </li>
      ))}
      {filled.length === 0 && <li className="shared-lineup-note">No creatures listed.</li>}
    </ol>
  );
}
