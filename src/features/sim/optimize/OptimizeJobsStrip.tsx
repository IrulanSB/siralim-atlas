import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle, ArrowDown, ArrowUp, ArrowUpRight, CheckCircle2, ListTodo, Pause, Play, Square, X,
} from 'lucide-react';
import type { OptimizeJob } from '../../../lib/optimizeJobsCore';
import type { CancelJobResult } from '../../../lib/optimizeJobs';
import { Modal } from '../../../components/ui';
import { formatJobElapsed } from './optimizeUi';
import './jobsStrip.css';

export interface JobToast {
  id: number;
  jobId: string;
  buildId: string;
  buildName: string;
  kind: 'done' | 'error';
  message: string;
}

/** Reserved in-flow Optimize page slot so job toasts never overlay result content. */
export const OPTIMIZE_JOB_TOAST_SLOT_ID = 'opt-job-toast-slot';

export interface OptimizeJobsStripProps {
  jobs: OptimizeJob[];
  activeJobId: string | null;
  toast: JobToast | null;
  workerLimit: number;
  onResumeJob: (jobId: string) => OptimizeJob | null;
  onCancelJob: (jobId: string) => CancelJobResult;
  onMoveQueuedJob: (jobId: string, delta: -1 | 1) => boolean;
  onDismissJob: (jobId: string) => void;
  onDismissToast: () => void;
}

export interface OptimizeJobsPanelProps {
  jobs: OptimizeJob[];
  activeJobId: string | null;
  workerLimit: number;
  onResumeJob: (jobId: string) => OptimizeJob | null;
  onCancelJob: (jobId: string) => CancelJobResult;
  onMoveQueuedJob: (jobId: string, delta: -1 | 1) => boolean;
  onDismissJob: (jobId: string) => void;
  onClose: () => void;
}

function useTicker(active: boolean): number {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

function statusLabel(job: OptimizeJob): string {
  switch (job.status) {
    case 'running': {
      const phase = job.progress?.phase ?? 'Starting worker';
      // Variant workers emit a transient Done phase before the job merges; keep the
      // active strip label truthful until the job status itself is terminal.
      return phase === 'Done' ? 'Merging variant results' : phase;
    }
    case 'paused': return 'Paused';
    case 'queued': return 'Queued';
    case 'done': return 'Results ready';
    case 'error': return 'Failed';
    default: return 'Cancelled';
  }
}

function JobStatusIcon({ status }: { status: OptimizeJob['status'] }) {
  if (status === 'done') return <CheckCircle2 size={13} aria-hidden="true" className="opt-jobs-status-icon" />;
  if (status === 'error') return <AlertTriangle size={13} aria-hidden="true" className="opt-jobs-status-icon" />;
  if (status === 'paused') return <Pause size={13} aria-hidden="true" className="opt-jobs-status-icon" />;
  return <span className="opt-job-dot" aria-hidden="true" />;
}

export function OptimizeJobsPanel({
  jobs, activeJobId, workerLimit, onResumeJob, onCancelJob, onMoveQueuedJob, onDismissJob, onClose,
}: OptimizeJobsPanelProps) {
  const activeJob = jobs.find((j) => j.id === activeJobId && (j.status === 'running' || j.status === 'paused'))
    ?? jobs.find((j) => j.status === 'running')
    ?? jobs.find((j) => j.status === 'paused')
    ?? null;
  const queued = jobs.filter((j) => j.status === 'queued');
  const terminal = jobs
    .filter((j) => j.status === 'done' || j.status === 'error' || j.status === 'cancelled')
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  const now = useTicker(activeJob?.status === 'running');
  const hasAny = !!activeJob || queued.length > 0 || terminal.length > 0;

  const footer = (
    <div className="opt-jobs-panel-foot">
      <span className="opt-jobs-panel-note">Auto workers {workerLimit} of 4 · 4 search variants per job · one job runs at a time.</span>
      <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>Close</button>
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={`Background jobs (${jobs.length})`}
      subtitle={`Queue, active and finished optimizer runs survive reloads. Workers auto-scale up to 4 (using ${workerLimit}).`}
      size="lg"
      className="opt-jobs-modal"
      bodyClassName="opt-jobs-modal-body"
      footer={footer}
    >
      {!hasAny && <p className="opt-jobs-empty">No optimizer jobs. Start a run from any build&apos;s Optimize page.</p>}

      {activeJob && (
        <section className="opt-jobs-group" aria-label="Active job">
          <h3 className="opt-jobs-group-title">Active</h3>
          <JobRow
            job={activeJob}
            now={now}
            queuedIndex={-1}
            queuedCount={queued.length}
            onResumeJob={onResumeJob}
            onCancelJob={onCancelJob}
            onMoveQueuedJob={onMoveQueuedJob}
            onDismissJob={onDismissJob}
            onClose={onClose}
          />
        </section>
      )}

      {queued.length > 0 && (
        <section className="opt-jobs-group" aria-label={`Queued jobs (${queued.length})`}>
          <h3 className="opt-jobs-group-title">Queued <span className="opt-jobs-group-count">{queued.length}</span></h3>
          {queued.map((job, idx) => (
            <JobRow
              key={job.id}
              job={job}
              now={now}
              queuedIndex={idx}
              queuedCount={queued.length}
              onResumeJob={onResumeJob}
              onCancelJob={onCancelJob}
              onMoveQueuedJob={onMoveQueuedJob}
              onDismissJob={onDismissJob}
              onClose={onClose}
            />
          ))}
        </section>
      )}

      {terminal.length > 0 && (
        <section className="opt-jobs-group" aria-label={`Finished jobs (${terminal.length})`}>
          <h3 className="opt-jobs-group-title">Finished <span className="opt-jobs-group-count">{terminal.length}</span></h3>
          {terminal.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              now={now}
              queuedIndex={-1}
              queuedCount={queued.length}
              onResumeJob={onResumeJob}
              onCancelJob={onCancelJob}
              onMoveQueuedJob={onMoveQueuedJob}
              onDismissJob={onDismissJob}
              onClose={onClose}
            />
          ))}
        </section>
      )}
    </Modal>
  );
}

function JobRow({
  job, now, queuedIndex, queuedCount, onResumeJob, onCancelJob, onMoveQueuedJob, onDismissJob, onClose,
}: {
  job: OptimizeJob;
  now: number;
  queuedIndex: number;
  queuedCount: number;
  onResumeJob: (jobId: string) => OptimizeJob | null;
  onCancelJob: (jobId: string) => CancelJobResult;
  onMoveQueuedJob: (jobId: string, delta: -1 | 1) => boolean;
  onDismissJob: (jobId: string) => void;
  onClose: () => void;
}) {
  const name = job.buildName || 'Build';
  const pct = Math.max(0, Math.min(100, Math.round(job.progress?.pct ?? (job.status === 'done' ? 100 : 0))));
  const phase = statusLabel(job);
  const detail = job.progress?.detail ?? '';
  const elapsed = job.status === 'running'
    ? formatJobElapsed(now - (job.startedAt ?? job.createdAt))
    : '';
  const isTerminal = job.status === 'done' || job.status === 'error' || job.status === 'cancelled';

  return (
    <article className={`opt-jobs-row is-${job.status}`} data-job-id={job.id} data-job-status={job.status}>
      <div className="opt-jobs-row-main">
        <div className="opt-jobs-row-head">
          <JobStatusIcon status={job.status} />
          <strong className="opt-jobs-name">{name}</strong>
          <span className={`opt-jobs-status is-${job.status}`}>{phase}</span>
          {job.status === 'running' && (
            <>
              <span className="opt-jobs-pct">{pct}%</span>
              {elapsed && <span className="opt-jobs-elapsed"><span className="sr-only">Elapsed time </span>{elapsed}</span>}
            </>
          )}
          {job.status === 'paused' && job.progress?.pct != null && (
            <span className="opt-jobs-pct">{Math.round(job.progress.pct)}%</span>
          )}
          {job.status === 'queued' && queuedCount > 1 && (
            <span className="opt-jobs-pos">#{queuedIndex + 1} in queue</span>
          )}
        </div>
        <div className="opt-jobs-row-meta">
          <span>{job.presetLabel || 'Optimizer'}</span>
          {job.poolLabel && <span>Pool: {job.poolLabel}</span>}
          {job.movesSummary && <span>Moves: {job.movesSummary}</span>}
        </div>
        {job.status === 'running' && (
          <div
            className="opt-jobs-progress"
            role="progressbar"
            aria-label={`Optimization progress for ${name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
          >
            <span style={{ width: `${pct}%` }} />
          </div>
        )}
        {job.status === 'running' && detail && <p className="opt-jobs-detail">{detail}</p>}
        {job.status === 'paused' && (
          <p className="opt-jobs-detail">
            {detail || 'Interrupted by reload — resume to run again or cancel.'}
          </p>
        )}
        {job.status === 'error' && job.error && <p className="opt-jobs-detail is-error">{job.error}</p>}
      </div>

      <div className="opt-jobs-row-actions">
        {job.status === 'running' && (
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => onCancelJob(job.id)}
            aria-label={`Cancel optimization for ${name}`}
          >
            <Square size={11} aria-hidden="true" /> Cancel
          </button>
        )}
        {job.status === 'paused' && (
          <>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onResumeJob(job.id)}
              aria-label={`Resume optimization for ${name}`}
            >
              <Play size={11} aria-hidden="true" /> Resume
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => onCancelJob(job.id)}
              aria-label={`Cancel paused optimization for ${name}`}
            >
              <Square size={11} aria-hidden="true" /> Cancel
            </button>
          </>
        )}
        {job.status === 'queued' && (
          <>
            <button
              type="button"
              className="btn btn-sm opt-jobs-icon-btn"
              onClick={() => onMoveQueuedJob(job.id, -1)}
              disabled={queuedIndex <= 0}
              aria-label={`Move queued job ${name} up`}
            >
              <ArrowUp size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-sm opt-jobs-icon-btn"
              onClick={() => onMoveQueuedJob(job.id, 1)}
              disabled={queuedIndex >= queuedCount - 1}
              aria-label={`Move queued job ${name} down`}
            >
              <ArrowDown size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => onCancelJob(job.id)}
              aria-label={`Cancel queued optimization for ${name}`}
            >
              <Square size={11} aria-hidden="true" /> Cancel
            </button>
          </>
        )}
        {job.status === 'done' && (
          <Link
            to={`/build/${encodeURIComponent(job.buildId)}/optimize`}
            className="btn btn-sm btn-primary opt-jobs-open"
            onClick={onClose}
          >
            Open results <ArrowUpRight size={11} aria-hidden="true" />
          </Link>
        )}
        {isTerminal && (
          <button
            type="button"
            className="btn btn-sm btn-ghost opt-jobs-icon-btn"
            onClick={() => onDismissJob(job.id)}
            aria-label={`Dismiss ${job.status === 'done' ? 'results ready notice' : job.status === 'error' ? 'failed job' : 'cancelled job'} for ${name}`}
          >
            <X size={12} aria-hidden="true" />
          </button>
        )}
      </div>
    </article>
  );
}

export function OptimizeJobsStrip({
  jobs, activeJobId, toast, workerLimit, onResumeJob, onCancelJob, onMoveQueuedJob, onDismissJob, onDismissToast,
}: OptimizeJobsStripProps) {
  const location = useLocation();
  const isBuildRoute = /^\/build\//.test(location.pathname);
  const isOptimizeRoute = /^\/build\/[^/]+\/optimize/.test(location.pathname);
  const [panelOpen, setPanelOpen] = useState(false);
  const [toastHost, setToastHost] = useState<HTMLElement | null>(null);

  // On the Optimize page the toast renders in the page's reserved in-flow slot
  // (above the theatre/results) instead of floating over result text.
  useEffect(() => {
    if (!isOptimizeRoute || typeof document === 'undefined') {
      setToastHost(null);
      return;
    }
    setToastHost(document.getElementById(OPTIMIZE_JOB_TOAST_SLOT_ID));
  }, [isOptimizeRoute, toast]);

  const activeJob = jobs.find((j) => j.id === activeJobId && (j.status === 'running' || j.status === 'paused'))
    ?? jobs.find((j) => j.status === 'running')
    ?? jobs.find((j) => j.status === 'paused')
    ?? null;
  const queued = jobs.filter((j) => j.status === 'queued');
  const firstQueued = queued[0] ?? null;
  const latestTerminal = jobs
    .filter((j) => j.status === 'done' || j.status === 'error')
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0] ?? null;
  const visible = jobs.length > 0;
  const showTerminalCompact = !activeJob && !firstQueued && latestTerminal;
  const now = useTicker(activeJob?.status === 'running');

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.classList.toggle('has-opt-jobstrip-build', visible && isBuildRoute);
    document.body.classList.toggle('has-opt-jobstrip-optimize', visible && isOptimizeRoute);
    return () => {
      document.body.classList.remove('has-opt-jobstrip-build', 'has-opt-jobstrip-optimize');
    };
  }, [visible, isBuildRoute, isOptimizeRoute]);

  if (!visible && !toast && !panelOpen) return null;

  const pct = activeJob ? Math.max(0, Math.min(100, Math.round(activeJob.progress?.pct ?? 0))) : 0;
  const phase = activeJob ? statusLabel(activeJob) : '';
  const detail = activeJob?.progress?.detail ?? '';
  const elapsed = activeJob?.status === 'running'
    ? formatJobElapsed(now - (activeJob.startedAt ?? activeJob.createdAt))
    : '';
  const inlineToast = isOptimizeRoute && typeof document !== 'undefined';
  const toastNode = toast ? (
    <div className={`opt-job-toast is-${toast.kind}${inlineToast ? ' is-inline' : ''}`} role="status" aria-live="polite">
      {toast.kind === 'done'
        ? <CheckCircle2 size={14} aria-hidden="true" className="opt-job-toast-icon" />
        : <AlertTriangle size={14} aria-hidden="true" className="opt-job-toast-icon" />}
      <span className="opt-job-toast-text">{toast.message}</span>
      {toast.kind === 'done' && (
        <Link
          to={`/build/${encodeURIComponent(toast.buildId)}/optimize`}
          className="btn btn-sm btn-primary opt-job-toast-open"
          onClick={onDismissToast}
        >
          Open results
        </Link>
      )}
      <button type="button" className="opt-job-x" aria-label="Dismiss notification" onClick={onDismissToast}>
        <X size={12} aria-hidden="true" />
      </button>
    </div>
  ) : null;

  return (
    <>
      {visible && (
        <div
          className={`opt-jobstrip${isBuildRoute ? ' is-build-route' : ''}${isOptimizeRoute ? ' is-optimize-route' : ''}`}
          role="region"
          aria-label="Background optimizer jobs"
          data-worker-limit={workerLimit}
        >
          <div className="opt-jobstrip-inner">
            {activeJob && (
              <div
                className={`opt-job-item is-active${activeJob.status === 'paused' ? ' is-paused' : ''}`}
                role="status"
                aria-live="polite"
              >
                {activeJob.status === 'paused'
                  ? <Pause size={12} aria-hidden="true" className="opt-job-status-icon" />
                  : <span className="opt-job-dot" aria-hidden="true" />}
                <span className="opt-job-name">{activeJob.buildName || 'Build'}</span>
                <span className="opt-job-phase">{phase}</span>
                {detail && detail !== phase ? <span className="sr-only"> — {detail}</span> : null}
                {activeJob.status === 'running' && (
                  <>
                    <span
                      className="opt-job-bar"
                      role="progressbar"
                      aria-label={`Optimization progress for ${activeJob.buildName || 'build'}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                    >
                      <span style={{ width: `${pct}%` }} />
                    </span>
                    <span className="opt-job-pct">{pct}%</span>
                    {elapsed && <span className="opt-job-elapsed"><span className="sr-only">Elapsed time </span>{elapsed}</span>}
                  </>
                )}
              </div>
            )}
            {showTerminalCompact && latestTerminal && (
              <div className={`opt-job-item is-${latestTerminal.status}`}>
                {latestTerminal.status === 'done'
                  ? <CheckCircle2 size={12} aria-hidden="true" className="opt-job-status-icon" />
                  : <AlertTriangle size={12} aria-hidden="true" className="opt-job-status-icon" />}
                <span className="opt-job-done-label">{latestTerminal.status === 'done' ? 'Results ready' : 'Failed'}</span>
                <span className="opt-job-name">{latestTerminal.buildName || 'Build'}</span>
              </div>
            )}
            {firstQueued && (
              <div className="opt-job-queued-chip">
                <span className="opt-job-queue-count">Next</span>
                <span className="opt-job-name">{firstQueued.buildName || 'Build'}</span>
              </div>
            )}
            <span className="opt-job-workers">
              Workers {workerLimit}/4
              <span className="sr-only"> — background worker pool scales automatically up to 4 workers</span>
            </span>
            <button
              type="button"
              className="btn btn-sm opt-jobs-all-btn"
              aria-haspopup="dialog"
              aria-expanded={panelOpen}
              onClick={() => setPanelOpen(true)}
            >
              <ListTodo size={12} aria-hidden="true" /> All jobs ({jobs.length})
            </button>
          </div>
        </div>
      )}
      {panelOpen && (
        <OptimizeJobsPanel
          jobs={jobs}
          activeJobId={activeJobId}
          workerLimit={workerLimit}
          onResumeJob={onResumeJob}
          onCancelJob={onCancelJob}
          onMoveQueuedJob={onMoveQueuedJob}
          onDismissJob={onDismissJob}
          onClose={() => setPanelOpen(false)}
        />
      )}
      {toastNode && (inlineToast ? (toastHost ? createPortal(toastNode, toastHost) : null) : toastNode)}
    </>
  );
}
