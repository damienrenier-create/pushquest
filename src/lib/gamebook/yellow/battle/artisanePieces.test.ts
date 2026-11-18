import { describe, it, expect } from "vitest"
import { createBattle, resolveTurn, resolveTurnPvp, maxHpOf, toBattleMon, type BattleState, type PlayerAction } from "./engine"
import { createMonInstance } from "./factory"
import { fullStats } from "./stats"
import { hitChance } from "./accuracy"
import type { MonInstance, SpeciesData } from "./types"
import { getMove } from "../data/moves"
import { getSpecies } from "../data/species"
import { buildFusion, disposeFusion } from "../data/fusionMon"
import { MP_VERSION } from "../multiplayer/mp"

// PIÈCES DE L'ARTISANE « POUR DE VRAI » — MOTEUR (Sartay, 18/11/2026). Ce que ces tests figent :
//   • tirage au début de CHAQUE vrai tour (Objet, Ball ratée, fuite ratée compris), pour TOUS les Daemons vivants des deux
//     camps, banc compris → l'entrant d'un changement a déjà son tirage ; aucun tirage sans pièce, pour une pièce PV, pour un
//     K.O., ni pendant un « non-tour » (changement forcé, fenêtre d'envoi). Le garde-fou « combats sans pièce byte-identiques
//     au moteur d'avant » vit dans artisanePiecesGolden.test.ts (empreintes capturées avant la refonte) ;
//   • pièces PAR-DESSUS les stats figées (fusion, copies) : PV toujours, le reste si actif ; deux pièces (fusion) ;
//   • Esquive : pièces 1 et 2, jamais contre une attaque sur soi ; Apothéose décidée sans la pièce ; soin jamais à la baisse ;
//   • PvP : deux clients identiques tour par tour avec des pièces.
//
// Astuce de mesure : une pièce à précision 100 ne CONSOMME AUCUN tirage (rng.chance(100) court-circuite) → le combat avec et
//   sans la pièce suit le MÊME flux aléatoire, seule la stat change. Et chaque tirage Mulberry32 avance l'état d'une constante :
//   seed après n tirages = seed + n·C (mod 2³²) → on compte les tirages exactement.

type Piece = NonNullable<MonInstance["signatureItem"]>
const P = (stat: Piece["stat"], pct: number, precision: number): Piece => ({ stat, pct, precision })
const C = 0x6d2b79f5
const advance = (seed: number, n: number) => (seed + n * C) >>> 0

/** Instance à uid FIXE (+ champs en plus : pièce, PV…). */
function mon(uid: string, speciesId: string, level: number, moveIds?: string[], extra: Partial<MonInstance> & Record<string, unknown> = {}): MonInstance {
    const m = createMonInstance(speciesId, level, moveIds ? { moveIds } : {})
    return { ...m, ...extra, uid } as MonInstance
}
const MOVE0: PlayerAction = { kind: "move", moveIndex: 0 }
const msgs = (s: BattleState) => s.events.flatMap((e) => (e.kind === "message" ? [e.text] : []))
const sp = (m: MonInstance) => getSpecies(m.speciesId) as SpeciesData

describe("Pièces : tirées à CHAQUE vrai tour, y compris Objet, Ball ratée et fuite ratée", () => {
    // Le porteur (actif) a Défense +40 % à 100 % ; le sauvage n'a que Charge (physique, précision 100 : aucun jet de précision).
    const run = (piece: boolean, action: PlayerAction) => {
        const p = mon("p", "plumiot", 45, ["charge"], piece ? { signatureItem: P("def", 40, 100) } : {})
        const q = mon("q", "feuillichot", 30, ["charge"], { currentHp: 10 }) // blessé au banc (cible de la Potion)
        const wild = mon("w", "cailloutchi", 55, ["charge"], { captureMult: 0.0001 }) // la Ball rate à coup sûr
        const s0 = createBattle([p, q], [wild], { isWild: true, seed: 2026, fleeChance: 0 })
        return { s0, s1: resolveTurn(s0, action) }
    }
    const cases: Array<[string, PlayerAction]> = [
        ["tour Objet (Potion au banc)", { kind: "item", itemId: "potion", targetIndex: 1 }],
        ["tour Ball ratée", { kind: "ball", itemId: "poke_ball" }],
        ["tour fuite ratée", { kind: "run" }],
    ]
    for (const [name, action] of cases) {
        it(`${name} : la pièce est active dès ce tour et le porteur encaisse moins`, () => {
            const a = run(true, action), b = run(false, action)
            expect(a.s1.phase).toBe("select")                          // le combat continue (l'ennemi a frappé)
            expect(a.s1.player.team[0].sigActive).toBe(true)            // tirée CE tour (avant : rien → éteinte)
            const lostWith = a.s0.player.team[0].currentHp - a.s1.player.team[0].currentHp
            const lostWithout = b.s0.player.team[0].currentHp - b.s1.player.team[0].currentHp
            expect(lostWithout).toBeGreaterThan(0)
            expect(lostWith).toBeLessThan(lostWithout)                  // Défense +40 % appliquée au coup ennemi
            expect(a.s1.seed).toBe(b.s1.seed)                           // précision 100 : aucun tirage en plus
        })
    }

    for (const [name, action] of cases) {
        it(`${name} : UN tirage par Daemon VIVANT porteur d'une pièce non-PV, banc et adversaire compris`, () => {
            const build = (pieces: boolean) => {
                const on = <T extends Piece>(x: T) => (pieces ? { signatureItem: x } : {})
                const team = [
                    mon("p", "plumiot", 45, ["charge"], on(P("def", 30, 50))),                      // actif → 1 tirage
                    mon("q", "feuillichot", 30, ["charge"], { currentHp: 10, ...on(P("atk", 20, 50)) }), // banc → 1 tirage
                    mon("r", "feuillichot", 30, ["charge"], { currentHp: 0, ...on(P("spc", 20, 50)) }),  // K.O. → aucun
                    mon("h", "cailloutchi", 30, ["charge"], on(P("hp", 40, 100))),                    // pièce PV → aucun
                ]
                const wild = mon("w", "cailloutchi", 55, ["charge"], { captureMult: 0.0001, ...on(P("spc", 30, 50)) }) // adversaire → 1
                return createBattle(team, [wild], { isWild: true, seed: 77, fleeChance: 0 })
            }
            const withP = resolveTurn(build(true), action)
            const without = resolveTurn(build(false), action)
            expect(withP.phase).toBe("select")
            expect(withP.seed).toBe(advance(without.seed, 3))
            expect(typeof withP.player.team[0].sigActive).toBe("boolean")
            expect(typeof withP.player.team[1].sigActive).toBe("boolean") // BANC tiré
            expect(withP.player.team[2].sigActive).toBe(false)              // K.O. : éteinte, sans tirage
            expect(withP.player.team[3].sigActive).toBeUndefined()          // pièce PV : toujours active, aucun drapeau
            expect(typeof withP.enemy.team[0].sigActive).toBe("boolean")
        })
    }
})

describe("Pièces : le Daemon qui ENTRE sur un changement volontaire a déjà son tirage du tour", () => {
    const team = (piece: boolean) => [
        mon("a", "plumiot", 45, ["charge"]),
        mon("b", "plumiot", 45, ["charge"], piece ? { signatureItem: P("def", 40, 100) } : {}),
    ]
    const lostOnEntry = (s0: BattleState, s1: BattleState) => s0.player.team[1].currentHp - s1.player.team[1].currentHp

    it("solo : l'entrant encaisse le coup du tour AVEC sa pièce", () => {
        const go = (piece: boolean) => {
            const s0 = createBattle(team(piece), [mon("w", "cailloutchi", 55, ["charge"])], { isWild: true, seed: 5 })
            return { s0, s1: resolveTurn(s0, { kind: "switch", teamIndex: 1 }) }
        }
        const a = go(true), b = go(false)
        expect(a.s1.player.activeIndex).toBe(1)
        expect(a.s1.player.team[1].sigActive).toBe(true)
        expect(lostOnEntry(b.s0, b.s1)).toBeGreaterThan(0)
        expect(lostOnEntry(a.s0, a.s1)).toBeLessThan(lostOnEntry(b.s0, b.s1))
    })

    it("PvP : idem pour le camp qui change (résolution déterministe des 2 clients)", () => {
        const go = (piece: boolean) => {
            const s0 = createBattle(team(piece), [mon("x", "cailloutchi", 55, ["charge"])], { isWild: false, seed: 5, pvp: true })
            return { s0, s1: resolveTurnPvp(s0, { kind: "switch", teamIndex: 1 }, MOVE0) }
        }
        const a = go(true), b = go(false)
        expect(a.s1.player.activeIndex).toBe(1)
        expect(a.s1.player.team[1].sigActive).toBe(true)
        expect(lostOnEntry(a.s0, a.s1)).toBeLessThan(lostOnEntry(b.s0, b.s1))
    })
})

describe("Pièces : aucun tirage pendant un « non-tour »", () => {
    it("changement forcé après K.O. (solo et PvP) : aucun tirage, aucun drapeau touché", () => {
        for (const pvp of [false, true]) {
            const s0 = createBattle(
                [mon("a", "plumiot", 30, ["charge"]), mon("b", "plumiot", 30, ["charge"], { signatureItem: P("def", 40, 50) })],
                [mon("x", "cailloutchi", 30, ["charge"], { signatureItem: P("atk", 40, 50) })],
                { isWild: !pvp, seed: 99, pvp },
            )
            s0.player.team[0].currentHp = 0
            s0.forcedSwitch = "player"
            const s1 = pvp ? resolveTurnPvp(s0, { kind: "switch", teamIndex: 1 }, MOVE0) : resolveTurn(s0, { kind: "switch", teamIndex: 1 })
            expect(s1.player.activeIndex).toBe(1)
            expect(s1.seed).toBe(s0.seed)
            expect(s1.player.team[1].sigActive).toBeUndefined()
            expect(s1.enemy.team[0].sigActive).toBeUndefined()
        }
    })
    it("fenêtre d'envoi adverse (dresseur) : aucun tirage", () => {
        const s0 = createBattle(
            [mon("a", "plumiot", 30, ["charge"], { signatureItem: P("def", 40, 50) })],
            [mon("x", "cailloutchi", 30, ["charge"], { currentHp: 0 }), mon("y", "cailloutchi", 30, ["charge"], { signatureItem: P("atk", 40, 50) })],
            { isWild: false, seed: 4242 },
        )
        s0.enemy.activeIndex = 0
        s0.enemySendOut = { teamIndex: 1 }
        const s1 = resolveTurn(s0, { kind: "stay" })
        expect(s1.enemy.activeIndex).toBe(1)
        expect(s1.seed).toBe(s0.seed)
        expect(s1.player.team[0].sigActive).toBeUndefined()
    })
    it("action refusée (fuite ou Ball contre un Dresseur, « rester » hors fenêtre) : aucun tirage → pas de relance gratuite", () => {
        const refused: PlayerAction[] = [{ kind: "run" }, { kind: "ball", itemId: "poke_ball" }, { kind: "stay" }]
        for (const action of refused) {
            const s0 = createBattle(
                [mon("a", "plumiot", 30, ["charge"], { signatureItem: P("def", 40, 50) })],
                [mon("x", "cailloutchi", 30, ["charge"], { signatureItem: P("atk", 40, 50) })],
                { isWild: false, seed: 4243 },
            )
            const s1 = resolveTurn(s0, action)
            expect(s1.turn).toBe(s0.turn)                       // pas un tour (non avancé)
            expect(s1.seed).toBe(s0.seed)                       // aucun tirage
            expect(s1.player.team[0].sigActive).toBeUndefined()
            expect(s1.enemy.team[0].sigActive).toBeUndefined()
        }
    })
})

describe("Pièces PAR-DESSUS les stats FIGÉES (fusion, copies jouées par l'IA)", () => {
    // Fusion réelle (Autel) de deux parents SANS pièce ; on lui pose ensuite la ou les pièces à la main.
    const withFusion = <T>(fn: (inst: MonInstance, spec: SpeciesData) => T, moves?: string[]): T => {
        const f = buildFusion(mon("fa", "rochison", 50), mon("fb", "cailloutchi", 50), moves ? { moves } : undefined)
        try { return fn({ ...f.instance, uid: "fz" }, getSpecies(f.speciesId) as SpeciesData) } finally { disposeFusion(f.speciesId) }
    }

    it("pièce PV : PV max de la fusion = ⌊PV figés × (1 + pct)⌋, sans toucher aux autres stats ni à frozenStats", () => {
        withFusion((inst, spec) => {
            const frozen = { ...inst.frozenStats! }
            const withHp = { ...inst, signatureItem: P("hp", 40, 100) }
            const s = fullStats(withHp, spec)
            expect(s.hp).toBe(Math.floor(frozen.hp * 1.4))
            expect(maxHpOf(withHp)).toBe(Math.floor(frozen.hp * 1.4))
            expect({ ...s, hp: frozen.hp }).toEqual(frozen)       // le reste : stats figées telles quelles
            expect(withHp.frozenStats).toEqual(frozen)            // l'objet figé n'est jamais modifié
            expect(fullStats(inst, spec)).toEqual(frozen)         // sans pièce : identique à avant
        })
    })

    it("pièce Attaque : comptée seulement les tours où elle est active ; en combat (100 %), plus de dégâts", () => {
        withFusion((inst, spec) => {
            const frozen = inst.frozenStats!
            const atkPiece = { ...inst, signatureItem: P("atk", 40, 100) }
            expect(fullStats(atkPiece, spec).atk).toBe(frozen.atk)                                  // éteinte
            expect(fullStats({ ...atkPiece, sigActive: true }, spec).atk).toBe(Math.floor(frozen.atk * 1.4))
            const dealt = (fused: MonInstance) => {
                const s0 = createBattle([fused], [mon("w", "rochison", 60, ["charge"])], { isWild: true, seed: 31 })
                const s1 = resolveTurn(s0, MOVE0)
                return s0.enemy.team[0].currentHp - s1.enemy.team[0].currentHp
            }
            expect(dealt(inst)).toBeGreaterThan(0)
            expect(dealt(atkPiece)).toBeGreaterThan(dealt(inst))
        }, ["charge"])
    })

    it("deux pièces (fusion) : tirées à part (sigActive / sigActive2) ; deux pièces de la même stat se MULTIPLIENT", () => {
        withFusion((inst, spec) => {
            const f = inst.frozenStats!
            const two = { ...inst, signatureItem: P("atk", 40, 100), signatureItem2: P("atk", 20, 100) }
            expect(fullStats(two, spec).atk).toBe(f.atk)
            expect(fullStats({ ...two, sigActive: true }, spec).atk).toBe(Math.floor(f.atk * 1.4))
            expect(fullStats({ ...two, sigActive2: true }, spec).atk).toBe(Math.floor(f.atk * 1.2))
            expect(fullStats({ ...two, sigActive: true, sigActive2: true }, spec).atk).toBe(Math.floor(f.atk * ((1 + 40 / 100) * (1 + 20 / 100))))
            const mixed = fullStats({ ...inst, signatureItem: P("atk", 30, 100), signatureItem2: P("def", 20, 100), sigActive2: true }, spec)
            expect(mixed.atk).toBe(f.atk)                          // pièce 1 éteinte
            expect(mixed.def).toBe(Math.floor(f.def * 1.2))        // pièce 2 allumée
            const hp2 = fullStats({ ...inst, signatureItem: P("hp", 40, 100), signatureItem2: P("hp", 10, 100) }, spec)
            expect(hp2.hp).toBe(Math.floor(f.hp * ((1 + 40 / 100) * (1 + 10 / 100)))) // PV : toujours actives, sans drapeau
            const eva2 = fullStats({ ...inst, signatureItem: P("eva", 40, 100), signatureItem2: P("eva", 20, 100), sigActive: true, sigActive2: true }, spec)
            expect(eva2).toEqual(f)                                // Esquive : jamais dans les stats
        })
    })

    it("deux pièces en combat : pièce 1 puis pièce 2, un tirage chacune (précision < 100)", () => {
        withFusion((inst) => {
            const go = (fused: MonInstance) => resolveTurn(createBattle([fused], [mon("w", "rochison", 60, ["charge"])], { isWild: true, seed: 8 }), MOVE0)
            const without = go(inst)
            const withTwo = go({ ...inst, signatureItem: P("def", 30, 50), signatureItem2: P("spe", 20, 60) })
            expect(withTwo.seed).toBe(advance(without.seed, 2))
            expect(typeof withTwo.player.team[0].sigActive).toBe("boolean")
            expect(typeof withTwo.player.team[0].sigActive2).toBe("boolean")
        }, ["charge"])
    })

    it("Esquive portée par une fusion : précision adverse ×(1 − pct) les tours actifs, pièces 1 et 2 cumulées", () => {
        withFusion((inst) => {
            const charge = getMove("charge")!
            const foe = toBattleMon(mon("x", "plumiot", 30, ["charge"]))
            const fused = toBattleMon({ ...inst, signatureItem: P("eva", 40, 100), signatureItem2: P("eva", 20, 100) })
            expect(hitChance(charge, foe, fused)).toBe(100)                          // drapeaux éteints
            expect(hitChance(charge, foe, { ...fused, sigActive: true })).toBeCloseTo(60, 9)
            expect(hitChance(charge, foe, { ...fused, sigActive2: true })).toBeCloseTo(80, 9)
            expect(hitChance(charge, foe, { ...fused, sigActive: true, sigActive2: true })).toBeCloseTo(48, 9)
            // En combat : les deux pièces (100 %) sont tirées chaque tour → la Charge adverse (100) ne touche qu'à 48 %.
            let missed = 0
            const N = 300
            for (let seed = 1; seed <= N; seed++) {
                const s0 = createBattle([{ ...inst, signatureItem: P("eva", 40, 100), signatureItem2: P("eva", 20, 100) }], [mon("x", "plumiot", 30, ["charge"])], { isWild: true, seed })
                const s1 = resolveTurn(s0, { kind: "item", itemId: "potion" })
                expect(s1.player.team[0].sigActive && s1.player.team[0].sigActive2).toBe(true)
                if (msgs(s1).some((t) => t.includes("rate son attaque"))) missed++
            }
            expect(missed / N).toBeGreaterThan(0.45) // ≈ 52 % de ratés (pièce 1 seule : 40 %)
            expect(missed / N).toBeLessThan(0.6)
        }, ["charge"])
    })

    it("instance figée NON fusionnée (copie d'équipe) : même règle", () => {
        const base = mon("c", "plumiot", 40, ["charge"])
        const frozen = fullStats(base, sp(base))
        const copy = { ...base, frozenStats: { ...frozen }, signatureItem: P("spe", 25, 100), sigActive: true }
        expect(fullStats(copy, sp(base)).spe).toBe(Math.floor(frozen.spe * 1.25))
    })
})

describe("Deux pièces sur un Daemon non figé (règle générique de fullStats)", () => {
    it("les multiplicateurs s'empilent comme deux objets tenus", () => {
        const base = mon("n", "plumiot", 40, ["charge"])
        const plain = fullStats(base, sp(base))
        const both = fullStats({ ...base, signatureItem: P("atk", 40, 100), signatureItem2: P("atk", 20, 100), sigActive: true, sigActive2: true }, sp(base))
        expect(both.atk).toBe(Math.floor(plain.atk * ((1 + 40 / 100) * (1 + 20 / 100)))) // Daemon ordinaire : plain.atk = stat brute
        expect(both.def).toBe(plain.def)
    })
})

describe("Esquive de la pièce : sans effet sur une attaque que le lanceur se lance à lui-même", () => {
    const cristal = getMove("cristallisation")! // précision 80, sur soi (carapace de cristal)
    const tranche = getMove("tranche")!         // précision 80, vise l'adversaire
    const caster = toBattleMon(mon("c", "rochison", 50, ["cristallisation"]))
    const dodger = toBattleMon(mon("d", "plumiot", 30, ["charge"], { signatureItem: P("eva", 40, 100) }))
    const active = { ...dodger, sigActive: true }

    it("hitChance : l'attaque sur soi garde sa précision, l'attaque qui vise est réduite", () => {
        expect(cristal.accuracy).toBe(80)
        expect(hitChance(cristal, caster, active)).toBe(80)
        expect(hitChance(tranche, caster, active)).toBeCloseTo(48, 9)
    })
    it("les AUTRES sources d'esquive ne changent pas (crans d'Esquive, Poudre Claire)", () => {
        expect(hitChance(cristal, caster, { ...active, stages: { ...active.stages, eva: 1 } })).toBeCloseTo(60, 9) // 80 × 3/4
        expect(hitChance(cristal, caster, { ...active, heldItem: "poudre_claire" })).toBeCloseTo(72, 9)            // 80 × 0,9
        expect(hitChance(getMove("charge")!, caster, { ...active, sigActive: true })).toBeCloseTo(60, 9)
        expect(hitChance({ ...tranche, accuracy: 0 }, caster, active)).toBe(Infinity)                               // coup sûr
    })
    it("en combat : Cristallisation réussit ≈ 80 % face à une Esquive active (au lieu de 48 %)", () => {
        let ok = 0
        const N = 300
        for (let seed = 1; seed <= N; seed++) {
            const s0 = createBattle([mon("c", "rochison", 50, ["cristallisation"])], [mon("d", "plumiot", 10, ["charge"], { signatureItem: P("eva", 40, 100) })], { isWild: true, seed })
            const s1 = resolveTurn(s0, MOVE0)
            expect(s1.enemy.team[0].sigActive).toBe(true)
            if (msgs(s1).some((t) => t.includes("carapace de cristal"))) ok++
        }
        expect(ok / N).toBeGreaterThan(0.72)
        expect(ok / N).toBeLessThan(0.88)
    })
})

describe("Apothéose : la catégorie se décide SANS l'effet des pièces du tour", () => {
    // Pyrokoss (FEU) niv 60 : Spécial 124 > Attaque 122 → Apothéose SPÉCIALE. Une pièce Attaque +40 % active (170) la faisait
    //   basculer en PHYSIQUE ; Colosfer (METAL) : Attaque 124 ≥ Spécial 122 → PHYSIQUE, une pièce Spécial la faisait basculer.
    const dealt = (attacker: MonInstance, defenderId: string, seed: number) => {
        const s0 = createBattle([attacker], [mon("w", defenderId, 60, ["charge"])], { isWild: true, seed })
        const s1 = resolveTurn(s0, MOVE0)
        return s0.enemy.team[0].currentHp - s1.enemy.team[0].currentHp
    }
    it("pièce de l'AUTRE stat active (100 %) : même catégorie, mêmes dégâts qu'sans pièce", () => {
        for (const seed of [3, 4, 5]) {
            const pyro = mon("a", "pyrokoss", 60, ["apotheose"])
            const s = fullStats(pyro, sp(pyro))
            expect(s.spc).toBeGreaterThan(s.atk)
            expect(Math.floor(s.atk * 1.4)).toBeGreaterThan(s.spc) // la pièce AURAIT fait basculer la catégorie
            const plain = dealt(pyro, "rochison", seed)
            expect(plain).toBeGreaterThan(0)
            expect(dealt({ ...pyro, signatureItem: P("atk", 40, 100) }, "rochison", seed)).toBe(plain)
            const colo = mon("b", "colosfer", 60, ["apotheose"])
            const plainC = dealt(colo, "plumiot", seed)
            expect(plainC).toBeGreaterThan(0)
            expect(dealt({ ...colo, signatureItem: P("spc", 40, 100) }, "plumiot", seed)).toBe(plainC)
        }
    })
    it("pièce de la stat RETENUE : elle s'applique normalement (plus de dégâts)", () => {
        const pyro = mon("a", "pyrokoss", 60, ["apotheose"])
        expect(dealt({ ...pyro, signatureItem: P("spc", 40, 100) }, "rochison", 3)).toBeGreaterThan(dealt(pyro, "rochison", 3))
    })
})

describe("Soin : ne fait JAMAIS baisser les PV (PV au-dessus du maximum)", () => {
    // Namicha (SPECTRE/ÉLEC) face à un sauvage qui n'a que Charge (NORMAL → ×0) : l'adversaire ne peut pas le toucher.
    const go = (activeHp: (max: number) => number, benchHp?: (max: number) => number, target?: number) => {
        const a = mon("a", "namicha", 40, ["leche"])
        const b = mon("b", "plumiot", 30, ["charge"])
        const aMax = maxHpOf(a), bMax = maxHpOf(b)
        a.currentHp = activeHp(aMax)
        if (benchHp) b.currentHp = benchHp(bMax)
        const s0 = createBattle([a, b], [mon("w", "plumiot", 20, ["charge"])], { isWild: true, seed: 12 })
        const s1 = resolveTurn(s0, { kind: "item", itemId: "potion", ...(target != null ? { targetIndex: target } : {}) })
        return { aMax, bMax, s1 }
    }
    it("actif au-dessus du max : la Potion ne le ramène PAS au plafond", () => {
        const { aMax, s1 } = go((m) => m + 40)
        expect(s1.player.team[0].currentHp).toBe(aMax + 40)
    })
    it("banc au-dessus du max : idem (soin direct du banc)", () => {
        const { bMax, s1 } = go((m) => m, (m) => m + 30, 1)
        expect(s1.player.team[1].currentHp).toBe(bMax + 30)
    })
    it("soin ordinaire : inchangé (+20, plafonné au max)", () => {
        const hurt = go((m) => m - 30)
        expect(hurt.s1.player.team[0].currentHp).toBe(hurt.aMax - 10)
        const capped = go((m) => m - 5)
        expect(capped.s1.player.team[0].currentHp).toBe(capped.aMax)
    })
})

describe("PvP : deux clients identiques tour par tour, avec des pièces (banc, fusion à deux pièces, Esquive…)", () => {
    it("même état JSON à chaque tour, et les pièces sont réellement tirées", () => {
        const f = buildFusion(mon("fa", "rochison", 45), mon("fb", "cailloutchi", 45))
        try {
            const fused = { ...f.instance, uid: "fz", signatureItem: P("atk", 40, 50), signatureItem2: P("spe", 20, 70) }
            const teamA = [mon("a1", "plumiot", 40, undefined, { signatureItem: P("eva", 40, 45) }), fused, mon("a3", "feuillichot", 40, undefined, { signatureItem: P("def", 30, 60) })]
            const teamB = [mon("b1", "cailloutchi", 40, undefined, { signatureItem: P("spc", 40, 35) }), mon("b2", "feuillichot", 40, undefined, { signatureItem: P("atk", 20, 80) }), mon("b3", "namicha", 40, undefined, { signatureItem: P("hp", 30, 100) })]
            const canon = createBattle(teamA, teamB, { isWild: false, seed: 20261118, pvp: true })
            let c1: BattleState = JSON.parse(JSON.stringify(canon))
            let c2: BattleState = JSON.parse(JSON.stringify(canon))
            const script: Array<[PlayerAction, PlayerAction]> = [
                [MOVE0, MOVE0], [{ kind: "switch", teamIndex: 1 }, { kind: "move", moveIndex: 1 }], [MOVE0, { kind: "switch", teamIndex: 1 }],
                [{ kind: "move", moveIndex: 1 }, MOVE0], [{ kind: "switch", teamIndex: 2 }, { kind: "switch", teamIndex: 0 }], [MOVE0, { kind: "move", moveIndex: 2 }],
            ]
            const seen = { on: 0, off: 0, bench: 0, neverFielded: 0 }
            const fielded = new Set<string>([c1.player.team[c1.player.activeIndex].uid, c1.enemy.team[c1.enemy.activeIndex].uid])
            for (let t = 0, i = 0; t < 60 && c1.phase !== "ended"; t++) {
                const alive = (s: BattleState, side: "player" | "enemy") => s[side].team.findIndex((m) => m.currentHp > 0)
                let a: PlayerAction, b: PlayerAction
                if (c1.forcedSwitch === "player") { a = { kind: "switch", teamIndex: alive(c1, "player") }; b = MOVE0 }
                else if (c1.forcedSwitch === "enemy") { a = MOVE0; b = { kind: "switch", teamIndex: alive(c1, "enemy") } }
                else [a, b] = script[i++ % script.length]
                c1 = resolveTurnPvp(c1, a, b)
                c2 = resolveTurnPvp(c2, a, b)
                expect(JSON.stringify(c2)).toBe(JSON.stringify(c1))
                for (const side of [c1.player, c1.enemy]) side.team.forEach((m, idx) => {
                    if (m.sigActive === true) seen.on++
                    if (m.sigActive === false) seen.off++
                    if (idx !== side.activeIndex && typeof m.sigActive === "boolean" && m.currentHp > 0) seen.bench++
                    // Jamais entré sur le terrain et pourtant tiré : le BANC est bien tiré (l'ancien moteur ne tirait que les actifs).
                    if (!fielded.has(m.uid) && typeof m.sigActive === "boolean") seen.neverFielded++
                })
                fielded.add(c1.player.team[c1.player.activeIndex].uid); fielded.add(c1.enemy.team[c1.enemy.activeIndex].uid)
            }
            expect(seen.on).toBeGreaterThan(0)
            expect(seen.off).toBeGreaterThan(0)
            expect(seen.bench).toBeGreaterThan(0)
            expect(seen.neverFielded).toBeGreaterThan(0)
        } finally { disposeFusion(f.speciesId) }
    })
})

describe("MP_VERSION", () => {
    it("bumpé pour la refonte du moteur des pièces (18/11/2026)", () => {
        expect(MP_VERSION).not.toBe("mp-2026-11-01.5")
        expect(MP_VERSION).toBe("mp-2026-11-18.1")
    })
})
