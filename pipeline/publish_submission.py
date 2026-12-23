#!/usr/bin/env python3
"""One-command owner tool: approve (or decline / request changes for) a Shared build submission.

Approve flow (default):
  1. Loads the submission packet from --submission ID (iru-api v4 admin API), --issue N
     (via `gh issue view`), --packet PATH, or --body-file PATH and validates it strictly
     against public/data (reuses approve_submission).
  2. Resolves the slug/revision. `--supersedes SLUG` links this approval to a previous approved
     record (publishedRevision continues from it; revisionHistory keeps prior revisions).
  3. Computes deterministic Simulated evidence via pipeline/sim_evidence.mjs (fail-safe: aborts
     unless --skip-evidence is passed).
  4. Captures reactions: in backend mode from the submission's aggregate votes/reactions; in
     legacy GitHub mode from the issue's GitHub reactions (counts only, never comments).
  5. Writes data/shared/approved/<slug>.json, rebuilds public/data/sharedBuilds.json and the
     meta.json ledger with pipeline/build_shared_library.py, validates all shards with
     pipeline/validate_data.py, and commits those three files with git (unless --no-commit).
  6. Backend mode: PATCHes the submission via the iru-api admin API (status=approved,
     reviewer_note, reviewer, slug, evidence, revision_number, revision_history, supersedes)
     unless --no-gh/--no-api. Legacy GitHub mode: flips the issue status label and posts a
     review comment via `gh` (unless --no-gh). This script NEVER pushes or deploys.

Backend mode requires IRU_API_URL (or --api-url) and ADMIN_TOKEN (env var, or the local fallback
C:\\Windows\\Temp\\opencode\\iru-api\\.admin-token.txt; override with IRU_API_TOKEN_FILE).

Other flows:
  python pipeline/publish_submission.py --submission sub_abc123 --note "Tested at RD 90"
  python pipeline/publish_submission.py --issue 42 --needs-changes --note "Please add the artifact tier"
  python pipeline/publish_submission.py --issue 42 --reject --note "Not a legal build"
  python pipeline/publish_submission.py --issue 43 --slug my-build --supersedes my-build
  python pipeline/publish_submission.py --packet packet.json --dry-run --no-gh
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "pipeline") not in sys.path:
    sys.path.insert(0, str(ROOT / "pipeline"))

import approve_submission as approve  # noqa: E402
import build_shared_library as builder  # noqa: E402
import iru_api  # noqa: E402
from shared_fields import (  # noqa: E402
    clean_evidence,
    issue_number_from_url,
    make_reactions,
    reactions_from_votes,
    validate_evidence,
    validate_reactions,
)

DEFAULT_REPO = approve.DEFAULT_REPO
DEFAULT_REVIEWER = approve.DEFAULT_REVIEWER
SIM_EVIDENCE_SCRIPT = ROOT / "pipeline" / "sim_evidence.mjs"
VALIDATE_SCRIPT = ROOT / "pipeline" / "validate_data.py"
SHARED_BUILD_SITE_BASE = "https://irulansb.github.io/siralim-atlas/#/?shared="

STATUS_LABELS = {
    "approved": "status:approved",
    "needs-changes": "status:needs-changes",
    "declined": "status:declined",
}
DEFAULT_REMOVE_LABELS = {
    "approved": ["status:pending", "status:needs-changes", "status:declined"],
    "needs-changes": ["status:pending", "status:approved", "status:declined"],
    "declined": ["status:pending", "status:approved", "status:needs-changes"],
}
BACKEND_STATUS = {
    "approved": "approved",
    "needs-changes": "needs_changes",
    "declined": "declined",
}


# ---------------------------------------------------------------------------
# Command runner (patched in tests)
# ---------------------------------------------------------------------------
def run_command(cmd: list[str], *, input_text: str | None = None, env: dict | None = None,
                cwd: str | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        input=input_text,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
        env=env,
        cwd=cwd,
    )


def _output_tail(proc: subprocess.CompletedProcess, limit: int = 600) -> str:
    text = ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()
    return text[-limit:] if len(text) > limit else text


# ---------------------------------------------------------------------------
# GitHub helpers
# ---------------------------------------------------------------------------
def fetch_issue(issue_number: int, repo: str) -> dict:
    cmd = [
        "gh", "issue", "view", str(issue_number), "--repo", repo,
        "--json", "title,body,author,url,state,labels",
    ]
    try:
        proc = run_command(cmd)
    except FileNotFoundError:
        raise RuntimeError(
            "GitHub CLI (`gh`) was not found. Install it and authenticate, or use --packet / --body-file instead."
        )
    if proc.returncode != 0:
        raise RuntimeError(f"`gh issue view {issue_number}` failed: {_output_tail(proc) or 'unknown error'}")
    try:
        data = json.loads(proc.stdout)
    except ValueError as exc:
        raise RuntimeError(f"could not parse `gh issue view` output: {exc}")
    if not isinstance(data, dict) or not isinstance(data.get("body"), str):
        raise RuntimeError("`gh issue view` did not return an issue body.")
    return data


def parse_reaction_pages(payload: Any) -> dict[str, int]:
    """Count GitHub reaction contents from `gh api --paginate --slurp` JSON output."""
    counts: dict[str, int] = {}

    def visit(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                visit(item)
        elif isinstance(node, dict):
            content = node.get("content")
            if isinstance(content, str):
                counts[content] = counts.get(content, 0) + 1

    visit(payload)
    return counts


def fetch_reactions(issue_number: int, repo: str, captured_at: str) -> tuple[dict, str | None]:
    """Return (reactions snapshot, warning). Missing gh/reactions yields zero counts + warning."""
    cmd = [
        "gh", "api", "--paginate", "--slurp",
        f"repos/{repo}/issues/{issue_number}/reactions?per_page=100",
    ]
    try:
        proc = run_command(cmd)
    except FileNotFoundError:
        return make_reactions({}, captured_at), "gh was not found; stored zero reaction counts."
    if proc.returncode != 0:
        return make_reactions({}, captured_at), (
            f"could not fetch issue reactions ({_output_tail(proc) or 'gh api failed'}); stored zero counts."
        )
    try:
        payload = json.loads(proc.stdout) if proc.stdout.strip() else []
    except ValueError:
        return make_reactions({}, captured_at), "could not parse issue reactions; stored zero counts."
    counts = parse_reaction_pages(payload)
    return make_reactions(counts, captured_at), None


def status_labels_from_issue(issue: dict | None) -> list[str]:
    labels = issue.get("labels") if isinstance(issue, dict) else None
    names: list[str] = []
    if isinstance(labels, list):
        for label in labels:
            if isinstance(label, dict) and isinstance(label.get("name"), str):
                names.append(label["name"])
            elif isinstance(label, str):
                names.append(label)
    return names


def build_label_edit_command(issue_number: int, repo: str, target_status: str,
                             current_labels: list[str] | None = None) -> list[str]:
    target_label = STATUS_LABELS[target_status]
    if current_labels is not None:
        remove = [l for l in current_labels if l.startswith("status:") and l != target_label]
    else:
        remove = [l for l in DEFAULT_REMOVE_LABELS[target_status] if l != target_label]
    cmd = ["gh", "issue", "edit", str(issue_number), "--repo", repo]
    for label in remove:
        cmd.extend(["--remove-label", label])
    cmd.extend(["--add-label", target_label])
    return cmd


def build_comment_command(issue_number: int, repo: str) -> list[str]:
    return ["gh", "issue", "comment", str(issue_number), "--repo", repo, "--body-file", "-"]


def apply_github_status(issue_number: int, repo: str, target_status: str,
                        comment_body: str, current_labels: list[str] | None,
                        dry_run: bool = False) -> list[str]:
    """Flip the status label + post the review comment. Returns warning messages (never raises)."""
    warnings: list[str] = []
    label_cmd = build_label_edit_command(issue_number, repo, target_status, current_labels)
    comment_cmd = build_comment_command(issue_number, repo)
    if dry_run:
        print(f"  would run: {' '.join(label_cmd)}")
        print("  would post review comment:")
        for line in comment_body.splitlines():
            print(f"    | {line}")
        return warnings
    try:
        proc = run_command(label_cmd)
        if proc.returncode != 0:
            warnings.append(f"label update failed: {_output_tail(proc) or 'gh issue edit failed'}")
    except FileNotFoundError:
        warnings.append("gh was not found; issue labels were not updated.")
        return warnings
    try:
        proc = run_command(comment_cmd, input_text=comment_body)
        if proc.returncode != 0:
            warnings.append(f"review comment failed: {_output_tail(proc) or 'gh issue comment failed'}")
    except FileNotFoundError:
        warnings.append("gh was not found; the review comment was not posted.")
    return warnings


# ---------------------------------------------------------------------------
# Evidence
# ---------------------------------------------------------------------------
def compute_evidence(build: dict, data_dir: Path, generated_at: str | None = None) -> dict:
    """Run pipeline/sim_evidence.mjs for a canonical Build and validate the Simulated summary."""
    node = shutil.which("node") or "node"
    cmd = [node, str(SIM_EVIDENCE_SCRIPT), "--build", "-", "--data-dir", str(data_dir)]
    if generated_at:
        cmd.extend(["--generated-at", generated_at])
    try:
        proc = run_command(cmd, input_text=json.dumps(build, ensure_ascii=False))
    except FileNotFoundError:
        raise RuntimeError("Node.js was not found; cannot compute Simulated evidence (use --skip-evidence to bypass).")
    if proc.returncode != 0:
        detail = _output_tail(proc) or "sim_evidence failed"
        raise RuntimeError(f"Simulated evidence failed: {detail}")
    try:
        evidence = json.loads(proc.stdout)
    except ValueError as exc:
        raise RuntimeError(f"could not parse Simulated evidence output: {exc}")
    problems = validate_evidence(evidence)
    if problems:
        raise RuntimeError("Simulated evidence failed schema validation: " + "; ".join(problems))
    return clean_evidence(evidence)


# ---------------------------------------------------------------------------
# iru-api admin backend helpers (IRU_API_URL + ADMIN_TOKEN)
# ---------------------------------------------------------------------------
def fetch_backend_submission(submission_id: str, api_url: str | None = None) -> dict:
    try:
        return iru_api.fetch_submission(submission_id, base_url=api_url)
    except iru_api.IruApiError as exc:
        raise RuntimeError(str(exc)) from None


def apply_backend_status(
    submission_id: str,
    patch: dict,
    api_url: str | None = None,
) -> dict:
    try:
        return iru_api.patch_submission(submission_id, patch, base_url=api_url)
    except iru_api.IruApiError as exc:
        raise RuntimeError(str(exc)) from None


def skip_backend_mutations(args: argparse.Namespace) -> bool:
    return bool(getattr(args, "no_gh", False) or getattr(args, "no_api", False))


# ---------------------------------------------------------------------------
# Review comments
# ---------------------------------------------------------------------------
def _format_evidence_comment(evidence: dict | None) -> list[str]:
    if not evidence:
        return ["- **Simulated evidence:** skipped (--skip-evidence)."]
    cov = evidence["coverage"]
    dummy = evidence["dummy"]
    enemy = evidence["enemy"]
    ttk = dummy.get("ttkTurns")
    e_ttk = enemy.get("ttkTurns")
    lines = [
        "- **Simulated evidence** (`kind: simulated`, computed by Atlas — not a guarantee):",
        f"  - Coverage: exact {cov['exact']} ({cov['exactPct']}%) · approx {cov['approx']} ({cov['approxPct']}%) · "
        f"unmodeled {cov['unmodeled']} ({cov['unmodeledPct']}%) · modeled {cov['modeledPct']}%",
        f"  - Training Dummy: expected damage {dummy['expectedDamage']:,} · "
        f"TTK {'—' if ttk is None else f'{ttk} turns'} · speed {dummy['speed']} · consistency {dummy['consistencyPct']}%",
        f"  - Enemy attack benchmark: survivability {enemy['survivabilityPct']}% · control {enemy['control']} · "
        f"reliability {enemy['reliabilityPct']}% · TTK {'—' if e_ttk is None else f'{e_ttk} turns'}"
        + (f" · enemy HP left {enemy['enemyHpRemainingPct']}%" if "enemyHpRemainingPct" in enemy else ""),
    ]
    if "score" in evidence:
        lines.append(f"  - Normalized benchmark score: {evidence['score']}/100 (coverage is not scored)")
    return lines


def _format_reactions_comment(reactions: dict | None) -> str:
    if not reactions:
        return "- **Reactions snapshot:** not captured (no issue / disabled)."
    return (
        f"- **Reactions snapshot** (`capturedAt {reactions['capturedAt']}`): total {reactions['total']} · "
        f"net {reactions['net']:+d} (up {reactions['up']} · down {reactions['down']}) · "
        f"heart {reactions['heart']} · laugh {reactions['laugh']} · hooray {reactions['hooray']} · "
        f"confused {reactions['confused']} · rocket {reactions['rocket']} · eyes {reactions['eyes']}"
    )


def build_approved_comment(record: dict, *, evidence: dict | None, reactions: dict | None,
                           author: str | None = None, revision_history: list | None = None,
                           supersedes: str | None = None, warnings: list[str] | None = None) -> str:
    slug = record["slug"]
    link = f"{SHARED_BUILD_SITE_BASE}{slug}"
    revision = record.get("publishedRevision", 1)
    lines: list[str] = [f"## Approved — thank you{' @' + author if author else ''}!"]
    lines.append("")
    lines.append(
        f"Your build **{record['name']}** has been approved and published to the Atlas Shared builds library "
        f"as `shared:{slug}` (revision {revision})."
    )
    lines.append("")
    lines.append(f"- **Published record:** {link}")
    lines.append(f"- **Published revision:** {revision}")
    if record.get("issueNumber"):
        lines.append(f"- **Submission issue:** #{record['issueNumber']}")
    if supersedes:
        lines.append(f"- **Supersedes:** `{supersedes}`")
    if revision_history:
        lines.append(
            "- **Revision history:** "
            + ", ".join(
                f"v{e.get('revision')}" + (f" ({e.get('submissionId')})" if e.get("submissionId") else "")
                for e in revision_history
            )
        )
    lines.extend(_format_evidence_comment(evidence))
    lines.append(_format_reactions_comment(reactions))
    lines.append("- **Review checks:** packet validated against the data snapshot · 0 legality errors · "
                 "public text safety passed · duplicate check passed · owner-reviewed.")
    if record.get("reviewerNote"):
        lines.append(f"- **Reviewer note:** {record['reviewerNote']}")
    for warning in warnings or []:
        lines.append(f"- **Note:** {warning}")
    lines.append("")
    lines.append("Approved builds are published manually by the owner; this issue is closed out with `status:approved`.")
    return "\n".join(lines)


def build_status_comment(status: str, note: str, *, author: str | None = None, slug: str | None = None) -> str:
    mention = f" @{author}" if author else ""
    if status == "needs-changes":
        header = f"## Needs changes{mention}"
        intro = "Thanks for the submission! The owner reviewed it and requested changes before approval."
    else:
        header = f"## Not approved{mention}"
        intro = "Thanks for the submission. The owner reviewed it and it will not be published to Shared builds."
    lines = [header, "", intro, "", f"**Reviewer note:** {note}", ""]
    if status == "needs-changes":
        if slug:
            lines.append(f"Update the build and submit a revision referencing `{slug}` (see the Supersedes field in the issue form). ")
        lines.append("The status label is now `status:needs-changes`; comment here when you have updated the submission.")
    else:
        lines.append("The status label is now `status:declined`. Pending or declined submissions are never published.")
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Revision helpers
# ---------------------------------------------------------------------------
def find_superseded_record(approved_dir: Path, ref: str) -> tuple[str, dict] | None:
    """Find an existing approved record by slug filename or submissionId."""
    target = approved_dir / f"{ref}.json"
    if target.exists():
        try:
            raw = json.loads(target.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raw = None
        if isinstance(raw, dict):
            return target.stem, raw
    if approved_dir.exists():
        for path in sorted(approved_dir.glob("*.json")):
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if isinstance(raw, dict) and raw.get("submissionId") == ref:
                return path.stem, raw
    return None


def _read_json_file(path: Path) -> dict | None:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return raw if isinstance(raw, dict) else None


# ---------------------------------------------------------------------------
# Data write / rebuild / validation / git
# ---------------------------------------------------------------------------
def run_validate_data(data_dir: Path) -> tuple[int, str]:
    env = dict(os.environ)
    env["SIRALIM_ATLAS_DATA_DIR"] = str(data_dir)
    env["PYTHONIOENCODING"] = "utf-8"
    proc = run_command([sys.executable, str(VALIDATE_SCRIPT)], env=env)
    return proc.returncode, ((proc.stdout or "") + (proc.stderr or "")).strip()


def snapshot_files(paths: list[Path]) -> dict[Path, bytes | None]:
    snap: dict[Path, bytes | None] = {}
    for path in paths:
        try:
            snap[path] = path.read_bytes() if path.exists() else None
        except OSError:
            snap[path] = None
    return snap


def restore_files(snap: dict[Path, bytes | None]) -> None:
    for path, data in snap.items():
        try:
            if data is None:
                if path.exists():
                    path.unlink()
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
        except OSError:
            pass


def git_commit_files(files: list[Path], message: str) -> tuple[bool, str]:
    try:
        rels: list[str] = []
        for path in files:
            try:
                rels.append(path.resolve().relative_to(ROOT).as_posix())
            except ValueError:
                rels.append(str(path))
        add = run_command(["git", "add", "--", *rels])
        if add.returncode != 0:
            return False, f"git add failed: {_output_tail(add) or 'unknown error'}"
        commit = run_command(["git", "commit", "-m", message])
        if commit.returncode != 0:
            return False, f"git commit failed: {_output_tail(commit) or 'unknown error'}"
        return True, ((commit.stdout or "") + (commit.stderr or "")).strip()
    except FileNotFoundError:
        return False, "git was not found."


# ---------------------------------------------------------------------------
# Status-change flow (needs-changes / declined)
# ---------------------------------------------------------------------------
def _change_backend_status(args: argparse.Namespace, status: str, note: str) -> int:
    submission_id = str(args.submission).strip()
    reviewer = (getattr(args, "reviewer", None) or DEFAULT_REVIEWER).strip()
    reviewer_error = approve.validate_reviewer(reviewer)
    if reviewer_error:
        print(f"ERROR: {reviewer_error}", file=sys.stderr)
        return 2
    worker_status = BACKEND_STATUS[status]

    detail = None
    author = None
    if not args.dry_run:
        try:
            detail = fetch_backend_submission(submission_id, getattr(args, "api_url", None))
        except RuntimeError as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 2
        credit = detail.get("credit") if isinstance(detail, dict) else None
        if isinstance(credit, str) and credit.strip():
            author = credit.strip()

    comment = build_status_comment(status, note, author=author, slug=getattr(args, "slug", None))
    if args.dry_run:
        print(f"Dry run — would mark submission {submission_id} as {worker_status}.")
        for line in comment.splitlines():
            print(f"  | {line}")
        print("Dry run: no API changes, no files written.")
        return 0

    print(comment)
    if skip_backend_mutations(args):
        print(f"--no-gh/--no-api: skipped updating submission {submission_id}.")
        print(f"Next step: PATCH status={worker_status} and reviewer_note via the admin API.")
        return 0

    patch: dict[str, Any] = {"status": worker_status, "reviewer_note": note}
    if reviewer:
        patch["reviewer"] = reviewer
    slug = getattr(args, "slug", None)
    if isinstance(slug, str) and slug.strip():
        patch["slug"] = slug.strip()
    try:
        apply_backend_status(submission_id, patch, getattr(args, "api_url", None))
    except RuntimeError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    print(f"Updated submission {submission_id}: status={worker_status}; reviewer_note saved.")
    return 0


def change_status(args: argparse.Namespace, status: str) -> int:
    submission_id = getattr(args, "submission", None)
    if not args.issue and not submission_id:
        print("ERROR: --reject / --needs-changes require --issue N or --submission ID.", file=sys.stderr)
        return 2
    note = (args.note or "").strip()
    if not note:
        print(f"ERROR: --{status} requires --note TEXT explaining the decision.", file=sys.stderr)
        return 2
    note_error = approve.validate_reviewer_note(note)
    if note_error:
        print(f"ERROR: {note_error}", file=sys.stderr)
        return 2
    if submission_id:
        return _change_backend_status(args, status, note)

    issue = None
    current_labels: list[str] | None = None
    author = None
    if not args.dry_run:
        try:
            issue = fetch_issue(args.issue, args.repo)
            current_labels = status_labels_from_issue(issue)
            author_info = issue.get("author")
            if isinstance(author_info, dict):
                author = author_info.get("login")
            elif isinstance(author_info, str):
                author = author_info
        except RuntimeError as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 2
    comment = build_status_comment(status, note, author=author, slug=args.slug)
    if args.dry_run:
        print(f"Dry run — would mark issue #{args.issue} as {STATUS_LABELS[status]}.")
        for line in comment.splitlines():
            print(f"  | {line}")
        print("Dry run: no labels changed, no comment posted, no files written.")
        return 0

    print(comment)
    if args.no_gh:
        print(f"--no-gh: skipped label update and comment on issue #{args.issue}.")
        print(f"Next step: update labels to {STATUS_LABELS[status]} and post the note on GitHub.")
        return 0
    warnings = apply_github_status(args.issue, args.repo, status, comment, current_labels)
    for warning in warnings:
        print(f"WARN: {warning}", file=sys.stderr)
    if warnings:
        return 1
    print(f"Updated issue #{args.issue}: {STATUS_LABELS[status]}; posted review comment.")
    return 0


# ---------------------------------------------------------------------------
# Approve flow
# ---------------------------------------------------------------------------
def _load_source(args: argparse.Namespace) -> tuple[dict, int, dict | None, list[str] | None, str | None]:
    """Return (packet, packet_bytes, issue_meta, issue_labels, supersedes_from_body)."""
    issue_meta: dict | None = None
    issue_labels: list[str] | None = None
    body_supersedes: str | None = None
    if args.packet:
        path = Path(args.packet)
        text = path.read_text(encoding="utf-8")
        packet = approve.extract_packet(text)
    elif args.body_file:
        path = Path(args.body_file)
        text = path.read_text(encoding="utf-8")
        packet = approve.extract_packet(text)
        body_supersedes = approve.extract_supersedes_from_body(text)
    else:
        issue = fetch_issue(args.issue, args.repo)
        text = issue.get("body") or ""
        packet = approve.extract_packet(text)
        author = issue.get("author")
        author_login = author.get("login") if isinstance(author, dict) else (author if isinstance(author, str) else None)
        issue_meta = {
            "number": args.issue,
            "url": issue.get("url") if isinstance(issue.get("url"), str) else None,
            "author": author_login,
            "title": issue.get("title"),
        }
        issue_labels = status_labels_from_issue(issue)
        body_supersedes = approve.extract_supersedes_from_body(text)
    packet_size = approve.packet_compact_size(packet)
    if packet_size > approve.PACKET_MAX_BYTES:
        raise ValueError(
            f"submission packet is too large ({packet_size} bytes; limit {approve.PACKET_MAX_BYTES} bytes)."
        )
    return packet, packet_size, issue_meta, issue_labels, body_supersedes


def approve_issue(args: argparse.Namespace) -> int:
    submission_id = getattr(args, "submission", None)
    if not (args.issue or submission_id or args.packet or args.body_file):
        print(
            "ERROR: provide --submission ID, --issue N, --packet PATH, or --body-file PATH.",
            file=sys.stderr,
        )
        return 2
    backend_detail: dict | None = None
    packet: dict = {}
    packet_size = 0
    issue_meta: dict | None = None
    issue_labels: list[str] | None = None
    body_supersedes: str | None = None
    if submission_id:
        try:
            backend_detail = fetch_backend_submission(submission_id, getattr(args, "api_url", None))
        except RuntimeError as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 2
    else:
        try:
            packet, packet_size, issue_meta, issue_labels, body_supersedes = _load_source(args)
        except (OSError, ValueError, RuntimeError) as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 2

    data_dir = Path(args.data_dir)
    approved_dir = Path(args.approved_dir)
    try:
        atlas = approve.AtlasData(data_dir)
    except (OSError, ValueError, KeyError) as exc:
        print(f"ERROR: could not load Atlas data from {data_dir}: {exc}", file=sys.stderr)
        return 2

    if backend_detail is not None:
        try:
            packet = approve.packet_from_backend_submission(backend_detail, atlas)
            packet_size = approve.packet_compact_size(packet)
        except (TypeError, ValueError) as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 2
        if packet_size > approve.PACKET_MAX_BYTES:
            print(
                f"ERROR: submission packet is too large ({packet_size} bytes; limit {approve.PACKET_MAX_BYTES} bytes).",
                file=sys.stderr,
            )
            return 2
        meta = backend_detail.get("meta") if isinstance(backend_detail.get("meta"), dict) else {}
        extras = backend_detail.get("extras") if isinstance(backend_detail.get("extras"), dict) else {}
        raw_supersedes = backend_detail.get("supersedes") or meta.get("supersedes") or extras.get("supersedes")
        body_supersedes = (
            raw_supersedes.strip() if isinstance(raw_supersedes, str) and raw_supersedes.strip() else None
        )
        issue_meta = None
        issue_labels = None

    errors, warnings = approve.validate_packet(packet, atlas, packet_size)
    reviewer_error = approve.validate_reviewer(args.reviewer)
    if reviewer_error:
        errors.append(reviewer_error)
    note_error = approve.validate_reviewer_note(args.note)
    if note_error:
        errors.append(note_error)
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

    # --- supersedes target ---
    supersedes_ref = (args.supersedes or body_supersedes or "").strip() or None
    old_slug: str | None = None
    old_record: dict | None = None
    if supersedes_ref:
        from shared_fields import validate_supersedes

        sup_errors = validate_supersedes(supersedes_ref)
        if sup_errors:
            print(f"ERROR: --supersedes {'; '.join(sup_errors)}", file=sys.stderr)
            return 1
        found = find_superseded_record(approved_dir, supersedes_ref)
        if not found:
            print(
                f"ERROR: --supersedes {supersedes_ref!r} does not match an approved record slug or submissionId in {approved_dir}.",
                file=sys.stderr,
            )
            return 1
        old_slug, old_record = found

    # --- slug ---
    entries, existing_slugs = approve.load_existing_approvals(approved_dir, data_dir)
    requested_slug = args.slug
    if requested_slug is None and old_slug is not None:
        requested_slug = old_slug
    force_effective = bool(args.force or (old_slug is not None and requested_slug == old_slug))
    slug, target_exists, slug_error = approve.choose_slug(
        requested_slug, title, spec_name, entries, existing_slugs, approved_dir, force_effective
    )
    if slug_error or not slug:
        print(f"ERROR: {slug_error or 'could not determine slug'}", file=sys.stderr)
        print("Rejected: no approved file written.", file=sys.stderr)
        return 1
    overwrite = bool(target_exists and force_effective)
    if target_exists and not force_effective:
        print(f"ERROR: approved record already exists at {approved_dir / (slug + '.json')}; use --force to overwrite.", file=sys.stderr)
        return 1

    existing_target = _read_json_file(approved_dir / f"{slug}.json") if overwrite else None

    # --- revision + supersedes linkage ---
    revision_history: list[dict] = []
    supersedes_value: str | None = None
    if old_record is not None and old_slug is not None and old_slug != slug:
        prev_rev = old_record.get("publishedRevision")
        prev_rev_int = prev_rev if isinstance(prev_rev, int) and not isinstance(prev_rev, bool) and prev_rev >= 1 else 1
        published_revision = prev_rev_int + 1
        revision_history = approve.revision_history_with(old_record, published_revision)
        supersedes_value = old_slug
    elif overwrite:
        prev_rev = existing_target.get("publishedRevision") if isinstance(existing_target, dict) else None
        prev_rev_int = prev_rev if isinstance(prev_rev, int) and not isinstance(prev_rev, bool) and prev_rev >= 1 else 0
        published_revision = prev_rev_int + 1
        revision_history = approve.revision_history_with(existing_target, published_revision)
        existing_sup = existing_target.get("supersedes") if isinstance(existing_target, dict) else None
        supersedes_value = (
            (args.supersedes or body_supersedes or "").strip() or None
            or (existing_sup if isinstance(existing_sup, str) and existing_sup.strip() else None)
        )
    else:
        published_revision = 1
        supersedes_value = (args.supersedes or body_supersedes or "").strip() or None
    if supersedes_value == slug:
        supersedes_value = None

    # --- issue number + evidence + reactions ---
    backend_issue_number = None
    if isinstance(backend_detail, dict):
        backend_meta = backend_detail.get("meta") if isinstance(backend_detail.get("meta"), dict) else {}
        backend_extras = backend_detail.get("extras") if isinstance(backend_detail.get("extras"), dict) else {}
        raw_issue_number = backend_meta.get("issueNumber", backend_extras.get("issueNumber"))
        if isinstance(raw_issue_number, int) and not isinstance(raw_issue_number, bool) and raw_issue_number >= 1:
            backend_issue_number = raw_issue_number
    issue_number = None
    for candidate in (
        issue_meta.get("number") if isinstance(issue_meta, dict) else None,
        issue_number_from_url(issue_meta.get("url")) if isinstance(issue_meta, dict) else None,
        backend_issue_number,
        issue_number_from_url(content.get("sourceUrl")),
    ):
        if isinstance(candidate, int) and not isinstance(candidate, bool) and candidate >= 1:
            issue_number = candidate
            break

    now = datetime.now(timezone.utc)
    approved_at = approve.iso_utc(now)
    generated_at = args.generated_at or approved_at
    evidence = None
    if not args.skip_evidence:
        evidence_build = approve.build_for_record(
            raw_build, atlas, slug, f"{spec_name or 'Any spec'} — {title}", approved_at
        )
        try:
            evidence = compute_evidence(evidence_build, data_dir, generated_at=generated_at)
        except RuntimeError as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            print("Rejected: Simulated evidence is required for approval; no approved file written.", file=sys.stderr)
            return 1

    reactions = None
    reaction_warning: str | None = None
    if backend_detail is not None:
        if not args.no_reactions:
            reactions = reactions_from_votes(backend_detail.get("votes"), generated_at)
            reaction_problems = validate_reactions(reactions)
            if reaction_problems:
                print(
                    "ERROR: backend vote summary produced an invalid reactions snapshot: "
                    + "; ".join(reaction_problems),
                    file=sys.stderr,
                )
                return 1
    elif issue_number is not None and not args.no_reactions:
        if args.no_gh:
            reactions = make_reactions({}, generated_at)
            reaction_warning = "--no-gh: reactions not fetched; stored zero counts."
        else:
            reactions, reaction_warning = fetch_reactions(issue_number, args.repo, generated_at)
        if reaction_warning:
            print(f"WARN: {reaction_warning}")

    backend_provenance = None
    if backend_detail is not None:
        backend_provenance = (
            f"Submitted via iru-api backend review (submission {packet['submissionId']})."
        )
    record = approve.build_approved_record(
        packet, atlas, slug, args.reviewer, args.note, issue_meta, now,
        published_revision=published_revision,
        issue_number=issue_number,
        evidence=evidence,
        reactions=reactions,
        supersedes=supersedes_value,
        revision_history=revision_history or None,
        provenance_note=backend_provenance,
    )
    shape_errors = approve.validate_approved_record_shape(record, slug)
    if shape_errors:
        for error in shape_errors:
            print(f"ERROR: {error}", file=sys.stderr)
        print("Rejected: generated record failed schema checks; no approved file written.", file=sys.stderr)
        return 1

    ignore_slugs = {old_slug} if old_slug and old_slug != slug else None
    duplicate_errors = approve.check_duplicates(packet, record, entries, slug, overwrite, approved_dir, ignore_slugs)
    if duplicate_errors:
        for error in duplicate_errors:
            print(f"ERROR: {error}", file=sys.stderr)
        print("Rejected: duplicate submission; no approved file written.", file=sys.stderr)
        return 1

    target_path = approved_dir / f"{slug}.json"
    shard_path = data_dir / "sharedBuilds.json"
    meta_path = data_dir / "meta.json"

    if args.dry_run:
        print(f"Dry run — packet {packet['submissionId']} is valid and ready for approval.")
        print(f"  slug: {slug} · revision: {published_revision} · issue: {issue_number or '—'}")
        if supersedes_value:
            print(f"  supersedes: {supersedes_value}")
        if evidence:
            cov = evidence["coverage"]
            print(
                f"  simulated evidence: coverage {cov['modeledPct']}% modeled "
                f"(exact {cov['exactPct']}% · approx {cov['approxPct']}% · unmodeled {cov['unmodeledPct']}%)"
            )
        if reactions:
            print(f"  reactions: total {reactions['total']} · net {reactions['net']:+d} (up {reactions['up']} / down {reactions['down']})")
        print(f"  would write: {target_path}")
        print(json.dumps(record, ensure_ascii=False, indent=2))
        if backend_detail is not None:
            print("Dry run: no files written, nothing committed, no backend API changes.")
        else:
            print("Dry run: no files written, nothing committed, no GitHub changes.")
        return 0

    # --- write + rebuild + validate (with rollback on failure) ---
    snap = snapshot_files([target_path, shard_path, meta_path])
    try:
        approved_dir.mkdir(parents=True, exist_ok=True)
        target_path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        build_code = builder.build_library(data_dir=data_dir, approved_dir=approved_dir)
        if build_code != 0:
            restore_files(snap)
            print("ERROR: shared library rebuild failed; approved file and shard changes were rolled back.", file=sys.stderr)
            return 1
        validate_code, validate_output = run_validate_data(data_dir)
        if validate_code != 0:
            restore_files(snap)
            print(f"ERROR: data validation failed:\n{validate_output}", file=sys.stderr)
            print("Rejected: changes rolled back.", file=sys.stderr)
            return 1
    except OSError as exc:
        restore_files(snap)
        print(f"ERROR: could not write approved record: {exc}", file=sys.stderr)
        return 1

    action = "Overwrote" if overwrite else "Wrote"
    print(f"{action} {target_path}")
    print(f"  id: shared:{slug} · revision: {published_revision} · submissionId: {packet['submissionId']}")
    if issue_number:
        print(f"  issue: #{issue_number}")
    if supersedes_value:
        print(f"  supersedes: {supersedes_value}")
    print(f"  warnings: {len(warnings)} (allowed, shown above)")
    if reaction_warning:
        print(f"  reaction note: {reaction_warning}")

    if args.no_commit:
        print("Skipped git commit (--no-commit).")
    else:
        files = [target_path, shard_path, meta_path]
        issue_part = f" (#{issue_number})" if issue_number else ""
        message = f"Approve shared build: {record['name']} [{slug} v{published_revision}]{issue_part}"
        ok, detail = git_commit_files(files, message)
        if not ok:
            print(f"ERROR: {detail}", file=sys.stderr)
            print(
                "The approved record and shard were written and validated, but the git commit failed; "
                "review the files, commit manually, and update the issue when ready.",
                file=sys.stderr,
            )
            return 1
        print(f"Committed: {message}")

    # --- backend API status update / GitHub labels + review comment ---
    if backend_detail is not None:
        if skip_backend_mutations(args):
            print("Skipped backend API status update (--no-gh/--no-api).")
        else:
            patch: dict[str, Any] = {
                "status": "approved",
                "reviewer": args.reviewer.strip(),
                "slug": slug,
                "revision_number": published_revision,
            }
            if isinstance(args.note, str) and args.note.strip():
                patch["reviewer_note"] = args.note.strip()
            if evidence is not None:
                patch["evidence"] = evidence
            if revision_history:
                patch["revision_history"] = revision_history
            if supersedes_value:
                patch["supersedes"] = supersedes_value
            try:
                updated = apply_backend_status(
                    packet["submissionId"], patch, getattr(args, "api_url", None)
                )
            except RuntimeError as exc:
                print(f"ERROR: {exc}", file=sys.stderr)
                print(
                    "The approved record and shard were written/validated, but the backend status update "
                    "failed; retry the PATCH or update the submission manually.",
                    file=sys.stderr,
                )
                return 1
            final_status = updated.get("status") if isinstance(updated, dict) else None
            print(
                f"Updated submission {packet['submissionId']}: status={final_status or 'approved'}; "
                f"slug={slug}; reviewer note stored; evidence saved."
            )
            if supersedes_value:
                print(f"  linked supersedes: {supersedes_value}")
    elif args.no_gh:
        print("Skipped GitHub label update and review comment (--no-gh).")
    else:
        comment = build_approved_comment(
            record,
            evidence=evidence,
            reactions=reactions,
            author=(issue_meta or {}).get("author"),
            revision_history=revision_history or None,
            supersedes=supersedes_value,
            warnings=[w for w in [reaction_warning] if w],
        )
        if issue_number is not None:
            gh_warnings = apply_github_status(
                issue_number, args.repo, "approved", comment, issue_labels, dry_run=False
            )
            for warning in gh_warnings:
                print(f"WARN: {warning}", file=sys.stderr)
            if not gh_warnings:
                print(f"Updated issue #{issue_number}: status:approved; posted review comment.")
        else:
            print("No GitHub issue number associated with this packet; skipped label/comment updates.")

    print("Next steps (nothing has been pushed or deployed):")
    if args.no_commit:
        print(f"  1. Review data/shared/approved/{slug}.json and public/data/sharedBuilds.json.")
        print("  2. Commit those files plus public/data/meta.json.")
    else:
        print("  1. Review the commit created above.")
    print("  2. Push the commit and deploy when ready (this script never pushes or deploys).")
    return 0


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="publish_submission.py",
        description=(
            "Owner one-command tool: validate a submission, attach Simulated evidence + reactions, "
            "update the shared library shard, commit locally, and update labels/comments via gh "
            "or status/reviewer_note via the iru-api admin backend (--submission). "
            "Never pushes or deploys."
        ),
    )
    source = parser.add_mutually_exclusive_group(required=False)
    source.add_argument("--submission", metavar="ID", help="Backend submission id (or slug) fetched from the iru-api admin API.")
    source.add_argument("--issue", type=int, metavar="N", help="GitHub issue number to fetch with `gh issue view`.")
    source.add_argument("--packet", metavar="PATH", help="Submission packet JSON file.")
    source.add_argument("--body-file", metavar="PATH", help="Raw markdown issue body file.")
    parser.add_argument("--api-url", default=None, help="iru-api base URL (defaults to IRU_API_URL env).")
    parser.add_argument("--no-api", action="store_true", help="Skip backend API status updates in --submission mode.")
    parser.add_argument("--repo", default=DEFAULT_REPO, help=f"GitHub repository (default: {DEFAULT_REPO}).")
    parser.add_argument("--reviewer", default=DEFAULT_REVIEWER, help=f"Reviewer display name (default: {DEFAULT_REVIEWER}).")
    parser.add_argument("--note", default=None, metavar="TEXT", help="Owner note stored in reviewerNote (or the explanation for --reject/--needs-changes).")
    parser.add_argument("--slug", default=None, help="Explicit lowercase kebab-case slug.")
    parser.add_argument("--force", action="store_true", help="Overwrite an existing approved file with the same slug (increments publishedRevision).")
    parser.add_argument("--supersedes", default=None, metavar="SLUG", help="Previous approved slug or submissionId replaced by this revision.")
    parser.add_argument("--reject", action="store_true", help="Decline the submission (flip to status:declined + post note).")
    parser.add_argument("--needs-changes", action="store_true", help="Request changes (flip to status:needs-changes + post note).")
    parser.add_argument("--skip-evidence", action="store_true", help="Do not compute Simulated evidence (not recommended).")
    parser.add_argument("--no-reactions", action="store_true", help="Do not capture the submission issue reaction snapshot.")
    parser.add_argument("--no-gh", action="store_true", help="Skip GitHub label/comment updates (reactions stored as zeros if an issue is present).")
    parser.add_argument("--no-commit", action="store_true", help="Write + validate files but skip git add/commit.")
    parser.add_argument("--dry-run", action="store_true", help="Validate and print the plan without writing, committing, or calling GitHub.")
    parser.add_argument("--generated-at", default=None, help=argparse.SUPPRESS)
    parser.add_argument("--data-dir", default=str(approve.DATA_DIR), help=argparse.SUPPRESS)
    parser.add_argument("--approved-dir", default=str(approve.APPROVED_DIR), help=argparse.SUPPRESS)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.reject and args.needs_changes:
        parser.error("--reject and --needs-changes are mutually exclusive.")
    if args.reject:
        return change_status(args, "declined")
    if args.needs_changes:
        return change_status(args, "needs-changes")
    return approve_issue(args)


if __name__ == "__main__":
    raise SystemExit(main())
