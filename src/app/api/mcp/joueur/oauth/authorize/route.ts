// 🔌 CONNECTEUR DES JOUEURS — GET /api/mcp/joueur/oauth/authorize : la page « Autoriser Claude ? » (pseudo + code).
import { checkAuthRequest } from "@/lib/mcp/oauth"
import { errorPage } from "@/lib/mcp/consentPage"
import { html } from "@/lib/mcp/http"
import { playerKey, sessionPlayer } from "@/lib/mcp/player/server"
import { playerConsentPage } from "@/lib/mcp/player/consentPage"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
    const key = playerKey()
    if (!key) return html(errorPage("Le connecteur n'est pas encore configuré sur le serveur."), 503)
    const url = new URL(req.url)
    const q = Object.fromEntries(url.searchParams)
    const r = checkAuthRequest(key, q)
    if (!r.ok) return html(errorPage(r.error), 400)
    return html(playerConsentPage({ appName: r.client.name, redirectHost: new URL(q.redirect_uri).host, query: url.searchParams.toString(), sessionNickname: (await sessionPlayer())?.nickname }), 200, q.redirect_uri)
}
