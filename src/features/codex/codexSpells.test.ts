import { describe, expect, it } from 'vitest';
import { parseCodexUrl, writeCodexFilters } from './codexUrl';

describe('Codex spell filter URL state', () => {
  it('defaults spell sort/facets without changing existing deep links', () => {
    const state = parseCodexUrl(new URLSearchParams('tab=spells&sClass=Life&sNew=1&q=fire'));
    expect(state.tab).toBe('spells');
    expect(state.spellClass).toBe('Life');
    expect(state.spellNewOnly).toBe(true);
    expect(state.spellSort).toBe('name-asc');
    expect(state.spellFacets).toEqual({});
  });

  it('round-trips spell facets and sort while preserving unrelated params', () => {
    const params = new URLSearchParams(
      'tab=spells&spRole=damage,heal&spCov=exact&spSrc=godShop&spTgt=all-enemies&spChg=high&spOther=new2_0,ultimate&spSort=charges-desc&utm=keep',
    );
    const state = parseCodexUrl(params);
    expect(state.spellSort).toBe('charges-desc');
    expect(state.spellFacets).toEqual({
      role: ['damage', 'heal'],
      coverage: ['exact'],
      source: ['godShop'],
      targeting: ['all-enemies'],
      charges: ['high'],
      other: ['new2_0', 'ultimate'],
    });
    writeCodexFilters(params, state);
    expect(params.get('utm')).toBe('keep');
    expect(params.get('spSort')).toBe('charges-desc');
    expect(params.get('spRole')).toBe('damage,heal');
    expect(params.get('spCov')).toBe('exact');
    expect(params.get('spOther')).toBe('new2_0,ultimate');

    // Defaults remove spell params cleanly.
    state.spellSort = 'name-asc';
    state.spellFacets = {};
    writeCodexFilters(params, state);
    expect(params.get('spSort')).toBeNull();
    expect(params.get('spRole')).toBeNull();
    expect(params.get('spCov')).toBeNull();
    expect(params.get('utm')).toBe('keep');
  });

  it('drops unknown spell facet ids and invalid sort values', () => {
    const state = parseCodexUrl(new URLSearchParams(
      'tab=spells&spSort=nope&spRole=damage,bogus&spCov=bogus&spChg=low,bad',
    ));
    expect(state.spellSort).toBe('name-asc');
    expect(state.spellFacets).toEqual({ role: ['damage'], charges: ['low'] });
  });
});
