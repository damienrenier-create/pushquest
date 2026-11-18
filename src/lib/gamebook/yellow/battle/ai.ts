// src/lib/gamebook/yellow/battle/ai.ts
//
// Nexus Jaune Éclair — IA de combat (React-free, pure, sans dépendre du moteur).
// 3 niveaux : "wild" (erratique), "trainer" (cherche le meilleur coup),
// "ace" (anticipe : KO probable, efficacité de type, change si mauvais matchup).

import type { BattleMon, PokeType } from "./types"
import { getMove } from "../data/moves"
import { getSpecies } from "../data/species"
import { typeEffectiveness, moveCategoryOf, resolveAdaptiveStab } from "./typeChart"
import { computeDamage } from "./damage"
import { fullStats, effectiveStat } from "./stats"
import type { Rng } from "./rng"
import { healAllowed } from "../data/healCap"
import { residualDamage } from "./status"
import { STRUGGLE_INDEX } from "../data/combatCostConfig"
import { isVanished, isVanishMove, aiMayCastVanish } from "./vanish"

// "hof" = boss ultimes / miroirs (le plus malin, PEUT changer de Daemon) ; "elite" = gauntlet de Ligue (Conseil des
// Chimères) — MÊME intelligence de coup que "hof" mais ne CHANGE JAMAIS de Daemon (combat jusqu'au KO, choix de Sartay).
export type AiLevel = "wild" | "trainer" | "ace" | "hof" | "elite"

export interface AiChoice {
    kind: "move" | "switch"
    moveIndex?: number
    teamIndex?: number
}

const STAGE_CAP = 6 // plafond des crans de stat (±6), comme le moteur

// ═══════════════ 🌩️ RANCŒUR CÉLESTE (signature de Namizeus, Sartay 01/11/2026) ═══════════════
// L'ordinateur PEUT la lancer, mais jamais plus de 2 fois d'affilée (vanishCastStreak, tenu par le moteur À L'USAGE), jamais
// déjà disparu, jamais ses 3 régénérations consommées (data/healCap : le soin final en est une). Valeur : un soin TOTAL
// différé (échelle de Repos : PV manquants), ou une ESQUIVE quand le foe peut l'achever ce tour et qu'il joue avant lui
// (IA « ace » et plus). Interdite → MASQUÉE dans les scorers (jamais choisie, comme un move sans PP). Le moteur double ce
// garde-fou (chooseEnemyAction : ouvertures scriptées, repli d'énergie).
const CELESTE_ESCAPE_GENERIC = 1000 // > toute attaque non létale du scorer générique (170 × ×4 × bruit 1,15 ≈ 782)
const CELESTE_ESCAPE_HOF = 2e5       // > toute attaque non létale du scorer hof (≈ 6e4), < un K.O. (1e6 × précision)
const isCeleste = (moveId: string): boolean => isVanishMove(getMove(moveId))
function effSpe(m: BattleMon): number {
    const sp = getSpecies(m.speciesId)
    return sp ? effectiveStat(fullStats(m, sp).spe, "spe", m.stages?.spe ?? 0, m.status) : 0
}
/** Poison/brûlure/graine : mourrait-il pendant sa disparition (≈ 3 tours, la moyenne de 1 à 5), donc AVANT le soin final ? */
function residualKillsDuringVanish(self: BattleMon): boolean {
    const sp = getSpecies(self.speciesId)
    if (!sp) return false
    const max = fullStats(self, sp).hp
    let total = 0
    for (let t = 0; t < 3; t++) {
        total += residualDamage(self.status, max, "", self.status === "TOXIC" ? self.statusCounter + t : self.statusCounter).damage
        if (self.volatiles?.SEEDED) total += Math.max(1, Math.floor(max / 8))
        if (self.volatiles?.OSMOSED) total += Math.max(1, Math.floor(max / 8))
    }
    return total >= self.currentHp
}
/** L'IA a-t-elle le DROIT de la lancer ce tour ? false → masquée. (Règle dure = aiMayCastVanish, partagée avec le moteur.) */
function celesteBlocked(self: BattleMon): boolean {
    return !aiMayCastVanish(self, healAllowed(self.healsUsed, true)) || residualKillsDuringVanish(self)
}
/** ÉCHAPPER À UN K.O. : le foe peut m'achever CE tour (coup ni sûr ni prioritaire), je joue AVANT lui et je ne peux pas
 *  l'achever moi-même → disparaître esquive le coup fatal. */
function celesteEscape(self: BattleMon, foe: BattleMon): boolean {
    if (bestKoMove(self, foe) >= 0) return false
    // Le foe ne frappera pas CE tour : endormi sans se réveiller (canAct décrémente, réveil à 0) ou gelé depuis 0 tour (100 %).
    if ((foe.status === "SLEEP" && foe.statusCounter > 1) || (foe.status === "FREEZE" && foe.statusCounter === 0)) return false
    let threat = false
    for (const s of foe.moves) {
        if (s.pp <= 0) continue
        const mv = getMove(s.moveId)
        if (!mv || estMoveDamage(foe, self, s.moveId) < self.currentHp) continue
        if (mv.effect?.sureHit || (mv.priority ?? 0) > 0) return false
        threat = true
    }
    return threat && effSpe(self) > effSpe(foe)
}
/** Le foe me reprendrait-il toute ma barre pendant le sommeil (~2 tours) qui suit le soin ? → soin inutile. */
function celesteSleepRisk(self: BattleMon, foe: BattleMon): boolean {
    const sp = getSpecies(self.speciesId)
    if (!sp) return false
    const max = fullStats(self, sp).hp
    let best = 0
    for (const s of foe.moves) if (s.pp > 0) best = Math.max(best, estMoveDamage(foe, self, s.moveId))
    return best * 2 >= max
}
/** Score de Rancœur Céleste (déjà autorisée). Soin TOTAL différé → même échelle que Repos (healPct × PV manquants). */
function celesteScore(self: BattleMon, foe: BattleMon, missingFrac: number, smart: boolean, escapeScore: number): number {
    if (smart && celesteEscape(self, foe)) return escapeScore
    if (smart && celesteSleepRisk(self, foe)) return 5
    return 100 * missingFrac
}

/** Un move de STATUT est-il INUTILE ce tour (aucun effet possible) ? → l'IA ne doit pas le spammer (softlock).
 *  Vrai si TOUS ses effets sont déjà « au max » : chaque changement de stat vise une stat déjà à son plafond
 *  (débuff cible à −6 / buff soi à +6) ET (le cas échéant) le statut infligé l'est déjà (cible pas NONE).
 *  Fixe le bug « Jet de Sable à l'infini » : une fois la Précision adverse à −6, le move ne sert plus à rien. */
function statusMoveWasted(mv: NonNullable<ReturnType<typeof getMove>>, self: BattleMon, foe: BattleMon): boolean {
    const eff = mv.effect
    if (!eff) return false
    const changes = eff.statChanges ?? []
    const inflicts = eff.inflictStatus
    if (changes.length === 0 && !inflicts) return false // pas un move « effet sur stat/statut » → non concerné
    const changesWasted = changes.length === 0 || changes.every((c) => {
        const cur = (c.target === "self" ? self.stages : foe.stages)?.[c.stat] ?? 0
        return c.stages < 0 ? cur <= -STAGE_CAP : c.stages > 0 ? cur >= STAGE_CAP : true
    })
    const inflictWasted = !inflicts || foe.status !== "NONE" // statut déjà présent → re-infliger échoue
    return changesWasted && inflictWasted
}

interface ScoredMove { index: number; score: number; eff: number; power: number }

function scoreMoves(self: BattleMon, foe: BattleMon, smart = false): ScoredMove[] {
    const selfSp = getSpecies(self.speciesId)
    const foeTypes = getSpecies(foe.speciesId)?.types ?? []
    const maxHp = selfSp ? fullStats(self, selfSp).hp : Math.max(1, self.currentHp)
    const selfFrac = self.currentHp / Math.max(1, maxHp)
    const missingFrac = Math.max(0, 1 - selfFrac)
    const out: ScoredMove[] = []
    self.moves.forEach((slot, index) => {
        const mv = getMove(slot.moveId)
        if (!mv || slot.pp <= 0) return
        // 🌩️ RANCŒUR CÉLESTE : masquée si interdite, sinon soin total différé (+ esquive d'un K.O. pour l'IA « ace »).
        if (isCeleste(slot.moveId)) {
            if (celesteBlocked(self)) return
            out.push({ index, score: celesteScore(self, foe, missingFrac, smart, CELESTE_ESCAPE_GENERIC), eff: 1, power: 0 })
            return
        }
        const isStatus = mv.power <= 0
        const { type: mt } = effMoveProfile(self, selfSp?.types ?? [], selfSp ? fullStats(self, selfSp) : null, mv)
        const eff = isStatus ? 1 : typeEffectiveness(mt, foeTypes)
        const power = mv.power || 0
        let score: number
        if (isStatus) {
            // INUTILE ce tour (stat déjà au plafond / statut déjà posé) → surtout NE PAS le spammer (softlock Jet de Sable).
            if (statusMoveWasted(mv, self, foe)) score = -2
            // SOIN (Repos/Linceul/Reprise d'Ailes…) : ne vaut RIEN à pleine vie, précieux à basse vie → on
            // l'échelonne sur les PV MANQUANTS (fini le « Repos en premier alors qu'il a toute sa vie »).
            // 🩹 Soin ÉPUISÉ (3 régénérations déjà consommées, cf. data/healCap) : le moteur le refuserait → l'IA
            //   ne doit pas y gâcher ses tours. Score de rejet, comme un statut déjà posé.
            // 🌩️ INVISIBLE (Rancœur Céleste) : le soin TOTAL de fin d'orage arrive → se soigner maintenant gâche un tour caché.
            else if (mv.effect?.healPct) score = healAllowed(self.healsUsed, true) && !isVanished(self) ? mv.effect.healPct * missingFrac : -2
            // AUTO-BOOST (Focalisation, Danse-Lames…) : ne JAMAIS se mettre en place sous 50 % PV (on tombe avant d'en
            //   profiter — plainte joueur : « focalisation alors qu'il va se faire tuer ») ; sinon score TRÈS bas → une
            //   vraie attaque passe presque toujours devant. On ne « focalise » qu'en dernier recours (aucun coup utile).
            else if (mv.effect?.statChanges?.some((c) => c.target === "self" && c.stages > 0)) score = selfFrac < 0.5 ? -1 : 8
            else score = 25 // statut OFFENSIF (para/sommeil/débuff cible) : plancher utile même en perdant (sert la suite de l'équipe)
        } else {
            score = power * eff
            if (eff === 0) score = -1 // IMMUNISÉ (ex. NORMAL→SPECTRE, SOL→VOL) : ne JAMAIS choisir tant qu'un autre coup existe
            // RECUL : à basse vie, un coup à recul risque le SUICIDE → on l'évite fortement SAUF s'il est
            // super-efficace (kamikaze probablement fatal à l'adversaire, assumé). À vie haute, recul OK (survivable).
            if (mv.effect?.recoilPct && selfFrac < 0.4 && eff < 2) score *= 0.15
        }
        out.push({ index, score, eff, power })
    })
    return out
}

// ── IA "hof" : dégâts ATTENDUS (STAB + meilleure stat offensive vs la bonne défense) + ouverture statut ──
interface ScoredHof { index: number; score: number; eff: number }
function scoreMovesHof(self: BattleMon, foe: BattleMon): ScoredHof[] {
    const selfSp = getSpecies(self.speciesId)
    const foeSp = getSpecies(foe.speciesId)
    const selfTypes = selfSp?.types ?? []
    const foeTypes = foeSp?.types ?? []
    const sStats = selfSp ? fullStats(self, selfSp) : null
    const fStats = foeSp ? fullStats(foe, foeSp) : null
    const foeFresh = fStats ? foe.currentHp >= fStats.hp : false
    const selfFrac = sStats ? self.currentHp / Math.max(1, sStats.hp) : 1
    const missingFrac = Math.max(0, 1 - selfFrac)
    const selfSlower = !!(sStats && fStats && sStats.spe < fStats.spe) // plus lent que le foe → arbitre priorité / 2-tours
    const out: ScoredHof[] = []
    self.moves.forEach((slot, index) => {
        const mv = getMove(slot.moveId)
        if (!mv || slot.pp <= 0) return
        // 🌩️ RANCŒUR CÉLESTE : masquée si interdite, sinon soin total différé ou esquive d'un K.O.
        if (isCeleste(slot.moveId)) {
            if (celesteBlocked(self)) return
            out.push({ index, score: celesteScore(self, foe, missingFrac, true, CELESTE_ESCAPE_HOF), eff: 1 })
            return
        }
        const isStatus = mv.power <= 0
        const prof = effMoveProfile(self, selfTypes, sStats, mv)
        const mt = prof.type
        const eff = isStatus ? 1 : typeEffectiveness(mt, foeTypes)
        let score: number
        if (isStatus) {
            // INUTILE ce tour (stat déjà au plafond / statut déjà posé) → ne JAMAIS le spammer (anti-softlock).
            if (statusMoveWasted(mv, self, foe)) score = -2
            // SOIN : inutile à pleine vie, précieux à basse vie → échelonné sur les PV MANQUANTS (anti « Repos à full »).
            //   ÉPUISÉ (3 régénérations consommées, cf. data/healCap) → rejet : le moteur le refuserait de toute façon.
            //   🌩️ INVISIBLE (Rancœur Céleste) : le soin TOTAL de fin d'orage arrive → rejet aussi.
            else if (mv.effect?.healPct) score = healAllowed(self.healsUsed, true) && !isVanished(self) ? mv.effect.healPct * missingFrac : -2
            // BUFF de stat sur SOI (Danse-Lames…) : à ÉVITER à bas PV (on meurt avant d'en profiter) ET si le boost
            //   OFFENSIF ne matche pas notre stat d'attaque dominante (ex. +Atk sur un attaquant SPÉCIAL = quasi
            //   inutile). Sinon, mise en place raisonnable (sous un bon coup). Corrige « Danse-Lames à bas PV / spé ».
            else if (mv.effect?.statChanges?.some((c) => c.target === "self" && c.stages > 0)) {
                const boosts = mv.effect.statChanges.filter((c) => c.target === "self" && c.stages > 0)
                const isPhysAttacker = sStats ? sStats.atk >= sStats.spc : true
                const boostsAtk = boosts.some((c) => c.stat === "atk"), boostsSpc = boosts.some((c) => c.stat === "spc")
                const mismatched = (boostsAtk && !boostsSpc && !isPhysAttacker) || (boostsSpc && !boostsAtk && isPhysAttacker)
                // BUFF sur SOI (Danse-Lames/Focalisation…) : JAMAIS sous 50 % PV — on meurt avant d'en profiter (plainte
                //   Ligue Fusion : le Conseil « elite » buffait à ~30 %). Score NÉGATIF = jamais devant une vraie attaque
                //   ou un soin. Sinon 10 (baissé de 18 → un miroir/boss préfère FRAPPER dès qu'il a un vrai coup ; le
                //   buff ne passe devant que si TOUS ses coups sont faibles), ou 2 si le boost ne matche pas la stat off.
                score = selfFrac < 0.5 ? -1 : (mismatched ? 2 : 10)
            }
            // STATUT offensif : la PARALYSIE est forte à TOUT niveau de PV (ampute la vitesse + 25 % full-para) ;
            //   SOMMEIL/GEL neutralisent une menace vivante ; POISON/BRÛLURE = usure (meilleure tôt). Ne dépend plus
            //   uniquement d'une cible « fraîche » → le miroir statute AUSSI en cours de combat, pas qu'au 1ᵉʳ tour.
            else {
                const st = mv.effect?.inflictStatus
                if (!st || foe.status !== "NONE") score = 18
                else if (st === "PARALYSIS") score = 90
                else if (st === "SLEEP" || st === "FREEZE") score = (foeFresh || (fStats ? foe.currentHp > fStats.hp * 0.4 : false)) ? 85 : 20
                else score = foeFresh ? 60 : 25 // POISON / BURN / TOXIC (usure)
            }
        } else {
            const stab = selfTypes.includes(mt) ? 1.5 : 1
            const phys = prof.phys
            const off = sStats ? (phys ? sStats.atk : sStats.spc) : 1
            const def = fStats ? (phys ? fStats.def : (foe.frozenSpd ?? fStats.spc)) : 1 // FUSION : SpD séparée si présente
            const acc = mv.accuracy > 0 ? mv.accuracy / 100 : 1 // PRÉCISION : un coup peu fiable vaut moins (n'enchaîne pas un move à 70 %)
            score = mv.power * eff * stab * (off / Math.max(1, def)) * acc
            if (eff === 0) score = -1 // IMMUNISÉ (ex. NORMAL→SPECTRE, SOL→VOL) : ne JAMAIS choisir tant qu'un autre coup existe
            else {
                // KO : le coup TUE la cible ce tour (dégâts RÉELS estimés, sans crit, aléa moyen 0,9 → conservateur)
                //   ≥ PV restants → priorité ABSOLUE (finir le travail). Pondéré par la précision (KO fiable > KO risqué).
                //   LANCE-SOLEIL (solarCharge) : le tour 1 ne fait qu'absorber la lumière → aucun K.O. possible CE tour.
                const est = mv.effect?.solarCharge ? 0 : computeDamage({ level: self.level, power: mv.power, attack: off, defense: def, stab: stab > 1, typeEff: eff, isCrit: false, randomFactor: 0.9 }).damage
                const isKO = est >= foe.currentHp
                if (isKO) score += 1e6 * acc
                // PRIORITÉ : un KO PRIORITAIRE sécurise le kill même en étant plus lent → préféré à un KO non-prioritaire.
                if (isKO && (mv.priority ?? 0) > 0 && selfSlower) score += 5e5
                // 2-TOURS : plus lent et pas de KO → le foe frappe pendant la charge (risque fatal avant de libérer) → fort malus.
                if (!isKO && mv.effect?.twoTurn && selfSlower) score *= 0.15
                // DÉBUFF OFFENSIF D'OUVERTURE (Pyrotechnie −2 Spé…) : sur une cible PLEINE qu'on ne peut pas OHKO, amputer
                //   sa Spé/Déf (spc/def) rend TOUS nos coups suivants nettement plus mortels → on OUVRE avec. Bonus décisif
                //   au-dessus d'un coup normal mais TOUJOURS sous un KO (on finit d'abord). Actif seulement cible fraîche
                //   (le débuff a le temps de rentabiliser ; retombe dès qu'elle est entamée → on enchaîne les nukes).
                if (!isKO && foeFresh && mv.effect?.statChanges?.some((c) => c.target === "target" && c.stages < 0 && (c.stat === "spc" || c.stat === "def"))) score += 5e4
            }
            // RECUL : à basse vie, éviter le suicide SAUF coup super-efficace (kamikaze fatal assumé).
            if (mv.effect?.recoilPct && selfFrac < 0.4 && eff < 2) score *= 0.15
        }
        out.push({ index, score, eff })
    })
    return out.length > 0 ? out : [{ index: 0, score: 0, eff: 1 }]
}

/** Meilleur matchup défensif disponible sur le banc (pour décider d'un switch). */
function bestSwitchIndex(team: BattleMon[], activeIndex: number, foe: BattleMon): number | null {
    const foeTypes = getSpecies(foe.speciesId)?.types ?? []
    let bestI = -1
    let bestResist = Infinity
    team.forEach((m, i) => {
        if (i === activeIndex || m.currentHp <= 0) return
        const myTypes = getSpecies(m.speciesId)?.types ?? []
        // "resist" = à quel point les types adverses sont peu efficaces contre moi (plus bas = mieux).
        const incoming = foeTypes.reduce((acc, t) => acc * typeEffectiveness(t, myTypes), 1)
        if (incoming < bestResist) { bestResist = incoming; bestI = i }
    })
    return bestI >= 0 ? bestI : null
}

/** SWITCH VOLONTAIRE (hof / miroirs) : parmi le banc STRICTEMENT plus résistant que l'actif face au foe, le meilleur
 *  compromis ENCAISSER + PUNIR (même heuristique que chooseReplacementIndex) → un repli à la fois solide ET menaçant
 *  (fini le switch sur un mur inoffensif). null si aucun banc n'est plus résistant que l'actif. */
function bestVoluntarySwitch(team: BattleMon[], activeIndex: number, foe: BattleMon): number | null {
    const foeTypes = getSpecies(foe.speciesId)?.types ?? []
    const activeTypes = getSpecies(team[activeIndex]?.speciesId ?? "")?.types ?? []
    const incomingOnMe = foeTypes.reduce((acc, t) => acc * typeEffectiveness(t, activeTypes), 1)
    let bestI = -1
    let bestScore = -Infinity
    team.forEach((m, i) => {
        if (i === activeIndex || m.currentHp <= 0) return
        const myTypes = getSpecies(m.speciesId)?.types ?? []
        const incoming = foeTypes.reduce((acc, t) => acc * typeEffectiveness(t, myTypes), 1)
        if (incoming >= incomingOnMe) return // uniquement vers STRICTEMENT plus résistant (anti yo-yo)
        let bestOff = 0
        for (const slot of m.moves) {
            const mv = getMove(slot.moveId)
            if (!mv || slot.pp <= 0 || mv.power <= 0) continue
            const stab = myTypes.includes(mv.type) ? 1.5 : 1
            bestOff = Math.max(bestOff, mv.power * typeEffectiveness(mv.type, foeTypes) * stab)
        }
        const score = (1 / Math.max(0.25, incoming)) * 100 + bestOff // encaisser PRIME + punir en secondaire
        if (score > bestScore) { bestScore = score; bestI = i }
    })
    return bestI >= 0 ? bestI : null
}

// ═══════════════ PILOTES D'ARCHÉTYPE (mur-sweepers / stallers) — IA dédiée ═══════════════
// Certains Daemons ont une identité « mise en place / usure / esquive / soin » que l'IA générique GÂCHE (tous ces
// moves de statut/boost scorés ~18, jamais enchaînés). Ce pilote détecte les RÔLES depuis les moves ÉQUIPÉS (→ marche
// pour les BOSS à kit fixe ET les REFLETS au kit du joueur) puis applique une échelle de priorités commune. Il NE SORT
// JAMAIS de lui-même. Réservé à une WHITELIST d'espèces → n'altère QU'elles. PvE only (équipes IA). Le GARDE-FOU
// d'ENTRÉE (Tonytony DÉF 5 : ne l'envoyer qu'une fois les physiques adverses KO) vit dans chooseReplacementIndex +
// buildHubTeam. Tonytony est un CAS de ce pilote (Éveil Divin snowball + Mirage esquive + Repos).
const TONYTONY_ID = "tonytony"
const ARCHETYPE_PILOTS = new Set([TONYTONY_ID, "sylvebarbe", "torturoche", "omnhippo", "merorem", "ukognos", "megamonarx", "brookhante", "uzumaro", "karmaki"])

/** Mon dont l'offensive est à dominante PHYSIQUE (ATK ≥ SPC) → menace pour un mur à faible DÉF physique. */
function isPhysicalThreat(mon: BattleMon): boolean {
    const sp = getSpecies(mon.speciesId)
    if (!sp) return false
    const st = fullStats(mon, sp)
    return st.atk >= st.spc
}
/** Le foe a-t-il un coup « sûr » (sureHit / précision 0, ex. Météores) qui IGNORE l'esquive ? → Mirage inutile. */
function foeHasSureHit(foe: BattleMon): boolean {
    return foe.moves.some((s) => { const mv = getMove(s.moveId); return !!mv && s.pp > 0 && mv.power > 0 && (mv.effect?.sureHit === true || mv.accuracy === 0) })
}
/** Puissance EFFECTIVE d'un move (gère Patience : dynamicPower "lowHp" → 40 à pleins PV, ~150 quasi K.O.). */
function effPower(self: BattleMon, moveId: string): number {
    const mv = getMove(moveId); if (!mv) return 0
    if (mv.effect?.dynamicPower === "lowHp") {
        const sp = getSpecies(self.speciesId)
        const maxHp = sp ? fullStats(self, sp).hp : Math.max(1, self.currentHp)
        return Math.round(40 + 110 * (1 - self.currentHp / Math.max(1, maxHp)))
    }
    return mv.power
}
/** Dégâts estimés (conservateurs, sans crit) du move `moveId` de `self` sur `foe`. 0 si non-offensif/immunisé. */
/** TYPE EFFECTIF d'une attaque pour CE combattant — celui que le moteur appliquera vraiment (engine.ts).
 *
 *  ⚠️ Une fusion à TYPE FORCÉ TRANSMUTE la 1re attaque offensive de chaque parent dans son propre type
 *  (cf. data/fusionSpecies). L'IA lisait `mv.type`, c'est-à-dire le type d'ORIGINE : le Cendrecerf d'ACE
 *  évaluait son Lance-Soleil comme une attaque PLANTE — ×0,5 sur une cible Plante et sans STAB — et lui
 *  préférait un coup deux fois plus faible. Elle sabotait donc la fusion la plus chère du couloir, et
 *  pouvait rater un K.O. qu'elle avait en main (bestKoMove partage cette estimation).
 *  Sans override, renvoie le type déclaré : aucun changement pour les Daemons ordinaires. */
function effMoveType(self: BattleMon, mv: { id: string; type: PokeType }): PokeType {
    return (self.moveTypeOverride?.[mv.id] as PokeType | undefined) ?? mv.type
}

/** PROFIL EFFECTIF d'une attaque : le type ET la catégorie que le moteur appliquera.
 *
 *  Même ordre de résolution que engine.ts, et il compte : la TRANSMUTATION ne change que le type (pour ne pas
 *  basculer un rayon spécial sur l'Attaque), tandis qu'APOTHÉOSE — la CT adaptative — impose les DEUX, en
 *  s'alignant sur la meilleure stat offensive.
 *
 *  ⚠️ Sans ça, l'IA jugeait Apothéose sur sa fiche brute : type NORMAL, donc catégorie PHYSIQUE. Sur un
 *  sweeper spécial comme le Voltombre d'ACE (atk 314 / spc 748), elle l'estimait à moins de la moitié de sa
 *  vraie force et ne la jouait donc jamais — alors que c'est précisément sa réponse aux types SOL. */
function effMoveProfile(
    self: BattleMon,
    selfTypes: readonly PokeType[],
    stats: { atk: number; spc: number } | null,
    mv: { id: string; type: PokeType; category?: "PHYSICAL" | "SPECIAL"; effect?: { adaptiveStab?: boolean } },
): { type: PokeType; phys: boolean } {
    const type = effMoveType(self, mv)
    const phys = moveCategoryOf({ type, category: mv.category }) === "PHYSICAL"
    if (!mv.effect?.adaptiveStab || !selfTypes.length || !stats) return { type, phys }
    // ARTISANE (Sartay, 18/11/2026) : comme le moteur (engine.dealMoveDamage), la catégorie d'Apothéose se décide sur les stats
    //   SANS l'effet des pièces de CE tour — sinon l'IA prévoyait une frappe physique (Attaque boostée) que le moteur jouait en
    //   Spécial. La valeur offensive, elle, reste lue sur les stats boostées par l'appelant. Sans pièce active : inchangé.
    const selfSp = self.sigActive || self.sigActive2 ? getSpecies(self.speciesId) : undefined
    const calm = selfSp ? fullStats({ ...self, sigActive: false, sigActive2: false }, selfSp) : stats
    const a = resolveAdaptiveStab(selfTypes as PokeType[], calm.atk, calm.spc)
    return { type: a.type, phys: a.isPhysical }
}

function estMoveDamage(self: BattleMon, foe: BattleMon, moveId: string): number {
    const mv = getMove(moveId); if (!mv) return 0
    const power = effPower(self, moveId)
    if (power <= 0) return 0
    const selfSp = getSpecies(self.speciesId), foeSp = getSpecies(foe.speciesId)
    if (!selfSp || !foeSp) return 0
    const selfStats = fullStats(self, selfSp)
    const { type: mt, phys } = effMoveProfile(self, selfSp.types, selfStats, mv)
    const eff = typeEffectiveness(mt, foeSp.types)
    if (eff === 0) return 0
    const off = phys ? selfStats.atk : selfStats.spc
    const fs = fullStats(foe, foeSp)
    const def = phys ? fs.def : (foe.frozenSpd ?? fs.spc)
    return computeDamage({ level: self.level, power, attack: off, defense: def, stab: selfSp.types.includes(mt), typeEff: eff, isCrit: false, randomFactor: 0.9 }).damage
}
/** Index du meilleur coup (PP > 0) qui MET KO le foe ce tour, ou -1. Lance-Soleil n'en est jamais un (tour 1 = charge). */
function bestKoMove(self: BattleMon, foe: BattleMon): number {
    let bi = -1, bd = 0
    self.moves.forEach((s, i) => {
        if (s.pp <= 0 || getMove(s.moveId)?.effect?.solarCharge) return
        const d = estMoveDamage(self, foe, s.moveId)
        if (d >= foe.currentHp && d > bd) { bd = d; bi = i }
    })
    return bi
}
/** Index du meilleur coup OFFENSIF pour snowballer (évite un 2-tours si on peut mourir pendant la charge). */
function bestDamageMove(self: BattleMon, foe: BattleMon, safe: boolean): number {
    let bi = -1, bs = -1
    self.moves.forEach((s, i) => {
        if (s.pp <= 0) return
        const mv = getMove(s.moveId); if (!mv || effPower(self, s.moveId) <= 0) return
        let d = estMoveDamage(self, foe, s.moveId) * (mv.accuracy > 0 ? mv.accuracy / 100 : 1)
        if (mv.effect?.twoTurn && !safe) d *= 0.1 // charge risquée si on peut mourir avant de frapper
        if (mv.effect?.statChanges?.some((c) => c.target === "self" && c.stages > 0)) d *= 1.05 // boost-en-frappant (Éveil/Éclat) → snowball
        if (d > bs) { bs = d; bi = i }
    })
    return bi
}
const boostsSelf = (moveId: string, stat: string): boolean => {
    const mv = getMove(moveId)
    return !!mv && mv.power <= 0 && !!mv.effect?.statChanges?.some((c) => c.target === "self" && c.stat === stat && c.stages > 0)
}
const findMove = (self: BattleMon, pred: (moveId: string) => boolean): number =>
    self.moves.findIndex((s) => s.pp > 0 && pred(s.moveId))

/** Pilote de coup d'ARCHÉTYPE → moveIndex, ou null si le kit ÉQUIPÉ n'a aucune mécanique spéciale (→ IA générique).
 *  Échelle : finir > soin d'urgence > esquive > usure/statut > graine > neutraliser un physique > setup offensif >
 *  soin d'entretien > snowball. NE renvoie JAMAIS de switch. */
function chooseArchetypeMove(self: BattleMon, foe: BattleMon): number | null {
    // 🩹 -1 si les 3 régénérations sont consommées (data/healCap) : le pilote d'archétype doit alors passer au
    //   coup suivant de son échelle au lieu de relancer un soin que le moteur refusera.
    //   🌩️ Invisible (Rancœur Céleste) : -1 aussi, le soin TOTAL de fin d'orage arrive.
    const iHeal = healAllowed(self.healsUsed, true) && !isVanished(self) ? findMove(self, (m) => (getMove(m)?.effect?.healPct ?? 0) > 0) : -1
    const iEva = findMove(self, (m) => boostsSelf(m, "eva"))
    const iAtk = findMove(self, (m) => boostsSelf(m, "atk"))
    const iSpc = findMove(self, (m) => boostsSelf(m, "spc"))
    const iDef = findMove(self, (m) => boostsSelf(m, "def"))
    const iToxic = findMove(self, (m) => getMove(m)?.power === 0 && getMove(m)?.effect?.inflictStatus === "TOXIC")
    const iSleep = findMove(self, (m) => getMove(m)?.power === 0 && getMove(m)?.effect?.inflictStatus === "SLEEP")
    const iSeed = findMove(self, (m) => getMove(m)?.effect?.inflictVolatile === "SEEDED")
    const iDebuff = findMove(self, (m) => { const mv = getMove(m); return !!mv && mv.power <= 0 && !!mv.effect?.statChanges?.some((c) => c.target === "target" && c.stages < 0) })
    if ([iHeal, iEva, iAtk, iSpc, iDef, iToxic, iSleep, iSeed, iDebuff].every((i) => i < 0)) return null // kit banal → IA générique

    const selfSp = getSpecies(self.speciesId)
    const stats = selfSp ? fullStats(self, selfSp) : null
    const maxHp = stats ? stats.hp : Math.max(1, self.currentHp)
    const frac = self.currentHp / Math.max(1, maxHp)
    const eva = self.stages?.eva ?? 0
    const physAttacker = stats ? stats.atk >= stats.spc : false
    const foePhys = isPhysicalThreat(foe)
    const canDodge = !foeHasSureHit(foe)
    const foeSp = getSpecies(foe.speciesId)
    const foeFresh = foe.currentHp >= (foeSp ? fullStats(foe, foeSp).hp : foe.currentHp) * 0.9
    const foeTypes = foeSp?.types ?? []
    const foeNeutralized = foe.status === "SLEEP" || foe.status === "FREEZE"
    const safe = !foePhys || (eva >= 4 && canDodge) || foeNeutralized
    // Win-con « bas PV » (Patience, dynamicPower lowHp) : NE PAS se soigner tant qu'un tel coup grimpe (PV bas = arme).
    const hasLowHpNuke = self.moves.some((s) => s.pp > 0 && getMove(s.moveId)?.effect?.dynamicPower === "lowHp")
    // 🌩️ RANCŒUR CÉLESTE (hors du test « kit banal » ci-dessus : un kit sans autre rôle reste sur scoreMovesHof).
    const iCeleste = celesteBlocked(self) ? -1 : findMove(self, isCeleste)
    // Soin de repli : un vrai soin d'abord ; sinon Rancœur Céleste (soin TOTAL différé), sauf si le sommeil qui suit est fatal.
    const iHealAny = iHeal >= 0 ? iHeal : (iCeleste >= 0 && !celesteSleepRisk(self, foe) ? iCeleste : -1)

    // 1) FINIR
    const ko = bestKoMove(self, foe)
    if (ko >= 0) return ko
    // 1 bis) 🌩️ ÉCHAPPER à un K.O. certain en disparaissant (on joue avant lui).
    if (iCeleste >= 0 && celesteEscape(self, foe)) return iCeleste
    // 2) SOIN d'urgence (PV bas ET tour sûr) — sauf win-con bas-PV vivante.
    if (iHealAny >= 0 && frac < 0.5 && safe && !hasLowHpNuke) return iHealAny
    // 3) SURVIE : monter l'esquive face à un physique esquivable, tant qu'on n'est pas au plafond.
    if (iEva >= 0 && foePhys && canDodge && eva < 6) return iEva
    // 4) USURE / DISABLE sur un foe FRAIS et sans statut : Toxik (si empoisonnable) > Sommeil.
    if (foe.status === "NONE") {
        if (iToxic >= 0 && !foeTypes.includes("POISON") && !foeTypes.includes("METAL")) return iToxic
        if (iSleep >= 0 && foeFresh) return iSleep
    }
    // 5) VAMPIGRAINE (drain passif) — EN OUVERTURE seulement : pas déjà posée, cible non-Plante, ET on ÉVITE de semer à
    //    bas PV quand on porte une win-con « bas PV » (Patience) : à bas PV, Patience frappe fort (étape 9) → il serait
    //    absurde de poser une graine plutôt que de lâcher Patience (bug Glouta-maki : Vampigraine à quelques PV).
    //   La garde porte sur le type NATUREL de la graine, pas sur son type recoloré. Une fusion peut la semer
    //   en Ténèbres (Cendrecerf) : c'est une intention de fiction, et le moteur n'implémente AUCUNE immunité
    //   sur les moves de statut. Regarder le type recoloré faisait donc sauter l'étape « sème » devant toute
    //   cible Ténèbres — un typage très répandu en fin de partie — pour une règle qui n'existe pas.
    const seedType = iSeed >= 0 ? getMove(self.moves[iSeed]?.moveId ?? "")?.type : undefined
    if (iSeed >= 0 && !foe.volatiles?.SEEDED && !(seedType && foeTypes.includes(seedType)) && !(hasLowHpNuke && frac < 0.5)) return iSeed
    // 6) NEUTRALISER un physique : débuff (Voile) puis +DÉF.
    if (iDebuff >= 0 && foePhys && foeFresh) return iDebuff
    if (iDef >= 0 && foePhys && (self.stages?.def ?? 0) < 2) return iDef
    // 7) MISE EN PLACE offensive quand c'est SÛR, au-dessus de 50 % PV, et pas au plafond (boost de la stat dominante).
    //    GARDE BAS-PV : sous 50 % on ne se met PLUS en place (Danse-Lames/Focalisation) — on meurt avant d'en profiter
    //    (plainte joueur : le reflet buffait à ~40 % puis se faisait OHKO). On enchaîne alors sur soin (8) ou attaque (9).
    if (safe && frac >= 0.5) {
        if (physAttacker && iAtk >= 0 && (self.stages?.atk ?? 0) < 4) return iAtk
        if (!physAttacker && iSpc >= 0 && (self.stages?.spc ?? 0) < 4) return iSpc
    }
    // 8) SOIN d'entretien (PV bas, hors win-con bas-PV) — mieux que mourir sans rien faire.
    if (iHealAny >= 0 && frac < 0.4 && !hasLowHpNuke) return iHealAny
    // 9) SNOWBALL : meilleur coup offensif.
    const atk = bestDamageMove(self, foe, safe)
    return atk >= 0 ? atk : null
}

/** Choix du REMPLAÇANT à envoyer après un KO (envoi FORCÉ, TOUS niveaux de dresseur). Renvoie l'index du banc
 *  au MEILLEUR matchup face à l'actif adverse : priorité à ENCAISSER ses types (le remplaçant ne doit pas vouloir
 *  re-switcher aussitôt → fin du ping-pong « on renvoie le suivant, il fuit, on renvoie le suivant… »), puis à le
 *  PUNIR (meilleur coup réel). Déterministe (aucun RNG) → sûr côté replay/checksum. -1 si le banc est vide
 *  (le moteur garantit ≥1 vivant avant l'appel). Remplace l'ancien « firstAliveIndex » (= premier dans la liste). */
export function chooseReplacementIndex(team: BattleMon[], foe: BattleMon, foeTeam?: BattleMon[]): number {
    const foeTypes = getSpecies(foe.speciesId)?.types ?? []
    // GARDE-FOU TONYTONY : tant qu'un attaquant PHYSIQUE adverse est ENCORE VIVANT (n'importe lequel de l'équipe,
    //   pas seulement l'actif), on ÉVITE d'envoyer Tonytony (DÉF 5 → un physique l'OHKO). On le déprécie fortement ;
    //   il reste choisi s'il est le SEUL Daemon vivant du banc. `foeTeam` absent → repli sur l'actif seul.
    const foePhysAlive = (foeTeam ?? [foe]).some((m) => m.currentHp > 0 && isPhysicalThreat(m))
    let bestI = -1
    let bestScore = -Infinity
    team.forEach((m, i) => {
        if (m.currentHp <= 0) return
        const myTypes = getSpecies(m.speciesId)?.types ?? []
        // Défensif : produit des efficacités des types adverses SUR MOI (0,25 = grosse résistance … 4 = ×4 faible).
        const incoming = foeTypes.reduce((acc, t) => acc * typeEffectiveness(t, myTypes), 1)
        // Offensif : mon meilleur coup RÉEL (PP > 0, à dégâts) contre l'adverse, pondéré STAB × efficacité.
        let bestOff = 0
        for (const slot of m.moves) {
            const mv = getMove(slot.moveId)
            if (!mv || slot.pp <= 0 || mv.power <= 0) continue
            const stab = myTypes.includes(mv.type) ? 1.5 : 1
            bestOff = Math.max(bestOff, mv.power * typeEffectiveness(mv.type, foeTypes) * stab)
        }
        // Encaisser PRIME (anti-ping-pong), punir en SECONDAIRE. Magnitudes comparables (def ~25→400, off ~0→300).
        let score = (1 / Math.max(0.25, incoming)) * 100 + bestOff
        if (m.speciesId === TONYTONY_ID && foePhysAlive) score -= 1e6 // réservé tant qu'un physique adverse est debout
        if (score > bestScore) { bestScore = score; bestI = i }
    })
    return bestI
}

/** Choix d'action de l'IA + GARDE-FOU ANTI-SOFTLOCK (règles b+c, TOUTES les IA) : après 6 attaques de STATUT
 *  D'AFFILÉE, le 7e tour FORCE un coup offensif si le combattant en a un (≥ 1 coup / 7 tours → jamais de spam de
 *  statut infini, ex. Jet de Sable). Met à jour `self.aiStatusStreak` (série de statuts consécutifs) sur le mon IA.
 *  Combiné à la règle (a) (statut inutile = jamais choisi, cf. statusMoveWasted), élimine les stalemates d'IA. */
export function chooseAiAction(
    self: BattleMon,
    foe: BattleMon,
    team: BattleMon[],
    activeIndex: number,
    level: AiLevel,
    rng: Rng,
): AiChoice {
    let choice = chooseAiActionInner(self, foe, team, activeIndex, level, rng)
    const isStatusIdx = (idx?: number) => { const mv = getMove(self.moves[idx ?? 0]?.moveId ?? ""); return !mv || mv.power <= 0 }
    // (b)+(c) : 6 statuts d'affilée → 7e = coup offensif OBLIGATOIRE si dispo (bestDamageMove renvoie -1 si aucun).
    if (choice.kind === "move" && isStatusIdx(choice.moveIndex) && (self.aiStatusStreak ?? 0) >= 6) {
        const dmg = bestDamageMove(self, foe, true)
        if (dmg >= 0) choice = { kind: "move", moveIndex: dmg }
    }
    // 🌩️ FILET « jamais 3 d'affilée » : quel que soit le chemin (pilote, repli index 0, placeholder hof), une Rancœur Céleste
    //   interdite ne sort JAMAIS → meilleur coup offensif, sinon le 1er autre move, sinon la Charge Désespérée.
    if (choice.kind === "move" && isCeleste(self.moves[choice.moveIndex ?? 0]?.moveId ?? "") && celesteBlocked(self)) {
        const dmg = bestDamageMove(self, foe, true)
        const other = self.moves.findIndex((s) => s.pp > 0 && !isCeleste(s.moveId))
        choice = { kind: "move", moveIndex: dmg >= 0 ? dmg : other >= 0 ? other : STRUGGLE_INDEX }
    }
    // Série de statuts consécutifs : +1 sur un coup de statut, remise à 0 sur un coup offensif OU un switch.
    self.aiStatusStreak = (choice.kind === "move" && isStatusIdx(choice.moveIndex)) ? (self.aiStatusStreak ?? 0) + 1 : 0
    return choice
}

function chooseAiActionInner(
    self: BattleMon,
    foe: BattleMon,
    team: BattleMon[],
    activeIndex: number,
    level: AiLevel,
    rng: Rng,
): AiChoice {
    // PILOTES D'ARCHÉTYPE (setup / usure / esquive / soin / graine) : stratégie dédiée, JAMAIS de switch volontaire.
    //   La WHITELIST s'applique à TOUS les niveaux ; EN PLUS, tout MIROIR/boss « hof » au kit spécial en bénéficie
    //   désormais (un stall/sweeper joue enfin son plan complet). chooseArchetypeMove renvoie null pour un kit BANAL
    //   → repli sur le scorer générique → AUCUNE régression des attaquants purs (ni des sauvages/dresseurs, non-hof).
    if (ARCHETYPE_PILOTS.has(self.speciesId) || level === "hof") {
        const ti = chooseArchetypeMove(self, foe)
        if (ti !== null) return { kind: "move", moveIndex: ti }
    }
    const scored = scoreMoves(self, foe, level === "ace")
    if (scored.length === 0) return { kind: "move", moveIndex: 0 } // Lutte (placeholder)

    // --- "hof" (Hall of Fame) : la plus maligne. Dégâts attendus (STAB + bonne stat), ouverture statut,
    //     et un switch UNIQUEMENT face à une faiblesse ×4 qu'on ne peut pas punir (sans yo-yo). ---
    if (level === "hof" || level === "elite") {
        const scoredHof = scoreMovesHof(self, foe)
        // SWITCH réservé aux BOSS ULTIMES / MIROIRS ("hof") : face à une faiblesse ×4 imparable, ils changent vers
        //   un banc STRICTEMENT plus résistant (anti yo-yo). La GAUNTLET de Ligue ("elite" = Conseil des Chimères)
        //   ne switch JAMAIS — chaque membre combat jusqu'au KO ; toute son intelligence est dans le choix du coup
        //   (dégâts réels + KO + précision + anti-immunité + anti-buff-gâché, cf. scoreMovesHof).
        if (level === "hof") {
            const myTypes = getSpecies(self.speciesId)?.types ?? []
            const foeTypes = getSpecies(foe.speciesId)?.types ?? []
            const incomingOnMe = foeTypes.reduce((acc, t) => acc * typeEffectiveness(t, myTypes), 1)
            const myBestEff = Math.max(0, ...scoredHof.map((s) => s.eff))
            // Se replie dès un matchup PERDANT (faiblesse ×2, plus seulement ×4) qu'on ne peut pas punir en retour,
            //   vers un banc STRICTEMENT plus résistant. DÉTERMINISTE : plus de rng.chance(75) — le miroir ne « rate »
            //   plus jamais son repli (fini le sweep facile). L'anti yo-yo (incomingOnCand < incomingOnMe) borne le va-et-vient.
            // 🌩️ Invisible (Rancœur Céleste) : jamais de repli — il jetterait l'orage et son soin total.
            if (incomingOnMe >= 2 && myBestEff < 2 && !isVanished(self)) {
                const sw = bestVoluntarySwitch(team, activeIndex, foe) // banc strictement + résistant ET le + menaçant (off+déf)
                if (sw !== null) return { kind: "switch", teamIndex: sw }
            }
        }
        let best = scoredHof[0]
        for (const s of scoredHof) if (s.score > best.score) best = s
        return { kind: "move", moveIndex: best.index }
    }

    // --- "ace" : envisage un switch si le matchup actuel est mauvais ---
    if (level === "ace") {
        const myTypes = getSpecies(self.speciesId)?.types ?? []
        const foeTypes = getSpecies(foe.speciesId)?.types ?? []
        const incomingOnMe = foeTypes.reduce((acc, t) => acc * typeEffectiveness(t, myTypes), 1)
        const myBestEff = Math.max(...scored.map((s) => s.eff))
        if (incomingOnMe >= 2 && myBestEff < 2 && !isVanished(self)) { // 🌩️ invisible : il garde l'orage (et son soin)
            const sw = bestSwitchIndex(team, activeIndex, foe)
            if (sw !== null && rng.chance(60)) return { kind: "switch", teamIndex: sw }
        }
    }

    // --- "wild" : choix erratique (souvent sous-optimal) ---
    if (level === "wild") {
        if (rng.chance(35)) {
            const r = scored[rng.int(0, scored.length - 1)]
            return { kind: "move", moveIndex: r.index }
        }
    }

    // --- "trainer"/"ace"/"wild" (cas par défaut) : meilleur score, petit bruit ---
    let best = scored[0]
    let bestScore = -1
    for (const s of scored) {
        const noise = 0.85 + rng.next() * 0.3
        const sc = s.score * noise
        if (sc > bestScore) { bestScore = sc; best = s }
    }
    return { kind: "move", moveIndex: best.index }
}
