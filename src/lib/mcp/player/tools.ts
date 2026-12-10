// src/lib/mcp/player/tools.ts
//
// 🔌 CONNECTEUR DES JOUEURS — les outils. L'identifiant du joueur vient du JETON (jamais d'un argument) : on ne peut
// lire et encoder que pour soi. Les règles sont celles du tableau de bord : dates du jour à J-3 (heure de Paris),
// 500 reps max par série, gainage en secondes (5 s = 1 rep), mêmes badges, flambeau et niveaux après l'écriture.

import prisma from "@/lib/prisma"
import { getAllowedEncodingDates, getDailyTargetWithModifiers, getTodayISO } from "@/lib/challenge"
import { setEffort } from "@/lib/quota"
import { WHEEL_DATE, quotaTotalWithWheel, wheelNote } from "@/lib/advent/wheel"
import { loadWheelEffects } from "@/lib/advent/wheelStore"
import { captureRepsSnapshot, detectRepsDropAndPenalize } from "@/lib/gamebook/antiCheat"
import type { ToolLike } from "../server"
import { afterSetsChanged, leagueXpSnapshot } from "./rewards"
import { planSets, EXERCISES, UNDO_WINDOW_MS, type Exercise } from "./plan"

const db = prisma as any

class ToolError extends Error {}
const fail = (msg: string): never => { throw new ToolError(msg) }

export type PlayerRow = { id: string; nickname: string; league: string; onboardingStartedAt: Date | null; isGuest: boolean; isSystem: boolean; isTester: boolean }

const LABEL: Record<Exercise, string> = { PUSHUP: "pompes", PULLUP: "tractions", SQUAT: "squats", PLANK: "gainage_secondes" }

function pickDate(raw: unknown): string {
    const allowed = getAllowedEncodingDates()
    if (raw === undefined || raw === null || raw === "") return allowed[0]
    const d = String(raw).trim()
    if (!allowed.includes(d)) fail(`Date ${d} refusée : on peut encoder du ${allowed[allowed.length - 1]} au ${allowed[0]} (aujourd'hui à J-3, heure de Paris).`)
    return d
}

async function daySummary(user: PlayerRow, date: string) {
    const [own, gifts, quota, wheels] = await Promise.all([
        db.exerciseSet.findMany({ where: { userId: user.id, date }, orderBy: { createdAt: "asc" } }),
        db.exerciseSet.findMany({ where: { offeredToUserId: user.id, date } }),
        getDailyTargetWithModifiers(user, date, prisma),
        loadWheelEffects(user.id), // roue du 13/12/2026 : un exercice qui compte double aide à atteindre le quota
    ])
    const wheel = date === WHEEL_DATE ? wheels.get(user.id) : undefined
    const note = wheel ? wheelNote(wheel, own, quota.target) : null
    const mine = own.filter((s: { offeredToUserId: string | null }) => !s.offeredToUserId)
    const done = quotaTotalWithWheel(own, gifts, date, quota.target, wheel)
    const series: Record<string, number[]> = {}
    for (const ex of EXERCISES) {
        const reps = mine.filter((s: { exercise: string }) => s.exercise === ex).map((s: { reps: number }) => s.reps)
        if (reps.length) series[LABEL[ex]] = reps
    }
    return {
        date,
        quota_du_jour: quota.target,
        fait: done,
        reste: Math.max(0, quota.target - done),
        quota_atteint: done >= quota.target,
        series,
        ...(note ? { roue_de_l_avent: note } : {}),
        ...(gifts.length ? { reps_offertes_par_d_autres: gifts.reduce((a: number, s: any) => a + setEffort(s), 0) } : {}),
    }
}

export function playerTools(user: PlayerRow): ToolLike[] {
    return [
        {
            name: "get_my_days",
            title: "Mes jours",
            description:
                "Montre le quota du jour, ce qui est déjà encodé et ce qu'il reste, pour les jours qu'on peut encore modifier (aujourd'hui à J-3, heure de Paris). Le gainage est en secondes et compte 1 rep par 5 s.",
            inputSchema: { type: "object", properties: { date: { type: "string", description: "Un seul jour, AAAA-MM-JJ (par défaut : les 4 jours encodables)." } }, additionalProperties: false },
            annotations: { readOnlyHint: true, openWorldHint: false },
            run: async (a) => {
                const dates = a.date ? [pickDate(a.date)] : getAllowedEncodingDates()
                return { joueur: user.nickname.trim(), aujourd_hui: getTodayISO(), jours: await Promise.all(dates.map((d) => daySummary(user, d))) }
            },
        },
        {
            name: "log_sets",
            title: "Encoder des séries",
            description:
                "AJOUTE des séries au jour choisi (aujourd'hui par défaut), sans toucher à celles déjà encodées. Une liste par exercice, un nombre par série : « 3 séries de 20 pompes » = pushups [20, 20, 20]. Gainage en SECONDES (« 1 min 30 » = 90). Max 500 reps par série, 2 h de gainage, 30 séries par appel. Si la personne ne précise pas le jour, c'est aujourd'hui ; « hier » = la veille. Garde les set_ids de la réponse : ils servent à annuler une erreur avec undo_sets.",
            inputSchema: {
                type: "object",
                properties: {
                    date: { type: "string", description: "AAAA-MM-JJ, aujourd'hui à J-3 (par défaut : aujourd'hui, heure de Paris)." },
                    pushups: { type: "array", items: { type: "integer", minimum: 1, maximum: 500 }, description: "Pompes, une valeur par série." },
                    pullups: { type: "array", items: { type: "integer", minimum: 1, maximum: 500 }, description: "Tractions, une valeur par série." },
                    squats: { type: "array", items: { type: "integer", minimum: 1, maximum: 500 }, description: "Squats, une valeur par série." },
                    plank_seconds: { type: "array", items: { type: "integer", minimum: 1, maximum: 7200 }, description: "Gainage, en secondes, une valeur par série." },
                },
                additionalProperties: false,
            },
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
            run: async (a) => {
                const date = pickDate(a.date)
                const plan = planSets(a)
                if (!plan.ok) return fail(plan.error)
                const before = await leagueXpSnapshot(user.league)
                const created = await db.exerciseSet.createManyAndReturn({
                    data: plan.sets.map((s) => ({ userId: user.id, date, exercise: s.exercise, reps: s.reps, offeredToUserId: null })),
                    select: { id: true },
                })
                // Les séries sont écrites : une erreur dans les récompenses ne doit pas faire croire à un échec (Claude
                // réessaierait et encoderait deux fois). On la signale sans la renvoyer comme erreur.
                const lvl = await afterSetsChanged(user.id, date, user.league, before, { torch: true }).catch((e: unknown) => {
                    console.error("[mcp-joueur] récompenses après log_sets", e)
                    return { before: undefined, after: undefined, failed: true }
                })
                console.log("[mcp-joueur] log_sets", JSON.stringify({ userId: user.id, date, sets: plan.sets, at: new Date().toISOString() }))
                return {
                    enregistre: true,
                    ajoute: plan.summary,
                    set_ids: created.map((c: { id: string }) => c.id),
                    jour: await daySummary(user, date),
                    ...(lvl.before && lvl.after && lvl.after.level !== lvl.before.level ? { niveau: { avant: lvl.before.level, apres: lvl.after.level } } : {}),
                    ...("failed" in lvl ? { note: "Séries bien enregistrées ; badges et flambeau seront recalculés au prochain passage dans l'app. NE PAS réencoder." } : {}),
                }
            },
        },
        {
            name: "undo_sets",
            title: "Annuler des séries",
            description:
                `Supprime des séries que TU viens d'encoder avec log_sets (par leurs set_ids), dans les ${UNDO_WINDOW_MS / 60000} minutes. Pour corriger plus tard, il faut passer par l'app. Comme dans l'app, retirer des reps gèle le Gamebook 5 minutes.`,
            inputSchema: { type: "object", properties: { set_ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 30 } }, required: ["set_ids"], additionalProperties: false },
            annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
            run: async (a) => {
                const ids = Array.isArray(a.set_ids) ? a.set_ids.filter((x): x is string => typeof x === "string").slice(0, 30) : []
                if (!ids.length) fail("Donne les set_ids renvoyés par log_sets.")
                const rows = await db.exerciseSet.findMany({ where: { id: { in: ids }, userId: user.id, offeredToUserId: null } })
                const fresh = rows.filter((r: { createdAt: Date }) => Date.now() - new Date(r.createdAt).getTime() <= UNDO_WINDOW_MS)
                if (!fresh.length) fail(rows.length ? `Ces séries ont plus de ${UNDO_WINDOW_MS / 60000} minutes : corrige-les dans l'app.` : "Aucune de ces séries ne t'appartient (ou elles sont déjà supprimées).")
                const dates: string[] = Array.from(new Set(fresh.map((r: { date: string }) => r.date)))
                const snapshot = await captureRepsSnapshot(user.id, dates)
                const before = await leagueXpSnapshot(user.league)
                await db.exerciseSet.deleteMany({ where: { id: { in: fresh.map((r: { id: string }) => r.id) }, userId: user.id } })
                for (const d of dates) await afterSetsChanged(user.id, d, user.league, before, { torch: false }).catch((e: unknown) => console.error("[mcp-joueur] récompenses après undo_sets", e))
                await detectRepsDropAndPenalize(user.id, snapshot)
                console.log("[mcp-joueur] undo_sets", JSON.stringify({ userId: user.id, ids: fresh.map((r: { id: string }) => r.id), at: new Date().toISOString() }))
                return { supprime: fresh.length, ignore: ids.length - fresh.length, jours: await Promise.all(dates.map((d) => daySummary(user, d))) }
            },
        },
    ]
}
