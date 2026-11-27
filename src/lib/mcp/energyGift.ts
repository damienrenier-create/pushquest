// src/lib/mcp/energyGift.ts
//
// 🔌 CONNECTEUR CLAUDE — « offre N ⚡ à tel joueur » : la DÉCISION, sans base de données. Ce sont exactement les
// vérifications faites à la main pour les dons à Kingme (07/11, 17/11) et à Zyran (27/11), sur le canal hors-save
// FrontierProfile.energyGrantPending (+ energyGrantNote), crédité UNE fois au prochain chargement du joueur.
//
// Module PUR : testé dans energyGift.test.ts. L'écriture (CAS) vit dans tools.ts.

import { GIFT_NOTE_MAX_LINES } from "@/lib/gamebook/yellow/data/energyGiftNote"
import { genieGrantMarker } from "@/lib/gamebook/yellow/data/genieLamp"

/** Plafond d'un don par appel : une faute de frappe (500 000 au lieu de 50 000) ne passe pas. */
export const MAX_GIFT = 100_000
/** Une réplique trop longue déborde de la boîte de dialogue du Dieu Spaghetti. */
export const MAX_NOTE_LINE = 240
/** Run 2 encore abandonnable : même seuil que NGPLUS_ABANDON_LIMIT (store/saveManager.ts). Keep in sync. */
export const NGPLUS_ABANDON_LIMIT = 15
/** Un compte fun ne lit jamais de mot de muscu (même liste que data/funWording.test.ts). Keep in sync. */
export const NOT_FOR_FUN = /pompe|squat|quota|séance|sueur|transpir|workout|vraie vie|encod|(?<!\p{L})reps?(?!\p{L})/iu

/** Ce qu'il faut savoir de la sauvegarde du Nexus Jaune (lu par tools.ts dans GamebookProgress.flags). */
export type SaveFacts = {
    hasSave: boolean
    activeWorld: string // live | ngplus | run3 | replay
    ngplusBattles: number // combats du run 2 (monde actif ngplus)
    energy: number | null
    cap: number | null
    grantMarkers: string[] // toutes les empreintes « genie_grant_N » trouvées dans la sauvegarde, tous mondes et profils
}

export type GiftInput = {
    nickname: string
    isGuest: boolean // compte fun
    amount: unknown
    note?: unknown // texte libre, une réplique par ligne ; absent = mot par défaut
    pending: number // energyGrantPending actuel
    pendingNote: string | null // energyGrantNote actuel (un mot encore non lu)
    save: SaveFacts
}

export type GiftPlan =
    | { ok: true; amount: number; newPending: number; newNote: string; warnings: string[] }
    | { ok: false; error: string }

const fmt = (n: number) => n.toLocaleString("fr-BE").replace(/ | /g, " ")

export function defaultGiftNote(nickname: string, amount: number): string {
    return [
        `🍝 « ${nickname} ! Le Dieu Spaghetti a fouillé le fond de sa marmite… et il en a sorti ${fmt(amount)} ⚡ rien que pour toi. »`,
        "🍝 « Dépense-les comme bon te semble, mortel. Le Nexus t'appartient. »",
    ].join("\n")
}

const lines = (s: string | null | undefined) => (s ?? "").split("\n").map((l) => l.trim()).filter(Boolean)

export function planEnergyGift(g: GiftInput): GiftPlan {
    const amount = typeof g.amount === "number" ? g.amount : Number(g.amount)
    if (!Number.isInteger(amount) || amount < 1) return { ok: false, error: "Le montant doit être un nombre entier d'au moins 1 ⚡." }
    if (amount > MAX_GIFT) return { ok: false, error: `Pas plus de ${fmt(MAX_GIFT)} ⚡ par don (demandé : ${fmt(amount)}). Fais plusieurs dons si c'est voulu.` }

    const newPending = Math.max(0, Math.floor(g.pending)) + amount
    // ⚠️ Le jeu note l'empreinte « genie_grant_<total en attente> » au crédit, et la retire à l'acquittement. Si une empreinte
    //   du MÊME total traîne (acquittement perdu), le don serait pris pour déjà crédité : acquitté SANS être versé.
    const marker = genieGrantMarker(newPending)
    if (g.save.grantMarkers.includes(marker)) {
        return { ok: false, error: `Ce don serait avalé : la sauvegarde de ${g.nickname} garde déjà l'empreinte « ${marker} ». Offre ${fmt(amount + 1)} ⚡ (ou ${fmt(amount - 1)}) à la place.` }
    }

    let note = typeof g.note === "string" ? g.note.trim() : ""
    if (!note) note = defaultGiftNote(g.nickname, amount)
    const added = lines(note)
    if (added.some((l) => l.length > MAX_NOTE_LINE)) return { ok: false, error: `Une réplique du mot dépasse ${MAX_NOTE_LINE} caractères : coupe-la en plusieurs lignes.` }
    if (g.isGuest && added.some((l) => NOT_FOR_FUN.test(l))) {
        return { ok: false, error: `${g.nickname} a un compte fun : le mot ne doit contenir aucun mot de muscu (pompes, squats, quota, séance, sueur, reps…).` }
    }
    const all = [...lines(g.pendingNote), ...added]
    if (all.length > GIFT_NOTE_MAX_LINES) {
        return { ok: false, error: `Le mot ferait ${all.length} répliques avec celui qui attend déjà (${lines(g.pendingNote).length}) : ${GIFT_NOTE_MAX_LINES} au plus. Raccourcis-le.` }
    }

    const warnings: string[] = []
    if (!g.save.hasSave) warnings.push(`${g.nickname} n'a jamais ouvert le Nexus Jaune : le don attendra sa première partie.`)
    else if (g.save.activeWorld === "run3") warnings.push(`${g.nickname} est en run 3 (énergie à source unique) : le don attendra son retour en run 1 ou 2.`)
    else if (g.save.activeWorld === "replay") warnings.push(`${g.nickname} est dans un rejeu : le don attendra son retour dans son vrai monde.`)
    else if (g.save.activeWorld === "ngplus" && g.save.ngplusBattles <= NGPLUS_ABANDON_LIMIT) {
        warnings.push(`${g.nickname} a commencé le run 2 il y a peu (${g.save.ngplusBattles} combats, encore abandonnable) : le don attendra ${NGPLUS_ABANDON_LIMIT + 1} combats ou l'abandon.`)
    }
    if (g.pending > 0) warnings.push(`${fmt(g.pending)} ⚡ attendaient déjà : il recevra ${fmt(newPending)} ⚡ en tout.`)
    return { ok: true, amount, newPending, newNote: all.join("\n"), warnings }
}

/** Les faits utiles d'une sauvegarde (GamebookProgress.flags, ligne yellow). Tolère une sauvegarde absente ou abîmée. */
export function saveFactsOf(flags: unknown): SaveFacts {
    if (!flags || typeof flags !== "object") return { hasSave: false, activeWorld: "live", ngplusBattles: 0, energy: null, cap: null, grantMarkers: [] }
    const f = flags as Record<string, unknown>
    const aw = typeof f.activeWorld === "string" ? f.activeWorld : "live"
    const worldKey = aw === "ngplus" ? "ngplusWorld" : aw === "run3" ? "run3World" : aw === "replay" ? "replayWorld" : null
    const w = (worldKey && f[worldKey] && typeof f[worldKey] === "object" ? f[worldKey] : f) as Record<string, unknown>
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
    const raw = JSON.stringify(flags)
    return {
        hasSave: true,
        activeWorld: aw,
        ngplusBattles: num(w.ngplusBattles) ?? 0,
        energy: num(w.reps),
        cap: num(w.repsCap),
        grantMarkers: [...new Set(raw.match(/genie_grant_\d+/g) ?? [])],
    }
}
