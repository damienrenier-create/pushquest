import { NextResponse } from "next/server"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import prisma from "@/lib/prisma"
import { getTodayISO } from "@/lib/challenge"
import {
    ADVENT_CHALLENGES, ADVENT_DAY_COUNT, ADVENT_LEVEL_LABEL, ADVENT_STREAK_CAP, ADVENT_STREAK_STEP, ADVENT_XP_BY_LEVEL,
    ADVENT_XP_REASON_PREFIX, adventCanCheck, adventDate, adventDayOf, adventDayState, adventDeadline, adventStreakNow,
    adventVisible, adventXpAdjustments, adventXpPlan,
} from "@/lib/advent/calendar"

export const dynamic = "force-dynamic"

// Calendrier de l'Avent (page d'accueil, décembre 2026) — voir src/lib/advent/calendar.ts.
//   GET  : les 24 cases ; le défi et les participants des jours déjà arrivés (jamais ceux à venir).
//   POST : { day, participated } coche ou décoche, puis recalcule TOUTE l'XP de l'Avent du joueur.

const DAYS = Array.from({ length: ADVENT_DAY_COUNT }, (_, i) => i + 1)
const frDay = (iso: string) => `${Number(iso.slice(8, 10))} décembre`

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
        prisma.adventCheck.findMany({ where: { userId }, select: { date: true } }),
    ])
    const myDates = mine.map((m) => m.date)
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
            return {
                day,
                date,
                state,
                challenge: c ? { ...c, xp: ADVENT_XP_BY_LEVEL[c.level], levelLabel: ADVENT_LEVEL_LABEL[c.level] } : null,
                canCheck: adventCanCheck(day, today),
                deadline: frDay(adventDeadline(day)),
                mine: myDates.includes(date),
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
    const participated = body?.participated === true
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

    const date = adventDate(day)
    try {
        await prisma.$transaction(async (tx) => {
            // Un joueur à la fois : deux clics simultanés ne doivent pas créer l'XP en double.
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`
            if (participated) {
                await tx.adventCheck.upsert({ where: { userId_date: { userId, date } }, create: { userId, date }, update: {} })
            } else {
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
        console.error("POST /api/advent", e)
        return NextResponse.json({ message: "Erreur serveur" }, { status: 500 })
    }
}
