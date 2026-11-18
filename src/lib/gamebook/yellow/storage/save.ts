// src/lib/gamebook/yellow/storage/save.ts
//
// Nexus Jaune Éclair — modèle de sauvegarde (sérialisation pure, React-free).
// Stocké côté DB dans GamebookProgress.flags de la ligne chapterId="yellow"
// (isolée de l'arc v3 → aucune migration). Versionné pour rester compatible.

import { parseShopSurtax } from "../data/shopSurtax"
import { isGeniePaidMarker, isNemesisSealMarker } from "../data/genieLamp"
import type { MonInstance, StatKey, MajorStatus, PokeType } from "../battle/types"
import { POKE_TYPES } from "../battle/types"
import { emptyLabDefi, clampTicketValue, TICKET_QUEUE_MAX, ROULETTE_CLAIMED_MAX, BLESSING_QUEUE_MAX, type LabDefiState, type LabDefiKind, type LabActiveDefi } from "../data/labDefis"
import { emptyFunDefis, parseFunDefis, type FunDefisState } from "../data/funDefis"
import { isHeldItem } from "../data/heldItems"
import { sanitizePiece, type CraftedItem, type PieceData } from "../data/artisane"
import { isPlausibleStoredDaemon, type StoredCustomDaemon } from "../create/customSpecies"
import { parsePcBoxes, pcLiveUids, type PcBoxes } from "../data/pcBoxes"
import { THIEF_MAX_THEFTS, THIEF_LOOT_CATCHES, THIEF_LOOT_HEALS, THIEF_LOOT_MINITEL, THIEF_LOOT_FREE_FIGHTS, THIEF_FRENZY_CAPTURES } from "../data/thiefLimits"

/** Compteurs de séries pour les hauts faits « consolation » (poisse). */
export interface AchTrack {
    ballMiss: number   // captures ratées d'affilée
    foeId: string      // dernier PNJ perdu (pour la série de défaites)
    foeLoss: number    // défaites d'affilée vs ce PNJ
    lossDate: string   // jour (YYYY-MM-DD) du compteur de défaites
    lossCount: number  // défaites ce jour
    noKoWins: number   // victoires dresseur d'affilée SANS aucun KO subi
}
export function emptyAchTrack(): AchTrack { return { ballMiss: 0, foeId: "", foeLoss: 0, lossDate: "", lossCount: 0, noKoWins: 0 } }
function parseAchTrack(o: unknown): AchTrack {
    const s = (o && typeof o === "object" ? o : {}) as Record<string, unknown>
    const n = (v: unknown) => (typeof v === "number" && v >= 0 ? Math.floor(v) : 0)
    return { ballMiss: n(s.ballMiss), foeId: typeof s.foeId === "string" ? s.foeId : "", foeLoss: n(s.foeLoss), lossDate: typeof s.lossDate === "string" ? s.lossDate : "", lossCount: n(s.lossCount), noKoWins: n(s.noKoWins) }
}

export interface YellowSave {
    version: number
    team: MonInstance[]
    /** Réserve (PC) au-delà des 6 de l'équipe. */
    pc: MonInstance[]
    /** PC — BOÎTES du joueur (projet de Zyran, 28/10/2026), PAR MONDE : uid du Daemon → boîte. Jamais sur le Daemon (rien ne
     *  voyage avec un échange). Absent = aucune boîte. Cf. data/pcBoxes. */
    pcBoxes?: PcBoxes
    items: Record<string, number>
    /** Portefeuille reps (pool stocké, plafonné). */
    reps: number
    /** Plafond de stockage des reps (augmenté par les badges d'arène). */
    repsCap: number
    /** Dernier jour tické (YYYY-MM-DD) — reset quotidien pasta/sbire (plus le crédit reps). */
    creditedThrough: string
    /** High-water des reps banquées en énergie (total déjà crédité). -1 = non initialisé. */
    repsBankedTotal: number
    /** Cadeau de bienvenue (100 énergie) déjà réclamé ? */
    welcomeGift: boolean
    /** 1re partie de poker (tuto solo house-funded) déjà jouée ? */
    pokerFirstGameDone: boolean
    /** Cash quotidien vs les boss : tapis du jour de chaque boss (nom → reps), + cap (buy-in 1re partie) + jour. */
    pokerBossStacks: Record<string, number>
    pokerCashCap: number
    pokerCashDate: string
    /** CASINO (poker cash, roulette, blackjack, tuto) : NET déjà réglé ce jour-là (signé ; gains bornés par CASINO_DAILY_NET_CAP, cf. poker/cashGame). */
    casinoNetToday: number
    casinoNetDate: string // jour (ISO) auquel casinoNetToday se rapporte ; un autre jour = compteur à zéro
    /** Cadeau du DIEU SPAG (+150 énergie, one-shot événementiel) déjà réclamé ? */
    spagGift: boolean
    /** Cadeau du DIEU DES PÂTES (poster mural du Centre, +100 énergie, one-shot) déjà réclamé ? */
    pastaGodGift: boolean
    /** Nb de Super Pastas achetés aujourd'hui (reset quotidien). */
    pastaBoughtToday: number
    /** VŒU DU GÉNIE (cap casino) : énergie MISÉE au casino aujourd'hui (reset quotidien). Sert au plafond 200/jour. */
    casinoSpentToday: number
    /** Bonus cumulé du prix plancher du Super Pasta (+3/jour). */
    pastaDayBonus: number
    /** DÔME de Combat : nombre de TOURNOIS gagnés (titres) — pilote le tier MAX débloqué + le palmarès. Additif. */
    domeChampionships: number
    pokedex: { seen: string[]; caught: string[]; seenAt?: Record<string, string[]>; firstCatch?: Record<string, { mapId: string; at: string }> }
    /** Ids des dresseurs déjà battus (ne se recombattent pas). */
    defeatedTrainers: string[]
    /** Ids des dresseurs déjà RE-battus (match retour / rematch fait). */
    rematchedTrainers: string[]
    /** Badges d'arène gagnés. */
    badges: string[]
    /** La cinématique d'intro (choix du starter) a-t-elle déjà été jouée ? */
    introSeen: boolean
    /** Nb de victoires sur le sbire AUJOURD'HUI (reset quotidien ; plafond 2/jour). */
    sbireDefeatsToday: number
    /** Combats vs équipes du palmarès (champ:, ×1,5 XP) LANCÉS aujourd'hui (reset quotidien ; plafond 3/jour). Optionnel. */
    champBattlesToday?: number
    /** Daemomaniaque : nb de consultations AUJOURD'HUI (reset quotidien ; 5 gratuites puis payant). Optionnel (défaut 0). */
    consultsToday?: number
    /** L'ARCHIVISTE — nb de matchs disputés AUJOURD'HUI (gagné ou perdu ; max 5, reset quotidien). Cap du jour. */
    archivisteMatchesToday?: number
    /** L'ARCHIVISTE — nb de VICTOIRES du jour contre lui (reset quotidien). Escalade la team (perdre ne durcit rien). */
    archivisteWinsToday?: number
    /** HAUTS FAITS — ids des trophées dont les REPS ont déjà été crédités (une seule fois). GLOBAL (union tous mondes). */
    badgeRepsClaimed?: string[]
    /** HAUTS FAITS — reps distribués AUJOURD'HUI par le drip (plafond quotidien, reset via creditDailyReps). */
    badgeRepsToday?: number
    comparisonConsultsToday?: number
    /** VIEUX SAGE SAIYAN : nb de points Saiyan redistribués AUJOURD'HUI (reset quotidien ; plafond 20/jour). Optionnel (défaut 0). */
    sageSaiyanPointsToday?: number
    /** ANANAS (chercheur de baies) : nb de badges au dernier combat (run 1-3), jour du dernier combat (run 4), pic de niveau (run 4). Optionnels. */
    ananasLastBadgeCount?: number
    ananasDate?: string
    ananasPeakLevel?: number
    /** OBSOLÈTE depuis 12/08 (Galijah piloté par le nb d'ESPÈCES du Pokédex). Champ conservé pour compat de save, plus lu/écrit. Optionnel (défaut 0). */
    capturesToday?: number
    /** Nb total de victoires sur le sbire (cumulatif → cycle des explications). */
    sbireWinsTotal: number
    /** Réputation PvP : matchs + usages (Daemon fétiche / attaque favorite) + dégâts infligés par Daemon (top-5 duels). */
    pvpStats: { wins: number; losses: number; forfeits: number; daemonUse: Record<string, number>; moveUse: Record<string, number>; dmgByDaemon: Record<string, number> }
    domeStats?: { wins: number; losses: number; daemonUse: Record<string, number>; moveUse: Record<string, number> } // DÔME UNIQUEMENT
    towerStats?: { wins: number; losses: number; daemonUse: Record<string, number>; moveUse: Record<string, number> } // TOUR DE COMBAT : combats V/D + fétiches (19/10/2026)
    factoryStats?: { wins: number; losses: number; daemonUse: Record<string, number>; moveUse: Record<string, number> } // USINE DE COMBAT : combats V/D + Daemons loués fétiches
    domeTierRecord?: Record<string, { wins: number; losses: number }> // DÔME — bilan par tier (malus anti-farm : remboursement −30 %/défaite + JC −5 %/reprise sur un tier déjà vaincu)
    /** Statistiques de la PARTIE (per-world → un jeu de stats par run, dont le NG+). */
    stats: YellowStats
    /** ACE (rival) : pic de niveau (ratchet) + box des contres + défaites + jour. */
    acePeakLevel: number
    aceBox: Record<string, number>
    /** Taille d'équipe d'ACE = pic (cliquet) de la taille d'équipe du joueur, ne redescend jamais. */
    aceTeamSizePeak: number
    aceWins: number
    aceDefeatedDate: string
    /** DUELS reflets (Viridian/arène eau) : userId du joueur-IA → date de la DERNIÈRE victoire
     *  (= creditedThrough). Sert la limite « 1 victoire par joueur-IA et par jour ». */
    duelWins: Record<string, string>
    /** CT cadeaux possédées (trophées de boss). */
    ownedCts: string[]
    /** CT « achat unique » déjà achetées (ex. Météores) → retirées du shop définitivement. */
    boughtCts: string[]
    /** GÉKROC (mini-boss de la Centrale) vaincu OU capturé (one-time) → ne réapparaît plus. */
    gekrocResolved: boolean
    /** COLLECTIONNEUR DE SPECTRES (maison hantée) : espèces SPECTRE distinctes montrées en combat gagné. */
    hhSpectresShown: string[]
    /** COLLECTIONNEUR DE SPECTRES : nb de victoires contre lui (réward = 3 victoires + 3 spectres). */
    hhCollectorWins: number
    /** LIGUE : le joueur a battu LE MAÎTRE (Champion du Nexus) → débloque le Hall of Fame / post-game. */
    isChampion: boolean
    /** BADGE run 1 « Ligue 6-shiny » : sacré Champion avec une équipe de 6 Daemons TOUS shiny (figé au sacre). */
    leagueSixShiny: boolean
    /** BADGE run 1 « Reflet niveau-sup » : a battu le reflet d'un joueur au niveau cumulé SUPÉRIEUR au sien. */
    mirrorWinHigherLevel: boolean
    /** BAIES (post-Ligue) : le SECRET des baies est-il révélé ? (Druide en run 2, ou assistant du Prof. CHEN)
     *  → active la récolte sur les arbres de Route Nord & Ville Jaune. Par monde (défaut false). */
    berrySecretKnown: boolean
    /** L'ARCHIVISTE (Collectionneur du dex) : le dex-catalogue a-t-il été OFFERT (1re victoire) ? GLOBAL/monotone
     *  (survit aux runs, comme berrySecretKnown) → gate le bouton DEX du menu. Défaut false. */
    collectionneurDexGiven: boolean
    /** BAIES : jour (YYYY-MM-DD) du suivi de récolte courant. Change de jour → les arbres se réinitialisent. */
    berryHarvestDay: string
    /** BAIES : arbres déjà cueillis CE jour (clés "mapId:x:y") → anti-refarm au refresh. Vidé au jour suivant. */
    berryHarvestPicked: string[]
    /** SYLVEBARBE réveillé/battu (flûte) → sortie sud de Ville Jaune ouverte (accès Zone de Combat). */
    sylvebarbeAwake: boolean
    /** DÉNICHEUR (grotte Route Nord) : échange UNIQUE Faukon → Blaziper effectué (one-time, anti-duplication). */
    caveTradeDone: boolean
    /** GAMIN (plaine d'entraînement) : confidence de nuit entendue → boost Goshendofy ×2 les nuits suivantes. */
    goshHintHeard: boolean
    /** DRESSEUR D'ORCALINE (plaine) : nb de victoires (pilote le niveau = 35 + 10×victoires). */
    orcalineWins: number
    /** DRESSEUR D'ORCALINE : jour (=creditedThrough) de la dernière victoire → 1 combat gagnant/jour. */
    orcalineDate: string
    /** PROF. CHEN (mode FUN) : nb de cadeaux d'énergie de bienvenue déjà réclamés (0..2). Crédit soft-cap. */
    chenGiftClaims: number
    /** PNJ 5 (gardien de la Grotte du Nexus) : nb de victoires du joueur → SCALING (+2 niveaux/victoire). */
    pnj5Wins: number
    /** NG+ : nb de combats livrés depuis le lancement du NG+ (fenêtre d'abandon = ≤ NGPLUS_ABANDON_LIMIT).
     *  Vit DANS le monde NG+ (0 dans le monde live). Au-delà de la limite → engagé, plus d'abandon possible. */
    ngplusBattles: number
    /** MAÎTRE DES CAPACITÉS (étage du Centre) : nb de réapprentissages payés → prix des reps croissant. */
    moveReminderUses: number
    /** HAUTS FAITS « consolation » — compteurs de séries (poisse). Optionnel/additif (save-safe). */
    achTrack?: AchTrack
    /** DÉFIS DU LABO (étage du Centre) : défi actif, flags one-shot, cumul dégâts CT, casino/Tonytony. */
    labDefi: LabDefiState
    /** DÉFIS FUN (mode fun) : arène/sprint/cible du jour — échelle de captures, cible du jour, défi chrono actif. */
    funDefis: FunDefisState
    /** DAEMONS CUSTOM créés (post-Ligue, Phase 2) — persistés pour être ré-enregistrés/joués. Optionnel (anciennes saves). */
    customDaemons: StoredCustomDaemon[]
    /** RUN 2 — timestamp (ms) de lancement du NG+ (undefined hors NG+). */
    ngplusStartedAt?: number
    /** RUN 2 — temps de jeu actif cumulé (ms). */
    playtimeMs: number
    /** RUN 2 — potions utilisées en combat de Ligue (malus du score « maîtrise »). */
    leaguePotions: number
    /** RUN 2 — le New Game+ a-t-il déjà été LANCÉ ? Posé au démarrage du run 2, il SURVIT à la fusion
     *  (reste dans le monde live) → interdit un 2e run 2. Remis à false uniquement par un reset complet
     *  du run 1 (resetForIntro). Défaut false (anciennes saves : jamais lancé). */
    ngplusUsed: boolean
    /** NG+ (2 mondes navigables) — monde ACTIF que le joueur contrôle. "live" = partie d'origine (= ces champs
     *  plats), "ngplus" = New Game+ (= `ngplusWorld`). Défaut "live" (anciennes saves). Les champs plats de haut
     *  niveau reflètent TOUJOURS le monde LIVE (le garde-fou anti-wipe voit donc toujours la vraie progression). */
    activeWorld: "live" | "ngplus" | "run3" | "replay"
    /** NG+ — le monde New Game+ COMPLET, sérialisé comme une YellowSave imbriquée (SANS sous-monde : profondeur
     *  bornée à 1). null tant qu'aucun NG+ n'a été lancé. */
    ngplusWorld: YellowSave | null
    /** NG+ — équipe d'origine FIGÉE au lancement du NG+ (façon Hall of Fame, immuable) : c'est l'adversaire du
     *  combat de fin de Ligue en NG+. null hors NG+. */
    ngplusOldTeam: ChampionMon[] | null
    /** RUN 3 (concours) — le 3e monde COMPLET, sérialisé comme une YellowSave imbriquée (SANS sous-monde :
     *  profondeur bornée à 1). null tant qu'aucun run 3 n'a été lancé. ADDITIF : les saves 2-mondes existantes
     *  le lisent à null (aucun effet). */
    run3World: YellowSave | null
    /** REJEU (« run bis / Pseudo² ») — monde de rejeu ISOLÉ (bulle jetable), sérialisé comme une YellowSave
     *  imbriquée (profondeur bornée à 1). null hors rejeu. Pendant un rejeu, le monde RÉEL (live/ngplus/run3)
     *  reste stashé et INTACT (les champs plats = toujours le run 1 → garde-fou anti-wipe préservé). ADDITIF. */
    replayWorld: YellowSave | null
    /** REJEU — quel run est rejoué : pilote les RÈGLES (énergie…) de la bulle. null hors rejeu. */
    replayRun: "run1" | "run2" | "run3" | null
    /** REJEU — monde réel à RESTAURER en sortant du rejeu (celui qui était actif avant). "live" par défaut. null hors rejeu. */
    replayReturn: "live" | "ngplus" | "run3" | null
    /** MULTI-PROFILS — profils COMPLETS inactifs (chacun un save à part entière avec ses runs 1/2/3). Le profil ACTIF
     *  vit au top-level (100 % rétro-compat) ; « Rejouer le RUN 1 » stashe l'actif ici et démarre un profil FRAIS.
     *  Portés OPAQUES dans le cycle save (re-parsés seulement au moment de basculer dessus). Absent = 1 seul profil. */
    altProfiles?: YellowSave[]
    /** RUN 3 — le concours a-t-il déjà été LANCÉ ? (jumeau de ngplusUsed). Survit à la fusion. Défaut false. */
    run3Used: boolean
    /** RUN 2 — le Maître de Ligue vient d'être battu et il RESTE le combat de fin (vs l'ancienne équipe). Marqueur
     *  PERSISTANT (survit au refresh/redéploiement) : tant qu'il est true, on n'est PAS encore Champion et le combat
     *  final est accessible (auto-relance + bouton menu). Posé à la défaite du Maître en run 2, retiré à l'issue du
     *  combat final (victoire = sacre ; défaite = il faut refaire la Ligue). Défaut false. */
    ngplusMaitreBeaten: boolean
    /** RUN 3 — speciesId de BASE du starter CHOISI (elefer/cornaive/coccipoing). Sert à donner à ACE le starter
     *  qui CONTRE le joueur (triangle Métal›Fée›Combat›Métal) + à résoudre le 3e starter (éleveur). "" hors run 3. */
    run3StarterBase: string
    /** REJEU RUN 2 — speciesId du STARTER du run 2 (le Daemon perso créé au NG+). Sert à REJOUER le run 2 avec lui,
     *  même après CANONISATION de la création (auquel cas customDaemons peut être vide). Global (survit aux bascules
     *  de monde) ; "" / absent si le run 2 n'a jamais été lancé. */
    ngplusStarterBase?: string
    /** ARC LAMPE & GÉNIE — le colporteur a-t-il déjà été rencontré/battu ? GLOBAL au PROFIL (survit aux runs 1/2/3) →
     *  le génie n'apparaît qu'UNE fois par profil, pas à chaque run. Frais pour un NOUVEAU profil (emptySave). */
    genieArcSeen?: boolean
    /** 🧞 VŒUX DÉJÀ PAYÉS — marqueurs genieFxMarker des vœux dont les dons uniques ont été versés. GLOBAL au COMPTE : survit
     *  aux runs, aux rejeux, à l'abandon du run 2, au nouveau départ du run 3, à la remise à zéro et aux profils (Sartay,
     *  28/10/2026 : « un vœu n'arrive qu'une fois »). Écrit au haut niveau, recopié dans chaque monde, reconstitué au
     *  chargement depuis les marqueurs de tous les mondes (saveManager.geniePaidOfSave). */
    geniePaid?: string[]
    /** ⛓️ SCEAUX DU DÉFI NÉMÉSIS (`<espèce>_blocked`) — registre GLOBAL au compte, source de vérité (Sartay, 28/10/2026 :
     *  « plus jamais c'est plus jamais ») : recopié dans CHAQUE monde (run 2, run 3, rejeux, remise à zéro, profils) ; une
     *  revanche le vide, et tous les mondes suivent. Absent = save d'avant le registre → reconstitué depuis les mondes. */
    nemesisSeals?: string[]
    /** MODE GENÈSE — profil « 6 Daemons craftés / zéro capture » : on démarre avec 6 créations et la Ball est
     *  VERROUILLÉE jusqu'à la victoire à la Ligue de Fusion (marqueur fusleague_or). GLOBAL au profil. La fusion
     *  reste autorisée. Absent/false = mode normal. */
    genesisMode?: boolean
    /** 🥷 LE VOLEUR (Cendreville, 27/10/2026) — état GLOBAL au profil : vols commis, jour du dernier vol, Daemon VOLÉ et
     *  instantané de l'équipe au moment du vol. Écrit au HAUT NIVEAU (source de vérité) et recopié dans chaque monde ; un
     *  vol non résolu SUIT le joueur d'une run à l'autre. Absent/null = aucun vol en cours. ADDITIF (anciennes saves). */
    thief?: import("../data/thief").ThiefState | null
    /** RUN 3 — ennemis VAINCUS (boss d'arène + Ligue), dédupliqués par clé (cf. bossEnemyKey/leagueEnemyKey),
     *  pour le SCORE du concours = Σ de leurs niveaux (run3Score). Per-monde (vit dans le monde run 3). Défaut [].
     *  Type structurel (= Run3DefeatedEnemy) inliné pour éviter tout cycle d'import storage↔data. */
    run3Defeated: { key: string; level: number }[]
    /** RUN 3 — score « Survivant » : énergie (reps) restante relevée à la fin de CHAQUE arène/Ligue (clé → snapshot).
     *  Le score = Σ des valeurs. Per-monde run 3. Défaut {}. */
    run3EnergyByArena: Record<string, number>
    /** POKÉDEX — espèces capturées PENDANT le run EN COURS (overlay PER-MONDE par-dessus le Pokédex GLOBAL
     *  cumulatif) → distingue « capturé ce run » de « capturé un run précédent ». Défaut []. */
    caughtThisRun: string[]
    /** L'ARCHIVISTE — LIGNES du dex : espèces VUES pendant le run EN COURS (overlay PER-MONDE) → un joueur run 1
     *  ne voit QUE des lignes run 1 (scoping strict par run natif). Seedé à la migration depuis seen∪owned. Défaut []. */
    seenThisRun: string[]
    /** L'ARCHIVISTE — FICHES débloquées CE run (overlay PER-MONDE) : une victoire ajoute toutes les lignes vues.
     *  NON seedé (les anciens joueurs doivent battre L'Archiviste pour rouvrir leurs fiches). Défaut []. */
    fichesUnlockedThisRun: string[]
    /** ATELIER DE FUSION (salle de l'Autel) — jusqu'à 6 paires {uid parent A, uid parent B} = l'équipe de fusion
     *  du joueur (réutilisée pour la Ligue de Fusion + le futur PvP « dépôt »). Per-monde (uids du monde courant). Défaut []. */
    fusionRoster: { a: string; b: string }[]
    /** FUSION — NOMS PERSO des fusions jouées en Ligue, clé = paire d'espèces parentes « aId>bId ». Optionnel/additif. */
    fusionNames?: Record<string, string>
    /** FUSION — ORDRE PERSO des attaques d'une fusion (slots 1..4), clé « aId>bId ». Optionnel/additif. */
    fusionMoveOrders?: Record<string, string[]>
    /** FUSION — CHOIX DE TYPE (égalités), clé « aId>bId » → type imposé au parent A/B. Optionnel/additif. */
    fusionTypeChoices?: Record<string, { a?: string; b?: string; natural?: boolean }>
    /** FUSIODEX — journal PERMANENT de toutes les fusions créées (speciesId des 2 parents, a=tête). Non plafonné à 6
     *  (contrairement au roster) ; union monotone à la fusion des mondes. Défaut []. */
    fusionHistory: { a: string; b: string }[]
    /** JOURNAL D'ÉNERGIE — les N dernières ENTRÉES d'énergie {ts, source, amount} (diagnostic « d'où vient mon énergie »,
     *  affiché dans le calepin). Per-monde, borné (slice(-N)), OPTIONNEL/ADDITIF (défaut absent → aucune migration). */
    energyLog?: { ts: number; source: string; amount: number }[]
    /** JOURNAL DES MESSAGES — les N derniers dialogues « info » reçus {ts, npcId, name, lines, mapId} du run (calepin
     *  onglet Messages). Per-monde, borné, OPTIONNEL/ADDITIF (défaut absent → aucune migration). */
    messageLog?: { ts: number; npcId: string; name: string; lines: string[]; mapId?: string }[]
    /** RUN 3 — teaser Dieu Spaghetti sur Lavapetit déjà montré (à la rencontre) / Lavapetit déjà capturé ?
     *  Per-monde, one-time (ne re-teaser jamais). Défaut false. */
    run3LavapetitSeen: boolean
    run3LavapetitCaught: boolean
    /** MIMIMOY (roaming, monde LIVE) — le joueur a-t-il « rendu » Mimimoy au brocanteur (→ roaming armé) ? +
     *  nombre d'apparitions du roaming (0..10, disparaît ensuite). Défaut false / 0. */
    mimimoyReturned: boolean
    mimimoyAppearances: number
    /** VŒU DU GÉNIE (monde LIVE) — ⚡ restant à dépenser avant de pouvoir RÉUTILISER/ACHETER une Ball.
     *  Verrou actif tant que > 0 ; chaque dépense de reps le réduit ; à 0 le verrou se lève. Défaut 0. */
    /** VŒU DU GÉNIE (Zyran) — charges de RÉINITIALISATION d'EV restantes. Tant qu'il en reste, un Daemon du
     *  joueur qui met un adversaire K.O. voit ses EV REMIS À ZÉRO au lieu d'en gagner, et une charge part.
     *  C'est la contrepartie : on ne choisit pas QUI est réinitialisé, et une charge se consomme même sur un
     *  Daemon déjà vierge. 0/absent = vœu inactif. */
    evResetCharges?: number
    /** VŒU DU GÉNIE (Task1) — shiny ÉPHÉMÈRES : charges restantes + tirage du jour. Cf. data/ephemeralShiny. */
    shinyWish?: { charges: number; day: string; target: number; pops: number }
    /** VŒU DU GÉNIE (Guillaume) — « je choisis le numéro » : journées restantes + annonce du jour. Cf. data/dexWish. */
    dexWish?: { charges: number; day: string; dex: number; speciesId: string; level: number; pops: number }
    /** 🐈‍⬛ GALIJAH quotidien (≥200 espèces) : jour, numéro de pop cible (1-50), pops du jour, apparu. Cf. data/galijahDaily. */
    galijahDaily?: { day: string; target: number; pops: number; appeared: boolean }
    /** ✨ FRÉNÉSIE SHINY (anniversaire Jacanon) : fin de fenêtre (epoch ms) + captures restantes. Cf. data/shinyFrenzy. */
    shinyFrenzy?: { until: number; left: number }
    /** 🧾 CONTRÔLE FISCAL : surtaxe personnelle sur la boutique (fin epoch ms + multiplicateur). Cf. data/shopSurtax. */
    shopSurtax?: { until: number; mult: number }
    ballLockRemaining: number
    /** PÂTE DE LUXE — file d'attente PRÉ-TIRÉE des issues (ex. cadeau Task1 : 6 issues garanties, ordre aléatoire).
     *  Chaque usage consomme la tête ; file vide → tirage générique 50/50 (perfect/min). Valeurs : "perfect"|"min"|"shiny_perfect". Défaut []. */
    luxeOutcomeQueue: string[]
    /** PÂTES DE BERTIE CROCHUE — file PRÉ-TIRÉE des tirages (cadeau du génie, ex. TomGotrails : 2 "good" + 1 "bad" mélangés).
     *  Chaque usage consomme la tête ; file vide → tirage générique 1/3 "bad". Valeurs : "good"|"bad". Défaut []. */
    bertieOutcomeQueue: string[]
    /** VŒU « ABONDANCE MAUDITE » (Jacanon) — début (ms) de la malédiction (1 semaine) ; nb d'objets gratuits pris
     *  (→ nb de Daemons rendus désobéissants à la fin, max 7) ; date du dernier objet gratuit (throttle 1/jour).
     *  Tous optionnels/absents par défaut → save-safe, additif. */
    curseAbundanceStart?: number
    curseFreeItemsTaken?: number
    curseFreeItemDate?: string
    /** BOURSE — nb d'achats de soins du jour (inflation perso ; reset quotidien). Optionnel/additif → save-safe. */
    potionBuysToday?: number
    /** BOURSE — nb de recharges d'énergie payées en JC ce jour (+10 %/achat sur tout le shop ; reset quotidien). */
    jcEnergyBuysToday?: number
    /** VŒU DU GÉNIE (cap casino) — plafond de mise QUOTIDIEN progressif (50 → +10/jour → 1000). Optionnel/additif. */
    casinoCapToday?: number
    /** HAUT FAIT — défaites cumulées par palier de la Ligue de Fusion (barème du badge de complétion). Optionnel/additif. */
    fusionLeagueDefeats?: Record<string, number>
    /** GROTTE/BOUTIQUE JC — cliquet prix par catégorie (nb d'achats par catégorie, CE RUN). Optionnel/additif. */
    grotteShopBuys?: Record<string, number>
    /** FASHION VICTIM — avatar Gen3 choisi (chemin de planche), préférence cosmétique globale. Optionnel/additif. */
    chosenAvatar?: string
    // CLANS (Chapelle de Nouillon) — per-monde (miroir de PlayerState).
    clan?: "air" | "combat" | "roche" | null
    clanDaemonUid?: string
    clanCtGiven?: boolean
    clanTransGiven?: boolean
    clanVisitDate?: string
    clanTrainByClan?: Record<string, number[]>
    /** ARTISANE — objets signature craftés (per-monde : liés à des uid de ce run). Optionnel/additif. */
    craftedItems?: CraftedItem[]
    /** ARTISANE — compteur d'objets craftés À VIE (GLOBAL, réconcilié dans tous les mondes par snapshot()). Additif. */
    craftsUsed?: number
    /** ARTISANE — « forge prête » (GLOBAL) : posée à la victoire de Ligue, consommée au craft. Optionnel/additif. */
    craftReady?: boolean
    /** ARTISANE — Ligue de Fusion bronze déjà vaincue par le profil, dans n'importe quel monde (plafond à vie 12 au lieu de 6).
     *  GLOBAL comme craftsUsed (Sartay, 18/11/2026). Optionnel/additif. */
    craftBronzeBeaten?: boolean
    /** LIGUE DE FUSION — MÉGAMONARX inclus dans l'équipe (per-run). Optionnel/additif. */
    megaInLigue?: boolean
    /** OBJETS TENUS ENNEMIS — date (YYYY-MM-DD) de la DERNIÈRE tentative de Ligue de Fusion : sert la règle « baies
     *  ennemies seulement à la 1re run du jour » (argent). Optionnel/additif. */
    fusionLeagueTryDate?: string
    /** SALLE ULTIME — roster de fusion GELÉ qui a bouclé chaque palier (parents à plat : [a0,b0,a1,b1,…]). Sert à
     *  reconstruire TON reflet dans la salle ultime (argent affronte le bronze ; or affronte l'argent). Optionnel/additif. */
    fusionChampionRoster?: Record<string, MonInstance[]>
    /** AVATAR GELÉ au sacre de chaque palier de Ligue de Fusion (`tier → chosenAvatar`). Le REFLET de la salle
     *  ultime porte ainsi le skin EXACT que le joueur avait en battant le palier, même s'il se rhabille ensuite. */
    fusionChampionAvatar?: Record<string, string>
    /** VŒU DU GÉNIE — rencontre FORCÉE one-shot (JSON {speciesId,level,hard}) : la prochaine rencontre sauvage
     *  devient cette espèce, puis se consomme. Absent = aucune rencontre forcée. */
    forcedEncounter?: string
    /** LIGUE DE FUSION — usure du gauntlet persistée (JSON {team:[{a,b,hp,status,statusCounter,pp}]}) → au reload on
     *  REPREND la ligue dans la salle courante avec l'équipe ABÎMÉE (pas de soin gratuit). Absent = pas de run en cours. */
    fusionLeagueCarry?: string
}

/** Un « meilleur moment » d'un combat de la Ligue (best-of affiché au Hall of Fame). Runtime. */
export interface LeagueHighlight { trainer: string; mon: string; dmg: number; move: string }

/** Un Daemon de l'équipe de champion, figé au sacre (sprite + fiche complète pour la parade du générique). */
export interface ChampionMon {
    speciesId: string
    nickname?: string
    level: number
    shiny?: boolean
    /** Stats finales calculées au sacre (hp/atk/def/spe/spc). Depuis le 18/11/2026 : SANS la pièce de l'Artisane (cf. signatureItem). */
    stats: { hp: number; atk: number; def: number; spe: number; spc: number }
    /** Noms d'affichage des attaques (jusqu'à 4). */
    moves: string[]
    /** PIÈCE DE L'ARTISANE portée au jour du gel (Sartay, 18/11/2026) : la copie jouée par l'IA (Hall of Fame de la Ligue,
     *  champions d'arène, fantômes du run 2, double de la Salle dorée) la tire à chaque tour, comme l'original. Les `stats`
     *  restent SANS pièce (I2) : championToInstance la repose sur l'instance et fullStats l'applique par-dessus. Bornée au gel,
     *  à la relecture de save (parseChampionMon) et à la reconstruction (championToInstance : copie venue du serveur).
     *  Optionnelle : les équipes déjà gravées n'en ont pas et restent telles quelles. */
    signatureItem?: PieceData
}

/** Run de champion : l'équipe sacrée + les meilleurs moments de la Ligue. Runtime (déclenche le Hall of Fame). */
export interface ChampionRun { team: ChampionMon[]; highlights: LeagueHighlight[] }

/** Chimère figée pour le HALL OF FAME de la Ligue de Fusion. Un fusionné n'est PAS une vraie espèce (éphémère,
 *  speciesId non résolvable après coup) → on stocke directement son nom / sprite / types / stats pour l'affichage. */
export interface FusionChampionMon {
    name: string
    sprite: string
    types: string[]
    level: number
    stats: { hp: number; atk: number; def: number; spe: number; spc: number }
    moves: string[]
    /** Espèces PARENTES (aId+bId) → le Hall of Fame RE-résout le sprite généré (Blob) à l'affichage au lieu de garder
     *  le MissingNo figé au sacre (sprite pas encore chargé pour un combo non-officiel). Optionnel (legacy sans). */
    aId?: string
    bId?: string
    /** TRANSMUTATION — type RÉELLEMENT joué de certaines attaques, par NOM d'attaque (même vocabulaire que
     *  `moves`). Une fusion à type forcé convertit la 1re attaque offensive de chaque parent dans son propre
     *  type : sans ce champ, la salle du couloir platine rejouait le Lance-Soleil d'un Cendrecerf en PLANTE et
     *  sans STAB — 197 dégâts au lieu de 1180 — alors qu'elle est présentée comme « son équipe exacte ».
     *  Optionnel : les sacres d'avant ce champ sont rattrapés à la reconstruction (cf. platineArena). */
    moveTypes?: Record<string, string>
    /** Objets tenus au jour du sacre (hérités des 2 parents). Sans eux, la salle combat les mains vides :
     *  ni Restes, ni Baie Phénix, ni pièce SIGNATURE de l'Artisane — nettement plus douce que l'originale. */
    items?: string[]
    /** Fusion DORÉE (2 parents chromatiques) : sinon le souvenir perd ses couleurs. */
    shiny?: boolean
    /** PIÈCES DE L'ARTISANE portées par la chimère au jour du sacre (Sartay, 18/11/2026) : celle du 1er parent porteur, puis
     *  celle du 2e. Bornées (sanitizePiece) à la photo, à l'écriture serveur (sanitizeThroneTeam) et à la reconstruction
     *  (buildPlatineRoomTeam), qui les repose sur l'instance (signatureItem / signatureItem2) PAR-DESSUS les `stats`, elles
     *  toujours génétiques (sans pièce). Optionnelles : les sacres déjà gravés n'en ont pas et restent tels quels. */
    signatureItem?: PieceData
    signatureItem2?: PieceData
}

// v2 (2026-06) : NERF ACE — migration one-time qui remet le CLIQUET d'ACE à zéro (acePeakLevel +
// aceTeamSizePeak) pour les saves existantes, en CONSERVANT aceWins. ACE se recalibrera alors sur
// l'équipe ACTUELLE du joueur (au lieu d'un pic figé trop haut) → enfin battable. Ne peut que l'adoucir.
export const SAVE_VERSION = 2
/** Journal d'énergie : nombre max d'entrées conservées (les plus récentes). Borne écriture ET lecture (parse). */
export const ENERGY_LOG_MAX = 80
/** Journal des messages (calepin) : nombre max de dialogues « info » conservés par run. Borne écriture ET lecture. */
export const MSG_LOG_MAX = 120
/** Version à partir de laquelle le cliquet ACE est réinitialisé une fois (cf. coerce). */
const ACE_RATCHET_RESET_VERSION = 2

export function emptySave(): YellowSave {
    return { version: SAVE_VERSION, team: [], pc: [], items: {}, reps: 0, repsCap: 1000, creditedThrough: "", repsBankedTotal: -1, welcomeGift: false, pokerFirstGameDone: false, pokerBossStacks: {}, pokerCashCap: 0, pokerCashDate: "", casinoNetToday: 0, casinoNetDate: "", spagGift: false, pastaGodGift: false, pastaBoughtToday: 0, casinoSpentToday: 0, pastaDayBonus: 0, domeChampionships: 0, pokedex: { seen: [], caught: [], seenAt: {}, firstCatch: {} }, defeatedTrainers: [], rematchedTrainers: [], badges: [], introSeen: false, sbireDefeatsToday: 0, capturesToday: 0, sbireWinsTotal: 0, pvpStats: { wins: 0, losses: 0, forfeits: 0, daemonUse: {}, moveUse: {}, dmgByDaemon: {} }, domeStats: { wins: 0, losses: 0, daemonUse: {}, moveUse: {} }, towerStats: { wins: 0, losses: 0, daemonUse: {}, moveUse: {} }, factoryStats: { wins: 0, losses: 0, daemonUse: {}, moveUse: {} }, domeTierRecord: {}, stats: emptyYellowStats(), acePeakLevel: 0, aceBox: {}, aceTeamSizePeak: 3, aceWins: 0, aceDefeatedDate: "", duelWins: {}, ownedCts: [], boughtCts: [], gekrocResolved: false, hhSpectresShown: [], hhCollectorWins: 0, isChampion: false, leagueSixShiny: false, mirrorWinHigherLevel: false, berrySecretKnown: false, collectionneurDexGiven: false, berryHarvestDay: "", berryHarvestPicked: [], sylvebarbeAwake: false, caveTradeDone: false, goshHintHeard: false, orcalineWins: 0, orcalineDate: "", chenGiftClaims: 0, pnj5Wins: 0, ngplusBattles: 0, moveReminderUses: 0, achTrack: emptyAchTrack(), labDefi: emptyLabDefi(), funDefis: emptyFunDefis(), customDaemons: [], ngplusStartedAt: undefined, playtimeMs: 0, leaguePotions: 0, ngplusUsed: false, activeWorld: "live", ngplusWorld: null, ngplusOldTeam: null, run3World: null, replayWorld: null, replayRun: null, replayReturn: null, run3Used: false, ngplusMaitreBeaten: false, run3StarterBase: "", run3Defeated: [], run3EnergyByArena: {}, caughtThisRun: [], seenThisRun: [], fichesUnlockedThisRun: [], fusionRoster: [], fusionHistory: [], run3LavapetitSeen: false, run3LavapetitCaught: false, mimimoyReturned: false, mimimoyAppearances: 0, ballLockRemaining: 0, luxeOutcomeQueue: [], bertieOutcomeQueue: [] }
}

const STAT_KEYS: StatKey[] = ["hp", "atk", "def", "spe", "spc"]
const MAJOR: MajorStatus[] = ["NONE", "BURN", "POISON", "TOXIC", "PARALYSIS", "SLEEP", "FREEZE"]

/** Parse défensif d'une instance (tolère les vieux/mauvais formats). */
/** PÂTE DE LUXE — sauvegarde des IV (+shiny) d'origine. Valide {ivs, shiny}. Renvoie undefined si absent/illisible. */
function parseLuxeBackup(raw: unknown): { ivs: Record<StatKey, number>; shiny?: boolean } | undefined {
    if (!raw || typeof raw !== "object") return undefined
    const o = raw as Record<string, unknown>
    const ivsRaw = (o.ivs ?? null) as Record<string, unknown> | null
    if (!ivsRaw || typeof ivsRaw !== "object") return undefined
    const ivs = {} as Record<StatKey, number>
    for (const k of STAT_KEYS) ivs[k] = typeof ivsRaw[k] === "number" ? (ivsRaw[k] as number) : 0
    return { ivs, shiny: o.shiny === true ? true : undefined }
}

/** UIDS UNIQUES dans un monde (équipe puis PC). Avant le 28/10/2026, deux Daemons pouvaient partager un uid (le compteur
 *  repartait de 1 à chaque chargement) : un échange ou un relâchement retirait alors LES DEUX. Le 1er garde son uid, les
 *  suivants reçoivent un suffixe stable (« ~2 », « ~3 »…). Idempotent (client et serveur lisent pareil). */
function uniqueUids(team: MonInstance[], pc: MonInstance[]): [MonInstance[], MonInstance[]] {
    const seen = new Set<string>()
    const fix = (m: MonInstance): MonInstance => {
        if (!seen.has(m.uid)) { seen.add(m.uid); return m }
        let n = 2
        while (seen.has(`${m.uid}~${n}`)) n++
        const uid = `${m.uid}~${n}`
        seen.add(uid)
        return { ...m, uid }
    }
    return [team.map(fix), pc.map(fix)]
}

function parseMon(raw: unknown): MonInstance | null {
    if (!raw || typeof raw !== "object") return null
    const o = raw as Record<string, unknown>
    if (typeof o.speciesId !== "string" || typeof o.level !== "number") return null
    const ivsRaw = (o.ivs ?? {}) as Record<string, unknown>
    const ivs = {} as Record<StatKey, number>
    for (const k of STAT_KEYS) ivs[k] = typeof ivsRaw[k] === "number" ? (ivsRaw[k] as number) : 15
    const moves = Array.isArray(o.moves)
        ? (o.moves as unknown[]).map((m) => {
            const mm = m as Record<string, unknown>
            const ppMax = typeof mm.ppMax === "number" ? mm.ppMax : 5
            return {
                moveId: String(mm.moveId ?? ""),
                pp: typeof mm.pp === "number" ? mm.pp : ppMax,
                ppMax,
            }
        }).filter((m) => m.moveId)
        : []
    const status = MAJOR.includes(o.status as MajorStatus) ? (o.status as MajorStatus) : "NONE"
    return {
        uid: typeof o.uid === "string" ? o.uid : `${o.speciesId}-${o.level}-${Math.floor(Number(o.exp) || 0)}`,
        speciesId: o.speciesId,
        nickname: typeof o.nickname === "string" ? o.nickname : undefined,
        level: Math.max(1, Math.min(100, Math.floor(o.level as number))),
        exp: typeof o.exp === "number" ? o.exp : 0,
        ivs,
        currentHp: typeof o.currentHp === "number" ? o.currentHp : 1,
        status,
        statusCounter: typeof o.statusCounter === "number" ? o.statusCounter : 0,
        moves,
        owned: o.owned === true,
        shiny: o.shiny === true ? true : undefined,
        shinyKoLeft: typeof o.shinyKoLeft === "number" && o.shinyKoLeft > 0 ? Math.floor(o.shinyKoLeft) : undefined, // shiny EPHEMERE (voeu Task1) : sans ca, le compteur saute au reload et le shiny devient permanent
        growthMult: typeof o.growthMult === "number" && o.growthMult > 0 ? o.growthMult : undefined, // courbe d'XP forcée (cadeau « lent »)
        heldItem: typeof o.heldItem === "string" && isHeldItem(o.heldItem) ? o.heldItem : undefined, // sanitize : ignore un id inconnu/corrompu
        statPoints: typeof o.statPoints === "number" ? Math.max(0, Math.floor(o.statPoints)) : undefined,
        allocated: parseAllocated(o.allocated),
        ev: parseAllocated(o.ev),
        evCandy: Math.max(0, Math.floor(Number((o as { evCandy?: unknown }).evCandy) || 0)) || undefined, // 🍬 bonbons en joue (voeu Zyran)
        evCapBoost: o.evCapBoost === true ? true : undefined,
        evCurveV2: o.evCurveV2 === true ? true : undefined,
        luxeUsed: o.luxeUsed === true ? true : undefined,
        luxeIvsBackup: parseLuxeBackup(o.luxeIvsBackup),
        pendingSaiyanLevels: typeof o.pendingSaiyanLevels === "number" ? Math.max(0, Math.floor(o.pendingSaiyanLevels)) : undefined,
        lastLevelUpAt: typeof o.lastLevelUpAt === "string" ? o.lastLevelUpAt : undefined,
        capturedLevel: typeof o.capturedLevel === "number" ? Math.floor(o.capturedLevel) : undefined,
        evoLockUntilLevel: typeof o.evoLockUntilLevel === "number" && o.evoLockUntilLevel > 0 ? Math.max(1, Math.min(100, Math.floor(o.evoLockUntilLevel))) : undefined, // BERTIE CROCHUE : verrou d'évolution (dé-évolution)
        capturedAt: typeof o.capturedAt === "string" ? o.capturedAt : undefined,
        bestDmg: typeof o.bestDmg === "number" ? Math.max(0, Math.floor(o.bestDmg)) : undefined,
        bestDmgMove: typeof o.bestDmgMove === "string" ? o.bestDmgMove : undefined,
        originalTrainerId: typeof o.originalTrainerId === "string" ? o.originalTrainerId : undefined,
        currentOwnerId: typeof o.currentOwnerId === "string" ? o.currentOwnerId : undefined,
        traded: o.traded === true ? true : undefined,
        originalNickname: typeof o.originalNickname === "string" ? o.originalNickname : undefined,
        capturedMapId: typeof o.capturedMapId === "string" ? o.capturedMapId : undefined,
        capturedQuotaReached: o.capturedQuotaReached === true ? true : undefined,
        disobedient: o.disobedient === true ? true : undefined, // VŒU MAUDIT (Jacanon) : ce Daemon refuse d'obéir jusqu'à la grâce du créateur
        // ÉTAL DU GRAND MARCHAND : verrou « en vente ». Oublié par la lecture depuis l'étal (17/08) → un Daemon en vente redevenait
        //   libre à chaque rechargement (relâchable, échangeable ailleurs) tout en restant livrable à l'acheteur. Rétabli le 28/10/2026.
        tradeState: o.tradeState === "listed" ? "listed" : undefined,
        tradeListingId: o.tradeState === "listed" && typeof o.tradeListingId === "string" && o.tradeListingId ? o.tradeListingId : undefined,
    }
}

/** REFLET DE LA LIGUE DE FUSION (Sartay, 18/11/2026) — un parent du roster GELÉ au sacre (fusionChampionRoster) garde sa pièce
 *  de l'Artisane à travers la sauvegarde, BORNÉE (I4). Sans elle, ton reflet rechargé un autre jour t'affrontait sans tes
 *  pièces. Pour CETTE collection seulement : sur team/pc, parseMon l'ignore (le sac fait foi, la normalisation la repose). Un
 *  roster gelé sans pièce reste sans pièce ; jamais de signatureItem2 (un parent est un Daemon normal). */
function parseFrozenFusionParent(raw: unknown): MonInstance | null {
    const m = parseMon(raw)
    if (!m) return null
    const piece = sanitizePiece((raw as Record<string, unknown>).signatureItem)
    return piece ? { ...m, signatureItem: piece } : m
}

/** 🥷 VOLEUR — parse défensif de l'état global (cf. data/thief.ThiefState). Daemon volé et instantané passent par parseMon
 *  (mêmes garanties que l'équipe) ; un volé absent/corrompu → aucun vol en cours (jamais de Daemon fantôme). Neuf vols au plus
 *  (31/10/2026) ; BUTINS des vols 5 à 9 : chaque charge est bornée par la taille de son butin et absente si nulle ; une frénésie
 *  EN ATTENTE (until = 0 : vol commis au run 3, lancée plus tard) est gardée. */
function parseThief(raw: unknown): import("../data/thief").ThiefState | null {
    if (!raw || typeof raw !== "object") return null
    const o = raw as Record<string, unknown>
    const cnt = (v: unknown, max: number) => (typeof v === "number" && isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0)
    const thefts = cnt(o.thefts, THIEF_MAX_THEFTS)
    const stolen = parseMon(o.stolen)
    const snapshot = Array.isArray(o.snapshot) ? (o.snapshot as unknown[]).map(parseMon).filter((m): m is MonInstance => m !== null).slice(0, 6) : []
    const lastTheftDay = typeof o.lastTheftDay === "string" ? o.lastTheftDay.slice(0, 10) : ""
    if (thefts === 0 && !stolen && !lastTheftDay) return null
    const lootCatches = cnt(o.lootCatches, THIEF_LOOT_CATCHES), lootHeals = cnt(o.lootHeals, THIEF_LOOT_HEALS)
    const lootMinitel = cnt(o.lootMinitel, THIEF_LOOT_MINITEL), lootFreeFights = cnt(o.lootFreeFights, THIEF_LOOT_FREE_FIGHTS)
    const fz = o.lootFrenzy && typeof o.lootFrenzy === "object" ? (o.lootFrenzy as Record<string, unknown>) : null
    const fzLeft = fz ? cnt(fz.left, THIEF_FRENZY_CAPTURES) : 0
    const fzUntil = fz && typeof fz.until === "number" && isFinite(fz.until) && fz.until >= 0 ? Math.floor(fz.until) : -1
    return {
        thefts,
        lastTheftDay,
        stolen,
        snapshot: stolen ? snapshot : [],
        stolenAt: stolen && typeof o.stolenAt === "string" ? o.stolenAt.slice(0, 40) : "",
        stolenWorld: stolen && typeof o.stolenWorld === "string" ? o.stolenWorld.slice(0, 16) : "",
        ...(lootCatches ? { lootCatches } : {}),
        ...(lootHeals ? { lootHeals } : {}),
        ...(lootMinitel ? { lootMinitel } : {}),
        ...(lootFreeFights ? { lootFreeFights } : {}),
        ...(fzLeft > 0 && fzUntil >= 0 ? { lootFrenzy: { until: fzUntil, left: fzLeft } } : {}),
    }
}

/** uids des Daemons d'une save brute ou parsée (équipe, PC, Daemon volé et instantané du Voleur, mondes imbriqués), sans le préfixe
 *  « ret- » d'un retour re-tagué — pour reconnaître le même profil d'une écriture à l'autre. */
function saveDaemonUids(raw: unknown): Set<string> {
    const out = new Set<string>()
    const add = (m: unknown) => { const u = (m as { uid?: unknown } | null | undefined)?.uid; if (typeof u === "string") out.add(u.replace(/^(ret-)+/, "")) }
    const scan = (w: unknown) => {
        const o = (w && typeof w === "object" ? w : {}) as { team?: unknown; pc?: unknown; thief?: { stolen?: unknown; snapshot?: unknown } | null }
        for (const arr of [o.team, o.pc, o.thief?.snapshot]) if (Array.isArray(arr)) arr.forEach(add)
        add(o.thief?.stolen)
    }
    const o = (raw && typeof raw === "object" ? raw : {}) as { ngplusWorld?: unknown; run3World?: unknown; replayWorld?: unknown }
    for (const w of [raw, o.ngplusWorld, o.run3World, o.replayWorld]) scan(w)
    return out
}

/** 🛡️ ONGLET RESTÉ SUR UNE VERSION D'AVANT LES 9 VOLS (31/10/2026) — la route l'appelle quand le client ne déclare pas
 *  `caps: ["thief9"]`. Un tel client plafonne les vols à 3 et ignore les butins : on garde ceux de la save STOCKÉE (compteur le
 *  plus haut, dernier jour de vol le plus récent, charges, frénésie). Le Daemon volé et l'instantané viennent TOUJOURS de la save
 *  REÇUE : ils vont avec l'équipe envoyée (sinon le Daemon existerait deux fois au retour). Recopié dans chaque monde présent.
 *  Rien à garder (3 vols au plus, aucun butin stocké) → false, la save reçue passe telle quelle. */
export function keepThiefFromStored(stored: unknown, save: YellowSave): boolean {
    const old = parseThief((stored as { thief?: unknown } | null | undefined)?.thief)
    if (!old) return false
    const hasLoot = !!(old.lootCatches || old.lootHeals || old.lootMinitel || old.lootFreeFights || old.lootFrenzy)
    if (old.thefts <= 3 && !hasLoot) return false
    // MÊME PROFIL seulement (revue du 31/10/2026) : un vieil onglet qui change de profil (ou en crée un) ne doit pas greffer le
    //   compteur et les charges d'un AUTRE profil. Deux profils n'ont aucun Daemon en commun ; le même, vu d'un vieil onglet, presque
    //   tous. Sans Daemon d'un côté, on ne peut pas trancher : on garde la règle commune.
    const a = saveDaemonUids(stored), b = saveDaemonUids(save)
    if (a.size > 0 && b.size > 0 && ![...b].some((u) => a.has(u))) return false
    const cur = save.thief ?? null
    const curDay = cur?.lastTheftDay ?? ""
    const merged: import("../data/thief").ThiefState = {
        thefts: Math.max(old.thefts, cur?.thefts ?? 0),
        lastTheftDay: curDay > old.lastTheftDay ? curDay : old.lastTheftDay, // AAAA-MM-JJ : l'ordre du texte est celui des dates
        stolen: cur?.stolen ?? null,
        snapshot: cur?.snapshot ?? [],
        stolenAt: cur?.stolenAt ?? "",
        stolenWorld: cur?.stolenWorld ?? "",
        ...(old.lootCatches ? { lootCatches: old.lootCatches } : {}),
        ...(old.lootHeals ? { lootHeals: old.lootHeals } : {}),
        ...(old.lootMinitel ? { lootMinitel: old.lootMinitel } : {}),
        ...(old.lootFreeFights ? { lootFreeFights: old.lootFreeFights } : {}),
        ...(old.lootFrenzy ? { lootFrenzy: { ...old.lootFrenzy } } : {}),
    }
    save.thief = merged
    for (const w of [save.ngplusWorld, save.run3World, save.replayWorld]) if (w) w.thief = merged
    return true
}

/** Parse défensif des points alloués (Saiyan) : sous-ensemble de stats → entiers >= 0. */
function parseAllocated(raw: unknown): Partial<Record<StatKey, number>> | undefined {
    if (!raw || typeof raw !== "object") return undefined
    const out: Partial<Record<StatKey, number>> = {}
    for (const k of STAT_KEYS) {
        const v = (raw as Record<string, unknown>)[k]
        if (typeof v === "number" && v > 0) out[k] = Math.floor(v)
    }
    return Object.keys(out).length ? out : undefined
}

function strArr(raw: unknown): string[] {
    return Array.isArray(raw) ? (raw as unknown[]).filter((x): x is string => typeof x === "string") : []
}

/** Record<string,number> défensif (compteurs d'usage). */
function numRec(raw: unknown): Record<string, number> {
    const out: Record<string, number> = {}
    if (raw && typeof raw === "object") {
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
            if (typeof v === "number" && v > 0) out[k] = Math.floor(v)
        }
    }
    return out
}

/** Comme numRec mais GARDE les 0 (≥ 0) : pour les tapis boss du cash, où 0 = RUINÉ (doit persister). */
function numRecNonNeg(raw: unknown): Record<string, number> {
    const out: Record<string, number> = {}
    if (raw && typeof raw === "object") {
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
            if (typeof v === "number" && isFinite(v) && v >= 0) out[k] = Math.floor(v)
        }
    }
    return out
}

/** Record<string,string> défensif (ex. duelWins : userId → date de la dernière victoire). */
function strRec(raw: unknown): Record<string, string> {
    const out: Record<string, string> = {}
    if (raw && typeof raw === "object") {
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
            if (typeof v === "string") out[k] = v
        }
    }
    return out
}

function parsePvpStats(raw: unknown): YellowSave["pvpStats"] {
    const o = (raw ?? {}) as Record<string, unknown>
    const n = (v: unknown) => (typeof v === "number" ? Math.max(0, Math.floor(v)) : 0)
    return { wins: n(o.wins), losses: n(o.losses), forfeits: n(o.forfeits), daemonUse: numRec(o.daemonUse), moveUse: numRec(o.moveUse), dmgByDaemon: numRec(o.dmgByDaemon) }
}
function parseDomeStats(raw: unknown): NonNullable<YellowSave["domeStats"]> {
    const o = (raw ?? {}) as Record<string, unknown>
    const n = (v: unknown) => (typeof v === "number" ? Math.max(0, Math.floor(v)) : 0)
    return { wins: n(o.wins), losses: n(o.losses), daemonUse: numRec(o.daemonUse), moveUse: numRec(o.moveUse) }
}
function parseDomeTierRecord(raw: unknown): Record<string, { wins: number; losses: number }> {
    if (!raw || typeof raw !== "object") return {}
    const n = (v: unknown) => (typeof v === "number" ? Math.max(0, Math.floor(v)) : 0)
    const out: Record<string, { wins: number; losses: number }> = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        const o = (v ?? {}) as Record<string, unknown>
        out[k] = { wins: n(o.wins), losses: n(o.losses) }
    }
    return out
}

/** Statistiques de partie (per-world). Compteurs cumulés, affichés dans le menu. */
export interface YellowStats {
    battles: number       // combats joués (issue win / lose / caught)
    wins: number          // combats gagnés
    steps: number         // pas de déplacement
    energySpent: number   // reps dépensés (attaques + boutique + casino)
    xpTotal: number       // XP de combat cumulée gagnée par l'équipe
    hpDealt: number       // PV totaux infligés en combat
    potionsUsed: number   // objets de soin / statut consommés
    ballsUsed: number     // balls lancées
    teamKos: number       // fois où l'équipe a été mise KO (défaites)
    heals: number         // soins effectués (Centre / soin d'équipe)
    leagueEnergySpent: number // reps dépensés en COMBAT DE LIGUE (attaques face à un y_ligue_*) — volet score run 2/3. Non rétroactif (compteur ajouté en cours de route → 0 pour ceux déjà en Ligue).
    run2BestGrade: number     // meilleur SCORE GLOBAL /1000 atteint pendant le run 2 (PIC : la note n'est pas monotone) — montré au recap de fin de run 2. Per-world.
    duelWinsTotal: number     // reflets d'autres joueurs battus (cumul, per-world → SOMMÉ sur les mondes au leaderboard « Duelliste »).
    modeFillsUsed: number      // PARRAINAGE — modes "easy"/"debutant" : nombre de « remplissages » d'énergie consommés (le crédit de départ compte pour 1). Ignoré en mode "normal" (énergie = vrais reps).
    playerTrades: number       // ÉCHANGES entre JOUEURS (Casino) réalisés — forward-only (alimente le haut-fait trade_player). Compté au monde actif.
}
export function emptyYellowStats(): YellowStats {
    return { battles: 0, wins: 0, steps: 0, energySpent: 0, xpTotal: 0, hpDealt: 0, potionsUsed: 0, ballsUsed: 0, teamKos: 0, heals: 0, leagueEnergySpent: 0, run2BestGrade: 0, duelWinsTotal: 0, modeFillsUsed: 0, playerTrades: 0 }
}
function parseStats(raw: unknown): YellowStats {
    const o = (raw ?? {}) as Record<string, unknown>
    const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.max(0, Math.floor(v)) : 0)
    return { battles: n(o.battles), wins: n(o.wins), steps: n(o.steps), energySpent: n(o.energySpent), xpTotal: n(o.xpTotal), hpDealt: n(o.hpDealt), potionsUsed: n(o.potionsUsed), ballsUsed: n(o.ballsUsed), teamKos: n(o.teamKos), heals: n(o.heals), leagueEnergySpent: n(o.leagueEnergySpent), run2BestGrade: n(o.run2BestGrade), duelWinsTotal: n(o.duelWinsTotal), modeFillsUsed: n(o.modeFillsUsed), playerTrades: n(o.playerTrades) }
}

const LAB_DEFI_KINDS: LabDefiKind[] = ["pushup1h", "squat150", "quota2x", "ct"]

/** Parse défensif de l'état des défis du labo (tolère une vieille save sans `labDefi`). */
function parseLabDefi(raw: unknown): LabDefiState {
    const d = emptyLabDefi()
    if (!raw || typeof raw !== "object") return d
    const o = raw as Record<string, unknown>
    const isType = (v: unknown): v is PokeType => typeof v === "string" && (POKE_TYPES as readonly string[]).includes(v)
    const nz = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.max(0, Math.floor(v)) : 0)
    // Défis actifs (physique + CT, slots indépendants).
    const parseActive = (raw: unknown): LabActiveDefi | null => {
        if (!raw || typeof raw !== "object") return null
        const a = raw as Record<string, unknown>
        if (!LAB_DEFI_KINDS.includes(a.kind as LabDefiKind) || typeof a.startedAt !== "string") return null
        const act: LabActiveDefi = { kind: a.kind as LabDefiKind, startedAt: a.startedAt }
        if (typeof a.startSnapshot === "number" && isFinite(a.startSnapshot)) act.startSnapshot = Math.max(0, Math.floor(a.startSnapshot))
        if (isType(a.ctType)) act.ctType = a.ctType
        if (typeof a.ctMoveId === "string") act.ctMoveId = a.ctMoveId
        if (typeof a.ctThreshold === "number" && isFinite(a.ctThreshold)) act.ctThreshold = Math.max(0, Math.floor(a.ctThreshold))
        if (typeof a.ctTargetCtId === "string") act.ctTargetCtId = a.ctTargetCtId
        return act
    }
    // MIGRATION : ancienne save = un unique `active` (physique OU CT) → on le route vers le bon slot.
    const legacy = parseActive(o.active)
    d.activePhys = parseActive(o.activePhys) ?? (legacy && legacy.kind !== "ct" ? legacy : null)
    d.activeCt = parseActive(o.activeCt) ?? (legacy && legacy.kind === "ct" ? legacy : null)
    d.squat150Done = o.squat150Done === true
    if (o.ctDamageByType && typeof o.ctDamageByType === "object") {
        for (const [k, v] of Object.entries(o.ctDamageByType as Record<string, unknown>)) {
            if (isType(k) && typeof v === "number" && v > 0) d.ctDamageByType[k] = Math.floor(v)
        }
    }
    d.ctEarned = strArr(o.ctEarned)
    d.tomorrowEnergyMult = typeof o.tomorrowEnergyMult === "number" && o.tomorrowEnergyMult >= 1 ? Math.floor(o.tomorrowEnergyMult) : 1
    d.tomorrowEnergyDate = typeof o.tomorrowEnergyDate === "string" ? o.tomorrowEnergyDate : ""
    d.casinoSpinIndex = nz(o.casinoSpinIndex)
    d.casinoWinStreak = nz(o.casinoWinStreak)
    d.casinoBankruptUntil = typeof o.casinoBankruptUntil === "string" ? o.casinoBankruptUntil : ""
    d.casinoTotalWon = nz(o.casinoTotalWon)
    d.blackjackWon = nz(o.blackjackWon)
    d.blackjackCtClaimed = o.blackjackCtClaimed === true
    d.blackjackNgplusPicks = nz(o.blackjackNgplusPicks)
    d.tonytonyClaimed = o.tonytonyClaimed === true
    d.tonytonyShiny = o.tonytonyShiny === true
    d.dailyTicketDate = typeof o.dailyTicketDate === "string" ? o.dailyTicketDate : ""
    d.casinoFirstBetDone = o.casinoFirstBetDone === true
    if (Array.isArray(o.grantedTickets)) {
        d.grantedTickets = (o.grantedTickets as unknown[])
            .filter((v): v is number => typeof v === "number" && isFinite(v))
            .map(clampTicketValue)
            .slice(0, TICKET_QUEUE_MAX)
    }
    // Origines des tickets : alignées sur grantedTickets (même longueur). Manquant/incohérent → "boss"
    // (= non rachetable), pour que les vieux tickets ne deviennent pas rachetables par erreur.
    {
        const raw = Array.isArray(o.grantedTicketOrigins) ? (o.grantedTicketOrigins as unknown[]) : []
        d.grantedTicketOrigins = d.grantedTickets.map((_, i) => {
            const v = raw[i]
            return v === "casino" || v === "boss" || v === "spag" ? v : "boss"
        })
    }
    d.spagRouletteSeen = o.spagRouletteSeen === true
    d.spagWelcomeGift = o.spagWelcomeGift === true
    d.spagStepGiftClaimed = o.spagStepGiftClaimed === true
    d.rouletteCredit = typeof o.rouletteCredit === "number" && o.rouletteCredit > 0 ? Math.floor(o.rouletteCredit) : 0
    d.geneIntroSeen = o.geneIntroSeen === true
    d.rouletteClaimed = strArr(o.rouletteClaimed).slice(-ROULETTE_CLAIMED_MAX)
    // BARMAN (secret)
    d.barmanPotionsBought = nz(o.barmanPotionsBought)
    if (Array.isArray(o.battleBlessings)) d.battleBlessings = (o.battleBlessings as unknown[]).filter((v): v is "eva" | "crit" => v === "eva" || v === "crit").slice(-BLESSING_QUEUE_MAX)
    if (Array.isArray(o.rouletteLuck)) {
        d.rouletteLuck = (o.rouletteLuck as unknown[])
            .filter((v): v is { kind: "luck25" | "luckMax"; cap: number } => !!v && typeof v === "object" && ((v as { kind?: unknown }).kind === "luck25" || (v as { kind?: unknown }).kind === "luckMax") && typeof (v as { cap?: unknown }).cap === "number")
            .map((v) => ({ kind: v.kind, cap: Math.max(0, Math.floor(v.cap)) }))
            .slice(-BLESSING_QUEUE_MAX)
    }
    if (o.physWins && typeof o.physWins === "object") {
        for (const [k, v] of Object.entries(o.physWins as Record<string, unknown>)) {
            if (typeof v === "number" && isFinite(v) && v > 0) d.physWins[k] = Math.floor(v)
        }
    }
    // Jetons invisibles (casino)
    d.chipDay = typeof o.chipDay === "string" ? o.chipDay : ""
    if (Array.isArray(o.chips)) {
        d.chips = (o.chips as unknown[])
            .filter((c): c is { x: number; y: number; count: number } => !!c && typeof c === "object" && typeof (c as { x?: unknown }).x === "number" && typeof (c as { y?: unknown }).y === "number" && typeof (c as { count?: unknown }).count === "number")
            .map((c) => ({ x: Math.floor(c.x), y: Math.floor(c.y), count: Math.max(1, Math.min(9, Math.floor(c.count))) }))
            .slice(0, 30)
    }
    d.chipSearched = Array.isArray(o.chipSearched) ? (o.chipSearched as unknown[]).filter((v): v is string => typeof v === "string").slice(0, 80) : []
    d.blessedSearch = o.blessedSearch === true
    return d
}

/** Parse défensif d'un Daemon de champion figé (ChampionMon) — tolère tout format inconnu. */
function parseChampionMon(raw: unknown): ChampionMon | null {
    if (!raw || typeof raw !== "object") return null
    const o = raw as Record<string, unknown>
    if (typeof o.speciesId !== "string" || typeof o.level !== "number") return null
    const s = (o.stats ?? {}) as Record<string, unknown>
    const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? Math.max(1, Math.floor(v)) : 1)
    const piece = sanitizePiece(o.signatureItem) // ARTISANE (Sartay, 18/11/2026) : pièce du double bornée (I4) ; sans pièce → aucune clé
    return {
        speciesId: o.speciesId,
        nickname: typeof o.nickname === "string" ? o.nickname : undefined,
        level: Math.max(1, Math.min(100, Math.floor(o.level as number))),
        shiny: o.shiny === true ? true : undefined,
        stats: { hp: num(s.hp), atk: num(s.atk), def: num(s.def), spe: num(s.spe), spc: num(s.spc) },
        moves: Array.isArray(o.moves) ? (o.moves as unknown[]).filter((m): m is string => typeof m === "string").slice(0, 4) : [],
        ...(piece ? { signatureItem: piece } : {}),
    }
}

/** Parse défensif d'une équipe de champion figée (NG+ : ancienne équipe). null si vide/absente. */
function parseChampionTeam(raw: unknown): ChampionMon[] | null {
    if (!Array.isArray(raw)) return null
    const t = (raw as unknown[]).map(parseChampionMon).filter((m): m is ChampionMon => m !== null)
    return t.length ? t : null
}

/** Parse défensif du monde NG+ imbriqué (une YellowSave, SANS sous-monde → profondeur bornée à 1). */
function parseNestedWorld(raw: unknown): YellowSave | null {
    if (!raw || typeof raw !== "object") return null
    return parseSave(raw, true)
}

/** ARTISANE — sanitize la liste d'objets signature (défensif : une entrée cassée est ignorée, jamais bloquante).
 *  (Sartay, 18/11/2026) Bornes I4 via sanitizePiece : pct entier ramené dans [10, 40], précision entière dans [20, 100], pièce PV
 *  à 100 % (avant : pct non plafonné → une Esquive ≥ 100 % rendait son porteur intouchable). Stat inconnue → entrée ignorée. */
function sanitizeCraftedItems(raw: unknown): CraftedItem[] | undefined {
    if (!Array.isArray(raw)) return undefined
    const out: CraftedItem[] = []
    for (const it of raw) {
        if (!it || typeof it !== "object") continue
        const o = it as Record<string, unknown>
        if (typeof o.id !== "string" || typeof o.name !== "string" || typeof o.boundUid !== "string") continue
        const piece = sanitizePiece(o)
        if (!piece) continue
        out.push({
            id: o.id, name: o.name, stat: piece.stat,
            pct: piece.pct,
            precision: piece.precision,
            boundUid: o.boundUid,
            boundName: typeof o.boundName === "string" ? o.boundName : "",
            boundSpeciesId: typeof o.boundSpeciesId === "string" ? o.boundSpeciesId : "",
            equipped: o.equipped === true,
            ...(o.traded === true ? { traded: true } : {}), // (Sartay, 18/11/2026) reçue avec son Daemon : hors compteur à vie
        })
    }
    return out.length ? out : undefined
}

/** Parse défensif d'une sauvegarde complète. `nested` = on parse un monde NG+ imbriqué → on n'y REparse
 *  pas de sous-monde (activeWorld forcé "live", ngplusWorld/ngplusOldTeam null) pour borner la récursion. */
export function parseSave(raw: unknown, nested = false): YellowSave {
    if (!raw || typeof raw !== "object") return emptySave()
    const o = raw as Record<string, unknown>
    // MIGRATION cliquet ACE (v2) : une save antérieure à v2 → on remet acePeakLevel + aceTeamSizePeak
    // à leur défaut (recalibration sur l'équipe actuelle). aceWins est conservé (cf. plus bas).
    const fromVersion = typeof o.version === "number" ? o.version : 0
    const aceRatchetReset = fromVersion < ACE_RATCHET_RESET_VERSION
    const [team, pc] = uniqueUids(
        Array.isArray(o.team) ? (o.team as unknown[]).map(parseMon).filter((m): m is MonInstance => m !== null) : [],
        Array.isArray(o.pc) ? (o.pc as unknown[]).map(parseMon).filter((m): m is MonInstance => m !== null) : [],
    )
    const dex = (o.pokedex ?? {}) as Record<string, unknown>
    const items: Record<string, number> = {}
    if (o.items && typeof o.items === "object") {
        for (const [k, v] of Object.entries(o.items as Record<string, unknown>)) {
            if (typeof v === "number") items[k] = v
        }
    }
    return {
        version: SAVE_VERSION,
        team,
        pc,
        // Boîtes : lecture défensive, rangements gardés seulement pour un Daemon de ce monde (équipe, PC, ou détenu par le Voleur).
        pcBoxes: parsePcBoxes(o.pcBoxes, pcLiveUids(team, pc, (o.thief as { stolen?: { uid?: unknown } | null } | null | undefined)?.stolen?.uid)),
        items,
        reps: typeof o.reps === "number" ? Math.max(0, Math.floor(o.reps)) : 0,
        repsCap: typeof o.repsCap === "number" ? Math.max(1, Math.floor(o.repsCap)) : 1000,
        creditedThrough: typeof o.creditedThrough === "string" ? o.creditedThrough : "",
        repsBankedTotal: typeof o.repsBankedTotal === "number" ? Math.floor(o.repsBankedTotal) : -1,
        welcomeGift: o.welcomeGift === true,
        pokerFirstGameDone: o.pokerFirstGameDone === true,
        pokerBossStacks: numRecNonNeg(o.pokerBossStacks), // garde les 0 (boss ruinés) → ne ressuscitent pas au reload
        pokerCashCap: typeof o.pokerCashCap === "number" && isFinite(o.pokerCashCap) ? Math.max(0, Math.floor(o.pokerCashCap)) : 0,
        pokerCashDate: typeof o.pokerCashDate === "string" ? o.pokerCashDate : "",
        casinoNetToday: typeof o.casinoNetToday === "number" && isFinite(o.casinoNetToday) ? Math.trunc(o.casinoNetToday) : 0,
        casinoNetDate: typeof o.casinoNetDate === "string" ? o.casinoNetDate : "",
        spagGift: o.spagGift === true,
        pastaGodGift: o.pastaGodGift === true,
        pastaBoughtToday: typeof o.pastaBoughtToday === "number" ? Math.max(0, Math.floor(o.pastaBoughtToday)) : 0,
        casinoSpentToday: typeof o.casinoSpentToday === "number" ? Math.max(0, Math.floor(o.casinoSpentToday)) : 0,
        pastaDayBonus: typeof o.pastaDayBonus === "number" ? Math.max(0, Math.floor(o.pastaDayBonus)) : 0,
        domeChampionships: typeof o.domeChampionships === "number" ? Math.max(0, Math.floor(o.domeChampionships)) : 0,
        pokedex: {
            seen: strArr(dex.seen),
            caught: strArr(dex.caught),
            seenAt: (() => { // LOCALISATION (additif) : Record<speciesId, mapId[]> ; défensif, vieilles saves = absent → {}
                const out: Record<string, string[]> = {}
                if (dex.seenAt && typeof dex.seenAt === "object") for (const [k, v] of Object.entries(dex.seenAt as Record<string, unknown>)) { const a = strArr(v); if (a.length) out[k] = a }
                return out
            })(),
            firstCatch: (() => { // Record<speciesId, {mapId, at}> ; défensif
                const out: Record<string, { mapId: string; at: string }> = {}
                if (dex.firstCatch && typeof dex.firstCatch === "object") for (const [k, v] of Object.entries(dex.firstCatch as Record<string, unknown>)) { if (v && typeof v === "object") { const e = v as Record<string, unknown>; if (typeof e.mapId === "string") out[k] = { mapId: e.mapId, at: typeof e.at === "string" ? e.at : "" } } }
                return out
            })(),
        },
        defeatedTrainers: strArr(o.defeatedTrainers),
        rematchedTrainers: strArr(o.rematchedTrainers),
        badges: strArr(o.badges),
        introSeen: o.introSeen === true,
        sbireDefeatsToday: typeof o.sbireDefeatsToday === "number" ? Math.max(0, Math.floor(o.sbireDefeatsToday)) : 0,
        champBattlesToday: typeof o.champBattlesToday === "number" ? Math.max(0, Math.floor(o.champBattlesToday)) : 0,
        consultsToday: typeof o.consultsToday === "number" ? Math.max(0, Math.floor(o.consultsToday)) : 0,
        archivisteMatchesToday: typeof o.archivisteMatchesToday === "number" ? Math.max(0, Math.floor(o.archivisteMatchesToday)) : 0,
        archivisteWinsToday: typeof o.archivisteWinsToday === "number" ? Math.max(0, Math.floor(o.archivisteWinsToday)) : 0,
        badgeRepsClaimed: Array.isArray(o.badgeRepsClaimed) ? (o.badgeRepsClaimed as unknown[]).filter((v): v is string => typeof v === "string").slice(0, 300) : [],
        badgeRepsToday: typeof o.badgeRepsToday === "number" ? Math.max(0, Math.floor(o.badgeRepsToday)) : 0,
        comparisonConsultsToday: typeof o.comparisonConsultsToday === "number" ? Math.max(0, Math.floor(o.comparisonConsultsToday)) : 0,
        sageSaiyanPointsToday: typeof o.sageSaiyanPointsToday === "number" ? Math.max(0, Math.floor(o.sageSaiyanPointsToday)) : 0,
        ananasLastBadgeCount: typeof o.ananasLastBadgeCount === "number" ? Math.max(0, Math.floor(o.ananasLastBadgeCount)) : 0,
        ananasDate: typeof o.ananasDate === "string" ? o.ananasDate : "",
        ananasPeakLevel: typeof o.ananasPeakLevel === "number" ? Math.max(0, Math.floor(o.ananasPeakLevel)) : 0,
        capturesToday: typeof o.capturesToday === "number" ? Math.max(0, Math.floor(o.capturesToday)) : 0,
        sbireWinsTotal: typeof o.sbireWinsTotal === "number" ? Math.max(0, Math.floor(o.sbireWinsTotal)) : 0,
        pvpStats: parsePvpStats(o.pvpStats),
        domeStats: parseDomeStats(o.domeStats),
        towerStats: parseDomeStats(o.towerStats), // même forme que le Dôme
        factoryStats: parseDomeStats(o.factoryStats),
        domeTierRecord: parseDomeTierRecord(o.domeTierRecord),
        stats: parseStats(o.stats),
        // NERF ACE (migration v2) : cliquet remis à zéro pour les vieilles saves → recalibrage.
        acePeakLevel: aceRatchetReset ? 0 : (typeof o.acePeakLevel === "number" ? Math.max(0, Math.floor(o.acePeakLevel)) : 0),
        aceBox: numRec(o.aceBox),
        aceTeamSizePeak: aceRatchetReset ? 3 : (typeof o.aceTeamSizePeak === "number" ? Math.max(3, Math.min(6, Math.floor(o.aceTeamSizePeak))) : 3),
        aceWins: typeof o.aceWins === "number" ? Math.max(0, Math.floor(o.aceWins)) : 0, // CONSERVÉ (progrès Panthéon)
        aceDefeatedDate: typeof o.aceDefeatedDate === "string" ? o.aceDefeatedDate : "",
        duelWins: strRec(o.duelWins),
        ownedCts: strArr(o.ownedCts),
        boughtCts: strArr(o.boughtCts),
        gekrocResolved: o.gekrocResolved === true,
        hhSpectresShown: strArr(o.hhSpectresShown),
        hhCollectorWins: typeof o.hhCollectorWins === "number" ? Math.max(0, Math.floor(o.hhCollectorWins)) : 0,
        isChampion: o.isChampion === true,
        leagueSixShiny: o.leagueSixShiny === true,
        mirrorWinHigherLevel: o.mirrorWinHigherLevel === true,
        berrySecretKnown: o.berrySecretKnown === true,
        collectionneurDexGiven: o.collectionneurDexGiven === true,
        berryHarvestDay: typeof o.berryHarvestDay === "string" ? o.berryHarvestDay : "",
        berryHarvestPicked: strArr(o.berryHarvestPicked),
        sylvebarbeAwake: o.sylvebarbeAwake === true,
        caveTradeDone: o.caveTradeDone === true,
        goshHintHeard: o.goshHintHeard === true,
        orcalineWins: typeof o.orcalineWins === "number" ? Math.max(0, Math.floor(o.orcalineWins)) : 0,
        chenGiftClaims: typeof o.chenGiftClaims === "number" ? Math.min(2, Math.max(0, Math.floor(o.chenGiftClaims))) : 0,
        pnj5Wins: typeof o.pnj5Wins === "number" ? Math.max(0, Math.floor(o.pnj5Wins)) : 0,
        orcalineDate: typeof o.orcalineDate === "string" ? o.orcalineDate : "",
        ngplusBattles: typeof o.ngplusBattles === "number" ? Math.max(0, Math.floor(o.ngplusBattles)) : 0,
        moveReminderUses: typeof o.moveReminderUses === "number" ? Math.max(0, Math.floor(o.moveReminderUses)) : 0,
        achTrack: parseAchTrack(o.achTrack),
        labDefi: parseLabDefi(o.labDefi),
        funDefis: parseFunDefis(o.funDefis),
        // Défensif : on ne garde que les entrées custom PLAUSIBLES (une entrée cassée ne bloque pas le chargement).
        customDaemons: Array.isArray(o.customDaemons) ? o.customDaemons.filter(isPlausibleStoredDaemon) : [],
        ngplusStartedAt: typeof o.ngplusStartedAt === "number" && isFinite(o.ngplusStartedAt) ? Math.floor(o.ngplusStartedAt) : undefined,
        playtimeMs: typeof o.playtimeMs === "number" && isFinite(o.playtimeMs) ? Math.max(0, Math.floor(o.playtimeMs)) : 0,
        leaguePotions: typeof o.leaguePotions === "number" && isFinite(o.leaguePotions) ? Math.max(0, Math.floor(o.leaguePotions)) : 0,
        ngplusUsed: o.ngplusUsed === true,
        // Mondes (jusqu'à 3 + bulle de rejeu) : un monde imbriqué (`nested`) n'a AUCUN sous-monde → récursion bornée à 1 niveau.
        activeWorld: !nested && (o.activeWorld === "ngplus" || o.activeWorld === "run3" || o.activeWorld === "replay") ? (o.activeWorld as "ngplus" | "run3" | "replay") : "live",
        ngplusWorld: nested ? null : parseNestedWorld(o.ngplusWorld),
        ngplusOldTeam: nested ? null : parseChampionTeam(o.ngplusOldTeam),
        run3World: nested ? null : parseNestedWorld(o.run3World),
        // REJEU (« run bis ») — bulle isolée + méta. Top-level uniquement (jamais imbriquée → pas de récursion).
        replayWorld: nested ? null : parseNestedWorld(o.replayWorld),
        replayRun: !nested && (o.replayRun === "run1" || o.replayRun === "run2" || o.replayRun === "run3") ? (o.replayRun as "run1" | "run2" | "run3") : null,
        replayReturn: !nested && (o.replayReturn === "ngplus" || o.replayReturn === "run3") ? (o.replayReturn as "ngplus" | "run3") : (!nested && o.activeWorld === "replay" ? "live" : null),
        run3Used: o.run3Used === true,
        // Marqueur run 2 « Maître battu, combat final en attente » : per-monde (vit dans le monde run 2). Parsé
        // à tous les niveaux ; false par défaut (anciennes saves + monde live/run3 qui ne l'utilisent pas).
        ngplusMaitreBeaten: o.ngplusMaitreBeaten === true,
        run3StarterBase: typeof o.run3StarterBase === "string" ? o.run3StarterBase : "",
        ngplusStarterBase: typeof o.ngplusStarterBase === "string" ? o.ngplusStarterBase : undefined,
        genieArcSeen: o.genieArcSeen === true ? true : undefined,
        geniePaid: Array.isArray(o.geniePaid) ? [...new Set((o.geniePaid as unknown[]).filter((v): v is string => typeof v === "string" && isGeniePaidMarker(v)))].slice(0, 120) : undefined,
        nemesisSeals: Array.isArray(o.nemesisSeals) ? [...new Set((o.nemesisSeals as unknown[]).filter(isNemesisSealMarker))].slice(0, 40) : undefined,
        genesisMode: o.genesisMode === true ? true : undefined,
        thief: parseThief(o.thief), // 🥷 Voleur : global au profil (haut niveau = source de vérité, recopié dans les mondes)
        // RUN 3 — ennemis vaincus (score). Parse défensif (façon chips) : ne garde que les entrées {key,level}
        // plausibles, dédup non nécessaire ici (addRun3Defeated dédup à l'écriture), borné à 64.
        run3Defeated: Array.isArray(o.run3Defeated)
            ? (o.run3Defeated as unknown[])
                .filter((e): e is { key: string; level: number } => !!e && typeof e === "object" && typeof (e as { key?: unknown }).key === "string" && typeof (e as { level?: unknown }).level === "number")
                .map((e) => ({ key: e.key, level: Math.max(0, Math.floor(e.level)) }))
                .slice(0, 64)
            : [],
        // RUN 3 — snapshots d'énergie par arène (score Survivant). Parse défensif : objet {clé: nombre≥0}, borné à 32.
        run3EnergyByArena: (o.run3EnergyByArena && typeof o.run3EnergyByArena === "object" && !Array.isArray(o.run3EnergyByArena))
            ? Object.fromEntries(Object.entries(o.run3EnergyByArena as Record<string, unknown>).filter(([, v]) => typeof v === "number" && isFinite(v)).map(([k, v]) => [k, Math.max(0, Math.floor(v as number))]).slice(0, 32))
            : {},
        caughtThisRun: Array.isArray(o.caughtThisRun) ? (o.caughtThisRun as unknown[]).filter((v): v is string => typeof v === "string").slice(0, 300) : [],
        seenThisRun: Array.isArray(o.seenThisRun) ? (o.seenThisRun as unknown[]).filter((v): v is string => typeof v === "string").slice(0, 400) : [],
        fichesUnlockedThisRun: Array.isArray(o.fichesUnlockedThisRun) ? (o.fichesUnlockedThisRun as unknown[]).filter((v): v is string => typeof v === "string").slice(0, 400) : [],
        fusionRoster: Array.isArray(o.fusionRoster)
            ? (o.fusionRoster as unknown[]).filter((v): v is { a: string; b: string } => !!v && typeof v === "object" && typeof (v as { a?: unknown }).a === "string" && typeof (v as { b?: unknown }).b === "string").map((v) => ({ a: v.a, b: v.b })).slice(0, 6)
            : [],
        fusionNames: o.fusionNames && typeof o.fusionNames === "object" && !Array.isArray(o.fusionNames)
            ? Object.fromEntries(Object.entries(o.fusionNames as Record<string, unknown>).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, (v as string).slice(0, 20)]))
            : undefined,
        fusionMoveOrders: o.fusionMoveOrders && typeof o.fusionMoveOrders === "object" && !Array.isArray(o.fusionMoveOrders)
            ? Object.fromEntries(Object.entries(o.fusionMoveOrders as Record<string, unknown>)
                .filter(([, v]) => Array.isArray(v))
                .map(([k, v]) => [k, (v as unknown[]).filter((m): m is string => typeof m === "string").slice(0, 4)] as const)
                .filter(([, v]) => v.length > 0))
            : undefined,
        fusionTypeChoices: o.fusionTypeChoices && typeof o.fusionTypeChoices === "object" && !Array.isArray(o.fusionTypeChoices)
            ? Object.fromEntries(Object.entries(o.fusionTypeChoices as Record<string, unknown>)
                .filter(([, v]) => !!v && typeof v === "object" && !Array.isArray(v))
                .map(([k, v]) => {
                    const o2 = v as { a?: unknown; b?: unknown; natural?: unknown }
                    const c: { a?: string; b?: string; natural?: boolean } = {}
                    if (typeof o2.a === "string") c.a = o2.a
                    if (typeof o2.b === "string") c.b = o2.b
                    if (o2.natural === true) c.natural = true // Lunasfer : types des parents plutôt que le type forcé
                    return [k, c] as const
                })
                .filter(([, c]) => c.a || c.b || c.natural))
            : undefined,
        fusionHistory: Array.isArray(o.fusionHistory)
            ? (o.fusionHistory as unknown[]).filter((v): v is { a: string; b: string } => !!v && typeof v === "object" && typeof (v as { a?: unknown }).a === "string" && typeof (v as { b?: unknown }).b === "string").map((v) => ({ a: v.a, b: v.b })).slice(-200) // garde les 200 PLUS RÉCENTES (cohérent avec recordFusionCreated/mergeWorlds)
            : [],
        // JOURNAL D'ÉNERGIE : optionnel/additif (vieilles saves = absent → undefined). Filtre les entrées cassées,
        //   tronque la source (anti-bloat) et le montant, garde les ENERGY_LOG_MAX PLUS RÉCENTES. Re-sanitize à CHAQUE
        //   lecture (client + serveur) → la taille ne peut pas dériver, même si une save injecte un log surdimensionné.
        energyLog: Array.isArray(o.energyLog)
            ? (o.energyLog as unknown[]).filter((v): v is { ts: number; source: string; amount: number } => !!v && typeof v === "object" && typeof (v as { ts?: unknown }).ts === "number" && isFinite((v as { ts: number }).ts) && typeof (v as { source?: unknown }).source === "string" && typeof (v as { amount?: unknown }).amount === "number" && isFinite((v as { amount: number }).amount)).map((v) => ({ ts: Math.floor(v.ts), source: String(v.source).slice(0, 24), amount: Math.trunc(v.amount) })).slice(-ENERGY_LOG_MAX)
            : undefined,
        // JOURNAL DES MESSAGES : optionnel/additif. Filtre les entrées cassées, tronque champs + lignes (anti-bloat),
        //   garde les MSG_LOG_MAX plus récents. Re-sanitize à chaque lecture (client+serveur) → taille bornée.
        messageLog: Array.isArray(o.messageLog)
            ? (o.messageLog as unknown[])
                .filter((v): v is { ts: number; npcId: string; name: string; lines: unknown[]; mapId?: unknown } => !!v && typeof v === "object" && typeof (v as { ts?: unknown }).ts === "number" && isFinite((v as { ts: number }).ts) && typeof (v as { npcId?: unknown }).npcId === "string" && typeof (v as { name?: unknown }).name === "string" && Array.isArray((v as { lines?: unknown }).lines))
                .map((v) => {
                    const lines = (v.lines as unknown[]).filter((l): l is string => typeof l === "string").map((l) => l.slice(0, 400)).slice(0, 12)
                    const e: { ts: number; npcId: string; name: string; lines: string[]; mapId?: string } = { ts: Math.floor(v.ts), npcId: String(v.npcId).slice(0, 40), name: String(v.name).slice(0, 40), lines }
                    if (typeof v.mapId === "string") e.mapId = v.mapId.slice(0, 40)
                    return e
                })
                .filter((e) => e.lines.length > 0)
                .slice(-MSG_LOG_MAX)
            : undefined,
        run3LavapetitSeen: o.run3LavapetitSeen === true,
        run3LavapetitCaught: o.run3LavapetitCaught === true,
        mimimoyReturned: o.mimimoyReturned === true,
        mimimoyAppearances: typeof o.mimimoyAppearances === "number" ? Math.max(0, Math.min(10, Math.floor(o.mimimoyAppearances))) : 0,
        shinyWish: (() => {
            const w = (o as { shinyWish?: unknown }).shinyWish as Record<string, unknown> | undefined
            if (!w || typeof w !== "object") return undefined
            const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0))
            const charges = n(w.charges)
            return charges > 0 ? { charges, day: typeof w.day === "string" ? w.day : "", target: n(w.target), pops: n(w.pops) } : undefined
        })(),
        dexWish: (() => {
            const w = (o as { dexWish?: unknown }).dexWish as Record<string, unknown> | undefined
            if (!w || typeof w !== "object") return undefined
            const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0))
            const charges = n(w.charges)
            // charges à 0 → vœu épuisé, on laisse tomber le bloc entier (comme shinyWish) : rien à traîner dans la save.
            const speciesId = typeof w.speciesId === "string" ? w.speciesId : ""
            // On garde le bloc tant qu'une ANNONCE est en attente, meme a 0 charge (la 7e annonce vide les charges).
            return charges > 0 || speciesId
                ? { charges, day: typeof w.day === "string" ? w.day : "", dex: n(w.dex), speciesId, level: n(w.level), pops: n(w.pops) }
                : undefined
        })(),
        galijahDaily: (() => {
            const g = (o as { galijahDaily?: unknown }).galijahDaily as Record<string, unknown> | undefined
            if (!g || typeof g !== "object" || typeof g.day !== "string") return undefined
            const target = Math.floor(Number(g.target)), pops = Math.floor(Number(g.pops) || 0)
            if (!Number.isFinite(target) || target < 1) return undefined // tirage invalide → on re-tirera (jamais de Galijah « gratuit » au pop 0)
            return { day: g.day.slice(0, 10), target: Math.min(50, target), pops: Math.max(0, pops), appeared: g.appeared === true }
        })(),
        shinyFrenzy: (() => {
            const w = (o as { shinyFrenzy?: unknown }).shinyFrenzy as Record<string, unknown> | undefined
            if (!w || typeof w !== "object") return undefined
            const until = Number(w.until) || 0, left = Math.max(0, Math.floor(Number(w.left) || 0))
            return until > 0 && left > 0 ? { until, left } : undefined // fête finie (0 capture) → on ne traîne rien
        })(),
        shopSurtax: parseShopSurtax((o as { shopSurtax?: unknown }).shopSurtax),
        evResetCharges: Math.max(0, Math.floor(Number((o as { evResetCharges?: unknown }).evResetCharges) || 0)) || undefined,
        ballLockRemaining: typeof o.ballLockRemaining === "number" ? Math.max(0, Math.min(100000, Math.floor(o.ballLockRemaining))) : 0,
        luxeOutcomeQueue: Array.isArray(o.luxeOutcomeQueue) ? (o.luxeOutcomeQueue as unknown[]).filter((v): v is string => v === "perfect" || v === "min" || v === "shiny_perfect").slice(0, 100) : [],
        bertieOutcomeQueue: Array.isArray(o.bertieOutcomeQueue) ? (o.bertieOutcomeQueue as unknown[]).filter((v): v is string => v === "good" || v === "bad").slice(0, 100) : [],
        forcedEncounter: typeof o.forcedEncounter === "string" ? o.forcedEncounter : undefined,
        // MULTI-PROFILS : profils inactifs portés OPAQUES (jamais imbriqués dans un monde `nested` → top-level only).
        //   Re-parsés seulement au moment de la bascule (switchProfile). Les blobs stockés n'ont PAS d'altProfiles (stripés au stash).
        altProfiles: !nested && Array.isArray(o.altProfiles) ? (o.altProfiles as YellowSave[]) : undefined,
        fusionLeagueCarry: typeof o.fusionLeagueCarry === "string" ? o.fusionLeagueCarry : undefined,
        curseAbundanceStart: typeof o.curseAbundanceStart === "number" ? o.curseAbundanceStart : undefined,       // vœu maudit Jacanon
        curseFreeItemsTaken: typeof o.curseFreeItemsTaken === "number" ? Math.max(0, Math.floor(o.curseFreeItemsTaken)) : undefined,
        curseFreeItemDate: typeof o.curseFreeItemDate === "string" ? o.curseFreeItemDate : undefined,
        potionBuysToday: typeof o.potionBuysToday === "number" ? Math.max(0, Math.floor(o.potionBuysToday)) : undefined,
        jcEnergyBuysToday: typeof o.jcEnergyBuysToday === "number" ? Math.max(0, Math.floor(o.jcEnergyBuysToday)) : undefined,
        casinoCapToday: typeof o.casinoCapToday === "number" ? Math.max(0, Math.floor(o.casinoCapToday)) : undefined,
        fusionLeagueDefeats: o.fusionLeagueDefeats && typeof o.fusionLeagueDefeats === "object" && !Array.isArray(o.fusionLeagueDefeats)
            ? Object.fromEntries(Object.entries(o.fusionLeagueDefeats as Record<string, unknown>).filter(([, v]) => typeof v === "number").map(([k, v]) => [k, Math.max(0, Math.floor(v as number))]))
            : undefined,
        grotteShopBuys: o.grotteShopBuys && typeof o.grotteShopBuys === "object" && !Array.isArray(o.grotteShopBuys)
            ? Object.fromEntries(Object.entries(o.grotteShopBuys as Record<string, unknown>).filter(([, v]) => typeof v === "number").map(([k, v]) => [k, Math.max(0, Math.floor(v as number))]))
            : undefined,
        chosenAvatar: typeof o.chosenAvatar === "string" ? o.chosenAvatar : undefined,
        clan: (o.clan === "air" || o.clan === "combat" || o.clan === "roche") ? o.clan : (o.clan === null ? null : undefined),
        clanDaemonUid: typeof o.clanDaemonUid === "string" ? o.clanDaemonUid : undefined,
        clanCtGiven: o.clanCtGiven === true ? true : undefined,
        clanTransGiven: o.clanTransGiven === true ? true : undefined,
        clanVisitDate: typeof o.clanVisitDate === "string" ? o.clanVisitDate : undefined,
        clanTrainByClan: o.clanTrainByClan && typeof o.clanTrainByClan === "object" && !Array.isArray(o.clanTrainByClan)
            ? Object.fromEntries(Object.entries(o.clanTrainByClan as Record<string, unknown>)
                .filter(([, v]) => Array.isArray(v))
                .map(([k, v]) => [k, (v as unknown[]).filter((n): n is number => typeof n === "number").map((n) => Math.max(0, Math.floor(n)))]))
            : undefined,
        craftedItems: sanitizeCraftedItems(o.craftedItems),
        craftsUsed: typeof o.craftsUsed === "number" ? Math.max(0, Math.floor(o.craftsUsed)) : undefined,
        craftReady: o.craftReady === true ? true : undefined,
        craftBronzeBeaten: o.craftBronzeBeaten === true ? true : undefined, // ARTISANE (Sartay, 18/11/2026) : plafond 12 global au profil
        megaInLigue: o.megaInLigue === true ? true : undefined,
        fusionLeagueTryDate: typeof o.fusionLeagueTryDate === "string" ? o.fusionLeagueTryDate : undefined,
        fusionChampionAvatar: o.fusionChampionAvatar && typeof o.fusionChampionAvatar === "object" && !Array.isArray(o.fusionChampionAvatar)
            ? Object.fromEntries(Object.entries(o.fusionChampionAvatar as Record<string, unknown>).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, (v as string).slice(0, 200)]))
            : undefined,
        fusionChampionRoster: o.fusionChampionRoster && typeof o.fusionChampionRoster === "object" && !Array.isArray(o.fusionChampionRoster)
            ? Object.fromEntries(Object.entries(o.fusionChampionRoster as Record<string, unknown>)
                .filter(([, v]) => Array.isArray(v))
                .map(([k, v]) => [k, (v as unknown[]).map(parseFrozenFusionParent).filter((m): m is MonInstance => m !== null).slice(0, 12)]))
            : undefined,
    }
}

/** Retire l'état runtime de combat (stages/volatiles) pour persister une instance propre. */
export function toMonInstance(m: MonInstance & { stages?: unknown; volatiles?: unknown }): MonInstance {
    return {
        uid: m.uid, speciesId: m.speciesId, nickname: m.nickname, level: m.level, exp: m.exp,
        ivs: { ...m.ivs }, currentHp: m.currentHp, status: m.status, statusCounter: m.statusCounter,
        moves: m.moves.map((mv) => ({ ...mv })), owned: m.owned,
        shiny: m.shiny ? true : undefined,
        shinyKoLeft: m.shinyKoLeft && m.shinyKoLeft > 0 ? m.shinyKoLeft : undefined, // shiny EPHEMERE : persiste a chaque fin de combat
        growthMult: m.growthMult && m.growthMult > 0 ? m.growthMult : undefined, // courbe d'XP forcée (cadeau « lent ») — persistée
        heldItem: m.heldItem,
        // (Sartay, 18/11/2026) PAS de signatureItem ici, volontairement : transitoire, le store le repose depuis le sac (I1).
        pendingMoves: m.pendingMoves && m.pendingMoves.length ? [...m.pendingMoves] : undefined,
        statPoints: m.statPoints && m.statPoints > 0 ? m.statPoints : undefined,
        allocated: m.allocated && Object.keys(m.allocated).length ? { ...m.allocated } : undefined,
        ev: m.ev && Object.keys(m.ev).length ? { ...m.ev } : undefined,
        evCandy: Math.max(0, Math.floor(Number(m.evCandy) || 0)) || undefined, // 🍬 doit traverser les DEUX serialiseurs, sinon le bonbon disparait en silence
        evCapBoost: m.evCapBoost ? true : undefined,
        evCurveV2: m.evCurveV2 ? true : undefined,
        pendingSaiyanLevels: m.pendingSaiyanLevels && m.pendingSaiyanLevels > 0 ? m.pendingSaiyanLevels : undefined,
        lastLevelUpAt: m.lastLevelUpAt,
        capturedLevel: m.capturedLevel,
        evoLockUntilLevel: m.evoLockUntilLevel, // BERTIE CROCHUE : verrou d'évolution — DOIT être ici (sinon strippé après combat)
        capturedAt: m.capturedAt,
        bestDmg: m.bestDmg && m.bestDmg > 0 ? m.bestDmg : undefined,
        bestDmgMove: m.bestDmgMove,
        originalTrainerId: m.originalTrainerId,
        currentOwnerId: m.currentOwnerId,
        traded: m.traded ? true : undefined,
        originalNickname: m.originalNickname,
        capturedMapId: m.capturedMapId,
        capturedQuotaReached: m.capturedQuotaReached ? true : undefined,
        disobedient: m.disobedient ? true : undefined, // VŒU MAUDIT (Jacanon) : persiste le refus d'obéir
        // Copiés aussi en fin de combat (28/10/2026) : sinon le verrou de la PÂTE DE LUXE (1×/Daemon) et les IV d'origine
        //   (Tiramisu) sautaient au premier combat du Daemon (oubli du 02/09) ; idem pour le verrou de l'étal.
        luxeUsed: m.luxeUsed ? true : undefined,
        luxeIvsBackup: m.luxeIvsBackup ? { ivs: { ...m.luxeIvsBackup.ivs }, ...(m.luxeIvsBackup.shiny ? { shiny: true } : {}) } : undefined,
        tradeState: m.tradeState === "listed" ? "listed" : undefined,
        tradeListingId: m.tradeState === "listed" ? m.tradeListingId : undefined,
    }
}
