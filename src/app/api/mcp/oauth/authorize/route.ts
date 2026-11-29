// 🔌 CONNECTEUR CLAUDE — GET /api/mcp/oauth/authorize : la page « Autoriser Claude ? » (mot de passe du connecteur).
import { checkAuthRequest } from "@/lib/mcp/oauth"
import { connectorKey } from "@/lib/mcp/server"
import { consentPage, errorPage } from "@/lib/mcp/consentPage"
import { html } from "@/lib/mcp/http"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
    const key = connectorKey()
    if (!key) return html(errorPage("Le connecteur n'est pas encore configuré sur le serveur."), 503)
    const url = new URL(req.url)
    const q = Object.fromEntries(url.searchParams)
    const r = checkAuthRequest(key, q)
    if (!r.ok) return html(errorPage(r.error), 400)
    return html(consentPage({ appName: r.client.name, redirectHost: new URL(q.redirect_uri).host, query: url.searchParams.toString() }), 200, q.redirect_uri)
}
