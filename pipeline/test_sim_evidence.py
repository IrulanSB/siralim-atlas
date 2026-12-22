"""Tests for pipeline/sim_evidence.mjs (real Node + esbuild against public/data)."""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import shared_fields  # noqa: E402

SCRIPT = PIPELINE_DIR / "sim_evidence.mjs"
DATA_DIR = ROOT / "public" / "data"


def make_slot(creature_id, i):
    return {
        "id": f"ssl-sample-{i + 1}",
        "creatureId": creature_id,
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


def sample_build(creature_count=6):
    meta = json.loads((DATA_DIR / "meta.json").read_text(encoding="utf-8"))
    specs = json.loads((DATA_DIR / "specs.json").read_text(encoding="utf-8"))
    creatures = json.loads((DATA_DIR / "creatures.json").read_text(encoding="utf-8"))
    party = [make_slot(c["id"], i) for i, c in enumerate(creatures[:creature_count])]
    if creature_count < 6:
        party.extend(make_slot(None, i) for i in range(creature_count, 6))
    return {
        "id": "shared-sim-evidence-sample",
        "name": "Sim Evidence Sample",
        "createdAt": "2026-12-22T00:00:00Z",
        "updatedAt": "2026-12-22T00:00:00Z",
        "dataVersion": meta["snapshot"],
        "notes": "",
        "specializationId": specs[0]["id"],
        "party": party,
        "perkRanks": {},
        "anointments": [],
        "ascensionAllSpecs": False,
        "relics": [],
        "cardTargets": {},
        "guildTargets": {},
    }


class TestSimEvidence(unittest.TestCase):
    def run_script(self, args: list[str], input_text: str | None = None):
        return subprocess.run(
            ["node", str(SCRIPT), *args],
            cwd=str(ROOT), input=input_text, capture_output=True, text=True,
            encoding="utf-8", errors="replace", check=False, timeout=120,
        )

    def test_full_build_evidence_shape_and_determinism(self):
        with tempfile.TemporaryDirectory() as tmp:
            build_path = Path(tmp) / "build.json"
            build_path.write_text(json.dumps(sample_build(6)), encoding="utf-8")
            proc1 = self.run_script(["--build", str(build_path), "--data-dir", str(DATA_DIR),
                                     "--generated-at", "2026-12-22T00:00:00Z"])
            self.assertEqual(proc1.returncode, 0, proc1.stderr)
            evidence = json.loads(proc1.stdout)
            self.assertEqual(shared_fields.validate_evidence(evidence), [])
            self.assertEqual(evidence["kind"], "simulated")
            self.assertEqual(evidence["generatedAt"], "2026-12-22T00:00:00Z")
            meta = json.loads((DATA_DIR / "meta.json").read_text(encoding="utf-8"))
            self.assertEqual(evidence["dataVersion"], meta["snapshot"])
            cov = evidence["coverage"]
            for key in ("exact", "approx", "unmodeled", "exactPct", "approxPct", "modeledPct", "unmodeledPct"):
                self.assertIn(key, cov)
            self.assertGreaterEqual(cov["exact"] + cov["approx"] + cov["unmodeled"], 1)
            self.assertAlmostEqual(cov["exactPct"] + cov["approxPct"] + cov["unmodeledPct"], 100, delta=0.3)
            self.assertAlmostEqual(cov["modeledPct"], cov["exactPct"] + cov["approxPct"], delta=0.2)
            self.assertGreaterEqual(evidence["dummy"]["expectedDamage"], 0)
            self.assertGreaterEqual(evidence["dummy"]["speed"], 0)
            self.assertTrue(0 <= evidence["dummy"]["consistencyPct"] <= 100)
            self.assertTrue(0 <= evidence["enemy"]["survivabilityPct"] <= 100)
            self.assertGreaterEqual(evidence["enemy"]["control"], 0)
            self.assertTrue(0 <= evidence["enemy"]["reliabilityPct"] <= 100)
            self.assertIn("enemyHpRemainingPct", evidence["enemy"])
            self.assertTrue(0 <= evidence["score"] <= 100)
            self.assertGreater(evidence["assumptionsCount"], 0)

            # Deterministic: same build + same generatedAt -> identical JSON.
            proc2 = self.run_script(["--build", str(build_path), "--data-dir", str(DATA_DIR),
                                     "--generated-at", "2026-12-22T00:00:00Z"])
            self.assertEqual(proc2.returncode, 0, proc2.stderr)
            self.assertEqual(json.loads(proc2.stdout), evidence)

            # Packets (content.build) and stdin '-' are accepted too.
            packet = {"content": {"build": sample_build(6)}}
            proc3 = self.run_script(["--build", "-", "--generated-at", "2026-12-22T00:00:00Z"], input_text=json.dumps(packet))
            self.assertEqual(proc3.returncode, 0, proc3.stderr)
            self.assertEqual(json.loads(proc3.stdout), evidence)

    def test_partial_build_and_errors(self):
        with tempfile.TemporaryDirectory() as tmp:
            build_path = Path(tmp) / "partial.json"
            build_path.write_text(json.dumps(sample_build(2)), encoding="utf-8")
            proc = self.run_script(["--build", str(build_path), "--generated-at", "2026-12-22T00:00:00Z"])
            self.assertEqual(proc.returncode, 0, proc.stderr)
            evidence = json.loads(proc.stdout)
            self.assertEqual(shared_fields.validate_evidence(evidence), [])

            bad_path = Path(tmp) / "bad.json"
            bad_path.write_text("{not json", encoding="utf-8")
            proc = self.run_script(["--build", str(bad_path)])
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("sim_evidence:", proc.stderr)

            proc = self.run_script(["--bogus"])
            self.assertNotEqual(proc.returncode, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
