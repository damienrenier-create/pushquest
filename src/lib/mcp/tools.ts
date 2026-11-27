// src/lib/mcp/tools.ts
//
// 🔌 CONNECTEUR CLAUDE — les OUTILS du créateur (Sartay, 27/11/2026). Lecture : joueurs et dernières connexions, fiche
// d'un joueur, boîte de réception (vœux du génie, questions du conseiller). Écriture : UN seul outil, give_energy, qui
// passe par le canal hors-save energyGrantPending (jamais la sauvegarde elle-même) avec une écriture conditionnelle.

import prisma from "@/lib/prisma"
import { planEnergyGift, saveFactsOf, MAX_GIFT } from "./energyGift"

export type McpTool = {
    name: string
    title: string
    description: string
    inputSchema: Record<string, unknown>
    annotations: Record<string, unknown>
    run: (args: Record<string, unknown>) => Promise<unknown>
}

/** Les questions sans réponse d'avant cette date sont déjà traitées par Sartay (archivées au 02/11/2026). */
const ADVISOR_ARCHIVED_UNTIL = new Date("2026-11-02T00:00:00Z")

const db = prisma as any

const brussels = (d: Date | null | undefined) =>
    d ? new Date(d).toLocaleString("fr-BE", { timeZone: "Europe/Brussels", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : null

class ToolError extends Error {}
const fail = (msg: string): never => { throw new ToolError(msg) }

/** Retrouve UN joueur par son pseudo (casse et espaces ignorés) ; sinon propose les pseudos proches. */
async function findPlayer(raw: unknown) {
    const q = typeof raw === "string" ? raw.trim() : ""
    if (!q) fail("Donne le pseudo du joueur.")
    const exact = await db.user.findMany({ where: { nickname: { equals: q, mode: "insensitive" } }, select: { id: true, nickname: true, isGuest: true, isSystem: true } })
    const trimmed = exact.length ? exact : (await db.user.findMany({ where: { nickname: { contains: q, mode: "insensitive" } }, select: { id: true, nickname: true, isGuest: true, isSystem: true }, take: 10 }))
        .filter((u: { nickname: string }) => u.nickname.trim().toLowerCase() === q.toLowerCase())
    if (trimmed.length === 1) return trimmed[0] as { id: string; nickname: string; isGuest: boolean; isSystem: boolean }
    if (trimmed.length > 1) fail(`Plusieurs comptes s'appellent « ${q} » : ${trimmed.map((u: { nickname: string }) => JSON.stringify(u.nickname)).join(", ")}.`)
    const near = await db.user.findMany({ where: { nickname: { contains: q.slice(0, Math.max(2, Math.min(4, q.length))), mode: "insensitive" } }, select: { nickname: true }, take: 8 })
    return fail(`Aucun joueur « ${q} ».${near.length ? ` Pseudos proches : ${near.map((u: { nickname: string }) => u.nickname.trim()).join(", ")}.` : ""}`)
}

async function lastSeries(userIds: string[]): Promise<Map<string, Date | null>> {
    if (!userIds.length) return new Map()
    const rows = await db.exerciseSet.groupBy({ by: ["userId"], where: { userId: { in: userIds } }, _max: { createdAt: true } })
    return new Map(rows.map((r: { userId: string; _max: { createdAt: Date | null } }) => [r.userId, r._max.createdAt]))
}

const noteLines = (s: string | null | undefined) => (s ?? "").split("\n").map((l) => l.trim()).filter(Boolean)

export const TOOLS: McpTool[] = [
    {
        name: "list_players",
        title: "Dernières connexions",
        description:
            "Liste les joueurs de PushQuest, du plus récemment connecté au plus ancien. Il n'existe pas de journal de connexion : « dernier_jeu » = dernière sauvegarde du Nexus Jaune, « derniere_serie » = dernière série encodée. Heures de Bruxelles. « fun » = compte du mode fun (ne jamais lui parler de muscu).",
        inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 80, description: "Nombre de joueurs (20 par défaut)." } }, additionalProperties: false },
        annotations: { readOnlyHint: true, openWorldHint: false },
        run: async (a) => {
            const limit = Math.min(80, Math.max(1, Math.floor(Number(a.limit ?? 20)) || 20))
            const rows = await db.gamebookProgress.findMany({
                where: { chapterId: "yellow" },
                select: { userId: true, updatedAt: true, user: { select: { nickname: true, isGuest: true, isSystem: true } } },
                orderBy: { updatedAt: "desc" },
                take: limit,
            })
            const ids = rows.map((r: { userId: string }) => r.userId)
            const [series, profiles] = await Promise.all([
                lastSeries(ids),
                db.frontierProfile.findMany({ where: { userId: { in: ids } }, select: { userId: true, energyGrantPending: true } }),
            ])
            const pending = new Map<string, number>(profiles.map((p: { userId: string; energyGrantPending: number }) => [p.userId, p.energyGrantPending]))
            return {
                joueurs: rows.map((r: { userId: string; updatedAt: Date; user: { nickname: string; isGuest: boolean; isSystem: boolean } }) => ({
                    pseudo: r.user.nickname.trim(),
                    fun: r.user.isGuest,
                    ...(r.user.isSystem ? { compte_systeme: true } : {}),
                    dernier_jeu: brussels(r.updatedAt),
                    derniere_serie: brussels(series.get(r.userId)),
                    ...((pending.get(r.userId) ?? 0) > 0 ? { energie_en_attente: pending.get(r.userId) } : {}),
                })),
            }
        },
    },
    {
        name: "get_player",
        title: "Fiche d'un joueur",
        description:
            "La fiche d'un joueur : énergie et plafond du monde où il joue (run 1 = live, run 2 = ngplus, run 3, rejeu), dernières connexions, cadeau d'énergie encore en attente (pas encore reçu) avec son petit mot, effets de vœu en attente, état de ses vœux du génie. À appeler avant give_energy pour vérifier le joueur.",
        inputSchema: { type: "object", properties: { player: { type: "string", description: "Pseudo du joueur (la casse ne compte pas)." } }, required: ["player"], additionalProperties: false },
        annotations: { readOnlyHint: true, openWorldHint: false },
        run: async (a) => {
            const u = await findPlayer(a.player)
            const [gp, fp, wish, series] = await Promise.all([
                db.gamebookProgress.findFirst({ where: { userId: u.id, chapterId: "yellow" }, select: { flags: true, updatedAt: true } }),
                db.frontierProfile.findUnique({ where: { userId: u.id }, select: { energyGrantPending: true, energyGrantNote: true, pendingEffects: true } }),
                db.genieWish.findUnique({ where: { userId: u.id }, select: { status: true, round: true, updatedAt: true } }),
                lastSeries([u.id]),
            ])
            const s = saveFactsOf(gp?.flags)
            let effects: string[] = []
            try { effects = fp?.pendingEffects ? (JSON.parse(fp.pendingEffects) as { kind?: string }[]).map((e) => String(e?.kind ?? "?")) : [] } catch { effects = ["(illisible)"] }
            return {
                pseudo: u.nickname.trim(),
                fun: u.isGuest,
                ...(u.isSystem ? { compte_systeme: true } : {}),
                nexus_jaune: s.hasSave
                    ? { monde: s.activeWorld, energie: s.energy, plafond: s.cap, ...(s.activeWorld === "ngplus" ? { combats_run2: s.ngplusBattles } : {}), derniere_sauvegarde: brussels(gp?.updatedAt) }
                    : "jamais ouvert",
                derniere_serie: brussels(series.get(u.id)),
                cadeau_en_attente: (fp?.energyGrantPending ?? 0) > 0 || fp?.energyGrantNote
                    ? { energie: fp?.energyGrantPending ?? 0, mot: noteLines(fp?.energyGrantNote) }
                    : null,
                effets_de_voeu_en_attente: effects,
                voeux_du_genie: wish ? { statut: wish.status, tour: wish.round, modifie: brussels(wish.updatedAt) } : null,
            }
        },
    },
    {
        name: "get_inbox",
        title: "Boîte de réception du créateur",
        description:
            "Ce qui attend Sartay : les vœux du génie soumis sans contrepartie fixée (le joueur attend le retour du génie) et les NOUVELLES questions au conseiller sans réponse (celles d'avant le 02/11/2026 sont déjà traitées, seulement comptées).",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, openWorldHint: false },
        run: async () => {
            const wishes = await db.genieWish.findMany({ orderBy: { updatedAt: "desc" } })
            const waiting = wishes.flatMap((w: Record<string, any>) => {
                const open = [1, 2, 3].filter((n) => String(w[`wish${n}`] ?? "").trim() && !w[`condition${n}`])
                return open.length ? [{ pseudo: String(w.nickname).trim(), statut: w.status, tour: w.round, modifie: brussels(w.updatedAt), voeux: open.map((n) => ({ numero: n, texte: w[`wish${n}`] })) }] : []
            })
            const [fresh, oldCount] = await Promise.all([
                db.advisorQuestion.findMany({ where: { answer: null, createdAt: { gte: ADVISOR_ARCHIVED_UNTIL } }, orderBy: { createdAt: "desc" }, include: { user: { select: { nickname: true } } } }),
                db.advisorQuestion.count({ where: { answer: null, createdAt: { lt: ADVISOR_ARCHIVED_UNTIL } } }),
            ])
            return {
                voeux_en_attente_du_createur: waiting,
                voeux_proposes_en_attente_du_joueur: wishes.filter((w: { status: string }) => w.status === "PROPOSED").map((w: { nickname: string; updatedAt: Date }) => ({ pseudo: w.nickname.trim(), modifie: brussels(w.updatedAt) })),
                nouvelles_questions_conseiller: fresh.map((q: { user: { nickname: string }; createdAt: Date; question: string }) => ({ pseudo: q.user.nickname.trim(), le: brussels(q.createdAt), question: q.question })),
                anciennes_questions_deja_traitees: oldCount,
            }
        },
    },
    {
        name: "give_energy",
        title: "Offrir de l'énergie",
        description:
            `Offre de l'énergie (⚡) à un joueur, avec un petit mot du Dieu Spaghetti. Le don est mis EN ATTENTE et crédité en entier au prochain chargement du jeu (jamais pendant un run 3 ou un rejeu : il attend alors son retour). Au plus ${MAX_GIFT.toLocaleString("fr-BE")} ⚡ par appel. « note » : une réplique par ligne (8 au plus avec un mot déjà en attente) ; sans note, un mot par défaut. Compte fun : aucun mot de muscu dans la note. « dry_run: true » vérifie tout sans rien écrire.`,
        inputSchema: {
            type: "object",
            properties: {
                player: { type: "string", description: "Pseudo du joueur." },
                amount: { type: "integer", minimum: 1, maximum: MAX_GIFT, description: "Énergie à offrir." },
                note: { type: "string", description: "Facultatif. Le petit mot, une réplique par ligne (le Dieu Spaghetti parle ; commence chaque ligne par 🍝 « … »)." },
                dry_run: { type: "boolean", description: "true = simulation, rien n'est écrit." },
            },
            required: ["player", "amount"],
            additionalProperties: false,
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        run: async (a) => {
            const u = await findPlayer(a.player)
            const [gp, fp] = await Promise.all([
                db.gamebookProgress.findFirst({ where: { userId: u.id, chapterId: "yellow" }, select: { flags: true } }),
                db.frontierProfile.findUnique({ where: { userId: u.id }, select: { energyGrantPending: true, energyGrantNote: true } }),
            ])
            const before = { energyGrantPending: fp?.energyGrantPending ?? 0, energyGrantNote: fp?.energyGrantNote ?? null }
            const save = saveFactsOf(gp?.flags)
            const plan = planEnergyGift({ nickname: u.nickname.trim(), isGuest: u.isGuest, amount: a.amount, note: a.note, pending: before.energyGrantPending, pendingNote: before.energyGrantNote, save })
            if (!plan.ok) return fail(plan.error)
            const summary = { joueur: u.nickname.trim(), fun: u.isGuest, monde: save.hasSave ? save.activeWorld : "jamais ouvert", energie_actuelle: save.energy, plafond: save.cap, don: plan.amount, total_en_attente: plan.newPending, mot: noteLines(plan.newNote), avertissements: plan.warnings }
            if (a.dry_run === true) return { simulation: true, rien_ecrit: true, ...summary }

            // Écriture CONDITIONNELLE : seulement si le profil n'a pas bougé depuis la lecture (le joueur peut réclamer un
            //   don au même instant). Jamais la sauvegarde : le jeu crédite lui-même, au chargement.
            let written = 0
            if (!fp) {
                try { await db.frontierProfile.create({ data: { userId: u.id, energyGrantPending: plan.newPending, energyGrantNote: plan.newNote } }); written = 1 } catch { written = 0 }
            } else {
                const r = await db.frontierProfile.updateMany({
                    where: { userId: u.id, energyGrantPending: before.energyGrantPending, energyGrantNote: before.energyGrantNote },
                    data: { energyGrantPending: plan.newPending, energyGrantNote: plan.newNote },
                })
                written = r.count
            }
            if (written !== 1) return fail("Le profil du joueur a changé pendant l'envoi (il vient peut-être de recevoir un cadeau) : rien n'a été écrit, réessaie.")
            // Trace (journaux Vercel) : de quoi remettre l'état d'avant à la main.
            console.log("[mcp] give_energy", JSON.stringify({ userId: u.id, nickname: u.nickname, before, after: { energyGrantPending: plan.newPending, energyGrantNote: plan.newNote }, at: new Date().toISOString() }))
            return { envoye: true, ...summary, avant: before, arrivee: "au prochain chargement du jeu par le joueur" }
        },
    },
]

export { ToolError }
