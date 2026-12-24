/* Public entry point for the Siralim Atlas glossary (src/data/glossary). */
export {
  GLOSSARY_CATEGORY_ORDER,
  glossaryCategoryDef,
  glossaryCategoryLabel,
  glossarySourceTone,
  isGlossaryCategory,
  type GlossaryCategory,
  type GlossaryCategoryDef,
  type GlossaryEntry,
  type GlossaryFact,
  type GlossarySource,
  type GlossarySourceTone,
} from './types';

export {
  GLOSSARY_BY_ID,
  GLOSSARY_ENTRIES,
  codexCategoryHref,
  codexHref,
  glossaryCategories,
  glossaryCategoryCounts,
  glossaryQueryCounts,
  glossaryRelated,
  glossaryScore,
  glossaryTokens,
  normalizeGlossaryText,
  openCodexCategory,
  openCodexEntry,
  resolveGlossaryEntry,
  searchGlossary,
  type GlossaryCategoryCounts,
  type GlossaryCategoryFilter,
} from './catalog';

export {
  GLOSSARY_AUTO_LINK_TERM_COUNT,
  lookupGlossaryTerm,
  matchGlossaryEntries,
  matchGlossaryIds,
  segmentGlossaryText,
  type GlossaryTextSegment,
} from './match';

export { STATUS_GLOSSARY_ENTRIES } from './statuses';
export { CURATED_GLOSSARY_ENTRIES } from './entries';
