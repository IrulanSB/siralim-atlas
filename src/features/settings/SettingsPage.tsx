import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, BookOpen, ChevronRight, Database, FlaskConical, GitCompare, Keyboard, Lightbulb, RefreshCw,
  Search, Settings, Sparkles, User, X,
} from 'lucide-react';
import { getLocalStorageSafe } from './settingsUtils';
import {
  SETTINGS_GROUPS, SETTINGS_SECTIONS, SETTINGS_SECTION_QUERY_PARAM, readSettingsSectionFromSearch,
  readStoredSettingsSection, resolveSettingsSection, writeStoredSettingsSection,
  type SettingsGroupId, type SettingsSectionId,
} from './settingsSections';
import { highlightParts, searchSettings } from './settingsSearch';
import { UndoToast, type SettingsToastInput, type SettingsToastState } from './SettingsControls';
import { SimDefaultsSection } from './SimDefaultsSection';
import { OptimizerDefaultsSection } from './OptimizerDefaultsSection';
import { PlaybookDefaultsSection } from './PlaybookDefaultsSection';
import { AdvisorDefaultsSection } from './AdvisorDefaultsSection';
import { CompareDefaultsSection } from './CompareDefaultsSection';
import { StorageSection } from './StorageSection';
import { AccountSection } from './AccountSection';
import { ShortcutsSection } from './ShortcutsSection';
import { AboutSection } from './AboutSection';
import './settingsPage.css';

const MOBILE_QUERY = '(max-width: 720px)';

type SectionIcon = typeof Database;

const SECTION_ICONS: Record<SettingsSectionId, SectionIcon> = {
  sim: FlaskConical,
  optimize: Sparkles,
  playbook: BookOpen,
  advisor: Lightbulb,
  compare: GitCompare,
  storage: Database,
  account: User,
  shortcuts: Keyboard,
  about: RefreshCw,
};

const GROUP_LABELS: Record<SettingsGroupId, string> = {
  play: 'Play',
  data: 'Data',
  app: 'App',
};

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    onChange();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    // Older Safari fallback
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, [query]);

  return matches;
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const parts = highlightParts(text, query);
  return (
    <>
      {parts.map((part, index) => (
        part.match
          ? <mark className="settings-mark" key={`${index}-${part.text}`}>{part.text}</mark>
          : <span key={`${index}-${part.text}`}>{part.text}</span>
      ))}
    </>
  );
}

/**
 * Full-page Settings hub (route `/settings`). One section at a time, synced to `?section=`,
 * with a remembered last section, grouped rail, search, and mobile list → section flow.
 */
export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const [query, setQuery] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [toast, setToast] = useState<SettingsToastState | null>(null);
  const toastSeqRef = useRef(0);
  const toastRef = useRef<SettingsToastState | null>(null);
  toastRef.current = toast;

  const search = useMemo(() => searchSettings(query), [query]);
  const { raw: rawSection, section: explicitSection } = readSettingsSectionFromSearch(searchParams.toString());
  const storedSection = readStoredSettingsSection(getLocalStorageSafe());
  const resolved = resolveSettingsSection(explicitSection, storedSection);
  const section = resolved.section;
  const showSection = !isMobile || explicitSection !== null;

  /* Keep URL query canonical + remember the section whenever a valid section is active. */
  useEffect(() => {
    const storage = getLocalStorageSafe();
    if (explicitSection && readStoredSettingsSection(storage) !== explicitSection) {
      writeStoredSettingsSection(storage, explicitSection);
    }
    if (!isMobile) {
      if (rawSection !== resolved.section) {
        const next = new URLSearchParams(searchParams);
        next.set(SETTINGS_SECTION_QUERY_PARAM, resolved.section);
        setSearchParams(next, { replace: true });
      }
    } else if (rawSection != null && !explicitSection) {
      const next = new URLSearchParams(searchParams);
      next.delete(SETTINGS_SECTION_QUERY_PARAM);
      setSearchParams(next, { replace: true });
    }
  }, [isMobile, explicitSection, rawSection, resolved.section, searchParams, setSearchParams]);

  const selectSection = useCallback((id: SettingsSectionId) => {
    writeStoredSettingsSection(getLocalStorageSafe(), id);
    setQuery('');
    const next = new URLSearchParams(searchParams);
    next.set(SETTINGS_SECTION_QUERY_PARAM, id);
    setSearchParams(next, { replace: true });
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [searchParams, setSearchParams]);

  const showMobileList = useCallback(() => {
    setQuery('');
    const next = new URLSearchParams(searchParams);
    next.delete(SETTINGS_SECTION_QUERY_PARAM);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const notify = useCallback((input: SettingsToastInput) => {
    toastSeqRef.current += 1;
    setToast({
      id: toastSeqRef.current,
      message: input.message,
      undo: input.undo,
    });
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  const handleUndo = useCallback(() => {
    const current = toastRef.current;
    if (!current?.undo) return;
    current.undo();
    setRefreshKey((n) => n + 1);
    toastSeqRef.current += 1;
    setToast({ id: toastSeqRef.current, message: 'Restored.' });
  }, []);

  const bumpData = useCallback(() => setRefreshKey((n) => n + 1), []);

  const renderSection = (id: SettingsSectionId) => {
    switch (id) {
      case 'sim': return <SimDefaultsSection refreshKey={refreshKey} onNotify={notify} />;
      case 'optimize': return <OptimizerDefaultsSection refreshKey={refreshKey} onNotify={notify} />;
      case 'playbook': return <PlaybookDefaultsSection refreshKey={refreshKey} onNotify={notify} />;
      case 'advisor': return <AdvisorDefaultsSection refreshKey={refreshKey} onNotify={notify} />;
      case 'compare': return <CompareDefaultsSection refreshKey={refreshKey} onNotify={notify} />;
      case 'storage': return <StorageSection refreshKey={refreshKey} onDataChanged={bumpData} onNotify={notify} />;
      case 'account': return <AccountSection />;
      case 'shortcuts': return <ShortcutsSection />;
      case 'about': return <AboutSection />;
    }
  };

  const searchLabel = search.matches.length === 1 ? 'section' : 'sections';
  const fieldLabel = search.totalFields === 1 ? 'field' : 'fields';

  return (
    <main className="page-wrap settings-page">
      <header className="settings-page-head">
        <div className="settings-page-title">
          <span className="settings-page-title-icon" aria-hidden="true"><Settings size={18} /></span>
          <div className="settings-page-title-text">
            <h1>Settings</h1>
            <p className="settings-page-sub">Simulation defaults, storage and backup, account, shortcuts and app info.</p>
          </div>
        </div>
        <div className="settings-search" role="search">
          <Search size={15} aria-hidden="true" className="settings-search-ico" />
          <input
            id="settings-search-input"
            type="text"
            className="settings-search-input"
            role="searchbox"
            placeholder="Search settings"
            aria-label="Search settings"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                setQuery('');
              }
            }}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className="settings-search-clear"
              aria-label="Clear settings search"
              onClick={() => setQuery('')}
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </header>

      <div className={`settings-layout${isMobile ? ' is-mobile' : ''}`}>
        {!isMobile ? (
          <nav className="settings-rail" aria-label="Settings categories">
            {SETTINGS_GROUPS.map((group) => {
              const sections = SETTINGS_SECTIONS.filter((s) => (
                s.group === group.id && (!search.active || search.sectionIds.includes(s.id))
              ));
              if (sections.length === 0) return null;
              const labelId = `settings-group-${group.id}`;
              return (
                <div className="settings-rail-group" role="group" aria-labelledby={labelId} key={group.id}>
                  <div className="settings-rail-label" id={labelId}>{GROUP_LABELS[group.id]}</div>
                  {sections.map((item) => {
                    const Icon = SECTION_ICONS[item.id];
                    const active = !search.active && item.id === section;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`settings-rail-btn${active ? ' is-active' : ''}`}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => selectSection(item.id)}
                      >
                        <Icon size={14} aria-hidden="true" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {search.active && search.matches.length === 0 ? (
              <p className="settings-rail-empty">No matching sections.</p>
            ) : null}
          </nav>
        ) : null}

        <div className="settings-content">
          {search.active ? (
            <div className="settings-results" aria-label="Settings search results">
              <div className="settings-results-head" role="status">
                {search.matches.length === 0
                  ? `No settings match “${query.trim()}”.`
                  : `${search.matches.length} ${searchLabel} · ${search.totalFields} ${fieldLabel} matching “${query.trim()}”.`}
              </div>
              {search.matches.length === 0 ? (
                <div className="settings-results-empty">
                  <p>Try a section, setting name or action.</p>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setQuery('')}>
                    Clear search
                  </button>
                </div>
              ) : search.matches.map((match) => {
                const Icon = SECTION_ICONS[match.section.id];
                return (
                  <section
                    className="settings-result-group"
                    key={match.section.id}
                    aria-labelledby={`settings-result-${match.section.id}`}
                  >
                    <button
                      type="button"
                      id={`settings-result-${match.section.id}`}
                      className="settings-result-section"
                      onClick={() => selectSection(match.section.id)}
                    >
                      <span className="settings-result-icon" aria-hidden="true"><Icon size={15} /></span>
                      <span className="settings-result-main">
                        <span className="settings-result-title">
                          <Highlighted text={match.section.label} query={search.query} />
                        </span>
                        <span className="settings-result-sub">
                          {GROUP_LABELS[match.section.group]} · {match.section.description}
                        </span>
                      </span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                    {match.fields.length > 0 ? (
                      <ul className="settings-result-fields">
                        {match.fields.map((field) => (
                          <li key={field.id}>
                            <button
                              type="button"
                              className="settings-result-field"
                              onClick={() => selectSection(match.section.id)}
                            >
                              <Highlighted text={field.label} query={search.query} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </section>
                );
              })}
            </div>
          ) : (
            <>
              {isMobile && !showSection ? (
                <div className="settings-mobile-list">
                  <p className="settings-mobile-hint">Choose a settings category.</p>
                  {SETTINGS_GROUPS.map((group) => (
                    <section
                      className="settings-mobile-group"
                      key={group.id}
                      aria-labelledby={`settings-mobile-group-${group.id}`}
                    >
                      <h2 className="settings-mobile-group-label" id={`settings-mobile-group-${group.id}`}>
                        {GROUP_LABELS[group.id]}
                      </h2>
                      <div className="settings-mobile-group-list">
                        {SETTINGS_SECTIONS.filter((s) => s.group === group.id).map((item) => {
                          const Icon = SECTION_ICONS[item.id];
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className="settings-mobile-btn"
                              onClick={() => selectSection(item.id)}
                            >
                              <span className="settings-mobile-btn-icon" aria-hidden="true"><Icon size={16} /></span>
                              <span className="settings-mobile-btn-text">
                                <span className="settings-mobile-btn-title">{item.label}</span>
                                <span className="settings-mobile-btn-sub">{item.description}</span>
                              </span>
                              <ChevronRight size={16} aria-hidden="true" />
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              ) : null}
              {showSection ? (
                <>
                  {isMobile ? (
                    <button type="button" className="settings-back" onClick={showMobileList}>
                      <ArrowLeft size={16} aria-hidden="true" /> All settings
                    </button>
                  ) : null}
                  <div className="settings-section-wrap" key={section}>
                    {renderSection(section)}
                  </div>
                </>
              ) : null}
            </>
          )}
        </div>
      </div>

      <UndoToast toast={toast} onUndo={handleUndo} onDismiss={dismissToast} />
    </main>
  );
}

export default SettingsPage;
