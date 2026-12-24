import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GLOSSARY_AUTO_LINK_TERM_COUNT, GLOSSARY_BY_ID, GLOSSARY_CATEGORY_ORDER, GLOSSARY_ENTRIES, glossaryCategories,
  codexCategoryHref, codexHref, glossaryCategoryCounts, glossaryQueryCounts, glossaryRelated, glossaryTokens,
  matchGlossaryIds, normalizeGlossaryText, openCodexEntry, resolveGlossaryEntry, searchGlossary,
  segmentGlossaryText, type GlossaryCategory, type GlossarySource,
} from './index';

const VALID_SOURCES: readonly GlossarySource[] = ['Game', 'Wiki', 'Game + Wiki', 'Unknown'];

interface ReferenceStatus {
  id: string;
  name: string;
  kind: string;
  text: string;
  meta?: { kind?: string; defaultDuration?: string };
}

function readReferenceStatuses(): ReferenceStatus[] {
  const file = path.join(process.cwd(), 'public', 'data', 'reference.json');
  const reference = JSON.parse(fs.readFileSync(file, 'utf8')) as { statuses: ReferenceStatus[] };
  return reference.statuses;
}

describe('glossary catalog integrity', () => {
  it('has unique term ids, valid categories/sources and resolves every related id', () => {
    const ids = new Set<string>();
    const autoTerms = new Map<string, string>();
    for (const entry of GLOSSARY_ENTRIES) {
      expect(entry.id, entry.title).toMatch(/^term:[a-z0-9-]+$/);
      expect(ids.has(entry.id), `duplicate id ${entry.id}`).toBe(false);
      ids.add(entry.id);
      expect(GLOSSARY_CATEGORY_ORDER).toContain(entry.category);
      expect(VALID_SOURCES).toContain(entry.source);
      expect(entry.title.trim().length, entry.id).toBeGreaterThan(0);
      expect(entry.kind.trim().length, entry.id).toBeGreaterThan(0);
      expect(entry.summary.trim().length, entry.id).toBeGreaterThan(12);
      expect(entry.aliases.length, entry.id).toBeGreaterThan(0);
      expect(entry.definition ?? entry.summary, entry.id).not.toMatch(/TODO|TBD|lorem/i);
      for (const fact of entry.details ?? []) {
        expect(fact.label.trim().length, entry.id).toBeGreaterThan(0);
        expect(fact.value.trim().length, entry.id).toBeGreaterThan(0);
      }
      for (const related of entry.related ?? []) {
        expect(GLOSSARY_BY_ID.has(related), `${entry.id} → missing related ${related}`).toBe(true);
        expect(related, `${entry.id} relates to itself`).not.toBe(entry.id);
      }
      for (const surface of entry.autoLink ?? []) {
        const normalized = normalizeGlossaryText(surface);
        const previous = autoTerms.get(normalized);
        expect(previous && previous !== entry.id ? `${surface}: ${previous} vs ${entry.id}` : '').toBe('');
        autoTerms.set(normalized, entry.id);
      }
    }
    expect(GLOSSARY_ENTRIES.length).toBeGreaterThan(90);
    expect(GLOSSARY_AUTO_LINK_TERM_COUNT).toBe(autoTerms.size);
    for (const category of GLOSSARY_CATEGORY_ORDER) {
      expect(glossaryCategoryCounts()[category], category).toBeGreaterThanOrEqual(5);
    }
    expect(glossaryCategories().map((category) => category.id)).toEqual([...GLOSSARY_CATEGORY_ORDER]);
  });

  it('keeps status entries verbatim against public/data/reference.json', () => {
    const statuses = readReferenceStatuses();
    expect(statuses).toHaveLength(38);
    const statusEntries = GLOSSARY_ENTRIES.filter((entry) => entry.category === 'status');
    expect(statusEntries).toHaveLength(statuses.length);
    expect(statusEntries.filter((entry) => entry.kind === 'Buff')).toHaveLength(18);
    expect(statusEntries.filter((entry) => entry.kind === 'Debuff')).toHaveLength(20);

    for (const row of statuses) {
      const slug = row.id.split(':')[1];
      const entry = GLOSSARY_BY_ID.get(`term:${slug}`);
      expect(entry, row.id).toBeTruthy();
      if (!entry) continue;
      expect(entry.title, row.id).toBe(row.name);
      expect(entry.category, row.id).toBe('status');
      expect(entry.kind, row.id).toBe(row.kind === 'buff' ? 'Buff' : 'Debuff');
      expect(entry.summary, row.id).toBe(row.text);
      expect(entry.definition, row.id).toBe(row.text);
      expect(entry.source, row.id).toBe('Game');
      const duration = row.meta?.defaultDuration ?? '';
      if (duration) expect(entry.duration, row.id).toBe(duration);
      else expect(entry.duration, row.id).toBeUndefined();
      expect(entry.autoLink, row.id).toContain(row.name);
      expect(resolveGlossaryEntry(slug)?.id).toBe(entry.id);
    }
  });

  it('resolves ids, slugs, titles and aliases including synonyms', () => {
    expect(resolveGlossaryEntry('term:confused')?.id).toBe('term:confused');
    expect(resolveGlossaryEntry('confused')?.id).toBe('term:confused');
    expect(resolveGlossaryEntry('CONFUSED')?.id).toBe('term:confused');
    expect(resolveGlossaryEntry('Confuse')?.id).toBe('term:confused');
    expect(resolveGlossaryEntry('Blinded')?.id).toBe('term:blind');
    expect(resolveGlossaryEntry('Taunt')?.id).toBe('term:taunting');
    expect(resolveGlossaryEntry('brimstone')?.id).toBe('term:brimstone');
    expect(resolveGlossaryEntry('Tier')?.id).toBe('term:artifact-tier');
    expect(resolveGlossaryEntry('Stun')).toBeNull();
    expect(resolveGlossaryEntry('Doom')).toBeNull();
    expect(resolveGlossaryEntry('')).toBeNull();
    expect(resolveGlossaryEntry(null)).toBeNull();
  });
});

describe('glossary search (aliases, categories, relevance)', () => {
  it('ranks exact titles and aliases first', () => {
    expect(searchGlossary('confused')[0]?.id).toBe('term:confused');
    expect(searchGlossary('confuse')[0]?.id).toBe('term:confused');
    expect(searchGlossary('blinded')[0]?.id).toBe('term:blind');
    expect(searchGlossary('burn')[0]?.id).toBe('term:burning');
    expect(searchGlossary('brimstone')[0]?.id).toBe('term:brimstone');
    expect(searchGlossary('power')[0]?.id).toBe('term:power');
    expect(searchGlossary('piety')[0]?.id).toBe('term:piety');
    expect(searchGlossary('stardust')[0]?.id).toBe('term:stardust');
    expect(searchGlossary('artifact tier')[0]?.id).toBe('term:artifact-tier');
  });

  it('matches category and kind terms and respects category filters', () => {
    const counts = glossaryCategoryCounts();
    const debuffs = searchGlossary('debuff', 'status');
    expect(debuffs.filter((entry) => entry.kind === 'Debuff')).toHaveLength(20);
    expect(debuffs.some((entry) => entry.kind === 'Buff' && !/debuff/i.test(entry.summary))).toBe(false);
    expect(searchGlossary('buff', 'status').filter((entry) => entry.kind === 'Buff')).toHaveLength(18);
    expect(searchGlossary('status', 'status')).toHaveLength(counts.status);
    expect(searchGlossary('currency', 'currency')).toHaveLength(counts.currency);
    expect(searchGlossary('', 'currency')).toHaveLength(counts.currency);
    expect(searchGlossary('', 'mechanic').every((entry) => entry.category === 'mechanic')).toBe(true);
    expect(searchGlossary('stardust', 'currency')[0]?.id).toBe('term:stardust');
    expect(searchGlossary('stardust', 'mechanic').some((entry) => entry.id === 'term:stardust')).toBe(false);
  });

  it('finds terms mentioned in definitions and how-to-get text (AND across tokens)', () => {
    const nether = searchGlossary('nether synthesis');
    expect(nether.some((entry) => entry.id === 'term:stardust' || entry.id === 'term:nether-stone')).toBe(true);
    expect(searchGlossary('goblet trials').some((entry) => entry.id === 'term:piety')).toBe(true);
    expect(searchGlossary('assassination mission').some((entry) => entry.id === 'term:trait-material')).toBe(true);
    expect(searchGlossary('zzzz-no-such-term')).toEqual([]);
    expect(glossaryTokens('  Nether   Synthesis ')).toEqual(['nether', 'synthesis']);
    expect(glossaryTokens('   ')).toEqual([]);
  });

  it('counts matches per category and returns related entries with known ids only', () => {
    const counts = glossaryQueryCounts('confused');
    expect(counts.all).toBe(searchGlossary('confused').length);
    expect(counts.status).toBeGreaterThanOrEqual(1);
    expect(counts.all).toBe(
      (Object.keys(counts) as Array<keyof typeof counts>)
        .filter((key) => key !== 'all')
        .reduce((sum, key) => sum + counts[key], 0),
    );
    const related = glossaryRelated(GLOSSARY_BY_ID.get('term:confused') ?? null);
    expect(related.map((entry) => entry.id)).toContain('term:debuff');
    expect(related.map((entry) => entry.id)).toContain('term:attack');
    expect(glossaryRelated(null)).toEqual([]);
  });
});

describe('glossary auto-detection', () => {
  it('matches whole words case-insensitively and preserves arbitrary text verbatim', () => {
    const text = 'Enemies are afflicted with Burning and Confused. CONFIRMED? No: <script>alert("Confused")</script>';
    const segments = segmentGlossaryText(text);
    expect(segments.map((segment) => segment.text).join('')).toBe(text);
    expect(segments.filter((segment) => segment.entry).map((segment) => segment.entry?.id)).toEqual([
      'term:afflicted', 'term:burning', 'term:confused', 'term:confused',
    ]);
    expect(matchGlossaryIds('Burning burns Burning')).toEqual(['term:burning']);
  });

  it('never matches inside words or plural/verb lookalikes (false-positive guard)', () => {
    const text = 'Confusedly, an unconfused creature is not Burning; a Guildhall, a Power cell, Powers and Crystal Shield stay plain.';
    const segments = segmentGlossaryText(text);
    expect(segments.map((segment) => segment.text).join('')).toBe(text);
    expect(segments.filter((segment) => segment.entry).map((segment) => segment.entry?.id)).toEqual(['term:burning']);
    // Common words that look like keywords are not auto-linked.
    expect(matchGlossaryIds('A powerful attack? The attacker attacks; the attack hits.')).toEqual(['term:attack']);
    expect(matchGlossaryIds('This artifact houses a relic; House of Cards is a realm object.')).toEqual([
      'term:artifact', 'term:relic',
    ]);
  });

  it('uses longest match for multi-word keywords', () => {
    const text = 'Ethereal Spell Gems are Sealed. Spell Gems fill Spell Slots and Trait Slots hold a Trait.';
    const segments = segmentGlossaryText(text);
    expect(segments.map((segment) => segment.text).join('')).toBe(text);
    const matched = segments.filter((segment) => segment.entry);
    expect(matched.map((segment) => segment.text)).toEqual([
      'Ethereal Spell Gems', 'Sealed', 'Spell Gems', 'Spell Slots', 'Trait Slots', 'Trait',
    ]);
    expect(matched.map((segment) => segment.entry?.id)).toEqual([
      'term:ethereal-spell-gem', 'term:sealed', 'term:spell-gem', 'term:spell-slot', 'term:trait-slot', 'term:trait',
    ]);
  });

  it('handles flexible whitespace and caps wrapped tips with limit', () => {
    const text = 'Burning\nand   Confused plus Frozen';
    expect(matchGlossaryIds(text, 2)).toEqual(['term:burning', 'term:confused']);
    const capped = segmentGlossaryText(text, 2);
    expect(capped.map((segment) => segment.text).join('')).toBe(text);
    expect(capped.filter((segment) => segment.entry)).toHaveLength(2);
    expect(capped.filter((segment) => segment.entry).map((segment) => segment.entry?.id)).toEqual([
      'term:burning', 'term:confused',
    ]);
    expect(segmentGlossaryText('', 5)).toEqual([]);
    expect(segmentGlossaryText('No keywords here.')).toEqual([{ text: 'No keywords here.', entry: null }]);
  });
});

describe('glossary Codex deep links', () => {
  it('builds hash deep links for glossary terms and raw entity ids', () => {
    expect(codexHref('confused')).toBe('#/codex?entry=term%3Aconfused');
    expect(codexHref('term:confused')).toBe('#/codex?entry=term%3Aconfused');
    expect(codexHref('Blinded')).toBe('#/codex?entry=term%3Ablind');
    expect(codexHref('brimstone')).toBe('#/codex?entry=term%3Abrimstone');
    expect(codexHref('creature:4080')).toBe('#/codex?entry=creature%3A4080');
    expect(codexHref('material:brute-stitches')).toBe('#/codex?entry=material%3Abrute-stitches');
    expect(codexHref('not a term')).toBe('#/codex?tab=terms&q=not%20a%20term');
    expect(openCodexEntry('confused')).toBe('#/codex?entry=term%3Aconfused');
  });

  it('builds category browse links', () => {
    expect(codexCategoryHref('status')).toBe('#/codex?tab=terms&termCat=status');
    expect(codexCategoryHref('currency')).toBe('#/codex?tab=terms&termCat=currency');
    expect(codexCategoryHref('all')).toBe('#/codex?tab=terms');
  });

  it('covers the mechanics and currencies playtest feedback calls out', () => {
    const expected: Array<[string, GlossaryCategory]> = [
      ['confused', 'status'], ['burning', 'status'], ['bleeding', 'status'], ['frozen', 'status'],
      ['silenced', 'status'], ['blind', 'status'], ['snared', 'status'], ['provoke', 'combat'],
      ['taunting', 'status'], ['leeching', 'status'], ['mending', 'status'], ['health', 'stat'],
      ['brimstone', 'currency'], ['granite', 'currency'], ['power', 'currency'], ['crystal', 'currency'],
      ['essence', 'currency'], ['stardust', 'currency'], ['piety', 'currency'], ['amber', 'currency'],
      ['emblem', 'currency'], ['glory', 'currency'], ['artifact-tier', 'mechanic'], ['spell-gem', 'mechanic'],
      ['nether-stone', 'mechanic'], ['relic', 'mechanic'], ['anointment', 'mechanic'], ['ascension', 'mechanic'],
      ['realm-instability', 'mechanic'], ['time-line-missing-guard', 'mechanic'],
    ];
    for (const [key, category] of expected) {
      if (key === 'time-line-missing-guard') {
        expect(resolveGlossaryEntry(key)).toBeNull();
        continue;
      }
      const entry = resolveGlossaryEntry(key);
      expect(entry, key).toBeTruthy();
      expect(entry?.category, key).toBe(category);
    }
    // No invented statuses: Stun/Doom/Regen are not real 2.0 statuses.
    for (const fake of ['stunned', 'stun', 'doom', 'regen']) {
      const hit = resolveGlossaryEntry(fake);
      expect(hit?.category === 'status' ? `${fake} should not be a status` : '').toBe('');
    }
  });
});
