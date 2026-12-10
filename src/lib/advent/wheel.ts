/**
 * La roue des possibles — défi du 13 décembre 2026 du calendrier de l'Avent.
 *
 * Sartay, 09/12/2026 : « roue à faire tourner : a. les squats comptent double, b. les tractions comptent double,
 *   c. le gainage compte double, d. les pompes comptent double, e. les pompes comptent pour la moitié,
 *   f. l'objectif du jour passe à 1000, g. rien ne se passe. 3 chances max ».
 * Ses deux choix :
 *   - « Le dernier tirage » compte : relancer efface le tirage d'avant.
 *   - « Sans amende » : e et f ne peuvent JAMAIS faire rater la journée. Qui a fait ses reps normales n'a ni amende ni
 *     série perdue ; il rate seulement le défi de l'Avent.
 *
 * Donc deux calculs distincts :
 *   - wheelBonusReps : ce que la roue AJOUTE pour l'objectif du jour (amendes, série de jours, affichage). Jamais négatif.
 *   - wheelProgress  : l'objectif du défi de l'Avent lui-même, malus compris (sert à cocher « j'ai participé »).
 * Les vraies reps ne changent pas : XP, badges, records, classements, flambeau et énergie les comptent telles quelles.
 *
 * Module PUR (aucun accès base) : testé dans wheel.test.ts. Les tirages sont lus par wheelStore.ts.
 */

import { quotaTotalWithGifts, setEffort } from "../quota"
import { adventDate } from "./calendar"

export const WHEEL_DAY = 13
export const WHEEL_DATE = adventDate(WHEEL_DAY)
export const WHEEL_MAX_SPINS = 3
export const WHEEL_BIG_GOAL = 1000

export type WheelEffect = "SQUATS_X2" | "PULLUPS_X2" | "PLANK_X2" | "PUSHUPS_X2" | "PUSHUPS_HALF" | "GOAL_1000" | "NOTHING"
export type WheelSlice = { effect: WheelEffect; emoji: string; label: string; text: string; color: string }

/** Les 7 parts, de même taille (une chance sur 7 chacune), dans l'ordre affiché : bonus et malus alternés. */
export const WHEEL_SLICES: WheelSlice[] = [
    { effect: "SQUATS_X2", emoji: "🦵", label: "Squats ×2", text: "Ce 13 décembre, tes squats comptent double pour ton objectif.", color: "#059669" },
    { effect: "PUSHUPS_HALF", emoji: "🥀", label: "Pompes ÷2", text: "Ce 13 décembre, tes pompes comptent pour la moitié dans ce défi.", color: "#b91c1c" },
    { effect: "PULLUPS_X2", emoji: "🧗", label: "Tractions ×2", text: "Ce 13 décembre, tes tractions comptent double pour ton objectif.", color: "#2563eb" },
    { effect: "NOTHING", emoji: "😶", label: "Rien", text: "Rien ne se passe : ton objectif du jour ne change pas.", color: "#6b7280" },
    { effect: "PLANK_X2", emoji: "🧱", label: "Gainage ×2", text: "Ce 13 décembre, ton gainage compte double pour ton objectif.", color: "#7c3aed" },
    { effect: "GOAL_1000", emoji: "💀", label: "Objectif 1000", text: "L'objectif de ce défi passe à 1000 reps.", color: "#111827" },
    { effect: "PUSHUPS_X2", emoji: "💪", label: "Pompes ×2", text: "Ce 13 décembre, tes pompes comptent double pour ton objectif.", color: "#d97706" },
]

const DOUBLED: Partial<Record<WheelEffect, string>> = { SQUATS_X2: "SQUAT", PULLUPS_X2: "PULLUP", PLANK_X2: "PLANK", PUSHUPS_X2: "PUSHUP" }

export type WheelSet = { date: string; exercise: string; reps: number; offeredToUserId?: string | null }

export const wheelSlice = (effect: WheelEffect): WheelSlice => WHEEL_SLICES.find((s) => s.effect === effect)!

/** Les tirages lus en base, sans rien d'inconnu, 3 au plus. */
export function cleanSpins(raw: readonly string[] | null | undefined): WheelEffect[] {
    return (raw ?? []).filter((e): e is WheelEffect => WHEEL_SLICES.some((s) => s.effect === e)).slice(0, WHEEL_MAX_SPINS)
}

/** Le tirage qui compte : le dernier. */
export function wheelEffectOf(spins: readonly WheelEffect[]): WheelEffect | null {
    return spins.length ? spins[spins.length - 1] : null
}

/** Ce que l'effet change au total du jour, en plus ou en moins. Les reps offertes à un autre joueur ne comptent pas. */
function wheelDelta(effect: WheelEffect, sets: readonly WheelSet[]): number {
    const effort = (exercise: string) => sets
        .filter((s) => s.date === WHEEL_DATE && s.exercise === exercise && !s.offeredToUserId)
        .reduce((sum, s) => sum + setEffort(s), 0)
    const doubled = DOUBLED[effect]
    if (doubled) return effort(doubled)
    if (effect === "PUSHUPS_HALF") return -Math.ceil(effort("PUSHUP") / 2)
    return 0
}

/** Reps que la roue AJOUTE pour l'objectif du jour. 0 pour un malus : la roue ne fait jamais rater une journée. */
export function wheelBonusReps(effect: WheelEffect | null | undefined, dateISO: string, sets: readonly WheelSet[]): number {
    if (dateISO !== WHEEL_DATE || !effect) return 0
    return Math.max(0, wheelDelta(effect, sets))
}

/** quotaTotalWithGifts + le bonus de la roue : le total qui décide des amendes et de la série de jours. */
export function quotaTotalWithWheel(
    ownSets: WheelSet[], giftSets: WheelSet[], dateISO: string, quota: number, effect: WheelEffect | null | undefined,
): number {
    return quotaTotalWithGifts(ownSets, giftSets, dateISO, quota) + wheelBonusReps(effect, dateISO, ownSets)
}

/** Où en est le défi de l'Avent avec ce tirage, malus compris. `quota` = objectif normal du joueur ce jour-là. */
export function wheelProgress(effect: WheelEffect, ownSets: WheelSet[], giftSets: WheelSet[], quota: number): { total: number; goal: number; missing: number } {
    const goal = effect === "GOAL_1000" ? WHEEL_BIG_GOAL : quota
    const total = quotaTotalWithGifts(ownSets, giftSets, WHEEL_DATE, goal) + wheelDelta(effect, ownSets)
    return { total, goal, missing: Math.max(0, goal - total) }
}

/** La ligne affichée sous l'objectif du jour, ou null si la roue ne change rien. */
export function wheelNote(effect: WheelEffect, ownSets: WheelSet[], quota: number): string | null {
    if (effect === "NOTHING") return null
    const { label } = wheelSlice(effect)
    if (DOUBLED[effect]) return `🎡 ${label} : +${wheelBonusReps(effect, WHEEL_DATE, ownSets)} grâce à la roue`
    const p = wheelProgress(effect, ownSets, [], quota)
    return `🎡 ${label} : ${p.total} / ${p.goal} pour le défi de l'Avent`
}

/** Angle final de la roue (degrés, sens horaire) pour amener la part `index` sous la flèche du haut, après 5 tours. */
export function wheelRotation(current: number, index: number): number {
    const slice = 360 / WHEEL_SLICES.length
    const target = (360 - (index + 0.5) * slice) % 360
    const ahead = (((target - current) % 360) + 360) % 360
    return current + 5 * 360 + ahead
}
