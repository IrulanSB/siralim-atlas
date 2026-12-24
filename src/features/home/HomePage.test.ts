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
import type { Build, SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import type { AtlasVoteEntry, PendingPreview, PendingSubmission } from '../../lib/iruApi';
import type { SubmissionReceipt as Receipt } from '../../lib/submissions';
import {
  EvidenceBlock, PendingDetail, PendingRow, PendingTableHead, ReactionBreakdown, RevisionBadge, RevisionDetails,
  SortTh, VoteBadge,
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
import {
  nextSavedSort, savedSortState, sortSavedBuilds, type SavedSort,
} from './sortHelpers';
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

    const changed = { ...base, specializationId: 'spec:hell-knight' };
    const changedInfo = savedOriginInfo(data, changed);
    expect(changedInfo.kind).toBe('shared');
    expect(changedInfo.edited).toBe(true);
    expect(changedInfo.tooltip).toContain('locally edited');

    const plain = savedOriginInfo(data, { ...base, originSharedId: undefined });
    expect(plain).toMatchObject({ kind: null, chipLabel: null, edited: false });
  });

  it('maps local submission receipts to Approved / In review / Needs changes / Declined statuses per saved build', () => {
    const rec = makeSharedRecord({ submissionId: 'sub_approved' });
    const data = dataWithShared(rec);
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
    const statuses = savedSubmissionStatuses(data, [b1, b2, b3, b4], receipts);
    expect(statuses.get('build_1')).toBe('Approved');
    expect(statuses.get('build_2')).toBe('In review');
    expect(statuses.get('build_3')).toBe('Needs changes');
    expect(statuses.get('build_4')).toBe('Declined');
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
  it('renders 6 party sprites (23px), fusion pin, hover/focus preview and dim empty slots', () => {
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

    const emptyHtml = renderToStaticMarkup(createElement(MiniParty, { tiles: Array.from({ length: 6 }, (_, i) => ({ ...tiles[1], slot: i + 1, name: null })) }));
    expect((emptyHtml.match(/hl-mini is-empty/g) ?? []).length).toBe(6);
    expect(emptyHtml).not.toContain('hl-party-preview');

    const css = fs.readFileSync(new URL('./home.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.hl-mini\s*\{[^}]*width:\s*23px/s);
    expect(css).toMatch(/\.hl-mini > \.sprite\s*\{[^}]*width:\s*23px/s);
    expect(css).toMatch(/\.hl-row\s*\{[^}]*min-height:\s*32px/s);
    const shared = fs.readFileSync(new URL('./shared.css', import.meta.url), 'utf8');
    expect(shared).toContain('.hl-party-preview');
    expect(shared).toContain('.hl-party-wrap:hover .hl-party-preview');
    expect(shared).toContain('.hl-party-wrap:focus-within .hl-party-preview');
    expect(shared).toContain('@media (hover: hover)');
    expect(shared).toContain('animation: hl-party-pop');
    expect(shared).toContain('prefers-reduced-motion');
    expect(shared).toContain('pointer-events: none');
  });

  it('SavedBuildRow renders Open + the lean 5-item menu (Share…, Export JSON, Duplicate build, Submit build…, Delete build…)', () => {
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
    expect(html).toContain('home-open-link');
    expect(html).toContain('aria-label="More actions for Fixture Endgame Build"');
    // Row actions: Open + ⋯ only (no Playbook / Numbers shortcuts).
    expect(html).not.toContain('home-playbook-link');
    expect(html).not.toContain('home-numbers-link');
    expect(html).not.toContain('/playbook');
    expect(html).not.toContain('/numbers');
    expect(html).not.toContain('home-submit-link'); // closed menu only
    expect(html).not.toContain('card-menu-pop');

    const openHtml = inRouter(createElement(SavedBuildRow, { ...props, menuOpen: true }));
    expect(openHtml).toContain('card-menu-pop');
    expect(openHtml).toContain('role="menu"');
    expect((openHtml.match(/role="menuitem"/g) ?? []).length).toBe(5);
    for (const item of ['Share…', 'Export JSON', 'Duplicate build', 'Submit build…', 'Delete build…']) {
      expect(openHtml).toContain(item);
    }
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
      ...props,
      sum: { error: 2, warning: 1, info: 0 },
      originInfo: { ...originInfo, edited: true },
      submissionStatus: 'Needs changes',
    }));
    expect(invalid).toContain('2 errors');
    expect(invalid).toContain('1 warning');
    expect(invalid).toContain('Locally edited');
    expect(invalid).toContain('Needs changes');
  });

  it('SharedBuildRow links to the full /shared/:slug page with Approved status and vote badge', () => {
    const rec = makeSharedRecord();
    const html = inRouter(createElement(SharedBuildRow, {
      rec,
      tiles: sharedPartyTiles(rec, testIndex),
      position: 0,
      onSaveCopy: noop,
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

    const partial = makeSharedRecord({
      extras: { ...rec.extras, creatureCount: 4 },
      experimental: true,
    });
    const partialHtml = inRouter(createElement(SharedBuildRow, {
      rec: partial,
      tiles: sharedPartyTiles(partial, testIndex),
      position: 1,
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

  it('HomePage implements the one-toolbar Builds | Shared workspace with truthful status segments, bidirectional sort headers, Submissions panel and compact empty panels', () => {
    const src = fs.readFileSync(new URL('./HomePage.tsx', import.meta.url), 'utf8');
    const helpers = fs.readFileSync(new URL('./communityHelpers.ts', import.meta.url), 'utf8');
    const communitySrc = fs.readFileSync(new URL('./SharedCommunity.tsx', import.meta.url), 'utf8');
    expect(src).not.toContain('siralim.atlas.home.view');
    expect(src).not.toContain('HOME_VIEW_KEY');
    expect(src).not.toContain('home-view-toggle');
    expect(src).not.toContain('h-saved-card');
    expect(src).not.toContain('h-atlas-card');
    expect(src).not.toContain('h-atlas-table');
    expect(src).not.toContain('AtlasGuideRow');
    expect(src).not.toContain('guideModel');
    expect(src).not.toContain('Atlas builds');
    expect(src).not.toContain('/?tab=guides');
    expect(src).not.toContain('home-playbook-link');
    expect(src).not.toContain('home-numbers-link');
    expect(src).toContain('SavedBuildRow');
    expect(src).toContain('SharedBuildRow');
    expect(src).toContain('role="table"');
    // Tabs: Builds | Shared, with the Shared badge including every pending status bucket.
    expect(src).toContain('> Builds <span className="home-tab-count">');
    expect(src).toContain('> Shared <span className="home-tab-count">');
    expect(src).toContain('const allSharedCount = approvedCount + pendingAllCount;');
    expect(src).toContain('const sharedBadgeCount = allSharedCount;');
    // Segments + counts: All / Approved / In review / Needs changes / Declined.
    expect(src).toContain('role="tablist" aria-label="Shared build status"');
    expect(src).toContain('SHARED_SEGMENTS');
    expect(src).toContain('shared-segment-count');
    expect(src).toContain('selectSharedSegment');
    expect(src).toContain("params.set('status', next)");
    expect(helpers).toContain("needs_changes: 'Needs changes'");
    expect(helpers).toContain("declined: 'Declined'");
    expect(src).toContain('partitionPendingByStatus');
    expect(src).toContain('home-submissions-btn');
    expect(src).toContain('Submissions{');
    expect(src).toContain('<SubmissionsPanel');
    // Pending failure keeps cached rows + inline Retry that resets request state.
    expect(src).toContain('pending-inline-error');
    expect(src).toContain('pending-retry-btn');
    expect(src).toContain('const retryPending = () =>');
    expect(src).toContain('pendingReqRef.current += 1');
    expect(src).toContain('readAtlasPendingCache');
    // No api-config hides non-approved segments + offline live actions.
    expect(src).toContain('const activeSegment: SharedSegment = apiEnabled ? sharedSegment : \'approved\';');
    expect(src).toContain('apiEnabled ? SHARED_SEGMENTS : SHARED_SEGMENTS.filter');
    // Copy-light compact empty panels without duplicate CTAs (one per status bucket).
    expect(src).toContain('No builds yet');
    expect(src).toContain('No approved builds yet');
    expect(src).toContain('No submissions in review');
    expect(src).toContain('No submissions need changes');
    expect(src).toContain('No declined submissions');
    expect(src).toContain('home-empty-panel');
    // No old modals or GitHub user-flow actions.
    expect(src).not.toContain('Vote on GitHub');
    expect(src).not.toContain('Open GitHub Issue');
    expect(src).not.toContain('Review issues');
    expect(src).not.toContain('shared-detail');
    expect(src).not.toContain('pendingDetail');
    expect(src).not.toContain('refreshIssueVotes');
    expect(src).not.toContain('onboarding');
    // Wiring.
    expect(src).toContain('fetchAtlasPending');
    expect(src).toContain('fetchLiveSharedBuilds');
    expect(src).toContain('mergeSharedBuilds');
    expect(src).toContain('setLiveShared');
    expect(src).toContain('fetchAtlasVotesByIds');
    expect(src).toContain('fetchAtlasApprovedSubmissions');
    expect(src).toContain('syncReceiptsWithBackend');
    expect(helpers).toContain('Most upvoted ↓');
    expect(helpers).toContain('Least upvoted ↑');
    expect(helpers).toContain('Curated order');
    expect(helpers).toContain('Realm Depth ↑ (low → high)');
    expect(helpers).toContain('Realm Depth ↓ (high → low)');
    expect(src).toContain('SHARED_SORT_OPTIONS');
    expect(src).toContain('SAVED_SORT_OPTIONS');
    expect(src).toContain('sharedSortThProps');
    expect(communitySrc).toContain('aria-sort');
    expect(communitySrc).toContain('hl-sort-arrow');
    expect(src).toContain('savedSubmissionStatuses');
    expect(src).toContain('mergedVoteForShared');
    expect(src).toContain('sortSharedRecords');
    expect(src).toContain('sortPendingItems');
    expect(src).toContain('<PendingRow');
  });

  it('home.css has no sub-11px font sizes, keeps density, and contains the segment, sort header + empty panel styles', () => {
    const css = fs.readFileSync(new URL('./home.css', import.meta.url), 'utf8');
    const small = [...css.matchAll(/font-size:\s*([0-9.]+)px/g)]
      .map((m) => Number(m[1]))
      .filter((n) => n < 11);
    expect(small).toEqual([]);
    expect(css).toContain('.hl-saved-table');
    expect(css).toContain('.hl-shared-table');
    expect(css).toContain('.hl-pending-table');
    expect(css).toContain('.hl-sort-btn');
    expect(css).toContain('.hl-sort-arrow');
    expect(css).not.toMatch(/linear-gradient|radial-gradient/);
    expect(css).not.toMatch(/text-shadow/);
    expect(css).not.toMatch(/infinite/);
    const shared = fs.readFileSync(new URL('./shared.css', import.meta.url), 'utf8');
    const sharedSmall = [...shared.matchAll(/font-size:\s*([0-9.]+)px/g)]
      .map((m) => Number(m[1]))
      .filter((n) => n < 11);
    expect(sharedSmall).toEqual([]);
    for (const cls of ['.shared-segment', '.shared-segments-row', '.home-empty-panel', '.home-submissions-btn', '.pending-inline-error', '.shared-page', '.vote-bar', '.ev-charts', '.receipt-row']) {
      expect(shared).toContain(cls);
    }
  });
});

// ---------------------------------------------------------------------------
// Community vote helpers, pending, evidence and revisions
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
  score: 87,
  assumptionsCount: 14,
};

function makePendingPreview(overrides: Partial<PendingPreview> = {}): PendingPreview {
  const creatureA = testData.creatures.find((c) => c.name === 'Aegis Angel') ?? testData.creatures[0];
  const creatureB = testData.creatures.find((c) => c.id !== creatureA.id) ?? testData.creatures[1];
  return {
    formatVersion: 2,
    submissionId: 'sub_pending01',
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
    id: 'sub_pending01',
    submissionId: 'sub_pending01',
    status: 'in_review',
    title: 'Pending native submission',
    url: '',
    htmlUrl: '',
    author: 'Pending Author',
    createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z',
    labels: [],
    votes: { id: 'sub_pending01', ...liveVoteFixture, issueNumber: undefined },
    preview: makePendingPreview(),
    ...overrides,
  };
}

function makeLegacyPendingItem(overrides: Partial<PendingSubmission> = {}): PendingSubmission {
  return {
    id: 'issue:41',
    issueNumber: 41,
    title: 'Legacy issue pending',
    url: 'https://github.com/IrulanSB/siralim-atlas/issues/41',
    htmlUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/41',
    author: 'octocat',
    createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z',
    labels: ['submission'],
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
  it('merges live votes over snapshot reactions by issue or id and never lets an error entry wipe snapshot counts', () => {
    const rec = makeSharedRecord({ issueNumber: 41, reactions: snapshotReactionsFixture, submissionId: 'sub_fixture' });
    const snapshot = snapshotVoteForRecord(rec);
    expect(snapshot).toMatchObject({ up: 5, down: 2, total: 8, net: 3, source: 'snapshot' });
    expect(snapshot?.capturedAt).toBe('2026-12-20T12:00:00.000Z');

    const merged = mergeVoteForRecord(rec, liveVoteFixture);
    expect(merged).toMatchObject({ up: 14, down: 2, net: 12, total: 27, source: 'live', stale: false });
    expect(voteBreakdown(merged).map((e) => e.count)).toEqual([14, 2, 3, 1, 2, 0, 4, 1]);
    expect(voteReactionBreakdown(merged).map((e) => e.field)).toEqual(['heart', 'laugh', 'hooray', 'confused', 'rocket', 'eyes']);

    const liveById = { sub_fixture: { ...liveVoteFixture, id: 'sub_fixture', issueNumber: undefined } };
    expect(liveVoteForShared(liveById, rec)?.id).toBe('sub_fixture');
    expect(mergedVoteForShared(rec, liveById)).toMatchObject({ up: 14, down: 2, net: 12, source: 'live' });
    expect(liveVoteForShared({ 'fixture-cleric': { ...liveVoteFixture, issueNumber: undefined, id: 'x' } }, rec)?.id).toBe('x');

    const errorLive: AtlasVoteEntry = { ...liveVoteFixture, up: 0, down: 0, total: 0, net: 0, error: 'rate_limited' };
    const fallback = mergeVoteForRecord(rec, errorLive);
    expect(fallback).toMatchObject({ source: 'snapshot', up: 5, down: 2, net: 3 });
    expect(fallback?.error).toBeUndefined();

    const withoutSnapshot = makeSharedRecord({ issueNumber: 41 });
    const errorOnly = mergeVoteForRecord(withoutSnapshot, errorLive);
    expect(errorOnly).toMatchObject({ source: 'live', up: 0, net: 0, error: 'rate_limited' });
    expect(mergeVoteForRecord(withoutSnapshot, null)).toBeNull();
  });

  it('explains votes in neutral tooltips and maps backend error codes', () => {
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
  });

  it('keeps legacy issue URL parsing helpers for old records', () => {
    const rec = makeSharedRecord({ issueNumber: 77 });
    expect(issueUrlForShared(rec)).toBe('https://github.com/IrulanSB/siralim-atlas/issues/77');
    const withSource = makeSharedRecord({ issueNumber: 77, sourceUrl: 'https://github.com/IrulanSB/siralim-atlas/issues/123#issue-1' });
    expect(issueUrlForShared(withSource)).toBe('https://github.com/IrulanSB/siralim-atlas/issues/123#issue-1');
    const noIssue = makeSharedRecord({ sourceUrl: 'https://example.com/video/1' });
    expect(issueUrlForShared(noIssue)).toBeNull();
    expect(issueUrlForPending(makeLegacyPendingItem())).toBe('https://github.com/IrulanSB/siralim-atlas/issues/41');
    expect(issueUrlForPending(makePendingItem())).toBeNull();
  });

  it('sorts approved and pending records by most upvoted with net/up/total/date tie-breakers (live by id)', () => {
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
      id: 'shared:c', slug: 'c', name: 'C', issueNumber: 3, submissionId: 'sub_c',
      approvedAt: '2026-12-03T00:00:00.000Z',
    });
    const d = makeSharedRecord({
      id: 'shared:d', slug: 'd', name: 'D', issueNumber: 4,
      reactions: { ...snapshotReactionsFixture, up: 4, down: 2, total: 6, net: 2 },
      approvedAt: '2026-12-04T00:00:00.000Z',
    });
    const records = [a, b, c, d];
    expect(sortSharedRecords(records, 'default', {}).map((r) => r.name)).toEqual(['A', 'B', 'C', 'D']);

    // Live vote keyed by submission id (no issueNumber) wins for C.
    const liveVotes = { sub_c: { ...liveVoteFixture, issueNumber: undefined, id: 'sub_c', up: 9, down: 1, total: 12, net: 8 } };
    expect(sortSharedRecords(records, 'most-upvoted', liveVotes).map((r) => r.name)).toEqual(['C', 'B', 'D', 'A']);

    // Legacy issue-keyed live votes still work.
    const legacyLive = { '3': { ...liveVoteFixture, issueNumber: 3, up: 9, down: 1, total: 12, net: 8 } };
    expect(sortSharedRecords(records, 'most-upvoted', legacyLive).map((r) => r.name)).toEqual(['C', 'B', 'D', 'A']);

    const tieDate1 = makeSharedRecord({ id: 'shared:t1', slug: 't1', name: 'T1', reactions: { ...snapshotReactionsFixture, up: 1, down: 0, total: 1, net: 1 }, approvedAt: '2026-12-01T00:00:00.000Z' });
    const tieDate2 = makeSharedRecord({ id: 'shared:t2', slug: 't2', name: 'T2', reactions: { ...snapshotReactionsFixture, up: 1, down: 0, total: 1, net: 1 }, approvedAt: '2026-12-09T00:00:00.000Z' });
    expect(sortSharedRecords([tieDate1, tieDate2], 'most-upvoted', {}).map((r) => r.name)).toEqual(['T2', 'T1']);

    const p1 = makePendingItem({ id: 'sub_p1', submissionId: 'sub_p1', title: 'P1', votes: { ...liveVoteFixture, issueNumber: undefined, id: 'sub_p1', up: 2, down: 1, total: 3, net: 1 } });
    const p2 = makePendingItem({ id: 'sub_p2', submissionId: 'sub_p2', title: 'P2', votes: { ...liveVoteFixture, issueNumber: undefined, id: 'sub_p2', up: 10, down: 1, total: 12, net: 9 } });
    const p3 = makePendingItem({ id: 'sub_p3', submissionId: 'sub_p3', title: 'P3', votes: { ...liveVoteFixture, issueNumber: undefined, id: 'sub_p3', up: 4, down: 1, total: 5, net: 3 } });
    expect(sortPendingItems([p1, p2, p3], 'default').map((p) => p.title)).toEqual(['P1', 'P2', 'P3']);
    expect(sortPendingItems([p1, p2, p3], 'most-upvoted').map((p) => p.title)).toEqual(['P2', 'P3', 'P1']);
  });

  it('derives revision badges/history and resolves native + legacy pending metadata', () => {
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
    expect(pendingKey(pending)).toBe('sub_pending01');
    expect(pendingRef(pending)).toBe('sub_pending01');
    expect(pendingOpenHref(pending)).toBe('#/shared/sub_pending01');
    expect(pendingDisplayTitle(pending)).toBe('Pending Evoker Build');
    expect(pendingCredit(pending)).toBe('Pending Author');
    expect(pendingStatus(pending).label).toBe('In review');
    const spec = pendingSpecDisplay(pending, testIndex);
    expect(spec.name).toBe('Animator');
    expect(spec.iconId).toBe('spec:animator');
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
});

describe('Community vote + evidence + revision components', () => {
  it('renders compact vote badges computed from up − down (never from net field)', () => {
    const up = renderToStaticMarkup(createElement(VoteBadge, { vote: makeVoteView() }));
    expect(up).toContain('vote-badge is-up');
    expect(up).toContain('▲ 12');
    expect(up).toContain('Up 14');

    const inconsistent = renderToStaticMarkup(createElement(VoteBadge, { vote: makeVoteView({ up: 4, down: 1, net: 99 }) }));
    expect(inconsistent).toContain('▲ 3');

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

  it('renders the 8-reaction breakdown and the in-app VotingBar with thumbs + optional reaction chips', () => {
    const breakdown = renderToStaticMarkup(createElement(ReactionBreakdown, { vote: makeVoteView() }));
    for (const label of ['Up', 'Down', 'Heart', 'Laugh', 'Hooray', 'Confused', 'Rocket', 'Eyes']) {
      expect(breakdown).toContain(label);
    }
    expect(breakdown.match(/role="listitem"/g)).toHaveLength(8);

    const html = renderToStaticMarkup(createElement(VotingBar, {
      submissionId: 'sub_pending01',
      vote: makeVoteView({ up: 14, down: 2, net: 999 }),
      apiEnabled: true,
      myVote: 'up',
      myReaction: 'rocket',
      onVote: noop,
      onReaction: noop,
    }));
    expect(html).toContain('Community votes');
    expect(html).toContain('vote-choice is-up is-selected');
    expect(html).toContain('vote-choice is-down');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Net <strong>+12</strong>');
    expect(html).toContain('👍 14 − 👎 2');
    expect(html).toContain('vote-reaction-chip');
    expect((html.match(/vote-reaction-chip/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect(html).toContain('Rocket');
    expect(html).not.toMatch(/GitHub/i);
    expect(html).not.toContain('Vote on GitHub');
    expect(html).not.toContain('Refresh votes');
    expect(html).not.toContain('aria-disabled');

    const offline = renderToStaticMarkup(createElement(VotingBar, {
      submissionId: 'sub_pending01',
      vote: makeVoteView({ source: 'snapshot' }),
      apiEnabled: false,
    }));
    expect(offline).toContain('vote-bar-source is-snapshot');
    expect(offline).toContain('Snapshot');
    expect(offline).toContain('disabled');
    expect(offline).not.toMatch(/GitHub/i);

    const noVotes = renderToStaticMarkup(createElement(VotingBar, { vote: null, apiEnabled: false }));
    expect(noVotes).toContain('Net <strong>0</strong>');
    expect(noVotes).not.toMatch(/GitHub/i);
  });

  it('renders visual Simulated evidence charts with honest labels, coverage, dummy and enemy metrics', () => {
    expect(renderToStaticMarkup(createElement(EvidenceBlock, { evidence: null }))).toBe('');
    const html = renderToStaticMarkup(createElement(EvidenceBlock, { evidence: evidenceFixture }));
    expect(html).toContain('Simulated evidence');
    expect(html).toContain('Simulated');
    expect(html).toContain('Model estimate from the deterministic engine');
    expect(html).not.toContain('official or verified');
    expect(html).toContain('Generated Dec 21, 2026');
    expect(html).toContain('Data 2026.12.19');
    expect(html).toContain('Exact');
    expect(html).toContain('64.3%');
    expect(html).toContain('Approx');
    expect(html).toContain('21.4%');
    expect(html).toContain('Unmodeled');
    expect(html).toContain('14.3%');
    expect(html).toContain('Dummy damage');
    expect(html).toContain('123,456');
    expect(html).toContain('4.3 turns');
    expect(html).toContain('91.5%');
    expect(html).toContain('Survivability');
    expect(html).toContain('77.8%');
    expect(html).toContain('84%');
    expect(html).toContain('12.4%');
    expect(html).toContain('87');
    expect(html).toContain('ev-bar-row');
    expect(html).toContain('ev-score-fill');
    expect(html).toContain('ev-stack-seg is-exact');
    expect(html).toContain('ev-tile');
    expect(html).toContain('Assumptions');
    expect(html).toContain('>14<');

    const standalone = renderToStaticMarkup(createElement(EvidenceCharts, { evidence: evidenceFixture, compact: true }));
    expect(standalone).toContain('ev-charts is-compact');
  });

  it('renders revision badges and compact revision timeline only when revision info exists', () => {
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
    expect(details).toContain('rev-timeline');
    expect(details).toContain('Revision timeline');
    expect(details).toContain('<strong>v2</strong>');
    expect(details).toContain('v1');
    expect(details).toContain('Original cut');
    expect(details).toContain('Balance pass');
    expect(details).toContain('is-current');
    expect(details).toContain('supersedes shared:previous-build');
    expect(details).not.toContain('<details');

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
      onSaveCopy: noop,
    }));
    expect(snapshotHtml).toContain('vote-badge is-up');
    expect(snapshotHtml).toContain('▲ 3');
    expect(snapshotHtml).toContain('Revision 2');
    expect(snapshotHtml).toContain('hl-col-votes');

    const liveHtml = inRouter(createElement(SharedBuildRow, {
      rec,
      tiles: sharedPartyTiles(rec, testIndex),
      position: 0,
      vote: mergeVoteForRecord(rec, liveVoteFixture),
      onSaveCopy: noop,
    }));
    expect(liveHtml).toContain('▲ 12');

    const noVote = makeSharedRecord();
    const emptyHtml = inRouter(createElement(SharedBuildRow, {
      rec: noVote,
      tiles: sharedPartyTiles(noVote, testIndex),
      position: 0,
      onSaveCopy: noop,
    }));
    expect(emptyHtml).toContain('vote-badge is-empty');
  });

  it('PartyLineup renders six slots with sprites, fusions and empty-slot labels', () => {
    const rec = makeSharedRecord();
    const html = renderToStaticMarkup(createElement(PartyLineup, { tiles: sharedPartyTiles(rec, testIndex) }));
    expect(html).toContain('shared-party-lineup');
    expect((html.match(/shared-lineup-slot/g) ?? []).length).toBe(6);
    expect(html).toContain('Aegis Angel');
    expect(html).toContain('Empty slot');
  });
});

describe('In review pending rows + detail body (issue-less, no GitHub actions)', () => {
  it('renders a dense pending row with spec icon, sprites, votes, tags and Open link to /shared/:id', () => {
    const item = makePendingItem();
    const html = inRouter(createElement(PendingRow, {
      item,
      index: testIndex,
      position: 0,
      onDetails: noop,
    }));
    expect(html).toContain('hl-row hl-tr hl-shared-row hl-pending-row');
    expect(html).toContain('data-pending-id="sub_pending01"');
    expect(html).toContain('Pending Evoker Build');
    expect(html).toContain('In review');
    expect(html).toContain('review-badge');
    expect(html).toContain('Animator');
    expect(html).toContain('data-icon-id="spec:animator"');
    expect(html).toContain('Pending Author');
    expect(html).toContain('hl-party');
    expect(html).toContain('Aegis Angel');
    expect(html).toContain('2/6');
    expect(html).toContain('▲ 12');
    expect(html).toContain('vote-badge is-up');
    expect(html).toContain('Story');
    expect(html).toContain('RD 55');
    expect(html).toContain('Beginner-friendly');
    expect(html).toContain('Budget');
    expect(html).toContain('+1');
    expect(html).toContain('href="/shared/sub_pending01"');
    expect(html).toContain('shared-open-link');
    expect(html).not.toContain('Vote on GitHub');
    expect(html).not.toContain('github.com');
    expect(html).not.toContain('Save a copy');
  });

  it('renders parse-error pending rows without sprites and still exposes votes', () => {
    const item = makePendingItem({
      id: 'sub_parsed01',
      submissionId: 'sub_parsed01',
      title: 'Unreadable native submission',
      preview: undefined,
      parseError: 'No submission packet JSON found.',
      votes: { id: 'sub_parsed01', ...liveVoteFixture, issueNumber: undefined, up: 0, down: 0, total: 0, net: 0 },
    });
    const html = inRouter(createElement(PendingRow, {
      item,
      index: testIndex,
      position: 0,
      onDetails: noop,
    }));
    expect(html).toContain('Unreadable native submission');
    expect(html).toContain('Unreadable packet');
    expect(html).toContain('pending-party-empty');
    expect(html).not.toContain('hl-party');
    expect(html).toContain('vote-badge is-zero');
    expect(html).toContain('href="/shared/sub_parsed01"');
    expect(html).not.toContain('Vote on GitHub');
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

  it('PendingDetail renders preview summary/commentary/party without GitHub actions', () => {
    const item = makePendingItem();
    const html = renderToStaticMarkup(createElement(PendingDetail, {
      item,
      index: testIndex,
    }));
    expect(html).toContain('In review');
    expect(html).toContain('Pending Author');
    expect(html).toContain('sub_pending01');
    expect(html).toContain('A short pending summary for tests.');
    expect(html).toContain('Shield up, then burn the boss down.');
    expect(html).toContain('More detail');
    expect(html).toContain('Turn order');
    expect(html).toContain('Shield first.');
    expect(html).toContain('Content notes');
    expect(html).toContain('Flashing effects.');
    expect(html).toContain('Party preview');
    expect(html).toContain('Aegis Angel');
    expect(html).toContain('lib-party-list');
    expect(html).toContain('fused with');
    expect(html).not.toContain('Vote on GitHub');
    expect(html).not.toContain('Open issue');
    expect(html).not.toContain('github.com');
    expect(html).not.toContain('Save a copy');
  });

  it('PendingDetail shows the parse error hint for unreadable packets', () => {
    const item = makePendingItem({
      id: 'sub_badparse1',
      submissionId: 'sub_badparse1',
      preview: undefined,
      parseError: 'Submission packet JSON is malformed or truncated.',
    });
    const html = renderToStaticMarkup(createElement(PendingDetail, { item, index: testIndex }));
    expect(html).toContain('pending-parse-warning');
    expect(html).toContain('Preview unavailable: Submission packet JSON is malformed or truncated.');
    expect(html).not.toContain('GitHub');
  });
});

describe('Submissions receipts panel', () => {
  const receipt = (overrides: Partial<Receipt> = {}): Receipt => ({
    id: 'sub_receipt01',
    title: 'Cleric Angel Wall',
    slugHint: 'cleric-angel-wall',
    createdAt: '2026-12-22T10:00:00.000Z',
    status: 'in-review',
    reviewerNote: 'Please add the artifact tier and relic bearer notes before this can be approved. This is a long reviewer note that should be truncated in snippets.',
    ...overrides,
  });

  it('truncates reviewer notes into compact snippets', () => {
    expect(reviewerNoteSnippet('  short   note  ')).toBe('short note');
    expect(reviewerNoteSnippet('')).toBe('');
    const long = reviewerNoteSnippet('x'.repeat(200), 40);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(long.endsWith('…')).toBe(true);
  });

  it('shows receipts even when the saved build was deleted, with status, id, note, open/copy/remove and no resubmit', () => {
    const r = receipt({ buildId: 'deleted_build', revision: 2, supersedes: 'old-wall' });
    const html = inRouter(createElement(SubmissionsPanel, {
      receipts: [r],
      sharedBuilds: [],
      existingBuildIds: new Set<string>(),
      onRemove: noop,
      onResubmit: noop,
      origin: 'https://atlas.example/app',
    }));
    expect(html).toContain('Cleric Angel Wall');
    expect(html).toContain('In review');
    expect(html).toContain('receipt-chip is-in-review');
    expect(html).toContain('sub_receipt01');
    expect(html).toContain('Revision 2');
    expect(html).toContain('supersedes old-wall');
    expect(html).toContain('Reviewer:');
    expect(html).toContain('Please add the artifact tier');
    expect(html).toContain('Saved build deleted');
    expect(html).toContain('href="/shared/sub_receipt01"');
    expect(html).toContain('Copy link');
    expect(html).toContain('Remove');
    expect(html).not.toContain('Resubmit revision');
    expect(html).not.toContain('Vote on GitHub');
  });

  it('offers Resubmit revision when the build exists and the receipt is approved/needs changes, and shows reviewer notes', () => {
    const approved = receipt({ id: 'sub_ok000001', status: 'approved', slug: 'cleric-angel-wall', buildId: 'build_alive', reviewerNote: 'Nice wall.' });
    const needs = receipt({ id: 'sub_changes1', status: 'needs-changes', buildId: 'build_alive', reviewerNote: 'Add tiers.' });
    const inReview = receipt({ id: 'sub_review01', status: 'in-review', buildId: 'build_alive' });
    const html = inRouter(createElement(SubmissionsPanel, {
      receipts: [approved, needs, inReview],
      sharedBuilds: [],
      existingBuildIds: new Set(['build_alive']),
      onRemove: noop,
      onResubmit: noop,
    }));
    expect(html).toContain('Approved');
    expect(html).toContain('Needs changes');
    expect(html).toContain('View shared');
    expect(html).toContain('href="/shared/cleric-angel-wall"');
    expect(html).toContain('Nice wall.');
    expect(html).toContain('Add tiers.');
    expect((html.match(/receipt-resubmit-btn/g) ?? []).length).toBe(2);
    expect(html).not.toContain('Saved build deleted');
    expect(renderToStaticMarkup(createElement(ReceiptStatusChip, { status: 'declined' }))).toContain('Declined');
  });

  it('renders an empty state when there are no receipts', () => {
    const html = renderToStaticMarkup(createElement(SubmissionsPanel, { receipts: [], sharedBuilds: [] }));
    expect(html).toContain('No submissions yet.');
  });
});

describe('Shared status buckets and bidirectional sorting', () => {
  it('classifies backend statuses truthfully and keeps declined/needs-changes/approved rows out of In review', () => {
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
  });

  it('toggles shared sort columns between ascending and descending including Realm Depth with unknown last', () => {
    expect(nextSharedSort('rd', 'default')).toBe('rd-asc');
    expect(nextSharedSort('rd', 'rd-asc')).toBe('rd-desc');
    expect(nextSharedSort('rd', 'rd-desc')).toBe('rd-asc');
    expect(nextSharedSort('name', 'default')).toBe('name-asc');
    expect(nextSharedSort('name', 'name-asc')).toBe('name-desc');
    expect(nextSharedSort('name', 'name-desc')).toBe('name-asc');
    expect(nextSharedSort('votes', 'default')).toBe('most-upvoted');
    expect(nextSharedSort('votes', 'most-upvoted')).toBe('least-upvoted');
    expect(nextSharedSort('votes', 'least-upvoted')).toBe('most-upvoted');
    expect(nextSharedSort('party', 'default')).toBe('party-desc');
    expect(nextSharedSort('party', 'party-desc')).toBe('party-asc');
    expect(nextSharedSort('date', 'default')).toBe('newest');
    expect(nextSharedSort('date', 'newest')).toBe('oldest');
    expect(sharedSortState('rd-desc')).toEqual({ column: 'rd', dir: 'desc' });
    expect(sharedSortState('default')).toBeNull();

    const a = makeSharedRecord({ id: 'shared:a', slug: 'a', name: 'A', rd: 20, reactions: { ...snapshotReactionsFixture, up: 1, down: 0, total: 1, net: 1 }, approvedAt: '2026-12-01T00:00:00.000Z' });
    const b = makeSharedRecord({ id: 'shared:b', slug: 'b', name: 'B', rd: 430, reactions: { ...snapshotReactionsFixture, up: 5, down: 0, total: 5, net: 5 }, approvedAt: '2026-12-03T00:00:00.000Z' });
    const c = makeSharedRecord({ id: 'shared:c', slug: 'c', name: 'C', rd: null, reactions: { ...snapshotReactionsFixture, up: 2, down: 0, total: 2, net: 2 }, approvedAt: '2026-12-02T00:00:00.000Z' });
    expect(sortSharedRecords([a, b, c], 'rd-asc').map((r) => r.name)).toEqual(['A', 'B', 'C']);
    expect(sortSharedRecords([a, b, c], 'rd-desc').map((r) => r.name)).toEqual(['B', 'A', 'C']);
    expect(sortSharedRecords([a, b, c], 'name-desc').map((r) => r.name)).toEqual(['C', 'B', 'A']);
    expect(sortSharedRecords([a, b, c], 'most-upvoted').map((r) => r.name)).toEqual(['B', 'C', 'A']);
    expect(sortSharedRecords([a, b, c], 'least-upvoted').map((r) => r.name)).toEqual(['A', 'C', 'B']);
    expect(sortSharedRecords([a, b, c], 'newest').map((r) => r.name)).toEqual(['B', 'C', 'A']);
    expect(sortSharedRecords([a, b, c], 'oldest').map((r) => r.name)).toEqual(['A', 'C', 'B']);
    expect(sortSharedRecords([a, b, c], 'default').map((r) => r.name)).toEqual(['A', 'B', 'C']);

    const p1 = makePendingItem({ id: 'p1', submissionId: 'p1', title: 'P1', status: 'in_review', preview: makePendingPreview({ title: 'P1', name: 'P1', testedRd: 90, partyCount: 6 }) });
    const p2 = makePendingItem({ id: 'p2', submissionId: 'p2', title: 'P2', status: 'needs_changes', preview: makePendingPreview({ title: 'P2', name: 'P2', testedRd: 30, partyCount: 2 }) });
    const p3 = makePendingItem({ id: 'p3', submissionId: 'p3', title: 'P3', status: 'declined', preview: makePendingPreview({ title: 'P3', name: 'P3', testedRd: null, rd: null, partyCount: 4 }) });
    expect(sortPendingItems([p1, p2, p3], 'rd-asc', testIndex).map((p) => p.title)).toEqual(['P2', 'P1', 'P3']);
    expect(sortPendingItems([p1, p2, p3], 'rd-desc', testIndex).map((p) => p.title)).toEqual(['P1', 'P2', 'P3']);
    expect(sortPendingItems([p1, p2, p3], 'party-desc', testIndex).map((p) => p.title)).toEqual(['P1', 'P3', 'P2']);
    expect(sortPendingItems([p1, p2, p3], 'party-asc', testIndex).map((p) => p.title)).toEqual(['P2', 'P3', 'P1']);
    expect(sortPendingItems([p1, p2, p3], 'name-desc', testIndex).map((p) => p.title)).toEqual(['P3', 'P2', 'P1']);
  });

  it('sorts saved builds bidirectionally by name, spec, party and updated date', () => {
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
    expect(sortSavedBuilds([b1, b2], 'name-asc', ctx).map((b) => b.name)).toEqual(['Alpha', 'Beta']);
    expect(sortSavedBuilds([b1, b2], 'name-desc', ctx).map((b) => b.name)).toEqual(['Beta', 'Alpha']);
    expect(sortSavedBuilds([b1, b2], 'spec-asc', ctx).map((b) => b.name)).toEqual(['Beta', 'Alpha']);
    expect(sortSavedBuilds([b1, b2], 'spec-desc', ctx).map((b) => b.name)).toEqual(['Alpha', 'Beta']);
    expect(sortSavedBuilds([b1, b2], 'updated', ctx).map((b) => b.name)).toEqual(['Beta', 'Alpha']);
    expect(sortSavedBuilds([b1, b2], 'updated-asc', ctx).map((b) => b.name)).toEqual(['Alpha', 'Beta']);
    expect(sortSavedBuilds([b1, b2], 'party-desc', ctx).map((b) => b.name)).toEqual(['Beta', 'Alpha']);
    expect(sortSavedBuilds([b1, b2], 'party-asc', ctx).map((b) => b.name)).toEqual(['Alpha', 'Beta']);
  });

  it('renders sortable column headers with ↑/↓ indicators, aria-sort and keyboard buttons; plain headers when unsorted', () => {
    const head = PendingTableHead as unknown as (props: { sort?: string; onSort?: () => void }) => ReturnType<typeof PendingTableHead>;
    const asc = renderToStaticMarkup(createElement(head, { sort: 'rd-asc', onSort: noop }));
    expect(asc).toContain('aria-sort="ascending"');
    expect(asc).toContain('↑');
    expect(asc).toContain('Stage · RD');
    expect(asc).toContain('Sort by realm depth: descending');
    const desc = renderToStaticMarkup(createElement(head, { sort: 'rd-desc', onSort: noop }));
    expect(desc).toContain('aria-sort="descending"');
    expect(desc).toContain('↓');
    expect(desc).toContain('Sort by realm depth: ascending');
    const plain = renderToStaticMarkup(createElement(PendingTableHead));
    expect(plain).not.toContain('hl-sort-btn');
    expect(plain).not.toContain('aria-sort');
    expect(plain).toContain('Votes');
    const nameCell = renderToStaticMarkup(createElement(SortTh, { label: 'Name', active: true, dir: 'asc', onSort: noop }));
    expect(nameCell).toContain('aria-sort="ascending"');
    expect(nameCell).toContain('↑');
  });

  it('marks pending row status buckets truthfully for declined and needs-changes rows', () => {
    const declined = makePendingItem({ id: 'sub_dec', submissionId: 'sub_dec', status: 'rejected', preview: makePendingPreview({ title: 'Declined Build' }) });
    const html = inRouter(createElement(PendingRow, { item: declined, index: testIndex, position: 0, onDetails: noop }));
    expect(html).toContain('data-pending-status="declined"');
    expect(html).toContain('review-badge is-declined');
    expect(html).toContain('Declined');
    const changes = makePendingItem({ id: 'sub_chg', submissionId: 'sub_chg', status: 'changes_requested', preview: makePendingPreview({ title: 'Changes Build' }) });
    const changesHtml = inRouter(createElement(PendingRow, { item: changes, index: testIndex, position: 0, onDetails: noop }));
    expect(changesHtml).toContain('data-pending-status="needs_changes"');
    expect(changesHtml).toContain('review-badge is-needs_changes');
    expect(changesHtml).toContain('Needs changes');
  });
});
