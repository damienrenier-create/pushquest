import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import prisma from "@/lib/prisma"
import { getAllowedEncodingDates, getTodayISO } from "@/lib/challenge"
import {
    ADVENT_CHALLENGES, ADVENT_DAY_COUNT, ADVENT_LEVEL_LABEL, ADVENT_STREAK_CAP, ADVENT_STREAK_STEP, ADVENT_XP_BY_LEVEL,
    ADVENT_XP_REASON_PREFIX, adventCanCheck, adventCanEncode, adventCanUncheck, adventDate, adventDayOf, adventDayState,
    adventDeadline, adventRepsSummary, adventStreakNow, adventVisible, adventXpAdjustments, adventXpPlan,
} from "@/lib/advent/calendar"
import { planSets } from "@/lib/mcp/player/plan"
import { afterSetsChanged, leagueXpSnapshot } from "@/lib/mcp/player/rewards"

export const dynamic = "force-dynamic"

// Calendrier de l'Avent (page d'accueil, décembre 2026) — voir src/lib/advent/calendar.ts.
//   GET  : les 24 cases ; le défi et les participants des jours déjà arrivés (jamais ceux à venir).
//   POST : { day, participated } coche ou décoche, puis recalcule TOUTE l'XP de l'Avent du joueur.
//          { day, encodeReps: true } : le joueur accepte que le Dieu Spaghetti encode les reps du défi (6 décembre).
//          Elles s'AJOUTENT aux séries du jour (comme le connecteur des joueurs), une seule fois.

const DAYS = Array.from({ length: ADVENT_DAY_COUNT }, (_, i) => i + 1)
const frDay = (iso: string) => `${Number(iso.slice(8, 10))} décembre`

/** Refus expliqué au joueur (400), levé dans une transaction pour l'annuler. */
class Refusal extends Error {}

async function snapshot(userId: string, today: string) {
    if (!adventVisible(today)) return { visible: false as const }
    const openDates = DAYS.filter((d) => adventDayState(d, today) !== "locked").map(adventDate)
    const [checks, mine] = await Promise.all([
        openDates.length
            ? prisma.adventCheck.findMany({
                where: { date: { in: openDates }, user: { isSystem: false } },
                select: { date: true, userId: true, user: { select: { nickname: true, image: true } } },
                orderBy: { createdAt: "asc" },
            })
            : Promise.resolve([]),
        prisma.adventCheck.findMany({ where: { userId }, select: { date: true, repsAt: true } }),
    ])
    const myDates = mine.map((m) => m.date)
    const myReps = new Set(mine.filter((m) => m.repsAt).map((m) => m.date))
    const plan = adventXpPlan(myDates)
    const xpByDay = new Map(plan.map((l) => [l.day, l]))
    const todayDay = adventDayOf(today)
    const { streak, todayDone } = adventStreakNow(myDates, today)
    const nextXp = todayDay && !todayDone && adventCanCheck(todayDay, today)
        ? adventXpPlan([...myDates, today]).find((l) => l.day === todayDay)?.total ?? null
        : null

    return {
        visible: true as const,
        todayISO: today,
        todayDay,
        streak,
        todayDone,
        nextXp,
        totalXp: plan.reduce((a, l) => a + l.total, 0),
        streakStep: ADVENT_STREAK_STEP,
        streakCap: ADVENT_STREAK_CAP,
        days: DAYS.map((day) => {
            const date = adventDate(day)
            const state = adventDayState(day, today)
            if (state === "locked") return { day, date, state }
            const c = ADVENT_CHALLENGES[day] ?? null
            const checked = myDates.includes(date)
            const repsEncoded = myReps.has(date)
            return {
                day,
                date,
                state,
                challenge: c
                    ? {
                        emoji: c.emoji, title: c.title, level: c.level, text: c.text, ideas: c.ideas, song: c.song,
                        xp: ADVENT_XP_BY_LEVEL[c.level], levelLabel: ADVENT_LEVEL_LABEL[c.level],
                        repsSummary: c.reps ? adventRepsSummary(c.reps) : null,
                    }
                    : null,
                canCheck: adventCanCheck(day, today),
                canUncheck: adventCanUncheck(day, today, repsEncoded),
                canEncode: adventCanEncode(day, today, checked, repsEncoded),
                repsEncoded,
                deadline: frDay(adventDeadline(day)),
                mine: checked,
                myXp: xpByDay.get(day)?.total ?? 0,
                participants: checks
                    .filter((k) => k.date === date)
                    .map((k) => ({ id: k.userId, nickname: k.user.nickname.trim(), image: k.user.image })),
            }
        }),
    }
}

export async function GET() {
    const session = await getServerSession(authOptions)
    const userId = session?.user?.id
    if (!userId) return NextResponse.json({ message: "Non autorisé" }, { status: 401 })
    try {
        return NextResponse.json(await snapshot(userId, getTodayISO()))
    } catch (e) {
        console.error("GET /api/advent", e)
        return NextResponse.json({ message: "Erreur serveur" }, { status: 500 })
    }
}

export async function POST(req: Request) {
    const session = await getServerSession(authOptions)
    const userId = session?.user?.id
    if (!userId) return NextResponse.json({ message: "Non autorisé" }, { status: 401 })

    const body = await req.json().catch(() => null)
    const day = Number(body?.day)
    const today = getTodayISO()

    if (!adventCanCheck(day, today)) {
        const known = Number.isInteger(day) && day >= 1 && day <= ADVENT_DAY_COUNT
        const state = known ? adventDayState(day, today) : null
        const message = !known ? "Ce jour n'existe pas dans le calendrier."
            : state === "locked" ? "Patience : ce défi n'est pas encore ouvert."
                : state === "closed" ? `Trop tard : ce défi se cochait jusqu'au ${frDay(adventDeadline(day))}.`
                    : "Ce défi n'est pas encore dévoilé."
        return NextResponse.json({ message }, { status: 400 })
    }

    try {
        if (body?.encodeReps === true) return await encodeReps(userId, day, today)

        const participated = body?.participated === true
        const date = adventDate(day)
        await prisma.$transaction(async (tx) => {
            // Un joueur à la fois : deux clics simultanés ne doivent pas créer l'XP en double.
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`
            if (participated) {
                await tx.adventCheck.upsert({ where: { userId_date: { userId, date } }, create: { userId, date }, update: {} })
            } else {
                const current = await tx.adventCheck.findUnique({ where: { userId_date: { userId, date } }, select: { repsAt: true } })
                if (current?.repsAt) throw new Refusal("Tes reps de ce défi sont déjà encodées : ta participation reste cochée. Corrige tes séries dans la saisie si besoin.")
                await tx.adventCheck.deleteMany({ where: { userId, date } })
            }
            // L'XP de l'Avent est recalculée en entier : une coche tardive rallonge la série des jours suivants.
            const mine = await tx.adventCheck.findMany({ where: { userId }, select: { date: true } })
            const wanted = adventXpAdjustments(mine.map((m) => m.date))
            await tx.xpAdjustment.deleteMany({ where: { userId, reason: { startsWith: ADVENT_XP_REASON_PREFIX } } })
            if (wanted.length) await tx.xpAdjustment.createMany({ data: wanted.map((w) => ({ ...w, userId })) })
        })
        return NextResponse.json(await snapshot(userId, today))
    } catch (e) {
        if (e instanceof Refusal) return NextResponse.json({ message: e.message }, { status: 400 })
        console.error("POST /api/advent", e)
        return NextResponse.json({ message: "Erreur serveur" }, { status: 500 })
    }
}

/**
 * Le joueur dit « oui » au Dieu Spaghetti : les reps du défi s'AJOUTENT à ses séries du jour du défi, sans toucher
 * à celles déjà encodées. Même suite que le connecteur des joueurs (badges, flambeau, annonces de niveau).
 */
async function encodeReps(userId: string, day: number, today: string) {
    const reps = ADVENT_CHALLENGES[day]?.reps
    if (!reps) return NextResponse.json({ message: "Ce défi ne propose pas de reps à encoder." }, { status: 400 })
    const date = adventDate(day)
    if (!getAllowedEncodingDates().includes(date)) return NextResponse.json({ message: "Trop tard pour encoder les reps de ce défi." }, { status: 400 })
    const plan = planSets(reps)
    if (!plan.ok) return NextResponse.json({ message: plan.error }, { status: 400 })
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { league: true } })
    if (!user) return NextResponse.json({ message: "Non autorisé" }, { status: 401 })

    const before = await leagueXpSnapshot(user.league)
    await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`
        const check = await tx.adventCheck.findUnique({ where: { userId_date: { userId, date } }, select: { repsAt: true } })
        if (!check) throw new Refusal("Coche d'abord ta participation au défi.")
        if (check.repsAt) throw new Refusal("Tes reps de ce défi sont déjà encodées.")
        await tx.adventCheck.update({ where: { userId_date: { userId, date } }, data: { repsAt: new Date() } })
        await tx.exerciseSet.createMany({
            data: plan.sets.map((s) => ({ userId, date, exercise: s.exercise, reps: s.reps, offeredToUserId: null })),
        })
    })
    // Les séries sont écrites : une erreur dans les récompenses ne doit pas faire croire à un échec.
    await afterSetsChanged(userId, date, user.league, before, { torch: true }).catch((e: unknown) => console.error("[advent] récompenses après les reps", e))
    console.log("[advent] reps", JSON.stringify({ userId, day, date, sets: plan.sets, at: new Date().toISOString() }))
    return NextResponse.json({ ...(await snapshot(userId, today)), encoded: { day, date, summary: adventRepsSummary(reps), sets: reps } })
}
