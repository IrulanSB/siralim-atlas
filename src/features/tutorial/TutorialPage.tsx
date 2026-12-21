import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, ArrowUpRight, BookOpen, Captions, CheckCircle2, Clock, Download, ExternalLink, FileText, Film, Github,
  Library, ListVideo, Play, RotateCcw, VolumeX,
} from 'lucide-react';
import {
  CUT_IDS, EXTERNAL_LINKS, FEATURE_CARDS, MEDIA_DIR, QUICK_START_STEPS, TIMELINE,
  chapterAtTime, clampSeek, downloadsForCut, formatBytes, formatTime, getCut, isCutId, mediaUrl,
  resolveTutorialQuery, tutorialHref, type CutId, type TutorialChapter,
} from './tutorialData';
import './tutorial.css';

function CutCards({ cut, onSelect }: { cut: CutId; onSelect: (next: CutId) => void }) {
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const idx = CUT_IDS.indexOf(cut);
    const nextIdx = e.key === 'ArrowRight' ? (idx + 1) % CUT_IDS.length
      : e.key === 'ArrowLeft' ? (idx - 1 + CUT_IDS.length) % CUT_IDS.length
        : e.key === 'Home' ? 0 : CUT_IDS.length - 1;
    const next = CUT_IDS[nextIdx];
    onSelect(next);
    const el = e.currentTarget.querySelector<HTMLButtonElement>(`#cut-tab-${next}`);
    el?.focus();
  };
  return (
    <div className="tut-cuts" role="tablist" aria-label="Tutorial cuts" onKeyDown={onKeyDown}>
      {CUT_IDS.map((id) => {
        const c = getCut(id);
        const selected = id === cut;
        return (
          <button
            key={id}
            id={`cut-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls="tutorial-player-panel"
            tabIndex={selected ? 0 : -1}
            className={`tut-cut-card${selected ? ' is-active' : ''}`}
            data-cut={id}
            onClick={() => onSelect(id)}
          >
            <span className="tut-cut-icon" aria-hidden="true">{id === 'highlight' ? <Play size={15} /> : <Film size={15} />}</span>
            <span className="tut-cut-copy">
              <span className="tut-cut-title-row">
                <span className="tut-cut-title">{c.label}</span>
                <span className="tut-cut-time"><Clock size={12} aria-hidden="true" /> {c.durationLabel}</span>
              </span>
              <span className="tut-cut-tag">{c.tagline}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function TutorialPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const cutParam = searchParams.get('cut');
  const chapterParam = searchParams.get('chapter');
  const resolved = useMemo(() => resolveTutorialQuery(cutParam, chapterParam), [cutParam, chapterParam]);
  const cut = getCut(resolved.cut);
  const chapters = cut.chapters;
  const videoRef = useRef<HTMLVideoElement>(null);
  const pendingSeekRef = useRef<number | null>(resolved.chapter ? resolved.chapter.start : 0);
  const [activeId, setActiveId] = useState<string>(resolved.chapter?.id ?? chapters[0]?.id ?? '');
  const [transcriptOpen, setTranscriptOpen] = useState(false);

  const activeChapter = useMemo(
    () => chapters.find((c) => c.id === activeId) ?? chapters[0] ?? null,
    [chapters, activeId],
  );

  /** Keep the URL canonical (`?cut=full` / `?cut=highlight&chapter=workbench`). */
  const canonicalQuery = useCallback((nextCut: CutId, nextChapter?: string | null) => {
    const params = new URLSearchParams();
    params.set('cut', nextCut);
    if (nextChapter) params.set('chapter', nextChapter);
    return params;
  }, []);

  // Normalise legacy aliases (e.g. ?cut=tour) and cross-cut chapter deep links.
  useEffect(() => {
    if (isCutId(cutParam) && !resolved.switchedForChapter && (!resolved.chapter || chapterParam === resolved.chapter.id)) return;
    setSearchParams(canonicalQuery(resolved.cut, resolved.chapter?.id ?? null), { replace: true });
  }, [cutParam, chapterParam, resolved, canonicalQuery, setSearchParams]);

  // Deep links and cut switches: remember where the next loaded video should start (paused — never autoplay).
  const lastCutRef = useRef<CutId>(resolved.cut);
  useEffect(() => {
    if (!resolved.chapter) {
      setActiveId(chapters[0]?.id ?? '');
      if (lastCutRef.current !== resolved.cut || pendingSeekRef.current == null) {
        pendingSeekRef.current = 0;
      }
      lastCutRef.current = resolved.cut;
      return;
    }
    setActiveId(resolved.chapter.id);
    pendingSeekRef.current = resolved.chapter.start;
    lastCutRef.current = resolved.cut;
    const video = videoRef.current;
    if (video && video.readyState >= 1) {
      video.currentTime = clampSeek(resolved.chapter.start, video.duration || cut.duration);
      pendingSeekRef.current = null;
    }
  }, [resolved.cut, resolved.chapter, chapters, cut.duration]);

  const applySeek = useCallback((seconds: number, duration: number) => {
    const video = videoRef.current;
    if (!video) return;
    const target = clampSeek(seconds, duration);
    if (video.readyState >= 1) {
      video.currentTime = target;
      pendingSeekRef.current = null;
    } else {
      pendingSeekRef.current = target;
    }
  }, []);

  const selectCut = useCallback((next: CutId) => {
    if (next === resolved.cut) return;
    pendingSeekRef.current = 0;
    setActiveId(getCut(next).chapters[0]?.id ?? '');
    setSearchParams(canonicalQuery(next));
  }, [resolved.cut, canonicalQuery, setSearchParams]);

  const seekToChapter = useCallback((chapter: TutorialChapter, play = true) => {
    const video = videoRef.current;
    setActiveId(chapter.id);
    applySeek(chapter.start, video?.duration || cut.duration);
    if (play && video) {
      void video.play().catch(() => { /* Autoplay can be blocked; the seek still lands. */ });
    }
    setSearchParams(canonicalQuery(cut.id, chapter.id), { replace: true });
  }, [applySeek, canonicalQuery, cut.duration, cut.id, setSearchParams]);

  const seekToTime = useCallback((seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    applySeek(seconds, video.duration || cut.duration);
    void video.play().catch(() => {});
  }, [applySeek, cut.duration]);

  const onLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    const pending = pendingSeekRef.current;
    if (pending != null) {
      video.currentTime = clampSeek(pending, video.duration || cut.duration);
      pendingSeekRef.current = null;
    }
  };

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const ch = chapterAtTime(chapters, video.currentTime);
    if (ch && ch.id !== activeId) setActiveId(ch.id);
  };

  const downloads = downloadsForCut(cut);
  const hasTranscript = cut.transcript.some((s) => s.lines.length > 0);
  const cutHref = (id: CutId) => tutorialHref(id);

  return (
    <div className="tutorial-page">
      <div className="page-wrap">
        <header className="tut-head">
          <div className="tut-head-main">
            <span className="eyebrow">Tutorial · 2 cuts · Music + captions, no voice-over</span>
            <h1>Siralim Atlas Tutorial</h1>
            <p>
              Watch the real app plan, test, print and submit a Siralim Ultimate 2.0 build. Start with the
              four-and-a-half-minute <strong>Feature Tour</strong> or sit through the <strong>Complete Tutorial</strong> — both
              use real Atlas guides and real saved builds, with bold captions and an original music bed.
            </p>
          </div>
          <div className="tut-head-links">
            <a className="btn btn-primary" href={EXTERNAL_LINKS.live.href} target="_blank" rel="noreferrer noopener">
              <ExternalLink size={13} aria-hidden="true" /> Open the live app
            </a>
            <a className="btn" href={EXTERNAL_LINKS.github.href} target="_blank" rel="noreferrer noopener">
              <Github size={13} aria-hidden="true" /> GitHub
            </a>
            <a className="btn btn-ghost" href={EXTERNAL_LINKS.releases.href} target="_blank" rel="noreferrer noopener">
              Releases <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          </div>
        </header>

        <ul className="tut-meta-strip" aria-label="Video facts">
          <li><Captions size={13} aria-hidden="true" /> Bold burned-in captions + soft VTT / SRT</li>
          <li><VolumeX size={13} aria-hidden="true" /> Original music only — no voice narration</li>
          <li><BookOpen size={13} aria-hidden="true" /> 12 Atlas guides · 60 stage snapshots</li>
          <li><RotateCcw size={13} aria-hidden="true" /> No autoplay · chapters seek the player</li>
        </ul>

        <CutCards cut={cut.id} onSelect={selectCut} />

        <div
          className="tut-player-grid"
          id="tutorial-player-panel"
          role="tabpanel"
          aria-labelledby={`cut-tab-${cut.id}`}
        >
          <div className="tut-player-col">
            <div className="tut-video-frame">
              <video
                key={cut.id}
                ref={videoRef}
                className="tut-video"
                controls
                preload="metadata"
                playsInline
                poster={mediaUrl(cut.poster)}
                width={1920}
                height={1080}
                aria-label={`${cut.label} (${cut.durationLabel}) — Siralim Atlas tutorial`}
                data-cut={cut.id}
                data-duration={cut.duration}
                onLoadedMetadata={onLoadedMetadata}
                onTimeUpdate={onTimeUpdate}
              >
                <source src={mediaUrl(cut.video)} type="video/mp4" />
                <track
                  kind="captions"
                  src={mediaUrl(cut.captionsVtt)}
                  srcLang="en"
                  label="English"
                  default
                />
                Your browser cannot play embedded MP4 video.{' '}
                <a href={mediaUrl(cut.video)}>Download {cut.label} ({cut.durationLabel})</a>.
              </video>
            </div>

            <div
              className="tut-rail"
              role="group"
              aria-label={`Chapter markers for ${cut.label}`}
            >
              {chapters.map((ch, i) => {
                const width = Math.max(0.5, ((ch.end - ch.start) / cut.duration) * 100);
                const active = ch.id === activeChapter?.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    className={`tut-rail-seg${active ? ' is-active' : ''}`}
                    style={{ width: `${width}%` }}
                    onClick={() => seekToChapter(ch)}
                    aria-label={`Seek to chapter ${i + 1}: ${ch.title} at ${formatTime(ch.start)}`}
                    title={`${formatTime(ch.start)} — ${ch.title}`}
                    data-chapter-id={ch.id}
                  />
                );
              })}
            </div>

            <div className="tut-player-bar">
              <div className="tut-now">
                <span className="tut-now-time" aria-live="polite">
                  {activeChapter ? formatTime(activeChapter.start) : '0:00'}
                </span>
                <span className="tut-now-title">
                  {activeChapter ? activeChapter.title : cut.label}
                  <span className="tut-now-sub"> · {cut.durationLabel} · 1920×1080 · 30 fps · H.264/AAC</span>
                </span>
              </div>
              <div className="tut-quick-links">
                <a className="btn btn-sm btn-gold" href={mediaUrl(cut.video)} download>
                  <Download size={12} aria-hidden="true" /> 1080p MP4
                </a>
                <a className="btn btn-sm" href={mediaUrl(cut.video720)} download>
                  <Download size={12} aria-hidden="true" /> 720p
                </a>
                <a className="btn btn-sm btn-ghost" href={mediaUrl(cut.captionsVtt)} download>
                  <Captions size={12} aria-hidden="true" /> VTT
                </a>
                <a className="btn btn-sm btn-ghost" href={mediaUrl(cut.captionsSrt)} download>
                  SRT
                </a>
              </div>
            </div>
          </div>

          <aside className="tut-chapter-panel" aria-label={`${cut.label} chapters`}>
            <div className="tut-chapter-head">
              <h2><ListVideo size={14} aria-hidden="true" /> Chapters</h2>
              <span>{chapters.length} chapters · {cut.durationLabel}</span>
            </div>
            <ol className="tut-chapters">
              {chapters.map((ch, i) => {
                const active = ch.id === activeChapter?.id;
                return (
                  <li key={ch.id} className={`tut-chapter${active ? ' is-active' : ''}`} data-chapter-id={ch.id}>
                    <button
                      type="button"
                      className="tut-chapter-btn"
                      onClick={() => seekToChapter(ch)}
                      aria-current={active ? 'true' : undefined}
                      aria-label={`Play chapter ${i + 1}: ${ch.title} at ${formatTime(ch.start)}`}
                    >
                      <span className="tut-chapter-time">{formatTime(ch.start)}</span>
                      <span className="tut-chapter-copy">
                        <span className="tut-chapter-title">{ch.title}</span>
                        <span className="tut-chapter-summary">{ch.summary}</span>
                        <span className="tut-chapter-meta"><Clock size={11} aria-hidden="true" /> {Math.max(1, Math.round(ch.end - ch.start))}s</span>
                      </span>
                    </button>
                    <Link className="tut-chapter-link" to={ch.route} title={`Open ${ch.linkLabel} in the app`}>
                      {ch.linkLabel} <ArrowUpRight size={12} aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ol>
            <p className="tut-chapter-foot">
              Click a chapter to seek and play. Deep-link any chapter with{' '}
              <code>#/tutorial?cut={cut.id}&amp;chapter={chapters[1]?.id ?? chapters[0]?.id}</code>.
            </p>
          </aside>
        </div>

        <section className="tut-section" id="quick-start" aria-labelledby="tut-quick-title">
          <div className="tut-section-head">
            <div>
              <span className="eyebrow">Quick start · works offline</span>
              <h2 id="tut-quick-title">Five steps from blank page to table-ready build</h2>
            </div>
            <Link to="/?tab=guides" className="btn btn-gold btn-sm">
              <BookOpen size={13} aria-hidden="true" /> Open Atlas builds
            </Link>
          </div>
          <ol className="tut-steps">
            {QUICK_START_STEPS.map((step, i) => (
              <li key={step.title} className="tut-step">
                <span className="tut-step-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <div className="tut-step-copy">
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                  {step.route && (
                    <Link to={step.route} className="tut-step-link">
                      {step.linkLabel ?? 'Open'} <ArrowRight size={12} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="tut-section" id="tour-stops" aria-labelledby="tut-features-title">
          <div className="tut-section-head">
            <div>
              <span className="eyebrow">Tour stops</span>
              <h2 id="tut-features-title">Every screen the tutorial visits</h2>
            </div>
            <span className="tut-section-note">Jump straight in — each card opens the matching app route.</span>
          </div>
          <div className="tut-features">
            {FEATURE_CARDS.map((f) => (
              <article className="tut-feature" key={f.id}>
                <Link to={f.route} className="tut-feature-thumb" tabIndex={-1} aria-hidden="true">
                  <img
                    src={mediaUrl(f.thumb)}
                    alt=""
                    width={640}
                    height={360}
                    loading="lazy"
                    decoding="async"
                    onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
                  />
                </Link>
                <div className="tut-feature-copy">
                  <h3>{f.title}</h3>
                  <p>{f.text}</p>
                  <Link to={f.route} className="tut-feature-link">
                    {f.linkLabel} <ArrowUpRight size={12} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        <div className="tut-download-grid">
          <section className="tut-section tut-downloads" id="downloads" aria-labelledby="tut-downloads-title">
            <div className="tut-section-head">
              <div>
                <span className="eyebrow">Downloads</span>
                <h2 id="tut-downloads-title">{cut.label} assets</h2>
              </div>
              <span className="tut-section-note">{cut.durationLabel} · English</span>
            </div>
            <ul className="tut-download-list">
              {downloads.map((d) => (
                <li key={d.file + d.label} className="tut-download-row">
                  <span className="tut-download-icon" aria-hidden="true">
                    {d.label.includes('MP4') ? <Film size={14} /> : d.label.includes('Captions') ? <Captions size={14} /> : d.label.includes('Transcript') ? <FileText size={14} /> : <Download size={14} />}
                  </span>
                  <span className="tut-download-copy">
                    <a href={mediaUrl(d.file)} download={d.download ? '' : undefined} target={d.download ? undefined : '_blank'} rel={d.download ? undefined : 'noreferrer noopener'}>
                      {d.label}
                    </a>
                    <span>{d.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="tut-download-note">
              Prefer the other edit? <Link to={cutHref(cut.id === 'full' ? 'highlight' : 'full')}>{getCut(cut.id === 'full' ? 'highlight' : 'full').label} ({getCut(cut.id === 'full' ? 'highlight' : 'full').durationLabel})</Link>{' '}
              has its own MP4s, captions, poster and transcript. Video files are never added to the offline app precache.
            </p>
          </section>

          <section className="tut-section tut-transcript-card" id="transcript" aria-labelledby="tut-transcript-title">
            <div className="tut-section-head">
              <div>
                <span className="eyebrow">Transcript</span>
                <h2 id="tut-transcript-title">Read along with {cut.label}</h2>
              </div>
              <button
                type="button"
                className={`btn btn-sm${transcriptOpen ? ' btn-gold' : ''}`}
                aria-expanded={transcriptOpen}
                aria-controls="tut-transcript-body"
                onClick={() => setTranscriptOpen((v) => !v)}
              >
                {transcriptOpen ? 'Hide transcript' : 'Show transcript'}
              </button>
            </div>
            <details
              className="tut-transcript"
              open={transcriptOpen}
              onToggle={(e) => setTranscriptOpen((e.currentTarget as HTMLDetailsElement).open)}
            >
              <summary>
                <span>Transcript · {cut.label} ({cut.durationLabel})</span>
                <span className="tut-transcript-hint">{hasTranscript ? 'Click any timestamp to jump the video' : 'Generated with the final videos'}</span>
              </summary>
              <div className="tut-transcript-body" id="tut-transcript-body">
                {hasTranscript ? cut.transcript.map((section) => (
                  <section key={section.chapterId} className="tut-transcript-section">
                    <h3>
                      <button type="button" className="link-btn" onClick={() => { const ch = chapters.find((c) => c.id === section.chapterId); if (ch) seekToChapter(ch); }}>
                        {formatTime(section.start)} · {section.title}
                      </button>
                    </h3>
                    {section.lines.length === 0 ? (
                      <p className="tut-transcript-empty">Title card — no caption lines.</p>
                    ) : (
                      <ul>
                        {section.lines.map((line, i) => (
                          <li key={`${section.chapterId}-${i}`}>
                            <button type="button" className="tut-ts" onClick={() => seekToTime(line.start)} title="Jump to this line">
                              {formatTime(line.start)}
                            </button>
                            <span>{line.text}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )) : (
                  <p className="tut-transcript-empty">
                    The timestamped transcript is generated with the final MP4s and is also available as{' '}
                    <a href={mediaUrl('transcript.md')} target="_blank" rel="noreferrer noopener">transcript.md</a>.
                  </p>
                )}
              </div>
            </details>
            <div className="tut-asset-row" aria-label="Shared tutorial assets">
              <a className="btn btn-sm btn-ghost" href={mediaUrl('transcript.md')} target="_blank" rel="noreferrer noopener">
                <FileText size={12} aria-hidden="true" /> transcript.md
              </a>
              <a className="btn btn-sm btn-ghost" href={mediaUrl('preview.gif')} target="_blank" rel="noreferrer noopener">
                <Play size={12} aria-hidden="true" /> preview.gif
              </a>
              <a className="btn btn-sm btn-ghost" href={mediaUrl(cut.poster)} target="_blank" rel="noreferrer noopener">
                <Film size={12} aria-hidden="true" /> {cut.poster}
              </a>
              <span className="tut-asset-note">
                <Library size={12} aria-hidden="true" /> Media in <code>public/{MEDIA_DIR}/</code>
                {cut.files[cut.video] ? ` · 1080p ${formatBytes(cut.files[cut.video])}` : ''}
              </span>
            </div>
          </section>
        </div>

        <section className="tut-cta" aria-label="Get started">
          <div className="tut-cta-copy">
            <span className="eyebrow">Ready when you are</span>
            <h2>Open a guide, save a stage, and make it yours.</h2>
            <p>No accounts. No tracking. Everything you save stays in this browser, and Atlas works offline once installed.</p>
          </div>
          <div className="tut-cta-actions">
            <Link to="/?tab=guides" className="btn btn-primary"><BookOpen size={14} aria-hidden="true" /> Browse Atlas builds</Link>
            <Link to="/" className="btn"><CheckCircle2 size={14} aria-hidden="true" /> Open Saved builds</Link>
            <a className="btn btn-ghost" href={EXTERNAL_LINKS.wiki.href} target="_blank" rel="noreferrer noopener">
              Siralim Wiki <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          </div>
        </section>

        <p className="tut-footnote">
          {TIMELINE.source === 'build-video' ? 'Chapter timestamps are synced to the final MP4 durations.' : 'Chapter timings are previews until the final videos are encoded.'}{' '}
          Tutorial media is excluded from the service-worker precache.
        </p>
      </div>
    </div>
  );
}

export default TutorialPage;
