"""Generate PWA icons with no third-party dependencies (stdlib PNG writer)."""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"


def write_png(path: Path, w: int, h: int, pixels: list[tuple[int, int, int, int]]):
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            raw.extend(pixels[y * w + x])

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def blend(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(int(round(a[i] * (1 - t) + b[i] * t)) for i in range(4))


def seg_dist(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    l2 = vx * vx + vy * vy
    t = max(0.0, min(1.0, (wx * vx + wy * vy) / l2)) if l2 else 0.0
    cx, cy = ax + vx * t, ay + vy * t
    return math.hypot(px - cx, py - cy)


def make_icon(size: int, path: Path):
    S = size
    px = [(0, 0, 0, 0)] * (S * S)
    def aa_inside(dist, width):
        return max(0.0, min(1.0, (width - dist) + 0.5))
    # normalized helper
    def P(x, y):
        return x * S / 64.0, y * S / 64.0
    bg1 = (41, 34, 53, 255); bg2 = (12, 10, 17, 255)
    gold = (201, 170, 112, 255); gold2 = (231, 205, 153, 255)
    for y in range(S):
        for x in range(S):
            nx, ny = (x + 0.5) / S * 64, (y + 0.5) / S * 64
            # rounded square mask
            r = 14.0
            dx = max(r + 0.5 - nx, 0, nx - (64 - r - 0.5))
            dy = max(r + 0.5 - ny, 0, ny - (64 - r - 0.5))
            dcorner = math.hypot(dx, dy) - r + 0.5
            inside = max(0.0, min(1.0, 0.5 - dcorner))
            if inside <= 0:
                continue
            # radial gradient
            d = math.hypot(nx - 22, ny - 16) / 70
            col = blend(bg1, bg2, min(1.0, d))
            a = inside
            # outer border line
            border = aa_inside(abs(dcorner + 1.6), 0.9)
            if border > 0:
                col = blend(col, (*gold[:3], 255), border * 0.5 * inside)
            # hexagon (pointy)
            R = 22.0
            def hex_dist(scale_R):
                # distance to hexagon edges for pointy-top hex centered 32,32
                pts = [(32 + scale_R * math.cos(math.radians(a)), 32 + scale_R * math.sin(math.radians(a))) for a in (-90, -30, 30, 90, 150, 210, 270)]
                md = 1e9
                for i in range(6):
                    md = min(md, seg_dist(nx, ny, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]))
                return md
            h1 = max(0.0, min(1.0, 0.85 - hex_dist(22.5)))
            if h1 > 0:
                col = blend(col, (*gold[:3], 255), h1 * 0.95 * inside)
            h2 = max(0.0, min(1.0, 0.8 - hex_dist(15.5)))
            if h2 > 0:
                col = blend(col, (*gold[:3], 255), h2 * 0.38 * inside)
            # stylized S stroke inside
            st = 1e9
            # S as two arcs approximated by polylines
            top = [(38.5, 20.0), (33.0, 18.4), (27.5, 20.2), (26.0, 24.4), (28.6, 28.2), (35.2, 30.8), (38.6, 35.5), (36.6, 40.6), (31.4, 42.5), (25.4, 40.5)]
            bot = [(21.8, 46.0), (42.2, 46.0)]
            for i in range(len(top) - 1):
                st = min(st, seg_dist(nx, ny, *top[i], *top[i + 1]))
            for i in range(len(bot) - 1):
                st = min(st, seg_dist(nx, ny, *bot[i], *bot[i + 1]))
            sline = max(0.0, min(1.0, 1.55 - st))
            if sline > 0:
                col = blend(col, (*gold2[:3], 255), sline * inside)
            # subtle inner glow
            glow = max(0.0, 1 - math.hypot(nx - 32, ny - 32) / 44) * 0.05
            col = (min(255, int(col[0] + 201 * glow)), min(255, int(col[1] + 170 * glow)), min(255, int(col[2] + 112 * glow)), 255)
            px[y * S + x] = (col[0], col[1], col[2], int(col[3] * inside))
    write_png(path, S, S, px)


if __name__ == "__main__":
    make_icon(192, PUBLIC / "icon-192.png")
    make_icon(512, PUBLIC / "icon-512.png")
    print("icons written")
