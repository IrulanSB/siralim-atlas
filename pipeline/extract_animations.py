"""Extract ALL Siralim Ultimate in-game animation sprites into lazy lossless WebP atlases.

Covers every animation sprite in data.win build 20548371:
  - 391 creature `anim_*` sprites (4,606 frames) -- 2.0 summon-effect silhouettes, not idles
  -  31 relic `anim_relic_*` sprites (429 frames)
  - 658 spell `spe_*` sprites (6,292 frames)

Outputs under public/anim/:
  public/anim/manifest.json           compact manifest (sprite -> atlas/frame rects/fps/loop/mapping)
  public/anim/<category>-NN-<sha8>.webp  lossless WebP sprite sheets (16x64px grid, chunks <= 480 KiB)

Each sprite frame is the trimmed TPAG rect composited onto its 64x64 canvas; every
source frame is preserved in source order (including 1x1 blank placeholder frames).
The manifest maps sprite names to creature/relic/spell names where a mapping exists;
unmapped sprites carry `"mapping": null` and must be handled gracefully.

Usage:
    python pipeline/extract_animations.py            # extract (needs installed game + Pillow)
    python pipeline/extract_animations.py --check    # verify committed atlases + manifest (stdlib only)
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import mmap
import os
import re
import struct
import sys
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))
import extract_icons as base  # noqa: E402
import extract_sprites as sprites  # noqa: E402
from extract_sprites import (  # noqa: E402
    DATA_WIN_NAME,
    DATA_WIN_SHA256,
    DATA_WIN_SIZE,
    GAME_DIR_ENV,
    ROOT,
    STEAM_BUILD,
    find_game_dir,
    read_sprite_index,
    sha256_bytes,
    tpag_rect_at,
    validate_tpag_rect,
)

PUBLIC_DIR = ROOT / "public"
ANIM_DIR = PUBLIC_DIR / "anim"
MANIFEST_PATH = ANIM_DIR / "manifest.json"
CREATURES_PATH = PUBLIC_DIR / "data" / "creatures.json"
RELICS_PATH = PUBLIC_DIR / "data" / "relics.json"
SPELLS_PATH = PUBLIC_DIR / "data" / "spells.json"

FRAME_SIZE = 64
ATLAS_COLS = 16
DEFAULT_FPS = 12
BUDGET_BYTES = 480 * 1024  # 480 KiB (< ~500 KB per atlas chunk)
MAX_CELLS_PER_ATLAS = 512
MIN_TARGET_FRAMES = 48
MAX_TOTAL_ATLAS_BYTES = 20 * 1024 * 1024

CATEGORY_ORDER = ("creature", "relic", "spell")
CATEGORY_PREFIXES = {
    "creature": ("anim_", "anim_relic_"),  # starts with anim_, excluding anim_relic_
    "relic": ("anim_relic_", None),
    "spell": ("spe_", None),
}
EXPECTED_SPRITES = {"creature": 391, "relic": 31, "spell": 658}
EXPECTED_FRAMES = {"creature": 4606, "relic": 429, "spell": 6292}
EXPECTED_TOTAL_SPRITES = sum(EXPECTED_SPRITES.values())
EXPECTED_TOTAL_FRAMES = sum(EXPECTED_FRAMES.values())

# Verified name/prefix aliases (normalized key -> canonical data name). Aliases whose
# canonical target is absent from data are ignored so missing mappings stay graceful.
CREATURE_ALIASES: dict[str, str] = {
    "graybeard": "Greybeard",
    "chosenofthefea": "Chosen of the Fae",
    "avariciousdragon": "Avaricious Draco",
    "bombaloon": "Bomballoon",
    "idris": "Iridris",
}
RELIC_ALIASES: dict[str, str] = {
    "1kneedles": "Thousand Needles",
}
SPELL_ALIASES: dict[str, str] = {
    "azuralsaridalcohol": "Arid Alcohol",
    "erebyssrighteousrum": "Riotous Rum",
    "fridensfermentedhops": "Fermented Hops",
    "gonfuriansgoldenstout": "Golden Stout",
    "listerslager": "Luscious Lager",
    "meraxismalt": "Merry Malt",
    "promoetheanblaze": "Promethean Blaze",
    "regalissecretstuff": "Secret Stuff",
    "surathliscider": "Sensual Cider",
    "tartarithsbanginbourbon": "Bangin' Bourbon",
    "torunssucculentscotch": "Succulent Scotch",
    "vertraagsvodka": "Vivacious Vodka",
    "vulcanarsspicysuds": "Spicy Suds",
    "yserosgodlygin": "Godly Gin",
    "zontespotentporter": "Potent Porter",
    "cauterize": "Cauterize Wound",
    "chaosorbs": "Chaos Orb",
    "crystalspear": "Crystal Spears",
    "curseofjimli": "Curse of Jimly",
    "despratesacrifice": "Desperate Sacrifice",
    "enfeeblement": "Enfeeble",
    "growth": "Wild Growth",
    "livingboot": "Living Boots",
    "mouthbreather": "Mouthbreathe",
    "starfires": "Starfire",
    "submersion": "Deep Submersion",
    "summonwrithelings": "Summon Writheling",
    "suppliantsacrifice": "Supplicant Sacrifice",
    "terriblehowl": "Horrible Howl",
    "unholyconfession": "Unholy Confessions",
    "vampiricism": "Vampirism",
    "crosspolination": "Cross-Pollination",
    "belch": "Productive Belch",
    "cherubsarrow": "Cherub's Missile",
    "frogmania": "Toxic Frogmania",
    "pumpkingodswrath": "Pumpkin King's Wrath",
    "psychicrupture": "Psychic Rapture",
    "calmingbreeze": "Soothing Breeze",
    "magicbeans": "Magic Jelly Beans",
    "summonthehorde": "Summon Horde",
}

NOTES = {
    "creatureAnimations": (
        "2.0 creature anim_* sprites are summon-effect silhouettes (monochrome summon FX), "
        "not idle animations. Generic anim_<family> sheets apply to every creature in that family."
    ),
    "fps": (
        "data.win does not encode a display rate for these SPRT sheets; fps=12 is the default "
        "playback hint and consumers may override it per preference."
    ),
    "loop": "All animation sprites are one-shot summon/cast effects: loop=false everywhere.",
    "mapping": (
        "mapping is optional; null means no creature/family/relic/spell name matches this sprite. "
        "Consumers and validation must treat null as a graceful miss."
    ),
    "atlases": (
        "Lossless WebP sprite sheets (VP8L), 64x64 cells in a 16-column grid. Chunk filenames "
        "contain a content hash and are safe for long-lived runtime caching. Files are fetched "
        "on demand and must never be precached."
    ),
}


def norm_name(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_lookups(public_dir: Path | str = PUBLIC_DIR) -> dict:
    public_dir = Path(public_dir)

    def by_norm(items: list[dict]) -> dict[str, dict]:
        table: dict[str, dict] = {}
        for item in items:
            name = item.get("name")
            if isinstance(name, str):
                table.setdefault(norm_name(name), item)
        return table

    creatures = read_json(public_dir / "data" / "creatures.json")
    relics = read_json(public_dir / "data" / "relics.json")
    spells = read_json(public_dir / "data" / "spells.json")
    families: dict[str, str] = {}
    for creature in creatures:
        family = creature.get("family")
        if isinstance(family, str) and family:
            families.setdefault(norm_name(family), family)
    return {
        "creatures": by_norm(creatures),
        "relics": by_norm(relics),
        "spells": by_norm(spells),
        "families": families,
    }


def _lookup(table: dict[str, dict], aliases: dict[str, str], key: str) -> dict | None:
    nk = norm_name(key)
    item = table.get(nk)
    if item is not None:
        return item
    alias = aliases.get(nk)
    if alias:
        return table.get(norm_name(alias))
    return None


def mapping_for_sprite(name: str, category: str, lookups: dict) -> dict | None:
    if category == "creature":
        key = name[len("anim_") :]
        creature = _lookup(lookups["creatures"], CREATURE_ALIASES, key)
        if creature is not None:
            return {"kind": "creature", "id": creature["id"], "name": creature["name"]}
        family = lookups["families"].get(norm_name(key))
        if family is not None:
            return {"kind": "family", "name": family}
        return None
    if category == "relic":
        key = name[len("anim_relic_") :]
        relic = _lookup(lookups["relics"], RELIC_ALIASES, key)
        if relic is not None:
            return {"kind": "relic", "id": relic["id"], "name": relic["name"]}
        return None
    if category == "spell":
        key = name[len("spe_") :]
        spell = _lookup(lookups["spells"], SPELL_ALIASES, key)
        if spell is not None:
            return {"kind": "spell", "id": spell["id"], "name": spell["name"]}
        return None
    raise ValueError(f"Unknown animation category: {category!r}")


def category_for_sprite(name: str) -> str | None:
    if name.startswith("anim_relic_"):
        return "relic"
    if name.startswith("anim_"):
        return "creature"
    if name.startswith("spe_"):
        return "spell"
    return None


def compute_counts(sprite_entries: dict[str, dict], atlases: dict[str, dict]) -> dict:
    counts: dict = {}
    totals = {"sprites": 0, "frames": 0, "mapped": 0, "unmapped": 0}
    for category in CATEGORY_ORDER:
        cat_entries = [e for e in sprite_entries.values() if e.get("category") == category]
        mapped = [e for e in cat_entries if e.get("mapping") is not None]
        frames = sum(len(e.get("frames", [])) for e in cat_entries)
        unmapped = len(cat_entries) - len(mapped)
        if category == "creature":
            direct = sum(1 for e in mapped if e["mapping"].get("kind") == "creature")
            family = sum(1 for e in mapped if e["mapping"].get("kind") == "family")
            counts[category] = {
                "sprites": len(cat_entries),
                "frames": frames,
                "mappedCreatures": direct,
                "mappedFamilies": family,
                "unmapped": unmapped,
            }
        elif category == "relic":
            counts[category] = {
                "sprites": len(cat_entries),
                "frames": frames,
                "mappedRelics": len(mapped),
                "unmapped": unmapped,
            }
        else:
            counts[category] = {
                "sprites": len(cat_entries),
                "frames": frames,
                "mappedSpells": len(mapped),
                "unmapped": unmapped,
            }
        totals["sprites"] += len(cat_entries)
        totals["frames"] += frames
        totals["mapped"] += len(mapped)
        totals["unmapped"] += unmapped
    totals["atlases"] = len(atlases)
    totals["atlasBytes"] = sum(a.get("bytes", 0) for a in atlases.values())
    counts["totals"] = totals
    return counts


# ---------------------------------------------------------------------------
# WebP encoding + inspection
# ---------------------------------------------------------------------------


def encode_lossless_webp(width: int, height: int, rgba: bytes) -> bytes:
    try:
        from PIL import Image
    except ImportError as exc:  # pragma: no cover - environment guard
        raise RuntimeError("Pillow is required for extraction (pip install pillow)") from exc
    image = Image.frombytes("RGBA", (width, height), rgba)
    buffer = io.BytesIO()
    image.save(buffer, format="WEBP", lossless=True, quality=100, method=4)
    return buffer.getvalue()


def webp_info(data: bytes) -> dict:
    """Parse WebP container headers with stdlib only (dimensions + lossless flag)."""
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ValueError("Invalid WebP header")
    riff_size = struct.unpack_from("<I", data, 4)[0]
    if riff_size + 8 > len(data):
        raise ValueError("Truncated WebP RIFF container")
    offset = 12
    width = height = None
    lossless = False
    chunks: list[str] = []
    while offset + 8 <= len(data):
        fourcc = data[offset : offset + 4]
        size = struct.unpack_from("<I", data, offset + 4)[0]
        payload = offset + 8
        end = payload + size
        if end > len(data):
            raise ValueError(f"Truncated WebP chunk {fourcc!r}")
        chunks.append(fourcc.decode("latin-1"))
        if fourcc == b"VP8X":
            if size < 10:
                raise ValueError("Invalid VP8X chunk")
            width = 1 + int.from_bytes(data[payload + 4 : payload + 7], "little")
            height = 1 + int.from_bytes(data[payload + 7 : payload + 10], "little")
        elif fourcc == b"VP8L":
            if size < 5 or data[payload] != 0x2F:
                raise ValueError("Invalid VP8L chunk")
            bits = int.from_bytes(data[payload + 1 : payload + 5], "little")
            w = (bits & 0x3FFF) + 1
            h = ((bits >> 14) & 0x3FFF) + 1
            if width is None:
                width, height = w, h
            elif (width, height) != (w, h):
                raise ValueError("WebP VP8X/VP8L dimension mismatch")
            lossless = True
        elif fourcc == b"VP8 " and width is None:
            if size < 10:
                raise ValueError("Invalid VP8 chunk")
            width = struct.unpack_from("<H", data, payload + 6)[0] & 0x3FFF
            height = struct.unpack_from("<H", data, payload + 8)[0] & 0x3FFF
        offset = end + (size & 1)
    if width is None or height is None:
        raise ValueError("WebP dimensions missing")
    if not chunks:
        raise ValueError("WebP has no chunks")
    return {"width": width, "height": height, "lossless": lossless, "chunks": chunks}


# ---------------------------------------------------------------------------
# Atlas building
# ---------------------------------------------------------------------------


def _build_sheet_rgba(frames: list[bytes], cols: int = ATLAS_COLS) -> tuple[int, int, bytes]:
    if not frames:
        raise ValueError("Cannot build an empty atlas")
    rows = (len(frames) + cols - 1) // cols
    width = cols * FRAME_SIZE
    height = rows * FRAME_SIZE
    canvas = bytearray(width * height * 4)
    stride = FRAME_SIZE * 4
    for index, frame in enumerate(frames):
        if len(frame) != FRAME_SIZE * FRAME_SIZE * 4:
            raise ValueError(f"Frame {index} has unexpected RGBA size {len(frame)}")
        cx = (index % cols) * FRAME_SIZE
        cy = (index // cols) * FRAME_SIZE
        for row in range(FRAME_SIZE):
            s0 = row * stride
            d0 = ((cy + row) * width + cx) * 4
            canvas[d0 : d0 + stride] = frame[s0 : s0 + stride]
    return width, height, bytes(canvas)


def _cell_rects(count: int, cols: int = ATLAS_COLS) -> list[list[int]]:
    rects = []
    for index in range(count):
        rects.append(
            [
                (index % cols) * FRAME_SIZE,
                (index // cols) * FRAME_SIZE,
                FRAME_SIZE,
                FRAME_SIZE,
            ]
        )
    return rects


def pack_category(
    category: str,
    names: list[str],
    decoded: dict[str, list[bytes]],
    mappings: dict[str, dict | None],
) -> tuple[dict, dict, dict, int]:
    """Greedily pack sprites into <=BUDGET_BYTES lossless WebP atlases (never splitting a sprite)."""
    queue = list(names)
    pos = 0
    chunk_index = 0
    target_frames = 256
    atlases: dict[str, dict] = {}
    sprite_entries: dict[str, dict] = {}
    outputs: dict[str, tuple[str, bytes]] = {}
    max_chunk_bytes = 0

    while pos < len(queue):
        batch: list[str] = []
        cells = 0
        while pos < len(queue) and cells < target_frames:
            name = queue[pos]
            pos += 1
            batch.append(name)
            cells += len(decoded[name])

        frames_flat: list[bytes] = []
        while True:
            frames_flat = [frame for name in batch for frame in decoded[name]]
            width, height, rgba = _build_sheet_rgba(frames_flat)
            data = encode_lossless_webp(width, height, rgba)
            if len(data) <= BUDGET_BYTES or len(batch) == 1:
                break
            ratio = (BUDGET_BYTES * 0.94) / len(data)
            keep_cells = max(1, int(cells * ratio))
            while len(batch) > 1 and cells > keep_cells:
                name = batch.pop()
                cells -= len(decoded[name])
                pos -= 1
            if cells > keep_cells and len(batch) > 1:
                name = batch.pop()
                cells -= len(decoded[name])
                pos -= 1

        # Top up sparse chunks once (e.g. transparent silhouette sheets) to reduce chunk count.
        if len(data) < BUDGET_BYTES * 0.60 and pos < len(queue) and cells < MAX_CELLS_PER_ATLAS:
            original_batch = list(batch)
            original_pos = pos
            original = (frames_flat, width, height, data)
            want_cells = min(MAX_CELLS_PER_ATLAS, int(cells * (BUDGET_BYTES * 0.86 / len(data))))
            while pos < len(queue) and cells < want_cells:
                name = queue[pos]
                pos += 1
                batch.append(name)
                cells += len(decoded[name])
            frames2 = [frame for name in batch for frame in decoded[name]]
            width2, height2, rgba2 = _build_sheet_rgba(frames2)
            data2 = encode_lossless_webp(width2, height2, rgba2)
            if len(data2) <= BUDGET_BYTES:
                frames_flat, width, height, data = frames2, width2, height2, data2
            else:
                batch, pos = original_batch, original_pos
                frames_flat, width, height, data = original
                cells = len(frames_flat)

        digest = sha256_bytes(data)
        atlas_key = f"{category}-{chunk_index:02d}"
        chunk_index += 1
        filename = f"{atlas_key}-{digest[:8]}.webp"
        outputs[atlas_key] = (filename, data)

        cell_cursor = 0
        for name in batch:
            frame_count = len(decoded[name])
            sprite_entries[name] = {
                "category": category,
                "atlas": atlas_key,
                "frames": _cell_rects(frame_count),
                "fps": DEFAULT_FPS,
                "loop": False,
                "mapping": mappings[name],
            }
            # Shift rects by the sprite's cell offset within this atlas.
            base_x = cell_cursor
            rects = sprite_entries[name]["frames"]
            for index, rect in enumerate(rects):
                cell = base_x + index
                rect[0] = (cell % ATLAS_COLS) * FRAME_SIZE
                rect[1] = (cell // ATLAS_COLS) * FRAME_SIZE
            cell_cursor += frame_count
        if cell_cursor != len(frames_flat):
            raise ValueError(f"Atlas cell mismatch for {atlas_key}: {cell_cursor} != {len(frames_flat)}")

        atlases[atlas_key] = {
            "url": f"anim/{filename}",
            "width": width,
            "height": height,
            "frames": len(frames_flat),
            "bytes": len(data),
            "sha256": digest,
            "lossless": True,
        }
        max_chunk_bytes = max(max_chunk_bytes, len(data))
        bytes_per_frame = len(data) / max(1, len(frames_flat))
        target_frames = max(MIN_TARGET_FRAMES, min(MAX_CELLS_PER_ATLAS, int(BUDGET_BYTES * 0.90 / bytes_per_frame)))

    return atlases, sprite_entries, outputs, max_chunk_bytes


def decode_category(
    index: sprites.SpriteIndex,
    names: list[str],
    page_cache: dict[int, tuple[int, int, bytes]],
    lookups: dict,
    category: str,
) -> tuple[dict[str, list[bytes]], dict[str, dict | None]]:
    decoded: dict[str, list[bytes]] = {}
    mappings: dict[str, dict | None] = {}
    for name in names:
        info = index.sprites[name]
        if (info.width, info.height) != (FRAME_SIZE, FRAME_SIZE):
            raise ValueError(f"Animation sprite {name} is {info.width}x{info.height}, expected {FRAME_SIZE}x{FRAME_SIZE}")
        frames: list[bytes] = []
        for frame in range(info.frames):
            rect = tpag_rect_at(index, info.frame_ptrs[frame])
            errors = validate_tpag_rect(rect, expected_size=FRAME_SIZE)
            if errors:
                raise ValueError(f"Sprite {name} frame {frame}: {'; '.join(errors)}")
            if (rect[8], rect[9]) != (info.width, info.height):
                raise ValueError(f"Sprite {name} frame {frame}: TPAG canvas != sprite dimensions")
            rgba, width, height = sprites.compose_frame_rgba(index, page_cache, rect)
            if (width, height) != (FRAME_SIZE, FRAME_SIZE):
                raise ValueError(f"Sprite {name} frame {frame}: canvas {width}x{height}")
            frames.append(rgba)
        decoded[name] = frames
        mappings[name] = mapping_for_sprite(name, category, lookups)
    return decoded, mappings


def extract_assets(game_dir: str | os.PathLike[str] | None = None, quiet: bool = False) -> dict:
    game_path = find_game_dir(game_dir)
    data_win = game_path / DATA_WIN_NAME
    if not data_win.is_file():
        raise FileNotFoundError(f"Could not find {data_win}. Set {GAME_DIR_ENV} to the Siralim Ultimate install directory.")
    size = data_win.stat().st_size
    if size != DATA_WIN_SIZE:
        raise ValueError(f"Unexpected data.win size {size}, expected {DATA_WIN_SIZE} (build {STEAM_BUILD})")
    digest = sprites.sha256_file(data_win)
    if digest != DATA_WIN_SHA256:
        raise ValueError(f"Unexpected data.win SHA-256 {digest}, expected {DATA_WIN_SHA256} (build {STEAM_BUILD})")

    lookups = load_lookups(PUBLIC_DIR)
    all_atlases: dict[str, dict] = {}
    all_sprites: dict[str, dict] = {}
    all_outputs: dict[str, tuple[str, bytes]] = {}
    max_chunk_bytes = 0

    with open(data_win, "rb") as handle:
        with mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as mm:
            index = read_sprite_index(mm)
            categories: dict[str, list[str]] = {category: [] for category in CATEGORY_ORDER}
            for name in index.sprites:
                category = category_for_sprite(name)
                if category is not None:
                    categories[category].append(name)
            for category in CATEGORY_ORDER:
                categories[category].sort()
                if len(categories[category]) != EXPECTED_SPRITES[category]:
                    raise ValueError(
                        f"Expected {EXPECTED_SPRITES[category]} {category} sprites, found {len(categories[category])}"
                    )
            page_cache: dict[int, tuple[int, int, bytes]] = {}
            for category in CATEGORY_ORDER:
                names = categories[category]
                decoded, mappings = decode_category(index, names, page_cache, lookups, category)
                frames = sum(len(v) for v in decoded.values())
                if frames != EXPECTED_FRAMES[category]:
                    raise ValueError(f"Expected {EXPECTED_FRAMES[category]} {category} frames, found {frames}")
                atlases, entries, outputs, category_max = pack_category(category, names, decoded, mappings)
                all_atlases.update(atlases)
                all_sprites.update(entries)
                all_outputs.update(outputs)
                max_chunk_bytes = max(max_chunk_bytes, category_max)
                del decoded, mappings
                if not quiet:
                    cat_bytes = sum(a["bytes"] for a in atlases.values())
                    print(
                        f"  {category:<8s} {len(names):>3d} sprites / {frames:>4d} frames -> "
                        f"{len(atlases):>2d} atlases, {cat_bytes:,} bytes"
                    )
            del page_cache, index

    ANIM_DIR.mkdir(parents=True, exist_ok=True)
    expected_names: set[str] = set()
    for _, (filename, data) in all_outputs.items():
        expected_names.add(filename)
        (ANIM_DIR / filename).write_bytes(data)
    for stale in ANIM_DIR.glob("*.webp"):
        if stale.name not in expected_names:
            stale.unlink()

    sprite_ordered = {name: all_sprites[name] for name in sorted(all_sprites)}
    atlas_ordered = {key: all_atlases[key] for key in sorted(all_atlases)}
    manifest = {
        "schemaVersion": 1,
        "generator": "pipeline/extract_animations.py",
        "source": {
            "game": "Siralim Ultimate",
            "steamBuild": STEAM_BUILD,
            "file": DATA_WIN_NAME,
            "size": DATA_WIN_SIZE,
            "sha256": DATA_WIN_SHA256,
        },
        "frameSize": {"width": FRAME_SIZE, "height": FRAME_SIZE},
        "defaults": {"fps": DEFAULT_FPS, "loop": False},
        "notes": NOTES,
        "counts": compute_counts(sprite_ordered, atlas_ordered),
        "atlases": atlas_ordered,
        "sprites": sprite_ordered,
    }
    MANIFEST_PATH.write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    if not quiet:
        totals = manifest["counts"]["totals"]
        print(
            f"Extracted {totals['sprites']} animation sprites / {totals['frames']} frames into "
            f"{len(atlas_ordered)} lossless WebP atlases ({totals['atlasBytes']:,} bytes; "
            f"max chunk {max_chunk_bytes:,} bytes; manifest {MANIFEST_PATH.stat().st_size:,} bytes)"
        )
        print(f"Manifest: {MANIFEST_PATH}")
    return manifest


# ---------------------------------------------------------------------------
# Verification (--check)
# ---------------------------------------------------------------------------


def validate_sprite_mapping(mapping, category: str, lookups: dict) -> list[str]:
    """Validate an optional mapping. None/missing mappings are valid (graceful miss)."""
    if mapping is None:
        return []
    if not isinstance(mapping, dict):
        return [f"mapping must be an object or null, got {type(mapping).__name__}"]
    kind = mapping.get("kind")
    errors: list[str] = []
    if category == "creature":
        if kind == "creature":
            cid = mapping.get("id")
            creature = lookups["creature_by_id"].get(cid)
            if creature is None:
                errors.append(f"mapping references unknown creature id {cid!r}")
            elif mapping.get("name") != creature.get("name"):
                errors.append(f"mapping name {mapping.get('name')!r} != creature name {creature.get('name')!r}")
        elif kind == "family":
            family = mapping.get("name")
            if not isinstance(family, str) or norm_name(family) not in lookups["families"]:
                errors.append(f"mapping references unknown family {family!r}")
        else:
            errors.append(f"creature mapping kind must be creature/family/null, got {kind!r}")
    elif category == "relic":
        if kind != "relic":
            errors.append(f"relic mapping kind must be relic/null, got {kind!r}")
        else:
            rid = mapping.get("id")
            relic = lookups["relic_by_id"].get(rid)
            if relic is None:
                errors.append(f"mapping references unknown relic id {rid!r}")
            elif mapping.get("name") != relic.get("name"):
                errors.append(f"mapping name {mapping.get('name')!r} != relic name {relic.get('name')!r}")
    elif category == "spell":
        if kind != "spell":
            errors.append(f"spell mapping kind must be spell/null, got {kind!r}")
        else:
            sid = mapping.get("id")
            spell = lookups["spell_by_id"].get(sid)
            if spell is None:
                errors.append(f"mapping references unknown spell id {sid!r}")
            elif mapping.get("name") != spell.get("name"):
                errors.append(f"mapping name {mapping.get('name')!r} != spell name {spell.get('name')!r}")
    else:
        errors.append(f"unknown mapping category {category!r}")
    return errors


def _check_manifest_path(manifest: dict) -> list[str]:
    errors: list[str] = []
    if manifest.get("schemaVersion") != 1:
        errors.append(f"Unexpected schemaVersion: {manifest.get('schemaVersion')!r}")
    if manifest.get("generator") != "pipeline/extract_animations.py":
        errors.append(f"Unexpected generator: {manifest.get('generator')!r}")
    source = manifest.get("source") or {}
    for key, expected in (
        ("game", "Siralim Ultimate"),
        ("steamBuild", STEAM_BUILD),
        ("file", DATA_WIN_NAME),
        ("size", DATA_WIN_SIZE),
        ("sha256", DATA_WIN_SHA256),
    ):
        if source.get(key) != expected:
            errors.append(f"Unexpected source.{key}: {source.get(key)!r}")
    if manifest.get("frameSize") != {"width": FRAME_SIZE, "height": FRAME_SIZE}:
        errors.append(f"Unexpected frameSize: {manifest.get('frameSize')!r}")
    defaults = manifest.get("defaults") or {}
    if defaults.get("fps") != DEFAULT_FPS or defaults.get("loop") is not False:
        errors.append(f"Unexpected defaults: {defaults!r}")
    return errors


def check_assets(public_dir: Path | str = PUBLIC_DIR) -> list[str]:
    public_dir = Path(public_dir)
    anim_dir = public_dir / "anim"
    manifest_path = anim_dir / "manifest.json"
    errors: list[str] = []
    if not manifest_path.is_file():
        return [f"Missing manifest: {manifest_path}"]
    try:
        manifest = read_json(manifest_path)
    except Exception as exc:  # noqa: BLE001
        return [f"Unreadable animation manifest: {exc}"]
    if not isinstance(manifest, dict):
        return ["Animation manifest is not an object"]
    errors.extend(_check_manifest_path(manifest))

    atlases = manifest.get("atlases")
    sprite_entries = manifest.get("sprites")
    if not isinstance(atlases, dict) or not atlases:
        errors.append("manifest.atlases must be a non-empty object")
        atlases = {}
    if not isinstance(sprite_entries, dict) or not sprite_entries:
        errors.append("manifest.sprites must be a non-empty object")
        sprite_entries = {}

    # Data lookups for mapping validation; a missing data shard must not crash the check.
    lookup_sets: dict = {"creature_by_id": {}, "relic_by_id": {}, "spell_by_id": {}, "families": set()}
    for key, filename in (
        ("creature_by_id", "creatures.json"),
        ("relic_by_id", "relics.json"),
        ("spell_by_id", "spells.json"),
    ):
        path = public_dir / "data" / filename
        if path.is_file():
            try:
                rows = read_json(path)
                lookup_sets[key] = {row.get("id"): row for row in rows if isinstance(row, dict)}
                if key == "creature_by_id":
                    lookup_sets["families"] = {
                        norm_name(row.get("family", ""))
                        for row in rows
                        if isinstance(row, dict) and row.get("family")
                    }
            except Exception as exc:  # noqa: BLE001
                errors.append(f"Unreadable {filename}: {exc}")
        else:
            errors.append(f"Missing data file for mapping validation: {filename}")

    # Validate atlases on disk.
    atlas_rects: dict[str, set[tuple[int, int]]] = {key: set() for key in atlases}
    expected_webp_names: set[str] = set()
    recomputed_atlas_bytes = 0
    for key, atlas in atlases.items():
        if not isinstance(atlas, dict):
            errors.append(f"Atlas {key} is not an object")
            continue
        url = atlas.get("url")
        if not isinstance(url, str) or not url.startswith("anim/") or not url.endswith(".webp") or ".." in url:
            errors.append(f"Atlas {key} has invalid url {url!r}")
            continue
        expected_webp_names.add(Path(url).name)
        file_path = public_dir / url
        if not file_path.is_file():
            errors.append(f"Missing atlas file: {url}")
            continue
        data = file_path.read_bytes()
        recomputed_atlas_bytes += len(data)
        if len(data) != atlas.get("bytes"):
            errors.append(f"Atlas {key} bytes mismatch: {len(data)} != {atlas.get('bytes')}")
        if sha256_bytes(data) != atlas.get("sha256"):
            errors.append(f"Atlas {key} SHA-256 mismatch")
        try:
            info = webp_info(data)
        except ValueError as exc:
            errors.append(f"Atlas {key} invalid WebP: {exc}")
            continue
        width, height = atlas.get("width"), atlas.get("height")
        if (info["width"], info["height"]) != (width, height):
            errors.append(f"Atlas {key} dimensions mismatch: {info['width']}x{info['height']} != {width}x{height}")
        if not info["lossless"] or atlas.get("lossless") is not True:
            errors.append(f"Atlas {key} is not lossless WebP")
        if not isinstance(width, int) or not isinstance(height, int) or width <= 0 or height <= 0:
            errors.append(f"Atlas {key} has invalid dimensions")
        elif width % FRAME_SIZE or height % FRAME_SIZE:
            errors.append(f"Atlas {key} dimensions {width}x{height} are not aligned to {FRAME_SIZE}px cells")
        if Path(url).name != f"{key}-{str(atlas.get('sha256', ''))[:8]}.webp":
            errors.append(f"Atlas {key} filename does not embed its content hash")
    if not errors and recomputed_atlas_bytes > MAX_TOTAL_ATLAS_BYTES:
        errors.append(f"Atlas payload {recomputed_atlas_bytes:,} bytes exceeds {MAX_TOTAL_ATLAS_BYTES:,} byte budget")

    # Validate sprites + frame rectangles.
    atlas_frame_counts: dict[str, int] = {key: 0 for key in atlases}
    per_category: dict[str, dict] = {
        cat: {"sprites": 0, "frames": 0, "mapped": 0, "direct": 0, "family": 0}
        for cat in CATEGORY_ORDER
    }
    total_frames = 0
    total_sprites = 0
    for name, entry in sprite_entries.items():
        if not isinstance(entry, dict):
            errors.append(f"Sprite {name} entry is not an object")
            continue
        category = entry.get("category")
        if category not in CATEGORY_ORDER:
            errors.append(f"Sprite {name} has invalid category {category!r}")
            continue
        expected_category = category_for_sprite(name)
        if expected_category != category:
            errors.append(f"Sprite {name} category {category!r} != prefix category {expected_category!r}")
        atlas_key = entry.get("atlas")
        atlas = atlases.get(atlas_key) if isinstance(atlas_key, str) else None
        if not isinstance(atlas, dict):
            errors.append(f"Sprite {name} references unknown atlas {atlas_key!r}")
            atlas = None
        frames = entry.get("frames")
        if not isinstance(frames, list) or not frames:
            errors.append(f"Sprite {name} has no frames list")
            frames = []
        if not isinstance(entry.get("fps"), (int, float)) or isinstance(entry.get("fps"), bool) or entry.get("fps") <= 0:
            errors.append(f"Sprite {name} has invalid fps {entry.get('fps')!r}")
        if entry.get("loop") is not False:
            errors.append(f"Sprite {name} loop must be false, got {entry.get('loop')!r}")
        for error in validate_sprite_mapping(entry.get("mapping"), category, lookup_sets):
            errors.append(f"Sprite {name}: {error}")
        if atlas is not None:
            aw, ah = atlas.get("width"), atlas.get("height")
            atlas_key = entry["atlas"]
            for rect in frames:
                if (
                    not isinstance(rect, list)
                    or len(rect) != 4
                    or not all(isinstance(v, int) for v in rect)
                ):
                    errors.append(f"Sprite {name} has invalid frame rect {rect!r}")
                    continue
                x, y, w, h = rect
                if (w, h) != (FRAME_SIZE, FRAME_SIZE):
                    errors.append(f"Sprite {name} frame rect size {w}x{h} != {FRAME_SIZE}x{FRAME_SIZE}")
                if not isinstance(aw, int) or not isinstance(ah, int) or x < 0 or y < 0 or x + w > aw or y + h > ah:
                    errors.append(f"Sprite {name} frame rect {rect!r} outside atlas {atlas_key} ({aw}x{ah})")
                if x % FRAME_SIZE or y % FRAME_SIZE:
                    errors.append(f"Sprite {name} frame rect {rect!r} is not {FRAME_SIZE}px aligned")
                cell = (x // FRAME_SIZE, y // FRAME_SIZE) if isinstance(x, int) and isinstance(y, int) else None
                if cell is not None:
                    if cell in atlas_rects.setdefault(atlas_key, set()):
                        errors.append(f"Sprite {name} frame rect {rect!r} overlaps another sprite cell in {atlas_key}")
                    atlas_rects[atlas_key].add(cell)
            atlas_frame_counts[atlas_key] = atlas_frame_counts.get(atlas_key, 0) + len(frames)
        count = len(frames)
        per_category[category]["sprites"] += 1
        per_category[category]["frames"] += count
        total_sprites += 1
        total_frames += count
        mapping = entry.get("mapping")
        if mapping is not None:
            per_category[category]["mapped"] += 1
            if mapping.get("kind") == "creature":
                per_category[category]["direct"] += 1
            elif mapping.get("kind") == "family":
                per_category[category]["family"] += 1

    for key, atlas in atlases.items():
        if isinstance(atlas, dict):
            used = atlas_frame_counts.get(key, 0)
            if used == 0:
                errors.append(f"Atlas {key} is not referenced by any sprite")
            if isinstance(atlas.get("frames"), int) and atlas["frames"] != used:
                errors.append(f"Atlas {key} frame count mismatch: {atlas['frames']} != {used}")

    if anim_dir.is_dir():
        disk_webps = {p.name for p in anim_dir.glob("*.webp")}
        for stale in sorted(disk_webps - expected_webp_names):
            errors.append(f"Stale/unlisted WebP on disk: anim/{stale}")

    # Expected coverage counts.
    for category in CATEGORY_ORDER:
        actual = per_category[category]["sprites"]
        if actual != EXPECTED_SPRITES[category]:
            errors.append(f"Expected {EXPECTED_SPRITES[category]} {category} sprites, found {actual}")
        frames = per_category[category]["frames"]
        if frames != EXPECTED_FRAMES[category]:
            errors.append(f"Expected {EXPECTED_FRAMES[category]} {category} frames, found {frames}")
    if total_sprites != EXPECTED_TOTAL_SPRITES:
        errors.append(f"Expected {EXPECTED_TOTAL_SPRITES} total sprites, found {total_sprites}")
    if total_frames != EXPECTED_TOTAL_FRAMES:
        errors.append(f"Expected {EXPECTED_TOTAL_FRAMES} total frames, found {total_frames}")

    if atlases and sprite_entries:
        recomputed = compute_counts(sprite_entries, atlases)
        if manifest.get("counts") != recomputed:
            errors.append(f"Manifest counts mismatch: {manifest.get('counts')} != {recomputed}")

    if not errors:
        totals = manifest["counts"]["totals"]
        cr = manifest["counts"]["creature"]
        rl = manifest["counts"]["relic"]
        sp = manifest["counts"]["spell"]
        print(
            f"OK: {totals['sprites']} animation sprites / {totals['frames']} frames in {totals['atlases']} "
            f"lossless WebP atlases ({totals['atlasBytes']:,} bytes); mappings: creature "
            f"{cr['mappedCreatures']} direct + {cr['mappedFamilies']} family ({cr['unmapped']} unmapped), "
            f"relic {rl['mappedRelics']}/{rl['sprites']}, spell {sp['mappedSpells']}/{sp['sprites']}"
        )
    else:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Extract Siralim Ultimate animation sprites into lazy WebP atlases")
    parser.add_argument("--check", action="store_true", help="Verify committed atlases and manifest")
    parser.add_argument("--game-dir", default=None, help=f"Game install directory (default: ${GAME_DIR_ENV} or Steam path)")
    args = parser.parse_args(argv)
    if args.check:
        errors = check_assets()
        return 1 if errors else 0
    try:
        extract_assets(game_dir=args.game_dir)
    except (FileNotFoundError, ValueError, RuntimeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
