"use client"

import { HelpCircle } from "lucide-react"
import Link from "next/link"
import { getProgressionMessage } from "@/config/progressionMessages"
import TeamBadge from "@/components/TeamBadge"
import { getTeamBadge, isTeamPeriodActive } from "@/lib/teamBadge"

interface StatCardsProps {
    xp: any
    todayISO: string
    selectedDate: string
    requiredReps: number
    currentTotal: number
    /** Roue de l'Avent (13/12/2026) : ce qu'elle change au total du jour. */
    wheelNote?: string | null
    league: string
    handleSwitchEgo: () => void
    session: any
    currentUserStats?: {
        isInjured?: boolean
        isVeteran?: boolean
        currentMedicalNote?: string | null
        finesDueEur?: number
    }
}

export default function StatCards({
    xp,
    todayISO,
    selectedDate,
    requiredReps,
    currentTotal,
    wheelNote,
    league,
    handleSwitchEgo,
    session,
    currentUserStats
}: StatCardsProps) {
    const missing = Math.max(0, requiredReps - currentTotal)

    const userTeam = session?.user?.id ? getTeamBadge(session.user.id) : null
    const isTeamActive = isTeamPeriodActive(new Date())

    const getBannerStyles = () => {
        if (!isTeamActive || !userTeam) {
            return {
                cardClass: "bg-slate-900 border-slate-800 shadow-xl",
                textClass: "text-indigo-400"
            }
        }
        if (userTeam === "🟢") {
            return {
                cardClass: "bg-gradient-to-br from-green-950/45 via-stone-900 to-emerald-950/50 border-green-500/30 shadow-green-950/20 shadow-2xl",
                textClass: "text-green-400 font-bold"
            }
        }
        return {
            cardClass: "bg-gradient-to-br from-blue-950/45 via-stone-900 to-sky-950/50 border-blue-500/30 shadow-blue-950/20 shadow-2xl",
            textClass: "text-blue-400 font-bold"
        }
    }

    const { cardClass, textClass } = getBannerStyles()

    return (
        <div className="flex flex-col gap-4">
            {todayISO === "2026-03-08" && (
                <div className="bg-gradient-to-r from-orange-500 to-red-600 rounded-3xl p-5 shadow-xl animate-pulse border border-white/20 relative overflow-hidden">
                    <div className="flex items-center gap-4 relative z-10">
                        <span className="text-4xl">🔥</span>
                        <div>
                            <h4 className="text-white font-black uppercase text-sm tracking-widest">Événement : Saint Marvin</h4>
                            <p className="text-orange-50 text-[11px] font-bold leading-tight mt-1 uppercase">
                                Double XP sur toutes vos séries aujourd'hui + 500 XP bonus en validant votre cible !
                            </p>
                        </div>
                    </div>
                    <div className="absolute top-0 right-0 -mr-8 -mt-8 w-32 h-32 bg-white/10 rounded-full blur-2xl"></div>
                </div>
            )}

            {xp && xp.currentUser && (
                <div className={`rounded-3xl p-5 relative overflow-hidden flex flex-col gap-3 border ${cardClass}`}>
                    <div className="flex items-center justify-between relative z-10">
                        <div className="flex items-center gap-3">
                            <Link href="/faq" className="w-12 h-12 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center text-2xl shadow-inner border border-white/10 shrink-0 hover:scale-110 transition-transform">
                                {xp.currentUser.emoji}
                            </Link>
                            <div>
                                <div className="flex items-center gap-1">
                                    <Link href="/faq" className="text-white font-black text-lg uppercase tracking-tight leading-none hover:underline">{xp.currentUser.animal}</Link>
                                    {session?.user?.id && <TeamBadge userId={session.user.id} showText={true} />}
                                </div>
                                <p className={`text-[9px] font-bold uppercase tracking-widest leading-none mt-1 ${textClass}`}>{xp.currentUser.belt}</p>
                            </div>
                        </div>
                        <div className="flex flex-col items-end gap-2">
                            <span className="text-white font-black text-xl tracking-tight">Lv. {xp.currentUser.level}</span>
                            <div className="flex gap-2">
                                {league === 'GAINAGE' && (
                                    <button
                                        onClick={handleSwitchEgo}
                                        className="flex items-center gap-1.5 text-emerald-400 px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 rounded-xl transition-all group"
                                        title="Basculer de Verse"
                                    >
                                        <span className="text-[10px] font-black uppercase tracking-widest leading-none">
                                            {league === 'GAINAGE' ? 'Verse Pompes' : 'Verse Gainage'}
                                        </span>
                                        <span className="text-sm">🔄</span>
                                    </button>
                                )}
                                <Link
                                    href="/faq"
                                    className="flex items-center gap-2 text-indigo-100 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-2xl transition-all group shadow-lg shadow-indigo-900/20 border border-indigo-400/30"
                                    title="Comment ça marche ?"
                                >
                                    <HelpCircle size={14} className="group-hover:rotate-12 transition-transform" />
                                    <span className="text-[10px] font-black uppercase tracking-widest leading-none">Guide & Aide</span>
                                </Link>
                            </div>
                        </div>
                    </div>
                    <div className="relative z-10 pt-1">
                        <div className="flex justify-between text-[10px] font-bold text-slate-400 mb-1.5 px-0.5">
                            <span>{xp.currentUser.totalXP.toLocaleString('fr-FR')} XP</span>
                            <span>{xp.currentUser.xpNextLvl.toLocaleString('fr-FR')} XP</span>
                        </div>
                        <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden shadow-inner">
                            <div className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 transition-all duration-1000 ease-out" style={{ width: `${xp.currentUser.progress}%` }}></div>
                        </div>
                    </div>
                </div>
            )}

            <div className={`relative overflow-hidden rounded-[2.5rem] p-8 text-white transition-all duration-500 shadow-2xl border-2 ${
                currentTotal === 0 ? 'bg-slate-900 border-slate-800' :
                currentTotal < requiredReps ? 'bg-slate-900 border-indigo-500/20' :
                currentTotal === requiredReps ? 'bg-slate-900 border-emerald-500/40 shadow-emerald-500/10' :
                'bg-slate-900 border-amber-500/30'
            }`}>
                {/* Background Glows */}
                <div className={`absolute top-0 right-0 w-64 h-64 rounded-full blur-[100px] -mr-32 -mt-32 transition-colors duration-1000 opacity-20 ${
                    currentTotal === 0 ? 'bg-slate-700' :
                    currentTotal < requiredReps ? 'bg-indigo-600' :
                    currentTotal === requiredReps ? 'bg-emerald-500' :
                    'bg-amber-600'
                }`}></div>

                <div className="relative z-10">
                    <div className="flex justify-between items-start mb-6">
                        <div>
                            <div className="flex items-center gap-2 mb-1">
                                <span className="text-[10px] font-black text-indigo-400 uppercase tracking-widest">
                                    {selectedDate === todayISO ? "Aujourd'hui" : selectedDate}
                                </span>
                            </div>
                            <p className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] mb-1">Objectif du jour</p>
                            <div className="flex items-baseline gap-2">
                                <span className="text-5xl font-black tracking-tighter">{requiredReps}</span>
                                <span className="text-slate-500 font-bold uppercase text-xs tracking-widest">Efforts</span>
                            </div>
                        </div>
                        <div className="text-right">
                            <p className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] mb-1">Score Actuel</p>
                            <div className="flex items-baseline justify-end gap-2">
                                <span className={`text-4xl font-black tracking-tighter transition-colors ${
                                    currentTotal >= requiredReps ? 'text-emerald-400' : 'text-white'
                                }`}>{currentTotal}</span>
                                <span className="text-slate-500 font-bold uppercase text-[10px]">Efforts</span>
                            </div>
                        </div>
                    </div>

                    {/* Progression Bar */}
                    <div className="space-y-4 mb-6">
                        {wheelNote && <p className="text-xs font-black text-amber-300">{wheelNote}</p>}
                        <div className="h-4 w-full bg-slate-800/50 rounded-2xl overflow-hidden p-1 border border-white/5">
                            <div 
                                className={`h-full rounded-xl transition-all duration-1000 ease-out relative ${
                                    currentTotal === 0 ? 'bg-slate-700' :
                                    currentTotal < requiredReps ? 'bg-gradient-to-r from-indigo-600 to-blue-500' :
                                    currentTotal === requiredReps ? 'bg-gradient-to-r from-emerald-500 to-teal-400 shadow-[0_0_20px_rgba(16,185,129,0.4)]' :
                                    'bg-gradient-to-r from-amber-500 to-orange-400'
                                }`}
                                style={{ width: `${Math.min(100, (requiredReps > 0 ? (currentTotal / requiredReps) * 100 : 0))}%` }}
                            >
                                {currentTotal >= requiredReps && (
                                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer"></div>
                                )}
                            </div>
                        </div>

                        {/* Dynamic Message */}
                        <div className="flex items-center gap-3 min-h-[40px]">
                            <div className={`shrink-0 w-8 h-8 rounded-xl flex items-center justify-center text-sm shadow-sm transition-all ${
                                currentTotal >= requiredReps ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'
                            }`}>
                                {currentTotal === 0 ? '🥚' : 
                                 currentTotal < requiredReps ? '⚡' : 
                                 currentTotal === requiredReps ? '🎯' : '🔥'}
                            </div>
                            <p suppressHydrationWarning className={`text-xs font-bold leading-tight italic ${
                                currentTotal >= requiredReps ? 'text-emerald-300' : 'text-slate-300'
                            }`}>
                                {getProgressionMessage(requiredReps > 0 ? (currentTotal / requiredReps) * 100 : 0)}
                            </p>
                        </div>
                    </div>

                    {/* Status & Actions */}
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-white/5">
                        <div className="flex items-center gap-4">
                            {currentTotal >= requiredReps ? (
                                <div className="flex items-center gap-2 bg-emerald-500 text-white px-4 py-1.5 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg shadow-emerald-900/20 animate-in zoom-in duration-300">
                                    <span>VALIDÉ</span>
                                    <span className="text-xs">✅</span>
                                </div>
                            ) : (
                                <div className="text-[10px] font-black text-orange-400 uppercase tracking-widest flex items-center gap-2 bg-orange-500/10 px-3 py-1.5 rounded-xl border border-orange-500/20">
                                    <span>En attente</span>
                                    <span className="animate-pulse">⏳</span>
                                </div>
                            )}

                            {selectedDate === todayISO && (
                                <div className="h-4 w-[1px] bg-slate-800 hidden sm:block"></div>
                            )}

                            {selectedDate === todayISO && (
                                <div className="flex items-center gap-2">
                                    <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Protection</span>
                                    {currentUserStats?.isVeteran ? (
                                        <div className="flex items-center gap-1.5 text-emerald-400 text-[9px] font-black uppercase tracking-tight bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/20">
                                            <span className="w-1 h-1 rounded-full bg-emerald-500"></span>
                                            Vétéran
                                        </div>
                                    ) : currentUserStats?.isInjured ? (
                                        <div className="flex items-center gap-1.5 text-amber-400 text-[9px] font-black uppercase tracking-tight bg-amber-500/10 px-2 py-1 rounded-lg border border-amber-500/20">
                                            <span className="w-1 h-1 rounded-full bg-amber-500"></span>
                                            Blessé
                                        </div>
                                    ) : (
                                        <div className="text-slate-500 text-[9px] font-black uppercase tracking-tight bg-slate-800 px-2 py-1 rounded-lg border border-white/5">
                                            Aucune
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {missing > 0 && (
                            <div className="text-right">
                                <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Manquant : </span>
                                <span className="text-sm font-black text-orange-400">{missing} efforts</span>
                            </div>
                        )}
                    </div>
                </div>
            </div>

        </div>
    )
}
