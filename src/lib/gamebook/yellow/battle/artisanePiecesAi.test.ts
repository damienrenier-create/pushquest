import { describe, it, expect, vi, beforeEach } from "vitest"
import { createBattle, resolveTurn, type PlayerAction } from "./engine"
import { createMonInstance } from "./factory"
import type { MonInstance } from "./types"

// PIÈCES DE L'ARTISANE — l'IA LIT LE TIRAGE DU TOUR (Sartay, 18/11/2026, spéc I3). Le tirage des pièces a lieu au début du
// tour, AVANT le choix de l'IA : quand l'ordinateur choisit son action, les drapeaux sigActive de son Daemon ET du Daemon du
// joueur sont déjà ceux de CE tour (avant : l'IA décidait sur le tirage du tour précédent, ou sans tirage du tout au 1er tour
// et aux tours Objet / Ball / fuite). On espionne chooseAiAction sans rien changer à son résultat (simple relais).

const seen = vi.hoisted(() => [] as Array<{ self: boolean | undefined; foe: boolean | undefined }>)
vi.mock("./ai", async (importOriginal) => {
    const orig = await importOriginal<typeof import("./ai")>()
    return {
        ...orig,
        chooseAiAction: (...args: Parameters<typeof orig.chooseAiAction>) => {
            seen.push({ self: args[0].sigActive, foe: args[1].sigActive })
            return orig.chooseAiAction(...args)
        },
    }
})

type Piece = NonNullable<MonInstance["signatureItem"]>
const P = (stat: Piece["stat"], pct: number, precision: number): Piece => ({ stat, pct, precision })
function mon(uid: string, speciesId: string, level: number, moveIds: string[], extra: Partial<MonInstance> = {}): MonInstance {
    const m = createMonInstance(speciesId, level, { moveIds })
    return { ...m, ...extra, uid }
}

describe("Pièces : le choix de l'IA voit le tirage du tour (les deux camps)", () => {
    beforeEach(() => { seen.length = 0 })
    // Précision 100 : la pièce s'allume à coup sûr dès qu'elle est tirée → si l'IA la voit allumée au 1er tour, le tirage
    //   a bien eu lieu AVANT son choix (l'ancien moteur la lui montrait encore éteinte : drapeau absent).
    const cases: Array<[string, PlayerAction]> = [
        ["tour d'attaque", { kind: "move", moveIndex: 0 }],
        ["tour Objet", { kind: "item", itemId: "potion" }],
        ["tour Ball ratée", { kind: "ball", itemId: "poke_ball" }],
        ["tour fuite ratée", { kind: "run" }],
    ]
    for (const [name, action] of cases) {
        it(`${name} : drapeaux déjà posés quand l'IA choisit`, () => {
            const s0 = createBattle(
                [mon("p", "plumiot", 30, ["charge"], { signatureItem: P("def", 40, 100) })],
                [mon("w", "cailloutchi", 30, ["charge"], { signatureItem: P("atk", 40, 100), captureMult: 0.0001 } as Partial<MonInstance>)],
                { isWild: true, seed: 404, fleeChance: 0 },
            )
            const s1 = resolveTurn(s0, action)
            expect(s1.phase).toBe("select")
            expect(seen.length).toBe(1)
            expect(seen[0]).toEqual({ self: true, foe: true })
        })
    }
})
