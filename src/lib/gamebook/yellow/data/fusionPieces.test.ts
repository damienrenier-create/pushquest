import { describe, it, expect } from "vitest"
import { buildFusion, disposeFusion, fusionParentFromInstance } from "./fusionMon"
import { computeFusion, fusePieces, type FusionParent } from "./fusionSpecies"
import { buildFusionLeagueTeam, disposeFusionLeagueTeam } from "./fusionLeague"
import { sanitizeThroneTeam } from "./platineThrone"
import { buildPlatineRoomTeam, disposePlatineRoom, type PlatineChampion } from "./platineArena"
import { getSpecies } from "./species"
import { CRAFT_STATS, type CraftStat, type PieceData } from "./artisane"
import { createMonInstance } from "../battle/factory"
import { createBattle, maxHpOf, toBattleMon } from "../battle/engine"
import { fullStats } from "../battle/stats"
import { hitChance } from "../battle/accuracy"
import { getMove } from "./moves"
import { emptySave, parseSave, type FusionChampionMon } from "../storage/save"
import type { MonInstance, StatKey } from "../battle/types"

// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// FUSIONS ET PIÈCES DE L'ARTISANE (Sartay, 18/11/2026 — D1 « fusion = comme sur le Daemon »)
// La génétique (stats, poids, TYPE, ATTAQUES, parent rapide) est calculée SANS les pièces ; la fusion PORTE la pièce de chacun
// de ses parents (pourcentage entier, précision effective, tirée à chaque tour, Esquive comprise) : signatureItem = celle de A,
// sinon celle de B ; signatureItem2 = celle de B quand A en a une. PV courants = PV max réel, pièce PV comprise.
// + le REFLET (fusionChampionRoster) qui garde ses pièces à travers la save, et les photos (sacre, trône) qui les gardent, bornées.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════

const P = (stat: CraftStat, pct: number, precision: number): PieceData => ({ stat, pct, precision })
const mon = (uid: string, speciesId: string, level = 50, extra: Partial<MonInstance> = {}): MonInstance =>
    ({ ...createMonInstance(speciesId, level, { ivs: 15, owned: true }), uid, ...extra })
/** Construit, passe la fusion au test, puis la détruit (espèce éphémère). */
const withFusion = <T>(a: MonInstance, b: MonInstance, fn: (f: ReturnType<typeof buildFusion>) => T): T => {
    const f = buildFusion(a, b)
    try { return fn(f) } finally { disposeFusion(f.speciesId) }
}
/** L'ANCIENNE règle (10/09, supprimée) : pièce fondue dans la stat du parent à sa valeur espérée. Sert de témoin. */
const oldRule = (p: FusionParent, piece: PieceData): FusionParent =>
    piece.stat === "hp" || piece.stat === "eva" ? p : { ...p, stats: { ...p.stats, [piece.stat]: Math.floor(p.stats[piece.stat as StatKey] * (1 + (piece.pct / 100) * (piece.precision / 100))) } }
/** Tout ce que la génétique décide (sans les objets tenus ni les pièces). */
const genetics = (r: ReturnType<typeof computeFusion>) => ({ name: r.name, types: r.types, stats: r.stats, level: r.level, moves: r.moves, moveTypes: r.moveTypes })

describe("génétique : stats, type et attaques IDENTIQUES avec ou sans pièce sur un parent", () => {
    it("les six sortes de pièces, à +10 % comme à +40 %, sur la tête comme sur le second parent", () => {
        const pairs: Array<[string, string]> = [["piouflot", "rochison"], ["gouttiny", "rochison"], ["feuillichot", "rochison"], ["vipember", "cailloutchi"], ["sylvapuce", "pyrokoss"]]
        for (const [x, y] of pairs) {
            const a = mon("a", x), b = mon("b", y)
            const ref = computeFusion(fusionParentFromInstance(a), fusionParentFromInstance(b))
            const refBuilt = withFusion(a, b, (f) => ({ frozen: f.instance.frozenStats, moves: f.instance.moves.map((m) => m.moveId), types: getSpecies(f.speciesId)!.types }))
            for (const stat of CRAFT_STATS) for (const [pct, precision] of [[10, 100], [40, 100], [40, 20]]) {
                const piece = P(stat, pct, stat === "hp" ? 100 : precision)
                for (const side of ["a", "b"] as const) {
                    const A = side === "a" ? { ...a, signatureItem: piece } : a
                    const B = side === "b" ? { ...b, signatureItem: piece } : b
                    expect(genetics(computeFusion(fusionParentFromInstance(A), fusionParentFromInstance(B)))).toEqual(genetics(ref))
                    withFusion(A, B, (f) => {
                        expect(f.instance.frozenStats).toEqual(refBuilt.frozen) // stats figées = génétiques, sans pièce (I2)
                        expect(f.instance.moves.map((m) => m.moveId)).toEqual(refBuilt.moves)
                        expect(getSpecies(f.speciesId)!.types).toEqual(refBuilt.types)
                    })
                }
            }
        }
    })

    it("témoin : l'ANCIENNE règle changeait le type, les quatre attaques ou une AUTRE stat — la nouvelle ne change plus rien", () => {
        const b = fusionParentFromInstance(mon("b", "rochison"))
        const cases: Array<[string, PieceData, (before: ReturnType<typeof computeFusion>, after: ReturnType<typeof computeFusion>) => boolean]> = [
            ["piouflot", P("def", 40, 100), (x, y) => x.types.join() !== y.types.join()],      // VOL/ROCHE → EAU/ROCHE
            ["gouttiny", P("spe", 40, 100), (x, y) => x.moves.join() !== y.moves.join()],      // parent rapide inversé → autre moveset
            ["feuillichot", P("atk", 40, 100), (x, y) => y.stats.def < x.stats.def],          // Défense de la fusion en baisse
        ]
        for (const [speciesId, piece, changed] of cases) {
            const inst = mon("a", speciesId)
            const plain = computeFusion(fusionParentFromInstance(inst), b)
            const withPiece = fusionParentFromInstance({ ...inst, signatureItem: piece })
            expect(changed(plain, computeFusion(oldRule(withPiece, piece), b))).toBe(true)   // avant : effet de bord
            expect(genetics(computeFusion(withPiece, b))).toEqual(genetics(plain))            // maintenant : rien
        }
    })

    it("l'instance du parent n'est jamais touchée (ni sa pièce, ni un drapeau de tirage)", () => {
        const piece = P("atk", 40, 60)
        const a = mon("a", "vipember", 50, { signatureItem: piece }), b = mon("b", "cailloutchi")
        const before = JSON.stringify(a)
        withFusion(a, b, (f) => {
            expect(JSON.stringify(a)).toBe(before)
            expect(a.signatureItem).toBe(piece)
            expect(f.instance.signatureItem).not.toBe(piece) // copie neuve, jamais la référence du parent
        })
    })
})

describe("la fusion PORTE les pièces de ses parents (1 ou 2), Esquive comprise", () => {
    const A = P("atk", 40, 60), E = P("eva", 30, 75)
    it("pièce sur A seul → signatureItem ; pas de 2e emplacement", () => {
        withFusion(mon("a", "vipember", 50, { signatureItem: A }), mon("b", "cailloutchi"), (f) => {
            expect(f.instance.signatureItem).toEqual(A)
            expect("signatureItem2" in f.instance).toBe(false)
        })
    })
    it("pièce sur B seul → elle prend le 1er emplacement", () => {
        withFusion(mon("a", "vipember"), mon("b", "cailloutchi", 50, { signatureItem: E }), (f) => {
            expect(f.instance.signatureItem).toEqual(E)
            expect(f.instance.signatureItem2).toBeUndefined()
        })
    })
    it("deux parents porteurs → deux pièces (A puis B), comme heldItem + heldItem2", () => {
        withFusion(mon("a", "vipember", 50, { signatureItem: A }), mon("b", "cailloutchi", 50, { signatureItem: E }), (f) => {
            expect([f.instance.signatureItem, f.instance.signatureItem2]).toEqual([A, E])
            expect(fusePieces(fusionParentFromInstance(mon("x", "vipember", 50, { signatureItem: A })), fusionParentFromInstance(mon("y", "cailloutchi", 50, { signatureItem: E })))).toEqual([A, E])
        })
    })
    it("aucun parent porteur → aucune pièce, instance identique à avant (PV = PV figés)", () => {
        withFusion(mon("a", "vipember"), mon("b", "cailloutchi"), (f) => {
            expect("signatureItem" in f.instance).toBe(false)
            expect("signatureItem2" in f.instance).toBe(false)
            expect(f.instance.currentHp).toBe(f.instance.frozenStats!.hp)
        })
    })
    it("fusions CURÉES (Ligue de Fusion) : parents sans pièce → rien de posé", () => {
        const team = buildFusionLeagueTeam("will", "bronze")
        try {
            for (const f of team) {
                expect(f.instance.signatureItem).toBeUndefined()
                expect(f.instance.signatureItem2).toBeUndefined()
                expect(f.instance.currentHp).toBe(f.instance.frozenStats!.hp)
            }
        } finally { disposeFusionLeagueTeam(team) }
    })
    it("bornes (I4) : une pièce gonflée sur un parent arrive bornée sur la fusion ; une stat inconnue n'arrive pas", () => {
        const fat = { stat: "atk", pct: 500, precision: 1000 } as PieceData
        const junk = { stat: "zzz", pct: 40, precision: 100 } as unknown as PieceData
        withFusion(mon("a", "vipember", 50, { signatureItem: fat }), mon("b", "cailloutchi", 50, { signatureItem: junk }), (f) => {
            expect(f.instance.signatureItem).toEqual(P("atk", 40, 100))
            expect(f.instance.signatureItem2).toBeUndefined()
        })
    })
    it("Esquive portée : la précision adverse baisse les tours où elle s'active (elle était perdue avant)", () => {
        withFusion(mon("a", "vipember", 50, { signatureItem: P("eva", 40, 100) }), mon("b", "cailloutchi"), (f) => {
            const foe = toBattleMon(mon("w", "rochison", 50))
            const me = toBattleMon(f.instance)
            const move = getMove("charge")!
            const off = hitChance(move, foe, { ...me, sigActive: false })
            const on = hitChance(move, foe, { ...me, sigActive: true })
            expect(on).toBeCloseTo(off * 0.6, 6)
            // …et le moteur la tire bien : précision 100 → active dès le 1er tour.
            const s0 = createBattle([f.instance], [mon("w", "rochison", 50)], { isWild: true, seed: 5 })
            expect(s0.player.team[0].signatureItem).toEqual(P("eva", 40, 100))
        })
    })
})

describe("PV courants = PV max RÉEL de la fusion (pièce PV comprise)", () => {
    it("pièce PV sur un parent : la fusion entre à ⌊PV figés × 1,4⌋, sans toucher aux stats figées", () => {
        withFusion(mon("a", "vipember", 50, { signatureItem: P("hp", 40, 100) }), mon("b", "cailloutchi"), (f) => {
            const frozenHp = f.instance.frozenStats!.hp
            expect(f.instance.currentHp).toBe(Math.floor(frozenHp * 1.4))
            expect(f.instance.currentHp).toBe(maxHpOf(f.instance))
            expect(f.result.stats.hp).toBe(frozenHp) // la génétique n'a pas vu la pièce
        })
    })
    it("deux pièces PV : elles se multiplient ; une pièce non-PV ne change pas les PV", () => {
        withFusion(mon("a", "vipember", 50, { signatureItem: P("hp", 40, 100) }), mon("b", "cailloutchi", 50, { signatureItem: P("hp", 20, 100) }), (f) => {
            expect(f.instance.currentHp).toBe(Math.floor(f.instance.frozenStats!.hp * 1.4 * 1.2))
            expect(f.instance.currentHp).toBe(maxHpOf(f.instance))
        })
        withFusion(mon("a", "vipember", 50, { signatureItem: P("def", 40, 100) }), mon("b", "cailloutchi"), (f) => {
            expect(f.instance.currentHp).toBe(f.instance.frozenStats!.hp)
        })
    })
})

describe("REFLET (fusionChampionRoster) : les parents gelés gardent leurs pièces à travers la save", () => {
    const roundTrip = (o: object) => parseSave(JSON.parse(JSON.stringify({ ...emptySave(), ...o })))

    it("aller-retour parseSave : pièce gardée et BORNÉE, pour cette collection seulement ; un roster sans pièce reste sans pièce", () => {
        const a = mon("ra", "vipember", 50, { signatureItem: P("atk", 40, 60) })
        const b = mon("rb", "cailloutchi", 50, { signatureItem: { stat: "eva", pct: 90, precision: 5 } as PieceData, signatureItem2: P("def", 40, 100) })
        const c = mon("rc", "rochison"), d = mon("rd", "plumiot", 50, { signatureItem: { stat: "zzz", pct: 20, precision: 50 } as unknown as PieceData })
        const s = roundTrip({ team: [{ ...a }], fusionChampionRoster: { bronze: [a, b], argent: [c, d] } })
        const [ra, rb] = s.fusionChampionRoster!.bronze
        expect(ra.signatureItem).toEqual(P("atk", 40, 60))
        expect(rb.signatureItem).toEqual(P("eva", 40, 20))     // bornée (pct ≤ 40, précision ≥ 20)
        expect("signatureItem2" in rb).toBe(false)             // un parent ne porte jamais de 2e pièce
        const [rc, rd] = s.fusionChampionRoster!.argent
        expect("signatureItem" in rc).toBe(false)              // roster gelé sans pièce : inchangé
        expect("signatureItem" in rd).toBe(false)              // stat inconnue : ignorée
        expect(s.team[0].signatureItem).toBeUndefined()        // team/pc : toujours transitoire (le sac fait foi)
    })

    it("le reflet reconstruit (buildFusion sur le roster relu) PORTE les pièces, PV max compris", () => {
        const a = mon("ra", "vipember", 50, { signatureItem: P("hp", 30, 100) })
        const b = mon("rb", "cailloutchi", 50, { signatureItem: P("eva", 40, 80) })
        const [ra, rb] = roundTrip({ fusionChampionRoster: { argent: [a, b] } }).fusionChampionRoster!.argent
        withFusion(ra, rb, (f) => {
            expect([f.instance.signatureItem, f.instance.signatureItem2]).toEqual([P("hp", 30, 100), P("eva", 40, 80)])
            expect(f.instance.currentHp).toBe(Math.floor(f.instance.frozenStats!.hp * 1.3))
        })
    })
})

describe("photos de sacre / trône : stats génétiques + pièces bornées, reposées à la reconstruction", () => {
    const photo = (over: Partial<FusionChampionMon> = {}): FusionChampionMon => ({
        name: "Chimère", sprite: "/x.png", types: ["TENEBRES", "PSY"], level: 80,
        stats: { hp: 300, atk: 200, def: 180, spe: 150, spc: 210 }, moves: ["Charge"], aId: "vipember", bId: "cailloutchi", ...over,
    })

    it("sanitizeThroneTeam garde les pièces BORNÉES ; une 2e seule devient la 1re ; une pièce illisible est ignorée", () => {
        const [m1, m2, m3, m4] = sanitizeThroneTeam([
            photo({ signatureItem: { stat: "spc", pct: 500, precision: 1000 } as PieceData, signatureItem2: P("hp", 25, 30) }),
            photo({ signatureItem2: P("eva", 40, 5) }),
            photo({ signatureItem: { stat: "zzz", pct: 20, precision: 50 } as unknown as PieceData }),
            photo(),
        ])
        expect([m1.signatureItem, m1.signatureItem2]).toEqual([P("spc", 40, 100), P("hp", 25, 100)])
        expect(m2.signatureItem).toEqual(P("eva", 40, 20))
        expect("signatureItem2" in m2).toBe(false)
        expect("signatureItem" in m3).toBe(false)
        expect("signatureItem" in m4).toBe(false) // sacre d'avant : identique
        expect(m1.stats).toEqual(photo().stats)   // stats de la photo : jamais retouchées par la pièce
    })

    it("buildPlatineRoomTeam repose les pièces (bornées) PAR-DESSUS les stats figées ; PV courants = PV max pièce PV comprise", () => {
        const champion: PlatineChampion = {
            userId: "u1", nickname: "Mools", wonAt: "2026-11-18T00:00:00.000Z",
            team: [
                photo({ signatureItem: P("hp", 40, 100), signatureItem2: { stat: "atk", pct: 99, precision: 1 } as PieceData }),
                photo(),
            ],
        }
        const room = buildPlatineRoomTeam(champion, "t_pieces")
        try {
            const [withPieces, plain] = room.team.map((f) => f.instance)
            expect(withPieces.frozenStats).toEqual(photo().stats)              // I2 : la photo, sans pièce
            expect([withPieces.signatureItem, withPieces.signatureItem2]).toEqual([P("hp", 40, 100), P("atk", 40, 20)])
            expect(withPieces.currentHp).toBe(Math.floor(300 * 1.4))
            expect(maxHpOf(withPieces)).toBe(withPieces.currentHp)
            const sp = getSpecies(withPieces.speciesId)!
            expect(fullStats({ ...withPieces, sigActive2: true }, sp).atk).toBe(Math.floor(200 * 1.4)) // la pièce Attaque joue quand elle s'active
            expect("signatureItem" in plain).toBe(false)                        // sacre sans pièce : salle identique à avant
            expect(plain.currentHp).toBe(300)
        } finally { disposePlatineRoom(room.speciesIds) }
    })
})
