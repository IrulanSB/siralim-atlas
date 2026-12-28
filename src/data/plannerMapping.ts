/**
 * Curated Siralim Planner compatibility mapping (Workstream L).
 *
 * Source of truth: `data/curated/plannerMapping.json`, generated offline from the public
 * Siralim Planner `version2` data (GPL-3.0, berated-bert/siralim-planner). Only factual ID
 * mappings are stored — no Planner source code is copied. Trait UIDs are recomputed at
 * runtime from Atlas data with the documented MD5 formula; relic UIDs are recomputed from
 * the Relic title. See `docs/PLANNER_IMPORT.md` for provenance and license notes.
 */
import raw from '../../data/curated/plannerMapping.json';

export interface PlannerMappingSource {
  name: string;
  repo: string;
  branch: string;
  commit: string;
  license: string;
  licenseUrl: string;
  retrieved: string;
  files: string[];
  note: string;
}

export interface PlannerUnresolvedAnointment {
  name: string;
  specName: string;
  reason: string;
}

export interface PlannerTraitUidAlias {
  atlasId: string;
  plannerFamily: string;
  plannerCreature: string;
  plannerTrait: string;
}

export interface PlannerMappingFile {
  schemaVersion: number;
  source: PlannerMappingSource;
  /** Planner 2-letter specialization abbreviation → Atlas spec id (43/43). */
  specs: Record<string, string>;
  /** Planner 3-character anointment UID → Atlas perk id (603 mapped entries). */
  anointments: Record<string, string>;
  /** Planner anointment IDs that have no matching Atlas perk (e.g. SMK Purge). */
  unresolvedAnointments: Record<string, PlannerUnresolvedAnointment>;
  /** Planner spelling variants for two Atlas trait hashes. */
  traitUidAliases: PlannerTraitUidAlias[];
}

const FILE = raw as unknown as PlannerMappingFile;

export const PLANNER_MAPPING = FILE;
export const PLANNER_MAPPING_SOURCE = FILE.source;
export const PLANNER_SPEC_ABBREVIATIONS: Readonly<Record<string, string>> = FILE.specs;
export const PLANNER_ANOINTMENTS: Readonly<Record<string, string>> = FILE.anointments;
export const PLANNER_UNRESOLVED_ANOINTMENTS: Readonly<Record<string, PlannerUnresolvedAnointment>> = FILE.unresolvedAnointments;
export const PLANNER_TRAIT_UID_ALIASES: readonly PlannerTraitUidAlias[] = FILE.traitUidAliases;
