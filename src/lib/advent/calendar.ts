/**
 * Calendrier de l'Avent de Pompes entre potes (décembre 2026, page d'accueil).
 *
 * Un défi par jour du 1er au 24 décembre. Chaque joueur coche « j'ai participé » ; tout le monde voit qui l'a fait.
 * Les défis sont ceux que Sartay a donnés (jours 1-5 le 01/12/2026, 6-9 le 03/12, 10-13 le 09/12) ou validés (14-21 le 12/12,
 * proposés par Claude). Un jour sans défi écrit reste « à venir » : personne ne peut
 * le cocher, et il ne casse la série de personne (il est transparent).
 *   ⚠️ N'ajoute pas après coup le défi d'un jour déjà passé : ce jour deviendrait un trou dans la série de tout le monde.
 *
 * XP (Sartay : « faire gagner des XP en fonction de la difficulté des défis et des streaks ») :
 *   - le défi rapporte selon sa difficulté (ADVENT_XP_BY_LEVEL) ;
 *   - la série (défis cochés d'affilée) ajoute ADVENT_STREAK_STEP par défi déjà fait juste avant, plafonné.
 *   Versé en XpAdjustment, une ligne par jour coché (raison ADVENT_XP_REASON_PREFIX + date, date = jour du défi),
 *   recalculé en entier à chaque coche ou décoche (une coche tardive rallonge la série des jours suivants).
 *
 * Module PUR (aucun accès base) : testé dans calendar.test.ts.
 */

export const ADVENT_YEAR = 2026
export const ADVENT_DAY_COUNT = 24
/** Comme l'encodage des reps (getAllowedEncodingDates) : le jour même et les 3 jours suivants. */
export const ADVENT_LATE_DAYS = 3
/** Le calendrier reste affiché (consultation) jusqu'à la fin de décembre. */
export const ADVENT_LAST_VISIBLE = `${ADVENT_YEAR}-12-31`

export type AdventLevel = 1 | 2 | 3
export const ADVENT_XP_BY_LEVEL: Record<AdventLevel, number> = { 1: 100, 2: 200, 3: 300 }
export const ADVENT_LEVEL_LABEL: Record<AdventLevel, string> = { 1: "Facile", 2: "Moyen", 3: "Costaud" }
export const ADVENT_STREAK_STEP = 20
export const ADVENT_STREAK_CAP = 200
export const ADVENT_XP_REASON_PREFIX = `ADVENT_${ADVENT_YEAR}:`

/** Séries proposées à l'encodage quand le joueur valide le défi (mêmes clés que planSets du connecteur des joueurs). */
export type AdventReps = { squats?: number[]; pushups?: number[]; pullups?: number[]; plank_seconds?: number[] }

export type AdventChallenge = {
    emoji: string
    title: string
    level: AdventLevel
    text?: string
    ideas?: string[]
    /** La chanson du défi, affichée telle quelle (« AC/DC · Thunderstruck »). */
    song?: string
    /** Si présent : après la coche, le Dieu Spaghetti propose d'encoder ces séries le jour du défi (une seule fois). */
    reps?: AdventReps
    /** Le 13 décembre : la roue des possibles (src/lib/advent/wheel.ts). Se lance ce jour-là seulement, 3 chances. */
    wheel?: true
    /** Prévenu la VEILLE, en haut du calendrier (le défi lui-même reste caché jusqu'à son jour). */
    eve?: string
}

export const ADVENT_CHALLENGES: Partial<Record<number, AdventChallenge>> = {
    1: {
        emoji: "💪", title: "5 × 10 pompes originales", level: 2,
        text: "Cinq séries de 10 pompes, une variante différente à chaque série.",
        ideas: ["clapées", "diamant", "archer", "Mike Tyson", "inclinées", "…"],
    },
    2: {
        emoji: "⏱️", title: "5 × 60 s de gainage original", level: 2,
        text: "Cinq gainages d'une minute, chacun dans une position différente.",
        ideas: ["côté droit", "côté gauche", "dorsal", "1 bras gauche + 1 jambe droite", "1 bras droit + 1 jambe gauche"],
    },
    3: {
        emoji: "🦵", title: "5 × 10 squats originaux", level: 1,
        text: "Cinq séries de 10 squats, une variante différente à chaque série.",    },
    4: { emoji: "🎥", title: "Se filmer dans un endroit insolite", level: 1 },
    5: { emoji: "🤝", title: "Se faire accompagner par quelqu'un pour au moins 30 reps", level: 2 },
    // Sartay, 03/12/2026 : « si le joueur valide le défi alors le dieu spaghetti doit demander si le joueur veut que ça
    //   compte pour ses reps. si le joueur dit oui, alors ça encode 4 x 60 squats et 3 x10 pompes. »
    6: {
        emoji: "⚡", title: "Thunderstruck en chaise", level: 3, song: "AC/DC · Thunderstruck",
        text: "Toute la chanson en position de la chaise, avec le moins de pauses possible.",
        ideas: ["« thunder » → 1 burpee", "« thunderstruck » → 1 burpee"],
        reps: { squats: [60, 60, 60, 60], pushups: [10, 10, 10] },
    },
    7: {
        emoji: "🪩", title: "One More Time", level: 3, song: "Daft Punk · One More Time",
        text: "Toute la chanson : on bouge à chaque mot-clé.",
        ideas: ["« one more time » → 1 burpee", "« celebrate » → 1 squat sauté"],
    },
    8: {
        emoji: "💃", title: "Femme Like U", level: 2, song: "K-Maro · Femme Like U",
        text: "Toute la chanson : on bouge à chaque mot-clé.",
        ideas: ["« baby » → 1 pompe", "« donne-moi » → 1 squat"],
    },
    9: {
        emoji: "🎸", title: "Roxanne", level: 2, song: "The Police · Roxanne",
        text: "Toute la chanson : on bouge à chaque « Roxanne ».",
        ideas: ["« Roxanne » → 1 traction", "ou 3 squats"],
    },
    // Sartay, 09/12/2026 : « 10 : boucler la journée en 10 series exactement », « 11 : faire des séries de 11 »,
    //   « 12 : horloge : 1+2+3+4+5.. jusqu'à faire le compte du jour ». Les nombres des idées : objectif standard du jour
    //   (344, 345, 346), vérifiés dans calendar.test.ts.
    10: {
        emoji: "🔟", title: "La journée en 10 séries", level: 3,
        text: "Boucle ton objectif du jour en 10 séries exactement : ni 9, ni 11.",
        ideas: ["344 reps → environ 35 par série"],
    },
    11: {
        emoji: "🎯", title: "Des séries de 11", level: 2,
        text: "Aujourd'hui, toutes tes séries font 11 reps, jusqu'à ton objectif du jour.",
        ideas: ["345 reps → 32 séries de 11"],
    },
    12: {
        emoji: "🕛", title: "L'horloge", level: 3,
        text: "1 rep, puis 2, puis 3, puis 4, puis 5… et tu continues jusqu'à faire le compte du jour.",
        ideas: ["346 reps → jusqu'à la série de 26"],
    },
    13: {
        emoji: "🎡", title: "La roue des possibles", level: 2, wheel: true,
        text: "Fais tourner la roue : elle change les règles de ta journée. Puis atteins l'objectif qu'elle t'a donné.",
    },
    // Sartay, 12/12/2026 : « ok pour tout ça », « le 13 il faut prévenir d'ouvrir le 14 en début de journée ! »,
    //   « all i want le 20 et last christmas le 21 laisse le choix de l'exo pour les 2 chansons ».
    //   Les nombres des idées : objectif standard du jour (351 le 17, 353 le 19), vérifiés dans calendar.test.ts.
    14: {
        emoji: "☀️", title: "Avant 9 h", level: 1,
        text: "Fais au moins 50 reps avant 9 h du matin, avec l'exercice que tu veux.",
        eve: "Demain, ouvre la case du 14 dès ton réveil : son défi se joue avant 9 h.",
    },
    15: {
        emoji: "🐢", title: "Au ralenti", level: 2,
        text: "3 × 10 pompes et 3 × 10 squats, en prenant 5 secondes pour descendre à chaque rep.",
    },
    16: {
        emoji: "❄️", title: "Une série dehors", level: 1,
        text: "Une série en plein air, en t-shirt. Une photo ou une vidéo est la bienvenue.",
    },
    17: {
        emoji: "🚀", title: "Le compte à rebours", level: 3,
        text: "L'horloge à l'envers : une série de 26, puis 25, puis 24… et tu descends jusqu'à 1.",
        ideas: ["26 + 25 + … + 1 = 351 reps : pile l'objectif du jour"],
    },
    18: {
        emoji: "🎅", title: "En tenue de Noël", level: 1,
        text: "Toutes tes séries du jour en pull de Noël ou en bonnet de Père Noël.",
    },
    19: {
        emoji: "🃏", title: "Le jeu de cartes", level: 3,
        text: "Retourne les 52 cartes une par une. Carte rouge : des pompes. Carte noire : des squats. Chaque carte vaut son chiffre.",
        ideas: ["as = 1", "valet = 11", "dame = 12", "roi = 13", "le paquet = 364 reps (objectif : 353)"],
    },
    20: {
        emoji: "🎄", title: "All I Want for Christmas Is You", level: 2, song: "Mariah Carey · All I Want for Christmas Is You",
        text: "Toute la chanson : 1 rep à chaque « you ». Tu choisis l'exercice.",
        ideas: ["« you » → 1 pompe", "ou 1 squat", "ou 1 traction"],
    },
    21: {
        emoji: "🎁", title: "Last Christmas", level: 2, song: "Wham! · Last Christmas",
        text: "Toute la chanson : 1 rep à chaque « Last Christmas ». Tu choisis l'exercice.",
        ideas: ["« Last Christmas » → 1 pompe", "ou 1 squat", "ou 1 traction"],
    },
}

/** La note à afficher aujourd'hui pour le défi de DEMAIN (ex. le 13 pour le 14), sinon null. */
export function adventEveNote(todayISO: string): { day: number; note: string } | null {
    const today = adventDayOf(todayISO)
    if (!today) return null
    const note = ADVENT_CHALLENGES[today + 1]?.eve
    return note ? { day: today + 1, note } : null
}

// ─── Dates (chaînes YYYY-MM-DD, calcul en UTC pour ne dépendre d'aucun fuseau) ───

const dayIndex = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number)
    return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

/** Nombre de jours de `fromISO` à `toISO` (positif si toISO est après). */
export function daysBetween(fromISO: string, toISO: string): number {
    return dayIndex(toISO) - dayIndex(fromISO)
}

export function adventDate(day: number): string {
    return `${ADVENT_YEAR}-12-${String(day).padStart(2, "0")}`
}

/** Le numéro du jour (1-24) d'une date du calendrier, sinon null. */
export function adventDayOf(dateISO: string): number | null {
    const m = /^(\d{4})-12-(\d{2})$/.exec(dateISO)
    if (!m || Number(m[1]) !== ADVENT_YEAR) return null
    const day = Number(m[2])
    return day >= 1 && day <= ADVENT_DAY_COUNT ? day : null
}

/** Affiché sur la page d'accueil du 1er au 31 décembre. */
export function adventVisible(todayISO: string): boolean {
    return daysBetween(adventDate(1), todayISO) >= 0 && daysBetween(todayISO, ADVENT_LAST_VISIBLE) >= 0
}

/** locked = pas encore arrivé (défi caché) ; open = on peut encore cocher ; closed = consultation seulement. */
export type AdventDayState = "locked" | "open" | "closed"

export function adventDayState(day: number, todayISO: string): AdventDayState {
    const late = daysBetween(adventDate(day), todayISO)
    if (late < 0) return "locked"
    return late <= ADVENT_LATE_DAYS ? "open" : "closed"
}

/** Peut-on cocher (ou décocher) ce jour aujourd'hui ? Il faut qu'il soit ouvert ET que son défi soit écrit. */
export function adventCanCheck(day: number, todayISO: string): boolean {
    return Number.isInteger(day) && day >= 1 && day <= ADVENT_DAY_COUNT
        && adventDayState(day, todayISO) === "open" && !!ADVENT_CHALLENGES[day]
}

// ─── Reps proposées (défi du 6 décembre) ───

const REPS_LABELS: [keyof AdventReps, string][] = [["squats", "squats"], ["pushups", "pompes"], ["pullups", "tractions"], ["plank_seconds", "s de gainage"]]

/** « 4 × 60 squats et 3 × 10 pompes » (séries identiques regroupées, sinon « 20 + 15 squats »). */
export function adventRepsSummary(r: AdventReps): string {
    const parts = REPS_LABELS.flatMap(([k, label]) => {
        const v = r[k]
        if (!v?.length) return []
        return [v.every((x) => x === v[0]) ? `${v.length} × ${v[0]} ${label}` : `${v.join(" + ")} ${label}`]
    })
    return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}`
}

/** Peut-on encore encoder les reps de ce défi ? Défi qui en propose, coché, pas déjà encodé, fenêtre ouverte. */
export function adventCanEncode(day: number, todayISO: string, checked: boolean, repsEncoded: boolean): boolean {
    return !!ADVENT_CHALLENGES[day]?.reps && checked && !repsEncoded && adventCanCheck(day, todayISO)
}

/** Décocher n'est plus possible une fois les reps encodées (sinon on pourrait recocher et les encoder deux fois). */
export function adventCanUncheck(day: number, todayISO: string, repsEncoded: boolean): boolean {
    return adventCanCheck(day, todayISO) && !repsEncoded
}

/** Dernier jour à pouvoir être coché pour ce défi (ex. « jusqu'au 4 décembre »). */
export function adventDeadline(day: number): string {
    const d = new Date(Date.UTC(ADVENT_YEAR, 11, day + ADVENT_LATE_DAYS))
    return d.toISOString().slice(0, 10)
}

// ─── XP ───

export function adventStreakBonus(streak: number): number {
    return Math.min(Math.max(0, streak - 1) * ADVENT_STREAK_STEP, ADVENT_STREAK_CAP)
}

export type AdventXpLine = { day: number; date: string; base: number; streak: number; bonus: number; total: number }

/**
 * Toute l'XP de l'Avent d'un joueur, à partir des dates qu'il a cochées.
 * La série compte les défis ÉCRITS d'affilée (un jour sans défi est transparent) ; une date hors calendrier
 * ou sans défi ne rapporte rien.
 */
export function adventXpPlan(checkedDates: Iterable<string>): AdventXpLine[] {
    const checked = new Set<number>()
    for (const iso of checkedDates) {
        const day = adventDayOf(iso)
        if (day && ADVENT_CHALLENGES[day]) checked.add(day)
    }
    const lines: AdventXpLine[] = []
    let streak = 0
    for (let day = 1; day <= ADVENT_DAY_COUNT; day++) {
        const c = ADVENT_CHALLENGES[day]
        if (!c) continue
        if (!checked.has(day)) { streak = 0; continue }
        streak++
        const base = ADVENT_XP_BY_LEVEL[c.level]
        const bonus = adventStreakBonus(streak)
        lines.push({ day, date: adventDate(day), base, streak, bonus, total: base + bonus })
    }
    return lines
}

/** Les lignes XpAdjustment à avoir pour ce joueur (remplacent toutes ses lignes ADVENT_XP_REASON_PREFIX). */
export function adventXpAdjustments(checkedDates: Iterable<string>): { amount: number; reason: string; date: string }[] {
    return adventXpPlan(checkedDates).map((l) => ({ amount: l.total, reason: ADVENT_XP_REASON_PREFIX + l.date, date: l.date }))
}

/**
 * La série « en cours » vue aujourd'hui, et ce que rapporterait le défi du jour s'il est coché maintenant.
 * La série est vivante si le dernier défi écrit avant aujourd'hui est coché (ou si aujourd'hui l'est déjà).
 */
export function adventStreakNow(checkedDates: Iterable<string>, todayISO: string): { streak: number; todayDone: boolean } {
    const checked = new Set<number>()
    for (const iso of checkedDates) { const d = adventDayOf(iso); if (d) checked.add(d) }
    const today = adventDayOf(todayISO)
    const last = today ?? (daysBetween(adventDate(ADVENT_DAY_COUNT), todayISO) > 0 ? ADVENT_DAY_COUNT : 0)
    let streak = 0
    let todayDone = false
    for (let day = last; day >= 1; day--) {
        if (!ADVENT_CHALLENGES[day]) continue
        if (checked.has(day)) { streak++; if (day === today) todayDone = true; continue }
        if (day === today) continue // pas encore coché aujourd'hui : la série d'hier tient toujours
        break
    }
    return { streak, todayDone }
}
