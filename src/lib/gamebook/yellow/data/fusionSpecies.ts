// src/lib/gamebook/yellow/data/fusionSpecies.ts
//
// FUSION DE DAEMONS — « Autel de la Chimère » (Nexus Jaune). MODULE PUR : calcule le profil d'une fusion de 2
// Daemons (génétique dominant/récessif sur 5 stats — Spéciale UNIQUE incluse —, typage stat-fidèle, nom mot-valise).
// AUCUN store, AUCUNE écriture save, AUCUNE touche au moteur → 100 % testable et réutilisable. La construction du
// BattleMon éphémère + la salle + le PvP viennent brancher CE module.
//
// Règles FIGÉES (décisions Sartay, MAJ 04/08 : 3 dominantes / 2 récessives sur les 5 stats, Spéciale incluse) :
//   • Stats (5 : hp/atk/déf/vit/spc) : sur chaque parent, classer ses 5 stats → 3 hautes DOMINANTES (×0,6), 2 basses
//     RÉCESSIVES (×0,45). fusion[s] = poidsA·A[s] + poidsB·B[s] pour TOUTES les stats (Spéciale comprise). Dom+dom
//     = 120 % (peut DÉPASSER les parents), dom+réc = 105 %, réc+réc = 90 %. Départage déterministe (hp>atk>déf>vit>spc).
//   • Spéciale : UNE seule (offense = défense), soumise à la MÊME génétique 3/2 que les 4 autres (plus de split SpA/SpD).
//   • Niveau = max(parents). Les stats reçues sont les stats FINALES réelles (le module est agnostique base/finale).
//   • Types (RÈGLE Sartay) : UN type de CHAQUE parent = pour chaque parent, son type le plus fidèle à ses GROSSES
//     STATS (stat-représentative du type). JAMAIS 2 types d'un parent + 0 de l'autre. Si les deux parents pointent
//     vers le MÊME type (partagé), on garde ce type commun + le 2e type le plus stat-fidèle du couple (reste bi-type ;
//     le type partagé représente déjà les DEUX parents). Mono uniquement si aucun autre type dispo.
//   • Nom : 1re moitié du nom du 1er parent (dominant) + « - » + 2e moitié du 2e.

import { SPECIES, getSpecies, CANONICAL_NEMESIS, CANONIZED_CUSTOM_ALIAS } from "./species"
import { CRAFTED_SHINY_IDS } from "./craftedShinies"
import { getMove } from "./moves"
import type { PokeType, StatKey } from "../battle/types"
import type { PieceData } from "./artisane"

/** Un parent de fusion : stats FINALES (leveled) en usage réel — base en test. `types[0]` = type primaire. */
export interface FusionParent {
    name: string
    types: readonly PokeType[]
    /** (Sartay, 18/11/2026) Stats SANS AUCUNE pièce de l'Artisane : c'est la génétique (poids, type, attaques, parent rapide)
     *  qui les lit, et une pièce ne la touche jamais. La pièce voyage à part (`piece`), portée telle quelle par la fusion. */
    stats: Readonly<Record<StatKey, number>>
    level: number
    moves: readonly string[]   // ids des attaques ACTUELLES du parent (ordre = slots 1..4)
    heldItem?: string          // objet tenu (id) — le fusionné hérite de ceux de ses parents
    speciesId?: string         // id d'espèce — sert aux FUSIONS SPÉCIALES + synergies (panthères, mimimoy). Optionnel (repli : génétique normale).
    shiny?: boolean            // parent SHINY — si les DEUX parents sont shiny → génétique 0.8/0.6 + fusion dorée.
    /** ARTISANE (Sartay, 18/11/2026 — « fusion = comme sur le Daemon ») : la pièce EFFECTIVE et bornée du parent (lue sur son
     *  instance). Hors génétique : la fusion la PORTE (pourcentage entier, même précision, tirée à chaque tour, Esquive comprise). */
    piece?: PieceData
}

/** Bloc de stats du fusionné : 5 stats classiques (une SEULE Spéciale, comme tout Daemon — pas de split SpA/SpD). */
export interface FusionStats { hp: number; atk: number; def: number; spe: number; spc: number }

export interface FusionResult {
    name: string
    types: PokeType[]
    stats: FusionStats
    level: number
    moves: string[]            // 2 premières du parent rapide + 2 dernières du lent (dédup, complété à 4)
    /** Attaques TRANSMUTÉES dans le type forcé de la fusion (`moveId → type`). Vide hors fusion à type forcé. */
    moveTypes: Record<string, PokeType>
    heldItems: string[]        // 0, 1 ou 2 objets tenus hérités des parents (le fusionné peut en tenir DEUX)
    parents: [string, string]
}

/** CHOIX DE TYPE (égalités) : quand un parent a 2 types À ÉGALITÉ (même stat dominante représentative), le joueur peut
 *  décider lequel il apporte à la fusion. `a` = type imposé pour le parent TÊTE, `b` = pour le second. Optionnels. */
export interface FusionTypeChoice {
    a?: PokeType; b?: PokeType
    /** Fusion INÉDITE à type forcé OPTIONNEL (cf. SpecialFusion.forcedTypeOptional) : le joueur garde les types de ses parents. */
    natural?: boolean
}
/** Résolveur INJECTÉ (le store le branche au boot via setFusionTypeChoiceResolver) : (aId,bId) → choix de type mémorisé,
 *  ou undefined. Reste null par défaut (modules PURS/tests → aucun choix, comportement d'origine). Grâce à cette
 *  injection, TOUT appel à computeFusion (atelier, Ligue, Fusiodex, fiche, sprite, PvP) reflète le choix, sans toucher
 *  aux 20+ sites d'appel. */
let _typeChoiceResolver: ((aId: string, bId: string) => FusionTypeChoice | undefined) | null = null
export function setFusionTypeChoiceResolver(fn: ((aId: string, bId: string) => FusionTypeChoice | undefined) | null): void {
    _typeChoiceResolver = fn
}

/** Le parent « rapide » puis le « lent » (par vitesse ; égalité départagée par la spc la plus haute → intrinsèque,
 *  indépendant de l'ordre). Sert au MOVESET (2 premières du rapide + 2 dernières du lent). */
export function bySpeed(a: FusionParent, b: FusionParent): [FusionParent, FusionParent] {
    const aFast = a.stats.spe > b.stats.spe || (a.stats.spe === b.stats.spe && a.stats.spc >= b.stats.spc)
    return aFast ? [a, b] : [b, a]
}

// Les 5 stats soumises à la génétique dom/récessif — Spéciale INCLUSE dans le classement (choix Sartay 04/08).
const STATS5: readonly StatKey[] = ["hp", "atk", "def", "spe", "spc"]

// ═══════ FUSIONS SPÉCIALES & SYNERGIES (07/08) — génétique BOOSTÉE + types forcés ═══════
/** Poids (dominant, récessif) par TIER de génétique. normal = base ; boosted = paires/synergies ; shiny = 2 shiny ;
 *  shiny_synergy = 2 shiny ET paire synergique (JACKPOT rare → au-dessus de shiny seul). */
export type FusionWeightMode = "normal" | "boosted" | "shiny" | "shiny_synergy" | "all"
const WEIGHTS: Record<Exclude<FusionWeightMode, "all">, [number, number]> = {
    normal: [0.6, 0.45], boosted: [0.7, 0.5], shiny: [0.8, 0.6], shiny_synergy: [0.9, 0.7],
}
/** CLANS : fusionner DEUX membres d'un même clan = synergie boostée (0,7/0,5). `label` = annonce de découverte. */
const PANTHERE_IDS: ReadonlySet<string> = new Set(["florapanthe", "panthegel", "pyropanthe", "ombrapanthe", "aquapanthe", "voltapanthe"]) // 6 panthères évoluées (Panthéon-base exclu)
const GECKO_IDS: ReadonlySet<string> = new Set(["gekroc", "gekraise", "gekosmic", "geckebre", "geaucke"]) // lignée Gékroc (couteaux-suisses)
// CLANS DE NOUILLON (Sartay 26/10/2026 : « on crée des synergies pour les Pokémon des clans — la panda, l'oiseau et le lapin ») :
//   les 3 FORMES FINALES des lignées de la Chapelle (comme les Panthères : formes évoluées seulement). Un joueur n'ayant qu'UN
//   clan, fusionner deux clans = échanger avec un autre joueur.
const NOUILLON_IDS: ReadonlySet<string> = new Set(["pandapurna", "picassault", "lievrocogne"]) // la panda (Roche), l'oiseau (Air), le lapin (Combat)
const CLANS: readonly { key: string; label: string; ids: ReadonlySet<string> }[] = [
    { key: "panthere", label: "la synergie des Panthères", ids: PANTHERE_IDS },
    { key: "gecko", label: "la synergie des Geckos", ids: GECKO_IDS },
    { key: "nouillon", label: "la synergie des clans de Nouillon", ids: NOUILLON_IDS },
]
const MIMIMOY_ID = "mimimoy" // parent Mimimoy → TOUTES ses stats à 0,7 (révèle son potentiel aux croisements)
/** Clé de paire indépendante de l'ordre. */
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
/** NOMS SUR MESURE des paires de CLAN (Sartay 19/10/2026 : « faut les renommer sur mesure évidemment » — le mot-valise
 *  automatique donnait « Aquap-panthe » à trois paires). Un nom par paire, quel que soit l'ordre des parents. Pyrovolt,
 *  Gékaucké et Voltombre reprennent le nom que la Ligue leur donnait déjà (équipe ultime du Dieu Spaghetti ; équipe platine de l'ACE).
 *  Ce ne sont PAS des inédites : la clé du secret reste `clan:<clan>` (une seule fête par clan), seul le nom change. */
const CLAN_PAIR_NAMES: Record<string, string> = {
    // Panthères (15)
    [pairKey("florapanthe", "panthegel")]: "Taïganthe",
    [pairKey("florapanthe", "pyropanthe")]: "Flamboyanthe",
    [pairKey("florapanthe", "ombrapanthe")]: "Chrysanthère",
    [pairKey("florapanthe", "aquapanthe")]: "Nénufauve",
    [pairKey("florapanthe", "voltapanthe")]: "Éclaurier",
    [pairKey("panthegel", "pyropanthe")]: "Glaçardent",
    [pairKey("panthegel", "ombrapanthe")]: "Frissonce",
    [pairKey("panthegel", "aquapanthe")]: "Banquipard",
    [pairKey("panthegel", "voltapanthe")]: "Boréalynx",
    [pairKey("pyropanthe", "ombrapanthe")]: "Félifollet",
    [pairKey("pyropanthe", "aquapanthe")]: "Ébullion",
    [pairKey("pyropanthe", "voltapanthe")]: "Pyrovolt",
    [pairKey("ombrapanthe", "aquapanthe")]: "Achéronce",
    [pairKey("ombrapanthe", "voltapanthe")]: "Voltombre",
    [pairKey("aquapanthe", "voltapanthe")]: "Tempêtigre",
    // Geckos (10)
    [pairKey("gekroc", "gekraise")]: "Géksilex",
    [pairKey("gekroc", "gekosmic")]: "Géksynapse",
    [pairKey("gekroc", "geckebre")]: "Géfulgurite",
    [pairKey("gekroc", "geaucke")]: "Geauclair",
    [pairKey("gekraise", "gekosmic")]: "Gékmétéore",
    [pairKey("gekraise", "geckebre")]: "Géktison",
    [pairKey("gekraise", "geaucke")]: "Gékaucké",
    [pairKey("gekosmic", "geckebre")]: "Géclipse",
    [pairKey("gekosmic", "geaucke")]: "Geaumirage",
    [pairKey("geckebre", "geaucke")]: "Geaugouffre",
    // Clans de Nouillon (3) — noms posés le 26/10/2026, à renommer sur mesure si Sartay préfère
    [pairKey("pandapurna", "picassault")]: "Pandassault",
    [pairKey("pandapurna", "lievrocogne")]: "Pandacogne",
    [pairKey("picassault", "lievrocogne")]: "Lièvrassault",
}
/** Nom sur mesure d'une paire de clan (ordre indifférent), ou null hors clan. */
export function clanPairName(aId?: string, bId?: string): string | null {
    if (!aId || !bId) return null
    return CLAN_PAIR_NAMES[pairKey(aId, bId)] ?? null
}
/** NOMS SUR MESURE des DUOS de synergie (Sartay 19/10/2026 : « tu peux donner perso plus recherché pour toutes les fusions
 *  synergiques » — fini « Lévia-y D », « Mob-line »…). Mérotony reprend le nom de la Ligue (équipe ultime du Dieu Spaghetti) :
 *  une paire = un nom, un sprite. Karabouh et Impérafer n'y sont pas : leur nom OFFICIEL (registre + sprite dédié) prime. */
const DUO_PAIR_NAMES: Record<string, string> = {
    [pairKey("merorem", "tonytony")]: "Mérotony",
    [pairKey("leviathonn", "mobyd")]: "Mobyathan",
    [pairKey("mobyd", "orcaline")]: "Ivorque",
    [pairKey("tenebrir", "loupyre")]: "Ragnapyre",
    [pairKey("namizeus", "brookhante")]: "Yohorage",
    [pairKey("iorours", "druidours")]: "Iordruide", // 26/10/2026 : remplace Pandolmen (Kilipanda × Druidours, retiré — Kilipanda est un Daemon du clan de la Roche)
    [pairKey("pyrozly", "iorours")]: "Iorzly",       // 28/10/2026 (Sartay : « Pyrozly est un ours aussi ! ») : grizzly de feu × ourse polaire
    [pairKey("pyrozly", "druidours")]: "Pyrodruide", // 28/10/2026 : grizzly de feu × ours-druide
    [pairKey("morrow", "crocavern")]: "Morrocroc",  // 26/10/2026 : les deux Daemons qu'on n'obtient QUE par échange
}
/** Nom sur mesure d'une paire SYNERGIQUE nommée (paire de clan ou duo), ordre indifférent, ou null. */
export function synergyPairName(aId?: string, bId?: string): string | null {
    if (!aId || !bId) return null
    return CLAN_PAIR_NAMES[pairKey(aId, bId)] ?? DUO_PAIR_NAMES[pairKey(aId, bId)] ?? null
}
/** Paires de SYNERGIE précises (boost only, nom auto conservé) → label d'annonce de découverte. */
const SYNERGY_PAIRS: Record<string, string> = {
    [pairKey("merorem", "tonytony")]: "la synergie des piliers du casino",
    [pairKey("leviathonn", "mobyd")]: "la synergie des monstres marins",
    [pairKey("mobyd", "orcaline")]: "la synergie des monstres marins",
    [pairKey("tenebrir", "loupyre")]: "la synergie de la meute",
    [pairKey("karatame", "bouhbou")]: "la synergie des arts martiaux",   // 2 combattants (Combat × Combat/Spectre)
    [pairKey("namizeus", "brookhante")]: "la synergie des âmes errantes", // 2 spectres (Spectre/Élec × Spectre)
    [pairKey("iorours", "druidours")]: "la synergie des ursidés",          // ourse polaire × ours-druide (26/10/2026 ; remplace Kilipanda × Druidours)
    [pairKey("pyrozly", "iorours")]: "la synergie des ursidés",            // Pyrozly est un ours aussi (Sartay, 28/10/2026) : deux paires de plus,
    [pairKey("pyrozly", "druidours")]: "la synergie des ursidés",          //   la paire d'origine garde sa clé (cartes « Secrets » déjà découvertes)
    [pairKey("morrow", "crocavern")]: "la synergie des troqués",           // Morrow (échange du Roctaur, run 2) × Crocavern (Échangeur de la Grotte du Nexus) : jamais sauvages (26/10/2026)
    [pairKey("colosfer", "coccimperatrice")]: "la synergie de l'impératrice de fer", // starters du run 3 (19/10/2026) : le joueur recrée l'Impérafer officiel de KOGA, boosté — et KOGA aussi : le Conseil profite des synergies (décision Sartay 19/10).
}
/** `concept` = description PHYSIQUE injectée au générateur de sprite (Gemini) pour que le rendu colle au thème voulu. */
interface SpecialFusion {
    name: string
    forcedType?: PokeType
    concept?: string
    /** STAB GARANTI (fusions à TYPE FORCÉ). Le type est imposé, mais le moveset est dérivé des PARENTS — qui
     *  n'ont aucune attaque de ce type : sans ça la fusion n'a AUCUN STAB (les 4 étaient concernées). Cette
     *  attaque est injectée en slot 1 si le moveset naturel ne contient rien du type forcé. Vaut pour les
     *  fusions du JOUEUR comme pour celles des PNJ (computeFusion est la source unique). */
    stabMove?: string
    /** RECOLORATION. Attaques que la fusion lance dans SON type, quelle que soit leur puissance — y compris
     *  les STATUTS, que la transmutation laisse de côté (retyper un statut ne rapporte aucun STAB). Sert quand
     *  une attaque fait partie de l'identité de la chimère : la Vampigraine de Cendrecerf n'est pas une graine,
     *  c'est une braise noire qui s'enracine. Vaut pour les fusions du JOUEUR comme pour celles des PNJ. */
    recoloredMoves?: readonly string[]
    /** TRANSMUTATION TOTALE : TOUTES les attaques OFFENSIVES de la fusion prennent son type (STAB partout), et pas seulement
     *  la 1re de chaque parent. Les statuts ne bougent pas. Demande Sartay 19/10 pour Lunasfer (DRAGON) et Coccilune (GLACE). */
    transmuteAll?: boolean
    /** Type forcé OPTIONNEL : le JOUEUR peut garder les types de ses parents (choix `natural` mémorisé par recette, comme les
     *  égalités de type). La fusion garde son nom et son sprite, mais perd le type forcé, la transmutation et l'attaque STAB
     *  imposée. Lunasfer (Sartay, 28/10/2026 : « que le joueur puisse avoir le choix et que Lunasfer reste Fée/Métal »). */
    forcedTypeOptional?: boolean
}
/** Fusions INÉDITES nommées (nom curé + éventuel type MONO forcé + concept sprite). Toutes boostées (0,7/0,5). */
const SPECIAL_FUSION_PAIRS: Record<string, SpecialFusion> = {
    [pairKey("sylvapuce", "pyrokoss")]: { name: "Cendrecerf", forcedType: "TENEBRES", stabMove: "reflet_fatal", recoloredMoves: ["vampigraine"], concept: "un cerf sombre au corps de CHARBON noir craquelé, bois et sabots incandescents comme des braises, volutes de fumée âcre s'échappant de son pelage carbonisé" }, // plante × feu → charbon
    [pairKey("sylvapuce", "razmaree")]: { name: "Bourbicerf", forcedType: "SOL", stabMove: "sables_voraces", concept: "un cerf trapu fait de BOUE et d'argile terreuse dégoulinante, bois de racines et de vase séchée, sabots enfoncés dans la fange, coulures brunes" }, // plante × eau → boue
    [pairKey("pyrokoss", "razmaree")]: { name: "Vaporêve", forcedType: "SPECTRE", stabMove: "ball_ombre", concept: "un spectre vaporeux fait de NUAGE et de brume bouillonnante née de la rencontre du feu et de l'eau, silhouette fantomatique aux volutes de vapeur, yeux luisants dans la brume" }, // feu × eau → nuage
    [pairKey("crocavern", "alirocaillus")]: { name: "Crocaroc", concept: "un crocodile massif cuirassé de ROCHE, plaques rocheuses et ailes membraneuses repliées, gueule minérale hérissée de cristaux" }, // croisement des crocos (type calculé)
    [pairKey("rochison", "mouflorage")]: { name: "Aimouflon", forcedType: "METAL", stabMove: "tete_de_fer", concept: "une chèvre-bouquetin faite de MÉTAL aimanté, grandes cornes en fer magnétisé attirant des éclats métalliques en orbite, pelage de limaille grise, sabots d'acier" }, // roche × mouflon → chèvre de métal (aimant)
    [pairKey("crapotaure", "uzumaro")]: { name: "Gamabunta", concept: "un crapaud GIGANTESQUE bordeaux (rouge sombre) façon chef des crapauds, portant un pagne/haori de guerrier, fumant une longue pipe japonaise (kiseru), un immense sabre (katana) à la ceinture, posture massive et martiale" }, // les 2 grenouilles → crapaud-boss (type calculé)
    [pairKey("vipember", "necrocorbe")]: { name: "Orochitachi", concept: "une immense chimère CORBEAU-SERPENT façon Orochi : corbeau noir-violet aux vastes ailes ornées de plumes-joyaux rouges et vertes, longue queue-serpent écaillée se terminant par une TÊTE DE SERPENT, yeux rouges hypnotiques (façon sharingan), aura ténébreuse et maléfique" }, // vipère × corbeau (type calculé)
    [pairKey("karmaki", "enclumind")]: { name: "Karmind Z", concept: "un gorille-singe SUPER SAIYAN (cheveux dorés hérissés, visage et poings rouges, yeux rouges perçants), en méditation position du lotus, armure de PIERRE/ENCLUME grise sur le torse, flottant sur une tige-liane verte fleurie (plante), une lourde enclume suspendue, aura de karma psychique. Style Dragon Ball Z." }, // karma × enclume (type calculé)
    // ── STARTERS DU RUN 3 (décision Sartay, 19/10/2026) : comme le trio Cerfeuillu / Pyrokoss / Razmarée, chaque paire des
    //    trois finaux du triangle MÉTAL / FÉE / COMBAT-INSECTE accouche d'un TROISIÈME élément (type mono forcé, toutes ses attaques
    //    offensives transmutées dans ce type : `transmuteAll`).
    //    La 3e paire (Colosfer × Coccimpératrice) est DÉJÀ une fusion officielle — l'Impérafer de KOGA : elle reçoit une
    //    SYNERGIE (cf. SYNERGY_PAIRS) qui garde son identité, au lieu d'une inédite qui l'aurait re-typée.
    [pairKey("colosfer", "lunarque")]: { name: "Lunasfer", forcedType: "DRAGON", stabMove: "draco_charge", transmuteAll: true, forcedTypeOptional: true, concept: "un dragon colossal d'ACIER bleu nuit poli comme un miroir sous la lune, tête d'éléphant-dragon aux défenses d'ivoire métallique, corne de licorne en croissant de lune, écailles de fer gravées de croissants argentés, grandes ailes membraneuses nacrées, aura draconique violette" },
    [pairKey("lunarque", "coccimperatrice")]: { name: "Coccilune", forcedType: "GLACE", stabMove: "souffle_polaire", transmuteAll: true, concept: "une coccinelle-licorne chevalière aux élytres bleu nuit constellés, corne de GLACE en croissant de lune, gantelets de givre, traîne de flocons scintillants" },
}
/** Fusion INÉDITE pour cette paire d'IDS de parents (ordre indifférent), ou null. */
export function specialFusionForIds(aId?: string, bId?: string): SpecialFusion | null {
    if (!aId || !bId) return null
    return SPECIAL_FUSION_PAIRS[pairKey(aId, bId)] ?? null
}
/** Fusion INÉDITE nommée pour cette paire de parents (ordre indifférent), ou null. */
export function specialFusionFor(a: FusionParent, b: FusionParent): SpecialFusion | null {
    return specialFusionForIds(a.speciesId, b.speciesId)
}
/** Type forcé d'une fusion inédite dont le joueur peut se PASSER (forcedTypeOptional), ou null — pour l'atelier. */
export function optionalForcedType(aId?: string, bId?: string): PokeType | null {
    const s = specialFusionForIds(aId, bId)
    return s?.forcedTypeOptional && s.forcedType ? s.forcedType : null
}
/** CRÉATIONS DE JOUEUR (« starteurs perso », décision Sartay 19/10/2026) : les lignées canonisées du Créateur de Daemon —
 *  les CLÉS de CANONICAL_NEMESIS (ses VALEURS sont les NÉMÉSIS, les antagonistes : jamais comptées) — plus les 4 shiny
 *  craftés et leurs évolutions, plus tout Daemon custom (`custom_…`). Construit à la demande (espèces chargées). */
let _craftedIds: Set<string> | null = null
function craftedIds(): Set<string> {
    if (_craftedIds) return _craftedIds
    const out = new Set<string>(Object.keys(CANONICAL_NEMESIS).filter((id) => !id.startsWith("custom_")))
    for (const root of CRAFTED_SHINY_IDS) {
        let id: string | undefined = root
        for (let guard = 0; id && guard < 6; guard++) { out.add(id); id = getSpecies(id)?.evolution?.toId }
    }
    // Créations canonisées SANS némésis canonique (ex. Snatchacoolt de DaKumba, 27/10/2026) : leur stade FINAL est la
    //   valeur de CANONIZED_CUSTOM_ALIAS → on remonte toute la lignée (les némésis n'y figurent jamais).
    for (const fin of Object.values(CANONIZED_CUSTOM_ALIAS)) {
        let id: string | undefined = fin
        for (let guard = 0; id && guard < 6; guard++) { out.add(id); const cur: string = id; id = Object.values(SPECIES).find((s) => s.evolution?.toId === cur)?.id }
    }
    return (_craftedIds = out)
}
/** Daemon CRAFTÉ : une création de joueur (n'importe quel stade de sa lignée), jamais une némésis. Une par joueur arrivé au
 *  run 2 (19/10/2026 : 11 lignées — Gavillus de Mools/Sartay, Joeyrrant, Guizer, Shady, Possyl, Bidouzen, Phoéchaud,
 *  Dracominus, Stashex, Ewokid, Chadine ; + Snatchacoolt de DaKumba, canonisé le 27/10/2026). Les ids custom des créateurs comptent ; les NÉMÉSIS custom (`custom_nem…`, owner
 *  `nem_<id>`) jamais. */
export function isCraftedStarter(speciesId?: string): boolean {
    if (!speciesId) return false
    if (speciesId.startsWith("custom_")) return !speciesId.startsWith("custom_nem")
    return craftedIds().has(speciesId)
}
/** Vraie fusion AU STADE FINAL : espèce fusionnée possédée (dexNo ≥ 500 ou Ukognofy, hors custom) dont la lignée est
 *  ACHEVÉE (plus d'évolution). Même définition de « vraie fusion » que fusiodex.isTrueFusion (dupliquée pour éviter un
 *  import circulaire ; un test vérifie qu'elles concordent). */
export function isFinalTrueFusion(speciesId?: string): boolean {
    if (!speciesId || speciesId.startsWith("custom_")) return false
    const sp = getSpecies(speciesId)
    if (!(speciesId === "ukognofy" || (sp?.dexNo ?? 0) >= 500)) return false
    return !!sp && !sp.evolution
}
/** Génétique BOOSTÉE (0,7/0,5) ? = fusion inédite nommée OU 2 membres d'un même CLAN OU paire de synergie OU deux créations
 *  de joueur OU super-fusion de deux fusionnés au stade final. */
function isBoostedFusion(a: FusionParent, b: FusionParent): boolean {
    if (specialFusionFor(a, b)) return true
    if (!a.speciesId || !b.speciesId) return false
    const aId = a.speciesId, bId = b.speciesId
    if (CLANS.some((clan) => clan.ids.has(aId) && clan.ids.has(bId))) return true // 2 panthères, ou 2 geckos…
    if (isCraftedStarter(aId) && isCraftedStarter(bId)) return true // DEUX créations de joueur (Sartay 19/10/2026) — jamais les némésis
    if (isFinalTrueFusion(aId) && isFinalTrueFusion(bId)) return true // SUPER-FUSION de deux fusionnés au stade final (Sartay 19/10/2026)
    return !!SYNERGY_PAIRS[pairKey(aId, bId)]
}
/** La fusion est-elle DORÉE (2 parents shiny → tier max 0,8/0,6) ? */
export function isShinyFusion(a: FusionParent, b: FusionParent): boolean {
    return !!a.shiny && !!b.shiny
}

export interface FusionSynergy { key: string; label: string }
/** Identifie le « SECRET » de synergie d'une fusion (inédite nommée / clan / paire / mimimoy), ou null. Sert à la
 *  FÊTE COMMUNAUTAIRE de découverte (key = idempotence MONDIALE). Le SHINY est exclu (il a déjà sa propre fête). */
export function fusionSynergy(aId?: string, bId?: string): FusionSynergy | null {
    if (!aId || !bId) return null
    const sp = specialFusionForIds(aId, bId)
    if (sp) return { key: `special:${sp.name}`, label: sp.name }
    for (const c of CLANS) if (c.ids.has(aId) && c.ids.has(bId)) return { key: `clan:${c.key}`, label: c.label }
    const pk = pairKey(aId, bId)
    if (SYNERGY_PAIRS[pk]) return { key: `pair:${pk}`, label: SYNERGY_PAIRS[pk] }
    if (aId === MIMIMOY_ID || bId === MIMIMOY_ID) return { key: "mimimoy", label: "le potentiel caché de Mimimoy" }
    return null
}

/** RAISON du bonus de génétique d'une paire, pour l'AFFICHAGE (badge « bonus de synergie », poids des parents) : un secret
 *  (fusionSynergy) ou une RÈGLE (deux créations de joueur ; deux fusionnés au stade final). Les règles ne sont PAS des
 *  secrets : ni fête, ni carte sur la page Secrets. null = génétique normale. */
export function fusionBoost(aId?: string, bId?: string): FusionSynergy | null {
    const syn = fusionSynergy(aId, bId)
    if (syn) return syn
    if (!aId || !bId) return null
    if (isCraftedStarter(aId) && isCraftedStarter(bId)) return { key: "rule:createurs", label: "la synergie des créateurs" }
    if (isFinalTrueFusion(aId) && isFinalTrueFusion(bId)) return { key: "rule:chimeres", label: "la synergie des chimères" }
    return null
}

/** Clé de RÉVÉLATION d'une fusion (page « Secrets ») : celle de la fête (fusionSynergy), sauf pour un CLAN, où chaque PAIRE a
 *  sa propre carte (`clan:<clan>:<a|b>`). La fête et ses +200⚡ restent une seule fois par clan. null = pas un secret. */
export function fusionSecretRevealKey(aId?: string, bId?: string): string | null {
    const syn = fusionSynergy(aId, bId)
    if (!syn || !aId || !bId) return null
    return syn.key.startsWith("clan:") ? `${syn.key}:${pairKey(aId, bId)}` : syn.key
}

export type FusionSecretKind = "special" | "pair" | "clan" | "mimimoy"
export interface FusionSecretDef { key: string; kind: FusionSecretKind; label: string; pair?: [string, string]; members?: readonly string[] }
/** INVENTAIRE des « secrets » de fusion (clé = celle de fusionSynergy → celle de la fête de découverte) : inédites nommées,
 *  duos, clans, potentiel de Mimimoy. Sert à la page « Secrets » du Fusiodex (ombres → couleur une fois percés). */
export function fusionSecretCatalog(): FusionSecretDef[] {
    const out: FusionSecretDef[] = []
    for (const [pk, sp] of Object.entries(SPECIAL_FUSION_PAIRS)) out.push({ key: `special:${sp.name}`, kind: "special", label: sp.name, pair: pk.split("|") as [string, string] })
    for (const [pk, label] of Object.entries(SYNERGY_PAIRS)) out.push({ key: `pair:${pk}`, kind: "pair", label, pair: pk.split("|") as [string, string] })
    // CLANS : une carte par PAIRE de membres distincts (Sartay 19/10 : « quid des clans ? ») — la clé de la carte est la clé
    //   de RÉVÉLATION (fusionSecretRevealKey) ; la fête, elle, reste une seule fois par clan (clé `clan:<clan>`).
    for (const c of CLANS) {
        const ids = [...c.ids]
        for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
            const pk = pairKey(ids[i], ids[j])
            out.push({ key: `clan:${c.key}:${pk}`, kind: "clan", label: c.label, pair: pk.split("|") as [string, string], members: ids })
        }
    }
    out.push({ key: "mimimoy", kind: "mimimoy", label: "le potentiel caché de Mimimoy", members: [MIMIMOY_ID] })
    return out
}

/** Poids par stat pour un parent selon le `mode` : "all" (Mimimoy) = 0,7 partout ; sinon 3 plus HAUTES = hi,
 *  2 plus basses = lo (hi/lo selon le tier). Égalité départagée par l'ordre fixe hp>atk>déf>vit>spé (déterministe). */
export function fusionWeights(stats: Readonly<Record<StatKey, number>>, mode: FusionWeightMode = "normal"): Record<string, number> {
    if (mode === "all") { const w: Record<string, number> = {}; for (const k of STATS5) w[k] = 0.7; return w }
    const [hi, lo] = WEIGHTS[mode]
    const order = [...STATS5].sort((a, b) => stats[b] - stats[a] || STATS5.indexOf(a) - STATS5.indexOf(b))
    const w: Record<string, number> = {}
    order.forEach((k, i) => (w[k] = i < 3 ? hi : lo))
    return w
}

/** Génétique des 5 stats (Spéciale COMPRISE) : chaque stat du fusionné = poids_A × parentA + poids_B × parentB, où
 *  le poids vaut 0,6 si la stat est parmi les 3 plus hautes du parent, 0,45 sinon. Une stat dominante des DEUX côtés
 *  atteint 1,2 (peut dépasser les deux parents). Totalement INDÉPENDANT de l'ordre des parents (PvP déterministe). */
export function fuseStats(a: FusionParent, b: FusionParent): FusionStats {
    // Tier : 2 shiny + synergie (0,9/0,7 JACKPOT) > 2 shiny (0,8/0,6) > inédite/synergie (0,7/0,5) > normal (0,6/0,45).
    //   Mimimoy = 0,7 partout (par parent, via modeFor).
    const shiny = isShinyFusion(a, b), boosted = isBoostedFusion(a, b)
    const tier: FusionWeightMode = shiny && boosted ? "shiny_synergy" : shiny ? "shiny" : boosted ? "boosted" : "normal"
    const modeFor = (p: FusionParent): FusionWeightMode => (p.speciesId === MIMIMOY_ID ? "all" : tier)
    const wA = fusionWeights(a.stats, modeFor(a)), wB = fusionWeights(b.stats, modeFor(b))
    const s = (k: StatKey) => Math.round(wA[k] * a.stats[k] + wB[k] * b.stats[k])
    return { hp: s("hp"), atk: s("atk"), def: s("def"), spe: s("spe"), spc: s("spc") }
}

/** Moveset : 2 PREMIÈRES attaques du parent le plus RAPIDE + 2 DERNIÈRES du plus LENT. Dédup (pas de doublon) ;
 *  si le dédup laisse < 4 slots, on complète par les attaques restantes (rapide puis lent) jusqu'à 4 max. */
export function fuseMoves(a: FusionParent, b: FusionParent): string[] {
    const [fast, slow] = bySpeed(a, b)
    const out: string[] = []
    const add = (id: string) => { if (id && out.length < 4 && !out.includes(id)) out.push(id) }
    fast.moves.slice(0, 2).forEach(add)
    slow.moves.slice(-2).forEach(add)
    fast.moves.forEach(add); slow.moves.forEach(add) // complète si le dédup a laissé < 4
    return out
}

/** Objets tenus hérités : le fusionné porte les objets NON VIDES de ses parents (0, 1 ou 2 → il peut en tenir DEUX).
 *  ⚠️ L'APPLICATION de 2 objets en combat est une capacité moteur à ajouter (Inc.1+) — ici on ne fait que la liste. */
export function fuseHeldItems(a: FusionParent, b: FusionParent): string[] {
    return [a.heldItem, b.heldItem].filter((x): x is string => !!x)
}

/** ARTISANE (Sartay, 18/11/2026) — pièces PORTÉES par le fusionné : celle de A puis celle de B (0, 1 ou 2), copies neuves.
 *  Comme les objets tenus : 1re → signatureItem, 2e → signatureItem2. N'entrent JAMAIS dans la génétique (fuseStats,
 *  fuseTypes, fuseMoves lisent `stats`, sans pièce). computeFusion ne les lit pas : c'est buildFusion qui les pose. */
export function fusePieces(a: FusionParent, b: FusionParent): PieceData[] {
    return [a.piece, b.piece].filter((p): p is PieceData => !!p).map((p) => ({ ...p }))
}

/** Table stat-représentative par type = la stat où le type dépasse LE PLUS la moyenne globale du roster (le
 *  « caractère » du type). FIGÉE le 28/10/2026 : recalculée depuis SPECIES, elle basculait dès qu'une espèce entrait au dex
 *  ou changeait de stats (Plante, Normal, Fée et Dragon le 15/10, Fée le 26/10, Normal et Élec le 27/10 avec Snatchacoolt)
 *  et retypait en silence les fusions de tout le monde, Ligue de Fusion comprise. Valeurs d'AVANT le 27/10 (Sartay : « on
 *  remet évidemment les fusions de la ligue comme elles l'étaient avant ») : Abyssathonn, Thundèbre, Lunagron et Aquilathonn
 *  retrouvent leurs types. Ne plus la recalculer : computeTypeRepStat garde le calcul d'origine pour le diagnostic. */
const TYPE_REP_STAT: Record<string, StatKey> = {
    PLANTE: "spc", EAU: "def", FEU: "spe", NORMAL: "hp", VOL: "spe", ROCHE: "def", SOL: "def", COMBAT: "atk", ELEC: "spe",
    GLACE: "spc", INSECTE: "atk", PSY: "spc", METAL: "def", FEE: "spe", DRAGON: "spc", POISON: "spc", SPECTRE: "spe", TENEBRES: "hp",
}
export function typeRepStat(): Record<string, StatKey> {
    return TYPE_REP_STAT
}
/** Calcul d'origine de la table sur un roster (par défaut le dex actuel). Diagnostic seulement : le typage des fusions lit
 *  la table FIGÉE (typeRepStat). */
export function computeTypeRepStat(all: readonly { types: readonly PokeType[]; baseStats: Record<StatKey, number> }[] = Object.values(SPECIES)): Record<string, StatKey> {
    const keys: StatKey[] = ["hp", "atk", "def", "spe", "spc"]
    const global: Record<string, number> = {}
    for (const k of keys) global[k] = all.reduce((acc, m) => acc + m.baseStats[k], 0) / (all.length || 1)
    const rep: Record<string, StatKey> = {}
    for (const t of new Set(all.flatMap((m) => m.types))) {
        const mons = all.filter((m) => m.types.includes(t))
        let best: StatKey = "atk", bestRatio = -Infinity
        for (const k of keys) {
            const avg = mons.reduce((acc, m) => acc + m.baseStats[k], 0) / mons.length
            const ratio = global[k] > 0 ? avg / global[k] : 0
            if (ratio > bestRatio) { bestRatio = ratio; best = k }
        }
        rep[t] = best
    }
    return rep
}

/** Valeur du fusionné pour la stat représentative d'un type (spc = la Spéciale unique du fusionné). */
function repValue(type: PokeType, fused: FusionStats): number {
    const r = typeRepStat()[type] ?? "atk"
    return fused[r]
}

/** Type le plus fidèle aux GROSSES STATS d'un parent (repValue max sur ses propres types ; égalité → ordre du tableau
 *  reçu, SAUF si un `chosen` valide est fourni ET qu'il est LUI AUSSI au sommet → on respecte le choix du joueur.
 *  Le choix n'a d'effet QU'EN CAS D'ÉGALITÉ : un type strictement meilleur l'emporte toujours (règle Sartay). */
function bestType(types: readonly PokeType[], fused: FusionStats, chosen?: PokeType): PokeType {
    const arr = [...new Set(types)]
    if (arr.length === 0) return "NORMAL" // défensif : un parent a TOUJOURS ≥1 type (garanti par les données) → évite un undefined
    const best = arr.reduce((b, t) => (repValue(t, fused) > repValue(b, fused) ? t : b), arr[0])
    // ÉGALITÉ uniquement : le type choisi doit exister sur le parent ET égaler le meilleur repValue pour primer.
    if (chosen && arr.includes(chosen) && repValue(chosen, fused) === repValue(best, fused)) return chosen
    return best
}

/** Types d'un parent À ÉGALITÉ au sommet (même stat dominante représentative) → le joueur peut CHOISIR lequel le parent
 *  apporte. Renvoie [] si aucun choix ne se pose (1 seul type, ou un type strictement meilleur). Ordre = tableau reçu. */
export function tiedFusionTypes(parent: FusionParent): PokeType[] {
    const arr = [...new Set(parent.types)]
    if (arr.length < 2) return []
    let maxV = -Infinity
    for (const t of arr) maxV = Math.max(maxV, repValue(t, parent.stats))
    const tied = arr.filter((t) => repValue(t, parent.stats) === maxV)
    return tied.length >= 2 ? tied : []
}

/** Typage du fusionné (RÈGLE Sartay, CORRIGÉE 16/08) : CHAQUE parent amène le type le plus fidèle à SES PROPRES
 *  stats RÉELLES (pas celles du fusionné) → une même espèce peut amener un type DIFFÉRENT selon son build (ex. un
 *  Ténébrir gonflé en PV amène TÉNÈBRES ; gonflé en Spé, son autre type). JAMAIS 2 types d'un parent + 0 de l'autre.
 *  Si les DEUX parents pointent vers le MÊME type S (partagé), on garde S + le meilleur AUTRE type du couple (chaque
 *  type jugé sur les stats de SON parent ; reste bi-type ; mono seulement s'il n'existe aucun autre type). types[0] =
 *  type du parent TÊTE (a). SET indépendant de l'ordre des parents (départage des égalités par NOM de type →
 *  PvP/Fusiodex déterministes).
 *  ⚠️ L'ORDRE DES PARENTS N'EST PLUS COSMÉTIQUE (10/09) : la CT « Apothéose » (adaptiveStab) tape TOUJOURS dans
 *  types[0] → fusionner A+B ou B+A donne une Apothéose de type DIFFÉRENT (le SET, lui, ne bouge pas).
 *  Cf. resolveAdaptiveStab (battle/typeChart.ts). */
export function fuseTypes(a: FusionParent, b: FusionParent): PokeType[] {
    // CHOIX DE TYPE mémorisé (égalités seulement) : injecté par le store via le résolveur (undefined en test/pur).
    const choice = a.speciesId && b.speciesId ? _typeChoiceResolver?.(a.speciesId, b.speciesId) : undefined
    const aType = bestType(a.types, a.stats, choice?.a) // ← stats du PARENT A (plus du fusionné)
    const bType = bestType(b.types, b.stats, choice?.b) // ← stats du PARENT B
    if (aType !== bType) return [aType, bType]
    // Type partagé S : S + le meilleur AUTRE type du couple (chaque candidat jugé sur les stats de SON parent),
    //   égalités départagées par nom de type → SET stable et indépendant de l'ordre d'appel.
    const cand: { t: PokeType; v: number }[] = []
    for (const t of new Set(a.types)) if (t !== aType) cand.push({ t, v: repValue(t, a.stats) })
    for (const t of new Set(b.types)) if (t !== bType) cand.push({ t, v: repValue(t, b.stats) })
    if (!cand.length) return [aType]
    cand.sort((x, y) => (y.v - x.v) || (x.t < y.t ? -1 : 1))
    return [aType, cand[0].t]
}

/** Nom mot-valise : 1re moitié du 1er parent (dominant) + « - » + 2e moitié du 2e. Simple, déterministe, cosmétique. */
export function fusionName(a: FusionParent, b: FusionParent): string {
    const head = a.name.slice(0, Math.ceil(a.name.length / 2))
    const tail = b.name.slice(Math.floor(b.name.length / 2))
    return `${head}-${tail}`
}

/** Calcule le profil complet de la fusion de A (dominant/tête) et B. Pur. Applique les FUSIONS INÉDITES
 *  (nom curé + type MONO forcé) ; les stats intègrent déjà les tiers boostés (fuseStats). */
/** Garantit au moins UNE attaque du type de la fusion. Ne concerne que les fusions à TYPE FORCÉ munies d'un
 *  `stabMove` : leur type est imposé alors que leur moveset vient des parents, qui n'ont rien de ce type.
 *  L'attaque est posée en SLOT 1 (c'est la signature), les naturelles suivent, le tout tronqué à 4. */
export function withGuaranteedStab(moves: readonly string[], types: readonly PokeType[], stabMove?: string): string[] {
    if (!stabMove) return [...moves]
    if (moves.some((id) => { const t = getMove(id)?.type; return !!t && types.includes(t as PokeType) })) return [...moves]
    return [stabMove, ...moves.filter((m) => m !== stabMove)].slice(0, 4)
}

/** TRANSMUTATION (fusions à TYPE FORCÉ) : pour CHAQUE parent, la 1re attaque OFFENSIVE qu'il lègue au fusionné
 *  prend le type forcé. Idée Sartay 11/09 — la fusion convertit l'héritage de ses parents dans sa propre essence,
 *  au lieu de recevoir une attaque plaquée. Les STATUTS sont ignorés (les retyper ne donnerait aucun STAB), et une
 *  attaque déjà du bon type n'est pas recomptée. Renvoie {} hors fusion à type forcé. */
export function transmutedMoveTypes(a: FusionParent, b: FusionParent, moves: readonly string[], forced?: PokeType, all = false): Record<string, PokeType> {
    if (!forced) return {}
    const out: Record<string, PokeType> = {}
    if (all) { // TRANSMUTATION TOTALE (`transmuteAll`) : chaque attaque offensive qui n'est pas déjà du type forcé
        for (const m of moves) { const mv = getMove(m); if ((mv?.power ?? 0) > 0 && mv?.type !== forced) out[m] = forced }
        return out
    }
    for (const parent of bySpeed(a, b)) {
        const hit = moves.find((m) => (getMove(m)?.power ?? 0) > 0 && parent.moves.includes(m) && !out[m])
        if (hit) out[hit] = forced
    }
    return out
}

/** RECOLORATION : les attaques SIGNATURE d'une fusion reprennent son type, statuts compris (cf. recoloredMoves).
 *  Distinct de la transmutation, qui ne touche qu'aux attaques offensives héritées des parents. */
export function recoloredMoveTypes(moves: readonly string[], special?: { forcedType?: PokeType; recoloredMoves?: readonly string[] } | null): Record<string, PokeType> {
    const forced = special?.forcedType
    if (!forced || !special?.recoloredMoves?.length) return {}
    const out: Record<string, PokeType> = {}
    for (const m of special.recoloredMoves) if (moves.includes(m) && getMove(m)?.type !== forced) out[m] = forced
    return out
}

export function computeFusion(a: FusionParent, b: FusionParent): FusionResult {
    const stats = fuseStats(a, b)
    const special0 = specialFusionFor(a, b)
    // Type forcé OPTIONNEL (Lunasfer) et choix « types des parents » du joueur : même fusion, même nom, sans type imposé.
    const keepNatural = !!special0?.forcedTypeOptional && !!a.speciesId && !!b.speciesId && !!_typeChoiceResolver?.(a.speciesId, b.speciesId)?.natural
    const special = keepNatural && special0 ? { ...special0, forcedType: undefined, stabMove: undefined, transmuteAll: false, recoloredMoves: undefined } : special0
    const types = special?.forcedType ? [special.forcedType] : fuseTypes(a, b)
    const natural = fuseMoves(a, b)
    // La transmutation suffit à donner un STAB : on ne plaque `stabMove` QUE si elle n'a rien pu convertir
    //   (parent sans la moindre attaque offensive — possible pour une fusion tentée par un joueur).
    const moveTypes = { ...transmutedMoveTypes(a, b, natural, special?.forcedType, !!special?.transmuteAll), ...recoloredMoveTypes(natural, special) }
    const moves = Object.keys(moveTypes).length > 0 ? natural : withGuaranteedStab(natural, types, special?.stabMove)
    return {
        name: special?.name ?? synergyPairName(a.speciesId, b.speciesId) ?? fusionName(a, b), // inédite > paire synergique nommée (clan ou duo) > mot-valise
        types,
        stats,
        level: Math.max(a.level, b.level),
        moves,
        moveTypes,
        heldItems: fuseHeldItems(a, b),
        parents: [a.name, b.name],
    }
}

/** Applique un ORDRE PERSO d'attaques (stocké par le joueur) sur la liste NATURELLE d'une fusion : garde les attaques
 *  encore présentes dans l'ordre choisi, puis complète avec les nouvelles (si les parents ont changé de capacités).
 *  Sans ordre stocké → ordre naturel intact. Le résultat est TOUJOURS le même ENSEMBLE que `natural`, juste réordonné. */
export function reorderToStored(natural: readonly string[], stored?: readonly string[]): string[] {
    if (!stored || stored.length === 0) return [...natural]
    const kept = stored.filter((m) => natural.includes(m))
    const added = natural.filter((m) => !kept.includes(m))
    return [...kept, ...added]
}
