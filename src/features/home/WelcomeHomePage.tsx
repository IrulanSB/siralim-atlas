import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { useAppData, useEnsureAppDataShards, type DeferredShard } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import type { AppData, Build, DataIndexes, SharedBuildRecord } from '../../lib/types';
import { fetchLiveSharedBuilds, getIruApiBaseUrl, mergeSharedBuilds } from '../../lib/iruApi';
import { sharedBuildsOf } from '../../lib/sharedBuilds';
import { useReducedMotionPref, useHeroFx } from './ShowcaseCanvas';
import { heroFxSetFor } from './showcaseFx';
import {
  assetUrl, curatedShowcaseSlides, evaluateShowcaseSlide, peekShowcaseMetrics,
  showcaseMetricViews,
  type ShowcaseMetrics, type ShowcaseSlide,
} from './welcomeShowcase';
import {
  communityShowcaseModel, dailyFeaturedSlide, explorerCatalogue, localDateKey, moreLikeYours,
  type CommunityStatus, type DailyFeatured, type ExplorerCatalogue, type MoreLikeMatch,
} from './welcomeContent';
import { useShowcaseRotation, type ShowcaseHeroHandlers } from './welcomeRotation';
import {
  CodexGallery, CommunityRail, FilmBand, HomeVideosSection, MoreLikeRail, RecommendedDeck,
  WelcomeAtlas, hideBrokenImage, slideVars, type CssVars,
} from './WelcomeSections';
import { useVideosFeed, type VideosFeedState } from '../videos/videoFeed';
import '../videos/videos.css';
import './welcome.css';

const SCENARIO_SHARDS: readonly DeferredShard[] = ['scenarios'];

/** Starfield / ember / spark layout for the portal stage (decorative, deterministic). */
const EMBERS: ReadonlyArray<{ x: string; y: string; d: string; t: string; dx: string; s: string }> = [
  { x: '12%', y: '20%', d: '0.2s', t: '5.4s', dx: '16px', s: '3px' },
  { x: '22%', y: '26%', d: '1.4s', t: '6.2s', dx: '-12px', s: '2px' },
  { x: '31%', y: '18%', d: '0.7s', t: '5.8s', dx: '10px', s: '3px' },
  { x: '41%', y: '30%', d: '2.2s', t: '6.6s', dx: '-16px', s: '2px' },
  { x: '52%', y: '14%', d: '1.1s', t: '5.2s', dx: '12px', s: '3px' },
  { x: '61%', y: '28%', d: '3.1s', t: '6.4s', dx: '-12px', s: '4px' },
  { x: '70%', y: '19%', d: '0.4s', t: '5.7s', dx: '14px', s: '3px' },
  { x: '78%', y: '33%', d: '1.8s', t: '6.8s', dx: '-14px', s: '2px' },
  { x: '86%', y: '22%', d: '2.7s', t: '5.9s', dx: '12px', s: '3px' },
  { x: '93%', y: '30%', d: '0.9s', t: '6.1s', dx: '-12px', s: '2px' },
  { x: '17%', y: '44%', d: '2s', t: '7.1s', dx: '10px', s: '2px' },
  { x: '66%', y: '40%', d: '3.4s', t: '6.9s', dx: '-14px', s: '3px' },
  { x: '8%', y: '34%', d: '1.2s', t: '6.3s', dx: '9px', s: '2px' },
  { x: '27%', y: '40%', d: '2.9s', t: '7.3s', dx: '-9px', s: '3px' },
  { x: '47%', y: '38%', d: '0.5s', t: '6.7s', dx: '11px', s: '2px' },
  { x: '73%', y: '44%', d: '1.7s', t: '7.5s', dx: '-11px', s: '3px' },
  { x: '90%', y: '40%', d: '3.8s', t: '6.5s', dx: '10px', s: '2px' },
  { x: '36%', y: '48%', d: '4.1s', t: '7s', dx: '-13px', s: '2px' },
];

const MOTES: ReadonlyArray<{ x: string; y: string; t: string; d: string; dx: string; s: string }> = [
  { x: '9%', y: '22%', t: '15s', d: '0.5s', dx: '26px', s: '4px' },
  { x: '24%', y: '30%', t: '18s', d: '3s', dx: '-22px', s: '3px' },
  { x: '38%', y: '16%', t: '13s', d: '1.6s', dx: '18px', s: '5px' },
  { x: '55%', y: '24%', t: '17s', d: '4.4s', dx: '-28px', s: '3px' },
  { x: '69%', y: '18%', t: '14s', d: '2.2s', dx: '22px', s: '4px' },
  { x: '83%', y: '28%', t: '19s', d: '5.2s', dx: '-18px', s: '3px' },
  { x: '93%', y: '20%', t: '16s', d: '0.9s', dx: '-24px', s: '4px' },
  { x: '46%', y: '36%', t: '20s', d: '6s', dx: '16px', s: '3px' },
];

const SPARKS: ReadonlyArray<{ x: string; y: string; t: string; d: string }> = [
  { x: '18%', y: '26%', t: '3.8s', d: '0.2s' },
  { x: '82%', y: '22%', t: '4.6s', d: '1.1s' },
  { x: '64%', y: '16%', t: '5.1s', d: '2.4s' },
  { x: '36%', y: '20%', t: '4.2s', d: '3s' },
  { x: '52%', y: '34%', t: '4.9s', d: '1.8s' },
  { x: '9%', y: '40%', t: '4.4s', d: '0.8s' },
  { x: '91%', y: '38%', t: '5.3s', d: '2.2s' },
  { x: '44%', y: '10%', t: '4.1s', d: '3.3s' },
];

/** Seven diorama positions, in DOM order: distant crown first, main sprite last-but-one. */
const SPRITE_SLOTS: ReadonlyArray<{ cls: string; key: string; index: number }> = [
  { cls: 'w-s-crown', key: 'crown', index: 6 },
  { cls: 'w-s-farl', key: 'farl', index: 4 },
  { cls: 'w-s-farr', key: 'farr', index: 5 },
  { cls: 'w-s-main', key: 'main', index: 0 },
  { cls: 'w-s-left', key: 'left', index: 1 },
  { cls: 'w-s-right', key: 'right', index: 2 },
  { cls: 'w-s-front', key: 'front', index: 3 },
];

/** Inline brand sigil used as the slowly spinning portal backdrop. */
function HeroSigil() {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" focusable="false" aria-hidden="true">
      <path d="M32 6 54.5 19v26L32 58 9.5 45V19Z" fill="none" stroke="#e2c47a" strokeWidth="1.3" strokeLinejoin="miter" />
      <path d="M32 12.5 48.5 22v20L32 51.5 15.5 42V22Z" fill="none" stroke="#e2c47a" strokeWidth=".7" />
      <path d="M32 13.5 41 31H23Z" fill="#e2c47a" />
      <path d="M32 50.5 23 33H41Z" fill="#c0a25c" />
      <path d="M32 25.5 38.5 32 32 38.5 25.5 32Z" fill="#f0e0b8" />
    </svg>
  );
}

/* --------------------------------------------------------------------------
   Hero — Living Portal with 3 real FX layers (spell + relic + creature)
   -------------------------------------------------------------------------- */

export interface WelcomeHeroProps {
  slides: ShowcaseSlide[];
  activeIndex: number;
  /** Increments on every slide change / jump / pause-resume so FX + transitions restart. */
  cycle?: number;
  paused?: boolean;
  reducedMotion?: boolean;
  metrics?: ShowcaseMetrics | null;
  scenariosReady?: boolean;
  heroHandlers?: ShowcaseHeroHandlers;
  onPrev?: () => void;
  onNext?: () => void;
  onSelect?: (index: number) => void;
}

export function WelcomeHero({
  slides, activeIndex, cycle = 0, paused = false, reducedMotion = false, metrics = null,
  scenariosReady = true, heroHandlers, onPrev, onNext, onSelect,
}: WelcomeHeroProps) {
  const active = slides[activeIndex] ?? slides[0] ?? null;
  const stageRef = useRef<HTMLDivElement>(null);
  const fx = heroFxSetFor(active?.key, active?.specId);
  const { spellRef, relicRef, creatureRef } = useHeroFx(
    fx,
    `${active?.key ?? 'none'}:${cycle}`,
    reducedMotion,
    stageRef,
  );
  if (!active) return null;

  const view = showcaseMetricViews(metrics);
  const single = slides.length <= 1;
  const heroStyle: CssVars = { ...slideVars(active), '--w-count': slides.length };
  const sprites = active.heroSprites;
  const hasSprites = sprites.length > 0;

  return (
    <section
      className={`welcome-hero${paused ? ' is-paused' : ''}${reducedMotion ? ' is-reduced' : ''}`}
      style={heroStyle}
      data-welcome-hero
      data-active-index={activeIndex}
      data-active-key={active.key}
      data-active-source={active.source}
      aria-roledescription="carousel"
      aria-label="Featured build showcase"
      {...heroHandlers}
    >
      <div className="w-hero-bg" aria-hidden="true">
        <span className="w-stars">
          <i className="w-stars-layer w-stars-a" />
          <i className="w-stars-layer w-stars-b" />
        </span>
        <span className="w-aurora"><i /><i /><i /></span>
        <span className="w-sigil"><HeroSigil /></span>
      </div>

      <div className="w-stage" ref={stageRef} aria-hidden="true">
        <div className="w-portal" key={`portal:${active.key}:${cycle}`}>
          <span className="w-portal-disc" />
          <span className="w-portal-beam" />
          <span className="w-portal-ring" />
          <span className="w-portal-ring r2" />
          <span className="w-portal-ring r3" />
          <span className="w-portal-ring r4" />
          <span className="w-portal-arc" />
          <span className="w-portal-arc a2" />
        </div>
        <span className="w-portal-flash" key={`flash:${cycle}`} />
        <canvas ref={spellRef} id="heroFx" className="w-fx w-fx-spell" width={64} height={64} />
        <canvas ref={relicRef} id="heroRelic" className="w-fx w-fx-relic" width={64} height={64} />
        <canvas ref={creatureRef} id="heroCreature" className="w-fx w-fx-creature" width={64} height={64} />
        <span className="w-dais" />
        <div className="w-art" key={`${active.key}:${cycle}`}>
          {hasSprites ? SPRITE_SLOTS.map((slot) => {
            const sprite = sprites[slot.index];
            if (!sprite) return null;
            return (
              <img
                key={slot.key}
                className={`w-spr ${slot.cls}`}
                data-hero-sprite={slot.key}
                src={assetUrl(sprite) ?? undefined}
                alt=""
                draggable={false}
                decoding="async"
                onError={hideBrokenImage}
              />
            );
          }) : (
            <span className="w-s-main w-main-seal-wrap">
              {active.specIconUrl ? (
                <img className="w-spr w-main-seal" src={active.specIconUrl} alt="" draggable={false} onError={hideBrokenImage} />
              ) : null}
            </span>
          )}
        </div>
        <div className="w-motes">
          {MOTES.map((m, i) => (
            <i key={i} style={{ '--x': m.x, '--y': m.y, '--t': m.t, '--d': m.d, '--dx': m.dx, '--s': m.s } as CssVars} />
          ))}
        </div>
        <div className="w-embers">
          {EMBERS.map((e, i) => (
            <i key={i} style={{ '--x': e.x, '--y': e.y, '--t': e.t, '--d': e.d, '--dx': e.dx, '--s': e.s } as CssVars} />
          ))}
        </div>
        {SPARKS.map((sp, i) => (
          <span key={i} className="w-spark" style={{ '--x': sp.x, '--y': sp.y, '--t': sp.t, '--d': sp.d } as CssVars} />
        ))}
      </div>
      <div className="w-hero-vignette" aria-hidden="true" />

      <div className="w-copy" key={`${active.key}:${cycle}`} data-slide-copy={active.key}>
        <div className="w-seals" aria-hidden="true">
          <span className="w-seal">
            {active.classIconUrl
              ? <img src={active.classIconUrl} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
              : <span className="w-seal-mono">{active.className.slice(0, 1)}</span>}
          </span>
          <span className="w-seal w-seal-spec">
            {active.specIconUrl
              ? <img src={active.specIconUrl} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
              : <span className="w-seal-mono">{(active.specName || '?').slice(0, 1)}</span>}
          </span>
        </div>
        <h1 className="w-name">{active.title}</h1>
        <p className="w-hook">{active.tagline}</p>

        <div className="w-metrics" role="group" aria-label="Simulated metrics" data-hero-metrics>
          {view.map((metric, index) => (
            <span key={metric.key} className={`w-met w-met--${metric.key}`} data-metric={metric.key}>
              <em>{metric.label}</em>
              <b>{metric.value}</b>
              <span className="w-bar" aria-hidden="true">
                <i
                  className={metric.zero ? 'is-zero' : ''}
                  style={{ '--w': `${metric.barPct}%`, '--bd': `${0.2 + index * 0.08}s` } as CssVars}
                />
              </span>
            </span>
          ))}
        </div>

        <p className="w-sim" data-hero-sim>
          {metrics ? (
            <>
              <span className="w-tag-sim">Simulated</span>
              <span className="w-sim-scn">{metrics.scenarioLabel}</span>
            </>
          ) : (
            <span className="w-sim-scn">{scenariosReady ? 'Preparing simulated metrics…' : 'Loading scenario data…'}</span>
          )}
        </p>

        <div className="w-cta-row">
          <Link className="btn btn-primary w-cta w-cta-pri" to={active.ctaTo} data-hero-cta={active.source}>
            <Play size={12} fill="currentColor" aria-hidden="true" />
            {active.ctaLabel}
          </Link>
          <Link className="btn w-cta w-cta-sec" to="/builds" data-hero-browse>
            Browse builds
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
      </div>

      <button
        type="button"
        className="w-arrow w-arrow-prev"
        aria-label="Previous build"
        onClick={onPrev}
        disabled={single}
        data-hero-prev
      >
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="w-arrow w-arrow-next"
        aria-label="Next build"
        onClick={onNext}
        disabled={single}
        data-hero-next
      >
        <ChevronRight size={18} aria-hidden="true" />
      </button>

      <div className="w-dots" role="group" aria-label="Showcase slides">
        {slides.map((slide, index) => {
          const isActive = index === activeIndex;
          return (
            <button
              key={slide.key}
              type="button"
              className={`w-dot${isActive ? ' is-active' : ''}`}
              style={slideVars(slide)}
              onClick={() => onSelect?.(index)}
              aria-label={`Show ${slide.title} (${index + 1} of ${slides.length})`}
              aria-current={isActive ? 'true' : undefined}
              data-hero-dot={index}
              data-slide-key={slide.key}
              data-slide-source={slide.source}
            />
          );
        })}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------
   Data hooks
   -------------------------------------------------------------------------- */

/** Evaluates slides sequentially after paint (cache hits resolve immediately). */
function useShowcaseMetrics(
  slides: ShowcaseSlide[],
  scenariosReady: boolean,
  data: AppData,
  index: DataIndexes,
): Record<string, ShowcaseMetrics> {
  const [metricsByKey, setMetricsByKey] = useState<Record<string, ShowcaseMetrics>>({});
  useEffect(() => {
    if (!scenariosReady) return undefined;
    let cancelled = false;
    const timers: number[] = [];
    const pending: ShowcaseSlide[] = [];
    const cached: Record<string, ShowcaseMetrics> = {};
    for (const slide of slides) {
      const hit = peekShowcaseMetrics(slide);
      if (hit) cached[slide.key] = hit;
      else pending.push(slide);
    }
    if (Object.keys(cached).length > 0) {
      setMetricsByKey((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [key, value] of Object.entries(cached)) {
          if (next[key] !== value) {
            next[key] = value;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    let cursor = 0;
    const step = () => {
      if (cancelled || cursor >= pending.length) return;
      const slide = pending[cursor];
      cursor += 1;
      const result = evaluateShowcaseSlide(slide, data, index);
      if (!cancelled && result) {
        setMetricsByKey((prev) => ({ ...prev, [slide.key]: result }));
      }
      if (!cancelled && cursor < pending.length) timers.push(window.setTimeout(step, 0));
    };
    if (pending.length > 0) timers.push(window.setTimeout(step, 0));
    return () => {
      cancelled = true;
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [slides, scenariosReady, data, index]);
  return metricsByKey;
}

interface CommunityFeedState {
  status: CommunityStatus;
  live: SharedBuildRecord[];
}

/**
 * Approved Shared builds from the Worker feed. Starts after first paint (idle callback),
 * uses the shared IDB response cache inside iruApi, and never blocks or breaks the page:
 * failures resolve to `error`, an empty/disabled feed resolves to `empty`, so the curated
 * fallback stays visible with an honest note until approved Community builds exist.
 */
function useApprovedCommunity(index: DataIndexes): CommunityFeedState {
  const [live, setLive] = useState<SharedBuildRecord[]>([]);
  const [status, setStatus] = useState<CommunityStatus>('idle');
  useEffect(() => {
    let cancelled = false;
    let started = false;
    const run = () => {
      if (started || cancelled) return;
      started = true;
      setStatus('loading');
      getIruApiBaseUrl()
        .then((base) => {
          if (cancelled) return undefined;
          if (!base) {
            setStatus('empty');
            return undefined;
          }
          return fetchLiveSharedBuilds({ apiBaseUrl: base, index, timeoutMs: 4500 })
            .then((records) => {
              if (cancelled) return;
              if (records === null) {
                setStatus('error');
                return;
              }
              setLive(records);
              setStatus(records.length > 0 ? 'ready' : 'empty');
            })
            .catch(() => {
              if (!cancelled) setStatus('error');
            });
        })
        .catch(() => {
          if (!cancelled) setStatus('error');
        });
    };
    let idleId: number | null = null;
    let timer = 0;
    const idleHost = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleHost.requestIdleCallback === 'function') {
      idleId = idleHost.requestIdleCallback(run, { timeout: 1500 });
    } else {
      timer = window.setTimeout(run, 400);
    }
    return () => {
      cancelled = true;
      if (idleId != null && typeof idleHost.cancelIdleCallback === 'function') idleHost.cancelIdleCallback(idleId);
      if (timer) window.clearTimeout(timer);
    };
  }, [index]);
  return { status, live };
}

/* --------------------------------------------------------------------------
   Presentational view (SSR-testable) + page container
   -------------------------------------------------------------------------- */

export interface WelcomeHomeViewProps {
  slides: ShowcaseSlide[];
  activeIndex: number;
  cycle: number;
  paused: boolean;
  reducedMotion: boolean;
  metrics: ShowcaseMetrics | null;
  scenariosReady: boolean;
  heroHandlers?: ShowcaseHeroHandlers;
  onPrev?: () => void;
  onNext?: () => void;
  onSelect?: (index: number) => void;
  savedBuilds: Build[];
  data: AppData;
  index: DataIndexes;
  metricsByKey: Record<string, ShowcaseMetrics>;
  daily: DailyFeatured | null;
  catalogue: ExplorerCatalogue;
  moreLike: MoreLikeMatch[];
  community: ReturnType<typeof communityShowcaseModel>;
  videos: VideosFeedState;
}

export function WelcomeHomeView({
  slides, activeIndex, cycle, paused, reducedMotion, metrics, scenariosReady, heroHandlers,
  onPrev, onNext, onSelect, savedBuilds, data, index, metricsByKey, daily, catalogue, moreLike, community,
  videos,
}: WelcomeHomeViewProps) {
  const dailyMetrics = daily ? metricsByKey[daily.slide.key] ?? null : null;
  const ambientSlide = slides[0] ?? null;
  return (
    <main
      className="welcome-page"
      data-welcome-home
      data-saved-count={savedBuilds.length}
    >
      <WelcomeHero
        slides={slides}
        activeIndex={activeIndex}
        cycle={cycle}
        paused={paused}
        reducedMotion={reducedMotion}
        metrics={metrics}
        scenariosReady={scenariosReady}
        heroHandlers={heroHandlers}
        onPrev={onPrev}
        onNext={onNext}
        onSelect={onSelect}
      />
      <FilmBand />
      <WelcomeAtlas
        savedBuilds={savedBuilds}
        data={data}
        index={index}
        daily={daily}
        dailyMetrics={dailyMetrics}
        catalogue={catalogue}
        ambientSlide={ambientSlide}
        reducedMotion={reducedMotion}
      />
      <RecommendedDeck slides={slides} metricsByKey={metricsByKey} scenariosReady={scenariosReady} />
      <MoreLikeRail
        matches={moreLike}
        metricsByKey={metricsByKey}
        scenariosReady={scenariosReady}
        savedCount={savedBuilds.length}
      />
      <CommunityRail model={community} metricsByKey={metricsByKey} scenariosReady={scenariosReady} />
      <HomeVideosSection feed={videos} />
      <CodexGallery index={index} reducedMotion={reducedMotion} />
    </main>
  );
}

export function WelcomeHomePage() {
  const { data, index } = useAppData();
  const { builds } = useBuilds();
  const navigate = useNavigate();
  const location = useLocation();
  const { ready: scenariosReady } = useEnsureAppDataShards(SCENARIO_SHARDS);
  const reducedMotion = useReducedMotionPref();

  const slides = useMemo(() => curatedShowcaseSlides(data, index), [data, index]);
  const slidesKey = useMemo(() => slides.map((slide) => slide.key).join('|'), [slides]);
  const rotation = useShowcaseRotation(slides.length, slidesKey);
  const activeSlide = slides[rotation.index] ?? slides[0] ?? null;
  const metricsByKey = useShowcaseMetrics(slides, scenariosReady, data, index);
  const activeMetrics = activeSlide ? metricsByKey[activeSlide.key] ?? null : null;

  const todayKey = localDateKey();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- todayKey (local date) intentionally keys the daily pick
  const daily = useMemo(() => dailyFeaturedSlide(slides), [slides, todayKey]);
  const catalogue = useMemo(() => explorerCatalogue(data), [data]);

  const seedShared = useMemo(() => sharedBuildsOf(data), [data]);
  const feed = useApprovedCommunity(index);
  const approvedRecords = useMemo(
    () => mergeSharedBuilds(seedShared, feed.live),
    [seedShared, feed.live],
  );
  const community = useMemo(
    () => communityShowcaseModel({
      seed: seedShared, live: feed.live, status: feed.status, curated: slides, data, index,
    }),
    [seedShared, feed.live, feed.status, slides, data, index],
  );
  const moreLike = useMemo(
    () => moreLikeYours({
      savedBuilds: builds, curated: slides, community: approvedRecords, data, index,
    }),
    [builds, slides, approvedRecords, data, index],
  );
  const videos = useVideosFeed({ defer: true });

  // Legacy root deep links (/?shared=<slug>, /?import=1, /?tab=shared|compare|saved|guides) keep working.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const shared = params.get('shared');
    if (shared) {
      navigate(`/shared/${encodeURIComponent(shared.trim())}`, { replace: true });
      return;
    }
    if (params.get('import') === '1') {
      navigate('/builds?import=1', { replace: true });
      return;
    }
    const tab = params.get('tab');
    if (tab === 'shared' || tab === 'compare' || tab === 'saved' || tab === 'guides') {
      const next = new URLSearchParams(params);
      if (tab === 'saved' || tab === 'guides') next.delete('tab');
      else next.set('tab', tab);
      const qs = next.toString();
      navigate(`/builds${qs ? `?${qs}` : ''}`, { replace: true });
    }
  }, [location.search, navigate]);

  // Warm the remaining hero sprites after first paint so slide changes never flash blank sprites.
  useEffect(() => {
    if (typeof Image === 'undefined') return undefined;
    const timer = window.setTimeout(() => {
      for (const slide of slides) {
        for (const rel of slide.heroSprites) {
          const url = assetUrl(rel);
          if (!url) continue;
          const img = new Image();
          img.decoding = 'async';
          img.src = url;
        }
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [slides]);

  return (
    <WelcomeHomeView
      slides={slides}
      activeIndex={rotation.index}
      cycle={rotation.cycle}
      paused={rotation.paused}
      reducedMotion={rotation.reducedMotion || reducedMotion}
      metrics={activeMetrics}
      scenariosReady={scenariosReady}
      heroHandlers={rotation.heroHandlers}
      onPrev={rotation.goPrev}
      onNext={rotation.goNext}
      onSelect={rotation.goTo}
      savedBuilds={builds}
      data={data}
      index={index}
      metricsByKey={metricsByKey}
      daily={daily}
      catalogue={catalogue}
      moreLike={moreLike}
      community={community}
      videos={videos}
    />
  );
}

