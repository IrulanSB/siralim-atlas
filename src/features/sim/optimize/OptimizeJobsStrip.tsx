import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, CheckCircle2, Square, X } from 'lucide-react';
import type { OptimizeJob } from '../../../lib/optimizeJobsCore';
import type { CancelJobResult } from '../../../lib/optimizeJobs';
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

export interface OptimizeJobsStripProps {
  jobs: OptimizeJob[];
  activeJobId: string | null;
  toast: JobToast | null;
  workerLimit: number;
  onCancelJob: (jobId: string) => CancelJobResult;
  onDismissJob: (jobId: string) => void;
  onDismissToast: () => void;
}

const MAX_STRIP_TERMINAL = 3;
const MAX_STRIP_QUEUED = 2;

export function OptimizeJobsStrip({
  jobs, activeJobId, toast, workerLimit, onCancelJob, onDismissJob, onDismissToast,
}: OptimizeJobsStripProps) {
  const location = useLocation();
  const isBuildRoute = /^\/build\//.test(location.pathname);
  const isOptimizeRoute = /^\/build\/[^/]+\/optimize/.test(location.pathname);

  const activeJob = jobs.find((j) => j.id === activeJobId && j.status === 'running') ?? null;
  const queued = jobs.filter((j) => j.status === 'queued');
  const terminal = jobs
    .filter((j) => j.status === 'done' || j.status === 'error')
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  const visibleTerminal = terminal.slice(0, MAX_STRIP_TERMINAL);
  const visible = !!activeJob || queued.length > 0 || terminal.length > 0;

  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!activeJob) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [activeJob?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.classList.toggle('has-opt-jobstrip-build', visible && isBuildRoute);
    document.body.classList.toggle('has-opt-jobstrip-optimize', visible && isOptimizeRoute);
    return () => {
      document.body.classList.remove('has-opt-jobstrip-build', 'has-opt-jobstrip-optimize');
    };
  }, [visible, isBuildRoute, isOptimizeRoute]);

  if (!visible && !toast) return null;

  const pct = activeJob ? Math.max(0, Math.min(100, Math.round(activeJob.progress?.pct ?? 0))) : 0;
  const phase = activeJob?.progress?.phase ?? 'Starting worker';
  const detail = activeJob?.progress?.detail ?? '';
  const elapsed = activeJob ? formatJobElapsed(now - (activeJob.startedAt ?? activeJob.createdAt)) : '';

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
              <div className="opt-job-item is-active" role="status" aria-live="polite">
                <span className="opt-job-dot" aria-hidden="true" />
                <span className="opt-job-name" title={activeJob.buildName}>{activeJob.buildName || 'Build'}</span>
                <span className="opt-job-phase" title={detail || phase}>{phase}</span>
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
                <span className="opt-job-elapsed" title="Elapsed time">{elapsed}</span>
                <button
                  type="button"
                  className="btn btn-sm btn-danger opt-job-cancel"
                  onClick={() => onCancelJob(activeJob.id)}
                  aria-label={`Cancel optimization for ${activeJob.buildName || 'build'}`}
                >
                  <Square size={9} aria-hidden="true" /> Cancel
                </button>
              </div>
            )}
            {queued.length > 0 && (
              <div className="opt-job-queue" role="group" aria-label={`Queued optimizer jobs: ${queued.length}`}>
                <span className="opt-job-queue-count">Queued {queued.length}</span>
                {queued.slice(0, MAX_STRIP_QUEUED).map((q) => (
                  <span className="opt-job-queued" key={q.id}>
                    <span className="opt-job-queue-name" title={q.buildName}>{q.buildName || 'Build'}</span>
                    <button
                      type="button"
                      className="opt-job-x"
                      aria-label={`Cancel queued optimization for ${q.buildName || 'build'}`}
                      title="Cancel queued job"
                      onClick={() => onCancelJob(q.id)}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </span>
                ))}
                {queued.length > MAX_STRIP_QUEUED && <span className="opt-job-more">+{queued.length - MAX_STRIP_QUEUED}</span>}
              </div>
            )}
            {visibleTerminal.map((job) => (
              job.status === 'done' ? (
                <div className="opt-job-item is-done" key={job.id}>
                  <CheckCircle2 size={12} aria-hidden="true" className="opt-job-status-icon" />
                  <span className="opt-job-done-label">Results ready</span>
                  <span className="opt-job-name" title={job.buildName}>{job.buildName || 'Build'}</span>
                  <Link
                    to={`/build/${encodeURIComponent(job.buildId)}/optimize`}
                    className="btn btn-sm btn-primary opt-job-open"
                  >
                    Open results <ArrowUpRight size={10} aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    className="opt-job-x"
                    aria-label={`Dismiss results ready notice for ${job.buildName || 'build'}`}
                    title="Dismiss"
                    onClick={() => onDismissJob(job.id)}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="opt-job-item is-error" key={job.id} role="alert">
                  <AlertTriangle size={12} aria-hidden="true" className="opt-job-status-icon" />
                  <span className="opt-job-error-label">Failed</span>
                  <span className="opt-job-name" title={job.error || job.buildName}>{job.buildName || 'Build'}</span>
                  <span className="opt-job-error-msg" title={job.error}>{job.error}</span>
                  <button
                    type="button"
                    className="opt-job-x"
                    aria-label={`Dismiss optimizer error for ${job.buildName || 'build'}`}
                    title="Dismiss"
                    onClick={() => onDismissJob(job.id)}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </div>
              )
            ))}
          </div>
        </div>
      )}
      {toast && (
        <div className={`opt-job-toast is-${toast.kind}`} role="status" aria-live="polite">
          {toast.kind === 'done'
            ? <CheckCircle2 size={14} aria-hidden="true" className="opt-job-toast-icon" />
            : <AlertTriangle size={14} aria-hidden="true" className="opt-job-toast-icon" />}
          <span className="opt-job-toast-text">{toast.message}</span>
          {toast.kind === 'done' && (
            <Link to={`/build/${encodeURIComponent(toast.buildId)}/optimize`} className="btn btn-sm btn-primary opt-job-toast-open">
              Open results
            </Link>
          )}
          <button type="button" className="opt-job-x" aria-label="Dismiss notification" title="Dismiss" onClick={onDismissToast}>
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
