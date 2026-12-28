import { describe, expect, it } from 'vitest';
import {
  DATA_OVERVIEW_SECTIONS,
  dataRedirectTarget,
  dataSectionToView,
  defaultDataSection,
  explorerCategoryForSection,
  explorerSectionForCategory,
  isDataOverviewSectionId,
  isDataSectionId,
  parseDataSection,
} from './dataSections';
import { EXPLORER_CATEGORIES } from './explorer';

describe('Data section fold helpers', () => {
  it('lists every overview table/tool and every explorer category as a valid section', () => {
    expect(DATA_OVERVIEW_SECTIONS.map((section) => section.id)).toEqual([
      'overview', 'coverage', 'sources', 'matches', 'gaps', 'rules', 'registry', 'shared', 'snapshot',
    ]);
    for (const section of DATA_OVERVIEW_SECTIONS) {
      expect(isDataOverviewSectionId(section.id), section.id).toBe(true);
      expect(isDataSectionId(section.id), section.id).toBe(true);
      expect(dataSectionToView(section.id)).toBe('overview');
      expect(explorerCategoryForSection(section.id)).toBeNull();
    }
    expect(isDataSectionId('explorer:all')).toBe(true);
    for (const category of EXPLORER_CATEGORIES) {
      const section = explorerSectionForCategory(category.id);
      expect(section).toBe(`explorer:${category.id}`);
      expect(isDataSectionId(section)).toBe(true);
      expect(dataSectionToView(section)).toBe('explorer');
      expect(explorerCategoryForSection(section)).toBe(category.id);
    }
    expect(isDataSectionId('explorer:bogus')).toBe(false);
    expect(isDataSectionId('nope')).toBe(false);
    expect(isDataSectionId(null)).toBe(false);
  });

  it('defaults match the legacy dataView landing sections', () => {
    expect(defaultDataSection('overview')).toBe('overview');
    expect(defaultDataSection('explorer')).toBe('explorer:all');
    expect(parseDataSection(null, null)).toEqual({ dataView: 'explorer', dataSection: 'explorer:all' });
    expect(parseDataSection(null, 'overview')).toEqual({ dataView: 'overview', dataSection: 'overview' });
    expect(parseDataSection('coverage', null)).toEqual({ dataView: 'overview', dataSection: 'coverage' });
    expect(parseDataSection('explorer:creatures', 'overview')).toEqual({ dataView: 'explorer', dataSection: 'explorer:creatures' });
    expect(parseDataSection('bogus', 'overview')).toEqual({ dataView: 'overview', dataSection: 'overview' });
    expect(parseDataSection('bogus', 'x')).toEqual({ dataView: 'explorer', dataSection: 'explorer:all' });
  });

  it('redirects legacy /data links into Codex Data while preserving query params', () => {
    const bare = dataRedirectTarget('');
    expect(bare).toBe('/codex?tab=data');
    const target = new URLSearchParams(dataRedirectTarget('?dataView=overview&utm=keep').split('?')[1]);
    expect(target.get('tab')).toBe('data');
    expect(target.get('dataView')).toBe('overview');
    expect(target.get('utm')).toBe('keep');
    const section = new URLSearchParams(dataRedirectTarget('?dataSection=explorer%3Acreatures&q=x').split('?')[1]);
    expect(section.get('tab')).toBe('data');
    expect(section.get('dataSection')).toBe('explorer:creatures');
    expect(section.get('q')).toBe('x');
  });
});
