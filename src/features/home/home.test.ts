import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import {
  MiniParty, SavedBuildRow, SharedBuildRow, savedOriginInfo, savedPartyTiles, savedSubmissionStatuses, sharedPartyTiles,
} from './HomePage';
import type { Build, SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import type { AtlasVoteEntry, PendingPreview, PendingSubmission } from '../../lib/iruApi';
import type { SubmissionReceipt as Receipt } from '../../lib/submissions';
import {
  EvidenceBlock, PendingDetail, PendingRow, PendingTableHead, ReactionBreakdown, RevisionBadge, RevisionDetails,
  SharedPagination, SortTh, VoteBadge,
} from './SharedCommunity';
import { EvidenceCharts } from './EvidenceCharts';
import { VotingBar } from './VotingBar';
import { SubmissionsPanel, ReceiptStatusChip, reviewerNoteSnippet } from './SubmissionsPanel';
import { PartyLineup, pendingPartyTiles } from './PartyStrip';
import {
  hasRevisionInfo, humanizeVoteError, issueUrlForPending, issueUrlForShared, liveVoteForShared, mergeVoteForRecord,
  mergedVoteForShared, nextSharedSort, partitionPendingByStatus, pendingCredit, pendingDisplayTitle, pendingKey,
  pendingOpenHref, pendingRef, pendingSearchText, pendingSpecDisplay, pendingStatus, pendingVoteView,
  sharedRevisionNumber, sharedSortState, sharedStatusBucket, snapshotVoteForRecord, sortPendingItems,
  sortSharedRecords, voteBreakdown, voteReactionBreakdown, voteTooltip, type VoteView,
} from './communityHelpers';
import { nextSavedSort, savedSortState, sortSavedBuilds } from './sortHelpers';
import { SiralimExportPreviewPanel } from './ImportPreviewBits';
import { draftToBuild, parseSiralimExport } from '../../lib/siralimExport';
import { findApprovedSharedRecord, findLocalReceiptForRoute } from './SharedBuildPage';
import type { SubmissionReceipt } from '../../lib/submissions';
import { compareRedirectPath, compareRedirectSearch, homeTabFromParam, homeTabParam } from './homeTabs';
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

function makePendingPreview(overrides: Partial<PendingPreview> = {}): PendingPreview {
  const creatureA = testData.creatures.find((c) => c.name === 'Aegis Angel') ?? testData.creatures[0];
  const creatureB = testData.creatures.find((c) => c.id !== creatureA.id) ?? testData.creatures[1];
  return {
    formatVersion: 2, submissionId: 'sub_pending01', title: 'Pending Evoker', name: 'Pending Evoker Build',
    credit: 'Pending Author', author: 'Pending Author', stage: 'story', specializationId: 'spec:animator',
    specName: 'Animator', rd: 55, testedRd: 55, tags: ['beginner-friendly', 'budget', 'combo'], experimental: false,
    summary: 'A short pending summary for tests.', strategy: 'Shield up, then burn the boss down.',
    commentary: { turnOrder: 'Shield first.', macros: 'Cast twice.', contentWarnings: ['Flashing effects.'] },
    partyCount: 2,
    party: [
      { creatureId: creatureA.id, fusionId: creatureB.id }, { creatureId: creatureB.id, fusionId: null },
      { creatureId: null, fusionId: null }, { creatureId: null, fusionId: null }, { creatureId: null, fusionId: null },
      { creatureId: null, fusionId: null },
    ],
    ...overrides,
  };
}

function makePendingItem(overrides: Partial<PendingSubmission> = {}): PendingSubmission {
  return {
    id: 'sub_pending01', submissionId: 'sub_pending01', status: 'in_review', title: 'Pending native submission',
    url: '', htmlUrl: '', author: 'Pending Author', createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z', labels: [],
    votes: { id: 'sub_pending01', ...liveVoteFixture, issueNumber: undefined }, preview: makePendingPreview(), ...overrides,
  };
}

function makeLegacyPendingItem(overrides: Partial<PendingSubmission> = {}): PendingSubmission {
  return {
    id: 'issue:41', issueNumber: 41, title: 'Legacy issue pending', url: 'https://github.com/IrulanSB/siralim-atlas/issues/41',
    htmlUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/41', author: 'octocat',
    createdAt: '2026-12-20T12:00:00.000Z', updatedAt: '2026-12-21T12:00:00.000Z', labels: ['submission'],
    votes: { ...liveVoteFixture, issueNumber: 41 }, preview: makePendingPreview(), ...overrides,
  };
}

function makeVoteView(overrides: Partial<VoteView> = {}): VoteView {
  return { ...liveVoteFixture, source: 'live', ...overrides };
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

  it('renders SavedBuildRow with lean actions, rename and issue chips', () => {
    const rec = makeSharedRecord();
    const data = dataWithShared(rec);
    const b = makeTestBuild({ id: 'saved_fixture', name: 'Fixture Endgame Build', originSharedId: rec.id });
    const originInfo = savedOriginInfo(data, b);
    const props = {
      build: b, sum: { error: 0, warning: 0, info: 0 }, originInfo, submissionStatus: 'In review' as const,
      tiles: savedPartyTiles(b, testIndex), specName: 'Evoker', position: 0, isRenaming: false, menuOpen: false,
      renameDraft: '', onRenameDraft: noop, onBeginRename: noop, onCommitRename: noop, onCancelRename: noop,
      onTitleClick: noop, onTitleDoubleClick: noop, onToggleMenu: noop, onCloseMenu: noop, onShare: noop,
      onDuplicate: noop, onDelete: noop,
    };
    const html = inRouter(createElement(SavedBuildRow, props));
    expect(html).toContain('hl-row hl-tr hl-saved-row');
    expect(html).toContain('role="row"');
    expect(html).toContain('data-build-id="saved_fixture"');
    expect(html).toContain('Fixture Endgame Build');
    expect(html).toContain('Legal');
    expect(html).toContain('1/6 slots');
    expect(html).toContain('Shared · Fixture Author');
    expect(html).toContain('In review');
    expect(html).toContain('hl-submission-chip');
    expect(html).toContain('hl-spec-inline');
    expect(html).toContain('home-open-link');
    expect(html).toContain('aria-label="More actions for Fixture Endgame Build"');
    for (const stale of ['home-playbook-link', 'home-numbers-link', '/playbook', '/numbers', 'home-submit-link', 'card-menu-pop']) {
      expect(html).not.toContain(stale);
    }
    const openHtml = inRouter(createElement(SavedBuildRow, { ...props, menuOpen: true }));
    expect(openHtml).toContain('card-menu-pop');
    expect(openHtml).toContain('role="menu"');
    expect((openHtml.match(/role="menuitem"/g) ?? []).length).toBe(4);
    for (const item of ['Share…', 'Duplicate build', 'Submit build…', 'Delete build…']) expect(openHtml).toContain(item);
    expect(openHtml).not.toContain('Export JSON');
    for (const stale of ['Optimize', 'Upgrade plan', 'Compare', 'Playbook', 'Numbers', 'Submit for review', 'Submit, Share, Optimize']) {
      expect(openHtml).not.toContain(stale);
    }
    expect(openHtml).toContain('home-submit-link');
    expect(openHtml).toContain('href="/build/saved_fixture/submit"');
    expect(openHtml).not.toContain('/submit?build=');
    expect(openHtml).not.toContain('/build/saved_fixture/upgrade');
    expect(openHtml).not.toContain('/build/saved_fixture/optimize');
    expect(openHtml).not.toContain('/build/saved_fixture/compare');
    const renamed = inRouter(createElement(SavedBuildRow, { ...props, isRenaming: true, renameDraft: 'Fixture Endgame Build' }));
    expect(renamed).toContain('build-card-title-input');
    expect(renamed).toContain('aria-label="Rename Fixture Endgame Build"');
    const invalid = inRouter(createElement(SavedBuildRow, {
      ...props, sum: { error: 2, warning: 1, info: 0 }, originInfo: { ...originInfo, edited: true }, submissionStatus: 'Needs changes',
    }));
    expect(invalid).toContain('2 errors');
    expect(invalid).toContain('1 warning');
    expect(invalid).toContain('Locally edited');
    expect(invalid).toContain('Needs changes');
  });

  it('renders SharedBuildRow with approved/partial states, votes, revisions, party lineup and source credit', () => {
    const rec = makeSharedRecord();
    const html = inRouter(createElement(SharedBuildRow, {
      rec, tiles: sharedPartyTiles(rec, testIndex), position: 0, onSaveCopy: noop,
    }));
    expect(html).toContain('hl-row hl-tr hl-shared-row shared-row');
    expect(html).toContain('role="row"');
    expect(html).toContain('Approved');
    expect(html).toContain('Fixture Author');
    expect(html).toContain('Dec 9, 2026');
    expect(html).toContain('<strong>Evoker</strong>');
    expect(html).toContain('Guilds');
    expect(html).toContain('RD 430');
    expect(html).toContain('hl-party');
    expect(html).toContain('href="/shared/fixture-cleric"');
    expect(html).toContain('shared-open-link');
    expect(html).toContain('Save a copy');
    expect(html).not.toContain('Details');
    expect(html).not.toContain('h-saved-card');

    const partial = makeSharedRecord({ extras: { ...rec.extras, creatureCount: 4 }, experimental: true });
    const partialHtml = inRouter(createElement(SharedBuildRow, {
      rec: partial, tiles: sharedPartyTiles(partial, testIndex), position: 1, onSaveCopy: noop,
    }));
    expect(partialHtml).toContain('is-partial');
    expect(partialHtml).toContain('Partial party · 4/6 creatures');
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
});

describe('home community votes, evidence, revisions and pending items', () => {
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
    expect(issueUrlForPending(makeLegacyPendingItem())).toBe('https://github.com/IrulanSB/siralim-atlas/issues/41');
    expect(issueUrlForPending(makePendingItem())).toBeNull();
  });

  it('derives revision badges, pending metadata, legacy/native refs and party tiles', () => {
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

    const pending = makePendingItem();
    expect(pendingKey(pending)).toBe('sub_pending01');
    expect(pendingRef(pending)).toBe('sub_pending01');
    expect(pendingOpenHref(pending)).toBe('#/shared/sub_pending01');
    expect(pendingDisplayTitle(pending)).toBe('Pending Evoker Build');
    expect(pendingCredit(pending)).toBe('Pending Author');
    expect(pendingStatus(pending).label).toBe('In review');
    expect(pendingSpecDisplay(pending, testIndex)).toMatchObject({ name: 'Animator', iconId: 'spec:animator' });
    expect(pendingSearchText(pending, testIndex)).toContain('pending evoker build');
    expect(pendingSearchText(pending, testIndex)).toContain('animator');
    expect(pendingSearchText(pending, testIndex)).toContain('sub_pending01');
    expect(pendingVoteView(pending)?.net).toBe(12);
    expect(pendingVoteView({ ...pending, votes: { ...liveVoteFixture, up: 9, down: 1 } })?.net).toBe(8);
    const legacy = makeLegacyPendingItem();
    expect(pendingKey(legacy)).toBe('issue:41');
    expect(pendingDisplayTitle(legacy)).toBe('Pending Evoker Build');
    expect(pendingRef(legacy)).toBe('issue:41');
    expect(pendingSearchText(legacy, testIndex)).toContain('#41');
    const tiles = pendingPartyTiles(pending.preview, testIndex);
    expect(tiles).toHaveLength(6);
    expect(tiles?.[0].name).toBe('Aegis Angel');
    expect(tiles?.[1].name).toBeTruthy();
    expect(tiles?.filter((t) => !t.name)).toHaveLength(4);
    expect(pendingPartyTiles(undefined, testIndex)).toBeNull();
    expect(pendingPartyTiles(makePendingPreview({ party: [{ creatureId: 'creature:missing', fusionId: null }] }), testIndex)).toBeNull();
  });

  it('renders vote badges, reaction breakdown, voting bar, evidence and revision components', () => {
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
      submissionId: 'sub_pending01', vote: makeVoteView({ up: 14, down: 2, net: 999 }), apiEnabled: true,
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
    const offline = renderToStaticMarkup(createElement(VotingBar, { submissionId: 'sub_pending01', vote: makeVoteView({ source: 'snapshot' }), apiEnabled: false }));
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
    const revised = makeSharedRecord({
      publishedRevision: 2, supersedes: 'shared:previous-build',
      revisionHistory: [
        { revision: 1, title: 'Original cut', approvedAt: '2026-11-01T12:00:00.000Z' },
        { revision: 2, title: 'Balance pass', supersedes: 'shared:previous-build', approvedAt: '2026-11-20T12:00:00.000Z' },
      ],
    });
    const badge = renderToStaticMarkup(createElement(RevisionBadge, { rec: revised }));
    expect(badge).toContain('Revision 2');
    expect(badge).toContain('shared-rev-tag');
    const details = renderToStaticMarkup(createElement(RevisionDetails, { rec: revised }));
    for (const text of ['rev-timeline', 'Revision timeline', '<strong>v2</strong>', 'v1', 'Original cut', 'Balance pass', 'is-current', 'supersedes shared:previous-build']) {
      expect(details).toContain(text);
    }
    expect(details).not.toContain('<details');
    expect(renderToStaticMarkup(createElement(RevisionBadge, {
      rec: makeSharedRecord({ publishedRevision: 1, revisionHistory: [{ revision: 2 }] }),
    }))).toContain('Revision 2');
  });

  it('renders pending rows, parse errors, truthful status buckets, table headers and detail body', () => {
    const item = makePendingItem();
    const html = inRouter(createElement(PendingRow, { item, index: testIndex, position: 0, onDetails: noop }));
    for (const text of [
      'hl-row hl-tr hl-shared-row hl-pending-row', 'data-pending-id="sub_pending01"', 'Pending Evoker Build', 'In review',
      'review-badge', 'Animator', 'data-icon-id="spec:animator"', 'Pending Author', 'hl-party', 'Aegis Angel', '2/6',
      '▲ 12', 'vote-badge is-up', 'Story', 'RD 55', 'Beginner-friendly', 'Budget', '+1', 'href="/shared/sub_pending01"', 'shared-open-link',
    ]) expect(html).toContain(text);
    for (const absent of ['Vote on GitHub', 'github.com', 'Save a copy']) expect(html).not.toContain(absent);

    const parseItem = makePendingItem({
      id: 'sub_parsed01', submissionId: 'sub_parsed01', title: 'Unreadable native submission', preview: undefined,
      parseError: 'No submission packet JSON found.',
      votes: { id: 'sub_parsed01', ...liveVoteFixture, issueNumber: undefined, up: 0, down: 0, total: 0, net: 0 },
    });
    const parseHtml = inRouter(createElement(PendingRow, { item: parseItem, index: testIndex, position: 0, onDetails: noop }));
    expect(parseHtml).toContain('Unreadable native submission');
    expect(parseHtml).toContain('Unreadable packet');
    expect(parseHtml).toContain('pending-party-empty');
    expect(parseHtml).not.toContain('hl-party');
    expect(parseHtml).toContain('vote-badge is-zero');
    expect(parseHtml).toContain('href="/shared/sub_parsed01"');
    expect(parseHtml).not.toContain('Vote on GitHub');

    const declined = makePendingItem({ id: 'sub_dec', submissionId: 'sub_dec', status: 'rejected', preview: makePendingPreview({ title: 'Declined Build' }) });
    const declinedHtml = inRouter(createElement(PendingRow, { item: declined, index: testIndex, position: 0, onDetails: noop }));
    expect(declinedHtml).toContain('data-pending-status="declined"');
    expect(declinedHtml).toContain('review-badge is-declined');
    expect(declinedHtml).toContain('Declined');
    const changes = makePendingItem({ id: 'sub_chg', submissionId: 'sub_chg', status: 'changes_requested', preview: makePendingPreview({ title: 'Changes Build' }) });
    const changesHtml = inRouter(createElement(PendingRow, { item: changes, index: testIndex, position: 0, onDetails: noop }));
    expect(changesHtml).toContain('data-pending-status="needs_changes"');
    expect(changesHtml).toContain('review-badge is-needs_changes');
    expect(changesHtml).toContain('Needs changes');

    const head = renderToStaticMarkup(createElement(PendingTableHead));
    for (const text of ['hl-col-name', 'hl-col-byline', 'hl-col-party', 'hl-col-votes', 'Votes', 'hl-col-stage', 'hl-col-actions']) {
      expect(head).toContain(text);
    }
    expect(head).not.toContain('hl-sort-btn');
    expect(head).not.toContain('aria-sort');
    const SortableHead = PendingTableHead as unknown as (props: { sort?: string; onSort?: () => void }) => ReturnType<typeof PendingTableHead>;
    const asc = renderToStaticMarkup(createElement(SortableHead, { sort: 'rd-asc', onSort: noop }));
    expect(asc).toContain('aria-sort="ascending"');
    expect(asc).toContain('↑');
    expect(asc).toContain('Stage · RD');
    expect(asc).toContain('Sort by realm depth: descending');
    const desc = renderToStaticMarkup(createElement(SortableHead, { sort: 'rd-desc', onSort: noop }));
    expect(desc).toContain('aria-sort="descending"');
    expect(desc).toContain('↓');
    expect(desc).toContain('Sort by realm depth: ascending');
    const nameCell = renderToStaticMarkup(createElement(SortTh, { label: 'Name', active: true, dir: 'asc', onSort: noop }));
    expect(nameCell).toContain('aria-sort="ascending"');
    expect(nameCell).toContain('↑');

    const detail = renderToStaticMarkup(createElement(PendingDetail, { item, index: testIndex }));
    for (const text of [
      'In review', 'Pending Author', 'sub_pending01', 'A short pending summary for tests.',
      'Shield up, then burn the boss down.', 'More detail', 'Turn order', 'Shield first.', 'Content notes',
      'Flashing effects.', 'Party preview', 'Aegis Angel', 'lib-party-list', 'fused with',
    ]) expect(detail).toContain(text);
    for (const absent of ['Vote on GitHub', 'Open issue', 'github.com', 'Save a copy']) expect(detail).not.toContain(absent);
    const badDetail = renderToStaticMarkup(createElement(PendingDetail, {
      item: makePendingItem({
        id: 'sub_badparse1', submissionId: 'sub_badparse1', preview: undefined,
        parseError: 'Submission packet JSON is malformed or truncated.',
      }),
      index: testIndex,
    }));
    expect(badDetail).toContain('pending-parse-warning');
    expect(badDetail).toContain('Preview unavailable: Submission packet JSON is malformed or truncated.');
    expect(badDetail).not.toContain('GitHub');
  });

  it('renders receipts panel states, reviewer note snippets and status chips', () => {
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
      'Reviewer:', 'Please add the artifact tier', 'Saved build deleted', 'href="/shared/sub_receipt01"', 'Copy link', 'Remove',
    ]) expect(html).toContain(text);
    expect(html).not.toContain('Resubmit revision');
    expect(html).not.toContain('Vote on GitHub');

    const approved = receipt({ id: 'sub_ok000001', status: 'approved', slug: 'cleric-angel-wall', buildId: 'build_alive', reviewerNote: 'Nice wall.' });
    const needs = receipt({ id: 'sub_changes1', status: 'needs-changes', buildId: 'build_alive', reviewerNote: 'Add tiers.' });
    const inReview = receipt({ id: 'sub_review01', status: 'in-review', buildId: 'build_alive' });
    const aliveHtml = inRouter(createElement(SubmissionsPanel, {
      receipts: [approved, needs, inReview], sharedBuilds: [], existingBuildIds: new Set(['build_alive']),
      onRemove: noop, onResubmit: noop,
    }));
    expect(aliveHtml).toContain('Approved');
    expect(aliveHtml).toContain('Needs changes');
    expect(aliveHtml).toContain('View shared');
    expect(aliveHtml).toContain('href="/shared/cleric-angel-wall"');
    expect(aliveHtml).toContain('Nice wall.');
    expect(aliveHtml).toContain('Add tiers.');
    expect((aliveHtml.match(/receipt-resubmit-btn/g) ?? []).length).toBe(2);
    expect(aliveHtml).not.toContain('Saved build deleted');
    expect(renderToStaticMarkup(createElement(ReceiptStatusChip, { status: 'declined' }))).toContain('Declined');
    expect(renderToStaticMarkup(createElement(SubmissionsPanel, { receipts: [], sharedBuilds: [] }))).toContain('No submissions yet.');
  });

  it('sorts shared/pending/saved records and buckets pending statuses truthfully', () => {
    expect(sharedStatusBucket('pending')).toBe('in_review');
    expect(sharedStatusBucket('in_review')).toBe('in_review');
    expect(sharedStatusBucket('changes_requested')).toBe('needs_changes');
    expect(sharedStatusBucket('needs-changes')).toBe('needs_changes');
    expect(sharedStatusBucket('rejected')).toBe('declined');
    expect(sharedStatusBucket('removed')).toBe('declined');
    expect(sharedStatusBucket('published')).toBe('approved');
    expect(sharedStatusBucket(undefined)).toBe('in_review');
    expect(pendingStatus({ status: 'declined' })).toMatchObject({ id: 'declined', label: 'Declined', bucket: 'declined' });
    expect(pendingStatus({ status: 'changes_requested' })).toMatchObject({ id: 'needs_changes', label: 'Needs changes', tone: 'ember', bucket: 'needs_changes' });
    expect(pendingStatus({ status: 'wat' }).bucket).toBe('in_review');
    const items = [
      makePendingItem({ id: 'sub_a', submissionId: 'sub_a', title: 'A', status: 'in_review' }),
      makePendingItem({ id: 'sub_b', submissionId: 'sub_b', title: 'B', status: 'declined' }),
      makePendingItem({ id: 'sub_c', submissionId: 'sub_c', title: 'C', status: 'needs_changes' }),
      makePendingItem({ id: 'sub_d', submissionId: 'sub_d', title: 'D', status: 'approved' }),
      makePendingItem({ id: 'sub_e', submissionId: 'sub_e', title: 'E', status: 'rejected' }),
      makePendingItem({ id: 'sub_a', submissionId: 'sub_a', title: 'A duplicate', status: 'declined' }),
    ];
    const p = partitionPendingByStatus(items);
    expect(p.in_review.map((i) => i.id)).toEqual(['sub_a']);
    expect(p.needs_changes.map((i) => i.id)).toEqual(['sub_c']);
    expect(p.declined.map((i) => i.title)).toEqual(['B', 'E']);
    expect(p.approved.map((i) => i.id)).toEqual(['sub_d']);
    expect(p.all.map((i) => i.id)).toEqual(['sub_a', 'sub_b', 'sub_c', 'sub_e']);
    expect(partitionPendingByStatus(null).all).toEqual([]);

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

    const p1 = makePendingItem({ id: 'p1', submissionId: 'p1', title: 'P1', preview: makePendingPreview({ title: 'P1', name: 'P1', testedRd: 90, partyCount: 6 }) });
    const p2 = makePendingItem({ id: 'p2', submissionId: 'p2', title: 'P2', preview: makePendingPreview({ title: 'P2', name: 'P2', testedRd: 30, partyCount: 2 }) });
    const p3 = makePendingItem({ id: 'p3', submissionId: 'p3', title: 'P3', preview: makePendingPreview({ title: 'P3', name: 'P3', testedRd: null, rd: null, partyCount: 4 }) });
    expect(sortPendingItems([p1, p2, p3], 'rd-asc', testIndex).map((x) => x.title)).toEqual(['P2', 'P1', 'P3']);
    expect(sortPendingItems([p1, p2, p3], 'rd-desc', testIndex).map((x) => x.title)).toEqual(['P1', 'P2', 'P3']);
    expect(sortPendingItems([p1, p2, p3], 'party-desc', testIndex).map((x) => x.title)).toEqual(['P1', 'P3', 'P2']);
    expect(sortPendingItems([p1, p2, p3], 'party-asc', testIndex).map((x) => x.title)).toEqual(['P2', 'P3', 'P1']);
    expect(sortPendingItems([p1, p2, p3], 'name-desc', testIndex).map((x) => x.title)).toEqual(['P3', 'P2', 'P1']);
    const p4 = makePendingItem({ id: 'sub_p1', submissionId: 'sub_p1', title: 'Vote1', votes: { ...liveVoteFixture, issueNumber: undefined, id: 'sub_p1', up: 2, down: 1, total: 3, net: 1 } });
    const p5 = makePendingItem({ id: 'sub_p2', submissionId: 'sub_p2', title: 'Vote2', votes: { ...liveVoteFixture, issueNumber: undefined, id: 'sub_p2', up: 10, down: 1, total: 12, net: 9 } });
    expect(sortPendingItems([p4, p5], 'most-upvoted').map((x) => x.title)).toEqual(['Vote2', 'Vote1']);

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

  it('resolves approved shared records and local receipts across route keys', () => {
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

    const receipts: SubmissionReceipt[] = [
      { id: 'sub_approved01', title: 'Cleric Wall', slugHint: 'cleric-wall', slug: 'cleric-wall', createdAt: '2026-12-20T00:00:00.000Z', status: 'approved' },
      { id: 'sub_pending02', title: 'Pending Wall', slugHint: 'pending-wall', createdAt: '2026-12-21T00:00:00.000Z', status: 'in-review' },
    ];
    expect(findLocalReceiptForRoute(receipts, 'cleric-wall', record)?.id).toBe('sub_approved01');
    expect(findLocalReceiptForRoute(receipts, 'sub_approved01', null)?.id).toBe('sub_approved01');
    expect(findLocalReceiptForRoute(receipts, 'pending-wall', null)?.id).toBe('sub_pending02');
    expect(findLocalReceiptForRoute(receipts, 'sub_pending02', null)?.id).toBe('sub_pending02');
    expect(findLocalReceiptForRoute(receipts, 'nope', null)).toBeNull();
    expect(findLocalReceiptForRoute([], 'cleric-wall', record)).toBeNull();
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
