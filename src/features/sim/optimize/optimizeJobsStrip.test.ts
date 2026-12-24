import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { OptimizeJob } from '../../../lib/optimizeJobsCore';
import {
  OptimizeJobToastView, OptimizeJobsList, TopbarJobsMenu,
  type OptimizeJobsListProps, type TopbarJobsMenuProps,
} from './OptimizeJobsStrip';

function job(overrides: Partial<OptimizeJob> & { id: string; buildName: string }): OptimizeJob {
  return {
    buildId: 'build-1',
    requestKey: `key-${overrides.id}`,
    request: {} as OptimizeJob['request'],
    fusionPolicy: 'prefer',
    presetLabel: 'Balanced',
    movesSummary: 'Replace creatures, Fusion partners',
    poolLabel: 'All creatures',
    status: 'queued',
    createdAt: 1000,
    ...overrides,
  };
}

const noop = () => ({ cancelled: false, wasActive: false, job: null });

const listProps = (overrides: Partial<OptimizeJobsListProps>): OptimizeJobsListProps => ({
  jobs: [],
  activeJobId: null,
  workerLimit: 4,
  now: 2500,
  onResumeJob: () => null,
  onCancelJob: noop,
  onMoveQueuedJob: () => false,
  onDismissJob: () => undefined,
  onClose: () => undefined,
  ...overrides,
});

const menuProps = (overrides: Partial<TopbarJobsMenuProps>): TopbarJobsMenuProps => ({
  jobs: [],
  activeJobId: null,
  workerLimit: 4,
  onResumeJob: () => null,
  onCancelJob: noop,
  onMoveQueuedJob: () => false,
  onDismissJob: () => undefined,
  ...overrides,
});

function renderList(props: OptimizeJobsListProps): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, { initialEntries: ['/build/build-1/optimize'] },
      createElement(OptimizeJobsList, props)),
  );
}

function renderMenu(props: TopbarJobsMenuProps): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, { initialEntries: ['/build/build-1/optimize'] },
      createElement(TopbarJobsMenu, props)),
  );
}

describe('TopbarJobsMenu (global topbar jobs trigger)', () => {
  it('renders a compact running-job trigger with real pct, count and progress bar', () => {
    const jobs: OptimizeJob[] = [
      job({
        id: 'active',
        buildName: 'Active Build',
        status: 'running',
        startedAt: 1000,
        progress: { phase: 'Searching Artifacts', pct: 42, detail: 'slot 2' },
      }),
      job({ id: 'q1', buildName: 'Queued One', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
      job({ id: 'done', buildName: 'Done Build', status: 'done', finishedAt: 1500 }),
    ];
    const html = renderMenu(menuProps({ jobs, activeJobId: 'active', workerLimit: 3 }));
    expect(html).toContain('topbar-jobs-wrap');
    expect(html).toContain('topbar-jobs-trigger');
    expect(html).toContain('is-active');
    expect(html).toContain('is-running');
    expect(html).toContain('42%');
    expect(html).toContain('topbar-jobs-count');
    expect(html).toContain('>3<');
    expect(html).toContain('topbar-jobs-bar');
    expect(html).toContain('width:42%');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('Background jobs: Active Build running 42%, 3 jobs. Open jobs.');
    // No bottom strip markup remains in the DOM.
    expect(html).not.toContain('opt-jobstrip');
    expect(html).not.toContain('All jobs (');
    expect(html).not.toContain('title=');
  });

  it('shows paused/queued state without progress pct and shows Jobs count when idle', () => {
    const paused = job({
      id: 'paused', buildName: 'Paused Build', status: 'paused',
      progress: { phase: 'Searching Relics', pct: 51 },
    });
    const pausedHtml = renderMenu(menuProps({ jobs: [paused], activeJobId: 'paused' }));
    expect(pausedHtml).toContain('Paused');
    expect(pausedHtml).toContain('is-active');
    expect(pausedHtml).not.toContain('is-running');
    expect(pausedHtml).not.toContain('topbar-jobs-bar');

    const queued = job({ id: 'q', buildName: 'Queued Build', status: 'queued', progress: { phase: 'Queued', pct: 0 } });
    const queuedHtml = renderMenu(menuProps({ jobs: [queued], activeJobId: 'q' }));
    expect(queuedHtml).toContain('Jobs');
    expect(queuedHtml).not.toContain('topbar-jobs-bar');
    expect(queuedHtml).toContain('Background jobs (1). Open jobs.');

    const idleJobs: OptimizeJob[] = [job({ id: 'done', buildName: 'Done Build', status: 'done', finishedAt: 2000 })];
    const idle = renderMenu(menuProps({ jobs: idleJobs }));
    expect(idle).toContain('Jobs');
    expect(idle).toContain('Background jobs (1). Open jobs.');
    expect(idle).toContain('>1<');
  });
});

describe('OptimizeJobsList (popover/sheet job rows)', () => {
  it('groups active, queued and finished jobs with resume/cancel/reorder/open/dismiss', () => {
    const jobs: OptimizeJob[] = [
      job({
        id: 'paused', buildName: 'Build active', status: 'paused', startedAt: 100,
        progress: { phase: 'Searching Artifacts', pct: 37, detail: 'slot 1' },
      }),
      job({ id: 'q1', buildName: 'Build q1', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
      job({ id: 'q2', buildName: 'Build q2', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
      job({ id: 'done', buildName: 'Build done', status: 'done', finishedAt: 3000 }),
      job({ id: 'err', buildName: 'Build err', status: 'error', finishedAt: 2500, error: 'worker crashed' }),
      job({ id: 'cancel', buildName: 'Build cancel', status: 'cancelled', finishedAt: 2000 }),
    ];
    const html = renderList(listProps({ jobs, activeJobId: 'paused' }));
    expect(html).toContain('Active');
    expect(html).toContain('Queued');
    expect(html).toContain('Finished');
    expect(html).toContain('Resume optimization for Build active');
    expect(html).toContain('Cancel paused optimization for Build active');
    expect(html).toContain('Move queued job Build q1 up');
    expect(html).toContain('Move queued job Build q2 down');
    expect(html).toContain('Cancel queued optimization for Build q1');
    expect(html).toContain('Open results');
    expect(html).toContain('/build/build-1/optimize');
    expect(html).toContain('worker crashed');
    expect(html).toContain('Dismiss failed job for Build err');
    expect(html).toContain('Dismiss cancelled job for Build cancel');
    expect(html).toContain('Results ready');
    expect(html).toContain('Paused');
    expect(html).toContain('Cancel');
    expect(html).toContain('37%');
    expect(html).toContain('data-worker-limit="4"');
  });

  it('shows a truthful running status (never premature Done) with elapsed + pct', () => {
    const jobs: OptimizeJob[] = [
      job({
        id: 'active', buildName: 'Active Build', status: 'running', startedAt: 1000,
        progress: { phase: 'Done', pct: 100, detail: '2440 builds evaluated' },
      }),
    ];
    const html = renderList(listProps({ jobs, activeJobId: 'active', now: 2500 }));
    expect(html).toContain('Merging variant results');
    expect(html).not.toContain('>Results ready<');
    expect(html).toContain('100%');
    expect(html).toContain('1.5s');
  });

  it('renders an empty state when there are no jobs', () => {
    const html = renderList(listProps({}));
    expect(html).toContain('No optimizer jobs. Start a run from any build');
  });
});

describe('OptimizeJobToastView (in-flow Optimize slot + fixed non-optimize toast)', () => {
  it('renders a done toast with Open results and dismiss', () => {
    const html = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/build/build-1/optimize'] },
        createElement(OptimizeJobToastView, {
          inline: true,
          toast: {
            id: 1,
            jobId: 'done-1',
            buildId: 'build-1',
            buildName: 'Done Build',
            kind: 'done',
            message: 'Optimization complete for “Done Build” — results ready.',
          },
          onDismiss: () => undefined,
        })),
    );
    expect(html).toContain('opt-job-toast is-done is-inline');
    expect(html).toContain('Optimization complete');
    expect(html).toContain('Open results');
    expect(html).toContain('Dismiss notification');
    expect(html).toContain('/build/build-1/optimize');
  });

  it('renders an error toast without Open results and supports the fixed variant', () => {
    const html = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/'] },
        createElement(OptimizeJobToastView, {
          toast: {
            id: 2,
            jobId: 'err-1',
            buildId: 'build-1',
            buildName: 'Broken Build',
            kind: 'error',
            message: 'Optimizer failed.',
          },
          onDismiss: () => undefined,
        })),
    );
    expect(html).toContain('opt-job-toast is-error is-fixed');
    expect(html).toContain('Optimizer failed.');
    expect(html).not.toContain('Open results');
    expect(html).toContain('Dismiss notification');
  });
});
