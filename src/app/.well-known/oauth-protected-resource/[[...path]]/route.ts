// 🔌 CONNECTEUR CLAUDE — « pour utiliser /api/mcp, connecte-toi là-bas » (RFC 9728). Aussi servi sous /api/mcp en suffixe.
import { json, publicOrigin, resourceMetadata } from "@/lib/mcp/server"

export const dynamic = "force-dynamic"

export async function GET(req: Request) { return json(resourceMetadata(publicOrigin(req))) }
