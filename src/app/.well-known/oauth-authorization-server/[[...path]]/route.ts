// 🔌 CONNECTEUR CLAUDE — où sont les adresses de connexion (RFC 8414).
import { json, publicOrigin, serverMetadata } from "@/lib/mcp/server"

export const dynamic = "force-dynamic"

export async function GET(req: Request) { return json(serverMetadata(publicOrigin(req))) }
