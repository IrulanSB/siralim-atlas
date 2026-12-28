#!/usr/bin/env python3
"""Owner approval CLI for Siralim Atlas Shared builds submissions.

Reviews a Siralim Atlas submission packet (from a local packet file, a GitHub issue via
`gh issue view`, or a saved issue-body file), validates it strictly against the public
data snapshot, and writes the owner-approved input record to
`data/shared/approved/<slug>.json`.

The approved input file is consumed only by `pipeline/build_shared_library.py`; this
script never commits, pushes, or rebuilds the public shard. After running it, review the
diff, run `npm run data` and `npm test`, then commit and open a PR.

Examples:
  python pipeline/approve_submission.py --packet path/to/packet.json --dry-run
  python pipeline/approve_submission.py --issue 42 --reviewer IrulanSB --note "Tested at RD 90"
  python pipeline/approve_submission.py --body-file issue-body.md --slug my-build
  python pipeline/approve_submission.py --packet packet.json --slug my-build --force

Packet expectations (format v2; legacy v1 packets remain accepted):
  {
    "format": "siralim-atlas-submission",
    "formatVersion": 2,
    "submissionId": "sub_...",
    "submittedAt": "ISO-8601",
    "content": {
      "title", "credit", "stage", "rd", "tags", "summary", "strategy",
      "turnOrder"?, "macros"?, "statPriorities"?, "matchups"?, "weakness"?,
      "whenToUse"?, "gate"?, "mandatory"?, "anointNotes"?, "relicNotes"?,
      "changelog"?, "contentWarnings"?, "experimental"?, "plannerUrl"?,
      "sourceUrl"?, "build"
    },
    "clientChecks": { "preflight": {"errors", "warnings", "info"?, "creatures"}, "dataVersion" }
  }

Owner-approved input records may additionally carry the optional fields
`issueNumber`, `evidence` (Simulated summary), `reactions` (GitHub issue
reaction snapshot), `supersedes` and `revisionHistory`; packet files never
carry these and older records without them remain valid.

Format v2 allows partial parties (1–6 resolving creatures in a fixed six-slot array; empty slots
must be pristine and relic bearers must target filled slots). Format v1 legacy packets still
require exactly six resolving creatures and the legacy content key allowlist.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import ipaddress
import json
import re
import subprocess
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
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
    gem_class_permission,
    clean_evidence,
    clean_reactions,
    clean_revision_history,
    issue_number_from_url,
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
DATA_DIR = ROOT / "public" / "data"
APPROVED_DIR = ROOT / "data" / "shared" / "approved"

DEFAULT_REPO = "IrulanSB/siralim-atlas"
DEFAULT_REVIEWER = "IrulanSB"

FORMAT = "siralim-atlas-submission"
FORMAT_VERSION = 2
LEGACY_FORMAT_VERSION = 1
ACCEPTED_FORMAT_VERSIONS = {LEGACY_FORMAT_VERSION, FORMAT_VERSION}

# Mirrors src/lib/submissions.ts and pipeline/build_shared_library.py
STAGES = {
    "story": "Story · RD 1–64",
    "post-story": "Post-story · RD 65+",
    "gotg": "Gate of the Gods · RD 240+",
    "guilds": "Guilds · RD 415+",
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

TITLE_MIN, TITLE_MAX = 3, 70
CREDIT_MIN, CREDIT_MAX = 2, 60
SUMMARY_MIN, SUMMARY_MAX = 20, 160
STRATEGY_MIN, STRATEGY_MAX = 80, 4000
RD_MIN, RD_MAX = 1, 600
TAGS_MAX = 4
URL_MAX = 500
PACKET_MAX_BYTES = 131072
BUILD_ID_MAX = 80
BUILD_NAME_MAX = 120
NOTES_MAX = 2000
SLOT_NOTES_MAX = 500
ID_MAX = 120
MAX_REVIEWER_NOTE = 1000
MAX_BODY_BYTES = 1_000_000

COMMENTARY_TOTAL_MAX = 12000
CONTENT_WARNINGS_MAX = 10
CONTENT_WARNING_MAX_LEN = 200
OPTIONAL_COMMENTARY_LIMITS = {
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
OPTIONAL_COMMENTARY_FIELDS = tuple(OPTIONAL_COMMENTARY_LIMITS) + ("contentWarnings",)

SUBMISSION_ID_RE = re.compile(r"^sub_[a-z0-9]{6,40}$")
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
HTML_TAG_RE = re.compile(r"<\s*/?\s*[a-zA-Z!?][^>]*>")
SCRIPT_TEXT_RE = re.compile(r"\b(?:javascript|vbscript)\s*:", re.I)
CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")

PACKET_KEYS = {"format", "formatVersion", "submissionId", "submittedAt", "content", "clientChecks"}
CONTENT_REQUIRED = {
    "title", "credit", "stage", "rd", "tags", "summary", "strategy", "build",
}
CONTENT_OPTIONAL_V1 = {"experimental", "plannerUrl", "sourceUrl"}
CONTENT_OPTIONAL = CONTENT_OPTIONAL_V1 | set(OPTIONAL_COMMENTARY_FIELDS)
CLIENT_CHECKS_KEYS = {"preflight", "dataVersion"}
PREFLIGHT_REQUIRED = {"errors", "warnings", "creatures"}
PREFLIGHT_OPTIONAL = {"info"}

BUILD_REQUIRED = {"party", "specializationId"}
BUILD_ALLOWED = {
    "id", "name", "createdAt", "updatedAt", "dataVersion", "notes", "specializationId", "party",
    "perkRanks", "anointments", "ascensionAllSpecs", "relics", "cardTargets", "guildTargets",
    "itemNotes", "macros", "acquisitionDone",
}
SLOT_ALLOWED = {"id", "creatureId", "fusionId", "artifact", "artifactTraitId", "nether", "gems", "notes", "gemSlotBonus", "personality"}
ARTIFACT_ALLOWED = {"typeId", "tier", "extraUpgrade", "statSlots", "trickSlots", "spellSlotId"}
NETHER_ALLOWED = {"enabled", "rarity", "traitIds", "spellIds", "extraGemSlots", "note"}
GEM_ALLOWED = {"spellId", "tier", "propertyIds"}
RELIC_ALLOWED = {"id", "relicId", "bearer", "rank"}

# Approved-input allowlist (kept in sync with pipeline/build_shared_library.py; the
# builder rejects unknown/private keys, so the approval script writes exactly this shape).
INPUT_REQUIRED = {"slug", "name", "reviewer", "reviewedAt", "approvedAt", "publishedRevision", "build"}
INPUT_OPTIONAL = {
    "author", "credit", "description", "summary", "stage", "rd", "experimental", "tags",
    "whenToUse", "mandatory", "gate", "weakness", "setup", "anointNotes", "relicNotes",
    "turnOrder", "macros", "statPriorities", "matchups", "changelog",
    "contentWarnings", "reviewerNote", "submissionId", "sourceUrl", "plannerUrl", "provenanceNote",
    "issueNumber", "evidence", "reactions", "supersedes", "revisionHistory",
}
INPUT_ALLOWED = INPUT_REQUIRED | INPUT_OPTIONAL
BUILDER_BUILD_ALLOWED = BUILD_ALLOWED | {"isSample", "originSharedId"}

FORBIDDEN_PROVIDER_RE = re.compile(
    r"rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium",
    re.I,
)
LEGACY_COMMUNITY_RE = re.compile(
    r"originCommunityId|communityBuilds|build_community_library|data/community|community:"
)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def is_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def char_len(s: str) -> int:
    return len(s)


def normalize_public_text(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n").strip()


def _is_blank_ref(value: Any) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _all_blank_refs(values: Any) -> bool:
    if values is None:
        return True
    if not isinstance(values, list):
        return False
    return all(_is_blank_ref(v) for v in values)


def is_pristine_empty_slot(slot: Any) -> bool:
    """True when a slot has no creature and no gear, gems, nether, notes, trait, or fusion content."""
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


def count_resolving_creatures(build: Any, atlas: "AtlasData") -> int:
    if not isinstance(build, dict):
        return 0
    party = build.get("party")
    if not isinstance(party, list):
        return 0
    count = 0
    for slot in party[:6]:
        if not isinstance(slot, dict):
            continue
        cid = slot.get("creatureId")
        if isinstance(cid, str) and cid in atlas.creatures_by_id:
            count += 1
    return count


def text_problem(text: str) -> str | None:
    if CONTROL_RE.search(text):
        return "contains unsupported control characters"
    if HTML_TAG_RE.search(text) or SCRIPT_TEXT_RE.search(text):
        return "contains HTML or script markup; plain text only"
    if EMAIL_RE.search(text):
        return "contains an email address; remove personal contact details"
    return None


def public_text_error(label: str, raw: Any, errors: list[str], *, min_len: int = 0, max_len: int,
                      single_line: bool = False) -> str:
    if not isinstance(raw, str):
        errors.append(f"{label} must be a string.")
        return ""
    text = raw.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text:
        errors.append(f"{label} is required.")
        return ""
    if single_line and "\n" in text:
        errors.append(f"{label} must be a single line.")
    n = char_len(text)
    if n < min_len:
        errors.append(f"{label} must be at least {min_len} characters (currently {n}).")
    elif n > max_len:
        errors.append(f"{label} must be at most {max_len} characters (currently {n}).")
    problem = text_problem(text)
    if problem:
        errors.append(f"{label} {problem}.")
    return text


def is_public_host(host: str) -> bool:
    host = host.lower().strip("[]")
    if not host:
        return False
    if host == "localhost" or host.endswith(".localhost") or host.endswith(".local") or host.endswith(".internal"):
        return False
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_global
    except ValueError:
        # Require a dot for public DNS names (also rejects single-label intranet hosts).
        return "." in host


def validate_public_url(raw: Any, label: str, errors: list[str], *, planner: bool = False) -> str | None:
    """Validate a provenance URL for the published record. The Shared builds builder requires https."""
    if not isinstance(raw, str):
        errors.append(f"{label} must be a string.")
        return None
    url = raw.strip()
    if not url:
        errors.append(f"{label} must be a non-empty https URL.")
        return None
    if len(url) > URL_MAX:
        errors.append(f"{label} is too long (max {URL_MAX} characters).")
        return None
    problem = text_problem(url)
    if problem:
        errors.append(f"{label} {problem}.")
        return None
    parsed = urlparse(url)
    if parsed.scheme != "https":
        errors.append(f"{label} must use https:// (the Shared builds pipeline requires https).")
        return None
    if parsed.username or parsed.password:
        errors.append(f"{label} must not contain credentials.")
        return None
    host = (parsed.hostname or "").lower()
    if not is_public_host(host):
        errors.append(f"{label} must point to a public website.")
        return None
    if FORBIDDEN_PROVIDER_RE.search(url):
        errors.append(f"{label} references a forbidden provider.")
        return None
    if planner:
        if host != "berated-bert.github.io" or not (
            parsed.path == "/siralim-planner" or parsed.path.startswith("/siralim-planner/")
        ):
            errors.append(f"{label} must be a https://berated-bert.github.io/siralim-planner/… link.")
            return None
    return url


def parse_iso(value: Any) -> datetime | None:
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


def iso_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def packet_compact_size(packet: Any) -> int:
    """UTF-8 byte size of the compact packet JSON (matches client JSON.stringify + TextEncoder)."""
    return len(json.dumps(packet, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def prop_slots_for_tier(tier: int) -> int:
    if tier >= 15:
        return 3
    if tier >= 10:
        return 2
    if tier >= 5:
        return 1
    return 0


def slugify(text: str, max_len: int = 64) -> str:
    ascii_text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_text.lower())
    slug = re.sub(r"-{2,}", "-", slug).strip("-")
    if len(slug) > max_len:
        slug = slug[:max_len].rstrip("-")
    return slug


def generate_slug(title: str, spec_name: str | None, max_len: int = 64) -> str:
    if spec_name and spec_name.strip().lower() != "any specialization":
        base = slugify(f"{spec_name} {title}", max_len)
    else:
        base = slugify(title, max_len)
    return base or "shared-build"


def normalize_title(name: str) -> str:
    return re.sub(r"\s+", " ", (name or "").strip()).casefold()


# ---------------------------------------------------------------------------
# Atlas data catalogs
# ---------------------------------------------------------------------------
class AtlasData:
    def __init__(self, data_dir: Path):
        self.data_dir = Path(data_dir)

        def load(name: str) -> Any:
            path = self.data_dir / f"{name}.json"
            return json.loads(path.read_text(encoding="utf-8"))

        self.meta = load("meta")
        self.rules = load("rules")
        self.reference = load("reference")
        self.specs = load("specs")
        self.perks = load("perks")
        self.relics = load("relics")
        self.cards = load("cards")
        self.creatures = load("creatures")
        self.traits = load("traits")
        self.spells = load("spells")
        self.gem_props = load("gemProps")
        self.artifact_mods = load("artifactMods")

        self.specs_by_id = {x["id"]: x for x in self.specs}
        self.perks_by_id = {x["id"]: x for x in self.perks}
        self.relics_by_id = {x["id"]: x for x in self.relics}
        self.cards_by_id = {x["id"]: x for x in self.cards}
        self.creatures_by_id = {x["id"]: x for x in self.creatures}
        self.traits_by_id = {x["id"]: x for x in self.traits}
        self.spells_by_id = {x["id"]: x for x in self.spells}
        self.gem_props_by_id = {x["id"]: x for x in self.gem_props}
        self.artifact_mods_by_id = {x["id"]: x for x in self.artifact_mods}

        self.creature_ids = set(self.creatures_by_id)
        self.trait_ids = set(self.traits_by_id)
        self.spell_ids = set(self.spells_by_id)
        self.gem_prop_ids = set(self.gem_props_by_id)
        self.guild_ids = {g["id"] for g in self.reference.get("guilds", [])}

        self.artifact_types = {t["id"] for t in self.rules.get("artifactTypes", [])}
        self.personality_ids = personality_id_set(self.rules)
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
        self.royal_spec_name = "Royal"
        self.highborn_id = next(
            (p["id"] for p in self.perks if p.get("specName") == "Royal" and p.get("name") == "Highborn"), None
        )
        self.master_of_all_id = next(
            (p["id"] for p in self.perks if p.get("specName") == "Royal" and p.get("name") == "Master of All"), None
        )

    def anointment_cap(self, spec_id: str | None, perk_ranks: dict[str, int], ascension_all: bool) -> int:
        cap = self.base_anointment_cap
        spec = self.specs_by_id.get(spec_id) if spec_id else None
        if spec and spec.get("name") == self.royal_spec_name:
            royal = self.royal_rules
            if self.highborn_id and perk_ranks.get(self.highborn_id, 0) > 0:
                cap += royal.get("highbornAscensionExtra", 0) if ascension_all else royal.get("highbornExtra", 0)
            if self.master_of_all_id and perk_ranks.get(self.master_of_all_id, 0) > 0:
                cap += royal.get("masterOfAllExtra", 0)
        return cap


# ---------------------------------------------------------------------------
# Packet extraction
# ---------------------------------------------------------------------------
def _try_json_packet(candidate: str) -> dict | None:
    text = candidate.strip()
    if not text:
        return None
    fence = re.fullmatch(r"```[ \t]*(?:json|JSON)?[ \t]*\r?\n?(.*?)\r?\n?```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    try:
        obj = json.loads(text)
    except ValueError:
        return None
    if isinstance(obj, dict) and obj.get("format") == FORMAT:
        return obj
    return None


def extract_packet(text: str) -> dict:
    """Extract a submission packet from raw packet JSON, an issue body, or a comment."""
    if not isinstance(text, str):
        raise ValueError("Input must be text.")
    raw = text.strip()
    if not raw:
        raise ValueError("No submission packet found: input is empty.")
    if len(raw.encode("utf-8", errors="replace")) > MAX_BODY_BYTES:
        raise ValueError("Input is too large to contain a single submission packet.")

    # 1. Whole input (optionally fenced) is the packet.
    whole = _try_json_packet(raw)
    if whole is not None:
        return whole

    # 2. <submission_packet>...</submission_packet> XML block.
    for match in re.finditer(r"<submission_packet\b[^>]*>(.*?)</submission_packet>", raw, re.S | re.I):
        inner = match.group(1).strip()
        packet = _try_json_packet(inner)
        if packet is not None:
            return packet
        # Handle escaped or wrapped code fences inside tags.
        fence = re.search(r"```[ \t]*(?:json|JSON)?[ \t]*\r?\n?(.*?)```", inner, re.S)
        if fence:
            packet = _try_json_packet(fence.group(1))
            if packet is not None:
                return packet

    # 3. Fenced code blocks (```json ... ``` or ~~~json ... ~~~).
    for match in re.finditer(r"(```|~~~)[ \t]*(?:json|JSON)?[ \t]*\r?\n?(.*?)\1", raw, re.S):
        packet = _try_json_packet(match.group(2))
        if packet is not None:
            return packet

    # 4. GitHub issue-form section: heading containing "submission packet".
    headings = list(re.finditer(r"^[ \t]*#{1,6}[ \t]+.*$", raw, re.M))
    for idx, heading in enumerate(headings):
        if "submission packet" not in heading.group(0).lower():
            continue
        start = heading.end()
        end = headings[idx + 1].start() if idx + 1 < len(headings) else len(raw)
        section = raw[start:end].strip()
        packet = _try_json_packet(section)
        if packet is not None:
            return packet
        fence = re.search(r"```[ \t]*(?:json|JSON)?[ \t]*\r?\n?(.*?)```", section, re.S)
        if fence:
            packet = _try_json_packet(fence.group(1))
            if packet is not None:
                return packet

    # 5. Fallback: scan for an embedded JSON object with the expected format marker.
    decoder = json.JSONDecoder()
    wrong_format = False
    for match in re.finditer(r"\{", raw):
        idx = match.start()
        try:
            obj, _end = decoder.raw_decode(raw[idx:])
        except ValueError:
            continue
        if isinstance(obj, dict):
            if obj.get("format") == FORMAT:
                return obj
            if "format" in obj or "submissionId" in obj:
                wrong_format = True
    if wrong_format:
        raise ValueError(f"Found JSON in the issue body, but it is not a '{FORMAT}' packet.")
    raise ValueError(
        "No submission packet JSON found. Expected a JSON block with \"format\": \"siralim-atlas-submission\" "
        "inside the 'Submission packet' field, a fenced code block, or <submission_packet> tags."
    )


# ---------------------------------------------------------------------------
# Build validation (strict + legality warnings mirroring src/lib/build.ts)
# ---------------------------------------------------------------------------
def validate_build(raw: Any, atlas: AtlasData, format_version: int = FORMAT_VERSION) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    is_legacy = format_version == LEGACY_FORMAT_VERSION

    def err(msg: str) -> None:
        errors.append(f"build.{msg}")

    def warn(msg: str) -> None:
        warnings.append(f"build.{msg}")

    if not isinstance(raw, dict):
        return ["build must be a canonical Build object."], warnings
    unknown = sorted(set(raw.keys()) - BUILD_ALLOWED)
    if unknown:
        err(f"unknown/private keys rejected: {', '.join(unknown)}")
    missing = sorted(BUILD_REQUIRED - set(raw.keys()))
    if missing:
        err(f"missing required keys: {', '.join(missing)}")
    if unknown or missing:
        return errors, warnings

    # --- basic build fields ---
    bid = raw.get("id", "build_submission")
    if not isinstance(bid, str) or not bid.strip() or len(bid.strip()) > BUILD_ID_MAX:
        err(f"id must be a non-empty string of at most {BUILD_ID_MAX} characters.")
    bname = raw.get("name", "Submitted build")
    if not isinstance(bname, str) or not bname.strip() or len(bname.strip()) > BUILD_NAME_MAX:
        err(f"name must be a non-empty string of at most {BUILD_NAME_MAX} characters.")
    for key in ("createdAt", "updatedAt"):
        if key in raw and (not isinstance(raw[key], str) or len(raw[key]) > 40):
            err(f"{key} must be a string of at most 40 characters.")
    if "dataVersion" in raw and (not isinstance(raw["dataVersion"], str) or len(raw["dataVersion"]) > 40):
        err("dataVersion must be a string of at most 40 characters.")
    notes_raw = raw.get("notes", "")
    if not isinstance(notes_raw, str):
        err("notes must be a string.")
    else:
        if len(notes_raw) > NOTES_MAX:
            err(f"notes is too long (max {NOTES_MAX} characters).")
        problem = text_problem(notes_raw)
        if problem:
            err(f"notes {problem}.")
    if "itemNotes" in raw:
        for msg in validate_item_notes(raw.get("itemNotes")):
            err(f"itemNotes {msg}")
    if "macros" in raw:
        for msg in validate_macros(raw.get("macros")):
            err(f"macros {msg}")
    if "acquisitionDone" in raw:
        for msg in validate_acquisition_done(raw.get("acquisitionDone")):
            err(f"acquisitionDone {msg}")

    # --- specialization ---
    spec_id = raw.get("specializationId")
    spec = None
    if spec_id is not None:
        if not isinstance(spec_id, str) or spec_id not in atlas.specs_by_id:
            err(f"specializationId {spec_id!r} does not resolve in specs.json.")
        else:
            spec = atlas.specs_by_id[spec_id]

    # --- party ---
    party_raw = raw.get("party")
    if not isinstance(party_raw, list):
        err("party must be a list of six slots.")
        return errors, warnings
    if len(party_raw) != 6:
        err(f"party must have exactly 6 slots (got {len(party_raw)}).")

    creature_slots = 0
    for i, slot in enumerate(party_raw[:6]):
        label = f"party[{i + 1}]"
        if not isinstance(slot, dict):
            err(f"{label} must be an object.")
            continue
        extra = sorted(set(slot.keys()) - SLOT_ALLOWED)
        if extra:
            err(f"{label} unknown keys rejected: {', '.join(extra)}")

        gem_slot_bonus = slot.get("gemSlotBonus", 0)
        if gem_slot_bonus is None:
            gem_slot_bonus = 0
        if not is_int(gem_slot_bonus) or not (0 <= gem_slot_bonus <= MANUAL_GEM_SLOT_CAP):
            err(f"{label}.gemSlotBonus must be an integer 0..{MANUAL_GEM_SLOT_CAP}.")
            gem_slot_bonus = 0

        personality_raw = slot.get("personality")
        if personality_raw is not None:
            if not isinstance(personality_raw, str) or not personality_raw.strip():
                err(f"{label}.personality must be a non-empty personality id or null.")
            elif normalize_personality_id(personality_raw, atlas.personality_ids) is None:
                err(f"{label}.personality {personality_raw!r} does not resolve in rules.personalities.")

        creature_id = slot.get("creatureId")
        if creature_id is None:
            if is_legacy:
                err(f"{label}.creatureId must resolve to a known creature (all six slots are required in formatVersion 1).")
            elif not is_pristine_empty_slot(slot):
                err(
                    f"{label}: empty party slot (creatureId null) must be pristine; "
                    "remove artifact, gems, nether, notes, fusion, or artifactTrait content."
                )
            continue
        creature = None
        if not isinstance(creature_id, str) or creature_id not in atlas.creatures_by_id:
            if is_legacy:
                err(f"{label}.creatureId must resolve to a known creature (all six slots are required in formatVersion 1).")
            else:
                err(f"{label}.creatureId must be null (for a pristine empty slot) or resolve to a known creature.")
        else:
            creature = atlas.creatures_by_id[creature_id]
            creature_slots += 1

        fusion_id = slot.get("fusionId")
        fusion = None
        if fusion_id is not None:
            if not isinstance(fusion_id, str) or fusion_id not in atlas.creatures_by_id:
                err(f"{label}.fusionId must be null or resolve to a known creature.")
            else:
                fusion = atlas.creatures_by_id[fusion_id]

        artifact_trait_id = slot.get("artifactTraitId")
        artifact_trait = None
        if artifact_trait_id is not None:
            if not isinstance(artifact_trait_id, str) or artifact_trait_id not in atlas.traits_by_id:
                err(f"{label}.artifactTraitId must be null or resolve to a known trait.")
            else:
                artifact_trait = atlas.traits_by_id[artifact_trait_id]

        slot_notes = slot.get("notes", "")
        if not isinstance(slot_notes, str):
            err(f"{label}.notes must be a string.")
        else:
            if len(slot_notes) > SLOT_NOTES_MAX:
                err(f"{label}.notes is too long (max {SLOT_NOTES_MAX} characters).")
            problem = text_problem(slot_notes)
            if problem:
                err(f"{label}.notes {problem}.")

        # --- Artifact ---
        art_raw = slot.get("artifact", {})
        if not isinstance(art_raw, dict):
            err(f"{label}.artifact must be an object.")
            art_raw = {}
        extra = sorted(set(art_raw.keys()) - ARTIFACT_ALLOWED)
        if extra:
            err(f"{label}.artifact unknown keys rejected: {', '.join(extra)}")

        type_id = art_raw.get("typeId")
        if type_id is not None and (not isinstance(type_id, str) or type_id not in atlas.artifact_types):
            err(f"{label}.artifact.typeId {type_id!r} does not resolve in artifact types.")
        tier = art_raw.get("tier", 1)
        tier_valid = is_int(tier) and 1 <= tier <= atlas.max_tier
        if not tier_valid:
            err(f"{label}.artifact.tier must be an integer 1..{atlas.max_tier}.")
        extra_upgrade = art_raw.get("extraUpgrade", False)
        if not isinstance(extra_upgrade, bool):
            err(f"{label}.artifact.extraUpgrade must be a boolean.")
            extra_upgrade = False
        elif extra_upgrade and tier_valid and tier < atlas.max_tier:
            err(f"{label}.artifact.extraUpgrade requires tier {atlas.max_tier}.")

        # Stat slots
        stat_in = art_raw.get("statSlots", [None] * len(atlas.stat_tiers))
        stat_slots: list[str | None] = []
        if not isinstance(stat_in, list):
            err(f"{label}.artifact.statSlots must be a list.")
            stat_in = []
        elif len(stat_in) > len(atlas.stat_tiers):
            err(f"{label}.artifact.statSlots must have at most {len(atlas.stat_tiers)} entries.")
        stat_slots = list(stat_in) + [None] * max(0, len(atlas.stat_tiers) - len(stat_in))
        for si, mod_id in enumerate(stat_slots[: len(atlas.stat_tiers)]):
            if mod_id is None:
                continue
            if not isinstance(mod_id, str) or mod_id not in atlas.artifact_mods_by_id:
                err(f"{label}.artifact.statSlots[{si + 1}] {mod_id!r} does not resolve in artifactMods.json.")
                continue
            if atlas.artifact_mods_by_id[mod_id].get("category") != "stat":
                err(f"{label}.artifact.statSlots[{si + 1}] {mod_id} is not a stat artifact material.")
            if tier_valid and tier < atlas.stat_tiers[si]:
                err(f"{label}.artifact.statSlots[{si + 1}] unlocks at artifact tier {atlas.stat_tiers[si]}.")

        # Trick slots
        trick_in = art_raw.get("trickSlots", [None] * len(atlas.trick_tiers))
        trick_slots: list[str | None] = []
        if not isinstance(trick_in, list):
            err(f"{label}.artifact.trickSlots must be a list.")
            trick_in = []
        elif len(trick_in) > len(atlas.trick_tiers):
            err(f"{label}.artifact.trickSlots must have at most {len(atlas.trick_tiers)} entries.")
        trick_slots = list(trick_in) + [None] * max(0, len(atlas.trick_tiers) - len(trick_in))
        for ti, mod_id in enumerate(trick_slots[: len(atlas.trick_tiers)]):
            if mod_id is None:
                continue
            if not isinstance(mod_id, str) or mod_id not in atlas.artifact_mods_by_id:
                err(f"{label}.artifact.trickSlots[{ti + 1}] {mod_id!r} does not resolve in artifactMods.json.")
                continue
            if atlas.artifact_mods_by_id[mod_id].get("category") != "trick":
                err(f"{label}.artifact.trickSlots[{ti + 1}] {mod_id} is not a trick artifact material.")
            if tier_valid and tier < atlas.trick_tiers[ti]:
                err(f"{label}.artifact.trickSlots[{ti + 1}] unlocks at artifact tier {atlas.trick_tiers[ti]}.")

        spell_slot_id = art_raw.get("spellSlotId")
        if spell_slot_id is not None:
            if not isinstance(spell_slot_id, str) or spell_slot_id not in atlas.spells_by_id:
                err(f"{label}.artifact.spellSlotId {spell_slot_id!r} does not resolve in spells.json.")
            elif tier_valid and tier < atlas.spell_tier:
                err(f"{label}.artifact.spellSlotId unlocks at artifact tier {atlas.spell_tier}.")

        if artifact_trait_id is not None and tier_valid and tier < atlas.trait_tier:
            err(f"{label}.artifactTraitId unlocks at artifact tier {atlas.trait_tier}.")

        has_artifact_content = bool(type_id) or (
            tier_valid and tier > 1
        ) or extra_upgrade or spell_slot_id is not None or any(stat_slots[: len(atlas.stat_tiers)]) or any(
            trick_slots[: len(atlas.trick_tiers)]
        ) or artifact_trait_id is not None
        if not type_id and has_artifact_content:
            warn(f"{label}: choose an Artifact type (Helmet, Sword, Staff, Shield, or Boots) so its base stat and Spell Slot trigger are defined.")

        # --- Nether Stone blueprint ---
        nether_raw = slot.get("nether", {})
        if not isinstance(nether_raw, dict):
            err(f"{label}.nether must be an object.")
            nether_raw = {}
        extra = sorted(set(nether_raw.keys()) - NETHER_ALLOWED)
        if extra:
            err(f"{label}.nether unknown keys rejected: {', '.join(extra)}")
        nether_enabled = nether_raw.get("enabled", False)
        if not isinstance(nether_enabled, bool):
            err(f"{label}.nether.enabled must be a boolean.")
            nether_enabled = False
        rarity = nether_raw.get("rarity", 0)
        if not is_int(rarity) or rarity < 0:
            err(f"{label}.nether.rarity must be a non-negative integer.")
        traits_in = nether_raw.get("traitIds", [None] * atlas.max_nether_traits)
        nether_traits: list[str | None] = []
        if not isinstance(traits_in, list):
            err(f"{label}.nether.traitIds must be a list.")
            traits_in = []
        elif len(traits_in) > atlas.max_nether_traits:
            err(f"{label}.nether.traitIds must have at most {atlas.max_nether_traits} entries.")
        nether_traits = list(traits_in) + [None] * max(0, atlas.max_nether_traits - len(traits_in))
        for ni, tid in enumerate(nether_traits[: atlas.max_nether_traits]):
            if tid is None:
                continue
            if not isinstance(tid, str) or tid not in atlas.traits_by_id:
                err(f"{label}.nether.traitIds[{ni + 1}] {tid!r} does not resolve in traits.json.")
        spells_in = nether_raw.get("spellIds", [None] * atlas.max_nether_spells)
        nether_spells: list[str | None] = []
        if not isinstance(spells_in, list):
            err(f"{label}.nether.spellIds must be a list.")
            spells_in = []
        elif len(spells_in) > atlas.max_nether_spells:
            err(f"{label}.nether.spellIds must have at most {atlas.max_nether_spells} entries.")
        nether_spells = list(spells_in) + [None] * max(0, atlas.max_nether_spells - len(spells_in))
        for ni, sid in enumerate(nether_spells[: atlas.max_nether_spells]):
            if sid is None:
                continue
            if not isinstance(sid, str) or sid not in atlas.spells_by_id:
                err(f"{label}.nether.spellIds[{ni + 1}] {sid!r} does not resolve in spells.json.")
        extra_gem_slots = nether_raw.get("extraGemSlots", 0)
        if not is_int(extra_gem_slots) or not (0 <= extra_gem_slots <= atlas.max_nether_extra_gems):
            err(f"{label}.nether.extraGemSlots must be an integer 0..{atlas.max_nether_extra_gems}.")
            extra_gem_slots = 0
        nether_note = nether_raw.get("note", "")
        if not isinstance(nether_note, str):
            err(f"{label}.nether.note must be a string.")
        else:
            if len(nether_note) > SLOT_NOTES_MAX:
                err(f"{label}.nether.note is too long (max {SLOT_NOTES_MAX} characters).")
            problem = text_problem(nether_note)
            if problem:
                err(f"{label}.nether.note {problem}.")

        nether_has_content = bool(any(nether_traits) or any(nether_spells) or extra_gem_slots > 0)
        if nether_has_content and not nether_enabled:
            warn(f"{label}: the Nether Stone blueprint has entries but the Nether Slot is turned off.")
        if (nether_enabled or nether_has_content) and not (
            tier_valid and tier == atlas.nether_tier and (extra_upgrade or not atlas.nether_needs_extra)
        ):
            err(
                f"{label}: a Nether Stone needs the Nether Slot — Artifact tier {atlas.nether_tier}"
                + (" plus the extra upgrade after 50" if atlas.nether_needs_extra else "")
                + "."
            )
        if nether_enabled:
            if sum(1 for x in nether_traits if x) > atlas.max_nether_traits:
                err(f"{label}.nether.traitIds exceeds cap {atlas.max_nether_traits}.")
            if sum(1 for x in nether_spells if x) > atlas.max_nether_spells:
                err(f"{label}.nether.spellIds exceeds cap {atlas.max_nether_spells}.")

        # --- Trait stacking warnings ---
        refs: list[str] = []
        if creature:
            refs.append(creature["traitId"])
        if fusion:
            refs.append(fusion["traitId"])
        if artifact_trait_id:
            refs.append(artifact_trait_id)
        if nether_enabled:
            refs.extend([t for t in nether_traits if isinstance(t, str)])
        counts: dict[str, int] = {}
        for tid in refs:
            counts[tid] = counts.get(tid, 0) + 1
        for tid, count in counts.items():
            trait = atlas.traits_by_id.get(tid)
            if count > 1 and trait and trait.get("doesNotStack"):
                warn(f"{label}: {trait.get('name', tid)} does not stack, but is selected in {count} slots.")

        # --- Spell gems ---
        capacity_build = {
            "specializationId": raw.get("specializationId"),
            "party": party_raw,
            "perkRanks": raw.get("perkRanks") if isinstance(raw.get("perkRanks"), dict) else {},
            "anointments": raw.get("anointments") if isinstance(raw.get("anointments"), list) else [],
        }
        allowed_gems = allowed_gem_slots(
            capacity_build, slot, i,
            rules=atlas.rules, artifact_mods=atlas.artifact_mods,
            specs=atlas.specs, perks=atlas.perks, traits=atlas.traits, creatures=atlas.creatures,
        )
        gems_raw = slot.get("gems", [])
        if not isinstance(gems_raw, list):
            err(f"{label}.gems must be a list.")
            gems_raw = []
        if len(gems_raw) > allowed_gems:
            err(f"{label}.gems has {len(gems_raw)} entries, but only {allowed_gems} slots are available.")
        seen_spells: dict[str, int] = {}
        for gi, gem in enumerate(gems_raw):
            glabel = f"{label}.gems[{gi + 1}]"
            if not isinstance(gem, dict):
                err(f"{glabel} must be an object.")
                continue
            extra = sorted(set(gem.keys()) - GEM_ALLOWED)
            if extra:
                err(f"{glabel} unknown keys rejected: {', '.join(extra)}")
            spell_id = gem.get("spellId")
            spell = None
            if spell_id is not None:
                if not isinstance(spell_id, str) or spell_id not in atlas.spells_by_id:
                    err(f"{glabel}.spellId {spell_id!r} does not resolve in spells.json.")
                else:
                    spell = atlas.spells_by_id[spell_id]
            gem_tier = gem.get("tier", 1)
            gem_tier_valid = is_int(gem_tier) and 1 <= gem_tier <= atlas.max_gem_tier
            if not gem_tier_valid:
                err(f"{glabel}.tier must be an integer 1..{atlas.max_gem_tier}.")
            props_in = gem.get("propertyIds", [None, None, None])
            if not isinstance(props_in, list):
                err(f"{glabel}.propertyIds must be a list.")
                props_in = []
            elif len(props_in) > 3:
                err(f"{glabel}.propertyIds must have at most 3 entries.")
            props = list(props_in[:3]) + [None] * max(0, 3 - len(props_in))
            seen_props: set[str] = set()
            filled_props = 0
            for pi, prop_id in enumerate(props):
                if prop_id is None:
                    continue
                if not isinstance(prop_id, str) or prop_id not in atlas.gem_props_by_id:
                    err(f"{glabel}.propertyIds[{pi + 1}] {prop_id!r} does not resolve in gemProps.json.")
                    continue
                if prop_id in seen_props:
                    err(f"{glabel}.propertyIds lists {prop_id} more than once.")
                seen_props.add(prop_id)
                filled_props += 1
            if gem_tier_valid and filled_props > prop_slots_for_tier(gem_tier):
                err(f"{glabel}: tier {gem_tier} allows {prop_slots_for_tier(gem_tier)} property slot(s), got {filled_props}.")
            if not spell_id:
                if filled_props > 0:
                    warn(f"{glabel}: properties are planned on an empty Spell Gem slot.")
                continue
            if spell is not None:
                prev = seen_spells.get(spell["id"])
                if prev is not None:
                    warn(f"{label}: {spell['name']} is equipped in both Gem {prev + 1} and Gem {gi + 1}. By default a creature cannot equip two copies of the same spell.")
                else:
                    seen_spells[spell["id"]] = gi
                perm = gem_class_permission(
                    capacity_build, i, spell, props,
                    specs=atlas.specs, perks=atlas.perks, traits=atlas.traits,
                    creatures=atlas.creatures, gem_props=atlas.gem_props,
                )
                if not perm["allowed"] and perm["creature_class"] and perm["gem_class"]:
                    if fusion:
                        class_note = (
                            f"{creature['name'] if creature else 'This creature'} fused with {fusion['name']} "
                            f"takes {fusion['name']}'s class ({perm['creature_class']})"
                        )
                    else:
                        class_note = f"{creature['name'] if creature else 'This creature'} is {perm['creature_class']}"
                    warn(
                        f"{label}: {spell['name']} is {perm['gem_class']}, but {class_note}. By default a creature can only equip "
                        "its own class's gems — use a Class Swap property, relic, or trait if this is intentional."
                    )

    if len(party_raw) == 6:
        if is_legacy:
            if creature_slots != 6:
                err(f"must include all six party creatures (got {creature_slots}).")
        else:
            if creature_slots < 1:
                err(f"must include at least 1 resolving party creature (got {creature_slots}); partial parties of 1–6 are allowed.")
            elif creature_slots > 6:
                err(f"must include at most 6 party creatures (got {creature_slots}).")

    # --- Perk ranks ---
    perk_ranks_raw = raw.get("perkRanks", {})
    perk_ranks: dict[str, int] = {}
    if not isinstance(perk_ranks_raw, dict):
        err("perkRanks must be an object.")
        perk_ranks_raw = {}
    for pid, rank in perk_ranks_raw.items():
        if not isinstance(pid, str) or pid not in atlas.perks_by_id:
            err(f"perkRanks references unknown perk {pid!r}.")
            continue
        perk = atlas.perks_by_id[pid]
        if not is_int(rank) or not (0 <= rank <= perk["ranks"]):
            err(f"perkRanks[{pid}] must be an integer 0..{perk['ranks']}.")
            continue
        perk_ranks[pid] = rank

    # --- Anointments ---
    anointments_raw = raw.get("anointments", [])
    anointments: list[str] = []
    if not isinstance(anointments_raw, list) or any(not isinstance(x, str) for x in anointments_raw):
        err("anointments must be a list of perk ids.")
        anointments_raw = []
    seen_anoint: set[str] = set()
    for pid in anointments_raw:
        perk = atlas.perks_by_id.get(pid)
        if not perk:
            err(f"anointments references unknown perk {pid!r}.")
            continue
        if pid in seen_anoint:
            err(f"anointments lists {pid} more than once.")
            continue
        seen_anoint.add(pid)
        if not perk.get("anointmentEligible"):
            err(f"anointments: {pid} is not Anointment-eligible.")
            continue
        anointments.append(pid)

    ascension_all = raw.get("ascensionAllSpecs", False)
    if not isinstance(ascension_all, bool):
        err("ascensionAllSpecs must be a boolean.")
        ascension_all = False
    cap = atlas.anointment_cap(spec_id if isinstance(spec_id, str) else None, perk_ranks, ascension_all)
    if len(anointments) > cap:
        err(f"anointments has {len(anointments)} entries, over the cap of {cap}.")

    # --- Relics ---
    relics_raw = raw.get("relics", [])
    seen_relics: set[str] = set()
    seen_bearers: set[int] = set()
    if not isinstance(relics_raw, list):
        err("relics must be a list.")
        relics_raw = []
    for ri, relic in enumerate(relics_raw):
        rlabel = f"relics[{ri + 1}]"
        if not isinstance(relic, dict):
            err(f"{rlabel} must be an object.")
            continue
        extra = sorted(set(relic.keys()) - RELIC_ALLOWED)
        if extra:
            err(f"{rlabel} unknown keys rejected: {', '.join(extra)}")
        rid = relic.get("relicId")
        if rid is not None:
            if not isinstance(rid, str) or rid not in atlas.relics_by_id:
                err(f"{rlabel}.relicId {rid!r} does not resolve in relics.json.")
            elif rid in seen_relics:
                err(f"{rlabel}: Relic {rid} is attuned more than once.")
            else:
                seen_relics.add(rid)
        bearer = relic.get("bearer")
        if bearer is not None:
            if not is_int(bearer) or not (0 <= bearer <= 5):
                err(f"{rlabel}.bearer must be null or a slot index 0..5.")
            elif bearer in seen_bearers:
                err(f"{rlabel}: slot {bearer + 1} has more than one Relic.")
            else:
                seen_bearers.add(bearer)
                party_slot = party_raw[bearer] if bearer < len(party_raw) else None
                slot_cid = party_slot.get("creatureId") if isinstance(party_slot, dict) else None
                if not isinstance(slot_cid, str) or slot_cid not in atlas.creatures_by_id:
                    err(f"{rlabel}: Relic is attuned to slot {bearer + 1}, which has no resolving creature; choose a filled slot or clear the bearer.")
        rank = relic.get("rank", 1)
        if not is_int(rank) or not (1 <= rank <= 100):
            err(f"{rlabel}.rank must be an integer 1..100.")

    # --- Card / guild targets ---
    card_targets = raw.get("cardTargets", {})
    if not isinstance(card_targets, dict):
        err("cardTargets must be an object.")
        card_targets = {}
    for cid, tier in card_targets.items():
        card = atlas.cards_by_id.get(cid) if isinstance(cid, str) else None
        if not card:
            err(f"cardTargets references unknown card set {cid!r}.")
            continue
        max_tier = len(card.get("tiers", [])) or 3
        if not is_int(tier) or not (0 <= tier <= max_tier):
            err(f"cardTargets[{cid}] must be an integer 0..{max_tier}.")

    guild_targets = raw.get("guildTargets", {})
    if not isinstance(guild_targets, dict):
        err("guildTargets must be an object.")
        guild_targets = {}
    for gid, rank in guild_targets.items():
        if not isinstance(gid, str) or gid not in atlas.guild_ids:
            err(f"guildTargets references unknown guild {gid!r}.")
            continue
        if not is_int(rank) or not (0 <= rank <= 50):
            err(f"guildTargets[{gid}] must be an integer 0..50.")

    return errors, warnings


# ---------------------------------------------------------------------------
# Packet validation
# ---------------------------------------------------------------------------
def packet_from_backend_submission(submission: Any, atlas: AtlasData) -> dict:
    """Convert an iru-api admin submission detail into a format v2 packet.

    The Worker stores the canonical Build plus normalized meta/extras; the
    owner pipeline still revalidates the reconstructed packet strictly against
    the local data snapshot before approving.
    """
    if not isinstance(submission, dict):
        raise ValueError("backend submission must be an object.")
    if isinstance(submission.get("submission"), dict):
        submission = submission["submission"]
    meta = submission.get("meta") if isinstance(submission.get("meta"), dict) else {}
    extras = submission.get("extras") if isinstance(submission.get("extras"), dict) else {}

    def first(*values: Any) -> Any:
        for value in values:
            if value is not None:
                return value
        return None

    raw_build = first(
        submission.get("build"),
        meta.get("build") if isinstance(meta.get("build"), dict) else None,
    )
    if not isinstance(raw_build, dict):
        raise ValueError("backend submission detail has no build object.")

    submission_id = first(
        submission.get("id"),
        submission.get("submissionId"),
        meta.get("submissionId"),
    )
    submitted_at = first(
        submission.get("createdAt"),
        submission.get("submittedAt"),
        submission.get("submitted_at"),
    )
    title = first(submission.get("title"), meta.get("title"), "")
    credit = first(submission.get("credit"), meta.get("credit"), "")
    era = first(
        submission.get("era"),
        submission.get("stage"),
        meta.get("era"),
        meta.get("stage"),
        "",
    )
    summary = first(submission.get("summary"), meta.get("summary"), "")
    strategy = first(submission.get("strategy"), meta.get("strategy"), "")

    rd_value = first(
        meta.get("rd"),
        meta.get("realmDepth"),
        extras.get("rd"),
        extras.get("realmDepth"),
        submission.get("rd"),
        submission.get("realmDepth"),
        None,
    )
    tags_raw = first(submission.get("tags"), meta.get("tags"), extras.get("tags"), [])
    tags = list(tags_raw) if isinstance(tags_raw, list) else []

    content: dict[str, Any] = {
        "title": title,
        "credit": credit,
        "stage": era,
        "rd": rd_value,
        "tags": tags,
        "summary": summary,
        "strategy": strategy,
    }
    experimental = first(
        meta.get("experimental"),
        extras.get("experimental"),
        submission.get("experimental"),
    )
    if isinstance(experimental, bool):
        content["experimental"] = experimental
    for key in OPTIONAL_COMMENTARY_LIMITS:
        value = first(meta.get(key), extras.get(key), submission.get(key))
        if isinstance(value, str) and value.strip():
            content[key] = value
    warnings_raw = first(
        meta.get("contentWarnings"),
        extras.get("contentWarnings"),
        submission.get("contentWarnings"),
    )
    if isinstance(warnings_raw, list):
        warnings = [item for item in warnings_raw if isinstance(item, str) and item.strip()]
        if warnings:
            content["contentWarnings"] = warnings
    for key in ("plannerUrl", "sourceUrl"):
        value = first(meta.get(key), extras.get(key), submission.get(key))
        if isinstance(value, str) and value.strip():
            content[key] = value.strip()
    content["build"] = copy.deepcopy(raw_build)

    try:
        creature_count = count_resolving_creatures(raw_build, atlas)
    except Exception:
        creature_count = 0
    data_version = atlas.meta.get("snapshot") if isinstance(atlas.meta, dict) else None
    if not isinstance(data_version, str) or not data_version.strip():
        data_version = "unknown"

    return {
        "format": FORMAT,
        "formatVersion": FORMAT_VERSION,
        "submissionId": submission_id if isinstance(submission_id, str) else "",
        "submittedAt": submitted_at,
        "content": content,
        "clientChecks": {
            "preflight": {"errors": 0, "warnings": 0, "creatures": creature_count},
            "dataVersion": data_version,
        },
    }


def validate_packet(packet: Any, atlas: AtlasData, raw_size: int | None = None) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []

    if raw_size is None:
        try:
            raw_size = packet_compact_size(packet)
        except (TypeError, ValueError):
            raw_size = 0
    if raw_size > PACKET_MAX_BYTES:
        errors.append(f"packet is too large ({raw_size} bytes; limit {PACKET_MAX_BYTES} bytes).")

    if not isinstance(packet, dict):
        return errors + ["packet must be a JSON object."], warnings
    unknown = sorted(set(packet.keys()) - PACKET_KEYS)
    missing = sorted(PACKET_KEYS - set(packet.keys()))
    if unknown:
        errors.append(f"unknown/private top-level keys rejected: {', '.join(unknown)}.")
    if missing:
        errors.append(f"missing required top-level keys: {', '.join(missing)}.")
    if unknown or missing:
        return errors, warnings

    if packet.get("format") != FORMAT:
        errors.append(f"format must be {FORMAT!r}.")
    fv = packet.get("formatVersion")
    if not is_int(fv) or fv not in ACCEPTED_FORMAT_VERSIONS:
        errors.append(f"formatVersion must be {LEGACY_FORMAT_VERSION} or {FORMAT_VERSION}.")
    is_v1 = is_int(fv) and fv == LEGACY_FORMAT_VERSION
    is_v2 = is_int(fv) and fv == FORMAT_VERSION
    sid = packet.get("submissionId")
    if not isinstance(sid, str) or not SUBMISSION_ID_RE.match(sid):
        errors.append("submissionId must match sub_<lowercase base36> (6–40 characters after sub_).")
    if parse_iso(packet.get("submittedAt")) is None:
        errors.append("submittedAt must be an ISO-8601 date/datetime.")

    # --- clientChecks ---
    preflight = None
    checks = packet.get("clientChecks")
    if not isinstance(checks, dict):
        errors.append("clientChecks must be an object.")
    else:
        unknown = sorted(set(checks.keys()) - CLIENT_CHECKS_KEYS)
        missing = sorted(CLIENT_CHECKS_KEYS - set(checks.keys()))
        if unknown:
            errors.append(f"clientChecks unknown keys rejected: {', '.join(unknown)}.")
        if missing:
            errors.append(f"clientChecks missing required keys: {', '.join(missing)}.")
        dv = checks.get("dataVersion")
        if not isinstance(dv, str) or not dv.strip() or len(dv) > 40:
            errors.append("clientChecks.dataVersion must be a non-empty string of at most 40 characters.")
        preflight = checks.get("preflight")
        if not isinstance(preflight, dict):
            errors.append("clientChecks.preflight must be an object.")
        else:
            unknown = sorted(set(preflight.keys()) - (PREFLIGHT_REQUIRED | PREFLIGHT_OPTIONAL))
            missing = sorted(PREFLIGHT_REQUIRED - set(preflight.keys()))
            if unknown:
                errors.append(f"clientChecks.preflight unknown keys rejected: {', '.join(unknown)}.")
            if missing:
                errors.append(f"clientChecks.preflight missing required keys: {', '.join(missing)}.")
            for key in sorted(PREFLIGHT_REQUIRED | PREFLIGHT_OPTIONAL):
                if key in preflight:
                    val = preflight[key]
                    if not is_int(val) or val < 0:
                        errors.append(f"clientChecks.preflight.{key} must be a non-negative integer.")
            if is_int(preflight.get("errors")) and preflight.get("errors") != 0:
                errors.append(f"client preflight reports {preflight.get('errors')} legality error(s); 0 required.")
            reported_creatures = preflight.get("creatures")
            if is_int(reported_creatures):
                if is_v1:
                    if reported_creatures != 6:
                        errors.append(f"client preflight reports {reported_creatures} creature(s); 6 required.")
                elif not (1 <= reported_creatures <= 6):
                    errors.append(f"clientChecks.preflight.creatures must be an integer 1..6 (got {reported_creatures}).")

    # --- content ---
    content = packet.get("content")
    if not isinstance(content, dict):
        errors.append("content must be an object.")
        return errors, warnings
    content_optional = CONTENT_OPTIONAL_V1 if is_v1 else CONTENT_OPTIONAL
    unknown = sorted(set(content.keys()) - (CONTENT_REQUIRED | content_optional))
    missing = sorted(CONTENT_REQUIRED - set(content.keys()))
    if unknown:
        errors.append(f"unknown/private content keys rejected: {', '.join(unknown)}.")
    if missing:
        errors.append(f"missing required content keys: {', '.join(missing)}.")
    if unknown or missing:
        # Continue validating present fields where safe, but keep missing/unknown errors.
        pass

    if "title" in content:
        public_text_error("content.title", content.get("title"), errors, min_len=TITLE_MIN, max_len=TITLE_MAX, single_line=True)
    if "credit" in content:
        public_text_error("content.credit", content.get("credit"), errors, min_len=CREDIT_MIN, max_len=CREDIT_MAX, single_line=True)
    if "summary" in content:
        public_text_error("content.summary", content.get("summary"), errors, min_len=SUMMARY_MIN, max_len=SUMMARY_MAX)
    strategy_text = ""
    if "strategy" in content:
        strategy_text = public_text_error("content.strategy", content.get("strategy"), errors, min_len=STRATEGY_MIN, max_len=STRATEGY_MAX)

    commentary_texts: dict[str, str] = {}
    if strategy_text:
        commentary_texts["strategy"] = strategy_text
    warning_texts: list[str] = []
    if not is_v1:
        for key, (min_len, max_len) in OPTIONAL_COMMENTARY_LIMITS.items():
            if key in content:
                text = public_text_error(f"content.{key}", content.get(key), errors, min_len=min_len, max_len=max_len)
                if text:
                    commentary_texts[key] = text
        if "contentWarnings" in content:
            cw = content.get("contentWarnings")
            if not isinstance(cw, list):
                errors.append("content.contentWarnings must be a list of strings.")
            else:
                if not cw:
                    errors.append("content.contentWarnings must not be empty when present; omit the key when unused.")
                if len(cw) > CONTENT_WARNINGS_MAX:
                    errors.append(f"content.contentWarnings must have at most {CONTENT_WARNINGS_MAX} entries (got {len(cw)}).")
                for idx, item in enumerate(cw):
                    text = public_text_error(
                        f"content.contentWarnings[{idx + 1}]", item, errors, min_len=1, max_len=CONTENT_WARNING_MAX_LEN
                    )
                    if text:
                        warning_texts.append(text)
    commentary_total = sum(char_len(t) for t in commentary_texts.values()) + sum(char_len(t) for t in warning_texts)
    if commentary_total > COMMENTARY_TOTAL_MAX:
        errors.append(
            f"content commentary is too long (currently {commentary_total} characters; combined limit "
            f"{COMMENTARY_TOTAL_MAX} across strategy and optional guide fields)."
        )

    if "stage" in content:
        stage = content.get("stage")
        if not isinstance(stage, str) or stage not in STAGES:
            errors.append(f"content.stage must be one of {list(STAGES)}.")
    if "rd" in content:
        rd = content.get("rd")
        if rd is not None and (not is_int(rd) or not (RD_MIN <= rd <= RD_MAX)):
            errors.append(f"content.rd must be null or a whole number {RD_MIN}..{RD_MAX}.")

    if "tags" in content:
        tags = content.get("tags")
        if not isinstance(tags, list) or any(not isinstance(t, str) for t in tags):
            errors.append("content.tags must be a list of tag strings.")
        else:
            if len(tags) > TAGS_MAX:
                errors.append(f"content.tags must have at most {TAGS_MAX} tags (got {len(tags)}).")
            if len(set(tags)) != len(tags):
                errors.append("content.tags must not repeat a tag.")
            for tag in tags:
                if tag not in TAGS_SET:
                    errors.append(f"content.tags contains unknown tag {tag!r}.")

    if "experimental" in content and not isinstance(content.get("experimental"), bool):
        errors.append("content.experimental must be a boolean when present.")

    planner_url = None
    if "plannerUrl" in content and content.get("plannerUrl") is not None:
        planner_url = validate_public_url(content.get("plannerUrl"), "content.plannerUrl", errors, planner=True)
    source_url = None
    if "sourceUrl" in content and content.get("sourceUrl") is not None:
        source_url = validate_public_url(content.get("sourceUrl"), "content.sourceUrl", errors, planner=False)

    # --- build ---
    if "build" in content:
        build_errors, build_warnings = validate_build(
            content.get("build"), atlas, format_version=LEGACY_FORMAT_VERSION if is_v1 else FORMAT_VERSION
        )
        errors.extend(build_errors)
        warnings.extend(build_warnings)

    if is_v2 and isinstance(preflight, dict):
        reported_creatures = preflight.get("creatures")
        if is_int(reported_creatures) and 1 <= reported_creatures <= 6:
            actual_creatures = count_resolving_creatures(content.get("build"), atlas)
            if reported_creatures != actual_creatures:
                errors.append(
                    f"clientChecks.preflight.creatures ({reported_creatures}) must equal the number of resolving party creatures ({actual_creatures})."
                )

    # Forbid legacy/community or forbidden-provider text in anything that will be published.
    published_texts: list[tuple[str, Any]] = [
        ("content.title", content.get("title")),
        ("content.credit", content.get("credit")),
        ("content.summary", content.get("summary")),
        ("content.strategy", content.get("strategy")),
    ]
    if not is_v1:
        for key in OPTIONAL_COMMENTARY_FIELDS:
            if key not in content:
                continue
            raw = content.get(key)
            if key == "contentWarnings" and isinstance(raw, list):
                for idx, item in enumerate(raw):
                    if isinstance(item, str):
                        published_texts.append((f"content.contentWarnings[{idx + 1}]", item))
            elif isinstance(raw, str):
                published_texts.append((f"content.{key}", raw))
    raw_build_for_text = content.get("build")
    if isinstance(raw_build_for_text, dict):
        if isinstance(raw_build_for_text.get("notes"), str):
            published_texts.append(("build.notes", raw_build_for_text["notes"]))
        item_notes_for_text = raw_build_for_text.get("itemNotes")
        if isinstance(item_notes_for_text, dict):
            for key, value in item_notes_for_text.items():
                if isinstance(value, str):
                    published_texts.append((f"build.itemNotes[{key}]", value))
        macros_for_text = raw_build_for_text.get("macros")
        if isinstance(macros_for_text, list):
            for idx, macro in enumerate(macros_for_text[:24]):
                if isinstance(macro, dict) and isinstance(macro.get("name"), str):
                    published_texts.append((f"build.macros[{idx + 1}].name", macro["name"]))
        raw_party_for_text = raw_build_for_text.get("party")
        if isinstance(raw_party_for_text, list):
            for idx, slot in enumerate(raw_party_for_text[:6]):
                if not isinstance(slot, dict):
                    continue
                if isinstance(slot.get("notes"), str):
                    published_texts.append((f"build.party[{idx + 1}].notes", slot["notes"]))
                nether = slot.get("nether")
                if isinstance(nether, dict) and isinstance(nether.get("note"), str):
                    published_texts.append((f"build.party[{idx + 1}].nether.note", nether["note"]))
    for label, value in published_texts:
        if isinstance(value, str):
            match = FORBIDDEN_PROVIDER_RE.search(value)
            if match:
                errors.append(f"{label} mentions forbidden provider {match.group(0)!r}; the Shared builds pipeline rejects it.")
            match = LEGACY_COMMUNITY_RE.search(value)
            if match:
                errors.append(f"{label} contains legacy community reference {match.group(0)!r}; the Shared builds pipeline rejects it.")
    for label, value in (("content.plannerUrl", planner_url), ("content.sourceUrl", source_url)):
        if value:
            match = FORBIDDEN_PROVIDER_RE.search(value)
            if match:
                errors.append(f"{label} references a forbidden provider.")

    return errors, warnings


# ---------------------------------------------------------------------------
# Approved record construction
# ---------------------------------------------------------------------------
def _padded(values: Any, length: int) -> list[Any]:
    arr = list(values) if isinstance(values, list) else []
    arr = arr[:length]
    while len(arr) < length:
        arr.append(None)
    return arr


def build_for_record(raw_build: dict, atlas: AtlasData, slug: str, build_name: str, approved_at: str) -> dict:
    """Canonical Build subset accepted by pipeline/build_shared_library.py."""
    party_out = []
    for i, slot in enumerate(raw_build.get("party", [])[:6]):
        art = slot.get("artifact") or {}
        nether = slot.get("nether") or {}
        gems_in = slot.get("gems") or []
        gems = []
        for g in gems_in:
            gems.append({
                "spellId": g.get("spellId"),
                "tier": g.get("tier", 1),
                "propertyIds": _padded(g.get("propertyIds", [None, None, None]), 3),
            })
        while len(gems) < atlas.default_gem_slots:
            gems.append({"spellId": None, "tier": 1, "propertyIds": [None, None, None]})
        slot_bonus = slot.get("gemSlotBonus", 0)
        slot_out = {
            "id": f"ssl-{slug}-{i + 1}",
            "creatureId": slot.get("creatureId"),
            "fusionId": slot.get("fusionId"),
            "artifact": {
                "typeId": art.get("typeId"),
                "tier": art.get("tier", 1),
                "extraUpgrade": bool(art.get("extraUpgrade", False)),
                "statSlots": _padded(art.get("statSlots", [None, None, None]), len(atlas.stat_tiers)),
                "trickSlots": _padded(art.get("trickSlots", [None, None]), len(atlas.trick_tiers)),
                "spellSlotId": art.get("spellSlotId"),
            },
            "artifactTraitId": slot.get("artifactTraitId"),
            "nether": {
                "enabled": bool(nether.get("enabled", False)),
                "rarity": nether.get("rarity", 0),
                "traitIds": _padded(nether.get("traitIds", [None] * atlas.max_nether_traits), atlas.max_nether_traits),
                "spellIds": _padded(nether.get("spellIds", [None] * atlas.max_nether_spells), atlas.max_nether_spells),
                "extraGemSlots": nether.get("extraGemSlots", 0),
                "note": normalize_public_text(str(nether.get("note", ""))) if nether.get("note") is not None else "",
            },
            "gems": gems,
            "notes": normalize_public_text(str(slot.get("notes", ""))) if slot.get("notes") is not None else "",
        }
        if is_int(slot_bonus) and 0 < slot_bonus <= MANUAL_GEM_SLOT_CAP:
            slot_out["gemSlotBonus"] = slot_bonus
        slot_personality = normalize_personality_id(slot.get("personality"), atlas.personality_ids)
        if slot_personality is not None:
            slot_out["personality"] = slot_personality
        party_out.append(slot_out)
    relics_out = []
    for i, r in enumerate(raw_build.get("relics") or []):
        relics_out.append({
            "id": f"srl-{slug}-{i + 1}",
            "relicId": r.get("relicId"),
            "bearer": r.get("bearer"),
            "rank": r.get("rank", 1),
        })
    record_build = {
        "id": f"shared-{slug}",
        "name": build_name,
        "createdAt": approved_at,
        "updatedAt": approved_at,
        "dataVersion": atlas.meta.get("snapshot", "2026-12-19"),
        "notes": str(raw_build.get("notes", "")).replace("\r\n", "\n").replace("\r", "\n").strip(),
        "specializationId": raw_build.get("specializationId"),
        "party": party_out,
        "perkRanks": dict(raw_build.get("perkRanks") or {}),
        "anointments": list(raw_build.get("anointments") or []),
        "ascensionAllSpecs": bool(raw_build.get("ascensionAllSpecs", False)),
        "relics": relics_out,
        "cardTargets": dict(raw_build.get("cardTargets") or {}),
        "guildTargets": dict(raw_build.get("guildTargets") or {}),
    }
    item_notes = canonical_item_notes(raw_build.get("itemNotes"), {"party": party_out})
    if item_notes:
        record_build["itemNotes"] = item_notes
    macros = canonical_macros(raw_build.get("macros"))
    if macros:
        record_build["macros"] = macros
    acquisition_done = canonical_acquisition_done(raw_build.get("acquisitionDone"))
    if acquisition_done:
        record_build["acquisitionDone"] = acquisition_done
    return record_build


def build_approved_record(
    packet: dict,
    atlas: AtlasData,
    slug: str,
    reviewer: str,
    reviewer_note: str | None = None,
    issue_meta: dict | None = None,
    now: datetime | None = None,
    published_revision: int = 1,
    *,
    issue_number: int | None = None,
    evidence: dict | None = None,
    reactions: dict | None = None,
    supersedes: str | None = None,
    revision_history: list | None = None,
    provenance_note: str | None = None,
) -> dict:
    content = packet["content"]
    raw_build = content["build"]
    spec_id = raw_build.get("specializationId")
    spec = atlas.specs_by_id.get(spec_id) if isinstance(spec_id, str) else None
    spec_name = spec["name"] if spec else None
    title = content["title"].strip()
    credit = content["credit"].strip()
    build_name = f"{spec_name or 'Any spec'} — {title}"
    approved_at = iso_utc(now or datetime.now(timezone.utc))

    issue_url = (issue_meta or {}).get("url")
    issue_author = (issue_meta or {}).get("author")
    if isinstance(provenance_note, str) and provenance_note.strip():
        provenance = provenance_note.strip()
    elif isinstance(issue_url, str) and issue_url.strip():
        provenance = f"Submitted via GitHub issue review: {issue_url.strip()}"
        if isinstance(issue_author, str) and issue_author.strip():
            provenance += f" (GitHub @{issue_author.strip()})"
        provenance += "."
    else:
        provenance = "Submitted via GitHub issue review (packet import)."

    # Derive the GitHub issue number from explicit --issue, the issue URL, or a GitHub issue sourceUrl.
    resolved_issue_number: int | None = None
    candidates = [
        issue_number,
        (issue_meta or {}).get("number"),
        issue_number_from_url(issue_url),
        issue_number_from_url(content.get("sourceUrl")),
    ]
    for candidate in candidates:
        if candidate is None:
            continue
        if is_int(candidate) and candidate >= 1:
            resolved_issue_number = candidate
            break

    record: dict[str, Any] = {
        "slug": slug,
        "name": title,
        "credit": credit,
        "author": credit,
        "description": normalize_public_text(content["summary"]),
        "setup": normalize_public_text(content["strategy"]),
        "stage": content["stage"],
        "rd": content.get("rd"),
        "experimental": bool(content.get("experimental", False)),
        "tags": list(content["tags"]),
        "reviewer": reviewer.strip(),
        "reviewedAt": approved_at,
        "approvedAt": approved_at,
        "publishedRevision": published_revision,
        "submissionId": packet["submissionId"],
        "provenanceNote": provenance,
        "build": build_for_record(raw_build, atlas, slug, build_name, approved_at),
    }
    for key in OPTIONAL_COMMENTARY_LIMITS:
        raw = content.get(key)
        text = normalize_public_text(raw) if isinstance(raw, str) else ""
        if text:
            record[key] = text
    warnings_raw = content.get("contentWarnings")
    if isinstance(warnings_raw, list):
        warnings = [
            normalize_public_text(item) for item in warnings_raw
            if isinstance(item, str) and normalize_public_text(item)
        ]
        if warnings:
            record["contentWarnings"] = warnings
    if reviewer_note and reviewer_note.strip():
        record["reviewerNote"] = reviewer_note.strip()
    if isinstance(content.get("sourceUrl"), str) and content["sourceUrl"].strip():
        record["sourceUrl"] = content["sourceUrl"].strip()
    if isinstance(content.get("plannerUrl"), str) and content["plannerUrl"].strip():
        record["plannerUrl"] = content["plannerUrl"].strip()
    if resolved_issue_number is not None:
        record["issueNumber"] = resolved_issue_number
    if evidence is not None:
        record["evidence"] = clean_evidence(evidence) if not validate_evidence(evidence) else evidence
    if reactions is not None:
        record["reactions"] = clean_reactions(reactions) if not validate_reactions(reactions) else reactions
    if supersedes is not None and isinstance(supersedes, str) and supersedes.strip():
        record["supersedes"] = supersedes.strip()
    if revision_history:
        record["revisionHistory"] = (
            clean_revision_history(revision_history)
            if not validate_revision_history(revision_history, published_revision=published_revision)
            else revision_history
        )
    return record


def revision_entry(record: dict) -> dict:
    """Compact revisionHistory entry describing a previously published revision."""
    entry: dict[str, Any] = {"revision": int(record.get("publishedRevision", 1))}
    if isinstance(record.get("submissionId"), str) and record["submissionId"].strip():
        entry["submissionId"] = record["submissionId"].strip()
    if isinstance(record.get("approvedAt"), str) and record["approvedAt"].strip():
        entry["approvedAt"] = record["approvedAt"].strip()
    if isinstance(record.get("supersedes"), str) and record["supersedes"].strip():
        entry["supersedes"] = record["supersedes"].strip()
    if isinstance(record.get("name"), str) and record["name"].strip():
        entry["title"] = record["name"].strip()[:120]
    return entry


def revision_history_with(existing_record: dict | None, new_revision: int) -> list[dict]:
    """Prior revisionHistory plus an entry for the existing record's revision."""
    history: list[dict] = []
    if isinstance(existing_record, dict):
        raw_hist = existing_record.get("revisionHistory")
        if isinstance(raw_hist, list) and not validate_revision_history(raw_hist, published_revision=new_revision):
            history = clean_revision_history(raw_hist)
        prev_rev = existing_record.get("publishedRevision")
        if is_int(prev_rev) and prev_rev >= 1 and prev_rev < new_revision:
            history.append(revision_entry(existing_record))
    return history


def extract_supersedes_from_body(body: str) -> str | None:
    """Read the optional 'Supersedes' field from a GitHub issue-form body."""
    if not isinstance(body, str) or not body.strip():
        return None
    headings = list(re.finditer(r"^[ \t]*#{1,6}[ \t]+.*$", body, re.M))
    for idx, heading in enumerate(headings):
        if "supersedes" not in heading.group(0).lower():
            continue
        start = heading.end()
        end = headings[idx + 1].start() if idx + 1 < len(headings) else len(body)
        section = body[start:end].strip()
        if not section or section.strip().lower() in {"_no response_", "no response", "none", "n/a", "-"}:
            continue
        match = re.search(r"(sub_[a-z0-9]{6,40}|[a-z0-9]+(?:-[a-z0-9]+)*)", section)
        if match:
            return match.group(1)
    return None


def validate_approved_record_shape(record: dict, slug: str) -> list[str]:
    errors: list[str] = []
    unknown = sorted(set(record.keys()) - INPUT_ALLOWED)
    missing = sorted(INPUT_REQUIRED - set(record.keys()))
    if unknown:
        errors.append(f"generated record has unknown/private keys: {', '.join(unknown)}")
    if missing:
        errors.append(f"generated record is missing keys: {', '.join(missing)}")
    if record.get("slug") != slug or not SLUG_RE.match(slug) or len(slug) > 80:
        errors.append("generated record slug is invalid or does not match filename.")
    if not is_int(record.get("publishedRevision")) or record.get("publishedRevision") < 1:
        errors.append("generated record publishedRevision must be a positive integer.")
    if "issueNumber" in record:
        errors.extend(f"issueNumber {e}" for e in validate_issue_number(record.get("issueNumber")))
    if "evidence" in record:
        errors.extend(f"evidence {e}" for e in validate_evidence(record.get("evidence")))
    if "reactions" in record:
        errors.extend(f"reactions {e}" for e in validate_reactions(record.get("reactions")))
    if "supersedes" in record:
        errors.extend(f"supersedes {e}" for e in validate_supersedes(record.get("supersedes")))
        if record.get("supersedes") == record.get("slug"):
            errors.append("supersedes must not reference the record's own slug.")
    if "revisionHistory" in record:
        published = record.get("publishedRevision") if is_int(record.get("publishedRevision")) else None
        errors.extend(
            f"revisionHistory {e}"
            for e in validate_revision_history(record.get("revisionHistory"), published_revision=published)
        )
    build = record.get("build")
    if isinstance(build, dict):
        unknown_build = sorted(set(build.keys()) - BUILDER_BUILD_ALLOWED)
        if unknown_build:
            errors.append(f"generated build has unknown keys: {', '.join(unknown_build)}")
        if "itemNotes" in build:
            for msg in validate_item_notes(build.get("itemNotes")):
                errors.append(f"generated build itemNotes {msg}")
        if "macros" in build:
            for msg in validate_macros(build.get("macros")):
                errors.append(f"generated build macros {msg}")
        if "acquisitionDone" in build:
            for msg in validate_acquisition_done(build.get("acquisitionDone")):
                errors.append(f"generated build acquisitionDone {msg}")
    blob = json.dumps(record, ensure_ascii=False)
    if "\ufffd" in blob:
        errors.append("generated record contains a replacement character (mojibake).")
    match = FORBIDDEN_PROVIDER_RE.search(blob)
    if match:
        errors.append(f"generated record mentions forbidden provider {match.group(0)!r}; the builder will reject it.")
    match = LEGACY_COMMUNITY_RE.search(blob)
    if match:
        errors.append(f"generated record contains legacy community reference {match.group(0)!r}; the builder will reject it.")
    return errors


def validate_reviewer(reviewer: Any) -> str | None:
    if not isinstance(reviewer, str):
        return "reviewer must be a string."
    text = reviewer.strip()
    if not text or len(text) > 60:
        return "reviewer must be 1–60 characters."
    if CONTROL_RE.search(text) or HTML_TAG_RE.search(text) or SCRIPT_TEXT_RE.search(text) or EMAIL_RE.search(text):
        return "reviewer " + (text_problem(text) or "contains unsupported characters") + "."
    return None


def validate_reviewer_note(note: Any) -> str | None:
    if note is None:
        return None
    if not isinstance(note, str):
        return "reviewer note must be a string."
    text = note.strip()
    if not text:
        return None
    if len(text) > MAX_REVIEWER_NOTE:
        return f"reviewer note is too long (max {MAX_REVIEWER_NOTE} characters)."
    problem = text_problem(text)
    if problem:
        return f"reviewer note {problem}."
    return None


# ---------------------------------------------------------------------------
# Duplicate detection and slug selection
# ---------------------------------------------------------------------------
def strip_build_for_hash(obj: Any) -> Any:
    """Strip local/generated fields for duplicate-build comparison.

    At the build root strip local identity/timestamps and author build.notes (the public
    builder regenerates root notes). Nested content is preserved except generated ids,
    so note-only revisions (party[].notes, nether.note) produce distinct hashes.
    """
    if not isinstance(obj, dict):
        return obj
    root_strip = {"id", "name", "createdAt", "updatedAt", "dataVersion", "notes"}

    def strip(value: Any, *, root: bool) -> Any:
        if isinstance(value, dict):
            out = {}
            for key, item in value.items():
                if key == "id":
                    continue
                if root and key in root_strip:
                    continue
                out[key] = strip(item, root=False)
            return out
        if isinstance(value, list):
            return [strip(item, root=False) for item in value]
        return value

    return strip(obj, root=True)


def build_core_hash(build: Any) -> str | None:
    if not isinstance(build, dict):
        return None
    core = strip_build_for_hash(build)
    return hashlib.sha256(json.dumps(core, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")).hexdigest()


def next_published_revision(approved_dir: Path, slug: str) -> int:
    """Revision for the approved input at <slug>.json: 1 on first approval, else existing + 1."""
    target = approved_dir / f"{slug}.json"
    if not target.exists():
        return 1
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return 1
    if not isinstance(raw, dict):
        return 1
    revision = raw.get("publishedRevision")
    if not is_int(revision) or revision < 1:
        return 1
    return revision + 1


def load_existing_approvals(approved_dir: Path, data_dir: Path) -> tuple[list[dict], set[str]]:
    entries: list[dict] = []
    slugs: set[str] = set()
    if approved_dir.exists():
        for path in sorted(approved_dir.glob("*.json")):
            slug = path.stem
            slugs.add(slug)
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                raw = None
            if not isinstance(raw, dict):
                entries.append({"slug": slug, "submissionId": None, "name": None, "specId": None,
                                "buildHash": None, "path": str(path), "unparseable": True})
                continue
            build = raw.get("build")
            spec_id = build.get("specializationId") if isinstance(build, dict) else None
            entries.append({
                "slug": slug,
                "submissionId": raw.get("submissionId") if isinstance(raw.get("submissionId"), str) else None,
                "name": raw.get("name") if isinstance(raw.get("name"), str) else None,
                "specId": spec_id,
                "buildHash": build_core_hash(build),
                "path": str(path),
            })
    shard_path = data_dir / "sharedBuilds.json"
    if shard_path.exists():
        try:
            shard = json.loads(shard_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            shard = None
        builds = shard.get("builds") if isinstance(shard, dict) else None
        if isinstance(builds, list):
            for b in builds:
                if not isinstance(b, dict):
                    continue
                slug = b.get("slug") if isinstance(b.get("slug"), str) else ""
                if slug and slug in slugs:
                    continue
                if slug:
                    slugs.add(slug)
                entries.append({
                    "slug": slug,
                    "submissionId": b.get("submissionId") if isinstance(b.get("submissionId"), str) else None,
                    "name": b.get("name") if isinstance(b.get("name"), str) else None,
                    "specId": b.get("specId"),
                    "buildHash": build_core_hash(b.get("build")),
                    "path": str(shard_path),
                    "shard": True,
                })
    return entries, slugs


def choose_slug(
    requested: str | None,
    title: str,
    spec_name: str | None,
    entries: list[dict],
    existing_slugs: set[str],
    approved_dir: Path,
    force: bool,
) -> tuple[str | None, bool, str | None]:
    """Return (slug, target_exists, error). target_exists is True when overwriting same slug."""
    if requested is not None:
        if not SLUG_RE.match(requested) or len(requested) > 80:
            return None, False, "slug must be lowercase kebab-case (a-z, 0-9, single hyphens), at most 80 characters."
        target = approved_dir / f"{requested}.json"
        target_exists = target.exists()
        if requested in existing_slugs and not (force and target_exists):
            return None, False, f"slug {requested!r} already exists in approved records or the shared shard; choose another --slug or use --force to overwrite the same approved file."
        return requested, target_exists, None

    base = generate_slug(title, spec_name)
    target = approved_dir / f"{base}.json"
    if target.exists():
        if force:
            return base, True, None
        return None, True, f"approved record already exists for slug {base!r}; use --force to overwrite after re-review or pass --slug."
    if base not in existing_slugs:
        return base, False, None
    # Auto-generated slug collision (e.g. truncation): pick the next free suffix.
    for n in range(2, 100):
        suffix = f"-{n}"
        candidate = base[: 64 - len(suffix)].rstrip("-") + suffix
        if candidate in existing_slugs:
            continue
        if (approved_dir / f"{candidate}.json").exists():
            continue
        return candidate, False, None
    return None, False, f"could not find a free slug derived from {base!r}; pass --slug explicitly."


def check_duplicates(
    packet: dict,
    record: dict,
    entries: list[dict],
    slug: str,
    overwrite: bool,
    approved_dir: Path,
    ignore_slugs: set[str] | None = None,
) -> list[str]:
    errors: list[str] = []
    target_path = (approved_dir / f"{slug}.json").resolve()
    submission_id = packet["submissionId"]
    title_norm = normalize_title(record["name"])
    spec_id = record["build"].get("specializationId")
    new_hash = build_core_hash(record["build"])

    for entry in entries:
        path = Path(entry["path"]).resolve() if entry.get("path") else None
        is_target_file = overwrite and path == target_path
        if is_target_file:
            continue
        if overwrite and entry.get("shard") and entry.get("slug") == slug:
            continue
        if ignore_slugs and entry.get("slug") in ignore_slugs:
            continue
        existing_slug = entry.get("slug") or "(unknown)"
        if entry.get("submissionId") == submission_id:
            errors.append(f"duplicate submissionId {submission_id!r}: already approved as {existing_slug!r}.")
        if entry.get("name") is not None and normalize_title(entry["name"]) == title_norm and entry.get("specId") == spec_id:
            errors.append(f"duplicate title {record['name']!r} for this specialization: already approved as {existing_slug!r}.")
        if new_hash is not None and entry.get("buildHash") == new_hash:
            errors.append(f"duplicate build payload: an identical build is already approved as {existing_slug!r}.")
    # Deduplicate repeated messages (the shard and approved file can both mention a duplicate).
    seen: set[str] = set()
    unique = []
    for message in errors:
        if message not in seen:
            seen.add(message)
            unique.append(message)
    return unique


# ---------------------------------------------------------------------------
# Input loading
# ---------------------------------------------------------------------------
def fetch_issue(issue_number: int, repo: str) -> dict:
    cmd = ["gh", "issue", "view", str(issue_number), "--repo", repo, "--json", "title,body,author,url,state,labels"]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", check=False)
    except FileNotFoundError:
        raise RuntimeError("GitHub CLI (`gh`) was not found. Install it and authenticate, or use --packet / --body-file instead.")
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(f"`gh issue view {issue_number}` failed: {detail or 'unknown error'}")
    try:
        data = json.loads(proc.stdout)
    except ValueError as exc:
        raise RuntimeError(f"could not parse `gh issue view` output: {exc}")
    if not isinstance(data, dict) or not isinstance(data.get("body"), str):
        raise RuntimeError("`gh issue view` did not return an issue body.")
    return data


def read_packet_input(args: argparse.Namespace) -> tuple[dict, int, dict | None]:
    """Return (packet, packet_bytes, issue_meta). Raises ValueError/RuntimeError."""
    issue_meta: dict | None = None
    if args.packet:
        path = Path(args.packet)
        text = path.read_text(encoding="utf-8")
        packet = extract_packet(text)
    elif args.body_file:
        path = Path(args.body_file)
        text = path.read_text(encoding="utf-8")
        packet = extract_packet(text)
    else:
        issue = fetch_issue(args.issue, args.repo)
        text = issue.get("body") or ""
        packet = extract_packet(text)
        author = issue.get("author")
        author_login = author.get("login") if isinstance(author, dict) else (author if isinstance(author, str) else None)
        issue_meta = {
            "number": args.issue,
            "url": issue.get("url") if isinstance(issue.get("url"), str) else None,
            "author": author_login,
            "title": issue.get("title"),
        }
    packet_size = packet_compact_size(packet)
    if packet_size > PACKET_MAX_BYTES:
        raise ValueError(f"submission packet is too large ({packet_size} bytes; limit {PACKET_MAX_BYTES} bytes).")
    return packet, packet_size, issue_meta


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="approve_submission.py",
        description=(
            "Validate a Siralim Atlas submission packet and write the owner-approved input record "
            "to data/shared/approved/<slug>.json for pipeline/build_shared_library.py. "
            "Never commits, pushes, or rebuilds the public shard."
        ),
        epilog=(
            "After approving: npm run data && npm test, review the diff, commit the approved file and "
            "public/data/sharedBuilds.json, then open a PR and merge to deploy."
        ),
    )
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--packet", metavar="PATH", help="Path to a submission packet JSON file.")
    source.add_argument("--issue", type=int, metavar="N", help="GitHub issue number; read title/body/author/url with `gh issue view`.")
    source.add_argument("--body-file", metavar="PATH", help="Raw markdown issue body file (offline review; packet extracted from it).")
    parser.add_argument("--repo", default=DEFAULT_REPO, help=f"GitHub repository for --issue (default: {DEFAULT_REPO}).")
    parser.add_argument("--reviewer", default=DEFAULT_REVIEWER, help=f"Reviewer display name stored in the record (default: {DEFAULT_REVIEWER}).")
    parser.add_argument("--note", default=None, metavar="TEXT", help="Optional public reviewer note stored as reviewerNote.")
    parser.add_argument("--slug", default=None, help="Explicit lowercase kebab-case slug (default: derived from <spec> <title>).")
    parser.add_argument("--dry-run", action="store_true", help="Validate and print the planned record without writing files.")
    parser.add_argument("--force", action="store_true", help="Overwrite an existing approved file with the same slug (after re-review).")
    parser.add_argument("--data-dir", default=str(DATA_DIR), help=argparse.SUPPRESS)
    parser.add_argument("--approved-dir", default=str(APPROVED_DIR), help=argparse.SUPPRESS)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    try:
        packet, packet_size, issue_meta = read_packet_input(args)
    except (OSError, ValueError, RuntimeError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    data_dir = Path(args.data_dir)
    approved_dir = Path(args.approved_dir)
    try:
        atlas = AtlasData(data_dir)
    except (OSError, ValueError, KeyError) as exc:
        print(f"ERROR: could not load Atlas data from {data_dir}: {exc}", file=sys.stderr)
        return 2

    errors, warnings = validate_packet(packet, atlas, packet_size)

    reviewer_error = validate_reviewer(args.reviewer)
    if reviewer_error:
        errors.append(reviewer_error)
    note_error = validate_reviewer_note(args.note)
    if note_error:
        errors.append(note_error)

    # Print warnings before failing so the owner/reviewer sees them.
    for warning in warnings:
        print(f"WARN: {warning}")

    if errors:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
        print(f"Rejected: {len(errors)} validation error(s); no approved file written.", file=sys.stderr)
        return 1

    content = packet["content"]
    raw_build = content["build"]
    spec_id = raw_build.get("specializationId")
    spec = atlas.specs_by_id.get(spec_id) if isinstance(spec_id, str) else None
    spec_name = spec["name"] if spec else None
    title = content["title"].strip()

    entries, existing_slugs = load_existing_approvals(approved_dir, data_dir)
    slug, target_exists, slug_error = choose_slug(
        args.slug, title, spec_name, entries, existing_slugs, approved_dir, args.force
    )
    if slug_error or not slug:
        print(f"ERROR: {slug_error or 'could not determine slug'}", file=sys.stderr)
        print("Rejected: no approved file written.", file=sys.stderr)
        return 1

    overwrite = bool(target_exists and args.force)
    if target_exists and not args.force:
        # choose_slug already errors for explicit and auto slugs, kept as a guard.
        print(f"ERROR: approved record already exists at {approved_dir / (slug + '.json')}; use --force to overwrite.", file=sys.stderr)
        return 1

    now = datetime.now(timezone.utc)
    published_revision = next_published_revision(approved_dir, slug) if overwrite else 1
    existing_record: dict | None = None
    if overwrite:
        try:
            loaded_existing = json.loads((approved_dir / f"{slug}.json").read_text(encoding="utf-8"))
            if isinstance(loaded_existing, dict):
                existing_record = loaded_existing
        except (OSError, ValueError):
            existing_record = None
    revision_history = revision_history_with(existing_record, published_revision) if overwrite else None
    record = build_approved_record(
        packet, atlas, slug, args.reviewer, args.note, issue_meta, now,
        published_revision=published_revision, revision_history=revision_history or None,
    )

    shape_errors = validate_approved_record_shape(record, slug)
    if shape_errors:
        for error in shape_errors:
            print(f"ERROR: {error}", file=sys.stderr)
        print("Rejected: generated record failed schema checks; no approved file written.", file=sys.stderr)
        return 1

    duplicate_errors = check_duplicates(packet, record, entries, slug, overwrite, approved_dir)
    if duplicate_errors:
        for error in duplicate_errors:
            print(f"ERROR: {error}", file=sys.stderr)
        print("Rejected: duplicate submission; no approved file written.", file=sys.stderr)
        return 1

    target_path = approved_dir / f"{slug}.json"
    if args.dry_run:
        print(f"Dry run — packet {packet['submissionId']} is valid.")
        print(f"  slug: {slug}")
        print(f"  title: {record['name']}")
        print(f"  credit: {record['credit']}")
        print(f"  spec: {spec_name or 'Any spec'}")
        print(f"  stage: {record['stage']} · RD {record['rd'] if record['rd'] is not None else 'unstated'}")
        print(f"  warnings: {len(warnings)} (allowed, shown above)")
        print(f"  would write: {target_path}")
        print(json.dumps(record, ensure_ascii=False, indent=2))
        print("Dry run: no files written.")
        return 0

    approved_dir.mkdir(parents=True, exist_ok=True)
    target_path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    action = "Overwrote" if overwrite else "Wrote"
    print(f"{action} {target_path}")
    print(f"  id: shared:{slug} · submissionId: {packet['submissionId']}")
    print(f"  title: {record['name']} · credit: {record['credit']}")
    print(f"  spec: {spec_name or 'Any spec'} · stage: {record['stage']} · RD: {record['rd'] if record['rd'] is not None else 'unstated'}")
    print(f"  warnings: {len(warnings)} (allowed, shown above)")
    print("Next steps (nothing has been committed or pushed):")
    print(f"  1. Review data/shared/approved/{slug}.json and the warnings above.")
    print("  2. Run: npm run data    (rebuilds public/data/sharedBuilds.json via pipeline/build_shared_library.py)")
    print("  3. Run: npm test")
    print(f"  4. Commit data/shared/approved/{slug}.json and public/data/sharedBuilds.json, open a PR, and merge to deploy.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
