import { describe, it, expect } from "vitest"
import { fullStats } from "./stats"
import type { SpeciesData, MonInstance } from "./types"
import { hydratePlayer, getPlayer, addCraftedItem, canCraftSignature, setChampion, getCraftsUsed, setCraftedItemEquipped, equipHeldItem } from "../store/playerStore"
import { fusionParentFromInstance } from "../data/fusionMon"

const sp = { baseStats: { hp: 45, atk: 49, def: 49, spe: 45, spc: 65 } } as SpeciesData
const baseInst = { level: 50, ivs: { hp: 15, atk: 15, def: 15, spe: 15, spc: 15 } }

describe("Artisane — objet signature dans fullStats", () => {
    it("PV : boost TOUJOURS actif (per-combat), même sans sigActive", () => {
        const base = fullStats({ ...baseInst }, sp).hp
        const boosted = fullStats({ ...baseInst, signatureItem: { stat: "hp", pct: 20, precision: 100 } }, sp).hp
        expect(boosted).toBe(Math.floor(base * 1.2))
    })
    it("Attaque : boostée SEULEMENT si sigActive (jet PAR TOUR)", () => {
        const base = fullStats({ ...baseInst }, sp).atk
        const off = fullStats({ ...baseInst, signatureItem: { stat: "atk", pct: 50, precision: 50 } }, sp).atk
        const on = fullStats({ ...baseInst, signatureItem: { stat: "atk", pct: 50, precision: 50 }, sigActive: true }, sp).atk
        expect(off).toBe(base)                     // inactif ce tour → stat de base
        expect(on).toBe(Math.floor(base * 1.5))    // actif → +50 %
    })
    it("Esquive (eva) n'affecte PAS les base-stats (gérée dans accuracy.ts)", () => {
        const base = fullStats({ ...baseInst }, sp)
        const eva = fullStats({ ...baseInst, signatureItem: { stat: "eva", pct: 40, precision: 80 }, sigActive: true }, sp)
        expect(eva).toEqual(base)
    })
})

const mkMon = (uid: string): MonInstance => ({
    uid, speciesId: "x", level: 50, exp: 0, ivs: { hp: 15, atk: 15, def: 15, spe: 15, spc: 15 },
    currentHp: 1, status: "NONE", statusCounter: 0, moves: [{ moveId: "charge", pp: 35, ppMax: 35 }], owned: true,
})

describe("Artisane — gating & synchro signature (playerStore)", () => {
    it("verrou → champion → craft → forge à réarmer par une nouvelle Ligue ; baké sur le mon", () => {
        hydratePlayer({ team: [mkMon("a")], pc: [], craftedItems: undefined, craftsUsed: undefined, craftReady: undefined, isChampion: false, fusionChampionRoster: undefined })
        expect(canCraftSignature().reason).toBe("locked")     // aucune Ligue battue
        setChampion()
        expect(canCraftSignature().ok).toBe(true)             // champion → 1er craft déverrouillé
        const item = addCraftedItem({ stat: "atk", pct: 20, precision: 100, boundUid: "a", boundName: "A", boundSpeciesId: "x", name: "Croc de guerre" })
        expect(item).toBeTruthy()
        expect(getCraftsUsed()).toBe(1)
        expect(getPlayer().team[0].signatureItem).toEqual({ stat: "atk", pct: 20, precision: 100 }) // baké sur l'instance
        expect(canCraftSignature().reason).toBe("needLeague") // forge consommée → rebattre une Ligue
    })
    it("déséquiper retire la signature de l'instance", () => {
        hydratePlayer({ team: [mkMon("b")], pc: [], craftedItems: undefined, craftsUsed: undefined, craftReady: undefined, isChampion: true, fusionChampionRoster: undefined })
        const item = addCraftedItem({ stat: "spe", pct: 30, precision: 60, boundUid: "b", boundName: "B", boundSpeciesId: "x", name: "Plume véloce" })!
        expect(getPlayer().team[0].signatureItem?.stat).toBe("spe")
        setCraftedItemEquipped(item.id, false)
        expect(getPlayer().team[0].signatureItem).toBeUndefined()
    })
})

// RÈGLE « 1 SEUL OBJET » (Sartay 10/09) : un Daemon NORMAL ne peut pas porter à la fois un objet tenu du catalogue
// ET une pièce de l'Artisane. Les deux sens ne sont PAS symétriques, volontairement :
//   • équiper la PIÈCE évince l'objet tenu (qui retourne au sac) — le joueur choisit explicitement la pièce ;
//   • équiper un OBJET TENU sur un porteur de pièce est REFUSÉ — la pièce est plafonnée à 12 à vie, on ne la
//     retire jamais implicitement. Il faut passer par l'Artisane pour la déséquiper.
describe("Artisane — 1 seul objet par Daemon (pièce vs objet tenu)", () => {
    it("forger/équiper la pièce RENVOIE AU SAC l'objet tenu", () => {
        hydratePlayer({ team: [{ ...mkMon("c"), heldItem: "restes" }], pc: [], items: { restes: 0 }, craftedItems: undefined, craftsUsed: undefined, craftReady: undefined, isChampion: true, fusionChampionRoster: undefined })
        addCraftedItem({ stat: "atk", pct: 20, precision: 100, boundUid: "c", boundName: "C", boundSpeciesId: "x", name: "Croc de guerre" })
        expect(getPlayer().team[0].heldItem).toBeUndefined()          // slot libéré
        expect(getPlayer().items.restes).toBe(1)                      // l'objet est revenu au sac, pas détruit
        expect(getPlayer().team[0].signatureItem?.stat).toBe("atk")
    })
    it("un porteur de pièce REFUSE tout autre objet tenu (pas de déséquipement en douce)", () => {
        // La pièce est plafonnée à 12 À VIE : on ne la retire JAMAIS implicitement. equipHeldItem renvoie false
        // et l'état ne bouge pas d'un pouce (ni le sac, ni la pièce, ni le Daemon).
        hydratePlayer({ team: [mkMon("d")], pc: [], items: { restes: 1 }, craftedItems: undefined, craftsUsed: undefined, craftReady: undefined, isChampion: true, fusionChampionRoster: undefined })
        const item = addCraftedItem({ stat: "def", pct: 20, precision: 100, boundUid: "d", boundName: "D", boundSpeciesId: "x", name: "Carapace renforcée" })!
        expect(getPlayer().team[0].signatureItem?.stat).toBe("def")
        expect(equipHeldItem("d", "restes")).toBe(false)              // REFUSÉ
        expect(getPlayer().team[0].heldItem).toBeUndefined()          // rien n'est équipé
        expect(getPlayer().items.restes).toBe(1)                      // l'objet n'est pas consommé
        expect(getPlayer().team[0].signatureItem?.stat).toBe("def")   // la pièce reste ACTIVE
        expect(getPlayer().craftedItems?.find((c) => c.id === item.id)?.equipped).toBe(true)
    })

    it("une fois la pièce déséquipée à l'Artisane, l'objet tenu redevient possible", () => {
        hydratePlayer({ team: [mkMon("e")], pc: [], items: { restes: 1 }, craftedItems: undefined, craftsUsed: undefined, craftReady: undefined, isChampion: true, fusionChampionRoster: undefined })
        const item = addCraftedItem({ stat: "spe", pct: 20, precision: 100, boundUid: "e", boundName: "E", boundSpeciesId: "x", name: "Plume véloce" })!
        expect(equipHeldItem("e", "restes")).toBe(false)
        setCraftedItemEquipped(item.id, false)                        // retrait EXPLICITE
        expect(equipHeldItem("e", "restes")).toBe(true)
        expect(getPlayer().team[0].heldItem).toBe("restes")
    })
})

// La pièce doit ÊTRE PRISE EN COMPTE par la fusion (Sartay 10/09) : avant, `fullStats` l'ignorait hors combat
// (garde sigActive) et la fusion figeait ses stats → le bonus était purement perdu.
// ⚠️ MIS À JOUR le 18/11/2026 (décision Sartay D1 « fusion = comme sur le Daemon ») : ces tests figeaient l'ANCIENNE règle — la
//   pièce fondue dans les stats du PARENT à sa valeur espérée (pct × précision). Elle diluait l'effet (+40 % → +15 à +27 % sur la
//   fusion), pouvait changer le type ou les attaques, et perdait l'Esquive. Nouvelle règle : les stats du parent (génétique) sont
//   calculées SANS AUCUNE pièce, PV compris ; la pièce voyage à part (`piece`) et la fusion la PORTE (buildFusion, tirée à chaque
//   tour : cf. data/fusionPieces.test.ts). La pièce compte donc toujours dans la fusion, mais en entier, et hors génétique.
describe("Artisane — la pièce compte dans la FUSION (portée par la chimère, hors génétique)", () => {
    const real = (uid: string, speciesId: string): MonInstance => ({ ...mkMon(uid), speciesId })
    it("boost non-PV : stats génétiques INCHANGÉES, la pièce entière voyage à part (plus de valeur espérée)", () => {
        const inst = real("f1", "vipember")
        const plain = fusionParentFromInstance(inst)
        expect(plain.piece).toBeUndefined()
        const full = fusionParentFromInstance({ ...inst, signatureItem: { stat: "spc", pct: 30, precision: 100 } })
        expect(full.stats).toEqual(plain.stats)                                       // avant : Spécial ×1,3
        expect(full.piece).toEqual({ stat: "spc", pct: 30, precision: 100 })
        const half = fusionParentFromInstance({ ...inst, signatureItem: { stat: "spc", pct: 40, precision: 50 } })
        expect(half.stats).toEqual(plain.stats)                                       // avant : Spécial ×1,2 (40 % × 50 %)
        expect(half.piece).toEqual({ stat: "spc", pct: 40, precision: 50 })           // +40 % entier, précision rejouée à chaque tour
        // …même si le parent arrive avec le drapeau du tirage allumé (copie de combat) : la génétique ne le lit jamais.
        expect(fusionParentFromInstance({ ...inst, signatureItem: { stat: "spc", pct: 30, precision: 100 }, sigActive: true } as MonInstance).stats).toEqual(plain.stats)
    })
    it("PV : plus dans les stats du parent non plus (c'est la fusion qui porte la pièce PV, sur SES PV)", () => {
        const inst = real("f2", "vipember")
        const plain = fusionParentFromInstance(inst)
        const withHp = fusionParentFromInstance({ ...inst, signatureItem: { stat: "hp", pct: 20, precision: 100 } })
        expect(withHp.stats.hp).toBe(plain.stats.hp)                                  // avant : ⌊PV × 1,2⌋
        expect(withHp.piece).toEqual({ stat: "hp", pct: 20, precision: 100 })
    })
    it("Esquive : n'altère aucune base-stat, et passe désormais à la fusion (avant : perdue)", () => {
        const inst = real("f3", "vipember")
        const plain = fusionParentFromInstance(inst).stats
        const eva = fusionParentFromInstance({ ...inst, signatureItem: { stat: "eva", pct: 40, precision: 80 } })
        expect(eva.stats).toEqual(plain)
        expect(eva.piece).toEqual({ stat: "eva", pct: 40, precision: 80 })
    })
})
