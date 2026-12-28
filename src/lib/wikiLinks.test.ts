import { describe, expect, it } from 'vitest';
import creaturesJson from '../../public/data/creatures.json';
import materialsJson from '../../public/data/materials.json';
import traitsJson from '../../public/data/traits.json';
import spellsJson from '../../public/data/spells.json';
import perksJson from '../../public/data/perks.json';
import relicsJson from '../../public/data/relics.json';
import cardsJson from '../../public/data/cards.json';
import referenceJson from '../../public/data/reference.json';
import creaturesWiki from '../../data/snapshots/2026-12-19/wiki/creatures_wiki.json';
import spellsWiki from '../../data/snapshots/2026-12-19/wiki/spells_wiki.json';
import falseGodsWiki from '../../data/snapshots/2026-12-19/wiki/false_gods_wiki.json';
import realmsWiki from '../../data/snapshots/2026-12-19/wiki/realms_wiki.json';
import godsWiki from '../../data/snapshots/2026-12-19/wiki/gods_wiki.json';
import {
  WIKI_BASE,
  creatureWikiUrl,
  falseGodWikiUrl,
  godWikiUrl,
  parseFalseGodName,
  parseMissionTarget,
  realmWikiUrl,
  resolveClaimEvidenceUrl,
  spellWikiUrl,
  wikiUrlForTitle,
} from './wikiLinks';
import type { SourceClaim } from './types';

type WikiPage = { title?: string; wikitext?: string | null };
type WikiPages = { pages: Record<string, WikiPage> };
type ClaimEntity = { name?: string; family?: string; acquisition?: SourceClaim[]; unlock?: SourceClaim[] };

const creatureNames = new Set((creaturesJson as Array<{ name: string }>).map((entry) => entry.name));
const materials = materialsJson as unknown as ClaimEntity[];
const traits = traitsJson as unknown as ClaimEntity[];
const spells = spellsJson as unknown as ClaimEntity[];
const perks = perksJson as unknown as ClaimEntity[];
const relics = relicsJson as unknown as ClaimEntity[];
const cards = cardsJson as unknown as ClaimEntity[];
const reference = referenceJson as unknown as {
  falseGods: Array<{ name: string }>;
  guilds: Array<{ id: string; name: string }>;
  godsAndRealms: Array<{ god: string; realm: string }>;
  realms: Array<{ name: string; sourceUrl?: string }>;
};
const falseGodPages = falseGodsWiki as unknown as WikiPages;
const falseGodNames = new Set(reference.falseGods.map((row) => row.name));

function expectedTitleUrl(title: string): string {
  return WIKI_BASE + encodeURI(title.replace(/\s+/g, '_')).replace(/&/g, '%26');
}

function pageTitle(pages: WikiPages, name: string): string {
  const page = pages.pages[name];
  expect(page, `snapshot page for ${name}`).toBeTruthy();
  return page.title ?? name;
}

describe('exact Siralim Wiki URLs match the committed snapshot page titles', () => {
  it('builds exact creature URLs (including aliases, avatars and spelling fixes)', () => {
    const wiki = creaturesWiki as unknown as WikiPages;
    for (const [name, page] of Object.entries(wiki.pages)) {
      expect(creatureWikiUrl(name), name).toBe(expectedTitleUrl(page.title ?? name));
    }
    expect(creatureWikiUrl('Nightmare')).toBe(`${WIKI_BASE}Nightmare_(Creature)`);
    expect(creatureWikiUrl('4080')).toBe(`${WIKI_BASE}4080/Avatar`);
    expect(creatureWikiUrl('Phenominal Possum')).toBe(`${WIKI_BASE}Phenomenal_Possum`);
    expect(creatureWikiUrl("Grom'Met")).toBe(`${WIKI_BASE}Grom%E2%80%99met`);
    expect(creatureWikiUrl('Imp Bishop')).toBe(`${WIKI_BASE}Imp_Bishop`);
  });

  it('builds exact spell URLs (including the Colorwave multi-template page)', () => {
    const wiki = spellsWiki as unknown as WikiPages;
    for (const [name, page] of Object.entries(wiki.pages)) {
      expect(spellWikiUrl(name), name).toBe(expectedTitleUrl(page.title ?? name));
    }
    expect(spellWikiUrl('Colorwave (Chaos)')).toBe(`${WIKI_BASE}Colorwave`);
    expect(spellWikiUrl('Apocalypse')).toBe(`${WIKI_BASE}Apocalypse_(spell)`);
    expect(spellWikiUrl('Absolute Corruption')).toBe(`${WIKI_BASE}Absolute_Corruption`);
  });

  it('builds exact god, realm and False God URLs', () => {
    const gods = godsWiki as unknown as WikiPages;
    for (const [name, page] of Object.entries(gods.pages)) {
      expect(godWikiUrl(name), name).toBe(expectedTitleUrl(page.title ?? name));
    }
    const realms = realmsWiki as unknown as WikiPages;
    for (const [name, page] of Object.entries(realms.pages)) {
      expect(realmWikiUrl(name), name).toBe(expectedTitleUrl(page.title ?? name));
    }
    expect(realmWikiUrl("Gambler's Hive")).toBe(`${WIKI_BASE}Gambler's_Hive`);
    expect(godWikiUrl('Aeolian')).toBe(`${WIKI_BASE}Aeolian`);
    for (const name of falseGodNames) {
      expect(falseGodWikiUrl(name), name).toBe(expectedTitleUrl(pageTitle(falseGodPages, name)));
    }
    expect(falseGodWikiUrl('Hydranox')).toBe(`${WIKI_BASE}Hydranox`);
  });

  it('escapes titles safely and handles empty input', () => {
    expect(wikiUrlForTitle('Land of Breath & Balance')).toBe(`${WIKI_BASE}Land_of_Breath_%26_Balance`);
    expect(wikiUrlForTitle('')).toBe(WIKI_BASE);
  });
});

describe('source claims resolve to the exact wiki page for the thing', () => {
  it('Bishop Totem Assassination Mission target Imp Bishop links to Imp Bishop, not Creatures', () => {
    const bishop = materials.find((entry) => entry.name === 'Bishop Totem')!;
    const mission = bishop.acquisition!.find((claim) => claim.kind === 'mission')!;
    expect(mission.label).toContain('target Imp Bishop');
    expect(mission.evidenceUrl).toBe('https://siralimultimate.wiki.gg/wiki/Creatures');
    expect(resolveClaimEvidenceUrl(mission)).toBe('https://siralimultimate.wiki.gg/wiki/Imp_Bishop');
    expect(parseMissionTarget(mission.label)).toBe('Imp Bishop');
  });

  it('every Assassination Mission claim on materials and traits targets an existing creature page', () => {
    let checked = 0;
    for (const entity of [...materials, ...traits]) {
      for (const claim of entity.acquisition ?? []) {
        if (claim.kind !== 'mission') continue;
        const target = parseMissionTarget(claim.label);
        expect(target, claim.label).toBeTruthy();
        expect(creatureNames.has(target!), target!).toBe(true);
        const url = resolveClaimEvidenceUrl(claim);
        expect(url, claim.label).toBe(creatureWikiUrl(target!));
        expect(url, claim.label).not.toBe(`${WIKI_BASE}Creatures`);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(2500);
    // Trait mission claims name the creature whose material grants the trait.
    const fleshRot = traits.find((entry) => entry.name === 'Flesh Rot')!;
    const traitMission = fleshRot.acquisition!.find((claim) => claim.kind === 'mission')!;
    expect(resolveClaimEvidenceUrl(traitMission)).toBe(`${WIKI_BASE}Abomination_Brute`);
  });

  it('creature, spell, relic, card and guild claims keep their exact pages', () => {
    const brute = (creaturesJson as unknown as Array<{ name: string; acquisition: SourceClaim[] }>)
      .find((entry) => entry.name === 'Abomination Brute')!;
    const bruteClaim = brute.acquisition.find((claim) => claim.evidenceUrl)!;
    expect(resolveClaimEvidenceUrl(bruteClaim)).toMatch(/^https:\/\/siralimultimate\.wiki\.gg\/wiki\/[A-Za-z]/);
    expect(resolveClaimEvidenceUrl(bruteClaim)).not.toContain('/Creatures');

    const spell = spells.find((entry) => entry.name === 'Absolute Corruption')!;
    const spellClaim = spell.acquisition!.find((claim) => claim.evidenceUrl?.endsWith('/Absolute_Corruption'))!;
    expect(resolveClaimEvidenceUrl(spellClaim)).toBe(`${WIKI_BASE}Absolute_Corruption`);

    const relic = relics.find((entry) => entry.name === '5740-NG')!;
    expect(resolveClaimEvidenceUrl(relic.acquisition![0])).toBe(`${WIKI_BASE}Reliquary`);

    const card = cards.find((entry) => entry.family === 'Abomination')!;
    expect(resolveClaimEvidenceUrl(card.acquisition![0])).toBe(`${WIKI_BASE}Cards`);

    const guildClaim = (creaturesJson as unknown as Array<{ name: string; acquisition: SourceClaim[] }>)
      .find((entry) => entry.name === 'Angel Bat')!.acquisition.find((claim) => claim.kind === 'guild')!;
    expect(resolveClaimEvidenceUrl(guildClaim)).toBe(`${WIKI_BASE}Guilds`);
  });

  it('False God claims point at the named False God page instead of Guilds / False_Gods', () => {
    let checked = 0;
    for (const entity of [...perks, ...spells]) {
      for (const claim of entity.acquisition ?? []) {
        if (claim.kind !== 'falseGod') continue;
        const name = parseFalseGodName(claim);
        expect(name, claim.label).toBeTruthy();
        const url = resolveClaimEvidenceUrl(claim);
        expect(url, claim.label).toBe(falseGodWikiUrl(name!));
        expect(url).not.toMatch(/\/(Guilds|False_Gods)$/);
        expect(falseGodNames.has(name!)).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(600);
    const hydranox = perks.find((entity) =>
      (entity.acquisition ?? []).some((claim) => claim.kind === 'falseGod' && (claim.label ?? '').includes('Hydranox')))!;
    const claim = hydranox.acquisition!.find((item) => item.kind === 'falseGod' && (item.label ?? '').includes('Hydranox'))!;
    expect(resolveClaimEvidenceUrl(claim)).toBe(`${WIKI_BASE}Hydranox`);

    expect(resolveClaimEvidenceUrl({
      kind: 'wiki-falsegod',
      label: 'Siralim Wiki — Guilds / False Gods table (Saint Althea)',
      evidenceUrl: `${WIKI_BASE}Guilds`,
    })).toBe(`${WIKI_BASE}Saint_Althea`);
  });

  it('drops unsafe URLs when no exact wiki mapping exists', () => {
    expect(resolveClaimEvidenceUrl({ kind: 'unknown', label: 'Bad', evidenceUrl: 'javascript:alert(1)' })).toBeUndefined();
    expect(resolveClaimEvidenceUrl(null)).toBeUndefined();
  });
});
