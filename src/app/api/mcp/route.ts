// 🔌 CONNECTEUR CLAUDE — POST /api/mcp : le serveur MCP du créateur (jeton OAuth exigé). Cf. src/lib/mcp/.
import { handleMcp } from "@/lib/mcp/server"
import { TOOLS } from "@/lib/mcp/tools"

export const dynamic = "force-dynamic"

export async function POST(req: Request) { return handleMcp(req, TOOLS) }
// Pas de flux SSE (serveur sans état) : GET et DELETE répondent 405, après le contrôle du jeton (401 d'abord).
export async function GET(req: Request) { return handleMcp(req, TOOLS) }
export async function DELETE(req: Request) { return handleMcp(req, TOOLS) }
