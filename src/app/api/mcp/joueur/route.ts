// 🔌 CONNECTEUR DES JOUEURS — POST /api/mcp/joueur : le serveur MCP d'UN joueur (jeton OAuth exigé). Cf. src/lib/mcp/player/.
import { handlePlayerMcp } from "@/lib/mcp/player/server"

export const dynamic = "force-dynamic"

export async function POST(req: Request) { return handlePlayerMcp(req) }
// Pas de flux SSE (serveur sans état) : GET et DELETE répondent 405, après le contrôle du jeton (401 d'abord).
export async function GET(req: Request) { return handlePlayerMcp(req) }
export async function DELETE(req: Request) { return handlePlayerMcp(req) }
