import { describe, expect, it } from 'vitest';
import gemPropsJson from '../../public/data/gemProps.json';
import artifactModsJson from '../../public/data/artifactMods.json';
import codexSnapshot from '../../data/snapshots/2026-12-19/game/codex.json';
import {
  GEM_PROPERTY_DESCRIPTIONS,
  PROPERTY_UNKNOWN_DESCRIPTION,
  artifactPropertyDescription,
  gemPropertyDescription,
  gemPropertyEffectText,
  humanizePropertyGameText,
  isBarePropertyName,
} from './propertyDescriptions';
import type { ArtifactMod, GemProp } from '../lib/types';

const gemProps = gemPropsJson as unknown as GemProp[];
const artifactMods = artifactModsJson as unknown as ArtifactMod[];
const snapshotTable = codexSnapshot as unknown as Record<string, { english?: string }>;

describe('curated gem property descriptions (N27)', () => {
  it('stores every curated description verbatim from the captured 2.0 game codex strings', () => {
    const entries = Object.values(GEM_PROPERTY_DESCRIPTIONS);
    expect(entries.length).toBe(gemProps.length);
    for (const entry of entries) {
      expect(snapshotTable[entry.sourceTag]?.english, entry.sourceTag).toBe(entry.text);
      expect(entry.text.trim().length).toBeGreaterThan(entry.name.trim().length);
    }
  });

  it('resolves Magnetic and Generous to their real in-game effect text', () => {
    const magnetic = gemProps.find((prop) => prop.key === 'MAGNETIC')!;
    const resolved = gemPropertyDescription(magnetic);
    expect(resolved.known).toBe(true);
    expect(resolved.source).toBe('Game');
    expect(resolved.text).toBe("The spell's potency is increased by 15% for each of the same Spell Gem equipped by your party.");
    expect(resolved.rawText).toBe("The spell's potency is increased by 15% for each of the same Spell Gem equipped by your party.");

    const generous = gemProps.find((prop) => prop.key === 'SHARED')!;
    const shared = gemPropertyDescription(generous);
    expect(shared.known).toBe(true);
    expect(shared.rawText).toBe('At the start of battle, your other creatures gain an [temporary]Ethereal copy of the Spell Gem, but it has only 1 {STAT_charge}.');
    expect(shared.text).toBe('At the start of battle, your other creatures gain an Ethereal copy of the Spell Gem, but it has only 1 Charge.');
    expect(shared.text.toLowerCase()).not.toBe(generous.name.toLowerCase());
    expect(shared.text.toLowerCase()).not.toContain('generous');
  });

  it('renders in-game placeholders as plain words without altering wording', () => {
    expect(humanizePropertyGameText('Part of the spell\'s potency is based on the caster\'s Current {STAT_health} instead of {STAT_intelligence}.'))
      .toBe("Part of the spell's potency is based on the caster's Current Health instead of Intelligence.");
    expect(humanizePropertyGameText('The Spell Gem\'s class is changed to {CLASS_Chaos}.')).toBe("The Spell Gem's class is changed to Chaos.");
    expect(humanizePropertyGameText('Creature has a chance to {ACTION_defend} after it casts the spell.')).toBe('Creature has a chance to defend after it casts the spell.');
    expect(humanizePropertyGameText('The spell\'s potency is increased by 5% for each {STAT_charge} the Spell Gem is missing.')).toBe("The spell's potency is increased by 5% for each Charge the Spell Gem is missing.");
  });

  it('covers all 28 committed gem properties: no known property describes itself with only its own name', () => {
    for (const prop of gemProps) {
      const resolved = gemPropertyDescription(prop);
      expect(resolved.known, prop.id).toBe(true);
      expect(resolved.source, prop.id).toBe('Game');
      expect(resolved.text.trim().length, prop.id).toBeGreaterThan(prop.name.trim().length);
      expect(isBarePropertyName(prop.name, resolved.text), `${prop.id}: ${resolved.text}`).toBe(false);
      expect(resolved.text.toLowerCase(), prop.id).not.toBe(prop.text.trim().toLowerCase());
      expect(gemPropertyEffectText(prop)).toBe(resolved.text);
    }
    // The only shard gem properties whose roll text repeats the name (or its base name) are these;
    // all of them now resolve to real descriptions.
    const bareIds = gemProps
      .filter((prop) => isBarePropertyName(prop.name, prop.text))
      .map((prop) => prop.id)
      .sort();
    expect(bareIds).toEqual(expect.arrayContaining([
      'gemprop:magnetic', 'gemprop:shared', 'gemprop:cascading', 'gemprop:singular',
    ]));
    for (const id of bareIds) {
      const prop = gemProps.find((item) => item.id === id)!;
      expect(gemPropertyDescription(prop).known, id).toBe(true);
    }
  });

  it('falls back to an explicit Unknown description for uncurated or bare-name properties', () => {
    const unknown = gemPropertyDescription({ key: 'NOT_A_REAL_KEY', name: 'Mystery Property', text: 'Mystery Property' });
    expect(unknown.known).toBe(false);
    expect(unknown.source).toBe('Unknown');
    expect(unknown.text).toBe(PROPERTY_UNKNOWN_DESCRIPTION);
    expect(unknown.text).toMatch(/not documented/i);
    expect(unknown.text).not.toBe('Mystery Property');

    // A non-bare text that came from the shard is kept as Game text rather than hidden.
    const real = gemPropertyDescription({ key: 'UNKNOWN_KEY', name: 'Some Property', text: 'Creature has a 5% chance to act again.' });
    expect(real).toMatchObject({ known: true, source: 'Game', text: 'Creature has a 5% chance to act again.' });
  });

  it('never leaves a bare-name artifact property description', () => {
    for (const mod of artifactMods) {
      const resolved = artifactPropertyDescription(mod);
      expect(resolved.known, mod.id).toBe(true);
      expect(isBarePropertyName(mod.name, resolved.text), mod.id).toBe(false);
    }
    expect(artifactPropertyDescription({ name: 'Bare', text: 'Bare' })).toMatchObject({
      known: false, source: 'Unknown', text: PROPERTY_UNKNOWN_DESCRIPTION,
    });
  });
});
