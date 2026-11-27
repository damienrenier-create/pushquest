// 🔌 CONNECTEUR CLAUDE — POST /api/mcp/oauth/token : code (+ PKCE) ou jeton de renouvellement → jeton d'accès (1 h).
import { exchangeToken } from "@/lib/mcp/oauth"
import { connectorKey, json, publicOrigin, resourceOf } from "@/lib/mcp/server"
import { readParams } from "@/lib/mcp/http"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
    const key = connectorKey()
    if (!key) return json({ error: "server_error" }, 503)
    const r = exchangeToken(key, await readParams(req), resourceOf(publicOrigin(req)))
    return r.ok ? json(r.tokens) : json({ error: r.error }, 400)
}
