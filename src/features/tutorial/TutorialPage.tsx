import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, ArrowUpRight, Captions, Download, ExternalLink, FileText, Film, ListVideo, Play,
} from 'lucide-react';
import {
  CHAPTERS, EXTERNAL_LINKS, QUICK_START_STEPS, SANITIZED_TIMELINE, STEP_TUTORIALS,
  chapterById, clampSeek, downloadsForTimeline, formatTime, mediaUrl, transcriptLineCount,
  type TutorialChapter,
} from './tutorialData';
import './tutorial.css';

export function TutorialPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const chapterParam = searchParams.get('chapter');
  const timeline = SANITIZED_TIMELINE;
  const chapters = CHAPTERS;
  const duration = timeline.duration;
  const resolvedChapter = useMemo(() => chapterById(chapters, chapterParam), [chapters, chapterParam]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const chaptersRef = useRef<HTMLOListElement>(null);
  const pendingSeekRef = useRef<number | null>(resolvedChapter ? resolvedChapter.start : 0);
  const lastParamRef = useRef<string | null>(chapterParam);
  const [activeId, setActiveId] = useState<string>(resolvedChapter?.id ?? chapters[0]?.id ?? '');
  const [currentTime, setCurrentTime] = useState<number>(resolvedChapter?.start ?? 0);
  const [isPlaying, setIsPlaying] = useState(false);

  const activeChapter = useMemo(
    () => chapters.find((c) => c.id === activeId) ?? chapters[0] ?? null,
    [chapters, activeId],
  );
  const activeIndex = Math.max(0, chapters.findIndex((c) => c.id === activeChapter?.id));

  const setChapterParam = useCallback((chapterId: string, replace = true) => {
    const params = new URLSearchParams(searchParams);
    params.delete('cut');
    if (chapterId && chapterId !== chapters[0]?.id) params.set('chapter', chapterId);
    else params.delete('chapter');
    setSearchParams(params, { replace });
  }, [chapters, searchParams, setSearchParams]);

  // Canonical single-video URL: drop legacy `cut=`, first-chapter ids and unknown chapter ids.
  useEffect(() => {
    const params = new URLSearchParams(searchParams);
    let changed = false;
    if (params.has('cut')) { params.delete('cut'); changed = true; }
    const rawCh = params.get('chapter');
    if (rawCh && (!chapterById(chapters, rawCh) || rawCh === chapters[0]?.id)) {
      params.delete('chapter');
      changed = true;
    }
    if (changed) setSearchParams(params, { replace: true });
  }, [searchParams, chapters, setSearchParams]);

  // Deep links (?chapter=workbench) and browser back/forward: seek paused, never autoplay.
  useEffect(() => {
    if (chapterParam === lastParamRef.current) return;
    lastParamRef.current = chapterParam;
    const ch = chapterById(chapters, chapterParam);
    if (!ch) {
      // Missing or unknown chapter: fall back to the first chapter at 0:00 (paused state untouched).
      const first = chapters[0] ?? null;
      setActiveId(first?.id ?? '');
      setCurrentTime(0);
      pendingSeekRef.current = 0;
      const video = videoRef.current;
      if (video && video.readyState >= 1) {
        video.currentTime = 0;
        pendingSeekRef.current = null;
      }
      return;
    }
    setActiveId(ch.id);
    setCurrentTime(ch.start);
    pendingSeekRef.current = ch.start;
    const video = videoRef.current;
    if (video && video.readyState >= 1) {
      video.currentTime = clampSeek(ch.start, video.duration || duration);
      pendingSeekRef.current = null;
    }
  }, [chapterParam, chapters, duration]);

  // Keep the active chapter visible inside the scrollable chapter list.
  useEffect(() => {
    const list = chaptersRef.current;
    if (!list) return;
    const activeBtn = list.querySelector<HTMLButtonElement>('.tut-chapter.is-active .tut-chapter-btn');
    if (!activeBtn) return;
    const top = activeBtn.offsetTop;
    const bottom = top + activeBtn.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = Math.max(0, top - 8);
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 8;
  }, [activeId]);

  const applySeek = useCallback((seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const target = clampSeek(seconds, video.duration || duration);
    if (video.readyState >= 1) {
      video.currentTime = target;
      pendingSeekRef.current = null;
    } else {
      pendingSeekRef.current = target;
    }
  }, [duration]);

  const seekToChapter = useCallback((chapter: TutorialChapter, play = true) => {
    const video = videoRef.current;
    setActiveId(chapter.id);
    setCurrentTime(chapter.start);
    applySeek(chapter.start);
    if (play && video) {
      void video.play().catch(() => { /* Playback can be blocked; the seek still lands. */ });
    }
    lastParamRef.current = chapter.id === chapters[0]?.id ? null : chapter.id;
    setChapterParam(chapter.id, true);
  }, [applySeek, chapters, setChapterParam]);

  const seekToTime = useCallback((seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    applySeek(seconds);
    setCurrentTime(seconds);
    const ch = chapters.find((c) => seconds >= c.start && seconds < c.end)
      ?? (chapters.length && seconds >= chapters[chapters.length - 1].start ? chapters[chapters.length - 1] : null);
    if (ch) {
      setActiveId(ch.id);
      lastParamRef.current = ch.id === chapters[0]?.id ? null : ch.id;
      setChapterParam(ch.id, true);
    }
    void video.play().catch(() => { /* Playback can be blocked; the seek still lands. */ });
  }, [applySeek, chapters, setChapterParam]);

  const onLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    const pending = pendingSeekRef.current;
    if (pending != null) {
      video.currentTime = clampSeek(pending, video.duration || duration);
      pendingSeekRef.current = null;
    }
  };

  const onTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    setCurrentTime(video.currentTime);
    const ch = chapters.find((c) => video.currentTime >= c.start && video.currentTime < c.end);
    if (ch && ch.id !== activeId) setActiveId(ch.id);
  };

  const onEnded = () => {
    const video = videoRef.current;
    setIsPlaying(false);
    setCurrentTime(video?.duration || duration);
    const last = chapters[chapters.length - 1];
    if (last) setActiveId(last.id);
  };

  const downloads = downloadsForTimeline(timeline);
  const chips = [
    { key: '1080', label: '1080p MP4', href: mediaUrl(timeline.video), detail: downloads[0]?.detail ?? '' },
    { key: '720', label: '720p MP4', href: mediaUrl(timeline.video720), detail: downloads[1]?.detail ?? '' },
    { key: 'vtt', label: 'VTT', href: mediaUrl(timeline.captionsVtt), detail: downloads[2]?.detail ?? '' },
    { key: 'srt', label: 'SRT', href: mediaUrl(timeline.captionsSrt), detail: downloads[3]?.detail ?? '' },
  ];
  const lineCount = transcriptLineCount(timeline);
  const hasTranscript = lineCount > 0;

  return (
    <div className="tutorial-page">
      <div className="page-wrap tut-shell">
        <header className="tut-head">
          <div className="tut-title">
            <h1>Tutorial</h1>
            <p className="tut-sub">
              {timeline.label} · {timeline.durationLabel} · burned-in captions + music · step-by-step below
            </p>
          </div>
          <a
            className="tut-open-app"
            href={EXTERNAL_LINKS.live.href}
            target="_blank"
            rel="noreferrer noopener"
          >
            Open the app <ArrowUpRight size={13} aria-hidden="true" />
          </a>
        </header>

        <div className="tut-grid" id="tutorial-player-panel">
          <div className="tut-main">
            <div className={`tut-player${isPlaying ? ' is-playing' : ''}`}>
              <div className="tut-video-frame">
                <video
                  ref={videoRef}
                  className="tut-video"
                  controls
                  preload="metadata"
                  playsInline
                  poster={mediaUrl(timeline.poster)}
                  width={1920}
                  height={1080}
                  aria-label={`${timeline.label} (${timeline.durationLabel}) — Siralim Atlas tutorial`}
                  data-duration={duration}
                  onLoadedMetadata={onLoadedMetadata}
                  onTimeUpdate={onTimeUpdate}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={onEnded}
                >
                  <source src={mediaUrl(timeline.video)} type="video/mp4" />
                  <source src={mediaUrl(timeline.video720)} type="video/mp4" />
                  <track
                    kind="captions"
                    src={mediaUrl(timeline.captionsVtt)}
                    srcLang="en"
                    label="English"
                    default
                  />
                  Your browser cannot play embedded MP4 video.{' '}
                  <a href={mediaUrl(timeline.video)}>Download {timeline.label} ({timeline.durationLabel})</a>.
                </video>
                <span className="tut-vignette" aria-hidden="true" />
                {!isPlaying && (
                  <button
                    type="button"
                    className="tut-bigplay"
                    aria-label={`Play ${timeline.label}`}
                    onClick={() => {
                      const video = videoRef.current;
                      if (video) void video.play().catch(() => { /* The native controls remain available. */ });
                    }}
                  >
                    <Play size={28} aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="tut-pbar">
                <div className="tut-clock" aria-hidden="true">
                  <b>{formatTime(currentTime)}</b>
                  <i>/</i>
                  <span>{timeline.durationLabel}</span>
                </div>
                <div className="tut-rail" role="group" aria-label={`Chapter markers for ${timeline.label}`}>
                  {chapters.map((ch, i) => {
                    const active = ch.id === activeChapter?.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        className={`tut-rail-seg${i < activeIndex ? ' is-done' : ''}${active ? ' is-active' : ''}`}
                        style={{ flexGrow: Math.max(0.5, ch.end - ch.start) }}
                        onClick={() => seekToChapter(ch)}
                        aria-label={`Seek to chapter ${i + 1}: ${ch.title} at ${formatTime(ch.start)}`}
                        aria-current={active ? 'true' : undefined}
                        title={`${formatTime(ch.start)} — ${ch.title}`}
                        data-chapter-id={ch.id}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="tut-underbar">
              <div className="tut-now" aria-live="polite">
                <span className={`tut-eq${isPlaying ? ' is-on' : ''}`} aria-hidden="true"><i /><i /><i /></span>
                <span className="tut-now-k">Now playing:</span>
                <span className="tut-now-title">{activeChapter ? activeChapter.title : timeline.label}</span>
                <span className="tut-now-sep" aria-hidden="true">·</span>
                <span className="tut-now-time">{activeChapter ? formatTime(activeChapter.start) : '0:00'}</span>
              </div>
              <div className="tut-dls" aria-label="Downloads and captions">
                {chips.map((chip) => (
                  <a
                    key={chip.key}
                    className="obs-chip tut-dl"
                    href={chip.href}
                    download=""
                    title={chip.detail}
                    aria-label={`${chip.label} — ${chip.detail}`}
                  >
                    <Download size={12} aria-hidden="true" /> {chip.label}
                  </a>
                ))}
                <a
                  className="obs-chip tut-dl tut-captions-link"
                  href={mediaUrl(timeline.captionsVtt)}
                  title="Open the English WebVTT captions"
                  aria-label="Open captions (WebVTT)"
                >
                  <Captions size={12} aria-hidden="true" /> Captions
                </a>
              </div>
            </div>
          </div>

          <aside className="tut-chapter-panel" aria-label={`${timeline.label} chapters`}>
            <div className="tut-chapter-head">
              <span className="tut-chapter-eyebrow">Chapters</span>
              <span className="tut-chapter-count">{chapters.length} chapters · {timeline.durationLabel}</span>
            </div>
            <ol className="tut-chapters" ref={chaptersRef}>
              {chapters.map((ch, i) => {
                const active = ch.id === activeChapter?.id;
                return (
                  <li
                    key={ch.id}
                    className={`tut-chapter${active ? ' is-active' : ''}`}
                    data-chapter-id={ch.id}
                    style={{ '--i': i } as CSSProperties}
                  >
                    <button
                      type="button"
                      className="tut-chapter-btn"
                      onClick={() => seekToChapter(ch)}
                      aria-current={active ? 'true' : undefined}
                      aria-label={`Play chapter ${i + 1}: ${ch.title} at ${formatTime(ch.start)}`}
                    >
                      <span className="tut-chapter-time">{formatTime(ch.start)}</span>
                      <span className="tut-chapter-title">{ch.title}</span>
                    </button>
                    <Link to={ch.route} className="tut-chapter-link" title={`Open ${ch.route}`}>
                      {ch.linkLabel} <ArrowRight size={10} aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ol>
          </aside>
        </div>

        <section className="tut-quick" id="quick-start" aria-labelledby="tut-quick-title">
          <div className="tut-sec-head">
            <h2 className="tut-sec-title" id="tut-quick-title">Quick start</h2>
            <span className="tut-sec-hint">Each card opens a page that works offline</span>
          </div>
          <ol className="tut-steps">
            {QUICK_START_STEPS.map((step, i) => (
              <li key={step.id} className="tut-step" style={{ '--i': i } as CSSProperties}>
                <Link
                  to={step.route}
                  className="tut-step-card"
                  data-route={step.route}
                  aria-label={`${step.title} — ${step.linkLabel}`}
                >
                  <span className="tut-step-thumb">
                    <img src={mediaUrl(step.image)} alt={step.alt} loading="lazy" width={640} height={400} />
                  </span>
                  <span className="tut-step-body">
                    <span className="tut-step-top">
                      <span className="tut-step-num" aria-hidden="true">{i + 1}</span>
                      <span className="tut-step-title">{step.title}</span>
                    </span>
                    <span className="tut-step-line">{step.text}</span>
                    <span className="tut-step-link">
                      {step.linkLabel} <ArrowRight size={11} aria-hidden="true" />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <section className="tut-guides" id="step-tutorials" aria-labelledby="tut-guides-title">
          <div className="tut-sec-head">
            <h2 className="tut-sec-title" id="tut-guides-title">Step-by-step tutorials</h2>
            <span className="tut-sec-hint">Screenshots from the app · seeded demo builds</span>
          </div>
          <div className="tut-guide-grid">
            {STEP_TUTORIALS.map((guide, gi) => (
              <article key={guide.id} className="tut-guide" id={`guide-${guide.id}`}>
                <div className="tut-guide-media">
                  <img src={mediaUrl(guide.image)} alt={guide.imageAlt} loading="lazy" width={640} height={400} />
                  <span className="tut-guide-index" aria-hidden="true">{String(gi + 1).padStart(2, '0')}</span>
                </div>
                <div className="tut-guide-body">
                  <header className="tut-guide-head">
                    <h3>{guide.title}</h3>
                    <p>{guide.summary}</p>
                  </header>
                  <ol className="tut-guide-steps">
                    {guide.steps.map((s, si) => (
                      <li key={si}>
                        <span>{s.text}</span>
                        {s.route && (
                          <Link to={s.route} className="tut-inline-link">
                            {s.linkLabel ?? s.route} <ArrowRight size={10} aria-hidden="true" />
                          </Link>
                        )}
                      </li>
                    ))}
                  </ol>
                  <footer className="tut-guide-links">
                    {guide.links.map((link) => (
                      <Link key={link.route + link.label} to={link.route} className="tut-guide-link">
                        {link.label} <ArrowRight size={11} aria-hidden="true" />
                      </Link>
                    ))}
                  </footer>
                </div>
              </article>
            ))}
          </div>
        </section>

        <details className="tut-transcript" id="transcript">
          <summary className="tut-tx-summary">
            <span className="tut-tx-ico" aria-hidden="true"><ListVideo size={14} /></span>
            <span className="tut-tx-title">Transcript</span>
            <span className="tut-tx-dot" aria-hidden="true">·</span>
            <span className="tut-tx-dur">{timeline.durationLabel}</span>
            <span className="tut-tx-dot" aria-hidden="true">·</span>
            <span className="tut-tx-count">{lineCount} lines</span>
            <span className="tut-tx-chev" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
            </span>
          </summary>
          <div className="tut-tx-body">
            <div className="tut-tx-scroll" tabIndex={0} aria-label={`${timeline.label} transcript`}>
              {hasTranscript ? timeline.transcript.map((section) => (
                <section key={section.chapterId} className="tut-transcript-section">
                  <h3>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        const ch = chapters.find((c) => c.id === section.chapterId);
                        if (ch) seekToChapter(ch);
                      }}
                    >
                      {formatTime(section.start)} · {section.title}
                    </button>
                  </h3>
                  {section.lines.length === 0 ? (
                    <p className="tut-transcript-empty">Title card — no caption lines.</p>
                  ) : (
                    <ul>
                      {section.lines.map((line, i) => (
                        <li key={`${section.chapterId}-${i}`}>
                          <button
                            type="button"
                            className="tut-ts"
                            onClick={() => seekToTime(line.start)}
                            title="Jump to this line"
                            aria-label={`Jump to ${formatTime(line.start)}`}
                          >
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
                  The timestamped transcript is generated with the final MP4 and is also available as{' '}
                  <a href={mediaUrl('transcript.md')} target="_blank" rel="noreferrer noopener">transcript.md</a>.
                </p>
              )}
            </div>
            <div className="tut-tx-foot">
              <a href={mediaUrl('transcript.md')} target="_blank" rel="noreferrer noopener">
                <FileText size={12} aria-hidden="true" /> transcript.md <ExternalLink size={10} aria-hidden="true" />
              </a>
              <a href={mediaUrl(timeline.poster)} target="_blank" rel="noreferrer noopener">
                <Film size={12} aria-hidden="true" /> {timeline.poster} <ExternalLink size={10} aria-hidden="true" />
              </a>
              <span className="tut-tx-hint">
                <Captions size={12} aria-hidden="true" /> Timestamps seek the player
              </span>
            </div>
          </div>
        </details>

        <p className="tut-footnote">
          The video and screenshots were recorded from the app with four seeded demo builds. Shared builds,
          in-review submissions and votes shown in the video and docs screenshots use deterministic fixture
          responses; no test data is written to the live backend.
        </p>
      </div>
    </div>
  );
}

export default TutorialPage;
