// src/lib/mcp/player/rewards.ts
//
// 🔌 CONNECTEUR DES JOUEURS — ce qui suit une série encodée par Claude, exactement comme après le bouton
// « Enregistrer » du tableau de bord (src/app/api/logs/save/route.ts — keep in sync) : badges, flambeau du jour,
// annonces de montée / descente de niveau (pour tous les joueurs de la ligue : un badge volé fait baisser l'autre).

import prisma from "@/lib/prisma"
import { updateBadgesPostSave } from "@/lib/badges"
import { checkAndClaimTorch } from "@/lib/torch"
import { calculateAllUsersXP } from "@/lib/xp"

const db = prisma as any

type XpRow = { id: string; level: number; totalXP: number; animal?: string; emoji?: string; details: Record<string, number> }

/** XP de toute la ligue, AVANT l'écriture (à repasser à `afterSetsChanged`). */
export async function leagueXpSnapshot(league: string) {
    const [users, ownerships, events] = await Promise.all([
        db.user.findMany({ where: { league, isSystem: false, isGuest: false }, include: { sets: true, xpAdjustments: true } }),
        db.badgeOwnership.findMany(),
        db.badgeEvent.findMany(),
    ])
    return { xp: (await calculateAllUsersXP(users, ownerships, undefined, events)) as XpRow[], events }
}

export async function afterSetsChanged(userId: string, date: string, league: string, before: { xp: XpRow[]; events: any[] }, opts: { torch: boolean }) {
    await updateBadgesPostSave(userId)
    if (opts.torch) await checkAndClaimTorch(userId, date)

    const [users, ownerships] = await Promise.all([
        db.user.findMany({ where: { league, isSystem: false, isGuest: false }, include: { sets: true, xpAdjustments: true } }),
        db.badgeOwnership.findMany(),
    ])
    const after = (await calculateAllUsersXP(users, ownerships, undefined, before.events)) as XpRow[]
    const mine = { before: before.xp.find((x) => x.id === userId), after: after.find((x) => x.id === userId) }

    for (const n of after) {
        const o = before.xp.find((x) => x.id === n.id)
        if (!o || n.level === o.level) continue
        const up = n.level > o.level
        const reasons: string[] = []
        const part = (k: string, label: string) => {
            const d = (n.details[k] ?? 0) - (o.details[k] ?? 0)
            if (d) reasons.push(`${label} (${d > 0 ? "+" : ""}${Math.round(d)} XP)`)
        }
        part("repsXP", "un entraînement acharné")
        part("badgesXP", "un trophée")
        part("flexXP", "un bonus de régularité Flex")
        part("recordsXP", "un record majestueux")
        part("finesXP", "une pénalité financière")
        let culprit: string | null = null
        if (!up) {
            const steal = await db.badgeEvent.findFirst({
                where: { toUserId: n.id, eventType: "STEAL", createdAt: { gte: new Date(Date.now() - 60000) } },
                include: { fromUser: { select: { nickname: true } } },
            })
            culprit = steal?.fromUser?.nickname ?? null
        }
        const reason = reasons.length ? `grâce à : ${reasons.join(", ")}` : up ? "par l'opération du Saint-Esprit" : "à cause d'une perte d'XP"
        await db.badgeEvent.create({
            data: {
                eventType: up ? "LEVEL_UP" : "LEVEL_DOWN",
                badgeKey: up ? "level_up" : "level_down",
                toUserId: n.id,
                newValue: n.level,
                previousValue: o.level,
                metadata: JSON.stringify({ animal: n.animal, emoji: n.emoji, xpDiff: Math.round(n.totalXP - o.totalXP), reason, culprit }),
            },
        }).catch((e: unknown) => console.error("[mcp-joueur] annonce de niveau", e))
    }
    return mine
}
