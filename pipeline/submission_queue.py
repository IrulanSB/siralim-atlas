#!/usr/bin/env python3
"""Owner triage helper for Shared builds submissions (iru-api admin backend or legacy GitHub issues).

With IRU_API_URL (or --api-url) set, the queue uses the iru-api v4 admin API with
ADMIN_TOKEN (env var, or local fallback C:\\Windows\\Temp\\opencode\\iru-api\\.admin-token.txt):

  python pipeline/submission_queue.py list --check
  python pipeline/submission_queue.py list --status held
  python pipeline/submission_queue.py show sub_abc123
  python pipeline/submission_queue.py approve sub_abc123 --note "Tested at RD 90"
  python pipeline/submission_queue.py needs-changes sub_abc123 --note "Add the artifact tier"
  python pipeline/submission_queue.py reject sub_abc123 --note "Not a legal build"
  python pipeline/submission_queue.py merge sub_dup --target sub_keep
  python pipeline/submission_queue.py delete sub_abc123

Without IRU_API_URL the legacy GitHub issue flow still works
(`gh issue list`/`gh issue view`, dispatch to publish_submission.py --issue N).

  python pipeline/submission_queue.py list
  python pipeline/submission_queue.py list --check
  python pipeline/submission_queue.py show 42
  python pipeline/submission_queue.py approve 42 --note "Tested at RD 90"
  python pipeline/submission_queue.py refresh-reactions cleric-wall

All external commands/HTTP go through injectable wrappers (`publish_submission.run_command`
and `urllib.request.urlopen`), so tests can mock them. Actions dispatch to
pipeline/publish_submission.py so approve/decline/needs-changes share one implementation.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "pipeline") not in sys.path:
    sys.path.insert(0, str(ROOT / "pipeline"))

import approve_submission as approve  # noqa: E402
import build_shared_library as builder  # noqa: E402
import iru_api  # noqa: E402
import publish_submission as publish  # noqa: E402
from shared_fields import issue_number_from_url, validate_reactions  # noqa: E402

DEFAULT_REPO = publish.DEFAULT_REPO
DEFAULT_LIMIT = 30
API_QUEUE_STATUSES = ("pending", "in_review", "held", "needs_changes", "declined", "approved", "all")
ISSUE_URL_SEARCH_RE = re.compile(
    r"https://(?:www\.)?github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/issues/(\d+)",
    re.I,
)


def build_queue_list_command(repo: str, limit: int = DEFAULT_LIMIT) -> list[str]:
    return [
        "gh", "issue", "list",
        "--repo", repo,
        "--label", "submission",
        "--label", "status:pending",
        "--state", "open",
        "--json", "number,title,author,createdAt,labels",
        "--limit", str(limit),
    ]


def resolve_source(args: argparse.Namespace) -> tuple[str, str | None]:
    """Pick the iru-api admin backend when IRU_API_URL/--api-url is set, else legacy GitHub."""
    explicit = getattr(args, "api_url", None)
    if iru_api.is_api_configured(explicit):
        return "api", iru_api.resolve_api_url(explicit)
    return "github", None


def _api_error_message(exc: Exception) -> str:
    return str(exc)


def fetch_api_queue(status: str = "pending", limit: int = DEFAULT_LIMIT, offset: int | None = None,
                    api_url: str | None = None) -> dict:
    normalized = str(status or "pending").strip().lower().replace("-", "_")
    if normalized == "needs_changes":
        normalized = "needs_changes"
    if normalized not in API_QUEUE_STATUSES:
        raise RuntimeError(f"status must be one of: {', '.join(API_QUEUE_STATUSES)}.")
    try:
        data = iru_api.fetch_queue(status=normalized, limit=limit, offset=offset, base_url=api_url)
    except iru_api.IruApiError as exc:
        raise RuntimeError(_api_error_message(exc)) from None
    if not isinstance(data.get("submissions"), list):
        raise RuntimeError("iru-api admin queue response did not include a submissions list.")
    return data


def fetch_api_submission(submission_id: str, api_url: str | None = None) -> dict:
    try:
        return iru_api.fetch_submission(str(submission_id), base_url=api_url)
    except iru_api.IruApiError as exc:
        raise RuntimeError(_api_error_message(exc)) from None


def _submission_credit(submission: dict) -> str:
    for candidate in (submission.get("credit"), submission.get("author")):
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()
    meta = submission.get("meta")
    if isinstance(meta, dict) and isinstance(meta.get("credit"), str) and meta["credit"].strip():
        return meta["credit"].strip()
    return "?"


def _submission_id(submission: dict) -> str:
    for key in ("id", "submissionId"):
        value = submission.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return "?"


def format_api_queue_table(submissions: list[dict], *, now: datetime | None = None,
                           preflight: dict[str, str] | None = None) -> str:
    if not submissions:
        return "No submissions in this queue."
    rows: list[tuple[str, str, str, str, str, str]] = []
    for sub in submissions:
        if not isinstance(sub, dict):
            continue
        sid = _submission_id(sub)
        age = format_age(sub.get("createdAt"), now)
        credit = _submission_credit(sub)
        author = f"@{credit}" if credit != "?" else "?"
        status = str(sub.get("status") or "?")
        if sub.get("held"):
            status += " (held)"
        title = str(sub.get("title") or "(untitled)").replace("\n", " ").strip()
        pf = ""
        if preflight is not None:
            pf = preflight.get(sid, "")
        rows.append((sid, age, author, status, title, pf))
    id_w = max(2, len("ID"), *(len(r[0]) for r in rows))
    age_w = max(3, len("AGE"), *(len(r[1]) for r in rows))
    author_w = max(6, len("AUTHOR"), *(len(r[2]) for r in rows))
    status_w = max(6, len("STATUS"), *(len(r[3]) for r in rows))
    title_w = min(max(5, len("TITLE"), *(len(r[4]) for r in rows)), 60)
    header = (
        f"{'ID':<{id_w}}  {'AGE':<{age_w}}  {'AUTHOR':<{author_w}}  "
        f"{'STATUS':<{status_w}}  {'TITLE':<{title_w}}"
    )
    if preflight is not None:
        header += "  PREFLIGHT"
    lines = [header]
    for sid, age, author, status, title, pf in rows:
        title_disp = title if len(title) <= title_w else title[: title_w - 1] + "…"
        line = (
            f"{sid:<{id_w}}  {age:<{age_w}}  {author:<{author_w}}  "
            f"{status:<{status_w}}  {title_disp:<{title_w}}"
        )
        if preflight is not None:
            line += f"  {pf}"
        lines.append(line.rstrip())
    return "\n".join(lines)


def preflight_packet_object(packet, atlas: approve.AtlasData | None = None) -> tuple[bool, str, list[str], list[str], dict | None]:
    """Validate a packet object. Returns (ok, summary, errors, warnings, packet)."""
    if not isinstance(packet, dict):
        return False, "fail (no packet)", ["packet must be a JSON object."], [], None
    try:
        atlas = atlas or approve.AtlasData(approve.DATA_DIR)
    except (OSError, ValueError, KeyError) as exc:
        return False, f"fail (data unavailable: {exc})", [str(exc)], [], packet
    try:
        size = approve.packet_compact_size(packet)
    except (TypeError, ValueError):
        size = 0
    errors, warnings = approve.validate_packet(packet, atlas, size)
    if errors:
        return False, f"fail ({len(errors)} error{'s' if len(errors) != 1 else ''})", errors, warnings, packet
    if warnings:
        return True, f"ok ({len(warnings)} warning{'s' if len(warnings) != 1 else ''})", errors, warnings, packet
    return True, "ok", errors, warnings, packet


def preflight_submission(detail: dict, atlas: approve.AtlasData | None = None) -> tuple[bool, str, list[str], list[str], dict | None]:
    """Convert an iru-api admin submission detail to a packet and validate it."""
    try:
        atlas = atlas or approve.AtlasData(approve.DATA_DIR)
    except (OSError, ValueError, KeyError) as exc:
        return False, f"fail (data unavailable: {exc})", [str(exc)], [], None
    try:
        packet = approve.packet_from_backend_submission(detail, atlas)
    except (TypeError, ValueError, KeyError) as exc:
        return False, f"fail (invalid submission: {exc})", [str(exc)], [], None
    return preflight_packet_object(packet, atlas)


def _parse_iso(value) -> datetime | None:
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


def format_age(created_at, now: datetime | None = None) -> str:
    created = _parse_iso(created_at)
    if created is None:
        return "?"
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    seconds = max(0, int((now - created).total_seconds()))
    if seconds < 60:
        return "now"
    minutes = seconds // 60
    if minutes < 60:
        return f"{minutes}m"
    hours = minutes // 60
    if hours < 48:
        return f"{hours}h"
    days = hours // 24
    return f"{days}d"


def author_login(author) -> str:
    if isinstance(author, dict):
        login = author.get("login")
        return str(login) if isinstance(login, str) and login else "?"
    if isinstance(author, str) and author.strip():
        return author.strip()
    return "?"


def parse_issue_list_json(text: str) -> list[dict]:
    try:
        data = json.loads(text)
    except ValueError as exc:
        raise RuntimeError(f"could not parse `gh issue list` output: {exc}")
    if not isinstance(data, list):
        raise RuntimeError("`gh issue list` did not return a JSON list.")
    issues: list[dict] = []
    for item in data:
        if not isinstance(item, dict):
            continue
        number = item.get("number")
        if not isinstance(number, int) or isinstance(number, bool):
            continue
        issues.append(item)
    return issues


def fetch_pending_issues(repo: str, limit: int = DEFAULT_LIMIT) -> list[dict]:
    cmd = build_queue_list_command(repo, limit)
    try:
        proc = publish.run_command(cmd)
    except FileNotFoundError:
        raise RuntimeError("GitHub CLI (`gh`) was not found. Install it and authenticate with `gh auth login`.")
    if proc.returncode != 0:
        raise RuntimeError(f"`gh issue list` failed: {publish._output_tail(proc) or 'unknown error'}")
    return parse_issue_list_json(proc.stdout)


def format_queue_table(issues: list[dict], *, now: datetime | None = None,
                       preflight: dict[int, str] | None = None) -> str:
    if not issues:
        return "No pending submissions (labels: submission, status:pending)."
    rows: list[tuple[str, str, str, str, str]] = []
    for issue in issues:
        number = str(issue.get("number", "?"))
        age = format_age(issue.get("createdAt"), now)
        author = f"@{author_login(issue.get('author'))}" if author_login(issue.get("author")) != "?" else "?"
        title = str(issue.get("title") or "(untitled)").replace("\n", " ").strip()
        status = ""
        if preflight is not None and issue.get("number") in preflight:
            status = preflight[issue["number"]]
        rows.append((number, age, author, title, status))
    num_w = max(3, len("#"), *(len(r[0]) for r in rows))
    age_w = max(3, len("AGE"), *(len(r[1]) for r in rows))
    author_w = max(6, len("AUTHOR"), *(len(r[2]) for r in rows))
    title_w = max(5, len("TITLE"), *(len(r[3]) for r in rows))
    title_w = min(title_w, 60)
    header = f"{'#':>{num_w}}  {'AGE':<{age_w}}  {'AUTHOR':<{author_w}}  {'TITLE':<{title_w}}"
    if preflight is not None:
        header += "  PREFLIGHT"
    lines = [header]
    for num, age, author, title, status in rows:
        title_disp = title if len(title) <= title_w else title[: title_w - 1] + "…"
        line = f"{num:>{num_w}}  {age:<{age_w}}  {author:<{author_w}}  {title_disp:<{title_w}}"
        if preflight is not None:
            line += f"  {status}"
        lines.append(line.rstrip())
    return "\n".join(lines)


def preflight_packet(issue: dict, atlas: approve.AtlasData | None = None) -> tuple[bool, str, list[str], list[str], dict | None]:
    """Validate the packet embedded in an issue body. Returns (ok, summary, errors, warnings, packet)."""
    body = issue.get("body") if isinstance(issue.get("body"), str) else ""
    try:
        packet = approve.extract_packet(body)
    except ValueError as exc:
        return False, f"fail (no packet: {exc})", [str(exc)], [], None
    return preflight_packet_object(packet, atlas)


def _cmd_list_api(args: argparse.Namespace, api_url: str | None) -> int:
    try:
        data = fetch_api_queue(
            getattr(args, "status", "pending"),
            args.limit,
            getattr(args, "offset", None),
            api_url,
        )
    except (RuntimeError, iru_api.IruApiError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    submissions = data["submissions"]
    if args.json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0
    preflight: dict[str, str] | None = None
    if args.check:
        preflight = {}
        try:
            atlas = approve.AtlasData(Path(args.data_dir))
        except (OSError, ValueError, KeyError) as exc:
            print(f"ERROR: could not load Atlas data from {args.data_dir}: {exc}", file=sys.stderr)
            return 2
        for sub in submissions:
            sid = _submission_id(sub) if isinstance(sub, dict) else "?"
            if sid == "?":
                continue
            try:
                detail = fetch_api_submission(sid, api_url)
                _ok, summary, _errors, _warnings, _packet = preflight_submission(detail, atlas)
                preflight[sid] = summary
            except RuntimeError as exc:
                preflight[sid] = f"fail (submission fetch: {exc})"
    print(format_api_queue_table(submissions, preflight=preflight))
    if submissions:
        print(
            f"\n{len(submissions)} submission{'s' if len(submissions) != 1 else ''}. "
            "Next: python pipeline/submission_queue.py show <ID>"
        )
    return 0


def cmd_list(args: argparse.Namespace) -> int:
    try:
        source, api_url = resolve_source(args)
    except iru_api.IruApiError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    if source == "api":
        return _cmd_list_api(args, api_url)
    try:
        issues = fetch_pending_issues(args.repo, args.limit)
    except RuntimeError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(issues, ensure_ascii=False, indent=2))
        return 0
    preflight: dict[int, str] | None = None
    if args.check:
        preflight = {}
        try:
            atlas = approve.AtlasData(Path(args.data_dir))
        except (OSError, ValueError, KeyError) as exc:
            print(f"ERROR: could not load Atlas data from {args.data_dir}: {exc}", file=sys.stderr)
            return 2
        for issue in issues:
            try:
                full = publish.fetch_issue(issue["number"], args.repo)
                _ok, summary, _errors, _warnings, _packet = preflight_packet(full, atlas)
                preflight[issue["number"]] = summary
            except RuntimeError as exc:
                preflight[issue["number"]] = f"fail (issue fetch: {exc})"
    print(format_queue_table(issues, preflight=preflight))
    if not args.json and issues:
        print(f"\n{len(issues)} pending submission{'s' if len(issues) != 1 else ''}. Next: python pipeline/submission_queue.py show <N>")
    return 0


def _cmd_show_api(args: argparse.Namespace, api_url: str | None) -> int:
    submission_id = str(args.number).strip()
    try:
        detail = fetch_api_submission(submission_id, api_url)
    except RuntimeError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    sid = _submission_id(detail)
    meta = detail.get("meta") if isinstance(detail.get("meta"), dict) else {}
    print(f"Submission {sid}: {detail.get('title') or '(untitled)'}")
    author = _submission_credit(detail)
    print(f"  author: {author}")
    status = detail.get("status") or "?"
    held = " (held)" if detail.get("held") else ""
    revision = detail.get("revisionNumber", detail.get("revision", "—"))
    print(f"  status: {status}{held} · revision: {revision}")
    print(f"  created: {detail.get('createdAt') or '—'} · updated: {detail.get('updatedAt') or '—'}")
    supersedes = detail.get("supersedes") or meta.get("supersedes")
    print(f"  supersedes: {supersedes or '—'}")
    reviewer_note = detail.get("reviewerNote")
    if isinstance(reviewer_note, str) and reviewer_note.strip():
        print(f"  reviewer note: {reviewer_note.strip()}")
    reasons = detail.get("filterReasonCodes")
    if isinstance(reasons, list) and reasons:
        print(f"  filter reasons: {', '.join(str(item) for item in reasons)}")
    votes = detail.get("votes") if isinstance(detail.get("votes"), dict) else None
    if votes:
        print(
            f"  votes: up {votes.get('up', 0)} · down {votes.get('down', 0)} · "
            f"total {votes.get('total', 0)} · net {votes.get('net', 0)}"
        )

    try:
        atlas = approve.AtlasData(Path(args.data_dir))
    except (OSError, ValueError, KeyError) as exc:
        print(f"ERROR: could not load Atlas data from {args.data_dir}: {exc}", file=sys.stderr)
        return 2
    ok, summary, errors, warnings, packet = preflight_submission(detail, atlas)
    print(f"  preflight: {summary}")
    if isinstance(packet, dict):
        content = packet.get("content") if isinstance(packet.get("content"), dict) else {}
        build = content.get("build") if isinstance(content.get("build"), dict) else {}
        party = build.get("party") if isinstance(build.get("party"), list) else []
        creatures = sum(1 for s in party[:6] if isinstance(s, dict) and s.get("creatureId"))
        print(f"  packet: {packet.get('submissionId', '?')} · formatVersion {packet.get('formatVersion', '?')}")
        print(f"  title: {content.get('title', '?')} · credit: {content.get('credit', '?')}")
        print(f"  stage: {content.get('stage', '?')} · RD: {content.get('rd', '—')} · creatures: {creatures}/6")
    for warning in warnings:
        print(f"  WARN: {warning}")
    for error in errors:
        print(f"  ERROR: {error}")
    if ok:
        print(f"Next: python pipeline/submission_queue.py approve {sid}")
    else:
        print("Not ready: fix the preflight errors, or use needs-changes/reject with --note.")
    return 0


def cmd_show(args: argparse.Namespace) -> int:
    try:
        source, api_url = resolve_source(args)
    except iru_api.IruApiError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    if source == "api":
        return _cmd_show_api(args, api_url)
    try:
        issue_number = int(str(args.number).strip())
    except ValueError:
        print("ERROR: GitHub issue number must be a positive integer.", file=sys.stderr)
        return 2
    try:
        issue = publish.fetch_issue(issue_number, args.repo)
    except RuntimeError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    labels = []
    raw_labels = issue.get("labels")
    if isinstance(raw_labels, list):
        for label in raw_labels:
            if isinstance(label, dict) and isinstance(label.get("name"), str):
                labels.append(label["name"])
            elif isinstance(label, str):
                labels.append(label)
    body = issue.get("body") or ""
    print(f"Issue #{issue_number}: {issue.get('title') or '(untitled)'}")
    print(f"  author: @{author_login(issue.get('author'))}")
    print(f"  url: {issue.get('url') or '—'}")
    print(f"  labels: {', '.join(labels) if labels else '—'}")
    supersedes = approve.extract_supersedes_from_body(body)
    print(f"  supersedes: {supersedes or '—'}")

    try:
        atlas = approve.AtlasData(Path(args.data_dir))
    except (OSError, ValueError, KeyError) as exc:
        print(f"ERROR: could not load Atlas data from {args.data_dir}: {exc}", file=sys.stderr)
        return 2
    ok, summary, errors, warnings, packet = preflight_packet(issue, atlas)
    print(f"  preflight: {summary}")
    if isinstance(packet, dict):
        content = packet.get("content") if isinstance(packet.get("content"), dict) else {}
        build = content.get("build") if isinstance(content.get("build"), dict) else {}
        party = build.get("party") if isinstance(build.get("party"), list) else []
        creatures = sum(1 for s in party[:6] if isinstance(s, dict) and s.get("creatureId"))
        print(f"  packet: {packet.get('submissionId', '?')} · formatVersion {packet.get('formatVersion', '?')}")
        print(f"  title: {content.get('title', '?')} · credit: {content.get('credit', '?')}")
        print(f"  stage: {content.get('stage', '?')} · RD: {content.get('rd', '—')} · creatures: {creatures}/6")
    for warning in warnings:
        print(f"  WARN: {warning}")
    for error in errors:
        print(f"  ERROR: {error}")
    if ok:
        print(f"Next: python pipeline/submission_queue.py approve {issue_number}")
    else:
        print(f"Not ready: fix the preflight errors, or use needs-changes/reject with --note.")
    return 0


def _dispatch_publish(argv: list[str], publisher_main=None) -> int:
    fn = publisher_main or publish.main
    return int(fn(argv))


def cmd_approve(args: argparse.Namespace, publisher_main=None) -> int:
    extra = list(args.extra or [])
    if iru_api.is_api_configured(getattr(args, "api_url", None)):
        argv: list[str] = ["--submission", str(args.number)]
        if getattr(args, "api_url", None):
            argv.extend(["--api-url", args.api_url])
        argv.extend(extra)
        return _dispatch_publish(argv, publisher_main)
    argv = ["--issue", str(args.number)]
    if "--repo" not in extra:
        argv.extend(["--repo", args.repo])
    argv.extend(extra)
    return _dispatch_publish(argv, publisher_main)


def cmd_status_action(args: argparse.Namespace, status: str, publisher_main=None) -> int:
    flag = "--needs-changes" if status == "needs-changes" else "--reject"
    if iru_api.is_api_configured(getattr(args, "api_url", None)):
        argv = ["--submission", str(args.number), flag, "--note", args.note]
        if getattr(args, "api_url", None):
            argv.extend(["--api-url", args.api_url])
        if args.dry_run:
            argv.append("--dry-run")
        if args.no_gh:
            argv.append("--no-gh")
        return _dispatch_publish(argv, publisher_main)
    argv = ["--issue", str(args.number), flag, "--note", args.note, "--repo", args.repo]
    if args.dry_run:
        argv.append("--dry-run")
    if args.no_gh:
        argv.append("--no-gh")
    return _dispatch_publish(argv, publisher_main)


def cmd_delete(args: argparse.Namespace) -> int:
    submission_id = str(args.id).strip()
    if not submission_id:
        print("ERROR: submission id is required.", file=sys.stderr)
        return 2
    if args.dry_run:
        print(f"Dry run — would delete submission {submission_id} via the iru-api admin API.")
        return 0
    try:
        data = iru_api.delete_submission(submission_id, base_url=getattr(args, "api_url", None))
    except iru_api.IruApiError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    deleted_id = data.get("id") if isinstance(data.get("id"), str) else submission_id
    if data.get("ok") is False or data.get("deleted") is False:
        print(f"ERROR: delete failed: {json.dumps(data, ensure_ascii=False)}", file=sys.stderr)
        return 1
    print(f"Deleted submission {deleted_id}.")
    return 0


def cmd_merge(args: argparse.Namespace) -> int:
    source_id = str(args.source).strip()
    target_id = str(args.target).strip()
    if not source_id or not target_id:
        print("ERROR: source and --target submission ids are required.", file=sys.stderr)
        return 2
    if args.dry_run:
        print(f"Dry run — would merge submission {source_id} into {target_id} via the iru-api admin API.")
        return 0
    try:
        data = iru_api.merge_submission(
            source_id, target_id, base_url=getattr(args, "api_url", None)
        )
    except iru_api.IruApiError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    merged = data.get("merged") if isinstance(data.get("merged"), dict) else {}
    final_source = merged.get("sourceId") if isinstance(merged.get("sourceId"), str) else source_id
    final_target = merged.get("targetId") if isinstance(merged.get("targetId"), str) else target_id
    print(f"Merged submission {final_source} into {final_target}.")
    return 0


def issue_number_from_record(record: dict) -> int | None:
    raw = record.get("issueNumber")
    if isinstance(raw, int) and not isinstance(raw, bool) and raw >= 1:
        return raw
    for field in ("sourceUrl", "provenanceNote"):
        value = record.get(field)
        if not isinstance(value, str) or not value:
            continue
        direct = issue_number_from_url(value)
        if direct is not None:
            return direct
        match = ISSUE_URL_SEARCH_RE.search(value)
        if match:
            try:
                return int(match.group(1))
            except ValueError:
                pass
    return None


def cmd_refresh_reactions(args: argparse.Namespace) -> int:
    approved_dir = Path(args.approved_dir)
    data_dir = Path(args.data_dir)
    targets: list[tuple[str, Path, dict]] = []
    if args.slug:
        path = approved_dir / f"{args.slug}.json"
        if not path.exists():
            print(f"ERROR: approved record not found: {path}", file=sys.stderr)
            return 2
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            print(f"ERROR: could not read {path}: {exc}", file=sys.stderr)
            return 2
        if not isinstance(raw, dict):
            print(f"ERROR: {path} is not a JSON object.", file=sys.stderr)
            return 2
        targets.append((args.slug, path, raw))
    else:
        if not approved_dir.exists():
            print(f"No approved records found in {approved_dir}.")
            return 0
        for path in sorted(approved_dir.glob("*.json")):
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if isinstance(raw, dict):
                targets.append((path.stem, path, raw))
    selected: list[tuple[str, Path, dict, int]] = []
    for slug, path, raw in targets:
        issue_number = issue_number_from_record(raw)
        if issue_number is None:
            if args.slug:
                print(f"ERROR: {slug} has no issueNumber or GitHub issue URL to refresh reactions from.", file=sys.stderr)
                return 2
            continue
        selected.append((slug, path, raw, issue_number))
    if not selected:
        print("No issue-sourced approved records to refresh.")
        return 0

    now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    updated: list[tuple[str, Path, dict]] = []
    for slug, path, raw, issue_number in selected:
        reactions, warning = publish.fetch_reactions(issue_number, args.repo, now_iso)
        if warning:
            print(f"WARN: {slug}: {warning}", file=sys.stderr)
        problems = validate_reactions(reactions)
        if problems:
            print(f"ERROR: {slug}: invalid reactions snapshot: {'; '.join(problems)}", file=sys.stderr)
            return 1
        snapshot = (
            f"total {reactions['total']} · net {reactions['net']:+d} "
            f"(up {reactions['up']} / down {reactions['down']})"
        )
        print(f"{slug} (#{issue_number}): reactions {snapshot}")
        if args.dry_run:
            continue
        raw = dict(raw)
        raw["reactions"] = reactions
        updated.append((slug, path, raw))

    if args.dry_run:
        print("Dry run: no files written, nothing committed.")
        return 0
    if not updated:
        return 0

    shard_path = data_dir / "sharedBuilds.json"
    meta_path = data_dir / "meta.json"
    snap = publish.snapshot_files([path for _slug, path, _raw in updated] + [shard_path, meta_path])
    try:
        for _slug, path, raw in updated:
            path.write_text(json.dumps(raw, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        build_code = builder.build_library(data_dir=data_dir, approved_dir=approved_dir)
        if build_code != 0:
            publish.restore_files(snap)
            print("ERROR: shared library rebuild failed; changes rolled back.", file=sys.stderr)
            return 1
        validate_code, validate_output = publish.run_validate_data(data_dir)
        if validate_code != 0:
            publish.restore_files(snap)
            print(f"ERROR: data validation failed:\n{validate_output}", file=sys.stderr)
            return 1
    except OSError as exc:
        publish.restore_files(snap)
        print(f"ERROR: could not update approved records: {exc}", file=sys.stderr)
        return 1

    print(f"Updated reactions snapshot for {len(updated)} approved record{'s' if len(updated) != 1 else ''}.")
    if args.no_commit:
        print("Skipped git commit (--no-commit).")
    else:
        files = [path for _slug, path, _raw in updated] + [shard_path, meta_path]
        names = ", ".join(slug for slug, _p, _r in updated)
        ok, detail = publish.git_commit_files(files, f"Refresh reactions snapshot: {names}")
        if not ok:
            print(f"ERROR: {detail}", file=sys.stderr)
            return 1
        print(f"Committed: Refresh reactions snapshot: {names}")
    print("Next steps: review the commit, push, and deploy (this script never pushes or deploys).")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="submission_queue.py",
        description=(
            "Shared builds submission queue triage (list/show/approve/needs-changes/reject/"
            "delete/merge/refresh-reactions). Uses the iru-api admin backend when IRU_API_URL "
            "or --api-url is set, otherwise the legacy GitHub issue CLI."
        ),
    )
    sub = parser.add_subparsers(dest="command")

    p_list = sub.add_parser("list", help="List pending submissions.")
    p_list.add_argument("--repo", default=DEFAULT_REPO, help="GitHub repository (legacy GitHub mode).")
    p_list.add_argument("--status", default="pending",
                        help="Admin queue status filter in API mode: pending|in_review|held|needs_changes|declined|approved|all.")
    p_list.add_argument("--limit", type=int, default=DEFAULT_LIMIT, help=f"Max submissions (default: {DEFAULT_LIMIT}).")
    p_list.add_argument("--offset", type=int, default=None, help=argparse.SUPPRESS)
    p_list.add_argument("--check", action="store_true", help="Fetch each submission and show preflight validation status.")
    p_list.add_argument("--json", action="store_true", help="Print raw JSON.")
    p_list.add_argument("--api-url", default=None, help="iru-api base URL (defaults to IRU_API_URL env).")
    p_list.add_argument("--data-dir", default=str(approve.DATA_DIR), help=argparse.SUPPRESS)
    p_list.set_defaults(func=cmd_list)

    p_show = sub.add_parser("show", help="Show one submission with packet preflight.")
    p_show.add_argument("number", type=str, metavar="ID|ISSUE", help="Submission id (or slug) in API mode; issue number in GitHub mode.")
    p_show.add_argument("--repo", default=DEFAULT_REPO, help="GitHub repository (legacy GitHub mode).")
    p_show.add_argument("--api-url", default=None, help="iru-api base URL (defaults to IRU_API_URL env).")
    p_show.add_argument("--data-dir", default=str(approve.DATA_DIR), help=argparse.SUPPRESS)
    p_show.set_defaults(func=cmd_show)

    p_approve = sub.add_parser("approve", help="Approve submission ID/issue N (forwards extra flags to publish_submission.py).")
    p_approve.add_argument("number", type=str, metavar="ID|ISSUE", help="Submission id (API mode) or issue number (GitHub mode).")
    p_approve.add_argument("--repo", default=DEFAULT_REPO, help="GitHub repository (legacy GitHub mode).")
    p_approve.add_argument("--api-url", default=None, help="iru-api base URL (defaults to IRU_API_URL env).")
    p_approve.add_argument("extra", nargs=argparse.REMAINDER, help="Extra flags forwarded to publish_submission.py.")
    p_approve.set_defaults(func=cmd_approve, action_kind="approve")

    p_changes = sub.add_parser("needs-changes", help="Request changes on ID/issue N.")
    p_changes.add_argument("number", type=str, metavar="ID|ISSUE", help="Submission id (API mode) or issue number (GitHub mode).")
    p_changes.add_argument("--note", required=True, help="Explanation for the submitter.")
    p_changes.add_argument("--repo", default=DEFAULT_REPO, help="GitHub repository (legacy GitHub mode).")
    p_changes.add_argument("--api-url", default=None, help="iru-api base URL (defaults to IRU_API_URL env).")
    p_changes.add_argument("--dry-run", action="store_true", help="Print the planned action without calling the backend/GitHub.")
    p_changes.add_argument("--no-gh", action="store_true", help="Skip GitHub/API updates.")
    p_changes.set_defaults(func=lambda a: cmd_status_action(a, "needs-changes"), action_kind="needs-changes")

    p_reject = sub.add_parser("reject", help="Decline ID/issue N.")
    p_reject.add_argument("number", type=str, metavar="ID|ISSUE", help="Submission id (API mode) or issue number (GitHub mode).")
    p_reject.add_argument("--note", required=True, help="Explanation for the submitter.")
    p_reject.add_argument("--repo", default=DEFAULT_REPO, help="GitHub repository (legacy GitHub mode).")
    p_reject.add_argument("--api-url", default=None, help="iru-api base URL (defaults to IRU_API_URL env).")
    p_reject.add_argument("--dry-run", action="store_true", help="Print the planned action without calling the backend/GitHub.")
    p_reject.add_argument("--no-gh", action="store_true", help="Skip GitHub/API updates.")
    p_reject.set_defaults(func=lambda a: cmd_status_action(a, "declined"), action_kind="reject")

    p_delete = sub.add_parser("delete", help="Delete a submission via the iru-api admin API.")
    p_delete.add_argument("id", help="Submission id.")
    p_delete.add_argument("--api-url", default=None, help="iru-api base URL (defaults to IRU_API_URL env).")
    p_delete.add_argument("--dry-run", action="store_true", help="Print the planned delete without calling the API.")
    p_delete.set_defaults(func=cmd_delete)

    p_merge = sub.add_parser("merge", help="Merge a duplicate submission into a target via the admin API.")
    p_merge.add_argument("source", help="Duplicate submission id to merge away.")
    p_merge.add_argument("--target", required=True, help="Target submission id to keep.")
    p_merge.add_argument("--api-url", default=None, help="iru-api base URL (defaults to IRU_API_URL env).")
    p_merge.add_argument("--dry-run", action="store_true", help="Print the planned merge without calling the API.")
    p_merge.set_defaults(func=cmd_merge)

    p_refresh = sub.add_parser("refresh-reactions", help="Refresh reaction snapshots for approved issue-sourced records.")
    p_refresh.add_argument("slug", nargs="?", default=None, help="Approved record slug (omit for all).")
    p_refresh.add_argument("--repo", default=DEFAULT_REPO, help="GitHub repository.")
    p_refresh.add_argument("--dry-run", action="store_true", help="Fetch and print counts without writing/committing.")
    p_refresh.add_argument("--no-commit", action="store_true", help="Write + validate but do not commit.")
    p_refresh.add_argument("--data-dir", default=str(approve.DATA_DIR), help=argparse.SUPPRESS)
    p_refresh.add_argument("--approved-dir", default=str(approve.APPROVED_DIR), help=argparse.SUPPRESS)
    p_refresh.set_defaults(func=cmd_refresh_reactions)

    return parser


def main(argv: list[str] | None = None, publisher_main=None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.command is None:
        # Default to the list subcommand when no subcommand is given.
        args = parser.parse_args(["list"])
    if args.command == "approve":
        return cmd_approve(args, publisher_main)
    if args.command in ("needs-changes", "reject"):
        return cmd_status_action(args, "needs-changes" if args.command == "needs-changes" else "declined", publisher_main)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
