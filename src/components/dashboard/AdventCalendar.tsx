"use client"

import { useCallback, useEffect, useRef, useState } from "react"

/**
 * AdventCalendar — calendrier de l'Avent de la page d'accueil (décembre 2026).
 * Un défi par jour ; le joueur coche « j'ai participé », tout le monde voit qui l'a fait. XP selon la difficulté
 * + la série (voir src/lib/advent/calendar.ts). Se masque tout seul hors décembre.
 * Charge UNE fois (pas à chaque retour sur l'appli), sauf si le jour a changé entre-temps.
 */

type Participant = { id: string; nickname: string }
type Challenge = { emoji: string; title: string; text?: string; ideas?: string[]; level: 1 | 2 | 3; xp: number; levelLabel: string }
type LockedDay = { day: number; date: string; state: "locked" }
type OpenDay = {
    day: number; date: string; state: "open" | "closed"
    challenge: Challenge | null; canCheck: boolean; deadline: string; mine: boolean; myXp: number
    participants: Participant[]
}
type Day = LockedDay | OpenDay
type Advent =
    | { visible: false }
    | { visible: true; todayISO: string; todayDay: number | null; streak: number; todayDone: boolean; nextXp: number | null; totalXp: number; streakStep: number; streakCap: number; days: Day[] }

const parisToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date())
const isOpen = (d: Day): d is OpenDay => d.state !== "locked"

export default function AdventCalendar({ currentUserId }: { currentUserId?: string }) {
    const [advent, setAdvent] = useState<Advent | null>(null)
    const [selected, setSelected] = useState<number | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const stripRef = useRef<HTMLDivElement | null>(null)
    const loadedToday = useRef<string | null>(null)

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/advent")
            if (!res.ok) return
            const a: Advent = await res.json()
            setAdvent(a)
            if (a.visible) {
                loadedToday.current = a.todayISO
                setSelected(a.todayDay ?? lastOpenDay(a.days))
            }
        } catch {
            // silencieux : le calendrier n'empêche pas le reste de la page
        }
    }, [])

    useEffect(() => { load() }, [load])

    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState === "visible" && loadedToday.current && loadedToday.current !== parisToday()) load()
        }
        document.addEventListener("visibilitychange", onVisible)
        return () => document.removeEventListener("visibilitychange", onVisible)
    }, [load])

    // La case choisie au centre de la bande (sans faire défiler la page).
    useEffect(() => {
        const strip = stripRef.current
        const door = strip?.querySelector<HTMLElement>(`[data-day="${selected}"]`)
        if (strip && door) strip.scrollLeft = door.offsetLeft - strip.clientWidth / 2 + door.clientWidth / 2
    }, [selected, advent])

    const answer = async (day: number, participated: boolean) => {
        setBusy(true)
        setError(null)
        try {
            const res = await fetch("/api/advent", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ day, participated }),
            })
            const a = await res.json().catch(() => null)
            if (!res.ok) { setError(a?.message || "Ça n'a pas marché, réessaie."); return }
            setAdvent(a)
        } catch {
            setError("Pas de réseau : réessaie dans un instant.")
        } finally {
            setBusy(false)
        }
    }

    if (!advent?.visible) return null
    const current = advent.days.find((d) => d.day === selected) ?? null

    return (
        <section className="bg-gradient-to-br from-red-50 via-white to-emerald-50 rounded-3xl p-5 border-2 border-red-200 space-y-4 shadow-sm">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h2 className="text-lg font-black text-red-700 leading-tight">🎄 Calendrier de l&apos;Avent</h2>
                    <p className="text-[11px] font-bold text-gray-500">Un petit défi par jour jusqu&apos;à Noël. Coche quand tu l&apos;as fait !</p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="bg-orange-100 text-orange-700 px-2.5 py-1 rounded-full text-[11px] font-black whitespace-nowrap">🔥 Série : {advent.streak}</span>
                    <span className="bg-emerald-100 text-emerald-700 px-2.5 py-1 rounded-full text-[11px] font-black whitespace-nowrap tabular-nums">+{advent.totalXp} XP</span>
                </div>
            </div>

            <div ref={stripRef} className="flex gap-1.5 overflow-x-auto no-scrollbar py-1 px-0.5">
                {advent.days.map((d) => {
                    const isToday = d.day === advent.todayDay
                    const done = isOpen(d) && d.mine
                    const look = d.state === "locked"
                        ? "bg-white/60 border-dashed border-gray-200 text-gray-300"
                        : done ? "bg-emerald-500 border-emerald-500 text-white"
                            : isToday ? "bg-red-500 border-red-500 text-white"
                                : "bg-white border-red-200 text-red-600"
                    return (
                        <button
                            key={d.day}
                            data-day={d.day}
                            onClick={() => { setSelected(d.day); setError(null) }}
                            aria-label={`${d.day} décembre${done ? " : participé" : ""}`}
                            aria-pressed={selected === d.day}
                            className={`relative shrink-0 w-10 h-11 rounded-xl border-2 font-black text-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${look} ${selected === d.day ? "ring-2 ring-offset-1 ring-red-400 scale-105" : ""}`}
                        >
                            {d.day}
                            {done && <span className="absolute -top-1.5 -right-1.5 bg-white text-emerald-600 rounded-full w-4 h-4 text-[10px] leading-4 shadow">✓</span>}
                        </button>
                    )
                })}
            </div>

            {current && <DayPanel day={current} advent={advent} busy={busy} currentUserId={currentUserId} onAnswer={answer} />}
            {error && <p className="text-xs font-bold text-red-600">{error}</p>}

            <p className="text-[10px] font-bold text-gray-400">
                🔥 Chaque défi fait d&apos;affilée ajoute +{advent.streakStep} XP au suivant (jusqu&apos;à +{advent.streakCap}). Tu peux encore cocher un défi pendant 3 jours.
            </p>
        </section>
    )
}

function lastOpenDay(days: Day[]): number | null {
    const open = days.filter(isOpen)
    return open.length ? open[open.length - 1].day : null
}

function DayPanel({ day, advent, busy, currentUserId, onAnswer }: {
    day: Day
    advent: Extract<Advent, { visible: true }>
    busy: boolean
    currentUserId?: string
    onAnswer: (day: number, participated: boolean) => void
}) {
    if (!isOpen(day)) {
        return <p className="bg-white/70 rounded-2xl p-4 text-sm font-bold text-gray-500">🔒 Case du {day.day} décembre : patience, elle s&apos;ouvre ce jour-là.</p>
    }
    const c = day.challenge
    if (!c) {
        return <p className="bg-white/70 rounded-2xl p-4 text-sm font-bold text-gray-500">🎁 Le défi du {day.day} décembre n&apos;est pas encore dévoilé. Repasse plus tard !</p>
    }
    const isToday = day.day === advent.todayDay
    const gain = isToday && advent.nextXp ? advent.nextXp : c.xp
    const n = day.participants.length

    return (
        <div className="bg-white rounded-2xl p-4 border border-red-100 space-y-3">
            <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-red-500">{isToday ? "Défi du jour" : `${day.day} décembre`}</span>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full whitespace-nowrap">
                    {"⭐".repeat(c.level)} {c.levelLabel} · {c.xp} XP
                </span>
            </div>
            <h3 className="text-base font-black text-gray-900 leading-snug [text-wrap:balance]">{c.emoji} {c.title}</h3>
            {c.text && <p className="text-sm font-medium text-gray-600">{c.text}</p>}
            {c.ideas && c.ideas.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {c.ideas.map((i) => <span key={i} className="bg-red-50 text-red-700 px-2 py-0.5 rounded-full text-[11px] font-bold">{i}</span>)}
                </div>
            )}

            {day.mine ? (
                <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                    <span className="text-sm font-black text-emerald-700">✅ Tu as participé · <span className="whitespace-nowrap">+{day.myXp} XP</span></span>
                    {day.canCheck && (
                        <button disabled={busy} onClick={() => onAnswer(day.day, false)} className="text-[11px] font-bold text-gray-400 underline disabled:opacity-50">
                            Annuler
                        </button>
                    )}
                </div>
            ) : day.canCheck ? (
                <button
                    disabled={busy}
                    onClick={() => onAnswer(day.day, true)}
                    className="w-full h-12 rounded-xl bg-red-500 hover:bg-red-600 active:scale-[0.99] text-white font-black text-sm shadow-md shadow-red-200 disabled:opacity-60 transition-all"
                >
                    {busy ? "…" : `🙋 J'ai participé ! (+${gain} XP)`}
                </button>
            ) : (
                <p className="text-xs font-bold text-gray-400">Défi terminé : il se cochait jusqu&apos;au {day.deadline}.</p>
            )}
            {day.canCheck && !day.mine && !isToday && (
                <p className="text-[11px] font-bold text-gray-400">Encore possible jusqu&apos;au {day.deadline}.</p>
            )}

            <div className="space-y-1.5">
                <p className="text-[11px] font-black text-gray-500">🙌 {n === 0 ? "Personne pour l'instant : sois le premier !" : `${n} participant${n > 1 ? "s" : ""}`}</p>
                {n > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {day.participants.map((p) => (
                            <span
                                key={p.id}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-black ${p.id === currentUserId ? "bg-emerald-500 text-white" : "bg-gray-100 text-gray-700"}`}
                            >
                                {p.nickname}
                            </span>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}
