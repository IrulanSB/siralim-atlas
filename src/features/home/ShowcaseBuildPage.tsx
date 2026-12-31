import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties, SyntheticEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChevronLeft, Play, Save, Upload } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { SavedBuildPreviewBody } from './BuildPreviewRail';
import {
  assetUrl, curatedShowcaseSlides, paletteCssVars, type ShowcaseSlide,
} from './welcomeShowcase';
import './buildsRail.css';
import './welcome.css';

type CssVars = CSSProperties & Record<`--${string}`, string | number>;

function hideBrokenImage(event: SyntheticEvent<HTMLImageElement>): void {
  event.currentTarget.hidden = true;
}

function uniqueCopyName(base: string, existingNames: Set<string>): string {
  const root = (base || 'Curated build').trim() || 'Curated build';
  if (!existingNames.has(root.toLowerCase())) return root;
  let n = 2;
  let candidate = `${root} (${n})`;
  while (existingNames.has(candidate.toLowerCase())) {
    n += 1;
    candidate = `${root} (${n})`;
  }
  return candidate;
}

function ShowcaseMissing() {
  return (
    <main className="welcome-showcase" data-showcase-page data-showcase-missing>
      <div className="w-showcase-wrap">
        <div className="w-showcase-missing">
          <h1>Curated build not found</h1>
          <p>That showcase build is not part of the curated rotation.</p>
          <div className="w-showcase-missing-actions">
            <Link className="btn btn-sm btn-primary" to="/">
              <ArrowLeft size={13} aria-hidden="true" /> Back to home
            </Link>
            <Link className="btn btn-sm" to="/builds">Browse builds</Link>
          </div>
        </div>
      </div>
    </main>
  );
}

function ShowcaseHeroArt({ slide }: { slide: ShowcaseSlide }) {
  const art = slide.sprites;
  return (
    <span className="w-showcase-arts" aria-hidden="true">
      {art[3] ? <img src={assetUrl(art[3]) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} /> : null}
      {art[1] ? <img src={assetUrl(art[1]) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} /> : null}
      {art[0] ? <img className="w-sh-main" src={assetUrl(art[0]) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} /> : null}
      {art[2] ? <img src={assetUrl(art[2]) ?? undefined} alt="" draggable={false} decoding="async" onError={hideBrokenImage} /> : null}
    </span>
  );
}

/**
 * Read-only view for a curated showcase build (`/showcase/:slug`). Shows the real build sheet
 * and offers a one-click copy into Saved builds for editing.
 */
export function ShowcaseBuildPage() {
  const { slug } = useParams<{ slug?: string }>();
  const { data, index } = useAppData();
  const { builds, importBuild } = useBuilds();
  const curated = useMemo(() => curatedShowcaseSlides(data, index), [data, index]);
  const slide = curated.find((entry) => entry.slug === slug) ?? null;
  const [savedCopyId, setSavedCopyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSavedCopyId(null);
    setNotice(null);
  }, [slug]);

  if (!slide) return <ShowcaseMissing />;

  const heroStyle = paletteCssVars(slide.palette) as CssVars;
  const specInitial = (slide.specName || '?').slice(0, 1).toUpperCase();

  const copyToMyBuilds = () => {
    const existing = new Set(builds.map((build) => (build.name || '').toLowerCase()));
    const name = uniqueCopyName(slide.build.name || slide.title, existing);
    const created = importBuild({ ...slide.build, name });
    setSavedCopyId(created.id);
    setNotice(`Saved “${created.name}” to your builds.`);
  };

  return (
    <main className="welcome-showcase" style={heroStyle} data-showcase-page data-showcase-slug={slide.slug}>
      <div className="w-showcase-wrap">
        <nav className="w-showcase-crumb" aria-label="Breadcrumb">
          <Link to="/" className="w-showcase-back">
            <ChevronLeft size={13} aria-hidden="true" /> Home
          </Link>
          <Link to="/builds" className="w-showcase-back">Builds</Link>
        </nav>

        <header className="w-showcase-hero">
          <ShowcaseHeroArt slide={slide} />
          <div className="w-showcase-copy">
            <p className="w-showcase-kicker">Curated showcase · read-only</p>
            <h1 className="w-showcase-title">{slide.build.name || slide.title}</h1>
            <div className="w-classline">
              <span className="w-seal" aria-hidden="true">
                {slide.specIconUrl ? (
                  <img src={slide.specIconUrl} alt="" draggable={false} decoding="async" onError={hideBrokenImage} />
                ) : (
                  <span className="w-seal-mono">{specInitial}</span>
                )}
              </span>
              <span className="w-cchip">
                {slide.classIconUrl ? <img src={slide.classIconUrl} alt="" draggable={false} decoding="async" onError={hideBrokenImage} /> : null}
                {slide.className}
              </span>
              <span className="w-spec">{slide.specName}</span>
            </div>
            <p className="w-showcase-tagline">{slide.tagline}</p>
          </div>
          <div className="w-showcase-actions">
            {savedCopyId ? (
              <Link className="btn btn-sm btn-primary" to={`/build/${encodeURIComponent(savedCopyId)}`} data-showcase-open-editor>
                Open in editor <ArrowRight size={13} aria-hidden="true" />
              </Link>
            ) : (
              <button type="button" className="btn btn-sm btn-primary" onClick={copyToMyBuilds} data-showcase-copy>
                <Save size={13} aria-hidden="true" /> Copy to my builds
              </button>
            )}
            <Link className="btn btn-sm" to="/builds" data-showcase-browse>
              <Play size={12} fill="currentColor" aria-hidden="true" /> Browse builds
            </Link>
          </div>
        </header>

        {notice ? <p className="w-showcase-notice" role="status">{notice}</p> : null}

        <section className="w-showcase-sheet" aria-label="Build sheet">
          <SavedBuildPreviewBody
            build={slide.build}
            data={data}
            index={index}
            kicker="Curated showcase build"
          />
        </section>

        <nav className="w-showcase-crumb" aria-label="Showcase links" style={{ marginTop: 12 }}>
          <Link to="/" className="w-showcase-back">
            <ArrowLeft size={13} aria-hidden="true" /> Back to home
          </Link>
          <Link to="/builds?import=1" className="w-showcase-back">
            <Upload size={12} aria-hidden="true" /> Import a build
          </Link>
        </nav>
      </div>
    </main>
  );
}
