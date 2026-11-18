import { describe, it, expect, afterEach, beforeEach, vi } from "vitest"
import { hydratePlayer, getPlayer, setActiveWorld, clearReplayContext, getFusionChampionRoster } from "./playerStore"
import { startFusionLeagueBattle, submitPlayerAction, getSnapshot, endBattle } from "./battleStore"
import { restoreFusionGauntletFromCarry } from "./gameStore"
import { getGauntletTeam, setGauntletTeam, writeGauntletCarryLs } from "./fusionGauntlet"
import { setPlatineCorridor, resetPlatineRun, isPlatineFinalStep } from "./platineRun"
import { snapshot, applyServerSave } from "./saveManager"
import { parseSave, type FusionChampionMon } from "../storage/save"
import { buildFusion, disposeFusion } from "../data/fusionMon"
import { createMonInstance } from "../battle/factory"
import { maxHpOf } from "../battle/engine"
import type { CraftedItem, CraftStat, PieceData } from "../data/artisane"
import type { MonInstance } from "../battle/types"

// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// FUSIONS PORTEUSES DE PIÈCES — STORE (Sartay, 18/11/2026). Les chimères du joueur portent les pièces de leurs parents ;
// la PHOTO du sacre (Hall of Fame de fusion → salles OR du couloir platine) et celle du trône les gardent, bornées, à côté de
// stats toujours génétiques ; le REFLET (fusionChampionRoster) les garde à travers la save ; la reprise du gauntlet après un
// rechargement repart du PV max RÉEL (pièce PV comprise), jamais plafonnée aux PV figés.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════

const P = (stat: CraftStat, pct: number, precision: number): PieceData => ({ stat, pct, precision })
// IV à 0 : la précision « qui suit le Daemon » reste celle de la forge (60 %) → on vérifie qu'elle voyage telle quelle.
const mk = (uid: string, speciesId: string): MonInstance => ({ ...createMonInstance(speciesId, 50, { ivs: 0, owned: true, moveIds: ["charge"] }), uid })
const piece = (id: string, uid: string, stat: CraftStat, pct: number, precision: number): CraftedItem =>
    ({ id, name: `Pièce ${id}`, stat, pct, precision, boundUid: uid, boundName: uid, boundSpeciesId: "x", equipped: true })
const weak = (uid: string): MonInstance => ({ ...createMonInstance("plumiot", 2, { moveIds: ["charge"] }), uid, currentHp: 1 })
/** Deux parents porteurs (Attaque sur A, Esquive sur B), leur fusion au roster ; le sac fait foi (I1). */
const load = (defeatedTrainers: string[] = []) => hydratePlayer({
    team: [mk("pa", "vipember"), mk("pb", "cailloutchi")], pc: [], items: {}, reps: 5000, repsCap: 10000, isChampion: true, introSeen: true,
    craftedItems: [piece("c1", "pa", "atk", 40, 100), piece("c2", "pb", "eva", 30, 60)], craftsUsed: 2, craftReady: false,
    fusionRoster: [{ a: "pa", b: "pb" }], fusionChampionRoster: undefined, defeatedTrainers, thief: null,
})
const playOut = () => {
    for (let i = 0; i < 40 && getSnapshot().battle?.phase !== "ended"; i++) submitPlayerAction({ kind: "move", moveIndex: 0 })
    return getSnapshot().battle!
}
/** La fusion du roster, construite comme à l'entrée de la Ligue (gauntlet). */
const gauntlet = () => {
    const [a, b] = getPlayer().team
    const f = buildFusion(a, b)
    setGauntletTeam([f])
    return f
}

let posted: Array<{ url: string; body: Record<string, unknown> }> = []
beforeEach(() => {
    posted = []
    vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
        if (init?.body) posted.push({ url: String(url), body: JSON.parse(init.body) })
        return { ok: false, status: 503, json: async () => ({}) } // aucun réseau
    })
})
afterEach(() => {
    endBattle()
    for (const f of getGauntletTeam() ?? []) disposeFusion(f.speciesId)
    setGauntletTeam(null)
    writeGauntletCarryLs(null)
    setActiveWorld("live"); clearReplayContext(); resetPlatineRun(); vi.unstubAllGlobals()
})

describe("photo du SACRE de Ligue de Fusion (Hall of Fame de fusion)", () => {
    it("garde les pièces bornées de la chimère, à côté de ses stats génétiques (sans pièce)", () => {
        load()
        const f = gauntlet()
        expect([f.instance.signatureItem, f.instance.signatureItem2]).toEqual([P("atk", 40, 100), P("eva", 30, 60)])
        expect(startFusionLeagueBattle([f.instance], [weak("boss-1")], 3, "y_fusion_miroir")).toBe(true)
        expect(playOut().outcome).toBe("win")
        const sacre = getSnapshot().fusionSacre
        expect(sacre?.tier).toBe("bronze")
        const m = sacre!.team[0] as FusionChampionMon
        expect([m.signatureItem, m.signatureItem2]).toEqual([P("atk", 40, 100), P("eva", 30, 60)])
        expect(m.stats).toEqual(f.result.stats)    // génétique : la pièce n'y est jamais fondue
        expect(m.stats).toEqual(f.instance.frozenStats)
    })

    it("le roster GELÉ du reflet garde les pièces des parents, aussi après un aller-retour par la save", () => {
        load()
        const f = gauntlet()
        startFusionLeagueBattle([f.instance], [weak("boss-2")], 3, "y_fusion_miroir")
        expect(playOut().outcome).toBe("win")
        const frozen = getFusionChampionRoster("bronze")
        expect(frozen.map((m) => m.signatureItem)).toEqual([P("atk", 40, 100), P("eva", 30, 60)])
        const saved = parseSave(JSON.parse(JSON.stringify(snapshot())))
        const reread = saved.fusionChampionRoster!.bronze
        expect(reread.map((m) => m.signatureItem)).toEqual([P("atk", 40, 100), P("eva", 30, 60)])
        applyServerSave(saved) // = un rechargement de page : c'est ce roster-là que la salle ultime relit
        expect(getFusionChampionRoster("bronze").map((m) => m.signatureItem)).toEqual([P("atk", 40, 100), P("eva", 30, 60)])
        const reflet = buildFusion(reread[0], reread[1]) // ce que fait la salle ultime (gameStore, y_fusion_reflet)
        try {
            expect([reflet.instance.signatureItem, reflet.instance.signatureItem2]).toEqual([P("atk", 40, 100), P("eva", 30, 60)])
        } finally { disposeFusion(reflet.speciesId) }
    })
})

describe("photo du TRÔNE (fin du couloir platine)", () => {
    it("l'équipe envoyée au serveur porte les pièces bornées, stats génétiques", () => {
        load(["fusleague_bronze", "fusleague_argent", "fusleague_or", "fusleague_platine_open"])
        setPlatineCorridor([], null) // couloir réduit à ACE : 1re salle = dernière
        expect(isPlatineFinalStep()).toBe(true)
        const f = gauntlet()
        expect(startFusionLeagueBattle([f.instance], [weak("ace-1")], 4, "y_fusion_platine")).toBe(true)
        expect(playOut().outcome).toBe("win")
        const claim = posted.find((p) => p.url.includes("platine-throne") && p.body.action === "claim")
        expect(claim).toBeTruthy()
        const m = (claim!.body.team as FusionChampionMon[])[0]
        expect([m.signatureItem, m.signatureItem2]).toEqual([P("atk", 40, 100), P("eva", 30, 60)])
        expect(m.stats).toEqual(f.result.stats)
    })
})

describe("gauntlet : reprise après rechargement au PV max RÉEL (pièce PV comprise)", () => {
    const setup = (hp: number) => {
        hydratePlayer({
            team: [mk("ga", "vipember"), mk("gb", "cailloutchi")], pc: [], isChampion: true, introSeen: true,
            craftedItems: [piece("h1", "ga", "hp", 40, 100)], fusionRoster: [{ a: "ga", b: "gb" }], fusionChampionRoster: undefined, thief: null,
            fusionLeagueCarry: JSON.stringify({ team: [{ a: "ga", b: "gb", hp, status: "NONE", statusCounter: 0, pp: {} }] }),
        } as never)
        setActiveWorld("live")
        expect(restoreFusionGauntletFromCarry()).toBe(true)
        return getGauntletTeam()![0].instance
    }
    it("carry à PV pleins → la fusion repart à ⌊PV figés × 1,4⌋, pas plafonnée aux PV figés", () => {
        const inst = setup(99999)
        expect(inst.signatureItem).toEqual(P("hp", 40, 100))
        expect(inst.currentHp).toBe(Math.floor(inst.frozenStats!.hp * 1.4))
        expect(inst.currentHp).toBe(maxHpOf(inst))
    })
    it("usure au-dessus des PV figés (gagnée grâce à la pièce) : reprise telle quelle", () => {
        const probe = setup(99999)
        const worn = probe.frozenStats!.hp + 5
        for (const f of getGauntletTeam() ?? []) disposeFusion(f.speciesId)
        setGauntletTeam(null)
        expect(setup(worn).currentHp).toBe(worn)
    })
})
