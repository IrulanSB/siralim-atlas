import type { CSSProperties } from 'react';
import { CreatureSprite } from '../../../components/ui';
import { GameIcon } from '../../../components/GameIcon';
import type { Build, DataIndexes } from '../../../lib/types';

/**
 * Compact 6-slot party sprite strip for a contender card.
 * Primary creature sprite + partner (fusion) pin; the full fusion/trait detail
 * lives in the native title tooltip.
 */
export function PartyStrip({ build, index }: { build: Build; index: DataIndexes }) {
  const slots = Array.from({ length: 6 }, (_, i) => build.party?.[i]);
  return (
    <div className="compare-party-strip" role="list" aria-label="Party lineup (6 slots)">
      {slots.map((slot, i) => {
        const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) : null;
        const fusion = slot?.fusionId ? index.creatureById.get(slot.fusionId) : null;
        if (!slot?.creatureId) {
          return (
            <span
              key={i}
              role="listitem"
              className="compare-party-tile is-empty"
              title={`Slot ${i + 1}: empty`}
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
            title={tooltip}
            aria-label={tooltip}
            data-klass={creature?.klass ?? undefined}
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
              <span className="compare-party-pin" title={`Partner: ${fusionName}`} aria-hidden="true">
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
    </div>
  );
}
