// src/lib/gamebook/yellow/data/artisane.ts
//
// L'ARTISANE — PNJ qui pop au hasard dans la Grotte du Nexus 1F. Elle CRAFTE un objet tenu SIGNATURE, lié à UN
// Daemon précis (son uid) : un boost de stat (+10 à +40 %) dont la PRÉCISION (chance que le boost s'applique)
// dépend du POTENTIEL GÉNÉTIQUE (Σ IV) du Daemon. PV = toujours 100 %. Shiny = 100 %.
//
// DÉCLENCHEMENT de la précision (Sartay) : jet PAR TOUR pour les stats (atk/def/spe/spc/eva) — l'objet « capricieux »
//   s'active ou non à chaque tour (jet sur le RNG SEEDÉ du combat → déterministe/PvP-safe). Les PV : PAR COMBAT et
//   TOUJOURS actifs (on ne fait pas fluctuer les PV max en plein tour) → +pct % de PV max appliqué à l'entrée en jeu.
//
// GATING : il faut avoir battu ≥1 Ligue (arène OU fusion) pour y accéder, et rebattre une Ligue entre deux crafts.
//   Plafond À VIE : 6 objets avant la victoire de la Ligue Fusion BRONZE, +6 après (12 au total).
// COÛT : niveau du Daemon × demande d'amélioration (%). Ex. niv 50, 20 % → 1000 JC.

import type { StatKey } from "../battle/types"
import { ivTotal } from "./ivConfig"

export const ARTISANE_NPC_ID = "y_artisane"
export const ARTISANE_MAP = "yellow_grotte_nexus"
export const ARTISANE_SPRITE = "/yellow/sprites/npc_artisane_gen3.png"

/** Spots walkable Grotte 1F (près de l'entrée 18,39). ⚠️ à vérifier en jeu (placement approximatif). */
export const ARTISANE_SPOTS: ReadonlyArray<readonly [number, number]> = [
    [18, 37], [19, 38], [17, 38], [20, 39], [18, 36], [16, 39],
]

/** Bornes de la demande d'amélioration (%). */
export const ARTISANE_MIN_PCT = 10
export const ARTISANE_MAX_PCT = 40

/** Stats craftables. NB : le jeu a un SEUL Spécial (spc) pour attaque ET défense spé → un seul objet « Spécial ».
 *  L'esquive (eva) n'est pas une base-stat : l'objet réduit la précision des attaques adverses (incomingAccMult). */
export type CraftStat = "hp" | "atk" | "def" | "spe" | "spc" | "eva"
export const CRAFT_STATS: CraftStat[] = ["hp", "atk", "def", "spe", "spc", "eva"]
export const CRAFT_STAT_LABEL: Record<CraftStat, string> = {
    hp: "PV", atk: "Attaque", def: "Défense", spe: "Vitesse", spc: "Spécial (att. & déf.)", eva: "Esquive",
}

/** Un objet SIGNATURE crafté, LIÉ à un Daemon précis (boundUid) — ne servira qu'à LUI. Vit dans le « sac »
 *  (craftedItems du save, per-monde car lié à des uid de ce run) ; au combat il est BAKÉ sur l'instance du mon
 *  (signatureItem) pour voyager en PvP. `equipped` = donné au Daemon (donc actif au combat). */
export interface CraftedItem {
    id: string               // ex. `sig_<index>_<uid6>` — déterministe (pas de RNG)
    name: string             // choisi dans CRAFT_ITEM_NAMES[stat]
    stat: CraftStat
    pct: number              // amélioration demandée (10–40 %)
    precision: number        // % de chance d'application (stats : jet PAR TOUR ; PV : 100 %, PAR COMBAT)
    boundUid: string         // uid du Daemon pour lequel il a été forgé
    boundName: string        // surnom/nom affiché au moment du craft
    boundSpeciesId: string   // espèce (pour l'icône dans le sac)
    equipped: boolean        // donné au Daemon (1 seul équipé par uid)
    /** (Sartay, 18/11/2026) Pièce REÇUE avec son Daemon (échange entre joueurs) : forgée par un autre dresseur, elle ne compte
     *  PAS dans le compteur à vie de celui-ci (cf. forgedPieceCount). Absent = pièce forgée ici (toutes les pièces d'avant). */
    traded?: boolean
}

/** Pools de noms d'objets par stat (~10 chacun). Un des noms est choisi de façon déterministe au craft. */
export const CRAFT_ITEM_NAMES: Record<CraftStat, string[]> = {
    hp: ["Ration de fer", "Festin royal", "Nectar vital", "Baie nourricière", "Gâteau d'endurance", "Miel revigorant", "Pain des cimes", "Bouillon ancestral", "Fruit de vie", "Élixir nourricier"],
    atk: ["Corne acérée", "Gantelets de force", "Serres tranchantes", "Croc de guerre", "Dard perforant", "Poing de fer", "Lame gravée", "Éperon d'assaut", "Mâchoire brute", "Griffe de combat"],
    def: ["Carapace renforcée", "Coquille d'acier", "Élytre blindé", "Plastron gravé", "Cuirasse ancestrale", "Écaille de titan", "Blindage runique", "Bouclier vivant", "Gangue de pierre", "Armure sylvestre"],
    spe: ["Sablier fugace", "Ailette du vent", "Ressort bondissant", "Plume véloce", "Semelle éclair", "Turbine légère", "Grelot du zéphyr", "Propulseur agile", "Bottes ailées", "Voile de célérité"],
    spc: ["Orbe psychique", "Prisme mystique", "Cristal résonnant", "Rune focalisante", "Talisman spectral", "Focus arcanique", "Sceau élémentaire", "Gemme concentrée", "Charme éthéré", "Cœur spirituel"],
    eva: ["Poussière d'ombre", "Chapeau réfléchissant", "Brume trompeuse", "Voile de mirage", "Leurre scintillant", "Cape de fumée", "Camouflage vif", "Écran de poudre", "Reflet fuyant", "Manteau de brume"],
}

/** Nom d'objet choisi de façon DÉTERMINISTE (seed = ex. hash de l'uid) → reproductible, pas de RNG non-seedé. */
export function craftItemName(stat: CraftStat, seed: number): string {
    const pool = CRAFT_ITEM_NAMES[stat]
    return pool[Math.abs(Math.floor(seed)) % pool.length]
}

/** Coût JC = niveau du Daemon × demande d'amélioration (%). Ex. niv 50, 20 % → 1000. */
export function craftCost(level: number, improvePct: number): number {
    return Math.max(1, Math.floor(Math.max(1, level)) * Math.floor(clampPct(improvePct)))
}

export function clampPct(pct: number): number {
    return Math.max(ARTISANE_MIN_PCT, Math.min(ARTISANE_MAX_PCT, Math.floor(pct)))
}

/** PRÉCISION de l'objet (% de chance que le boost s'applique) = potentiel génétique (Σ IV / 75). PV & shiny = 100 %.
 *  Plancher à 20 % pour ne jamais crafter un objet quasi-inutile. */
export function craftPrecision(stat: CraftStat, ivSum: number, shiny: boolean): number {
    if (stat === "hp" || shiny) return 100
    const iv = Math.max(0, Math.min(75, Math.floor(ivSum)))
    return Math.max(20, Math.round((iv / 75) * 100))
}

/** Plafond À VIE d'objets craftés : 6 avant la victoire de la Ligue Fusion BRONZE, 12 après (+6). */
export function craftLifetimeCap(fusionBronzeBeaten: boolean): number {
    return fusionBronzeBeaten ? 12 : 6
}

export const ARTISANE_LINES = [
    "*Une artisane aux doigts calleux t'observe, un établi portatif à ses côtés.*",
    "« Alors comme ça, tu veux une pièce FORGÉE SUR MESURE pour l'un des tiens ? »", // (Sartay, 18/11/2026) « pièce », plus « objet »
    "« Présente-moi un Daemon et dis-moi ce que tu veux renforcer. Attention : ma pièce ne servira qu'à LUI. »",
]
export const ARTISANE_LOCKED_LINE = "« Reviens quand tu auras remporté une Ligue — je ne forge que pour les vainqueurs. »"
export const ARTISANE_NEED_LEAGUE_LINE = "« Tu as déjà pris ta pièce. Va décrocher une nouvelle Ligue, et je rallumerai ma forge. »"
export const ARTISANE_CAP_LINE = "« J'ai forgé tout ce que je pouvais pour toi. Mes mains ont besoin de repos… définitivement. »"
/** (Sartay, 18/11/2026) Forge FERMÉE dans une bulle de rejeu : une pièce forgée là serait jetée à la sortie (jetons compris). */
export const ARTISANE_REPLAY_LINE = "« Pas pendant un rejeu : reviens dans ton vrai monde. »"

// ── TEXTES DE L'INTERFACE (Sartay, 18/11/2026 — « que toutes les pièces fonctionnent pour de vrai ») ───────────────────
// Ce que disent des pièces l'Artisane, la fiche du Daemon, l'Atelier de fusion, les aperçus, le combat et les confirmations de
// départ. Ici et pas dans les composants, pour qu'un test vérifie qu'aucun ne contient de mot interdit en mode fun
// (artisaneTexts.test.ts). On dit « pièce de l'Artisane » ou « pièce », jamais « objet signature » : ce nom reste aux objets
// tenus « signature » du catalogue de boutique.

/** Plafond 6/6 AVANT la Ligue de Fusion bronze : un 2e lot de six l'attend (« définitivement » = 12/12 seulement). */
export const ARTISANE_CAP_BRONZE_LINE = "« Reviens quand tu auras vaincu la Ligue de Fusion (palier bronze) : je pourrai t'en forger six de plus. »"
/** La réplique du plafond atteint : « six de plus » tant que la Ligue de Fusion bronze n'est pas vaincue, « définitivement » ensuite.
 *  (Sartay, 18/11/2026, relecture) `used` = compteur à vie : la réplique dit le VRAI reste après le bronze (12 − used, en toutes
 *  lettres) et « définitivement » dès 12/12, même bronze non vaincu. Un compteur d'avant le correctif peut dépasser 6 sans bronze
 *  (pièces des anciens mondes réunies) : « six de plus » y était faux. */
export function artisaneCapLine(fusionBronzeBeaten: boolean, used = 6): string {
    const left = craftLifetimeCap(true) - used
    if (fusionBronzeBeaten || left <= 0) return ARTISANE_CAP_LINE
    if (left >= 6) return ARTISANE_CAP_BRONZE_LINE
    const words = ["", "une", "deux", "trois", "quatre", "cinq"]
    return ARTISANE_CAP_BRONZE_LINE.replace("six de plus", `${words[left]} de plus`)
}
/** La précision d'une pièce suit son Daemon (cf. effectivePiece). */
export const ARTISANE_PRECISION_NOTE = "suit le potentiel de ton Daemon (shiny → 100 %), jamais moins que le jour de la forge"
/** Une fusion PORTE la pièce de chacun de ses parents (décision D1). */
export const ARTISANE_FUSION_NOTE = "En fusion, la pièce suit son Daemon : la chimère la porte avec le même effet et la même précision."
/** Esquive : règle du moteur (D4) — aucune esquive contre la frappe de Tunnel, Vol, Mitra-Poing, ni contre un coup sûr. */
export const ARTISANE_EVA_NOTE = "Sans effet contre Tunnel, Vol, Mitra-Poing et les attaques qui ne ratent jamais."
/** Départ du Daemon (D3). */
export const ARTISANE_TRADE_NOTE = "Si ton Daemon change de dresseur, sa pièce part avec lui. Le relâcher la détruit."
/** Devis d'une pièce PV : ses PV en plus sont donnés à la pose (store : hpAfterMaxChange). */
export function artisaneHpNote(pct: number): string {
    return `PV max +${pct} % — les PV en plus sont donnés tout de suite`
}
/** Devis / bouton Équiper : le Daemon porte déjà une autre pièce, qui sera rangée (jamais supprimée). */
export function pieceReplacedLine(pieceName: string): string {
    return `Il porte déjà « ${pieceName} » : elle sera rangée au sac.`
}
/** Devis / bouton Équiper : la règle « 1 seul objet par Daemon » rend son objet tenu au sac. */
export function heldItemReturnsLine(itemName: string): string {
    return `Son objet tenu (${itemName}) retournera au sac.`
}
/** Message de forge (après coup) : l'ancienne pièce a été rangée. */
export function pieceStoredLine(pieceName: string): string {
    return `« ${pieceName} » est rangée au sac.`
}
/** Message de forge (après coup) : l'objet tenu est retourné au sac. */
export function heldItemReturnedLine(itemName: string): string {
    return `Son objet tenu (${itemName}) est retourné au sac.`
}

/** Libellés COURTS des stats d'une pièce, pour une ligne (« Spécial +40 % »). */
export const PIECE_STAT_SHORT: Record<CraftStat, string> = {
    hp: "PV", atk: "Attaque", def: "Défense", spe: "Vitesse", spc: "Spécial", eva: "Esquive",
}
/** L'effet d'une pièce en clair : « Spécial +40 % à chaque tour (précision 100 %) » ; pièce PV : « PV max +20 %, toujours actifs ». */
export function pieceEffectText(p: PieceData): string {
    if (p.stat === "hp") return `PV max +${p.pct} %, toujours actifs`
    return `${PIECE_STAT_SHORT[p.stat]} +${p.pct} % à chaque tour (précision ${p.precision} %)`
}
/** Atelier de fusion et aperçus : une pièce d'un parent, PORTÉE par la fusion.
 *  Ex. « ⚒️ Orbe psychique (Ténèbrir) : Spécial +40 % à chaque tour (précision 100 %) ». */
export function fusionPieceLine(p: PieceData, pieceName: string | null | undefined, parentName: string): string {
    return `⚒️ ${pieceName?.trim() || "Pièce de l'Artisane"} (${parentName}) : ${pieceEffectText(p)}`
}
/** Fiche d'un fusionné : une pièce qu'il porte (le nom du parent n'y est pas connu). */
export function carriedPieceLine(p: PieceData): string {
    return `⚒️ Pièce de l'Artisane : ${pieceEffectText(p)}`
}
/** Fiche du Daemon, pièce PV : le PV max affiché la contient déjà. */
export const PIECE_HP_SHEET_NOTE = "PV max, pièce comprise"
/** Fiche du Daemon : ce que fait la pièce sur SA stat. `base` = la stat affichée (pièce éteinte), `boosted` = la même quand la
 *  pièce s'active (fullStats avec le drapeau allumé). Ex. « ⚒️ Attaque 48 → 67 quand la pièce s'active (précision 60 %) ». */
export function pieceSheetLine(p: PieceData, base: number, boosted: number): string {
    if (p.stat === "hp") return `⚒️ ${PIECE_HP_SHEET_NOTE} (+${p.pct} %)`
    if (p.stat === "eva") return `⚒️ Esquive : précision adverse −${p.pct} % quand la pièce s'active (précision ${p.precision} %). ${ARTISANE_EVA_NOTE}`
    return `⚒️ ${PIECE_STAT_SHORT[p.stat]} ${base} → ${boosted} quand la pièce s'active (précision ${p.precision} %)`
}
/** Combat : infobulle de l'icône ⚒️ allumée à côté du nom (pièce active CE tour). */
export const PIECE_ACTIVE_TITLE = "Pièce de l'Artisane active ce tour"
/** Combat : la pièce 1 ou 2 de ce Daemon s'est-elle activée CE tour (drapeaux sigActive / sigActive2 posés par le moteur) ?
 *  Jamais pour une pièce PV (toujours active, sans tirage, donc sans icône), ni sans pièce. Lecture seule de l'état. */
export function pieceActiveThisTurn(m: {
    signatureItem?: { stat: string } | null; signatureItem2?: { stat: string } | null; sigActive?: boolean; sigActive2?: boolean
}): boolean {
    const on = (p: { stat: string } | null | undefined, flag: boolean | undefined) => flag === true && !!p && p.stat !== "hp"
    return on(m.signatureItem, m.sigActive) || on(m.signatureItem2, m.sigActive2)
}

/** Confirmation : relâcher un porteur détruit sa pièce (D3). */
export function pieceDestroyedLine(pieceName: string): string {
    return `Sa pièce de l'Artisane (${pieceName}) sera détruite.`
}
/** Confirmation : mettre en vente / proposer à l'échange un porteur — la pièce le suit (D3). */
export function pieceLeavesLine(pieceName: string): string {
    return `Sa pièce de l'Artisane (${pieceName}) partira avec lui.`
}
/** Confirmation : troc de PNJ — la pièce est perdue (D3). */
export function pieceLostLine(pieceName: string): string {
    return `Sa pièce de l'Artisane (${pieceName}) sera perdue.`
}
/** Échange au casino : le Daemon d'en face arrive avec sa pièce. */
export function pieceArrivesLine(pieceName: string): string {
    return `⚒️ avec sa pièce de l'Artisane (${pieceName})`
}
/** Offre d'un troc de PNJ (dialogue Ⓐ/Ⓑ) : si le Daemon cédé porte une pièce, l'avertissement s'insère juste AVANT la
 *  dernière réplique (la question « Ⓐ ÉCHANGER · Ⓑ renoncer » reste la dernière). Sans pièce : le MÊME tableau, inchangé. */
export function pnjTradeOfferLines(lines: string[], piece: { name: string } | null | undefined): string[] {
    if (!piece) return lines
    const out = [...lines]
    out.splice(Math.max(0, out.length - 1), 0, `⚠️ ${pieceLostLine(piece.name)}`)
    return out
}

// ── GUÉRISON de l'état forgé (18/10/2026, cas Jacanon) ──────────────────────────────────────────────────────────
// L'id d'une pièce était `sig_<craftsUsed>_<6 car. d'uid>` : quand le compteur était perdu (n = 0 à chaque forge) ou
// que deux Daemons partageaient un préfixe d'uid (deux Ténèbrir « rpl2-1-… »), deux pièces avaient le MÊME id →
// (dés)équiper par id touchait la mauvaise pièce et rendait au sac l'objet tenu du MAUVAIS Daemon (d'où un porteur
// de pièce qui gardait son Grelot Coque). Helpers purs, testables, appelés à l'hydratation (idempotents).

/** Dédoublonne les ids : le 1er garde le sien, les suivants deviennent `<id>_2`, `<id>_3`… Ordre conservé. */
export function dedupeCraftedItemIds(items: readonly CraftedItem[]): CraftedItem[] {
    const taken = new Set<string>(); const out: CraftedItem[] = []
    for (const c of items) {
        let id = c.id, k = 2
        while (taken.has(id)) id = `${c.id}_${k++}`
        taken.add(id); out.push(id === c.id ? c : { ...c, id })
    }
    return out
}

/** Id d'une NOUVELLE pièce, garanti unique parmi les pièces existantes (suffixe _2, _3… si besoin). */
export function uniqueCraftedItemId(base: string, existing: readonly CraftedItem[]): string {
    const taken = new Set(existing.map((c) => c.id)); let id = base, k = 2
    while (taken.has(id)) id = `${base}_${k++}`
    return id
}

/** Compteur À VIE de forges : jamais inférieur au nombre de pièces réellement forgées dans ce monde (un compteur
 *  perdu rendait le verrou « rebattre une Ligue » et le plafond à vie inopérants).
 *  (Sartay, 18/11/2026) Une pièce REÇUE par échange (traded) n'a pas été forgée ici : elle ne compte pas. */
export function craftsUsedFloor(craftsUsed: number | undefined, items: readonly CraftedItem[]): number {
    return Math.max(craftsUsed ?? 0, forgedPieceCount(items))
}

/** Nombre de pièces FORGÉES par ce joueur dans un sac : toutes, sauf celles reçues avec un Daemon échangé (Sartay, 18/11/2026). */
export function forgedPieceCount(items: readonly CraftedItem[] | null | undefined): number {
    let n = 0
    for (const c of items ?? []) if (!c?.traded) n++
    return n
}

// ── PIÈCE EFFECTIVE ET BORNÉE (Sartay, 18/11/2026 — « que toutes les pièces fonctionnent pour de vrai ») ─────────────
// Ce que le COMBAT lit d'une pièce : sa stat, son amélioration et sa précision — la forme de `MonInstance.signatureItem`
// (et de `signatureItem2`, la 2e pièce qu'une fusion porte quand ses deux parents en ont une). Helpers PURS, appelés partout
// où une pièce entre en jeu : dérivation depuis le sac, relecture de save, début d'un PvP (les deux équipes), copies reçues
// du serveur. Le moteur ne borne rien lui-même : il lit la pièce telle qu'on la lui donne.

/** Une pièce telle que le combat la lit. */
export type PieceData = { stat: CraftStat; pct: number; precision: number }

/** Bornes de la PRÉCISION d'une pièce (%) : le plancher de la forge (cf. craftPrecision) → 100. Une pièce PV est à 100. */
export const ARTISANE_MIN_PRECISION = 20
export const ARTISANE_MAX_PRECISION = 100

/** Précision entière bornée [20, 100]. */
export function clampPrecision(precision: number): number {
    return Math.max(ARTISANE_MIN_PRECISION, Math.min(ARTISANE_MAX_PRECISION, Math.floor(precision)))
}

/** Nombre lu dans une donnée non fiable (save, réseau, serveur) : non-nombre ou NaN → repli ; ±Infinity passe (borné ensuite). */
function pieceNumber(v: unknown, fallback: number): number {
    return typeof v === "number" && !Number.isNaN(v) ? v : fallback
}

/** Pièce VALIDE, ou rien : stat parmi les six (stat inconnue → pièce ignorée), pct entier dans [10, 40], précision entière
 *  dans [20, 100], pièce PV à 100 %. Toute valeur hors bornes est RAMENÉE dans les bornes ; une valeur illisible prend le
 *  repli historique de la save (pct → 10, précision → 100). Renvoie toujours un objet NEUF (jamais la référence reçue). */
export function sanitizePiece(raw: unknown): PieceData | undefined {
    if (!raw || typeof raw !== "object") return undefined
    const o = raw as Record<string, unknown>
    if (typeof o.stat !== "string" || !CRAFT_STATS.includes(o.stat as CraftStat)) return undefined
    const stat = o.stat as CraftStat
    return {
        stat,
        pct: clampPct(pieceNumber(o.pct, ARTISANE_MIN_PCT)),
        precision: stat === "hp" ? ARTISANE_MAX_PRECISION : clampPrecision(pieceNumber(o.precision, ARTISANE_MAX_PRECISION)),
    }
}

/** Pièce EFFECTIVE d'une pièce du sac sur SON Daemon : bornée comme sanitizePiece, et dont la PRÉCISION SUIT LE DAEMON =
 *  max(précision forgée, craftPrecision(stat, Σ IV actuels, shiny actuel)) — un Daemon devenu shiny passe à 100 %, une
 *  Pâte de Luxe réussie la relève, et la pièce n'est JAMAIS moins précise que le jour de la forge. Pièce PV : 100 %. */
export function effectivePiece(
    item: Pick<CraftedItem, "stat" | "pct" | "precision">,
    mon: { ivs?: Record<StatKey, number> | null; shiny?: boolean | null },
): PieceData {
    const stat = item.stat
    const pct = clampPct(pieceNumber(item.pct, ARTISANE_MIN_PCT))
    if (stat === "hp") return { stat, pct, precision: ARTISANE_MAX_PRECISION }
    const forged = pieceNumber(item.precision, ARTISANE_MAX_PRECISION)
    const live = craftPrecision(stat, mon.ivs ? ivTotal(mon.ivs) : 0, mon.shiny === true) // NaN si IV illisibles → ignorée
    return { stat, pct, precision: clampPrecision(Number.isNaN(live) ? forged : Math.max(forged, live)) }
}

/** PIÈCE PORTÉE d'après un sac lu HORS DU STORE (Sartay, 18/11/2026) — reflets des duels : la route registry lit la save d'un
 *  autre joueur, où la pièce n'est jamais sur l'instance (parseMon l'ignore). Même règle que l'hydratation : la DERNIÈRE pièce
 *  équipée liée à l'uid du Daemon (une pièce illisible ou de stat inconnue est ignorée), en valeurs EFFECTIVES et BORNÉES
 *  (effectivePiece). Rien si le Daemon n'en porte pas. */
export function equippedPieceOf(
    items: readonly CraftedItem[] | null | undefined,
    mon: { uid: string; ivs?: Record<StatKey, number> | null; shiny?: boolean | null },
): PieceData | undefined {
    let eq: CraftedItem | undefined
    for (const c of items ?? []) if (c && c.equipped === true && c.boundUid === mon.uid && sanitizePiece(c)) eq = c
    return eq ? effectivePiece(eq, mon) : undefined
}

// ── LA PIÈCE PART AVEC SON DAEMON (décision D3 de Sartay, 18/11/2026) ─────────────────────────────────────────────────
// Échange direct au casino et Grand Marchand (étal, recherches) : la charge utile qui transporte le Daemon transporte AUSSI
// sa pièce, sous une forme EXPLICITE et BORNÉE (`piece` : nom, stat, %, précision forgée). Un `signatureItem` présent dans le
// JSON d'un Daemon n'est JAMAIS cru : il est retiré à l'envoi comme à la réception. Le receveur range une pièce NEUVE dans SON
// sac (le sac reste la seule source de vérité), liée au Daemon reçu et équipée, marquée `traded` (elle ne compte pas dans son
// compteur à vie). Le donneur la perd au moment où le Daemon part (store). Helpers PURS, partagés client / serveur.

/** Une pièce qui VOYAGE avec son Daemon : ce que le combat lit, plus son nom. */
export type TradePiece = PieceData & { name: string }

/** Clé sous laquelle le Grand Marchand range la pièce DANS le JSON du Daemon déposé ou proposé (pas de colonne en plus). */
export const TRADE_PIECE_KEY = "artisanePiece"
const TRADE_PIECE_NAME_MAX = 40

/** Pièce de transport VALIDE, ou rien : bornée comme sanitizePiece (stat inconnue → rien) ; nom = texte rogné à 40 caractères,
 *  sinon un nom du catalogue de sa stat. Toujours un objet NEUF. */
export function sanitizeTradePiece(raw: unknown): TradePiece | undefined {
    const p = sanitizePiece(raw)
    if (!p) return undefined
    const n = (raw as { name?: unknown }).name
    const name = typeof n === "string" && n.trim() ? n.trim().slice(0, TRADE_PIECE_NAME_MAX) : craftItemName(p.stat, 0)
    return { name, ...p }
}

/** La pièce ÉQUIPÉE liée à cet uid dans un sac, ou rien. Même règle que l'hydratation et la normalisation du store : la
 *  DERNIÈRE pièce équipée l'emporte ; une pièce illisible ou de stat inconnue est ignorée. */
export function equippedCraftedItemOf(items: readonly CraftedItem[] | null | undefined, uid: string): CraftedItem | undefined {
    let eq: CraftedItem | undefined
    for (const c of items ?? []) if (c && c.equipped === true && c.boundUid === uid && sanitizePiece(c)) eq = c
    return eq
}

const PIECE_FIELDS = ["signatureItem", "signatureItem2", "sigActive", "sigActive2", TRADE_PIECE_KEY] as const

/** Le Daemon SANS aucun champ de pièce (signatureItem, signatureItem2, drapeaux de combat, pièce de transport) : ce qui vient
 *  d'un autre joueur n'est jamais cru. Même objet si rien à retirer. */
export function withoutPieceFields<T extends object>(mon: T): T {
    if (!PIECE_FIELDS.some((k) => k in mon)) return mon
    const out: Record<string, unknown> = { ...(mon as Record<string, unknown>) }
    for (const k of PIECE_FIELDS) delete out[k]
    return out as T
}

/** Charge utile d'un Daemon qui PART (offre d'échange, dépôt sur l'étal, proposition) : le Daemon sans champ de pièce, et sa
 *  pièce équipée du sac `items` (valeurs FORGÉES, bornées : le receveur la refait suivre son Daemon) s'il en porte une. */
export function tradePayload<T extends { uid: string }>(mon: T, items: readonly CraftedItem[] | null | undefined): { mon: T; piece?: TradePiece } {
    const piece = sanitizeTradePiece(equippedCraftedItemOf(items, mon.uid))
    return piece ? { mon: withoutPieceFields(mon), piece } : { mon: withoutPieceFields(mon) }
}

/** SERVEUR (Grand Marchand) : le JSON du Daemon tel qu'il est gardé et livré = le Daemon sans champ de pièce, plus sa pièce
 *  BORNÉE sous TRADE_PIECE_KEY (rien si la pièce reçue est absente ou invalide). */
export function packTradedMon<T extends object>(mon: T, piece: unknown): T {
    const clean = withoutPieceFields(mon)
    const p = sanitizeTradePiece(piece)
    return p ? ({ ...clean, [TRADE_PIECE_KEY]: p } as T) : clean
}

/** RÉCEPTION d'une livraison du Grand Marchand : le Daemon sans champ de pièce, et la pièce de transport bornée qu'il
 *  apporte (rien pour un dépôt d'avant le 18/11/2026 : son éventuel signatureItem n'est pas cru). */
export function unpackTradedMon<T extends object>(raw: T): { mon: T; piece?: TradePiece } {
    const piece = sanitizeTradePiece((raw as Record<string, unknown>)[TRADE_PIECE_KEY])
    return piece ? { mon: withoutPieceFields(raw), piece } : { mon: withoutPieceFields(raw) }
}
