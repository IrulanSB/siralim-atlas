"""Build public/data/scenarios.json from the curated scenario source.

Reads (offline only):
  data/curated/scenarios.json     curated scenario metadata, wiki-sourced team/trait tables, profiles
  public/data/creatures.json      real creature IDs, base stats and realm acquisition claims
  public/data/traits.json         real trait IDs (for validation of team/provenance references)
  public/data/materials.json      real material IDs (Nether Boss trait materials)
  public/data/spells.json         real spell IDs (validation of optional gems and Avatar ultimates)
  public/data/gemProps.json       real Spell Gem property IDs
  public/data/reference.json      god -> realm mapping, Avatar table and realm Roaming metadata
  public/data/meta.json           snapshot / ruleset / game build id

Writes:
  public/data/scenarios.json      the scenario library shard
  public/data/meta.json           updates counts.scenarios, coverage.scenarios, snapshotNotes.scenarios and scenario gaps

What is generated:
  - realm: 5 derived roster samples for documented 6-of-race realm object encounters + 111 deterministic representative packs
           from documented realm Roaming-race creatures (3-4 depths per realm) + 180 labeled proxy depth packs filling RD 100-239
           (real data-backed creatures in synthetic rosters, proxy=true)
  - story: 21 profile-only story boss profiles (no waves; documented JP mechanics recorded where known)
  - nether: 35 Nether Bosses x 3 tiers = 105 profile-only profiles (no waves; class/race, trait tiers,
           trait materials, fixed-team notes and strategy recorded) + 105 labeled proxy Nether Boss templates
           (real-creature class/race proxy rosters, proxy=true)
  - gate: 30 gods x 10 difficulties = 300 Avatar-backed template scenarios (enemy 1 uses the summonable Avatar's
          stats/class/ultimate spell as a clearly labelled template; enemies 2-6 are a representative draw from the
          realm's documented Roaming-race companion pool; Gate challenge traits are attached to the god enemy and the global 65% indirect damage
          reduction is applied in simulation; parser coverage reports trait gaps)
  - master: 156 Rodian Creature Master teams (legacy wiki table -> confidence 'template'; canonical personal names
           from installed 2.0 strings; 33 teams intentionally repeat creature IDs; guest/duplicate/mastery metadata)
  - falsegod: 10 profile-only False God profiles (no waves; six documented body parts + per-boss mechanics)
           + 10 labeled proxy False God templates (six real creatures mapped to documented body-part names, proxy=true)
"""
from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
CURATED = ROOT / "data" / "curated" / "scenarios.json"

WIKI_BASE = "https://siralimultimate.wiki.gg/wiki/"
GATE_ENEMY_LEVELS = {1: 100, 2: 150, 3: 200, 4: 250, 5: 300, 6: 400, 7: 500, 8: 700, 9: 1000, 10: 1500}
CATEGORY_ORDER = ["realm", "story", "nether", "gate", "master", "falsegod"]
GATE_LABEL = "Gate god — Avatar-backed template"
PROXY_BOSS_MULTIPLIERS = "health x25, attack x1.25, intelligence x1.25, defense x1.15, speed x0.9"
GATE_INDIRECT_DR_PCT = 65
EXCLUDED_REALM_FAMILIES = {"dumpling", "exotic"}
RACE_CHANGE_TRAIT_RE = re.compile(r"race becomes|race is always", re.I)
# New labeled proxy coverage (RD 100-239 proxy realm packs + Nether/False God proxy templates).
REALM_PROXY_DEPTHS = [100, 125, 150, 175, 200, 225]
PROXY_BOSS_BASIS_NOTE = (
    f"The core boss enemy is marked isBoss=true so the engine applies benchmark boss multipliers ({PROXY_BOSS_MULTIPLIERS}); "
    "those multipliers are modeling assumptions, not game-published numbers."
)


def load(name: str):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def save(name: str, obj) -> None:
    (DATA / f"{name}.json").write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (s or "").lower()).strip("-")


def stable_digest(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def creature_has_realm_claim(c: dict, realm: str) -> bool:
    return any(a.get("kind") == "realm" and a.get("location") == realm for a in c.get("acquisition", []))


def norm_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower().replace("\u2019", "'"))


def realm_pool(creatures: list[dict], realm: str, realm_meta: dict | None = None,
               max_depth: int | None = None, roaming_only: bool = True) -> list[dict]:
    """Statted realm-claim creatures. With roaming_only, keep only documented Roaming races.

    Unknown realmDepth creatures with a realm claim (the Torture Chamber Underdwellers) are included;
    object-only encounter races, Dumpling and Exotic are excluded from Roaming pools.
    """
    roaming = {norm_key(r) for r in (realm_meta or {}).get("roamingRaces", [])}
    pool = []
    for c in creatures:
        if not c.get("hasStats") or not c.get("baseStats"):
            continue
        family = norm_key(c.get("family"))
        race = norm_key(c.get("race"))
        if family in EXCLUDED_REALM_FAMILIES or race in EXCLUDED_REALM_FAMILIES:
            continue
        if roaming_only:
            if not roaming or (family not in roaming and race not in roaming):
                continue
            if not creature_has_realm_claim(c, realm):
                continue
        else:
            if not creature_has_realm_claim(c, realm):
                continue
        rd = c.get("realmDepth")
        if max_depth is not None and rd is not None and rd > max_depth:
            continue
        pool.append(c)
    return sorted(pool, key=lambda c: c["id"])


def average_base_stats(creatures: list[dict]) -> dict:
    statted = [c for c in creatures if c.get("baseStats")]
    keys = ["health", "attack", "intelligence", "defense", "speed"]
    n = max(1, len(statted))
    return {k: round(sum(c["baseStats"][k] for c in statted) / n, 6) for k in keys}


def base_stats_5(c: dict) -> dict:
    bs = c.get("baseStats") or {}
    return {k: bs[k] for k in ("health", "attack", "intelligence", "defense", "speed")}


NETHR_BOSS_LABEL_RE = re.compile(r"^Nether Boss\s*[\u2014\u2013-]\s*(.+)$", re.I)
NETHER_BOSS_ALIASES = {"flurbis": "flubris", "judgementandmercy": "judgmentandmercy"}


def nether_materials_by_boss(materials: list[dict]) -> dict[str, list[dict]]:
    groups: dict[str, list[dict]] = {}
    for m in materials:
        for a in m.get("acquisition", []):
            if a.get("kind") != "netherBoss":
                continue
            m_label = NETHR_BOSS_LABEL_RE.match(a.get("label", "") or "")
            if not m_label:
                continue
            key = norm_key(m_label.group(1))
            key = NETHER_BOSS_ALIASES.get(key, key)
            tier_m = re.search(r"tier\s+(\d)", a.get("detail", "") or "", re.I)
            tier = int(tier_m.group(1)) if tier_m else None
            groups.setdefault(key, []).append({"id": m["id"], "name": m["name"], "tier": tier})
    for key, items in groups.items():
        items.sort(key=lambda x: (x.get("tier") or 99, x["name"]))
    return groups


def gate_fixed_notes(key: str, tier: int) -> list[str]:
    notes: list[str] = []
    if key == "phobos":
        notes.append("Fixed encounter: six Phoboses — all six enemies are Phobos from Tier 1 (pre-battle dialogue shows one); when any Phobos takes attack/spell damage, the other Phobos copies attack the attacker (critical and unavoidable at Tier 2+, 3 attacks at Tier 3).")
    elif key == "flubris":
        if tier == 3:
            notes.append("Tier 3 fixed encounter: six Flubrises — all six enemies are Flubris (same Slime trait).")
        else:
            notes.append("Single Flubris boss (Tier 3 instead makes all six enemies Flubris, six Flubrises).")
    elif key == "vitja":
        cast_desc = {1: "5 random spells", 2: "5 powerful spells", 3: "10 powerful spells"}.get(tier, "5 random spells")
        notes.append(f"Fixed encounter: Gemling adds. Vitja is immune to damage while any Gemling ally lives; dead Gemlings cast {cast_desc} (Tier {tier}).")
    elif key == "aspect-of-meraxis":
        notes.append("Fixed encounter: six Aspect-race enemies (boss plus five named Aspect companions), matching the story trial; all are Aspects with high dodge and the enemy side is immune to indirect damage and reflects 30% of damage taken.")
    elif key == "scylla-charybdis":
        notes.append("Fixed encounter: two named bosses, Scylla (Death/Revenant) and Charybdis (Chaos/Apocalypse); when one dies the survivor gains 200%/300%/500% of its stats (Tier 1/2/3).")
    elif key == "judgment-and-mercy":
        notes.append("Fixed encounter: two named bosses, Judgment and Mercy (both Life/Angel); Judgment starts at the top of the Timeline, Mercy at the bottom.")
    elif key == "kraynaks":
        if tier == 3:
            notes.append("Tier 3 fixed encounter: all six enemies are Kraynaks; each transforms into an enemy creature and gains a random trait when killed.")
        else:
            notes.append("Transforms into an enemy creature when killed (and gains a random trait from that race at Tier 2+); Tier 3 makes all six enemies Kraynaks.")
    elif key == "imp-impington":
        notes.append("After being defeated once, transforms/revives as Imp Impington Prime (same race, similar stats; debuffs and stat reductions reset).")
    return notes


def gate_enemy_label(god: str) -> str:
    return GATE_LABEL


def find_mastery_trait(team: dict, traits_by_name: dict[str, dict]) -> dict | None:
    return traits_by_name.get(team.get("name", ""))


def main() -> int:
    curated = json.loads(CURATED.read_text(encoding="utf-8"))
    creatures = load("creatures")
    traits = load("traits")
    materials = load("materials")
    spells = load("spells")
    gem_props = load("gemProps")
    reference = load("reference")
    meta = load("meta")

    creature_by_name = {c["name"]: c for c in creatures}
    creature_by_id = {c["id"]: c for c in creatures}
    creatures_by_key = {}
    for c in creatures:
        creatures_by_key.setdefault(norm_key(c["name"]), c)
    trait_ids = {t["id"] for t in traits}
    spell_ids = {s["id"] for s in spells}
    spells_by_key = {}
    for s in spells:
        spells_by_key.setdefault(norm_key(s["name"]), s)
    traits_by_name = {t["name"]: t for t in traits}
    trait_by_id = {t["id"]: t for t in traits}
    gem_prop_ids = {g["id"] for g in gem_props}
    realm_meta_by_name = {r["name"]: r for r in reference.get("realms", [])}
    if not realm_meta_by_name:
        raise ValueError("reference.json is missing realm metadata (run pipeline/wiki_refresh.py first)")
    nether_mats = nether_materials_by_boss(materials)

    def resolve_creature_id(name: str) -> str:
        c = creature_by_name.get(name)
        if not c:
            raise ValueError(f"Unresolved creature name: {name}")
        return c["id"]

    def require_stats(cid: str) -> dict:
        c = creature_by_id.get(cid)
        if not c:
            raise ValueError(f"Unknown creature id: {cid}")
        if not c.get("hasStats") or not c.get("baseStats"):
            raise ValueError(f"Creature has no base stats: {cid}")
        return c

    # Pools used only to build explicitly labeled proxy templates from real, statted creatures.
    statted_pool = sorted(
        [c for c in creatures if c.get("hasStats") and c.get("baseStats")],
        key=lambda c: c["id"],
    )
    by_race: dict[str, list[dict]] = {}
    by_class: dict[str, list[dict]] = {}
    for c in statted_pool:
        for key in {norm_key(c.get("race")), norm_key(c.get("family"))}:
            if key:
                by_race.setdefault(key, []).append(c)
        ck = norm_key(c.get("klass"))
        if ck:
            by_class.setdefault(ck, []).append(c)

    def pool_for_race(race: str | None) -> list[dict]:
        parts = [p.strip() for p in str(race or "").split("/") if p.strip()]
        out: dict[str, dict] = {}
        for part in parts:
            for c in by_race.get(norm_key(part), []):
                out[c["id"]] = c
        return [out[k] for k in sorted(out)]

    def pool_for_class(klass: str | None) -> list[dict]:
        parts = [p.strip() for p in str(klass or "").split("/") if p.strip()]
        out: dict[str, dict] = {}
        for part in parts:
            for c in by_class.get(norm_key(part), []):
                out[c["id"]] = c
        return [out[k] for k in sorted(out)]

    def proxy_pick(pool: list[dict], salt: str, exclude: list[str] | None = None) -> dict:
        excluded = set(exclude or [])
        cands = [c for c in pool if c["id"] not in excluded]
        if not cands:
            cands = list(pool)
        if not cands:
            cands = statted_pool
        return sorted(cands, key=lambda c: stable_digest(f"{salt}|{c['id']}"))[0]

    scenarios: list[dict] = []

    # ------------------------------------------------------------------
    # Realm: exact family six-stacks
    # ------------------------------------------------------------------
    for fam in curated["familyStacks"]:
        ids = [resolve_creature_id(n) for n in fam["creatures"]]
        for cid in ids:
            require_stats(cid)
        scenarios.append({
            "id": fam["id"],
            "name": fam["name"],
            "category": "realm",
            "group": fam["group"],
            "realm": fam["realm"],
            "realmDepth": fam["realmDepth"],
            "description": fam["description"],
            "confidence": fam["confidence"],
            "statsPolicy": "data-backed",
            "objective": "clear",
            "allyLevel": None,
            "enemyLevel": None,
            "waves": [{"label": "Derived roster sample", "enemies": [{"creatureId": cid} for cid in ids]}],
            "tags": fam["tags"],
            "provenance": fam["provenance"],
            "unmodeled": fam["unmodeled"],
            "notes": fam["notes"],
            **({"encounterSource": fam["encounterSource"]} if fam.get("encounterSource") else {}),
        })

    # ------------------------------------------------------------------
    # Realm: representative packs (derived, deterministic)
    # ------------------------------------------------------------------
    rules = curated["realmPackRules"]
    starts = rules["storyStartByRealm"]
    milestones = list(rules["milestoneDepths"])
    per_pack = int(rules.get("creaturesPerPack", 6))
    realms = [g["realm"] for g in reference["godsAndRealms"]]
    pack_count = 0
    for realm in realms:
        start = int(starts.get(realm, 64))
        depths = sorted({start, *[int(d) for d in milestones if int(d) >= start]})
        realm_meta = realm_meta_by_name[realm]
        roaming = realm_meta.get("roamingRaces", [])
        for depth in depths:
            pool = realm_pool(creatures, realm, realm_meta, depth, roaming_only=True)
            pool_kind = "roaming"
            if len(pool) < per_pack:
                # Early depths can have fewer than 6 Roaming-race creatures; fall back to documented realm claims
                # (including object encounters) so the 111-pack schedule is preserved, and disclose the fallback.
                pool = realm_pool(creatures, realm, realm_meta, depth, roaming_only=False)
                pool_kind = "realm-claims-fallback"
            if len(pool) < per_pack:
                raise ValueError(f"Realm {realm} has only {len(pool)} statted creatures <= RD {depth}")
            picked = sorted(pool, key=lambda c: stable_digest(f"{realm}|{depth}|{c['id']}"))[:per_pack]
            ids = [c["id"] for c in picked]
            slug = slugify(realm)
            has_unknown_rd = any(c.get("realmDepth") is None for c in pool)
            fallback = pool_kind != "roaming"
            pool_basis = (
                f"the realm's documented Roaming races ({', '.join(roaming)})"
                if not fallback else
                f"documented realm claims (Roaming-race pool had only fewer than 6 statted creatures at RD {depth}, so this pack falls back to realm wild-encounter claims including object encounters)"
            )
            scenarios.append({
                "id": f"realm:pack:{slug}:rd{depth}",
                "name": f"{realm} — representative pack (RD {depth})",
                "category": "realm",
                "group": f"{realm} Representative Packs",
                "realm": realm,
                "realmDepth": depth,
                "description": (
                    f"Representative roster-derived pack for {realm} at Realm Depth {depth}: six distinct statted "
                    f"creatures from {pool_basis} with a {realm} realm claim and realm depth <= {depth}"
                    + (" (realm-claimed creatures with unknown Realm Depth are included)" if has_unknown_rd else "")
                    + ". Dumpling and Exotic are excluded. This is a deterministic sample, not an exact game encounter."
                ),
                "confidence": "derived",
                "statsPolicy": "data-backed",
                "objective": "clear",
                "allyLevel": None,
                "enemyLevel": None,
                "waves": [{"label": f"Representative pack (RD {depth})", "enemies": [{"creatureId": cid} for cid in ids]}],
                "tags": ["realm", "realm-pack", "representative", f"realm:{slug}", f"depth:{depth}", f"rd:{depth}"],
                "provenance": [
                    {
                        "kind": "derived-roster",
                        "label": "Derived from documented Roaming races + creature realm claims" if not fallback else "Derived from documented realm claims (early-depth fallback)",
                        "detail": (
                            (f"6 statted creatures with a kind=realm claim for {realm} whose family/race is in the realm page's "
                             f"documented Roaming races ({', '.join(roaming)}) and whose realmDepth <= {depth} (unknown-RD realm claims included); "
                             f"object-only encounter races, Dumpling and Exotic excluded; ")
                            if not fallback else
                            (f"6 statted creatures with a kind=realm claim for {realm} and realmDepth <= {depth} (Dumpling and Exotic excluded); "
                             f"the documented Roaming-race pool has fewer than 6 statted creatures at RD {depth}, so this early-depth pack falls back to realm claims; ")
                        ) + f"sha256(\"{realm}|{depth}|{{creatureId}}\") ascending, first 6.",
                        "evidence": "derived",
                        "confidence": "derived",
                        "sourceRef": "creatures.json / reference.json realms",
                    },
                    {
                        "kind": "creature-catalog",
                        "label": "Siralim Wiki creature infoboxes via creatures.json",
                        "detail": "Names, base stats, realm depth and realm claims come from public/data/creatures.json.",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceUrl": WIKI_BASE + "Creatures",
                    },
                    {
                        "kind": "realm-page",
                        "label": f"Siralim Wiki — {realm} Realm page (Roaming races)",
                        "detail": f"Realm page Roaming races: {', '.join(roaming)}." + (" This pack is an early-depth fallback to realm claims because the Roaming-race pool has fewer than 6 creatures at this depth." if fallback else " Object encounters are excluded from this pack pool."),
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": realm,
                        "sourceUrl": realm_meta.get("sourceUrl") or (WIKI_BASE + realm.replace(" ", "_")),
                    },
                ],
                "unmodeled": [
                    "Deterministic roster sample" + (" from realm claims (early-depth fallback)" if fallback else " from the documented Roaming races") + ", not an exact encounter table; real encounters are random and can include fusions, elites or Realm Instability.",
                    "Enemy levels, traits, gems and realm modifiers are unspecified.",
                ],
                "notes": "Derived representative pack" + (" (early-depth realm-claims fallback)" if fallback else " using documented Roaming races") + "; not an exact game encounter.",
                "packPoolKind": pool_kind,
            })
            pack_count += 1

    # ------------------------------------------------------------------
    # Realm: labeled PROXY depth packs filling RD 100-239 using real creatures
    # ------------------------------------------------------------------
    proxy_realm_pack_count = 0
    for realm in realms:
        realm_meta = realm_meta_by_name[realm]
        roaming = realm_meta.get("roamingRaces", [])
        for depth in REALM_PROXY_DEPTHS:
            pool = realm_pool(creatures, realm, realm_meta, depth, roaming_only=True)
            pool_kind = "roaming"
            if len(pool) < per_pack:
                pool = realm_pool(creatures, realm, realm_meta, depth, roaming_only=False)
                pool_kind = "realm-claims-fallback"
            if len(pool) < per_pack:
                raise ValueError(f"Realm {realm} has only {len(pool)} statted creatures <= RD {depth} for proxy pack")
            picked = sorted(pool, key=lambda c: stable_digest(f"proxy|{realm}|{depth}|{c['id']}"))[:per_pack]
            ids = [c["id"] for c in picked]
            slug = slugify(realm)
            fallback = pool_kind != "roaming"
            scenarios.append({
                "id": f"realm:proxy:{slug}:rd{depth}",
                "name": f"{realm} — proxy representative pack (RD {depth})",
                "category": "realm",
                "group": f"{realm} Proxy Depth Packs",
                "realm": realm,
                "realmDepth": depth,
                "description": (
                    f"Labeled PROXY depth pack for {realm} at Realm Depth {depth} (fills the RD 100-239 coverage band). "
                    f"Six distinct statted creatures from {realm} documented Roaming races" if pool_kind == "roaming" else
                    f"Labeled PROXY depth pack for {realm} at Realm Depth {depth} (fills the RD 100-239 coverage band). "
                    f"Six distinct statted creatures from {realm} documented realm claims (early/roaming pool fallback)"
                ) + (
                    " with realm depth <= the selected depth. The enemies are real data-backed creatures, but the encounter roster is a synthetic proxy, "
                    "not an exact game encounter; the band exists to provide depth-relevant testing coverage without inventing enemy level curves."
                ),
                "confidence": "proxy",
                "statsPolicy": "proxy",
                "objective": "clear",
                "allyLevel": None,
                "enemyLevel": None,
                "waves": [{"label": f"Proxy representative pack (RD {depth})", "enemies": [{"creatureId": cid} for cid in ids]}],
                "tags": [
                    "realm", "realm-pack", "proxy", "proxy-realm-pack", "representative",
                    f"realm:{slug}", f"depth:{depth}", f"rd:{depth}", "rd-band:100-239",
                ],
                "provenance": [
                    {
                        "kind": "proxy-depth-pack",
                        "label": "Generated proxy depth pack for RD 100-239 coverage (real creatures, synthetic roster)",
                        "detail": (
                            f"Deterministic roster of 6 statted {realm} creatures with realmDepth <= {depth} from "
                            + ("documented Roaming races" if not fallback else "documented realm claims (roaming pool fallback)")
                            + f"; sha256(\"proxy|{realm}|{depth}|{{creatureId}}\") ascending, first 6. Generated to fill the RD 100-239 coverage gap without claiming an exact game encounter."
                        ),
                        "evidence": "derived",
                        "confidence": "proxy",
                        "sourceRef": "creatures.json / reference.json realms",
                    },
                    {
                        "kind": "creature-catalog",
                        "label": "Siralim Wiki creature infoboxes via creatures.json",
                        "detail": "Names, base stats, realm depth and realm claims come from public/data/creatures.json.",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceUrl": WIKI_BASE + "Creatures",
                    },
                    {
                        "kind": "realm-page",
                        "label": f"Siralim Wiki — {realm} Realm page (Roaming races)",
                        "detail": f"Realm page Roaming races: {', '.join(roaming)}. Proxy pack roster is a deterministic sample, not an exact encounter table.",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": realm,
                        "sourceUrl": realm_meta.get("sourceUrl") or (WIKI_BASE + realm.replace(" ", "_")),
                    },
                ],
                "unmodeled": [
                    "Labeled PROXY depth pack: real data-backed creatures in a synthetic roster that fills RD 100-239 coverage; not an exact game encounter table.",
                    "Enemy levels, traits, gems, fusions, elites and Realm Instability effects are unspecified; Realm Depth remains metadata and does not scale enemy level.",
                ],
                "notes": "Generated proxy representative pack for RD 100-239 coverage (real creature IDs, synthetic roster); not an exact game encounter.",
                "packPoolKind": pool_kind,
                "proxy": True,
                "proxyKind": "realm-rd-band-pack",
                "proxySource": f"deterministic roster of data-backed {realm} creatures (RD <= {depth}) filling RD 100-239 coverage",
                "schemaFlags": {"proxy": True, "syntheticRoster": True, "dataBackedEnemies": True},
            })
            proxy_realm_pack_count += 1

    # ------------------------------------------------------------------
    # Story boss profiles (profile-only, no waves)
    # ------------------------------------------------------------------
    for boss in curated["storyBosses"]:
        scenarios.append({
            "id": boss["id"],
            "name": boss["name"],
            "category": "story",
            "group": "Story Bosses",
            "realm": boss["realm"],
            "realmDepth": boss["realmDepth"],
            "description": boss["description"],
            "confidence": "profile",
            "statsPolicy": "profile-only",
            "objective": "clear",
            "allyLevel": None,
            "enemyLevel": None,
            "waves": [],
            "tags": boss["tags"],
            "provenance": boss["provenance"],
            "unmodeled": boss["unmodeled"],
            "notes": boss["notes"],
            **({"mechanics": boss["mechanics"]} if boss.get("mechanics") else {}),
        })

    # ------------------------------------------------------------------
    # Nether Boss profiles (35 x 3 tiers, profile-only, no waves)
    # ------------------------------------------------------------------
    for idx, boss in enumerate(curated["netherBosses"]):
        name = boss["name"]
        trait_name = boss["traitName"]
        texts = boss["traitTexts"]
        boss_materials = nether_mats.get(NETHER_BOSS_ALIASES.get(norm_key(name), norm_key(name)), [])
        for tier in (1, 2, 3):
            depth = (70 + 5 * idx) if tier == 1 else ((245 + 5 * idx) if tier == 2 else (420 + 5 * idx))
            trait_text = texts[tier - 1] if tier - 1 < len(texts) else texts[-1]
            fixed_notes = gate_fixed_notes(boss["key"], tier)
            tier_material = next((m for m in boss_materials if m.get("tier") == tier), None)
            if tier_material is None and len(boss_materials) >= tier:
                tier_material = boss_materials[tier - 1]
            trait_tiers = [{"tier": i + 1, "text": txt} for i, txt in enumerate(texts[:3])]
            mechanics = [f"Tier {tier} trait: {trait_text}"] + fixed_notes
            if boss.get("members"):
                mechanics.append("Members: " + "; ".join(
                    f"{m['name']} ({m['klass']}/{m['race']})" for m in boss["members"]
                ))
            fixed_text = (" " + " ".join(fixed_notes)) if fixed_notes else ""
            scenarios.append({
                "id": f"nether:{boss['key']}:t{tier}",
                "name": f"{name} — Nether Boss (Tier {tier})",
                "category": "nether",
                "group": "Nether Bosses",
                "realm": None,
                "realmDepth": depth,
                "tier": tier,
                "klass": boss.get("klass", ""),
                "race": boss.get("race", ""),
                "description": (
                    f"Nether Boss {name} at Realm Depth {depth} (Tier {tier} of 3). "
                    f"Documented class/race: {boss.get('klass', '?')} / {boss.get('race', '?')} (JP Wiki). "
                    f"Documented boss trait: {trait_name}. {trait_text}{fixed_text}"
                ),
                "confidence": "profile",
                "statsPolicy": "profile-only",
                "objective": "clear",
                "allyLevel": None,
                "enemyLevel": None,
                "waves": [],
                "tags": ["nether", "boss", "nether-boss", f"tier:{tier}", f"rd:{depth}", f"boss:{boss['key']}"],
                "provenance": [
                    {
                        "kind": "wiki-nether-boss",
                        "label": f"Siralim Wiki — Nether Bosses ({name}, Tier {tier})",
                        "detail": f"Trait '{trait_name}' and Tier {tier} effect text from the wiki Nether Bosses page; depth {depth} from the wiki tier order (T1 70+5i, T2 245+5i, T3 420+5i).",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": name,
                        "sourceUrl": WIKI_BASE + "Nether_Bosses",
                    },
                    {
                        "kind": "jp-wiki-nether-boss",
                        "label": f"Siralim Ultimate JP Wiki — Nether Boss ({name})",
                        "detail": (
                            f"Class/race {boss.get('klass', '?')}/{boss.get('race', '?')}, trait tiers, fixed-team notes, material drops and strategy summary"
                            + (f": {' '.join(fixed_notes)}" if fixed_notes else "")
                            + (f" Strategy: {boss.get('strategy', '')}" if boss.get("strategy") else "")
                        ),
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": f"Nether Boss — {name}",
                        "sourceUrl": "https://wikiwiki.jp/siralim_ult/Nether%20Boss",
                    },
                ],
                "unmodeled": [
                    "Boss base stats, level and combat AI are undocumented; no wave is invented.",
                    f"Trait '{trait_name}' (Tier {tier}), class/race, fixed-team notes and strategy are documented but not simulated.",
                    "Reward drops, trait materials and special multi-boss variants are recorded for reference only.",
                ],
                "notes": (
                    f"Profile-only Nether Boss; Tier {tier} at RD {depth}; class {boss.get('klass', '?')}, race {boss.get('race', '?')}; no waves."
                    + (" " + " ".join(fixed_notes) if fixed_notes else "")
                    + (f" Strategy: {boss.get('strategy', '')}" if boss.get("strategy") else "")
                ),
                "traitName": trait_name,
                "traitTiers": trait_tiers,
                "traitMaterials": boss_materials,
                "mechanics": mechanics,
                **({"fixedTeamNotes": fixed_notes} if fixed_notes else {}),
                **({"members": boss["members"]} if boss.get("members") else {}),
                **({"tierMaterial": tier_material} if tier_material else {}),
                **({"strategy": boss["strategy"]} if boss.get("strategy") else {}),
            })

            # Labeled PROXY simulatable counterpart for the same boss/tier. The
            # original profile above is kept intact so profile-only honesty stays.
            race_theme = pool_for_race(boss.get("race"))
            class_theme = pool_for_class(boss.get("klass"))
            theme_pool = race_theme or class_theme or statted_pool
            combined_theme: dict[str, dict] = {}
            for c in theme_pool + class_theme:
                combined_theme[c["id"]] = c
            theme_list = [combined_theme[k] for k in sorted(combined_theme)] or statted_pool
            salt_base = f"nether:proxy:{boss['key']}:t{tier}"
            roster: list[dict] = []
            used_ids: list[str] = []
            if boss.get("members"):
                for member in boss["members"]:
                    mp = pool_for_race(member.get("race")) or pool_for_class(member.get("klass")) or theme_list
                    picked = proxy_pick(mp, f"{salt_base}:member:{member.get('name', '')}", used_ids)
                    used_ids.append(picked["id"])
                    roster.append({
                        "creatureId": picked["id"],
                        "isBoss": True,
                        "label": f"{member.get('name', picked['name'])} — proxy template",
                    })
            else:
                boss_creature = proxy_pick(theme_pool, f"{salt_base}:boss")
                used_ids.append(boss_creature["id"])
                roster.append({
                    "creatureId": boss_creature["id"],
                    "isBoss": True,
                    "label": f"{name} — proxy boss template",
                })
            companion_index = 0
            while len(roster) < 6:
                picked = proxy_pick(theme_list, f"{salt_base}:companion:{companion_index}", used_ids)
                if picked["id"] in used_ids and len(used_ids) >= len(theme_list):
                    # Tiny race pool: allow a repeated real creature rather than dropping the wave slot.
                    pass
                else:
                    used_ids.append(picked["id"])
                roster.append({"creatureId": picked["id"]})
                companion_index += 1
            scenarios.append({
                "id": f"nether:proxy:{boss['key']}:t{tier}",
                "name": f"{name} — Nether Boss Proxy (Tier {tier})",
                "category": "nether",
                "group": "Nether Bosses — Proxy Templates",
                "realm": None,
                "realmDepth": depth,
                "tier": tier,
                "klass": boss.get("klass", ""),
                "race": boss.get("race", ""),
                "description": (
                    f"Labeled PROXY simulatable template for Nether Boss {name} at Realm Depth {depth} (Tier {tier} of 3). "
                    f"Documented class/race: {boss.get('klass', '?')} / {boss.get('race', '?')}; documented boss trait: {trait_name}. "
                    "The six-enemy wave uses real data-backed statted creatures selected as a deterministic class/race proxy; "
                    f"the core boss enemy is marked isBoss=true so benchmark boss multipliers apply ({PROXY_BOSS_MULTIPLIERS}). "
                    "This is an approximation for simulation coverage, not the game's exact boss stats, roster, AI or trait behavior."
                ),
                "confidence": "proxy",
                "statsPolicy": "proxy",
                "objective": "clear",
                "allyLevel": None,
                "enemyLevel": None,
                "waves": [{"label": "Proxy Nether Boss template", "enemies": roster}],
                "tags": list(dict.fromkeys([
                    "nether", "boss", "nether-boss", "proxy", "proxy-nether-boss",
                    f"tier:{tier}", f"rd:{depth}", f"boss:{boss['key']}",
                    f"source-profile:nether:{boss['key']}:t{tier}",
                ])),
                "provenance": [
                    {
                        "kind": "proxy-template",
                        "label": "Proxy Nether Boss template — real-creature class/race roster",
                        "detail": (
                            f"Six data-backed statted creatures selected deterministically from the documented {boss.get('klass', '?')}/{boss.get('race', '?')} theme; "
                            f"profile depth {depth} from the wiki tier order; core enemy uses isBoss=true benchmark multipliers ({PROXY_BOSS_MULTIPLIERS}). "
                            "Not the actual Nether Boss stats or fixed team; mechanics are not simulated."
                        ),
                        "evidence": "derived",
                        "confidence": "proxy",
                        "sourceRef": f"pipeline/build_scenarios.py / profile nether:{boss['key']}:t{tier}",
                    },
                    {
                        "kind": "wiki-nether-boss",
                        "label": f"Siralim Wiki — Nether Bosses ({name}, Tier {tier})",
                        "detail": f"Trait '{trait_name}' and Tier {tier} effect text from the wiki Nether Bosses page; depth {depth} from the wiki tier order.",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": name,
                        "sourceUrl": WIKI_BASE + "Nether_Bosses",
                    },
                    {
                        "kind": "jp-wiki-nether-boss",
                        "label": f"Siralim Ultimate JP Wiki — Nether Boss ({name})",
                        "detail": f"Class/race {boss.get('klass', '?')}/{boss.get('race', '?')} and documented fixed-team/strategy notes used to choose the proxy theme.",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": f"Nether Boss — {name}",
                        "sourceUrl": "https://wikiwiki.jp/siralim_ult/Nether%20Boss",
                    },
                ],
                "unmodeled": [
                    "Labeled PROXY template: boss base stats, level, AI and exact fixed team are undocumented; enemy 1 and companions are real statted creatures chosen as a deterministic class/race proxy, not the actual Nether Boss.",
                    f"Boss trait '{trait_name}' (Tier {tier}), fixed-team mechanics, fusions and reward drops are recorded on the profile and are not simulated in this proxy.",
                    PROXY_BOSS_BASIS_NOTE,
                ],
                "notes": (
                    f"Proxy Nether Boss template (Tier {tier}, RD {depth}); class {boss.get('klass', '?')}, race {boss.get('race', '?')}; "
                    "six real creatures used as a labeled proxy roster. Profile reference: " + f"nether:{boss['key']}:t{tier}."
                ),
                "traitName": trait_name,
                "traitTiers": trait_tiers,
                "traitMaterials": boss_materials,
                "mechanics": mechanics,
                "proxy": True,
                "proxyKind": "nether-boss-template",
                "proxySource": f"real data-backed creatures mapped from documented {boss.get('klass', '?')}/{boss.get('race', '?')} theme",
                "sourceProfileId": f"nether:{boss['key']}:t{tier}",
                "schemaFlags": {"proxy": True, "syntheticRoster": True, "dataBackedEnemies": True, "profileReference": True},
                **({"fixedTeamNotes": fixed_notes} if fixed_notes else {}),
                **({"members": boss["members"]} if boss.get("members") else {}),
                **({"tierMaterial": tier_material} if tier_material else {}),
                **({"strategy": boss["strategy"]} if boss.get("strategy") else {}),
            })

    # ------------------------------------------------------------------
    # Gate of the Gods (30 gods x 10 difficulties = 300)
    # ------------------------------------------------------------------
    for god_entry in curated["gateGods"]:
        god = god_entry["god"]
        realm = god_entry["realm"]
        trait_name = god_entry["traitName"]
        trait_id = god_entry.get("traitId") or ("gotg:" + slugify(trait_name))
        trait_summary = god_entry["traitSummary"]
        god_slug = slugify(god)
        realm_slug = slugify(realm)
        avatar_ref = next((a for a in reference.get("avatars", []) if norm_key(a.get("avatar")) == norm_key(god)), None)
        avatar_creature = creatures_by_key.get(norm_key(god))
        if avatar_ref is None or avatar_creature is None or not avatar_creature.get("baseStats"):
            raise ValueError(f"Avatar-backed data missing for god {god}")
        avatar_name = avatar_ref.get("avatar") or avatar_creature["name"]
        avatar_class = avatar_creature.get("klass") or ""
        avatar_stats = base_stats_5(avatar_creature)
        ultimate_spell = avatar_ref.get("ultimateSpell") or ""
        spell_entry = spells_by_key.get(norm_key(ultimate_spell))
        realm_meta = realm_meta_by_name[realm]
        pool = realm_pool(creatures, realm, realm_meta, None, roaming_only=True)
        if len(pool) < 5:
            raise ValueError(f"Realm Roaming pool for gate {god}/{realm} has only {len(pool)} statted creatures")
        pool_ids = [c["id"] for c in pool]
        for difficulty in range(1, 11):
            enemy_level = GATE_ENEMY_LEVELS[difficulty]
            picked = sorted(
                pool,
                key=lambda c: stable_digest(f"{god}|d{difficulty}|{realm}|{c['id']}"),
            )[:5]
            picked_ids = [c["id"] for c in picked]
            enemies = [
                {
                    "creatureId": None,
                    "isBoss": True,
                    "label": GATE_LABEL,
                    "proxyStats": dict(avatar_stats),
                    "proxyClass": avatar_class,
                }
            ] + [{"creatureId": cid} for cid in picked_ids]
            scenarios.append({
                "id": f"gate:{god_slug}:d{difficulty}",
                "name": f"{god} — Gate of the Gods (Difficulty {difficulty})",
                "category": "gate",
                "group": f"{god} — {realm}",
                "realm": realm,
                "realmDepth": 240,
                "difficulty": difficulty,
                "description": (
                    f"Gate of the Gods: {god} of {realm}, Difficulty {difficulty} (allies level 100; enemy level {enemy_level}, wiki table). "
                    f"Enemy 1 is an explicitly labelled Avatar-backed template for the god: base stats, class and ultimate spell come from the summonable Avatar {avatar_name} "
                    f"(no separate Gate-god stat block is published; Gate challenge traits differ from the summonable Avatar). "
                    f"Avatar-backed base stats are scaled at enemy level {enemy_level} and then multiplied by the benchmark boss multipliers applied to isBoss=true "
                    f"({PROXY_BOSS_MULTIPLIERS}). Enemies 2-6 are a representative draw from pool from the {realm} Roaming-race companion pool "
                    f"({len(pool_ids)} statted creatures; not the game's exact random companions). All Gate enemies have the wiki's global 65% indirect-damage reduction "
                    f"(applied in simulation as gateModifiers.indirectDamageReductionPct). Documented challenge trait ({trait_id}): {trait_name} — {trait_summary} (attached to the god enemy; parser coverage lists unmodeled or approximate clauses)."
                ),
                "confidence": "template",
                "statsPolicy": "proxy",
                "objective": "clear",
                "allyLevel": 100,
                "enemyLevel": enemy_level,
                "waves": [{"label": "Gate of the Gods", "enemies": enemies}],
                "tags": [
                    "gate", "gotg", f"god:{god_slug}", f"realm:{realm_slug}", f"difficulty:{difficulty}", "rd:240",
                    "avatar-backed",
                ],
                "provenance": [
                    {
                        "kind": "wiki-gate-god",
                        "label": f"Siralim Wiki — Gate of the Gods ({god})",
                        "detail": f"Documented challenge trait '{trait_name}' ({trait_id}, attached to the god enemy; parser coverage reports modeled/approximate/unmodeled clauses): {trait_summary}",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": god,
                        "sourceUrl": WIKI_BASE + "Gate_of_the_Gods",
                    },
                    {
                        "kind": "wiki-gate-difficulty",
                        "label": f"Difficulty {difficulty} enemy level {enemy_level}",
                        "detail": "Allies scale to level 100; Difficulty 1-10 enemy levels: 100,150,200,250,300,400,500,700,1000,1500.",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": "Difficulty table",
                        "sourceUrl": WIKI_BASE + "Gate_of_the_Gods#Difficulty",
                    },
                    {
                        "kind": "proxy-stats",
                        "label": "Avatar-backed god template — summonable Avatar stats/class/ultimate",
                        "detail": (
                            f"Avatar-backed template: Gate gods have no separately published stat block. This template uses the summonable Avatar {avatar_name} "
                            f"(creature {avatar_creature['id']}): base stats health {avatar_stats['health']}, attack {avatar_stats['attack']}, "
                            f"intelligence {avatar_stats['intelligence']}, defense {avatar_stats['defense']}, speed {avatar_stats['speed']}, "
                            f"class {avatar_class}, ultimate spell {ultimate_spell}"
                            + (f" ({spell_entry['id']})" if spell_entry else "")
                            + f". At enemy level {enemy_level} the engine scales level x base x 30% neutral personality, then applies the benchmark boss multipliers "
                            f"because the template is isBoss=true: {PROXY_BOSS_MULTIPLIERS}. Gate challenge traits differ from the summonable Avatar; no separate Gate-god stats are published."
                        ),
                        "evidence": "derived",
                        "confidence": "proxy",
                        "sourceRef": f"creatures.json {avatar_creature['id']} / reference.json avatars",
                    },
                    {
                        "kind": "realm-companions",
                        "label": f"Representative draw from pool — {realm}",
                        "detail": (
                            f"5 of {len(pool_ids)} statted creatures in the {realm} companion pool (documented Roaming races: "
                            f"{', '.join(realm_meta.get('roamingRaces', []))}; object-only encounter races, Dumpling and Exotic excluded; "
                            f"realm-claimed creatures with unknown Realm Depth included), selected by sha256(god|difficulty|realm|creatureId). "
                            "This is a representative draw from pool, not the game's exact random companions."
                        ),
                        "evidence": "derived",
                        "confidence": "derived",
                        "sourceRef": f"reference.json realms[{realm}]",
                    },
                    {
                        "kind": "gate-modifier",
                        "label": "Gate of the Gods — 65% indirect damage reduction",
                        "detail": "Wiki: all enemies have an invisible 65% DR applied to any Indirect Damage that they take; due to the indirect-damage formula this often reduces damage to 0. Applied by the simulator to all Gate enemies.",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": "Gate of the Gods — Gods",
                        "sourceUrl": WIKI_BASE + "Gate_of_the_Gods",
                    },
                ],
                "unmodeled": [
                    f"Gate god has no separately published stat block: enemy 1 is an Avatar-backed template using the summonable Avatar {avatar_name}'s base stats/class "
                    f"({avatar_class}) scaled at enemy level {enemy_level} and then multiplied by the benchmark boss multipliers for isBoss=true ({PROXY_BOSS_MULTIPLIERS}); Gate challenge traits differ from summonable Avatars.",
                    f"Gate challenge trait '{trait_name}' ({trait_id}) is attached to the god enemy; parser coverage reports any exact, approximate or unmodeled clauses (some challenge traits remain partially or fully unmodeled).",
                    "Companions are a representative draw from pool from the god realm's Roaming-race pool, not the game's exact random 5-creature roll (Realm Instability can replace them with random creatures).",
                    f"Ultimate spell {ultimate_spell} is recorded from the Avatar reference but not simulated as a boss action.",
                ],
                "notes": (
                    f"Avatar-backed template: enemy 1 uses the summonable Avatar {avatar_name}'s stats/class ({avatar_class}) and ultimate spell {ultimate_spell}, "
                    f"scaled at enemy level {enemy_level} then multiplied by benchmark boss multipliers for isBoss=true ({PROXY_BOSS_MULTIPLIERS}); "
                    "enemies 2-6 are a representative draw from pool from the realm Roaming-race pool (not exact companions). "
                    f"Gate challenge trait '{trait_name}' ({trait_id}) and the global 65% indirect damage reduction are applied in simulation (parser coverage reports trait gaps); companions remain a representative draw from pool and the ultimate spell is not simulated as a separate boss action."
                ),
                "avatarBacked": True,
                "avatarCreatureId": avatar_creature["id"],
                "avatarName": avatar_name,
                "avatarClass": avatar_class,
                "avatarBaseStats": avatar_stats,
                "ultimateSpell": ultimate_spell,
                **({"ultimateSpellId": spell_entry["id"]} if spell_entry else {}),
                "traitId": trait_id,
                "traitName": trait_name,
                "traitText": trait_summary,
                "gateModifiers": {"indirectDamageReductionPct": GATE_INDIRECT_DR_PCT},
                "companionPool": pool_ids,
                "companionPoolSize": len(pool_ids),
                "companionSample": picked_ids,
            })

    # ------------------------------------------------------------------
    # Rodian Creature Masters (156 fixed teams, legacy wiki template)
    # ------------------------------------------------------------------
    master_aliases: list[str] = []
    master_duplicate_teams = 0
    master_duplicate_names: list[str] = []
    master_guest_teams = 0
    for team in curated["masterTeams"]:
        race = team["race"]
        ids = [resolve_creature_id(n) for n in team["creatures"]]
        for cid in ids:
            require_stats(cid)
        id_counts = Counter(ids)
        dupe_parts = [f"{cid} x{count}" for cid, count in sorted(id_counts.items()) if count > 1]
        duplicate_groups = [
            {"creatureId": cid, "name": creature_by_id[cid]["name"], "count": count}
            for cid, count in sorted(id_counts.items()) if count > 1
        ]
        duplicate_creature_ids = [g["creatureId"] for g in duplicate_groups]
        duplicate_count = sum(g["count"] - 1 for g in duplicate_groups)
        duplicate_note = ""
        if dupe_parts:
            master_duplicate_teams += 1
            master_duplicate_names.append(team["name"])
            duplicate_note = " Intentional duplicate creature IDs kept from the wiki team table: " + ", ".join(dupe_parts) + "."
        aliases = team.get("aliases") or []
        alias_note = ""
        if aliases:
            alias_note = " Wiki spelling aliases resolved: " + "; ".join(
                f"'{a['wikiName']}' -> '{a['resolvedName']}'" for a in aliases
            ) + "."
            for a in aliases:
                master_aliases.append(f"{a['wikiName']} -> {a['resolvedName']} ({race})")
        author = team.get("author") or ""
        wiki_author = team.get("wikiAuthor") or ""
        name = team["name"]
        mastery_trait = find_mastery_trait(team, traits_by_name)
        # Off-race guests preserved from the wiki team table
        guest_counts = Counter()
        for cid in ids:
            cr = creature_by_id[cid]
            if cr.get("family") != race and cr.get("race") != race:
                guest_counts[cid] += 1
        off_race_guests = [
            {
                "creatureId": cid,
                "name": creature_by_id[cid]["name"],
                "family": creature_by_id[cid].get("family", ""),
                "count": count,
            }
            for cid, count in sorted(guest_counts.items())
        ]
        guest_count = sum(g["count"] for g in off_race_guests)
        if guest_count:
            master_guest_teams += 1
        race_change_trait_ids = sorted({
            trait_by_id[creature_by_id[cid]["traitId"]]["id"]
            for cid in set(ids)
            if creature_by_id[cid].get("traitId") in trait_by_id
            and RACE_CHANGE_TRAIT_RE.search(trait_by_id[creature_by_id[cid]["traitId"]].get("text", "") or "")
        })
        author_bit = f" {author}" if author else ""
        wiki_credit_bit = f" (wiki author credit: {wiki_author})" if wiki_author else ""
        guest_note = ""
        if off_race_guests:
            guest_note = " Off-race guests kept from the wiki team table: " + ", ".join(
                f"{g['name']} x{g['count']}" if g["count"] > 1 else g["name"] for g in off_race_guests
            ) + "."
        scenarios.append({
            "id": team["id"],
            "name": name,
            "category": "master",
            "group": name,
            "realm": None,
            "realmDepth": 49,
            "description": (
                f"Rodian Creature Master{author_bit}{wiki_credit_bit} fields a six-creature {race} team from the Siralim Wiki's "
                "Rodian Creature Masters table (legacy wiki template, not verified against "
                "2.0 game content; Masters appear from RD 49 and Realm Instability can fuse them in game). "
                f"Personal name is canonical from the installed 2.0 master strings; mastery trait: {mastery_trait['name'] if mastery_trait else 'unmapped'}."
            ),
            "confidence": "template",
            "statsPolicy": "data-backed",
            "objective": "clear",
            "allyLevel": None,
            "enemyLevel": None,
            "waves": [{"label": "Master team", "enemies": [{"creatureId": cid} for cid in ids]}],
            "tags": ["master", "rodian-master", f"race:{slugify(race)}", "unlock-rd:49"],
            "provenance": [
                {
                    "kind": "wiki-team",
                    "label": f"Siralim Wiki — Rodian Creature Masters: {race} ({author}{('; wiki credit: ' + wiki_author) if wiki_author else ''})",
                    "detail": "Wiki table (credits Aster's Steam guide) with the wiki's caveat that teams/names may have changed; treated as a legacy wiki template.",
                    "evidence": "wiki",
                    "confidence": "community",
                    "sourceRef": race,
                    "sourceUrl": WIKI_BASE + "Rodian_Creature_Masters",
                },
                {
                    "kind": "game-files-master-name",
                    "label": f"Installed 2.0 master strings — {author}",
                    "detail": (
                        f"Master personal name canonicalized from the installed 2.0 localization masters table (masters.csv/json) for race {race}."
                        + (f" The wiki author credit '{wiki_author}' is retained as secondary credit." if wiki_author else "")
                        + (f" Mastery trait resolved to {mastery_trait['id']} ({mastery_trait['name']})." if mastery_trait else "")
                    ),
                    "evidence": "game-files",
                    "confidence": "verified",
                    "sourceRef": "masters.json",
                },
                {
                    "kind": "unlock-depth",
                    "label": "Rodian Creature Masters unlock — Realm Depth 49+",
                    "detail": "Wiki: after beating the boss at Realm Depth 48, Masters can appear at the highest-ever Realm Depth reached.",
                    "evidence": "wiki",
                    "confidence": "community",
                    "sourceRef": "Rodian Creature Masters — introduction",
                    "sourceUrl": WIKI_BASE + "Rodian_Creature_Masters",
                },
            ],
            "unmodeled": [
                "Team composition is a legacy wiki table; enemy levels, traits, gems and stat scaling are unspecified.",
                "Realm Instability fusions are not modeled in this fixed template; off-race guests and duplicate creature IDs are kept exactly as printed in the wiki table.",
            ],
            "notes": "Template for a legacy wiki team; all six names resolved to real creature IDs with base stats." + alias_note + duplicate_note + guest_note,
            "masterName": author,
            **({"wikiAuthor": wiki_author} if wiki_author else {}),
            **({"masteryTraitId": mastery_trait["id"], "masteryTraitName": mastery_trait["name"]} if mastery_trait else {}),
            "duplicateCreatureIds": duplicate_creature_ids,
            "duplicateGroups": duplicate_groups,
            "duplicateCount": duplicate_count,
            "offRaceGuests": off_race_guests,
            "guestCount": guest_count,
            "raceChangeTraitIds": race_change_trait_ids,
        })

    # ------------------------------------------------------------------
    # False Gods (10 profile-only, no waves, six-part boss profiles)
    # ------------------------------------------------------------------
    for fg in curated["falseGods"]:
        scenarios.append({
            "id": fg["id"],
            "name": fg["name"],
            "category": "falsegod",
            "group": "False Gods",
            "realm": None,
            "realmDepth": None,
            "description": fg["description"],
            "confidence": "profile",
            "statsPolicy": "profile-only",
            "objective": "clear",
            "allyLevel": None,
            "enemyLevel": None,
            "waves": [],
            "tags": fg["tags"],
            "provenance": fg["provenance"],
            "unmodeled": fg["unmodeled"],
            "notes": fg["notes"],
            "bodyPartCount": fg.get("bodyPartCount", 6),
            "parts": fg.get("parts", []),
            "mechanics": fg.get("mechanics", []),
            **({"strategy": fg["strategy"]} if fg.get("strategy") else {}),
            **({"sourceUrl": fg["sourceUrl"]} if fg.get("sourceUrl") else {}),
        })

        # Labeled PROXY simulatable counterpart for the same False God profile.
        # The original profile above stays profile-only and is not overwritten.
        parts = fg.get("parts", []) or []
        boss_part_index = next(
            (i for i, p in enumerate(parts) if re.search(r"\b(body|heart|torso)\b", str(p.get("name", "")), re.I)),
            0,
        )
        fg_slug = fg["id"].split(":", 1)[1] if ":" in fg["id"] else slugify(fg["name"])
        used_fg: list[str] = []
        fg_roster: list[dict] = []
        for i, part in enumerate(parts[:6]):
            c = proxy_pick(statted_pool, f"falsegod:proxy:{fg['id']}:part:{i}", used_fg)
            used_fg.append(c["id"])
            fg_roster.append({
                "creatureId": c["id"],
                "label": str(part.get("name") or f"Part {i + 1}"),
                **({"isBoss": True} if i == boss_part_index else {}),
            })
        # Defensive: every False God profile has 6 documented parts; keep six slots if data ever changes.
        while len(fg_roster) < 6:
            c = proxy_pick(statted_pool, f"falsegod:proxy:{fg['id']}:extra:{len(fg_roster)}", used_fg)
            used_fg.append(c["id"])
            fg_roster.append({"creatureId": c["id"], "label": f"Part {len(fg_roster) + 1}"})
        scenarios.append({
            "id": f"falsegod:proxy:{fg_slug}",
            "name": f"{fg['name']} — False God Proxy",
            "category": "falsegod",
            "group": "False Gods",
            "realm": None,
            "realmDepth": 415,
            "description": (
                f"Labeled PROXY simulatable template for the six-part False God {fg['name']} (Guilds content, unlock RD 415). "
                "Six real data-backed statted creatures stand in for the six documented body parts; body-part names are kept as enemy labels and "
                f"the core part is marked isBoss=true so benchmark boss multipliers apply ({PROXY_BOSS_MULTIPLIERS}). "
                "This proxy provides simulation coverage only; documented part behaviors and mechanics are recorded but not simulated."
            ),
            "confidence": "proxy",
            "statsPolicy": "proxy",
            "objective": "clear",
            "allyLevel": None,
            "enemyLevel": None,
            "waves": [{"label": "Proxy False God six-part template", "enemies": fg_roster}],
            "tags": list(dict.fromkeys(list(fg.get("tags", [])) + ["proxy", "proxy-falsegod", f"source-profile:{fg['id']}"])),
            "provenance": list(fg.get("provenance", [])) + [
                {
                    "kind": "proxy-template",
                    "label": "Proxy False God template — real-creature six-part roster",
                    "detail": (
                        "Six data-backed statted creatures selected deterministically to stand in for the six documented body parts; "
                        f"part names are kept as labels; core part uses isBoss=true benchmark multipliers ({PROXY_BOSS_MULTIPLIERS}). "
                        "Not the actual False God stats or behaviors; mechanics are not simulated."
                    ),
                    "evidence": "derived",
                    "confidence": "proxy",
                    "sourceRef": f"pipeline/build_scenarios.py / profile {fg['id']}",
                },
            ],
            "unmodeled": [
                "Labeled PROXY template: False God base stats, levels and exact six-part enemy stats are undocumented; six real statted creatures are mapped deterministically to the six body parts.",
                "Documented body-part behaviors, guild mechanics, inscriptions, specs and strategy are recorded on the profile and are not simulated in this proxy.",
                PROXY_BOSS_BASIS_NOTE,
            ],
            "notes": (
                f"Proxy False God template (six-part boss); unlock RD 415; profile reference: {fg['id']}. "
                "Six real creatures used as a labeled proxy roster; no exact body-part stats are claimed."
            ),
            "bodyPartCount": fg.get("bodyPartCount", 6),
            "parts": parts,
            "mechanics": fg.get("mechanics", []),
            "proxy": True,
            "proxyKind": "false-god-template",
            "proxySource": "six deterministic real data-backed creatures mapped to documented body-part names",
            "sourceProfileId": fg["id"],
            "schemaFlags": {"proxy": True, "syntheticRoster": True, "dataBackedEnemies": True, "profileReference": True},
            **({"strategy": fg["strategy"]} if fg.get("strategy") else {}),
            **({"sourceUrl": fg["sourceUrl"]} if fg.get("sourceUrl") else {}),
        })

    # ------------------------------------------------------------------
    # Meta, counts, notes, shard write
    # ------------------------------------------------------------------
    category_counts = Counter(s["category"] for s in scenarios)
    counts = {"total": len(scenarios), **{cat: category_counts.get(cat, 0) for cat in CATEGORY_ORDER}}
    family_count = len(curated["familyStacks"])
    story_count = category_counts.get("story", 0)
    nether_count = category_counts.get("nether", 0)
    gate_count = category_counts.get("gate", 0)
    master_count = category_counts.get("master", 0)
    falsegod_count = category_counts.get("falsegod", 0)
    nether_proxy_count = sum(1 for s in scenarios if s.get("category") == "nether" and s.get("proxy") is True)
    falsegod_proxy_count = sum(1 for s in scenarios if s.get("category") == "falsegod" and s.get("proxy") is True)
    profile_only_total = sum(1 for s in scenarios if s.get("statsPolicy") == "profile-only")
    proxy_total = sum(1 for s in scenarios if s.get("statsPolicy") == "proxy")

    shard_notes = [
        "Generated offline by pipeline/build_scenarios.py from data/curated/scenarios.json and public/data catalogs. No network access at build or runtime.",
        f"Counts: {counts['total']} scenarios — realm {counts['realm']} ({family_count} derived family-stack roster samples + {pack_count} data-backed representative packs + {proxy_realm_pack_count} labeled proxy depth packs for RD 100-239), story {story_count}, nether {nether_count} ({nether_proxy_count} labeled proxy templates + {nether_count - nether_proxy_count} profile-only), gate {gate_count}, master {master_count}, falsegod {falsegod_count} ({falsegod_proxy_count} labeled proxy templates + {falsegod_count - falsegod_proxy_count} profile-only).",
        f"Profile-only scenarios ({profile_only_total}: 21 story bosses, 105 Nether Boss profiles, 10 False God profiles) intentionally keep zero waves because boss base stats and levels are not documented in structured data; documented class/race, parts, mechanics, trait tiers, materials and strategy are recorded for reference only. Labeled proxy counterpart scenarios ({proxy_total} total, including {proxy_realm_pack_count} RD 100-239 realm depth packs, {nether_proxy_count} Nether Boss proxies and {falsegod_proxy_count} False God proxies) are clearly marked with statsPolicy='proxy', confidence='proxy', proxy=true and schemaFlags so they are never presented as data-backed.",
        "Labeled proxy templates use real statted creatures from public/data/creatures.json in deterministic synthetic rosters; they are approximations for simulation coverage, not exact game encounters. Enemy levels, traits, gems, fusions and elites are not specified by the wiki tables; the simulator applies a labeled fair modeled enemy loadout (class artifact scaled by Realm Depth + up to 3 class-legal property-less tier-15 spell gems) and Realm Instability 0-5 is partially modeled (approx enemy fusion chance; Realm Properties counted but not simulated). Realm Depth is metadata only and never scales enemy level.",
        f"Gate of the Gods scenarios use an explicitly labelled Avatar-backed template: enemy 1 uses the summonable Avatar's base stats, class and ultimate spell (no separate Gate-god stat block is published; Gate challenge traits differ from summonable Avatars), scaled at enemy level and then multiplied by the benchmark boss multipliers applied to isBoss=true ({PROXY_BOSS_MULTIPLIERS}). Enemies 2-6 are a representative draw from pool from the realm's documented Roaming-race companion pool. Gate challenge traits are attached to the god enemy and the global 65% indirect damage reduction (gateModifiers.indirectDamageReductionPct) is applied in simulation; parser coverage reports unmodeled/approximate clauses. Companions remain a representative draw from pool and the Avatar-backed god template/ultimate spell remain approximations.",
        f"Rodian Master teams resolve 156/156 to real creature IDs; personal names are canonicalized from the installed 2.0 masters table (original wiki author retained as wikiAuthor when different); wiki spelling aliases resolved: {'; '.join(master_aliases)}. No unresolved names remain. The wiki table is treated as a legacy wiki template (confidence 'template'), not verified 2.0 game data.",
        f"Intentional duplicate creature IDs in Rodian Master waves are allowed and documented: {master_duplicate_teams} of {master_count} teams repeat one or more creature IDs exactly as listed in the wiki table; off-race guests are preserved and recorded per team ({master_guest_teams} teams have guests).",
        "Family stacks are derived roster samples for documented 6-of-race realm object encounters (House of Cards, Wishing Stars/Glory, Drake Eggs, Spider Eggs, Masks); realm representative packs use statted creatures from documented Roaming races. Neither is an exact game encounter table.",
        "Provenance claims cite only installed 2.0 game strings, the Siralim Wiki (wiki.gg), the Siralim Ultimate JP Wiki walkthrough/Nether Boss pages, or explicit derivation from the atlas catalogs.",
    ]
    payload = {
        "meta": {
            "snapshot": meta.get("snapshot", "2026-12-19"),
            "ruleset": meta.get("ruleset", "Siralim Ultimate 2.0"),
            "gameBuildId": meta.get("steamBuildId", ""),
            "counts": counts,
            "gateModifiers": {"indirectDamageReductionPct": GATE_INDIRECT_DR_PCT},
            "gateSpecialFoes": curated.get("gateSpecialFoes", []),
            "realmInstability": {
                "name": "Realm Instability",
                "aliases": ["insanity"],
                "min": 0,
                "max": 5,
                "off": 0,
                "unlockRealmDepth": 33,
                "scaleSource": "installed 2.0 codex/tutorial strings (0=off, 1-5 levels; unlocked after the RD 33 story boss)",
                "documentedEffects": [
                    "Creatures from other realms can spawn in realms they normally could not be found in.",
                    "Number of Realm Properties increases and they are all stronger; wiki: 2 extra Realm Properties per level (one shown + one hidden).",
                    "Enemies have a chance to be Fused.",
                    "Greater rewards from realms at higher Instability.",
                    "Higher Instability yields more Gate key fragments from Nether Bosses.",
                    "Gate of the Gods fights use random companions if the last realm entered had Instability on (wiki).",
                ],
                "modeling": {
                    "enemyFusion": "Modeled approximation: deterministic 15% fusion chance per Instability level (capped 75%) for eligible non-boss enemies in realm/master/custom encounters; real creature fusion stat averaging and fused trait apply.",
                    "realmProperties": "Presence metadata only: 2 extra Realm Properties per level (wiki); property effects and magnitudes are not simulated.",
                    "notModeled": [
                        "flat enemy level/stat multiplier (none documented; Realm Instability is not Gate difficulty)",
                        "cross-realm creature spawns / roster replacement",
                        "reward scaling and Gate key fragments",
                        "Gate companion randomization",
                    ],
                },
                "researchFile": "pipeline/instability_research.json",
            },
            "notes": [
                "Scenario library compiled from data/curated/scenarios.json and public/data catalogs; fully offline. Data snapshot labels are derived/wiki/proxy; no official or verified claims are made for proxy templates.",
                "Confidence labels: derived = deterministic roster selection/sample from real creatures; template = legacy wiki fixed team or Gate Avatar-backed difficulty template; proxy = labeled proxy template (Avatar-backed Gate god, RD 100-239 realm depth pack, Nether Boss proxy or False God proxy; synthetic construction from real creatures, approximations); profile = profile-only entry with documented mechanics but no invented enemy data.",
                f"statsPolicy labels: data-backed = real creature IDs with wiki base stats; proxy = labeled proxy template (Gate Avatar-backed god template or generated proxy pack/boss template using benchmark isBoss multipliers {PROXY_BOSS_MULTIPLIERS} where marked); profile-only = no waves, reference profile only (story bosses, Nether Boss profiles, False God profiles).",
                "Intentional duplicate creature IDs in Rodian Master waves are allowed and documented per team; realm family stacks and data-backed representative packs require six distinct creatures; labeled proxy templates use deterministic real-creature rosters.",
            ],
        },
        "scenarios": scenarios,
        "notes": shard_notes,
    }
    save("scenarios", payload)

    # ------------------------------------------------------------------
    # Update meta.json ledger (counts, coverage, snapshotNotes, gaps)
    # ------------------------------------------------------------------
    def scenario_sourced(s: dict) -> bool:
        return any(
            c.get("confidence") != "unknown" and c.get("evidence") not in ("none", None, "")
            for c in s.get("provenance", [])
        )

    def scenario_bucket(s: dict) -> str:
        evidences = set()
        for c in s.get("provenance", []):
            if c.get("confidence") == "unknown":
                continue
            ev = c.get("evidence")
            if ev in (None, "", "none"):
                continue
            evidences.add(ev)
        has_game = "game-files" in evidences
        has_wiki = "wiki" in evidences
        if has_game and has_wiki:
            return "gameAndWiki"
        if has_game:
            return "gameOnly"
        if has_wiki:
            return "wikiOnly"
        return "unknownOnly"

    sourced = sum(1 for s in scenarios if scenario_sourced(s))
    by_source = {"gameOnly": 0, "wikiOnly": 0, "gameAndWiki": 0, "unknownOnly": 0}
    for s in scenarios:
        by_source[scenario_bucket(s)] += 1
    readiness = {
        "dataBacked": sum(1 for s in scenarios if s.get("statsPolicy") == "data-backed"),
        "proxy": sum(1 for s in scenarios if s.get("statsPolicy") == "proxy"),
        "profileOnly": sum(1 for s in scenarios if s.get("statsPolicy") == "profile-only"),
    }
    meta.setdefault("counts", {})["scenarios"] = len(scenarios)
    meta.setdefault("coverage", {})["scenarios"] = {
        "total": len(scenarios),
        "sourced": sourced,
        "unknownOnly": len(scenarios) - sourced,
        "bySource": by_source,
        "readiness": readiness,
    }
    meta.setdefault("snapshotNotes", {})["scenarios"] = (
        "data/curated/scenarios.json compiled by pipeline/build_scenarios.py — 5 derived roster samples for documented "
        "6-of-race realm object encounters, 111 data-backed realm representative packs from documented Roaming races, "
        f"{proxy_realm_pack_count} labeled proxy depth packs filling RD 100-239 (real data-backed creatures in synthetic rosters), "
        "156 Siralim Wiki Rodian Master teams (legacy wiki template; canonical personal names from installed 2.0 masters strings; "
        "33 preserve intentional duplicate creature IDs; off-race guests recorded), 21 story boss profiles (7 with documented "
        "JP mechanics; final Caliban recorded at Realm Depth 63 per installed 2.0 achievement), 105 Nether Boss profiles "
        "(class/race, trait tiers, materials, fixed-team notes and strategy from the JP Wiki) plus 105 labeled proxy Nether Boss "
        "templates (real-creature class/race proxy rosters; data-backed stats, synthetic encounter), 300 Gate of the Gods "
        "Avatar-backed template encounters (summonable Avatar stats/class/ultimate spell + wiki challenge traits + recorded "
        "65% global indirect damage reduction + representative draw from the realm Roaming-race companion pool; template only), "
        "and 10 False God profiles (6 documented body parts and per-boss mechanics) plus 10 labeled proxy False God templates "
        "(six real creatures mapped to documented body-part names). The 136 original profile-only entries stay profile-only; "
        "proxy templates are additional labeled coverage. Confidence, stats policy, proxy flags, schemaFlags, provenance and "
        "unmodeled notes are stored per scenario."
    )
    scenario_gaps = [
        "Scenarios: Story bosses, Nether Bosses and False Gods have no documented base stats, levels or fixed companion rosters in structured data; their 136 profile entries (21 story, 105 Nether, 10 False God) remain profile-only (no waves) and the simulator falls back to the training dummy with a warning. Documented class/race, trait tiers, materials, parts, mechanics and strategy are recorded for reference only. Separate labeled proxy templates (Nether/False God) use real creatures in synthetic rosters for simulation coverage and must never be shown as data-backed.",
        f"Scenarios: Gate of the Gods has no separately published Gate-god stat block; the god enemy is an Avatar-backed template using the summonable Avatar's base stats/class/ultimate spell with benchmark isBoss multipliers ({PROXY_BOSS_MULTIPLIERS}), and enemies 2-6 are a representative draw from pool from the realm's documented Roaming-race pool rather than the game's exact random companions. Gate challenge traits (30 gods; Caliban is an extra fight outside the 30-god Ascension set) and the 65% global indirect damage reduction are attached/applied in simulation (27/30 challenge traits modeled, 3 unmodeled; some approximate), while companions remain a representative draw from pool and the ultimate spell is not simulated as a separate boss action.",
        "Scenarios: Rodian Creature Master teams come from the Siralim Wiki's legacy wiki table (sourced from Aster's Steam guide); personal names are canonicalized from installed 2.0 master strings, and teams/fusions/off-race guests may differ in 2.0 or under Realm Instability. Labeled confidence 'template'. "
        f"{master_duplicate_teams} of {master_count} teams intentionally repeat creature IDs as listed in the wiki table; duplicates are preserved and allowed in Master waves, and {master_guest_teams} teams include off-race guests recorded per team.",
        "Scenarios: Realm representative packs and family stacks are deterministic roster-derived samples from documented Roaming races / 6-of-race object encounters, not exact game encounter tables. Labeled proxy depth packs fill RD 100-239 with real data-backed creatures in synthetic rosters; they are proxy coverage, not exact encounters. Realm generation is procedural and the game publishes no exact enemy level curve, object-encounter species weights, trait/gem rolls or Realm Instability property weights/magnitudes; these are not invented.",
        "Scenarios: Nether Boss and False God proxy templates are labeled approximations: real statted creatures are mapped deterministically to documented themes/body parts and core boss enemies use benchmark isBoss multipliers; exact boss stats, traits, fixed teams and mechanics remain unmodeled. Realm Instability 0-5 is partially modeled: enemy fusion presence uses a labeled deterministic approximation (15% per level capped at 75% for eligible non-boss enemies); Realm Properties are counted (wiki: 2 per level) but their effects are not simulated; no flat enemy stat/level multiplier is invented (see pipeline/instability_research.json).",
        "Simulator: Story boss mechanics, False God six-part behaviors and Nether Boss trait tiers/fixed-team notes remain reference-only on profile entries because base stats/levels are undocumented; labeled proxy templates do not simulate those mechanics. Gate/Nether/False God companions and god templates are approximations; the Gate ultimate spell is not simulated as a separate boss action. Realm Instability property effects/cross-realm spawns/rewards and exact enemy level curves are not modeled or invented; Realm Depth never scales enemy level. Enemy loadouts (class artifact tier scaling with Realm Depth, up to 3 class-legal property-less tier-15 spell gems) are labeled Modeled approximations.",
    ]
    gaps = [g for g in meta.get("gaps", []) if not str(g).startswith(("Scenarios: ", "Simulator: "))]
    meta["gaps"] = gaps + scenario_gaps
    save("meta", meta)

    print(
        f"scenarios written: {len(scenarios)} "
        + ", ".join(f"{k}={v}" for k, v in counts.items() if k != "total")
        + f" | realm packs={pack_count} family stacks={family_count} | coverage sourced={sourced}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
