// src/lib/gamebook/yellow/store/playerStore.ts
//
// Nexus Jaune Éclair — état PERSISTANT du joueur : équipe (max 6), PC (réserve),
// objets. Store externe (useSyncExternalStore). Source de vérité hors combat ;
// le combat travaille sur une COPIE de l'équipe et resynchronise à la fin.

import { useSyncExternalStore } from "react"
import type { MonInstance, MoveSlot } from "../battle/types"
import { fullStats } from "../battle/stats"
import { getSpecies, SPECIES, registerCustomSpecies, isCustomSpeciesId, CANONICAL_NEMESIS, PERMANENT_OFF_DEX_SPECIES } from "../data/species"
import { freshShinyWish, SHINY_WISH_DEFAULT_CHARGES, type ShinyWishState } from "../data/ephemeralShiny"
import { emptyThiefState, stateAfterTheft, thiefEligibleVictims, THIEF_ITEM_ID, THIEF_LUXE_GIFT, THIEF_LUXE_ITEM_ID, THIEF_BALL_GIFT_ID, THIEF_MAX_THEFTS, THIEF_BONBON_GIFT, THIEF_SWAP_PATES, thiefFrenzyPending, thiefFrenzyRunning, startPendingThiefFrenzy, thiefFrenzyAfterCapture, thiefFrenzyEndLabel, thiefDayKey, THIEF_FAKE_FAREWELL, type ThiefState, type ThiefGift, type ThiefLootView } from "../data/thief"
import { freshDexWish, DEX_WISH_DEFAULT_CHARGES, type DexWishState } from "../data/dexWish"
import { galijahDailyRegime, galijahDailyAvailable, isoDay, type GalijahDailyState } from "../data/galijahDaily"
import { freshShinyFrenzy, onShinyCaptured, SHINY_FRENZY_DEFAULT_HOURS, SHINY_FRENZY_DEFAULT_CAPTURES, SHINY_FRENZY_CHANCE, type ShinyFrenzyState } from "../data/shinyFrenzy"
import { freshShopSurtax, shopSurtaxMult, surtaxedPrice, type ShopSurtaxState } from "../data/shopSurtax"
import { cashAllowanceLeft, settleDailyCashout, openCashDay } from "../poker/cashGame"
import { NEMESIS_ARMED_MARKER, NEMESIS_DONE_MARKER, nemesisRewardBlockedMarker } from "../data/nemesisChallenge"
import { LEAGUE_PLUS3_MARKER, FUSION_TIER_MARKER } from "../data/fusionLeague"
import { clanOfSpecies, type ClanKey } from "../data/clans"
import { type CustomSpec, type StoredCustomDaemon, buildCustomSpecies, buildNemesis, customStarterSpeciesId, customLineageBaseId } from "../create/customSpecies"
import { existingNemesisBase } from "../create/nemesisArchitect"
import { FUSION_BASE_SPECIES } from "../data/fusionBaseSpecies"
import { setFusionTypeChoiceResolver } from "../data/fusionSpecies"
import { leagueFusionSpecies } from "../data/leagueFusionDex"
import { getGauntletTeam } from "./fusionGauntlet" // LEAF (types only) — pas de cycle. Fallback de gel du roster reflet.
import { BADGE_REPS, BADGE_REPS_DAILY_CAP } from "../data/run1Badges"
import { getEvoSpriteFromMemory } from "../data/fusionSpriteRegistry"
import { craftLifetimeCap, dedupeCraftedItemIds, uniqueCraftedItemId, craftsUsedFloor, sanitizePiece, effectivePiece, sanitizeTradePiece, equippedCraftedItemOf, withoutPieceFields, tradePayload, unpackTradedMon, type CraftStat, type CraftedItem, type TradePiece } from "../data/artisane"
import { FISHING_ROD_ITEM_ID } from "../data/fishing"
import { LAMP_ITEM_ID, genieFxMarker, genieExtMarker, isGeniePaidMarker, isGenieInFlightMarker, isNemesisSealMarker, isKnownGenieEffectKind, GENIE_PERSISTENT_EFFECT_KINDS } from "../data/genieLamp"
import { pcLiveUids, prunePcBoxes, createBox, renameBox, deleteBox, assignBox, newPcBoxId, type PcBoxes } from "../data/pcBoxes"
import { UKOGNOFY_SPECIES } from "../data/ukognofy"
import { tradeEvolutionTarget, applyEvolution, type EvolutionResult } from "../battle/evolution"
import { getMove } from "../data/moves"
import { getItem, MAGNETOR_EVO_ITEM, SUPER_PASTA_ITEM_ID, PATE_LUXE_ITEM_ID, PATE_LUXE_VOLEUR_ITEM_ID, TIRAMISU_ITEM_ID, BERTIE_ITEM_ID, BONBON_EV_ITEM_ID } from "../data/items"
import { IV_MAX } from "../data/ivConfig"
import { isHeldItem, getHeldItem } from "../data/heldItems"
import { SAIYAN_POINT_VALUE } from "../data/saiyanConfig"
import { BADGE_REPS_CAP_BONUS } from "../data/badges"
import { getCt, canLearnCt, purchasableCts, run2BlackjackCtPool, MASTER_CT_IDS, type BadgeId } from "../data/cts"
import { emptyLabDefi, casinoWinningCase, CASINO_NUM_CASES, CASINO_MIN_BET, CASINO_MAX_BET, CASINO_WIN_MULT, CASINO_BANKRUPT_STREAK, CASINO_BANKRUPT_COOLDOWN_MS, TONYTONY_TARGET, TONYTONY_SHINY_TARGET, TONYTONY_LEVEL, TONYTONY_SPECIES, MEROREM_SPECIES, DAILY_TICKET_VALUE, TICKET_QUEUE_MAX, ROULETTE_CLAIMED_MAX, BLESSING_QUEUE_MAX, casinoFloorTiles, isCasinoFloorTile, CHIP_MIN, CHIP_MAX, CHIP_TICKET_VALUE, isSecretChipMilestone, clampTicketValue, SPAG_GIFT_TICKET_COUNT, SPAG_GIFT_TICKET_VALUE, STEP_GIFT_CREDIT, BLACKJACK_CT_TARGET, BLACKJACK_CT_ID, BLACKJACK_CT_NGPLUS_TARGET, type LabDefiState, type LabActiveDefi } from "../data/labDefis"
import { emptyFunDefis, funArenaOpen, funArenaRewardScaled, funSprintReward, funDailyZones, FUN_ARENA_WINDOW_MS, FUN_SPRINT_WINDOW_MS, FUN_DAILY_WINDOW_MS, type FunDefisState, type FunDefiKind } from "../data/funDefis"
import { funDailyTarget } from "../data/encounters"
import { createMonInstance } from "../battle/factory"
import { emptyYellowStats, emptyAchTrack, ENERGY_LOG_MAX, MSG_LOG_MAX, type YellowStats, type AchTrack } from "../storage/save"
import type { StatKey } from "../battle/types"
import type { AnanasVariant } from "../data/ananas"
import { expForLevel, levelFromExp, applyExp, MAX_LEVEL, type ExpResult } from "../battle/xp"
import type { WildPlayerCtx } from "../data/encounters"
import { aceTargetLevel, bestCounter, ACE_EASY_START, baseSpeciesOf, ACE_PANTHEON_WIN } from "../data/ace"
import { GEKROC_STONE_ITEM, PANTHEON_BASE_ID, PANTHEON_STONE_EVOS } from "../data/gekroc"
import { markCaught, getPokedex } from "./pokedexStore"
import type { PokeType } from "../battle/types"

export const TEAM_MAX = 6

/** Super Pasta : +1 niveau. Prix = (120 + bonus journalier) × 1.5^achats du RUN. Prix DOUBLÉ (ex-60) : la Super
 *  Pasta est désormais aussi offerte gratuitement par la ferveur de clan (badge d'un allié), donc plus chère à l'achat. */
export const SUPER_PASTA_BASE = 120
/** Le prix plancher augmente de ce montant à chaque nouveau jour de jeu. */
export const SUPER_PASTA_DAILY_INCREASE = 3
export const SUPER_PASTA_GROWTH = 1.5

interface PlayerState {
    team: MonInstance[]
    pc: MonInstance[]
    /** PC — boîtes du joueur, PAR MONDE (cf. data/pcBoxes). Absent = aucune boîte. */
    pcBoxes?: PcBoxes
    items: Record<string, number>
    /** Portefeuille : reps stockés (dépensés en boutique ET pour attaquer). Persisté. */
    reps: number
    /** Plafond de stockage des reps (1000 au départ, augmenté par les badges d'arène). */
    repsCap: number
    /** Dernier jour tické (reset quotidien pasta/sbire). */
    creditedThrough: string
    /** High-water des reps banquées en énergie (total déjà crédité). -1 = non initialisé. */
    repsBankedTotal: number
    /** Cadeau de bienvenue (100 énergie) déjà réclamé ? */
    welcomeGift: boolean
    /** 1re partie de poker (tuto solo house-funded) déjà jouée ? → ensuite = cash quotidien / multi. */
    pokerFirstGameDone: boolean
    /** CASH QUOTIDIEN vs les boss : tapis du jour de chaque boss (nom → reps ; 0 = ruiné/out du jour). Persiste
     *  entre tes parties du jour, reset à minuit (UTC). Le DON de la maison à chaque boss = pokerCashCap. */
    pokerBossStacks: Record<string, number>
    pokerCashCap: number   // tapis du MENU DU JOUR donné à chaque boss, fixé à ta 1re assise du jour (borne aussi ton buy-in)
    pokerCashDate: string  // jour courant du cash, « menu:AAAA-MM-JJ » (reset des tapis boss quand il change)
    casinoNetToday?: number // CASINO : NET déjà réglé le jour casinoNetDate (signé) — plafond CASINO_DAILY_NET_CAP (20/10/2026)
    casinoNetDate?: string
    /** Cadeau du DIEU SPAG (+150 énergie, one-shot événementiel) déjà réclamé ? */
    spagGift: boolean
    /** Cadeau du DIEU DES PÂTES (poster mural du Centre, +100 énergie, one-shot) déjà réclamé ? */
    pastaGodGift: boolean
    /** Nb de Super Pastas achetés DANS LE RUN (remis à 0 au démarrage d'un run, plus chaque jour ; gonfle le prix ×1.5). */
    pastaBoughtToday: number
    /** VŒU DU GÉNIE (cap casino) : énergie MISÉE au casino aujourd'hui (reset quotidien). */
    casinoSpentToday: number
    /** VŒU DU GÉNIE (cap casino) — plafond de mise QUOTIDIEN PROGRESSIF : démarre à 50 ⚡, +10/jour, plafonné à 1000 ⚡/jour (Jacanon regagne sa liberté peu à peu). */
    casinoCapToday?: number
    /** Bonus cumulé sur le prix plancher du Super Pasta (+3 par jour de jeu écoulé). */
    pastaDayBonus: number
    /** DÔME : nb de tournois gagnés (titres) → tier max débloqué + palmarès. Permanent. */
    domeChampionships: number
    /** Ids des dresseurs déjà battus. */
    defeatedTrainers: string[]
    /** Ids des dresseurs déjà RE-battus (match retour / rematch fait). */
    rematchedTrainers: string[]
    /** Badges d'arène gagnés (Feu/Plante/Eau). */
    badges: BadgeId[]
    /** Stats d'effort du jour (PushQuest) qui modulent les rencontres. Null = neutre. */
    wildCtx: WildPlayerCtx | null
    /** Cinématique d'intro (choix du starter) déjà jouée ? */
    introSeen: boolean
    /** Victoires sur le sbire AUJOURD'HUI (reset au tick quotidien ; plafond 2). */
    sbireDefeatsToday: number
    /** Combats vs équipes de JOUEURS du palmarès (champ:, ×1,5 XP) LANCÉS aujourd'hui (reset quotidien ; plafond 3). Optionnel (défaut 0). */
    champBattlesToday?: number
    /** Daemomaniaque : consultations du jour (reset au tick ; 5 gratuites puis payant). Optionnel (défaut 0). */
    consultsToday?: number
    /** L'ARCHIVISTE — nb de matchs disputés aujourd'hui (max 5, reset quotidien) → cap du jour. */
    archivisteMatchesToday?: number
    /** L'ARCHIVISTE — nb de VICTOIRES du jour contre lui (reset quotidien) → escalade la difficulté (perdre ne durcit rien). */
    archivisteWinsToday?: number
    /** HAUTS FAITS — ids de trophées dont les reps sont déjà crédités (une fois). GLOBAL (union tous mondes). */
    badgeRepsClaimed?: string[]
    /** HAUTS FAITS — reps déjà distribués aujourd'hui par le drip (plafond quotidien, reset au tick). */
    badgeRepsToday?: number
    /** Daemomaniaque — comparaisons PAYANTES (équipe vs Pokédex) faites aujourd'hui (reset au tick ; gonfle le prix ×1,5). Optionnel, défaut 0. */
    comparisonConsultsToday?: number
    /** VIEUX SAGE SAIYAN : points Saiyan redistribués aujourd'hui (reset au tick ; plafond 20/jour). Optionnel (défaut 0). */
    sageSaiyanPointsToday?: number
    /** ANANAS : nb de badges au dernier combat (run 1-3 : dispo si badges.length dépasse) — défaut 0. */
    ananasLastBadgeCount?: number
    /** ANANAS : jour du dernier combat en run 4 (1/jour, comparé à creditedThrough) — défaut "". */
    ananasDate?: string
    /** ANANAS : niveau-pic de son équipe en run 4 (cliquet, ne redescend jamais) — défaut 0. */
    ananasPeakLevel?: number
    /** OBSOLÈTE depuis 12/08 (Galijah est désormais piloté par le nb d'ESPÈCES du Pokédex, cf. armGalijahByDex/galijahCountdown). Champ conservé pour compat de save, plus lu/écrit. Optionnel. */
    capturesToday?: number
    /** Victoires totales sur le sbire (cumulatif → cycle des explications app). */
    sbireWinsTotal: number
    /** Réputation PvP (matchs + usages pour fétiche/favorite). */
    pvpStats: PvpStats
    domeStats?: DomeStats // stats DÔME UNIQUEMENT (fétiches + bilan tournois) — optionnel, défaut vide
    towerStats?: DomeStats // TOUR DE COMBAT : combats V/D + fétiches (même forme que le Dôme)
    factoryStats?: DomeStats // USINE DE COMBAT : combats V/D + Daemons loués fétiches
    /** Bilan PAR TIER du Dôme (tierId → {wins, losses}) : pilote les malus anti-farm (remboursement −30 %/défaite +
     *  JC −5 %/reprise sur un tier DÉJÀ vaincu). Optionnel, défaut {}. */
    domeTierRecord?: Record<string, { wins: number; losses: number }>
    stats: YellowStats
    /** ACE (rival) — pic de niveau mémorisé (ratchet, ne régresse jamais). */
    acePeakLevel: number
    /** Mémoire de niveau des espèces-contre (slot 6 adaptatif). */
    aceBox: Record<string, number>
    /** Taille d'équipe d'ACE (cliquet de la taille du joueur, min 3 = les 3 panthères, ne redescend jamais). */
    aceTeamSizePeak: number
    /** Nombre de fois où le joueur a battu ACE (récompenses). */
    aceWins: number
    /** Jour (= creditedThrough) où ACE a été battu → 1 défaite/jour. */
    aceDefeatedDate: string
    /** DUELS reflets (Viridian/arène eau) : userId du joueur-IA → jour (=creditedThrough) de la
     *  dernière victoire → limite « 1 victoire par joueur-IA et par jour ». */
    duelWins: Record<string, string>
    /** CT CADEAUX possédées (remises par les boss) : enseignables GRATUITEMENT. */
    ownedCts: string[]
    /** CT « achat unique » déjà achetées (ex. Météores) → retirées du shop définitivement. */
    boughtCts: string[]
    /** GÉKROC (mini-boss de la Centrale) vaincu OU capturé (one-time) → ne réapparaît plus. */
    gekrocResolved: boolean
    /** COLLECTIONNEUR DE SPECTRES (maison hantée) : espèces SPECTRE distinctes montrées en combat gagné. */
    hhSpectresShown: string[]
    /** COLLECTIONNEUR DE SPECTRES : nombre de victoires contre lui (réward = 3 victoires + 3 spectres). */
    hhCollectorWins: number
    /** LIGUE : le joueur a battu LE MAÎTRE (Champion du Nexus) → Hall of Fame / post-game. */
    isChampion: boolean
    /** BADGE run 1 « Ligue 6-shiny » : sacré Champion avec 6 Daemons TOUS shiny (figé au sacre). */
    leagueSixShiny: boolean
    /** BADGE run 1 « Reflet niveau-sup » : a battu le reflet d'un joueur au niveau cumulé SUPÉRIEUR. */
    mirrorWinHigherLevel: boolean
    /** BAIES (post-Ligue) : secret des baies révélé (Druide run 2 / assistant CHEN) → active la récolte. */
    berrySecretKnown: boolean
    /** L'ARCHIVISTE : le dex-catalogue a-t-il été OFFERT (1re victoire) ? Effectivement global (OR-mergé au load). */
    collectionneurDexGiven: boolean
    /** BAIES : jour (YYYY-MM-DD) du suivi de récolte courant. */
    berryHarvestDay: string
    /** BAIES : arbres déjà cueillis CE jour ("mapId:x:y") → anti-refarm au refresh. */
    berryHarvestPicked: string[]
    /** DÉNICHEUR (grotte Route Nord) : échange Faukon → Blaziper effectué (one-time). */
    caveTradeDone: boolean
    /** GAMIN (plaine d'entraînement) : confidence entendue de nuit → boost Goshendofy ×2 les nuits suivantes. */
    goshHintHeard: boolean
    /** DRESSEUR D'ORCALINE (plaine) : nb de victoires (pilote le niveau : 35 + 10×victoires). */
    orcalineWins: number
    /** DRESSEUR D'ORCALINE : jour (=creditedThrough) de la dernière victoire → 1 combat gagnant/jour. */
    orcalineDate: string
    /** PROF. CHEN (mode FUN) : nb de cadeaux d'énergie de bienvenue déjà réclamés (0..2). */
    chenGiftClaims: number
    /** PNJ 5 (gardien de la Grotte du Nexus) : nb de victoires du joueur → SCALING (+2 niveaux/victoire pour ses Gek).
     *  PAS de cap journalier (re-battable à chaque visite). */
    pnj5Wins: number
    /** NG+ : nb de combats livrés depuis le lancement du NG+ (fenêtre d'abandon = ≤ NGPLUS_ABANDON_LIMIT). */
    ngplusBattles: number
    /** MAÎTRE DES CAPACITÉS : nb de réapprentissages payés → prix croissant. */
    moveReminderUses: number
    /** Compteurs des hauts faits « consolation » (poisse). */
    achTrack: AchTrack
    /** SYLVEBARBE ENDORMI : réveillé (true) → ne bloque plus la sortie sud de Ville Jaune. */
    sylvebarbeAwake: boolean
    /** DÉFIS DU LABO (étage du Centre) : défi actif, flags one-shot, cumul dégâts CT, casino/Tonytony. */
    labDefi: LabDefiState
    funDefis: FunDefisState
    /** DAEMONS CUSTOM créés (post-Ligue) — persistés + ré-enregistrés au chargement (Phase 2). */
    customDaemons: StoredCustomDaemon[]
    /** RUN 2 — timestamp (ms) de lancement du NG+ ; undefined hors NG+. Sert au « temps réel » écoulé. */
    ngplusStartedAt?: number
    /** RUN 2 — temps de jeu ACTIF cumulé (ms), accumulé côté client tant que l'onglet est visible. */
    playtimeMs: number
    /** RUN 2 — potions/soins utilisés PENDANT les combats de Ligue (malus du score « maîtrise »). */
    leaguePotions: number
    /** RUN 2 — le New Game+ a-t-il déjà été lancé ? Survit à la fusion (reste dans le monde live) → interdit
     *  un 2e run 2. Remis à false uniquement par resetForIntro (reset complet du run 1). */
    ngplusUsed: boolean
    /** RUN 3 (concours) — le run 3 a-t-il déjà été lancé ? Jumeau de ngplusUsed (survit à la fusion). Défaut false. */
    run3Used: boolean
    /** RUN 2 — Maître de Ligue battu, il RESTE le combat de fin (vs l'ancienne équipe). Marqueur persistant : tant
     *  qu'il est true, le joueur n'est PAS encore Champion et le combat final reste accessible (auto-relance + bouton
     *  menu, survit au refresh). Voir save.ts. Défaut false. */
    ngplusMaitreBeaten: boolean
    /** RUN 3 — speciesId de base du starter CHOISI (elefer/cornaive/coccipoing) → sert au counter d'ACE. "" hors run 3. */
    run3StarterBase: string
    /** REJEU RUN 2 — speciesId du starter du run 2 (le Daemon perso du NG+), pour rejouer le run 2 même après canonisation. Global. */
    ngplusStarterBase?: string
    /** ARC LAMPE & GÉNIE — colporteur déjà rencontré/battu ? GLOBAL au profil (1 génie/profil, pas par run). */
    genieArcSeen?: boolean
    /** 🧞 VŒUX DÉJÀ PAYÉS (genieFxMarker) — GLOBAL au compte, jamais vidé : ni par une bascule de monde, ni par un nouveau
     *  run, ni par la remise à zéro. Cf. YellowSave.geniePaid. */
    geniePaid?: string[]
    /** ⛓️ SCEAUX DU DÉFI NÉMÉSIS — registre GLOBAL au compte (cf. YellowSave.nemesisSeals). undefined = pas encore chargé. */
    nemesisSeals?: string[]
    /** MODE GENÈSE — profil « 6 craftés / zéro capture jusqu'à la Ligue de Fusion ». GLOBAL au profil. */
    genesisMode?: boolean
    /** 🥷 LE VOLEUR (Cendreville) — vols commis, jour du dernier vol, Daemon VOLÉ + instantané de l'équipe. GLOBAL au profil
     *  (un vol non résolu suit le joueur d'une run à l'autre). null/absent = aucun vol en cours. Cf. data/thief. */
    thief?: ThiefState | null
    /** RUN 3 — ennemis vaincus (boss + Ligue) pour le SCORE. Per-monde. Défaut []. */
    run3Defeated: { key: string; level: number }[]
    /** RUN 3 — score « Survivant » : énergie restante relevée à la fin de chaque arène/Ligue (clé → snapshot). Per-monde. */
    run3EnergyByArena: Record<string, number>
    /** POKÉDEX — espèces capturées CE run (overlay per-monde par-dessus le Pokédex cumulatif). Défaut []. */
    caughtThisRun: string[]
    /** L'ARCHIVISTE — LIGNES du dex vues CE run (per-monde) → scoping strict par run. */
    seenThisRun: string[]
    /** L'ARCHIVISTE — DOSSIER DE COMBAT (stats, forces/faiblesses, attaques, évolution) débloqué CE run (per-monde),
     *  rempli en bloc à SA DÉFAITE. (Dex FUSIONNÉ : voir = sprite+types ; capturer = biologie/dicton/mensurations.) */
    fichesUnlockedThisRun: string[]
    /** ATELIER DE FUSION — jusqu'à 6 paires {uid A, uid B} = l'équipe de fusion du joueur (Ligue de Fusion + PvP). */
    fusionRoster: { a: string; b: string }[]
    fusionNames?: Record<string, string> // NOMS PERSO des fusions (clé "aId>bId") → affichés à l'atelier + en Ligue de Fusion
    fusionMoveOrders?: Record<string, string[]> // ORDRE PERSO des attaques d'une fusion (clé "aId>bId") → slots 1..4 en Ligue/atelier
    fusionTypeChoices?: Record<string, { a?: string; b?: string; natural?: boolean }> // CHOIX DE TYPE (égalités) d'une fusion (clé "aId>bId") : type imposé au parent A/B en cas d'égalité
    fusionHistory: { a: string; b: string }[] // JOURNAL permanent des fusions créées (speciesId des 2 parents, a=tête). Fusiodex.
    /** JOURNAL D'ÉNERGIE — dernières ENTRÉES {ts, source, amount} (diagnostic calepin). Per-monde, borné, optionnel (défaut absent). */
    energyLog?: { ts: number; source: string; amount: number }[]
    /** JOURNAL DES MESSAGES — derniers dialogues « info » reçus (Dieu Spaghetti / génie / PNJ à indices) du RUN en cours,
     *  pour re-consulter objectifs/infos de zone/indices sans requestionner les PNJ. Per-monde (reset auto par run,
     *  omis des starts), borné, optionnel. `mapId` = zone de réception (filtre « par zone »). Cf. calepin onglet Messages. */
    messageLog?: { ts: number; npcId: string; name: string; lines: string[]; mapId?: string }[]
    /** RUN 3 — teaser Dieu Spag Lavapetit vu / capturé (one-time, per-monde). Défaut false. */
    run3LavapetitSeen: boolean
    run3LavapetitCaught: boolean
    /** MIMIMOY (roaming LIVE) — rendu au brocanteur (roaming armé) ? + nb d'apparitions (0..10). Défaut false / 0. */
    mimimoyReturned: boolean
    mimimoyAppearances: number
    /** VŒU DU GÉNIE (LIVE) — ⚡ restant à dépenser avant de pouvoir réutiliser/acheter une Ball (verrou si > 0). Défaut 0. */
    /** VŒU DU GÉNIE (Zyran) — charges de remise à zéro des EV restantes. Absent/0 = vœu inactif. */
    evResetCharges?: number
    /** VŒU DU GÉNIE (Task1) — shiny éphémères (cf. data/ephemeralShiny). Absent = vœu inactif. */
    shinyWish?: ShinyWishState
    /** VŒU DU GÉNIE (Guillaume) — « je choisis le numéro » (cf. data/dexWish). Absent = vœu inactif. */
    dexWish?: DexWishState
    /** 🐈‍⬛ GALIJAH — régime QUOTIDIEN (≥200 espèces) : tirage du jour (numéro de pop 1-50), pops comptés, apparu ? (cf. data/galijahDaily). */
    galijahDaily?: GalijahDailyState
    /** ✨ FRÉNÉSIE SHINY (anniversaire Jacanon) — fenêtre + captures restantes (cf. data/shinyFrenzy). Absent = inactif. */
    shinyFrenzy?: ShinyFrenzyState
    /** 🧾 CONTRÔLE FISCAL : surtaxe personnelle sur la boutique (cf. data/shopSurtax). Absent = aucune. */
    shopSurtax?: ShopSurtaxState
    ballLockRemaining: number
    /** PÂTE DE LUXE — file pré-tirée des issues (cadeau garanti) ; tête consommée à chaque usage. Défaut []. */
    luxeOutcomeQueue: string[]
    /** PÂTES DE BERTIE CROCHUE — file pré-tirée des tirages "good"/"bad" (cadeau garanti) ; tête consommée à chaque usage. Défaut []. */
    bertieOutcomeQueue: string[]
    /** VŒU DU GÉNIE — rencontre FORCÉE one-shot (JSON {speciesId,level,hard}) consommée au prochain sauvage. */
    forcedEncounter?: string
    /** LIGUE DE FUSION — usure du gauntlet persistée (JSON) pour REPRENDRE la ligue au reload (équipe abîmée). */
    fusionLeagueCarry?: string
    /** VŒU « ABONDANCE MAUDITE » (Jacanon) — début (ms), nb d'objets gratuits pris, date du dernier objet gratuit. */
    curseAbundanceStart?: number
    curseFreeItemsTaken?: number
    curseFreeItemDate?: string
    /** BOURSE — inflation perso des SOINS : nb d'achats de potions AUJOURD'HUI (reset quotidien via creditDailyReps). */
    potionBuysToday?: number
    /** BOURSE — nb de recharges d'énergie payées en JC aujourd'hui → +10 %/achat sur TOUT le shop (reset quotidien). */
    jcEnergyBuysToday?: number
    /** HAUT FAIT — défaites CUMULÉES par palier de la Ligue de Fusion (bronze/argent/or). Fige naturellement à la
     *  complétion d'un palier (les défaites suivantes comptent pour le palier actif suivant). + de défaites = badge - cher. */
    fusionLeagueDefeats?: Record<string, number>
    /** GROTTE/BOUTIQUE JC — cliquet prix PAR CATÉGORIE : nb d'achats par catégorie CE RUN. Chaque achat d'une
     *  catégorie fait +10 % COMPOSÉ sur toute la catégorie. PAR RUN → reset AUTO au reset de monde (champ omis
     *  des startRun3World/startNgPlusWorld/resetForIntro qui reconstruisent l'état). Optionnel/additif → save-safe. */
    grotteShopBuys?: Record<string, number>
    /** FASHION VICTIM — avatar (planche Gen3) choisi par le joueur ; partagé via la présence (les autres le voient).
     *  Préférence COSMÉTIQUE GLOBALE → préservée entre les runs (cf. reset de monde). Optionnel/additif → save-safe. */
    chosenAvatar?: string
    // CLANS (Chapelle de Nouillon) — PER-MONDE (1 pacte par run, reset au NG+). Cf. data/clans.ts.
    clan?: "air" | "combat" | "roche" | null   // clan pacté ce run (null/absent = aucun)
    clanDaemonUid?: string                       // uid du Daemon-clan offert (pour lire son niveau + jalons)
    clanCtGiven?: boolean                        // CT de clan déjà offerte (niv 50)
    clanTransGiven?: boolean                     // Transcendance déjà offerte (niv 80, 1×/partie — voir aussi flag global)
    clanVisitDate?: string                       // date de la dernière visite (guard reset quotidien)
    clanTrainByClan?: Record<string, number[]>   // CLIQUET d'entraînement : pic de niveau MÉMORISÉ slot par slot, par clan (le chef ne sandbague jamais)
    /** CLANS — registre des clans DÉJÀ REJOINTS sur la partie EN COURS (run 1 → NG+ → run 3). Sert au gate FUN des lignées
     *  « meme » (plumiot/maitrezenc/mottoche ne poppent que si le clan du type a été rejoint). Recopié par startNgPlusWorld/
     *  startRun3World → survit d'un run au suivant ; REMIS À ZÉRO par un restart complet (resetForIntro). Additif → save-safe. */
    clansEverJoined?: ClanKey[]
    /** ARTISANE — objets SIGNATURE craftés, liés à un uid. PER-MONDE (liés à des Daemons de ce run) → naturellement
     *  rattachés au monde. Source de vérité du « sac » ; baké sur le mon en combat. Optionnel/additif → save-safe. */
    craftedItems?: CraftedItem[]
    /** ARTISANE — compteur d'objets craftés À VIE (plafond 6 avant Ligue Fusion bronze, 12 après). GLOBAL : réconcilié
     *  dans TOUS les mondes par snapshot() (comme customDaemons) → le plafond ne se réinitialise pas au run. Additif. */
    craftsUsed?: number
    /** ARTISANE — « forge prête » : posée à TRUE à chaque victoire de Ligue (arène/fusion), consommée (FALSE) au craft.
     *  Le 1er craft est déverrouillé par le simple statut de champion (grandfathering). GLOBAL (réconcilié). Additif. */
    craftReady?: boolean
    /** ARTISANE — Ligue de Fusion BRONZE déjà vaincue par ce PROFIL, dans n'importe lequel de ses mondes (Sartay, 18/11/2026) :
     *  plafond à vie 12 au lieu de 6. GLOBAL comme le compteur qu'il plafonne : reporté au run 2, au run 3, au rejeu et à la
     *  remise à zéro, repris à chaque bascule de monde, reconstitué au chargement depuis tous les mondes. Avant, seul le monde
     *  actif comptait : un bronze bouclé au run 1 laissait le run 2 à « 9/6 ». Optionnel/additif → save-safe. */
    craftBronzeBeaten?: boolean
    /** LIGUE DE FUSION — inclure MÉGAMONARX (stade ULTIME, « fruit de fusion ») dans l'équipe (1 slot, MAX 1).
     *  PER-RUN (reset avec le roster de fusion, par omission). Optionnel/additif → save-safe. */
    megaInLigue?: boolean
    /** OBJETS TENUS ENNEMIS — date de la dernière tentative de Ligue (règle « baies ennemies : 1re run du jour » en argent). */
    fusionLeagueTryDate?: string
    /** SALLE ULTIME — roster de fusion GELÉ (parents à plat [a,b,a,b,…]) qui a bouclé chaque palier → reconstruit TON reflet. */
    fusionChampionRoster?: Record<string, MonInstance[]>
    /** AVATAR gelé au sacre de chaque palier de Ligue de Fusion (`tier → chosenAvatar`). Cf. le REFLET. */
    fusionChampionAvatar?: Record<string, string>
}

/** Statistiques PvP du joueur (réputation). */
export interface PvpStats {
    wins: number
    losses: number
    /** Matchs que J'AI abandonnés (comptés aussi dans `losses`). */
    forfeits: number
    /** speciesId → nb de fois envoyé/utilisé en PvP (→ "Daemon fétiche"). */
    daemonUse: Record<string, number>
    /** moveId → nb d'utilisations en PvP (→ "attaque favorite"). */
    moveUse: Record<string, number>
    /** speciesId → total des dégâts INFLIGÉS en duel PvP (→ top-5 « plus gros dégâts »). Non rétroactif. */
    dmgByDaemon: Record<string, number>
}

export function emptyPvpStats(): PvpStats {
    return { wins: 0, losses: 0, forfeits: 0, daemonUse: {}, moveUse: {}, dmgByDaemon: {} }
}

/** Stats DÔME UNIQUEMENT (≠ pvpStats qui compte TOUS les combats) : Daemons/attaques joués DANS les tournois du
 *  Dôme + bilan de tournois. Alimenté SEULEMENT pendant un combat trainerId "frontier:DOME". */
export interface DomeStats {
    wins: number   // tournois REMPORTÉS
    losses: number // tournois PERDUS (éliminé avant / finale perdue)
    daemonUse: Record<string, number> // speciesId → coups joués au Dôme
    moveUse: Record<string, number>   // moveId → coups joués au Dôme
}
export function emptyDomeStats(): DomeStats { return { wins: 0, losses: 0, daemonUse: {}, moveUse: {} } }

let st: PlayerState = { team: [], pc: [], items: {}, domeChampionships: 0, reps: 0, repsCap: 1000, creditedThrough: "", repsBankedTotal: -1, welcomeGift: false, pokerFirstGameDone: false, pokerBossStacks: {}, pokerCashCap: 0, pokerCashDate: "", spagGift: false, pastaGodGift: false, pastaBoughtToday: 0, casinoSpentToday: 0, pastaDayBonus: 0, defeatedTrainers: [], rematchedTrainers: [], badges: [], wildCtx: null, introSeen: false, sbireDefeatsToday: 0, capturesToday: 0, sbireWinsTotal: 0, pvpStats: emptyPvpStats(), stats: emptyYellowStats(), acePeakLevel: 0, aceBox: {}, aceTeamSizePeak: 3, aceWins: 0, aceDefeatedDate: "", duelWins: {}, ownedCts: [], boughtCts: [], gekrocResolved: false, hhSpectresShown: [], hhCollectorWins: 0, isChampion: false, leagueSixShiny: false, mirrorWinHigherLevel: false, berrySecretKnown: false, collectionneurDexGiven: false, berryHarvestDay: "", berryHarvestPicked: [], caveTradeDone: false, goshHintHeard: false, orcalineWins: 0, orcalineDate: "", chenGiftClaims: 0, pnj5Wins: 0, ngplusBattles: 0, moveReminderUses: 0, achTrack: emptyAchTrack(), sylvebarbeAwake: false, labDefi: emptyLabDefi(), funDefis: emptyFunDefis(), customDaemons: [], clansEverJoined: [], ngplusStartedAt: undefined, playtimeMs: 0, leaguePotions: 0, ngplusUsed: false, run3Used: false, ngplusMaitreBeaten: false, run3StarterBase: "", run3Defeated: [], run3EnergyByArena: {}, caughtThisRun: [], seenThisRun: [], fichesUnlockedThisRun: [], fusionRoster: [], fusionHistory: [], run3LavapetitSeen: false, run3LavapetitCaught: false, mimimoyReturned: false, mimimoyAppearances: 0, ballLockRemaining: 0, luxeOutcomeQueue: [], bertieOutcomeQueue: [] }
const listeners = new Set<() => void>()

// ARTISANE — invariant I1 (Sartay, 18/11/2026) : avant de prévenir les abonnés, l'équipe et le PC repassent par la normalisation
//   des pièces (idempotente, stable, mémoïsée) → TOUTE écriture du store (fin de combat solo/PvP, setTeam, captures, échanges,
//   évolutions, PC…) ressort avec la pièce du sac reposée sur son Daemon. Cf. normalizePieces.
/** Dernier triplet (équipe, PC, sac de pièces) déjà normalisé : mêmes références → rien à refaire (coût nul). */
let pieceNormMemo: { team: MonInstance[]; pc: MonInstance[]; items: CraftedItem[] | undefined } | null = null
function emit() { st = normalizePieces(st); for (const l of listeners) l() }

export function subscribePlayer(l: () => void): () => void {
    listeners.add(l)
    return () => { listeners.delete(l) }
}

export function getPlayer(): PlayerState { return st }

// NG+ (2 mondes navigables) — monde ACTIF que le joueur contrôle. Runtime ; la sérialisation (stash du
// monde inactif, fusion des 2 mondes) est gérée par saveManager. Émet pour que l'UI se re-rende à la bascule.
export type WorldId = "live" | "ngplus" | "run3" | "replay"
let activeWorld: WorldId = "live"
export function getActiveWorld(): WorldId { return activeWorld }
/** RUN FUSION = run 1 POST-Sylvebarbe (endgame « fusion de tout ») : monde live + Sylvebarbe vaincu. Sert p.ex. à
 *  facturer le PvP 50 JC en run fusion (le run 3 paie en reps, les autres runs = PvP gratuit). */
export function isRunFusion(): boolean { return activeWorld === "live" && !!st.sylvebarbeAwake }
export function setActiveWorld(w: WorldId) { if (w === activeWorld) return; activeWorld = w; emit() }
/** Hook React : monde actif (re-render à la bascule). */
export function useActiveWorld(): WorldId {
    return useSyncExternalStore(subscribePlayer, getActiveWorld, () => "live")
}

// === REJEU (« run bis ») — contexte de la bulle isolée. `replayRun` pilote les RÈGLES (énergie) du run rejoué ;
// `replayReturn` = monde réel à réactiver en sortant. Portés ici (état de nav) ; sérialisés par saveManager. ===
let replayRun: "run1" | "run2" | "run3" | null = null
let replayReturn: "live" | "ngplus" | "run3" | null = null
export function getReplayRun(): "run1" | "run2" | "run3" | null { return replayRun }
export function getReplayReturn(): "live" | "ngplus" | "run3" | null { return replayReturn }
export function setReplayContext(run: "run1" | "run2" | "run3", ret: "live" | "ngplus" | "run3") { replayRun = run; replayReturn = ret }
export function clearReplayContext() { replayRun = null; replayReturn = null }
/** Mode de RÈGLES effectif : hors rejeu = monde actif ; en rejeu = le run rejoué (la bulle suit ses règles d'énergie). */
function runMode(): "live" | "ngplus" | "run3" {
    if (activeWorld !== "replay") return activeWorld
    return replayRun === "run3" ? "run3" : replayRun === "run2" ? "ngplus" : "live"
}
/** Monde EFFECTIF (public) : hors rejeu = monde actif ; en rejeu = le run rejoué. Pour tout code qui tague/
 *  choisit selon le run (Hall of Fame, Gékroc, Orcaline, arène…) et ne doit jamais voir la valeur "replay". */
export function effectiveRunWorld(): "live" | "ngplus" | "run3" { return runMode() }

/** REJEU — amorce un run FRAIS dans les stores (la bulle). run1 = intro (starter choisi ensuite) ; run2/run3
 *  exigent un starter. Les flags `used` posés ici vivent dans la bulle (jetée à la sortie) → sans effet sur le réel.
 *  L'énergie de départ + le passage activeWorld="replay" sont gérés par saveManager.startReplay. */
export function startReplayWorld(run: "run1" | "run2" | "run3", starter: MonInstance | null): boolean {
    if (run === "run1") {
        resetForIntro()                                     // monde run 1 FRAIS (reps/énergie regérés ensuite par startReplay)
        // BOUCLE ENDGAME : si un starter custom est fourni, on l'installe en équipe et on SAUTE l'intro (comme
        //   startNgPlusWorld) — le joueur repart directement avec son Daemon perso. Sinon (rejeu classique du menu),
        //   introSeen reste false → l'intro choisit un starter de base. customDaemons est préservé par resetForIntro.
        if (starter) { st = { ...st, team: [starter], introSeen: true }; emit() }
        return true
    }
    if (!starter) return false
    if (run === "run2") { startNgPlusWorld(starter); return true }
    startRun3World(starter); return true
}

// === PARRAINAGE — MODES DE JEU (énergie) ===
// Choisi à l'inscription (User.gameMode), transmis par le client APRÈS résolution du compte, AVANT le
// chargement de la save (sinon bankReps créditerait les vrais reps d'un compte easy/debutant).
//  - "normal"   : énergie = vrais reps (bankReps) — comportement historique, seuls comptes concernés = les 7 potes.
//  - "easy"     : 3000 au départ + 1 recharge de 3000 à sec  → 2 remplissages = 6000 en tout.
//  - "debutant" : 1000 au départ + 5 recharges de 1000 à sec → 6 remplissages = 6000 en tout.
//  - "fun"      : lien "amis" (nexus-fun-2026). Don de DÉPART unique = 10000⚡ + 10 Nexus-Ball (gros pécule
//                 pour vivre la découverte sans se soucier de l'énergie), PUIS l'énergie fonctionne comme en
//                 normal (les vrais reps encodés comptent, cf. bankReps). Interface muscu simplifiée (cf.
//                 SimpleRepsDashboard). PAS de système de remplissages (fill=0).
// La recharge se déclenche quand l'énergie ne suffit plus pour agir (spendReps) ou tombe pile à 0, tant qu'il
// reste des remplissages (compteur `stats.modeFillsUsed`, persisté). Modes actifs UNIQUEMENT sur le monde live.
export type GameMode = "normal" | "easy" | "debutant" | "fun"
let gameMode: GameMode = "normal"
export function setGameMode(m: string | null | undefined) { gameMode = m === "easy" || m === "debutant" || m === "fun" ? m : "normal" }
export function getGameMode(): GameMode { return gameMode }

const MODE_CFG: Record<GameMode, { fill: number; maxFills: number }> = {
    normal: { fill: 0, maxFills: 0 },
    easy: { fill: 3000, maxFills: 2 },
    debutant: { fill: 1000, maxFills: 6 },
    fun: { fill: 0, maxFills: 0 }, // fun : pas de remplissages (reps comptent comme en normal) — don de départ géré à part
}
/** Mode fun : pécule de bienvenue UNIQUE (⚡ + relève le plafond d'autant). Généreux pour vivre la DÉCOUVERTE
 *  sans se soucier de l'énergie. Voir ensureModeStartGrant (crédité une seule fois, monde live). */
const FUN_START_GRANT = 10000
/** Remplissages d'énergie restants pour les modes easy/debutant (0 en normal). Pour l'affichage. */
export function modeFillsRemaining(): number {
    const cfg = MODE_CFG[gameMode]
    if (cfg.fill <= 0) return 0
    return Math.max(0, cfg.maxFills - (st.stats.modeFillsUsed ?? 0))
}
/** Montant du remplissage du mode (0 en normal) — pour l'affichage. */
export function modeFillAmount(): number { return MODE_CFG[gameMode].fill }

// Événement de recharge à consommer par l'UI (toast). Montant du dernier remplissage, ou null.
let lastModeRecharge: number | null = null
export function consumeModeRechargeEvent(): number | null { const v = lastModeRecharge; lastModeRecharge = null; return v }

/** easy/debutant, monde live : effectue UN remplissage d'énergie s'il en reste (remonte à `fill`, relève le
 *  plafond au besoin). Renvoie true si rechargé. No-op en normal / hors live / budget épuisé. */
function tryModeRecharge(): boolean {
    if (runMode() !== "live") return false
    const cfg = MODE_CFG[gameMode]
    if (cfg.fill <= 0) return false
    const used = st.stats.modeFillsUsed ?? 0
    if (used >= cfg.maxFills) return false
    st = { ...st, reps: Math.max(st.reps, cfg.fill), repsCap: Math.max(st.repsCap, cfg.fill), stats: { ...st.stats, modeFillsUsed: used + 1 } }
    lastModeRecharge = cfg.fill
    emit()
    return true
}

/** À l'arrivée (après chargement / nouvelle partie) : crédite le don de DÉPART du mode (easy/debutant : un
 *  remplissage ; fun : FUN_START_GRANT⚡ + 10 Nexus-Ball), une seule fois (idempotent via modeFillsUsed>0, monde live).
 *  No-op en normal ou si déjà démarré. */
export function ensureModeStartGrant(): void {
    // FUN : don de bienvenue unique = FUN_START_GRANT⚡ + 10 Nexus-Ball. Ensuite l'énergie vient des vrais reps (bankReps)
    //   + des interactions PNJ/joueurs, exactement comme en normal. Réutilise modeFillsUsed comme verrou (le mode
    //   fun n'a pas de remplissages) → aucun nouveau champ de save.
    if (gameMode === "fun") {
        if (runMode() !== "live") return
        if ((st.stats.modeFillsUsed ?? 0) <= 0) {
            // PREMIER don (nouveau compte fun).
            const before = st.reps
            st = { ...st, reps: Math.max(st.reps, FUN_START_GRANT), repsCap: Math.max(st.repsCap, FUN_START_GRANT), stats: { ...st.stats, modeFillsUsed: 1 } }
            logEnergyIncome("🎁 Bienvenue (mode fun)", st.reps - before)
            addItem("poke_ball", 10) // 10 Nexus-Ball pour bien démarrer (addItem émet déjà)
            return
        }
        // RATTRAPAGE : don déjà reçu sous l'ANCIENNE valeur (1000⚡) → on relève au nouveau pécule UNE fois. Le
        //   plafond (`repsCap`, monotone) sert de verrou : une fois relevé à FUN_START_GRANT, ce bloc ne re-tire plus
        //   (les gains de reps ultérieurs ne baissent jamais le cap). Aucun nouveau champ de save requis.
        if (st.repsCap < FUN_START_GRANT) {
            const before = st.reps
            st = { ...st, reps: Math.max(st.reps, FUN_START_GRANT), repsCap: Math.max(st.repsCap, FUN_START_GRANT) }
            logEnergyIncome("🎁 Rattrapage mode fun (10 000⚡)", st.reps - before)
            emit()
        }
        return
    }
    if (MODE_CFG[gameMode].fill <= 0) return
    if ((st.stats.modeFillsUsed ?? 0) > 0) return
    tryModeRecharge()
}

/** NG+ : incrémente le compteur de combats (fenêtre d'abandon = ≤ NGPLUS_ABANDON_LIMIT). No-op hors NG+. */
export function incNgplusBattles() {
    if (activeWorld !== "ngplus") return
    st = { ...st, ngplusBattles: st.ngplusBattles + 1 }
    emit()
}

/** DAEMON CUSTOM créé : l'enregistre au registre runtime (résolvable en combat) ET le persiste dans la save
 *  (ré-enregistré au chargement). Idempotent-ish : borne la liste, ignore une spec qui ne se construit pas. */
export function addCustomDaemon(ownerId: string, spec: CustomSpec): void {
    try { registerCustomSpecies(buildCustomSpecies(spec, ownerId)) } catch { return } // spec illégale → on n'enregistre rien
    const MAX = 40 // relevé (la boucle endgame permet plus de créations) ; le vrai garde-fou est l'éviction ci-dessous
    const list: StoredCustomDaemon[] = [...st.customDaemons, { ownerId, spec }]
    let trimmed = list
    if (list.length > MAX) {
        // RÈGLE D'OR : ne JAMAIS évincer une lignée RÉFÉRENCÉE par un Daemon POSSÉDÉ (équipe/PC). Sinon, au reload,
        //   reregisterCustomDaemons ne la ré-enregistre plus → l'instance possédée devient irrésoluble (speciesOf
        //   throw = combat/dex cassés pour un Daemon réel). On retire les PLUS ANCIENNES lignées NON référencées
        //   jusqu'à revenir sous le plafond ; on garde TOUTES les référencées + la plus récente (quitte à dépasser
        //   MAX transitoirement — la sécurité d'un owned prime sur le plafond de confort).
        const ownedIds = [...st.team, ...st.pc].map((m) => m.speciesId)
        const isReferenced = (d: StoredCustomDaemon) => { const base = customLineageBaseId(d); return ownedIds.some((sid) => sid === base || sid.startsWith(`${base}_`)) }
        let excess = list.length - MAX
        trimmed = list.filter((d, i) => {
            if (excess <= 0 || i === list.length - 1 || isReferenced(d)) return true // rien à retirer / la nouvelle / protégée
            excess--; return false // plus ancienne lignée NON référencée → évincée
        })
    }
    st = { ...st, customDaemons: trimmed }
    emit()
}
/** Attache les sprites GÉNÉRÉS (Gemini, 1 par stade — index 0 = stade 1) à une lignée custom déjà créée, puis
 *  RÉ-ENREGISTRE l'espèce (le combat/Pokédex montrent enfin les vrais sprites au lieu de MISSINGNO) et persiste.
 *  Positionnel : un slot vide ("" / null) laisse le sprite existant (regénération partielle) → MISSINGNO en dernier. */
export function setCustomDaemonSprites(ownerId: string, specName: string, spriteUrls: (string | null)[]): void {
    if (!Array.isArray(spriteUrls) || !spriteUrls.some((u) => typeof u === "string" && u)) return // rien de généré → on garde ce qu'on a
    let changed = false
    const next = st.customDaemons.map((d) => {
        if (d.ownerId !== ownerId || d.spec.name !== specName) return d
        const merged = spriteUrls.map((u, i) => (typeof u === "string" && u ? u : (d.spec.spriteUrls?.[i] ?? ""))) // "" = falsy → buildCustomSpecies retombe sur canonisé/MISSINGNO
        const spec: CustomSpec = { ...d.spec, spriteUrls: merged }
        try { registerCustomSpecies(buildCustomSpecies(spec, d.ownerId)); changed = true } catch { return d } // spec cassée → on garde l'ancien enregistrement
        return { ownerId: d.ownerId, spec }
    })
    if (!changed) return
    st = { ...st, customDaemons: next }
    emit()
}
/** Ré-enregistre au chargement toutes les lignées custom persistées (défensif : une entrée cassée est ignorée). */
export function reregisterCustomDaemons(): void {
    // FUSIONS DE BASE PERMANENTES (Grotte du Nexus) : enregistrées comme espèces custom → résolvables (getSpecies /
    //   createMonInstance) pour les rencontres sauvages, MAIS invisibles du Pokédex principal (visibleDexSpecies
    //   n'itère que SPECIES, jamais le registre custom) → anti-spoiler par construction. Le Fusiodex les listera à part.
    // Injecte le sprite GÉNÉRÉ des stades évolués (auto-gen chaîné) s'il est déjà résolu en mémoire → getSpecies().sprite
    //   le renvoie partout (combat/équipe/PC/fiche). Sinon on garde le sprite déclaré (maison ou MissingNo placeholder).
    // UNE SEULE LISTE, partagée avec le repli serveur de getSpecies (cf. PERMANENT_OFF_DEX_SPECIES) : une
    //   créature ajoutée là-bas est couverte ici automatiquement, et réciproquement. Les deux énumérations
    //   séparées d'avant, c'est ce qui avait rendu Ukognofy introuvable côté serveur.
    registerCustomSpecies(PERMANENT_OFF_DEX_SPECIES.map((s) => { const u = getEvoSpriteFromMemory(s.id); return u ? { ...s, sprite: u } : s }))
    registerCustomSpecies(leagueFusionSpecies()) // FICHES des fusions de la Ligue → résolvables (getSpecies) pour le FUSIODEX (affichées à la rencontre)
    for (const d of st.customDaemons) { try { registerCustomSpecies(buildCustomSpecies(d.spec, d.ownerId)) } catch { /* entrée corrompue → ignorée */ } }
    // ANCIENNES NÉMÉSIS GÉNÉRÉES (avant le 22/10/2026) : ACE les léguait au run 2 (ex. « Caros » de Kingme). Elles ne
    //   n'étaient enregistrées qu'au premier combat contre ACE → après un rechargement, l'espèce était INTROUVABLE
    //   (MissingNo, sans fiche). On les ré-enregistre donc ici, toujours, pour que les Daemons déjà reçus s'affichent.
    for (const d of st.customDaemons) { try { registerCustomSpecies(buildCustomSpecies(buildNemesis(d.spec), `nem_${d.ownerId}`)) } catch { /* idem */ } }
}

/** RUN 3 — le starter qui CONTRE celui du joueur (triangle 🔩Métal›🧚Fée›🦗Combat›🔩Métal) → ACE le fielde en
 *  némésis (id de STADE 1 ; speciesAtLevel l'évolue au bon stade). null hors run 3 / starter inconnu. */
const RUN3_STARTER_COUNTER: Record<string, string> = { elefer: "coccipoing", cornaive: "elefer", coccipoing: "cornaive" }
export function getRun3AceNemesis(): string | null {
    return RUN3_STARTER_COUNTER[st.run3StarterBase] ?? null
}
/** RUN 3 — le 3e starter (NI celui du joueur, NI celui d'ACE) : double-saut du cycle. C'est le cadeau de
 *  l'ÉLEVEUR. Ex. joueur=elefer → ACE=coccipoing → 3e = cornaive. null hors run 3 / starter inconnu. */
export function getRun3ThirdStarter(): string | null {
    const ace = getRun3AceNemesis()
    return ace ? (RUN3_STARTER_COUNTER[ace] ?? null) : null
}

/** NG+ — lignée NÉMÉSIS (contre-lignée) du Daemon custom que le joueur JOUE en NG+ : trouve le custom dans
 *  l'équipe, retrouve sa spec, génère + enregistre son Némésis (déterministe, idempotent), renvoie son
 *  speciesId de STADE 1 (pour l'équipe d'ACE / le cadeau). null si pas de custom en équipe ou spec introuvable. */
export function getNgplusNemesisSpeciesId(): string | null {
    // 1) STARTER CANONIQUE avec némésis dédié (ex. Gavillus → Goatiny/Mouflorage) : ACE field la contre-lignée
    //    canonique (id de STADE 1 ; speciesAtLevel l'évolue au bon stade côté équipe d'ACE / cadeau).
    for (const m of st.team) { const canon = CANONICAL_NEMESIS[m.speciesId]; if (canon) return canon }
    // 2) Sinon : Daemon CUSTOM (wizard) → le meilleur CONTRE parmi les espèces EXISTANTES du jeu (22/10/2026, Sartay :
    //    « un némésis qui existe déjà plutôt que d'en créer un ». L'ancienne lignée GÉNÉRÉE n'avait ni sprite ni fiche).
    //    Déterministe : même création → même némésis.
    //    La CRÉATION DU JOUEUR, et non le 1er Daemon hors Pokédex de l'équipe (fusion de Ligue, espèce hors-dex permanente,
    //    création d'un autre joueur reçue en échange) : avant le 28/10/2026, un Shady en tête renvoyait null → Nouillon.
    let stored: (typeof st.customDaemons)[number] | undefined
    for (const m of st.team) {
        if (!isCustomSpeciesId(m.speciesId)) continue
        stored = st.customDaemons.find((d) => m.speciesId.startsWith(customLineageBaseId(d)))
        if (stored) break
    }
    if (!stored) return null
    try {
        return existingNemesisBase({ name: stored.spec.name, types: [...stored.spec.finalTypes], stats: { ...stored.spec.finalStats } })
    } catch { return null }
}

/** Les némésis CANONIQUES des créations qu'ON POSSÈDE ne popent PAS en sauvage HORS de la Grotte du Nexus (réservés à
 *  SON ACE) : ex. Zyran (owner de Possyl) ne croise pas Charolyx au Manoir run 2 — il l'affronte via son rival ACE.
 *  ⚠️ EXCEPTION au SANCTUAIRE Grotte du Nexus (gérée au call-site gameStore) : on y capture TOUT, y compris le sien.
 *  Renvoie les espèces némésis (base) de ses customDaemons via CANONICAL_NEMESIS (à verser dans blockedSpecies du ctx). */
export function ownCreationNemesisSpecies(): string[] {
    const out = new Set<string>()
    for (const d of st.customDaemons) {
        const base = customLineageBaseId(d)
        for (const sid of [`${base}_s1`, `${base}_s2`, `${base}_s3`]) {
            const nem = CANONICAL_NEMESIS[sid]
            if (nem) out.add(nem)
        }
    }
    return [...out]
}

/** Migrations d'items au chargement (idempotentes). Replie les ids FANTÔMES historiques vers l'id
 *  réel, pour que les objets gagnés avant un correctif redeviennent visibles/utilisables dans le sac
 *  (le sac n'affiche que les ids définis dans ITEMS). Récupère aussi les balles déjà « perdues ».
 *  - "nexus_ball" (récompense des duels reflets, id inexistant) → "poke_ball" (la vraie « Nexus-Ball »). */
const ITEM_ID_MIGRATIONS: Record<string, string> = { nexus_ball: "poke_ball" }
function migrateItems(items: Record<string, number>): Record<string, number> {
    let changed = false
    const out: Record<string, number> = { ...items }
    for (const [oldId, newId] of Object.entries(ITEM_ID_MIGRATIONS)) {
        if (!(oldId in out)) continue
        const n = out[oldId]
        if (n && n > 0) out[newId] = (out[newId] ?? 0) + n
        delete out[oldId]
        changed = true
    }
    return changed ? out : items
}

export function hydratePlayer(p: Partial<PlayerState>) {
    st = {
        team: p.team ?? [], pc: p.pc ?? [], items: migrateItems(p.items ?? {}),
        reps: p.reps ?? st.reps ?? 0, repsCap: p.repsCap ?? st.repsCap ?? 1000, creditedThrough: p.creditedThrough ?? st.creditedThrough ?? "",
        repsBankedTotal: p.repsBankedTotal ?? st.repsBankedTotal ?? -1, welcomeGift: p.welcomeGift ?? st.welcomeGift ?? false,
        pokerFirstGameDone: p.pokerFirstGameDone ?? st.pokerFirstGameDone ?? false,
        pokerBossStacks: p.pokerBossStacks ?? st.pokerBossStacks ?? {},
        pokerCashCap: p.pokerCashCap ?? st.pokerCashCap ?? 0,
        pokerCashDate: p.pokerCashDate ?? st.pokerCashDate ?? "",
        casinoNetToday: p.casinoNetToday ?? st.casinoNetToday ?? 0,
        casinoNetDate: p.casinoNetDate ?? st.casinoNetDate ?? "",
        spagGift: p.spagGift ?? st.spagGift ?? false,
        pastaGodGift: p.pastaGodGift ?? st.pastaGodGift ?? false,
        pastaBoughtToday: p.pastaBoughtToday ?? st.pastaBoughtToday ?? 0, casinoSpentToday: p.casinoSpentToday ?? st.casinoSpentToday ?? 0, pastaDayBonus: p.pastaDayBonus ?? st.pastaDayBonus ?? 0,
        domeChampionships: p.domeChampionships ?? st.domeChampionships ?? 0,
        defeatedTrainers: p.defeatedTrainers ?? [], rematchedTrainers: p.rematchedTrainers ?? [], badges: p.badges ?? st.badges ?? [], wildCtx: p.wildCtx ?? st.wildCtx ?? null,
        introSeen: p.introSeen ?? st.introSeen ?? false,
        sbireDefeatsToday: p.sbireDefeatsToday ?? st.sbireDefeatsToday ?? 0,
        champBattlesToday: p.champBattlesToday ?? st.champBattlesToday ?? 0,
        consultsToday: p.consultsToday ?? st.consultsToday ?? 0,
        archivisteMatchesToday: p.archivisteMatchesToday ?? st.archivisteMatchesToday ?? 0,
        archivisteWinsToday: p.archivisteWinsToday ?? st.archivisteWinsToday ?? 0,
        badgeRepsClaimed: p.badgeRepsClaimed ?? st.badgeRepsClaimed ?? [],
        badgeRepsToday: p.badgeRepsToday ?? st.badgeRepsToday ?? 0,
        comparisonConsultsToday: p.comparisonConsultsToday ?? st.comparisonConsultsToday ?? 0,
        sageSaiyanPointsToday: p.sageSaiyanPointsToday ?? st.sageSaiyanPointsToday ?? 0,
        ananasLastBadgeCount: p.ananasLastBadgeCount ?? st.ananasLastBadgeCount ?? 0,
        ananasDate: p.ananasDate ?? st.ananasDate ?? "",
        ananasPeakLevel: p.ananasPeakLevel ?? st.ananasPeakLevel ?? 0,
        capturesToday: p.capturesToday ?? st.capturesToday ?? 0,
        sbireWinsTotal: p.sbireWinsTotal ?? st.sbireWinsTotal ?? 0,
        pvpStats: p.pvpStats ?? st.pvpStats ?? emptyPvpStats(),
        domeStats: p.domeStats ?? st.domeStats ?? emptyDomeStats(), towerStats: p.towerStats ?? st.towerStats ?? emptyDomeStats(), factoryStats: p.factoryStats ?? st.factoryStats ?? emptyDomeStats(),
        domeTierRecord: p.domeTierRecord ?? st.domeTierRecord ?? {},
        stats: p.stats ?? st.stats ?? emptyYellowStats(),
        acePeakLevel: p.acePeakLevel ?? st.acePeakLevel ?? 0,
        aceBox: p.aceBox ?? st.aceBox ?? {},
        aceTeamSizePeak: p.aceTeamSizePeak ?? st.aceTeamSizePeak ?? 3,
        aceWins: p.aceWins ?? st.aceWins ?? 0,
        aceDefeatedDate: p.aceDefeatedDate ?? st.aceDefeatedDate ?? "",
        duelWins: p.duelWins ?? st.duelWins ?? {},
        ownedCts: p.ownedCts ?? st.ownedCts ?? [],
        boughtCts: p.boughtCts ?? st.boughtCts ?? [],
        gekrocResolved: p.gekrocResolved ?? st.gekrocResolved ?? false,
        hhSpectresShown: p.hhSpectresShown ?? st.hhSpectresShown ?? [],
        hhCollectorWins: p.hhCollectorWins ?? st.hhCollectorWins ?? 0,
        isChampion: p.isChampion ?? st.isChampion ?? false,
        leagueSixShiny: p.leagueSixShiny ?? st.leagueSixShiny ?? false,
        mirrorWinHigherLevel: p.mirrorWinHigherLevel ?? st.mirrorWinHigherLevel ?? false,
        berrySecretKnown: p.berrySecretKnown ?? st.berrySecretKnown ?? false,
        collectionneurDexGiven: p.collectionneurDexGiven ?? st.collectionneurDexGiven ?? false,
        berryHarvestDay: p.berryHarvestDay ?? st.berryHarvestDay ?? "",
        berryHarvestPicked: p.berryHarvestPicked ?? st.berryHarvestPicked ?? [],
        caveTradeDone: p.caveTradeDone ?? st.caveTradeDone ?? false,
        goshHintHeard: p.goshHintHeard ?? st.goshHintHeard ?? false,
        orcalineWins: p.orcalineWins ?? st.orcalineWins ?? 0,
        orcalineDate: p.orcalineDate ?? st.orcalineDate ?? "",
        chenGiftClaims: p.chenGiftClaims ?? st.chenGiftClaims ?? 0,
        pnj5Wins: p.pnj5Wins ?? st.pnj5Wins ?? 0,
        ngplusBattles: p.ngplusBattles ?? st.ngplusBattles ?? 0,
        moveReminderUses: p.moveReminderUses ?? st.moveReminderUses ?? 0,
        sylvebarbeAwake: p.sylvebarbeAwake ?? st.sylvebarbeAwake ?? false,
        labDefi: p.labDefi ?? st.labDefi ?? emptyLabDefi(),
        funDefis: p.funDefis ?? st.funDefis ?? emptyFunDefis(),
        achTrack: p.achTrack ?? st.achTrack ?? emptyAchTrack(),
        customDaemons: p.customDaemons ?? st.customDaemons ?? [],
        // `in` (et non `??`) : ce champ peut LÉGITIMEMENT être undefined (monde live) → il faut pouvoir le VIDER
        // en repassant du NG+ au live. Avec `??`, un undefined explicite ne nettoierait pas la valeur NG+ résiduelle.
        ngplusStartedAt: "ngplusStartedAt" in p ? p.ngplusStartedAt : st.ngplusStartedAt,
        playtimeMs: p.playtimeMs ?? st.playtimeMs ?? 0,
        leaguePotions: p.leaguePotions ?? st.leaguePotions ?? 0,
        ngplusUsed: p.ngplusUsed ?? st.ngplusUsed ?? false,
        run3Used: p.run3Used ?? st.run3Used ?? false,
        ngplusMaitreBeaten: p.ngplusMaitreBeaten ?? st.ngplusMaitreBeaten ?? false,
        run3StarterBase: p.run3StarterBase ?? st.run3StarterBase ?? "",
        // Champs GLOBAUX au profil, EFFAÇABLES pour un profil neuf → pattern `in` (hydrateFromWorld passe toujours la clé,
        //   valeur undefined pour un emptySave → efface au lieu de fuiter l'ancien profil via `?? st`).
        ngplusStarterBase: "ngplusStarterBase" in p ? p.ngplusStarterBase : st.ngplusStarterBase,
        genieArcSeen: "genieArcSeen" in p ? p.genieArcSeen : st.genieArcSeen,
        geniePaid: "geniePaid" in p ? [...(p.geniePaid ?? [])] : (st.geniePaid ?? []), // 🧞 global : clé absente = on garde le registre
        nemesisSeals: "nemesisSeals" in p ? (p.nemesisSeals ? [...p.nemesisSeals] : undefined) : st.nemesisSeals, // ⛓️ global au compte
        genesisMode: "genesisMode" in p ? p.genesisMode : st.genesisMode,
        thief: "thief" in p ? (p.thief ?? null) : (st.thief ?? null), // 🥷 global au profil (clé fournie = source de vérité)
        run3Defeated: p.run3Defeated ?? st.run3Defeated ?? [],
        run3EnergyByArena: p.run3EnergyByArena ?? st.run3EnergyByArena ?? {},
        caughtThisRun: p.caughtThisRun ?? st.caughtThisRun ?? [],
        seenThisRun: p.seenThisRun ?? st.seenThisRun ?? [],
        fichesUnlockedThisRun: p.fichesUnlockedThisRun ?? st.fichesUnlockedThisRun ?? [],
        fusionRoster: p.fusionRoster ?? st.fusionRoster ?? [],
        fusionNames: "fusionNames" in p ? p.fusionNames : st.fusionNames,
        fusionMoveOrders: "fusionMoveOrders" in p ? p.fusionMoveOrders : st.fusionMoveOrders,
        fusionTypeChoices: "fusionTypeChoices" in p ? p.fusionTypeChoices : st.fusionTypeChoices,
        fusionHistory: p.fusionHistory ?? st.fusionHistory ?? [],
        energyLog: p.energyLog ?? st.energyLog ?? [],
        messageLog: p.messageLog ?? st.messageLog ?? [],
        run3LavapetitSeen: p.run3LavapetitSeen ?? st.run3LavapetitSeen ?? false,
        run3LavapetitCaught: p.run3LavapetitCaught ?? st.run3LavapetitCaught ?? false,
        mimimoyReturned: p.mimimoyReturned ?? st.mimimoyReturned ?? false,
        mimimoyAppearances: p.mimimoyAppearances ?? st.mimimoyAppearances ?? 0,
        // 🧞 VŒUX QUI DURENT (charges, durée) : état PAR MONDE → pattern `in` (hydrateFromWorld passe toujours la clé). Avec
        //   `??`, un monde ou un profil qui n'en avait pas HÉRITAIT de celui en mémoire (28/10/2026 : un profil neuf recevait
        //   les charges EV, le dex wish, la surtaxe… de l'ancien, qui les gardait aussi → vœu vécu deux fois).
        evResetCharges: "evResetCharges" in p ? p.evResetCharges : st.evResetCharges,
        shinyWish: "shinyWish" in p ? p.shinyWish : st.shinyWish,
        dexWish: "dexWish" in p ? p.dexWish : st.dexWish,
        galijahDaily: p.galijahDaily ?? st.galijahDaily,
        shinyFrenzy: "shinyFrenzy" in p ? p.shinyFrenzy : st.shinyFrenzy,
        shopSurtax: "shopSurtax" in p ? p.shopSurtax : st.shopSurtax,
        ballLockRemaining: p.ballLockRemaining ?? st.ballLockRemaining ?? 0,
        luxeOutcomeQueue: p.luxeOutcomeQueue ?? st.luxeOutcomeQueue ?? [],
        bertieOutcomeQueue: p.bertieOutcomeQueue ?? st.bertieOutcomeQueue ?? [],
        forcedEncounter: "forcedEncounter" in p ? p.forcedEncounter : st.forcedEncounter, // même fuite que ci-dessus (rencontre imposée vécue deux fois)
        fusionLeagueCarry: p.fusionLeagueCarry ?? st.fusionLeagueCarry,
        curseAbundanceStart: "curseAbundanceStart" in p ? p.curseAbundanceStart : st.curseAbundanceStart,
        curseFreeItemsTaken: "curseFreeItemsTaken" in p ? p.curseFreeItemsTaken : st.curseFreeItemsTaken,
        curseFreeItemDate: "curseFreeItemDate" in p ? p.curseFreeItemDate : st.curseFreeItemDate,
        potionBuysToday: "potionBuysToday" in p ? p.potionBuysToday : st.potionBuysToday,
        jcEnergyBuysToday: "jcEnergyBuysToday" in p ? p.jcEnergyBuysToday : st.jcEnergyBuysToday,
        fusionLeagueDefeats: "fusionLeagueDefeats" in p ? p.fusionLeagueDefeats : st.fusionLeagueDefeats,
        grotteShopBuys: "grotteShopBuys" in p ? p.grotteShopBuys : st.grotteShopBuys,
        chosenAvatar: "chosenAvatar" in p ? p.chosenAvatar : st.chosenAvatar,
        pcBoxes: "pcBoxes" in p ? p.pcBoxes : st.pcBoxes, // hydrateFromWorld passe TOUJOURS la clé : un monde sans boîtes les efface
        clan: "clan" in p ? p.clan : st.clan,
        clanDaemonUid: "clanDaemonUid" in p ? p.clanDaemonUid : st.clanDaemonUid,
        clanCtGiven: "clanCtGiven" in p ? p.clanCtGiven : st.clanCtGiven,
        clanTransGiven: "clanTransGiven" in p ? p.clanTransGiven : st.clanTransGiven,
        clanVisitDate: "clanVisitDate" in p ? p.clanVisitDate : st.clanVisitDate,
        clanTrainByClan: "clanTrainByClan" in p ? p.clanTrainByClan : st.clanTrainByClan,
        // GLOBAL au profil, EFFAÇABLE pour un profil neuf → pattern `in` (évite de fuiter les clans d'un ancien profil).
        clansEverJoined: "clansEverJoined" in p ? p.clansEverJoined : st.clansEverJoined,
        craftedItems: "craftedItems" in p ? p.craftedItems : st.craftedItems,
        craftsUsed: "craftsUsed" in p ? p.craftsUsed : st.craftsUsed,
        craftReady: "craftReady" in p ? p.craftReady : st.craftReady,
        craftBronzeBeaten: "craftBronzeBeaten" in p ? p.craftBronzeBeaten : st.craftBronzeBeaten,
        megaInLigue: "megaInLigue" in p ? p.megaInLigue : st.megaInLigue,
        fusionLeagueTryDate: "fusionLeagueTryDate" in p ? p.fusionLeagueTryDate : st.fusionLeagueTryDate,
        fusionChampionRoster: "fusionChampionRoster" in p ? p.fusionChampionRoster : st.fusionChampionRoster,
        fusionChampionAvatar: "fusionChampionAvatar" in p ? p.fusionChampionAvatar : st.fusionChampionAvatar,
        casinoCapToday: "casinoCapToday" in p ? p.casinoCapToday : st.casinoCapToday,
    }
    // ARTISANE — GUÉRISON de l'état forgé (18/10/2026, cas Jacanon) puis re-dérivation du champ transient `signatureItem` :
    //   (1) ids DÉDOUBLONNÉS (collision `sig_0_…` → (dés)équiper touchait la mauvaise pièce) ; (2) compteur à vie jamais
    //   inférieur au nb de pièces (compteur perdu → verrou « rebattre une Ligue » et plafond inopérants) ; (3) règle
    //   « 1 seul objet » : un porteur de pièce ÉQUIPÉE qui tient encore un objet classique le rend au sac.
    //   (4) (Sartay, 18/11/2026) UNE SEULE pièce équipée par uid : la plus récente (la dernière du tableau) ; les autres
    //   passent à equipped:false, RIEN n'est supprimé (2e forge d'avant le correctif : l'ancienne agissait à sa place).
    //   Idempotent → l'état guéri part au prochain autosave.
    if (st.craftedItems?.length) {
        const deduped = dedupeCraftedItemIds(st.craftedItems)
        const lastEquipped = new Map<string, number>()
        deduped.forEach((c, i) => { if (c.equipped) lastEquipped.set(c.boundUid, i) })
        const items = deduped.map((c, i) => (c.equipped && lastEquipped.get(c.boundUid) !== i ? { ...c, equipped: false } : c))
        const equippedUids = new Set(lastEquipped.keys())
        const bag = { ...st.items }
        const strip = (m: MonInstance): MonInstance => {
            if (!m.heldItem || !equippedUids.has(m.uid)) return m
            bag[m.heldItem] = (bag[m.heldItem] ?? 0) + 1
            return { ...m, heldItem: undefined }
        }
        st = { ...st, craftedItems: items, craftsUsed: craftsUsedFloor(st.craftsUsed, items), items: bag, team: st.team.map(strip), pc: st.pc.map(strip) }
    }
    // ARTISANE (Sartay, 18/11/2026) — pièces reposées depuis le sac (I1), puis PV courants PLAFONNÉS au PV max réel (pièce
    //   comprise) : corrige les « 427/305 » hérités (pièce PV perdue en fin de combat ou retirée sans re-plafonner). Ne soigne rien.
    st = normalizePieces(st)
    const team = mapStable(st.team, capHpToMax), pc = mapStable(st.pc, capHpToMax)
    if (team !== st.team || pc !== st.pc) st = { ...st, team, pc }
    emit()
}

/** Marque la cinématique d'intro comme jouée. */
export function markIntroSeen() {
    if (st.introSeen) return
    st = { ...st, introSeen: true }
    emit()
}

/** DÔME : enregistre une victoire de tournoi (titre gagné) → débloque le tier suivant + gonfle le palmarès. */
export function recordDomeChampionship() {
    st = { ...st, domeChampionships: st.domeChampionships + 1 }
    emit()
}

/** GÉKROC : marque le mini-boss comme vaincu OU capturé (one-time, idempotent). */
export function markGekrocResolved() {
    if (st.gekrocResolved) return
    st = { ...st, gekrocResolved: true }
    emit()
}

/** DÉNICHEUR (grotte) : marque l'échange Faukon → Blaziper comme effectué (one-time, idempotent). */
export function markCaveTradeDone() {
    if (st.caveTradeDone) return
    st = { ...st, caveTradeDone: true }
    emit()
}

/** GAMIN (plaine d'entraînement) : confidence entendue de nuit → active le boost Goshendofy ×2 (idempotent). */
export function markGoshHintHeard() {
    if (st.goshHintHeard) return
    st = { ...st, goshHintHeard: true }
    emit()
}

/** SYLVEBARBE : réveille le colosse (appelé par le combat quand on le bat/capture, après l'avoir réveillé
 *  à la Daemonflûte). Idempotent. Tant qu'il dort (false), il bloque la sortie sud (cf. data/sylvebarbeBlock). */
export function markSylvebarbeAwake() {
    if (st.sylvebarbeAwake) return
    st = { ...st, sylvebarbeAwake: true }
    emit()
}

/** COLLECTIONNEUR DE SPECTRES (maison hantée) : enregistre une victoire + les spectres montrés.
 *  Récompense la CT26 (Frappe d'Au-delà) dès 3 VICTOIRES ET 3 spectres DISTINCTS montrés. */
export function recordHhCollectorWin(teamSpectreSpecies: string[]): { wins: number; shown: number; rewarded: boolean } {
    const shown = Array.from(new Set([...st.hhSpectresShown, ...teamSpectreSpecies]))
    const wins = st.hhCollectorWins + 1
    st = { ...st, hhSpectresShown: shown, hhCollectorWins: wins }
    emit()
    let rewarded = false
    if (wins >= 3 && shown.length >= 3 && !ctAlreadyReceived("ct26")) rewarded = grantCt("ct26")
    return { wins, shown: shown.length, rewarded }
}

/** LIGUE : marque le joueur CHAMPION du Nexus (après avoir battu LE MAÎTRE). Idempotent. */
export function setChampion() {
    // ARTISANE (Sartay, 18/11/2026) : battre le Maître RÉARME la forge même quand on est déjà champion (rebattre la Ligue).
    if (st.isChampion) { rearmCraftForge(); return }
    // BADGE « Ligue 6-shiny » : figé au sacre si l'équipe compte 6 Daemons TOUS shiny (l'équipe peut changer après).
    const sixShiny = st.team.length === 6 && st.team.every((m) => m.shiny === true)
    // ARTISANE : devenir champion ARME la forge (craftReady) → autorise un craft. Consommé à chaque objet forgé.
    st = { ...st, isChampion: true, leagueSixShiny: st.leagueSixShiny || sixShiny, craftReady: true }
    emit()
}

/** BADGE « Reflet niveau-sup » : a battu le reflet d'un joueur dont le Σ niveaux d'équipe DÉPASSAIT le sien.
 *  One-time monotone (jamais remis à false ; mergeWorlds le préserve en OR). No-op si déjà acquis. */
export function recordMirrorWinHigherLevel() {
    if (st.mirrorWinHigherLevel) return
    st = { ...st, mirrorWinHigherLevel: true }
    emit()
}

/** RUN 2 : pose/retire le marqueur « Maître battu, combat final (vs ancienne équipe) en attente ». Persistant :
 *  survit au refresh → si le flag runtime de fin de Ligue est perdu, le combat reste relançable (bouton menu). */
export function setNgplusMaitreBeaten(v: boolean) {
    if (st.ngplusMaitreBeaten === v) return
    st = { ...st, ngplusMaitreBeaten: v }
    emit()
}

/** POKÉDEX — marque une espèce comme capturée CE run (overlay per-monde). Idempotent. Appelé en paire de
 *  chaque markCaught (le Pokédex global reste inchangé ; ceci distingue « ce run » de « run précédent »). */
export function markCaughtThisRun(speciesId: string) {
    markSeenThisRun(speciesId) // capturé/offert/starter ⇒ VU ce run (LIGNE du dex de L'Archiviste)
    if (!speciesId || st.caughtThisRun.includes(speciesId)) return
    st = { ...st, caughtThisRun: [...st.caughtThisRun, speciesId] }
    emit()
}

/** L'ARCHIVISTE — marque une espèce comme VUE CE run (LIGNE du dex, overlay per-monde). Idempotent. Appelé en
 *  paire de chaque markSeen (pokedexStore) → un joueur run 1 ne voit QUE des lignes run 1 (scoping strict natif). */
export function markSeenThisRun(speciesId: string) {
    if (!speciesId || st.seenThisRun.includes(speciesId)) return
    st = { ...st, seenThisRun: [...st.seenThisRun, speciesId] }
    emit()
}

/** L'ARCHIVISTE — MIGRATION (one-time) : pour un ancien save (seenThisRun absent/vide), on SEED les lignes depuis
 *  les espèces déjà vues/possédées → aucune perte de progression. Ne fait rien si des lignes existent déjà. */
export function seedSeenThisRun(ids: readonly string[]) {
    if (st.seenThisRun.length > 0) return
    const uniq = [...new Set(ids.filter((id) => !!id))]
    if (uniq.length === 0) return
    st = { ...st, seenThisRun: uniq }
    emit()
}

/** L'ARCHIVISTE — DÉFAITE : débloque EN BLOC les fiches de toutes les lignes actuellement vues (seenThisRun).
 *  Les rencontres faites APRÈS restent verrouillées jusqu'à la prochaine victoire. Idempotent. */
export function unlockFichesFromSeen() {
    const merged = [...new Set([...st.fichesUnlockedThisRun, ...st.seenThisRun])]
    if (merged.length === st.fichesUnlockedThisRun.length) return
    st = { ...st, fichesUnlockedThisRun: merged }
    emit()
}

/** L'ARCHIVISTE — la fiche de cette espèce est-elle consultable CE run ? */
export function isFicheUnlocked(speciesId: string): boolean { return st.fichesUnlockedThisRun.includes(speciesId) }

/** L'ARCHIVISTE — offre le dex-catalogue (1re victoire). Effectivement global (OR-mergé au load). Idempotent. */
export function setCollectionneurDexGiven() {
    if (st.collectionneurDexGiven) return
    st = { ...st, collectionneurDexGiven: true }
    emit()
}
export function isCollectionneurDexGiven(): boolean { return st.collectionneurDexGiven }

/** L'ARCHIVISTE — nb de matchs disputés aujourd'hui (0-5). Sert au cap 5/jour (perdre laisse retenter). */
export function archivisteMatchesToday(): number { return st.archivisteMatchesToday ?? 0 }
/** L'ARCHIVISTE — enregistre un match disputé (gagné OU perdu). Reset au tick quotidien (creditDailyReps). */
export function recordArchivisteMatch() {
    st = { ...st, archivisteMatchesToday: (st.archivisteMatchesToday ?? 0) + 1 }
    emit()
}
/** L'ARCHIVISTE — nb de VICTOIRES du jour contre lui. Sert à l'escalade (niveau + points Saiyan) : seules les
 *  victoires durcissent le prochain match — perdre laisse la difficulté intacte (le dex doit rester accessible). */
export function archivisteWinsToday(): number { return st.archivisteWinsToday ?? 0 }
/** L'ARCHIVISTE — enregistre une victoire du joueur (appelé à SA défaite, battleStore). Reset au tick quotidien. */
export function recordArchivisteWin() {
    st = { ...st, archivisteWinsToday: (st.archivisteWinsToday ?? 0) + 1 }
    emit()
}

/** HAUTS FAITS — DRIP des récompenses en reps. Parmi `earnedIds` (+ paires `id:reps` custom via `extra`), crédite
 *  les trophées gagnés NON encore payés, dans la limite du plafond quotidien (BADGE_REPS_DAILY_CAP), en marquant
 *  chacun « payé » (jamais deux fois). Crédite EN BLOC (creditReps, sans troncature) + journal ⚡. Renvoie la liste
 *  {id, reps} effectivement payée CE tour → le client affiche l'intervention du Dieu Spaghetti (un message/trophée).
 *  `extra` : récompenses hors-BADGE_REPS (ex. berry_found:<id> → 50/100). Rien en run 3 (source d'énergie unique). */
export function dripBadgeReps(earnedIds: readonly string[], extra: Record<string, number> = {}, opts: { uncapped?: boolean } = {}): { id: string; reps: number }[] {
    if (runMode() === "run3") return []
    const repsOf = (id: string): number => extra[id] ?? BADGE_REPS[id] ?? 0
    const claimed = new Set(st.badgeRepsClaimed ?? [])
    const pending = earnedIds.filter((id) => !claimed.has(id) && repsOf(id) > 0)
    if (!pending.length) return []
    // `uncapped` (RUN 2 fun, choix Sartay) : AUCUN plafond/jour → tout ce qui est dû est versé d'un coup à la connexion.
    let budget = opts.uncapped ? Number.POSITIVE_INFINITY : BADGE_REPS_DAILY_CAP - (st.badgeRepsToday ?? 0)
    if (budget <= 0) return []
    const granted: { id: string; reps: number }[] = []
    for (const id of pending) {
        if (budget <= 0) break // plafond du jour atteint → le reste attend demain (drip)
        const reps = repsOf(id)
        granted.push({ id, reps })
        claimed.add(id)
        budget -= reps // le dernier trophée peut faire dépasser 1000 (on ne fractionne jamais un trophée)
    }
    const total = granted.reduce((s, g) => s + g.reps, 0)
    st = { ...st, badgeRepsClaimed: [...claimed], badgeRepsToday: (st.badgeRepsToday ?? 0) + total }
    emit()
    creditReps(total) // crédite intégralement (relève le cap au minimum si besoin, jamais tronqué)
    logEnergyIncome("🏆 Haut fait", total)
    return granted
}
/** HAUTS FAITS — un trophée est-il déjà payé (reps crédités) ? */
export function isBadgeRepsClaimed(id: string): boolean { return (st.badgeRepsClaimed ?? []).includes(id) }
/** HAUTS FAITS — fusionne des ids « payés » dans le set GLOBAL (union tous mondes, au chargement). */
export function setBadgeRepsClaimed(ids: readonly string[]) {
    const merged = [...new Set([...(st.badgeRepsClaimed ?? []), ...ids])]
    if (merged.length === (st.badgeRepsClaimed ?? []).length) return
    st = { ...st, badgeRepsClaimed: merged }
    emit()
}

/** ATELIER DE FUSION — remplace le roster de fusion (jusqu'à 6 paires {uid A, uid B}). Ne touche PAS aux Daemons
 *  eux-mêmes (juste des références). Persisté. */
export function setFusionRoster(roster: { a: string; b: string }[]) {
    st = { ...st, fusionRoster: roster.slice(0, 6) }
    emit()
}

/** Clé d'un nom de fusion PERSO = paire d'espèces parentes (l'ORDRE A>B compte : (A,B) ≠ (B,A)). */
export function fusionNameKey(aId: string, bId: string): string { return `${aId}>${bId}` }
/** Nom PERSO d'une fusion (par espèces parentes), ou undefined si non renommée. */
export function getFusionName(aId: string, bId: string): string | undefined { return st.fusionNames?.[fusionNameKey(aId, bId)] }
/** Renomme une fusion (≤20 car). Chaîne vide = retire le nom perso → retour au nom officiel/mot-valise. Persisté. */
export function setFusionName(aId: string, bId: string, name: string) {
    const key = fusionNameKey(aId, bId)
    const clean = name.trim().slice(0, 20)
    const next: Record<string, string> = {}
    for (const [k, v] of Object.entries(st.fusionNames ?? {})) if (k !== key) next[k] = v
    if (clean) next[key] = clean
    st = { ...st, fusionNames: Object.keys(next).length ? next : undefined }
    emit()
}

/** ORDRE PERSO des attaques d'une fusion (par espèces parentes), ou undefined si ordre par défaut. */
export function getFusionMoves(aId: string, bId: string): string[] | undefined { return st.fusionMoveOrders?.[fusionNameKey(aId, bId)] }
/** Mémorise l'ordre des attaques d'une fusion (permutation de ses attaques naturelles). Tableau vide = retour au défaut. Persisté. */
export function setFusionMoves(aId: string, bId: string, moves: string[]) {
    const key = fusionNameKey(aId, bId)
    const next: Record<string, string[]> = {}
    for (const [k, v] of Object.entries(st.fusionMoveOrders ?? {})) if (k !== key) next[k] = v
    if (moves.length) next[key] = [...moves]
    st = { ...st, fusionMoveOrders: Object.keys(next).length ? next : undefined }
    emit()
}

/** CHOIX DE TYPE (égalités) d'une fusion (par espèces parentes), ou undefined si aucun choix imposé. */
export function getFusionTypeChoice(aId: string, bId: string): { a?: string; b?: string; natural?: boolean } | undefined {
    return st.fusionTypeChoices?.[fusionNameKey(aId, bId)]
}
/** Impose le type apporté par un parent (A=tête, B=second) d'une fusion en cas d'ÉGALITÉ. `type` vide/undefined =
 *  retire le choix pour ce parent (retour au type par défaut). Persisté. N'a d'effet que si le type est réellement à
 *  égalité au sommet (garde dans fusionSpecies.bestType). */
export function setFusionTypeChoice(aId: string, bId: string, which: "a" | "b", type?: string) {
    const key = fusionNameKey(aId, bId)
    const cur = { ...(st.fusionTypeChoices?.[key] ?? {}) }
    if (type) cur[which] = type; else delete cur[which]
    const next: Record<string, { a?: string; b?: string; natural?: boolean }> = {}
    for (const [k, v] of Object.entries(st.fusionTypeChoices ?? {})) if (k !== key) next[k] = v
    if (cur.a || cur.b || cur.natural) next[key] = cur // n'enregistre que s'il reste au moins un choix
    st = { ...st, fusionTypeChoices: Object.keys(next).length ? next : undefined }
    emit()
}
/** Fusion INÉDITE à type forcé OPTIONNEL (Lunasfer) : `natural` = garder les types des parents au lieu du type forcé.
 *  Mémorisé par recette avec les choix d'égalité ; persisté par l'appelant. */
export function setFusionNaturalTypes(aId: string, bId: string, natural: boolean) {
    const key = fusionNameKey(aId, bId)
    const cur = { ...(st.fusionTypeChoices?.[key] ?? {}) }
    if (natural) cur.natural = true; else delete cur.natural
    const next: Record<string, { a?: string; b?: string; natural?: boolean }> = {}
    for (const [k, v] of Object.entries(st.fusionTypeChoices ?? {})) if (k !== key) next[k] = v
    if (cur.a || cur.b || cur.natural) next[key] = cur
    st = { ...st, fusionTypeChoices: Object.keys(next).length ? next : undefined }
    emit()
}
// Branche le résolveur de choix de type sur le module PUR fusionSpecies : dès ce module chargé (boot de l'app),
// tout computeFusion (atelier, Ligue, Fusiodex, fiche, sprite, PvP) reflète les choix mémorisés du joueur.
setFusionTypeChoiceResolver((aId, bId) => st.fusionTypeChoices?.[fusionNameKey(aId, bId)] as { a?: PokeType; b?: PokeType; natural?: boolean } | undefined)

/** FUSIODEX — journalise une fusion CRÉÉE (speciesId des 2 parents, a=tête/dominant → l'ORDRE compte pour le nom).
 *  Dédup : une même paire (a,b) n'est loggée qu'UNE fois. (a,b) ≠ (b,a) (fusions distinctes). Cap 200. Persisté. */
export function recordFusionCreated(a: string, b: string) {
    if (!a || !b) return
    if (st.fusionHistory.some((p) => p.a === a && p.b === b)) return // déjà connue
    st = { ...st, fusionHistory: [...st.fusionHistory, { a, b }].slice(-200) }
    emit()
}

/** 🔮 SECRET DE SYNERGIE — marque le secret `key` comme DÉJÀ PERCÉ par ce joueur (one-shot par clé de synergie,
 *  pas par paire → 2 panthères différentes = même secret « clan:panthere »). Renvoie true si c'est NOUVEAU (→ le
 *  caller annonce la découverte + déclenche la fête communautaire). Persisté via defeatedTrainers. */
export function markSynergyDiscovered(key: string): boolean {
    if (!key) return false
    const marker = `synergy_found_${key}`
    if (st.defeatedTrainers.includes(marker)) return false
    st = { ...st, defeatedTrainers: [...st.defeatedTrainers, marker] }
    emit()
    return true
}

/** RUN 3 — teaser Dieu Spag Lavapetit : marque la RENCONTRE vue (one-time). Idempotent. */
export function markRun3LavapetitSeen() {
    if (st.run3LavapetitSeen) return
    st = { ...st, run3LavapetitSeen: true }
    emit()
}
/** RUN 3 — teaser Dieu Spag Lavapetit : marque le Lavapetit CAPTURÉ (pose AUSSI seen → pas de re-teaser). */
export function markRun3LavapetitCaught() {
    if (st.run3LavapetitCaught) return
    st = { ...st, run3LavapetitCaught: true, run3LavapetitSeen: true }
    emit()
}

/** RUN 3 — crédite des ennemis VAINCUS au score (dédup par clé). Gardé sur le monde run 3 (aucun effet ailleurs). */
export function addRun3Defeated(entries: { key: string; level: number }[]) {
    if (runMode() !== "run3" || entries.length === 0) return
    const seen = new Set(st.run3Defeated.map((e) => e.key))
    const add = entries.filter((e) => e.key && !seen.has(e.key))
    if (add.length === 0) return
    st = { ...st, run3Defeated: [...st.run3Defeated, ...add.map((e) => ({ key: e.key, level: Math.max(0, Math.floor(e.level)) }))] }
    emit()
}

/** RUN 3 — score « Survivant » : relève l'énergie (reps) restante à la fin d'une arène/Ligue. Idempotent par clé
 *  (une arène ne compte qu'une fois). Ignoré hors run 3. Le score = Σ des snapshots (cf. run3EnergyScore). */
export function addRun3EnergySnapshot(key: string, energy: number) {
    if (runMode() !== "run3" || !key || key in st.run3EnergyByArena) return
    st = { ...st, run3EnergyByArena: { ...st.run3EnergyByArena, [key]: Math.max(0, Math.floor(energy)) } }
    emit()
}

/** MIMIMOY — le joueur a rendu Mimimoy au brocanteur → arme le roaming (monde live). Idempotent. */
export function markMimimoyReturned() {
    if (st.mimimoyReturned) return
    st = { ...st, mimimoyReturned: true }
    emit()
}
/** MIMIMOY — incrémente le compteur d'apparitions du roaming (cap 10 → disparaît ensuite). */
export function bumpMimimoyAppearances() {
    if (st.mimimoyAppearances >= 10) return
    st = { ...st, mimimoyAppearances: st.mimimoyAppearances + 1 }
    emit()
}

// === BAIES (post-Ligue) : secret révélé + récolte quotidienne (anti-refarm au refresh). ==================

/** Révèle le SECRET DES BAIES (Druide en run 2, ou assistant du Prof. CHEN) → active la récolte. Idempotent. */
export function setBerrySecretKnown() {
    if (st.berrySecretKnown) return
    st = { ...st, berrySecretKnown: true }
    emit()
}
export function isBerrySecretKnown(): boolean { return st.berrySecretKnown }

/** Un arbre (mapId,x,y) a-t-il déjà été cueilli aujourd'hui (`day`) ? (Le suivi se réinitialise au jour suivant.) */
export function isBerryTreeHarvested(mapId: string, x: number, y: number, day: string): boolean {
    return st.berryHarvestDay === day && st.berryHarvestPicked.includes(`${mapId}:${x}:${y}`)
}

/** Récolte la baie `berryId` de l'arbre (mapId,x,y) pour le jour `day` → +1 au sac + arbre marqué cueilli
 *  (persisté → pas de re-farm au refresh). Renvoie false si secret inconnu ou arbre déjà cueilli ce jour. */
export function harvestBerryTree(mapId: string, x: number, y: number, day: string, berryId: string): boolean {
    if (!st.berrySecretKnown) return false
    const key = `${mapId}:${x}:${y}`
    const picked = st.berryHarvestDay === day ? st.berryHarvestPicked : [] // nouveau jour → repart à zéro
    if (picked.includes(key)) return false
    const berryMk = `ach_berry:${berryId}` // HAUT FAIT : 1re récolte de CE type de baie (idempotent → 1 fois par baie)
    st = {
        ...st,
        berryHarvestDay: day,
        berryHarvestPicked: [...picked, key],
        items: { ...st.items, [berryId]: (st.items[berryId] ?? 0) + 1 },
        defeatedTrainers: st.defeatedTrainers.includes(berryMk) ? st.defeatedTrainers : [...st.defeatedTrainers, berryMk],
    }
    emit()
    return true
}

/** DEV : remet la progression jaune à zéro pour rejouer l'intro (équipe vidée, introSeen=false). */
export function resetForIntro() {
    activeWorld = "live" // un reset volontaire repart sur le monde d'origine (le NG+ éventuel est effacé par saveManager)
    // 🧾 SURTAXE de la boutique (contrepartie DATÉE d'un vœu) : reportée telle quelle, comme au run 2 — un rejeu ne l'efface pas
    //   (28/10/2026). Le run 3 (concours scellé) ne la reçoit pas : aucun vœu n'y joue, ni faveur ni contrepartie.
    // ARTISANE (Sartay, 18/11/2026) : compteur de forges À VIE, forge armée et bronze vaincu (plafond 12) suivent le joueur
    //   (comme customDaemons) ; les pièces, elles, restent au monde qui les a forgées.
    st = { thief: st.thief ?? null, team: [], pc: [], items: {}, domeChampionships: 0, reps: 0, repsCap: 1000, creditedThrough: "", repsBankedTotal: -1, welcomeGift: false, pokerFirstGameDone: false, pokerBossStacks: {}, pokerCashCap: 0, pokerCashDate: "", spagGift: false, pastaGodGift: false, pastaBoughtToday: 0, casinoSpentToday: 0, pastaDayBonus: 0, defeatedTrainers: [], rematchedTrainers: [], badges: [], wildCtx: st.wildCtx, introSeen: false, sbireDefeatsToday: 0, sbireWinsTotal: 0, pvpStats: emptyPvpStats(), stats: emptyYellowStats(), acePeakLevel: 0, aceBox: {}, aceTeamSizePeak: 3, aceWins: 0, aceDefeatedDate: "", duelWins: {}, ownedCts: [], boughtCts: [], gekrocResolved: false, hhSpectresShown: [], hhCollectorWins: 0, isChampion: false, leagueSixShiny: false, mirrorWinHigherLevel: false, berrySecretKnown: false, collectionneurDexGiven: false, berryHarvestDay: "", berryHarvestPicked: [], caveTradeDone: false, goshHintHeard: false, orcalineWins: 0, orcalineDate: "", chenGiftClaims: 0, pnj5Wins: 0, ngplusBattles: 0, moveReminderUses: 0, achTrack: emptyAchTrack(), sylvebarbeAwake: false, labDefi: emptyLabDefi(), funDefis: emptyFunDefis(), customDaemons: st.customDaemons, craftsUsed: st.craftsUsed, craftReady: st.craftReady, craftBronzeBeaten: craftFusionBronzeBeaten() || undefined, clansEverJoined: [], ngplusStartedAt: undefined, playtimeMs: 0, leaguePotions: 0, ngplusUsed: false, run3Used: false, ngplusMaitreBeaten: false, run3StarterBase: "", ngplusStarterBase: st.ngplusStarterBase, genieArcSeen: st.genieArcSeen, geniePaid: st.geniePaid, shopSurtax: st.shopSurtax, nemesisSeals: st.nemesisSeals, genesisMode: st.genesisMode, chosenAvatar: st.chosenAvatar, run3Defeated: [], run3EnergyByArena: {}, caughtThisRun: [], seenThisRun: [], fichesUnlockedThisRun: [], fusionRoster: [], fusionHistory: [], run3LavapetitSeen: false, run3LavapetitCaught: false, mimimoyReturned: false, mimimoyAppearances: 0, ballLockRemaining: 0, luxeOutcomeQueue: [], bertieOutcomeQueue: [] }
    syncSealsToWorld() // ⛓️ « plus jamais » : les sceaux du compte valent aussi dans ce monde neuf (rejeu du run 1, remise à zéro)
    emit()
}

/** OBJETS CROSS-RUN : gagnés UNE fois, conservés dans TOUS les runs (report d'avant en avant à chaque nouveau run).
 *  La lampe rouillée (accès au génie/onglet 🧞) et la canne à pêche sont des objets-clés « à vie » : sans ça il fallait
 *  les re-gagner à chaque run (embuscade aléatoire / Fashion Victim) — et un joueur pouvait n'en avoir aucun (« moche »). */
export const CROSS_RUN_KEY_ITEMS: readonly string[] = [LAMP_ITEM_ID, FISHING_ROD_ITEM_ID]
/** Extrait, du sac du run précédent, les objets-clés cross-run à reporter dans le nouveau run (quantité 1, présence only). */
function carryCrossRunItems(prev: Record<string, number>): Record<string, number> {
    const out: Record<string, number> = {}
    for (const id of CROSS_RUN_KEY_ITEMS) if ((prev[id] ?? 0) > 0) out[id] = 1
    return out
}

/** RATTRAPAGE CROSS-RUN (au chargement) : si un objet-clé « à vie » (lampe/canne) manque dans le sac du monde ACTIF
 *  mais existe dans un AUTRE monde du joueur, on le redépose dans le monde actif. Répare rétroactivement les saves
 *  antérieures au report cross-run (ex. joueur passé en run 3 sans sa lampe). Pur, additif, idempotent → renvoie le
 *  nouveau sac (identité si rien à ajouter). Cf. applyServerSave. */
export function reconcileCrossRunItems(activeItems: Record<string, number>, otherWorldsItems: readonly Record<string, number>[]): Record<string, number> {
    let out = activeItems
    for (const id of CROSS_RUN_KEY_ITEMS) {
        if ((out[id] ?? 0) > 0) continue
        if (otherWorldsItems.some((it) => (it[id] ?? 0) > 0)) out = { ...out, [id]: 1 }
    }
    return out
}

/** CORRECTIF run 2 (07/09/2026) : le kit de départ du run 2 (mode fun) donnait par erreur des FUSIO-BALLS, qui
 *  n'attrapent QUE les fusions → inutiles pour capturer les Daemons sauvages du run 2. On les convertit 1:1 en
 *  Nexus-Balls (poke_ball) au CHARGEMENT du monde ngplus (un patch serveur serait écrasé par l'autosave client).
 *  Pur & idempotent (plus de fusio_ball après → no-op au rechargement suivant). Aucune Fusio-Ball LÉGITIME n'existe en
 *  run 2 : l'économie Fusio-Ball vit en Ligue de Fusion (monde run 4/live), jamais en ngplus → conversion sans risque. */
/** PALIER PLATINE — RATTRAPAGE AU CHARGEMENT. Le marqueur d'ouverture est posé au sacre OR, mais deux joueurs
 *  avaient DÉJÀ bouclé l'or avant l'existence du palier : sans ce correctif, ils devraient refaire toute la
 *  Ligue pour y accéder. On le pose donc à la volée pour quiconque porte déjà `fusleague_or`.
 *  Migration CÔTÉ CLIENT (un patch serveur serait clobberé par l'autosave — cf. leçon de la lampe Zyran).
 *  Pure et idempotente : rend le tableau INCHANGÉ s'il n'y a rien à faire. */
export function openPlatineIfOrCleared(defeated: readonly string[]): string[] {
    const OR = "fusleague_or", OPEN = "fusleague_platine_open"
    if (!defeated.includes(OR) || defeated.includes(OPEN)) return [...defeated]
    return [...defeated, OPEN]
}

export function fixNgplusFusioBalls(items: Record<string, number>): Record<string, number> {
    const fusio = items["fusio_ball"] ?? 0
    if (fusio <= 0) return items
    const out = { ...items }
    out["poke_ball"] = (out["poke_ball"] ?? 0) + fusio
    delete out["fusio_ball"]
    return out
}

/** NG+ : démarre un MONDE NG+ FRAIS dans les stores — comme resetForIntro, MAIS l'intro des 3 starters est
 *  sautée (introSeen=true) et le Daemon custom est déjà en équipe. isChampion=false (on relève le défi à
 *  nouveau), customDaemons GLOBAUX préservés, cadeaux de bienvenue neutralisés (l'énergie NG+ est créditée à
 *  part par saveManager). Le passage activeWorld="ngplus" + l'énergie sont gérés par saveManager.startNewGamePlus.
 *  Les OBJETS CROSS-RUN (lampe/canne) sont reportés depuis le run précédent (carryCrossRunItems). */
export function startNgPlusWorld(starter: MonInstance) {
    const carriedItems = carryCrossRunItems(st.items) // AVANT réassignation de st (= sac du run live)
    // ARTISANE (Sartay, 18/11/2026) : craftsUsed (à vie) + craftReady (forge armée) + craftBronzeBeaten (plafond 12) reportés,
    //   comme customDaemons.

    st = { thief: st.thief ?? null, team: [starter], pc: [], items: carriedItems, reps: 0, repsCap: 1000, creditedThrough: "", repsBankedTotal: -1, welcomeGift: true, pokerFirstGameDone: st.pokerFirstGameDone, pokerBossStacks: {}, pokerCashCap: 0, pokerCashDate: "", spagGift: true, pastaGodGift: true, pastaBoughtToday: 0, casinoSpentToday: 0, pastaDayBonus: 0, defeatedTrainers: [], rematchedTrainers: [], badges: [], wildCtx: st.wildCtx, introSeen: true, sbireDefeatsToday: 0, sbireWinsTotal: 0, pvpStats: emptyPvpStats(), stats: emptyYellowStats(), acePeakLevel: 0, aceBox: {}, aceTeamSizePeak: 3, aceWins: 0, aceDefeatedDate: "", duelWins: {}, ownedCts: [], boughtCts: [], gekrocResolved: false, hhSpectresShown: [], hhCollectorWins: 0, isChampion: false, leagueSixShiny: false, mirrorWinHigherLevel: false, berrySecretKnown: false, collectionneurDexGiven: false, berryHarvestDay: "", berryHarvestPicked: [], caveTradeDone: false, goshHintHeard: false, orcalineWins: 0, orcalineDate: "", chenGiftClaims: 0, pnj5Wins: 0, ngplusBattles: 0, moveReminderUses: 0, achTrack: emptyAchTrack(), sylvebarbeAwake: false, labDefi: emptyLabDefi(), funDefis: emptyFunDefis(), customDaemons: st.customDaemons, clansEverJoined: st.clansEverJoined ?? [], ngplusStartedAt: Date.now(), playtimeMs: 0, leaguePotions: 0, ngplusUsed: true, run3Used: false, ngplusMaitreBeaten: false, craftsUsed: st.craftsUsed, craftReady: st.craftReady, craftBronzeBeaten: craftFusionBronzeBeaten() || undefined, run3StarterBase: "", ngplusStarterBase: starter.speciesId, genieArcSeen: st.genieArcSeen, geniePaid: st.geniePaid, shopSurtax: st.shopSurtax, nemesisSeals: st.nemesisSeals, genesisMode: st.genesisMode, chosenAvatar: st.chosenAvatar, domeChampionships: st.domeChampionships, run3Defeated: [], run3EnergyByArena: {}, caughtThisRun: [], seenThisRun: [], fichesUnlockedThisRun: [], fusionRoster: [], fusionHistory: [], run3LavapetitSeen: false, run3LavapetitCaught: false, mimimoyReturned: false, mimimoyAppearances: 0, ballLockRemaining: 0, luxeOutcomeQueue: [], bertieOutcomeQueue: [] }
    syncSealsToWorld() // ⛓️ « plus jamais » vaut aussi au run 2
    emit()
}

/** RUN 3 (concours) : démarre un MONDE RUN 3 FRAIS dans les stores — jumeau de startNgPlusWorld (intro sautée,
 *  starter en équipe, isChampion=false, customDaemons GLOBAUX préservés) mais pose run3Used=true. L'énergie de
 *  départ (500) + le passage activeWorld="run3" sont gérés par saveManager.startRun3. On réutilise ngplusStartedAt
 *  comme horodatage de départ du run (le run 3 n'a pas de champ dédié). */
/** CONCOURS (run 3) : Nexus-Balls offertes au départ (Sartay 26/10/2026 : « on fait commencer les joueurs avec 2 Nexus Balls »). */
export const RUN3_START_BALLS = 2
export function startRun3World(starter: MonInstance) {
    const carried = carryCrossRunItems(st.items) // OBJETS CROSS-RUN reportés (AVANT réassignation de st = sac du run 2)

    const carriedItems = { ...carried, poke_ball: (carried.poke_ball ?? 0) + RUN3_START_BALLS } // + 2 Nexus-Balls de départ
    // ARTISANE (Sartay, 18/11/2026) : craftsUsed (à vie) + craftReady (forge armée) + craftBronzeBeaten (plafond 12) reportés,
    //   comme customDaemons.
    st = { thief: st.thief ?? null, team: [starter], pc: [], items: carriedItems, reps: 0, repsCap: 1000, creditedThrough: "", repsBankedTotal: -1, welcomeGift: true, pokerFirstGameDone: st.pokerFirstGameDone, pokerBossStacks: {}, pokerCashCap: 0, pokerCashDate: "", spagGift: true, pastaGodGift: true, pastaBoughtToday: 0, casinoSpentToday: 0, pastaDayBonus: 0, defeatedTrainers: [], rematchedTrainers: [], badges: [], wildCtx: st.wildCtx, introSeen: true, sbireDefeatsToday: 0, sbireWinsTotal: 0, pvpStats: emptyPvpStats(), stats: emptyYellowStats(), acePeakLevel: 0, aceBox: {}, aceTeamSizePeak: 3, aceWins: 0, aceDefeatedDate: "", duelWins: {}, ownedCts: [], boughtCts: [], gekrocResolved: false, hhSpectresShown: [], hhCollectorWins: 0, isChampion: false, leagueSixShiny: false, mirrorWinHigherLevel: false, berrySecretKnown: false, collectionneurDexGiven: false, berryHarvestDay: "", berryHarvestPicked: [], caveTradeDone: false, goshHintHeard: false, orcalineWins: 0, orcalineDate: "", chenGiftClaims: 0, pnj5Wins: 0, ngplusBattles: 0, moveReminderUses: 0, achTrack: emptyAchTrack(), sylvebarbeAwake: false, labDefi: emptyLabDefi(), funDefis: emptyFunDefis(), customDaemons: st.customDaemons, clansEverJoined: st.clansEverJoined ?? [], ngplusStartedAt: Date.now(), playtimeMs: 0, leaguePotions: 0, ngplusUsed: true, run3Used: true, ngplusMaitreBeaten: false, craftsUsed: st.craftsUsed, craftReady: st.craftReady, craftBronzeBeaten: craftFusionBronzeBeaten() || undefined, domeChampionships: st.domeChampionships, run3StarterBase: starter.speciesId, ngplusStarterBase: st.ngplusStarterBase, genieArcSeen: st.genieArcSeen, geniePaid: st.geniePaid, nemesisSeals: st.nemesisSeals, genesisMode: st.genesisMode, chosenAvatar: st.chosenAvatar, run3Defeated: [], run3EnergyByArena: {}, caughtThisRun: [], seenThisRun: [], fichesUnlockedThisRun: [], fusionRoster: [], fusionHistory: [], run3LavapetitSeen: false, run3LavapetitCaught: false, mimimoyReturned: false, mimimoyAppearances: 0, ballLockRemaining: 0, luxeOutcomeQueue: [], bertieOutcomeQueue: [] }
    syncSealsToWorld() // ⛓️ « plus jamais » vaut aussi au run 3 (décision de Sartay, 28/10/2026)
    emit()
}

// Identité du joueur courant (= User.id) + carte courante : sert à estampiller
// l'ownership et le lieu de capture (RECO identité/Pokédex). Posés par l'UI au montage.
let currentPlayerId = ""
let currentMapId = ""
export function setCurrentPlayerId(id: string) { currentPlayerId = id || "" }
export function getCurrentPlayerId(): string { return currentPlayerId }
export function setCurrentMapId(id: string) { currentMapId = id || "" }
/** Carte courante (pour la localisation « premium » : zone de rencontre / lieu de 1re capture). "" si inconnue. */
export function getCurrentMapId(): string { return currentMapId }

/** Renseigne les stats d'effort du jour (fetchées au chargement). */
export function setWildCtx(ctx: WildPlayerCtx | null) {
    st = { ...st, wildCtx: ctx }
    emit()
}

/** VŒU GÉNIE (Mools) — pompes encore dues (server-authoritative, via wildCtx). 0 = rien. */
export function pushupDebtRemaining(): number { return Math.max(0, Math.floor(st.wildCtx?.pushupDebt ?? 0)) }
/** VŒU GÉNIE — combats VERROUILLÉS tant qu'une dette de pompes reste à éponger. Inerte tant que le serveur n'a pas posé de dette. */
export function combatLockedByDebt(): boolean { return pushupDebtRemaining() > 0 }

/** Marque un dresseur comme battu (idempotent). */
export function markTrainerDefeated(trainerId: string) {
    if (st.defeatedTrainers.includes(trainerId)) return
    st = { ...st, defeatedTrainers: [...st.defeatedTrainers, trainerId] }
    // ⛓️ Un SCEAU (défi némésis perdu) entre aussi au registre du compte → il suivra le joueur dans tous ses mondes.
    if (isNemesisSeal(trainerId)) st = { ...st, nemesisSeals: [...new Set([...(st.nemesisSeals ?? st.defeatedTrainers.filter(isNemesisSeal)), trainerId])] }
    emit()
}

/** Marker JOURNALIER BORNÉ : retire tous les `<prefix>*` puis pose `marker` → defeatedTrainers garde AU PLUS UN
 *  marker de ce préfixe (évite l'accumulation d'un marker/jour, ex. cap journalier PNJ 7). Idempotent. */
export function setDailyMarker(prefix: string, marker: string) {
    const others = st.defeatedTrainers.filter((t) => !t.startsWith(prefix))
    if (others.length === st.defeatedTrainers.length - 1 && st.defeatedTrainers.includes(marker)) return // déjà exactement ce marker
    st = { ...st, defeatedTrainers: [...others, marker] }
    emit()
}

export function isTrainerDefeated(trainerId: string): boolean {
    return st.defeatedTrainers.includes(trainerId)
}

/** Retire un marker de defeatedTrainers (ex. fusioball_owed une fois la Fusio-Ball achetée). Idempotent. */
export function clearTrainerMarker(marker: string) {
    if (!st.defeatedTrainers.includes(marker)) return
    st = { ...st, defeatedTrainers: st.defeatedTrainers.filter((t) => t !== marker) }
    emit()
}

/** LIGUE : réinitialise le gauntlet (oublie toutes les victoires « y_ligue_* ») → toutes les portes se
 *  rescellent, on doit tout réaffronter depuis la 1re salle. Appelé quand le joueur est K.O. dans la Ligue. */
export function resetLigueProgress() {
    const cleaned = st.defeatedTrainers.filter((id) => !id.startsWith("y_ligue_"))
    if (cleaned.length === st.defeatedTrainers.length) return
    st = { ...st, defeatedTrainers: cleaned }
    emit()
}

/** LIGUE DE FUSION : rescelle le gauntlet (oublie les victoires `y_fusion_*`) à chaque nouvelle entrée de palier.
 *  ⚠️ Ne touche PAS les marqueurs de palier `fusleague_*` (préfixe différent) → l'échelle Bronze/Argent/Or persiste. */
export function resetFusionLeagueProgress() {
    const cleaned = st.defeatedTrainers.filter((id) => !id.startsWith("y_fusion_"))
    if (cleaned.length === st.defeatedTrainers.length) return
    st = { ...st, defeatedTrainers: cleaned }
    emit()
}

/** Marque un dresseur comme RE-battu (rematch / match retour fait, idempotent). */
export function markTrainerRematched(trainerId: string) {
    if (st.rematchedTrainers.includes(trainerId)) return
    st = { ...st, rematchedTrainers: [...st.rematchedTrainers, trainerId] }
    emit()
}

export function isTrainerRematched(trainerId: string): boolean {
    return st.rematchedTrainers.includes(trainerId)
}

/** Possède ce badge d'arène ? */
export function hasBadge(id: BadgeId): boolean {
    return st.badges.includes(id)
}

/** Accorde un badge (idempotent) : augmente aussi le plafond de stockage des reps. */
export function awardBadge(id: BadgeId): boolean {
    if (st.badges.includes(id)) return false
    // RUN 3 : le plafond d'énergie est FIXE (échelle de recharge d'arène : 500→1000, jamais au-dessus) → les
    //   badges ne le gonflent PAS (sinon la jauge se remplirait au-delà des paliers attendus). Run 1/2 : +250.
    const capBonus = runMode() === "run3" ? 0 : BADGE_REPS_CAP_BONUS
    st = { ...st, badges: [...st.badges, id], repsCap: st.repsCap + capBonus }
    emit()
    return true
}

/** Remet une CT CADEAU (trophée de boss) → enseignable GRATUITEMENT. true si nouvelle. */
export function grantCt(ctId: string): boolean {
    if (st.ownedCts.includes(ctId)) return false
    // Haut fait « gift_ct » : marqueur PERMANENT (la CT quitte ownedCts dès qu'on l'apprend — audit 26/10/2026).
    const mk = st.defeatedTrainers.includes("ach_gift_ct") ? st.defeatedTrainers : [...st.defeatedTrainers, "ach_gift_ct"]
    st = { ...st, ownedCts: [...st.ownedCts, ctId], defeatedTrainers: mk }
    emit()
    return true
}

/** Marqueur PERMANENT (par monde) d'une CT CADEAU déjà apprise : teachCt la retire de ownedCts sans l'inscrire dans
 *  boughtCts (réservé aux achats, cf. haut fait ctBought) → sans ce marqueur, un don « une seule fois » ne savait plus
 *  qu'elle avait été reçue et la redonnait (CT du bateau signalée par Sartay le 28/10/2026 : Arc Plasma de DaKumba). */
export function ctTaughtMarker(ctId: string): string { return `ct_appris_${ctId}` }
/** CT déjà REÇUE dans ce monde : au sac, achetée, ou cadeau déjà appris. Garde des dons « une seule fois ». */
export function ctAlreadyReceived(ctId: string): boolean {
    return st.ownedCts.includes(ctId) || st.boughtCts.includes(ctId) || st.defeatedTrainers.includes(ctTaughtMarker(ctId))
}
/** CT SURF (ct66) déjà en poche, achetée OU déjà apprise ? */
export function hasSurfCt(): boolean {
    return ctAlreadyReceived("ct66")
}
/** Octroie la CT SURF (cadeau du surfeur, à la 1re victoire). true si nouvellement remise (jamais un 2e don). */
export function grantSurfCt(): boolean {
    if (hasSurfCt()) return false
    return grantCt("ct66")
}
/** Rematch quotidien du SURFEUR (post-CT) : dispo si pas déjà affronté aujourd'hui. Marqueur day-scopé (0 bloat). */
export function surferRematchAvailableToday(day: string): boolean {
    return !st.defeatedTrainers.includes(`surfer_rematch_${day}`)
}
export function markSurferRematchDone(day: string): void {
    setDailyMarker("surfer_rematch_", `surfer_rematch_${day}`)
}

/** Remplace l'équipe (utilisé pour resynchroniser après un combat : XP/PV/niveaux). */
export function setTeam(team: MonInstance[]) {
    st = { ...st, team }
    emit()
}

/** Remplace équipe ET boîte en une écriture (ex. Ligue Fusion : l'XP des parents peut toucher des Daemons de la boîte). */
export function setTeamAndPc(team: MonInstance[], pc: MonInstance[]) {
    st = { ...st, team, pc }
    emit()
}

/** Ajoute un Daemon capturé (équipe si place, sinon PC). */
export function addCaught(mon: MonInstance, ctx?: { quotaReached?: boolean }): "team" | "pc" {
    const today = new Date().toISOString().slice(0, 10)
    // EV : plafond modulé débloqué DÈS qu'une Ligue a été battue (live post-Ligue OU run 2/3 en cours).
    //   isChampion est remis à false au début de chaque run → on OR avec ngplusUsed/run3Used (permanents).
    //   MODE FUN : le boost s'applique DÈS LE RUN 1 (les funs découvrent, pas de gate post-Ligue). Cf. ensureFunEvCapBoost (rétroactif).
    const leagueEverBeaten = st.isChampion || st.ngplusUsed || st.run3Used || gameMode === "fun"
    const owned: MonInstance = {
        ...mon, owned: true,
        capturedLevel: mon.capturedLevel ?? mon.level,
        capturedAt: mon.capturedAt ?? today,
        // Identité : posée UNE fois (le captureur). currentOwner = origin à la capture.
        originalTrainerId: mon.originalTrainerId ?? (currentPlayerId || undefined),
        currentOwnerId: mon.currentOwnerId ?? (currentPlayerId || undefined),
        traded: mon.traded ?? false,
        // Métadonnées de capture (Pokédex enrichi).
        capturedMapId: mon.capturedMapId ?? (currentMapId || undefined),
        capturedQuotaReached: mon.capturedQuotaReached ?? ctx?.quotaReached,
        evCapBoost: mon.evCapBoost ?? (leagueEverBeaten || undefined),
        evCurveV2: mon.evCurveV2 ?? true, // courbe EV V2 (malus haut niveau) — estampillée À LA CAPTURE → non rétroactif
    }
    if (st.team.length < TEAM_MAX) {
        st = { ...st, team: [...st.team, owned] }
        emit()
        return "team"
    }
    st = { ...st, pc: [...st.pc, healedForPc(owned)] } // capturé mais équipe pleine → arrive SOIGNÉ au PC
    emit()
    return "pc"
}

/** MODE FUN — RÉTROACTIF : marque `evCapBoost=true` sur TOUS les Daemons possédés (équipe + PC) qui ne l'ont pas
 *  encore, pour que leur plafond d'EV soit recalculé (jusqu'à 561 selon gènes parfaits + niveau de capture bas).
 *  On NE touche PAS `evCurveV2` → les anciens Daemons gardent l'absence de malus haut-niveau (plus généreux, « s'ils
 *  le méritent »). No-op hors fun ou si rien à changer. Renvoie true si la save doit être persistée. */
export function ensureFunEvCapBoost(): boolean {
    if (gameMode !== "fun") return false
    const boost = (m: MonInstance) => (m.evCapBoost ? m : { ...m, evCapBoost: true })
    const team = st.team.map(boost)
    const pc = st.pc.map(boost)
    if (team.every((m, i) => m === st.team[i]) && pc.every((m, i) => m === st.pc[i])) return false
    st = { ...st, team, pc }
    emit()
    return true
}

/**
 * ÉCHANGE (RECO 4) : retire le Daemon donné (par uid, équipe OU PC), ajoute le reçu
 * avec nouvel ownership. originalTrainerId préservé (survit aux allers-retours) ;
 * surnom d'origine figé. Renvoie false si le Daemon donné est introuvable (déjà parti).
 * ARTISANE (Sartay, 18/11/2026, D3) — la pièce PART AVEC SON DAEMON : celle du Daemon donné sort de MON sac (échange au
 * casino : elle part chez l'autre ; troc de PNJ — Brocanteur, Dénicheur, Crocavern — : elle est perdue) ; `receivedPiece` =
 * la pièce explicite qui accompagne le Daemon reçu (casino) → une pièce NEUVE dans mon sac, liée à lui, équipée. Un
 * signatureItem dans le JSON reçu n'est jamais cru. Rien ne bouge si l'échange échoue. Compteur à vie inchangé.
 */
export function executeTrade(giveUid: string, receive: MonInstance, receivedPiece?: unknown): boolean {
    const has = st.team.some((m) => m.uid === giveUid) || st.pc.some((m) => m.uid === giveUid)
    if (!has || !receive?.speciesId) return false
    const given = st.team.find((m) => m.uid === giveUid) ?? st.pc.find((m) => m.uid === giveUid)
    const team = st.team.filter((m) => m.uid !== giveUid)
    const pc = st.pc.filter((m) => m.uid !== giveUid)
    // Le Daemon reçu garde l'uid de son ancien dresseur… sauf s'il est déjà pris ici (28/10/2026) : deux Daemons au même uid,
    //   c'était les deux retirés au prochain échange ou relâchement. Jamais de verrou « en vente » venu du vendeur.
    const { tradeState: _ts, tradeListingId: _tl, ...clean } = withoutPieceFields(receive)
    void _ts; void _tl
    const taken = [...team, ...pc].some((m) => m.uid === receive.uid)
    const got0: MonInstance = {
        ...clean,
        uid: taken ? `trade-${receive.speciesId}-${Date.now()}-${++tradeMonSeq}` : receive.uid,
        owned: true,
        currentOwnerId: currentPlayerId || receive.currentOwnerId,
        originalTrainerId: receive.originalTrainerId ?? receive.currentOwnerId,
        traded: true,
        originalNickname: receive.originalNickname ?? receive.nickname,
    }
    // D3 : d'abord la pièce du Daemon PARTI (même uid possible que le reçu), puis celle qui arrive, liée à l'uid rangé ICI.
    const left = withoutDepartedPiece(st, giveUid)
    const rec = withReceivedPiece(left.craftedItems, st.items, got0, receivedPiece)
    const got = rec.mon
    if (team.length < TEAM_MAX) team.push(got)
    else pc.push(got)
    // Haut fait « shiny_trade » : l'échange JOUEUR↔JOUEUR (Casino) compte, qu'on DONNE ou qu'on REÇOIVE un brillant (26/10/2026).
    const shinyTrade = (given?.shiny === true || receive.shiny === true) && !st.defeatedTrainers.includes("ach_trade_shiny")
    st = { ...st, team, pc, craftedItems: rec.craftedItems, craftsUsed: left.craftsUsed, items: rec.items, defeatedTrainers: shinyTrade ? [...st.defeatedTrainers, "ach_trade_shiny"] : st.defeatedTrainers }
    emit()
    return true
}

/** Échange de CT : retire la CT donnée de ownedCts et ajoute la reçue (si pas déjà possédée).
 *  Renvoie false si je ne possède pas la CT offerte (garde-fou anti-triche). */
export function tradeCt(giveCtId: string, receiveCtId: string): boolean {
    const i = st.ownedCts.indexOf(giveCtId)
    if (i < 0) return false
    const owned = [...st.ownedCts]
    owned.splice(i, 1)
    if (receiveCtId && !owned.includes(receiveCtId)) owned.push(receiveCtId)
    st = { ...st, ownedCts: owned }
    emit()
    return true
}

/**
 * ÉVOLUTION PAR ÉCHANGE : si le Daemon reçu (uid) appartient à une espèce qui évolue
 * par TRADE, l'évolue sur-le-champ (immuable). Renvoie le résultat (pour le toast/anim).
 */
export function applyTradeEvolution(uid: string): EvolutionResult | null {
    const inTeam = st.team.findIndex((m) => m.uid === uid)
    const where: "team" | "pc" = inTeam >= 0 ? "team" : "pc"
    const idx = inTeam >= 0 ? inTeam : st.pc.findIndex((m) => m.uid === uid)
    if (idx < 0) return null
    const src = (where === "team" ? st.team : st.pc)[idx]
    const toId = tradeEvolutionTarget(src)
    if (!toId) return null
    const clone: MonInstance = { ...src, moves: src.moves.map((m) => ({ ...m })), pendingMoves: src.pendingMoves ? [...src.pendingMoves] : undefined }
    const res = applyEvolution(clone, toId)
    if (!res) return null
    const list = [...(where === "team" ? st.team : st.pc)]
    list[idx] = clone
    st = where === "team" ? { ...st, team: list } : { ...st, pc: list }
    recordEvo3IfFinal(toId) // hauts faits « evolve » + « 6 Daemons au stade final » : l'évolution PAR ÉCHANGE compte aussi (26/10/2026)
    emit()
    return res
}

/**
 * PIERRE GÉKROC (Part B) : fait évoluer un PANTHÉON (uid) vers la panthère du TYPE choisi.
 * Consomme la Pierre. Renvoie le résultat (toast/anim) ou null si invalide (pas de pierre, pas
 * un Panthéon, cible inconnue). La nouvelle panthère entre au Pokédex.
 */
export function evolvePantheonWithStone(uid: string, targetSpeciesId: string): EvolutionResult | null {
    if ((st.items[GEKROC_STONE_ITEM] ?? 0) <= 0) return null
    if (!PANTHEON_STONE_EVOS.some((e) => e.speciesId === targetSpeciesId)) return null
    // SCEAU DU NÉMÉSIS (vœu du génie perdu) : « plus JAMAIS » vaut aussi pour la Pierre — une panthère scellée
    //   ne peut plus être obtenue par évolution. Cf. nemesisRewardBlockedMarker (posé à la défaite, battleStore).
    if (st.defeatedTrainers.includes(nemesisRewardBlockedMarker(targetSpeciesId))) return null
    const inTeam = st.team.findIndex((m) => m.uid === uid)
    const where: "team" | "pc" = inTeam >= 0 ? "team" : "pc"
    const idx = inTeam >= 0 ? inTeam : st.pc.findIndex((m) => m.uid === uid)
    if (idx < 0) return null
    const src = (where === "team" ? st.team : st.pc)[idx]
    if (src.speciesId !== PANTHEON_BASE_ID) return null
    const clone: MonInstance = { ...src, moves: src.moves.map((m) => ({ ...m })), pendingMoves: src.pendingMoves ? [...src.pendingMoves] : undefined }
    const fromSp = getSpecies(src.speciesId)
    const hpBefore = fromSp ? fullStats(src, fromSp).hp : src.currentHp
    const res = applyEvolution(clone, targetSpeciesId)
    if (!res) return null
    // Crédite le delta de PV MAX (la panthère a + de PV que Panthéon) → pas de déficit injustifié.
    const toSp = getSpecies(targetSpeciesId)
    if (toSp) { const hpAfter = fullStats(clone, toSp).hp; clone.currentHp = Math.min(hpAfter, clone.currentHp + Math.max(0, hpAfter - hpBefore)) }
    const list = [...(where === "team" ? st.team : st.pc)]
    list[idx] = clone
    const items = { ...st.items, [GEKROC_STONE_ITEM]: (st.items[GEKROC_STONE_ITEM] ?? 0) - 1 }
    st = where === "team" ? { ...st, team: list, items } : { ...st, pc: list, items }
    markCaught(targetSpeciesId); markCaughtThisRun(targetSpeciesId) // la panthère entre au Pokédex (+ « ce run »)
    emit()
    return res
}

/**
 * NOYAU DE MÉTAL (Prof CHEN, run 3) : fait évoluer un MAGMATOR (uid) en MAGNETOR (Feu/Métal, forteresse).
 * Consomme l'objet MAGNETOR_EVO_ITEM. Renvoie le résultat (toast/anim) ou null si invalide (pas d'objet,
 * pas un Magmator, uid introuvable). Magnetor entre au Pokédex. Même patron que la Pierre Gékroc.
 */
export function evolveMagmatorWithChen(uid: string): EvolutionResult | null {
    if ((st.items[MAGNETOR_EVO_ITEM] ?? 0) <= 0) return null
    const inTeam = st.team.findIndex((m) => m.uid === uid)
    const where: "team" | "pc" = inTeam >= 0 ? "team" : "pc"
    const idx = inTeam >= 0 ? inTeam : st.pc.findIndex((m) => m.uid === uid)
    if (idx < 0) return null
    const src = (where === "team" ? st.team : st.pc)[idx]
    if (src.speciesId !== "magmator") return null
    if (src.level < 50) return null // Sartay : l'évo Magmator→Magnetor n'est possible qu'à partir du NIVEAU 50
    const clone: MonInstance = { ...src, moves: src.moves.map((m) => ({ ...m })), pendingMoves: src.pendingMoves ? [...src.pendingMoves] : undefined }
    const fromSp = getSpecies(src.speciesId)
    const hpBefore = fromSp ? fullStats(src, fromSp).hp : src.currentHp
    const res = applyEvolution(clone, "magnetor")
    if (!res) return null
    // Crédite le delta de PV MAX (Magnetor a + de PV que Magmator) → pas de déficit injustifié.
    const toSp = getSpecies("magnetor")
    if (toSp) { const hpAfter = fullStats(clone, toSp).hp; clone.currentHp = Math.min(hpAfter, clone.currentHp + Math.max(0, hpAfter - hpBefore)) }
    const list = [...(where === "team" ? st.team : st.pc)]
    list[idx] = clone
    const items = { ...st.items, [MAGNETOR_EVO_ITEM]: (st.items[MAGNETOR_EVO_ITEM] ?? 0) - 1 } // Noyau consommé
    st = where === "team" ? { ...st, team: list, items } : { ...st, pc: list, items }
    markCaught("magnetor"); markCaughtThisRun("magnetor") // Magnetor entre au Pokédex (+ « ce run »)
    recordEvo3IfFinal("magnetor") // hauts faits « evolve » + « 6 Daemons au stade final » : l'évolution chez CHEN compte aussi (26/10/2026)
    emit()
    return res
}

/**
 * ÉVOLUTION PAR OBJET (GÉNÉRIQUE) : fait évoluer le Daemon `uid` SI son espèce déclare une évolution
 * `{ kind: "ITEM", itemId }` correspondant à `itemId` ET que le joueur possède l'objet (consommé à l'évolution).
 * Renvoie le résultat (toast/anim) ou null si invalide. Ex. Basaltor + Noyau de Métal → Sidérobloc. Même patron
 * que la Pierre Gékroc / le Noyau de Magmator, mais piloté par la DATA (evolution.method) → réutilisable.
 */
export function evolveWithItem(uid: string, itemId: string): EvolutionResult | null {
    if ((st.items[itemId] ?? 0) <= 0) return null
    const inTeam = st.team.findIndex((m) => m.uid === uid)
    const where: "team" | "pc" = inTeam >= 0 ? "team" : "pc"
    const idx = inTeam >= 0 ? inTeam : st.pc.findIndex((m) => m.uid === uid)
    if (idx < 0) return null
    const src = (where === "team" ? st.team : st.pc)[idx]
    const sp = getSpecies(src.speciesId)
    const evo = sp?.evolution
    if (!evo || evo.method.kind !== "ITEM" || evo.method.itemId !== itemId) return null // l'espèce n'évolue pas avec CET objet
    const clone: MonInstance = { ...src, moves: src.moves.map((m) => ({ ...m })), pendingMoves: src.pendingMoves ? [...src.pendingMoves] : undefined }
    const hpBefore = sp ? fullStats(src, sp).hp : src.currentHp
    const res = applyEvolution(clone, evo.toId)
    if (!res) return null
    const toSp = getSpecies(evo.toId)
    if (toSp) { const hpAfter = fullStats(clone, toSp).hp; clone.currentHp = Math.min(hpAfter, clone.currentHp + Math.max(0, hpAfter - hpBefore)) }
    const list = [...(where === "team" ? st.team : st.pc)]
    list[idx] = clone
    const items = { ...st.items, [itemId]: (st.items[itemId] ?? 0) - 1 } // objet consommé
    st = where === "team" ? { ...st, team: list, items } : { ...st, pc: list, items }
    markCaught(evo.toId); markCaughtThisRun(evo.toId)
    emit()
    return res
}

export function addItem(itemId: string, qty = 1) {
    st = { ...st, items: { ...st.items, [itemId]: (st.items[itemId] ?? 0) + qty } }
    emit()
}

/** Consomme 1 objet (ex. une Ball). Renvoie false si le joueur n'en a pas. */
export function consumeItem(itemId: string): boolean {
    if ((st.items[itemId] ?? 0) <= 0) return false
    st = { ...st, items: { ...st.items, [itemId]: st.items[itemId] - 1 } }
    emit()
    return true
}

/** Solde de reps disponible (pool stocké, déjà plafonné). */
export function walletBalance(): number {
    return st.reps
}

/** VŒU DU GÉNIE — verrou Ball actif tant qu'il reste des ⚡ à dépenser. */
export function isBallLocked(): boolean { return st.ballLockRemaining > 0 }
/** Décompte les ⚡ dépensées vers le vœu « Balls verrouillées » (se lève à 0). À appeler à CHAQUE sortie de reps. */
export function trackBallLockSpend(n: number) {
    if (st.ballLockRemaining > 0 && n > 0) st = { ...st, ballLockRemaining: Math.max(0, st.ballLockRemaining - Math.floor(n)) }
}

// ════════════ VŒU DU GÉNIE — CAP CASINO (mise ≤ 250 ⚡ + 250 ⚡/jour) ════════════
// Actif si le marqueur `casino_restricted` est posé (effet génie « casino_cap »). `casinoSpentToday` se reset
// chaque jour (creditDailyReps). Enforcement CLIENT (le casino jaune est client-authoritative) : chaque jeu vérifie
// casinoBetAllowed(mise) avant de miser, et recordCasinoSpend(mise) une fois la mise engagée.
export const CASINO_RESTRICTED_MARKER = "casino_restricted"
/** Plafond casino LEVÉ (casino_uncap, 15/10/2026). Posé à la levée : une fusion de fin de run ne ré-impose plus le plafond venu
 *  d'un autre monde (28/10/2026 — avant, une levée reçue au run 2 sautait à la fusion). Un nouveau casino_cap l'efface. */
export const CASINO_UNCAPPED_MARKER = "casino_uncapped"
// MALÉDICTION ASSOUPLIE (Sartay, 25/08/2026) : le « banni du casino » (ex-vœu de Jacanon) peut désormais miser
//   jusqu'à 250 ⚡/JOUR — mise unique ≤ 250, total quotidien ≤ 250 (reset via creditDailyReps). Remplace l'ancien
//   régime dur (10/mise + plafond progressif 50→1000) par un plafond FLAT, INDÉPENDANT de l'historique de la save
//   → Jacanon retrouve ses 250/jour immédiatement, quel que soit son ancien casinoCapToday (champ conservé mais inutilisé).
export const CASINO_DAILY_CAP = 250
export const CASINO_VOW_MAX_BET = 250
/** Plafond de mise QUOTIDIEN d'un joueur restreint (flat 250 ⚡/jour). Infini si non restreint. */
export function casinoDailyCap(): number {
    return isCasinoRestricted() ? CASINO_DAILY_CAP : Infinity
}
// VŒU « ABONDANCE MAUDITE » (Jacanon) : marqueur d'activité (defeatedTrainers) + durée 1 semaine + plafond de
//   Daemons rendus désobéissants à la fin. Le compteur d'objets gratuits pris = le nb de Daemons touchés (max 7).
export const ABUNDANCE_CURSE_MARKER = "abundance_curse_active"
export const ABUNDANCE_CURSE_MS = 7 * 24 * 3600 * 1000
export const ABUNDANCE_MAX_DISOBEY = 7
const todayStr = () => new Date().toISOString().slice(0, 10)
export function isCasinoRestricted(): boolean { return st.defeatedTrainers.includes(CASINO_RESTRICTED_MARKER) }
/** Mise autorisée ? (cap génie). Ne débite RIEN. `ok:true` si non restreint. */
export function casinoBetAllowed(bet: number): { ok: boolean; reason?: string } {
    if (!isCasinoRestricted()) return { ok: true }
    const b = Math.max(0, Math.floor(bet))
    if (b > CASINO_VOW_MAX_BET) return { ok: false, reason: `Vœu du génie : ta mise est plafonnée à ${CASINO_VOW_MAX_BET} ⚡.` }
    const cap = casinoDailyCap()
    if (st.casinoSpentToday + b > cap) return { ok: false, reason: `Vœu du génie : plafond de ${cap} ⚡/jour au casino atteint. Reviens demain.` }
    return { ok: true }
}
/** Reste misable au casino aujourd'hui (pour borner les curseurs de mise). Infini si non restreint. */
export function casinoRemainingToday(): number {
    return isCasinoRestricted() ? Math.max(0, casinoDailyCap() - st.casinoSpentToday) : Infinity
}
/** Enregistre une mise casino DÉPENSÉE (compteur 200/jour). No-op si non restreint. */
export function recordCasinoSpend(bet: number): void {
    if (!isCasinoRestricted()) return
    st = { ...st, casinoSpentToday: st.casinoSpentToday + Math.max(0, Math.floor(bet)) }
    emit()
}
/** Dépense une MISE au casino : refuse si le cap génie est dépassé, sinon débite (spendReps) + enregistre.
 *  Pour les jeux CLIENT (blackjack / poker buy-in / roulette solo). Renvoie {ok:false, reason} si refusé. */
export function spendCasinoBet(bet: number): { ok: boolean; reason?: string } {
    const b = Math.max(0, Math.floor(bet))
    const allowed = casinoBetAllowed(b)
    if (!allowed.ok) return allowed
    if (!spendReps(b)) return { ok: false, reason: "Pas assez d'énergie." }
    recordCasinoSpend(b)
    return { ok: true }
}

/** VŒU DU GÉNIE — effet MACHINE d'un vœu (posé EN BASE par le créateur avec conditionN, appliqué AUTOMATIQUEMENT
 *  à l'acceptation → plus d'aller-retour ni de redéploiement pour un type déjà géré). */
export interface GenieEffect { kind: string; amount?: number; id?: string; qty?: number; level?: number; hard?: boolean; hours?: number; captures?: number; shiny?: boolean; uid?: string; moves?: string[] }
/** VŒU DU GÉNIE — retire `levels` niveaux EFFECTIFS à un Daemon (cherché dans l'équipe puis dans le PC), désigné par
 *  son `speciesId`. Plancher au niveau 1. L'espèce n'est PAS touchée : un Divinpâte ramené sous son palier reste un
 *  Divinpâte (pas de dé-évolution). Les PV courants sont re-clampés au nouveau max. Renvoie false si la cible est
 *  introuvable → le vœu n'est pas marqué appliqué, l'effet sera retenté au prochain login (le joueur a pu la ranger). */
function applyLevelDrain(speciesId: string | undefined, levels: number): boolean {
    if (!speciesId) return false
    let inTeam = true
    let idx = st.team.findIndex((m) => m.speciesId === speciesId)
    if (idx < 0) { idx = st.pc.findIndex((m) => m.speciesId === speciesId); inTeam = false }
    if (idx < 0) return false
    const arr = (inTeam ? st.team : st.pc).slice()
    const orig = arr[idx]
    const sp = getSpecies(orig.speciesId)
    const effLevel = Math.max(orig.level, levelFromExp(orig.exp, orig.speciesId))
    const target = Math.max(1, effLevel - levels)
    if (target >= effLevel) return true                                     // déjà au plancher → rien à retirer
    const mon: MonInstance = {
        ...orig, ivs: { ...orig.ivs }, moves: orig.moves.map((s) => ({ ...s })),
        pendingMoves: orig.pendingMoves ? [...orig.pendingMoves] : undefined,
        level: target, exp: expForLevel(target, orig.speciesId),
    }
    if (sp) mon.currentHp = Math.max(1, Math.min(mon.currentHp, fullStats(mon, sp).hp))
    arr[idx] = mon
    st = inTeam ? { ...st, team: arr } : { ...st, pc: arr }
    return true
}
/** Applique UN effet atomique. Renvoie true si le type est RECONNU (→ marquable). Type inconnu → false : le vœu n'est
 *  PAS marqué appliqué, donc un déploiement futur qui ajoute le `case` l'appliquera au prochain login (zéro perte). */
function runGenieEffect(e: GenieEffect): boolean {
    const amt = Math.floor(e.amount ?? 0)
    switch (e.kind) {
        case "energy": grantBonusEnergyUncapped(Math.max(0, amt)); return true                              // don d'⚡ hors plafond
        case "ball_lock": st = { ...st, ballLockRemaining: Math.max(0, amt) }; return true                  // arme le verrou Ball
        case "item": if (e.id) addItem(e.id, Math.max(1, Math.floor(e.qty ?? 1))); return true             // cadeau d'objet
        case "cap": st = { ...st, repsCap: Math.max(0, st.repsCap + amt) }; return true                     // ajuste le plafond (+/-)
        case "energy_drain": st = { ...st, reps: Math.max(0, st.reps - Math.max(0, amt)) }; return true     // malus d'⚡
        case "level_drain": return applyLevelDrain(e.id, Math.max(1, amt))                                  // le Daemon `id` recrache N niveaux
        case "luxe_pasta_batch": grantLuxePastaBatch(Math.max(1, amt || 6)); return true                     // N Pâtes de Luxe + file garantie (1 parfait/1 shiny/1 min/reste 50-50)
        case "bertie_crochue_batch": grantBertieCrochueBatch(Math.max(1, amt || 3)); return true             // N Pâtes de Bertie Crochue + file garantie (~1/3 mauvaises ; n=3 → 2 bonnes + 1 mauvaise)
        case "force_encounter": if (e.id) {
            // Si un vœu écrase une rencontre GALIJAH en attente, on RE-ARME Galijah (sinon sa chasse serait perdue).
            const clobbersGalijah = st.forcedEncounter?.includes('"galijah"') && !st.defeatedTrainers.includes(GALIJAH_ARMED_MARKER)
            st = { ...st, forcedEncounter: JSON.stringify({ speciesId: e.id, level: Math.max(1, Math.min(100, Math.floor(e.level ?? 50))), hard: !!e.hard }), defeatedTrainers: clobbersGalijah ? [...st.defeatedTrainers, GALIJAH_ARMED_MARKER] : st.defeatedTrainers }
        }; return true // rencontre imposée
        case "nemesis_challenge": {
            // (RE-)ARME le défi némésis. REVANCHE : on efface l'essai précédent (DONE), les scellés (_blocked, EXCLUSIFS
            //   à la némésis) et l'acompte déjà versé → le PNJ réapparaît et le combat se rejoue À NEUF. 1er arme = simple ajout.
            const kept = st.defeatedTrainers.filter((m) => m !== NEMESIS_DONE_MARKER && !m.endsWith("_blocked") && !m.startsWith("nemesis_acompte_"))
            // La revanche lève les sceaux du COMPTE (registre vidé) : aucun monde ne les remettra (avant le 28/10/2026, levés ici
            //   seulement, ils pouvaient revenir d'un autre monde).
            st = { ...st, defeatedTrainers: kept.includes(NEMESIS_ARMED_MARKER) ? kept : [...kept, NEMESIS_ARMED_MARKER], nemesisSeals: [] }
            return true
        }
        case "league_level_boost": if (!st.defeatedTrainers.includes(LEAGUE_PLUS3_MARKER)) st = { ...st, defeatedTrainers: [...st.defeatedTrainers, LEAGUE_PLUS3_MARKER] }; return true // Ligue de Fusion +3 niveaux (le montant est appliqué côté Ligue)
        case "casino_cap": if (!st.defeatedTrainers.includes(CASINO_RESTRICTED_MARKER)) st = { ...st, defeatedTrainers: [...st.defeatedTrainers.filter((m) => m !== CASINO_UNCAPPED_MARKER), CASINO_RESTRICTED_MARKER] }; return true // cap casino : mise ≤ 250 + plafond 250/jour, enforcé par les jeux
        case "abundance_curse": if (!st.defeatedTrainers.includes(ABUNDANCE_CURSE_MARKER)) st = { ...st, defeatedTrainers: [...st.defeatedTrainers, ABUNDANCE_CURSE_MARKER], curseAbundanceStart: Date.now(), curseFreeItemsTaken: 0, curseFreeItemDate: "" }; return true // 1 sem : objet gratuit 1/j + achat coupé + attaques ×10 ; fin → N Daemons désobéissants
        case "ace_daily_cap": if (!st.defeatedTrainers.includes(ACE_DAILY_CAP_MARKER)) st = { ...st, defeatedTrainers: [...st.defeatedTrainers, ACE_DAILY_CAP_MARKER] }; return true // vœu « ACE 7×/jour » (Rob) : lève le plafond quotidien à 7 victoires
        case "attack_cost_extended": if (!st.defeatedTrainers.includes(ATTACK_COST_EXTENDED_MARKER)) st = { ...st, defeatedTrainers: [...st.defeatedTrainers, ATTACK_COST_EXTENDED_MARKER] }; return true // vœu « jauge pleine » (Laura) : coûts jusqu'au niv 80, plafond 13
        case "dex_wish_days": st = { ...st, dexWish: freshDexWish(amt || DEX_WISH_DEFAULT_CHARGES) }; return true // voeu « je choisis le numero » (Guillaume) : N journees sur commande
        case "casino_uncap": st = { ...st, defeatedTrainers: [...st.defeatedTrainers.filter((m) => m !== CASINO_RESTRICTED_MARKER && m !== CASINO_UNCAPPED_MARKER), CASINO_UNCAPPED_MARKER] }; return true // lève le plafond casino (ex-vœu de Jacanon, décision Sartay 15/10/2026)
        case "shop_surtax": st = { ...st, shopSurtax: freshShopSurtax(Date.now(), e.amount, e.hours) }; return true // 🧾 contrôle fiscal : prix de la boutique × amount pendant hours (Jacanon, 20/10/2026)
        case "shiny_frenzy": st = { ...st, shinyFrenzy: freshShinyFrenzy(Date.now(), e.hours ?? SHINY_FRENZY_DEFAULT_HOURS, e.captures ?? SHINY_FRENZY_DEFAULT_CAPTURES) }; return true // ✨ anniversaire Jacanon : 50 % de shiny 24 h, jusqu'à N captures
        case "ephemeral_shiny_days": st = { ...st, shinyWish: freshShinyWish(amt || SHINY_WISH_DEFAULT_CHARGES) }; return true // vœu « + de shiny » (Task1) : N jours de chance, shiny éphémères
        case "ev_reset_charges": st = { ...st, evResetCharges: Math.max(0, amt) }; return true                // vœu « remettre mes EV à 0 » (Zyran) : N prochains K.O. → reset au lieu de gain
        case "set_moves": { // RESTITUTION des ATTAQUES d'un Daemon précis (28/10/2026 : le Magnetor rendu à DaKumba était neuf, sans les
            //   siennes) : `uid` (+ `id` = espèce attendue), `moves` = 1 à 4 ids d'attaques connues, PP pleins. Rien d'autre ne change.
            const ids = (e.moves ?? []).filter((id) => typeof id === "string" && !!getMove(id)).slice(0, 4)
            if (!e.uid || !ids.length || !movesTargetPresent(e)) return false
            const moves = ids.map((id) => { const pp = getMove(id)?.pp ?? 5; return { moveId: id, pp, ppMax: pp } })
            const fix = (m: MonInstance): MonInstance => (m.uid === e.uid && (!e.id || m.speciesId === e.id) ? { ...m, moves, pendingMoves: undefined } : m)
            st = { ...st, team: st.team.map(fix), pc: st.pc.map(fix) }
            return true
        }
        case "saiyan_points": { // RESTITUTION des POINTS SAIYAN d'un Daemon précis (29/10/2026 : le Magnetor rendu à DaKumba était neuf,
            //   sans les points de ses 55 niveaux) : `uid` (+ `id` = espèce attendue), `amount` points À RÉPARTIR ajoutés. Rien d'autre ne change.
            if (!e.uid || amt <= 0 || !movesTargetPresent(e)) return false
            const fix = (m: MonInstance): MonInstance => (m.uid === e.uid && (!e.id || m.speciesId === e.id) ? { ...m, statPoints: (m.statPoints ?? 0) + amt } : m)
            st = { ...st, team: st.team.map(fix), pc: st.pc.map(fix) }
            return true
        }
        case "give_mon": { // DON / RESTITUTION d'un Daemon (28/10/2026 : Daemons perdus à la sortie d'un rejeu) : un Daemon NEUF
            //   à ton nom (`id` = espèce, `level`, `shiny` → IV parfaits), en équipe s'il reste de la place, sinon au PC.
            if (!e.id || !getSpecies(e.id)) return false
            const lvl = Math.max(1, Math.min(100, Math.floor(e.level ?? 5)))
            addCaught(createMonInstance(e.id, lvl, { owned: true, shiny: !!e.shiny }))
            markCaught(e.id)
            return true
        }
        case "guaranteed_captures": setGenieCatchCharges(Math.max(0, amt)); return true                       // vœu « 5 Balls qui ne ratent jamais » (Kingme, 26/10/2026) : N prochains lancers garantis
        case "wild_heal": if (!st.defeatedTrainers.includes(WILD_HEAL_MARKER)) st = { ...st, defeatedTrainers: [...st.defeatedTrainers, WILD_HEAL_MARKER] }; return true // vœu de Gass (27/10/2026) : soin après chaque combat SAUVAGE gagné
        case "minitel_unlock": if (!st.defeatedTrainers.includes(MINITEL_UNLOCK_MARKER)) st = { ...st, defeatedTrainers: [...st.defeatedTrainers, MINITEL_UNLOCK_MARKER] }; return true // vœu « équipe de 7 » (Task1) : débloque l'appel MINITEL (renfort 7e à la chute du dernier)
        case "ukognofy_retry": { // RENDRE des tentatives d'UKOGNOFY (12/11/2026 : Kingme en avait brûlé une sans Fusio-Ball, avant que la
            //   chambre n'exige la Ligue de Fusion) : retire les `amount` (défaut 1) DERNIERS marqueurs d'échec du monde actif. Aucun
            //   échec à rendre → rien ne change (lot appliqué quand même : il n'y avait rien à rendre).
            const fails = st.defeatedTrainers.filter((m) => /^ukognofy_fail_\d+$/.test(m)).sort().reverse().slice(0, Math.max(1, amt || 1))
            if (fails.length) st = { ...st, defeatedTrainers: st.defeatedTrainers.filter((m) => !fails.includes(m)) }
            return true
        }
        default: return false                                                                              // type non géré → non appliqué
    }
}
// ═══════ VŒU « SHINY ÉPHÉMÈRES » (Task1) — accesseurs, la règle vit dans data/ephemeralShiny ═══════
/** BOÎTE AUX LETTRES du pop shiny : gameStore y dépose le message du génie au moment du pop, battleStore le lit
 *  en ouvrant le combat. Vit ICI (et pas dans gameStore) parce que battleStore ne peut pas importer gameStore
 *  sans créer un cycle — playerStore, lui, est importé des deux côtés. */
let pendingShinyPopMessage: string | null = null
export function setShinyPopMessage(m: string): void { pendingShinyPopMessage = m }
export function consumeShinyPopMessage(): string | null { const m = pendingShinyPopMessage; pendingShinyPopMessage = null; return m }

// ═══════ VŒU « JAUGE PLEINE » (Laura) — la contrepartie : des coups plus chers en fin de partie ═══════
/** Marqueur du vœu : la courbe de coût des attaques monte jusqu'au niveau 80 (plafond 13) au lieu de 60/10. */
export const ATTACK_COST_EXTENDED_MARKER = "attack_cost_extended"
/** Ce joueur paie-t-il ses attaques sur la courbe ÉTENDUE ? (vœu one-shot, marqueur dans la save) */
export function isAttackCostExtended(): boolean { return st.defeatedTrainers.includes(ATTACK_COST_EXTENDED_MARKER) }

// ═══════ ✨ FRÉNÉSIE SHINY (anniversaire Jacanon) — accesseurs ; la règle vit dans data/shinyFrenzy ═══════
export function getShinyFrenzy(): ShinyFrenzyState | undefined { return st.shinyFrenzy }
// ═══════ 🧾 CONTRÔLE FISCAL (surtaxe boutique personnelle) — accesseurs ; la règle vit dans data/shopSurtax ═══════
export function getShopSurtax(): ShopSurtaxState | undefined { return st.shopSurtax }
/** Multiplicateur de prix en vigueur (1 = aucun). */
export function shopSurtaxFactor(now = Date.now()): number { return shopSurtaxMult(st.shopSurtax, now) }
/** Prix boutique surtaxé si un contrôle fiscal est en cours. */
export function surtaxShopPrice(price: number, now = Date.now()): number { return surtaxedPrice(price, st.shopSurtax, now) }
/** Un shiny vient d'être CAPTURÉ : décompte une des captures de la fête. null si aucune frénésie active. */
export function recordShinyFrenzyCapture(): { left: number; done: boolean } | null {
    const cur = st.shinyFrenzy
    if (!cur) return null
    const r = onShinyCaptured(cur, Date.now())
    if (r.state === cur) return null // fenêtre close : la fête était déjà finie, rien à décompter
    st = { ...st, shinyFrenzy: r.done ? undefined : r.state } // à 0 capture restante, on ne traîne plus l'état
    emit()
    return { left: r.left, done: r.done }
}

// ═══════ VŒU « JE CHOISIS LE NUMÉRO » (Guillaume) — accesseurs ; la règle vit dans data/dexWish ═══════
export function getDexWish(): DexWishState | undefined { return st.dexWish }
/** 🐈‍⬛ GALIJAH quotidien (≥200 espèces) — état du jour (tirage, pops, apparu). */
export function getGalijahDaily(): GalijahDailyState | undefined { return st.galijahDaily }
export function setGalijahDaily(next: GalijahDailyState | undefined) { st = { ...st, galijahDaily: next }; emit() }
export function setDexWish(next: DexWishState | undefined): void {
    // ⚠️ On garde l'état tant qu'une ANNONCE est en attente, même à 0 charge : la 7e annonce vide les charges,
    //   et la jeter ici perdrait le Daemon promis pour ce jour-là.
    st = { ...st, dexWish: next && (next.charges > 0 || !!next.speciesId) ? next : undefined }
    emit()
}

export function getShinyWish(): ShinyWishState | undefined { return st.shinyWish }
export function setShinyWish(next: ShinyWishState | undefined): void {
    st = { ...st, shinyWish: next && next.charges > 0 ? next : undefined }
    emit()
}

// ═══════ VŒU « REMISE À ZÉRO DES EV » (Zyran) ═══════
// Le vœu demandait de pouvoir remettre les EV à zéro. La contrepartie posée par Sartay : on ne choisit PAS
// qui. Les N prochains K.O. portés par ses Daemons remettent à zéro CELUI QUI FRAPPE, au lieu de le faire
// progresser — et une charge part même si le Daemon était déjà vierge. Il faut donc viser avec son équipe,
// et accepter d'en gâcher sur des Daemons qu'on ne voulait pas toucher.

/** Charges restantes (0 = vœu inactif ou épuisé). Lu à la création de chaque combat. */
export function getEvResetCharges(): number { return Math.max(0, st.evResetCharges ?? 0) }

/** Débite les charges RÉELLEMENT consommées pendant un combat. Appelé à la fin, en même temps que l'équipe
 *  est réécrite — donc un combat abandonné ne consomme rien, exactement comme les EV gagnés qui ne sont
 *  écrits qu'à ce moment-là. Borné : jamais sous zéro, no-op si rien n'a été consommé. */
export function consumeEvResetCharges(n: number): void {
    const used = Math.max(0, Math.floor(n))
    if (used === 0 || !st.evResetCharges) return
    const left = Math.max(0, st.evResetCharges - used)
    st = { ...st, evResetCharges: left || undefined }
    emit()
}

/** VŒU DU GÉNIE — consomme la rencontre forcée (appelé par le moteur quand elle se produit : one-shot). */
export function clearForcedEncounter() { if (st.forcedEncounter) { st = { ...st, forcedEncounter: undefined }; emit() } }

/** LIGUE DE FUSION — persiste l'usure du gauntlet (JSON) pour reprendre au reload ; null = efface. */
export function setFusionLeagueCarry(json: string | null) { st = { ...st, fusionLeagueCarry: json ?? undefined }; emit() }
export function clearFusionLeagueCarry() { if (st.fusionLeagueCarry) { st = { ...st, fusionLeagueCarry: undefined }; emit() } }
/** Applique les effets des vœux ACCEPTÉS pas encore appliqués (1 marker save par vœu → IDEMPOTENT). Appliqué en
 *  LIVE **et en NG+** (run 2) ; SEUL le run 3 est différé (l'énergie y a une source unique → les dons d'⚡ no-op,
 *  auto-retry au retour). Renvoie true si l'état a changé (→ l'appelant persiste). */
/** 🧞 EFFETS EXTERNES — le canal GÉNÉRIQUE (FrontierProfile.pendingEffects) : applique un tableau de GenieEffect
 *  déposé par le créateur, sans passer par un slot de vœu. Renvoie true seulement si TOUS les effets sont reconnus :
 *  un effet inconnu (build antérieur) laisse le lot NON acquitté côté serveur → retenté après déploiement, sans rien
 *  appliquer. Un lot déjà appliqué (empreinte au registre des vœux payés) n'est jamais réappliqué : true, pour être
 *  ré-acquitté. Jamais en run 3 ni en bulle de rejeu (l'appelant). */
export function applyExternalEffects(raw: string): boolean {
    // DÉJÀ APPLIQUÉ (registre des vœux payés) : l'acquittement s'est perdu, ou la page s'est chargée deux fois → on ré-acquitte
    //   sans rien reverser. Avant le 28/10/2026, le lot entier était réappliqué : énergie et objets en double, charges ré-armées.
    const mark = genieExtMarker(raw)
    if (isGeniePaid(mark)) return true
    let effects: GenieEffect[]
    try { const parsed = JSON.parse(raw); effects = Array.isArray(parsed) ? parsed : [parsed] } catch { return false }
    if (!effects.length) return false
    // TOUT OU RIEN (28/10/2026) : un lot qui contient un effet INCONNU de ce build n'applique RIEN — il reste en attente et
    //   passe en entier après le déploiement. Avant, les effets connus passaient, le lot n'était pas acquitté… et ils étaient
    //   reversés à CHAQUE chargement. Tous connus → tout est appliqué et le lot est acquitté (un effet sans prise, ex. Daemon
    //   introuvable, ne le bloque plus en boucle).
    if (!effects.every((e) => !!e && typeof e.kind === "string" && isKnownGenieEffectKind(e.kind))) return false
    if (missingDrainTarget(effects)) return false // contrepartie sans sa cible dans ce monde : le lot attend (avant : acquitté, perdue)
    if (missingMovesTarget(effects)) return false // attaques ou points Saiyan à rendre à un Daemon absent de ce monde : le lot attend
    for (const e of effects) runGenieEffect(e)
    st = { ...st, geniePaid: withGeniePaid(mark) }
    emit()
    return true
}

/** Effets de vœu autorisés PENDANT le run 3 (ne touchent ni l'énergie, ni le sac, ni les stats — le concours reste scellé). */
export const GENIE_RUN3_ALLOWED_KINDS: ReadonlySet<string> = new Set(["guaranteed_captures"])
export type GenieWishRow = {
    accepted1?: boolean | null; accepted2?: boolean | null; accepted3?: boolean | null
    effect1?: string | null; effect2?: string | null; effect3?: string | null
    condition1?: string | null; condition2?: string | null; condition3?: string | null
    round?: number | null // TOUR de vœux (0 = les 3 premiers) → marqueurs genieFxMarker
    history?: string | null // TOURS ARCHIVÉS (JSON [{ round, acceptedN, effectN… }]) → leurs effets PERMANENTS seulement
}
/** Dernière ligne de vœux reçue (chargement, lampe) : reapplyGenieWishes() s'en sert pour poser les perks permanents d'un
 *  monde NEUF dès sa création — avant, ils manquaient jusqu'au rechargement suivant (run 2, rejeu, nouveau profil…). */
let lastGenieRow: GenieWishRow | null = null
/** Repose les vœux de la dernière ligne connue dans le monde actif (perks permanents seulement : tout le reste est déjà payé). */
//   PERKS SEULEMENT : un vœu pas encore versé attend le prochain chargement, où il est versé ET annoncé (versé ici, en cours
//   de session, son annonce du génie ne serait jamais affichée).
export function reapplyGenieWishes(): boolean { return lastGenieRow ? applyAcceptedGenieWishEffects(lastGenieRow, { perksOnly: true }) : false }
/** La cible d'un level_drain (speciesId) est-elle dans l'équipe ou le PC du monde actif ? Sinon le vœu ou le lot ATTEND :
 *  versé sans elle, sa contrepartie serait perdue (même recherche qu'applyLevelDrain). */
function levelDrainTargetPresent(id: string | undefined): boolean { return !!id && (st.team.some((m) => m.speciesId === id) || st.pc.some((m) => m.speciesId === id)) }
const missingDrainTarget = (effects: GenieEffect[]): boolean => effects.some((e) => e.kind === "level_drain" && !levelDrainTargetPresent(e.id))
/** La cible d'un set_moves ou d'un saiyan_points (uid, et espèce si donnée) est-elle dans l'équipe ou le PC du monde actif ? Sinon
 *  le lot ATTEND : un Daemon resté dans un autre monde (ou une bulle de rejeu ouverte) ne doit pas perdre sa restitution. */
function movesTargetPresent(e: GenieEffect): boolean { return !!e.uid && [...st.team, ...st.pc].some((m) => m.uid === e.uid && (!e.id || m.speciesId === e.id)) }
const missingMovesTarget = (effects: GenieEffect[]): boolean => effects.some((e) => (e.kind === "set_moves" || e.kind === "saiyan_points") && !movesTargetPresent(e))
export function applyAcceptedGenieWishEffects(row: GenieWishRow | null | undefined, opts?: { perksOnly?: boolean }): boolean {
    if (!row) return false
    lastGenieRow = row
    // RUN 3 (concours, économie scellée) : SEULS les effets de GENIE_RUN3_ALLOWED_KINDS s'appliquent — un vœu qui en contient
    //   un autre reste en attente du retour dans un vrai monde. Avant le 26/10/2026 TOUT était refusé en run 3 : Kingme a
    //   accepté « 5 captures garanties » en plein concours et n'a jamais reçu ses charges.
    const inRun3 = effectiveRunWorld() === "run3" // run 3 ET rejeu du run 3 : même sceau ; le blocage des vœux NEUFS en rejeu reste plus bas (getActiveWorld)
    const wishes = [
        { acc: row.accepted1, fx: row.effect1, mark: genieFxMarker(1, row.round), cond: row.condition1 },
        { acc: row.accepted2, fx: row.effect2, mark: genieFxMarker(2, row.round), cond: row.condition2 },
        { acc: row.accepted3, fx: row.effect3, mark: genieFxMarker(3, row.round), cond: row.condition3 },
    ]
    let changed = false
    /** Verse UN vœu accepté, une seule fois. `archived` = vœu d'un tour ARCHIVÉ (GenieWish.history). */
    const payWish = (w: { acc?: boolean | null; fx?: string | null; mark: string; cond?: string | null }, archived: boolean): void => {
        if (w.acc !== true || !w.fx) return
        if (st.defeatedTrainers.includes(w.mark)) { // déjà appliqué dans CE monde : on s'assure juste que le registre le sait
            if (!isGeniePaid(w.mark)) { st = { ...st, geniePaid: withGeniePaid(w.mark) }; changed = true }
            return
        }
        let effects: GenieEffect[]
        try { const parsed = JSON.parse(w.fx); effects = Array.isArray(parsed) ? parsed : [parsed] } catch { return } // JSON invalide → on saute (pas de crash)
        // Un effet INCONNU de ce build : le vœu ENTIER attend le déploiement (avant : payé à moitié, puis jamais complété).
        if (!effects.every((e) => !!e && typeof e.kind === "string" && isKnownGenieEffectKind(e.kind))) return
        // DÉJÀ VERSÉ (registre global geniePaid, ou marqueur dans un AUTRE monde encore présent) : un vœu ne se paie qu'UNE
        //   fois par joueur → seuls ses effets PERMANENTS sont rejoués ici (cf. GENIE_PERSISTENT_EFFECT_KINDS) ; les dons
        //   uniques (énergie, objets, défi némésis, charges…) ne sont JAMAIS reversés, même si le monde qui les a reçus a
        //   été jeté (abandon du run 2, nouveau départ du run 3, remise à zéro). Bugs corrigés le 20/10 et le 28/10/2026.
        const elsewhere = isGeniePaid(w.mark) || markerInOtherWorld(w.mark)
        // Tour ARCHIVÉ : jamais de don, seulement les perks d'un vœu déjà payé. Un vœu archivé sans trace peut avoir été payé
        //   dans un monde jeté AVANT le registre (28/10/2026) : le verser serait le repayer. Règle côté créateur : ne jamais
        //   archiver un vœu accepté qui n'a pas encore été versé (vérifier son marqueur dans la save avant d'ouvrir un tour).
        if (archived && !elsewhere) return
        // run 3 : vœu non autorisé → attend un vrai monde. Exception inchangée : les perks d'un tour ARCHIVÉ déjà payé y passent.
        if (!(archived && elsewhere) && inRun3 && !effects.every((e) => GENIE_RUN3_ALLOWED_KINDS.has(e.kind))) return
        // BULLE DE REJEU : un vœu NEUF attend le retour dans un vrai monde (comme le run 3) — payé dans la bulle, il serait
        //   repayé au retour (la bulle et son marqueur sont jetés). Un vœu déjà payé ailleurs y rejoue ses perks, normal.
        // RUN 2 encore ABANDONNABLE (fenêtre des premiers combats) : même attente — payé là puis jeté avec le monde, le vœu
        //   serait perdu, le registre interdisant de le repayer (28/10/2026). Il passe dès la fenêtre refermée.
        if ((getActiveWorld() === "replay" || worldMayBeDiscarded()) && !elsewhere) return
        if (opts?.perksOnly && !elsewhere) return // repose de perks en cours de session : rien de NEUF ici
        if (!elsewhere && missingDrainTarget(effects)) return // contrepartie sans sa cible dans ce monde : le vœu attend
        let handled = false
        for (const e of effects) {
            if (elsewhere && !GENIE_PERSISTENT_EFFECT_KINDS.has(e.kind)) { handled = true; continue } // don unique déjà reçu ailleurs
            if (runGenieEffect(e)) handled = true
        }
        if (!handled) return // aucun effet RECONNU (build antérieur à ce type) → NE PAS marquer → re-tenté après déploiement
        st = { ...st, defeatedTrainers: [...st.defeatedTrainers, w.mark], geniePaid: withGeniePaid(w.mark) } // marqueur du monde + registre global
        changed = true
        // ANNONCE : quand un vœu ACCEPTÉ (ou IMPOSÉ) s'applique, on empile son message du génie → le client l'affiche
        //   au chargement (« informé, pas le choix »). Le RustyLampModal, lui, jette la file (déjà montrée à l'accept).
        //   Déjà appliqué ailleurs → déjà annoncé : pas de seconde annonce.
        if (!elsewhere && w.cond && w.cond.trim()) pendingGenieAnnouncements.push(w.cond)
    }
    for (const w of wishes) payWish(w, false)
    // TOURS ARCHIVÉS (GenieWish.history, ex. tour 0 de Rob) : un vœu déjà payé n'y rejoue que ses effets PERMANENTS (ex.
    //   « ACE 7×/jour »), jamais de don ni d'annonce (cf. payWish).
    let archived: Record<string, unknown>[] = []
    try { const h = row.history ? JSON.parse(row.history) : []; archived = Array.isArray(h) ? h.filter((x) => x && typeof x === "object") : [] } catch { archived = [] }
    for (const h of archived) for (const n of [1, 2, 3]) {
        const fx = h[`effect${n}`], cond = h[`condition${n}`]
        payWish({ acc: h[`accepted${n}`] === true, fx: typeof fx === "string" ? fx : null, mark: genieFxMarker(n, typeof h.round === "number" ? h.round : 0), cond: typeof cond === "string" ? cond : null }, true)
    }
    if (changed) emit()
    return changed
}

/** Ce marqueur est-il posé dans un AUTRE monde que l'actif (run 1 / run 2 / run 3 stashés) ? BRANCHÉ par saveManager, qui
 *  détient les mondes stashés (setOtherWorldMarkerCheck, au chargement du module) : tout appelant en profite sans rien
 *  passer. Par défaut (tests unitaires, pas de saveManager) : aucun autre monde. */
let markerInOtherWorld: (marker: string) => boolean = () => false
export function setOtherWorldMarkerCheck(fn: (marker: string) => boolean) { markerInOtherWorld = fn }
/** Le monde actif peut-il encore être JETÉ (run 2 dans sa fenêtre d'abandon) ? Branché par saveManager (canAbandonNgplus). */
let worldMayBeDiscarded: () => boolean = () => false
export function setWorldMayBeDiscardedCheck(fn: () => boolean) { worldMayBeDiscarded = fn }

/** 🧞 REGISTRE DES VŒUX PAYÉS (global au compte, cf. YellowSave.geniePaid) — ce vœu a-t-il déjà été versé, n'importe où ? */
export function isGeniePaid(marker: string): boolean { return (st.geniePaid ?? []).includes(marker) }
/** Remplace le registre (chargement d'une save : saveManager le reconstitue depuis tous ses mondes et profils). */
export function setGeniePaid(markers: readonly string[]): void {
    st = { ...st, geniePaid: [...new Set(markers.filter(isGeniePaidMarker))] }
    emit()
}
/** ⛓️ SCEAUX du défi némésis perdu (`<espèce>_blocked`, cf. nemesisRewardBlockedMarker) : « plus JAMAIS un X ne croisera ta
 *  route ». « Plus jamais c'est plus jamais » (Sartay, 28/10/2026) : registre GLOBAL au compte (st.nemesisSeals), recopié
 *  dans CHAQUE monde — run 2, run 3, rejeux, remise à zéro, profils. Une revanche vide le registre : tous les mondes suivent. */
export function isNemesisSeal(m: string): boolean { return isNemesisSealMarker(m) }
/** Aligne les sceaux du MONDE ACTIF sur le registre du compte (no-op tant que le registre n'est pas chargé). */
export function syncSealsToWorld(): void {
    const reg = st.nemesisSeals
    if (!reg) return
    const others = st.defeatedTrainers.filter((m) => !isNemesisSeal(m))
    const next = [...others, ...reg]
    if (next.length === st.defeatedTrainers.length && next.every((m) => st.defeatedTrainers.includes(m))) return
    st = { ...st, defeatedTrainers: next }
}
/** Remplace le registre des sceaux (chargement d'une save) et l'applique au monde actif. */
export function setNemesisSeals(seals: readonly string[]): void {
    st = { ...st, nemesisSeals: [...new Set(seals.filter(isNemesisSeal))] }
    syncSealsToWorld()
    emit()
}
export function getNemesisSeals(): string[] | undefined { return st.nemesisSeals ? [...st.nemesisSeals] : undefined }
export function getGeniePaid(): string[] { return [...(st.geniePaid ?? [])] }
/** Retire une empreinte du registre (cadeau ACQUITTÉ : un futur cadeau identique sera versé). */
export function removeGeniePaid(marker: string): void {
    if (!(st.geniePaid ?? []).includes(marker)) return
    st = { ...st, geniePaid: (st.geniePaid ?? []).filter((m) => m !== marker) }
    emit()
}
/** Pose une empreinte au registre (cadeau d'énergie crédité, persistée AVEC le crédit). */
export function addGeniePaid(marker: string): void {
    if (!isGeniePaidMarker(marker) || (st.geniePaid ?? []).includes(marker)) return
    st = { ...st, geniePaid: withGeniePaid(marker) }
    emit()
}
/** Ne garde, parmi les empreintes « en vol », que celles des cadeaux ENCORE proposés par le serveur (`keep`). */
export function pruneGenieInFlight(keep: readonly string[]): void {
    const cur = st.geniePaid ?? []
    const next = cur.filter((m) => !isGenieInFlightMarker(m) || keep.includes(m))
    if (next.length === cur.length) return
    st = { ...st, geniePaid: next }
    emit()
}
function withGeniePaid(marker: string): string[] {
    const cur = st.geniePaid ?? []
    return cur.includes(marker) ? cur : [...cur, marker]
}

/** 🧞 VŒUX QUI DURENT — leur état (charges, durée) + les marqueurs qui le portent (captures garanties restantes, malédiction
 *  d'abondance). Cf. saveManager.withDurableWishesFrom : jamais copié dans un monde neuf, jamais perdu à la fusion, à l'abandon
 *  du run 2 ni à la remise à zéro. */
export type DurableWishState = Pick<PlayerState, "evResetCharges" | "shinyWish" | "dexWish" | "shinyFrenzy" | "shopSurtax" | "forcedEncounter" | "curseAbundanceStart" | "curseFreeItemsTaken" | "curseFreeItemDate" | "ballLockRemaining"> & { markers: string[] }
/** Marqueurs d'un vœu qui dure ou d'une contrepartie : captures garanties, malédiction, plafond casino (et sa levée), défi
 *  némésis armé/tenté/acompte. Conservés à la remise à zéro (sinon : contrepartie effacée, ou défi rejouable). Les sceaux,
 *  eux, vivent dans le registre du compte (st.nemesisSeals). */
export function isDurableWishMarker(m: string): boolean { // (les sceaux, eux, vivent dans le registre du compte : st.nemesisSeals)
    return m.startsWith(GENIE_CATCH_PREFIX) || m === ABUNDANCE_CURSE_MARKER || m === CASINO_RESTRICTED_MARKER || m === CASINO_UNCAPPED_MARKER
        || m === NEMESIS_ARMED_MARKER || m === NEMESIS_DONE_MARKER || m.startsWith("nemesis_acompte_")
}
/** Réinstalle un état durable dans le monde actif (remise à zéro du chapitre : le vœu CONTINUE, il ne se rejoue pas). */
export function restoreDurableWishState(d: DurableWishState): void {
    const { markers, ...fields } = d
    st = { ...st, ...fields, defeatedTrainers: [...st.defeatedTrainers.filter((m) => !isDurableWishMarker(m)), ...markers] }
    syncSealsToWorld()
    emit()
}

/** File des messages du génie à ANNONCER (vœux imposés/accepted appliqués). Consommée par le client. */
let pendingGenieAnnouncements: string[] = []
/** Récupère (et vide) les annonces du génie en attente → dialogues à l'écran. */
export function consumeGenieAnnouncements(): string[] {
    const a = pendingGenieAnnouncements
    pendingGenieAnnouncements = []
    return a
}

// ═══════ VŒU « ABONDANCE MAUDITE » (Jacanon) — helpers (gaté par ABUNDANCE_CURSE_MARKER, save-safe) ═══════
/** La malédiction est-elle ACTIVE ? (marqueur posé ET moins d'1 semaine écoulée depuis le départ). */
export function isAbundanceCurseActive(): boolean {
    if (!st.defeatedTrainers.includes(ABUNDANCE_CURSE_MARKER)) return false
    const start = st.curseAbundanceStart ?? 0
    return start > 0 && Date.now() < start + ABUNDANCE_CURSE_MS
}
/** Un objet gratuit est-il DISPONIBLE aujourd'hui ? (malédiction active + pas déjà pris ce jour). */
export function abundanceFreeItemAvailableToday(): boolean {
    return isAbundanceCurseActive() && (st.curseFreeItemDate ?? "") !== todayStr()
}
/** Prend l'objet gratuit du jour (1/jour ; l'UI restreint aux non-CT). Renvoie true si donné. */
export function takeFreeShopItem(itemId: string): boolean {
    if (!itemId || !abundanceFreeItemAvailableToday()) return false
    addItem(itemId, 1)
    st = { ...st, curseFreeItemDate: todayStr(), curseFreeItemsTaken: Math.min(ABUNDANCE_MAX_DISOBEY, (st.curseFreeItemsTaken ?? 0) + 1) }
    emit()
    return true
}
/** À l'EXPIRATION (>1 semaine) : marque N Daemons AU HASARD du PC `disobedient` (N = objets gratuits pris, max 7),
 *  puis désarme la malédiction. NON-destructif (flag réversible par le créateur). Appelé au login. Renvoie N touchés. */
export function resolveAbundanceCurse(): number {
    if (!st.defeatedTrainers.includes(ABUNDANCE_CURSE_MARKER)) return 0
    const start = st.curseAbundanceStart ?? 0
    if (start <= 0) return 0 // défensif : marqueur présent mais date de début manquante (persistance/corruption) → NE PAS désarmer
    if (Date.now() < start + ABUNDANCE_CURSE_MS) return 0 // pas encore expiré
    const n = Math.min(ABUNDANCE_MAX_DISOBEY, st.curseFreeItemsTaken ?? 0)
    const idx = st.pc.map((_, i) => i)
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]] } // Fisher-Yates
    const chosen = new Set(idx.slice(0, n))
    const pc = st.pc.map((m, i) => (chosen.has(i) ? { ...m, disobedient: true } : m))
    st = { ...st, pc, defeatedTrainers: st.defeatedTrainers.filter((t) => t !== ABUNDANCE_CURSE_MARKER), curseAbundanceStart: undefined }
    emit()
    return chosen.size
}

/** Dépense des reps (boutique OU attaque). Renvoie false si solde insuffisant. */
export function spendReps(n: number): boolean {
    if (st.reps < n) tryModeRecharge()   // PARRAINAGE easy/debutant à sec : recharge avant de refuser l'action
    if (st.reps < n) return false
    st = { ...st, reps: st.reps - Math.floor(n) }
    trackBallLockSpend(n) // VŒU DU GÉNIE : toute dépense réduit le verrou Ball
    bumpStat("energySpent", Math.floor(n)) // STAT : énergie dépensée (attaques + boutique + casino)
    emit()
    if (st.reps <= 0) tryModeRecharge()   // épuisé pile → recharge immédiate pour la prochaine action
    return true
}

/** JOURNAL D'ÉNERGIE (calepin) : consigne une ENTRÉE d'énergie {ts, source, amount}, bornée aux ENERGY_LOG_MAX plus
 *  récentes. IGNORE amount ≤ 0 (les 0 et les dépenses ne sont pas des entrées). Purement diagnostique : ne touche ni
 *  reps ni cap. Pas d'emit() : le journal n'a pas d'UI en direct (lu à l'ouverture du calepin) et accompagne toujours
 *  un crédit qui, lui, émet + déclenche l'autosave (l'entrée est donc persistée sans re-render supplémentaire). */
export function logEnergyIncome(source: string, amount: number): void {
    const amt = Math.trunc(amount)
    if (amt <= 0) return
    st = { ...st, energyLog: [...(st.energyLog ?? []), { ts: Date.now(), source: source.slice(0, 24), amount: amt }].slice(-ENERGY_LOG_MAX) }
}

/** JOURNAL DES MESSAGES (calepin, onglet Messages) : consigne un dialogue « info » reçu {ts, npcId, name, lines, mapId},
 *  borné aux MSG_LOG_MAX plus récents. DÉDUP : un message identique (même npcId + mêmes lignes) déjà présent est RETIRÉ
 *  puis ré-ajouté en tête de récence (re-lire un panneau le remonte au lieu de le dupliquer). Le FILTRE « info seulement »
 *  est appliqué à la CAPTURE (shouldLogMessage). Pas d'emit() : lu à l'ouverture du calepin ; l'appelant persiste. */
export function logDialogueMessage(npcId: string, name: string, lines: readonly string[], mapId?: string): void {
    const cleanLines = lines.map((l) => String(l).slice(0, 400)).filter((l) => l.trim().length > 0)
    if (cleanLines.length === 0) return
    const sig = `${npcId} ${cleanLines.join("")}`
    const prev = (st.messageLog ?? []).filter((m) => `${m.npcId} ${m.lines.join("")}` !== sig)
    const entry = { ts: Date.now(), npcId: npcId.slice(0, 40), name: name.slice(0, 40), lines: cleanLines, ...(mapId ? { mapId: mapId.slice(0, 40) } : {}) }
    st = { ...st, messageLog: [...prev, entry].slice(-MSG_LOG_MAX) }
}

/** Crédite des reps (récompense), plafonné au cap. Renvoie le montant réellement ajouté.
 *  RUN 3 (concours) : l'énergie a une SOURCE UNIQUE (500 de départ + paliers d'arène) → tout crédit est BLOQUÉ
 *  sauf `force` (utilisé par startRun3 et les paliers d'arène ; le remboursement d'une attaque qui n'est jamais
 *  partie passe par refundReps). Casino/ACE/sbire/dresseurs/gauntlet → bloqués en run 3. */
export function grantReps(n: number, force = false): number {
    if (runMode() === "run3" && !force) return 0
    const before = st.reps
    st = { ...st, reps: Math.min(st.repsCap, st.reps + Math.max(0, Math.floor(n))) }
    emit()
    return st.reps - before
}

/** REMBOURSE une attaque qui n'est jamais partie (combat, #4) : on rend au joueur SA propre énergie, même en run 3. À la
 *  différence de grantReps, ne rogne pas un solde qui était AU-DESSUS du cap avant la facture (surplus d'un cadeau souple, cf.
 *  grantRepsSoftCap) : plafond = max(cap, `before`), le solde lu juste avant spendReps. Renvoie le montant rendu. */
export function refundReps(n: number, before: number): number {
    const prev = st.reps
    st = { ...st, reps: Math.min(Math.max(st.repsCap, before), prev + Math.max(0, Math.floor(n))) }
    emit()
    return st.reps - prev
}

/** Crédite INTÉGRALEMENT (cash-out poker) : relève le cap AU MINIMUM nécessaire pour ne JAMAIS tronquer
 *  (sinon un gros gain repartirait avec moins que sa mise, ou serait rogné au bankReps quotidien). Le cap
 *  ne bouge que si le crédit le dépasse. Renvoie le montant crédité (= n). */
export function creditReps(n: number): number {
    if (runMode() === "run3") return 0 // RUN 3 : aucune énergie reçue (source unique) → bloque le cash-out + le tuto poker (100⚡)
    const amt = Math.max(0, Math.floor(n))
    if (amt <= 0) return 0
    const newReps = st.reps + amt
    st = { ...st, reps: newReps, repsCap: Math.max(st.repsCap, newReps) }
    emit()
    return amt
}

/** ROLLBACK d'un crédit de cadeau NON persisté (canal energyGrant uniquement) : restaure reps ET repsCap à leurs
 *  valeurs EXACTES d'avant le crédit, SANS effet de bord (pas de stat, ballLock, recharge). On restaure l'état
 *  capturé plutôt que de soustraire un montant → correct même si le store a été re-hydraté entre-temps (chemin
 *  409) et restaure aussi le plafond élevé par creditReps. Sert au rollback si la persistance immédiate échoue. */
export function restoreRepsState(prevReps: number, prevCap: number): void {
    st = { ...st, reps: Math.max(0, Math.floor(prevReps)), repsCap: Math.max(0, Math.floor(prevCap)) }
    emit()
}

/**
 * Tick quotidien (1×/jour) : reset des achats Super Pasta (+3 au prix plancher) et
 * du compteur de combats du sbire. Le CRÉDIT des reps est désormais géré par bankReps.
 */
// ═══════ LÉGENDAIRES SECRETS — markers (vivent dans defeatedTrainers → persistés, pas de nouveau champ de save) ═══════
export const GALIJAH_ARMED_MARKER = "galijah_armed"          // chasse Galijah en cours (150 espèces atteintes, spawn imminent)
export const GALIJAH_OFFERED_MARKER = "galijah_offered"      // cadeau du 200ᵉ dex déjà donné (one-shot)
export const MEGAMONARX_GRANTED_MARKER = "megamonarx_granted" // MégamonarX déjà octroyé (one-shot)
export const GALIJAH_CAPTURE_THRESHOLD = 150 // apparition : 150 ESPÈCES DIFFÉRENTES au Pokédex (GLOBAL, toute méthode/run)
const GALIJAH_DEX_GIFT_THRESHOLD = 200 // Daemons différents au Pokédex → cadeau de secours (filet)

/** GALIJAH — espèces DIFFÉRENTES restantes avant son apparition (décompte énigmatique du Pokédex) = 150 − nombre
 *  d'espèces au Pokédex, planché à 0. À 0 (≥150 espèces), la chasse est active jusqu'à sa capture. (Pur, lisible UI.) */
export function galijahCountdown(caughtCount: number): number {
    return Math.max(0, GALIJAH_CAPTURE_THRESHOLD - Math.max(0, caughtCount))
}

/** GALIJAH — à 150 ESPÈCES DIFFÉRENTES au Pokédex (compteur GLOBAL, cumulé sur tous les runs et TOUTE méthode — capture,
 *  cadeau, fusion, rejeu… « au total, peu importe la manière »), ARME la chasse tant que Galijah n'est pas capturé :
 *  le spawn forcé (3-4 pas plus tard, niveau moyen d'équipe) est posé côté gameStore, re-armable à la capture suivante
 *  s'il a été manqué. À appeler après une capture, HORS bulle de rejeu (sinon le spawn surgirait dans une bulle jetable
 *  → légendaire perdu). Le Pokédex global, lui, compte déjà les captures faites en rejeu (markCaught non gaté). */
export function armGalijahByDex() {
    const caught = getPokedex().caught
    if (caught.length >= GALIJAH_CAPTURE_THRESHOLD
        && !caught.includes("galijah")
        && !st.defeatedTrainers.includes(GALIJAH_ARMED_MARKER)) {
        st = { ...st, defeatedTrainers: [...st.defeatedTrainers, GALIJAH_ARMED_MARKER] }
        emit()
    }
}
/** GALIJAH — la chasse est-elle armée ? = marqueur posé ET Pokédex ≥150 ESPÈCES ET Galijah pas encore capturé. La
 *  double condition ignore un marqueur DEVENU invalide (ex. armé sous l'ancien système « 150 captures/jour » avec
 *  <150 espèces, ou après capture de Galijah) et garde l'affichage (décompte) et le spawn parfaitement synchrones. */
export function isGalijahArmed(): boolean {
    if (!st.defeatedTrainers.includes(GALIJAH_ARMED_MARKER)) return false
    const caught = getPokedex().caught
    return caught.length >= GALIJAH_CAPTURE_THRESHOLD && !caught.includes("galijah")
}
// GALIJAH — PALIERS DE RÉAPPARITION (demande Sartay) : non capturé, il REPOPE de plus en plus fort à mesure que le
//   Pokédex GLOBAL grossit. 6 paliers indexés sur le nb d'espèces distinctes : 150 (base niv 70) → 160 (+10 niv) →
//   170 (+20 niv) → 180 (niv 100) → 190 (niv 100 + 50 % d'EV) → 200+ (niv 100 + 100 % d'EV). Marqueur PAR PALIER dans
//   defeatedTrainers (per-monde → un run neuf redonne une chance au palier courant, l'espèce restant globale).
export const GALIJAH_TIER_LEVELS = [70, 80, 90, 100, 100, 100] as const // niveau de spawn par palier 0..5
export const GALIJAH_TIER_EVPCT = [0, 0, 0, 0, 0.5, 1] as const         // fraction d'EV_TOTAL_CAP distribuée par palier
/** Palier de Galijah selon le nb d'ESPÈCES distinctes au Pokédex : −1 si <150 ; 0 à 150, puis +1 tous les 10 — SANS
 *  plafond. Manqué à un palier, il revient au suivant (227 espèces = palier 7, 230 = palier 8…). Avant le 18/10/2026
 *  l'index était plafonné à 5 : un Galijah manqué à 200+ ne revenait PLUS JAMAIS dans ce monde (cas Jacanon : manqué
 *  aux paliers 3, 4 et 5, puis plus rien à 227 espèces). La FORCE, elle, plafonne au palier 5 → galijahStrengthTier. */
export function galijahTier(caughtCount: number): number {
    if (caughtCount < GALIJAH_CAPTURE_THRESHOLD) return -1
    return Math.floor((caughtCount - GALIJAH_CAPTURE_THRESHOLD) / 10)
}
/** Index de FORCE (niveau / EV) dans GALIJAH_TIER_LEVELS / GALIJAH_TIER_EVPCT (6 entrées) : palier plafonné à 5 (200+). */
export function galijahStrengthTier(caughtCount: number): number {
    return Math.max(0, Math.min(GALIJAH_TIER_LEVELS.length - 1, galijahTier(caughtCount)))
}
const galijahTierMarker = (tier: number) => `galijah_appeared_t${tier}`
/** GALIJAH — peut-il APPARAÎTRE MAINTENANT ? Pas capturé, ≥150 espèces, ET pas déjà apparu AU PALIER COURANT
 *  (sinon il attend le palier suivant, +10 espèces). Tirage 25 %/combat + « jamais au 1er combat du jour » = gameStore. */
export function galijahCanAppear(): boolean {
    const dex = getPokedex().caught
    if (dex.includes("galijah") || dex.length < GALIJAH_CAPTURE_THRESHOLD) return false
    // ≥200 ESPÈCES (Sartay 18/10/2026) : RÉGIME QUOTIDIEN — une apparition max par jour, planquée derrière un numéro de
    //   pop de l'île (1-50, cf. data/galijahDaily) → « peut apparaître » = pas encore apparu aujourd'hui. Les paliers
    //   (150→199) ne jouent plus.
    if (galijahDailyRegime(dex)) return galijahDailyAvailable(st.galijahDaily, isoDay())
    const tier = galijahTier(dex.length)
    return tier >= 0 && !st.defeatedTrainers.includes(galijahTierMarker(tier))
}
/** GALIJAH — marque qu'il vient d'APPARAÎTRE au palier courant (→ ne repope qu'au palier suivant). Idempotent. */
export function markGalijahAppeared(): void {
    const tier = galijahTier(getPokedex().caught.length)
    if (tier < 0) return
    const m = galijahTierMarker(tier)
    if (!st.defeatedTrainers.includes(m)) { st = { ...st, defeatedTrainers: [...st.defeatedTrainers, m] }; emit() }
}
/** GALIJAH — désarme la chasse (une fois le spawn forcé posé, ou après capture/fuite). */
export function disarmGalijah() {
    if (!st.defeatedTrainers.includes(GALIJAH_ARMED_MARKER)) return
    st = { ...st, defeatedTrainers: st.defeatedTrainers.filter((m) => m !== GALIJAH_ARMED_MARKER) }; emit()
}
/** Le canal de rencontre forcée est-il LIBRE ? (un vœu one-shot peut l'occuper → on patiente plutôt qu'écraser) */
export function forcedEncounterSlotFree(): boolean { return !st.forcedEncounter }

/** Pose une rencontre FORCÉE générique (consommée par le prochain sauvage). Renvoie false si le canal est déjà
 *  occupé : on n'ÉCRASE JAMAIS une rencontre posée par un autre vœu — l'appelant retentera.
 *  Sert au vœu « je choisis le numéro » (Guillaume) ; les légendaires ont leurs propres poseurs dédiés. */
export function armForcedEncounter(speciesId: string, level: number, hard = false): boolean {
    if (st.forcedEncounter) return false
    const lvl = Math.max(2, Math.min(100, Math.floor(level)))
    st = { ...st, forcedEncounter: JSON.stringify({ speciesId, level: lvl, hard }) }
    emit()
    return true
}

/** GALIJAH — pose la rencontre FORCÉE (one-shot, capture légendaire `hard`) au niveau donné + DÉSARME la chasse.
 *  Consommée par le moteur au prochain sauvage (gameStore) → Galijah apparaît dans les hautes herbes. */
export function poseGalijahEncounter(level: number) {
    if (st.forcedEncounter) return // NE PAS écraser une rencontre forcée déjà posée (ex. vœu génie one-shot) → Galijah reste ARMÉ, réessaiera au pas suivant une fois le slot libéré
    const lvl = Math.max(5, Math.min(100, Math.floor(level)))
    st = {
        ...st,
        forcedEncounter: JSON.stringify({ speciesId: "galijah", level: lvl, hard: true }),
        defeatedTrainers: st.defeatedTrainers.filter((m) => m !== GALIJAH_ARMED_MARKER),
    }
    emit()
}
/** GALIJAH — niveau de spawn/cadeau = moyenne des niveaux de l'équipe (clampé 5-100), façon rencontres badge-roche. */
function teamAverageLevel(): number {
    const t = st.team
    return t.length ? Math.max(5, Math.min(100, Math.round(t.reduce((s, m) => s + m.level, 0) / t.length))) : 40
}
/** GALIJAH — cadeau de SECOURS : au 200ᵉ Daemon DIFFÉRENT du Pokédex, s'il n'a jamais été capturé, on l'offre
 *  (au niveau moyen de l'équipe), one-shot. Renvoie le placement (team/pc) ou null si non éligible. */
export function grantGalijahIfDexMilestone(): "team" | "pc" | null {
    if (st.defeatedTrainers.includes(GALIJAH_OFFERED_MARKER)) return null
    const caught = getPokedex().caught
    if (caught.includes("galijah") || caught.length < GALIJAH_DEX_GIFT_THRESHOLD) return null
    let mon: MonInstance
    try { mon = createMonInstance("galijah", teamAverageLevel(), { owned: true }) } catch { return null }
    st = { ...st, defeatedTrainers: [...st.defeatedTrainers, GALIJAH_OFFERED_MARKER].filter((m) => m !== GALIJAH_ARMED_MARKER) } // flag AVANT + désarme
    const where = addCaught(mon)
    markCaught("galijah"); markCaughtThisRun("galijah")
    return where
}
/** MÉGAMONARX — octroi ONE-SHOT (victoire Ligue de Fusion avec Dracolithe niv 100). MégamonarX n'étant pas une
 *  fusion persistante, on le CRÉE (niv 100) et on le donne (modèle Ukognofy/pilier), puis on le marque au dex. */
export function grantMegamonarx(): "team" | "pc" | null {
    if (st.defeatedTrainers.includes(MEGAMONARX_GRANTED_MARKER)) return null
    if (getPokedex().caught.includes("megamonarx")) return null // one-shot GLOBAL (le Pokédex est cumulatif inter-runs)
    let mon: MonInstance
    try { mon = createMonInstance("megamonarx", 100, { owned: true }) } catch { return null }
    st = { ...st, defeatedTrainers: [...st.defeatedTrainers, MEGAMONARX_GRANTED_MARKER] } // flag AVANT (anti double-don)
    const where = addCaught(mon)
    markCaught("megamonarx"); markCaughtThisRun("megamonarx")
    return where
}
/** MÉGAMONARX — déjà obtenu ? (garde one-shot lue par le hook de la Ligue de Fusion). */
export function hasMegamonarx(): boolean { return st.defeatedTrainers.includes(MEGAMONARX_GRANTED_MARKER) }

export function creditDailyReps(today: string) {
    if (st.creditedThrough === today) return // déjà tické aujourd'hui
    const firstEver = st.creditedThrough === ""
    st = {
        ...st,
        creditedThrough: today,
        // SUPER PASTA : le compteur ne repart PLUS chaque jour — il court sur tout le RUN (remis à 0 seulement par
        //   resetForIntro / startNgPlusWorld / startRun3World). L'escalade ×1.5 devient donc définitive dans un run :
        //   la pâte reste un luxe rare au lieu d'un achat quotidien. Nom du champ conservé (compat save).
        potionBuysToday: 0, // BOURSE : l'inflation perso des soins se recharge chaque jour
        jcEnergyBuysToday: 0, // BOURSE : l'inflation « recharge JC » se recharge chaque jour
        casinoSpentToday: 0, // VŒU DU GÉNIE (cap casino) : la mise dépensée du jour repart à zéro (plafond FLAT 250/jour désormais)
        pastaDayBonus: firstEver ? st.pastaDayBonus : st.pastaDayBonus + SUPER_PASTA_DAILY_INCREASE,
        sbireDefeatsToday: 0, // nouveau jour → le sbire est de nouveau affrontable (2×)
        champBattlesToday: 0, // nouveau jour → 3 combats vs équipes du palmarès (×1,5 XP) de nouveau dispo
        consultsToday: 0, // nouveau jour → 5 consultations gratuites du Daemomaniaque de nouveau
        archivisteMatchesToday: 0, // nouveau jour → L'Archiviste ré-affrontable (5 matchs)
        archivisteWinsToday: 0, // nouveau jour → l'escalade (basée sur les victoires) repart de zéro
        badgeRepsToday: 0, // nouveau jour → le drip des reps de hauts faits redistribue jusqu'à 1000⚡
        comparisonConsultsToday: 0, // nouveau jour → le prix de la comparaison équipe vs Pokédex revient à la base
        sageSaiyanPointsToday: 0, // nouveau jour → le Vieux Sage Saiyan redonne 20 points redistribuables
        // GALIJAH : plus rien à faire ici — la chasse est pilotée par le nb d'ESPÈCES du Pokédex (GLOBAL, cumulatif),
        //   pas par un compteur quotidien. Le tick ne remet donc RIEN à zéro ni ne désarme la chasse (choix Sartay 12/08).
    }
    emit()
}

/** BOURSE — nb d'achats de soins du joueur AUJOURD'HUI (inflation perso ; reset quotidien via creditDailyReps). */
export function getPotionBuysToday(): number { return st.potionBuysToday ?? 0 }
/** BOURSE — enregistre un achat de soins (par LOT, quelle que soit la quantité) → +1 au compteur d'inflation perso. */
export function recordPotionBuy() {
    st = { ...st, potionBuysToday: (st.potionBuysToday ?? 0) + 1 }
    emit()
}
/** BOURSE — nb de recharges d'énergie payées en JC aujourd'hui (chacune +10 % sur tout le shop ; reset quotidien). */
export function getJcEnergyBuysToday(): number { return st.jcEnergyBuysToday ?? 0 }
/** BOURSE — enregistre une recharge d'énergie payée en JC → +1 (le shop entier prend +10 % aujourd'hui). */
export function recordJcEnergyBuy() {
    st = { ...st, jcEnergyBuysToday: (st.jcEnergyBuysToday ?? 0) + 1 }
    emit()
}
// ══════════════ CLANS (Chapelle de Nouillon) — état du pacte, PER-MONDE (1 pacte/run) ══════════════
/** Clan pacté ce run (null = aucun). */
export function getClan(): ClanKey | null { return st.clan ?? null }
/** Clans DÉJÀ REJOINTS À VIE (tous runs) = registre persistant ∪ clan du run EN COURS (couvre les saves legacy sans registre,
 *  et le clan fraîchement pacté avant même le forward-copy). Sert au gate FUN des lignées « meme ». */
export function getClansEverJoined(): ClanKey[] {
    const ever = st.clansEverJoined ?? []
    const cur = st.clan
    return cur && !ever.includes(cur) ? [...ever, cur] : [...ever]
}
/** Prête serment (IRRÉVERSIBLE ce run) : mémorise le clan + l'uid du Daemon-clan offert, et l'inscrit au registre À VIE
 *  (sauf REJEU jetable). Ce registre débloque la pop des lignées « meme » du type sur TOUS les runs (mode fun). */
export function joinClan(clan: ClanKey, daemonUid: string) {
    const ever = st.clansEverJoined ?? []
    const nextEver = (activeWorld === "replay" || ever.includes(clan)) ? ever : [...ever, clan]
    st = { ...st, clan, clanDaemonUid: daemonUid, clansEverJoined: nextEver }
    emit()
}
/** Niveau ACTUEL du Daemon-clan (cherché par uid en équipe puis au PC ; 0 s'il n'existe plus). */
export function clanDaemonLevel(): number {
    const uid = st.clanDaemonUid
    if (!uid) return 0
    const mon = st.team.find((m) => m.uid === uid) ?? st.pc.find((m) => m.uid === uid)
    return mon?.level ?? 0
}
/** Espèce ACTUELLE du Daemon-clan (par uid, équipe puis PC ; "" s'il n'existe plus) — pour graver le Panthéon. */
export function clanDaemonSpeciesId(): string {
    const uid = st.clanDaemonUid
    if (!uid) return ""
    const mon = st.team.find((m) => m.uid === uid) ?? st.pc.find((m) => m.uid === uid)
    return mon?.speciesId ?? ""
}
export function isClanCtGiven(): boolean { return st.clanCtGiven === true }
export function markClanCtGiven() { st = { ...st, clanCtGiven: true }; emit() }
export function isClanTransGiven(): boolean { return st.clanTransGiven === true }
export function markClanTransGiven() { st = { ...st, clanTransGiven: true }; emit() }
/** JALOUSIE : clan RIVAL dont une signature est portée en ÉQUIPE ACTIVE (≠ mon clan), ou null. */
export function rivalClanSignatureInTeam(): ClanKey | null {
    const mine = st.clan ?? null
    for (const m of st.team) {
        const c = clanOfSpecies(m.speciesId)
        if (c && c !== mine) return c
    }
    return null
}
/** Visite du chef : true si 1re visite du JOUR (→ le caller crédite énergie/ball), et marque le jour. */
export function claimClanVisitToday(today: string): boolean {
    if (st.clanVisitDate === today) return false
    st = { ...st, clanVisitDate: today }
    emit()
    return true
}
/** CLIQUET d'entraînement : pics de niveau mémorisés (slot par slot) pour l'équipe du chef `clan`. */
export function getClanTrainPeaks(clan: ClanKey): number[] { return st.clanTrainByClan?.[clan] ?? [] }
/** Mémorise les pics de niveau (le chef ne redescend jamais sous ce qu'il a déjà opposé ce run). */
export function setClanTrainPeaks(clan: ClanKey, peaks: number[]) {
    st = { ...st, clanTrainByClan: { ...(st.clanTrainByClan ?? {}), [clan]: peaks } }
    emit()
}

/** GROTTE/BOUTIQUE JC — nb d'achats de la catégorie `cat` CE RUN (cliquet prix par catégorie ; reset par run). */
export function getGrotteShopBuys(cat: string): number { return st.grotteShopBuys?.[cat] ?? 0 }
/** GROTTE/BOUTIQUE JC — enregistre un achat dans `cat` → +1 (toute la catégorie prend +10 % COMPOSÉ, ce run). */
export function recordGrotteShopBuy(cat: string) {
    const cur = st.grotteShopBuys ?? {}
    st = { ...st, grotteShopBuys: { ...cur, [cat]: (cur[cat] ?? 0) + 1 } }
    emit()
}
/** FASHION VICTIM — pose (ou retire) l'avatar choisi (chemin de planche Gen3). Validé par l'appelant (isValidAvatar) ; persisté via persistYellowSave. */
export function setChosenAvatar(path: string | undefined) {
    st = { ...st, chosenAvatar: path }
    emit()
}
/** FASHION VICTIM — avatar Gen3 choisi (undefined = sprite par défaut). */
export function getChosenAvatar(): string | undefined { return st.chosenAvatar }
/** FASHION VICTIM — offre la CANNE À PÊCHE UNE fois (si le joueur n'en a pas déjà une). Renvoie true si donnée
 *  (→ l'appelant joue la réplique-cadeau). Basé sur la POSSESSION (pas de champ save) : le sac se réinitialise par
 *  run → la canne est re-donnable dans un nouveau run. La canne est un OUTIL réutilisable (jamais consommée). */
export function claimFishingRod(): boolean {
    if ((st.items[FISHING_ROD_ITEM_ID] ?? 0) > 0) return false
    addItem(FISHING_ROD_ITEM_ID, 1)
    return true
}
// ── ARTISANE — craft d'objets SIGNATURE (voir data/artisane.ts) ────────────────────────────────────────────────
/** Les objets signature du sac (per-monde). */
export function getCraftedItems(): CraftedItem[] { return st.craftedItems ?? [] }
/** Compteur d'objets craftés À VIE (global). */
export function getCraftsUsed(): number { return st.craftsUsed ?? 0 }
/** L'objet signature ÉQUIPÉ sur ce Daemon (uid), s'il existe. Un seul équipé par uid. */
export function getSignatureItemForUid(uid: string): CraftedItem | undefined {
    return (st.craftedItems ?? []).find((c) => c.boundUid === uid && c.equipped)
}
/** A-t-on battu la Ligue de Fusion BRONZE (≥1 palier bronze bouclé) → plafond à vie 12 au lieu de 6.
 *  (Sartay, 18/11/2026) Le MARQUEUR d'un palier bouclé (bronze, argent ou or) suffit aussi : un bronze bouclé avant le gel du
 *  roster (17/08/2026), ou dont le gel a échoué, restait plafonné à 6 pièces à vie sans moyen de rattraper.
 *  (Sartay, 18/11/2026, relecture) GLOBAL au profil, comme le compteur à vie qu'il plafonne : vrai aussi quand le bronze a été
 *  vaincu dans un AUTRE monde (drapeau `craftBronzeBeaten`, reporté à chaque nouveau monde et reconstitué au chargement). Avant,
 *  le run 2 d'un joueur qui avait vaincu le bronze au run 1 affichait « 9/6 » et lui refusait la forge. */
export function craftFusionBronzeBeaten(): boolean {
    return st.craftBronzeBeaten === true || fusionBronzeBeatenIn(st)
}
/** Ligue de Fusion BRONZE vaincue dans CE monde (roster gelé du bronze, ou marqueur d'un palier bouclé : bronze, argent, or).
 *  Pur : lu aussi sur les mondes d'une save au chargement (saveManager.applyServerSave). */
export function fusionBronzeBeatenIn(w: { fusionChampionRoster?: Record<string, readonly unknown[] | undefined> | null; defeatedTrainers?: readonly string[] | null }): boolean {
    if ((w.fusionChampionRoster?.["bronze"]?.length ?? 0) > 0) return true
    const dt = w.defeatedTrainers ?? []
    return [FUSION_TIER_MARKER.bronze, FUSION_TIER_MARKER.argent, FUSION_TIER_MARKER.or].some((m) => dt.includes(m))
}
/** A-t-on remporté AU MOINS une Ligue (arène = champion, ou n'importe quel palier de Fusion) ? */
export function hasBeatenAnyLeague(): boolean {
    return st.isChampion === true || Object.values(st.fusionChampionRoster ?? {}).some((r) => (r?.length ?? 0) > 0)
}
/** Plafond à vie atteint ? */
export function craftCapReached(): boolean { return getCraftsUsed() >= craftLifetimeCap(craftFusionBronzeBeaten()) }
/** Peut-on forger MAINTENANT ? 1er craft = simple statut de champion (grandfathering) ; ensuite = forge réarmée
 *  (une Ligue rebattue depuis le dernier craft). Renvoie la RAISON du refus pour l'UI.
 *  (Sartay, 18/11/2026) Forge FERMÉE dans une bulle de rejeu (raison "replay") : la bulle est jetée à la sortie, la pièce
 *  forgée et ses jetons avec. */
export function canCraftSignature(): { ok: boolean; reason: "ok" | "locked" | "needLeague" | "cap" | "replay" } {
    if (activeWorld === "replay") return { ok: false, reason: "replay" }
    if (craftCapReached()) return { ok: false, reason: "cap" }
    if (getCraftsUsed() === 0) return hasBeatenAnyLeague() ? { ok: true, reason: "ok" } : { ok: false, reason: "locked" }
    return st.craftReady ? { ok: true, reason: "ok" } : { ok: false, reason: "needLeague" }
}
/** ARTISANE — une victoire de Ligue RÉARME la forge (« rebattre une Ligue entre deux crafts ») (Sartay, 18/11/2026) : Maître
 *  battu même déjà champion (setChampion), sacre de Ligue de Fusion à tout palier, prise du trône (battleStore). Booléen inchangé. */
export function rearmCraftForge() {
    if (st.craftReady === true) return
    st = { ...st, craftReady: true }
    emit()
}

// ── ARTISANE — LE SAC EST LA SEULE SOURCE DE VÉRITÉ (invariant I1, Sartay, 18/11/2026) ─────────────────────────────────
// Un Daemon du joueur (équipe ou PC) porte `signatureItem` SI ET SEULEMENT SI une pièce `equipped` du sac est liée à son uid,
// avec ses valeurs EFFECTIVES (bornées, précision qui suit le Daemon : cf. data/artisane.effectivePiece). Avant, la fin de
// CHAQUE combat réécrivait l'équipe sans la pièce (toMonInstance) et rien ne la reposait : elle ne servait qu'au 1er combat
// de la session. `signatureItem2` (2e pièce d'une fusion) n'existe JAMAIS sur l'équipe ni au PC.

/** Pièce ÉQUIPÉE par uid. Si plusieurs (état d'avant le correctif), la plus récente — la dernière du tableau — l'emporte,
 *  comme à l'hydratation. Une pièce à stat inconnue est ignorée. */
function equippedPieceByUid(items: readonly CraftedItem[]): Map<string, CraftedItem> {
    const out = new Map<string, CraftedItem>()
    for (const c of items) if (c.equipped && sanitizePiece(c)) out.set(c.boundUid, c)
    return out
}
/** `list.map(f)`, mais renvoie le MÊME tableau quand aucun élément n'a changé (pas de re-rendu pour rien). */
function mapStable(list: MonInstance[], f: (m: MonInstance) => MonInstance): MonInstance[] {
    let out: MonInstance[] | null = null
    for (let i = 0; i < list.length; i++) {
        const m = f(list[i])
        if (out) out.push(m)
        else if (m !== list[i]) { out = list.slice(0, i); out.push(m) }
    }
    return out ?? list
}
/** PV courants plafonnés au PV max RÉEL du Daemon (pièce comprise, celle qu'il porte). Ne soigne jamais. Espèce inconnue → inchangé. */
function capHpToMax(m: MonInstance): MonInstance {
    const sp = getSpecies(m.speciesId)
    if (!sp) return m
    const max = fullStats(m, sp).hp
    return m.currentHp > max ? { ...m, currentHp: max } : m
}
/** ARTISANE — reflète la pièce ÉQUIPÉE du sac sur l'instance du Daemon : champ TRANSIENT `signatureItem` lu par le moteur
 *  (fullStats/accuracy), jamais sérialisé (toMonInstance ne le recopie pas : cette normalisation le repose). Valeurs EFFECTIVES
 *  (effectivePiece). Renvoie `m` INCHANGÉ (même référence) quand sa pièce est déjà la bonne (stat, pct, précision). */
function monWithSig(m: MonInstance, eqByUid: ReadonlyMap<string, CraftedItem>): MonInstance {
    const eq = eqByUid.get(m.uid)
    if (!eq) {
        if (!m.signatureItem && !m.signatureItem2) return m
        const { signatureItem: _s1, signatureItem2: _s2, ...rest } = m
        void _s1; void _s2
        return rest
    }
    const p = effectivePiece(eq, m)
    const cur = m.signatureItem
    if (cur && !m.signatureItem2 && cur.stat === p.stat && cur.pct === p.pct && cur.precision === p.precision) return m
    const { signatureItem2: _s2, ...rest } = m
    void _s2
    return { ...rest, signatureItem: p }
}
/** NORMALISATION CENTRALE (I1), appelée par emit() et à l'hydratation : chaque Daemon de l'équipe et du PC reçoit la pièce du sac
 *  (ou la perd). IDEMPOTENTE et STABLE : même état en entrée → même objet en sortie (références conservées) ; mémoïsée sur le
 *  triplet (équipe, PC, sac) → coût nul pour une écriture qui ne les touche pas. Quand la pièce d'un Daemon CHANGE ici (retirée,
 *  bornée), ses PV sont seulement re-plafonnés : un gain de PV max n'est donné qu'à la pose explicite (addCraftedItem /
 *  setCraftedItemEquipped) — reposer la pièce après un combat ne doit rien soigner. */
function normalizePieces(s: PlayerState): PlayerState {
    if (pieceNormMemo && pieceNormMemo.team === s.team && pieceNormMemo.pc === s.pc && pieceNormMemo.items === s.craftedItems) return s
    const items = s.craftedItems ?? []
    const stray = (m: MonInstance) => !!(m.signatureItem || m.signatureItem2)
    let out = s
    if (items.length || s.team.some(stray) || s.pc.some(stray)) {
        const eq = equippedPieceByUid(items)
        const fix = (m: MonInstance): MonInstance => { const n = monWithSig(m, eq); return n === m ? m : capHpToMax(n) }
        const team = mapStable(s.team, fix), pc = mapStable(s.pc, fix)
        if (team !== s.team || pc !== s.pc) out = { ...s, team, pc }
    }
    pieceNormMemo = { team: out.team, pc: out.pc, items: out.craftedItems }
    return out
}
/** PV courants quand le PV max d'un Daemon change hors combat (pose, retrait ou remplacement d'une pièce, objet tenu rendu au
 *  sac) : un GAIN de PV max est donné tout de suite ; une BAISSE retire ces PV-là « proprement » (sans jamais mettre K.O. : 1 PV
 *  au moins) et les PV restent plafonnés au nouveau max. Symétrique → poser/retirer en boucle ne soigne rien. Un K.O. reste K.O. */
function hpAfterMaxChange(before: MonInstance, after: MonInstance): MonInstance {
    const sp = getSpecies(after.speciesId)
    if (!sp) return after
    const oldMax = fullStats(before, sp).hp, newMax = fullStats(after, sp).hp
    let hp = after.currentHp
    if (hp > 0 && newMax > oldMax) hp += newMax - oldMax
    else if (hp > 0 && newMax < oldMax) hp = Math.max(1, hp - (oldMax - newMax))
    hp = Math.min(hp, newMax)
    return hp === after.currentHp ? after : { ...after, currentHp: hp }
}
/** Repose les pièces de `items` sur l'équipe et le PC ; le Daemon `uid` (dont la pièce vient de changer) voit ses PV suivre son
 *  nouveau PV max (hpAfterMaxChange), comparé à `before` (son état d'avant, pièce et objet tenu compris). */
function refitPieces(team: MonInstance[], pc: MonInstance[], items: readonly CraftedItem[], uid: string, before: MonInstance | undefined): { team: MonInstance[]; pc: MonInstance[] } {
    const eq = equippedPieceByUid(items)
    const fit = (m: MonInstance): MonInstance => {
        const n = monWithSig(m, eq)
        return m.uid === uid && before ? hpAfterMaxChange(before, n) : n
    }
    return { team: mapStable(team, fit), pc: mapStable(pc, fit) }
}
/** Forge un objet signature (état CLIENT uniquement — le débit JC est géré par l'appelant via postSpend). Crée
 *  l'objet lié à `boundUid`, l'ajoute au sac ÉQUIPÉ, incrémente le compteur À VIE, CONSOMME la forge (craftReady).
 *  Renvoie l'objet créé, ou null si le plafond est déjà atteint (garde-fou).
 *  (Sartay, 18/11/2026) Valeurs BORNÉES (sanitizePiece : pct 10–40, précision 20–100, PV à 100) ; la nouvelle pièce devient la
 *  SEULE équipée de son Daemon (une pièce déjà équipée sur lui est rangée au sac, jamais supprimée) ; pièce PV : les PV en plus
 *  sont donnés tout de suite ; forge refusée dans une bulle de rejeu. */
export function addCraftedItem(input: { stat: CraftStat; pct: number; precision: number; boundUid: string; boundName: string; boundSpeciesId: string; name: string }): CraftedItem | null {
    if (activeWorld === "replay") return null
    if (pieceLockedByListing(input.boundUid)) return null // engagé sur l'étal : sa pièce est figée avec la photo (D3)
    if (craftCapReached()) return null
    const piece = sanitizePiece(input)
    if (!piece) return null
    const n = getCraftsUsed()
    const item: CraftedItem = {
        id: uniqueCraftedItemId(`sig_${n}_${input.boundUid.slice(0, 6)}`, st.craftedItems ?? []), // UNIQUE (cf. data/artisane : collisions historiques)
        name: input.name, stat: piece.stat, pct: piece.pct, precision: piece.precision,
        boundUid: input.boundUid, boundName: input.boundName, boundSpeciesId: input.boundSpeciesId, equipped: true,
    }
    const items = [...(st.craftedItems ?? []).map((c) => (c.equipped && c.boundUid === input.boundUid ? { ...c, equipped: false } : c)), item]
    const before = st.team.find((m) => m.uid === input.boundUid) ?? st.pc.find((m) => m.uid === input.boundUid)
    // 1 SEUL OBJET par Daemon : la pièce forgée est ÉQUIPÉE d'office → l'objet tenu éventuel retourne au sac.
    const freed = freeHeldSlot(input.boundUid)
    const fit = refitPieces(freed.team, freed.pc, items, input.boundUid, before)
    st = { ...st, craftedItems: items, items: freed.items, craftsUsed: n + 1, craftReady: false, team: fit.team, pc: fit.pc }
    emit()
    return item
}
/** ARTISANE — libère le slot d'objet TENU d'un Daemon (l'objet retourne au sac). Sert à garantir la règle
 *  « 1 seul objet par Daemon normal » quand on lui équipe une pièce de l'Artisane. Une FUSION échappe à cette
 *  règle : elle hérite légitimement des objets de ses DEUX parents (heldItem + heldItem2). */
function freeHeldSlot(uid: string): { items: Record<string, number>; team: MonInstance[]; pc: MonInstance[] } {
    const mon = st.team.find((m) => m.uid === uid) ?? st.pc.find((m) => m.uid === uid)
    if (!mon?.heldItem) return { items: st.items, team: st.team, pc: st.pc }
    const items = { ...st.items, [mon.heldItem]: (st.items[mon.heldItem] ?? 0) + 1 }
    const strip = (m: MonInstance): MonInstance => (m.uid === uid ? { ...m, heldItem: undefined } : m)
    return { items, team: st.team.map(strip), pc: st.pc.map(strip) }
}

/** ARTISANE — la pièce ÉQUIPÉE sur ce Daemon, ou undefined. Sert (a) au verrou « 1 seul objet » dans
 *  equipHeldItem et (b) à l'AFFICHAGE de la pièce sur la fiche du Daemon (nom, stat, %, précision). */
export function equippedCraftedItem(uid: string): CraftedItem | undefined {
    return (st.craftedItems ?? []).find((c) => c.boundUid === uid && c.equipped)
}
/** (Dés)équipe un objet signature. Équiper un objet DÉSÉQUIPE tout autre objet du MÊME Daemon (1 seul actif par uid). */
export function setCraftedItemEquipped(id: string, equipped: boolean) {
    const cur = st.craftedItems ?? []
    const target = cur.find((c) => c.id === id)
    if (!target) return
    if (pieceLockedByListing(target.boundUid)) return // engagé sur l'étal : sa pièce est figée avec la photo (D3)
    const items = cur.map((c) => {
        if (c.id === id) return { ...c, equipped }
        if (equipped && c.boundUid === target.boundUid) return { ...c, equipped: false }
        return c
    })
    // 1 SEUL OBJET par Daemon : équiper la pièce de l'Artisane rend au sac l'objet tenu classique.
    const before = st.team.find((m) => m.uid === target.boundUid) ?? st.pc.find((m) => m.uid === target.boundUid)
    const freed = equipped ? freeHeldSlot(target.boundUid) : { items: st.items, team: st.team, pc: st.pc }
    // (Sartay, 18/11/2026) PV qui suivent le PV max : pièce PV équipée → PV en plus donnés tout de suite ; retirée → plafonnés.
    const fit = refitPieces(freed.team, freed.pc, items, target.boundUid, before)
    st = { ...st, craftedItems: items, items: freed.items, team: fit.team, pc: fit.pc }
    emit()
}

// ── ARTISANE — LA PIÈCE PART AVEC SON DAEMON (décision D3 de Sartay, 18/11/2026) ─────────────────────────────────────────
// Échange direct (casino) et Grand Marchand : la pièce voyage avec le Daemon — le RECEVEUR en reçoit une neuve dans SON sac,
// liée au Daemon reçu et équipée ; le DONNEUR la perd au moment où le Daemon part (échange exécuté, vente conclue), jamais
// si l'échange échoue ou s'annule. Relâcher, ou céder le Daemon à un PNJ (trocs de PNJ), DÉTRUIT la pièce. Le compteur à vie
// `craftsUsed` ne bouge jamais, ni chez l'un ni chez l'autre. Le Voleur ne vole toujours pas un porteur (thiefProtectedUids).

/** La pièce de l'Artisane que porte ce Daemon (équipée, liée à son uid), sous la forme qui VOYAGE avec lui (nom, stat, %,
 *  précision forgée — bornés), ou undefined. Sert aux confirmations (« Sa pièce de l'Artisane (X)… ») et aux échanges. */
export function carriedPiece(uid: string): TradePiece | undefined {
    return sanitizeTradePiece(equippedCraftedItemOf(st.craftedItems, uid))
}
/** Charge utile d'un Daemon qui PART chez un autre joueur (offre au casino, dépôt sur l'étal, proposition) : le Daemon sans
 *  aucun champ de pièce + sa pièce explicite et bornée s'il en porte une (cf. data/artisane.tradePayload). */
export function tradePayloadOf(mon: MonInstance): { mon: MonInstance; piece?: TradePiece } {
    return tradePayload(mon, st.craftedItems)
}
/** Un Daemon engagé sur l'étal du Grand Marchand (ou dans une offre) garde la pièce de sa photo : ni forge ni (dés)équipement
 *  jusqu'à l'échange conclu ou au retrait (sinon le receveur recevrait une pièce que le donneur garderait, ou l'inverse). */
function pieceLockedByListing(uid: string): boolean {
    return st.pc.some((m) => m.uid === uid && m.tradeState === "listed")
}
/** Le Daemon `uid` QUITTE le joueur (échangé, vendu, relâché, cédé à un PNJ) : sa pièce équipée sort du sac — les pièces
 *  rangées (non équipées) restent. Le compteur à vie est figé AVANT (craftsUsedFloor) : retirer une pièce ne rend aucune forge.
 *  Rien à faire (mêmes références) s'il n'en porte pas. */
function withoutDepartedPiece(s: PlayerState, uid: string): { craftedItems: CraftedItem[] | undefined; craftsUsed: number | undefined } {
    const items = s.craftedItems
    const eq = equippedCraftedItemOf(items, uid)
    if (!items || !eq) return { craftedItems: items, craftsUsed: s.craftsUsed }
    return { craftedItems: items.filter((c) => c !== eq), craftsUsed: craftsUsedFloor(s.craftsUsed, items) }
}
/** Le Daemon `got` ARRIVE (déjà avec son uid d'ici) avec la pièce de transport `raw` : si elle est valide, une pièce NEUVE
 *  (id unique, mêmes nom/stat/%/précision, `traded` : hors compteur à vie) entre au sac, liée à lui et ÉQUIPÉE (toute autre
 *  pièce équipée sur ce même uid est rangée) ; règle « 1 seul objet » : son objet tenu classique retourne au sac. Sans pièce,
 *  ses PV sont seulement plafonnés à son vrai PV max (un PV de pièce venu de l'autre dresseur ne reste pas). */
function withReceivedPiece(items: CraftedItem[] | undefined, bag: Record<string, number>, got: MonInstance, raw: unknown): { craftedItems: CraftedItem[] | undefined; items: Record<string, number>; mon: MonInstance } {
    const p = sanitizeTradePiece(raw)
    if (!p) return { craftedItems: items, items: bag, mon: capHpToMax(got) }
    const cur = items ?? []
    const item: CraftedItem = {
        id: uniqueCraftedItemId(`sig_trade_${got.uid}`, cur),
        name: p.name, stat: p.stat, pct: p.pct, precision: p.precision,
        boundUid: got.uid, boundName: got.nickname || getSpecies(got.speciesId)?.name || got.speciesId, boundSpeciesId: got.speciesId,
        equipped: true, traded: true,
    }
    const craftedItems = [...cur.map((c) => (c.equipped && c.boundUid === got.uid ? { ...c, equipped: false } : c)), item]
    if (!got.heldItem) return { craftedItems, items: bag, mon: got }
    return { craftedItems, items: { ...bag, [got.heldItem]: (bag[got.heldItem] ?? 0) + 1 }, mon: { ...got, heldItem: undefined } }
}
/** LIGUE DE FUSION — (dés)active l'inclusion de MÉGAMONARX dans l'équipe de Ligue (1 slot). */
export function setMegaInLigue(on: boolean) { st = { ...st, megaInLigue: on }; emit() }
/** HAUT FAIT Ligue de Fusion — défaites cumulées sur un palier (bronze/argent/or). */
export function getFusionLeagueDefeats(tier: string): number { return st.fusionLeagueDefeats?.[tier] ?? 0 }
/** Enregistre une DÉFAITE en Ligue de Fusion sur le palier donné (barème du badge de complétion : + de défaites = - de points). */
export function recordFusionLeagueDefeat(tier: string) {
    const cur = st.fusionLeagueDefeats ?? {}
    st = { ...st, fusionLeagueDefeats: { ...cur, [tier]: (cur[tier] ?? 0) + 1 } }
    emit()
}
// CT DU MAÎTRE (Dôme / Usine / Tour) — le champion de chaque facilité en choisit UNE, jamais 2× la même.
const MASTER_CT_MARKER: Record<string, string> = { dome: "dome_master_ct", tour: "tour_master_ct", usine: "usine_master_ct" }
/** Champion du Dôme = les 11 tiers vaincus (les 4 Dan inclus). */
export function isDomeChampion(): boolean { return st.domeChampionships >= 11 }
/** Les CT-maître ENCORE au choix (celles pas déjà possédées). Vide = le joueur les a toutes. */
export function availableMasterCtIds(): string[] { return MASTER_CT_IDS.filter((id) => !st.ownedCts.includes(id) && !st.boughtCts.includes(id)) }
/** A-t-on déjà réclamé la CT-maître de cette facilité (dome/tour/usine) ? */
export function isMasterCtClaimed(facility: string): boolean { return st.defeatedTrainers.includes(MASTER_CT_MARKER[facility] ?? "") }
/** Réclame la CT-maître d'une facilité : octroie la CT (grantCt) + pose le marqueur (1 seule fois par facilité). */
export function claimMasterCt(ctId: string, facility: string): boolean {
    const marker = MASTER_CT_MARKER[facility]
    if (!marker || isMasterCtClaimed(facility) || !MASTER_CT_IDS.includes(ctId) || st.ownedCts.includes(ctId)) return false
    grantCt(ctId)
    markTrainerDefeated(marker)
    return true
}
/** OBJETS TENUS ENNEMIS — marque une tentative de Ligue de Fusion pour `today` (YYYY-MM-DD) ; renvoie TRUE si c'est
 *  la PREMIÈRE du jour (→ baies ennemies actives en argent). En or les baies sont toujours actives (géré à l'appel). */
export function beginFusionLeagueTry(today: string): boolean {
    const first = st.fusionLeagueTryDate !== today
    if (first) { st = { ...st, fusionLeagueTryDate: today }; emit() }
    return first
}
/** SALLE ULTIME — GÈLE le roster de fusion (parents résolus depuis team+pc, à plat [a,b,a,b,…]) qui vient de boucler
 *  `tier`. Reconstruit TON reflet plus tard (argent affronte le bronze, or l'argent). Clone profond → immuable. */
export function snapshotFusionChampionRoster(tier: string) {
    const all = [...st.team, ...st.pc]
    const clone = (m: MonInstance) => JSON.parse(JSON.stringify(m)) as MonInstance
    const flat: MonInstance[] = []
    for (const p of st.fusionRoster) {
        const a = all.find((m) => m.uid === p.a), b = all.find((m) => m.uid === p.b)
        if (a && b) flat.push(clone(a), clone(b))
    }
    // FIABILISATION (fix reflet OR) : si fusionRoster est vide/illisible (vieille save, équipe modifiée en cours), on
    //   retombe sur l'ÉQUIPE-GAUNTLET VAINQUEUR — chaque fusion porte ses parents (fusionParents) → source de vérité.
    if (!flat.length) {
        for (const f of getGauntletTeam() ?? []) {
            const par = (f.instance as { fusionParents?: [string, string] }).fusionParents
            const a = par && all.find((m) => m.uid === par[0]), b = par && all.find((m) => m.uid === par[1])
            if (a && b) flat.push(clone(a), clone(b))
        }
    }
    if (!flat.length) return
    // ARTISANE : boucler un palier de Ligue de Fusion RÉARME la forge (« rebattre une Ligue entre deux crafts »).
    st = { ...st, fusionChampionRoster: { ...(st.fusionChampionRoster ?? {}), [tier]: flat }, craftReady: true }
    emit()
}
/** Le roster de fusion gelé d'un palier (parents à plat [a,b,a,b,…]) — vide si aucun sacre de ce palier. */
/** REFLET — gèle l'AVATAR du joueur pour ce palier (au moment où il abat le boss, donc juste avant la salle
 *  ultime). Idempotent : on n'écrase pas une photo déjà prise. Sans avatar choisi, rien n'est posé (repli emoji). */
export function snapshotFusionChampionAvatar(tier: string) {
    const cur = st.fusionChampionAvatar ?? {}
    if (cur[tier] || !st.chosenAvatar) return
    st = { ...st, fusionChampionAvatar: { ...cur, [tier]: st.chosenAvatar } }
    emit()
}
/** Avatar gelé au sacre de ce palier, ou undefined (vieilles saves / aucun avatar choisi). */
export function getFusionChampionAvatar(tier: string): string | undefined {
    return st.fusionChampionAvatar?.[tier]
}
export function getFusionChampionRoster(tier: string): MonInstance[] { return st.fusionChampionRoster?.[tier] ?? [] }

/**
 * Banque les reps réelles en ÉNERGIE, INSTANTANÉMENT (high-water mark) : crédite le
 * DELTA entre le total cumulé des reps (incluant aujourd'hui, en direct) et ce qui a
 * déjà été banqué → aujourd'hui compte tout de suite, les jours non joués ne sont
 * jamais perdus, zéro double-crédit (idempotent). 1re fois : pic initialisé au "total
 * d'hier" (le passé est déjà banqué par l'ancien système → pas de crédit rétroactif).
 */
export function bankReps(totalToDate: number, throughYesterday: number, today?: string) {
    // RUN 3 : les vraies pompes ne donnent PAS d'énergie (elles comptent pour les points Saiyan uniquement).
    // Le high-water mark réel reste porté par les mondes run 1 / run 2 → conservé à la fusion. (rejeu run 3 idem)
    if (runMode() === "run3") return
    // PARRAINAGE easy/debutant : énergie DÉCOUPLÉE des vrais reps (pool à remplissages) → pas de crédit reps.
    //   Le mode "fun" NE BANQUE PLUS les vrais reps (l'encodage muscu est retiré) : son énergie vient du don de
    //   départ 1000⚡, du cadeau Chen et des DÉFIS in-game. Seul "normal" (les 7 potes) banque les vraies pompes.
    if (gameMode !== "normal") return
    const tot = Math.max(0, Math.floor(totalToDate))
    let banked = st.repsBankedTotal
    if (banked < 0) banked = Math.max(0, Math.floor(throughYesterday)) // init migration / 1re fois
    let delta = Math.max(0, tot - banked)
    // DÉFI 3 (labo) : « énergies de demain ×N » le jour cible (respecte le plafond repsCap).
    // Multiplie le DELTA banqué ce jour-là ; le flag reste inerte les autres jours (date ≠ today).
    const d = st.labDefi
    if (today && d.tomorrowEnergyMult > 1 && d.tomorrowEnergyDate && today === d.tomorrowEnergyDate) {
        delta = delta * d.tomorrowEnergyMult
    }
    const beforeBank = st.reps
    st = { ...st, reps: Math.min(st.repsCap, st.reps + delta), repsBankedTotal: Math.max(banked, tot) }
    logEnergyIncome("🏋️ Sport (tes reps)", st.reps - beforeBank) // JOURNAL : source d'énergie #1
    emit()
}

/** Cadeau de bienvenue : +100 énergie, UNE seule fois par joueur (à l'arrivée dans le Ch.2). */
export function claimWelcomeGift() {
    if (st.welcomeGift) return
    const before = st.reps
    st = { ...st, welcomeGift: true, reps: Math.min(st.repsCap, st.reps + 100) }
    logEnergyIncome("🎁 Cadeau de bienvenue", st.reps - before)
    emit()
}

/** La 1re partie de poker (tuto solo) est jouée : les suivantes passeront à la vraie table multi. Idempotent. */
export function markPokerFirstGameDone() {
    if (st.pokerFirstGameDone) return
    st = { ...st, pokerFirstGameDone: true }
    emit()
}
export function isPokerFirstGameDone(): boolean { return st.pokerFirstGameDone }

// === CASH QUOTIDIEN vs les boss (persistant à la journée, reset à minuit) ===
/** Début d'une partie cash : ouvre (ou reprend) la journée. Le tapis donné à chaque boss = le MENU DE LA SEMAINE pour
 *  ta jauge, FIXÉ à ta 1re assise du jour (avant le 20/10/2026 : ton 1er buy-in, et rien ne bornait les suivants →
 *  « 5 000 contre des boss à 40 »). Une save d'avant le menu repart sur le menu (cf. cashGame.openCashDay).
 *  Renvoie le tapis du jour + les tapis boss persistés (nom → reps ; 0 = ruiné/out). */
export function beginPokerCashGame(today: string, gauge: number): { cap: number; bossStacks: Record<string, number> } {
    const day = openCashDay({ date: st.pokerCashDate, cap: st.pokerCashCap, bossStacks: st.pokerBossStacks }, today, gauge)
    st = { ...st, pokerCashDate: day.date, pokerCashCap: day.cap, pokerBossStacks: day.bossStacks }
    return { cap: day.cap, bossStacks: { ...day.bossStacks } }
}
// ════════════════ CASINO — PLAFOND NET QUOTIDIEN (poker cash, roulette, blackjack, tuto) ════════════════
const casinoDayKey = () => new Date().toISOString().slice(0, 10)
/** NET déjà réglé AUJOURD'HUI contre la maison (signé). Un autre jour enregistré → 0. */
export function casinoNetToday(): number { return st.casinoNetDate === casinoDayKey() ? (st.casinoNetToday ?? 0) : 0 }
/** Marge de gain restante aujourd'hui (≥ 0). */
export function casinoAllowanceLeft(): number { return cashAllowanceLeft(casinoNetToday()) }
/** Règle un résultat NET contre la maison : une perte (déjà débitée à la mise) compte en négatif ; un gain est crédité
 *  INTÉGRALEMENT dans la marge du jour (creditReps, jamais tronqué par le cap), l'excédent est REPRIS (« la maison
 *  plafonne »). Journalise le gain sous `source`. Renvoie ce qui a été crédité et ce qui a été repris. */
export function settleCasinoNet(source: string, net: number): { credit: number; taken: number } {
    const r = settleDailyCashout(net, casinoNetToday())
    st = { ...st, casinoNetDate: casinoDayKey(), casinoNetToday: r.netToday }
    if (r.credit > 0) { creditReps(r.credit); logEnergyIncome(source, r.credit) }
    emit()
    return { credit: r.credit, taken: r.taken }
}
/** Persiste les tapis finaux des boss après une partie cash (0 = ruiné → out pour la journée). */
export function savePokerBossStacks(stacks: Record<string, number>) {
    st = { ...st, pokerBossStacks: { ...stacks } }
    emit()
}

// === STATISTIQUES DE PARTIE (per-world) ===
/** Incrémente un compteur de stats. NE déclenche PAS de re-render (lu à l'ouverture du panneau) →
 *  coût nul par pas/attaque ; l'update est embarqué dans la prochaine écriture de save. */
export function bumpStat(key: keyof YellowStats, n = 1) {
    if (!Number.isFinite(n) || n <= 0) return
    st = { ...st, stats: { ...st.stats, [key]: (st.stats[key] ?? 0) + Math.floor(n) } }
}
export function getStats(): YellowStats { return st.stats }
/** Compte un ÉCHANGE entre JOUEURS (Casino) — alimente le haut-fait trade_player. À appeler UNIQUEMENT au point
 *  d'échange joueur↔joueur (jamais les échanges PNJ). Forward-only : les échanges passés ne sont pas reconstituables. */
export function recordPlayerTrade() { bumpStat("playerTrades") }
/** Met à jour un compteur de stats en gardant le MAXIMUM observé (ex. meilleur score /1000 du run 2, car la note
 *  n'est pas monotone). Comme bumpStat : pas d'emit ; la valeur est embarquée dans la prochaine écriture de save.
 *  Renvoie true si un nouveau record vient d'être posé (pour déclencher une sauvegarde immédiate au besoin). */
export function recordStatMax(key: keyof YellowStats, value: number): boolean {
    if (!Number.isFinite(value) || value <= (st.stats[key] ?? 0)) return false
    st = { ...st, stats: { ...st.stats, [key]: Math.floor(value) } }
    return true
}

/** RUN 2 — incrémente le compteur de potions de Ligue (champ top-level, hors YellowStats). Pas d'emit (comme bumpStat). */
export function bumpLeaguePotions(n = 1) {
    if (!Number.isFinite(n) || n <= 0) return
    st = { ...st, leaguePotions: st.leaguePotions + Math.floor(n) }
}
/** RUN 2 — accumule le temps de jeu ACTIF (ms). Pas d'emit (lu en direct à l'ouverture du panneau). */
export function bumpPlaytime(ms: number) {
    if (!Number.isFinite(ms) || ms <= 0) return
    st = { ...st, playtimeMs: st.playtimeMs + Math.floor(ms) }
}

// === CADEAU DU DIEU SPAG (événementiel, one-shot) ===

/** Message de cadeau en attente d'affichage (toast). Transient, non persisté. */
let pendingGiftMessage: string | null = null

/**
 * Cadeau du DIEU SPAG : +150 énergie, UNE seule fois par joueur (flag `spagGift` persisté).
 * Crédité après hydratation (cf. saveManager) pour ne pas être écrasé. Plafonné par repsCap :
 * si la jauge déborde, on le signale quand même (message "batterie pleine").
 */
export function claimSpagGift() {
    if (st.spagGift) return
    const before = st.reps
    st = { ...st, spagGift: true, reps: Math.min(st.repsCap, st.reps + 150) }
    const gained = st.reps - before
    logEnergyIncome("🍝 Dieu Spaghetti", gained)
    pendingGiftMessage = gained > 0
        ? `🍝 Le DIEU SPAG te bénit : +${gained} d'énergie offerte ! Régale-toi, mortel.`
        : `🍝 Le DIEU SPAG voulait t'offrir 150 d'énergie… mais ta jauge déborde déjà ! 🤌`
    emit()
}

/** Récupère (et efface) le message de cadeau en attente, pour l'afficher en toast côté UI. */
export function consumeGiftMessage(): string | null {
    const m = pendingGiftMessage
    pendingGiftMessage = null
    return m
}

/**
 * Cadeau du DIEU DES PÂTES (poster mural du Centre) : +100 énergie, UNE seule fois par joueur
 * (flag `pastaGodGift` persisté → anti-exploit du clic en boucle). Renvoie true si le don a eu
 * lieu (le dialogue varie selon). Plafonné par repsCap.
 */
export function claimPastaGodGift(): boolean {
    if (st.pastaGodGift) return false
    const before = st.reps
    st = { ...st, pastaGodGift: true, reps: Math.min(st.repsCap, st.reps + 100) }
    logEnergyIncome("🍝 Dieu des Pâtes", st.reps - before)
    emit()
    return true
}

/**
 * Enregistre une victoire sur le sbire : +1 au compteur du jour ET au cumul.
 * Renvoie le numéro de victoire TOTAL (1-indexé) → choix de l'explication app.
 */
export function recordSbireWin(): number {
    const winsTotal = st.sbireWinsTotal + 1
    st = { ...st, sbireDefeatsToday: st.sbireDefeatsToday + 1, sbireWinsTotal: winsTotal }
    emit()
    return winsTotal
}

/** COMBATS vs équipes de JOUEURS du palmarès (champ:, ×1,5 XP) — cap 3/jour (anti-cadeau). On compte les LANCEMENTS
 *  (pas les victoires) → un joueur qui perd ne peut pas relancer à l'infini. */
export const MAX_CHAMP_BATTLES_PER_DAY = 3
export function champBattlesLeft(): number { return Math.max(0, MAX_CHAMP_BATTLES_PER_DAY - (st.champBattlesToday ?? 0)) }
export function recordChampBattle(): void { st = { ...st, champBattlesToday: (st.champBattlesToday ?? 0) + 1 }; emit() }

// ── DAEMOMANIAQUE (guide de capture post-run-3) : 5 consultations GRATUITES/jour, puis payant en énergie. ──
export const FREE_CONSULTS_PER_DAY = 5
export const CONSULT_COST = 50 // énergie par consultation au-delà des 5 gratuites du jour
/** Une consultation : gratuite si < 5 aujourd'hui, sinon débite CONSULT_COST reps. { ok:false, reason:"reps" } si solde
 *  insuffisant. spendReps garde le solde + emit. consultsToday se reset au tick quotidien (creditDailyReps). */
export function consultDaemomaniaque(): { ok: boolean; paid: boolean; reason?: "reps" } {
    const used = st.consultsToday ?? 0
    if (used < FREE_CONSULTS_PER_DAY) {
        st = { ...st, consultsToday: used + 1 }
        emit()
        return { ok: true, paid: false }
    }
    if (!spendReps(CONSULT_COST)) return { ok: false, paid: false, reason: "reps" }
    st = { ...st, consultsToday: used + 1 }
    emit()
    return { ok: true, paid: true }
}
/** Consultations restantes GRATUITES aujourd'hui (0-5), pour l'UI. */
export function freeConsultsLeft(): number {
    return Math.max(0, FREE_CONSULTS_PER_DAY - (st.consultsToday ?? 0))
}

// ── DAEMOMANIAQUE — COMPARAISON équipe vs Pokédex : coût = base(palier dex) × 1,5^(comparaisons payantes du jour). ──
export const COMPARISON_GROWTH = 1.5
/** Prix de la PROCHAINE comparaison payante pour un coût de base donné (palier dex) : base × 1,5^(comparaisons du jour).
 *  Comparer deux Daemons de SON équipe est gratuit (ne passe jamais par ici). Reset chaque nuit (creditDailyReps). */
export function comparisonConsultPrice(base: number): number {
    return Math.round(Math.max(0, Math.floor(base)) * COMPARISON_GROWTH ** (st.comparisonConsultsToday ?? 0))
}
/** Combien de comparaisons payantes déjà faites aujourd'hui (pour l'UI : « ×1,5 à chaque fois »). */
export function comparisonConsultsUsed(): number { return st.comparisonConsultsToday ?? 0 }
/** Réalise une comparaison PAYANTE : débite `comparisonConsultPrice(base)` puis incrémente le compteur du jour.
 *  { ok:false, reason:"reps" } si solde insuffisant (rien débité, compteur inchangé). */
export function payComparison(base: number): { ok: boolean; cost: number; reason?: "reps" } {
    const cost = comparisonConsultPrice(base)
    if (cost > 0 && !spendReps(cost)) return { ok: false, cost, reason: "reps" }
    st = { ...st, comparisonConsultsToday: (st.comparisonConsultsToday ?? 0) + 1 }
    emit()
    return { ok: true, cost }
}

// === RÉPUTATION PvP ===

/** Enregistre l'issue d'un match PvP. "forfeit" = j'ai abandonné (compté en défaite aussi). */
export function recordPvpResult(result: "win" | "loss" | "forfeit") {
    const s = st.pvpStats
    const next: PvpStats = { ...s, daemonUse: { ...s.daemonUse }, moveUse: { ...s.moveUse } }
    if (result === "win") next.wins += 1
    else if (result === "loss") next.losses += 1
    else { next.forfeits += 1; next.losses += 1 }
    st = { ...st, pvpStats: next }
    emit()
}

/** Comptabilise l'usage d'un Daemon (+ d'une attaque) en PvP → fétiche / favorite. */
export function recordPvpUse(speciesId: string, moveId?: string) {
    const s = st.pvpStats
    const daemonUse = { ...s.daemonUse, [speciesId]: (s.daemonUse[speciesId] ?? 0) + 1 }
    const moveUse = moveId ? { ...s.moveUse, [moveId]: (s.moveUse[moveId] ?? 0) + 1 } : s.moveUse
    st = { ...st, pvpStats: { ...s, daemonUse, moveUse } }
    emit()
}

/** Cumule les dégâts infligés PAR chaque Daemon (speciesId → total) sur un match PvP → top-5 « plus gros dégâts ».
 *  `byDaemon` = accumulateur du camp du joueur pour CE combat (fourni par battleStore en fin de duel). Non rétroactif. */
export function recordPvpDamage(byDaemon: Record<string, number>) {
    if (!byDaemon || Object.keys(byDaemon).length === 0) return
    const s = st.pvpStats
    const dmgByDaemon = { ...(s.dmgByDaemon ?? {}) }
    for (const [sid, amount] of Object.entries(byDaemon)) {
        if (typeof amount === "number" && amount > 0) dmgByDaemon[sid] = (dmgByDaemon[sid] ?? 0) + Math.floor(amount)
    }
    st = { ...st, pvpStats: { ...s, dmgByDaemon } }
    emit()
}

/** DÔME UNIQUEMENT — usage d'un Daemon/attaque dans un tournoi du Dôme (appelé par battleStore seulement si
 *  trainerId "frontier:DOME"). Alimente les « fétiches du Dôme » (≠ pvpStats global). */
export function recordDomeUse(speciesId: string, moveId?: string) {
    const s = st.domeStats ?? emptyDomeStats()
    const daemonUse = { ...s.daemonUse, [speciesId]: (s.daemonUse[speciesId] ?? 0) + 1 }
    const moveUse = moveId ? { ...s.moveUse, [moveId]: (s.moveUse[moveId] ?? 0) + 1 } : s.moveUse
    st = { ...st, domeStats: { ...s, daemonUse, moveUse } }
    emit()
}
/** TOUR / USINE — usage d'un Daemon et d'une attaque dans un combat de la salle (appelé par battleStore, chemin solo). */
export function recordFrontierUse(facility: "TOWER" | "FACTORY", speciesId: string, moveId?: string) {
    const key = facility === "TOWER" ? "towerStats" : "factoryStats"
    const s = st[key] ?? emptyDomeStats()
    const daemonUse = { ...s.daemonUse, [speciesId]: (s.daemonUse[speciesId] ?? 0) + 1 }
    const moveUse = moveId ? { ...s.moveUse, [moveId]: (s.moveUse[moveId] ?? 0) + 1 } : s.moveUse
    st = { ...st, [key]: { ...s, daemonUse, moveUse } }
    emit()
}
/** TOUR / USINE — issue d'UN combat de la salle (une victoire ou la défaite qui clôt la série). */
export function recordFrontierResult(facility: "TOWER" | "FACTORY", won: boolean) {
    const key = facility === "TOWER" ? "towerStats" : "factoryStats"
    const s = st[key] ?? emptyDomeStats()
    st = { ...st, [key]: { ...s, daemonUse: { ...s.daemonUse }, moveUse: { ...s.moveUse }, wins: s.wins + (won ? 1 : 0), losses: s.losses + (won ? 0 : 1) } }
    emit()
}
/** DÔME UNIQUEMENT — issue d'un TOURNOI (win = remporté ; loss = éliminé/finale perdue). */
export function recordDomeResult(won: boolean) {
    const s = st.domeStats ?? emptyDomeStats()
    st = { ...st, domeStats: { ...s, daemonUse: { ...s.daemonUse }, moveUse: { ...s.moveUse }, wins: s.wins + (won ? 1 : 0), losses: s.losses + (won ? 0 : 1) } }
    emit()
}
/** DÔME — bilan par tier (wins/losses AVANT l'attempt courant), pour les malus anti-farm. Défaut {0,0}. */
export function getDomeTierRecord(tier: string): { wins: number; losses: number } {
    return st.domeTierRecord?.[tier] ?? { wins: 0, losses: 0 }
}
/** DÔME — enregistre l'issue d'un tournoi POUR CE TIER (win → wins++, loss → losses++). Alimente les malus. */
export function recordDomeTierResult(tier: string, won: boolean) {
    const cur = st.domeTierRecord?.[tier] ?? { wins: 0, losses: 0 }
    st = { ...st, domeTierRecord: { ...(st.domeTierRecord ?? {}), [tier]: { wins: cur.wins + (won ? 1 : 0), losses: cur.losses + (won ? 0 : 1) } } }
    emit()
}

function topKey(rec: Record<string, number>): string | null {
    let best: string | null = null, max = -1
    for (const [k, v] of Object.entries(rec)) if (v > max) { max = v; best = k }
    return best
}
/** Daemon fétiche (le plus envoyé en PvP), ou null. */
export function favoriteDaemon(): string | null { return topKey(st.pvpStats.daemonUse) }
/** Attaque favorite (la plus utilisée en PvP), ou null. */
export function favoriteMove(): string | null { return topKey(st.pvpStats.moveUse) }

// === ACE (rival) ===
/** Pic de niveau mémorisé + box des contres (pour construire son équipe au combat). */
export function getAceState(): { peak: number; box: Record<string, number> } {
    return { peak: st.acePeakLevel, box: st.aceBox }
}
/** Taille d'équipe d'ACE : max(pic, taille du joueur), plancher 3 (les 3 panthères), cliquet → ne redescend jamais. */
export function aceTeamSizeFor(playerTeamSize: number): number {
    const want = Math.max(1, Math.min(6, Math.floor(playerTeamSize)))
    const size = Math.max(st.aceTeamSizePeak, 3, want)
    if (size !== st.aceTeamSizePeak) { st = { ...st, aceTeamSizePeak: size }; emit() }
    return size
}
/** Nombre de défaites d'ACE infligées par ce joueur. */
export function aceWinsCount(): number { return st.aceWins }
/**
 * Niveau de combat d'ACE — CLIQUET. ACE ne monte ses Daemons de niveau QU'À sa défaite
 * (recordAceDefeat ratchete acePeakLevel) ; entre deux défaites son niveau est FIGÉ, quelle
 * que soit la progression du joueur. À la TOUTE PREMIÈRE rencontre (pic jamais posé), on fige
 * le pic à « ton meilleur + ACE_EASY_START » (un poil facile) puis il ne bouge plus jusqu'à ce
 * que tu le battes. (Corrige le bug : avant, son niveau se recalibrait à CHAQUE rencontre.)
 */
export function aceBattleLevel(playerBestLevel: number): number {
    if (st.acePeakLevel <= 0) {
        const init = Math.max(1, Math.min(MAX_LEVEL, Math.floor(playerBestLevel) + ACE_EASY_START))
        st = { ...st, acePeakLevel: init }
        emit()
    }
    return st.acePeakLevel
}
/** VŒU GÉNIE (Rob) — « ACE 7×/jour » : marqueur PERMANENT qui permet d'ENCHAÎNER les combats d'ACE (au lieu d'1
 *  victoire/jour) jusqu'à décrocher le Panthéon (7 victoires). CONTREPARTIE : perdre remet la SÉRIE à zéro (cf.
 *  recordAceStreakLoss) → il faut 7 victoires D'AFFILÉE. */
export const ACE_DAILY_CAP_MARKER = "ace_daily_cap_boost"

/** 📟 VŒU « équipe de 7 » (Task1) — marqueur qui débloque l'APPEL MINITEL : une fois par combat, le joueur arme
 *  l'appel ; à la chute de son DERNIER Daemon, un 7e surgit (tiré au hasard du PC ; en Ligue de Fusion, une fusion
 *  créée non engagée). Le hasard est la seule contrepartie. PvE uniquement (armMinitel refuse le PvP → pas de désync). */
export const MINITEL_UNLOCK_MARKER = "minitel_unlocked"
/** 🧞 VŒU DE GASS (27/10/2026) — « mes Daemons se soignent à la fin de chaque combat », accordé CONTRE LES SAUVAGES seulement :
 *  marqueur permanent (rejoué dans les autres mondes, cf. GENIE_PERSISTENT_EFFECT_KINDS) lu par battleStore.finishBattle. */
export const WILD_HEAL_MARKER = "genie_wild_heal"
export function hasWildHealPerk(): boolean { return st.defeatedTrainers.includes(WILD_HEAL_MARKER) }
/** Le joueur a-t-il débloqué l'appel MINITEL (vœu accepté) ? */
export function isMinitelUnlocked(): boolean { return st.defeatedTrainers.includes(MINITEL_UNLOCK_MARKER) }

/** ACE affrontable maintenant ? Historique : 1 VICTOIRE/jour (retry libre si on perd). Avec le vœu « ACE 7×/jour »
 *  (marqueur, ex. Rob) : enchaînable tant que la SÉRIE (aceWins) n'a pas atteint 7 — une défaite la remet à zéro. */
export function aceAvailableToday(): boolean {
    if (st.creditedThrough === "") return true
    if (st.defeatedTrainers.includes(ACE_DAILY_CAP_MARKER)) return st.aceWins < ACE_PANTHEON_WIN // boosté : jusqu'au Panthéon (7 d'affilée)
    if (runMode() === "run3") return aceRun3WinsToday() < ACE_RUN3_DAILY_CAP // RUN 3 : 3 victoires par jour (le concours se speedrunne)
    return st.aceDefeatedDate !== st.creditedThrough // règle historique (inchangée pour tous les autres joueurs)
}
/** RUN 3 (Sartay 26/10/2026 : « 7 jours pour battre ACE, c'est trop long en run 3 ») : jusqu'à 3 VICTOIRES par jour,
 *  comptées par un marqueur journalier (`ace_r3_<date>_<n>`, un seul à la fois via setDailyMarker). Rejeu run 3 inclus. */
export const ACE_RUN3_DAILY_CAP = 3
const ACE_RUN3_DAILY_PREFIX = "ace_r3_"
export function aceRun3WinsToday(): number {
    const head = `${ACE_RUN3_DAILY_PREFIX}${st.creditedThrough}_`
    const m = st.defeatedTrainers.find((t) => t.startsWith(head))
    return m ? (Number(m.slice(head.length)) || 0) : 0
}

// ═══════ VŒU « CAPTURES GARANTIES » (Kingme, 26/10/2026 — offert sans contrepartie, décision Sartay) ═══════
// N prochains lancers de Ball = capture à COUP SÛR (toute Ball, tout sauvage, même à pleins PV ; les fusions gardent leur
// Fusio-Ball). Compteur = UN marqueur `genie_catch_<n>` dans defeatedTrainers (per-monde ; reporté par restartRun3).
export const GENIE_CATCH_PREFIX = "genie_catch_"
export function genieCatchCharges(): number {
    const m = st.defeatedTrainers.find((t) => t.startsWith(GENIE_CATCH_PREFIX))
    return m ? (Number(m.slice(GENIE_CATCH_PREFIX.length)) || 0) : 0
}
export function setGenieCatchCharges(n: number): void {
    const others = st.defeatedTrainers.filter((t) => !t.startsWith(GENIE_CATCH_PREFIX))
    st = { ...st, defeatedTrainers: n > 0 ? [...others, `${GENIE_CATCH_PREFIX}${Math.floor(n)}`] : others }
    emit()
}
export function consumeGenieCatchCharge(): void { const n = genieCatchCharges(); if (n > 0) setGenieCatchCharges(n - 1) }
/**
 * Défaite d'ACE : ratchet du pic de niveau (= max(pic, ton meilleur + 2), ne régresse
 * jamais) + mémorise le niveau du contre affronté. Verrouille la journée. Renvoie le n° de victoire.
 */
export function recordAceDefeat(playerBestLevel: number, playerLastTypes: PokeType[], playerLastLevel: number): number {
    const wins = st.aceWins + 1
    const peak = aceTargetLevel(st.acePeakLevel, playerBestLevel)
    const counter = bestCounter(playerLastTypes)
    const box = { ...st.aceBox, [counter]: Math.max(st.aceBox[counter] ?? 0, playerLastLevel) }
    st = { ...st, acePeakLevel: peak, aceBox: box, aceWins: wins, aceDefeatedDate: st.creditedThrough }
    if (runMode() === "run3") setDailyMarker(ACE_RUN3_DAILY_PREFIX, `${ACE_RUN3_DAILY_PREFIX}${st.creditedThrough}_${aceRun3WinsToday() + 1}`) // RUN 3 : 3 victoires/jour
    emit()
    return wins
}

/** VŒU « ACE 7×/jour » (Rob) — CONTREPARTIE : PERDRE contre ACE remet la SÉRIE (aceWins) à ZÉRO → il faut 7 victoires
 *  D'AFFILÉE pour décrocher le Panthéon. N'affecte QUE les joueurs boostés (marqueur ACE_DAILY_CAP_MARKER) ; pour tous
 *  les autres, perdre contre ACE ne casse rien (règle historique). Renvoie true si une série a bien été remise à zéro. */
export function recordAceStreakLoss(): boolean {
    if (!st.defeatedTrainers.includes(ACE_DAILY_CAP_MARKER) || st.aceWins === 0) return false
    st = { ...st, aceWins: 0 }
    emit()
    return true
}

// === DUELS reflets (Viridian = exacts / arène eau = inversés) ===
/** A-t-on DÉJÀ vaincu ce joueur-IA aujourd'hui ? (limite : 1 victoire par joueur-IA et par jour). */
export function duelWonToday(userId: string): boolean {
    return st.creditedThrough !== "" && st.duelWins[userId] === st.creditedThrough
}
/** Enregistre une victoire de duel du jour contre ce joueur-IA (verrouille jusqu'à demain). */
export function recordDuelWin(userId: string): void {
    st = { ...st, duelWins: { ...st.duelWins, [userId]: st.creditedThrough }, stats: { ...st.stats, duelWinsTotal: st.stats.duelWinsTotal + 1 } }
    emit()
}

// RUN 3 — limite DURCIE des duels-reflets : 1 SEUL match miroir par jour (défaite comprise), au lieu de « 1 victoire
//   par reflet/jour ». La règle du double-XP reste marrante mais devient non-farmable en run 3. Réutilise duelWins
//   avec une CLÉ RÉSERVÉE (`__daily__`, jamais un vrai userId) → aucune migration de save, aucun impact leaderboard
//   (duelWinsTotal non touché). Le match est consommé au LANCEMENT → une défaite compte aussi.
const DUEL_DAILY_KEY = "__daily__"
/** RUN 3 : a-t-on déjà JOUÉ un match miroir aujourd'hui (victoire OU défaite) ? */
export function duelPlayedToday(): boolean {
    return st.creditedThrough !== "" && st.duelWins[DUEL_DAILY_KEY] === st.creditedThrough
}
/** RUN 3 : marque le match miroir du jour comme JOUÉ (au lancement) → verrouille jusqu'à demain, issue indifférente. */
export function recordDuelMatch(): void {
    st = { ...st, duelWins: { ...st.duelWins, [DUEL_DAILY_KEY]: st.creditedThrough } }
    emit()
}

// === DRESSEUR D'ORCALINE (plaine d'entraînement) ===
/** Niveau des Orcalines du dresseur pour un nombre de victoires donné : 35, +10 par victoire (cap 100). */
export function orcalineLevelForWins(wins: number): number {
    return Math.min(MAX_LEVEL, 35 + 10 * Math.max(0, wins))
}
/** Niveau des Orcalines pour le PROCHAIN combat (selon les victoires déjà acquises). */
export function orcalineNextLevel(): number { return orcalineLevelForWins(st.orcalineWins) }
export function orcalineWinsCount(): number { return st.orcalineWins }
/** Dresseur affrontable aujourd'hui ? (1 victoire/jour ; retry libre si on perd). */
export function orcalineAvailableToday(): boolean {
    return st.creditedThrough === "" || st.orcalineDate !== st.creditedThrough
}
/** Victoire sur le dresseur : verrouille la journée, incrémente le compteur. Renvoie le nb de victoires AVANT
 *  (→ niveau battu = orcalineLevelForWins(winsBefore) ; winsBefore===0 = 1re victoire). */
export function recordOrcalineDefeat(): number {
    const winsBefore = st.orcalineWins
    st = { ...st, orcalineWins: winsBefore + 1, orcalineDate: st.creditedThrough }
    emit()
    return winsBefore
}

// === ANANAS (petit chercheur de baies, hautes herbes de la Route Nord) ===
/** Variante d'équipe d'Ananas selon le run en cours (live+champion = run 4 « post-Sylvebarbe »). */
export function ananasVariant(): AnanasVariant {
    const w = effectiveRunWorld()
    if (w === "ngplus") return "run2"
    if (w === "run3") return "run3"
    return st.isChampion ? "run4" : "run1"
}
/** Ananas propose-t-il un combat ? run 1-3 : une NOUVELLE arène battue depuis son dernier combat ; run 4 : 1×/jour. */
export function ananasAvailable(): boolean {
    if (ananasVariant() === "run4") return st.creditedThrough === "" || st.ananasDate !== st.creditedThrough
    return st.badges.length > (st.ananasLastBadgeCount ?? 0)
}
export function getAnanasPeakLevel(): number { return st.ananasPeakLevel ?? 0 }
/** Consomme le « ticket » Ananas AU LANCEMENT du combat (gagné OU perdu) + mémorise son pic de niveau (cliquet run 4). */
export function markAnanasStarted(variant: AnanasVariant, level: number) {
    if (variant === "run4") st = { ...st, ananasDate: st.creditedThrough, ananasPeakLevel: Math.max(st.ananasPeakLevel ?? 0, Math.floor(level)) }
    else st = { ...st, ananasLastBadgeCount: st.badges.length }
    emit()
}

/** PNJ 5 (gardien de la Grotte du Nexus) : nb de victoires du joueur (pilote le SCALING : +2 niveaux/victoire). */
export function pnj5WinsCount(): number { return st.pnj5Wins }
/** Victoire sur PNJ 5 : incrémente le compteur. PAS de cap journalier (re-battable à chaque visite).
 *  Renvoie le nb de victoires AVANT (→ niveau battu = pnj5Level(winsBefore)). */
export function recordPnj5Defeat(): number {
    const winsBefore = st.pnj5Wins
    st = { ...st, pnj5Wins: winsBefore + 1 }
    emit()
    return winsBefore
}

/** Prix actuel d'un Super Pasta : (120 + bonus journalier) × 1.5^(achats du RUN). */
export function superPastaPrice(): number {
    return surtaxShopPrice(Math.round((SUPER_PASTA_BASE + st.pastaDayBonus) * SUPER_PASTA_GROWTH ** st.pastaBoughtToday)) // 🧾 surtaxe éventuelle
}

/**
 * Achète et applique un Super Pasta à un Daemon de l'équipe : +1 niveau effectif,
 * apprentissage des attaques du palier (ou mise en attente), PV ajustés au level-up.
 * Renvoie { ok:false } si solde insuffisant, Daemon introuvable, ou déjà au max.
 */
export function buySuperPasta(uid: string): { ok: boolean; reason?: "reps" | "introuvable" | "max"; result?: ExpResult; price?: number } {
    const price = superPastaPrice()
    if (st.reps < price) return { ok: false, reason: "reps" }
    const idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) return { ok: false, reason: "introuvable" }
    const orig = st.team[idx]
    const sp = getSpecies(orig.speciesId)
    const baseExp = Math.max(orig.exp, expForLevel(orig.level, orig.speciesId))
    const effLevel = Math.max(orig.level, levelFromExp(orig.exp, orig.speciesId))
    if (effLevel >= MAX_LEVEL) return { ok: false, reason: "max" }
    const target = Math.min(MAX_LEVEL, effLevel + 1)
    const mon: MonInstance = {
        ...orig, ivs: { ...orig.ivs }, moves: orig.moves.map((s) => ({ ...s })),
        pendingMoves: orig.pendingMoves ? [...orig.pendingMoves] : undefined,
    }
    const hpBefore = sp ? fullStats(orig, sp).hp : orig.currentHp
    const result = applyExp(mon, Math.max(1, expForLevel(target, orig.speciesId) - baseExp))
    const hpAfter = sp ? fullStats(mon, sp).hp : mon.currentHp
    mon.currentHp = Math.min(hpAfter, mon.currentHp + Math.max(0, hpAfter - hpBefore))
    const team = st.team.slice()
    team[idx] = mon
    st = { ...st, reps: st.reps - price, pastaBoughtToday: st.pastaBoughtToday + 1, team }
    trackBallLockSpend(price) // VŒU DU GÉNIE : dépense hors spendReps
    emit()
    return { ok: true, result, price }
}

/** Utilise une Super Pasta du SAC (cadeau de ferveur de clan) : +1 niveau GRATUIT à un Daemon d'équipe, consomme
 *  1 objet super_pasta. Même effet que buySuperPasta mais sans coût JC/reps. { ok:false } si aucun objet / max / introuvable. */
export function useSuperPastaItem(uid: string): { ok: boolean; reason?: "none" | "introuvable" | "max"; result?: ExpResult } {
    if ((st.items[SUPER_PASTA_ITEM_ID] ?? 0) <= 0) return { ok: false, reason: "none" }
    const idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) return { ok: false, reason: "introuvable" }
    const orig = st.team[idx]
    const sp = getSpecies(orig.speciesId)
    const baseExp = Math.max(orig.exp, expForLevel(orig.level, orig.speciesId))
    const effLevel = Math.max(orig.level, levelFromExp(orig.exp, orig.speciesId))
    if (effLevel >= MAX_LEVEL) return { ok: false, reason: "max" }
    const target = Math.min(MAX_LEVEL, effLevel + 1)
    const mon: MonInstance = {
        ...orig, ivs: { ...orig.ivs }, moves: orig.moves.map((s) => ({ ...s })),
        pendingMoves: orig.pendingMoves ? [...orig.pendingMoves] : undefined,
    }
    const hpBefore = sp ? fullStats(orig, sp).hp : orig.currentHp
    const result = applyExp(mon, Math.max(1, expForLevel(target, orig.speciesId) - baseExp))
    const hpAfter = sp ? fullStats(mon, sp).hp : mon.currentHp
    mon.currentHp = Math.min(hpAfter, mon.currentHp + Math.max(0, hpAfter - hpBefore))
    const team = st.team.slice()
    team[idx] = mon
    // Consomme 1 Super Pasta (rebuild sans la clé quand le stock tombe à 0 → pas de « ×0 » résiduel).
    const items: Record<string, number> = {}
    for (const [k, v] of Object.entries(st.items)) {
        if (k === SUPER_PASTA_ITEM_ID) { if (v - 1 > 0) items[k] = v - 1 } else items[k] = v
    }
    st = { ...st, team, items }
    emit()
    return { ok: true, result }
}

// ═══════════════════════ PÂTE DE LUXE (loterie génétique) ═══════════════════════
/** Issues possibles d'une Pâte de Luxe. "perfect" = IV max · "min" = IV 0 (rang D) · "shiny_perfect" = shiny + IV max. */
export type LuxeOutcome = "perfect" | "min" | "shiny_perfect"
const PERFECT_IVS = { hp: IV_MAX, atk: IV_MAX, def: IV_MAX, spe: IV_MAX, spc: IV_MAX }
const MIN_IVS = { hp: 0, atk: 0, def: 0, spe: 0, spc: 0 }

/** Applique une issue à un Daemon : re-tire ses IV (parfait/min) et, pour shiny_perfect, le rend shiny. PV re-clampés
 *  au nouveau max. Clone immuable. NE touche PAS luxeUsed/luxeIvsBackup (gérés par les appelants). */
function applyLuxeOutcome(mon: MonInstance, outcome: LuxeOutcome): MonInstance {
    const ivs = outcome === "min" ? { ...MIN_IVS } : { ...PERFECT_IVS }
    const next: MonInstance = { ...mon, ivs, shiny: outcome === "shiny_perfect" ? true : mon.shiny }
    const sp = getSpecies(mon.speciesId)
    if (sp) next.currentHp = mon.currentHp <= 0 ? 0 : fullStats(next, sp).hp // un K.O. reste K.O. ; sinon PV pleins au nouveau max
    return next
}

/** Utilise UNE Pâte de Luxe sur `uid` (équipe OU PC). VERROUILLÉ : 1×/Daemon (reason "locked" ensuite → passer par un
 *  Tiramisu). L'issue vient de la file pré-tirée (cadeau) sinon 50/50 générique. STOCKE les IV d'ORIGINE (luxeIvsBackup)
 *  avant de re-tirer (jamais de hard-delete → restauration possible). Consomme 1 objet. Renvoie l'issue. */
export function useLuxePasta(uid: string, itemId: string = PATE_LUXE_ITEM_ID): { ok: boolean; reason?: "none" | "introuvable" | "locked"; outcome?: LuxeOutcome } {
    // PÂTE DU VOLEUR (Sartay 27/10/2026) : TROIS issues égales, 1/3 shiny+parfait, 1/3 parfait, 1/3 rang D ; elle ne touche PAS la
    //   file pré-tirée des cadeaux du génie (réservée aux Pâtes de Luxe classiques).
    const thiefPasta = itemId === PATE_LUXE_VOLEUR_ITEM_ID
    if (!thiefPasta && itemId !== PATE_LUXE_ITEM_ID) return { ok: false, reason: "none" }
    if ((st.items[itemId] ?? 0) <= 0) return { ok: false, reason: "none" }
    let inTeam = true
    let idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) { idx = st.pc.findIndex((m) => m.uid === uid); inTeam = false }
    if (idx < 0) return { ok: false, reason: "introuvable" }
    const orig = (inTeam ? st.team : st.pc)[idx]
    if (orig.luxeUsed) return { ok: false, reason: "locked" } // déjà pâté → verrou définitif (rattrapage via Tiramisu)
    const fullQueue = st.luxeOutcomeQueue ?? []
    const queue = thiefPasta ? [] : fullQueue
    const roll = Math.random()
    const outcome: LuxeOutcome = thiefPasta
        ? (roll < 1 / 3 ? "shiny_perfect" : roll < 2 / 3 ? "perfect" : "min")
        : queue.length > 0 ? (queue[0] as LuxeOutcome) : (roll < 0.5 ? "perfect" : "min")
    const nextQueue = thiefPasta ? fullQueue : queue.length > 0 ? queue.slice(1) : queue
    const arr = (inTeam ? st.team : st.pc).slice()
    const rolled = applyLuxeOutcome(orig, outcome)
    rolled.luxeUsed = true // verrou 1×/Daemon
    rolled.luxeIvsBackup = orig.luxeIvsBackup ?? { ivs: { ...orig.ivs }, shiny: orig.shiny } // IV d'ORIGINE, figés (restauration)
    arr[idx] = rolled
    const items: Record<string, number> = {}
    for (const [k, v] of Object.entries(st.items)) {
        if (k === itemId) { if (v - 1 > 0) items[k] = v - 1 } else items[k] = v
    }
    st = inTeam ? { ...st, team: arr, items, luxeOutcomeQueue: nextQueue } : { ...st, pc: arr, items, luxeOutcomeQueue: nextQueue }
    emit()
    return { ok: true, outcome }
}

/** 🍬 BON BONBON EV (vœu de Zyran) — donne un bonbon à UN Daemon (équipe ou PC). Au prochain K.O. qu'il portera,
 *  la stat-signature du vaincu grimpe à son MAXIMUM d'EV (cf. battle/engine.gainOrResetEv) : c'est le joueur qui
 *  choisit la bouche, et l'adversaire qui choisit la stat.
 *
 *  Pas de verrou par Daemon (≠ Pâte de Luxe) : il peut en empiler plusieurs sur le même, ils se consommeront un
 *  par un. Refuse si le Daemon est introuvable ou s'il n'a plus de bonbon — jamais d'objet consommé sans effet. */
export function giveEvCandy(uid: string): { ok: boolean; reason?: "none" | "introuvable"; candies?: number } {
    if ((st.items[BONBON_EV_ITEM_ID] ?? 0) <= 0) return { ok: false, reason: "none" }
    let inTeam = true
    let idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) { idx = st.pc.findIndex((m) => m.uid === uid); inTeam = false }
    if (idx < 0) return { ok: false, reason: "introuvable" }
    const arr = (inTeam ? st.team : st.pc).slice()
    const candies = (arr[idx].evCandy ?? 0) + 1
    arr[idx] = { ...arr[idx], evCandy: candies }
    const items: Record<string, number> = {}
    for (const [k, v] of Object.entries(st.items)) {
        if (k === BONBON_EV_ITEM_ID) { if (v - 1 > 0) items[k] = v - 1 } else items[k] = v
    }
    st = inTeam ? { ...st, team: arr, items } : { ...st, pc: arr, items }
    emit()
    return { ok: true, candies }
}

/** TIRAMISU — seconde chance sur un Daemon DÉJÀ pâté (luxeUsed). `mode="restore"` : remet ses IV d'ORIGINE
 *  (luxeIvsBackup). `mode="reroll"` : re-tente la loterie 50/50 (perfect/min). Consomme 1 Tiramisu. Le verrou + le
 *  backup restent en place (restauration future possible : re-Tiramisu, PNJ chef cuistot). */
export function useTiramisu(uid: string, mode: "restore" | "reroll"): { ok: boolean; reason?: "none" | "introuvable" | "not_pate" | "no_backup"; outcome?: LuxeOutcome; restored?: boolean } {
    if ((st.items[TIRAMISU_ITEM_ID] ?? 0) <= 0) return { ok: false, reason: "none" }
    let inTeam = true
    let idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) { idx = st.pc.findIndex((m) => m.uid === uid); inTeam = false }
    if (idx < 0) return { ok: false, reason: "introuvable" }
    const orig = (inTeam ? st.team : st.pc)[idx]
    if (!orig.luxeUsed) return { ok: false, reason: "not_pate" } // rattrapage POST-Pâte uniquement
    let next: MonInstance
    let outcome: LuxeOutcome | undefined
    if (mode === "restore") {
        const bk = orig.luxeIvsBackup
        if (!bk) return { ok: false, reason: "no_backup" }
        next = { ...orig, ivs: { ...bk.ivs }, shiny: bk.shiny }
        const sp = getSpecies(orig.speciesId)
        if (sp) next.currentHp = orig.currentHp <= 0 ? 0 : fullStats(next, sp).hp
    } else {
        outcome = Math.random() < 0.5 ? "perfect" : "min"
        next = applyLuxeOutcome(orig, outcome) // conserve luxeUsed + luxeIvsBackup (spread)
    }
    const arr = (inTeam ? st.team : st.pc).slice()
    arr[idx] = next
    const items: Record<string, number> = {}
    for (const [k, v] of Object.entries(st.items)) {
        if (k === TIRAMISU_ITEM_ID) { if (v - 1 > 0) items[k] = v - 1 } else items[k] = v
    }
    st = inTeam ? { ...st, team: arr, items } : { ...st, pc: arr, items }
    emit()
    return mode === "restore" ? { ok: true, restored: true } : { ok: true, outcome }
}

/** Cadeau (ex. vœu de Task1) : N Pâtes de Luxe + une file d'issues PRÉ-TIRÉE et MÉLANGÉE, garantissant (pour N≥3)
 *  1 PARFAIT, 1 SHINY+PARFAIT, 1 rang D, et le reste en 50/50 — surprise à l'usage (ordre aléatoire). */
export function grantLuxePastaBatch(n = 6): void {
    const outcomes: LuxeOutcome[] = []
    for (const g of ["perfect", "shiny_perfect", "min"] as LuxeOutcome[]) if (outcomes.length < n) outcomes.push(g)
    while (outcomes.length < n) outcomes.push(Math.random() < 0.5 ? "perfect" : "min")
    for (let i = outcomes.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [outcomes[i], outcomes[j]] = [outcomes[j], outcomes[i]] } // Fisher-Yates
    addItem(PATE_LUXE_ITEM_ID, n) // (addItem émet + réassigne st)
    st = { ...st, luxeOutcomeQueue: [...(st.luxeOutcomeQueue ?? []), ...outcomes] }
    emit()
}

// ═══════════════════════ PÂTES DE BERTIE CROCHUE (pari d'évolution) ═══════════════════════
/** Issue d'une Pâte de Bertie Crochue. "evolved"=+1 niv + évolution forcée · "flat"=+1 niv seul (stade final OU maudit)
 *  · "devolved"=dé-évolution + malédiction · "cursed"=mauvais tirage sur un stade de base (pas de dé-évo mais malédiction). */
export type BertieOutcome = "evolved" | "flat" | "devolved" | "cursed"
const BERTIE_LOCK_MIN = 5, BERTIE_LOCK_MAX = 20 // durée (niveaux) de la malédiction anti-évolution après un mauvais tirage

/** Utilise UNE Pâte de Bertie Crochue sur `uid` (équipe OU PC). Tirage : file pré-tirée (cadeau) en tête, sinon 1/3 "bad".
 *  BON → +1 niveau puis évolution forcée au stade suivant (si possible ET non maudit), sinon +1 niveau seul ("flat").
 *  MAUVAIS → dé-évolution au stade précédent (niveau inchangé) + malédiction anti-évolution 5-20 niv ; sur un stade de
 *  BASE (rien en dessous), pas de dé-évo mais la malédiction s'applique quand même ("cursed"). Consomme 1 objet. */
export function useBertieCrochue(uid: string): { ok: boolean; reason?: "none" | "introuvable"; outcome?: BertieOutcome; fromName?: string; toName?: string; toLevel?: number } {
    if ((st.items[BERTIE_ITEM_ID] ?? 0) <= 0) return { ok: false, reason: "none" }
    let inTeam = true
    let idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) { idx = st.pc.findIndex((m) => m.uid === uid); inTeam = false }
    if (idx < 0) return { ok: false, reason: "introuvable" }
    const orig = (inTeam ? st.team : st.pc)[idx]
    const fromSp = getSpecies(orig.speciesId)
    const fromName = fromSp?.name ?? orig.speciesId
    // Tirage : file pré-tirée (cadeau du génie) en tête, sinon 1/3 mauvais.
    const queue = st.bertieOutcomeQueue ?? []
    const roll: "good" | "bad" = queue.length > 0 ? (queue[0] as "good" | "bad") : (Math.random() < 1 / 3 ? "bad" : "good")
    const nextQueue = queue.length > 0 ? queue.slice(1) : queue
    // Clone défensif (applyExp/applyEvolution MUTENT).
    const mon: MonInstance = {
        ...orig, ivs: { ...orig.ivs }, moves: orig.moves.map((s) => ({ ...s })),
        pendingMoves: orig.pendingMoves ? [...orig.pendingMoves] : undefined,
    }
    let outcome: BertieOutcome
    let toName = fromName
    if (roll === "good") {
        // +1 niveau effectif (patron Super Pasta), plafonné à 100.
        const baseExp = Math.max(orig.exp, expForLevel(orig.level, orig.speciesId))
        const effLevel = Math.max(orig.level, levelFromExp(orig.exp, orig.speciesId))
        if (effLevel < MAX_LEVEL) {
            const target = Math.min(MAX_LEVEL, effLevel + 1)
            const hpBefore = fromSp ? fullStats(orig, fromSp).hp : orig.currentHp
            applyExp(mon, Math.max(1, expForLevel(target, orig.speciesId) - baseExp))
            const hpMid = fromSp ? fullStats(mon, fromSp).hp : mon.currentHp
            mon.currentHp = mon.currentHp <= 0 ? 0 : Math.min(hpMid, mon.currentHp + Math.max(0, hpMid - hpBefore))
        }
        // Évolution FORCÉE au stade suivant SI l'espèce en a un ET que le Daemon n'est pas maudit.
        const evoId = fromSp?.evolution?.toId
        const locked = typeof mon.evoLockUntilLevel === "number" && mon.level < mon.evoLockUntilLevel
        const curSp = getSpecies(mon.speciesId)
        if (evoId && !locked && curSp) {
            const hpBefore2 = fullStats(mon, curSp).hp
            const res = applyEvolution(mon, evoId)
            const toSp = getSpecies(evoId)
            if (res && toSp) {
                const hpAfter = fullStats(mon, toSp).hp
                mon.currentHp = mon.currentHp <= 0 ? 0 : Math.min(hpAfter, mon.currentHp + Math.max(0, hpAfter - hpBefore2))
                markCaught(evoId); markCaughtThisRun(evoId)
                toName = toSp.name
                outcome = "evolved"
            } else outcome = "flat"
        } else {
            outcome = "flat" // stade final (pas d'évo) OU maudit → juste le +1 niveau
        }
    } else {
        // MAUVAIS tirage : dé-évolution si un stade précédent existe (scan inverse SPECIES), sinon "cursed".
        const preSp = Object.values(SPECIES).find((s) => s.evolution?.toId === orig.speciesId)
        if (preSp) {
            mon.speciesId = preSp.id
            const hpAfter = fullStats(mon, preSp).hp
            mon.currentHp = mon.currentHp <= 0 ? 0 : Math.min(hpAfter, mon.currentHp) // re-clamp au nouveau max (plus petit)
            toName = preSp.name
            outcome = "devolved"
        } else {
            outcome = "cursed" // stade de base : pas de dé-évo possible
        }
        // MALÉDICTION : refuse d'évoluer pendant 5-20 niveaux (appliquée MÊME sur un stade de base — choix Sartay).
        const lock = BERTIE_LOCK_MIN + Math.floor(Math.random() * (BERTIE_LOCK_MAX - BERTIE_LOCK_MIN + 1))
        mon.evoLockUntilLevel = Math.min(MAX_LEVEL, mon.level + lock)
    }
    const arr = (inTeam ? st.team : st.pc).slice()
    arr[idx] = mon
    // Consomme 1 objet (rebuild sans la clé quand le stock tombe à 0).
    const items: Record<string, number> = {}
    for (const [k, v] of Object.entries(st.items)) {
        if (k === BERTIE_ITEM_ID) { if (v - 1 > 0) items[k] = v - 1 } else items[k] = v
    }
    st = inTeam ? { ...st, team: arr, items, bertieOutcomeQueue: nextQueue } : { ...st, pc: arr, items, bertieOutcomeQueue: nextQueue }
    emit()
    return { ok: true, outcome, fromName, toName, toLevel: mon.level }
}

/** Cadeau (vœu du génie, ex. TomGotrails) : N Pâtes de Bertie Crochue + une file PRÉ-TIRÉE garantissant ~1/3 de
 *  mauvaises (n=3 → 2 bonnes + 1 mauvaise), mélangée Fisher-Yates → le joueur ne sait pas laquelle le trahira. */
export function grantBertieCrochueBatch(n = 3): void {
    const bad = Math.max(1, Math.round(n / 3))
    const rolls: ("good" | "bad")[] = []
    for (let i = 0; i < n; i++) rolls.push(i < bad ? "bad" : "good")
    for (let i = rolls.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rolls[i], rolls[j]] = [rolls[j], rolls[i]] } // Fisher-Yates
    addItem(BERTIE_ITEM_ID, n) // (addItem émet + réassigne st)
    st = { ...st, bertieOutcomeQueue: [...(st.bertieOutcomeQueue ?? []), ...rolls] }
    emit()
}

/** Augmente le plafond de stockage (badge d'arène). */
export function raiseRepsCap(delta: number) {
    st = { ...st, repsCap: st.repsCap + Math.max(0, Math.floor(delta)) }
    emit()
}

/**
 * Cadeau exceptionnel HORS-PLAFOND (ex. anniversaire) : relève le cap de n PUIS crédite n.
 * Garantit le don intégral — sans relever le cap, le surplus serait re-plafonné (donc effacé)
 * au prochain bankReps quotidien. Le cap reste relevé (perk durable assumé).
 */
export function grantBonusEnergyUncapped(n: number, source = "✨ Bonus d'énergie") {
    if (runMode() === "run3") return // RUN 3 : aucun cadeau d'énergie hors-plafond (source unique)
    const amt = Math.max(0, Math.floor(n))
    if (amt <= 0) return
    st = { ...st, repsCap: st.repsCap + amt, reps: st.reps + amt }
    logEnergyIncome(source, amt)
    emit()
}

/** Plafond SOUPLE : crédite des reps AU-DESSUS du cap dur mais borné à softMult×repsCap. Le cap N'EST PAS relevé →
 *  l'excédent est toléré puis retombe au cap dur au prochain bankReps quotidien (cadeau « souple/éphémère », ≠
 *  grantBonusEnergyUncapped qui relève le cap durablement). Ne réduit jamais un solde déjà au-dessus du plafond
 *  souple. Renvoie le montant réellement ajouté. Bloqué en run3 (source unique) sauf `force`. */
export function grantRepsSoftCap(n: number, softMult = 2, force = false): number {
    if (runMode() === "run3" && !force) return 0
    const amt = Math.max(0, Math.floor(n))
    if (amt <= 0) return 0
    const soft = Math.floor(st.repsCap * Math.max(1, softMult)) // plafond souple = softMult × cap dur
    const before = st.reps
    const ceiling = Math.max(before, soft) // ne baisse jamais un solde déjà au-dessus du plafond souple
    st = { ...st, reps: Math.min(ceiling, before + amt) }
    emit()
    return st.reps - before
}

/** PROF. CHEN (mode FUN) — cadeaux de bienvenue encore disponibles (0..2). */
export function chenGiftsRemaining(): number { return Math.max(0, 2 - (st.chenGiftClaims ?? 0)) }
/** PROF. CHEN (mode FUN) — réclame UN cadeau (crédit soft-cap) : incrémente le compteur (borné 2), crédite `amount`,
 *  journalise. Renvoie { added, tier } (tier = 1 ou 2 = n° du cadeau réclamé) ou null si épuisé. */
export function claimChenGift(amount: number): { added: number; tier: number } | null {
    if (chenGiftsRemaining() <= 0) return null
    const tier = (st.chenGiftClaims ?? 0) + 1
    const added = grantRepsSoftCap(amount)
    st = { ...st, chenGiftClaims: tier }
    logEnergyIncome("🎁 Prof. CHEN (fun)", added)
    emit()
    return { added, tier }
}

// ══════════ DÉFIS FUN (mode fun, run 1) — arène / sprint capture / Pokémon du jour ══════════
export function getFunDefis(): FunDefisState { return st.funDefis }

/** Assure que la CIBLE DU JOUR est tirée pour aujourd'hui (zone = dernière arène battue). Renvoie {species, reps, done}. */
export function ensureFunDailyTarget(): { species: string; reps: number; done: boolean } {
    const today = st.creditedThrough || new Date().toISOString().slice(0, 10)
    const f = st.funDefis
    if (f.dailyDate === today && f.dailySpecies) return { species: f.dailySpecies, reps: f.dailyReps, done: f.dailyDone }
    const pick = funDailyTarget(funDailyZones(st.badges, st.defeatedTrainers), today)
    st = { ...st, funDefis: { ...f, dailyDate: today, dailySpecies: pick?.speciesId ?? "", dailyReps: pick?.reps ?? 0, dailyDone: false } }
    emit()
    return { species: pick?.speciesId ?? "", reps: pick?.reps ?? 0, done: false }
}

/** Lance un défi fun (remplace un éventuel défi actif). arène→baseline badges ; sprint→objectif = échelle ; cible→du jour. */
export function startFunDefi(kind: FunDefiKind): void {
    if (kind === "arena" && !funArenaOpen(st.badges.length)) return // 5 arènes déjà conquises : le Blitz ne pourrait jamais réussir
    const now = Date.now()
    const f = st.funDefis
    const active =
        kind === "arena" ? { kind, deadline: now + FUN_ARENA_WINDOW_MS, target: 1, baseline: st.badges.length, caught: [] as string[] }
        : kind === "sprint" ? { kind, deadline: now + FUN_SPRINT_WINDOW_MS, target: Math.max(3, f.ladder), baseline: 0, caught: [] as string[] }
        : (ensureFunDailyTarget(), { kind, deadline: now + FUN_DAILY_WINDOW_MS, target: 1, baseline: 0, caught: [] as string[] })
    st = { ...st, funDefis: { ...st.funDefis, active } }
    emit()
}

/** Abandonne le défi fun actif. */
export function abandonFunDefi(): void {
    if (!st.funDefis.active) return
    st = { ...st, funDefis: { ...st.funDefis, active: null } }; emit()
}

/** HOOK combat — une ARÈNE vient d'être conquise (badgeAwarded). Crédite 100→300 si un défi arène est actif et dans les temps. */
export function funOnBadge(): number {
    const a = st.funDefis.active
    if (!a || a.kind !== "arena" || Date.now() > a.deadline) return 0
    const avgLvl = st.team.length ? st.team.reduce((s, m) => s + m.level, 0) / st.team.length : 1
    const added = grantReps(funArenaRewardScaled(st.badges.length, avgLvl)) // 100→300 (par n° d'arène) × bonus de niveau (×1→×2)
    st = { ...st, funDefis: { ...st.funDefis, active: null } }
    logEnergyIncome("🏆 Défi arène", added); emit()
    markTrainerDefeated("ach_defi_arene") // haut fait : un Blitz d'arène réussi (permanent)
    return added
}

/** HOOK combat — une CAPTURE vient d'aboutir. Avance un défi SPRINT (N espèces distinctes) / valide la CIBLE DU JOUR.
 *  Renvoie {reward, kind} si un défi a été crédité, sinon null. */
export function funOnCapture(speciesId: string): { reward: number; kind: FunDefiKind } | null {
    const a = st.funDefis.active
    if (!a || !speciesId || Date.now() > a.deadline) return null
    if (a.kind === "sprint") {
        const caught = a.caught.includes(speciesId) ? a.caught : [...a.caught, speciesId]
        if (caught.length >= a.target) {
            const added = grantReps(funSprintReward(a.target))
            st = { ...st, funDefis: { ...st.funDefis, ladder: st.funDefis.ladder + 1, active: null } } // échelle +1, JAMAIS reset
            logEnergyIncome("🎯 Défi capture", added); emit()
            return { reward: added, kind: "sprint" }
        }
        st = { ...st, funDefis: { ...st.funDefis, active: { ...a, caught } } }; emit()
        return null
    }
    if (a.kind === "daily") {
        if (speciesId !== st.funDefis.dailySpecies || st.funDefis.dailyDone) return null
        const added = grantReps(st.funDefis.dailyReps)
        st = { ...st, funDefis: { ...st.funDefis, dailyDone: true, active: null } }
        logEnergyIncome("⭐ Pokémon du jour", added); emit()
        markTrainerDefeated("ach_defi_cible") // haut fait : Pokémon du jour attrapé (permanent)
        return { reward: added, kind: "daily" }
    }
    return null
}

// ============================================================
// DÉFIS DU LABO (étage du Centre) — physiques / CT / casino Tonytony
// ============================================================

/** Lance un défi. CT → slot CT indépendant (reset du compteur de dégâts). Physique → slot physique
 *  (remplace l'éventuel physique en cours). Les deux peuvent être actifs en parallèle. */
export function startLabDefi(defi: LabActiveDefi) {
    const d = st.labDefi
    if (defi.kind === "ct") st = { ...st, labDefi: { ...d, activeCt: defi, ctDamageByType: {} } }
    else st = { ...st, labDefi: { ...d, activePhys: defi } }
    emit()
}

/** Clôt UN défi (annulation OU récompense remise). "ct" vide aussi le compteur de dégâts CT. */
export function clearLabDefi(which: "phys" | "ct") {
    const d = st.labDefi
    if (which === "ct") {
        if (!d.activeCt && Object.keys(d.ctDamageByType).length === 0) return
        st = { ...st, labDefi: { ...d, activeCt: null, ctDamageByType: {} } }
    } else {
        if (!d.activePhys) return
        st = { ...st, labDefi: { ...d, activePhys: null } }
    }
    emit()
}

/** Défi 2 : marque les « 150 squats en 1 série » réussis (one-shot à vie, idempotent). */
export function markSquat150Done() {
    if (st.labDefi.squat150Done) return
    st = { ...st, labDefi: { ...st.labDefi, squat150Done: true } }
    emit()
}

/** Nb de réussites d'un défi physique répétable (pour scaler cible + récompense). */
export function physWinCount(kind: string): number {
    return st.labDefi.physWins[kind] ?? 0
}
/** Enregistre une réussite d'un défi physique répétable (durcit le défi + augmente la récompense). */
export function recordPhysWin(kind: string) {
    const d = st.labDefi
    st = { ...st, labDefi: { ...d, physWins: { ...d.physWins, [kind]: (d.physWins[kind] ?? 0) + 1 } } }
    emit()
}

/** Accumule des dégâts infligés par le joueur pour le défi CT actif (si le type ciblé correspond). */
export function addCtDamage(type: PokeType, amount: number) {
    const d = st.labDefi
    if (!d.activeCt || d.activeCt.kind !== "ct" || d.activeCt.ctType !== type) return
    const add = Math.max(0, Math.floor(amount))
    if (add <= 0) return
    st = { ...st, labDefi: { ...d, ctDamageByType: { ...d.ctDamageByType, [type]: (d.ctDamageByType[type] ?? 0) + add } } }
    emit()
}

/** Dégâts cumulés pour le défi CT actif (0 si aucun défi CT en cours). */
export function ctDefiProgress(): number {
    const d = st.labDefi
    if (!d.activeCt || d.activeCt.kind !== "ct" || !d.activeCt.ctType) return 0
    return d.ctDamageByType[d.activeCt.ctType] ?? 0
}

/** Enregistre une CT gagnée au défi CT (pour le plafond 2/type + le seuil ×2), idempotent. */
export function recordCtEarned(ctId: string) {
    if (st.labDefi.ctEarned.includes(ctId)) return
    st = { ...st, labDefi: { ...st.labDefi, ctEarned: [...st.labDefi.ctEarned, ctId] } }
    emit()
}

/** Défi 3 : programme le multiplicateur d'énergie pour un jour cible (YYYY-MM-DD). */
export function setTomorrowEnergyMult(mult: number, date: string) {
    st = { ...st, labDefi: { ...st.labDefi, tomorrowEnergyMult: Math.max(1, Math.floor(mult)), tomorrowEnergyDate: date } }
    emit()
}

// ── Casino pattern (défi Surprise) ──
export interface CasinoBet { case: number; amount: number }
export interface CasinoSpinResult {
    ok: boolean
    reason?: string
    winningCase?: number
    totalBet?: number
    totalWin?: number
    bankrupt?: boolean
    /** Cumul BRUT gagné après ce spin. */
    totalWon?: number
    /** Cible Tonytony atteinte (et pas encore réclamé) ? */
    tonytonyReady?: boolean
}

/**
 * SPIN du casino pattern (déterministe : motif fixe). Valide les mises, dépense la mise,
 * crédite le gain (plafonné par repsCap, normal), accumule le cumul BRUT (non plafonné, vers Tonytony),
 * gère streak + banqueroute. `nowMs` = horloge fournie par l'appelant (Date.now() côté UI).
 */
export function casinoSpin(bets: CasinoBet[], nowMs: number): CasinoSpinResult {
    // RUN 3 (concours) : le casino est FERMÉ — casinoSpin écrit st.reps DIRECTEMENT (contourne le verrou
    //   grantReps/creditReps). Sans ce garde, la roulette du labo est un faucet d'énergie infini qui casse
    //   la « source unique » du concours ET empêche la fin de run (gatée sur reps===0). Cf. tables casino déjà fermées.
    if (runMode() === "run3") return { ok: false, reason: "🔒 Casino FERMÉ pendant le CONCOURS (run 3)." }
    const d = st.labDefi
    if (d.casinoBankruptUntil && new Date(d.casinoBankruptUntil).getTime() > nowMs) {
        return { ok: false, reason: "Le casino est en banqueroute. Reviens plus tard." }
    }
    if (!Array.isArray(bets) || bets.length === 0 || bets.length > CASINO_NUM_CASES) return { ok: false, reason: "Mise invalide." }
    const seen = new Set<number>()
    let totalBet = 0
    for (const b of bets) {
        if (!Number.isInteger(b.case) || b.case < 0 || b.case >= CASINO_NUM_CASES) return { ok: false, reason: "Case invalide." }
        if (seen.has(b.case)) return { ok: false, reason: "Doublon de case." }
        seen.add(b.case)
        if (!Number.isInteger(b.amount) || b.amount < CASINO_MIN_BET || b.amount > CASINO_MAX_BET) return { ok: false, reason: "Montant invalide." }
        totalBet += b.amount
    }
    if (totalBet > st.reps) return { ok: false, reason: `Pas assez d'énergie (${totalBet} requis, ${st.reps} dispo).` }
    // 🤫 Le TOUT PREMIER pari du joueur est gagné d'office (la case gagnante = sa 1re mise) ; ensuite, normal.
    const firstBet = !d.casinoFirstBetDone
    const winningCase = firstBet ? bets[0].case : casinoWinningCase(d.casinoSpinIndex)
    const winningBet = bets.find((b) => b.case === winningCase)
    const totalWin = winningBet ? winningBet.amount * CASINO_WIN_MULT : 0
    let newStreak = totalWin > 0 ? d.casinoWinStreak + 1 : 0
    let newSpinIndex = d.casinoSpinIndex + 1
    let bankruptUntil = d.casinoBankruptUntil
    let bankrupt = false
    if (newStreak >= CASINO_BANKRUPT_STREAK) {
        bankrupt = true
        bankruptUntil = new Date(nowMs + CASINO_BANKRUPT_COOLDOWN_MS).toISOString()
        newStreak = 0
        newSpinIndex = 0
    }
    const newTotalWon = d.casinoTotalWon + totalWin
    const newReps = Math.min(st.repsCap, Math.max(0, st.reps - totalBet) + totalWin)
    st = {
        ...st,
        reps: newReps,
        labDefi: { ...d, casinoSpinIndex: newSpinIndex, casinoWinStreak: newStreak, casinoBankruptUntil: bankruptUntil, casinoTotalWon: newTotalWon, casinoFirstBetDone: true },
    }
    trackBallLockSpend(totalBet) // VŒU DU GÉNIE : mise casino = dépense (hors spendReps)
    logEnergyIncome("🎰 Casino (gain net)", totalWin - totalBet) // JOURNAL : net positif seulement (≤ 0 ignoré)
    emit()
    return { ok: true, winningCase, totalBet, totalWin, bankrupt, totalWon: newTotalWon, tonytonyReady: newTotalWon >= TONYTONY_TARGET && !d.tonytonyClaimed }
}

/** Cumul brut gagné au casino (vers la cible Tonytony). */
export function casinoTotalWon(): number { return st.labDefi.casinoTotalWon }

/** Ajoute `n` (gain net > 0) au cumul gagné au casino → FAIT PROGRESSER la quête Tonytony. Utilisé par la
 *  ROULETTE multijoueur (le croupier en tient le compte) en plus du casino-pattern. Persisté par le caller. */
export function addCasinoWon(n: number): void {
    const add = Math.max(0, Math.floor(n))
    if (add <= 0) return
    st = { ...st, labDefi: { ...st.labDefi, casinoTotalWon: st.labDefi.casinoTotalWon + add } }
    emit()
}

// ════════════════ BLACKJACK (casino) — custody : mise (spendReps) + règlement + cumul VIP ════════════════
/** Cumul des GAINS NETS au blackjack (progression VIP → CT signature). */
export function blackjackTotalWon(): number { return st.labDefi.blackjackWon }
/** Règle une main : crédite `payout` (mise remboursée + gain, plafonné repsCap comme d'habitude) et
 *  accumule le GAIN NET (>0) dans blackjackWon (hors-plafond). La mise a déjà été débitée (spendReps). */
export function settleBlackjack(payout: number, net: number): void {
    const pay = Math.max(0, Math.floor(payout))
    const n = Math.floor(net)
    // PLAFOND CASINO (20/10/2026) : la mise revient (principal), le gain net passe par la marge du jour.
    const principal = Math.max(0, pay - Math.max(0, n))
    if (principal > 0) grantReps(principal)
    const settled = settleCasinoNet("🃏 Blackjack (gain net)", n)
    if (n > 0) {
        st = { ...st, labDefi: { ...st.labDefi, blackjackWon: st.labDefi.blackjackWon + n } }
        if (!st.defeatedTrainers.includes("ach_blackjack")) st = { ...st, defeatedTrainers: [...st.defeatedTrainers, "ach_blackjack"] } // HAUT FAIT : 1re victoire blackjack
    }
    void settled // journalisé par settleCasinoNet (gain net crédité seulement)
    emit()
}

/** Réclame la CT-trophée « Apothéose » dès que le cumul net atteint BLACKJACK_CT_TARGET (one-shot à vie).
 *  Retourne le NOM de l'attaque débloquée (pour la célébration UI) si le palier vient d'être franchi, sinon null.
 *  Idempotent : le flag blackjackCtClaimed empêche tout re-don, même si grantCt échoue (CT déjà possédée). */
export function claimBlackjackCt(): string | null {
    if (effectiveRunWorld() === "ngplus") return null // RUN 2 (et rejeu du run 2) : l'Apothéose est remplacée par la récompense unique (cf. ci-dessous)
    if (st.labDefi.blackjackCtClaimed) return null
    if (st.labDefi.blackjackWon < BLACKJACK_CT_TARGET) return null
    st = { ...st, labDefi: { ...st.labDefi, blackjackCtClaimed: true } }
    grantCt(BLACKJACK_CT_ID) // emit() interne ; idempotent si déjà possédée
    const moveName = getMove(getCt(BLACKJACK_CT_ID)?.moveId ?? "")?.name ?? "Apothéose"
    emit()
    return moveName
}

// ── BLACKJACK RUN 2 (NG+) : récompense UNIQUE. Une fois BLACKJACK_CT_NGPLUS_TARGET (1000 ⚡) nets gagnés,
//    le joueur choisit UNE SEULE CT — n'importe laquelle (magasin + cadeaux + labo, sans filtre de badge) SAUF
//    les 5 signatures de boss (ct53-57) et l'Apothéose (ct52) — encore NON possédée. Après ce pick, le blackjack
//    ne donne plus AUCUN lot en run 2 (one-shot via blackjackNgplusPicks). ──
/** CT choisissables encore non possédées (univers = run2BlackjackCtPool : tout sauf boss + Apothéose). */
export function blackjackNgplusChoices(): string[] {
    return run2BlackjackCtPool().filter((id) => !st.ownedCts.includes(id))
}
/** La récompense UNIQUE est-elle disponible ? (run 2, seuil de 1000 ⚡ atteint, JAMAIS encore réclamée, et il
 *  reste au moins une CT à prendre). Une seule fois pour tout le run 2. */
/** TRANSITION (27/10/2026) : bulle de rejeu du run 2 ouverte AVANT que le casino suive le run joué, qui a déjà touché
 *  l'Apothéose (lot du run 1) → pas de 2e lot (blackjackNgplusPickPending), et le panneau l'affiche comme obtenu. */
export function blackjackLegacyApotheoseInReplay(): boolean {
    return getActiveWorld() === "replay" && st.labDefi.blackjackCtClaimed
}
export function blackjackNgplusPickPending(): boolean {
    if (effectiveRunWorld() !== "ngplus") return false // rejeu du run 2 compris
    if (blackjackLegacyApotheoseInReplay()) return false
    if (st.labDefi.blackjackNgplusPicks >= 1) return false // déjà réclamée une fois → plus jamais
    return st.labDefi.blackjackWon >= BLACKJACK_CT_NGPLUS_TARGET && blackjackNgplusChoices().length > 0
}
/** Réclame la récompense unique : octroie la CT choisie (si éligible) et VERROUILLE tout futur lot blackjack
 *  du run 2 (picks → 1). Renvoie le nom de l'attaque, sinon null. */
export function claimBlackjackCtNgplus(ctId: string): string | null {
    if (!blackjackNgplusPickPending()) return null
    if (!blackjackNgplusChoices().includes(ctId)) return null // doit être une CT choisissable non possédée
    st = { ...st, labDefi: { ...st.labDefi, blackjackNgplusPicks: 1 } } // one-shot : verrouillé définitivement
    grantCt(ctId)
    const moveName = getMove(getCt(ctId)?.moveId ?? "")?.name ?? ctId
    emit()
    return moveName
}

// ── Tickets roulette ──
// Deux sources DISTINCTES : (1) le ticket GRATUIT du jour (Dieu Spaghetti) → cinématique à la connexion,
// joué directement (gated par dailyTicketDate, HORS file) ; (2) les tickets OCTROYÉS par les boss
// (file FIFO `grantedTickets`, valeur variable) → joués au LABO + visibles dans le sac.
export interface CasinoTicketResult { winningCase: number; won: boolean; winAmount: number; betValue: number }

/** Nb de tickets de BOSS en attente dans la file (hors ticket gratuit du jour). */
export function ticketCount(): number { return st.labDefi.grantedTickets.length }

/** Valeur de mise du PROCHAIN ticket de boss à jouer (0 si la file est vide). */
export function peekTicketValue(): number { return st.labDefi.grantedTickets[0] ?? 0 }

/** Octroie un ticket roulette de `value` énergies de mise (borné 10–50 ; file plafonnée).
 *  `origin` : "boss" (arène/sbire/ACE, défaut) · "spag" (Dieu Spaghetti) · "casino" (trouvé/acheté →
 *  RACHETABLE par le barman). */
export function grantRouletteTicket(value: number, origin: "boss" | "spag" | "casino" = "boss") {
    if (runMode() === "run3") return // RUN 3 : aucun ticket (casino/boss/spag) — l'énergie a une source unique
    const d = st.labDefi
    if (d.grantedTickets.length >= TICKET_QUEUE_MAX) return
    st = { ...st, labDefi: { ...d, grantedTickets: [...d.grantedTickets, clampTicketValue(value)], grantedTicketOrigins: [...d.grantedTicketOrigins, origin] } }
    emit()
}

/** Consomme (retire) le PROCHAIN ticket de la file et renvoie sa valeur (0 si vide). */
export function consumeTicket(): number {
    const d = st.labDefi
    if (d.grantedTickets.length === 0) return 0
    const [first, ...rest] = d.grantedTickets
    st = { ...st, labDefi: { ...d, grantedTickets: rest, grantedTicketOrigins: d.grantedTicketOrigins.slice(1) } }
    emit()
    return first
}

/** Nb de tickets RACHETABLES (origine casino) en file. */
export function casinoTicketCount(): number {
    return st.labDefi.grantedTicketOrigins.filter((o) => o === "casino").length
}
/** Le barman RACHÈTE le 1er ticket d'origine casino : le retire de la file et renvoie sa valeur (0 si
 *  aucun rachetable). Le caller crédite les reps (1:1). */
export function redeemCasinoTicket(): number {
    const d = st.labDefi
    const i = d.grantedTicketOrigins.findIndex((o) => o === "casino")
    if (i < 0) return 0
    const value = d.grantedTickets[i]
    st = { ...st, labDefi: { ...d, grantedTickets: d.grantedTickets.filter((_, j) => j !== i), grantedTicketOrigins: d.grantedTicketOrigins.filter((_, j) => j !== i) } }
    emit()
    return value
}

/** CONVERSION TICKETS → CRÉDIT ROULETTE : engage TOUTE la file de tickets (toutes origines) sur la VRAIE
 *  table de roulette. Chaque ticket apporte sa valeur de mise (10/20/30/50) en crédit divisible (jouable
 *  case par case, non encaissable). Vide la file et renvoie le total converti (0 si aucun ticket). */
export function convertAllTicketsToCredit(): number {
    const d = st.labDefi
    if (d.grantedTickets.length === 0) return 0
    const total = d.grantedTickets.reduce((a, b) => a + b, 0)
    st = { ...st, labDefi: { ...d, grantedTickets: [], grantedTicketOrigins: [], rouletteCredit: d.rouletteCredit + total } }
    emit()
    return total
}

/** Le ticket GRATUIT du jour (Dieu Spaghetti) est-il disponible ? (1×/jour, `today` = jour serveur). */
export function dailyTicketAvailable(today: string): boolean {
    return !!today && st.labDefi.dailyTicketDate !== today
}

/** La cinématique roulette du Dieu Spaghetti a-t-elle déjà été montrée ? (one-shot). */
export function spagRouletteSeen(): boolean { return st.labDefi.spagRouletteSeen }
/** Marque la cinématique roulette comme vue (ne se rouvrira plus jamais à la connexion). */
export function markSpagRouletteSeen(): void {
    if (st.labDefi.spagRouletteSeen) return
    st = { ...st, labDefi: { ...st.labDefi, spagRouletteSeen: true } }
    emit()
}

/** Le cadeau de bienvenue (3 tickets) du Dieu Spaghetti a-t-il déjà été réclamé ? (one-shot à vie). */
export function spagWelcomeGiftClaimed(): boolean { return st.labDefi.spagWelcomeGift }
/** Réclame le cadeau de bienvenue du Dieu Spaghetti : 3 tickets roulette "spag" (à JOUER, non rachetables
 *  par le barman). Idempotent (pose le flag d'abord). Renvoie le nb de tickets réellement octroyés (0 si
 *  déjà réclamé ou file pleine). */
export function claimSpagWelcomeTickets(): number {
    if (st.labDefi.spagWelcomeGift) return 0
    st = { ...st, labDefi: { ...st.labDefi, spagWelcomeGift: true } } // flag AVANT octroi → jamais de double cadeau
    let granted = 0
    for (let i = 0; i < SPAG_GIFT_TICKET_COUNT; i++) {
        const before = st.labDefi.grantedTickets.length
        grantRouletteTicket(SPAG_GIFT_TICKET_VALUE, "spag")
        if (st.labDefi.grantedTickets.length > before) granted++
    }
    emit()
    return granted
}

// ════════════════ CRÉDIT ROULETTE (énergie offerte, jouable UNIQUEMENT à la table) ════════════════
/** Solde de crédit roulette (énergie offerte, non encaissable, dépensée avant les reps à la table). */
export function rouletteCreditBalance(): number { return st.labDefi.rouletteCredit }
/** Ajoute `n` au crédit roulette. */
export function grantRouletteCredit(n: number): void {
    if (runMode() === "run3") return // RUN 3 : aucun crédit roulette (énergie offerte) — source unique
    const add = Math.max(0, Math.floor(n))
    if (add <= 0) return
    st = { ...st, labDefi: { ...st.labDefi, rouletteCredit: st.labDefi.rouletteCredit + add } }
    emit()
}
/** Finance une mise de roulette : dépense le CRÉDIT d'abord, puis les reps. Renvoie false si fonds
 *  insuffisants (crédit + reps < montant). Les gains éventuels reviennent en reps (jamais en crédit). */
export function fundRouletteBet(amount: number): boolean {
    const a = Math.max(0, Math.floor(amount))
    const credit = st.labDefi.rouletteCredit
    if (credit + st.reps < a) return false
    const fromCredit = Math.min(credit, a)
    st = { ...st, reps: st.reps - (a - fromCredit), labDefi: { ...st.labDefi, rouletteCredit: credit - fromCredit } }
    trackBallLockSpend(a - fromCredit) // VŒU DU GÉNIE : mise roulette (part reps) = dépense
    emit()
    return true
}

// ÉVÉNEMENT D'UN JOUR (Dieu Spaghetti) : cadeau du 10e pas → crédit roulette (one-shot).
export function spagStepGiftDone(): boolean { return st.labDefi.spagStepGiftClaimed }
/** Réclame le cadeau du 10e pas : +STEP_GIFT_CREDIT de crédit roulette. Idempotent (flag d'abord).
 *  Renvoie le crédit octroyé (0 si déjà réclamé). */
export function claimSpagStepGift(): number {
    if (st.labDefi.spagStepGiftClaimed) return 0
    st = { ...st, labDefi: { ...st.labDefi, spagStepGiftClaimed: true, rouletteCredit: st.labDefi.rouletteCredit + STEP_GIFT_CREDIT } }
    emit()
    return STEP_GIFT_CREDIT
}

// ════════════════ BARMAN (casino) — achat "prix libre" + bénédictions SECRÈTES ════════════════
/** Prix plancher d'une potion au barman = prix boutique de la Potion de base. */
export function barmanPotionBasePrice(): number { return getItem("potion")?.price ?? 10 }

/** Achat d'une Potion au barman à PRIX LIBRE (≥ prix de base, payé en reps, surcoût perdu).
 *  Donne 1 Potion + (secret, jamais affiché) une bénédiction selon le MULTIPLE exact du prix :
 *  ×2 = esquive ×2 · ×3 = crit garanti · ×4 = chance roulette 25 % · ×5 = gain garanti plafonné. */
export function buyBarmanPotion(priceReps: number): { ok: boolean; reason?: "min" | "energy" } {
    const base = barmanPotionBasePrice()
    const price = Math.floor(priceReps)
    if (price < base) return { ok: false, reason: "min" }
    if (st.reps < price) return { ok: false, reason: "energy" }
    spendReps(price)
    addItem("potion", 1)
    const d = st.labDefi
    const mult = price % base === 0 ? price / base : 0
    let battle = d.battleBlessings
    let luck = d.rouletteLuck
    if (mult === 2) battle = [...battle, "eva" as const].slice(-BLESSING_QUEUE_MAX)
    else if (mult === 3) battle = [...battle, "crit" as const].slice(-BLESSING_QUEUE_MAX)
    else if (mult === 4) luck = [...luck, { kind: "luck25" as const, cap: price }].slice(-BLESSING_QUEUE_MAX)
    else if (mult === 5) luck = [...luck, { kind: "luckMax" as const, cap: price }].slice(-BLESSING_QUEUE_MAX)
    // SECRET : tous les N achats cumulés (séquence indevinable), la prochaine fouille devient gagnante.
    const newCount = d.barmanPotionsBought + 1
    const blessed = isSecretChipMilestone(newCount) ? true : d.blessedSearch
    st = { ...st, labDefi: { ...st.labDefi, barmanPotionsBought: newCount, battleBlessings: battle, rouletteLuck: luck, blessedSearch: blessed } }
    emit()
    return { ok: true }
}

// ════════════════ JETONS INVISIBLES (casino, SECRET) — fouille au sol ════════════════
/** Génère (1×/jour) les jetons cachés sur des cases-sol aléatoires du casino. `quotaReached` = quota
 *  journalier déjà validé → +1 case gagnante bonus ce jour-là. Idempotent par `today`. */
export function ensureDailyChips(today: string, quotaReached: boolean): boolean {
    if (!today) return false
    const d = st.labDefi
    if (d.chipDay === today) return false
    let n = CHIP_MIN + Math.floor(Math.random() * (CHIP_MAX - CHIP_MIN + 1)) // 2..6 cases gagnantes
    if (quotaReached) n += 1
    const pool = casinoFloorTiles()
    const chips: Array<{ x: number; y: number; count: number }> = []
    for (let i = 0; i < n && pool.length > 0; i++) {
        const t = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]
        chips.push({ x: t.x, y: t.y, count: CHIP_MIN + Math.floor(Math.random() * (CHIP_MAX - CHIP_MIN + 1)) })
    }
    st = { ...st, labDefi: { ...d, chipDay: today, chips, chipSearched: [] } }
    emit()
    return true
}

/** Fouille la case-sol (x,y) du casino (1×/case/jour). Renvoie le nb de tickets casino trouvés ; `0` =
 *  fouille fraîche mais vide ; `-1` = no-op (case hors-sol ou déjà fouillée aujourd'hui). Une case
 *  gagnante octroie autant de tickets (valeur de base). Si une bénédiction secrète est armée, une case
 *  VIDE devient gagnante (puis la bénédiction tombe). */
export function searchChipTile(x: number, y: number): number {
    const d = st.labDefi
    if (!isCasinoFloorTile(x, y)) return -1
    const key = `${x},${y}`
    if (d.chipSearched.includes(key)) return -1
    const chip = d.chips.find((c) => c.x === x && c.y === y)
    let count = chip?.count ?? 0
    let blessed = d.blessedSearch
    if (count === 0 && blessed) {
        count = CHIP_MIN + Math.floor(Math.random() * (CHIP_MAX - CHIP_MIN + 1))
        blessed = false
    }
    const chips = chip ? d.chips.filter((c) => !(c.x === x && c.y === y)) : d.chips
    st = { ...st, labDefi: { ...d, chips, chipSearched: [...d.chipSearched, key], blessedSearch: blessed } }
    emit()
    let granted = 0
    for (let i = 0; i < count; i++) {
        const before = st.labDefi.grantedTickets.length
        grantRouletteTicket(CHIP_TICKET_VALUE, "casino")
        if (st.labDefi.grantedTickets.length > before) granted++
    }
    return granted
}

/** Consomme la prochaine bénédiction de COMBAT (à la prise d'une potion en combat). null si aucune. */
export function consumeBattleBlessing(): "eva" | "crit" | null {
    const d = st.labDefi
    if (d.battleBlessings.length === 0) return null
    const [first, ...rest] = d.battleBlessings
    st = { ...st, labDefi: { ...d, battleBlessings: rest } }
    emit()
    return first
}

/** Jeton de chance roulette en attente (sans le consommer) — lu avant de parier seul. */
export function peekRouletteLuck(): { kind: "luck25" | "luckMax"; cap: number } | null {
    return st.labDefi.rouletteLuck[0] ?? null
}
/** Consomme le prochain jeton de chance roulette. null si aucun. */
export function consumeRouletteLuck(): { kind: "luck25" | "luckMax"; cap: number } | null {
    const d = st.labDefi
    if (d.rouletteLuck.length === 0) return null
    const [first, ...rest] = d.rouletteLuck
    st = { ...st, labDefi: { ...d, rouletteLuck: rest } }
    emit()
    return first
}
/** Décompte un gain truqué du plafond du 1er jeton (récupération du prix de la potion). Quand le cap
 *  est épuisé, le jeton est consommé (la potion a fait son office). */
export function decrementRouletteLuck(netWon: number): void {
    const d = st.labDefi
    if (d.rouletteLuck.length === 0 || netWon <= 0) return
    const [first, ...rest] = d.rouletteLuck
    const remaining = first.cap - Math.floor(netWon)
    const luck = remaining > 0 ? [{ ...first, cap: remaining }, ...rest] : rest
    st = { ...st, labDefi: { ...d, rouletteLuck: luck } }
    emit()
}

/** Le carrousel d'explication de la génétique a-t-il déjà été montré ? (one-shot, post-capture). */
/** ARC LAMPE & GÉNIE — marque le colporteur rencontré/battu (GLOBAL au profil) → le génie n'apparaît qu'1× par
 *  profil (plus à chaque run). Carry across-monde (comme customDaemons) ; frais pour un NOUVEAU profil. */
export function markGenieArcSeen(): void {
    if (st.genieArcSeen) return
    st = { ...st, genieArcSeen: true }
    emit()
}
export function isGenieArcSeen(): boolean { return !!st.genieArcSeen }
/** MODE GENÈSE — profil « 6 Daemons craftés / zéro capture » actif ? */
export function isGenesisMode(): boolean { return !!st.genesisMode }
/** MODE GENÈSE — la CAPTURE est-elle verrouillée ? (mode actif ET Ligue de Fusion pas encore gagnée = fusleague_or). */
export function genesisCaptureLocked(): boolean { return !!st.genesisMode && !st.defeatedTrainers.includes("fusleague_or") }
export function geneIntroSeen(): boolean { return st.labDefi.geneIntroSeen }
/** Marque le carrousel génétique comme vu (ne se rejouera plus). */
export function markGeneIntroSeen(): void {
    if (st.labDefi.geneIntroSeen) return
    st = { ...st, labDefi: { ...st.labDefi, geneIntroSeen: true } }
    emit()
}

/** ROULETTE MULTIJOUEUR — réclame le gain d'une manche UNE seule fois (idempotent, anti-double-crédit).
 *  Renvoie true si c'est la 1re réclamation (le client doit alors créditer ses reps), false si déjà fait.
 *  Persistant (save) → réconciliation robuste même après refresh / déconnexion en cours de manche. */
export function markRouletteClaimed(roundId: string): boolean {
    if (!roundId) return false
    const d = st.labDefi
    if (d.rouletteClaimed.includes(roundId)) return false
    const next = [...d.rouletteClaimed, roundId].slice(-ROULETTE_CLAIMED_MAX)
    st = { ...st, labDefi: { ...d, rouletteClaimed: next } }
    emit()
    return true
}

/** Joue le ticket GRATUIT du jour (valeur DAILY_TICKET_VALUE), HORS file de boss. Marque le jour
 *  consommé. 🤫 1er pari du joueur gagné d'office ; ensuite aléatoire. Gain = mise × 10. */
export function playDailyTicketSpin(betCase: number, today: string): CasinoTicketResult {
    if (runMode() === "run3") return { winningCase: -1, won: false, winAmount: 0, betValue: 0 } // casino fermé en run 3
    const d = st.labDefi
    const betValue = DAILY_TICKET_VALUE
    const firstBet = !d.casinoFirstBetDone
    const winningCase = firstBet ? betCase : Math.floor(Math.random() * CASINO_NUM_CASES)
    const won = winningCase === betCase
    const winAmount = won ? betValue * CASINO_WIN_MULT : 0
    const beforeDaily = st.reps
    const newReps = won ? Math.min(st.repsCap, st.reps + winAmount) : st.reps
    st = { ...st, reps: newReps, labDefi: { ...d, dailyTicketDate: today, casinoFirstBetDone: true } }
    logEnergyIncome("🎟️ Ticket gratuit", newReps - beforeDaily) // JOURNAL : gain crédité (0 si perdu → ignoré)
    emit()
    return { winningCase, won, winAmount, betValue }
}

/**
 * Joue le PROCHAIN ticket de BOSS de la file (FIFO), mise sur UNE case. Indépendant du casino du labo :
 * ne touche NI le cumul Tonytony, NI la série, NI la banqueroute, NI le motif. 🤫 Le TOUT PREMIER
 * pari du joueur est gagné d'office (case gagnante = sa mise) ; ensuite, aléatoire. Gain = mise × 10.
 * Renvoie un résultat à winningCase=-1/betValue=0 si aucun ticket en attente (no-op).
 */
export function playTicketSpin(betCase: number): CasinoTicketResult {
    if (runMode() === "run3") return { winningCase: -1, won: false, winAmount: 0, betValue: 0 } // casino fermé en run 3
    const d = st.labDefi
    const betValue = d.grantedTickets[0]
    if (betValue === undefined) return { winningCase: -1, won: false, winAmount: 0, betValue: 0 }
    const firstBet = !d.casinoFirstBetDone
    const winningCase = firstBet ? betCase : Math.floor(Math.random() * CASINO_NUM_CASES)
    const won = winningCase === betCase
    const winAmount = won ? betValue * CASINO_WIN_MULT : 0
    const beforeTicket = st.reps
    const newReps = won ? Math.min(st.repsCap, st.reps + winAmount) : st.reps
    st = { ...st, reps: newReps, labDefi: { ...d, grantedTickets: d.grantedTickets.slice(1), casinoFirstBetDone: true } }
    logEnergyIncome("🎟️ Ticket", newReps - beforeTicket) // JOURNAL : gain crédité (0 si perdu → ignoré)
    emit()
    return { winningCase, won, winAmount, betValue }
}

/** PILIER DU CASINO selon le monde : Tonytony (run 1) ou son alter-ego MEROREM (run 2). Le cumul casino
 *  (labDefi, PAR MONDE : remis à zéro en NG+) débloque l'un OU l'autre aux MÊMES paliers (1000 / 5000).
 *  Source unique partagée par le don, le shiny et l'UI (labo/croupier/roulette) → jamais de nom incohérent. */
export function casinoPillar(): { species: string; name: string; emoji: string } {
    return effectiveRunWorld() === "ngplus" && !legacyTonytonyPillarInReplay() // rejeu du run 2 : Merorem, comme au vrai run 2
        ? { species: MEROREM_SPECIES, name: "Merorem", emoji: "🦠" }
        : { species: TONYTONY_SPECIES, name: "Tonytony", emoji: "🥚" }
}

/** TRANSITION (27/10/2026) : bulle de rejeu du run 2 ouverte AVANT que le casino suive le run joué, dont le pilier reçu à
 *  1000 ⚡ est un TONYTONY (et aucun Merorem possédé) → labo, croupier, roulette et shiny à 5000 gardent « Tonytony ».
 *  Une bulle neuve reçoit, affiche et fait briller un Merorem. */
function legacyTonytonyPillarInReplay(): boolean {
    // Trace DURABLE du don (pas la possession actuelle, qui change si le joueur relâche ou échange) : grantTonytony fait
    //   markCaughtThisRun(espèce remise) ; caughtThisRun est propre à la bulle (remis à zéro au départ) et aucun échange ne
    //   l'alimente. Un TONYTONY y figure seulement si la bulle l'a reçu en pilier avant le correctif.
    return getActiveWorld() === "replay" && st.labDefi.tonytonyClaimed && st.caughtThisRun.includes(TONYTONY_SPECIES)
}

/**
 * Remet le PILIER du casino (Tonytony run 1 / Merorem run 2, one-shot) si le cumul casino atteint la cible.
 * Crée l'instance niveau TONYTONY_LEVEL, l'ajoute (équipe si place, sinon PC) + Pokédex, pose le flag.
 * Renvoie le placement, ou null si pas éligible (déjà réclamé / cumul insuffisant).
 */
export function grantTonytony(): "team" | "pc" | null {
    const d = st.labDefi
    if (d.tonytonyClaimed || d.casinoTotalWon < TONYTONY_TARGET) return null
    const species = casinoPillar().species // run 2 → Merorem, sinon Tonytony
    const mon = createMonInstance(species, TONYTONY_LEVEL, { owned: true })
    st = { ...st, labDefi: { ...d, tonytonyClaimed: true } } // pose le flag AVANT (anti double-don)
    const where = addCaught(mon) // gère équipe pleine → PC + estampille l'ownership ; emit()
    markCaught(species); markCaughtThisRun(species) // entrée Pokédex (+ « ce run »)
    return where
}

/**
 * CAPSTONE 5000 : rend SHINY le pilier du casino (Tonytony run 1 / Merorem run 2, one-shot). Le retrouve
 * dans l'équipe puis le PC ; s'il n'en a plus (relâché/échangé), en redonne un SHINY. Renvoie où, ou null.
 */
export function makeTonytonyShiny(): "team" | "pc" | "new" | null {
    const d = st.labDefi
    // Invariant : on ne peut rendre shiny QUE si le pilier de base a déjà été réclamé (1000⚡). L'UI le garantit
    // déjà, mais on le verrouille aussi ici (défense en profondeur : pas de shiny gratuit sans le don de base).
    if (d.tonytonyShiny || !d.tonytonyClaimed || d.casinoTotalWon < TONYTONY_SHINY_TARGET) return null
    const species = casinoPillar().species // run 2 → Merorem, sinon Tonytony (bulle du run 2 d'avant le 27/10 : Tonytony reçu)
    const ti = st.team.findIndex((m) => m.speciesId === species)
    if (ti >= 0) {
        const team = st.team.slice(); team[ti] = { ...team[ti], shiny: true }
        st = { ...st, team, labDefi: { ...d, tonytonyShiny: true } }
        emit(); return "team"
    }
    const pi = st.pc.findIndex((m) => m.speciesId === species)
    if (pi >= 0) {
        const pc = st.pc.slice(); pc[pi] = { ...pc[pi], shiny: true }
        st = { ...st, pc, labDefi: { ...d, tonytonyShiny: true } }
        emit(); return "pc"
    }
    // Plus de pilier → on en redonne un SHINY.
    const mon = createMonInstance(species, TONYTONY_LEVEL, { owned: true })
    mon.shiny = true
    st = { ...st, labDefi: { ...d, tonytonyShiny: true } }
    addCaught(mon)
    markCaught(species); markCaughtThisRun(species)
    return "new"
}

/** Soin complet de l'équipe (Centre Daemon) : PV max, statut effacé, PP refaits. */
export function healAllTeam() {
    st = {
        ...st,
        team: st.team.map((m): MonInstance => {
            const sp = getSpecies(m.speciesId)
            const max = sp ? fullStats(m, sp).hp : m.currentHp
            return {
                ...m,
                currentHp: max,
                status: "NONE",
                statusCounter: 0,
                moves: m.moves.map((mv) => ({ ...mv, pp: mv.ppMax })),
            }
        }),
    }
    bumpStat("heals") // STAT : soin d'équipe (Centre Pokémon / soin complet)
    emit()
}

/** 🧞 VŒU DE GASS — soin des Daemons ENCORE DEBOUT (PV max, statut levé, PP pleins) ; les K.O. le restent (choix de Sartay :
 *  le Centre garde son utilité). Ne compte pas comme un soin d'équipe (stat « heals » intacte). Renvoie true si le soin a SERVI
 *  (au moins un Daemon debout n'était pas au complet) : les pansements du Voleur ne sont décomptés qu'à cette condition. */
export function healStandingTeam(): boolean {
    let changed = false
    const team = st.team.map((m): MonInstance => {
        if (m.currentHp <= 0) return m
        const sp = getSpecies(m.speciesId)
        const max = sp ? fullStats(m, sp).hp : m.currentHp
        if (m.currentHp === max && m.status === "NONE" && m.moves.every((mv) => mv.pp === mv.ppMax)) return m
        changed = true
        return { ...m, currentHp: max, status: "NONE", statusCounter: 0, moves: m.moves.map((mv) => ({ ...mv, pp: mv.ppMax })) }
    })
    if (!changed) return false
    st = { ...st, team }
    emit()
    return true
}

/**
 * Réordonne les attaques d'un Daemon (équipe OU PC) : déplace le slot `from` vers `to`.
 * L'ordre des slots = l'ordre affiché en combat (le curseur démarre en haut). Persistance par l'appelant.
 */
export function reorderMove(uid: string, from: number, to: number) {
    const applyTo = (list: MonInstance[]): MonInstance[] | null => {
        const idx = list.findIndex((m) => m.uid === uid)
        if (idx < 0) return null
        const mon = list[idx]
        if (from < 0 || to < 0 || from >= mon.moves.length || to >= mon.moves.length || from === to) return null
        const moves = [...mon.moves]
        const [moved] = moves.splice(from, 1)
        moves.splice(to, 0, moved)
        const next = [...list]
        next[idx] = { ...mon, moves }
        return next
    }
    const t = applyTo(st.team)
    if (t) { st = { ...st, team: t }; emit(); return }
    const p = applyTo(st.pc)
    if (p) { st = { ...st, pc: p }; emit() }
}

// ============================================================
// PC / boîtes — dépôt, retrait, renommage, soin hors combat
// ============================================================

/** Copie SOIGNÉE d'un Daemon (PV pleins + statut effacé + PP refaits) — appliquée à tout Daemon ENTRANT au PC.
 *  Le PC agit comme un « repos » : plus besoin de sortir un Daemon blessé + passer au Centre. */
function healedForPc(m: MonInstance): MonInstance {
    const sp = getSpecies(m.speciesId)
    const max = sp ? fullStats(m, sp).hp : m.currentHp
    return { ...m, currentHp: max, status: "NONE", statusCounter: 0, moves: m.moves.map((mv) => ({ ...mv, pp: mv.ppMax })) }
}

/** Dépose un Daemon de l'équipe vers le PC (SOIGNÉ à l'arrivée). Refuse de vider entièrement l'équipe. */
export function depositToPc(uid: string): { ok: boolean; reason?: "introuvable" | "last" } {
    const idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) return { ok: false, reason: "introuvable" }
    if (st.team.length <= 1) return { ok: false, reason: "last" }
    const mon = healedForPc(st.team[idx])
    st = { ...st, team: st.team.filter((_, i) => i !== idx), pc: [...st.pc, mon] }
    emit()
    return { ok: true }
}

/** Retire un Daemon du PC vers l'équipe. Refuse si l'équipe est pleine OU si le Daemon est posé sur l'étal (listed). */
export function withdrawFromPc(uid: string): { ok: boolean; reason?: "introuvable" | "full" | "listed" } {
    if (st.team.length >= TEAM_MAX) return { ok: false, reason: "full" }
    const idx = st.pc.findIndex((m) => m.uid === uid)
    if (idx < 0) return { ok: false, reason: "introuvable" }
    if (st.pc[idx].tradeState === "listed") return { ok: false, reason: "listed" } // engagé sur l'étal → verrouillé
    const mon = st.pc[idx]
    st = { ...st, pc: st.pc.filter((_, i) => i !== idx), team: [...st.team, mon] }
    emit()
    return { ok: true }
}

/** SWAP 1-ACTION équipe↔PC en une seule écriture. `pcUid` entre dans l'équipe ; si l'équipe est PLEINE, `teamUid` en
 *  sort (à la MÊME position → lead/ordre préservé) et part au PC SOIGNÉ. Si l'équipe a de la place, `teamUid` est ignoré. */
export function swapTeamPc(pcUid: string, teamUid?: string): { ok: boolean; reason?: "introuvable" | "listed" | "full" } {
    const pcIdx = st.pc.findIndex((m) => m.uid === pcUid)
    if (pcIdx < 0) return { ok: false, reason: "introuvable" }
    if (st.pc[pcIdx].tradeState === "listed") return { ok: false, reason: "listed" } // engagé sur l'étal → verrouillé
    const incoming = st.pc[pcIdx]
    if (st.team.length < TEAM_MAX) { // place libre → simple retrait
        st = { ...st, pc: st.pc.filter((_, i) => i !== pcIdx), team: [...st.team, incoming] }
        emit(); return { ok: true }
    }
    if (!teamUid) return { ok: false, reason: "full" } // équipe pleine → il faut choisir qui sort
    const teamIdx = st.team.findIndex((m) => m.uid === teamUid)
    if (teamIdx < 0) return { ok: false, reason: "introuvable" }
    const outgoing = healedForPc(st.team[teamIdx])   // le sortant part au PC → soigné (cohérent avec depositToPc)
    const team = [...st.team]; team[teamIdx] = incoming // l'entrant prend la place EXACTE du sortant
    st = { ...st, team, pc: st.pc.filter((_, i) => i !== pcIdx).concat(outgoing) }
    emit(); return { ok: true }
}

/** RELÂCHE définitivement un Daemon de la RÉSERVE (PC) — retiré du jeu, ne revient pas. On ne relâche QUE depuis
 *  le PC (l'équipe n'est jamais concernée) → aucun risque de se retrouver sans Daemon. Refuse si posé sur l'étal. */
/** Relâche un Daemon (ÉQUIPE ou PC) par uid — sert à retirer un meme de clan « illégal » (mode fun). No-op si listé pour échange. */
/** HAUTS FAITS à la RELÂCHE : génome quasi-parfait (IV total ≥ 75/90) ou surentraîné (EV total > 100). Marqueurs one-shot. */
function checkReleaseAchievements(mon: MonInstance): void {
    const add: string[] = []
    const ivTotal = Object.values(mon.ivs ?? {}).reduce((s, v) => s + (v ?? 0), 0)
    const evTotal = Object.values(mon.ev ?? {}).reduce((s, v) => s + (v ?? 0), 0)
    if (ivTotal >= 75 && !st.defeatedTrainers.includes("ach_release_iv")) add.push("ach_release_iv")
    if (evTotal > 100 && !st.defeatedTrainers.includes("ach_release_ev")) add.push("ach_release_ev")
    if (add.length) st = { ...st, defeatedTrainers: [...st.defeatedTrainers, ...add] }
}
/** Profondeur d'évolution d'une espèce depuis sa racine (1=base, 2=stade 2, 3=stade final d'une lignée à 3). */
function evoStage(id: string): number {
    let cur = baseSpeciesOf(id), stage = 1, guard = 0
    while (cur !== id && guard < 6) { const next = getSpecies(cur)?.evolution?.toId; if (!next) break; cur = next; stage++; guard++ }
    return stage
}
/** HAUT FAIT « 6 Daemons au stade final » : marque `ach_evo3:<racine>` quand une espèce STADE 3 (finale, lignée à 3) est atteinte. */
export function recordEvo3IfFinal(speciesId: string): void {
    // TOUTE évolution (combat, échange, Chen) pose le marqueur PERMANENT du haut fait « evolve » (audit 26/10/2026).
    if (!st.defeatedTrainers.includes("ach_evolved")) { st = { ...st, defeatedTrainers: [...st.defeatedTrainers, "ach_evolved"] }; emit() }
    const sp = getSpecies(speciesId)
    if (!sp || sp.evolution) return          // peut encore évoluer → pas un stade final
    if (evoStage(speciesId) < 3) return       // lignée < 3 stades (mono/2-stades) → ne compte pas
    const marker = `ach_evo3:${baseSpeciesOf(speciesId)}`
    if (!st.defeatedTrainers.includes(marker)) { st = { ...st, defeatedTrainers: [...st.defeatedTrainers, marker] }; emit() }
}
/** HAUTS FAITS de COMPOSITION (victoire dresseur/miroir) : équipe 100 % mono-stade + mono-type (par type commun). Idempotent. */
export function recordTeamCompoAchievements(team: readonly MonInstance[]): void {
    if (!team.length) return
    const add: string[] = []
    // mono-stade : CHAQUE membre est une espèce RACINE qui n'évolue pas (« base unique »)
    const allMono = team.every((m) => { const sp = getSpecies(m.speciesId); return !!sp && !sp.evolution && baseSpeciesOf(m.speciesId) === m.speciesId })
    if (allMono && !st.defeatedTrainers.includes("ach_monostage_win")) add.push("ach_monostage_win")
    // mono-type : intersection des types de TOUS les membres → un marqueur par type commun
    let common: string[] | null = null
    for (const m of team) {
        const t = (getSpecies(m.speciesId)?.types ?? []) as string[]
        common = common === null ? [...t] : common.filter((x) => t.includes(x))
    }
    for (const t of common ?? []) { const mkid = `ach_monotype:${t}`; if (!st.defeatedTrainers.includes(mkid) && !add.includes(mkid)) add.push(mkid) }
    if (add.length) { st = { ...st, defeatedTrainers: [...st.defeatedTrainers, ...add] }; emit() }
}
/** HAUTS FAITS de LIGUE (défi d'équipe, choix Sartay 08/09) — posés QUAND ON BAT LA LIGUE (Champion, rejouable — ou
 *  la Ligue de Fusion via ses parents). Idempotents (marqueurs one-shot dans defeatedTrainers, lus par run1Badges). */
export function awardLeagueCompoMarkers(clone: boolean, monotype: boolean): void {
    const add: string[] = []
    if (clone && !st.defeatedTrainers.includes("ach_league_clone")) add.push("ach_league_clone")       // 6 « clones » (même espèce/parent, écart ≤30 niv)
    if (monotype && !st.defeatedTrainers.includes("ach_league_monotype")) add.push("ach_league_monotype") // 6 du même type
    if (add.length) { st = { ...st, defeatedTrainers: [...st.defeatedTrainers, ...add] }; emit() }
}
/** Évalue l'équipe (RÉGULIÈRE) qui vient de vaincre la Ligue : « 6 clones » (même espèce, écart de niveau ≤ 30) et/ou
 *  « mono-type » (un type commun aux 6). Exige une équipe COMPLÈTE (≥6). Cf. awardLeagueCompoMarkers. */
export function recordLeagueCompoAchievements(team: readonly MonInstance[]): void {
    if (team.length < 6) return
    const sameSpecies = team.every((m) => m.speciesId === team[0].speciesId)
    const levels = team.map((m) => m.level)
    const clone = sameSpecies && (Math.max(...levels) - Math.min(...levels)) <= 30
    let common: string[] | null = null
    for (const m of team) { const t = (getSpecies(m.speciesId)?.types ?? []) as string[]; common = common === null ? [...t] : common.filter((x) => t.includes(x)) }
    awardLeagueCompoMarkers(clone, (common?.length ?? 0) > 0)
}
/** CONSOLATION « 10 balls d'affilée sans capturer » : série de captures ratées (remise à zéro à la réussite). */
export function recordCaptureResult(caught: boolean): void {
    const t = st.achTrack
    if (caught) { if (t.ballMiss !== 0) { st = { ...st, achTrack: { ...t, ballMiss: 0 } }; emit() } return }
    const ballMiss = t.ballMiss + 1
    const add = ballMiss >= 10 && !st.defeatedTrainers.includes("ach_ball_miss10") ? ["ach_ball_miss10"] : []
    st = { ...st, achTrack: { ...t, ballMiss }, defeatedTrainers: add.length ? [...st.defeatedTrainers, ...add] : st.defeatedTrainers }
    emit()
}
/** CONSOLATIONS de DÉFAITE : 3 défaites d'affilée vs le MÊME PNJ + 10 défaites/jour. Réinitialise aussi la série « sans KO ». */
export function recordBattleLoss(trainerId: string, today: string): void {
    const t = st.achTrack
    const foeLoss = trainerId && trainerId === t.foeId ? t.foeLoss + 1 : 1
    const lossCount = (t.lossDate === today ? t.lossCount : 0) + 1
    const add: string[] = []
    if (foeLoss >= 3 && !st.defeatedTrainers.includes("ach_samefoe_loss3")) add.push("ach_samefoe_loss3")
    if (lossCount >= 10 && !st.defeatedTrainers.includes("ach_losses10_day")) add.push("ach_losses10_day")
    st = { ...st, achTrack: { ...t, foeId: trainerId || t.foeId, foeLoss, lossDate: today, lossCount, noKoWins: 0 }, defeatedTrainers: add.length ? [...st.defeatedTrainers, ...add] : st.defeatedTrainers }
    emit()
}
/** VICTOIRE contre un dresseur : casse la série « 3 défaites D'AFFILÉE contre le même » (avant le 26/10/2026,
 *  perdre/gagner/perdre/gagner/perdre validait le haut fait). */
export function resetFoeLossStreak(trainerId: string): void {
    const t = st.achTrack
    if (!trainerId || t.foeId !== trainerId || t.foeLoss === 0) return
    st = { ...st, achTrack: { ...t, foeLoss: 0 } }
    emit()
}
/** MAÎTRISE « 10 combats dresseur sans un seul KO subi » : série de victoires 0-KO (remise à zéro dès qu'un KO est subi). */
export function recordTrainerWinNoKo(faintsTaken: number): void {
    const t = st.achTrack
    if (faintsTaken > 0) { if (t.noKoWins !== 0) { st = { ...st, achTrack: { ...t, noKoWins: 0 } }; emit() } return }
    const noKoWins = t.noKoWins + 1
    const add = noKoWins >= 10 && !st.defeatedTrainers.includes("ach_noko_win10") ? ["ach_noko_win10"] : []
    st = { ...st, achTrack: { ...t, noKoWins }, defeatedTrainers: add.length ? [...st.defeatedTrainers, ...add] : st.defeatedTrainers }
    emit()
}
/** Relâche un Daemon de l'équipe ou du PC. ARTISANE (Sartay, 18/11/2026, D3) : sa pièce équipée est DÉTRUITE (retirée du
 *  sac) ; le compteur à vie ne bouge pas. Idem pour releaseFromPc. */
export function releaseAnyMon(uid: string): boolean {
    const teamMon = st.team.find((m) => m.uid === uid)
    if (teamMon) { checkReleaseAchievements(teamMon); st = { ...st, team: st.team.filter((m) => m.uid !== uid), ...withoutDepartedPiece(st, uid) }; emit(); return true }
    return releaseFromPc(uid).ok
}
export function releaseFromPc(uid: string): { ok: boolean; reason?: "introuvable" | "listed" } {
    const idx = st.pc.findIndex((m) => m.uid === uid)
    if (idx < 0) return { ok: false, reason: "introuvable" }
    if (st.pc[idx].tradeState === "listed") return { ok: false, reason: "listed" }
    checkReleaseAchievements(st.pc[idx])
    st = { ...st, pc: st.pc.filter((_, i) => i !== idx), ...withoutDepartedPiece(st, uid) }
    emit()
    return { ok: true }
}

// === ÉCHANGE ASYNCHRONE — escrow SOFT par drapeau (aucune suppression au dépôt). ===
/** Pose le drapeau "listed" sur un Daemon de la RÉSERVE (l'étal l'a accepté côté serveur). Le Daemon reste en boîte.
 *  ARTISANE (Sartay, 18/11/2026) : sa pièce est partie sur l'étal avec la photo du Daemon (tradePayloadOf) et y reste FIGÉE
 *  tant qu'il est engagé (forge et (dés)équipement refusés : cf. pieceLockedByListing) ; elle ne quitte le sac qu'à l'échange
 *  conclu (removeTradedMon), jamais au retrait de l'étal ni à une offre refusée. */
export function listMonForTrade(uid: string, listingId: string): boolean {
    const idx = st.pc.findIndex((m) => m.uid === uid)
    if (idx < 0 || st.pc[idx].tradeState === "listed") return false
    const pc = [...st.pc]; pc[idx] = { ...pc[idx], tradeState: "listed", tradeListingId: listingId }
    st = { ...st, pc }
    emit()
    return true
}
/** Lève le drapeau "listed" (retrait de l'étal / offre annulée / refusée) : le Daemon redevient utilisable. */
export function unlistMon(uid: string): void {
    const idx = st.pc.findIndex((m) => m.uid === uid)
    if (idx < 0 || st.pc[idx].tradeState !== "listed") return
    const pc = [...st.pc]; const { tradeState, tradeListingId, ...rest } = pc[idx]; void tradeState; void tradeListingId; pc[idx] = rest
    st = { ...st, pc }
    emit()
}
/** RETIRE un Daemon échangé (à l'échange conclu seulement). Cherche équipe ET PC par sûreté. Idempotent.
 *  ARTISANE (Sartay, 18/11/2026, D3) : sa pièce part avec lui (le receveur la reçoit de la livraison) → elle sort de mon sac,
 *  à ce moment-là seulement. Compteur à vie inchangé. */
export function removeTradedMon(uid: string): void {
    const inPc = st.pc.some((m) => m.uid === uid), inTeam = st.team.some((m) => m.uid === uid)
    if (!inPc && !inTeam) return
    st = { ...st, pc: st.pc.filter((m) => m.uid !== uid), team: st.team.filter((m) => m.uid !== uid), ...withoutDepartedPiece(st, uid) }
    emit()
}
/** AUTO-RÉPARATION au chargement : tout Daemon "listed" dont l'étal n'existe plus côté serveur est délisté
 *  (jamais bloqué à tort). `activeIds` = ids des étals/offres encore vivants pour ce joueur. */
export function reconcileListedMons(activeIds: readonly string[]): void {
    const set = new Set(activeIds)
    let changed = false
    const pc = st.pc.map((m) => {
        if (m.tradeState === "listed" && !set.has(m.tradeListingId ?? "")) {
            changed = true; const { tradeState, tradeListingId, ...rest } = m; void tradeState; void tradeListingId; return rest
        }
        return m
    })
    if (changed) { st = { ...st, pc }; emit() }
}

/** AUTO-RÉPARATION (2) à l'ouverture du Grand Marchand : remet le verrou « en vente » sur un Daemon du PC posé sur un étal ou
 *  proposé dans une offre encore vivante, s'il l'a perdu (la save oubliait ce drapeau avant le 28/10/2026 : 7 étals et 1 offre
 *  étaient déverrouillés en prod). Renvoie true si un verrou a été remis. */
export function relockListedMons(active: readonly { id: string; uid?: string }[]): boolean {
    const byUid = new Map<string, string>()
    for (const a of active) if (a.uid && a.id) byUid.set(a.uid, a.id)
    if (!byUid.size) return false
    let changed = false
    const pc = st.pc.map((m) => {
        const id = byUid.get(m.uid)
        if (!id || (m.tradeState === "listed" && m.tradeListingId === id)) return m
        changed = true
        return { ...m, tradeState: "listed" as const, tradeListingId: id }
    })
    if (changed) { st = { ...st, pc }; emit() }
    return changed
}

/** ÉCHANGE ASYNCHRONE (Grand Marchand) — ajoute au PC un Daemon reçu via une livraison serveur. On lui pose un
 *  uid FRAIS (anti-collision) et on le range dans la réserve. Renvoie false si le blob est invalide (espèce inconnue).
 *  ARTISANE (Sartay, 18/11/2026, D3) : la pièce qui l'accompagne (forme explicite et bornée rangée par le serveur sous
 *  TRADE_PIECE_KEY) devient une pièce NEUVE de mon sac, liée à son uid frais et équipée ; son objet tenu retourne au sac.
 *  Un signatureItem dans le JSON n'est jamais cru. */
let tradeMonSeq = 0
export function addTradedMonToPc(raw: unknown): boolean {
    if (!raw || typeof raw !== "object") return false
    const { mon: m, piece } = unpackTradedMon(raw as MonInstance)
    if (typeof m.speciesId !== "string" || !getSpecies(m.speciesId)) return false
    const { tradeState: _ts, tradeListingId: _tl, ...clean } = m // jamais de verrou « en vente » venu du vendeur
    void _ts; void _tl
    const rec = withReceivedPiece(st.craftedItems, st.items, { ...clean, uid: `trade-${m.speciesId}-${Date.now()}-${++tradeMonSeq}` }, piece)
    // HAUT FAIT run 2 « échanger un shiny » : recevoir un shiny via un échange P2P (scopé au monde actif).
    const dt = m.shiny && !st.defeatedTrainers.includes("ach_trade_shiny") ? [...st.defeatedTrainers, "ach_trade_shiny"] : st.defeatedTrainers
    st = { ...st, pc: [...st.pc, rec.mon], craftedItems: rec.craftedItems, items: rec.items, defeatedTrainers: dt }
    emit()
    return true
}

/** Échange la position de deux Daemons de l'équipe (réordonnancement manuel). */
export function swapTeam(uidA: string, uidB: string): boolean {
    if (uidA === uidB) return false
    const i = st.team.findIndex((m) => m.uid === uidA)
    const j = st.team.findIndex((m) => m.uid === uidB)
    if (i < 0 || j < 0) return false
    const team = [...st.team]
    ;[team[i], team[j]] = [team[j], team[i]]
    st = { ...st, team }
    emit()
    return true
}

/** Renomme un Daemon (équipe ou PC). Vide → réinitialise au nom d'espèce. Max 12 car. */
export function renameDaemon(uid: string, nickname: string) {
    const target = st.team.find((m) => m.uid === uid) ?? st.pc.find((m) => m.uid === uid)
    if (target?.traded) return // surnom VERROUILLÉ sur un Daemon reçu en échange (cohérent avec l'UI + le flag traded)
    const nn = nickname.trim().slice(0, 12)
    const apply = (m: MonInstance): MonInstance => (m.uid === uid ? { ...m, nickname: nn.length ? nn : undefined } : m)
    st = { ...st, team: st.team.map(apply), pc: st.pc.map(apply) }
    emit()
}

// === PC — BOÎTES DU JOUEUR (projet de Zyran, 28/10/2026) ===
// Rangement PAR MONDE (champ de save `pcBoxes`), jamais sur le Daemon : ces fonctions n'écrivent QUE `pcBoxes`, ni `team` ni
// `pc` → ranger ne peut ni perdre ni dupliquer un Daemon. Refusées dans une bulle de rejeu (monde jetable). Les rangements
// des Daemons partis (relâchés, échangés) sont oubliés au passage. Persistées par l'appelant (persistYellowSave).
export function getPcBoxes(): PcBoxes | undefined { return st.pcBoxes }
const pcBoxLiveUids = () => pcLiveUids(st.team, st.pc, st.thief?.stolen?.uid)
function setPcBoxes(pb: PcBoxes | undefined) { if (pb === st.pcBoxes) return; st = { ...st, pcBoxes: pb }; emit() }
export function pcBoxCreate(name: string): { ok: true; id: string; name: string } | { ok: false; reason: "max" | "taken" | "id" | "replay" } {
    if (activeWorld === "replay") return { ok: false, reason: "replay" }
    const base = prunePcBoxes(st.pcBoxes, pcBoxLiveUids())
    for (let i = 0; i < 5; i++) { // id déjà pris (deux créations dans la même milliseconde) → on retente avec un autre
        const r = createBox(base, newPcBoxId(Date.now() + i, Math.random), name)
        if (r.ok) { setPcBoxes(r.pb); return { ok: true, id: r.id, name: r.name } }
        if (r.reason !== "id") return { ok: false, reason: r.reason }
    }
    return { ok: false, reason: "id" }
}
export function pcBoxRename(id: string, name: string): { ok: true; name: string } | { ok: false; reason: "introuvable" | "vide" | "taken" | "replay" } {
    if (activeWorld === "replay") return { ok: false, reason: "replay" }
    const r = renameBox(st.pcBoxes, id, name)
    if (!r.ok) return r
    setPcBoxes(r.pb)
    return { ok: true, name: r.name }
}
/** Supprime une boîte ; ses Daemons retournent dans « Non rangés » (aucun n'est relâché). Renvoie le nombre de Daemons sortis. */
export function pcBoxDelete(id: string): number {
    if (activeWorld === "replay") return 0
    const r = deleteBox(prunePcBoxes(st.pcBoxes, pcBoxLiveUids()), id)
    setPcBoxes(r.pb)
    return r.removed
}
/** Range des Daemons de CE monde dans une boîte (`null` = « Non rangés »). Renvoie le nombre de rangements modifiés. */
export function pcBoxAssign(uids: readonly string[], boxId: string | null): number {
    if (activeWorld === "replay") return 0
    const live = pcBoxLiveUids()
    const r = assignBox(prunePcBoxes(st.pcBoxes, live), uids.filter((u) => live.has(u)), boxId)
    setPcBoxes(r.pb)
    return r.changed
}

/** Utilise un objet de soin sur un Daemon de l'équipe (hors combat). Renvoie false si inutile.
 *  NB : nom volontairement SANS préfixe « use » (ce n'est pas un hook React). */
export function healTeamMember(uid: string, itemId: string): boolean {
    const item = getItem(itemId)
    if (!item || item.category !== "HEAL") return false
    if ((st.items[itemId] ?? 0) <= 0) return false
    const idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) return false
    const m = st.team[idx]
    if (m.currentHp <= 0) return false // une Potion ne ranime pas un Daemon K.O.
    const sp = getSpecies(m.speciesId)
    const max = sp ? fullStats(m, sp).hp : m.currentHp
    if (m.currentHp >= max) return false // déjà au max
    const heal = item.healHp && item.healHp > 0 ? item.healHp : max
    const team = st.team.slice()
    team[idx] = { ...m, currentHp: Math.min(max, m.currentHp + heal) }
    st = { ...st, team, items: { ...st.items, [itemId]: st.items[itemId] - 1 } }
    bumpStat("heals"); bumpStat("potionsUsed") // STAT : soin par potion hors combat (compte comme soin ET potion)
    emit()
    return true
}

/** RAPPEL (hors combat) : ranime un Daemon K.O. de l'équipe à une fraction de ses PV max. Renvoie false si inutile. */
export function reviveTeamMember(uid: string, itemId: string): boolean {
    const item = getItem(itemId)
    if (!item || item.category !== "REVIVE") return false
    if ((st.items[itemId] ?? 0) <= 0) return false
    const idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) return false
    const m = st.team[idx]
    if (m.currentHp > 0) return false // pas K.O. → un Rappel n'a aucun effet
    const sp = getSpecies(m.speciesId)
    const max = sp ? fullStats(m, sp).hp : 1
    const team = st.team.slice()
    team[idx] = { ...m, currentHp: Math.max(1, Math.floor(max * (item.reviveFrac ?? 0.1))) }
    st = { ...st, team, items: { ...st.items, [itemId]: st.items[itemId] - 1 } }
    bumpStat("heals")
    emit()
    return true
}

/** Équipe un objet tenu (depuis le sac) sur un Daemon (équipe ou PC). L'éventuel objet déjà tenu
 *  retourne au sac. Refuse si pas en stock, si c'est un objet SIGNATURE d'une autre espèce, ou si le Daemon
 *  porte déjà une pièce de l'Artisane (1 seul objet par Daemon — cf. equippedCraftedItem). */
export function equipHeldItem(uid: string, itemId: string): boolean {
    if (!isHeldItem(itemId) || (st.items[itemId] ?? 0) <= 0) return false
    const target = st.team.find((m) => m.uid === uid) ?? st.pc.find((m) => m.uid === uid)
    if (!target) return false
    const it = getHeldItem(itemId)
    // Verrou ESPÈCE (signature) : species peut être un tableau (lignée à stade final ajouté, ex. Aquilothan/Aquilord).
    if (it?.species) {
        const ok = Array.isArray(it.species) ? it.species.includes(target.speciesId) : it.species === target.speciesId
        if (!ok) return false
    }
    // 1 SEUL OBJET par Daemon : un porteur de pièce de l'ARTISANE REFUSE tout autre objet tenu (règle Sartay
    //   10/09). On ne la déséquipe PAS en douce : elle est plafonnée à 12 À VIE, la perdre par mégarde serait
    //   irréversible. Pour changer d'objet, il faut la retirer explicitement chez l'Artisane.
    if (equippedCraftedItem(uid)) return false
    const items = { ...st.items, [itemId]: st.items[itemId] - 1 }
    if (target.heldItem) items[target.heldItem] = (items[target.heldItem] ?? 0) + 1 // l'ancien objet revient au sac
    const apply = (m: MonInstance): MonInstance => (m.uid === uid ? { ...m, heldItem: itemId } : m)
    const mk = st.defeatedTrainers.includes("ach_held_item") ? st.defeatedTrainers : [...st.defeatedTrainers, "ach_held_item"] // haut fait held_item : permanent (26/10/2026)
    st = { ...st, team: st.team.map(apply), pc: st.pc.map(apply), items, defeatedTrainers: mk }
    emit()
    return true
}

// ═══════════ 🥷 LE VOLEUR (Cendreville, 27/10/2026) — état GLOBAL au profil (cf. data/thief) ═══════════
export function getThief(): ThiefState { return st.thief ?? emptyThiefState() }

/** Reset VOLONTAIRE du chapitre (saveManager.resetYellowChapter) : tout repart de zéro, le Voleur aussi. ⚠️ JAMAIS ailleurs :
 *  resetForIntro (rejeu du run 1, boucle endgame) CONSERVE l'état — sinon le Daemon volé disparaîtrait de la save. */
export function clearThiefForReset(): void {
    if (!st.thief) return
    st = { ...st, thief: null }
    emit()
}

/** uids que le Voleur ne prend JAMAIS : le DISCIPLE de clan (le chef croirait qu'il n'a jamais été reçu et en offrirait un
 *  autre) et tout Daemon lié à une pièce de l'ARTISANE (liaison par uid, PER-MONDE : emporté ailleurs, il la perdrait). */
export function thiefProtectedUids(): Set<string> {
    const out = new Set<string>()
    if (st.clanDaemonUid) out.add(st.clanDaemonUid)
    for (const c of st.craftedItems ?? []) if (c.boundUid) out.add(c.boundUid)
    return out
}
/** Daemons que le Voleur peut prendre MAINTENANT (équipe ≥ 2, hors étal, hors uids protégés). */
export function thiefVictimsNow(): MonInstance[] { return thiefEligibleVictims(st.team, thiefProtectedUids()) }

/** VOL : retire `victimUid` de l'équipe (jamais le dernier Daemon, ni un Daemon posé sur l'étal, ni un uid protégé), fige
 *  l'INSTANTANÉ de l'équipe entière (base des némésis du combat) et remet le CADEAU DU VOL (Sartay : « lors du Nème vol ») :
 *  1 → Surin glissé au Daemon volé (son ancien objet tenu retombe au sac ; objet inconnu → le Surin va au sac) ;
 *  2 → 3 Pâtes de Luxe ; 3 → 1 Hyper Nexus-Ball + ; 4 → 2 Bons Bonbons EV ; 5 à 9 → des CHARGES dans l'état global (captures,
 *  soins, MINITEL, coups gratuits, frénésie — cf. data/thief), ou 2 Pâtes de Luxe du Voleur si le vœu est déjà entier.
 *  Renvoie le Daemon volé + le cadeau, ou null si rien n'a été volé.
 *  ⚠️ Le Daemon n'est PAS détruit : il vit dans `thief.stolen` (sérialisé, parsé serveur) jusqu'à sa récupération. */
export function commitTheft(victimUid: string): { stolen: MonInstance; gift: ThiefGift } | null {
    const r = stateAfterTheft(st.thief, st.team, victimUid, activeWorld, {
        protectedUids: thiefProtectedUids(),
        ownsMinitel: ownsGeniePerk(MINITEL_UNLOCK_MARKER, "minitel_unlock"), ownsWildHeal: ownsGeniePerk(WILD_HEAL_MARKER, "wild_heal"),
        run3Rules: thiefPowersAsleep(),
    })
    if (!r) return null
    st = { ...st, team: r.remaining, thief: r.state }
    if (r.gift.returnedItem) addItem(r.gift.returnedItem, 1)
    if (r.gift.surin === "bag") addItem(THIEF_ITEM_ID, 1)
    if (r.gift.theftNo === 2) addItem(THIEF_LUXE_ITEM_ID, THIEF_LUXE_GIFT)
    if (r.gift.theftNo === 3) addItem(THIEF_BALL_GIFT_ID, 1)
    if (r.gift.loot === "bonbons") addItem(BONBON_EV_ITEM_ID, THIEF_BONBON_GIFT)
    if (r.gift.loot === "pates") addItem(THIEF_LUXE_ITEM_ID, THIEF_SWAP_PATES)
    emit()
    return { stolen: r.stolen, gift: r.gift }
}

/** RÉCUPÉRATION (victoire sur le Voleur) : le Daemon revient TEL QUEL (Surin compris s'il l'a reçu au 1er vol) — pas via
 *  addCaught, qui ré-estampillerait les métadonnées de capture et les règles d'EV (evCurveV2/evCapBoost, « non
 *  rétroactifs ») —, en équipe s'il y a de la place, sinon dans la boîte PC (soigné, comme tout Daemon qui y entre) ; uid
 *  re-tagué si (rarissime) il est déjà pris. Le vol en cours est effacé, les compteurs restent. */
export function recoverStolen(): { mon: MonInstance; placed: "team" | "pc"; theftNo: number } | null {
    const th = st.thief
    if (!th?.stolen) return null
    const theftNo = Math.max(1, Math.min(THIEF_MAX_THEFTS, th.thefts))
    let mon: MonInstance = { ...th.stolen, owned: true }
    const taken = new Set([...st.team, ...st.pc].map((m) => m.uid))
    if (taken.has(mon.uid)) { let u = `ret-${mon.uid}`; while (taken.has(u)) u = `ret-${u}`; mon = { ...mon, uid: u } }
    // 3e vol résolu : ses (faux) adieux valent pour la journée — il ne réapparaît chez lui que le LENDEMAIN (cf. activeNpcs).
    const lastTheftDay = theftNo === THIEF_FAKE_FAREWELL ? thiefDayKey() : th.lastTheftDay
    st = { ...st, thief: { ...th, stolen: null, snapshot: [], stolenAt: "", stolenWorld: "", lastTheftDay } }
    let placed: "team" | "pc"
    if (st.team.length < TEAM_MAX) { st = { ...st, team: [...st.team, mon] }; placed = "team" }
    else { st = { ...st, pc: [...st.pc, healedForPc(mon)] }; placed = "pc" }
    emit()
    return { mon, placed, theftNo }
}

// ═══════ 🥷 BUTINS DU VOLEUR (vols 5 à 9, Sartay 31/10/2026) — charges GLOBALES (ThiefState) ; règles dans data/thief ═══════
/** Les POUVOIRS du Voleur (soins, MINITEL, coups gratuits, frénésie) dorment sous les règles du run 3 (run 3 ET son rejeu),
 *  comme les vœux du génie, et dans TOUTE bulle de rejeu : un vœu à charges n'y entre pas (la bulle part de zéro) et le Voleur
 *  n'y vient jamais (Sartay, 28/10). Les captures garanties, elles, marchent même au run 3 (comme celles de Kingme). */
export function thiefPowersAsleep(): boolean { return runMode() === "run3" || activeWorld === "replay" }
/** Le monde actif peut-il encore être JETÉ (run 2 dans sa fenêtre d'abandon, run 3 sans badge, qu'on peut recommencer) ? Le
 *  Voleur ne s'y cache pas : un Daemon récupéré là disparaîtrait avec le monde. Avec les cachettes de la Ville Jaune, sans badge
 *  requis, ce cas devenait atteignable (revue du 31/10/2026 ; jusque-là, Cendreville exigeait le badge Flamme). */
export function thiefMustStayHidden(): boolean { return worldMayBeDiscarded() || (activeWorld === "run3" && st.badges.length === 0) }
/** La dernière ligne de vœux connue ACCORDE-t-elle l'effet `kind` (vœu accepté du tour COURANT) ? Couvre le vœu accepté qui attend
 *  encore d'être versé (accepté au run 3 ou dans la fenêtre d'abandon du run 2) : aucun marqueur n'existe encore. Un tour ARCHIVÉ
 *  n'est pas lu : déjà payé, son perk a un marqueur (repris ci-dessus) ; jamais payé, il ne le sera plus (cf. payWish). */
function genieRowGrants(kind: string): boolean {
    const row = lastGenieRow
    if (!row) return false
    const grants = (fx: unknown, acc: unknown): boolean => {
        if (acc !== true || typeof fx !== "string") return false
        try { const p: unknown = JSON.parse(fx); return (Array.isArray(p) ? p : [p]).some((e) => !!e && typeof e === "object" && (e as { kind?: unknown }).kind === kind) } catch { return false }
    }
    return grants(row.effect1, row.accepted1) || grants(row.effect2, row.accepted2) || grants(row.effect3, row.accepted3)
}
/** Le joueur a-t-il DÉJÀ ce perk permanent du génie (MINITEL de Task1, soin de Gass) ? Le marqueur du monde actif ne suffit pas
 *  (jamais reposé au run 3) : on regarde aussi les autres mondes et profils du compte, puis la ligne de vœux (vœu en attente). */
function ownsGeniePerk(marker: string, kind: string): boolean { return st.defeatedTrainers.includes(marker) || markerInOtherWorld(marker) || genieRowGrants(kind) }
type ThiefLootKey = "lootCatches" | "lootHeals" | "lootMinitel" | "lootFreeFights"
/** Pose une charge (0 → le champ disparaît). Renvoie la valeur posée. */
function setThiefLoot(key: ThiefLootKey, n: number): number {
    const th = st.thief
    if (!th) return 0
    const next: ThiefState = { ...th }
    if (n > 0) next[key] = n
    else delete next[key]
    st = { ...st, thief: next }
    emit()
    return Math.max(0, n)
}
/** 🎯 Captures garanties du Voleur utilisables ICI : partout, run 3 compris — sauf en bulle de rejeu. */
export function thiefCatchCharges(): number { return activeWorld === "replay" ? 0 : (st.thief?.lootCatches ?? 0) }
export function consumeThiefCatch(): number { return setThiefLoot("lootCatches", (st.thief?.lootCatches ?? 0) - 1) }
/** 🩹 Pansements utilisables ICI (0 sous les règles du run 3). */
export function thiefHealsUsable(): number { return thiefPowersAsleep() ? 0 : (st.thief?.lootHeals ?? 0) }
/** Un pansement a servi : renvoie le nombre RESTANT. */
export function consumeThiefHeal(): number { return setThiefLoot("lootHeals", (st.thief?.lootHeals ?? 0) - 1) }
/** 📟 Appels MINITEL du Voleur utilisables ICI (0 sous les règles du run 3). */
export function thiefMinitelCalls(): number { return thiefPowersAsleep() ? 0 : (st.thief?.lootMinitel ?? 0) }
/** Un renfort est ARRIVÉ par le MINITEL du Voleur : renvoie le nombre d'appels RESTANTS. */
export function consumeThiefMinitelCall(): number { return setThiefLoot("lootMinitel", (st.thief?.lootMinitel ?? 0) - 1) }
/** ⚔️ Combats à coups gratuits utilisables ICI (0 sous les règles du run 3). */
export function thiefFreeFightsUsable(): number { return thiefPowersAsleep() ? 0 : (st.thief?.lootFreeFights ?? 0) }
/** Un combat offert a vu sa première attaque : renvoie le nombre RESTANT. */
export function consumeThiefFreeFight(): number { return setThiefLoot("lootFreeFights", (st.thief?.lootFreeFights ?? 0) - 1) }

/** Annonce du LANCEMENT d'une frénésie qui attendait (vol 9 commis au run 3), lue à l'ouverture du combat sauvage suivant — avec la
 *  fin de fenêtre qu'elle annonce : un autre profil, le run 3 ou un rejeu ne la reçoivent jamais (cf. consume). */
let thiefFrenzyStartMsg: { text: string; until: number } | null = null
/** ✨ Taux shiny de la FRÉNÉSIE DU VOLEUR au pop sauvage (undefined = taux normal). Elle dort sous les règles du run 3. Une
 *  frénésie EN ATTENTE démarre ici, au premier pas de chasse hors run 3 : 24 h à partir de maintenant. */
export function thiefFrenzyChance(now: number): number | undefined {
    const th = st.thief
    if (!th?.lootFrenzy || thiefPowersAsleep()) return undefined
    if (thiefFrenzyPending(th)) {
        const next = startPendingThiefFrenzy(th, now)
        st = { ...st, thief: next }
        const until = next.lootFrenzy?.until ?? now
        thiefFrenzyStartMsg = { text: `🥷 La FRÉNÉSIE DU VOLEUR commence : jusqu'au ${thiefFrenzyEndLabel(until)}, un Daemon sauvage sur deux sera SHINY, jusqu'à ce que tu captures un shiny.`, until }
        emit()
    }
    return thiefFrenzyRunning(st.thief, now) ? SHINY_FRENZY_CHANCE : undefined
}
export function consumeThiefFrenzyStartMessage(): string | null {
    const m = thiefFrenzyStartMsg
    if (!m || !thiefFrenzyActiveHere() || st.thief?.lootFrenzy?.until !== m.until) return null // pas ici (autre profil, run 3, rejeu)
    thiefFrenzyStartMsg = null
    return m.text
}
/** La Frénésie du Voleur court-elle ICI (hors règles du run 3) ? Ses shinies ne déclenchent pas la fête du Nexus. */
export function thiefFrenzyActiveHere(now = Date.now()): boolean { return !thiefPowersAsleep() && thiefFrenzyRunning(st.thief, now) }
/** Un shiny vient d'être CAPTURÉ : la Frénésie du Voleur s'éteint. true si elle courait ici. */
export function recordThiefFrenzyCapture(now = Date.now()): boolean {
    const th = st.thief
    if (!th || thiefPowersAsleep()) return false
    const next = thiefFrenzyAfterCapture(th, now)
    if (!next) return false
    st = { ...st, thief: next }
    emit()
    return true
}
/** 🥷 Ce qui reste des butins du Voleur (poche « Butins du Voleur » du sac). `frenzyUntil` : fin d'une frénésie EN COURS. */
export function getThiefLoot(now = Date.now()): ThiefLootView {
    const th = st.thief
    return {
        catches: th?.lootCatches ?? 0, heals: th?.lootHeals ?? 0, minitel: th?.lootMinitel ?? 0, freeFights: th?.lootFreeFights ?? 0,
        frenzyUntil: th?.lootFrenzy && thiefFrenzyRunning(th, now) ? th.lootFrenzy.until : null,
        frenzyPending: thiefFrenzyPending(th),
        asleep: activeWorld === "replay" ? "replay" : runMode() === "run3" ? "run3" : null,
    }
}

/** Retire l'objet tenu d'un Daemon → il retourne au sac. Renvoie false si aucun objet tenu. */
export function unequipHeldItem(uid: string): boolean {
    const target = st.team.find((m) => m.uid === uid) ?? st.pc.find((m) => m.uid === uid)
    if (!target?.heldItem) return false
    const items = { ...st.items, [target.heldItem]: (st.items[target.heldItem] ?? 0) + 1 }
    const apply = (m: MonInstance): MonInstance => (m.uid === uid ? { ...m, heldItem: undefined } : m)
    st = { ...st, team: st.team.map(apply), pc: st.pc.map(apply), items }
    emit()
    return true
}

/**
 * ENTRAÎNEMENT SAIYAN : dépense 1 point de stat sur le Daemon (équipe ou PC).
 * Si la stat est PV, augmente aussi les PV courants du gain (pas de PV "manquants").
 */
export function allocateStatPoint(uid: string, stat: StatKey): boolean {
    const pools: ("team" | "pc")[] = ["team", "pc"]
    for (const pool of pools) {
        const arr = st[pool]
        const idx = arr.findIndex((m) => m.uid === uid)
        if (idx < 0) continue
        const m = arr[idx]
        if ((m.statPoints ?? 0) <= 0) return false
        const allocated = { ...(m.allocated ?? {}) }
        allocated[stat] = (allocated[stat] ?? 0) + 1
        const updated: MonInstance = {
            ...m,
            statPoints: (m.statPoints ?? 0) - 1,
            allocated,
            currentHp: stat === "hp" ? m.currentHp + SAIYAN_POINT_VALUE.hp : m.currentHp,
        }
        const next = arr.slice()
        next[idx] = updated
        st = { ...st, [pool]: next }
        emit()
        return true
    }
    return false
}

// ═══════════ VIEUX SAGE SAIYAN — RESPEC des points Saiyan (frères = Daemomaniaque + Espion) ═══════════
// Le père de la famille « maniaque ». 1×/jour, sur un Daemon de l'ÉQUIPE, il redistribue des points Saiyan
// déjà alloués (retire d'une stat, réinjecte dans une autre) à SOMME CONSTANTE. Plafond 20 points/jour.
// Coût triangulaire CUMULÉ sur la journée : le k-ième point du jour coûte k reps (même pool que l'énergie).
export const SAGE_SAIYAN_DAILY_CAP = 20

/** Points Saiyan encore redistribuables aujourd'hui (0..20). */
export function sageSaiyanPointsLeftToday(): number {
    return Math.max(0, SAGE_SAIYAN_DAILY_CAP - (st.sageSaiyanPointsToday ?? 0))
}
/** Le sage propose-t-il encore un respec aujourd'hui ? (budget quotidien non épuisé). */
export function sageAvailableToday(): boolean {
    return sageSaiyanPointsLeftToday() > 0
}
// RAMPE DOUCE (« fun ») : dans la journée, le 1er point coûte SAGE_COST_BASE, +SAGE_COST_STEP par point suivant
//   → 12, 16, 20, …, 88 (20e point du jour). Σ sur les 20 points/jour = 1000, donc 40 points (2 jours au plafond)
//   = 2000 pile. Ça MONTE (tension/décision) mais reste abordable (fini l'exponentielle « impayable »). Reset la nuit.
export const SAGE_COST_BASE = 12
export const SAGE_COST_STEP = 4
/** Coût du k-ième point Saiyan déplacé DANS LA JOURNÉE (1-indexé). Rampe linéaire douce, remise à 0 chaque nuit. */
function sagePointCost(k: number): number {
    const n = Math.max(1, Math.floor(k))
    return SAGE_COST_BASE + SAGE_COST_STEP * (n - 1)
}
/** Multiplicateur de réserve — NEUTRALISÉ (retourne toujours 1). Conservé exporté pour compat ; le coût du Sage
 *  ne dépend plus de la réserve d'énergie (rendait l'endgame « impayable »). */
export function sageEnergyMult(_reserve: number = st.repsCap): number { return 1 }
/** Coût en reps pour déplacer `points` points alors qu'on en a déjà bougé `used` aujourd'hui : Σ de la rampe sur les
 *  points (used+1 … used+points) du jour. 20 points/jour = 1000 ⚡ ; 40 points (2 jours) = 2000 ⚡. Sans multiplicateur. */
export function sageRespecCost(points: number, used: number = st.sageSaiyanPointsToday ?? 0): number {
    const n = Math.max(0, Math.floor(points)), u = Math.max(0, Math.floor(used))
    let base = 0
    for (let i = 1; i <= n; i++) base += sagePointCost(u + i) // le point (u+i) de la journée
    return base
}

/**
 * VIEUX SAGE SAIYAN — applique un RESPEC sur un Daemon de l'ÉQUIPE. `deltas` = variation par stat, Σ === 0
 * (redistribution stricte : on ne crée ni ne détruit de point). Débite le coût triangulaire du jour en reps,
 * ajuste currentHp si la stat PV bouge (±3 PV/point, clampé [1, nouveau max]), incrémente le compteur du jour.
 * Refuse si : déséquilibré / rien à faire / hors budget 20/j / une stat passerait sous 0 / reps insuffisants.
 */
export function respecSaiyan(uid: string, deltas: Partial<Record<StatKey, number>>): { ok: boolean; reason?: "gone" | "unbalanced" | "empty" | "budget" | "negative" | "reps"; cost?: number } {
    const keys: StatKey[] = ["hp", "atk", "def", "spe", "spc"]
    let sum = 0, moved = 0
    for (const k of keys) { const d = Math.floor(deltas[k] ?? 0); sum += d; if (d > 0) moved += d }
    if (sum !== 0) return { ok: false, reason: "unbalanced" } // somme non conservée = interdit
    if (moved <= 0) return { ok: false, reason: "empty" }
    const used = st.sageSaiyanPointsToday ?? 0
    if (used + moved > SAGE_SAIYAN_DAILY_CAP) return { ok: false, reason: "budget" }

    const idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) return { ok: false, reason: "gone" } // équipe uniquement
    const m = st.team[idx]
    const sp = getSpecies(m.speciesId)
    if (!sp) return { ok: false, reason: "gone" }

    // Nouvelle allocation : applique les deltas, refuse toute stat qui passerait sous 0, purge les clés à 0.
    const allocated: Partial<Record<StatKey, number>> = { ...(m.allocated ?? {}) }
    for (const k of keys) {
        const nv = (allocated[k] ?? 0) + Math.floor(deltas[k] ?? 0)
        if (nv < 0) return { ok: false, reason: "negative" }
        if (nv === 0) delete allocated[k]; else allocated[k] = nv
    }
    const cost = sageRespecCost(moved, used)
    if (st.reps < cost) return { ok: false, reason: "reps", cost }

    // currentHp suit la variation de PV MAX (le pool vivant n'est jamais re-clampé en combat → à gérer ici).
    const deltaHp = Math.floor(deltas.hp ?? 0)
    const provisional: MonInstance = { ...m, allocated }
    let currentHp = m.currentHp
    if (deltaHp !== 0) {
        const newMax = fullStats(provisional, sp).hp
        currentHp = Math.max(1, Math.min(m.currentHp + deltaHp * SAIYAN_POINT_VALUE.hp, newMax))
    }
    const next = st.team.slice()
    next[idx] = { ...provisional, currentHp }
    st = { ...st, team: next, reps: st.reps - cost, sageSaiyanPointsToday: used + moved }
    trackBallLockSpend(cost) // VŒU DU GÉNIE : dépense de reps hors spendReps
    emit()
    return { ok: true, cost }
}

/**
 * Achète et enseigne une CT à un Daemon (équipe ou PC). Paie en reps.
 * - slot libre → apprise directement ;
 * - 4 slots pleins → mise EN ATTENTE (pendingMoves) → l'écran d'apprentissage gère le remplacement.
 */
export function teachCt(uid: string, ctId: string): { ok: boolean; reason?: "introuvable" | "locked" | "incompatible" | "known" | "reps"; queued?: boolean } {
    const ct = getCt(ctId)
    if (!ct) return { ok: false, reason: "introuvable" }
    // CT possédée (cadeau) → gratuite. Sinon il faut qu'elle soit en vente (badges).
    const owned = st.ownedCts.includes(ctId)
    if (!owned && !purchasableCts(st.badges, st.boughtCts).some((c) => c.id === ctId)) return { ok: false, reason: "locked" }
    const pools: ("team" | "pc")[] = ["team", "pc"]
    for (const pool of pools) {
        const arr = st[pool]
        const idx = arr.findIndex((m) => m.uid === uid)
        if (idx < 0) continue
        const m = arr[idx]
        const sp = getSpecies(m.speciesId)
        if (!sp || !canLearnCt(sp, ct)) return { ok: false, reason: "incompatible" }
        if (m.moves.some((s) => s.moveId === ct.moveId) || m.pendingMoves?.includes(ct.moveId)) return { ok: false, reason: "known" }
        const cost = owned ? 0 : surtaxShopPrice(ct.price) // CT cadeau = gratuite ; 🧾 surtaxe éventuelle (contrôle fiscal)
        if (st.reps < cost) return { ok: false, reason: "reps" }
        const free = m.moves.length < 4
        const pp = getMove(ct.moveId)?.pp ?? 5
        const updated: MonInstance = free
            ? { ...m, moves: [...m.moves, { moveId: ct.moveId, pp, ppMax: pp }] }
            : { ...m, pendingMoves: [...(m.pendingMoves ?? []), ct.moveId] }
        const next = arr.slice()
        next[idx] = updated
        // CT cadeau : consommée à l'apprentissage (une seule fois, puis c'est fini) — et MARQUÉE apprise, sinon un don
        //   « une seule fois » (bateau, Surf, Collectionneur, sbire, Mitra-Poing) la redonnait (cf. ctAlreadyReceived).
        const ownedAfter = owned ? st.ownedCts.filter((id) => id !== ctId) : st.ownedCts
        const taught = ctTaughtMarker(ctId)
        const markers = owned && !st.defeatedTrainers.includes(taught) ? [...st.defeatedTrainers, taught] : st.defeatedTrainers
        // ACHAT UNIQUE (toute CT) : on enregistre l'achat → retirée du shop pour de bon.
        const boughtAfter = owned ? st.boughtCts : [...st.boughtCts, ctId]
        st = { ...st, reps: st.reps - cost, [pool]: next, ownedCts: ownedAfter, boughtCts: boughtAfter, defeatedTrainers: markers }
        trackBallLockSpend(cost) // VŒU DU GÉNIE : achat de CT = dépense (hors spendReps)
        emit()
        return { ok: true, queued: !free }
    }
    return { ok: false, reason: "introuvable" }
}

// ===== MAÎTRE DES CAPACITÉS (étage du Centre) — réapprendre une attaque du learnset contre reps (prix croissant) =====

/** Attaques du learnset RÉAPPRENABLES par ce Daemon : palier atteint (level ≥), pas déjà connues ni en attente. Les signatures
 *  (Ronces Vampires, Rancœur Céleste, Raitei) en font partie : c'est leur propre lignée (Sartay, 01/11/2026 : « c'est ok »). */
export function relearnableMoves(mon: MonInstance): string[] {
    const sp = getSpecies(mon.speciesId)
    if (!sp) return []
    const out: string[] = []
    const seen = new Set<string>()
    for (const l of sp.learnset) {
        if (mon.level < l.level || seen.has(l.moveId)) continue
        seen.add(l.moveId)
        if (mon.moves.some((s) => s.moveId === l.moveId)) continue
        if (mon.pendingMoves?.includes(l.moveId)) continue
        out.push(l.moveId)
    }
    return out
}

/** Prix (reps) du PROCHAIN réapprentissage — croissant : 200, puis ×1.5 par usage (200, 300, 450, 675, …). */
export function moveReminderPrice(): number { return Math.round(200 * 1.5 ** st.moveReminderUses) }
export function moveReminderUsesCount(): number { return st.moveReminderUses }

/**
 * Fait RÉAPPRENDRE une attaque du learnset à un Daemon de l'ÉQUIPE, contre reps (prix croissant, débité ICI).
 * < 4 capacités → ajout direct ; 4 capacités → il faut fournir `forgetSlot` (0-3) = la capacité à oublier.
 * Le prix n'est débité (et le compteur incrémenté) QUE si l'apprentissage aboutit (pas de débit à vide).
 */
export function relearnMove(uid: string, moveId: string, forgetSlot?: number | null): { ok: boolean; reason?: "introuvable" | "invalide" | "reps" | "slot" } {
    const idx = st.team.findIndex((m) => m.uid === uid)
    if (idx < 0) return { ok: false, reason: "introuvable" }
    const m = st.team[idx]
    if (!relearnableMoves(m).includes(moveId)) return { ok: false, reason: "invalide" }
    const price = moveReminderPrice()
    if (st.reps < price) return { ok: false, reason: "reps" }
    const pp = getMove(moveId)?.pp ?? 5
    let moves: typeof m.moves
    if (m.moves.length < 4) {
        moves = [...m.moves, { moveId, pp, ppMax: pp }]
    } else {
        if (forgetSlot == null || forgetSlot < 0 || forgetSlot > 3) return { ok: false, reason: "slot" }
        moves = m.moves.map((s, i) => (i === forgetSlot ? { moveId, pp, ppMax: pp } : s))
    }
    const team = st.team.slice()
    team[idx] = { ...m, moves }
    st = { ...st, reps: st.reps - price, team, moveReminderUses: st.moveReminderUses + 1 }
    trackBallLockSpend(price) // VŒU DU GÉNIE : ré-apprentissage d'attaque = dépense
    emit()
    return { ok: true }
}

/**
 * SAIYAN — applique les points calculés (règle amende/quota) aux Daemons :
 * ajoute statPoints, remet à zéro pendingSaiyanLevels, fixe lastLevelUpAt=today.
 * (Appelé par processSaiyanPoints côté bridge, après l'appel serveur.)
 */
export function applySaiyanResults(results: { uid: string; points: number }[], today: string) {
    if (!today || results.length === 0) return
    const byUid = new Map(results.map((r) => [r.uid, r.points]))
    const patch = (m: MonInstance): MonInstance => {
        if (!byUid.has(m.uid) || !(m.pendingSaiyanLevels ?? 0)) return m
        return {
            ...m,
            statPoints: (m.statPoints ?? 0) + (byUid.get(m.uid) ?? 0),
            pendingSaiyanLevels: undefined,
            lastLevelUpAt: today,
        }
    }
    st = { ...st, team: st.team.map(patch), pc: st.pc.map(patch) }
    emit()
}

/** Apprentissage en attente : un Daemon veut apprendre une attaque mais a 4 slots. */
export interface PendingLearn { uid: string; speciesId: string; name: string; moveId: string; moves: MoveSlot[] }

/** Liste des apprentissages en attente sur l'équipe (un par couple Daemon/attaque). */
export function pendingLearns(): PendingLearn[] {
    const out: PendingLearn[] = []
    for (const m of st.team) {
        if (!m.pendingMoves?.length) continue
        const name = m.nickname ?? getSpecies(m.speciesId)?.name ?? m.speciesId
        for (const moveId of m.pendingMoves) out.push({ uid: m.uid, speciesId: m.speciesId, name, moveId, moves: m.moves })
    }
    return out
}

/** Résout un apprentissage : slotIndex = capacité à remplacer, ou null = renoncer. */
export function resolveLearn(uid: string, moveId: string, slotIndex: number | null) {
    st = {
        ...st,
        team: st.team.map((m) => {
            if (m.uid !== uid) return m
            const pending = (m.pendingMoves ?? []).filter((id) => id !== moveId)
            let moves = m.moves
            if (slotIndex !== null && slotIndex >= 0 && slotIndex < m.moves.length) {
                const pp = getMove(moveId)?.pp ?? 5
                moves = m.moves.map((s, i) => (i === slotIndex ? { moveId, pp, ppMax: pp } : s))
            }
            return { ...m, moves, pendingMoves: pending.length ? pending : undefined }
        }),
    }
    emit()
}

export function usePlayer(): PlayerState {
    return useSyncExternalStore(subscribePlayer, getPlayer, getPlayer)
}
