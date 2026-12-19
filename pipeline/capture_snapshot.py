"""Capture the English gameplay strings from the locally installed Siralim Ultimate build.

This is the only script that reads the game installation. Everything downstream reads the
committed snapshot under data/snapshots/<snapshot>/ so builds are reproducible and cached.
"""
from __future__ import annotations

import csv
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SNAPSHOT = ROOT / "data" / "snapshots" / "2026-12-19"
DEFAULT_GAME_DIR = Path(r"C:\Program Files (x86)\Steam\steamapps\common\Siralim Ultimate")
TABLES = [
    "creatures", "traits", "spells", "perks", "cards", "projects",
    "items", "codex", "masters", "bosses", "ui", "misc",
]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    game_dir = Path(os.environ.get("SIRALIM_GAME_DIR", str(DEFAULT_GAME_DIR)))
    loc = game_dir / "localization"
    if not loc.exists():
        print(f"Localization directory not found: {loc}", file=sys.stderr)
        return 1
    out_dir = SNAPSHOT / "game"
    out_dir.mkdir(parents=True, exist_ok=True)
    meta = {
        "capturedAt": datetime.now(timezone.utc).isoformat(),
        "gameDir": str(game_dir),
        "snapshot": SNAPSHOT.name,
        "tables": {},
    }
    appmanifest = game_dir.parent.parent / "appmanifest_1289810.acf"
    if appmanifest.exists():
        for line in appmanifest.read_text(encoding="utf-8", errors="ignore").splitlines():
            s = line.strip()
            if s.startswith('"buildid"'):
                meta["steamBuildId"] = s.split('"')[3]
            if s.startswith('"LastUpdated"'):
                meta["steamLastUpdated"] = s.split('"')[3]
    total = 0
    for table in TABLES:
        path = loc / f"{table}.csv"
        if not path.exists():
            print(f"  skip (missing): {table}.csv")
            continue
        entries: dict[str, dict[str, str]] = {}
        with path.open("r", encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh)
            for row in reader:
                tag = (row.get("Tag") or "").strip()
                if not tag:
                    continue
                entries[tag] = {
                    "english": (row.get("English") or "").strip(),
                    "notes": (row.get("Notes") or "").strip(),
                }
        (out_dir / f"{table}.json").write_text(
            json.dumps(entries, ensure_ascii=False), encoding="utf-8"
        )
        meta["tables"][table] = {
            "entries": len(entries),
            "sourceSha256": sha256(path),
            "sourceBytes": path.stat().st_size,
        }
        total += len(entries)
    meta["totalEntries"] = total
    (out_dir / "_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Captured {len(meta['tables'])} tables, {total} English entries -> {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
