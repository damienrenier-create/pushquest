"use client"

import { useEffect, useState } from "react"
import { GREEN_FRIDAY_DATE } from "@/lib/buyout/price"

/**
 * GreenFridayBuyout — le Dieu Spaghetti annonce le Green Friday sur la page d'accueil (vendredi 04/12/2026).
 * Sartay : « le buy out est à 5€ au lieu de 50 ! il est l'heure, pour les pleutres, de capituler ! »
 *          « faut un message du dieu spaghetti dans ce sens ! »
 * Visible ce jour-là seulement (heure de Paris), pour les joueurs qui ont des amendes et n'ont pas encore payé le buy-out
 * (le serveur décide : GET /api/user/buyout). Le prix vient du serveur ; le paiement envoie le prix affiché, et le serveur
 * refuse s'il a changé (minuit passé). « Je reste brave » masque le message pour la journée sur cet appareil.
 */

const DISMISS_KEY = `pq_green_friday_${GREEN_FRIDAY_DATE}_dismissed`
const parisToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date())

type Offer = { priceEur: number; regularPriceEur: number }

export default function GreenFridayBuyout({ onPaid }: { onPaid?: () => void }) {
    const [offer, setOffer] = useState<Offer | null>(null)
    const [step, setStep] = useState<"offer" | "confirm" | "done">("offer")
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [hidden, setHidden] = useState(false)

    useEffect(() => {
        if (parisToday() !== GREEN_FRIDAY_DATE) return // aucun appel les autres jours
        try { if (localStorage.getItem(DISMISS_KEY) === "1") return } catch { }
        let cancelled = false
        fetch("/api/user/buyout")
            .then((r) => (r.ok ? r.json() : null))
            .then((b) => {
                if (cancelled || !b?.greenFriday || !b.eligible) return
                setOffer({ priceEur: b.priceEur, regularPriceEur: b.regularPriceEur })
            })
            .catch(() => { })
        return () => { cancelled = true }
    }, [])

    if (!offer || hidden) return null

    const stayBrave = () => {
        try { localStorage.setItem(DISMISS_KEY, "1") } catch { }
        setHidden(true)
    }

    const pay = async () => {
        setBusy(true)
        setError(null)
        try {
            const res = await fetch("/api/user/buyout", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ expectedPriceEur: offer.priceEur }),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) {
                setError(data?.message || "Le paiement n'est pas passé. Réessaie dans un instant.")
                return
            }
            setStep("done")
            onPaid?.()
        } catch {
            setError("Le paiement n'est pas passé. Vérifie ta connexion et réessaie.")
        } finally {
            setBusy(false)
        }
    }

    return (
        <section className="bg-emerald-50 border-2 border-emerald-300 rounded-3xl p-4 space-y-3 shadow-sm">
            <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-black uppercase tracking-widest">Green Friday</span>
                <span className="text-[11px] font-black text-emerald-700">aujourd&apos;hui seulement</span>
            </div>

            {step === "done" ? (
                <p className="text-sm font-bold text-emerald-900">
                    🍝 <span className="font-black">Le Dieu Spaghetti :</span> « C&apos;est noté, pleutre. Plus aucune amende ne te poursuivra.
                    Tes {offer.priceEur} € tombent dans la cagnotte. Va en paix, et que la sauce soit avec toi. » 🕊️
                </p>
            ) : (
                <>
                    <p className="text-sm font-bold text-emerald-900">
                        🍝 <span className="font-black">Le Dieu Spaghetti :</span> « Oyez, mortels ! C&apos;est le Green Friday : aujourd&apos;hui seulement,
                        le buy-out passe de <s className="text-emerald-600">{offer.regularPriceEur} €</s> à <span className="font-black">{offer.priceEur} €</span>.
                        Il est l&apos;heure, pour les pleutres, de capituler ! »
                    </p>
                    <p className="text-[11px] font-bold text-emerald-700">
                        Le buy-out arrête tes amendes à partir d&apos;aujourd&apos;hui et pour toujours (tu deviens 🕊️ vétéran). Les amendes déjà reçues restent dues.
                    </p>

                    {step === "offer" ? (
                        <div className="flex gap-2">
                            <button
                                onClick={() => setStep("confirm")}
                                className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm"
                            >
                                🏳️ Capituler pour {offer.priceEur} €
                            </button>
                            <button
                                onClick={stayBrave}
                                className="h-11 px-4 rounded-xl bg-white border-2 border-emerald-200 text-emerald-800 font-black text-sm"
                            >
                                Je reste brave
                            </button>
                        </div>
                    ) : (
                        <div className="bg-white border-2 border-emerald-200 rounded-2xl p-3 space-y-2.5">
                            <p className="text-sm font-bold text-emerald-900">
                                🍝 « Sûr, mortel ? C&apos;est définitif : tu verses {offer.priceEur} € à la cagnotte et tu ne reçois plus jamais d&apos;amende. »
                            </p>
                            <div className="flex gap-2">
                                <button
                                    disabled={busy}
                                    onClick={pay}
                                    className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm disabled:opacity-60"
                                >
                                    {busy ? "…" : `Oui, je capitule (${offer.priceEur} €)`}
                                </button>
                                <button
                                    disabled={busy}
                                    onClick={() => { setStep("offer"); setError(null) }}
                                    className="h-11 px-4 rounded-xl bg-white border-2 border-emerald-200 text-emerald-800 font-black text-sm disabled:opacity-60"
                                >
                                    Finalement non
                                </button>
                            </div>
                        </div>
                    )}
                    {error && <p className="text-xs font-bold text-red-600">{error}</p>}
                </>
            )}
        </section>
    )
}
