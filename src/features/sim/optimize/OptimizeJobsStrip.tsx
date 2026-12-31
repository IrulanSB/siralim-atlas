import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { useOptimizeJobs } from '../../../lib/optimizeJobs';
import { parseNumbersTab, readSearchParam } from '../replay/urlState';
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

/** Shell host for the fixed job toast on every route except the Numbers Optimize sub-tab. */
export function OptimizeJobToastHost() {
  const { toast, dismissToast } = useOptimizeJobs();
  const { pathname, search } = useLocation();
  if (!toast || isOptimizeWorkspaceRoute(pathname, search)) return null;
  return <OptimizeJobToastView toast={toast} onDismiss={dismissToast} />;
}
