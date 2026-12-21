"""Validate the generated public/data shards. Exits non-zero on hard failures."""
from __future__ import annotations

import ipaddress
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
ERRORS: list[str] = []
WARNINGS: list[str] = []


def load(name: str):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def err(msg: str):
    ERRORS.append(msg)


def warn(msg: str):
    WARNINGS.append(msg)


meta = load("meta.json")
rules = load("rules.json")
creatures = load("creatures.json")
traits = load("traits.json")
materials = load("materials.json")
spells = load("spells.json")
specs = load("specs.json")
perks = load("perks.json")
relics = load("relics.json")
cards = load("cards.json")
artifact_mods = load("artifactMods.json")
gem_props = load("gemProps.json")
reference = load("reference.json")
shared_shard = load("sharedBuilds.json")
scenarios_shard = load("scenarios.json")

shards = {
    "creatures": creatures, "traits": traits, "materials": materials, "spells": spells, "specs": specs,
    "perks": perks, "relics": relics, "cards": cards, "artifactMods": artifact_mods, "gemProps": gem_props,
}
for name, arr in shards.items():
    ids = [x["id"] for x in arr]
    dupes = [k for k, v in Counter(ids).items() if v > 1]
    if dupes:
        err(f"{name}: duplicate ids {dupes[:5]}")
    if len(arr) != meta["counts"].get(name):
        err(f"{name}: count {len(arr)} != meta {meta['counts'].get(name)}")
    cov = meta["coverage"].get(name)
    if not cov:
        err(f"{name}: missing coverage")
        continue
    usage_kinds = {"traitSlot"} if name == "materials" else set()
    sourced = sum(
        1 for x in arr
        if any(c.get("confidence") != "unknown" and c.get("kind") not in usage_kinds for c in x.get("acquisition", x.get("unlock", [])))
    )
    unknown = len(arr) - sourced
    if (cov["total"], cov["sourced"], cov["unknownOnly"]) != (len(arr), sourced, unknown):
        err(f"{name}: coverage mismatch meta={cov} actual={(len(arr), sourced, unknown)}")

id_sets = {
    "creature": {c["id"] for c in creatures}, "trait": {t["id"] for t in traits}, "material": {m["id"] for m in materials},
    "spell": {s["id"] for s in spells}, "spec": {s["id"] for s in specs}, "perk": {p["id"] for p in perks},
    "relic": {r["id"] for r in relics}, "cardset": {c["id"] for c in cards}, "artmod": {a["id"] for a in artifact_mods},
    "gemprop": {g["id"] for g in gem_props},
}

for c in creatures:
    if c["traitId"] and c["traitId"] not in id_sets["trait"]:
        err(f"creature {c['name']}: traitId {c['traitId']} unresolved")
    if c["materialId"] and c["materialId"] not in id_sets["material"]:
        err(f"creature {c['name']}: materialId {c['materialId']} unresolved")
    if c["hasStats"] and not c["baseStats"]:
        err(f"creature {c['name']}: hasStats without baseStats")
    if not c["acquisition"]:
        err(f"creature {c['name']}: empty acquisition")
    if c["klass"] and c["klass"] not in ("Chaos", "Death", "Life", "Nature", "Sorcery"):
        err(f"creature {c['name']}: bad class {c['klass']}")

for t in traits:
    if t["materialId"] and t["materialId"] not in id_sets["material"]:
        err(f"trait {t['name']}: material unresolved")
    if not t["text"]:
        err(f"trait {t['name']}: empty text")
    if not t["acquisition"]:
        err(f"trait {t['name']}: empty acquisition")

for p in perks:
    if not p["specId"] or p["specId"] not in id_sets["spec"]:
        err(f"perk {p['name']}: specId unresolved ({p['specId']})")
    if p["ranks"] < 1 or p["costPerRank"] < 0:
        err(f"perk {p['name']}: invalid ranks/cost")
    if p["anointmentEligible"] and p["anointmentExcludedBy2_0"]:
        err(f"perk {p['name']}: anointmentEligible and excluded")

perk_ids = {p["id"] for p in perks}
for s in specs:
    if not s["perkIds"]:
        err(f"spec {s['name']}: no perks")
    for pid in s["perkIds"]:
        if pid not in perk_ids:
            err(f"spec {s['name']}: unknown perk {pid}")
if len(specs) != 43:
    err(f"specs: expected 43, got {len(specs)}")
if sum(1 for p in perks if p["specName"] == "Unassigned"):
    err("perks: unassigned perks remain")

for r in relics:
    ranks = [x["rank"] for x in r["ranks"]]
    if ranks != [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]:
        err(f"relic {r['name']}: unexpected ranks {ranks}")
for c in cards:
    if len(c["tiers"]) != 3:
        err(f"cardset {c['family']}: expected 3 tiers")
if len(relics) != 31:
    warn(f"relics: expected 31, got {len(relics)}")
if len(cards) != 155:
    warn(f"cards: expected 155, got {len(cards)}")
if len(artifact_mods) != 64:
    err(f"artifactMods: expected 64, got {len(artifact_mods)}")
if len(gem_props) != 28:
    err(f"gemProps: expected 28, got {len(gem_props)}")

# Evidence consistency + text hygiene across every claim/record
allowed_conf = {"verified", "official", "community", "unknown"}
allowed_evidence = {s["id"] for s in rules["sourceRegistry"]} | {"none"}

def check_claims(owner: str, claims: list[dict]):
    for c in claims:
        if c.get("confidence") not in allowed_conf:
            err(f"{owner}: bad confidence {c.get('confidence')}")
        if c.get("evidence") not in allowed_evidence:
            err(f"{owner}: unknown evidence id {c.get('evidence')}")
        if c.get("confidence") == "unknown" and c.get("evidence") != "none":
            err(f"{owner}: unknown confidence must use evidence=none")
        if c.get("confidence") != "unknown" and c.get("evidence") == "none":
            err(f"{owner}: non-unknown claim has no evidence")
        if not c.get("label"):
            err(f"{owner}: claim without label")


for name, arr in shards.items():
    for x in arr:
        check_claims(f"{name}:{x.get('name', x['id'])}", x.get("acquisition", x.get("unlock", [])))

TOKEN_RE = re.compile(r"\{[^{}]+\}|\[[a-z_]+(?:,[0-9]+)?\]")
for name, arr in shards.items():
    for x in arr:
        for field in ("name", "text", "description", "unlockText"):
            v = x.get(field) or ""
            if "\ufffd" in v:
                err(f"{name}:{x.get('name')}: replacement character in {field}")
            if TOKEN_RE.search(v):
                err(f"{name}:{x.get('name')}: unresolved markup in {field}: {TOKEN_RE.search(v).group(0)}")

# Source claims sanity: JSON has no NaN, rule costs sum correctly
tier_costs = {1: rules["artifactCosts"]["craft"]}
running = rules["artifactCosts"]["craft"]
for row in rules["artifactCosts"]["tierUpgrade"]:
    running += row["cost"]
    tier_costs[row["to"]] = running
if tier_costs[50] != rules["artifactCosts"]["cumulativeTo50"]:
    err(f"artifactCosts: tier 50 total {tier_costs[50]} != {rules['artifactCosts']['cumulativeTo50']}")
if tier_costs[50] + rules["artifactCosts"]["extraUpgrade"] != rules["artifactCosts"]["cumulativeAll"]:
    err("artifactCosts: cumulativeAll mismatch")
if len(rules["artifactCosts"]["tierUpgrade"]) != 49:
    err("artifactCosts: expected 49 tier upgrades")

# ---------------------------------------------------------------------------
# Shared builds library shard (public/data/sharedBuilds.json)
# Owner-approved public records only; empty is valid.
# ---------------------------------------------------------------------------
SHARED_SCHEMA_VERSION = 1
SHARED_REVIEW_POLICY = "owner-approved-shared-builds"
SHARED_STAGES = ("story", "post-story", "gotg", "guilds", "unknown")
SHARED_STAGE_LABELS = {
    "story": "Story · RD 1–64",
    "post-story": "Post-story · RD 65+",
    "gotg": "Gate of the Gods · RD 240+",
    "guilds": "Guilds · RD 415+",
    "unknown": "Stage not stated",
}
SHARED_LICENSES = {"cc-by-4.0"}
SHARED_TITLE_MIN, SHARED_TITLE_MAX = 3, 70
SHARED_CREDIT_MIN, SHARED_CREDIT_MAX = 2, 60
SHARED_SUMMARY_MIN, SHARED_SUMMARY_MAX = 20, 160
SHARED_STRATEGY_MIN, SHARED_STRATEGY_MAX = 80, 4000
SHARED_OPTIONAL_STRATEGY_MAX = 4000
SHARED_RD_MIN, SHARED_RD_MAX = 1, 600
SHARED_TAGS_MAX = 4
SHARED_URL_MAX = 500
SHARED_BUILD_NAME_MAX = 120
SHARED_NOTES_MAX = 2000
SHARED_SLOT_NOTES_MAX = 500
SHARED_ID_MAX = 120
SHARED_MAX_REVIEWER = 60
SHARED_MAX_REVIEWER_NOTE = 1000
SHARED_MAX_PROVENANCE_NOTE = 500
SHARED_MAX_CONTENT_WARNINGS = 10
SHARED_CONTENT_WARNING_MAX = 200
SHARED_MAX_ISO_LEN = 40
SHARED_SUBMISSION_TAGS = (
    "beginner-friendly", "budget", "no-relics", "endgame", "boss-killer", "speed-farm",
    "auto-battler", "tanky", "glass-cannon", "combo", "low-apm", "high-apm", "realm-push",
    "experimental", "thematic",
)
SHARED_TAGS_SET = set(SHARED_SUBMISSION_TAGS)
SHARED_REQUIRED_FIELDS = {
    "id", "slug", "name", "buildName", "specId", "specName", "anySpec", "stage", "stageLabel",
    "rd", "experimental", "tags", "author", "credit", "description", "license", "reviewer",
    "reviewedAt", "approvedAt", "publishedRevision", "provenanceNote", "build", "extras",
}
SHARED_OPTIONAL_FIELDS = {
    "submissionId", "whenToUse", "mandatory", "gate", "weakness", "setup", "anointNotes",
    "relicNotes", "contentWarnings", "reviewerNote", "sourceUrl", "plannerUrl",
}
SHARED_FIELDS = SHARED_REQUIRED_FIELDS | SHARED_OPTIONAL_FIELDS
SHARED_STRATEGY_FIELDS = ("whenToUse", "mandatory", "gate", "weakness", "setup", "anointNotes", "relicNotes")
SHARED_BUILD_FIELDS = {
    "id", "name", "createdAt", "updatedAt", "dataVersion", "notes", "specializationId", "party",
    "perkRanks", "anointments", "ascensionAllSpecs", "relics", "cardTargets", "guildTargets",
}
SHARED_SLOT_FIELDS = {"id", "creatureId", "fusionId", "artifact", "artifactTraitId", "nether", "gems", "notes"}
SHARED_ARTIFACT_FIELDS = {"typeId", "tier", "extraUpgrade", "statSlots", "trickSlots", "spellSlotId"}
SHARED_NETHER_FIELDS = {"enabled", "rarity", "traitIds", "spellIds", "extraGemSlots", "note"}
SHARED_GEM_FIELDS = {"spellId", "tier", "propertyIds"}
SHARED_RELIC_FIELDS = {"id", "relicId", "bearer", "rank"}
SHARED_EXTRAS_FIELDS = {
    "fusionCount", "anointmentCount", "relicCount", "netherTraitCount", "artifactTraitCount",
    "creatureCount", "missing",
}
SHARED_MISSING_VALUES = {"Artifacts", "Spell Gems", "Specialization perks", "Cards"}
SHARED_FORBIDDEN_RE = re.compile(
    r"rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium",
    re.I,
)
SHARED_LEGACY_RE = re.compile(r"originCommunityId|communityBuilds|build_community_library|data/community|community:")
SHARED_EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
SHARED_HTML_TAG_RE = re.compile(r"<\s*/?\s*[a-zA-Z!?][^>]*>")
SHARED_SCRIPT_TEXT_RE = re.compile(r"\b(?:javascript|vbscript)\s*:", re.I)
SHARED_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def shared_is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def shared_parse_iso(value):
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


def shared_nonempty_str(v) -> bool:
    return isinstance(v, str) and bool(v.strip())


def shared_normalize_text(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n").strip()


def shared_text_problem(text: str) -> str | None:
    if SHARED_CONTROL_RE.search(text):
        return "contains unsupported control characters"
    if SHARED_HTML_TAG_RE.search(text) or SHARED_SCRIPT_TEXT_RE.search(text):
        return "contains HTML or script markup; plain text only"
    if SHARED_EMAIL_RE.search(text):
        return "contains an email address; remove personal contact details"
    return None


def check_shared_public_text(owner: str, label: str, value, *, min_len: int = 0, max_len: int,
                             single_line: bool = False, required: bool = True) -> str:
    if not isinstance(value, str):
        err(f"sharedBuilds:{owner}: {label} must be a string")
        return ""
    text = shared_normalize_text(value)
    if not text:
        if required:
            err(f"sharedBuilds:{owner}: {label} is required")
        return ""
    if single_line and "\n" in text:
        err(f"sharedBuilds:{owner}: {label} must be a single line")
    n = len(text)
    if n < min_len:
        err(f"sharedBuilds:{owner}: {label} must be at least {min_len} characters (currently {n})")
    elif n > max_len:
        err(f"sharedBuilds:{owner}: {label} must be at most {max_len} characters (currently {n})")
    problem = shared_text_problem(text)
    if problem:
        err(f"sharedBuilds:{owner}: {label} {problem}")
    return text


def shared_prop_slots_for_tier(tier: int) -> int:
    if tier >= 15:
        return 3
    if tier >= 10:
        return 2
    if tier >= 5:
        return 1
    return 0


def check_shared_url(owner: str, field: str, url, *, planner: bool):
    if url is None:
        return
    if not isinstance(url, str) or not url.strip():
        err(f"sharedBuilds:{owner}: {field} must be a non-empty https URL or null")
        return
    url = url.strip()
    if len(url) > SHARED_URL_MAX:
        err(f"sharedBuilds:{owner}: {field} must be at most {SHARED_URL_MAX} characters")
        return
    problem = shared_text_problem(url)
    if problem:
        err(f"sharedBuilds:{owner}: {field} {problem}")
        return
    parsed = urlparse(url)
    if parsed.scheme != "https":
        err(f"sharedBuilds:{owner}: {field} must use https")
    if parsed.username or parsed.password:
        err(f"sharedBuilds:{owner}: {field} must not contain credentials")
    host = (parsed.hostname or "").lower()
    if not host:
        err(f"sharedBuilds:{owner}: {field} missing host")
        return
    if (
        host == "localhost"
        or host.endswith(".localhost")
        or host.endswith(".local")
        or host.endswith(".internal")
    ):
        err(f"sharedBuilds:{owner}: {field} must be a public host")
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
        if not ip.is_global:
            err(f"sharedBuilds:{owner}: {field} must be a public host")
    except ValueError:
        if "." not in host:
            err(f"sharedBuilds:{owner}: {field} must be a public host")
    if SHARED_FORBIDDEN_RE.search(url):
        err(f"sharedBuilds:{owner}: {field} references a forbidden provider")
    if planner:
        if host != "berated-bert.github.io" or not (
            parsed.path == "/siralim-planner" or parsed.path.startswith("/siralim-planner/")
        ):
            err(f"sharedBuilds:{owner}: {field} must be a berated-bert.github.io/siralim-planner/ link")


shared_spec_by_id = {s["id"]: s for s in specs}
shared_perk_by_id = {p["id"]: p for p in perks}
shared_relic_by_id = {r["id"]: r for r in relics}
shared_card_by_id = {c["id"]: c for c in cards}
shared_guild_ids = {g["id"] for g in reference.get("guilds", [])}
shared_creature_ids = {c["id"] for c in creatures}
shared_trait_ids = {t["id"] for t in traits}
shared_spell_ids = {s["id"] for s in spells}
shared_gem_prop_ids = {g["id"] for g in gem_props}
shared_art_mod_by_id = {m["id"]: m for m in artifact_mods}
shared_artifact_type_ids = {t["id"] for t in rules["artifactTypes"]}
shared_max_tier = rules["artifactRules"]["maxTier"]
shared_slot_rules = rules["artifactSlots"]
shared_stat_tiers = [s["tier"] for s in shared_slot_rules if s.get("type") == "stat"]
shared_trick_tiers = [s["tier"] for s in shared_slot_rules if s.get("type") == "trick"]
shared_trait_tier = next((s["tier"] for s in shared_slot_rules if s.get("type") == "trait"), 15)
shared_spell_tier = next((s["tier"] for s in shared_slot_rules if s.get("type") == "spell"), 50)
shared_nether_tier = next((s["tier"] for s in shared_slot_rules if s.get("type") == "nether"), 50)
shared_nether_needs_extra = next(
    (bool(s.get("requiresExtraUpgrade")) for s in shared_slot_rules if s.get("type") == "nether"), True
)
shared_default_gem_slots = rules["spellGemRules"]["defaultSlots"]
shared_max_gem_tier = rules["spellGemRules"]["maxTier"]
shared_max_nether_traits = rules["netherStoneRules"]["maxTraits"]
shared_max_nether_spells = rules["netherStoneRules"]["maxSpells"]
shared_max_nether_extra_gems = rules["netherStoneRules"].get("estimatedMaxSpellSlots", 8)
shared_anoint_base_cap = rules["anointmentRules"]["baseCap"]
shared_royal_rules = rules["anointmentRules"].get("royal", {})
shared_highborn = next(
    (p for p in perks if p.get("specName") == "Royal" and p.get("name") == "Highborn"), None
)
shared_master_of_all = next(
    (p for p in perks if p.get("specName") == "Royal" and p.get("name") == "Master of All"), None
)


def shared_anointment_cap(spec_id, perk_ranks: dict, ascension_all: bool) -> int:
    cap = shared_anoint_base_cap
    spec = shared_spec_by_id.get(spec_id) if spec_id else None
    if spec and spec.get("name") == "Royal":
        if shared_highborn and perk_ranks.get(shared_highborn["id"], 0) > 0:
            cap += shared_royal_rules.get(
                "highbornAscensionExtra" if ascension_all else "highbornExtra", 0
            )
        if shared_master_of_all and perk_ranks.get(shared_master_of_all["id"], 0) > 0:
            cap += shared_royal_rules.get("masterOfAllExtra", 0)
    return cap


def validate_shared_build(owner: str, slug: str, build, record_extras):
    """Validate a canonical approved Build and return its recomputed extras (or None)."""
    if not isinstance(build, dict):
        err(f"sharedBuilds:{owner}: build must be an object")
        return None
    extra_keys = set(build.keys()) - SHARED_BUILD_FIELDS
    if extra_keys:
        err(f"sharedBuilds:{owner}: build unexpected keys {sorted(extra_keys)}")
    missing_keys = SHARED_BUILD_FIELDS - set(build.keys())
    if missing_keys:
        err(f"sharedBuilds:{owner}: build missing keys {sorted(missing_keys)}")
        return None
    if build.get("id") != f"shared-{slug}":
        err(f"sharedBuilds:{owner}: build.id must be shared-{slug}")
    if not shared_nonempty_str(build.get("name")):
        err(f"sharedBuilds:{owner}: build.name empty")
    for field in ("createdAt", "updatedAt"):
        raw_date = build.get(field)
        if (
            not isinstance(raw_date, str)
            or len(raw_date.strip()) > SHARED_MAX_ISO_LEN
            or shared_parse_iso(raw_date) is None
        ):
            err(f"sharedBuilds:{owner}: build.{field} must be ISO (at most {SHARED_MAX_ISO_LEN} characters)")
    if build.get("dataVersion") != meta.get("snapshot"):
        err(f"sharedBuilds:{owner}: build.dataVersion {build.get('dataVersion')!r} != snapshot {meta.get('snapshot')!r}")
    check_shared_public_text(f"{owner} build", "notes", build.get("notes"), min_len=1,
                             max_len=SHARED_NOTES_MAX, required=True)
    spec_id = build.get("specializationId")
    if spec_id is not None and spec_id not in shared_spec_by_id:
        err(f"sharedBuilds:{owner}: build.specializationId unresolved {spec_id!r}")

    party = build.get("party")
    if not isinstance(party, list) or len(party) != 6:
        err(f"sharedBuilds:{owner}: build.party must have exactly 6 slots")
        party = []
    for i, slot in enumerate(party):
        slot_owner = f"{owner}: party[{i + 1}]"
        if not isinstance(slot, dict):
            err(f"sharedBuilds:{slot_owner}: slot must be an object")
            continue
        extra = set(slot.keys()) - SHARED_SLOT_FIELDS
        if extra:
            err(f"sharedBuilds:{slot_owner}: unexpected keys {sorted(extra)}")
        missing = SHARED_SLOT_FIELDS - set(slot.keys())
        if missing:
            err(f"sharedBuilds:{slot_owner}: missing keys {sorted(missing)}")
            continue
        if slot.get("id") != f"ssl-{slug}-{i + 1}":
            err(f"sharedBuilds:{slot_owner}: id must be ssl-{slug}-{i + 1}")
        cid = slot.get("creatureId")
        if cid not in shared_creature_ids:
            err(f"sharedBuilds:{slot_owner}: unresolved creatureId {cid!r}")
        fusion = slot.get("fusionId")
        if fusion is not None and fusion not in shared_creature_ids:
            err(f"sharedBuilds:{slot_owner}: unresolved fusionId {fusion!r}")
        trait_id = slot.get("artifactTraitId")
        if trait_id is not None and trait_id not in shared_trait_ids:
            err(f"sharedBuilds:{slot_owner}: unresolved artifactTraitId {trait_id!r}")

        artifact = slot.get("artifact")
        tier = 1
        extra_upgrade = False
        trick_slots = []
        if not isinstance(artifact, dict):
            err(f"sharedBuilds:{slot_owner}: artifact must be an object")
        else:
            extra = set(artifact.keys()) - SHARED_ARTIFACT_FIELDS
            if extra:
                err(f"sharedBuilds:{slot_owner}: artifact unexpected keys {sorted(extra)}")
            missing = SHARED_ARTIFACT_FIELDS - set(artifact.keys())
            if missing:
                err(f"sharedBuilds:{slot_owner}: artifact missing keys {sorted(missing)}")
            type_id = artifact.get("typeId")
            if type_id is not None and type_id not in shared_artifact_type_ids:
                err(f"sharedBuilds:{slot_owner}: artifact.typeId unresolved {type_id!r}")
            tier = artifact.get("tier")
            if not shared_is_int(tier) or not (1 <= tier <= shared_max_tier):
                err(f"sharedBuilds:{slot_owner}: artifact.tier must be 1..{shared_max_tier}")
                tier = 1
            extra_upgrade = artifact.get("extraUpgrade")
            if not isinstance(extra_upgrade, bool):
                err(f"sharedBuilds:{slot_owner}: artifact.extraUpgrade must be bool")
                extra_upgrade = False
            if extra_upgrade and tier < shared_max_tier:
                err(f"sharedBuilds:{slot_owner}: artifact.extraUpgrade requires tier {shared_max_tier}")
            stat_slots = artifact.get("statSlots")
            if not isinstance(stat_slots, list) or len(stat_slots) != len(shared_stat_tiers):
                err(f"sharedBuilds:{slot_owner}: artifact.statSlots must have {len(shared_stat_tiers)} entries")
                stat_slots = []
            for si, mod_id in enumerate(stat_slots):
                if mod_id is None:
                    continue
                if mod_id not in shared_art_mod_by_id:
                    err(f"sharedBuilds:{slot_owner}: statSlots[{si + 1}] unresolved {mod_id!r}")
                    continue
                if shared_art_mod_by_id[mod_id].get("category") != "stat":
                    err(f"sharedBuilds:{slot_owner}: statSlots[{si + 1}] is not a stat material")
                if si < len(shared_stat_tiers) and tier < shared_stat_tiers[si]:
                    err(f"sharedBuilds:{slot_owner}: statSlots[{si + 1}] locked until tier {shared_stat_tiers[si]}")
            trick_slots = artifact.get("trickSlots")
            if not isinstance(trick_slots, list) or len(trick_slots) != len(shared_trick_tiers):
                err(f"sharedBuilds:{slot_owner}: artifact.trickSlots must have {len(shared_trick_tiers)} entries")
                trick_slots = []
            for ti, mod_id in enumerate(trick_slots):
                if mod_id is None:
                    continue
                if mod_id not in shared_art_mod_by_id:
                    err(f"sharedBuilds:{slot_owner}: trickSlots[{ti + 1}] unresolved {mod_id!r}")
                    continue
                if shared_art_mod_by_id[mod_id].get("category") != "trick":
                    err(f"sharedBuilds:{slot_owner}: trickSlots[{ti + 1}] is not a trick material")
                if ti < len(shared_trick_tiers) and tier < shared_trick_tiers[ti]:
                    err(f"sharedBuilds:{slot_owner}: trickSlots[{ti + 1}] locked until tier {shared_trick_tiers[ti]}")
            spell_slot_id = artifact.get("spellSlotId")
            if spell_slot_id is not None:
                if spell_slot_id not in shared_spell_ids:
                    err(f"sharedBuilds:{slot_owner}: artifact.spellSlotId unresolved {spell_slot_id!r}")
                if isinstance(tier, int) and tier < shared_spell_tier:
                    err(f"sharedBuilds:{slot_owner}: artifact.spellSlotId locked until tier {shared_spell_tier}")
        if trait_id and isinstance(tier, int) and tier < shared_trait_tier:
            err(f"sharedBuilds:{slot_owner}: artifactTraitId locked until tier {shared_trait_tier}")

        nether = slot.get("nether")
        nether_enabled = False
        nether_extra_slots = 0
        if not isinstance(nether, dict):
            err(f"sharedBuilds:{slot_owner}: nether must be an object")
        else:
            extra = set(nether.keys()) - SHARED_NETHER_FIELDS
            if extra:
                err(f"sharedBuilds:{slot_owner}: nether unexpected keys {sorted(extra)}")
            missing = SHARED_NETHER_FIELDS - set(nether.keys())
            if missing:
                err(f"sharedBuilds:{slot_owner}: nether missing keys {sorted(missing)}")
            nether_enabled = nether.get("enabled")
            if not isinstance(nether_enabled, bool):
                err(f"sharedBuilds:{slot_owner}: nether.enabled must be bool")
                nether_enabled = False
            rarity = nether.get("rarity")
            if not shared_is_int(rarity) or rarity < 0:
                err(f"sharedBuilds:{slot_owner}: nether.rarity must be >= 0")
            nether_trait_ids = nether.get("traitIds")
            if not isinstance(nether_trait_ids, list) or len(nether_trait_ids) != shared_max_nether_traits:
                err(f"sharedBuilds:{slot_owner}: nether.traitIds must have {shared_max_nether_traits} entries")
                nether_trait_ids = []
            for ni, nid in enumerate(nether_trait_ids):
                if nid is not None and nid not in shared_trait_ids:
                    err(f"sharedBuilds:{slot_owner}: nether.traitIds[{ni + 1}] unresolved {nid!r}")
            nether_spell_ids = nether.get("spellIds")
            if not isinstance(nether_spell_ids, list) or len(nether_spell_ids) != shared_max_nether_spells:
                err(f"sharedBuilds:{slot_owner}: nether.spellIds must have {shared_max_nether_spells} entries")
                nether_spell_ids = []
            for ni, nid in enumerate(nether_spell_ids):
                if nid is not None and nid not in shared_spell_ids:
                    err(f"sharedBuilds:{slot_owner}: nether.spellIds[{ni + 1}] unresolved {nid!r}")
            nether_extra_slots = nether.get("extraGemSlots")
            if not shared_is_int(nether_extra_slots) or not (0 <= nether_extra_slots <= shared_max_nether_extra_gems):
                err(f"sharedBuilds:{slot_owner}: nether.extraGemSlots must be 0..{shared_max_nether_extra_gems}")
                nether_extra_slots = 0
            check_shared_public_text(slot_owner, "nether.note", nether.get("note"), min_len=0,
                                     max_len=SHARED_SLOT_NOTES_MAX, required=False)
            nether_has_content = (
                any(x for x in nether_trait_ids) or any(x for x in nether_spell_ids) or nether_extra_slots > 0
            )
            if (nether_enabled or nether_has_content) and not (
                tier == shared_nether_tier and (extra_upgrade or not shared_nether_needs_extra)
            ):
                err(f"sharedBuilds:{slot_owner}: Nether Stone requires artifact tier {shared_nether_tier} plus extra upgrade")

        gems = slot.get("gems")
        allowed_gems = shared_default_gem_slots
        if isinstance(trick_slots, list):
            for mod_id in trick_slots:
                if mod_id and shared_art_mod_by_id.get(mod_id, {}).get("key") == "SPELLGEMSLOTS":
                    allowed_gems += 1
        if nether_enabled:
            allowed_gems += nether_extra_slots
        if not isinstance(gems, list):
            err(f"sharedBuilds:{slot_owner}: gems must be a list")
        else:
            if len(gems) > allowed_gems:
                err(f"sharedBuilds:{slot_owner}: {len(gems)} gems exceeds {allowed_gems} slots")
            if len(gems) < shared_default_gem_slots:
                err(f"sharedBuilds:{slot_owner}: gems must include at least {shared_default_gem_slots} slots")
            for gi, gem in enumerate(gems):
                gem_owner = f"{slot_owner}: gems[{gi + 1}]"
                if not isinstance(gem, dict):
                    err(f"sharedBuilds:{gem_owner}: gem must be an object")
                    continue
                extra = set(gem.keys()) - SHARED_GEM_FIELDS
                if extra:
                    err(f"sharedBuilds:{gem_owner}: unexpected keys {sorted(extra)}")
                missing = SHARED_GEM_FIELDS - set(gem.keys())
                if missing:
                    err(f"sharedBuilds:{gem_owner}: missing keys {sorted(missing)}")
                    continue
                spell_id = gem.get("spellId")
                if spell_id is not None and spell_id not in shared_spell_ids:
                    err(f"sharedBuilds:{gem_owner}: unresolved spellId {spell_id!r}")
                gem_tier = gem.get("tier")
                if not shared_is_int(gem_tier) or not (1 <= gem_tier <= shared_max_gem_tier):
                    err(f"sharedBuilds:{gem_owner}: tier must be 1..{shared_max_gem_tier}")
                    gem_tier = 1
                props = gem.get("propertyIds")
                if not isinstance(props, list) or len(props) != 3:
                    err(f"sharedBuilds:{gem_owner}: propertyIds must have 3 entries")
                    props = []
                seen_props = set()
                filled = 0
                for pi, prop_id in enumerate(props):
                    if prop_id is None:
                        continue
                    if prop_id not in shared_gem_prop_ids:
                        err(f"sharedBuilds:{gem_owner}: propertyIds[{pi + 1}] unresolved {prop_id!r}")
                        continue
                    if prop_id in seen_props:
                        err(f"sharedBuilds:{gem_owner}: duplicate property {prop_id}")
                    seen_props.add(prop_id)
                    filled += 1
                if filled > shared_prop_slots_for_tier(gem_tier):
                    err(f"sharedBuilds:{gem_owner}: tier {gem_tier} allows {shared_prop_slots_for_tier(gem_tier)} properties")
        check_shared_public_text(slot_owner, "notes", slot.get("notes"), min_len=0,
                                 max_len=SHARED_SLOT_NOTES_MAX, required=False)

    perk_ranks = build.get("perkRanks")
    if not isinstance(perk_ranks, dict):
        err(f"sharedBuilds:{owner}: build.perkRanks must be an object")
        perk_ranks = {}
    else:
        for pid, rank in perk_ranks.items():
            if pid not in shared_perk_by_id:
                err(f"sharedBuilds:{owner}: perkRanks unresolved perk {pid!r}")
                continue
            if not shared_is_int(rank) or not (0 <= rank <= shared_perk_by_id[pid]["ranks"]):
                err(f"sharedBuilds:{owner}: perkRanks[{pid}] out of range 0..{shared_perk_by_id[pid]['ranks']}")

    anointments = build.get("anointments")
    if not isinstance(anointments, list) or any(not isinstance(x, str) for x in anointments):
        err(f"sharedBuilds:{owner}: build.anointments must be a list of perk ids")
        anointments = []
    else:
        seen_anoints = set()
        for pid in anointments:
            if pid not in shared_perk_by_id:
                err(f"sharedBuilds:{owner}: anointments unknown perk {pid!r}")
                continue
            if pid in seen_anoints:
                err(f"sharedBuilds:{owner}: anointments duplicate {pid}")
            seen_anoints.add(pid)
            if not shared_perk_by_id[pid].get("anointmentEligible"):
                err(f"sharedBuilds:{owner}: anointments ineligible perk {pid!r}")
    ascension_all = build.get("ascensionAllSpecs")
    if not isinstance(ascension_all, bool):
        err(f"sharedBuilds:{owner}: ascensionAllSpecs must be bool")
        ascension_all = False
    cap = shared_anointment_cap(spec_id, perk_ranks if isinstance(perk_ranks, dict) else {}, ascension_all)
    if isinstance(anointments, list) and len(anointments) > cap:
        err(f"sharedBuilds:{owner}: {len(anointments)} anointments exceed cap {cap}")

    relics = build.get("relics")
    seen_relic_ids = set()
    seen_bearers = set()
    relics_ok = True
    if not isinstance(relics, list):
        err(f"sharedBuilds:{owner}: build.relics must be a list")
        relics = []
        relics_ok = False
    else:
        for i, relic in enumerate(relics):
            rel_owner = f"{owner}: relics[{i + 1}]"
            if not isinstance(relic, dict):
                err(f"sharedBuilds:{rel_owner}: relic must be an object")
                relics_ok = False
                continue
            extra = set(relic.keys()) - SHARED_RELIC_FIELDS
            if extra:
                err(f"sharedBuilds:{rel_owner}: unexpected keys {sorted(extra)}")
                relics_ok = False
            missing = SHARED_RELIC_FIELDS - set(relic.keys())
            if missing:
                err(f"sharedBuilds:{rel_owner}: missing keys {sorted(missing)}")
                relics_ok = False
                continue
            if relic.get("id") != f"srl-{slug}-{i + 1}":
                err(f"sharedBuilds:{rel_owner}: id must be srl-{slug}-{i + 1}")
            rid = relic.get("relicId")
            if rid is not None:
                if rid not in shared_relic_by_id:
                    err(f"sharedBuilds:{rel_owner}: unresolved relicId {rid!r}")
                if rid in seen_relic_ids:
                    err(f"sharedBuilds:{rel_owner}: duplicate relicId {rid!r}")
                seen_relic_ids.add(rid)
            bearer = relic.get("bearer")
            if bearer is not None:
                if not shared_is_int(bearer) or not (0 <= bearer <= 5):
                    err(f"sharedBuilds:{rel_owner}: bearer must be null or 0..5")
                else:
                    if bearer in seen_bearers:
                        err(f"sharedBuilds:{rel_owner}: duplicate bearer slot {bearer}")
                    seen_bearers.add(bearer)
            rank = relic.get("rank")
            if not shared_is_int(rank) or not (1 <= rank <= 100):
                err(f"sharedBuilds:{rel_owner}: rank must be 1..100")

    card_targets = build.get("cardTargets")
    if not isinstance(card_targets, dict):
        err(f"sharedBuilds:{owner}: build.cardTargets must be an object")
        card_targets = {}
    else:
        for cid, target in card_targets.items():
            if cid not in shared_card_by_id:
                err(f"sharedBuilds:{owner}: cardTargets unresolved card set {cid!r}")
                continue
            max_tier = len(shared_card_by_id[cid].get("tiers", [])) or 3
            if not shared_is_int(target) or not (0 <= target <= max_tier):
                err(f"sharedBuilds:{owner}: cardTargets[{cid}] out of range 0..{max_tier}")

    guild_targets = build.get("guildTargets")
    if not isinstance(guild_targets, dict):
        err(f"sharedBuilds:{owner}: build.guildTargets must be an object")
        guild_targets = {}
    else:
        for gid, rank in guild_targets.items():
            if gid not in shared_guild_ids:
                err(f"sharedBuilds:{owner}: guildTargets unresolved guild {gid!r}")
            if not shared_is_int(rank) or not (0 <= rank <= 50):
                err(f"sharedBuilds:{owner}: guildTargets[{gid}] out of range 0..50")

    if not isinstance(record_extras, dict):
        err(f"sharedBuilds:{owner}: extras must be an object")
        return None
    extra = set(record_extras.keys()) - SHARED_EXTRAS_FIELDS
    if extra:
        err(f"sharedBuilds:{owner}: extras unexpected keys {sorted(extra)}")
    missing = SHARED_EXTRAS_FIELDS - set(record_extras.keys())
    if missing:
        err(f"sharedBuilds:{owner}: extras missing keys {sorted(missing)}")
        return None
    for field in SHARED_EXTRAS_FIELDS - {"missing"}:
        if not shared_is_int(record_extras.get(field)) or record_extras.get(field) < 0:
            err(f"sharedBuilds:{owner}: extras.{field} must be a non-negative integer")
    missing_list = record_extras.get("missing")
    if not isinstance(missing_list, list) or any(not isinstance(x, str) or x not in SHARED_MISSING_VALUES for x in missing_list):
        err(f"sharedBuilds:{owner}: extras.missing must be a list of known missing-piece labels")
        missing_list = []

    if party and len(party) == 6 and all(isinstance(s, dict) and isinstance(s.get("artifact"), dict) and isinstance(s.get("nether"), dict) and isinstance(s.get("gems"), list) for s in party):
        fusion_count = sum(1 for s in party if s.get("fusionId"))
        nether_trait_count = sum(
            1 for s in party for t in (s.get("nether", {}).get("traitIds") or []) if t
        )
        artifact_trait_count = sum(1 for s in party if s.get("artifactTraitId"))
        creature_count = sum(1 for s in party if s.get("creatureId"))
        relic_count = sum(1 for r in relics if isinstance(r, dict) and r.get("relicId"))
        has_artifact = any(
            s["artifact"].get("typeId")
            or (isinstance(s["artifact"].get("tier"), int) and s["artifact"].get("tier", 1) > 1)
            or s["artifact"].get("extraUpgrade")
            or s["artifact"].get("spellSlotId")
            or any(s["artifact"].get("statSlots") or [])
            or any(s["artifact"].get("trickSlots") or [])
            or s.get("artifactTraitId")
            for s in party
        )
        has_gems = any(g.get("spellId") for s in party for g in s["gems"] if isinstance(g, dict))
        expected_missing = []
        if not has_artifact:
            expected_missing.append("Artifacts")
        if not has_gems:
            expected_missing.append("Spell Gems")
        if not perk_ranks:
            expected_missing.append("Specialization perks")
        if not any(card_targets.values()):
            expected_missing.append("Cards")
        expected = {
            "fusionCount": fusion_count,
            "anointmentCount": len(anointments) if isinstance(anointments, list) else 0,
            "relicCount": relic_count,
            "netherTraitCount": nether_trait_count,
            "artifactTraitCount": artifact_trait_count,
            "creatureCount": creature_count,
            "missing": expected_missing,
        }
        if record_extras != expected:
            err(f"sharedBuilds:{owner}: extras {record_extras!r} mismatch recomputed {expected!r}")
        return expected
    return None


# Shared shard shape + meta ledger checks
sb_meta_ok = True
sb_builds = []
if not isinstance(shared_shard, dict):
    err("sharedBuilds: top-level must be an object")
    sb_meta_ok = False
else:
    extra = set(shared_shard.keys()) - {"meta", "builds"}
    if extra:
        err(f"sharedBuilds: unexpected top-level keys {sorted(extra)}")
    sb_meta = shared_shard.get("meta")
    if not isinstance(sb_meta, dict):
        err("sharedBuilds: missing meta object")
        sb_meta = {}
        sb_meta_ok = False
    else:
        extra = set(sb_meta.keys()) - {"schemaVersion", "generatedAt", "count", "reviewPolicy", "note"}
        if extra:
            err(f"sharedBuilds: unexpected meta keys {sorted(extra)}")
            sb_meta_ok = False
        missing = {"schemaVersion", "generatedAt", "count", "reviewPolicy", "note"} - set(sb_meta.keys())
        if missing:
            err(f"sharedBuilds: meta missing keys {sorted(missing)}")
            sb_meta_ok = False
        if sb_meta.get("schemaVersion") != SHARED_SCHEMA_VERSION:
            err(f"sharedBuilds: schemaVersion {sb_meta.get('schemaVersion')!r} != {SHARED_SCHEMA_VERSION}")
            sb_meta_ok = False
        if sb_meta.get("reviewPolicy") != SHARED_REVIEW_POLICY:
            err(f"sharedBuilds: reviewPolicy {sb_meta.get('reviewPolicy')!r} != {SHARED_REVIEW_POLICY!r}")
            sb_meta_ok = False
        if not shared_nonempty_str(sb_meta.get("note")):
            err("sharedBuilds: meta.note must be a non-empty string")
            sb_meta_ok = False
        if shared_parse_iso(sb_meta.get("generatedAt")) is None:
            err("sharedBuilds: meta.generatedAt must be an ISO date/datetime")
            sb_meta_ok = False
        if not shared_is_int(sb_meta.get("count")):
            err("sharedBuilds: meta.count must be an integer")
            sb_meta_ok = False
    builds_raw = shared_shard.get("builds")
    if not isinstance(builds_raw, list):
        err("sharedBuilds: builds must be a list")
        sb_meta_ok = False
    else:
        sb_builds = builds_raw
    if isinstance(sb_meta, dict) and sb_meta.get("count") != len(sb_builds):
        err(f"sharedBuilds: meta.count {sb_meta.get('count')!r} != actual {len(sb_builds)}")

if meta.get("counts", {}).get("sharedBuilds") != len(sb_builds):
    err(f"meta.counts.sharedBuilds {meta.get('counts', {}).get('sharedBuilds')!r} != {len(sb_builds)}")
if "communityBuilds" in meta.get("counts", {}):
    err("meta.counts: legacy communityBuilds key must be removed")
if "communityBuilds" in (meta.get("snapshotNotes") or {}):
    err("meta.snapshotNotes: legacy communityBuilds note must be removed")
if not shared_nonempty_str((meta.get("snapshotNotes") or {}).get("sharedBuilds")):
    err("meta.snapshotNotes missing sharedBuilds note")
if not any(str(g).startswith("Shared builds: ") for g in meta.get("gaps", [])):
    err("meta.gaps missing Shared builds entry")
for gap in meta.get("gaps", []):
    gap_l = str(gap).lower()
    if "community build library" in gap_l or "planner share links used for the community" in gap_l:
        err("meta.gaps still contains a removed community build library gap")
if (DATA / "communityBuilds.json").exists():
    err("legacy public/data/communityBuilds.json must be removed")
if (ROOT / "data" / "community").exists():
    err("legacy data/community directory must be removed")

sb_ids = [b.get("id") for b in sb_builds if isinstance(b, dict)]
if len(set(sb_ids)) != len(sb_ids):
    err("sharedBuilds: duplicate ids")
sb_slugs = [b.get("slug") for b in sb_builds if isinstance(b, dict)]
if len(set(sb_slugs)) != len(sb_slugs):
    err("sharedBuilds: duplicate slugs")

for b in sb_builds:
    if not isinstance(b, dict):
        err("sharedBuilds: entry is not an object")
        continue
    owner = str(b.get("id", "?"))
    extra = set(b.keys()) - SHARED_FIELDS
    if extra:
        err(f"sharedBuilds:{owner}: unexpected/private fields {sorted(extra)}")
    missing = SHARED_REQUIRED_FIELDS - set(b.keys())
    if missing:
        err(f"sharedBuilds:{owner}: missing required fields {sorted(missing)}")
        continue
    slug = b.get("slug")
    if not isinstance(slug, str) or not re.match(r"^[a-z0-9]+(?:-[a-z0-9]+)*$", slug) or len(slug) > 80:
        err(f"sharedBuilds:{owner}: slug must be lowercase kebab-case (at most 80 characters)")
        slug = ""
    if b.get("id") != f"shared:{slug}":
        err(f"sharedBuilds:{owner}: id must be shared:{slug}")
    check_shared_public_text(owner, "name", b.get("name"), min_len=SHARED_TITLE_MIN,
                             max_len=SHARED_TITLE_MAX, single_line=True, required=True)
    check_shared_public_text(owner, "buildName", b.get("buildName"), min_len=1,
                             max_len=SHARED_BUILD_NAME_MAX, single_line=True, required=True)
    spec_id = b.get("specId")
    spec_name = b.get("specName")
    if spec_id is not None:
        if spec_id not in shared_spec_by_id:
            err(f"sharedBuilds:{owner}: specId unresolved {spec_id!r}")
        else:
            if spec_name != shared_spec_by_id[spec_id]["name"]:
                err(f"sharedBuilds:{owner}: specName {spec_name!r} != {shared_spec_by_id[spec_id]['name']!r}")
    elif spec_name is not None:
        err(f"sharedBuilds:{owner}: specName must be null when specId is null")
    any_spec = b.get("anySpec")
    if not isinstance(any_spec, bool) or any_spec != (spec_id is None):
        err(f"sharedBuilds:{owner}: anySpec must be boolean and match specId")
    expected_build_name = f"{spec_name if spec_id else 'Any spec'} — {b.get('name')}"
    if b.get("buildName") != expected_build_name:
        err(f"sharedBuilds:{owner}: buildName must be {expected_build_name!r}")
    stage = b.get("stage")
    if stage not in SHARED_STAGES:
        err(f"sharedBuilds:{owner}: invalid stage {stage!r}")
    elif b.get("stageLabel") != SHARED_STAGE_LABELS[stage]:
        err(f"sharedBuilds:{owner}: stageLabel {b.get('stageLabel')!r} != {SHARED_STAGE_LABELS[stage]!r}")
    rd = b.get("rd")
    if rd is not None and (not shared_is_int(rd) or not (SHARED_RD_MIN <= rd <= SHARED_RD_MAX)):
        err(f"sharedBuilds:{owner}: rd must be null or an integer {SHARED_RD_MIN}..{SHARED_RD_MAX}")
    if not isinstance(b.get("experimental"), bool):
        err(f"sharedBuilds:{owner}: experimental must be bool")
    tags = b.get("tags")
    if not isinstance(tags, list):
        err(f"sharedBuilds:{owner}: tags must be a list of tag strings")
    else:
        if len(tags) > SHARED_TAGS_MAX:
            err(f"sharedBuilds:{owner}: tags must have at most {SHARED_TAGS_MAX} tags (got {len(tags)})")
        if any(not isinstance(t, str) for t in tags):
            err(f"sharedBuilds:{owner}: tags must contain non-empty strings")
        else:
            if len(set(tags)) != len(tags):
                err(f"sharedBuilds:{owner}: tags must not repeat a tag")
            for t in tags:
                if not t.strip():
                    err(f"sharedBuilds:{owner}: tags must contain non-empty strings")
                elif t not in SHARED_TAGS_SET:
                    err(f"sharedBuilds:{owner}: tags contains unknown tag {t!r}")
    check_shared_public_text(owner, "credit", b.get("credit"), min_len=SHARED_CREDIT_MIN,
                             max_len=SHARED_CREDIT_MAX, single_line=True, required=True)
    check_shared_public_text(owner, "author", b.get("author"), min_len=SHARED_CREDIT_MIN,
                             max_len=SHARED_CREDIT_MAX, single_line=True, required=True)
    if b.get("author") != b.get("credit"):
        err(f"sharedBuilds:{owner}: author and credit must be the public credit name")
    check_shared_public_text(owner, "description", b.get("description"), min_len=SHARED_SUMMARY_MIN,
                             max_len=SHARED_SUMMARY_MAX, required=True)
    for field in SHARED_STRATEGY_FIELDS:
        if field in b:
            min_len = SHARED_STRATEGY_MIN if field == "setup" else 1
            max_len = SHARED_STRATEGY_MAX if field == "setup" else SHARED_OPTIONAL_STRATEGY_MAX
            check_shared_public_text(owner, field, b.get(field), min_len=min_len,
                                     max_len=max_len, required=True)
    if "contentWarnings" in b:
        cw = b.get("contentWarnings")
        if not isinstance(cw, list) or not cw or len(cw) > SHARED_MAX_CONTENT_WARNINGS:
            err(f"sharedBuilds:{owner}: contentWarnings must be a non-empty list of at most {SHARED_MAX_CONTENT_WARNINGS} strings")
        else:
            for i, item in enumerate(cw):
                check_shared_public_text(owner, f"contentWarnings[{i + 1}]", item, min_len=1,
                                         max_len=SHARED_CONTENT_WARNING_MAX, required=True)
    check_shared_public_text(owner, "reviewer", b.get("reviewer"), min_len=1,
                             max_len=SHARED_MAX_REVIEWER, required=True)
    if "reviewerNote" in b:
        check_shared_public_text(owner, "reviewerNote", b.get("reviewerNote"), min_len=1,
                                 max_len=SHARED_MAX_REVIEWER_NOTE, required=True)
    check_shared_public_text(owner, "provenanceNote", b.get("provenanceNote"), min_len=1,
                             max_len=SHARED_MAX_PROVENANCE_NOTE, required=True)
    if b.get("license") not in SHARED_LICENSES:
        err(f"sharedBuilds:{owner}: license {b.get('license')!r} must be one of {sorted(SHARED_LICENSES)}")
    reviewed_raw = b.get("reviewedAt")
    approved_raw = b.get("approvedAt")
    if (
        not isinstance(reviewed_raw, str)
        or len(reviewed_raw.strip()) > SHARED_MAX_ISO_LEN
        or shared_parse_iso(reviewed_raw) is None
    ):
        err(f"sharedBuilds:{owner}: reviewedAt must be ISO (at most {SHARED_MAX_ISO_LEN} characters)")
    if (
        not isinstance(approved_raw, str)
        or len(approved_raw.strip()) > SHARED_MAX_ISO_LEN
        or shared_parse_iso(approved_raw) is None
    ):
        err(f"sharedBuilds:{owner}: approvedAt must be ISO (at most {SHARED_MAX_ISO_LEN} characters)")
    reviewed_dt = shared_parse_iso(reviewed_raw)
    approved_dt = shared_parse_iso(approved_raw)
    if reviewed_dt is not None and approved_dt is not None and approved_dt < reviewed_dt:
        err(f"sharedBuilds:{owner}: approvedAt must not be earlier than reviewedAt")
    if not shared_is_int(b.get("publishedRevision")) or b.get("publishedRevision") < 1:
        err(f"sharedBuilds:{owner}: publishedRevision must be an integer >= 1")
    if "submissionId" in b and b.get("submissionId") is not None:
        check_shared_public_text(owner, "submissionId", b.get("submissionId"), min_len=1,
                                 max_len=SHARED_ID_MAX, single_line=True, required=True)
    check_shared_url(owner, "sourceUrl", b.get("sourceUrl"), planner=False)
    check_shared_url(owner, "plannerUrl", b.get("plannerUrl"), planner=True)
    build = b.get("build")
    expected_extras = validate_shared_build(owner, slug, build, b.get("extras"))
    if isinstance(build, dict) and isinstance(expected_extras, dict):
        if build.get("specializationId") != spec_id:
            err(f"sharedBuilds:{owner}: build.specializationId != specId")
        if build.get("name") != b.get("buildName"):
            err(f"sharedBuilds:{owner}: build.name != buildName")

shared_blob = json.dumps(shared_shard, ensure_ascii=False)
match = SHARED_FORBIDDEN_RE.search(shared_blob)
if match:
    err(f"sharedBuilds: forbidden provider mention {match.group(0)!r}")
match = SHARED_LEGACY_RE.search(shared_blob)
if match:
    err(f"sharedBuilds: legacy community-library reference {match.group(0)!r}")
if "\ufffd" in shared_blob:
    err("sharedBuilds: replacement character present")

# ---------------------------------------------------------------------------
# Scenario library shard (public/data/scenarios.json)
# ---------------------------------------------------------------------------
SCENARIO_CATEGORIES = ["realm", "story", "nether", "gate", "master", "falsegod"]
SCENARIO_CONFIDENCE = {"verified", "template", "profile", "derived", "proxy"}
SCENARIO_STATS_POLICY = {"data-backed", "mixed", "proxy", "profile-only"}
SCENARIO_PROV_CONFIDENCE = {"verified", "official", "community", "profile", "template", "derived", "proxy"}
SCENARIO_PROV_EVIDENCE = {"game-files", "patch-2.0", "wiki", "derived"}
GATE_ENEMY_LEVELS = {1: 100, 2: 150, 3: 200, 4: 250, 5: 300, 6: 400, 7: 500, 8: 700, 9: 1000, 10: 1500}
PROXY_LABEL = "Gate god proxy (stats assumed)"
# Hosts actually used by scenario provenance (Siralim Wiki wiki.gg + Siralim Ultimate JP Wiki walkthrough).
SCENARIO_SOURCE_URL_HOSTS = {"siralimultimate.wiki.gg", "wikiwiki.jp"}
EXPECTED_DUPLICATE_MASTER_TEAMS = 33


def check_scenario_provenance(owner: str, claims):
    if not isinstance(claims, list) or not claims:
        err(f"scenario {owner}: missing provenance claims")
        return
    for c in claims:
        if not isinstance(c, dict):
            err(f"scenario {owner}: provenance claim is not an object")
            continue
        for key in ("kind", "label", "evidence", "confidence"):
            if not isinstance(c.get(key), str) or not c.get(key).strip():
                err(f"scenario {owner}: provenance missing {key}")
        if c.get("evidence") not in SCENARIO_PROV_EVIDENCE:
            err(f"scenario {owner}: bad provenance evidence {c.get('evidence')}")
        if c.get("confidence") not in SCENARIO_PROV_CONFIDENCE:
            err(f"scenario {owner}: bad provenance confidence {c.get('confidence')}")
        if c.get("sourceUrl"):
            raw_url = str(c["sourceUrl"])
            parsed_url = urlparse(raw_url)
            if parsed_url.scheme != "https":
                err(f"scenario {owner}: provenance sourceUrl must use https")
            if not parsed_url.hostname or parsed_url.hostname.lower() not in SCENARIO_SOURCE_URL_HOSTS:
                err(f"scenario {owner}: provenance sourceUrl host {parsed_url.hostname!r} is not in allowed hosts {sorted(SCENARIO_SOURCE_URL_HOSTS)}")
        allowed_keys = {"kind", "label", "detail", "evidence", "confidence", "sourceRef", "sourceUrl"}
        extra = set(c.keys()) - allowed_keys
        if extra:
            err(f"scenario {owner}: unexpected provenance keys {sorted(extra)}")


def check_scenario_enemies(owner: str, wave: dict, *, allow_proxy: bool, proxy_index: int | None = None):
    enemies = wave.get("enemies")
    if not isinstance(enemies, list):
        err(f"scenario {owner}: wave enemies must be a list")
        return []
    if len(enemies) > 6:
        err(f"scenario {owner}: wave has {len(enemies)} enemies (max 6)")
    resolved = []
    for idx, e in enumerate(enemies):
        if not isinstance(e, dict):
            err(f"scenario {owner}: enemy {idx + 1} is not an object")
            continue
        allowed_keys = {"creatureId", "fusionId", "traitIds", "gems", "level", "statScale", "isBoss", "label", "proxyStats", "proxyClass"}
        extra = set(e.keys()) - allowed_keys
        if extra:
            err(f"scenario {owner}: enemy {idx + 1} unexpected keys {sorted(extra)}")
        cid = e.get("creatureId")
        if "proxyStats" in e and (cid is not None or not allow_proxy):
            err(f"scenario {owner}: proxyStats is only allowed on a proxy enemy (creatureId null) in a Gate proxy scenario")
        if cid is None:
            if not allow_proxy:
                err(f"scenario {owner}: enemy {idx + 1} has null creatureId outside a Gate proxy")
                continue
            if proxy_index is not None and idx != proxy_index:
                err(f"scenario {owner}: proxy enemy must be at index {proxy_index + 1}")
            ps = e.get("proxyStats")
            if not isinstance(ps, dict):
                err(f"scenario {owner}: proxy enemy missing proxyStats")
            else:
                for k in ("health", "attack", "intelligence", "defense", "speed"):
                    if not isinstance(ps.get(k), (int, float)) or not (ps.get(k) > 0):
                        err(f"scenario {owner}: proxyStats.{k} invalid")
                extra_ps = set(ps.keys()) - {"health", "attack", "intelligence", "defense", "speed"}
                if extra_ps:
                    err(f"scenario {owner}: proxyStats unexpected keys {sorted(extra_ps)}")
            if not isinstance(e.get("proxyClass"), str) or not e.get("proxyClass").strip():
                err(f"scenario {owner}: proxy enemy missing proxyClass")
            if not isinstance(e.get("label"), str) or not e.get("label").strip():
                err(f"scenario {owner}: proxy enemy missing label")
            if e.get("isBoss") is not True:
                err(f"scenario {owner}: proxy enemy must set isBoss true")
            continue
        if not isinstance(cid, str) or cid not in id_sets["creature"]:
            err(f"scenario {owner}: enemy {idx + 1} unresolved creatureId {cid!r}")
            continue
        cr = next((c for c in creatures if c["id"] == cid), None)
        if not cr or not cr.get("hasStats") or not cr.get("baseStats"):
            err(f"scenario {owner}: enemy creature {cid} has no base stats")
        resolved.append(cid)
        fusion = e.get("fusionId")
        if fusion is not None and (not isinstance(fusion, str) or fusion not in id_sets["creature"]):
            err(f"scenario {owner}: enemy {idx + 1} unresolved fusionId {fusion!r}")
        trait_ids_e = e.get("traitIds")
        if trait_ids_e is not None:
            if not isinstance(trait_ids_e, list) or len(trait_ids_e) > 6:
                err(f"scenario {owner}: enemy {idx + 1} traitIds must be a list of <=6")
            else:
                for tid in trait_ids_e:
                    if tid not in id_sets["trait"]:
                        err(f"scenario {owner}: enemy {idx + 1} unresolved traitId {tid!r}")
        gems = e.get("gems")
        if gems is not None:
            if not isinstance(gems, list) or len(gems) > 6:
                err(f"scenario {owner}: enemy {idx + 1} gems must be a list of <=6")
            else:
                for g in gems:
                    if not isinstance(g, dict):
                        err(f"scenario {owner}: enemy {idx + 1} gem is not an object")
                        continue
                    if g.get("spellId") not in id_sets["spell"]:
                        err(f"scenario {owner}: enemy {idx + 1} unresolved gem spellId {g.get('spellId')!r}")
                    tier = g.get("tier")
                    if not isinstance(tier, int) or not (1 <= tier <= 15):
                        err(f"scenario {owner}: enemy {idx + 1} gem tier invalid {tier!r}")
                    props = g.get("propertyIds") or []
                    if not isinstance(props, list) or len(props) > 3:
                        err(f"scenario {owner}: enemy {idx + 1} gem propertyIds must be <=3")
                    else:
                        for pid in props:
                            if pid not in id_sets["gemprop"]:
                                err(f"scenario {owner}: enemy {idx + 1} unresolved gem propertyId {pid!r}")
        level = e.get("level")
        if level is not None and (not isinstance(level, int) or level < 1):
            err(f"scenario {owner}: enemy {idx + 1} invalid level {level!r}")
        scale = e.get("statScale")
        if scale is not None and (not isinstance(scale, (int, float)) or scale <= 0):
            err(f"scenario {owner}: enemy {idx + 1} invalid statScale {scale!r}")
        label = e.get("label")
        if label is not None and (not isinstance(label, str) or not label.strip()):
            err(f"scenario {owner}: enemy {idx + 1} empty label")
    return resolved


scenario_list = scenarios_shard.get("scenarios")
if not isinstance(scenario_list, list):
    err("scenarios: missing scenarios array")
    scenario_list = []
else:
    smeta = scenarios_shard.get("meta") or {}
    if smeta.get("snapshot") != meta.get("snapshot"):
        err(f"scenarios: meta.snapshot {smeta.get('snapshot')} != meta.json {meta.get('snapshot')}")
    if smeta.get("ruleset") != meta.get("ruleset"):
        err(f"scenarios: meta.ruleset {smeta.get('ruleset')} != meta.json {meta.get('ruleset')}")
    if smeta.get("gameBuildId") != meta.get("steamBuildId"):
        err(f"scenarios: meta.gameBuildId {smeta.get('gameBuildId')} != meta.json steamBuildId {meta.get('steamBuildId')}")
    extra_top = set(scenarios_shard.keys()) - {"meta", "scenarios", "notes"}
    if extra_top:
        err(f"scenarios: unexpected top-level keys {sorted(extra_top)}")
    extra_meta = set(smeta.keys()) - {"snapshot", "ruleset", "gameBuildId", "counts", "notes"}
    if extra_meta:
        err(f"scenarios: unexpected meta keys {sorted(extra_meta)}")
    if not isinstance(scenarios_shard.get("notes", []), list):
        err("scenarios: notes must be a list")

    sids = [s.get("id") for s in scenario_list]
    sdupes = [k for k, v in Counter(sids).items() if v > 1]
    if sdupes:
        err(f"scenarios: duplicate ids {sdupes[:5]}")
    cat_counts = Counter(s.get("category") for s in scenario_list)
    expected_counts = {"total": len(scenario_list), **{c: cat_counts.get(c, 0) for c in SCENARIO_CATEGORIES}}
    scounts = smeta.get("counts") or {}
    if scounts != expected_counts:
        err(f"scenarios: meta.counts {scounts} != actual {expected_counts}")
    expected_category_totals = {"realm": 116, "story": 21, "nether": 105, "gate": 300, "master": 156, "falsegod": 10}
    if dict(cat_counts) != expected_category_totals:
        err(f"scenarios: category counts {dict(cat_counts)} != expected {expected_category_totals}")

    realm_set = {g["realm"] for g in reference["godsAndRealms"]}
    god_realm = {g["god"]: g["realm"] for g in reference["godsAndRealms"]}
    creature_by_id_v = {c["id"]: c for c in creatures}
    statted = [c for c in creatures if c.get("baseStats")]
    avg = {
        k: sum(c["baseStats"][k] for c in statted) / max(1, len(statted))
        for k in ("health", "attack", "intelligence", "defense", "speed")
    }

    def has_realm_claim(c: dict, realm: str) -> bool:
        return any(a.get("kind") == "realm" and a.get("location") == realm for a in c.get("acquisition", []))

    scenario_fields = {
        "id", "name", "category", "group", "realm", "realmDepth", "tier", "difficulty", "description",
        "confidence", "statsPolicy", "objective", "allyLevel", "enemyLevel", "waves", "tags",
        "provenance", "unmodeled", "notes",
    }
    family_stack_count = 0
    realm_pack_count = 0
    gate_keys = set()
    master_names = []
    master_duplicate_teams = 0
    nether_seen = {}
    nether_order_keys = []

    for s in scenario_list:
        if not isinstance(s, dict):
            err("scenarios: entry is not an object")
            continue
        sid = s.get("id")
        owner = str(sid)
        extra = set(s.keys()) - scenario_fields
        if extra:
            err(f"scenario {owner}: unexpected fields {sorted(extra)}")
        if not isinstance(sid, str) or not sid.strip():
            err("scenarios: empty id")
        if not isinstance(s.get("name"), str) or not s.get("name", "").strip():
            err(f"scenario {owner}: empty name")
        if not isinstance(s.get("description"), str) or not s.get("description", "").strip():
            err(f"scenario {owner}: empty description")
        cat = s.get("category")
        if cat not in SCENARIO_CATEGORIES:
            err(f"scenario {owner}: bad category {cat!r}")
        if s.get("confidence") not in SCENARIO_CONFIDENCE:
            err(f"scenario {owner}: bad confidence {s.get('confidence')!r}")
        if s.get("statsPolicy") not in SCENARIO_STATS_POLICY:
            err(f"scenario {owner}: bad statsPolicy {s.get('statsPolicy')!r}")
        if s.get("objective") != "clear":
            err(f"scenario {owner}: objective must be 'clear'")
        if s.get("statsPolicy") == "profile-only" and s.get("waves") != []:
            err(f"scenario {owner}: profile-only scenario must have empty waves")
        waves = s.get("waves")
        if not isinstance(waves, list):
            err(f"scenario {owner}: waves must be a list")
            waves = []
        if len(waves) > 10:
            err(f"scenario {owner}: too many waves ({len(waves)} > 10)")
        tags = s.get("tags", [])
        if tags is not None and (not isinstance(tags, list) or any(not isinstance(t, str) for t in tags)):
            err(f"scenario {owner}: tags must be a list of strings")
        unmodeled = s.get("unmodeled", [])
        if unmodeled is not None and (not isinstance(unmodeled, list) or any(not isinstance(t, str) for t in unmodeled)):
            err(f"scenario {owner}: unmodeled must be a list of strings")
        check_scenario_provenance(owner, s.get("provenance"))
        # Optional numeric fields: validate positive integer ranges (null is allowed where the contract permits it).
        for field, lo, hi in (("realmDepth", 1, 99999), ("allyLevel", 1, 100000), ("enemyLevel", 1, 100000)):
            v = s.get(field)
            if v is not None and (isinstance(v, bool) or not isinstance(v, int) or not (lo <= v <= hi)):
                err(f"scenario {owner}: {field} must be an integer in {lo}..{hi} or null, got {v!r}")
        for field, lo, hi in (("tier", 1, 3), ("difficulty", 1, 10)):
            v = s.get(field)
            if v is not None and (isinstance(v, bool) or not isinstance(v, int) or not (lo <= v <= hi)):
                err(f"scenario {owner}: {field} must be an integer in {lo}..{hi} or null, got {v!r}")

        tag_set = set(tags or [])
        if cat in ("story", "nether", "falsegod"):
            if s.get("confidence") != "profile" or s.get("statsPolicy") != "profile-only":
                err(f"scenario {owner}: {cat} scenario must be confidence=profile statsPolicy=profile-only")
            if waves:
                err(f"scenario {owner}: {cat} profile scenario must have no waves")

        if cat == "story":
            if s.get("realm") not in realm_set:
                err(f"scenario {owner}: unknown story realm {s.get('realm')!r}")
            rd = s.get("realmDepth")
            if not isinstance(rd, int) or not (1 <= rd <= 64):
                err(f"scenario {owner}: invalid story realmDepth {rd!r}")
        elif cat == "nether":
            if s.get("tier") not in (1, 2, 3):
                err(f"scenario {owner}: bad nether tier {s.get('tier')!r}")
            m = re.match(r"^nether:(.+):t([123])$", sid or "")
            if not m:
                err(f"scenario {owner}: nether id must look like nether:<key>:t<tier>")
            else:
                key, t = m.group(1), int(m.group(2))
                if s.get("tier") != t:
                    err(f"scenario {owner}: nether id tier {t} != tier field {s.get('tier')}")
                if key not in nether_seen:
                    nether_seen[key] = {}
                    nether_order_keys.append(key)
                nether_seen[key][t] = s
            if s.get("confidence") != "profile" or s.get("statsPolicy") != "profile-only":
                err(f"scenario {owner}: nether scenario must be profile-only")
        elif cat == "falsegod":
            if s.get("group") != "False Gods":
                err(f"scenario {owner}: falsegod group must be 'False Gods'")
            if "six-part" not in (s.get("notes") or "").lower():
                err(f"scenario {owner}: falsegod notes must include the six-part boss note")
        elif cat == "gate":
            d = s.get("difficulty")
            if not isinstance(d, int) or d not in GATE_ENEMY_LEVELS:
                err(f"scenario {owner}: bad gate difficulty {d!r}")
                continue
            if s.get("confidence") != "template" or s.get("statsPolicy") != "proxy":
                err(f"scenario {owner}: gate scenario must be confidence=template statsPolicy=proxy")
            if s.get("realmDepth") != 240:
                err(f"scenario {owner}: gate realmDepth must be 240")
            if s.get("allyLevel") != 100:
                err(f"scenario {owner}: gate allyLevel must be 100")
            if s.get("enemyLevel") != GATE_ENEMY_LEVELS[d]:
                err(f"scenario {owner}: gate enemyLevel {s.get('enemyLevel')} != {GATE_ENEMY_LEVELS[d]}")
            if s.get("realm") not in realm_set:
                err(f"scenario {owner}: unknown gate realm {s.get('realm')!r}")
            gate_desc = f"{s.get('description') or ''} {s.get('notes') or ''}".lower()
            if "benchmark boss multipliers" not in gate_desc:
                err(f"scenario {owner}: gate description/notes must disclose the benchmark boss multipliers applied to the isBoss proxy")
            proxy_claim = next((c for c in s.get("provenance", []) if c.get("kind") == "proxy-stats"), None)
            if not proxy_claim or "benchmark boss multipliers" not in (proxy_claim.get("detail") or "").lower():
                err(f"scenario {owner}: proxy-stats provenance must disclose the benchmark boss multipliers")
            unmodeled_text = " ".join(s.get("unmodeled") or []).lower()
            if "benchmark boss multipliers" not in unmodeled_text:
                err(f"scenario {owner}: gate unmodeled notes must disclose the benchmark boss multipliers")
            if "orbs" not in unmodeled_text or "unmodeled" not in unmodeled_text:
                err(f"scenario {owner}: gate unmodeled notes must flag god challenge trait/orbs/mechanics as unmodeled")
            m = re.match(r"^gate:(.+):d(\d+)$", sid or "")
            if not m:
                err(f"scenario {owner}: gate id must look like gate:<god>:d<difficulty>")
            else:
                if int(m.group(2)) != d:
                    err(f"scenario {owner}: gate id difficulty != difficulty field")
                gate_keys.add((m.group(1), d))
            if len(waves) != 1:
                err(f"scenario {owner}: gate must have exactly 1 wave")
            elif isinstance(waves[0], dict):
                w = waves[0]
                if set(w.keys()) - {"label", "enemies"}:
                    err(f"scenario {owner}: unexpected wave keys {sorted(set(w.keys()) - {'label', 'enemies'})}")
                enemies = w.get("enemies")
                if not isinstance(enemies, list) or len(enemies) != 6:
                    err(f"scenario {owner}: gate wave must have 6 enemies")
                else:
                    first = enemies[0]
                    if not isinstance(first, dict) or first.get("creatureId") is not None:
                        err(f"scenario {owner}: gate enemy 1 must be the proxy (creatureId null)")
                    else:
                        if first.get("label") != PROXY_LABEL:
                            err(f"scenario {owner}: gate proxy label must be {PROXY_LABEL!r}")
                        if first.get("proxyClass") not in ("Chaos", "neutral", "Neutral"):
                            err(f"scenario {owner}: gate proxyClass must be Chaos or neutral, got {first.get('proxyClass')!r}")
                        ps = first.get("proxyStats") or {}
                        for k, v in avg.items():
                            if not isinstance(ps.get(k), (int, float)) or abs(ps[k] - v) > 2e-6:
                                err(f"scenario {owner}: proxyStats.{k}={ps.get(k)!r} does not match average {v:.6f}")
                    resolved = check_scenario_enemies(owner, w, allow_proxy=True, proxy_index=0)
                    if len(resolved) != 5 or len(set(resolved)) != 5:
                        err(f"scenario {owner}: gate needs 5 distinct real companions")
                    for cid in resolved:
                        c = creature_by_id_v.get(cid)
                        if not c:
                            continue
                        if not has_realm_claim(c, s.get("realm")):
                            err(f"scenario {owner}: companion {cid} has no realm claim for {s.get('realm')}")
                        rd = c.get("realmDepth")
                        if rd is None or rd > 240:
                            err(f"scenario {owner}: companion {cid} realmDepth {rd!r} > 240 or missing")
        elif cat == "master":
            if not isinstance(s.get("name"), str) or not s.get("name", "").startswith("Master of "):
                err(f"scenario {owner}: master name must start with 'Master of '")
            if s.get("group") != s.get("name"):
                err(f"scenario {owner}: master group must equal name")
            if s.get("confidence") != "template" or s.get("statsPolicy") != "data-backed":
                err(f"scenario {owner}: master must be confidence=template statsPolicy=data-backed")
            if len(waves) != 1:
                err(f"scenario {owner}: master must have 1 wave")
            elif isinstance(waves[0], dict):
                if set(waves[0].keys()) - {"label", "enemies"}:
                    err(f"scenario {owner}: unexpected wave keys")
                resolved = check_scenario_enemies(owner, waves[0], allow_proxy=False)
                if len(resolved) != 6:
                    err(f"scenario {owner}: master wave must resolve 6 creature IDs, got {len(resolved)}")
                elif len(set(resolved)) < 6:
                    # Intentional duplicate creature IDs from the wiki team table are allowed for Masters only.
                    master_duplicate_teams += 1
                    if "intentional duplicate" not in (s.get("notes") or "").lower():
                        err(f"scenario {owner}: Master team repeats creature IDs (allowed); notes must document the intentional duplicate")
            master_names.append(s.get("name"))
        elif cat == "realm":
            if not isinstance(waves, list):
                continue
            if isinstance(sid, str) and sid.startswith("realm:family:"):
                family_stack_count += 1
                if s.get("confidence") not in ("verified", "derived"):
                    err(f"scenario {owner}: family stack confidence must be verified or derived")
                if s.get("statsPolicy") != "data-backed":
                    err(f"scenario {owner}: family stack must be data-backed")
                if len(waves) != 1:
                    err(f"scenario {owner}: family stack must have 1 wave")
                elif isinstance(waves[0], dict):
                    resolved = check_scenario_enemies(owner, waves[0], allow_proxy=False)
                    if len(resolved) != 6 or len(set(resolved)) != 6:
                        err(f"scenario {owner}: family stack needs 6 distinct real creature IDs")
            elif isinstance(sid, str) and sid.startswith("realm:pack:"):
                realm_pack_count += 1
                if s.get("confidence") != "derived" or s.get("statsPolicy") != "data-backed":
                    err(f"scenario {owner}: realm pack must be confidence=derived statsPolicy=data-backed")
                if s.get("realm") not in realm_set:
                    err(f"scenario {owner}: realm pack unknown realm {s.get('realm')!r}")
                rd = s.get("realmDepth")
                if not isinstance(rd, int) or rd < 1:
                    err(f"scenario {owner}: realm pack invalid realmDepth {rd!r}")
                if "representative pack" not in (s.get("name") or "").lower():
                    err(f"scenario {owner}: realm pack name must include 'representative pack'")
                if len(waves) != 1:
                    err(f"scenario {owner}: realm pack must have 1 wave")
                else:
                    if isinstance(waves[0], dict):
                        resolved = check_scenario_enemies(owner, waves[0], allow_proxy=False)
                        if len(resolved) != 6 or len(set(resolved)) != 6:
                            err(f"scenario {owner}: realm pack needs 6 distinct real creature IDs")
                        for cid in resolved:
                            c = creature_by_id_v.get(cid)
                            if not c:
                                continue
                            if not has_realm_claim(c, s.get("realm")):
                                err(f"scenario {owner}: pack creature {cid} has no realm claim for {s.get('realm')}")
                            crd = c.get("realmDepth")
                            if crd is None or not isinstance(rd, int) or crd > rd:
                                err(f"scenario {owner}: pack creature {cid} realmDepth {crd!r} > target {rd!r}")
                if not any(isinstance(t, str) and t.startswith("realm:") for t in (tags or [])):
                    err(f"scenario {owner}: realm pack tags must include realm filter")
                if not any(isinstance(t, str) and (t.startswith("depth:") or t.startswith("rd:")) for t in (tags or [])):
                    err(f"scenario {owner}: realm pack tags must include depth filter")
            else:
                err(f"scenario {owner}: realm scenario must be a family stack or representative pack")
        else:
            # validate waves for any category generically (defensive)
            for wave in waves:
                if isinstance(wave, dict):
                    check_scenario_enemies(owner, wave, allow_proxy=False)

        if cat not in ("realm", "gate", "master") and not isinstance(s.get("waves"), list):
            err(f"scenario {owner}: waves must be a list")
        # generic wave shape validation for story/nether/falsegod (empty) plus anything non-empty already covered
        if cat in ("story", "nether", "falsegod") and s.get("waves") != []:
            err(f"scenario {owner}: profile scenario waves must be []")

    # category-specific totals / cross-checks
    if family_stack_count != 5:
        err(f"scenarios: expected 5 family stacks, got {family_stack_count}")
    if realm_pack_count != 111:
        err(f"scenarios: expected 111 realm representative packs, got {realm_pack_count}")
    if cat_counts.get("story", 0) != 21:
        err(f"scenarios: expected 21 story profiles, got {cat_counts.get('story', 0)}")
    if cat_counts.get("nether", 0) != 105:
        err(f"scenarios: expected 105 nether profiles, got {cat_counts.get('nether', 0)}")
    if cat_counts.get("gate", 0) != 300:
        err(f"scenarios: expected 300 gate scenarios, got {cat_counts.get('gate', 0)}")
    if cat_counts.get("master", 0) != 156:
        err(f"scenarios: expected 156 master scenarios, got {cat_counts.get('master', 0)}")
    if cat_counts.get("falsegod", 0) != 10:
        err(f"scenarios: expected 10 falsegod profiles, got {cat_counts.get('falsegod', 0)}")

    if len(nether_order_keys) != 35:
        err(f"scenarios: expected 35 distinct Nether Boss keys, got {len(nether_order_keys)}")
    for idx, key in enumerate(nether_order_keys):
        tiers_present = nether_seen[key]
        if set(tiers_present.keys()) != {1, 2, 3}:
            err(f"scenarios: nether boss {key} missing tiers: has {sorted(tiers_present.keys())}")
            continue
        for tier in (1, 2, 3):
            expected_depth = (70 + 5 * idx) if tier == 1 else ((245 + 5 * idx) if tier == 2 else (420 + 5 * idx))
            actual = tiers_present[tier].get("realmDepth")
            if actual != expected_depth:
                err(f"scenarios: nether boss {key} tier {tier} depth {actual!r} != expected {expected_depth}")

    def slugify(s: str) -> str:
        return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    expected_gate_keys = {(slugify(g["god"]), d) for g in reference["godsAndRealms"] for d in range(1, 11)}
    if gate_keys != expected_gate_keys:
        missing = sorted(expected_gate_keys - gate_keys)[:3]
        extra = sorted(gate_keys - expected_gate_keys)[:3]
        err(f"scenarios: gate god/difficulty coverage mismatch (missing {missing}, extra {extra})")

    if len([n for n in master_names if n]) != 156:
        err(f"scenarios: expected 156 master names, got {len([n for n in master_names if n])}")
    if len(set(master_names)) != len(master_names):
        err("scenarios: duplicate master names")
    if master_duplicate_teams != EXPECTED_DUPLICATE_MASTER_TEAMS:
        err(f"scenarios: expected {EXPECTED_DUPLICATE_MASTER_TEAMS} Master teams with intentional duplicate creature IDs, got {master_duplicate_teams}")
    if not any("intentional duplicate" in str(n).lower() for n in (scenarios_shard.get("notes") or [])):
        err("scenarios: top-level notes must document intentional duplicate creature IDs in Master team waves")
    # false god names must match reference false gods
    fg_expected = {f["name"] for f in reference["falseGods"]}
    fg_actual = {s.get("name") for s in scenario_list if s.get("category") == "falsegod"}
    if fg_actual != fg_expected:
        err(f"scenarios: false god set mismatch {sorted(fg_actual ^ fg_expected)}")

    # meta ledger consistency
    if meta.get("counts", {}).get("scenarios") != len(scenario_list):
        err(f"meta.counts.scenarios {meta.get('counts', {}).get('scenarios')} != {len(scenario_list)}")
    sourced_count = sum(
        1 for s in scenario_list
        if any(c.get("confidence") != "unknown" and c.get("evidence") not in ("none", None, "") for c in s.get("provenance", []))
    )
    expected_cov = {"total": len(scenario_list), "sourced": sourced_count, "unknownOnly": len(scenario_list) - sourced_count}
    if meta.get("coverage", {}).get("scenarios") != expected_cov:
        err(f"meta.coverage.scenarios {meta.get('coverage', {}).get('scenarios')} != {expected_cov}")
    if "scenarios" not in (meta.get("snapshotNotes") or {}):
        err("meta.snapshotNotes missing scenarios note")
    scenario_gaps_meta = [g for g in meta.get("gaps", []) if str(g).startswith("Scenarios: ")]
    if not scenario_gaps_meta:
        err("meta.gaps missing Scenarios entries")
    if len(scenario_gaps_meta) != len(set(scenario_gaps_meta)):
        err("meta.gaps has duplicate Scenarios entries")

    # forbidden community providers must not appear in the scenario shard or scenario meta notes
    forbidden_scen = re.compile(r"rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium", re.I)
    scan_blob = json.dumps(
        {"scenarios": scenario_list, "notes": scenarios_shard.get("notes"), "metaNotes": (scenarios_shard.get("meta") or {}).get("notes"), "scenarioGaps": scenario_gaps_meta, "snapshotNote": (meta.get("snapshotNotes") or {}).get("scenarios")},
        ensure_ascii=False,
    )
    m_forbidden = forbidden_scen.search(scan_blob)
    if m_forbidden:
        err(f"scenarios: forbidden provider mention {m_forbidden.group(0)!r}")
    # text hygiene
    if "\ufffd" in scan_blob:
        err("scenarios: replacement character present")

print(f"Validated {sum(len(v) for v in shards.values())} records across {len(shards)} shards + {len(sb_builds)} shared builds + {len(scenario_list)} scenarios.")
print(f"Counts: " + ", ".join(f"{k}={len(v)}" for k, v in shards.items()))
if WARNINGS:
    print("Warnings:")
    for w in WARNINGS:
        print("  -", w)
if ERRORS:
    print(f"FAILED with {len(ERRORS)} errors:")
    for e in ERRORS[:50]:
        print("  -", e)
    sys.exit(1)
print("OK — no hard errors.")
