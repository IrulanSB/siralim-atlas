import { describe, expect, it, vi } from 'vitest';
import { fetchAtlasPending, fetchAtlasSubmissionFeed, fetchLiveSharedBuilds, mergeSharedBuilds, sharedRecordFromSubmission, type AtlasSubmissionDetail } from './iruApi';
import type { SharedBuildRecord } from './types';

function approvedDetail(overrides: Partial<AtlasSubmissionDetail> = {}): AtlasSubmissionDetail {
  return {
    id: 'sub_abc123',
    status: 'approved',
    slug: 'cleric-angel-wall',
    meta: {
      title: 'Cleric Angel Wall',
      credit: 'Test Player',
      era: 'story',
      summary: 'A sturdy Life party.',
      strategy: 'Open with shield buffs and hold the line.',
      tags: ['tanky'],
      realmDepth: 60,
      turnOrder: 'Tank first',
    },
    build: {
      id: 'build_live_1',
      name: 'Cleric Angel Wall',
      createdAt: '2026-12-20T12:00:00.000Z',
      updatedAt: '2026-12-20T12:00:00.000Z',
      dataVersion: '2026-12-19',
      notes: '',
      specializationId: 'spec:cleric',
      party: [
        {
          id: 'slot_1',
          creatureId: 'creature_life',
          fusionId: 'creature_life_2',
          notes: 'Front line',
        } as never,
      ],
      perkRanks: {},
      anointments: [],
      ascensionAllSpecs: false,
      relics: [],
      cardTargets: {},
      guildTargets: {},
    },
    votes: {
      id: 'sub_abc123',
      up: 2,
      down: 1,
      heart: 1,
      laugh: 0,
      hooray: 0,
      confused: 0,
      rocket: 0,
      eyes: 0,
      total: 4,
      net: 1,
      capturedAt: '2026-12-23T10:00:00.000Z',
      stale: false,
    },
    reviewer: 'Owner',
    reviewerNote: 'Nice wall',
    reviewedAt: '2026-12-22T09:00:00.000Z',
    approvedAt: '2026-12-22T09:00:00.000Z',
    createdAt: '2026-12-21T09:00:00.000Z',
    updatedAt: '2026-12-22T09:00:00.000Z',
    revision: 1,
    publishedRevision: 1,
    ...overrides,
  };
}

function seedRecord(overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  return {
    id: 'shared:seed-build',
    slug: 'seed-build',
    submissionId: 'sub_seed',
    name: 'Seed Build',
    buildName: 'Any spec — Seed Build',
    specId: null,
    specName: null,
    anySpec: true,
    stage: 'story',
    stageLabel: 'Story',
    rd: null,
    experimental: false,
    tags: [],
    author: 'Seed',
    credit: 'Seed',
    description: '',
    reviewer: 'Owner',
    reviewedAt: '2026-12-01T00:00:00.000Z',
    approvedAt: '2026-12-01T00:00:00.000Z',
    publishedRevision: 1,
    provenanceNote: 'seed',
    build: approvedDetail().build!,
    extras: { fusionCount: 0, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, creatureCount: 0, missing: [] },
    ...overrides,
  };
}

describe('live Shared builds helpers', () => {
  it('maps an approved backend submission to a safe SharedBuildRecord', () => {
    const record = sharedRecordFromSubmission(approvedDetail(), {
      index: { specById: new Map([['spec:cleric', { id: 'spec:cleric', name: 'Cleric' } as never]]) },
    });
    expect(record).not.toBeNull();
    expect(record).toMatchObject({
      id: 'shared:cleric-angel-wall',
      slug: 'cleric-angel-wall',
      submissionId: 'sub_abc123',
      name: 'Cleric Angel Wall',
      buildName: 'Cleric — Cleric Angel Wall',
      specId: 'spec:cleric',
      specName: 'Cleric',
      anySpec: false,
      stage: 'story',
      rd: 60,
      author: 'Test Player',
      description: 'A sturdy Life party.',
      setup: 'Open with shield buffs and hold the line.',
      turnOrder: 'Tank first',
      reviewer: 'Owner',
      reviewerNote: 'Nice wall',
      approvedAt: '2026-12-22T09:00:00.000Z',
      publishedRevision: 1,
      tags: ['tanky'],
      reactions: { up: 2, down: 1, heart: 1, total: 4, net: 1, capturedAt: '2026-12-23T10:00:00.000Z' },
      extras: { creatureCount: 1, fusionCount: 1, anointmentCount: 0, relicCount: 0, netherTraitCount: 0, artifactTraitCount: 0, missing: [] },
    });
    // Minimal submitted party slots are sanitized to the full Build shape.
    expect(record!.build.party[0].artifact.statSlots).toHaveLength(3);
    expect(record!.build.party[0].gems).toHaveLength(3);
    expect(record!.build.party[0].nether.traitIds).toHaveLength(3);
    expect(sharedRecordFromSubmission(approvedDetail({ build: null }))).toBeNull();
  });

  it('merges live records ahead of seeds, dedupes by submissionId/slug/id and keeps newest live first', () => {
    const older = sharedRecordFromSubmission(approvedDetail({ id: 'sub_old', slug: 'same-slug', approvedAt: '2026-12-20T00:00:00.000Z' }))!;
    const newer = sharedRecordFromSubmission(approvedDetail({ id: 'sub_new', slug: 'same-slug', approvedAt: '2026-12-23T00:00:00.000Z' }))!;
    const liveOther = sharedRecordFromSubmission(approvedDetail({ id: 'sub_other', slug: 'other-build', approvedAt: '2026-12-21T00:00:00.000Z' }))!;
    const seedSameSubmission = seedRecord({ id: 'shared:old-seed', slug: 'seed-slug', submissionId: 'sub_other' });
    const seedOnly = seedRecord();
    const merged = mergeSharedBuilds([seedOnly, seedSameSubmission], [older, liveOther, newer]);
    // Same slug in live keeps the newest (newer) and drops older; live sub_other replaces seeded sub_other.
    expect(merged.map((r) => r.id)).toEqual([
      'shared:same-slug',
      'shared:other-build',
      'shared:seed-build',
    ]);
    expect(merged[0].approvedAt).toBe('2026-12-23T00:00:00.000Z');
    expect(merged[1].submissionId).toBe('sub_other');
    // Offline/empty live list falls back to seeds unchanged in order.
    expect(mergeSharedBuilds([seedOnly, seedSameSubmission], []).map((r) => r.id)).toEqual([
      'shared:seed-build',
      'shared:old-seed',
    ]);
  });

  it('fetches live approved builds and truthful public status feeds', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(url);
      if (url.includes('status=approved')) {
        return new Response(JSON.stringify({
          ok: true,
          status: 'approved',
          submissions: [
            { ...approvedDetail(), status: 'approved' },
            { ...approvedDetail({ id: 'sub_pending', slug: null, status: 'pending' }) },
          ],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('status=declined')) {
        const declined = approvedDetail({ id: 'sub_declined', slug: null, status: 'declined', reviewerNote: 'Not legal', build: null });
        return new Response(JSON.stringify({
          ok: true,
          status: 'declined',
          submissions: [{
            ...declined,
            preview: { title: 'Cleric Angel Wall', stage: 'story', party: [{ creatureId: 'creature_life', fusionId: null }] },
          }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ ok: false, error: 'invalid_status' }), { status: 400 });
    }) as unknown as typeof fetch;

    const live = await fetchLiveSharedBuilds({ apiBaseUrl: 'https://api.example', fetchImpl });
    expect(live).toHaveLength(1);
    expect(live![0].submissionId).toBe('sub_abc123');
    expect(calls[0]).toBe('https://api.example/v1/atlas/submissions?status=approved');

    const declined = await fetchAtlasSubmissionFeed('declined', { apiBaseUrl: 'https://api.example', fetchImpl });
    expect(calls[1]).toBe('https://api.example/v1/atlas/submissions?status=declined');
    expect(declined).toHaveLength(1);
    expect(declined![0]).toMatchObject({ id: 'sub_declined', status: 'declined', reviewerNote: 'Not legal' });
    expect(declined![0]).not.toHaveProperty('build');
    expect(declined![0].preview?.party?.length).toBeGreaterThan(0);
  });

  it('merges native declined/needs_changes feeds into fetchAtlasPending without mislabeling statuses', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/v1/atlas/pending')) {
        return new Response(JSON.stringify({
          ok: true,
          capturedAt: '2026-12-23T10:00:00.000Z',
          generatedAt: '2026-12-23T10:00:00.000Z',
          stale: false,
          cached: false,
          repo: 'IrulanSB/siralim-atlas',
          pending: [{
            id: 'sub_in_review', status: 'in_review', title: 'In review build', credit: 'A',
            meta: { title: 'In review build', credit: 'A', era: 'story', summary: 'S', strategy: 'G' },
            votes: { up: 1, down: 0, net: 1, reactions: { heart: 0 } },
            createdAt: '2026-12-23T09:00:00.000Z',
          }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('status=declined')) {
        return new Response(JSON.stringify({
          ok: true,
          status: 'declined',
          submissions: [{
            id: 'sub_declined', status: 'declined', title: 'Declined build', credit: 'B', reviewerNote: 'Nope',
            meta: { title: 'Declined build', credit: 'B', era: 'story', summary: 'S', strategy: 'G' },
            preview: { title: 'Declined build', party: [] },
            votes: { up: 0, down: 0, net: 0, reactions: {} },
            createdAt: '2026-12-23T08:00:00.000Z',
          }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('status=needs_changes')) {
        return new Response(JSON.stringify({
          ok: true,
          status: 'needs_changes',
          submissions: [{
            id: 'sub_changes', status: 'needs_changes', title: 'Needs changes build', credit: 'C', reviewerNote: 'Add relic',
            meta: { title: 'Needs changes build', credit: 'C', era: 'story', summary: 'S', strategy: 'G' },
            preview: { title: 'Needs changes build', party: [] },
            votes: { up: 0, down: 0, net: 0, reactions: {} },
            createdAt: '2026-12-23T07:00:00.000Z',
          }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    }) as unknown as typeof fetch;

    const result = await fetchAtlasPending({
      apiBaseUrl: 'https://api.example',
      fetchImpl,
      storage: null,
    });
    expect(calls.sort()).toEqual([
      'https://api.example/v1/atlas/pending',
      'https://api.example/v1/atlas/submissions?status=declined',
      'https://api.example/v1/atlas/submissions?status=needs_changes',
    ]);
    const byId = new Map(result!.pending.map((item) => [item.id, item]));
    expect(byId.get('sub_in_review')?.status).toBe('in_review');
    expect(byId.get('sub_declined')?.status).toBe('declined');
    expect(byId.get('sub_declined')?.reviewerNote).toBe('Nope');
    expect(byId.get('sub_changes')?.status).toBe('needs_changes');
    expect(byId.get('sub_changes')?.reviewerNote).toBe('Add relic');
  });
});
