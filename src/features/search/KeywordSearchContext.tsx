import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { MacroParamKindId } from '../../data/macroReference';
import { KeywordSearchOverlay } from './KeywordSearchOverlay';

export interface KeywordSearchRequest {
  /** browse: lookup + Codex link; filter-picker: apply query to the open picker; insert: fill a macro parameter. */
  mode: 'browse' | 'filter-picker' | 'insert';
  /** Picker title or macro parameter label shown in the overlay subtitle. */
  contextLabel?: string;
  /** filter-picker: apply the trimmed query to the open picker in place. */
  onFilterPicker?: (query: string) => void;
  /** insert: macro parameter kind being filled. */
  insertKind?: MacroParamKindId;
  /** insert: receive the resolved macro parameter value (trait/spell/status id). */
  onInsert?: (value: string) => void;
}

export interface KeywordSearchContextValue {
  openKeywordSearch: (request?: KeywordSearchRequest) => void;
  closeKeywordSearch: () => void;
  isOpen: boolean;
}

const noop = () => {};
const KeywordSearchContext = createContext<KeywordSearchContextValue>({
  openKeywordSearch: noop,
  closeKeywordSearch: noop,
  isOpen: false,
});

/** Access the app-level keyword search overlay. Safe to call without a provider (no-op in SSR/tests). */
export function useKeywordSearch(): KeywordSearchContextValue {
  return useContext(KeywordSearchContext);
}

export function KeywordSearchProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<(KeywordSearchRequest & { key: number }) | null>(null);

  const openKeywordSearch = useCallback((next?: KeywordSearchRequest) => {
    setRequest((prev) => ({ ...(next ?? { mode: 'browse' }), key: (prev?.key ?? 0) + 1 }));
  }, []);
  const closeKeywordSearch = useCallback(() => setRequest(null), []);
  const value = useMemo<KeywordSearchContextValue>(() => ({
    openKeywordSearch,
    closeKeywordSearch,
    isOpen: !!request,
  }), [openKeywordSearch, closeKeywordSearch, request]);

  return (
    <KeywordSearchContext.Provider value={value}>
      {children}
      {request ? <KeywordSearchOverlay key={request.key} request={request} onClose={closeKeywordSearch} /> : null}
    </KeywordSearchContext.Provider>
  );
}
