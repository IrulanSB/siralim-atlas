"""Tests for pipeline/extract_sprites.py (stdlib unittest; game install optional).

Run with:
    python pipeline/test_extract_sprites.py
    python -m unittest discover -s pipeline -p "test_*.py"
"""
from __future__ import annotations

import contextlib
import hashlib
import io
import json
import mmap
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import extract_sprites as es  # noqa: E402


class ComposeTests(unittest.TestCase):
    def test_validate_tpag_rect(self) -> None:
        self.assertEqual(es.validate_tpag_rect((0, 0, 64, 64, 0, 0, 64, 64, 64, 64, 3)), [])
        trimmed = (10, 20, 30, 40, 5, 6, 30, 40, 64, 64, 2)
        self.assertEqual(es.validate_tpag_rect(trimmed), [])
        self.assertTrue(es.validate_tpag_rect((0, 0, 64, 64, 0, 0, 64, 64, 64, 64)))
        self.assertTrue(es.validate_tpag_rect((0, 0, 64, 64, 1, 0, 64, 64, 64, 64, 0)))
        self.assertTrue(es.validate_tpag_rect((0, 0, 64, 64, 0, 0, 64, 64, 32, 32, 0)))
        self.assertTrue(es.validate_tpag_rect((-1, 0, 64, 64, 0, 0, 64, 64, 64, 64, 0)))
        self.assertTrue(es.validate_tpag_rect((0, 0, 10, 10, 0, 0, 11, 10, 64, 64, 0)))

    def test_compose_frame_rgba_places_trimmed_rect_and_normalizes_transparent(self) -> None:
        # 4x4 page: two opaque pixels and one transparent pixel with hidden RGB.
        page = bytearray(4 * 4 * 4)
        page[(1 * 4 + 1) * 4 : (1 * 4 + 1) * 4 + 4] = bytes((10, 20, 30, 255))
        page[(1 * 4 + 2) * 4 : (1 * 4 + 2) * 4 + 4] = bytes((40, 50, 60, 0))
        rect = (1, 1, 2, 1, 1, 2, 2, 1, 4, 3, 7)
        fake_index = es.SpriteIndex(mm=None, chunks={}, sprites={}, pages=[], tpag_bounds=(0, 0))  # type: ignore[arg-type]
        with mock.patch.object(es.base, "decode_page", return_value=(4, 4, bytes(page))):
            rgba, width, height = es.compose_frame_rgba(fake_index, {}, rect)
        self.assertEqual((width, height), (4, 3))
        self.assertEqual(len(rgba), 4 * 3 * 4)
        expected = bytearray(4 * 3 * 4)
        dst = (2 * 4 + 1) * 4
        expected[dst : dst + 4] = bytes((10, 20, 30, 255))
        # Second pixel is fully transparent and its hidden RGB must be zeroed.
        expected[dst + 4 : dst + 8] = bytes((0, 0, 0, 0))
        self.assertEqual(rgba, bytes(expected))

    def test_compose_frame_rgba_full_canvas_passthrough(self) -> None:
        page = bytes((1, 2, 3, 255)) * 4
        rect = (0, 0, 2, 2, 0, 0, 2, 2, 2, 2, 0)
        fake_index = es.SpriteIndex(mm=None, chunks={}, sprites={}, pages=[], tpag_bounds=(0, 0))  # type: ignore[arg-type]
        with mock.patch.object(es.base, "decode_page", return_value=(2, 2, page)):
            rgba, width, height = es.compose_frame_rgba(fake_index, {}, rect)
        self.assertEqual((width, height), (2, 2))
        self.assertEqual(rgba, page)

    def test_compose_frame_rejects_out_of_bounds_rect(self) -> None:
        fake_index = es.SpriteIndex(mm=None, chunks={}, sprites={}, pages=[], tpag_bounds=(0, 0))  # type: ignore[arg-type]
        with self.assertRaises(ValueError):
            es.compose_frame_rgba(fake_index, {}, (0, 0, 64, 64, 1, 0, 64, 64, 64, 64, 0))


class ManifestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest = es.load_manifest()
        cls.entries = cls.manifest["sprites"]
        cls.by_frame = {e["frame"]: e for e in cls.entries}
        cls.extracted = [e for e in cls.entries if e["origin"] == es.ORIGIN_EXTRACTED]
        cls.existing = [e for e in cls.entries if e["origin"] == es.ORIGIN_EXISTING]
        cls.creatures = es.load_creatures()

    def test_manifest_source_and_counts(self) -> None:
        manifest = self.manifest
        self.assertEqual(manifest["schemaVersion"], 1)
        self.assertEqual(manifest["generator"], "pipeline/extract_sprites.py")
        source = manifest["source"]
        self.assertEqual(source["game"], "Siralim Ultimate")
        self.assertEqual(source["steamBuild"], "20548371")
        self.assertEqual(source["file"], "data.win")
        self.assertEqual(source["size"], 904120480)
        self.assertEqual(source["sha256"], "619924b2ac274f50394eb63974a6699d5ce326d97f73cf716dc971367dfb4afa")
        self.assertEqual(source["spriteSheet"], "spr_crits_battle")
        self.assertEqual(manifest["spriteSheet"], {"name": "spr_crits_battle", "width": 64, "height": 64, "frames": 3641})
        self.assertEqual(manifest["counts"], {"total": 1358, "extracted": 161, "repoExisting": 1197})
        self.assertEqual(len(self.entries), 1358)
        self.assertEqual(len(self.extracted), 161)
        self.assertEqual(len(self.existing), 1197)
        self.assertEqual(manifest["totalBytes"], sum(e["bytes"] for e in self.entries))
        self.assertEqual(manifest["creatureCoverage"], {"total": 1362, "withSprite": 1362, "missing": 0})
        self.assertEqual(len({e["frame"] for e in self.entries}), len(self.entries))

    def test_extracted_mapping_provenance_and_audit_anchors(self) -> None:
        methods = {e["mapping"] for e in self.extracted}
        self.assertEqual(methods, {"audit-verified", "planner-decode+overworld-visual-match"})
        self.assertEqual(sum(1 for e in self.extracted if e["mapping"] == "audit-verified"), 4)
        anchors = {
            "creature:bad-apple": 3507,
            "creature:bane-of-piety": 3442,
            "creature:benthic-guardian": 3472,
            "creature:besieged-beast": 3638,
        }
        for cid, frame in anchors.items():
            entry = next(e for e in self.extracted if e["creatureId"] == cid)
            self.assertEqual(entry["frame"], frame)
            self.assertEqual(entry["mapping"], "audit-verified")
        # Mapping entries are exactly the 161 missing 2.0/1.x creatures.
        self.assertEqual(len({e["creatureId"] for e in self.extracted}), 161)
        not_new = [e["creatureId"] for e in self.extracted if not e["isNew2_0"]]
        self.assertEqual(not_new, ["creature:benthic-guardian"])
        self.assertEqual(es.mapping_entries(self.manifest), self.extracted)

    def test_every_sprite_png_matches_manifest(self) -> None:
        for entry in self.entries:
            frame = entry["frame"]
            filename = f"spr_crits_battle_{frame}.png"
            self.assertEqual(entry["file"], filename)
            self.assertEqual(entry["path"], f"sprites/{filename}")
            path = es.PUBLIC_DIR / entry["path"]
            self.assertTrue(path.is_file(), entry["path"])
            data = path.read_bytes()
            self.assertEqual(len(data), entry["bytes"], entry["path"])
            self.assertEqual(hashlib.sha256(data).hexdigest(), entry["sha256"], entry["path"])
            self.assertEqual(es.base.png_dimensions(data), (64, 64), entry["path"])
            self.assertEqual((entry["width"], entry["height"]), (64, 64), entry["path"])

    def test_extracted_entries_have_tpag_provenance(self) -> None:
        for entry in self.extracted:
            self.assertEqual(es.validate_tpag_rect(entry.get("tpagRect")), [], entry["creatureId"])
            self.assertEqual(entry["tpagRect"][8:10], [64, 64], entry["creatureId"])
            self.assertEqual(entry["page"], entry["tpagRect"][10], entry["creatureId"])
            for key in ("creatureName", "family", "klass", "mapping"):
                self.assertTrue(isinstance(entry.get(key), str) and entry[key], (entry["creatureId"], key))
            self.assertIsInstance(entry.get("isNew2_0"), bool)
        for entry in self.existing:
            self.assertNotIn("creatureId", entry)

    def test_no_stale_or_unlisted_sprites(self) -> None:
        disk_numbered = {
            p.name
            for p in es.SPRITE_DIR.glob("spr_crits_battle_*.png")
            if es.SPRITE_FILE_RE.match(p.name)
        }
        self.assertEqual(disk_numbered, {e["file"] for e in self.entries})
        self.assertTrue((es.SPRITE_DIR / es.PLACEHOLDER_FILE).is_file())
        self.assertEqual(len(disk_numbered), 1358)

    def test_every_creature_has_valid_sprite(self) -> None:
        self.assertEqual(len(self.creatures), 1362)
        manifest_paths = {e["path"] for e in self.entries}
        missing = [c["id"] for c in self.creatures if not c.get("sprite")]
        self.assertEqual(missing, [])
        for creature in self.creatures:
            sprite = creature["sprite"]
            self.assertTrue(sprite.startswith("sprites/"), creature["id"])
            self.assertIn(sprite, manifest_paths, creature["id"])
            self.assertTrue((es.PUBLIC_DIR / sprite).is_file(), creature["id"])
        by_id = {c["id"]: c for c in self.creatures}
        for entry in self.extracted:
            self.assertEqual(by_id[entry["creatureId"]]["sprite"], entry["path"])
        self.assertTrue(all(c.get("sprite") for c in self.creatures if c.get("isNew2_0")))
        self.assertEqual(by_id["creature:bad-apple"]["sprite"], "sprites/spr_crits_battle_3507.png")
        self.assertEqual(by_id["creature:almighty-cataclysm"]["sprite"], "sprites/spr_crits_battle_3574.png")
        self.assertEqual(by_id["creature:zyphra"]["sprite"], "sprites/spr_crits_battle_3617.png")

    def test_check_mode_passes(self) -> None:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            errors = es.check_assets()
        self.assertEqual(errors, [], err.getvalue())
        self.assertIn("OK: 1358 battle sprites (161 extracted + 1197 repo-existing)", out.getvalue())
        self.assertIn("1362/1362 creatures mapped", out.getvalue())
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(es.main(["--check"]), 0)

    def test_check_detects_corrupted_sprite_and_missing_creature_mapping(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            shutil.copytree(es.SPRITE_DIR, tmp_root / "sprites")
            (tmp_root / "data").mkdir(parents=True)
            shutil.copy2(es.CREATURES_PATH, tmp_root / "data" / "creatures.json")
            # Corrupt one extracted PNG.
            target = tmp_root / "sprites" / "spr_crits_battle_3507.png"
            target.write_bytes(target.read_bytes() + b"\x00")
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                errors = es.check_assets(tmp_root)
            joined = "\n".join(errors)
            self.assertIn("spr_crits_battle_3507.png", joined)
            self.assertTrue(any("size mismatch" in e or "SHA-256 mismatch" in e for e in errors), joined)
            # Missing sprite field for a creature must also fail.
            target.write_bytes((es.SPRITE_DIR / "spr_crits_battle_3507.png").read_bytes())
            creatures = json.loads((tmp_root / "data" / "creatures.json").read_text(encoding="utf-8"))
            next(c for c in creatures if c["id"] == "creature:bad-apple")["sprite"] = None
            (tmp_root / "data" / "creatures.json").write_text(json.dumps(creatures, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                errors = es.check_assets(tmp_root)
            self.assertTrue(any("have no sprite" in e for e in errors), "\n".join(errors))

    def test_extraction_matches_data_win_when_game_installed(self) -> None:
        data_win = es.find_game_dir() / es.DATA_WIN_NAME
        if not data_win.is_file():
            self.skipTest(f"game install not available at {data_win}")
        samples = [3507, 3574, 3617, 3638, 3434]
        with open(data_win, "rb") as handle:
            with mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as mm:
                index = es.read_sprite_index(mm, [es.SPRITE_SHEET])
                info = index.sprites[es.SPRITE_SHEET]
                self.assertEqual((info.width, info.height, info.frames), (64, 64, 3641))
                page_cache: dict[int, tuple[int, int, bytes]] = {}
                for frame in samples:
                    png, meta = es.extract_frame_png(index, info, page_cache, frame)
                    entry = self.by_frame[frame]
                    committed = (es.PUBLIC_DIR / entry["path"]).read_bytes()
                    self.assertEqual(png, committed, f"frame {frame}")
                    self.assertEqual(meta["tpagRect"], entry["tpagRect"], f"frame {frame}")
                    self.assertEqual(meta["page"], entry["page"], f"frame {frame}")
                del index


if __name__ == "__main__":
    unittest.main()
