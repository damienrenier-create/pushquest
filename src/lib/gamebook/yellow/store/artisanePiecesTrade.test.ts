import { describe, it, expect, afterEach, beforeEach, vi } from "vitest"
import { readFileSync } from "node:fs"
import type { NextRequest } from "next/server"
import {
    hydratePlayer, getPlayer, getCraftedItems, getCraftsUsed, executeTrade, addTradedMonToPc, removeTradedMon, listMonForTrade,
    unlistMon, releaseFromPc, releaseAnyMon, setCraftedItemEquipped, addCraftedItem, carriedPiece, tradePayloadOf,
    thiefProtectedUids,
} from "./playerStore"
import { applyServerSave, snapshot, lifetimeCraftsUsed, startReplay, exitReplay } from "./saveManager"
import { parseSave, emptySave } from "../storage/save"
import { createMonInstance } from "../battle/factory"
import { fullStats } from "../battle/stats"
import { getSpecies } from "../data/species"
import { makeCrocavernGift } from "../data/pnj6"
import {
    sanitizeTradePiece, withoutPieceFields, tradePayload, packTradedMon, unpackTradedMon, forgedPieceCount, craftsUsedFloor,
    equippedCraftedItemOf, TRADE_PIECE_KEY, type CraftedItem, type CraftStat, type TradePiece,
} from "../data/artisane"
import type { MonInstance } from "../battle/types"

// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// DÉPART DU DAEMON : LA PIÈCE PART AVEC LUI (décision D3 de Sartay, 18/11/2026)
// Échange direct au casino et Grand Marchand (étal, recherches) : le RECEVEUR reçoit une pièce neuve dans SON sac, liée au
// Daemon reçu et équipée (son objet tenu retourne au sac) ; le DONNEUR la perd au moment où le Daemon part, jamais si l'échange
// échoue ou s'annule. Relâcher ou céder à un PNJ DÉTRUIT la pièce. Le compteur à vie ne bouge jamais. Jamais de duplication.
// Les routes du Grand Marchand sont appelées pour de vrai, avec une base en mémoire (aucun réseau, aucune vraie base).
// ════════════════════════════════════════════════════════════════════════════════════════════════════════

// ── Base en mémoire pour les routes troc et wanted (Prisma simulé) ──
const h = vi.hoisted(() => {
    type Row = Record<string, unknown> & { id: string }
    const user = { id: "alice" }
    let seq = 0
    const match = (r: Row, where: Record<string, unknown> = {}) => Object.entries(where).every(([k, v]) => {
        if (v && typeof v === "object" && "not" in v) return r[k] !== (v as { not: unknown }).not
        if (v && typeof v === "object" && "in" in v) return ((v as { in: unknown[] }).in).includes(r[k])
        return r[k] === v
    })
    const table = (rows: Row[]) => ({
        count: async ({ where }: { where?: Record<string, unknown> }) => rows.filter((r) => match(r, where)).length,
        create: async ({ data }: { data: Record<string, unknown> }) => {
            const r = { id: `row${++seq}`, createdAt: new Date(seq).toISOString(), reps: 0, removeUid: "", unlockUid: "", monJson: null, ...JSON.parse(JSON.stringify(data)) } as Row
            rows.push(r); return r
        },
        findUnique: async ({ where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null,
        findMany: async ({ where }: { where?: Record<string, unknown> } = {}) => rows.filter((r) => match(r, where)),
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => Object.assign(rows.find((r) => r.id === where.id)!, data),
        delete: async ({ where }: { where: { id: string } }) => rows.splice(rows.findIndex((r) => r.id === where.id), 1)[0],
        deleteMany: async ({ where }: { where?: Record<string, unknown> }) => {
            const keep = rows.filter((r) => !match(r, where)); const count = rows.length - keep.length
            rows.length = 0; rows.push(...keep); return { count }
        },
    })
    const db = { listings: [] as Row[], offers: [] as Row[], deliveries: [] as Row[], wanted: [] as Row[], wantedOffers: [] as Row[] }
    const prisma = {
        tradeListing: table(db.listings), tradeOffer: table(db.offers), tradeDelivery: table(db.deliveries),
        tradeWanted: table(db.wanted), tradeWantedOffer: table(db.wantedOffers),
        $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
    }
    return { user, db, prisma }
})
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: h.user.id, nickname: h.user.id } }) }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/prisma", () => ({ default: h.prisma }))
vi.mock("@/lib/gamebook/yellow/featureFlag", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/gamebook/yellow/featureFlag")>()),
    isNexusYellowEnabled: async () => true,
}))
async function call(route: "troc" | "wanted", as: string, body: Record<string, unknown>) {
    h.user.id = as
    const mod = route === "troc" ? await import("@/app/api/gamebook/yellow/troc/route") : await import("@/app/api/gamebook/yellow/wanted/route")
    const res = await mod.POST({ json: async () => JSON.parse(JSON.stringify(body)) } as unknown as NextRequest)
    return (await res.json()) as Record<string, any>
}
/** Applique les livraisons du joueur, dans l'ordre de TrocPanel.applyDeliveries : AJOUT, puis RETRAIT, puis DÉVERROUILLAGE. */
async function claimAs(as: string) {
    const r = await call("troc", as, { action: "claim" })
    for (const d of r.deliveries as { monJson: unknown; removeUid: string; unlockUid: string }[]) {
        if (d.monJson) addTradedMonToPc(d.monJson)
        if (d.removeUid) removeTradedMon(d.removeUid)
        if (d.unlockUid) unlistMon(d.unlockUid)
    }
    await call("troc", as, { action: "ackClaim", ids: (r.deliveries as { id: string }[]).map((d) => d.id) })
}

// ── Joueurs ──
const mk = (uid: string, extra: Partial<MonInstance> = {}): MonInstance =>
    ({ ...createMonInstance("rochison", 40, { moveIds: ["charge"], ivs: 6 }), uid, ...extra }) // Σ IV 30 → précision vivante 40 %
const piece = (id: string, uid: string, stat: CraftStat, pct: number, precision: number, equipped = true, name = `Pièce ${id}`): CraftedItem =>
    ({ id, name, stat, pct, precision, boundUid: uid, boundName: "Rochison", boundSpeciesId: "rochison", equipped })
const load = (o: Parameters<typeof hydratePlayer>[0]) => hydratePlayer({
    team: [], pc: [], items: {}, reps: 5000, repsCap: 10000, badges: [], defeatedTrainers: [], isChampion: true, introSeen: true,
    craftedItems: undefined, craftsUsed: undefined, craftReady: undefined, fusionChampionRoster: undefined, fusionRoster: [], thief: null, ...o,
})
/** Ce qu'un joueur garde entre deux scènes (le store est un singleton : les deux joueurs jouent l'un après l'autre). */
const keep = () => { const p = getPlayer(); return { team: p.team, pc: p.pc, items: p.items, craftedItems: p.craftedItems, craftsUsed: p.craftsUsed } }
const wire = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) // passage par le réseau / la base
const all = () => [...getPlayer().team, ...getPlayer().pc]
const maxHp = (m: MonInstance) => fullStats(m, getSpecies(m.speciesId)!).hp

beforeEach(() => { vi.stubGlobal("fetch", async () => ({ ok: false, status: 503, json: async () => ({}) })) }) // aucun réseau
afterEach(() => { vi.unstubAllGlobals() })

describe("helpers purs : la pièce qui voyage (data/artisane)", () => {
    it("sanitizeTradePiece borne comme sanitizePiece, garde le nom (rogné) et ignore une stat inconnue", () => {
        expect(sanitizeTradePiece({ name: "  Corne acérée ", stat: "atk", pct: 30, precision: 60 })).toEqual({ name: "Corne acérée", stat: "atk", pct: 30, precision: 60 })
        expect(sanitizeTradePiece({ name: "x".repeat(99), stat: "eva", pct: 500, precision: 1000 })).toEqual({ name: "x".repeat(40), stat: "eva", pct: 40, precision: 100 })
        expect(sanitizeTradePiece({ stat: "hp", pct: 12.7, precision: 20 })).toEqual({ name: "Ration de fer", stat: "hp", pct: 12, precision: 100 }) // PV → 100 %, nom du catalogue
        expect(sanitizeTradePiece({ name: "?", stat: "chance", pct: 40, precision: 100 })).toBeUndefined()
        expect(sanitizeTradePiece(undefined)).toBeUndefined()
    })
    it("withoutPieceFields retire tout champ de pièce (jamais cru), et rend le même objet quand il n'y a rien", () => {
        const m = mk("a1")
        expect(withoutPieceFields(m)).toBe(m)
        const dirty = { ...m, signatureItem: { stat: "atk" as const, pct: 400, precision: 100 }, signatureItem2: { stat: "eva" as const, pct: 40, precision: 100 }, sigActive: true, sigActive2: true, [TRADE_PIECE_KEY]: { stat: "spc", pct: 40, precision: 100 } }
        const clean = withoutPieceFields(dirty) as Record<string, unknown>
        for (const k of ["signatureItem", "signatureItem2", "sigActive", "sigActive2", TRADE_PIECE_KEY]) expect(k in clean).toBe(false)
        expect(clean.uid).toBe("a1")
    })
    it("tradePayload : le Daemon sans pièce + la DERNIÈRE pièce équipée liée à son uid (valeurs forgées) ; rangée → rien", () => {
        const m = { ...mk("a1"), signatureItem: { stat: "atk" as const, pct: 30, precision: 60 } }
        const items = [piece("old", "a1", "spc", 40, 100), piece("p1", "a1", "atk", 30, 60), piece("x", "a2", "def", 20, 50)]
        const pay = tradePayload(m, items)
        expect(pay.piece).toEqual({ name: "Pièce p1", stat: "atk", pct: 30, precision: 60 })
        expect("signatureItem" in pay.mon).toBe(false)
        expect(tradePayload(m, [piece("p1", "a1", "atk", 30, 60, false)])).toEqual({ mon: withoutPieceFields(m) }) // rangée au sac : ne part pas
        expect("piece" in tradePayload(mk("zz"), items)).toBe(false)
        expect(equippedCraftedItemOf(items, "a1")?.id).toBe("p1")
    })
    it("packTradedMon / unpackTradedMon : pièce bornée rangée dans le JSON, signatureItem du JSON jamais cru", () => {
        const sent = { ...mk("a1"), signatureItem: { stat: "atk" as const, pct: 400, precision: 100 } }
        const stored = wire(packTradedMon(sent, { name: "Corne", stat: "atk", pct: 500, precision: 60 })) as Record<string, unknown>
        expect(stored.signatureItem).toBeUndefined()
        expect(stored[TRADE_PIECE_KEY]).toEqual({ name: "Corne", stat: "atk", pct: 40, precision: 60 })
        const back = unpackTradedMon(stored)
        expect(back.piece).toEqual({ name: "Corne", stat: "atk", pct: 40, precision: 60 })
        expect(TRADE_PIECE_KEY in back.mon).toBe(false)
        // Pièce invalide → aucune clé ; ancien dépôt (signatureItem seul) → aucune pièce.
        expect(TRADE_PIECE_KEY in packTradedMon(mk("a1"), { stat: "chance", pct: 40 })).toBe(false)
        expect(unpackTradedMon({ ...mk("a1"), signatureItem: { stat: "atk", pct: 40, precision: 100 } }).piece).toBeUndefined()
    })
    it("une pièce reçue (traded) ne compte pas dans le compteur à vie", () => {
        const items = [piece("p1", "a", "atk", 30, 60), { ...piece("r1", "b", "def", 20, 50), traded: true }]
        expect(forgedPieceCount(items)).toBe(1)
        expect(craftsUsedFloor(undefined, items)).toBe(1)
        expect(lifetimeCraftsUsed(undefined, [{ craftedItems: [{ ...piece("r1", "b", "def", 20, 50), traded: true }] } as never])).toBeUndefined()
    })
})

describe("échange direct au casino : les deux sens", () => {
    it("chacun perd SA pièce et reçoit celle de l'autre, équipée, liée au Daemon reçu ; compteurs inchangés ; aucune duplication", () => {
        // Alice : a1 porte « Corne acérée » (Attaque +30 %, précision forgée 60), et une ancienne pièce rangée au sac.
        load({ team: [mk("a1"), mk("a2")], craftedItems: [piece("p0", "a1", "spc", 40, 100, false), piece("p1", "a1", "atk", 30, 60, true, "Corne acérée")], craftsUsed: 2 })
        expect(carriedPiece("a1")).toEqual({ name: "Corne acérée", stat: "atk", pct: 30, precision: 60 })
        expect(carriedPiece("a2")).toBeUndefined()
        const alice = keep()
        const payA = wire(tradePayloadOf(getPlayer().team[0]))
        expect("signatureItem" in payA.mon).toBe(false) // la pièce ne voyage que sous forme explicite
        // Bob : b1 porte une pièce PV +20 %, à PV pleins (pièce comprise).
        load({ team: [mk("b1", { currentHp: 9999 })], craftedItems: [piece("q1", "b1", "hp", 20, 100, true, "Festin royal")], craftsUsed: 1 })
        const payB = wire(tradePayloadOf(getPlayer().team[0]))
        expect(payB.mon.currentHp).toBe(maxHp(getPlayer().team[0]))
        expect(payB.mon.currentHp).toBeGreaterThan(maxHp(mk("b1")))

        // — côté Bob : il donne b1, reçoit a1 + la pièce d'Alice.
        expect(executeTrade("b1", { ...payA.mon, originalTrainerName: "alice" }, sanitizeTradePiece(payA.piece))).toBe(true)
        const bobBag = getCraftedItems()
        expect(bobBag.some((c) => c.id === "q1")).toBe(false)                 // sa pièce est partie avec b1
        expect(bobBag).toHaveLength(1)
        expect(bobBag[0]).toMatchObject({ name: "Corne acérée", stat: "atk", pct: 30, precision: 60, boundUid: "a1", boundSpeciesId: "rochison", equipped: true, traded: true })
        expect(all().find((m) => m.uid === "a1")?.signatureItem).toEqual({ stat: "atk", pct: 30, precision: 60 }) // elle marche chez lui
        expect(getCraftsUsed()).toBe(1)
        expect(thiefProtectedUids().has("a1")).toBe(true) // le Voleur ne prend toujours pas un porteur

        // — côté Alice : elle donne a1, reçoit b1 + la pièce PV de Bob.
        load(alice)
        expect(executeTrade("a1", { ...payB.mon, originalTrainerName: "bob" }, sanitizeTradePiece(payB.piece))).toBe(true)
        const aliceBag = getCraftedItems()
        expect(aliceBag.some((c) => c.id === "p1")).toBe(false)                // sa pièce est partie avec a1
        expect(aliceBag.find((c) => c.id === "p0")).toMatchObject({ equipped: false }) // la pièce rangée reste au sac
        expect(aliceBag.find((c) => c.boundUid === "b1")).toMatchObject({ name: "Festin royal", stat: "hp", pct: 20, precision: 100, equipped: true, traded: true })
        const b1 = all().find((m) => m.uid === "b1")!
        expect(b1.signatureItem).toEqual({ stat: "hp", pct: 20, precision: 100 })
        expect(b1.currentHp).toBe(payB.mon.currentHp)                         // PV pleins, pièce PV comprise : rien n'est rogné
        expect(b1.currentHp).toBe(maxHp(b1))
        expect(getCraftsUsed()).toBe(2)
        // Jamais de duplication : 1 pièce équipée de chaque côté avant, 1 après (chacun celle de l'autre).
        expect(aliceBag.filter((c) => c.equipped)).toHaveLength(1)
    })

    it("uid déjà pris chez le receveur : la pièce est liée au Daemon TEL QU'IL EST RANGÉ (uid neuf) ; son objet tenu retourne au sac", () => {
        load({ team: [mk("t1"), mk("pris")], items: { restes: 1 } })
        const got = { ...mk("pris"), heldItem: "restes" } // un JSON trafiqué : porteur ET objet tenu
        expect(executeTrade("t1", got, { name: "Corne acérée", stat: "atk", pct: 30, precision: 60 })).toBe(true)
        const fresh = all().find((m) => m.uid !== "pris")!
        expect(fresh.uid).toMatch(/^trade-rochison-/)
        expect(getCraftedItems()).toEqual([expect.objectContaining({ boundUid: fresh.uid, equipped: true, traded: true })])
        expect(fresh.heldItem).toBeUndefined()                 // règle « 1 seul objet »
        expect(getPlayer().items.restes).toBe(2)               // …l'objet tenu retourne au sac du receveur
        expect(fresh.signatureItem).toEqual({ stat: "atk", pct: 30, precision: 60 })
    })

    it("un signatureItem dans le JSON reçu n'est jamais cru (ni pièce, ni PV de pièce) ; un échange qui échoue ne touche à rien", () => {
        load({ team: [mk("a1"), mk("a2")], craftedItems: [piece("p1", "a1", "atk", 30, 60)], craftsUsed: 1 })
        const before = getCraftedItems()
        expect(executeTrade("absent", mk("x1"), { name: "Corne", stat: "atk", pct: 30, precision: 60 })).toBe(false)
        expect(getCraftedItems()).toBe(before)                // échange raté : rien ne bouge
        const hacked = { ...mk("x1"), signatureItem: { stat: "hp" as const, pct: 40, precision: 100 } }
        hacked.currentHp = Math.floor(maxHp(mk("x1")) * 1.4)  // PV gonflés par la pièce PV de l'autre
        expect(executeTrade("a2", hacked)).toBe(true)
        const x1 = all().find((m) => m.uid === "x1")!
        expect(x1.signatureItem).toBeUndefined()
        expect(x1.currentHp).toBe(maxHp(x1))                  // plafonné à son vrai PV max
        expect(getCraftedItems()).toEqual(before)              // a2 ne portait rien : le sac est intact
    })
})

describe("rejeu du run 2 : un Daemon reçu dans la bulle rejoint le PC réel AVEC sa pièce (relecture R2, 18/11/2026)", () => {
    it("échange dans la bulle, puis sortie : le Daemon ET sa pièce passent au monde réel (avant : la pièce disparaissait)", async () => {
        applyServerSave({ ...emptySave(), team: [mk("vrai")], isChampion: true, introSeen: true })
        expect(await startReplay("run2", mk("starter-r2"))).toBe(true)
        expect(executeTrade("starter-r2", mk("remote-x"), { name: "Croc", stat: "atk", pct: 40, precision: 100 })).toBe(true)
        expect(getCraftedItems()).toEqual([expect.objectContaining({ boundUid: "remote-x", equipped: true, traded: true })])
        await exitReplay()
        const x = getPlayer().pc.find((m) => m.uid.endsWith("-remote-x"))!
        expect(x.uid).toBe("rpl2-0-remote-x")
        expect(x.signatureItem).toEqual({ stat: "atk", pct: 40, precision: 100 })
        expect(getCraftedItems()).toEqual([expect.objectContaining({ name: "Croc", boundUid: "rpl2-0-remote-x", equipped: true, traded: true })])
        expect(getPlayer().team.map((m) => m.uid)).toEqual(["vrai"]) // le monde réel est intact
        expect(getCraftsUsed()).toBe(0)                               // pièce reçue : pas une forge de ce joueur
    })
})

describe("Grand Marchand : l'étal et les recherches (routes réelles, base en mémoire)", () => {
    it("étal : le snapshot transporte la pièce bornée ; à l'échange conclu, le vendeur la perd et l'acheteur la reçoit équipée", async () => {
        h.db.listings.length = h.db.offers.length = h.db.deliveries.length = 0
        // Alice dépose a1 (pièce Défense +30 %, précision 60) sur l'étal.
        load({ pc: [mk("a1")], team: [mk("a2")], craftedItems: [piece("p1", "a1", "def", 30, 60, true, "Plastron gravé")], craftsUsed: 3 })
        const dep = await call("troc", "alice", { action: "deposit", ...tradePayloadOf(getPlayer().pc[0]), wantNote: "" })
        expect(dep.ok).toBe(true)
        expect(dep.listing.monJson.signatureItem).toBeUndefined()
        expect(dep.listing.monJson[TRADE_PIECE_KEY]).toEqual({ name: "Plastron gravé", stat: "def", pct: 30, precision: 60 })
        expect(listMonForTrade("a1", dep.listing.id)).toBe(true)
        // Engagé sur l'étal : sa pièce est figée avec la photo (ni retrait, ni nouvelle forge).
        setCraftedItemEquipped("p1", false)
        expect(getCraftedItems()[0].equipped).toBe(true)
        expect(addCraftedItem({ stat: "atk", pct: 20, precision: 60, boundUid: "a1", boundName: "Rochison", boundSpeciesId: "rochison", name: "Corne" })).toBeNull()
        const alice = keep()

        // Bob propose b1, qui tient un objet classique et ne porte pas de pièce.
        load({ pc: [mk("b1", { heldItem: "restes" })], team: [mk("b2")] })
        const off = await call("troc", "bob", { action: "offer", listingId: dep.listing.id, ...tradePayloadOf(getPlayer().pc[0]) })
        expect(off.ok).toBe(true)
        expect(TRADE_PIECE_KEY in off.offer.monJson).toBe(false)
        listMonForTrade("b1", off.offer.id)
        const bob = keep()

        // Alice accepte ; chacun applique ses livraisons.
        expect((await call("troc", "alice", { action: "respond", offerId: off.offer.id, accept: true })).accepted).toBe(true)
        load(alice)
        await claimAs("alice")
        expect(all().some((m) => m.uid === "a1")).toBe(false)
        expect(getCraftedItems()).toEqual([])                   // la pièce est partie avec a1 (rien de reçu : b1 n'en portait pas)
        expect(getCraftsUsed()).toBe(3)                          // compteur à vie inchangé
        expect(all().find((m) => m.speciesId === "rochison" && m.uid.startsWith("trade-"))?.heldItem).toBe("restes") // b1 garde son objet

        load(bob)
        await claimAs("bob")
        expect(all().some((m) => m.uid === "b1")).toBe(false)
        const got = getPlayer().pc.find((m) => m.uid.startsWith("trade-"))!
        expect(getCraftedItems()).toEqual([expect.objectContaining({ name: "Plastron gravé", stat: "def", pct: 30, precision: 60, boundUid: got.uid, boundSpeciesId: "rochison", equipped: true, traded: true })])
        expect(got.signatureItem).toEqual({ stat: "def", pct: 30, precision: 60 })
        expect(got.tradeState).toBeUndefined()
        expect(getCraftsUsed()).toBe(0)

        // Après sauvegarde et rechargement : la pièce reçue tient, toujours hors compteur à vie.
        applyServerSave(parseSave(wire(snapshot())))
        expect(getPlayer().pc.find((m) => m.uid === got.uid)?.signatureItem).toEqual({ stat: "def", pct: 30, precision: 60 })
        expect(getCraftedItems()[0].traded).toBe(true)
        expect(getCraftsUsed()).toBe(0)
    })

    it("étal retiré ou offre refusée : le Daemon reste, sa pièce aussi (et redevient modifiable)", async () => {
        h.db.listings.length = h.db.offers.length = h.db.deliveries.length = 0
        load({ pc: [mk("a1")], craftedItems: [piece("p1", "a1", "spe", 20, 60)], craftsUsed: 1 })
        const dep = await call("troc", "alice", { action: "deposit", ...tradePayloadOf(getPlayer().pc[0]) })
        listMonForTrade("a1", dep.listing.id)
        expect((await call("troc", "alice", { action: "withdraw", listingId: dep.listing.id })).ok).toBe(true)
        unlistMon("a1")
        expect(getCraftedItems()).toEqual([expect.objectContaining({ id: "p1", equipped: true })])
        expect(getPlayer().pc[0].signatureItem).toEqual({ stat: "spe", pct: 20, precision: 60 })
        setCraftedItemEquipped("p1", false)                     // plus engagé → de nouveau modifiable
        expect(getCraftedItems()[0].equipped).toBe(false)
    })

    it("recherches (vente) : l'acheteur reçoit le Daemon AVEC sa pièce ; le vendeur la perd à la vente conclue", async () => {
        h.db.wanted.length = h.db.wantedOffers.length = h.db.deliveries.length = 0
        h.db.wanted.push({ id: "w1", ownerId: "bob", ownerNickname: "bob", speciesId: "rochison", priceKind: "reps", price: 10, note: "" })
        load({ pc: [mk("a1")], craftedItems: [piece("p1", "a1", "eva", 40, 60, true, "Cape de fumée")], craftsUsed: 4 })
        const off = await call("wanted", "alice", { action: "offerWanted", wantedId: "w1", ...tradePayloadOf(getPlayer().pc[0]), price: 10 })
        expect(off.ok).toBe(true)
        expect(off.offer.monJson[TRADE_PIECE_KEY]).toEqual({ name: "Cape de fumée", stat: "eva", pct: 40, precision: 60 })
        listMonForTrade("a1", off.offer.id)
        const alice = keep()
        expect((await call("wanted", "bob", { action: "accept", offerId: off.offer.id })).ok).toBe(true)

        load({ team: [mk("b1")] })
        await claimAs("bob")
        const got = getPlayer().pc.find((m) => m.uid.startsWith("trade-"))!
        expect(got.signatureItem).toEqual({ stat: "eva", pct: 40, precision: 60 })
        expect(getCraftedItems()).toEqual([expect.objectContaining({ boundUid: got.uid, equipped: true, traded: true })])

        load(alice)
        await claimAs("alice")
        expect(all().some((m) => m.uid === "a1")).toBe(false)
        expect(getCraftedItems()).toEqual([])
        expect(getCraftsUsed()).toBe(4)
    })

    it("livraison d'un ancien dépôt (signatureItem dans le JSON, sans pièce explicite) : aucune pièce n'est créée", () => {
        load({ team: [mk("b2")] })
        expect(addTradedMonToPc({ ...mk("old"), signatureItem: { stat: "atk", pct: 40, precision: 100 } })).toBe(true)
        expect(getPlayer().pc[0].signatureItem).toBeUndefined()
        expect(getCraftedItems()).toEqual([])
    })

    it("livraison avec pièce ET objet tenu (JSON trafiqué) : la pièce est équipée, l'objet tenu retourne au sac", () => {
        load({ team: [mk("b2")], items: {} })
        const json = wire(packTradedMon({ ...mk("x"), heldItem: "restes" }, { name: "Orbe psychique", stat: "spc", pct: 40, precision: 60 }))
        expect(addTradedMonToPc(json)).toBe(true)
        const got = getPlayer().pc[0]
        expect(got.heldItem).toBeUndefined()
        expect(getPlayer().items.restes).toBe(1)
        expect(got.signatureItem).toEqual({ stat: "spc", pct: 40, precision: 60 })
    })
})

describe("relâcher, céder à un PNJ : la pièce est DÉTRUITE", () => {
    it("relâcher depuis le PC ou l'équipe retire la pièce équipée du sac ; les pièces rangées restent ; compteur inchangé", () => {
        load({ team: [mk("t1"), mk("t2")], pc: [mk("p1")], craftedItems: [piece("a", "p1", "atk", 30, 60), piece("b", "t1", "def", 20, 60), piece("c", "t1", "spc", 20, 60, false)], craftsUsed: 3 })
        expect(releaseFromPc("p1").ok).toBe(true)
        expect(getCraftedItems().map((c) => c.id)).toEqual(["b", "c"])
        expect(releaseAnyMon("t1")).toBe(true)
        expect(getCraftedItems().map((c) => c.id)).toEqual(["c"])   // la pièce rangée (non équipée) n'est pas touchée
        expect(getCraftsUsed()).toBe(3)
        expect(carriedPiece("t1")).toBeUndefined()
    })
    it("un Daemon engagé sur l'étal ne peut pas être relâché : sa pièce reste", () => {
        load({ pc: [mk("p1", { tradeState: "listed", tradeListingId: "l1" })], craftedItems: [piece("a", "p1", "atk", 30, 60)], craftsUsed: 1 })
        expect(releaseFromPc("p1")).toEqual({ ok: false, reason: "listed" })
        expect(getCraftedItems()).toHaveLength(1)
    })
    it("troc de PNJ (le Crocavern contre le Daemon de tête) : la pièce est perdue, aucune n'arrive ; compteur inchangé", () => {
        load({ team: [mk("lead"), mk("t2")], craftedItems: [piece("a", "lead", "atk", 30, 60)], craftsUsed: 1 })
        const lead = getPlayer().team[0]
        expect(executeTrade(lead.uid, makeCrocavernGift(lead))).toBe(true)
        expect(getCraftedItems()).toEqual([])
        expect(all().find((m) => m.speciesId === "crocavern")?.signatureItem).toBeUndefined()
        expect(getCraftsUsed()).toBe(1)
    })
})

describe("câblage (lecture du code) : chaque canal transporte la pièce", () => {
    const read = (p: string) => readFileSync(p, "utf8")
    it("casino : l'offre et la réponse envoient tradePayloadOf ; la pièce reçue va jusqu'à executeTrade", () => {
        const hook = read("src/lib/gamebook/yellow/multiplayer/useCasinoTrade.ts")
        expect(hook.match(/data: tradePayloadOf\(mon\)/g)).toHaveLength(2)
        expect(hook).toContain("onCompleteRef.current(s.myMon, received, s.theirPiece)")
        expect(hook).not.toMatch(/theirMon: d\.data\.mon/)       // jamais le JSON brut d'en face
        const client = read("src/app/gamebook/yellow/YellowDevClient.tsx")
        expect(client).toContain("executeTrade(tradeAnim.give.uid, tradeAnim.receive, tradeAnim.receivePiece)")
        expect(client).toContain("setTradeAnim({ give, receive, receivePiece })")
    })
    it("Grand Marchand : dépôt, offre et proposition passent par tradePayloadOf (client) et packTradedMon (serveur)", () => {
        expect(read("src/lib/gamebook/yellow/frontier/trocApi.ts").match(/\.\.\.tradePayloadOf\(mon\)/g)).toHaveLength(2)
        expect(read("src/lib/gamebook/yellow/frontier/wantedApi.ts")).toContain("...tradePayloadOf(mon)")
        expect(read("src/app/api/gamebook/yellow/troc/route.ts").match(/packTradedMon\(body\.mon, body\.piece\)/g)).toHaveLength(2)
        expect(read("src/app/api/gamebook/yellow/wanted/route.ts")).toContain("packTradedMon(body.mon, body.piece)")
    })
})

// Rappel de type (le transport est explicite) : une TradePiece = PieceData + nom.
const _typecheck: TradePiece = { name: "x", stat: "atk", pct: 10, precision: 20 }
void _typecheck
