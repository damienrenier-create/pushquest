import { describe, it, expect } from "vitest"
import { createBattle, resolveTurn, resolveTurnPvp, type BattleState, type PlayerAction } from "./engine"
import { createMonInstance } from "./factory"
import type { MonInstance } from "./types"
import { getTrainer } from "../data/trainers"
import { buildFusion, disposeFusion } from "../data/fusionMon"

// GARDE-FOU « COMBATS SANS PIÈCE = BYTE-IDENTIQUES » (Sartay, 18/11/2026) — règle absolue n° 5 de la refonte des pièces de
// l'Artisane. Les empreintes ci-dessous ont été CAPTURÉES AVEC LE MOTEUR D'AVANT la refonte (même scénario, mêmes actions) :
// un combat où AUCUN Daemon ne porte de pièce doit consommer EXACTEMENT le même flux aléatoire (seed final identique : chaque
// tirage Mulberry32 avance l'état d'une constante, donc même seed = même nombre de tirages) et produire EXACTEMENT le même état,
// tour par tour. Seule différence tolérée : l'ancien moteur écrivait `sigActive: false` sur les 2 actifs à chaque tour
// d'attaque, même sans pièce ; le nouveau n'écrit plus rien sur un Daemon sans pièce → la clé est ignorée dans l'empreinte.
// Si ce test casse après une retouche VOLONTAIRE du moteur ou des données (attaques, espèces…), recapturer les valeurs.

/** FNV-1a 32 bits d'une chaîne (empreinte stable, sans dépendance). */
function fnv(str: string): number {
    let h = 2166136261 >>> 0
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 }
    return h >>> 0
}
/** Empreinte de l'état COMPLET (événements du tour compris), sans la clé `sigActive` (cf. en-tête). */
const digest = (s: BattleState) => fnv(JSON.stringify(s, (k, v) => (k === "sigActive" ? undefined : v)))
/** Empreinte de toute la trace (un nombre par tour). */
const traceHash = (t: number[]) => fnv(t.join(","))

/** Instance à uid FIXE (le sel d'uid de la fabrique change à chaque chargement → empreintes instables sans ça). */
function mon(uid: string, speciesId: string, level: number, moveIds?: string[], extra: Partial<MonInstance> = {}): MonInstance {
    const m = createMonInstance(speciesId, level, moveIds ? { moveIds } : {})
    return { ...m, ...extra, uid }
}

/** Pilote SOLO déterministe : fenêtre d'envoi → reste ; changement forcé → 1er Daemon debout ; sinon l'action du script. */
function driveSolo(s0: BattleState, script: PlayerAction[], maxTurns = 40) {
    let s = s0; let i = 0; const trace: number[] = []
    for (let t = 0; t < maxTurns && s.phase !== "ended"; t++) {
        let a: PlayerAction
        if (s.enemySendOut) a = { kind: "stay" }
        else if (s.forcedSwitch === "player") a = { kind: "switch", teamIndex: s.player.team.findIndex((m) => m.currentHp > 0) }
        else a = script[i++ % script.length]
        s = resolveTurn(s, a)
        trace.push(digest(s))
    }
    return { s, trace }
}

/** Pilote PvP déterministe : le camp en changement forcé envoie son 1er Daemon debout ; sinon les actions du script. */
function drivePvp(s0: BattleState, script: Array<[PlayerAction, PlayerAction]>, maxTurns = 40) {
    let s = s0; let i = 0; const trace: number[] = []
    const firstAlive = (side: "player" | "enemy") => s[side].team.findIndex((m) => m.currentHp > 0)
    for (let t = 0; t < maxTurns && s.phase !== "ended"; t++) {
        let a: PlayerAction, b: PlayerAction
        if (s.forcedSwitch === "player") { a = { kind: "switch", teamIndex: firstAlive("player") }; b = { kind: "move", moveIndex: 0 } }
        else if (s.forcedSwitch === "enemy") { a = { kind: "move", moveIndex: 0 }; b = { kind: "switch", teamIndex: firstAlive("enemy") } }
        else [a, b] = script[i++ % script.length]
        s = resolveTurnPvp(s, a, b)
        trace.push(digest(s))
    }
    return { s, trace }
}

const MOVE = (i: number): PlayerAction => ({ kind: "move", moveIndex: i })
const SWITCH = (i: number): PlayerAction => ({ kind: "switch", teamIndex: i })

/** Scénario 1 — SAUVAGE : attaque, potion, Ball ratée, changement, fuite ratée, objet sur le banc, Restes. Le sauvage est
 *  quasi incapturable (captureMult) : la Ball rate en tirant normalement sa formule. */
function scenarioWild() {
    const team = [
        mon("p1", "rochison", 35, ["eboulis", "belier", "seisme", "lame_roche"], { heldItem: "restes" }),
        mon("p2", "plumiot", 31),
        mon("p3", "feuillichot", 33),
    ]
    team[0].currentHp = Math.max(1, team[0].currentHp - 15)
    const wild = { ...mon("w1", "rochison", 28), captureMult: 0.001 } as MonInstance
    const s0 = createBattle(team, [wild], { isWild: true, seed: 12, fleeChance: 20 })
    const script: PlayerAction[] = [
        MOVE(1), { kind: "item", itemId: "potion" }, { kind: "ball", itemId: "poke_ball" }, SWITCH(1), MOVE(0),
        { kind: "run" }, { kind: "item", itemId: "potion", targetIndex: 0 }, SWITCH(0), MOVE(0), MOVE(2),
    ]
    return driveSolo(s0, script)
}

/** Scénario 2 — DRESSEUR (fenêtre d'envoi, changements, potion). */
function scenarioTrainer() {
    const t = getTrainer("y_trainer_leo")!
    const enemy = t.team.map((m, i) => mon(`t${i}`, m.speciesId, m.level))
    const team = [mon("q1", "feuillichot", 7), mon("q2", "plumiot", 6)]
    const s0 = createBattle(team, enemy, { isWild: false, seed: 777 })
    const script: PlayerAction[] = [MOVE(0), SWITCH(1), MOVE(0), { kind: "item", itemId: "potion" }, SWITCH(0), MOVE(1)]
    return driveSolo(s0, script)
}

/** Scénario 3 — PvP (changements volontaires et forcés des deux côtés). */
function scenarioPvp() {
    const a = [mon("a1", "feuillichot", 14), mon("a2", "plumiot", 13), mon("a3", "cailloutchi", 12)]
    const b = [mon("b1", "cailloutchi", 14), mon("b2", "feuillichot", 12), mon("b3", "plumiot", 13)]
    const s0 = createBattle(a, b, { isWild: false, seed: 31337, pvp: true })
    const script: Array<[PlayerAction, PlayerAction]> = [
        [MOVE(0), MOVE(0)], [SWITCH(1), MOVE(1)], [MOVE(0), SWITCH(1)], [MOVE(1), MOVE(0)], [SWITCH(0), SWITCH(0)], [MOVE(0), MOVE(1)],
    ]
    return drivePvp(s0, script)
}

/** Scénario 4 — FUSION à stats FIGÉES (frozenStats) contre un sauvage : attaques, potion, Ball ratée, changements. */
function scenarioFusion() {
    const pa = mon("fa", "loupyre", 40), pb = mon("fb", "gouttiny", 38)
    const f = buildFusion(pa, pb)
    try {
        const wild = { ...mon("w2", "mottoche", 46), captureMult: 0.001 } as MonInstance
        const fused = { ...f.instance, uid: "fz" } // uid de la fabrique = sel aléatoire → figé ici
        const s0 = createBattle([fused, mon("f2", "rochison", 40, ["eboulis", "belier", "seisme", "lame_roche"])], [wild], { isWild: true, seed: 9001 })
        return driveSolo(s0, [MOVE(3), MOVE(0), { kind: "item", itemId: "potion" }, { kind: "ball", itemId: "poke_ball" }, SWITCH(1), MOVE(1), SWITCH(0), MOVE(2)])
    } finally { disposeFusion(f.speciesId) }
}

describe("Combats SANS pièce : flux aléatoire et résultat identiques au moteur d'avant (règle n° 5)", () => {
    const cases: Array<[string, () => { s: BattleState; trace: number[] }]> = [
        ["sauvage", scenarioWild], ["dresseur", scenarioTrainer], ["PvP", scenarioPvp], ["fusion figée", scenarioFusion],
    ]
    for (const [name, run] of cases) {
        it(`${name} : même seed final, même trace tour par tour, aucun sigActive écrit`, () => {
            const { s, trace } = run()
            const got = { seed: s.seed, turn: s.turn, outcome: s.outcome, turns: trace.length, trace: traceHash(trace) }
            expect(got).toEqual(GOLDEN[name])
            // Aucun Daemon sans pièce n'a de drapeau d'activation (le nouveau moteur n'écrit rien sur lui).
            for (const side of [s.player, s.enemy]) for (const m of side.team) {
                expect(m.sigActive).toBeUndefined()
                expect((m as { sigActive2?: boolean }).sigActive2).toBeUndefined()
            }
        })
    }
})

// Empreintes capturées avec le moteur d'AVANT la refonte des pièces (18/11/2026, MP_VERSION mp-2026-11-01.5).
const GOLDEN: Record<string, { seed: number; turn: number; outcome: string | null; turns: number; trace: number }> = {
    "sauvage": { seed: 3655555338, turn: 13, outcome: "win", turns: 13, trace: 4270893339 },
    "dresseur": { seed: 3783438497, turn: 14, outcome: "lose", turns: 15, trace: 2737642377 },
    "PvP": { seed: 560349510, turn: 24, outcome: "lose", turns: 27, trace: 3275866550 },
    "fusion figée": { seed: 1320045238, turn: 8, outcome: "win", turns: 8, trace: 3214842840 },
}
