import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Play, Plus, Share2 } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import type { AppData, Build, DataIndexes, SharedBuildRecord } from '../../lib/types';
import { fetchLiveSharedBuilds, getIruApiBaseUrl, mergeSharedBuilds } from '../../lib/iruApi';
import { sharedBuildsOf } from '../../lib/sharedBuilds';
import { useReducedMotionPref, useHeroFx } from './ShowcaseCanvas';
import { heroFxSetFor } from './showcaseFx';
import {
  APPROVED_HERO_LIMIT, APPROVED_RECOMMENDED_LIMIT, approvedBuildCards, assetUrl,
  paletteCssVars, paletteForClass, type ApprovedBuildCard,
} from './welcomeShowcase';
import {
  communityModelFromCards, dailyFeaturedCard, explorerCatalogue, localDateKey, moreLikeYours,
  type CommunityModel, type CommunityStatus, type DailyFeatured, type ExplorerCatalogue,
  type MoreLikeMatch,
} from './welcomeContent';
import { useShowcaseRotation, type ShowcaseHeroHandlers } from './welcomeRotation';
import {
  CodexGallery, CommunityRail, FilmBand, HomeVideosSection, MoreLikeRail, RecommendedDeck,
  WelcomeAtlas, hideBrokenImage, paletteVars, type CssVars,
} from './WelcomeSections';
import { useVideosFeed, type VideosFeedState } from '../videos/videoFeed';
import '../videos/videos.css';
import './welcome.css';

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

const BRAND_PALETTE = paletteForClass('');

/** Honest one-line hero state when no approved Shared builds are available. */
export function heroBrandLine(status: CommunityStatus): string {
  if (status === 'loading' || status === 'idle') return 'Loading approved community builds…';
  if (status === 'error') return "Couldn't load community builds.";
  return 'No approved community builds yet.';
}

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
   Hero — Living Portal for real approved Shared builds (3 real FX layers)
   -------------------------------------------------------------------------- */

export interface WelcomeHeroProps {
  /** Up to 5 newest approved Shared builds (real builds only). Empty → brand portal. */
  slides: ApprovedBuildCard[];
  /** Approved feed status (drives the honest brand-portal line when slides is empty). */
  status?: CommunityStatus;
  activeIndex: number;
  /** Increments on every slide change / jump / pause-resume so FX + transitions restart. */
  cycle?: number;
  paused?: boolean;
  reducedMotion?: boolean;
  heroHandlers?: ShowcaseHeroHandlers;
  onPrev?: () => void;
  onNext?: () => void;
  onSelect?: (index: number) => void;
}

export function WelcomeHero({
  slides, status = 'empty', activeIndex, cycle = 0, paused = false, reducedMotion = false,
  heroHandlers, onPrev, onNext, onSelect,
}: WelcomeHeroProps) {
  const active = slides[activeIndex] ?? slides[0] ?? null;
  const stageRef = useRef<HTMLDivElement>(null);
  const fx = active?.fx ?? heroFxSetFor(null, null);
  const { spellRef, relicRef, creatureRef } = useHeroFx(
    fx,
    `${active?.key ?? 'brand'}:${cycle}`,
    reducedMotion,
    stageRef,
  );
  const multi = slides.length > 1;
  const heroStyle: CssVars = {
    ...paletteVars(active ? active.palette : BRAND_PALETTE),
    '--w-count': slides.length,
  };
  const sprites = active?.heroSprites ?? [];
  const hasSprites = sprites.length > 0;
  const hook = active
    ? (active.description || `${active.className} · ${active.specName} · by ${active.owner}`)
    : '';

  return (
    <section
      className={`welcome-hero${paused ? ' is-paused' : ''}${reducedMotion ? ' is-reduced' : ''}${active ? '' : ' is-brand'}`}
      style={heroStyle}
      data-welcome-hero
      data-active-index={activeIndex}
      data-active-key={active ? active.key : 'brand'}
      data-active-source={active ? 'shared' : 'brand'}
      data-hero-empty={active ? undefined : status}
      aria-roledescription={multi ? 'carousel' : undefined}
      aria-label={active ? 'Featured approved build showcase' : 'Siralim Atlas'}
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
        <div className="w-portal" key={`portal:${active?.key ?? 'brand'}:${cycle}`}>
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
        <div className="w-art" key={`${active?.key ?? 'brand'}:${cycle}`}>
          {active && hasSprites ? SPRITE_SLOTS.map((slot) => {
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
          }) : active ? (
            <span className="w-s-main w-main-seal-wrap">
              {(active.specIconUrl || active.classIconUrl) ? (
                <img
                  className="w-spr w-main-seal"
                  src={(active.specIconUrl || active.classIconUrl) ?? undefined}
                  alt=""
                  draggable={false}
                  onError={hideBrokenImage}
                />
              ) : null}
            </span>
          ) : (
            <span className="w-s-main w-main-seal-wrap">
              <span className="w-brand-seal"><HeroSigil /></span>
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

      {active ? (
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
          <p className="w-hook" data-hero-hook>{hook}</p>

          <div className="w-hero-meta" role="group" aria-label="Build details" data-hero-meta>
            <span className="w-hm" data-hero-meta-cell="author">
              <em>Author</em>
              <b>{active.owner}</b>
            </span>
            <span className="w-hm" data-hero-meta-cell="class">
              <em>Class</em>
              <b>{active.className}</b>
            </span>
            <span className="w-hm" data-hero-meta-cell="spec">
              <em>Spec</em>
              <b>{active.specName}</b>
            </span>
            {active.stageLabel ? (
              <span className="w-hm" data-hero-meta-cell="era">
                <em>Era</em>
                <b>{active.stageLabel}</b>
              </span>
            ) : null}
            {active.rd != null ? (
              <span className="w-hm" data-hero-meta-cell="rd">
                <em>Realm depth</em>
                <b>RD {active.rd}</b>
              </span>
            ) : null}
          </div>
          {active.tags.length > 0 ? (
            <p className="w-hero-tags" data-hero-tags>
              {active.tags.map((tag) => <span key={tag} className="w-hero-tag">{tag}</span>)}
            </p>
          ) : null}

          <div className="w-cta-row">
            <Link className="btn btn-primary w-cta w-cta-pri" to={active.href} data-hero-cta="shared">
              <Play size={12} fill="currentColor" aria-hidden="true" />
              Open build
            </Link>
            <Link className="btn w-cta w-cta-sec" to="/builds" data-hero-browse>
              Browse builds
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="w-copy w-copy-brand" data-slide-copy="brand">
          <div className="w-seals" aria-hidden="true">
            <span className="w-seal"><span className="w-seal-mono">A</span></span>
          </div>
          <h1 className="w-name">Siralim Atlas</h1>
          <p className="w-hook" data-hero-brand-line>{heroBrandLine(status)}</p>
          <div className="w-cta-row">
            <Link className="btn btn-primary w-cta w-cta-pri" to="/builds?tab=shared" data-hero-cta="brand">
              <Share2 size={12} aria-hidden="true" />
              Submit a build
            </Link>
            <Link className="btn w-cta w-cta-sec" to="/builds?new=1" data-hero-new>
              <Plus size={13} aria-hidden="true" />
              New build
            </Link>
          </div>
        </div>
      )}

      {multi ? (
        <>
          <button
            type="button"
            className="w-arrow w-arrow-prev"
            aria-label="Previous build"
            onClick={onPrev}
            data-hero-prev
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="w-arrow w-arrow-next"
            aria-label="Next build"
            onClick={onNext}
            data-hero-next
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <div className="w-dots" role="group" aria-label="Showcase builds">
            {slides.map((slide, index) => {
              const isActive = index === activeIndex;
              return (
                <button
                  key={slide.key}
                  type="button"
                  className={`w-dot${isActive ? ' is-active' : ''}`}
                  style={paletteCssVars(slide.palette) as CssVars}
                  onClick={() => onSelect?.(index)}
                  aria-label={`Show ${slide.title} (${index + 1} of ${slides.length})`}
                  aria-current={isActive ? 'true' : undefined}
                  data-hero-dot={index}
                  data-slide-key={slide.key}
                  data-slide-source="shared"
                />
              );
            })}
          </div>
        </>
      ) : null}
    </section>
  );
}

/* --------------------------------------------------------------------------
   Data hooks
   -------------------------------------------------------------------------- */

interface CommunityFeedState {
  status: CommunityStatus;
  live: SharedBuildRecord[];
}

/**
 * Approved Shared builds from the Worker feed. Starts after first paint (idle callback),
 * uses the shared IDB response cache inside iruApi, and never blocks or breaks the page:
 * failures resolve to `error`, an empty/disabled feed resolves to `empty`. These real
 * approved builds are the only homepage showcase source (no curated fallback).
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
  slides: ApprovedBuildCard[];
  heroStatus: CommunityStatus;
  activeIndex: number;
  cycle: number;
  paused: boolean;
  reducedMotion: boolean;
  heroHandlers?: ShowcaseHeroHandlers;
  onPrev?: () => void;
  onNext?: () => void;
  onSelect?: (index: number) => void;
  savedBuilds: Build[];
  data: AppData;
  index: DataIndexes;
  daily: DailyFeatured | null;
  catalogue: ExplorerCatalogue;
  moreLike: MoreLikeMatch[];
  recommended: ApprovedBuildCard[];
  community: CommunityModel;
  videos: VideosFeedState;
}

export function WelcomeHomeView({
  slides, heroStatus, activeIndex, cycle, paused, reducedMotion, heroHandlers, onPrev, onNext,
  onSelect, savedBuilds, data, index, daily, catalogue, moreLike, recommended, community, videos,
}: WelcomeHomeViewProps) {
  const ambientCard = slides[0] ?? null;
  return (
    <main
      className="welcome-page"
      data-welcome-home
      data-saved-count={savedBuilds.length}
    >
      <WelcomeHero
        slides={slides}
        status={heroStatus}
        activeIndex={activeIndex}
        cycle={cycle}
        paused={paused}
        reducedMotion={reducedMotion}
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
        catalogue={catalogue}
        ambientCard={ambientCard}
        reducedMotion={reducedMotion}
      />
      <RecommendedDeck cards={recommended} />
      <MoreLikeRail matches={moreLike} savedCount={savedBuilds.length} />
      <CommunityRail model={community} />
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
  const reducedMotion = useReducedMotionPref();

  const todayKey = localDateKey();
  const seedShared = useMemo(() => sharedBuildsOf(data), [data]);
  const feed = useApprovedCommunity(index);
  const approvedRecords = useMemo(
    () => mergeSharedBuilds(seedShared, feed.live),
    [seedShared, feed.live],
  );
  const approved = useMemo(
    () => approvedBuildCards(approvedRecords, index),
    [approvedRecords, index],
  );
  const heroSlides = useMemo(() => approved.slice(0, APPROVED_HERO_LIMIT), [approved]);
  const recommended = useMemo(() => approved.slice(0, APPROVED_RECOMMENDED_LIMIT), [approved]);
  const slidesKey = useMemo(() => heroSlides.map((card) => card.key).join('|'), [heroSlides]);
  const rotation = useShowcaseRotation(heroSlides.length, slidesKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- todayKey (local date) intentionally keys the daily pick
  const daily = useMemo(() => dailyFeaturedCard(approved), [approved, todayKey]);
  const catalogue = useMemo(() => explorerCatalogue(data), [data]);
  const community = useMemo(
    () => communityModelFromCards(approved, feed.status),
    [approved, feed.status],
  );
  const moreLike = useMemo(
    () => moreLikeYours({ savedBuilds: builds, community: approvedRecords, index }),
    [builds, approvedRecords, index],
  );
  const videos = useVideosFeed({ defer: true });
  const heroStatus: CommunityStatus = approved.length > 0 ? 'ready' : feed.status;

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
      for (const card of heroSlides) {
        for (const rel of card.heroSprites) {
          const url = assetUrl(rel);
          if (!url) continue;
          const img = new Image();
          img.decoding = 'async';
          img.src = url;
        }
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [heroSlides]);

  return (
    <WelcomeHomeView
      slides={heroSlides}
      heroStatus={heroStatus}
      activeIndex={rotation.index}
      cycle={rotation.cycle}
      paused={rotation.paused}
      reducedMotion={rotation.reducedMotion || reducedMotion}
      heroHandlers={rotation.heroHandlers}
      onPrev={rotation.goPrev}
      onNext={rotation.goNext}
      onSelect={rotation.goTo}
      savedBuilds={builds}
      data={data}
      index={index}
      daily={daily}
      catalogue={catalogue}
      moreLike={moreLike}
      recommended={recommended}
      community={community}
      videos={videos}
    />
  );
}
