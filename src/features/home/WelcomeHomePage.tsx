import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode, SyntheticEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Play, Plus, Share2, Upload,
} from 'lucide-react';
import { useAppData, useEnsureAppDataShards, type DeferredShard } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import {
  assetUrl, atlasTotals, evaluateShowcaseSlide, formattedAtlasTotals, paletteCssVars, peekShowcaseMetrics,
  savedBuildVisual, selectShowcaseSlides, showcaseMetricViews, sortSavedBuilds,
  type AtlasTotals, type SavedBuildVisual, type ShowcaseMetrics, type ShowcaseSlide,
} from './welcomeShowcase';
import { useShowcaseRotation, type ShowcaseHeroHandlers } from './welcomeRotation';
import './welcome.css';

const SCENARIO_SHARDS: readonly DeferredShard[] = ['scenarios'];

type CssVars = CSSProperties & Record<`--${string}`, string | number>;

const EMBERS: ReadonlyArray<{ x: string; y: string; d: string; t: string; dx: string }> = [
  { x: '6%', y: '26%', d: '0s', t: '5.4s', dx: '12px' },
  { x: '14%', y: '34%', d: '1.5s', t: '6.2s', dx: '-10px' },
  { x: '23%', y: '28%', d: '0.7s', t: '5.8s', dx: '14px' },
  { x: '33%', y: '38%', d: '2.3s', t: '6.5s', dx: '-12px' },
  { x: '42%', y: '30%', d: '1.1s', t: '5.3s', dx: '10px' },
  { x: '55%', y: '36%', d: '3.0s', t: '6.1s', dx: '-14px' },
  { x: '65%', y: '27%', d: '0.4s', t: '5.6s', dx: '12px' },
  { x: '74%', y: '37%', d: '1.9s', t: '6.4s', dx: '-10px' },
  { x: '84%', y: '29%', d: '2.7s', t: '5.9s', dx: '14px' },
  { x: '93%', y: '33%', d: '0.9s', t: '5.2s', dx: '-12px' },
];

function hideBrokenImage(event: SyntheticEvent<HTMLImageElement>): void {
  event.currentTarget.hidden = true;
}

/** Inline brand sigil used as the slowly spinning hero backdrop. */
function HeroSigil() {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" focusable="false" aria-hidden="true">
      <path d="M32 6 54.5 19v26L32 58 9.5 45V19Z" fill="#1b211c" stroke="#e2c47a" strokeWidth="3.2" strokeLinejoin="miter" />
      <path d="M32 12.5 48.5 22v20L32 51.5 15.5 42V22Z" fill="none" stroke="#766a3d" strokeWidth="1.6" />
      <path d="M32 13.5 41 31H23Z" fill="#e2c47a" />
      <path d="M32 50.5 23 33H41Z" fill="#c0a25c" />
      <path d="M32 25.5 38.5 32 32 38.5 25.5 32Z" fill="#f0e0b8" />
      <path d="M32 29.5 34.5 32 32 34.5 29.5 32Z" fill="#101310" />
    </svg>
  );
}

function classVars(slide: ShowcaseSlide): CssVars {
  return paletteCssVars(slide.palette) as CssVars;
}

export interface WelcomeHeroProps {
  slides: ShowcaseSlide[];
  activeIndex: number;
  cycle?: number;
  paused?: boolean;
  reducedMotion?: boolean;
  metrics?: ShowcaseMetrics | null;
  scenariosReady?: boolean;
  heroHandlers?: ShowcaseHeroHandlers;
  onPrev?: () => void;
  onNext?: () => void;
  onSelect?: (index: number) => void;
  onScroll?: () => void;
}

/**
 * Eternal Carousel — Director's Cut hero: class-tinted portal arch + nebula backdrop,
 * layered real sprites over a glowing dais, build copy, simulated metrics strip, CTA row,
 * prev/next arrows, progress rail and scroll cue.
 */
export function WelcomeHero({
  slides, activeIndex, cycle = 0, paused = false, reducedMotion = false, metrics = null,
  scenariosReady = true, heroHandlers, onPrev, onNext, onSelect, onScroll,
}: WelcomeHeroProps) {
  const active = slides[activeIndex] ?? slides[0];
  if (!active) return null;
  const view = showcaseMetricViews(metrics);
  const art = active.sprites;
  const specInitial = (active.specName || '?').slice(0, 1).toUpperCase();
  const metricsKey = `${active.key}:${metrics ? 'ready' : 'pending'}`;
  const single = slides.length <= 1;
  const heroStyle: CssVars = {
    ...classVars(active),
    '--w-count': slides.length,
  };

  return (
    <section
      className={`welcome-hero${paused ? ' is-paused' : ''}${reducedMotion ? ' is-reduced' : ''}`}
      style={heroStyle}
      data-welcome-hero
      data-active-index={activeIndex}
      data-active-key={active.key}
      data-active-source={active.source}
      aria-roledescription="carousel"
      aria-label="Build showcase"
      {...heroHandlers}
    >
      <span className="w-stars" aria-hidden="true">
        <i className="w-stars-layer w-stars-a" />
        <i className="w-stars-layer w-stars-b" />
      </span>
      <span className="w-sigil" aria-hidden="true"><HeroSigil /></span>

      <div className="w-scenes" aria-hidden="true">
        {slides.map((slide, index) => (
          <div
            key={slide.key}
            className={`w-scene${index === activeIndex ? ' is-active' : ''}`}
            style={classVars(slide)}
            data-scene-key={slide.key}
          >
            <span className="w-neb w-neb1" />
            <span className="w-neb w-neb2" />
            <span className="w-arch">
              <i className="w-arch-ring" />
              <i className="w-beam" />
            </span>
            <span className="w-dais" />
            <span className="w-embers">
              {EMBERS.map((ember, i) => (
                <i
                  key={i}
                  style={{ '--x': ember.x, '--y': ember.y, '--d': ember.d, '--t': ember.t, '--dx': ember.dx } as CssVars}
                />
              ))}
            </span>
          </div>
        ))}
      </div>
      <span className="w-vignette" aria-hidden="true" />

      <div className="w-hero-inner">
        <div className="w-copy" key={active.key} data-slide-copy={active.key}>
          <p className="w-kicker">A free companion for Siralim Ultimate</p>
          <div className="w-art" aria-hidden="true">
            <span className="w-halo" />
            {art[3] ? (
              <img className="w-spr w-s-far" src={assetUrl(art[3]) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
            ) : null}
            {art[1] ? (
              <img className="w-spr w-s-left" src={assetUrl(art[1]) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
            ) : null}
            <span className="w-main">
              {art[0] ? (
                <img className="w-spr w-s-main" src={assetUrl(art[0]) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
              ) : active.specIconUrl ? (
                <img className="w-main-seal" src={active.specIconUrl} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
              ) : null}
            </span>
            {art[2] ? (
              <img className="w-spr w-s-right" src={assetUrl(art[2]) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
            ) : null}
          </div>

          <div className="w-classline">
            <span className="w-seal" aria-hidden="true">
              {active.specIconUrl ? (
                <img src={active.specIconUrl} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
              ) : (
                <span className="w-seal-mono">{specInitial}</span>
              )}
            </span>
            <span className="w-cchip">
              {active.classIconUrl ? <img src={active.classIconUrl} alt="" draggable={false} decoding="async" onError={hideBrokenImage} /> : null}
              {active.className}
            </span>
            <span className="w-spec">{active.specName}</span>
            <span className={`w-src-chip${active.source === 'saved' ? ' is-saved' : ''}`} data-slide-source-chip={active.source}>
              {active.source === 'saved' ? 'Saved' : 'Curated'}
            </span>
          </div>

          <h1 className="w-name">{active.title}</h1>
          <p className="w-hook">{active.tagline}</p>

          <div className="w-metrics" key={metricsKey} role="group" aria-label="Simulated metrics" data-hero-metrics>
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
            <Link className="w-btn w-btn-pri" to={active.ctaTo} data-hero-cta={active.source}>
              <Play size={13} fill="currentColor" aria-hidden="true" />
              {active.ctaLabel}
            </Link>
            <Link className="w-btn w-btn-sec" to="/builds" data-hero-browse>
              Browse builds
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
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
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="w-arrow w-arrow-next"
        aria-label="Next build"
        onClick={onNext}
        disabled={single}
        data-hero-next
      >
        <ChevronRight size={20} aria-hidden="true" />
      </button>

      <button type="button" className="w-scroll-cue" onClick={onScroll} data-scroll-cue>
        <span>Scroll to explore</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>

      <div className="w-rail" role="group" aria-label="Showcase builds">
        {slides.map((slide, index) => {
          const isActive = index === activeIndex;
          return (
            <button
              key={slide.key}
              type="button"
              className={`w-ind${isActive ? ' is-active' : ''}`}
              style={classVars(slide)}
              onClick={() => onSelect?.(index)}
              aria-label={`Show ${slide.title}${slide.source === 'saved' ? ' (saved build)' : ' (curated showcase)'}`}
              aria-current={isActive ? 'true' : undefined}
              data-hero-dot={index}
              data-slide-key={slide.key}
              data-slide-source={slide.source}
            >
              <span className="w-ind-glow" aria-hidden="true" />
              <span className="w-ind-tab">
                <i className="w-ind-dot" aria-hidden="true" />
                <b>{slide.shortLabel}</b>
              </span>
              <span className="w-ind-bar" aria-hidden="true">
                <i key={`${slide.key}:${cycle}:${isActive ? 'on' : 'off'}`} className="w-ind-fill" />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export interface WelcomeAtlasProps {
  savedBuilds: Build[];
  data: AppData;
  index: DataIndexes;
  totals: AtlasTotals;
  ambientSlide?: ShowcaseSlide | null;
  onNewBuild: () => void;
}

function ContinueCard({ build, visual }: { build: Build; visual: SavedBuildVisual }) {
  const sprites = visual.sprites.slice(0, 2);
  return (
    <div className="w-panel w-continue" style={paletteCssVars(visual.palette) as CssVars} data-continue-card={build.id}>
      <span className="w-continue-art" aria-hidden="true">
        {sprites.map((sprite, i) => (
          <img key={`${sprite}:${i}`} className="w-csprite" src={assetUrl(sprite) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
        ))}
      </span>
      <div className="w-continue-body">
        <p className="w-continue-eyebrow">Continue building</p>
        <h3 className="w-continue-title">{build.name || 'Untitled build'}</h3>
        <p className="w-continue-meta">
          {visual.specName} · {visual.className} · {visual.partyCount} {visual.partyCount === 1 ? 'creature' : 'creatures'} · Updated {visual.longDate}
        </p>
      </div>
      <div className="w-continue-actions">
        <Link className="btn btn-sm btn-primary" to={`/build/${encodeURIComponent(build.id)}`} data-continue-open>
          <Play size={12} fill="currentColor" aria-hidden="true" />
          Continue building
        </Link>
        <Link className="btn btn-sm" to="/builds">All builds</Link>
      </div>
    </div>
  );
}

function WelcomeStartCard({ ambientSlide, onNewBuild }: { ambientSlide?: ShowcaseSlide | null; onNewBuild: () => void }) {
  const sprites = (ambientSlide?.sprites ?? []).slice(0, 2);
  const style = ambientSlide ? (paletteCssVars(ambientSlide.palette) as CssVars) : undefined;
  return (
    <div className="w-panel w-continue is-empty" style={style} data-continue-card="empty">
      <span className="w-continue-art" aria-hidden="true">
        {sprites.map((sprite, i) => (
          <img key={`${sprite}:${i}`} className="w-csprite" src={assetUrl(sprite) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
        ))}
      </span>
      <div className="w-continue-body">
        <p className="w-continue-eyebrow">Welcome to Atlas</p>
        <h3 className="w-continue-title">Start your first build</h3>
        <p className="w-continue-meta">Pick a specialization, add creatures, and compare simulated clears.</p>
      </div>
      <div className="w-continue-actions">
        <button type="button" className="btn btn-sm btn-primary" onClick={onNewBuild} data-empty-new>
          <Plus size={13} aria-hidden="true" />
          New build
        </button>
        <Link className="btn btn-sm" to="/builds?import=1" data-empty-import>
          <Upload size={13} aria-hidden="true" />
          Import
        </Link>
      </div>
    </div>
  );
}

function RecentBuildCard({ build, visual }: { build: Build; visual: SavedBuildVisual }) {
  const sprites = visual.sprites.slice(0, 2);
  return (
    <Link
      className="w-recent-card"
      to={`/build/${encodeURIComponent(build.id)}`}
      style={paletteCssVars(visual.palette) as CssVars}
      data-recent-card={build.id}
    >
      <span className="w-recent-seal" aria-hidden="true">
        {visual.specIconUrl ? (
          <img src={visual.specIconUrl} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
        ) : (
          <span className="w-recent-seal-mono">{(visual.specName || '?').slice(0, 1).toUpperCase()}</span>
        )}
      </span>
      <span className="w-recent-sprites" aria-hidden="true">
        {sprites.map((sprite, i) => (
          <img key={`${sprite}:${i}`} src={assetUrl(sprite) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
        ))}
      </span>
      <span className="w-recent-text">
        <b className="w-recent-name">{build.name || 'Untitled build'}</b>
        <span className="w-recent-meta">{visual.specName} · {visual.className} · {visual.shortDate}</span>
      </span>
    </Link>
  );
}

function AtlasLink({ to, action, icon, label, sub, primary = false }: {
  to: string; action: string; icon: ReactNode; label: string; sub: string; primary?: boolean;
}) {
  return (
    <Link className={`w-quick-tile${primary ? ' is-primary' : ''}`} to={to} data-quick-action={action}>
      <span className="w-quick-ico" aria-hidden="true">{icon}</span>
      <span className="w-quick-text">
        <span className="w-quick-label">{label}</span>
        <span className="w-quick-sub">{sub}</span>
      </span>
    </Link>
  );
}

/**
 * "Your Atlas" dashboard below the hero: continue card (or welcome start state), recent saved
 * build cards, quick actions (New build / Import / Codex / Shared) and real Atlas totals.
 */
export function WelcomeAtlas({
  savedBuilds, data, index, totals, ambientSlide = null, onNewBuild,
}: WelcomeAtlasProps) {
  const sorted = useMemo(() => sortSavedBuilds(savedBuilds), [savedBuilds]);
  const continueBuild = sorted[0] ?? null;
  const recent = sorted.slice(0, 3);
  const continueVisual = continueBuild ? savedBuildVisual(continueBuild, data, index) : null;
  const totalItems = formattedAtlasTotals(totals);

  return (
    <section id="your-atlas" className="w-atlas" aria-labelledby="w-atlas-title" data-your-atlas>
      <div className="w-atlas-head">
        <h2 id="w-atlas-title" className="w-eyebrow">Your Atlas</h2>
        <span className="w-atlas-sub">Auto 6s · saved first, curated fallback</span>
      </div>
      <div className="w-atlas-grid">
        <div className="w-col">
          {continueBuild && continueVisual ? (
            <ContinueCard build={continueBuild} visual={continueVisual} />
          ) : (
            <WelcomeStartCard ambientSlide={ambientSlide} onNewBuild={onNewBuild} />
          )}

          <div className="w-panel w-recent" data-recent-builds>
            <div className="w-panel-head">
              <h3 className="w-panel-title">Recent builds</h3>
              <Link className="w-panel-link" to="/builds">
                All builds
                <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </div>
            {recent.length > 0 ? (
              <div className="w-recent-grid">
                {recent.map((build) => (
                  <RecentBuildCard key={build.id} build={build} visual={savedBuildVisual(build, data, index)} />
                ))}
              </div>
            ) : (
              <div className="w-recent-empty" data-recent-empty>
                <span className="w-recent-empty-text">No saved builds yet — start one or import a build.</span>
                <span className="w-recent-empty-actions">
                  <button type="button" className="btn btn-sm btn-primary" onClick={onNewBuild}>
                    <Plus size={13} aria-hidden="true" />
                    New build
                  </button>
                  <Link className="btn btn-sm" to="/builds?import=1">
                    <Upload size={13} aria-hidden="true" />
                    Import
                  </Link>
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="w-col">
          <div className="w-panel w-quick" data-quick-actions>
            <div className="w-panel-head">
              <h3 className="w-panel-title">Quick actions</h3>
            </div>
            <div className="w-quick-grid">
              <button type="button" className="w-quick-tile is-primary" onClick={onNewBuild} data-quick-action="new">
                <span className="w-quick-ico" aria-hidden="true"><Plus size={15} /></span>
                <span className="w-quick-text">
                  <span className="w-quick-label">New build</span>
                  <span className="w-quick-sub">Blank sheet</span>
                </span>
              </button>
              <AtlasLink
                to="/builds?import=1"
                action="import"
                icon={<Upload size={15} />}
                label="Import"
                sub="Link or export"
              />
              <AtlasLink
                to="/codex"
                action="codex"
                icon={<BookOpen size={15} />}
                label="Codex"
                sub="Creatures & traits"
              />
              <AtlasLink
                to="/shared"
                action="shared"
                icon={<Share2 size={15} />}
                label="Shared"
                sub="Approved builds"
              />
            </div>
          </div>

          <div className="w-panel w-totals" data-atlas-totals>
            <h3 className="w-panel-title w-totals-head">Atlas totals</h3>
            <div className="w-totals-grid">
              {totalItems.map((item) => (
                <div key={item.key} className="w-total" data-atlas-total={item.key}>
                  <b>{item.value}</b>
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Evaluates showcase slides sequentially after paint (cache hits resolve immediately). */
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

export function WelcomeHomePage() {
  const { data, index } = useAppData();
  const { builds, createBuild } = useBuilds();
  const navigate = useNavigate();
  const location = useLocation();
  const { ready: scenariosReady } = useEnsureAppDataShards(SCENARIO_SHARDS);

  const slides = useMemo(() => selectShowcaseSlides(builds, data, index), [builds, data, index]);
  const slidesKey = useMemo(
    () => slides.map((slide) => `${slide.key}@${slide.build.updatedAt}`).join('|'),
    [slides],
  );
  const rotation = useShowcaseRotation(slides.length, slidesKey);
  const activeSlide = slides[rotation.index] ?? slides[0] ?? null;
  const metricsByKey = useShowcaseMetrics(slides, scenariosReady, data, index);
  const activeMetrics = activeSlide ? metricsByKey[activeSlide.key] ?? null : null;
  const totals = useMemo(() => atlasTotals(data), [data]);
  const ambientSlide = useMemo(
    () => slides.find((slide) => slide.source === 'curated') ?? slides[0] ?? null,
    [slides],
  );

  // Keep legacy root deep links working now that `/` is the welcome home.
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

  const startNewBuild = useCallback(() => {
    const created = createBuild();
    navigate(`/build/${created.id}`, { state: { chooseSpec: true } });
  }, [createBuild, navigate]);

  const scrollToAtlas = useCallback(() => {
    const target = document.getElementById('your-atlas');
    if (!target) return;
    const reduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }, []);

  // Keeps the counts reflected in the DOM state attributes (used by tests + smoke).
  const savedCount = builds.length;

  return (
    <main
      className="welcome-page"
      data-welcome-home
      data-saved-count={savedCount}
    >
      <WelcomeHero
        slides={slides}
        activeIndex={rotation.index}
        cycle={rotation.cycle}
        paused={rotation.paused}
        reducedMotion={rotation.reducedMotion}
        metrics={activeMetrics}
        scenariosReady={scenariosReady}
        heroHandlers={rotation.heroHandlers}
        onPrev={rotation.goPrev}
        onNext={rotation.goNext}
        onSelect={rotation.goTo}
        onScroll={scrollToAtlas}
      />
      <WelcomeAtlas
        savedBuilds={builds}
        data={data}
        index={index}
        totals={totals}
        ambientSlide={ambientSlide}
        onNewBuild={startNewBuild}
      />
    </main>
  );
}
