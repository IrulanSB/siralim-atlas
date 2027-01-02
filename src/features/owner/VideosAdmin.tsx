import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import {
  AlertTriangle, CheckCircle2, Clock3, ExternalLink, Film, Pencil, Plus, RefreshCw, Trash2,
} from 'lucide-react';
import { InfoTip } from '../../components/InfoTip';
import { Modal } from '../../components/ui';
import { formatDateTime } from '../../lib/format';
import {
  VIDEO_CATEGORIES, VIDEO_CATEGORY_LABEL, VIDEO_FLAG_REASONS,
  formatVideoDate, formatVideoDuration, youtubePlaylistUrl, youtubeThumbnailUrl, youtubeWatchUrl,
  type AdminVideo, type CommunityVideoSeries, type VideoFlag,
} from '../../lib/videos';
import {
  buildOwnerVideoPayload, buildOwnerVideoSeriesPayload, createOwnerVideo, createOwnerVideoSeries,
  deleteOwnerVideo, deleteOwnerVideoSeries, emptyOwnerVideoForm, emptyOwnerVideoSeriesForm,
  fetchOwnerVideoSeries, fetchOwnerVideos, ownerVideoFormFromVideo, ownerVideoSeriesFormFromSeries,
  resolveOwnerVideoFlag, updateOwnerVideo, updateOwnerVideoSeries,
  type OwnerVideoFormInput, type OwnerVideoSeriesFormInput,
} from './ownerApi';

export interface VideosAdminProps {
  apiBase: string;
  token: string;
  /** Bumped by the Owner console Refresh button to reload the list. */
  refreshKey?: number;
  onUnauthorized: (message?: string) => void;
}

interface ConfirmRequest {
  title: string;
  lines: string[];
  confirmLabel: string;
  danger?: boolean;
  run: () => Promise<void>;
}

// ---------------------------------------------------------------------------
// Layout styles (owner.css tokens; 390px-safe wrapping)
// ---------------------------------------------------------------------------

const rootStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 };
const toolbarStyle: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0,
};
const toolbarTitleStyle: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 8px', minWidth: 0, flex: '1 1 200px',
};
const toolbarHeadingStyle: CSSProperties = { margin: 0, fontSize: 14, fontFamily: 'var(--font-display)' };
const toolbarActionsStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' };
const formPanelStyle: CSSProperties = {
  padding: '10px 11px', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0,
};
const formStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 };
const formGridStyle: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 8, minWidth: 0,
};
const fullRowStyle: CSSProperties = { gridColumn: '1 / -1', minWidth: 0 };
const labelRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, flexWrap: 'wrap' };
const durationRowStyle: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 6, minWidth: 0,
};
const fieldErrorStyle: CSSProperties = { color: '#f0b7ad', fontSize: 11, lineHeight: 1.35 };
const listStyle: CSSProperties = {
  listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0,
};
const cardStyle: CSSProperties = {
  padding: '10px 11px', display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0,
};
const cardMainStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 10, minWidth: 0 };
const thumbLinkStyle: CSSProperties = {
  display: 'block', flex: '0 0 160px', maxWidth: '100%', aspectRatio: '16 / 9',
  borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', background: 'var(--bg-deep)', overflow: 'hidden',
};
const thumbImgStyle: CSSProperties = { display: 'block', width: '100%', height: '100%', objectFit: 'cover' };
const thumbFallbackStyle: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', color: 'var(--muted)',
};
const cardInfoStyle: CSSProperties = {
  flex: '1 1 240px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4,
};
const titleRowStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, minWidth: 0 };
const titleStyle: CSSProperties = {
  margin: 0, fontSize: 14, fontFamily: 'var(--font-display)', overflowWrap: 'anywhere', minWidth: 0,
};
const descStyle: CSSProperties = {
  margin: 0, fontSize: 12, color: 'var(--ink-soft)', lineHeight: 1.4, whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
};
const actionsRowStyle: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 2,
};
const linkStyle: CSSProperties = {
  color: 'var(--gold-bright)', overflowWrap: 'anywhere', display: 'inline-flex', alignItems: 'center', gap: 4,
};
const lockedLinkRowStyle: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, minWidth: 0,
};
const flagsBoxStyle: CSSProperties = {
  borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0,
};
const flagListStyle: CSSProperties = {
  listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0,
};
const flagItemStyle: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 6,
  padding: '6px 8px', background: 'var(--bg-inset)', border: '1px solid var(--border)',
  borderRadius: 'var(--radius-sm)', minWidth: 0,
};
const flagBodyStyle: CSSProperties = {
  minWidth: 0, flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 2,
};
const flagMetaStyle: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px', minWidth: 0,
};
const flagNoteStyle: CSSProperties = {
  margin: 0, fontSize: 12, color: 'var(--ink-soft)', lineHeight: 1.4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toAdminVideos(rows: unknown): AdminVideo[] {
  if (!Array.isArray(rows)) return [];
  const out: AdminVideo[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const video = raw as AdminVideo;
    if (typeof video.id !== 'string' || !video.id || typeof video.title !== 'string') continue;
    const flags: VideoFlag[] = Array.isArray(video.flags)
      ? video.flags.filter((flag): flag is VideoFlag => Boolean(flag && typeof flag === 'object' && typeof flag.id === 'string'))
      : [];
    out.push({ ...video, flags });
  }
  return out;
}

function flagReasonLabel(reason: unknown): string {
  const key = typeof reason === 'string' ? reason.trim() : '';
  if (!key) return 'Flagged';
  return VIDEO_FLAG_REASONS.find((entry) => entry.id === key)?.label ?? key;
}

function formatFlagDate(createdAt: unknown): string {
  let ms = Number.NaN;
  if (typeof createdAt === 'number' && Number.isFinite(createdAt)) ms = createdAt;
  else if (typeof createdAt === 'string' && createdAt.trim()) ms = Date.parse(createdAt);
  if (!Number.isFinite(ms)) return '—';
  return formatDateTime(new Date(ms).toISOString());
}

const FIELD_ALIASES: Record<string, string> = {
  url: 'youtubeUrl',
  youtubeUrl: 'youtubeUrl',
  youtube_url: 'youtubeUrl',
  videoId: 'youtubeUrl',
  id: 'youtubeUrl',
  duration: 'durationSeconds',
  durationSeconds: 'durationSeconds',
  duration_seconds: 'durationSeconds',
  recorded_on: 'recordedOn',
  recordedDate: 'recordedOn',
  creator_url: 'creatorUrl',
};

const SERIES_FIELD_ALIASES: Record<string, string> = {
  ...FIELD_ALIASES,
  playlistUrl: 'youtubeUrl',
  playlist_url: 'youtubeUrl',
  playlistId: 'youtubeUrl',
  playlist_id: 'youtubeUrl',
  video_count: 'videoCount',
  videoCount: 'videoCount',
  thumbnailVideoId: 'thumbnailVideoId',
  thumbnail_video_id: 'thumbnailVideoId',
};

function mapServerFieldErrors(
  raw: Record<string, string>,
  aliases: Record<string, string> = FIELD_ALIASES,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string' || !value.trim()) continue;
    out[aliases[key] ?? key] = value;
  }
  return out;
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return <span id={id} style={fieldErrorStyle} role="alert">{message}</span>;
}

function VideoThumbnail({ video }: { video: AdminVideo }) {
  const [failed, setFailed] = useState(false);
  return (
    <a
      style={thumbLinkStyle}
      href={youtubeWatchUrl(video.id)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open “${video.title}” on YouTube`}
    >
      {failed ? (
        <span style={thumbFallbackStyle}><Film size={22} aria-hidden="true" /></span>
      ) : (
        <img
          style={thumbImgStyle}
          src={youtubeThumbnailUrl(video.id)}
          alt={`${video.title} thumbnail`}
          loading="lazy"
          width={160}
          height={90}
          onError={() => setFailed(true)}
        />
      )}
    </a>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function VideosAdmin({ apiBase, token, refreshKey = 0, onUnauthorized }: VideosAdminProps) {
  const [videos, setVideos] = useState<AdminVideo[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<OwnerVideoFormInput>(emptyOwnerVideoForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadSeq = useRef(0);
  const mountedRef = useRef(true);
  const formRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const loadVideos = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setLoadError(null);
    const res = await fetchOwnerVideos(apiBase, token);
    if (seq !== loadSeq.current || !mountedRef.current) return;
    setLoading(false);
    if (res.ok) {
      setVideos(toAdminVideos(res.data.videos));
      return;
    }
    if (res.status === 401) {
      onUnauthorized('Token not accepted. Try again.');
      return;
    }
    setLoadError(res.message);
  }, [apiBase, token, onUnauthorized]);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos, refreshKey]);

  useEffect(() => {
    if (!formMode) return;
    const node = formRef.current;
    if (node && typeof node.scrollIntoView === 'function') {
      try { node.scrollIntoView({ block: 'nearest' }); } catch { /* ignore */ }
    }
  }, [formMode, editingId]);

  const editingVideo = useMemo(() => {
    if (!editingId || !videos) return null;
    return videos.find((video) => video.id === editingId) ?? null;
  }, [editingId, videos]);

  const totalFlags = useMemo(
    () => (videos ?? []).reduce((sum, video) => sum + (Array.isArray(video.flags) ? video.flags.length : 0), 0),
    [videos],
  );

  const setFormField = (field: keyof OwnerVideoFormInput, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      if (field === 'durationMinutes' || field === 'durationSeconds') delete next.durationSeconds;
      return next;
    });
  };

  const startCreate = () => {
    setFormMode('create');
    setEditingId(null);
    setForm(emptyOwnerVideoForm());
    setFieldErrors({});
    setFormError(null);
    setNotice(null);
    setActionError(null);
  };

  const startEdit = (video: AdminVideo) => {
    setFormMode('edit');
    setEditingId(video.id);
    setForm(ownerVideoFormFromVideo(video));
    setFieldErrors({});
    setFormError(null);
    setNotice(null);
    setActionError(null);
  };

  const cancelForm = () => {
    if (saving) return;
    setFormMode(null);
    setEditingId(null);
    setForm(emptyOwnerVideoForm());
    setFieldErrors({});
    setFormError(null);
  };

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving || !formMode) return;
    const mode = formMode;
    const built = buildOwnerVideoPayload(form, { mode });
    if (!built.ok) {
      setFieldErrors(built.errors);
      setFormError('Check the highlighted fields.');
      return;
    }
    setFieldErrors({});
    setFormError(null);
    setSaving(true);
    setNotice(null);
    setActionError(null);
    const res = mode === 'edit' && editingId
      ? await updateOwnerVideo(apiBase, token, editingId, built.payload)
      : await createOwnerVideo(apiBase, token, built.payload);
    if (!mountedRef.current) return;
    if (!res.ok) {
      setSaving(false);
      if (res.status === 401) {
        onUnauthorized('Token not accepted. Try again.');
        return;
      }
      if (res.fieldErrors) setFieldErrors(mapServerFieldErrors(res.fieldErrors));
      setFormError(res.message);
      return;
    }
    const saved = res.data.video;
    const savedTitle = typeof saved?.title === 'string' && saved.title.trim()
      ? saved.title.trim()
      : (typeof built.payload.title === 'string' && built.payload.title ? built.payload.title : 'Video');
    setSaving(false);
    setFormMode(null);
    setEditingId(null);
    setForm(emptyOwnerVideoForm());
    setFieldErrors({});
    setFormError(null);
    setNotice({ text: mode === 'edit' ? `Saved “${savedTitle}”.` : `Added “${savedTitle}” to community videos.` });
    await loadVideos();
  };

  const resolveFlag = async (video: AdminVideo, flag: VideoFlag) => {
    if (busyAction) return;
    setBusyAction(`flag:${flag.id}`);
    setActionError(null);
    setNotice(null);
    const res = await resolveOwnerVideoFlag(apiBase, token, flag.id);
    if (!mountedRef.current) return;
    setBusyAction(null);
    if (!res.ok) {
      if (res.status === 401) {
        onUnauthorized('Token not accepted. Try again.');
        return;
      }
      setActionError(res.message);
      return;
    }
    setNotice({ text: `Resolved flag on “${video.title}”.` });
    await loadVideos();
  };

  const runDelete = async (video: AdminVideo) => {
    setBusyAction(`delete:${video.id}`);
    setActionError(null);
    setNotice(null);
    const res = await deleteOwnerVideo(apiBase, token, video.id);
    if (!mountedRef.current) return;
    setBusyAction(null);
    if (!res.ok) {
      if (res.status === 401) {
        onUnauthorized('Token not accepted. Try again.');
        return;
      }
      setActionError(res.message);
      return;
    }
    setNotice({ text: `Deleted “${video.title}”.` });
    if (formMode === 'edit' && editingId === video.id) {
      setFormMode(null);
      setEditingId(null);
      setForm(emptyOwnerVideoForm());
      setFieldErrors({});
      setFormError(null);
    }
    await loadVideos();
  };

  const onDeleteVideo = (video: AdminVideo) => {
    if (busyAction || saving) return;
    setConfirm({
      title: 'Delete this video?',
      lines: [
        `Deletes “${video.title}” by ${video.creator} from community videos.`,
        `YouTube link: ${youtubeWatchUrl(video.id)}`,
        'Cannot be undone.',
      ],
      confirmLabel: 'Delete video',
      danger: true,
      run: () => runDelete(video),
    });
  };

  const meta = videos
    ? `${videos.length} video${videos.length === 1 ? '' : 's'} · ${totalFlags} flag${totalFlags === 1 ? '' : 's'}`
    : '';
  const formOpen = formMode !== null;

  return (
    <main className="owner-videos-workspace" aria-labelledby="owner-videos-title" style={rootStyle}>
      <div style={toolbarStyle}>
        <div style={toolbarTitleStyle}>
          <h2 id="owner-videos-title" style={toolbarHeadingStyle}>Community videos</h2>
          {meta ? <span className="owner-dim owner-mono">{meta}</span> : null}
        </div>
        <div style={toolbarActionsStyle}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={startCreate}
            disabled={saving || formMode === 'create'}
          >
            <Plus size={13} aria-hidden="true" /> Add video
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadVideos()}
            disabled={loading}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>

      {notice ? (
        <div className="owner-banner is-ok" role="status">
          <CheckCircle2 size={14} aria-hidden="true" />
          <span>{notice.text}</span>
          <button type="button" className="owner-banner-close" onClick={() => setNotice(null)} aria-label="Dismiss message">×</button>
        </div>
      ) : null}

      {actionError ? (
        <div className="owner-banner is-error" role="alert">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{actionError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setActionError(null)}>Dismiss</button>
        </div>
      ) : null}

      {loadError && videos !== null ? (
        <div className="owner-banner is-error" role="alert">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{loadError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadVideos()} disabled={loading}>Retry</button>
        </div>
      ) : null}

      {formOpen ? (
        <section
          ref={formRef}
          className="obs-panel owner-video-form"
          aria-label={formMode === 'edit' ? 'Edit video' : 'Add video'}
          style={formPanelStyle}
        >
          <div className="owner-section-head">
            <h3>{formMode === 'edit' ? 'Edit video' : 'Add video'}</h3>
            <span className="owner-dim">
              {formMode === 'edit'
                ? 'Changes appear on the public community videos list.'
                : 'Title and creator auto-fill from YouTube when left blank.'}
            </span>
          </div>
          {formError ? (
            <p className="owner-error" role="alert"><AlertTriangle size={13} aria-hidden="true" /> {formError}</p>
          ) : null}
          {saving ? (
            <p className="owner-busy" role="status">
              <RefreshCw size={13} className="spin" aria-hidden="true" /> {formMode === 'edit' ? 'Saving…' : 'Adding…'}
            </p>
          ) : null}
          <form style={formStyle} onSubmit={(event) => void handleSubmit(event)} noValidate>
            <div style={formGridStyle}>
              {formMode === 'edit' ? (
                <div className="owner-field">
                  <span className="owner-field-label">YouTube video</span>
                  {editingVideo ? (
                    <span style={lockedLinkRowStyle}>
                      <a
                        style={linkStyle}
                        href={youtubeWatchUrl(editingVideo.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span className="owner-mono">{youtubeWatchUrl(editingVideo.id)}</span>
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                      <span className="owner-dim">Link is locked when editing.</span>
                    </span>
                  ) : (
                    <span className="owner-dim owner-mono">{editingId ?? ''}</span>
                  )}
                </div>
              ) : (
                <div className="owner-field">
                  <div style={labelRowStyle}>
                    <label className="owner-field-label" htmlFor="owner-video-youtube">YouTube URL</label>
                    <InfoTip
                      content="Paste a youtube.com/watch, youtu.be, shorts, live or embed link, or the 11-character video ID. Siralim Ultimate videos only."
                      label="About YouTube URL"
                    />
                  </div>
                  <input
                    id="owner-video-youtube"
                    className="input"
                    type="url"
                    inputMode="url"
                    value={form.youtubeUrl}
                    onChange={(event) => setFormField('youtubeUrl', event.target.value)}
                    placeholder="https://www.youtube.com/watch?v=…"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={saving}
                    aria-invalid={Boolean(fieldErrors.youtubeUrl)}
                    aria-describedby={fieldErrors.youtubeUrl ? 'owner-video-youtube-error' : undefined}
                  />
                  <FieldError id="owner-video-youtube-error" message={fieldErrors.youtubeUrl} />
                </div>
              )}

              <div className="owner-field">
                <label className="owner-field-label" htmlFor="owner-video-title">Title</label>
                <input
                  id="owner-video-title"
                  className="input"
                  type="text"
                  value={form.title}
                  onChange={(event) => setFormField('title', event.target.value)}
                  placeholder={formMode === 'create' ? 'Auto-filled from YouTube if blank' : 'Video title'}
                  maxLength={120}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.title)}
                  aria-describedby={fieldErrors.title ? 'owner-video-title-error' : undefined}
                />
                <FieldError id="owner-video-title-error" message={fieldErrors.title} />
              </div>

              <div className="owner-field">
                <label className="owner-field-label" htmlFor="owner-video-creator">Creator</label>
                <input
                  id="owner-video-creator"
                  className="input"
                  type="text"
                  value={form.creator}
                  onChange={(event) => setFormField('creator', event.target.value)}
                  placeholder={formMode === 'create' ? 'Auto-filled from YouTube if blank' : 'Creator name'}
                  maxLength={80}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.creator)}
                  aria-describedby={fieldErrors.creator ? 'owner-video-creator-error' : undefined}
                />
                <FieldError id="owner-video-creator-error" message={fieldErrors.creator} />
              </div>

              <div className="owner-field">
                <label className="owner-field-label" htmlFor="owner-video-creator-url">Creator link (optional)</label>
                <input
                  id="owner-video-creator-url"
                  className="input"
                  type="url"
                  inputMode="url"
                  value={form.creatorUrl}
                  onChange={(event) => setFormField('creatorUrl', event.target.value)}
                  placeholder="https://www.youtube.com/@creator"
                  maxLength={300}
                  disabled={saving}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(fieldErrors.creatorUrl)}
                  aria-describedby={fieldErrors.creatorUrl ? 'owner-video-creator-url-error' : undefined}
                />
                <FieldError id="owner-video-creator-url-error" message={fieldErrors.creatorUrl} />
              </div>

              <div className="owner-field">
                <label className="owner-field-label" htmlFor="owner-video-category">Category</label>
                <select
                  id="owner-video-category"
                  className="input"
                  value={form.category}
                  onChange={(event) => setFormField('category', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.category)}
                  aria-describedby={fieldErrors.category ? 'owner-video-category-error' : undefined}
                >
                  <option value="">Choose a category</option>
                  {VIDEO_CATEGORIES.map((category) => (
                    <option key={category.id} value={category.id}>{category.label}</option>
                  ))}
                </select>
                <FieldError id="owner-video-category-error" message={fieldErrors.category} />
              </div>

              <div className="owner-field">
                <div style={labelRowStyle}>
                  <span className="owner-field-label">Duration (optional)</span>
                  <InfoTip
                    content="Enter whole minutes and seconds. Leave both blank when the duration is unknown."
                    label="About duration"
                  />
                </div>
                <div style={durationRowStyle}>
                  <label className="owner-field" htmlFor="owner-video-duration-min">
                    <span className="owner-dim">Minutes</span>
                    <input
                      id="owner-video-duration-min"
                      className="input"
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={form.durationMinutes}
                      onChange={(event) => setFormField('durationMinutes', event.target.value)}
                      placeholder="0"
                      disabled={saving}
                    />
                  </label>
                  <label className="owner-field" htmlFor="owner-video-duration-sec">
                    <span className="owner-dim">Seconds</span>
                    <input
                      id="owner-video-duration-sec"
                      className="input"
                      type="number"
                      min={0}
                      max={59}
                      step={1}
                      inputMode="numeric"
                      value={form.durationSeconds}
                      onChange={(event) => setFormField('durationSeconds', event.target.value)}
                      placeholder="0"
                      disabled={saving}
                      aria-invalid={Boolean(fieldErrors.durationSeconds)}
                      aria-describedby={fieldErrors.durationSeconds ? 'owner-video-duration-error' : undefined}
                    />
                  </label>
                </div>
                <FieldError id="owner-video-duration-error" message={fieldErrors.durationSeconds} />
              </div>

              <div className="owner-field">
                <label className="owner-field-label" htmlFor="owner-video-recorded">Recorded date (optional)</label>
                <input
                  id="owner-video-recorded"
                  className="input"
                  type="date"
                  value={form.recordedOn}
                  onChange={(event) => setFormField('recordedOn', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.recordedOn)}
                  aria-describedby={fieldErrors.recordedOn ? 'owner-video-recorded-error' : undefined}
                />
                <FieldError id="owner-video-recorded-error" message={fieldErrors.recordedOn} />
              </div>

              <div className="owner-field" style={fullRowStyle}>
                <div style={labelRowStyle}>
                  <label className="owner-field-label" htmlFor="owner-video-tags">Tags (optional, comma-separated)</label>
                  <InfoTip
                    content="Up to 12 tags, max 30 characters each. Example: beginner, endgame, farming"
                    label="About tags"
                  />
                </div>
                <input
                  id="owner-video-tags"
                  className="input"
                  type="text"
                  value={form.tags}
                  onChange={(event) => setFormField('tags', event.target.value)}
                  placeholder="beginner, endgame, farming"
                  maxLength={400}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.tags)}
                  aria-describedby={fieldErrors.tags ? 'owner-video-tags-error' : undefined}
                />
                <FieldError id="owner-video-tags-error" message={fieldErrors.tags} />
              </div>

              <div className="owner-field" style={fullRowStyle}>
                <label className="owner-field-label" htmlFor="owner-video-description">Description (optional)</label>
                <textarea
                  id="owner-video-description"
                  className="input"
                  rows={3}
                  value={form.description}
                  onChange={(event) => setFormField('description', event.target.value)}
                  placeholder="What the viewer will learn or see in this video."
                  maxLength={2000}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.description)}
                  aria-describedby={fieldErrors.description ? 'owner-video-description-error' : undefined}
                />
                <FieldError id="owner-video-description-error" message={fieldErrors.description} />
              </div>
            </div>
            <div className="owner-action-buttons">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {formMode === 'edit'
                  ? <CheckCircle2 size={14} aria-hidden="true" />
                  : <Plus size={14} aria-hidden="true" />}
                {saving
                  ? (formMode === 'edit' ? 'Saving…' : 'Adding…')
                  : (formMode === 'edit' ? 'Save changes' : 'Add video')}
              </button>
              <button type="button" className="btn btn-secondary" onClick={cancelForm} disabled={saving}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {videos === null ? (
        loadError && !loading ? (
          <div className="owner-state-card obs-panel is-error" role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <strong>Could not load community videos</strong>
              <p>{loadError}</p>
              <div className="owner-state-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void loadVideos()}>Retry</button>
              </div>
            </div>
          </div>
        ) : (
          <div className="owner-state-card obs-panel" role="status">
            <Clock3 size={18} aria-hidden="true" />
            <div><strong>Loading community videos…</strong></div>
          </div>
        )
      ) : videos.length === 0 ? (
        <div className="owner-state-card obs-panel" role="status">
          <Film size={18} aria-hidden="true" />
          <div>
            <strong>No community videos yet</strong>
            <p>Add a YouTube link to feature a Siralim Ultimate community video.</p>
            <div className="owner-state-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={startCreate} disabled={saving}>
                <Plus size={13} aria-hidden="true" /> Add video
              </button>
            </div>
          </div>
        </div>
      ) : (
        <ul style={listStyle} aria-label="Community videos">
          {videos.map((video) => {
            const flags = Array.isArray(video.flags) ? video.flags : [];
            const categoryLabel = VIDEO_CATEGORY_LABEL[video.category] ?? video.category;
            const recorded = formatVideoDate(video.recordedOn);
            const duration = formatVideoDuration(video.durationSeconds);
            const tags = Array.isArray(video.tags) ? video.tags : [];
            const deleting = busyAction === `delete:${video.id}`;
            return (
              <li key={video.id} className="obs-panel owner-video-card" style={cardStyle}>
                <div style={cardMainStyle}>
                  <VideoThumbnail video={video} />
                  <div style={cardInfoStyle}>
                    <div style={titleRowStyle}>
                      <h3 style={titleStyle}>{video.title}</h3>
                      <span className="owner-chip">{categoryLabel}</span>
                      {flags.length > 0 ? <span className="owner-pill is-red">Flagged {flags.length}</span> : null}
                    </div>
                    <div className="owner-card-meta">
                      {video.creatorUrl ? (
                        <a style={linkStyle} href={video.creatorUrl} target="_blank" rel="noopener noreferrer">
                          {video.creator}
                        </a>
                      ) : (
                        <span>{video.creator}</span>
                      )}
                      {recorded ? <span>Recorded {recorded}</span> : null}
                      {duration ? <span>Duration {duration}</span> : null}
                      <span className="owner-mono">{youtubeWatchUrl(video.id)}</span>
                    </div>
                    {video.description ? <p style={descStyle}>{video.description}</p> : null}
                    {tags.length > 0 ? (
                      <div className="owner-chips">
                        {tags.map((tag) => <span key={tag} className="owner-chip">{tag}</span>)}
                      </div>
                    ) : null}
                    <div style={actionsRowStyle}>
                      <a
                        className="btn btn-secondary btn-sm"
                        href={youtubeWatchUrl(video.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink size={12} aria-hidden="true" /> Open on YouTube
                      </a>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => startEdit(video)}
                        disabled={Boolean(busyAction) || saving}
                        aria-label={`Edit ${video.title}`}
                      >
                        <Pencil size={12} aria-hidden="true" /> Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => onDeleteVideo(video)}
                        disabled={Boolean(busyAction) || saving}
                        aria-label={`Delete ${video.title}`}
                      >
                        <Trash2 size={12} aria-hidden="true" /> {deleting ? 'Deleting…' : 'Delete'}
                      </button>
                    </div>
                  </div>
                </div>
                {flags.length > 0 ? (
                  <div style={flagsBoxStyle}>
                    <div className="owner-section-head">
                      <span className="owner-admin-label">Viewer flags · {flags.length}</span>
                      <span className="owner-dim">Resolve removes the flag from this list.</span>
                    </div>
                    <ul style={flagListStyle} aria-label={`Flags on ${video.title}`}>
                      {flags.map((flag) => {
                        const flagBusy = busyAction === `flag:${flag.id}`;
                        const accountName = typeof flag.accountName === 'string' ? flag.accountName.trim() : '';
                        const accountId = typeof flag.accountId === 'string' ? flag.accountId.trim() : '';
                        const account = accountName && accountId
                          ? `${accountName} (${accountId})`
                          : accountName || accountId || 'Unknown account';
                        return (
                          <li key={flag.id} style={flagItemStyle}>
                            <div style={flagBodyStyle}>
                              <div style={flagMetaStyle}>
                                <span className="owner-chip is-reason">{flagReasonLabel(flag.reason)}</span>
                                <span className="owner-mono owner-break">{account}</span>
                                <span className="owner-dim">{formatFlagDate(flag.createdAt)}</span>
                              </div>
                              {flag.note ? <p style={flagNoteStyle}>{flag.note}</p> : null}
                            </div>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => void resolveFlag(video, flag)}
                              disabled={Boolean(busyAction)}
                              aria-label={`Resolve flag on ${video.title}`}
                            >
                              <CheckCircle2 size={12} aria-hidden="true" /> {flagBusy ? 'Resolving…' : 'Resolve'}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <VideoSeriesAdmin
        apiBase={apiBase}
        token={token}
        refreshKey={refreshKey}
        onUnauthorized={onUnauthorized}
      />

      <Modal
        open={confirm !== null}
        onClose={() => { if (!busyAction) setConfirm(null); }}
        title={confirm?.title}
        size="sm"
        footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirm(null)} disabled={Boolean(busyAction)}>
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${confirm?.danger ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => {
                const request = confirm;
                if (!request) return;
                setConfirm(null);
                void request.run();
              }}
              disabled={Boolean(busyAction)}
            >
              {confirm?.confirmLabel || 'Confirm'}
            </button>
          </>
        )}
      >
        <div className="owner-confirm-body">
          {(confirm?.lines ?? []).map((line, i) => <p key={i}>{line}</p>)}
        </div>
      </Modal>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Video series admin section (owner-curated YouTube playlists)
// ---------------------------------------------------------------------------

function SeriesThumbnail({ series }: { series: CommunityVideoSeries }) {
  const [failed, setFailed] = useState(false);
  const thumbnailId = series.thumbnailVideoId;
  return (
    <a
      style={thumbLinkStyle}
      href={youtubePlaylistUrl(series.id)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open “${series.title}” playlist on YouTube`}
    >
      {failed || !thumbnailId ? (
        <span style={thumbFallbackStyle}><Film size={22} aria-hidden="true" /></span>
      ) : (
        <img
          style={thumbImgStyle}
          src={youtubeThumbnailUrl(thumbnailId)}
          alt={`${series.title} thumbnail`}
          loading="lazy"
          width={160}
          height={90}
          onError={() => setFailed(true)}
        />
      )}
    </a>
  );
}

function seriesCountLabel(series: CommunityVideoSeries): string {
  const count = series.videoCount;
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) return 'Count unknown';
  const n = Math.floor(count);
  return `${n.toLocaleString('en-US')} video${n === 1 ? '' : 's'}`;
}

function VideoSeriesAdmin({ apiBase, token, refreshKey = 0, onUnauthorized }: VideosAdminProps) {
  const [series, setSeries] = useState<CommunityVideoSeries[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<OwnerVideoSeriesFormInput>(emptyOwnerVideoSeriesForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadSeq = useRef(0);
  const mountedRef = useRef(true);
  const formRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const loadSeries = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    setLoadError(null);
    const res = await fetchOwnerVideoSeries(apiBase, token);
    if (seq !== loadSeq.current || !mountedRef.current) return;
    setLoading(false);
    if (res.ok) {
      setSeries(res.data.series);
      return;
    }
    if (res.status === 401) {
      onUnauthorized('Token not accepted. Try again.');
      return;
    }
    setLoadError(res.message);
  }, [apiBase, token, onUnauthorized]);

  useEffect(() => {
    void loadSeries();
  }, [loadSeries, refreshKey]);

  useEffect(() => {
    if (!formMode) return;
    const node = formRef.current;
    if (node && typeof node.scrollIntoView === 'function') {
      try { node.scrollIntoView({ block: 'nearest' }); } catch { /* ignore */ }
    }
  }, [formMode, editingId]);

  const editingSeries = useMemo(() => {
    if (!editingId || !series) return null;
    return series.find((entry) => entry.id === editingId) ?? null;
  }, [editingId, series]);

  const setFormField = (field: keyof OwnerVideoSeriesFormInput, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      if (field === 'youtubeUrl' && next.playlistId) delete next.playlistId;
      return next;
    });
  };

  const startCreate = () => {
    setFormMode('create');
    setEditingId(null);
    setForm(emptyOwnerVideoSeriesForm());
    setFieldErrors({});
    setFormError(null);
    setNotice(null);
    setActionError(null);
  };

  const startEdit = (entry: CommunityVideoSeries) => {
    setFormMode('edit');
    setEditingId(entry.id);
    setForm(ownerVideoSeriesFormFromSeries(entry));
    setFieldErrors({});
    setFormError(null);
    setNotice(null);
    setActionError(null);
  };

  const cancelForm = () => {
    if (saving) return;
    setFormMode(null);
    setEditingId(null);
    setForm(emptyOwnerVideoSeriesForm());
    setFieldErrors({});
    setFormError(null);
  };

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving || !formMode) return;
    const mode = formMode;
    const built = buildOwnerVideoSeriesPayload(form, { mode });
    if (!built.ok) {
      setFieldErrors(built.errors);
      setFormError('Check the highlighted fields.');
      return;
    }
    setFieldErrors({});
    setFormError(null);
    setSaving(true);
    setNotice(null);
    setActionError(null);
    const res = mode === 'edit' && editingId
      ? await updateOwnerVideoSeries(apiBase, token, editingId, built.payload)
      : await createOwnerVideoSeries(apiBase, token, built.payload);
    if (!mountedRef.current) return;
    if (!res.ok) {
      setSaving(false);
      if (res.status === 401) {
        onUnauthorized('Token not accepted. Try again.');
        return;
      }
      if (res.fieldErrors) setFieldErrors(mapServerFieldErrors(res.fieldErrors, SERIES_FIELD_ALIASES));
      setFormError(res.message);
      return;
    }
    const savedTitle = typeof res.data.series?.title === 'string' && res.data.series.title.trim()
      ? res.data.series.title.trim()
      : (typeof built.payload.title === 'string' && built.payload.title ? built.payload.title : 'Series');
    setSaving(false);
    setFormMode(null);
    setEditingId(null);
    setForm(emptyOwnerVideoSeriesForm());
    setFieldErrors({});
    setFormError(null);
    setNotice({ text: mode === 'edit' ? `Saved “${savedTitle}”.` : `Added “${savedTitle}” to video series.` });
    await loadSeries();
  };

  const runDelete = async (entry: CommunityVideoSeries) => {
    setBusyAction(`series-delete:${entry.id}`);
    setActionError(null);
    setNotice(null);
    const res = await deleteOwnerVideoSeries(apiBase, token, entry.id);
    if (!mountedRef.current) return;
    setBusyAction(null);
    if (!res.ok) {
      if (res.status === 401) {
        onUnauthorized('Token not accepted. Try again.');
        return;
      }
      setActionError(res.message);
      return;
    }
    setNotice({ text: `Deleted “${entry.title}”.` });
    if (formMode === 'edit' && editingId === entry.id) {
      setFormMode(null);
      setEditingId(null);
      setForm(emptyOwnerVideoSeriesForm());
      setFieldErrors({});
      setFormError(null);
    }
    await loadSeries();
  };

  const onDeleteSeries = (entry: CommunityVideoSeries) => {
    if (busyAction || saving) return;
    setConfirm({
      title: 'Delete this series?',
      lines: [
        `Deletes “${entry.title}” by ${entry.creator} from video series.`,
        `YouTube playlist: ${youtubePlaylistUrl(entry.id)}`,
        'Cannot be undone.',
      ],
      confirmLabel: 'Delete series',
      danger: true,
      run: () => runDelete(entry),
    });
  };

  const formOpen = formMode !== null;
  const meta = series ? `${series.length} series` : '';

  return (
    <section
      className="owner-video-series"
      aria-labelledby="owner-video-series-title"
      style={{ ...rootStyle, marginTop: 12 }}
    >
      <div style={toolbarStyle}>
        <div style={toolbarTitleStyle}>
          <h2 id="owner-video-series-title" style={toolbarHeadingStyle}>Video series</h2>
          {meta ? <span className="owner-dim owner-mono">{meta}</span> : null}
        </div>
        <div style={toolbarActionsStyle}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={startCreate}
            disabled={saving || formMode === 'create'}
          >
            <Plus size={13} aria-hidden="true" /> Add series
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadSeries()}
            disabled={loading}
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>

      {notice ? (
        <div className="owner-banner is-ok" role="status">
          <CheckCircle2 size={14} aria-hidden="true" />
          <span>{notice.text}</span>
          <button type="button" className="owner-banner-close" onClick={() => setNotice(null)} aria-label="Dismiss message">×</button>
        </div>
      ) : null}

      {actionError ? (
        <div className="owner-banner is-error" role="alert">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{actionError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setActionError(null)}>Dismiss</button>
        </div>
      ) : null}

      {loadError && series !== null ? (
        <div className="owner-banner is-error" role="alert">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{loadError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadSeries()} disabled={loading}>Retry</button>
        </div>
      ) : null}

      {formOpen ? (
        <section
          ref={formRef}
          className="obs-panel owner-video-form"
          aria-label={formMode === 'edit' ? 'Edit series' : 'Add series'}
          style={formPanelStyle}
        >
          <div className="owner-section-head">
            <h3>{formMode === 'edit' ? 'Edit series' : 'Add series'}</h3>
            <span className="owner-dim">
              {formMode === 'edit'
                ? 'Changes appear on the public video series list.'
                : 'Title and creator auto-fill from YouTube when left blank.'}
            </span>
          </div>
          {formError ? (
            <p className="owner-error" role="alert"><AlertTriangle size={13} aria-hidden="true" /> {formError}</p>
          ) : null}
          {saving ? (
            <p className="owner-busy" role="status">
              <RefreshCw size={13} className="spin" aria-hidden="true" /> {formMode === 'edit' ? 'Saving…' : 'Adding…'}
            </p>
          ) : null}
          <form style={formStyle} onSubmit={(event) => void handleSubmit(event)} noValidate>
            <div style={formGridStyle}>
              {formMode === 'edit' ? (
                <div className="owner-field">
                  <span className="owner-field-label">YouTube playlist</span>
                  {editingSeries ? (
                    <span style={lockedLinkRowStyle}>
                      <a
                        style={linkStyle}
                        href={youtubePlaylistUrl(editingSeries.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span className="owner-mono">{youtubePlaylistUrl(editingSeries.id)}</span>
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                      <span className="owner-dim">Link is locked when editing.</span>
                    </span>
                  ) : (
                    <span className="owner-dim owner-mono">{editingId ?? ''}</span>
                  )}
                </div>
              ) : (
                <div className="owner-field">
                  <div style={labelRowStyle}>
                    <label className="owner-field-label" htmlFor="owner-series-youtube">YouTube playlist URL</label>
                    <InfoTip
                      content="Paste a youtube.com/playlist?list=… link or the playlist ID. Siralim Ultimate playlists only."
                      label="About YouTube playlist URL"
                    />
                  </div>
                  <input
                    id="owner-series-youtube"
                    className="input"
                    type="url"
                    inputMode="url"
                    value={form.youtubeUrl}
                    onChange={(event) => setFormField('youtubeUrl', event.target.value)}
                    placeholder="https://www.youtube.com/playlist?list=…"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={saving}
                    aria-invalid={Boolean(fieldErrors.youtubeUrl)}
                    aria-describedby={fieldErrors.youtubeUrl ? 'owner-series-youtube-error' : undefined}
                  />
                  <FieldError id="owner-series-youtube-error" message={fieldErrors.youtubeUrl} />
                </div>
              )}

              <div className="owner-field">
                <label className="owner-field-label" htmlFor="owner-series-title">Title</label>
                <input
                  id="owner-series-title"
                  className="input"
                  type="text"
                  value={form.title}
                  onChange={(event) => setFormField('title', event.target.value)}
                  placeholder={formMode === 'create' ? 'Auto-filled from YouTube if blank' : 'Series title'}
                  maxLength={200}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.title)}
                  aria-describedby={fieldErrors.title ? 'owner-series-title-error' : undefined}
                />
                <FieldError id="owner-series-title-error" message={fieldErrors.title} />
              </div>

              <div className="owner-field">
                <label className="owner-field-label" htmlFor="owner-series-creator">Creator</label>
                <input
                  id="owner-series-creator"
                  className="input"
                  type="text"
                  value={form.creator}
                  onChange={(event) => setFormField('creator', event.target.value)}
                  placeholder={formMode === 'create' ? 'Auto-filled from YouTube if blank' : 'Creator name'}
                  maxLength={100}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.creator)}
                  aria-describedby={fieldErrors.creator ? 'owner-series-creator-error' : undefined}
                />
                <FieldError id="owner-series-creator-error" message={fieldErrors.creator} />
              </div>

              <div className="owner-field">
                <label className="owner-field-label" htmlFor="owner-series-creator-url">Creator link (optional)</label>
                <input
                  id="owner-series-creator-url"
                  className="input"
                  type="url"
                  inputMode="url"
                  value={form.creatorUrl}
                  onChange={(event) => setFormField('creatorUrl', event.target.value)}
                  placeholder="https://www.youtube.com/@creator"
                  maxLength={300}
                  disabled={saving}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(fieldErrors.creatorUrl)}
                  aria-describedby={fieldErrors.creatorUrl ? 'owner-series-creator-url-error' : undefined}
                />
                <FieldError id="owner-series-creator-url-error" message={fieldErrors.creatorUrl} />
              </div>

              <div className="owner-field">
                <label className="owner-field-label" htmlFor="owner-series-category">Category</label>
                <select
                  id="owner-series-category"
                  className="input"
                  value={form.category}
                  onChange={(event) => setFormField('category', event.target.value)}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.category)}
                  aria-describedby={fieldErrors.category ? 'owner-series-category-error' : undefined}
                >
                  <option value="">Choose a category</option>
                  {VIDEO_CATEGORIES.map((category) => (
                    <option key={category.id} value={category.id}>{category.label}</option>
                  ))}
                </select>
                <FieldError id="owner-series-category-error" message={fieldErrors.category} />
              </div>

              <div className="owner-field">
                <div style={labelRowStyle}>
                  <label className="owner-field-label" htmlFor="owner-series-count">Video count (optional)</label>
                  <InfoTip
                    content="Whole number of videos in the playlist. Leave blank when the count is unknown."
                    label="About video count"
                  />
                </div>
                <input
                  id="owner-series-count"
                  className="input"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={form.videoCount}
                  onChange={(event) => setFormField('videoCount', event.target.value)}
                  placeholder="e.g. 663"
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.videoCount)}
                  aria-describedby={fieldErrors.videoCount ? 'owner-series-count-error' : undefined}
                />
                <FieldError id="owner-series-count-error" message={fieldErrors.videoCount} />
              </div>

              <div className="owner-field">
                <div style={labelRowStyle}>
                  <label className="owner-field-label" htmlFor="owner-series-thumb">Thumbnail video ID (optional)</label>
                  <InfoTip
                    content="11-character YouTube video ID used for the series thumbnail. Leave blank for a placeholder."
                    label="About thumbnail video ID"
                  />
                </div>
                <input
                  id="owner-series-thumb"
                  className="input"
                  type="text"
                  value={form.thumbnailVideoId}
                  onChange={(event) => setFormField('thumbnailVideoId', event.target.value)}
                  placeholder="e.g. zp7FOENlm0g"
                  maxLength={11}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.thumbnailVideoId)}
                  aria-describedby={fieldErrors.thumbnailVideoId ? 'owner-series-thumb-error' : undefined}
                />
                <FieldError id="owner-series-thumb-error" message={fieldErrors.thumbnailVideoId} />
              </div>

              <div className="owner-field" style={fullRowStyle}>
                <label className="owner-field-label" htmlFor="owner-series-description">Description (optional)</label>
                <textarea
                  id="owner-series-description"
                  className="input"
                  rows={3}
                  value={form.description}
                  onChange={(event) => setFormField('description', event.target.value)}
                  placeholder="What the series covers."
                  maxLength={2000}
                  disabled={saving}
                  aria-invalid={Boolean(fieldErrors.description)}
                  aria-describedby={fieldErrors.description ? 'owner-series-description-error' : undefined}
                />
                <FieldError id="owner-series-description-error" message={fieldErrors.description} />
              </div>
            </div>
            <div className="owner-action-buttons">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {formMode === 'edit'
                  ? <CheckCircle2 size={14} aria-hidden="true" />
                  : <Plus size={14} aria-hidden="true" />}
                {saving
                  ? (formMode === 'edit' ? 'Saving…' : 'Adding…')
                  : (formMode === 'edit' ? 'Save changes' : 'Add series')}
              </button>
              <button type="button" className="btn btn-secondary" onClick={cancelForm} disabled={saving}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {series === null ? (
        loadError && !loading ? (
          <div className="owner-state-card obs-panel is-error" role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <strong>Could not load video series</strong>
              <p>{loadError}</p>
              <div className="owner-state-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void loadSeries()}>Retry</button>
              </div>
            </div>
          </div>
        ) : (
          <div className="owner-state-card obs-panel" role="status">
            <Clock3 size={18} aria-hidden="true" />
            <div><strong>Loading video series…</strong></div>
          </div>
        )
      ) : series.length === 0 ? (
        <div className="owner-state-card obs-panel" role="status">
          <Film size={18} aria-hidden="true" />
          <div>
            <strong>No video series yet</strong>
            <p>Add a YouTube playlist to group long-running Siralim Ultimate series.</p>
            <div className="owner-state-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={startCreate} disabled={saving}>
                <Plus size={13} aria-hidden="true" /> Add series
              </button>
            </div>
          </div>
        </div>
      ) : (
        <ul style={listStyle} aria-label="Video series">
          {series.map((entry) => {
            const categoryLabel = VIDEO_CATEGORY_LABEL[entry.category] ?? entry.category;
            const deleting = busyAction === `series-delete:${entry.id}`;
            return (
              <li key={entry.id} className="obs-panel owner-video-card" style={cardStyle}>
                <div style={cardMainStyle}>
                  <SeriesThumbnail series={entry} />
                  <div style={cardInfoStyle}>
                    <div style={titleRowStyle}>
                      <h3 style={titleStyle}>{entry.title}</h3>
                      <span className="owner-chip">{categoryLabel}</span>
                      <span className="owner-chip">{seriesCountLabel(entry)}</span>
                    </div>
                    <div className="owner-card-meta">
                      {entry.creatorUrl ? (
                        <a style={linkStyle} href={entry.creatorUrl} target="_blank" rel="noopener noreferrer">
                          {entry.creator}
                        </a>
                      ) : (
                        <span>{entry.creator}</span>
                      )}
                      <span className="owner-mono">{youtubePlaylistUrl(entry.id)}</span>
                    </div>
                    {entry.description ? <p style={descStyle}>{entry.description}</p> : null}
                    <div style={actionsRowStyle}>
                      <a
                        className="btn btn-secondary btn-sm"
                        href={youtubePlaylistUrl(entry.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink size={12} aria-hidden="true" /> Open on YouTube
                      </a>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => startEdit(entry)}
                        disabled={Boolean(busyAction) || saving}
                        aria-label={`Edit ${entry.title}`}
                      >
                        <Pencil size={12} aria-hidden="true" /> Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => onDeleteSeries(entry)}
                        disabled={Boolean(busyAction) || saving}
                        aria-label={`Delete ${entry.title}`}
                      >
                        <Trash2 size={12} aria-hidden="true" /> {deleting ? 'Deleting…' : 'Delete'}
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={confirm !== null}
        onClose={() => { if (!busyAction) setConfirm(null); }}
        title={confirm?.title}
        size="sm"
        footer={(
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirm(null)} disabled={Boolean(busyAction)}>
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${confirm?.danger ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => {
                const request = confirm;
                if (!request) return;
                setConfirm(null);
                void request.run();
              }}
              disabled={Boolean(busyAction)}
            >
              {confirm?.confirmLabel || 'Confirm'}
            </button>
          </>
        )}
      >
        <div className="owner-confirm-body">
          {(confirm?.lines ?? []).map((line, i) => <p key={i}>{line}</p>)}
        </div>
      </Modal>
    </section>
  );
}
