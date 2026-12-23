"""Tests for pipeline/submission_queue.py (stdlib unittest, mocked external commands)."""
from __future__ import annotations

import contextlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import approve_submission as approve  # noqa: E402
import submission_queue as queue  # noqa: E402
import test_iru_api as api_test  # noqa: E402

ISSUE_URL = "https://github.com/IrulanSB/siralim-atlas/issues/42"


def make_packet(atlas, *, submission_id="sub_queuetest01", title="Queue Test Build"):
    spec = next((s for s in atlas.specs if s["id"] == "spec:cleric"), atlas.specs[0])
    creatures = [c["id"] for c in atlas.creatures[:6]]

    def slot(cid, i):
        return {
            "id": f"slot_{i + 1}",
            "creatureId": cid,
            "fusionId": None,
            "artifact": {
                "typeId": None, "tier": 1, "extraUpgrade": False,
                "statSlots": [None, None, None], "trickSlots": [None, None], "spellSlotId": None,
            },
            "artifactTraitId": None,
            "nether": {
                "enabled": False, "rarity": 0, "traitIds": [None, None, None],
                "spellIds": [None, None, None], "extraGemSlots": 0, "note": "",
            },
            "gems": [{"spellId": None, "tier": 1, "propertyIds": [None, None, None]} for _ in range(3)],
            "notes": "",
        }

    build = {
        "id": "build_queue", "name": title,
        "createdAt": "2026-12-20T12:00:00.000Z", "updatedAt": "2026-12-20T12:00:00.000Z",
        "dataVersion": atlas.meta["snapshot"], "notes": "", "specializationId": spec["id"],
        "party": [slot(cid, i) for i, cid in enumerate(creatures)],
        "perkRanks": {}, "anointments": [], "ascensionAllSpecs": False, "relics": [],
        "cardTargets": {}, "guildTargets": {},
    }
    return {
        "format": approve.FORMAT,
        "formatVersion": 2,
        "submissionId": submission_id,
        "submittedAt": "2026-12-20T12:34:56.000Z",
        "content": {
            "title": title, "credit": "Test Player", "stage": "story", "rd": 60,
            "tags": ["beginner-friendly"], "summary": "A sturdy Life party that keeps the team alive through story realms.",
            "strategy": (
                "Open with the Cleric shield buffs, keep the party topped up, and let the fused attackers "
                "grind down each realm boss while protecting the healer."
            ),
            "experimental": False, "build": build,
        },
        "clientChecks": {
            "preflight": {"errors": 0, "warnings": 0, "info": 0, "creatures": 6},
            "dataVersion": atlas.meta["snapshot"],
        },
    }


def issue_body(packet, supersedes=None):
    return (
        "### Submission packet (JSON)\n\n```json\n" + json.dumps(packet, indent=2) + "\n```\n\n"
        "### Supersedes (optional)\n\n" + (supersedes or "_No response_") + "\n"
    )


class TestQueueFormattingAndCommands(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.atlas = approve.AtlasData(approve.DATA_DIR)

    def test_build_queue_list_command(self):
        cmd = queue.build_queue_list_command("Owner/Repo", 12)
        self.assertEqual(cmd[:4], ["gh", "issue", "list", "--repo"])
        self.assertIn("Owner/Repo", cmd)
        self.assertEqual(cmd.count("--label"), 2)
        self.assertIn("submission", cmd)
        self.assertIn("status:pending", cmd)
        self.assertEqual(cmd[cmd.index("--state") + 1], "open")
        self.assertEqual(cmd[cmd.index("--json") + 1], "number,title,author,createdAt,labels")
        self.assertEqual(cmd[cmd.index("--limit") + 1], "12")

    def test_parse_and_format_queue_table(self):
        now = datetime(2026, 12, 22, 12, 0, 0, tzinfo=timezone.utc)
        self.assertEqual(queue.format_age("2026-12-22T11:59:30Z", now), "now")
        self.assertEqual(queue.format_age("2026-12-22T11:55:00Z", now), "5m")
        self.assertEqual(queue.format_age("2026-12-22T09:00:00Z", now), "3h")
        self.assertEqual(queue.format_age("2026-12-19T12:00:00Z", now), "3d")
        self.assertEqual(queue.format_age("not-a-date", now), "?")

        issues = [
            {
                "number": 42,
                "title": "[Build submission] Cleric Angel Wall",
                "author": {"login": "submitter"},
                "createdAt": "2026-12-20T12:00:00Z",
                "labels": [{"name": "submission"}, {"name": "status:pending"}],
            },
            {
                "number": 7,
                "title": "A very long submission title that should be truncated in the triage table output",
                "author": "plainuser",
                "createdAt": "2026-12-22T11:00:00Z",
                "labels": [],
            },
        ]
        self.assertEqual(queue.format_queue_table([], now=now), "No pending submissions (labels: submission, status:pending).")
        table = queue.format_queue_table(issues, now=now, preflight={42: "ok", 7: "fail (2 errors)"})
        lines = table.splitlines()
        self.assertIn("#", lines[0])
        self.assertIn("AGE", lines[0])
        self.assertIn("AUTHOR", lines[0])
        self.assertIn("TITLE", lines[0])
        self.assertIn("PREFLIGHT", lines[0])
        self.assertIn("42", lines[1])
        self.assertIn("2d", lines[1])
        self.assertIn("@submitter", lines[1])
        self.assertIn("Cleric Angel Wall", lines[1])
        self.assertIn("ok", lines[1])
        self.assertIn("@plainuser", lines[2])
        self.assertIn("fail (2 errors)", lines[2])
        self.assertIn("…", lines[2])
        # Without preflight map, no PREFLIGHT column is rendered.
        plain = queue.format_queue_table([issues[0]], now=now)
        self.assertNotIn("PREFLIGHT", plain)

        parsed = queue.parse_issue_list_json(json.dumps(issues + ["junk", {"title": "no number"}]))
        self.assertEqual([i["number"] for i in parsed], [42, 7])
        with self.assertRaises(RuntimeError):
            queue.parse_issue_list_json("not json")
        with self.assertRaises(RuntimeError):
            queue.parse_issue_list_json(json.dumps({"not": "a list"}))

    def test_list_command_with_mocked_gh(self):
        issues = [{
            "number": 42, "title": "[Build submission] Cleric Angel Wall",
            "author": {"login": "submitter"}, "createdAt": "2026-12-20T12:00:00Z",
            "labels": [{"name": "submission"}, {"name": "status:pending"}],
        }]
        proc = subprocess.CompletedProcess(["gh"], 0, json.dumps(issues), "")
        out, err = io.StringIO(), io.StringIO()
        with mock.patch("subprocess.run", return_value=proc) as run_mock:
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = queue.main(["list", "--repo", "Owner/Repo", "--limit", "5"])
        self.assertEqual(code, 0, err.getvalue())
        self.assertIn("Cleric Angel Wall", out.getvalue())
        self.assertIn("1 pending submission", out.getvalue())
        called = run_mock.call_args[0][0]
        self.assertEqual(called, queue.build_queue_list_command("Owner/Repo", 5))

        # Failure surfaces as a clear error and exit code 2.
        failed = subprocess.CompletedProcess(["gh"], 1, "", "not logged in")
        out, err = io.StringIO(), io.StringIO()
        with mock.patch("subprocess.run", return_value=failed):
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = queue.main(["list"])
        self.assertEqual(code, 2)
        self.assertIn("not logged in", err.getvalue())

    def test_list_check_and_show_preflight(self):
        packet = make_packet(self.atlas)
        issue = {
            "number": 42, "title": "[Build submission] Queue Test Build",
            "author": {"login": "submitter"}, "createdAt": "2026-12-20T12:00:00Z",
            "url": ISSUE_URL, "state": "OPEN", "labels": [{"name": "submission"}, {"name": "status:pending"}],
            "body": issue_body(packet, supersedes="cleric-angel-wall"),
        }

        def fake_run(cmd, **kwargs):
            if cmd[1:3] == ["issue", "list"]:
                return subprocess.CompletedProcess(cmd, 0, json.dumps([{
                    "number": 42, "title": issue["title"], "author": {"login": "submitter"},
                    "createdAt": issue["createdAt"], "labels": issue["labels"],
                }]), "")
            if cmd[1:3] == ["issue", "view"]:
                return subprocess.CompletedProcess(cmd, 0, json.dumps(issue), "")
            return subprocess.CompletedProcess(cmd, 1, "", "unexpected")

        out, err = io.StringIO(), io.StringIO()
        with mock.patch("subprocess.run", side_effect=fake_run):
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = queue.main(["list", "--check"])
        self.assertEqual(code, 0, err.getvalue())
        self.assertIn("ok", out.getvalue())

        out, err = io.StringIO(), io.StringIO()
        with mock.patch("subprocess.run", side_effect=fake_run):
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = queue.main(["show", "42", "--repo", "Owner/Repo"])
        self.assertEqual(code, 0, err.getvalue())
        text = out.getvalue()
        self.assertIn("Issue #42", text)
        self.assertIn("author: @submitter", text)
        self.assertIn("supersedes: cleric-angel-wall", text)
        self.assertIn("preflight: ok", text)
        self.assertIn("creatures: 6/6", text)
        self.assertIn("submission_queue.py approve 42", text)

        # Invalid packet body reports fail + errors, no crash.
        bad_issue = dict(issue, body="### Submission packet (JSON)\n\n```json\n{}\n```\n")
        out, err = io.StringIO(), io.StringIO()
        with mock.patch("subprocess.run", return_value=subprocess.CompletedProcess(["gh"], 0, json.dumps(bad_issue), "")):
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = queue.main(["show", "42"])
        self.assertEqual(code, 0)
        self.assertIn("preflight: fail", out.getvalue())


class TestQueueDispatchActions(unittest.TestCase):
    def test_approve_and_status_actions_dispatch_to_publish(self):
        calls: list[list[str]] = []

        def spy(argv):
            calls.append(list(argv))
            return 0

        self.assertEqual(queue.main(["approve", "42", "--slug", "my-build", "--dry-run"], publisher_main=spy), 0)
        self.assertEqual(calls[-1], ["--issue", "42", "--repo", "IrulanSB/siralim-atlas", "--slug", "my-build", "--dry-run"])

        self.assertEqual(queue.main(["approve", "43", "--dry-run"], publisher_main=spy), 0)
        self.assertEqual(calls[-1], ["--issue", "43", "--repo", "IrulanSB/siralim-atlas", "--dry-run"])

        self.assertEqual(queue.main(["needs-changes", "44", "--note", "Add gem tier", "--dry-run"], publisher_main=spy), 0)
        self.assertEqual(calls[-1], [
            "--issue", "44", "--needs-changes", "--note", "Add gem tier",
            "--repo", "IrulanSB/siralim-atlas", "--dry-run",
        ])

        self.assertEqual(queue.main(["reject", "45", "--note", "Not legal"], publisher_main=spy), 0)
        self.assertEqual(calls[-1], [
            "--issue", "45", "--reject", "--note", "Not legal", "--repo", "IrulanSB/siralim-atlas",
        ])

        # Required --note triggers argparse usage error.
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit) as ctx:
                queue.main(["needs-changes", "44"], publisher_main=spy)
        self.assertNotEqual(ctx.exception.code, 0)

    def test_issue_number_from_record(self):
        self.assertEqual(queue.issue_number_from_record({"issueNumber": 42}), 42)
        self.assertEqual(
            queue.issue_number_from_record({"sourceUrl": "https://github.com/IrulanSB/siralim-atlas/issues/77"}),
            77,
        )
        self.assertEqual(
            queue.issue_number_from_record({
                "provenanceNote": "Submitted via GitHub issue review: https://github.com/IrulanSB/siralim-atlas/issues/88 (GitHub @x).",
            }),
            88,
        )
        self.assertIsNone(queue.issue_number_from_record({"issueNumber": 0}))
        self.assertIsNone(queue.issue_number_from_record({"provenanceNote": "Submitted via GitHub issue review (packet import)."}))


class TestQueueRefreshReactions(unittest.TestCase):
    def _write_record(self, approved_dir: Path, slug: str, **extra) -> Path:
        record = {
            "slug": slug, "name": "Test Build", "reviewer": "IrulanSB",
            "reviewedAt": "2026-12-20T00:00:00Z", "approvedAt": "2026-12-20T00:00:00Z",
            "publishedRevision": 1, "credit": "Test Player", "description": "desc", "setup": "s" * 90,
            "reviewerNote": None,
            "reactions": {
                "up": 0, "down": 0, "heart": 0, "laugh": 0, "hooray": 0, "confused": 0,
                "rocket": 0, "eyes": 0, "total": 0, "net": 0, "capturedAt": "2026-12-20T00:00:00Z",
            },
            **extra,
        }
        path = approved_dir / f"{slug}.json"
        path.write_text(json.dumps(record, indent=2), encoding="utf-8")
        return path

    def test_refresh_reactions_dry_run_and_write(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            data_dir = tmpdir / "data"
            approved_dir.mkdir()
            data_dir.mkdir()
            (data_dir / "sharedBuilds.json").write_text("{}", encoding="utf-8")
            (data_dir / "meta.json").write_text("{}", encoding="utf-8")
            record_path = self._write_record(approved_dir, "slug-a", issueNumber=42)
            self._write_record(approved_dir, "packet-only")  # no issue -> skipped in "all" mode

            reactions_payload = [[{"content": "+1"}, {"content": "+1"}, {"content": "-1"}]]
            proc = subprocess.CompletedProcess(["gh"], 0, json.dumps(reactions_payload), "")
            out, err = io.StringIO(), io.StringIO()
            with mock.patch("subprocess.run", return_value=proc) as run_mock:
                with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                    code = queue.main([
                        "refresh-reactions", "--dry-run", "--repo", "Owner/Repo",
                        "--approved-dir", str(approved_dir), "--data-dir", str(data_dir),
                    ])
            self.assertEqual(code, 0, err.getvalue())
            text = out.getvalue()
            self.assertIn("slug-a (#42): reactions total 3 · net +1 (up 2 / down 1)", text)
            self.assertIn("Dry run", text)
            self.assertNotIn("packet-only", text)
            api_cmd = run_mock.call_args[0][0]
            self.assertEqual(api_cmd[:3], ["gh", "api", "--paginate"])
            self.assertIn("repos/Owner/Repo/issues/42/reactions?per_page=100", api_cmd)
            self.assertEqual(json.loads(record_path.read_text(encoding="utf-8"))["reactions"]["total"], 0)

            # Explicit slug that has no issue number errors.
            out, err = io.StringIO(), io.StringIO()
            with mock.patch("subprocess.run", return_value=proc):
                with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                    code = queue.main([
                        "refresh-reactions", "packet-only",
                        "--approved-dir", str(approved_dir), "--data-dir", str(data_dir),
                    ])
            self.assertEqual(code, 2)
            self.assertIn("no issueNumber", err.getvalue())

            # Real write path with mocked rebuild/validation/commit (no external writes).
            snapshot = {
                "up": 2, "down": 1, "heart": 0, "laugh": 0, "hooray": 0, "confused": 0,
                "rocket": 0, "eyes": 0, "total": 3, "net": 1, "capturedAt": "2026-12-22T00:00:00Z",
            }
            with mock.patch.object(queue.publish, "fetch_reactions", return_value=(snapshot, None)) as fetch_mock, \
                 mock.patch.object(queue.builder, "build_library", return_value=0) as build_mock, \
                 mock.patch.object(queue.publish, "run_validate_data", return_value=(0, "OK")) as validate_mock, \
                 mock.patch.object(queue.publish, "git_commit_files", return_value=(True, "committed")) as commit_mock:
                out, err = io.StringIO(), io.StringIO()
                with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                    code = queue.main([
                        "refresh-reactions", "slug-a",
                        "--approved-dir", str(approved_dir), "--data-dir", str(data_dir),
                    ])
            self.assertEqual(code, 0, out.getvalue() + err.getvalue())
            saved = json.loads(record_path.read_text(encoding="utf-8"))
            self.assertEqual(saved["reactions"], snapshot)
            fetch_mock.assert_called_once()
            self.assertEqual(fetch_mock.call_args[0][0], 42)
            build_mock.assert_called_once_with(data_dir=data_dir, approved_dir=approved_dir)
            validate_mock.assert_called_once_with(data_dir)
            commit_mock.assert_called_once()
            files, message = commit_mock.call_args[0]
            self.assertIn(record_path, files)
            self.assertIn("slug-a", message)

            # Validation failure rolls the approved file back.
            record_path.write_text(json.dumps({**saved, "reactions": snapshot}, indent=2), encoding="utf-8")
            original_bytes = record_path.read_bytes()
            snapshot2 = {
                "up": 3, "down": 1, "heart": 0, "laugh": 0, "hooray": 0, "confused": 0,
                "rocket": 0, "eyes": 0, "total": 4, "net": 2, "capturedAt": "2026-12-23T00:00:00Z",
            }
            with mock.patch.object(queue.publish, "fetch_reactions", return_value=(snapshot2, None)), \
                 mock.patch.object(queue.builder, "build_library", return_value=0), \
                 mock.patch.object(queue.publish, "run_validate_data", return_value=(1, "bad shard")):
                out, err = io.StringIO(), io.StringIO()
                with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                    code = queue.main([
                        "refresh-reactions", "slug-a", "--no-commit",
                        "--approved-dir", str(approved_dir), "--data-dir", str(data_dir),
                    ])
            self.assertEqual(code, 1)
            self.assertIn("validation failed", err.getvalue())
            self.assertEqual(record_path.read_bytes(), original_bytes)


class TestQueueBackendApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.atlas = approve.AtlasData(approve.DATA_DIR)
        packet = api_test.make_packet(cls.atlas, submission_id="sub_queueapi01")
        cls.detail = api_test.packet_to_backend_detail(
            cls.atlas, packet, status="in_review", held=True, filterReasonCodes=["links_present"]
        )

    def _queue_response(self, submissions=None):
        return {
            "ok": True, "status": "pending", "generatedAt": "2026-12-22T00:00:00Z",
            "counts": {"pending": 1, "all": 1},
            "submissions": submissions if submissions is not None else [self.detail],
        }

    def test_api_list_table_json_and_errors_with_mocked_http(self):
        fake = api_test.FakeUrlopen([(200, self._queue_response())])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake):
            code, out, err = self._run(["list", "--limit", "5"])
        self.assertEqual(code, 0, out + err)
        self.assertIn("ID", out)
        self.assertIn("sub_queueapi01", out)
        self.assertIn("in_review (held)", out)
        self.assertIn("@Test Player", out)
        self.assertIn("Backend Packet", out)
        self.assertIn("1 submission", out)
        req = fake.requests[0]
        self.assertEqual(req["method"], "GET")
        self.assertIn("/v1/admin/queue?", req["url"])
        self.assertIn("status=pending", req["url"])
        self.assertIn("limit=5", req["url"])
        self.assertEqual(req["headers"]["authorization"], "Bearer test-token")

        fake_json = api_test.FakeUrlopen([(200, self._queue_response())])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake_json):
            code, out, err = self._run(["list", "--json"])
        self.assertEqual(code, 0, err)
        parsed = json.loads(out)
        self.assertEqual(parsed["submissions"][0]["id"], "sub_queueapi01")
        self.assertEqual(parsed["counts"]["pending"], 1)

        # Explicit --api-url enables API mode without IRU_API_URL.
        fake_explicit = api_test.FakeUrlopen([(200, self._queue_response())])
        with api_test.clean_env(ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake_explicit):
            code, out, err = self._run(["list", "--api-url", "https://explicit.example.test", "--json"])
        self.assertEqual(code, 0, err)
        self.assertTrue(fake_explicit.requests[0]["url"].startswith("https://explicit.example.test/v1/admin/queue"))

        # API error surfaces cleanly (exit 2) and never prints the token.
        fake_err = api_test.FakeUrlopen([
            (401, {"ok": False, "error": "unauthorized", "message": "Admin authorization is required."})
        ])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="super-secret-token"), \
             mock.patch("urllib.request.urlopen", fake_err):
            code, out, err = self._run(["list"])
        self.assertEqual(code, 2)
        self.assertIn("401", err)
        self.assertIn("unauthorized", err)
        self.assertNotIn("super-secret-token", out + err)

        # Invalid status is rejected before any HTTP call.
        fake_none = api_test.FakeUrlopen([])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake_none):
            code, out, err = self._run(["list", "--status", "bogus"])
        self.assertEqual(code, 2)
        self.assertIn("status must be one of", err)
        self.assertEqual(fake_none.requests, [])

    def test_api_list_check_and_show_preflight(self):
        fake = api_test.FakeUrlopen([
            (200, self._queue_response()),
            (200, {"ok": True, "submission": self.detail}),
        ])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake):
            code, out, err = self._run(["list", "--check"])
        self.assertEqual(code, 0, out + err)
        self.assertIn("PREFLIGHT", out)
        self.assertIn("ok", out)
        self.assertEqual(fake.requests[1]["method"], "GET")
        self.assertIn("/v1/admin/submissions/sub_queueapi01", fake.requests[1]["url"])

        fake_show = api_test.FakeUrlopen([(200, {"ok": True, "submission": self.detail})])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake_show):
            code, out, err = self._run(["show", "sub_queueapi01"])
        self.assertEqual(code, 0, out + err)
        text = out
        self.assertIn("Submission sub_queueapi01: Backend Packet", text)
        self.assertIn("status: in_review (held)", text)
        self.assertIn("filter reasons: links_present", text)
        self.assertIn("preflight: ok", text)
        self.assertIn("creatures: 6/6", text)
        self.assertIn("submission_queue.py approve sub_queueapi01", text)

        # Bad packet/build -> preflight fail, no crash.
        bad_detail = dict(self.detail, build={"party": [], "specializationId": "spec:nope"})
        fake_bad = api_test.FakeUrlopen([(200, {"ok": True, "submission": bad_detail})])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake_bad):
            code, out, err = self._run(["show", "sub_queueapi01"])
        self.assertEqual(code, 0)
        self.assertIn("preflight: fail", out)

        fake_missing = api_test.FakeUrlopen([
            (404, {"ok": False, "error": "submission_not_found", "message": "Submission not found."})
        ])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake_missing):
            code, out, err = self._run(["show", "sub_missing"])
        self.assertEqual(code, 2)
        self.assertIn("404", err)

    def test_api_dispatch_delete_and_merge(self):
        calls: list[list[str]] = []

        def spy(argv):
            calls.append(list(argv))
            return 0

        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"):
            self.assertEqual(queue.main(["approve", "sub_abc", "--slug", "my-build", "--dry-run"], publisher_main=spy), 0)
            self.assertEqual(calls[-1], ["--submission", "sub_abc", "--slug", "my-build", "--dry-run"])
            self.assertEqual(queue.main(["approve", "sub_abc", "--api-url", "https://other.example.test", "--dry-run"], publisher_main=spy), 0)
            self.assertEqual(calls[-1], ["--submission", "sub_abc", "--api-url", "https://other.example.test", "--dry-run"])
            self.assertEqual(queue.main(["needs-changes", "sub_abc", "--note", "Add gem tier", "--dry-run"], publisher_main=spy), 0)
            self.assertEqual(calls[-1], [
                "--submission", "sub_abc", "--needs-changes", "--note", "Add gem tier", "--dry-run",
            ])
            self.assertEqual(queue.main(["reject", "sub_abc", "--note", "Not legal", "--no-gh"], publisher_main=spy), 0)
            self.assertEqual(calls[-1], [
                "--submission", "sub_abc", "--reject", "--note", "Not legal", "--no-gh",
            ])

        # Delete dry-run makes no HTTP call; real delete calls DELETE.
        code, out, err = self._run(["delete", "sub_abc", "--dry-run"])
        self.assertEqual(code, 0)
        self.assertIn("would delete submission sub_abc", out)
        fake = api_test.FakeUrlopen([(200, {"ok": True, "deleted": True, "id": "sub_abc"})])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake):
            code, out, err = self._run(["delete", "sub_abc"])
        self.assertEqual(code, 0, err)
        self.assertIn("Deleted submission sub_abc", out)
        self.assertEqual(fake.requests[0]["method"], "DELETE")
        self.assertTrue(fake.requests[0]["url"].endswith("/v1/admin/submissions/sub_abc"))

        fake_err = api_test.FakeUrlopen([
            (404, {"ok": False, "error": "submission_not_found", "message": "Submission not found."})
        ])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake_err):
            code, out, err = self._run(["delete", "sub_gone"])
        self.assertEqual(code, 2)
        self.assertIn("submission_not_found", err)

        # Merge dry-run + real merge call with { targetId } body.
        code, out, err = self._run(["merge", "sub_old", "--target", "sub_new", "--dry-run"])
        self.assertEqual(code, 0)
        self.assertIn("would merge submission sub_old into sub_new", out)
        fake_merge = api_test.FakeUrlopen([
            (200, {"ok": True, "merged": {"sourceId": "sub_old", "targetId": "sub_new"}})
        ])
        with api_test.clean_env(IRU_API_URL="https://api.example.test", ADMIN_TOKEN="test-token"), \
             mock.patch("urllib.request.urlopen", fake_merge):
            code, out, err = self._run(["merge", "sub_old", "--target", "sub_new"])
        self.assertEqual(code, 0, err)
        self.assertIn("Merged submission sub_old into sub_new", out)
        req = fake_merge.requests[0]
        self.assertEqual(req["method"], "POST")
        self.assertTrue(req["url"].endswith("/v1/admin/submissions/sub_old/merge"))
        self.assertEqual(req["body"], {"targetId": "sub_new"})

    def _run(self, argv):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = queue.main(argv)
        return code, out.getvalue(), err.getvalue()


if __name__ == "__main__":
    unittest.main(verbosity=2)
