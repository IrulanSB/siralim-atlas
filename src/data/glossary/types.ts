/* Shared types and metadata for the Siralim Atlas glossary (the data behind
   <GlossaryText>, <GlossaryTerm> and the Codex Terms tab). */

export type GlossaryCategory = 'status' | 'stat' | 'combat' | 'mechanic' | 'currency';

/** Same visible vocabulary as SourceCard / the Data ledger. */
export type GlossarySource = 'Game' | 'Wiki' | 'Game + Wiki' | 'Unknown';

export type GlossarySourceTone = 'game' | 'wiki' | 'both' | 'unknown';

export interface GlossaryFact {
  label: string;
  value: string;
}

export interface GlossaryEntry {
  /** Canonical glossary id, also the Codex detail entry id: `term:<slug>`. */
  id: string;
  title: string;
  /** Alternate names and search synonyms (not all are auto-linked in game text). */
  aliases: string[];
  category: GlossaryCategory;
  /** Short badge/eyebrow, e.g. "Debuff", "Core stat", "Currency". */
  kind: string;
  /** One or two short plain sentences used in tooltips and result cards. */
  summary: string;
  /** Fuller Codex explanation (1–3 short paragraphs; game wording stays verbatim). */
  definition?: string;
  /** Default duration for statuses, verbatim from reference.json. */
  duration?: string;
  source: GlossarySource;
  /** Where/how to obtain or unlock it (used by the Codex "Where to get it" section). */
  howToGet?: string;
  /** Compact label/value facts shown in the Codex entry. */
  details?: GlossaryFact[];
  /** Related glossary ids; every id must exist in the catalog. */
  related?: string[];
  /** Optional Codex browse tab hint (for example 'materials' for Trait Material). */
  codexTab?: string;
  /**
   * Surface forms auto-detected by <GlossaryText> (case-insensitive, whole
   * words, longest match wins). Leave undefined to never auto-link the entry;
   * explicit <GlossaryTerm term="…"> still works.
   */
  autoLink?: string[];
  /** Sort order inside a category when no search is active (lower first). */
  order?: number;
}

export const GLOSSARY_CATEGORY_ORDER: readonly GlossaryCategory[] = [
  'status', 'stat', 'combat', 'mechanic', 'currency',
];

export interface GlossaryCategoryDef {
  id: GlossaryCategory;
  label: string;
  shortLabel: string;
  description: string;
}

export const GLOSSARY_CATEGORIES: readonly GlossaryCategoryDef[] = [
  {
    id: 'status',
    label: 'Status effects',
    shortLabel: 'Statuses',
    description: 'All 38 buffs and debuffs, with their exact in-game rules text and default durations.',
  },
  {
    id: 'stat',
    label: 'Stats',
    shortLabel: 'Stats',
    description: 'The five core creature stats plus the Atlas Total.',
  },
  {
    id: 'combat',
    label: 'Combat terms',
    shortLabel: 'Combat',
    description: 'Turn order, actions, damage types and spell keywords used in battle text.',
  },
  {
    id: 'mechanic',
    label: 'Mechanics',
    shortLabel: 'Mechanics',
    description: 'Artifacts, Spell Gems, Relics, cards, Guilds, post-game systems and other rules.',
  },
  {
    id: 'currency',
    label: 'Currencies & resources',
    shortLabel: 'Currencies',
    description: 'Brimstone, Guild resources, Stardust, Piety, Emblems, Amber, Favor and other resources — with how to get them.',
  },
];

export function isGlossaryCategory(value: string | null | undefined): value is GlossaryCategory {
  return value != null && (GLOSSARY_CATEGORY_ORDER as readonly string[]).includes(value);
}

export function glossaryCategoryDef(category: GlossaryCategory): GlossaryCategoryDef {
  return GLOSSARY_CATEGORIES.find((item) => item.id === category) ?? GLOSSARY_CATEGORIES[0];
}

export function glossaryCategoryLabel(category: GlossaryCategory | 'all'): string {
  return category === 'all' ? 'All terms' : glossaryCategoryDef(category).label;
}

/** Map the glossary's visible source label to the shared EvidenceKind tone. */
export function glossarySourceTone(source: GlossarySource): GlossarySourceTone {
  switch (source) {
    case 'Game': return 'game';
    case 'Wiki': return 'wiki';
    case 'Game + Wiki': return 'both';
    default: return 'unknown';
  }
}
