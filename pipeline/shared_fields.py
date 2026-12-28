"""Shared optional-field validation/normalization for Shared build records.

Used by ``pipeline/approve_submission.py``, ``pipeline/build_shared_library.py``
and ``pipeline/validate_data.py`` so the approved input files, the public
``public/data/sharedBuilds.json`` shard and its validator agree on the optional
``evidence``, ``reactions``, ``supersedes`` and ``revisionHistory`` shapes.

All fields are optional; records written before these fields existed remain
valid and are never required to add them.
"""
from __future__ import annotations

import json
import math
import re
from datetime import datetime, timezone
from typing import Any

# ---------------------------------------------------------------------------
# Simulated evidence summary
# ---------------------------------------------------------------------------
EVIDENCE_KIND = "simulated"
EVIDENCE_MAX_BYTES = 4096
EVIDENCE_TOP_REQUIRED = {"kind", "generatedAt", "dataVersion", "coverage", "dummy", "enemy"}
EVIDENCE_TOP_OPTIONAL = {"score", "assumptionsCount"}
EVIDENCE_COVERAGE_KEYS = (
    "exact", "approx", "unmodeled", "exactPct", "approxPct", "modeledPct", "unmodeledPct",
)
EVIDENCE_DUMMY_KEYS = ("expectedDamage", "ttkTurns", "speed", "consistencyPct")
EVIDENCE_ENEMY_REQUIRED = ("survivabilityPct", "control", "reliabilityPct", "ttkTurns")
EVIDENCE_ENEMY_OPTIONAL = ("enemyHpRemainingPct",)

# ---------------------------------------------------------------------------
# GitHub reaction snapshot (submission issue reactions only, never comments)
# ---------------------------------------------------------------------------
GITHUB_REACTION_CONTENTS = ("+1", "-1", "laugh", "hooray", "confused", "heart", "rocket", "eyes")
REACTION_COUNT_KEYS = ("up", "down", "heart", "laugh", "hooray", "confused", "rocket", "eyes")
REACTIONS_TOP_KEYS = REACTION_COUNT_KEYS + ("total", "net", "capturedAt")
REACTIONS_MAX_BYTES = 2048
MAX_REACTION_COUNT = 1_000_000_000

# ---------------------------------------------------------------------------
# Revision linkage + GitHub issue number
# ---------------------------------------------------------------------------
SUPERSEDES_MAX = 120
REVISION_HISTORY_MAX_ITEMS = 20
REVISION_HISTORY_MAX_BYTES = 8192
REVISION_ENTRY_REQUIRED = {"revision"}
REVISION_ENTRY_ALLOWED = {"revision", "submissionId", "approvedAt", "supersedes", "title"}
GITHUB_ISSUE_URL_RE = re.compile(
    r"^https://(?:www\.)?github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/issues/(\d+)(?:[/?#].*)?$",
    re.I,
)
MAX_ISSUE_NUMBER = 1_000_000_000

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
SUBMISSION_ID_RE = re.compile(r"^sub_[a-z0-9]{6,40}$")
CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
MAX_ISO_LEN = 40


def is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def is_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def parse_iso(value):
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


def compact_size(value) -> int:
    try:
        return len(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    except (TypeError, ValueError):
        return 1 << 30


def _pct(n: int, total: int) -> float:
    return round((n / total) * 1000) / 10 if total > 0 else 0.0


def _validate_pct_field(errors: list[str], label: str, value, actual: float | None = None) -> None:
    if not is_number(value) or not (0 <= value <= 100):
        errors.append(f"{label} must be a number 0..100.")
        return
    if actual is not None and abs(float(value) - actual) > 0.11:
        errors.append(f"{label} must equal {actual} for the supplied tier counts.")


def validate_evidence(raw) -> list[str]:
    """Validate an optional simulated evidence summary. Returns error messages."""
    errors: list[str] = []
    if not isinstance(raw, dict):
        return ["must be an object."]
    allowed = EVIDENCE_TOP_REQUIRED | EVIDENCE_TOP_OPTIONAL
    unknown = sorted(set(raw.keys()) - allowed)
    if unknown:
        errors.append(f"unknown keys rejected: {', '.join(unknown)}.")
    missing = sorted(EVIDENCE_TOP_REQUIRED - set(raw.keys()))
    if missing:
        errors.append(f"missing required keys: {', '.join(missing)}.")
    if compact_size(raw) > EVIDENCE_MAX_BYTES:
        errors.append(f"is too large (max {EVIDENCE_MAX_BYTES} bytes).")

    if raw.get("kind") != EVIDENCE_KIND:
        errors.append(f"kind must be {EVIDENCE_KIND!r} (Simulated evidence only).")
    gen = raw.get("generatedAt")
    if not isinstance(gen, str) or len(gen.strip()) > MAX_ISO_LEN or parse_iso(gen) is None:
        errors.append(f"generatedAt must be ISO-8601 (at most {MAX_ISO_LEN} characters).")
    dv = raw.get("dataVersion")
    if not isinstance(dv, str) or not dv.strip() or len(dv) > MAX_ISO_LEN:
        errors.append(f"dataVersion must be a non-empty string of at most {MAX_ISO_LEN} characters.")

    cov = raw.get("coverage")
    if not isinstance(cov, dict):
        errors.append("coverage must be an object.")
    else:
        extra = sorted(set(cov.keys()) - set(EVIDENCE_COVERAGE_KEYS))
        if extra:
            errors.append(f"coverage unknown keys rejected: {', '.join(extra)}.")
        miss = [k for k in EVIDENCE_COVERAGE_KEYS if k not in cov]
        if miss:
            errors.append(f"coverage missing required keys: {', '.join(miss)}.")
        counts_ok = True
        for key in ("exact", "approx", "unmodeled"):
            val = cov.get(key)
            if not is_int(val) or val < 0:
                errors.append(f"coverage.{key} must be a non-negative integer.")
                counts_ok = False
        if counts_ok:
            exact, approx, unmodeled = cov["exact"], cov["approx"], cov["unmodeled"]
            total = exact + approx + unmodeled
            _validate_pct_field(errors, "coverage.exactPct", cov.get("exactPct"), _pct(exact, total))
            _validate_pct_field(errors, "coverage.approxPct", cov.get("approxPct"), _pct(approx, total))
            _validate_pct_field(errors, "coverage.modeledPct", cov.get("modeledPct"), _pct(exact + approx, total))
            _validate_pct_field(errors, "coverage.unmodeledPct", cov.get("unmodeledPct"), _pct(unmodeled, total))
        else:
            for key in ("exactPct", "approxPct", "modeledPct", "unmodeledPct"):
                _validate_pct_field(errors, f"coverage.{key}", cov.get(key))

    dummy = raw.get("dummy")
    if not isinstance(dummy, dict):
        errors.append("dummy must be an object.")
    else:
        extra = sorted(set(dummy.keys()) - set(EVIDENCE_DUMMY_KEYS))
        if extra:
            errors.append(f"dummy unknown keys rejected: {', '.join(extra)}.")
        miss = [k for k in EVIDENCE_DUMMY_KEYS if k not in dummy]
        if miss:
            errors.append(f"dummy missing required keys: {', '.join(miss)}.")
        dmg = dummy.get("expectedDamage")
        if not is_number(dmg) or dmg < 0:
            errors.append("dummy.expectedDamage must be a non-negative number.")
        ttk = dummy.get("ttkTurns")
        if ttk is not None and (not is_number(ttk) or ttk < 0):
            errors.append("dummy.ttkTurns must be null or a non-negative number.")
        speed = dummy.get("speed")
        if not is_number(speed) or speed < 0:
            errors.append("dummy.speed must be a non-negative number.")
        cons = dummy.get("consistencyPct")
        if not is_number(cons) or not (0 <= cons <= 100):
            errors.append("dummy.consistencyPct must be a number 0..100.")

    enemy = raw.get("enemy")
    if not isinstance(enemy, dict):
        errors.append("enemy must be an object.")
    else:
        allowed_enemy = set(EVIDENCE_ENEMY_REQUIRED) | set(EVIDENCE_ENEMY_OPTIONAL)
        extra = sorted(set(enemy.keys()) - allowed_enemy)
        if extra:
            errors.append(f"enemy unknown keys rejected: {', '.join(extra)}.")
        miss = [k for k in EVIDENCE_ENEMY_REQUIRED if k not in enemy]
        if miss:
            errors.append(f"enemy missing required keys: {', '.join(miss)}.")
        surv = enemy.get("survivabilityPct")
        if not is_number(surv) or not (0 <= surv <= 100):
            errors.append("enemy.survivabilityPct must be a number 0..100.")
        control = enemy.get("control")
        if not is_number(control) or control < 0:
            errors.append("enemy.control must be a non-negative number.")
        rel = enemy.get("reliabilityPct")
        if not is_number(rel) or not (0 <= rel <= 100):
            errors.append("enemy.reliabilityPct must be a number 0..100.")
        e_ttk = enemy.get("ttkTurns")
        if e_ttk is not None and (not is_number(e_ttk) or e_ttk < 0):
            errors.append("enemy.ttkTurns must be null or a non-negative number.")
        if "enemyHpRemainingPct" in enemy:
            rem = enemy.get("enemyHpRemainingPct")
            if not is_number(rem) or not (0 <= rem <= 100):
                errors.append("enemy.enemyHpRemainingPct must be a number 0..100.")

    if "score" in raw:
        score = raw.get("score")
        if not is_number(score) or not (0 <= score <= 100):
            errors.append("score must be a number 0..100.")
    if "assumptionsCount" in raw:
        count = raw.get("assumptionsCount")
        if not is_int(count) or count < 0:
            errors.append("assumptionsCount must be a non-negative integer.")
    return errors


def clean_evidence(raw: dict) -> dict:
    """Return a deterministic key-ordered copy of a validated evidence object."""
    cov = raw["coverage"]
    dummy = raw["dummy"]
    enemy = raw["enemy"]
    out = {
        "kind": EVIDENCE_KIND,
        "generatedAt": raw["generatedAt"].strip(),
        "dataVersion": raw["dataVersion"].strip(),
        "coverage": {k: cov[k] for k in EVIDENCE_COVERAGE_KEYS},
        "dummy": {k: dummy[k] for k in EVIDENCE_DUMMY_KEYS},
        "enemy": {k: enemy[k] for k in EVIDENCE_ENEMY_REQUIRED},
    }
    if "enemyHpRemainingPct" in enemy:
        out["enemy"]["enemyHpRemainingPct"] = enemy["enemyHpRemainingPct"]
    if "score" in raw:
        out["score"] = raw["score"]
    if "assumptionsCount" in raw:
        out["assumptionsCount"] = raw["assumptionsCount"]
    return out


# ---------------------------------------------------------------------------
# Reactions
# ---------------------------------------------------------------------------
def validate_reactions(raw) -> list[str]:
    """Validate an optional GitHub reaction snapshot. Returns error messages.

    Shape: {up, down, heart, laugh, hooray, confused, rocket, eyes, total, net, capturedAt}
    where up = GitHub '+1', down = GitHub '-1', net = up - down and
    total = sum of every reaction content count. Missing contents must be 0.
    """
    errors: list[str] = []
    if not isinstance(raw, dict):
        return ["must be an object."]
    unknown = sorted(set(raw.keys()) - set(REACTIONS_TOP_KEYS))
    if unknown:
        errors.append(f"unknown keys rejected: {', '.join(unknown)}.")
    missing = sorted(set(REACTIONS_TOP_KEYS) - set(raw.keys()))
    if missing:
        errors.append(f"missing required keys: {', '.join(missing)}.")
    if compact_size(raw) > REACTIONS_MAX_BYTES:
        errors.append(f"is too large (max {REACTIONS_MAX_BYTES} bytes).")
    captured = raw.get("capturedAt")
    if not isinstance(captured, str) or len(captured.strip()) > MAX_ISO_LEN or parse_iso(captured) is None:
        errors.append(f"capturedAt must be ISO-8601 (at most {MAX_ISO_LEN} characters).")
    sum_counts = 0
    counts_ok = True
    for key in REACTION_COUNT_KEYS:
        value = raw.get(key)
        if not is_int(value) or value < 0 or value > MAX_REACTION_COUNT:
            errors.append(f"{key} must be a non-negative integer.")
            counts_ok = False
        else:
            sum_counts += value
    total = raw.get("total")
    if not is_int(total) or total < 0 or total > MAX_REACTION_COUNT * len(REACTION_COUNT_KEYS):
        errors.append("total must be a non-negative integer.")
    elif counts_ok and total != sum_counts:
        errors.append(f"total ({total}) must equal the sum of reaction counts ({sum_counts}).")
    net = raw.get("net")
    up, down = raw.get("up"), raw.get("down")
    if not is_int(net):
        errors.append("net must be an integer (up - down).")
    elif is_int(up) and is_int(down) and net != up - down:
        errors.append(f"net ({net}) must equal up - down ({up - down}).")
    return errors


def clean_reactions(raw: dict) -> dict:
    counts = {key: int(raw[key]) for key in REACTION_COUNT_KEYS}
    return {
        **counts,
        "total": int(raw["total"]),
        "net": int(raw["net"]),
        "capturedAt": raw["capturedAt"].strip(),
    }


def empty_reaction_counts() -> dict:
    return {key: 0 for key in REACTION_COUNT_KEYS}


def make_reactions(contents: dict | None, captured_at: str) -> dict:
    """Build a canonical reactions object from GitHub reaction content -> count.

    Accepts GitHub content names ('+1', '-1', 'heart', ...) and/or canonical
    field names ('up', 'down', ...). Missing contents are 0.
    """
    counts = empty_reaction_counts()
    aliases = {"+1": "up", "-1": "down"}
    for key, value in (contents or {}).items():
        canonical = aliases.get(key, key)
        if canonical in counts and is_int(value) and value >= 0:
            counts[canonical] += value
    return {
        **counts,
        "total": sum(counts.values()),
        "net": counts["up"] - counts["down"],
        "capturedAt": captured_at,
    }


def reactions_from_votes(votes, captured_at: str) -> dict:
    """Build a canonical reactions object from an iru-api vote summary.

    Accepts the flat aggregate fields (``up``, ``down``, ``heart``, ...) or a
    nested ``reactions`` object. Unknown/invalid counts are treated as 0.
    """
    source = votes if isinstance(votes, dict) else {}
    nested = source.get("reactions") if isinstance(source.get("reactions"), dict) else None
    counts = empty_reaction_counts()
    for key in REACTION_COUNT_KEYS:
        value = source.get(key)
        if (not is_int(value) or value < 0) and nested is not None:
            value = nested.get(key)
        if is_int(value) and value >= 0:
            counts[key] = value
    return make_reactions(counts, captured_at)


# ---------------------------------------------------------------------------
# Issue number
# ---------------------------------------------------------------------------
def validate_issue_number(raw) -> list[str]:
    """Validate optional issueNumber: absent/null or an integer >= 1."""
    if raw is None:
        return []
    if not is_int(raw) or raw < 1 or raw > MAX_ISSUE_NUMBER:
        return ["must be null/absent or a positive integer (>= 1)."]
    return []


def issue_number_from_url(url) -> int | None:
    """Extract a GitHub issue number from a github.com/<owner>/<repo>/issues/N URL."""
    if not isinstance(url, str):
        return None
    match = GITHUB_ISSUE_URL_RE.match(url.strip())
    if not match:
        return None
    try:
        n = int(match.group(1))
    except ValueError:
        return None
    return n if 1 <= n <= MAX_ISSUE_NUMBER else None


# ---------------------------------------------------------------------------
# Supersedes + revisionHistory
# ---------------------------------------------------------------------------
def validate_supersedes(raw) -> list[str]:
    errors: list[str] = []
    if not isinstance(raw, str):
        return ["must be a string referencing a previous approved slug or submissionId."]
    text = raw.strip()
    if not text:
        return ["must be a non-empty slug or submissionId."]
    if len(text) > SUPERSEDES_MAX:
        errors.append(f"must be at most {SUPERSEDES_MAX} characters.")
    if "\n" in text or "\r" in text:
        errors.append("must be a single line.")
    if CONTROL_RE.search(text):
        errors.append("contains unsupported control characters.")
    if not (SLUG_RE.match(text) or SUBMISSION_ID_RE.match(text)):
        errors.append("must be a lowercase kebab-case slug or sub_<id> submissionId.")
    return errors


def validate_revision_history(raw, *, published_revision: int | None = None) -> list[str]:
    errors: list[str] = []
    if not isinstance(raw, list):
        return ["must be a list of revision entries."]
    if len(raw) > REVISION_HISTORY_MAX_ITEMS:
        errors.append(f"must have at most {REVISION_HISTORY_MAX_ITEMS} entries.")
    if compact_size(raw) > REVISION_HISTORY_MAX_BYTES:
        errors.append(f"is too large (max {REVISION_HISTORY_MAX_BYTES} bytes).")
    previous = 0
    for idx, entry in enumerate(raw):
        label = f"revisionHistory[{idx + 1}]"
        if not isinstance(entry, dict):
            errors.append(f"{label} must be an object.")
            continue
        unknown = sorted(set(entry.keys()) - REVISION_ENTRY_ALLOWED)
        if unknown:
            errors.append(f"{label} unknown keys rejected: {', '.join(unknown)}.")
        missing = sorted(REVISION_ENTRY_REQUIRED - set(entry.keys()))
        if missing:
            errors.append(f"{label} missing required keys: {', '.join(missing)}.")
        rev = entry.get("revision")
        if not is_int(rev) or rev < 1:
            errors.append(f"{label}.revision must be an integer >= 1.")
        else:
            if rev <= previous:
                errors.append(f"{label}.revision must be strictly increasing.")
            previous = max(previous, rev)
            if published_revision is not None and rev >= published_revision:
                errors.append(
                    f"{label}.revision ({rev}) must be lower than publishedRevision ({published_revision})."
                )
        if "submissionId" in entry and entry.get("submissionId") is not None:
            sid = entry.get("submissionId")
            if not isinstance(sid, str) or not SUBMISSION_ID_RE.match(sid):
                errors.append(f"{label}.submissionId must be a sub_<id> string or null.")
        if "approvedAt" in entry and entry.get("approvedAt") is not None:
            at = entry.get("approvedAt")
            if not isinstance(at, str) or len(at.strip()) > MAX_ISO_LEN or parse_iso(at) is None:
                errors.append(f"{label}.approvedAt must be ISO-8601 or null.")
        if "supersedes" in entry and entry.get("supersedes") is not None:
            errors.extend(f"{label}.{e}" for e in validate_supersedes(entry.get("supersedes")))
        if "title" in entry and entry.get("title") is not None:
            title = entry.get("title")
            if not isinstance(title, str) or not title.strip() or len(title.strip()) > 120:
                errors.append(f"{label}.title must be a non-empty string of at most 120 characters.")
            elif "\n" in title or "\r" in title or CONTROL_RE.search(title):
                errors.append(f"{label}.title must be a single line of safe text.")
    return errors


def clean_revision_history(raw: list) -> list[dict]:
    out: list[dict] = []
    for entry in raw:
        item: dict = {"revision": int(entry["revision"])}
        if entry.get("submissionId") is not None:
            item["submissionId"] = entry["submissionId"]
        if entry.get("approvedAt") is not None:
            item["approvedAt"] = entry["approvedAt"].strip()
        if entry.get("supersedes") is not None:
            item["supersedes"] = entry["supersedes"].strip()
        if entry.get("title") is not None:
            item["title"] = entry["title"].strip()
        out.append(item)
    return out


# ---------------------------------------------------------------------------
# Spell Gem capacity rules (mirrors src/lib/gems.ts)
# ---------------------------------------------------------------------------
# base defaultSlots
# + manual slot override (slot.gemSlotBonus, clamped to 0..8; temporary/extra
#   sources such as Ethereal/temporary gems are not counted automatically)
# + artifact Trick Slot materials with key SPELLGEMSLOTS (+1 each)
# + enabled Nether blueprint extraGemSlots, clamped to 0..estimatedMaxSpellSlots
# + active perks:
#     perk:evoker:expanded-mind       +1 per rank (all creatures)
#     perk:animator:gray-matter       +1 per rank (Animatus only)
#     perk:druid:sovereignty          +1 per missing party member
#     perk:unassigned:taste-for-treasure  +5 (Guardian only)
# + active traits:
#     trait:adept-wizarding           +1 all creatures (does not stack)
#     trait:spell-tap                 +3 holder
#     trait:prismagic                 +3 holder
#     trait:conduit-strike            +1 holder per unique party class
#     trait:master-of-shapeshifters   +1 per Shapeshifter, Shapeshifters only
#     trait:proof-is-in-the-pudding   +1 per Dumpling, Dumplings only
#
# Anointments apply their perk without requiring its home specialization, at
# rank 1 (matching Atlas TS behavior).
def _clamp_rank(perk: dict[str, Any] | None, raw: Any) -> int:
    if not isinstance(perk, dict):
        return 0
    try:
        max_rank = max(0, int(round(float(perk.get("ranks") or 0))))
    except (TypeError, ValueError):
        max_rank = 0
    try:
        n = int(round(float(raw)))
    except (TypeError, ValueError):
        return 0
    return max(0, min(max_rank, n))


def active_perk_rank(
    build: dict[str, Any],
    perk: dict[str, Any] | None,
    specs_by_id: dict[str, dict[str, Any]],
) -> int:
    if not isinstance(perk, dict):
        return 0
    perk_id = perk.get("id")
    spec_id = build.get("specializationId")
    own_spec = bool(spec_id) and spec_id == perk.get("specId")
    spec = specs_by_id.get(spec_id) if own_spec and spec_id else None
    belongs = own_spec and (spec is None or perk_id in (spec.get("perkIds") or []))
    ranks = build.get("perkRanks") if isinstance(build.get("perkRanks"), dict) else {}
    spec_rank = _clamp_rank(perk, ranks.get(perk_id, 0)) if belongs else 0
    anointments = build.get("anointments") if isinstance(build.get("anointments"), list) else []
    anointed = perk_id in anointments
    if anointed:
        max_rank = max(0, int(round(float(perk.get("ranks") or 0))))
        return max(spec_rank, min(1, max_rank))
    return spec_rank


def _matches_species(creature: dict[str, Any] | None, token: str) -> bool:
    if not isinstance(creature, dict):
        return False
    needle = token.strip().casefold()
    if not needle:
        return False
    return any(
        isinstance(creature.get(k), str) and creature[k].strip().casefold() == needle
        for k in ("name", "race", "family")
    )


def _primary(slot: Any, creatures_by_id: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    if not isinstance(slot, dict):
        return None
    cid = slot.get("creatureId")
    return creatures_by_id.get(cid) if isinstance(cid, str) else None


def _effective_class(slot: Any, creatures_by_id: dict[str, dict[str, Any]]) -> str | None:
    if not isinstance(slot, dict) or not slot.get("creatureId"):
        return None
    fid = slot.get("fusionId")
    if isinstance(fid, str):
        fusion = creatures_by_id.get(fid)
        if isinstance(fusion, dict) and fusion.get("klass"):
            return fusion["klass"]
    primary = _primary(slot, creatures_by_id)
    return primary.get("klass") if isinstance(primary, dict) else None


def _trait_refs(slot: Any, creatures_by_id: dict[str, dict[str, Any]], traits_by_id: dict[str, dict[str, Any]]) -> list[tuple[str, int, str]]:
    """Return (traitId, slotIndex, source) refs for a slot; empty when no creature."""
    if not isinstance(slot, dict) or not slot.get("creatureId"):
        return []
    refs: list[tuple[str, int, str]] = []
    primary = _primary(slot, creatures_by_id)
    tid = primary.get("traitId") if isinstance(primary, dict) else None
    if isinstance(tid, str) and tid in traits_by_id:
        refs.append((tid, 0, "Innate"))
    fid = slot.get("fusionId")
    if isinstance(fid, str):
        fusion = creatures_by_id.get(fid)
        ftid = fusion.get("traitId") if isinstance(fusion, dict) else None
        if isinstance(ftid, str) and ftid in traits_by_id:
            refs.append((ftid, 0, "Fused"))
    atid = slot.get("artifactTraitId")
    if isinstance(atid, str) and atid in traits_by_id:
        refs.append((atid, 0, "Artifact Trait"))
    nether = slot.get("nether") if isinstance(slot.get("nether"), dict) else {}
    if nether.get("enabled"):
        for nid in nether.get("traitIds") or []:
            if isinstance(nid, str) and nid in traits_by_id:
                refs.append((nid, 0, "Nether Stone"))
    return refs


def _party_trait_refs(
    build: dict[str, Any],
    creatures_by_id: dict[str, dict[str, Any]],
    traits_by_id: dict[str, dict[str, Any]],
) -> list[tuple[str, int, str]]:
    out: list[tuple[str, int, str]] = []
    party = build.get("party") if isinstance(build.get("party"), list) else []
    for i, slot in enumerate(party):
        for tid, _, source in _trait_refs(slot, creatures_by_id, traits_by_id):
            out.append((tid, i, source))
    return out


MANUAL_GEM_SLOT_CAP = 8
PERSONALITY_STATS = ("health", "attack", "intelligence", "defense", "speed")


def personality_id_set(rules: Any) -> set[str]:
    """Known personality ids from rules.personalities (curated core.json)."""
    rows = rules.get("personalities") if isinstance(rules, dict) else None
    if not isinstance(rows, list):
        return set()
    return {
        row["id"].strip()
        for row in rows
        if isinstance(row, dict) and isinstance(row.get("id"), str) and row["id"].strip()
    }


def normalize_personality_id(value: Any, valid_ids: set[str] | None = None) -> str | None:
    """Trimmed explicit personality id, or None when invalid/unknown."""
    if not isinstance(value, str):
        return None
    trimmed = value.strip()
    if not trimmed or len(trimmed) > 80:
        return None
    if valid_ids is not None and trimmed not in valid_ids:
        return None
    return trimmed


def manual_gem_slot_bonus(slot: Any) -> int:
    """Mirror src/lib/gems.ts clampManualGemSlotBonus: whole number 0..8, invalid -> 0."""
    raw = slot.get("gemSlotBonus") if isinstance(slot, dict) else None
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        return 0
    if not math.isfinite(raw):
        return 0
    return max(0, min(MANUAL_GEM_SLOT_CAP, int(math.floor(float(raw) + 0.5))))


# ---------------------------------------------------------------------------
# Additive per-item notes (`build.itemNotes`)
# ---------------------------------------------------------------------------
# Mirrors src/lib/itemNotes.ts. Keys are stable refs:
#   slot|artifact|nether|gems:<1-6>, relic:<relicId>, card:<cardSetId>, guild:<guildId>
# Optional field: approved records / shared builds written before it remain valid.
ITEM_NOTES_MAX_ENTRIES = 64
ITEM_NOTE_MAX = 500
ITEM_NOTE_KEY_MAX = 120
ITEM_NOTE_SLOT_RE = re.compile(r"^(?:slot|artifact|nether|gems):[1-6]$")
ITEM_NOTE_ENTITY_RE = re.compile(r"^(?:relic|card|guild):[^\s\x00-\x1f\x7f]{1,110}$")
_ITEM_NOTE_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_ITEM_NOTE_HTML_RE = re.compile(r"<\s*/?\s*[a-zA-Z!?][^>]*>")
_ITEM_NOTE_SCRIPT_RE = re.compile(r"\b(?:javascript|vbscript)\s*:", re.I)
_ITEM_NOTE_EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)


def item_note_key_ok(key: Any) -> bool:
    if not isinstance(key, str) or not key or len(key) > ITEM_NOTE_KEY_MAX or key != key.strip():
        return False
    return bool(ITEM_NOTE_SLOT_RE.match(key) or ITEM_NOTE_ENTITY_RE.match(key))


def item_note_text_problem(text: str) -> str | None:
    if _ITEM_NOTE_CONTROL_RE.search(text):
        return "contains unsupported control characters"
    if _ITEM_NOTE_HTML_RE.search(text) or _ITEM_NOTE_SCRIPT_RE.search(text):
        return "contains HTML or script markup; plain text only"
    if _ITEM_NOTE_EMAIL_RE.search(text):
        return "contains an email address; remove personal contact details"
    return None


def validate_item_notes(raw) -> list[str]:
    """Validate optional build.itemNotes. Returns error messages (empty when valid)."""
    errors: list[str] = []
    if not isinstance(raw, dict):
        return ["must be an object mapping note keys to text."]
    if len(raw) > ITEM_NOTES_MAX_ENTRIES:
        errors.append(f"has too many entries (max {ITEM_NOTES_MAX_ENTRIES}).")
    for key, value in raw.items():
        if not item_note_key_ok(key):
            errors.append(f"key {key!r} is not a supported note reference.")
            continue
        if not isinstance(value, str):
            errors.append(f"value for {key!r} must be a string.")
            continue
        text = value.replace("\r\n", "\n").replace("\r", "\n").strip()
        if len(text) > ITEM_NOTE_MAX:
            errors.append(f"value for {key!r} is too long (max {ITEM_NOTE_MAX} characters).")
        problem = item_note_text_problem(text)
        if problem:
            errors.append(f"value for {key!r} {problem}.")
    return errors


def clean_item_notes(raw) -> dict[str, str]:
    """Trimmed canonical itemNotes dict (sorted keys, blanks/invalid dropped)."""
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for key in sorted(raw.keys()):
        if len(out) >= ITEM_NOTES_MAX_ENTRIES:
            break
        if not item_note_key_ok(key):
            continue
        value = raw.get(key)
        if not isinstance(value, str):
            continue
        text = value.replace("\r\n", "\n").replace("\r", "\n").strip()[:ITEM_NOTE_MAX]
        if not text:
            continue
        out[key] = text
    return out


def canonical_item_notes(raw, build: Any = None) -> dict[str, str]:
    """Clean itemNotes and drop slot/nether duplicates already mirrored in legacy fields."""
    notes = clean_item_notes(raw)
    if isinstance(build, dict):
        party = build.get("party") if isinstance(build.get("party"), list) else []
        for i, slot in enumerate(party[:6]):
            if not isinstance(slot, dict):
                continue
            legacy_slot = slot.get("notes")
            legacy_slot_text = (
                legacy_slot.replace("\r\n", "\n").replace("\r", "\n").strip()
                if isinstance(legacy_slot, str) else ""
            )
            skey = f"slot:{i + 1}"
            if notes.get(skey) and legacy_slot_text and notes[skey] == legacy_slot_text:
                notes.pop(skey, None)
            nether = slot.get("nether") if isinstance(slot.get("nether"), dict) else {}
            legacy_nether = nether.get("note")
            legacy_nether_text = (
                legacy_nether.replace("\r\n", "\n").replace("\r", "\n").strip()
                if isinstance(legacy_nether, str) else ""
            )
            nkey = f"nether:{i + 1}"
            if notes.get(nkey) and legacy_nether_text and notes[nkey] == legacy_nether_text:
                notes.pop(nkey, None)
    return notes


def allowed_gem_slots(
    build: dict[str, Any],
    slot: Any,
    slot_index: int,
    *,
    rules: dict[str, Any],
    artifact_mods: list[dict[str, Any]],
    specs: list[dict[str, Any]],
    perks: list[dict[str, Any]],
    traits: list[dict[str, Any]],
    creatures: list[dict[str, Any]],
) -> int:
    """Legal Spell Gem count for one party slot, matching src/lib/gems.ts."""
    rules = rules if isinstance(rules, dict) else {}
    gem_rules = rules.get("spellGemRules") if isinstance(rules.get("spellGemRules"), dict) else {}
    try:
        base = max(0, int(round(float(gem_rules.get("defaultSlots", 3)))))
    except (TypeError, ValueError):
        base = 3
    nether_rules = rules.get("netherStoneRules") if isinstance(rules.get("netherStoneRules"), dict) else {}
    try:
        nether_cap = max(0, int(round(float(nether_rules.get("estimatedMaxSpellSlots", 8)))))
    except (TypeError, ValueError):
        nether_cap = 8
    try:
        party_size = max(1, int(round(float((rules.get("teamRules") or {}).get("partySize", 6)))))
    except (TypeError, ValueError):
        party_size = 6

    art_mods_by_id = {m.get("id"): m for m in artifact_mods if isinstance(m, dict)}
    specs_by_id = {s.get("id"): s for s in specs if isinstance(s, dict)}
    perks_by_id = {p.get("id"): p for p in perks if isinstance(p, dict)}
    traits_by_id = {t.get("id"): t for t in traits if isinstance(t, dict)}
    creatures_by_id = {c.get("id"): c for c in creatures if isinstance(c, dict)}
    party = build.get("party") if isinstance(build.get("party"), list) else []
    slot = slot if isinstance(slot, dict) else {}

    total = base
    total += manual_gem_slot_bonus(slot)

    artifact = slot.get("artifact") if isinstance(slot.get("artifact"), dict) else {}
    trick_slots = artifact.get("trickSlots") if isinstance(artifact.get("trickSlots"), list) else []
    for mod_id in trick_slots:
        if isinstance(mod_id, str) and (art_mods_by_id.get(mod_id) or {}).get("key") == "SPELLGEMSLOTS":
            total += 1

    nether = slot.get("nether") if isinstance(slot.get("nether"), dict) else {}
    if nether.get("enabled"):
        try:
            extra = int(round(float(nether.get("extraGemSlots") or 0)))
        except (TypeError, ValueError):
            extra = 0
        total += max(0, min(nether_cap, extra))

    target = _primary(slot, creatures_by_id)

    def perk_rank(perk_id: str) -> int:
        return active_perk_rank(build, perks_by_id.get(perk_id), specs_by_id)

    # Perks
    rank = perk_rank("perk:evoker:expanded-mind")
    if rank > 0:
        total += rank
    rank = perk_rank("perk:animator:gray-matter")
    if rank > 0 and _matches_species(target, "Animatus"):
        total += rank
    rank = perk_rank("perk:druid:sovereignty")
    if rank > 0:
        filled = sum(1 for s in party[:party_size] if isinstance(s, dict) and s.get("creatureId"))
        total += max(0, party_size - filled)
    rank = perk_rank("perk:unassigned:taste-for-treasure")
    if rank > 0 and _matches_species(target, "Guardian"):
        total += 5

    # Traits
    party_refs = _party_trait_refs(build, creatures_by_id, traits_by_id)
    own_refs = [r for r in party_refs if r[1] == slot_index]
    party_trait_ids = {r[0] for r in party_refs}

    if "trait:adept-wizarding" in party_trait_ids:
        total += 1
    for tid, amount in (("trait:spell-tap", 3), ("trait:prismagic", 3)):
        if any(r[0] == tid for r in own_refs):
            total += amount
    conduit_count = sum(1 for r in own_refs if r[0] == "trait:conduit-strike")
    if conduit_count > 0:
        classes = {
            k
            for s in party
            if (k := _effective_class(s, creatures_by_id))
        }
        total += len(classes) * conduit_count
    if "trait:master-of-shapeshifters" in party_trait_ids and _matches_species(target, "Shapeshifter"):
        count = sum(
            1 for s in party
            if isinstance(s, dict) and s.get("creatureId")
            and _matches_species(_primary(s, creatures_by_id), "Shapeshifter")
        )
        total += max(0, count)
    if "trait:proof-is-in-the-pudding" in party_trait_ids and _matches_species(target, "Dumpling"):
        count = sum(
            1 for s in party
            if isinstance(s, dict) and s.get("creatureId")
            and _matches_species(_primary(s, creatures_by_id), "Dumpling")
        )
        total += max(0, count)

    return total


# ---------------------------------------------------------------------------
# Spell Gem class permissions (mirrors src/lib/gems.ts gemClassPermission)
# ---------------------------------------------------------------------------
_GEM_SWAP_CLASS_BY_KEY = {
    "SWAPCHAOS": "Chaos",
    "SWAPDEATH": "Death",
    "SWAPLIFE": "Life",
    "SWAPSWAPSORCERY": "Sorcery",
    "SWAPSORCERY": "Sorcery",
    "SWAPNATURE": "Nature",
}
_EVOKER_MASTERY_BY_CLASS = {
    "Chaos": "perk:evoker:chaos-mastery",
    "Death": "perk:evoker:death-mastery",
    "Life": "perk:evoker:life-mastery",
    "Nature": "perk:evoker:nature-mastery",
    "Sorcery": "perk:evoker:sorcery-mastery",
}
_HOLDER_ANY_CLASS_TRAITS = (
    ("trait:prismagic", "Prismagic"),
    ("trait:yowl", "Yowl!"),
    ("trait:maow", "Maow!"),
    ("trait:hisss", "Hisss!"),
    ("trait:chattering-chant", "Chattering Chant"),
    ("trait:thrillful-trills", "Thrillful Trills"),
    ("trait:purrr", "Purrr"),
)


def _all_filled_are_species(party: list[Any], creatures_by_id: dict[str, dict[str, Any]], token: str) -> bool:
    filled = [s for s in party if isinstance(s, dict) and s.get("creatureId")]
    if not filled:
        return False
    return all(_matches_species(_primary(s, creatures_by_id), token) for s in filled)


def gem_class_permission(
    build: Any,
    slot_index: int,
    spell: Any,
    gem_property_ids: Any = None,
    *,
    specs: list[dict[str, Any]],
    perks: list[dict[str, Any]],
    traits: list[dict[str, Any]],
    creatures: list[dict[str, Any]],
    gem_props: list[dict[str, Any]],
) -> dict[str, Any]:
    """Class-legality check for one Spell Gem, matching src/lib/gems.ts gemClassPermission."""
    build = build if isinstance(build, dict) else {}
    party = build.get("party") if isinstance(build.get("party"), list) else []
    slot = party[slot_index] if isinstance(slot_index, int) and 0 <= slot_index < len(party) and isinstance(party[slot_index], dict) else {}
    specs_by_id = {s.get("id"): s for s in specs if isinstance(s, dict)}
    perks_by_id = {p.get("id"): p for p in perks if isinstance(p, dict)}
    traits_by_id = {t.get("id"): t for t in traits if isinstance(t, dict)}
    creatures_by_id = {c.get("id"): c for c in creatures if isinstance(c, dict)}
    gem_props_by_id = {g.get("id"): g for g in gem_props if isinstance(g, dict)}

    creature_class = _effective_class(slot, creatures_by_id)
    gem_class: str | None = None
    if isinstance(gem_property_ids, list):
        for pid in gem_property_ids:
            if not isinstance(pid, str) or not pid:
                continue
            prop = gem_props_by_id.get(pid)
            if not prop:
                continue
            swapped = _GEM_SWAP_CLASS_BY_KEY.get(str(prop.get("key") or "").upper())
            if swapped:
                gem_class = swapped
    if gem_class is None and isinstance(spell, dict) and isinstance(spell.get("klass"), str):
        gem_class = spell.get("klass")
    if not creature_class or not gem_class:
        return {
            "allowed": True,
            "gem_class": gem_class,
            "creature_class": creature_class,
            "sources": [],
            "reason": "No class conflict.",
        }
    if gem_class == creature_class:
        return {
            "allowed": True,
            "gem_class": gem_class,
            "creature_class": creature_class,
            "sources": [],
            "reason": f"Matches the creature's class ({creature_class}).",
        }

    refs = _party_trait_refs(build, creatures_by_id, traits_by_id)
    own_refs = [r for r in refs if r[1] == slot_index]
    party_trait_ids = {r[0] for r in refs}
    own_trait_ids = {r[0] for r in own_refs}
    target = _primary(slot, creatures_by_id)
    sources: list[str] = []
    if "trait:pandora" in party_trait_ids:
        sources.append("Pandora (all creatures can equip any class)")
    if "trait:master-of-gemlings" in party_trait_ids and _all_filled_are_species(party, creatures_by_id, "Gemling"):
        sources.append("Master of Gemlings (all party creatures are Gemlings)")
    if "trait:spectrometry" in party_trait_ids and _matches_species(target, "Spelljuggler"):
        sources.append("Spectrometry (your Spelljugglers can equip any class)")
    for tid, label in _HOLDER_ANY_CLASS_TRAITS:
        if tid in own_trait_ids:
            sources.append(f"{label} (this creature can equip any class)")
    spell_name = spell.get("name") if isinstance(spell, dict) and isinstance(spell.get("name"), str) else ""
    if "trait:powerful-draw" in own_trait_ids and re.search(r"arrow", spell_name, re.I):
        sources.append("Powerful Draw (this creature can equip Arrow spells from any class)")

    mastery_id = _EVOKER_MASTERY_BY_CLASS.get(gem_class)
    if mastery_id:
        perk = perks_by_id.get(mastery_id)
        if perk is not None and active_perk_rank(build, perk, specs_by_id) > 0:
            sources.append(f"{perk.get('name', mastery_id)} (Evoker) — {perk.get('text', '')}")
    if not sources:
        try:
            pattern = re.compile(
                rf"can equip {re.escape(gem_class)} Spell Gems,? regardless of their class",
                re.I,
            )
        except re.error:
            pattern = None
        if pattern is not None:
            for perk in perks:
                if (
                    isinstance(perk, dict)
                    and active_perk_rank(build, perk, specs_by_id) > 0
                    and pattern.search(str(perk.get("text") or ""))
                ):
                    sources.append(f"{perk.get('name', perk.get('id', 'perk'))} — {perk.get('text', '')}")

    allowed = bool(sources)
    reason = (
        f"{gem_class} gem allowed by {'; '.join(sources)}."
        if allowed
        else f"{gem_class} gem is off-class for a {creature_class} creature."
    )
    return {
        "allowed": allowed,
        "gem_class": gem_class,
        "creature_class": creature_class,
        "sources": sources,
        "reason": reason,
    }
