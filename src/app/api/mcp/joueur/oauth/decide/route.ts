// 🔌 CONNECTEUR DES JOUEURS — POST /api/mcp/joueur/oauth/decide : réponse de la page d'autorisation. Revérifie TOUTE la
//   demande, puis : Refuser → retour à l'appli avec access_denied ; bon pseudo + bon code → retour avec un code OAuth
//   (5 min, lié au défi PKCE et à CE joueur).
import prisma from "@/lib/prisma"
import { checkAuthRequest } from "@/lib/mcp/oauth"
import { errorPage } from "@/lib/mcp/consentPage"
import { html, readParams, seeOther } from "@/lib/mcp/http"
import { publicOrigin } from "@/lib/mcp/server"
import { codeFingerprint, codeMatches, issuePlayerCode } from "@/lib/mcp/player/oauth"
import { playerBlocked, playerKey, playerResource } from "@/lib/mcp/player/server"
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
    const identifier = (form.identifier ?? "").trim().slice(0, 120)
    const again = (error: string, status: number) =>
        html(playerConsentPage({ appName: r.client.name, redirectHost: back.host, query: form.q ?? "", identifier, error }), status)
    if (!identifier || !form.code) return again("Donne ton pseudo (ou ton e-mail) et ton code.", 400)

    // Même recherche que la connexion du jeu (lib/auth.ts) : e-mail en minuscules ou pseudo exact.
    const user = await (prisma as any).user.findFirst({
        where: { OR: [{ email: identifier.toLowerCase() }, { nickname: identifier }] },
        select: { id: true, password: true, isGuest: true, isSystem: true, isTester: true },
    })
    if (!user || !codeMatches(form.code, user.password)) {
        await new Promise((ok) => setTimeout(ok, 1200)) // freine les essais à la chaîne
        return again("Pseudo ou code incorrect.", 401)
    }
    if (playerBlocked(user)) return again("Ce compte ne peut pas utiliser le connecteur.", 403)

    back.searchParams.set("code", issuePlayerCode(key, q, playerResource(publicOrigin(req)), user.id, codeFingerprint(key, String(user.password))))
    return seeOther(back.href)
}
