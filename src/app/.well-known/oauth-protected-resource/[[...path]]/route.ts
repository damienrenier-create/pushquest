// 🔌 CONNECTEUR CLAUDE — « pour utiliser /api/mcp, connecte-toi là-bas » (RFC 9728). Aussi servi sous /api/mcp en suffixe.
import { json, publicOrigin, resourceMetadata } from "@/lib/mcp/server"
import { PLAYER_PATH, playerResourceMetadata } from "@/lib/mcp/player/server"

export const dynamic = "force-dynamic"

// …/api/mcp/joueur → le connecteur des joueurs (29/11/2026) ; tout le reste → celui du créateur.
export async function GET(req: Request) {
    const origin = publicOrigin(req)
    return json(new URL(req.url).pathname.endsWith(PLAYER_PATH) ? playerResourceMetadata(origin) : resourceMetadata(origin))
}
