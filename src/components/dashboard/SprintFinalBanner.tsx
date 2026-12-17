"use client"

// SPRINT FINAL (17 → 31/12/2026, src/lib/sprint/finalSprint.ts) : le message de Sartay + la progression du joueur.
// Les données viennent de /api/dashboard (`sprint`) : null hors du 17-31 et pour qui n'encode pas (invités, fun, système).
// Le message se replie (localStorage) ; la progression reste visible.

import { useEffect, useState } from "react"

export type SprintInfo = {
    today: string
    dates: string[]
    wonDates: string[]
    daysWon: number
    creditEur: number
    erasedEur: number
    dueEur: number
    eurPerDay: number
    maxEur: number
}

const LS_FOLDED = "pq_sprint_final_2026_folded"

// Le message de Sartay (17/12/2026), mot pour mot.
const MESSAGE = [
    "Les gars, il reste 15 jours pour finir l’année en beast mode ! Du 17 au 31 décembre, vos pompes valent de l’or 💰",
    "🔥 Quota du jour rempli = 10 € de moins sur ta cagnotte.\n15 jours réussis = jusqu’à 150 € effacés !",
    "Tu as du retard ? Parfait, c’est l’heure de la remontada. Tu es à jour ? Montre-nous que tu ne lâches rien.",
    "Pas d’excuses, même entre la dinde et la bûche 🎄😄",
    "On veut vous voir finir l’année en beauté ! ✨",
]

export default function SprintFinalBanner({ sprint }: { sprint: SprintInfo | null | undefined }) {
    const [folded, setFolded] = useState(false)
    useEffect(() => {
        try { setFolded(localStorage.getItem(LS_FOLDED) === "1") } catch { /* stockage indisponible */ }
    }, [])
    if (!sprint) return null

    const toggle = () => {
        const next = !folded
        setFolded(next)
        try { localStorage.setItem(LS_FOLDED, next ? "1" : "0") } catch { /* stockage indisponible */ }
    }
    const won = new Set(sprint.wonDates)

    return (
        <section className="rounded-3xl border-2 border-amber-300 bg-gradient-to-br from-amber-50 via-white to-orange-50 p-5 space-y-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-black text-orange-700 leading-tight">🚨 SPRINT FINAL 🚨</h2>
                <button
                    onClick={toggle}
                    className="shrink-0 text-[11px] font-black text-orange-600 underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
                >
                    {folded ? "Lire le message" : "Replier le message"}
                </button>
            </div>

            {!folded && (
                <div className="space-y-2 text-sm font-medium text-gray-700">
                    {MESSAGE.map((p) => <p key={p} className="whitespace-pre-line">{p}</p>)}
                </div>
            )}

            <div className="space-y-2">
                <div className="flex gap-1 overflow-x-auto no-scrollbar py-0.5" aria-label="Les 15 jours du sprint">
                    {sprint.dates.map((d) => {
                        const day = Number(d.slice(8, 10))
                        const ok = won.has(d)
                        const isToday = d === sprint.today
                        const future = d > sprint.today
                        const look = ok ? "bg-emerald-500 border-emerald-500 text-white"
                            : isToday ? "bg-white border-orange-400 text-orange-600"
                                : future ? "bg-white/60 border-dashed border-gray-200 text-gray-300"
                                    : "bg-gray-100 border-gray-200 text-gray-400"
                        return (
                            <span
                                key={d}
                                title={ok ? `${day} décembre : quota rempli, −${sprint.eurPerDay} €` : `${day} décembre`}
                                className={`relative shrink-0 w-8 h-9 rounded-lg border-2 text-xs font-black flex items-center justify-center tabular-nums ${look}`}
                            >
                                {day}
                                {ok && <span className="absolute -top-1.5 -right-1.5 bg-white text-emerald-600 rounded-full w-3.5 h-3.5 text-[9px] leading-[14px] text-center shadow">✓</span>}
                            </span>
                        )
                    })}
                </div>
                <p className="text-xs font-black text-gray-700 tabular-nums">
                    ✅ {sprint.daysWon} jour{sprint.daysWon > 1 ? "s" : ""} réussi{sprint.daysWon > 1 ? "s" : ""} sur {sprint.dates.length}
                    {" · "}
                    {sprint.erasedEur === 0 && sprint.dueEur === 0
                        ? "tu es à jour : rien à effacer"
                        : `${sprint.erasedEur > 0 ? `−${sprint.erasedEur} € effacés · ` : ""}${sprint.dueEur > 0 ? `il te reste ${sprint.dueEur} € à payer` : "tu ne dois plus rien 🎉"}`}
                </p>
                {sprint.erasedEur > 0 && sprint.creditEur > sprint.erasedEur && (
                    <p className="text-[11px] font-bold text-gray-500">
                        Tu as gagné {sprint.creditEur} €, mais on n’efface pas plus que ce que tu dois.
                    </p>
                )}
                <p className="text-[11px] font-bold text-gray-500">
                    Un jour oublié s’encode encore pendant 3 jours : il compte aussi.
                </p>
            </div>
        </section>
    )
}
