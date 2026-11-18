import { describe, it, expect, vi } from "vitest"
import { emptySave, type YellowSave } from "../storage/save"
import { createMonInstance } from "../battle/factory"
import { buildHubTeam, type RegistryPlayer } from "./playerArena"
import { fullStats } from "../battle/stats"
import { getSpecies } from "./species"
import type { CraftedItem, CraftStat } from "./artisane"
import type { MonInstance } from "../battle/types"

// ════════════════════════════════════════════════════════════════════════════════════════════════════════
// REFLETS DES DUELS (Sartay, 18/11/2026) — la route registry sert, pour chaque Daemon du monde ACTIF d'un joueur, la pièce de
// l'Artisane équipée liée à son uid, lue dans le sac (craftedItems) du MÊME monde, effective et bornée. Route appelée pour de
// vrai, avec la session, la base et le drapeau du chapitre simulés (aucun réseau, aucune base).
// ════════════════════════════════════════════════════════════════════════════════════════════════════════

const rows: { userId: string; flags: unknown; user: { nickname: string; isGuest: boolean; gameMode: string } }[] = []
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: "me" } }) }))
vi.mock("@/lib/auth", () => ({ authOptions: {} }))
vi.mock("@/lib/prisma", () => ({ default: { gamebookProgress: { findMany: async () => rows } } }))
vi.mock("@/lib/gamebook/yellow/featureFlag", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/gamebook/yellow/featureFlag")>()),
    isNexusYellowEnabled: async () => true,
}))

const mk = (uid: string, extra: Partial<MonInstance> = {}): MonInstance =>
    ({ ...createMonInstance("rochison", 40, { moveIds: ["charge"], ivs: 15 }), uid, ...extra })
const piece = (id: string, uid: string, stat: CraftStat, pct: number, precision: number, equipped = true): CraftedItem =>
    ({ id, name: `Pièce ${id}`, stat, pct, precision, boundUid: uid, boundName: "Rochison", boundSpeciesId: "rochison", equipped })
const world = (team: MonInstance[], craftedItems?: CraftedItem[]): YellowSave => ({ ...emptySave(), team, craftedItems })
const row = (userId: string, flags: YellowSave) => ({ userId, flags: JSON.parse(JSON.stringify(flags)), user: { nickname: userId, isGuest: false, gameMode: "normal" } })

async function servedPlayers(): Promise<RegistryPlayer[]> {
    const { GET } = await import("@/app/api/gamebook/yellow/registry/route")
    const res = await GET()
    const j = (await res.json()) as { ok: boolean; players: RegistryPlayer[] }
    expect(j.ok).toBe(true)
    return j.players
}

describe("route registry : la pièce du joueur copié est servie avec son Daemon", () => {
    it("run 1 : pièce équipée liée à l'uid, bornée ; rangée au sac ou d'un autre uid → rien ; aucun champ du sac en plus", async () => {
        rows.length = 0
        rows.push(row("alice", world([mk("a1"), mk("a2"), mk("a3")], [
            piece("p1", "a1", "hp", 40, 100),
            piece("p2", "a2", "atk", 400, 1000),          // valeurs d'une save trafiquée → bornées à la relecture
            piece("p3", "a3", "spc", 30, 60, false),      // rangée au sac
        ])))
        const [alice] = await servedPlayers()
        expect(alice.team.map((m) => m.signatureItem)).toEqual([
            { stat: "hp", pct: 40, precision: 100 },
            { stat: "atk", pct: 40, precision: 100 },
            undefined,
        ])
        expect("signatureItem" in alice.team[2]).toBe(false)
        expect(Object.keys(alice).includes("craftedItems")).toBe(false)
        // Le spectateur reconstruit le reflet : la pièce PV compte dans ses PV.
        const [reflet] = buildHubTeam(alice)
        expect(reflet.currentHp).toBe(fullStats(reflet, getSpecies("rochison")!).hp)
        expect(reflet.currentHp).toBeGreaterThan(fullStats(mk("x"), getSpecies("rochison")!).hp)
    })

    it("run 3 / run 2 : la pièce vient du sac du MONDE ACTIF (jamais d'un autre monde)", async () => {
        rows.length = 0
        // Même uid dans les deux mondes : le run 1 lui donne une pièce PV, le run 3 une pièce Défense → seul le run 3 compte.
        rows.push(row("bob", { ...world([mk("same")], [piece("live", "same", "hp", 40, 100)]), activeWorld: "run3", run3World: world([mk("same")], [piece("r3", "same", "def", 25, 100)]) }))
        // Run 2 actif, sans pièce dans le run 2 : la pièce du run 1 ne fuit pas dans le reflet.
        rows.push(row("carl", { ...world([mk("c1")], [piece("live", "c1", "hp", 40, 100)]), activeWorld: "ngplus", ngplusWorld: world([mk("c1")]) }))
        const players = await servedPlayers()
        const bob = players.find((p) => p.userId === "bob")!, carl = players.find((p) => p.userId === "carl")!
        expect(bob.team[0].signatureItem).toEqual({ stat: "def", pct: 25, precision: 100 })
        expect("signatureItem" in carl.team[0]).toBe(false)
    })

    it("joueur sans aucune pièce : Daemons servis exactement comme avant", async () => {
        rows.length = 0
        rows.push(row("dana", world([mk("d1")])))
        const [dana] = await servedPlayers()
        // (les champs undefined — ev, allocated, shiny, objets tenus — disparaissent au JSON, comme avant)
        expect(Object.keys(dana.team[0]).sort()).toEqual(["ivs", "level", "moves", "nickname", "speciesId"])
    })
})
