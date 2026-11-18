// src/lib/gamebook/yellow/battle/engine.ts
//
// Nexus Jaune Éclair — MOTEUR DE TOUR (machine d'état, React-free, déterministe).
// Résout un tour complet : pré-checks de statut → ordre (priorité puis vitesse) →
// exécution des actions (précision, dégâts, effets) → fin de tour (résiduels) →
// KO / changement forcé / issue. Produit une FILE D'ÉVÉNEMENTS que l'UI rejoue.

import type { StatKey, BattleMon, MonInstance, MajorStatus, MoveData, StageKey, PokeType } from "./types"
import { neutralStages } from "./types"
import { Rng } from "./rng"
import { getSpecies } from "../data/species"
import { geckoSurvivePct } from "../data/geckoTrait"
import { getMove } from "../data/moves"
import { fullStats, effectiveStat, clampStage } from "./stats"
import { computeDamage, hasStab, critProbabilityGen1 } from "./damage"
import { heldOutgoingDmgMult, heldIncomingDmgMult, heldEffect, consumeHeldConsumable } from "../data/heldItems"
import { healCapApplies, healAllowed } from "../data/healCap"
import { talentEffect, talentOutgoingDmgMult, talentIncomingDmgMult } from "./talentEffects"
import { typeEffectiveness, effectivenessMessage, moveCategoryOf, resolveAdaptiveStab } from "./typeChart"
import * as Status from "./status"
import { obedienceCap, disobeyChance, MAX_OBEDIENCE_BADGES } from "./obedience"
import { pinchBerry } from "./berries"
import { accuracyCheck } from "./accuracy"
import { chooseAiAction, chooseReplacementIndex, type AiLevel } from "./ai"
import { xpForDefeat, applyExp } from "./xp"
import { tryCapture } from "./capture"
import { CAPTURE_ESCALATION_PER_ATTEMPT, CAPTURE_WOBBLE_CHANCE } from "../data/captureConfig"
import { FUSION_BASE_IDS } from "../data/fusionBaseSpecies"
import { ballBonusOf, getItem, isGuaranteedBall, isSuperMegaTarget, SUPER_MEGA_BALL_ID, SHINY_BALL_ID } from "../data/items"
import { flamaroktoGuaranteed } from "../data/run3Legend"
import { STRUGGLE_MOVE_ID, STRUGGLE_INDEX, attackCost, QUOTA_STD, lowHpPowerFrac } from "../data/combatCostConfig"
import { gainEv, signatureStat, evTotal, EV_YIELD_PER_WIN, EV_STAT_CAP } from "../data/evConfig"
import { MISS_CAPTURE_LINES } from "../data/missCaptureLines"
import { isVanished, isVanishMove, aiMayCastVanish, targetsFoe, VANISH_TURNS_MIN, VANISH_TURNS_MAX, VANISH_ACT_PCT, VANISH_LINES } from "./vanish"

// ============================================================
// Types d'état & événements
// ============================================================

export type SideId = "player" | "enemy"

export type BattleEvent =
    | { kind: "message"; text: string }
    | { kind: "move"; side: SideId; moveId: string }   // attaque lancée → déclenche l'anim FX
    | { kind: "hp"; side: SideId; hp: number; max: number }
    | { kind: "faint"; side: SideId; name: string }
    | { kind: "status"; side: SideId; status: MajorStatus }
    | { kind: "switchIn"; side: SideId; name: string; teamIndex: number }
    | { kind: "minitel"; name: string; teamIndex: number } // 📟 RENFORT MINITEL : le 7e Daemon débarque (déclenche l'anim minibus)
    | { kind: "vanish"; side: SideId; hidden: boolean } // 🌩️ RANCŒUR CÉLESTE : sprite masqué (hidden) / de retour
    | { kind: "ball"; action: "throw" | "shake" | "result" | "miss"; shakes?: number; caught?: boolean }
    | { kind: "end"; outcome: Outcome }

export type Outcome = "win" | "lose" | "run" | "caught" | "enemyfled"

export interface BattleSide {
    team: BattleMon[]
    activeIndex: number
}

export interface BattleState {
    player: BattleSide
    enemy: BattleSide
    isWild: boolean
    aiLevel: AiLevel
    turn: number
    /** ANTI-STALEMATE : nb de tours consécutifs SANS le moindre changement (PV/stages/statut des 2 actifs) + signature
     *  de la dernière position. À STALL_LIMIT, le Daemon piloté par l'IA déclenche HARA-KIRI² (double K.O.) pour débloquer
     *  une impasse type Normal/Spectre (immunité mutuelle → personne ne se touche jamais). */
    stallTurns?: number
    stallSig?: string
    phase: "select" | "ended"
    outcome: Outcome | null
    /** Side devant choisir un remplaçant suite à un KO (sinon null). */
    forcedSwitch: SideId | null
    /** COMBAT DE DRESSEUR (flow Game Boy) — l'ENNEMI vient de perdre son Daemon actif et doit en
     *  envoyer un autre. On NE l'envoie PAS tout de suite : le KO est annoncé, le prochain Daemon
     *  adverse est annoncé (teamIndex), et on laisse au joueur une FENÊTRE de changement.
     *  Tant que ce champ est non-null, le combat est en PAUSE sur cette décision (cf. action "stay"
     *  ou "switch"). null hors de ce contexte (sauvage/PvP : pas de fenêtre, cf. checkFaints). */
    enemySendOut: { teamIndex: number } | null
    /** 📟 MINITEL (perk vœu) : le joueur a « armé » l'appel ce combat → à la chute de son DERNIER Daemon, un 7e
     *  RENFORT (pré-tiré au hasard de son PC, stashé ici) entre en jeu au lieu de la défaite. `minitelReserve` est
     *  une instance ÉPHÉMÈRE (uid préfixé MINITEL_UID_PREFIX) — le store la RETIRE de l'équipe avant toute écriture
     *  save. Un seul déclenchement par combat (minitelUsed). PvE seulement (armMinitel refuse en PvP → pas de désync). */
    minitelArmed?: boolean
    minitelUsed?: boolean
    minitelReserve?: MonInstance
    /** File d'événements du dernier tour résolu (vidée par l'UI). */
    events: BattleEvent[]
    /** État RNG persistant (déterministe / rejouable). */
    seed: number
    /** Bonus situationnel de capture (ex. quota PushQuest atteint). Défaut 1. */
    captureModifier: number
    /** ESCALADE : nb de lancers de Ball RATÉS sur le sauvage courant → chaque échec augmente la proba du
     *  prochain lancer (l'acharnement paie, surtout sur les cibles coriaces). Repart à 0 à chaque combat. */
    captureAttempts: number
    /** 🧞 VŒU « captures garanties » (Kingme, 26/10/2026) : posé par le store le temps d'UN lancer de Ball → capture à coup
     *  sûr (hors fusions, qui exigent leur Fusio-Ball). Jamais persisté au-delà du tour. */
    genieCatchGuaranteed?: boolean
    /** 🥷 …et cette garantie vient du VOLEUR (captures du vol 5, 31/10/2026) : seul le message change. Transitoire, comme le drapeau. */
    catchGuaranteeBy?: "thief"
    /** 🥷 COUPS GRATUITS DU VOLEUR (vol 8) : ce combat est OFFERT, les attaques du joueur coûtent 0 (posé par le store à la création). */
    thiefFree?: boolean
    /** …et une attaque qui aurait coûté est partie : le store décompte ce combat à la fin (fuir avant d'attaquer ne coûte rien). */
    thiefFreeCounted?: boolean
    /** …et ce que ces attaques AURAIENT coûté : base du cadeau croisé d'un duel-reflet (sinon le reflet n'aurait que le repli). */
    thiefFreeWould?: number
    /** ✨ SHINY BALL (L'Orfèvre, 26/10/2026) : la capture de CE combat a FORGÉ un chromatique (le captif n'était pas shiny
     *  de naissance) → le store n'en fait ni fête shiny ni prime de parrainage. Posé par performCapture. */
    shinyBallCapture?: boolean
    /** uids des Daemons du joueur qui ont COMBATTU (envoyés au moins une fois). */
    participated: string[]
    /** Par ENNEMI (uid) → uids des Daemons joueur qui l'ont AFFRONTÉ. Seuls eux gagnent
     *  SON XP (on ne gagne pas l'XP d'un ennemi qu'on n'a pas affronté → évite l'évo trop rapide). */
    participants: Record<string, string[]>
    /** Combat JOUEUR vs JOUEUR : XP attribuée AUX DEUX camps (au vainqueur de chaque KO). */
    pvp: boolean
    /** Budget d'énergie de l'ENNEMI (ACE) : il paie ses attaques, struggle à sec. null = illimité. */
    enemyEnergy: { spent: number; cap: number } | null
    /** Proba de FUITE (0..100). Dégressive (anti-spam de rencontres) : 100 puis -10 par fuite
     *  consécutive, plancher 30. Calculée par le store et figée pour ce combat. Défaut 100. */
    fleeChance: number
    /** Transitoire : le Daemon JOUEUR a-t-il pu exécuter son action ce tour ? false s'il a été
     *  mis K.O. avant d'agir (adversaire plus rapide), ou si HARA-KIRI² a clos le combat avant son
     *  attaque → le store rembourse alors les reps. */
    lastPlayerActed?: boolean
    /** DÉFI CT (labo) : cumul des dégâts INFLIGÉS PAR LE JOUEUR ce combat, par type d'attaque (PvE solo).
     *  Lu en fin de combat (finishBattle) pour alimenter le défi. Absent en PvP. */
    dmgByType?: Partial<Record<PokeType, number>>
    /** PvP UNIQUEMENT : cumul des dégâts INFLIGÉS par chaque Daemon ce combat, par camp (speciesId → total).
     *  Lu en fin de duel (finishPvpBattle) pour le top-5 « plus gros dégâts » de la réputation PvP. Déterministe
     *  (les 2 clients calculent à l'identique) et HORS battleChecksum → aucun risque de désync. Absent hors PvP. */
    dmgByAttacker?: { player: Record<string, number>; enemy: Record<string, number> }
    /** STAT de partie : XP de combat cumulée gagnée par l'équipe ce combat (lue en fin de combat). */
    xpGained?: number
    /** XP de combat gagnée PAR uid de combattant (cumul ce combat). Sert à la LIGUE DE FUSION : chaque fusionné
     *  reverse la MOITIÉ de son XP à ses 2 parents (finishBattle). Cumule à travers les tours (clone par valeur). */
    xpByUid?: Record<string, number>
    /** Le message de raillerie de capture (wild.captureTaunt) a-t-il déjà été affiché ce combat ? → une seule fois. */
    captureTauntShown?: boolean
    /** ZONE DE COMBAT (Frontier) : objets/soins interdits (« pas de potion ») → le SAC est masqué. */
    noItems?: boolean
    /** Multiplicateur d'XP gagnée (1 = normal ; <1 au Frontier pour limiter le farming). */
    expMult?: number
    /** Multiplicateur du COÛT en reps des attaques (1 = normal ; 3 = entraînement chez un clan RIVAL). */
    costMult?: number
    /** OBÉISSANCE : nb de badges du joueur, injecté par le store à la création (PvE). Pilote le cap de
     *  niveau au-dessus duquel un Daemon ÉCHANGÉ peut DÉSOBÉIR. Absent → obéissance totale (aucun gate). */
    playerBadgeCount?: number
    /** OBÉISSANCE : monde RUN 3 (concours) → barème « à soi » relevé (cf. obedience.ts). Absent → barème standard. */
    obedienceRun3?: boolean
    /** VŒU DU GÉNIE (Zyran) — charges de réinitialisation d'EV encore disponibles DANS CE COMBAT. Décrémentées
     *  à chaque K.O. porté par le joueur ; le solde durable vit dans la save (evResetCharges). */
    evResetLeft?: number
    /** Charges réellement consommées ce combat → le store en débite autant à la fin. */
    evResetUsed?: number
}

export type PlayerAction =
    | { kind: "move"; moveIndex: number }
    | { kind: "switch"; teamIndex: number }
    | { kind: "ball"; itemId: string }
    | { kind: "item"; itemId: string; targetIndex?: number } // targetIndex : RAPPEL vise un Daemon K.O. PRÉCIS de l'équipe
    | { kind: "run" }
    /** Fenêtre d'envoi adverse (combat de Dresseur) : GARDER son Daemon face à l'envoi ennemi. */
    | { kind: "stay" }

// Action interne résolue pour un camp (le joueur ET l'IA produisent ça).
interface ResolvedAction {
    side: SideId
    kind: "move" | "switch" | "run"
    moveIndex?: number
    teamIndex?: number
    /** uid du Daemon pour qui l'action a été choisie (début de tour). Si l'actif a changé
     *  entre-temps (KO + auto-switch), l'action est annulée → pas d'attaque « gratuite ». */
    actorUid?: string
}

// ============================================================
// Helpers d'accès
// ============================================================

export function speciesOf(m: MonInstance) {
    const s = getSpecies(m.speciesId)
    if (!s) throw new Error(`Espèce inconnue: ${m.speciesId}`)
    return s
}

export function maxHpOf(m: MonInstance): number {
    return fullStats(m, speciesOf(m)).hp
}

export function displayName(m: MonInstance): string {
    return m.nickname ?? speciesOf(m).name
}

function active(side: BattleSide): BattleMon {
    return side.team[side.activeIndex]
}

function hasAlive(side: BattleSide): boolean {
    return side.team.some((m) => m.currentHp > 0)
}

function firstAliveIndex(side: BattleSide): number {
    return side.team.findIndex((m) => m.currentHp > 0)
}

/** Transforme une instance persistante en combattant runtime (stages neutres). */
/** GAIN D'EV, ou RÉINITIALISATION si le vœu de Zyran est armé.
 *
 *  Le vœu : « remettre à 0 les EV de mes Daemons ». La contrepartie posée par Sartay est qu'on ne choisit PAS
 *  qui : les N prochains K.O. portés par le joueur remettent à zéro le Daemon qui frappe, au lieu de le faire
 *  progresser. Une charge part même si le Daemon était déjà vierge — c'est le prix de l'imprécision.
 *
 *  Réservé au camp JOUEUR (l'appelant le garantit) : en PvP l'adversaire n'a rien demandé.
 *  Le solde durable est dans la save ; ici on ne touche qu'au compteur DU COMBAT, et le store débite
 *  `evResetUsed` à la fin — donc un combat abandonné ne consomme rien, exactement comme les EV gagnés
 *  qui ne sont écrits qu'à la fin eux aussi. */
function gainOrResetEv(state: BattleState, winner: BattleMon, stat: StatKey, events: BattleEvent[]): void {
    // 🍬 BON BONBON EV (vœu de Zyran) — il se DONNE à un Daemon précis avant le combat, et c'est ce Daemon-là
    //   qui le porte (winner.evCandy). PRIORITAIRE sur la remise à zéro : donner un bonbon est un geste
    //   DÉLIBÉRÉ, la remise à zéro est une contrepartie passive.
    //   On pousse la stat-signature du VAINCU à son maximum : gainEv borne déjà au plafond par stat (252) ET au
    //   budget total de l'individu, donc le « si possible » est gratuit.
    //   Un bonbon qui ne trouve AUCUNE place n'est PAS consommé : il reste dans la joue du Daemon et servira sur
    //   un autre adversaire — la stat visée dépend du vaincu, jamais du joueur.
    if ((winner.evCandy ?? 0) > 0) {
        const gagne = gainEv(winner, stat, EV_STAT_CAP)
        if (gagne > 0) {
            winner.evCandy = (winner.evCandy ?? 0) - 1 || undefined
            events.push({ kind: "message", text: `🍬 Le Bon Bonbon fond sur la langue de ${displayName(winner)} : +${gagne} EV d'un coup !` })
        } else {
            events.push({ kind: "message", text: `🍬 ${displayName(winner)} n'a plus la moindre place pour cet entraînement — il garde son bonbon en joue.` })
        }
        return
    }
    if ((state.evResetLeft ?? 0) <= 0) { gainEv(winner, stat, EV_YIELD_PER_WIN); return }
    state.evResetLeft = (state.evResetLeft ?? 0) - 1
    state.evResetUsed = (state.evResetUsed ?? 0) + 1
    const avait = evTotal(winner.ev ?? {}) > 0
    winner.ev = {}
    events.push({ kind: "message", text: avait
        ? `✨ Le génie efface l'entraînement de ${displayName(winner)} — ses EV repartent de zéro. (${state.evResetLeft} restantes)`
        : `✨ Le génie souffle sur ${displayName(winner)}… il n'avait aucun EV à effacer. (${state.evResetLeft} restantes)` })
}

export function toBattleMon(inst: MonInstance): BattleMon {
    return { ...inst, stages: neutralStages(), volatiles: {} }
}

// ============================================================
// Création d'un combat
// ============================================================

export function createBattle(
    playerTeam: MonInstance[],
    enemyTeam: MonInstance[],
    opts: { isWild: boolean; seed: number; aiLevel?: AiLevel; captureModifier?: number; pvp?: boolean; enemyEnergyCap?: number; fleeChance?: number; noItems?: boolean; expMult?: number; costMult?: number; playerBadgeCount?: number; obedienceRun3?: boolean; evResetCharges?: number },
): BattleState {
    // Le joueur envoie son premier Daemon ENCORE DEBOUT (pas un K.O. en tête de liste).
    const playerStart = playerTeam.findIndex((m) => m.currentHp > 0)
    const enemyStart = enemyTeam.findIndex((m) => m.currentHp > 0)
    const playerStartIdx = playerStart >= 0 ? playerStart : 0
    const leadUid = playerTeam[playerStartIdx]?.uid
    const enemyLeadUid = enemyTeam[enemyStart >= 0 ? enemyStart : 0]?.uid
    const state: BattleState = {
        player: { team: playerTeam.map(toBattleMon), activeIndex: playerStartIdx },
        enemy: { team: enemyTeam.map(toBattleMon), activeIndex: enemyStart >= 0 ? enemyStart : 0 },
        isWild: opts.isWild,
        aiLevel: opts.aiLevel ?? (opts.isWild ? "wild" : "trainer"),
        turn: 1,
        phase: "select",
        outcome: null,
        forcedSwitch: null,
        enemySendOut: null,
        events: [],
        seed: opts.seed >>> 0,
        captureModifier: opts.captureModifier ?? 1,
        captureAttempts: 0,
        participated: leadUid ? [leadUid] : [],
        participants: enemyLeadUid && leadUid ? { [enemyLeadUid]: [leadUid] } : {},
        pvp: opts.pvp ?? false,
        enemyEnergy: opts.enemyEnergyCap != null ? { spent: 0, cap: opts.enemyEnergyCap } : null,
        fleeChance: opts.fleeChance ?? 100,
        noItems: opts.noItems ?? false,
        expMult: opts.expMult ?? 1,
        costMult: opts.costMult ?? 1,
        playerBadgeCount: opts.playerBadgeCount,
        obedienceRun3: opts.obedienceRun3 || undefined,
        evResetLeft: Math.max(0, Math.floor(opts.evResetCharges ?? 0)) || undefined,
    }
    // 🗡️ SURIN DU VOLEUR (Sartay : « avant de commencer le combat ») : les deux Daemons envoyés D'ENTRÉE entaillent leur
    //   vis-à-vis (le joueur d'abord), UNE fois, ICI seulement — jamais au changement (sinon des allers-retours amèneraient
    //   n'importe quel légendaire à 1 PV sans risque). Jamais en PvP : les objets tenus y sont retirés (startPvpBattle),
    //   mais APRÈS createBattle. Les événements initiaux sont rejoués par l'écran de combat au montage (events[0]).
    if (!opts.pvp) {
        applyEntryStab(state, "player", state.events)
        applyEntryStab(state, "enemy", state.events)
    }
    return state
}

// ============================================================
// Résolution d'un tour
// ============================================================

const STALL_LIMIT = 10 // tours consécutifs SANS changement avant HARA-KIRI² (règle anti-impasse, ex. Normal/Spectre)
/** Signature de position des 2 actifs (uid + PV + stages + statut) → identique d'un tour à l'autre = personne ne bouge. */
function stallSignature(state: BattleState): string {
    const sig = (m: BattleMon) => `${m.uid}#${m.currentHp}#${JSON.stringify(m.stages)}#${m.status ?? ""}${m.vanishTurns ? "#v" + m.vanishTurns : ""}`
    return sig(active(state.player)) + "||" + sig(active(state.enemy))
}

export function resolveTurn(prev: BattleState, playerAction: PlayerAction): BattleState {
    if (prev.phase === "ended") return prev

    // Clone profond minimal (immutabilité pour le store).
    const state: BattleState = structuredCloneState(prev)
    const rng = new Rng(state.seed)
    const events: BattleEvent[] = []

    // ============================================================
    // FENÊTRE D'ENVOI ADVERSE (combat de Dresseur — flow Game Boy)
    // ------------------------------------------------------------
    // Le KO adverse a déjà été annoncé + le prochain Daemon ennemi annoncé (checkFaints).
    // On a laissé au joueur le choix : CHANGER (switch) ou RESTER (stay). Quelle que soit
    // sa décision, on fait ENTRER ensuite le Daemon adverse annoncé. Ce n'est PAS un vrai
    // tour (aucune attaque de part ni d'autre) → on n'avance pas le compteur de tour.
    // ============================================================
    if (state.enemySendOut) {
        // 1) Le joueur change AVANT l'entrée adverse — gratuit (face-à-face d'envois, pas de
        //    coup offert : l'ennemi entre lui aussi). Toute autre action ("stay", etc.) = rester.
        if (playerAction.kind === "switch") {
            doSwitch(state, "player", playerAction.teamIndex!, events)
        }
        // Double KO : la décision du joueur consomme aussi son éventuel changement forcé.
        state.forcedSwitch = null
        // 2) L'ennemi envoie le Daemon annoncé (re-vérification de vie par sécurité).
        const planned = state.enemySendOut.teamIndex
        const idx = (state.enemy.team[planned]?.currentHp ?? 0) > 0 ? planned : firstAliveIndex(state.enemy)
        if (idx >= 0) doSwitch(state, "enemy", idx, events)
        state.enemySendOut = null
        // 3) Garde-fou : si le joueur était lui-même K.O. et n'a pas changé (ne devrait pas
        //    arriver — l'UI impose le choix dans ce cas) → on re-déclenche son changement forcé.
        if (active(state.player).currentHp <= 0 && hasAlive(state.player)) state.forcedSwitch = "player"
        return commit(state, events, rng, prev.turn, /*advance*/ false)
    }

    // VERROU DE CHARGE (move à 2 tours) : un Daemon joueur en pleine charge LIBÈRE sa décharge ce
    // tour. EXCEPTION : le joueur peut le RAPPELER (switch) pour ANNULER la charge (choix tactique) ;
    // toute autre action (objet/fuite/autre attaque) est remplacée par la décharge.
    const pCharge = active(state.player).chargingMove
    if (pCharge && state.forcedSwitch !== "player" && playerAction.kind !== "switch") {
        const ci = active(state.player).moves.findIndex((m) => m.moveId === pCharge)
        if (ci >= 0) playerAction = { kind: "move", moveIndex: ci }
        else { const me = active(state.player); me.chargingMove = undefined; me.semiInvuln = undefined; me.focusing = undefined; me.focusBroken = undefined } // soupape : move disparu → on déverrouille
    }

    // --- Cas spécial : changement forcé après KO (pas un vrai tour) ---
    if (state.forcedSwitch === "player" && playerAction.kind === "switch") {
        doSwitch(state, "player", playerAction.teamIndex!, events)
        state.forcedSwitch = null
        return commit(state, events, rng, prev.turn)
    }

    // ARTISANE — tirage des pièces du tour (Sartay, 18/11/2026) : UN SEUL appel, ici, avant TOUT vrai tour (fuite, Ball, objet,
    //   anti-impasse, attaque, changement) et avant le choix de l'IA (qui lit donc le tirage du tour). Avant, les tours Objet /
    //   Ball / fuite ratée ne tiraient rien (pièce éteinte ou figée sur le dernier tirage) et l'entrant d'un changement
    //   encaissait sans sa pièce. Aucun tirage sans pièce → combats sans pièce strictement inchangés (cf. rollSignatures).
    //   Les actions SANS EFFET (fuite ou Ball contre un Dresseur, « rester » hors fenêtre d'envoi : refusées plus bas, tour non
    //   avancé) ne sont pas des tours → rien n'est tiré (sinon elles serviraient à relancer gratuitement le tirage).
    const noTurn = playerAction.kind === "stay" || (!state.isWild && (playerAction.kind === "run" || playerAction.kind === "ball"))
    if (!noTurn) rollSignatures(state, rng)

    // --- Fuite (combats sauvages) ---
    if (playerAction.kind === "run") {
        if (!state.isWild) {
            events.push({ kind: "message", text: "On ne fuit pas un combat de Dresseur !" })
            return commit(state, events, rng, prev.turn, /*advance*/ false)
        }
        // Proba de fuite DÉGRESSIVE (anti-spam de rencontres, cf. battleStore). Succès → on file.
        // (Pas de message intermédiaire « Tu prends la fuite » : l'écran de fin affiche déjà
        //  « Tu as pris la fuite. » — un seul temps de validation.)
        if (rng.chance(state.fleeChance)) {
            state.phase = "ended"
            state.outcome = "run"
            events.push({ kind: "end", outcome: "run" })
            return commit(state, events, rng, prev.turn, false)
        }
        // Échec : l'ennemi profite du tour (comme une capture ratée).
        events.push({ kind: "message", text: "Impossible de fuir !" })
        const ea = chooseEnemyAction(state, rng)
        // L'ennemi profite du tour — SAUF s'il dort / est gelé / paralysé / apeuré (canAct, comme la boucle normale).
        if (active(state.enemy).currentHp > 0 && ea.kind === "move" && canAct(active(state.enemy), "enemy", events, rng)) {
            performMove(state, "enemy", ea.moveIndex!, events, rng)
            checkFaints(state, events)
        }
        if (state.phase !== "ended") { endOfTurn(state, events, rng); checkFaints(state, events) }
        return commit(state, events, rng, prev.turn, true)
    }

    // --- Lancer une Ball (capture, uniquement en combat sauvage) ---
    if (playerAction.kind === "ball") {
        if (!state.isWild) {
            events.push({ kind: "message", text: "On ne capture pas le Daemon d'un Dresseur !" })
            return commit(state, events, rng, prev.turn, false)
        }
        performCapture(state, playerAction.itemId, events, rng)
        if (state.outcome === "caught") return commit(state, events, rng, prev.turn, false)
        // Capture ratée → l'adversaire prend quand même son tour.
        const ea = chooseEnemyAction(state, rng)
        // L'ennemi profite du tour — SAUF s'il dort / est gelé / paralysé / apeuré (canAct, comme la boucle normale).
        if (active(state.enemy).currentHp > 0 && ea.kind === "move" && canAct(active(state.enemy), "enemy", events, rng)) {
            performMove(state, "enemy", ea.moveIndex!, events, rng)
            checkFaints(state, events)
        }
        if (state.phase !== "ended") { endOfTurn(state, events, rng); checkFaints(state, events) }
        return commit(state, events, rng, prev.turn, true)
    }

    // --- Utiliser un objet de soin (consomme le tour ; l'adversaire agit ensuite) ---
    if (playerAction.kind === "item") {
        applyItem(state, playerAction.itemId, events, playerAction.targetIndex)
        const ea = chooseEnemyAction(state, rng)
        if (active(state.enemy).currentHp > 0) {
            if (ea.kind === "switch") doSwitch(state, "enemy", ea.teamIndex!, events)
            // SAUF s'il dort / est gelé / paralysé / apeuré (canAct).
            else if (ea.kind === "move" && canAct(active(state.enemy), "enemy", events, rng)) { performMove(state, "enemy", ea.moveIndex!, events, rng); checkFaints(state, events) }
        }
        if (state.phase !== "ended") { endOfTurn(state, events, rng); checkFaints(state, events) }
        return commit(state, events, rng, prev.turn, true)
    }

    // "stay" n'a de sens que DANS la fenêtre d'envoi adverse (gérée tout en haut). Hors de ce
    // contexte c'est un no-op sûr (ne devrait jamais arriver — l'UI ne le propose que là).
    if (playerAction.kind === "stay") {
        return commit(state, events, rng, prev.turn, /*advance*/ false)
    }

    // ANTI-STALEMATE : le combat piétine depuis STALL_LIMIT tours (aucun dégât ni changement d'état — ex. Normal/Spectre
    //   mutuellement immunisés). Le Daemon piloté par l'IA déclenche HARA-KIRI² : double K.O. pour débloquer l'impasse.
    if ((state.stallTurns ?? 0) >= STALL_LIMIT && active(state.player).currentHp > 0 && active(state.enemy).currentHp > 0) {
        const foe = active(state.enemy), me = active(state.player)
        events.push({ kind: "message", text: `L'impasse a assez duré… ${displayName(foe)} déclenche HARA-KIRI² et emporte les deux combattants !` })
        foe.currentHp = 0; me.currentHp = 0
        events.push({ kind: "hp", side: "enemy", hp: 0, max: maxHpOf(foe) })
        events.push({ kind: "hp", side: "player", hp: 0, max: maxHpOf(me) })
        state.stallTurns = 0
        // L'attaque choisie ce tour ne part jamais → le store REMBOURSE son énergie (comme un K.O. avant d'agir, #4).
        state.lastPlayerActed = playerAction.kind !== "move"
        checkFaints(state, events)
        return commit(state, events, rng, prev.turn, /*advance*/ true)
    }

    // --- Construit les actions des deux camps ---
    const enemyAction = chooseEnemyAction(state, rng)
    enemyAction.actorUid = active(state.enemy).uid
    const playerResolved: ResolvedAction = {
        side: "player",
        kind: playerAction.kind,
        moveIndex: playerAction.kind === "move" ? playerAction.moveIndex : undefined,
        teamIndex: playerAction.kind === "switch" ? playerAction.teamIndex : undefined,
        actorUid: active(state.player).uid,
    }

    // (ARTISANE : les pièces de ce tour sont déjà tirées — plus haut, avant le choix de l'IA et l'ordre d'action, que la
    //  Vitesse boostée peut changer.)
    // Les switchs passent AVANT les attaques.
    const order = orderActions(state, playerResolved, enemyAction, rng, events)

    let playerActed = false
    for (const act of order) {
        if (state.phase === "ended") break
        const cur = active(state[act.side])
        // L'actif est KO (action adverse) → il n'agit pas. OU l'actif a été REMPLACÉ depuis le
        // choix d'action (KO + auto-switch en cours de tour) → l'action pré-choisie est annulée,
        // sinon le remplaçant porterait une attaque « gratuite » (bug #10).
        if (cur.currentHp <= 0 || (act.actorUid && cur.uid !== act.actorUid)) continue

        if (act.kind === "switch") {
            doSwitch(state, act.side, act.teamIndex!, events)
        } else if (act.kind === "move") {
            // OBÉISSANCE (PvE only) : un Daemon au-dessus de son cap (lié aux badges + à son ORIGINE — À SOI = strict,
            // ÉCHANGÉ = permissif) peut DÉSOBÉIR : il ignore l'ordre (tour perdu, MAIS énergie remboursée → playerActed
            // reste false, pas de double peine). RNG seedé ; consommé UNIQUEMENT pour un Daemon over-cap (jamais en jeu
            // normal où l'équipe suit la progression) → resolveTurnPvp intact (le PvP saute ce bloc via !state.pvp).
            let disobeyed = false
            if (!state.pvp && act.side === "player") {
                if (cur.disobedient) {
                    // VŒU MAUDIT (Jacanon) : ce Daemon refuse TOUJOURS, quels que soient les badges, jusqu'à la grâce du créateur.
                    disobeyed = true
                    events.push({ kind: "message", text: `${displayName(cur)} refuse catégoriquement de t'obéir… 😈 (Daemon frappé par le vœu maudit)` })
                } else {
                    const cap = obedienceCap(cur.traded, state.playerBadgeCount ?? MAX_OBEDIENCE_BADGES, state.obedienceRun3 === true)
                    if (cur.level > cap && rng.chance(disobeyChance(cur.level, cap))) {
                        disobeyed = true
                        const why = cur.traded === true
                            ? "pas assez de badges pour commander un Daemon échangé"
                            : "il est trop fort pour ton niveau de Dresseur — décroche plus de badges !"
                        events.push({ kind: "message", text: `${displayName(cur)} n'en fait qu'à sa tête et IGNORE ton ordre ! 😾 (${why})` })
                    }
                }
            }
            // Pré-check de statut (peur/sommeil/gel/paralysie) AVANT d'agir : si le Daemon ne peut PAS
            // agir, l'attaque N'A PAS LIEU → playerActed reste false → le store rembourse les reps.
            if (!disobeyed && canAct(cur, act.side, events, rng)) {
                if (act.side === "player") playerActed = true
                performMove(state, act.side, act.moveIndex!, events, rng)
            }
        }
        checkFaints(state, events)
    }
    // #4 : le store rembourse les reps si l'attaque du joueur n'est jamais partie (KO avant d'agir).
    state.lastPlayerActed = playerResolved.kind === "move" ? playerActed : true

    // --- Fin de tour : résiduels de statut (ordre vitesse) ---
    if (state.phase !== "ended") {
        endOfTurn(state, events, rng)
        checkFaints(state, events)
    }

    return commit(state, events, rng, prev.turn, true)
}

/**
 * Résolution d'un tour JOUEUR vs JOUEUR : les DEUX actions sont fournies (aucune IA).
 * Convention canonique : côté A = "player" (le challenger), côté B = "enemy" (le défié).
 *
 * ⚠️ RISQUE — DÉTERMINISME : les deux clients doivent appeler cette fonction avec le
 *   MÊME `prev` (même seed) et les MÊMES actions, dans le MÊME ordre. Toute source
 *   d'aléa hors `rng` (seedé) provoquerait une désync. Ne rien ajouter d'impur ici.
 * v1 : uniquement move / switch (ni objet, ni fuite, ni capture en PvP).
 */
export function resolveTurnPvp(prev: BattleState, actionA: PlayerAction, actionB: PlayerAction): BattleState {
    if (prev.phase === "ended") return prev
    const state = structuredCloneState(prev)
    const rng = new Rng(state.seed)
    const events: BattleEvent[] = []

    // Changement forcé après KO : seul le camp concerné rejoue (un switch).
    if (state.forcedSwitch) {
        const side = state.forcedSwitch
        const act = side === "player" ? actionA : actionB
        if (act.kind === "switch") doSwitch(state, side, act.teamIndex!, events)
        state.forcedSwitch = null
        // DOUBLE-KO : si l'AUTRE camp est lui aussi K.O. (les deux actifs sont tombés le même tour),
        // on enchaîne sur SON changement forcé → chacun choisit, l'un après l'autre (player puis enemy).
        const o = other(side)
        if (active(state[o]).currentHp <= 0 && hasAlive(state[o])) state.forcedSwitch = o
        return commit(state, events, rng, prev.turn, false)
    }

    // VERROU DE CHARGE — MÊME RÈGLE qu'en solo (resolveTurn) : un Daemon en pleine charge (Tunnel, Vol, Mitra-Poing, Surtension…)
    //   LIBÈRE sa décharge ce tour ; seul un rappel (switch) l'annule (Sartay, 01/11/2026 : « obligé de finir Tunnel ou Vol »).
    //   Appliqué sur l'état PARTAGÉ → les deux clients forcent la même action (déterminisme, checksum). Sans lui, un Daemon
    //   restait sous terre / en vol (intouchable) indéfiniment en enchaînant d'autres attaques.
    const lockCharge = (side: SideId, a: PlayerAction): PlayerAction => {
        const me = active(state[side])
        if (!me.chargingMove || a.kind === "switch") return a
        const ci = me.moves.findIndex((m) => m.moveId === me.chargingMove)
        if (ci >= 0) return { kind: "move", moveIndex: ci }
        clearChargeLocks(me) // soupape : move disparu → on déverrouille (comme en solo)
        return a
    }
    actionA = lockCharge("player", actionA)
    actionB = lockCharge("enemy", actionB)

    // v1 PvP : seuls move/switch sont relayés ; tout le reste retombe sur "move" idx 0
    // par sécurité (ne devrait jamais arriver — le client ne propose que move/switch).
    const toResolved = (side: SideId, a: PlayerAction): ResolvedAction => ({
        side,
        kind: a.kind === "switch" ? "switch" : "move",
        moveIndex: a.kind === "move" ? a.moveIndex : undefined,
        teamIndex: a.kind === "switch" ? a.teamIndex : undefined,
    })
    // ARTISANE — activation par-tour des objets signature (identique au solo, RNG seedé → checksum PvP préservé).
    //   (Sartay, 18/11/2026) Même règle qu'en solo : tous les Daemons vivants des deux camps, banc compris, dans un ordre fixe
    //   (player puis enemy) → les 2 clients tirent la même chose ; l'entrant d'un changement a déjà son tirage du tour.
    rollSignatures(state, rng)
    const order = orderActions(state, toResolved("player", actionA), toResolved("enemy", actionB), rng, events)
    for (const act of order) {
        if (state.phase === "ended") break
        const cur = active(state[act.side])
        if (cur.currentHp <= 0) continue // KO entre-temps → n'agit pas
        if (act.kind === "switch") doSwitch(state, act.side, act.teamIndex!, events)
        // Pré-check de statut (peur/sommeil/gel/paralysie) AVANT d'agir — IDENTIQUE au solo (resolveTurn).
        // SANS ça, en PvP un Daemon endormi/gelé/paralysé/apeuré attaquait quand même (bug). canAct
        // consomme le RNG seedé de la même façon sur les 2 clients → déterminisme/checksum préservés.
        else if (act.kind === "move" && canAct(cur, act.side, events, rng)) performMove(state, act.side, act.moveIndex!, events, rng)
        checkFaints(state, events)
    }
    if (state.phase !== "ended") { endOfTurn(state, events, rng); checkFaints(state, events) }
    return commit(state, events, rng, prev.turn, true)
}

// ============================================================
// Ordre des actions : switch > priorité de capacité > vitesse
// ============================================================

function actionPriority(state: BattleState, a: ResolvedAction): number {
    if (a.kind === "switch") return 6 // les switchs passent avant tout
    if (a.kind === "move") {
        if (a.moveIndex === STRUGGLE_INDEX) return getMove(STRUGGLE_MOVE_ID)?.priority ?? 0
        const mon = active(state[a.side])
        const slot = mon.moves[a.moveIndex!]
        const move = slot ? getMove(slot.moveId) : null
        return move?.priority ?? 0
    }
    return 0
}

function effectiveSpeed(mon: BattleMon): number {
    const raw = fullStats(mon, speciesOf(mon)).spe
    return effectiveStat(raw, "spe", mon.stages.spe, mon.status)
}

/** ARTISANE — stats dont la pièce se TIRE à chaque tour. Les PV n'en font pas partie (toujours actifs, lus dans fullStats) ;
 *  une stat inconnue (donnée corrompue) ne tire rien. */
const ROLLED_PIECE_STATS: ReadonlySet<string> = new Set(["atk", "def", "spe", "spc", "eva"])
function rolledPiece(p: MonInstance["signatureItem"]): MonInstance["signatureItem"] {
    return p && ROLLED_PIECE_STATS.has(p.stat) ? p : undefined
}

/** ARTISANE — roule l'activation des pièces POUR CE TOUR, sur le RNG SEEDÉ (déterministe → PvP-safe, même flux des 2 côtés).
 *  (Sartay, 18/11/2026) Appelé UNE fois au début de CHAQUE vrai tour (attaque, changement, objet, Ball, fuite ratée ; PvP
 *  compris), avant le choix de l'IA et l'ordre d'action (la Vitesse boostée peut le changer) ; jamais pendant un « non-tour »
 *  (changement forcé après K.O., fenêtre d'envoi adverse). Tire pour CHAQUE Daemon des DEUX camps, BANC COMPRIS (celui qui
 *  entre sur un changement a donc déjà son tirage), qui porte une pièce non-PV : pièce 1 (signatureItem → sigActive) puis
 *  pièce 2 (signatureItem2 → sigActive2, fusions) ; camp player dans l'ordre de l'équipe, puis camp enemy.
 *  Court-circuit : AUCUN tirage RNG (ni écriture) pour un Daemon sans pièce ou à pièce PV → les combats sans objet signature
 *  restent BYTE-IDENTIQUES à avant (flux RNG inchangé). Un Daemon K.O. ne tire pas : sa pièce est éteinte (drapeau faux). */
function rollSignatures(state: BattleState, rng: Rng) {
    for (const side of ["player", "enemy"] as const) {
        for (const m of state[side].team) {
            const p1 = rolledPiece(m.signatureItem), p2 = rolledPiece(m.signatureItem2)
            if (!p1 && !p2) continue
            const alive = m.currentHp > 0
            if (p1) m.sigActive = alive && rng.chance(p1.precision)
            if (p2) m.sigActive2 = alive && rng.chance(p2.precision)
        }
    }
}

function orderActions(
    state: BattleState,
    p: ResolvedAction,
    e: ResolvedAction,
    rng: Rng,
    events: BattleEvent[],
): ResolvedAction[] {
    const pp = actionPriority(state, p)
    const ep = actionPriority(state, e)
    if (pp !== ep) return pp > ep ? [p, e] : [e, p]
    // Vive Griffe (objet) OU talent Main leste : X % d'agir en premier à priorité égale (avant le départage à la vitesse).
    const pqc = (heldEffect(active(state.player))?.quickClawPct ?? 0) + (talentEffect(active(state.player))?.quickClawPct ?? 0)
    const eqc = (heldEffect(active(state.enemy))?.quickClawPct ?? 0) + (talentEffect(active(state.enemy))?.quickClawPct ?? 0)
    const pProc = pqc > 0 && rng.chance(pqc)
    const eProc = eqc > 0 && rng.chance(eqc)
    if (pProc !== eProc) {
        // On SIGNALE le proc (le joueur doit comprendre pourquoi l'ordre change) — objet Vive Griffe vs talent Main leste.
        const winnerMon = pProc ? active(state.player) : active(state.enemy)
        const byItem = ((pProc ? heldEffect(active(state.player)) : heldEffect(active(state.enemy)))?.quickClawPct ?? 0) > 0
        events.push({ kind: "message", text: `${displayName(winnerMon)} ${byItem ? "dégaine sa Vive Griffe" : "file grâce à Main leste"} et frappe en premier !` })
        return pProc ? [p, e] : [e, p]
    }
    const ps = effectiveSpeed(active(state.player))
    const es = effectiveSpeed(active(state.enemy))
    if (ps !== es) return ps > es ? [p, e] : [e, p]
    // Égalité de vitesse → aléatoire (comme dans le jeu).
    return rng.chance(50) ? [p, e] : [e, p]
}

// ============================================================
// Exécution d'une capacité
// ============================================================

/** Énergie de l'ennemi (ACE) pour une action qui n'atteint pas performMoveCore — même formule que lui (Struggle gratuit). */
function payEnemyEnergy(state: BattleState, side: SideId, moveIndex: number) {
    if (side !== "enemy" || !state.enemyEnergy || moveIndex === STRUGGLE_INDEX) return
    const me = active(state[side])
    state.enemyEnergy.spent += attackCost(getMove(me.moves[moveIndex]?.moveId ?? ""), me.level, QUOTA_STD)
}
function clearChargeLocks(m: BattleMon) { m.chargingMove = undefined; m.semiInvuln = undefined; m.focusing = undefined; m.focusBroken = undefined }

/** Exécute l'action choisie. 🌩️ RANCŒUR CÉLESTE : un Daemon DISPARU n'agit qu'une fois sur deux (1 tirage, APRÈS canAct,
 *  AVANT « utilise », la confusion et la précision) ; raté → action perdue, énergie dépensée (playerActed est déjà vrai →
 *  le store ne rembourse pas ; l'ACE paie). Réussi → il surgit, agit normalement, puis disparaît de nouveau.
 *  Sans disparition en jeu : performMoveCore à l'identique (aucun tirage en plus). */
function performMove(state: BattleState, side: SideId, moveIndex: number, events: BattleEvent[], rng: Rng) {
    const me = active(state[side])
    const isStruggle = moveIndex === STRUGGLE_INDEX
    const move = isStruggle ? getMove(STRUGGLE_MOVE_ID) : getMove(me.moves[moveIndex]?.moveId ?? "")
    if (!move) return
    if (!isVanished(me)) {
        // GARDE-FOU ORDINATEUR (camp ennemi, hors PvP) : +1 par Rancœur Céleste utilisée à découvert (réussie ou non), remise
        //   à 0 par toute autre attaque utilisée à découvert. Un tour sans agir ou une action cachée n'y touchent pas ; un rappel
        //   la transmet au Daemon entrant (doSwitch) : c'est la série de l'ORDINATEUR, pas d'un Daemon.
        if (side === "enemy" && !state.pvp) {
            if (isVanishMove(move)) me.vanishCastStreak = (me.vanishCastStreak ?? 0) + 1
            else if (me.vanishCastStreak) me.vanishCastStreak = undefined
        }
        performMoveCore(state, side, moveIndex, events, rng)
        return
    }
    // Déjà disparu : relancer Rancœur Céleste ne fait rien (aucun tirage) — l'écran la grise ; filet pour le PvP / l'IA.
    if (isVanishMove(move)) {
        payEnemyEnergy(state, side, moveIndex)
        events.push({ kind: "message", text: VANISH_LINES.alreadyVanished(displayName(me), move.name) })
        return
    }
    if (!rng.chance(VANISH_ACT_PCT)) {
        payEnemyEnergy(state, side, moveIndex)
        clearChargeLocks(me) // une décharge / émergence attendue se perd (pas de verrou bloqué)
        events.push({ kind: "message", text: VANISH_LINES.reappearFail(displayName(me), move.name) })
        return
    }
    events.push({ kind: "vanish", side, hidden: false })
    events.push({ kind: "message", text: VANISH_LINES.reappear(displayName(me)) })
    performMoveCore(state, side, moveIndex, events, rng)
    if (active(state[side]) === me && me.currentHp > 0 && isVanished(me)) events.push({ kind: "vanish", side, hidden: true })
}

/** RANCŒUR CÉLESTE — lancement (appelé par performMoveCore après « utilise » et la confusion, AVANT le test Tunnel/Vol :
 *  c'est un move sur SOI). Jet PLAT de `move.accuracy` (90) ; durée 1..5 tirée uniformément. */
function castVanish(state: BattleState, side: SideId, move: MoveData, events: BattleEvent[], rng: Rng) {
    const me = active(state[side])
    me.swarmStacks = 0
    // 🩹 PLAFOND DE RÉGÉNÉRATION (dresseur/sauvage, PvE) : le soin final en est une → 3 consommées = l'orage ne répond plus.
    if (healCapApplies(side, state.pvp) && !healAllowed(me.healsUsed, true)) {
        events.push({ kind: "message", text: VANISH_LINES.castSpent(displayName(me)) })
        return
    }
    if (!rng.chance(move.accuracy > 0 ? move.accuracy : 100)) {
        events.push({ kind: "message", text: VANISH_LINES.castFail(displayName(me)) })
        return
    }
    me.vanishTurns = rng.int(VANISH_TURNS_MIN, VANISH_TURNS_MAX) + 1 // +1 : la fin du tour de lancement est décomptée aussi
    events.push({ kind: "vanish", side, hidden: true })
    events.push({ kind: "message", text: VANISH_LINES.cast(displayName(me)) })
}

/** RANCŒUR CÉLESTE — fin de l'effet (endOfTurn, après les résiduels) : réapparition, TOUS ses PV, puis SOMMEIL (même tirage
 *  qu'un sommeil infligé ; écrase le statut comme Repos, sans Baie Pure). Ordinateur dont les 3 régénérations sont déjà
 *  consommées (un soin pris PENDANT l'orage) : ni soin ni sommeil, comme un Repos refusé. */
function endVanish(state: BattleState, side: SideId, events: BattleEvent[], rng: Rng) {
    const mon = active(state[side])
    mon.vanishTurns = undefined
    clearChargeLocks(mon) // il s'endort : une charge en cours (Surtension, Tunnel…) se perd (sinon il dormirait sous terre)
    events.push({ kind: "vanish", side, hidden: false })
    events.push({ kind: "message", text: VANISH_LINES.stormEnds(displayName(mon)) })
    // 🩹 PLAFOND DE RÉGÉNÉRATION (dresseur/sauvage, PvE) : le soin final en est une. Plafond atteint → l'orage retombe sans soin
    //   ni sommeil (« ne pas endormir pour rien », comme Repos refusé). Le joueur et le PvP ne sont pas plafonnés.
    const capped = healCapApplies(side, state.pvp)
    if (!healAllowed(mon.healsUsed, capped)) {
        events.push({ kind: "message", text: VANISH_LINES.healSpent(displayName(mon)) })
        return
    }
    if (capped) mon.healsUsed = (mon.healsUsed ?? 0) + 1
    const max = maxHpOf(mon)
    if (mon.currentHp < max) {
        applyHeal(state, side, max - mon.currentHp, events)
        events.push({ kind: "message", text: VANISH_LINES.fullHeal(displayName(mon)) })
    }
    mon.status = "SLEEP"
    mon.statusCounter = Status.initialStatusCounter("SLEEP", rng)
    events.push({ kind: "status", side, status: "SLEEP" })
    events.push({ kind: "message", text: VANISH_LINES.fallsAsleep(displayName(mon)) })
}

function performMoveCore(state: BattleState, side: SideId, moveIndex: number, events: BattleEvent[], rng: Rng) {
    const atkSide = state[side]
    const defSide = state[other(side)]
    const attacker = active(atkSide)
    const defender = active(defSide)
    // moveIndex sentinelle (< 0) = Charge Désespérée (secours gratuit hors slots).
    const isStruggle = moveIndex === STRUGGLE_INDEX
    const slot = isStruggle ? null : attacker.moves[moveIndex]
    const move = isStruggle ? getMove(STRUGGLE_MOVE_ID) : slot ? getMove(slot.moveId) : null
    if (!move) return

    // Budget d'énergie de l'ENNEMI (ACE) : il paie son attaque (sauf Charge Désespérée).
    if (side === "enemy" && state.enemyEnergy && !isStruggle) {
        state.enemyEnergy.spent += attackCost(getMove(attacker.moves[moveIndex]?.moveId ?? ""), attacker.level, QUOTA_STD)
    }

    // (Pré-checks de statut peur/sommeil/gel/paralysie : faits par l'appelant AVANT performMove,
    //  pour rembourser les reps si l'attaque n'a pas lieu — cf. resolveTurn.)

    // PP illimités : la seule limite est le coût en reps (déduit côté store).
    const fxMoveId = isStruggle ? STRUGGLE_MOVE_ID : (slot?.moveId ?? "")
    events.push({ kind: "message", text: `${displayName(attacker)} utilise ${move.name} !` })
    events.push({ kind: "move", side, moveId: fxMoveId }) // APRÈS le message : l'anim joue, puis les dégâts

    // --- Confusion : risque de se blesser soi-même ---
    if (attacker.volatiles.CONFUSION && attacker.volatiles.CONFUSION > 0) {
        attacker.volatiles.CONFUSION -= 1
        if (attacker.volatiles.CONFUSION <= 0) {
            delete attacker.volatiles.CONFUSION
            events.push({ kind: "message", text: `${displayName(attacker)} n'est plus confus.` })
        } else if (Status.confusionSelfHit(rng)) {
            const selfDmg = confusionDamage(attacker)
            applyDamage(state, side, selfDmg, events)
            events.push({ kind: "message", text: `${displayName(attacker)} est confus ! Il se blesse en se débattant !` })
            return
        }
    }

    // --- 🌩️ RANCŒUR CÉLESTE : move sur SOI → ni l'esquive ni l'invulnérabilité adverses ne s'en mêlent. ---
    if (move.effect?.vanish) { castVanish(state, side, move, events, rng); return }
    // --- 🌩️ RANCŒUR CÉLESTE : une cible DISPARUE est INTOUCHABLE → tout move qui la VISE la manque (statut infligé compris) ; seul
    //     un coup sûr (Météores, sureHit) la touche. Les attaques SUR SOI marchent (Sartay, 01/11/2026) : Repos, Danse-Lames, Mur de
    //     Fer…, et la phase 1 de Mitra-Poing / Tunnel / Vol (cf. targetsFoe). Une décharge / émergence de l'attaquant se perd
    //     (pas de verrou bloqué). ---
    if (isVanished(defender) && !move.effect?.sureHit && targetsFoe(move, attacker.chargingMove === (slot?.moveId ?? move.id))) {
        if (attacker.chargingMove === (slot?.moveId ?? move.id)) clearChargeLocks(attacker)
        events.push({ kind: "message", text: VANISH_LINES.passThrough(displayName(defender)) })
        return
    }
    // --- TUNNEL / VOL : une cible SOUS TERRE ou EN VOL (semiInvuln) est INTOUCHABLE → tout move qui la VISE la manque (statut
    //     infligé compris). EXCEPTION : un move « coup sûr » (Météores, sureHit) la touche quand même (ignore l'invulnérabilité).
    //     Les attaques SUR SOI marchent (Sartay, 01/11/2026), comme contre un Daemon invisible (cf. targetsFoe) ; une décharge /
    //     émergence de l'attaquant qui la vise se perd et le ramène à découvert (sinon deux Daemons enfouis se rateraient sans fin).
    //     EXCEPTION : creuser / s'envoler face à une cible DÉJÀ sous terre ou en vol échoue, comme avant — sinon les deux se cachent
    //     chaque tour : le plus rapide rate sa sortie, l'autre frappe (Vol contre Tunnel : 0 dégât, immunisé) → combat en boucle
    //     (HARA-KIRI² en solo, sans fin en PvP), et le plus lent gagnait tous les duels Vol/Vol ou Tunnel/Tunnel. ---
    if (defender.semiInvuln && !move.effect?.sureHit && (targetsFoe(move, attacker.chargingMove === (slot?.moveId ?? move.id))
        || ((move.effect?.dig || move.effect?.fly) && attacker.chargingMove !== (slot?.moveId ?? move.id)))) {
        if (attacker.chargingMove === (slot?.moveId ?? move.id)) clearChargeLocks(attacker)
        events.push({ kind: "message", text: `${displayName(defender)} est hors d'atteinte : l'attaque le manque !` })
        return
    }

    // --- TUNNEL (dig) : 2 tours avec invulnérabilité. PHASE 1 (creuser) traitée AVANT l'accuracyCheck →
    //     l'enfouissement ne RATE jamais ; PHASE 2 (jaillir) = décharge auto (comme twoTurn), sans jet. ---
    if (move.effect?.dig) {
        if (attacker.chargingMove === (slot?.moveId ?? move.id)) {
            // PHASE 2 : ressort + frappe (power du move). L'invulnérabilité tombe.
            attacker.chargingMove = undefined
            attacker.semiInvuln = undefined
            events.push({ kind: "message", text: `${displayName(attacker)} jaillit du sol !` })
            dealMoveDamage(state, side, move, rng, events)
            return
        }
        // PHASE 1 : creuse et disparaît (INVULNÉRABLE), aucun dégât ce tour.
        attacker.chargingMove = slot?.moveId ?? move.id
        attacker.semiInvuln = true
        events.push({ kind: "message", text: `${displayName(attacker)} creuse un tunnel et disparaît sous terre !` })
        return
    }

    // --- VOL (fly) : jumeau de Tunnel, invulnérabilité AÉRIENNE. PHASE 1 = s'envole (INVULNÉRABLE) ;
    //     PHASE 2 = fond du ciel et frappe (power du move). Météores (sureHit) le touche en vol. ---
    if (move.effect?.fly) {
        if (attacker.chargingMove === (slot?.moveId ?? move.id)) {
            attacker.chargingMove = undefined
            attacker.semiInvuln = undefined
            events.push({ kind: "message", text: `${displayName(attacker)} fond depuis le ciel !` })
            dealMoveDamage(state, side, move, rng, events)
            return
        }
        attacker.chargingMove = slot?.moveId ?? move.id
        attacker.semiInvuln = true
        events.push({ kind: "message", text: `${displayName(attacker)} s'envole haut dans le ciel !` })
        return
    }

    // --- ESSAIM VORACE : lancer un AUTRE move brise la frénésie (le compteur d'essaim retombe à 0). ---
    if (!move.effect?.escalatingDrain) attacker.swarmStacks = 0

    // --- MITRA-POING (Focus Punch) : charge 1 tour SANS dégât (vulnérable), casse si l'attaquant est touché. ---
    //     Réutilise le verrou `chargingMove` (comme twoTurn/Tunnel) → le joueur libère automatiquement au tour 2.
    if (move.effect?.focusCharge) {
        if (attacker.chargingMove === (slot?.moveId ?? move.id)) {
            attacker.chargingMove = undefined
            attacker.focusing = undefined
            if (attacker.focusBroken) { // touché pendant la charge → déconcentré, l'attaque échoue
                attacker.focusBroken = undefined
                events.push({ kind: "message", text: `${displayName(attacker)} a été déconcentré : Mitra-Poing échoue !` })
                return
            }
            events.push({ kind: "message", text: `${displayName(attacker)} libère MITRA-POING !` })
            dealMoveDamage(state, side, { ...move, effect: undefined }, rng, events) // le gros coup (power du move), sans re-charger
            return
        }
        // PHASE 1 : concentration (aucun dégât) → vulnérable + verrouillé jusqu'au tour suivant.
        attacker.chargingMove = slot?.moveId ?? move.id
        attacker.focusing = true
        attacker.focusBroken = undefined
        events.push({ kind: "message", text: `${displayName(attacker)} concentre toute son énergie… il ne doit surtout pas être touché !` })
        return
    }

    // --- LANCE-SOLEIL (solarCharge) : PHASE 1 = absorbe la lumière, AUCUN dégât. Traitée AVANT l'accuracyCheck : une charge ne
    //     rate pas (comme la concentration de Mitra-Poing). Le rayon part au tour suivant (PHASE 2 : branche twoTurn ci-dessous). ---
    if (move.effect?.twoTurn && move.effect.solarCharge && attacker.chargingMove !== (slot?.moveId ?? move.id)) {
        attacker.chargingMove = slot?.moveId ?? move.id
        events.push({ kind: "message", text: `${displayName(attacker)} absorbe la lumière… le rayon partira au prochain tour !` })
        return
    }

    // --- Précision ---
    if (!accuracyCheck(move, attacker, defender, rng)) {
        attacker.swarmStacks = 0 // un raté brise aussi la frénésie de l'Essaim Vorace
        events.push({ kind: "message", text: `${displayName(attacker)} rate son attaque !` })
        return
    }

    // --- Move à 2 TOURS (charge → décharge), ex. Surtension de VOLTA ---
    if (move.effect?.twoTurn) {
        if (attacker.chargingMove === (slot?.moveId ?? move.id)) {
            // PHASE 2 : libération automatique — frappe foudroyante (power 100, coup normal). LANCE-SOLEIL : le rayon, au power du move.
            attacker.chargingMove = undefined
            const solar = !!move.effect.solarCharge
            events.push({ kind: "message", text: solar ? `${displayName(attacker)} libère son rayon solaire !` : `${displayName(attacker)} libère sa décharge !` })
            dealMoveDamage(state, side, { ...move, power: solar ? move.power : 100, effect: undefined }, rng, events)
            return
        }
        // PHASE 1 : décharge faible (power du move) + statChanges (ex. -2 Vitesse), puis on CHARGE.
        const r1 = dealMoveDamage(state, side, move, rng, events)
        if (r1.typeEff > 0 && active(defSide).currentHp > 0 && move.effect.statChanges) {
            for (const sc of move.effect.statChanges) {
                applyStatChange(state, sc.target === "self" ? side : other(side), sc.stat, sc.stages, events)
            }
        }
        attacker.chargingMove = slot?.moveId ?? move.id
        events.push({ kind: "message", text: `${displayName(attacker)} accumule une surtension… elle se libèrera au prochain tour !` })
        return
    }

    // --- DÉGÂTS FIXES (ex. Draco-Rage, Gen 1) : inflige TOUJOURS N PV, indépendamment des stats,
    //     du STAB et du multiplicateur de type. Respecte uniquement l'IMMUNITÉ de type (×0). ---
    if (move.effect?.fixedDamage || move.effect?.fixedDamageLevel) {
        const eff = typeEffectiveness(move.type, speciesOf(defender).types)
        if (eff === 0) {
            events.push({ kind: "message", text: "Ça n'affecte pas l'adversaire…" })
            return
        }
        // Frappe Atlas : dégâts = niveau du lanceur ; sinon dégâts fixes constants (Draco-Rage).
        const amount = move.effect.fixedDamageLevel ? attacker.level : (move.effect.fixedDamage ?? 0)
        const dmg = Math.min(amount, active(defSide).currentHp)
        applyDamage(state, other(side), amount, events)
        events.push({ kind: "message", text: `${displayName(defender)} encaisse ${dmg} PV de dégâts fixes !` })
        return
    }

    // Gen 1 : un move sans puissance est un move de STATUT (effet pur).
    if (move.power <= 0) {
        // BRUME SPORALE (façon Buée Noire) : réinitialise TOUS les changements de stats des 2 camps.
        if (move.effect?.resetStats) {
            active(state.player).stages = neutralStages()
            active(state.enemy).stages = neutralStages()
            events.push({ kind: "message", text: `Un voile de spores dissipe tous les changements de stats !` })
            return
        }
        // AROMATHÉRAPIE (façon Glas de Soin) : soigne les statuts majeurs de TOUTE l'équipe du lanceur (banc compris).
        if (move.effect?.healTeamStatus) {
            const activeHadStatus = active(state[side]).status !== "NONE" // seul le badge de l'ACTIF est affiché
            let cured = 0
            for (const m of state[side].team) {
                if (m.status !== "NONE") { m.status = "NONE"; m.statusCounter = 0; cured++ }
            }
            if (activeHadStatus) events.push({ kind: "status", side, status: "NONE" }) // retire le badge de l'actif soigné
            events.push({ kind: "message", text: cured > 0 ? `Un parfum apaisant dissipe les altérations de toute l'équipe !` : `Un parfum apaisant se répand… mais personne n'était affecté.` })
            return
        }
        applyStatusMove(state, side, move, events, rng)
        return
    }

    // --- VOL D'ÉCLAT (Wistree) : AVANT les dégâts, siphonne les boosts POSITIFS de la cible vers l'attaquant. ---
    if (move.effect?.stealBoosts) {
        let any = false
        for (const k of Object.keys(defender.stages) as (keyof typeof defender.stages)[]) {
            if (defender.stages[k] > 0) { attacker.stages[k] = clampStage(attacker.stages[k] + defender.stages[k]); defender.stages[k] = 0; any = true }
        }
        if (any) events.push({ kind: "message", text: `${displayName(attacker)} SIPHONNE les gains de ${displayName(defender)} !` })
    }

    // --- Capacité offensive (gère multi-hit) ---
    let hits = move.effect?.multiHit ? rng.int(move.effect.multiHit[0], move.effect.multiHit[1]) : 1
    // TALENT Frappe répétée : +5 % de chance d'un coup SUPPLÉMENTAIRE sur les attaques multi-coups.
    const mhBonus = talentEffect(active(state[side]))?.multiHitBonus
    if (move.effect?.multiHit && mhBonus && rng.chance(mhBonus)) hits += 1
    let landed = 0
    let lastEff = 1
    for (let h = 0; h < hits; h++) {
        if (active(defSide).currentHp <= 0) break
        const res = dealMoveDamage(state, side, move, rng, events)
        lastEff = res.typeEff
        if (res.dealt > 0 || res.typeEff > 0) landed++
        // GEL : une attaque de type FEU qui touche DÉGÈLE la cible (façon Gen 1).
        if (move.type === "FEU" && res.dealt > 0 && active(defSide).status === "FREEZE") {
            active(defSide).status = "NONE"
            active(defSide).statusCounter = 0
            events.push({ kind: "message", text: `${displayName(active(defSide))} est dégelé par la chaleur !` })
            events.push({ kind: "status", side: other(side), status: "NONE" }) // dégel par le FEU : badge FREEZE retiré (défenseur)
        }
        // Drain / recul basés sur les dégâts de CE coup.
        if (move.effect?.drainPct && res.dealt > 0) {
            // ESSAIM VORACE : drain CROISSANT (20 + 10×coups consécutifs, plafond 70%) piloté par swarmStacks.
            let pct = move.effect.drainPct
            if (move.effect.escalatingDrain) {
                pct = Math.min(70, 20 + (attacker.swarmStacks ?? 0) * 10)
                attacker.swarmStacks = Math.min((attacker.swarmStacks ?? 0) + 1, 5)
            }
            const heal = Math.max(1, Math.floor((res.dealt * pct) / 100))
            applyHeal(state, side, heal, events)
            events.push({ kind: "message", text: `${displayName(attacker)} récupère de l'énergie !` })
        }
        if (move.effect?.recoilPct && res.dealt > 0) {
            // TALENT Endurant : recul ×0.75 (−¼).
            const recoilMult = talentEffect(attacker)?.recoilMult ?? 1
            const recoil = Math.max(1, Math.floor((res.dealt * move.effect.recoilPct / 100) * recoilMult))
            applyDamage(state, side, recoil, events)
            events.push({ kind: "message", text: `${displayName(attacker)} est blessé par le contrecoup !` })
        }
    }
    // KAMIKAZE (ex. « Détonation » de Bouh) : après les dégâts, l'attaquant ne garde QU'1 PV (au lieu
    // de s'auto-K.O. comme une vraie Destruction) → il reste "systématiquement à 1 PV", prêt à capturer.
    if (move.effect?.selfHpToOne && landed > 0) {
        const self = active(state[side])
        if (self.currentHp > 1) {
            self.currentHp = 1
            events.push({ kind: "hp", side, hp: 1, max: maxHpOf(self) })
            events.push({ kind: "message", text: `${displayName(self)} se disloque dans la déflagration… il ne lui reste qu'1 PV !` })
        }
    }

    if (lastEff === 0) {
        events.push({ kind: "message", text: "Ça n'affecte pas l'adversaire…" })
        return
    }
    if (hits > 1 && landed > 0) {
        events.push({ kind: "message", text: `Touché ${landed} fois !` })
    }

    // --- Effet secondaire (proba) sur capacité offensive ---
    // On appelle TOUJOURS (même si la cible est tombée K.O.) : maybeApplySecondary saute les effets qui VISENT la
    //   cible morte, mais applique quand même les AUTO-BUFFS du lanceur (statChanges self) → un coup fatal ne fait
    //   plus perdre son propre boost (Éveil Divin/Faille Sismique/Œil du Cyclone/Poing Météore… snowball standard).
    if (move.effect) {
        maybeApplySecondary(state, side, move, events, rng)
    }
}

interface DamageOutcome { dealt: number; typeEff: number }

/** Puissance croissante à BAS PV (façon Reversal) — pour « Patience » (Karmaki). Délègue à lowHpPowerFrac
 *  (combatCostConfig = SOURCE UNIQUE de la courbe) → dégâts et coût en reps toujours sur la même table. */
function lowHpPower(currentHp: number, maxHp: number): number {
    return lowHpPowerFrac(currentHp / Math.max(1, maxHp))
}

function dealMoveDamage(state: BattleState, side: SideId, move: MoveData, rng: Rng, events: BattleEvent[]): DamageOutcome {
    const attacker = active(state[side])
    const defender = active(state[other(side)])
    const atkSpecies = speciesOf(attacker)
    const defSpecies = speciesOf(defender)

    const rawStats = fullStats(attacker, atkSpecies)
    const rawDefStats = fullStats(defender, defSpecies)
    // TYPE & CATÉGORIE EFFECTIFS. Défaut : ceux du move (Gen 1 : catégorie par TYPE). STAB ADAPTATIF
    // (CT « Apothéose ») : le type devient un type du Daemon ALIGNÉ sur sa MEILLEURE stat offensive, et la
    // catégorie SUIT cette stat → toujours STAB, frappant avec la bonne stat (ex. Feu mais PHYSIQUE).
    let effType = move.type
    let isPhysical = moveCategoryOf(move) === "PHYSICAL"
    // FUSION — TRANSMUTATION : une fusion à type FORCÉ convertit dans sa propre essence la 1re attaque offensive
    //   héritée de chaque parent (cf. moveTypeOverride). Seul le TYPE change → STAB + table des types ; la
    //   CATÉGORIE reste celle du move d'origine, pour ne pas basculer un rayon spécial sur l'Attaque physique.
    const transmuted = attacker.moveTypeOverride?.[move.id]
    if (transmuted) effType = transmuted
    if (move.effect?.adaptiveStab) {
        // ARTISANE (Sartay, 18/11/2026) : la catégorie se décide sur les stats SANS l'effet des pièces de CE tour (copie aux
        //   drapeaux éteints) — sinon un tirage d'Attaque ou de Spécial faisait basculer la frappe d'une défense adverse à
        //   l'autre d'un tour à l'autre. La pièce active s'applique ensuite normalement à la stat retenue (rawStats).
        const calm = attacker.sigActive || attacker.sigActive2
            ? fullStats({ ...attacker, sigActive: false, sigActive2: false }, atkSpecies)
            : rawStats
        const adapted = resolveAdaptiveStab(atkSpecies.types, calm.atk, calm.spc)
        effType = adapted.type
        isPhysical = adapted.isPhysical
    }
    // LUTTE (Charge Désespérée) = TYPELESS : ignore la table des types (jamais ×0/immunité) → un joueur À SEC
    // peut TOUJOURS conclure un combat, même face à un Spectre (fini le soft-lock « Normal ×0 vs Spectre »
    // + adversaire qui ne fait que soigner/endormir = combat infini).
    // TRANSCENDANCE : efficacité SUR-MESURE (produit sur les types du défenseur) → remplace la table Gen 1.
    const eff = move.id === STRUGGLE_MOVE_ID
        ? 1
        : move.effect?.effectivenessOverride
            ? defSpecies.types.reduce((m, t) => m * (move.effect!.effectivenessOverride![t] ?? 1), 1)
            : typeEffectiveness(effType, defSpecies.types)
    if (eff === 0) return { dealt: 0, typeEff: 0 }
    const atk = isPhysical
        ? effectiveStat(rawStats.atk, "atk", attacker.stages.atk, attacker.status)
        : effectiveStat(rawStats.spc, "spc", attacker.stages.spc, attacker.status)
    const def = isPhysical
        ? effectiveStat(rawDefStats.def, "def", defender.stages.def, "NONE")
        // FUSION : un fusionné porte frozenSpd = SpD (défense spé séparée) ; sinon spc → Gen-1 inchangé.
        : effectiveStat(defender.frozenSpd ?? rawDefStats.spc, "spc", defender.stages.spc, "NONE")

    // Crit Gen 1 : probabilité liée à la Vitesse de base de l'attaquant.
    const critOverride = move.effect?.critChanceForSpecies?.[attacker.speciesId]
    // Lentilscope (objet) OU talent Coup du sort : booste le taux de crit (façon high-crit).
    const scopeLens = !!heldEffect(attacker)?.critStage || !!talentEffect(attacker)?.critStage
    const antiCrit = talentEffect(defender)?.incomingCritMult ?? 1 // talent Sang-froid tactique : −5 % de crit subi
    let isCrit = critOverride !== undefined
        ? rng.next() < critOverride
        : rng.next() < critProbabilityGen1(atkSpecies.baseStats.spe, move.effect?.highCrit || scopeLens) * antiCrit
    // BÉNÉDICTION barman (potion "triple prix", SOLO) : crit GARANTI au prochain coup, puis consommé.
    // Le tirage RNG ci-dessus est conservé (déterminisme intact) ; on ne fait que forcer le résultat.
    if (attacker.nextCritGuaranteed) { isCrit = true; attacker.nextCritGuaranteed = false }
    // TALENT Cuirasse mentale : le 1er coup porté du combat est un critique GARANTI, puis consommé.
    if (talentEffect(attacker)?.guaranteedCritOnce && !attacker.talentCritUsed) { isCrit = true; attacker.talentCritUsed = true }
    const stab = move.effect?.noStab ? false : hasStab(effType, atkSpecies.types) // TRANSCENDANCE : jamais STAB
    // OBJET TENU + TALENT : boost de type / réduction phys / bonus conditionnels (STAB, low-HP, super-eff, type principal, crit).
    const tOutCtx = { stab, typeEff: eff, isCrit, moveType: effType, mainType: atkSpecies.types[0], targetHpFrac: defender.currentHp / Math.max(1, maxHpOf(defender)) }
    const itemMult = heldOutgoingDmgMult(attacker, effType) * heldIncomingDmgMult(defender, isPhysical)
        * talentOutgoingDmgMult(attacker, tOutCtx) * talentIncomingDmgMult(defender, { typeEff: eff, isPhysical })
    // PATIENCE (Karmaki) : puissance dynamique liée aux PV manquants de l'attaquant (substituée à move.power).
    const effPower = move.effect?.dynamicPower === "lowHp" ? lowHpPower(attacker.currentHp, maxHpOf(attacker)) : move.power
    const result = computeDamage({
        level: attacker.level,
        power: effPower,
        attack: atk,
        defense: def,
        stab,
        typeEff: eff,
        isCrit,
        // TALENT Fine lame : plancher du facteur aléatoire relevé (dégâts plus réguliers). RNG consommé à l'identique.
        randomFactor: Math.max(talentEffect(attacker)?.minRandom ?? 0, rng.damageFactor()),
        itemMult,
    })

    // OBJET TENU — Bandeau (Focus Band) : depuis PV PLEINS, X % de survivre à 1 PV à un coup fatal.
    let dealt = result.damage
    // CRISTALLISATION (CT clan Roche) : si le défenseur a posé sa carapace de cristal, la PROCHAINE attaque de
    //   dégâts est ABSORBÉE et convertie en SOIN (du montant qu'elle aurait infligé), puis le bouclier est consommé.
    //   Aucun dégât → pas de drain/recul pour l'attaquant. L'effet secondaire (statut) est quand même appliqué ensuite.
    if (defender.volatiles.CRYSTAL) {
        delete defender.volatiles.CRYSTAL
        if (dealt > 0) {
            applyHeal(state, other(side), dealt, events)
            events.push({ kind: "message", text: `La carapace de cristal de ${displayName(defender)} absorbe l'attaque et la mue en soin !` })
        }
        return { dealt: 0, typeEff: eff }
    }
    const defHeld = heldEffect(defender)
    // Bandeau (objet) OU talent Instinct de survie : % de survivre à 1 PV depuis PV pleins.
    // 🦎 + CARAPACE FOSSILE des géckos (cf. data/geckoTrait) : toujours à l'état sauvage, 1 fois sur 10 sinon.
    const geckoPct = geckoSurvivePct(defender.speciesId, state.isWild && other(side) === "enemy")
    const survivePct = (defHeld?.survive1hpPct ?? 0) + (talentEffect(defender)?.survive1hpPct ?? 0) + geckoPct
    if (survivePct > 0 && dealt >= defender.currentHp && defender.currentHp === maxHpOf(defender)
        && rng.next() < survivePct / 100) {
        dealt = Math.max(1, defender.currentHp - 1)
        events.push({ kind: "message", text: defHeld?.survive1hpPct ? `${displayName(defender)} se raccroche à 1 PV grâce à son ${defHeld.name} !`
            : geckoPct > 0 ? `${displayName(defender)} s'arc-boute sur sa carapace fossile et tient à 1 PV !`
            : `${displayName(defender)} s'accroche à 1 PV !` })
    }
    applyDamage(state, other(side), dealt, events)
    // GÉNÉRIQUE DE DÉFAITE (Ligue de Fusion) : mémorise sur le défenseur le DERNIER coup encaissé (attaque + auteur).
    //   Écrasé à chaque coup → au KO, c'est bien l'attaque FATALE. Lu par finishBattle pour lister comment chaque fusion tombe.
    if (dealt > 0) (defender as { __lastHitBy?: { move: string; by: string } }).__lastHitBy = { move: move.name, by: displayName(attacker) }
    // Record À VIE de l'attaquant (flavor affiché dans la fiche, persisté).
    if (dealt > (attacker.bestDmg ?? 0)) { attacker.bestDmg = dealt; attacker.bestDmgMove = move.name }
    // Record de CE COMBAT uniquement (runtime, repart de 0 à chaque combat) → débrief GOAT.
    if (dealt > (attacker.battleBestDmg ?? 0)) { attacker.battleBestDmg = dealt; attacker.battleBestDmgMove = move.name }
    // DÉFI CT (labo) : cumule les dégâts infligés PAR LE JOUEUR, par type d'attaque (PvE solo uniquement).
    // Placé APRÈS applyDamage → aucun RNG consommé ensuite (isCrit/randomFactor tirés avant) → déterminisme intact.
    if (!state.pvp && side === "player" && dealt > 0) {
        if (!state.dmgByType) state.dmgByType = {}
        state.dmgByType[effType] = (state.dmgByType[effType] ?? 0) + dealt // effType : prend en compte le STAB adaptatif
    }
    // PvP : cumule les dégâts par ATTAQUANT (speciesId), par camp → top-5 « plus gros dégâts » de la réputation.
    //   Placé APRÈS applyDamage (aucun RNG consommé ensuite) et hors battleChecksum → déterminisme/anti-désync intacts.
    if (state.pvp && dealt > 0) {
        if (!state.dmgByAttacker) state.dmgByAttacker = { player: {}, enemy: {} }
        const rec = state.dmgByAttacker[side]
        rec[attacker.speciesId] = (rec[attacker.speciesId] ?? 0) + dealt
    }
    // Grelot Coque (objet) OU talent Sangsue : soigne l'attaquant d'une fraction des dégâts infligés.
    const atkHeld = heldEffect(attacker)
    const drainFrac = atkHeld?.drainDealtFrac ?? talentEffect(attacker)?.drainDealtFrac
    if (drainFrac && dealt > 0 && attacker.currentHp > 0) {
        applyHeal(state, side, Math.max(1, Math.floor(dealt / drainFrac)), events)
        events.push({ kind: "message", text: atkHeld?.drainDealtFrac ? `${displayName(attacker)} draine des PV grâce à ${atkHeld.name} !` : `${displayName(attacker)} draine des PV à l'ennemi !` })
    }
    // Roche Royale (objet) + talent Regard perçant : % d'apeurer la cible (flinch), atténué par le talent Corps sain.
    const flinchPct = ((atkHeld?.flinchPct ?? 0) + (talentEffect(attacker)?.flinchOut ?? 0)) * (talentEffect(defender)?.flinchResistMult ?? 1)
    if (flinchPct > 0 && dealt > 0 && defender.currentHp > 0 && rng.next() < flinchPct / 100) {
        defender.volatiles.FLINCH = 1
        events.push({ kind: "message", text: `${displayName(defender)} hésite, intimidé !` })
    }
    if (isCrit) events.push({ kind: "message", text: "Coup critique !" })
    const effMsg = effectivenessMessage(eff)
    if (effMsg) events.push({ kind: "message", text: effMsg })

    return { dealt, typeEff: eff }
}

// ============================================================
// Capacités de statut (buff/debuff/soin/statut/volatil)
// ============================================================

function applyStatusMove(state: BattleState, side: SideId, move: MoveData, events: BattleEvent[], rng: Rng) {
    const fx = move.effect
    if (!fx) {
        events.push({ kind: "message", text: "Mais rien ne se passe…" })
        return
    }
    const selfMon = active(state[side])
    const foeMon = active(state[other(side)])

    // 🩹 PLAFOND DE RÉGÉNÉRATION (cf. data/healCap) : un Daemon de DRESSEUR ne se soigne que 3 fois par combat.
    //   Au-delà, trois attaques à 10 PP rendaient un combat de dresseur inépuisable, et comme on ne fuit pas un
    //   dresseur, le joueur s'y retrouvait enfermé une fois son énergie à sec. Le joueur, lui, n'est pas plafonné.
    let healBlocked = false
    if (fx.healPct) {
        const capped = healCapApplies(side, state.pvp)
        if (!healAllowed(selfMon.healsUsed, capped)) {
            healBlocked = true
            events.push({ kind: "message", text: `${displayName(selfMon)} est à bout de forces : il n'arrive plus à récupérer !` })
        } else {
            if (capped) selfMon.healsUsed = (selfMon.healsUsed ?? 0) + 1
            const heal = Math.floor((maxHpOf(selfMon) * fx.healPct) / 100)
            applyHeal(state, side, heal, events)
            events.push({ kind: "message", text: `${displayName(selfMon)} récupère des PV !` })
        }
    }
    // Soin refusé → REPOS ne doit pas endormir pour rien : l'attaque échoue en entier.
    if (fx.restSleep && !healBlocked) {
        // REPOS : le LANCEUR s'endort volontairement pour EXACTEMENT 1 tour (compteur 2 → rate 1 tour,
        // se réveille et agit au tour suivant). Écrase tout statut existant (on « dort » son mal).
        selfMon.status = "SLEEP"
        selfMon.statusCounter = 2
        events.push({ kind: "status", side, status: "SLEEP" })
        events.push({ kind: "message", text: `${displayName(selfMon)} s'endort profondément pour récupérer !` })
    }
    if (fx.statChanges) {
        for (const sc of fx.statChanges) {
            const tgtSide: SideId = sc.target === "self" ? side : other(side)
            applyStatChange(state, tgtSide, sc.stat, sc.stages, events)
        }
    }
    if (fx.inflictStatus) {
        tryInflictStatus(state, other(side), fx.inflictStatus, events, rng)
    }
    if (fx.inflictVolatile) {
        applyVolatile(foeMon, fx.inflictVolatile, rng, events, foeMon)
    }
    if (fx.selfVolatile) {
        // CRISTALLISATION : volatile posé sur le LANCEUR (persiste jusqu'à la prochaine attaque de dégâts encaissée).
        selfMon.volatiles[fx.selfVolatile] = 1
        events.push({ kind: "message", text: `${displayName(selfMon)} s'enveloppe d'une carapace de cristal scintillante !` })
    }
}

function maybeApplySecondary(state: BattleState, side: SideId, move: MoveData, events: BattleEvent[], rng: Rng) {
    const fx = move.effect!
    // TALENTS : Chanceux/Toxine tenace (+5 % chance, attaquant) ; Nerfs d'acier (−5 % si ça inflige un statut, défenseur).
    let chance = (fx.chance ?? 100) * (talentEffect(active(state[side]))?.statusChanceMult ?? 1)
    if (fx.inflictStatus) chance *= talentEffect(active(state[other(side)]))?.statusResistMult ?? 1
    if (!rng.chance(chance)) return
    // La cible peut être K.O. (coup fatal) : les effets qui la VISENT (statut/débuff/apeurement/volatile) sont alors
    //   sans objet → sautés. Les AUTO-BUFFS du lanceur (statChanges target:"self") s'appliquent TOUJOURS (snowball).
    const foeAlive = active(state[other(side)]).currentHp > 0
    if (fx.oneOf && fx.oneOf.length > 0) {
        // IMPACT (clan Combat) : UN SEUL effet tiré AU HASARD (équiprobable) parmi la liste — apeurer / paralyser / Atq +1.
        const pick = fx.oneOf[rng.int(0, fx.oneOf.length - 1)]
        if (pick.inflictStatus && foeAlive) tryInflictStatus(state, other(side), pick.inflictStatus, events, rng)
        if (pick.flinch && foeAlive) active(state[other(side)]).volatiles.FLINCH = 1
        if (pick.statChanges) for (const sc of pick.statChanges) { if (sc.target === "self" || foeAlive) applyStatChange(state, sc.target === "self" ? side : other(side), sc.stat, sc.stages, events) }
        return
    }
    if (fx.inflictStatus && foeAlive) tryInflictStatus(state, other(side), fx.inflictStatus, events, rng)
    if (fx.inflictVolatile && foeAlive) applyVolatile(active(state[other(side)]), fx.inflictVolatile, rng, events, active(state[other(side)]))
    if (fx.statChanges) {
        for (const sc of fx.statChanges) {
            const tgtSide: SideId = sc.target === "self" ? side : other(side)
            if (sc.target === "self" || foeAlive) applyStatChange(state, tgtSide, sc.stat, sc.stages, events) // auto-buff : même sur KO
        }
    }
    if (fx.randomStatDrop && fx.randomStatDrop.length > 0 && foeAlive) {
        // DÉBUFF ALÉATOIRE : une seule stat de la cible, tirée au hasard dans la liste, baissée d'1 cran.
        const stat = fx.randomStatDrop[rng.int(0, fx.randomStatDrop.length - 1)]
        applyStatChange(state, other(side), stat, -1, events)
    }
    if (fx.flinch && foeAlive) {
        const foe = active(state[other(side)])
        foe.volatiles.FLINCH = 1
    }
}

function tryInflictStatus(state: BattleState, targetSide: SideId, status: Exclude<MajorStatus, "NONE">, events: BattleEvent[], rng: Rng) {
    const mon = active(state[targetSide])
    if (!Status.canInflictStatus(mon.status, status, speciesOf(mon).types)) return
    mon.status = status
    mon.statusCounter = Status.initialStatusCounter(status, rng)
    events.push({ kind: "status", side: targetSide, status })
    events.push({ kind: "message", text: Status.statusApplyMessage(status, displayName(mon)) })
    // BAIE PURE : neutralise immédiatement le statut qu'on vient d'infliger, puis se consomme.
    const cure = heldEffect(mon)
    if (cure?.berryCureStatus) {
        mon.status = "NONE"; mon.statusCounter = 0
        const eaten = consumeHeldConsumable(mon, "cure") ?? cure // bon slot (fusionné à 2 objets)
        events.push({ kind: "status", side: targetSide, status: "NONE" }) // baie neutralise le statut à peine infligé : le badge repart aussitôt
        events.push({ kind: "message", text: `🍒 ${displayName(mon)} a mangé sa ${eaten.name} : statut neutralisé !` })
    }
}

function applyVolatile(mon: BattleMon, vol: NonNullable<MoveData["effect"]>["inflictVolatile"], rng: Rng, events: BattleEvent[], named: BattleMon) {
    if (!vol) return
    if (vol === "CONFUSION") {
        if (mon.volatiles.CONFUSION) return
        // Compteur 2-5 → 1 à 4 tours EFFECTIFS de confusion (décrément-puis-soin au dernier), façon Gen 1.
        mon.volatiles.CONFUSION = rng.int(2, 5)
        events.push({ kind: "message", text: `${displayName(named)} est confus !` })
    } else if (vol === "SEEDED") {
        if (mon.volatiles.SEEDED) return
        mon.volatiles.SEEDED = 1
        events.push({ kind: "message", text: `${displayName(named)} est infecté par des graines !` })
    } else if (vol === "OSMOSED") {
        if (mon.volatiles.OSMOSED) return
        mon.volatiles.OSMOSED = 1
        events.push({ kind: "message", text: `${displayName(named)} est enveloppé d'une pellicule d'eau parasite !` })
    } else {
        mon.volatiles[vol] = 1
    }
}

function applyStatChange(state: BattleState, side: SideId, stat: StageKey, delta: number, events: BattleEvent[]) {
    const mon = active(state[side])
    const tal = talentEffect(mon)
    if (delta < 0 && mon.stages[stat] > -6) {
        // OBJET TENU — Herbe Blanche : annule la prochaine BAISSE de stat réelle, puis se consomme.
        if (heldEffect(mon)?.negateStatDrop) {
            consumeHeldConsumable(mon, "negate") // bon slot (fusionné à 2 objets)
            events.push({ kind: "message", text: `${displayName(mon)} : l'Herbe Blanche annule la baisse de ${labelStat(stat)} !` })
            return
        }
        // TALENT Volonté de fer : annule la 1re baisse de stat du combat (one-shot, façon Herbe Blanche).
        if (tal?.negateStatDrop && !mon.talentStatGuardUsed) {
            mon.talentStatGuardUsed = true
            events.push({ kind: "message", text: `${displayName(mon)} : sa Volonté de fer annule la baisse de ${labelStat(stat)} !` })
            return
        }
    }
    const before = mon.stages[stat]
    mon.stages[stat] = clampStage(before + delta)
    const real = mon.stages[stat] - before
    if (real === 0) {
        events.push({ kind: "message", text: `${displayName(mon)} : sa stat ne change plus.` })
        return
    }
    const up = delta > 0
    events.push({ kind: "message", text: `${displayName(mon)} : ${labelStat(stat)} ${up ? "augmente" : "baisse"}${Math.abs(real) >= 2 ? " beaucoup" : ""} !` })
}

// ============================================================
// Pré-checks de statut (le mon peut-il agir ?)
// ============================================================

function canAct(mon: BattleMon, side: SideId, events: BattleEvent[], rng: Rng): boolean {
    if (mon.volatiles.FLINCH) {
        delete mon.volatiles.FLINCH
        events.push({ kind: "message", text: `${displayName(mon)} a peur et ne peut pas agir !` })
        return false
    }
    if (mon.status === "SLEEP") {
        mon.statusCounter -= 1
        if (mon.statusCounter <= 0) {
            mon.status = "NONE"
            events.push({ kind: "message", text: `${displayName(mon)} se réveille !` })
            events.push({ kind: "status", side, status: "NONE" }) // RÉVEIL : le badge SLEEP disparaît MAINTENANT (avant l'attaque) → fini le « j'attaque en dormant »
            return true
        }
        events.push({ kind: "message", text: `${displayName(mon)} dort profondément.` })
        return false
    }
    if (mon.status === "FREEZE") {
        // Proba de RESTER gelé DÉCROISSANTE : 100% (1er tour) → 90 → 80 … → 20% (plancher). Le compteur =
        // nb de tours déjà gelé. (Une attaque de type FEU qui touche DÉGÈLE aussi, cf. dealMoveDamage.)
        const stayFrozen = Status.freezeStayFrozen(mon.statusCounter, rng)
        mon.statusCounter += 1
        if (!stayFrozen) {
            mon.status = "NONE"
            events.push({ kind: "message", text: `${displayName(mon)} dégèle !` })
            events.push({ kind: "status", side, status: "NONE" }) // DÉGEL : le badge FREEZE disparaît ici (avant d'agir)
            return true
        }
        events.push({ kind: "message", text: `${displayName(mon)} est gelé !` })
        return false
    }
    if (mon.status === "PARALYSIS" && Status.paralysisSkips(rng)) {
        events.push({ kind: "message", text: `${displayName(mon)} est paralysé ! Il ne peut pas bouger !` })
        return false
    }
    return true
}

// ============================================================
// Fin de tour : résiduels
// ============================================================

function endOfTurn(state: BattleState, events: BattleEvent[], rng: Rng) {
    void rng
    const order: SideId[] = effectiveSpeed(active(state.player)) >= effectiveSpeed(active(state.enemy))
        ? ["player", "enemy"]
        : ["enemy", "player"]
    for (const side of order) {
        const mon = active(state[side])
        if (mon.currentHp <= 0) continue
        // Statut résiduel
        const res = Status.residualDamage(mon.status, maxHpOf(mon), displayName(mon), mon.statusCounter)
        if (res.damage > 0) {
            if (res.message) events.push({ kind: "message", text: res.message }) // ANNONCE le statut AVANT les dégâts (ordre naturel : « X souffre du poison » PUIS la barre de PV baisse)
            applyDamage(state, side, res.damage, events, /*breaksFocus*/ false)
            if (mon.status === "TOXIC") mon.statusCounter += 1
        }
        // Vampigraine (SEEDED) : draine vers l'adversaire
        if (mon.volatiles.SEEDED && mon.currentHp > 0) {
            const drain = Math.max(1, Math.floor(maxHpOf(mon) / 8))
            applyDamage(state, side, drain, events, /*breaksFocus*/ false)
            applyHeal(state, other(side), drain, events)
            events.push({ kind: "message", text: `${displayName(mon)} est vidé de son énergie !` })
        }
        // Osmose (OSMOSED) : jumeau EAU de Vampigraine — la pellicule d'eau siphonne les PV vers l'adversaire.
        if (mon.volatiles.OSMOSED && mon.currentHp > 0) {
            const drain = Math.max(1, Math.floor(maxHpOf(mon) / 8))
            applyDamage(state, side, drain, events, /*breaksFocus*/ false)
            applyHeal(state, other(side), drain, events)
            events.push({ kind: "message", text: `L'eau parasite siphonne les PV de ${displayName(mon)} !` })
        }
        // Restes (objet) OU talent Cœur vaillant : régénère une fraction des PV max en fin de tour.
        const heldRegen = heldEffect(mon)
        const lefto = heldRegen?.leftoversFrac ?? talentEffect(mon)?.leftoversFrac
        if (lefto && mon.currentHp > 0 && mon.currentHp < maxHpOf(mon)) {
            applyHeal(state, side, Math.max(1, Math.floor(maxHpOf(mon) / lefto)), events)
            events.push({ kind: "message", text: heldRegen?.leftoversFrac ? `${displayName(mon)} récupère des PV grâce à ${heldRegen.name} !` : `${displayName(mon)} récupère un peu de PV.` })
        }
    }
    // 🌩️ RANCŒUR CÉLESTE : décompte APRÈS les résiduels (le poison ronge un Daemon disparu) ; à 0 → réapparition + soin total +
    //   sommeil. Aucun tirage tant qu'aucun effet ne se termine → combats sans Rancœur : flux RNG inchangé.
    for (const side of order) {
        const mon = active(state[side])
        if (mon.currentHp <= 0 || !isVanished(mon)) continue
        mon.vanishTurns = (mon.vanishTurns ?? 0) - 1
        if (mon.vanishTurns <= 0) endVanish(state, side, events, rng)
    }
}

// ============================================================
// PV : dégâts / soin (+ événements hp pour l'UI)
// ============================================================

function applyDamage(state: BattleState, side: SideId, amount: number, events: BattleEvent[], breaksFocus = true) {
    if (amount <= 0) return
    const mon = active(state[side])
    mon.currentHp = Math.max(0, mon.currentHp - amount)
    // MITRA-POING : être TOUCHÉ pendant la charge → déconcentré (ratera au tour 2). MAIS les résiduels de
    // fin de tour (brûlure/poison/toxik/Vampigraine) NE sont PAS « être touché » : ils ne cassent pas le focus
    // (sinon un lanceur empoisonné/brûlé raterait TOUJOURS son Mitra-Poing) → breaksFocus=false pour ces sources.
    if (breaksFocus && mon.focusing) mon.focusBroken = true
    events.push({ kind: "hp", side, hp: mon.currentHp, max: maxHpOf(mon) })
    triggerPinchBerry(state, side, events) // BAIE : soin/boost quand les PV passent bas (consommée)
}

// BAIE réactive « pinch » : quand le porteur (encore debout) tombe sous le seuil de PV → soin (⅓) OU +1 stat (¼),
// puis se consomme. Déterministe (aucun RNG) → identique en PvE et PvP. Le K.O. est géré par la Baie Phénix (checkFaints).
function triggerPinchBerry(state: BattleState, side: SideId, events: BattleEvent[]) {
    const mon = active(state[side])
    if (mon.currentHp <= 0) return
    const it = heldEffect(mon)
    if (!it) return
    const max = maxHpOf(mon)
    const trig = pinchBerry(it, mon.currentHp / max)
    if (!trig) return
    const eaten = consumeHeldConsumable(mon, "pinch") ?? it // consommée au déclenchement — dans le BON slot (fusionné à 2 objets)
    if (trig.kind === "heal") {
        applyHeal(state, side, Math.max(1, Math.floor(max * trig.frac)), events)
        events.push({ kind: "message", text: `🍒 ${displayName(mon)} a mangé sa ${eaten.name} et restaure ses PV !` })
    } else {
        mon.stages[trig.stat] = clampStage(mon.stages[trig.stat] + 1)
        events.push({ kind: "message", text: `🍒 ${displayName(mon)} a mangé sa ${eaten.name} : ça le galvanise !` })
    }
}

function applyHeal(state: BattleState, side: SideId, amount: number, events: BattleEvent[]) {
    if (amount <= 0) return
    const mon = active(state[side])
    // Un Daemon K.O. ne peut JAMAIS être soigné/ressuscité (drain Vampigraine, etc.).
    if (mon.currentHp <= 0) return
    const max = maxHpOf(mon)
    // Un soin ne fait JAMAIS BAISSER les PV (Sartay, 18/11/2026) : des PV au-dessus du maximum (pièce PV retirée, maximum
    //   qui baisse…) restent tels quels au lieu d'être ramenés au plafond par une Potion, un drain ou les Restes.
    mon.currentHp = Math.max(mon.currentHp, Math.min(max, mon.currentHp + amount))
    events.push({ kind: "hp", side, hp: mon.currentHp, max })
}

function confusionDamage(mon: BattleMon): number {
    const s = speciesOf(mon)
    const stats = fullStats(mon, s)
    const atk = effectiveStat(stats.atk, "atk", mon.stages.atk, mon.status)
    const def = effectiveStat(stats.def, "def", mon.stages.def, "NONE")
    // Attaque "type ???" puissance 40, sans STAB ni type ni crit.
    return computeDamage({ level: mon.level, power: 40, attack: atk, defense: def, stab: false, typeEff: 1, isCrit: false, randomFactor: 1 }).damage
}

// ============================================================
// Switch / KO / IA
// ============================================================

function doSwitch(state: BattleState, side: SideId, teamIndex: number, events: BattleEvent[]) {
    const s = state[side]
    if (teamIndex < 0 || teamIndex >= s.team.length) return
    if (s.team[teamIndex].currentHp <= 0) return
    if (teamIndex === s.activeIndex) return
    // Réinitialise stages/volatils du sortant. Une charge en cours (move 2 tours) est ANNULÉE
    // UNIQUEMENT pour le Daemon qui quitte le terrain (le lanceur) — pas pour l'adversaire.
    const out = s.team[s.activeIndex]
    out.stages = neutralStages()
    // La CONFUSION n'est PAS soignée par le changement (choix Sartay, ≠ Gen 1) → on la préserve.
    const keepConfusion = out.volatiles.CONFUSION
    out.volatiles = keepConfusion ? { CONFUSION: keepConfusion } : {}
    out.chargingMove = undefined
    out.semiInvuln = undefined // le sortant ressort du tunnel (annule une charge Tunnel en cours)
    out.vanishTurns = undefined // 🌩️ RANCŒUR CÉLESTE : le rappel met fin à l'effet, SANS soin (la série de l'ordinateur passe au Daemon entrant, plus bas)
    out.focusing = undefined; out.focusBroken = undefined // le switch annule aussi une charge Mitra-Poing
    out.swarmStacks = 0        // se retirer brise la frénésie de l'Essaim Vorace
    s.activeIndex = teamIndex
    const incoming = s.team[teamIndex]
    // 🌩️ RANCŒUR CÉLESTE — « l'ordi ne l'utilise jamais plus de 2 fois d'affilée » : la série est celle de l'ORDINATEUR (camp
    //   ennemi, hors PvP), pas d'un Daemon → elle passe au Daemon entrant (deux porteurs ne l'enchaînent pas à 3). Combat sans
    //   Rancœur Céleste : aucun des deux n'a de série → rien n'est écrit.
    if (side === "enemy" && !state.pvp && (out.vanishCastStreak || incoming.vanishCastStreak)) {
        incoming.vanishCastStreak = out.vanishCastStreak
        out.vanishCastStreak = undefined
    }
    // Le Daemon entrant a "participé" → il partagera l'XP des futurs K.O. (joueur uniquement).
    if (side === "player" && !state.participated.includes(incoming.uid)) {
        state.participated.push(incoming.uid)
    }
    events.push({ kind: "switchIn", side, name: displayName(incoming), teamIndex })
    events.push({ kind: "message", text: side === "player" ? `En avant, ${displayName(incoming)} !` : `L'adversaire envoie ${displayName(incoming)} !` })
    events.push({ kind: "hp", side, hp: incoming.currentHp, max: maxHpOf(incoming) })
    recordMatchup(state)
}

/** 🗡️ SURIN DU VOLEUR (objet tenu `entryStab`, cf. data/thief) : appelé UNIQUEMENT par createBattle (hors PvP) — le Daemon
 *  envoyé EN PREMIER du côté `side` entaille son vis-à-vis : autant de PV perdus que le niveau du porteur, plancher 1 PV
 *  (jamais de K.O. avant le premier coup : capture et XP restent possibles). Symétrique (le voleur porteur entaille aussi). */
function applyEntryStab(state: BattleState, side: SideId, events: BattleEvent[]) {
    const me = active(state[side])
    const foeSide: SideId = side === "player" ? "enemy" : "player"
    const foe = active(state[foeSide])
    if (!me || !foe || me.currentHp <= 0 || foe.currentHp <= 0) return
    if (!heldEffect(me)?.entryStab) return
    const dmg = Math.min(Math.max(1, Math.floor(me.level)), Math.max(0, foe.currentHp - 1))
    if (dmg <= 0) return
    foe.currentHp -= dmg
    events.push({ kind: "message", text: `🗡️ Le Surin du Voleur de ${displayName(me)} entaille ${displayName(foe)} : −${dmg} PV !` })
    events.push({ kind: "hp", side: foeSide, hp: foe.currentHp, max: maxHpOf(foe) })
}

/** Mémorise que le Daemon joueur actif a AFFRONTÉ l'ennemi actif (partage d'XP par ennemi). */
function recordMatchup(state: BattleState) {
    const e = active(state.enemy), p = active(state.player)
    if (!e || !p) return
    const set = (state.participants[e.uid] ??= [])
    if (!set.includes(p.uid)) set.push(p.uid)
}

function checkFaints(state: BattleState, events: BattleEvent[]) {
    for (const side of ["player", "enemy"] as SideId[]) {
        const s = state[side]
        const mon = active(s)
        if (mon.currentHp <= 0 && !(mon as any).__fainted) {
            // BAIE PHÉNIX : une seule fois, survit à 1 PV au lieu de tomber K.O.
            const rev = heldEffect(mon)
            if (rev?.berryRevive && !(mon as any).__phoenixUsed) {
                mon.currentHp = 1
                ;(mon as any).__phoenixUsed = true
                const eaten = consumeHeldConsumable(mon, "revive") ?? rev // bon slot (fusionné à 2 objets)
                // Le KO efface TOUT avant que la baie n'agisse (elle réanime APRÈS la chute) : le Daemon revient PROPRE
                //   — plus de statut (sommeil/toxik/brûlure…), boosts de stats remis à neutre, volatiles (confusion…) vidés.
                const hadStatus = mon.status !== "NONE"
                mon.status = "NONE"; mon.statusCounter = 0
                mon.stages = neutralStages()
                mon.volatiles = {}
                if (isVanished(mon)) { mon.vanishTurns = undefined; events.push({ kind: "vanish", side, hidden: false }) } // 🌩️ revient, sans soin
                events.push({ kind: "hp", side, hp: 1, max: maxHpOf(mon) })
                if (hadStatus) events.push({ kind: "status", side, status: "NONE" }) // retire le badge de statut à l'écran
                events.push({ kind: "message", text: `🔥 ${displayName(mon)} a mangé sa ${eaten.name} et refuse de tomber (survit à 1 PV) !` })
                continue
            }
            ;(mon as any).__fainted = true
            if (isVanished(mon)) { mon.vanishTurns = undefined; events.push({ kind: "vanish", side, hidden: false }) } // 🌩️ réapparaît AVANT la chute, sans soin
            events.push({ kind: "faint", side, name: displayName(mon) })
            events.push({ kind: "message", text: `${displayName(mon)} est K.O. !` })
            // PvP : le camp ADVERSE (celui dont l'actif vient de KO l'autre) gagne l'XP.
            // Solo : l'XP de CET ennemi est versée IMMÉDIATEMENT aux Daemons ayant combattu et
            // encore debout (par Pokémon, pas en fin de combat — cf. awardExp).
            if (state.pvp) awardExpPvp(state, other(side), events)
            else if (side === "enemy") awardExp(state, events)
        }
    }
    // Issue / changement forcé
    if (!hasAlive(state.enemy)) {
        state.phase = "ended"; state.outcome = "win"
        events.push({ kind: "end", outcome: "win" })
        return
    }
    // 📟 RENFORT MINITEL : le joueur n'a plus AUCUN Daemon debout MAIS il a « armé » l'appel ce combat et le renfort
    //   n'a pas encore servi → le 7e (pré-tiré, stashé sur l'état) DÉBARQUE au lieu de la défaite. Une seule fois.
    //   Il entre PLEINE VIE comme actif. (Placé APRÈS le check victoire ennemie → ne sauve que si l'ennemi tient encore.)
    if (!hasAlive(state.player) && state.minitelArmed && !state.minitelUsed && state.minitelReserve) {
        state.minitelUsed = true
        const reinforcement = toBattleMon(state.minitelReserve)
        state.minitelReserve = undefined
        const idx = state.player.team.length
        state.player.team.push(reinforcement)
        state.player.activeIndex = idx
        // ⚠️ On NE l'ajoute PAS à `participated` → il ne partage AUCUNE XP (awardExp ne crédite que les participants).
        //   Le renfort est EMPRUNTÉ : il ne gagne rien, ni à l'écran ni en save (il est de toute façon strippé du write-back).
        events.push({ kind: "message", text: `📟 DRRRING ! Tu passes un coup de MINITEL à ton PC…` })
        events.push({ kind: "minitel", name: displayName(reinforcement), teamIndex: idx })
        events.push({ kind: "switchIn", side: "player", name: displayName(reinforcement), teamIndex: idx })
        events.push({ kind: "hp", side: "player", hp: reinforcement.currentHp, max: maxHpOf(reinforcement) })
        events.push({ kind: "message", text: `🚐 ${displayName(reinforcement)} débarque en trombe pour te sauver la mise !` })
        // PAS de `return` : on RETOMBE dans la logique ci-dessous. Le joueur a de nouveau un actif vivant (le renfort)
        //   → le bloc défaite est sauté, mais si l'actif ENNEMI est AUSSI tombé ce tour (double-KO) son remplaçant est
        //   bien mis en file (sinon : actif ennemi mort + aucun envoi = tour adverse offert + double animation de KO).
    }
    if (!hasAlive(state.player)) {
        state.phase = "ended"; state.outcome = "lose"
        events.push({ kind: "end", outcome: "lose" })
        return
    }
    // ── Changement forcé après KO ──
    // PvP : les DEUX camps sont des JOUEURS → CHACUN choisit son remplaçant (jamais d'auto-switch :
    // c'était le bug "le suivant part tout seul" côté défié). On arme UN camp à la fois (player en
    // PREMIER = ordre fixe, déterministe sur les 2 clients) ; en DOUBLE-KO (les deux actifs tombés le
    // même tour) le 2e camp est RÉ-ARMÉ juste après le switch du 1er (cf. resolveTurnPvp, bloc forced
    // -> changements forcés SÉQUENTIELS). Le store ne gère qu'un forced à la fois → cette séquence
    // réutilise la machinerie existante sans risque de désync (doSwitch ne consomme aucun RNG).
    if (state.pvp) {
        if (active(state.player).currentHp <= 0) state.forcedSwitch = "player"
        else if (active(state.enemy).currentHp <= 0) state.forcedSwitch = "enemy"
        return
    }
    // SOLO / SAUVAGE — l'actif ennemi (IA) est K.O. et il lui reste des Daemons → il doit en envoyer un.
    if (active(state.enemy).currentHp <= 0 && !state.enemySendOut) {
        // IA INTELLIGENTE : le remplaçant = MEILLEUR matchup vs l'actif du joueur (encaisse + punit), pas « le
        // suivant dans la liste ». Corrige le ping-pong (on renvoyait un mauvais matchup qui re-switchait aussitôt).
        const enemyIdx = state.isWild ? firstAliveIndex(state.enemy) : chooseReplacementIndex(state.enemy.team, active(state.player), state.player.team)
        // COMBAT DE DRESSEUR — flow Game Boy : on N'envoie PAS le suivant tout de suite. On ANNONCE le
        // prochain Daemon adverse et on laisse le joueur décider de changer (fenêtre gérée en tête de
        // resolveTurn). EXCEPTION : si le joueur est LUI AUSSI K.O. (double KO), il devra de toute façon
        // changer → la fenêtre "rester/changer" n'a pas de sens, on enchaîne l'envoi (historique).
        // SAUVAGE : pas de fenêtre — auto-switch immédiat.
        if (!state.isWild && active(state.player).currentHp > 0 && enemyIdx >= 0) {
            state.enemySendOut = { teamIndex: enemyIdx }
            events.push({ kind: "message", text: `L'adversaire va envoyer ${displayName(state.enemy.team[enemyIdx])} !` })
        } else {
            doSwitch(state, "enemy", enemyIdx, events)
        }
    }
    // Le joueur doit choisir un remplaçant si son actif est K.O.
    if (active(state.player).currentHp <= 0) {
        state.forcedSwitch = "player"
    }
}

/** Délègue le choix de l'adversaire à l'IA (ai.ts) selon le niveau de difficulté. */
export function chooseEnemyAction(state: BattleState, rng: Rng): ResolvedAction {
    const self = active(state.enemy)
    const foe = active(state.player)
    // VERROU DE CHARGE (move à 2 tours) : prioritaire sur tout → l'ennemi libère sa décharge.
    if (self.chargingMove) {
        const ci = self.moves.findIndex((m) => m.moveId === self.chargingMove)
        if (ci >= 0) return { side: "enemy", kind: "move", moveIndex: ci }
        self.chargingMove = undefined; self.semiInvuln = undefined; self.focusing = undefined; self.focusBroken = undefined // sécurité : move perdu → on déverrouille
    }
    // OPENING SCRIPTÉ (boss) : l'attaque imposée passe AVANT l'IA et le budget d'énergie
    // ("quoi qu'il arrive"). Consommée une par une, uniquement quand ce Daemon est actif.
    if (self.openingMoves && self.openingMoves.length > 0) {
        const forced = self.openingMoves.shift()!
        const idx = self.moves.findIndex((m) => m.moveId === forced)
        // 🌩️ RANCŒUR CÉLESTE : même scriptée, jamais une 3e fois d'affilée (ni disparu, ni soins épuisés) → l'entrée est
        //   consommée et l'IA décide ce tour.
        const barred = idx >= 0 && isVanishMove(getMove(forced)) && !aiMayCastVanish(self, healAllowed(self.healsUsed, healCapApplies("enemy", state.pvp)))
        if (idx >= 0 && !barred) return { side: "enemy", kind: "move", moveIndex: idx }
        // Sécurité : move non connu → entrée retirée, on enchaîne sur l'IA normale ce tour.
    }
    const choice = chooseAiAction(self, foe, state.enemy.team, state.enemy.activeIndex, state.aiLevel, rng)
    if (choice.kind === "switch" && choice.teamIndex !== undefined) {
        return { side: "enemy", kind: "switch", teamIndex: choice.teamIndex }
    }
    let moveIndex = choice.moveIndex ?? 0
    // Budget d'énergie (ACE) : si l'attaque choisie est inabordable, prendre la
    // meilleure attaque abordable ; à sec → Charge Désespérée (gratuite).
    if (state.enemyEnergy) {
        const remaining = state.enemyEnergy.cap - state.enemyEnergy.spent
        const costOf = (i: number) => attackCost(getMove(self.moves[i]?.moveId ?? ""), self.level, QUOTA_STD)
        if (moveIndex < 0 || costOf(moveIndex) > remaining) {
            let best = -1, bestPow = -1
            self.moves.forEach((slot, i) => {
                if (costOf(i) <= remaining) {
                    const p = getMove(slot.moveId)?.power ?? 0
                    if (p > bestPow) { bestPow = p; best = i }
                }
            })
            moveIndex = best >= 0 ? best : STRUGGLE_INDEX
        }
    }
    // 🌩️ RANCŒUR CÉLESTE — filet du moteur (toute IA : dresseurs, sauvages, Zone de Combat, Archiviste, reflets…) : jamais une
    //   3e fois d'affilée, ni déjà disparu, ni soins épuisés → meilleure autre attaque abordable, sinon Charge Désespérée.
    if (moveIndex >= 0 && isVanishMove(getMove(self.moves[moveIndex]?.moveId ?? "")) && !aiMayCastVanish(self, healAllowed(self.healsUsed, healCapApplies("enemy", state.pvp)))) {
        const remaining = state.enemyEnergy ? state.enemyEnergy.cap - state.enemyEnergy.spent : Infinity
        let best = -1, bestPow = -1
        self.moves.forEach((slot, i) => {
            const mv = getMove(slot.moveId)
            if (!mv || isVanishMove(mv)) return
            if (state.enemyEnergy && attackCost(mv, self.level, QUOTA_STD) > remaining) return
            if (mv.power > bestPow) { bestPow = mv.power; best = i }
        })
        moveIndex = best >= 0 ? best : STRUGGLE_INDEX
    }
    return { side: "enemy", kind: "move", moveIndex }
}

// PARTAGE DÉGRESSIF de l'XP (Sartay) selon l'ordre de participation : les 2 premiers Daemon
// ayant affronté l'ennemi touchent 100%, le 3e 60%, le 4e 30%, les 5e/6e 10% (au-delà : 10%).
const XP_SHARE_LADDER = [1, 1, 0.6, 0.3, 0.1, 0.1]

/**
 * XP attribuée IMMÉDIATEMENT à la chute de CHAQUE adversaire (par Pokémon, pas en fin de combat).
 * RÈGLE (Sartay) : seuls les Daemons ayant AFFRONTÉ cet ennemi ET ENCORE DEBOUT à l'instant de
 * sa chute en profitent → un Daemon KO ne touche plus rien à partir de sa chute, mais GARDE ce
 * qu'il a gagné avant. Partage dégressif selon l'ordre de participation (XP_SHARE_LADDER).
 * L'EXPÉRIENCE DE COMBAT (EV) reste réservée au Daemon actif (coup fatal).
 */
function awardExp(state: BattleState, events: BattleEvent[]) {
    const fainted = active(state.enemy)
    const winner = active(state.player)
    const faintedSp = speciesOf(fainted)
    const rawXp = xpForDefeat(faintedSp.baseExp, fainted.level, state.isWild) // XP « pleine » AVANT expMult — sert au reversement aux parents (Ligue Fusion) où expMult=0
    const gain = Math.round(rawXp * (state.expMult ?? 1))

    // VŒU DU GÉNIE (Zyran) : tant qu'il reste des charges, le vainqueur REMET SES EV À ZÉRO au lieu d'en gagner.
    // EV uniquement au Daemon actif s'il est encore debout.
    if (winner.currentHp > 0) gainOrResetEv(state, winner, signatureStat(faintedSp), events)

    // Daemons ayant affronté CET ennemi (pas l'XP d'ennemis jamais vus → évite les évos trop
    // rapides) ET ENCORE DEBOUT, dans l'ordre de participation → pilote le rang du partage.
    const credited = state.participants[fainted.uid] ?? []
    const aliveOrdered = state.participated.filter((uid) =>
        credited.includes(uid) && ((state.player.team.find((m) => m.uid === uid)?.currentHp ?? 0) > 0),
    )
    for (const mon of state.player.team) {
        const rank = aliveOrdered.indexOf(mon.uid)
        if (rank < 0) continue // n'a pas affronté cet ennemi, ou KO à l'instant de sa chute → rien
        const share = XP_SHARE_LADDER[rank] ?? 0.1
        const finalGain = Math.max(1, Math.round(gain * share * (heldEffect(mon)?.expMult ?? 1) * (talentEffect(mon)?.expMult ?? 1))) // Œuf Chance +50% / talent Studieux +5%
        const isActive = mon === winner
        const beforeMax = maxHpOf(mon)
        const res = applyExp(mon, finalGain)
        state.xpGained = (state.xpGained ?? 0) + finalGain // STAT de partie : XP cumulée ce combat (lue en fin de combat)
        // XP INTENTIONNELLE (indépendante de expMult, =0 en combat de fusion) → reversée aux PARENTS en Ligue Fusion.
        //   Sans ça, xpByUid s'aplatirait à ~1/KO (expMult 0 × baseExp 0) et les parents ne monteraient JAMAIS.
        //   N'est LU que par creditFusionParents (combats y_fusion_*) → inerte pour tous les autres combats.
        const intendedXp = Math.max(1, Math.round(rawXp * share * (heldEffect(mon)?.expMult ?? 1) * (talentEffect(mon)?.expMult ?? 1)))
        state.xpByUid = state.xpByUid ?? {}; state.xpByUid[mon.uid] = (state.xpByUid[mon.uid] ?? 0) + intendedXp
        events.push({ kind: "message", text: `${displayName(mon)} gagne ${finalGain} points d'Exp !` })
        if (res.toLevel > res.fromLevel) {
            const delta = maxHpOf(mon) - beforeMax
            if (delta > 0) {
                mon.currentHp += delta
                // Seul l'actif a sa barre affichée → on n'émet l'event "hp" que pour lui.
                if (isActive) events.push({ kind: "hp", side: "player", hp: mon.currentHp, max: maxHpOf(mon) })
            }
            events.push({ kind: "message", text: `${displayName(mon)} monte au niveau ${res.toLevel} !` })
            for (const mid of res.learnedMoveIds) {
                events.push({ kind: "message", text: `${displayName(mon)} apprend ${getMove(mid)?.name ?? mid} !` })
            }
            for (const mid of res.pendingMoveIds) {
                events.push({ kind: "message", text: `${displayName(mon)} veut apprendre ${getMove(mid)?.name ?? mid}… mais connaît déjà 4 capacités ! (choix à la fin du combat)` })
            }
        }
    }
}

/**
 * XP en PvP : attribuée à l'ACTIF du camp vainqueur quand l'actif adverse tombe.
 * Pas de partage d'équipe (state.participated est joueur-only) → uniquement l'actif
 * qui a porté le coup. Symétrique : marche pour les deux camps.
 */
function awardExpPvp(state: BattleState, winnerSide: SideId, events: BattleEvent[], multiplier = 1) {
    const winner = active(state[winnerSide])
    if (winner.currentHp <= 0) return // double KO → pas d'XP
    const fainted = active(state[other(winnerSide)])
    const faintedSp = speciesOf(fainted)
    const gain = Math.max(1, Math.floor(xpForDefeat(faintedSp.baseExp, fainted.level, false) * multiplier))
    // PvP : le vœu ne vaut QUE pour le camp du joueur — l'adversaire n'a rien demandé.
    if (winnerSide === "player") gainOrResetEv(state, winner, signatureStat(faintedSp), events)
    else gainEv(winner, signatureStat(faintedSp), EV_YIELD_PER_WIN)
    const beforeMax = maxHpOf(winner)
    const res = applyExp(winner, gain)
    events.push({ kind: "message", text: `${displayName(winner)} gagne ${gain} points d'Exp !` })
    if (res.toLevel > res.fromLevel) {
        const delta = maxHpOf(winner) - beforeMax
        if (delta > 0) {
            winner.currentHp += delta
            events.push({ kind: "hp", side: winnerSide, hp: winner.currentHp, max: maxHpOf(winner) })
        }
        events.push({ kind: "message", text: `${displayName(winner)} monte au niveau ${res.toLevel} !` })
        for (const mid of res.learnedMoveIds) {
            events.push({ kind: "message", text: `${displayName(winner)} apprend ${getMove(mid)?.name ?? mid} !` })
        }
        for (const mid of res.pendingMoveIds) {
            events.push({ kind: "message", text: `${displayName(winner)} veut apprendre ${getMove(mid)?.name ?? mid}… mais connaît déjà 4 capacités ! (choix à la fin du combat)` })
        }
    }
}

/**
 * Issue d'un combat PvP par ABANDON adverse : le camp restant gagne, et reçoit
 * de l'XP (multiplicateur, ex. ×2 en récompense). Renvoie un état "ended" prêt
 * à afficher (avec les messages d'XP/niveau). Pur.
 */
export function applyForfeitWin(
    prev: BattleState,
    winnerSide: SideId,
    opts: { multiplier?: number; headline?: string } = {},
): BattleState {
    const state = structuredCloneState(prev)
    const events: BattleEvent[] = []
    if (opts.headline) events.push({ kind: "message", text: opts.headline })
    awardExpPvp(state, winnerSide, events, opts.multiplier ?? 1)
    state.phase = "ended"
    state.outcome = winnerSide === "player" ? "win" : "lose"
    state.events = events
    return state
}

/** 🥷 Une capture GARANTIE changerait-elle quelque chose à ce lancer ? (captures du Voleur : la charge n'est jamais gâchée.) Non
 *  sur une fusion (sa Fusio-Ball a son propre seuil), avec une Fusio-Ball, sur un UNIQUE déjà possédé, ni quand la Ball est déjà
 *  infaillible (Master-Éclair, Super Méga sur son légendaire affaibli, Flamarokto). Miroir des verrous de performCapture. */
export function catchGuaranteeDecisive(state: BattleState, itemId: string): boolean {
    const wild = state.enemy.team[state.enemy.activeIndex]
    if (!wild || !state.isWild) return false
    const isFusion = FUSION_BASE_IDS.includes(wild.speciesId) || wild.speciesId === "ukognofy" || wild.speciesId.startsWith("fusion_")
    if (isFusion || itemId === "fusio_ball" || wild.captureBlockedOwned || isGuaranteedBall(itemId)) return false
    if (itemId === SUPER_MEGA_BALL_ID && isSuperMegaTarget(wild.speciesId) && wild.currentHp < maxHpOf(wild) * 0.5) return false
    return !flamaroktoGuaranteed(wild.speciesId, ballBonusOf(itemId), wild.currentHp / Math.max(1, maxHpOf(wild)), wild.status)
}

/** Tentative de capture (combat sauvage). Met outcome = "caught" si réussi. */
function performCapture(state: BattleState, itemId: string, events: BattleEvent[], rng: Rng) {
    const wild = active(state.enemy)
    const sp = speciesOf(wild)
    // SUPER MÉGA NEXUS-BALL : capture GARANTIE du LÉGENDAIRE DE CHAQUE RUN (Goshendofy run 1, Ukognos run 2,
    // Flamarokto run 3, Galijah endgame — cf. SUPER_MEGA_TARGET_IDS) s'il est sous 50 % de ses PV. Shunte le
    // verrou de STATUT (l. ~1599) et la FORMULE (l. ~1611), rien d'autre. Hors de ces cibles, elle se comporte
    // comme une Ball très forte (bonus 6).
    // ⚠️ UKOGNOFY n'arrive JAMAIS jusqu'ici : le verrou FUSION ci-dessous la renvoie avant (elle exige sa
    //   Fusio-Ball). Si ce verrou devait un jour bouger, il faudrait la ré-exclure explicitement.
    // FLAMAROKTO (run 3, Sartay 26/10/2026) : l'Hyper Nexus-Ball (ou mieux) le capture À COUP SÛR sous 60 % de PV OU sous
    //   statut — shunte aussi son verrou de Ball (Hyper +) et son verrou de statut (cf. data/run3Legend).
    const legGuaranteed = (itemId === SUPER_MEGA_BALL_ID && isSuperMegaTarget(wild.speciesId) && wild.currentHp < maxHpOf(wild) * 0.5)
        || flamaroktoGuaranteed(wild.speciesId, ballBonusOf(itemId), wild.currentHp / Math.max(1, maxHpOf(wild)), wild.status)
        || state.genieCatchGuaranteed === true // 🧞 vœu « captures garanties »
    events.push({ kind: "message", text: `Tu lances une ${getItem(itemId)?.name ?? "Ball"} !` })
    // 🌩️ RANCŒUR CÉLESTE : un sauvage DISPARU est intouchable, Ball comprise (même Master-Éclair) — aucun tirage, l'escalade ne
    //   monte pas, aucune charge de capture garantie consommée. Filet du moteur : le store refuse le lancer AVANT de prendre la Ball.
    if (isVanished(wild)) {
        events.push({ kind: "ball", action: "miss" })
        events.push({ kind: "message", text: VANISH_LINES.ballThrough(displayName(wild)) })
        return
    }
    if (state.genieCatchGuaranteed) events.push({ kind: "message", text: state.catchGuaranteeBy === "thief" ? "🥷 Le Voleur guide ta Ball : cette capture est GARANTIE." : "🧞 Le génie guide ta Ball : cette capture est GARANTIE." })
    // RAILLERIE (créations finales niv 75 de la Grotte du Nexus) : au 1er lancer, la bête toise le dresseur. Une
    //   seule fois par combat (flag captureTauntShown). Purement flavor → n'affecte pas les chances de capture.
    if (wild.captureTaunt && !state.captureTauntShown) { events.push({ kind: "message", text: wild.captureTaunt }); state.captureTauntShown = true }
    // FUSIO-BALL — verrou EXCLUSIF (placé AVANT toute balle garantie : même la Master ne capture PAS une fusion) :
    //   (a) une autre Ball sur un Daemon FUSIONNÉ → ricoche ; (b) une Fusio-Ball sur une NON-fusion → sans effet.
    // « fusion » = une des 5 fusions de base (espèces stables), le LÉGENDAIRE Ukognofy (espèce permanente dédiée),
    //   OU une fusion ÉPHÉMÈRE (id `fusion_<uid>_<uid>`). Aucun autre Daemon n'est concerné.
    const isFusion = FUSION_BASE_IDS.includes(wild.speciesId) || wild.speciesId === "ukognofy" || wild.speciesId.startsWith("fusion_")
    const isFusioBall = itemId === "fusio_ball"
    // ✨ SHINY BALL (L'Orfèvre, 26/10/2026) : fait OFFICE de Fusio-Ball sur un fusionné (même seuil garanti), Ball très forte
    //   (bonus 6, pas infaillible) sur tout le reste ; dans les deux cas le captif devient CHROMATIQUE (IV parfaits + flag).
    const isShinyBall = itemId === SHINY_BALL_ID
    const ballName = getItem(itemId)?.name ?? "Ball"
    const shinyForge = () => {
        if (!isShinyBall || wild.shiny) return // déjà chromatique de naissance → rien à forger (et la fête shiny reste due)
        wild.shiny = true
        for (const k of Object.keys(wild.ivs) as (keyof typeof wild.ivs)[]) wild.ivs[k] = 15
        state.shinyBallCapture = true
        events.push({ kind: "message", text: `✨ La Shiny Ball fait scintiller ${displayName(wild)} : il est devenu CHROMATIQUE !` })
    }
    if (isFusion && !isFusioBall && !isShinyBall) {
        events.push({ kind: "ball", action: "miss" })
        events.push({ kind: "message", text: `La Ball GLISSE sur ${displayName(wild)} sans l'accrocher ! Seule une FUSIO-BALL peut capturer une créature fusionnée…` })
        return
    }
    if (!isFusion && isFusioBall) {
        events.push({ kind: "ball", action: "miss" })
        events.push({ kind: "message", text: `La Fusio-Ball n'a aucune prise sur ${displayName(wild)} — elle n'agit QUE sur les Daemons fusionnés !` })
        return
    }
    // UNIQUE déjà possédé (ex. Sylvebarbe capturé dans une run précédente) : INCAPTURABLE une 2ᵉ fois, comme un
    //   légendaire. Le combat a bien lieu (re-vaincre pour rouvrir un gate d'une autre run) ; AUCUNE Ball ne shunte.
    if (wild.captureBlockedOwned) {
        events.push({ kind: "ball", action: "miss" })
        events.push({ kind: "message", text: `${displayName(wild)} est UNIQUE — tu en possèdes déjà un exemplaire. Tu peux le vaincre pour ouvrir la voie, mais plus le capturer.` })
        return
    }
    // FUSIO-BALL sur une FUSION : capture GARANTIE (comme la Master) UNE FOIS le fusionné suffisamment AFFAIBLI.
    //   Le SEUIL de PV dépend de sa PUISSANCE (BST) : une fusion faible cède dès un peu entamée (~85%), une puissante
    //   bien plus bas. CAS SPÉCIAL UKOGNOFY (choix Sartay) : seuil FIXE à 50% (au lieu du ~10% dérivé de son BST 1710)
    //   → dur mais accessible dès la moitié de ses PV. Un STATUT majeur RELÈVE le seuil (capture plus facile) :
    //   sommeil/gel ×1,6 ; brûlure/poison/toxik/paralysie ×1,3. Au-dessus du seuil → la Ball ne prend pas.
    if (isFusioBall || (isShinyBall && isFusion)) {
        const fs = wild.frozenStats
        const bst = fs ? fs.hp + fs.atk + fs.def + fs.spe + fs.spc + (wild.frozenSpd ?? fs.spc)
            : Object.values(sp.baseStats).reduce((a, b) => a + b, 0)
        const statusMult = (wild.status === "SLEEP" || wild.status === "FREEZE") ? 1.6 : (wild.status !== "NONE") ? 1.3 : 1.0
        const baseThresh = wild.speciesId === "ukognofy" ? 0.5 : Math.max(0.1, Math.min(0.85, 1 - bst / 1900)) // Ukognofy = 50% fixe
        const threshold = Math.min(0.90, baseThresh * statusMult) // sinon BST↑ → seuil↓ ; statut → seuil↑
        if (wild.currentHp > maxHpOf(wild) * threshold) {
            events.push({ kind: "ball", action: "miss" })
            const statusHint = wild.status === "NONE" ? " Un STATUT (sommeil/gel surtout) faciliterait la prise." : ""
            events.push({ kind: "message", text: `${displayName(wild)} est ENCORE trop vigoureux ! Affaiblis-le sous ${Math.round(threshold * 100)}% de ses PV — alors la ${ballName} le capturera À COUP SÛR.${statusHint}` })
            return
        }
        events.push({ kind: "ball", action: "throw" })
        events.push({ kind: "ball", action: "shake", shakes: 3 })
        events.push({ kind: "ball", action: "result", caught: true })
        state.phase = "ended"
        state.outcome = "caught"
        events.push({ kind: "message", text: `Gagné ! ${displayName(wild)} est capturé par la ${ballName} !` })
        shinyForge()
        events.push({ kind: "end", outcome: "caught" })
        return
    }
    // VERROU DE BALL (ex. Zappeuréal = Hyper Ball+) : une Ball trop faible n'accroche JAMAIS — la
    // Master Ball (capture garantie) shunte ce verrou. Lancer raté théâtral + message dédié, le tour
    // est consommé mais aucune capture. Placé AVANT tryCapture → le tirage RNG reste intact pour la suite.
    // Un STATUT majeur peut SHUNTER l'exigence de Ball (ex. Bouh : Super Ball+ OU sous statut).
    const statusBypassesBall = wild.captureStatusBypassesBall && wild.status !== "NONE"
    if (wild.captureMinBallBonus != null && !isGuaranteedBall(itemId) && !legGuaranteed && ballBonusOf(itemId) < wild.captureMinBallBonus && !statusBypassesBall) {
        events.push({ kind: "ball", action: "miss" })
        events.push({ kind: "message", text: `La Ball ricoche sans même s'ouvrir… ${displayName(wild)} est bien trop instable pour une Ball aussi faible !` })
        return
    }
    // VERROU DE STATUT (hommage légendaire Gen1, ex. Goshendofy) : incapturable tant qu'il n'a pas de
    // statut majeur (para/sommeil/poison/brûlure/gel). La Master Ball shunte. Placé AVANT tryCapture.
    if (wild.captureRequiresStatus && wild.status === "NONE" && !isGuaranteedBall(itemId) && !legGuaranteed) {
        events.push({ kind: "ball", action: "miss" })
        events.push({ kind: "message", text: `${displayName(wild)} dévie la Ball d'un revers ! Il faudra l'affaiblir par un STATUT avant d'espérer le capturer…` })
        return
    }
    // VERROU DE PV PLEINS (Grotte du Nexus) : aucune capture tant que la cible est à PLEINS PV — il faut d'abord
    // l'affaiblir. La Master Ball shunte. Placé AVANT tryCapture (le tour est consommé, aucune capture).
    if (wild.captureRequiresDamage && wild.currentHp >= maxHpOf(wild) && !isGuaranteedBall(itemId) && !legGuaranteed) {
        events.push({ kind: "ball", action: "miss" })
        events.push({ kind: "message", text: `${displayName(wild)} est bien trop FRAIS ! Il ne se laisse pas capturer à pleins PV — affaiblis-le d'abord.` })
        return
    }
    const res = isGuaranteedBall(itemId) || legGuaranteed
        ? { caught: true, shakes: 3, value: Infinity }
        : tryCapture(
            {
                catchRate: sp.catchRate, currentHp: wild.currentHp, maxHp: maxHpOf(wild), status: wild.status,
                // captureMult (<1) rend la capture PLUS DURE (ex. Thundah/Bélunode). ESCALADE : chaque lancer
                // raté (captureAttempts) augmente la proba du prochain (×(1 + 0,4×N)) → l'acharnement paie.
                // captureLevel : niveau de RÉFÉRENCE pour la capture (les légendaires à paliers le figent à 50)
                //   → ils cognent plus fort à chaque palier sans devenir INCAPTURABLES. Défaut = niveau réel.
                ballBonus: ballBonusOf(itemId), level: wild.captureLevel ?? wild.level, extraBonus: state.captureModifier * (wild.captureMult ?? 1) * (1 + CAPTURE_ESCALATION_PER_ATTEMPT * state.captureAttempts),
            },
            rng,
        )
    if (res.caught) {
        // RÉUSSITE : animation classique (la ball file → secousses → clic) puis capture.
        events.push({ kind: "ball", action: "throw" })           // la ball file vers le Daemon
        events.push({ kind: "ball", action: "shake", shakes: res.shakes }) // secousses (0..3)
        events.push({ kind: "ball", action: "result", caught: true }) // clic
        state.phase = "ended"
        state.outcome = "caught"
        events.push({ kind: "message", text: `Gagné ! ${displayName(wild)} est capturé !` })
        shinyForge()
        events.push({ kind: "end", outcome: "caught" })
    } else if (rng.next() < CAPTURE_WOBBLE_CHANCE) {
        // ÉCHEC « PRESQUE ! » (30%) : la ball accroche, FILE, TREMBLE (≥1 secousse pour le suspense)… puis
        // s'ouvre → le Daemon RESSORT (result caught:false ré-affiche l'ennemi côté UI). Le classique frustrant.
        // Tirage sur le RNG seedé → déterministe/rejouable.
        events.push({ kind: "ball", action: "throw" })
        events.push({ kind: "ball", action: "shake", shakes: Math.max(1, res.shakes) })
        events.push({ kind: "ball", action: "result", caught: false })
        const breakLines = [
            `Oh non ! ${displayName(wild)} s'est échappé !`,
            "Presque ! Un dernier soubresaut et il se libère !",
            "Aaah, si près ! La Ball s'ouvre… il est ressorti !",
            `Zut ! ${displayName(wild)} a rompu la Ball au dernier moment !`,
        ]
        events.push({ kind: "message", text: breakLines[rng.int(0, breakLines.length - 1)] })
        state.captureAttempts++ // ESCALADE : le prochain lancer sur ce sauvage sera un peu plus sûr.
    } else {
        // ÉCHEC « lancer RATÉ THÉÂTRAL » (70%) : la ball part de travers, manque la cible et sort de l'écran
        // (event "miss", joué côté UI), puis une punchline moqueuse aléatoire. Le Daemon reste visible.
        events.push({ kind: "ball", action: "miss" })
        // Garde-fou : si la liste n'est pas chargée (module non résolu en dev), on ne plante PAS
        // le tour (sinon la capture ratée ne ferait « rien ») → fallback de secours.
        const lines = MISS_CAPTURE_LINES ?? []
        const line = lines.length > 0 ? lines[rng.int(0, lines.length - 1)] : "Raté ! La Ball revient bredouille."
        events.push({ kind: "message", text: line })
        state.captureAttempts++ // ESCALADE : le prochain lancer sur ce sauvage sera un peu plus sûr.
    }
}

/** Utilise un objet de soin sur le Daemon actif du joueur (consomme le tour). */
function applyItem(state: BattleState, itemId: string, events: BattleEvent[], targetIndex?: number) {
    const it = getItem(itemId)
    const mon = active(state.player)
    events.push({ kind: "message", text: `Tu utilises ${it?.name ?? "un objet"} !` })
    if (!it) { events.push({ kind: "message", text: "Mais ça n'a aucun effet…" }); return }

    // RAPPEL : ranime un Daemon K.O. PRÉCIS de l'équipe (targetIndex, PAS l'actif) à une fraction de ses PV max.
    if (it.category === "REVIVE") {
        const tgt = targetIndex != null ? state.player.team[targetIndex] : undefined
        if (!tgt || tgt.currentHp > 0) { events.push({ kind: "message", text: "Mais ça n'a aucun effet…" }); return }
        tgt.currentHp = Math.max(1, Math.floor(maxHpOf(tgt) * (it.reviveFrac ?? 0.1)))
        events.push({ kind: "message", text: `${displayName(tgt)} est ranimé !` })
        return
    }

    // Soin de PV — CIBLABLE : par défaut l'actif, mais targetIndex permet de soigner un Daemon du BANC
    //   (state.player.team porte toute l'équipe) → la stratégie « je tanke devant, je soigne les autres » marche.
    //   Un Daemon K.O. n'est PAS soignable par une potion (il faut un Rappel).
    if (it.category === "HEAL") {
        const tgt = targetIndex != null ? state.player.team[targetIndex] : mon
        if (!tgt || tgt.currentHp <= 0) { events.push({ kind: "message", text: "Mais ça n'a aucun effet…" }); return }
        const amount = it.healHp && it.healHp > 0 ? it.healHp : maxHpOf(tgt)
        if (tgt === mon) applyHeal(state, "player", amount, events) // actif → via le moteur (garde les effets/anim de barre)
        else tgt.currentHp = Math.max(tgt.currentHp, Math.min(maxHpOf(tgt), tgt.currentHp + amount)) // banc → soin direct (comme le Rappel) ; jamais à la baisse (18/11/2026)
        events.push({ kind: "message", text: `${displayName(tgt)} récupère des PV !` })
        return
    }
    // Anti-statut — CIBLABLE aussi (soigner le gel/poison d'un Daemon au banc).
    if (it.category === "STATUS_HEAL") {
        const tgt = targetIndex != null ? state.player.team[targetIndex] : mon
        const cures = it.cures ?? []
        const heals = !!tgt && tgt.currentHp > 0 && (cures.includes("ALL") || cures.includes(tgt.status as never))
        if (tgt && tgt.status !== "NONE" && heals) {
            tgt.status = "NONE"
            tgt.statusCounter = 0
            if (targetIndex == null || targetIndex === state.player.activeIndex) events.push({ kind: "status", side: "player", status: "NONE" }) // badge retiré si c'est l'ACTIF qu'on soigne
            events.push({ kind: "message", text: `${displayName(tgt)} n'a plus de problème de statut !` })
        } else {
            events.push({ kind: "message", text: "Mais ça n'a aucun effet…" })
        }
        return
    }
    // Objet X : boost de stat — CIBLABLE (comme les potions) : par défaut l'ACTIF, mais targetIndex permet de
    //   PRÉ-BOOSTER un Daemon du BANC. Les crans sont stockés PAR-MON et seul le mon SORTANT est remis à neutre
    //   au switch → le pré-boosté GARDE ses crans et entrera boosté. Tactique de switch importante. Un Daemon
    //   K.O. n'est pas boostable (il doit d'abord être ranimé).
    if (it.category === "BOOST" && it.boostStat) {
        const tgt = targetIndex != null ? state.player.team[targetIndex] : mon
        if (!tgt || tgt.currentHp <= 0) { events.push({ kind: "message", text: "Mais ça n'a aucun effet…" }); return }
        if (tgt === mon) {
            applyStatChange(state, "player", it.boostStat, it.boostStages ?? 1, events) // actif → moteur (msg/clamp/échec si déjà +6)
        } else {
            const before = tgt.stages[it.boostStat]
            const after = clampStage(before + (it.boostStages ?? 1))
            if (after === before) { events.push({ kind: "message", text: `${displayName(tgt)} : ${labelStat(it.boostStat)} ne peut pas monter plus haut !` }); return }
            tgt.stages[it.boostStat] = after
            events.push({ kind: "message", text: `${displayName(tgt)} (au banc) : ${labelStat(it.boostStat)} augmente ! Il entrera en jeu boosté.` })
        }
        return
    }
    events.push({ kind: "message", text: "Mais ça n'a aucun effet ici…" })
}

// ============================================================
// Utilitaires
// ============================================================

function other(side: SideId): SideId {
    return side === "player" ? "enemy" : "player"
}

function labelStat(stat: StageKey): string {
    const map: Record<StageKey, string> = {
        atk: "l'Attaque", def: "la Défense", spc: "le Spécial",
        spe: "la Vitesse", acc: "la Précision", eva: "l'Esquive",
    }
    return map[stat]
}

function commit(state: BattleState, events: BattleEvent[], rng: Rng, prevTurn: number, advance = true): BattleState {
    // Nettoie les marqueurs internes de KO.
    for (const side of ["player", "enemy"] as SideId[]) {
        for (const m of state[side].team) delete (m as any).__fainted
    }
    state.events = events
    state.seed = rng.getState()
    if (advance && state.phase !== "ended") {
        state.turn = prevTurn + 1
        // FUITE SAUVAGE PROGRAMMÉE (Centrale) : certains Daemons électriques décrochent du combat une
        // fois leur quota de tours écoulé (Boltah ≤5, Heatah ≤3 ; Thundah ne fuit jamais → pas de champ).
        // prevTurn = le tour qui vient d'être joué → le Daemon a agi prevTurn fois. Fin de combat SANS
        // récompense ni pénalité de fleeStreak (l'ennemi part, ce n'est pas le joueur qui fuit).
        const wild = active(state.enemy)
        if (state.isWild && wild.fleeAfterTurns != null && wild.currentHp > 0 && prevTurn >= wild.fleeAfterTurns) {
            state.phase = "ended"
            state.outcome = "enemyfled"
            events.push({ kind: "message", text: `${displayName(wild)} décroche et file à toute vitesse ! Plus moyen de le rattraper…` })
            events.push({ kind: "end", outcome: "enemyfled" })
        }
        // ANTI-STALEMATE : signature de la position (2 actifs). Identique au tour précédent = aucun dégât ni changement
        //   d'état → on compte les tours de piétinement (HARA-KIRI² déclenché à STALL_LIMIT, cf. resolveTurn).
        if (state.phase !== "ended") {
            const sig = stallSignature(state)
            state.stallTurns = sig === state.stallSig ? (state.stallTurns ?? 0) + 1 : 0
            state.stallSig = sig
        }
    }
    return state
}

function structuredCloneState(s: BattleState): BattleState {
    return {
        ...s,
        player: { activeIndex: s.player.activeIndex, team: s.player.team.map(cloneMon) },
        enemy: { activeIndex: s.enemy.activeIndex, team: s.enemy.team.map(cloneMon) },
        events: [],
        participated: [...s.participated],
        participants: Object.fromEntries(Object.entries(s.participants).map(([k, v]) => [k, [...v]])),
        enemyEnergy: s.enemyEnergy ? { ...s.enemyEnergy } : null,
        // Deep-clone défensif (cohérent avec enemyEnergy) : évite tout partage de référence
        // de l'objet { teamIndex } avec l'état précédent détenu par le store.
        enemySendOut: s.enemySendOut ? { ...s.enemySendOut } : null,
        // Cumul dégâts/type (défi CT) : copie pour ne pas partager la réf entre tours.
        dmgByType: s.dmgByType ? { ...s.dmgByType } : undefined,
        // Cumul XP par uid (Ligue Fusion → parents) : copie par valeur (comme xpGained) pour cumuler à travers les tours.
        xpByUid: s.xpByUid ? { ...s.xpByUid } : undefined,
    }
}

function cloneMon(m: BattleMon): BattleMon {
    return {
        ...m,
        ivs: { ...m.ivs },
        moves: m.moves.map((mv) => ({ ...mv })),
        stages: { ...m.stages },
        volatiles: { ...m.volatiles },
        // copie profonde : l'opening scripté est consommé (shift) par tour sans muter l'état précédent.
        ...(m.openingMoves ? { openingMoves: [...m.openingMoves] } : {}),
    }
}
