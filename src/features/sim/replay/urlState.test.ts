import { describe, expect, it } from 'vitest';
import {
  parseBeat,
  parseNumbersTab,
  parseRngMode,
  readNumbersUrlState,
  readSearchParam,
  resolveActiveCompareScenario,
  scenarioDepthTag,
  setSearchParam,
  shortScenarioLabel,
  writeNumbersUrlState,
} from './urlState';

describe('Numbers/Replay URL state', () => {
  it('parses tab, beat, rng and scenario with safe defaults', () => {
    expect(readNumbersUrlState('?tab=replay&beat=72&rng=worst&scenario=library%3Agate%3A4080%3Ad1')).toEqual({
      tab: 'replay',
      beat: 72,
      rng: 'worst',
      scenario: 'library:gate:4080:d1',
    });
    expect(readNumbersUrlState('')).toEqual({ tab: 'breakdown', beat: null, rng: 'expected', scenario: null });
    expect(readNumbersUrlState('?tab=bogus&beat=-3&rng=nope')).toEqual({
      tab: 'breakdown', beat: null, rng: 'expected', scenario: null,
    });
    expect(parseNumbersTab('Coverage')).toBe('coverage');
    expect(parseRngMode('BEST')).toBe('best');
    expect(parseBeat('12.9')).toBe(12);
  });

  it('omits default values when serializing and preserves scenario/pick params', () => {
    expect(writeNumbersUrlState({ tab: 'breakdown', beat: null, rng: 'expected' })).toBe('');
    expect(writeNumbersUrlState({ tab: 'replay', beat: 72, rng: 'best', scenario: 'dummy' }))
      .toBe('?tab=replay&beat=72&rng=best&scenario=dummy');
    expect(writeNumbersUrlState({
      tab: 'coverage',
      search: '?pick=dummy&scenario=old',
      scenario: 'library%3Ax',
    })).toContain('tab=coverage');
    expect(writeNumbersUrlState({ tab: 'breakdown', search: '?pick=dummy&scenario=old', scenario: null }))
      .toBe('?pick=dummy');
  });

  it('sets and reads individual search params', () => {
    expect(setSearchParam('?b=mine%3Aa&scenario=dummy', 'scenario', 'library%3Ax'))
      .toBe('?b=mine%3Aa&scenario=library%253Ax');
    expect(setSearchParam('?b=mine%3Aa&scenario=dummy', 'scenario', null)).toBe('?b=mine%3Aa');
    expect(setSearchParam('', 'tab', 'replay')).toBe('?tab=replay');
    expect(readSearchParam('?scenario=library%3Ax', 'scenario')).toBe('library:x');
    expect(readSearchParam('?scenario=', 'scenario')).toBeNull();
  });

  it('resolves the active compare scenario from URL, fallback, then first pick', () => {
    const keys = ['dummy', 'enemy-attack', 'library:realm:pack:amalgam-gardens:rd64'];
    expect(resolveActiveCompareScenario('?scenario=enemy-attack', keys)).toBe('enemy-attack');
    expect(resolveActiveCompareScenario('?scenario=missing', keys, 'library:realm:pack:amalgam-gardens:rd64'))
      .toBe('library:realm:pack:amalgam-gardens:rd64');
    expect(resolveActiveCompareScenario('', keys)).toBe('dummy');
    expect(resolveActiveCompareScenario('?scenario=dummy', [])).toBe('');
  });

  it('shortens verbose scenario labels and extracts RD tags', () => {
    expect(shortScenarioLabel('Amalgam Gardens — representative pack (RD 64)')).toBe('Amalgam Gardens');
    expect(shortScenarioLabel('Training Dummy')).toBe('Training Dummy');
    expect(shortScenarioLabel('A very long scenario name that exceeds the compact limit', 18))
      .toBe('A very long scena…');
    expect(scenarioDepthTag('Amalgam Gardens — representative pack (RD 64)')).toBe('RD 64');
    expect(scenarioDepthTag('Training Dummy')).toBeNull();
  });
});
