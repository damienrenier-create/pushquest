import { describe, it, expect } from "vitest"
import { craftCost, craftPrecision, craftLifetimeCap, craftItemName, clampPct, CRAFT_ITEM_NAMES, sanitizePiece, effectivePiece, clampPrecision, type PieceData } from "./artisane"

describe("Artisane — logique de craft", () => {
    it("coût = niveau × demande% (50 × 20 = 1000)", () => {
        expect(craftCost(50, 20)).toBe(1000)
        expect(craftCost(30, 10)).toBe(300)
        expect(craftCost(100, 40)).toBe(4000)
    })
    it("demande bornée 10–40 %", () => {
        expect(clampPct(5)).toBe(10)
        expect(clampPct(50)).toBe(40)
        expect(clampPct(25)).toBe(25)
    })
    it("précision : PV & shiny = 100 %, sinon ∝ potentiel génétique (ΣIV/75), plancher 20", () => {
        expect(craftPrecision("hp", 0, false)).toBe(100)   // PV toujours 100
        expect(craftPrecision("atk", 75, false)).toBe(100) // IV parfaits = 100
        expect(craftPrecision("atk", 0, false)).toBe(20)   // plancher 20
        expect(craftPrecision("atk", 37, false)).toBe(49)  // mi-IV ≈ 50 %
        expect(craftPrecision("def", 10, true)).toBe(100)  // shiny = 100
    })
    it("plafond à vie : 6 avant Ligue Fusion bronze, 12 après", () => {
        expect(craftLifetimeCap(false)).toBe(6)
        expect(craftLifetimeCap(true)).toBe(12)
    })
    it("nom d'objet déterministe dans le pool de la stat", () => {
        const n = craftItemName("atk", 3)
        expect(CRAFT_ITEM_NAMES.atk).toContain(n)
        expect(craftItemName("atk", 3)).toBe(n) // déterministe (même seed → même nom)
    })
})

// BORNES PARTOUT (Sartay, 18/11/2026) : une pièce valide = stat parmi les six, pct entier [10, 40], précision entière
// [20, 100], pièce PV à 100 %. Hors bornes → ramené dans les bornes ; stat inconnue → pièce ignorée.
describe("Artisane — sanitizePiece (pièce lue dans une save, un PvP ou une copie serveur)", () => {
    it("pièce valide : mêmes valeurs, dans un objet NEUF", () => {
        const raw = { stat: "spc", pct: 30, precision: 60 }
        const p = sanitizePiece(raw)
        expect(p).toEqual({ stat: "spc", pct: 30, precision: 60 })
        expect(p).not.toBe(raw)
        expect(sanitizePiece({ stat: "eva", pct: 40, precision: 100, junk: "x" })).toEqual({ stat: "eva", pct: 40, precision: 100 })
    })
    it("hors bornes → ramené dans les bornes, entiers", () => {
        expect(sanitizePiece({ stat: "atk", pct: 5, precision: 10 })).toEqual({ stat: "atk", pct: 10, precision: 20 })
        expect(sanitizePiece({ stat: "atk", pct: 500, precision: 1000 })).toEqual({ stat: "atk", pct: 40, precision: 100 })
        expect(sanitizePiece({ stat: "def", pct: 25.9, precision: 59.9 })).toEqual({ stat: "def", pct: 25, precision: 59 })
        expect(sanitizePiece({ stat: "spe", pct: -Infinity, precision: Infinity })).toEqual({ stat: "spe", pct: 10, precision: 100 })
    })
    it("pièce PV : précision toujours 100", () => {
        expect(sanitizePiece({ stat: "hp", pct: 40, precision: 30 })).toEqual({ stat: "hp", pct: 40, precision: 100 })
    })
    it("valeurs illisibles : repli historique de la save (pct → 10, précision → 100)", () => {
        expect(sanitizePiece({ stat: "atk" })).toEqual({ stat: "atk", pct: 10, precision: 100 })
        expect(sanitizePiece({ stat: "atk", pct: "40", precision: NaN })).toEqual({ stat: "atk", pct: 10, precision: 100 })
    })
    it("stat inconnue ou donnée cassée → pièce ignorée", () => {
        for (const raw of [{ stat: "acc", pct: 40, precision: 100 }, { stat: 3, pct: 40 }, { pct: 40 }, null, undefined, "atk", 42, []]) {
            expect(sanitizePiece(raw)).toBeUndefined()
        }
    })
    it("clampPrecision : [20, 100], entier", () => {
        expect(clampPrecision(0)).toBe(20)
        expect(clampPrecision(150)).toBe(100)
        expect(clampPrecision(73.8)).toBe(73)
    })
})

describe("Artisane — effectivePiece (la précision SUIT le Daemon, jamais moins que le jour de la forge)", () => {
    const ivs = (v: number) => ({ hp: v, atk: v, def: v, spe: v, spc: v })
    const item = (p: Partial<PieceData>) => ({ stat: "atk" as const, pct: 20, precision: 40, ...p })
    it("Daemon devenu parfait ou shiny → la précision monte (craftPrecision actuel)", () => {
        expect(effectivePiece(item({}), { ivs: ivs(15) })).toEqual({ stat: "atk", pct: 20, precision: 100 })
        expect(effectivePiece(item({}), { ivs: ivs(0), shiny: true })).toEqual({ stat: "atk", pct: 20, precision: 100 })
        expect(effectivePiece(item({}), { ivs: ivs(9) }).precision).toBe(craftPrecision("atk", 45, false)) // 60 > 40 forgés
    })
    it("Daemon moins bon qu'à la forge → la précision forgée est GARDÉE", () => {
        expect(effectivePiece(item({ precision: 90 }), { ivs: ivs(0) }).precision).toBe(90)
        expect(effectivePiece(item({ precision: 90 }), {}).precision).toBe(90) // IV absents
        expect(effectivePiece(item({ precision: 90 }), { ivs: { ...ivs(15), atk: NaN } }).precision).toBe(90) // IV illisibles
    })
    it("pièce PV : 100 % ; bornes appliquées (pct, précision)", () => {
        expect(effectivePiece(item({ stat: "hp", precision: 20 }), { ivs: ivs(0) })).toEqual({ stat: "hp", pct: 20, precision: 100 })
        expect(effectivePiece(item({ pct: 80, precision: 5 }), { ivs: ivs(0) })).toEqual({ stat: "atk", pct: 40, precision: 20 })
        expect(effectivePiece(item({ pct: 3, precision: 400 }), { ivs: ivs(0) })).toEqual({ stat: "atk", pct: 10, precision: 100 })
    })
})
