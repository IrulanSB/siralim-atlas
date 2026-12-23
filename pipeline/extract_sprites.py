"""Extract the 161 missing creature battle sprites from the installed data.win.

The mapping (creature id -> frame of the `spr_crits_battle` sprite sheet) lives in
`public/sprites/manifest.json`; this script reads it, decodes the trimmed TPAG
frames from data.win (GameMaker GEN8 / FIOQ / 2zoq, same decoder as
`pipeline/extract_icons.py`), composites each frame onto its 64x64 canvas, writes

  public/sprites/spr_crits_battle_<frame>.png
  public/sprites/manifest.json          (source SHA-256, sizes, hashes, TPAG rects)
  public/data/creatures.json            (sprite field for every mapped creature)

and supports `--check` to verify all committed sprites, the manifest, and that
every creature resolves to an existing sprite without needing the game install.

Usage:
    python pipeline/extract_sprites.py            # extract (needs installed game)
    python pipeline/extract_sprites.py --check    # verify committed assets only
"""
from __future__ import annotations

import argparse
import hashlib
import json
import mmap
import os
import re
import struct
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))
import extract_icons as base  # noqa: E402

ROOT = PIPELINE_DIR.parent
PUBLIC_DIR = ROOT / "public"
SPRITE_DIR = PUBLIC_DIR / "sprites"
MANIFEST_PATH = SPRITE_DIR / "manifest.json"
CREATURES_PATH = PUBLIC_DIR / "data" / "creatures.json"

GAME_DIR_ENV = base.GAME_DIR_ENV
DEFAULT_GAME_DIR = base.DEFAULT_GAME_DIR
DATA_WIN_NAME = base.DATA_WIN_NAME
STEAM_BUILD = base.STEAM_BUILD

# Installed Siralim Ultimate build 20548371 data.win (matches extract_icons.py manifest).
DATA_WIN_SIZE = 904120480
DATA_WIN_SHA256 = "619924b2ac274f50394eb63974a6699d5ce326d97f73cf716dc971367dfb4afa"

SPRITE_SHEET = "spr_crits_battle"
SPRITE_SIZE = 64
SPRITE_SHEET_FRAMES = 3641
EXPECTED_EXTRACTED_COUNT = 161
ORIGIN_EXTRACTED = "extracted-data-win"
ORIGIN_EXISTING = "repo-existing"
SPRITE_FILE_RE = re.compile(r"^spr_crits_battle_(\d+)\.png$")
PLACEHOLDER_FILE = "spr_crits_battle_placeholder.png"
MAX_SPRITE_FRAMES = 100000

TPAG_STRUCT = struct.Struct("<11H")  # srcX,srcY,srcW,srcH,tgtX,tgtY,tgtW,tgtH,bboxW,bboxH,page


@dataclass(frozen=True)
class SpriteInfo:
    name: str
    width: int
    height: int
    frames: int
    frame_ptrs: tuple[int, ...]


@dataclass
class SpriteIndex:
    mm: mmap.mmap
    chunks: dict[bytes, tuple[int, int]]
    sprites: dict[str, SpriteInfo]
    pages: list[tuple[int, ...]]
    tpag_bounds: tuple[int, int]


# ---------------------------------------------------------------------------
# data.win index + frame compositing (shared with extract_animations.py)
# ---------------------------------------------------------------------------


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def find_game_dir(override: str | os.PathLike[str] | None = None) -> Path:
    if override:
        return Path(override)
    env = os.environ.get(GAME_DIR_ENV)
    if env:
        return Path(env)
    return DEFAULT_GAME_DIR


def read_sprite_index(mm: mmap.mmap, wanted: Iterable[str] | None = None) -> SpriteIndex:
    """Read the SPRT/TXTR index. Unlike extract_icons this allows >64 frames."""
    chunks = base.parse_chunks(mm)
    wanted_set = set(wanted) if wanted is not None else None
    sprt_off, _ = chunks[b"SPRT"]
    tpag_off, tpag_size = chunks[b"TPAG"]
    txtr_off, _ = chunks[b"TXTR"]

    sprite_count = struct.unpack_from("<I", mm, sprt_off)[0]
    sprites: dict[str, SpriteInfo] = {}
    for i in range(sprite_count):
        sp = struct.unpack_from("<I", mm, sprt_off + 4 + 4 * i)[0]
        name = base._cstr_at(mm, struct.unpack_from("<I", mm, sp)[0])
        if wanted_set is not None and name not in wanted_set:
            continue
        width, height = struct.unpack_from("<ii", mm, sp + 4)
        if width <= 0 or height <= 0 or width > 4096 or height > 4096:
            raise ValueError(f"Sprite {name} has invalid dimensions {width}x{height}")
        frames = struct.unpack_from("<I", mm, sp + 0x54)[0]
        if frames <= 0 or frames > MAX_SPRITE_FRAMES:
            raise ValueError(f"Sprite {name} has implausible frame count {frames}")
        frame_ptrs = tuple(struct.unpack_from("<I", mm, sp + 0x58 + 4 * j)[0] for j in range(frames))
        sprites[name] = SpriteInfo(name, width, height, frames, frame_ptrs)

    if wanted_set is not None:
        missing = sorted(wanted_set - set(sprites))
        if missing:
            raise ValueError(f"Missing target sprites in data.win: {', '.join(missing)}")

    page_count = struct.unpack_from("<I", mm, txtr_off)[0]
    pages: list[tuple[int, ...]] = []
    for i in range(page_count):
        entry = struct.unpack_from("<I", mm, txtr_off + 4 + 4 * i)[0]
        pages.append(struct.unpack_from("<7I", mm, entry))
    return SpriteIndex(mm=mm, chunks=chunks, sprites=sprites, pages=pages, tpag_bounds=(tpag_off, tpag_off + tpag_size))


def tpag_rect_at(index: SpriteIndex, frame_ptr: int) -> tuple[int, ...]:
    return base.read_tpag(index.mm, index.tpag_bounds, frame_ptr)


def validate_tpag_rect(rect: tuple[int, ...] | list[int], *, expected_size: int | None = SPRITE_SIZE) -> list[str]:
    errors: list[str] = []
    if not isinstance(rect, (list, tuple)) or len(rect) != 11 or not all(isinstance(v, int) for v in rect):
        return [f"TPAG rect must be 11 ints: {rect!r}"]
    sx, sy, sw, sh, tx, ty, tw, th, bw, bh, page = rect
    if sw <= 0 or sh <= 0 or tw <= 0 or th <= 0 or bw <= 0 or bh <= 0:
        errors.append(f"TPAG rect has non-positive dimension: {rect!r}")
    if sw != tw or sh != th:
        errors.append(f"TPAG rect source/target size mismatch: {rect!r}")
    if tx < 0 or ty < 0 or tx + tw > bw or ty + th > bh:
        errors.append(f"TPAG target rect outside canvas: {rect!r}")
    if sx < 0 or sy < 0 or page < 0:
        errors.append(f"TPAG rect has negative coordinate/page: {rect!r}")
    if expected_size is not None and (bw, bh) != (expected_size, expected_size):
        errors.append(f"TPAG canvas {bw}x{bh} != expected {expected_size}x{expected_size}")
    return errors


def compose_frame_rgba(index: SpriteIndex, page_cache: dict[int, tuple[int, int, bytes]], rect: tuple[int, ...]) -> tuple[bytes, int, int]:
    """Composite a trimmed TPAG rect onto its transparent bbox canvas (RGBA bytes)."""
    errors = validate_tpag_rect(rect, expected_size=None)
    if errors:
        raise ValueError("; ".join(errors))
    src_x, src_y, src_w, src_h, tgt_x, tgt_y, tgt_w, tgt_h, bbox_w, bbox_h, page_id = rect
    if page_id not in page_cache:
        page_cache[page_id] = base.decode_page(index, page_id)
    page_w, page_h, page_rgba = page_cache[page_id]
    src = base.crop_rgba(page_w, page_h, page_rgba, src_x, src_y, src_w, src_h)
    if tgt_x == 0 and tgt_y == 0 and tgt_w == bbox_w and tgt_h == bbox_h:
        return src, bbox_w, bbox_h
    canvas = bytearray(bbox_w * bbox_h * 4)
    for row in range(tgt_h):
        s0 = row * tgt_w * 4
        d0 = ((tgt_y + row) * bbox_w + tgt_x) * 4
        canvas[d0 : d0 + tgt_w * 4] = src[s0 : s0 + tgt_w * 4]
    return bytes(canvas), bbox_w, bbox_h


def extract_frame_png(
    index: SpriteIndex,
    info: SpriteInfo,
    page_cache: dict[int, tuple[int, int, bytes]],
    frame: int,
) -> tuple[bytes, dict]:
    if frame < 0 or frame >= info.frames:
        raise ValueError(f"Sprite {info.name} has no frame {frame} (frames={info.frames})")
    rect = tpag_rect_at(index, info.frame_ptrs[frame])
    errors = validate_tpag_rect(rect, expected_size=None)
    if errors:
        raise ValueError(f"Sprite {info.name} frame {frame}: {'; '.join(errors)}")
    if (rect[8], rect[9]) != (info.width, info.height):
        raise ValueError(
            f"Sprite {info.name} frame {frame}: TPAG canvas {rect[8]}x{rect[9]} != sprite {info.width}x{info.height}"
        )
    rgba, width, height = compose_frame_rgba(index, page_cache, rect)
    png = base.encode_png(width, height, rgba)
    meta = {
        "width": width,
        "height": height,
        "page": rect[10],
        "source": list(rect[:4]),
        "tpagRect": list(rect),
    }
    return png, meta


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------
# Manifest / creatures helpers
# ---------------------------------------------------------------------------


def dump_sprites_manifest(manifest: dict) -> str:
    """Format the manifest with one compact sprite entry per line (small, diffable)."""
    order = ["schemaVersion", "generator", "source", "spriteSheet", "counts", "totalBytes", "creatureCoverage", "notes"]
    lines = ["{"]
    for key in order:
        if key in manifest:
            lines.append(f'  "{key}": {json.dumps(manifest[key], ensure_ascii=False)},')
    entries = manifest.get("sprites", [])
    lines.append('  "sprites": [')
    for i, entry in enumerate(entries):
        comma = "," if i < len(entries) - 1 else ""
        lines.append("    " + json.dumps(entry, ensure_ascii=False, separators=(",", ":")) + comma)
    lines.append("  ]")
    lines.append("}")
    return "\n".join(lines) + "\n"


def load_manifest(path: Path = MANIFEST_PATH) -> dict:
    if not path.is_file():
        raise FileNotFoundError(f"Missing sprite manifest: {path}")
    manifest = read_json(path)
    if not isinstance(manifest, dict) or not isinstance(manifest.get("sprites"), list):
        raise ValueError(f"Invalid sprite manifest: {path}")
    return manifest


def mapping_entries(manifest: dict) -> list[dict]:
    entries = [e for e in manifest["sprites"] if e.get("origin") == ORIGIN_EXTRACTED]
    if not entries:
        raise ValueError("Sprite manifest has no extracted mapping entries")
    seen_ids: set[str] = set()
    seen_frames: set[int] = set()
    for entry in entries:
        cid = entry.get("creatureId")
        frame = entry.get("frame")
        if not isinstance(cid, str) or not cid:
            raise ValueError(f"Extracted sprite entry missing creatureId: {entry!r}")
        if not isinstance(frame, int) or not (0 <= frame < SPRITE_SHEET_FRAMES):
            raise ValueError(f"Extracted sprite entry has invalid frame: {entry!r}")
        if cid in seen_ids:
            raise ValueError(f"Duplicate creatureId in sprite manifest: {cid}")
        if frame in seen_frames:
            raise ValueError(f"Duplicate frame in sprite manifest: {frame}")
        seen_ids.add(cid)
        seen_frames.add(frame)
    return entries


def load_creatures(path: Path = CREATURES_PATH) -> list[dict]:
    data = read_json(path)
    if not isinstance(data, list):
        raise ValueError(f"Expected creature list in {path}")
    return data


def write_creatures(creatures: list[dict], path: Path = CREATURES_PATH) -> None:
    text = json.dumps(creatures, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")


# ---------------------------------------------------------------------------
# Extraction
# ---------------------------------------------------------------------------


def _sprite_entry_from_disk(path: Path, frame: int) -> dict:
    data = path.read_bytes()
    width, height = base.png_dimensions(data)
    return {
        "frame": frame,
        "file": path.name,
        "path": f"sprites/{path.name}",
        "width": width,
        "height": height,
        "bytes": len(data),
        "sha256": sha256_bytes(data),
        "origin": ORIGIN_EXISTING,
    }


def extract_assets(game_dir: str | os.PathLike[str] | None = None, quiet: bool = False) -> dict:
    manifest = load_manifest()
    mapped = mapping_entries(manifest)
    if len(mapped) != EXPECTED_EXTRACTED_COUNT:
        raise ValueError(f"Manifest has {len(mapped)} extracted mappings, expected {EXPECTED_EXTRACTED_COUNT}")

    game_path = find_game_dir(game_dir)
    data_win = game_path / DATA_WIN_NAME
    if not data_win.is_file():
        raise FileNotFoundError(f"Could not find {data_win}. Set {GAME_DIR_ENV} to the Siralim Ultimate install directory.")
    size = data_win.stat().st_size
    if size != DATA_WIN_SIZE:
        raise ValueError(f"Unexpected data.win size {size}, expected {DATA_WIN_SIZE} (build {STEAM_BUILD})")
    digest = sha256_file(data_win)
    if digest != DATA_WIN_SHA256:
        raise ValueError(f"Unexpected data.win SHA-256 {digest}, expected {DATA_WIN_SHA256} (build {STEAM_BUILD})")

    by_frame = {e["frame"]: e for e in mapped}
    with open(data_win, "rb") as handle:
        with mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as mm:
            index = read_sprite_index(mm, [SPRITE_SHEET])
            info = index.sprites[SPRITE_SHEET]
            if (info.width, info.height) != (SPRITE_SIZE, SPRITE_SIZE):
                raise ValueError(f"{SPRITE_SHEET} is {info.width}x{info.height}, expected {SPRITE_SIZE}x{SPRITE_SIZE}")
            if info.frames != SPRITE_SHEET_FRAMES:
                raise ValueError(f"{SPRITE_SHEET} has {info.frames} frames, expected {SPRITE_SHEET_FRAMES}")
            page_cache: dict[int, tuple[int, int, bytes]] = {}
            for entry in sorted(mapped, key=lambda e: e["frame"]):
                png, meta = extract_frame_png(index, info, page_cache, entry["frame"])
                if (meta["width"], meta["height"]) != (SPRITE_SIZE, SPRITE_SIZE):
                    raise ValueError(f"Extracted frame {entry['frame']} is {meta['width']}x{meta['height']}")
                destination = SPRITE_DIR / entry["file"]
                destination.write_bytes(png)
                entry.update(
                    {
                        "width": meta["width"],
                        "height": meta["height"],
                        "bytes": len(png),
                        "sha256": sha256_bytes(png),
                        "tpagRect": meta["tpagRect"],
                        "page": meta["page"],
                    }
                )
            del index

    # Refresh all numbered sprite entries from disk (keeps repo-existing entries accurate).
    all_frames: dict[int, dict] = {}
    for path in sorted(SPRITE_DIR.glob("spr_crits_battle_*.png")):
        if path.name == PLACEHOLDER_FILE:
            continue
        match = SPRITE_FILE_RE.match(path.name)
        if not match:
            continue
        frame = int(match.group(1))
        if frame in by_frame:
            all_frames[frame] = by_frame[frame]
        else:
            all_frames[frame] = _sprite_entry_from_disk(path, frame)
    for frame, entry in by_frame.items():
        if frame not in all_frames:
            raise ValueError(f"Extracted sprite {entry['file']} missing on disk after extraction")

    entries = [all_frames[f] for f in sorted(all_frames)]
    # Update creatures.json sprite fields for the extracted mapping.
    creatures = load_creatures()
    by_id = {c.get("id"): c for c in creatures}
    missing_ids = [e["creatureId"] for e in mapped if e["creatureId"] not in by_id]
    if missing_ids:
        raise ValueError(f"Manifest mapping creature ids missing from creatures.json: {', '.join(missing_ids[:10])}")
    for entry in mapped:
        by_id[entry["creatureId"]]["sprite"] = entry["path"]
    uncovered = [c.get("id") or c.get("name") for c in creatures if not (isinstance(c.get("sprite"), str) and c["sprite"].strip())]
    if uncovered:
        raise ValueError(f"{len(uncovered)} creatures still have no sprite after mapping: {', '.join(map(str, uncovered[:10]))}")
    write_creatures(creatures)

    extracted_count = sum(1 for e in entries if e.get("origin") == ORIGIN_EXTRACTED)
    existing_count = sum(1 for e in entries if e.get("origin") == ORIGIN_EXISTING)
    manifest = {
        "schemaVersion": 1,
        "generator": "pipeline/extract_sprites.py",
        "source": {
            "game": "Siralim Ultimate",
            "steamBuild": STEAM_BUILD,
            "file": DATA_WIN_NAME,
            "size": DATA_WIN_SIZE,
            "sha256": DATA_WIN_SHA256,
            "spriteSheet": SPRITE_SHEET,
            "canvas": f"{SPRITE_SIZE}x{SPRITE_SIZE}",
        },
        "spriteSheet": {
            "name": SPRITE_SHEET,
            "width": SPRITE_SIZE,
            "height": SPRITE_SIZE,
            "frames": SPRITE_SHEET_FRAMES,
        },
        "counts": {
            "total": len(entries),
            "extracted": extracted_count,
            "repoExisting": existing_count,
        },
        "totalBytes": sum(e["bytes"] for e in entries),
        "creatureCoverage": {
            "total": len(creatures),
            "withSprite": sum(1 for c in creatures if c.get("sprite")),
            "missing": len(uncovered),
        },
        "notes": (
            "161 missing 2.0/1.x creature battle sprites extracted from data.win SPRT spr_crits_battle "
            "(trimmed TPAG rects composited onto the 64x64 canvas with tgtX/tgtY). Mapping provenance: "
            "4 frames audit-verified, 157 mapped via planner-decode monsters.json + overworld visual match; "
            "every extracted PNG is byte-identical to the audited artifacts. Existing repo sprites are kept unchanged."
        ),
        "sprites": entries,
    }
    MANIFEST_PATH.write_text(dump_sprites_manifest(manifest), encoding="utf-8")
    if not quiet:
        print(
            f"Extracted {extracted_count} missing creature sprites ({sum(e['bytes'] for e in mapped):,} bytes) "
            f"from {data_win}"
        )
        print(f"Manifest: {MANIFEST_PATH} ({len(entries)} battle sprites, {manifest['totalBytes']:,} bytes)")
        print(f"Creatures: {len(creatures)}/{len(creatures)} have a sprite (public/data/creatures.json updated)")
    return manifest


# ---------------------------------------------------------------------------
# Verification (--check)
# ---------------------------------------------------------------------------


def check_assets(public_dir: Path | str = PUBLIC_DIR) -> list[str]:
    public_dir = Path(public_dir)
    sprite_dir = public_dir / "sprites"
    manifest_path = sprite_dir / "manifest.json"
    creatures_path = public_dir / "data" / "creatures.json"
    errors: list[str] = []

    if not manifest_path.is_file():
        return [f"Missing manifest: {manifest_path}"]
    try:
        manifest = read_json(manifest_path)
    except Exception as exc:  # noqa: BLE001
        return [f"Unreadable manifest.json: {exc}"]
    if not isinstance(manifest, dict) or not isinstance(manifest.get("sprites"), list):
        return ["manifest.json has no sprites list"]

    if manifest.get("schemaVersion") != 1:
        errors.append(f"Unexpected schemaVersion: {manifest.get('schemaVersion')!r}")
    if manifest.get("generator") != "pipeline/extract_sprites.py":
        errors.append(f"Unexpected generator: {manifest.get('generator')!r}")
    source = manifest.get("source") or {}
    if source.get("game") != "Siralim Ultimate":
        errors.append(f"Unexpected source.game: {source.get('game')!r}")
    if source.get("steamBuild") != STEAM_BUILD:
        errors.append(f"Unexpected source.steamBuild: {source.get('steamBuild')!r}")
    if source.get("file") != DATA_WIN_NAME:
        errors.append(f"Unexpected source.file: {source.get('file')!r}")
    if source.get("size") != DATA_WIN_SIZE:
        errors.append(f"Unexpected source.size: {source.get('size')!r}")
    if source.get("sha256") != DATA_WIN_SHA256:
        errors.append(f"Unexpected source.sha256: {source.get('sha256')!r}")

    sheet = manifest.get("spriteSheet") or {}
    if sheet != {"name": SPRITE_SHEET, "width": SPRITE_SIZE, "height": SPRITE_SIZE, "frames": SPRITE_SHEET_FRAMES}:
        errors.append(f"spriteSheet mismatch: {sheet!r}")

    entries = manifest["sprites"]
    seen_frames: set[int] = set()
    seen_files: set[str] = set()
    extracted_entries: dict[str, dict] = {}
    counts = {"total": 0, "extracted": 0, "repoExisting": 0}
    total_bytes = 0
    manifest_paths: set[str] = set()

    for entry in entries:
        if not isinstance(entry, dict):
            errors.append(f"Sprite entry is not an object: {entry!r}")
            continue
        frame = entry.get("frame")
        if not isinstance(frame, int) or not (0 <= frame < SPRITE_SHEET_FRAMES):
            errors.append(f"Invalid frame: {entry!r}")
            continue
        if frame in seen_frames:
            errors.append(f"Duplicate frame in manifest: {frame}")
        seen_frames.add(frame)
        filename = f"spr_crits_battle_{frame}.png"
        rel_path = f"sprites/{filename}"
        if entry.get("file") != filename or entry.get("path") != rel_path:
            errors.append(f"Frame {frame} file/path mismatch: {entry.get('file')!r} / {entry.get('path')!r}")
        if filename in seen_files:
            errors.append(f"Duplicate sprite file in manifest: {filename}")
        seen_files.add(filename)
        manifest_paths.add(rel_path)
        origin = entry.get("origin")
        if origin not in (ORIGIN_EXTRACTED, ORIGIN_EXISTING):
            errors.append(f"Frame {frame} has unknown origin: {origin!r}")
        else:
            counts["total"] += 1
            counts["extracted" if origin == ORIGIN_EXTRACTED else "repoExisting"] += 1
        if entry.get("width") != SPRITE_SIZE or entry.get("height") != SPRITE_SIZE:
            errors.append(f"Frame {frame} manifest dimensions != {SPRITE_SIZE}x{SPRITE_SIZE}")
        if not isinstance(entry.get("bytes"), int) or entry.get("bytes", 0) <= 0:
            errors.append(f"Frame {frame} has invalid bytes field")
        if not isinstance(entry.get("sha256"), str) or len(entry.get("sha256", "")) != 64:
            errors.append(f"Frame {frame} has invalid sha256 field")
        if origin == ORIGIN_EXTRACTED:
            cid = entry.get("creatureId")
            if not isinstance(cid, str) or not cid:
                errors.append(f"Extracted frame {frame} missing creatureId")
            elif cid in extracted_entries:
                errors.append(f"Duplicate extracted creatureId: {cid}")
            else:
                extracted_entries[cid] = entry
            for key in ("creatureName", "family", "klass", "mapping"):
                if not isinstance(entry.get(key), str) or not entry.get(key):
                    errors.append(f"Extracted frame {frame} missing {key}")
            for key in ("isNew2_0",):
                if key not in entry or not isinstance(entry.get(key), bool):
                    errors.append(f"Extracted frame {frame} missing {key}")
            for error in validate_tpag_rect(entry.get("tpagRect"), expected_size=SPRITE_SIZE):
                errors.append(f"Extracted frame {frame}: {error}")

        file_path = public_dir / rel_path
        if not file_path.is_file():
            errors.append(f"Missing sprite file: {rel_path}")
            continue
        data = file_path.read_bytes()
        total_bytes += len(data)
        if len(data) != entry.get("bytes"):
            errors.append(f"Byte size mismatch for {rel_path}: {len(data)} != {entry.get('bytes')}")
        if sha256_bytes(data) != entry.get("sha256"):
            errors.append(f"SHA-256 mismatch for {rel_path}")
        try:
            dims = base.png_dimensions(data)
        except ValueError as exc:
            errors.append(f"Invalid PNG {rel_path}: {exc}")
            continue
        if dims != (SPRITE_SIZE, SPRITE_SIZE):
            errors.append(f"PNG dimensions mismatch for {rel_path}: {dims}")

    # Counts + totals.
    if manifest.get("counts") != counts:
        errors.append(f"Manifest counts mismatch: {manifest.get('counts')} != {counts}")
    if counts["extracted"] != EXPECTED_EXTRACTED_COUNT:
        errors.append(f"Expected {EXPECTED_EXTRACTED_COUNT} extracted sprites, found {counts['extracted']}")
    if len(extracted_entries) != EXPECTED_EXTRACTED_COUNT:
        errors.append(f"Expected {EXPECTED_EXTRACTED_COUNT} unique extracted creature ids, found {len(extracted_entries)}")
    if manifest.get("totalBytes") != total_bytes:
        errors.append(f"Manifest totalBytes mismatch: {manifest.get('totalBytes')} != {total_bytes}")

    # Stale/unlisted numbered files on disk (placeholder is allowed and unscanned).
    expected_names = seen_files | {PLACEHOLDER_FILE}
    if sprite_dir.is_dir():
        for path in sorted(sprite_dir.glob("spr_crits_battle_*.png")):
            if path.name not in expected_names:
                errors.append(f"Stale/unlisted PNG on disk: sprites/{path.name}")

    # Creature coverage: every creature must have an existing, manifest-listed sprite.
    if not creatures_path.is_file():
        errors.append(f"Missing creatures.json: {creatures_path}")
    else:
        try:
            creatures = read_json(creatures_path)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"Unreadable creatures.json: {exc}")
            creatures = []
        if not isinstance(creatures, list):
            errors.append("creatures.json is not a list")
            creatures = []
        by_id = {c.get("id"): c for c in creatures if isinstance(c, dict)}
        with_sprite = 0
        missing_sprite_ids: list[str] = []
        for creature in creatures:
            if not isinstance(creature, dict):
                errors.append("creatures.json contains a non-object entry")
                continue
            cid = creature.get("id")
            sprite = creature.get("sprite")
            if not isinstance(sprite, str) or not sprite.strip():
                missing_sprite_ids.append(str(cid or creature.get("name")))
                continue
            with_sprite += 1
            if not sprite.startswith("sprites/"):
                errors.append(f"Creature {cid}: sprite path not under sprites/: {sprite!r}")
            if sprite not in manifest_paths:
                errors.append(f"Creature {cid}: sprite {sprite} is not listed in manifest.json")
            if not (public_dir / sprite).is_file():
                errors.append(f"Creature {cid}: sprite file missing on disk: {sprite}")
        if missing_sprite_ids:
            errors.append(
                f"{len(missing_sprite_ids)} creatures have no sprite: {', '.join(missing_sprite_ids[:10])}"
            )
        for cid, entry in extracted_entries.items():
            creature = by_id.get(cid)
            if creature is None:
                errors.append(f"Extracted sprite {entry['path']} references unknown creature id {cid}")
                continue
            if creature.get("sprite") != entry["path"]:
                errors.append(
                    f"Creature {cid}: sprite {creature.get('sprite')!r} != extracted {entry['path']!r}"
                )
        expected_coverage = {"total": len(creatures), "withSprite": with_sprite, "missing": len(missing_sprite_ids)}
        if manifest.get("creatureCoverage") != expected_coverage:
            errors.append(
                f"creatureCoverage mismatch: {manifest.get('creatureCoverage')} != {expected_coverage}"
            )

    if not errors:
        print(
            f"OK: {len(entries)} battle sprites ({counts['extracted']} extracted + {counts['repoExisting']} repo-existing), "
            f"{total_bytes:,} bytes; {manifest.get('creatureCoverage', {}).get('withSprite', 0)}/"
            f"{manifest.get('creatureCoverage', {}).get('total', 0)} creatures mapped"
        )
    else:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Extract missing creature battle sprites from Siralim Ultimate data.win")
    parser.add_argument("--check", action="store_true", help="Verify committed sprites, manifest and creatures.json")
    parser.add_argument("--game-dir", default=None, help=f"Game install directory (default: ${GAME_DIR_ENV} or Steam path)")
    args = parser.parse_args(argv)
    if args.check:
        errors = check_assets()
        return 1 if errors else 0
    try:
        extract_assets(game_dir=args.game_dir)
    except (FileNotFoundError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
