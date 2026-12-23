"""Tests for pipeline/iru_api.py + backend packet conversion helpers (mocked HTTP)."""
from __future__ import annotations

import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import approve_submission as approve  # noqa: E402
import iru_api  # noqa: E402
import shared_fields  # noqa: E402


class FakeResponse:
    def __init__(self, payload, status=200):
        if isinstance(payload, bytes):
            self._data = payload
        elif isinstance(payload, str):
            self._data = payload.encode("utf-8")
        else:
            self._data = json.dumps(payload).encode("utf-8")
        self.status = status

    def read(self):
        return self._data

    def getcode(self):
        return self.status

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeUrlopen:
    def __init__(self, responses=None):
        self.responses = list(responses or [])
        self.requests = []

    def __call__(self, request, timeout=None):
        body = json.loads(request.data.decode("utf-8")) if request.data else None
        headers = {k.lower(): v for k, v in request.header_items()}
        self.requests.append({
            "method": request.get_method(),
            "url": request.full_url,
            "headers": headers,
            "body": body,
            "timeout": timeout,
        })
        spec = self.responses.pop(0) if self.responses else (500, {"ok": False, "error": "unexpected"})
        if isinstance(spec, Exception):
            raise spec
        status, payload = spec if isinstance(spec, tuple) else (200, spec)
        if status >= 400:
            raw = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
            raise urllib.error.HTTPError(request.full_url, status, "error", {}, io.BytesIO(raw))
        return FakeResponse(payload, status)


@contextlib.contextmanager
def clean_env(**values):
    """Patch only the iru-api env variables (keeps PATH etc. for node/python subprocesses)."""
    keys = ("IRU_API_URL", "ADMIN_TOKEN", "IRU_API_TOKEN_FILE", "IRU_API_ADMIN_TOKEN_FILE")
    with mock.patch.dict(os.environ, {}, clear=False):
        for key in keys:
            os.environ.pop(key, None)
        os.environ.update({key: str(value) for key, value in values.items()})
        yield


def make_packet(atlas, *, submission_id="sub_backend0001"):
    spec = atlas.specs[0]
    def slot(cid, i):
        return {
            "id": f"slot_{i + 1}", "creatureId": cid, "fusionId": None,
            "artifact": {"typeId": None, "tier": 1, "extraUpgrade": False,
                         "statSlots": [None, None, None], "trickSlots": [None, None], "spellSlotId": None},
            "artifactTraitId": None,
            "nether": {"enabled": False, "rarity": 0, "traitIds": [None, None, None],
                       "spellIds": [None, None, None], "extraGemSlots": 0, "note": ""},
            "gems": [{"spellId": None, "tier": 1, "propertyIds": [None, None, None]} for _ in range(3)],
            "notes": "",
        }
    creatures = [c["id"] for c in atlas.creatures[:6]]
    build = {
        "id": "build_backend", "name": "Backend Build",
        "createdAt": "2026-12-20T12:00:00.000Z", "updatedAt": "2026-12-20T12:00:00.000Z",
        "dataVersion": atlas.meta["snapshot"], "notes": "", "specializationId": spec["id"],
        "party": [slot(cid, i) for i, cid in enumerate(creatures)],
        "perkRanks": {}, "anointments": [], "ascensionAllSpecs": False, "relics": [],
        "cardTargets": {}, "guildTargets": {},
    }
    return {
        "format": approve.FORMAT, "formatVersion": 2, "submissionId": submission_id,
        "submittedAt": "2026-12-20T12:34:56.000Z",
        "content": {
            "title": "Backend Packet", "credit": "Test Player", "stage": "story", "rd": 60,
            "tags": ["beginner-friendly"], "summary": "A sturdy Life party that keeps the team alive through story realms.",
            "strategy": (
                "Open with the Cleric shield buffs, keep the party topped up, and let the fused attackers "
                "grind down each realm boss while protecting the healer."
            ),
            "experimental": False, "turnOrder": "Shield first, then cleanse.", "sourceUrl": "https://example.com/posts/123",
            "build": build,
        },
        "clientChecks": {"preflight": {"errors": 0, "warnings": 0, "creatures": 6},
                         "dataVersion": atlas.meta["snapshot"]},
    }


def packet_to_backend_detail(atlas, packet, **overrides):
    content = packet["content"]
    commentary = ("turnOrder", "macros", "statPriorities", "matchups", "weakness", "whenToUse",
                  "gate", "mandatory", "anointNotes", "relicNotes", "changelog")
    extras = {key: content[key] for key in commentary if key in content}
    meta = {
        "title": content["title"], "credit": content["credit"], "era": content["stage"],
        "summary": content["summary"], "strategy": content["strategy"],
        "tags": list(content.get("tags") or []),
    }
    if content.get("rd") is not None:
        meta["realmDepth"] = content["rd"]
        meta["rd"] = content["rd"]
        extras["realmDepth"] = content["rd"]
    if isinstance(content.get("experimental"), bool):
        meta["experimental"] = content["experimental"]
        extras["experimental"] = content["experimental"]
    for key in ("plannerUrl", "sourceUrl", "specName"):
        if isinstance(content.get(key), str):
            meta[key] = content[key]
            if key != "specName":
                extras[key] = content[key]
    if isinstance(content.get("contentWarnings"), list) and content["contentWarnings"]:
        meta["contentWarnings"] = list(content["contentWarnings"])
        extras["contentWarnings"] = list(content["contentWarnings"])
    for key in commentary:
        if key in content:
            meta[key] = content[key]
    detail = {
        "id": packet["submissionId"], "submissionId": packet["submissionId"],
        "buildHash": "a" * 64, "status": "pending", "held": False, "filterReasonCodes": [],
        "title": content["title"], "credit": content["credit"], "era": content["stage"],
        "summary": content["summary"], "strategy": content["strategy"],
        "tags": list(content.get("tags") or []), "meta": meta, "extras": extras,
        "build": content["build"], "preview": {},
        "evidence": None, "reviewerNote": None, "reviewer": None, "slug": None,
        "supersedes": None, "revisionNumber": 1, "revisionHistory": [],
        "votes": {
            "id": packet["submissionId"], "up": 0, "down": 0, "heart": 0, "laugh": 0,
            "hooray": 0, "confused": 0, "rocket": 0, "eyes": 0,
            "reactions": {"heart": 0, "laugh": 0, "hooray": 0, "confused": 0, "rocket": 0, "eyes": 0},
            "total": 0, "net": 0, "capturedAt": "2026-12-22T00:00:00Z", "stale": False,
        },
        "createdAt": packet.get("submittedAt") or "2026-12-20T12:34:56.000Z",
        "updatedAt": packet.get("submittedAt") or "2026-12-20T12:34:56.000Z",
        "reviewedAt": None, "approvedAt": None,
    }
    detail.update(overrides)
    return detail


class TestIruApiClient(unittest.TestCase):
    def test_api_url_and_token_resolution(self):
        with clean_env(IRU_API_URL="https://iru-api.example.test/", ADMIN_TOKEN="env-token"):
            self.assertTrue(iru_api.is_api_configured())
            self.assertEqual(iru_api.resolve_api_url(), "https://iru-api.example.test")
            self.assertEqual(iru_api.resolve_admin_token(), "env-token")
            self.assertEqual(iru_api.resolve_api_url("http://localhost:8787/"), "http://localhost:8787")
        with clean_env(IRU_API_URL="http://example.test"):
            with self.assertRaises(iru_api.IruApiError):
                iru_api.resolve_api_url()
        with clean_env():
            self.assertFalse(iru_api.is_api_configured())
            with self.assertRaises(iru_api.IruApiError):
                iru_api.resolve_api_url()

    def test_admin_token_falls_back_to_local_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            token_path = Path(tmp) / ".admin-token.txt"
            token_path.write_text("file-token\n", encoding="utf-8")
            with clean_env(IRU_API_TOKEN_FILE=str(token_path)):
                self.assertEqual(iru_api.resolve_admin_token(), "file-token")
            with clean_env(IRU_API_TOKEN_FILE=str(Path(tmp) / "missing.txt")):
                with self.assertRaises(iru_api.IruApiError) as ctx:
                    iru_api.resolve_admin_token()
                self.assertIn("ADMIN_TOKEN", str(ctx.exception))
            with clean_env(IRU_API_TOKEN_FILE=str(token_path), ADMIN_TOKEN="env-wins"):
                self.assertEqual(iru_api.resolve_admin_token(), "env-wins")

    def test_request_json_builds_auth_query_and_json_body(self):
        fake = FakeUrlopen([(200, {"ok": True, "submission": {"id": "sub_x"}})])
        with clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="secret-token"), \
             mock.patch("urllib.request.urlopen", fake):
            result = iru_api.patch_submission("sub_x", {"status": "approved"}, token=None)
        self.assertEqual(result, {"id": "sub_x"})
        req = fake.requests[0]
        self.assertEqual(req["method"], "PATCH")
        self.assertEqual(req["url"], "https://api.example.test/v1/admin/submissions/sub_x")
        self.assertEqual(req["headers"]["authorization"], "Bearer secret-token")
        self.assertEqual(req["headers"]["content-type"], "application/json")
        self.assertEqual(req["body"], {"status": "approved"})

    def test_request_json_query_params_and_helpers(self):
        fake = FakeUrlopen([
            (200, {"ok": True, "counts": {}, "submissions": []}),
            (200, {"ok": True, "submission": {"id": "sub_a"}}),
            (200, {"ok": True, "deleted": True, "id": "sub_a"}),
            (200, {"ok": True, "merged": {"sourceId": "sub_a", "targetId": "sub_b"}}),
            (200, {"ok": True, "rebuilt": ["pending", "approved"]}),
            (200, {"ok": True, "counts": {}}),
        ])
        with clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="tok"), \
             mock.patch("urllib.request.urlopen", fake):
            queue = iru_api.fetch_queue(status="held", limit=5, offset=10)
            sub = iru_api.fetch_submission("sub_a")
            deleted = iru_api.delete_submission("sub_a")
            merged = iru_api.merge_submission("sub_a", "sub_b")
            rebuilt = iru_api.rebuild_cache()
            stats = iru_api.fetch_stats()
        self.assertEqual(queue["submissions"], [])
        self.assertEqual(sub, {"id": "sub_a"})
        self.assertTrue(deleted["deleted"])
        self.assertEqual(merged["merged"]["targetId"], "sub_b")
        self.assertEqual(rebuilt["rebuilt"], ["pending", "approved"])
        self.assertEqual(stats["counts"], {})
        urls = [r["url"] for r in fake.requests]
        self.assertIn("/v1/admin/queue?status=held&limit=5&offset=10", urls[0])
        self.assertEqual(fake.requests[1]["method"], "GET")
        self.assertEqual(fake.requests[2]["method"], "DELETE")
        self.assertEqual(fake.requests[3]["method"], "POST")
        self.assertEqual(fake.requests[3]["body"], {"targetId": "sub_b"})
        self.assertTrue(fake.requests[4]["url"].endswith("/v1/admin/rebuild-cache"))
        self.assertTrue(fake.requests[5]["url"].endswith("/v1/admin/stats"))

    def test_http_and_network_errors_are_clean_and_never_leak_token(self):
        fake = FakeUrlopen([(401, {"ok": False, "error": "unauthorized", "message": "Admin authorization is required."})])
        with clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="super-secret-token"), \
             mock.patch("urllib.request.urlopen", fake):
            with self.assertRaises(iru_api.IruApiError) as ctx:
                iru_api.fetch_submission("sub_x")
        message = str(ctx.exception)
        self.assertIn("401", message)
        self.assertIn("unauthorized", message)
        self.assertNotIn("super-secret-token", message)
        self.assertEqual(ctx.exception.status, 401)

        fake_err = FakeUrlopen([urllib.error.URLError("dns failure")])
        with clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="tok"), \
             mock.patch("urllib.request.urlopen", fake_err):
            with self.assertRaises(iru_api.IruApiError) as ctx2:
                iru_api.fetch_queue()
        self.assertIn("dns failure", str(ctx2.exception))

        fake_bad_json = FakeUrlopen([(200, "{not json")])
        with clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="tok"), \
             mock.patch("urllib.request.urlopen", fake_bad_json):
            with self.assertRaises(iru_api.IruApiError):
                iru_api.fetch_stats()


class TestBackendPacketConversion(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.atlas = approve.AtlasData(approve.DATA_DIR)

    def test_packet_round_trip_and_validation(self):
        packet = make_packet(self.atlas)
        detail = packet_to_backend_detail(self.atlas, packet)
        converted = approve.packet_from_backend_submission(detail, self.atlas)
        errors, warnings = approve.validate_packet(converted, self.atlas)
        self.assertEqual(errors, [])
        self.assertEqual(converted["submissionId"], "sub_backend0001")
        self.assertEqual(converted["content"]["stage"], "story")
        self.assertEqual(converted["content"]["rd"], 60)
        self.assertEqual(converted["content"]["turnOrder"], "Shield first, then cleanse.")
        self.assertEqual(converted["content"]["sourceUrl"], "https://example.com/posts/123")
        self.assertEqual(converted["content"]["build"], packet["content"]["build"])
        self.assertEqual(converted["clientChecks"]["preflight"]["creatures"], 6)
        self.assertEqual(converted["clientChecks"]["dataVersion"], self.atlas.meta["snapshot"])

    def test_packet_conversion_rejects_missing_build_and_maps_legacy_stage(self):
        packet = make_packet(self.atlas, submission_id="sub_backend0002")
        detail = packet_to_backend_detail(self.atlas, packet)
        detail["era"] = "post-story"
        detail.pop("build")
        with self.assertRaises(ValueError):
            approve.packet_from_backend_submission(detail, self.atlas)
        detail["build"] = packet["content"]["build"]
        converted = approve.packet_from_backend_submission({"submission": detail}, self.atlas)
        self.assertEqual(converted["content"]["stage"], "post-story")

    def test_reactions_from_votes_flat_nested_and_invalid(self):
        snap = shared_fields.reactions_from_votes(
            {"up": 2, "down": 1, "heart": 1, "rocket": 2,
             "reactions": {"heart": 9, "eyes": 3}},
            "2026-12-22T00:00:00Z",
        )
        self.assertEqual(snap["up"], 2)
        self.assertEqual(snap["down"], 1)
        self.assertEqual(snap["heart"], 1)
        self.assertEqual(snap["rocket"], 2)
        self.assertEqual(snap["eyes"], 3)
        self.assertEqual(snap["total"], 9)
        self.assertEqual(snap["net"], 1)
        self.assertEqual(shared_fields.validate_reactions(snap), [])

        nested_only = shared_fields.reactions_from_votes(
            {"reactions": {"heart": 2, "up": 1}}, "2026-12-22T00:00:00Z"
        )
        self.assertEqual(nested_only["up"], 1)
        self.assertEqual(nested_only["heart"], 2)
        self.assertEqual(shared_fields.validate_reactions(nested_only), [])

        empty = shared_fields.reactions_from_votes(None, "2026-12-22T00:00:00Z")
        self.assertEqual(empty["total"], 0)
        self.assertEqual(shared_fields.validate_reactions(empty), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
