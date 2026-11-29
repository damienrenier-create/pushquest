// 🔌 CONNECTEUR CLAUDE — POST /api/mcp/oauth/decide : réponse de la page d'autorisation. Revérifie TOUTE la demande, puis :
//   Refuser → retour à l'appli avec access_denied ; bon mot de passe → retour avec un code (5 min, lié au défi PKCE).
import { checkAuthRequest, issueCode, passwordMatches } from "@/lib/mcp/oauth"
import { connectorKey, publicOrigin, resourceOf } from "@/lib/mcp/server"
import { consentPage, errorPage } from "@/lib/mcp/consentPage"
import { html, readParams, seeOther } from "@/lib/mcp/http"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
    const key = connectorKey()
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
    if (!passwordMatches(form.password, process.env.MCP_PASSWORD_HASH)) {
        await new Promise((ok) => setTimeout(ok, 1200)) // freine les essais à la chaîne
        return html(consentPage({ appName: r.client.name, redirectHost: back.host, query: form.q ?? "", error: "Mot de passe incorrect." }), 401, q.redirect_uri)
    }
    back.searchParams.set("code", issueCode(key, q, resourceOf(publicOrigin(req))))
    return seeOther(back.href)
}
