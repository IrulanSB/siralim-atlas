import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle, ArrowDown, ArrowUp, ArrowUpRight, CheckCircle2, ListTodo, Pause, Play, Square, X,
} from 'lucide-react';
import type { OptimizeJob } from '../../../lib/optimizeJobsCore';
import type { CancelJobResult } from '../../../lib/optimizeJobs';
import { useOptimizeJobs } from '../../../lib/optimizeJobs';
import { InfoTip } from '../../../components/InfoTip';
import { parseNumbersTab, readSearchParam } from '../replay/urlState';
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

export interface OptimizeJobsListProps {
  jobs: OptimizeJob[];
  activeJobId: string | null;
  workerLimit: number;
  now: number;
  onResumeJob: (jobId: string) => OptimizeJob | null;
  onCancelJob: (jobId: string) => CancelJobResult;
  onMoveQueuedJob: (jobId: string, delta: -1 | 1) => boolean;
  onDismissJob: (jobId: string) => void;
  onClose: () => void;
}

export interface TopbarJobsMenuProps {
  jobs: OptimizeJob[];
  activeJobId: string | null;
  workerLimit: number;
  onResumeJob: (jobId: string) => OptimizeJob | null;
  onCancelJob: (jobId: string) => CancelJobResult;
  onMoveQueuedJob: (jobId: string, delta: -1 | 1) => boolean;
  onDismissJob: (jobId: string) => void;
  /** Build routes have no fixed bottom mobile nav; non-build routes do. */
  hasMobileNav?: boolean;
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

function clampPct(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
}

function statusLabel(job: OptimizeJob): string {
  switch (job.status) {
    case 'running': {
      const phase = job.progress?.phase ?? 'Starting worker';
      // Variant workers emit a transient Done phase before the job merges; keep the
      // label truthful until the job status itself is terminal.
      return phase === 'Done' ? 'Merging variant results' : phase;
    }
    case 'paused': return 'Paused';
    case 'queued': return 'Queued';
    case 'done': return 'Results ready';
    case 'error': return 'Failed';
    default: return 'Cancelled';
  }
}

function activeJobFor(jobs: OptimizeJob[], activeJobId: string | null): OptimizeJob | null {
  return jobs.find((j) => j.id === activeJobId && (j.status === 'running' || j.status === 'paused'))
    ?? jobs.find((j) => j.status === 'running')
    ?? jobs.find((j) => j.status === 'paused')
    ?? null;
}

function JobStatusIcon({ status }: { status: OptimizeJob['status'] }) {
  if (status === 'done') return <CheckCircle2 size={13} aria-hidden="true" className="opt-jobs-status-icon" />;
  if (status === 'error') return <AlertTriangle size={13} aria-hidden="true" className="opt-jobs-status-icon" />;
  if (status === 'paused') return <Pause size={13} aria-hidden="true" className="opt-jobs-status-icon" />;
  return <span className="opt-job-dot" aria-hidden="true" />;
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
  const pct = clampPct(job.progress?.pct ?? (job.status === 'done' ? 100 : 0));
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
            <span className="opt-jobs-pct">{clampPct(job.progress.pct)}%</span>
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
            to={`/build/${encodeURIComponent(job.buildId)}/numbers?tab=optimize`}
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

/** Grouped queue/history rows shared by the topbar jobs popover. */
export function OptimizeJobsList({
  jobs, activeJobId, workerLimit, now, onResumeJob, onCancelJob, onMoveQueuedJob, onDismissJob, onClose,
}: OptimizeJobsListProps) {
  const activeJob = activeJobFor(jobs, activeJobId);
  const queued = jobs.filter((j) => j.status === 'queued');
  const terminal = jobs
    .filter((j) => j.status === 'done' || j.status === 'error' || j.status === 'cancelled')
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  const hasAny = !!activeJob || queued.length > 0 || terminal.length > 0;
  const rowProps = { now, onResumeJob, onCancelJob, onMoveQueuedJob, onDismissJob, onClose };

  return (
    <div className="opt-jobs-list" data-worker-limit={workerLimit}>
      {!hasAny && (
        <p className="opt-jobs-empty">No optimizer jobs — start a run from Optimize.</p>
      )}

      {activeJob && (
        <section className="opt-jobs-group" aria-label="Active job">
          <h3 className="opt-jobs-group-title">Active</h3>
          <JobRow job={activeJob} queuedIndex={-1} queuedCount={queued.length} {...rowProps} />
        </section>
      )}

      {queued.length > 0 && (
        <section className="opt-jobs-group" aria-label={`Queued jobs (${queued.length})`}>
          <h3 className="opt-jobs-group-title">Queued <span className="opt-jobs-group-count">{queued.length}</span></h3>
          {queued.map((job, idx) => (
            <JobRow key={job.id} job={job} queuedIndex={idx} queuedCount={queued.length} {...rowProps} />
          ))}
        </section>
      )}

      {terminal.length > 0 && (
        <section className="opt-jobs-group" aria-label={`Finished jobs (${terminal.length})`}>
          <h3 className="opt-jobs-group-title">Finished <span className="opt-jobs-group-count">{terminal.length}</span></h3>
          {terminal.map((job) => (
            <JobRow key={job.id} job={job} queuedIndex={-1} queuedCount={queued.length} {...rowProps} />
          ))}
        </section>
      )}
    </div>
  );
}

/** Compact global topbar jobs control + desktop popover / mobile bottom sheet. */
export function TopbarJobsMenu({
  jobs, activeJobId, workerLimit, onResumeJob, onCancelJob, onMoveQueuedJob, onDismissJob, hasMobileNav = false,
}: TopbarJobsMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const activeJob = activeJobFor(jobs, activeJobId);
  const running = activeJob?.status === 'running';
  const paused = activeJob?.status === 'paused';
  const activePct = clampPct(activeJob?.progress?.pct ?? 0);
  const now = useTicker(running);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (wrapRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const stateText = activeJob
    ? running
      ? `running ${activePct}%`
      : paused
        ? 'paused'
        : 'queued'
    : '';
  const triggerLabel = activeJob
    ? `Background jobs: ${activeJob.buildName || 'Build'} ${stateText}${jobs.length > 1 ? `, ${jobs.length} jobs` : ''}. ${open ? 'Close' : 'Open'} jobs.`
    : `Background jobs (${jobs.length}). ${open ? 'Close' : 'Open'} jobs.`;
  const badgeText = running ? `${activePct}%` : jobs.length > 0 ? String(jobs.length) : null;
  const tipContent = activeJob
    ? `Background jobs — ${activeJob.buildName || 'Build'} ${stateText}${jobs.length > 1 ? ` (${jobs.length})` : ''}`
    : `Background jobs (${jobs.length})`;

  return (
    <div className="topbar-jobs-wrap" ref={wrapRef}>
      <InfoTip asChild content={tipContent} label={triggerLabel} placement="bottom">
        <button
          ref={triggerRef}
          type="button"
          className={`topbar-tool topbar-jobs-trigger${activeJob ? ' is-active' : ''}${running ? ' is-running' : ''}`}
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls="topbar-jobs-pop"
          onClick={() => setOpen((v) => !v)}
        >
          <ListTodo size={15} aria-hidden="true" />
          {badgeText && <span className="topbar-jobs-count" aria-hidden="true">{badgeText}</span>}
          {running && (
            <span className="topbar-jobs-bar" aria-hidden="true">
              <i style={{ width: `${activePct}%` }} />
            </span>
          )}
        </button>
      </InfoTip>

      {open && (
        <div
          id="topbar-jobs-pop"
          className={`opt-jobs-pop${hasMobileNav ? ' has-mobile-nav' : ''}`}
          role="dialog"
          aria-label="Background optimizer jobs"
        >
          <div className="opt-jobs-pop-head">
            <div className="opt-jobs-pop-titles">
              <h2 className="opt-jobs-pop-title">
                Background jobs <span className="opt-jobs-pop-count">{jobs.length}</span>
              </h2>
            </div>
            <button type="button" className="icon-btn opt-jobs-pop-close" aria-label="Close jobs" onClick={close}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="opt-jobs-pop-body">
            <OptimizeJobsList
              jobs={jobs}
              activeJobId={activeJobId}
              workerLimit={workerLimit}
              now={now}
              onResumeJob={onResumeJob}
              onCancelJob={onCancelJob}
              onMoveQueuedJob={onMoveQueuedJob}
              onDismissJob={onDismissJob}
              onClose={close}
            />
          </div>
          <div className="opt-jobs-pop-foot">
            <button type="button" className="btn btn-sm" onClick={close}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Fixed job toast for non-Optimize routes (done/error notices). */
export function OptimizeJobToastView({
  toast, inline = false, onDismiss,
}: {
  toast: JobToast;
  inline?: boolean;
  onDismiss: () => void;
}) {
  return (
    <div className={`opt-job-toast is-${toast.kind}${inline ? ' is-inline' : ' is-fixed'}`} role="status" aria-live="polite">
      {toast.kind === 'done'
        ? <CheckCircle2 size={14} aria-hidden="true" className="opt-job-toast-icon" />
        : <AlertTriangle size={14} aria-hidden="true" className="opt-job-toast-icon" />}
      <span className="opt-job-toast-text">{toast.message}</span>
      {toast.kind === 'done' && (
        <Link
          to={`/build/${encodeURIComponent(toast.buildId)}/numbers?tab=optimize`}
          className="btn btn-sm btn-primary opt-job-toast-open"
          onClick={onDismiss}
        >
          Open results
        </Link>
      )}
      <button type="button" className="opt-job-x" aria-label="Dismiss notification" onClick={onDismiss}>
        <X size={12} aria-hidden="true" />
      </button>
    </div>
  );
}

/** In-flow job toast rendered into the Optimize page's reserved slot. */
export function OptimizeJobToast() {
  const { toast, dismissToast } = useOptimizeJobs();
  if (!toast) return null;
  return <OptimizeJobToastView toast={toast} inline onDismiss={dismissToast} />;
}

/** Optimize lives on the Numbers route's `?tab=optimize` sub-tab (inline toast owns the slot there). */
export function isOptimizeWorkspaceRoute(pathname: string, search = ''): boolean {
  return /^\/build\/[^/]+\/numbers\/?$/.test(pathname)
    && parseNumbersTab(readSearchParam(search, 'tab')) === 'optimize';
}

/** Global topbar jobs widget; rendered by the shell on every route. */
export function TopbarJobs() {
  const { jobs, activeJobId, toast, dismissToast, workerLimit, resumeJob, cancelJob, moveQueuedJob, dismissJob } = useOptimizeJobs();
  const { pathname, search } = useLocation();
  const isOptimizeRoute = isOptimizeWorkspaceRoute(pathname, search);
  return (
    <>
      <TopbarJobsMenu
        key={pathname}
        jobs={jobs}
        activeJobId={activeJobId}
        workerLimit={workerLimit}
        hasMobileNav={!/^\/build\//.test(pathname)}
        onResumeJob={resumeJob}
        onCancelJob={cancelJob}
        onMoveQueuedJob={moveQueuedJob}
        onDismissJob={dismissJob}
      />
      {toast && !isOptimizeRoute && <OptimizeJobToastView toast={toast} onDismiss={dismissToast} />}
    </>
  );
}
