"use client"

import { useState, useEffect, Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { signIn } from "next-auth/react"
import Link from "next/link"
import { isFunInviteLink, isPersonalInviteLink } from "@/lib/invites/inviteLinks"

type Welcome = { firstName: string; host: string; used: boolean }

function RegisterForm() {
    const router = useRouter()
    const searchParams = useSearchParams()
    const promoCode = searchParams.get("promoCode") || ""
    // Lien d'invitation /register?invite=<code> → crée un compte INVITÉ (hors-concours).
    const invite = searchParams.get("invite") || ""
    // Lien "AMIS SIMPLIFIÉ" (nexus-fun-2026) : mode "fun" FORCÉ côté serveur (10000⚡ + 10 Nexus-Ball) + interface
    //   muscu allégée → on masque le sélecteur de mode ici (le serveur ignore ce que le client enverrait de toute façon).
    //   Les liens PERSONNELS (nexus-perso-…, src/lib/invites/personal.ts) sont des liens fun pour une seule personne.
    const isFunInvite = isFunInviteLink(invite)
    const isPersonal = isPersonalInviteLink(invite)
    // PARRAINAGE /register?parrain=<pseudo> → le pseudo du parrain (contexte invité + choix du mode de jeu).
    const parrain = searchParams.get("parrain") || ""
    const referral = !!(parrain || invite)

    const [formData, setFormData] = useState({
        nickname: "",
        email: "",
        code: "",
    })
    // Lien personnel : prénom accueilli, qui offre l'accès, lien déjà utilisé ? (null = pas encore su ou lien inconnu)
    const [welcome, setWelcome] = useState<Welcome | null>(null)
    const [welcomeChecked, setWelcomeChecked] = useState(false)

    useEffect(() => {
        // Lien fun ou personnel : l'onglet ne parle pas de pompes.
        if (isFunInvite) document.title = "Nexus Jaune Éclair"
    }, [isFunInvite])

    useEffect(() => {
        if (!isPersonal) return
        let cancelled = false
        fetch(`/api/invite/personal?code=${encodeURIComponent(invite)}`)
            .then(async (res) => (res.ok ? ((await res.json()) as Welcome) : null))
            .catch(() => null)
            .then((w) => {
                if (cancelled) return
                setWelcome(w)
                setWelcomeChecked(true)
                if (w && !w.used) setFormData((f) => (f.nickname ? f : { ...f, nickname: w.firstName }))
            })
        return () => { cancelled = true }
    }, [isPersonal, invite])

    // Lien personnel inconnu ou déjà utilisé : pas de formulaire (sinon on créerait un compte hors mode fun).
    const personalBlocked = isPersonal && (!welcomeChecked || !welcome || welcome.used)
    const [gameMode, setGameMode] = useState<"normal" | "easy" | "debutant">("normal")
    const [error, setError] = useState("")
    const [loading, setLoading] = useState(false)

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)
        setError("")

        try {
            // 1. Register the user via API
            const res = await fetch("/api/auth/register", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ...formData,
                    promoCode,
                    invite,
                    parrain,
                    mode: gameMode,
                }),
            })

            const data = await res.json()

            if (!res.ok) {
                throw new Error(data.message || "Erreur lors de l'inscription")
            }

            // 2. Automatically log them in after registration
            const signInRes = await signIn("credentials", {
                redirect: false,
                identifier: formData.nickname,
                code: formData.code,
                remember: "true",
            })

            if (signInRes?.error) {
                router.push("/login?registered=true")
            } else {
                router.push("/")
                router.refresh()
            }
        } catch (err: any) {
            setError(err.message)
            setLoading(false)
        }
    }

    return (
        <div className="flex min-h-screen items-center justify-center p-4 bg-gray-50">
            <div className="w-full max-w-md bg-white rounded-2xl shadow-xl overflow-hidden">
                <div className="p-8">
                    {isPersonal ? (
                        <div className="text-center mb-8">
                            <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent mb-2">
                                {welcome ? `Bienvenue, ${welcome.firstName} !` : "Bienvenue !"}
                            </h1>
                            {welcome && !welcome.used && (
                                <>
                                    <p className="text-gray-500">{welcome.host} t&apos;offre une place dans le Nexus Jaune Éclair.</p>
                                    <p className="mt-3 inline-block bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full px-3 py-1 text-xs font-semibold">
                                        🎁 10 000⚡ et 10 Nexus-Balls offerts pour bien démarrer
                                    </p>
                                </>
                            )}
                            {welcome?.used && (
                                <p className="mt-3 text-gray-600 text-sm">
                                    Ce lien a déjà servi. Si c&apos;est toi, connecte-toi avec ton pseudo et ton code.
                                </p>
                            )}
                            {welcomeChecked && !welcome && (
                                <p className="mt-3 text-gray-600 text-sm">Ce lien n&apos;est pas valide. Vérifie que tu l&apos;as recopié en entier.</p>
                            )}
                        </div>
                    ) : (
                    <div className="text-center mb-8">
                        <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent mb-2">
                            Rejoindre l'équipe
                        </h1>
                        <p className="text-gray-500">Créez votre compte pour commencer</p>
                        {isFunInvite ? (
                            <p className="mt-3 inline-block bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full px-3 py-1 text-xs font-semibold">
                                🎉 Mode fun — 10 000⚡ + 10 Nexus-Ball offerts, zéro prise de tête muscu !
                            </p>
                        ) : parrain ? (
                            <p className="mt-3 inline-block bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-full px-3 py-1 text-xs font-semibold">
                                🎁 Parrainé par <b>{parrain}</b> — accès à Nexus Jaune Éclair (hors-concours)
                            </p>
                        ) : invite ? (
                            <p className="mt-3 inline-block bg-amber-50 text-amber-700 border border-amber-200 rounded-full px-3 py-1 text-xs font-semibold">
                                🎟️ Compte invité — accès à Nexus Jaune Éclair (hors-concours)
                            </p>
                        ) : null}
                    </div>
                    )}

                    {!personalBlocked && (
                    <form onSubmit={handleSubmit} className="space-y-5">
                        {error && (
                            <div className="bg-red-50 text-red-500 p-4 rounded-xl text-sm font-medium border border-red-100">
                                {error}
                            </div>
                        )}

                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-700 block">Surnom (Nickname)</label>
                            <input
                                type="text"
                                value={formData.nickname}
                                onChange={(e) => setFormData({ ...formData, nickname: e.target.value })}
                                required
                                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all text-gray-900 placeholder:text-gray-400"
                                placeholder="Ex: Le Roc"
                            />
                        </div>

                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-700 block">Email</label>
                            <input
                                type="email"
                                value={formData.email}
                                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                required
                                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all text-gray-900 placeholder:text-gray-400"
                                placeholder="votre@email.com"
                            />
                        </div>

                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-700 block">Code (3 caractères min)</label>
                            <input
                                type="password"
                                value={formData.code}
                                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                                required
                                minLength={3}
                                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all text-gray-900 placeholder:text-gray-400"
                                placeholder="•••"
                            />
                        </div>

                        {referral && !isFunInvite && (
                            <div className="space-y-2">
                                <label className="text-sm font-medium text-gray-700 block">Mode de jeu (Nexus)</label>
                                <div className="grid gap-2">
                                    {([
                                        { id: "normal", emoji: "🏋️", title: "Normal", desc: "Ton énergie = tes vrais reps (pompes/squats)." },
                                        { id: "easy", emoji: "😌", title: "Facile", desc: "3000 énergie au départ + 1 recharge de 3000 à sec (6000 en tout)." },
                                        { id: "debutant", emoji: "🐣", title: "Débutant", desc: "1000 énergie qui se recharge 6× quand tu tombes à 0 (6000 en tout)." },
                                    ] as const).map((m) => (
                                        <button key={m.id} type="button" onClick={() => setGameMode(m.id)}
                                            className={`text-left px-4 py-3 rounded-xl border-2 transition-all ${gameMode === m.id ? "border-indigo-500 bg-indigo-50" : "border-gray-200 hover:border-gray-300"}`}>
                                            <div className="font-semibold text-gray-900 text-sm">{m.emoji} {m.title}</div>
                                            <div className="text-xs text-gray-500 mt-0.5">{m.desc}</div>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-4 rounded-xl transition-all shadow-md hover:shadow-lg disabled:opacity-70 disabled:cursor-not-allowed mt-4"
                        >
                            {loading ? "Création en cours..." : "S'inscrire"}
                        </button>
                    </form>
                    )}

                    <p className="text-center text-sm text-gray-500 mt-8">
                        Déjà un compte ?{" "}
                        <Link href="/login" className="font-semibold text-blue-600 hover:text-blue-700">
                            Se connecter
                        </Link>
                    </p>
                </div>
            </div>
        </div>
    )
}

export default function RegisterPage() {
    return (
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Chargement...</div>}>
            <RegisterForm />
        </Suspense>
    )
}

