import { describe, expect, it } from "vitest"
import {
    SPRINT_DATES, SPRINT_MAX_EUR, applySprint, sprintBannerVisible, sprintEligible, sprintFor, sprintWonDates,
} from "./finalSprint"
import { getRequiredRepsForDate } from "../challenge"

const P = {} // joueur standard (pas d'onboarding)
const sets = (date: string, reps: number, exercise = "PUSHUP") => ({ date, exercise, reps })
const full = (date: string) => sets(date, getRequiredRepsForDate(date))
const fine = (date: string, amountEur = 10, status = "unpaid") => ({ date, amountEur, status })

describe("Sprint final : les dates", () => {
    it("15 jours, du 17 au 31 décembre 2026", () => {
        expect(SPRINT_DATES).toHaveLength(15)
        expect(SPRINT_DATES[0]).toBe("2026-12-17")
        expect(SPRINT_DATES[14]).toBe("2026-12-31")
        expect(SPRINT_MAX_EUR).toBe(150)
    })
    it("le message s'affiche du 17 au 31 seulement", () => {
        expect(sprintBannerVisible("2026-12-16")).toBe(false)
        expect(sprintBannerVisible("2026-12-17")).toBe(true)
        expect(sprintBannerVisible("2026-12-31")).toBe(true)
        expect(sprintBannerVisible("2027-01-01")).toBe(false)
    })
})

describe("Sprint final : jours réussis (même calcul que les amendes)", () => {
    it("quota rempli = jour réussi ; une rep de moins = raté", () => {
        const d = "2026-12-17"
        expect(sprintWonDates(P, [full(d)], [], d)).toEqual([d])
        expect(sprintWonDates(P, [sets(d, getRequiredRepsForDate(d) - 1)], [], d)).toEqual([])
    })
    it("gainage : 5 s = 1 rep, arrondi série par série comme les amendes", () => {
        const d = "2026-12-18" // objectif 352
        expect(getRequiredRepsForDate(d)).toBe(352)
        expect(sprintWonDates(P, [sets(d, 350), sets(d, 10, "PLANK")], [], d)).toEqual([d]) // 350 + 2
        // 7 s + 8 s = 15 s, mais série par série : 1 + 1 = 2 (pas 3) → 349 + 2 = 351, raté
        expect(sprintWonDates(P, [sets(d, 349), sets(d, 7, "PLANK"), sets(d, 8, "PLANK")], [], d)).toEqual([])
        expect(sprintWonDates(P, [sets(d, 350), sets(d, 9, "PLANK")], [], d)).toEqual([]) // 350 + 1
    })
    it("les reps offertes à quelqu'un d'autre ne comptent pas", () => {
        const d = "2026-12-19"
        expect(sprintWonDates(P, [{ ...full(d), offeredToUserId: "x" }], [], d)).toEqual([])
    })
    it("un jour futur ne compte pas ; aujourd'hui compte dès que c'est rempli ; avant le 17 rien", () => {
        const all = SPRINT_DATES.map(full)
        expect(sprintWonDates(P, all, [], "2026-12-20")).toEqual(["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"])
        expect(sprintWonDates(P, [full("2026-12-16")], [], "2026-12-17")).toEqual([])
        expect(sprintWonDates(P, all, [], "2027-01-05")).toHaveLength(15)
    })
    it("un joueur en démarrage a son propre objectif (plus bas)", () => {
        const start = { onboardingStartedAt: "2026-12-15" } // jour 3 le 17 : 30 + 3 + 3 = 36
        expect(sprintWonDates(start, [sets("2026-12-17", 36)], [], "2026-12-17")).toEqual(["2026-12-17"])
        expect(sprintWonDates(start, [sets("2026-12-17", 35)], [], "2026-12-17")).toEqual([])
    })
    it("invités, comptes fun et comptes système ne sont pas concernés", () => {
        expect(sprintEligible({})).toBe(true)
        expect(sprintEligible({ isGuest: true })).toBe(false)
        expect(sprintEligible({ gameMode: "fun" })).toBe(false)
        expect(sprintEligible({ isSystem: true })).toBe(false)
        const d = "2026-12-17"
        expect(sprintFor({ isGuest: true }, [full(d)], [], [fine("2026-12-01")], d).erasedEur).toBe(0)
    })
})

describe("Sprint final : l'argent (choix de Sartay : jamais sous 0 €, rien pour 2027)", () => {
    it("10 € par jour réussi, effacés de ce qu'il doit", () => {
        expect(applySprint([fine("2026-11-02"), fine("2026-11-03"), fine("2026-11-04")], 2))
            .toEqual({ daysWon: 2, creditEur: 20, erasedEur: 20, dueBeforeEur: 30, dueEur: 10 })
    })
    it("jamais sous 0 € : il doit 30 €, réussit 15 jours → 0 €, les 120 € en trop sont perdus", () => {
        const m = applySprint([fine("2026-11-02"), fine("2026-11-03"), fine("2026-11-04")], 15)
        expect(m).toEqual({ daysWon: 15, creditEur: 150, erasedEur: 30, dueBeforeEur: 30, dueEur: 0 })
    })
    it("150 € au plus", () => {
        const many = Array.from({ length: 30 }, (_, i) => fine(`2026-10-${String(i + 1).padStart(2, "0")}`))
        expect(applySprint(many, 20)).toMatchObject({ daysWon: 15, creditEur: 150, erasedEur: 150, dueEur: 150 })
    })
    it("efface aussi les amendes prises pendant le sprint", () => {
        expect(applySprint([fine("2026-12-20")], 3)).toMatchObject({ erasedEur: 10, dueEur: 0 })
    })
    it("les amendes de 2027 restent dues ; les amendes payées ne sont pas touchées", () => {
        const m = applySprint([fine("2026-12-28"), fine("2027-01-02", 4), fine("2026-11-10", 10, "paid"), fine("2026-11-11", 10, "DIVINE_INTERVENTION")], 15)
        expect(m).toMatchObject({ dueBeforeEur: 14, erasedEur: 10, dueEur: 4 })
    })
    it("amendes de montants différents (2 € à 10 €)", () => {
        expect(applySprint([fine("2026-03-12", 2), fine("2026-07-01", 7)], 1)).toMatchObject({ dueBeforeEur: 9, erasedEur: 9, dueEur: 0 })
    })
})
