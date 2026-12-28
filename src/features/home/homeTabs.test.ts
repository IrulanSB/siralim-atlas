import { describe, expect, it } from 'vitest';
import { compareRedirectPath, compareRedirectSearch, homeTabFromParam, homeTabParam } from './homeTabs';

describe('Builds page tab URL helpers', () => {
  it('maps tab params and legacy guides to Builds · Shared · Compare', () => {
    expect(homeTabFromParam('shared')).toBe('shared');
    expect(homeTabFromParam('compare')).toBe('compare');
    expect(homeTabFromParam('saved')).toBe('saved');
    expect(homeTabFromParam('guides')).toBe('saved');
    expect(homeTabFromParam(null)).toBeNull();
    expect(homeTabFromParam('other')).toBeNull();
    expect(homeTabParam('saved')).toBeNull();
    expect(homeTabParam('shared')).toBe('shared');
    expect(homeTabParam('compare')).toBe('compare');
  });

  it('canonicalizes legacy /compare deep links onto /builds?tab=compare while preserving params', () => {
    expect(compareRedirectSearch('')).toBe('?tab=compare');
    expect(compareRedirectPath('')).toBe('/builds?tab=compare');
    expect(compareRedirectSearch('?b=mine%3Abuild_1%2Clib%3Ashared%3Afoo&s=abc'))
      .toBe('?tab=compare&b=mine%3Abuild_1%2Clib%3Ashared%3Afoo&s=abc');
    expect(compareRedirectSearch('?tab=shared&b=x')).toBe('?tab=compare&b=x');
  });
});
