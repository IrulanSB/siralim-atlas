import type { CSSProperties, SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Plus, Share2, Upload } from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { formatDamage } from '../../lib/sim/evaluate';
import { FxCanvas } from './ShowcaseCanvas';
import {
  assetUrl, paletteCssVars, savedBuildVisual, sortSavedBuilds,
  type ClassPalette, type SavedBuildVisual, type ShowcaseMetrics, type ShowcaseSlide,
} from './welcomeShowcase';
import {
  codexClassItems, codexCreatureItems, codexRealmItems, codexRelicItems, codexSpecItems,
  codexSpellItems, codexStatusItems, filmBandSpritePaths,
  type CommunityModel, type DailyFeatured, type ExplorerCatalogue, type MoreLikeMatch,
} from './welcomeContent';
import { VideoCard } from '../videos/VideoCard';
import type { VideosFeedState } from '../videos/videoFeed';
import { featuredVideo, homeVideoShelves, sortVideosNewest } from '../videos/videoModel';

export type CssVars = CSSProperties & Record<`--${string}`, string | number>;

export function hideBrokenImage(event: SyntheticEvent<HTMLImageElement>): void {
  event.currentTarget.hidden = true;
}

/** Palette + class-tint custom properties shared by every card and tile. */
export function paletteVars(palette: ClassPalette): CssVars {
  return {
    ...(paletteCssVars(palette) as CssVars),
    '--klass': palette.hex,
    '--klass-rgb': palette.rgb,
  };
}

export function slideVars(slide: ShowcaseSlide): CssVars {
  return paletteVars(slide.palette);
}

/** Short "Simulated <damage> · <scenario>" model line, honest while metrics are pending. */
export function simSummary(metrics: ShowcaseMetrics | null | undefined, scenariosReady: boolean): string {
  if (metrics) return `${formatDamage(metrics.damage)} · ${metrics.scenarioLabel}`;
  return scenariosReady ? 'Evaluating…' : 'Loading scenario data…';
}

export function SectionHead({
  kicker, title, titleId, to, linkLabel,
}: {
  kicker: string;
  title: string;
  titleId?: string;
  to: string;
  linkLabel: string;
}) {
  return (
    <div className="w-sec-head">
      <div className="w-sec-heading">
        <p className="obs-kicker w-sec-kicker">{kicker}</p>
        <h2 className="w-sec-title" id={titleId}>{title}</h2>
      </div>
      <Link className="w-sec-link" to={to}>
        {linkLabel}
        <ArrowRight size={13} aria-hidden="true" />
      </Link>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Film band — auto-scrolling marquee of real battle sprites
   -------------------------------------------------------------------------- */

export function FilmBand({ sprites = filmBandSpritePaths() }: { sprites?: string[] }) {
  const track = [...sprites, ...sprites];
  return (
    <div className="w-film-band" data-film-band aria-hidden="true">
      <div className="w-film-track">
        {track.map((src, i) => (
          <img
            key={`${src}:${i}`}
            src={assetUrl(src) ?? undefined}
            alt=""
            width={40}
            height={40}
            decoding="async"
            draggable={false}
            onError={hideBrokenImage}
          />
        ))}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Your Atlas — Continue, Recent builds, Daily featured, Explorer, Quick actions
   -------------------------------------------------------------------------- */

function ContinueCard({ build, visual, reduced }: { build: Build; visual: SavedBuildVisual; reduced: boolean }) {
  const sprites = (visual.sprites.length > 0 ? visual.sprites : []).slice(0, 3);
  return (
    <Link
      className="w-continue"
      to={`/build/${encodeURIComponent(build.id)}`}
      style={paletteVars(visual.palette)}
      data-continue-card={build.id}
      data-continue-open
      aria-label={`Continue building ${build.name || 'Untitled build'}`}
    >
      <span className="w-continue-kicker">
        <span className="w-seal" aria-hidden="true">
          {visual.specIconUrl
            ? <img src={visual.specIconUrl} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
            : <span className="w-seal-mono">{(visual.specName || '?').slice(0, 1).toUpperCase()}</span>}
        </span>
        Continue
      </span>
      <FxCanvas fx="relicblazefury" className="w-continue-fx" reduced={reduced} />
      <span className="w-continue-art" aria-hidden="true">
        {sprites[2] ? <img className="c" src={assetUrl(sprites[2]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
        {sprites[1] ? <img className="b" src={assetUrl(sprites[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
        {sprites[0] ? <img className="a" src={assetUrl(sprites[0]) ?? undefined} alt="" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
      </span>
      <span className="w-continue-spacer" />
      <span className="w-continue-title">{build.name || 'Untitled build'}</span>
      <span className="w-continue-meta">
        {visual.specName} · {visual.className} · {visual.partyCount} {visual.partyCount === 1 ? 'creature' : 'creatures'}
      </span>
      <span className="btn btn-sm btn-primary w-continue-cta" aria-hidden="true">Continue building</span>
    </Link>
  );
}

function WelcomeStartCard({ ambientSlide, reduced }: { ambientSlide: ShowcaseSlide | null; reduced: boolean }) {
  const sprites = (ambientSlide?.heroSprites ?? []).slice(0, 2);
  return (
    <div className="w-continue is-empty" style={ambientSlide ? slideVars(ambientSlide) : undefined} data-continue-card="empty">
      <span className="w-continue-kicker">Welcome to Atlas</span>
      <FxCanvas fx="relicblazefury" className="w-continue-fx" reduced={reduced} />
      <span className="w-continue-art" aria-hidden="true">
        {sprites[1] ? <img className="b" src={assetUrl(sprites[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
        {sprites[0] ? <img className="a" src={assetUrl(sprites[0]) ?? undefined} alt="" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
      </span>
      <span className="w-continue-spacer" />
      <span className="w-continue-title">Start your first build</span>
      <span className="w-continue-meta">Pick a specialization, add creatures, and compare simulated clears.</span>
      <span className="w-continue-actions">
        <Link className="btn btn-sm btn-primary" to="/builds?new=1" data-empty-new>
          <Plus size={13} aria-hidden="true" />
          New build
        </Link>
        <Link className="btn btn-sm" to="/builds?import=1" data-empty-import>
          <Upload size={13} aria-hidden="true" />
          Import
        </Link>
      </span>
    </div>
  );
}

function RecentBuildCard({ build, visual }: { build: Build; visual: SavedBuildVisual }) {
  const sprites = visual.sprites.slice(0, 2);
  return (
    <Link
      className="w-recent-card"
      to={`/build/${encodeURIComponent(build.id)}`}
      style={paletteVars(visual.palette)}
      data-recent-card={build.id}
    >
      <span className="w-recent-art" aria-hidden="true">
        {sprites.map((sprite, i) => (
          <img key={`${sprite}:${i}`} src={assetUrl(sprite) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} />
        ))}
      </span>
      <span className="w-recent-text">
        <span className="w-recent-name">
          {visual.specIconUrl ? (
            <img className="w-recent-seal" src={visual.specIconUrl} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} />
          ) : null}
          {build.name || 'Untitled build'}
        </span>
        <span className="w-recent-meta">{visual.specName} · {visual.className} · {visual.shortDate}</span>
      </span>
    </Link>
  );
}

export interface WelcomeAtlasProps {
  savedBuilds: Build[];
  data: AppData;
  index: DataIndexes;
  daily: DailyFeatured | null;
  dailyMetrics?: ShowcaseMetrics | null;
  catalogue: ExplorerCatalogue;
  ambientSlide?: ShowcaseSlide | null;
  reducedMotion?: boolean;
}

export function WelcomeAtlas({
  savedBuilds, data, index, daily, dailyMetrics = null, catalogue, ambientSlide = null, reducedMotion = false,
}: WelcomeAtlasProps) {
  const sorted = sortSavedBuilds(savedBuilds);
  const continueBuild = sorted[0] ?? null;
  const recent = sorted.slice(0, 3);
  const continueVisual = continueBuild ? savedBuildVisual(continueBuild, data, index) : null;
  const dailySprites = daily ? (daily.slide.heroSprites.length > 0 ? daily.slide.heroSprites : daily.slide.sprites) : [];
  const classLinks = SHOWCASE_CLASS_LINKS;
  return (
    <section className="w-section w-atlas" id="your-atlas" aria-labelledby="w-atlas-title" data-your-atlas>
      <div className="w-wrap">
        <SectionHead
          kicker="Your Atlas"
          title="Your builds, in motion."
          titleId="w-atlas-title"
          to="/builds"
          linkLabel="All builds"
        />
        <div className="w-atlas-grid">
          {continueBuild && continueVisual ? (
            <ContinueCard build={continueBuild} visual={continueVisual} reduced={reducedMotion} />
          ) : (
            <WelcomeStartCard ambientSlide={ambientSlide} reduced={reducedMotion} />
          )}

          <div className="w-panel w-recent" data-recent-builds>
            <div className="w-panel-head">
              <h3 className="w-panel-title">Recent builds</h3>
              <Link className="w-panel-link" to="/builds">All builds <ArrowRight size={12} aria-hidden="true" /></Link>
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
                  <Link className="btn btn-sm btn-primary" to="/builds?new=1">
                    <Plus size={13} aria-hidden="true" /> New build
                  </Link>
                  <Link className="btn btn-sm" to="/builds?import=1">
                    <Upload size={13} aria-hidden="true" /> Import
                  </Link>
                </span>
              </div>
            )}
          </div>

          {daily ? (
            <Link
              className="w-daily"
              to={`/showcase/${daily.slide.slug ?? ''}`}
              style={slideVars(daily.slide)}
              data-daily-featured={daily.dateKey}
            >
              <span className="w-daily-kicker"><i aria-hidden="true" />Daily featured · {daily.dateLabel}</span>
              <span className="w-daily-title">{daily.slide.title}</span>
              <span className="w-daily-art" aria-hidden="true">
                {dailySprites[2] ? <img className="c" src={assetUrl(dailySprites[2]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                {dailySprites[1] ? <img className="b" src={assetUrl(dailySprites[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                {dailySprites[0] ? <img className="a" src={assetUrl(dailySprites[0]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
              </span>
              <span className="w-daily-foot">
                <span className="w-daily-open">Open pick →</span>
                <span className="w-daily-sim"><b>Simulated</b> {dailyMetrics ? formatDamage(dailyMetrics.damage) : '—'}</span>
              </span>
            </Link>
          ) : null}

          <div className="w-panel w-explorer" data-atlas-explorer>
            <span className="w-explorer-ring" aria-hidden="true"><span><b>5/5</b>classes</span></span>
            <div className="w-explorer-copy">
              <h3 className="w-panel-title w-explorer-title">Atlas Explorer</h3>
              <p className="w-explorer-counts">
                <span data-explorer-count="creatures"><b>{catalogue.creatures}</b> creatures</span>
                <span data-explorer-count="specs"><b>{catalogue.specs}</b> specs</span>
                <span data-explorer-count="scenarios"><b>{catalogue.scenarios}</b> scenarios</span>
              </p>
            </div>
            <div className="w-explorer-classes">
              {classLinks.map((entry) => (
                <Link
                  key={entry.key}
                  className="w-explorer-class"
                  to={`/codex?tab=creatures&cClass=${entry.name}`}
                  style={paletteVars(entry.palette)}
                  data-explorer-class={entry.key}
                >
                  <img src={assetUrl(entry.icon) ?? undefined} alt="" width={24} height={24} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} />
                  <b>{entry.name}</b>
                </Link>
              ))}
            </div>
            <Link className="w-explorer-next" to="/codex?tab=specs" data-explorer-next>
              <em>Next unlock</em>
              <b>Spec constellation</b>
              <span>Explore specs →</span>
            </Link>
          </div>

          <div className="w-quick" aria-label="Quick actions">
            <Link className="w-quick-tile is-primary" to="/builds?new=1" data-quick-action="new">
              <span className="w-quick-ico" aria-hidden="true"><Plus size={15} /></span>
              <span className="w-quick-text">
                <span className="w-quick-label">New build</span>
                <span className="w-quick-sub">Start fresh</span>
              </span>
            </Link>
            <Link className="w-quick-tile" to="/builds?import=1" data-quick-action="import">
              <span className="w-quick-ico" aria-hidden="true"><Upload size={15} /></span>
              <span className="w-quick-text">
                <span className="w-quick-label">Import</span>
                <span className="w-quick-sub">Link or export</span>
              </span>
              <img className="w-quick-art" src={assetUrl('sprites/spr_crits_battle_3601.png') ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} />
            </Link>
            <Link className="w-quick-tile" to="/codex" data-quick-action="codex">
              <span className="w-quick-ico" aria-hidden="true"><BookOpen size={15} /></span>
              <span className="w-quick-text">
                <span className="w-quick-label">Codex</span>
                <span className="w-quick-sub">Open archive</span>
              </span>
              <img className="w-quick-art" src={assetUrl('sprites/spr_crits_battle_2708.png') ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} />
            </Link>
            <Link className="w-quick-tile" to="/builds?tab=shared" data-quick-action="shared">
              <span className="w-quick-ico" aria-hidden="true"><Share2 size={15} /></span>
              <span className="w-quick-text">
                <span className="w-quick-label">Shared</span>
                <span className="w-quick-sub">Approved builds</span>
              </span>
              <img className="w-quick-art" src={assetUrl('sprites/spr_crits_battle_1868.png') ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

const SHOWCASE_CLASS_LINKS = [
  { name: 'Chaos', key: 'chaos', icon: 'sprites/icons/classes/chaos.png', palette: { hex: '#cf7a66', rgb: '207,122,102', deep: '#2a130f', accent: '#f4b49e' } },
  { name: 'Death', key: 'death', icon: 'sprites/icons/classes/death.png', palette: { hex: '#9f92cf', rgb: '159,146,207', deep: '#17132a', accent: '#d2c6f5' } },
  { name: 'Life', key: 'life', icon: 'sprites/icons/classes/life.png', palette: { hex: '#8fb37f', rgb: '143,179,127', deep: '#0f1d12', accent: '#cde9bb' } },
  { name: 'Nature', key: 'nature', icon: 'sprites/icons/classes/nature.png', palette: { hex: '#b8aa62', rgb: '184,170,98', deep: '#1c1a0d', accent: '#ecde9c' } },
  { name: 'Sorcery', key: 'sorcery', icon: 'sprites/icons/classes/sorcery.png', palette: { hex: '#7a9fb0', rgb: '122,159,176', deep: '#0c1822', accent: '#c2e2f1' } },
] as const;

/* --------------------------------------------------------------------------
   Recommended · Starter deck — five curated builds
   -------------------------------------------------------------------------- */

function cardSprites(slide: ShowcaseSlide, count: number): string[] {
  const list = slide.heroSprites.length > 0 ? slide.heroSprites : slide.sprites;
  return list.slice(0, count);
}

export function RecommendedDeck({
  slides, metricsByKey, scenariosReady,
}: {
  slides: ShowcaseSlide[];
  metricsByKey: Record<string, ShowcaseMetrics>;
  scenariosReady: boolean;
}) {
  return (
    <section className="w-section" id="recommended" aria-labelledby="w-rec-title" data-recommended>
      <div className="w-wrap">
        <SectionHead
          kicker="Recommended · Curated"
          title="Choose your legend."
          titleId="w-rec-title"
          to="/builds"
          linkLabel="All builds"
        />
        <div className="w-rec-grid">
          {slides.map((slide) => {
            const art = cardSprites(slide, 4);
            const metrics = metricsByKey[slide.key] ?? null;
            return (
              <Link
                key={slide.key}
                className="w-card w-rec-card"
                to={slide.ctaTo}
                style={slideVars(slide)}
                data-rec-card={slide.slug ?? slide.key}
              >
                <span className="w-card-art" aria-hidden="true">
                  {art[3] ? <img className="d" src={assetUrl(art[3]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  {art[1] ? <img className="b" src={assetUrl(art[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  {art[2] ? <img className="c" src={assetUrl(art[2]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  {art[0] ? <img className="a" src={assetUrl(art[0]) ?? undefined} alt="" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                </span>
                <span className="w-card-body">
                  <span className="w-card-meta">
                    {slide.classIconUrl ? <img className="w-card-cico" src={slide.classIconUrl} alt="" width={16} height={16} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                    <span className="w-card-seal">
                      {slide.specIconUrl ? <img src={slide.specIconUrl} alt="" width={15} height={15} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                    </span>
                    {slide.className} · {slide.specName}
                  </span>
                  <span className="w-card-title">{slide.title}</span>
                  <span className="w-card-tagline">{slide.tagline}</span>
                  <span className="w-card-sim">
                    <b>Simulated</b>
                    {simSummary(metrics, scenariosReady)}
                  </span>
                  <span className="w-card-open">Open build <ArrowRight size={12} aria-hidden="true" /></span>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------
   More like your builds — hidden when the player has no saved builds
   -------------------------------------------------------------------------- */

export function MoreLikeRail({
  matches, metricsByKey, scenariosReady, savedCount,
}: {
  matches: MoreLikeMatch[];
  metricsByKey: Record<string, ShowcaseMetrics>;
  scenariosReady: boolean;
  savedCount: number;
}) {
  if (savedCount <= 0 || matches.length === 0) return null;
  return (
    <section className="w-section w-like-section" id="more-like" aria-labelledby="w-like-title" data-more-like>
      <div className="w-wrap">
        <div className="w-panel w-like-block">
          <div className="w-like-head">
            <div>
              <h2 className="w-like-title" id="w-like-title">More like your builds</h2>
              <p className="w-like-sub">Matched from your saved builds</p>
            </div>
            <Link className="w-panel-link" to="/builds">All saved builds <ArrowRight size={12} aria-hidden="true" /></Link>
          </div>
          <div className="w-like-grid">
            {matches.map((match) => {
              const metrics = match.slideKey ? metricsByKey[match.slideKey] ?? null : null;
              const art = match.sprites.slice(0, 2);
              return (
                <Link
                  key={match.key}
                  className="w-like-card"
                  to={match.href}
                  style={paletteVars(match.palette)}
                  data-like-card={match.key}
                  data-like-kind={match.kind}
                  data-like-reason={match.reasonKind}
                >
                  <span className="w-like-art" aria-hidden="true">
                    {art[0] ? <img src={assetUrl(art[0]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                    {art[1] ? <img src={assetUrl(art[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  </span>
                  <span className="w-like-body">
                    <em className="w-like-reason">{match.reasonText}</em>
                    <b className="w-like-name">{match.title}</b>
                    <span className="w-like-meta">
                      {match.badge === 'Community'
                        ? `Community${match.owner ? ` · by ${match.owner}` : ''}`
                        : `Curated · Simulated ${metrics ? formatDamage(metrics.damage) : '—'}`}
                    </span>
                    <i className="w-like-open">Open build →</i>
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------
   Community — approved Shared builds, or honest curated fallback
   -------------------------------------------------------------------------- */

export function CommunityRail({
  model, metricsByKey, scenariosReady,
}: {
  model: CommunityModel;
  metricsByKey: Record<string, ShowcaseMetrics>;
  scenariosReady: boolean;
}) {
  const approved = model.mode === 'approved';
  return (
    <section
      className="w-section"
      id="community"
      aria-labelledby="w-comm-title"
      data-community
      data-community-mode={model.mode}
      data-community-status={model.status}
    >
      <div className="w-wrap">
        <SectionHead
          kicker={approved ? 'Community · Shared' : 'Community · Curated fallback'}
          title="Built by players."
          titleId="w-comm-title"
          to="/builds?tab=shared"
          linkLabel="Open Shared"
        />
        <div className="w-comm-grid">
          {model.cards.map((card) => {
            const art = card.sprites.slice(0, 3);
            const metrics = card.slideKey ? metricsByKey[card.slideKey] ?? null : null;
            return (
              <Link
                key={card.key}
                className="w-card w-comm-card"
                to={card.href}
                style={paletteVars(card.palette)}
                data-community-card={card.kind}
                data-community-key={card.key}
              >
                <span className={`w-badge${approved ? ' is-community' : ''}`}>{card.badge}</span>
                <span className="w-card-art is-comm" aria-hidden="true">
                  {art[1] ? <img className="b" src={assetUrl(art[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  {art[2] ? <img className="c" src={assetUrl(art[2]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  {art[0] ? <img className="a" src={assetUrl(art[0]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                </span>
                <span className="w-card-body">
                  <span className="w-card-meta">
                    {card.classIconUrl ? <img className="w-card-cico" src={card.classIconUrl} alt="" width={16} height={16} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                    <span className="w-card-seal">
                      {card.specIconUrl ? <img src={card.specIconUrl} alt="" width={15} height={15} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                    </span>
                    {card.className} · {card.specName}
                  </span>
                  <span className="w-card-title">{card.title}</span>
                  <span className="w-card-foot">
                    {approved ? (
                      <span className="w-comm-author">by {card.owner}</span>
                    ) : (
                      <span className="w-card-sim">
                        <b>Simulated</b>
                        {simSummary(metrics, scenariosReady)}
                      </span>
                    )}
                    <span className="w-card-open">Open build <ArrowRight size={12} aria-hidden="true" /></span>
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
        <div className="w-comm-foot">
          <p className="w-rail-note" data-community-note>{model.note}</p>
          <Link className="w-rail-note-link" to="/builds?tab=shared">Submit a build from Shared →</Link>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------
   Videos — curated community YouTube picks with inline click-to-play cards
   -------------------------------------------------------------------------- */

export function HomeVideosSection({ feed }: { feed: VideosFeedState }) {
  const { status, videos, source } = feed;
  const sorted = sortVideosNewest(videos);
  const featured = featuredVideo(sorted);
  const shelves = homeVideoShelves(sorted);
  const loading = status === 'loading';
  return (
    <section
      className="w-section w-videos"
      id="videos"
      aria-labelledby="w-videos-title"
      data-home-videos
      data-videos-state={status}
      data-videos-source={source}
    >
      <div className="w-wrap">
        <SectionHead
          kicker="Videos"
          title="Community videos"
          titleId="w-videos-title"
          to="/videos"
          linkLabel="All videos"
        />
        {loading ? (
          <div className="w-videos-loading" aria-busy="true" data-videos-loading>
            <div className="w-videos-skeleton-featured" aria-hidden="true" />
            <div className="w-videos-skeleton-row" aria-hidden="true">
              <span /><span /><span />
            </div>
            <p className="w-rail-note">Loading videos…</p>
          </div>
        ) : status !== 'ready' || !featured ? (
          <div className="w-panel w-videos-empty" data-videos-empty>
            <p className="w-videos-empty-title">No videos yet</p>
            <p className="w-rail-note">Videos will appear here soon.</p>
          </div>
        ) : (
          <>
            {source === 'fallback' ? (
              <div className="w-videos-fallback" data-videos-fallback>
                <span className="w-badge">Curated fallback</span>
                <p className="w-rail-note" data-videos-fallback-note>
                  Curated fallback — live video feed unavailable.
                </p>
              </div>
            ) : null}
            <div className="w-videos-featured" data-home-video-featured data-featured-video={featured.id}>
              <p className="obs-kicker w-videos-featured-kicker">Featured · Newest</p>
              <VideoCard video={featured} variant="featured" headingLevel={3} />
            </div>
            {shelves.map((shelf) => (
              <div key={shelf.category} className="w-videos-shelf" data-home-video-shelf={shelf.category}>
                <div className="w-videos-shelf-head">
                  <div>
                    <h3 className="w-videos-shelf-title">{shelf.label}</h3>
                    <p className="w-rail-note">{shelf.description}</p>
                  </div>
                  <Link
                    className="w-panel-link"
                    to={`/videos?category=${shelf.category}`}
                    data-home-video-shelf-all={shelf.category}
                  >
                    All {shelf.total} <ArrowRight size={12} aria-hidden="true" />
                  </Link>
                </div>
                <div className="w-videos-grid">
                  {shelf.videos.map((video) => (
                    <VideoCard key={video.id} video={video} headingLevel={4} />
                  ))}
                </div>
              </div>
            ))}
            <div className="w-videos-foot">
              <p className="w-rail-note" data-videos-note>
                Curated from the Siralim Ultimate community on YouTube.
              </p>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------
   Codex visual modules
   -------------------------------------------------------------------------- */

export function CodexGallery({
  index, reducedMotion = false,
}: {
  index: DataIndexes;
  reducedMotion?: boolean;
}) {
  const classes = codexClassItems();
  const specs = codexSpecItems(index);
  const spells = codexSpellItems(index);
  const creatures = codexCreatureItems(index);
  const realms = codexRealmItems();
  const relics = codexRelicItems(index);
  const statuses = codexStatusItems();
  return (
    <section className="w-section" id="codex" aria-labelledby="w-codex-title" data-codex-gallery>
      <div className="w-wrap">
        <SectionHead
          kicker="The Codex"
          title="Five classes. One living codex."
          titleId="w-codex-title"
          to="/codex"
          linkLabel="Open Codex"
        />
        <div className="w-class-grid">
          {classes.map((entry) => (
            <Link
              key={entry.key}
              className="w-class-tile"
              to={entry.href}
              style={paletteVars(SHOWCASE_CLASS_LINKS.find((c) => c.key === entry.key)?.palette ?? SHOWCASE_CLASS_LINKS[0].palette)}
              data-codex-class={entry.key}
            >
              <span className="w-class-mark" aria-hidden="true">
                {entry.iconUrl ? <img src={entry.iconUrl} alt="" width={26} height={26} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
              </span>
              <span className="w-class-art" aria-hidden="true">
                {entry.sprites.map((sprite, i) => (
                  <img key={sprite} className={i === 0 ? 'a' : 'b'} src={assetUrl(sprite) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} />
                ))}
              </span>
              <span className="w-class-body">
                <span className="w-class-name">{entry.name}</span>
                <span className="w-class-go">Explore <ArrowRight size={12} aria-hidden="true" /></span>
              </span>
            </Link>
          ))}
        </div>

        <div className="w-ribbon">
          <div className="w-panel w-curio">
            <div className="w-curio-head">
              <h3 className="w-panel-title">Specializations</h3>
              <Link className="w-panel-link" to="/codex?tab=specs">All specs <ArrowRight size={12} aria-hidden="true" /></Link>
            </div>
            <div className="w-spec-row">
              {specs.map((spec) => (
                <Link key={spec.id} className="w-spec-link" to={spec.href} data-codex-spec={spec.id}>
                  <span className="w-icon-well">{spec.iconUrl ? <img src={spec.iconUrl} alt="" width={24} height={24} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}</span>
                  <b>{spec.name}</b>
                </Link>
              ))}
            </div>
          </div>
          <div className="w-panel w-curio">
            <div className="w-curio-head">
              <h3 className="w-panel-title">Spells in motion</h3>
              <Link className="w-panel-link" to="/codex?tab=spells">All spells <ArrowRight size={12} aria-hidden="true" /></Link>
            </div>
            <div className="w-spell-row">
              {spells.map((spell) => (
                <Link key={spell.id} className="w-fx-link" to={spell.href} data-codex-spell={spell.id}>
                  <span className="w-fx-orb"><FxCanvas fx={spell.fx} offset={spell.offset} reduced={reducedMotion} className="w-fx-canvas" /></span>
                  <b>{spell.name}</b>
                </Link>
              ))}
            </div>
          </div>
        </div>

        <div className="w-crit-row" aria-label="Featured creatures">
          {creatures.map((creature) => (
            <Link key={creature.id} className="w-crit-link" to={creature.href} data-codex-creature={creature.id}>
              {creature.sprite ? (
                <span className="w-crit-art"><img src={assetUrl(creature.sprite) ?? undefined} alt="" width={44} height={44} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /></span>
              ) : null}
              <span className="w-crit-text">
                <b>{creature.name}</b>
                <em>{creature.meta}</em>
              </span>
            </Link>
          ))}
        </div>

        <div className="w-panel w-realm-block">
          <div className="w-curio-head">
            <h3 className="w-panel-title">Realm gates</h3>
            <Link className="w-panel-link" to="/codex?tab=scenarios">Open realms <ArrowRight size={12} aria-hidden="true" /></Link>
          </div>
          <div className="w-realm-strip">
            {realms.map((realm) => (
              <Link key={realm.entry} className="w-realm-link" to={realm.href} data-codex-realm={realm.entry}>
                <span className="w-icon-well is-round">{realm.iconUrl ? <img src={realm.iconUrl} alt="" width={28} height={28} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}</span>
                <b>{realm.label}</b>
              </Link>
            ))}
          </div>
        </div>

        <div className="w-mini-row">
          <div className="w-panel w-curio">
            <div className="w-curio-head">
              <h3 className="w-panel-title">Relics in motion</h3>
              <Link className="w-panel-link" to="/codex?tab=relics">All relics <ArrowRight size={12} aria-hidden="true" /></Link>
            </div>
            <div className="w-relic-row">
              {relics.map((relic) => (
                <Link key={relic.id} className="w-fx-link" to={relic.href} data-codex-relic={relic.id}>
                  <span className="w-fx-orb is-relic">
                    {relic.fx
                      ? <FxCanvas fx={relic.fx} offset={relic.offset} reduced={reducedMotion} className="w-fx-canvas" />
                      : relic.iconUrl
                        ? <img src={relic.iconUrl} alt="" width={30} height={30} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} />
                        : <span className="w-seal-mono">{relic.name.slice(0, 1)}</span>}
                  </span>
                  <b>{relic.name}</b>
                </Link>
              ))}
            </div>
          </div>
          <div className="w-panel w-curio">
            <div className="w-curio-head">
              <h3 className="w-panel-title">Status constellation</h3>
              <Link className="w-panel-link" to="/codex?tab=reference">All statuses <ArrowRight size={12} aria-hidden="true" /></Link>
            </div>
            <div className="w-status-row">
              {statuses.map((status) => (
                <Link key={status.entry} className="w-fx-link" to={status.href} data-codex-status={status.entry}>
                  <span className="w-icon-well is-round is-status">
                    {status.iconUrl ? <img src={status.iconUrl} alt="" width={24} height={24} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  </span>
                  <b>{status.name}</b>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

