import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { HELD_ITEMS, heldStatMult, heldOutgoingDmgMult, heldIncomingDmgMult, heldEffect, consumeHeldConsumable } from "./heldItems"
import { buildFusion, disposeFusion, fusionParentFromInstance } from "./fusionMon"
import { fusionPieceLine } from "./artisane"
import { createMonInstance } from "../battle/factory"

// OBJETS TENUS — un FUSIONNÉ hérite des 2 objets de ses parents (heldItem + heldItem2). Les helpers les COMBINENT
// (le moteur les lit → engine.ts inchangé). Un Daemon normal (1 objet) reste byte-identique.
const all = Object.values(HELD_ITEMS)
const lefto = all.find((i) => i.leftoversFrac)!            // Restes (leftoversFrac 16)
const boost = all.find((i) => i.typeBoost && !i.species)!  // objet de type (+10 %, sans verrou d'espèce)

describe("Atelier de fusion : les objets hérités sont affichés (Zyran, 17/11/2026)", () => {
    // ⚠️ CONTRAT CHANGÉ le 18/11/2026 (« que toutes les pièces de l'Artisane fonctionnent pour de vrai », décision D1 de Sartay).
    //   AVANT : la pièce d'un parent était fondue dans ses stats à sa valeur espérée (parentStatsWithSignature, supprimée), d'où
    //   « déjà dans les stats », et l'Esquive ne passait pas (« l'Esquive ne passe pas »). Ce test figeait ces deux textes.
    //   DEPUIS : la fusion PORTE la pièce de chacun de ses parents (même %, même précision, tirée à chaque tour, Esquive comprise).
    //   La ligne la décrit telle quelle, lue sur l'instance parent (fusionParentFromInstance → piece, la source du calcul).
    it("chaque fusion montre l'objet tenu de ses deux parents (baies comprises), la pièce de l'Artisane PORTÉE, ou le mode d'emploi", () => {
        const src = fs.readFileSync(path.join(process.cwd(), "src/app/gamebook/yellow/YellowDevClient.tsx"), "utf8")
        const i = src.indexOf("🎒 OBJETS HÉRITÉS (Sartay, 17/11/2026)")
        expect(i).toBeGreaterThan(0)
        // …dans la boucle des fusions de l'ATELIER (et pas ailleurs).
        expect(src.lastIndexOf("💻 ATELIER DE FUSION", i)).toBeGreaterThan(0)
        const block = src.slice(i, i + 3000)
        expect(block).toContain("const piece = fusionParentFromInstance(m).piece")
        expect(block).toContain("fusionPieceLine(piece, carriedPiece(m.uid)?.name, displayName(m))")
        expect(block).toContain("const it = getHeldItem(m.heldItem)")
        expect(block).toContain("🎒 Aucun objet hérité — équipe ses parents (fiche du Daemon → 🎒 Objet tenu)")
        // Les deux textes devenus FAUX ont disparu de tout le client.
        expect(src).not.toContain("déjà dans les stats")
        expect(src).not.toContain("l'Esquive ne passe pas")
    })
    it("la ligne d'une pièce portée par la fusion dit son effet réel, Esquive comprise (même source que buildFusion)", () => {
        const a = createMonInstance("tonytony", 50), b = createMonInstance("cryotyran", 50)
        a.signatureItem = { stat: "spc", pct: 40, precision: 100 }
        b.signatureItem = { stat: "eva", pct: 30, precision: 60 }
        const pa = fusionParentFromInstance(a), pb = fusionParentFromInstance(b)
        expect(fusionPieceLine(pa.piece!, "Orbe psychique", "Ténèbrir")).toBe("⚒️ Orbe psychique (Ténèbrir) : Spécial +40 % à chaque tour (précision 100 %)")
        expect(fusionPieceLine(pb.piece!, "Poussière d'ombre", "Cryotyran")).toBe("⚒️ Poussière d'ombre (Cryotyran) : Esquive +30 % à chaque tour (précision 60 %)")
        // …et la fusion construite porte bien ces deux pièces-là (la ligne ne promet rien d'autre que ce que le combat lit).
        const f = buildFusion(a, b)
        expect(f.instance.signatureItem).toEqual(pa.piece)
        expect(f.instance.signatureItem2).toEqual(pb.piece)
        disposeFusion(f.speciesId)
    })
    it("les baies sont des objets tenus : la fiche les trouve, la fusion les hérite", () => {
        const berry = Object.values(HELD_ITEMS).find((h) => h.category === "baie")!
        expect(berry).toBeDefined()
        const a = createMonInstance("tonytony", 50), b = createMonInstance("cryotyran", 50)
        a.heldItem = berry.id
        const f = buildFusion(a, b)
        expect(f.instance.heldItem).toBe(berry.id)
        disposeFusion(f.speciesId)
    })
})

describe("Objets tenus — fusion à 2 objets", () => {
    it("PARITÉ : 1 seul objet = comportement inchangé", () => {
        expect(heldEffect({ heldItem: lefto.id })?.id).toBe(lefto.id)
        expect(heldEffect({})).toBeUndefined()
        expect(heldOutgoingDmgMult({ heldItem: boost.id }, boost.typeBoost!)).toBeCloseTo(1 + (boost.typeBoostPct ?? 10) / 100)
        const otherType = boost.typeBoost === "FEU" ? "EAU" : "FEU" // un type garanti ≠ de celui de l'objet
        expect(heldOutgoingDmgMult({ heldItem: boost.id }, otherType)).toBe(1) // type non concerné → pas de boost
    })

    it("type-boost : les 2 objets se MULTIPLIENT (produit)", () => {
        const single = 1 + (boost.typeBoostPct ?? 10) / 100
        expect(heldOutgoingDmgMult({ heldItem: boost.id, heldItem2: boost.id }, boost.typeBoost!)).toBeCloseTo(single * single)
    })

    it("leftovers : soin COMBINÉ (dénominateur harmonique = max/a + max/b)", () => {
        const merged = heldEffect({ heldItem: lefto.id, heldItem2: lefto.id })
        expect(merged?.leftoversFrac).toBeCloseTo(1 / (1 / lefto.leftoversFrac! + 1 / lefto.leftoversFrac!)) // 2×16 → 8
    })

    it("statMult : combiné par stat (produit) si un objet de stat non-signature existe", () => {
        const stat = all.find((i) => i.statMult && !i.species)
        if (!stat) return
        const k = Object.keys(stat.statMult!)[0] as keyof ReturnType<typeof heldStatMult>
        const v = (stat.statMult as Record<string, number>)[k as string]
        expect(heldStatMult({ heldItem: stat.id, heldItem2: stat.id })[k]).toBeCloseTo(v * v)
    })

    it("critStage : sommé quand les 2 objets en ont", () => {
        const crit = all.find((i) => i.critStage && !i.species)
        if (!crit) return
        expect(heldEffect({ heldItem: crit.id, heldItem2: crit.id })?.critStage).toBe(crit.critStage! * 2)
    })

    // ⚠️ CONTRAT CHANGÉ le 15/10/2026 (bug des baies de Jacanon). AVANT : un consommable en slot 2 était rendu INERTE,
    //   parce que le moteur ne savait consommer que `mon.heldItem` — le rendre visible aurait créé une immunité
    //   PERMANENTE. C'était le moindre mal, et c'est ce qui rendait muettes les baies d'un fusionné « passif × baie ».
    //   DEPUIS : consumeHeldConsumable retire le BON slot. Le consommable du slot 2 est donc actif, ET consommé.
    it("consommable (negateStatDrop / Herbe Blanche) : actif depuis les DEUX slots, consommé depuis le bon (pas d'immunité permanente)", () => {
        const herb = all.find((i) => i.negateStatDrop && !i.species)
        if (!herb) return
        expect(heldEffect({ heldItem: herb.id })?.negateStatDrop).toBe(true)                    // slot 1 → actif
        const m = { heldItem: lefto.id as string | undefined, heldItem2: herb.id as string | undefined }
        expect(heldEffect(m)?.negateStatDrop).toBe(true)                                        // slot 2 → actif AUSSI désormais
        expect(consumeHeldConsumable(m, "negate")?.id).toBe(herb.id)                           // …et c'est LUI qui est consommé
        expect(m.heldItem2).toBeUndefined()
        expect(m.heldItem, "les Restes du slot 1 ne sont pas touchés").toBe(lefto.id)
        expect(heldEffect(m)?.negateStatDrop, "plus d'immunité après consommation").toBeFalsy()
    })

    it("dégâts entrants physiques : les 2 réducteurs se multiplient", () => {
        const shell = all.find((i) => i.physDmgTakenMult !== undefined && !i.species)
        if (!shell) return
        expect(heldIncomingDmgMult({ heldItem: shell.id, heldItem2: shell.id }, true)).toBeCloseTo(shell.physDmgTakenMult! ** 2)
    })

    it("SIGNATURE via PARENT : la Coquille Tonytony s'applique à une fusion CONTENANT tonytony", () => {
        const f = buildFusion(createMonInstance("tonytony", 50), createMonInstance("cryotyran", 50))
        f.instance.heldItem = "coquille_tony"
        expect(heldEffect(f.instance)?.id).toBe("coquille_tony") // verrou « tonytony » satisfait par le PARENT
        disposeFusion(f.speciesId)
        // Contre-preuve : sur une fusion SANS tonytony, l'objet signature ne s'applique pas.
        const g = buildFusion(createMonInstance("cryotyran", 50), createMonInstance("magnetor", 50))
        g.instance.heldItem = "coquille_tony"
        expect(heldEffect(g.instance)).toBeUndefined()
        disposeFusion(g.speciesId)
    })
})
