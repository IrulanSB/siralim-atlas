"""Tests for pipeline/extract_icons.py (stdlib unittest, no game install required).

Run with:
    python pipeline/test_extract_icons.py
    python -m unittest discover -s pipeline -p "test_*.py"

The manifest/PNG tests run anywhere. The data.win decode sanity check is skipped
when the game install is not present (or SIRALIM_GAME_DIR points elsewhere).
"""
from __future__ import annotations

import bz2
import contextlib
import hashlib
import io
import json
import mmap
import os
import struct
import sys
import unittest
import zlib
from pathlib import Path
from unittest import mock

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import extract_icons as ex  # noqa: E402


def build_fioq_fixture(width: int = 8, height: int = 5) -> tuple[bytes, list[tuple[int, int, int, int]]]:
    """Synthetic FIOQ stream exercising every opcode branch (index/run/diff/color)."""
    ops = bytearray()
    expected: list[tuple[int, int, int, int]] = []

    # 1. COLOR (R,G,B) from initial (0,0,0,255) -> (10,20,30,255)
    ops += bytes((0xFE, 10, 20, 30))
    expected.append((10, 20, 30, 255))

    # 2. DIFF_8: dr=+1, dg=-1, db=0 -> (11,19,30,255)
    ops.append(0x80 | (1 << 4) | (3 << 2) | 0)
    expected.append((11, 19, 30, 255))

    # 3. DIFF_16: dr=-1, dg=+2, db=-2 -> (10,21,28,255)
    ops += bytes((0xC0 | 31, (2 << 4) | 14))
    expected.append((10, 21, 28, 255))

    # 4. DIFF_24: dr=-2, dg=+3, db=-4, da=-1 -> (8,24,24,254)
    merged = ((30 << 15) | (3 << 10) | (28 << 5) | 31)
    ops += bytes((0xE0 | ((merged >> 16) & 0x0F), (merged >> 8) & 0xFF, merged & 0xFF))
    expected.append((8, 24, 24, 254))

    # 5. COLOR (A only): alpha=128 -> (8,24,24,128)
    ops += bytes((0xF1, 128))
    expected.append((8, 24, 24, 128))

    # 6. INDEX 63 -> color stored by pixel 1, (10,20,30,255)
    ops.append(63)
    expected.append((10, 20, 30, 255))

    # 7. RUN_8 with value 2 -> 3 pixels of the current color
    ops.append(0x40 | 2)
    expected.extend([(10, 20, 30, 255)] * 3)

    # 8. COLOR (R only) -> (200,20,30,255)
    ops += bytes((0xF8, 200))
    expected.append((200, 20, 30, 255))

    # 9. RUN_16 value 0 -> 33 pixels, clipped at the image size
    ops += bytes((0x60, 0))
    remaining = width * height - len(expected)
    expected.extend([(200, 20, 30, 255)] * remaining)

    inner = b"fioq" + struct.pack("<HHI", width, height, len(ops)) + bytes(ops)
    return inner, expected


def rgba_to_tuples(rgba: bytes) -> list[tuple[int, int, int, int]]:
    return [tuple(rgba[i : i + 4]) for i in range(0, len(rgba), 4)]  # type: ignore[misc]


class DecoderTests(unittest.TestCase):
    def test_decode_fioq_all_opcodes(self) -> None:
        fioq, expected = build_fioq_fixture()
        w, h, rgba = ex.decode_fioq(fioq)
        self.assertEqual((w, h), (8, 5))
        self.assertEqual(len(rgba), 8 * 5 * 4)
        self.assertEqual(rgba_to_tuples(rgba), expected)

    def test_decode_fioq_rgb_and_alpha_channels(self) -> None:
        # Start color is (0,0,0,255); a 1x1 image can be a single COLOR op setting all channels.
        ops = bytes((0xFF, 1, 2, 3, 4))
        fioq = b"fioq" + struct.pack("<HHI", 1, 1, len(ops)) + ops
        w, h, rgba = ex.decode_fioq(fioq)
        self.assertEqual((w, h), (1, 1))
        self.assertEqual(tuple(rgba), (1, 2, 3, 4))

    def test_decode_fioq_initial_run_uses_initial_color(self) -> None:
        # RUN_8(0) emits one pixel of the initial color (0,0,0,255).
        ops = bytes((0x40,))
        fioq = b"fioq" + struct.pack("<HHI", 1, 1, len(ops)) + ops
        self.assertEqual(tuple(ex.decode_fioq(fioq)[2]), (0, 0, 0, 255))

    def test_decode_fioq_rejects_bad_input(self) -> None:
        with self.assertRaises(ValueError):
            ex.decode_fioq(b"nope" + b"\x00" * 12)
        with self.assertRaises(ValueError):
            ex.decode_fioq(b"fioq" + struct.pack("<HHI", 2, 2, 0))
        with self.assertRaises(ValueError):
            ex.decode_fioq(b"fioq" + struct.pack("<HHI", 0, 0, 0))
        # DIFF_16 missing its second byte.
        with self.assertRaises(ValueError):
            ex.decode_fioq(b"fioq" + struct.pack("<HHI", 2, 1, 1) + bytes((0xC0,)))

    def test_decode_texture_blob_fioq_and_2zoq(self) -> None:
        fioq, expected = build_fioq_fixture()
        w, h, rgba = ex.decode_texture_blob(fioq)
        self.assertEqual((w, h, rgba_to_tuples(rgba)), (8, 5, expected))

        wrapped = b"2zoq" + struct.pack("<HHI", 8, 5, len(fioq)) + bz2.compress(fioq)
        w2, h2, rgba2 = ex.decode_texture_blob(wrapped)
        self.assertEqual((w2, h2, rgba2), (w, h, rgba))

        with self.assertRaises(ValueError):
            ex.decode_texture_blob(b"junk" + b"\x00" * 12)
        bad_length = b"2zoq" + struct.pack("<HHI", 8, 5, len(fioq) + 1) + bz2.compress(fioq)
        with self.assertRaises(ValueError):
            ex.decode_texture_blob(bad_length)

    def test_encode_png_is_valid_deterministic_and_lossless(self) -> None:
        rgba = bytes((255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 255, 9, 8, 7, 6))
        png = ex.encode_png(2, 2, rgba)
        self.assertEqual(png, ex.encode_png(2, 2, rgba))
        self.assertTrue(png.startswith(ex.PNG_SIGNATURE))
        self.assertEqual(ex.png_dimensions(png), (2, 2))
        # Extract IDAT and confirm the scanlines round-trip.
        offset = 8
        idat = b""
        while offset < len(png):
            length = struct.unpack_from(">I", png, offset)[0]
            tag = png[offset + 4 : offset + 8]
            payload = png[offset + 8 : offset + 8 + length]
            if tag == b"IDAT":
                idat += payload
            offset += 12 + length
        raw = zlib.decompress(idat)
        self.assertEqual(raw, b"\x00" + rgba[:8] + b"\x00" + rgba[8:])
        with self.assertRaises(ValueError):
            ex.encode_png(2, 2, b"\x00" * 3)
        with self.assertRaises(ValueError):
            ex.png_dimensions(b"not a png")

    def test_crop_rgba_normalizes_only_fully_transparent_pixels(self) -> None:
        page = bytes(
            (
                1, 2, 3, 0,      # fully transparent -> RGB zeroed
                4, 5, 6, 128,    # semi-transparent -> preserved
                7, 8, 9, 255,    # opaque -> preserved
                0, 0, 0, 0,
            )
        )
        cropped = ex.crop_rgba(2, 2, page, 0, 0, 2, 1)
        self.assertEqual(tuple(cropped[:4]), (0, 0, 0, 0))
        self.assertEqual(tuple(cropped[4:8]), (4, 5, 6, 128))
        with self.assertRaises(ValueError):
            ex.crop_rgba(2, 2, page, 1, 0, 2, 1)

    def test_find_game_dir_honours_env_override(self) -> None:
        with mock.patch.dict(os.environ, {ex.GAME_DIR_ENV: "/tmp/siralim-test"}, clear=False):
            self.assertEqual(ex.find_game_dir(), Path("/tmp/siralim-test"))
        self.assertEqual(ex.find_game_dir("/tmp/explicit"), Path("/tmp/explicit"))


class ManifestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest = ex._read_json(ex.MANIFEST_PATH)
        cls.targets, cls.aliases = ex.build_targets()
        cls.entries = cls.manifest["icons"]
        cls.by_kind_id = {(entry["kind"], entry["id"]): entry for entry in cls.entries}

    def test_counts_and_sizes(self) -> None:
        expected_counts = {
            "status": 38,
            "class": 5,
            "stat": 6,
            "resource": 5,
            "spec": 43,
            "relic": 31,
            "minion": 17,
            "emblem": 30,
            "material": 34,
        }
        self.assertEqual(self.manifest["counts"], expected_counts)
        self.assertEqual(self.manifest["total"], 209)
        self.assertEqual(len(self.entries), 209)
        self.assertEqual(self.manifest["totalBytes"], sum(e["bytes"] for e in self.entries))
        self.assertEqual(self.manifest["aliases"], self.aliases)
        self.assertLess(self.manifest["totalBytes"], 512 * 1024)
        self.assertLess(self.manifest["totalBytes"], 100 * 1024)  # current extracted total ~55 KB
        self.assertEqual(self.manifest["source"]["steamBuild"], "20548371")

    def test_every_entry_has_a_valid_png_matching_manifest(self) -> None:
        self.assertEqual(len(self.by_kind_id), 209)
        for entry in self.entries:
            kind = entry["kind"]
            path = ex.PUBLIC_DIR / entry["path"]
            self.assertTrue(path.is_file(), entry["path"])
            self.assertEqual(entry["path"], f"sprites/icons/{ex.KIND_DIRS[kind]}/{entry['slug']}.png")
            data = path.read_bytes()
            self.assertEqual(len(data), entry["bytes"], entry["path"])
            self.assertEqual(hashlib.sha256(data).hexdigest(), entry["sha256"], entry["path"])
            self.assertEqual(ex.png_dimensions(data), (entry["width"], entry["height"]), entry["path"])
            expected = ex.EXPECTED_KIND_SIZES[kind]
            self.assertEqual((entry["width"], entry["height"]), (expected, expected), entry["path"])
            self.assertIn(entry["sprite"], ex.MINION_SPRITE_TO_ID if kind == "minion" else [entry["sprite"]])

    def test_manifest_matches_canonical_mapping(self) -> None:
        expected = {(t.kind, t.id): t for t in self.targets}
        self.assertEqual(set(self.by_kind_id), set(expected))
        for key, target in expected.items():
            entry = self.by_kind_id[key]
            self.assertEqual(entry["sprite"], target.sprite, key)
            self.assertEqual(entry["slug"], target.slug, key)
            self.assertEqual(entry["canonical"], target.canonical, key)

        # 38 statuses, 43 specs, 31 relics, 30 emblems, 34 materials, 15 mapped + 2 raw minions.
        reference = ex._read_json(ex.PUBLIC_DIR / "data" / "reference.json")
        specs = ex._read_json(ex.PUBLIC_DIR / "data" / "specs.json")
        relics = ex._read_json(ex.PUBLIC_DIR / "data" / "relics.json")
        materials = ex._read_json(ex.PUBLIC_DIR / "data" / "materials.json")
        self.assertEqual(
            {e["id"] for e in self.entries if e["kind"] == "status"},
            {row["id"].split(":", 1)[-1] for row in reference["statuses"]},
        )
        self.assertEqual({e["id"] for e in self.entries if e["kind"] == "spec"}, {row["id"] for row in specs})
        self.assertEqual({e["id"] for e in self.entries if e["kind"] == "relic"}, {row["id"] for row in relics})
        self.assertEqual({e["id"] for e in self.entries if e["kind"] == "emblem"}, {ex._compact(row["god"]) for row in reference["godsAndRealms"]})
        self.assertTrue({e["id"] for e in self.entries if e["kind"] == "material"} <= {row["id"] for row in materials})
        self.assertEqual(len({e["id"] for e in self.entries if e["kind"] == "material"}), 34)
        self.assertEqual(
            {e["id"] for e in self.entries if e["kind"] == "minion" and not e["canonical"]},
            {"inner-demons", "shambling-horror"},
        )
        reference_minions = {row["id"] for row in reference["minions"]}
        mapped_minions = {e["id"] for e in self.entries if e["kind"] == "minion" and e["canonical"]}
        self.assertEqual(len(mapped_minions), 15)
        self.assertTrue(mapped_minions <= reference_minions)
        # Special manual mappings verified against game files / wiki notes.
        self.assertEqual(self.by_kind_id[("spec", "spec:defiler")]["sprite"], "spec_occultist")
        self.assertEqual(self.by_kind_id[("spec", "spec:rune-knight")]["sprite"], "spec_deathknight")
        self.assertEqual(self.by_kind_id[("minion", "minion:torun-junior")]["sprite"], "stat_m_liltorun")
        self.assertEqual(self.by_kind_id[("emblem", "4080")]["sprite"], "emblem_r080")
        self.assertEqual(self.by_kind_id[("material", "material:sigil-of-the-denizen")]["sprite"], "mat_master_denizen")

    def test_no_stale_or_extra_pngs(self) -> None:
        disk = {
            f"sprites/icons/{p.relative_to(ex.ICON_DIR).as_posix()}" for p in ex.ICON_DIR.rglob("*.png")
        }
        self.assertEqual(disk, {e["path"] for e in self.entries})

    def test_generated_game_icons_ts_is_in_sync(self) -> None:
        self.assertEqual(ex.TS_PATH.read_text(encoding="utf-8"), ex.generate_game_icons_ts(self.manifest))
        ts = ex.TS_PATH.read_text(encoding="utf-8")
        for entry in self.entries:
            self.assertIn(f"'{entry['path']}'", ts)
        self.assertIn("export const GAME_ICON_TOTAL = 209;", ts)

    def test_check_mode_passes(self) -> None:
        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            errors = ex.check_assets()
        self.assertEqual(errors, [])
        self.assertIn("OK: 209 icons", buffer.getvalue())
        buffer = io.StringIO()
        with contextlib.redirect_stdout(buffer):
            self.assertEqual(ex.main(["--check"]), 0)

    def test_decode_page_sanity_when_game_installed(self) -> None:
        game_dir = ex.find_game_dir()
        data_win = game_dir / ex.DATA_WIN_NAME
        if not data_win.is_file():
            self.skipTest(f"game install not available at {data_win}")
        samples = [
            ("status", "burning", "stat_b_burn", 69),
            ("status", "agile", "stat_g_agile", 69),
            ("class", "chaos", "class_chaos", 68),
            ("spec", "spec:defiler", "spec_occultist", 69),
            ("relic", "relic:materium", "relicW_aurum_materium", 14),
            ("material", "material:adepts-tool-bag", "mat_adeptstoolbag", 69),
            ("emblem", "4080", "emblem_r080", 68),
        ]
        with open(data_win, "rb") as handle:
            mm = mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ)
            try:
                index = ex.read_game_index(mm, [s[2] for s in samples])
                page_cache: dict[int, tuple[int, int, bytes]] = {}
                for kind, icon_id, sprite, page in samples:
                    png, meta = ex.extract_icon_png(index, index.sprites, page_cache, sprite, frame=0)
                    self.assertEqual(meta["page"], page)
                    entry = self.by_kind_id[(kind, icon_id)]
                    committed = (ex.PUBLIC_DIR / entry["path"]).read_bytes()
                    self.assertEqual(png, committed, f"{kind}:{icon_id}")
                del index
            finally:
                mm.close()


if __name__ == "__main__":
    unittest.main()
