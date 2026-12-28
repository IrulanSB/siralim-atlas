import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SiralimExportPreviewPanel } from './ImportPreviewBits';
import { draftToBuild, parseSiralimExport } from '../../lib/siralimExport';
import { testData, testIndex } from '../playbook/playbookTestFixtures';

const SAMPLE = '========== CHARACTER ========== Iru, Animator Achievement Points: 514 / 5285 (9%) Time Played: 46:14:22 Game Version: 2.0.38    ========== CREATURES ========== Level 611 Animatus Personality: Clever  Animatus / Death  Health: 7360 Attack: 4600 Intelligence (9) : 16626 Defense: 3075 Speed: 4600  Innate Trait: Brilliant Creation This creature has 15% more {STAT_attack} and {STAT_intelligence} for each dead creature on your side, and 15% more {STAT_defense} and {STAT_speed} for each living creature on your side.  Artifact: Staff   59% Intelligence  59% Intelligence  59% Intelligence  59% Intelligence  83% Spell Potency  19% Arcane On Damage  (Empty Trait Slot)  Death Blossom  (Empty Nether Slot)  Spell Gems: Rapture Death Blossom Murder of Crows Putrescent Odor Finger of Death Wormrot Euthanasia  Relic: Triumvir (Rank 10) ------------------------';

const UNKNOWN = '========== CHARACTER ========== Nobody, Unknownspec Game Version: 9.9.9 ========== CREATURES ========== Level 5 Zorgblat Personality: Grumpy  Zorgblat / Chaos  Health: 1 Attack: 2 Intelligence (1) : 3 Defense: 4 Speed: 5  Innate Trait: Brilliant Creatoin This creature does things.  Artifact: Wand  50% Foo Bar  (Empty Trait Slot)  (Empty Nether Slot)  Spell Gems: Rapture Xyzzy Blah  Relic: Triumvirr (Rank 3) ========== PERKS ========== Perk One: 3';

describe('SiralimExportPreviewPanel', () => {
  it('renders recognized slots, unset-tier notes, missing fields and truncated notice', () => {
    const draft = parseSiralimExport(SAMPLE, testData);
    const build = draftToBuild(draft, testData, testIndex);
    const html = renderToStaticMarkup(createElement(SiralimExportPreviewPanel, { draft, build }));
    expect(html).toContain('data-siralim-export-preview');
    expect(html).toContain('In-game export read locally');
    expect(html).toContain('Iru');
    expect(html).toContain('Animator');
    expect(html).toContain('2.0.38');
    expect(html).toContain("Iru&#x27;s Animator build");
    expect(html).toContain('data-export-slot="1"');
    expect(html).toContain('Animatus');
    expect(html).toContain('Clever');
    expect(html).toContain('Brilliant Creation');
    expect(html).toContain('Staff');
    expect(html).toContain('tier not printed (unset)');
    expect(html).toContain('Intelligence');
    expect(html).toContain('Spell Potency');
    expect(html).toContain('Arcane On Damage');
    expect(html).toContain('Death Blossom');
    expect(html).toContain('Rapture');
    expect(html).toContain('Murder of Crows');
    expect(html).toContain('7 gems');
    expect(html).toContain('+4 manual slots so every printed gem is kept');
    expect(html).toContain('Triumvir');
    expect(html).toContain('Rank 10');
    expect(html).toContain('Not printed — set these later');
    expect(html).toContain('Artifact tier');
    expect(html).toContain('Spell Gem tiers');
    expect(html).toContain('Spell Gem properties');
    expect(html).toContain('Paste may be truncated');
    expect(html).toContain('Base stats printed in the export');
    expect(html).not.toContain('Not parsed yet (');
    expect(html).not.toContain('Unresolved (');
    // No native title tooltips; honest wording only.
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/Verified|Official/);
  });

  it('lists unresolved items, suggestions and not-parsed text for unknown input', () => {
    const draft = parseSiralimExport(UNKNOWN, testData);
    const build = draftToBuild(draft, testData, testIndex);
    const html = renderToStaticMarkup(createElement(SiralimExportPreviewPanel, { draft, build }));
    expect(html).toContain('Unresolved (8) — left empty');
    expect(html).toContain('Closest match: “Brilliant Creation” (not auto-applied)');
    expect(html).toContain('not recognized');
    expect(html).toContain('Triumvirr');
    expect(html).toContain('Xyzzy Blah (unrecognized)');
    expect(html).toContain('Not parsed yet (1)');
    expect(html).toContain('[PERKS] Perk One: 3');
    expect(html).toContain('Not printed — set these later');
    expect(html).not.toMatch(/\stitle=/);
  });
});
