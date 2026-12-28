import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import {
  MORE_DETAIL_FIELDS, REQUIRED_DESCRIBE_FIELDS, SUBMIT_STEPS, SubmitPage, describeSubmitError, emptyMetaState,
  initialSubmitMeta, prefillMetaFromTarget, submitCheckRows, submitGate,
} from './SubmitPage';
import { TurnstileBox } from '../home/TurnstileBox';
import type { RevisionTarget, SharedBuildLike, SubmissionValidation } from '../../lib/submissions';
import { makeTestBuild } from '../playbook/playbookTestFixtures';

const noop = () => {};

const sharedTarget: SharedBuildLike = {
  id: 'shared:cleric-wall',
  slug: 'cleric-wall',
  name: 'Cleric Wall',
  submissionId: 'sub_old01',
  credit: 'Old Author',
  author: 'Old Author',
  stage: 'post-story',
  description: 'Published summary text.',
  setup: 'Published strategy text.',
  turnOrder: 'Published turn order.',
  macros: 'Published macros.',
  statPriorities: 'Published priorities.',
  tags: ['tanky'],
  rd: 90,
  publishedRevision: 2,
  approvedAt: '2026-12-10T00:00:00.000Z',
  build: makeTestBuild({ name: 'Cleric Wall' }),
};

const target: RevisionTarget = {
  ref: 'cleric-wall',
  slug: 'cleric-wall',
  sharedBuild: sharedTarget,
  receipt: null,
  nextRevision: 3,
  publishedRevision: 2,
  title: 'Cleric Wall',
};

describe('Submit flow steps and fields', () => {
  it('keeps the three steps Describe / Preview / Submit', () => {
    expect(SUBMIT_STEPS.map((step) => step.label)).toEqual(['Describe', 'Preview', 'Submit']);
    expect(SUBMIT_STEPS.map((step) => step.id)).toEqual(['describe', 'preview', 'submit']);
  });

  it('collects five required Describe fields and collapsed More detail (optional) fields', () => {
    expect(REQUIRED_DESCRIBE_FIELDS.map((f) => f.label)).toEqual(['Title', 'Credit', 'Era', 'Short summary', 'Strategy & game plan']);
    expect(REQUIRED_DESCRIBE_FIELDS).toHaveLength(5);
    expect(MORE_DETAIL_FIELDS.map((f) => f.key)).toEqual(['turnOrder', 'macros', 'statPriorities', 'realmDepth', 'tags']);
  });

  it('builds an empty draft without a build and prefills blank revision drafts from the published target', () => {
    const base = emptyMetaState();
    expect('build' in base).toBe(false);
    expect(base.title).toBe('');
    expect(base.tags).toEqual([]);

    const prefilled = prefillMetaFromTarget({ ...base, title: '' }, target);
    expect(prefilled.title).toBe('Cleric Wall');
    expect(prefilled.credit).toBe('Old Author');
    expect(prefilled.stage).toBe('post-story');
    expect(prefilled.summary).toBe('Published summary text.');
    expect(prefilled.strategy).toBe('Published strategy text.');
    expect(prefilled.turnOrder).toBe('Published turn order.');
    expect(prefilled.macros).toBe('Published macros.');
    expect(prefilled.statPriorities).toBe('Published priorities.');
    expect(prefilled.rd).toBe('90');
    expect(prefilled.tags).toEqual(['tanky']);

    // Existing draft values are preserved when prefilling a revision target.
    const existing = prefillMetaFromTarget({ ...base, title: 'My New Title', credit: 'Me', summary: 'My summary' }, target);
    expect(existing.title).toBe('My New Title');
    expect(existing.credit).toBe('Me');
    expect(existing.summary).toBe('My summary');
    expect(existing.strategy).toBe('Published strategy text.');
  });

  it('detects an approved receipt for this build and pre-fills a new revision draft (per-build drafts isolated)', () => {
    const build = makeTestBuild({ id: 'build_rev_1', name: 'Cleric Wall' });
    const receipts = [{ id: 'sub_old01', title: 'Cleric Wall', slugHint: 'cleric-wall', createdAt: '2026-12-10T00:00:00.000Z', buildId: 'build_rev_1', status: 'approved' as const }];
    const meta = initialSubmitMeta(build, receipts, [sharedTarget]);
    expect(meta.title).toBe('Cleric Wall');
    expect(meta.credit).toBe('Old Author');
    expect(meta.stage).toBe('post-story');

    // A different build without receipts/draft starts with its own build name and no published content.
    const other = makeTestBuild({ id: 'build_other_2', name: 'Other Build' });
    const otherMeta = initialSubmitMeta(other, receipts, [sharedTarget]);
    expect(otherMeta.title).toBe('Other Build');
    expect(otherMeta.credit).toBe('');
    expect(otherMeta.stage).toBe('');
  });

  it('maps backend submit errors to clear, actionable messages', () => {
    expect(describeSubmitError({ error: 'disabled', disabled: true })).toContain('offline');
    expect(describeSubmitError({ error: 'network_error' })).toContain('Network unavailable');
    expect(describeSubmitError({ error: 'Rate limited', reasonCode: 'rate_limited' })).toContain('Too many requests');
    expect(describeSubmitError({ error: 'x', reasonCode: 'turnstile_required' })).toContain('Verification is required');
    expect(describeSubmitError({ error: 'x', reasonCode: 'turnstile_failed' })).toContain('Verification failed');
    expect(describeSubmitError({ error: 'x', reasonCode: 'duplicate' })).toContain('identical submission');
    expect(describeSubmitError({ error: 'Title is too short', reasonCode: 'validation_failed' })).toContain('Some fields need attention');
    expect(describeSubmitError({ error: 'Build has rule errors', reasonCode: 'rule_violation' })).toContain('rule check');
    expect(describeSubmitError({ error: 'Build has rule blockers', reasonCode: 'validation_failed' })).toContain('rule check');
    expect(describeSubmitError({ error: 'something odd', reasonCode: '' })).toContain('Could not submit');
    expect(describeSubmitError({ error: 'http_500' })).toBe('Could not submit — retry in a moment.');
    expect(describeSubmitError({ error: 'invalid_session', reasonCode: 'invalid_session', status: 401 })).toContain('session expired');
    expect(describeSubmitError({ error: 'open_revision_exists', reasonCode: 'open_revision_exists' })).toContain('already awaiting review');
  });

  it('allows submitting with advisory build blockers and warnings while still gating required form fields', () => {
    const build = makeTestBuild();
    const base: SubmissionValidation = {
      ok: true, submittable: true, fieldErrors: {}, blockers: [], buildIssues: [], errorCount: 0, warningCount: 1, infoCount: 0, creatures: 6, canonicalBuild: build,
    };
    expect(submitGate(base)).toEqual({ canSubmit: true, requiredBlockers: [], advisoryBlockers: [] });

    // Hard build blocker (illegal artifact) + duplicate + warnings: still submittable; findings stay visible.
    const advisory: SubmissionValidation = {
      ...base,
      ok: false,
      errorCount: 2,
      warningCount: 1,
      blockers: [
        { field: 'build', message: 'Artifact tier 0 is out of range.', advisory: true },
        { field: 'build', message: 'Exact duplicate of an approved Shared build (cleric-wall).', id: 'duplicate-approved', advisory: true },
      ],
    };
    const advisoryGate = submitGate(advisory);
    expect(advisoryGate.canSubmit).toBe(true);
    expect(advisoryGate.requiredBlockers).toEqual([]);
    expect(advisoryGate.advisoryBlockers).toHaveLength(2);

    // Required Describe field / content-policy blockers still gate submission.
    const required: SubmissionValidation = {
      ...base,
      ok: false,
      submittable: false,
      fieldErrors: { title: 'Title is required.' },
      blockers: [
        { field: 'build', message: 'Artifact tier 0 is out of range.', advisory: true },
        { field: 'title', message: 'Title is required.' },
      ],
    };
    const requiredGate = submitGate(required);
    expect(requiredGate.canSubmit).toBe(false);
    expect(requiredGate.requiredBlockers.map((b) => b.field)).toEqual(['title']);
    expect(requiredGate.advisoryBlockers).toHaveLength(1);

    // Missing canonical build or a stale submittable flag without build stays blocked.
    expect(submitGate({ ...base, canonicalBuild: null }).canSubmit).toBe(false);
    expect(submitGate({ ...required, blockers: [{ field: 'title', message: 'Title is required.' }] }).canSubmit).toBe(false);
  });

  it('computes compact checks for roster, spec, legal, duplicate and evidence', () => {
    const build = makeTestBuild();
    const baseValidation: SubmissionValidation = {
      ok: true, submittable: true, fieldErrors: {}, blockers: [], buildIssues: [], errorCount: 0, warningCount: 1, infoCount: 0, creatures: 1, canonicalBuild: build,
    };
    const evidence = { kind: 'simulated' as const, generatedAt: '', dataVersion: '', coverage: { exact: 1, approx: 0, unmodeled: 0, exactPct: 100, approxPct: 0, modeledPct: 100, unmodeledPct: 0 }, dummy: { expectedDamage: 1, ttkTurns: 1, speed: 1, consistencyPct: 100 }, enemy: { survivabilityPct: 100, control: 0, reliabilityPct: 100, ttkTurns: 1 }, score: 80, assumptionsCount: 1 };
    const rows = submitCheckRows({ validation: baseValidation, build, specName: null, evidence });
    expect(rows.map((r) => r.id)).toEqual(['roster', 'spec', 'legal', 'duplicate', 'evidence']);
    expect(rows.find((r) => r.id === 'roster')?.state).toBe('warn');
    expect(rows.find((r) => r.id === 'roster')?.detail).toContain('1/6 creatures');
    expect(rows.find((r) => r.id === 'spec')?.detail).toBe('Any specialization');
    expect(rows.find((r) => r.id === 'legal')?.state).toBe('ok');
    expect(rows.find((r) => r.id === 'legal')?.detail).toContain('0 errors');
    expect(rows.find((r) => r.id === 'duplicate')?.state).toBe('ok');
    expect(rows.find((r) => r.id === 'evidence')?.state).toBe('ok');

    const blocked = submitCheckRows({
      validation: { ...baseValidation, ok: false, errorCount: 2, blockers: [{ field: 'build', message: 'dup', id: 'duplicate-approved', advisory: true }] },
      build, specName: 'Evoker', evidence: null,
    });
    expect(blocked.find((r) => r.id === 'legal')?.state).toBe('bad');
    expect(blocked.find((r) => r.id === 'duplicate')?.state).toBe('bad');
    expect(blocked.find((r) => r.id === 'duplicate')?.detail).toContain('reviewer decides');
    expect(blocked.find((r) => r.id === 'evidence')?.state).toBe('warn');
    expect(blocked.find((r) => r.id === 'spec')?.detail).toBe('Evoker');
  });
});

describe('SubmitPage contract', () => {
  const src = fs.readFileSync(new URL('./SubmitPage.tsx', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('./submit.css', import.meta.url), 'utf8');

  it('removes the legacy standalone flow and all GitHub issue handoff copy', () => {
    expect(src).not.toMatch(/GitHub/i);
    expect(src).not.toContain('githubIssueUrl');
    expect(src).not.toContain('Copy packet');
    expect(src).not.toContain('Review issues');
    expect(src).not.toContain('sourceMode');
    expect(src).not.toContain('resolveSubmissionSource');
    expect(src).not.toContain('Choose build');
    expect(src).not.toContain('SUBMIT_STEPS_BUILD');
    expect(src).not.toContain('Paste share code');
    expect(src).not.toContain('slotNotes.map');
    expect(src).not.toContain('More commentary (optional)');
    expect(src).not.toMatch(/onboarding/i);
    expect(src).not.toContain('atlasGuide');
  });

  it('implements Describe (5 required + More detail), Preview (public card + evidence + checks) and direct backend Submit', () => {
    expect(src).toContain('Describe the build');
    expect(src).toContain('More detail (optional)');
    expect(src).toContain('Title <span className="submit-req">required</span>');
    expect(src).toContain('Credit <span className="submit-req">required</span>');
    expect(src).toContain('Era <span className="submit-req">required</span>');
    expect(src).toContain('Short summary <span className="submit-req">required</span>');
    expect(src).toContain('Strategy &amp; game plan <span className="submit-req">required</span>');
    expect(src).toContain('Live preview');
    expect(src).toContain('Public card');
    expect(src).toContain('Simulated evidence');
    expect(src).toContain('<EvidenceCharts');
    expect(src).toContain('submit-zero-blocker-cta');
    expect(src).toContain('Continue to Submit');
    expect(src).toContain('Roster');
    expect(src).toContain('Duplicate');
    expect(src).toContain('submitAtlasSubmissionAuthed');
    expect(src).toContain('Submit revision v');
    expect(src).toContain('Supersedes');
    expect(src).toContain('detectBuildRevisionTarget');
    expect(src).toContain('diffSubmissionAgainstShared');
    expect(src).toContain('loadDraftMetaForBuild');
    expect(src).toContain('saveDraftMetaForBuild');
    expect(src).toContain('receiptFromAtlasSubmission');
    expect(src).toContain('addReceipt');
    expect(src).toContain('TurnstileBox');
    expect(src).toContain('Submissions are offline');
    expect(src).toContain('In review');
    expect(src).toContain('Copy link');
    expect(src).toContain('Open submission');
  });

  it('removes duplicate build-route actions and stale required-field blocker copy', () => {
    expect(src).not.toContain('Five required fields');
    expect(src).not.toContain('Edit in workbench');
    expect(src).not.toContain('blockers — review');
    expect(src).toContain('Review blockers');
  });

  it('keeps Submit enabled for advisory blockers/warnings and explains the reviewer decides', () => {
    expect(src).toContain('Blockers and warnings are shown to the reviewer; they do not block submission.');
    expect(src).toContain('they do not block submission');
    expect(src).toContain('disabled={!submittable || submitting || !apiBase || revisionBlocked}');
    expect(src).not.toContain('disabled={!ready || submitting || !apiBase || !!duplicateBlocker}');
    expect(src).not.toContain('to clear before submitting');
    expect(src).not.toContain('Fix {buildSum.error} legality error');
    expect(src).toContain('shown to the reviewer; you can still submit.');
  });

  it('wires auth-aware owned submission + revision edit mode (no new receipt for revisions)', () => {
    expect(src).toContain('useAuthSession');
    expect(src).toContain('submitAtlasSubmissionAuthed');
    expect(src).toContain('createSubmissionRevision');
    expect(src).toContain('getOwnSubmission');
    expect(src).toContain('buildRevisionPayload');
    expect(src).toContain('describeRevisionOpenState');
    expect(src).toContain('pickRevisionBase');
    expect(src).toContain("searchParams.get('revision')");
    expect(src).toContain('changes are a revision until approved');
    expect(src).toContain('Open in Workbench');
    expect(src).toContain('My submissions');
    expect(src).toContain('Guest submission');
    expect(src).toContain('Signed in as');
    expect(src).toContain('Revision submitted');
    expect(src).toContain('revisionBlocked');
    expect(src).toContain('stay unchanged until a reviewer approves it');
    // Revision mode must not write a new local receipt (owned edits stay linked to the submission).
    const revisionBranch = src.slice(src.indexOf('if (isRevisionMode) {'), src.indexOf('const request = buildAtlasSubmissionRequest'));
    expect(revisionBranch).not.toContain('addReceipt');
    expect(revisionBranch).not.toContain('clearDraftMetaForBuild');
  });

  it('syncs Strategy with build.notes and pulls/edits inline notes through the build store', () => {
    const build = makeTestBuild({ id: 'build_notes_sync', name: 'Notes Sync', notes: 'Strategy written in the Sheet.' });
    const meta = initialSubmitMeta(build, [], []);
    expect(meta.strategy).toBe('Strategy written in the Sheet.');

    const src = fs.readFileSync(new URL('./SubmitPage.tsx', import.meta.url), 'utf8');
    expect(src).toContain('collectBuildNoteFields');
    expect(src).toContain('setItemNote');
    expect(src).toContain('useBuildActions');
    expect(src).toContain('Notes from the build');
    expect(src).toContain('updateStrategy');
    expect(src).toContain('updateItemNote');
    expect(src).toContain('<NoteField');
    expect(src).not.toContain('applySlotNotesOverlay');
    expect(src).not.toContain('slotNotes.map');
  });

  it('exports the page component and keeps Turnstile optional when no site key is configured', () => {
    expect(typeof SubmitPage).toBe('function');
    const html = renderToStaticMarkup(createElement(TurnstileBox, { siteKey: null, onToken: noop }));
    expect(html).toBe('');
  });

  it('keeps the 11px text floor and no infinite animations in submit.css', () => {
    const small = [...css.matchAll(/font-size:\s*([0-9.]+)px/g)].map((m) => Number(m[1])).filter((n) => n < 11);
    expect(small).toEqual([]);
    expect(css).not.toMatch(/infinite/);
  });
});
