import { describe, it, expect } from "vitest"
import { createBattle } from "./engine"
import { createMonInstance } from "./factory"
import { chooseAiAction } from "./ai"
import { Rng } from "./rng"
import type { MonInstance } from "./types"

// PIÈCES DE L'ARTISANE — l'IA décide la catégorie d'APOTHÉOSE comme le moteur (Sartay, 18/11/2026, relecture R1).
// Le moteur décide physique/spécial sur les stats SANS la pièce de ce tour (engine.dealMoveDamage). L'IA lisait les stats
// boostées : avec une pièce Attaque active, elle prévoyait un K.O. physique que le moteur jouait en Spécial.
// Cas figé : IA atk 100 / spc 110 + pièce Attaque +40 % (→ 140 quand elle s'active) ; cible def 5 / spc 999, 120 PV.

const frozen = (hp: number, atk: number, def: number, spe: number, spc: number) => ({ hp, atk, def, spe, spc })
function mk(uid: string, extra: Partial<MonInstance>): MonInstance {
    return { ...createMonInstance("rochison", 50, { moveIds: ["charge", "apotheose"] }), uid, ...extra }
}

describe("IA : Apothéose jugée sans la pièce du tour, comme le moteur", () => {
    const setup = (sigActive: boolean) => {
        const foe = mk("p", { frozenStats: frozen(120, 10, 5, 10, 999), frozenSpd: 999, currentHp: 120 })
        const ia = mk("e", { frozenStats: frozen(200, 100, 50, 50, 110), frozenSpd: 50, currentHp: 200, signatureItem: { stat: "atk", pct: 40, precision: 100 } })
        const s = createBattle([foe], [ia], { isWild: false, seed: 7 })
        const self = s.enemy.team[0]
        self.sigActive = sigActive
        return chooseAiAction(self, s.player.team[0], s.enemy.team, 0, "hof", new Rng(1))
    }
    it("pièce éteinte : l'IA joue Charge (Apothéose serait spéciale contre 999)", () => {
        expect(setup(false)).toMatchObject({ kind: "move", moveIndex: 0 })
    })
    it("pièce Attaque ALLUMÉE : même choix (avant : Apothéose, pour un faux K.O. physique)", () => {
        expect(setup(true)).toMatchObject({ kind: "move", moveIndex: 0 })
    })
})
