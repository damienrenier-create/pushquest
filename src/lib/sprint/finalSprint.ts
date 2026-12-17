/**
 * SPRINT FINAL (Pompes entre potes, 17 → 31 décembre 2026).
 *
 * Sartay, 17/12/2026 : « Du 17 au 31 décembre, vos pompes valent de l'or 💰 Quota du jour rempli = 10 € de moins sur
 *   ta cagnotte. 15 jours réussis = jusqu'à 150 € effacés ! »
 * Ses choix (17/12) : les euros gagnés en trop sont PERDUS (jamais sous 0 €, rien n'est gardé pour 2027) ; les euros
 *   effacés sortent aussi du TOTAL de la cagnotte que tout le monde voit.
 *
 * Règles :
 *   - un jour du sprint est RÉUSSI quand le quota du jour est rempli, avec le même calcul que les amendes
 *     (getDailyTargetForUserOnDate + quotaTotalWithGifts ; la roue du 13/12 ne joue pas ici) ; encoder en retard
 *     (jusqu'à J-3) compte aussi ; aujourd'hui compte dès que le quota est rempli ;
 *   - chaque jour réussi efface 10 € des amendes NON PAYÉES datées au plus tard du 31/12/2026, jamais plus que ce que
 *     le joueur doit ; 15 jours = 150 € au plus ;
 *   - joueurs concernés : ceux qui encodent (ni invités, ni fun, ni comptes système) ;
 *   - rien n'est écrit en base : tout se recalcule à partir des séries, comme les amendes.
 *
 * Module PUR (aucun accès base) : testé dans finalSprint.test.ts.
 */

import { getDailyTargetForUserOnDate } from "../challenge"
import { quotaTotalWithGifts } from "../quota"

export const SPRINT_START = "2026-12-17"
export const SPRINT_END = "2026-12-31"
export const SPRINT_EUR_PER_DAY = 10
export const SPRINT_DAY_COUNT = 15
export const SPRINT_MAX_EUR = SPRINT_EUR_PER_DAY * SPRINT_DAY_COUNT

type SetLike = { date: string; exercise: string; reps: number; offeredToUserId?: string | null }
type FineLike = { date: string; amountEur: number; status: string }
type PlayerLike = { onboardingStartedAt?: Date | string | null; isGuest?: boolean | null; isSystem?: boolean | null; gameMode?: string | null }

const DAY_MS = 86_400_000
const toDay = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
const fromDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Les 15 jours du sprint, du 17 au 31 décembre. */
export const SPRINT_DATES: string[] = Array.from({ length: SPRINT_DAY_COUNT }, (_, i) => fromDay(toDay(SPRINT_START) + i * DAY_MS))

/** Le message et la barre de progression s'affichent du 17 au 31 décembre. */
export function sprintBannerVisible(todayISO: string): boolean {
    return todayISO >= SPRINT_START && todayISO <= SPRINT_END
}

/** Joueur qui encode ses reps (le sprint ne concerne ni les invités, ni les comptes fun, ni les comptes système). */
export function sprintEligible(u: PlayerLike): boolean {
    return !u.isGuest && !u.isSystem && u.gameMode !== "fun"
}

/** Les jours du sprint déjà réussis à la date `todayISO` (aujourd'hui compte dès que le quota est rempli). */
export function sprintWonDates(u: PlayerLike, ownSets: SetLike[], giftSets: SetLike[], todayISO: string): string[] {
    return SPRINT_DATES.filter((d) => {
        if (d > todayISO) return false
        const req = getDailyTargetForUserOnDate(u, d)
        return req > 0 && quotaTotalWithGifts(ownSets, giftSets, d, req) >= req
    })
}

export type SprintMoney = {
    /** Jours réussis (0 à 15). */
    daysWon: number
    /** Euros gagnés : 10 € par jour réussi. */
    creditEur: number
    /** Euros réellement effacés : jamais plus que les amendes non payées jusqu'au 31/12. */
    erasedEur: number
    /** Ce que le joueur devait sans le sprint (toutes ses amendes non payées). */
    dueBeforeEur: number
    /** Ce qu'il doit encore. */
    dueEur: number
}

/** Ce que le sprint efface des amendes non payées du joueur. */
export function applySprint(fines: FineLike[], daysWon: number): SprintMoney {
    const unpaid = (fines || []).filter((f) => f.status === "unpaid")
    const dueBeforeEur = unpaid.reduce((sum, f) => sum + f.amountEur, 0)
    const erasable = unpaid.filter((f) => f.date <= SPRINT_END).reduce((sum, f) => sum + f.amountEur, 0)
    const won = Math.max(0, Math.min(SPRINT_DAY_COUNT, Math.floor(daysWon)))
    const creditEur = won * SPRINT_EUR_PER_DAY
    const erasedEur = Math.min(creditEur, erasable)
    return { daysWon: won, creditEur, erasedEur, dueBeforeEur, dueEur: dueBeforeEur - erasedEur }
}

/** Tout le sprint d'un joueur : jours réussis + argent effacé. Joueur non concerné → rien d'effacé. */
export function sprintFor(u: PlayerLike, ownSets: SetLike[], giftSets: SetLike[], fines: FineLike[], todayISO: string): SprintMoney & { wonDates: string[] } {
    const wonDates = sprintEligible(u) ? sprintWonDates(u, ownSets, giftSets, todayISO) : []
    return { ...applySprint(fines, wonDates.length), wonDates }
}
