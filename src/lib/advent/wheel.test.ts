import { describe, expect, it } from "vitest"
import { ADVENT_CHALLENGES } from "./calendar"
import { getRequiredRepsForDate } from "../challenge"
import { quotaTotalWithGifts } from "../quota"
import {
    WHEEL_DATE, WHEEL_DAY, WHEEL_MAX_SPINS, WHEEL_SLICES, cleanSpins, quotaTotalWithWheel, wheelBonusReps, wheelEffectOf,
    wheelNote, wheelProgress, wheelRotation, type WheelEffect, type WheelSet,
} from "./wheel"

const S = (exercise: string, reps: number, more: Partial<WheelSet> = {}): WheelSet => ({ date: WHEEL_DATE, exercise, reps, ...more })
const QUOTA = getRequiredRepsForDate(WHEEL_DATE)
const DAY = [S("PUSHUP", 101), S("SQUAT", 80), S("SQUAT", 20), S("PULLUP", 10), S("PLANK", 60)] // 101 + 100 + 10 + 12 = 223
const ALL = WHEEL_SLICES.map((s) => s.effect)

describe("La roue des possibles (13 décembre)", () => {
    it("7 parts différentes, 3 chances, sur la case du 13 seulement", () => {
        expect(new Set(ALL).size).toBe(7)
        expect(WHEEL_MAX_SPINS).toBe(3)
        expect(WHEEL_DATE).toBe("2026-12-13")
        expect(QUOTA).toBe(347)
        expect(Object.entries(ADVENT_CHALLENGES).filter(([, c]) => c?.wheel).map(([d]) => Number(d))).toEqual([WHEEL_DAY])
    })

    it("le dernier tirage compte ; un tirage inconnu est ignoré", () => {
        expect(wheelEffectOf([])).toBeNull()
        expect(wheelEffectOf(["SQUATS_X2", "GOAL_1000"])).toBe("GOAL_1000")
        expect(cleanSpins(["SQUATS_X2", "???", "NOTHING"])).toEqual(["SQUATS_X2", "NOTHING"])
        expect(cleanSpins(null)).toEqual([])
    })

    it("compte double : on ajoute une fois l'exercice (gainage : 5 s = 1 rep)", () => {
        const bonus = (e: WheelEffect) => wheelBonusReps(e, WHEEL_DATE, DAY)
        expect(bonus("SQUATS_X2")).toBe(100)
        expect(bonus("PULLUPS_X2")).toBe(10)
        expect(bonus("PLANK_X2")).toBe(12)
        expect(bonus("PUSHUPS_X2")).toBe(101)
        expect(bonus("NOTHING")).toBe(0)
    })

    it("un autre jour, ou sans tirage, la roue ne change rien", () => {
        for (const e of ALL) expect(wheelBonusReps(e, "2026-12-12", DAY.map((s) => ({ ...s, date: "2026-12-12" })))).toBe(0)
        expect(wheelBonusReps(null, WHEEL_DATE, DAY)).toBe(0)
        // Des squats d'un autre jour ne s'ajoutent pas à ceux du 13.
        expect(wheelBonusReps("SQUATS_X2", WHEEL_DATE, [...DAY, S("SQUAT", 500, { date: "2026-12-12" })])).toBe(100)
    })

    it("« sans amende » : aucun tirage ne baisse le total qui décide de l'amende", () => {
        const plain = quotaTotalWithGifts(DAY, [], WHEEL_DATE, QUOTA)
        expect(plain).toBe(223)
        for (const e of ALL) expect(quotaTotalWithWheel(DAY, [], WHEEL_DATE, QUOTA, e)).toBeGreaterThanOrEqual(plain)
        // 347 pompes : journée réussie même avec « objectif 1000 » ou « pompes pour la moitié »…
        const done = [S("PUSHUP", QUOTA)]
        for (const e of ["GOAL_1000", "PUSHUPS_HALF"] as const) {
            expect(quotaTotalWithWheel(done, [], WHEEL_DATE, QUOTA, e)).toBe(QUOTA)
            // … mais le défi de l'Avent, lui, n'est pas réussi.
            expect(wheelProgress(e, done, [], QUOTA).missing).toBeGreaterThan(0)
        }
    })

    it("174 squats suffisent avec « squats ×2 », pas 173", () => {
        expect(quotaTotalWithWheel([S("SQUAT", 174)], [], WHEEL_DATE, QUOTA, "SQUATS_X2")).toBeGreaterThanOrEqual(QUOTA)
        expect(quotaTotalWithWheel([S("SQUAT", 173)], [], WHEEL_DATE, QUOTA, "SQUATS_X2")).toBeLessThan(QUOTA)
    })

    it("objectif du défi : 1000, moitié (au plus juste), ou l'objectif normal", () => {
        expect(wheelProgress("GOAL_1000", DAY, [], QUOTA)).toEqual({ total: 223, goal: 1000, missing: 777 })
        expect(wheelProgress("PUSHUPS_HALF", DAY, [], QUOTA)).toEqual({ total: 172, goal: 347, missing: 175 })
        expect(wheelProgress("NOTHING", DAY, [], QUOTA)).toEqual({ total: 223, goal: 347, missing: 124 })
        expect(wheelProgress("SQUATS_X2", DAY, [], QUOTA)).toEqual({ total: 323, goal: 347, missing: 24 })
        expect(wheelProgress("SQUATS_X2", [S("SQUAT", 500)], [], QUOTA).missing).toBe(0)
        // Débutant : son objectif à lui.
        expect(wheelProgress("SQUATS_X2", [S("SQUAT", 50)], [], 90).missing).toBe(0)
    })

    it("les reps offertes à un autre joueur ne sont pas doublées", () => {
        expect(wheelBonusReps("SQUATS_X2", WHEEL_DATE, [S("SQUAT", 40), S("SQUAT", 60, { offeredToUserId: "x" })])).toBe(40)
    })

    it("la ligne affichée sous l'objectif", () => {
        expect(wheelNote("SQUATS_X2", DAY, QUOTA)).toBe("🎡 Squats ×2 : +100 grâce à la roue")
        expect(wheelNote("GOAL_1000", DAY, QUOTA)).toBe("🎡 Objectif 1000 : 223 / 1000 pour le défi de l'Avent")
        expect(wheelNote("PUSHUPS_HALF", DAY, QUOTA)).toBe("🎡 Pompes ÷2 : 172 / 347 pour le défi de l'Avent")
        expect(wheelNote("NOTHING", DAY, QUOTA)).toBeNull()
    })

    it("la flèche s'arrête sur la part tirée, même après plusieurs lancers", () => {
        const slice = 360 / WHEEL_SLICES.length
        let angle = 0
        for (const i of [0, 6, 3, 3, 1, 5, 2, 4]) {
            const next = wheelRotation(angle, i)
            expect(next - angle).toBeGreaterThanOrEqual(5 * 360)
            expect(next - angle).toBeLessThan(6 * 360)
            const under = (((360 - (next % 360)) % 360) + 360) % 360 // angle de la roue sous la flèche
            expect(Math.floor(under / slice)).toBe(i)
            angle = next
        }
    })
})
