import { useId, useState, type FormEvent } from 'react';
import { Check, Flag } from 'lucide-react';
import { InfoTip } from '../../components/InfoTip';
import { VIDEO_FLAG_REASONS, flagVideo } from '../../lib/videos';

export interface VideoFlagResult {
  ok: boolean;
  error?: string;
  status?: number;
}

export type VideoFlagFetcher = (videoId: string, reason: string, note?: string) => Promise<VideoFlagResult>;

export function videoFlagErrorMessage(result: VideoFlagResult): string {
  const raw = typeof result.error === 'string' ? result.error.trim() : '';
  if (raw) return raw;
  if (result.status === 401) return 'Sign in again to flag a video.';
  if (result.status === 404) return 'Video not found.';
  if (result.status === 429) return 'Too many flag requests. Try again later.';
  if (typeof result.status === 'number' && result.status >= 500) return 'Service unavailable. Try again shortly.';
  if (result.status === 0) return 'Could not reach the server. Check your connection and try again.';
  return 'Could not flag this video — retry in a moment.';
}

export type SubmitVideoFlagResult = { ok: true } | { ok: false; error: string };

/** Validates the reason and maps the lib result/throw into an inline UI outcome. */
export async function submitVideoFlag(
  videoId: string,
  reason: string,
  note: string,
  fetcher: VideoFlagFetcher = flagVideo,
): Promise<SubmitVideoFlagResult> {
  const cleanReason = reason.trim();
  if (!cleanReason) return { ok: false, error: 'Choose a reason for the flag.' };
  try {
    const result = await fetcher(videoId, cleanReason, note.trim() || undefined);
    if (result.ok) return { ok: true };
    return { ok: false, error: videoFlagErrorMessage(result) };
  } catch {
    return { ok: false, error: 'Could not reach the server. Check your connection and try again.' };
  }
}

export interface VideoFlagFormProps {
  reason: string;
  note: string;
  submitting: boolean;
  done: boolean;
  error: string | null;
  onReasonChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}

export function VideoFlagForm({
  reason, note, submitting, done, error, onReasonChange, onNoteChange, onSubmit, onCancel,
}: VideoFlagFormProps) {
  const reasonId = useId();
  const noteId = useId();

  if (done) {
    return (
      <p className="video-flag-done" role="status" data-video-flag-done>
        <Check size={13} aria-hidden="true" /> Flagged for review
      </p>
    );
  }

  return (
    <form className="video-flag-form" data-video-flag-form onSubmit={onSubmit}>
      <label className="video-flag-label" htmlFor={reasonId}>
        Reason
        <select
          id={reasonId}
          className="select select-sm"
          value={reason}
          onChange={(event) => onReasonChange(event.target.value)}
          disabled={submitting}
          data-video-flag-reason
        >
          {VIDEO_FLAG_REASONS.map((entry) => (
            <option key={entry.id} value={entry.id}>{entry.label}</option>
          ))}
        </select>
      </label>
      <label className="video-flag-label" htmlFor={noteId}>
        Note (optional)
        <textarea
          id={noteId}
          className="input"
          rows={2}
          maxLength={300}
          value={note}
          onChange={(event) => onNoteChange(event.target.value)}
          disabled={submitting}
          placeholder="Optional note for the reviewer"
          data-video-flag-note
        />
      </label>
      {error ? <p className="video-flag-error" role="alert" data-video-flag-error>{error}</p> : null}
      <div className="video-flag-actions">
        <button
          type="submit"
          className="btn btn-sm btn-primary"
          disabled={submitting || !reason}
          data-video-flag-submit
        >
          {submitting ? 'Sending…' : 'Submit flag'}
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={onCancel}
          disabled={submitting}
          data-video-flag-cancel
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

export interface VideoFlagControlProps {
  videoId: string;
  signedIn: boolean;
  fetcher?: VideoFlagFetcher;
  /** Initial form-open state (defaults closed). */
  defaultOpen?: boolean;
}

export function VideoFlagControl({
  videoId, signedIn, fetcher, defaultOpen = false,
}: VideoFlagControlProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [reason, setReason] = useState(VIDEO_FLAG_REASONS[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!signedIn) {
    return (
      <span className="video-flag" data-video-flag="signed-out">
        <button type="button" className="btn btn-sm video-flag-btn" disabled data-video-flag-btn>
          <Flag size={13} aria-hidden="true" /> Flag this video
        </button>
        <InfoTip
          content="Sign in to flag a video for review."
          label="Why can't I flag this video?"
          placement="top"
        />
      </span>
    );
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || done) return;
    setSubmitting(true);
    setError(null);
    const run = fetcher ?? flagVideo;
    void submitVideoFlag(videoId, reason, note, run).then((result) => {
      setSubmitting(false);
      if (result.ok) {
        setDone(true);
        setError(null);
      } else {
        setError(result.error);
      }
    });
  };

  const cancel = () => {
    setOpen(false);
    setError(null);
  };

  if (done) {
    return (
      <div className="video-flag" data-video-flag="done">
        <VideoFlagForm
          reason={reason}
          note={note}
          submitting={false}
          done
          error={null}
          onReasonChange={setReason}
          onNoteChange={setNote}
          onSubmit={submit}
          onCancel={cancel}
        />
      </div>
    );
  }

  return (
    <div className="video-flag" data-video-flag={open ? 'form' : 'signed-in'}>
      {open ? (
        <VideoFlagForm
          reason={reason}
          note={note}
          submitting={submitting}
          done={false}
          error={error}
          onReasonChange={setReason}
          onNoteChange={setNote}
          onSubmit={submit}
          onCancel={cancel}
        />
      ) : (
        <button
          type="button"
          className="btn btn-sm video-flag-btn"
          onClick={() => setOpen(true)}
          data-video-flag-btn
        >
          <Flag size={13} aria-hidden="true" /> Flag this video
        </button>
      )}
    </div>
  );
}
