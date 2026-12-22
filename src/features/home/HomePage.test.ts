import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import {
  HomeHeadActions, MiniParty, SavedBuildRow, SharedBuildRow, savedOriginInfo, savedPartyTiles, savedSubmissionStatuses,
  sharedPartyTiles,
} from './HomePage';
import type { SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import type { AtlasVoteEntry, PendingPreview, PendingSubmission } from '../../lib/iruApi';
import type { SubmissionReceipt as Receipt } from '../../lib/submissions';
import {
  EvidenceBlock,
  PendingDetail,
  PendingRow,
  PendingTableHead,
  ReactionBreakdown,
  RevisionBadge,
  RevisionDetails,
  VoteBadge,
  VoteSection,
} from './SharedCommunity';
import { pendingPartyTiles } from './PartyStrip';
import {
  hasRevisionInfo,
  humanizeVoteError,
  issueUrlForPending,
  issueUrlForShared,
  mergeVoteForRecord,
  pendingCredit,
  pendingDisplayTitle,
  pendingSearchText,
  pendingSpecDisplay,
  pendingVoteView,
  sharedRevisionNumber,
  snapshotVoteForRecord,
  sortPendingItems,
  sortSharedRecords,
  voteBreakdown,
  voteTooltip,
  type VoteView,
} from './communityHelpers';
import { dataWithShared, makeTestBuild, makeTestSharedRecord, testData, testIndex } from '../playbook/playbookTestFixtures';

const noop = () => {};
const inRouter = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(
  createElement(MemoryRouter, null, node),
);

function makeSharedRecord(overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  const build = makeTestBuild({ name: 'Fixture Shared Build' });
  return makeTestSharedRecord(build, {
    id: 'shared:fixture-cleric',
    slug: 'fixture-cleric',
    name: 'Fixture Shared Build',
    buildName: build.name,
    specName: 'Evoker',
    stage: 'guilds',
    stageLabel: 'Guilds · RD 415+',
    rd: 430,
    experimental: false,
    tags: ['endgame', 'boss-killer', 'combo', 'speed-farm'],
    author: 'Fixture Author',
    credit: 'Fixture Author',
    reviewer: 'Fixture Reviewer',
    reviewedAt: '2026-12-08T12:00:00.000Z',
    approvedAt: '2026-12-09T12:00:00.000Z',
    ...overrides,
  });
}

describe('Home saved-build origin and party helpers', () => {
  it('derives shared origin chips and detects locally edited copies from semantic loadout', () => {
    const rec = makeSharedRecord();
    const data = dataWithShared(rec);
    const base = makeTestBuild({ name: 'Shared copy', originSharedId: rec.id });
    const exact = savedOriginInfo(data, base);
    expect(exact.kind).toBe('shared');
    expect(exact.chipLabel).toBe('Shared · Fixture Author');
    expect(exact.edited).toBe(false);
    expect(exact.tooltip).toContain('Fixture Shared Build');

    const edited = { ...base, party: base.party.map((s, i) => (i === 0 ? { ...s, notes: 'note only' } : s)) };
    expect(savedOriginInfo(data, edited).edited).toBe(false);
    const changed = { ...base, specializationId: 'spec:hell-knight' };
    const changedInfo = savedOriginInfo(data, changed);
    expect(changedInfo.kind).toBe('shared');
    expect(changedInfo.edited).toBe(true);
    expect(changedInfo.tooltip).toContain('locally edited');

    const plain = savedOriginInfo(data, { ...base, originSharedId: undefined });
    expect(plain).toMatchObject({ kind: null, chipLabel: null, edited: false });
  });

  it('maps local submission receipts to In review / Approved statuses per saved build', () => {
    const rec = makeSharedRecord({ submissionId: 'sub_approved' });
    const data = dataWithShared(rec);
    const b1 = makeTestBuild({ id: 'build_1', name: 'Submitted build' });
    const b2 = makeTestBuild({ id: 'build_2', name: 'Pending build' });
    const receipts: Receipt[] = [
      { id: 'sub_approved', title: 'Approved build', slugHint: 'approved', createdAt: '2026-12-10T00:00:00.000Z', buildId: 'build_1' },
      { id: 'sub_pending', title: 'Pending build', slugHint: 'pending', createdAt: '2026-12-11T00:00:00.000Z', buildId: 'build_2' },
      { id: 'sub_other', title: 'Other build', slugHint: 'other', createdAt: '2026-12-12T00:00:00.000Z', buildId: 'build_missing' },
    ];
    const statuses = savedSubmissionStatuses(data, [b1, b2], receipts);
    expect(statuses.get('build_1')).toBe('Approved');
    expect(statuses.get('build_2')).toBe('In review');
    expect(statuses.has('build_missing')).toBe(false);
    expect(savedSubmissionStatuses(data, [b1, b2], []).size).toBe(0);
  });

  it('builds six portrait tiles with real names and empty slots', () => {
    const build = makeTestBuild();
    const tiles = savedPartyTiles(build, testIndex);
    expect(tiles).toHaveLength(6);
    expect(tiles[0].name).toBe('Aegis Angel');
    expect(tiles.filter((t) => !t.name)).toHaveLength(5);
    expect(tiles[5].title).toBe('Empty slot VI');
    expect(testData.creatures.length).toBeGreaterThan(0);
  });
});

describe('Home dense table components', () => {
  it('renders 6 mini party sprites with fusion pin + title and dim empty slots', () => {
    const b = makeTestBuild();
    const partner = testData.creatures.find((c) => c.name !== 'Aegis Angel' && !c.id.includes('aegis'));
    if (partner) b.party[0] = { ...b.party[0], fusionId: partner.id };
    const tiles = savedPartyTiles(b, testIndex);
    const html = renderToStaticMarkup(createElement(MiniParty, { tiles }));
    expect((html.match(/class="hl-mini/g) ?? []).length).toBe(6);
    if (partner) {
      expect(html).toContain('hl-fusion-pin');
      expect(html).toContain('Fusion:');
    }
    expect((html.match(/role="img"/g) ?? []).length).toBe(1);

    const earlyHtml = renderToStaticMarkup(createElement(MiniParty, { tiles }));
    expect((earlyHtml.match(/hl-mini is-empty/g) ?? []).length).toBe(5);
    expect(earlyHtml).toContain('title="Empty slot VI"');
    if (partner) expect(earlyHtml).toContain('hl-fusion-pin');
  });

  it('SavedBuildRow renders a dense table row with all actions and the new Submit route', () => {
    const rec = makeSharedRecord();
    const data = dataWithShared(rec);
    const b = makeTestBuild({ id: 'saved_fixture', name: 'Fixture Endgame Build', originSharedId: rec.id });
    const originInfo = savedOriginInfo(data, b);
    const chips = { error: 0, warning: 0, info: 0 };
    const props = {
      build: b,
      sum: chips,
      originInfo,
      submissionStatus: 'In review' as const,
      tiles: savedPartyTiles(b, testIndex),
      specName: 'Evoker',
      position: 0,
      isRenaming: false,
      menuOpen: false,
      renameDraft: '',
      onRenameDraft: noop,
      onBeginRename: noop,
      onCommitRename: noop,
      onCancelRename: noop,
      onTitleClick: noop,
      onTitleDoubleClick: noop,
      onToggleMenu: noop,
      onCloseMenu: noop,
      onShare: noop,
      onDuplicate: noop,
      onExport: noop,
      onDelete: noop,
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
    expect(html).toContain('role="img"'); // spec GameIcon / party group
    expect(html).toContain('home-open-link');
    expect(html).toContain('home-playbook-link');
    expect(html).toContain('home-numbers-link');
    expect(html).toContain('aria-label="More actions for Fixture Endgame Build"');
    expect(html).not.toContain('h-saved-card');
    expect(html).not.toContain('home-submit-link'); // closed menu only
    expect(html).not.toContain('card-menu-pop');

    const openHtml = inRouter(createElement(SavedBuildRow, { ...props, menuOpen: true }));
    expect(openHtml).toContain('card-menu-pop');
    expect(openHtml).toContain('role="menu"');
    for (const item of ['Submit for review', 'Share', 'Optimize', 'Upgrade plan', 'Compare', 'Duplicate', 'Export JSON', 'Delete']) {
      expect(openHtml).toContain(item);
    }
    expect(openHtml).toContain('home-submit-link');
    expect(openHtml).toContain('href="/build/saved_fixture/submit"');
    expect(openHtml).not.toContain('/submit?build=');
    expect(openHtml).toContain('home-upgrade-link');
    expect(openHtml).toContain('href="/build/saved_fixture/upgrade"');

    const renamed = inRouter(createElement(SavedBuildRow, { ...props, isRenaming: true, renameDraft: 'Fixture Endgame Build' }));
    expect(renamed).toContain('build-card-title-input');
    expect(renamed).toContain('aria-label="Rename Fixture Endgame Build"');

    const invalid = inRouter(createElement(SavedBuildRow, {
      ...props,
      sum: { error: 2, warning: 1, info: 0 },
      originInfo: { ...originInfo, edited: true },
      submissionStatus: 'Approved',
    }));
    expect(invalid).toContain('2 errors');
    expect(invalid).toContain('1 warning');
    expect(invalid).toContain('Locally edited');
    expect(invalid).toContain('Approved');
  });

  it('SharedBuildRow renders approved badge, submitter/date meta, mini party and actions', () => {
    const rec = makeSharedRecord();
    const html = inRouter(createElement(SharedBuildRow, {
      rec,
      tiles: sharedPartyTiles(rec, testIndex),
      position: 0,
      onDetails: noop,
      onSaveCopy: noop,
    }));
    expect(html).toContain('hl-row hl-tr hl-shared-row shared-row');
    expect(html).toContain('role="row"');
    expect(html).toContain('Approved build');
    expect(html).toContain('Reviewed and approved by Fixture Reviewer');
    expect(html).toContain('Fixture Author');
    expect(html).toContain('Dec 9, 2026');
    expect(html).toContain('<strong>Evoker</strong>'); // spec label in byline
    expect(html).toContain('Guilds');
    expect(html).toContain('RD 430');
    expect(html).toContain('hl-party');
    expect(html).toContain('>Details<');
    expect(html).toContain('Save a copy');
    expect(html).not.toContain('h-saved-card');

    const partial = makeSharedRecord({
      extras: { ...rec.extras, creatureCount: 4 },
      experimental: true,
    });
    const partialHtml = inRouter(createElement(SharedBuildRow, {
      rec: partial,
      tiles: sharedPartyTiles(partial, testIndex),
      position: 1,
      onDetails: noop,
      onSaveCopy: noop,
    }));
    expect(partialHtml).toContain('is-partial');
    expect(partialHtml).toContain('Partial party · 4/6 creatures');
    expect(partialHtml).toContain('Experimental');
  });
});

describe('Home header + canonical layout contract', () => {
  it('toolbar actions expose Tutorial, Import and New build (no Submit)', () => {
    const html = inRouter(createElement(HomeHeadActions, { onImport: noop, onNew: noop }));
    expect(html).toContain('home-tutorial-link');
    expect(html).toContain('href="/tutorial"');
    expect(html).toContain('Tutorial');
    expect(html).toContain('home-import-btn');
    expect(html).toContain('Import');
    expect(html).toContain('home-new-btn');
    expect(html).toContain('New build');
    expect(html).not.toContain('/submit');
    expect(html).not.toContain('home-head-submit');
    expect(html).not.toContain('home-view-toggle');
  });

  it('HomePage is the dense Builds | Shared workspace with no Atlas guide remnants', () => {
    const src = fs.readFileSync(new URL('./HomePage.tsx', import.meta.url), 'utf8');
    expect(src).not.toContain('siralim.atlas.home.view');
    expect(src).not.toContain('HOME_VIEW_KEY');
    expect(src).not.toContain('home-view-toggle');
    expect(src).not.toContain('home-view-btn');
    expect(src).not.toContain('h-saved-card');
    expect(src).not.toContain('h-atlas-card');
    expect(src).not.toContain('home-head-submit');
    expect(src).not.toContain('LoadHomeView');
    expect(src).not.toContain('loadHomeView');
    expect(src).not.toContain('AtlasGuideRow');
    expect(src).not.toContain('guideModel');
    expect(src).not.toContain('atlasGuides');
    expect(src).not.toContain('Atlas builds');
    expect(src).not.toContain('/?tab=guides');
    expect(src).not.toContain('/guides');
    expect(src).toContain('SavedBuildRow');
    expect(src).toContain('SharedBuildRow');
    expect(src).toContain('role="table"');
    // Builds | Shared tabs: both always rendered; Shared has a clean zero-state message.
    expect(src).toContain('> Builds <span className="home-tab-count">');
    expect(src).toContain('> Shared <span className="home-tab-count">');
    expect(src).toContain('No shared builds yet');
    expect(src).toContain('Approved community builds appear here after review.');
    expect(src).toContain('No builds yet');
    expect(src).toContain('/build/${b.id}/submit');

    const oldView = src.match(/viewMode|setViewMode|HomeView/g) ?? [];
    expect(oldView).toHaveLength(0);

    const css = fs.readFileSync(new URL('./home.css', import.meta.url), 'utf8');
    expect(css).not.toMatch(/linear-gradient|radial-gradient/);
    expect(css).not.toMatch(/text-shadow/);
    expect(css).not.toMatch(/infinite/);
    expect(css).not.toContain('h-saved-card');
    expect(css).not.toContain('h-atlas-card');
    expect(css).not.toContain('home-view-toggle');
    expect(css).not.toContain('hl-atlas-table');
    expect(css).not.toMatch(/atlas/i);
    expect(css).toContain('.hl-saved-table');
    expect(css).toContain('.hl-shared-table');
  });
});

// ---------------------------------------------------------------------------
// Stage 3D: community votes, pending queue, simulated evidence, revisions
// ---------------------------------------------------------------------------

const liveVoteFixture: AtlasVoteEntry = {
  issueNumber: 41,
  up: 14,
  down: 2,
  heart: 3,
  laugh: 1,
  hooray: 2,
  confused: 0,
  rocket: 4,
  eyes: 1,
  total: 27,
  net: 12,
  capturedAt: '2026-12-22T12:00:00.000Z',
  stale: false,
};

const snapshotReactionsFixture = {
  up: 5,
  down: 2,
  heart: 1,
  laugh: 0,
  hooray: 0,
  confused: 0,
  rocket: 0,
  eyes: 0,
  total: 8,
  net: 3,
  capturedAt: '2026-12-20T12:00:00.000Z',
};

const evidenceFixture: SharedBuildEvidence = {
  kind: 'simulated',
  generatedAt: '2026-12-21T12:00:00.000Z',
  dataVersion: '2026.12.19',
  coverage: {
    exact: 9,
    approx: 3,
    unmodeled: 2,
    exactPct: 64.3,
    approxPct: 21.4,
    modeledPct: 85.7,
    unmodeledPct: 14.3,
  },
  dummy: { expectedDamage: 123456, ttkTurns: 4.25, speed: 82, consistencyPct: 91.5 },
  enemy: { survivabilityPct: 77.8, control: 2.5, reliabilityPct: 84, ttkTurns: 5.5, enemyHpRemainingPct: 12.4 },
  score: 0.87,
  assumptionsCount: 14,
};

function makePendingPreview(overrides: Partial<PendingPreview> = {}): PendingPreview {
  const creatureA = testData.creatures.find((c) => c.name === 'Aegis Angel') ?? testData.creatures[0];
  const creatureB = testData.creatures.find((c) => c.id !== creatureA.id) ?? testData.creatures[1];
  return {
    formatVersion: 2,
    submissionId: 'sub_pending001',
    title: 'Pending Evoker',
    name: 'Pending Evoker Build',
    credit: 'Pending Author',
    author: 'Pending Author',
    stage: 'story',
    specializationId: 'spec:animator',
    specName: 'Animator',
    rd: 55,
    testedRd: 55,
    tags: ['beginner-friendly', 'budget', 'combo'],
    experimental: false,
    summary: 'A short pending summary for tests.',
    strategy: 'Shield up, then burn the boss down.',
    commentary: {
      turnOrder: 'Shield first.',
      macros: 'Cast twice.',
      contentWarnings: ['Flashing effects.'],
    },
    partyCount: 2,
    party: [
      { creatureId: creatureA.id, fusionId: creatureB.id },
      { creatureId: creatureB.id, fusionId: null },
      { creatureId: null, fusionId: null },
      { creatureId: null, fusionId: null },
      { creatureId: null, fusionId: null },
      { creatureId: null, fusionId: null },
    ],
    ...overrides,
  };
}

function makePendingItem(overrides: Partial<PendingSubmission> = {}): PendingSubmission {
  return {
    issueNumber: 41,
    title: 'Issue title pending',
    url: 'https://github.com/IrulanSB/siralim-atlas/issues/41',
    htmlUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/41',
    author: 'octocat',
    createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z',
    comments: 2,
    labels: ['submission', 'status:pending'],
    votes: { ...liveVoteFixture, issueNumber: 41 },
    preview: makePendingPreview(),
    ...overrides,
  };
}

function makeVoteView(overrides: Partial<VoteView> = {}): VoteView {
  return {
    ...liveVoteFixture,
    source: 'live',
    ...overrides,
  };
}

describe('Community vote helpers', () => {
  it('merges live votes over snapshot reactions and never lets an error entry wipe snapshot counts', () => {
    const rec = makeSharedRecord({ issueNumber: 41, reactions: snapshotReactionsFixture });
    const snapshot = snapshotVoteForRecord(rec);
    expect(snapshot).toMatchObject({ up: 5, down: 2, total: 8, net: 3, source: 'snapshot' });
    expect(snapshot?.capturedAt).toBe('2026-12-20T12:00:00.000Z');

    const merged = mergeVoteForRecord(rec, liveVoteFixture);
    expect(merged).toMatchObject({ up: 14, down: 2, net: 12, total: 27, source: 'live', stale: false });
    expect(voteBreakdown(merged).map((e) => e.count)).toEqual([14, 2, 3, 1, 2, 0, 4, 1]);

    const errorLive: AtlasVoteEntry = { ...liveVoteFixture, up: 0, down: 0, total: 0, net: 0, error: 'rate_limited' };
    const fallback = mergeVoteForRecord(rec, errorLive);
    expect(fallback).toMatchObject({ source: 'snapshot', up: 5, down: 2, net: 3 });
    expect(fallback?.error).toBeUndefined();

    const withoutSnapshot = makeSharedRecord({ issueNumber: 41 });
    const errorOnly = mergeVoteForRecord(withoutSnapshot, errorLive);
    expect(errorOnly).toMatchObject({ source: 'live', up: 0, net: 0, error: 'rate_limited' });
    expect(mergeVoteForRecord(withoutSnapshot, null)).toBeNull();
  });

  it('explains votes in tooltips and maps backend error codes', () => {
    const tip = voteTooltip(makeVoteView({ stale: true, warning: 'GitHub request failed' }));
    expect(tip).toContain('Net +12');
    expect(tip).toContain('Up 14');
    expect(tip).toContain('Down 2');
    expect(tip).toContain('stale cached counts');
    expect(voteTooltip(null)).toBe('No vote data yet');
    expect(humanizeVoteError('rate_limited')).toBe('GitHub rate limit');
    expect(humanizeVoteError('not_found')).toBe('issue not found');
    expect(humanizeVoteError('')).toBe('unavailable');
  });

  it('builds issue URLs from explicit issue URLs, sourceUrl or issueNumber fallback', () => {
    const rec = makeSharedRecord({ issueNumber: 77 });
    expect(issueUrlForShared(rec)).toBe('https://github.com/IrulanSB/siralim-atlas/issues/77');

    const withSource = makeSharedRecord({ issueNumber: 77, sourceUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/123#issue-1' });
    expect(issueUrlForShared(withSource)).toBe('https://github.com/IrulanSB/siralim-atlas/issues/123#issue-1');

    const nonIssueSource = makeSharedRecord({ issueNumber: 77, sourceUrl: 'https://example.com/video/1' });
    expect(issueUrlForShared(nonIssueSource)).toBe('https://github.com/IrulanSB/siralim-atlas/issues/77');

    const noIssue = makeSharedRecord({ sourceUrl: 'https://example.com/video/1' });
    expect(issueUrlForShared(noIssue)).toBeNull();

    expect(issueUrlForPending(makePendingItem({ htmlUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/41' })))
      .toBe('https://github.com/IrulanSB/siralim-atlas/issues/41');
  });

  it('sorts approved and pending records by most upvoted with net/up/total/date tie-breakers', () => {
    const a = makeSharedRecord({
      id: 'shared:a', slug: 'a', name: 'A', issueNumber: 1,
      reactions: { ...snapshotReactionsFixture, up: 2, down: 0, total: 2, net: 2 },
      approvedAt: '2026-12-01T00:00:00.000Z',
    });
    const b = makeSharedRecord({
      id: 'shared:b', slug: 'b', name: 'B', issueNumber: 2,
      reactions: { ...snapshotReactionsFixture, up: 5, down: 1, total: 6, net: 4 },
      approvedAt: '2026-12-02T00:00:00.000Z',
    });
    const c = makeSharedRecord({
      id: 'shared:c', slug: 'c', name: 'C', issueNumber: 3,
      approvedAt: '2026-12-03T00:00:00.000Z',
    });
    const d = makeSharedRecord({
      id: 'shared:d', slug: 'd', name: 'D', issueNumber: 4,
      reactions: { ...snapshotReactionsFixture, up: 4, down: 2, total: 6, net: 2 },
      approvedAt: '2026-12-04T00:00:00.000Z',
    });
    const records = [a, b, c, d];
    expect(sortSharedRecords(records, 'default', {}).map((r) => r.name)).toEqual(['A', 'B', 'C', 'D']);

    const liveVotes = { '3': { ...liveVoteFixture, issueNumber: 3, up: 9, down: 1, total: 12, net: 8 } };
    // C wins via live net 8; B net 4; then tie net 2: D has more up (4 > 2) so D before A.
    expect(sortSharedRecords(records, 'most-upvoted', liveVotes).map((r) => r.name)).toEqual(['C', 'B', 'D', 'A']);

    const tieDate1 = makeSharedRecord({ id: 'shared:t1', slug: 't1', name: 'T1', reactions: { ...snapshotReactionsFixture, up: 1, down: 0, total: 1, net: 1 }, approvedAt: '2026-12-01T00:00:00.000Z' });
    const tieDate2 = makeSharedRecord({ id: 'shared:t2', slug: 't2', name: 'T2', reactions: { ...snapshotReactionsFixture, up: 1, down: 0, total: 1, net: 1 }, approvedAt: '2026-12-09T00:00:00.000Z' });
    expect(sortSharedRecords([tieDate1, tieDate2], 'most-upvoted', {}).map((r) => r.name)).toEqual(['T2', 'T1']);

    const p1 = makePendingItem({ issueNumber: 1, title: 'P1', votes: { ...liveVoteFixture, issueNumber: 1, up: 2, down: 1, total: 3, net: 1 } });
    const p2 = makePendingItem({ issueNumber: 2, title: 'P2', votes: { ...liveVoteFixture, issueNumber: 2, up: 10, down: 1, total: 12, net: 9 } });
    const p3 = makePendingItem({ issueNumber: 3, title: 'P3', votes: { ...liveVoteFixture, issueNumber: 3, up: 4, down: 1, total: 5, net: 3 } });
    expect(sortPendingItems([p1, p2, p3], 'default').map((p) => p.title)).toEqual(['P1', 'P2', 'P3']);
    expect(sortPendingItems([p1, p2, p3], 'most-upvoted').map((p) => p.title)).toEqual(['P2', 'P3', 'P1']);
  });

  it('derives revision badges/history and resolves pending display metadata', () => {
    expect(hasRevisionInfo(makeSharedRecord())).toBe(false);
    expect(sharedRevisionNumber(makeSharedRecord())).toBe(1);
    const revised = makeSharedRecord({
      publishedRevision: 3,
      supersedes: 'shared:old-build',
      revisionHistory: [
        { revision: 1, title: 'First cut', approvedAt: '2026-11-01T12:00:00.000Z' },
        { revision: 2, title: 'Second cut', supersedes: 'shared:old-build', approvedAt: '2026-11-20T12:00:00.000Z' },
      ],
    });
    expect(hasRevisionInfo(revised)).toBe(true);
    expect(sharedRevisionNumber(revised)).toBe(3);

    const pending = makePendingItem();
    expect(pendingDisplayTitle(pending)).toBe('Pending Evoker Build');
    expect(pendingCredit(pending)).toBe('Pending Author');
    const spec = pendingSpecDisplay(pending, testIndex);
    expect(spec.name).toBe('Animator');
    expect(spec.iconId).toBe('spec:animator');
    expect(pendingSearchText(pending, testIndex)).toContain('pending evoker build');
    expect(pendingSearchText(pending, testIndex)).toContain('animator');
    expect(pendingVoteView(pending)?.net).toBe(12);
    expect(pendingVoteView({ ...pending, votes: { ...liveVoteFixture, up: 9, down: 1 } })?.net).toBe(8);

    const tiles = pendingPartyTiles(pending.preview, testIndex);
    expect(tiles).toHaveLength(6);
    expect(tiles?.[0].name).toBe('Aegis Angel');
    expect(tiles?.[1].name).toBeTruthy();
    expect(tiles?.filter((t) => !t.name)).toHaveLength(4);
    expect(pendingPartyTiles(undefined, testIndex)).toBeNull();
    expect(pendingPartyTiles(makePendingPreview({ party: [{ creatureId: 'creature:missing', fusionId: null }] }), testIndex)).toBeNull();
  });
});

describe('Community vote + evidence + revision components', () => {
  it('renders compact vote badges for positive, negative, zero, stale and missing votes', () => {
    const up = renderToStaticMarkup(createElement(VoteBadge, { vote: makeVoteView() }));
    expect(up).toContain('vote-badge is-up');
    expect(up).toContain('▲ 12');
    expect(up).toContain('Up 14');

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
  });

  it('renders the 8-reaction breakdown and the vote section with GitHub + refresh actions', () => {
    const breakdown = renderToStaticMarkup(createElement(ReactionBreakdown, { vote: makeVoteView() }));
    for (const label of ['Up', 'Down', 'Heart', 'Laugh', 'Hooray', 'Confused', 'Rocket', 'Eyes']) {
      expect(breakdown).toContain(label);
    }
    expect(breakdown.match(/role="listitem"/g)).toHaveLength(8);
    expect(breakdown).toContain('❤️');
    expect(breakdown).toContain('👀');

    const html = renderToStaticMarkup(createElement(VoteSection, {
      vote: makeVoteView(),
      issueUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/41',
      apiEnabled: true,
      onRefresh: noop,
      note: 'Votes carry over when approved.',
    }));
    expect(html).toContain('Community votes');
    expect(html).toContain('Net <strong>+12</strong>');
    expect(html).toContain('live · GitHub reactions');
    expect(html).toContain('Captured Dec 22, 2026');
    expect(html).toContain('Vote on GitHub');
    expect(html).toContain('href="https://github.com/IrulanSB/siralim-atlas/issues/41"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer noopener"');
    expect(html).toContain('Refresh votes');
    expect(html).toContain('Votes carry over when approved.');

    const refreshing = renderToStaticMarkup(createElement(VoteSection, {
      vote: makeVoteView({ source: 'snapshot' }),
      issueUrl: null,
      apiEnabled: true,
      refreshing: true,
      refreshError: 'Could not refresh votes. Showing the last known counts.',
      onRefresh: noop,
    }));
    expect(refreshing).toContain('snapshot');
    expect(refreshing).toContain('Refreshing…');
    expect(refreshing).toContain('disabled');
    expect(refreshing).toContain('Could not refresh votes');
    expect(refreshing).not.toContain('Vote on GitHub');

    const offline = renderToStaticMarkup(createElement(VoteSection, {
      vote: makeVoteView({ source: 'snapshot', stale: true }),
      issueUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/41',
      apiEnabled: false,
    }));
    expect(offline).not.toContain('Refresh votes');
    expect(offline).toContain('Vote on GitHub');
    expect(offline).toContain('Stale cache');

    const noVotes = renderToStaticMarkup(createElement(VoteSection, { vote: null, issueUrl: null }));
    expect(noVotes).toContain('No vote counts captured yet.');
    expect(noVotes).not.toContain('Vote on GitHub');
  });

  it('renders the simulated evidence block with honest wording, coverage, dummy and enemy metrics', () => {
    expect(renderToStaticMarkup(createElement(EvidenceBlock, { evidence: null }))).toBe('');
    const html = renderToStaticMarkup(createElement(EvidenceBlock, { evidence: evidenceFixture }));
    expect(html).toContain('Simulated summary');
    expect(html).toContain('Simulated · deterministic engine');
    expect(html).toContain('not an official or verified in-game measurement');
    expect(html).toContain('Generated ');
    expect(html).toContain('Data 2026.12.19');
    expect(html).toContain('Exact');
    expect(html).toContain('64.3%');
    expect(html).toContain('9 mechanics');
    expect(html).toContain('Approx');
    expect(html).toContain('21.4%');
    expect(html).toContain('Unmodeled');
    expect(html).toContain('14.3%');
    expect(html).toContain('Dummy metrics');
    expect(html).toContain('123,456');
    expect(html).toContain('4.3 turns');
    expect(html).toContain('91.5%');
    expect(html).toContain('Enemy metrics');
    expect(html).toContain('Survivability');
    expect(html).toContain('77.8%');
    expect(html).toContain('84%');
    expect(html).toContain('5.5 turns');
    expect(html).toContain('Enemy HP remaining');
    expect(html).toContain('12.4%');
    expect(html).toContain('Engine score');
    expect(html).toContain('0.87');
    expect(html).toContain('Assumptions');
    expect(html).toContain('>14<');
    expect(html.match(/evidence-bar-seg/g)).toHaveLength(3);
  });

  it('renders revision badges and expandable revision history only when revision info exists', () => {
    const base = makeSharedRecord();
    expect(renderToStaticMarkup(createElement(RevisionBadge, { rec: base }))).toBe('');
    expect(renderToStaticMarkup(createElement(RevisionDetails, { rec: base }))).toBe('');

    const revised = makeSharedRecord({
      publishedRevision: 2,
      supersedes: 'shared:previous-build',
      revisionHistory: [
        { revision: 1, title: 'Original cut', approvedAt: '2026-11-01T12:00:00.000Z' },
        { revision: 2, title: 'Balance pass', supersedes: 'shared:previous-build', approvedAt: '2026-11-20T12:00:00.000Z' },
      ],
    });
    const badge = renderToStaticMarkup(createElement(RevisionBadge, { rec: revised }));
    expect(badge).toContain('Revision 2');
    expect(badge).toContain('shared-rev-tag');

    const details = renderToStaticMarkup(createElement(RevisionDetails, { rec: revised }));
    expect(details).toContain('<details');
    expect(details).toContain('Revision 2');
    expect(details).toContain('2 recorded');
    expect(details).toContain('Original cut');
    expect(details).toContain('Balance pass');
    expect(details).toContain('supersedes shared:previous-build');
    expect(details).not.toContain('open=""');

    const historyOnly = makeSharedRecord({ publishedRevision: 1, revisionHistory: [{ revision: 2 }] });
    expect(renderToStaticMarkup(createElement(RevisionBadge, { rec: historyOnly }))).toContain('Revision 2');
  });

  it('SharedBuildRow includes snapshot vote badge + revision badge and accepts live merged votes', () => {
    const rec = makeSharedRecord({
      issueNumber: 41,
      reactions: snapshotReactionsFixture,
      publishedRevision: 2,
      revisionHistory: [{ revision: 1 }, { revision: 2 }],
    });
    const snapshotHtml = inRouter(createElement(SharedBuildRow, {
      rec,
      tiles: sharedPartyTiles(rec, testIndex),
      position: 0,
      onDetails: noop,
      onSaveCopy: noop,
    }));
    expect(snapshotHtml).toContain('vote-badge is-up');
    expect(snapshotHtml).toContain('▲ 3');
    expect(snapshotHtml).toContain('shard snapshot');
    expect(snapshotHtml).toContain('Revision 2');
    expect(snapshotHtml).toContain('hl-col-votes');

    const liveHtml = inRouter(createElement(SharedBuildRow, {
      rec,
      tiles: sharedPartyTiles(rec, testIndex),
      position: 0,
      vote: mergeVoteForRecord(rec, liveVoteFixture),
      onDetails: noop,
      onSaveCopy: noop,
    }));
    expect(liveHtml).toContain('▲ 12');
    expect(liveHtml).not.toContain('shard snapshot');

    const noVote = makeSharedRecord();
    const emptyHtml = inRouter(createElement(SharedBuildRow, {
      rec: noVote,
      tiles: sharedPartyTiles(noVote, testIndex),
      position: 0,
      onDetails: noop,
      onSaveCopy: noop,
    }));
    expect(emptyHtml).toContain('vote-badge is-empty');
  });
});

describe('In review pending rows + detail modal', () => {
  it('renders a dense pending row with spec icon, sprites, votes, tags and GitHub link', () => {
    const item = makePendingItem();
    const html = renderToStaticMarkup(createElement(PendingRow, {
      item,
      index: testIndex,
      position: 0,
      onDetails: noop,
    }));
    expect(html).toContain('hl-row hl-tr hl-shared-row hl-pending-row');
    expect(html).toContain('data-issue-number="41"');
    expect(html).toContain('Pending Evoker Build');
    expect(html).toContain('In review');
    expect(html).toContain('review-badge');
    expect(html).toContain('Animator');
    expect(html).toContain('data-icon-id="spec:animator"');
    expect(html).toContain('Pending Author');
    expect(html).toContain('hl-party');
    expect(html).toContain('Aegis Angel'); // party aria-label resolves creature
    expect(html).toContain('2/6');
    expect(html).toContain('▲ 12');
    expect(html).toContain('vote-badge is-up');
    expect(html).toContain('Story');
    expect(html).toContain('RD 55');
    expect(html).toContain('Beginner-friendly');
    expect(html).toContain('Budget');
    expect(html).toContain('+1');
    expect(html).toContain('Vote on GitHub');
    expect(html).toContain('href="https://github.com/IrulanSB/siralim-atlas/issues/41"');
    expect(html).toContain('Details');
    expect(html).not.toContain('Save a copy');
  });

  it('renders parse-error pending rows without sprites and still exposes votes', () => {
    const item = makePendingItem({
      issueNumber: 55,
      title: 'Unreadable submission issue',
      preview: undefined,
      parseError: 'No submission packet JSON found.',
      votes: { ...liveVoteFixture, issueNumber: 55, up: 0, down: 0, total: 0, net: 0 },
    });
    const html = renderToStaticMarkup(createElement(PendingRow, {
      item,
      index: testIndex,
      position: 0,
      onDetails: noop,
    }));
    expect(html).toContain('Unreadable submission issue');
    expect(html).toContain('Unreadable packet');
    expect(html).toContain('pending-party-empty');
    expect(html).not.toContain('hl-party');
    expect(html).toContain('vote-badge is-zero');
    expect(html).toContain('Vote on GitHub');
  });

  it('PendingTableHead matches the shared column layout including Votes', () => {
    const html = renderToStaticMarkup(createElement(PendingTableHead));
    expect(html).toContain('hl-col-name');
    expect(html).toContain('hl-col-byline');
    expect(html).toContain('hl-col-party');
    expect(html).toContain('hl-col-votes');
    expect(html).toContain('Votes');
    expect(html).toContain('hl-col-stage');
    expect(html).toContain('hl-col-actions');
  });

  it('PendingDetail renders preview summary/commentary/party, votes, carry-over note and actions', () => {
    const item = makePendingItem();
    const html = renderToStaticMarkup(createElement(PendingDetail, {
      item,
      index: testIndex,
      apiEnabled: true,
      onRefresh: noop,
      refreshError: null,
    }));
    expect(html).toContain('In review');
    expect(html).toContain('Pending Author');
    expect(html).toContain('Issue <strong>#41</strong>');
    expect(html).toContain('A short pending summary for tests.');
    expect(html).toContain('Shield up, then burn the boss down.');
    expect(html).toContain('Author commentary');
    expect(html).toContain('Opening &amp; turn order');
    expect(html).toContain('Shield first.');
    expect(html).toContain('Content notes');
    expect(html).toContain('Flashing effects.');
    expect(html).toContain('Party preview');
    expect(html).toContain('Aegis Angel');
    expect(html).toContain('lib-party-list');
    expect(html).toContain('fused with');
    expect(html).toContain('Community votes');
    expect(html).toContain('Net <strong>+12</strong>');
    expect(html).toContain('Vote on GitHub');
    expect(html).toContain('Open issue');
    expect(html).toContain('Refresh votes');
    expect(html).toContain('carry over automatically when the build is approved');
    expect(html).not.toContain('Save a copy');

    const offline = renderToStaticMarkup(createElement(PendingDetail, {
      item,
      index: testIndex,
      apiEnabled: false,
    }));
    expect(offline).not.toContain('Refresh votes');
    expect(offline).toContain('Vote on GitHub');
  });

  it('PendingDetail shows the parse error hint for unreadable packets', () => {
    const item = makePendingItem({
      issueNumber: 56,
      preview: undefined,
      parseError: 'Submission packet JSON is malformed or truncated.',
    });
    const html = renderToStaticMarkup(createElement(PendingDetail, { item, index: testIndex }));
    expect(html).toContain('pending-parse-warning');
    expect(html).toContain('Preview unavailable: Submission packet JSON is malformed or truncated.');
    expect(html).toContain('Votes still count on the GitHub issue.');
    expect(html).toContain('Community votes');
    expect(html).toContain('Net <strong>+12</strong>');
  });
});

describe('Stage 3D HomePage wiring contract', () => {
  it('wires live votes, pending queue, sorting and online empty copy into HomePage', () => {
    const src = fs.readFileSync(new URL('./HomePage.tsx', import.meta.url), 'utf8');
    expect(src).toContain('fetchAtlasVotes');
    expect(src).toContain('fetchAtlasPending');
    expect(src).toContain('fetchAtlasVote');
    expect(src).toContain('getIruApiBaseUrl');
    expect(src).toContain('Most upvoted');
    expect(src).toContain('Curated order');
    expect(src).toContain('No approved community builds yet');
    expect(src).toContain('Open submissions appear under In review while they wait for review.');
    expect(src).toContain('No open submissions in review.');
    expect(src).toContain('In review');
    expect(src).toContain('<PendingRow');
    expect(src).toContain('<VoteSection');
    expect(src).toContain('<EvidenceBlock');
    expect(src).toContain('<RevisionBadge');
    expect(src).toContain('<RevisionDetails');
    expect(src).toContain('<PendingDetail');
    expect(src).toContain('refreshIssueVotes');
    expect(src).toContain('refreshPendingList');
    // Saved-build status uses the receipt-based map helper (equivalent to submissionStatusForSavedBuild).
    expect(src).toContain('savedSubmissionStatuses');
    expect(src).toContain('mergeVoteForRecord');
    expect(src).toContain('sortSharedRecords');
    expect(src).toContain('sortPendingItems');

    const css = fs.readFileSync(new URL('./home.css', import.meta.url), 'utf8');
    expect(css).toContain('.vote-badge');
    expect(css).toContain('.vote-breakdown');
    expect(css).toContain('.evidence-section');
    expect(css).toContain('.shared-inreview');
    expect(css).toContain('.hl-pending-table');
    expect(css).toContain('.shared-rev-details');
    expect(css).not.toMatch(/linear-gradient|radial-gradient/);
    expect(css).not.toMatch(/text-shadow/);
    expect(css).not.toMatch(/infinite/);
    expect(css).not.toMatch(/atlas/i);
  });
});

