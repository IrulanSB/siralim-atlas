import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  MORE_DETAIL_FIELDS, REQUIRED_DESCRIBE_FIELDS, SUBMIT_STEPS, describeSubmitError, emptyMetaState,
  initialSubmitMeta, prefillMetaFromTarget, submitCheckRows, submitGate,
} from './SubmitPage';
import { TurnstileBox, createTurnstileController, type TurnstileApi } from '../home/TurnstileBox';
import type { RevisionTarget, SharedBuildLike, SubmissionValidation } from '../../lib/submissions';
import { makeTestBuild } from '../playbook/playbookTestFixtures';

const noop = () => {};

const sharedTarget: SharedBuildLike = {
  id: 'shared:cleric-wall', slug: 'cleric-wall', name: 'Cleric Wall', submissionId: 'sub_old01',
  credit: 'Old Author', author: 'Old Author', stage: 'post-story', description: 'Published summary text.',
  setup: 'Published strategy text.', turnOrder: 'Published turn order.', macros: 'Published macros.',
  statPriorities: 'Published priorities.', tags: ['tanky'], rd: 90, publishedRevision: 2,
  approvedAt: '2026-12-10T00:00:00.000Z', build: makeTestBuild({ name: 'Cleric Wall' }),
};

const target: RevisionTarget = {
  ref: 'cleric-wall', slug: 'cleric-wall', sharedBuild: sharedTarget, receipt: null,
  nextRevision: 3, publishedRevision: 2, title: 'Cleric Wall',
};

describe('submit flow model', () => {
  it('defines the three steps/fields, builds empty drafts and prefills revision targets without clobbering edits', () => {
    expect(SUBMIT_STEPS.map((step) => step.label)).toEqual(['Describe', 'Preview', 'Submit']);
    expect(SUBMIT_STEPS.map((step) => step.id)).toEqual(['describe', 'preview', 'submit']);
    expect(REQUIRED_DESCRIBE_FIELDS.map((f) => f.label)).toEqual(['Title', 'Credit', 'Era', 'Short summary', 'Strategy & game plan']);
    expect(REQUIRED_DESCRIBE_FIELDS).toHaveLength(5);
    expect(MORE_DETAIL_FIELDS.map((f) => f.key)).toEqual(['turnOrder', 'macros', 'statPriorities', 'realmDepth', 'tags']);

    const base = emptyMetaState();
    expect('build' in base).toBe(false);
    expect(base.title).toBe('');
    expect(base.tags).toEqual([]);
    const prefilled = prefillMetaFromTarget({ ...base, title: '' }, target);
    expect(prefilled).toMatchObject({
      title: 'Cleric Wall', credit: 'Old Author', stage: 'post-story', summary: 'Published summary text.',
      strategy: 'Published strategy text.', turnOrder: 'Published turn order.', macros: 'Published macros.',
      statPriorities: 'Published priorities.', rd: '90', tags: ['tanky'],
    });
    const existing = prefillMetaFromTarget({ ...base, title: 'My New Title', credit: 'Me', summary: 'My summary' }, target);
    expect(existing).toMatchObject({
      title: 'My New Title', credit: 'Me', summary: 'My summary', strategy: 'Published strategy text.',
    });
  });

  it('detects approved receipts for a build, isolates per-build drafts and syncs narrative notes', () => {
    const build = makeTestBuild({ id: 'build_rev_1', name: 'Cleric Wall' });
    const receipts = [{
      id: 'sub_old01', title: 'Cleric Wall', slugHint: 'cleric-wall', createdAt: '2026-12-10T00:00:00.000Z',
      buildId: 'build_rev_1', status: 'approved' as const,
    }];
    const meta = initialSubmitMeta(build, receipts, [sharedTarget]);
    expect(meta).toMatchObject({ title: 'Cleric Wall', credit: 'Old Author', stage: 'post-story' });
    const other = makeTestBuild({ id: 'build_other_2', name: 'Other Build' });
    expect(initialSubmitMeta(other, receipts, [sharedTarget])).toMatchObject({ title: 'Other Build', credit: '', stage: '' });
    const notesBuild = makeTestBuild({ id: 'build_notes_sync', name: 'Notes Sync', notes: 'Strategy written in the Sheet.' });
    expect(initialSubmitMeta(notesBuild, [], []).strategy).toBe('Strategy written in the Sheet.');
  });

  it('maps submit errors, allows advisory blockers and computes compact check rows', () => {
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

    const build = makeTestBuild();
    const base: SubmissionValidation = {
      ok: true, submittable: true, fieldErrors: {}, blockers: [], buildIssues: [], errorCount: 0,
      warningCount: 1, infoCount: 0, creatures: 6, canonicalBuild: build,
    };
    expect(submitGate(base)).toEqual({ canSubmit: true, requiredBlockers: [], advisoryBlockers: [] });
    const advisory: SubmissionValidation = {
      ...base, ok: false, errorCount: 2,
      blockers: [
        { field: 'build', message: 'Artifact tier 0 is out of range.', advisory: true },
        { field: 'build', message: 'Exact duplicate of an approved Shared build (cleric-wall).', id: 'duplicate-approved', advisory: true },
      ],
    };
    const advisoryGate = submitGate(advisory);
    expect(advisoryGate).toMatchObject({ canSubmit: true, requiredBlockers: [] });
    expect(advisoryGate.advisoryBlockers).toHaveLength(2);
    const required: SubmissionValidation = {
      ...base, ok: false, submittable: false, fieldErrors: { title: 'Title is required.' },
      blockers: [
        { field: 'build', message: 'Artifact tier 0 is out of range.', advisory: true },
        { field: 'title', message: 'Title is required.' },
      ],
    };
    const requiredGate = submitGate(required);
    expect(requiredGate.canSubmit).toBe(false);
    expect(requiredGate.requiredBlockers.map((b) => b.field)).toEqual(['title']);
    expect(requiredGate.advisoryBlockers).toHaveLength(1);
    expect(submitGate({ ...base, canonicalBuild: null }).canSubmit).toBe(false);
    expect(submitGate({ ...required, blockers: [{ field: 'title', message: 'Title is required.' }] }).canSubmit).toBe(false);

    const evidence = {
      kind: 'simulated' as const, generatedAt: '', dataVersion: '',
      coverage: { exact: 1, approx: 0, unmodeled: 0, exactPct: 100, approxPct: 0, modeledPct: 100, unmodeledPct: 0 },
      dummy: { expectedDamage: 1, ttkTurns: 1, speed: 1, consistencyPct: 100 },
      enemy: { survivabilityPct: 100, control: 0, reliabilityPct: 100, ttkTurns: 1 },
      score: 80, assumptionsCount: 1,
    };
    const rows = submitCheckRows({ validation: base, build, specName: null, evidence });
    expect(rows.map((r) => r.id)).toEqual(['roster', 'spec', 'legal', 'duplicate', 'evidence']);
    expect(rows.find((r) => r.id === 'roster')).toMatchObject({ state: 'warn' });
    expect(rows.find((r) => r.id === 'roster')?.detail).toContain('1/6 creatures');
    expect(rows.find((r) => r.id === 'spec')?.detail).toBe('Any specialization');
    expect(rows.find((r) => r.id === 'legal')).toMatchObject({ state: 'ok' });
    expect(rows.find((r) => r.id === 'legal')?.detail).toContain('0 errors');
    expect(rows.find((r) => r.id === 'duplicate')?.state).toBe('ok');
    expect(rows.find((r) => r.id === 'evidence')?.state).toBe('ok');
    const blocked = submitCheckRows({
      validation: { ...base, ok: false, errorCount: 2, blockers: [{ field: 'build', message: 'dup', id: 'duplicate-approved', advisory: true }] },
      build, specName: 'Evoker', evidence: null,
    });
    expect(blocked.find((r) => r.id === 'legal')?.state).toBe('bad');
    expect(blocked.find((r) => r.id === 'duplicate')).toMatchObject({ state: 'bad' });
    expect(blocked.find((r) => r.id === 'duplicate')?.detail).toContain('reviewer decides');
    expect(blocked.find((r) => r.id === 'evidence')?.state).toBe('warn');
    expect(blocked.find((r) => r.id === 'spec')?.detail).toBe('Evoker');
  });
});

describe('TurnstileBox', () => {
  it('renders nothing without a site key instead of loading external script', () => {
    expect(renderToStaticMarkup(createElement(TurnstileBox, { siteKey: null, onToken: noop }))).toBe('');
  });

  it('mounts once, resets via the Turnstile JS API and removes only on teardown', () => {
    const calls: string[] = [];
    let options: Record<string, unknown> = {};
    const api: TurnstileApi = {
      render: (_host, opts) => {
        calls.push('render');
        options = opts;
        return 'widget-1';
      },
      reset: (id) => { calls.push(`reset:${id}`); },
      remove: (id) => { calls.push(`remove:${id}`); },
    };
    const tokens: string[] = [];
    let expired = 0;
    let errors = 0;
    const controller = createTurnstileController({
      onToken: (token) => tokens.push(token),
      onExpired: () => { expired += 1; },
      onError: () => { errors += 1; },
    });
    const host = {} as HTMLElement;
    expect(controller.mount(api, host, { siteKey: 'site-key', theme: 'dark' })).toBe(true);
    expect(controller.widgetId).toBe('widget-1');
    expect(calls).toEqual(['render']);
    expect(options).toMatchObject({ sitekey: 'site-key', theme: 'dark', appearance: 'interaction-only' });
    // Already mounted: a re-render request must not tear down or render a second widget.
    expect(controller.mount(api, host, { siteKey: 'site-key', theme: 'dark' })).toBe(false);
    expect(calls).toEqual(['render']);
    expect(controller.reset(api)).toBe(true);
    expect(calls).toEqual(['render', 'reset:widget-1']);
    (options.callback as (token: string) => void)('token-1');
    (options['expired-callback'] as () => void)();
    (options['timeout-callback'] as () => void)();
    (options['error-callback'] as () => void)();
    expect(tokens).toEqual(['token-1']);
    expect(expired).toBe(2);
    expect(errors).toBe(1);
    controller.remove(api);
    expect(controller.widgetId).toBeNull();
    expect(calls).toEqual(['render', 'reset:widget-1', 'remove:widget-1']);
    controller.remove(api);
    expect(calls).toEqual(['render', 'reset:widget-1', 'remove:widget-1']);
  });

  it('reports render/reset failures through the error callback instead of throwing', () => {
    let errors = 0;
    const controller = createTurnstileController({
      onToken: noop,
      onExpired: noop,
      onError: () => { errors += 1; },
    });
    const host = {} as HTMLElement;
    expect(controller.mount({ render: () => { throw new Error('blocked'); } }, host, { siteKey: 'k', theme: 'light' })).toBe(false);
    expect(controller.widgetId).toBeNull();
    expect(errors).toBe(1);
    expect(controller.reset({
      render: () => 'unused',
      reset: () => { throw new Error('gone'); },
    })).toBe(false);
    expect(controller.mount({
      render: () => 'widget-2',
      reset: () => { throw new Error('gone'); },
    }, host, { siteKey: 'k', theme: 'light' })).toBe(true);
    expect(controller.reset({
      render: () => 'unused',
      reset: () => { throw new Error('gone'); },
    })).toBe(false);
    expect(errors).toBe(2);
    expect(controller.widgetId).toBe('widget-2');
  });
});
