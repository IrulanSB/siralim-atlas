import { describe, expect, it } from 'vitest';
import { visibleSnapshotNotes } from './DataOverview';

describe('DataOverview snapshot notes', () => {
  it('filters legacy atlasGuides keys and keeps the remaining ledger notes', () => {
    const notes = visibleSnapshotNotes({
      gameStrings: 'Installed 2.0 strings.',
      sharedBuilds: 'Owner-approved builds only.',
      scenarios: 'Scenario library notes.',
      atlasGuides: 'Atlas builds: curated guides.',
      atlasGuideBuilds: 'Any atlas key is removed.',
    });
    expect(notes.map(([key]) => key)).toEqual(['gameStrings', 'sharedBuilds', 'scenarios']);
  });

  it('tolerates missing snapshot notes', () => {
    expect(visibleSnapshotNotes(undefined)).toEqual([]);
    expect(visibleSnapshotNotes(null)).toEqual([]);
  });
});
