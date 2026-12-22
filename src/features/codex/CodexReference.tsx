/* Reference tab: nine stacked tables with a sticky jump nav under the Codex index bar,
   active-section tracking while scrolling, row counts per table and a concise source note. */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Coins, ExternalLink, Info, MapPin, RotateCcw, SearchX } from 'lucide-react';
import { GameIcon } from '../../components/GameIcon';
import { EmptyDiorama } from '../../components/obsidian';
import { Button } from '../../components/ui';
import { classColor, formatNumber } from '../../lib/format';
import { safeSourceUrl } from '../../lib/sourceLabels';
import { renderStatusText } from '../../lib/statusText';
import type { AppData } from '../../lib/types';
import { CodexSourceChip } from './CodexBits';
import {
  REF_SECTIONS, chunk, refChance, refDuration, referenceRowTotal, referenceSectionCounts,
  type FilteredReference, type RefSectionKey,
} from './codexUtils';

interface CodexReferenceProps {
  data: AppData;
  filtered: FilteredReference;
  query: string;
  onClearSearch: () => void;
}

export function CodexReference({ data, filtered, query, onClearSearch }: CodexReferenceProps) {
  const ref = data.reference;
  const navRef = useRef<HTMLElement>(null);
  const visible = REF_SECTIONS.filter((section) => filtered[section.key].length > 0);
  const activeKeys = visible.map((section) => section.key).join(',');
  const [active, setActive] = useState<RefSectionKey>('gods');
  const trimmed = query.trim();
  const sectionTotals = referenceSectionCounts(ref);
  const totalRows = referenceRowTotal(ref);
  const matchedRows = visible.reduce((sum, section) => sum + filtered[section.key].length, 0);

  useEffect(() => {
    const keys = activeKeys ? (activeKeys.split(',') as RefSectionKey[]) : [];
    if (!keys.length) return undefined;
    const compute = () => {
      const nav = navRef.current;
      const threshold = (nav ? nav.getBoundingClientRect().bottom : 180) + 24;
      const doc = document.documentElement;
      const atBottom = window.scrollY + window.innerHeight >= doc.scrollHeight - 4;
      let current: RefSectionKey = keys[0];
      if (atBottom) {
        current = keys[keys.length - 1];
      } else {
        for (const key of keys) {
          const el = document.getElementById(`codex-ref-${key}`);
          if (el && el.getBoundingClientRect().top <= threshold) current = key;
        }
      }
      setActive(current);
    };
    compute();
    window.addEventListener('scroll', compute, { passive: true });
    window.addEventListener('resize', compute);
    return () => {
      window.removeEventListener('scroll', compute);
      window.removeEventListener('resize', compute);
    };
  }, [activeKeys]);

  const jump = (key: RefSectionKey) => {
    setActive(key);
    const el = document.getElementById(`codex-ref-${key}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const registry = data.meta.sourceRegistry ?? [];
  const linkFor = (id: string): string | undefined => registry.find((entry) => entry.id === id)?.url;
  const wikiUrl = safeSourceUrl(linkFor('wiki')) ?? 'https://siralimultimate.wiki.gg/';

  const overview = (
    <div className="codex-ref-overview">
      <div className="codex-ref-total">
        <strong>{formatNumber(totalRows)} rows</strong>
        <span>across {REF_SECTIONS.length} reference tables</span>
        {matchedRows !== totalRows && (
          <span className="codex-ref-match">{formatNumber(matchedRows)} match current search</span>
        )}
      </div>
      <ul className="codex-ref-breakdown" aria-label="Reference table row counts">
        {REF_SECTIONS.map((section) => (
          <li key={section.key}>
            <span>{section.label}</span>
            <b>{formatNumber(sectionTotals[section.key])}</b>
          </li>
        ))}
      </ul>
    </div>
  );

  const evidence = (
    <div className="codex-ref-evidence">
      <Info size={15} aria-hidden="true" />
      <div className="codex-ref-evidence-body">
        <span className="codex-ref-evidence-line">
          <strong>Reference sources</strong>
          <CodexSourceChip label="Game + Wiki" tone="both" title="Installed 2.0 game data and the Siralim Ultimate Wiki" />
        </span>
        <p>Installed 2.0 game data and the Siralim Ultimate Wiki. Wiki pages can lag behind the live game.</p>
        <div className="codex-ref-links">
          <a href={wikiUrl} target="_blank" rel="noreferrer noopener">
            Siralim Ultimate Wiki <ExternalLink size={11} aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );

  if (!visible.length) {
    return (
      <div className="codex-ref">
        {overview}
        <EmptyDiorama
          compact
          icon={<SearchX size={19} />}
          title="No reference rows match"
          line={trimmed
            ? `Nothing in the nine reference tables matches “${trimmed}”. Try a god, realm, status, guild or rank number.`
            : 'Nothing in the nine reference tables matches the current search.'}
          slots={3}
          actions={(
            <Button variant="gold" size="sm" onClick={onClearSearch}>
              <RotateCcw size={14} aria-hidden="true" /> Clear search
            </Button>
          )}
        />
        {evidence}
      </div>
    );
  }

  const totalFor = (key: RefSectionKey): number => sectionTotals[key];

  const renderSection = (key: RefSectionKey): ReactNode => {
    switch (key) {
      case 'gods':
        return (
          <>
            <div className="codex-god-grid">
              {filtered.gods.map((row, index) => (
                <div className="codex-god-row" key={`${row.god}-${index}`}>
                  <span className="codex-god-main">
                    <GameIcon kind="emblem" id={row.realm} size={22} animate="hover" label={row.realm} />
                    <span className="codex-god-name">{row.god}</span>
                  </span>
                  <span className="codex-god-realm"><MapPin size={12} aria-hidden="true" />{row.realm}</span>
                </div>
              ))}
            </div>
            <p className="codex-ref-footnote"><Info size={13} aria-hidden="true" /><span>{ref.godsAndRealmsNote}</span></p>
          </>
        );

      case 'avatars':
        return (
          <div className="codex-table-wrap">
            <table className="codex-table codex-avatar-table">
              <caption className="sr-only">Avatars with their godspawn, realm, ultimate spell and dumpling skin</caption>
              <thead>
                <tr>
                  <th scope="col">Avatar</th>
                  <th scope="col">Godspawn</th>
                  <th scope="col">Realm</th>
                  <th scope="col">Ultimate spell</th>
                  <th scope="col">Dumpling skin</th>
                </tr>
              </thead>
              <tbody>
                {filtered.avatars.map((row, index) => (
                  <tr key={`${row.avatar}-${index}`}>
                    <th scope="row">{row.avatar}</th>
                    <td>{row.godspawn || '—'}</td>
                    <td>
                      <span className="codex-ref-inline-icon">
                        <GameIcon kind="emblem" id={row.realm} size={18} animate="hover" label={row.realm} />
                        {row.realm || '—'}
                      </span>
                    </td>
                    <td className="codex-td-accent">{row.ultimateSpell}</td>
                    <td>{row.dumplingSkin || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case 'guilds':
        return (
          <>
            <div className="codex-guild-grid">
              {filtered.guilds.map((guild) => (
                <article
                  className="codex-guild-card"
                  key={guild.id}
                  style={{ '--guild-color': classColor(guild.id) } as CSSProperties}
                >
                  <div className="codex-guild-head">
                    <h3 className="codex-guild-name">
                      <GameIcon kind="class" id={guild.id} size={18} label={guild.name} />
                      {guild.name}
                    </h3>
                    <span className="mini-tag mini-gold codex-guild-currency">
                      <GameIcon kind="resource" id={guild.currency} size={14} label={guild.currency} />
                      {guild.currency}
                    </span>
                  </div>
                  <p className="codex-guild-receptionist">Receptionist <b>{guild.receptionist}</b></p>
                  <div className="codex-guild-bonuses">
                    {guild.bonuses.map((bonus) => <span className="codex-tag" key={bonus}>{bonus}</span>)}
                  </div>
                  <p className="codex-guild-unlock">{guild.unlock}</p>
                </article>
              ))}
            </div>
            <p className="codex-ref-footnote"><Info size={13} aria-hidden="true" /><span>{ref.guildNotes}</span></p>
          </>
        );

      case 'falseGods':
        return (
          <>
            <div className="codex-falsegod-grid">
              {filtered.falseGods.map((god, index) => (
                <article className="codex-falsegod-card" key={`${god.name}-${index}`}>
                  <div className="codex-falsegod-head">
                    <h3 className="codex-falsegod-name">{god.name}</h3>
                    <p className="codex-falsegod-cost">
                      <Coins size={13} aria-hidden="true" />
                      <span>Bounty: {god.bountyCost}</span>
                    </p>
                  </div>
                  <div className="codex-tag-group-inline">
                    <span className="codex-tag-key">Specs</span>
                    <div className="codex-tag-values">
                      {god.specs.map((spec) => (
                        <span className="codex-tag is-spec" key={spec}>
                          <GameIcon kind="spec" id={spec} size={14} label={spec} />
                          {spec}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="codex-tag-group-inline">
                    <span className="codex-tag-key">Inscriptions</span>
                    <div className="codex-tag-values">
                      {god.inscriptions.map((inscription) => (
                        <span className="codex-tag is-spell" key={inscription}>{inscription}</span>
                      ))}
                    </div>
                  </div>
                </article>
              ))}
            </div>
            <div className="codex-ref-note">
              <Info size={15} aria-hidden="true" />
              <div>
                <p className="codex-ref-note-title">False God bounties in 2.0</p>
                <ul>
                  {ref.falseGodNotes.map((note, index) => <li key={index}>{note}</li>)}
                </ul>
              </div>
            </div>
          </>
        );

      case 'statuses': {
        const buffs = filtered.statuses.filter((status) => status.kind === 'buff');
        const debuffs = filtered.statuses.filter((status) => status.kind !== 'buff');
        const renderStatus = (status: FilteredReference['statuses'][number]) => {
          const duration = refDuration(status.meta);
          return (
            <article
              className={`codex-status-item ${status.kind === 'buff' ? 'is-buff' : 'is-debuff'}`}
              key={status.id}
            >
              <span className="codex-status-glyph">
                <GameIcon kind="status" id={status.id} size={30} label={status.name} />
              </span>
              <div className="codex-status-body">
                <div className="codex-status-head">
                  <span className="codex-status-name">{status.name}</span>
                  {duration && <span className="codex-status-duration" title="Default duration">{duration}</span>}
                </div>
                <p className="codex-status-text">{renderStatusText(status.text, { iconSize: 14 })}</p>
              </div>
            </article>
          );
        };
        return (
          <div className="codex-status-cols">
            {buffs.length > 0 && (
              <div className="codex-status-col">
                <div className="codex-subhead">
                  <span className="codex-status-dot is-buff" aria-hidden="true" />
                  Buffs <em>{formatNumber(buffs.length)}</em>
                </div>
                {buffs.map(renderStatus)}
              </div>
            )}
            {debuffs.length > 0 && (
              <div className="codex-status-col">
                <div className="codex-subhead">
                  <span className="codex-status-dot is-debuff" aria-hidden="true" />
                  Debuffs <em>{formatNumber(debuffs.length)}</em>
                </div>
                {debuffs.map(renderStatus)}
              </div>
            )}
          </div>
        );
      }

      case 'minions':
        return (
          <div className="codex-tile-grid">
            {filtered.minions.map((minion) => {
              const chance = refChance(minion.meta);
              return (
                <article className="codex-tile codex-minion-tile" key={minion.id}>
                  <div className="codex-tile-head">
                    <GameIcon kind="minion" id={minion.id} size={30} animate="hover" label={minion.name} />
                    <h3 className="codex-tile-name">{minion.name}</h3>
                    {chance && <span className="mini-tag mini-blue" title="Chance to leave">Leaves {chance}</span>}
                  </div>
                  <p className="codex-tile-text">{minion.text}</p>
                </article>
              );
            })}
          </div>
        );

      case 'realmProperties':
        return (
          <div className="codex-tile-grid">
            {filtered.realmProperties.map((prop, index) => (
              <article className="codex-tile" key={`${prop.name}-${index}`}>
                <div className="codex-tile-head">
                  <h3 className="codex-tile-name">{prop.name}</h3>
                  <span className="mini-tag">{prop.target}</span>
                  {prop.hidden && <span className="mini-tag mini-gold" title="Hidden realm property">Hidden</span>}
                </div>
                <p className="codex-tile-text">{prop.text}</p>
              </article>
            ))}
          </div>
        );

      case 'nemesis':
        return (
          <div className="codex-tile-grid">
            {filtered.nemesis.map((modifier, index) => (
              <article className="codex-tile" key={`${modifier.name}-${index}`}>
                <div className="codex-tile-head">
                  <h3 className="codex-tile-name">{modifier.name}</h3>
                </div>
                <p className="codex-tile-text">{modifier.text}</p>
              </article>
            ))}
          </div>
        );

      case 'favor': {
        const groups = chunk(filtered.favor, 25);
        return (
          <div className="codex-favor-grid">
            {groups.map((group, groupIndex) => (
              <div className="codex-favor-table" key={groupIndex}>
                <table>
                  <caption className="sr-only">Favor ranks {group[0].rank} to {group[group.length - 1].rank}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Rank</th>
                      <th scope="col">Favor needed</th>
                      <th scope="col">Total favor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.map((row) => (
                      <tr key={row.rank ?? `${row.favorNeeded}-${row.totalFavor}`}>
                        <td>{row.rank != null ? formatNumber(row.rank) : '—'}</td>
                        <td>{formatNumber(row.favorNeeded)}</td>
                        <td>{formatNumber(row.totalFavor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        );
      }
    }
  };

  return (
    <div className="codex-ref">
      {overview}

      <nav ref={navRef} className="codex-ref-nav" aria-label="Reference sections">
        <span className="codex-ref-nav-label">Jump to</span>
        {visible.map((section) => (
          <button
            key={section.key}
            type="button"
            className={`chip codex-chip${active === section.key ? ' is-active' : ''}`}
            aria-current={active === section.key ? 'location' : undefined}
            onClick={() => jump(section.key)}
          >
            {section.label}
            <span className="chip-count">{formatNumber(filtered[section.key].length)}</span>
          </button>
        ))}
      </nav>

      {evidence}

      {visible.map((section) => {
        const count = filtered[section.key].length;
        const total = totalFor(section.key);
        return (
          <section
            className="codex-ref-section"
            id={`codex-ref-${section.key}`}
            key={section.key}
            aria-labelledby={`codex-ref-title-${section.key}`}
          >
            <header className="codex-ref-head">
              <span className="codex-ref-folio" aria-hidden="true">{section.roman}</span>
              <div className="codex-ref-headtext">
                <span className="eyebrow">Reference table</span>
                <h2 className="codex-ref-title" id={`codex-ref-title-${section.key}`}>{section.label}</h2>
              </div>
              <span className="codex-ref-count">
                {count === total
                  ? `${formatNumber(total)} ${total === 1 ? 'row' : 'rows'}`
                  : `${formatNumber(count)} of ${formatNumber(total)} rows shown`}
              </span>
            </header>
            {renderSection(section.key)}
          </section>
        );
      })}
    </div>
  );
}
