"""Focused validation tests for the curated Riddle Dwarf templates."""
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

EXPECTED = [
    {"id": "L_D_RIDDLE1", "kind": "creature-class", "subject": "creature", "text": "What class does the {1} belong to?", "source": "game-files"},
    {"id": "L_D_RIDDLE2", "kind": "god-realm", "subject": "god", "text": "{1} rules over which Realm?", "source": "game-files"},
    {"id": "L_D_RIDDLE3", "kind": "realm-god", "subject": "realm", "text": "Which god rules over {1}?", "source": "game-files"},
    {"id": "L_D_RIDDLE4", "kind": "spell-class", "subject": "spell", "text": "What class does the {1} spell belong to?", "source": "game-files"},
]


class RiddleTemplateDataTests(unittest.TestCase):
    def test_curated_and_merged_rules_contain_exact_four_game_templates(self) -> None:
        rules = json.loads((DATA / "rules.json").read_text(encoding="utf-8"))
        curated = json.loads((ROOT / "data" / "curated" / "core.json").read_text(encoding="utf-8"))
        self.assertEqual(rules.get("riddleTemplates"), EXPECTED)
        self.assertEqual(curated.get("riddleTemplates"), EXPECTED)

    def test_riddle_answer_lookups_are_one_to_one(self) -> None:
        reference = json.loads((DATA / "reference.json").read_text(encoding="utf-8"))
        pairs = reference["godsAndRealms"]
        self.assertEqual(len(pairs), 30)
        self.assertEqual(len({p["god"] for p in pairs}), 30)
        self.assertEqual(len({p["realm"] for p in pairs}), 30)
        for name in ("creatures", "spells"):
            rows = json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))
            self.assertTrue(all(r.get("klass") in {"Chaos", "Life", "Nature", "Death", "Sorcery"} for r in rows), name)


class RiddleTemplateValidatorTests(unittest.TestCase):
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
        mutate(rules)
        path.write_text(json.dumps(rules, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    def test_curated_templates_validate(self) -> None:
        result = self.run_validator()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_missing_list_is_rejected(self) -> None:
        self.edit_rules(lambda rules: rules.pop("riddleTemplates"))
        result = self.run_validator()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("riddleTemplates", result.stdout + result.stderr)

    def test_extra_template_is_rejected(self) -> None:
        self.edit_rules(lambda rules: rules["riddleTemplates"].append(dict(rules["riddleTemplates"][0], id="L_D_RIDDLE5")))
        result = self.run_validator()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("expected 4 entries", result.stdout + result.stderr)

    def test_text_and_source_must_match_game_strings(self) -> None:
        def mutate(rules):
            rules["riddleTemplates"][1]["text"] = "{1} rules over which realm?"
            rules["riddleTemplates"][3]["source"] = "wiki"
        self.edit_rules(mutate)
        result = self.run_validator()
        output = result.stdout + result.stderr
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("riddleTemplates[2]", output)
        self.assertIn("riddleTemplates[4]: source must be game-files", output)


if __name__ == "__main__":
    unittest.main()
