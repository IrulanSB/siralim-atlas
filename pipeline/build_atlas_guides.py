"""Build public/data/atlasGuides.json — curated Atlas build guides (Atlas builds).

Reads:
  data/guides/<slug>.json     one curated guide per file (source schema below)
  public/data/*.json          Atlas catalogs, snapshot metadata and rules

Writes:
  public/data/atlasGuides.json   deterministic shard
  public/data/meta.json          counts.atlasGuides + snapshotNotes.atlasGuides (other fields preserved)

Atlas builds are curated build guides (NOT Shared builds; Shared builds remain owner-approved
player submissions only). Every guide has ordered full-snapshot stages from the canonical set:
  early (RD 1–25), mid (RD 26–64), late (RD 65–239), gate (RD 240–414), endgame (RD 415+)
At least early and endgame are required; stages must appear in canonical order.

Source schema (strict allowlist — unknown keys rejected):
  required top-level: slug, name, specializationId, tags, difficulty, summary, overview,
                      commentary, stages, evidence, curator, revision
  optional top-level: createdAt, updatedAt (ISO; default "<snapshot>T00:00:00.000Z")
  name: 3–70 single line. specializationId resolves in specs.json (specName is derived).
  tags: ≤4 unique from ATLAS_TAGS. difficulty: beginner|intermediate|advanced.
  summary: 20–160 single line. overview: 80–4000.
  commentary: object with ALL keys (1..limit each):
      turnOrder(1-1200), macros(1-1200), statPriorities(1-800), matchups(1-800),
      weakness(1-600), whenToUse(1-500), gate(1-800), mandatory(1-800),
      anointNotes(1-800), relicNotes(1-800), changelog(1-400)
    overview + commentary combined limit 12,000 characters.
  evidence (strict keys): verification (simulated|in-game|mixed), dataVersion (= snapshot),
      summary (20–800), optional rd (1–600|null), scenarioIds (≤20 known scenario ids),
      engineSupport (strong|moderate|partial|design-first), knownModelGaps (≤10 strings 1–240),
      optimizer {dummyDamage?, enemySurvivabilityPct?, coveragePct?, objectives?, notes?},
      sim {horizonTurns?, clearedScenarios?, failedScenarios?, notes?}.
  stages: list in canonical order, must include early and endgame; each stage:
      id, rdTarget (inside the stage RD band), headline (3–120), summary (20–800),
      goals (1–6 strings 1–200), optional changes (≤8), tips (≤8),
      commentary (partial subset of the commentary keys, 1..limit each),
      upgradePriority (≤8 strings 1–160), build (full Build snapshot, 6 party slots).
  build: specializationId must equal the guide specializationId; source id/name/timestamps/
      dataVersion/origins/isSample are stripped and canonicalized:
      id "atlasg:<slug>:<stage>", slot ids "ags-<slug>-<stage>-<n>",
      relic plan ids "agr-<slug>-<stage>-<n>", name "<specName> — <name> · <stageLabel>".
      perkOrder, slot notes, Nether notes, build notes are preserved. Partial parties (1–6
      creatures, pristine empty slots) are legal before endgame; endgame must be 6/6 legal.
  Stage planning envelopes (advisory, NOT game restrictions) are enforced per stage:
      early:   artifact ≤T5, gems ≤T5, no relics/cards/nether/guilds/anointments/ascension
      mid:     artifact ≤T15, gems ≤T10, no relics/cards/nether/guilds/anointments/ascension
      late:    artifact ≤T35, gems ≤T15, relics allowed, cards ≤T1, no nether/guilds/anointments/ascension
      gate:    artifact ≤T50 (+extraUpgrade), gems ≤T15, relics, cards ≤T2, nether allowed,
               no guilds/anointments/ascension
      endgame: artifact ≤T50 (+extra), gems ≤T15, relics, cards ≤T3, nether/guilds/anointments/ascension allowed

The shard meta.generatedAt is deterministic: the latest guide updatedAt when guides exist, otherwise
"<snapshot>T00:00:00.000Z". Re-running with unchanged sources is byte-identical.
"""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
GUIDES = ROOT / "data" / "guides"

SCHEMA_VERSION = 1
REVIEW_POLICY = "atlas-curated-build-guides"

SHARD_NOTE = (
    "Atlas builds: curated Atlas build guides. Every record is an Atlas-curated build guide "
    "compiled by pipeline/build_atlas_guides.py from data/guides/*.json and validated against "
    "the current snapshot. Atlas builds are separate from Shared builds (owner-approved player "
    "submissions) and are not gameplay data."
)
ATLAS_GUIDES_META_NOTE = (
    "Atlas builds: curated Atlas build guides compiled by pipeline/build_atlas_guides.py from "
    "data/guides/*.json. Guides are authored/curated for Atlas, carry ordered full-snapshot "
    "progression stages (early/mid/late/gate/endgame), evidence metadata and planning envelopes, "
    "and are separate from owner-approved Shared builds."
)

STAGE_ORDER = ("early", "mid", "late", "gate", "endgame")
STAGE_LABELS = {
    "early": "Early",
    "mid": "Mid",
    "late": "Late",
    "gate": "Gate of the Gods",
    "endgame": "Endgame",
}
STAGE_BANDS = {
    "early": (1, 25),
    "mid": (26, 64),
    "late": (65, 239),
    "gate": (240, 414),
    "endgame": (415, 600),
}
STAGE_ENVELOPES = {
    "early": {
        "maxArtifactTier": 5, "allowExtraUpgrade": False, "maxGemTier": 5,
        "maxRelicRank": 0, "maxCardTier": 0, "allowNether": False,
        "allowGuilds": False, "allowAnointments": False, "allowAscension": False,
    },
    "mid": {
        "maxArtifactTier": 15, "allowExtraUpgrade": False, "maxGemTier": 10,
        "maxRelicRank": 0, "maxCardTier": 0, "allowNether": False,
        "allowGuilds": False, "allowAnointments": False, "allowAscension": False,
    },
    "late": {
        "maxArtifactTier": 35, "allowExtraUpgrade": False, "maxGemTier": 15,
        "maxRelicRank": 100, "maxCardTier": 1, "allowNether": False,
        "allowGuilds": False, "allowAnointments": False, "allowAscension": False,
    },
    "gate": {
        "maxArtifactTier": 50, "allowExtraUpgrade": True, "maxGemTier": 15,
        "maxRelicRank": 100, "maxCardTier": 2, "allowNether": True,
        "allowGuilds": False, "allowAnointments": False, "allowAscension": False,
    },
    "endgame": {
        "maxArtifactTier": 50, "allowExtraUpgrade": True, "maxGemTier": 15,
        "maxRelicRank": 100, "maxCardTier": 3, "allowNether": True,
        "allowGuilds": True, "allowAnointments": True, "allowAscension": True,
    },
}

ATLAS_TAGS = (
    "beginner-friendly", "budget", "no-relics", "endgame", "boss-killer", "speed-farm",
    "auto-battler", "tanky", "glass-cannon", "combo", "low-apm", "high-apm", "realm-push",
    "experimental", "thematic",
)
ATLAS_TAGS_SET = set(ATLAS_TAGS)
DIFFICULTIES = ("beginner", "intermediate", "advanced")
VERIFICATIONS = ("simulated", "in-game", "mixed")
ENGINE_SUPPORT = ("strong", "moderate", "partial", "design-first")

NAME_MIN, NAME_MAX = 3, 70
SUMMARY_MIN, SUMMARY_MAX = 20, 160
OVERVIEW_MIN, OVERVIEW_MAX = 80, 4000
COMMENTARY_TOTAL_MAX = 12000
TAGS_MAX = 4
HEADLINE_MIN, HEADLINE_MAX = 3, 120
STAGE_SUMMARY_MIN, STAGE_SUMMARY_MAX = 20, 800
GOALS_MAX, GOAL_MAX = 6, 200
CHANGES_MAX, CHANGE_MAX = 8, 200
TIPS_MAX, TIP_MAX = 8, 240
UPGRADE_PRIORITY_MAX, UPGRADE_PRIORITY_ITEM_MAX = 8, 160
STAGE_COMMENTARY_FIELDS = (
    "turnOrder", "macros", "statPriorities", "matchups", "weakness", "whenToUse", "gate",
    "mandatory", "anointNotes", "relicNotes", "changelog",
)
COMMENTARY_LIMITS = {
    "turnOrder": (1, 1200),
    "macros": (1, 1200),
    "statPriorities": (1, 800),
    "matchups": (1, 800),
    "weakness": (1, 600),
    "whenToUse": (1, 500),
    "gate": (1, 800),
    "mandatory": (1, 800),
    "anointNotes": (1, 800),
    "relicNotes": (1, 800),
    "changelog": (1, 400),
}
CURATOR_MIN, CURATOR_MAX = 2, 60
EVIDENCE_SUMMARY_MIN, EVIDENCE_SUMMARY_MAX = 20, 800
EVIDENCE_LIST_MAX = 10
KNOWN_GAP_MAX = 240
MAX_ISO_LEN = 40
NOTES_MAX = 2000
SLOT_NOTES_MAX = 500
BUILD_NAME_MAX = 120
RD_MIN, RD_MAX = 1, 600
GUIDE_SLUG_MAX = 80

FORBIDDEN_PROVIDER_RE = re.compile(
    r"rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium",
    re.I,
)
LEGACY_COMMUNITY_RE = re.compile(
    r"originCommunityId|communityBuilds|build_community_library|data/community|community:"
)
TERMINOLOGY_RE = re.compile(r"\bofficial\b|\bapproved\s+builds?\b", re.I)
EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
HTML_TAG_RE = re.compile(r"<\s*/?\s*[a-zA-Z!?][^>]*>")
SCRIPT_TEXT_RE = re.compile(r"\b(?:javascript|vbscript)\s*:", re.I)
CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

TOP_REQUIRED = {
    "slug", "name", "specializationId", "tags", "difficulty", "summary", "overview",
    "commentary", "stages", "evidence", "curator", "revision",
}
TOP_OPTIONAL = {"createdAt", "updatedAt"}
TOP_ALLOWED = TOP_REQUIRED | TOP_OPTIONAL

STAGE_REQUIRED = {"id", "rdTarget", "headline", "summary", "goals", "build"}
STAGE_OPTIONAL = {"changes", "tips", "commentary", "upgradePriority"}
STAGE_ALLOWED = STAGE_REQUIRED | STAGE_OPTIONAL

EVIDENCE_REQUIRED = {"verification", "dataVersion", "summary"}
EVIDENCE_OPTIONAL = {"rd", "scenarioIds", "engineSupport", "knownModelGaps", "optimizer", "sim"}
EVIDENCE_ALLOWED = EVIDENCE_REQUIRED | EVIDENCE_OPTIONAL
EVIDENCE_OPTIMIZER_KEYS = {"dummyDamage", "enemySurvivabilityPct", "coveragePct", "objectives", "notes"}
EVIDENCE_SIM_KEYS = {"horizonTurns", "clearedScenarios", "failedScenarios", "notes"}

BUILD_SOURCE_ALLOWED = {
    "id", "name", "createdAt", "updatedAt", "dataVersion", "isSample",
    "originSharedId", "originGuideId", "originStageId",
    "notes", "specializationId", "party", "perkRanks", "perkOrder", "anointments",
    "ascensionAllSpecs", "relics", "cardTargets", "guildTargets",
}
SLOT_ALLOWED = {"id", "creatureId", "fusionId", "artifact", "artifactTraitId", "nether", "gems", "notes"}
ARTIFACT_ALLOWED = {"typeId", "tier", "extraUpgrade", "statSlots", "trickSlots", "spellSlotId"}
NETHER_ALLOWED = {"enabled", "rarity", "traitIds", "spellIds", "extraGemSlots", "note"}
GEM_ALLOWED = {"spellId", "tier", "propertyIds"}
RELIC_ALLOWED = {"id", "relicId", "bearer", "rank"}


def load(name: str):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def save(name: str, obj) -> None:
    (DATA / f"{name}.json").write_text(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )


def is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def parse_iso(value) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    raw = value.strip()
    if raw.endswith("Z") or raw.endswith("z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_public_text(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n").strip()


def text_problem(text: str) -> str | None:
    if CONTROL_RE.search(text):
        return "contains unsupported control characters"
    if HTML_TAG_RE.search(text) or SCRIPT_TEXT_RE.search(text):
        return "contains HTML or script markup; plain text only"
    if EMAIL_RE.search(text):
        return "contains an email address; remove personal contact details"
    if FORBIDDEN_PROVIDER_RE.search(text):
        return "mentions a forbidden provider"
    if LEGACY_COMMUNITY_RE.search(text):
        return "contains a legacy community reference"
    if TERMINOLOGY_RE.search(text):
        return "uses disallowed terminology (write Atlas builds / Atlas curated / Atlas build guide; never official or Approved build)"
    return None


def check_public_text(label: str, raw, fail, *, min_len: int = 0, max_len: int,
                      single_line: bool = False, required: bool = True) -> str:
    if not isinstance(raw, str):
        fail(f"{label} must be a string")
        return ""
    text = normalize_public_text(raw)
    if not text:
        if required:
            fail(f"{label} is required")
        return ""
    if single_line and "\n" in text:
        fail(f"{label} must be a single line")
    n = len(text)
    if n < min_len:
        fail(f"{label} must be at least {min_len} characters (currently {n})")
    elif n > max_len:
        fail(f"{label} must be at most {max_len} characters (currently {n})")
    problem = text_problem(text)
    if problem:
        fail(f"{label} {problem}")
    return text


def is_blank_ref(value) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def all_blank_refs(values) -> bool:
    if values is None:
        return True
    if not isinstance(values, list):
        return False
    return all(is_blank_ref(v) for v in values)


def is_pristine_empty_slot(slot) -> bool:
    if not isinstance(slot, dict):
        return False
    if slot.get("creatureId") is not None:
        return False
    if not is_blank_ref(slot.get("fusionId")):
        return False
    if not is_blank_ref(slot.get("artifactTraitId")):
        return False
    notes = slot.get("notes", "")
    if not isinstance(notes, str) or notes.strip():
        return False
    art = slot.get("artifact")
    if art is not None:
        if not isinstance(art, dict):
            return False
        if not is_blank_ref(art.get("typeId")):
            return False
        if art.get("tier", 1) != 1:
            return False
        if art.get("extraUpgrade", False) is not False:
            return False
        if not all_blank_refs(art.get("statSlots")):
            return False
        if not all_blank_refs(art.get("trickSlots")):
            return False
        if not is_blank_ref(art.get("spellSlotId")):
            return False
    nether = slot.get("nether")
    if nether is not None:
        if not isinstance(nether, dict):
            return False
        if nether.get("enabled", False) is not False:
            return False
        if nether.get("rarity", 0) != 0:
            return False
        if not all_blank_refs(nether.get("traitIds")):
            return False
        if not all_blank_refs(nether.get("spellIds")):
            return False
        if nether.get("extraGemSlots", 0) != 0:
            return False
        note = nether.get("note", "")
        if not isinstance(note, str) or note.strip():
            return False
    gems = slot.get("gems")
    if gems is not None:
        if not isinstance(gems, list):
            return False
        for gem in gems:
            if not isinstance(gem, dict):
                return False
            if not is_blank_ref(gem.get("spellId")):
                return False
            if gem.get("tier", 1) != 1:
                return False
            if not all_blank_refs(gem.get("propertyIds")):
                return False
    return True


def prop_slots_for_tier(tier: int) -> int:
    if tier >= 15:
        return 3
    if tier >= 10:
        return 2
    if tier >= 5:
        return 1
    return 0


class Context:
    """Catalog lookups loaded from public/data (module DATA)."""

    def __init__(self):
        self.meta = load("meta")
        self.rules = load("rules")
        self.specs_by_id = {s["id"]: s for s in load("specs")}
        self.perks_by_id = {p["id"]: p for p in load("perks")}
        self.relics_by_id = {r["id"]: r for r in load("relics")}
        self.cards_by_id = {c["id"]: c for c in load("cards")}
        reference = load("reference")
        self.guild_ids = {g["id"] for g in reference.get("guilds", [])}
        self.creature_ids = {c["id"] for c in load("creatures")}
        self.trait_ids = {t["id"] for t in load("traits")}
        self.spell_ids = {s["id"] for s in load("spells")}
        self.gem_prop_ids = {g["id"] for g in load("gemProps")}
        self.art_mods_by_id = {m["id"]: m for m in load("artifactMods")}
        self.scenario_ids = {s["id"] for s in load("scenarios").get("scenarios", [])}
        self.artifact_types = {t["id"] for t in self.rules.get("artifactTypes", [])}
        self.max_tier = self.rules.get("artifactRules", {}).get("maxTier", 50)
        slot_rules = self.rules.get("artifactSlots", [])
        self.stat_tiers = [s["tier"] for s in slot_rules if s.get("type") == "stat"] or [3, 10, 35]
        self.trick_tiers = [s["tier"] for s in slot_rules if s.get("type") == "trick"] or [5, 25]
        self.trait_tier = next((s["tier"] for s in slot_rules if s.get("type") == "trait"), 15)
        self.spell_tier = next((s["tier"] for s in slot_rules if s.get("type") == "spell"), 50)
        self.nether_tier = next((s["tier"] for s in slot_rules if s.get("type") == "nether"), 50)
        self.nether_needs_extra = next(
            (bool(s.get("requiresExtraUpgrade")) for s in slot_rules if s.get("type") == "nether"), True
        )
        gem_rules = self.rules.get("spellGemRules", {})
        self.default_gem_slots = gem_rules.get("defaultSlots", 3)
        self.max_gem_tier = gem_rules.get("maxTier", 15)
        nether_rules = self.rules.get("netherStoneRules", {})
        self.max_nether_traits = nether_rules.get("maxTraits", 3)
        self.max_nether_spells = nether_rules.get("maxSpells", 3)
        self.max_nether_extra_gems = nether_rules.get("estimatedMaxSpellSlots", 8)
        anoint_rules = self.rules.get("anointmentRules", {})
        self.base_anointment_cap = anoint_rules.get("baseCap", 5)
        self.royal_rules = anoint_rules.get("royal", {})
        self.highborn_id = next(
            (p["id"] for p in load("perks") if p.get("specName") == "Royal" and p.get("name") == "Highborn"), None
        )
        self.master_of_all_id = next(
            (p["id"] for p in load("perks") if p.get("specName") == "Royal" and p.get("name") == "Master of All"), None
        )

    def anointment_cap(self, spec_id: str | None, perk_ranks: dict, ascension_all: bool) -> int:
        cap = self.base_anointment_cap
        spec = self.specs_by_id.get(spec_id) if spec_id else None
        if spec and spec.get("name") == "Royal":
            if self.highborn_id and perk_ranks.get(self.highborn_id, 0) > 0:
                extra_key = "highbornAscensionExtra" if ascension_all else "highbornExtra"
                cap += self.royal_rules.get(extra_key, 0)
            if self.master_of_all_id and perk_ranks.get(self.master_of_all_id, 0) > 0:
                cap += self.royal_rules.get("masterOfAllExtra", 0)
        return cap


def check_string_list(label: str, raw, fail, *, min_items: int, max_items: int,
                      min_len: int, max_len: int) -> list[str]:
    if not isinstance(raw, list):
        fail(f"{label} must be a list of strings")
        return []
    if len(raw) < min_items:
        fail(f"{label} must have at least {min_items} entr{'y' if min_items == 1 else 'ies'} (got {len(raw)})")
    if len(raw) > max_items:
        fail(f"{label} must have at most {max_items} entries (got {len(raw)})")
    out: list[str] = []
    for i, item in enumerate(raw):
        text = check_public_text(f"{label}[{i + 1}]", item, fail, min_len=min_len, max_len=max_len, required=True)
        if text:
            out.append(text)
    return out


def check_scenario_id_list(label: str, raw, ctx: Context, fail) -> list[str]:
    if not isinstance(raw, list):
        fail(f"{label} must be a list of scenario ids")
        return []
    if len(raw) > 20:
        fail(f"{label} must have at most 20 entries (got {len(raw)})")
    out: list[str] = []
    seen: set[str] = set()
    for i, item in enumerate(raw):
        if not isinstance(item, str) or not item.strip():
            fail(f"{label}[{i + 1}] must be a non-empty scenario id")
            continue
        sid = item.strip()
        if sid not in ctx.scenario_ids:
            fail(f"{label}[{i + 1}] {sid!r} does not resolve in scenarios.json")
            continue
        if sid in seen:
            fail(f"{label} repeats scenario id {sid!r}")
            continue
        seen.add(sid)
        out.append(sid)
    return out


def normalize_evidence(raw, ctx: Context, fail) -> dict | None:
    if not isinstance(raw, dict):
        fail("evidence must be an object")
        return None
    unknown = sorted(set(raw.keys()) - EVIDENCE_ALLOWED)
    missing = sorted(EVIDENCE_REQUIRED - set(raw.keys()))
    if unknown:
        fail(f"evidence unknown keys rejected: {', '.join(unknown)}")
    if missing:
        fail(f"evidence missing required keys: {', '.join(missing)}")
    if unknown or missing:
        return None
    verification = raw.get("verification")
    if verification not in VERIFICATIONS:
        fail(f"evidence.verification must be one of {list(VERIFICATIONS)}")
    data_version = raw.get("dataVersion")
    if not isinstance(data_version, str) or data_version != ctx.meta.get("snapshot"):
        fail(f"evidence.dataVersion must equal the snapshot {ctx.meta.get('snapshot')!r}")
    summary = check_public_text("evidence.summary", raw.get("summary"), fail,
                                min_len=EVIDENCE_SUMMARY_MIN, max_len=EVIDENCE_SUMMARY_MAX, required=True)
    out: dict[str, Any] = {
        "verification": verification,
        "dataVersion": ctx.meta.get("snapshot"),
        "summary": summary,
    }
    if "rd" in raw:
        rd = raw.get("rd")
        if rd is not None and (not is_int(rd) or not (RD_MIN <= rd <= RD_MAX)):
            fail(f"evidence.rd must be null or an integer {RD_MIN}..{RD_MAX}")
        out["rd"] = rd
    if "scenarioIds" in raw:
        out["scenarioIds"] = check_scenario_id_list("evidence.scenarioIds", raw.get("scenarioIds"), ctx, fail)
    if "engineSupport" in raw:
        es = raw.get("engineSupport")
        if es not in ENGINE_SUPPORT:
            fail(f"evidence.engineSupport must be one of {list(ENGINE_SUPPORT)}")
        out["engineSupport"] = es
    if "knownModelGaps" in raw:
        gaps = check_string_list("evidence.knownModelGaps", raw.get("knownModelGaps"), fail,
                                 min_items=0, max_items=EVIDENCE_LIST_MAX, min_len=1, max_len=KNOWN_GAP_MAX)
        out["knownModelGaps"] = gaps
    if "optimizer" in raw:
        opt = raw.get("optimizer")
        if not isinstance(opt, dict):
            fail("evidence.optimizer must be an object")
        else:
            extra = sorted(set(opt.keys()) - EVIDENCE_OPTIMIZER_KEYS)
            if extra:
                fail(f"evidence.optimizer unknown keys rejected: {', '.join(extra)}")
            out_opt: dict[str, Any] = {}
            for key in ("dummyDamage",):
                if key in opt:
                    v = opt.get(key)
                    if not isinstance(v, (int, float)) or isinstance(v, bool) or v < 0:
                        fail(f"evidence.optimizer.{key} must be a non-negative number")
                    out_opt[key] = v
            for key in ("enemySurvivabilityPct", "coveragePct"):
                if key in opt:
                    v = opt.get(key)
                    if not isinstance(v, (int, float)) or isinstance(v, bool) or not (0 <= v <= 100):
                        fail(f"evidence.optimizer.{key} must be a number 0..100")
                    out_opt[key] = v
            if "objectives" in opt:
                out_opt["objectives"] = check_string_list(
                    "evidence.optimizer.objectives", opt.get("objectives"), fail,
                    min_items=0, max_items=8, min_len=1, max_len=120)
            if "notes" in opt:
                out_opt["notes"] = check_string_list(
                    "evidence.optimizer.notes", opt.get("notes"), fail,
                    min_items=0, max_items=8, min_len=1, max_len=240)
            out["optimizer"] = out_opt
    if "sim" in raw:
        sim = raw.get("sim")
        if not isinstance(sim, dict):
            fail("evidence.sim must be an object")
        else:
            extra = sorted(set(sim.keys()) - EVIDENCE_SIM_KEYS)
            if extra:
                fail(f"evidence.sim unknown keys rejected: {', '.join(extra)}")
            out_sim: dict[str, Any] = {}
            if "horizonTurns" in sim:
                ht = sim.get("horizonTurns")
                if not is_int(ht) or not (1 <= ht <= 50):
                    fail("evidence.sim.horizonTurns must be an integer 1..50")
                out_sim["horizonTurns"] = ht
            if "clearedScenarios" in sim:
                out_sim["clearedScenarios"] = check_scenario_id_list(
                    "evidence.sim.clearedScenarios", sim.get("clearedScenarios"), ctx, fail)
            if "failedScenarios" in sim:
                out_sim["failedScenarios"] = check_scenario_id_list(
                    "evidence.sim.failedScenarios", sim.get("failedScenarios"), ctx, fail)
            if "notes" in sim:
                out_sim["notes"] = check_string_list(
                    "evidence.sim.notes", sim.get("notes"), fail,
                    min_items=0, max_items=8, min_len=1, max_len=240)
            out["sim"] = out_sim
    return out


def normalize_commentary(raw, fail, *, require_all: bool, label_prefix: str) -> dict[str, str]:
    if not isinstance(raw, dict):
        fail(f"{label_prefix} must be an object")
        return {}
    unknown = sorted(set(raw.keys()) - set(STAGE_COMMENTARY_FIELDS))
    if unknown:
        fail(f"{label_prefix} unknown keys rejected: {', '.join(unknown)}")
    out: dict[str, str] = {}
    for key in STAGE_COMMENTARY_FIELDS:
        if key not in raw:
            if require_all:
                fail(f"{label_prefix}.{key} is required")
            continue
        min_len, max_len = COMMENTARY_LIMITS[key]
        text = check_public_text(f"{label_prefix}.{key}", raw.get(key), fail,
                                 min_len=min_len, max_len=max_len, required=True)
        if text:
            out[key] = text
    return out


def normalize_stage_build(raw_build, *, slug: str, stage_id: str, spec_id: str, spec_name: str,
                          guide_name: str, guide_created_at: str, guide_updated_at: str,
                          ctx: Context, fail) -> dict | None:
    if not isinstance(raw_build, dict):
        fail(f"stages[{stage_id}].build must be a canonical Build object")
        return None
    unknown = sorted(set(raw_build.keys()) - BUILD_SOURCE_ALLOWED)
    if unknown:
        fail(f"stages[{stage_id}].build unknown keys rejected: {', '.join(unknown)}")
        return None
    env = STAGE_ENVELOPES[stage_id]

    build_spec = raw_build.get("specializationId", None)
    if build_spec != spec_id:
        fail(f"stages[{stage_id}].build.specializationId must equal the guide specializationId {spec_id!r}")

    # --- Party ---
    party_raw = raw_build.get("party")
    if not isinstance(party_raw, list):
        fail(f"stages[{stage_id}].build.party must be a list of six slots")
        return None
    if len(party_raw) != 6:
        fail(f"stages[{stage_id}].build.party must have exactly 6 slots (got {len(party_raw)})")
        return None
    party: list[dict] = []
    for i, slot_raw in enumerate(party_raw):
        slot = normalize_stage_slot(slot_raw, slug, stage_id, i, env, ctx, fail)
        if slot is None:
            return None
        party.append(slot)

    creature_count = sum(1 for s in party if s["creatureId"])
    if not (1 <= creature_count <= 6):
        fail(f"stages[{stage_id}].build.party must include 1..6 resolving creatures (got {creature_count})")
        return None
    if stage_id == "endgame" and creature_count != 6:
        fail(f"stages[{stage_id}] endgame build must field a full 6/6 party (got {creature_count})")
        return None

    # --- Perk ranks ---
    perk_ranks_raw = raw_build.get("perkRanks", {})
    if not isinstance(perk_ranks_raw, dict):
        fail(f"stages[{stage_id}].build.perkRanks must be an object")
        return None
    perk_ranks: dict[str, int] = {}
    for pid, rank in perk_ranks_raw.items():
        perk = ctx.perks_by_id.get(pid)
        if not perk:
            fail(f"stages[{stage_id}].build.perkRanks references unknown perk {pid!r}")
            return None
        if perk.get("specId") != spec_id:
            fail(f"stages[{stage_id}].build.perkRanks perk {pid!r} does not belong to specialization {spec_id!r}")
            return None
        if not is_int(rank) or rank < 0 or rank > perk["ranks"]:
            fail(f"stages[{stage_id}].build.perkRanks[{pid}] must be an integer 0..{perk['ranks']}")
            return None
        if rank > 0:
            if not env["allowAscension"] and perk.get("ascension"):
                fail(f"stages[{stage_id}]: Ascension perk {perk.get('name', pid)!r} is outside the {stage_id} planning envelope")
                return None
            perk_ranks[pid] = rank

    # --- Perk order ---
    perk_order = None
    if "perkOrder" in raw_build:
        po = raw_build.get("perkOrder")
        if not isinstance(po, list) or any(not isinstance(x, str) for x in po):
            fail(f"stages[{stage_id}].build.perkOrder must be a list of perk ids")
            return None
        if len(po) > 64:
            fail(f"stages[{stage_id}].build.perkOrder is too long")
            return None
        seen: set[str] = set()
        cleaned_order: list[str] = []
        for pid in po:
            perk = ctx.perks_by_id.get(pid)
            if not perk:
                fail(f"stages[{stage_id}].build.perkOrder references unknown perk {pid!r}")
                return None
            if perk.get("specId") != spec_id:
                fail(f"stages[{stage_id}].build.perkOrder perk {pid!r} does not belong to specialization {spec_id!r}")
                return None
            if perk_ranks.get(pid, 0) <= 0:
                fail(f"stages[{stage_id}].build.perkOrder perk {pid!r} has no ranks in perkRanks")
                return None
            if pid in seen:
                fail(f"stages[{stage_id}].build.perkOrder repeats perk {pid!r}")
                return None
            seen.add(pid)
            cleaned_order.append(pid)
        perk_order = cleaned_order

    # --- Anointments ---
    anointments_raw = raw_build.get("anointments", [])
    if not isinstance(anointments_raw, list) or any(not isinstance(x, str) for x in anointments_raw):
        fail(f"stages[{stage_id}].build.anointments must be a list of perk ids")
        return None
    anointments: list[str] = []
    for pid in anointments_raw:
        perk = ctx.perks_by_id.get(pid)
        if not perk:
            fail(f"stages[{stage_id}].build.anointments references unknown perk {pid!r}")
            return None
        if pid in anointments:
            fail(f"stages[{stage_id}].build.anointments lists {pid} more than once")
            return None
        if not perk.get("anointmentEligible"):
            fail(f"stages[{stage_id}].build.anointments: {pid} is not Anointment-eligible")
            return None
        anointments.append(pid)
    if not env["allowAnointments"] and anointments:
        fail(f"stages[{stage_id}]: Anointments are outside the {stage_id} planning envelope")
        return None

    ascension_all = raw_build.get("ascensionAllSpecs", False)
    if not isinstance(ascension_all, bool):
        fail(f"stages[{stage_id}].build.ascensionAllSpecs must be a boolean")
        return None
    if not env["allowAscension"] and ascension_all:
        fail(f"stages[{stage_id}]: ascensionAllSpecs is outside the {stage_id} planning envelope")
        return None
    cap = ctx.anointment_cap(spec_id, perk_ranks, ascension_all)
    if len(anointments) > cap:
        fail(f"stages[{stage_id}].build.anointments has {len(anointments)} entries, over the cap of {cap}")
        return None

    # --- Relics ---
    relics_raw = raw_build.get("relics", [])
    if not isinstance(relics_raw, list):
        fail(f"stages[{stage_id}].build.relics must be a list")
        return None
    max_relic_rank = env["maxRelicRank"]
    if relics_raw and max_relic_rank <= 0:
        fail(f"stages[{stage_id}]: Relics are outside the {stage_id} planning envelope")
        return None
    relics: list[dict] = []
    seen_relic_ids: set[str] = set()
    seen_bearers: set[int] = set()
    for i, relic_raw in enumerate(relics_raw):
        label = f"stages[{stage_id}].build.relics[{i + 1}]"
        if not isinstance(relic_raw, dict):
            fail(f"{label} must be an object")
            return None
        extra = sorted(set(relic_raw.keys()) - RELIC_ALLOWED)
        if extra:
            fail(f"{label} unknown keys rejected: {', '.join(extra)}")
            return None
        rid = relic_raw.get("relicId")
        if not isinstance(rid, str) or rid not in ctx.relics_by_id:
            fail(f"{label}.relicId {rid!r} does not resolve in relics.json")
            return None
        if rid in seen_relic_ids:
            fail(f"{label}: Relic {rid} is attuned more than once")
            return None
        seen_relic_ids.add(rid)
        bearer = relic_raw.get("bearer")
        if bearer is not None:
            if not is_int(bearer) or not (0 <= bearer <= 5):
                fail(f"{label}.bearer must be null or a slot index 0..5")
                return None
            if bearer in seen_bearers:
                fail(f"{label}: slot {bearer + 1} has more than one Relic")
                return None
            seen_bearers.add(bearer)
            if party[bearer].get("creatureId") is None:
                fail(f"{label}: Relic bearer slot {bearer + 1} has no creature")
                return None
        rank = relic_raw.get("rank", 1)
        rank_cap = min(100, max_relic_rank)
        if not is_int(rank) or not (1 <= rank <= rank_cap):
            fail(f"{label}.rank must be an integer 1..{rank_cap} in the {stage_id} planning envelope")
            return None
        relics.append({
            "id": f"agr-{slug}-{stage_id}-{i + 1}",
            "relicId": rid,
            "bearer": bearer,
            "rank": rank,
        })

    # --- Card targets ---
    card_targets_raw = raw_build.get("cardTargets", {})
    if not isinstance(card_targets_raw, dict):
        fail(f"stages[{stage_id}].build.cardTargets must be an object")
        return None
    card_targets: dict[str, int] = {}
    for cid, tier in card_targets_raw.items():
        card = ctx.cards_by_id.get(cid)
        if not card:
            fail(f"stages[{stage_id}].build.cardTargets references unknown card set {cid!r}")
            return None
        max_tier = len(card.get("tiers", [])) or 3
        if not is_int(tier) or not (0 <= tier <= max_tier):
            fail(f"stages[{stage_id}].build.cardTargets[{cid}] must be an integer 0..{max_tier}")
            return None
        if tier > 0:
            if tier > env["maxCardTier"]:
                if env["maxCardTier"] <= 0:
                    fail(f"stages[{stage_id}]: card targets are outside the {stage_id} planning envelope")
                else:
                    fail(f"stages[{stage_id}].build.cardTargets[{cid}] tier {tier} exceeds the {stage_id} planning envelope max tier {env['maxCardTier']}")
                return None
            card_targets[cid] = tier

    # --- Guild targets ---
    guild_targets_raw = raw_build.get("guildTargets", {})
    if not isinstance(guild_targets_raw, dict):
        fail(f"stages[{stage_id}].build.guildTargets must be an object")
        return None
    guild_targets: dict[str, int] = {}
    for gid, rank in guild_targets_raw.items():
        if gid not in ctx.guild_ids:
            fail(f"stages[{stage_id}].build.guildTargets references unknown guild {gid!r}")
            return None
        if not is_int(rank) or not (0 <= rank <= 50):
            fail(f"stages[{stage_id}].build.guildTargets[{gid}] must be an integer 0..50")
            return None
        if rank > 0:
            if not env["allowGuilds"]:
                fail(f"stages[{stage_id}]: Guild targets are outside the {stage_id} planning envelope")
                return None
            guild_targets[gid] = rank

    # --- Notes ---
    notes_raw = raw_build.get("notes", "")
    if not isinstance(notes_raw, str):
        fail(f"stages[{stage_id}].build.notes must be a string")
        return None
    notes = normalize_public_text(notes_raw)
    if len(notes) > NOTES_MAX:
        fail(f"stages[{stage_id}].build.notes must be at most {NOTES_MAX} characters")
        return None
    if notes and text_problem(notes):
        fail(f"stages[{stage_id}].build.notes {text_problem(notes)}")
        return None

    spec_prefix = f"{spec_name} — "
    build_name = f"{guide_name} · {STAGE_LABELS[stage_id]}" if guide_name.lower().startswith(spec_prefix.lower()) else f"{spec_prefix}{guide_name} · {STAGE_LABELS[stage_id]}"
    if len(build_name) > BUILD_NAME_MAX:
        fail(f"stages[{stage_id}] canonical build name is too long ({len(build_name)} > {BUILD_NAME_MAX})")
        return None
    if len(notes) > NOTES_MAX:
        return None

    build: dict[str, Any] = {
        "id": f"atlasg:{slug}:{stage_id}",
        "name": build_name,
        "createdAt": guide_created_at,
        "updatedAt": guide_updated_at,
        "dataVersion": ctx.meta.get("snapshot"),
        "notes": notes,
        "specializationId": spec_id,
        "party": party,
        "perkRanks": dict(sorted(perk_ranks.items())),
    }
    if perk_order is not None:
        build["perkOrder"] = perk_order
    build.update({
        "anointments": anointments,
        "ascensionAllSpecs": ascension_all,
        "relics": relics,
        "cardTargets": dict(sorted(card_targets.items())),
        "guildTargets": dict(sorted(guild_targets.items())),
    })
    return build


def normalize_stage_slot(raw, slug: str, stage_id: str, index: int, env: dict,
                         ctx: Context, fail) -> dict | None:
    label = f"stages[{stage_id}].build.party[{index + 1}]"
    if not isinstance(raw, dict):
        fail(f"{label} must be an object")
        return None
    extra = sorted(set(raw.keys()) - SLOT_ALLOWED)
    if extra:
        fail(f"{label} unknown keys rejected: {', '.join(extra)}")
        return None
    slot_id = f"ags-{slug}-{stage_id}-{index + 1}"
    creature_id = raw.get("creatureId")
    if creature_id is None:
        if not is_pristine_empty_slot(raw):
            fail(
                f"{label}: empty party slot (creatureId null) must be pristine; "
                "remove artifact, gems, nether, notes, fusion, or artifactTrait content"
            )
            return None
        return {
            "id": slot_id,
            "creatureId": None,
            "fusionId": None,
            "artifact": {
                "typeId": None,
                "tier": 1,
                "extraUpgrade": False,
                "statSlots": [None] * len(ctx.stat_tiers),
                "trickSlots": [None] * len(ctx.trick_tiers),
                "spellSlotId": None,
            },
            "artifactTraitId": None,
            "nether": {
                "enabled": False,
                "rarity": 0,
                "traitIds": [None] * ctx.max_nether_traits,
                "spellIds": [None] * ctx.max_nether_spells,
                "extraGemSlots": 0,
                "note": "",
            },
            "gems": [
                {"spellId": None, "tier": 1, "propertyIds": [None, None, None]}
                for _ in range(ctx.default_gem_slots)
            ],
            "notes": "",
        }
    if not isinstance(creature_id, str) or creature_id not in ctx.creature_ids:
        fail(f"{label}.creatureId must be null (pristine empty slot) or resolve to a known creature")
        return None
    fusion_id = raw.get("fusionId")
    if fusion_id is not None:
        if not isinstance(fusion_id, str) or fusion_id not in ctx.creature_ids:
            fail(f"{label}.fusionId must be null or resolve to a known creature")
            return None
        if fusion_id == creature_id:
            fail(f"{label}: a creature cannot be fused with itself")
            return None
    artifact_trait_id = raw.get("artifactTraitId")
    if artifact_trait_id is not None and (
        not isinstance(artifact_trait_id, str) or artifact_trait_id not in ctx.trait_ids
    ):
        fail(f"{label}.artifactTraitId must be null or resolve to a known trait")
        return None

    # --- Artifact ---
    art_raw = raw.get("artifact", {})
    if not isinstance(art_raw, dict):
        fail(f"{label}.artifact must be an object")
        return None
    extra = sorted(set(art_raw.keys()) - ARTIFACT_ALLOWED)
    if extra:
        fail(f"{label}.artifact unknown keys rejected: {', '.join(extra)}")
        return None
    type_id = art_raw.get("typeId")
    if type_id is not None and (not isinstance(type_id, str) or type_id not in ctx.artifact_types):
        fail(f"{label}.artifact.typeId {type_id!r} does not resolve in artifact types")
        return None
    tier = art_raw.get("tier", 1)
    if not is_int(tier) or not (1 <= tier <= ctx.max_tier):
        fail(f"{label}.artifact.tier must be an integer 1..{ctx.max_tier}")
        return None
    if tier > env["maxArtifactTier"]:
        fail(f"{label}: Artifact tier T{tier} exceeds the {stage_id} planning envelope (max T{env['maxArtifactTier']})")
        return None
    extra_upgrade = art_raw.get("extraUpgrade", False)
    if not isinstance(extra_upgrade, bool):
        fail(f"{label}.artifact.extraUpgrade must be a boolean")
        return None
    if extra_upgrade and not env["allowExtraUpgrade"]:
        fail(f"{label}: Artifact extra upgrade is outside the {stage_id} planning envelope")
        return None
    if extra_upgrade and tier < ctx.nether_tier:
        fail(f"{label}.artifact.extraUpgrade requires tier {ctx.nether_tier}")
        return None
    stat_slots = normalize_slot_list(
        art_raw.get("statSlots", [None] * len(ctx.stat_tiers)), f"{label}.artifact.statSlots",
        len(ctx.stat_tiers), ctx, "stat", ctx.art_mods_by_id, fail)
    if stat_slots is None:
        return None
    for i, mod_id in enumerate(stat_slots):
        if mod_id and tier < ctx.stat_tiers[i]:
            fail(f"{label}.artifact.statSlots[{i + 1}] unlocks at artifact tier {ctx.stat_tiers[i]}")
            return None
    trick_slots = normalize_slot_list(
        art_raw.get("trickSlots", [None] * len(ctx.trick_tiers)), f"{label}.artifact.trickSlots",
        len(ctx.trick_tiers), ctx, "trick", ctx.art_mods_by_id, fail)
    if trick_slots is None:
        return None
    for i, mod_id in enumerate(trick_slots):
        if mod_id and tier < ctx.trick_tiers[i]:
            fail(f"{label}.artifact.trickSlots[{i + 1}] unlocks at artifact tier {ctx.trick_tiers[i]}")
            return None
    spell_slot_id = art_raw.get("spellSlotId")
    if spell_slot_id is not None:
        if not isinstance(spell_slot_id, str) or spell_slot_id not in ctx.spell_ids:
            fail(f"{label}.artifact.spellSlotId {spell_slot_id!r} does not resolve in spells.json")
            return None
        if tier < ctx.spell_tier:
            fail(f"{label}.artifact.spellSlotId unlocks at artifact tier {ctx.spell_tier}")
            return None
    artifact = {
        "typeId": type_id,
        "tier": tier,
        "extraUpgrade": extra_upgrade,
        "statSlots": stat_slots,
        "trickSlots": trick_slots,
        "spellSlotId": spell_slot_id,
    }
    if artifact_trait_id and tier < ctx.trait_tier:
        fail(f"{label}.artifactTraitId unlocks at artifact tier {ctx.trait_tier}")
        return None

    # --- Nether Stone ---
    nether_raw = raw.get("nether", {})
    if not isinstance(nether_raw, dict):
        fail(f"{label}.nether must be an object")
        return None
    extra = sorted(set(nether_raw.keys()) - NETHER_ALLOWED)
    if extra:
        fail(f"{label}.nether unknown keys rejected: {', '.join(extra)}")
        return None
    enabled = nether_raw.get("enabled", False)
    if not isinstance(enabled, bool):
        fail(f"{label}.nether.enabled must be a boolean")
        return None
    rarity = nether_raw.get("rarity", 0)
    if not is_int(rarity) or rarity < 0:
        fail(f"{label}.nether.rarity must be a non-negative integer")
        return None
    nether_traits = normalize_ref_list(
        nether_raw.get("traitIds", [None] * ctx.max_nether_traits), f"{label}.nether.traitIds",
        ctx.max_nether_traits, ctx.trait_ids, "trait", fail)
    if nether_traits is None:
        return None
    nether_spells = normalize_ref_list(
        nether_raw.get("spellIds", [None] * ctx.max_nether_spells), f"{label}.nether.spellIds",
        ctx.max_nether_spells, ctx.spell_ids, "spell", fail)
    if nether_spells is None:
        return None
    extra_gem_slots = nether_raw.get("extraGemSlots", 0)
    if not is_int(extra_gem_slots) or not (0 <= extra_gem_slots <= ctx.max_nether_extra_gems):
        fail(f"{label}.nether.extraGemSlots must be an integer 0..{ctx.max_nether_extra_gems}")
        return None
    nether_note_raw = nether_raw.get("note", "")
    if not isinstance(nether_note_raw, str):
        fail(f"{label}.nether.note must be a string")
        return None
    nether_note = normalize_public_text(nether_note_raw)
    if len(nether_note) > SLOT_NOTES_MAX:
        fail(f"{label}.nether.note must be at most {SLOT_NOTES_MAX} characters")
        return None
    if nether_note and text_problem(nether_note):
        fail(f"{label}.nether.note {text_problem(nether_note)}")
        return None
    nether_has_content = any(nether_traits) or any(nether_spells) or extra_gem_slots > 0
    nether_any = enabled or nether_has_content or rarity > 0 or bool(nether_note)
    if not env["allowNether"] and nether_any:
        fail(f"{label}: Nether Stone content is outside the {stage_id} planning envelope")
        return None
    if nether_has_content and not enabled:
        fail(f"{label}: Nether Stone blueprint has content but is disabled")
        return None
    nether = {
        "enabled": enabled,
        "rarity": rarity,
        "traitIds": nether_traits,
        "spellIds": nether_spells,
        "extraGemSlots": extra_gem_slots,
        "note": nether_note,
    }
    if enabled or nether_has_content:
        if not (tier == ctx.nether_tier and (extra_upgrade or not ctx.nether_needs_extra)):
            fail(f"{label}: a Nether Stone needs the Nether Slot (artifact tier {ctx.nether_tier}"
                 + (" plus the extra upgrade" if ctx.nether_needs_extra else "") + ")")
            return None

    # --- Spell Gems ---
    allowed_gems = ctx.default_gem_slots
    for mod_id in trick_slots:
        if mod_id and ctx.art_mods_by_id.get(mod_id, {}).get("key") == "SPELLGEMSLOTS":
            allowed_gems += 1
    if nether["enabled"]:
        allowed_gems += extra_gem_slots
    gems_raw = raw.get("gems", [])
    if not isinstance(gems_raw, list):
        fail(f"{label}.gems must be a list")
        return None
    if len(gems_raw) > allowed_gems:
        fail(f"{label}.gems has {len(gems_raw)} entries, but only {allowed_gems} slots are available")
        return None
    gems: list[dict] = []
    for gi, gem_raw in enumerate(gems_raw):
        gem = normalize_gem(gem_raw, f"{label}.gems[{gi + 1}]", ctx, env, fail)
        if gem is None:
            return None
        gems.append(gem)
    while len(gems) < allowed_gems:
        gems.append({"spellId": None, "tier": 1, "propertyIds": [None, None, None]})

    slot_notes_raw = raw.get("notes", "")
    if not isinstance(slot_notes_raw, str):
        fail(f"{label}.notes must be a string")
        return None
    slot_notes = normalize_public_text(slot_notes_raw)
    if len(slot_notes) > SLOT_NOTES_MAX:
        fail(f"{label}.notes must be at most {SLOT_NOTES_MAX} characters")
        return None
    if slot_notes and text_problem(slot_notes):
        fail(f"{label}.notes {text_problem(slot_notes)}")
        return None

    return {
        "id": slot_id,
        "creatureId": creature_id,
        "fusionId": fusion_id,
        "artifact": artifact,
        "artifactTraitId": artifact_trait_id,
        "nether": nether,
        "gems": gems,
        "notes": slot_notes,
    }


def normalize_slot_list(value, label, length, ctx: Context, category: str, mods: dict, fail):
    if not isinstance(value, list):
        fail(f"{label} must be a list")
        return None
    if len(value) > length:
        fail(f"{label} must have at most {length} entries")
        return None
    out = list(value)
    while len(out) < length:
        out.append(None)
    for i, mod_id in enumerate(out):
        if mod_id is None:
            continue
        if not isinstance(mod_id, str) or mod_id not in mods:
            fail(f"{label}[{i + 1}] {mod_id!r} does not resolve in artifactMods.json")
            return None
        if mods[mod_id].get("category") != category:
            fail(f"{label}[{i + 1}] {mod_id} is not a {category} artifact material")
            return None
    return out


def normalize_ref_list(value, label, max_len, valid_ids: set[str], kind: str, fail):
    if not isinstance(value, list):
        fail(f"{label} must be a list")
        return None
    if len(value) > max_len:
        fail(f"{label} must have at most {max_len} entries")
        return None
    out = list(value) + [None] * (max_len - len(value))
    for i, ref_id in enumerate(out):
        if ref_id is None:
            continue
        if not isinstance(ref_id, str) or ref_id not in valid_ids:
            fail(f"{label}[{i + 1}] {ref_id!r} does not resolve ({kind})")
            return None
    return out


def normalize_gem(raw, label: str, ctx: Context, env: dict, fail):
    if not isinstance(raw, dict):
        fail(f"{label} must be an object")
        return None
    extra = sorted(set(raw.keys()) - GEM_ALLOWED)
    if extra:
        fail(f"{label} unknown keys rejected: {', '.join(extra)}")
        return None
    spell_id = raw.get("spellId")
    if spell_id is not None and (not isinstance(spell_id, str) or spell_id not in ctx.spell_ids):
        fail(f"{label}.spellId {spell_id!r} does not resolve in spells.json")
        return None
    tier = raw.get("tier", 1)
    if not is_int(tier) or not (1 <= tier <= ctx.max_gem_tier):
        fail(f"{label}.tier must be an integer 1..{ctx.max_gem_tier}")
        return None
    if tier > env["maxGemTier"]:
        fail(f"{label}: Gem tier {tier} exceeds the planning envelope (max T{env['maxGemTier']})")
        return None
    props_raw = raw.get("propertyIds", [None, None, None])
    if not isinstance(props_raw, list):
        fail(f"{label}.propertyIds must be a list")
        return None
    if len(props_raw) > 3:
        fail(f"{label}.propertyIds must have at most 3 entries")
        return None
    props = list(props_raw) + [None] * (3 - len(props_raw))
    seen_props: set[str] = set()
    filled = 0
    allowed_props = prop_slots_for_tier(tier)
    for i, prop_id in enumerate(props):
        if prop_id is None:
            continue
        if not isinstance(prop_id, str) or prop_id not in ctx.gem_prop_ids:
            fail(f"{label}.propertyIds[{i + 1}] {prop_id!r} does not resolve in gemProps.json")
            return None
        if prop_id in seen_props:
            fail(f"{label}.propertyIds lists {prop_id} more than once")
            return None
        if i >= allowed_props:
            fail(f"{label}: tier {tier} allows {allowed_props} property slot(s); property slot {i + 1} is locked")
            return None
        seen_props.add(prop_id)
        filled += 1
    if filled > allowed_props:
        fail(f"{label}: tier {tier} allows {allowed_props} property slot(s), got {filled}")
        return None
    if filled > 0 and spell_id is None:
        fail(f"{label}: properties are planned on an empty Spell Gem slot")
        return None
    return {"spellId": spell_id, "tier": tier, "propertyIds": props}


def normalize_stage(raw, index: int, stage_id_expected: str | None, ctx: Context, fail,
                    *, slug: str, spec_id: str, spec_name: str, guide_name: str,
                    guide_created_at: str, guide_updated_at: str) -> dict | None:
    label = f"stages[{index}]"
    if not isinstance(raw, dict):
        fail(f"{label} must be an object")
        return None
    unknown = sorted(set(raw.keys()) - STAGE_ALLOWED)
    missing = sorted(STAGE_REQUIRED - set(raw.keys()))
    if unknown:
        fail(f"{label} unknown keys rejected: {', '.join(unknown)}")
    if missing:
        fail(f"{label} missing required keys: {', '.join(missing)}")
    if unknown or missing:
        return None
    stage_id = raw.get("id")
    if stage_id not in STAGE_ORDER:
        fail(f"{label}.id must be one of {list(STAGE_ORDER)}")
        return None
    if stage_id_expected is not None and stage_id != stage_id_expected:
        fail(f"{label}.id {stage_id!r} does not match expected stage order")
    rd_target = raw.get("rdTarget")
    lo, hi = STAGE_BANDS[stage_id]
    if not is_int(rd_target) or not (lo <= rd_target <= hi):
        fail(f"{label}.rdTarget must be an integer {lo}..{hi} for stage {stage_id} (got {rd_target!r})")
    headline = check_public_text(f"{label}.headline", raw.get("headline"), fail,
                                 min_len=HEADLINE_MIN, max_len=HEADLINE_MAX, single_line=True, required=True)
    summary = check_public_text(f"{label}.summary", raw.get("summary"), fail,
                                min_len=STAGE_SUMMARY_MIN, max_len=STAGE_SUMMARY_MAX, required=True)
    goals = check_string_list(f"{label}.goals", raw.get("goals"), fail,
                              min_items=1, max_items=GOALS_MAX, min_len=1, max_len=GOAL_MAX)
    out: dict[str, Any] = {
        "id": stage_id,
        "rdTarget": rd_target,
        "headline": headline,
        "summary": summary,
        "goals": goals,
    }
    if "changes" in raw:
        out["changes"] = check_string_list(f"{label}.changes", raw.get("changes"), fail,
                                          min_items=0, max_items=CHANGES_MAX, min_len=1, max_len=CHANGE_MAX)
    if "tips" in raw:
        out["tips"] = check_string_list(f"{label}.tips", raw.get("tips"), fail,
                                        min_items=0, max_items=TIPS_MAX, min_len=1, max_len=TIP_MAX)
    if "commentary" in raw:
        out["commentary"] = normalize_commentary(raw.get("commentary"), fail, require_all=False,
                                                 label_prefix=f"{label}.commentary")
    if "upgradePriority" in raw:
        out["upgradePriority"] = check_string_list(
            f"{label}.upgradePriority", raw.get("upgradePriority"), fail,
            min_items=0, max_items=UPGRADE_PRIORITY_MAX, min_len=1, max_len=UPGRADE_PRIORITY_ITEM_MAX)
    build = normalize_stage_build(
        raw.get("build"), slug=slug, stage_id=stage_id, spec_id=spec_id, spec_name=spec_name,
        guide_name=guide_name, guide_created_at=guide_created_at, guide_updated_at=guide_updated_at,
        ctx=ctx, fail=fail)
    if build is None:
        return None
    out["build"] = build
    return out


def normalize_guide(raw, filename_slug: str, ctx: Context, errors: list[str]):
    initial_error_count = len(errors)

    def fail(msg: str):
        errors.append(f"{filename_slug}: {msg}")

    if not isinstance(raw, dict):
        fail("top-level JSON must be an object")
        return None
    unknown = sorted(set(raw.keys()) - TOP_ALLOWED)
    missing = sorted(TOP_REQUIRED - set(raw.keys()))
    if unknown:
        fail(f"unknown keys rejected: {', '.join(unknown)}")
    if missing:
        fail(f"missing required keys: {', '.join(missing)}")
    if unknown or missing:
        return None

    slug = raw.get("slug")
    if not isinstance(slug, str) or not SLUG_RE.match(slug):
        fail("slug must be lowercase kebab-case (a-z, 0-9, single hyphens)")
        return None
    if slug != filename_slug:
        fail(f"slug {slug!r} must match filename {filename_slug}.json")
    if len(slug) > GUIDE_SLUG_MAX:
        fail(f"slug must be at most {GUIDE_SLUG_MAX} characters")
        return None

    name = check_public_text("name", raw.get("name"), fail, min_len=NAME_MIN, max_len=NAME_MAX,
                             single_line=True, required=True)
    spec_id = raw.get("specializationId")
    spec = ctx.specs_by_id.get(spec_id) if isinstance(spec_id, str) else None
    if not spec:
        fail(f"specializationId {spec_id!r} does not resolve in specs.json")
        return None
    spec_name = spec["name"]

    tags_raw = raw.get("tags")
    if not isinstance(tags_raw, list):
        fail("tags must be a list of tag strings")
        tags: list[str] = []
    else:
        if len(tags_raw) > TAGS_MAX:
            fail(f"tags must have at most {TAGS_MAX} tags (got {len(tags_raw)})")
        tags = []
        for t in tags_raw:
            if not isinstance(t, str) or not t.strip():
                fail("tags must contain non-empty strings")
                continue
            if t in tags:
                fail(f"tags must not repeat a tag {t!r}")
                continue
            if t not in ATLAS_TAGS_SET:
                fail(f"tags contains unknown tag {t!r}")
                continue
            tags.append(t)

    difficulty = raw.get("difficulty")
    if difficulty not in DIFFICULTIES:
        fail(f"difficulty must be one of {list(DIFFICULTIES)}")

    summary = check_public_text("summary", raw.get("summary"), fail, min_len=SUMMARY_MIN,
                                max_len=SUMMARY_MAX, single_line=True, required=True)
    overview = check_public_text("overview", raw.get("overview"), fail, min_len=OVERVIEW_MIN,
                                 max_len=OVERVIEW_MAX, required=True)
    commentary = normalize_commentary(raw.get("commentary"), fail, require_all=True, label_prefix="commentary")
    combined = len(overview) + sum(len(v) for v in commentary.values())
    if combined > COMMENTARY_TOTAL_MAX:
        fail(f"commentary is too long ({combined} characters; combined limit {COMMENTARY_TOTAL_MAX} "
             "across overview and commentary fields)")

    curator = check_public_text("curator", raw.get("curator"), fail, min_len=CURATOR_MIN,
                                max_len=CURATOR_MAX, single_line=True, required=True)
    revision = raw.get("revision")
    if not is_int(revision) or revision < 1:
        fail("revision must be an integer >= 1")

    snapshot = ctx.meta.get("snapshot", "2026-12-19")
    default_ts = f"{snapshot}T00:00:00.000Z"
    created_at = raw.get("createdAt", default_ts)
    updated_at = raw.get("updatedAt", default_ts)
    created_dt = parse_iso(created_at)
    updated_dt = parse_iso(updated_at)
    if not isinstance(created_at, str) or len(created_at.strip()) > MAX_ISO_LEN or created_dt is None:
        fail(f"createdAt must be an ISO date/datetime (at most {MAX_ISO_LEN} characters)")
    if not isinstance(updated_at, str) or len(updated_at.strip()) > MAX_ISO_LEN or updated_dt is None:
        fail(f"updatedAt must be an ISO date/datetime (at most {MAX_ISO_LEN} characters)")
    if created_dt is not None and updated_dt is not None and updated_dt < created_dt:
        fail("updatedAt must not be earlier than createdAt")
    created_at = created_at.strip() if isinstance(created_at, str) else default_ts
    updated_at = updated_at.strip() if isinstance(updated_at, str) else default_ts

    evidence = normalize_evidence(raw.get("evidence"), ctx, fail)

    # --- Stages ---
    stages_raw = raw.get("stages")
    stages: list[dict] = []
    if not isinstance(stages_raw, list):
        fail("stages must be a list")
    elif len(stages_raw) > len(STAGE_ORDER):
        fail(f"stages must have at most {len(STAGE_ORDER)} entries")
    else:
        last_idx = -1
        seen_stage_ids: set[str] = set()
        for i, stage_raw in enumerate(stages_raw):
            if not isinstance(stage_raw, dict):
                fail(f"stages[{i}] must be an object")
                continue
            sid = stage_raw.get("id")
            if sid not in STAGE_ORDER:
                # Let normalize_stage report the enum error, skip order bookkeeping.
                normalize_stage(stage_raw, i, None, ctx, fail, slug=slug, spec_id=spec_id,
                                spec_name=spec_name, guide_name=name, guide_created_at=created_at,
                                guide_updated_at=updated_at)
                continue
            idx = STAGE_ORDER.index(sid)
            if sid in seen_stage_ids:
                fail(f"stages repeats stage id {sid!r}")
            if idx <= last_idx:
                fail(f"stages must be in canonical order {list(STAGE_ORDER)} (got {sid!r} after index {last_idx})")
            seen_stage_ids.add(sid)
            last_idx = max(last_idx, idx)
            stage = normalize_stage(stage_raw, i, None, ctx, fail, slug=slug, spec_id=spec_id,
                                    spec_name=spec_name, guide_name=name, guide_created_at=created_at,
                                    guide_updated_at=updated_at)
            if stage is not None:
                stages.append(stage)
        if "early" not in seen_stage_ids:
            fail("stages must include the early stage")
        if "endgame" not in seen_stage_ids:
            fail("stages must include the endgame stage")

    if len(errors) > initial_error_count:
        return None
    if not name or not summary or not overview or not curator or not evidence:
        return None
    if set(commentary.keys()) != set(STAGE_COMMENTARY_FIELDS):
        return None
    if set(tags) != set(tags_raw or []) or len(tags) != len(tags_raw or []):
        return None

    record = {
        "id": f"atlas:{slug}",
        "slug": slug,
        "name": name,
        "specializationId": spec_id,
        "specName": spec_name,
        "tags": tags,
        "difficulty": difficulty,
        "summary": summary,
        "overview": overview,
        "commentary": {key: commentary[key] for key in STAGE_COMMENTARY_FIELDS},
        "stages": stages,
        "evidence": evidence,
        "curator": curator,
        "revision": revision,
        "createdAt": created_at,
        "updatedAt": updated_at,
    }
    blob = json.dumps(record, ensure_ascii=False)
    if "\ufffd" in blob:
        fail("replacement character (mojibake) in record")
        return None
    match = FORBIDDEN_PROVIDER_RE.search(blob)
    if match:
        fail(f"forbidden provider mention {match.group(0)!r}")
        return None
    match = LEGACY_COMMUNITY_RE.search(blob)
    if match:
        fail(f"legacy community-library reference {match.group(0)!r} is not allowed")
        return None
    match = TERMINOLOGY_RE.search(blob)
    if match:
        fail(f"disallowed terminology {match.group(0)!r} (use Atlas builds / Atlas curated / Atlas build guide)")
        return None
    if len(errors) > initial_error_count:
        return None
    return record


def main() -> int:
    ctx = Context()
    records: list[dict] = []
    errors: list[str] = []
    seen_slugs: set[str] = set()
    files = sorted(GUIDES.glob("*.json")) if GUIDES.exists() else []
    for path in files:
        stem = path.stem
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            errors.append(f"{path.name}: could not read JSON ({exc})")
            continue
        file_errors: list[str] = []
        record = normalize_guide(raw, stem, ctx, file_errors)
        if file_errors:
            errors.extend(file_errors)
            continue
        if record is None:
            errors.append(f"{path.name}: invalid Atlas guide")
            continue
        if record["slug"] in seen_slugs:
            errors.append(f"{path.name}: duplicate slug {record['slug']!r}")
            continue
        seen_slugs.add(record["slug"])
        records.append(record)

    if errors:
        for e in errors:
            print("ERROR:", e, file=sys.stderr)
        print(f"atlas guides: rejected {len(errors)} error(s); shard not written", file=sys.stderr)
        return 1

    records.sort(key=lambda r: r["slug"])
    if records:
        latest = max(records, key=lambda r: parse_iso(r["updatedAt"]) or parse_iso(r["createdAt"]))
        generated_at = latest["updatedAt"]
    else:
        generated_at = f"{ctx.meta.get('snapshot', '2026-12-19')}T00:00:00.000Z"

    payload = {
        "meta": {
            "schemaVersion": SCHEMA_VERSION,
            "generatedAt": generated_at,
            "count": len(records),
            "reviewPolicy": REVIEW_POLICY,
            "note": SHARD_NOTE,
        },
        "guides": records,
    }
    save("atlasGuides", payload)

    meta = ctx.meta
    counts = meta.setdefault("counts", {})
    counts["atlasGuides"] = len(records)
    notes = meta.setdefault("snapshotNotes", {})
    notes["atlasGuides"] = ATLAS_GUIDES_META_NOTE
    save("meta", meta)

    print(f"atlas guides written: {len(records)} (guide files scanned: {len(files)})")
    for record in records:
        stage_ids = ",".join(s["id"] for s in record["stages"])
        print(f"  {record['slug'][:44]:44} | {record['specName']:14} | {record['difficulty']:12} | stages: {stage_ids}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
