import type { CSSProperties, ReactNode, SyntheticEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Plus, Share2, Upload } from 'lucide-react';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { formatNumber } from '../../lib/format';
import {
  useContextMenu, useContextMenuDelegation, menuItem, menuSeparator,
  type ContextMenuDelegationHandlers, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import { FxCanvas } from './ShowcaseCanvas';
import {
  assetUrl, paletteCssVars, savedBuildVisual, sortSavedBuilds,
  type ApprovedBuildCard, type ClassPalette, type SavedBuildVisual,
} from './welcomeShowcase';
import {
  cardExtraMeta, codexClassItems, codexCreatureItems, codexRealmItems, codexRelicItems,
  codexSpecItems, codexSpellItems, codexStatusItems, filmBandSpritePaths,
  type CommunityModel, type DailyFeatured, type ExplorerCatalogue, type MoreLikeMatch,
} from './welcomeContent';
import { VideoCard } from '../videos/VideoCard';
import { SeriesCard } from '../videos/SeriesCard';
import type { VideosFeedState } from '../videos/videoFeed';
import { featuredVideo, homeVideoShelves, sortSeriesNewest, sortVideosNewest } from '../videos/videoModel';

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

export function slideVars(slide: { palette: ClassPalette }): CssVars {
  return paletteVars(slide.palette);
}

export function SectionHead({
  title, titleId, to, linkLabel,
}: {
  title: string;
  titleId?: string;
  to: string;
  linkLabel: string;
}) {
  return (
    <div className="w-sec-head">
      <h2 className="w-sec-title" id={titleId}>{title}</h2>
      <Link className="w-sec-link" to={to}>
        {linkLabel}
        <ArrowRight size={13} aria-hidden="true" />
      </Link>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Home card context menus — shared ContextMenu (right-click, Shift+F10 /
   ContextMenu key, touch long-press). Links keep navigating normally.
   -------------------------------------------------------------------------- */

export type HomeMenuKind = 'build' | 'saved' | 'codex';

export interface HomeMenuTarget {
  kind: HomeMenuKind;
  href: string;
  name: string;
  author?: string | null;
}

const EDITABLE_SELECTOR = 'input, textarea, select, option, [contenteditable=""], [contenteditable="true"]';

/** Absolute hash-route URL for Copy link (falls back to the hash path outside a document). */
export function homeHashUrl(path: string): string {
  if (typeof window === 'undefined' || !window.location) return `#${path}`;
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#${path}`;
}

/** Pure context-menu entries for build / saved / codex cards. */
export function homeMenuItems(target: HomeMenuTarget, navigate: (to: string) => void): ContextMenuEntry[] {
  const openLabel = target.kind === 'codex' ? 'Open in Codex' : 'Open build';
  const items: ContextMenuEntry[] = [
    menuItem('open', openLabel, () => navigate(target.href)),
    menuItem('copy-link', 'Copy link', () => { void copyTextToClipboard(homeHashUrl(target.href)); }),
    menuItem('copy-name', 'Copy name', () => { void copyTextToClipboard(target.name); }),
  ];
  if (target.author) {
    items.push(menuSeparator('sep-author'));
    items.push(menuItem('copy-author', 'Copy author', () => { void copyTextToClipboard(String(target.author)); }));
  }
  return items;
}

/** Resolve a delegated menu target from the closest `a[data-home-menu]` link. */
export function homeMenuTargetFromElement(target: HTMLElement, container: HTMLElement): HomeMenuTarget | null {
  if (typeof target.closest !== 'function') return null;
  if (target.closest(EDITABLE_SELECTOR)) return null;
  const link = target.closest('a[data-home-menu]') as HTMLElement | null;
  if (!link || !container.contains(link)) return null;
  const kind = link.dataset.homeMenu;
  if (kind !== 'build' && kind !== 'saved' && kind !== 'codex') return null;
  const href = link.dataset.menuHref || link.getAttribute('href') || '';
  const name = link.dataset.menuName || link.textContent?.trim() || '';
  if (!href || !name) return null;
  const author = link.dataset.menuAuthor || null;
  return { kind, href, name, author };
}

export interface HomeLinkMenuBinding {
  menu: ReactNode;
  handlers: ContextMenuDelegationHandlers;
}

/** One ContextMenu per section, delegated to `a[data-home-menu]` cards/links. */
export function useHomeLinkMenu(): HomeLinkMenuBinding {
  const api = useContextMenu();
  const navigate = useNavigate();
  const handlers = useContextMenuDelegation(api, (target, container) => {
    const hit = homeMenuTargetFromElement(target, container);
    if (!hit) return null;
    const anchor = typeof target.closest === 'function'
      ? (target.closest('a[data-home-menu]') as HTMLElement | null)
      : null;
    return {
      items: homeMenuItems(hit, (to) => navigate(to)),
      label: hit.name,
      anchor,
    };
  });
  return { menu: api.menu, handlers };
}

function menuLinkAttrs(kind: HomeMenuKind, href: string, name: string, author?: string | null): Record<string, string> {
  const attrs: Record<string, string> = {
    'data-home-menu': kind,
    'data-menu-href': href,
    'data-menu-name': name,
  };
  if (author) attrs['data-menu-author'] = author;
  return attrs;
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
  const href = `/build/${encodeURIComponent(build.id)}`;
  const title = build.name || 'Untitled build';
  return (
    <Link
      className="w-continue"
      to={href}
      style={paletteVars(visual.palette)}
      data-continue-card={build.id}
      data-continue-open
      aria-label={`Continue building ${title}`}
      {...menuLinkAttrs('saved', href, title)}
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
      <span className="w-continue-title">{title}</span>
      <span className="w-continue-meta">
        {visual.specName} · {visual.className} · {visual.partyCount} {visual.partyCount === 1 ? 'creature' : 'creatures'}
      </span>
      <span className="btn btn-sm btn-primary w-continue-cta" aria-hidden="true">Continue building</span>
    </Link>
  );
}

function WelcomeStartCard({ ambientCard, reduced }: { ambientCard: ApprovedBuildCard | null; reduced: boolean }) {
  const sprites = (ambientCard?.heroSprites ?? []).slice(0, 2);
  return (
    <div className="w-continue is-empty" style={ambientCard ? paletteVars(ambientCard.palette) : undefined} data-continue-card="empty">
      <span className="w-continue-kicker">Continue</span>
      <FxCanvas fx="relicblazefury" className="w-continue-fx" reduced={reduced} />
      <span className="w-continue-art" aria-hidden="true">
        {sprites[1] ? <img className="b" src={assetUrl(sprites[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
        {sprites[0] ? <img className="a" src={assetUrl(sprites[0]) ?? undefined} alt="" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
      </span>
      <span className="w-continue-spacer" />
      <span className="w-continue-title">Start your first build</span>
      <span className="w-continue-meta w-continue-none" data-recent-empty>Recent builds · none yet</span>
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
  const href = `/build/${encodeURIComponent(build.id)}`;
  const title = build.name || 'Untitled build';
  return (
    <Link
      className="w-recent-card"
      to={href}
      style={paletteVars(visual.palette)}
      data-recent-card={build.id}
      {...menuLinkAttrs('saved', href, title)}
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
          {title}
        </span>
        <span className="w-recent-meta">{visual.specName} · {visual.className} · {visual.shortDate}</span>
      </span>
    </Link>
  );
}

function DailyFeaturedCard({ daily }: { daily: DailyFeatured }) {
  const card = daily.card;
  const sprites = card.heroSprites.length > 0 ? card.heroSprites : card.sprites;
  const extra = cardExtraMeta(card);
  return (
    <Link
      className="w-daily"
      to={card.href}
      style={paletteVars(card.palette)}
      data-daily-featured={daily.dateKey}
      data-daily-slug={card.slug}
      {...menuLinkAttrs('build', card.href, card.title, card.owner)}
    >
      <span className="w-daily-head">
        <span className="w-daily-kicker"><i aria-hidden="true" />Daily featured · {daily.dateLabel}</span>
        <span className="w-daily-open">Open build →</span>
      </span>
      <span className="w-daily-body">
        <span className="w-daily-copy">
          <span className="w-daily-title">{card.title}</span>
          <span className="w-daily-meta" data-daily-meta>
            {card.className} · {card.specName} · by {card.owner}
          </span>
          {extra.length > 0 ? (
            <span className="w-daily-meta w-daily-extra" data-daily-extra>{extra.join(' · ')}</span>
          ) : null}
        </span>
        <span className="w-daily-art" aria-hidden="true">
          {sprites[2] ? <img className="c" src={assetUrl(sprites[2]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
          {sprites[1] ? <img className="b" src={assetUrl(sprites[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
          {sprites[0] ? <img className="a" src={assetUrl(sprites[0]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
        </span>
      </span>
    </Link>
  );
}

export interface WelcomeAtlasProps {
  savedBuilds: Build[];
  data: AppData;
  index: DataIndexes;
  daily: DailyFeatured | null;
  catalogue: ExplorerCatalogue;
  ambientCard?: ApprovedBuildCard | null;
  reducedMotion?: boolean;
}

export function WelcomeAtlas({
  savedBuilds, data, index, daily, catalogue, ambientCard = null, reducedMotion = false,
}: WelcomeAtlasProps) {
  const { menu, handlers } = useHomeLinkMenu();
  const sorted = sortSavedBuilds(savedBuilds);
  const continueBuild = sorted[0] ?? null;
  const recent = sorted.slice(0, 3);
  const continueVisual = continueBuild ? savedBuildVisual(continueBuild, data, index) : null;
  const classLinks = SHOWCASE_CLASS_LINKS;
  return (
    <section className="w-section w-atlas" id="your-atlas" aria-labelledby="w-atlas-title" data-your-atlas {...handlers}>
      {menu}
      <div className="w-wrap">
        <SectionHead
          title="Your Atlas"
          titleId="w-atlas-title"
          to="/builds"
          linkLabel="All builds"
        />
        <div className="w-atlas-grid">
          <div className="w-atlas-main">
            {continueBuild && continueVisual ? (
              <ContinueCard build={continueBuild} visual={continueVisual} reduced={reducedMotion} />
            ) : (
              <WelcomeStartCard ambientCard={ambientCard} reduced={reducedMotion} />
            )}

            <div className="w-atlas-side">
              {daily ? <DailyFeaturedCard daily={daily} /> : null}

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
                  <b>Specializations</b>
                  <span>All {catalogue.specs} →</span>
                </Link>
              </div>
            </div>
          </div>

          {recent.length > 0 ? (
            <div className="w-panel w-recent" data-recent-builds>
              <div className="w-panel-head">
                <h3 className="w-panel-title">Recent builds</h3>
              </div>
              <div className="w-recent-grid">
                {recent.map((build) => (
                  <RecentBuildCard key={build.id} build={build} visual={savedBuildVisual(build, data, index)} />
                ))}
              </div>
            </div>
          ) : null}

          <div className="w-quick" aria-label="Quick actions">
            <Link className="w-quick-tile is-primary" to="/builds?new=1" data-quick-action="new">
              <span className="w-quick-ico" aria-hidden="true"><Plus size={14} /></span>
              <span className="w-quick-label">New build</span>
            </Link>
            <Link className="w-quick-tile" to="/builds?import=1" data-quick-action="import">
              <span className="w-quick-ico" aria-hidden="true"><Upload size={14} /></span>
              <span className="w-quick-label">Import</span>
            </Link>
            <Link className="w-quick-tile" to="/codex" data-quick-action="codex">
              <span className="w-quick-ico" aria-hidden="true"><BookOpen size={14} /></span>
              <span className="w-quick-label">Codex</span>
            </Link>
            <Link className="w-quick-tile" to="/builds?tab=shared" data-quick-action="shared">
              <span className="w-quick-ico" aria-hidden="true"><Share2 size={14} /></span>
              <span className="w-quick-label">Shared</span>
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
   Recommended — real approved Shared builds only, compact rail
   -------------------------------------------------------------------------- */

export function RecommendedDeck({ cards }: { cards: ApprovedBuildCard[] }) {
  const { menu, handlers } = useHomeLinkMenu();
  if (cards.length === 0) return null;
  const single = cards.length === 1;
  return (
    <section className="w-section" id="recommended" aria-labelledby="w-rec-title" data-recommended {...handlers}>
      {menu}
      <div className="w-wrap">
        <SectionHead
          title="Recommended"
          titleId="w-rec-title"
          to="/builds?tab=shared"
          linkLabel="All builds"
        />
        <div className={`w-rec-grid${single ? ' is-single' : ''}`}>
          {cards.map((card) => {
            const art = (card.heroSprites.length > 0 ? card.heroSprites : card.sprites).slice(0, 3);
            const extra = cardExtraMeta(card);
            return (
              <Link
                key={card.key}
                className="w-card w-rec-card"
                to={card.href}
                style={paletteVars(card.palette)}
                data-rec-card={card.slug}
                {...menuLinkAttrs('build', card.href, card.title, card.owner)}
              >
                <span className="w-card-art" aria-hidden="true">
                  {art[2] ? <img className="c" src={assetUrl(art[2]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  {art[1] ? <img className="b" src={assetUrl(art[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  {art[0] ? <img className="a" src={assetUrl(art[0]) ?? undefined} alt="" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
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
                  {extra.length > 0 ? (
                    <span className="w-card-extra" data-rec-extra>{extra.join(' · ')}</span>
                  ) : null}
                  <span className="w-rec-foot">
                    <span className="w-rec-author" data-rec-author>by {card.owner}</span>
                    <ArrowRight size={12} aria-hidden="true" />
                  </span>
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
   More like your builds — hidden when the player has no saved builds or matches
   -------------------------------------------------------------------------- */

export function MoreLikeRail({
  matches, savedCount,
}: {
  matches: MoreLikeMatch[];
  savedCount: number;
}) {
  const { menu, handlers } = useHomeLinkMenu();
  if (savedCount <= 0 || matches.length === 0) return null;
  return (
    <section className="w-section w-like-section" id="more-like" aria-labelledby="w-like-title" data-more-like {...handlers}>
      {menu}
      <div className="w-wrap">
        <div className="w-panel w-like-block">
          <div className="w-like-head">
            <h2 className="w-like-title" id="w-like-title">More like your builds</h2>
            <Link className="w-panel-link" to="/builds">All saved builds <ArrowRight size={12} aria-hidden="true" /></Link>
          </div>
          <div className="w-like-grid">
            {matches.map((match) => {
              const art = match.sprites.slice(0, 2);
              const extra = match.extra ?? [];
              return (
                <Link
                  key={match.key}
                  className="w-like-card"
                  to={match.href}
                  style={paletteVars(match.palette)}
                  data-like-card={match.key}
                  data-like-kind={match.kind}
                  data-like-reason={match.reasonKind}
                  {...menuLinkAttrs('build', match.href, match.title, match.owner)}
                >
                  <span className="w-like-art" aria-hidden="true">
                    {art[0] ? <img src={assetUrl(art[0]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                    {art[1] ? <img src={assetUrl(art[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  </span>
                  <span className="w-like-body">
                    <em className="w-like-reason">{match.reasonText}</em>
                    <b className="w-like-name">{match.title}</b>
                    <span className="w-like-meta">
                      {match.className} · {match.specName}{match.owner ? ` · by ${match.owner}` : ''}
                    </span>
                    {extra.length > 0 ? (
                      <span className="w-like-meta w-like-extra">{extra.join(' · ')}</span>
                    ) : null}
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
   Community — real approved Shared builds only + Share yours tile
   -------------------------------------------------------------------------- */

export function CommunityRail({ model }: { model: CommunityModel }) {
  const { menu, handlers } = useHomeLinkMenu();
  const single = model.cards.length === 1;
  return (
    <section
      className="w-section w-community"
      id="community"
      aria-labelledby="w-comm-title"
      data-community
      data-community-mode={model.mode}
      data-community-status={model.status}
      {...handlers}
    >
      {menu}
      <div className="w-wrap">
        <SectionHead
          title="Community builds"
          titleId="w-comm-title"
          to="/builds?tab=shared"
          linkLabel="Open Shared"
        />
        <div className={`w-comm-grid${single ? ' is-single' : ''}${model.cards.length === 0 ? ' is-empty' : ''}`}>
          {model.cards.map((card) => {
            const art = card.sprites.slice(0, 3);
            const extra = cardExtraMeta(card);
            return (
              <Link
                key={card.key}
                className={`w-card w-comm-card${single ? ' is-wide' : ''}`}
                to={card.href}
                style={paletteVars(card.palette)}
                data-community-card="approved"
                data-community-key={card.key}
                {...menuLinkAttrs('build', card.href, card.title, card.owner)}
              >
                <span className="w-badge is-community">{card.badge}</span>
                <span className="w-card-art is-comm" aria-hidden="true">
                  {art[1] ? <img className="b" src={assetUrl(art[1]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  {art[2] ? <img className="c" src={assetUrl(art[2]) ?? undefined} alt="" loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  {art[0] ? <img className="a" src={assetUrl(art[0]) ?? undefined} alt="" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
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
                  {extra.length > 0 ? (
                    <span className="w-card-extra" data-comm-extra>{extra.join(' · ')}</span>
                  ) : null}
                  <span className="w-card-foot">
                    <span className="w-comm-author">by {card.owner}</span>
                    <span className="w-comm-open">Open build →</span>
                  </span>
                </span>
              </Link>
            );
          })}
          <Link className="w-comm-share" to="/builds?tab=shared" data-community-share>
            <span className="w-comm-share-plus" aria-hidden="true"><Plus size={14} /></span>
            <span className="w-comm-share-copy">
              <span className="w-comm-share-title">Share yours</span>
              <span className="w-comm-share-sub">Submit a build →</span>
            </span>
          </Link>
        </div>
        {model.cards.length === 0 ? (
          <div className="w-comm-foot">
            <p className="w-rail-note" data-community-note>{model.note}</p>
          </div>
        ) : null}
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
  const series = sortSeriesNewest(Array.isArray(feed.series) ? feed.series : []);
  const featured = featuredVideo(sorted);
  const shelves = homeVideoShelves(sorted, featured?.id ?? null);
  const loading = status === 'loading';
  const ready = status === 'ready';
  const hasContent = ready && (!!featured || series.length > 0);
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
          title="Videos"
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
        ) : !hasContent ? (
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
            {featured ? (
              <div className="w-videos-featured" data-home-video-featured data-featured-video={featured.id}>
                <VideoCard video={featured} variant="featured" headingLevel={3} />
              </div>
            ) : null}
            {series.length > 0 ? (
              <div className="w-videos-shelf w-videos-series" data-home-video-series>
                <div className="w-videos-shelf-head">
                  <h3 className="w-videos-shelf-title">Series</h3>
                </div>
                <div className={`w-videos-grid w-videos-series-grid${series.length <= 3 ? ' is-three' : ''}`}>
                  {series.map((entry) => (
                    <SeriesCard key={entry.id} series={entry} headingLevel={4} />
                  ))}
                </div>
              </div>
            ) : null}
            {shelves.map((shelf) => (
              <div key={shelf.category} className="w-videos-shelf" data-home-video-shelf={shelf.category}>
                <div className="w-videos-shelf-head">
                  <h3 className="w-videos-shelf-title">{shelf.label}</h3>
                  <Link
                    className="w-panel-link"
                    to={`/videos?category=${shelf.category}`}
                    data-home-video-shelf-all={shelf.category}
                  >
                    All {shelf.total} <ArrowRight size={12} aria-hidden="true" />
                  </Link>
                </div>
                {shelf.videos.length > 0 ? (
                  <div className={`w-videos-grid${shelf.videos.length <= 3 ? ' is-three' : ''}`}>
                    {shelf.videos.map((video) => (
                      <VideoCard key={video.id} video={video} headingLevel={4} />
                    ))}
                  </div>
                ) : (
                  <p className="w-videos-shelf-empty" data-home-video-shelf-empty={shelf.category}>
                    No videos in this category yet.
                  </p>
                )}
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------
   Codex visual modules — colorful gallery (real data, icons, sprites, FX)
   -------------------------------------------------------------------------- */

export function CodexGallery({
  index, reducedMotion = false,
}: {
  index: DataIndexes;
  reducedMotion?: boolean;
}) {
  const { menu, handlers } = useHomeLinkMenu();
  const classes = codexClassItems();
  const specs = codexSpecItems(index);
  const spells = codexSpellItems(index);
  const creatures = codexCreatureItems(index);
  const realms = codexRealmItems();
  const relics = codexRelicItems(index);
  const statuses = codexStatusItems();
  const specTotal = formatNumber(index.specById.size || specs.length);
  return (
    <section className="w-section w-codex" id="codex" aria-labelledby="w-codex-title" data-codex-gallery {...handlers}>
      {menu}
      <div className="w-wrap">
        <SectionHead
          title="Codex"
          titleId="w-codex-title"
          to="/codex"
          linkLabel="Open Codex"
        />
        <div className="w-codex-panels">
          <div className="w-panel w-cdx-panel is-classes" data-codex-panel="classes">
            <div className="w-curio-head">
              <h3 className="w-panel-title">Classes</h3>
              <Link className="w-panel-link" to="/codex?tab=creatures">All classes <ArrowRight size={12} aria-hidden="true" /></Link>
            </div>
            <div className="w-class-grid">
              {classes.map((entry) => (
                <Link
                  key={entry.key}
                  className="w-class-tile"
                  to={entry.href}
                  style={paletteVars(entry.palette)}
                  data-codex-class={entry.key}
                  {...menuLinkAttrs('codex', entry.href, entry.name)}
                >
                  <span className="w-class-mark" aria-hidden="true">
                    {entry.iconUrl ? <img src={entry.iconUrl} alt="" width={26} height={26} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}
                  </span>
                  <span className="w-class-art" aria-hidden="true">
                    {entry.sprites.map((sprite, i) => (
                      <img key={sprite} className={i === 0 ? 'a' : 'b'} src={assetUrl(sprite) ?? undefined} alt="" width={58} height={58} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} />
                    ))}
                  </span>
                  <span className="w-class-body">
                    <span className="w-class-name">{entry.name}</span>
                    <span className="w-class-bar" aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </div>

          <div className="w-panel w-cdx-panel is-specs" data-codex-panel="specs">
            <div className="w-curio-head">
              <h3 className="w-panel-title">Specializations</h3>
              <Link className="w-panel-link" to="/codex?tab=specs">All {specTotal} <ArrowRight size={12} aria-hidden="true" /></Link>
            </div>
            <div className="w-spec-row">
              {specs.map((spec) => (
                <Link
                  key={spec.id}
                  className="w-spec-link"
                  to={spec.href}
                  data-codex-spec={spec.id}
                  {...menuLinkAttrs('codex', spec.href, spec.name)}
                >
                  <span className="w-icon-well">{spec.iconUrl ? <img src={spec.iconUrl} alt="" width={24} height={24} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}</span>
                  <b>{spec.name}</b>
                </Link>
              ))}
            </div>
          </div>

          <div className="w-codex-2col">
            <div className="w-panel w-cdx-panel is-spells" data-codex-panel="spells">
              <div className="w-curio-head">
                <h3 className="w-panel-title">Spells</h3>
                <Link className="w-panel-link" to="/codex?tab=spells">All <ArrowRight size={12} aria-hidden="true" /></Link>
              </div>
              <div className="w-spell-row">
                {spells.map((spell) => (
                  <Link
                    key={spell.id}
                    className="w-fx-link"
                    to={spell.href}
                    data-codex-spell={spell.id}
                    style={{ '--w-rgb': spell.accent } as CssVars}
                    {...menuLinkAttrs('codex', spell.href, spell.name)}
                  >
                    <span className="w-fx-orb">
                      <FxCanvas fx={spell.fx} offset={spell.offset} reduced={reducedMotion} className="w-fx-canvas" />
                    </span>
                    <b>{spell.name}</b>
                  </Link>
                ))}
              </div>
            </div>

            <div className="w-panel w-cdx-panel is-relics" data-codex-panel="relics">
              <div className="w-curio-head">
                <h3 className="w-panel-title">Relics</h3>
                <Link className="w-panel-link" to="/codex?tab=relics">All <ArrowRight size={12} aria-hidden="true" /></Link>
              </div>
              <div className="w-relic-row">
                {relics.map((relic) => (
                  <Link
                    key={relic.id}
                    className="w-fx-link"
                    to={relic.href}
                    data-codex-relic={relic.id}
                    style={{ '--w-rgb': relic.accent } as CssVars}
                    {...menuLinkAttrs('codex', relic.href, relic.name)}
                  >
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
          </div>

          <div className="w-panel w-cdx-panel is-creatures" data-codex-panel="creatures">
            <div className="w-curio-head">
              <h3 className="w-panel-title">Creatures</h3>
              <Link className="w-panel-link" to="/codex?tab=creatures">All <ArrowRight size={12} aria-hidden="true" /></Link>
            </div>
            <div className="w-crit-row" aria-label="Featured creatures">
              {creatures.map((creature) => (
                <Link
                  key={creature.id}
                  className="w-crit-link"
                  to={creature.href}
                  data-codex-creature={creature.id}
                  style={paletteVars(creature.palette)}
                  {...menuLinkAttrs('codex', creature.href, creature.name)}
                >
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
          </div>

          <div className="w-panel w-cdx-panel is-realms" data-codex-panel="realms">
            <div className="w-curio-head">
              <h3 className="w-panel-title">Realms</h3>
              <Link className="w-panel-link" to="/codex?tab=scenarios">All <ArrowRight size={12} aria-hidden="true" /></Link>
            </div>
            <div className="w-realm-strip">
              {realms.map((realm) => (
                <Link
                  key={realm.entry}
                  className="w-realm-link"
                  to={realm.href}
                  data-codex-realm={realm.entry}
                  style={{ '--w-rgb': realm.accent } as CssVars}
                  {...menuLinkAttrs('codex', realm.href, realm.label)}
                >
                  <span className="w-icon-well is-round">{realm.iconUrl ? <img src={realm.iconUrl} alt="" width={28} height={28} loading="lazy" decoding="async" draggable={false} onError={hideBrokenImage} /> : null}</span>
                  <b>{realm.label}</b>
                </Link>
              ))}
            </div>
          </div>

          <div className="w-panel w-cdx-panel is-statuses" data-codex-panel="statuses">
            <div className="w-curio-head">
              <h3 className="w-panel-title">Statuses</h3>
              <Link className="w-panel-link" to="/codex?tab=reference">All <ArrowRight size={12} aria-hidden="true" /></Link>
            </div>
            <div className="w-status-row">
              {statuses.map((status) => (
                <Link
                  key={status.entry}
                  className="w-fx-link"
                  to={status.href}
                  data-codex-status={status.entry}
                  style={{ '--w-rgb': status.accent } as CssVars}
                  {...menuLinkAttrs('codex', status.href, status.name)}
                >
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
