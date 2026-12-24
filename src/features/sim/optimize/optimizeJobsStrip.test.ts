import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { OptimizeJob } from '../../../lib/optimizeJobsCore';
import {
  OptimizeJobsPanel, OptimizeJobsStrip, type OptimizeJobsStripProps,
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
const stripProps = (overrides: Partial<OptimizeJobsStripProps>): OptimizeJobsStripProps => ({
  jobs: [],
  activeJobId: null,
  toast: null,
  workerLimit: 4,
  onResumeJob: () => null,
  onCancelJob: noop,
  onMoveQueuedJob: () => false,
  onDismissJob: () => undefined,
  onDismissToast: () => undefined,
  ...overrides,
});

function renderStrip(props: OptimizeJobsStripProps): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, { initialEntries: ['/build/build-1/optimize'] },
      createElement(OptimizeJobsStrip, props)),
  );
}

describe('OptimizeJobsStrip compact layout', () => {
  it('shows the active job, first queued job, single All jobs (N) button and worker count', () => {
    const jobs: OptimizeJob[] = [
      job({
        id: 'active',
        buildName: 'Active Build',
        status: 'running',
        startedAt: 1000,
        progress: { phase: 'Searching Artifacts', pct: 42, detail: 'slot 2' },
      }),
      job({ id: 'q1', buildName: 'Queued One', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
      job({ id: 'q2', buildName: 'Queued Two', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
      job({ id: 'done', buildName: 'Done Build', status: 'done', finishedAt: 1500 }),
    ];
    const html = renderStrip(stripProps({ jobs, activeJobId: 'active', workerLimit: 3 }));
    expect(html).toContain('Active Build');
    expect(html).toContain('Searching Artifacts');
    expect(html).toContain('42%');
    expect(html).toContain('Queued One');
    expect(html).not.toContain('Queued Two');
    expect(html).not.toContain('+1');
    expect(html).toContain('All jobs (4)');
    expect(html).toContain('Workers 3/4');
    // Strip has exactly one button (All jobs); cancels live in the All jobs panel.
    expect((html.match(/<button/g) ?? []).length).toBe(1);
    expect(html).not.toContain('Cancel');
    expect(html).not.toContain('+2');
  });

  it('shows a paused active job without auto-resuming or adding cancel buttons', () => {
    const jobs: OptimizeJob[] = [
      job({
        id: 'paused',
        buildName: 'Paused Build',
        status: 'paused',
        progress: { phase: 'Searching Relics', pct: 51 },
      }),
      job({ id: 'q1', buildName: 'Waiting Build', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
    ];
    const html = renderStrip(stripProps({ jobs, activeJobId: 'paused' }));
    expect(html).toContain('Paused Build');
    expect(html).toContain('Paused');
    expect(html).toContain('is-paused');
    expect(html).toContain('Waiting Build');
    expect(html).toContain('All jobs (2)');
    expect(html).not.toContain('Cancel');
    expect(html).not.toContain('Resume');
  });

  it('renders a done toast with Open results and dismiss while keeping the compact strip to one button', () => {
    const html = renderStrip(stripProps({
      toast: {
        id: 1,
        jobId: 'done-1',
        buildId: 'build-1',
        buildName: 'Done Build',
        kind: 'done',
        message: 'Optimization complete for “Done Build” — results ready.',
      },
    }));
    expect(html).toContain('Optimization complete');
    expect(html).toContain('Open results');
    expect(html).toContain('Dismiss notification');
  });

  it('keeps the active strip phase truthful when a variant reports Done before the job is terminal', () => {
    const jobs: OptimizeJob[] = [
      job({
        id: 'active', buildName: 'Active Build', status: 'running', startedAt: 1000,
        progress: { phase: 'Done', pct: 100, detail: '2440 builds evaluated' },
      }),
    ];
    const html = renderStrip(stripProps({ jobs, activeJobId: 'active' }));
    expect(html).toContain('Merging variant results');
    expect(html).not.toContain('>Done<');
  });

  it('renders the first terminal state when no job is active or queued', () => {
    const jobs: OptimizeJob[] = [
      job({ id: 'done', buildName: 'Ready Build', buildId: 'build-9', status: 'done', finishedAt: 2000 }),
      job({ id: 'err', buildName: 'Broken Build', status: 'error', finishedAt: 1000, error: 'boom' }),
    ];
    const html = renderStrip(stripProps({ jobs }));
    expect(html).toContain('Results ready');
    expect(html).toContain('Ready Build');
    expect(html).toContain('All jobs (2)');
    expect((html.match(/<button/g) ?? []).length).toBe(1);
  });

  it('keeps All jobs reachable when only cancelled history remains', () => {
    const jobs: OptimizeJob[] = [
      job({ id: 'cancel', buildName: 'Cancelled Build', status: 'cancelled', finishedAt: 100 }),
    ];
    const html = renderStrip(stripProps({ jobs }));
    expect(html).toContain('All jobs (1)');
    expect(html).toContain('Workers 4/4');
  });
});

describe('OptimizeJobsPanel (All jobs)', () => {
  it('renders rows with Resume/Cancel, queued reorder/cancel, Open results and dismiss', () => {
    const jobs: OptimizeJob[] = [
      job({
        id: 'paused',
        buildName: 'Build active',
        status: 'paused',
        startedAt: 100,
        progress: { phase: 'Searching Artifacts', pct: 37, detail: 'slot 1' },
      }),
      job({ id: 'q1', buildName: 'Build q1', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
      job({ id: 'q2', buildName: 'Build q2', status: 'queued', progress: { phase: 'Queued', pct: 0 } }),
      job({ id: 'done', buildName: 'Build done', status: 'done', finishedAt: 3000 }),
      job({ id: 'err', buildName: 'Build err', status: 'error', finishedAt: 2500, error: 'worker crashed' }),
      job({ id: 'cancel', buildName: 'Build cancel', status: 'cancelled', finishedAt: 2000 }),
    ];
    const html = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/build/build-1/optimize'] },
        createElement(OptimizeJobsPanel, {
          jobs,
          activeJobId: 'paused',
          workerLimit: 4,
          onResumeJob: () => null,
          onCancelJob: noop,
          onMoveQueuedJob: () => false,
          onDismissJob: () => undefined,
          onClose: () => undefined,
        })),
    );
    expect(html).toContain('Background jobs (6)');
    expect(html).toContain('Auto workers 4 of 4');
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
  });
});
