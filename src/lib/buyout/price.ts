/**
 * Prix du buy-out de Pompes entre potes.
 *
 * Payer le buy-out arrête toutes les amendes à partir du jour du paiement (les amendes déjà reçues restent dues).
 * Le montant va dans la cagnotte (PotEvent BUYOUT) ; il ne donne pas d'XP.
 *
 * Green Friday — Sartay, 04/12/2026 : « Green Friday aujourd'hui ! le buy out est à 5€ au lieu de 50 !
 *   il est l'heure, pour les pleutres, de capituler ! » + « faut un message du dieu spaghetti dans ce sens ! »
 *   → 5 € le vendredi 4 décembre 2026 seulement (heure de Paris, comme getTodayISO), 50 € les autres jours.
 *
 * Module PUR (aucun accès base) : testé dans price.test.ts.
 */

export const BUYOUT_PRICE_EUR = 50
export const GREEN_FRIDAY_DATE = "2026-12-04"
export const GREEN_FRIDAY_PRICE_EUR = 5

export function isGreenFriday(todayISO: string): boolean {
    return todayISO === GREEN_FRIDAY_DATE
}

/** Le prix du buy-out ce jour-là (date YYYY-MM-DD, heure de Paris). */
export function buyoutPriceEur(todayISO: string): number {
    return isGreenFriday(todayISO) ? GREEN_FRIDAY_PRICE_EUR : BUYOUT_PRICE_EUR
}
