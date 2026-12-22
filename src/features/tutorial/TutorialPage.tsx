import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight, ArrowUpRight, Captions, Download, ExternalLink, FileText, Film, ListVideo, Play,
} from 'lucide-react';
import {
  CUT_IDS, CUT_SHORT_TAGLINES, EXTERNAL_LINKS, QUICK_START_STEPS,
  chapterAtTime, clampSeek, downloadsForCut, formatTime, getCut, isCutId, mediaUrl,
  resolveTutorialQuery, transcriptLineCount, type CutId, type TutorialChapter,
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
    e.currentTarget.querySelector<HTMLButtonElement>(`#cut-tab-${next}`)?.focus();
  };
  return (
    <div
      className="tut-cuts"
      role="tablist"
      aria-label="Tutorial cuts"
      data-cut={cut}
      onKeyDown={onKeyDown}
    >
      <span className="tut-cut-glider" aria-hidden="true" />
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
            <span className="tut-cut-ico" aria-hidden="true">
              {id === 'highlight' ? <Play size={15} /> : <Film size={15} />}
            </span>
            <span className="tut-cut-copy">
              <span className="tut-cut-name">{c.label}</span>
              <span className="tut-cut-tag">{CUT_SHORT_TAGLINES[id]}</span>
            </span>
            <span className="tut-cut-dur">{c.durationLabel}</span>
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
  const chaptersRef = useRef<HTMLOListElement>(null);
  const pendingSeekRef = useRef<number | null>(resolved.chapter ? resolved.chapter.start : 0);
  // An in-page precise seek (transcript timestamp / chapter click) may update `?chapter=`;
  // the chapter effect must not snap playback back to the chapter start in that case.
  const suppressChapterSeekRef = useRef(false);
  const [activeId, setActiveId] = useState<string>(resolved.chapter?.id ?? chapters[0]?.id ?? '');
  const [currentTime, setCurrentTime] = useState<number>(resolved.chapter?.start ?? 0);
  const [isPlaying, setIsPlaying] = useState(false);

  const activeChapter = useMemo(
    () => chapters.find((c) => c.id === activeId) ?? chapters[0] ?? null,
    [chapters, activeId],
  );
  const activeIndex = Math.max(0, chapters.findIndex((c) => c.id === activeChapter?.id));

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
      setCurrentTime(0);
      if (lastCutRef.current !== resolved.cut || pendingSeekRef.current == null) {
        pendingSeekRef.current = 0;
      }
      lastCutRef.current = resolved.cut;
      return;
    }
    if (suppressChapterSeekRef.current && lastCutRef.current === resolved.cut) {
      // Already seeked precisely by seekToTime/seekToChapter; just consume the guard.
      suppressChapterSeekRef.current = false;
      lastCutRef.current = resolved.cut;
      return;
    }
    setActiveId(resolved.chapter.id);
    setCurrentTime(resolved.chapter.start);
    pendingSeekRef.current = resolved.chapter.start;
    lastCutRef.current = resolved.cut;
    const video = videoRef.current;
    if (video && video.readyState >= 1) {
      video.currentTime = clampSeek(resolved.chapter.start, video.duration || cut.duration);
      pendingSeekRef.current = null;
    }
  }, [resolved.cut, resolved.chapter, chapters, cut.duration]);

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
  }, [activeId, resolved.cut]);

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
    const nextChapters = getCut(next).chapters;
    const current = chapters.find((c) => c.id === activeId) ?? resolved.chapter;
    const mapped = current ? nextChapters.find((c) => c.id === current.id) ?? null : null;
    const nextChapter = mapped ?? nextChapters[0] ?? null;
    pendingSeekRef.current = nextChapter ? nextChapter.start : 0;
    setActiveId(nextChapter?.id ?? '');
    setCurrentTime(nextChapter?.start ?? 0);
    setIsPlaying(false);
    // Keep the active chapter when the new cut has it; otherwise fall back to the first chapter.
    const isFirst = !nextChapter || nextChapter.id === nextChapters[0]?.id;
    setSearchParams(canonicalQuery(next, isFirst ? null : nextChapter?.id ?? null));
  }, [resolved.cut, resolved.chapter, chapters, activeId, canonicalQuery, setSearchParams]);

  const seekToChapter = useCallback((chapter: TutorialChapter, play = true) => {
    const video = videoRef.current;
    setActiveId(chapter.id);
    setCurrentTime(chapter.start);
    applySeek(chapter.start, video?.duration || cut.duration);
    if (play && video) {
      void video.play().catch(() => { /* Playback can be blocked; the seek still lands. */ });
    }
    if (chapter.id !== (chapterParam ?? null)) suppressChapterSeekRef.current = true;
    setSearchParams(canonicalQuery(cut.id, chapter.id), { replace: true });
  }, [applySeek, canonicalQuery, chapterParam, cut.duration, cut.id, setSearchParams]);

  const seekToTime = useCallback((seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    applySeek(seconds, video.duration || cut.duration);
    setCurrentTime(seconds);
    const ch = chapterAtTime(chapters, seconds);
    if (ch) {
      setActiveId(ch.id);
      if (ch.id !== (chapterParam ?? null)) suppressChapterSeekRef.current = true;
      setSearchParams(canonicalQuery(cut.id, ch.id), { replace: true });
    }
    void video.play().catch(() => { /* Playback can be blocked; the seek still lands. */ });
  }, [applySeek, canonicalQuery, chapterParam, chapters, cut.duration, cut.id, setSearchParams]);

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
    setCurrentTime(video.currentTime);
    const ch = chapterAtTime(chapters, video.currentTime);
    if (ch && ch.id !== activeId) setActiveId(ch.id);
  };

  const onEnded = () => {
    const video = videoRef.current;
    setIsPlaying(false);
    setCurrentTime(video?.duration || cut.duration);
    const last = chapters[chapters.length - 1];
    if (last) setActiveId(last.id);
  };

  const downloads = downloadsForCut(cut);
  const chips = [
    { key: '1080', label: '1080p MP4', href: mediaUrl(cut.video), detail: downloads[0]?.detail ?? '' },
    { key: '720', label: '720p MP4', href: mediaUrl(cut.video720), detail: downloads[1]?.detail ?? '' },
    { key: 'vtt', label: 'VTT', href: mediaUrl(cut.captionsVtt), detail: downloads[2]?.detail ?? '' },
    { key: 'srt', label: 'SRT', href: mediaUrl(cut.captionsSrt), detail: downloads[3]?.detail ?? '' },
  ];
  const lineCount = transcriptLineCount(cut);
  const hasTranscript = lineCount > 0;

  return (
    <div className="tutorial-page" data-cut={cut.id}>
      <div className="page-wrap tut-shell">
        <header className="tut-head">
          <div className="tut-title">
            <h1>Tutorial</h1>
            <p className="tut-sub">Two cuts · music + captions</p>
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

        <CutCards cut={cut.id} onSelect={selectCut} />

        <div
          className="tut-grid"
          id="tutorial-player-panel"
          role="tabpanel"
          aria-labelledby={`cut-tab-${cut.id}`}
        >
          <div className="tut-main">
            <div className={`tut-player${isPlaying ? ' is-playing' : ''}`}>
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
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={onEnded}
                >
                  <source src={mediaUrl(cut.video)} type="video/mp4" />
                  <source src={mediaUrl(cut.video720)} type="video/mp4" />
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
                <span className="tut-vignette" aria-hidden="true" />
                {!isPlaying && (
                  <button
                    type="button"
                    className="tut-bigplay"
                    aria-label={`Play ${cut.label}`}
                    onClick={() => {
                      const video = videoRef.current;
                      if (video) void video.play().catch(() => { /* The native controls remain available. */ });
                    }}
                  >
                    <Play size={30} aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="tut-pbar">
                <div className="tut-clock" aria-hidden="true">
                  <b>{formatTime(currentTime)}</b>
                  <i>/</i>
                  <span>{cut.durationLabel}</span>
                </div>
                <div className="tut-rail" role="group" aria-label={`Chapter markers for ${cut.label}`}>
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
                <span className="tut-now-title">{activeChapter ? activeChapter.title : cut.label}</span>
                <span className="tut-now-sep" aria-hidden="true">·</span>
                <span className="tut-now-time">{activeChapter ? formatTime(activeChapter.start) : '0:00'}</span>
              </div>
              <div className="tut-dls" aria-label="Downloads">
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
              </div>
            </div>
          </div>

          <aside className="tut-chapter-panel" aria-label={`${cut.label} chapters`}>
            <div className="tut-chapter-head">
              <span className="tut-chapter-eyebrow">Chapters</span>
              <span className="tut-chapter-count">{chapters.length} chapters · {cut.durationLabel}</span>
            </div>
            <ol className="tut-chapters" ref={chaptersRef} key={cut.id}>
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
                  </li>
                );
              })}
            </ol>
          </aside>
        </div>

        <section className="tut-quick" id="quick-start" aria-labelledby="tut-quick-title">
          <div className="tut-quick-head">
            <h2 className="tut-quick-title" id="tut-quick-title">Quick start</h2>
            <span className="tut-quick-hint">Works offline</span>
          </div>
          <ol className="tut-steps">
            {QUICK_START_STEPS.map((step, i) => (
              <li key={step.title} className="tut-step" style={{ '--i': i } as CSSProperties}>
                {step.route ? (
                  <Link to={step.route} className="tut-step-card" aria-label={`${step.title} — ${step.linkLabel ?? 'Open'}`}>
                    <span className="tut-step-top">
                      <span className="tut-step-num" aria-hidden="true">{i + 1}</span>
                      <span className="tut-step-title">{step.title}</span>
                    </span>
                    <span className="tut-step-line">{step.text}</span>
                    <span className="tut-step-link">
                      {step.linkLabel ?? 'Open'} <ArrowRight size={12} aria-hidden="true" />
                    </span>
                  </Link>
                ) : (
                  <div className="tut-step-card">
                    <span className="tut-step-top">
                      <span className="tut-step-num" aria-hidden="true">{i + 1}</span>
                      <span className="tut-step-title">{step.title}</span>
                    </span>
                    <span className="tut-step-line">{step.text}</span>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>

        <details className="tut-transcript" id="transcript">
          <summary className="tut-tx-summary">
            <span className="tut-tx-ico" aria-hidden="true"><ListVideo size={14} /></span>
            <span className="tut-tx-title">Transcript</span>
            <span className="tut-tx-dot" aria-hidden="true">·</span>
            <span className="tut-tx-dur">{cut.durationLabel}</span>
            <span className="tut-tx-dot" aria-hidden="true">·</span>
            <span className="tut-tx-count">{lineCount} lines</span>
            <span className="tut-tx-chev" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
            </span>
          </summary>
          <div className="tut-tx-body">
            <div className="tut-tx-scroll" tabIndex={0} aria-label={`${cut.label} transcript`}>
              {hasTranscript ? cut.transcript.map((section) => (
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
                  The timestamped transcript is generated with the final MP4s and is also available as{' '}
                  <a href={mediaUrl('transcript.md')} target="_blank" rel="noreferrer noopener">transcript.md</a>.
                </p>
              )}
            </div>
            <div className="tut-tx-foot">
              <a href={mediaUrl('transcript.md')} target="_blank" rel="noreferrer noopener">
                <FileText size={12} aria-hidden="true" /> transcript.md <ExternalLink size={10} aria-hidden="true" />
              </a>
              <a href={mediaUrl(cut.poster)} target="_blank" rel="noreferrer noopener">
                <Film size={12} aria-hidden="true" /> {cut.poster} <ExternalLink size={10} aria-hidden="true" />
              </a>
              <span className="tut-tx-hint">
                <Captions size={12} aria-hidden="true" /> Timestamps seek the player
              </span>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}

export default TutorialPage;
