"""Minimal dependency-free .xlsx reader (shared strings + inline strings)."""
from __future__ import annotations

import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
RNS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def read_xlsx(path: str | Path) -> dict[str, list[dict[str, str]]]:
    """Return {sheet_name: [row_dict_by_column_letter, ...]}."""
    z = zipfile.ZipFile(path)
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    relmap = {r.attrib["Id"]: r.attrib["Target"] for r in rels}
    shared: list[str] = []
    if "xl/sharedStrings.xml" in z.namelist():
        ss = ET.fromstring(z.read("xl/sharedStrings.xml"))
        for si in ss.findall(NS + "si"):
            shared.append("".join(t.text or "" for t in si.iter(NS + "t")))
    out: dict[str, list[dict[str, str]]] = {}
    for sh in wb.find(NS + "sheets"):
        name = sh.attrib["name"]
        target = relmap[sh.attrib[RNS + "id"]]
        if not target.startswith("xl/"):
            target = "xl/" + target.lstrip("/")
        root = ET.fromstring(z.read(target))
        rows: list[dict[str, str]] = []
        for row in root.iter(NS + "row"):
            cells: dict[str, str] = {}
            for c in row.findall(NS + "c"):
                col = re.match(r"[A-Z]+", c.attrib["r"]).group(0)
                t = c.attrib.get("t")
                v = c.find(NS + "v")
                if t == "inlineStr":
                    isel = c.find(NS + "is")
                    val = "".join(x.text or "" for x in isel.iter(NS + "t")) if isel is not None else ""
                elif v is None:
                    val = ""
                elif t == "s":
                    val = shared[int(v.text)]
                else:
                    val = v.text or ""
                cells[col] = val
            if cells:
                rows.append(cells)
        out[name] = rows
    return out


def rows_to_dicts(rows: list[dict[str, str]], header_row: int = 0, cols: int | None = None) -> list[dict[str, str]]:
    header = rows[header_row]
    letters = sorted(header.keys()) if cols is None else [chr(65 + i) for i in range(cols)]
    names = [header.get(l, "").strip() for l in letters]
    out = []
    for row in rows[header_row + 1:]:
        d = {names[i]: (row.get(letters[i], "") or "").strip() for i in range(len(letters)) if names[i]}
        if any(d.values()):
            out.append(d)
    return out
