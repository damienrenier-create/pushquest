import { describe, it, expect, afterEach, beforeEach, vi } from "vitest"
import {
    hydratePlayer, getPlayer, setTeam, addCraftedItem, setCraftedItemEquipped, canCraftSignature, setChampion, getCraftsUsed,
    craftFusionBronzeBeaten, craftCapReached, setActiveWorld, startNgPlusWorld, startRun3World, resetForIntro, startReplayWorld,
    recordDomeChampionship, clearReplayContext,
} from "./playerStore"
import {
    startWildBattle, startTrainerBattle, startPvpBattle, startFusionLeagueBattle, submitPlayerAction, receivePvpAction, pvpForfeit,
    getSnapshot, endBattle,
} from "./battleStore"
import { applyServerSave, snapshot, mergeWorlds, switchWorld, lifetimeCraftsUsed } from "./saveManager"
import { setPlatineCorridor, resetPlatineRun, isPlatineFinalStep } from "./platineRun"
import { emptySave, parseSave, toMonInstance, type YellowSave } from "../storage/save"
import { createMonInstance } from "../battle/factory"
import { createBattle } from "../battle/engine"
import { fullStats } from "../battle/stats"
import { getSpecies } from "../data/species"
import { ARTISANE_REPLAY_LINE, type CraftedItem, type CraftStat } from "../data/artisane"
import type { MonInstance } from "../battle/types"

// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// LES PIÈCES DE L'ARTISANE « POUR DE VRAI » — STORE, SAVE ET PvP (Sartay, 18/11/2026)
// Le sac (craftedItems) est la SEULE source de vérité : la pièce est reposée sur son Daemon après TOUTE écriture du store. Avant,
// la fin de chaque combat la retirait (toMonInstance) et rien ne la reposait : elle ne servait qu'au 1er combat de la session.
// + forge (2e pièce, PV à la pose/au retrait, bornes), réarmement par toute Ligue, plafond, compteur à vie à travers les mondes,
// fusion des mondes, rejeu, et un PvP qui rend enfin les objets tenus.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════

const MUSCU = /pompe|squat|quota|séance|sueur|transpir|workout|vraie vie|encod|(?<!\p{L})reps?(?!\p{L})/iu
const BADGES = ["plante", "roche", "feu", "ancre", "elec", "eau"] as never
const maxHp = (m: MonInstance) => fullStats(m, getSpecies(m.speciesId)!).hp
const mk = (uid: string, ivs = 15, extra: Partial<MonInstance> = {}): MonInstance =>
    ({ ...createMonInstance("rochison", 40, { moveIds: ["charge"], ivs }), uid, ...extra })
const weak = (uid = "wild-1"): MonInstance => ({ ...createMonInstance("plumiot", 2, { moveIds: ["charge"] }), uid, currentHp: 1 })
const piece = (id: string, uid: string, stat: CraftStat, pct: number, precision: number, equipped = true): CraftedItem =>
    ({ id, name: `Pièce ${id}`, stat, pct, precision, boundUid: uid, boundName: "Rochison", boundSpeciesId: "rochison", equipped })
const load = (o: Parameters<typeof hydratePlayer>[0]) => hydratePlayer({
    team: [], pc: [], items: {}, reps: 5000, repsCap: 10000, badges: BADGES, defeatedTrainers: [], isChampion: true, introSeen: true,
    craftedItems: undefined, craftsUsed: undefined, craftReady: undefined, craftBronzeBeaten: undefined, fusionChampionRoster: undefined, fusionRoster: [], thief: null, ...o,
})
/** Joue l'attaque 0 jusqu'à la fin du combat solo (finishBattle est appelé par le store). */
const playOut = () => {
    for (let i = 0; i < 40 && getSnapshot().battle?.phase !== "ended"; i++) submitPlayerAction({ kind: "move", moveIndex: 0 })
    return getSnapshot().battle!
}

beforeEach(() => { vi.stubGlobal("fetch", async () => ({ ok: false, status: 503, json: async () => ({}) })) }) // aucun réseau
afterEach(() => { endBattle(); setActiveWorld("live"); clearReplayContext(); resetPlatineRun(); vi.unstubAllGlobals() })

describe("I1 — la pièce survit aux combats (le sac la repose sur son Daemon)", () => {
    const ATK = { stat: "atk", pct: 40, precision: 100 }

    it("combat SAUVAGE complet (finishBattle) : la pièce est toujours là, et elle est TIRÉE au combat suivant", () => {
        load({ team: [mk("a")], craftedItems: [piece("p1", "a", "atk", 40, 100)] })
        expect(getPlayer().team[0].signatureItem).toEqual(ATK)
        startWildBattle(getPlayer().team, [weak()], 7, { fleeChance: 0 })
        expect(playOut().outcome).toBe("win")
        expect(getPlayer().team[0].signatureItem).toEqual(ATK)          // avant : undefined (toMonInstance ne la recopie pas)
        expect(toMonInstance(getPlayer().team[0]).signatureItem).toBeUndefined() // …et elle reste transitoire (jamais sérialisée)
        startWildBattle(getPlayer().team, [weak("wild-2")], 8, { fleeChance: 0 })
        expect(getSnapshot().battle!.player.team[0].signatureItem).toEqual(ATK)
        playOut()
        expect(getSnapshot().battle!.player.team[0].sigActive).toBe(true)  // précision 100 % → active à chaque tour
    })

    it("combat de DRESSEUR complet : idem", () => {
        load({ team: [mk("a")], craftedItems: [piece("p1", "a", "atk", 40, 100)] })
        startTrainerBattle(getPlayer().team, [weak("foe-1")], 11, { trainerId: "y_test_artisane", reward: 0 })
        expect(playOut().outcome).toBe("win")
        expect(getPlayer().team[0].signatureItem).toEqual(ATK)
    })

    it("après n'importe quelle écriture (setTeam), la pièce est reposée ; une pièce « fantôme » sans sac est retirée", () => {
        load({ team: [mk("a"), mk("b")], craftedItems: [piece("p1", "a", "atk", 40, 100)] })
        const ghost = { stat: "spc" as const, pct: 40, precision: 100 }
        setTeam(getPlayer().team.map((m) => ({ ...toMonInstance(m), signatureItem: m.uid === "b" ? ghost : undefined, signatureItem2: m.uid === "a" ? ghost : undefined })))
        const [a, b] = getPlayer().team
        expect(a.signatureItem).toEqual(ATK)
        expect(a.signatureItem2).toBeUndefined() // jamais de 2e pièce sur l'équipe (fusions seulement)
        expect(b.signatureItem).toBeUndefined()  // aucune pièce au sac pour lui → rien
        expect("signatureItem2" in a).toBe(false)
    })

    it("STABLE : une écriture qui ne touche ni l'équipe, ni le PC, ni le sac garde les mêmes références (pas de re-rendu en boucle)", () => {
        load({ team: [mk("a")], pc: [mk("c")], craftedItems: [piece("p1", "a", "atk", 40, 100), piece("p2", "c", "def", 20, 100)] })
        const team = getPlayer().team, pc = getPlayer().pc
        recordDomeChampionship()
        expect(getPlayer().team).toBe(team)
        expect(getPlayer().pc).toBe(pc)
        expect(getPlayer().pc[0].signatureItem).toEqual({ stat: "def", pct: 20, precision: 100 }) // PC compris
        setTeam([...team]) // même Daemon → même objet
        expect(getPlayer().team[0]).toBe(team[0])
    })
})

describe("PvP — pièces bornées, actives, et objets tenus RENDUS", () => {
    const pvpCtx = { battleId: "t-pvp", role: "A" as const, myUserId: "me", oppUserId: "op", oppNickname: "Op", ephemeralTeam: false }

    it("startPvpBattle borne les pièces des DEUX équipes ; les objets tenus restent retirés du combat", () => {
        load({ team: [mk("a"), mk("b", 15, { heldItem: "restes" })], craftedItems: [piece("p1", "a", "hp", 40, 100)] })
        const opp = [
            { ...weak("op-1"), signatureItem: { stat: "eva" as const, pct: 500, precision: 1000 } },
            { ...weak("op-2"), signatureItem: { stat: "zzz" as never, pct: 10, precision: 50 }, sigActive: true } as MonInstance,
            { ...weak("op-3"), signatureItem: { stat: "atk" as const, pct: 3, precision: 5 } },
        ]
        startPvpBattle(createBattle(getPlayer().team, opp, { isWild: false, seed: 5, pvp: true }), pvpCtx)
        const b = getSnapshot().battle!
        expect(b.enemy.team[0].signatureItem).toEqual({ stat: "eva", pct: 40, precision: 100 })
        expect(b.enemy.team[1].signatureItem).toBeUndefined()
        expect(b.enemy.team[1].sigActive).toBeUndefined()
        expect(b.enemy.team[2].signatureItem).toEqual({ stat: "atk", pct: 10, precision: 20 })
        expect(b.player.team[0].signatureItem).toEqual({ stat: "hp", pct: 40, precision: 100 }) // la mienne joue
        expect(b.player.team[1].heldItem).toBeUndefined()                                     // objets tenus : toujours hors PvP
    })

    it("PvP joué jusqu'au bout : la pièce survit, l'objet tenu est RENDU (avant : effacé), le soin d'après-match compte la pièce PV", () => {
        load({ team: [mk("a"), mk("b", 15, { heldItem: "restes" })], items: { restes: 0 }, craftedItems: [piece("p1", "a", "hp", 40, 100)] })
        startPvpBattle(createBattle(getPlayer().team, [weak("op-1")], { isWild: false, seed: 5, pvp: true }), pvpCtx)
        for (let i = 0; i < 40 && getSnapshot().battle!.phase !== "ended"; i++) {
            const seq = getSnapshot().pvpCtx!.seq
            submitPlayerAction({ kind: "move", moveIndex: 0 })
            receivePvpAction(seq, { kind: "move", moveIndex: 0 })
        }
        expect(getSnapshot().battle!.phase).toBe("ended")
        const [a, b] = getPlayer().team
        expect(a.signatureItem).toEqual({ stat: "hp", pct: 40, precision: 100 })
        expect(b.heldItem).toBe("restes")
        expect(getPlayer().items.restes ?? 0).toBe(0) // rendu au DAEMON, pas dupliqué au sac
        expect(a.currentHp).toBe(maxHp(a))
        expect(a.currentHp).toBeGreaterThan(maxHp({ ...a, signatureItem: undefined })) // soigné pièce PV comprise
    })

    it("abandon délibéré de l'adversaire : l'équipe réécrite garde aussi ses objets tenus", () => {
        load({ team: [mk("a"), mk("b", 15, { heldItem: "restes" })], craftedItems: [piece("p1", "a", "atk", 40, 100)] })
        startPvpBattle(createBattle(getPlayer().team, [weak("op-1")], { isWild: false, seed: 5, pvp: true }), pvpCtx)
        pvpForfeit(false, true)
        expect(getPlayer().team[1].heldItem).toBe("restes")
        expect(getPlayer().team[0].signatureItem).toEqual({ stat: "atk", pct: 40, precision: 100 })
    })

    it("deux Daemons au MÊME uid (uids d'avant le 28/10) : l'objet tenu de l'un n'est pas dupliqué sur l'autre (relecture R2)", () => {
        load({ team: [mk("orcaline-35-3"), mk("orcaline-35-3", 15, { heldItem: "restes" })], items: { restes: 0 } })
        startPvpBattle(createBattle(getPlayer().team, [weak("op-1")], { isWild: false, seed: 5, pvp: true }), pvpCtx)
        pvpForfeit(false, true)
        expect(getPlayer().team.map((m) => m.heldItem)).toEqual([undefined, "restes"]) // avant : ["restes", "restes"]
        expect(getPlayer().items.restes ?? 0).toBe(0)
    })
})

describe("Forge — 2e pièce, PV à la pose et au retrait, bornes, précision qui suit le Daemon", () => {
    it("2e forge sur le même Daemon : l'ancienne est rangée au sac (rien de supprimé), la nouvelle agit", () => {
        load({ team: [mk("a")] })
        const first = addCraftedItem({ stat: "atk", pct: 10, precision: 40, boundUid: "a", boundName: "A", boundSpeciesId: "rochison", name: "Croc de guerre" })!
        setChampion() // déjà champion : rebattre le Maître RÉARME la forge
        expect(canCraftSignature().ok).toBe(true)
        const second = addCraftedItem({ stat: "spc", pct: 40, precision: 100, boundUid: "a", boundName: "A", boundSpeciesId: "rochison", name: "Orbe psychique" })!
        const items = getPlayer().craftedItems!
        expect(items).toHaveLength(2)
        expect(items.find((c) => c.id === first.id)!.equipped).toBe(false)
        expect(items.find((c) => c.id === second.id)!.equipped).toBe(true)
        expect(getPlayer().team[0].signatureItem).toEqual({ stat: "spc", pct: 40, precision: 100 }) // avant : l'ancienne agissait
    })

    it("hydratation : plusieurs pièces équipées sur un même uid → seule la plus récente le reste, aucune supprimée", () => {
        load({ team: [mk("a")], craftedItems: [piece("old", "a", "atk", 10, 40), piece("new", "a", "spe", 30, 100)], craftsUsed: 2 })
        const items = getPlayer().craftedItems!
        expect(items.map((c) => [c.id, c.equipped])).toEqual([["old", false], ["new", true]])
        expect(getPlayer().team[0].signatureItem).toEqual({ stat: "spe", pct: 30, precision: 100 })
    })

    it("pièce PV : PV en plus donnés à la pose, retirés proprement au retrait (jamais K.O., jamais de soin en boucle) ; un K.O. reste K.O.", () => {
        load({ team: [mk("a")] })
        const base = maxHp(getPlayer().team[0])
        expect(getPlayer().team[0].currentHp).toBe(base)
        const item = addCraftedItem({ stat: "hp", pct: 40, precision: 100, boundUid: "a", boundName: "A", boundSpeciesId: "rochison", name: "Festin royal" })!
        const withPiece = maxHp(getPlayer().team[0])
        const gain = withPiece - base
        expect(withPiece).toBe(Math.floor(base * 1.4))
        expect(getPlayer().team[0].currentHp).toBe(withPiece)       // avant : base/withPiece (« blessé » à la sortie de la forge)
        setCraftedItemEquipped(item.id, false)
        expect(getPlayer().team[0].currentHp).toBe(base)            // avant : withPiece/base (au-dessus du max)
        setTeam([{ ...getPlayer().team[0], currentHp: 10 }])
        setCraftedItemEquipped(item.id, true)
        expect(getPlayer().team[0].currentHp).toBe(10 + gain)
        setCraftedItemEquipped(item.id, false)
        expect(getPlayer().team[0].currentHp).toBe(10)              // le gain repart : poser/retirer en boucle ne soigne rien
        setCraftedItemEquipped(item.id, true)
        setTeam([{ ...getPlayer().team[0], currentHp: 3 }])
        setCraftedItemEquipped(item.id, false)
        expect(getPlayer().team[0].currentHp).toBe(1)               // retirer la pièce ne met jamais K.O.
        setTeam([{ ...getPlayer().team[0], currentHp: 0 }])
        setCraftedItemEquipped(item.id, true)
        expect(getPlayer().team[0].currentHp).toBe(0)
        expect(gain).toBeGreaterThan(0)
    })

    it("remplacer une pièce PV par une autre pièce plafonne les PV au nouveau max", () => {
        load({ team: [mk("a")] })
        addCraftedItem({ stat: "hp", pct: 40, precision: 100, boundUid: "a", boundName: "A", boundSpeciesId: "rochison", name: "Festin royal" })
        addCraftedItem({ stat: "atk", pct: 20, precision: 100, boundUid: "a", boundName: "A", boundSpeciesId: "rochison", name: "Croc de guerre" })
        const m = getPlayer().team[0]
        expect(m.currentHp).toBe(maxHp(m))
        expect(m.signatureItem?.stat).toBe("atk")
    })

    it("la forge BORNE ce qu'on lui demande (pct 10–40, précision 20–100, PV à 100 %)", () => {
        load({ team: [mk("a"), mk("b")] })
        addCraftedItem({ stat: "eva", pct: 500, precision: 1000, boundUid: "a", boundName: "A", boundSpeciesId: "rochison", name: "Brume trompeuse" })
        addCraftedItem({ stat: "hp", pct: 1, precision: 3, boundUid: "b", boundName: "B", boundSpeciesId: "rochison", name: "Nectar vital" })
        expect(getPlayer().craftedItems!.map((c) => [c.stat, c.pct, c.precision])).toEqual([["eva", 40, 100], ["hp", 10, 100]])
    })

    it("précision qui SUIT le Daemon : passage en shiny → 100 % ; jamais moins que le jour de la forge", () => {
        // Σ IV = 20 → précision 27 % à la forge.
        load({ team: [mk("a", 4), mk("b", 4)], craftedItems: [piece("p1", "a", "atk", 40, 27), piece("p2", "b", "def", 20, 80)] })
        expect(getPlayer().team[0].signatureItem).toEqual({ stat: "atk", pct: 40, precision: 27 })
        expect(getPlayer().team[1].signatureItem).toEqual({ stat: "def", pct: 20, precision: 80 }) // forgée 80 % : gardée
        setTeam(getPlayer().team.map((m) => (m.uid === "a" ? { ...m, shiny: true } : m)))
        expect(getPlayer().team[0].signatureItem).toEqual({ stat: "atk", pct: 40, precision: 100 })
        expect(getPlayer().craftedItems![0].precision).toBe(27) // le sac garde la valeur forgée : la précision effective se DÉRIVE
    })

    it("hydratation : PV courants plafonnés au PV max réel (pièce comprise) — les « 427/305 » hérités", () => {
        const a = mk("a"), b = mk("b")
        const aBase = maxHp(a), bWithPiece = Math.floor(maxHp(b) * 1.4)
        load({ team: [{ ...a, currentHp: aBase + 122 }, { ...b, currentHp: bWithPiece }], craftedItems: [piece("p1", "b", "hp", 40, 100)] })
        expect(getPlayer().team[0].currentHp).toBe(aBase)        // au-dessus du max → ramené au max
        expect(getPlayer().team[1].currentHp).toBe(bWithPiece)   // porteur d'une pièce PV : son vrai max, pas celui sans pièce
    })
})

describe("save — bornes de sanitizeCraftedItems (I4)", () => {
    it("pct ramené dans [10, 40], précision dans [20, 100], PV à 100 %, stat inconnue ignorée", () => {
        const raw = { ...emptySave(), craftedItems: [
            { id: "a", name: "A", stat: "eva", pct: 500, precision: 1000, boundUid: "u1", equipped: true },
            { id: "b", name: "B", stat: "atk", pct: 3, precision: 5, boundUid: "u2", equipped: true },
            { id: "c", name: "C", stat: "hp", pct: 25.7, precision: 30, boundUid: "u3", equipped: false },
            { id: "d", name: "D", stat: "zzz", pct: 20, precision: 50, boundUid: "u4", equipped: true },
            { id: "e", name: "E", stat: "spc", pct: "x", boundUid: "u5", equipped: true },
        ] }
        const items = parseSave(raw).craftedItems!
        expect(items.map((c) => [c.id, c.stat, c.pct, c.precision, c.equipped])).toEqual([
            ["a", "eva", 40, 100, true], ["b", "atk", 10, 20, true], ["c", "hp", 25, 100, false], ["e", "spc", 10, 100, true],
        ])
    })
})

describe("forge réarmée par TOUTE victoire de Ligue ; plafond +6 via marqueur", () => {
    it("Maître battu alors qu'on est DÉJÀ champion → forge réarmée (avant : rien)", () => {
        load({ team: [mk("a")], craftsUsed: 1, craftReady: false })
        expect(canCraftSignature().reason).toBe("needLeague")
        setChampion()
        expect(canCraftSignature()).toEqual({ ok: true, reason: "ok" })
    })

    it("sacre de Ligue de Fusion (bronze) sans roster gelable → forge réarmée quand même", () => {
        load({ team: [mk("a")], craftsUsed: 1, craftReady: false })
        expect(startFusionLeagueBattle(getPlayer().team, [weak("boss-1")], 3, "y_fusion_miroir")).toBe(true)
        expect(playOut().outcome).toBe("win")
        expect(getPlayer().defeatedTrainers).toContain("fusleague_bronze")
        expect(getPlayer().craftReady).toBe(true)
    })

    it("palier TRÔNE : prendre le trône (dernière salle du couloir platine) réarme la forge", () => {
        load({ team: [mk("a")], craftsUsed: 5, craftReady: false, defeatedTrainers: ["fusleague_bronze", "fusleague_argent", "fusleague_or", "fusleague_platine_open"] })
        setPlatineCorridor([], null) // couloir réduit à ACE : 1re salle = dernière
        expect(isPlatineFinalStep()).toBe(true)
        expect(startFusionLeagueBattle(getPlayer().team, [weak("ace-1")], 4, "y_fusion_platine")).toBe(true)
        expect(playOut().outcome).toBe("win")
        expect(getPlayer().defeatedTrainers).toContain("fusleague_platine")
        expect(getPlayer().craftReady).toBe(true) // avant : un champion OR ne rallumait plus jamais la forge
    })

    it("plafond 12 dès qu'un MARQUEUR de palier de Fusion est posé, même sans roster gelé", () => {
        load({ team: [mk("a")], craftsUsed: 6, craftReady: true })
        expect(craftFusionBronzeBeaten()).toBe(false)
        expect(craftCapReached()).toBe(true)
        load({ team: [mk("a")], craftsUsed: 6, craftReady: true, defeatedTrainers: ["fusleague_bronze"] })
        expect(craftFusionBronzeBeaten()).toBe(true)
        expect(craftCapReached()).toBe(false)
        expect(canCraftSignature().ok).toBe(true)
        load({ team: [mk("a")], craftsUsed: 6, craftReady: true, defeatedTrainers: ["fusleague_or"] })
        expect(craftFusionBronzeBeaten()).toBe(true)
    })
})

describe("compteur à vie et forge armée à travers les mondes", () => {
    const starter = () => createMonInstance("rochison", 5)

    it("run 2, run 3, rejeu et remise à zéro reportent craftsUsed et craftReady (comme customDaemons)", () => {
        for (const start of [() => startNgPlusWorld(starter()), () => startRun3World(starter()), () => resetForIntro(), () => startReplayWorld("run1", null)]) {
            load({ team: [mk("a")], craftedItems: [piece("p1", "a", "atk", 20, 100), piece("p2", "a", "def", 20, 100, false)], craftsUsed: 3, craftReady: true })
            start()
            expect(getCraftsUsed()).toBe(3)
            expect(getPlayer().craftReady).toBe(true)
            expect(getPlayer().craftedItems ?? []).toEqual([]) // les pièces restent au monde qui les a forgées
        }
    })

    it("lifetimeCraftsUsed : le plus grand compteur, jamais moins que les pièces réunies ; undefined si rien", () => {
        const w = (craftsUsed: number | undefined, n: number) => ({ ...emptySave(), craftsUsed, craftedItems: Array.from({ length: n }, (_, i) => piece(`x${i}`, `u${i}`, "atk", 10, 100)) }) as YellowSave
        expect(lifetimeCraftsUsed(undefined, [w(undefined, 0), null])).toBeUndefined()
        expect(lifetimeCraftsUsed(2, [w(4, 1), w(undefined, 0)])).toBe(4)
        expect(lifetimeCraftsUsed(1, [w(1, 2), w(1, 1)])).toBe(3) // compteurs d'avant le correctif (repartis de zéro) : 3 pièces = 3 forges
    })

    it("chargement : compteur = max de tous les mondes ; snapshot l'écrit partout ; une bascule ne ressuscite pas une forge consommée", async () => {
        const live: YellowSave = { ...emptySave(), team: [mk("l1")], isChampion: true, craftedItems: [piece("pl", "l1", "atk", 20, 100)], craftsUsed: 2, craftReady: true }
        const ngplus: YellowSave = { ...emptySave(), team: [mk("n1")], isChampion: true, introSeen: true, craftedItems: [piece("pn", "n1", "spc", 20, 100)], craftsUsed: 1, craftReady: true }
        applyServerSave({ ...live, activeWorld: "ngplus", ngplusWorld: ngplus })
        expect(getCraftsUsed()).toBe(2)
        expect(getPlayer().team[0].signatureItem?.stat).toBe("spc")
        // forge dans le run 2 : forge consommée, compteur 3
        expect(addCraftedItem({ stat: "def", pct: 10, precision: 100, boundUid: "n1", boundName: "N", boundSpeciesId: "rochison", name: "Plastron gravé" })).toBeTruthy()
        expect(getCraftsUsed()).toBe(3)
        const s = snapshot()
        expect([s.craftsUsed, s.ngplusWorld?.craftsUsed]).toEqual([3, 3])
        expect(await switchWorld("live")).toBe(true)
        expect(getCraftsUsed()).toBe(3)                     // avant : 2 (la copie stashée du run 1)
        expect(getPlayer().craftReady).toBe(false)          // avant : true (forge consommée… rallumée par la bascule)
        expect(getPlayer().team[0].signatureItem?.stat).toBe("atk")
    })
})

describe("bronze vaincu = plafond 12 GLOBAL au profil, comme le compteur (relecture R3, 18/11/2026)", () => {
    const starter = () => createMonInstance("rochison", 5)

    it("bronze vaincu au run 1 : le run 2, le run 3, le rejeu et la remise à zéro gardent le plafond 12 (avant : « 9/6 », forge refusée)", () => {
        for (const start of [() => startNgPlusWorld(starter()), () => startRun3World(starter()), () => resetForIntro(), () => startReplayWorld("run1", null)]) {
            load({ team: [mk("a")], craftsUsed: 9, craftReady: true, defeatedTrainers: ["fusleague_bronze"] })
            start()
            expect(getPlayer().defeatedTrainers).not.toContain("fusleague_bronze") // le monde neuf n'a rien vaincu…
            expect(craftFusionBronzeBeaten()).toBe(true)                           // …mais le plafond suit le joueur
            expect(craftCapReached()).toBe(false)
            expect(canCraftSignature().ok).toBe(true)
        }
    })

    it("sans bronze nulle part : rien n'est inventé (plafond 6)", () => {
        load({ team: [mk("a")], craftsUsed: 6, craftReady: true })
        startNgPlusWorld(starter())
        expect(craftFusionBronzeBeaten()).toBe(false)
        expect(getPlayer().craftBronzeBeaten).toBeUndefined()
        expect(canCraftSignature().reason).toBe("cap")
    })

    it("chargement en run 2 d'une save dont seul le run 1 a vaincu le bronze → plafond 12 ; l'aller-retour serveur le garde", () => {
        const live: YellowSave = { ...emptySave(), team: [mk("l1")], isChampion: true, defeatedTrainers: ["fusleague_bronze"], craftsUsed: 9 }
        const ngplus: YellowSave = { ...emptySave(), team: [mk("n1")], isChampion: true, introSeen: true, craftsUsed: 9, craftReady: true }
        applyServerSave({ ...live, activeWorld: "ngplus", ngplusWorld: ngplus })
        expect(getPlayer().defeatedTrainers).not.toContain("fusleague_bronze")
        expect(craftFusionBronzeBeaten()).toBe(true)
        const back = parseSave(JSON.parse(JSON.stringify(snapshot())))
        expect(back.ngplusWorld?.craftBronzeBeaten).toBe(true)
        applyServerSave(back)
        expect(craftFusionBronzeBeaten()).toBe(true)
    })

    it("bascule run 1 → run 2 : le bronze vaincu dans le monde qu'on quitte vaut dans celui qu'on rouvre", async () => {
        const live: YellowSave = { ...emptySave(), team: [mk("l1")], isChampion: true, defeatedTrainers: ["fusleague_bronze"], craftsUsed: 7, craftReady: true }
        const ngplus: YellowSave = { ...emptySave(), team: [mk("n1")], isChampion: true, introSeen: true, craftsUsed: 7 }
        applyServerSave({ ...live, activeWorld: "live", ngplusWorld: ngplus })
        expect(await switchWorld("ngplus")).toBe(true)
        expect(craftFusionBronzeBeaten()).toBe(true)
        expect(canCraftSignature().ok).toBe(true)
    })

    it("fusion des mondes : bronze vaincu = OR des deux", () => {
        const merged = mergeWorlds({ ...emptySave(), team: [mk("p1")] }, { ...emptySave(), team: [mk("s1")], craftBronzeBeaten: true })
        expect(merged.craftBronzeBeaten).toBe(true)
        expect("craftBronzeBeaten" in mergeWorlds({ ...emptySave(), team: [mk("p1")] }, { ...emptySave(), team: [mk("s1")] })).toBe(false)
    })
})

describe("fusion des mondes : les pièces du monde absorbé suivent leurs Daemons", () => {
    it("boundUid traduit comme les boîtes du PC, ids dédoublonnés, compteur = max (≥ pièces), rien de supprimé", () => {
        const primary: YellowSave = { ...emptySave(), team: [mk("p1")], craftedItems: [piece("sig_0_x", "p1", "atk", 20, 100)], craftsUsed: 1 }
        const secondary: YellowSave = { ...emptySave(), team: [mk("s1")], pc: [mk("s2")], craftedItems: [piece("sig_0_x", "s2", "hp", 30, 100), piece("orph", "gone", "def", 10, 50)], craftsUsed: 2 }
        const merged = mergeWorlds(primary, secondary)
        const items = merged.craftedItems!
        expect(items.map((c) => c.id)).toEqual(["sig_0_x", "sig_0_x_2", "orph"])
        const s2 = merged.pc.find((m) => m.uid.endsWith("-s2"))!
        expect(items[1].boundUid).toBe(s2.uid)       // le Daemon absorbé change d'uid → sa pièce le suit
        expect(items[2].boundUid).toBe("gone")       // pièce orpheline : gardée (rangée au sac, cf. test suivant)
        expect(items[2].equipped).toBe(false)
        expect(merged.craftsUsed).toBe(3)
        applyServerSave(merged)
        expect(getPlayer().pc.find((m) => m.uid === s2.uid)!.signatureItem).toEqual({ stat: "hp", pct: 30, precision: 100 })
        expect(getPlayer().team[0].signatureItem).toEqual({ stat: "atk", pct: 20, precision: 100 })
    })

    it("pièce ORPHELINE du monde absorbé : entre rangée, ne remplace jamais la pièce d'un Daemon gardé au même uid (relecture R2)", () => {
        const primary: YellowSave = { ...emptySave(), team: [mk("orcaline-35-3")], craftedItems: [piece("mine", "orcaline-35-3", "atk", 40, 100)], craftsUsed: 1 }
        const secondary: YellowSave = { ...emptySave(), team: [mk("autre")], craftedItems: [piece("orph", "orcaline-35-3", "def", 10, 20)], craftsUsed: 1 }
        const merged = mergeWorlds(primary, secondary)
        expect(merged.craftedItems!.map((c) => [c.id, c.boundUid, c.equipped])).toEqual([["mine", "orcaline-35-3", true], ["orph", "orcaline-35-3", false]])
        applyServerSave(merged)
        expect(getPlayer().team[0].signatureItem).toEqual({ stat: "atk", pct: 40, precision: 100 }) // avant : la pièce orpheline (def)
        expect(getPlayer().craftedItems!.map((c) => c.id)).toEqual(["mine", "orph"])                // rien de supprimé
    })

    it("sans aucune pièce ni compteur : la save fusionnée n'en invente pas", () => {
        const merged = mergeWorlds({ ...emptySave(), team: [mk("p1")] }, { ...emptySave(), team: [mk("s1")] })
        expect(merged.craftedItems).toBeUndefined()
        expect(merged.craftsUsed).toBeUndefined()
    })
})

describe("rejeu : forge fermée", () => {
    it("canCraftSignature → raison « replay » ; addCraftedItem refuse ; la réplique est propre (mode fun)", () => {
        load({ team: [mk("a")], craftReady: true })
        setActiveWorld("replay")
        expect(canCraftSignature()).toEqual({ ok: false, reason: "replay" })
        expect(addCraftedItem({ stat: "atk", pct: 20, precision: 100, boundUid: "a", boundName: "A", boundSpeciesId: "rochison", name: "Croc de guerre" })).toBeNull()
        expect(getPlayer().craftedItems ?? []).toEqual([])
        expect(ARTISANE_REPLAY_LINE).toContain("rejeu")
        expect(ARTISANE_REPLAY_LINE).not.toMatch(MUSCU)
        setActiveWorld("live")
        expect(canCraftSignature().ok).toBe(true)
    })
})
