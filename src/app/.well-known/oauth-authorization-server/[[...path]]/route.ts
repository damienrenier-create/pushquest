// 🔌 CONNECTEUR CLAUDE — où sont les adresses de connexion (RFC 8414).
import { json, publicOrigin, serverMetadata } from "@/lib/mcp/server"
import { PLAYER_PATH, playerServerMetadata } from "@/lib/mcp/player/server"

export const dynamic = "force-dynamic"

// …/api/mcp/joueur → le connecteur des joueurs (29/11/2026) ; tout le reste → celui du créateur.
export async function GET(req: Request) {
    const origin = publicOrigin(req)
    return json(new URL(req.url).pathname.endsWith(PLAYER_PATH) ? playerServerMetadata(origin) : serverMetadata(origin))
}
