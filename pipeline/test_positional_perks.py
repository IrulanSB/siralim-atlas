"""Focused validation tests for curated Animator positional perk rules."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT = PIPELINE_DIR.parent
DATA = ROOT / "public" / "data"
VALIDATOR = PIPELINE_DIR / "validate_data.py"


class PositionalPerkValidationTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.data_dir = Path(self._tmp.name) / "data"
        shutil.copytree(DATA, self.data_dir)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def run_validator(self) -> subprocess.CompletedProcess[str]:
        env = dict(os.environ)
        env["SIRALIM_ATLAS_DATA_DIR"] = str(self.data_dir)
        return subprocess.run(
            [sys.executable, str(VALIDATOR)],
            capture_output=True, text=True, env=env, cwd=str(ROOT),
        )

    def edit_rules(self, mutate) -> None:
        path = self.data_dir / "rules.json"
        rules = json.loads(path.read_text(encoding="utf-8"))
        mutate(rules["positionalPerks"])
        path.write_text(json.dumps(rules, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    def test_curated_positional_perks_validate(self) -> None:
        result = self.run_validator()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_unknown_perk_id_is_rejected(self) -> None:
        self.edit_rules(lambda rows: rows[0].update({"perkId": "perk:animator:not-real"}))
        result = self.run_validator()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unknown perkId", result.stdout + result.stderr)

    def test_invalid_target_slot_is_rejected(self) -> None:
        self.edit_rules(lambda rows: rows[0].update({"targetPartySlot": 7}))
        result = self.run_validator()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("targetPartySlot must be an integer 2..6", result.stdout + result.stderr)

    def test_unknown_subject_and_duplicate_perk_are_rejected(self) -> None:
        self.edit_rules(lambda rows: rows[0].update({"subjectCreatureId": "creature:not-real"}))
        result = self.run_validator()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unknown subjectCreatureId", result.stdout + result.stderr)

        self.edit_rules(lambda rows: (rows[0].update({"subjectCreatureId": "creature:animatus"}),
                                      rows[1].update({"perkId": rows[0]["perkId"]})))
        duplicate = self.run_validator()
        self.assertNotEqual(duplicate.returncode, 0)
        self.assertIn("duplicate perkId", duplicate.stdout + duplicate.stderr)


if __name__ == "__main__":
    unittest.main()
