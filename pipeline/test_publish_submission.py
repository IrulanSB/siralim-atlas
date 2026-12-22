"""Tests for pipeline/publish_submission.py (stdlib unittest).

External commands are routed through publish_submission.run_command, which we replace with a
fake that answers gh/git calls and delegates node/python validation to the real subprocess
so the approve flow is exercised end-to-end against a temporary copy of public/data.
No real files in the repository are modified and nothing is committed or pushed.
"""
from __future__ import annotations

import contextlib
import copy
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import approve_submission as approve  # noqa: E402
import publish_submission as publish  # noqa: E402
import shared_fields  # noqa: E402

STRATEGY = (
    "Open with the Cleric shield buffs, keep the party topped up, and let the fused attackers "
    "grind down each realm boss while protecting the healer."
)
SUMMARY = "A sturdy Life party that keeps the team alive through story realms."
ISSUE_URL = "https://github.com/IrulanSB/siralim-atlas/issues/42"
DATA_FILES = [
    "meta", "rules", "creatures", "traits", "materials", "spells", "specs", "perks", "relics",
    "cards", "artifactMods", "gemProps", "reference", "sharedBuilds", "scenarios",
]


def make_slot(creature_id, i=0):
    return {
        "id": f"slot_{i + 1}",
        "creatureId": creature_id,
        "fusionId": None,
        "artifact": {
            "typeId": None,
            "tier": 1,
            "extraUpgrade": False,
            "statSlots": [None, None, None],
            "trickSlots": [None, None],
            "spellSlotId": None,
        },
        "artifactTraitId": None,
        "nether": {
            "enabled": False,
            "rarity": 0,
            "traitIds": [None, None, None],
            "spellIds": [None, None, None],
            "extraGemSlots": 0,
            "note": "",
        },
        "gems": [
            {"spellId": None, "tier": 1, "propertyIds": [None, None, None]}
            for _ in range(3)
        ],
        "notes": "",
    }


class PublishTestBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.atlas = approve.AtlasData(approve.DATA_DIR)
        spec = next((s for s in cls.atlas.specs if s["id"] == "spec:cleric"), cls.atlas.specs[0])
        cls.spec_id = spec["id"]
        cls.spec_name = spec["name"]
        cls.creatures = [c["id"] for c in cls.atlas.creatures[:6]]

    def make_packet(self, *, submission_id="sub_pubtest0001", title="Cleric Angel Wall",
                    slot_note="", source_url="https://example.com/posts/123"):
        build = {
            "id": "build_pubtest",
            "name": title,
            "createdAt": "2026-12-20T12:00:00.000Z",
            "updatedAt": "2026-12-20T12:00:00.000Z",
            "dataVersion": self.atlas.meta["snapshot"],
            "notes": "",
            "specializationId": self.spec_id,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creatures)],
            "perkRanks": {},
            "anointments": [],
            "ascensionAllSpecs": False,
            "relics": [],
            "cardTargets": {},
            "guildTargets": {},
        }
        build["party"][0]["notes"] = slot_note
        return {
            "format": approve.FORMAT,
            "formatVersion": 2,
            "submissionId": submission_id,
            "submittedAt": "2026-12-20T12:34:56.000Z",
            "content": {
                "title": title,
                "credit": "Test Player",
                "stage": "story",
                "rd": 60,
                "tags": ["beginner-friendly", "tanky"],
                "summary": SUMMARY,
                "strategy": STRATEGY,
                "experimental": False,
                "sourceUrl": source_url,
                "build": build,
            },
            "clientChecks": {
                "preflight": {"errors": 0, "warnings": 0, "info": 0, "creatures": 6},
                "dataVersion": self.atlas.meta["snapshot"],
            },
        }

    def make_issue_body(self, packet, supersedes=None):
        body = (
            "### Submission packet (JSON)\n\n```json\n"
            + json.dumps(packet, indent=2)
            + "\n```\n\n### Supersedes (optional)\n\n"
            + (supersedes or "_No response_")
            + "\n\n### Additional context for the reviewer (optional)\n\n- [X] ok\n"
        )
        return body

    def make_env(self, tmp: Path) -> tuple[Path, Path]:
        data_dir = tmp / "public" / "data"
        data_dir.mkdir(parents=True)
        for name in DATA_FILES:
            shutil.copy2(ROOT / "public" / "data" / f"{name}.json", data_dir / f"{name}.json")
        approved_dir = tmp / "data" / "shared" / "approved"
        approved_dir.mkdir(parents=True)
        return data_dir, approved_dir

    def run_publish(self, argv):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = publish.main(argv)
        return code, out.getvalue(), err.getvalue()


class FakeRunner:
    """Answers gh/git calls; optionally delegates node/python calls to the real subprocess."""

    def __init__(self, *, issue=None, reactions=None, reactions_fail=False, issue_fail=False,
                 commit_fail=False, real_fallback=True):
        self.commands: list[list[str]] = []
        self.inputs: list[tuple[list[str], str | None]] = []
        self.issue = issue
        self.reactions = reactions if reactions is not None else []
        self.reactions_fail = reactions_fail
        self.issue_fail = issue_fail
        self.commit_fail = commit_fail
        self.real_fallback = real_fallback

    def __call__(self, cmd, *, input_text=None, env=None, cwd=None):
        self.commands.append(list(cmd))
        self.inputs.append((list(cmd), input_text))
        if cmd[0] == "gh":
            if cmd[1:3] == ["issue", "view"]:
                if self.issue_fail:
                    return subprocess.CompletedProcess(cmd, 1, "", "gh issue view failed")
                return subprocess.CompletedProcess(cmd, 0, json.dumps(self.issue or {}), "")
            if cmd[1] == "api":
                if self.reactions_fail:
                    return subprocess.CompletedProcess(cmd, 1, "", "reactions api failed")
                return subprocess.CompletedProcess(cmd, 0, json.dumps(self.reactions), "")
            if cmd[1:2] == ["issue"]:
                return subprocess.CompletedProcess(cmd, 0, "ok", "")
            return subprocess.CompletedProcess(cmd, 0, "", "")
        if cmd[0] == "git":
            if self.commit_fail and cmd[1] == "commit":
                return subprocess.CompletedProcess(cmd, 1, "", "nothing to commit")
            return subprocess.CompletedProcess(cmd, 0, "ok", "")
        if self.real_fallback:
            return subprocess.run(
                cmd, input=input_text, capture_output=True, text=True, encoding="utf-8",
                errors="replace", env=env, cwd=cwd, check=False,
            )
        return subprocess.CompletedProcess(cmd, 0, "", "")


class TestApproveFlow(PublishTestBase):
    def test_issue_approval_end_to_end_evidence_reactions_commit_and_gh(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            data_dir, approved_dir = self.make_env(tmpdir)
            packet = self.make_packet()
            body = self.make_issue_body(packet)
            issue = {
                "title": "[Build submission] Cleric Angel Wall",
                "body": body,
                "author": {"login": "submitter"},
                "url": ISSUE_URL,
                "state": "OPEN",
                "labels": [{"name": "submission"}, {"name": "status:pending"}],
            }
            reactions = [[
                {"content": "+1"}, {"content": "+1"}, {"content": "-1"},
                {"content": "heart"}, {"content": "rocket"},
            ]]
            runner = FakeRunner(issue=issue, reactions=reactions)
            with mock.patch.object(publish, "run_command", runner):
                code, out, err = self.run_publish([
                    "--issue", "42", "--repo", "IrulanSB/siralim-atlas",
                    "--note", "Tested at RD 90",
                    "--data-dir", str(data_dir), "--approved-dir", str(approved_dir),
                ])
            self.assertEqual(code, 0, out + err)
            slug = approve.generate_slug("Cleric Angel Wall", self.spec_name)
            target = approved_dir / f"{slug}.json"
            self.assertTrue(target.exists())
            saved = json.loads(target.read_text(encoding="utf-8"))
            self.assertEqual(saved["slug"], slug)
            self.assertEqual(saved["issueNumber"], 42)
            self.assertEqual(saved["publishedRevision"], 1)
            self.assertEqual(saved["reviewerNote"], "Tested at RD 90")
            self.assertEqual(saved["evidence"]["kind"], "simulated")
            self.assertEqual(shared_fields.validate_evidence(saved["evidence"]), [])
            self.assertGreater(saved["evidence"]["coverage"]["modeledPct"], 0)
            self.assertEqual(saved["reactions"], {
                "up": 2, "down": 1, "heart": 1, "laugh": 0, "hooray": 0, "confused": 0,
                "rocket": 1, "eyes": 0, "total": 5, "net": 1,
                "capturedAt": saved["reactions"]["capturedAt"],
            })
            self.assertEqual(shared_fields.validate_reactions(saved["reactions"]), [])
            self.assertNotIn("supersedes", saved)

            # Shard + meta ledger were rebuilt and validated.
            shard = json.loads((data_dir / "sharedBuilds.json").read_text(encoding="utf-8"))
            self.assertEqual(shard["meta"]["count"], 1)
            published = shard["builds"][0]
            self.assertEqual(published["id"], f"shared:{slug}")
            self.assertEqual(published["issueNumber"], 42)
            self.assertEqual(published["reactions"], saved["reactions"])
            self.assertEqual(published["evidence"], saved["evidence"])
            meta = json.loads((data_dir / "meta.json").read_text(encoding="utf-8"))
            self.assertEqual(meta["counts"]["sharedBuilds"], 1)

            gh_cmds = [c for c in runner.commands if c[0] == "gh"]
            self.assertTrue(any(c[1:3] == ["issue", "view"] for c in gh_cmds))
            api_cmds = [c for c in gh_cmds if c[1] == "api"]
            self.assertEqual(len(api_cmds), 1)
            self.assertIn("repos/IrulanSB/siralim-atlas/issues/42/reactions?per_page=100", api_cmds[0])
            edit_cmds = [c for c in gh_cmds if c[1:3] == ["issue", "edit"]]
            self.assertEqual(len(edit_cmds), 1)
            self.assertIn("--remove-label", edit_cmds[0])
            self.assertIn("status:pending", edit_cmds[0])
            self.assertIn("--add-label", edit_cmds[0])
            self.assertIn("status:approved", edit_cmds[0])
            comment_cmds = [c for c in gh_cmds if c[1:3] == ["issue", "comment"]]
            self.assertEqual(len(comment_cmds), 1)
            comment_body = runner.inputs[[c for c, _ in runner.inputs].index(comment_cmds[0])][1] or ""
            self.assertIn("## Approved", comment_body)
            self.assertIn("Simulated evidence", comment_body)
            self.assertIn(f"shared:{slug}", comment_body)
            self.assertIn("total 5", comment_body)
            self.assertIn("net +1", comment_body)

            git_cmds = [c for c in runner.commands if c[0] == "git"]
            self.assertTrue(any(c[1] == "add" for c in git_cmds))
            commit_cmds = [c for c in git_cmds if c[1] == "commit"]
            self.assertEqual(len(commit_cmds), 1)
            self.assertIn("Cleric Angel Wall", commit_cmds[0][-1])
            self.assertIn("#42", commit_cmds[0][-1])
            self.assertFalse(any("push" in c for c in git_cmds))
            self.assertIn("nothing has been pushed or deployed", out)

    def test_issue_supersedes_field_links_new_slug_revision(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            data_dir, approved_dir = self.make_env(tmpdir)
            p1 = self.make_packet(submission_id="sub_pubtest0001", slot_note="Original")
            path1 = tmpdir / "p1.json"
            path1.write_text(json.dumps(p1), encoding="utf-8")
            code, out, err = self.run_publish([
                "--packet", str(path1), "--slug", "base-build", "--skip-evidence", "--no-gh",
                "--no-commit", "--data-dir", str(data_dir), "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 0, out + err)

            p2 = self.make_packet(submission_id="sub_pubtest0002", title="Cleric Angel Wall Revised", slot_note="Revised")
            issue = {
                "title": "[Build submission] Cleric Angel Wall Revised",
                "body": self.make_issue_body(p2, supersedes="base-build"),
                "author": {"login": "submitter"},
                "url": "https://github.com/IrulanSB/siralim-atlas/issues/43",
                "state": "OPEN",
                "labels": [{"name": "submission"}, {"name": "status:pending"}],
            }
            runner = FakeRunner(issue=issue, reactions=[[{"content": "+1"}]])
            with mock.patch.object(publish, "run_command", runner):
                code, out, err = self.run_publish([
                    "--issue", "43", "--slug", "base-build-rev2", "--skip-evidence", "--no-gh",
                    "--no-commit", "--data-dir", str(data_dir), "--approved-dir", str(approved_dir),
                ])
            self.assertEqual(code, 0, out + err)
            rev2 = json.loads((approved_dir / "base-build-rev2.json").read_text(encoding="utf-8"))
            self.assertEqual(rev2["issueNumber"], 43)
            self.assertEqual(rev2["supersedes"], "base-build")
            self.assertEqual(rev2["publishedRevision"], 2)
            self.assertEqual(rev2["revisionHistory"][0]["revision"], 1)
            self.assertEqual(rev2["revisionHistory"][0]["submissionId"], "sub_pubtest0001")
            self.assertNotIn("evidence", rev2)  # --skip-evidence
            shard = json.loads((data_dir / "sharedBuilds.json").read_text(encoding="utf-8"))
            self.assertEqual({b["slug"] for b in shard["builds"]}, {"base-build", "base-build-rev2"})
            self.assertEqual(shard["builds"][1]["issueNumber"], 43)
            # no gh mutation due to --no-gh, but issue view fetch still happened
            self.assertFalse(any(c[1:3] == ["issue", "edit"] for c in runner.commands if c[0] == "gh"))

    def test_force_revision_same_slug_and_unknown_supersedes_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            data_dir, approved_dir = self.make_env(tmpdir)
            p1 = self.make_packet(submission_id="sub_pubtest0010", slot_note="v1")
            p2 = self.make_packet(submission_id="sub_pubtest0011", slot_note="v2")
            p3 = self.make_packet(submission_id="sub_pubtest0012", slot_note="v3")
            for name, pkt in (("p1.json", p1), ("p2.json", p2), ("p3.json", p3)):
                (tmpdir / name).write_text(json.dumps(pkt), encoding="utf-8")
            base = [
                "--slug", "rev-build", "--skip-evidence", "--no-gh", "--no-commit",
                "--data-dir", str(data_dir), "--approved-dir", str(approved_dir),
            ]
            code, out, err = self.run_publish(["--packet", str(tmpdir / "p1.json"), *base])
            self.assertEqual(code, 0, out + err)

            code, out, err = self.run_publish(["--packet", str(tmpdir / "p2.json"), *base, "--force"])
            self.assertEqual(code, 0, out + err)
            saved = json.loads((approved_dir / "rev-build.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["publishedRevision"], 2)
            self.assertEqual([e["revision"] for e in saved["revisionHistory"]], [1])
            self.assertEqual(saved["revisionHistory"][0]["submissionId"], "sub_pubtest0010")
            self.assertNotIn("supersedes", saved)

            # --supersedes pointing at the same slug implies a revision (no --force needed).
            code, out, err = self.run_publish([
                "--packet", str(tmpdir / "p3.json"), "--supersedes", "rev-build", *base,
            ])
            self.assertEqual(code, 0, out + err)
            saved = json.loads((approved_dir / "rev-build.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["publishedRevision"], 3)
            self.assertEqual([e["revision"] for e in saved["revisionHistory"]], [1, 2])

            # Unknown supersedes target is rejected without writing.
            p4 = self.make_packet(submission_id="sub_pubtest0013", slot_note="v4")
            p4_path = tmpdir / "p4.json"
            p4_path.write_text(json.dumps(p4), encoding="utf-8")
            code, out, err = self.run_publish([
                "--packet", str(p4_path), "--slug", "other-rev", "--supersedes", "does-not-exist",
                "--skip-evidence", "--no-gh", "--no-commit",
                "--data-dir", str(data_dir), "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 1)
            self.assertIn("does-not-exist", err)
            self.assertFalse((approved_dir / "other-rev.json").exists())

    def test_dry_run_evidence_failure_reaction_fallback_and_no_reactions(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            data_dir, approved_dir = self.make_env(tmpdir)
            packet = self.make_packet()
            packet_path = tmpdir / "packet.json"
            packet_path.write_text(json.dumps(packet), encoding="utf-8")
            base = ["--packet", str(packet_path), "--slug", "dry-build", "--no-gh",
                    "--data-dir", str(data_dir), "--approved-dir", str(approved_dir)]

            # Dry run writes nothing and makes no external commands.
            runner = FakeRunner(real_fallback=True)
            shard_before = (data_dir / "sharedBuilds.json").read_bytes()
            meta_before = (data_dir / "meta.json").read_bytes()
            with mock.patch.object(publish, "run_command", runner):
                code, out, err = self.run_publish([*base, "--dry-run"])
            self.assertEqual(code, 0, out + err)
            self.assertIn("Dry run: no files written", out)
            self.assertIn('"evidence": {', out)
            self.assertEqual(list(approved_dir.glob("*.json")), [])
            self.assertEqual((data_dir / "sharedBuilds.json").read_bytes(), shard_before)
            self.assertEqual((data_dir / "meta.json").read_bytes(), meta_before)
            self.assertFalse(any(c[0] in ("gh", "git") for c in runner.commands))

            # Evidence failure aborts approval (no approved file written).
            with mock.patch.object(publish, "compute_evidence", side_effect=RuntimeError("sim exploded")):
                code, out, err = self.run_publish(base)
            self.assertEqual(code, 1)
            self.assertIn("Simulated evidence", err)
            self.assertIn("sim exploded", err)
            self.assertEqual(list(approved_dir.glob("*.json")), [])

            # Issue flow with failing reactions API stores zero counts + warning, approval continues.
            issue = {
                "title": "[Build submission] Cleric Angel Wall",
                "body": self.make_issue_body(packet),
                "author": {"login": "submitter"},
                "url": ISSUE_URL,
                "state": "OPEN",
                "labels": [{"name": "submission"}, {"name": "status:pending"}],
            }
            runner2 = FakeRunner(issue=issue, reactions_fail=True)
            with mock.patch.object(publish, "run_command", runner2):
                code, out, err = self.run_publish([
                    "--issue", "42", "--slug", "zero-react", "--skip-evidence", "--no-gh",
                    "--no-commit", "--data-dir", str(data_dir), "--approved-dir", str(approved_dir),
                ])
            self.assertEqual(code, 0, out + err)
            self.assertIn("zero counts", out + err)
            saved = json.loads((approved_dir / "zero-react.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["reactions"]["total"], 0)
            self.assertEqual(saved["reactions"]["net"], 0)
            self.assertEqual(saved["reactions"]["up"], 0)
            self.assertEqual(saved["reactions"]["eyes"], 0)
            self.assertFalse((approved_dir / "zero-react.json").read_text(encoding="utf-8").count("NaN"))

            # --no-reactions omits the snapshot field entirely.
            packet2 = self.make_packet(submission_id="sub_pubtest0003", title="Cleric Angel Wall No Reactions", slot_note="no reactions")
            issue2 = dict(issue, body=self.make_issue_body(packet2))
            runner3 = FakeRunner(issue=issue2, reactions=[[{"content": "+1"}]])
            with mock.patch.object(publish, "run_command", runner3):
                code, out, err = self.run_publish([
                    "--issue", "42", "--slug", "no-react", "--skip-evidence", "--no-gh", "--no-reactions",
                    "--no-commit", "--data-dir", str(data_dir), "--approved-dir", str(approved_dir),
                ])
            self.assertEqual(code, 0, out + err)
            saved = json.loads((approved_dir / "no-react.json").read_text(encoding="utf-8"))
            self.assertNotIn("reactions", saved)

    def test_commit_failure_reports_error_but_files_remain(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            data_dir, approved_dir = self.make_env(tmpdir)
            packet = self.make_packet(submission_id="sub_pubtest0020", slot_note="commit fail")
            packet_path = tmpdir / "packet.json"
            packet_path.write_text(json.dumps(packet), encoding="utf-8")
            runner = FakeRunner(commit_fail=True)
            with mock.patch.object(publish, "run_command", runner):
                code, out, err = self.run_publish([
                    "--packet", str(packet_path), "--slug", "commit-fail", "--skip-evidence", "--no-gh",
                    "--data-dir", str(data_dir), "--approved-dir", str(approved_dir),
                ])
            self.assertEqual(code, 1)
            self.assertIn("git commit failed", err)
            self.assertTrue((approved_dir / "commit-fail.json").exists())


class TestStatusFlows(PublishTestBase):
    def test_needs_changes_and_reject_update_labels_and_post_note(self) -> None:
        issue = {
            "title": "[Build submission] Something",
            "body": "no packet needed",
            "author": {"login": "submitter"},
            "url": "https://github.com/IrulanSB/siralim-atlas/issues/55",
            "state": "OPEN",
            "labels": [{"name": "submission"}, {"name": "status:pending"}],
        }
        # Dry run: no external calls, no mutations, prints planned comment.
        runner = FakeRunner(issue=issue)
        with mock.patch.object(publish, "run_command", runner):
            code, out, err = self.run_publish(["--issue", "55", "--needs-changes", "--note", "Add artifact tier", "--dry-run"])
        self.assertEqual(code, 0, out + err)
        self.assertIn("Dry run", out)
        self.assertIn("Add artifact tier", out)
        self.assertEqual(runner.commands, [])

        # Real needs-changes: fetch issue, edit label, post comment via stdin body.
        runner = FakeRunner(issue=issue)
        with mock.patch.object(publish, "run_command", runner):
            code, out, err = self.run_publish(["--issue", "55", "--needs-changes", "--note", "Add artifact tier"])
        self.assertEqual(code, 0, out + err)
        edit = [c for c in runner.commands if c[0] == "gh" and c[1:3] == ["issue", "edit"]][0]
        self.assertIn("status:pending", edit)
        self.assertIn("--remove-label", edit)
        self.assertIn("status:needs-changes", edit)
        comment = [c for c in runner.commands if c[0] == "gh" and c[1:3] == ["issue", "comment"]][0]
        body = [text for c, text in runner.inputs if c == comment][0]
        self.assertIn("## Needs changes", body)
        self.assertIn("Add artifact tier", body)
        self.assertIn("@submitter", body)

        # Real reject: status:declined + note.
        runner = FakeRunner(issue=issue)
        with mock.patch.object(publish, "run_command", runner):
            code, out, err = self.run_publish(["--issue", "55", "--reject", "--note", "Not a legal build"])
        self.assertEqual(code, 0, out + err)
        edit = [c for c in runner.commands if c[0] == "gh" and c[1:3] == ["issue", "edit"]][0]
        self.assertIn("status:declined", edit)
        comment = [c for c in runner.commands if c[0] == "gh" and c[1:3] == ["issue", "comment"]][0]
        body = [text for c, text in runner.inputs if c == comment][0]
        self.assertIn("Not approved", body)
        self.assertIn("Not a legal build", body)

        # --note is required for these flows; --reject/--needs-changes require --issue.
        code, out, err = self.run_publish(["--issue", "55", "--reject"])
        self.assertEqual(code, 2)
        code, out, err = self.run_publish(["--reject", "--note", "nope"])
        self.assertEqual(code, 2)
        with self.assertRaises(SystemExit) as ctx:
            self.run_publish(["--issue", "55", "--reject", "--needs-changes", "--note", "x"])
        self.assertNotEqual(ctx.exception.code, 0)

        # --no-gh skips mutations but still prints the comment; fetch is mocked.
        runner = FakeRunner(issue=issue)
        with mock.patch.object(publish, "run_command", runner):
            code, out, err = self.run_publish(["--issue", "55", "--needs-changes", "--note", "Offline", "--no-gh"])
        self.assertEqual(code, 0, out + err)
        self.assertFalse(any(c[1:3] in (["issue", "edit"], ["issue", "comment"]) for c in runner.commands if c[0] == "gh"))

    def test_label_command_construction_and_reaction_parsing(self) -> None:
        cmd = publish.build_label_edit_command(42, "Owner/Repo", "approved", ["submission", "status:pending", "status:needs-changes"])
        self.assertEqual(cmd[:4], ["gh", "issue", "edit", "42"])
        self.assertIn("--remove-label", cmd)
        self.assertIn("status:pending", cmd)
        self.assertIn("status:needs-changes", cmd)
        self.assertNotIn("status:declined", cmd)
        self.assertEqual(cmd[cmd.index("--add-label") + 1], "status:approved")
        # Empty label list means "no status labels to remove", not fallback defaults.
        cmd_empty = publish.build_label_edit_command(7, "Owner/Repo", "declined", [])
        self.assertNotIn("--remove-label", cmd_empty)
        self.assertEqual(cmd_empty[cmd_empty.index("--add-label") + 1], "status:declined")
        counts = publish.parse_reaction_pages([[{"content": "+1"}, {"content": "heart"}], [{"content": "+1"}, {"content": "eyes"}]])
        self.assertEqual(counts, {"+1": 2, "heart": 1, "eyes": 1})
        snap = shared_fields.make_reactions(counts, "2026-12-22T00:00:00Z")
        self.assertEqual(snap["up"], 2)
        self.assertEqual(snap["down"], 0)
        self.assertEqual(snap["total"], 4)
        self.assertEqual(snap["net"], 2)
        self.assertEqual(snap["laugh"], 0)
        self.assertEqual(shared_fields.validate_reactions(snap), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
