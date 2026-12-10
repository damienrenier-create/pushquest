"use client"

import { WHEEL_SLICES, wheelSlice, type WheelEffect } from "@/lib/advent/wheel"

/**
 * AdventWheel — la roue des possibles (défi du 13 décembre 2026, src/lib/advent/wheel.ts).
 * Le serveur tire le résultat ; ici on fait seulement tourner la roue jusqu'à la bonne part. L'angle et la minuterie
 * vivent dans AdventCalendar (changer de case pendant que ça tourne ne perd rien).
 */

export type WheelState = { effect: WheelEffect | null; spinsLeft: number; canSpin: boolean }
export const WHEEL_SPIN_MS = 4200

const SLICE = 360 / WHEEL_SLICES.length
const DISC = `conic-gradient(${WHEEL_SLICES.map((s, i) => `${s.color} ${i * SLICE}deg ${(i + 1) * SLICE}deg`).join(", ")})`

/** L'angle au repos : la part déjà tirée sous la flèche. */
export function wheelRestAngle(effect: WheelEffect | null): number {
    const i = WHEEL_SLICES.findIndex((s) => s.effect === effect)
    return i < 0 ? 0 : 360 - (i + 0.5) * SLICE
}

export default function AdventWheel({ wheel, angle, spinning, busy, onSpin }: {
    wheel: WheelState
    angle: number
    spinning: boolean
    busy: boolean
    onSpin: () => void
}) {
    const result = wheel.effect && !spinning ? wheelSlice(wheel.effect) : null
    const chances = `${wheel.spinsLeft} chance${wheel.spinsLeft > 1 ? "s" : ""}`

    return (
        <div className="space-y-3">
            <div className="relative mx-auto w-64 h-64" aria-hidden="true">
                <div className="absolute left-1/2 -top-1 -translate-x-1/2 z-10 w-0 h-0 border-x-[11px] border-x-transparent border-t-[20px] border-t-red-600 drop-shadow" />
                <div
                    className="absolute inset-0 rounded-full border-4 border-white shadow-lg ring-2 ring-red-200 overflow-hidden motion-reduce:!transition-none"
                    style={{
                        background: DISC,
                        transform: `rotate(${angle}deg)`,
                        transition: spinning ? `transform ${WHEEL_SPIN_MS}ms cubic-bezier(0.12, 0.7, 0.1, 1)` : "none",
                    }}
                >
                    {WHEEL_SLICES.map((s, i) => (
                        <span
                            key={s.effect}
                            className="absolute left-1/2 top-1/2 w-20 text-center text-white font-black text-[11px] leading-tight"
                            style={{ transform: `translate(-50%, -50%) rotate(${(i + 0.5) * SLICE}deg) translateY(-90px)` }}
                        >
                            <span className="block text-lg leading-none mb-0.5">{s.emoji}</span>
                            {s.label.split(" ").map((w) => <span key={w} className="block">{w}</span>)}
                        </span>
                    ))}
                </div>
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white shadow flex items-center justify-center text-xl">🍝</div>
            </div>

            <div aria-live="polite">
                {result && (
                    <div className="rounded-2xl border-2 border-amber-200 bg-amber-50 p-3 text-center">
                        <p className="text-base font-black text-gray-900">{result.emoji} {result.label}</p>
                        <p className="text-sm font-medium text-gray-700">{result.text}</p>
                        {wheel.spinsLeft === 0 && <p className="text-[11px] font-black text-amber-800 mt-1">C&apos;était ta dernière chance : ce tirage compte.</p>}
                    </div>
                )}
            </div>

            {(wheel.canSpin || spinning) && (
                <button
                    disabled={busy || spinning}
                    onClick={onSpin}
                    className={`w-full h-12 rounded-xl font-black text-sm disabled:opacity-60 transition-all ${wheel.effect && !spinning ? "bg-white border-2 border-amber-300 text-amber-800" : "bg-amber-500 hover:bg-amber-600 text-white shadow-md shadow-amber-200"}`}
                >
                    {spinning ? "La roue tourne…" : wheel.effect ? `🎡 Relancer (encore ${chances})` : `🎡 Lancer la roue (${chances})`}
                </button>
            )}

            <ul className="text-[11px] font-bold text-gray-500 space-y-0.5">
                <li>🎯 3 chances au maximum, le 13 décembre seulement. Relancer efface le tirage d&apos;avant.</li>
                <li>🛡️ Aucun risque d&apos;amende : ton objectif normal suffit toujours pour réussir ta journée.</li>
                <li>⭐ L&apos;XP, les badges et les classements comptent tes vraies reps.</li>
            </ul>
        </div>
    )
}
