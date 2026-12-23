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
