"""Focused validation tests for spell classes."""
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


class SpellClassValidationTests(unittest.TestCase):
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

    def test_all_spell_classes_are_valid_five_class_names(self) -> None:
        spells = json.loads((DATA / "spells.json").read_text(encoding="utf-8"))
        self.assertEqual(len(spells), 747)
        classes = {"Chaos", "Death", "Life", "Nature", "Sorcery"}
        for spell in spells:
            self.assertIn(spell["klass"], classes, spell["name"])
        rupture = next(s for s in spells if s["id"] == "spell:rupture")
        # The installed game's readable data carries only the localized name/description
        # (L_SN_RUPTURE / L_SD_RUPTURE), not a class column. Venedon's Chaos god shop sells
        # Rupture (public/data/spells.json acquisition) and the wiki lists Class=Chaos.
        self.assertEqual(rupture["name"], "Rupture")
        self.assertEqual(rupture["klass"], "Chaos")

    def test_invalid_spell_class_is_rejected(self) -> None:
        path = self.data_dir / "spells.json"
        spells = json.loads(path.read_text(encoding="utf-8"))
        next(s for s in spells if s["id"] == "spell:rupture")["klass"] = "Fire"
        path.write_text(json.dumps(spells, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        result = self.run_validator()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("bad class", result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
