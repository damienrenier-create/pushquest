"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { wheelRotation, type WheelEffect } from "@/lib/advent/wheel"
import AdventWheel, { WHEEL_SPIN_MS, wheelRestAngle, type WheelState } from "./AdventWheel"

/**
 * AdventCalendar — calendrier de l'Avent de la page d'accueil (décembre 2026).
 * Un défi par jour ; le joueur coche « j'ai participé », tout le monde voit qui l'a fait. XP selon la difficulté
 * + la série (voir src/lib/advent/calendar.ts). Se masque tout seul hors décembre.
 * Charge UNE fois (pas à chaque retour sur l'appli), sauf si le jour a changé entre-temps.
 * Défi qui propose des reps (6 décembre) : après la coche, le Dieu Spaghetti demande s'il doit les encoder.
 * Le 13 décembre : la roue des possibles (AdventWheel). Le tirage vient du serveur ; on l'affiche quand la roue s'arrête.
 */

export type AdventEncodedSets = { squats?: number[]; pushups?: number[]; pullups?: number[]; plank_seconds?: number[] }
type Participant = { id: string; nickname: string }
type Challenge = {
    emoji: string; title: string; text?: string; ideas?: string[]; song?: string
    level: 1 | 2 | 3; xp: number; levelLabel: string; repsSummary: string | null
}
type LockedDay = { day: number; date: string; state: "locked" }
type OpenDay = {
    day: number; date: string; state: "open" | "closed"
    challenge: Challenge | null; wheel?: WheelState | null; canCheck: boolean; canUncheck: boolean; canEncode: boolean; repsEncoded: boolean
    deadline: string; mine: boolean; myXp: number
    participants: Participant[]
}
type Day = LockedDay | OpenDay
type Advent =
    | { visible: false }
    | {
        visible: true; todayISO: string; todayDay: number | null; streak: number; todayDone: boolean; nextXp: number | null
        totalXp: number; streakStep: number; streakCap: number; days: Day[]
        tomorrow?: { day: number; note: string } | null
        encoded?: { day: number; date: string; summary: string; sets: AdventEncodedSets }
        spun?: { index: number; effect: WheelEffect }
    }

const parisToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date())
const isOpen = (d: Day): d is OpenDay => d.state !== "locked"

export default function AdventCalendar({ currentUserId, onRepsEncoded, onWheel }: {
    currentUserId?: string
    /** Les reps viennent d'être AJOUTÉES en base ce jour-là : le tableau de bord doit les reprendre. */
    onRepsEncoded?: (date: string, sets: AdventEncodedSets) => void
    /** Le tirage de la roue du 13 décembre (null : pas encore lancée) : l'objectif affiché en tient compte. */
    onWheel?: (effect: WheelEffect | null) => void
}) {
    const [advent, setAdvent] = useState<Advent | null>(null)
    const [selected, setSelected] = useState<number | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [askReps, setAskReps] = useState<number | null>(null) // jour pour lequel le Dieu Spaghetti pose la question
    const [notice, setNotice] = useState<string | null>(null)
    const [angle, setAngle] = useState<number | null>(null) // roue : null = au repos sur le dernier tirage
    const [spinning, setSpinning] = useState(false)
    const spinTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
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

    useEffect(() => () => { if (spinTimer.current) clearTimeout(spinTimer.current) }, [])

    const wheel = advent?.visible ? advent.days.filter(isOpen).find((d) => d.wheel)?.wheel ?? null : null
    const wheelEffect = wheel?.effect ?? null
    useEffect(() => { onWheel?.(wheelEffect) }, [wheelEffect, onWheel])

    // La case choisie au centre de la bande (sans faire défiler la page).
    useEffect(() => {
        const strip = stripRef.current
        const door = strip?.querySelector<HTMLElement>(`[data-day="${selected}"]`)
        if (strip && door) strip.scrollLeft = door.offsetLeft - strip.clientWidth / 2 + door.clientWidth / 2
    }, [selected, advent])

    const send = async (payload: Record<string, unknown>) => {
        setBusy(true)
        setError(null)
        try {
            const res = await fetch("/api/advent", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            })
            const a = await res.json().catch(() => null)
            if (!res.ok) { setError(a?.message || "Ça n'a pas marché, réessaie."); return null }
            setAdvent(a)
            return a as Extract<Advent, { visible: true }>
        } catch {
            setError("Pas de réseau : réessaie dans un instant.")
            return null
        } finally {
            setBusy(false)
        }
    }

    const answer = async (day: number, participated: boolean) => {
        setNotice(null)
        const a = await send({ day, participated })
        const d = a?.days.find((x) => x.day === day)
        // Défi qui propose des reps : le Dieu Spaghetti pose la question juste après la coche.
        setAskReps(participated && d && isOpen(d) && d.canEncode ? day : null)
    }

    const encode = async (day: number) => {
        const a = await send({ day, encodeReps: true })
        if (!a?.encoded) return
        setAskReps(null)
        setNotice(`🍝 C'est noté : ${a.encoded.summary} ajoutés à ton ${a.encoded.day} décembre.`)
        onRepsEncoded?.(a.encoded.date, a.encoded.sets)
    }

    // La roue : le serveur tire, la roue tourne jusqu'à la part tirée, puis on affiche le résultat. « busy » jusqu'à l'arrêt :
    //   on ne peut ni relancer ni cocher avant d'avoir vu son tirage.
    const spin = async (day: number) => {
        setBusy(true)
        setError(null)
        setNotice(null)
        try {
            const res = await fetch("/api/advent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ day, spin: true }) })
            const a = await res.json().catch(() => null)
            if (!res.ok || !a?.spun) { setError(a?.message || "La roue est coincée, réessaie."); setBusy(false); return }
            const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
            setSpinning(true)
            setAngle(wheelRotation(angle ?? wheelRestAngle(wheelEffect), a.spun.index))
            spinTimer.current = setTimeout(() => { setAdvent(a); setSpinning(false); setBusy(false) }, still ? 0 : WHEEL_SPIN_MS + 150)
        } catch {
            setError("Pas de réseau : réessaie dans un instant.")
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

            {advent.tomorrow && (
                <p className="bg-amber-100 border-2 border-amber-300 text-amber-800 rounded-2xl px-3 py-2 text-xs font-black">⏰ {advent.tomorrow.note}</p>
            )}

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
                            onClick={() => { setSelected(d.day); setError(null); setNotice(null) }}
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

            {current && (
                <DayPanel
                    day={current}
                    advent={advent}
                    busy={busy}
                    currentUserId={currentUserId}
                    asking={askReps === current.day}
                    angle={angle ?? wheelRestAngle(wheelEffect)}
                    spinning={spinning}
                    onSpin={spin}
                    onAnswer={answer}
                    onEncode={encode}
                    onAsk={(day) => { setAskReps(day); setNotice(null) }}
                    onDecline={() => setAskReps(null)}
                />
            )}
            {notice && <p className="text-xs font-black text-emerald-700">{notice}</p>}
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

function DayPanel({ day, advent, busy, currentUserId, asking, angle, spinning, onSpin, onAnswer, onEncode, onAsk, onDecline }: {
    day: Day
    advent: Extract<Advent, { visible: true }>
    busy: boolean
    currentUserId?: string
    asking: boolean
    angle: number
    spinning: boolean
    onSpin: (day: number) => void
    onAnswer: (day: number, participated: boolean) => void
    onEncode: (day: number) => void
    onAsk: (day: number) => void
    onDecline: () => void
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
            {c.song && <p className="text-xs font-black text-indigo-700">🎵 {c.song}</p>}
            {c.text && <p className="text-sm font-medium text-gray-600">{c.text}</p>}
            {c.ideas && c.ideas.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {c.ideas.map((i) => <span key={i} className="bg-red-50 text-red-700 px-2 py-0.5 rounded-full text-[11px] font-bold">{i}</span>)}
                </div>
            )}
            {c.repsSummary && !day.mine && day.canCheck && (
                <p className="text-[11px] font-bold text-amber-700">🍝 Valide-le : le Dieu Spaghetti te proposera de compter {c.repsSummary} dans tes reps.</p>
            )}

            {day.wheel && (day.wheel.effect || day.wheel.canSpin) && (
                <AdventWheel wheel={day.wheel} angle={angle} spinning={spinning} busy={busy} onSpin={() => onSpin(day.day)} />
            )}

            {day.mine ? (
                <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                    <span className="text-sm font-black text-emerald-700">✅ Tu as participé · <span className="whitespace-nowrap">+{day.myXp} XP</span></span>
                    {day.canUncheck && (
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
            ) : day.wheel?.canSpin ? (
                <p className="text-xs font-bold text-gray-500">Lance la roue, atteins son objectif, puis coche ta participation ici.</p>
            ) : day.wheel && !day.wheel.effect ? (
                <p className="text-xs font-bold text-gray-400">La roue ne tournait que le {day.day} décembre.</p>
            ) : (
                <p className="text-xs font-bold text-gray-400">Défi terminé : il se cochait jusqu&apos;au {day.deadline}.</p>
            )}
            {day.canCheck && !day.mine && !isToday && (
                <p className="text-[11px] font-bold text-gray-400">Encore possible jusqu&apos;au {day.deadline}.</p>
            )}

            {/* Le Dieu Spaghetti propose d'encoder les reps du défi (6 décembre). */}
            {c.repsSummary && day.canEncode && (asking ? (
                <div className="bg-amber-50 border-2 border-amber-200 rounded-2xl p-3 space-y-2.5">
                    <p className="text-sm font-bold text-amber-900">
                        🍝 <span className="font-black">Le Dieu Spaghetti :</span> « Bien joué, mortel ! Veux-tu que ça compte dans tes reps ?
                        Je t&apos;inscris {c.repsSummary} le {day.day} décembre. »
                    </p>
                    <div className="flex gap-2">
                        <button
                            disabled={busy}
                            onClick={() => onEncode(day.day)}
                            className="flex-1 h-11 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-sm disabled:opacity-60"
                        >
                            {busy ? "…" : "Oui, compte-les !"}
                        </button>
                        <button
                            disabled={busy}
                            onClick={onDecline}
                            className="h-11 px-4 rounded-xl bg-white border-2 border-amber-200 text-amber-800 font-black text-sm disabled:opacity-60"
                        >
                            Non merci
                        </button>
                    </div>
                </div>
            ) : (
                <button disabled={busy} onClick={() => onAsk(day.day)} className="text-[11px] font-black text-amber-700 underline disabled:opacity-50">
                    🍝 Compter ce défi dans mes reps ({c.repsSummary})
                </button>
            ))}
            {c.repsSummary && day.repsEncoded && (
                <p className="text-[11px] font-black text-amber-700">🍝 Comptés dans tes reps : {c.repsSummary}.</p>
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
