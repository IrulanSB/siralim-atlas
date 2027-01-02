/**
 * Acquisition cards shared by Farm board + Route command: full-build shopping/budget
 * (from the Playbook guide aggregation, NOT tick-adjusted), Where to find farm routes,
 * category progress bars and source honesty.
 */
import { Copy, ExternalLink, FileText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { InfoTip } from '../../components/InfoTip';
import { menuItem, useContextMenu, useContextMenuDelegation } from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import type { BuildGuide, GuideTotals } from '../../lib/guide';
import type {
  AcquisitionSourceCounts,
  AcquisitionTaskProgress,
} from '../../lib/acquisition';
import type { AcquisitionRoute, AcquisitionRouteId } from '../../lib/acquisitionRoutes';
import { resolveGameIcon } from '../../lib/gameIcons';
import {
  CategoryBars, MixBar, MixLegend, SourceInfoTip, acqAssetUrl,
} from './AcquisitionParts';

function nf(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString('en-US');
}

export function shoppingLineCount(guide: Pick<BuildGuide, 'shopping'>): number {
  return guide.shopping.reduce((sum, group) => sum + group.items.length, 0);
}

export function BudgetTotals({ totals }: { totals: GuideTotals }) {
  const brimstoneIcon = resolveGameIcon('resource', 'brimstone');
  return (
    <div className="acq-tot-grid">
      <div className="acq-tot">
        {brimstoneIcon ? <img src={acqAssetUrl(brimstoneIcon)} width={16} height={16} alt="" loading="lazy" decoding="async" /> : null}
        <div className="acq-tot-txt"><span className="acq-tot-n">{nf(totals.brimstone)}</span><span className="acq-tot-l">Brimstone</span></div>
      </div>
      <div className="acq-tot">
        <div className="acq-tot-txt"><span className="acq-tot-n">{nf(totals.piety)}</span><span className="acq-tot-l">Piety</span></div>
      </div>
      <div className="acq-tot">
        <div className="acq-tot-txt"><span className="acq-tot-n">{nf(totals.perkPoints)}</span><span className="acq-tot-l">perk points</span></div>
      </div>
      <div className="acq-tot">
        <div className="acq-tot-txt"><span className="acq-tot-n">{totals.cards}</span><span className="acq-tot-l">cards</span></div>
      </div>
      <div className="acq-tot">
        <div className="acq-tot-txt">
          <span className="acq-tot-n">{totals.creatures} <span className="acq-tot-extra">({totals.creatureCopies} copies)</span></span>
          <span className="acq-tot-l">creatures · {totals.fusions} fusions</span>
        </div>
      </div>
      <div className="acq-tot">
        <div className="acq-tot-txt">
          <span className="acq-tot-n">{totals.relics} <span className="acq-tot-extra">+{totals.anointments} anoint.</span></span>
          <span className="acq-tot-l">relics · {totals.guildTargets} guild target{totals.guildTargets === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  );
}

function ShoppingGroupsList({ guide }: { guide: Pick<BuildGuide, 'shopping'> }) {
  const menu = useContextMenu();
  const ctx = useContextMenuDelegation(menu, (target) => {
    const item = target.closest<HTMLElement>('.acq-shop-item');
    if (!item) return null;
    const name = item.querySelector('.acq-shop-item-name')?.textContent?.trim() ?? '';
    const qty = item.querySelector('.acq-shop-item-qty')?.textContent?.trim() ?? '';
    const where = item.querySelector('.acq-shop-item-where')?.textContent?.trim() ?? '';
    const line = `${name}${qty ? ` ${qty}` : ''}${where ? ` — ${where}` : ''}`;
    return {
      label: 'Shopping line actions',
      items: [
        menuItem('shop-copy-line', 'Copy line', () => { void copyTextToClipboard(line); }),
        menuItem('shop-copy-name', 'Copy item name', () => { void copyTextToClipboard(name); }),
      ],
    };
  });
  return (
    <>
      {guide.shopping.map((group) => (
        <div className="acq-shop-grp" key={group.category} {...ctx}>
          <h4>{group.category} · {group.items.length}</h4>
          {group.items.map((item, index) => (
            <div className="acq-shop-item" key={`${group.category}-${item.id}-${index}`} tabIndex={0}>
              <div className="acq-shop-item-top">
                <span className="acq-shop-item-name">{item.name}</span>
                <span className="acq-shop-item-qty">{item.qty}</span>
              </div>
              <span className="acq-shop-item-where">
                {item.where}{item.cost ? ` · ${item.cost}` : ''}
              </span>
            </div>
          ))}
        </div>
      ))}
      {menu.menu}
    </>
  );
}

function ShoppingInfoTip() {
  return (
    <InfoTip
      placement="top"
      label="About the shopping list"
      title="Shopping list"
      content={(
        <>
          <p>Every vendor line from the same shopping aggregation the Playbook prints: creatures, traits &amp; materials, Artifacts, Spell Gems, Relics, Cards, Guild, perks and Anointments.</p>
          <p>Quantities come from snapshot rules for the whole build; ticks on the checklist are tracked separately.</p>
        </>
      )}
    />
  );
}

/** Full-width Farm board Shopping list card: all groups, quantities, vendors, costs. */
export function ShoppingFullCard({
  guide,
  buildId,
  onCopy,
}: {
  guide: Pick<BuildGuide, 'shopping' | 'totals'>;
  buildId: string;
  onCopy: (kind: 'shopping' | 'remaining' | 'byRoute' | 'unknown') => void;
}) {
  const lines = shoppingLineCount(guide);
  return (
    <section className="acq-card acq-shopping-card" aria-label="Shopping list">
      <div className="acq-card-head">
        <span className="acq-card-ico" aria-hidden="true"><BagGlyph /></span>
        <h2 className="acq-card-title">Shopping list</h2>
        <span className="acq-card-note">{lines} lines · full build</span>
        <ShoppingInfoTip />
      </div>
      <p className="acq-card-sub">
        Full {lines}-line budget from the Playbook shopping aggregation — not reduced by ticks.
        Where-to-buy, costs and quantities are verbatim from the snapshot.
      </p>
      <div className="acq-shop-grid">
        <ShoppingGroupsList guide={guide} />
      </div>
      <div className="acq-card-actions">
        <button type="button" className="acq-extra-btn acq-copy-direct" data-acq-copy-direct="shopping" onClick={() => onCopy('shopping')}>
          <Copy size={12} aria-hidden="true" /> Copy shopping list
        </button>
        <button type="button" className="acq-extra-btn" data-acq-copy-direct="remaining" onClick={() => onCopy('remaining')}>
          <Copy size={12} aria-hidden="true" /> Copy remaining
        </button>
        <button type="button" className="acq-extra-btn" data-acq-copy-direct="byRoute" onClick={() => onCopy('byRoute')}>
          <Copy size={12} aria-hidden="true" /> Copy by source route
        </button>
        <button type="button" className="acq-extra-btn" data-acq-copy-direct="unknown" onClick={() => onCopy('unknown')}>
          <Copy size={12} aria-hidden="true" /> Copy no-source list
        </button>
        <Link className="acq-extra-link" to={`/build/${encodeURIComponent(buildId)}/playbook`} data-acq-playbook-link="">
          <FileText size={12} aria-hidden="true" /> Playbook
        </Link>
      </div>
    </section>
  );
}

/** Route command rail: budget totals + expandable all shopping lines + copy/Playbook. */
export function ShoppingBudgetRailCard({
  guide,
  buildId,
  onCopy,
}: {
  guide: Pick<BuildGuide, 'shopping' | 'totals'>;
  buildId: string;
  onCopy: (kind: 'shopping' | 'remaining' | 'byRoute' | 'unknown') => void;
}) {
  const lines = shoppingLineCount(guide);
  return (
    <section className="acq-card" aria-label="Shopping list and budget">
      <div className="acq-card-head">
        <span className="acq-card-ico" aria-hidden="true"><BagGlyph /></span>
        <h2 className="acq-card-title">Shopping &amp; budget</h2>
        <span className="acq-card-note">full build</span>
        <InfoTip
          placement="top"
          label="About the shopping budget"
          title="Shopping list &amp; budget"
          content={(
            <>
              <p>Built from the same guide aggregation as the Playbook shopping list: Blacksmith Brimstone, Reliquary Piety, perk points, cards, creatures and per-vendor lines.</p>
              <p>Quantities are for the whole build and are not reduced by ticks — ticked tasks are tracked on the checklist.</p>
            </>
          )}
        />
      </div>
      <BudgetTotals totals={guide.totals} />
      <p className="acq-card-sub">Full-build totals — not tick-adjusted.</p>
      <details className="acq-more">
        <summary>All {lines} shopping lines · {guide.shopping.length} groups</summary>
        <div className="acq-more-body">
          <div className="acq-shop-rail-groups">
            <ShoppingGroupsList guide={guide} />
          </div>
        </div>
      </details>
      <div className="acq-card-actions">
        <button type="button" className="acq-extra-btn acq-copy-direct" data-acq-copy-direct="shopping" onClick={() => onCopy('shopping')}>
          <Copy size={12} aria-hidden="true" /> Copy shopping list
        </button>
        <Link className="acq-extra-link" to={`/build/${encodeURIComponent(buildId)}/playbook`} data-acq-playbook-link="">
          <FileText size={12} aria-hidden="true" /> Playbook
        </Link>
      </div>
    </section>
  );
}

function routeIcon(route: AcquisitionRoute): string {
  if (route.id === 'guild') {
    const resource = resolveGameIcon('resource', 'brimstone');
    if (resource) return resource;
  }
  return '';
}

/** Route command rail: Where to find routes with done/all bars + click-to-filter. */
export function WhereToFindCard({
  routes,
  activeRoute,
  missingCount,
  snapshot,
  onFilter,
}: {
  routes: AcquisitionRoute[];
  activeRoute: 'all' | AcquisitionRouteId;
  missingCount: number;
  snapshot: string;
  onFilter: (route: 'all' | AcquisitionRouteId) => void;
}) {
  const withMissing = routes.filter((route) => !route.complete);
  const top = withMissing.slice(0, 7);
  const topIds = new Set(top.map((route) => route.id));
  const rest = routes.filter((route) => !topIds.has(route.id));
  const menu = useContextMenu();
  const ctx = useContextMenuDelegation(menu, (target) => {
    const btn = target.closest<HTMLElement>('[data-acq-route-filter]');
    if (!btn) return null;
    const id = btn.dataset.acqRouteFilter as AcquisitionRouteId;
    const route = routes.find((r) => r.id === id);
    if (!route) return null;
    const active = activeRoute === route.id;
    return {
      label: 'Farm route actions',
      items: [
        menuItem('route-filter-toggle', active ? 'Clear route filter' : 'Filter to this route', () => onFilter(active ? 'all' : route.id)),
        menuItem('route-filter-copy', 'Copy route name', () => { void copyTextToClipboard(route.label); }),
      ],
    };
  });

  const row = (route: AcquisitionRoute) => {
    const active = activeRoute === route.id;
    const img = routeIcon(route);
    return (
      <button
        key={route.id}
        type="button"
        className={`acq-route-row${active ? ' is-active' : ''}${route.isUnknown ? ' is-unknown' : ''}`}
        data-acq-route-filter={route.id}
        aria-pressed={active}
        aria-label={`${active ? 'Clear' : 'Filter to'} ${route.label}: ${route.missingCount} left of ${route.allTotal}`}
        onClick={() => onFilter(active ? 'all' : route.id)}
      >
        <span className="acq-route-glyph" aria-hidden="true">
          {img ? <img src={acqAssetUrl(img)} width={20} height={20} alt="" loading="lazy" decoding="async" /> : route.glyph}
        </span>
        <span className="acq-route-main">
          <span className="acq-route-name">{route.label}</span>
          <span className="acq-route-sub">{route.sub}</span>
        </span>
        <span className="acq-route-right">
          <span className={`acq-route-count${route.complete ? ' is-clear' : ''}`}>
            {route.complete ? 'Complete' : `${route.missingCount} left`}
          </span>
          <span className={`acq-bar${route.complete ? ' is-done' : ''}`} aria-hidden="true">
            <i style={{ width: `${route.pct}%` }} />
          </span>
        </span>
      </button>
    );
  };

  return (
    <section className="acq-card" aria-label="Where to find remaining items">
      <div className="acq-card-head">
        <span className="acq-card-ico" aria-hidden="true"><CompassGlyph /></span>
        <h2 className="acq-card-title">Where to find</h2>
        <span className="acq-card-note">{missingCount} left</span>
        <InfoTip
          placement="top"
          label="About farm routes"
          title="Where to find"
          content={(
            <>
              <p>Remaining tasks are grouped by their recorded source claim kind or realm location: Reliquary, Nether Slot rolls, False God, Card drops, materials, God Shops, standard spell inscriptions, wild realms, Fusion Lab, innate traits, Guilds, the perk tree and items with no source recorded.</p>
              <p>Click a route to filter the checklist to it; click again to clear. Grouping never changes task ids or ticks.</p>
            </>
          )}
        />
      </div>
      <div className="acq-route-list" {...ctx}>{top.map(row)}</div>
      {rest.length > 0 ? (
        <details className="acq-more">
          <summary>More routes ({rest.length})</summary>
          <div className="acq-more-body">
            <div className="acq-route-list" {...ctx}>{rest.map(row)}</div>
          </div>
        </details>
      ) : null}
      <p className="acq-card-sub">{withMissing.length} route{withMissing.length === 1 ? '' : 's'} with missing items · grouped from source claims (snapshot {snapshot}).</p>
      {menu.menu}
    </section>
  );
}

export function ByCategoryCard({ categories }: { categories: AcquisitionTaskProgress['categories'] }) {
  return (
    <section className="acq-card" aria-label="Progress by category">
      <div className="acq-card-head">
        <span className="acq-card-ico" aria-hidden="true"><LayersGlyph /></span>
        <h2 className="acq-card-title">By category</h2>
        <span className="acq-card-note">{categories.length} groups</span>
      </div>
      <CategoryBars categories={categories} />
    </section>
  );
}

export function SourcesCard({
  counts,
  total,
  remainingCounts,
  remainingTotal,
  unknownMissing,
  snapshot,
  onCopyUnknown,
}: {
  counts: AcquisitionSourceCounts;
  total: number;
  remainingCounts: AcquisitionSourceCounts;
  remainingTotal: number;
  unknownMissing: number;
  snapshot: string;
  onCopyUnknown: () => void;
}) {
  return (
    <section className="acq-card" aria-label="Source honesty">
      <div className="acq-card-head">
        <span className="acq-card-ico" aria-hidden="true"><InfoGlyph /></span>
        <h2 className="acq-card-title">Sources</h2>
        <span className="acq-card-note">snapshot {snapshot}</span>
        <SourceInfoTip />
      </div>
      <div className="acq-mix-head"><span>All {total} items</span>{counts.unknown > 0 ? <span>{counts.unknown} no-source</span> : null}</div>
      <MixBar counts={counts} total={total} label="Source mix" />
      <MixLegend counts={counts} />
      <p className="acq-card-sub">
        Remaining {remainingTotal}: Game {remainingCounts.game} · Wiki {remainingCounts.wiki} · Game + Wiki {remainingCounts.both}{remainingCounts.unknown > 0 ? ` · No source recorded ${remainingCounts.unknown}` : ''}.
      </p>
      <div className="acq-card-actions">
        <button type="button" className="acq-extra-btn" data-acq-copy-direct="unknown" onClick={onCopyUnknown}>
          <Copy size={12} aria-hidden="true" /> Copy no-source list{unknownMissing > 0 ? ` (${unknownMissing})` : ''}
        </button>
      </div>
    </section>
  );
}

export function PlaybookLink({ buildId }: { buildId: string }) {
  return (
    <Link className="acq-extra-link" to={`/build/${encodeURIComponent(buildId)}/playbook`} data-acq-playbook-link="">
      <FileText size={12} aria-hidden="true" /> Playbook
    </Link>
  );
}

export function ExternalLinkGlyph() {
  return <ExternalLink size={12} aria-hidden="true" />;
}

function BagGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" /><path d="M3 6h18" /><path d="M16 10a4 4 0 0 1-8 0" />
    </svg>
  );
}

function CompassGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10" /><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12Z" />
    </svg>
  );
}

function LayersGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m12 2 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5" /><path d="m3 17 9 5 9-5" />
    </svg>
  );
}

function InfoGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" />
    </svg>
  );
}
