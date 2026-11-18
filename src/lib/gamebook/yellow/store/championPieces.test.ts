import { describe, it, expect, afterEach, beforeEach, vi } from "vitest"
import { hydratePlayer, getPlayer, setActiveWorld, clearReplayContext } from "./playerStore"
import {
    freezeTeam, championToInstance, startTrainerBattle, startHofBattle, startNgPlusFinalBattle, submitPlayerAction, getSnapshot, endBattle,
} from "./battleStore"
import { emptySave, parseSave, type ChampionMon } from "../storage/save"
import { freezeChampionTeam } from "../admin/progressionRecipe"
import { buildHubTeam, type RegistryPlayer } from "../data/playerArena"
import { equippedPieceOf, craftPrecision, type CraftedItem, type CraftStat, type PieceData } from "../data/artisane"
import { createMonInstance } from "../battle/factory"
import { createBattle, resolveTurn, type PlayerAction } from "../battle/engine"
import { fullStats } from "../battle/stats"
import { ivTotal } from "../data/ivConfig"
import { getSpecies } from "../data/species"
import type { MonInstance } from "../battle/types"

// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// COPIES DES ÉQUIPES NORMALES JOUÉES PAR L'IA (Sartay, 18/11/2026 — décision D2 : « les copies portent les pièces »)
// Hall of Fame de la Ligue, champions d'arène, fantômes du run 2, double de la Salle dorée (ngplusOldTeam) et reflets des duels
// (registry → buildHubTeam). Ce que ces tests figent :
//   • au GEL, les stats figées ne contiennent JAMAIS la pièce (I2) et la pièce est attachée à part, bornée ;
//   • à la RECONSTRUCTION (championToInstance, buildHubTeam), la pièce est reposée (bornée : copie venue du serveur) → fullStats
//     l'applique par-dessus, PV max réel compris, et le moteur la tire à chaque tour ;
//   • aucune double application de la pièce PV : la copie a EXACTEMENT les PV max de l'original ;
//   • une copie SANS pièce est gelée et reconstruite exactement comme avant (aucune clé en plus).
// ════════════════════════════════════════════════════════════════════════════════════════════════════════

const P = (stat: CraftStat, pct: number, precision: number): PieceData => ({ stat, pct, precision })
const maxHp = (m: MonInstance) => fullStats(m, getSpecies(m.speciesId)!).hp
const mk = (uid: string, extra: Partial<MonInstance> = {}): MonInstance =>
    ({ ...createMonInstance("rochison", 40, { moveIds: ["charge"], ivs: 15 }), uid, ...extra })
const weak = (uid = "foe-1"): MonInstance => ({ ...createMonInstance("plumiot", 2, { moveIds: ["charge"] }), uid, currentHp: 1 })
const piece = (id: string, uid: string, stat: CraftStat, pct: number, precision: number, equipped = true): CraftedItem =>
    ({ id, name: `Pièce ${id}`, stat, pct, precision, boundUid: uid, boundName: "Rochison", boundSpeciesId: "rochison", equipped })
const load = (o: Parameters<typeof hydratePlayer>[0]) => hydratePlayer({
    team: [], pc: [], items: {}, reps: 5000, repsCap: 10000, badges: ["plante", "roche", "feu", "ancre", "elec", "eau"] as never,
    defeatedTrainers: [], isChampion: true, introSeen: true, craftedItems: undefined, craftsUsed: undefined, craftReady: undefined,
    fusionChampionRoster: undefined, fusionRoster: [], thief: null, ...o,
})
/** Joue l'attaque 0 jusqu'à la fin du combat solo (finishBattle est appelé par le store). */
const playOut = () => {
    for (let i = 0; i < 40 && getSnapshot().battle?.phase !== "ended"; i++) submitPlayerAction({ kind: "move", moveIndex: 0 })
    return getSnapshot().battle!
}
const MOVE0: PlayerAction = { kind: "move", moveIndex: 0 }

beforeEach(() => { vi.stubGlobal("fetch", async () => ({ ok: false, status: 503, json: async () => ({}) })) }) // aucun réseau
afterEach(() => { endBattle(); setActiveWorld("live"); clearReplayContext(); vi.unstubAllGlobals() })

describe("GEL (freezeTeam / snapshotTeam / freezeChampionTeam) : stats SANS pièce, pièce attachée à part", () => {
    const bare = mk("a")

    it("pièce PV : les stats figées sont celles du Daemon SANS pièce, la pièce est attachée telle quelle", () => {
        const withHp = { ...bare, signatureItem: P("hp", 40, 100) }
        const [f] = freezeTeam([withHp])
        const [ref] = freezeTeam([bare])
        expect(f.stats).toEqual(ref.stats)                 // avant : stats.hp = PV max pièce comprise (puis ×1,4 encore à la reconstruction)
        expect(f.stats.hp).toBeLessThan(maxHp(withHp))     // l'original porte bien +40 % de PV
        expect(f.signatureItem).toEqual(P("hp", 40, 100))
    })

    it("pièce Attaque ALLUMÉE au moment du gel (drapeau du tour) : rien n'entre dans les stats", () => {
        const lit = { ...bare, signatureItem: P("atk", 40, 100), sigActive: true } as MonInstance
        const [f] = freezeTeam([lit])
        expect(f.stats).toEqual(freezeTeam([bare])[0].stats)
        expect(f.signatureItem).toEqual(P("atk", 40, 100))
    })

    it("Daemon SANS pièce : gel identique à avant (aucune clé signatureItem)", () => {
        const [f] = freezeTeam([bare])
        expect("signatureItem" in f).toBe(false)
        const s = fullStats(bare, getSpecies("rochison")!)
        expect(f).toStrictEqual({
            speciesId: "rochison", nickname: undefined, level: 40, shiny: undefined,
            stats: { hp: s.hp, atk: s.atk, def: s.def, spe: s.spe, spc: s.spc }, moves: ["Charge"],
        })
    })

    it("bornes au gel : pct/précision hors bornes ramenés, stat inconnue ignorée, pièce PV à 100 %", () => {
        const team = [
            { ...bare, uid: "x1", signatureItem: P("def", 500, 1000) },
            { ...bare, uid: "x2", signatureItem: { stat: "chance", pct: 40, precision: 100 } as unknown as PieceData },
            { ...bare, uid: "x3", signatureItem: P("hp", 25, 30) },
        ]
        const [a, b, c] = freezeTeam(team)
        expect(a.signatureItem).toEqual(P("def", 40, 100))
        expect("signatureItem" in b).toBe(false)
        expect(c.signatureItem).toEqual(P("hp", 25, 100))
    })

    it("freezeChampionTeam (outil admin, Dôme, records) suit EXACTEMENT la même règle que freezeTeam", () => {
        const team = [{ ...bare, signatureItem: P("hp", 40, 100) }, { ...bare, uid: "b", signatureItem: P("spc", 30, 55) }, bare]
        const a = freezeChampionTeam(team), b = freezeTeam(team)
        expect(a.map((m) => m.stats)).toEqual(b.map((m) => m.stats))
        expect(a.map((m) => m.signatureItem)).toEqual([P("hp", 40, 100), P("spc", 30, 55), undefined])
        expect("signatureItem" in a[2]).toBe(false)
    })
})

describe("RECONSTRUCTION (championToInstance) : la pièce est reposée, bornée, appliquée PAR-DESSUS les stats figées", () => {
    const bare = mk("a")
    const frozenOf = (m: MonInstance): ChampionMon => freezeTeam([m])[0]

    it("pièce PV : PV max ET PV courants = ceux de l'original (aucune double application)", () => {
        const orig = { ...bare, signatureItem: P("hp", 40, 100) }
        const copy = championToInstance(frozenOf(orig), 0)
        expect(copy.frozenStats).toEqual(frozenOf(bare).stats)    // la photo reste génétique
        expect(copy.signatureItem).toEqual(P("hp", 40, 100))
        expect(maxHp(copy)).toBe(maxHp(orig))                     // floor(PV × 1,4), une seule fois
        expect(copy.currentHp).toBe(maxHp(copy))                  // part du PV max RÉEL (avant : PV figés)
        expect(maxHp(copy)).toBeGreaterThan(copy.frozenStats!.hp)
    })

    it("pièce Attaque : la stat ne monte que si le tirage du tour l'allume, et alors exactement comme l'original", () => {
        const orig = { ...bare, signatureItem: P("atk", 40, 60) }
        const copy = championToInstance(frozenOf(orig), 0)
        const sp = getSpecies("rochison")!
        expect(fullStats(copy, sp).atk).toBe(copy.frozenStats!.atk)
        expect(fullStats({ ...copy, sigActive: true }, sp).atk).toBe(fullStats({ ...orig, sigActive: true }, sp).atk)
        expect(copy.currentHp).toBe(copy.frozenStats!.hp)         // une pièce Attaque ne touche pas aux PV
    })

    it("copie venue du SERVEUR : pièce bornée à la reconstruction ; stat inconnue → aucune pièce", () => {
        const raw = (signatureItem: unknown): ChampionMon => ({ ...frozenOf(bare), signatureItem } as ChampionMon)
        expect(championToInstance(raw({ stat: "eva", pct: 100, precision: 999 }), 0).signatureItem).toEqual(P("eva", 40, 100))
        expect(championToInstance(raw({ stat: "spe", pct: 3, precision: 1 }), 0).signatureItem).toEqual(P("spe", 10, 20))
        expect(championToInstance(raw({ stat: "hp", pct: 40, precision: 20 }), 0).signatureItem).toEqual(P("hp", 40, 100))
        const junk = championToInstance(raw({ stat: "luck", pct: 40, precision: 100 }), 0)
        expect("signatureItem" in junk).toBe(false)
        expect(junk.currentHp).toBe(junk.frozenStats!.hp)
    })

    it("champion SANS pièce : reconstruit exactement comme avant", () => {
        const f = frozenOf(bare)
        const copy = championToInstance(f, 2)
        expect("signatureItem" in copy).toBe(false)
        expect(copy.currentHp).toBe(f.stats.hp)
        expect(copy.uid).toBe("hof-2-rochison")
    })

    it("en combat : la copie TIRE sa pièce à chaque tour et frappe exactement comme l'original (même pièce)", () => {
        // L'adversaire n'a que Charge. Précision 100 → aucun tirage consommé : les trois combats suivent le même flux aléatoire.
        const foe = (m: MonInstance) => ({ ...m, owned: false })
        const tank = (): MonInstance => ({ ...createMonInstance("cailloutchi", 60, { moveIds: ["charge"] }), uid: "me" })
        const hit = (enemy: MonInstance) => {
            const s0 = createBattle([tank()], [enemy], { isWild: false, seed: 4242, aiLevel: "trainer" })
            const s1 = resolveTurn(s0, MOVE0)
            return { lost: s0.player.team[0].currentHp - s1.player.team[0].currentHp, sig: s1.enemy.team[0].sigActive }
        }
        const orig = { ...bare, signatureItem: P("atk", 40, 100) }
        const copy = hit(championToInstance(frozenOf(orig), 0))
        const original = hit(foe(orig))
        const plain = hit(championToInstance(frozenOf(bare), 0))
        expect(copy.sig).toBe(true)
        expect(copy.lost).toBe(original.lost)
        expect(copy.lost).toBeGreaterThan(plain.lost)
        expect(plain.sig).toBeUndefined()                       // sans pièce : rien n'est tiré ni écrit
    })
})

describe("SAVE : le double de la Salle dorée (ngplusOldTeam) garde sa pièce, bornée, à travers parseSave", () => {
    it("aller-retour JSON : pièce gardée et bornée ; ancienne équipe sans pièce relue à l'identique", () => {
        const [withPiece, without] = freezeTeam([{ ...mk("a"), signatureItem: P("spc", 30, 55) }, mk("b")])
        const save = {
            ...emptySave(),
            ngplusOldTeam: [
                withPiece,
                without,
                { ...without, signatureItem: { stat: "def", pct: 99, precision: 2 } },
                { ...without, signatureItem: { stat: "luck", pct: 10, precision: 50 } },
            ],
        }
        const parsed = parseSave(JSON.parse(JSON.stringify(save))).ngplusOldTeam!
        expect(parsed).toHaveLength(4)
        expect(parsed[0].signatureItem).toEqual(P("spc", 30, 55))
        expect(parsed[0].stats).toEqual(withPiece.stats)
        expect("signatureItem" in parsed[1]).toBe(false)
        expect(parsed[2].signatureItem).toEqual(P("def", 40, 20))
        expect("signatureItem" in parsed[3]).toBe(false)
        // Une save d'avant (aucune pièce nulle part) se relit exactement comme avant.
        const legacy = parseSave(JSON.parse(JSON.stringify({ ...emptySave(), ngplusOldTeam: [without] }))).ngplusOldTeam!
        expect(legacy[0]).toStrictEqual({ ...without, nickname: undefined, shiny: undefined })
    })
})

describe("STORE : les gels réels du jeu portent la pièce de l'équipe (reposée par le sac après chaque combat)", () => {
    it("sacre de la Ligue (snapshotTeam → Hall of Fame) : pièce gelée, stats sans pièce", () => {
        load({ team: [mk("a")], craftedItems: [piece("p1", "a", "hp", 40, 100)] })
        startTrainerBattle(getPlayer().team, [weak()], 11, { trainerId: "y_ligue_maitre", reward: 0 })
        expect(playOut().outcome).toBe("win")
        const run = getSnapshot().championRun
        expect(run).not.toBeNull()
        expect(run!.team[0].signatureItem).toEqual(P("hp", 40, 100))
        expect(run!.team[0].stats).toEqual(freezeTeam([mk("a")])[0].stats)
        // Rejoué par un autre joueur : mêmes PV max que l'original (pièce comprise, une seule fois).
        expect(maxHp(championToInstance(run!.team[0], 0))).toBe(maxHp(getPlayer().team[0]))
    })

    it("conquête d'une arène (snapshotTeam → champions d'arène) : idem", () => {
        load({ team: [mk("a")], badges: [] as never, craftedItems: [piece("p1", "a", "def", 30, 70)] })
        startTrainerBattle(getPlayer().team, [weak()], 12, { trainerId: "y_arena_druide", reward: 0 })
        expect(playOut().outcome).toBe("win")
        const arena = getSnapshot().arenaRun
        expect(arena?.badgeId).toBe("plante")
        expect(arena!.team[0].signatureItem).toEqual(getPlayer().team[0].signatureItem)
        expect(arena!.team[0].stats).toEqual(freezeTeam([mk("a")])[0].stats)
    })

    it("double de la Salle dorée (freezeTeam au lancement du run 2) : l'adversaire porte la pièce, PV max réels", () => {
        load({ team: [mk("a")], craftedItems: [piece("p1", "a", "hp", 40, 100)] })
        const oldTeam = freezeTeam(getPlayer().team)   // = YellowDevClient.launchNewGamePlus
        expect(oldTeam[0].signatureItem).toEqual(P("hp", 40, 100))
        expect(startNgPlusFinalBattle(oldTeam)).toBe(true)
        const foe = getSnapshot().battle!.enemy.team[0]
        expect(foe.signatureItem).toEqual(P("hp", 40, 100))
        expect(foe.currentHp).toBe(maxHp(getPlayer().team[0]))
    })

    it("défi du Hall of Fame contre une équipe reçue du serveur : la pièce est bornée avant le combat", () => {
        load({ team: [mk("a")] })
        const served = [{ ...freezeTeam([mk("z")])[0], signatureItem: { stat: "eva", pct: 100, precision: 100 } }] as ChampionMon[]
        expect(startHofBattle("test", served)).toBe(true)
        expect(getSnapshot().battle!.enemy.team[0].signatureItem).toEqual(P("eva", 40, 100)) // avant : Esquive 100 % = intouchable
    })
})

describe("REFLETS DES DUELS : registry (equippedPieceOf) → buildHubTeam", () => {
    it("equippedPieceOf : la DERNIÈRE pièce équipée liée à l'uid, effective (précision qui suit le Daemon) et bornée", () => {
        const m = { uid: "a", ivs: { hp: 10, atk: 10, def: 10, spe: 10, spc: 10 }, shiny: false }
        const items = [
            piece("p1", "a", "atk", 30, 40),
            piece("p2", "a", "spc", 20, 25),                 // la plus récente des équipées (même règle que l'hydratation)
            piece("p3", "a", "def", 40, 90, false),          // rangée au sac
            piece("p4", "b", "hp", 40, 100),                 // un autre Daemon
        ]
        const live = craftPrecision("spc", ivTotal(m.ivs), false)
        expect(equippedPieceOf(items, m)).toEqual(P("spc", 20, Math.max(25, live)))
        expect(equippedPieceOf(items, { ...m, shiny: true })).toEqual(P("spc", 20, 100)) // devenu shiny → 100 %
        expect(equippedPieceOf(items, { ...m, uid: "c" })).toBeUndefined()
        expect(equippedPieceOf(undefined, m)).toBeUndefined()
        expect(equippedPieceOf([{ ...piece("p5", "a", "atk", 40, 100), stat: "luck" as CraftStat }], m)).toBeUndefined()
        expect(equippedPieceOf([piece("p6", "a", "def", 400, 1000)], m)).toEqual(P("def", 40, 100))
    })

    it("buildHubTeam pose la pièce (bornée) sur le reflet ; pièce PV → PV courants = PV max réel ; sans pièce : inchangé", () => {
        const base = { level: 40, nickname: null, ivs: { hp: 15, atk: 15, def: 15, spe: 15, spc: 15 }, moves: ["charge"] }
        const player: RegistryPlayer = {
            userId: "u", nickname: "Ami",
            team: [
                { ...base, speciesId: "rochison", signatureItem: P("hp", 40, 100) },
                { ...base, speciesId: "rochison", signatureItem: { stat: "atk", pct: 500, precision: 1000 } as PieceData },
                { ...base, speciesId: "rochison", signatureItem: { stat: "luck", pct: 40, precision: 100 } as unknown as PieceData },
                { ...base, speciesId: "rochison" },
            ],
        }
        const [hp, atk, junk, plain] = buildHubTeam(player)
        expect(hp.signatureItem).toEqual(P("hp", 40, 100))
        expect(hp.currentHp).toBe(maxHp(hp))
        expect(hp.currentHp).toBeGreaterThan(maxHp(plain))
        expect(atk.signatureItem).toEqual(P("atk", 40, 100))
        expect(atk.currentHp).toBe(maxHp(plain))
        expect("signatureItem" in junk).toBe(false)
        expect("signatureItem" in plain).toBe(false)
        expect(plain.currentHp).toBe(maxHp(plain))
        // …et le reflet tire sa pièce au combat.
        const s1 = resolveTurn(createBattle([{ ...createMonInstance("cailloutchi", 60, { moveIds: ["charge"] }), uid: "me" }], [atk], { isWild: false, seed: 9, aiLevel: "trainer" }), MOVE0)
        expect(s1.enemy.team[0].sigActive).toBe(true)
    })
})
