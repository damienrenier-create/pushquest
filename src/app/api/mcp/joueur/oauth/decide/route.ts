// 🔌 CONNECTEUR DES JOUEURS — POST /api/mcp/joueur/oauth/decide : réponse de la page d'autorisation. Revérifie TOUTE la
//   demande, puis : Refuser → retour à l'appli avec access_denied ; bon pseudo + bon code → retour avec un code OAuth
//   (5 min, lié au défi PKCE et à CE joueur).
import prisma from "@/lib/prisma"
import { checkAuthRequest } from "@/lib/mcp/oauth"
import { errorPage } from "@/lib/mcp/consentPage"
import { html, readParams, seeOther } from "@/lib/mcp/http"
import { publicOrigin } from "@/lib/mcp/server"
import { codeFingerprint, codeMatches, issuePlayerCode } from "@/lib/mcp/player/oauth"
import { playerBlocked, playerKey, playerResource, sessionPlayer } from "@/lib/mcp/player/server"
import { playerConsentPage } from "@/lib/mcp/player/consentPage"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
    const key = playerKey()
    if (!key) return html(errorPage("Le connecteur n'est pas encore configuré sur le serveur."), 503)
    const form = await readParams(req)
    const q = Object.fromEntries(new URLSearchParams(form.q ?? ""))
    const r = checkAuthRequest(key, q)
    if (!r.ok) return html(errorPage(r.error), 400)
    const back = new URL(q.redirect_uri)
    if (q.state) back.searchParams.set("state", q.state)
    if (form.decision !== "allow") {
        back.searchParams.set("error", "access_denied")
        return seeOther(back.href)
    }
    const aud = playerResource(publicOrigin(req))
    const identifier = (form.identifier ?? "").trim().slice(0, 120)
    const sess = await sessionPlayer()
    const again = (error: string, status: number) =>
        html(playerConsentPage({ appName: r.client.name, redirectHost: back.host, query: form.q ?? "", identifier, error, sessionNickname: sess?.nickname }), status, q.redirect_uri)

    // « Autoriser » avec la session du jeu ouverte dans ce navigateur (code oublié).
    if (form.via === "session") {
        if (!sess) return again("Ta session PushQuest a expiré : connecte-toi avec ton pseudo et ton code.", 401)
        back.searchParams.set("code", issuePlayerCode(key, q, aud, sess.id, codeFingerprint(key, sess.password)))
        return seeOther(back.href)
    }
    if (!identifier || !form.code) return again("Donne ton pseudo (ou ton e-mail) et ton code.", 400)

    // Comme la connexion du jeu (lib/auth.ts) : e-mail ou pseudo. Mais casse et espaces ignorés pour le pseudo
    // (des pseudos sont enregistrés avec une espace finale, cf. lib/mcp/tools.ts → findPlayer).
    const select = { id: true, nickname: true, password: true, isGuest: true, isSystem: true, isTester: true }
    const db = prisma as any
    let user = await db.user.findFirst({ where: { email: identifier.toLowerCase() }, select })
    if (!user) {
        const near = await db.user.findMany({ where: { nickname: { contains: identifier, mode: "insensitive" } }, select, take: 20 })
        const same = near.filter((u: { nickname: string }) => u.nickname.trim().toLowerCase() === identifier.toLowerCase())
        user = same.length === 1 ? same[0] : null
    }
    // Les pseudos sont publics (classements) : dire lequel des deux est faux n'apprend rien à personne.
    if (!user) return again("Pseudo inconnu. Essaie avec ton e-mail d'inscription.", 401)
    if (!codeMatches(form.code.trim(), String(user.password ?? "").trim())) {
        await new Promise((ok) => setTimeout(ok, 1200)) // freine les essais à la chaîne
        return again("Code incorrect : c'est le code choisi à l'inscription (le jeu accepte n'importe quel code, pas ce connecteur).", 401)
    }
    if (playerBlocked(user)) return again("Ce compte ne peut pas utiliser le connecteur.", 403)

    back.searchParams.set("code", issuePlayerCode(key, q, aud, user.id, codeFingerprint(key, String(user.password))))
    return seeOther(back.href)
}
