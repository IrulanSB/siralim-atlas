"""Extract in-game Siralim Ultimate icons from the installed data.win (stdlib only).

Reads GameMaker GEN8 data.win (SPRT/TPAG/TXTR chunks), decodes the GameMaker
`fioq` (and bzip2-wrapped `2zoq`) texture pages, crops the target 16x16 / 32x32
icons, and writes optimized RGBA PNGs plus a manifest:

  public/sprites/icons/statuses/*.png
  public/sprites/icons/classes/*.png
  public/sprites/icons/stats/*.png
  public/sprites/icons/resources/*.png
  public/sprites/icons/specs/*.png
  public/sprites/icons/relics/*.png
  public/sprites/icons/minions/*.png
  public/sprites/icons/emblems/*.png
  public/sprites/icons/materials/*.png
  public/sprites/icons/manifest.json
  src/lib/gameIcons.ts (generated from the manifest)

The generated assets are committed; builds and tests never need the game.
Usage:
    python pipeline/extract_icons.py            # extract (needs game install / SIRALIM_GAME_DIR)
    python pipeline/extract_icons.py --check    # verify committed assets + manifest + TS without game
"""
from __future__ import annotations

import argparse
import bz2
import hashlib
import json
import mmap
import os
import re
import struct
import sys
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_GAME_DIR = Path(r"C:\Program Files (x86)\Steam\steamapps\common\Siralim Ultimate")
GAME_DIR_ENV = "SIRALIM_GAME_DIR"
DATA_WIN_NAME = "data.win"
STEAM_BUILD = "20548371"

PUBLIC_DIR = ROOT / "public"
ICON_DIR = PUBLIC_DIR / "sprites" / "icons"
MANIFEST_PATH = ICON_DIR / "manifest.json"
TS_PATH = ROOT / "src" / "lib" / "gameIcons.ts"

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
MAX_ICON_DIM = 16384
TPAG_STRUCT = struct.Struct("<11H")  # srcX,srcY,srcW,srcH,tgtX,tgtY,tgtW,tgtH,bboxW,bboxH,page

KINDS = ("status", "class", "stat", "resource", "spec", "relic", "minion", "emblem", "material")
KIND_DIRS = {
    "status": "statuses",
    "class": "classes",
    "stat": "stats",
    "resource": "resources",
    "spec": "specs",
    "relic": "relics",
    "minion": "minions",
    "emblem": "emblems",
    "material": "materials",
}
KIND_EXPORT_NAMES = {
    "status": "STATUS_ICONS",
    "class": "CLASS_ICONS",
    "stat": "STAT_ICONS",
    "resource": "RESOURCE_ICONS",
    "spec": "SPEC_ICONS",
    "relic": "RELIC_ICONS",
    "minion": "MINION_ICONS",
    "emblem": "EMBLEM_ICONS",
    "material": "MATERIAL_ICONS",
}

EXPECTED_KIND_SIZES = {
    "status": 16,
    "class": 16,
    "stat": 16,
    "resource": 16,
    "spec": 16,
    "relic": 32,
    "minion": 16,
    "emblem": 16,
    "material": 16,
}
EXPECTED_KIND_FRAMES = {kind: (2 if kind == "relic" else 1) for kind in KINDS}

# Canonical status id (bare, as in STATUS_IDS / reference.json) -> in-game sprite name.
STATUS_SPRITE_BY_ID = {
    "agile": "stat_g_agile",
    "arcane": "stat_g_arcane",
    "barrier": "stat_g_barrier",
    "berserk": "stat_g_berserk",
    "bleeding": "stat_b_bleed",
    "blighted": "stat_b_blight",
    "blind": "stat_b_blind",
    "bomb": "stat_b_bomb",
    "burning": "stat_b_burn",
    "confused": "stat_b_confused",
    "cursed": "stat_b_cursed",
    "defensive": "stat_g_defensive",
    "disarmed": "stat_b_disarm",
    "feared": "stat_b_fear",
    "frozen": "stat_b_frozen",
    "immune": "stat_g_immunity",
    "inverted": "stat_b_inverted",
    "invisible": "stat_g_invisible",
    "leeching": "stat_g_leech",
    "mania": "debuff_mania",
    "mending": "stat_g_mend",
    "poisoned": "stat_b_poison",
    "proficient": "stat_g_proficient",
    "protected": "stat_g_protect",
    "rebirth": "stat_g_rebirth",
    "repelling": "stat_g_resistant",
    "savage": "stat_g_savage",
    "scorned": "stat_b_scorn",
    "shelled": "stat_g_shell",
    "silenced": "stat_b_silence",
    "sleeping": "stat_b_sleep",
    "snared": "stat_b_snare",
    "splashing": "stat_g_splash",
    "stone": "stat_b_stone",
    "taunting": "stat_g_taunt",
    "vulnerable": "stat_b_vulnerable",
    "warded": "stat_g_ward",
    "weak": "stat_b_weak",
}

CLASS_IDS = ("chaos", "death", "life", "nature", "sorcery")

STAT_SPRITES = {
    "health": "stat_hlt",
    "attack": "stat_atk",
    "intelligence": "stat_int",
    "defense": "stat_def",
    "speed": "stat_spd",
    "mana": "stat_mna",
}
STAT_ALIASES = {
    "hlt": "health",
    "atk": "attack",
    "int": "intelligence",
    "def": "defense",
    "spd": "speed",
    "mna": "mana",
}

RESOURCE_IDS = ("brimstone", "crystal", "essence", "granite", "power")

# Siralim's game files still reference two specializations by older names.
SPEC_SPRITE_OVERRIDES = {
    "spec:defiler": "spec_occultist",       # wiki: Defiler is referenced as 'Occultist' in game files
    "spec:rune-knight": "spec_deathknight",  # wiki: Rune Knight is referenced as 'Deathknight' in game files
    "spec:sorcerer": "spec_sorceror",
}

RELIC_SPRITE_BY_ID = {
    "relic:5740-ng": "relicW_r080_5740ng",
    "relic:amalgam": "relicW_tmeremrgo_amalgam",
    "relic:arbiter": "relicW_surathli_arbiter",
    "relic:asskicker": "relicW_torun_asskicker",
    "relic:blazefury": "relicW_vulcanar_blazefury",
    "relic:bloodseeker": "relicW_mortem_bloodseeker",
    "relic:brambleskin": "relicW_genaros_brambleskin",
    "relic:dusk-dawn": "relicW_venedon_duskanddawn",
    "relic:fable": "relicW_shallan_fable",
    "relic:fatum-fortuna": "relicW_reclusa_fatumandfortuna",
    "relic:ferro": "relicW_gonfurian_ferro",
    "relic:fleshripper": "relicW_tartarith_fleshripper",
    "relic:hanti-jihi": "relicW_perdition_hantiandjihi",
    "relic:lamora": "relicW_friden_lamora",
    "relic:materium": "relicW_aurum_materium",
    "relic:moonfire-sunfury": "relicW_vertraag_moonfiresunfury",
    "relic:mutatias": "relicW_alexandria_mutatias",
    "relic:petra-aes": "relicW_meraxis_petraandaes",
    "relic:prime-ventus": "relicW_aeolian_primeandventus",
    "relic:ribcracker": "relicW_ariamaki_ribcracker",
    "relic:ripplevein": "relicW_muse_ripplevein",
    "relic:rosenthorne": "relicW_erebyss_rosenthorne",
    "relic:salus": "relicW_lister_salus",
    "relic:starwrath": "relicW_yseros_starwrath",
    "relic:temptation": "relicW_regalis_temptation",
    "relic:thousand-needles": "relicW_apocranox_1kneedles",
    "relic:triumvir": "relicW_zonte_triumvir",
    "relic:vitreous": "relicW_anneltha_vitreous",
    "relic:void-essence": "relicW_caliban_voidessence",
    "relic:whisper": "relicW_tenebris_whisper",
    "relic:wintermaul": "relicW_azural_wintermaul",
}

# 17 stat_m_* sprites: 15 map to reference minions (manual matches note internal names),
# 2 have no matching reference minion and are exported under their raw slug.
MINION_SPRITE_TO_ID = {
    "stat_m_amalgamation": "minion:amalgamation",
    "stat_m_animatedgem": "minion:animated-gem",
    "stat_m_animatedweapon": "minion:animated-weapon",
    "stat_m_conquest": "minion:conquest",
    "stat_m_death": "minion:death",
    "stat_m_direwolf": "minion:dire-wolves",
    "stat_m_doppelganger": "minion:doppelganger",
    "stat_m_famine": "minion:famine",
    "stat_m_guardianofsurathli": "minion:guardian-of-surathli",
    "stat_m_illusion": "minion:illusion",
    "stat_m_innerdemons": None,  # raw fallback: no matching reference minion
    "stat_m_liltorun": "minion:torun-junior",  # internal name; wiki Torun Junior is a moai-like stone head
    "stat_m_shamblinghorror": None,  # raw fallback: no matching reference minion
    "stat_m_spiderling": "minion:spiderlings",
    "stat_m_war": "minion:war",
    "stat_m_writheling": "minion:writhelings",
    "stat_m_zombie": "minion:zombies",
}
RAW_MINION_SLUGS = {
    "stat_m_innerdemons": "inner-demons",
    "stat_m_shamblinghorror": "shambling-horror",
}

# mat_* sprites are named after the material (or the creature that drops it).
MATERIAL_SPRITE_TO_ID = {
    "mat_adeptstoolbag": "material:adepts-tool-bag",
    "mat_ancientfeather": "material:ancient-feather",
    "mat_baneofpiety": "material:bloodsoaked-cross",
    "mat_brinytux": "material:briny-tux",
    "mat_brokenpocketwatch": "material:broken-pocket-watch",
    "mat_criticalmass": "material:fused-atoms",
    "mat_crownofdeath": "material:crown-of-death",
    "mat_deletableselfie": "material:deletable-selfie",
    "mat_desperatelove": "material:desperate-love",
    "mat_gildedlyre": "material:gilded-lyre",
    "mat_glowingmoonstone": "material:glowing-moonstone",
    "mat_goldenhoneycomb": "material:golden-honeycomb",
    "mat_gorgonseye": "material:gorgons-eye",
    "mat_holysymbol": "material:holy-symbol",
    "mat_iscreamcone": "material:i-scream-cone",
    "mat_kegstruct": "material:robokeg",
    "mat_master_denizen": "material:sigil-of-the-denizen",
    "mat_mirrorsedge": "material:mirrors-edge",
    "mat_moonshard": "material:moon-shard",
    "mat_mythicaltooth": "material:mythical-tooth",
    "mat_nacrecrown": "material:nacre-crown",
    "mat_operaglasses": "material:opera-glasses",
    "mat_parasiticcopycat": "material:pet-copykitten",
    "mat_pricelessshell": "material:priceless-shell",
    "mat_radiantsunstone": "material:radiant-sunstone",
    "mat_rainbowprism": "material:rainbow-prism",
    "mat_redhotlipstick": "material:red-hot-lipstick",
    "mat_slobberytennisball": "material:slobbery-tennis-ball",
    "mat_spellbindingaura": "material:spellbinding-aura",
    "mat_stringsofshadow": "material:strings-of-shadow",
    "mat_trainingdummy": "material:well-worn-target",
    "mat_unluckyrabbitsfoot": "material:unlucky-rabbits-foot",
    "mat_vestmentlace": "material:vestment-lace",
    "mat_weaponsdealer": "material:arms-crate",
}


@dataclass(frozen=True)
class IconTarget:
    kind: str
    id: str
    slug: str
    sprite: str
    canonical: bool = True


@dataclass(frozen=True)
class SpriteInfo:
    name: str
    width: int
    height: int
    frames: int
    frame_ptrs: tuple[int, ...]


@dataclass
class GameIndex:
    mm: mmap.mmap
    chunks: dict[bytes, tuple[int, int]]
    sprites: dict[str, SpriteInfo]
    pages: list[tuple[int, ...]]
    tpag_bounds: tuple[int, int]


# ---------------------------------------------------------------------------
# FIOQ / 2zoq decoder (GameMaker custom QOI variant)
# ---------------------------------------------------------------------------


def _sext(value: int, bits: int) -> int:
    sign = 1 << (bits - 1)
    return value - (1 << bits) if value & sign else value


def decode_fioq(buf: bytes) -> tuple[int, int, bytes]:
    """Decode a GameMaker `fioq` buffer into (width, height, RGBA bytes)."""
    if len(buf) < 12 or buf[:4] != b"fioq":
        raise ValueError("Invalid FIOQ data: missing 'fioq' magic")
    width, height, length = struct.unpack_from("<HHI", buf, 4)
    if width <= 0 or height <= 0 or width > MAX_ICON_DIM or height > MAX_ICON_DIM:
        raise ValueError(f"Invalid FIOQ dimensions: {width}x{height}")
    if 12 + length > len(buf):
        raise ValueError("Invalid FIOQ data: op stream exceeds buffer")

    src = memoryview(buf)[12 : 12 + length]
    src_len = len(src)
    total = width * height
    out = bytearray(total * 4)
    index = bytearray(64 * 4)
    r = g = b = 0
    a = 255
    pos = 0
    run = 0
    px = 0

    while px < total:
        if run > 0:
            n = run if run < total - px else total - px
            out[px * 4 : (px + n) * 4] = bytes((r, g, b, a)) * n
            px += n
            run -= n
            continue
        if pos >= src_len:
            raise ValueError(f"Invalid FIOQ data: stream ended at pixel {px}/{total}")

        b1 = src[pos]
        pos += 1
        if (b1 & 0xC0) == 0x00:  # QOI_INDEX
            ip = b1 << 2
            r = index[ip]
            g = index[ip + 1]
            b = index[ip + 2]
            a = index[ip + 3]
        elif (b1 & 0xE0) == 0x40:  # QOI_RUN_8
            run = b1 & 0x1F
        elif (b1 & 0xE0) == 0x60:  # QOI_RUN_16
            if pos >= src_len:
                raise ValueError("Invalid FIOQ data: truncated RUN_16")
            b2 = src[pos]
            pos += 1
            run = (((b1 & 0x1F) << 8) | b2) + 32
        elif (b1 & 0xC0) == 0x80:  # QOI_DIFF_8
            r = (r + _sext((b1 >> 4) & 3, 2)) & 0xFF
            g = (g + _sext((b1 >> 2) & 3, 2)) & 0xFF
            b = (b + _sext(b1 & 3, 2)) & 0xFF
        elif (b1 & 0xE0) == 0xC0:  # QOI_DIFF_16
            if pos >= src_len:
                raise ValueError("Invalid FIOQ data: truncated DIFF_16")
            b2 = src[pos]
            pos += 1
            r = (r + _sext(b1 & 0x1F, 5)) & 0xFF
            g = (g + _sext((b2 >> 4) & 0x0F, 4)) & 0xFF
            b = (b + _sext(b2 & 0x0F, 4)) & 0xFF
        elif (b1 & 0xF0) == 0xE0:  # QOI_DIFF_24
            if pos + 1 >= src_len:
                raise ValueError("Invalid FIOQ data: truncated DIFF_24")
            b2 = src[pos]
            b3 = src[pos + 1]
            pos += 2
            merged = (b1 << 16) | (b2 << 8) | b3
            r = (r + _sext((merged >> 15) & 0x1F, 5)) & 0xFF
            g = (g + _sext((merged >> 10) & 0x1F, 5)) & 0xFF
            b = (b + _sext((merged >> 5) & 0x1F, 5)) & 0xFF
            a = (a + _sext(merged & 0x1F, 5)) & 0xFF
        else:  # QOI_COLOR (0xF0..0xFF)
            if b1 & 8:
                if pos >= src_len:
                    raise ValueError("Invalid FIOQ data: truncated COLOR")
                r = src[pos]
                pos += 1
            if b1 & 4:
                if pos >= src_len:
                    raise ValueError("Invalid FIOQ data: truncated COLOR")
                g = src[pos]
                pos += 1
            if b1 & 2:
                if pos >= src_len:
                    raise ValueError("Invalid FIOQ data: truncated COLOR")
                b = src[pos]
                pos += 1
            if b1 & 1:
                if pos >= src_len:
                    raise ValueError("Invalid FIOQ data: truncated COLOR")
                a = src[pos]
                pos += 1

        out[px * 4 : px * 4 + 4] = bytes((r, g, b, a))
        px += 1
        ip = ((r ^ g ^ b ^ a) & 63) << 2
        index[ip : ip + 4] = bytes((r, g, b, a))

    return width, height, bytes(out)


def decode_texture_blob(blob: bytes) -> tuple[int, int, bytes]:
    """Decode a raw TXTR page blob (`fioq` or bzip2-wrapped `2zoq`)."""
    if len(blob) < 12:
        raise ValueError("Invalid texture blob: too short")
    magic = blob[:4]
    if magic == b"fioq":
        return decode_fioq(blob)
    if magic == b"2zoq":
        outer_w, outer_h, length = struct.unpack_from("<HHI", blob, 4)
        decompressor = bz2.BZ2Decompressor()
        inner = decompressor.decompress(blob[12:])
        if not decompressor.eof:
            raise ValueError("Invalid 2zoq texture blob: incomplete bzip2 stream")
        if len(inner) != length:
            raise ValueError(f"Invalid 2zoq texture blob: expected {length} bytes, got {len(inner)}")
        w, h, rgba = decode_fioq(inner)
        if (w, h) != (outer_w, outer_h):
            raise ValueError("Invalid 2zoq texture blob: outer/inner dimensions differ")
        return w, h, rgba
    raise ValueError(f"Unknown texture blob magic: {magic!r}")


# ---------------------------------------------------------------------------
# PNG encoding / inspection
# ---------------------------------------------------------------------------


def encode_png(width: int, height: int, rgba: bytes) -> bytes:
    """Encode RGBA pixels as a deterministic, zlib level-9 optimized PNG."""
    if width <= 0 or height <= 0:
        raise ValueError("PNG dimensions must be positive")
    stride = width * 4
    if len(rgba) != stride * height:
        raise ValueError("RGBA buffer size does not match dimensions")
    raw = bytearray((stride + 1) * height)
    for y in range(height):
        dst = y * (stride + 1)
        src = y * stride
        raw[dst] = 0  # filter type 0 (None)
        raw[dst + 1 : dst + 1 + stride] = rgba[src : src + stride]

    def chunk(tag: bytes, payload: bytes) -> bytes:
        checksum = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", checksum)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)  # 8-bit RGBA
    idat = zlib.compress(bytes(raw), 9)
    return PNG_SIGNATURE + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def png_dimensions(png: bytes) -> tuple[int, int]:
    """Return (width, height) from a PNG IHDR chunk, validating the signature."""
    if len(png) < 24 or png[:8] != PNG_SIGNATURE or png[12:16] != b"IHDR":
        raise ValueError("Invalid PNG header")
    width, height = struct.unpack_from(">II", png, 16)
    return width, height


# ---------------------------------------------------------------------------
# data.win parsing / icon extraction
# ---------------------------------------------------------------------------


def find_game_dir(override: str | os.PathLike[str] | None = None) -> Path:
    if override:
        return Path(override)
    env = os.environ.get(GAME_DIR_ENV)
    if env:
        return Path(env)
    return DEFAULT_GAME_DIR


def parse_chunks(mm: mmap.mmap) -> dict[bytes, tuple[int, int]]:
    if mm[0:4] != b"FORM" or mm[8:12] != b"GEN8":
        raise ValueError("Unsupported data file: expected FORM/GEN8")
    chunks: dict[bytes, tuple[int, int]] = {}
    offset = 8
    total = len(mm)
    while offset + 8 <= total:
        name = bytes(mm[offset : offset + 4])
        size = struct.unpack_from("<I", mm, offset + 4)[0]
        start = offset + 8
        if start + size > total:
            raise ValueError(f"Chunk {name!r} exceeds file size")
        chunks[name] = (start, size)
        offset = start + size
    for required in (b"SPRT", b"TPAG", b"TXTR"):
        if required not in chunks:
            raise ValueError(f"Missing required chunk {required!r} in data.win")
    return chunks


def _cstr_at(mm: mmap.mmap, offset: int) -> str:
    end = mm.find(b"\0", offset)
    if end < 0:
        raise ValueError(f"Unterminated string at {offset}")
    return bytes(mm[offset:end]).decode("utf-8", "replace")


def read_game_index(mm: mmap.mmap, wanted_sprites: Iterable[str]) -> GameIndex:
    chunks = parse_chunks(mm)
    wanted = set(wanted_sprites)
    sprt_off, _ = chunks[b"SPRT"]
    tpag_off, tpag_size = chunks[b"TPAG"]
    txtr_off, _ = chunks[b"TXTR"]

    sprite_count = struct.unpack_from("<I", mm, sprt_off)[0]
    sprites: dict[str, SpriteInfo] = {}
    for i in range(sprite_count):
        sp = struct.unpack_from("<I", mm, sprt_off + 4 + 4 * i)[0]
        name_ptr = struct.unpack_from("<I", mm, sp)[0]
        name = _cstr_at(mm, name_ptr)
        if name not in wanted:
            continue
        width, height = struct.unpack_from("<ii", mm, sp + 4)
        frames = struct.unpack_from("<I", mm, sp + 0x54)[0]
        if frames <= 0 or frames > 64:
            raise ValueError(f"Sprite {name} has implausible frame count {frames}")
        frame_ptrs = tuple(struct.unpack_from("<I", mm, sp + 0x58 + 4 * j)[0] for j in range(frames))
        sprites[name] = SpriteInfo(name, width, height, frames, frame_ptrs)

    missing = sorted(wanted - set(sprites))
    if missing:
        raise ValueError(f"Missing target sprites in data.win: {', '.join(missing)}")

    page_count = struct.unpack_from("<I", mm, txtr_off)[0]
    pages: list[tuple[int, ...]] = []
    for i in range(page_count):
        entry = struct.unpack_from("<I", mm, txtr_off + 4 + 4 * i)[0]
        pages.append(struct.unpack_from("<7I", mm, entry))
    return GameIndex(mm=mm, chunks=chunks, sprites=sprites, pages=pages, tpag_bounds=(tpag_off, tpag_off + tpag_size))


def decode_page(index: GameIndex, page_id: int) -> tuple[int, int, bytes]:
    if page_id < 0 or page_id >= len(index.pages):
        raise ValueError(f"Texture page id {page_id} out of range")
    entry = index.pages[page_id]
    blob_size = entry[2]
    entry_w, entry_h = entry[3], entry[4]
    data_ptr = entry[6]
    blob = bytes(index.mm[data_ptr : data_ptr + blob_size])
    if len(blob) != blob_size:
        raise ValueError(f"Texture page {page_id} blob truncated")
    width, height, rgba = decode_texture_blob(blob)
    if (width, height) != (entry_w, entry_h):
        raise ValueError(
            f"Texture page {page_id} dimensions mismatch: entry {entry_w}x{entry_h}, decoded {width}x{height}"
        )
    return width, height, rgba


def read_tpag(mm: mmap.mmap, bounds: tuple[int, int], ptr: int) -> tuple[int, ...]:
    lo, hi = bounds
    if ptr < lo or ptr + TPAG_STRUCT.size > hi:
        raise ValueError(f"TPAG item pointer {ptr} outside TPAG chunk")
    return TPAG_STRUCT.unpack_from(mm, ptr)


def crop_rgba(page_w: int, page_h: int, rgba: bytes, sx: int, sy: int, sw: int, sh: int) -> bytes:
    if sx < 0 or sy < 0 or sw <= 0 or sh <= 0 or sx + sw > page_w or sy + sh > page_h:
        raise ValueError(f"Icon rect {sx},{sy} {sw}x{sh} outside page {page_w}x{page_h}")
    out = bytearray(sw * sh * 4)
    dst = 0
    for yy in range(sh):
        row_start = ((sy + yy) * page_w + sx) * 4
        row = bytearray(rgba[row_start : row_start + sw * 4])
        for xx in range(sw):
            i = xx * 4
            if row[i + 3] == 0:
                row[i] = row[i + 1] = row[i + 2] = 0  # normalize hidden RGB for smaller PNGs
        out[dst : dst + sw * 4] = row
        dst += sw * 4
    return bytes(out)


def extract_icon_png(
    index: GameIndex,
    sprites: dict[str, SpriteInfo],
    page_cache: dict[int, tuple[int, int, bytes]],
    sprite_name: str,
    frame: int = 0,
) -> tuple[bytes, dict]:
    info = sprites[sprite_name]
    if frame < 0 or frame >= info.frames:
        raise ValueError(f"Sprite {sprite_name} has no frame {frame}")
    src_x, src_y, src_w, src_h, _tgt_x, _tgt_y, _tgt_w, _tgt_h, _bbox_w, _bbox_h, page_id = read_tpag(
        index.mm, index.tpag_bounds, info.frame_ptrs[frame]
    )
    if src_w != info.width or src_h != info.height:
        raise ValueError(
            f"Sprite {sprite_name}: frame rect {src_w}x{src_h} does not match sprite {info.width}x{info.height}"
        )
    if page_id not in page_cache:
        page_cache[page_id] = decode_page(index, page_id)
    page_w, page_h, page_rgba = page_cache[page_id]
    pixels = crop_rgba(page_w, page_h, page_rgba, src_x, src_y, src_w, src_h)
    png = encode_png(src_w, src_h, pixels)
    meta = {
        "width": src_w,
        "height": src_h,
        "frames": info.frames,
        "page": page_id,
        "source": [src_x, src_y, src_w, src_h],
    }
    return png, meta


# ---------------------------------------------------------------------------
# Target mapping against committed canonical data
# ---------------------------------------------------------------------------


def _read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def _slugify(value: str) -> str:
    value = value.lower().replace("'", "").replace("\u2019", "")
    return re.sub(r"[^a-z0-9]+", "-", value).strip("-")


def _compact(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", value.lower())


def _spec_slug(spec_id: str) -> str:
    return spec_id.split(":", 1)[-1]


def build_targets() -> tuple[list[IconTarget], dict[str, dict[str, str]]]:
    """Build all 209 icon targets and lookup aliases from committed canonical data."""
    reference = _read_json(PUBLIC_DIR / "data" / "reference.json")
    specs = _read_json(PUBLIC_DIR / "data" / "specs.json")
    relics = _read_json(PUBLIC_DIR / "data" / "relics.json")
    materials = _read_json(PUBLIC_DIR / "data" / "materials.json")

    targets: list[IconTarget] = []
    aliases: dict[str, dict[str, str]] = {}

    # Statuses: 38 canonical ids from reference.json (mirrors src/lib/sim/statusRegistry.ts STATUS_IDS).
    status_ids = [row["id"].split(":", 1)[-1] for row in reference["statuses"]]
    if len(status_ids) != 38 or set(status_ids) != set(STATUS_SPRITE_BY_ID):
        raise ValueError("STATUS_SPRITE_BY_ID does not match the 38 canonical statuses in reference.json")
    for status_id in sorted(STATUS_SPRITE_BY_ID):
        targets.append(IconTarget("status", status_id, status_id, STATUS_SPRITE_BY_ID[status_id]))

    # Classes.
    for class_id in sorted(CLASS_IDS):
        targets.append(IconTarget("class", class_id, class_id, f"class_{class_id}"))

    # Stats.
    for stat_id, sprite in sorted(STAT_SPRITES.items()):
        targets.append(IconTarget("stat", stat_id, stat_id, sprite))
    aliases["stat"] = dict(sorted(STAT_ALIASES.items()))

    # Resources.
    for resource_id in sorted(RESOURCE_IDS):
        targets.append(IconTarget("resource", resource_id, resource_id, f"resource_{resource_id}"))

    # Specializations: 43 canonical spec ids.
    spec_ids = {row["id"] for row in specs}
    if len(spec_ids) != 43:
        raise ValueError(f"Expected 43 specs, got {len(spec_ids)}")
    used_spec_sprites: set[str] = set()
    for spec_id in sorted(spec_ids):
        slug = _spec_slug(spec_id)
        sprite = SPEC_SPRITE_OVERRIDES.get(spec_id, f"spec_{slug.replace('-', '')}")
        if sprite in used_spec_sprites:
            raise ValueError(f"Duplicate spec sprite mapping: {sprite}")
        used_spec_sprites.add(sprite)
        targets.append(IconTarget("spec", spec_id, slug, sprite))

    # Relics: 31 canonical relic ids.
    relic_ids = {row["id"] for row in relics}
    if len(relic_ids) != 31 or set(RELIC_SPRITE_BY_ID) != relic_ids:
        raise ValueError("RELIC_SPRITE_BY_ID does not match the 31 relics in relics.json")
    for relic_id in sorted(RELIC_SPRITE_BY_ID):
        slug = relic_id.split(":", 1)[-1]
        targets.append(IconTarget("relic", relic_id, slug, RELIC_SPRITE_BY_ID[relic_id]))

    # Minions: 17 stat_m_* sprites; 15 map to reference minions, 2 raw slugs.
    reference_minion_ids = {row["id"] for row in reference["minions"]}
    for sprite, mapped_id in sorted(MINION_SPRITE_TO_ID.items()):
        if mapped_id is None:
            raw_slug = RAW_MINION_SLUGS[sprite]
            targets.append(IconTarget("minion", raw_slug, raw_slug, sprite, canonical=False))
        else:
            if mapped_id not in reference_minion_ids:
                raise ValueError(f"Minion mapping {sprite} -> {mapped_id} not in reference.minions")
            slug = mapped_id.split(":", 1)[-1]
            targets.append(IconTarget("minion", mapped_id, slug, sprite))

    # Emblems: 30 gods/realms; sprite names follow god names (4080 uses legacy emblem_r080).
    emblem_aliases: dict[str, str] = {}
    seen_gods: set[str] = set()
    for row in reference["godsAndRealms"]:
        god = row["god"]
        if god in seen_gods:
            raise ValueError(f"Duplicate god {god}")
        seen_gods.add(god)
        key = _compact(god)
        sprite = "emblem_r080" if god == "4080" else f"emblem_{key}"
        targets.append(IconTarget("emblem", key, key, sprite))
        raw_sprite_slug = sprite[len("emblem_") :]
        if raw_sprite_slug != key:
            emblem_aliases[raw_sprite_slug] = key
        realm_slug = _slugify(row["realm"])
        if realm_slug and realm_slug != key:
            emblem_aliases[realm_slug] = key
    if len(seen_gods) != 30:
        raise ValueError(f"Expected 30 gods in reference.json, got {len(seen_gods)}")
    aliases["emblem"] = dict(sorted(emblem_aliases.items()))

    # Materials: 34 mat_* sprites mapped to canonical material ids.
    material_ids = {row["id"] for row in materials}
    if len(MATERIAL_SPRITE_TO_ID) != 34:
        raise ValueError("Expected 34 material icons")
    seen_material_ids: set[str] = set()
    for sprite, material_id in sorted(MATERIAL_SPRITE_TO_ID.items()):
        if material_id not in material_ids:
            raise ValueError(f"Material mapping {sprite} -> {material_id} not in materials.json")
        if material_id in seen_material_ids:
            raise ValueError(f"Duplicate material mapping for {material_id}")
        seen_material_ids.add(material_id)
        slug = material_id.split(":", 1)[-1]
        targets.append(IconTarget("material", material_id, slug, sprite))

    # Deterministic order: kind order, then id; validate unique paths and sprite names.
    kind_rank = {kind: i for i, kind in enumerate(KINDS)}
    targets.sort(key=lambda t: (kind_rank[t.kind], t.id))
    seen_ids: set[tuple[str, str]] = set()
    seen_paths: set[tuple[str, str]] = set()
    seen_sprites: set[str] = set()
    for target in targets:
        if (target.kind, target.id) in seen_ids:
            raise ValueError(f"Duplicate icon id {target.kind}:{target.id}")
        if (target.kind, target.slug) in seen_paths:
            raise ValueError(f"Duplicate icon slug {target.kind}/{target.slug}")
        if target.sprite in seen_sprites:
            raise ValueError(f"Sprite mapped to multiple icons: {target.sprite}")
        seen_ids.add((target.kind, target.id))
        seen_paths.add((target.kind, target.slug))
        seen_sprites.add(target.sprite)
    if len(targets) != 209:
        raise ValueError(f"Expected 209 icon targets, got {len(targets)}")

    aliases = {kind: aliases[kind] for kind in sorted(aliases)}
    return targets, aliases


# ---------------------------------------------------------------------------
# TypeScript manifest generation
# ---------------------------------------------------------------------------


def _ts_quote(value: str) -> str:
    return "'" + value.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n") + "'"


def generate_game_icons_ts(manifest: dict) -> str:
    icons = manifest["icons"]
    counts = manifest["counts"]
    aliases = manifest.get("aliases", {})
    total = manifest["total"]

    by_kind: dict[str, list[dict]] = {kind: [] for kind in KINDS}
    for entry in icons:
        by_kind[entry["kind"]].append(entry)
    for kind in KINDS:
        by_kind[kind].sort(key=lambda e: e["id"])

    lines: list[str] = []
    lines.append("/**")
    lines.append(" * In-game icon manifest for Siralim Atlas.")
    lines.append(" * Generated by pipeline/extract_icons.py from public/sprites/icons/manifest.json; do not edit by hand.")
    lines.append(" * Assets live in public/sprites/icons/<kind>/<slug>.png and are committed to the repo.")
    lines.append(" * Siralim Ultimate game art belongs to Thylacine Studios.")
    lines.append(" */")
    lines.append("")
    lines.append(
        "export type IconKind = 'status' | 'class' | 'stat' | 'resource' | 'spec' | 'relic' | 'minion' | 'emblem' | 'material';"
    )
    lines.append("")
    lines.append("export type GameIconMap = Readonly<Record<string, string>>;")
    lines.append("")
    lines.append("export const ICON_KINDS: readonly IconKind[] = [")
    for kind in KINDS:
        lines.append(f"  {_ts_quote(kind)},")
    lines.append("];")
    lines.append("")
    for kind in KINDS:
        name = KIND_EXPORT_NAMES[kind]
        lines.append(f"export const {name}: GameIconMap = {{")
        for entry in by_kind[kind]:
            lines.append(f"  {_ts_quote(entry['id'])}: {_ts_quote(entry['path'])},")
        lines.append("};")
        lines.append("")
    lines.append("export const GAME_ICONS: Readonly<Record<IconKind, GameIconMap>> = {")
    for kind in KINDS:
        lines.append(f"  {kind}: {KIND_EXPORT_NAMES[kind]},")
    lines.append("};")
    lines.append("")
    lines.append("export const GAME_ICON_ALIASES: Readonly<Partial<Record<IconKind, GameIconMap>>> = {")
    for kind in sorted(aliases):
        alias_map = aliases[kind]
        if not alias_map:
            continue
        lines.append(f"  {kind}: {{")
        for alias_key in sorted(alias_map):
            lines.append(f"    {_ts_quote(alias_key)}: {_ts_quote(alias_map[alias_key])},")
        lines.append("  },")
    lines.append("};")
    lines.append("")
    lines.append("export const GAME_ICON_COUNTS: Readonly<Record<IconKind, number>> = {")
    for kind in KINDS:
        lines.append(f"  {kind}: {int(counts[kind])},")
    lines.append("};")
    lines.append("")
    lines.append(f"export const GAME_ICON_TOTAL = {int(total)};")
    lines.append("")
    lines.extend(
        [
            "function slugifyIconId(value: string): string {",
            "  return value",
            "    .trim()",
            "    .toLowerCase()",
            "    .replace(/['\\u2019]/g, '')",
            "    .replace(/&/g, ' ')",
            "    .replace(/[^a-z0-9]+/g, '-')",
            "    .replace(/^-+|-+$/g, '');",
            "}",
            "",
            "function compactIconId(value: string): string {",
            "  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');",
            "}",
            "",
            "const ICON_PREFIX_RE = /^(?:status|buff|debuff|class|stat|resource|spec|relic|relicW|minion|emblem|material|mat)[:_]/i;",
            "",
            "function stripIconPrefix(value: string): string {",
            "  return value.replace(ICON_PREFIX_RE, '');",
            "}",
            "",
            "interface KindLookup {",
            "  bySlug: Map<string, string>;",
            "  byCompact: Map<string, string>;",
            "}",
            "",
            "function buildKindLookup(kind: IconKind): KindLookup {",
            "  const lookup: KindLookup = { bySlug: new Map(), byCompact: new Map() };",
            "  const add = (value: string, target: string) => {",
            "    const slug = slugifyIconId(value);",
            "    if (slug && !lookup.bySlug.has(slug)) lookup.bySlug.set(slug, target);",
            "    const compact = compactIconId(value);",
            "    if (compact && !lookup.byCompact.has(compact)) lookup.byCompact.set(compact, target);",
            "  };",
            "  for (const key of Object.keys(GAME_ICONS[kind])) {",
            "    add(key, key);",
            "    if (key.includes(':')) add(key.slice(key.indexOf(':') + 1), key);",
            "  }",
            "  const aliases = GAME_ICON_ALIASES[kind];",
            "  if (aliases) {",
            "    for (const [alias, target] of Object.entries(aliases)) {",
            "      if (Object.prototype.hasOwnProperty.call(GAME_ICONS[kind], target)) add(alias, target);",
            "    }",
            "  }",
            "  return lookup;",
            "}",
            "",
            "const KIND_LOOKUPS: Readonly<Record<IconKind, KindLookup>> = {",
        ]
    )
    for kind in KINDS:
        lines.append(f"  {kind}: buildKindLookup({_ts_quote(kind)}),")
    lines.extend(
        [
            "};",
            "",
            "/** Resolve an accepted id spelling (canonical id, bare slug, display name or alias) to its manifest key. */",
            "export function resolveGameIconKey(kind: IconKind, id: string | null | undefined): string | null {",
            "  if (!id) return null;",
            "  const map = GAME_ICONS[kind];",
            "  if (!map) return null;",
            "  const raw = String(id).trim();",
            "  if (!raw) return null;",
            "  if (Object.prototype.hasOwnProperty.call(map, raw)) return raw;",
            "  const lookup = KIND_LOOKUPS[kind];",
            "  if (!lookup) return null;",
            "  const candidates = [raw, stripIconPrefix(raw)];",
            "  for (const candidate of candidates) {",
            "    const slug = slugifyIconId(candidate);",
            "    if (slug) {",
            "      const hit = lookup.bySlug.get(slug);",
            "      if (hit) return hit;",
            "    }",
            "  }",
            "  for (const candidate of candidates) {",
            "    const compact = compactIconId(candidate);",
            "    if (compact) {",
            "      const hit = lookup.byCompact.get(compact);",
            "      if (hit) return hit;",
            "    }",
            "  }",
            "  return null;",
            "}",
            "",
            "/** Relative asset path under public/, e.g. \"sprites/icons/statuses/burning.png\". */",
            "export function resolveGameIcon(kind: IconKind, id: string | null | undefined): string | null {",
            "  const key = resolveGameIconKey(kind, id);",
            "  if (!key) return null;",
            "  return GAME_ICONS[kind][key] ?? null;",
            "}",
            "",
            "export function hasGameIcon(kind: IconKind, id: string | null | undefined): boolean {",
            "  return resolveGameIconKey(kind, id) !== null;",
            "}",
            "",
            "/** BASE_URL-aware URL for an <img src>; returns null when the icon does not exist. */",
            "export function gameIconUrl(kind: IconKind, id: string | null | undefined): string | null {",
            "  const relative = resolveGameIcon(kind, id);",
            "  if (!relative) return null;",
            "  const base = import.meta.env?.BASE_URL ?? './';",
            "  const prefix = base.endsWith('/') ? base : `${base}/`;",
            "  return `${prefix}${relative.replace(/^\\/+/, '')}`;",
            "}",
            "",
        ]
    )
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Extraction + manifest writing
# ---------------------------------------------------------------------------


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def extract_assets(game_dir: str | os.PathLike[str] | None = None, quiet: bool = False) -> dict:
    game_path = find_game_dir(game_dir)
    data_win = game_path / DATA_WIN_NAME
    if not data_win.is_file():
        raise FileNotFoundError(
            f"Could not find {data_win}. Set {GAME_DIR_ENV} to the Siralim Ultimate install directory."
        )

    targets, aliases = build_targets()
    wanted_sprites = [t.sprite for t in targets]
    data_size = data_win.stat().st_size
    data_sha = sha256_file(data_win)

    entries: list[dict] = []
    with open(data_win, "rb") as handle:
        with mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as mm:
            index = read_game_index(mm, wanted_sprites)
            sprites = index.sprites
            page_cache: dict[int, tuple[int, int, bytes]] = {}
            for target in targets:
                info = sprites[target.sprite]
                expected_size = EXPECTED_KIND_SIZES[target.kind]
                if (info.width, info.height) != (expected_size, expected_size):
                    raise ValueError(
                        f"{target.kind} icon {target.id}: sprite {target.sprite} is "
                        f"{info.width}x{info.height}, expected {expected_size}x{expected_size}"
                    )
                if info.frames != EXPECTED_KIND_FRAMES[target.kind]:
                    raise ValueError(
                        f"{target.kind} icon {target.id}: sprite {target.sprite} has {info.frames} frames, "
                        f"expected {EXPECTED_KIND_FRAMES[target.kind]}"
                    )
                png, meta = extract_icon_png(index, sprites, page_cache, target.sprite, frame=0)
                digest = hashlib.sha256(png).hexdigest()
                rel_path = f"sprites/icons/{KIND_DIRS[target.kind]}/{target.slug}.png"
                entries.append(
                    {
                        "kind": target.kind,
                        "id": target.id,
                        "slug": target.slug,
                        "path": rel_path,
                        "sprite": target.sprite,
                        "canonical": target.canonical,
                        "width": meta["width"],
                        "height": meta["height"],
                        "frames": meta["frames"],
                        "page": meta["page"],
                        "source": meta["source"],
                        "bytes": len(png),
                        "sha256": digest,
                        "_png": png,
                    }
                )

    # Write PNGs and remove stale PNGs from our owned directories.
    for kind in KINDS:
        (ICON_DIR / KIND_DIRS[kind]).mkdir(parents=True, exist_ok=True)
    expected_by_dir: dict[str, set[str]] = {KIND_DIRS[k]: set() for k in KINDS}
    for entry in entries:
        dir_name = KIND_DIRS[entry["kind"]]
        expected_by_dir[dir_name].add(Path(entry["path"]).name)
        destination = PUBLIC_DIR / entry["path"]
        destination.write_bytes(entry.pop("_png"))
    for kind in KINDS:
        dir_name = KIND_DIRS[kind]
        folder = ICON_DIR / dir_name
        for stale in folder.glob("*.png"):
            if stale.name not in expected_by_dir[dir_name]:
                stale.unlink()

    counts = {kind: 0 for kind in KINDS}
    sizes = {kind: 0 for kind in KINDS}
    for entry in entries:
        counts[entry["kind"]] += 1
        sizes[entry["kind"]] += entry["bytes"]

    manifest = {
        "schemaVersion": 1,
        "generator": "pipeline/extract_icons.py",
        "source": {
            "game": "Siralim Ultimate",
            "steamBuild": STEAM_BUILD,
            "file": DATA_WIN_NAME,
            "size": data_size,
            "sha256": data_sha,
        },
        "counts": counts,
        "total": len(entries),
        "totalBytes": sum(entry["bytes"] for entry in entries),
        "aliases": aliases,
        "icons": entries,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    TS_PATH.write_text(generate_game_icons_ts(manifest), encoding="utf-8")

    if not quiet:
        print(
            f"Extracted {manifest['total']} icons ({manifest['totalBytes']:,} bytes) from {data_win}"
        )
        for kind in KINDS:
            print(f"  {kind:<8s} {counts[kind]:>3d} icons  {sizes[kind]:>7,d} bytes  -> public/sprites/icons/{KIND_DIRS[kind]}/")
        print(f"Manifest: public/sprites/icons/manifest.json")
        print(f"TypeScript manifest: src/lib/gameIcons.ts")
    return manifest


# ---------------------------------------------------------------------------
# Verification (--check)
# ---------------------------------------------------------------------------


def check_assets() -> list[str]:
    errors: list[str] = []
    if not MANIFEST_PATH.is_file():
        return [f"Missing manifest: {MANIFEST_PATH}"]
    try:
        manifest = _read_json(MANIFEST_PATH)
    except Exception as exc:  # noqa: BLE001
        return [f"Unreadable manifest.json: {exc}"]

    try:
        targets, aliases = build_targets()
    except Exception as exc:  # noqa: BLE001
        return [f"Canonical target mapping failed: {exc}"]

    icons = manifest.get("icons")
    if not isinstance(icons, list):
        return ["manifest.json has no icons list"]

    counts = {kind: 0 for kind in KINDS}
    sizes = {kind: 0 for kind in KINDS}
    expected_ids = {kind: set() for kind in KINDS}
    expected_paths: set[str] = set()
    for target in targets:
        expected_ids[target.kind].add(target.id)
        expected_paths.add(f"sprites/icons/{KIND_DIRS[target.kind]}/{target.slug}.png")

    seen_ids: set[tuple[str, str]] = set()
    seen_paths: set[str] = set()
    seen_sprites: set[str] = set()
    for entry in icons:
        kind = entry.get("kind")
        icon_id = entry.get("id")
        slug = entry.get("slug")
        rel_path = entry.get("path")
        if kind not in KIND_DIRS:
            errors.append(f"Unknown icon kind: {kind!r}")
            continue
        if (kind, icon_id) in seen_ids:
            errors.append(f"Duplicate icon id: {kind}:{icon_id}")
        seen_ids.add((kind, icon_id))
        if rel_path in seen_paths:
            errors.append(f"Duplicate icon path: {rel_path}")
        seen_paths.add(rel_path)
        if entry.get("sprite") in seen_sprites:
            errors.append(f"Duplicate sprite mapping: {entry.get('sprite')}")
        seen_sprites.add(entry.get("sprite"))
        expected_rel = f"sprites/icons/{KIND_DIRS[kind]}/{slug}.png"
        if rel_path != expected_rel:
            errors.append(f"Path mismatch for {kind}:{icon_id}: {rel_path} != {expected_rel}")
        file_path = PUBLIC_DIR / str(rel_path)
        if not file_path.is_file():
            errors.append(f"Missing icon file: {rel_path}")
            continue
        data = file_path.read_bytes()
        if len(data) != entry.get("bytes"):
            errors.append(f"Byte size mismatch for {rel_path}")
        if hashlib.sha256(data).hexdigest() != entry.get("sha256"):
            errors.append(f"SHA-256 mismatch for {rel_path}")
        try:
            width, height = png_dimensions(data)
        except ValueError as exc:
            errors.append(f"Invalid PNG {rel_path}: {exc}")
            continue
        if (width, height) != (entry.get("width"), entry.get("height")):
            errors.append(f"PNG dimensions mismatch for {rel_path}")
        expected_size = EXPECTED_KIND_SIZES[kind]
        if (width, height) != (expected_size, expected_size):
            errors.append(f"Unexpected icon size for {rel_path}: {width}x{height}")
        counts[kind] += 1
        sizes[kind] += len(data)

    # Coverage against canonical data.
    for kind in KINDS:
        actual = {entry.get("id") for entry in icons if entry.get("kind") == kind}
        missing = sorted(expected_ids[kind] - actual)
        extra = sorted(actual - expected_ids[kind])
        if missing:
            errors.append(f"Missing canonical {kind} icons: {', '.join(missing)}")
        if extra:
            errors.append(f"Unexpected {kind} icons: {', '.join(extra)}")
    if manifest.get("counts") != counts:
        errors.append(f"Manifest counts mismatch: {manifest.get('counts')} != {counts}")
    if manifest.get("total") != len(icons):
        errors.append(f"Manifest total mismatch: {manifest.get('total')} != {len(icons)}")
    if manifest.get("totalBytes") != sum(sizes.values()):
        errors.append("Manifest totalBytes mismatch")
    if manifest.get("aliases") != aliases:
        errors.append("Manifest aliases do not match canonical alias mapping")

    # Stale files.
    if ICON_DIR.is_dir():
        disk_paths = {
            f"sprites/icons/{p.relative_to(ICON_DIR).as_posix()}" for p in ICON_DIR.rglob("*.png")
        }
        for extra in sorted(disk_paths - expected_paths):
            errors.append(f"Stale/unlisted PNG on disk: {extra}")

    # Generated TypeScript manifest must be in sync.
    if not TS_PATH.is_file():
        errors.append(f"Missing generated manifest: {TS_PATH}")
    else:
        expected_ts = generate_game_icons_ts(manifest)
        actual_ts = TS_PATH.read_text(encoding="utf-8")
        if actual_ts != expected_ts:
            errors.append("src/lib/gameIcons.ts is out of date; rerun pipeline/extract_icons.py")

    if not errors:
        print(
            f"OK: {manifest.get('total', len(icons))} icons, {sum(sizes.values()):,} bytes "
            f"({', '.join(f'{kind}={counts[kind]}' for kind in KINDS)})"
        )
    else:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Extract Siralim Ultimate in-game icons from data.win")
    parser.add_argument("--check", action="store_true", help="Verify committed PNGs, manifest and gameIcons.ts")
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
