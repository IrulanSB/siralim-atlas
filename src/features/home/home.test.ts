import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import {
  MiniParty, SavedBuildRow, SharedBuildRow, savedOriginInfo, savedPartyTiles, savedSubmissionStatuses, sharedPartyTiles,
} from './HomePage';
import type { Build, SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import type { AtlasVoteEntry } from '../../lib/iruApi';
import type { SubmissionReceipt as Receipt } from '../../lib/submissions';
import {
  EvidenceBlock, ReactionBreakdown, RevisionBadge, RevisionDetails, SharedPagination, SortTh, VoteBadge,
} from './SharedCommunity';
import { EvidenceCharts } from './EvidenceCharts';
import { VotingBar } from './VotingBar';
import { SubmissionsPanel, ReceiptStatusChip, reviewerNoteSnippet } from './SubmissionsPanel';
import { PartyLineup } from './PartyStrip';
import {
  backendStatusLabel, hasRevisionInfo, humanizeVoteError, issueUrlForShared, liveVoteForShared, mergeVoteForRecord,
  mergedVoteForShared, nextSharedSort, sharedCreatureCount, sharedRevisionNumber, sharedSortState, sharedStatusBucket,
  snapshotVoteForRecord, sortSharedRecords, tagLabel, voteBreakdown, voteReactionBreakdown, voteTooltip, type VoteView,
} from './communityHelpers';
import { nextSavedSort, savedSortState, sortSavedBuilds } from './sortHelpers';
import { SiralimExportPreviewPanel } from './ImportPreviewBits';
import { draftToBuild, parseSiralimExport } from '../../lib/siralimExport';
import { findApprovedSharedRecord } from './SharedBuildPage';
import { compareRedirectPath, compareRedirectSearch, homeTabFromParam, homeTabParam } from './homeTabs';
import { PreviewRail, SavedBuildPreviewBody, SharedBuildPreviewBody } from './BuildPreviewRail';
import { BUILDS_RAIL_COLLAPSED_KEY, parseBuildsRailCollapsed } from './buildsRail';
import { localReceiptView } from '../account/ProfileLocalReceipts';
import { buildAcquisitionTasks } from '../../lib/acquisition';
import { dataWithShared, makeTestBuild, makeTestSharedRecord, testData, testIndex } from '../playbook/playbookTestFixtures';

const noop = () => {};
const inRouter = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, node));

function makeSharedRecord(overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  const build = makeTestBuild({ name: 'Fixture Shared Build' });
  return makeTestSharedRecord(build, {
    id: 'shared:fixture-cleric', slug: 'fixture-cleric', name: 'Fixture Shared Build', buildName: build.name,
    specName: 'Evoker', stage: 'guilds', stageLabel: 'Guilds · RD 415+', rd: 430, experimental: false,
    tags: ['endgame', 'boss-killer', 'combo', 'speed-farm'], author: 'Fixture Author', credit: 'Fixture Author',
    reviewer: 'Fixture Reviewer', reviewedAt: '2026-12-08T12:00:00.000Z', approvedAt: '2026-12-09T12:00:00.000Z',
    ...overrides,
  });
}

const liveVoteFixture: AtlasVoteEntry = {
  issueNumber: 41, up: 14, down: 2, heart: 3, laugh: 1, hooray: 2, confused: 0, rocket: 4, eyes: 1,
  total: 27, net: 12, capturedAt: '2026-12-22T12:00:00.000Z', stale: false,
};
const snapshotReactionsFixture = {
  up: 5, down: 2, heart: 1, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0,
  total: 8, net: 3, capturedAt: '2026-12-20T12:00:00.000Z',
};
const evidenceFixture: SharedBuildEvidence = {
  kind: 'simulated', generatedAt: '2026-12-21T12:00:00.000Z', dataVersion: '2026.12.19',
  coverage: { exact: 9, approx: 3, unmodeled: 2, exactPct: 64.3, approxPct: 21.4, modeledPct: 85.7, unmodeledPct: 14.3 },
  dummy: { expectedDamage: 123456, ttkTurns: 4.25, speed: 82, consistencyPct: 91.5 },
  enemy: { survivabilityPct: 77.8, control: 2.5, reliabilityPct: 84, ttkTurns: 5.5, enemyHpRemainingPct: 12.4 },
  score: 87, assumptionsCount: 14,
};

function makeVoteView(overrides: Partial<VoteView> = {}): VoteView {
  return { ...liveVoteFixture, source: 'live', ...overrides };
}

interface RichPreviewFixture {
  build: Build;
  creatureName: string;
  fusionName: string;
  artifactStatName: string;
  artifactTrickName: string;
  spellName: string;
  gemPropName: string;
  traitName: string;
  artTraitName: string;
  relicName: string;
  cardFamily: string;
  guildName: string;
  perkName: string;
  perkRanks: string;
  personalityName: string;
  acqTotal: number;
}

function makeRichPreviewBuild(): RichPreviewFixture {
  const base = makeTestBuild({
    id: 'preview_rich', name: 'Preview Rail Build',
    notes: 'Keep the wall up and rotate cooldowns.',
  });
  const creatureA = testData.creatures.find((c) => c.name === 'Aegis Angel') ?? testData.creatures[0];
  const creatureB = testData.creatures.find((c) => c.id !== creatureA.id) ?? testData.creatures[1];
  const trait = testData.traits[0];
  const artTrait = testData.traits[1] ?? trait;
  const spell = testData.spells[0];
  const gemProp = testData.gemProps[0];
  const statMod = testData.artifactMods.find((m) => m.category === 'stat')!;
  const trickMod = testData.artifactMods.find((m) => m.category === 'trick')!;
  const relic = testData.relics[0];
  const card = testData.cards[0];
  const guild = testData.reference.guilds[0];
  const perk = testData.perks.find((p) => p.specId === 'spec:evoker') ?? testData.perks[0];
  const personality = testData.rules.personalities?.[0];
  base.party = base.party.map((slot) => ({ ...slot }));
  base.party[0] = {
    ...base.party[0],
    creatureId: creatureA.id,
    fusionId: creatureB.id,
    artifactTraitId: artTrait.id,
    personality: personality?.id ?? null,
    artifact: {
      typeId: 'staff',
      tier: 15,
      extraUpgrade: true,
      statSlots: [statMod.id, null, null],
      trickSlots: [trickMod.id, null],
      spellSlotId: spell.id,
    },
    nether: {
      enabled: true,
      rarity: 120,
      traitIds: [trait.id, null, null],
      spellIds: [spell.id, null, null],
      extraGemSlots: 1,
      note: '',
    },
    gems: [{ spellId: spell.id, tier: 10, propertyIds: [gemProp.id] }],
  };
  base.party[1] = { ...base.party[1], creatureId: creatureB.id };
  base.perkRanks = { [perk.id]: 1 };
  base.perkOrder = [perk.id];
  base.anointments = [perk.id];
  base.relics = [{ id: 'relic-plan-1', relicId: relic.id, bearer: 0, rank: 5 }];
  base.cardTargets = { [card.id]: 2 };
  base.guildTargets = { [guild.id]: 10 };
  const tasks = buildAcquisitionTasks(base, testData, testIndex);
  base.acquisitionDone = tasks[0] ? [tasks[0].id] : [];
  return {
    build: base,
    creatureName: creatureA.name,
    fusionName: creatureB.name,
    artifactStatName: statMod.name,
    artifactTrickName: trickMod.name,
    spellName: spell.name,
    gemPropName: gemProp.name,
    traitName: trait.name,
    artTraitName: artTrait.name,
    relicName: relic.name,
    cardFamily: card.family,
    guildName: guild.name,
    perkName: perk.name,
    perkRanks: `1/${perk.ranks}`,
    personalityName: personality?.name ?? personality?.id ?? '',
    acqTotal: tasks.length,
  };
}

describe('home saved-build origin, rows and party helpers', () => {
  it('derives shared origin chips, local edit state, submission statuses and party tiles', () => {
    const rec = makeSharedRecord();
    const data = dataWithShared(rec);
    const base = makeTestBuild({ name: 'Shared copy', originSharedId: rec.id });
    const exact = savedOriginInfo(data, base);
    expect(exact).toMatchObject({ kind: 'shared', chipLabel: 'Shared · Fixture Author', edited: false });
    expect(exact.tooltip).toContain('Fixture Shared Build');
    const changed = { ...base, specializationId: 'spec:hell-knight' };
    const changedInfo = savedOriginInfo(data, changed);
    expect(changedInfo).toMatchObject({ kind: 'shared', edited: true });
    expect(changedInfo.tooltip).toContain('locally edited');
    expect(savedOriginInfo(data, { ...base, originSharedId: undefined })).toMatchObject({ kind: null, chipLabel: null, edited: false });

    const approvedRec = makeSharedRecord({ submissionId: 'sub_approved' });
    const statusData = dataWithShared(approvedRec);
    const b1 = makeTestBuild({ id: 'build_1', name: 'Approved build' });
    const b2 = makeTestBuild({ id: 'build_2', name: 'Pending build' });
    const b3 = makeTestBuild({ id: 'build_3', name: 'Changes build' });
    const b4 = makeTestBuild({ id: 'build_4', name: 'Declined build' });
    const receipts: Receipt[] = [
      { id: 'sub_approved', title: 'Approved build', slugHint: 'approved', createdAt: '2026-12-10T00:00:00.000Z', buildId: 'build_1', status: 'in-review' },
      { id: 'sub_pending', title: 'Pending build', slugHint: 'pending', createdAt: '2026-12-11T00:00:00.000Z', buildId: 'build_2', status: 'in-review' },
      { id: 'sub_changes', title: 'Changes build', slugHint: 'changes', createdAt: '2026-12-12T00:00:00.000Z', buildId: 'build_3', status: 'needs-changes', reviewerNote: 'Add relic tiers.' },
      { id: 'sub_declined', title: 'Declined build', slugHint: 'declined', createdAt: '2026-12-13T00:00:00.000Z', buildId: 'build_4', status: 'declined' },
      { id: 'sub_other', title: 'Other build', slugHint: 'other', createdAt: '2026-12-14T00:00:00.000Z', buildId: 'build_missing', status: 'in-review' },
    ];
    const statuses = savedSubmissionStatuses(statusData, [b1, b2, b3, b4], receipts);
    expect(statuses.get('build_1')).toBe('Approved');
    expect(statuses.get('build_2')).toBe('In review');
    expect(statuses.get('build_3')).toBe('Needs changes');
    expect(statuses.get('build_4')).toBe('Declined');
    expect(statuses.has('build_missing')).toBe(false);
    expect(savedSubmissionStatuses(statusData, [b1, b2], []).size).toBe(0);

    const tiles = savedPartyTiles(makeTestBuild(), testIndex);
    expect(tiles).toHaveLength(6);
    expect(tiles[0].name).toBe('Aegis Angel');
    expect(tiles.filter((t) => !t.name)).toHaveLength(5);
    expect(tiles[5].title).toBe('Empty slot VI');
  });

  it('renders MiniParty sprites, fusion pin, preview and empty slots without CSS-only checks', () => {
    const b = makeTestBuild();
    const partner = testData.creatures.find((c) => c.name !== 'Aegis Angel' && !c.id.includes('aegis'));
    if (partner) b.party[0] = { ...b.party[0], fusionId: partner.id };
    const tiles = savedPartyTiles(b, testIndex);
    const html = renderToStaticMarkup(createElement(MiniParty, { tiles }));
    expect((html.match(/class="hl-mini/g) ?? []).length).toBe(6);
    if (partner) {
      expect(html).toContain('hl-fusion-pin');
      expect(html).toContain(`+ ${partner.name}`);
      expect(html).toContain(`Party: Aegis Angel + ${partner.name}`);
    }
    expect((html.match(/role="img"/g) ?? []).length).toBe(1);
    expect(html).toContain('hl-party-preview');
    expect(html).toContain('hl-party-preview-tile');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('Aegis Angel');
    const emptyHtml = renderToStaticMarkup(createElement(MiniParty, {
      tiles: Array.from({ length: 6 }, (_, i) => ({ ...tiles[1], slot: i + 1, name: null })),
    }));
    expect((emptyHtml.match(/hl-mini is-empty/g) ?? []).length).toBe(6);
    expect(emptyHtml).not.toContain('hl-party-preview');
  });

  it('renders SavedBuildRow as a selectable master row with exception badges, rename and lean menu', () => {
    const rec = makeSharedRecord();
    const data = dataWithShared(rec);
    const b = makeTestBuild({ id: 'saved_fixture', name: 'Fixture Endgame Build', originSharedId: rec.id });
    const originInfo = savedOriginInfo(data, b);
    const buildProps = {
      build: b, sum: { error: 0, warning: 0, info: 0 }, originInfo, submissionStatus: 'In review' as const,
      tiles: savedPartyTiles(b, testIndex), specName: 'Evoker', position: 0, isRenaming: false, menuOpen: false,
      selected: true, renameDraft: '',
      onRenameDraft: noop, onBeginRename: noop, onCommitRename: noop, onCancelRename: noop,
      onSelect: noop, onOpen: noop, onToggleMenu: noop, onCloseMenu: noop, onShare: noop,
      onDuplicate: noop, onDelete: noop,
    };
    const html = inRouter(createElement(SavedBuildRow, buildProps));
    expect(html).toContain('hl-row hl-tr hl-saved-row build-card is-selected');
    expect(html).toContain('role="row"');
    expect(html).toContain('data-build-id="saved_fixture"');
    expect(html).toContain('data-selected="true"');
    expect(html).toContain('Fixture Endgame Build');
    expect(html).toContain('In review');
    expect(html).toContain('hl-submission-chip');
    expect(html).toContain('1/6 slots');
    expect(html).toContain('hl-partial-chip');
    expect(html).toContain('Shared · Fixture Author');
    expect(html).toContain('hl-spec-inline');
    expect(html).toContain('home-open-link');
    expect(html).toContain('aria-label="More actions for Fixture Endgame Build"');
    // Redundant columns/chips are dropped unless exceptional.
    expect(html).not.toContain('hl-col-status');
    expect(html).not.toContain('hl-col-origin');
    expect(html).not.toContain('>Legal<');
    for (const stale of ['home-playbook-link', 'home-numbers-link', '/playbook', '/numbers', 'home-submit-link', 'card-menu-pop']) {
      expect(html).not.toContain(stale);
    }
    const openHtml = inRouter(createElement(SavedBuildRow, { ...buildProps, menuOpen: true }));
    expect(openHtml).toContain('card-menu-pop');
    expect(openHtml).toContain('role="menu"');
    expect((openHtml.match(/role="menuitem"/g) ?? []).length).toBe(4);
    for (const item of ['Share…', 'Duplicate build', 'Submit build…', 'Delete build…']) expect(openHtml).toContain(item);
    expect(openHtml).not.toContain('Export JSON');
    expect(openHtml).toContain('home-submit-link');
    expect(openHtml).toContain('href="/build/saved_fixture/submit"');
    expect(openHtml).not.toContain('/submit?build=');
    expect(openHtml).not.toContain('/build/saved_fixture/upgrade');
    expect(openHtml).not.toContain('/build/saved_fixture/optimize');
    expect(openHtml).not.toContain('/build/saved_fixture/compare');
    const renamed = inRouter(createElement(SavedBuildRow, { ...buildProps, isRenaming: true, renameDraft: 'Fixture Endgame Build' }));
    expect(renamed).toContain('build-card-title-input');
    expect(renamed).toContain('aria-label="Rename Fixture Endgame Build"');
    const invalid = inRouter(createElement(SavedBuildRow, {
      ...buildProps, selected: false, sum: { error: 2, warning: 1, info: 0 },
      originInfo: { ...originInfo, edited: true }, submissionStatus: 'Needs changes',
    }));
    expect(invalid).toContain('2 errors');
    expect(invalid).toContain('1 warning');
    expect(invalid).toContain('Locally edited');
    expect(invalid).toContain('Needs changes');
    expect(invalid).not.toContain('is-selected');
    // Full 6/6 parties drop the redundant slot chip.
    const full = makeTestBuild({ id: 'saved_full', name: 'Full Roster' });
    full.party = full.party.map((slot, i) => ({ ...slot, creatureId: testData.creatures[i % testData.creatures.length].id }));
    const fullHtml = inRouter(createElement(SavedBuildRow, {
      ...buildProps, build: full, tiles: savedPartyTiles(full, testIndex), originInfo: { kind: null, chipLabel: null, tooltip: '', edited: false }, submissionStatus: null,
    }));
    expect(fullHtml).not.toContain('hl-partial-chip');
    expect(fullHtml).not.toContain('6/6 slots');
    expect(fullHtml).not.toContain('hl-submission-chip');
  });

  it('renders SharedBuildRow with approved-only lean cells, votes, revisions, credit and actions', () => {
    const rec = makeSharedRecord();
    const html = inRouter(createElement(SharedBuildRow, {
      rec, tiles: sharedPartyTiles(rec, testIndex), position: 0, onSaveCopy: noop,
      selected: true, onSelect: noop, onOpen: noop, onToggleMenu: noop, onCloseMenu: noop,
      onCopyLink: noop, onCopyCredit: noop,
    }));
    expect(html).toContain('hl-row hl-tr hl-shared-row shared-row is-selected');
    expect(html).toContain('role="row"');
    expect(html).toContain('data-shared-id="shared:fixture-cleric"');
    expect(html).toContain('data-shared-ref="fixture-cleric"');
    expect(html).toContain('data-selected="true"');
    expect(html).not.toContain('approved-badge');
    expect(html).toContain('Fixture Author');
    expect(html).toContain('<strong>Evoker</strong>');
    expect(html).toContain('Guilds');
    expect(html).toContain('RD 430');
    expect(html).toContain('hl-party');
    expect(html).toContain('href="/shared/fixture-cleric"');
    expect(html).toContain('shared-open-link');
    expect(html).toContain('Save a copy');
    expect(html).toContain('shared-save-copy-btn');
    expect(html).not.toContain('Details');
    expect(html).not.toContain('h-saved-card');
    // Cards menu + context menu expose Open / Save a copy / Copy link / Copy credit.
    const menuHtml = inRouter(createElement(SharedBuildRow, {
      rec, tiles: sharedPartyTiles(rec, testIndex), position: 0, onSaveCopy: noop, menuOpen: true,
      onToggleMenu: noop, onCloseMenu: noop, onCopyLink: noop, onCopyCredit: noop,
    }));
    expect(menuHtml).toContain('card-menu-pop');
    expect((menuHtml.match(/role="menuitem"/g) ?? []).length).toBe(4);
    for (const item of ['Open', 'Save a copy', 'Copy link', 'Copy credit']) expect(menuHtml).toContain(item);

    const partial = makeSharedRecord({ extras: { ...rec.extras, creatureCount: 4 }, experimental: true });
    const partialHtml = inRouter(createElement(SharedBuildRow, {
      rec: partial, tiles: sharedPartyTiles(partial, testIndex), position: 1, onSaveCopy: noop,
    }));
    expect(partialHtml).toContain('hl-partial-chip');
    expect(partialHtml).toContain('4/6');
    expect(partialHtml).toContain('Experimental');

    const votedRec = makeSharedRecord({
      issueNumber: 41, reactions: snapshotReactionsFixture, publishedRevision: 2, revisionHistory: [{ revision: 1 }, { revision: 2 }],
    });
    const snapshotHtml = inRouter(createElement(SharedBuildRow, {
      rec: votedRec, tiles: sharedPartyTiles(votedRec, testIndex), position: 0, onSaveCopy: noop,
    }));
    expect(snapshotHtml).toContain('vote-badge is-up');
    expect(snapshotHtml).toContain('▲ 3');
    expect(snapshotHtml).toContain('Revision 2');
    expect(snapshotHtml).toContain('hl-col-votes');
    const liveHtml = inRouter(createElement(SharedBuildRow, {
      rec: votedRec, tiles: sharedPartyTiles(votedRec, testIndex), position: 0, onSaveCopy: noop,
      vote: mergeVoteForRecord(votedRec, liveVoteFixture),
    }));
    expect(liveHtml).toContain('▲ 12');
    const noVote = makeSharedRecord();
    const emptyHtml = inRouter(createElement(SharedBuildRow, {
      rec: noVote, tiles: sharedPartyTiles(noVote, testIndex), position: 0, onSaveCopy: noop,
    }));
    expect(emptyHtml).toContain('vote-badge is-empty');

    const authorRec = makeSharedRecord({ author: 'Author Only', credit: 'Legacy Credit' });
    expect(inRouter(createElement(SharedBuildRow, {
      rec: authorRec, tiles: sharedPartyTiles(authorRec, testIndex), position: 0, onSaveCopy: noop,
    }))).toContain('class="shared-credit" data-shared-credit="author">Author Only</span>');
    const legacyRec = makeSharedRecord({ author: '', credit: 'Legacy Credit' });
    expect(inRouter(createElement(SharedBuildRow, {
      rec: legacyRec, tiles: sharedPartyTiles(legacyRec, testIndex), position: 0, onSaveCopy: noop,
    }))).toContain('class="shared-credit" data-shared-credit="credit">Legacy Credit</span>');
    const unknownRec = makeSharedRecord({ author: '', credit: '' });
    expect(inRouter(createElement(SharedBuildRow, {
      rec: unknownRec, tiles: sharedPartyTiles(unknownRec, testIndex), position: 0, onSaveCopy: noop,
    }))).toContain('class="shared-credit" data-shared-credit="unknown">Unknown submitter</span>');

    const lineup = renderToStaticMarkup(createElement(PartyLineup, { tiles: sharedPartyTiles(rec, testIndex) }));
    expect(lineup).toContain('shared-party-lineup');
    expect((lineup.match(/shared-lineup-slot/g) ?? []).length).toBe(6);
    expect(lineup).toContain('Aegis Angel');
    expect(lineup).toContain('Empty slot');
  });

  it('renders the rich visual build preview rail for saved and shared builds with real assets', () => {
    const fixture = makeRichPreviewBuild();
    const savedHtml = renderToStaticMarkup(createElement(SavedBuildPreviewBody, {
      build: fixture.build, data: testData, index: testIndex,
      originInfo: { chipLabel: 'Shared · Fixture Author', edited: false, tooltip: '' },
      submissionStatus: 'In review',
    }));
    for (const text of [
      'Saved build', 'Preview Rail Build', 'Evoker', 'Updated', 'Shared · Fixture Author', 'In review',
      'Party', '2/6', fixture.creatureName, fixture.fusionName, 'Innate', fixture.traitName,
      'Fused', 'Artifact', fixture.artTraitName, fixture.personalityName,
      'Artifacts', 'Staff', 'T15+', fixture.artifactStatName, fixture.artifactTrickName, fixture.spellName,
      'Netherstones', 'Rarity 120', '+1 gem slots', 'Trait', 'Spell',
      'Spell Gems', 'T10', fixture.gemPropName,
      'Relics', fixture.relicName, 'R5', 'Slot I',
      'Cards', fixture.cardFamily, 'Tier II',
      'Guilds', fixture.guildName, 'Rank 10 / 50',
      'Spec &amp; perks', fixture.perkName, fixture.perkRanks, 'Anointments',
      'Notes', 'Keep the wall up and rotate cooldowns.',
      'Checks', 'Acquisition', 'aria-valuenow="1"', `aria-valuemax="${fixture.acqTotal}"`,
      'bp-party-tile', 'bp-party-fusion', 'bp-item-row', 'bp-gem', 'bp-mini-tile', 'gi-',
    ]) expect(savedHtml, text).toContain(text);
    expect(savedHtml).not.toMatch(/\stitle=/);
    expect(savedHtml).not.toMatch(/Verified|Official/);

    const rec = makeSharedRecord({
      build: fixture.build,
      name: 'Preview Rail Build',
      submissionId: 'sub_preview_rich',
      publishedRevision: 2,
      description: 'A short shared summary, verbatim.',
      setup: 'Open with the wall, then burst.',
      author: 'Fixture Author',
      credit: 'Legacy Credit Should Not Win',
    });
    const sharedHtml = renderToStaticMarkup(createElement(SharedBuildPreviewBody, {
      rec, data: testData, index: testIndex, vote: makeVoteView(),
    }));
    for (const text of [
      'Shared build', 'Approved', 'By Fixture Author', 'data-shared-credit="author"', 'Guilds · RD 415+', 'RD 430',
      'Endgame', 'Boss killer', 'Summary', 'A short shared summary, verbatim.', 'Strategy', 'Open with the wall, then burst.',
      'vote-badge is-up', 'vote-breakdown', 'Revision', 'Preview Rail Build', 'Party', fixture.creatureName,
    ]) expect(sharedHtml, text).toContain(text);
    expect(sharedHtml).not.toContain('Legacy Credit Should Not Win');
    expect(sharedHtml).not.toMatch(/\stitle=/);

    const collapsed = renderToStaticMarkup(createElement(PreviewRail, {
      collapsed: true, onExpand: noop, onCollapse: noop, label: 'Build preview', footer: null,
      children: createElement('p', null, 'Preview body'),
    }));
    expect(collapsed).toContain('builds-rail-pane is-collapsed');
    expect(collapsed).toContain('builds-rail-collapsed');
    expect(collapsed).toContain('aria-label="Show build preview rail"');
    expect(collapsed).toContain('aria-expanded="false"');
    expect(collapsed).not.toContain('Preview body');
    expect(collapsed).not.toMatch(/\stitle=/);
    const expanded = renderToStaticMarkup(createElement(PreviewRail, {
      collapsed: false, onExpand: noop, onCollapse: noop, label: 'Build preview',
      footer: createElement('button', { type: 'button' }, 'Open build'),
      children: createElement('p', null, 'Preview body'),
    }));
    expect(expanded).toContain('builds-rail-body');
    expect(expanded).toContain('Preview body');
    expect(expanded).toContain('builds-rail-foot');
    expect(expanded).toContain('aria-label="Hide build preview rail"');
    expect(expanded).toContain('aria-expanded="true"');
    expect(expanded).not.toMatch(/\stitle=/);

    expect(BUILDS_RAIL_COLLAPSED_KEY).toBe('siralim.atlas.builds.railCollapsed');
    expect(parseBuildsRailCollapsed('1')).toBe(true);
    expect(parseBuildsRailCollapsed('0')).toBe(false);
    expect(parseBuildsRailCollapsed(null)).toBe(false);
  });
});

describe('home community votes, evidence, revisions and submissions', () => {
  it('merges live votes over snapshots, explains tooltips, maps errors and parses legacy issue URLs', () => {
    const rec = makeSharedRecord({ issueNumber: 41, reactions: snapshotReactionsFixture, submissionId: 'sub_fixture' });
    const snapshot = snapshotVoteForRecord(rec);
    expect(snapshot).toMatchObject({ up: 5, down: 2, total: 8, net: 3, source: 'snapshot', capturedAt: '2026-12-20T12:00:00.000Z' });
    const merged = mergeVoteForRecord(rec, liveVoteFixture);
    expect(merged).toMatchObject({ up: 14, down: 2, net: 12, total: 27, source: 'live', stale: false });
    expect(voteBreakdown(merged!).map((e) => e.count)).toEqual([14, 2, 3, 1, 2, 0, 4, 1]);
    expect(voteReactionBreakdown(merged!).map((e) => e.field)).toEqual(['heart', 'laugh', 'hooray', 'confused', 'rocket', 'eyes']);
    const liveById = { sub_fixture: { ...liveVoteFixture, id: 'sub_fixture', issueNumber: undefined } };
    expect(liveVoteForShared(liveById, rec)?.id).toBe('sub_fixture');
    expect(mergedVoteForShared(rec, liveById)).toMatchObject({ up: 14, down: 2, net: 12, source: 'live' });
    expect(liveVoteForShared({ 'fixture-cleric': { ...liveVoteFixture, issueNumber: undefined, id: 'x' } }, rec)?.id).toBe('x');
    const errorLive: AtlasVoteEntry = { ...liveVoteFixture, up: 0, down: 0, total: 0, net: 0, error: 'rate_limited' };
    expect(mergeVoteForRecord(rec, errorLive)).toMatchObject({ source: 'snapshot', up: 5, down: 2, net: 3 });
    expect(mergeVoteForRecord(rec, errorLive)?.error).toBeUndefined();
    const withoutSnapshot = makeSharedRecord({ issueNumber: 41 });
    expect(mergeVoteForRecord(withoutSnapshot, errorLive)).toMatchObject({ source: 'live', up: 0, net: 0, error: 'rate_limited' });
    expect(mergeVoteForRecord(withoutSnapshot, null)).toBeNull();

    const tip = voteTooltip(makeVoteView({ stale: true, warning: 'Backend request failed' }));
    expect(tip).toContain('Net +12');
    expect(tip).toContain('Up 14');
    expect(tip).toContain('Down 2');
    expect(tip).toContain('stale cached counts');
    expect(tip).toContain('live votes');
    expect(tip).not.toMatch(/github/i);
    expect(voteTooltip(null)).toBe('No votes yet');
    expect(humanizeVoteError('rate_limited')).toBe('rate limited — try again shortly');
    expect(humanizeVoteError('turnstile_required')).toBe('verification required');
    expect(humanizeVoteError('turnstile_failed')).toBe('verification failed — retry');
    expect(humanizeVoteError('not_found')).toBe('not found');
    expect(humanizeVoteError('')).toBe('unavailable');

    const legacy = makeSharedRecord({ issueNumber: 77 });
    expect(issueUrlForShared(legacy)).toBe('https://github.com/IrulanSB/siralim-atlas/issues/77');
    const withSource = makeSharedRecord({ issueNumber: 77, sourceUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/123#issue-1' });
    expect(issueUrlForShared(withSource)).toBe('https://github.com/IrulanSB/siralim-atlas/issues/123#issue-1');
    expect(issueUrlForShared(makeSharedRecord({ sourceUrl: 'https://example.com/video/1' }))).toBeNull();

    expect(backendStatusLabel('pending')).toBe('In review');
    expect(backendStatusLabel('changes_requested')).toBe('Needs changes');
    expect(backendStatusLabel('rejected')).toBe('Declined');
    expect(backendStatusLabel('published')).toBe('Approved');
    expect(sharedStatusBucket('pending')).toBe('in_review');
    expect(sharedStatusBucket('changes_requested')).toBe('needs_changes');
    expect(sharedStatusBucket('rejected')).toBe('declined');
    expect(sharedStatusBucket('published')).toBe('approved');
    expect(tagLabel('boss-killer')).toBe('Boss killer');
    expect(tagLabel('custom-tag')).toBe('custom tag');
    expect(sharedCreatureCount(makeSharedRecord())).toBe(1);
    expect(sharedCreatureCount(makeSharedRecord({ extras: { ...makeSharedRecord().extras, creatureCount: 4 } }))).toBe(4);
  });

  it('derives revision badges and renders vote badges, reaction breakdown, voting bar, evidence and revision components', () => {
    expect(hasRevisionInfo(makeSharedRecord())).toBe(false);
    expect(sharedRevisionNumber(makeSharedRecord())).toBe(1);
    const revised = makeSharedRecord({
      publishedRevision: 3, supersedes: 'shared:old-build',
      revisionHistory: [
        { revision: 1, title: 'First cut', approvedAt: '2026-11-01T12:00:00.000Z' },
        { revision: 2, title: 'Second cut', supersedes: 'shared:old-build', approvedAt: '2026-11-20T12:00:00.000Z' },
      ],
    });
    expect(hasRevisionInfo(revised)).toBe(true);
    expect(sharedRevisionNumber(revised)).toBe(3);

    const up = renderToStaticMarkup(createElement(VoteBadge, { vote: makeVoteView() }));
    expect(up).toContain('vote-badge is-up');
    expect(up).toContain('▲ 12');
    expect(up).toContain('Up 14');
    expect(renderToStaticMarkup(createElement(VoteBadge, { vote: makeVoteView({ up: 4, down: 1, net: 99 }) }))).toContain('▲ 3');
    const down = renderToStaticMarkup(createElement(VoteBadge, { vote: makeVoteView({ net: -3, up: 1, down: 4, total: 5 }) }));
    expect(down).toContain('is-down');
    expect(down).toContain('▼ 3');
    const zero = renderToStaticMarkup(createElement(VoteBadge, { vote: makeVoteView({ net: 0, up: 0, down: 0, total: 0 }) }));
    expect(zero).toContain('is-zero');
    expect(zero).toContain('>0<');
    const stale = renderToStaticMarkup(createElement(VoteBadge, { vote: makeVoteView({ stale: true }), onClick: noop }));
    expect(stale).toContain('<button');
    expect(stale).toContain('is-clickable');
    expect(stale).toContain('is-stale');
    expect(stale).toContain('vote-stale-dot');
    const empty = renderToStaticMarkup(createElement(VoteBadge, { vote: null }));
    expect(empty).toContain('vote-badge is-empty');
    expect(empty).toContain('—');

    const breakdown = renderToStaticMarkup(createElement(ReactionBreakdown, { vote: makeVoteView() }));
    for (const label of ['Up', 'Down', 'Heart', 'Laugh', 'Hooray', 'Confused', 'Rocket', 'Eyes']) expect(breakdown).toContain(label);
    expect(breakdown.match(/role="listitem"/g)).toHaveLength(8);
    const bar = renderToStaticMarkup(createElement(VotingBar, {
      submissionId: 'sub_fixture', vote: makeVoteView({ up: 14, down: 2, net: 999 }), apiEnabled: true,
      myVote: 'up', myReaction: 'rocket', onVote: noop, onReaction: noop,
    }));
    expect(bar).toContain('Community votes');
    expect(bar).toContain('vote-choice is-up is-selected');
    expect(bar).toContain('vote-choice is-down');
    expect(bar).toContain('aria-pressed="true"');
    expect(bar).toContain('Net <strong>+12</strong>');
    expect(bar).toContain('👍 14 − 👎 2');
    expect(bar).toContain('vote-reaction-chip');
    expect((bar.match(/vote-reaction-chip/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect(bar).toContain('Rocket');
    expect(bar).not.toMatch(/GitHub/i);
    expect(bar).not.toContain('Vote on GitHub');
    expect(bar).not.toContain('Refresh votes');
    expect(bar).not.toContain('aria-disabled');
    const offline = renderToStaticMarkup(createElement(VotingBar, { submissionId: 'sub_fixture', vote: makeVoteView({ source: 'snapshot' }), apiEnabled: false }));
    expect(offline).toContain('vote-bar-source is-snapshot');
    expect(offline).toContain('Snapshot');
    expect(offline).toContain('disabled');
    expect(offline).not.toMatch(/GitHub/i);
    const noVotes = renderToStaticMarkup(createElement(VotingBar, { vote: null, apiEnabled: false }));
    expect(noVotes).toContain('Net <strong>0</strong>');
    expect(noVotes).not.toMatch(/GitHub/i);

    expect(renderToStaticMarkup(createElement(EvidenceBlock, { evidence: null }))).toBe('');
    const evidence = renderToStaticMarkup(createElement(EvidenceBlock, { evidence: evidenceFixture }));
    for (const text of [
      'Simulated evidence', 'Simulated', 'Model estimate from the deterministic engine', 'Generated Dec 21, 2026', 'Data 2026.12.19',
      'Exact', '64.3%', 'Approx', '21.4%', 'Unmodeled', '14.3%', 'Dummy damage', '123,456', '4.3 turns', '91.5%',
      'Survivability', '77.8%', '84%', '12.4%', '87', 'ev-bar-row', 'ev-score-fill', 'ev-stack-seg is-exact', 'ev-tile',
      'Assumptions', '>14<',
    ]) expect(evidence).toContain(text);
    expect(evidence).not.toContain('official or verified');
    expect(renderToStaticMarkup(createElement(EvidenceCharts, { evidence: evidenceFixture, compact: true }))).toContain('ev-charts is-compact');

    const base = makeSharedRecord();
    expect(renderToStaticMarkup(createElement(RevisionBadge, { rec: base }))).toBe('');
    expect(renderToStaticMarkup(createElement(RevisionDetails, { rec: base }))).toBe('');
    const revisedRec = makeSharedRecord({
      publishedRevision: 2, supersedes: 'shared:previous-build',
      revisionHistory: [
        { revision: 1, title: 'Original cut', approvedAt: '2026-11-01T12:00:00.000Z' },
        { revision: 2, title: 'Balance pass', supersedes: 'shared:previous-build', approvedAt: '2026-11-20T12:00:00.000Z' },
      ],
    });
    const badge = renderToStaticMarkup(createElement(RevisionBadge, { rec: revisedRec }));
    expect(badge).toContain('Revision 2');
    expect(badge).toContain('shared-rev-tag');
    const details = renderToStaticMarkup(createElement(RevisionDetails, { rec: revisedRec }));
    for (const text of ['rev-timeline', 'Revision timeline', '<strong>v2</strong>', 'v1', 'Original cut', 'Balance pass', 'is-current', 'supersedes shared:previous-build']) {
      expect(details).toContain(text);
    }
    expect(details).not.toContain('<details');
    expect(renderToStaticMarkup(createElement(RevisionBadge, {
      rec: makeSharedRecord({ publishedRevision: 1, revisionHistory: [{ revision: 2 }] }),
    }))).toContain('Revision 2');
    const nameCell = renderToStaticMarkup(createElement(SortTh, { label: 'Name', active: true, dir: 'asc', onSort: noop }));
    expect(nameCell).toContain('aria-sort="ascending"');
    expect(nameCell).toContain('↑');
  });

  it('renders receipts panel states, approved-only live links, reviewer note snippets and status chips', () => {
    const receipt = (overrides: Partial<Receipt> = {}): Receipt => ({
      id: 'sub_receipt01', title: 'Cleric Angel Wall', slugHint: 'cleric-angel-wall',
      createdAt: '2026-12-22T10:00:00.000Z', status: 'in-review',
      reviewerNote: 'Please add the artifact tier and relic bearer notes before this can be approved. This is a long reviewer note that should be truncated in snippets.',
      ...overrides,
    });
    expect(reviewerNoteSnippet('  short   note  ')).toBe('short note');
    expect(reviewerNoteSnippet('')).toBe('');
    const long = reviewerNoteSnippet('x'.repeat(200), 40);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith('…')).toBe(true);

    const r = receipt({ buildId: 'deleted_build', revision: 2, supersedes: 'old-wall' });
    const html = inRouter(createElement(SubmissionsPanel, {
      receipts: [r], sharedBuilds: [], existingBuildIds: new Set<string>(), onRemove: noop, onResubmit: noop,
      origin: 'https://atlas.example/app',
    }));
    for (const text of [
      'Cleric Angel Wall', 'In review', 'receipt-chip is-in-review', 'sub_receipt01', 'Revision 2', 'supersedes old-wall',
      'Reviewer:', 'Please add the artifact tier', 'Saved build deleted', 'Remove',
    ]) expect(html).toContain(text);
    expect(html).not.toContain('Resubmit revision');
    expect(html).not.toContain('Vote on GitHub');
    // Non-approved receipts never link to the approved-only public shared page.
    expect(html).not.toContain('href="/shared/sub_receipt01"');
    expect(html).not.toContain('View live');
    expect(html).not.toContain('Copy link');

    const approved = receipt({ id: 'sub_ok000001', status: 'approved', slug: 'cleric-angel-wall', buildId: 'build_alive', reviewerNote: 'Nice wall.' });
    const needs = receipt({ id: 'sub_changes1', status: 'needs-changes', buildId: 'build_alive', reviewerNote: 'Add tiers.' });
    const inReview = receipt({ id: 'sub_review01', status: 'in-review', buildId: 'build_alive' });
    const aliveHtml = inRouter(createElement(SubmissionsPanel, {
      receipts: [approved, needs, inReview], sharedBuilds: [], existingBuildIds: new Set(['build_alive']),
      onRemove: noop, onResubmit: noop,
    }));
    expect(aliveHtml).toContain('Approved');
    expect(aliveHtml).toContain('Needs changes');
    expect(aliveHtml).toContain('View live');
    expect(aliveHtml).toContain('href="/shared/cleric-angel-wall"');
    expect(aliveHtml).toContain('Copy link');
    expect(aliveHtml).toContain('Nice wall.');
    expect(aliveHtml).toContain('Add tiers.');
    expect((aliveHtml.match(/receipt-resubmit-btn/g) ?? []).length).toBe(2);
    expect((aliveHtml.match(/receipt-open-link/g) ?? []).length).toBe(1);
    expect(aliveHtml).not.toContain('Saved build deleted');
    expect(renderToStaticMarkup(createElement(ReceiptStatusChip, { status: 'declined' }))).toContain('Declined');
    expect(renderToStaticMarkup(createElement(SubmissionsPanel, { receipts: [], sharedBuilds: [] }))).toContain('No submissions yet.');
  });

  it('sorts shared/saved records with bidirectional columns', () => {
    const a = makeSharedRecord({
      id: 'shared:a', slug: 'a', name: 'A', issueNumber: 1, rd: 20,
      reactions: { ...snapshotReactionsFixture, up: 1, down: 0, total: 1, net: 1 }, approvedAt: '2026-12-01T00:00:00.000Z',
    });
    const b = makeSharedRecord({
      id: 'shared:b', slug: 'b', name: 'B', issueNumber: 2, rd: 430,
      reactions: { ...snapshotReactionsFixture, up: 5, down: 1, total: 6, net: 4 }, approvedAt: '2026-12-03T00:00:00.000Z',
    });
    const c = makeSharedRecord({
      id: 'shared:c', slug: 'c', name: 'C', issueNumber: 3, submissionId: 'sub_c', rd: null,
      reactions: { ...snapshotReactionsFixture, up: 2, down: 0, total: 2, net: 2 }, approvedAt: '2026-12-02T00:00:00.000Z',
    });
    expect(sortSharedRecords([a, b, c], 'default', {}).map((r) => r.name)).toEqual(['A', 'B', 'C']);
    const liveVotes = { sub_c: { ...liveVoteFixture, issueNumber: undefined, id: 'sub_c', up: 9, down: 1, total: 12, net: 8 } };
    expect(sortSharedRecords([a, b, c], 'most-upvoted', liveVotes).map((r) => r.name)).toEqual(['C', 'B', 'A']);
    expect(sortSharedRecords([a, b, c], 'rd-asc').map((r) => r.name)).toEqual(['A', 'B', 'C']);
    expect(sortSharedRecords([a, b, c], 'rd-desc').map((r) => r.name)).toEqual(['B', 'A', 'C']);
    expect(sortSharedRecords([a, b, c], 'name-desc').map((r) => r.name)).toEqual(['C', 'B', 'A']);
    expect(sortSharedRecords([a, b, c], 'least-upvoted').map((r) => r.name)).toEqual(['A', 'C', 'B']);
    expect(sortSharedRecords([a, b, c], 'newest').map((r) => r.name)).toEqual(['B', 'C', 'A']);
    expect(sortSharedRecords([a, b, c], 'oldest').map((r) => r.name)).toEqual(['A', 'C', 'B']);
    expect(nextSharedSort('rd', 'default')).toBe('rd-asc');
    expect(nextSharedSort('rd', 'rd-asc')).toBe('rd-desc');
    expect(nextSharedSort('rd', 'rd-desc')).toBe('rd-asc');
    expect(nextSharedSort('name', 'default')).toBe('name-asc');
    expect(nextSharedSort('name', 'name-asc')).toBe('name-desc');
    expect(nextSharedSort('votes', 'default')).toBe('most-upvoted');
    expect(nextSharedSort('votes', 'most-upvoted')).toBe('least-upvoted');
    expect(nextSharedSort('votes', 'least-upvoted')).toBe('most-upvoted');
    expect(nextSharedSort('party', 'default')).toBe('party-desc');
    expect(nextSharedSort('party', 'party-desc')).toBe('party-asc');
    expect(nextSharedSort('date', 'default')).toBe('newest');
    expect(nextSharedSort('date', 'newest')).toBe('oldest');
    expect(sharedSortState('rd-desc')).toEqual({ column: 'rd', dir: 'desc' });
    expect(sharedSortState('default')).toBeNull();

    expect(nextSavedSort('name', 'updated')).toBe('name-asc');
    expect(nextSavedSort('name', 'name-asc')).toBe('name-desc');
    expect(nextSavedSort('updated', 'name-desc')).toBe('updated');
    expect(nextSavedSort('updated', 'updated')).toBe('updated-asc');
    expect(nextSavedSort('party', 'updated')).toBe('party-desc');
    expect(savedSortState('spec-desc')).toEqual({ column: 'spec', dir: 'desc' });
    const b1 = makeTestBuild({ id: 'b1', name: 'Alpha', specializationId: 'spec:hell-knight', updatedAt: '2026-12-01T00:00:00.000Z' });
    const b2 = makeTestBuild({ id: 'b2', name: 'Beta', specializationId: 'spec:animator', updatedAt: '2026-12-03T00:00:00.000Z' });
    b2.party[0] = { ...b2.party[0], creatureId: testData.creatures[0].id };
    b2.party[1] = { ...b2.party[1], creatureId: testData.creatures[1]?.id ?? testData.creatures[0].id };
    const ctx = {
      specNameOf: (b: Build) => (b.specializationId === 'spec:hell-knight' ? 'Hell Knight' : b.specializationId === 'spec:animator' ? 'Animator' : 'No specialization'),
      partyCountOf: (b: Build) => b.party.filter((slot) => !!slot.creatureId).length,
    };
    expect(sortSavedBuilds([b1, b2], 'name-asc', ctx).map((x) => x.name)).toEqual(['Alpha', 'Beta']);
    expect(sortSavedBuilds([b1, b2], 'name-desc', ctx).map((x) => x.name)).toEqual(['Beta', 'Alpha']);
    expect(sortSavedBuilds([b1, b2], 'spec-asc', ctx).map((x) => x.name)).toEqual(['Beta', 'Alpha']);
    expect(sortSavedBuilds([b1, b2], 'spec-desc', ctx).map((x) => x.name)).toEqual(['Alpha', 'Beta']);
    expect(sortSavedBuilds([b1, b2], 'updated', ctx).map((x) => x.name)).toEqual(['Beta', 'Alpha']);
    expect(sortSavedBuilds([b1, b2], 'updated-asc', ctx).map((x) => x.name)).toEqual(['Alpha', 'Beta']);
    expect(sortSavedBuilds([b1, b2], 'party-desc', ctx).map((x) => x.name)).toEqual(['Beta', 'Alpha']);
    expect(sortSavedBuilds([b1, b2], 'party-asc', ctx).map((x) => x.name)).toEqual(['Alpha', 'Beta']);
  });
});

describe('home tabs, import preview and shared page resolvers', () => {
  it('maps build/compare URL tabs and legacy /compare redirects', () => {
    expect(homeTabFromParam('shared')).toBe('shared');
    expect(homeTabFromParam('compare')).toBe('compare');
    expect(homeTabFromParam('saved')).toBe('saved');
    expect(homeTabFromParam('guides')).toBe('saved');
    expect(homeTabFromParam(null)).toBeNull();
    expect(homeTabFromParam('other')).toBeNull();
    expect(homeTabParam('saved')).toBeNull();
    expect(homeTabParam('shared')).toBe('shared');
    expect(homeTabParam('compare')).toBe('compare');
    expect(compareRedirectSearch('')).toBe('?tab=compare');
    expect(compareRedirectPath('')).toBe('/builds?tab=compare');
    expect(compareRedirectSearch('?b=mine%3Abuild_1%2Clib%3Ashared%3Afoo&s=abc'))
      .toBe('?tab=compare&b=mine%3Abuild_1%2Clib%3Ashared%3Afoo&s=abc');
    expect(compareRedirectSearch('?tab=shared&b=x')).toBe('?tab=compare&b=x');
  });

  it('renders recognized and unresolved Siralim export preview panels honestly', () => {
    const SAMPLE = '========== CHARACTER ========== Iru, Animator Achievement Points: 514 / 5285 (9%) Time Played: 46:14:22 Game Version: 2.0.38    ========== CREATURES ========== Level 611 Animatus Personality: Clever  Animatus / Death  Health: 7360 Attack: 4600 Intelligence (9) : 16626 Defense: 3075 Speed: 4600  Innate Trait: Brilliant Creation This creature has 15% more {STAT_attack} and {STAT_intelligence} for each dead creature on your side, and 15% more {STAT_defense} and {STAT_speed} for each living creature on your side.  Artifact: Staff   59% Intelligence  59% Intelligence  59% Intelligence  59% Intelligence  83% Spell Potency  19% Arcane On Damage  (Empty Trait Slot)  Death Blossom  (Empty Nether Slot)  Spell Gems: Rapture Death Blossom Murder of Crows Putrescent Odor Finger of Death Wormrot Euthanasia  Relic: Triumvir (Rank 10) ------------------------';
    const UNKNOWN = '========== CHARACTER ========== Nobody, Unknownspec Game Version: 9.9.9 ========== CREATURES ========== Level 5 Zorgblat Personality: Grumpy  Zorgblat / Chaos  Health: 1 Attack: 2 Intelligence (1) : 3 Defense: 4 Speed: 5  Innate Trait: Brilliant Creatoin This creature does things.  Artifact: Wand  50% Foo Bar  (Empty Trait Slot)  (Empty Nether Slot)  Spell Gems: Rapture Xyzzy Blah  Relic: Triumvirr (Rank 3) ========== PERKS ========== Perk One: 3';
    const draft = parseSiralimExport(SAMPLE, testData);
    const build = draftToBuild(draft, testData, testIndex);
    const html = renderToStaticMarkup(createElement(SiralimExportPreviewPanel, { draft, build }));
    for (const text of [
      'data-siralim-export-preview', 'In-game export read locally', 'Iru', 'Animator', '2.0.38', "Iru&#x27;s Animator build",
      'data-export-slot="1"', 'Animatus', 'Clever', 'Brilliant Creation', 'Staff', 'tier not printed (unset)', 'Intelligence',
      'Spell Potency', 'Arcane On Damage', 'Death Blossom', 'Rapture', 'Murder of Crows', '7 gems',
      '+4 manual slots so every printed gem is kept', 'Triumvir', 'Rank 10', 'Not printed — set these later', 'Artifact tier',
      'Spell Gem tiers', 'Spell Gem properties', 'Paste may be truncated', 'Base stats printed in the export',
    ]) expect(html).toContain(text);
    expect(html).not.toContain('Not parsed yet (');
    expect(html).not.toContain('Unresolved (');
    expect(html).not.toMatch(/\stitle=/);
    expect(html).not.toMatch(/Verified|Official/);

    const unknownDraft = parseSiralimExport(UNKNOWN, testData);
    const unknownBuild = draftToBuild(unknownDraft, testData, testIndex);
    const unknownHtml = renderToStaticMarkup(createElement(SiralimExportPreviewPanel, { draft: unknownDraft, build: unknownBuild }));
    expect(unknownHtml).toContain('Unresolved (8) — left empty');
    expect(unknownHtml).toContain('Closest match: “Brilliant Creation” (not auto-applied)');
    expect(unknownHtml).toContain('not recognized');
    expect(unknownHtml).toContain('Triumvirr');
    expect(unknownHtml).toContain('Xyzzy Blah (unrecognized)');
    expect(unknownHtml).toContain('Not parsed yet (1)');
    expect(unknownHtml).toContain('[PERKS] Perk One: 3');
    expect(unknownHtml).toContain('Not printed — set these later');
    expect(unknownHtml).not.toMatch(/\stitle=/);
  });

  it('derives truthful local profile receipts: approved links live, cached status otherwise', () => {
    const shared = [{ id: 'shared:cleric-wall', slug: 'cleric-wall', submissionId: 'sub_ok' }];
    expect(localReceiptView({ id: 'sub_ok', status: 'in-review', slugHint: 'x' }, shared)).toMatchObject({
      status: 'approved', liveRef: 'cleric-wall',
    });
    expect(localReceiptView({ id: 'sub_pending', status: 'in-review', slugHint: 'pending' }, shared)).toMatchObject({
      status: 'in-review', liveRef: null,
    });
    expect(localReceiptView({ id: 'sub_changed', status: 'needs-changes', slugHint: 'changed' }, shared)).toMatchObject({
      status: 'needs-changes', liveRef: null,
    });
    expect(localReceiptView({ id: 'sub_declined', status: 'declined', slugHint: 'declined' }, null)).toMatchObject({
      status: 'declined', liveRef: null,
    });
    expect(localReceiptView({ id: 'sub_slug', status: 'approved', slug: 'cleric-wall', slugHint: 'x' }, null).liveRef).toBe('cleric-wall');
  });

  it('resolves approved shared records across route keys', () => {
    const record = makeTestSharedRecord(makeTestBuild({ name: 'Shared Page Build' }), {
      id: 'shared:cleric-wall', slug: 'cleric-wall', name: 'Cleric Wall', submissionId: 'sub_approved01',
      author: 'Fixture Author', credit: 'Fixture Author', reviewer: 'Fixture Reviewer', stage: 'post-story',
      stageLabel: 'Post-story · RD 65+', rd: 90, tags: ['tanky'],
    });
    const records = [record];
    expect(findApprovedSharedRecord(records, 'cleric-wall')?.id).toBe('shared:cleric-wall');
    expect(findApprovedSharedRecord(records, 'shared:cleric-wall')?.id).toBe('shared:cleric-wall');
    expect(findApprovedSharedRecord(records, 'cleric-wall')?.name).toBe('Cleric Wall');
    expect(findApprovedSharedRecord(records, 'sub_approved01')?.slug).toBe('cleric-wall');
    expect(findApprovedSharedRecord(records, record.build.id)?.id).toBe('shared:cleric-wall');
    expect(findApprovedSharedRecord(records, 'missing')).toBeNull();
    expect(findApprovedSharedRecord(records, '')).toBeNull();
    expect(findApprovedSharedRecord([], 'cleric-wall')).toBeNull();
  });

  it('renders bounded shared pagination controls with current page, ellipses and disabled edges', () => {
    const html = renderToStaticMarkup(createElement(SharedPagination, {
      page: 2, pageCount: 81, total: 2431, from: 31, to: 60, noun: 'shared builds', onPage: noop,
    }));
    for (const text of [
      'lib-more lib-pagination', 'Showing', '31–60', '2,431', 'shared builds', 'aria-current="page"',
      'aria-label="Page 2 (current)"', 'aria-label="Previous page"', 'aria-label="Next page"', 'lib-page-ellipsis', 'aria-label="Page 81"',
    ]) expect(html).toContain(text);
    expect((html.match(/class="btn btn-sm lib-page-btn/g) ?? []).length).toBe(6);
    expect(html).not.toMatch(/\stitle=/);
    const middle = renderToStaticMarkup(createElement(SharedPagination, {
      page: 40, pageCount: 81, total: 2431, from: 1171, to: 1200, noun: 'shared builds', onPage: noop,
    }));
    expect(middle).toContain('1,171–1,200');
    expect((middle.match(/aria-current="page"/g) ?? []).length).toBe(1);
    expect(middle).toContain('aria-label="Page 40 (current)"');
    expect((middle.match(/lib-page-ellipsis/g) ?? []).length).toBe(2);
    const single = renderToStaticMarkup(createElement(SharedPagination, {
      page: 1, pageCount: 1, total: 4, from: 1, to: 4, noun: 'shared builds', onPage: noop,
    }));
    expect(single).toContain('1–4');
    expect(single).not.toContain('lib-pagination-controls');
    expect(single).not.toContain('Previous page');
    const first = renderToStaticMarkup(createElement(SharedPagination, {
      page: 1, pageCount: 3, total: 61, from: 1, to: 30, noun: 'shared builds', onPage: noop,
    }));
    expect(first).toContain('Previous page');
    expect(first).toContain('Next page');
    expect((first.match(/lib-page-btn/g) ?? []).length).toBe(3);
    expect(first).toMatch(/lib-page-nav"[^>]*disabled=""[^>]*aria-label="Previous page"|aria-label="Previous page"[^>]*disabled=""/);
    const last = renderToStaticMarkup(createElement(SharedPagination, {
      page: 3, pageCount: 3, total: 61, from: 61, to: 61, noun: 'shared builds', onPage: noop,
    }));
    expect(last).toContain('61');
    expect(last).toMatch(/lib-page-nav"[^>]*disabled=""[^>]*aria-label="Next page"|aria-label="Next page"[^>]*disabled=""/);
    expect(renderToStaticMarkup(createElement(SharedPagination, {
      page: 1, pageCount: 0, total: 0, from: 0, to: 0, noun: 'shared builds', onPage: noop,
    }))).toBe('');
  });
});
