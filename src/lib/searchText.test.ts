import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  highlightTerms,
  highlightText,
  matchAllTerms,
  rankSearch,
  scoreFieldMatch,
  tokenizeQuery,
} from './searchText';

function html(node: React.ReactNode): string {
  return renderToStaticMarkup(React.createElement('div', null, node));
}

describe('tokenizeQuery', () => {
  it('lowercases, strips punctuation and deduplicates tokens', () => {
    expect(tokenizeQuery('  Hell-Knight!! ')).toEqual(['hell', 'knight']);
    expect(tokenizeQuery("Gorgon's Eye")).toEqual(['gorgons', 'eye']);
    expect(tokenizeQuery('burn BURN burn')).toEqual(['burn']);
    expect(tokenizeQuery('   ')).toEqual([]);
    expect(tokenizeQuery('---')).toEqual([]);
    expect(tokenizeQuery('')).toEqual([]);
  });
});

describe('scoreFieldMatch', () => {
  it('orders exact > prefix > whole-word token matches > token-prefix matches', () => {
    const tokens = tokenizeQuery('burn');
    const exact = scoreFieldMatch('Burn', tokens);
    const prefix = scoreFieldMatch('Burning', tokens);
    const allWords = scoreFieldMatch('World Burn', tokens);
    const tokenPrefix = scoreFieldMatch('World Burning', tokens);
    expect(exact.matched).toBe(true);
    expect(prefix.matched).toBe(true);
    expect(allWords.matched).toBe(true);
    expect(tokenPrefix.matched).toBe(true);
    expect(exact.score).toBeGreaterThan(prefix.score);
    expect(prefix.score).toBeGreaterThan(allWords.score);
    expect(allWords.score).toBeGreaterThan(tokenPrefix.score);
    expect(scoreFieldMatch('no match here', tokens)).toEqual({ score: 0, matched: false });
  });

  it('requires every term for a match and supports compact no-space matching', () => {
    const tokens = tokenizeQuery('hell knight');
    expect(scoreFieldMatch('Hell Knight', tokens).score).toBeGreaterThan(scoreFieldMatch('Knight of Hell', tokens).score);
    expect(scoreFieldMatch('Hell Knight', tokens).matched).toBe(true);
    expect(scoreFieldMatch('Hell', tokens).matched).toBe(false);
    const compact = scoreFieldMatch('Hellknight', tokens);
    expect(compact.matched).toBe(true);
    expect(compact.score).toBeGreaterThan(800);
    expect(scoreFieldMatch('', tokens)).toEqual({ score: 0, matched: false });
  });
});

describe('rankSearch', () => {
  it('ranks exact > prefix > all terms in primary > token-prefix > secondary matches', () => {
    const query = 'burn';
    const exact = rankSearch(query, { primary: ['Burn'], secondary: ['Deals damage'] });
    const prefix = rankSearch(query, { primary: ['Burning'], secondary: ['Deals damage'] });
    const allTerms = rankSearch(query, { primary: ['World Burn'], secondary: ['Deals damage'] });
    const tokenPrefix = rankSearch(query, { primary: ['World Burning'], secondary: ['Deals damage'] });
    const secondary = rankSearch(query, {
      primary: ['Fireball'],
      secondary: ['Deals burning damage'],
    });
    for (const result of [exact, prefix, allTerms, tokenPrefix, secondary]) {
      expect(result.matched).toBe(true);
    }
    expect(exact.score).toBeGreaterThan(prefix.score);
    expect(prefix.score).toBeGreaterThan(allTerms.score);
    expect(allTerms.score).toBeGreaterThan(tokenPrefix.score);
    expect(tokenPrefix.score).toBeGreaterThan(secondary.score);
  });

  it('supports multi-term primary and split primary fields', () => {
    const query = 'burn world';
    const allExact = rankSearch(query, { primary: ['Burn the World'] });
    const prefixOnly = rankSearch(query, { primary: ['Burning World'] });
    expect(allExact.matched).toBe(true);
    expect(prefixOnly.matched).toBe(true);
    expect(allExact.score).toBeGreaterThan(prefixOnly.score);
    const split = rankSearch('hell knight', { primary: ['Hell', 'Knight'] });
    expect(split.matched).toBe(true);
    expect(split.score).toBeGreaterThan(900);
  });

  it('requires all query terms to be present somewhere', () => {
    const partial = rankSearch('burn fire', { primary: ['Fireball'], secondary: ['Deals damage'] });
    expect(partial).toEqual({ score: 0, matched: false });
    const none = rankSearch('zzz', { primary: ['Amalgam'], secondary: ['A minion'] });
    expect(none).toEqual({ score: 0, matched: false });
  });

  it('includes secondary and keyword matches with lower scores than primary tiers', () => {
    const primary = rankSearch('relic', { primary: ['Relic'] });
    const secondary = rankSearch('relic', { primary: ['Amalgam'], secondary: ['A relic from the past'] });
    const keyword = rankSearch('relic', { primary: ['Amalgam'], keywords: ['relic', 'relic weapon'] });
    expect(secondary.matched).toBe(true);
    expect(keyword.matched).toBe(true);
    expect(secondary.score).toBeLessThan(primary.score);
    expect(keyword.score).toBeLessThan(primary.score);
    expect(primary.score).toBeGreaterThan(0);
    // Secondary/keyword hits also act as tie-break bonuses on top of a primary match.
    const withBonus = rankSearch('amalgam', {
      primary: ['Amalgamation'],
      secondary: ['Amalgam relic'],
      keywords: ['amalgam'],
    });
    const withoutBonus = rankSearch('amalgam', { primary: ['Amalgamation'] });
    expect(withBonus.score).toBeGreaterThan(withoutBonus.score);
  });

  it('treats an empty query as matching everything with score 0', () => {
    expect(rankSearch('', { primary: ['Anything'] })).toEqual({ score: 0, matched: true });
    expect(rankSearch('   ', {})).toEqual({ score: 0, matched: true });
  });
});

describe('matchAllTerms', () => {
  it('checks every query term against a haystack', () => {
    expect(matchAllTerms('Deals burning damage', 'burn dam')).toBe(true);
    expect(matchAllTerms('Deals burning damage', 'burn dmg')).toBe(false);
    expect(matchAllTerms('Deals burning damage', '')).toBe(true);
    expect(matchAllTerms('', 'burn')).toBe(false);
    expect(matchAllTerms(null, 'burn')).toBe(false);
  });
});

describe('highlightText', () => {
  it('wraps case-insensitive matches in mark.obs-hl and preserves surrounding text', () => {
    const result = html(highlightText('The Burning creature will burn.', 'burn'));
    expect(result).toBe(
      '<div>The <mark class="obs-hl">Burn</mark>ing creature will <mark class="obs-hl">burn</mark>.</div>',
    );
  });

  it('preserves whitespace and newlines verbatim', () => {
    const result = html(highlightText('one\n  burn   two', 'burn'));
    expect(result).toBe('<div>one\n  <mark class="obs-hl">burn</mark>   two</div>');
  });

  it('merges overlapping matches from multiple terms', () => {
    const result = html(highlightText('Burning', 'burn burning'));
    expect(result).toBe('<div><mark class="obs-hl">Burning</mark></div>');
    expect(result.match(/<mark/g)).toHaveLength(1);
  });

  it('handles regex-special punctuation, multiple terms and no-match/empty queries', () => {
    expect(highlightText('plain text', 'zzz')).toBe('plain text');
    expect(highlightText('plain text', '')).toBe('plain text');
    expect(highlightText('', 'burn')).toBe('');
    const special = html(highlightText('a+b [x] and a', 'a+b'));
    expect(special).toContain('<mark class="obs-hl">a</mark>');
    expect(special).toContain('<mark class="obs-hl">b</mark>');
    const multiple = html(highlightText('Fire and Ice', 'ice fire'));
    expect(multiple).toBe(
      '<div><mark class="obs-hl">Fire</mark> and <mark class="obs-hl">Ice</mark></div>',
    );
    expect(highlightTerms).toBe(highlightText);
  });
});
