// 🔌 CONNECTEUR DES JOUEURS — POST /api/mcp/joueur/oauth/token : code (+ PKCE) ou jeton de renouvellement → jeton
//   d'accès (1 h). Revérifie en base que le joueur existe toujours et n'a pas changé de code.
import { json, publicOrigin } from "@/lib/mcp/server"
import { readParams } from "@/lib/mcp/http"
import { checkPlayerGrant, issuePlayerTokens } from "@/lib/mcp/player/oauth"
import { loadPlayer, playerKey, playerResource } from "@/lib/mcp/player/server"

export const dynamic = "force-dynamic"

export async function POST(req: Request) {
    const key = playerKey()
    if (!key) return json({ error: "server_error" }, 503)
    const b = await readParams(req)
    const aud = playerResource(publicOrigin(req))
    const g = checkPlayerGrant(key, b, aud)
    if (!g.ok) return json({ error: g.error }, 400)
    if (!(await loadPlayer(key, g.sub, g.pv))) return json({ error: "invalid_grant" }, 400)
    return json(issuePlayerTokens(key, b.client_id, aud, g.sub, g.pv))
}
