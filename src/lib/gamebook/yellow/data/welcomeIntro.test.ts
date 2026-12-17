import { describe, expect, it } from "vitest"
import { welcomeOutro, welcomeScript } from "./welcomeIntro"

// Même liste que funWording.test.ts : un joueur fun ne lit jamais ces mots.
const NOT_FOR_FUN = /pompe|squat|quota|séance|sueur|transpir|workout|vraie vie|encod|(?<!\p{L})reps?(?!\p{L})/iu
const W = { firstName: "Emilie", host: "Le Père Noël" }

describe("Intro d'un lien personnel (cadeau de Sartay à Emilie, 17/12/2026)", () => {
    const all = [...welcomeScript(W), ...welcomeOutro(W, "Feuillichot")]

    it("dit son prénom et qui lui offre l'accès", () => {
        expect(welcomeScript(W)[0].text).toContain("EMILIE")
        expect(welcomeScript(W)[0].text).toContain("Le Père Noël M'a soufflé ton nom")
        expect(welcomeScript(W)[0].text).not.toContain("Sartay")
        expect(welcomeOutro(W, "Feuillichot")[0].text).toContain("Feuillichot")
        expect(welcomeOutro(W, "Feuillichot").at(-1)!.text).toContain("Emilie")
    })

    it("courte : 5 répliques avant le choix, 2 après (au lieu de 12, 3 et le discours des hauts faits)", () => {
        expect(welcomeScript(W)).toHaveLength(5)
        expect(welcomeOutro(W, "Feuillichot")).toHaveLength(2)
    })

    it("garde l'essentiel des règles fun : heure et jour, hauts faits, l'or, le starter, le palmarès", () => {
        const text = all.map((l) => l.text).join(" ")
        for (const word of ["HEURE", "JOUR", "HAUTS FAITS", "OR", "première fois", "PALMARÈS"]) expect(text).toContain(word)
    })

    it("aucun mot de muscu", () => {
        for (const l of all) expect(l.text).not.toMatch(NOT_FOR_FUN)
    })

    it("chaque réplique a un personnage et une image", () => {
        for (const l of all) {
            expect(l.speaker).toBeTruthy()
            expect(l.sprite).toMatch(/^\/yellow\/sprites\/npc\/[a-z_]+\.png$/)
        }
    })
})
