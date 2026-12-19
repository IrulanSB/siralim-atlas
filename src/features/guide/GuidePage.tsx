import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, Award, BadgeCheck, ChevronRight, Coins, Crown, ExternalLink, FileText, Gem, GitMerge, Hammer,
  Landmark, Layers, ListChecks, MapPin, ScrollText, Shield, Sparkles, Users, type LucideIcon,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild } from '../../lib/store';
import {
  buildAcquisitionGuide, type BuildGuide, type GuidePhaseId, type GuideStepKind, type ShoppingItem,
} from '../../lib/guide';
import { COMMUNITY_DIRECTORY_LABEL, communityOriginOf, confidenceShort, confidenceTone } from '../../lib/community';
import { EmptyState } from '../../components/ui';
import { SourceList } from '../../components/SourceCard';
import { formatNumber } from '../../lib/format';
import './guide.css';

const KIND_ICONS: Record<GuideStepKind, LucideIcon> = {
  spec: Sparkles,
  perk: Award,
  creature: Users,
  fusion: GitMerge,
  'artifact-craft': Hammer,
  'artifact-tier': Hammer,
  'artifact-stat': Hammer,
  'artifact-trick': Hammer,
  'artifact-trait': ScrollText,
  'artifact-spell': Sparkles,
  gem: Gem,
  'gem-tier': Gem,
  'gem-prop': Gem,
  nether: Sparkles,
  relic: Landmark,
  card: Layers,
  guild: Shield,
  anointment: BadgeCheck,
  ascension: Crown,
};

function scrollToId(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function StepRow({ step, no }: { step: BuildGuide['phases'][number]['steps'][number]; no: number }) {
  const Icon = KIND_ICONS[step.kind];
  const hasBody = !!(step.bullets?.length || step.items?.length || step.claims.length);
  const summary = (
    <>
      <span className="guide-step-no" aria-hidden="true">{pad2(no)}</span>
      <span className={`guide-step-icon is-${step.kind}`} aria-hidden="true"><Icon size={14} /></span>
      <span className="guide-step-main">
        <span className="guide-step-title">{step.title}</span>
        {(step.where || step.cost || step.gate) && (
          <span className="guide-step-meta">
            {step.where && <span className="guide-chip guide-chip-where"><MapPin size={11} aria-hidden="true" />{step.where}</span>}
            {step.cost && <span className="guide-chip guide-chip-cost"><Coins size={11} aria-hidden="true" />{step.cost}</span>}
            {step.gate && <span className="guide-chip guide-chip-gate">{step.gate}</span>}
          </span>
        )}
      </span>
    </>
  );
  if (!hasBody) {
    return (
      <li className="guide-step is-static">
        <div className="guide-step-summary">{summary}</div>
      </li>
    );
  }
  return (
    <li className="guide-step">
      <details className="guide-step-details">
        <summary className="guide-step-summary" aria-label={`${step.title} — show details`}>
          {summary}
          <ChevronRight size={15} className="guide-step-chev" aria-hidden="true" />
        </summary>
        <div className="guide-step-body">
          {step.bullets && step.bullets.length > 0 && (
            <ul className="guide-bullets">
              {step.bullets.map((b, i) => <li key={i}>{b}</li>)}
            </ul>
          )}
          {step.items && step.items.length > 0 && (
            <ul className="guide-items">
              {step.items.map((it, i) => (
                <li key={i}>
                  <span className="guide-item-label">{it.label}</span>
                  {it.detail && <span className="guide-item-detail">{it.detail}</span>}
                  {it.stat && <span className="guide-item-stat">{it.stat}</span>}
                </li>
              ))}
            </ul>
          )}
          {step.claims.length > 0 && (
            <div className="guide-claims">
              <div className="guide-subhead">Sources &amp; evidence</div>
              <SourceList claims={step.claims} />
            </div>
          )}
        </div>
      </details>
    </li>
  );
}

function ShopRow({ item }: { item: ShoppingItem }) {
  const hasBody = !!(item.note || item.claims.length);
  const summary = (
    <>
      <span className="guide-shop-name">{item.name}</span>
      <span className="guide-shop-qty">{item.qty}</span>
      <span className="guide-shop-where">{item.where}{item.cost ? ` · ${item.cost}` : ''}</span>
    </>
  );
  if (!hasBody) {
    return <li className="guide-shop-item is-static"><div className="guide-shop-summary">{summary}</div></li>;
  }
  return (
    <li className="guide-shop-item">
      <details className="guide-shop-details">
        <summary className="guide-shop-summary" aria-label={`${item.name} — show sources`}>
          {summary}
          <ChevronRight size={13} className="guide-shop-chev" aria-hidden="true" />
        </summary>
        <div className="guide-shop-body">
          {item.note && <p className="guide-shop-note">{item.note}</p>}
          {item.claims.length > 0 && <SourceList claims={item.claims} />}
        </div>
      </details>
    </li>
  );
}

const PHASE_TONE: Record<GuidePhaseId, string> = {
  unlock: 'unlock', story: 'story', campaign: 'campaign', poststory: 'poststory', gate: 'gate', guilds: 'guilds', ascension: 'ascension',
};

export function GuidePage() {
  const { id } = useParams<{ id: string }>();
  const { data, index } = useAppData();
  const build = useBuild(id);

  // Community copies keep originCommunityId, so the guide can credit the author and link the original post/planner.
  const community = useMemo(() => communityOriginOf(data, build), [data, build]);
  const guide = useMemo(
    () => (build ? buildAcquisitionGuide(build, data, index, { community }) : null),
    [build, data, index, community],
  );

  if (!build || !guide) {
    return (
      <div className="guide-page">
        <div className="guide-missing">
          <EmptyState
            icon={<ListChecks size={20} />}
            title="This build isn’t in your library"
            action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Back to builds</Link>}
          >
            It may have been deleted, or it was saved in another browser. Builds save locally — import the share link, share code, or exported <code>.atlas.json</code> file on the home page to open it here.
          </EmptyState>
        </div>
      </div>
    );
  }

  const spec = guide.spec;
  const origin = guide.community;
  const totalSteps = guide.phases.reduce((sum, p) => sum + p.steps.length, 0);
  const shopCount = guide.shopping.reduce((sum, g) => sum + g.items.length, 0);
  let running = 0;
  const numberedPhases = guide.phases.map((p) => ({
    meta: p.meta,
    steps: p.steps.map((step) => ({ step, no: (running += 1) })),
  }));
  const t = guide.totals;

  const stats: { label: string; value: string; hint?: string }[] = [];
  if (t.creatures > 0) stats.push({ label: 'Creatures', value: String(t.creatures), hint: `${t.creatureCopies} cop${t.creatureCopies === 1 ? 'y' : 'ies'} · ${t.fusions} fusion${t.fusions === 1 ? '' : 's'}` });
  if (t.brimstone > 0) stats.push({ label: 'Brimstone', value: formatNumber(t.brimstone), hint: 'Artifacts: craft + tiers + extra' });
  if (t.piety > 0) stats.push({ label: 'Piety', value: formatNumber(t.piety), hint: `${t.relics} Relic${t.relics === 1 ? '' : 's'} unlocked + ranked` });
  if (t.perkPoints > 0) stats.push({ label: 'Perk points', value: formatNumber(t.perkPoints), hint: 'from Realm Quests' });
  if (t.cards > 0) stats.push({ label: 'Cards', value: formatNumber(t.cards), hint: 'across card targets' });
  if (t.guildTargets > 0) stats.push({ label: 'Guild targets', value: String(t.guildTargets), hint: 'Guilds open at RD 415+' });
  if (t.anointments > 0) stats.push({ label: 'Anointments', value: String(t.anointments), hint: 'False God bounties' });

  return (
    <div className="guide-page">
      <div className="guide-top">
        <div className="guide-top-inner">
          <Link to={`/build/${build.id}`} className="btn btn-ghost btn-sm plan-back">
            <ArrowLeft size={15} aria-hidden="true" /> Edit build
          </Link>
          <span className="guide-top-title">Acquisition guide</span>
          <span className="plan-snapshot-pill">2.0 · snapshot {data.meta.snapshot}</span>
          <div className="guide-top-actions">
            <Link to={`/build/${build.id}/plan`} className="btn btn-sm" title="Printable A4 plan sheet">
              <FileText size={14} aria-hidden="true" /> Plan sheet
            </Link>
          </div>
        </div>
      </div>

      <div className="guide-wrap">
        <header className="guide-head">
          <div className="guide-eyebrow">Siralim Atlas · acquisition guide</div>
          <h1 className="guide-title">{community ? community.name : (build.name || 'Untitled build')}</h1>
          <div className="guide-head-meta">
            {spec ? (
              <span className="guide-spec"><strong>{spec.abbreviation || spec.name.slice(0, 2).toUpperCase()}</strong>{spec.name}</span>
            ) : (
              <span className="guide-spec is-empty">Any specialization</span>
            )}
            {community && (
              <>
                <span className="guide-community-author">by <strong>{community.author}</strong></span>
                <span className="depth-tag">{community.stageLabel}</span>
                {community.rd != null && <span className="guide-rd">mentioned RD {community.rd}</span>}
                <span className={`conf-tag conf-${confidenceTone(community.confidence)}`} title={community.confidenceLabel}>{confidenceShort(community.confidence)}</span>
                {community.experimental && <span className="lib-role">Experimental</span>}
              </>
            )}
          </div>
          {community?.description && <p className="guide-head-note">{community.description}</p>}
          {community?.mandatory && <p className="guide-head-note guide-head-mandatory"><strong>Mandatory:</strong> {community.mandatory}</p>}

          {stats.length > 0 && (
            <dl className="guide-stats" aria-label="Everything this build needs">
              {stats.map((s) => (
                <div className="guide-stat" key={s.label}>
                  <dt>{s.label}</dt>
                  <dd>{s.value}{s.hint && <span>{s.hint}</span>}</dd>
                </div>
              ))}
            </dl>
          )}

          <section className="guide-origin" aria-label="Where this build comes from">
            <div className="guide-origin-main">
              <span className="guide-origin-label">Where this build comes from</span>
              {community ? (
                <p>
                  Community build by {community.author} ({community.sourceLabel}) · {community.confidenceLabel}.
                  {community.extras.missing.length > 0 && <> The Siralim Planner link does not encode {community.extras.missing.join(', ').toLowerCase()} — those stay empty below until you add them in the workbench.</>}
                </p>
              ) : (
                <p>Your build, sourced from the installed 2.0 game files and the Siralim Wiki. Every piece below links to its source claims.</p>
              )}
            </div>
            <ul className="guide-origin-links">
              {community && (
                <>
                  <li>
                    <a href={community.sourceUrl} target="_blank" rel="noreferrer noopener">
                      <ExternalLink size={12} aria-hidden="true" />
                      <span><strong>{community.sourceLabel}</strong> — the author&apos;s original post</span>
                    </a>
                  </li>
                  <li>
                    <a href={community.plannerUrl} target="_blank" rel="noreferrer noopener">
                      <ExternalLink size={12} aria-hidden="true" />
                      <span><strong>Siralim Planner link</strong> — the exact share link this build was decoded from</span>
                    </a>
                  </li>
                </>
              )}
              <li>
                <a href={origin.directoryUrl} target="_blank" rel="noreferrer noopener">
                  <ExternalLink size={12} aria-hidden="true" />
                  <span><strong>{COMMUNITY_DIRECTORY_LABEL}</strong> — the 16 tested builds that seeded the library</span>
                </a>
              </li>
            </ul>
          </section>
        </header>

        {guide.empty ? (
          <div className="guide-empty">
            <EmptyState
              icon={<ListChecks size={20} />}
              title="Nothing to acquire yet"
              action={
                <div className="row-wrap" style={{ justifyContent: 'center' }}>
                  <Link to={`/build/${build.id}`} className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Open workbench</Link>
                  <Link to="/" className="btn">Browse community builds</Link>
                </div>
              }
            >
              Pick a specialization and add creatures, gear and targets in the workbench — or start from a community build. The guide then lists every piece, where it comes from, what it costs and the order to get it in.
            </EmptyState>
          </div>
        ) : (
          <>
            <nav className="guide-nav" aria-label="Guide sections">
              <button type="button" className="guide-nav-btn" onClick={() => scrollToId('guide-route')}>
                Route <span>{totalSteps} steps · {numberedPhases.length} phases</span>
              </button>
              <button type="button" className="guide-nav-btn" onClick={() => scrollToId('guide-shopping')}>
                Shopping list <span>{shopCount} entries</span>
              </button>
              <div className="guide-nav-phases">
                {numberedPhases.map((p) => (
                  <button type="button" key={p.meta.id} className={`guide-nav-phase tone-${PHASE_TONE[p.meta.id]}`} onClick={() => scrollToId(`phase-${p.meta.id}`)}>
                    {p.meta.title} <em>{p.meta.band}</em>
                  </button>
                ))}
              </div>
            </nav>

            <div className="guide-layout">
              <main className="guide-route" id="guide-route">
                <div className="guide-route-head">
                  <h2>The route</h2>
                  <p>Work top to bottom. Each step says what to get or do, where it comes from and what it costs; open a step for the exact sources. Milestones are Realm Depth gates from the 2.0 data.</p>
                </div>

                {numberedPhases.map(({ meta, steps }, pi) => (
                  <section className={`guide-phase tone-${PHASE_TONE[meta.id]}`} id={`phase-${meta.id}`} key={meta.id} aria-labelledby={`phase-title-${meta.id}`}>
                    <header className="guide-phase-head">
                      <div className="guide-phase-band">
                        <span className="guide-phase-num" aria-hidden="true">{pi + 1}</span>
                        <span className="guide-phase-range">{meta.band}</span>
                      </div>
                      <div className="guide-phase-copy">
                        <h3 id={`phase-title-${meta.id}`}>{meta.title} <span>{steps.length} step{steps.length === 1 ? '' : 's'}</span></h3>
                        <p>{meta.summary}</p>
                        <ul className="guide-milestones">
                          {meta.milestones.map((m) => <li key={m}>{m}</li>)}
                        </ul>
                      </div>
                    </header>
                    <ol className="guide-steps">
                      {steps.map(({ step, no }) => <StepRow key={step.id} step={step} no={no} />)}
                    </ol>
                  </section>
                ))}

                <details className="guide-refs">
                  <summary>Reference links ({guide.links.length}) — wiki pages and evidence sources</summary>
                  <ul>
                    {guide.links.map((l) => (
                      <li key={l.url}>
                        <a href={l.url} target="_blank" rel="noreferrer noopener"><ExternalLink size={12} aria-hidden="true" /> {l.label}</a>
                      </li>
                    ))}
                  </ul>
                  <p>Creature stats, Realm Depths and sources come from the Siralim Wiki (wiki.gg); texts and rules come from the installed 2.0 game files. Realm Depth tags are the wiki&apos;s creature Realm Depth, shown as RD n+.</p>
                </details>
              </main>

              <aside className="guide-shopping" id="guide-shopping" aria-label="Shopping list">
                <header className="guide-shop-head">
                  <div>
                    <h2>Shopping list</h2>
                    <p>Every piece the build encodes, aggregated. Open any entry for its sources.</p>
                  </div>
                  <span className="guide-shop-count">{shopCount} entries</span>
                </header>
                {guide.shopping.map((group) => (
                  <section className="guide-shop-group" key={group.category}>
                    <h3>{group.category} <span>{group.items.length}</span></h3>
                    <ul>
                      {group.items.map((item) => <ShopRow key={item.id} item={item} />)}
                    </ul>
                  </section>
                ))}
              </aside>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
