// src/lib/mcp/player/plan.ts — 🔌 connecteur des joueurs : contrôle des séries demandées (module PUR, testé).

export const EXERCISES = ["PUSHUP", "PULLUP", "SQUAT", "PLANK"] as const
export type Exercise = (typeof EXERCISES)[number]
export const UNDO_WINDOW_MS = 30 * 60_000
const MAX_SETS = 30

// Mêmes plafonds que le tableau de bord (api/logs/save — keep in sync) : 500 reps par série, 7200 s de gainage.
const FIELDS: { key: string; exercise: Exercise; max: number; label: string }[] = [
    { key: "pushups", exercise: "PUSHUP", max: 500, label: "pompes" },
    { key: "pullups", exercise: "PULLUP", max: 500, label: "tractions" },
    { key: "squats", exercise: "SQUAT", max: 500, label: "squats" },
    { key: "plank_seconds", exercise: "PLANK", max: 7200, label: "s de gainage" },
]

export function planSets(a: Record<string, unknown>): { ok: true; sets: { exercise: Exercise; reps: number }[]; summary: string } | { ok: false; error: string } {
    const sets: { exercise: Exercise; reps: number }[] = []
    const parts: string[] = []
    for (const f of FIELDS) {
        const v = a[f.key]
        if (v === undefined || v === null) continue
        if (!Array.isArray(v)) return { ok: false, error: `${f.key} doit être une liste de nombres (une valeur par série).` }
        for (const x of v) {
            const n = Number(x)
            if (!Number.isInteger(n) || n < 1 || n > f.max) return { ok: false, error: `Série refusée pour ${f.label} : ${JSON.stringify(x)} (un entier de 1 à ${f.max}).` }
            sets.push({ exercise: f.exercise, reps: n })
        }
        if (v.length) parts.push(`${v.length} série${v.length > 1 ? "s" : ""} (${v.join(" + ")}) = ${v.reduce((s: number, x) => s + Number(x), 0)} ${f.label}`)
    }
    if (!sets.length) return { ok: false, error: "Aucune série à encoder : donne au moins un exercice." }
    if (sets.length > MAX_SETS) return { ok: false, error: `Trop de séries d'un coup (${sets.length}, max ${MAX_SETS}).` }
    return { ok: true, sets, summary: parts.join(" ; ") }
}
