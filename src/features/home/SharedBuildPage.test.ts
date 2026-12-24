import { describe, expect, it } from 'vitest';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { findApprovedSharedRecord, findLocalReceiptForRoute } from './SharedBuildPage';
import type { SharedBuildRecord } from '../../lib/types';
import type { SubmissionReceipt } from '../../lib/submissions';
import { makeTestBuild, makeTestSharedRecord } from '../playbook/playbookTestFixtures';

function makeRecord(overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  const build = makeTestBuild({ name: 'Shared Page Build' });
  return makeTestSharedRecord(build, {
    id: 'shared:cleric-wall',
    slug: 'cleric-wall',
    name: 'Cleric Wall',
    submissionId: 'sub_approved01',
    author: 'Fixture Author',
    credit: 'Fixture Author',
    reviewer: 'Fixture Reviewer',
    stage: 'post-story',
    stageLabel: 'Post-story · RD 65+',
    rd: 90,
    tags: ['tanky'],
    ...overrides,
  });
}

describe('SharedBuildPage resolvers', () => {
  const record = makeRecord();

  it('finds approved records by slug, shared ref, list id, submission id or build id', () => {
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

  it('finds local receipts by submission id, slug or slug hint and prefers the approved submission id', () => {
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
});

describe('SharedBuildPage contract', () => {
  const src = fs.readFileSync(new URL('./SharedBuildPage.tsx', import.meta.url), 'utf8');

  it('exports the named SharedBuildPage component expected by the /shared/:slug route', () => {
    expect(src).toContain('export function SharedBuildPage()');
    expect(src).toContain('useParams<{ slug?: string }>');
    expect(src).toContain('findApprovedSharedRecord');
    expect(src).toContain('findLocalReceiptForRoute');
    expect(src).toContain('readAtlasPendingCache');
    expect(src).toContain('fetchLiveSharedBuilds');
    expect(src).toContain('mergeSharedBuilds');
    expect(src).toContain('setLiveShared');
    expect(src).toContain('fetchAtlasSubmission');
    expect(src).toContain('fetchAtlasVotesByIds');
    expect(src).toContain('castAtlasVote');
    expect(src).toContain('loadAtlasBallot');
    expect(src).toContain('saveAtlasBallot');
    expect(src).toContain('computeSimulatedEvidence');
  });

  it('shows status/revision badges, party lineup, vote bar, charts, Save a copy -> Open in editor, timeline and collapsed details', () => {
    expect(src).toContain('shared-status-chip');
    expect(src).toContain('RevisionBadge');
    expect(src).toContain('RevisionTimeline');
    expect(src).toContain('<PartyLineup');
    expect(src).toContain('<VotingBar');
    expect(src).toContain('<EvidenceCharts');
    expect(src).toContain('Save a copy');
    expect(src).toContain('Open in editor');
    expect(src).toContain('importBuild');
    expect(src).toContain('sharedBuildEntry');
    expect(src).toContain('<details className="shared-details');
    expect(src).toContain('Details &amp; sources');
    expect(src).toContain('Offline snapshot');
    expect(src).toContain('Retry');
    expect(src).toContain('Snapshot');
    expect(src).toContain('copyLink');
    expect(src).toContain('sharedPageUrl');
  });

  it('has no GitHub vote/issue actions and no fake verified claims', () => {
    expect(src).not.toMatch(/Vote on GitHub/i);
    expect(src).not.toMatch(/Refresh votes/i);
    expect(src).not.toMatch(/Open GitHub/i);
    expect(src).not.toContain('github.com');
    expect(src).not.toContain('issueUrlForShared');
    expect(src).not.toContain('constructIssueUrl');
    expect(src).not.toMatch(/official or verified/i);
    expect(src).not.toMatch(/onboarding/i);
  });

  it('supports offline snapshot retry without leaving stale request state', () => {
    expect(src).toContain('const retry = () =>');
    expect(src).toContain('setDetailState(\'idle\')');
    expect(src).toContain('setRetryNonce((n) => n + 1)');
    expect(src).toContain('setDetailOffline');
    expect(src).toContain('const detailReqRef = useRef(0)');
    expect(src).toContain('setVoteError(null)');
  });
});
