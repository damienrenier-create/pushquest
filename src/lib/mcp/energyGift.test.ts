import { describe, it, expect } from "vitest"
import { planEnergyGift, saveFactsOf, MAX_GIFT, type GiftInput } from "./energyGift"

// 🔌 Connecteur Claude — offrir de l'énergie : les vérifications des dons faits à la main (Kingme 07/11 et 17/11, Zyran 27/11).
const live = { hasSave: true, activeWorld: "live", ngplusBattles: 0, energy: 901, cap: 50_202, grantMarkers: [] as string[] }
const base: GiftInput = { nickname: "Zyran", isGuest: true, amount: 50_000, pending: 0, pendingNote: null, save: live }

describe("offrir de l'énergie", () => {
    it("le cas du 27/11 : 50 000 ⚡ à Zyran, mot par défaut en 2 répliques sans mot de muscu", () => {
        const p = planEnergyGift(base)
        expect(p.ok).toBe(true)
        if (!p.ok) return
        expect(p.newPending).toBe(50_000)
        expect(p.newNote.split("\n")).toHaveLength(2)
        expect(p.newNote).toContain("50 000 ⚡")
        expect(p.warnings).toEqual([])
    })
    it("montant : entier, au moins 1, au plus le plafond", () => {
        for (const amount of [0, -5, 1.5, "abc", MAX_GIFT + 1]) expect(planEnergyGift({ ...base, amount }).ok).toBe(false)
        expect(planEnergyGift({ ...base, amount: "20000" }).ok).toBe(true)
    })
    it("⚠️ une empreinte du même total dans la sauvegarde avalerait le don : refusé, avec un autre montant proposé", () => {
        const p = planEnergyGift({ ...base, save: { ...live, grantMarkers: ["genie_grant_50000"] } })
        expect(p.ok).toBe(false)
        if (!p.ok) expect(p.error).toContain("50 001")
        expect(planEnergyGift({ ...base, save: { ...live, grantMarkers: ["genie_grant_500000"] } }).ok).toBe(true)
    })
    it("un don qui attend déjà s'ADDITIONNE, et l'empreinte vérifiée est celle du nouveau total", () => {
        const p = planEnergyGift({ ...base, pending: 2_000, pendingNote: "🍝 « Joyeuse fête ! »" })
        expect(p.ok && p.newPending).toBe(52_000)
        expect(p.ok && p.newNote.split("\n")).toHaveLength(3)
        expect(planEnergyGift({ ...base, pending: 2_000, save: { ...live, grantMarkers: ["genie_grant_52000"] } }).ok).toBe(false)
    })
    it("compte fun : aucun mot de muscu dans le mot ; compte normal : permis", () => {
        expect(planEnergyGift({ ...base, note: "🍝 « Pour tes 100 pompes ! »" }).ok).toBe(false)
        expect(planEnergyGift({ ...base, note: "🍝 « Bravo pour tes reps »" }).ok).toBe(false)
        expect(planEnergyGift({ ...base, isGuest: false, note: "🍝 « Pour tes 100 pompes ! »" }).ok).toBe(true)
    })
    it("8 répliques au plus, mot en attente compris", () => {
        const pendingNote = Array.from({ length: 7 }, (_, i) => `ligne ${i}`).join("\n")
        expect(planEnergyGift({ ...base, pending: 10, pendingNote, note: "un\ndeux" }).ok).toBe(false)
        expect(planEnergyGift({ ...base, pending: 10, pendingNote, note: "un" }).ok).toBe(true)
    })
    it("run 3, rejeu, run 2 abandonnable, jamais joué : le don part mais attendra (avertissement)", () => {
        for (const save of [{ ...live, activeWorld: "run3" }, { ...live, activeWorld: "replay" }, { ...live, activeWorld: "ngplus", ngplusBattles: 3 }, { ...live, hasSave: false }]) {
            const p = planEnergyGift({ ...base, save })
            expect(p.ok && p.warnings.length).toBe(1)
        }
        const engaged = planEnergyGift({ ...base, save: { ...live, activeWorld: "ngplus", ngplusBattles: 16 } })
        expect(engaged.ok && engaged.warnings).toEqual([])
    })
})

describe("lecture de la sauvegarde", () => {
    it("monde actif, énergie du monde actif, empreintes de tous les mondes", () => {
        const f = saveFactsOf({ reps: 10, repsCap: 100, activeWorld: "ngplus", geniePaid: ["genie_grant_20000"], ngplusWorld: { reps: 5, repsCap: 60, ngplusBattles: 40, geniePaid: ["genie_grant_10000"] } })
        expect(f).toMatchObject({ hasSave: true, activeWorld: "ngplus", energy: 5, cap: 60, ngplusBattles: 40 })
        expect(f.grantMarkers.sort()).toEqual(["genie_grant_10000", "genie_grant_20000"])
        expect(saveFactsOf(null).hasSave).toBe(false)
    })
})
