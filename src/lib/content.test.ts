import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import creaturesWiki from '../../data/snapshots/2026-12-19/wiki/creatures_wiki.json';
import falseGodsWiki from '../../data/snapshots/2026-12-19/wiki/false_gods_wiki.json';
import godsWiki from '../../data/snapshots/2026-12-19/wiki/gods_wiki.json';
import realmsWiki from '../../data/snapshots/2026-12-19/wiki/realms_wiki.json';
import spellsWiki from '../../data/snapshots/2026-12-19/wiki/spells_wiki.json';
import cardsJson from '../../public/data/cards.json';
import creaturesJson from '../../public/data/creatures.json';
import materialsJson from '../../public/data/materials.json';
import metaJson from '../../public/data/meta.json';
import perksJson from '../../public/data/perks.json';
import referenceJson from '../../public/data/reference.json';
import relicsJson from '../../public/data/relics.json';
import rulesJson from '../../public/data/rules.json';
import spellsJson from '../../public/data/spells.json';
import traitsJson from '../../public/data/traits.json';
import { ALL_FORMULAS, FORMULA_HONESTY_LABELS, formulaById } from '../data/formulas';
import {
  allFormulaDetailIds, formulaByDetailId, formulaCodexHref, formulaEntryId, formulaEntryKey, formulaGroupFor,
  formulaReferenceKindLabel, formulaReferenceLink,
} from './formulaCodex';
import {
  DEFAULT_RIDDLE_TEMPLATES, answerParsedRiddle, buildRiddleIndex, cleanRiddleInput, extractRiddleKeywords,
  parseRiddleInput, resolveRiddleTemplates, searchRiddleKeywords, solveRiddleInput,
} from './riddleSolver';
import type { RiddleData } from './riddleSolver';
import { buildIndexes } from './sim/dataCore';
import { STATUS_LIST } from './sim/statusRegistry';
import {
  confidenceLabel, coveragePartition, evidenceKind, formatSourceRegistry, neutralizeWording, sourceLabel, sourceTone,
} from './sourceLabels';
import type { CoverageLike } from './sourceLabels';
import { containsStatusName, renderStatusText } from './statusText';
import type { SourceClaim, AppData } from './types';
import {
  WIKI_BASE, creatureWikiUrl, falseGodWikiUrl, godWikiUrl, parseFalseGodName, parseMissionTarget, realmWikiUrl,
  resolveClaimEvidenceUrl, spellWikiUrl, wikiUrlForTitle,
} from './wikiLinks';
import { testEnv } from './advisor/testFixtures';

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
const BANNED = /verified|official|patch[-_ ]?(?:notes?|2\.0)|thylacinestudios/i;

function expectedTitleUrl(title: string): string {
  return WIKI_BASE + encodeURI(title.replace(/\s+/g, '_')).replace(/&/g, '%26');
}

describe('wiki links and source claim URLs', () => {
  it('matches committed wiki snapshot page titles for creatures, spells, gods, realms and false gods', () => {
    const checks: [WikiPages, (name: string) => string, string][] = [
      [creaturesWiki as unknown as WikiPages, creatureWikiUrl, 'creature'],
      [spellsWiki as unknown as WikiPages, spellWikiUrl, 'spell'],
      [godsWiki as unknown as WikiPages, godWikiUrl, 'god'],
      [realmsWiki as unknown as WikiPages, realmWikiUrl, 'realm'],
    ];
    for (const [wiki, urlFor, kind] of checks) {
      for (const [name, page] of Object.entries(wiki.pages)) {
        expect(urlFor(name), `${kind}: ${name}`).toBe(expectedTitleUrl(page.title ?? name));
      }
    }
    expect(creatureWikiUrl('Nightmare')).toBe(`${WIKI_BASE}Nightmare_(Creature)`);
    expect(creatureWikiUrl('4080')).toBe(`${WIKI_BASE}4080/Avatar`);
    expect(creatureWikiUrl('Phenominal Possum')).toBe(`${WIKI_BASE}Phenomenal_Possum`);
    expect(creatureWikiUrl("Grom'Met")).toBe(`${WIKI_BASE}Grom%E2%80%99met`);
    expect(spellWikiUrl('Colorwave (Chaos)')).toBe(`${WIKI_BASE}Colorwave`);
    expect(spellWikiUrl('Apocalypse')).toBe(`${WIKI_BASE}Apocalypse_(spell)`);
    expect(realmWikiUrl("Gambler's Hive")).toBe(`${WIKI_BASE}Gambler's_Hive`);
    expect(falseGodWikiUrl('Hydranox')).toBe(`${WIKI_BASE}Hydranox`);
    for (const name of falseGodNames) {
      const page = falseGodPages.pages[name];
      expect(page, `snapshot page for ${name}`).toBeTruthy();
      expect(falseGodWikiUrl(name), name).toBe(expectedTitleUrl(page.title ?? name));
    }
    expect(wikiUrlForTitle('Land of Breath & Balance')).toBe(`${WIKI_BASE}Land_of_Breath_%26_Balance`);
    expect(wikiUrlForTitle('')).toBe(WIKI_BASE);
  });

  it('resolves mission and entity claims to exact wiki pages and drops unsafe URLs', () => {
    const bishop = materials.find((entry) => entry.name === 'Bishop Totem')!;
    const mission = bishop.acquisition!.find((claim) => claim.kind === 'mission')!;
    expect(mission.label).toContain('target Imp Bishop');
    expect(parseMissionTarget(mission.label)).toBe('Imp Bishop');
    expect(resolveClaimEvidenceUrl(mission)).toBe(`${WIKI_BASE}Imp_Bishop`);

    let missionCount = 0;
    for (const entity of [...materials, ...traits]) {
      for (const claim of entity.acquisition ?? []) {
        if (claim.kind !== 'mission') continue;
        const target = parseMissionTarget(claim.label);
        expect(target, claim.label).toBeTruthy();
        expect(creatureNames.has(target!), target!).toBe(true);
        expect(resolveClaimEvidenceUrl(claim), claim.label).toBe(creatureWikiUrl(target!));
        missionCount += 1;
      }
    }
    expect(missionCount).toBeGreaterThan(2500);
    expect(resolveClaimEvidenceUrl(traits.find((e) => e.name === 'Flesh Rot')!.acquisition!.find((c) => c.kind === 'mission')!))
      .toBe(`${WIKI_BASE}Abomination_Brute`);

    const brute = (creaturesJson as unknown as Array<{ name: string; acquisition: SourceClaim[] }>).find((e) => e.name === 'Abomination Brute')!;
    const bruteClaim = brute.acquisition.find((claim) => claim.evidenceUrl)!;
    expect(resolveClaimEvidenceUrl(bruteClaim)).toMatch(/^https:\/\/siralimultimate\.wiki\.gg\/wiki\/[A-Za-z]/);
    expect(resolveClaimEvidenceUrl(bruteClaim)).not.toContain('/Creatures');
    expect(resolveClaimEvidenceUrl(spells.find((e) => e.name === 'Absolute Corruption')!.acquisition!.find((c) => c.evidenceUrl?.endsWith('/Absolute_Corruption'))!))
      .toBe(`${WIKI_BASE}Absolute_Corruption`);
    expect(resolveClaimEvidenceUrl(relics.find((e) => e.name === '5740-NG')!.acquisition![0])).toBe(`${WIKI_BASE}Reliquary`);
    expect(resolveClaimEvidenceUrl(cards.find((e) => e.family === 'Abomination')!.acquisition![0])).toBe(`${WIKI_BASE}Cards`);
    const guildClaim = (creaturesJson as unknown as Array<{ name: string; acquisition: SourceClaim[] }>)
      .find((e) => e.name === 'Angel Bat')!.acquisition.find((claim) => claim.kind === 'guild')!;
    expect(resolveClaimEvidenceUrl(guildClaim)).toBe(`${WIKI_BASE}Guilds`);

    let falseGodCount = 0;
    for (const entity of [...perks, ...spells]) {
      for (const claim of entity.acquisition ?? []) {
        if (claim.kind !== 'falseGod') continue;
        const name = parseFalseGodName(claim);
        expect(name, claim.label).toBeTruthy();
        const url = resolveClaimEvidenceUrl(claim);
        expect(url, claim.label).toBe(falseGodWikiUrl(name!));
        expect(url).not.toMatch(/\/(Guilds|False_Gods)$/);
        expect(falseGodNames.has(name!)).toBe(true);
        falseGodCount += 1;
      }
    }
    expect(falseGodCount).toBeGreaterThan(600);
    expect(resolveClaimEvidenceUrl({
      kind: 'wiki-falsegod', label: 'Siralim Wiki — Guilds / False Gods table (Saint Althea)', evidenceUrl: `${WIKI_BASE}Guilds`,
    })).toBe(`${WIKI_BASE}Saint_Althea`);
    expect(resolveClaimEvidenceUrl({ kind: 'unknown', label: 'Bad', evidenceUrl: 'javascript:alert(1)' })).toBeUndefined();
    expect(resolveClaimEvidenceUrl(null)).toBeUndefined();
  });
});

describe('source labels, coverage partition and wording', () => {
  it('maps evidence aliases and claim objects to the locked source vocabulary', () => {
    for (const value of ['game-files', 'game', 'parser', 'GAME-FILES', 'Game Files', 'verified']) expect(sourceLabel(value)).toBe('Game');
    for (const value of ['wiki', 'community', 'siralimultimate.wiki.gg', 'Wiki']) expect(sourceLabel(value)).toBe('Wiki');
    for (const value of ['game+wiki', 'game-files+wiki', 'game-files+wiki+extra', 'game & wiki']) expect(sourceLabel(value)).toBe('Game + Wiki');
    for (const value of ['none', 'unknown', 'derived', 'proxy', '', null, undefined]) expect(sourceLabel(value)).toBe('Unknown');
    expect(sourceLabel({ evidence: 'game-files', confidence: 'verified' })).toBe('Game');
    expect(sourceLabel({ evidence: 'wiki', confidence: 'community' })).toBe('Wiki');
    expect(sourceLabel({ evidence: 'game+wiki', confidence: 'community' })).toBe('Game + Wiki');
    expect(sourceLabel({ evidence: 'none', confidence: 'verified' })).toBe('Unknown');
    expect(sourceLabel({ confidence: 'verified' })).toBe('Game');
    expect(sourceLabel({ confidence: 'community' })).toBe('Wiki');
    for (const value of ['game-files', 'wiki', 'game+wiki', 'none', 'unknown', 'verified', 'official', 'community', 'derived', 'proxy', 'template', null, undefined]) {
      expect(sourceLabel(value)).not.toMatch(BANNED);
      expect(sourceTone(value)).not.toMatch(BANNED);
      expect(evidenceKind(value)).not.toMatch(BANNED);
    }
    expect(evidenceKind('game-files')).toBe('game');
    expect(sourceTone('game+wiki')).toBe('both');
    expect(sourceTone('wiki')).toBe('wiki');
    expect(sourceTone('none')).toBe('unknown');

    expect(confidenceLabel('verified')).toBe('Game files');
    expect(confidenceLabel('verified', 'wiki')).toBe('Wiki');
    expect(confidenceLabel('community')).toBe('Wiki');
    expect(confidenceLabel('derived')).toBe('Derived');
    expect(confidenceLabel('proxy')).toBe('Proxy estimate');
    expect(confidenceLabel('template')).toMatch(/template/i);
    for (const value of ['official', 'unknown', '', undefined]) expect(confidenceLabel(value)).toBeNull();
    for (const c of ['verified', 'official', 'community', 'derived', 'proxy', 'template', 'unknown', 'Verified', 'Official', 'patch-notes']) {
      const label = confidenceLabel(c);
      if (label !== null) expect(label).not.toMatch(BANNED);
    }
  });

  it('partitions coverage percentages and snapshot coverage rows consistently', () => {
    const sample: CoverageLike = { total: 100, sourced: 90, unknownOnly: 10, bySource: { gameOnly: 20, wikiOnly: 60, gameAndWiki: 10, unknownOnly: 10 } };
    expect(coveragePartition(sample)).toMatchObject({
      total: 100, sourced: 90, unknownOnly: 10, gameOnly: 20, wikiOnly: 60, gameAndWiki: 10,
      unclassified: 0, hasBreakdown: true, sourcedPct: 90, unknownPct: 10,
      pct: { gameOnly: 20, wikiOnly: 60, gameAndWiki: 10, unknownOnly: 10 },
    });
    const partial = coveragePartition({ total: 10, sourced: 8, unknownOnly: 2, bySource: { gameOnly: 3, wikiOnly: 5, gameAndWiki: 0, unknownOnly: 2 } });
    expect(partial.gameOnly + partial.wikiOnly + partial.gameAndWiki + partial.unknownOnly + partial.unclassified).toBe(10);
    expect(partial.pct.unknownOnly).toBe(20);
    expect(coveragePartition({ total: 0, sourced: 0, unknownOnly: 0 }).sourcedPct).toBe(0);
    expect(coveragePartition(null)).toMatchObject({ total: 0, hasBreakdown: false });
    const legacy = coveragePartition({ total: 50, sourced: 40, unknownOnly: 10 });
    expect(legacy).toMatchObject({ hasBreakdown: false, gameOnly: 0, wikiOnly: 0, gameAndWiki: 0, unknownOnly: 10, unclassified: 40, sourcedPct: 80 });
    const coverage = metaJson.coverage as Record<string, CoverageLike>;
    for (const [key, row] of Object.entries(coverage)) {
      const p = coveragePartition(row);
      expect(p.hasBreakdown, key).toBe(true);
      expect(p.unclassified, key).toBe(0);
      expect(p.gameOnly + p.wikiOnly + p.gameAndWiki + p.unknownOnly, key).toBe(p.total);
      expect(p.sourced, key).toBe(p.gameOnly + p.wikiOnly + p.gameAndWiki);
      expect(p.sourced + p.unknownOnly, key).toBe(p.total);
    }
    expect(coveragePartition(coverage.materials).unknownOnly).toBe(17);
    expect(coveragePartition(coverage.spells).unknownOnly).toBe(0);
  });

  it('formats the source registry neutrally and drops legacy patch-note entries', () => {
    const entries = formatSourceRegistry(metaJson.sourceRegistry);
    expect(entries.map((e) => e.id)).toEqual(['game-files', 'wiki']);
    expect(entries.map((e) => e.kindLabel)).toEqual(['Game files', 'Wiki']);
    expect(entries.every((e) => !BANNED.test(`${e.label} ${e.kindLabel}`))).toBe(true);
    expect(entries[1].url).toBe('https://siralimultimate.wiki.gg/');
    const filtered = formatSourceRegistry([
      { id: 'game-files', label: 'Installed 2.0 game files', kind: 'verified' },
      { id: 'patch-2.0', label: 'Official 2.0 patch notes', kind: 'official', url: 'https://store.steampowered.com/news/patch-notes' },
      { id: 'legacy', label: 'Developer patch notes archive', kind: 'official', url: 'https://thylacinestudios.com/patch-notes' },
      { id: 'wiki', label: 'Siralim Wiki', kind: 'wiki', url: 'https://siralimultimate.wiki.gg/' },
    ]);
    expect(filtered.map((e) => e.id)).toEqual(['game-files', 'wiki']);
    for (const entry of filtered) expect(`${entry.id} ${entry.label} ${entry.kindLabel} ${entry.url ?? ''}`).not.toMatch(BANNED);
    const other = formatSourceRegistry([
      { id: 'community-forum', label: 'Community forum notes', kind: 'forum' },
      { id: 'bad', label: 'Official patch notes', kind: 'official' },
    ]);
    expect(other).toMatchObject([{ kindLabel: 'Source', tone: 'unknown' }]);
    expect(formatSourceRegistry(rulesJson.sourceRegistry)).toHaveLength(2);
    expect(formatSourceRegistry(undefined)).toEqual([]);
    expect(formatSourceRegistry([null, 1, 'x'])).toEqual([]);
  });

});

describe('statusText rendering', () => {
  const html = (node: React.ReactNode): string => renderToStaticMarkup(React.createElement('div', null, node));

  it('leaves plain text untouched and detects aliases with icons, classes and preserved formatting', () => {
    const text = 'The quick brown fox jumps over the lazy dog.';
    expect(containsStatusName(text)).toBe(false);
    expect(renderStatusText(text)).toBe(text);
    expect(html(renderStatusText(text))).toBe(`<div>${text}</div>`);
    expect(renderStatusText('')).toBe('');
    expect(containsStatusName('')).toBe(false);

    const result = html(renderStatusText('The BURNING creature is Protected from poison.'));
    expect(result).toContain('class="status-term"');
    expect(result).toContain('data-kind="debuff"');
    expect(result).toContain('data-kind="buff"');
    for (const id of ['burning', 'protected', 'poisoned']) {
      expect(result).toContain(`data-status="${id}"`);
      expect(result).toMatch(new RegExp(`sprites/icons/statuses/${id}\\.png`));
    }
    expect(result).toContain('>BURNING</span>');
    expect(result).toContain('>Protected</span>');
    expect(result).toContain('>poison</span>');
    expect(result.match(/class="status-term"/g)).toHaveLength(3);

    const aliased = html(renderStatusText('A burn, a bleed and a ward.'));
    expect(aliased).toContain('data-status="burning"');
    expect(aliased).toContain('data-status="bleeding"');
    expect(aliased).toContain('data-status="warded"');
    expect(containsStatusName('A ward protects.')).toBe(true);

    const multiline = html(renderStatusText('Line one: Burning.\nLine two — Protected, then Weak!'));
    expect(multiline).toContain('.\nLine two — ');
    expect(multiline).toContain(', then ');
    expect(multiline).toContain('!</div>');
    expect(multiline).toContain('>Burning</span>');
    expect(multiline).toContain('>Weak</span>');

    const partial = 'agiled unburning blightedness poisoning scorner';
    expect(containsStatusName(partial)).toBe(false);
    expect(renderStatusText(partial)).toBe(partial);
    expect(html(renderStatusText('Burning'))).toContain('>Burning</span>');
    expect(html(renderStatusText('Burning'))).not.toContain('>ing<');
    expect(html(renderStatusText('Burning', { iconSize: 14, className: 'desc' }))).toContain('--gi-size:14px');
    expect(html(renderStatusText('Burning', { iconSize: 14, className: 'desc' }))).toContain('<span class="desc">');
    expect(html(renderStatusText('plain text', { className: 'desc' }))).toBe('<div><span class="desc">plain text</span></div>');
  });

  it('matches every canonical status name with the right icon and kind', () => {
    expect(STATUS_LIST).toHaveLength(38);
    for (const def of STATUS_LIST) {
      expect(containsStatusName(`Inflicts ${def.name} on the target.`), def.name).toBe(true);
      const result = html(renderStatusText(def.name));
      expect(result, def.name).toMatch(new RegExp(`sprites/icons/statuses/${def.id}\\.png`));
      expect(result, def.name).toContain(`data-kind="${def.kind}"`);
      expect(result, def.name).toContain(`data-status="${def.id}"`);
      expect(result, def.name).toContain(`>${def.name}</span>`);
    }
  });
});

describe('formula codex entries and links', () => {
  const { data, index } = testEnv();

  it('uses formula:<id> detail ids and resolves every curated formula', () => {
    for (const entry of ALL_FORMULAS) {
      const id = formulaEntryId(entry.id);
      expect(id).toBe(`formula:${entry.id}`);
      expect(formulaEntryKey(id)).toBe(entry.id);
      expect(formulaByDetailId(id)?.title).toBe(entry.title);
      expect(formulaByDetailId(entry.id)?.id).toBe(entry.id);
      expect(formulaGroupFor(entry.id)?.entries.some((item) => item.id === entry.id)).toBe(true);
      expect(FORMULA_HONESTY_LABELS).toContain(entry.label);
    }
    expect(formulaByDetailId('formula:missing')).toBeNull();
    expect(formulaEntryId(ALL_FORMULAS[0]!.id)).toBe('formula:stat-level-growth');
    expect(allFormulaDetailIds()).toHaveLength(ALL_FORMULAS.length);
  });

  it('builds shareable hrefs and resolves cross-links to real Codex entries', () => {
    const href = formulaCodexHref('spell-gem-capacity');
    expect(href.startsWith('#/codex?')).toBe(true);
    const params = new URLSearchParams(href.slice('#/codex?'.length));
    expect(params.get('tab')).toBe('formulas');
    expect(params.get('entryTab')).toBe('formulas');
    expect(params.get('entry')).toBe('formula:spell-gem-capacity');
    expect(formulaById('spell-gem-capacity')?.title).toBe('Spell Gem slots');
    const targets = new Set(ALL_FORMULAS.flatMap((entry) => entry.references.map((ref) => formulaReferenceLink(ref, data, index)))
      .filter((link): link is NonNullable<typeof link> => link !== null)
      .map((link) => `${link.tab}:${link.id}`));
    for (const target of ['creatures:creature:abomination-brute', 'traits:trait:adept-wizarding', 'perks:perk:evoker:expanded-mind', 'artifacts:artmod:spellgemslots', 'reference:status:agile']) {
      expect(targets.has(target), target).toBe(true);
    }
    expect(formulaReferenceLink({ kind: 'constant', id: 'personalityBoost' }, data, index)).toBeNull();
    expect(formulaReferenceLink({ kind: 'gameText', id: 'L_CODD_CREATURES_PERSONALITIES' }, data, index)).toBeNull();
    expect(formulaReferenceKindLabel('gameText')).toBe('Game text');
  });
});

function fixtureData(): RiddleData {
  return {
    creatures: [
      { id: 'creature:imp-bishop', name: 'Imp Bishop', klass: 'Life' },
      { id: 'creature:imp-hexer', name: 'Imp Hexer', klass: 'Nature' },
      { id: 'creature:venedon', name: 'Venedon', klass: 'Chaos' },
      { id: 'creature:aeolian', name: 'Aeolian', klass: 'Sorcery' },
    ],
    spells: [
      { id: 'spell:rupture', name: 'Rupture', klass: 'Chaos' },
      { id: 'spell:impale', name: 'Impale', klass: 'Chaos' },
      { id: 'spell:absolute-corruption', name: 'Absolute Corruption', klass: 'Death' },
    ],
    reference: {
      godsAndRealms: [
        { god: 'Venedon', realm: 'Caustic Reactor' },
        { god: 'Aeolian', realm: 'Unsullied Meadows' },
        { god: "T'mere M'rgo", realm: "Titan's Wound" },
      ],
    },
    rules: { riddleTemplates: DEFAULT_RIDDLE_TEMPLATES },
  };
}

describe('riddle parser', () => {
  it('parses all four templates, prefers spell over creature, and tolerates noisy input', () => {
    expect(parseRiddleInput('What class does the Imp Bishop belong to?')).toMatchObject({
      status: 'parsed', parsed: { kind: 'creature-class', templateId: 'L_D_RIDDLE1', subject: 'Imp Bishop', subjectKind: 'creature' },
    });
    expect(parseRiddleInput('Venedon rules over which Realm?')).toMatchObject({
      status: 'parsed', parsed: { kind: 'god-realm', templateId: 'L_D_RIDDLE2', subject: 'Venedon', subjectKind: 'god' },
    });
    expect(parseRiddleInput('Which god rules over Caustic Reactor?')).toMatchObject({
      status: 'parsed', parsed: { kind: 'realm-god', templateId: 'L_D_RIDDLE3', subject: 'Caustic Reactor', subjectKind: 'realm' },
    });
    expect(parseRiddleInput('What class does the Rupture spell belong to?')).toMatchObject({
      status: 'parsed', parsed: { kind: 'spell-class', templateId: 'L_D_RIDDLE4', subject: 'Rupture', subjectKind: 'spell' },
    });
    expect(parseRiddleInput('What class does the Imp Bishop spell belong to?')).toMatchObject({
      status: 'parsed', parsed: { kind: 'spell-class', templateId: 'L_D_RIDDLE4', subject: 'Imp Bishop' },
    });
    const prefixed = parseRiddleInput('  Stoyakoff:   “Venedon rules over which Realm?”  ');
    expect(prefixed).toMatchObject({ status: 'parsed', parsed: { kind: 'god-realm', subject: 'Venedon' } });
    expect(parseRiddleInput('Stoyakoff: Venedon rules over which Realm')).toMatchObject({
      status: 'parsed', parsed: { kind: 'god-realm', subject: 'Venedon' },
    });
    expect(parseRiddleInput('“Which god rules over Titan’s Wound?”')).toMatchObject({
      status: 'parsed', parsed: { kind: 'realm-god', subject: "Titan's Wound" },
    });
    expect(cleanRiddleInput('Stoyakoff: "Hello"')).toBe('Hello');
  });

});

describe('riddle matcher and keyword search', () => {
  const index = buildRiddleIndex(fixtureData());
  const solve = (text: string) => solveRiddleInput(index, text);

  it('answers templates, handles case/apostrophes, and reports unknown subjects honestly', () => {
    const creature = solve('What class does the Imp Bishop belong to?');
    expect(creature.answer).toMatchObject({
      entityName: 'Imp Bishop', factLabel: 'Class', answer: 'Life', answerLabel: 'Class: Life', source: 'Game + Wiki',
    });
    expect(creature.answer?.href).toContain('/codex?tab=creatures');
    expect(creature.answer?.question).toBe('What class does the Imp Bishop belong to?');
    expect(solve('Venedon rules over which Realm?').answer).toMatchObject({ entityName: 'Venedon', answer: 'Caustic Reactor' });
    expect(solve('Which god rules over Caustic Reactor?').answer).toMatchObject({ entityName: 'Caustic Reactor', answer: 'Venedon' });
    expect(solve('What class does the Rupture spell belong to?').answer).toMatchObject({ entityName: 'Rupture', answer: 'Chaos' });
    expect(answerParsedRiddle(index, {
      kind: 'realm-god', templateId: 'L_D_RIDDLE3', template: 'Which god rules over {1}?', templateSource: 'game-files',
      subject: 'titan’s wound', subjectKind: 'realm',
    })).toMatchObject({ answer: "T'mere M'rgo" });
    expect(solve('what class does the imp bishop belong to?').answer?.answer).toBe('Life');

    const unknown = solve('What class does the Imp Bishop spell belong to?');
    expect(unknown.parseStatus).toBe('parsed');
    expect(unknown.answer).toBeNull();
    expect(unknown.subjectIssue).toContain('No spell named “Imp Bishop”');
    expect(unknown.related?.rows[0]).toMatchObject({ entityName: 'Imp Bishop', entityKind: 'creature', answer: 'Life' });
  });

  it('searches exact, ambiguous, partial and full-sentence keywords', () => {
    const venedon = searchRiddleKeywords(index, 'Venedon');
    expect(venedon.exact).toBe(true);
    expect(venedon.rows.map((row) => `${row.fact}:${row.answer}`)).toEqual(['creature-class:Chaos', 'god-realm:Caustic Reactor']);
    expect(searchRiddleKeywords(index, 'aeolian').rows.map((row) => row.fact)).toEqual(['creature-class', 'god-realm']);
    const imp = searchRiddleKeywords(index, 'Imp Bishop');
    expect(imp.rows).toMatchObject([{ entityName: 'Imp Bishop', answerLabel: 'Class: Life' }]);
    expect(searchRiddleKeywords(index, 'Rupture').rows[0]).toMatchObject({ entityName: 'Rupture', answerLabel: 'Class: Chaos' });
    const partial = searchRiddleKeywords(index, 'imp bis');
    expect(partial.exact).toBe(false);
    expect(partial.rows[0]).toMatchObject({ entityName: 'Imp Bishop' });
    expect(partial.rows.some((row) => row.entityName === 'Imp Hexer')).toBe(false);
    expect(partial.rows.some((row) => row.entityName === 'Impale')).toBe(false);
    const impAll = searchRiddleKeywords(index, 'imp');
    expect(impAll.exact).toBe(false);
    expect(impAll.rows.map((row) => row.entityName)).toEqual(expect.arrayContaining(['Imp Bishop', 'Imp Hexer', 'Impale']));
    expect(searchRiddleKeywords(index, 'zzzznotathing')).toMatchObject({ rows: [], total: 0, exact: false });

    const unknown = solve('Who is the Riddle Dwarf Venedon?');
    expect(unknown).toMatchObject({ parseStatus: 'unknown', unknownRiddle: true });
    expect(unknown.keyword?.rows.some((row) => row.entityName === 'Venedon')).toBe(true);
    expect(extractRiddleKeywords('What class does the Imp Bishop spell belong to?')).toEqual(['imp', 'bishop']);
    expect(solve('   ')).toMatchObject({
      parseStatus: 'empty', parsed: null, answer: null, keyword: null, related: null, unknownRiddle: false,
    });
  });

  it('answers the quoted examples from committed public data', () => {
    const { data } = testEnv();
    const committed = buildRiddleIndex({
      creatures: data.creatures, spells: data.spells, reference: data.reference, rules: data.rules,
    });
    expect(solveRiddleInput(committed, 'What class does the Imp Bishop belong to?').answer).toMatchObject({ answer: 'Life' });
    expect(solveRiddleInput(committed, 'Venedon rules over which Realm?').answer).toMatchObject({ answer: 'Caustic Reactor' });
    expect(solveRiddleInput(committed, 'What class does the Rupture spell belong to?').answer).toMatchObject({ answer: 'Chaos' });
    expect(searchRiddleKeywords(committed, 'Imp Bishop').rows[0]).toMatchObject({ entityName: 'Imp Bishop', answer: 'Life' });
    expect(searchRiddleKeywords(committed, 'Rupture').rows[0]).toMatchObject({ entityName: 'Rupture', answer: 'Chaos' });
    expect(committed.counts.creatures).toBe(data.creatures.length);
    expect(committed.counts.spells).toBe(data.spells.length);
    expect(committed.counts.gods).toBe(30);
    expect(committed.counts.realms).toBe(30);
    expect(committed.godByName.size).toBe(30);
    expect(committed.realmByName.size).toBe(30);
  });
});
