import { describe, expect, it } from "vitest"
import {
    ADVENT_CHALLENGES, ADVENT_DAY_COUNT, ADVENT_STREAK_CAP, ADVENT_XP_BY_LEVEL, ADVENT_XP_REASON_PREFIX,
    adventCanCheck, adventCanEncode, adventCanUncheck, adventDate, adventDayOf, adventDayState, adventDeadline, adventEveNote,
    adventRepsSummary, adventStreakBonus, adventStreakNow, adventVisible, adventXpAdjustments, adventXpPlan, daysBetween,
} from "./calendar"
import { planSets } from "../mcp/player/plan"
import { getRequiredRepsForDate } from "../challenge"

const D = (n: number) => adventDate(n)

describe("Calendrier de l'Avent : dates", () => {
    it("jours et dates", () => {
        expect(D(1)).toBe("2026-12-01")
        expect(D(24)).toBe("2026-12-24")
        expect(adventDayOf("2026-12-05")).toBe(5)
        expect(adventDayOf("2026-12-25")).toBeNull()
        expect(adventDayOf("2025-12-05")).toBeNull()
        expect(adventDayOf("2026-11-30")).toBeNull()
        expect(daysBetween("2026-11-30", "2026-12-01")).toBe(1)
        expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1)
    })

    it("visible du 1er au 31 décembre seulement", () => {
        expect(adventVisible("2026-11-30")).toBe(false)
        expect(adventVisible("2026-12-01")).toBe(true)
        expect(adventVisible("2026-12-31")).toBe(true)
        expect(adventVisible("2027-01-01")).toBe(false)
    })

    it("un jour s'ouvre à sa date, se coche encore 3 jours, puis se ferme", () => {
        expect(adventDayState(2, "2026-12-01")).toBe("locked")
        expect(adventDayState(2, "2026-12-02")).toBe("open")
        expect(adventDayState(2, "2026-12-05")).toBe("open")
        expect(adventDayState(2, "2026-12-06")).toBe("closed")
        expect(adventDeadline(2)).toBe("2026-12-05")
        expect(adventDeadline(24)).toBe("2026-12-27")
    })

    it("on ne coche qu'un jour ouvert dont le défi est écrit", () => {
        expect(adventCanCheck(1, "2026-12-01")).toBe(true)
        expect(adventCanCheck(2, "2026-12-01")).toBe(false) // pas encore arrivé
        expect(adventCanCheck(1, "2026-12-05")).toBe(false) // trop tard
        expect(adventCanCheck(0, "2026-12-01")).toBe(false)
        expect(adventCanCheck(1.5, "2026-12-01")).toBe(false)
        const unwritten = Array.from({ length: ADVENT_DAY_COUNT }, (_, i) => i + 1).find((d) => !ADVENT_CHALLENGES[d])
        if (unwritten) expect(adventCanCheck(unwritten, D(unwritten))).toBe(false)
    })
})

describe("Calendrier de l'Avent : les défis donnés par Sartay", () => {
    it("les 5 premiers jours sont écrits, avec une difficulté", () => {
        for (let d = 1; d <= 5; d++) {
            const c = ADVENT_CHALLENGES[d]
            expect(c, `jour ${d}`).toBeTruthy()
            expect([1, 2, 3]).toContain(c!.level)
        }
        expect(ADVENT_CHALLENGES[1]!.title).toContain("pompes")
        expect(ADVENT_CHALLENGES[2]!.title).toContain("gainage")
        expect(ADVENT_CHALLENGES[3]!.title).toContain("squats")
        expect(ADVENT_CHALLENGES[4]!.title).toContain("insolite")
        expect(ADVENT_CHALLENGES[5]!.title).toContain("30 reps")
    })

    it("les jours 6 à 9 (03/12) : chansons, mots-clés, difficulté", () => {
        expect(ADVENT_CHALLENGES[6]!.song).toContain("Thunderstruck")
        expect(ADVENT_CHALLENGES[6]!.ideas!.join(" ")).toContain("burpee")
        expect(ADVENT_CHALLENGES[7]!.song).toContain("One More Time")
        expect(ADVENT_CHALLENGES[7]!.ideas!.join(" ")).toMatch(/celebrate.*squat sauté/)
        expect(ADVENT_CHALLENGES[8]!.ideas!.join(" ")).toMatch(/baby.*pompe.*donne-moi.*squat/)
        expect(ADVENT_CHALLENGES[9]!.ideas!.join(" ")).toMatch(/Roxanne.*traction.*3 squats/)
        for (let d = 6; d <= 9; d++) expect([1, 2, 3]).toContain(ADVENT_CHALLENGES[d]!.level)
    })

    it("les jours 10 à 12 (09/12) : les nombres affichés collent à l'objectif du jour", () => {
        const ideas = (d: number) => ADVENT_CHALLENGES[d]!.ideas!.join(" ")
        const goal = (d: number) => getRequiredRepsForDate(D(d))
        for (const d of [10, 11, 12]) expect(ideas(d)).toContain(`${goal(d)} reps`)
        expect(ideas(10)).toContain(`${Math.ceil(goal(10) / 10)} par série`)
        expect(ideas(11)).toContain(`${Math.ceil(goal(11) / 11)} séries de 11`)
        let sum = 0, last = 0
        while (sum < goal(12)) sum += ++last
        expect(ideas(12)).toContain(`la série de ${last}`)
    })

    it("les jours 14 à 21 (12/12) : écrits, avec les bons nombres", () => {
        for (let d = 14; d <= 21; d++) expect([1, 2, 3], `jour ${d}`).toContain(ADVENT_CHALLENGES[d]!.level)
        const ideas = (d: number) => ADVENT_CHALLENGES[d]!.ideas!.join(" ")
        const goal = (d: number) => getRequiredRepsForDate(D(d))
        // 17 : 26 + 25 + … + 1 tombe pile sur l'objectif du jour.
        let countdown = 0
        for (let n = 26; n >= 1; n--) countdown += n
        expect(countdown).toBe(goal(17))
        expect(ideas(17)).toContain(`${goal(17)} reps`)
        expect(ADVENT_CHALLENGES[17]!.text).toContain("26")
        // 19 : as = 1 … roi = 13, quatre couleurs ; le paquet dépasse l'objectif du jour.
        const deck = 4 * Array.from({ length: 13 }, (_, i) => i + 1).reduce((a, b) => a + b, 0)
        expect(deck).toBe(364)
        expect(deck).toBeGreaterThanOrEqual(goal(19))
        expect(ideas(19)).toContain(`${deck} reps (objectif : ${goal(19)})`)
        // 20 et 21 : les deux chansons, exercice au choix.
        expect(ADVENT_CHALLENGES[20]!.song).toContain("All I Want for Christmas Is You")
        expect(ADVENT_CHALLENGES[21]!.song).toContain("Last Christmas")
        for (const d of [20, 21]) expect(ADVENT_CHALLENGES[d]!.text).toContain("Tu choisis l'exercice")
    })

    it("la veille du 14 (le 13), le calendrier prévient d'ouvrir la case dès le réveil", () => {
        expect(adventEveNote(D(13))).toEqual({ day: 14, note: expect.stringContaining("dès ton réveil") })
        expect(adventEveNote(D(12))).toBeNull()
        expect(adventEveNote(D(14))).toBeNull()
        expect(adventEveNote(D(24))).toBeNull()
        expect(adventEveNote("2026-11-30")).toBeNull()
        // La note ne dit rien du défi caché au-delà de l'heure.
        expect(adventEveNote(D(13))!.note).not.toContain("50")
    })
})

describe("Calendrier de l'Avent : reps proposées par le Dieu Spaghetti", () => {
    it("seul le 6 décembre propose des reps : 4 × 60 squats et 3 × 10 pompes", () => {
        const withReps = Object.entries(ADVENT_CHALLENGES).filter(([, c]) => c?.reps).map(([d]) => Number(d))
        expect(withReps).toEqual([6])
        expect(ADVENT_CHALLENGES[6]!.reps).toEqual({ squats: [60, 60, 60, 60], pushups: [10, 10, 10] })
        expect(adventRepsSummary(ADVENT_CHALLENGES[6]!.reps!)).toBe("4 × 60 squats et 3 × 10 pompes")
    })

    it("les séries proposées passent le contrôle du connecteur des joueurs (mêmes plafonds que l'app)", () => {
        const plan = planSets(ADVENT_CHALLENGES[6]!.reps!)
        expect(plan.ok).toBe(true)
        if (plan.ok) {
            expect(plan.sets.filter((s) => s.exercise === "SQUAT").reduce((a, s) => a + s.reps, 0)).toBe(240)
            expect(plan.sets.filter((s) => s.exercise === "PUSHUP").reduce((a, s) => a + s.reps, 0)).toBe(30)
        }
    })

    it("résumé : séries différentes et plusieurs exercices", () => {
        expect(adventRepsSummary({ squats: [20, 15] })).toBe("20 + 15 squats")
        expect(adventRepsSummary({ pushups: [10], pullups: [5, 5], plank_seconds: [60] })).toBe("1 × 10 pompes, 2 × 5 tractions et 1 × 60 s de gainage")
    })

    it("on encode une seule fois, défi coché, fenêtre ouverte ; ensuite on ne peut plus décocher", () => {
        expect(adventCanEncode(6, D(6), true, false)).toBe(true)
        expect(adventCanEncode(6, D(6), false, false)).toBe(false) // pas coché
        expect(adventCanEncode(6, D(6), true, true)).toBe(false) // déjà encodé
        expect(adventCanEncode(6, D(5), true, false)).toBe(false) // pas encore ouvert
        expect(adventCanEncode(6, D(10), true, false)).toBe(false) // trop tard
        expect(adventCanEncode(7, D(7), true, false)).toBe(false) // pas de reps proposées
        expect(adventCanUncheck(6, D(6), false)).toBe(true)
        expect(adventCanUncheck(6, D(6), true)).toBe(false)
    })
})

describe("Calendrier de l'Avent : XP", () => {
    it("bonus de série : +20 par défi déjà fait juste avant, plafonné", () => {
        expect(adventStreakBonus(1)).toBe(0)
        expect(adventStreakBonus(2)).toBe(20)
        expect(adventStreakBonus(5)).toBe(80)
        expect(adventStreakBonus(11)).toBe(ADVENT_STREAK_CAP)
        expect(adventStreakBonus(24)).toBe(ADVENT_STREAK_CAP)
    })

    it("chaque jour coché rapporte sa difficulté + la série", () => {
        const plan = adventXpPlan([D(1), D(2), D(3)])
        expect(plan.map((l) => [l.day, l.streak, l.total])).toEqual([
            [1, 1, ADVENT_XP_BY_LEVEL[ADVENT_CHALLENGES[1]!.level]],
            [2, 2, ADVENT_XP_BY_LEVEL[ADVENT_CHALLENGES[2]!.level] + 20],
            [3, 3, ADVENT_XP_BY_LEVEL[ADVENT_CHALLENGES[3]!.level] + 40],
        ])
    })

    it("un trou remet la série à zéro ; le combler après coup la rallonge", () => {
        const holed = adventXpPlan([D(1), D(3)])
        expect(holed.find((l) => l.day === 3)!.streak).toBe(1)
        const filled = adventXpPlan([D(1), D(3), D(2)])
        expect(filled.find((l) => l.day === 3)!.streak).toBe(3)
    })

    it("dates hors calendrier, doublons et jours sans défi ne rapportent rien", () => {
        const plan = adventXpPlan([D(1), D(1), "2026-11-30", "2026-12-25", "n'importe quoi"])
        expect(plan).toHaveLength(1)
        expect(adventXpPlan([])).toEqual([])
    })

    it("lignes XpAdjustment : une par jour coché, datée du jour du défi", () => {
        const adj = adventXpAdjustments([D(2), D(1)])
        expect(adj).toEqual([
            { amount: adventXpPlan([D(1)])[0].total, reason: ADVENT_XP_REASON_PREFIX + D(1), date: D(1) },
            { amount: adventXpPlan([D(1), D(2)])[1].total, reason: ADVENT_XP_REASON_PREFIX + D(2), date: D(2) },
        ])
    })
})

describe("Calendrier de l'Avent : série en cours", () => {
    it("la série d'hier tient tant qu'aujourd'hui n'est pas coché", () => {
        expect(adventStreakNow([D(1), D(2)], D(3))).toEqual({ streak: 2, todayDone: false })
        expect(adventStreakNow([D(1), D(2), D(3)], D(3))).toEqual({ streak: 3, todayDone: true })
    })

    it("un jour manqué avant aujourd'hui casse la série", () => {
        expect(adventStreakNow([D(1)], D(3))).toEqual({ streak: 0, todayDone: false })
        expect(adventStreakNow([D(1), D(3)], D(3))).toEqual({ streak: 1, todayDone: true })
    })

    it("avant le 1er décembre : rien", () => {
        expect(adventStreakNow([], "2026-11-30")).toEqual({ streak: 0, todayDone: false })
    })
})
