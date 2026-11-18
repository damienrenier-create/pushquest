// src/lib/gamebook/yellow/store/battleStore.ts
//
// Nexus Jaune Éclair — STORE EXTERNE du combat (pattern useSyncExternalStore).
// Le moteur (battle/engine.ts) reste 100% React-free ; ce store est la SEULE
// couche de liaison avec React. L'UI lit l'état via le hook useBattle() et
// déclenche les actions ; elle ne recalcule jamais les règles elle-même.

import { useSyncExternalStore } from "react"
import {
    createBattle,
    resolveTurn,
    resolveTurnPvp,
    applyForfeitWin,
    maxHpOf,
    displayName,
    catchGuaranteeDecisive,
    type BattleState,
    type BattleEvent,
    type PlayerAction,
    type SideId,
} from "../battle/engine"
import type { AiLevel } from "../battle/ai"
import { isVanished, isVanishMove, VANISH_LINES } from "../battle/vanish"
import type { MonInstance, PokeType, MoveSlot, BattleMon, SpeciesData } from "../battle/types"
import { markSeen, markCaught, getPokedex, recordSeenZone, recordFirstCatch } from "./pokedexStore"
import { getPlayer, getCurrentPlayerId, setTeam, addCaught, consumeItem, markTrainerDefeated, isTrainerDefeated, markTrainerRematched, healAllTeam, spendReps, refundReps, awardBadge, recordSbireWin, grantReps, grantBonusEnergyUncapped, logEnergyIncome, addItem, recordPvpResult, recordEvo3IfFinal, recordTeamCompoAchievements, recordCaptureResult, recordBattleLoss, resetFoeLossStreak, recordTrainerWinNoKo, recordPvpUse, recordPvpDamage, recordDomeUse, recordFrontierUse, recordAceDefeat, recordAceStreakLoss, grantCt, ctAlreadyReceived, markGekrocResolved, recordHhCollectorWin, setChampion, recordLeagueCompoAchievements, awardLeagueCompoMarkers, setNgplusMaitreBeaten, setBerrySecretKnown, isBerrySecretKnown, isBallLocked, setFusionLeagueCarry, recordOrcalineDefeat, orcalineLevelForWins, recordPnj5Defeat, ananasVariant, markSylvebarbeAwake, addCtDamage, grantRouletteTicket, grantRouletteCredit, consumeBattleBlessing, getActiveWorld, effectiveRunWorld, isAbundanceCurseActive, getNgplusNemesisSpeciesId, incNgplusBattles, bumpStat, bumpLeaguePotions, addRun3Defeated, addRun3EnergySnapshot, markCaughtThisRun, markSeenThisRun, unlockFichesFromSeen, archivisteMatchesToday, recordArchivisteWin, markRun3LavapetitSeen, markRun3LavapetitCaught, getRun3ThirdStarter, hasSurfCt, grantSurfCt, markSurferRematchDone, getCurrentMapId, getGameMode, getClan, getClanTrainPeaks, setClanTrainPeaks, setDailyMarker, isMinitelUnlocked, genieCatchCharges, consumeGenieCatchCharge, recoverStolen, hasWildHealPerk, healStandingTeam, thiefCatchCharges, consumeThiefCatch, thiefHealsUsable, consumeThiefHeal, thiefMinitelCalls, consumeThiefMinitelCall, thiefFreeFightsUsable, consumeThiefFreeFight, recordThiefFrenzyCapture, consumeThiefFrenzyStartMessage } from "./playerStore"
import { getItem } from "../data/items"
import { getTodayISO } from "@/lib/challenge"
import { UKOGNOFY_CAUGHT_MARKER, nextUkognofyFailMarker } from "../data/ukognofy"
import { reportShiny } from "../shinyGift"
import { queueShinyTransform } from "./shinyTransform"
import { ARENA_TICKET_VALUE, SBIRE_TICKET_VALUE, SBIRE_TICKET_EVERY, ACE_TICKET_VALUE, ACE_TICKET_WIN_BEFORE, ACE_TICKET_WIN_AFTER, ACE_TICKET_EARLY_VALUE, ACE_TICKET_WIN_EARLY, LEAGUE_ROULETTE_PER_KO, LEAGUE_AUTOGRAPH_CREDIT } from "../data/labDefis"
import { getCt } from "../data/cts"
import { NGPLUS_BOSS_GIFTS, arenaRevancheBoost } from "../data/ngplusArenas"
import { run3ArenaBossTeam } from "../data/run3Bosses"
import { run3ArenaForBoss, RUN3_BOAT_ENERGY } from "../data/run3Arenas"
import { bossEnemyKey, leagueEnemyKey, boatBossSlot } from "../data/run3Score"
import { BOAT_BADGE, BOAT_BOSS_IDS, BOAT_KEY_LINES, ARENA_KEY_ITEM_ID, KEY_GUARD_TRAINER_ID, isBoatTrainer, boatArenaCleared, gymBadgeCount, boatCtForRun, boatCtLine } from "../data/boatArena"
import { RUN3_TIP_CAPTURE_MARKER } from "../data/run3Tips"
import { BERRY_SECRET_LINES_DRUIDE } from "../data/berryLore"
import { getMove, getMoveByName } from "../data/moves"
import { getSpecies, registerCustomSpecies } from "../data/species"
import { funFactFor } from "../data/collectionneurFunFacts" // L'ARCHIVISTE : réservoir de fun facts (dits à SA défaite)
import { archivisteDefeatLines } from "../data/collectionneurNpc" // L'ARCHIVISTE : dialogue de défaite (félicitations + dex + fun fact + revanche)
import { leagueFusionIdForParents } from "../data/leagueFusionDex" // FUSIODEX : fusions de Ligue rencontrées
import { SBIRE_REWARD_REPS, SBIRE_REWARD_REPS_3, SBIRE_REWARD_REPS_5, SBIRE_REWARD_BALL_ID, SBIRE_REWARD_BALL_ID_4, SBIRE_REWARD_CT_ID, SBIRE_REWARD_CT_FALLBACK_REPS } from "../data/sbire"
import { ACE_TRAINER_ID, aceReward, aceWinTaunt, npcSpeciesAtLevel, baseSpeciesOf } from "../data/ace"
import { trainerBoost } from "../data/trainers"
import { CLANS, clanTrainDailyMarker, type ClanKey } from "../data/clans"
import { ORCALINE_TRAINER_ID, ORCALINE_GIFT_SPECIES, ORCALINE_GIFT_LEVEL, ORCALINE_BALL_REWARD_ID, ORCALINE_BALL_AT_LEVEL, orcalineTrainerDialogue } from "../data/orcalineTrainer"
import { SURFER_NPC_ID, SURFER_NAME, SURFER_REWARD_LINES, SURFER_WIN_NO_OUTFIT_LINES, SURFER_REMATCH_WIN_LINES } from "../data/surferTrainer"
import { isSurfOutfit } from "../data/avatars"
import { NEMESIS_CHALLENGE_TRAINER_ID, NEMESIS_DONE_MARKER, NEMESIS_REWARD_LEVEL, nemesisRewardBlockedMarker, NEMESIS_CHALLENGE_NPC_NAME, nemesisWonLines, nemesisLostLines, nemesisRewardName, nemesisRewardSpeciesFromTrainerId, buildNemesisReward, nemesisRewardOptionsFor } from "../data/nemesisChallenge"
import { PNJ5_TRAINER_ID, pnj5VictoryLines, PNJ5_CLEARED_MARKER } from "../data/pnj5"
import { ANANAS_TRAINER_ID, ANANAS_NPC_ID, ananasRewardBerry, ananasWinLines } from "../data/ananas"
import { BERRY_IDS } from "../data/heldItems"
import { PNJ7_TRAINER_ID, PNJ7_NAME, PNJ7_VICTORY_LINES, PNJ7_CAROUSEL_LINES, primeGrotteDemo, ECLAIREUR_PRECISION_MARKER } from "../data/pnj7"
import { PNJ6_TRAINER_ID, PNJ6_NAME, PNJ6_VICTORY_LINES } from "../data/pnj6"
import { ORFEVRE_TRAINER_ID, ORFEVRE_NAME, nextOrfevreWinMarker, orfevreWinCount, orfevreVictoryLines, orfevreDone, SHINY_BALL_ID } from "../data/orfevre"
import { THIEF_TRAINER_ID, THIEF_NAME, THIEF_FRENZY_CAUGHT_LINE, thiefWinLines, thiefMonName, thiefFreeFightStartLine, thiefHealUsedLine, thiefMinitelUsedLine, thiefCatchUsedLine } from "../data/thief"
import { PNJ10_TRAINER_ID, PNJ10_NAME, PNJ10_VICTORY_LINES, recordPnj10Cleared } from "../data/pnj10"
import { GEKROC_STONE_ITEM } from "../data/gekroc"
import { frontierEnergyRefund, FRONTIER_EXP_MULT } from "../frontier/engine"
import { DUEL_EXP_MULT, DUEL_DREAM_NPC } from "../data/duel"
import { HH_COLLECTOR_ID, HH_COLLECTOR_CT, HH_COLLECTOR_DONE_LINES, HH_COLLECTOR_WINS_NEEDED, HH_COLLECTOR_SPECTRES_NEEDED } from "../data/hauntedNpcs"
import type { BadgeId } from "../data/cts"
import { createMonInstance } from "../battle/factory"
import { buildFusion } from "../data/fusionMon"
import { getTrainer } from "../data/trainers"
import { SBIRE_TRAINER_ID } from "../data/sbire"
import { toMonInstance, type LeagueHighlight, type ChampionRun, type ChampionMon } from "../storage/save"
import { fullStats } from "../battle/stats"
import { GENIE_TRAINER_ID, LAMP_ITEM_ID } from "../data/genieLamp"
import { creditFusionParents } from "../battle/fusionXp"
import { writeBackGauntlet, getGauntletTeam, serializeGauntletCarryJson, setGauntletBossBeaten, writeGauntletCarryLs } from "./fusionGauntlet"
import type { FusionChampionMon } from "../storage/save"
import { setTeamAndPc, getEvResetCharges, consumeEvResetCharges, isAttackCostExtended , recordShinyFrenzyCapture } from "./playerStore"
import { isEphemeralShiny, takeShinyKo, shinyKoMessage } from "../data/ephemeralShiny"
import { shinyFrenzyCaptureMessage } from "../data/shinyFrenzy"
import { consumeShinyPopMessage } from "./playerStore"
import { markPlatineOpponentBeaten, getPlatineStep, currentPlatineOpponent, snapshotPlatineRun, getPlatineLedger, setPlatineLedger, isPlatineFinalStep, reportPlatineClaim, reportPlatineFail, resetPlatineRun, abandonPlatineRun, clearPlatineRunMirror, getPlatineHolder, isPlatineCorridorLoaded } from "./platineRun"
import { platineBribe, PLATINE_EXCUSES, PLATINE_BRIBE_LINE, PLATINE_BRIBE_DEAL, PLATINE_BRIBE_NONE, PLATINE_ACE_LOSE_LINES, PLATINE_ACE_WIN_LINES, PLATINE_SACRE_LINES, platineDefeatBaseLines, platineCreditsLines, PLATINE_CREDITS_TITLE_VACANT } from "../data/platineLore"
import { recordHit } from "../data/platineLedger"
import { postFrontierGrant } from "../frontier/frontierApi"
import { armGalijahByDex, grantMegamonarx, hasMegamonarx } from "./playerStore"
import { markGenieArcSeen, genesisCaptureLocked } from "./playerStore"
import { recordFusionLeagueDefeat, snapshotFusionChampionRoster, getFusionChampionRoster } from "./playerStore"
import { snapshotFusionChampionAvatar } from "./playerStore"
import { rearmCraftForge } from "./playerStore"
import { sanitizePiece } from "../data/artisane"
import { funOnBadge, funOnCapture } from "./playerStore"
import { champBattlesLeft, recordChampBattle } from "./playerStore"
import { evolveTeam, type TeamEvolution } from "../progression/evolveTeam"
import { activeFusionTier, fusionTierHasReflet, FUSION_TIER_MARKER, FUSION_UNLOCK_MARKER, FUSIOBALL_OWED_MARKER } from "../data/fusionLeague"
import { previousFusionTier } from "../data/fusionLeague"
import { FUSION_PLATINE_OPEN_MARKER } from "../data/fusionLeague"
import { persistYellowSave, processSaiyanPoints, getNgplusOldTeam } from "./saveManager"
import { QUOTA_CAPTURE_BONUS, funCaptureFactor } from "../data/captureConfig"
import { attackCost, effectiveQuota, playerAttackQuota, QUOTA_STD, STRUGGLE_INDEX, run3LastAttackPay } from "../data/combatCostConfig"
import { battleEnergyCap } from "../data/badges"
import { mpLog } from "../multiplayer/mp"
import { BATTLE_LS_KEY, BATTLE_SESSION_KEY } from "../storage/sessionKeys"
import { battleResumeDecision } from "../data/battleResumePolicy"

/** Espèce de l'adversaire actif (pour synchroniser le Pokédex). */
function enemyActiveSpeciesId(b: BattleState): string | null {
    const m = b.enemy.team[b.enemy.activeIndex]
    return m ? m.speciesId : null
}

/** Met à jour le Pokédex depuis l'état de combat (vu, et capturé si applicable). */
function syncPokedex(b: BattleState) {
    // ÉPREUVE DE FUSION (bac à sable) : les gardiens IA ne sont PAS de vraies rencontres → ne pas polluer le Pokédex « vu ».
    if (storeState.trainer?.trainerId?.startsWith("fusion:")) return
    const sp = enemyActiveSpeciesId(b)
    if (!sp) return
    const caught = b.outcome === "caught"
    // SURPRISE : Gékroc / Goshendofy restent MASQUÉS du Pokédex (même pas « vu ») tant que NON capturés.
    if (caught || !getSpecies(sp)?.hiddenUntilCaught) { markSeen(sp); markSeenThisRun(sp) } // Pokédex GLOBAL + LIGNE du dex de L'Archiviste (per-run)
    // FUSION DE LIGUE rencontrée (bronze/argent/or, boss inclus) : son id de combat est ÉPHÉMÈRE → on inscrit sa
    //   FICHE STABLE (mappée depuis ses 2 parents) au Pokédex global → le FUSIODEX l'affiche. Non capturable.
    const spData = getSpecies(sp)
    if (spData?.fusionParents) { const lid = leagueFusionIdForParents(spData.fusionParents[0], spData.fusionParents[1]); if (lid) markSeen(lid) }
    // LOCALISATION « premium » : on n'enregistre la ZONE que pour une vraie rencontre SAUVAGE (pas un combat de dresseur)
    //   → la fiche montre « où j'ai croisé cette créature », jamais un indice de chasse (réservé au Daemomaniaque).
    if (b.isWild && !getSpecies(sp)?.hiddenUntilCaught) { const mid = getCurrentMapId(); if (mid) recordSeenZone(sp, mid) }
    if (caught) {
        markCaught(sp); markCaughtThisRun(sp) // Pokédex GLOBAL + overlay « capturé ce run » (per-monde)
        const mid = getCurrentMapId(); if (mid) recordFirstCatch(sp, mid, new Date().toISOString().slice(0, 10)) // 1re capture (idempotent)
    }
}

/** Contexte d'un combat de dresseur (récompense + marquage "battu"). */
interface TrainerContext {
    trainerId: string
    reward: number
    /** Ce combat est un REMATCH (2e équipe) → récompense rematch au lieu de badge/CT initiale. */
    isRematch: boolean
}

interface BattleStoreState {
    battle: BattleState | null
    /** Évolutions à jouer (cinématique post-combat). */
    evolutions: TeamEvolution[]
    /** Présent uniquement pendant/juste après un combat de dresseur. */
    trainer: TrainerContext | null
    /** Équipe entièrement K.O. → la carte doit renvoyer le joueur au Centre (soigné). */
    whiteout: boolean
    /** Reps dépensés en attaques DANS le combat courant (cap d'énergie par combat). */
    energySpent: number
    /** Numéro de victoire sur le sbire (1-indexé) à expliquer post-combat ; null sinon. */
    sbireWin: number | null
    /** Message de récompense du sbire (énergie / ball) à afficher avec l'explication ; null sinon. */
    sbireRewardMsg: string | null
    /** Numéro de victoire sur ACE (1-indexé) → message de récompense post-combat ; null sinon. */
    aceWin: number | null
    aceRewardMsg: string | null
    /** Raillerie d'ACE quand IL gagne (le joueur a perdu) → affichée à la défaite ; null sinon. */
    aceLossTaunt: string | null
    /** DÉFI NÉMÉSIS — message de défaite (« LE NÉMÉSIS ») → Caninombre scellé à jamais. Optionnel (câblage minimal). */
    nemesisLossTaunt?: string | null
    /** Badge d'arène gagné ce combat (→ notification post-combat) ; null sinon. */
    badgeAwarded: BadgeId | null
    /** Nom de l'attaque de la CT cadeau remise par le boss (notif) ; null sinon. */
    giftCtMove: string | null
    /** Message de don de la Pierre Gékroc (mini-boss Centrale) → notification post-combat ; null sinon. */
    stoneReward: string | null
    lavapetitTeaser: "seen" | "caught" | null // RUN 3 : teaser Dieu Spag Lavapetit à afficher (transitoire)
    run3Tip: "capture" | null // RUN 3 : rappel des règles du concours par le Dieu Spag (1re capture sauvage), transitoire
    fusioBallOffer: boolean // LIGUE DE FUSION : proposer l'achat d'une Fusio-Ball (1000 reps) au sacre (transitoire, non persisté)
    loopOffer: boolean // BOUCLE ENDGAME : capture d'Ukognofy OU sacre OR → proposer de recréer son Daemon & rejouer le run 1 (transitoire)
    fusionParentReward: string | null // LIGUE DE FUSION : message « XP reversée aux parents » à afficher en fin de combat (transitoire)
    fusionSacre: { tier: string; team: FusionChampionMon[] } | null // LIGUE DE FUSION : roster vainqueur à graver au Hall of Fame (au sacre du Dieu Spaghetti ; transitoire, POST côté client)
    fusionDefeat: { trainerName: string; koLog: { victim: string; move: string; by: string }[]; epilogue?: string[] } | null
    /** LE TRÔNE — le joueur vient de boucler le couloir platine : déclenche le GÉNÉRIQUE de sacre (transitoire). */
    platineSacre: boolean
    /** LE TRÔNE — le joueur est tombé dans le couloir : générique de défaite, le Maître en titre a marqué (transitoire). */
    platineDefeat: boolean // LIGUE DE FUSION — DÉFAITE : générique (récap : attaque fatale de chaque fusion + DRESSEUR vainqueur) avant le renvoi à l'Autel (transitoire)
    megamonarxReveal: boolean // 🐉🪨 MÉGAMONARX : signal one-shot « Dracolithe niv100 a transcendé » → cinématique + persist côté client (transitoire)
    pnj6TradeOffer: boolean // PNJ 6 (Échangeur Grotte) : proposer l'échange Crocavern ↔ team[0] après victoire (transitoire)
    /** Récompense d'un REMATCH de dresseur (dialogue post-combat : énergie / CT Mirage) ; null sinon. */
    rematchReward: { npcId: string; npcName: string; lines: string[] } | null
    /** Contexte d'un combat JOUEUR vs JOUEUR (null = combat solo classique). */
    pvpCtx: PvpContext | null
    /** PREMIÈRE capture d'une espèce → popup post-combat (sprite + description + punchline +
     *  proposition de surnom). null sinon. Renseigné en fin de combat, consommé par l'UI. */
    newDexEntry: { speciesId: string; uid: string; level: number; shiny?: boolean } | null
    /** LIGUE : sacre du CHAMPION (après LE MAÎTRE) → Hall of Fame post-combat (équipe + best-of). null sinon. */
    championRun: ChampionRun | null
    /** ARÈNE : victoire d'un boss de gym (badge gagné) → Hall of Fame par arène (équipe gelée). null sinon. */
    arenaRun: { badgeId: BadgeId; team: ChampionMon[]; world: "live" | "ngplus" | "run3" } | null // world : run 1/2/3 → HoF séparé (préfixe badge)
    /** Dresseur dont le REMATCH doit s'enchaîner DIRECTEMENT après cette victoire (ex. VOLTA 2 phases). null sinon. */
    chainRematchId: string | null
    /** Au moins un Daemon a une attaque EN ATTENTE d'apprentissage → prompt post-combat (façon Gen 1). */
    pendingLearn: boolean
    /** DUEL reflet (Viridian/arène eau) terminé : issue à traiter par l'UI (récompenses) ; null sinon.
     *  `energySpent` = énergie dépensée par le VAINQUEUR (reversée au joueur mirouté) ; `faints` = nb de SES Daemons
     *  mis K.O. dans le duel (plus il a galéré → plus il est remboursé). */
    duelResult: { won: boolean; energySpent: number; faints: number; enemyHigher: boolean; giftBasis?: number } | null
    /** ZONE DE COMBAT : combat d'une série Frontier terminé → l'UI enchaîne la vague suivante / clôt la série.
     *  `energySpent` = énergie dépensée DANS ce combat (le Dôme diffère son remboursement à la fin du tournoi). */
    frontierResult: { won: boolean; energySpent: number } | null
    /** Un Daemon vient d'être CAPTURÉ (n'importe quelle espèce) → signal transitoire pour l'UI
     *  (ex. carrousel d'explication de la génétique au 1er usage). Consommé/effacé par l'UI. */
    justCaught: boolean
    /** NG+ : le MAÎTRE vient d'être battu EN New Game+ → il reste à affronter l'ancienne équipe (combat de fin
     *  de Ligue). Posé au sacre NG+, consommé par l'UI (qui lance le combat après le Hall of Fame). */
    ngplusFinalPending: boolean
    /** NG+ : issue du combat de fin de Ligue contre l'ancienne équipe (trainerId "ngplus:final"). null sinon. */
    ngplusFinalResult: { won: boolean } | null
}

/** Rôle canonique : A = challenger ("player" canonique), B = défié ("enemy" canonique). */
export type PvpRole = "A" | "B"

interface PvpContext {
    battleId: string
    role: PvpRole
    myUserId: string
    oppUserId: string
    oppNickname: string
    /** N° d'échange (incrémenté à chaque tour résolu) → match des actions relayées. */
    seq: number
    myAction: PlayerAction | null
    oppAction: PlayerAction | null
    /** Issue côté MOI (true=gagné, false=perdu, null=en cours). */
    won: boolean | null
    /** Désynchronisation détectée (checksum divergent) → combat à recharger. */
    desync: boolean
    /** PvP de FUSION : l'équipe de combat = des fusions ÉPHÉMÈRES, PAS la vraie équipe.
     *  → à la fin, NE JAMAIS réécrire l'équipe réelle (sinon toMonInstance perd frozenStats/frozenSpd
     *  ET remplace tes Daemons par les fusions). Même garde que `isFactory` du solo. */
    ephemeralTeam?: boolean
}

let storeState: BattleStoreState = { battle: null, evolutions: [], trainer: null, whiteout: false, energySpent: 0, sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, pvpCtx: null, newDexEntry: null, championRun: null, arenaRun: null, chainRematchId: null, pendingLearn: false, duelResult: null, frontierResult: null, stoneReward: null, lavapetitTeaser: null, run3Tip: null, fusioBallOffer: false, loopOffer: false, fusionParentReward: null, fusionSacre: null, fusionDefeat: null, platineSacre: false, platineDefeat: false, megamonarxReveal: false, pnj6TradeOffer: false, justCaught: false, ngplusFinalPending: false, ngplusFinalResult: null }
// LIGUE — meilleurs moments du run en cours (best hit par membre du Conseil 4 + Maître), runtime.
// Upsert par trainerId à chaque victoire de la Ligue ; lus au sacre du Maître pour le Hall of Fame.
const leagueHighlights: Record<string, LeagueHighlight> = {}
const listeners = new Set<() => void>()

// #2 — FUITE anti-spam : compteur de fuites consécutives (session). Chaque fuite RÉUSSIE durcit
// la suivante (100% → -10% par fuite, plancher 30%). Remis à 0 dès qu'on ENGAGE vraiment un
// combat (victoire / défaite / capture) → seul le SPAM de fuites est pénalisé.
let fleeStreak = 0
function wildFleeChance(): number { return Math.max(30, 100 - 10 * fleeStreak) }
/** Remet la fuite à 100% (appelé au soin de l'infirmerie : nouvelle boucle d'explo propre). */
export function resetFleeStreak() { fleeStreak = 0 }

function emit() {
    for (const l of listeners) l()
}

/** Fusionne un patch dans l'état (les champs non fournis sont conservés). */
function setStore(next: Partial<BattleStoreState>) {
    storeState = { ...storeState, ...next }
    emit()
}

// --- Abonnement / lecture (contrat useSyncExternalStore) ---
export function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

export function getSnapshot(): BattleStoreState {
    return storeState
}

// ============================================================
// #8 — PERSISTANCE DU COMBAT (anti-fuite au refresh)
// ------------------------------------------------------------
// Un refresh en plein combat de DRESSEUR ne doit PAS valoir une fuite gratuite (skip d'un boss,
// PV de l'équipe conservés…). On sérialise le combat dans localStorage à chaque tour ; au
// chargement on le REPREND tel quel — BattleState est 100% sérialisable (le RNG vit dans `seed`,
// reconstruit à chaque resolveTurn). Effacé dès la fin du combat. finishBattle ne dépend de
// storeState que via `trainer` + `energySpent` → ces deux-là suffisent à l'instantané.
// EXCLUS : PvP (réseau dual-client, désync) et séries Frontier (orchestration de vagues non
// reprenable ici). FAIL-SAFE : toute relecture invalide efface l'instantané et retombe sur la carte.
// Clé partagée avec storage/sessionKeys (source unique : un reset / le générateur de progression
// doit pouvoir purger l'instantané sans redéclarer la chaîne).
const BATTLE_LS_MAX_AGE_MS = 24 * 3600 * 1000 // au-delà → instantané ignoré (anti-zombie)

function battlePersistable(b: BattleState | null, ctx: TrainerContext | null): boolean {
    if (!b || b.phase === "ended" || b.pvp) return false
    if (ctx?.trainerId?.startsWith("frontier:")) return false // série de vagues : pas reprenable ici
    // ÉPREUVE DE FUSION (Autel, fusion:TRIAL) : bac à sable jetable → pas d'instantané (refresh = on refait, sans reliquat).
    //   La LIGUE DE FUSION (y_fusion_*), elle, EST reprenable : persistBattleSnapshot embarque la DÉFINITION des espèces
    //   ÉPHÉMÈRES (fusions joueur + ennemi) dans l'instantané → resumeBattleFromStorage les ré-enregistre AVANT de valider
    //   (sinon getSpecies=null l'effacerait). Le combat exact (PV des 2 camps + statuts) reprend pile où il en était.
    if (ctx?.trainerId?.startsWith("fusion:")) return false
    return true
}

/** Écrit l'instantané du combat courant (no-op si non reprenable ou hors navigateur). */
function persistBattleSnapshot(): void {
    if (typeof window === "undefined") return
    try {
        const { battle, trainer, energySpent } = storeState
        if (!battlePersistable(battle, trainer) || !battle) { clearBattleSnapshot(); return } // `|| !battle` : narrow TS (battlePersistable garantit déjà non-null). clearBattleSnapshot retire AUSSI le témoin de session.
        // events = file de playback UI du DERNIER tour (déjà vue par le joueur) → on la VIDE dans
        // l'instantané pour reprendre DIRECTEMENT au point de décision (sinon le tour se rejoue).
        const snap = { ...battle, events: [] }
        // LIGUE DE FUSION : les espèces (fusions JOUEUR + ENNEMI) sont ÉPHÉMÈRES (registre mémoire, perdu au reload).
        //   On EMBARQUE leur définition (types/stats/moves) dans l'instantané → resumeBattleFromStorage les ré-enregistre
        //   avant de valider (sinon getSpecies=null l'effacerait). Sprite en data-URI RETIRÉ (poids LS) : le client le
        //   re-résout via son hook / le placeholder Chimère (fusionParents).
        let fusionSpecies: SpeciesData[] | undefined
        if (isFusionLeagueTrainer(trainer?.trainerId)) {
            const seen = new Set<string>(); const chain: SpeciesData[] = []
            // + le RENFORT MINITEL pré-tiré (fusion éphémère) : sa définition doit voyager AUSSI, sinon un reload
            //   pendant un combat de Ligue armé casserait le renfort à son entrée (getSpecies=null).
            const roster = battle.minitelReserve ? [...battle.player.team, ...battle.enemy.team, battle.minitelReserve] : [...battle.player.team, ...battle.enemy.team]
            for (const m of roster) {
                if (seen.has(m.speciesId)) continue
                seen.add(m.speciesId)
                const sp = getSpecies(m.speciesId)
                if (sp) chain.push({ ...sp, sprite: sp.sprite.startsWith("data:") ? "" : sp.sprite })
            }
            fusionSpecies = chain
        }
        // platineKoAtStart voyage AVEC le combat : sans lui, un combat platine repris repartirait d'un compteur
        //   à 0 et le pot-de-vin refacturerait les morts des salles précédentes (cf. platineBribe).
        window.localStorage.setItem(BATTLE_LS_KEY, JSON.stringify({ v: 1, ts: Date.now(), battle: snap, trainer, energySpent, fusionSpecies, platineKoAtStart }))
        // TÉMOIN DE SESSION : posé dans sessionStorage, qui survit à un F5 mais meurt avec l'onglet / la PWA.
        //   C'est lui qui fait la différence entre « rechargé » (on reprend) et « appli fermée puis rouverte »
        //   (on lâche le combat). Cf. data/battleResumePolicy.
        window.sessionStorage.setItem(BATTLE_SESSION_KEY, "1")
    } catch { /* quota / sérialisation : on ignore (au pire = comportement d'avant) */ }
}

/** Efface l'instantané (fin de combat, sortie, ou relecture invalide). */
function clearBattleSnapshot(): void {
    if (typeof window === "undefined") return
    try { window.localStorage.removeItem(BATTLE_LS_KEY) } catch { /* ignore */ }
    try { window.sessionStorage.removeItem(BATTLE_SESSION_KEY) } catch { /* ignore */ }
}

/** REPREND un combat sauvegardé après un refresh. Renvoie true si un combat a été restauré.
 *  À appeler au chargement (après hydratation du joueur). Fail-safe total : efface + ignore si invalide. */
export function resumeBattleFromStorage(): boolean {
    if (typeof window === "undefined" || storeState.battle) return false
    let raw: string | null = null
    try { raw = window.localStorage.getItem(BATTLE_LS_KEY) } catch { return false }
    // PORTE DE SORTIE (Sartay, 02/10) : si l'appli a été FERMÉE depuis l'instantané, on ne remet pas le joueur
    //   dans son combat — on le lâche sur la carte. Le témoin de sessionStorage survit à un F5 et meurt avec
    //   l'onglet, donc un simple rechargement reprend toujours le combat (pas de fuite gratuite au boss).
    //   Sans ça, un combat ni gagnable ni fuyable enfermait le joueur 24 h (vécu par Kingme).
    if (!raw) return false
    let sameSession = false
    try { sameSession = window.sessionStorage.getItem(BATTLE_SESSION_KEY) === "1" } catch { sameSession = false }
    if (battleResumeDecision(true, sameSession) === "release") { clearBattleSnapshot(); return false }
    try {
        const o = JSON.parse(raw) as { v?: number; ts?: number; battle?: BattleState; trainer?: TrainerContext | null; energySpent?: number; fusionSpecies?: SpeciesData[]; platineKoAtStart?: number }
        if (o.v !== 1 || !o.battle) { clearBattleSnapshot(); return false }
        if (typeof o.ts === "number" && Date.now() - o.ts > BATTLE_LS_MAX_AGE_MS) { clearBattleSnapshot(); return false }
        const b = o.battle
        // LIGUE DE FUSION : ré-enregistre les espèces ÉPHÉMÈRES embarquées (fusions joueur + ENNEMI) AVANT la validation
        //   getSpecies ci-dessous — sinon l'instantané serait jugé « mort » et effacé (le combat de Ligue ne reprendrait pas).
        if (o.fusionSpecies?.length) registerCustomSpecies(o.fusionSpecies)
        // Validation défensive : combat en cours, équipes saines, espèces résolubles.
        if (b.phase === "ended" || b.pvp || !b.player?.team?.length || !b.enemy?.team?.length) { clearBattleSnapshot(); return false }
        for (const m of [...b.player.team, ...b.enemy.team]) if (!getSpecies(m.speciesId)) { clearBattleSnapshot(); return false }
        platineKoAtStart = Math.max(0, Math.floor(o.platineKoAtStart ?? 0))
        setStore({ battle: b, trainer: o.trainer ?? null, energySpent: o.energySpent ?? 0, evolutions: [], whiteout: false, pvpCtx: null })
        return true
    } catch { clearBattleSnapshot(); return false }
}

// --- Pont d'ENTRÉES : la coque GameBoy route ses boutons vers le menu de combat ---
export type BattleInput = "up" | "down" | "left" | "right" | "a" | "b"
let battleInputHandler: ((a: BattleInput) => void) | null = null
/** BattleScreen enregistre ici son gestionnaire (curseur) ; null à la sortie. */
export function setBattleInputHandler(fn: ((a: BattleInput) => void) | null) {
    battleInputHandler = fn
}
/** Appelé par YellowDevClient quand un bouton physique est pressé pendant un combat. */
export function dispatchBattleInput(a: BattleInput) {
    battleInputHandler?.(a)
}

// ============================================================
// Actions (mutent l'état via le moteur pur)
// ============================================================

// Le prochain combat sauvage vient-il d'une session de PÊCHE ? (posé par startWildBattle, lu à la capture pour le
//   haut fait « 1ʳᵉ prise »). Réinitialisé à chaque nouveau combat sauvage (false si non-pêche) → aucun faux positif.
let fromFishingBattle = false
export function startWildBattle(playerTeam: MonInstance[], enemyTeam: MonInstance[], seed: number, opts?: { fleeChance?: number; fromFishing?: boolean }) {
    fromFishingBattle = opts?.fromFishing === true
    // Quota PushQuest du jour atteint → capture facilitée pendant le combat.
    let captureModifier = getPlayer().wildCtx?.quotaReached ? QUOTA_CAPTURE_BONUS : 1
    // FUN : pas de bonus quota → la capture dépend de la QUALITÉ (IV) du sauvage (hauts IV = plus dur à attraper).
    if (getGameMode() === "fun") {
        const iv = enemyTeam[0]?.ivs
        const avgIV = iv ? (iv.hp + iv.atk + iv.def + iv.spe + iv.spc) / 5 : 0
        captureModifier = funCaptureFactor(avgIV)
    }
    shinyKoAtStart = new Set(playerTeam.filter((m) => m.currentHp <= 0).map((m) => m.uid))
    const battle = createBattle(playerTeam, enemyTeam, { isWild: true, seed, captureModifier, fleeChance: opts?.fleeChance ?? wildFleeChance(), playerBadgeCount: getPlayer().badges.length, obedienceRun3: effectiveRunWorld() === "run3", evResetCharges: getEvResetCharges() })
    // VŒU DE TASK1 : le génie annonce le shiny du jour en OUVERTURE du combat — c'est là qu'on le voit briller.
    { const m = consumeShinyPopMessage(); if (m) battle.events.unshift({ kind: "message", text: m }) }
    // 🥷 FRÉNÉSIE DU VOLEUR qui démarre (vol 9 commis au run 3, lancée au premier pas de chasse) : annoncée ici, comme le génie.
    { const m = consumeThiefFrenzyStartMessage(); if (m) battle.events.unshift({ kind: "message", text: m }) }
    markThiefFree(battle)
    syncPokedex(battle) // adversaire "vu" dès la rencontre
    setStore({ battle, evolutions: [], trainer: null, whiteout: false, energySpent: 0, sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, newDexEntry: null })
    persistBattleSnapshot() // #8 : instantané anti-fuite (refresh)
}

/** 🥷 COUPS GRATUITS DU VOLEUR (vol 8, Sartay 31/10/2026) : s'il reste des combats offerts (hors règles du run 3), CE combat
 *  l'est — attaques du joueur à 0⚡, annoncé à l'ouverture. Tous les combats y ont droit SAUF la Zone de Combat (l'appelant ne
 *  l'appelle pas) et le PvP (chemin à part). Décompté en fin de combat, seulement si une attaque qui aurait coûté est partie. */
function markThiefFree(battle: BattleState): void {
    const left = thiefFreeFightsUsable()
    if (left <= 0) return
    battle.thiefFree = true
    battle.events.unshift({ kind: "message", text: thiefFreeFightStartLine(left) })
}

/** Daemons DEJA a terre a l'ouverture du combat. Le couloir platine reporte les PV de salle en salle : sans
 *  cette reference, un adversaire se verrait facturer les K.O. de ses predecesseurs. */
/** L'unique dresseur du couloir platine. Toutes les salles le réutilisent — c'est le PNJ qui change de
 *  visage, pas le dresseur. */
export const PLATINE_TRAINER_ID = "y_fusion_platine"

/** Faut-il GRAVER « ce dresseur est battu » dans la save après une victoire ?
 *
 *  OUI pour tout le monde — et les salles de la Ligue classique en DÉPENDENT : c'est ce marqueur qui
 *  déverrouille leur porte de droite (cf. LIGUE_ROOM_TRAINER dans gameStore).
 *
 *  NON pour le couloir platine, et c'est la seule exception. Là-bas, une SEULE salle et un SEUL id de
 *  dresseur servent à toutes les étapes : le marqueur ne dirait pas « j'ai battu ACE », il dirait « j'ai
 *  battu le couloir », et interact() refuserait ensuite tout combat (réplique de défaite sans
 *  pendingTrainerId). Résultat mesuré avant ce correctif : plus aucun adversaire au-delà d'ACE, sacre
 *  inatteignable. La progression du couloir vit dans platineRun (étape + drapeau « battu »), pas dans la save. */
export function persistsDefeatOnWin(trainerId: string): boolean {
    return trainerId !== PLATINE_TRAINER_ID
}

let platineKoAtStart = 0
/** uids DÉJÀ à terre à l'ouverture d'un combat sauvage/dresseur : un Daemon K.O. avant le combat n'a pas
 *  « encaissé » un K.O. pendant. Sert au vœu de Task1 (shiny éphémères), qui use une charge par K.O. SUBI. */
let shinyKoAtStart = new Set<string>()
/** LA PHOTO D'UN SACRE doit pouvoir être REJOUÉE à l'identique : ces trois champs manquaient, et la salle
 *  d'un champion combattait donc plus faiblement que l'équipe dont elle se réclame. Les noms d'attaques sont
 *  la clé (même vocabulaire que `moves` dans FusionChampionMon), pas les ids. */
function freezeMoveTypes(inst: { moveTypeOverride?: Partial<Record<string, string>> }): Record<string, string> | undefined {
    const ov = inst.moveTypeOverride
    if (!ov) return undefined
    const out: Record<string, string> = {}
    for (const [id, t] of Object.entries(ov)) if (t) out[getMove(id)?.name ?? id] = t
    return Object.keys(out).length ? out : undefined
}
function freezeItems(inst: { heldItem?: string; heldItem2?: string }): string[] | undefined {
    const items = [inst.heldItem, inst.heldItem2].filter((x): x is string => !!x)
    return items.length ? items : undefined
}
/** ARTISANE (Sartay, 18/11/2026) — les PIÈCES portées par une chimère, pour la photo de son sacre / de son trône : bornées (I4),
 *  rangées dans l'ordre. Les `stats` de la photo restent GÉNÉTIQUES (sans pièce, I2) ; la salle qui la rejoue repose ces pièces
 *  par-dessus (buildPlatineRoomTeam). Rien (objet vide) pour une chimère sans pièce : la photo est identique à avant. */
function freezePieces(inst: Pick<MonInstance, "signatureItem" | "signatureItem2">): Pick<FusionChampionMon, "signatureItem" | "signatureItem2"> {
    const [p1, p2] = [sanitizePiece(inst.signatureItem), sanitizePiece(inst.signatureItem2)].filter((p): p is NonNullable<typeof p> => !!p)
    return { ...(p1 ? { signatureItem: p1 } : {}), ...(p2 ? { signatureItem2: p2 } : {}) }
}

/** Nom de l'occupant du couloir qui vient de te battre, capturé AVANT la remise à zéro du parcours. */
let platineFoeName: string | null = null
/** Épilogue de l'écran de défaite du couloir, composé AVANT que l'abandon n'efface le registre. */
let platineDefeatLines: string[] | null = null

export function startTrainerBattle(
    playerTeam: MonInstance[],
    enemyTeam: MonInstance[],
    seed: number,
    opts?: { trainerId?: string; reward?: number; aiLevel?: AiLevel; enemyEnergyCap?: number; isRematch?: boolean },
) {
    platineKoAtStart = playerTeam.filter((m) => m.currentHp <= 0).length
    shinyKoAtStart = new Set(playerTeam.filter((m) => m.currentHp <= 0).map((m) => m.uid))
    platineFoeName = null
    platineDefeatLines = null
    const isFrontier = !!opts?.trainerId?.startsWith("frontier:")
    const isDuel = !!opts?.trainerId?.startsWith("duel:") || !!opts?.trainerId?.startsWith("run2ghost:") // reflet / PNJ run-2 d'un autre joueur → XP DOUBLE
    // VŒU DE ZYRAN : armé sur les combats qui engagent sa VRAIE équipe (sauvage + dresseur), pas sur la Zone
    //   de Combat (équipes louées, EV non persistés) ni sur la Ligue de Fusion (chimères éphémères).
    const battle = createBattle(playerTeam, enemyTeam, { isWild: false, seed, aiLevel: opts?.aiLevel, enemyEnergyCap: opts?.enemyEnergyCap, noItems: isFrontier, expMult: isFrontier ? FRONTIER_EXP_MULT : isDuel ? DUEL_EXP_MULT : undefined, playerBadgeCount: getPlayer().badges.length, obedienceRun3: effectiveRunWorld() === "run3", evResetCharges: isFrontier ? 0 : getEvResetCharges() })
    if (!isFrontier) markThiefFree(battle) // 🥷 coups gratuits : jamais en Zone de Combat
    syncPokedex(battle)
    const trainer = opts?.trainerId ? { trainerId: opts.trainerId, reward: opts.reward ?? 0, isRematch: opts.isRematch ?? false } : null
    setStore({ battle, evolutions: [], trainer, whiteout: false, energySpent: 0, sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, newDexEntry: null })
    persistBattleSnapshot() // #8 : instantané anti-fuite (refresh) — dresseurs reprenables
}

// ════════════════ HALL OF FAME — affronter une équipe de champion FIGÉE ════════════════
/** Reconstruit un combattant à partir d'un champion figé (ChampionMon) : stats EXACTES du sacre
 *  (frozenStats → fullStats les renvoie telles quelles) + attaques retrouvées par leur NOM.
 *  ARTISANE (Sartay, 18/11/2026) : la PIÈCE gelée avec lui est reposée sur l'instance, BORNÉE (I4 : la copie vient du serveur
 *  ou de la save) → fullStats l'applique PAR-DESSUS les stats figées (PV toujours, le reste quand le tirage du tour l'allume) et le
 *  moteur la tire à chaque tour, comme pour l'original. Ses PV courants partent alors du PV max RÉEL (pièce PV comprise). Un
 *  champion sans pièce est reconstruit exactement comme avant. */
export function championToInstance(m: ChampionMon, idx: number): MonInstance {
    const moves: MoveSlot[] = m.moves
        .map((name) => getMoveByName(name))
        .filter((mv): mv is NonNullable<ReturnType<typeof getMoveByName>> => !!mv)
        .slice(0, 4)
        .map((mv) => ({ moveId: mv.id, pp: mv.pp, ppMax: mv.pp }))
    if (moves.length === 0) moves.push({ moveId: "charge", pp: 35, ppMax: 35 }) // garde-fou : jamais sans attaque
    const inst: MonInstance = {
        uid: `hof-${idx}-${m.speciesId}`,
        speciesId: m.speciesId,
        nickname: m.nickname,
        level: m.level,
        exp: 0,
        ivs: { hp: 15, atk: 15, def: 15, spe: 15, spc: 15 },
        currentHp: m.stats.hp,
        status: "NONE",
        statusCounter: 0,
        moves,
        shiny: m.shiny,
        frozenStats: { ...m.stats },
        owned: false,
    }
    const piece = sanitizePiece(m.signatureItem)
    if (piece) {
        inst.signatureItem = piece
        const sp = getSpecies(m.speciesId)
        if (sp) inst.currentHp = fullStats(inst, sp).hp // stats figées → l'espèce n'est pas relue, seule la pièce PV compte ici
    }
    return inst
}

/** Gèle une équipe en ChampionMon[] (stats calculées, attaques par nom d'affichage) — même logique que le
 *  snapshot du Hall of Fame, réutilisable (NG+ : fige l'ANCIENNE équipe comme adversaire de fin de Ligue).
 *  ARTISANE (Sartay, 18/11/2026) — I2 : les stats sont calculées SANS AUCUNE pièce (copie sans signatureItem/signatureItem2 ni
 *  drapeaux du tour), puis la pièce que porte le Daemon (déjà effective : le sac la repose sur l'équipe, I1) est attachée à part,
 *  bornée. Sinon la pièce PV compterait deux fois (dans les stats figées, puis par-dessus). Daemon sans pièce : gel identique. */
export function freezeTeam(team: MonInstance[]): ChampionMon[] {
    return team.map((m) => {
        const sp = getSpecies(m.speciesId)
        const bare = { ...m, signatureItem: undefined, signatureItem2: undefined, sigActive: undefined, sigActive2: undefined }
        const s = sp ? fullStats(bare, sp) : { hp: 0, atk: 0, def: 0, spe: 0, spc: 0 }
        const piece = sanitizePiece(m.signatureItem)
        return {
            speciesId: m.speciesId,
            nickname: m.nickname,
            level: m.level,
            shiny: m.shiny,
            stats: { hp: s.hp, atk: s.atk, def: s.def, spe: s.spe, spc: s.spc },
            moves: m.moves.map((slot) => getMove(slot.moveId)?.name ?? slot.moveId),
            ...(piece ? { signatureItem: piece } : {}),
        }
    })
}

/** Lance un combat amical contre l'équipe de champion FIGÉE (Hall of Fame). Sans sac (noItems), IA la plus
 *  maligne ("hof"), aucune récompense ni XP (challenge pur). `label` identifie le combat (ligue/arène). */
export function startHofBattle(label: string, champTeam: ChampionMon[], expMult = 0, championReward = false): boolean {
    const playerTeam = getPlayer().team
    if (playerTeam.length === 0 || champTeam.length === 0) return false
    if (!playerTeam.some((m) => m.currentHp > 0)) return false // équipe K.O. → soigne d'abord
    // CAP anti-cadeau : les combats vs équipes de JOUEURS du palmarès (champ:, ×1,5 XP) sont limités à 3/jour. On compte
    //   les LANCEMENTS (pas les victoires) → perdre ne permet pas de relancer à l'infini. Les combats hof: (Ligue) = libres.
    if (championReward && champBattlesLeft() <= 0) return false
    const enemyTeam = champTeam.map((m, i) => championToInstance(m, i))
    const seed = (Math.floor(Math.random() * 0x7fffffff) ^ (playerTeam.length * 2654435761)) >>> 0
    // expMult : 0 = Ligue/HoF (challenge pur, défaut) ; 2 = arène du prochain objectif (Panthéon) ; 1 = 1 cran au-dessus.
    const battle = createBattle(playerTeam, enemyTeam, { isWild: false, seed, aiLevel: "hof", noItems: true, expMult, playerBadgeCount: getPlayer().badges.length })
    markThiefFree(battle)
    syncPokedex(battle)
    // champ: = rematch d'une team JOUEUR du palmarès (récompense Super Ball + baie run2+) ; hof: = Ligue/HoF (pas de cadeau).
    setStore({ battle, evolutions: [], trainer: { trainerId: `${championReward ? "champ" : "hof"}:${label}`, reward: 0, isRematch: false }, whiteout: false, energySpent: 0, sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, newDexEntry: null })
    if (championReward) recordChampBattle() // compte le lancement (cap 3/jour)
    persistBattleSnapshot()
    return true
}

/** ENTRAÎNEMENT chez un CHEF DE CLAN (Chapelle de Nouillon). Équipe du chef 100 % de son type, taille = celle du
 *  joueur, niveau slot par slot avec CLIQUET (le pic mémorisé par run ne redescend jamais → pas de sandbag), builds
 *  « elite » (EV + points Saiyan), IA "hof", AS (finale du clan, roster[dernier]) au 6ᵉ slot dès l'équipe pleine.
 *  XP ×2 (mon clan) / ×3 (rival) ; coût des attaques ×3 chez un rival. UN entraînement par clan et par jour : le
 *  marqueur journalier est posé ICI, à l'ouverture — une DÉFAITE consomme quand même la journée (pas de retry). */
export function startClanChiefBattle(clan: ClanKey, today: string): boolean {
    const player = getPlayer()
    const playerTeam = player.team
    if (playerTeam.length === 0 || !playerTeam.some((m) => m.currentHp > 0)) return false // K.O. → soigne d'abord
    const own = getClan() === clan
    const expMult = own ? 2 : 3
    const costMult = own ? 1 : 3
    const roster = CLANS[clan].roster
    const peaks = getClanTrainPeaks(clan)
    const newPeaks: number[] = peaks.slice()
    const enemyTeam: MonInstance[] = playerTeam.map((mine, i) => {
        const baseId = baseSpeciesOf(roster[Math.min(i, roster.length - 1)]) // roster[dernier] = finale du clan (l'AS)
        const lvl = Math.max(peaks[i] ?? 0, mine.level, 5) // cliquet : jamais sous le pic déjà opposé ce run
        newPeaks[i] = lvl
        const speciesId = npcSpeciesAtLevel(baseId, lvl) // stade naturel pour ce niveau (souche aux bas niveaux ; Mégalithe au 80)
        return createMonInstance(speciesId, lvl, { owned: false, ...trainerBoost(speciesId, lvl, "elite") })
    })
    setClanTrainPeaks(clan, newPeaks)
    setDailyMarker(`clan_train_${clan}_`, clanTrainDailyMarker(clan, today))
    const seed = (Math.floor(Math.random() * 0x7fffffff) ^ (playerTeam.length * 2654435761)) >>> 0
    const battle = createBattle(playerTeam, enemyTeam, { isWild: false, seed, aiLevel: "hof", noItems: false, expMult, costMult, playerBadgeCount: player.badges.length })
    markThiefFree(battle) // offert même chez un clan rival (le ×3 ne s'applique pas à 0)
    syncPokedex(battle)
    setStore({ battle, evolutions: [], trainer: { trainerId: `clan_train_${clan}`, reward: 0, isRematch: false }, whiteout: false, energySpent: 0, sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, newDexEntry: null })
    persistBattleSnapshot()
    return true
}

/** Combat de FUSION où le joueur pilote une équipe ÉPHÉMÈRE (Autel : épreuve `fusion:*` ; Ligue de Fusion `y_fusion_*`).
 *  → l'équipe RÉELLE n'est jamais réécrite (setTeam/évolution sautés) et une défaite ne provoque PAS de whiteout
 *  (la vraie équipe n'a pas combattu). NB : `y_fusion_*` passe quand même par markTrainerDefeated (le gating de la
 *  Ligue), car la branche `fusion:` de finishBattle ne matche QUE le préfixe littéral `fusion:`. */
export function isFusionBattleTrainer(trainerId?: string): boolean {
    return trainerId?.startsWith("fusion:") === true || trainerId?.startsWith("y_fusion_") === true
}

/** LIGUE DE FUSION seule (salles y_fusion_*) — EXCLUT l'épreuve de l'Autel (fusion:TRIAL) et le PvP. Sert au reversement
 *  d'XP aux parents : seuls les combats de la VENUE de la Ligue font progresser les vrais Daemons du joueur. */
export function isFusionLeagueTrainer(trainerId?: string): boolean {
    return trainerId?.startsWith("y_fusion_") === true
}

/** ÉPREUVE DE FUSION (Autel de la Chimère) : le joueur PILOTE une équipe FUSIONNÉE éphémère (`fusionTeam`) contre
 *  une équipe IA. Combat SANDBOX : trainerId "fusion:TRIAL" → aucune écriture save (garde no-write-back ci-dessous),
 *  aucune XP, aucune capture, aucun objet. L'UI enregistre l'espèce custom AVANT (buildFusion) et la retire APRÈS
 *  (disposeFusion). Les 2 Daemons parents ne sont JAMAIS touchés (ils ne sont pas dans fusionTeam). */
export function startFusionTrialBattle(fusionTeam: MonInstance[], enemyTeam: MonInstance[], seed: number): boolean {
    if (fusionTeam.length === 0 || enemyTeam.length === 0) return false
    const battle = createBattle(fusionTeam, enemyTeam, { isWild: false, seed, aiLevel: "hof", noItems: true, expMult: 0, playerBadgeCount: getPlayer().badges.length })
    // 🥷 Pas de coups gratuits ici : ce bac à sable se quitte sans fin de combat (« QUITTER LE TEST »), ils n'y seraient jamais décomptés.
    // Pas de syncPokedex : l'épreuve ne marque AUCUN Pokédex (bac à sable). Le garde interne de syncPokedex couvre les tours suivants.
    setStore({ battle, evolutions: [], trainer: { trainerId: "fusion:TRIAL", reward: 0, isRematch: false }, whiteout: false, energySpent: 0, sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, newDexEntry: null })
    persistBattleSnapshot()
    return true
}

/** LIGUE DE FUSION : le joueur PILOTE son équipe de fusions (roster) contre l'équipe FUSIONNÉE d'un dresseur
 *  `y_fusion_*`. IA "hof" (OBLIGATOIRE : les fusions ont une Déf Spé séparée `frozenSpd` que seul le scorer hof lit),
 *  aucune XP/objet, AUCUN Pokédex (éphémère). Le trainerId `y_fusion_*` déclenche markTrainerDefeated (gating de la
 *  Ligue), mais isFusionBattleTrainer protège la vraie équipe (0 réécriture) et évite le whiteout. L'appelant
 *  enregistre/détruit les espèces éphémères (buildFusion/disposeFusion) des DEUX camps. */
export function startFusionLeagueBattle(fusionTeam: MonInstance[], enemyTeam: MonInstance[], seed: number, trainerId: string, aiLevel: AiLevel = "hof"): boolean {
    if (fusionTeam.length === 0 || enemyTeam.length === 0 || !trainerId.startsWith("y_fusion_")) return false
    // ⚠️ LE COULOIR PLATINE PASSE PAR ICI, PAS PAR startTrainerBattle. Le compteur de K.O. d'ouverture n'était
    //   posé que là-bas : il gardait donc la valeur d'un combat précédent (ou 0), et le pot-de-vin refacturait
    //   à chaque salle les morts des salles d'avant. On mesure le GAUNTLET (les chimères), qui est l'équipe
    //   réellement engagée ici — et pas l'équipe du sac, que startTrainerBattle mesurait.
    platineKoAtStart = fusionTeam.filter((m) => m.currentHp <= 0).length
    // …et on OUBLIE le combat precedent : ces deux variables de module alimentent l ecran de defaite, et une
    //   valeur restee de la salle d avant afficherait le mauvais vainqueur (« vaincu par Jacanon » apres une
    //   chute contre WILL) et un epilogue platine sur une defaite de Ligue classique.
    platineFoeName = null
    platineDefeatLines = null
    // expMult:1 → les fusionnés gagnent de l'XP → creditFusionParents en reverse la moitié aux 2 VRAIS parents
    //   (XP différé). Sans effet sur le fusionné lui-même (frozenStats figées, learnset à 1 niveau, pas d'évo).
    // aiLevel : "elite" (Conseil des Chimères = gauntlet, ne switch JAMAIS) vs "hof" (LANCE/Dieu Spaghetti = boss,
    //   PEUVENT switcher). Les deux partagent scoreMovesHof (gère la Déf Spé séparée des fusions).
    // SAC AUTORISÉ (comme la Ligue des runs 1/2/3) : noItems=false → le joueur peut soigner/désenvoûter ses fusions
    //   en combat (potion/antidote/antigel…). Indispensable car le gauntlet transporte HP+STATUT de salle en salle et
    //   il n'existe aucun autre soin (onglet Équipe fusion = lecture seule) → sinon gel/toxik = wipe garanti. Le défi
    //   reste entier : objets FINIS, aucun soin gratuit entre salles. applyItem cible le mon actif (= la fusion).
    const battle = createBattle(fusionTeam, enemyTeam, { isWild: false, seed, aiLevel, noItems: false, expMult: 1, playerBadgeCount: getPlayer().badges.length })
    markThiefFree(battle)
    setStore({ battle, evolutions: [], trainer: { trainerId, reward: 0, isRematch: false }, whiteout: false, energySpent: 0, sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, newDexEntry: null })
    persistBattleSnapshot()
    return true
}

/** NG+ — COMBAT DE FIN DE LIGUE contre l'ancienne équipe (figée en ChampionMon[]). VRAI combat : XP normale,
 *  sac autorisé, IA la plus maligne ("hof"). Adversaire owned:false (incapturable, stats gelées). Retourne
 *  false si l'équipe du joueur est vide/K.O. (soigner d'abord) ou pas d'ancienne équipe. */
export function startNgPlusFinalBattle(oldTeam: ChampionMon[]): boolean {
    const playerTeam = getPlayer().team
    if (playerTeam.length === 0 || oldTeam.length === 0) return false
    if (!playerTeam.some((m) => m.currentHp > 0)) return false // équipe K.O. → soigne d'abord
    const enemyTeam = oldTeam.map((m, i) => championToInstance(m, i))
    const seed = (Math.floor(Math.random() * 0x7fffffff) ^ (playerTeam.length * 40503)) >>> 0
    // Pas d'expMult:0 → XP NORMALE (choix de Sartay). Pas de noItems → sac autorisé (vrai combat).
    const battle = createBattle(playerTeam, enemyTeam, { isWild: false, seed, aiLevel: "hof", playerBadgeCount: getPlayer().badges.length })
    markThiefFree(battle)
    syncPokedex(battle)
    setStore({ battle, evolutions: [], trainer: { trainerId: "ngplus:final", reward: 0, isRematch: false }, whiteout: false, energySpent: 0, sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, newDexEntry: null, ngplusFinalPending: false })
    persistBattleSnapshot()
    return true
}

/** RUN 3 — combat contre le BOSS d'arène = équipe de JOUEUR FIGÉE, tronquée à la taille de l'arène
 *  (run3ArenaBossTeam). On garde le trainerId du boss (y_arena_druide, …) → finishBattle attribue le badge +
 *  le palier d'énergie normalement. VRAI combat (XP, sac). false si équipe joueur vide/K.O. ou boss introuvable. */
export function startRun3BossBattle(badge: string, bossTrainerId: string): boolean {
    const enemyChamp = run3ArenaBossTeam(badge)
    if (enemyChamp.length === 0) return false
    const playerTeam = getPlayer().team
    if (playerTeam.length === 0 || !playerTeam.some((m) => m.currentHp > 0)) return false // équipe K.O. → soigne d'abord
    const enemyTeam = enemyChamp.map((m, i) => championToInstance(m, i))
    const seed = (Math.floor(Math.random() * 0x7fffffff) ^ (playerTeam.length * 2246822519)) >>> 0
    const battle = createBattle(playerTeam, enemyTeam, { isWild: false, seed, aiLevel: "hof", playerBadgeCount: getPlayer().badges.length })
    markThiefFree(battle) // run 3 : sans effet (le pouvoir y dort) ; gardé pour que la règle « tout sauf PvP et Zone de Combat » se lise partout
    syncPokedex(battle)
    setStore({ battle, evolutions: [], trainer: { trainerId: bossTrainerId, reward: 0, isRematch: false }, whiteout: false, energySpent: 0, sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, newDexEntry: null })
    persistBattleSnapshot()
    return true
}

/** Énergie de combat : reps déjà dépensés ce combat + plafond (selon badges). */
export function getBattleEnergy(): { spent: number; cap: number } {
    return { spent: storeState.energySpent, cap: battleEnergyCap(getPlayer().badges.length) }
}

/** trainerId du combat courant (null en combat sauvage / hors combat). Lu par l'UI pour reconnaître un combat
 *  particulier — ex. l'ÉPREUVE DE FUSION `fusion:TRIAL` (bac à sable) où on autorise un abandon sans pénalité.
 *  Sûr à lire pendant le rendu : `trainer` est posé/effacé ATOMIQUEMENT avec `battle` (même setStore). */
export function getBattleTrainerId(): string | null {
    return storeState.trainer?.trainerId ?? null
}

// ═══════ 📟 MINITEL (perk vœu) — renfort 7e Daemon à la chute du dernier ═══════
/** Préfixe d'uid du RENFORT MINITEL : instance ÉPHÉMÈRE (jamais persistée). Le retrait avant écriture save s'appuie
 *  dessus (stripMinitelReserve) → le 7e emprunté ne rejoint JAMAIS l'équipe réelle ni la boîte. */
const MINITEL_UID_PREFIX = "minitel__"
function isMinitelReserveUid(uid: string): boolean { return uid.startsWith(MINITEL_UID_PREFIX) }
/** Retire le renfort MINITEL d'une liste d'équipe AVANT toute écriture save (idempotent, no-op sans renfort). */
function stripMinitelReserve<T extends { uid: string }>(team: readonly T[]): T[] { return team.filter((m) => !isMinitelReserveUid(m.uid)) }

/** 📟 Appels du MINITEL DU VOLEUR utilisables dans CE combat : jamais à l'épreuve de fusion de l'Autel (bac à sable qu'on quitte
 *  sans fin de combat : l'appel n'y serait jamais décompté). Le vœu de Task1, illimité, n'est pas concerné. */
function thiefMinitelCallsHere(): number { return storeState.trainer?.trainerId?.startsWith("fusion:") ? 0 : thiefMinitelCalls() }
/** État MINITEL pour l'UI (perk débloqué ? déjà armé ce combat ? peut-on armer maintenant ?). `calls` : appels restants du
 *  MINITEL DU VOLEUR (vol 7 ; 0 sous les règles du run 3), null quand c'est le vœu entier (Task1 : illimité). */
export function getMinitelState(): { unlocked: boolean; armed: boolean; canArm: boolean; calls: number | null } {
    const b = storeState.battle
    const calls = isMinitelUnlocked() ? null : thiefMinitelCallsHere()
    const unlocked = calls === null || calls > 0
    const armed = !!b?.minitelArmed
    // Armable : perk + combat en cours + pas déjà armé/utilisé + PAS de PvP (désync) + une source de renfort dispo.
    const canArm = unlocked && !!b && b.phase !== "ended" && !b.pvp && !armed && !b.minitelUsed && minitelReserveAvailable()
    return { unlocked, armed, canArm, calls }
}

/** Y a-t-il un renfort disponible à appeler ? PC non vide (combat normal) OU une fusion créée non engagée (Ligue de Fusion). */
function minitelReserveAvailable(): boolean {
    if (isFusionLeagueTrainer(storeState.trainer?.trainerId)) return availableFusionReserves().length > 0
    return getPlayer().pc.length > 0
}

/** Paires de fusion du roster DÉJÀ CRÉÉES et NON ENGAGÉES dans l'équipe de combat courante (Ligue de Fusion). */
function availableFusionReserves(): { a: string; b: string }[] {
    const b = storeState.battle
    const fielded = new Set((b?.player.team ?? []).map((m) => m.speciesId))
    const all = [...getPlayer().team, ...getPlayer().pc]
    return getPlayer().fusionRoster.filter((p) => {
        if (p.a === p.b) return false
        if (fielded.has(`fusion_${p.a}_${p.b}`)) return false // espèce éphémère déterministe (fusionSpeciesId) déjà en jeu
        return !!all.find((m) => m.uid === p.a) && !!all.find((m) => m.uid === p.b) // les 2 parents existent encore
    })
}

/** 📟 ARMER l'appel MINITEL : tire AU HASARD le 7e renfort (PC, ou fusion créée non engagée en Ligue de Fusion), le
 *  stashe sur l'état de combat (éphémère, uid préfixé) → il débarquera à la chute du dernier Daemon. Une fois/combat.
 *  Refuse en PvP (désync : simulation miroir). Renvoie un message pour l'UI, ou null si impossible. */
export function armMinitel(): string | null {
    const b = storeState.battle
    if (!b || b.phase === "ended" || b.minitelArmed || b.minitelUsed) return null
    if (!isMinitelUnlocked() && thiefMinitelCallsHere() <= 0) return null // ni le vœu de Task1, ni d'appel du Voleur ici
    if (b.pvp) return "📟 …tût tût tût. Pas de réseau MINITEL en plein duel PvP !"
    let reserve: MonInstance | null = null
    if (isFusionLeagueTrainer(storeState.trainer?.trainerId)) {
        const avail = availableFusionReserves()
        if (!avail.length) return "📟 Aucune fusion créée disponible à appeler (elles sont déjà toutes en jeu)."
        const pick = avail[Math.floor(Math.random() * avail.length)]
        const all = [...getPlayer().team, ...getPlayer().pc]
        const pa = all.find((m) => m.uid === pick.a)!, pb = all.find((m) => m.uid === pick.b)!
        reserve = buildFusion(pa, pb).instance
    } else {
        const pc = getPlayer().pc
        if (!pc.length) return "📟 Ton PC est vide — aucun Daemon à appeler en renfort !"
        reserve = { ...pc[Math.floor(Math.random() * pc.length)] }
    }
    // Copie ÉPHÉMÈRE : uid préfixé (jamais persistée) + PV pleins (le renfort arrive frais). moves clonés pour ne pas
    //   partager la réf des PP avec l'original du PC.
    const sp = getSpecies(reserve.speciesId)
    const fresh: MonInstance = {
        ...reserve,
        uid: `${MINITEL_UID_PREFIX}${reserve.uid}`,
        currentHp: sp ? fullStats(reserve, sp).hp : reserve.currentHp,
        status: "NONE", statusCounter: 0,
        moves: reserve.moves.map((mv) => ({ ...mv, pp: mv.ppMax })),
    }
    setStore({ battle: { ...b, minitelArmed: true, minitelReserve: fresh } })
    persistBattleSnapshot()
    return `📟 Appel passé ! Un renfort mystère décrochera si ton dernier Daemon tombe…`
}

/** Coût en reps de l'attaque du Daemon actif (0 si introuvable). `mon` : override le Daemon dont on calcule le coût
 *  (PvP : le mon LOCAL peut être côté "enemy" si on est le joueur B ; sinon défaut = b.player). */
function moveCostRepsForAction(b: BattleState, moveIndex: number, mon?: MonInstance, ignoreThiefFree = false): number {
    // 🥷 COUPS GRATUITS DU VOLEUR (vol 8) : tout le combat est offert. `ignoreThiefFree` → ce que l'attaque AURAIT coûté (décompte).
    if (b.thiefFree && !ignoreThiefFree) return 0
    const me = mon ?? b.player.team[b.player.activeIndex]
    const slot = me?.moves[moveIndex]
    if (!me || !slot) return 0
    const hpFrac = me.currentHp / Math.max(1, maxHpOf(me)) // Patience : coût ∝ puissance réelle (PV bas → plus cher)
    // RUN 3 (concours) : coût UNIFORME (quota étalon) → INDÉPENDANT des reps du jour du joueur, pour que la
    //   compétition soit ÉGALE pour tous (un petit jour ne donne plus des attaques moins chères). Hors run 3 :
    //   coût scalé par le quota IRL (mercy des petits jours). effectiveRunWorld couvre aussi le rejeu run 3 (bulle).
    // FUN : coût piloté par les BADGES (0→30 … 4+→150, plafonné à 150), pas par les reps du jour (absents). run3 garde la priorité (compet égale).
    const quota = effectiveRunWorld() === "run3"
        ? QUOTA_STD
        : getGameMode() === "fun"
            ? playerAttackQuota(gymBadgeCount(getPlayer().badges)) // ⚓ hors badge du bateau : l'Électrik ne coûte pas plus cher qu'avant
            : effectiveQuota(getPlayer().wildCtx?.quota)
    // VŒU DE LAURA : sa courbe de coût monte jusqu'au niveau 80 (plafond 13) au lieu de saturer à 60/10.
    //   Ce site est le SEUL qui facture le joueur, et moveCostForDisplay en est le miroir — l'affichage suit
    //   donc automatiquement. L'ennemi, lui, ne paie pas de reps : son estimation côté IA reste intacte.
    const base = attackCost(getMove(slot.moveId), me.level, quota, hpFrac, isAttackCostExtended())
    // VŒU MAUDIT (Jacanon) : ×10 ; ENTRAÎNEMENT clan RIVAL : ×3 (b.costMult) — composés si les deux sont actifs.
    return base * (isAbundanceCurseActive() ? 10 : 1) * (b.costMult ?? 1)
}

/** Coût AFFICHÉ (UI) de l'attaque du slot `moveIndex` du Daemon actif — MIROIR EXACT de la déduction réelle
 *  (inclut costMult ×3 entraînement rival, vœu maudit ×10, quota run3/fun). Source de vérité unique pour BattleScreen. */
export function moveCostForDisplay(moveIndex: number): number {
    // getDisplayBattle() = vue LOCALE (swappée pour le joueur B en PvP) → le coût affiché correspond au mon du JOUEUR,
    //   cohérent avec la déduction réelle (submitPvpAction lit battle[mySide]). En solo, identique à storeState.battle.
    const b = getDisplayBattle()
    return b ? moveCostRepsForAction(b, moveIndex) : 0
}

/** 🌩️ RANCŒUR CÉLESTE — refus qui ne coûtent RIEN (ni Ball, ni énergie, ni tour, ni tirage) et se LISENT : viser un sauvage
 *  invisible, ou relancer Rancœur Céleste en étant déjà invisible. L'écran grise déjà ces choix : ceci est le filet.
 *  `side` = camp du joueur LOCAL (l'invité B d'un PvP joue côté "enemy"). */
function vanishRefusal(b: BattleState, action: PlayerAction, side: SideId = "player"): string | null {
    const foeSide: SideId = side === "player" ? "enemy" : "player"
    const me = b[side].team[b[side].activeIndex], foe = b[foeSide].team[b[foeSide].activeIndex]
    if (action.kind === "ball" && b.isWild && foe && isVanished(foe)) return VANISH_LINES.ballRefused(displayName(foe), getItem(action.itemId)?.name ?? "Ball")
    if (action.kind === "move" && action.moveIndex !== STRUGGLE_INDEX && me && isVanished(me) && isVanishMove(getMove(me.moves[action.moveIndex]?.moveId ?? "")))
        return VANISH_LINES.recastRefused(displayName(me))
    return null
}
/** Affiche un refus SANS résoudre de tour : NOUVEL objet `battle` (même état, même seed, même tour) dont la file ne contient
 *  que ce message → l'écran le rejoue puis rend la main. (Sans nouvel objet, l'écran resterait figé : cf. actedRef.) */
function showRefusal(b: BattleState, text: string): void {
    setStore({ battle: { ...b, events: [{ kind: "message", text }] } })
}

/** 🔒 VERROU DE CHARGE (Sartay, 01/11/2026 : « obligé de finir Tunnel ou Vol ») — un Daemon en pleine charge (Tunnel, Vol, Mitra-Poing,
 *  Surtension…) doit LIBÉRER sa décharge ; seul un rappel l'annule (le moteur la force déjà, en solo comme en PvP). Ici, AVANT toute
 *  facturation ou consommation : une autre attaque DEVIENT la décharge (on paie ce qui part vraiment) ; une Ball, un objet ou la
 *  fuite sont refusés sans rien consommer (avant, la Ball ou la potion quittait le sac pour rien). La Charge Désespérée reste
 *  telle quelle (gratuite : le moteur la remplace par la décharge). `side` = camp du joueur LOCAL (l'invité B d'un PvP = "enemy"). */
function chargeLock(b: BattleState, action: PlayerAction, side: SideId = "player"): { action: PlayerAction; refusal?: string } {
    const me = b[side].team[b[side].activeIndex]
    if (!me?.chargingMove || b.forcedSwitch === side || b.enemySendOut) return { action }
    const ci = me.moves.findIndex((m) => m.moveId === me.chargingMove)
    if (ci < 0) return { action } // move disparu : le moteur déverrouille (soupape)
    if (action.kind === "move") return { action: action.moveIndex === STRUGGLE_INDEX ? action : { kind: "move", moveIndex: ci } }
    if (action.kind === "ball" || action.kind === "item" || action.kind === "run")
        return { action, refusal: `${displayName(me)} doit finir ${getMove(me.chargingMove)?.name ?? "son attaque"} ! Seul un changement de Daemon l'interrompt.` }
    return { action }
}

export function submitPlayerAction(action: PlayerAction) {
    const battle = storeState.battle
    // Défense-en-profondeur : après la fin d'un combat, storeState.battle reste l'objet ENDED (non null) → sans le
    //   garde `phase === "ended"`, une soumission d'action re-déclencherait finishBattle (double XP/badge, et surtout
    //   une 2ᵉ tentative Ukognofy consommée à tort). Aucun chemin UI ne le fait aujourd'hui (fin de combat → seule
    //   l'option QUITTER), mais on ferme la porte à toute future coque d'entrée. Pur early-return, save-safe.
    if (!battle || battle.phase === "ended") return
    // Combat PvP : chemin réseau dédié (pas d'IA, résolution dual-déterministe).
    if (storeState.pvpCtx) { submitPvpAction(action); return }
    // 🔒 VERROU DE CHARGE : autre attaque → la décharge (facturée elle) ; Ball / objet / fuite → refus lisible, rien de consommé.
    { const lk = chargeLock(battle, action); if (lk.refusal) { showRefusal(battle, lk.refusal); return } action = lk.action }
    // VŒU DU GÉNIE : Balls VERROUILLÉES tant que le quota d'⚡ n'est pas dépensé → refus AUTORITAIRE avant toute
    //   consommation/stat/tour (backstop du grisage UI). Couvre TOUTES les Balls (kind==="ball").
    if (action.kind === "ball" && isBallLocked()) return
    // MODE GENÈSE : Ball VERROUILLÉE jusqu'à la victoire à la Ligue de Fusion (refus autoritaire, avant consommation/tour).
    if (action.kind === "ball" && genesisCaptureLocked()) return
    // 🌩️ RANCŒUR CÉLESTE : Ball sur un sauvage invisible / relance en étant invisible → refus lisible, AVANT de consommer la
    //   Ball ou de facturer l'attaque (aucun tour joué).
    { const r = vanishRefusal(battle, action); if (r) { showRefusal(battle, r); return } }
    // Lancer une Ball consomme l'objet de l'inventaire (réussite ou non).
    if (action.kind === "ball" && !consumeItem(action.itemId)) return
    if (action.kind === "ball") bumpStat("ballsUsed") // STAT : ball lancée
    // Utiliser un objet de soin le consomme aussi.
    if (action.kind === "item" && !consumeItem(action.itemId)) return
    if (action.kind === "item") { const c = getItem(action.itemId)?.category; if (c === "HEAL" || c === "STATUS_HEAL") { bumpStat("potionsUsed"); if (storeState.trainer?.trainerId?.startsWith("y_ligue_")) bumpLeaguePotions() } } // STAT : potion/soin ; +leaguePotions si combat de Ligue (malus score maîtrise)
    // BÉNÉDICTION barman (SECRET, solo) : boire une POTION (soin) déclenche l'effet en attente sur le
    // Daemon ACTIF — esquive ×2 (précision adverse ÷2 via stages.eva) ou crit garanti au prochain coup.
    if (action.kind === "item" && getItem(action.itemId)?.category === "HEAL") {
        const bless = consumeBattleBlessing()
        if (bless) {
            const m = battle.player.team[battle.player.activeIndex]
            if (m) {
                if (bless === "eva") m.stages.eva = Math.max(-6, Math.min(6, (m.stages.eva ?? 0) + 3))
                else if (bless === "crit") m.nextCritGuaranteed = true
            }
        }
    }
    // Attaque normale : coûte des reps (la Charge Désespérée, index sentinelle, est gratuite).
    let paidMoveCost = 0
    let repsBeforeBilling = 0 // solde juste avant la facture : un remboursement (#4) n'y redescend jamais en dessous
    if (action.kind === "move" && action.moveIndex !== STRUGGLE_INDEX) {
        // RUN 3 — DERNIÈRE ATTAQUE : si l'énergie restante ne couvre plus le prix, l'attaque coûte tout ce qui reste (cf.
        //   run3LastAttackPay ; l'écran de combat affiche le même montant).
        const cost = run3LastAttackPay(moveCostRepsForAction(battle, action.moveIndex), getPlayer().reps, effectiveRunWorld() === "run3")
        if (cost > 0) {
            // Cap d'énergie PAR COMBAT (relevé par les badges d'arène).
            const cap = battleEnergyCap(getPlayer().badges.length)
            if (storeState.energySpent + cost > cap) return // plus d'énergie ce combat (UI grise déjà)
            repsBeforeBilling = getPlayer().reps
            if (!spendReps(cost)) return                    // solde global insuffisant
            // VOLET « reps en Ligue » : si ce combat est un affrontement de Ligue (y_ligue_*), on compte aussi ces
            //   reps à part (miroir de energySpent : bump ici, pas de dé-bump au refund #4 → cohérent avec energyConsumed).
            if (storeState.trainer?.trainerId?.startsWith("y_ligue_")) bumpStat("leagueEnergySpent", cost)
            storeState = { ...storeState, energySpent: storeState.energySpent + cost }
            paidMoveCost = cost
        }
    }
    // 🧞 VŒU « CAPTURES GARANTIES » (Kingme) : tant qu'il reste des charges, un lancer de Ball est garanti (drapeau lu par le
    //   moteur) ; une charge part à chaque CAPTURE réussie (un lancer bloqué — fusion sans Fusio-Ball — ne coûte rien).
    const genieCatch = action.kind === "ball" && genieCatchCharges() > 0
    // 🥷 CAPTURES GARANTIES DU VOLEUR (vol 5) : prennent le relais quand le génie n'en a plus — une charge par capture RÉUSSIE, et
    //   seulement quand la garantie change quelque chose (jamais sur une fusion, un unique déjà possédé, une Ball déjà sûre).
    const thiefCatch = action.kind === "ball" && !genieCatch && thiefCatchCharges() > 0 && catchGuaranteeDecisive(battle, action.itemId)
    const next = thiefCatch
        ? resolveTurn({ ...battle, genieCatchGuaranteed: true, catchGuaranteeBy: "thief" }, action)
        : resolveTurn(genieCatch ? { ...battle, genieCatchGuaranteed: true } : battle, action)
    if (genieCatch) { if (next.outcome === "caught") consumeGenieCatchCharge(); next.genieCatchGuaranteed = false }
    if (thiefCatch) {
        if (next.outcome === "caught") next.events.push({ kind: "message", text: thiefCatchUsedLine(consumeThiefCatch()) })
        next.genieCatchGuaranteed = false; next.catchGuaranteeBy = undefined
    }
    // 📟 MINITEL DU VOLEUR (vol 7) : le renfort vient d'arriver → le compte s'affiche ici, dans le combat (décompté en fin de combat).
    if (!battle.minitelUsed && next.minitelUsed && !isMinitelUnlocked()) next.events.push({ kind: "message", text: thiefMinitelUsedLine(Math.max(0, thiefMinitelCalls() - 1)) })
    // 🥷 COUPS GRATUITS (vol 8) : le combat sera décompté (en fin de combat) dès qu'est PARTIE une attaque qui aurait coûté ; ce
    //   qu'elle aurait coûté est gardé : le cadeau croisé d'un duel-reflet se calcule dessus, pas sur zéro.
    if (battle.thiefFree && action.kind === "move" && action.moveIndex !== STRUGGLE_INDEX && next.lastPlayerActed !== false) {
        const would = moveCostRepsForAction(battle, action.moveIndex, undefined, true)
        if (would > 0) { next.thiefFreeCounted = true; next.thiefFreeWould = (battle.thiefFreeWould ?? 0) + would }
    }
    // #4 : l'attaque n'est jamais partie (Daemon mis K.O. avant d'agir, adversaire plus rapide ; ou HARA-KIRI² déclenché
    // avant elle) → on REMBOURSE les reps. Pas de double peine : on ne paie que les attaques réellement lancées.
    // 🌩️ RANCŒUR CÉLESTE : l'action d'un Daemon INVISIBLE qui échoue à surgir (1 fois sur 2) est JOUÉE → jamais remboursée.
    if (paidMoveCost > 0 && next.lastPlayerActed === false) {
        refundReps(paidMoveCost, repsBeforeBilling) // SA propre énergie (attaque non partie), même en run 3 ; sans rogner un surplus au-dessus du cap
        storeState = { ...storeState, energySpent: Math.max(0, storeState.energySpent - paidMoveCost) }
    }
    // ZONE DE COMBAT — FÉTICHES (Daemon + attaque) du Dôme, de la Tour et de l'Usine, comptés ICI, au chemin SOLO où ces
    //   combats se jouent. Le comptage du Dôme ne vivait que dans le chemin PvP (jamais emprunté par un tournoi) : ses
    //   fétiches restaient vides pour tout le monde (constat 19/10/2026 : 6 saves avec tournois, 0 fétiche). Seulement si
    //   l'attaque est réellement partie.
    if (action.kind === "move" && next.lastPlayerActed !== false) {
        const tid = storeState.trainer?.trainerId
        const facility = tid === "frontier:DOME" ? "DOME" : tid === "frontier:TOWER" ? "TOWER" : tid === "frontier:FACTORY" ? "FACTORY" : null
        const meMon = facility ? battle.player.team[battle.player.activeIndex] : undefined
        if (facility && meMon) {
            const usedMove = action.moveIndex >= 0 && action.moveIndex !== STRUGGLE_INDEX ? meMon.moves[action.moveIndex]?.moveId : undefined
            if (facility === "DOME") recordDomeUse(meMon.speciesId, usedMove)
            else recordFrontierUse(facility, meMon.speciesId, usedMove)
        }
    }
    // CONSOLATION « 10 balls ratées d'affilée » : chaque Ball lancée compte (succès → reset la série).
    if (action.kind === "ball") recordCaptureResult(next.outcome === "caught")
    // PREMIÈRE capture de cette espèce ? On le détecte AVANT que syncPokedex ne la marque
    // « capturée » → sinon on ne saurait plus distinguer une nouvelle entrée d'un doublon.
    let newEntry: BattleStoreState["newDexEntry"] = null
    if (next.outcome === "caught") {
        const wild = next.enemy.team[next.enemy.activeIndex]
        if (wild && !getPokedex().caught.includes(wild.speciesId)) {
            newEntry = { speciesId: wild.speciesId, uid: wild.uid, level: wild.level, shiny: wild.shiny }
        }
    }
    syncPokedex(next) // vu (changement d'adversaire) + capturé le cas échéant
    setStore({ battle: next, evolutions: [], trainer: storeState.trainer, whiteout: false })
    // Le tour qui TERMINE le combat porte souvent le plus gros coup : on le ramasse AVANT finishBattle,
    //   qui peut remettre le parcours à zéro (défaite) ou effacer le miroir (sacre).
    if (next.phase === "ended") { collectPlatineHits(next); finishBattle(next, newEntry) }
    else {
        persistBattleSnapshot() // #8 : on rafraîchit l'instantané anti-fuite tant que le combat dure
        // LIGUE DE FUSION — BUG SOIN/REFRESH : l'usure du gauntlet est persistée À CHAQUE TOUR (pas seulement à la
        //   victoire de salle) → un refresh en plein combat NE PEUT PLUS ressusciter/soigner les fusions K.O. (l'équipe
        //   est reprise avec son usure RÉELLE, cf. restoreFusionGauntletFromCarry). Scopé Ligue (pas l'épreuve Autel).
        if (isFusionLeagueTrainer(storeState.trainer?.trainerId)) persistFusionGauntletWear(next.player.team)
        collectPlatineHits(next) // couloir platine : matière du générique (no-op ailleurs)
    }
}

/** COULOIR PLATINE — RAMASSE LES MEILLEURS COUPS du tour, des DEUX camps, dans le registre du parcours.
 *
 *  On lit `battleBestDmg` (record DU COMBAT COURANT, runtime) et pas `bestDmg` (record à vie, persisté) :
 *  le générique raconte CE couloir, pas la carrière des Daemons. Les chimères adverses sont de toute façon
 *  éphémères — si on ne les note pas ici, elles disparaissent avec le combat.
 *
 *  Appelé à CHAQUE tour : recordHit ignore tout coup plus faible que celui déjà retenu, donc repasser
 *  dessus ne coûte rien et évite de rater le dernier tour (celui qui met K.O., souvent le plus gros).
 *  La cible est nommée au CAMP (« la salle », ton pseudo) : on retient le coup, pas le duel exact. */
function collectPlatineHits(b: BattleState): void {
    if (storeState.trainer?.trainerId !== PLATINE_TRAINER_ID) return
    const room = currentPlatineOpponent()?.label ?? ""
    let led = getPlatineLedger()
    const note = (team: ReadonlyArray<BattleMon>, side: "mine" | "foes", target: string) => {
        for (const m of team) {
            const dmg = m.battleBestDmg ?? 0
            if (dmg <= 0) continue
            led = recordHit(led, side, {
                name: getSpecies(m.speciesId)?.name ?? m.speciesId,
                move: m.battleBestDmgMove ?? "—",
                damage: dmg, target, room,
            })
        }
    }
    note(b.player.team, "mine", room || "la salle")
    note(b.enemy.team, "foes", "ton équipe")
    if (led !== getPlatineLedger()) setPlatineLedger(led) // n'écrit (et ne persiste) que si ça a bougé
}

/** LIGUE DE FUSION — persiste l'usure COURANTE du gauntlet (PV/statut/PP/K.O.) : miroir localStorage (INSTANTANÉ,
 *  anti-refresh) + save serveur (durable, débouncé). Appelé À CHAQUE TOUR + à la fin de chaque salle. */
function persistFusionGauntletWear(finalTeam: ReadonlyArray<BattleMon>): void {
    writeBackGauntlet(finalTeam)
    const json = serializeGauntletCarryJson({ platine: snapshotPlatineRun() })
    setFusionLeagueCarry(json)   // save serveur (durable, cross-device)
    writeGauntletCarryLs(json)   // miroir localStorage (instantané → repris tel quel au refresh)
    persistYellowSave()          // POST débouncé (durabilité serveur)
}

/** Fin de combat : resync équipe (XP/PV/niveaux), capture, évolutions, sauvegarde. */
function finishBattle(b: BattleState, newDexEntry: BattleStoreState["newDexEntry"] = null) {
    clearBattleSnapshot() // #8 : combat terminé → plus rien à reprendre
    // #2 : fuite RÉUSSIE → on durcit la prochaine ; tout autre dénouement = engagement → reset.
    if (b.outcome === "run") fleeStreak++
    else fleeStreak = 0

    // NG+ : chaque combat (sauvages inclus) consomme la fenêtre d'abandon (≤ NGPLUS_ABANDON_LIMIT). No-op hors NG+.
    if (getActiveWorld() === "ngplus") incNgplusBattles()

    // 🥷 BUTINS DU VOLEUR consommés par CE combat, quelle qu'en soit l'issue : un appel MINITEL dont le renfort est ARRIVÉ (sauf
    //   vœu entier de Task1, illimité ; son compte s'est affiché à l'arrivée) et un combat offert dont une attaque qui aurait coûté
    //   est partie. Les lignes du pansement et de la frénésie (plus bas) vont au JOURNAL DU COMBAT (b.events : même objet, la
    //   lecture continue sans repartir de zéro) — une fenêtre d'après-combat écraserait celle d'ACE, du sbire, d'un duel…
    if (b.minitelUsed && !isMinitelUnlocked()) consumeThiefMinitelCall()
    if (b.thiefFree && b.thiefFreeCounted) consumeThiefFreeFight()

    // HAUT FAIT « un Daemon utilise une baie » : une baie tenue est CONSOMMÉE en combat → le moteur vide heldItem du
    //   BattleMon (copie), l'équipe RÉELLE garde le sien. On compare : baie réelle présente + copie vidée = consommée.
    //   Hors PvP (aucun objet tenu). L'épreuve de fusion utilise des mons éphémères (uids absents de l'équipe) → no-op.
    if (!b.pvp && b.player?.team?.length) {
        const berrySet = BERRY_IDS as readonly string[]
        const realByUid = new Map(getPlayer().team.map((m) => [m.uid, m]))
        const usedBerry = b.player.team.some((bm) => {
            const real = realByUid.get(bm.uid)
            if (!real) return false
            return (!!real.heldItem && berrySet.includes(real.heldItem) && !bm.heldItem) || (!!real.heldItem2 && berrySet.includes(real.heldItem2) && !bm.heldItem2)
        })
        if (usedBerry) markTrainerDefeated("ach_berry_used")
        // HAUT FAIT (run 2) « survivre grâce à une Baie Phénix » : le moteur pose `__phoenixUsed` sur le mon réanimé.
        if (b.player.team.some((bm) => (bm as { __phoenixUsed?: boolean }).__phoenixUsed === true)) markTrainerDefeated("ach_berry:baie_phenix_survive")
    }

    // ÉPREUVE DE FUSION (bac à sable) : ne compte PAS dans les stats/score (sinon les victoires gonfleraient le
    //   win-ratio run 2), ne soigne pas la vraie équipe, ne téléporte pas (cf. plus bas). N'inclut PAS l'Usine
    //   (frontier:FACTORY garde son comportement historique).
    const isFusionTrial = isFusionBattleTrainer(storeState.trainer?.trainerId) // fusion:* (Autel) OU y_fusion_* (Ligue) → pas de whiteout
    // STATS de partie (per-world) — hors PvP + hors épreuve de fusion (le PvP a ses propres stats).
    if (!b.pvp && !isFusionTrial) {
        if (b.outcome === "win" || b.outcome === "lose" || b.outcome === "caught") bumpStat("battles")
        if (b.outcome === "win") bumpStat("wins")
        if (b.outcome === "lose") bumpStat("teamKos")          // équipe mise KO (défaite)
        if (b.dmgByType) { let dealt = 0; for (const v of Object.values(b.dmgByType)) dealt += v ?? 0; bumpStat("hpDealt", dealt) }
        if (b.xpGained) bumpStat("xpTotal", b.xpGained)
    }

    // RUN 3 — score « Survivant » : énergie (reps) CONSERVÉE à la fin du combat, relevée AVANT toute recharge
    //   d'arène. La recharge (plus bas) tope les reps au plafond du palier → snapshoter après mesurerait une
    //   CONSTANTE (le plafond) au lieu de la frugalité réelle. On fige donc la valeur ici, à la fin du combat.
    const energyAtKo = getPlayer().reps
    // 1) Resynchronise l'équipe persistante depuis l'état de combat.
    //    ⚠️ SANDBOX (frontier:FACTORY = équipe de location ; fusion:TRIAL = Daemon FUSIONNÉ éphémère) : on a joué
    //    une équipe qui N'EST PAS la vraie → ne JAMAIS la réécrire dans le save, sinon on remplacerait l'équipe
    //    réelle du joueur par les rentals / le fusionné (perte de données). Ces combats ne font rien gagner à la
    //    vraie équipe (jetables). Nomme `isFactory` par héritage, sémantique = « équipe de combat non persistée ».
    const isFactory = storeState.trainer?.trainerId === "frontier:FACTORY" || isFusionBattleTrainer(storeState.trainer?.trainerId) // équipe pilotée non persistée (location/fusion)
    // PNJ-JOUEUR RUN 2 : on n'écrit l'équipe (donc l'XP ×2 des KO) dans la save QUE si VICTOIRE. Une DÉFAITE ne garde
    //   RIEN → tue le farm du ×2 XP par défaite volontaire (le combat reste retentable, mais un échec ne rapporte aucune XP).
    const isRun2GhostLoss = storeState.trainer?.trainerId?.startsWith("run2ghost:") === true && b.outcome !== "win"
    // 🥷 VOLEUR : combat retentable à volonté tant que le vol court → une DÉFAITE ne garde rien (ni XP ni EV), comme le PNJ-joueur
    //   du run 2 : sinon on farmerait l'XP de ses némésis en perdant exprès (revue du 27/10/2026).
    const isThiefLoss = storeState.trainer?.trainerId === THIEF_TRAINER_ID && b.outcome !== "win"
    // 📟 stripMinitelReserve : le 7e RENFORT MINITEL (éphémère, uid préfixé) est RETIRÉ avant l'écriture → il ne
    //   rejoint jamais l'équipe réelle (sinon setTeam grave une 7e slot permanente). No-op sans renfort.
    // VŒU DE TASK1 — SHINY ÉPHÉMÈRES : un shiny en sursis qui est TOMBÉ pendant ce combat use une charge, et
    //   s'éteint à zéro (IV re-tirés, décision Sartay). Portée : sauvage + dresseur, PAS le PvP (décision
    //   Sartay) — et la Zone de Combat / Ligue de Fusion sont déjà hors de ce chemin (isFactory).
    //   On ne compte que les K.O. de CE combat : un Daemon déjà à terre à l'ouverture n'a rien encaissé.
    const shinyFadeLines: string[] = []
    const koCountsForShiny = !isFactory && !isRun2GhostLoss && !isThiefLoss && !b.pvp && !storeState.trainer?.trainerId?.startsWith("duel:")
    const teamOut = koCountsForShiny
        ? b.player.team.map((m) => {
            if (!isEphemeralShiny(m) || m.currentHp > 0 || shinyKoAtStart.has(m.uid)) return m
            const r = takeShinyKo(m, Math.random)
            shinyFadeLines.push(shinyKoMessage(getSpecies(m.speciesId)?.name ?? m.speciesId, r.left, r.faded))
            return { ...m, ...r.mon }
        })
        : b.player.team
    if (!isFactory && !isRun2GhostLoss && !isThiefLoss) setTeam(stripMinitelReserve(teamOut).map(toMonInstance))

    // …et on débite les charges du vœu de Zyran DANS LE MÊME SOUFFLE : les EV remis à zéro viennent d'être
    //   gravés, donc les charges doivent l'être aussi. Si l'équipe n'est pas réécrite (Zone de Combat, PNJ
    //   run 2), rien n'est consommé — cohérent, puisque le reset n'a pas été gravé non plus.
    if (!isFactory && !isRun2GhostLoss && !isThiefLoss) consumeEvResetCharges(b.evResetUsed ?? 0)

    // HAUT FAIT « KO du starter » (run 1) : grave le NIVEAU du starter à sa 1ʳᵉ chute (plus il tombe tard/haut, plus le
    //   badge vaut de points). UID mémorisé à l'intro (marqueur starter_uid:), 1 seule fois (marqueur starter_ko:). Combats
    //   réels seulement (pas les équipes de location/fusion). Marqueurs → aucun champ de save à migrer.
    if (!isFactory) {
        const mk = getPlayer().defeatedTrainers ?? []
        if (!mk.some((m) => m.startsWith("starter_ko:"))) {
            const suid = mk.find((m) => m.startsWith("starter_uid:"))?.slice("starter_uid:".length)
            const ko = suid ? b.player.team.find((m) => m.uid === suid && m.currentHp <= 0) : undefined
            if (ko) markTrainerDefeated(`starter_ko:${ko.level}`)
        }
    }

    // LIGUE DE FUSION — chaque fusionné reverse la MOITIÉ de son XP de combat à ses 2 PARENTS (vrais Daemons du
    //   roster), OPTION A : CHAQUE parent reçoit cette moitié (le duo progresse comme un Daemon normal). Applique
    //   aussi level-ups + apprentissages, gagne le delta de PV au level-up, puis persiste équipe + boîte. Se joue à
    //   la fin de CHAQUE combat de Ligue (KO du fusionné inclus) → cumulé sur la venue. Scopé y_fusion_* (pas l'Autel/PvP).
    let fusionParentReward: string | null = null
    if (isFusionLeagueTrainer(storeState.trainer?.trainerId)) {
        const team = getPlayer().team, pc = getPlayer().pc
        const { edited, grew } = creditFusionParents(stripMinitelReserve(b.player.team), b.xpByUid, (uid) => team.find((m) => m.uid === uid) ?? pc.find((m) => m.uid === uid))
        if (edited.size > 0) {
            setTeamAndPc(team.map((m) => edited.get(m.uid) ?? m), pc.map((m) => edited.get(m.uid) ?? m))
            fusionParentReward = grew.length
                ? `Tes fusionnés ont entraîné leurs parents ! ${grew.join(" · ")}`
                : `Tes fusionnés ont transmis de l'expérience à leurs parents.`
        }
        // GAUNTLET : recopie PV/PP/K.O. finaux vers l'équipe-gauntlet persistante (save + miroir LS) → la salle
        //   suivante hérite de l'usure, et un reload la reprend tel quel (sans soin gratuit).
        persistFusionGauntletWear(b.player.team)
    }

    // 2) Capture → ajoute le sauvage à l'équipe/PC.
    if (b.outcome === "caught") {
        const wild = b.enemy.team[b.enemy.activeIndex]
        if (wild) {
            addCaught(toMonInstance(wild), { quotaReached: getPlayer().wildCtx?.quotaReached })
            // HAUT FAIT « 1ʳᵉ prise » : capture issue d'une session de PÊCHE (marqueur SAVE permanent).
            if (fromFishingBattle) { markTrainerDefeated("ach_fish_first"); fromFishingBattle = false }
            // DÉFIS FUN : avance le SPRINT (N espèces) / valide la CIBLE DU JOUR. No-op hors mode fun (aucun défi actif).
            if (getActiveWorld() !== "replay") funOnCapture(wild.speciesId)
            // ✨ FÊTE SHINY (capture) : +50 énergie de plus pour TOUS les joueurs.
            //   ✨ Un shiny FORGÉ par la Shiny Ball (L'Orfèvre) n'en est pas une : ni fête, ni prime de parrainage.
            if (wild.shiny && !b.shinyBallCapture) reportShiny("captured", wild.uid, wild.speciesId)
            //   ✨ TRANSFORMATION CHROMATIQUE : la Shiny Ball l'a rendu shiny → sa cinématique se joue dès la fin du combat.
            if (wild.shiny && b.shinyBallCapture) queueShinyTransform({ speciesId: wild.speciesId, name: wild.nickname || getSpecies(wild.speciesId)?.name || wild.speciesId, source: "shiny_ball" })
            // 🐈‍⬛ GALIJAH : à 150 ESPÈCES → arme sa chasse (décompte UI). Il se CAPTURE sur l'ÎLE ÉMERAUDE (rencontre
            //   25 %/combat, cf. gameStore) — plus de CADEAU au 200ᵉ dex (grantGalijahIfDexMilestone RETIRÉ) : à 200 il
            //   RÉAPPARAÎT sur l'île s'il avait été manqué. (Le dex global compte même les espèces vues en rejeu.)
            if (getActiveWorld() !== "replay") armGalijahByDex()
        }
    }

    // 2-bis) GÉKROC (mini-boss STATIQUE) : vaincu OU capturé → résolu (one-time, ne réapparaît plus)
    //        et la Pierre Gékroc est libérée (objet → fait évoluer Panthéon, cf. Part B).
    let stoneReward: string | null = null
    let loopOffer = false
    // LE TRÔNE : signaux de fin de couloir, lus par l'UI pour déclencher le générique (sacre ou défaite).
    let platineSacre = false
    let platineDefeat = false // BOUCLE ENDGAME : passe à true à la capture d'Ukognofy ou au sacre OR (hors bulle de rejeu) → exposé au client
    const guardian = b.isWild && (b.outcome === "win" || b.outcome === "caught") ? b.enemy.team.find((e) => e.speciesId === "gekroc" || e.speciesId === "gekraise" || e.speciesId === "gekosmic") : undefined
    if (guardian) {
        if (!getPlayer().gekrocResolved) {
            markGekrocResolved()
            addItem(GEKROC_STONE_ITEM, 1)
            // NOTIF : sans ça le don était totalement silencieux (objet MISC, pas affiché par défaut)
            // → le joueur avait l'impression de ne rien recevoir. Nom du gardien VAINCU (Gékroc / Gékraise / Gékosmic).
            const gName = getSpecies(guardian.speciesId)?.name ?? "Le gardien"
            stoneReward = `🪨 En s'effondrant, ${gName} libère une PIERRE D'ÉVOLUTION ! Tu obtiens la Pierre Gékroc — utilise-la depuis la fiche d'un Panthéon pour le faire évoluer (choix du type).`
        }
    }

    // 2-ter) SYLVEBARBE (gardien endormi du sud de Ville Jaune) : vaincu OU capturé → réveillé
    //        (la sortie sud s'ouvre vers la Zone de Combat) et la Daemonflûte est consommée.
    if (b.isWild && (b.outcome === "win" || b.outcome === "caught") && b.enemy.team.some((e) => e.speciesId === "sylvebarbe")) {
        if (!getPlayer().sylvebarbeAwake) {
            markSylvebarbeAwake()
            consumeItem("daemonflute")
        }
    }

    // 2-quater) UKOGNOFY (LÉGENDAIRE ULTIME, chambre cachée) : CAPTURÉ → marker « caught » (disparu à jamais) ;
    //           toute AUTRE issue (KO/défaite/fuite) = 1 ÉCHEC. Au 3e échec → disparu à jamais (isUkognofyGone).
    if (b.isWild && b.enemy.team.some((e) => e.speciesId === "ukognofy")) {
        if (b.outcome === "caught") {
            markTrainerDefeated(UKOGNOFY_CAUGHT_MARKER)
            if (getActiveWorld() !== "replay") loopOffer = true // BOUCLE : capturer le légendaire ultime propose de recréer son Daemon & repartir
        }
        else { const fm = nextUkognofyFailMarker(isTrainerDefeated); if (fm) markTrainerDefeated(fm) }
    }

    // 2-quater) RUN 3 — TEASER DIEU SPAGHETTI sur LAVAPETIT : à la 1re RENCONTRE (quel que soit l'issue) puis
    //   à la 1re CAPTURE, le Dieu Spag rappelle que c'est le Daemon qu'étudie CHEN (→ Magmator → Magnetor).
    //   Flags per-monde one-time. UNIQUEMENT en run 3 (Lavapetit apparaît aussi en run 1/2 sans teaser).
    let lavapetitTeaser: "seen" | "caught" | null = null
    let run3Tip: "capture" | null = null // RUN 3 : rappel des règles à la 1re capture sauvage du concours
    let fusioBallOffer = false // posé au sacre de la Ligue de Fusion (offre d'achat Fusio-Ball par le Dieu Spaghetti)
    let fusionSacre: { tier: string; team: FusionChampionMon[] } | null = null // roster vainqueur à graver au Hall of Fame
    let megamonarxReveal = false // 🐉🪨 MÉGAMONARX : Dracolithe niv100 vainqueur → cinématique de transcendance (client)
    let pnj6TradeOffer = false // posé à la victoire sur PNJ 6 (offre d'échange Crocavern ↔ team[0])
    if (effectiveRunWorld() === "run3" && b.isWild && b.enemy.team.some((e) => e.speciesId === "lavapetit")) { // rejeu du run 3 compris
        const pl = getPlayer()
        if (b.outcome === "caught" && !pl.run3LavapetitCaught) { markRun3LavapetitCaught(); lavapetitTeaser = "caught" }
        else if (!pl.run3LavapetitSeen && !pl.run3LavapetitCaught) { markRun3LavapetitSeen(); lavapetitTeaser = "seen" }
    }
    // 🍝 RUN 3 — RAPPEL DES RÈGLES à la 1re CAPTURE sauvage du concours (Kingme, 26/10/2026 : il ignorait que l'arène 1 le
    //   rechargerait à 500 ⚡ et a vidé sa réserve sur les sauvages). Marqueur per-monde (une fois) ; rejeu run 3 inclus.
    if (effectiveRunWorld() === "run3" && b.isWild && b.outcome === "caught" && !isTrainerDefeated(RUN3_TIP_CAPTURE_MARKER)) {
        markTrainerDefeated(RUN3_TIP_CAPTURE_MARKER)
        run3Tip = "capture"
    }

    // 2bis) Victoire dresseur : marquage "battu" (la monnaie = reps, gagnée hors combat).
    //       Chef d'arène → badge accordé (augmente cap reps + cap d'énergie + CT débloquées).
    //       CAS SPÉCIAL sbire : récurrent (2×/jour) → on N'enregistre PAS "battu"
    //       (sinon il deviendrait inaffrontable), juste le compteur + l'explication.
    let sbireWin: number | null = null
    let sbireRewardMsg: string | null = null
    let aceWin: number | null = null
    let aceRewardMsg: string | null = null
    let badgeAwarded: BadgeId | null = null
    let giftCtMove: string | null = null
    let rematchReward: BattleStoreState["rematchReward"] = null
    let chainRematchId: string | null = null
    // CT du sbire possédée AVANT ce combat ? (le ticket sbire ne tombe qu'APRÈS l'avoir décrochée).
    const hadSbireCt = getPlayer().ownedCts.includes(SBIRE_REWARD_CT_ID)
    if (b.outcome === "win" && storeState.trainer) {
        // L'ARCHIVISTE (Collectionneur du dex) — le dex est déjà OFFERT à la 1re rencontre ; ici, à SA DÉFAITE, il
        //   débloque EN BLOC les fiches complètes des Daemons observés + DIT un fun fact sur un Daemon de TON équipe
        //   qui l'a affronté (via rematchReward → dialogue post-combat). Ré-affrontable.
        if (storeState.trainer.trainerId?.startsWith("collectionneur:")) {
            recordArchivisteWin() // seules les VICTOIRES durcissent son prochain match du jour (perdre ne compte pas)
            unlockFichesFromSeen()
            const myTeam = getPlayer().team
            const withFact = myTeam.filter((m) => funFactFor(m.speciesId)) // priorité à un Daemon qui a un fun fact fiché
            const pool = withFact.length ? withFact : myTeam
            const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null
            const nm = pick ? (pick.nickname || getSpecies(pick.speciesId)?.name || pick.speciesId) : "champion"
            const fact = pick ? (funFactFor(pick.speciesId) ?? null) : null
            rematchReward = { npcId: "archiviste", npcName: "L'Archiviste", lines: archivisteDefeatLines(nm, fact, archivisteMatchesToday()) }
        }
        if (storeState.trainer.trainerId === ACE_TRAINER_ID) {
            // ACE : sa défaite ratchete son niveau (+2 sur ta MOYENNE d'équipe) + mémorise le contre.
            const aceTeam = getPlayer().team
            const avg = Math.max(1, Math.round(aceTeam.reduce((s, m) => s + m.level, 0) / Math.max(1, aceTeam.length)))
            const aceLast = aceTeam[aceTeam.length - 1]
            const aceLastTypes = aceLast ? (getSpecies(aceLast.speciesId)?.types ?? []) : []
            const winNum = recordAceDefeat(avg, aceLastTypes, aceLast?.level ?? avg)
            const run3 = effectiveRunWorld() === "run3" // rejeu du run 3 : même barème (ni reps ni ticket, déjà non versés sous ses règles)
            const r = aceReward(winNum, run3, getGameMode() === "fun") // run 3 : Balls + Panthéon oui, reps/refund NON (msg sans promesse d'énergie) ; fun : « énergies »
            if (r.itemId) addItem(r.itemId, 1)
            if (r.reps) logEnergyIncome("⚔️ Rival (ACE)", grantReps(r.reps))
            if (r.gift === "pantheon") {
                const lvls = getPlayer().team.map((m) => m.level)
                const lvl = lvls.length ? Math.min(...lvls) : 5 // niveau du plus faible de l'équipe présente
                // TOUS LES RUNS : ACE lègue un PANTHÉON (décision Sartay du 22/10/2026). Au run 2 il JOUE avec sa némésis,
                //   mais ne la donne plus (ceux qui l'ont déjà reçue la gardent).
                const giftId = "pantheon"
                addCaught(createMonInstance(giftId, lvl, { owned: true }))
                markCaught(giftId); markCaughtThisRun(giftId) // le cadeau ACE entre au Pokédex (comme le cadeau Orcaline)
            }
            if (r.refund) grantReps(storeState.energySpent) // remboursement de l'énergie dépensée
            aceWin = winNum
            aceRewardMsg = r.message
            // 🎟️ TICKETS ACE : un petit (20) à la 2e victoire ; un gros (50) avant Panthéon (victoire 6) + après (victoire 8).
            //    RUN 3 : AUCUN ticket (le concours n'a ni casino ni roulette) → on saute tout le bloc (sinon le
            //    message annoncerait des énergies qui ne tombent jamais, grantRouletteTicket étant déjà no-op en run3).
            const aceTicket = run3 ? 0 : winNum === ACE_TICKET_WIN_EARLY ? ACE_TICKET_EARLY_VALUE
                : (winNum === ACE_TICKET_WIN_BEFORE || winNum === ACE_TICKET_WIN_AFTER) ? ACE_TICKET_VALUE
                : 0
            if (aceTicket > 0) {
                grantRouletteTicket(aceTicket)
                aceRewardMsg = `${aceRewardMsg ? aceRewardMsg + " " : ""}🎟️ Et un ticket roulette de ${aceTicket} énergies — joue-le à ta prochaine connexion.`
            }
        } else if (storeState.trainer.trainerId === SBIRE_TRAINER_ID) {
            sbireWin = recordSbireWin()
            // Récompense selon la victoire DU JOUR (6 combats) : reps / balls croissantes / CT au 6e.
            const todayWins = getPlayer().sbireDefeatsToday
            if (todayWins === 1) {
                const added = grantReps(SBIRE_REWARD_REPS); logEnergyIncome("⚔️ Sbire", added)
                sbireRewardMsg = `⚡ Et tiens, ${added} d'énergie pour ta peine !`
            } else if (todayWins === 2) {
                addItem(SBIRE_REWARD_BALL_ID, 1)
                sbireRewardMsg = `🎁 Et prends donc cette Nexus Ball, tu l'as méritée !`
            } else if (todayWins === 3) {
                const added = grantReps(SBIRE_REWARD_REPS_3); logEnergyIncome("⚔️ Sbire", added)
                sbireRewardMsg = `⚡ ${added} d'énergie pour ce combat à trois !`
            } else if (todayWins === 4) {
                addItem(SBIRE_REWARD_BALL_ID_4, 1)
                sbireRewardMsg = `🎁 Une Super Nexus Ball, tu l'as bien gagnée !`
            } else if (todayWins === 5) {
                const added = grantReps(SBIRE_REWARD_REPS_5); logEnergyIncome("⚔️ Sbire", added)
                sbireRewardMsg = `⚡ ${added} d'énergie ! Tu tiens la distance.`
            } else if (todayWins >= 6) {
                // Cadeau ULTIME one-time : CT Fouet de Nouilles. Déjà reçue (même déjà apprise) → repli en reps.
                if (!ctAlreadyReceived(SBIRE_REWARD_CT_ID) && grantCt(SBIRE_REWARD_CT_ID)) {
                    sbireRewardMsg = `🍝 Relique du dieu Spaghetti : la CT Fouet de Nouilles est à toi !`
                } else {
                    const added = grantReps(SBIRE_REWARD_CT_FALLBACK_REPS); logEnergyIncome("⚔️ Sbire", added)
                    sbireRewardMsg = `🍝 Tu as déjà ma relique — alors prends ${added} d'énergie !`
                }
            }
            // 🎟️ TICKET sbire (20) : tous les SBIRE_TICKET_EVERY combats cumulés, une fois la CT décrochée.
            if (hadSbireCt && sbireWin !== null && sbireWin % SBIRE_TICKET_EVERY === 0) {
                grantRouletteTicket(SBIRE_TICKET_VALUE)
                sbireRewardMsg = `${sbireRewardMsg ? sbireRewardMsg + " " : ""}🎟️ + un ticket roulette de ${SBIRE_TICKET_VALUE} énergies !`
            }
        } else if (storeState.trainer.isRematch) {
            // REMATCH gagné : marque le rematch fait + récompense (énergie / CT cadeau).
            const id = storeState.trainer.trainerId
            const t = getTrainer(id)
            markTrainerRematched(id)
            // RUN 2 — REVANCHE d'arène (équipe run 1 +N) : re-donne la CT CLASSIQUE du run 1 (boss uniquement,
            // 2e CT de l'arène en run 2) + le ticket d'arène (30). Les gardes : juste l'honneur.
            const revBoost = effectiveRunWorld() === "ngplus" ? arenaRevancheBoost(id) : null // rejeu du run 2 compris
            if (revBoost != null) {
                if (t?.badge) markTrainerDefeated("ach_arena_revanche") // HAUT FAIT (run 2) : 1re revanche d'arène (boss run-1 boosté) remportée
                // CT « classique » de l'arène : soit un giftCt direct (Druide/Granit/Pyra/Ondine), soit — pour
                // VOLTA (élec), dont la CT est dans son rematch — la 1re de rematch.giftCts (ct22).
                const classicCt = t?.giftCt ?? t?.rematch?.giftCts?.[0]
                const rewardLines: string[] = []
                if (classicCt) {
                    const mvId = getCt(classicCt)?.moveId
                    const mv = mvId ? getMove(mvId)?.name : null
                    if (mv) {
                        if (grantCt(classicCt)) { giftCtMove = mv; rewardLines.push(`🎁 ${t?.name ?? "Le boss"} te remet (à nouveau) sa CT classique : « ${mv} » — celle de son arène du premier run !`) }
                        else rewardLines.push(`Tu possèdes déjà « ${mv} », la CT classique de cette arène. Belle revanche tout de même !`)
                    }
                }
                if (t?.badge) grantRouletteTicket(ARENA_TICKET_VALUE, "boss") // ticket = BOSS uniquement (les gardes : l'honneur)
                // Boss : réplique de défaite + récompenses. Garde (pas de badge) : message générique, sans récompense.
                const finalLines = t?.badge ? [...(t?.defeat ?? []), ...rewardLines] : []
                rematchReward = { npcId: id, npcName: t?.name ?? "DRESSEUR", lines: finalLines.length ? finalLines : ["⚔️ Revanche de l'arène remportée !"] }
            } else {
                const rm = t?.rematch
                let rewardLine: string
                const ctIds = rm?.giftCts ?? []
                if (ctIds.length > 0) {
                    // CT(s) cadeau : on ne nomme que celles RÉELLEMENT ajoutées (grantCt idempotent).
                    const names: string[] = []
                    for (const ctId of ctIds) {
                        if (!grantCt(ctId)) continue
                        const mvId = getCt(ctId)?.moveId
                        const mv = mvId ? getMove(mvId)?.name : null
                        if (mv) names.push(mv)
                    }
                    const plural = names.length > 1
                    rewardLine = names.length
                        ? `🎁 ${t?.name ?? "Le boss"} te remet ${plural ? "les CT" : "la CT"} « ${names.join(" » et « ")} » ! Cadeau unique — apprends-${plural ? "les" : "la"} à un Daemon compatible.`
                        : `🎁 ${t?.name ?? "Le boss"} te remet une CT cadeau !`
                } else if (rm?.reward && rm.reward > 0) {
                    const added = grantReps(rm.reward); logEnergyIncome("⚔️ Combat (revanche)", added)
                    rewardLine = added > 0
                        ? `⚡ +${added} d'énergie pour la revanche !`
                        : `⚡ Revanche gagnée ! (ta jauge d'énergie déborde déjà)`
                } else {
                    rewardLine = "⚡ Revanche gagnée !"
                }
                rematchReward = { npcId: id, npcName: t?.name ?? "DRESSEUR", lines: [...(rm?.defeat ?? []), rewardLine] }
            }
        } else if (storeState.trainer.trainerId === HH_COLLECTOR_ID) {
            // COLLECTIONNEUR : réaffrontable (PAS de markTrainerDefeated). Pas de badge → tout (récompense +
            // progression) est annoncé via rematchReward, fiable post-combat.
            if (effectiveRunWorld() === "run3") { // rejeu du run 3 compris (même dialogue côté gameStore)
                // RUN 3 (Maison COMBAT) : la CT ultime « Mitra-Poing » (ct58) si le joueur a un GAMARUTO en équipe.
                const hasGamaruto = b.player.team.some((m) => m.speciesId === "gamaruto")
                const mv = getMove(getCt("ct58")?.moveId ?? "")?.name ?? "Mitra-Poing"
                if (hasGamaruto && !ctAlreadyReceived("ct58") && grantCt("ct58")) { // une seule fois, même déjà apprise
                    rematchReward = { npcId: HH_COLLECTOR_ID, npcName: "COLLECTIONNEUR", lines: ["Ce GAMARUTO à tes côtés… tu suis la voie du crapaud-ninja !", `🎁 Reçois la CT « ${mv} » — la technique COMBAT ultime. Enseigne-la à un Daemon Combat !`] }
                } else if (hasGamaruto) {
                    rematchReward = { npcId: HH_COLLECTOR_ID, npcName: "COLLECTIONNEUR", lines: [`Tu possèdes déjà « ${mv} » — la voie du crapaud n'a plus de secret pour toi. 🐸`] }
                } else {
                    rematchReward = { npcId: HH_COLLECTOR_ID, npcName: "COLLECTIONNEUR", lines: ["Reviens avec un GAMARUTO dans ton équipe, et je t'enseignerai la technique Combat ultime…"] }
                }
            } else {
                // RUN 1/2 : défi SPECTRE → CT26 (montre 3 spectres distincts + bats-le 3×).
                const spectres = b.player.team.map((m) => m.speciesId).filter((id) => getSpecies(id)?.types.includes("SPECTRE"))
                const res = recordHhCollectorWin(spectres)
                if (res.rewarded) {
                    const mvId = getCt(HH_COLLECTOR_CT)?.moveId
                    const mv = mvId ? getMove(mvId)?.name : null
                    rematchReward = {
                        npcId: HH_COLLECTOR_ID, npcName: "COLLECTIONNEUR",
                        lines: [...HH_COLLECTOR_DONE_LINES, mv ? `🎁 Reçois la CT « ${mv} » ! Apprends-la à un Daemon compatible.` : "🎁 Reçois ma CT spectrale !"],
                    }
                } else {
                    const w = Math.min(res.wins, HH_COLLECTOR_WINS_NEEDED)
                    const s = Math.min(res.shown, HH_COLLECTOR_SPECTRES_NEEDED)
                    rematchReward = {
                        npcId: HH_COLLECTOR_ID, npcName: "COLLECTIONNEUR",
                        lines: [
                            `Belle bataille ! Progression : ${w}/${HH_COLLECTOR_WINS_NEEDED} victoires · ${s}/${HH_COLLECTOR_SPECTRES_NEEDED} spectres distincts montrés.`,
                            res.shown === 0
                                ? "…mais je n'ai vu AUCUN spectre dans ton équipe ! Reviens avec un Daemon de type SPECTRE à tes côtés."
                                : "Reviens m'affronter avec d'AUTRES spectres pour compléter ma collection !",
                        ],
                    }
                }
            }
        } else if (storeState.trainer.trainerId === ORCALINE_TRAINER_ID) {
            // DRESSEUR D'ORCALINE : ré-affrontable (PAS de markTrainerDefeated). Verrouille la journée +
            // escalade le niveau (+10/victoire). 1re victoire → cadeau Orcaline ; battre le niv 95 → ball.
            const winsBefore = recordOrcalineDefeat()
            const levelBeaten = orcalineLevelForWins(winsBefore)
            const ngplus = effectiveRunWorld() === "ngplus" // cadeau = celui du run JOUÉ (dialogue et équipe le suivent déjà)
            const run3 = effectiveRunWorld() === "run3"
            const dlg = orcalineTrainerDialogue(effectiveRunWorld()) // run 2 → Panthégel ; run 3 → ÉLEVEUR (rejeu → run rejoué)
            const lines: string[] = []
            if (winsBefore === 0) {
                // NG+ : cadeau PANTHÉGEL. RUN 3 : l'ÉLEVEUR confie le 3e STARTER (ni le joueur ni ACE) au STADE-1
                //   niveau 15 (prêt à évoluer). Run 1 : Orcaline. Cadeau one-time (winsBefore===0).
                const giftSp = run3 ? (getRun3ThirdStarter() ?? ORCALINE_GIFT_SPECIES) : ngplus ? "panthegel" : ORCALINE_GIFT_SPECIES
                const giftLvl = run3 ? 15 : ORCALINE_GIFT_LEVEL
                addCaught(createMonInstance(giftSp, giftLvl, { owned: true }))
                markCaught(giftSp); markCaughtThisRun(giftSp) // le cadeau entre au Pokédex (+ « ce run »)
                lines.push(...dlg.gift)
            } else {
                lines.push(...dlg.rematchWin)
            }
            if (levelBeaten === ORCALINE_BALL_AT_LEVEL) { // palier 95 battu (une seule fois) → récompense secrète
                addItem(ORCALINE_BALL_REWARD_ID, 1)
                markTrainerDefeated("ach_master_ball") // HAUT FAIT « Choper la Master Ball » : marqueur PERMANENT (survit à l'usage de la ball)
                lines.push(...dlg.ball)
            }
            rematchReward = { npcId: ORCALINE_TRAINER_ID, npcName: dlg.name, lines }
        } else if (storeState.trainer.trainerId === PNJ5_TRAINER_ID) {
            // GARDIEN DE LA GROTTE (PNJ 5) : ré-affrontable (pas de cap journalier). Incrémente le compteur → ses 5 Gek
            //   montent de +2 niveaux (+ Saiyan) au prochain combat. Pose le marqueur PERSISTANT « vaincu cette visite »
            //   → les échelles restent OK même après un refresh (levé seulement après 10 pas hors grotte, cf. gameStore).
            recordPnj5Defeat()
            markTrainerDefeated(PNJ5_CLEARED_MARKER)
            // Ukognofy capturé → le Gardien livre la rumeur de L'ORFÈVRE (tant que ses 6 Shiny Balls ne sont pas gagnées).
            rematchReward = { npcId: PNJ5_TRAINER_ID, npcName: "GARDIEN", lines: pnj5VictoryLines(isTrainerDefeated(UKOGNOFY_CAUGHT_MARKER), orfevreDone(isTrainerDefeated)) }
        } else if (storeState.trainer.trainerId === SURFER_NPC_ID) {
            // LE SURFEUR : ré-affrontable (PAS de markTrainerDefeated). Il ne lâche sa CT SURF QU'À qui le bat EN TENUE
            //   de surfeur. Battu SANS tenue → raillerie, aucun cadeau (reviens habillé). Après la CT → rematch 1×/jour.
            if (hasSurfCt()) {
                markSurferRematchDone(new Date().toISOString().slice(0, 10))
                rematchReward = { npcId: SURFER_NPC_ID, npcName: SURFER_NAME, lines: [...SURFER_REMATCH_WIN_LINES] }
            } else if (isSurfOutfit(getPlayer().chosenAvatar)) {
                grantSurfCt() // vaincu EN TENUE → CT SURF
                rematchReward = { npcId: SURFER_NPC_ID, npcName: SURFER_NAME, lines: [...SURFER_REWARD_LINES] }
            } else {
                rematchReward = { npcId: SURFER_NPC_ID, npcName: SURFER_NAME, lines: [...SURFER_WIN_NO_OUTFIT_LINES] } // vaincu sans tenue → pas de cadeau
            }
        } else if (storeState.trainer.trainerId === ANANAS_TRAINER_ID) {
            // ANANAS (chercheur de baies) : le ticket a été consommé au LANCEMENT (gameStore.markAnanasStarted).
            //   VICTOIRE → récompense selon le run : rien (run 1), Baie Phénix (run 2/3), baie au hasard 20 % Phénix (run 4).
            const berry = ananasRewardBerry(ananasVariant())
            if (berry) addItem(berry, 1)
            rematchReward = { npcId: ANANAS_NPC_ID, npcName: "ANANAS", lines: ananasWinLines(berry) }
        } else if (storeState.trainer.trainerId.startsWith("champ:")) {
            // TEAM d'un JOUEUR du palmarès vaincue (Hall des Champions) → Super Ball + (dès le run 2) une baie au hasard.
            addItem("super_ball", 1)
            const run2plus = effectiveRunWorld() !== "live" || getPlayer().isChampion
            const champBerry = run2plus ? BERRY_IDS[Math.floor(Math.random() * BERRY_IDS.length)] : null
            if (champBerry) addItem(champBerry, 1)
            rematchReward = { npcId: "champ", npcName: "HALL DES CHAMPIONS", lines: ["🏆 Tu as battu l'équipe d'un champion du palmarès !", `🎁 Reçois une Super Nexus-Ball${champBerry ? " + une baie surprise 🫐" : ""} !`] }
        } else if (storeState.trainer.trainerId === PNJ7_TRAINER_ID) {
            // L'ÉCLAIREUR (PNJ 7) : le cap 1×/jour a déjà été posé au LANCEMENT (gameStore.tryLaunchPnj7) → aucun
            // marker ici. Victoire → amorce la DÉMO (les 3 prochaines rencontres Grotte = 2 parents puis fusion),
            // puis carrousel d'infos (biotopes + scientifique + secret de la fusion).
            primeGrotteDemo()
            markTrainerDefeated(ECLAIREUR_PRECISION_MARKER) // PERSISTANT : débloque les coords d'échelle précises du Daemomaniaque
            rematchReward = { npcId: PNJ7_TRAINER_ID, npcName: PNJ7_NAME, lines: [...PNJ7_VICTORY_LINES, ...PNJ7_CAROUSEL_LINES] }
        } else if (storeState.trainer.trainerId === THIEF_TRAINER_ID) {
            // 🥷 LE VOLEUR (Cendreville, 27/10/2026) : VICTOIRE → le Daemon volé revient TEL QUEL (équipe, sinon PC) ; les cadeaux
            //   ont été remis AU VOL (playerStore.commitTheft). Après le 3e vol résolu, il disparaît. Aucun marqueur : tout vit dans
            //   l'état global `thief`. Défaite = il garde le Daemon (retentable). BULLE DE REJEU : jamais de récupération (le Daemon
            //   atterrirait dans un monde jetable — cas d'un combat repris après une bascule de monde faite ailleurs).
            const r = getActiveWorld() === "replay" ? null : recoverStolen()
            if (r) rematchReward = { npcId: THIEF_TRAINER_ID, npcName: THIEF_NAME, lines: thiefWinLines(r.theftNo, thiefMonName(r.mon), r.placed) }
        } else if (storeState.trainer.trainerId === ORFEVRE_TRAINER_ID) {
            // ✨ L'ORFÈVRE (Sanctuaire d'Ukognofy, 26/10/2026) : le cap 1×/jour est posé AU LANCEMENT (gameStore.tryLaunchOrfevre).
            //   Chaque VICTOIRE pose le prochain marqueur orfevre_win_N (per-monde) et remet une SHINY BALL — 6 au maximum.
            const mk = nextOrfevreWinMarker(isTrainerDefeated)
            if (mk) { markTrainerDefeated(mk); addItem(SHINY_BALL_ID, 1) }
            rematchReward = { npcId: ORFEVRE_TRAINER_ID, npcName: ORFEVRE_NAME, lines: orfevreVictoryLines(orfevreWinCount(isTrainerDefeated)) }
        } else if (storeState.trainer.trainerId === PNJ6_TRAINER_ID) {
            // L'ÉCHANGEUR (PNJ 6) : victoire → offre d'échange Crocavern ↔ team[0] (modale côté client). RÉPÉTABLE
            //   tant que l'échange n'est pas conclu — aucun marqueur ici (pnj6_trade_done est posé À L'ÉCHANGE).
            pnj6TradeOffer = true
            rematchReward = { npcId: PNJ6_TRAINER_ID, npcName: PNJ6_NAME, lines: [...PNJ6_VICTORY_LINES] }
        } else if (storeState.trainer.trainerId === PNJ10_TRAINER_ID) {
            // LA SENTINELLE (PNJ 10) : victoire → couloir ouvert CETTE visite (flag transitoire, ré-armé à l'entrée).
            //   Ré-affrontable à chaque nouvelle visite (pas de marqueur permanent).
            recordPnj10Cleared()
            rematchReward = { npcId: PNJ10_TRAINER_ID, npcName: PNJ10_NAME, lines: [...PNJ10_VICTORY_LINES] }
        } else if (storeState.trainer.trainerId.startsWith("duel:")) {
            // DUEL reflet : aucune récompense ici → gérée côté UI (limite 1/jour, Nexus Ball, dialogue
            // Dieu des Nouilles, cadeau croisé). PAS de markTrainerDefeated (ce n'est pas un dresseur permanent).
        } else if (storeState.trainer.trainerId.startsWith("frontier:")) {
            // ZONE DE COMBAT : adversaires éphémères (holographes) → aucune récompense dresseur ni
            // markTrainerDefeated. Les JC + l'enchaînement de vagues sont gérés par le runStore/UI.
            // Ici on REMBOURSE l'énergie à la VICTOIRE (10→100 % de l'énergie dépensée) ; 0 à la défaite.
            // EXCEPTION DÔME (frontier:DOME) : le remboursement est DIFFÉRÉ à la FIN du tournoi (après les 3 matchs)
            //   → l'UI accumule le montant par match gagné et crédite tout d'un coup à la clôture du bracket.
            if (b.outcome === "win" && storeState.trainer.trainerId !== "frontier:DOME") {
                const refund = frontierEnergyRefund(storeState.energySpent)
                if (refund > 0) grantReps(refund)
            }
        } else if (storeState.trainer.trainerId.startsWith("hof:")) {
            // HALL OF FAME : combat amical contre une équipe figée → AUCUNE récompense, aucun marquage,
            // aucun badge. Juste l'honneur (et l'énergie déjà dépensée pour attaquer). Rien à faire ici.
        } else if (storeState.trainer.trainerId.startsWith("fusion:")) {
            // ÉPREUVE DE FUSION (Autel de la Chimère) : combat sandbox → AUCUNE récompense, aucun marquage, aucun
            // badge. L'équipe (le fusionné) n'est pas réécrite (isFactory ci-dessus). L'UI retire l'espèce éphémère.
            // MAIS gagner une épreuve DÉBLOQUE la Ligue de Fusion (la porte à dragons de l'Autel s'ouvre), one-time.
            if (b.outcome === "win") markTrainerDefeated(FUSION_UNLOCK_MARKER)
        } else if (storeState.trainer.trainerId.startsWith("run2ghost:")) {
            // PNJ-JOUEUR RUN 2 (Grotte 1F, équipe run-2 GELÉE d'un autre joueur) : VICTOIRE unique → marque vaincu
            //   (le PNJ disparaît) + OFFRE un RAPPEL. XP doublée (cf. isDuel). Défaite → non marqué (retentable).
            markTrainerDefeated(storeState.trainer.trainerId)
            markTrainerDefeated("ach_run2ghost_win") // HAUT FAIT (run 2) : 1re victoire vs un PNJ-joueur du Remix
            addItem("rappel", 1)
            rematchReward = { npcId: storeState.trainer.trainerId, npcName: "🔁 RAPPEL", lines: ["Beau combat ! Cet adversaire t'a laissé un RAPPEL.", "Il ranime un Daemon K.O. — dans le sac (→ Soins) ou en plein combat."] }
        } else if (storeState.trainer.trainerId === "y_rouquin_gelee") {
            // 6e PNJ « rouquin » (Grotte Gelée) : dresseur à VUE ré-affrontable 1×/jour. Le cap journalier a déjà été
            //   posé au LANCEMENT (gameStore.tryLaunchTrainer, marker « rouquin_gelee_ ») → PAS de markTrainerDefeated
            //   permanent. On surface juste son dialogue de victoire (comme le fait la branche générique).
            const tr = getTrainer(storeState.trainer.trainerId)
            if (tr?.victory?.length) rematchReward = { npcId: tr.id, npcName: tr.name, lines: [...tr.victory] }
        } else if (storeState.trainer.trainerId === GENIE_TRAINER_ID) {
            // ARC LAMPE & GÉNIE : le colporteur-embuscade vaincu → marque vaincu (embuscade one-shot, ne revient
            //   plus jamais) + remet la « vieille lampe rouillée » dans le sac. Annonce en dialogue post-combat.
            markTrainerDefeated(storeState.trainer.trainerId)
            markGenieArcSeen() // GLOBAL au profil : le génie n'apparaît qu'1× par profil (plus à chaque run)
            addItem(LAMP_ITEM_ID, 1)
            rematchReward = { npcId: storeState.trainer.trainerId, npcName: getTrainer(GENIE_TRAINER_ID)?.name ?? "COLPORTEUR", lines: [
                "Tu m'as battu à la loyale, voyageur.",
                "Prends ceci : une vieille lampe rouillée trouvée dans les dunes… je n'en ai jamais rien tiré.",
                "🪔 Tu obtiens la LAMPE ROUILLÉE ! (sac → Objets clés)",
            ] }
        } else if (storeState.trainer.trainerId.startsWith(NEMESIS_CHALLENGE_TRAINER_ID)) {
            // DÉFI NÉMÉSIS (vœu du génie) — VICTOIRE : le Daemon convoité (Caninombre, Pyropanthe, …) PARFAIT (IV 15)
            //   niv 5 à croissance LENTE offert (équipe ou PC) + entrée Pokédex. L'espèce est lue dans le trainerId
            //   (« y_nemesis_challenge:<espèce> »). Marker DONE → essai consommé, le PNJ disparaît. 1 seul essai.
            //   (La DÉFAITE est gérée plus bas : l'espèce est scellée à jamais.)
            const rewardSp = nemesisRewardSpeciesFromTrainerId(storeState.trainer.trainerId)
            if (rewardSp) {
                markTrainerDefeated(NEMESIS_DONE_MARKER)
                const opts = nemesisRewardOptionsFor(rewardSp) // deals sur-mesure : niveau/shiny + énergie de victoire
                addCaught(buildNemesisReward(rewardSp, opts))
                markCaught(rewardSp); markCaughtThisRun(rewardSp)
                let bonusLine = ""
                if (opts.winEnergy) { grantBonusEnergyUncapped(opts.winEnergy); logEnergyIncome("😈 Victoire némésis", opts.winEnergy); bonusLine = ` Et le miroir crache ${opts.winEnergy}⚡ de plus !` }
                const lvl = opts.level ?? NEMESIS_REWARD_LEVEL
                rematchReward = { npcId: NEMESIS_CHALLENGE_TRAINER_ID, npcName: NEMESIS_CHALLENGE_NPC_NAME, lines: [
                    ...nemesisWonLines(),
                    `✨ Tu obtiens un ${nemesisRewardName(rewardSp)}${opts.shiny ? " ✨CHROMATIQUE✨" : ""} au potentiel PARFAIT (niv ${lvl}) ! Il grandira LENTEMENT — comme les légendaires.${bonusLine}`,
                ] }
            }
        } else if (!persistsDefeatOnWin(storeState.trainer.trainerId)) {
            // ⚠️ LE COULOIR PLATINE NE SE MARQUE JAMAIS « BATTU ». Contrairement aux salles de la Ligue classique
            //   (une carte + un dresseur chacune, où le marqueur EST le verrou de porte), le couloir platine
            //   réutilise UNE salle et UN SEUL id de dresseur pour toutes ses étapes. Poser le marqueur ici
            //   scellait le PNJ dès la victoire sur ACE : à l'étape suivante, interact() tombait sur
            //   `isTrainerDefeated(trainer.id)` et servait une réplique de défaite SANS lancer de combat —
            //   plus aucun adversaire au-delà d'ACE, sacre inatteignable, palier injouable.
            //   La progression du couloir vit dans platineRun (étape + drapeau « battu »), nulle part ailleurs.
            //   Pas de récompense générique non plus : le couloir a la sienne (l'excuse et le pot-de-vin).
        } else {
            markTrainerDefeated(storeState.trainer.trainerId)
            recordTeamCompoAchievements(getPlayer().team) // HAUTS FAITS mono-stade + mono-type (victoire dresseur)
            recordTrainerWinNoKo(b.player.team.filter((m) => m.currentHp <= 0).length) // série « 10 victoires sans KO subi »
            resetFoeLossStreak(storeState.trainer.trainerId) // une victoire casse la série « 3 défaites d'affilée vs le même »
            const t = getTrainer(storeState.trainer.trainerId)
            const inNgplus = effectiveRunWorld() === "ngplus" // rejeu du run 2 : CT signature + ticket du boss, comme au vrai run 2
            if (t?.badge && awardBadge(t.badge)) badgeAwarded = t.badge
            // ⚓ ARÈNE 4 = LE BATEAU (21/10/2026) : pas UN boss mais tout l'équipage. Le badge ANCRE tombe quand les 4
            //   matelots ET les 2 boss sont battus (n'importe quel ordre) ; le dernier vaincu remet aussi la CLÉ volée
            //   (inutile à qui a déjà le badge Électrik : la porte du GYM ne lui est plus fermée).
            let boatKeyHandover = false
            if (!badgeAwarded && isBoatTrainer(storeState.trainer.trainerId) && boatArenaCleared(isTrainerDefeated) && awardBadge(BOAT_BADGE)) {
                badgeAwarded = BOAT_BADGE
                if (!getPlayer().badges.includes("elec")) addItem(ARENA_KEY_ITEM_ID, 1)
                boatKeyHandover = true
            }
            // 🗝️ GARDIEN DES CLÉS vaincu : il reprend sa clé, la porte du GYM (arène 5) est ouverte (marqueur ci-dessus).
            if (storeState.trainer.trainerId === KEY_GUARD_TRAINER_ID) consumeItem(ARENA_KEY_ITEM_ID)
            if (badgeAwarded) funOnBadge() // DÉFI FUN arène (no-op hors mode fun / hors fenêtre)
            // RUN 3 : chaque arène vaincue RECHARGE l'énergie JUSQU'À son plafond (500→600→700→800→1000), sans
            //   jamais dépasser ni réduire la réserve → top-up = max(0, plafond - réserve actuelle). Seule source
            //   avec les 500 de départ. Forcé (le run 3 bloque les gains non-forcés).
            if (badgeAwarded && effectiveRunWorld() === "run3") { // REJEU run 3 inclus : la recharge d'arène est la SEULE source d'énergie
                const r3arena = run3ArenaForBoss(storeState.trainer.trainerId)
                // Le BATEAU (badge ANCRE) n'a pas de boss figé → son palier dédié (800, entre le Feu et l'Électrik).
                const palier = r3arena?.energy ?? (badgeAwarded === BOAT_BADGE ? RUN3_BOAT_ENERGY : 0)
                if (palier > 0) {
                    const topUp = palier - getPlayer().reps
                    if (topUp > 0) grantReps(topUp, true)
                }
                // BONUS de l'arène ÉLECTRIK (arène Dragon ; 4e badge avant le bateau, 5e depuis) : +100 reps EN PLUS de la recharge, pour TOUT LE MONDE
                //   (choix Sartay 08/09). Forcé (le run 3 bloque les gains non-forcés) ; 1×/run (le badge est one-shot).
                if (badgeAwarded === "elec") logEnergyIncome("🏅 Badge Électrik run 3", grantReps(100, true))
                // BONUS de l'arène FEU (arène 3) : +100 reps EN PLUS de la recharge — le BATEAU (arène 4) est loin (Grotte Gelée
                //   + Plage + 6 combats). Décision Sartay du 26/10/2026. Forcé ; 1×/run (badge one-shot).
                if (badgeAwarded === "feu") logEnergyIncome("🏅 Badge Feu run 3", grantReps(100, true))
            }
            // 🎟️ TICKET arène (30) : à la 1re conquête du badge (en plus de la CT cadeau). En NG+, le ticket
            //     est REMPLACÉ par le ticket dédié du boss run 2 (10→50, cf. NGPLUS_BOSS_GIFTS ci-dessous).
            //     RUN 3 : AUCUN ticket (concours sans casino/roulette) → run 1 uniquement.
            if (badgeAwarded && effectiveRunWorld() === "live") grantRouletteTicket(ARENA_TICKET_VALUE) // rejeu du run 1 : ticket de la bulle
            // CT CADEAU (trophée du boss) — RUN 1 UNIQUEMENT. En RUN 2, le boss ne redonne PAS la CT du run 1
            // (ça n'a aucun sens : elle est déjà acquise) → il n'offre QUE sa signature exclusive (ci-dessous).
            // En RUN 3 : le boss = équipe gelée d'un joueur, AUCUN cadeau (badge + palier d'énergie SEULEMENT).
            if (t?.giftCt && effectiveRunWorld() === "live" && grantCt(t.giftCt)) { // rejeu du run 1 : CT dans la bulle
                const mvId = getCt(t.giftCt)?.moveId
                giftCtMove = mvId ? (getMove(mvId)?.name ?? null) : null
            }
            // 5 FRÈRES GLAÇON (Grotte Gelée) : vaincre les CINQ (peu importe l'ordre) octroie la CT61 « Voile de Givre »
            //   UNE seule fois (grantCt idempotent → aucun doublon, aucun world-gate nécessaire). markTrainerDefeated
            //   ci-dessus a déjà enregistré le frère courant, donc le 5e combat déclenche l'octroi.
            const GLACON_BROTHERS = ["y_frere_frisquet", "y_frere_grelot", "y_frere_glagla", "y_frere_givre", "y_frere_blizzard"]
            if (GLACON_BROTHERS.includes(storeState.trainer.trainerId) && GLACON_BROTHERS.every((id) => isTrainerDefeated(id)) && grantCt("ct61")) {
                // ⚠️ NE PAS écrire giftCtMove ici : cette variable n'est notifiée QUE sur un gain de badge d'arène
                //   (cf. YellowDevClient) → elle « fuiterait » sur la prochaine arène (bug observé). L'annonce des
                //   frères passe UNIQUEMENT par rematchReward (affiché post-combat, quel que soit le 5e frère vaincu).
                const mvName = getMove(getCt("ct61")?.moveId ?? "")?.name ?? "Voile de Givre"
                rematchReward = { npcId: storeState.trainer.trainerId, npcName: "FRÈRES GLAÇON", lines: ["Les CINQ frères Glaçon sont vaincus !", `🎁 Tu reçois la CT « ${mvName} » — enseigne-la à un Daemon Glace (poche CT). Cadeau unique !`] }
            }
            // ⚓ BATEAU conquis : le CAPITAINE remet le badge ANCRE et la CLÉ (dialogue post-combat, quel que soit le dernier vaincu).
            //   + la CT EXCLUSIVE du bateau, propre au run (ct80 Chant Naufrageur · ct81 Maelström Vorace · ct82 Arc Plasma).
            if (boatKeyHandover) {
                const boatCt = boatCtForRun(effectiveRunWorld())
                const boatMv = boatCt && grantCt(boatCt) ? (getMove(getCt(boatCt)?.moveId ?? "")?.name ?? null) : null
                if (boatMv) giftCtMove = boatMv
                rematchReward = { npcId: BOAT_BOSS_IDS[0], npcName: "CAPITAINE VAGUE", lines: [...BOAT_KEY_LINES, ...(boatMv ? [boatCtLine(boatMv)] : [])] }
            }
            // 🎁 RUN 2 (NG+) : le boss offre SA CT signature EXCLUSIVE (ct53→57, introuvable ailleurs) + son ticket
            //     roulette dédié (10→50), et l'ANNONCE dans un petit dialogue post-combat.
            const ngGift = inNgplus ? NGPLUS_BOSS_GIFTS[storeState.trainer.trainerId] : undefined
            let ngCtLine: string | null = null
            if (ngGift && t?.badge) { // t?.badge : durcissement — le ticket/CT signature = BOSS d'arène uniquement
                const granted = grantCt(ngGift.ctId)
                const mvId = getCt(ngGift.ctId)?.moveId
                const mvName = mvId ? (getMove(mvId)?.name ?? null) : null
                if (granted && mvName) {
                    giftCtMove = mvName
                    ngCtLine = `Et pour t'être imposé face à moi : prends ma CT signature, « ${mvName} ». Une EXCLUSIVITÉ du run 2 — personne d'autre ne la possède. Enseigne-la à un Daemon compatible !`
                }
                grantRouletteTicket(ngGift.ticket, "boss")
            }
            // 🗣️ RUN 2 — prise de parole post-combat du boss : (Druide, arène 1) le SECRET DES BAIES, PUIS (tous
            //    les boss) l'annonce de leur CT signature. Réunis en un seul dialogue via rematchReward.
            if (inNgplus) {
                const revealBerry = storeState.trainer.trainerId === "y_arena_druide" && !isBerrySecretKnown()
                if (revealBerry) setBerrySecretKnown()
                const lines = [...(revealBerry ? BERRY_SECRET_LINES_DRUIDE : []), ...(ngCtLine ? [ngCtLine] : [])]
                if (lines.length) rematchReward = { npcId: storeState.trainer.trainerId, npcName: t?.name ?? "Boss d'arène", lines }
            }
            // 🗣️ FÉLICITATIONS POST-COMBAT : un dresseur qui définit `victory` prend la parole juste après
            //    sa défaite (dialogue post-combat), en plus du bandeau de récompense. Ne remplace jamais un
            //    dialogue déjà posé ci-dessus (secret des baies / CT signature run 2).
            if (!rematchReward && t?.victory?.length) {
                rematchReward = { npcId: storeState.trainer.trainerId, npcName: t.name, lines: [...t.victory] }
            }
            // BOSS À 2 PHASES (ex. VOLTA) : sa 1re défaite enchaîne DIRECTEMENT sur son rematch (phase 2).
            //     En NG+ ET en RUN 3, les arènes re-typées / boss figés sont des combats UNIQUES → pas de phase 2
            //     (sinon VOLTA enchaînerait sur sa vraie phase-2 hors-score qui draine l'énergie du concours).
            if (t?.chainRematch && t.rematch && !storeState.trainer.isRematch && !inNgplus && effectiveRunWorld() !== "run3") chainRematchId = storeState.trainer.trainerId
        }
    }

    // 2quater) LIGUE : à chaque victoire d'un membre, on retient le MEILLEUR coup du combat (best-of).
    //          Au sacre du MAÎTRE → Champion + Hall of Fame (équipe + best-of des 5 combats).
    // Équipe GELÉE (ChampionMon[]) au moment d'un sacre — réutilisée par le Hall of Fame Ligue ET Arène.
    // ARTISANE (Sartay, 18/11/2026) : c'était une copie exacte du corps de freezeTeam ; on l'appelle désormais, pour que le gel
    //   SANS pièce (I2) + pièce attachée à part soit le même partout (sinon la pièce PV, que l'équipe porte de nouveau après chaque
    //   combat, entrait dans les stats figées et comptait deux fois). Sortie identique pour une équipe sans pièce.
    const snapshotTeam = (): ChampionMon[] => freezeTeam(getPlayer().team)
    // ARÈNE — Hall of Fame par gym : si un badge vient d'être gagné, on gèle l'équipe victorieuse.
    const arenaRun: BattleStoreState["arenaRun"] = badgeAwarded ? { badgeId: badgeAwarded, team: snapshotTeam(), world: effectiveRunWorld() } : null

    let championRun: BattleStoreState["championRun"] = null
    const lid = storeState.trainer?.trainerId
    if (b.outcome === "win" && lid && lid.startsWith("y_ligue_")) {
        // HAUTS FAITS de LIGUE (défi d'équipe) : « battre la Ligue » = vaincre le MAÎTRE → on évalue l'équipe (6 clones
        //   même espèce écart ≤30 niv / mono-type). Sur l'équipe RÉELLE, hors renfort MINITEL emprunté.
        if (lid === "y_ligue_maitre") recordLeagueCompoAchievements(stripMinitelReserve(b.player.team).map(toMonInstance))
        let best = { dmg: 0, mon: "", move: "" }
        for (const m of stripMinitelReserve(b.player.team)) { // 📟 le renfort emprunté n'entre pas au Hall of Fame (best-of)
            const d = (m as { battleBestDmg?: number }).battleBestDmg ?? 0
            if (d > best.dmg) best = { dmg: d, mon: m.nickname ?? getSpecies(m.speciesId)?.name ?? m.speciesId, move: (m as { battleBestDmgMove?: string }).battleBestDmgMove ?? "" }
        }
        if (best.dmg > 0) leagueHighlights[lid] = { trainer: getTrainer(lid)?.name ?? "Conseil 4", mon: best.mon, dmg: best.dmg, move: best.move }
        // 🎰 RÉCOMPENSE ROULETTE (Conseil 4, LES DEUX runs) : chaque membre te file de l'énergie de casino
        //    selon le nombre de TES Daemons qu'il a mis K.O. — 5 ⚡/K.O., sur un ton de + en + condescendant.
        //    SANS-FAUTE (0 K.O.) → il te demande un autographe et t'offre 50 ⚡ « c'est tout ce qu'il me reste ».
        //    (Le MAÎTRE est exclu : son enjeu, c'est le sacre / Hall of Fame, pas des jetons.)
        if (lid !== "y_ligue_maitre") {
            const ko = b.player.team.filter((m) => m.currentHp <= 0).length
            const tName = getTrainer(lid)?.name ?? "Le membre du Conseil"
            if (ko === 0) {
                grantRouletteCredit(LEAGUE_AUTOGRAPH_CREDIT)
                rematchReward = { npcId: lid, npcName: tName, lines: [
                    "Pas un seul de tes Daemons à terre… je n'en reviens pas.",
                    `*il sort un carnet écorné* Un autographe, s'il te plaît ? …Merci ! Tiens, ${LEAGUE_AUTOGRAPH_CREDIT} ⚡ à jouer au casino — c'est tout ce qu'il me reste, mais tu l'as bien mérité.`,
                ] }
            } else {
                const credit = ko * LEAGUE_ROULETTE_PER_KO
                grantRouletteCredit(credit)
                const taunt = ko <= 2
                    ? "Pas trop mal… pour un amateur. Tiens, de quoi t'occuper au casino."
                    : ko <= 4
                    ? "Oh là là, tu en as bavé, hein ? *soupir condescendant* Prends ces jetons et va jouer, va."
                    : "Sérieusement, comment as-tu atteint la Ligue ? *rire* Va claquer ça au casino — c'est là, ta vraie place."
                rematchReward = { npcId: lid, npcName: tName, lines: [taunt, `Il te lâche ${credit} ⚡ à jouer au casino (${ko} Daemon${ko > 1 ? "s" : ""} K.O. × ${LEAGUE_ROULETTE_PER_KO}).`] }
            }
        }
        if (lid === "y_ligue_maitre") {
            // RUN 2 : battre le Maître ne SACRE PAS encore. Le vrai boss final = l'ANCIENNE équipe.
            //   → marqueur PERSISTANT (survit au refresh), et on enchaîne DIRECT sur ce combat (pas de Hall of Fame ici).
            //   PAS DE SOIN (choix Sartay) : le « match surprise » contre ton ancienne équipe se joue DANS L'ÉTAT où tu
            //   sors du combat contre le Maître (blessé/épuisé). Le sacre a lieu à la VICTOIRE (ngplus:final, plus bas).
            const ngplusMaitre = getActiveWorld() === "ngplus" && (getNgplusOldTeam()?.length ?? 0) > 0
            if (ngplusMaitre) {
                setNgplusMaitreBeaten(true)
            } else {
                setChampion()
                const order = ["y_ligue_1_olga", "y_ligue_2_aldo", "y_ligue_3_agatha", "y_ligue_4_peter", "y_ligue_maitre"]
                championRun = {
                    team: snapshotTeam(),
                    highlights: order.map((id) => leagueHighlights[id]).filter((h): h is LeagueHighlight => !!h),
                }
            }
        }
    }

    // 🎰 RÉCOMPENSE CASINO — LIGUE DE FUSION (Conseil des Chimères + LANCE, hors boss miroir) : comme le Conseil 4, chaque
    //   dresseur vaincu file de l'énergie de casino selon le nb de TES Daemons K.O. (5 ⚡/K.O. ; sans-faute 0 K.O. → 50 ⚡
    //   « autographe »). grantRouletteCredit est no-op en run 3 (source d'énergie unique). Le boss miroir est exclu (son enjeu = le sacre).
    if (b.outcome === "win" && lid && lid.startsWith("y_fusion_") && lid !== "y_fusion_miroir" && lid !== "y_fusion_platine") {
        const ko = b.player.team.filter((m) => m.currentHp <= 0).length
        const tName = getTrainer(lid)?.name ?? "Conseil des Chimères"
        if (ko === 0) {
            grantRouletteCredit(LEAGUE_AUTOGRAPH_CREDIT)
            rematchReward = { npcId: lid, npcName: tName, lines: ["Aucun de tes Daemons à terre face à mes chimères… du grand art, Maître.", `Tiens, ${LEAGUE_AUTOGRAPH_CREDIT} ⚡ à claquer au casino — tu l'as amplement mérité.`] }
        } else {
            const credit = ko * LEAGUE_ROULETTE_PER_KO
            grantRouletteCredit(credit)
            const taunt = ko <= 2 ? "Pas mal manœuvré… mes chimères t'ont quand même égratigné." : ko <= 4 ? "Ouf, tu en as bavé contre mes fusions ! *sourire en coin*" : "Tu as failli y rester face à mes chimères… mais l'audace paie."
            rematchReward = { npcId: lid, npcName: tName, lines: [taunt, `Il te lâche ${credit} ⚡ à jouer au casino (${ko} Daemon${ko > 1 ? "s" : ""} K.O. × ${LEAGUE_ROULETTE_PER_KO}).`] }
        }
    }

    // LIGUE DE FUSION — SACRE : battre ton REFLET (y_fusion_miroir) BOUCLE le palier actif → on pose son marqueur
    //   `fusleague_<tier>` (échelle Bronze→Argent→Or, persisté dans defeatedTrainers) → débloque le palier suivant
    //   + décroche le titre « Maître de la Chimère ». RÉCOMPENSE = titre SEUL (aucun lot matériel). Le dialogue
    //   de défaite du reflet (trainers.ts) fait l'annonce. markTrainerDefeated est idempotent.
    // SALLE ULTIME — SACRE. Bronze & ARGENT : le Dieu Spaghetti (y_fusion_miroir) SACRE DIRECTEMENT. SEUL le palier OR
    //   diffère : le boss n'accorde PAS le titre — il OUVRE la salle ultime, et c'est la victoire sur TON REFLET ARGENT
    //   (y_fusion_reflet) qui sacre MÉGA-champion. FALLBACK anti-soft-lock : sans roster argent gelé, le boss sacre quand même.
    // LE TRÔNE (palier platine) : battre l'adversaire OUVRE la porte droite, mais ne fait pas encore venir le
    //   suivant — c'est le FRANCHISSEMENT de la porte qui le met en place (cf. gameStore). Le joueur sort donc
    //   de la salle et y revient pour trouver quelqu'un d'autre, ce qui rend la progression lisible.
    if (lid === "y_fusion_platine") {
        if (b.outcome === "win") {
            markPlatineOpponentBeaten()
            // Le carry écrit en fin de combat (persistFusionGauntletWear) date d'AVANT cette victoire (beaten: false) : on le
            //   réécrit, sinon un rechargement avant la porte remettait l'adversaire debout (cas du tenant qui se rebat :
            //   signature du couloir inchangée, et le miroir local est effacé au sacre).
            { const j = serializeGauntletCarryJson({ platine: snapshotPlatineRun() }); setFusionLeagueCarry(j); writeGauntletCarryLs(j) }
            // L'EXCUSE ET LE SILENCE (idee Sartay). Le vaincu se justifie — mal — puis achete ton silence :
            //   50 JC par Daemon qu'IL a mis a terre. On facture le DELTA de K.O. de CE combat uniquement
            //   (les PV sont reportes de salle en salle : le total de fin inclut les morts d'avant).
            //   Excuse choisie de facon DETERMINISTE (nom + etape) : elle ne change pas si l'ecran se recharge.
            const { ko: koHere, jc } = platineBribe(b.player.team.filter((m) => m.currentHp <= 0).length, platineKoAtStart)
            const foeName = currentPlatineOpponent()?.label ?? "LE MAITRE"
            let h = getPlatineStep()
            for (let i = 0; i < foeName.length; i++) h = (h * 31 + foeName.charCodeAt(i)) | 0
            const excuse = PLATINE_EXCUSES[Math.abs(h) % PLATINE_EXCUSES.length]
            const deal = jc > 0
                ? [PLATINE_BRIBE_LINE, PLATINE_BRIBE_DEAL.replace("{jc}", String(jc)).replace("{n}", String(koHere))]
                : [PLATINE_BRIBE_NONE]
            if (jc > 0) void postFrontierGrant(jc) // le solde JC est SERVEUR : on credite la, le client le relira
            // ACE est le PORTIER : sa défaite est la seule fois où il concède vraiment quelque chose. Ses
            //   répliques passent AVANT l'excuse — il s'écarte, puis il monnaie son silence comme les autres.
            const isAce = currentPlatineOpponent()?.kind === "ace"
            const lines = [...(isAce ? PLATINE_ACE_LOSE_LINES : []), excuse, ...deal]
            rematchReward = { npcId: isAce ? "y_ace" : "y_fusion_platine", npcName: foeName, lines } // portrait : ACE a le sien
            // DERNIÈRE salle : inutile de faire franchir une porte de plus pour tomber sur une salle vide —
            //   le couloir est bouclé, on prend la chaise. L'équipe gravée est le roster gauntlet VAINQUEUR,
            //   figé exactement comme au sacre de la Ligue (nom/sprite/types/stats/attaques + parents).
            if (isPlatineFinalStep()) {
                const gt = getGauntletTeam()
                const frozen = (gt ?? []).map((f) => {
                    const par = getSpecies(f.speciesId)?.fusionParents
                    return {
                        // Le nom AFFICHE vient de l espece (curé → officiel → mélange) : `result.name` est toujours le mélange brut,

                        //   et figerait « Goshe-gnos » la ou le joueur a vu « Ukognofy ».

                        name: getSpecies(f.speciesId)?.name ?? f.result.name,
                        sprite: getSpecies(f.speciesId)?.sprite ?? "",
                        types: [...f.result.types],
                        level: f.result.level,
                        stats: { ...f.result.stats },
                        moves: f.result.moves.map((id) => getMove(id)?.name ?? id),
                        moveTypes: freezeMoveTypes(f.instance),
                        items: f.result.heldItems.length ? [...f.result.heldItems] : undefined, // objets HÉRITÉS (une baie consommée en route reste gravée)
                        shiny: f.instance.shiny === true,
                        aId: par?.[0], bId: par?.[1],
                        ...freezePieces(f.instance), // ARTISANE (18/11/2026) : le Maître rejoué porte ses pièces, stats toujours génétiques
                    }
                })
                reportPlatineClaim(frozen, getPlayer().chosenAvatar)
                // Marqueur LOCAL du palier : il coche la ligne PLATINE de l'épilogue et fait apparaître « Platine »
                //   au palmarès de sacre. Il dit « j'ai pris la chaise au moins une fois », PAS « je suis assis dessus »
                //   — ça, seul le serveur le sait, et ça peut changer pendant qu'on dort.
                markTrainerDefeated(FUSION_TIER_MARKER.platine)
                // ARTISANE (Sartay, 18/11/2026) : PRENDRE LE TRÔNE est la victoire finale de la Ligue de Fusion au palier platine →
                //   elle RÉARME la forge (avant, plus aucune victoire ne la rallumait pour un champion OR).
                rearmCraftForge()
                // LE SACRE SE VOIT. Il ne s'affichait NULLE PART : `platineSacre` était écrit mais jamais lu,
                //   et le joueur ne découvrait son titre qu'en allant au Palmarès. On le livre par le canal de
                //   dialogue post-combat (rematchReward), qui est déjà monté et fiable — les lignes du sacre
                //   suivent l'excuse du vaincu, puis le générique des meilleurs coups des deux camps.
                rematchReward = {
                    npcId: "y_fusion_platine", npcName: "LE TRÔNE",
                    lines: [...lines, ...PLATINE_SACRE_LINES, ...platineCreditsLines(getPlatineLedger(), true)],
                }
                clearPlatineRunMirror() // couloir bouclé : plus rien à reprendre au prochain chargement
                platineSacre = true
                // 🐉🪨 MÉGAMONARX au palier TRÔNE : prendre la chaise VAUT SACRE (relecture 19/10 — le sacre classique n'existe plus à
                //   ce palier : sans ça, les champions passés au platine, Mools et Jacanon, ne pouvaient plus jamais l'éveiller).
                if (getActiveWorld() !== "replay" && !hasMegamonarx() && (gt ?? []).some((f) => getSpecies(f.speciesId)?.name === "Dracolithe" && f.result.level >= 100)) {
                    if (grantMegamonarx()) megamonarxReveal = true
                }
            }
        } else if (b.outcome === "lose") {
            // Tombé dans le couloir : le Maître en titre marque +1, et la tentative est perdue (pas de reprise).
            // Le générique de défaite est construit PLUS BAS, après resetPlatineRun : on capture donc le nom
            //   de l'occupant MAINTENANT, sinon il affiche « LE TRÔNE » (le nom statique du décor) au lieu du
            //   pseudo de celui qui vient de te battre.
            platineFoeName = currentPlatineOpponent()?.label ?? null
            // TOUT LE VERSANT DÉFAITE ÉTAIT MUET. Le joueur voyait l'écran générique de Ligue puis repartait,
            //   sans jamais apprendre ce que sa chute venait de coûter — or « échouer NOURRIT le tenant » est
            //   l'argument central du palier, celui qui fait le classement des Empereurs. On capture le
            //   registre AVANT l'abandon (qui l'efface) et on nourrit l'épilogue de l'écran de défaite.
            const wasAce = currentPlatineOpponent()?.kind === "ace"
            // Le texte dit la VÉRITÉ du point : trône vacant → personne ne marque ; le Maître tombé chez lui → le serveur
            //   ignore (pas d'auto-crédit) ; sinon le tenant marque +1. (Le tenant est lu AVANT l'abandon, qui l'efface.)
            const myUserId = getCurrentPlayerId() || null // identité de SESSION (pas team[].currentOwnerId : faux après un Troc)
            const loaded = isPlatineCorridorLoaded() // couloir pas chargé (reprise après F5 sans réseau) → tenant INCONNU, texte général
            const holderId = loaded ? (getPlatineHolder()?.userId ?? null) : undefined
            const credits = platineCreditsLines(getPlatineLedger(), false)
            if (holderId === null && credits.length) credits[0] = PLATINE_CREDITS_TITLE_VACANT // « reste occupé » mentirait
            platineDefeatLines = [
                ...(wasAce ? PLATINE_ACE_WIN_LINES : []),
                ...platineDefeatBaseLines(holderId, myUserId),
                ...credits,
            ]
            reportPlatineFail()
            abandonPlatineRun() // tomber EST un abandon : le miroir part avec, on repartira d'ACE
            platineDefeat = true
        }
    }
    // ⚠️ AU PALIER TRÔNE, LE TITRE NE S'ACHETE PAS CHEZ LE DIEU SPAGHETTI. Sa salle reste physiquement
    //   accessible (la porte gauche du trône y débouchait), et son boss reste battable — mais le sacre
    //   PLATINE ne s'obtient QUE par le couloir. Sans ce garde-fou : entrer dans la salle du trône, se
    //   dégonfler, ressortir par la gauche, battre le Dieu Spaghetti (équipe de palier OR, très jouable)
    //   posait `fusleague_platine` — titre, ligne d'épilogue et mention au palmarès — sans avoir croisé
    //   un seul champion ni le Maître en titre. Le vrai Maître, lui, ne perdait rien : deux vérités
    //   contradictoires cohabitaient. Le marqueur platine n'a qu'une source : la fin de couloir.
    const atThroneTier = activeFusionTier((m) => isTrainerDefeated(m)) === "platine"
    const wonFusionBoss = b.outcome === "win" && lid === "y_fusion_miroir" && !atThroneTier
    const wonFusionReflet = b.outcome === "win" && lid === "y_fusion_reflet" && !atThroneTier
    if (wonFusionBoss || wonFusionReflet) {
        // Palier SACRÉ = le palier actif AVANT de poser son marqueur (sinon activeFusionTier renverrait le suivant).
        const sacredTier = activeFusionTier((m) => isTrainerDefeated(m))
        if (wonFusionBoss && fusionTierHasReflet(sacredTier) && getFusionChampionRoster(previousFusionTier(sacredTier) ?? "bronze").length >= 2) {
            // OR : boss battu AVEC ton reflet argent gelé → on DIFFÈRE le sacre : la porte droite du miroir s'ouvre sur la
            //   salle ultime. Le titre ULTIME s'obtient en battant ton reflet argent (y_fusion_reflet). Bronze/argent → sacre direct (else).
            setGauntletBossBeaten(true)
            // REFLET : on PHOTOGRAPHIE le skin du joueur ICI — c'est littéralement « au moment où il a battu la
            //   Ligue OR », et c'est juste avant qu'il n'entre dans la salle ultime affronter son reflet.
            snapshotFusionChampionAvatar(sacredTier)
        } else {
            // SACRE effectif : bronze (au boss), argent/or (au reflet), ou fallback boss-sans-reflet.
            markTrainerDefeated(FUSION_TIER_MARKER[sacredTier])
            // OUVERTURE DU PALIER PLATINE (décision Sartay) : boucler l'OR déverrouille le trône. C'est le seul
            //   endroit qui pose ce marqueur — les champions OR d'avant sont rattrapés au chargement.
            if (sacredTier === "or") markTrainerDefeated(FUSION_PLATINE_OPEN_MARKER)
            snapshotFusionChampionRoster(sacredTier) // gèle le roster vainqueur → reflet du palier SUIVANT
            // ARTISANE (Sartay, 18/11/2026) : tout sacre de Ligue de Fusion RÉARME la forge, même si le roster n'a pas pu être gelé
            //   (avant, seul le gel réussi la réarmait).
            rearmCraftForge()
            // BOUCLE ENDGAME (OR) : recréer son Daemon perso & rejouer le run 1. Jamais en bulle de rejeu.
            if (sacredTier === "or" && getActiveWorld() !== "replay") loopOffer = true
            // Fusio-Ball (1000 reps) offerte au sacre + marker `fusioball_owed` (re-proposée dès 1200 reps).
            fusioBallOffer = true
            markTrainerDefeated(FUSIOBALL_OWED_MARKER)
            // HALL OF FAME FUSION : fige le roster GAUNTLET vainqueur (nom/sprite/types/stats — espèce éphémère).
            const gt = getGauntletTeam()
            if (gt && gt.length) {
                fusionSacre = {
                    tier: sacredTier,
                    team: gt.map((f) => {
                        const par = getSpecies(f.speciesId)?.fusionParents // espèces parentes → re-résolution du sprite au Hall of Fame
                        return {
                            // Le nom AFFICHE vient de l espece (curé → officiel → mélange) : `result.name` est toujours le mélange brut,

                            //   et figerait « Goshe-gnos » la ou le joueur a vu « Ukognofy ».

                            name: getSpecies(f.speciesId)?.name ?? f.result.name,
                            sprite: getSpecies(f.speciesId)?.sprite ?? "",
                            types: [...f.result.types],
                            level: f.result.level,
                            stats: { ...f.result.stats },
                            moves: f.result.moves.map((id) => getMove(id)?.name ?? id),
                        moveTypes: freezeMoveTypes(f.instance),
                        items: f.result.heldItems.length ? [...f.result.heldItems] : undefined, // objets HÉRITÉS (une baie consommée en route reste gravée)
                        shiny: f.instance.shiny === true,
                            aId: par?.[0], bId: par?.[1],
                            ...freezePieces(f.instance), // ARTISANE (18/11/2026) : la salle OR rejouée porte ses pièces, stats toujours génétiques
                        }
                    }),
                }
            }
            // HAUTS FAITS de LIGUE via la LIGUE DE FUSION (« aussi validé ») : 6 fusions partageant une même espèce
            //   PARENTE (« 6 clones » en fusion, ex. 6 fusions de Jerbiwat, écart de niveau ≤30) et/ou 6 fusions d'un
            //   même type. Mêmes marqueurs que la Ligue Champion (ach_league_clone / _monotype).
            if (gt && gt.length >= 6) {
                let commonParent: string[] | null = null
                let commonType: string[] | null = null
                for (const f of gt) {
                    const par = [...(getSpecies(f.speciesId)?.fusionParents ?? [])] as string[]
                    commonParent = commonParent === null ? par : commonParent.filter((x) => par.includes(x))
                    const ty = [...f.result.types] as string[]
                    commonType = commonType === null ? ty : commonType.filter((x) => ty.includes(x))
                }
                const lvls = gt.map((f) => f.result.level)
                const cloneOk = (commonParent?.length ?? 0) > 0 && (Math.max(...lvls) - Math.min(...lvls)) <= 30
                awardLeagueCompoMarkers(cloneOk, (commonType?.length ?? 0) > 0)
            }
            // 🐉🪨 MÉGAMONARX : un DRACOLITHE niv 100 dans l'équipe vainqueur TRANSCENDE (octroi one-shot). Jamais en rejeu.
            if (getActiveWorld() !== "replay" && !hasMegamonarx() && (gt ?? []).some((f) => getSpecies(f.speciesId)?.name === "Dracolithe" && f.result.level >= 100)) {
                if (grantMegamonarx()) megamonarxReveal = true
            }
        }
    }

    // RUN 3 — SCORE du concours : crédite chaque Daemon ENNEMI mis K.O. (boss d'arène + membres de Ligue),
    //   dédupliqué par clé stable (bossEnemyKey/leagueEnemyKey ↔ index de b.enemy.team). Tourne sur win ET
    //   lose : le run peut s'arrêter à 0⚡ EN PLEIN combat → on crédite la progression PARTIELLE.
    if (effectiveRunWorld() === "run3" && storeState.trainer && !b.isWild) { // REJEU run 3 inclus : score = Σ niveaux vaincus (run3Defeated)
        const tid = storeState.trainer.trainerId
        const r3 = run3ArenaForBoss(tid)
        const isLeague = tid.startsWith("y_ligue_")
        // ⚓ Le BATEAU (arène 4 depuis le 21/10/2026) compte comme une arène : ses 2 CAPITAINES au « Conquérant » (clés
        //   ancre_a / ancre_b) et UN relevé « Survivant » quand le badge tombe (ci-dessous). Matelots et gardien des clés
        //   = des gardes (hors score). Ces scores sont marqués ✱ au classement (run3BoatPlayed) : une arène de plus.
        const boatSlot = boatBossSlot(tid)
        if (r3 || isLeague || boatSlot) {
            const newly: { key: string; level: number }[] = []
            b.enemy.team.forEach((e, i) => {
                if (e.currentHp <= 0) newly.push({ key: r3 ? bossEnemyKey(r3.badge, i) : boatSlot ? bossEnemyKey(boatSlot, i) : leagueEnemyKey(tid, i), level: e.level })
            })
            if (newly.length) addRun3Defeated(newly)
            // SCORE « SURVIVANT » : boss d'arène/Ligue ENTIÈREMENT vaincu (dernier Daemon KO) → relève l'énergie
            //   (reps) restante à cet instant précis, additionnée arène par arène (1×/arène, cf. dédup par clé).
            if ((r3 || isLeague) && b.enemy.team.every((e) => e.currentHp <= 0)) {
                addRun3EnergySnapshot(r3 ? `arena:${r3.badge}` : `league:${tid}`, energyAtKo)
            }
        }
        // SURVIVANT du BATEAU : UN seul relevé pour toute l'arène, au K.O. du DERNIER membre de l'équipage (badge ANCRE),
        //   avant la recharge à son palier — matelot ou capitaine, peu importe l'ordre.
        if (badgeAwarded === BOAT_BADGE) addRun3EnergySnapshot(`arena:${BOAT_BADGE}`, energyAtKo)
    }

    // 2ter) Défaite (équipe entièrement K.O.) : on soigne tout de suite et on
    //       signale un "whiteout" → la carte renverra le joueur au Centre.
    const isLose = b.outcome === "lose"
    // CONSOLATIONS de défaite (3 défaites d'affilée vs le même dresseur + 10 défaites/jour) — dresseurs RÉELS seulement.
    if (isLose && storeState.trainer) {
        const lostTid = storeState.trainer.trainerId
        const realFoe = !!lostTid && !["hof:", "fusion:", "frontier:", "duel:", "champ:", "run2ghost:", "y_nemesis"].some((p) => lostTid.startsWith(p))
        if (realFoe) recordBattleLoss(lostTid, getTodayISO()) // jour LOCAL (Europe/Paris) comme tout le jeu — plus le jour UTC (défaites de 0 h-2 h comptées la veille)
    }
    // ÉPREUVE DE FUSION : une défaite ne soigne PAS la vraie équipe (elle n'a pas combattu) — sinon soin gratuit
    //   exploitable — et ne provoque pas de whiteout (on reste dans la salle). La vraie équipe est intacte.
    if (isLose && !isFusionTrial) healAllTeam()
    // Raillerie d'ACE quand IL gagne (défaite du joueur contre ACE) → affichée à la sortie du combat.
    //   VŒU « ACE 7×/jour » (Rob) — CONTREPARTIE : la défaite REMET SA SÉRIE À ZÉRO (recordAceStreakLoss, boostés only)
    //   → il faut 7 victoires D'AFFILÉE pour le Panthéon. On l'annonce dans la raillerie.
    const aceStreakReset = isLose && storeState.trainer?.trainerId === ACE_TRAINER_ID ? recordAceStreakLoss() : false
    const aceLossTaunt = (isLose && storeState.trainer?.trainerId === ACE_TRAINER_ID)
        ? (aceStreakReset ? `${aceWinTaunt()} « …Et ta SÉRIE ? À ZÉRO, rival. Il te faudra SEPT victoires d'affilée. »` : aceWinTaunt())
        : null
    // DÉFI NÉMÉSIS (vœu du génie) — DÉFAITE : l'espèce convoitée est scellée À JAMAIS (marker par espèce) + l'unique
    //   essai est consommé (DONE → le PNJ disparaît). Whiteout normal (soin + retour Centre). Message « LE NÉMÉSIS ».
    //   L'espèce est lue dans le trainerId (« y_nemesis_challenge:<espèce> »).
    const nemesisRewardSp = isLose ? nemesisRewardSpeciesFromTrainerId(storeState.trainer?.trainerId ?? "") : null
    if (nemesisRewardSp) { markTrainerDefeated(NEMESIS_DONE_MARKER); markTrainerDefeated(nemesisRewardBlockedMarker(nemesisRewardSp)) }
    const nemesisLossTaunt = nemesisRewardSp ? nemesisLostLines(nemesisRewardName(nemesisRewardSp))[0] : null
    // DUEL reflet : signale l'issue (gagné/perdu) → l'UI applique les récompenses post-combat.
    // DUEL reflet : on retient si le reflet adverse avait un Σ niveaux d'équipe SUPÉRIEUR (badge « Reflet niveau-sup »).
    // 📟 le renfort MINITEL emprunté ne compte pas dans les stats du duel (Σ niveaux / K.O.) → badge « reflet niveau-sup » juste.
    const duelPlayerTeam = stripMinitelReserve(b.player.team)
    const duelEnemyHigher = b.enemy.team.reduce((s, m) => s + m.level, 0) > duelPlayerTeam.reduce((s, m) => s + m.level, 0)
    // 🥷 giftBasis : un combat offert par le Voleur ne coûte rien au vainqueur, mais le reflet reçoit le double de ce que ses attaques
    //   AURAIENT coûté (plafond du combat), pas le repli de 30⚡. Le remboursement au K.O., lui, reste sur la dépense réelle.
    const duelResult = storeState.trainer?.trainerId?.startsWith("duel:") ? { won: b.outcome === "win", energySpent: storeState.energySpent, faints: duelPlayerTeam.filter((m) => m.currentHp <= 0).length, enemyHigher: duelEnemyHigher, giftBasis: Math.min(battleEnergyCap(getPlayer().badges.length), storeState.energySpent + (b.thiefFreeWould ?? 0)) } : null
    // ZONE DE COMBAT : issue d'une vague de série → l'UI enchaîne (win) ou clôt la série (lose).
    const frontierResult = storeState.trainer?.trainerId?.startsWith("frontier:") ? { won: b.outcome === "win", energySpent: storeState.energySpent } : null
    // NG+ : sacre du Maître EN New Game+ avec une ancienne équipe à affronter → il reste le combat de fin de Ligue.
    const ngplusMaitreWin = lid === "y_ligue_maitre" && b.outcome === "win" && getActiveWorld() === "ngplus" && (getNgplusOldTeam()?.length ?? 0) > 0
    // NG+ : issue du combat de fin de Ligue (vs ancienne équipe). L'UI clôt le NG+ à la victoire.
    const ngplusFinalResult = storeState.trainer?.trainerId === "ngplus:final" ? { won: b.outcome === "win" } : null
    // RUN 2 — issue du combat de fin (vs l'ancienne équipe) : on consomme le marqueur « Maître battu » (gagné OU
    //   perdu). VICTOIRE → SACRE (le vrai Maître) + Hall of Fame MAINTENANT (les highlights des 5 combats de Ligue
    //   sont conservés dans leagueHighlights). DÉFAITE → pas Maître : marqueur retiré → il devra REFAIRE la Ligue.
    if (ngplusFinalResult) {
        setNgplusMaitreBeaten(false)
        if (ngplusFinalResult.won) {
            setChampion()
            const order = ["y_ligue_1_olga", "y_ligue_2_aldo", "y_ligue_3_agatha", "y_ligue_4_peter", "y_ligue_maitre"]
            championRun = {
                team: snapshotTeam(),
                highlights: order.map((id) => leagueHighlights[id]).filter((h): h is LeagueHighlight => !!h),
            }
        }
    }

    // DÉFI CT (labo) : remonte les dégâts par type infligés CE combat vers le défi CT actif
    // (no-op s'il n'y a pas de défi CT du bon type ; b.dmgByType absent en PvP).
    if (b.dmgByType) {
        for (const [type, amount] of Object.entries(b.dmgByType)) addCtDamage(type as PokeType, amount ?? 0)
    }

    // 🧞 VŒU DE GASS (27/10/2026) — « mes Daemons se soignent à la fin de chaque combat », accordé par Sartay CONTRE LES SAUVAGES :
    //   après un combat SAUVAGE GAGNÉ (K.O. ou capture), les Daemons ENCORE DEBOUT retrouvent PV/PP et perdent leurs statuts ;
    //   les K.O. le restent ; rien après une fuite ; jamais au run 3 (concours) ni dans son rejeu. Toujours APRÈS l'écriture de
    //   l'équipe de combat (sinon setTeam écraserait le soin). Soin AVANT les évolutions (l'instantané d'annulation garde des PP
    //   pleins) ET APRÈS (PV pleins au nouveau maximum) ; cancelEvolution re-plafonne les PV (revue du 27/10).
    const wildHeal = b.isWild && (b.outcome === "win" || b.outcome === "caught") && hasWildHealPerk() && effectiveRunWorld() !== "run3"
    if (wildHeal) healStandingTeam()
    // 🥷 PANSEMENTS DU VOLEUR (vol 6) : le même soin quand le vœu de Gass n'y est pas, mais DÉCOMPTÉ — et seulement s'il a servi
    //   (rien à soigner → rien d'usé). Décidé ici, AVANT les évolutions (le soin d'après ne fait que compléter) : un seul décompte.
    //   thiefHealsUsable() vaut 0 au run 3 et en rejeu (pouvoir en pause).
    const thiefHealed = !wildHeal && b.isWild && (b.outcome === "win" || b.outcome === "caught") && thiefHealsUsable() > 0 && healStandingTeam()
    // 3) Évolutions post-combat (mute l'équipe → re-set pour notifier + Pokédex).
    //    EXCEPTION USINE : on n'a pas touché l'équipe réelle (rentals) → pas d'évolution parasite.
    const team = getPlayer().team
    const evos = isFactory ? [] : evolveTeam(team)
    if (evos.length > 0) {
        for (const e of evos) for (const id of e.chainIds) { markCaught(id); markCaughtThisRun(id) } // TOUTE la chaîne (base incluse) entre au Pokédex — un starter/don évolué n'oublie plus sa base
        for (const e of evos) recordEvo3IfFinal(e.toId) // HAUT FAIT « 6 Daemons au stade final »
        setTeam([...team])
    }
    if (wildHeal) healStandingTeam() // …et APRÈS les évolutions : PV pleins au nouveau maximum d'un Daemon qui vient d'évoluer
    if (thiefHealed) { healStandingTeam(); b.events.push({ kind: "message", text: thiefHealUsedLine(consumeThiefHeal()) }) }
    // Un Daemon a-t-il une attaque EN ATTENTE (slots pleins à la montée de niveau / l'évolution) ? → prompt post-combat.
    const pendingLearn = getPlayer().team.some((m) => (m.pendingMoves?.length ?? 0) > 0)
    // KO en LIGUE DE FUSION (y_fusion_*) : on FORCE un whiteout → la carte renvoie au DÔME DE FUSION (Autel). L'épreuve
    //   de l'AUTEL (fusion:TRIAL), elle, ne whiteout PAS (on y est déjà — on reste pour re-fusionner). Scopé y_fusion_*.
    const isFusionLeague = isFusionLeagueTrainer(storeState.trainer?.trainerId)
    // HAUT FAIT — DÉFAITE (KO TOTAL) dès qu'on a mis un pied dans la Ligue de Fusion (FUSION_UNLOCK_MARKER) : on compte
    //   TOUT wipe, PAS seulement les combats de la Ligue → entraînement, reflets/duels, Ligue de base, gauntlet fusion,
    //   sauvage… tout ce qui te met KO total grignote le badge du palier ACTIF (activeFusionTier). Le palier se fige à sa
    //   complétion (bronze bouclé → les wipes comptent pour argent). Voulu par Sartay (« tout ce qui entraîne + KO total »).
    if (isLose && isTrainerDefeated(FUSION_UNLOCK_MARKER)) recordFusionLeagueDefeat(activeFusionTier((m) => isTrainerDefeated(m)))
    // GÉNÉRIQUE DE DÉFAITE (Ligue de Fusion) : à la défaite d'une salle, on liste PAR QUELLE ATTAQUE chaque fusion est
    //   tombée (record __lastHitBy posé par le moteur) → overlay 5s thématique avant le renvoi à l'Autel. null sinon.
    // COULOIR PLATINE : le vaincu doit lire QUI l'a battu (le tenant, pas le décor « LE TRÔNE ») et ce que sa chute
    //   a coûté (+1 point au Maître) — platineFoeName / platineDefeatLines étaient composés mais jamais lus (19/10/2026).
    const isPlatineRoom = storeState.trainer?.trainerId === PLATINE_TRAINER_ID
    const fusionDefeat = (isFusionLeague && b.outcome === "lose")
        ? { trainerName: (isPlatineRoom ? platineFoeName : null) ?? getTrainer(storeState.trainer?.trainerId ?? "")?.name ?? "LA LIGUE DE FUSION",
            epilogue: isPlatineRoom && platineDefeatLines ? [...platineDefeatLines] : undefined,
            koLog: b.player.team.filter((m) => m.currentHp <= 0).map((m) => {
                const hit = (m as { __lastHitBy?: { move: string; by: string } }).__lastHitBy
                return { victim: m.nickname ?? getSpecies(m.speciesId)?.name ?? m.speciesId, move: hit?.move ?? "—", by: hit?.by ?? "—" }
            }) }
        : null
    platineFoeName = null; platineDefeatLines = null // consommés : ne jamais fuiter sur une défaite suivante
    // Expose les évolutions pour la cinématique post-combat (jouée après "QUITTER").
    // ✨ FRÉNÉSIE SHINY (anniversaire Jacanon) : un shiny CAPTURÉ pendant la fenêtre décompte une des captures de la
    //   fête. Ce sont les CAPTURES qui comptent, jamais les rencontres (cf. data/shinyFrenzy). Le Dieu Spaghetti
    //   commente sur le canal d'après-combat, sans écraser une récompense déjà posée.
    if (b.outcome === "caught" && !isFactory && !isRun2GhostLoss) {
        const foe = b.enemy.team[b.enemy.activeIndex]
        if (foe?.shiny) {
            const fz = recordShinyFrenzyCapture()
            if (fz) rematchReward = rematchReward
                ? { ...rematchReward, lines: [...rematchReward.lines, shinyFrenzyCaptureMessage(fz.left)] }
                : { npcId: "y_dome_spaghetti", npcName: "DIEU SPAGHETTI", lines: [shinyFrenzyCaptureMessage(fz.left)] }
            // 🥷 FRÉNÉSIE DU VOLEUR (vol 9) : le premier shiny capturé l'éteint (celle du génie, si elle court, passe d'abord). Seul un
            //   shiny NÉ compte : ni un chromatique forgé par la Shiny Ball, ni un shiny éphémère du vœu de Task1.
            else if (!b.shinyBallCapture && !isEphemeralShiny(foe) && recordThiefFrenzyCapture()) b.events.push({ kind: "message", text: THIEF_FRENZY_CAUGHT_LINE })
        }
    }
    // VŒU DE TASK1 : le génie prévient qu'un shiny éphémère a usé une charge (ou s'est éteint). Sur le canal
    //   d'après-combat, APRÈS que toutes les branches ont posé leur récompense — on complète, on n'écrase pas.
    if (shinyFadeLines.length) rematchReward = rematchReward
        ? { ...rematchReward, lines: [...rematchReward.lines, ...shinyFadeLines] }
        : { npcId: DUEL_DREAM_NPC, npcName: "🧞 LE GÉNIE", lines: shinyFadeLines }
    setStore({ battle: b, evolutions: evos, trainer: null, whiteout: isLose && (!isFusionTrial || isFusionLeague), sbireWin, sbireRewardMsg, aceWin, aceRewardMsg, aceLossTaunt, nemesisLossTaunt, badgeAwarded, giftCtMove, rematchReward, newDexEntry, championRun, arenaRun, chainRematchId, pendingLearn, duelResult, frontierResult, stoneReward, lavapetitTeaser, run3Tip, fusioBallOffer, loopOffer, fusionParentReward, fusionSacre, fusionDefeat, platineSacre, platineDefeat, megamonarxReveal, pnj6TradeOffer, justCaught: b.outcome === "caught", ngplusFinalPending: storeState.ngplusFinalPending || ngplusMaitreWin, ngplusFinalResult })

    // 4) Sauvegarde persistante (DB).
    persistYellowSave()

    // 5) SAIYAN : convertit les niveaux gagnés ce combat en points (règle amende/quota).
    void processSaiyanPoints()
}

export function endBattle() {
    // On garde évolutions + whiteout : ils se jouent une fois le combat quitté.
    clearBattleSnapshot() // #8 : sortie de combat → pas de reprise fantôme
    swapCache = { src: null, out: null }
    setStore({ battle: null, evolutions: storeState.evolutions, trainer: null, whiteout: storeState.whiteout, pvpCtx: null })
}

export function clearEvolutions() {
    setStore({ battle: storeState.battle, evolutions: [], trainer: storeState.trainer, whiteout: storeState.whiteout })
}

/** ANNULE une évolution (touche B pendant la cinématique) : restaure la forme + les moves d'avant. */
export function cancelEvolution(uid: string) {
    const evo = storeState.evolutions.find((e) => e.uid === uid)
    if (!evo) return
    const team = getPlayer().team
    const mon = team.find((m) => m.uid === uid)
    if (!mon) return
    mon.speciesId = evo.beforeSpeciesId
    mon.moves = evo.beforeMoves.map((m) => ({ ...m }))
    mon.pendingMoves = [...evo.beforePendingMoves]
    // PV re-plafonnés au maximum de la forme d'ORIGINE : un soin fait après l'évolution (vœu de Gass) ne doit pas laisser de PV en trop.
    const sp0 = getSpecies(mon.speciesId)
    if (sp0) mon.currentHp = Math.min(mon.currentHp, fullStats(mon, sp0).hp)
    setTeam([...team])
    persistYellowSave()
}

/** Consommé par l'UI une fois le Hall of Fame (sacre du Champion) joué. */
export function clearChampion() {
    setStore({ championRun: null })
}

/** Boss à 2 phases : id du dresseur dont le rematch doit s'enchaîner direct après la victoire ; null sinon. */
export function useChainRematch(): string | null {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().chainRematchId,
        () => getSnapshot().chainRematchId,
    )
}
export function clearChainRematch() {
    setStore({ chainRematchId: null })
}

/** Au moins un Daemon a une attaque en attente → on déclenche le prompt d'apprentissage post-combat. */
export function usePendingLearn(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().pendingLearn,
        () => getSnapshot().pendingLearn,
    )
}
export function clearPendingLearn() {
    setStore({ pendingLearn: false })
}

/** #7 — APPRENTISSAGE EN COMBAT : le joueur apprend TOUT DE SUITE une attaque débloquée au
 *  level-up alors que ses 4 slots étaient pleins (utilisable dès ce combat). `slot` = index de la
 *  capacité à oublier ; `slot=null` = renoncer. MUTE le Daemon de COMBAT EN PLACE (on ne crée
 *  PAS de nouveau ref `battle` : sinon BattleScreen rejouerait le playback du tour). La résolution
 *  est reportée à l'équipe persistante au finishBattle (toMonInstance copie moves + pendingMoves).
 *  BattleScreen force lui-même son re-render. Sans effet en PvP (apprentissage y reste post-combat). */
export function resolveBattleLearn(uid: string, moveId: string, slot: number | null) {
    const b = storeState.battle
    if (!b || storeState.pvpCtx) return
    const mon = b.player.team.find((m) => m.uid === uid)
    if (!mon || !mon.pendingMoves?.includes(moveId)) return
    mon.pendingMoves = mon.pendingMoves.filter((id) => id !== moveId)
    if (slot !== null && slot >= 0 && slot < mon.moves.length) {
        const mv = getMove(moveId)
        const pp = mv?.pp ?? 5
        mon.moves[slot] = { moveId, pp, ppMax: pp }
    }
    persistBattleSnapshot() // #8 : l'attaque apprise survit à un refresh
}

/** Consommé par la carte une fois le joueur renvoyé au Centre (ou redéposé à la Ligue). */
export function clearWhiteout() {
    setStore({ ...storeState, whiteout: false, aceLossTaunt: null, nemesisLossTaunt: null })
}

/** Raillerie d'ACE à la défaite du joueur (lue dans l'effet whiteout) ; null si la défaite n'est pas contre ACE. */
export function getAceLossTaunt(): string | null {
    return storeState.aceLossTaunt
}

/** DÉFI NÉMÉSIS — message de défaite (lu dans l'effet whiteout) ; null si la défaite n'est pas contre le némésis. */
export function getNemesisLossTaunt(): string | null {
    return storeState.nemesisLossTaunt ?? null
}

/** Consommé par la carte une fois l'explication du sbire affichée. */
export function clearSbireWin() {
    setStore({ ...storeState, sbireWin: null, sbireRewardMsg: null })
}

/** Message de récompense du sbire (lu au moment d'afficher l'explication). */
export function getSbireRewardMsg(): string | null {
    return storeState.sbireRewardMsg
}

/** Consommé par la carte une fois la récompense d'ACE affichée. */
export function clearAceWin() {
    setStore({ ...storeState, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null })
}

/** Consommé par la carte une fois l'issue du DUEL reflet traitée (récompenses appliquées). */
export function clearDuelResult() {
    setStore({ ...storeState, duelResult: null })
}

/** NG+ : consommé par l'UI qui lance le combat de fin de Ligue après le Hall of Fame. */
export function clearNgplusFinalPending() {
    setStore({ ...storeState, ngplusFinalPending: false })
}
/** NG+ : consommé par l'UI une fois l'issue du combat de fin de Ligue traitée (clôture / retry). */
export function clearNgplusFinalResult() {
    setStore({ ...storeState, ngplusFinalResult: null })
}

export function clearFrontierResult() {
    setStore({ ...storeState, frontierResult: null })
}

/** Message de récompense d'ACE (lu au moment d'afficher le dialogue post-combat). */
export function getAceRewardMsg(): string | null {
    return storeState.aceRewardMsg
}

/** Consommé par la carte une fois la notification de badge affichée. */
export function clearBadgeAwarded() {
    setStore({ ...storeState, badgeAwarded: null, giftCtMove: null, arenaRun: null })
}

/** Nom de l'attaque de la CT cadeau remise par le boss (lu à l'affichage). */
export function getGiftCtMove(): string | null {
    return storeState.giftCtMove
}

/** Récompense d'un rematch d'arène à afficher post-combat (énergie / CT) ; null sinon. */
export function getRematchReward(): BattleStoreState["rematchReward"] {
    return storeState.rematchReward
}

/** Consommé par la carte une fois la récompense de rematch affichée. */
export function clearRematchReward() {
    setStore({ ...storeState, rematchReward: null })
}

/** Première capture d'une espèce à célébrer (popup Pokédex post-combat) ; null sinon. */
export function useNewDexEntry(): BattleStoreState["newDexEntry"] {
    return useSyncExternalStore(subscribe, () => getSnapshot().newDexEntry, () => getSnapshot().newDexEntry)
}

/** Consommé par la carte une fois la popup de nouvelle entrée Pokédex fermée. */
export function clearNewDexEntry() {
    setStore({ ...storeState, newDexEntry: null })
}

// ============================================================
// PvP — combat joueur vs joueur (dual-déterministe, sans serveur d'arbitrage)
// ============================================================
//
// Les 2 clients gardent TOUJOURS le même état CANONIQUE (A="player", B="enemy")
// → clé du déterminisme. Pour l'INVITÉ (role B), useBattle() renvoie une vue
// INVERSÉE (mémoïsée) afin que BattleScreen affiche son équipe en bas sans
// modification. Toute la bascule de perspective est isolée ici.
//
// ⚠️ RISQUE : tout repose sur le fait que les 2 clients appellent resolveTurnPvp
//   avec le MÊME état + les MÊMES actions. Voir note mémoire casino-pvp.

function flipSide(s: SideId): SideId { return s === "player" ? "enemy" : "player" }
function flipOutcome(o: BattleState["outcome"]): BattleState["outcome"] {
    return o === "win" ? "lose" : o === "lose" ? "win" : o
}

function swapEvent(e: BattleEvent): BattleEvent {
    switch (e.kind) {
        case "hp":
        case "faint":
        case "status":
        case "switchIn":
        case "vanish": // 🌩️ RANCŒUR CÉLESTE : sans bascule, l'invité B masquerait le MAUVAIS Daemon
            return { ...e, side: flipSide(e.side) }
        case "end": {
            const o = e.outcome
            return { ...e, outcome: o === "win" ? "lose" : o === "lose" ? "win" : o }
        }
        default:
            return e // message, ball : pas de notion de camp
    }
}

/** Vue inversée d'un état (affichage côté invité B). Pur. */
function swapBattle(b: BattleState): BattleState {
    return {
        ...b,
        player: b.enemy,
        enemy: b.player,
        forcedSwitch: b.forcedSwitch ? flipSide(b.forcedSwitch) : null,
        outcome: flipOutcome(b.outcome),
        events: b.events.map(swapEvent),
    }
}

// Cache de la vue inversée (réf. stable tant que l'état canonique ne change pas →
// requis par useSyncExternalStore).
let swapCache: { src: BattleState | null; out: BattleState | null } = { src: null, out: null }
function getDisplayBattle(): BattleState | null {
    const b = storeState.battle
    if (!b || storeState.pvpCtx?.role !== "B") return b
    if (swapCache.src !== b) swapCache = { src: b, out: swapBattle(b) }
    return swapCache.out
}

function mySide(ctx: PvpContext): SideId { return ctx.role === "A" ? "player" : "enemy" }

/**
 * Empreinte déterministe de l'état canonique (FNV-1a 32 bits) : PV/niveau/statut
 * de chaque Daemon + actif + seed + tour + phase. Identique des 2 côtés tant que
 * la synchro tient. Sert à DÉTECTER une désync (le checksum voyage avec l'action).
 */
function battleChecksum(b: BattleState): number {
    let h = 2166136261 >>> 0
    const add = (n: number) => { h = (h ^ (n >>> 0)) >>> 0; h = Math.imul(h, 16777619) >>> 0 }
    add(b.turn); add(b.phase === "ended" ? 1 : 0); add(b.seed >>> 0)
    for (const side of [b.player, b.enemy]) {
        add(side.activeIndex)
        for (const m of side.team) {
            add(m.currentHp); add(m.level)
            add(m.status === "NONE" ? 0 : m.status.charCodeAt(0))
        }
    }
    return h >>> 0
}

// Pont d'ENVOI : le hook réseau enregistre comment relayer une action (+ checksum).
let pvpSendHandler: ((seq: number, action: PlayerAction, checksum: number) => void) | null = null
export function setPvpSendHandler(fn: ((seq: number, action: PlayerAction, checksum: number) => void) | null) {
    pvpSendHandler = fn
}

/** ARTISANE (Sartay, 18/11/2026) — borne les pièces d'un combattant PvP (pièce 1 et pièce 2 d'une fusion) : stat parmi les six
 *  (sinon pièce retirée, drapeau éteint), pct 10–40, précision 20–100, PV à 100 %. Une pièce déjà valide n'est pas touchée (même
 *  état qu'avant pour un combat sans pièce ou à pièces honnêtes) ; si la borne change le PV max, les PV courants y sont plafonnés. */
function boundPvpPieces(m: BattleMon): void {
    if (!m.signatureItem && !m.signatureItem2) return
    const same = (a: BattleMon["signatureItem"], b: BattleMon["signatureItem"]) => !!a && !!b && a.stat === b.stat && a.pct === b.pct && a.precision === b.precision
    let changed = false
    if (m.signatureItem) {
        const p = sanitizePiece(m.signatureItem)
        if (!same(p, m.signatureItem)) { changed = true; m.signatureItem = p; if (!p) m.sigActive = undefined }
    }
    if (m.signatureItem2) {
        const p = sanitizePiece(m.signatureItem2)
        if (!same(p, m.signatureItem2)) { changed = true; m.signatureItem2 = p; if (!p) m.sigActive2 = undefined }
    }
    if (!changed) return
    const sp = getSpecies(m.speciesId)
    if (sp) m.currentHp = Math.min(m.currentHp, fullStats(m, sp).hp)
}

/** Démarre un combat PvP (les 2 clients construisent le MÊME état canonique). */
export function startPvpBattle(battle: BattleState, ctx: Omit<PvpContext, "seq" | "myAction" | "oppAction" | "won" | "desync">) {
    clearBattleSnapshot() // #8 : le PvP n'est jamais persisté (réseau) → on purge tout reliquat solo
    swapCache = { src: null, out: null }
    // PAS d'objets tenus en PvP : déterminisme dual-client. Les hooks (Vive Griffe/Focus Band/flinch…)
    // consomment du RNG conditionnellement → un objet non synchro entre les 2 clients désyncerait le match.
    // On retire donc heldItem des 2 équipes du COMBAT (copies BattleMon → l'équipe réelle n'est PAS touchée).
    for (const m of battle.player.team) { m.heldItem = undefined; m.heldItem2 = undefined }
    for (const m of battle.enemy.team) { m.heldItem = undefined; m.heldItem2 = undefined }
    // ARTISANE (Sartay, 18/11/2026) : les PIÈCES, elles, JOUENT en PvP (tirage sur le RNG seedé, identique des deux côtés) —
    //   mais BORNÉES pour les DEUX équipes, sur les deux clients (I4) : une équipe reçue du réseau n'est pas fiable.
    for (const m of [...battle.player.team, ...battle.enemy.team]) boundPvpPieces(m)
    mpLog("battle", "start", { battleId: ctx.battleId, role: ctx.role, checksum: battleChecksum(battle) })
    setStore({
        battle, evolutions: [], trainer: null, whiteout: false, energySpent: 0,
        sbireWin: null, sbireRewardMsg: null, aceWin: null, aceRewardMsg: null, aceLossTaunt: null, badgeAwarded: null, giftCtMove: null, rematchReward: null, newDexEntry: null,
        pvpCtx: { ...ctx, seq: 0, myAction: null, oppAction: null, won: null, desync: false },
    })
}

const PLACEHOLDER_ACTION: PlayerAction = { kind: "move", moveIndex: 0 }

/** Action locale du joueur en PvP (remplace le chemin solo). */
function submitPvpAction(action: PlayerAction) {
    const ctx = storeState.pvpCtx
    const battle = storeState.battle
    if (!ctx || !battle || battle.phase === "ended") return
    if (action.kind !== "move" && action.kind !== "switch") return // v1 : move/switch only
    if (ctx.myAction) return // déjà joué ce tour
    // Changement forcé de l'ADVERSAIRE : je dois attendre (je ne joue pas ce tour).
    if (battle.forcedSwitch && battle.forcedSwitch !== mySide(ctx)) return
    // 🔒 VERROU DE CHARGE (même règle qu'en solo) : une autre attaque devient la décharge, envoyée et facturée telle quelle.
    { const lk = chargeLock(battle, action, mySide(ctx)); if (lk.refusal) { showRefusal(battle, lk.refusal); return } action = lk.action }
    // 🌩️ RANCŒUR CÉLESTE : relance en étant invisible → refus LOCAL lisible (rien n'est envoyé ni facturé ; l'état partagé et le
    //   checksum ne bougent pas, seule la file d'affichage change).
    { const r = vanishRefusal(battle, action, mySide(ctx)); if (r) { showRefusal(battle, r); return } }

    // COÛT EN REPS — RUN 3 uniquement (concours) : le PvP coûte les REPS NORMAUX par attaque (comme le solo), pour que
    //   les duels du concours aient un vrai enjeu d'énergie. Hors run 3 : PvP GRATUIT (inchangé) ; le run FUSION paie
    //   50 JC au LANCEMENT (cf. useCasinoBattle). Fusion PvP (équipe éphémère) exclu. Déduction LOCALE (n'affecte pas
    //   le battleChecksum → pas de désync). Struggle (index sentinelle) reste gratuit.
    if (action.kind === "move" && action.moveIndex !== STRUGGLE_INDEX && effectiveRunWorld() === "run3" && !ctx.ephemeralTeam) {
        const meT = battle[mySide(ctx)]
        const meMon = meT.team[meT.activeIndex]
        // RUN 3 — DERNIÈRE ATTAQUE (même règle qu'en solo) : à court, l'attaque coûte tout ce qui reste.
        const cost = meMon ? run3LastAttackPay(moveCostRepsForAction(battle, action.moveIndex, meMon), getPlayer().reps, true) : 0
        if (cost > 0) {
            const cap = battleEnergyCap(getPlayer().badges.length)
            if (storeState.energySpent + cost > cap) return // plafond du combat atteint (l'UI grise déjà)
            if (!spendReps(cost)) return                    // solde global insuffisant → choisir un move moins cher / Lutte
            storeState = { ...storeState, energySpent: storeState.energySpent + cost }
        }
    }

    // Stats PvP : Daemon fétiche + attaque favorite (sur les attaques).
    // FUSION : on N'enregistre RIEN — le speciesId est éphémère ("fusion_uidA_uidB", disposé après le
    // combat), il polluerait pvpStats.daemonUse (persisté) → « fétiche » = id brut affiché/diffusé aux
    // autres joueurs + croissance non bornée. Comme l'épreuve solo (fusion:TRIAL), le PvP fusion ne compte pas.
    if (action.kind === "move" && !ctx.ephemeralTeam) {
        const t = battle[mySide(ctx)]
        const meMon = t.team[t.activeIndex]
        if (meMon) {
            const usedMove = action.moveIndex >= 0 ? meMon.moves[action.moveIndex]?.moveId : undefined
            recordPvpUse(meMon.speciesId, usedMove)
            // DÔME UNIQUEMENT : double le comptage dans domeStats si ce combat est un tournoi du Dôme.
            if (storeState.trainer?.trainerId === "frontier:DOME") recordDomeUse(meMon.speciesId, usedMove)
        }
    }

    storeState = { ...storeState, pvpCtx: { ...ctx, myAction: action } }
    // Le checksum de l'état COURANT voyage avec l'action → l'adversaire détecte une désync.
    const checksum = battleChecksum(battle)
    mpLog("action↗", { seq: ctx.seq, action, checksum })
    pvpSendHandler?.(ctx.seq, action, checksum)
    emit()
    tryResolvePvp()
}

/** Reçoit l'action de l'adversaire (relayée par le hook réseau). */
export function receivePvpAction(seq: number, action: PlayerAction, checksum?: number) {
    const ctx = storeState.pvpCtx
    const battle = storeState.battle
    if (!ctx || !battle || seq !== ctx.seq) {
        mpLog("action↙", "ignoré (seq périmé)", { seq, attendu: ctx?.seq })
        return
    }
    // ⚠️ Détection de désync : l'adversaire a joué sur un état différent du mien.
    if (typeof checksum === "number") {
        const mine = battleChecksum(battle)
        if (checksum !== mine) {
            mpLog("DÉSYNC", { recu: checksum, mien: mine, seq })
            storeState = { ...storeState, pvpCtx: { ...ctx, desync: true } }
            emit()
            return // on n'applique rien : combat à recharger
        }
    }
    mpLog("action↙", { seq, action })
    storeState = { ...storeState, pvpCtx: { ...ctx, oppAction: action } }
    emit()
    tryResolvePvp()
}

/** Résout le tour dès que les actions nécessaires sont réunies. */
function tryResolvePvp() {
    const ctx = storeState.pvpCtx
    const battle = storeState.battle
    if (!ctx || !battle || battle.phase === "ended") return

    let actionA: PlayerAction, actionB: PlayerAction
    if (battle.forcedSwitch) {
        // Seul le camp forcé rejoue (un switch) ; l'autre n'agit pas ce tour.
        const forcedMine = battle.forcedSwitch === mySide(ctx)
        const forcedAct = forcedMine ? ctx.myAction : ctx.oppAction
        if (!forcedAct) return
        actionA = battle.forcedSwitch === "player" ? forcedAct : PLACEHOLDER_ACTION
        actionB = battle.forcedSwitch === "enemy" ? forcedAct : PLACEHOLDER_ACTION
    } else {
        if (!ctx.myAction || !ctx.oppAction) return
        actionA = ctx.role === "A" ? ctx.myAction : ctx.oppAction
        actionB = ctx.role === "A" ? ctx.oppAction : ctx.myAction
    }

    const next = resolveTurnPvp(battle, actionA, actionB)
    mpLog("resolve", { seq: ctx.seq, turn: next.turn, checksum: battleChecksum(next), phase: next.phase })
    setStore({ battle: next, pvpCtx: { ...ctx, seq: ctx.seq + 1, myAction: null, oppAction: null } })
    if (next.phase === "ended") finishPvpBattle(next)
}

/** PvP — OBJETS TENUS RENDUS (Sartay, 18/11/2026). Les copies de combat PvP n'ont plus d'objets tenus (retirés au départ pour le
 *  déterminisme) : réécrire l'équipe depuis elles effaçait DÉFINITIVEMENT l'objet tenu de chaque Daemon engagé (ni sur le
 *  Daemon, ni rendu au sac). Chaque Daemon reprend donc ceux de son original d'avant-combat (même uid), au moment du setTeam.
 *  La pièce de l'Artisane, elle, est reposée depuis le sac par le store (I1).
 *  (Sartay, 18/11/2026, relecture) Appariement par POSITION (l'équipe du combat est l'équipe réelle dans le même ordre), avec
 *  contrôle d'uid ; à défaut, par uid seulement s'il est UNIQUE dans l'équipe réelle. Deux Daemons au même uid (uids d'avant le
 *  28/10) ne se partagent donc jamais l'objet de l'un d'eux : avant, l'objet était DUPLIQUÉ sur les deux. */
function withRealHeldItems(team: MonInstance[]): MonInstance[] {
    const realTeam = getPlayer().team
    const uidCount = new Map<string, number>()
    for (const r of realTeam) uidCount.set(r.uid, (uidCount.get(r.uid) ?? 0) + 1)
    return team.map((m, i) => {
        const r = realTeam[i]?.uid === m.uid ? realTeam[i]
            : uidCount.get(m.uid) === 1 ? realTeam.find((x) => x.uid === m.uid) : undefined
        if (!r || (m.heldItem === r.heldItem && m.heldItem2 === r.heldItem2)) return m
        const out: MonInstance = { ...m, heldItem: r.heldItem }
        if (r.heldItem2) out.heldItem2 = r.heldItem2
        else delete out.heldItem2
        return out
    })
}

/** Fin de combat PvP : CHAQUE client persiste SON propre camp (XP/KO réels). */
function finishPvpBattle(b: BattleState) {
    const ctx = storeState.pvpCtx
    if (!ctx) return
    const side = mySide(ctx)
    const won = ctx.role === "A" ? b.outcome === "win" : b.outcome === "lose"
    recordPvpResult(won ? "win" : "loss") // réputation

    // FUSION PvP : équipe de combat éphémère → on ne persiste RIEN (ni stats, ni évolution).
    // Sinon setTeam(toMonInstance) écraserait la vraie équipe par les fusions (et perdrait frozenSpd).
    let evos: ReturnType<typeof evolveTeam> = []
    if (!ctx.ephemeralTeam) {
        // Réputation PvP : dégâts infligés par MES Daemons ce duel (top-5 « plus gros dégâts »). FUSION exclue
        //   (équipe éphémère → speciesId jetable) comme recordPvpUse. Non rétroactif (compte à partir de maintenant).
        if (b.dmgByAttacker?.[side]) recordPvpDamage(b.dmgByAttacker[side])
        setTeam(withRealHeldItems(b[side].team.map(toMonInstance))) // objets tenus rendus (retirés au départ, cf. startPvpBattle)
        const team = getPlayer().team
        evos = evolveTeam(team)
        if (evos.length > 0) {
            for (const e of evos) for (const id of e.chainIds) { markCaught(id); markCaughtThisRun(id) } // toute la chaîne (base incluse) au Pokédex
            for (const e of evos) recordEvo3IfFinal(e.toId) // HAUT FAIT « 6 Daemons au stade final »
            setTeam([...team])
        }
    }
    // COMBAT AMICAL : après CHAQUE match PvP (gagnant comme perdant) on soigne l'équipe à fond
    // (PV/statut/PP) → un match casino ne déprime jamais ton équipe PvE. Pas de white-out : tu
    // restes sur place pour enchaîner / faire la revanche.
    // FUSION : la vraie équipe n'a PAS combattu (fusions éphémères) → NE PAS la soigner (sinon soin
    // gratuit à volonté en enchaînant des combats de fusion). Cohérent avec l'épreuve solo (0 soin).
    if (!ctx.ephemeralTeam) healAllTeam()
    setStore({ battle: b, evolutions: evos, whiteout: false, pvpCtx: { ...ctx, won } })
    persistYellowSave()
    void processSaiyanPoints()
}

/** Fin par départ de l'adversaire. `deliberate` distingue un ABANDON volontaire (bouton →
 *  combat VALIDÉ, XP) d'une DÉCONNEXION (bug/réseau → combat ANNULÉ, aucune XP). */
export function pvpForfeit(byMe: boolean, deliberate = true) {
    const ctx = storeState.pvpCtx
    const battle = storeState.battle
    if (!ctx) return
    if (!battle || battle.phase === "ended") { setStore({ pvpCtx: null }); return }
    if (byMe) {
        // Je quitte : équipe mutée NON enregistrée (état d'avant-combat gardé).
        recordPvpResult("forfeit") // réputation : compté comme abandon (+ défaite)
        setStore({ battle: null, pvpCtx: null })
        persistYellowSave()
        return
    }
    // DÉCONNEXION de l'adversaire (non délibérée) → match ANNULÉ : aucune XP, aucun résultat
    // enregistré, je reviens sur la carte. (Évite le jackpot d'XP sur une coupure réseau.)
    if (!deliberate) {
        setStore({ battle: null, pvpCtx: null })
        return
    }
    // ABANDON délibéré → je gagne et je touche l'XP NORMALE (multiplier 1 : fini le ×2 qui
    // faisait gagner ~7 niveaux d'un coup). Comme tout match PvP, mon équipe est soignée ensuite.
    const side = mySide(ctx)
    const ended = applyForfeitWin(battle, side, { multiplier: 1, headline: `${ctx.oppNickname} a abandonné le combat !` })
    recordPvpResult("win") // réputation
    if (!ctx.ephemeralTeam && battle.dmgByAttacker?.[side]) recordPvpDamage(battle.dmgByAttacker[side]) // dégâts du duel joué (top-5)
    if (!ctx.ephemeralTeam) setTeam(withRealHeldItems(ended[side].team.map(toMonInstance))) // FUSION : équipe éphémère jamais persistée ; objets tenus rendus
    if (!ctx.ephemeralTeam) healAllTeam() // combat amical terminé → équipe soignée (FUSION : rien à soigner, elle n'a pas combattu)
    setStore({ battle: ended, pvpCtx: { ...ctx, won: true } })
    persistYellowSave()
    void processSaiyanPoints()
}

// ============================================================
// Hooks de lecture (React) — la référence reste stable entre tours.
// ============================================================

export function useBattle(): BattleState | null {
    // En PvP côté invité (B), renvoie la vue INVERSÉE mémoïsée (cf. getDisplayBattle).
    return useSyncExternalStore(subscribe, getDisplayBattle, getDisplayBattle)
}

/** Contexte PvP courant (null hors PvP). */
export function usePvpCtx(): PvpContext | null {
    return useSyncExternalStore(subscribe, () => getSnapshot().pvpCtx, () => getSnapshot().pvpCtx)
}

export function useEvolutions(): TeamEvolution[] {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().evolutions,
        () => getSnapshot().evolutions,
    )
}

/** LIGUE : le sacre du Champion (Hall of Fame) à jouer, ou null. */
export function useChampionRun(): BattleStoreState["championRun"] {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().championRun,
        () => getSnapshot().championRun,
    )
}

/** ARÈNE : victoire de gym à graver au Hall of Fame par arène (équipe gelée + badge), ou null. */
export function useArenaRun(): BattleStoreState["arenaRun"] {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().arenaRun,
        () => getSnapshot().arenaRun,
    )
}

export function useWhiteout(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().whiteout,
        () => getSnapshot().whiteout,
    )
}

export function useSbireWin(): number | null {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().sbireWin,
        () => getSnapshot().sbireWin,
    )
}

export function useAceWin(): number | null {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().aceWin,
        () => getSnapshot().aceWin,
    )
}

export function useDuelResult(): BattleStoreState["duelResult"] {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().duelResult,
        () => getSnapshot().duelResult,
    )
}

export function useFrontierResult(): BattleStoreState["frontierResult"] {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().frontierResult,
        () => getSnapshot().frontierResult,
    )
}

export function useNgplusFinalPending(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().ngplusFinalPending,
        () => false,
    )
}

export function useNgplusFinalResult(): BattleStoreState["ngplusFinalResult"] {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().ngplusFinalResult,
        () => null,
    )
}

export function useBadgeAwarded(): BadgeId | null {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().badgeAwarded,
        () => getSnapshot().badgeAwarded,
    )
}

export function useRematchReward(): BattleStoreState["rematchReward"] {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().rematchReward,
        () => getSnapshot().rematchReward,
    )
}

/** Don de la Pierre Gékroc (mini-boss Centrale) → notification post-combat ; null sinon. */
export function useStoneReward(): string | null {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().stoneReward,
        () => getSnapshot().stoneReward,
    )
}
export function clearStoneReward() {
    setStore({ stoneReward: null })
}

/** RUN 3 — teaser Dieu Spag sur Lavapetit à afficher post-combat ('seen'|'caught'), ou null. */
export function useLavapetitTeaser(): BattleStoreState["lavapetitTeaser"] {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().lavapetitTeaser,
        () => getSnapshot().lavapetitTeaser,
    )
}
export function clearLavapetitTeaser() {
    setStore({ lavapetitTeaser: null })
}
/** RUN 3 — rappel des règles du concours à afficher post-combat ('capture'), ou null. */
export function useRun3Tip(): BattleStoreState["run3Tip"] {
    return useSyncExternalStore(subscribe, () => getSnapshot().run3Tip, () => getSnapshot().run3Tip)
}
export function clearRun3Tip() {
    setStore({ run3Tip: null })
}

/** LIGUE DE FUSION — le Dieu Spaghetti propose-t-il l'achat d'une Fusio-Ball (post-sacre, transitoire) ? */
export function useFusioBallOffer(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().fusioBallOffer,
        () => getSnapshot().fusioBallOffer,
    )
}
export function clearFusioBallOffer() {
    setStore({ fusioBallOffer: false })
}

/** BOUCLE ENDGAME — le Dieu Spaghetti propose-t-il de recréer son Daemon & rejouer le run 1 (post-capture Ukognofy
 *  ou post-sacre OR, transitoire) ? Consommé UNE fois par le client puis clearé. */
export function useLoopOffer(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().loopOffer,
        () => getSnapshot().loopOffer,
    )
}
export function clearLoopOffer() {
    setStore({ loopOffer: false })
}

/** LIGUE DE FUSION — message « XP reversée aux parents » à afficher en fin de combat (transitoire), ou null. */
export function useFusionParentReward(): string | null {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().fusionParentReward,
        () => getSnapshot().fusionParentReward,
    )
}
export function clearFusionParentReward() {
    setStore({ fusionParentReward: null })
}

/** LIGUE DE FUSION — roster vainqueur à GRAVER au Hall of Fame (posé au sacre du Dieu Spaghetti), ou null. */
export function useFusionSacre(): { tier: string; team: FusionChampionMon[] } | null {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().fusionSacre,
        () => getSnapshot().fusionSacre,
    )
}
export function clearFusionSacre() {
    setStore({ fusionSacre: null })
}

/** LIGUE DE FUSION — DÉFAITE : récap des attaques fatales (générique 5s), ou null. Cleared après l'overlay → whiteout. */
export function useFusionDefeat(): { trainerName: string; koLog: { victim: string; move: string; by: string }[]; epilogue?: string[] } | null {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().fusionDefeat,
        () => getSnapshot().fusionDefeat,
    )
}
export function clearFusionDefeat() {
    setStore({ fusionDefeat: null })
}

/** 🐉🪨 MÉGAMONARX — un Dracolithe niv100 vient-il de transcender (à la victoire de la Ligue de Fusion) ? Le client
 *  lit ce signal one-shot pour jouer la cinématique historique puis appelle clearMegamonarxReveal + persiste. */
export function useMegamonarxReveal(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().megamonarxReveal,
        () => getSnapshot().megamonarxReveal,
    )
}
export function clearMegamonarxReveal() {
    setStore({ megamonarxReveal: false })
}

/** PNJ 6 (Échangeur Grotte) — propose-t-il l'échange Crocavern ↔ team[0] (post-victoire, transitoire) ? */
export function usePnj6TradeOffer(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().pnj6TradeOffer,
        () => getSnapshot().pnj6TradeOffer,
    )
}
export function clearPnj6TradeOffer() {
    setStore({ pnj6TradeOffer: false })
}

/** Un Daemon vient d'être capturé (signal transitoire pour l'UI, ex. carrousel génétique). */
export function useJustCaught(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => getSnapshot().justCaught,
        () => getSnapshot().justCaught,
    )
}
export function clearJustCaught() {
    setStore({ justCaught: false })
}
