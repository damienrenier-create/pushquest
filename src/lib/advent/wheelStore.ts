import prisma from "@/lib/prisma"
import { getTodayISO } from "@/lib/challenge"
import { WHEEL_DATE, cleanSpins, wheelEffectOf, type WheelEffect } from "./wheel"

/**
 * Les tirages de la roue du 13 décembre (table AdventWheel) : joueur → effet qui compte (le dernier tirage).
 * `userId` : un seul joueur. Avant le 13, aucune requête.
 */
export async function loadWheelEffects(userId?: string): Promise<Map<string, WheelEffect>> {
    const effects = new Map<string, WheelEffect>()
    if (getTodayISO() < WHEEL_DATE) return effects
    const rows = await prisma.adventWheel.findMany({ where: { date: WHEEL_DATE, ...(userId ? { userId } : {}) }, select: { userId: true, spins: true } })
    for (const r of rows) {
        const effect = wheelEffectOf(cleanSpins(r.spins))
        if (effect) effects.set(r.userId, effect)
    }
    return effects
}
