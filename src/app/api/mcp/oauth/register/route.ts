// 🔌 CONNECTEUR CLAUDE — POST /api/mcp/oauth/register : l'appli (Claude) s'inscrit toute seule (RFC 7591). Sans base :
//   l'identifiant renvoyé est la fiche signée de l'appli.
import { registerClient } from "@/lib/mcp/oauth"
import { connectorKey, json } from "@/lib/mcp/server"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
    const key = connectorKey()
    if (!key) return json({ error: "server_error", error_description: "Connecteur non configuré." }, 503)
    let body: unknown = {}
    try { body = await req.json() } catch { body = {} }
    const r = registerClient(key, body)
    if (!r.ok) return json({ error: r.error }, 400)
    return json({
        client_id: r.clientId,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: r.client.name,
        redirect_uris: r.client.r,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
    }, 201)
}
