// src/lib/gamebook/yellow/battle/accuracy.ts
//
// Nexus Jaune Éclair — précision / esquive (module dédié, React-free, pur).
// HitChance = MoveAccuracy × AccuracyStageMod × EvasionStageMod
// Les stages de précision/esquive utilisent une table de FRACTIONS distincte des
// autres stats (base 3/3), d'où ce module séparé.

import type { MoveData, BattleMon } from "./types"
import { accEvaMultiplier, fullStats, effectiveStat } from "./stats"
import { getSpecies } from "../data/species"
import { heldEffect } from "../data/heldItems"
import { talentEffect } from "./talentEffects"
import { targetsFoe } from "./vanish"
import type { Rng } from "./rng"

// HYPNOSE (speedScaledAcc) : bornes de la précision modulée par la vitesse.
const SPEED_ACC_MIN = 15  // plancher (même très lent, ça peut passer)
const SPEED_ACC_MAX = 80  // plafond (jamais un sommeil quasi garanti)

/** ARTISANE — facteur d'ESQUIVE des pièces du défenseur actives CE TOUR (Sartay, 18/11/2026) : produit des (1 − pct/100) de
 *  la pièce 1 (sigActive) et de la pièce 2 d'une fusion (sigActive2). 1 sans pièce Esquive active — et 1 pour une attaque que
 *  le lanceur se lance À LUI-MÊME (Cristallisation, hausse de stat sur soi… : même critère que contre une cible invisible,
 *  cf. targetsFoe) : la pièce n'esquive que ce qui la vise. Les autres sources d'esquive ne changent pas. */
function pieceEvasionMult(move: MoveData, defender: BattleMon): number {
    const p1 = defender.signatureItem?.stat === "eva" && defender.sigActive ? defender.signatureItem : undefined
    const p2 = defender.signatureItem2?.stat === "eva" && defender.sigActive2 ? defender.signatureItem2 : undefined
    if (!p1 && !p2) return 1
    // À ce stade du moteur, la phase 1 d'une attaque en deux temps est déjà jouée (elle ne passe jamais ici) → « releasing ».
    if (!targetsFoe(move, true)) return 1
    return (p1 ? 1 - p1.pct / 100 : 1) * (p2 ? 1 - p2.pct / 100 : 1)
}

/** Vitesse EFFECTIVE d'un Daemon en combat (stats pleines + palier de Vitesse + statut). */
function effectiveSpeed(mon: BattleMon): number {
    const sp = getSpecies(mon.speciesId)
    if (!sp) return 1
    return effectiveStat(fullStats(mon, sp).spe, "spe", mon.stages.spe, mon.status)
}

/**
 * Probabilité de toucher (en %, 0..100+). move.accuracy <= 0 → ne rate jamais
 * (renvoie Infinity pour signaler le coup garanti).
 */
export function hitChance(move: MoveData, attacker: BattleMon, defender: BattleMon): number {
    if (move.accuracy <= 0) return Infinity
    // HYPNOSE : précision de base FIXE, INDÉPENDANTE de l'esquive, modulée par le ratio de Vitesse
    // lanceur/cible (rapide → +précis, lent → -précis), bornée [SPEED_ACC_MIN, SPEED_ACC_MAX].
    // OBJET TENU — Poudre Claire (×0.9) / Encens Doux (×0.95) : baisse la précision des attaques visant le porteur.
    // + TALENTS : Voile/Anguille (−5 % précision entrante, défenseur) × Œil de lynx (+5 % précision, attaquant).
    // ARTISANE — objet signature « Esquive » : réduit la précision des attaques visant le porteur, si actif CE TOUR.
    //   (Sartay, 18/11/2026) Pièces 1 ET 2 (fusion) ; jamais contre une attaque sur soi. Un coup sûr (précision ≤ 0, plus haut)
    //   et la frappe de Tunnel, Vol ou Mitra-Poing (sans jet de précision) ne s'esquivent jamais (règle du moteur inchangée).
    const sigEva = pieceEvasionMult(move, defender)
    const itemMod = (heldEffect(defender)?.incomingAccMult ?? 1)
        * (talentEffect(defender)?.incomingAccMult ?? 1)
        * (talentEffect(attacker)?.accOutMult ?? 1)
        * sigEva
    if (move.effect?.speedScaledAcc) {
        const sCaster = effectiveSpeed(attacker)
        const sTarget = Math.max(1, effectiveSpeed(defender))
        const scaled = move.accuracy * (sCaster / sTarget) * itemMod // l'objet réduit aussi l'Hypnose & co.
        return Math.max(SPEED_ACC_MIN, Math.min(SPEED_ACC_MAX, scaled))
    }
    const accMod = accEvaMultiplier(attacker.stages.acc)
    const evaMod = accEvaMultiplier(-defender.stages.eva)
    return move.accuracy * accMod * evaMod * itemMod
}

/** Résout le jet de précision. */
export function accuracyCheck(move: MoveData, attacker: BattleMon, defender: BattleMon, rng: Rng): boolean {
    const chance = hitChance(move, attacker, defender)
    if (!Number.isFinite(chance)) return true
    return rng.chance(chance)
}
