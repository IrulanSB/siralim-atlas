import type { CSSProperties } from 'react';
import { CreatureSprite } from '../../../components/ui';
import { GameIcon } from '../../../components/GameIcon';
import {
  menuItem, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../../components/ContextMenu';
import { copyTextToClipboard } from '../../../lib/submissions';
import type { Build, DataIndexes } from '../../../lib/types';

/**
 * Compact 6-slot party sprite strip for a contender card.
 * Primary creature sprite + partner (fusion) pin; each tile carries an
 * accessible label, and full fusion/trait detail lives in the Compare details drawer.
 */
export function PartyStrip({ build, index }: { build: Build; index: DataIndexes }) {
  const slots = Array.from({ length: 6 }, (_, i) => build.party?.[i]);
  const menu = useContextMenu();
  const ctx = useContextMenuDelegation(menu, (target) => {
    const tile = target.closest<HTMLElement>('.compare-party-tile:not(.is-empty)');
    if (!tile) return null;
    const name = tile.dataset.creatureName ?? '';
    const fusionName = tile.dataset.fusionName ?? '';
    const creatureId = tile.dataset.creatureId ?? '';
    if (!name) return null;
    const items: ContextMenuEntry[] = [
      menuItem('party-copy-name', 'Copy creature name', () => { void copyTextToClipboard(name); }),
    ];
    if (fusionName) {
      items.push(menuItem('party-copy-fusion', 'Copy fusion name', () => { void copyTextToClipboard(fusionName); }));
    }
    if (creatureId) {
      items.push(menuItem('party-open-codex', 'Open in Codex', () => {
        window.location.hash = `#/codex?entry=${encodeURIComponent(creatureId)}`;
      }));
    }
    return { label: `Creature actions: ${name}`, anchor: tile, items };
  });
  return (
    <div className="compare-party-strip" role="list" aria-label="Party lineup (6 slots)" {...ctx}>
      {slots.map((slot, i) => {
        const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) : null;
        const fusion = slot?.fusionId ? index.creatureById.get(slot.fusionId) : null;
        if (!slot?.creatureId) {
          return (
            <span
              key={i}
              role="listitem"
              className="compare-party-tile is-empty"
              aria-label={`Slot ${i + 1}: empty`}
            >
              <span className="compare-party-empty-mark" aria-hidden="true">–</span>
            </span>
          );
        }
        const primaryName = creature?.name ?? slot.creatureId;
        const fusionName = fusion?.name ?? slot.fusionId ?? null;
        const trait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) : null;
        const traitName = trait?.name ?? slot.artifactTraitId ?? null;
        const tooltipBits = [`S${i + 1} ${primaryName}${fusionName ? ` + ${fusionName}` : ''}`];
        if (traitName) tooltipBits.push(`${fusionName ? 'Fused trait' : 'Trait'}: ${traitName}`);
        if (creature?.klass) tooltipBits.push(creature.klass);
        const tooltip = tooltipBits.join(' · ');
        const style = creature?.klass
          ? ({ '--compare-tile-klass': `var(--class-${creature.klass.toLowerCase()}, var(--gold))` } as CSSProperties)
          : undefined;
        return (
          <span
            key={i}
            role="listitem"
            className={`compare-party-tile${fusionName ? ' has-fusion' : ''}`}
            aria-label={tooltip}
            data-klass={creature?.klass ?? undefined}
            data-creature-name={primaryName}
            data-fusion-name={fusionName ?? ''}
            data-creature-id={slot.creatureId ?? ''}
            tabIndex={0}
            style={style}
          >
            <span className="compare-party-slot">
              <CreatureSprite
                name={primaryName}
                sprite={creature?.sprite ?? null}
                klass={creature?.klass ?? null}
                size="sm"
              />
            </span>
            {creature?.klass && (
              <span className="compare-party-class-pin" aria-hidden="true">
                <GameIcon kind="class" id={creature.klass} size={10} label={creature.klass} animate="none" />
              </span>
            )}
            {fusionName && (
              <span className="compare-party-pin" aria-hidden="true">
                <CreatureSprite
                  name={fusionName}
                  sprite={fusion?.sprite ?? null}
                  klass={fusion?.klass ?? null}
                  size="xs"
                />
              </span>
            )}
          </span>
        );
      })}
      {menu.menu}
    </div>
  );
}
