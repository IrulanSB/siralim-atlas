"""Build public/data/communityBuilds.json — the real community build library.

Reads:
  data/community/community-builds.json   metadata for every community build (directory + harvested pages)
  data/community/decoded-builds.json     compact decode of each build's Siralim Planner link
  public/data/*.json                     Atlas catalogs (ids, names, specs)

Every build keeps only what its Siralim Planner link actually encodes: specialization, 6 creatures with
their innate + fused traits + Artifact trait, Nether Stone traits, Anointments and Relics. The planner format
does not store artifact types/tiers/materials, Spell Gems, cards, scrolls or specialization perks, so those stay
empty and are flagged in `extras.missing`.
"""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
COMMUNITY = ROOT / "data" / "community"

DIRECTORY_URL = "https://gamerofpassion.com/siralim-ultimate-build-directory"
DIRECTORY_LABEL = "Gamer of Passion - Siralim Ultimate Community Build Directory"
PLANNER_URL = "https://berated-bert.github.io/siralim-planner/"

STAGE_LABELS = {
    "story": "Story · RD 1–64",
    "post-story": "Post-story · RD 65+",
    "gotg": "Gate of the Gods · RD 240+",
    "guilds": "Guilds · RD 415+",
}
STAGE_ORDER = {"story": 0, "post-story": 1, "gotg": 2, "guilds": 3, "unknown": 4}
CONFIDENCE = {
    "high": ("2.0", "2.0 era · high confidence"),
    "medium": ("2.0-era", "2.0 beta era · medium confidence"),
    "low": ("legacy", "Pre-2.0 era · older link (still decodes in the 2.0 planner)"),
}


def stage_label_for(meta: dict, dec: dict) -> str:
    stage = (meta.get("stage") or "unknown").strip()
    rd = meta.get("rd")
    suffix = f" · mentioned RD {rd}" if rd not in (None, "") else ""
    if meta.get("sourceKind") == "directory":
        lbl = meta.get("stageLabel") or STAGE_LABELS.get(stage, stage)
        return lbl.replace(" ? ", " → ").replace("?", "→") if "?" in lbl else lbl
    if stage == "story":
        return "Story era (inferred from post)" + suffix
    if stage == "guilds":
        return "Late game (inferred from post)" + suffix
    return "Stage not stated" + suffix


def load(name: str):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def norm_key(s: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


def plain(html: str | None) -> str:
    if not html:
        return ""
    text = re.sub(r"</(p|li|h\d)>", "\n", html)
    text = re.sub(r"<br\s*/?>", "\n", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("&nbsp;", " ").replace("&amp;", "&").replace("&#39;", "'").replace("&quot;", '"')
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text)
    return text.strip()


def split_creatures(text: str | None) -> list[str]:
    if not text:
        return []
    return [c.strip() for c in re.split(r",", text) if c.strip()]


def main() -> int:
    creatures = load("creatures")
    traits = load("traits")
    spells = load("spells")
    specs = load("specs")
    perks = load("perks")
    relics = load("relics")
    meta = load("meta")

    creature_ids = {c["id"] for c in creatures}
    trait_ids = {t["id"] for t in traits}
    spell_ids = {s["id"] for s in spells}
    perk_by_id = {p["id"]: p for p in perks}
    relic_ids = {r["id"] for r in relics}
    spec_by_name = {s["name"]: s for s in specs}
    creature_by_name = {norm_key(c["name"]): c for c in creatures}

    raw_meta = json.loads((COMMUNITY / "community-builds.json").read_text(encoding="utf-8"))
    raw_dec = json.loads((COMMUNITY / "decoded-builds.json").read_text(encoding="utf-8"))
    decoded_by_id = {d["id"]: d for d in raw_dec}
    # friendlier source names from the harvest (if present)
    sources_extra = {}
    extra_src_path = COMMUNITY / "harvest-sources.json"
    if extra_src_path.exists():
        sources_extra = {x["url"]: x for x in json.loads(extra_src_path.read_text(encoding="utf-8"))}

    # Disambiguate identical display names (common for Reddit/Steam thread excerpts).
    name_counts: dict[str, int] = {}
    for m in raw_meta:
        name_counts[m["name"]] = name_counts.get(m["name"], 0) + 1
    seen_names: set[str] = set()

    out = []
    missing_meta = []
    for m in raw_meta:
        dec = decoded_by_id.get(m["id"])
        if not dec:
            missing_meta.append(m["id"])
            continue
        slug = m["id"]
        display_name = m["name"]
        if name_counts.get(display_name, 0) > 1 or display_name in seen_names:
            byline = f"{m.get('credit') or m.get('author') or 'unknown'}"
            candidate = f"{display_name} — {byline}"
            if candidate in seen_names:
                candidate = f"{display_name} — {byline} ({slug})"
            display_name = candidate
        seen_names.add(display_name)
        m = {**m, "name": display_name}
        # --- specialization ---
        spec_name = None
        if dec.get("spec") and dec["spec"].get("name"):
            spec_name = dec["spec"]["name"]
        elif m.get("spec") and m["spec"] not in ("Any specialization", "Any", "", "unspecified"):
            spec_name = m["spec"]
            if spec_name not in spec_by_name:
                spec_name = None
        spec = spec_by_name.get(spec_name) if spec_name else None
        if spec is None:
            spec_name = None
        spec_id = spec["id"] if spec else None

        # --- party ---
        party = []
        relic_plans = []
        uses_new_2_0 = bool(spec and spec.get("isNew2_0"))
        fusion_count = 0
        for i in range(6):
            dp = dec["party"][i] if i < len(dec.get("party", [])) else {}
            primary = dp.get("primary") or None
            fusion = dp.get("fusion") or None
            art_trait = dp.get("artifactTrait") or None
            nether = dp.get("netherStoneTraits") or []
            relic = dp.get("relic") or None

            creature_id = (primary or {}).get("creatureId")
            if creature_id not in creature_ids:
                # fall back to name lookup
                c = creature_by_name.get(norm_key((primary or {}).get("name")))
                creature_id = c["id"] if c else None
            fusion_id = (fusion or {}).get("creatureId")
            if fusion_id not in creature_ids:
                c = creature_by_name.get(norm_key((fusion or {}).get("name")))
                fusion_id = c["id"] if c else None
            art_trait_id = (art_trait or {}).get("traitId")
            if art_trait_id not in trait_ids:
                art_trait_id = None
            nether_ids = []
            for n in (nether + [None, None, None])[:3]:
                tid = (n or {}).get("traitId") if isinstance(n, dict) else None
                nether_ids.append(tid if tid in trait_ids else None)
            has_nether = any(nether_ids)
            if creature_id and creature_id not in creature_ids:
                creature_id = None
            if fusion_id and fusion_id not in creature_ids:
                fusion_id = None
            if fusion_id and not creature_id:
                fusion_id = None
            if fusion_id:
                fusion_count += 1
            for cid in (creature_id, fusion_id):
                if cid:
                    cr = next((c for c in creatures if c["id"] == cid), None)
                    if cr and cr.get("isNew2_0"):
                        uses_new_2_0 = True
            if relic:
                rid = relic.get("relicId")
                if rid not in relic_ids:
                    rid = None
                if rid:
                    relic_plans.append({
                        "id": f"crelic-{slug}-{i + 1}",
                        "relicId": rid,
                        "bearer": i,
                        "rank": 1,
                    })
            notes = []
            if art_trait:
                notes.append(
                    f"Artifact Trait from the planner link: {art_trait.get('traitName') or art_trait.get('name')}. "
                    "Artifact type, tier and other slots are not encoded — choose them in the workbench."
                )
            if has_nether:
                notes.append("Nether Stone target traits from the planner link (random roll; needs the Nether Slot).")
            if fusion:
                notes.append(f"Fusion: {fusion.get('name')} ({fusion.get('traitName')}).")
            # Minimum legal Artifact plan for what the planner link gives us: trait slot needs tier 15,
            # a Nether Stone needs tier 50 + the extra upgrade. Types and everything else stay empty (flagged in Checks).
            if has_nether:
                art_tier, art_extra = 50, True
            elif art_trait_id:
                art_tier, art_extra = 15, False
            else:
                art_tier, art_extra = 1, False
            party.append({
                "id": f"cslot-{slug}-{i + 1}",
                "creatureId": creature_id,
                "fusionId": fusion_id,
                "artifact": {
                    "typeId": None,
                    "tier": art_tier,
                    "extraUpgrade": art_extra,
                    "statSlots": [None, None, None],
                    "trickSlots": [None, None],
                    "spellSlotId": None,
                },
                "artifactTraitId": art_trait_id,
                "nether": {
                    "enabled": bool(has_nether),
                    "rarity": 0,
                    "traitIds": nether_ids,
                    "spellIds": [None, None, None],
                    "extraGemSlots": 0,
                    "note": (
                        "Nether Stone trait targets from the planner link. Nether Stones roll randomly; rarity and spell slots are not encoded."
                        if has_nether else ""
                    ),
                },
                "gems": [
                    {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
                    {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
                    {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
                ],
                "notes": " ".join(notes),
            })

        # --- anointments (base cap is 5; older links sometimes encode more than 2.0 allows) ---
        decoded_anoints = dec.get("anointments", [])
        anointments: list[str] = []
        for a in decoded_anoints:
            pid = a.get("perkId")
            if pid in perk_by_id and perk_by_id[pid].get("anointmentEligible"):
                if pid not in anointments:
                    anointments.append(pid)
        capped_anointments = len(anointments) > 5
        if capped_anointments:
            anointments = anointments[:5]

        # --- confidence / era flag (date-based for harvested posts, directory-based for the 16 listed builds) ---
        has_anointments = bool(dec.get("anointments"))
        conf_in = (m.get("isNew2_0Confidence") or ("high" if has_anointments else "medium")).lower()
        confidence, confidence_label = CONFIDENCE.get(conf_in, CONFIDENCE["low"])

        stage = (m.get("stage") or "unknown").strip()
        rd = m.get("rd")
        try:
            rd = int(rd) if rd is not None and str(rd).strip() != "" else None
        except ValueError:
            rd = None
        stage_label = stage_label_for(m, dec)

        desc = plain(m.get("desc") or m.get("description") or "")
        setup = plain(m.get("setup") or "")
        mandatory = plain(m.get("mandatory") or "")
        gate = plain(m.get("gate") or "")
        weakness = plain(m.get("weakness") or "")
        author = (m.get("credit") or m.get("author") or "Unknown author").strip()
        planner_url = m.get("link") or m.get("plannerUrl") or ""
        source_url = m.get("sourceUrl") or DIRECTORY_URL
        source_label = m.get("sourceLabel") or DIRECTORY_LABEL

        build_name = f"{spec_name or 'Any spec'} — {m['name']}"
        has_artifacts = any(p["artifact"]["tier"] > 1 for p in party)
        has_gems = any(g["spellId"] for p in party for g in p["gems"])
        has_perks = False
        missing = []
        if not has_artifacts and not any(p["artifactTraitId"] for p in party):
            missing.append("Artifacts")
        if not has_gems:
            missing.append("Spell Gems")
        missing.append("Specialization perks")
        missing.append("Cards")
        notes_parts = []
        if capped_anointments:
            notes_parts.append("This older planner link lists more Anointments than the 2.0 base cap of 5; only the first five are kept — swap them in the workbench.")
        notes_parts.append(f"Community build by {author} ({source_label}).")
        notes_parts.append(f"{stage_label}" + (f" · tested at Realm Depth {rd}" if rd is not None else "") + f" · {confidence_label}.")
        if mandatory:
            notes_parts.append(f"Mandatory: {mandatory}")
        notes_parts.append(
            "Source: the Siralim Planner link encodes the specialization, creatures + fusions + traits, Nether traits, "
            "Anointments and Relics only. Artifact types/tiers/materials, Spell Gems, cards, scrolls and specialization "
            "perks are not in the link — fill them in the workbench and read the author's guide for those details."
        )
        notes_parts.append(f"Planner link: {planner_url}")
        notes = " ".join(notes_parts)

        build = {
            "id": f"community-{slug}",
            "name": build_name,
            "createdAt": "2026-12-19T00:00:00.000Z",
            "updatedAt": "2026-12-19T00:00:00.000Z",
            "dataVersion": meta.get("snapshot", "2026-12-19"),
            "notes": notes,
            "specializationId": spec_id,
            "party": party,
            "perkRanks": {},
            "anointments": anointments,
            "ascensionAllSpecs": False,
            "relics": relic_plans,
            "cardTargets": {},
            "guildTargets": {},
        }

        out.append({
            "id": f"community:{slug}",
            "slug": slug,
            "name": m["name"],
            "buildName": build_name,
            "specName": spec_name,
            "specId": spec_id,
            "anySpec": spec_name is None,
            "author": author,
            "credit": author,
            "stage": stage,
            "stageLabel": stage_label,
            "rd": rd,
            "experimental": bool(m.get("experimental")),
            "confidence": confidence,
            "confidenceLabel": confidence_label,
            "description": desc,
            "mandatory": mandatory,
            "gate": gate,
            "weakness": weakness,
            "setup": setup,
            "anointNotes": plain(m.get("anoint") or ""),
            "relicNotes": plain(m.get("relics") or ""),
            "creaturesText": m.get("creatures") or "",
            "sourceLabel": source_label,
            "sourceUrl": source_url,
            "plannerUrl": planner_url,
            "directoryUrl": DIRECTORY_URL,
            "provenanceNote": m.get("harvestNotes") or ("Gamer of Passion Community Build Directory (updated Nov 2026)" if m.get("sourceKind") == "directory" else ""),
            "build": build,
            "extras": {
                "fusionCount": fusion_count,
                "anointmentCount": len(anointments),
                "relicCount": len(relic_plans),
                "netherTraitCount": sum(1 for p in party for t in p["nether"]["traitIds"] if t),
                "artifactTraitCount": sum(1 for p in party if p["artifactTraitId"]),
                "creatureCount": sum(1 for p in party if p["creatureId"]),
                "missing": missing,
            },
        })

    out.sort(key=lambda b: (
        (b["specName"] or "zzz"), STAGE_ORDER.get(b["stage"], 9),
        {"2.0": 0, "2.0-era": 1, "legacy": 2}.get(b["confidence"], 3), b["name"].lower(),
    ))
    payload = {
        "meta": {
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "count": len(out),
            "planner": PLANNER_URL,
            "directory": DIRECTORY_URL,
            "note": "Decoded from public Siralim Planner links. Fields the planner link does not encode stay empty on purpose.",
        },
        "builds": out,
    }
    (DATA / "communityBuilds.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"community builds written: {len(out)}")
    if missing_meta:
        print("missing decode for:", missing_meta, file=sys.stderr)
    from collections import Counter
    print("  confidence:", dict(Counter(b["confidence"] for b in out)), "| stages:", dict(Counter(b["stage"] for b in out)))
    for b in out[:3]:
        e = b["extras"]
        print(f"  {b['slug'][:44]:44} | {b['specName'] or 'Any':12} | {b['stage']:10} | RD {str(b['rd']):4} | {b['confidence']:8} | creatures {e['creatureCount']} fusions {e['fusionCount']} traits {e['artifactTraitCount']} anoints {e['anointmentCount']} relics {e['relicCount']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
