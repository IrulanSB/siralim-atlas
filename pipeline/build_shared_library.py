"""Build public/data/sharedBuilds.json — the owner-approved Shared builds library.

Reads ONLY:
  data/shared/approved/*.json     one owner-approved record per file (public fields only)
  public/data/*.json              Atlas catalogs, snapshot metadata and rules

Never reads raw or pending submissions, data/community, or any private review data.

Approval input schema (strict allowlist — unknown/private keys are rejected):
  required: slug, name, reviewer, reviewedAt, approvedAt, publishedRevision, build
  at least one of: credit / author
  at least one of: description / summary
  optional: stage, rd, experimental, tags,
            whenToUse, mandatory, gate, weakness, setup, anointNotes, relicNotes, contentWarnings,
            reviewerNote, submissionId, sourceUrl, plannerUrl, provenanceNote, build,
            issueNumber, evidence, reactions, supersedes, revisionHistory

The builder canonicalizes public records deterministically:
  - id = "shared:<slug>", build.id = "shared-<slug>", build.name = "<specName|Any spec> — <name>"
  - party slot ids = "ssl-<slug>-N", relic plan ids = "srl-<slug>-N"
  - dataVersion from meta.json snapshot; createdAt/updatedAt = approvedAt
  - build.notes regenerated from public approval/provenance metadata (author notes are not carried over)
  - extras counts recomputed from the validated build
  - builds sorted by slug

The shard meta.generatedAt is deterministic: it is the latest approvedAt when builds exist, otherwise
a fixed snapshot timestamp ("<snapshot>T00:00:00.000Z"), so re-running the pipeline without new
approvals does not churn the shard. meta.json timestamps are left untouched by this script.
"""
from __future__ import annotations

import ipaddress
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

_PIPELINE_DIR = Path(__file__).resolve().parent
if str(_PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(_PIPELINE_DIR))

from shared_fields import (
    MANUAL_GEM_SLOT_CAP,
    allowed_gem_slots,
    canonical_acquisition_done,
    canonical_item_notes,
    canonical_macros,
    clean_evidence,
    clean_reactions,
    clean_revision_history,
    normalize_personality_id,
    personality_id_set,
    validate_acquisition_done,
    validate_evidence,
    validate_issue_number,
    validate_item_notes,
    validate_macros,
    validate_reactions,
    validate_revision_history,
    validate_supersedes,
)

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
APPROVED = ROOT / "data" / "shared" / "approved"

SCHEMA_VERSION = 1
REVIEW_POLICY = "owner-approved-shared-builds"

# Public-text, length and count limits shared with pipeline/approve_submission.py.
TITLE_MIN, TITLE_MAX = 3, 70
CREDIT_MIN, CREDIT_MAX = 2, 60
SUMMARY_MIN, SUMMARY_MAX = 20, 160
STRATEGY_MIN, STRATEGY_MAX = 80, 4000
OPTIONAL_STRATEGY_MAX = 1200
RD_MIN, RD_MAX = 1, 600
TAGS_MAX = 4
URL_MAX = 500
NOTES_MAX = 2000
SLOT_NOTES_MAX = 500
ID_MAX = 120
BUILD_ID_MAX = 80
BUILD_NAME_MAX = 120
MAX_REVIEWER = 60
MAX_REVIEWER_NOTE = 1000
MAX_PROVENANCE_NOTE = 500
MAX_CONTENT_WARNINGS = 10
CONTENT_WARNING_MAX = 200
MAX_ISO_LEN = 40
COMMENTARY_TOTAL_MAX = 12000
STRATEGY_FIELD_LIMITS = {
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
    "setup": (STRATEGY_MIN, STRATEGY_MAX),
}

SUBMISSION_TAGS = (
    "beginner-friendly",
    "budget",
    "no-relics",
    "endgame",
    "boss-killer",
    "speed-farm",
    "auto-battler",
    "tanky",
    "glass-cannon",
    "combo",
    "low-apm",
    "high-apm",
    "realm-push",
    "experimental",
    "thematic",
)
TAGS_SET = set(SUBMISSION_TAGS)

STAGES = ("story", "post-story", "gotg", "guilds", "unknown")
STAGE_LABELS = {
    "story": "Story · RD 1–64",
    "post-story": "Post-story · RD 65+",
    "gotg": "Gate of the Gods · RD 240+",
    "guilds": "Guilds · RD 415+",
    "unknown": "Stage not stated",
}

SHARD_NOTE = (
    "Owner-approved shared builds only. Every record was submitted through the Atlas submission "
    "packet, reviewed and approved by the owner, and validated against the current snapshot before "
    "publishing. Pending submissions and private details never enter this shard."
)
SHARED_BUILDS_META_NOTE = (
    "Owner-approved shared builds compiled by pipeline/build_shared_library.py from "
    "data/shared/approved/*.json. Only records explicitly reviewed and approved by the owner are "
    "published; each record carries the public submitter credit, reviewer display name, review and "
    "approval dates and public provenance. Pending submissions and "
    "private contact details are never published. Builds are player submissions, not gameplay data."
)
DEFAULT_PROVENANCE_NOTE = "Submitted as an Atlas build packet; reviewed and approved by the owner."

FORBIDDEN_PROVIDER_RE = re.compile(
    r"rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium",
    re.I,
)
LEGACY_COMMUNITY_RE = re.compile(
    r"originCommunityId|communityBuilds|build_community_library|data/community|community:"
)
EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
HTML_TAG_RE = re.compile(r"<\s*/?\s*[a-zA-Z!?][^>]*>")
SCRIPT_TEXT_RE = re.compile(r"\b(?:javascript|vbscript)\s*:", re.I)
CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

INPUT_REQUIRED = {"slug", "name", "reviewer", "reviewedAt", "approvedAt", "publishedRevision", "build"}
INPUT_OPTIONAL = {
    "author", "credit", "description", "summary", "stage", "rd", "experimental", "tags",
    "whenToUse", "mandatory", "gate", "weakness", "setup", "anointNotes", "relicNotes",
    "turnOrder", "macros", "statPriorities", "matchups", "changelog",
    "contentWarnings", "reviewerNote", "submissionId", "sourceUrl", "plannerUrl", "provenanceNote",
    "issueNumber", "evidence", "reactions", "supersedes", "revisionHistory",
}
INPUT_ALLOWED = INPUT_REQUIRED | INPUT_OPTIONAL

BUILD_ALLOWED = {
    "id", "name", "createdAt", "updatedAt", "dataVersion", "isSample", "originSharedId", "notes",
    "specializationId", "party", "perkRanks", "anointments", "ascensionAllSpecs", "relics",
    "cardTargets", "guildTargets", "itemNotes", "macros", "acquisitionDone",
}
SLOT_ALLOWED = {"id", "creatureId", "fusionId", "artifact", "artifactTraitId", "nether", "gems", "notes", "gemSlotBonus", "personality"}
ARTIFACT_ALLOWED = {"typeId", "tier", "extraUpgrade", "statSlots", "trickSlots", "spellSlotId"}
NETHER_ALLOWED = {"enabled", "rarity", "traitIds", "spellIds", "extraGemSlots", "note"}
GEM_ALLOWED = {"spellId", "tier", "propertyIds"}
RELIC_ALLOWED = {"id", "relicId", "bearer", "rank"}
STRATEGY_FIELDS = (
    "whenToUse", "mandatory", "gate", "weakness", "setup", "anointNotes", "relicNotes",
    "turnOrder", "macros", "statPriorities", "matchups", "changelog",
)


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


def _is_blank_ref(value) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _all_blank_refs(values) -> bool:
    if values is None:
        return True
    if not isinstance(values, list):
        return False
    return all(_is_blank_ref(v) for v in values)


def is_pristine_empty_slot(slot) -> bool:
    """True when a slot has no creature and no artifact, gem, nether, notes, trait, or fusion content."""
    if not isinstance(slot, dict):
        return False
    if slot.get("creatureId") is not None:
        return False
    if not _is_blank_ref(slot.get("fusionId")):
        return False
    if not _is_blank_ref(slot.get("artifactTraitId")):
        return False
    if not _is_blank_ref(slot.get("personality")):
        return False
    bonus = slot.get("gemSlotBonus")
    if bonus is not None and bonus != 0:
        return False
    notes = slot.get("notes", "")
    if not isinstance(notes, str) or notes.strip():
        return False
    art = slot.get("artifact")
    if art is not None:
        if not isinstance(art, dict):
            return False
        if not _is_blank_ref(art.get("typeId")):
            return False
        if art.get("tier", 1) != 1:
            return False
        if art.get("extraUpgrade", False) is not False:
            return False
        if not _all_blank_refs(art.get("statSlots")):
            return False
        if not _all_blank_refs(art.get("trickSlots")):
            return False
        if not _is_blank_ref(art.get("spellSlotId")):
            return False
    nether = slot.get("nether")
    if nether is not None:
        if not isinstance(nether, dict):
            return False
        if nether.get("enabled", False) is not False:
            return False
        if nether.get("rarity", 0) != 0:
            return False
        if not _all_blank_refs(nether.get("traitIds")):
            return False
        if not _all_blank_refs(nether.get("spellIds")):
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
            if not _is_blank_ref(gem.get("spellId")):
                return False
            if gem.get("tier", 1) != 1:
                return False
            if not _all_blank_refs(gem.get("propertyIds")):
                return False
    return True


def text_problem(text: str) -> str | None:
    """Mirror approve_submission.py text_problem(): control chars, HTML/script, emails."""
    if CONTROL_RE.search(text):
        return "contains unsupported control characters"
    if HTML_TAG_RE.search(text) or SCRIPT_TEXT_RE.search(text):
        return "contains HTML or script markup; plain text only"
    if EMAIL_RE.search(text):
        return "contains an email address; remove personal contact details"
    return None


def check_public_text(label: str, raw, fail, *, min_len: int = 0, max_len: int,
                      single_line: bool = False, required: bool = True) -> str:
    """Normalize and validate a public text field; mirrors approve_submission.public_text_error."""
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


def prop_slots_for_tier(tier: int) -> int:
    if tier >= 15:
        return 3
    if tier >= 10:
        return 2
    if tier >= 5:
        return 1
    return 0


class Context:
    """Catalog lookups and per-file error collection."""

    def __init__(self, *, meta, specs, perks, relics, cards, reference, rules):  # noqa: PLR0913
        self.meta = meta
        self.rules = rules
        self.specs = specs
        self.perks = perks
        self.specs_by_id = {s["id"]: s for s in specs}
        self.perks_by_id = {p["id"]: p for p in perks}
        self.relics_by_id = {r["id"]: r for r in relics}
        self.cards_by_id = {c["id"]: c for c in cards}
        self.guild_ids = {g["id"] for g in reference.get("guilds", [])}
        self.creatures = load("creatures")
        self.traits = load("traits")
        self.artifact_mods = load("artifactMods")
        self.creature_ids = {c["id"] for c in self.creatures}
        self.trait_ids = {t["id"] for t in self.traits}
        self.spell_ids = {s["id"] for s in load("spells")}
        self.gem_prop_ids = {g["id"] for g in load("gemProps")}
        self.art_mods_by_id = {m["id"]: m for m in self.artifact_mods}
        self.artifact_types = {t["id"] for t in rules.get("artifactTypes", [])}
        self.personality_ids = personality_id_set(rules)
        self.max_tier = rules.get("artifactRules", {}).get("maxTier", 50)
        slot_rules = rules.get("artifactSlots", [])
        self.stat_tiers = [s["tier"] for s in slot_rules if s.get("type") == "stat"]
        self.trick_tiers = [s["tier"] for s in slot_rules if s.get("type") == "trick"]
        self.trait_tier = next((s["tier"] for s in slot_rules if s.get("type") == "trait"), 15)
        self.spell_tier = next((s["tier"] for s in slot_rules if s.get("type") == "spell"), 50)
        self.nether_tier = next((s["tier"] for s in slot_rules if s.get("type") == "nether"), 50)
        self.nether_needs_extra = next(
            (bool(s.get("requiresExtraUpgrade")) for s in slot_rules if s.get("type") == "nether"), True
        )
        gem_rules = rules.get("spellGemRules", {})
        self.default_gem_slots = gem_rules.get("defaultSlots", 3)
        self.max_gem_tier = gem_rules.get("maxTier", 15)
        nether_rules = rules.get("netherStoneRules", {})
        self.max_nether_traits = nether_rules.get("maxTraits", 3)
        self.max_nether_spells = nether_rules.get("maxSpells", 3)
        self.max_nether_extra_gems = nether_rules.get("estimatedMaxSpellSlots", 8)
        anoint_rules = rules.get("anointmentRules", {})
        self.base_anointment_cap = anoint_rules.get("baseCap", 5)
        self.royal_rules = anoint_rules.get("royal", {})
        self.royal_spec_name = "Royal"
        self.highborn_id = next(
            (p["id"] for p in perks if p.get("specName") == "Royal" and p.get("name") == "Highborn"), None
        )
        self.master_of_all_id = next(
            (p["id"] for p in perks if p.get("specName") == "Royal" and p.get("name") == "Master of All"), None
        )

    def anointment_cap(self, spec_id, perk_ranks: dict) -> int:
        cap = self.base_anointment_cap
        spec = self.specs_by_id.get(spec_id) if spec_id else None
        if spec and spec.get("name") == self.royal_spec_name:
            royal = self.royal_rules
            if self.highborn_id and perk_ranks.get(self.highborn_id, 0) > 0:
                cap += royal.get("highbornExtra", 0)
            if self.master_of_all_id and perk_ranks.get(self.master_of_all_id, 0) > 0:
                cap += royal.get("masterOfAllExtra", 0)
        return cap


def normalize_url(url: str, *, planner: bool) -> str | None:
    """Return an error message for an invalid URL, else None (mirrors approve_submission)."""
    if not isinstance(url, str) or not url.strip():
        return "must be a non-empty https URL"
    url = url.strip()
    if len(url) > URL_MAX:
        return f"must be at most {URL_MAX} characters"
    problem = text_problem(url)
    if problem:
        return problem
    parsed = urlparse(url)
    if parsed.scheme != "https":
        return "must use https"
    if parsed.username or parsed.password:
        return "must not contain credentials"
    host = (parsed.hostname or "").lower()
    if not host:
        return "missing host"
    if (
        host == "localhost"
        or host.endswith(".localhost")
        or host.endswith(".local")
        or host.endswith(".internal")
    ):
        return "must be a public host"
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
        if not ip.is_global:
            return "must be a public host"
    except ValueError:
        if "." not in host:
            return "must be a public host"
    if FORBIDDEN_PROVIDER_RE.search(url):
        return "references a forbidden provider"
    if planner:
        if host != "berated-bert.github.io" or not (
            parsed.path == "/siralim-planner" or parsed.path.startswith("/siralim-planner/")
        ):
            return "must be a berated-bert.github.io/siralim-planner/ link"
    return None


def normalize_record(raw, filename_slug: str, ctx: Context, errors: list[str]):
    """Validate one approved input document and return its public record (or None on errors)."""
    initial_error_count = len(errors)

    def fail(msg: str):
        errors.append(f"{filename_slug}: {msg}")

    if not isinstance(raw, dict):
        fail("top-level JSON must be an object")
        return None

    unknown = sorted(set(raw.keys()) - INPUT_ALLOWED)
    missing = sorted(INPUT_REQUIRED - set(raw.keys()))
    if unknown:
        fail(f"unknown/private top-level keys rejected: {', '.join(unknown)}")
    if missing:
        fail(f"missing required keys: {', '.join(missing)}")
    if unknown or missing:
        # Still validate nothing else; fail loudly with the schema shape problem first.
        return None

    slug = raw.get("slug")
    if not isinstance(slug, str) or not SLUG_RE.match(slug):
        fail("slug must be lowercase kebab-case (a-z, 0-9, single hyphens)")
        return None
    if slug != filename_slug:
        fail(f"slug {slug!r} must match filename {filename_slug}.json")
    if len(slug) > 80:
        fail("slug must be at most 80 characters")

    name = check_public_text("name", raw.get("name"), fail, min_len=TITLE_MIN,
                             max_len=TITLE_MAX, single_line=True, required=True)
    if not name:
        return None

    credit_raw = raw.get("credit")
    author_raw = raw.get("author")
    if credit_raw is None and author_raw is None:
        fail("credit (or author) is required as the public submitter credit name")
        return None
    credit_text = ""
    author_text = ""
    if credit_raw is not None:
        credit_text = check_public_text("credit", credit_raw, fail, min_len=CREDIT_MIN,
                                        max_len=CREDIT_MAX, single_line=True, required=True)
        if not credit_text:
            return None
    if author_raw is not None:
        author_text = check_public_text("author", author_raw, fail, min_len=CREDIT_MIN,
                                        max_len=CREDIT_MAX, single_line=True, required=True)
        if not author_text:
            return None
    credit = credit_text or author_text
    author = credit  # public submitter credit name (credit/author are aliases in the approval file)

    desc_raw = raw.get("description")
    summ_raw = raw.get("summary")
    if desc_raw is None and summ_raw is None:
        fail("description (or summary) is required")
        return None
    desc_text = ""
    summ_text = ""
    if desc_raw is not None:
        desc_text = check_public_text("description", desc_raw, fail, min_len=SUMMARY_MIN,
                                      max_len=SUMMARY_MAX, required=True)
        if not desc_text:
            return None
    if summ_raw is not None:
        summ_text = check_public_text("summary", summ_raw, fail, min_len=SUMMARY_MIN,
                                      max_len=SUMMARY_MAX, required=True)
        if not summ_text:
            return None
    if desc_text and summ_text and desc_text != summ_text:
        fail("description and summary disagree; provide only one")
        return None
    description = desc_text or summ_text

    reviewer_raw = raw.get("reviewer")
    if not isinstance(reviewer_raw, str):
        fail("reviewer must be a string")
        return None
    reviewer = reviewer_raw.strip()
    if not reviewer or len(reviewer) > MAX_REVIEWER:
        fail(f"reviewer must be 1..{MAX_REVIEWER} characters")
        return None
    problem = text_problem(reviewer)
    if problem:
        fail(f"reviewer {problem}")
        return None

    reviewed_at = raw.get("reviewedAt")
    approved_at = raw.get("approvedAt")
    if not isinstance(reviewed_at, str) or len(reviewed_at.strip()) > MAX_ISO_LEN or parse_iso(reviewed_at) is None:
        fail("reviewedAt must be an ISO date/datetime (at most 40 characters)")
        return None
    if not isinstance(approved_at, str) or len(approved_at.strip()) > MAX_ISO_LEN or parse_iso(approved_at) is None:
        fail("approvedAt must be an ISO date/datetime (at most 40 characters)")
        return None
    reviewed_dt = parse_iso(reviewed_at)
    approved_dt = parse_iso(approved_at)
    reviewed_at = reviewed_at.strip()
    approved_at = approved_at.strip()
    if approved_dt < reviewed_dt:
        fail("approvedAt must not be earlier than reviewedAt")
        return None

    published_revision = raw.get("publishedRevision")
    if not is_int(published_revision) or published_revision < 1:
        fail("publishedRevision must be an integer >= 1")
        return None

    stage = raw.get("stage", "unknown")
    if not isinstance(stage, str) or stage not in STAGES:
        fail(f"stage must be one of {list(STAGES)}")
        return None

    rd = raw.get("rd")
    if rd is not None and (not is_int(rd) or not (RD_MIN <= rd <= RD_MAX)):
        fail(f"rd must be null or an integer {RD_MIN}..{RD_MAX}")
        return None

    experimental = raw.get("experimental", False)
    if not isinstance(experimental, bool):
        fail("experimental must be a boolean")
        return None

    tags_raw = raw.get("tags", [])
    if not isinstance(tags_raw, list):
        fail("tags must be a list of tag strings")
        return None
    if len(tags_raw) > TAGS_MAX:
        fail(f"tags must have at most {TAGS_MAX} tags (got {len(tags_raw)})")
        return None
    tags: list[str] = []
    for t in tags_raw:
        if not isinstance(t, str) or not t.strip():
            fail("tags must contain non-empty strings")
            return None
        if t in tags:
            fail(f"tags must not repeat a tag {t!r}")
            return None
        if t not in TAGS_SET:
            fail(f"tags contains unknown tag {t!r}")
            return None
        tags.append(t)

    strategy: dict[str, str] = {}
    commentary_total = 0
    for key in STRATEGY_FIELDS:
        if key in raw:
            min_len, max_len = STRATEGY_FIELD_LIMITS[key]
            text = check_public_text(key, raw[key], fail, min_len=min_len, max_len=max_len,
                                     required=True)
            if not text:
                return None
            strategy[key] = text
            commentary_total += len(text)

    content_warnings = None
    if "contentWarnings" in raw:
        cw = raw["contentWarnings"]
        if not isinstance(cw, list):
            fail("contentWarnings must be a list of strings")
            return None
        if not cw:
            fail("contentWarnings must not be empty when present; omit the key when unused")
            return None
        if len(cw) > MAX_CONTENT_WARNINGS:
            fail(f"contentWarnings must have at most {MAX_CONTENT_WARNINGS} entries (got {len(cw)})")
            return None
        cleaned: list[str] = []
        for i, item in enumerate(cw):
            text = check_public_text(f"contentWarnings[{i + 1}]", item, fail, min_len=1,
                                     max_len=CONTENT_WARNING_MAX, required=True)
            if not text:
                return None
            cleaned.append(text)
            commentary_total += len(text)
        if cleaned:
            content_warnings = cleaned
    if commentary_total > COMMENTARY_TOTAL_MAX:
        fail(
            f"commentary is too long (currently {commentary_total} characters; combined limit "
            f"{COMMENTARY_TOTAL_MAX} across setup and optional guide fields)"
        )
        return None

    reviewer_note = None
    if "reviewerNote" in raw:
        rn = raw["reviewerNote"]
        if not isinstance(rn, str):
            fail("reviewerNote must be a string")
            return None
        rn_text = normalize_public_text(rn)
        if rn_text:
            if len(rn_text) > MAX_REVIEWER_NOTE:
                fail(f"reviewerNote must be at most {MAX_REVIEWER_NOTE} characters (currently {len(rn_text)})")
                return None
            problem = text_problem(rn_text)
            if problem:
                fail(f"reviewerNote {problem}")
                return None
            reviewer_note = rn_text

    submission_id = raw.get("submissionId")
    if submission_id is not None:
        if not isinstance(submission_id, str) or not submission_id.strip():
            fail("submissionId must be a non-empty string or null")
            return None
        submission_id = submission_id.strip()
        if len(submission_id) > ID_MAX:
            fail(f"submissionId must be at most {ID_MAX} characters")
            return None
        if "\n" in submission_id:
            fail("submissionId must be a single line")
            return None
        problem = text_problem(submission_id)
        if problem:
            fail(f"submissionId {problem}")
            return None

    source_url = raw.get("sourceUrl")
    if source_url is not None:
        if not isinstance(source_url, str) or not source_url.strip():
            fail("sourceUrl must be a non-empty https URL or null")
            return None
        source_url = source_url.strip()
        url_error = normalize_url(source_url, planner=False)
        if url_error:
            fail(f"sourceUrl {url_error}")
            return None

    planner_url = raw.get("plannerUrl")
    if planner_url is not None:
        if not isinstance(planner_url, str) or not planner_url.strip():
            fail("plannerUrl must be a non-empty https URL or null")
            return None
        planner_url = planner_url.strip()
        url_error = normalize_url(planner_url, planner=True)
        if url_error:
            fail(f"plannerUrl {url_error}")
            return None

    provenance_note = raw.get("provenanceNote")
    if provenance_note is not None:
        provenance_note = check_public_text("provenanceNote", provenance_note, fail, min_len=1,
                                            max_len=MAX_PROVENANCE_NOTE, required=True)
        if not provenance_note:
            return None
    else:
        provenance_note = DEFAULT_PROVENANCE_NOTE

    build_res = normalize_build(raw.get("build"), slug, reviewer, credit, approved_at,
                                provenance_note, source_url, planner_url, ctx, fail)
    if build_res is None:
        return None
    spec_id, spec_name, build_out, extras = build_res

    # --- Optional v2 fields: issueNumber, evidence, reactions, supersedes, revisionHistory ---
    issue_number = None
    if "issueNumber" in raw:
        issue_errors = validate_issue_number(raw.get("issueNumber"))
        if issue_errors:
            for e in issue_errors:
                fail(f"issueNumber {e}")
            return None
        if raw.get("issueNumber") is not None:
            issue_number = int(raw["issueNumber"])

    evidence = None
    if "evidence" in raw:
        ev_errors = validate_evidence(raw.get("evidence"))
        if ev_errors:
            for e in ev_errors:
                fail(f"evidence {e}")
            return None
        evidence = clean_evidence(raw["evidence"])

    reactions = None
    if "reactions" in raw:
        rx_errors = validate_reactions(raw.get("reactions"))
        if rx_errors:
            for e in rx_errors:
                fail(f"reactions {e}")
            return None
        reactions = clean_reactions(raw["reactions"])

    supersedes = None
    if "supersedes" in raw and raw.get("supersedes") is not None:
        sup_errors = validate_supersedes(raw.get("supersedes"))
        if sup_errors:
            for e in sup_errors:
                fail(f"supersedes {e}")
            return None
        supersedes = raw["supersedes"].strip()
        if supersedes == slug:
            fail("supersedes must not reference the record's own slug")
            return None
        if submission_id is not None and supersedes == submission_id:
            fail("supersedes must not reference the record's own submissionId")
            return None

    revision_history = None
    if "revisionHistory" in raw and raw.get("revisionHistory") is not None:
        hist_errors = validate_revision_history(raw.get("revisionHistory"), published_revision=published_revision)
        if hist_errors:
            for e in hist_errors:
                fail(f"revisionHistory {e}")
            return None
        if raw["revisionHistory"]:
            revision_history = clean_revision_history(raw["revisionHistory"])

    build_name = f"{spec_name or 'Any spec'} — {name}"
    build_out["name"] = build_name

    record = {
        "id": f"shared:{slug}",
        "slug": slug,
        "submissionId": submission_id,
        "name": name,
        "buildName": build_name,
        "specId": spec_id,
        "specName": spec_name,
        "anySpec": spec_id is None,
        "stage": stage,
        "stageLabel": STAGE_LABELS[stage],
        "rd": rd,
        "experimental": experimental,
        "tags": tags,
        "author": author,
        "credit": credit,
        "description": description,
    }
    record.update(strategy)
    if content_warnings:
        record["contentWarnings"] = content_warnings
    record["reviewer"] = reviewer
    if reviewer_note:
        record["reviewerNote"] = reviewer_note
    record.update({
        "reviewedAt": reviewed_at,
        "approvedAt": approved_at,
        "publishedRevision": published_revision,
        "sourceUrl": source_url,
        "plannerUrl": planner_url,
        "provenanceNote": provenance_note,
    })
    if issue_number is not None:
        record["issueNumber"] = issue_number
    if evidence is not None:
        record["evidence"] = evidence
    if reactions is not None:
        record["reactions"] = reactions
    if supersedes is not None:
        record["supersedes"] = supersedes
    if revision_history is not None:
        record["revisionHistory"] = revision_history
    record.update({
        "build": build_out,
        "extras": extras,
    })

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
    if len(errors) > initial_error_count:
        return None
    return record


def normalize_build(raw, slug, reviewer, credit, approved_at, provenance_note,
                    source_url, planner_url, ctx: Context, fail):
    """Validate/normalize the canonical Build. Returns (specId, specName, build, extras) or None."""
    if not isinstance(raw, dict):
        fail("build must be a canonical Build object")
        return None
    unknown = sorted(set(raw.keys()) - BUILD_ALLOWED)
    if unknown:
        fail(f"unknown/private build keys rejected: {', '.join(unknown)}")
        return None
    if "party" not in raw:
        fail("build.party is required")
        return None
    if "specializationId" not in raw:
        fail("build.specializationId is required (null for any specialization)")
        return None

    if "id" in raw:
        raw_id = raw.get("id")
        if (
            not isinstance(raw_id, str)
            or not raw_id.strip()
            or len(raw_id.strip()) > BUILD_ID_MAX
            or text_problem(raw_id.strip())
        ):
            fail(f"build.id must be a safe non-empty string of at most {BUILD_ID_MAX} characters")
            return None
    if "name" in raw:
        raw_name = raw.get("name")
        if (
            not isinstance(raw_name, str)
            or not raw_name.strip()
            or len(raw_name.strip()) > BUILD_NAME_MAX
            or text_problem(raw_name.strip())
        ):
            fail(f"build.name must be a safe non-empty string of at most {BUILD_NAME_MAX} characters")
            return None
    for key in ("createdAt", "updatedAt", "dataVersion"):
        if key in raw and (not isinstance(raw.get(key), str) or len(raw.get(key)) > MAX_ISO_LEN):
            fail(f"build.{key} must be a string of at most {MAX_ISO_LEN} characters")
            return None

    raw_notes = raw.get("notes", "")
    if not isinstance(raw_notes, str):
        fail("build.notes must be a string")
        return None
    if len(raw_notes) > NOTES_MAX:
        fail(f"build.notes must be at most {NOTES_MAX} characters (currently {len(raw_notes)})")
        return None
    problem = text_problem(raw_notes)
    if problem:
        fail(f"build.notes {problem}")
        return None
    raw_item_notes = raw.get("itemNotes")
    if raw_item_notes is not None:
        for msg in validate_item_notes(raw_item_notes):
            fail(f"build.itemNotes {msg}")
            return None
    raw_macros = raw.get("macros")
    if raw_macros is not None:
        for msg in validate_macros(raw_macros):
            fail(f"build.macros {msg}")
            return None
    raw_acquisition_done = raw.get("acquisitionDone")
    if raw_acquisition_done is not None:
        for msg in validate_acquisition_done(raw_acquisition_done):
            fail(f"build.acquisitionDone {msg}")
            return None

    spec_id = raw.get("specializationId")
    spec_name = None
    if spec_id is not None:
        if not isinstance(spec_id, str) or spec_id not in ctx.specs_by_id:
            fail(f"build.specializationId {spec_id!r} does not resolve in specs.json")
            return None
        spec_name = ctx.specs_by_id[spec_id]["name"]

    # --- Party ---
    party_raw = raw.get("party")
    if not isinstance(party_raw, list):
        fail("build.party must be a list of six slots")
        return None
    if len(party_raw) != 6:
        fail(f"build.party must have exactly 6 slots (got {len(party_raw)})")
        return None
    party: list[dict] = []
    capacity_build = {
        "specializationId": raw.get("specializationId"),
        "party": party_raw,
        "perkRanks": raw.get("perkRanks") if isinstance(raw.get("perkRanks"), dict) else {},
        "anointments": raw.get("anointments") if isinstance(raw.get("anointments"), list) else [],
    }
    for i, slot_raw in enumerate(party_raw):
        slot_label = f"build.party[{i + 1}]"
        slot = normalize_slot(slot_raw, slug, i, slot_label, ctx, fail, capacity_build=capacity_build)
        if slot is None:
            return None
        party.append(slot)
    creature_count = sum(1 for p in party if p["creatureId"])
    if creature_count < 1:
        fail(f"build.party must include at least 1 resolving creature (got {creature_count}); partial parties of 1–6 are allowed")
        return None

    # --- Perk ranks ---
    perk_ranks_raw = raw.get("perkRanks", {})
    if not isinstance(perk_ranks_raw, dict):
        fail("build.perkRanks must be an object")
        return None
    perk_ranks: dict[str, int] = {}
    for pid, rank in perk_ranks_raw.items():
        if not isinstance(pid, str) or pid not in ctx.perks_by_id:
            fail(f"build.perkRanks references unknown perk {pid!r}")
            return None
        if not is_int(rank) or rank < 0 or rank > ctx.perks_by_id[pid]["ranks"]:
            fail(f"build.perkRanks[{pid}] must be an integer 0..{ctx.perks_by_id[pid]['ranks']}")
            return None
        perk_ranks[pid] = rank

    # --- Anointments ---
    anointments_raw = raw.get("anointments", [])
    if not isinstance(anointments_raw, list) or any(not isinstance(x, str) for x in anointments_raw):
        fail("build.anointments must be a list of perk ids")
        return None
    anointments: list[str] = []
    for pid in anointments_raw:
        if pid not in ctx.perks_by_id:
            fail(f"build.anointments references unknown perk {pid!r}")
            return None
        if pid in anointments:
            fail(f"build.anointments lists {pid} more than once")
            return None
        if not ctx.perks_by_id[pid].get("anointmentEligible"):
            fail(f"build.anointments: {pid} is not Anointment-eligible")
            return None
        anointments.append(pid)
    ascension_all = raw.get("ascensionAllSpecs", False)
    if not isinstance(ascension_all, bool):
        fail("build.ascensionAllSpecs must be a boolean")
        return None
    cap = ctx.anointment_cap(spec_id, perk_ranks)
    if ascension_all and spec_id and ctx.specs_by_id[spec_id].get("name") == ctx.royal_spec_name:
        if ctx.highborn_id and perk_ranks.get(ctx.highborn_id, 0) > 0:
            # anointment_cap() already added highbornExtra; swap to the ascended bonus.
            cap += ctx.royal_rules.get("highbornAscensionExtra", 0) - ctx.royal_rules.get("highbornExtra", 0)
    if len(anointments) > cap:
        fail(f"build.anointments has {len(anointments)} entries, over the cap of {cap}")
        return None

    # --- Relics ---
    relics_raw = raw.get("relics", [])
    if not isinstance(relics_raw, list):
        fail("build.relics must be a list")
        return None
    relics: list[dict] = []
    seen_relics: set[str] = set()
    seen_bearers: set[int] = set()
    for i, relic_raw in enumerate(relics_raw):
        rel_label = f"build.relics[{i + 1}]"
        if not isinstance(relic_raw, dict):
            fail(f"{rel_label} must be an object")
            return None
        extra = sorted(set(relic_raw.keys()) - RELIC_ALLOWED)
        if extra:
            fail(f"{rel_label} unknown keys rejected: {', '.join(extra)}")
            return None
        rid = relic_raw.get("relicId")
        if rid is not None:
            if not isinstance(rid, str) or rid not in ctx.relics_by_id:
                fail(f"{rel_label}.relicId {rid!r} does not resolve in relics.json")
                return None
            if rid in seen_relics:
                fail(f"{rel_label}: Relic {rid} is attuned more than once")
                return None
            seen_relics.add(rid)
        bearer = relic_raw.get("bearer")
        if bearer is not None:
            if not is_int(bearer) or not (0 <= bearer <= 5):
                fail(f"{rel_label}.bearer must be null or a slot index 0..5")
                return None
            if bearer in seen_bearers:
                fail(f"{rel_label}: slot {bearer + 1} has more than one Relic")
                return None
            seen_bearers.add(bearer)
            if party[bearer].get("creatureId") is None:
                fail(f"{rel_label}: Relic bearer slot {bearer + 1} has no creature; relic bearers must target a filled slot")
                return None
        rank = relic_raw.get("rank", 1)
        if not is_int(rank) or not (1 <= rank <= 100):
            fail(f"{rel_label}.rank must be an integer 1..100")
            return None
        relics.append({
            "id": f"srl-{slug}-{i + 1}",
            "relicId": rid,
            "bearer": bearer,
            "rank": rank,
        })

    # --- Card / guild targets ---
    card_targets_raw = raw.get("cardTargets", {})
    if not isinstance(card_targets_raw, dict):
        fail("build.cardTargets must be an object")
        return None
    card_targets: dict[str, int] = {}
    for cid, tier in card_targets_raw.items():
        if not isinstance(cid, str) or cid not in ctx.cards_by_id:
            fail(f"build.cardTargets references unknown card set {cid!r}")
            return None
        max_tier = len(ctx.cards_by_id[cid].get("tiers", [])) or 3
        if not is_int(tier) or not (0 <= tier <= max_tier):
            fail(f"build.cardTargets[{cid}] must be an integer 0..{max_tier}")
            return None
        card_targets[cid] = tier

    guild_targets_raw = raw.get("guildTargets", {})
    if not isinstance(guild_targets_raw, dict):
        fail("build.guildTargets must be an object")
        return None
    guild_targets: dict[str, int] = {}
    for gid, rank in guild_targets_raw.items():
        if not isinstance(gid, str) or gid not in ctx.guild_ids:
            fail(f"build.guildTargets references unknown guild {gid!r}")
            return None
        if not is_int(rank) or not (0 <= rank <= 50):
            fail(f"build.guildTargets[{gid}] must be an integer 0..50")
            return None
        guild_targets[gid] = rank

    # --- Extras ---
    extras = compute_extras(party, perk_ranks, card_targets, anointments, relics)

    # --- Generated public notes (author-submitted build.notes are intentionally dropped) ---
    note_parts = [
        f"Approved shared build by {credit}.",
        f"Reviewed & approved by {reviewer} on {approved_at}.",
        provenance_note,
    ]
    if source_url:
        note_parts.append(f"Source: {source_url}")
    if planner_url:
        note_parts.append(f"Planner: {planner_url}")
    notes = " ".join(note_parts)
    if len(notes) > NOTES_MAX:
        fail(f"generated build.notes must be at most {NOTES_MAX} characters (currently {len(notes)})")
        return None
    problem = text_problem(notes)
    if problem:
        fail(f"generated build.notes {problem}")
        return None

    item_notes = canonical_item_notes(raw.get("itemNotes"), {"party": party})
    macros = canonical_macros(raw.get("macros"))
    acquisition_done = canonical_acquisition_done(raw.get("acquisitionDone"))
    build = {
        "id": f"shared-{slug}",
        "name": "",  # filled by caller with buildName
        "createdAt": approved_at,
        "updatedAt": approved_at,
        "dataVersion": ctx.meta.get("snapshot", "2026-12-19"),
        "notes": notes,
        "specializationId": spec_id,
        "party": party,
        "perkRanks": dict(sorted(perk_ranks.items())),
        "anointments": anointments,
        "ascensionAllSpecs": ascension_all,
        "relics": relics,
        "cardTargets": dict(sorted(card_targets.items())),
        "guildTargets": dict(sorted(guild_targets.items())),
        **({"itemNotes": item_notes} if item_notes else {}),
        **({"macros": macros} if macros else {}),
        **({"acquisitionDone": acquisition_done} if acquisition_done else {}),
    }
    return spec_id, spec_name, build, extras


def normalize_slot(raw, slug: str, index: int, label: str, ctx: Context, fail, capacity_build=None):
    if not isinstance(raw, dict):
        fail(f"{label} must be an object")
        return None
    extra = sorted(set(raw.keys()) - SLOT_ALLOWED)
    if extra:
        fail(f"{label} unknown keys rejected: {', '.join(extra)}")
        return None
    gem_slot_bonus_raw = raw.get("gemSlotBonus", 0)
    if gem_slot_bonus_raw is None:
        gem_slot_bonus_raw = 0
    if not is_int(gem_slot_bonus_raw) or not (0 <= gem_slot_bonus_raw <= MANUAL_GEM_SLOT_CAP):
        fail(f"{label}.gemSlotBonus must be an integer 0..{MANUAL_GEM_SLOT_CAP}")
        return None
    gem_slot_bonus = gem_slot_bonus_raw
    personality_raw = raw.get("personality")
    personality = None
    if personality_raw is not None:
        personality = normalize_personality_id(personality_raw, ctx.personality_ids)
        if personality is None:
            fail(f"{label}.personality must be null or resolve in rules.personalities")
            return None
    creature_id = raw.get("creatureId")
    if creature_id is None:
        if not is_pristine_empty_slot(raw):
            fail(
                f"{label}: empty party slot (creatureId null) must be pristine; "
                "remove artifact, gems, nether, notes, fusion, or artifactTrait content"
            )
            return None
        stat_len = len(ctx.stat_tiers) or 3
        trick_len = len(ctx.trick_tiers) or 2
        return {
            "id": f"ssl-{slug}-{index + 1}",
            "creatureId": None,
            "fusionId": None,
            "artifact": {
                "typeId": None,
                "tier": 1,
                "extraUpgrade": False,
                "statSlots": [None] * stat_len,
                "trickSlots": [None] * trick_len,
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
        fail(f"{label}.creatureId must be null (for a pristine empty slot) or resolve to a known creature")
        return None
    fusion_id = raw.get("fusionId")
    if fusion_id is not None and (not isinstance(fusion_id, str) or fusion_id not in ctx.creature_ids):
        fail(f"{label}.fusionId must be null or resolve to a known creature")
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
    extra_upgrade = art_raw.get("extraUpgrade", False)
    if not isinstance(extra_upgrade, bool):
        fail(f"{label}.artifact.extraUpgrade must be a boolean")
        return None
    if extra_upgrade and tier < ctx.max_tier:
        fail(f"{label}.artifact.extraUpgrade requires tier {ctx.max_tier}")
        return None
    stat_slots = normalize_slot_list(art_raw.get("statSlots", [None, None, None]), f"{label}.artifact.statSlots",
                                     len(ctx.stat_tiers) or 3, ctx, "stat", ctx.art_mods_by_id, fail)
    if stat_slots is None:
        return None
    for i, mod_id in enumerate(stat_slots):
        if mod_id and i < len(ctx.stat_tiers) and tier < ctx.stat_tiers[i]:
            fail(f"{label}.artifact.statSlots[{i + 1}] unlocks at artifact tier {ctx.stat_tiers[i]}")
            return None
    trick_slots = normalize_slot_list(art_raw.get("trickSlots", [None, None]), f"{label}.artifact.trickSlots",
                                      len(ctx.trick_tiers) or 2, ctx, "trick", ctx.art_mods_by_id, fail)
    if trick_slots is None:
        return None
    for i, mod_id in enumerate(trick_slots):
        if mod_id and i < len(ctx.trick_tiers) and tier < ctx.trick_tiers[i]:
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
    nether_traits = normalize_ref_list(nether_raw.get("traitIds", [None, None, None]),
                                       f"{label}.nether.traitIds", ctx.max_nether_traits,
                                       ctx.trait_ids, "trait", fail)
    if nether_traits is None:
        return None
    nether_spells = normalize_ref_list(nether_raw.get("spellIds", [None, None, None]),
                                       f"{label}.nether.spellIds", ctx.max_nether_spells,
                                       ctx.spell_ids, "spell", fail)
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
        fail(f"{label}.nether.note must be at most {SLOT_NOTES_MAX} characters (currently {len(nether_note)})")
        return None
    problem = text_problem(nether_note)
    if problem:
        fail(f"{label}.nether.note {problem}")
        return None
    nether = {
        "enabled": enabled,
        "rarity": rarity,
        "traitIds": nether_traits,
        "spellIds": nether_spells,
        "extraGemSlots": extra_gem_slots,
        "note": nether_note,
    }
    nether_has_content = (
        any(nether_traits) or any(nether_spells) or extra_gem_slots > 0
    )
    if enabled or nether_has_content:
        if not (tier == ctx.nether_tier and (extra_upgrade or not ctx.nether_needs_extra)):
            fail(
                f"{label}: a Nether Stone needs the Nether Slot (artifact tier {ctx.nether_tier}"
                + (" plus the extra upgrade" if ctx.nether_needs_extra else "")
                + ")"
            )
            return None
        if enabled:
            if len([t for t in nether_traits if t]) > ctx.max_nether_traits:
                fail(f"{label}.nether.traitIds exceeds cap {ctx.max_nether_traits}")
                return None
            if len([s for s in nether_spells if s]) > ctx.max_nether_spells:
                fail(f"{label}.nether.spellIds exceeds cap {ctx.max_nether_spells}")
                return None

    # --- Spell gems ---
    if capacity_build is not None:
        allowed_gems = allowed_gem_slots(
            capacity_build, raw, index,
            rules=ctx.rules, artifact_mods=ctx.artifact_mods,
            specs=ctx.specs, perks=ctx.perks, traits=ctx.traits, creatures=ctx.creatures,
        )
    else:
        allowed_gems = ctx.default_gem_slots + gem_slot_bonus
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
        gem = normalize_gem(gem_raw, f"{label}.gems[{gi + 1}]", ctx, fail)
        if gem is None:
            return None
        gems.append(gem)
    while len(gems) < ctx.default_gem_slots:
        gems.append({"spellId": None, "tier": 1, "propertyIds": [None, None, None]})

    slot_notes_raw = raw.get("notes", "")
    if not isinstance(slot_notes_raw, str):
        fail(f"{label}.notes must be a string")
        return None
    slot_notes = normalize_public_text(slot_notes_raw)
    if len(slot_notes) > SLOT_NOTES_MAX:
        fail(f"{label}.notes must be at most {SLOT_NOTES_MAX} characters (currently {len(slot_notes)})")
        return None
    problem = text_problem(slot_notes)
    if problem:
        fail(f"{label}.notes {problem}")
        return None

    return {
        "id": f"ssl-{slug}-{index + 1}",
        "creatureId": creature_id,
        "fusionId": fusion_id,
        "artifact": artifact,
        "artifactTraitId": artifact_trait_id,
        **({"gemSlotBonus": gem_slot_bonus} if gem_slot_bonus > 0 else {}),
        **({"personality": personality} if personality is not None else {}),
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


def normalize_gem(raw, label: str, ctx: Context, fail):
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
    for i, prop_id in enumerate(props):
        if prop_id is None:
            continue
        if not isinstance(prop_id, str) or prop_id not in ctx.gem_prop_ids:
            fail(f"{label}.propertyIds[{i + 1}] {prop_id!r} does not resolve in gemProps.json")
            return None
        if prop_id in seen_props:
            fail(f"{label}.propertyIds lists {prop_id} more than once")
            return None
        seen_props.add(prop_id)
        filled += 1
    allowed_props = prop_slots_for_tier(tier)
    if filled > allowed_props:
        fail(f"{label}: tier {tier} allows {allowed_props} property slot(s), got {filled}")
        return None
    return {"spellId": spell_id, "tier": tier, "propertyIds": props}


def compute_extras(party: list[dict], perk_ranks: dict, card_targets: dict,
                   anointments: list[str], relics: list[dict]) -> dict:
    fusion_count = sum(1 for p in party if p["fusionId"])
    nether_trait_count = sum(1 for p in party for t in p["nether"]["traitIds"] if t)
    artifact_trait_count = sum(1 for p in party if p["artifactTraitId"])
    creature_count = sum(1 for p in party if p["creatureId"])
    relic_count = sum(1 for r in relics if r.get("relicId"))
    missing: list[str] = []
    has_artifact = any(
        p["artifact"].get("typeId")
        or p["artifact"].get("tier", 1) > 1
        or p["artifact"].get("extraUpgrade")
        or p["artifact"].get("spellSlotId")
        or any(p["artifact"].get("statSlots") or [])
        or any(p["artifact"].get("trickSlots") or [])
        or p.get("artifactTraitId")
        for p in party
    )
    has_gems = any(g.get("spellId") for p in party for g in p["gems"])
    if not has_artifact:
        missing.append("Artifacts")
    if not has_gems:
        missing.append("Spell Gems")
    if not perk_ranks:
        missing.append("Specialization perks")
    if not any(card_targets.values()):
        missing.append("Cards")
    return {
        "fusionCount": fusion_count,
        "anointmentCount": len(anointments),
        "relicCount": relic_count,
        "netherTraitCount": nether_trait_count,
        "artifactTraitCount": artifact_trait_count,
        "creatureCount": creature_count,
        "missing": missing,
    }


def build_library(data_dir=None, approved_dir=None) -> int:
    """Build the shared shard for ``data_dir``/``approved_dir`` (defaults: repo paths).

    Returns a process exit code (0 ok, 1 errors). Restores the module-level paths
    afterwards so repeated in-process calls stay deterministic.
    """
    global DATA, APPROVED
    old_data, old_approved = DATA, APPROVED
    if data_dir is not None:
        DATA = Path(data_dir)
    if approved_dir is not None:
        APPROVED = Path(approved_dir)
    try:
        return _build_library()
    finally:
        DATA, APPROVED = old_data, old_approved


def _build_library() -> int:
    meta = load("meta")
    specs = load("specs")
    perks = load("perks")
    relics = load("relics")
    cards = load("cards")
    reference = load("reference")
    rules = load("rules")
    ctx = Context(meta=meta, specs=specs, perks=perks, relics=relics, cards=cards,
                  reference=reference, rules=rules)

    records: list[dict] = []
    errors: list[str] = []
    seen_slugs: set[str] = set()
    seen_ids: set[str] = set()
    files = sorted(APPROVED.glob("*.json"))
    for path in files:
        stem = path.stem
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            errors.append(f"{path.name}: could not read JSON ({exc})")
            continue
        file_errors: list[str] = []
        record = normalize_record(raw, stem, ctx, file_errors)
        if file_errors:
            errors.extend(file_errors)
            continue
        if record is None:
            errors.append(f"{path.name}: invalid approved record")
            continue
        if record["slug"] in seen_slugs:
            errors.append(f"{path.name}: duplicate slug {record['slug']!r}")
            continue
        if record["id"] in seen_ids:
            errors.append(f"{path.name}: duplicate id {record['id']!r}")
            continue
        seen_slugs.add(record["slug"])
        seen_ids.add(record["id"])
        records.append(record)

    if errors:
        for e in errors:
            print("ERROR:", e, file=sys.stderr)
        print(f"shared builds: rejected {len(errors)} error(s); shard not written", file=sys.stderr)
        return 1

    records.sort(key=lambda r: r["slug"])
    if records:
        latest = max(records, key=lambda r: parse_iso(r["approvedAt"]))
        generated_at = latest["approvedAt"]
    else:
        generated_at = f"{meta.get('snapshot', '2026-12-19')}T00:00:00.000Z"

    payload = {
        "meta": {
            "schemaVersion": SCHEMA_VERSION,
            "generatedAt": generated_at,
            "count": len(records),
            "reviewPolicy": REVIEW_POLICY,
            "note": SHARD_NOTE,
        },
        "builds": records,
    }
    save("sharedBuilds", payload)

    # Update meta.json ledger while preserving its existing generatedAt/wiki timestamps.
    meta.pop("communityBuilds", None)
    counts = meta.setdefault("counts", {})
    counts.pop("communityBuilds", None)
    counts["sharedBuilds"] = len(records)
    notes = meta.setdefault("snapshotNotes", {})
    notes.pop("communityBuilds", None)
    notes["sharedBuilds"] = SHARED_BUILDS_META_NOTE
    save("meta", meta)

    print(f"shared builds written: {len(records)} (approved files scanned: {len(files)})")
    for record in records:
        e = record["extras"]
        print(
            f"  {record['slug'][:44]:44} | {record['specName'] or 'Any':12} | {record['stage']:10} | "
            f"creatures {e['creatureCount']} fusions {e['fusionCount']} anoints {e['anointmentCount']} "
            f"relics {e['relicCount']}"
        )
    return 0


def main() -> int:
    return build_library()


if __name__ == "__main__":
    raise SystemExit(main())
