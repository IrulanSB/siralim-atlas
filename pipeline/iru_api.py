"""Minimal stdlib HTTP client for the iru-api v4 admin endpoints.

The Atlas pipeline talks to the Worker admin API using two values:

* ``IRU_API_URL`` — base URL of the deployed Worker (for example
  ``https://iru-api.iru-api.workers.dev``). An explicit ``--api-url`` CLI flag
  takes precedence.
* ``ADMIN_TOKEN`` — the Bearer token configured as the Worker secret. For
  local development it falls back to reading
  ``C:\\Windows\\Temp\\opencode\\iru-api\\.admin-token.txt`` (override the
  path with ``IRU_API_TOKEN_FILE``).

The token is never logged, echoed, or included in raised error messages.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

DEFAULT_ADMIN_TOKEN_FILE = Path(r"C:\Windows\Temp\opencode\iru-api\.admin-token.txt")
DEFAULT_TIMEOUT_SECONDS = 30
ENV_API_URL = "IRU_API_URL"
ENV_ADMIN_TOKEN = "ADMIN_TOKEN"
ENV_TOKEN_FILE = "IRU_API_TOKEN_FILE"
ENV_LEGACY_TOKEN_FILE = "IRU_API_ADMIN_TOKEN_FILE"


class IruApiError(RuntimeError):
    """Raised when the iru-api request fails or returns a non-OK response."""

    def __init__(
        self,
        message: str,
        *,
        status: int | None = None,
        error: str | None = None,
        body: Any = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.error = error
        self.body = body


def is_api_configured(explicit_url: str | None = None) -> bool:
    """True when an iru-api base URL is supplied or IRU_API_URL is non-empty."""
    raw = explicit_url if explicit_url is not None else os.environ.get(ENV_API_URL, "")
    return isinstance(raw, str) and bool(raw.strip())


def normalize_api_url(raw: str | None) -> str:
    """Validate and normalize an iru-api base URL (https, or http on localhost)."""
    if not isinstance(raw, str) or not raw.strip():
        raise IruApiError(
            "IRU_API_URL is not configured. Set IRU_API_URL to the Worker base URL "
            "(for example https://iru-api.iru-api.workers.dev) or pass --api-url."
        )
    url = raw.strip().rstrip("/")
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise IruApiError(f"IRU_API_URL must be an http(s) URL (got {url!r}).")
    if parsed.scheme != "https" and parsed.hostname not in ("localhost", "127.0.0.1", "::1"):
        raise IruApiError("IRU_API_URL must use https (plain http is only allowed for localhost).")
    return url


def resolve_api_url(explicit_url: str | None = None) -> str:
    raw = explicit_url if explicit_url is not None else os.environ.get(ENV_API_URL, "")
    return normalize_api_url(raw)


def resolve_admin_token(explicit_token: str | None = None) -> str:
    """Return ADMIN_TOKEN from the argument/env, falling back to the local dev file."""
    if isinstance(explicit_token, str) and explicit_token.strip():
        return explicit_token.strip()
    env_token = os.environ.get(ENV_ADMIN_TOKEN, "")
    if env_token.strip():
        return env_token.strip()
    override_path = (
        os.environ.get(ENV_TOKEN_FILE, "").strip()
        or os.environ.get(ENV_LEGACY_TOKEN_FILE, "").strip()
    )
    path = Path(override_path) if override_path else DEFAULT_ADMIN_TOKEN_FILE
    try:
        token = path.read_text(encoding="utf-8").strip()
    except OSError:
        token = ""
    if token:
        return token
    raise IruApiError(
        "ADMIN_TOKEN is not configured and no admin token file was found "
        f"at {path}. Export ADMIN_TOKEN or create that file for local development."
    )


def _safe_json(raw: bytes) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw.decode("utf-8", "replace"))
    except ValueError:
        return None


def request_json(
    method: str,
    path: str,
    *,
    base_url: str | None = None,
    token: str | None = None,
    query: dict[str, Any] | None = None,
    json_body: Any = None,
    timeout: int = DEFAULT_TIMEOUT_SECONDS,
) -> dict[str, Any]:
    """Perform an authenticated admin API request and return the parsed JSON object."""
    base = resolve_api_url(base_url)
    admin_token = resolve_admin_token(token)
    if not path.startswith("/"):
        path = "/" + path
    url = base + path
    if query:
        pairs = [(key, str(value)) for key, value in query.items() if value is not None]
        if pairs:
            url += ("&" if "?" in url else "?") + urllib.parse.urlencode(pairs)

    headers = {
        "Accept": "application/json",
        "Authorization": f"Bearer {admin_token}",
        "User-Agent": "siralim-atlas-pipeline/1.0",
    }
    data: bytes | None = None
    if json_body is not None:
        data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers, method=method.upper())

    label = f"{method.upper()} {path}"
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read()
            status = getattr(response, "status", None)
            if status is None and hasattr(response, "getcode"):
                status = response.getcode()
            status = int(status or 200)
    except urllib.error.HTTPError as exc:
        payload = None
        try:
            payload = _safe_json(exc.read() or b"")
        except Exception:  # pragma: no cover - defensive read of error body
            payload = None
        error_code = payload.get("error") if isinstance(payload, dict) else None
        message = payload.get("message") if isinstance(payload, dict) else None
        detail = (
            f"{error_code}: {message}"
            if error_code and message
            else (message or error_code or f"HTTP {exc.code}")
        )
        raise IruApiError(
            f"iru-api {label} failed ({exc.code}): {detail}",
            status=int(exc.code),
            error=error_code if isinstance(error_code, str) else None,
            body=payload,
        ) from None
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        reason = getattr(exc, "reason", None) or exc
        raise IruApiError(f"iru-api {label} failed: {reason}") from None

    if not raw:
        return {}
    try:
        parsed = json.loads(raw.decode("utf-8", "replace"))
    except ValueError as exc:
        raise IruApiError(
            f"iru-api {label} returned invalid JSON: {exc}",
            status=status,
        ) from None
    if isinstance(parsed, dict):
        if parsed.get("ok") is False:
            error_code = parsed.get("error")
            message = parsed.get("message")
            detail = (
                f"{error_code}: {message}"
                if error_code and message
                else (message or error_code or "request was not ok")
            )
            raise IruApiError(
                f"iru-api {label} failed ({status}): {detail}",
                status=status,
                error=error_code if isinstance(error_code, str) else None,
                body=parsed,
            )
        return parsed
    return {"data": parsed}


def quote_segment(value: str) -> str:
    return urllib.parse.quote(str(value).strip(), safe="")


def fetch_queue(
    *,
    status: str = "pending",
    limit: int = 30,
    offset: int | None = None,
    base_url: str | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    """GET /v1/admin/queue — returns the response envelope (counts + submissions)."""
    query: dict[str, Any] = {"status": status, "limit": limit}
    if offset is not None:
        query["offset"] = offset
    return request_json("GET", "/v1/admin/queue", base_url=base_url, token=token, query=query)


def fetch_submission(
    submission_id: str,
    *,
    base_url: str | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    """GET /v1/admin/submissions/{id} — returns the admin detail submission object."""
    data = request_json(
        "GET",
        f"/v1/admin/submissions/{quote_segment(submission_id)}",
        base_url=base_url,
        token=token,
    )
    submission = data.get("submission")
    if not isinstance(submission, dict):
        raise IruApiError(
            f"iru-api GET /v1/admin/submissions/{submission_id} returned no submission object."
        )
    return submission


def patch_submission(
    submission_id: str,
    patch: dict[str, Any],
    *,
    base_url: str | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    """PATCH /v1/admin/submissions/{id} — returns the updated admin detail object."""
    data = request_json(
        "PATCH",
        f"/v1/admin/submissions/{quote_segment(submission_id)}",
        base_url=base_url,
        token=token,
        json_body=patch,
    )
    submission = data.get("submission")
    return submission if isinstance(submission, dict) else data


def delete_submission(
    submission_id: str,
    *,
    base_url: str | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    """DELETE /v1/admin/submissions/{id}."""
    return request_json(
        "DELETE",
        f"/v1/admin/submissions/{quote_segment(submission_id)}",
        base_url=base_url,
        token=token,
    )


def merge_submission(
    source_id: str,
    target_id: str,
    *,
    base_url: str | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    """POST /v1/admin/submissions/{source}/merge with { targetId }."""
    return request_json(
        "POST",
        f"/v1/admin/submissions/{quote_segment(source_id)}/merge",
        base_url=base_url,
        token=token,
        json_body={"targetId": target_id},
    )


def rebuild_cache(
    *,
    base_url: str | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    """POST /v1/admin/rebuild-cache."""
    return request_json("POST", "/v1/admin/rebuild-cache", base_url=base_url, token=token)


def fetch_stats(
    *,
    base_url: str | None = None,
    token: str | None = None,
) -> dict[str, Any]:
    """GET /v1/admin/stats."""
    return request_json("GET", "/v1/admin/stats", base_url=base_url, token=token)
