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
  - realm: 5 derived roster samples for documented 6-of-race realm object encounters + deterministic representative packs
           from documented realm Roaming-race creatures (3-4 depths per realm)
  - story: 21 profile-only story boss profiles (no waves; documented JP mechanics recorded where known)
  - nether: 35 Nether Bosses x 3 tiers = 105 profile-only profiles (no waves; class/race, trait tiers,
           trait materials, fixed-team notes and strategy recorded)
  - gate: 30 gods x 10 difficulties = 300 Avatar-backed template scenarios (enemy 1 uses the summonable Avatar's
          stats/class/ultimate spell as a clearly labelled template; enemies 2-6 are a representative draw from the
          realm's documented Roaming-race companion pool; Gate challenge traits are attached to the god enemy and the global 65% indirect damage
          reduction is applied in simulation; parser coverage reports trait gaps)
  - master: 156 Rodian Creature Master teams (legacy wiki table -> confidence 'template'; canonical personal names
           from installed 2.0 strings; 33 teams intentionally repeat creature IDs; guest/duplicate/mastery metadata)
  - falsegod: 10 profile-only False God profiles (no waves; six documented body parts + per-boss mechanics)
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

    shard_notes = [
        "Generated offline by pipeline/build_scenarios.py from data/curated/scenarios.json and public/data catalogs. No network access at build or runtime.",
        f"Counts: {counts['total']} scenarios — realm {counts['realm']} ({family_count} derived family-stack roster samples + {pack_count} representative packs), story {story_count}, nether {nether_count}, gate {gate_count}, master {master_count}, falsegod {falsegod_count}.",
        "Profile-only scenarios (story, Nether, False Gods) intentionally have zero waves because boss base stats and levels are not documented in structured data; documented class/race, parts, mechanics, trait tiers, materials and strategy are recorded for reference only.",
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
            "notes": [
                "Scenario library compiled from data/curated/scenarios.json and public/data catalogs; fully offline.",
                "Confidence labels: derived = deterministic roster selection/sample; template = legacy wiki fixed team or Gate Avatar-backed difficulty template; proxy = Avatar-backed Gate god template using summonable Avatar stats; profile = profile-only entry with documented mechanics but no invented enemy data.",
                f"statsPolicy labels: data-backed = real creature IDs with wiki base stats; proxy = Gate god Avatar-backed template (summonable Avatar base stats/class scaled at enemy level plus benchmark isBoss boss multipliers: {PROXY_BOSS_MULTIPLIERS}) plus a representative draw from the realm Roaming-race companion pool; profile-only = no waves, reference profile only.",
                "Intentional duplicate creature IDs in Rodian Master waves are allowed and documented per team; realm family stacks and representative packs require six distinct creatures.",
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
        "6-of-race realm object encounters and 111 realm representative packs from documented Roaming races, 156 Siralim "
        "Wiki Rodian Master teams (legacy wiki template; canonical personal names from installed 2.0 masters strings; "
        "33 preserve intentional duplicate creature IDs; off-race guests recorded), 21 story boss profiles (7 with documented "
        "JP mechanics; final Caliban recorded at Realm Depth 63 per installed 2.0 achievement), 105 Nether Boss profiles "
        "(class/race, trait tiers, materials, fixed-team notes and strategy from the JP Wiki), 300 Gate of the Gods "
        "Avatar-backed template encounters (summonable Avatar stats/class/ultimate spell + wiki challenge traits + recorded "
        "65% global indirect damage reduction + representative draw from the realm Roaming-race companion pool; template only), "
        "and 10 False God profiles (6 documented body parts and per-boss mechanics). Confidence, stats policy, provenance and "
        "unmodeled notes are stored per scenario."
    )
    scenario_gaps = [
        "Scenarios: Story bosses, Nether Bosses and False Gods have no documented base stats, levels or fixed companion rosters in structured data; their scenarios remain profile-only (no waves) and the simulator falls back to the training dummy with a warning. Documented class/race, trait tiers, materials, parts, mechanics and strategy are recorded for reference only.",
        f"Scenarios: Gate of the Gods has no separately published Gate-god stat block; the god enemy is an Avatar-backed template using the summonable Avatar's base stats/class/ultimate spell with benchmark isBoss multipliers ({PROXY_BOSS_MULTIPLIERS}), and enemies 2-6 are a representative draw from pool from the realm's documented Roaming-race pool rather than the game's exact random companions. Gate challenge traits (30 gods; Caliban is an extra fight outside the 30-god Ascension set) and the 65% global indirect damage reduction are attached/applied in simulation (27/30 challenge traits modeled, 3 unmodeled; some approximate), while companions remain a representative draw from pool and the ultimate spell is not simulated as a separate boss action.",
        "Scenarios: Rodian Creature Master teams come from the Siralim Wiki's legacy wiki table (sourced from Aster's Steam guide); personal names are canonicalized from installed 2.0 master strings, and teams/fusions/off-race guests may differ in 2.0 or under Realm Instability. Labeled confidence 'template'. "
        f"{master_duplicate_teams} of {master_count} teams intentionally repeat creature IDs as listed in the wiki table; duplicates are preserved and allowed in Master waves, and {master_guest_teams} teams include off-race guests recorded per team.",
        "Scenarios: Realm representative packs and family stacks are deterministic roster-derived samples from documented Roaming races / 6-of-race object encounters, not exact game encounter tables. Realm generation is procedural and the game publishes no exact enemy level curve, object-encounter species weights, trait/gem rolls or Realm Instability property weights/magnitudes; these are not invented.",
        "Simulator: Story boss mechanics, False God six-part behaviors and Nether Boss trait tiers/fixed-team notes remain reference-only profiles because base stats/levels are undocumented; Gate companions are a representative draw from pool and the Gate ultimate spell is not simulated as a separate boss action. Realm Instability property weights/magnitudes, fusion probabilities and exact enemy level curves are not modeled or invented.",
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
