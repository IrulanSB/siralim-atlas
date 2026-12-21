import { describe, expect, it } from 'vitest';
import type { Build } from '../../lib/types';
import { buildAcquisitionGuide } from '../../lib/guide';
import { validateBuild } from '../../lib/build';
import { buildIndexes } from '../../lib/data';
import { defaultPlaybookConfig, normalizePlaybookConfig, type PlaybookConfig } from '../../lib/playbookStore';
import { buildToMarkdown } from '../plan/export';
import { dataWithGuides, makeGuideFixtureCore } from '../guides/guideTestFixtures';
import {
  buildProvenanceLine, formatAtlasAttribution, resolveAtlasOrigin, sharedPilotNotes,
} from './playbookModel';

function configWith(overrides: Partial<PlaybookConfig>): PlaybookConfig {
  const base = defaultPlaybookConfig();
  return normalizePlaybookConfig({ ...overrides, detail: { ...base.detail, ...(overrides.detail ?? {}) } }, base);
}

function atlasFixture(stageId: 'early' | 'endgame' = 'early') {
  const { guide, builds } = makeGuideFixtureCore();
  const data = dataWithGuides(guide);
  const index = buildIndexes(data);
  const stage = guide.stages.find((s) => s.id === stageId)!;
  const copy: Build = JSON.parse(JSON.stringify(stage.build)) as Build;
  copy.id = `build_atlas_${stageId}`;
  copy.name = 'My saved Atlas copy';
  copy.updatedAt = '2026-12-21T08:00:00.000Z';
  copy.originGuideId = guide.id;
  copy.originStageId = stageId;
  void builds;
  return { guide, data, index, stage, copy };
}

describe('Atlas guide origin resolution for Playbook attribution', () => {
  it('shows Atlas curated badge + guide + stage + evidence for exact copies and keeps pilot notes', () => {
    const { guide, data, index, copy } = atlasFixture('early');
    const acquisition = buildAcquisitionGuide(copy, data, index);
    expect(acquisition.origin.kind).toBe('atlas');
    const atlas = resolveAtlasOrigin(copy, data, acquisition.origin);
    expect(atlas.isAtlas).toBe(true);
    expect(atlas.exact).toBe(true);
    expect(atlas.isEdited).toBe(false);
    expect(atlas.guide?.id).toBe(guide.id);
    expect(atlas.stage?.id).toBe('early');
    expect(atlas.badgeLabel).toBe('Atlas curated · Fixture Cleric Guide · Early');
    expect(atlas.evidenceLabel).toBe('Simulated · Strong engine support');

    // Endgame copy uses the endgame stage label.
    const endgame = atlasFixture('endgame');
    const endgameAcq = buildAcquisitionGuide(endgame.copy, endgame.data, endgame.index);
    const endgameAtlas = resolveAtlasOrigin(endgame.copy, endgame.data, endgameAcq.origin);
    expect(endgameAtlas.exact).toBe(true);
    expect(endgameAtlas.badgeLabel).toBe('Atlas curated · Fixture Cleric Guide · Endgame');

    // Guide summary / overview / commentary / stage override / evidence / gaps flow through pilot notes.
    const notes = sharedPilotNotes(acquisition.origin);
    const byKey = new Map(notes.map((n) => [n.key, n]));
    expect(notes.map((n) => n.key)).toEqual([
      'description', 'setup', 'turnOrder', 'macros', 'statPriorities', 'matchups', 'weakness', 'whenToUse',
      'gate', 'mandatory', 'anointNotes', 'relicNotes', 'changelog', 'evidence', 'evidenceSummary',
      'knownModelGaps', 'provenanceNote',
    ]);
    expect(byKey.get('description')?.text).toContain('fixture Atlas build guide summary');
    expect(byKey.get('setup')?.text).toContain('FIXTURE_GUIDE_OVERVIEW_UNIQUE');
    expect(byKey.get('turnOrder')?.text).toBe('STAGE_TURN_ORDER_UNIQUE');
    expect(byKey.get('macros')?.text).toBe('GUIDE_MACROS');
    expect(byKey.get('evidence')?.text).toBe('Simulated · Strong engine support');
    expect(byKey.get('evidenceSummary')?.text).toContain('FIXTURE_EVIDENCE_SUMMARY');
    expect(byKey.get('knownModelGaps')?.text).toBe('FIXTURE_GAP_ONE\nFIXTURE_GAP_TWO');
    expect(byKey.get('provenanceNote')?.text).toContain('Atlas build guide');
    expect(byKey.get('provenanceNote')?.text).toContain('revision 2');

    const attribution = formatAtlasAttribution(acquisition.origin);
    expect(attribution).toContain('Atlas build guide "Fixture Cleric Guide"');
    expect(attribution).toContain('Early · RD 1–25');
    expect(attribution).toContain('curated by Atlas Test');
    expect(attribution).toContain('Simulated · Strong engine support');
    expect(attribution).toContain('revision 2');
    const provenance = buildProvenanceLine({
      build: copy, data, index, origin: acquisition.origin, shared: {
        record: null, isShared: false, isEdited: false, approved: false, badgeLabel: null,
      }, atlas,
    });
    expect(provenance).toBe(attribution);
  });

  it('demotes edited copies to "Based on Atlas guide — locally edited" without losing attribution', () => {
    const { guide, data, index, copy } = atlasFixture('early');
    const edited: Build = {
      ...JSON.parse(JSON.stringify(copy)) as Build,
      notes: 'My local edits.',
    };
    edited.party[0].creatureId = edited.party[0].creatureId; // unchanged loadout — notes-only edit stays exact
    const notesOnlyAtlas = resolveAtlasOrigin(edited, data, buildAcquisitionGuide(edited, data, index).origin);
    expect(notesOnlyAtlas.exact).toBe(true);

    // Changing the semantic loadout (artifact tier) marks the copy locally edited.
    const changed: Build = JSON.parse(JSON.stringify(copy)) as Build;
    changed.party[0].artifact.tier = 3;
    const acquisition = buildAcquisitionGuide(changed, data, index);
    expect(acquisition.origin.kind).toBe('atlas');
    expect(acquisition.origin.guideId).toBe(guide.id);
    const atlas = resolveAtlasOrigin(changed, data, acquisition.origin);
    expect(atlas.isAtlas).toBe(true);
    expect(atlas.exact).toBe(false);
    expect(atlas.isEdited).toBe(true);
    expect(atlas.badgeLabel).toBe('Based on Atlas guide — locally edited');
    expect(atlas.evidenceLabel).toBe('Simulated · Strong engine support');
    const provenance = buildProvenanceLine({
      build: changed, data, index, origin: acquisition.origin, shared: {
        record: null, isShared: false, isEdited: false, approved: false, badgeLabel: null,
      }, atlas,
    });
    expect(provenance).toContain('Atlas build guide "Fixture Cleric Guide"');
    expect(provenance).toContain('locally edited copy');
  });

  it('detects unattributed exact matches and ignores custom builds', () => {
    const { guide, data, index, stage } = atlasFixture('early');
    const unattributed: Build = JSON.parse(JSON.stringify(stage.build)) as Build;
    unattributed.id = 'build_unattributed';
    unattributed.name = 'Renamed exact copy';
    const acquisition = buildAcquisitionGuide(unattributed, data, index);
    expect(acquisition.origin.kind).toBe('atlas');
    const atlas = resolveAtlasOrigin(unattributed, data, acquisition.origin);
    expect(atlas.isAtlas).toBe(true);
    expect(atlas.exact).toBe(true);
    expect(atlas.badgeLabel).toBe('Atlas curated · Fixture Cleric Guide · Early');

    const custom: Build = {
      ...JSON.parse(JSON.stringify(unattributed)) as Build,
      id: 'build_custom',
    };
    custom.party[0].artifact.tier = 4;
    const customAcq = buildAcquisitionGuide(custom, data, index);
    expect(customAcq.origin.kind).toBe('custom');
    const empty = resolveAtlasOrigin(custom, data, customAcq.origin);
    expect(empty.isAtlas).toBe(false);
    expect(empty.badgeLabel).toBeNull();
    expect(sharedPilotNotes(customAcq.origin)).toEqual([]);
    expect(guide.id).toBe('atlas:fixture-cleric-guide');
  });
});

describe('Atlas attribution in Playbook Markdown export', () => {
  it('writes Atlas curated attribution, guide overview, stage commentary, evidence and gaps', () => {
    const { guide, data, index, copy } = atlasFixture('early');
    const issues = validateBuild(copy, data, index);
    const md = buildToMarkdown(copy, data, index, issues, {
      config: configWith({ sections: ['summary', 'commentary', 'notes'] }),
    });
    expect(md).toContain('Atlas build guide "Fixture Cleric Guide"');
    expect(md).toContain('Atlas curated · Fixture Cleric Guide · Early');
    expect(md).toContain('Simulated · Strong engine support');
    expect(md).toContain('### Atlas build guide summary & pilot notes');
    expect(md).toContain('FIXTURE_GUIDE_OVERVIEW_UNIQUE');
    expect(md).toContain('STAGE_TURN_ORDER_UNIQUE');
    expect(md).toContain('GUIDE_MACROS');
    expect(md).toContain('FIXTURE_EVIDENCE_SUMMARY');
    expect(md).toContain('FIXTURE_GAP_ONE\nFIXTURE_GAP_TWO');
    expect(md).toContain('#/guides/fixture-cleric-guide/early');
    expect(md).toContain('## Author commentary & macros');
    expect(md).not.toContain('Approved build');
    // Guide commentary belongs to the summary/commentary sections, not duplicated in Notes.
    const notesStart = md.indexOf('## Build notes & optimizer record');
    expect(notesStart).toBeGreaterThan(-1);
    expect(md.slice(notesStart)).not.toContain('FIXTURE_GUIDE_OVERVIEW_UNIQUE');

    const edited: Build = JSON.parse(JSON.stringify(copy)) as Build;
    edited.party[0].artifact.tier = 3;
    const editedIssues = validateBuild(edited, data, index);
    const editedMd = buildToMarkdown(edited, data, index, editedIssues, {
      config: configWith({ sections: ['summary', 'commentary', 'notes'] }),
    });
    expect(editedMd).toContain('Based on Atlas guide — locally edited');
    expect(editedMd).toContain('Original Atlas build guide: Fixture Cleric Guide');
    expect(editedMd).toContain('FIXTURE_GUIDE_OVERVIEW_UNIQUE');
    expect(editedMd).not.toContain('Approved build');
    expect(guide.slug).toBe('fixture-cleric-guide');
  });
});
