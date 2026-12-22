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

/** Compact six-sprite party strip: 18px primary sprite (+1px fusion pin) and dim empty slots. */
export function MiniParty({ tiles, label }: { tiles: SavedTile[]; label?: string }) {
  const filled = tiles.filter((t) => t.name);
  const aria = label ?? (filled.length === 0
    ? 'No creatures chosen yet'
    : `Party: ${filled.map((t) => (t.fusionName ? `${t.name} + ${t.fusionName}` : t.name)).join(', ')}`);
  return (
    <span className="hl-party" role="img" aria-label={aria}>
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
  );
}
