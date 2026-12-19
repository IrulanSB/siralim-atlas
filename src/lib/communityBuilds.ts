// Community builds from Gamer of Passion's "Siralim Ultimate: Community Build Directory"
// (https://gamerofpassion.com/siralim-ultimate-build-directory, updated Nov 2026) - credited to their Discord authors.
// Summaries + external Siralim Planner links only; full setups live at the links.
export interface CommunityBuild { name: string; spec: string; stage: string; stageLabel: string; rd: number; credit: string; experimental: boolean; desc: string; creatures: string; link: string }

export const COMMUNITY_BUILDS: CommunityBuild[] = [
  {
    "name": "Chain Lightning Evoker",
    "spec": "Evoker",
    "stage": "guilds",
    "stageLabel": "Guilds → RD 415+",
    "rd": 415,
    "credit": "Overzealous",
    "experimental": false,
    "desc": "Styx Banshee casts Summon Animated Gem at the start of battle, and that triggers the Chain Lightning spell sitting in its artifact. Whatever survives gets caught by the next Chain Lightning bounce, and Evoker's Mirror Image, Echo and Burst perks make every cast hit harder. If the enemy does get to hit your team, The Lost dies first (because of Blue Tether) and Imp Bishop revives it right away. Master of Phase Warriors makes the whole team immune to reflect damage and debuff damage, and Lich Necromancer keeps the summon spell gems from using up charges.",
    "creatures": "Phase Champion, Styx Banshee, Imp Bishop, Unguided Psychic, The Lost, Lich Necromancer",
    "link": "https://berated-bert.github.io/siralim-planner/?b=672c0de2dfb0aa1b1b10bc259927f4085a26d9ef486ba11fd9529cf079b511ba04c99c92f7628247b5bcddbe731e3cb8cb389efc03ae&s=EV&a=TBOCAEWRMASAGDE&r=______"
  },
  {
    "name": "Never Battle, Never Lose (Occultist Evoker)",
    "spec": "Evoker",
    "stage": "gotg",
    "stageLabel": "Gate of the Gods → RD 240+",
    "rd": 245,
    "credit": "Westrah",
    "experimental": false,
    "desc": "Everything happens before the enemy gets a turn. Cana makes your first three damaging Spell Gems go off automatically at the start of battle, and Master of Occultists makes every spell cast one extra time for free. Clawing Cockatrice turns the last three creatures into Occultists at the start of battle, so the Mastery trait still works with Shallan, Living Arbiter and Arcus Vulpes in the team. After that Eve, Phantasm, Bombshell, Lab Assistant and Metaphysics stack the damage until the board is gone. An earlier version of it went from Realm Depth 220 to 320 in about three hours.",
    "creatures": "Zealot Occultist, Occultist Spellbinder, Raptor Occultist, Shallan, Living Arbiter, Arcus Vulpes",
    "link": "https://berated-bert.github.io/siralim-planner/?b=bc0b4e603921229b7f176ee9603921dcbd67b47936bfedcff079b582867309aa3360392161dd0709aa33a260ecfbbd94c99c92975ec0&s=EV&a=SOOTBHTBNSMGINP&r=ahalewvnareh"
  },
  {
    "name": "Greater Demons: Idle Hands",
    "spec": "Demonologist",
    "stage": "guilds",
    "stageLabel": "Guilds → RD 415+",
    "rd": 415,
    "credit": "JL",
    "experimental": false,
    "desc": "As the name suggests, the idea is to do nothing and let your demons do the work. Every Greater Demon except Satanachia is on the team, and the main piece is Lucifer forcing 3 hits at the start of each turn. The engine is Treat Imling. While it is dead, its Crazy Idea trait casts a random spell at the start of every enemy turn, and Controlled Chaos makes that spell come from Gravebound Eidolon's Spell Gems. With Dying Wish there, your whole team gets a turn whenever an enemy even tries to act, attacking and stealing stats every time. All those stolen stats then turn into damage through Voracity, Crosswinds and Exalted Detriment. It has been pushed to Realm Depth 1335.",
    "creatures": "Lunar Hemomancer, Genaros, Vulcanar, Torun, Gravebound Eidolon, Treat Imling",
    "link": "https://berated-bert.github.io/siralim-planner/?b=0abd9eb1236efc03ae99d93699a26c29ae285730ba3cc461facc78b7566c48571159fc8a46a078198a61537aa08a0fcddd0e39c24a96&s=DM&a=BMPNMLMOCFABWRK&r=susaarlpehit&n=___137707________04d044_____"
  },
  {
    "name": "Belphegor Leaving (Demonologist Wormhole Loop)",
    "spec": "Demonologist",
    "stage": "guilds",
    "stageLabel": "Guilds → RD 415+",
    "rd": 540,
    "credit": "HideoKojima",
    "experimental": true,
    "desc": "Demonologist is the one spec that gets something out of minions leaving. Three of its perks trigger on it: Demonic Consumption, Drained Essence and Final Summoning, which makes a Greater Demon cast a powerful spell as it goes away. With Belphegor on a Sorcery Mimic, that spell is Steel Storm, and on a normal Demonologist run it ends about half of all battles right at the start. Void Shift passes a leaving Greater Demon to another of your creatures, so someone always has Belphegor. The team then keeps casting Wormhole into its own party, so the enemies never get a turn.",
    "creatures": "Unguided Psychic, Mimic, Rift Watcher, Raven Acolyte, Zonte, Nix Informer",
    "link": "https://berated-bert.github.io/siralim-planner/?b=f079b5670bf2aa1b1b4a40c11183f04d2b78848e8b_6da3827fff82b47936bc0b4e6cb12bda6811e2dfb0f3ee8079d64bc99c92&s=DM&a=MDCDOACAETBOTBF&r=_ic____&n=____________435bab_____"
  },
  {
    "name": "Universal Challenge-Spec Clear ('Lazy')",
    "spec": "Any specialization",
    "stage": "gotg",
    "stageLabel": "Gate of the Gods → RD 240+",
    "rd": 245,
    "credit": "TMaz94, with macro tips from Kaja Rainbow",
    "experimental": false,
    "desc": "A 3-creature team that does not care about stats and is immune to damage. It can ascend every specialization in the game, including the two challenge specs (Deprived and Pariah). The trick is Genetic Anomaly, which keeps using fused traits even under Deprived's restrictions. The build is set up around a macro, so most fights come down to holding the action button.",
    "creatures": "Only 3 creatures (Phase Executioner, Kalasag and Mumu), so it also works for Pariah. Their gear, spells and the macro are under Full setup below",
    "link": "https://berated-bert.github.io/siralim-planner/?b=faf5a1_c99c926943f66151cbaa1b1b7f89e9711bb2137707_________&a=ASABMFPMGWDHFAF&r=______"
  },
  {
    "name": "Singularity Shellbust",
    "spec": "Druid",
    "stage": "post-story",
    "stageLabel": "Post-story → RD 65+",
    "rd": 90,
    "credit": "Memento, build inspired by Werewoof's original version",
    "experimental": false,
    "desc": "Everything revolves around casting Shellbust at the start of the battle. Shellbust ignores defense, so it keeps up very well the deeper you go. You only need 4 creatures and no perks at all, which means it works long before your specialization's perk tree is complete.",
    "creatures": "Only 4 creatures: Imp Hexer, Feet Animation, Terra Vulpes and Whitestar Gemling",
    "link": "https://berated-bert.github.io/siralim-planner/?b=9172916ce519c99c9247b5bc128f48_55d56a10e172_4d025006301290d49b______&s=DR&a=INMEVHEVPBMAWRM&r=ewehvnal__"
  },
  {
    "name": "The '4080' Dual-Engine",
    "spec": "Any specialization",
    "stage": "guilds",
    "stageLabel": "Guilds → RD 415+",
    "rd": 415,
    "credit": "JavaX",
    "experimental": false,
    "desc": "This is really two builds in one. The first part farms trash mobs on turn 0 with the ethereal Ultimate Spell (Heat Beam) of the Avatar creature 4080. The second part is a Griffon/Stoke setup that only comes into play against tougher Nether Bosses and False Gods, where Provoke chains stack Burning damage exponentially. It needs only 5 anointments and works with any specialization.",
    "creatures": "4080 (fused with Raven Acolyte) plus 5 Griffons: Silverclaw Griffon, Griffon Dreamfinder, Razorfoot Griffon, Griffon Screecher and Griffon Veteran. Every Griffon is fused with Dreadful Efreet for its Stoke trait",
    "link": "https://berated-bert.github.io/siralim-planner/?b=b13cf77b5b9853084fe896eb7b5b98b3c4e861c3b67b5b98e6bea02be7bd7b5b984460785b0ba47b5b98887570e5e0f97fff829ab67d&a=CAFDMNPMCPMGPML&r=______"
  },
  {
    "name": "Permanent Invisibility (Corsac)",
    "spec": "Inquisitor",
    "stage": "guilds",
    "stageLabel": "Guilds → RD 415+",
    "rd": 415,
    "credit": "Westrah, with corrections from TMaz94",
    "experimental": false,
    "desc": "The Corsac trait fires off a wall of spells right at the start of the battle, and most fights end before the enemy moves. If something survives, your whole team is permanently Invisible (100% dodge), immune to spell damage and debuffs, and takes 95% less damage on top of that. Nightstalker (a Trickster anointment since patch 2.0) makes all six creatures Invisible at the start of battle. It is not really tied to Inquisitor either, a few tweaks and it fits other spellcasting specs.",
    "creatures": "Drifting Shade, Wandering Shade, Hoar Shade, Venedon, Onyx Carbuncle, Omnipotent Deity",
    "link": "https://berated-bert.github.io/siralim-planner/?b=0f09ed951c5491269befa1c2951c54f079b5bc9709951c54d85b967e6677dcbd676be4a0112fafd70e53975ec074eccfc99c92a5de00&s=IN&a=EVFEVGEVHEVP&r=vnalahitfleh"
  },
  {
    "name": "Self-Poison Timewalk Loop",
    "spec": "Toxicologist",
    "stage": "gotg",
    "stageLabel": "Gate of the Gods → RD 240+",
    "rd": 340,
    "credit": "KideoHojima, with debugging help from zt_mugi",
    "experimental": true,
    "desc": "This one builds on the Robodomi immortality trick. Your Timewalk Spell Gems carry the Cast on Heal property. Timewalk makes your creatures take Poison damage, that triggers Naivety, and Naivety casts Timewalk again. The loop never ends as long as the heal from Katarina's Return exactly matches the damage taken each cycle. It is strong enough for the Gate of the Gods, Realm Instability 5 and False Gods.",
    "creatures": "Only 2 creatures: Mechto (with Everglow as its artifact trait) and Blipzor, fused with Ice Salamander for Naivety and with Katarina's Return as its artifact trait",
    "link": "https://berated-bert.github.io/siralim-planner/?b=9d7a76_eee5461eee124f0f465a5cc5____________&s=TX&a=CLCBMOSBAASK&r=______"
  },
  {
    "name": "Animator: Provoke Stack",
    "spec": "Animator",
    "stage": "post-story",
    "stageLabel": "Post-story → RD 65+",
    "rd": 90,
    "credit": "ProbablyShawn, with community refinements from AlienPrimate",
    "experimental": false,
    "desc": "Provoke triggers stat gains on the Animatus, which keeps growing until it flattens whatever is in front of it. Most of the damage comes from spells enchanted with Generous, but attacks work fine as a second source too, since the Animatus gains all stats from creature deaths anyway. It is built to be doable by RD 140 without exotics or rare materials, and it holds up at Realm Instability 5 until the False Gods. A good starting point if you are new to the spec.",
    "creatures": "Lich Shadowcaster, Terror Wight, Animatus, Maniac Mutant, Nix Shadowjumper, Calumnier Fop. 5 artifact trait slots are left open for you to fill (good options are Mimic, Nix Informer, Exiled/Spry Satyr or Apis Protector).",
    "link": "https://berated-bert.github.io/siralim-planner/?b=a5d101e2dfb0_496ec09a47e6_32fa38_8e91773d4d3911ba04_cc53aa670bf27523ebfc03ae1e7577_&s=AN&r=______"
  },
  {
    "name": "Witch Doctor Inner Destruction Build (Very Good!)",
    "spec": "Witch Doctor",
    "stage": "story",
    "stageLabel": "Story → RD 1–64",
    "rd": 61,
    "credit": "HideoKojima",
    "experimental": false,
    "desc": "From the Community Comedy Compendium thread, where players post their funniest builds. The joke is that it works well enough to ascend Witch Doctor with, which players said could not be done. Inner Destruction is a spell you can never cast yourself. Instead, enemies have a 20% chance to cast it at the start of their turns, and it hurts whoever casts it. This build puts it on every one of your creatures and lets the enemies beat themselves up, which is about as Witch Doctor as it gets.",
    "creatures": "Phase Knight, Pontiff of Luck, Ashmouth Cerberus",
    "link": "https://berated-bert.github.io/siralim-planner/?b=670bf2f079b5_157a53__d2956c___________&s=WD&r=_eh____"
  },
  {
    "name": "Oooops All Herblings (Grovetender Evolution Heal Loop)",
    "spec": "Grovetender",
    "stage": "guilds",
    "stageLabel": "Guilds → RD 415+",
    "rd": 415,
    "credit": "AlienPrimate, based on an idea by Snacks",
    "experimental": false,
    "desc": "A creature that turns into a Herbling through Evolution keeps its own stats but gets every Herbling and Grovetender bonus on top. This version sets that off on its own at the start of battle. The Necro Grimoire summons the minions, gains Belphegor and gets Animated Gem and Animated Weapon. Its fused Gem Blade trait then casts the spell in its artifact slot, Evolution, on the whole team. It then attacks, and because it is Cursed, that costs it Health and starts a heal loop through Katarina's Return, Charity and Mender's Oath, and every heal feeds more stats, buffs and minions into the Herblings.",
    "creatures": "Herbling, Necro Grimoire, Apis Protector, Soulwarper, Clawing Cockatrice, Pit Guard",
    "link": "https://berated-bert.github.io/siralim-planner/?b=2c1e7b_5a5cc5085a269927f406989b04d04404e697255cb1d41fef9a79b61e3cb8c99c92496ec094e31900a09213770704e697&s=GR&a=CLJTBOSBADOADMN&r=______"
  },
  {
    "name": "Hell Knight Renaissance (Brownie One-Punch Attack Build)",
    "spec": "Hell Knight",
    "stage": "guilds",
    "stageLabel": "Guilds → RD 415+",
    "rd": 415,
    "credit": "HideoKojima",
    "experimental": false,
    "desc": "Attack has a reputation as one of the weakest stats and Hell Knight as a weak spec, and this build sets out to prove both wrong. The base is the classic Hell Knight team with Asura Gutslasher in the first slot. The secret ingredient is Master of Brownies, which pre-2.0 was a pretty boring sigil. In 2.0 it is the only thing that gives your creatures loads of extra attacks that also work with One-Punch Snowman. Sidewinder gives the first creature 15 separate attack chains at the start of every battle, each with over 15 extra attacks, and One-Punch Snowman squashes each chain into one huge hit. Hell Knight makes every attack hit all enemies, so each chain can do up to 95 million damage, and very little survives that. It handles Realm Depth grinding, trash and bosses alike, and holds up in Realm Instability 5 and False God fights.",
    "creatures": "Brownie Captain, Centaur Duelist, Clamorous Cockatrice, Feeling Arbiter, Phase Knight, One-Punch Snowman",
    "link": "https://berated-bert.github.io/siralim-planner/?b=a27a353d043cb210c8098954541bc4cb389ea42accc99c92462d13a780988852cfe2dfb0670bf2f079b5da6811c46e3e9376cbd8f780&s=HK&a=ASATBLTBOTBFINH&r=ic_____"
  },
  {
    "name": "Siegemasterless Siegemaster (Mermaid Guardian Defense Loop)",
    "spec": "Mermaid",
    "stage": "guilds",
    "stageLabel": "Guilds → RD 415+",
    "rd": 415,
    "credit": "HideoKojima",
    "experimental": false,
    "desc": "This build turns the Benthic Guardian into one of the best support casters in the game. The Guardian's spell potency is based on its Defense, and the Anger Management anointment makes it cast Chrysalis on itself and its neighbours every time they are healed, even if they already died once that battle. Chrysalis gives a massive amount of Defense and sends the target to the bottom of the Timeline, which triggers Hums of Encouragement, so the Guardian heals them again. Impenetrable Shell adds 10% of all healing the Guardian receives to its Defense. Every heal makes the Guardian tankier and its spells stronger, so the team grows to Siegemaster levels of Defense without being a Siegemaster. The Guardian can heal for millions per cast, and that is with the healing cut from Mender's Oath.",
    "creatures": "Phase Knight, Pit Guard, Benthic Guardian, Pit Guard, Nephilim Cleric",
    "link": "https://berated-bert.github.io/siralim-planner/?b=670bf2f079b5c99c9200a09271f660d0da7a7d7b9d_13933a00a0923eccb553084f255cb1eee54687eac1___&s=MD&a=DOAINEASKASA&r=__sujt__"
  },
  {
    "name": "Pseudo-Infinite Holiday Spirit Loop (Purgatorian)",
    "spec": "Purgatorian",
    "stage": "guilds",
    "stageLabel": "Guilds → RD 415+",
    "rd": 415,
    "credit": "HideoKojima",
    "experimental": false,
    "desc": "Another one from the Community Comedy Compendium thread, and essentially a pseudo-infinite build. Purgatorian is the spec that benefits from your creatures being dead, and this team is built to keep dying and coming back. Holiday Spirit, fused onto five of the six creatures, gives each one a 50% chance to die at the start of every turn and, once dead, a 50% chance to come back with half its Health. Dusk Ossein makes every resurrection bring back 100% extra Health and raises Maximum Health by whatever goes over the cap. The four Diabolic Horde creatures share and boost each other's Health, Ancestral Phoenix brings your team back when one of your creatures kills an ally, and Royal Phoenix can push resurrected creatures to the top of the Timeline.",
    "creatures": "Diabolic Commander, Diabolic Nemesis, Dusk Ossein, Diabolic Rebel, Royal Phoenix, Calumnier Fop",
    "link": "https://berated-bert.github.io/siralim-planner/?b=0639c44f7bd0_56d2de4f7bd0_a4b0ee4f7bd0_fbdb5e4f7bd0_3622d385819e_fc03ae4f7bd0_&s=PU&a=ASAINN&r=______"
  },
  {
    "name": "Phase Warrior Siegemaster (Stellar Flare and False Beliefs)",
    "spec": "Siegemaster",
    "stage": "post-story",
    "stageLabel": "Post-story → RD 65+",
    "rd": 90,
    "credit": "Oscanius757",
    "experimental": false,
    "desc": "A simple two-race Siegemaster team: six Phase Warriors, each fused with an Amaranth, all under the Master of Phase Warriors sigil, which makes them immune to indirect damage. The Amaranth traits pile on Defense (Jailbreak, Soulstone Splinter, Incandescence) and turn it into damage (Exalted Detriment, Memento Mori, and Collective Unconscious converts every Defense gain into Attack). Damage comes from two Life spells. Stellar Flare gets 10% stronger every time the caster defends or provokes, and Barbearian and Wallflower keep the team provoking and casting for free. False Beliefs hits enemies for all the Health they have recovered that battle. Resilience Aura, Steadfast Resilience and Solace give the team plenty of sustain. Ran from about Realm Depth 80 up to 608.",
    "creatures": "Phase Champion (Planetary Amaranth), Phase Executioner (Stardust Amaranth), Phase Spellblade (Lost Amaranth), Phase Paladin (Amaranthine), Phase Marauder (Nexus Amaranth), Phase Rogue (Enclave Amaranth)",
    "link": "https://berated-bert.github.io/siralim-planner/?b=672c0d4eeb27a5de00faf5a1198a61aa1b1bbddc79e7c1a9b1236eeee26d8da5ad53084f9f4705c6cbe68daa184866243eccb5e2dfb0&s=SM&r=arcritjtlpew&n=___f1ca4b__87eac1________176ee9"
  }
];
