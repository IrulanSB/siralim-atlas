"""Tests for pipeline/extract_animations.py (stdlib unittest; game/Pillow optional).

Run with:
    python pipeline/test_extract_animations.py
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

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import extract_animations as ea  # noqa: E402
import extract_sprites as sprites  # noqa: E402


def _lookup_sets() -> dict:
    creatures = json.loads(ea.CREATURES_PATH.read_text(encoding="utf-8"))
    relics = json.loads(ea.RELICS_PATH.read_text(encoding="utf-8"))
    spells = json.loads(ea.SPELLS_PATH.read_text(encoding="utf-8"))
    return {
        "creature_by_id": {c["id"]: c for c in creatures},
        "relic_by_id": {r["id"]: r for r in relics},
        "spell_by_id": {s["id"]: s for s in spells},
        "families": {ea.norm_name(c["family"]) for c in creatures if c.get("family")},
    }


class WebPInfoTests(unittest.TestCase):
    def test_webp_info_rejects_bad_data(self) -> None:
        for bad in (b"", b"not a webp", b"RIFF\x00\x00\x00\x00WEBPjunk", b"RIFF\xff\xff\xff\xffWEBPVP8L"):
            with self.assertRaises(ValueError):
                ea.webp_info(bad)

    def test_webp_info_parses_committed_atlas(self) -> None:
        manifest = json.loads(ea.MANIFEST_PATH.read_text(encoding="utf-8"))
        key = next(iter(manifest["atlases"]))
        atlas = manifest["atlases"][key]
        info = ea.webp_info((ea.PUBLIC_DIR / atlas["url"]).read_bytes())
        self.assertEqual((info["width"], info["height"]), (atlas["width"], atlas["height"]))
        self.assertTrue(info["lossless"])
        self.assertIn("VP8L", info["chunks"])


class ManifestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest = json.loads(ea.MANIFEST_PATH.read_text(encoding="utf-8"))
        cls.atlases = cls.manifest["atlases"]
        cls.sprites = cls.manifest["sprites"]
        cls.counts = cls.manifest["counts"]

    def test_manifest_source_and_counts(self) -> None:
        manifest = self.manifest
        self.assertEqual(manifest["schemaVersion"], 1)
        self.assertEqual(manifest["generator"], "pipeline/extract_animations.py")
        source = manifest["source"]
        self.assertEqual(source["game"], "Siralim Ultimate")
        self.assertEqual(source["steamBuild"], "20548371")
        self.assertEqual(source["file"], "data.win")
        self.assertEqual(source["size"], 904120480)
        self.assertEqual(source["sha256"], "619924b2ac274f50394eb63974a6699d5ce326d97f73cf716dc971367dfb4afa")
        self.assertEqual(manifest["frameSize"], {"width": 64, "height": 64})
        self.assertEqual(manifest["defaults"], {"fps": 12, "loop": False})
        self.assertEqual(self.counts["creature"]["sprites"], 391)
        self.assertEqual(self.counts["creature"]["frames"], 4606)
        self.assertEqual(self.counts["relic"]["sprites"], 31)
        self.assertEqual(self.counts["relic"]["frames"], 429)
        self.assertEqual(self.counts["spell"]["sprites"], 658)
        self.assertEqual(self.counts["spell"]["frames"], 6292)
        totals = self.counts["totals"]
        self.assertEqual(totals["sprites"], 1080)
        self.assertEqual(totals["frames"], 11327)
        self.assertEqual(totals["atlases"], len(self.atlases))
        self.assertEqual(totals["atlasBytes"], sum(a["bytes"] for a in self.atlases.values()))
        self.assertLessEqual(totals["atlasBytes"], ea.MAX_TOTAL_ATLAS_BYTES)
        self.assertEqual(self.counts, ea.compute_counts(self.sprites, self.atlases))
        self.assertIn("summon-effect", manifest["notes"]["creatureAnimations"])
        self.assertIn("null", manifest["notes"]["mapping"])
        self.assertIn("loop", manifest["notes"]["loop"])
        self.assertTrue(all(a["lossless"] is True for a in self.atlases.values()))
        self.assertTrue(all(a["bytes"] <= ea.BUDGET_BYTES for a in self.atlases.values()))

    def test_atlases_are_lossless_webp_with_valid_hashes(self) -> None:
        disk_basenames = set()
        total_bytes = 0
        for key, atlas in self.atlases.items():
            url = atlas["url"]
            self.assertTrue(url.startswith("anim/") and url.endswith(".webp"), url)
            filename = Path(url).name
            self.assertEqual(filename, f"{key}-{atlas['sha256'][:8]}.webp")
            path = ea.PUBLIC_DIR / url
            self.assertTrue(path.is_file(), url)
            data = path.read_bytes()
            disk_basenames.add(filename)
            total_bytes += len(data)
            self.assertEqual(len(data), atlas["bytes"], key)
            self.assertEqual(hashlib.sha256(data).hexdigest(), atlas["sha256"], key)
            info = ea.webp_info(data)
            self.assertEqual((info["width"], info["height"]), (atlas["width"], atlas["height"]), key)
            self.assertTrue(info["lossless"], key)
            self.assertIn("VP8L", info["chunks"], key)
            self.assertEqual(atlas["width"] % 64, 0, key)
            self.assertEqual(atlas["height"] % 64, 0, key)
            self.assertLessEqual(atlas["width"], 16383)
            self.assertLessEqual(atlas["height"], 16383)
        self.assertEqual(total_bytes, self.counts["totals"]["atlasBytes"])
        disk_webps = {p.name for p in ea.ANIM_DIR.glob("*.webp")}
        self.assertEqual(disk_webps, disk_basenames)

    def test_no_individual_frame_files_or_stale_files(self) -> None:
        files = {p.name for p in ea.ANIM_DIR.iterdir() if p.is_file()}
        expected = {Path(a["url"]).name for a in self.atlases.values()} | {"manifest.json"}
        self.assertEqual(files, expected)
        self.assertFalse(list(ea.ANIM_DIR.rglob("*.png")))
        self.assertLess(len(self.atlases), 100)
        self.assertLess(len(self.atlases), self.counts["totals"]["frames"] // 20)

    def test_sprites_frame_rects_and_metadata(self) -> None:
        cells_by_atlas: dict[str, set[tuple[int, int]]] = {key: set() for key in self.atlases}
        frame_totals: dict[str, int] = {key: 0 for key in self.atlases}
        category_sprites = {cat: 0 for cat in ea.CATEGORY_ORDER}
        category_frames = {cat: 0 for cat in ea.CATEGORY_ORDER}
        for name, entry in self.sprites.items():
            category = entry["category"]
            self.assertIn(category, ea.CATEGORY_ORDER, name)
            self.assertEqual(ea.category_for_sprite(name), category, name)
            category_sprites[category] += 1
            atlas_key = entry["atlas"]
            self.assertIn(atlas_key, self.atlases, name)
            atlas = self.atlases[atlas_key]
            frames = entry["frames"]
            self.assertIsInstance(frames, list, name)
            self.assertTrue(frames, name)
            category_frames[category] += len(frames)
            frame_totals[atlas_key] += len(frames)
            self.assertIsInstance(entry["fps"], (int, float), name)
            self.assertGreater(entry["fps"], 0, name)
            self.assertIs(entry["loop"], False, name)
            self.assertIn("mapping", entry, name)
            for rect in frames:
                self.assertIsInstance(rect, list, name)
                self.assertEqual(len(rect), 4, name)
                x, y, w, h = rect
                self.assertEqual((w, h), (64, 64), name)
                self.assertGreaterEqual(x, 0, name)
                self.assertGreaterEqual(y, 0, name)
                self.assertLessEqual(x + w, atlas["width"], name)
                self.assertLessEqual(y + h, atlas["height"], name)
                self.assertEqual(x % 64, 0, name)
                self.assertEqual(y % 64, 0, name)
                cell = (x // 64, y // 64)
                self.assertNotIn(cell, cells_by_atlas[atlas_key], f"{name} overlaps at {cell}")
                cells_by_atlas[atlas_key].add(cell)
        self.assertEqual(category_sprites, {"creature": 391, "relic": 31, "spell": 658})
        self.assertEqual(category_frames, {"creature": 4606, "relic": 429, "spell": 6292})
        for key, atlas in self.atlases.items():
            self.assertEqual(atlas["frames"], frame_totals[key], key)
            self.assertEqual(atlas["frames"], len(cells_by_atlas[key]), key)

    def test_mapping_coverage_and_samples(self) -> None:
        cr, rl, sp = self.counts["creature"], self.counts["relic"], self.counts["spell"]
        self.assertEqual(rl["mappedRelics"], 31)
        self.assertEqual(rl["unmapped"], 0)
        self.assertGreaterEqual(cr["mappedCreatures"], 192)
        self.assertGreaterEqual(cr["mappedFamilies"], 148)
        self.assertGreaterEqual(sp["mappedSpells"], 553)
        self.assertGreater(cr["unmapped"], 0)
        self.assertGreater(sp["unmapped"], 0)
        sample = {
            "anim_badapple": {"kind": "creature", "id": "creature:bad-apple", "name": "Bad Apple"},
            "anim_angel": {"kind": "family", "name": "Angel"},
            "anim_relic_blazefury": {"kind": "relic", "id": "relic:blazefury", "name": "Blazefury"},
            "anim_relic_1kneedles": {"kind": "relic", "id": "relic:thousand-needles", "name": "Thousand Needles"},
            "spe_flamestrike": {"kind": "spell", "id": "spell:flamestrike", "name": "Flamestrike"},
            "spe_azuralsaridalcohol": {"kind": "spell", "id": "spell:arid-alcohol", "name": "Arid Alcohol"},
        }
        for name, mapping in sample.items():
            self.assertIn(name, self.sprites)
            self.assertEqual(self.sprites[name]["mapping"], mapping, name)
        # 2.0 creature summon-effect animations are preserved with source frame counts.
        self.assertEqual(len(self.sprites["anim_badapple"]["frames"]), 12)
        self.assertEqual(self.sprites["anim_badapple"]["category"], "creature")
        self.assertEqual(len(self.sprites["anim_relic_blazefury"]["frames"]), 16)
        self.assertEqual(len(self.sprites["spe_flamestrike"]["frames"]), 8)
        # Unmapped sprites are legitimate and carry mapping: null.
        unmapped = [n for n, e in self.sprites.items() if e["mapping"] is None]
        self.assertTrue(unmapped)
        for name in unmapped[:5]:
            self.assertIsNone(self.sprites[name]["mapping"])

    def test_validate_mapping_handles_missing_gracefully(self) -> None:
        lookups = _lookup_sets()
        self.assertEqual(ea.validate_sprite_mapping(None, "creature", lookups), [])
        self.assertEqual(ea.validate_sprite_mapping(None, "relic", lookups), [])
        self.assertEqual(ea.validate_sprite_mapping(None, "spell", lookups), [])
        self.assertEqual(ea.validate_sprite_mapping({"kind": "family", "name": "Angel"}, "creature", lookups), [])
        errors = ea.validate_sprite_mapping({"kind": "spell", "id": "spell:missing", "name": "Missing"}, "spell", lookups)
        self.assertTrue(errors)
        errors = ea.validate_sprite_mapping({"kind": "family", "name": "No Such Family"}, "creature", lookups)
        self.assertTrue(errors)
        errors = ea.validate_sprite_mapping({"kind": "relic", "id": "relic:blazefury", "name": "Blazefury"}, "spell", lookups)
        self.assertTrue(errors)

    def test_check_mode_passes(self) -> None:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            errors = ea.check_assets()
        self.assertEqual(errors, [], err.getvalue())
        self.assertIn("OK: 1080 animation sprites / 11327 frames", out.getvalue())
        self.assertIn("relic 31/31", out.getvalue())
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(ea.main(["--check"]), 0)

    def test_check_accepts_missing_mapping_and_detects_corruption(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            shutil.copytree(ea.ANIM_DIR, tmp_root / "anim")
            (tmp_root / "data").mkdir(parents=True)
            for name in ("creatures.json", "relics.json", "spells.json"):
                shutil.copy2(ea.PUBLIC_DIR / "data" / name, tmp_root / "data" / name)
            # A missing mapping (mapping: null) with consistent counts must pass validation.
            manifest_path = tmp_root / "anim" / "manifest.json"
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            manifest["sprites"]["anim_badapple"]["mapping"] = None
            manifest["counts"] = ea.compute_counts(manifest["sprites"], manifest["atlases"])
            manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                errors = ea.check_assets(tmp_root)
            self.assertEqual(errors, [], err.getvalue())
            self.assertIn("unmapped", out.getvalue())
            # Corrupting an atlas file must fail.
            atlas_name = Path(manifest["atlases"]["relic-00"]["url"]).name
            atlas_path = tmp_root / "anim" / atlas_name
            atlas_path.write_bytes(atlas_path.read_bytes() + b"\x00")
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                errors = ea.check_assets(tmp_root)
            joined = "\n".join(errors)
            self.assertIn("relic-00", joined)
            self.assertTrue(any("bytes mismatch" in e or "SHA-256 mismatch" in e for e in errors), joined)

    def test_sample_frames_match_data_win_when_available(self) -> None:
        data_win = sprites.find_game_dir() / sprites.DATA_WIN_NAME
        if not data_win.is_file():
            self.skipTest(f"game install not available at {data_win}")
        try:
            from PIL import Image
        except ImportError:
            self.skipTest("Pillow not installed")
        samples = ["anim_badapple", "anim_angel", "anim_relic_blazefury", "spe_flamestrike"]
        with open(data_win, "rb") as handle:
            with mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as mm:
                index = sprites.read_sprite_index(mm, samples)
                page_cache: dict[int, tuple[int, int, bytes]] = {}
                for name in samples:
                    entry = self.sprites[name]
                    atlas = self.atlases[entry["atlas"]]
                    image = Image.open(ea.PUBLIC_DIR / atlas["url"]).convert("RGBA")
                    info = index.sprites[name]
                    self.assertEqual(info.frames, len(entry["frames"]), name)
                    for frame_index in sorted({0, info.frames // 2, info.frames - 1}):
                        rect = sprites.tpag_rect_at(index, info.frame_ptrs[frame_index])
                        rgba, width, height = sprites.compose_frame_rgba(index, page_cache, rect)
                        self.assertEqual((width, height), (64, 64), name)
                        x, y, w, h = entry["frames"][frame_index]
                        self.assertEqual((w, h), (64, 64), name)
                        crop = image.crop((x, y, x + w, y + h)).tobytes()
                        self.assertEqual(crop, rgba, f"{name} frame {frame_index}")
                del index


if __name__ == "__main__":
    unittest.main()
