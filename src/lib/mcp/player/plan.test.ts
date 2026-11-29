import { describe, it, expect } from "vitest"
import { planSets } from "./plan"

describe("planSets", () => {
    it("une valeur par série, tous exercices", () => {
        const r = planSets({ pushups: [20, 20, 20], plank_seconds: [90] })
        expect(r).toMatchObject({ ok: true, sets: [{ exercise: "PUSHUP", reps: 20 }, { exercise: "PUSHUP", reps: 20 }, { exercise: "PUSHUP", reps: 20 }, { exercise: "PLANK", reps: 90 }] })
        if (r.ok) expect(r.summary).toBe("3 séries (20 + 20 + 20) = 60 pompes ; 1 série (90) = 90 s de gainage")
    })
    it("refuse vide, zéro, décimal, trop grand, trop de séries", () => {
        expect(planSets({}).ok).toBe(false)
        expect(planSets({ pushups: [] }).ok).toBe(false)
        expect(planSets({ pushups: [0] }).ok).toBe(false)
        expect(planSets({ squats: [12.5] }).ok).toBe(false)
        expect(planSets({ pullups: [501] }).ok).toBe(false)
        expect(planSets({ plank_seconds: [7201] }).ok).toBe(false)
        expect(planSets({ pushups: "20" }).ok).toBe(false)
        expect(planSets({ pushups: Array(31).fill(1) }).ok).toBe(false)
    })
})
